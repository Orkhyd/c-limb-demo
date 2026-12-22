// Pure maths of the zoomable timeline: the visible window, coordinates, ruler ticks, handle hit-testing.
// No DOM; unit-tested in test/timeline-math.test.ts.
import { clamp } from "./timecode.ts";

/** Visible part of the movie, in seconds. */
export type View = { start: number; end: number };

export const span = (v: View) => v.end - v.start;
export const xOf = (v: View, width: number, t: number) => ((t - v.start) / span(v)) * width;
export const tAt = (v: View, width: number, x: number) => v.start + (x / width) * span(v);

/** The view never shows less than 40 frames, nor more than the movie. */
const minSpan = (duration: number, fps: number) => Math.min(duration, 40 / fps);

export function clampView(v: View, duration: number, fps: number): View {
  const s = clamp(span(v), minSpan(duration, fps), duration || 1);
  const start = clamp(v.start, 0, Math.max(0, duration - s));
  return { start, end: start + s };
}

export const fitView = (duration: number): View => ({ start: 0, end: duration || 1 });

/** Zoom by `factor` (<1 zooms in) keeping time `t` at the same place on screen. */
export function zoomView(v: View, t: number, factor: number, duration: number, fps: number): View {
  const s = span(v);
  const ns = clamp(s * factor, minSpan(duration, fps), duration || 1);
  const start = t - (t - v.start) * (ns / s);
  return clampView({ start, end: start + ns }, duration, fps);
}

export const panView = (v: View, dt: number, duration: number, fps: number) =>
  clampView({ start: v.start + dt, end: v.end + dt }, duration, fps);

/** Move the view so it shows `t`: centred, or (while playing) with the playhead near the edge it is heading to. */
export function followView(v: View, t: number, duration: number, fps: number, center = false): View {
  if (t >= v.start && t <= v.end) return v;
  const s = span(v);
  const start = center ? t - s / 2 : t < v.start ? t - s * 0.9 : t - s * 0.1;
  return clampView({ start, end: start + s }, duration, fps);
}

/** Labelled tick interval: the smallest "round" step at least 90 px apart. */
export function tickStep(secPerPx: number, fps: number) {
  const steps = [1 / fps, 2 / fps, 5 / fps, 10 / fps, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
  return steps.find((s) => s / secPerPx >= 90) ?? 3600;
}

/** Unlabelled tick interval between two labelled ones. */
export const minorStep = (step: number, fps: number) => (step < 1 ? step / (step >= 5 / fps ? 5 : 1) : step / 5);

/** One picture of the strip: the frame it starts on, and where it sits. */
export type Slot = { frame: number; x: number; width: number };

/** Frames per picture: a power of two, so that zooming in keeps every other picture, at least `minWidth` px wide each. */
export function stripStep(secPerPx: number, fps: number, minWidth: number) {
  let step = 1;
  while (step / fps / secPerPx < minWidth) step *= 2;
  return step;
}

/** The pictures that cover the view. They start on multiples of `step`, so panning slides them instead of changing them. */
export function stripSlots(view: View, width: number, fps: number, duration: number, step: number): Slot[] {
  const out: Slot[] = [];
  const slotWidth = xOf(view, width, view.start + step / fps);
  if (!(slotWidth > 0)) return out;
  const end = Math.min(view.end, duration);
  for (let f = Math.floor((view.start * fps) / step + 1e-6) * step; f / fps < end; f += step) {
    out.push({ frame: f, x: xOf(view, width, f / fps), width: slotWidth });
  }
  return out;
}

/** The clip with a third of its length around it, or a minute around the mark (or the playhead) when it has one end only. */
export function clipView(inT: number | null, outT: number | null, playhead: number, duration: number, fps: number): View {
  if (inT != null && outT != null) {
    const pad = (outT - inT) / 3;
    return clampView({ start: inT - pad, end: outT + pad }, duration, fps);
  }
  const t = inT ?? outT ?? playhead;
  return clampView({ start: t - 30, end: t + 30 }, duration, fps);
}

/** Which handle (if any) is under `x`; the nearer one wins when they overlap. */
export function hitHandle(x: number, inX: number | null, outX: number | null, tolerance: number): "in" | "out" | null {
  const da = inX == null ? Number.POSITIVE_INFINITY : Math.abs(x - inX);
  const db = outX == null ? Number.POSITIVE_INFINITY : Math.abs(x - outX);
  if (Math.min(da, db) > tolerance) return null;
  return da <= db ? "in" : "out";
}

/** Index of the marker tick nearest `x` within `tolerance` px, or null. */
export function hitMarker(x: number, markerXs: number[], tolerance: number): number | null {
  let best: number | null = null;
  let bestD = Number.POSITIVE_INFINITY;
  markerXs.forEach((mx, i) => {
    const d = Math.abs(x - mx);
    if (d <= tolerance && d < bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}

/** The marker frame strictly before (dir -1) or after (dir 1) `current`, or null when there is none. `frames` need not be sorted. */
export function nextMarker(frames: number[], current: number, dir: 1 | -1): number | null {
  let best: number | null = null;
  for (const f of frames) {
    if (dir === 1 ? f > current && (best === null || f < best) : f < current && (best === null || f > best)) best = f;
  }
  return best;
}
