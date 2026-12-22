// Subtitle preview in the player: the <select> wiring around subtitle-track.ts.
import { createSubtitleTrack } from "./subtitle-track.ts";
import { $, toast } from "./ui.ts";

let track: ReturnType<typeof createSubtitleTrack> | null = null;

/** Remove the current preview track; also cancels a fetch still in progress. */
export function removeSubTracks() {
  track?.clear();
}

/** `onClipSubtitles`: the clip's subtitles changed because of the on-screen menu. */
export function initSubtitlePreview(movieId: () => string | null, onClipSubtitles: () => void) {
  const t = createSubtitleTrack($<HTMLVideoElement>("video"), (msg, error) => toast(msg, error ? { error } : { ms: 4000 }));
  track = t;
  const subSel = $<HTMLSelectElement>("subSel");
  const burnSel = $<HTMLSelectElement>("burnSel");

  async function show() {
    t.clear();
    const key = subSel.value;
    const id = movieId();
    if (key && id) await t.show(`/api/movie/${id}/subs/${key}`);
  }

  subSel.addEventListener("change", () => {
    const key = subSel.value;
    // A track put on screen is also the clip's.
    if (key && [...burnSel.options].some((o) => o.value === key)) {
      burnSel.value = key;
      onClipSubtitles();
    }
    void show();
  });
  // And the clip's track goes on screen, so the preview is what the clip will be.
  burnSel.addEventListener("change", () => {
    const key = burnSel.value;
    if (!key || key === subSel.value) return;
    const shown = [...subSel.options].some((o) => o.value === key && !o.disabled);
    subSel.value = shown ? key : "";
    if (!shown) toast("These subtitles are pictures: they will be in the clip, but can't be shown here.", { ms: 5000 });
    void show();
  });
}
