export type VideoAsset = {
  id: string;
  kind: 'video';
  name: string;
  mime: string;
  size: number;
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
};

export type SlideAsset = {
  id: string;
  kind: 'slide';
  name: string;
  mime: string;
  size: number;
  width: number;
  height: number;
};

export type Asset = VideoAsset | SlideAsset;

export type SceneSlide = {
  id: string;
  assetId: string;
  duration: number; // seconds
};

export type Scene = {
  id: string;
  name: string;
  videoId: string | null; // null => slide-only scene
  trimStart: number; // seconds into the source video
  trimEnd: number | null; // seconds into the source video (null = end of video)
  slides: SceneSlide[];
};

export type SlideTransition = 'none' | 'crossfade' | 'fade';
export type SceneTransition = 'none' | 'fade';

export type TransitionSettings = {
  /** transition between consecutive slides inside a scene */
  slide: SlideTransition;
  /** total length of the slide transition (seconds), centered on the slide boundary */
  slideDuration: number;
  /** fade to black at scene boundaries */
  scene: SceneTransition;
  /** fade-out / fade-in length at each scene edge (seconds); audio fades with it */
  sceneDuration: number;
  /** fade the presenter overlay in/out at scene edges */
  presenterFade: boolean;
};

export const DEFAULT_TRANSITIONS: TransitionSettings = {
  slide: 'crossfade',
  slideDuration: 0.5,
  scene: 'fade',
  sceneDuration: 0.5,
  presenterFade: true,
};

export type Project = {
  assets: Asset[];
  scenes: Scene[];
  transitions: TransitionSettings;
};

export type Resolution = '720p' | '1080p';

export const RESOLUTIONS: Record<Resolution, { width: number; height: number; label: string }> = {
  '720p': { width: 1280, height: 720, label: '720p — 1280×720' },
  '1080p': { width: 1920, height: 1080, label: '1080p — 1920×1080' },
};

export const CANVAS_ASPECT = 16 / 9;
export const FPS = 30;
export const DEFAULT_SLIDE_DURATION = 5;
