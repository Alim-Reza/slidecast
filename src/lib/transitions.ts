// Pure transition math shared by the live preview and the export worker.
// All fades happen *inside* slide durations, so timings and audio length are
// never changed by enabling transitions.
import type { TransitionSettings } from '../types';
import { DEFAULT_TRANSITIONS } from '../types';
import { clamp } from './time';

export type SlideWindow = { assetId: string; start: number; end: number };

export type SceneVisual = {
  /** slide currently on screen (outgoing slide during a crossfade) */
  slide: string | null;
  /** incoming slide during a crossfade */
  incoming: string | null;
  /** 0..1 weight of the incoming slide */
  incomingAlpha: number;
  /** 0..1 black overlay (slide fade-through-black + scene fade) */
  black: number;
  /** 0..1 alpha of the presenter overlay */
  presenterAlpha: number;
  /** 0..1 audio gain for the scene's presenter audio */
  audioGain: number;
};

const smooth = (x: number) => {
  const c = clamp(x, 0, 1);
  return c * c * (3 - 2 * c);
};

/** Effective fade length at each scene edge, capped so short scenes still peak. */
export function sceneFadeSeconds(duration: number, fadeDuration: number): number {
  return Math.max(0, Math.min(fadeDuration, duration / 2));
}

/** 0 at the scene edges, 1 in the middle of the scene. */
export function sceneFadeFactor(t: number, duration: number, fadeDuration: number): number {
  const d = sceneFadeSeconds(duration, fadeDuration);
  if (d <= 0.0001 || duration <= 0) return 1;
  if (t < d) return smooth(t / d);
  if (t > duration - d) return smooth((duration - t) / d);
  return 1;
}

/** True when the scene's presenter audio should fade at its edges. */
export function shouldFadeAudio(tr: TransitionSettings | undefined, hasVideo: boolean): boolean {
  const t = tr ?? DEFAULT_TRANSITIONS;
  return t.scene === 'fade' || (t.presenterFade && hasVideo);
}

export function sceneVisualState(opts: {
  transitions: TransitionSettings | undefined;
  slides: SlideWindow[];
  duration: number;
  /** time in seconds from the start of the scene */
  t: number;
  hasVideo: boolean;
}): SceneVisual {
  const tr = opts.transitions ?? DEFAULT_TRANSITIONS;
  const { slides, duration } = opts;
  const t = clamp(opts.t, 0, Math.max(0, duration));

  let slide: string | null = null;
  let incoming: string | null = null;
  let incomingAlpha = 0;
  let black = 0;

  let idx = slides.findIndex((s) => t >= s.start && t < s.end);
  if (idx < 0) idx = slides.length - 1;

  if (idx >= 0) {
    const cur = slides[idx];
    slide = cur.assetId;

    if (tr.slide !== 'none' && slides.length > 1) {
      // Boundary with the next slide (first half of the transition).
      if (idx < slides.length - 1) {
        const next = slides[idx + 1];
        const b = cur.end;
        const h = Math.min(tr.slideDuration / 2, Math.max(0, cur.end - cur.start), Math.max(0, next.end - next.start));
        if (h > 0.001 && t >= b - h && t < b) {
          if (tr.slide === 'crossfade') {
            incoming = next.assetId;
            incomingAlpha = smooth((t - (b - h)) / (2 * h));
          } else {
            black = Math.max(black, smooth((t - (b - h)) / h));
          }
        }
      }
      // Boundary with the previous slide (second half of the transition).
      if (idx > 0) {
        const prev = slides[idx - 1];
        const b = cur.start;
        const h = Math.min(tr.slideDuration / 2, Math.max(0, prev.end - prev.start), Math.max(0, cur.end - cur.start));
        if (h > 0.001 && t >= b && t < b + h) {
          if (tr.slide === 'crossfade') {
            slide = prev.assetId;
            incoming = cur.assetId;
            incomingAlpha = smooth((t - (b - h)) / (2 * h));
          } else {
            black = Math.max(black, smooth((b + h - t) / h));
          }
        }
      }
    }
  }

  const factor = shouldFadeAudio(tr, opts.hasVideo) ? sceneFadeFactor(t, duration, tr.sceneDuration) : 1;
  if (tr.scene === 'fade') black = Math.max(black, 1 - factor);
  const presenterAlpha = tr.presenterFade && opts.hasVideo ? factor : 1;

  return {
    slide,
    incoming,
    incomingAlpha,
    black: clamp(black, 0, 1),
    presenterAlpha,
    audioGain: factor,
  };
}
