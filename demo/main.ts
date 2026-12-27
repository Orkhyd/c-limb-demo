import { createSubtitleTrack } from "../public/subtitle-track.ts";
import { fmtTimecode } from "../public/timecode.ts";
import { $, toast } from "../public/ui.ts";
import type { Clip } from "../src/types.ts";
import { createDemoBackend, prepareDemoDb } from "./backend.ts";
import { FILM_BY_ID } from "./catalog.ts";
import { startDemo } from "./kit/index.ts";
import { createDemoStills } from "./stills.ts";

const DEFAULT_HASH = "#m=nocturne-station-9&i=144&o=432";

function installVideoSrcRewrite(): void {
  const video = document.getElementById("video");
  if (!(video instanceof HTMLVideoElement)) return;
  const proto = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "src");
  if (!proto?.set || !proto.get) return;
  const nativeSet = proto.set;
  const nativeGet = proto.get;
  Object.defineProperty(video, "src", {
    configurable: true,
    get() {
      return nativeGet.call(this);
    },
    set(value: string) {
      const m = /^\/api\/movie\/([^/]+)\/raw$/.exec(value);
      if (m) {
        const film = FILM_BY_ID.get(decodeURIComponent(m[1]));
        if (film) {
          nativeSet.call(this, film.mediaPath);
          return;
        }
      }
      nativeSet.call(this, value);
    },
  });
}

function createClipPreviewModal() {
  const modal = document.createElement("dialog");
  modal.className = "demo-clip-modal";
  modal.setAttribute("aria-labelledby", "demoClipTitle");
  modal.innerHTML = `
    <div class="demo-clip-card">
      <header>
        <div><small id="demoReel"></small><h2 id="demoClipTitle"></h2></div>
        <button type="button" class="quiet" id="demoClose">Close</button>
      </header>
      <video id="demoVideo" playsinline aria-label="Clip preview"></video>
      <div class="demo-scrub">
        <button type="button" id="demoPlay">Play</button>
        <input type="range" id="demoFrame" aria-label="Frame in clip" />
        <span id="demoClock"></span>
      </div>
      <div class="demo-marks">
        <button type="button" class="quiet" id="demoFirst">First frame <b></b></button>
        <span id="demoCount"></span>
        <button type="button" class="quiet" id="demoLast">Last frame <b></b></button>
      </div>
      <footer>
        <a id="demoSource" download>Download source reel</a>
        <button type="button" id="demoCopy">Copy local preview link</button>
      </footer>
      <p role="status" id="demoMessage"></p>
    </div>`;
  document.body.append(modal);
  const video = $<HTMLVideoElement>("demoVideo");
  const slider = $<HTMLInputElement>("demoFrame");
  const play = $<HTMLButtonElement>("demoPlay");
  const message = $("demoMessage");
  const subtitles = createSubtitleTrack(video, (text) => {
    message.textContent = text;
  });
  let first = 0,
    last = 0,
    fps = 24,
    tick = 0,
    generation = 0;
  let pageUrl = "";
  const timecode = (frame: number) => fmtTimecode(frame / fps, fps);

  function display(frame: number) {
    slider.valueAsNumber = frame;
    $("demoClock").textContent = timecode(frame);
    slider.setAttribute("aria-valuetext", timecode(frame));
  }
  function seek(frame: number) {
    video.pause();
    video.currentTime = (frame + 0.5) / fps;
    display(frame);
  }
  function update() {
    const frame = Math.floor(video.currentTime * fps);
    if (frame >= last) {
      seek(last);
      return;
    }
    display(Math.max(first, frame));
    if (!video.paused) tick = requestAnimationFrame(update);
  }
  function toggle() {
    if (!video.paused) return video.pause();
    if (slider.valueAsNumber >= last) seek(first);
    const mine = generation;
    video.play().catch(() => {
      if (mine === generation && video.error) message.textContent = "The browser could not play this reel.";
    });
  }
  video.onplay = () => {
    play.textContent = "Pause";
    cancelAnimationFrame(tick);
    tick = requestAnimationFrame(update);
  };
  video.onpause = () => {
    play.textContent = "Play";
    cancelAnimationFrame(tick);
  };
  video.onended = () => seek(last);
  play.onclick = toggle;
  slider.oninput = () => seek(slider.valueAsNumber);
  $("demoFirst").onclick = () => seek(first);
  $("demoLast").onclick = () => seek(last);
  $("demoClose").onclick = () => modal.close();
  modal.onclick = (event) => {
    if (event.target === modal) modal.close();
  };
  modal.onkeydown = (event) => {
    event.stopPropagation();
    if (event.key === "," || event.key === ".") {
      event.preventDefault();
      seek(Math.min(last, Math.max(first, slider.valueAsNumber + (event.key === "." ? 1 : -1))));
    }
  };
  modal.onclose = () => {
    generation++;
    cancelAnimationFrame(tick);
    subtitles.clear();
    video.pause();
    video.removeAttribute("src");
    video.load();
    const url = new URL(location.href);
    url.searchParams.delete("clip");
    history.replaceState(null, "", url);
  };
  $("demoCopy").onclick = async () => {
    const mine = generation;
    try {
      await navigator.clipboard.writeText(pageUrl);
      if (mine === generation) message.textContent = "Copied. This link opens in this browser.";
    } catch {
      if (mine === generation) message.textContent = pageUrl;
    }
  };
  return async (clipId: string) => {
    const mine = ++generation;
    const res = await fetch(`/api/clips/${encodeURIComponent(clipId)}`);
    const clip = res.ok ? ((await res.json()) as Clip) : null;
    if (mine !== generation) return;
    const film = clip && FILM_BY_ID.get(clip.movieId);
    if (!clip || !film) {
      toast("This clip isn’t saved in this browser.", { error: true });
      return;
    }
    if ($("playBtn").classList.contains("playing")) $("playBtn").click();
    fps = film.info.video.fps;
    first = Math.round(clip.start * fps);
    last = Math.round(clip.end * fps) - 1;
    const count = last - first + 1;
    slider.min = String(first);
    slider.max = String(last);
    slider.disabled = play.disabled = count === 1;
    $("demoReel").textContent = `${film.info.title} · ${fps} fps`;
    $("demoClipTitle").textContent = clip.name;
    $("demoFirst").lastElementChild?.replaceChildren(timecode(first));
    $("demoLast").lastElementChild?.replaceChildren(timecode(last));
    $("demoCount").textContent = `${count} ${count === 1 ? "frame" : "frames"} · ${(count / fps).toFixed(2)} s`;
    message.textContent = "Preview links work in this browser only.";
    pageUrl = clip.pageUrl;
    $<HTMLAnchorElement>("demoSource").href = film.mediaPath;
    video.muted = $<HTMLVideoElement>("video").muted;
    video.src = film.mediaPath;
    if (clip.options.subtitle) void subtitles.show(`/api/movie/${film.info.id}/subs/${encodeURIComponent(clip.options.subtitle)}`);
    modal.showModal();
    video.onloadedmetadata = () => {
      if (mine !== generation) return;
      seek(first);
      if (count > 1) toggle();
    };
  };
}

let createdId = "";
await startDemo({
  storageKey: "c-limb-demo:db:v1",
  wasmUrl: "/sql-wasm.wasm",
  banner: {
    appName: "c-limb",
    tagline: "Frame-accurate clip cutter · DaVinci-style J/K/L & I/O shortcuts",
    accent: "#ffbc00",
    tone: "dark",
    repoUrl: "https://github.com/Orkhyd/c-limb-demo",
    tips: [
      "Shuttle backward with J, stop with K and play forward with L. Mark your first and last frames with I and O.",
      "Step one frame back with , or forward with . to refine a cut.",
      "Click a named tick or press [ and ] to jump between limb-rum bookmarks.",
      "Choose Create clip, then Preview clip. Tap either timecode to check the cut.",
    ],
  },
  prepare: prepareDemoDb,
  createHandler: (db) => {
    const handle = createDemoBackend(db, createDemoStills());
    return async (req) => {
      const response = await handle(req);
      if (response.status === 201) createdId = ((await response.clone().json()) as Clip).id;
      return response;
    };
  },
});

installVideoSrcRewrite();
if (matchMedia("(max-height: 710px) and (max-width: 860px)").matches)
  document.querySelector<HTMLButtonElement>("[data-dk-toggle]")?.click();
if (!location.hash) history.replaceState(null, "", `${location.pathname}${location.search}${DEFAULT_HASH}`);
const preview = createClipPreviewModal();
const editor = $("exportPanel").closest("main");
const options = document.createElement("button");
options.type = "button";
options.id = "demoOptions";
options.textContent = "Options";
options.setAttribute("aria-expanded", "false");
options.onclick = () => {
  const open = editor?.classList.toggle("options-open");
  options.setAttribute("aria-expanded", String(open));
  options.textContent = open ? "Done" : "Options";
  if (open) $("transport").querySelector(".tools")?.scrollIntoView({ block: "start" });
};
$("exportBtn").before(options);

// Keep the production editor’s progress indicator, then offer the local cut directly.
const button = $("exportBtn");
new MutationObserver(() => {
  if (button.classList.contains("done") && $("exportLabel").textContent !== "Preview clip") $("exportLabel").textContent = "Preview clip";
}).observe($("exportLabel"), { childList: true });
window.addEventListener("keydown", (event) => {
  if (
    (event.ctrlKey || event.metaKey) &&
    event.key === "Enter" &&
    button.classList.contains("done") &&
    !document.querySelector("dialog[open]")
  ) {
    event.preventDefault();
    event.stopImmediatePropagation();
    void preview(createdId);
  }
});
$("exportPanel").addEventListener(
  "submit",
  (event) => {
    if (!button.classList.contains("done")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void preview(createdId);
  },
  true,
);
new MutationObserver(() => {
  for (const thumb of document.querySelectorAll<HTMLAnchorElement>("#clipList a.thumb")) {
    thumb.setAttribute("aria-label", `Preview ${thumb.closest(".clip")?.querySelector(".name")?.textContent}`);
  }
  for (const download of document.querySelectorAll("#clipList a[download]")) download.textContent = "Source reel";
}).observe($("clipList"), { childList: true });
document.addEventListener("click", (event) => {
  const link = (event.target as Element)?.closest<HTMLAnchorElement>("a.thumb");
  if (!link) return;
  const id = new URL(link.href).searchParams.get("clip");
  if (!id) return;
  event.preventDefault();
  void preview(id);
});

await import("../public/app.ts");
const initialClip = new URLSearchParams(location.search).get("clip");
if (initialClip) void preview(initialClip);
