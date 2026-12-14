// A WebVTT preview <track> on a video: fetch the extracted file (polling while the server extracts it), show it.
import { sleep } from "./ui.ts";

export function createSubtitleTrack(video: HTMLVideoElement, notify: (msg: string, error: boolean) => void) {
  let token = 0;
  let blobUrl: string | null = null;

  /** Remove the current track; also cancels a fetch still in progress. */
  function clear() {
    token++;
    for (const t of video.querySelectorAll("track")) t.remove();
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    blobUrl = null;
  }

  /** A newer call (or `clear`) cancels an older one still waiting on the server. */
  async function show(url: string | null) {
    clear();
    if (!url) return;
    const mine = token;
    let announced = false;
    for (;;) {
      const res = await fetch(url);
      if (mine !== token) return;
      if (res.status === 202) {
        if (!announced) notify("Extracting subtitles from the file…", false);
        announced = true;
        await sleep(1500);
        continue;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        notify(`Subtitles: ${(body as { error?: string }).error ?? res.status}`, true);
        return;
      }
      const text = await res.text();
      if (mine !== token) return;
      blobUrl = URL.createObjectURL(new Blob([text], { type: "text/vtt" }));
      const tr = document.createElement("track");
      tr.kind = "subtitles";
      tr.src = blobUrl;
      tr.default = true;
      video.append(tr);
      tr.track.mode = "showing";
      return;
    }
  }

  return { show, clear };
}
