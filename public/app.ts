// The editor: player (DIRECT / HLS), in/out marks, timeline interaction, keyboard, export, URL state.
// Self-contained parts live in their own modules; the pure rules are in editing.ts, timecode.ts, timeline-math.ts.
import type { MovieInfo } from "../src/types.ts";
import { closeDrawer, initClipsDrawer, queueClip, refreshClips } from "./clips-drawer.ts";
import { type DiagEvent, diagnosticsLines, pushEvent } from "./diagnostics.ts";
import { dragInFrame, dragOutFrame, exportRange, nextShuttleRate, nudged, withIn, withOut } from "./editing.ts";
import { initExportButton } from "./export-button.ts";
import { esc } from "./html.ts";
import { createPictures, type Wanted } from "./pictures.ts";
import { createPlayer } from "./player.ts";
import { initSearch } from "./search.ts";
import { initSubtitlePreview, removeSubTracks } from "./subtitle-preview.ts";
import { initThemeToggle } from "./theme.ts";
import { clamp, fmtLength, fmtShortTime, fmtTimecode, frameAt, lastFrameOf, parseTimecode } from "./timecode.ts";
import { drawTimeline, OV_Y, RULER_H, readTimelinePalette, timelineKey } from "./timeline-draw.ts";
import {
  clampView,
  clipView,
  fitView,
  followView,
  hitHandle,
  hitMarker,
  nextMarker,
  panView,
  type Slot,
  span,
  stripSlots,
  stripStep,
  tAt,
  type View,
  xOf,
  zoomView,
} from "./timeline-math.ts";
import { audioOptions, burnSubtitleOptions, previewSubtitleOptions } from "./tracks.ts";
import { $, api, toast } from "./ui.ts";

// ───────────────────────── elements ─────────────────────────
const video = $<HTMLVideoElement>("video");
const emptyEl = $("empty");
const shuttleEl = $("shuttle");
const bannerEl = $("banner");
const diagEl = $("diag");
const spinnerEl = $("spinner");
const tcNow = $("tcNow");
const tcIn = $<HTMLInputElement>("tcIn");
const tcOut = $<HTMLInputElement>("tcOut");
const tcDur = $("tcDur");
const audioSel = $<HTMLSelectElement>("audioSel");
const subSel = $<HTMLSelectElement>("subSel");
const compatEl = $<HTMLInputElement>("compat");
const muteBtn = $<HTMLButtonElement>("muteBtn");
const infoEl = $("info");
const canvas = $<HTMLCanvasElement>("timeline");
const clipName = $<HTMLInputElement>("clipName");
const burnSel = $<HTMLSelectElement>("burnSel");
const resSel = $<HTMLSelectElement>("resSel");
const sizeSel = $<HTMLSelectElement>("sizeSel");
const startBtn = $<HTMLButtonElement>("startBtn");
const playBtn = $<HTMLButtonElement>("playBtn");
const playClipBtn = $<HTMLButtonElement>("playClipBtn");
const endBtn = $<HTMLButtonElement>("endBtn");
const zoomBtn = $<HTMLButtonElement>("zoomBtn");
const helpEl = $("help");
const helpCard = helpEl.querySelector<HTMLElement>(".modal-card");

// ───────────────────────── state ─────────────────────────
type Marker = { position: number; frame: number; name: string };
let movie: MovieInfo | null = null;
let fps = 24;
let duration = 0;
let loadToken = 0;
let audioIdx: number | null = null;
let compatWanted = false;
let inF: number | null = null; // in frame (inclusive)
let outF: number | null = null; // out frame (inclusive)
let shuttle = 0; // playback rate: >0 forward, <0 reverse (emulated), 0 stopped
let kHeld = false;
let playUntil: number | null = null;
let userMuted = false;
let view: View = fitView(0);
let markers: Marker[] = []; // watch room markers of the open film (from limb-rum, via the server)
let markerSeq = 0;

// ───────────────────────── time helpers ─────────────────────────
// The pure maths lives in timecode.ts; these bind it to the current movie's frame rate and duration.
const fmtTC = (t: number | null) => fmtTimecode(t, fps);
const parseTC = (str: string) => parseTimecode(str, fps);
const lastFrame = () => lastFrameOf(duration, fps);
const frameOf = (t: number) => frameAt(t, fps, lastFrame());
const timeOf = (f: number) => f / fps;
const mediaNow = () => player.mediaNow();
const pos = () => player.pos();
const curFrame = () => frameOf(pos());
const inT = () => (inF == null ? null : timeOf(inF));
const outEndT = () => (outF == null ? null : timeOf(outF + 1)); // the out frame is included

// ───────────────────────── player ─────────────────────────
const editorUrls = (id: string) => ({
  raw: `/api/movie/${id}/raw`,
  session: `/api/movie/${id}/session`,
  poll: (sid: string) => `/api/session/${sid}`,
});

const player = createPlayer(video, {
  onChange: () => {
    renderInfo();
    renderBanner();
  },
  onNotice: (msg, error) => toast(msg, error ? { error } : {}),
  onFallback: (why) => {
    if (why === "undecodable") {
      const v = movie?.video;
      if (v) {
        toast(
          `This browser can't decode ${v.codec.toUpperCase()}${v.bitDepth > 8 ? ` ${v.bitDepth}-bit` : ""}: using a 720p compatibility preview. Exports still use the original.`,
          { ms: 7000 },
        );
      }
      return;
    }
    if (!movie) return;
    compatWanted = true;
    toast(
      why === "codec-refused"
        ? "The browser refused the video codec: switching to the compatibility preview."
        : "The browser can't play this file directly: switching to the compatibility preview.",
    );
    loadSource(pos());
  },
  onOffset: (keep) => {
    if (shuttle === 0) player.rawSeek(keep);
  },
  onLog: (text) => logDiag(text),
});

async function openMovie(id: string, restore?: { inF?: number; outF?: number }) {
  const token = ++loadToken;
  setShuttle(0);
  let info: MovieInfo;
  try {
    info = await api<MovieInfo>(`/api/movie/${id}`);
  } catch (e) {
    toast(`Cannot open: ${(e as Error).message}`, { error: true });
    return;
  }
  if (token !== loadToken) return;
  movie = info;
  fps = info.video.fps || 24;
  duration = info.duration;
  inF = restore?.inF ?? null;
  outF = restore?.outF ?? null;
  view = fitView(duration);
  markers = [];
  renderCanvasLabel();
  void refreshMarkers();
  const def = info.audio.find((a) => a.default) ?? info.audio[0];
  audioIdx = def?.index ?? null;
  compatWanted = false;
  emptyEl.hidden = true;
  clipName.value = "";
  clipName.placeholder = info.title;
  document.title = `${info.title} — c-limb`;
  search.showOpen(info.title);
  pictures.reset();
  shownFrame = null;
  setFilmShape(info.video.width, info.video.height);
  for (const b of [startBtn, playBtn, endBtn, zoomBtn]) b.disabled = false;
  fillTrackSelects(info);
  updateHash();
  updateInOut();
  await loadSource(inF != null ? timeOf(inF) + 0.0005 : 0);
}

const CANVAS_LABEL = canvas.getAttribute("aria-label") ?? "";
const MARKERS_EVERY_MS = Number(canvas.dataset.markersMs) || 30_000;

/** Latest wins: a reply for a film that is no longer open, or older than the newest request, is dropped. */
async function refreshMarkers() {
  const m = movie;
  if (!m) return;
  const seq = ++markerSeq;
  try {
    const list = await api<Marker[]>(`/api/movie/${m.id}/markers`);
    if (seq !== markerSeq || movie?.id !== m.id) return;
    markers = list;
    renderCanvasLabel();
  } catch {
    // Markers are a convenience: the next tick retries, and the editor works without them.
  }
}

window.setInterval(() => {
  void refreshMarkers();
  pictures.retry();
}, MARKERS_EVERY_MS);

/** The canvas is an image to assistive technology: its label says what the ticks under the ruler are. */
function renderCanvasLabel() {
  const parts = [CANVAS_LABEL];
  if (markers.length) parts.push(`${markers.length} watch room markers: click a tick under the ruler, or press [ and ], to go to one.`);
  canvas.setAttribute("aria-label", parts.join(" "));
}

function fillTrackSelects(m: MovieInfo) {
  audioSel.innerHTML = audioOptions(m.audio, audioIdx);
  audioSel.disabled = m.audio.length < 2;
  audioSel.title = m.audio.length === 1 ? "The film has one sound track" : "";
  subSel.innerHTML = previewSubtitleOptions(m.subtitles);
  subSel.disabled = !m.subtitles.some((s) => s.text);
  burnSel.innerHTML = burnSubtitleOptions(m.subtitles);
  burnSel.disabled = !m.subtitles.length;
  burnSel.title = m.subtitles.length ? "" : "The film has no subtitles";
  subSel.title = subSel.disabled ? "No subtitles that can be shown over the preview" : "";
  removeSubTracks();
}

async function loadSource(startAt: number) {
  const m = movie;
  if (!m) return;
  const token = ++loadToken;
  const loading = player.load(m, editorUrls(m.id), { audio: audioIdx, compat: compatWanted, startAt });
  // load() decides these synchronously, before it waits on the session.
  compatEl.disabled = !player.decodable();
  compatEl.checked = player.compat();
  renderInfo();
  renderBanner();
  if ((await loading) && token === loadToken && startAt > 0) seekTo(startAt);
}

// ───────────────────────── diagnostics (Shift+D) ─────────────────────────
// Events are recorded even while the readout is hidden, so opening it after a stutter shows what led to it.
let diagEvents: DiagEvent[] = [];
let diagTimer = 0;
let lastDropped: number | null = null;
const logDiag = (text: string) => {
  diagEvents = pushEvent(diagEvents, { at: Date.now(), text });
};

function renderDiag() {
  const mode = player.mode();
  const session = player.session();
  const q = (video as HTMLVideoElement & { getVideoPlaybackQuality?: () => VideoPlaybackQuality }).getVideoPlaybackQuality?.();
  const quality = q ? { total: q.totalVideoFrames, dropped: q.droppedVideoFrames } : null;
  const recentDropped = quality && lastDropped !== null ? quality.dropped - lastDropped : null;
  lastDropped = quality?.dropped ?? null;
  const buffered: [number, number][] = [];
  for (let i = 0; i < video.buffered.length; i++) buffered.push([video.buffered.start(i), video.buffered.end(i)]);
  diagEl.textContent = diagnosticsLines({
    mode,
    sessionId: session?.id ?? null,
    offset: player.offset(),
    currentTime: video.currentTime || 0,
    playbackRate: video.playbackRate,
    paused: video.paused,
    seeking: video.seeking,
    readyState: video.readyState,
    buffered,
    ready: mode === "direct" || !session || session.done ? null : session.remuxed,
    duration,
    quality,
    recentDropped,
    events: diagEvents,
    now: Date.now(),
  }).join("\n");
}

function toggleDiag() {
  diagEl.hidden = !diagEl.hidden;
  clearInterval(diagTimer);
  lastDropped = null;
  if (diagEl.hidden) return;
  renderDiag();
  diagTimer = window.setInterval(renderDiag, 1000);
}

video.addEventListener("seeking", () => logDiag(`seek to ${fmtTC(mediaNow())}`));
video.addEventListener("stalled", () => logDiag("stalled: no data arriving"));
video.addEventListener("ratechange", () => logDiag(`speed ×${video.playbackRate.toFixed(2)}`));

function renderInfo() {
  const mode = player.mode();
  const session = player.session();
  if (!movie) {
    infoEl.innerHTML = "";
    return;
  }
  const v = movie.video;
  const a = movie.audio.find((x) => x.index === audioIdx);
  const badge = mode === "direct" ? "DIRECT" : mode === "remux" ? "REMUX" : "COMPAT";
  const tip =
    mode === "direct"
      ? "The original file is streamed as-is"
      : mode === "remux"
        ? "Video stream copied untouched into HLS; audio converted only if needed"
        : "720p H.264 preview transcode";
  // Session ids end in "-c" when the audio is copied (see playback.ts).
  const converted = mode !== "direct" && !!session && !session.id.endsWith("-c");
  const audio = a ? ` · ${esc(a.codec)}${converted ? " → aac" : ""}` : "";
  infoEl.innerHTML =
    `<span class="badge ${mode}" title="${tip}">${badge}</span><b>${esc(v.codec)}</b> ${v.width}×${v.height}` +
    `${v.bitDepth > 8 ? ` ${v.bitDepth}-bit` : ""}${v.hdr ? " HDR" : ""} · ${fps.toFixed(3).replace(/\.?0+$/, "")} fps${audio}`;
}

function renderBanner() {
  const mode = player.mode();
  const session = player.session();
  if (!movie || mode === "direct" || !session || session.done) {
    bannerEl.hidden = true;
    return;
  }
  const pct = duration ? Math.min(100, (session.remuxed / duration) * 100) : 0;
  const ready = `${fmtShortTime(session.remuxed)} / ${fmtShortTime(duration)} ready · ${pct.toFixed(0)}%`;
  bannerEl.hidden = false;
  bannerEl.textContent =
    mode === "remux" ? `Remuxing (video copied, no re-encode): ${ready}` : `Compatibility preview (720p transcode): ${ready}`;
}

// ───────────────────────── seeking ─────────────────────────
let lastLimitToast = 0;

function seekTo(t: number) {
  if (!movie) return;
  const max = player.available();
  let target = clamp(t, 0, Math.max(0, duration - 1 / fps));
  if (target > max - 0.5 && max < duration) {
    target = Math.max(0, max - 1);
    if (Date.now() - lastLimitToast > 3000) {
      lastLimitToast = Date.now();
      toast(`Only ${fmtShortTime(max)} remuxed so far — it keeps going in the background.`, { ms: 2200 });
    }
  }
  player.rawSeek(target);
  view = followView(view, target, duration, fps, true);
}

/**
 * Frame-accurate seek: aim at the middle of the frame. MKV timestamps are rounded to the millisecond, so aiming
 * at the frame's nominal start can land on the previous frame.
 */
const seekFrame = (f: number) => seekTo(timeOf(clamp(f, 0, lastFrame()) + 0.5));

video.addEventListener("waiting", () => {
  spinnerEl.hidden = false;
  logDiag("waiting: buffer ran dry");
});
for (const ev of ["playing", "seeked", "canplay", "pause", "emptied"]) {
  video.addEventListener(ev, () => {
    spinnerEl.hidden = true;
  });
}
video.addEventListener("ended", () => setShuttle(0));
video.addEventListener("click", () => setShuttle(shuttle ? 0 : 1));

// ───────────────────────── shuttle (J/K/L) ─────────────────────────
let revRaf = 0;
let revPos = 0;
let revLast = 0;

function setShuttle(rate: number) {
  shuttle = rate;
  cancelAnimationFrame(revRaf);
  if (rate !== 1) playUntil = null;
  if (!movie || rate === 0) {
    shuttle = 0;
    video.pause();
    video.playbackRate = 1;
    video.muted = userMuted;
  } else if (rate > 0) {
    video.playbackRate = rate;
    video.muted = userMuted || rate > 2;
    video.play().catch(() => {});
  } else {
    // Browsers can't play backwards: emulate it with a chain of seeks.
    video.pause();
    video.muted = true;
    revPos = pos();
    revLast = performance.now();
    revRaf = requestAnimationFrame(reverseTick);
  }
  playBtn.classList.toggle("playing", shuttle !== 0);
  playBtn.setAttribute("aria-label", shuttle ? "Stop" : "Play");
  shuttleEl.hidden = shuttle === 0 || shuttle === 1;
  shuttleEl.textContent = shuttle < 0 ? `◀◀ ${-shuttle}×` : `▶▶ ${shuttle}×`;
}

function reverseTick(now: number) {
  if (shuttle >= 0) return;
  const dt = (now - revLast) / 1000;
  revLast = now;
  revPos = Math.max(0, revPos + shuttle * dt);
  player.rawSeek(revPos);
  if (revPos <= 0) return setShuttle(0);
  revRaf = requestAnimationFrame(reverseTick);
}

function stepFrames(n: number) {
  setShuttle(0);
  seekFrame(curFrame() + n);
}

function toggleMute() {
  userMuted = !userMuted;
  video.muted = userMuted || Math.abs(shuttle) > 2 || shuttle < 0;
  muteBtn.setAttribute("aria-pressed", String(userMuted));
}
muteBtn.addEventListener("click", toggleMute);

// ───────────────────────── in / out ─────────────────────────
function setMarks(m: { inF: number | null; outF: number | null }) {
  inF = m.inF;
  outF = m.outF;
  updateInOut();
}
const setIn = (f: number | null) => setMarks(withIn({ inF, outF }, f));
const setOut = (f: number | null) => setMarks(withOut({ inF, outF }, f));

/** One frame earlier or later: the viewer shows the frame it lands on. */
function nudge(which: "in" | "out", by: number) {
  setShuttle(0);
  setMarks(nudged({ inF, outF }, which, by, lastFrame()));
  goTo(which === "in" ? inF : outF);
}

function goTo(f: number | null) {
  if (f == null) return;
  setShuttle(0);
  seekFrame(f);
}

function playClip() {
  if (inF == null || outF == null) return;
  seekFrame(inF);
  playUntil = outEndT();
  setShuttle(1);
}

function updateInOut() {
  tcIn.value = inF == null ? "" : fmtTC(inT());
  tcOut.value = outF == null ? "" : fmtTC(timeOf(outF));
  const both = inF != null && outF != null;
  tcDur.textContent = inF != null && outF != null ? fmtLength((outF - inF + 1) / fps) : "the clip";
  playClipBtn.disabled = !both;
  for (const id of ["inEarlier", "inLater"]) $<HTMLButtonElement>(id).disabled = inF == null;
  for (const id of ["outEarlier", "outLater"]) $<HTMLButtonElement>(id).disabled = outF == null;
  exportButton.setReady(movie !== null && both);
  exportButton.reset();
  updateHash();
  copyShownFrame();
}

function commitTC(input: HTMLInputElement, which: "in" | "out") {
  if (!movie) return;
  const v = input.value.trim();
  if (!v) {
    which === "in" ? setIn(null) : setOut(null);
    return;
  }
  const t = parseTC(v);
  if (t == null) {
    toast("Timecode format: HH:MM:SS:FF, HH:MM:SS.mmm or seconds", { error: true });
    updateInOut();
    return;
  }
  const f = frameOf(t);
  which === "in" ? setIn(f) : setOut(f);
  seekFrame(f);
}
for (const [el, which] of [
  [tcIn, "in"],
  [tcOut, "out"],
] as const) {
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      commitTC(el, which);
      el.blur();
    } else if (e.key === "Escape") {
      updateInOut();
      el.blur();
    }
    e.stopPropagation();
  });
  el.addEventListener("change", () => commitTC(el, which));
}

audioSel.addEventListener("change", () => {
  audioIdx = audioSel.value === "" ? null : Number(audioSel.value);
  exportButton.reset();
  loadSource(pos());
});
compatEl.addEventListener("change", () => {
  compatWanted = compatEl.checked;
  loadSource(pos());
});

startBtn.addEventListener("click", () => setIn(curFrame()));
endBtn.addEventListener("click", () => setOut(curFrame()));
playBtn.addEventListener("click", () => setShuttle(shuttle ? 0 : 1));
playClipBtn.addEventListener("click", playClip);
for (const [id, which, by] of [
  ["inEarlier", "in", -1],
  ["inLater", "in", 1],
  ["outEarlier", "out", -1],
  ["outLater", "out", 1],
] as const) {
  $(id).addEventListener("click", () => nudge(which, by));
}

// ───────────────────────── pictures: the clip's two ends, the timeline's strip ─────────────────────────
// The server decodes them as an export would, so the first and last frame shown are the clip's own. While one is on its
// way, the copy of the player's picture stands in for it: a mark is nearly always set on the frame being watched.
const STILL_H = 270;
const STRIP_MIN_W = 72;
/** From here on a picture of the strip covers more film than the gap between keyframes: the nearest one will do. */
const NEAR_STEP_S = 10;
/** Marks and view settle before the server is asked: dragging and zooming go through many states. */
const PICTURES_AFTER_MS = 150;

const pictures = createPictures(async ({ frame, exact }, signal) => {
  const res = await fetch(`/api/movie/${movie?.id}/still/${frame}${exact ? "" : "?near=1"}`, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return createImageBitmap(await res.blob());
});

/** The frame the player has stood on since its last seek; null while it plays or before the first picture. */
let shownFrame: number | null = null;
video.addEventListener("seeked", () => {
  // The player may have a newer target already on its way (player.ts).
  if (video.seeking || !movie) return;
  shownFrame = frameOf(mediaNow());
  copyShownFrame();
});
video.addEventListener("playing", () => {
  shownFrame = null;
});

function copyShownFrame() {
  if (shownFrame == null || (shownFrame !== inF && shownFrame !== outF) || !video.videoWidth) return;
  const copy = document.createElement("canvas");
  copy.height = STILL_H;
  copy.width = Math.round((STILL_H * video.videoWidth) / video.videoHeight);
  copy.getContext("2d")?.drawImage(video, 0, 0, copy.width, copy.height);
  pictures.fromPlayer(shownFrame, copy);
}

function setFilmShape(width: number, height: number) {
  if (width > 0 && height > 0) document.documentElement.style.setProperty("--film-ar", (width / height).toFixed(4));
}
// The player knows the shape the film is shown at (anamorphic files are wider than their pixels say).
video.addEventListener("loadedmetadata", () => setFilmShape(video.videoWidth, video.videoHeight));

const edges = ([["stillIn", () => inF] as const, ["stillOut", () => outF] as const] as const).map(([id, mark]) => {
  const button = $<HTMLButtonElement>(id);
  button.addEventListener("click", () => goTo(mark()));
  return { button, mark, canvas: button.querySelector("canvas") as HTMLCanvasElement };
});

let edgesKey = "";
function drawEdges() {
  const size = edges.map((e) => e.canvas.clientWidth).join();
  const key = [inF, outF, pictures.version(), size, window.devicePixelRatio].join("|");
  if (key === edgesKey) return;
  edgesKey = key;
  for (const { button, canvas: c, mark } of edges) {
    const f = mark();
    const picture = f == null ? null : pictures.frame(f);
    button.disabled = f == null;
    button.dataset.state = f == null ? "none" : picture ? "shown" : pictures.failed(f) ? "failed" : "late";
    if (!picture) continue;
    c.width = Math.round(c.clientWidth * (window.devicePixelRatio || 1));
    c.height = Math.round(c.clientHeight * (window.devicePixelRatio || 1));
    c.getContext("2d")?.drawImage(picture, 0, 0, c.width, c.height);
  }
}

let wantedKey = "";
let wantedTimer = 0;
/** Ask for what the page shows: the two ends first, then the strip from left to right. */
function wantPictures(slots: Slot[], step: number) {
  const exact = step / fps < NEAR_STEP_S;
  const list: Wanted[] = [inF, outF].filter((f) => f != null).map((frame) => ({ frame, exact: true }));
  for (const s of slots) list.push({ frame: s.frame, exact });
  const key = `${movie?.id}|${list.map((w) => w.frame).join()}|${exact}`;
  if (key === wantedKey) return;
  wantedKey = key;
  clearTimeout(wantedTimer);
  wantedTimer = window.setTimeout(() => pictures.want(list), PICTURES_AFTER_MS);
}

// ───────────────────────── timeline interaction ─────────────────────────
const ctx = (() => {
  const c = canvas.getContext("2d");
  if (!c) throw new Error("canvas 2d context unavailable");
  return c;
})();
// How far from a bracket still grabs it: a finger needs more than a mouse.
const HANDLE_HIT = 12;
const HANDLE_HIT_TOUCH = 22;
const MARKER_HIT = 5;
// `grab`: where on the bracket it was taken, so that taking it does not move it.
let drag: null | { kind: "in" | "out" | "scrub" | "ov"; ovOffset?: number; grab?: number } = null;
// A click on the track (or on a tick in the ruler) means "watch from here": it plays once released. A press that
// moves further than CLICK_SLOP is a scrub and stays paused, so the frame it was let go on can be marked; the in / out
// handles and the overview strip never play.
const CLICK_SLOP = 4;
let playOnRelease: null | { x: number } = null;
// Two fingers zoom and pan. The first one has already moved the playhead: it goes back when the second lands.
const fingers = new Map<number, number>();
let pinch: null | { gap: number; mid: number } = null;
let beforeTouch = 0;

const W = () => canvas.clientWidth;
const x = (t: number) => xOf(view, W(), t);

function localXY(e: PointerEvent | WheelEvent | MouseEvent) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

function handleAt(px: number, touch = false) {
  const a = inT();
  const b = outEndT();
  return hitHandle(px, a == null ? null : x(a), b == null ? null : x(b), touch ? HANDLE_HIT_TOUCH : HANDLE_HIT);
}

function dragTo(px: number) {
  if (!drag || !movie) return;
  const w = W();
  if (drag.kind === "ov") {
    const s = span(view);
    const start = (px / w) * duration - (drag.ovOffset ?? s / 2);
    view = clampView({ start, end: start + s }, duration, fps);
    return;
  }
  // Auto-pan when dragging against the edges of a zoomed view.
  if (px < 6) view = panView(view, -span(view) * 0.02, duration, fps);
  else if (px > w - 6) view = panView(view, span(view) * 0.02, duration, fps);
  const t = tAt(view, w, clamp(px, 0, w) - (drag.grab ?? 0));
  if (drag.kind === "in") {
    inF = dragInFrame(t, fps, outF, lastFrame());
    updateInOut();
    seekFrame(inF);
  } else if (drag.kind === "out") {
    outF = dragOutFrame(t, fps, inF, lastFrame());
    updateInOut();
    seekFrame(outF);
  } else {
    seekFrame(frameOf(t));
  }
}

function pinchOf() {
  const [a = 0, b = 0] = [...fingers.values()];
  return { gap: Math.max(20, Math.abs(a - b)), mid: (a + b) / 2 };
}

canvas.addEventListener("pointerdown", (e) => {
  if (!movie || e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  const p = localXY(e);
  const touch = e.pointerType === "touch";
  if (touch) {
    fingers.set(e.pointerId, p.x);
    if (fingers.size === 2) {
      if (drag?.kind === "scrub") seekTo(beforeTouch);
      endDrag();
      pinch = pinchOf();
    }
    if (fingers.size > 1) return;
    beforeTouch = pos();
  }
  if (p.y >= OV_Y - 2) {
    const tClick = (p.x / W()) * duration;
    const inside = tClick >= view.start && tClick <= view.end;
    drag = { kind: "ov", ovOffset: inside ? tClick - view.start : span(view) / 2 };
    playOnRelease = null;
    dragTo(p.x);
    return;
  }
  setShuttle(0);
  playOnRelease = { x: p.x };
  if (p.y < RULER_H + 4) {
    // Ruler row only, so a tick never steals the in / out handles in the track.
    const hit = hitMarker(
      p.x,
      markers.map((mk) => x(mk.position)),
      MARKER_HIT,
    );
    const mk = hit == null ? undefined : markers[hit];
    if (mk) {
      seekFrame(mk.frame);
      return;
    }
  }
  const handle = handleAt(p.x, touch);
  const at = handle === "in" ? inT() : handle === "out" ? outEndT() : null;
  drag = { kind: handle ?? "scrub", grab: at == null ? 0 : p.x - x(at) };
  if (handle) playOnRelease = null;
  dragTo(p.x);
});
canvas.addEventListener("pointermove", (e) => {
  const p = localXY(e);
  if (fingers.has(e.pointerId)) fingers.set(e.pointerId, p.x);
  if (pinch) {
    const now = pinchOf();
    view = zoomView(view, tAt(view, W(), pinch.mid), pinch.gap / now.gap, duration, fps);
    view = panView(view, ((pinch.mid - now.mid) / W()) * span(view), duration, fps);
    pinch = now;
    return;
  }
  if (playOnRelease && Math.abs(p.x - playOnRelease.x) > CLICK_SLOP) playOnRelease = null;
  if (drag) return dragTo(p.x);
  canvas.style.cursor = !movie ? "default" : p.y >= OV_Y - 2 ? "grab" : handleAt(p.x) ? "ew-resize" : "crosshair";
});
const endDrag = () => {
  drag = null;
  playOnRelease = null;
};
/** Until both fingers are up, the one left does nothing. */
function liftFinger(id: number) {
  fingers.delete(id);
  if (fingers.size === 0) pinch = null;
}
canvas.addEventListener("pointerup", (e) => {
  liftFinger(e.pointerId);
  const play = playOnRelease !== null && movie !== null;
  endDrag();
  if (play) setShuttle(1);
});
canvas.addEventListener("pointercancel", (e) => {
  liftFinger(e.pointerId);
  endDrag();
});
canvas.addEventListener(
  "wheel",
  (e) => {
    if (!movie) return;
    e.preventDefault();
    const p = localXY(e);
    if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      const d = (e.shiftKey ? e.deltaY || e.deltaX : e.deltaX) * (span(view) / W());
      view = panView(view, d, duration, fps);
    } else {
      // While playing, zoom around the playhead (the view follows it anyway), otherwise around the mouse.
      view = zoomView(view, shuttle !== 0 ? pos() : tAt(view, W(), p.x), 1.0018 ** e.deltaY, duration, fps);
    }
  },
  { passive: false },
);
canvas.addEventListener("dblclick", (e) => {
  if (localXY(e).y >= OV_Y - 2 && movie) view = fitView(duration);
});

const zoomedIn = () => span(view) < duration * 0.98;
function toggleZoom() {
  view = zoomedIn() ? fitView(duration) : clipView(inT(), outEndT(), pos(), duration, fps);
}
zoomBtn.addEventListener("click", toggleZoom);

function renderZoomButton() {
  const text = zoomedIn() ? "Whole film" : inF == null && outF == null ? "Zoom in" : "Zoom to clip";
  if (zoomBtn.textContent !== text) zoomBtn.textContent = text;
}

// ───────────────────────── main loop ─────────────────────────
let lastDrawKey = "";
// The canvas's colours, read from the theme's tokens; read again (and the timeline redrawn) when the theme switches.
const readPalette = () => readTimelinePalette((name) => getComputedStyle(document.documentElement).getPropertyValue(name));
let palette = readPalette();
initThemeToggle($<HTMLButtonElement>("themeBtn"), document.documentElement, localStorage, () => {
  palette = readPalette();
  lastDrawKey = "";
});

function frameLoop() {
  if (movie) {
    const t = mediaNow();
    const tc = fmtTC(pos());
    if (tcNow.textContent !== tc) tcNow.textContent = tc;
    if (playUntil != null && shuttle === 1 && t >= playUntil) {
      playUntil = null;
      setShuttle(0);
      if (outF != null) seekFrame(outF);
    }
    if (shuttle !== 0 && !drag && !pinch) view = followView(view, t, duration, fps);
    renderZoomButton();
  }
  const step = stripStep(span(view) / Math.max(1, W()), fps, STRIP_MIN_W);
  const slots = movie ? stripSlots(view, W(), fps, duration, step) : [];
  if (movie) wantPictures(slots, step);
  drawEdges();
  const snap = movie
    ? {
        duration,
        fps,
        view,
        available: player.available(),
        inT: inT(),
        outEndT: outEndT(),
        playhead: pos(),
        markers: markers.map((mk) => ({ t: mk.position, name: mk.name })),
        pictures: pictures.version(),
      }
    : null;
  const key = timelineKey(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio || 1, snap);
  if (key !== lastDrawKey) {
    lastDrawKey = key;
    drawTimeline(
      canvas,
      ctx,
      snap,
      palette,
      slots.map((slot) => ({ slot, picture: pictures.slot(slot.frame, step) })),
    );
  }
  requestAnimationFrame(frameLoop);
}

// ───────────────────────── keyboard ─────────────────────────
const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;

const search = initSearch((id) => openMovie(id));

window.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    search.focus();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
    e.preventDefault();
    void exportButton.press();
    return;
  }
  if (e.key === "Escape") {
    if (!helpEl.hidden) {
      setHelp(false);
      return;
    }
    closeDrawer();
    (document.activeElement as HTMLElement | null)?.blur?.();
    return;
  }
  if (isTyping(e.target)) return;
  if (e.key === "?") {
    setHelp(helpEl.hidden);
    return;
  }
  if (!movie || e.ctrlKey || e.metaKey) return;

  const key = e.key.toLowerCase();
  let handled = true;
  if (e.altKey && e.code === "KeyX") {
    setMarks({ inF: null, outF: null });
  } else if (key === "k") {
    if (!e.repeat) setShuttle(0);
    kHeld = true;
  } else if (key === "l") {
    if (kHeld) stepFrames(1);
    else if (!e.repeat) setShuttle(nextShuttleRate(shuttle, 1));
  } else if (key === "j") {
    if (kHeld) stepFrames(-1);
    else if (!e.repeat) setShuttle(nextShuttleRate(shuttle, -1));
  } else if (e.key === " ") {
    if (!e.repeat) setShuttle(shuttle ? 0 : 1);
  } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
    const dir = e.key === "ArrowRight" ? 1 : -1;
    if (e.shiftKey) {
      setShuttle(0);
      seekFrame(curFrame() + dir * Math.round(fps));
    } else stepFrames(dir);
  } else if (key === "i" && !e.altKey) {
    if (!e.shiftKey) setIn(curFrame());
    else goTo(inF);
  } else if (key === "o" && !e.altKey) {
    if (!e.shiftKey) setOut(curFrame());
    else goTo(outF);
  } else if (e.key === "/") {
    playClip();
  } else if (e.key === "Home") {
    setShuttle(0);
    seekTo(0);
  } else if (e.key === "End") {
    setShuttle(0);
    seekFrame(lastFrame());
  } else if (e.key === "[" || e.key === "]") {
    // Strictly before / after the playhead; no marker that way, nothing happens.
    const f = nextMarker(
      markers.map((mk) => mk.frame),
      curFrame(),
      e.key === "]" ? 1 : -1,
    );
    if (f != null) {
      setShuttle(0);
      seekFrame(f);
    }
  } else if (e.key === "=" || e.key === "+") {
    view = zoomView(view, pos(), 0.5, duration, fps);
  } else if (e.key === "-" || e.key === "_") {
    view = zoomView(view, pos(), 2, duration, fps);
  } else if (key === "z") {
    if (e.shiftKey) view = fitView(duration);
    else toggleZoom();
  } else if (key === "d" && e.shiftKey) {
    toggleDiag();
  } else if (key === "m") {
    toggleMute();
  } else handled = false;
  if (handled) e.preventDefault();
});
window.addEventListener("keyup", (e) => {
  if (e.key.toLowerCase() === "k") kHeld = false;
});
window.addEventListener("blur", () => {
  kHeld = false;
});

// The help dialog takes focus when it opens and gives it back when it closes; Tab stays inside it (it has no controls).
let helpReturnFocus: HTMLElement | null = null;
function setHelp(open: boolean) {
  if (open === !helpEl.hidden) return;
  helpEl.hidden = !open;
  if (open) {
    helpReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    helpCard?.focus();
  } else {
    helpReturnFocus?.focus();
    helpReturnFocus = null;
  }
}
$("helpBtn").addEventListener("click", () => setHelp(helpEl.hidden));
helpEl.addEventListener("click", (e) => {
  if (e.target === helpEl) setHelp(false);
});
helpEl.addEventListener("keydown", (e) => {
  if (e.key === "Tab") e.preventDefault();
});

// ───────────────────────── export ─────────────────────────
async function createClip() {
  if (!movie) return null;
  if (inF == null || outF == null) {
    toast("Choose a first and a last frame first.", { error: true });
    return null;
  }
  try {
    return await queueClip({
      movieId: movie.id,
      ...exportRange(inF, outF, fps),
      name: clipName.value.trim() || undefined,
      audio: audioIdx,
      subtitle: burnSel.value || null,
      height: resSel.value ? Number(resSel.value) : null,
      maxSizeMB: sizeSel.value ? Number(sizeSel.value) : null,
    });
  } catch (e) {
    toast(`Export failed: ${(e as Error).message}`, { error: true });
    return null;
  }
}
const exportButton = initExportButton(createClip);
clipName.addEventListener("input", exportButton.reset);
for (const sel of [resSel, sizeSel, burnSel]) sel.addEventListener("change", exportButton.reset);

// ───────────────────────── URL state ─────────────────────────
function updateHash() {
  if (!movie) return;
  const p = new URLSearchParams({ m: movie.id });
  if (inF != null) p.set("i", String(inF));
  if (outF != null) p.set("o", String(outF));
  history.replaceState(null, "", `#${p}`);
}

// ───────────────────────── boot ─────────────────────────
initClipsDrawer({ onClips: exportButton.follow, shows: exportButton.shows });
initSubtitlePreview(() => movie?.id ?? null, exportButton.reset);
requestAnimationFrame(frameLoop);

(async function boot() {
  const p = new URLSearchParams(location.hash.slice(1));
  const id = p.get("m");
  if (id) {
    const i = p.get("i");
    const o = p.get("o");
    await openMovie(id, { inF: i != null ? Number(i) : undefined, outF: o != null ? Number(o) : undefined });
  }
  refreshClips();
})();
