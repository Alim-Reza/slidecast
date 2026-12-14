// Reads technical metadata (duration, dimensions, audio) from a media file
// entirely in the browser using a hidden <video> element.
import type { Asset, SlideAsset, VideoAsset } from '../types';
import { uid } from './ids';

const VIDEO_EXT = /\.(mp4|m4v|webm|mov|mkv|ogv|avi)$/i;
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp)$/i;

export function classifyFile(file: File): 'video' | 'slide' | null {
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('image/')) return 'slide';
  if (VIDEO_EXT.test(file.name)) return 'video';
  if (IMAGE_EXT.test(file.name)) return 'slide';
  return null;
}

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image'));
    img.src = url;
  });
}

export async function probeImage(file: File): Promise<SlideAsset> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    return {
      id: uid('slide'),
      kind: 'slide',
      name: file.name,
      mime: file.type || 'image/*',
      size: file.size,
      width: img.naturalWidth,
      height: img.naturalHeight,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function probeVideo(file: File): Promise<VideoAsset> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error(`Timed out reading ${file.name}`)), 20000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error(`Unsupported or corrupt video: ${file.name}`));
      };
      video.src = url;
    });
    let duration = video.duration;
    if (!isFinite(duration)) {
      // Some WebM/MediaRecorder files report Infinity until seeked.
      duration = await new Promise<number>((resolve) => {
        const done = () => resolve(isFinite(video.duration) ? video.duration : 0);
        video.ondurationchange = done;
        video.currentTime = 1e101;
        window.setTimeout(done, 3000);
      });
    }
    if (!duration || !isFinite(duration) || duration <= 0) throw new Error(`Could not determine duration of ${file.name}`);
    // audio detection: standard trick, works in Chromium/Firefox/Safari.
    const anyV = video as HTMLVideoElement & { mozHasAudio?: boolean; webkitAudioDecodedByteCount?: number; audioTracks?: { length: number } };
    let hasAudio = true;
    if (typeof anyV.mozHasAudio === 'boolean') hasAudio = anyV.mozHasAudio;
    else if (typeof anyV.webkitAudioDecodedByteCount === 'number') hasAudio = anyV.webkitAudioDecodedByteCount > 0 || anyV.audioTracks?.length !== 0;
    else if (anyV.audioTracks) hasAudio = anyV.audioTracks.length > 0;
    return {
      id: uid('vid'),
      kind: 'video',
      name: file.name,
      mime: file.type || 'video/mp4',
      size: file.size,
      duration,
      width: video.videoWidth || 1280,
      height: video.videoHeight || 720,
      hasAudio,
    };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

export async function probeFile(file: File): Promise<Asset | null> {
  const kind = classifyFile(file);
  if (kind === 'video') return probeVideo(file);
  if (kind === 'slide') return probeImage(file);
  return null;
}
