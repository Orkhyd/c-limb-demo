// The editor's player: DIRECT file or an HLS session (REMUX / COMPAT) on a <video>.
// It owns the source, the session polling, the timeline offset and the single-seek-in-flight rule. The page words
// every message (hooks) and decides what to do when the preview has to change mode.
import Hls from "hls.js";
import type { MovieInfo, SessionInfo } from "../src/types.ts";
import { api, postJson } from "./ui.ts";

export type PlayerMode = "direct" | SessionInfo["mode"];
export type Playable = Pick<MovieInfo, "duration" | "direct" | "video" | "audio">;
export type PlayerUrls = { raw: string; session: string; poll: (sid: string) => string };
export type Fallback = "undecodable" | "codec-refused" | "direct-failed";
export type PlayerHooks = {
  onChange?: () => void; // mode, session or progress changed
  onNotice?: (msg: string, error: boolean) => void;
  onFallback?: (why: Fallback) => void; // the page words it (editor: today's toasts)
  onOffset?: (keep: number) => void; // offset just arrived; keep = movie time to stay on
  onLog?: (text: string) => void; // diagnostics events
};

export function codecString(v: Pick<MovieInfo["video"], "codec" | "bitDepth" | "height">): string | null {
  switch (v.codec) {
    case "h264":
      return v.bitDepth > 8 ? "avc1.6e0028" : "avc1.640028";
    case "hevc":
      return `${v.bitDepth > 8 ? "hvc1.2.4" : "hvc1.1.6"}.L${v.height > 1100 ? 153 : 120}.B0`;
    case "av1":
      return `av01.0.08M.${v.bitDepth > 8 ? "10" : "08"}`;
    case "vp9":
      return "vp09.00.40.08";
    default:
      return null;
  }
}

const mediaSource = () => window.MediaSource ?? (window as unknown as { ManagedMediaSource?: typeof MediaSource }).ManagedMediaSource;

/** `startAt`: the movie time the caller seeks to once load() resolves (0: the start). */
export type LoadOpts = { audio: number | null; compat: boolean; startAt: number };

/** Player time minus movie time: the session's measured remux offset (0 until it is known). */
export function sessionOffset(s: Pick<SessionInfo, "offset"> | null): number {
  return s?.offset ?? 0;
}

export function createPlayer(video: HTMLVideoElement, hooks: PlayerHooks = {}) {
  const note = (msg: string, error: boolean) => hooks.onNotice?.(msg, error);
  const changed = () => hooks.onChange?.();

  let mode: PlayerMode = "direct";
  let session: SessionInfo | null = null;
  let hls: Hls | null = null;
  let sessionTimer = 0;
  let pendingSeek: number | null = null;
  let hlsNetRetries = 0;
  let token = 0;
  let loaded: { m: Playable; urls: PlayerUrls; opts: LoadOpts } | null = null;
  let decodableNow = false;
  let compatNow = false;
  let duration = 0;
  /** Ends load()'s wait for the first picture of a stream opened mid-film. */
  let abandonStart: (() => void) | null = null;

  /** This browser decodes the film's own picture. */
  const decodes = (m: Pick<Playable, "video">) => m.video.copyable && canDecode(codecString(m.video));

  function canDecode(codec: string | null) {
    if (!codec) return false;
    const type = `video/mp4; codecs="${codec}"`;
    if (mediaSource()?.isTypeSupported?.(type)) return true;
    return video.canPlayType(type) !== "";
  }

  /** Audio codecs this browser decodes in fMP4: those are copied untouched, which makes the remux run at disk speed. */
  const audioCodecs = (() => {
    const MS = mediaSource();
    const probes: Record<string, string> = { aac: "mp4a.40.2", ac3: "ac-3", eac3: "ec-3", opus: "opus", flac: "flac", mp3: "mp4a.69" };
    return Object.entries(probes)
      .filter(([, c]) => {
        const type = `audio/mp4; codecs="${c}"`;
        return MS?.isTypeSupported?.(type) || (!MS && video.canPlayType(type) !== "");
      })
      .map(([name]) => name);
  })();

  /** Movie time of the frame on screen (player clock minus the remux timeline offset). */
  const offset = () => (mode !== "direct" ? sessionOffset(session) : 0);
  const mediaNow = () => (video.currentTime || 0) - offset();
  /** Where the playhead is going: the queued seek target if a seek is in flight, else the media time. */
  const pos = () => pendingSeek ?? mediaNow();

  /** How much of the movie can be played now: all of it for a file or a finished remux, else what is written. */
  function available() {
    if (!loaded) return 0;
    if (mode === "direct" || !session) return duration;
    return session.done ? duration : session.remuxed;
  }

  /**
   * Only one seek in flight at a time: while the browser is still seeking (HLS fragments loading), keep just the
   * latest target and apply it on `seeked`. Scrubbing and reverse playback then always converge on the newest
   * position instead of queueing stale ones.
   */
  function rawSeek(t: number) {
    if (video.seeking) pendingSeek = t;
    else {
      pendingSeek = null;
      video.currentTime = t + offset();
    }
  }

  function teardown() {
    abandonStart?.();
    clearInterval(sessionTimer);
    sessionTimer = 0;
    hls?.destroy();
    hls = null;
    session = null;
    pendingSeek = null;
    loaded = null;
    hlsNetRetries = 0;
    video.removeAttribute("src");
    video.load();
  }

  const wantsCompat = (m: Pick<Playable, "video">, opts: LoadOpts) => opts.compat || !decodes(m);

  /** Asks the server for the session `opts` describes. Throws the server's sentence. */
  function requestSession(m: Pick<Playable, "video">, urls: Pick<PlayerUrls, "session">, opts: LoadOpts) {
    return postJson<SessionInfo>(urls.session, { audio: opts.audio, compat: wantsCompat(m, opts), audioCodecs });
  }

  async function load(m: Playable, urls: PlayerUrls, opts: LoadOpts): Promise<boolean> {
    const mine = ++token;
    teardown();
    loaded = { m, urls, opts };
    duration = m.duration;
    decodableNow = decodes(m);
    compatNow = wantsCompat(m, opts);
    const def = m.audio.find((a) => a.default) ?? m.audio[0];
    const direct = m.direct && !compatNow && (opts.audio == null || opts.audio === def?.index);

    if (direct) {
      mode = "direct";
      video.src = urls.raw;
    } else {
      let s: SessionInfo;
      try {
        s = await requestSession(m, urls, opts);
      } catch (e) {
        if (mine === token) note(`Cannot start playback: ${(e as Error).message}`, true);
        return false;
      }
      if (mine !== token) return false;
      session = s;
      mode = s.mode;
      if (Hls.isSupported()) {
        hls = new Hls({
          startPosition: 0,
          maxBufferLength: 30,
          maxMaxBufferLength: 90,
          backBufferLength: 120,
          manifestLoadingTimeOut: 30_000,
          manifestLoadingMaxRetry: 6,
          levelLoadingMaxRetry: 8,
          fragLoadingMaxRetry: 8,
          lowLatencyMode: false,
        });
        hls.on(Hls.Events.ERROR, (_e, data) => onHlsError(data));
        hls.loadSource(s.url);
        hls.attachMedia(video);
      } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = s.url; // Safari / iOS native HLS
      } else {
        note("This browser cannot play HLS", true);
      }
      sessionTimer = window.setInterval(poll, 1000);
    }
    if (compatNow && !decodableNow && !opts.compat) hooks.onFallback?.("undecodable");
    changed();
    // With startAt the caller seeks once this resolves: the editor clamps to the remuxed range and tells the user why.
    if (opts.startAt > 0) {
      const started = await firstPicture();
      if (mine !== token || !started) return false;
    }
    return true;
  }

  /**
   * Resolves true on the stream's metadata, false when the session reports an error first (an ffmpeg that failed
   * before writing the playlist answers 503, so the metadata would never come) or when the page loads something else.
   */
  function firstPicture() {
    return new Promise<boolean>((resolve) => {
      const done = (ok: boolean) => {
        video.removeEventListener("loadedmetadata", onMeta);
        abandonStart = null;
        resolve(ok);
      };
      const onMeta = () => done(true);
      video.addEventListener("loadedmetadata", onMeta);
      abandonStart = () => done(false);
    });
  }

  function onHlsError(data: { fatal: boolean; type: string; details: string }) {
    hooks.onLog?.(`hls ${data.fatal ? "fatal " : ""}${data.details}`);
    if (!data.fatal || !hls) return;
    if (/Codec|Incompatible/i.test(data.details) && !loaded?.opts.compat) {
      hooks.onFallback?.("codec-refused");
      return;
    }
    if (data.type === Hls.ErrorTypes.NETWORK_ERROR && hlsNetRetries++ < 20) {
      setTimeout(() => hls?.startLoad(), 1500);
    } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
      hls.recoverMediaError();
    } else {
      note(`Playback error: ${data.details}`, true);
    }
  }

  video.addEventListener("error", () => {
    if (mode === "direct" && loaded && !loaded.opts.compat) hooks.onFallback?.("direct-failed");
  });

  video.addEventListener("seeked", () => {
    if (pendingSeek != null) {
      const t = pendingSeek;
      pendingSeek = null;
      video.currentTime = t + offset();
    }
  });

  async function poll() {
    if (!session || !loaded) return;
    const id = session.id;
    try {
      const s = await api<SessionInfo>(loaded.urls.poll(id));
      if (session?.id !== id) return;
      const offsetArrived = session.offset == null && s.offset != null;
      const keep = pos();
      session = s;
      // The timeline offset is known once the first segment exists: stay on the same movie frame.
      if (offsetArrived && s.offset) hooks.onOffset?.(keep);
      if (s.done || s.error) {
        clearInterval(sessionTimer);
        sessionTimer = 0;
      }
      if (s.error) {
        note(`Remux stopped: ${s.error}`, true);
        abandonStart?.();
      }
    } catch {
      // Session expired on the server (idle): restart it where we are.
      if (loaded && session?.id === id) {
        const keep = pos(); // load() tears down first, which drops the queued seek
        void load(loaded.m, loaded.urls, { ...loaded.opts, startAt: keep }).then((ok) => {
          if (ok && keep > 0) rawSeek(keep);
        });
      }
    }
    changed();
  }

  return {
    load,
    decodes,
    teardown,
    mode: () => mode,
    session: () => session,
    decodable: () => decodableNow,
    compat: () => compatNow,
    offset,
    mediaNow,
    pos,
    available,
    rawSeek,
    audioCodecs,
  };
}

export type Player = ReturnType<typeof createPlayer>;
