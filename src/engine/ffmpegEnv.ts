// Loads ffmpeg.wasm from locally hosted files (no CDN). The class worker and
// core are copied into public/ffmpeg by scripts/copy-ffmpeg.mjs.
import { FFmpeg } from '@ffmpeg/ffmpeg';

export async function createFFmpeg(baseUrl: string, onLog?: (line: string) => void): Promise<FFmpeg> {
  const ff = new FFmpeg();
  if (onLog) ff.on('log', ({ message }) => onLog(message));
  await ff.load({
    classWorkerURL: `${baseUrl}ffmpeg/worker.js`,
    coreURL: `${baseUrl}ffmpeg/ffmpeg-core.js`,
    wasmURL: `${baseUrl}ffmpeg/ffmpeg-core.wasm`,
  });
  return ff;
}

/** Extracts the useful part of ffmpeg's log for error messages. */
export function lastErrorLines(logs: string[], max = 4): string {
  const interesting = logs.filter((l) => /error|invalid|failed|unable|not found|no such|unsupported|does not contain|matches no streams/i.test(l));
  const lines = (interesting.length ? interesting : logs).slice(-max);
  return lines.join('\n').trim();
}
