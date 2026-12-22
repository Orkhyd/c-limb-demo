// The film's still pictures the editor shows beside the player: the clip's first and last frame, and the strip along the
// timeline. The page says which ones it wants now; those it no longer wants are given up, so scrubbing and zooming never
// leave a queue behind. No DOM: the loader is passed in (unit-tested in test/pictures.test.ts).

export type Picture = Exclude<CanvasImageSource, SVGImageElement | HTMLVideoElement | VideoFrame>;
/** `exact`: that very frame. Otherwise the keyframe before it, which is much cheaper and close enough for a strip. */
export type Wanted = { frame: number; exact: boolean };
export type LoadPicture = (w: Wanted, signal: AbortSignal) => Promise<Picture>;

const keyOf = (w: Wanted) => (w.exact ? `${w.frame}` : `${w.frame}k`);
const playerKey = (frame: number) => `${frame}p`;
const RETRY_MS = 20_000;

export type Pictures = ReturnType<typeof createPictures>;

export function createPictures(load: LoadPicture, { keep = 120, atOnce = 3, now = Date.now } = {}) {
  /** In order of use: the first entry is the first to go. */
  const cache = new Map<string, Picture>();
  const loading = new Map<string, AbortController>();
  const failedAt = new Map<string, number>();
  let wanted: Wanted[] = [];
  let version = 0;

  function drop(key: string) {
    const p = cache.get(key);
    cache.delete(key);
    if (p && "close" in p) p.close();
  }

  function store(key: string, picture: Picture) {
    drop(key);
    cache.set(key, picture);
    version++;
    for (const oldest of cache.keys()) {
      if (cache.size <= keep) break;
      drop(oldest);
    }
  }

  function use(key: string) {
    const p = cache.get(key);
    if (!p) return null;
    cache.delete(key);
    cache.set(key, p);
    return p;
  }

  const has = (w: Wanted) => cache.has(keyOf(w)) || (!w.exact && cache.has(`${w.frame}`));

  function pump() {
    for (const w of wanted) {
      if (loading.size >= atOnce) return;
      const key = keyOf(w);
      if (has(w) || loading.has(key) || now() - (failedAt.get(key) ?? Number.NEGATIVE_INFINITY) < RETRY_MS) continue;
      const controller = new AbortController();
      loading.set(key, controller);
      const settled = (keepIt: () => void) => {
        // Given up meanwhile: another request may already have taken this key.
        if (loading.get(key) !== controller) return;
        loading.delete(key);
        keepIt();
        pump();
      };
      load(w, controller.signal).then(
        (picture) => settled(() => store(key, picture)),
        () =>
          settled(() => {
            failedAt.set(key, now());
            version++;
          }),
      );
    }
  }

  return {
    /** What the page shows now, most wanted first. */
    want(list: Wanted[]) {
      wanted = list;
      const keys = new Set(list.map(keyOf));
      for (const [key, controller] of loading) {
        if (keys.has(key)) continue;
        loading.delete(key);
        controller.abort();
      }
      pump();
    },
    /** Ask again for the wanted pictures that failed a while ago. */
    retry: pump,
    /** A frame copied from the player: shown at once, until the server's own picture of it arrives. */
    fromPlayer: (frame: number, picture: Picture) => store(playerKey(frame), picture),
    /** That very frame, or null: never a neighbour, the first and last frame of a clip have to be true. */
    frame: (frame: number) => use(`${frame}`) ?? use(playerKey(frame)),
    failed: (frame: number) => failedAt.has(`${frame}`) && !cache.has(`${frame}`),
    /** The picture for a slot of the strip: its own, else the one of the wider slot it sits in while it loads. */
    slot(frame: number, step: number) {
      for (let s = step; s <= 2 ** 22; s *= 2) {
        const f = frame - (frame % s);
        const p = use(`${f}`) ?? use(`${f}k`);
        if (p) return p;
      }
      return null;
    },
    /** Changes whenever a picture arrived or failed: the page redraws on it. */
    version: () => version,
    /** Another film. */
    reset() {
      wanted = [];
      for (const controller of loading.values()) controller.abort();
      loading.clear();
      failedAt.clear();
      for (const key of [...cache.keys()]) drop(key);
      version++;
    },
  };
}
