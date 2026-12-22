// Labels and <option> lists for the audio and subtitle menus. Pure; unit-tested in test/tracks.test.ts.
import type { AudioTrack, SubtitleTrack } from "../src/types.ts";
import { esc } from "./html.ts";

export const channelLabel = (n: number) => (n === 1 ? "mono" : n === 2 ? "stereo" : n === 6 ? "5.1" : n === 8 ? "7.1" : `${n}ch`);

const CODEC_NAMES: Record<string, string> = {
  hdmv_pgs_subtitle: "PGS",
  dvd_subtitle: "VobSub",
  subrip: "SRT",
  webvtt: "VTT",
  mov_text: "MP4 text",
};

const LANGUAGES = new Intl.DisplayNames(["en"], { type: "language" });

/** "eng" → "English". What the file has when it is no language code, "Unnamed" when it has nothing. */
export function languageName(code: string | null) {
  if (!code || code === "und") return "Unnamed";
  try {
    return LANGUAGES.of(code) ?? code;
  } catch {
    return code;
  }
}

/** MKV's older language codes, which Intl can't name in their own language. */
const MODERN_CODES: Record<string, string> = { fre: "fr", ger: "de", dut: "nl", cze: "cs", gre: "el", rum: "ro", slo: "sk", chi: "zh" };

/** Many files title a track with its own language ("Français"): said once is enough. */
function namesLanguage(title: string, code: string | null) {
  if (!code) return false;
  const t = title.toLowerCase();
  try {
    const modern = MODERN_CODES[code] ?? code;
    const own = new Intl.DisplayNames([modern], { type: "language" }).of(modern);
    return t === languageName(code).toLowerCase() || t === own?.toLowerCase();
  } catch {
    return false;
  }
}

/** "French subtitles · SRT · forced · file · …fr.hi.srt", already HTML-escaped. */
export function subtitleLabel(s: SubtitleTrack) {
  const codec = CODEC_NAMES[s.codec] ?? s.codec.toUpperCase();
  // Sidecar names repeat the whole release name: keep the distinctive tail ("….fr.hi.srt").
  const sidecarTail = (n: string | null) => (n ? `…${n.split(".").slice(-3).join(".")}` : "");
  const where = s.kind === "sidecar" ? "file" : "";
  return [
    `${languageName(s.lang)} subtitles`,
    codec,
    s.forced ? "forced" : "",
    where,
    s.kind === "sidecar" ? sidecarTail(s.title) : s.title && !namesLanguage(s.title, s.lang) ? s.title : "",
  ]
    .filter(Boolean)
    .map((x) => esc(String(x)))
    .join(" · ");
}

/** Tracks that would read the same get their number, so the menu can be told apart. */
function distinct(labels: string[]) {
  return labels.map((l, i) => (labels.filter((x) => x === l).length > 1 ? `${l} · track ${i + 1}` : l));
}

/** "English sound · Commentary", or its format when the file gives no title: "French sound · AC3 5.1". */
const audioLabel = (a: AudioTrack) =>
  `${esc(languageName(a.lang))} sound · ${esc(a.title || `${a.codec.toUpperCase()} ${channelLabel(a.channels)}`)}`;

export function audioOptions(audio: AudioTrack[], selected: number | null) {
  if (!audio.length) return `<option value="">no sound</option>`;
  const labels = distinct(audio.map(audioLabel));
  return audio.map((a, i) => `<option value="${a.index}" ${a.index === selected ? "selected" : ""}>${labels[i]}</option>`).join("");
}

/** On-screen menu: image subtitles are listed but disabled (they can only be drawn into the clip). */
export function previewSubtitleOptions(subs: SubtitleTrack[]) {
  const labels = distinct(subs.map(subtitleLabel));
  const options = subs.map(
    (s, i) => `<option value="${esc(s.key)}" ${s.text ? "" : "disabled"}>${labels[i]}${s.text ? "" : " (only in the clip)"}</option>`,
  );
  return `<option value="">Subtitles off</option>${options.join("")}`;
}

/** The clip's subtitles, worded to follow "with" in the sentence. */
export function burnSubtitleOptions(subs: SubtitleTrack[]) {
  const labels = distinct(subs.map(subtitleLabel));
  return `<option value="">no subtitles</option>${subs.map((s, i) => `<option value="${esc(s.key)}">${labels[i]}</option>`).join("")}`;
}
