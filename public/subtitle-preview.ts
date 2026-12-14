// Subtitle preview in the player: the <select> wiring around subtitle-track.ts.
import { createSubtitleTrack } from "./subtitle-track.ts";
import { $, toast } from "./ui.ts";

let track: ReturnType<typeof createSubtitleTrack> | null = null;

/** Remove the current preview track; also cancels a fetch still in progress. */
export function removeSubTracks() {
  track?.clear();
}

export function initSubtitlePreview(movieId: () => string | null) {
  const t = createSubtitleTrack($<HTMLVideoElement>("video"), (msg, error) => toast(msg, error ? { error } : { ms: 4000 }));
  track = t;
  const subSel = $<HTMLSelectElement>("subSel");
  const burnSel = $<HTMLSelectElement>("burnSel");

  subSel.addEventListener("change", async () => {
    t.clear();
    const key = subSel.value;
    // Previewing a track preselects it for burn-in.
    if (key && [...burnSel.options].some((o) => o.value === key)) burnSel.value = key;
    const id = movieId();
    if (!key || !id) return;
    await t.show(`/api/movie/${id}/subs/${key}`);
  });
}
