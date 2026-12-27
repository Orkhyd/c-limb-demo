import type { DemoFilm } from "./catalog.ts";

const HEIGHT = 360;
const SEEK_TIMEOUT_MS = 6000;
const PAINT_TIMEOUT_MS = 400;

function once(video: HTMLVideoElement, event: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(`no ${event}`)), SEEK_TIMEOUT_MS);
    video.addEventListener(
      event,
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

const pause = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

export function createDemoStills() {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.tabIndex = -1;
  video.setAttribute("aria-hidden", "true");
  // Safari draws a video that is not in the page as black.
  video.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none";
  document.body.append(video);
  const canvas = document.createElement("canvas");
  let open = "";
  let turn: Promise<unknown> = Promise.resolve();

  async function decode(film: DemoFilm, frame: number, signal: AbortSignal): Promise<Blob | null> {
    if (signal.aborted) return null;
    if (open !== film.mediaPath) {
      const loaded = once(video, "loadeddata");
      open = "";
      video.src = film.mediaPath;
      video.load();
      await loaded;
      open = film.mediaPath;
    }
    if (signal.aborted) return null;
    const painted =
      typeof video.requestVideoFrameCallback === "function"
        ? new Promise<void>((resolve) => video.requestVideoFrameCallback(() => resolve()))
        : Promise.resolve();
    const seeked = once(video, "seeked");
    video.currentTime = (frame + 0.5) / film.info.video.fps;
    await seeked;
    await Promise.race([painted, pause(PAINT_TIMEOUT_MS)]);
    if (signal.aborted) return null;
    canvas.height = HEIGHT;
    canvas.width = Math.round((HEIGHT * video.videoWidth) / video.videoHeight);
    canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.93));
  }

  return (film: DemoFilm, frame: number, signal: AbortSignal): Promise<Blob | null> => {
    const mine = turn.then(() => decode(film, frame, signal));
    turn = mine.catch(() => {});
    return mine;
  };
}
