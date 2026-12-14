# c-limb

A frame-accurate browser clip cutter modelled on DaVinci Resolve's editing shortcuts, built to cut short MP4 clips from a home movie library and share them inline in Discord. Live demo: https://c-limb-demo.orkhyd.com

## What it does

- **Resolve-style keyboard editing**: `J` / `K` / `L` shuttle playback, frame-by-frame stepping (`←` / `→` or `K` + `J` / `L`), `I` / `O` in and out marks, `/` play in-to-out, and canvas timeline zoom & scrub.
- **Watch-room markers**: displays moment markers recorded during `limb-rum` watch parties as clickable ticks on the timeline (`[` / `]` to jump between them).
- **Subtitles & themes**: live WebVTT subtitle preview and Nuit (dark) / Rose (light) themes.
- **Clip drawer & Discord share cards**: create, monitor, preview and delete exported clips.

## How the demo works

The demo runs entirely in your browser. The real editor frontend runs against an in-browser backend backed by SQLite WASM (`sql.js`) with three bundled 24 fps H.264 test reels, WebVTT subtitles and pre-seeded watch-room markers. Your clips stay on this device, and the Reset button in the banner restores the initial state.

Server-side FFmpeg re-encoding and hardware transcoding (Intel QSV) require the self-hosted server, so the static demo plays the bundled reels directly and previews your trimmed clips in-page.

## Run locally

```
bun install
bun run demo:build     # static demo in dist-demo/
bun run verify:fast    # lint, typecheck and unit tests
```

Serve `dist-demo/` with any static server.

## License

MIT, see `LICENSE`. The bundled fonts keep their SIL Open Font License in `public/fonts/`.
