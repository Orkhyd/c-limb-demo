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

function fmtSeconds(s: number): string {
  const total = Math.max(0, Math.round(s));
  const m = Math.floor(total / 60);
  const sec = total % 60;
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

function createClipPreviewModal(): { open: (clipId: string) => Promise<void> } {
  const modal = document.createElement("div");
  modal.className = "demo-clip-modal";
  modal.hidden = true;
  modal.innerHTML = `
    <div class="demo-clip-card" role="dialog" aria-modal="true" aria-labelledby="demoClipTitle">
      <div class="demo-clip-head">
        <div>
          <span class="demo-clip-kicker">What Discord shows from the link</span>
          <h2 id="demoClipTitle"></h2>
        </div>
        <button type="button" class="quiet" id="demoClipClose">Close</button>
      </div>
      <div class="demo-clip-stage">
        <video id="demoClipVideo" controls playsinline></video>
      </div>
      <div class="demo-clip-meta" id="demoClipMeta"></div>
      <div class="demo-clip-actions">
        <a id="demoClipDownload" class="demo-clip-link" download>Download source reel (.mp4)</a>
        <button type="button" id="demoClipCopy">Copy demo page link</button>
      </div>
    </div>
  `;
  document.body.append(modal);

  const titleEl = modal.querySelector<HTMLElement>("#demoClipTitle");
  const metaEl = modal.querySelector<HTMLElement>("#demoClipMeta");
  const closeBtn = modal.querySelector<HTMLButtonElement>("#demoClipClose");
  const copyBtn = modal.querySelector<HTMLButtonElement>("#demoClipCopy");
  const dlLink = modal.querySelector<HTMLAnchorElement>("#demoClipDownload");
  const previewVideo = modal.querySelector<HTMLVideoElement>("#demoClipVideo");

  let activeClip: Clip | null = null;

  function close(): void {
    modal.hidden = true;
    activeClip = null;
    if (previewVideo) {
      previewVideo.pause();
      previewVideo.removeAttribute("src");
      previewVideo.load();
    }
    const url = new URL(location.href);
    if (url.searchParams.has("clip")) {
      url.searchParams.delete("clip");
      history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    }
  }

  previewVideo?.addEventListener("timeupdate", () => {
    if (!activeClip) return;
    if (previewVideo.currentTime >= activeClip.end - 0.04) {
      previewVideo.currentTime = activeClip.start;
    }
  });

  closeBtn?.addEventListener("click", close);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) close();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.hidden) {
      e.stopPropagation();
      close();
    }
  });

  copyBtn?.addEventListener("click", async () => {
    if (!activeClip) return;
    await navigator.clipboard?.writeText(activeClip.pageUrl).catch(() => {});
    if (copyBtn) {
      const prev = copyBtn.textContent;
      copyBtn.textContent = "Copied";
      window.setTimeout(() => {
        copyBtn.textContent = prev;
      }, 1400);
    }
  });

  async function open(clipId: string): Promise<void> {
    const res = await fetch(`/api/clips/${encodeURIComponent(clipId)}`);
    if (!res.ok) return;
    const clip = (await res.json()) as Clip;
    const film = FILM_BY_ID.get(clip.movieId);
    if (!film || !previewVideo || !titleEl || !metaEl || !dlLink) return;
    activeClip = clip;
    titleEl.textContent = clip.name;
    const dur = Math.max(0.1, clip.end - clip.start).toFixed(1);
    const sizeText = clip.size ? `${(clip.size / 1e6).toFixed(1)} MB` : "—";
    metaEl.textContent = `${clip.movieTitle} · ${fmtSeconds(clip.start)} → ${fmtSeconds(clip.end)} (${dur}s) · ${clip.height ?? 540}p · ${sizeText}`;
    dlLink.href = film.mediaPath;
    dlLink.download = `${clip.name.replace(/[^\w.-]+/g, "_") || clip.id}.mp4`;
    modal.hidden = false;
    previewVideo.src = film.mediaPath;
    previewVideo.currentTime = clip.start;
    previewVideo.play().catch(() => {});
  }

  return { open };
}

await startDemo({
  storageKey: "c-limb-demo:db:v1",
  wasmUrl: "/sql-wasm.wasm",
  prepare: prepareDemoDb,
  createHandler: (db) => createDemoBackend(db, createDemoStills()),
});

installVideoSrcRewrite();

if (!location.hash) {
  history.replaceState(null, "", `${location.pathname}${location.search}${DEFAULT_HASH}`);
}

const preview = createClipPreviewModal();

document.addEventListener("click", (e) => {
  const link = (e.target as HTMLElement | null)?.closest<HTMLAnchorElement>("a.thumb");
  if (!link) return;
  const href = link.getAttribute("href");
  if (!href) return;
  const url = new URL(href, location.href);
  const clipId = url.searchParams.get("clip");
  if (!clipId) return;
  e.preventDefault();
  void preview.open(clipId);
});

await import("../public/app.ts");

const initialClip = new URLSearchParams(location.search).get("clip");
if (initialClip) {
  void preview.open(initialClip);
}
