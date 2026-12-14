// Default ExportEngine: runs the renderer + ffmpeg.wasm in a Web Worker and
// services its presenter-frame requests on the main thread (the worker has no
// DOM, so a hidden <video> element decodes frames and hands them over as
// ImageBitmaps).
import type { ExportEngine, ExportProgress, ExportRequest } from './types';
import type { EngineRequest, WorkerRequest, WorkerResponse } from './ffmpegWorker';

class MainThreadFrameServer {
  private videos = new Map<string, HTMLVideoElement>();
  private urls = new Map<string, string>();
  private queues = new Map<string, Promise<void>>();

  constructor(private blobs: Map<string, Blob>) {}

  private async open(assetId: string): Promise<HTMLVideoElement> {
    const existing = this.videos.get(assetId);
    if (existing) return existing;
    const blob = this.blobs.get(assetId);
    if (!blob) throw new Error('Missing video data for export');
    const url = URL.createObjectURL(blob);
    const el = document.createElement('video');
    el.muted = true;
    el.playsInline = true;
    el.preload = 'auto';
    el.src = url;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out opening presenter video')), 20000);
      el.onloadeddata = () => {
        clearTimeout(timer);
        resolve();
      };
      el.onerror = () => {
        clearTimeout(timer);
        reject(new Error('The browser cannot decode this presenter video for export'));
      };
    });
    this.videos.set(assetId, el);
    this.urls.set(assetId, url);
    return el;
  }

  async frame(assetId: string, time: number): Promise<ImageBitmap> {
    const prev = this.queues.get(assetId) ?? Promise.resolve();
    let result!: ImageBitmap;
    const run = prev.then(async () => {
      const el = await this.open(assetId);
      const dur = isFinite(el.duration) ? el.duration : time;
      const target = Math.max(0, Math.min(time, Math.max(0, dur - 0.001)));
      if (Math.abs(el.currentTime - target) > 1e-3) {
        await new Promise<void>((resolve) => {
          const done = () => {
            el.removeEventListener('seeked', done);
            resolve();
          };
          el.addEventListener('seeked', done);
          el.currentTime = target;
        });
      }
      result = await createImageBitmap(el);
    });
    this.queues.set(assetId, run.catch(() => {}));
    await run;
    return result;
  }

  close() {
    for (const el of this.videos.values()) {
      el.removeAttribute('src');
      el.load();
    }
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.videos.clear();
    this.urls.clear();
  }
}

/** Directory holding ffmpeg/worker.js + core files; override with VITE_FFMPEG_BASE when embedding under a sub-path. */
function ffmpegBaseUrl(): string {
  const env = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_FFMPEG_BASE;
  if (env) return env.endsWith('/') ? env : `${env}/`;
  return new URL('', document.baseURI).href;
}

export class FfmpegExportEngine implements ExportEngine {
  readonly id = 'ffmpeg-wasm';
  readonly label = 'FFmpeg.wasm — H.264 / AAC';

  export(req: ExportRequest, { onProgress, signal }: { onProgress: (p: ExportProgress) => void; signal: AbortSignal }): Promise<Blob> {
    return new Promise<Blob>((resolve, reject) => {
      if (signal.aborted) {
        reject(new DOMException('Export cancelled', 'AbortError'));
        return;
      }
      const worker = new Worker(new URL('./ffmpegWorker.ts', import.meta.url), { type: 'module' });
      const frames = new MainThreadFrameServer(req.blobs);
      let settled = false;

      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        worker.terminate();
        frames.close();
        fn();
      };
      const onAbort = () => {
        const msg: WorkerRequest = { type: 'cancel' };
        worker.postMessage(msg);
        // Terminating immediately is the only reliable way to stop a blocking
        // wasm exec; the worker is torn down right away.
        finish(() => reject(new DOMException('Export cancelled', 'AbortError')));
      };
      signal.addEventListener('abort', onAbort, { once: true });

      worker.onmessage = async (ev: MessageEvent<WorkerResponse>) => {
        const msg = ev.data;
        if (msg.type === 'progress') onProgress(msg.progress);
        else if (msg.type === 'log') console.info('[export]', msg.line);
        else if (msg.type === 'done') finish(() => resolve(msg.blob));
        else if (msg.type === 'error') finish(() => reject(new Error(msg.message)));
        else if (msg.type === 'frame-request') {
          try {
            const bitmap = await frames.frame(msg.assetId, msg.time);
            if (settled) {
              bitmap.close();
              return;
            }
            const reply: EngineRequest = { type: 'frame-result', id: msg.id, bitmap };
            worker.postMessage(reply, [bitmap]);
          } catch (e) {
            if (settled) return;
            const reply: EngineRequest = { type: 'frame-result', id: msg.id, bitmap: null, error: e instanceof Error ? e.message : String(e) };
            worker.postMessage(reply);
          }
        }
      };
      worker.onerror = (ev) => finish(() => reject(new Error(ev.message || 'Export worker crashed (out of memory?)')));

      const run: WorkerRequest = { type: 'run', request: req, baseUrl: ffmpegBaseUrl() };
      worker.postMessage(run);
    });
  }
}
