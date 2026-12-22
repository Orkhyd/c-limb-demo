// Draws the timeline canvas from a snapshot of the editor state, in the colours of a palette read from the theme's
// tokens (tokens.css), so the canvas follows Nuit and Rose like the rest of the page.
import type { Picture } from "./pictures.ts";
import { clamp, fmtShortTime, fmtTimecode } from "./timecode.ts";
import { minorStep, type Slot, span, tickStep, type View, xOf } from "./timeline-math.ts";

// Layout (CSS px), 128 in all (.timeline in style.css). Pointer handling in app.ts uses the same rows.
export const RULER_H = 22;
export const TRACK_Y = 28;
export const TRACK_H = 76;
export const OV_Y = 116;
export const OV_H = 10;
/** The brackets around the clip: their thickness, how far their arms reach over it, and how far above and below. */
const BRACKET = 7;
const ARM = 12;
const OVERHANG = 6;

export type TimelineSnapshot = {
  duration: number;
  fps: number;
  view: View;
  /** Seconds playable so far (the rest is still being remuxed). */
  available: number;
  inT: number | null;
  /** End of the out frame (the out frame is included). */
  outEndT: number | null;
  playhead: number;
  /** Watch room markers: movie time and who left it. */
  markers: { t: number; name: string }[];
  /** The pictures' version (pictures.ts): changes when one arrives. */
  pictures: number;
};

/** The pictures along the track, each with the slot it fills. */
export type Strip = { slot: Slot; picture: Picture | null }[];

/** The canvas's colours: the --tl-* tokens, plus the ones it shares with the page. */
export type TimelinePalette = {
  track: string;
  overview: string;
  tick: string;
  tickMajor: string;
  label: string;
  shade: string;
  hatch: string;
  outside: string;
  selectionOverview: string;
  window: string;
  accent: string;
  play: string;
  marker: string;
  marker2: string;
  font: string;
  nameFont: string;
};

/** Nuit's values: what the canvas draws with when a token is missing (a stylesheet not loaded yet, a test page). */
export const NUIT_TIMELINE: TimelinePalette = {
  track: "#262622",
  overview: "#191916",
  tick: "#3d3b35",
  tickMajor: "#5f5c54",
  label: "#a8a49a",
  shade: "rgba(0,0,0,0.45)",
  hatch: "rgba(255,255,255,0.06)",
  outside: "rgba(8,8,7,0.6)",
  selectionOverview: "rgba(255,188,0,0.75)",
  window: "rgba(239,235,227,0.7)",
  accent: "#ffbc00",
  play: "#fff",
  marker: "#7cc4ff",
  marker2: "#ff9d7a",
  font: '"Geist Mono", ui-monospace, Menlo, Consolas, monospace',
  nameFont: '"Geist", ui-sans-serif, system-ui, sans-serif',
};

const TOKENS: Record<keyof TimelinePalette, string> = {
  track: "--tl-track",
  overview: "--tl-overview",
  tick: "--tl-tick",
  tickMajor: "--tl-tick-major",
  label: "--dim",
  shade: "--tl-shade",
  hatch: "--tl-hatch",
  outside: "--tl-outside",
  selectionOverview: "--tl-selection-ov",
  window: "--tl-window",
  accent: "--accent",
  play: "--play",
  marker: "--tl-marker",
  marker2: "--tl-marker-2",
  font: "--mono",
  nameFont: "--sans",
};

/** The palette from the theme's tokens; `token` reads one (getComputedStyle(root).getPropertyValue). A token that
 *  reads empty keeps Nuit's value. Tokens must be plain colours (no var() or color-mix()): the canvas takes them as is. */
export function readTimelinePalette(token: (name: string) => string): TimelinePalette {
  const palette = { ...NUIT_TIMELINE };
  for (const key of Object.keys(TOKENS) as (keyof TimelinePalette)[]) {
    const value = token(TOKENS[key]).trim();
    if (value) palette[key] = value;
  }
  return palette;
}

/** Everything the drawing depends on: the frame loop redraws only when this changes, so an idle editor costs no paint. */
export function timelineKey(width: number, height: number, dpr: number, snap: TimelineSnapshot | null) {
  const state = snap
    ? [
        snap.duration,
        snap.fps,
        snap.view.start,
        snap.view.end,
        snap.available,
        snap.inT,
        snap.outEndT,
        snap.playhead,
        snap.markers.map((m) => `${m.t}:${m.name}`).join(";"),
        snap.pictures,
      ].join(",")
    : "-";
  return `${width}x${height}@${dpr}|${state}`;
}

/** Fill `w` × `h` with the picture, cropping what does not fit (object-fit: cover). */
function drawCover(ctx: CanvasRenderingContext2D, p: Picture, x: number, y: number, w: number, h: number) {
  const scale = Math.max(w / p.width, h / p.height);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(p, (p.width - sw) / 2, (p.height - sh) / 2, sw, sh, x, y, w, h);
}

type NameTag = { x: number; left: number; right: number; name: string; color: string; shown: boolean };

/** Where each marker's name goes: centred on its tick, left out when the one before it is in the way. */
function nameTags(ctx: CanvasRenderingContext2D, snap: TimelineSnapshot, palette: TimelinePalette, w: number): NameTag[] {
  const people = [...new Set(snap.markers.map((m) => m.name))];
  const tags: NameTag[] = [];
  let free = 0;
  for (const m of snap.markers) {
    const mx = Math.round(xOf(snap.view, w, m.t));
    if (mx < -4 || mx > w + 4) continue;
    const width = ctx.measureText(m.name).width;
    const left = clamp(mx - width / 2, 0, Math.max(0, w - width));
    const shown = left >= free;
    if (shown) free = left + width + 10;
    const color = people.indexOf(m.name) % 2 ? palette.marker2 : palette.marker;
    tags.push({ x: mx, left, right: left + width, name: m.name, color, shown });
  }
  return tags;
}

/** Resize the backing store to the CSS size × devicePixelRatio, then draw. `snap` is null before a movie is open. */
export function drawTimeline(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  snap: TimelineSnapshot | null,
  palette: TimelinePalette = NUIT_TIMELINE,
  strip: Strip = [],
) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.textBaseline = "middle";

  // track
  ctx.fillStyle = palette.track;
  ctx.fillRect(0, TRACK_Y, w, TRACK_H);
  if (!snap?.duration) {
    ctx.fillStyle = palette.overview;
    ctx.fillRect(0, OV_Y, w, OV_H);
    return;
  }
  const { duration, fps, view, available: av, inT: a, outEndT: b, playhead: p } = snap;
  const x = (t: number) => xOf(view, w, t);
  const ovX = (t: number) => (t / duration) * w;

  // the film
  for (const { slot, picture } of strip) {
    if (picture) drawCover(ctx, picture, slot.x, TRACK_Y, slot.width, TRACK_H);
  }

  // not yet remuxed: dimmed and hatched
  if (av < duration) {
    const x0 = clamp(x(av), 0, w);
    ctx.fillStyle = palette.shade;
    ctx.fillRect(x0, TRACK_Y, w - x0, TRACK_H);
    ctx.strokeStyle = palette.hatch;
    ctx.beginPath();
    for (let hx = x0 - (x0 % 8); hx < w + TRACK_H; hx += 8) {
      ctx.moveTo(Math.max(x0, hx), TRACK_Y + TRACK_H);
      ctx.lineTo(Math.max(x0, hx + TRACK_H), TRACK_Y);
    }
    ctx.stroke();
  }

  // outside the clip
  const xa = a == null ? null : Math.round(x(a));
  const xb = b == null ? null : Math.round(x(b));
  ctx.fillStyle = palette.outside;
  if (xa != null && xa > 0) ctx.fillRect(0, TRACK_Y, Math.min(xa, w), TRACK_H);
  if (xb != null && xb < w) ctx.fillRect(Math.max(xb, 0), TRACK_Y, w - Math.max(xb, 0), TRACK_H);

  // ruler; a label gives way to a marker's name
  ctx.font = `500 13px ${palette.nameFont}`;
  const tags = nameTags(ctx, snap, palette, w);
  ctx.font = `11px ${palette.font}`;
  const step = tickStep(span(view) / w, fps);
  const minor = minorStep(step, fps);
  ctx.strokeStyle = palette.tick;
  ctx.beginPath();
  for (let t = Math.floor(view.start / minor) * minor; t <= view.end; t += minor) {
    const tx = Math.round(x(t)) + 0.5;
    ctx.moveTo(tx, RULER_H - 4);
    ctx.lineTo(tx, RULER_H);
  }
  ctx.stroke();
  ctx.strokeStyle = palette.tickMajor;
  ctx.fillStyle = palette.label;
  ctx.beginPath();
  for (let t = Math.floor(view.start / step) * step; t <= view.end + step; t += step) {
    const tx = Math.round(x(t)) + 0.5;
    ctx.moveTo(tx, RULER_H - 7);
    ctx.lineTo(tx, RULER_H);
    const label = step < 1 ? fmtTimecode(t, fps) : fmtShortTime(t);
    const right = tx + 4 + ctx.measureText(label).width;
    if (!tags.some((tag) => tag.shown && tag.left < right + 6 && tag.right > tx - 2)) ctx.fillText(label, tx + 4, 9);
  }
  ctx.stroke();

  // watch room markers
  ctx.font = `500 13px ${palette.nameFont}`;
  for (const tag of tags) {
    ctx.fillStyle = tag.color;
    if (tag.shown) ctx.fillText(tag.name, tag.left, 8);
    ctx.fillRect(tag.x - 1, tag.shown ? 16 : 6, 2, TRACK_Y - (tag.shown ? 16 : 6));
  }

  // the clip's brackets: outside it, so the first and last pictures stay whole; their arms never cross
  const reach = xa != null && xb != null ? Math.min(ARM, (xb - xa) / 2) : ARM;
  const bracket = (at: number, dir: 1 | -1) => {
    if (at < -ARM || at > w + ARM) return;
    const top = TRACK_Y - OVERHANG;
    const height = TRACK_H + OVERHANG * 2;
    const back = dir === 1 ? at - BRACKET : at;
    const arm = dir === 1 ? at : at - reach;
    ctx.fillStyle = palette.accent;
    ctx.fillRect(back, top, BRACKET, height);
    ctx.fillRect(arm, top, reach, BRACKET);
    ctx.fillRect(arm, top + height - BRACKET, reach, BRACKET);
  };
  if (xa != null) bracket(xa, 1);
  if (xb != null) bracket(xb, -1);

  // playhead
  const xp = Math.round(x(p));
  if (xp >= 0 && xp <= w) {
    ctx.fillStyle = palette.play;
    ctx.fillRect(xp - 1, RULER_H - 4, 2, TRACK_Y + TRACK_H + OVERHANG + 2 - (RULER_H - 4));
    ctx.beginPath();
    ctx.moveTo(xp - 7, RULER_H - 6);
    ctx.lineTo(xp + 7, RULER_H - 6);
    ctx.lineTo(xp, RULER_H + 3);
    ctx.closePath();
    ctx.fill();
  }

  // overview strip: whole movie, view window, selection, playhead
  ctx.fillStyle = palette.overview;
  ctx.fillRect(0, OV_Y, w, OV_H);
  if (av < duration) {
    ctx.fillStyle = palette.shade;
    ctx.fillRect(ovX(av), OV_Y, w - ovX(av), OV_H);
  }
  if (a != null || b != null) {
    ctx.fillStyle = palette.selectionOverview;
    const from = ovX(a ?? 0);
    ctx.fillRect(from, OV_Y, Math.max(2, ovX(b ?? duration) - from), OV_H);
  }
  // The window only says something once the timeline shows a part of the film.
  if (span(view) < duration * 0.999) {
    const vx = ovX(view.start);
    const vw = Math.max(4, ovX(view.end) - vx);
    ctx.strokeStyle = palette.window;
    ctx.strokeRect(vx + 0.5, OV_Y + 0.5, vw - 1, OV_H - 1);
  }
  ctx.fillStyle = palette.play;
  ctx.fillRect(ovX(p) - 1, OV_Y, 2, OV_H);
}
