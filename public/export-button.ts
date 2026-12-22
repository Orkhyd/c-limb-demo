// The big button at the end of the sentence: it creates the clip, fills up while the clip renders, then copies its link.
import type { Clip } from "../src/types.ts";
import { $, copyText } from "./ui.ts";

type Followed = Pick<Clip, "id" | "status" | "progress" | "videoUrl">;

/** What the button reads. Pure (unit-tested). */
export function exportLabel(sending: boolean, clip: Pick<Clip, "status" | "progress"> | null) {
  if (clip?.status === "done") return "Copy the link";
  if (clip?.status === "running") return `Cutting… ${Math.round(clip.progress * 100)}%`;
  if (clip?.status === "queued") return "Waiting its turn…";
  return sending ? "Cutting…" : "Create clip";
}

export function initExportButton(create: () => Promise<Clip | null>) {
  const button = $<HTMLButtonElement>("exportBtn");
  const label = $("exportLabel");
  const fill = $("exportFill");
  const status = $("exportStatus");
  let ready = false;
  let sending = false;
  let clip: Followed | null = null;
  let request = 0;

  const busy = () => sending || clip?.status === "queued" || clip?.status === "running";

  function render() {
    label.textContent = exportLabel(sending, clip);
    fill.style.width = clip && clip.status !== "done" ? `${(clip.progress * 100).toFixed(1)}%` : "0";
    button.classList.toggle("done", clip?.status === "done");
    // Busy is said, not disabled: disabling a button drops the keyboard focus it holds.
    button.setAttribute("aria-disabled", String(busy()));
    button.disabled = !ready && !busy() && clip?.status !== "done";
  }

  async function press() {
    if (busy()) return;
    if (clip?.status === "done") return copyText(clip.videoUrl, "Link copied. Paste it in Discord.");
    const mine = ++request;
    sending = true;
    status.textContent = "";
    render();
    const made = await create();
    if (mine !== request) return;
    sending = false;
    clip = made;
    render();
  }

  $("exportPanel").addEventListener("submit", (e) => {
    e.preventDefault();
    void press();
  });

  return {
    press,
    setReady(on: boolean) {
      ready = on;
      render();
    },
    /** The sentence changed: the button is about the next clip. One still rendering goes on, and a toast tells its end. */
    reset() {
      if (!sending && !clip) return;
      request++;
      sending = false;
      clip = null;
      status.textContent = "";
      render();
    },
    /** The clips as the server has them now. */
    follow(clips: Clip[]) {
      if (!clip) return;
      const mine = clip;
      const next = clips.find((c) => c.id === mine.id);
      if (next?.status === "done" && mine.status !== "done") status.textContent = "Your clip is ready.";
      // Failed or deleted: back to creating one (the failure has its toast).
      clip = next && next.status !== "error" ? next : null;
      render();
    },
    /** The button itself says this clip is ready, so no toast is needed. */
    shows: (id: string) => clip?.id === id,
  };
}
