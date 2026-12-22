// Small DOM helpers shared by the editor modules: element lookup, toasts, clipboard, JSON API calls.

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Shows a toast; returns a function that removes it. A `sticky` toast stays until that function is called (work still
 *  under way, so it never goes silent). */
export function toast(
  msg: string,
  opts: { error?: boolean; action?: { label: string; fn: () => void }; ms?: number; sticky?: boolean } = {},
): () => void {
  const el = document.createElement("div");
  el.className = `toast${opts.error ? " err" : ""}`;
  // Errors interrupt a screen reader; other toasts wait (the container is a polite live region).
  if (opts.error) el.setAttribute("role", "alert");
  el.textContent = msg;
  if (opts.action) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ghost small";
    b.textContent = opts.action.label;
    b.onclick = () => {
      opts.action?.fn();
      el.remove();
    };
    el.append(b);
  }
  $("toasts").append(el);
  const remove = () => el.remove();
  if (!opts.sticky) setTimeout(remove, opts.ms ?? (opts.action ? 9000 : opts.error ? 6000 : 2800));
  return remove;
}

export async function copyText(text: string, done = "Link copied") {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // http:// on the LAN is not a secure context: fall back to the legacy path.
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    if (!ok) {
      prompt("Copy the link:", text);
      return;
    }
  }
  toast(done);
}

/** fetch + JSON; non-2xx responses throw with the server's `{ error }` message. */
export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
  return body as T;
}

export const postJson = <T>(url: string, body: unknown) =>
  api<T>(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
