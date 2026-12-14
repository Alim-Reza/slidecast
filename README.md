# SlideCast — Video + Slide Composer

Browser-only editor that composes presenter videos and slide images into one continuous 16:9 MP4. All media stays on the device; nothing is uploaded.

## Run

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check + production build in dist/
npm run preview  # serve dist/
```

Chrome or Edge is recommended (the export path relies on `OffscreenCanvas`, `ImageBitmap` and a large wasm heap).

## How it works

- **Assets** (`src/lib/probe.ts`, `src/lib/storage.ts`) — uploaded files are probed for duration/dimensions in the browser and stored as blobs in IndexedDB; project metadata is saved alongside.
- **Scenes** (`src/lib/timeline.ts`) — each scene has one presenter video (optional) with a start/end trim and an ordered list of slides with individual durations. Scene length is the sum of its slides.
- **Transitions** (`src/lib/transitions.ts`, `components/TransitionsPanel.tsx`) — optional crossfade or fade-through-black between slides (centered on the slide boundary, inside each slide's duration) and fade-through-black at scene edges, with presenter overlay and audio fades. Transitions never change slide durations or audio sync. Defaults: crossfade 0.5 s between slides, 0.5 s scene fade.
- **Preview** (`src/preview/PreviewEngine.ts`) — draws the active slide and the top-right presenter overlay to a canvas in real time, with audio from the scene's video. Space toggles playback.
- **Export** (`src/engine/`) — `ExportEngine` is a small interface (`types.ts`). The default implementation (`ffmpegEngine.ts` + `ffmpegWorker.ts`) runs in a Web Worker:
  1. Each scene is rendered frame-by-frame on an `OffscreenCanvas` (slides + presenter overlay; frames are decoded on the main thread via a hidden `<video>` and transferred as `ImageBitmap`s).
  2. Frames are piped to ffmpeg.wasm in 1-second chunks and encoded with libx264; chunks are joined with stream copy.
  3. Presenter audio is trimmed to the scene duration (AAC, padded with silence when needed) and mixed onto one continuous timeline.
  4. Scenes and audio are muxed into a single MP4 (`+faststart`).

  ffmpeg.wasm core files are served locally from `public/ffmpeg` (copied from `node_modules` by `scripts/copy-ffmpeg.mjs`), so no CDN is used.

## Validation

Before export, every scene with a presenter video must have slide timing equal to the trimmed video length (±0.05 s). The editor flags mismatches and offers **Fit to video** to rescale slide durations proportionally.
