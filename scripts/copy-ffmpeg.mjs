// Copies the FFmpeg wasm core + the ffmpeg.wasm class worker into public/ so
// everything is served locally (no CDN) and works in dev and production builds.
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'public/ffmpeg');
mkdirSync(outDir, { recursive: true });

const files = [
  ['node_modules/@ffmpeg/core/dist/esm', 'ffmpeg-core.js'],
  ['node_modules/@ffmpeg/core/dist/esm', 'ffmpeg-core.wasm'],
  ['node_modules/@ffmpeg/ffmpeg/dist/esm', 'worker.js'],
  ['node_modules/@ffmpeg/ffmpeg/dist/esm', 'const.js'],
  ['node_modules/@ffmpeg/ffmpeg/dist/esm', 'errors.js'],
  ['node_modules/@ffmpeg/ffmpeg/dist/esm', 'utils.js'],
];
for (const [dir, file] of files) {
  const from = resolve(root, dir, file);
  const to = resolve(outDir, file);
  if (!existsSync(from)) throw new Error(`Missing ${from} — run npm install first`);
  copyFileSync(from, to);
}
console.log('ffmpeg assets copied to public/ffmpeg');
