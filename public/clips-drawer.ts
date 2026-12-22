// The clips drawer: queue an export, poll progress while something renders, copy links, delete.
import type { Clip } from "../src/types.ts";
import { esc } from "./html.ts";
import { fmtDuration, fmtShortTime } from "./timecode.ts";
import { $, api, copyText, postJson, toast } from "./ui.ts";

export type ClipRequest = {
  movieId: string;
  start: number;
  end: number;
  name?: string;
  audio: number | null;
  subtitle: string | null;
  height: number | null;
  maxSizeMB: number | null;
};

const isActive = (c: Clip) => c.status === "queued" || c.status === "running";

/**
 * A URL for a CSS `url("…")` inside an HTML attribute: http(s) only, and the characters that could end the string or
 * the url() percent-encoded (an entity-escaped quote is decoded back by the HTML parser before CSS reads it).
 */
export function cssUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw, "http://x.invalid");
  } catch {
    return "";
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return "";
  return raw.replace(/["'()\\\s<>]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0").toUpperCase()}`);
}

/** One drawer entry. Pure (unit-tested): every server value is escaped. */
export function clipItemHtml(c: Clip) {
  const dur = fmtDuration(c.end - c.start);
  const size = c.size ? `${(c.size / 1e6).toFixed(1)} MB` : "";
  const res = c.height ? `${c.height}p` : "";
  const pct = (c.progress * 100).toFixed(0);
  const status =
    c.status === "done"
      ? ""
      : c.status === "error"
        ? `<div class="err">${esc(c.error ?? "failed")}</div>`
        : `<div class="meta">${c.status === "queued" ? "Queued" : `Rendering ${pct}%`}</div><div class="bar"><div style="width:${(c.progress * 100).toFixed(1)}%"></div></div>`;
  const thumb =
    c.status === "done"
      ? `<a class="thumb" href="${esc(c.pageUrl)}" target="_blank" rel="noopener noreferrer" style="background-image:url(&quot;${esc(cssUrl(c.posterUrl))}&quot;)"></a>`
      : `<div class="thumb">${c.status === "error" ? "error" : "…"}</div>`;
  const actions =
    c.status === "done"
      ? `<button type="button" class="copy" data-copy="${esc(c.videoUrl)}" title="Direct .mp4 link: embeds as a player in Discord">Copy link</button>` +
        `<button type="button" data-copy="${esc(c.pageUrl)}" title="Page with Open Graph tags">Copy page link</button>` +
        `<a href="${esc(c.videoUrl)}" download>Download</a>`
      : "";
  return `<li class="clip"><div>${thumb}</div><div style="min-width:0">
        <div class="name" title="${esc(c.name)}">${esc(c.name)}</div>
        <div class="meta">${esc(c.movieTitle)} · ${fmtShortTime(c.start)} · ${dur}${res ? ` · ${res}` : ""}${size ? ` · ${size}` : ""}${c.options.subtitle ? " · subs" : ""}</div>
        ${status}
        <div class="actions">${actions}<button type="button" class="del" data-del="${esc(c.id)}">Delete</button></div>
      </div></li>`;
}

/** What the page does with the clips each time they are read. */
export type ClipsHooks = {
  onClips: (clips: Clip[]) => void;
  /** The page already shows this clip's end by itself: no toast. */
  shows: (id: string) => boolean;
};

let hooks: ClipsHooks;
let drawer: HTMLElement;
let clipList: HTMLUListElement;
let clipsCount: HTMLElement;
let clipsActive: HTMLElement;
let clips: Clip[] = [];
let clipsTimer = 0;
/** Clips queued from this tab: a toast announces when each one is ready or failed. */
const announced = new Set<string>();

export function initClipsDrawer(pageHooks: ClipsHooks) {
  hooks = pageHooks;
  drawer = $("drawer");
  clipList = $<HTMLUListElement>("clipList");
  clipsCount = $("clipsCount");
  clipsActive = $("clipsActive");

  clipList.addEventListener("click", async (e) => {
    const t = e.target as HTMLElement;
    const copy = t.closest("[data-copy]") as HTMLElement | null;
    if (copy?.dataset.copy) return copyText(copy.dataset.copy);
    const del = t.closest("[data-del]") as HTMLElement | null;
    if (del) {
      if (!confirm("Delete this clip? Its link will stop working.")) return;
      await api(`/api/clips/${del.dataset.del}`, { method: "DELETE" }).catch((err) => toast(String(err), { error: true }));
      refreshClips();
    }
  });
  $("clipsBtn").addEventListener("click", () => {
    drawer.hidden = !drawer.hidden;
    if (!drawer.hidden) refreshClips();
  });
  $("drawerClose").addEventListener("click", closeDrawer);
}

export function closeDrawer() {
  drawer.hidden = true;
}

/** POST the export and follow it; throws with the server's message when it is refused. */
export async function queueClip(req: ClipRequest) {
  const clip = await postJson<Clip>("/api/clips", req);
  announced.add(clip.id);
  void refreshClips();
  return clip;
}

export async function refreshClips() {
  try {
    clips = await api<Clip[]>("/api/clips");
  } catch {
    return;
  }
  // Before the page hears of a failure: once told, it no longer shows that clip.
  const shown = new Set(clips.filter((c) => c.status === "done" && hooks.shows(c.id)).map((c) => c.id));
  hooks.onClips(clips);
  for (const c of clips) {
    if (announced.has(c.id) && (c.status === "done" || c.status === "error")) {
      announced.delete(c.id);
      if (shown.has(c.id)) continue;
      if (c.status === "done") toast(`“${c.name}” is ready`, { action: { label: "Copy link", fn: () => copyText(c.videoUrl) } });
      else toast(`“${c.name}” failed: ${c.error}`, { error: true });
    }
  }
  renderClips();
  clearTimeout(clipsTimer);
  if (clips.some(isActive)) clipsTimer = window.setTimeout(refreshClips, 1000);
}

function renderClips() {
  const active = clips.filter(isActive).length;
  clipsCount.hidden = clips.length === 0;
  clipsCount.textContent = String(clips.length);
  clipsActive.hidden = active === 0;
  clipsActive.textContent = `${active} rendering`;
  clipList.innerHTML = clips.length
    ? clips.map(clipItemHtml).join("")
    : `<li class="empty-list">No clips yet. Pick a first and a last frame, then press “Create clip”.</li>`;
}
