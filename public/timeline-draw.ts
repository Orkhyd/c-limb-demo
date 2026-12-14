// Draws the timeline canvas from a snapshot of the editor state, in the colours of a palette read from the theme's
// tokens (tokens.css), so the canvas follows Nuit and Rose like the rest of the page.
import { clamp, fmtShortTime, fmtTimecode } from "./timecode.ts";
import { minorStep, span, tickStep, type View, xOf } from "./timeline-math.ts";

// Layout (CSS px). Pointer handling in app.ts uses the same rows.
export const RULER_H = 20;
export const TRACK_Y = 22;
export const TRACK_H = 44;
export const OV_Y = 72;
export const OV_H = 14;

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
  /** Watch room markers, as movie times. */
  markers: number[];
};

/** The canvas's colours: the --tl-* tokens, plus the ones it shares with the page. */
export type TimelinePalette = {
  track: string;
  overview: string;
  tick: string;
  tickMajor: string;
  label: string;
  shade: string;
  hatch: string;
  selection: string;
  selectionOverview: string;
  window: string;
  accent: string;
  play: string;
  font: string;
};

/** Nuit's values: what the canvas draws with when a token is missing (a stylesheet not loaded yet, a test page). */
export const NUIT_TIMELINE: TimelinePalette = {
  track: "#262622",
  overview: "#191916",
  tick: "#3d3b35",
  tickMajor: "#5f5c54",
  label: "#8f8b81",
  shade: "rgba(0,0,0,0.45)",
  hatch: "rgba(255,255,255,0.06)",
  selection: "rgba(215,247,91,0.2)",
  selectionOverview: "rgba(215,247,91,0.6)",
  window: "rgba(239,235,227,0.7)",
  accent: "#d7f75b",
  play: "#ff5a4f",
  font: '"Geist Mono", ui-monospace, Menlo, Consolas, monospace',
};

const TOKENS: Record<keyof TimelinePalette, string> = {
  track: "--tl-track",
  overview: "--tl-overview",
  tick: "--tl-tick",
  tickMajor: "--tl-tick-major",
  label: "--dim",
  shade: "--tl-shade",
  hatch: "--tl-hatch",
  selection: "--tl-selection",
  selectionOverview: "--tl-selection-ov",
  window: "--tl-window",
  accent: "--accent",
  play: "--play",
  font: "--mono",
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
        snap.markers.join(";"),
      ].join(",")
    : "-";
  return `${width}x${height}@${dpr}|${state}`;
}

/** Resize the backing store to the CSS size × devicePixelRatio, then draw. `snap` is null before a movie is open. */
export function drawTimeline(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  snap: TimelineSnapshot | null,
  palette: TimelinePalette = NUIT_TIMELINE,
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
  ctx.font = `10px ${palette.font}`;
  ctx.textBaseline = "middle";

  if (!snap?.duration) {
    ctx.fillStyle = palette.label;
    ctx.fillText("timeline", 10, h / 2);
    return;
  }
  const { duration, fps, view, available: av, inT: a, outEndT: b, playhead: p, markers } = snap;
  const x = (t: number) => xOf(view, w, t);
  const ovX = (t: number) => (t / duration) * w;

  // track
  ctx.fillStyle = palette.track;
  ctx.fillRect(0, TRACK_Y, w, TRACK_H);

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

  // selection
  if (a != null || b != null) {
    const xa = x(a ?? 0);
    const xb = x(b ?? duration);
    ctx.fillStyle = palette.selection;
    ctx.fillRect(xa, TRACK_Y, xb - xa, TRACK_H);
  }

  // ruler
  const step = tickStep(span(view) / w, fps);
  const minor = minorStep(step, fps);
  ctx.strokeStyle = palette.tick;
  ctx.beginPath();
  for (let t = Math.floor(view.start / minor) * minor; t <= view.end; t += minor) {
    const tx = Math.round(x(t)) + 0.5;
    ctx.moveTo(tx, RULER_H - 5);
    ctx.lineTo(tx, RULER_H);
  }
  ctx.stroke();
  ctx.strokeStyle = palette.tickMajor;
  ctx.fillStyle = palette.label;
  ctx.beginPath();
  for (let t = Math.floor(view.start / step) * step; t <= view.end + step; t += step) {
    const tx = Math.round(x(t)) + 0.5;
    ctx.moveTo(tx, 4);
    ctx.lineTo(tx, RULER_H);
    ctx.fillText(step < 1 ? fmtTimecode(t, fps) : fmtShortTime(t), tx + 4, 9);
  }
  ctx.stroke();

  // markers: accent ticks hanging under the ruler
  ctx.fillStyle = palette.accent;
  for (const t of markers) {
    const mx = Math.round(x(t));
    if (mx < -4 || mx > w + 4) continue;
    ctx.fillRect(mx - 1, RULER_H - 8, 2, 12);
  }

  // in / out handles
  const handle = (t: number, dir: 1 | -1) => {
    const hx = Math.round(x(t));
    if (hx < -10 || hx > w + 10) return;
    ctx.fillStyle = palette.accent;
    ctx.fillRect(hx - (dir === 1 ? 0 : 3), TRACK_Y - 2, 3, TRACK_H + 4);
    ctx.beginPath();
    ctx.moveTo(hx, TRACK_Y - 2);
    ctx.lineTo(hx + dir * 11, TRACK_Y - 2);
    ctx.lineTo(hx + dir * 11, TRACK_Y + 5);
    ctx.lineTo(hx, TRACK_Y + 12);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(hx, TRACK_Y + TRACK_H + 2);
    ctx.lineTo(hx + dir * 11, TRACK_Y + TRACK_H + 2);
    ctx.lineTo(hx + dir * 11, TRACK_Y + TRACK_H - 5);
    ctx.lineTo(hx, TRACK_Y + TRACK_H - 12);
    ctx.closePath();
    ctx.fill();
  };
  if (a != null) handle(a, 1);
  if (b != null) handle(b, -1);

  // playhead
  const xp = Math.round(x(p)) + 0.5;
  if (xp >= 0 && xp <= w) {
    ctx.strokeStyle = palette.play;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(xp, 0);
    ctx.lineTo(xp, TRACK_Y + TRACK_H);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.fillStyle = palette.play;
    ctx.beginPath();
    ctx.moveTo(xp - 6, 0);
    ctx.lineTo(xp + 6, 0);
    ctx.lineTo(xp, 8);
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
    const xa = ovX(a ?? 0);
    ctx.fillRect(xa, OV_Y, Math.max(2, ovX(b ?? duration) - xa), OV_H);
  }
  const vx = ovX(view.start);
  const vw = Math.max(4, ovX(view.end) - vx);
  ctx.strokeStyle = palette.window;
  ctx.strokeRect(vx + 0.5, OV_Y + 0.5, vw - 1, OV_H - 1);
  ctx.fillStyle = palette.play;
  ctx.fillRect(ovX(p) - 1, OV_Y, 2, OV_H);
}
