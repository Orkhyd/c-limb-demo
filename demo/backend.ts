import type { Clip, ClipOptions } from "../src/types.ts";
import { DEMO_FILMS, type DemoFilm, FILM_BY_ID, posterForTime } from "./catalog.ts";
import type { DemoHandler } from "./kit/fetch-bridge.ts";
import type { Database } from "./kit/sqlite.ts";

type ClipRow = {
  id: string;
  movie_id: string;
  movie_title: string;
  name: string;
  start_s: number;
  end_s: number;
  options_json: string;
  status: "queued" | "running" | "done" | "error";
  progress: number;
  error: string | null;
  width: number | null;
  height: number | null;
  size: number | null;
  created_at: number;
  finished_at: number | null;
};

type MarkerRow = {
  id: number;
  position: number;
  by_name: string;
  label: string;
};

export type StillFrame = (film: DemoFilm, frame: number, signal: AbortSignal) => Promise<Blob | null>;

const ID_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const RENDER_MS = 1400;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function error(status: number, message: string): Response {
  return json({ error: message }, status);
}

function makeId(): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += ID_ALPHABET[b % ID_ALPHABET.length];
  return out;
}

function rowToClip(row: ClipRow, origin: string): Clip {
  const film = FILM_BY_ID.get(row.movie_id);
  const options = JSON.parse(row.options_json) as ClipOptions;
  const poster = film ? posterForTime(film, row.start_s) : "/media/nocturne-station-9-poster.jpg";
  const media = film ? film.mediaPath : "/media/nocturne-station-9.mp4";
  const fragment = `#t=${row.start_s.toFixed(6)},${row.end_s.toFixed(6)}`;
  return {
    id: row.id,
    movieId: row.movie_id,
    movieTitle: row.movie_title,
    name: row.name,
    start: row.start_s,
    end: row.end_s,
    options,
    status: row.status,
    progress: row.progress,
    error: row.error,
    width: row.width,
    height: row.height,
    size: row.size,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
    videoUrl: `${origin}${media}${fragment}`,
    pageUrl: `${origin}/?clip=${encodeURIComponent(row.id)}`,
    posterUrl: `${origin}${poster}`,
  };
}

export function prepareDemoDb(db: Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS clips (
      id TEXT PRIMARY KEY,
      movie_id TEXT NOT NULL,
      movie_title TEXT NOT NULL,
      name TEXT NOT NULL,
      start_s REAL NOT NULL,
      end_s REAL NOT NULL,
      options_json TEXT NOT NULL,
      status TEXT NOT NULL,
      progress REAL NOT NULL,
      error TEXT,
      width INTEGER,
      height INTEGER,
      size INTEGER,
      created_at INTEGER NOT NULL,
      finished_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS markers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      movie_id TEXT NOT NULL,
      position REAL NOT NULL,
      by_name TEXT NOT NULL,
      label TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  const seeded = db.query<{ value: string }, [string]>("SELECT value FROM meta WHERE key = ?").get("seeded");
  if (seeded?.value === "2") return;

  const now = Date.now();
  const insertClip = db.prepare(
    `INSERT INTO clips (id, movie_id, movie_title, name, start_s, end_s, options_json, status, progress, error, width, height, size, created_at, finished_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  if (!seeded) {
    insertClip.run(
      "Nocturne01",
      "nocturne-station-9",
      "Nocturne at Station 9",
      "Last express arrival",
      14.0,
      24.0,
      JSON.stringify({ audio: 1, subtitle: "e2", height: 720, maxSizeMB: 25 }),
      "done",
      1,
      null,
      960,
      540,
      2_400_000,
      now - 1000 * 60 * 35,
      now - 1000 * 60 * 34,
    );

    insertClip.run(
      "Soleil0002",
      "soleil-de-minuit",
      "Soleil de Minuit",
      "Copper horizon sweep",
      4.0,
      12.5,
      JSON.stringify({ audio: 1, subtitle: null, height: 720, maxSizeMB: null }),
      "done",
      1,
      null,
      960,
      540,
      1_950_000,
      now - 1000 * 60 * 12,
      now - 1000 * 60 * 11,
    );
  }
  insertClip.run(
    "StudyFour1",
    "kinetoscope-study-4",
    "Kinetoscope Study No. 4",
    "Between shutters",
    9.5,
    12.5,
    JSON.stringify({ audio: 1, subtitle: null, height: null, maxSizeMB: null }),
    "done",
    1,
    null,
    960,
    540,
    720_000,
    now - 3600000,
    now - 3599000,
  );
  // Only the catalogue supplies markers. Keep local cuts when refreshing these cues.
  db.exec("DELETE FROM markers");
  const insertMarker = db.prepare("INSERT INTO markers (movie_id, position, by_name, label) VALUES (?, ?, ?, ?)");
  for (const film of DEMO_FILMS) {
    for (const marker of film.markers) {
      insertMarker.run(film.info.id, marker.position, marker.by, marker.label);
    }
  }

  db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)").run("seeded", "2");
}

function advanceActiveClips(db: Database, now: number): void {
  const active = db.query<ClipRow, []>("SELECT * FROM clips WHERE status IN ('queued', 'running')").all();
  const update = db.prepare("UPDATE clips SET status = ?, progress = ?, width = ?, height = ?, size = ?, finished_at = ? WHERE id = ?");
  for (const row of active) {
    const elapsed = Math.max(0, now - row.created_at);
    const ratio = Math.min(1, elapsed / RENDER_MS);
    if (ratio >= 1) {
      const options = JSON.parse(row.options_json) as ClipOptions;
      const targetH = Math.min(options.height ?? 540, 540);
      const targetW = Math.round((targetH * 16) / 9);
      const dur = row.end_s - row.start_s;
      const estSize = Math.round(dur * 240_000);
      update.run("done", 1, targetW, targetH, estSize, now, row.id);
    } else if (ratio >= 0.15) {
      update.run("running", Number(ratio.toFixed(2)), row.width, row.height, row.size, null, row.id);
    }
  }
}

export function createDemoBackend(db: Database, still: StillFrame, nowFn: () => number = () => Date.now()): DemoHandler {
  return async (req: Request): Promise<Response> => {
    const url = new URL(req.url);
    const path = url.pathname;
    const method = req.method.toUpperCase();
    const origin = url.origin;

    if (method === "GET" && path === "/api/info") {
      return json({
        library: { movies: DEMO_FILMS.length, scannedAt: nowFn() },
        mediaRoot: "/demo-library",
        gpu: { available: true, device: "Demo Direct (H.264)" },
        markers: true,
      });
    }

    if (method === "GET" && path === "/api/search") {
      const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
      const hits = DEMO_FILMS.filter((f) => {
        if (!q) return true;
        const hay = `${f.info.title} ${f.info.year ?? ""}`.toLowerCase();
        return hay.includes(q);
      }).map((f) => ({
        id: f.info.id,
        title: f.info.title,
        year: f.info.year,
        ext: f.ext,
        size: f.info.size,
      }));
      return json(hits);
    }

    if (method === "POST" && path === "/api/rescan") {
      return json({ movies: DEMO_FILMS.length, scannedAt: nowFn() });
    }

    const movieMatch = /^\/api\/movie\/([^/]+)$/.exec(path);
    if (method === "GET" && movieMatch) {
      const film = FILM_BY_ID.get(decodeURIComponent(movieMatch[1]));
      return film ? json(film.info) : error(404, "movie not found");
    }

    const markerMatch = /^\/api\/movie\/([^/]+)\/markers$/.exec(path);
    if (method === "GET" && markerMatch) {
      const movieId = decodeURIComponent(markerMatch[1]);
      const film = FILM_BY_ID.get(movieId);
      if (!film) return error(404, "movie not found");
      const rows = db
        .query<MarkerRow, [string]>("SELECT id, position, by_name, label FROM markers WHERE movie_id = ? ORDER BY position ASC")
        .all(movieId);
      const { fps } = film.info.video;
      return json(
        rows.map((r) => ({
          id: r.id,
          position: r.position,
          frame: Math.round(r.position * fps),
          name: `${r.by_name} · ${r.label}`,
          created: 0,
        })),
      );
    }

    const stillMatch = /^\/api\/movie\/([^/]+)\/still\/(\d{1,8})$/.exec(path);
    if (method === "GET" && stillMatch) {
      const film = FILM_BY_ID.get(decodeURIComponent(stillMatch[1]));
      if (!film) return error(404, "movie not found");
      const frame = Number(stillMatch[2]);
      if (frame >= film.info.duration * film.info.video.fps) return error(400, "no such frame");
      const picture = await still(film, frame, req.signal);
      return picture ? new Response(picture, { headers: { "content-type": "image/jpeg" } }) : error(503, "request given up");
    }

    const subMatch = /^\/api\/movie\/([^/]+)\/subs\/([^/]+)$/.exec(path);
    if (method === "GET" && subMatch) {
      const film = FILM_BY_ID.get(decodeURIComponent(subMatch[1]));
      if (!film) return error(404, "movie not found");
      const vtt = film.subtitlesVtt[decodeURIComponent(subMatch[2])];
      if (!vtt) return error(404, "subtitle track not found");
      return new Response(vtt, {
        headers: { "content-type": "text/vtt; charset=utf-8" },
      });
    }

    const sessionMatch = /^\/api\/movie\/([^/]+)\/session$/.exec(path);
    if (method === "POST" && sessionMatch) {
      return error(409, "Static demo plays the bundled H.264 reels directly without server transcoding");
    }

    if (path === "/api/clips" && method === "GET") {
      advanceActiveClips(db, nowFn());
      const rows = db.query<ClipRow, []>("SELECT * FROM clips ORDER BY created_at DESC").all();
      return json(rows.map((r) => rowToClip(r, origin)));
    }

    if (path === "/api/clips" && method === "POST") {
      const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body || typeof body.movieId !== "string") return error(400, "movieId is required");
      const film = FILM_BY_ID.get(body.movieId);
      if (!film) return error(404, "movie not found");
      const from = Number(body.start);
      const to = Number(body.end);
      if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to <= from || to > film.info.duration) {
        return error(400, "Invalid in/out range");
      }
      // The editor seeks half a frame early for ffmpeg. HTML video needs the actual start and exclusive end.
      const { fps } = film.info.video;
      const start = Math.round(from * fps) / fps;
      const end = Math.round(to * fps) / fps;
      if (end <= start) return error(400, "Choose at least one frame");
      const rawName = typeof body.name === "string" ? body.name.trim().slice(0, 200) : "";
      const name = rawName || `${film.info.title} clip`;
      const options: ClipOptions = {
        audio: typeof body.audio === "number" ? body.audio : 1,
        subtitle: typeof body.subtitle === "string" && body.subtitle ? body.subtitle : null,
        height: typeof body.height === "number" ? body.height : null,
        maxSizeMB: typeof body.maxSizeMB === "number" ? body.maxSizeMB : null,
      };
      const id = makeId();
      const createdAt = nowFn();
      db.prepare(
        `INSERT INTO clips (id, movie_id, movie_title, name, start_s, end_s, options_json, status, progress, error, width, height, size, created_at, finished_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        film.info.id,
        film.info.title,
        name,
        start,
        end,
        JSON.stringify(options),
        "queued",
        0.05,
        null,
        null,
        null,
        null,
        createdAt,
        null,
      );
      const row = db.query<ClipRow, [string]>("SELECT * FROM clips WHERE id = ?").get(id);
      if (!row) return error(500, "failed to create clip");
      return json(rowToClip(row, origin), 201);
    }

    const clipMatch = /^\/api\/clips\/([0-9A-Za-z]{10})$/.exec(path);
    if (clipMatch) {
      const id = clipMatch[1];
      if (method === "GET") {
        advanceActiveClips(db, nowFn());
        const row = db.query<ClipRow, [string]>("SELECT * FROM clips WHERE id = ?").get(id);
        return row ? json(rowToClip(row, origin)) : error(404, "clip not found");
      }
      if (method === "DELETE") {
        const res = db.prepare("DELETE FROM clips WHERE id = ?").run(id);
        return res.changes > 0 ? json({ ok: true }) : error(404, "clip not found");
      }
    }

    return error(404, "not found");
  };
}
