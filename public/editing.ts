// Pure editing rules: in/out marks, export range, shuttle speeds. No DOM; unit-tested in test/editing.test.ts.
import { clamp, frameAt } from "./timecode.ts";

/** In and out frames, both inclusive. */
export type Marks = { inF: number | null; outF: number | null };

/** Setting the in point after the out point clears the out point. */
export const withIn = (m: Marks, f: number | null): Marks => ({ inF: f, outF: f != null && m.outF != null && m.outF < f ? null : m.outF });

/** Setting the out point before the in point clears the in point. */
export const withOut = (m: Marks, f: number | null): Marks => ({ inF: f != null && m.inF != null && m.inF > f ? null : m.inF, outF: f });

/** One mark moved by `by` frames; it stops at the other mark and at the ends of the film. */
export function nudged(m: Marks, which: "in" | "out", by: number, lastFrame: number): Marks {
  if (which === "in") return m.inF == null ? m : { ...m, inF: clamp(m.inF + by, 0, m.outF ?? lastFrame) };
  return m.outF == null ? m : { ...m, outF: clamp(m.outF + by, m.inF ?? 0, lastFrame) };
}

/**
 * Seconds sent to the server for an export. Half a frame of margin on both sides: ffmpeg keeps frames with
 * pts >= start, and ms-rounded timestamps would otherwise drop the in frame or add one after the out frame.
 */
export const exportRange = (inF: number, outF: number, fps: number) => ({ start: Math.max(0, (inF - 0.5) / fps), end: (outF + 0.5) / fps });

/** Frame for the in handle dragged to time `t`: snaps to the nearest frame start, never past the out point. */
export const dragInFrame = (t: number, fps: number, outF: number | null, lastFrame: number) =>
  Math.min(frameAt(t + 0.5 / fps, fps, lastFrame), outF ?? lastFrame);

/** Frame for the out handle dragged to time `t` (the handle sits at the end of the out frame), never before the in point. */
export const dragOutFrame = (t: number, fps: number, inF: number | null, lastFrame: number) =>
  clamp(Math.max(Math.round(t * fps) - 1, inF ?? 0), 0, lastFrame);

export const MAX_SHUTTLE = 16;

/** J/L ramp: the first press plays at 1×, each further press in the same direction doubles, up to 16×. */
export function nextShuttleRate(rate: number, dir: 1 | -1) {
  if (dir > 0) return rate <= 0 ? 1 : Math.min(rate * 2, MAX_SHUTTLE);
  return rate >= 0 ? -1 : Math.max(rate * 2, -MAX_SHUTTLE);
}
