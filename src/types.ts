// Shared between the server and the browser bundle.

export type AudioTrack = {
  index: number; // absolute stream index in the file
  codec: string;
  lang: string | null;
  channels: number;
  title: string | null;
  default: boolean;
  webPlayable: boolean;
};

export type SubtitleTrack = {
  key: string; // "e<streamIndex>" for embedded, "s<n>" for sidecar files
  kind: "embedded" | "sidecar";
  codec: string;
  lang: string | null;
  title: string | null;
  forced: boolean;
  /** Text subtitles can be previewed in the player; image subtitles (PGS/VobSub) are burn-in only. */
  text: boolean;
  width?: number;
  height?: number;
};

export type MovieInfo = {
  id: string;
  title: string;
  year: number | null;
  rel: string;
  size: number;
  duration: number;
  /** kbit/s of the whole file (ffprobe, else size / duration); 0 when unknown. */
  bitrate: number;
  container: string;
  video: {
    index: number;
    codec: string;
    profile: string | null;
    pixFmt: string | null;
    width: number;
    height: number;
    fps: number;
    bitDepth: number;
    hdr: boolean;
    colorTransfer: string | null;
    tag: string | null;
    /** Can the browser decode this codec at all (subject to hardware support for HEVC). */
    copyable: boolean;
  };
  audio: AudioTrack[];
  subtitles: SubtitleTrack[];
  /** Direct play is possible with the default audio track. */
  direct: boolean;
};

export type SessionInfo = {
  id: string;
  url: string;
  mode: "remux" | "compat";
  remuxed: number; // movie time written so far (seconds)
  /**
   * Player time minus movie time. Remuxing B-frame video into fMP4 shifts the timeline (typically by 2
   * frames); the client subtracts this so in/out points match what ffmpeg cuts. null until the first segment is measured.
   */
  offset: number | null;
  done: boolean;
  error: string | null;
};

export type ClipOptions = {
  audio: number | null; // absolute stream index
  subtitle: string | null; // subtitle key
  height: number | null; // null = source
  maxSizeMB: number | null;
};

export type Clip = {
  id: string;
  movieId: string;
  movieTitle: string;
  name: string;
  start: number;
  end: number;
  options: ClipOptions;
  status: "queued" | "running" | "done" | "error";
  progress: number;
  error: string | null;
  width: number | null;
  height: number | null;
  size: number | null;
  createdAt: number;
  finishedAt: number | null;
  videoUrl: string;
  pageUrl: string;
  posterUrl: string;
};
