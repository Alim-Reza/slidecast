// Export worker: renders the composition frame-by-frame and encodes it with
// ffmpeg.wasm (H.264 video + AAC audio).
//
// Pipeline per scene (keeps wasm memory bounded for long recordings):
//   1. Slides are decoded once to bitmaps.
//   2. The trimmed presenter video is seeked frame-by-frame through a hidden
//      <video> element (works for every codec the browser can play) and drawn
//      under the slide on an OffscreenCanvas, together with the top-right
//      overlay.
//   3. Frames are encoded in small chunks (raw RGBA piped to ffmpeg via MEMFS)
//      and the chunks are joined with the concat demuxer (stream copy).
//   4. Presenter audio is trimmed to the scene duration (AAC, padded with
//      silence when the audio stream ends early).
// Finally all scenes are concatenated and the audio tracks are mixed onto one
// continuous timeline.
import { FFmpeg, FFFSType } from '@ffmpeg/ffmpeg';
import { computeLayout, renderComposition } from './canvasComposer';
import { sceneFadeSeconds, sceneVisualState, shouldFadeAudio } from '../lib/transitions';
import { clampTrim, sceneDuration, trimmedLength } from '../lib/timeline';
import { DEFAULT_TRANSITIONS, RESOLUTIONS, type Scene, type TransitionSettings, type VideoAsset } from '../types';
import type { ExportProgress, ExportRequest } from './types';

export type WorkerRequest = { type: 'run'; request: ExportRequest; baseUrl: string } | { type: 'cancel' };
export type WorkerResponse =
  | { type: 'progress'; progress: ExportProgress }
  | { type: 'log'; line: string }
  | { type: 'frame-request'; id: number; assetId: string; time: number }
  | { type: 'done'; blob: Blob }
  | { type: 'error'; message: string };

export type EngineRequest = WorkerRequest | { type: 'frame-result'; id: number; bitmap: ImageBitmap | null; error?: string };

const post = (msg: WorkerResponse) => (self as unknown as Worker).postMessage(msg);

// Workers have no DOM, so presenter frames are decoded on the main thread
// (hidden <video> element) and transferred here as ImageBitmaps.
let frameSeq = 0;
const pendingFrames = new Map<number, { resolve: (b: ImageBitmap | null) => void; reject: (e: Error) => void }>();

function requestFrame(assetId: string, time: number): Promise<ImageBitmap | null> {
  checkCancel();
  const id = ++frameSeq;
  return new Promise((resolve, reject) => {
    pendingFrames.set(id, { resolve, reject });
    post({ type: 'frame-request', id, assetId, time });
  });
}

let ffmpeg: FFmpeg | null = null;
let logs: string[] = [];
let cancelled = false;

function lastErrorLines(max = 4): string {
  const interesting = logs.filter((l) => /error|invalid|failed|unable|not found|no such|unsupported|does not contain|matches no streams|conversion failed/i.test(l));
  const lines = (interesting.length ? interesting : logs).slice(-max);
  return lines.join('\n').trim() || 'unknown ffmpeg error';
}

async function getFFmpeg(baseUrl: string): Promise<FFmpeg> {
  if (ffmpeg) return ffmpeg;
  const ff = new FFmpeg();
  ff.on('log', ({ message }) => {
    logs.push(message);
    if (logs.length > 120) logs.shift();
  });
  await ff.load({
    classWorkerURL: `${baseUrl}ffmpeg/worker.js`,
    coreURL: `${baseUrl}ffmpeg/ffmpeg-core.js`,
    wasmURL: `${baseUrl}ffmpeg/ffmpeg-core.wasm`,
  });
  ffmpeg = ff;
  return ff;
}

function checkCancel() {
  if (cancelled) throw new DOMException('Export cancelled', 'AbortError');
}

async function rm(ff: FFmpeg, names: string[]) {
  for (const n of names) {
    try {
      await ff.deleteFile(n);
    } catch {
      /* not present */
    }
  }
}

async function exec(ff: FFmpeg, args: string[]): Promise<number> {
  logs = [];
  return ff.exec(args);
}

function extOf(asset: { name: string; mime: string }, blob: Blob): string {
  const m = /\.([a-z0-9]+)$/i.exec(asset.name);
  if (m) return m[1].toLowerCase();
  if (blob.type.includes('webm')) return 'webm';
  if (blob.type.includes('quicktime')) return 'mov';
  return 'mp4';
}

function videoPath(asset: { id: string; name: string; mime: string }, blob: Blob): string {
  return `${asset.id}.${extOf(asset, blob)}`;
}

// ---------------------------------------------------------------------------
// Frame production
// ---------------------------------------------------------------------------

const MAX_SLIDE_EDGE = 3840;

async function loadSlideBitmap(blob: Blob): Promise<ImageBitmap> {
  const bmp = await createImageBitmap(blob);
  const longest = Math.max(bmp.width, bmp.height);
  if (longest > MAX_SLIDE_EDGE) {
    const s = MAX_SLIDE_EDGE / longest;
    const resized = await createImageBitmap(bmp, {
      resizeWidth: Math.round(bmp.width * s),
      resizeHeight: Math.round(bmp.height * s),
      resizeQuality: 'high',
    });
    bmp.close();
    return resized;
  }
  return bmp;
}

const CHUNK_SECONDS = 1; // frames per intermediate chunk (bounds wasm memory)

async function exportSceneVideo(
  ff: FFmpeg,
  scene: Scene,
  sceneIndex: number,
  req: ExportRequest,
  width: number,
  height: number,
  fps: number,
  crf: number,
  slideBitmaps: Map<string, ImageBitmap>,
  report: (frac: number) => void,
): Promise<string> {
  const totalDur = sceneDuration(scene);
  const totalFrames = Math.max(1, Math.round(totalDur * fps));
  const chunkFrames = Math.max(1, Math.round(CHUNK_SECONDS * fps));
  const video = scene.videoId ? (req.project.assets.find((a) => a.id === scene.videoId) as VideoAsset | undefined) : undefined;

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('OffscreenCanvas 2D is not available in this browser');
  const layout = computeLayout(width, height);
  const transitions: TransitionSettings = req.project.transitions ?? DEFAULT_TRANSITIONS;
  const slideWindows = scene.slides.reduce<{ assetId: string; start: number; end: number }[]>((acc, sl) => {
    const st = acc.length ? acc[acc.length - 1].end : 0;
    acc.push({ assetId: sl.assetId, start: st, end: st + Math.max(0, sl.duration) });
    return acc;
  }, []);

  let trimStart = 0;
  if (video) {
    if (!req.blobs.get(video.id)) throw new Error(`Missing data for presenter video "${video.name}"`);
    const trim = clampTrim(scene, video.duration);
    trimStart = trim.start;
    const len = trimmedLength(video, scene.trimStart, scene.trimEnd);
    if (len + 0.02 < totalDur) {
      throw new Error(`Scene ${sceneIndex + 1} "${scene.name}": presenter video (${len.toFixed(2)}s) is shorter than the slide timing (${totalDur.toFixed(2)}s).`);
    }
  }

  const chunkNames: string[] = [];
  for (let start = 0; start < totalFrames; start += chunkFrames) {
      checkCancel();
      const count = Math.min(chunkFrames, totalFrames - start);
      // Raw RGBA frames for this chunk (1s @1080p ≈ 249 MB) — kept small so
      // wasm memory stays within its 32-bit limits.
      const raw = new Uint8Array(count * width * height * 4);
      for (let i = 0; i < count; i++) {
        checkCancel();
        const t = (start + i) / fps;
        const visual = sceneVisualState({
          transitions,
          slides: slideWindows,
          duration: totalDur,
          t,
          hasVideo: !!video,
        });
        const slideBitmap = visual.slide ? slideBitmaps.get(visual.slide) ?? null : null;
        const incomingBitmap = visual.incoming ? slideBitmaps.get(visual.incoming) ?? null : null;
        let frame: ImageBitmap | null = null;
        if (video) frame = await requestFrame(video.id, trimStart + t);
        renderComposition(ctx, layout, {
          slide: slideBitmap,
          incoming: incomingBitmap,
          incomingAlpha: visual.incomingAlpha,
          black: visual.black,
          presenter: frame,
          presenterAlpha: visual.presenterAlpha,
        });
        frame?.close();
        const img = ctx.getImageData(0, 0, width, height);
        raw.set(img.data, i * width * height * 4);
        report((start + i + 1) / totalFrames);
      }
      const chunkName = `c_${sceneIndex}_${start}.mp4`;
      await ff.writeFile('frame.rgba', raw);
      const ret = await exec(ff, [
        '-y',
        '-f', 'rawvideo',
        '-pix_fmt', 'rgba',
        '-s', `${width}x${height}`,
        '-r', String(fps),
        '-i', 'frame.rgba',
        '-frames:v', String(count),
        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-crf', String(crf),
        '-pix_fmt', 'yuv420p',
        '-g', String(fps * 2),
        chunkName,
      ]);
      await rm(ff, ['frame.rgba']);
      if (ret !== 0) throw new Error(`FFmpeg failed encoding scene ${sceneIndex + 1}:\n${lastErrorLines()}`);
      chunkNames.push(chunkName);
  }

  const segName = `s_${sceneIndex}.mp4`;
  if (chunkNames.length === 1) {
    await ff.rename(chunkNames[0], segName);
    return segName;
  }
  await ff.writeFile('chunks.txt', new TextEncoder().encode(chunkNames.map((n) => `file '${n}'`).join('\n')));
  const ret = await exec(ff, ['-y', '-f', 'concat', '-safe', '0', '-i', 'chunks.txt', '-c', 'copy', segName]);
  await rm(ff, [...chunkNames, 'chunks.txt']);
  if (ret !== 0) throw new Error(`FFmpeg failed joining chunks of scene ${sceneIndex + 1}:\n${lastErrorLines()}`);
  return segName;
}

async function buildSceneAudio(
  ff: FFmpeg,
  scene: Scene,
  sceneIndex: number,
  req: ExportRequest,
  totalDur: number,
  outName: string,
): Promise<boolean> {
  const video = scene.videoId ? (req.project.assets.find((a) => a.id === scene.videoId) as VideoAsset | undefined) : undefined;
  if (!video || !video.hasAudio) return false;
  const inName = `/videos/${videoPath(video, req.blobs.get(video.id)!)}`;
  const trim = clampTrim(scene, video.duration);
  const dur = totalDur.toFixed(3);
  const transitions: TransitionSettings = req.project.transitions ?? DEFAULT_TRANSITIONS;
  const fade = shouldFadeAudio(transitions, true) ? sceneFadeSeconds(totalDur, transitions.sceneDuration) : 0;
  const fadeFilter = fade > 0.01 ? `,afade=t=in:st=0:d=${fade.toFixed(3)},afade=t=out:st=${Math.max(0, totalDur - fade).toFixed(3)}:d=${fade.toFixed(3)}` : '';
  const ret = await exec(ff, [
    '-y',
    '-ss', trim.start.toFixed(3),
    '-i', inName,
    '-t', dur,
    '-vn',
    '-af', `aresample=48000,apad=whole_dur=${dur}${fadeFilter}`,
    '-t', dur,
    '-c:a', 'aac',
    '-b:a', '160k',
    '-ar', '48000',
    '-ac', '2',
    outName,
  ]);
  if (ret !== 0) {
    post({ type: 'log', line: `Audio extraction failed for scene ${sceneIndex + 1}: ${lastErrorLines(2)}` });
    await rm(ff, [outName]);
    return false;
  }
  return true;
}

async function runExport(req: ExportRequest, baseUrl: string): Promise<Blob> {
  cancelled = false;
  logs = [];
  const { width, height } = RESOLUTIONS[req.resolution];
  const fps = req.fps;
  const crf = req.crf ?? 23;
  const { project } = req;
  const sceneDurs = project.scenes.map(sceneDuration);
  const totalDur = sceneDurs.reduce((a, b) => a + b, 0);
  const totalFrames = Math.max(1, Math.round(totalDur * fps));

  const emit = (progress: number, stage: string, detail?: string) =>
    post({ type: 'progress', progress: { progress: Math.max(0, Math.min(1, progress)), stage, detail } });

  emit(0, 'Loading FFmpeg (WebAssembly)…');
  const ff = await getFFmpeg(baseUrl);
  checkCancel();

  // Mount the original video blobs read-only so ffmpeg can read them without
  // copying them into the wasm heap.
  const mounted: { name: string; data: Blob }[] = [];
  for (const a of project.assets) {
    if (a.kind !== 'video') continue;
    const blob = req.blobs.get(a.id);
    if (blob) mounted.push({ name: videoPath(a, blob), data: blob });
  }
  let mountedFS = false;
  if (mounted.length) {
    try {
      await ff.createDir('/videos');
    } catch {
      /* already exists */
    }
    const ok = await ff.mount(FFFSType.WORKERFS, { blobs: mounted }, '/videos');
    mountedFS = !!ok;
    if (!mountedFS) post({ type: 'log', line: 'WORKERFS mount failed' });
  }

  emit(0.01, 'Decoding slides…');
  const slideBitmaps = new Map<string, ImageBitmap>();
  try {
    for (const a of project.assets) {
      if (a.kind !== 'slide') continue;
      const blob = req.blobs.get(a.id);
      if (!blob) throw new Error(`Missing data for slide "${a.name}"`);
      slideBitmaps.set(a.id, await loadSlideBitmap(blob));
    }
    checkCancel();

    const sceneNames: string[] = [];
    const audioNames: (string | null)[] = [];
    const RENDER_SHARE = 0.8;
    const AUDIO_SHARE = 0.1;
    let framesDone = 0;
    let scenesDone = 0;

    try {
      for (let i = 0; i < project.scenes.length; i++) {
        const scene = project.scenes[i];
        const nFrames = Math.max(1, Math.round(sceneDurs[i] * fps));
        const renderBase = (framesDone / totalFrames) * RENDER_SHARE;
        emit(renderBase, `Rendering scene ${i + 1} of ${project.scenes.length}`, scene.name);
        const seg = await exportSceneVideo(ff, scene, i, req, width, height, fps, crf, slideBitmaps, (frac) => {
          const done = Math.round(frac * nFrames);
          emit(renderBase + (done / totalFrames) * RENDER_SHARE, `Rendering scene ${i + 1} of ${project.scenes.length}`, `${scene.name} — frame ${done}/${nFrames}`);
        });
        sceneNames.push(seg);
        framesDone += nFrames;

        const audioName = `a_${i}.aac`;
        emit(RENDER_SHARE + (scenesDone / project.scenes.length) * AUDIO_SHARE, `Extracting audio — scene ${i + 1} of ${project.scenes.length}`, scene.name);
        const ok = await buildSceneAudio(ff, scene, i, req, sceneDurs[i], audioName);
        audioNames.push(ok ? audioName : null);
        scenesDone++;
        checkCancel();
      }

      // Join all scenes into one silent video (stream copy, no re-encode).
      emit(0.9, 'Joining scenes…');
      await ff.writeFile('scenes.txt', new TextEncoder().encode(sceneNames.map((n) => `file '${n}'`).join('\n')));
      const retJoin = await exec(ff, ['-y', '-f', 'concat', '-safe', '0', '-i', 'scenes.txt', '-c', 'copy', 'video_all.mp4']);
      if (retJoin !== 0) throw new Error(`FFmpeg failed joining scenes:\n${lastErrorLines()}`);

      // Mix every scene's audio at its timeline offset over a silent bed so
      // the final audio stream spans the full composition.
      let audioAll: string | null = null;
      if (audioNames.some(Boolean)) {
        emit(0.93, 'Mixing audio…');
        const durStr = totalDur.toFixed(3);
        const args: string[] = ['-y', '-f', 'lavfi', '-t', durStr, '-i', 'anullsrc=r=48000:cl=stereo'];
        const filters: string[] = [];
        let inputIdx = 1;
        let offset = 0;
        for (let i = 0; i < project.scenes.length; i++) {
          const a = audioNames[i];
          if (a) {
            args.push('-i', a);
            const ms = Math.round(offset * 1000);
            filters.push(`[${inputIdx}:a]adelay=${ms}|${ms}[a${inputIdx}]`);
            inputIdx++;
          }
          offset += sceneDurs[i];
        }
        const mixIn = ['[0:a]', ...Array.from({ length: inputIdx - 1 }, (_, k) => `[a${k + 1}]`)].join('');
        const filter = `${filters.join(';')};${mixIn}amix=inputs=${inputIdx}:duration=first:normalize=0[aout]`;
        audioAll = 'audio_all.m4a';
        args.push('-filter_complex', filter, '-map', '[aout]', '-t', durStr, '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', audioAll);
        const retA = await exec(ff, args);
        if (retA !== 0) {
          post({ type: 'log', line: `Audio mix failed; exporting without audio: ${lastErrorLines(2)}` });
          await rm(ff, [audioAll]);
          audioAll = null;
        }
      }
      checkCancel();

      emit(0.96, 'Finalizing MP4…');
      const outName = 'output.mp4';
      const muxArgs = ['-y', '-i', 'video_all.mp4'];
      if (audioAll) muxArgs.push('-i', audioAll, '-map', '0:v:0', '-map', '1:a:0', '-c:a', 'copy');
      else muxArgs.push('-map', '0:v:0', '-an');
      muxArgs.push('-c:v', 'copy', '-movflags', '+faststart', outName);
      const retMux = await exec(ff, muxArgs);
      if (retMux !== 0) throw new Error(`FFmpeg failed finalizing MP4:\n${lastErrorLines()}`);
      const data = await ff.readFile(outName);
      if (typeof data === 'string') throw new Error('Unexpected ffmpeg output');
      await rm(ff, [outName, 'video_all.mp4', 'scenes.txt', ...sceneNames, ...audioNames.filter((n): n is string => !!n), ...(audioAll ? [audioAll] : [])]);
      if (mountedFS) await ff.unmount('/videos').catch(() => {});
      emit(1, 'Done');
      const copy = new Uint8Array(data.byteLength);
      copy.set(data);
      return new Blob([copy.buffer], { type: 'video/mp4' });
    } finally {
      for (const b of slideBitmaps.values()) b.close();
    }
  } catch (e) {
    throw e;
  }
}

self.onmessage = async (ev: MessageEvent<EngineRequest>) => {
  const msg = ev.data;
  if (msg.type === 'frame-result') {
    const p = pendingFrames.get(msg.id);
    if (p) {
      pendingFrames.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error));
      else p.resolve(msg.bitmap);
    }
    return;
  }
  if (msg.type === 'cancel') {
    cancelled = true;
    ffmpeg?.terminate();
    ffmpeg = null;
    return;
  }
  if (msg.type === 'run') {
    try {
      const blob = await runExport(msg.request, msg.baseUrl);
      post({ type: 'done', blob });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') post({ type: 'error', message: 'Export cancelled.' });
      else post({ type: 'error', message: e instanceof Error ? e.message : String(e) || 'Export failed' });
    }
  }
};
