// Real-time preview of the composition on a single canvas: slide image fills
// the frame, the scene's presenter video is drawn as a top-right overlay and
// supplies the audio. A wall clock drives the timeline; the <video> element is
// re-synced whenever it drifts.
import type { Project, TransitionSettings, VideoAsset } from '../types';
import { DEFAULT_TRANSITIONS } from '../types';
import type { SceneSpan, SlideSpan } from '../lib/timeline';
import { computeLayout, renderComposition } from '../engine/canvasComposer';
import { sceneVisualState } from '../lib/transitions';
import { clamp } from '../lib/time';

const PREVIEW_W = 1280;
const PREVIEW_H = 720;

type VideoEntry = { el: HTMLVideoElement; url: string; asset: VideoAsset };

export class PreviewEngine {
  private ctx: CanvasRenderingContext2D;
  private layout = computeLayout(PREVIEW_W, PREVIEW_H);
  private videos = new Map<string, VideoEntry>();
  private images = new Map<string, HTMLImageElement>();
  private spans: SceneSpan[] = [];
  private total = 0;
  private transitions: TransitionSettings = DEFAULT_TRANSITIONS;

  time = 0;
  playing = false;
  private wallStart = 0;
  private timeStart = 0;
  private raf = 0;
  private destroyed = false;

  onTime?: (t: number) => void;
  onPlayingChange?: (playing: boolean) => void;

  constructor(canvas: HTMLCanvasElement) {
    canvas.width = PREVIEW_W;
    canvas.height = PREVIEW_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
  }

  setProject(project: Project, blobs: Map<string, Blob>, spans: SceneSpan[], total: number) {
    this.spans = spans;
    this.total = total;
    this.transitions = project.transitions ?? DEFAULT_TRANSITIONS;
    const assets = new Map(project.assets.map((a) => [a.id, a]));

    // Drop media that no longer exists in the project.
    for (const [id, v] of this.videos) {
      if (!assets.has(id)) {
        v.el.pause();
        v.el.removeAttribute('src');
        v.el.load();
        URL.revokeObjectURL(v.url);
        this.videos.delete(id);
      }
    }
    for (const [id, img] of this.images) {
      if (!assets.has(id)) {
        if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
        this.images.delete(id);
      }
    }
    // Create media for new assets (and swap source if the blob changed).
    for (const a of project.assets) {
      const blob = blobs.get(a.id);
      if (!blob) continue;
      if (a.kind === 'video') {
        const existing = this.videos.get(a.id);
        if (!existing) this.addVideo(a, blob);
      } else if (!this.images.has(a.id)) {
        const img = new Image();
        img.src = URL.createObjectURL(blob);
        img.onload = () => this.draw();
        this.images.set(a.id, img);
      }
    }

    this.time = clamp(this.time, 0, Math.max(0, total));
    if (this.playing && this.time >= total) this.pause();
    if (this.playing) this.syncVideos(true);
    this.draw();
    this.onTime?.(this.time);
  }

  private addVideo(asset: VideoAsset, blob: Blob) {
    const url = URL.createObjectURL(blob);
    const el = document.createElement('video');
    el.preload = 'auto';
    el.playsInline = true;
    el.src = url;
    el.muted = true;
    el.addEventListener('seeked', this.draw);
    el.addEventListener('loadeddata', this.draw);
    el.addEventListener('canplay', this.draw);
    this.videos.set(asset.id, { el, url, asset });
  }

  private spanAt(t: number): { span: SceneSpan | null; slide: SlideSpan | null } {
    if (!this.spans.length) return { span: null, slide: null };
    for (const span of this.spans) {
      if (t >= span.start && t < span.end) {
        const slide = span.slides.find((s) => t >= s.start && t < s.end) ?? span.slides[span.slides.length - 1] ?? null;
        return { span, slide };
      }
    }
    // t == total or beyond: hold the last frame of the last scene.
    const span = this.spans[this.spans.length - 1];
    const slide = span.slides[span.slides.length - 1] ?? null;
    return { span, slide };
  }

  private syncVideos(forceSeek = false) {
    const { span } = this.spanAt(this.time);
    const activeId = span?.video?.id ?? null;
    for (const [id, v] of this.videos) {
      const active = id === activeId;
      const el = v.el;
      if (!active) {
        if (!el.paused) el.pause();
        el.muted = true;
        continue;
      }
      const target = clamp(span!.scene.trimStart + (this.time - span!.start), 0, Math.max(0, v.asset.duration - 0.05));
      if (this.playing) {
        el.muted = false;
        if (Math.abs(el.currentTime - target) > 0.25 || forceSeek) el.currentTime = target;
        if (el.paused) {
          // Autoplay with audio can be rejected; fall back to muted playback.
          el.play().catch(() => {
            el.muted = true;
            el.play().catch(() => {});
          });
        }
      } else {
        el.muted = true;
        if (el.paused && (forceSeek || Math.abs(el.currentTime - target) > 0.03)) {
          el.currentTime = target;
        }
      }
    }
  }

  play() {
    if (this.playing || this.total <= 0) return;
    if (this.time >= this.total - 0.02) this.time = 0;
    this.playing = true;
    this.wallStart = performance.now();
    this.timeStart = this.time;
    this.syncVideos(true);
    this.onPlayingChange?.(true);
    this.raf = requestAnimationFrame(this.tick);
  }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    cancelAnimationFrame(this.raf);
    for (const v of this.videos.values()) {
      v.el.pause();
      v.el.muted = true;
    }
    this.onPlayingChange?.(false);
  }

  seek(t: number) {
    const nt = clamp(t, 0, Math.max(0, this.total));
    this.time = nt;
    if (this.playing) {
      this.wallStart = performance.now();
      this.timeStart = nt;
    }
    this.syncVideos(true);
    this.draw();
    this.onTime?.(this.time);
  }

  private tick = () => {
    if (!this.playing || this.destroyed) return;
    this.time = this.timeStart + (performance.now() - this.wallStart) / 1000;
    if (this.time >= this.total) {
      this.time = this.total;
      this.pause();
      this.syncVideos(true);
      this.draw();
      this.onTime?.(this.time);
      return;
    }
    this.syncVideos();
    this.draw();
    this.onTime?.(this.time);
    this.raf = requestAnimationFrame(this.tick);
  };

  private imageFor(assetId: string | null): HTMLImageElement | null {
    if (!assetId) return null;
    const img = this.images.get(assetId);
    return img && img.complete && img.naturalWidth > 0 ? img : null;
  }

  draw = () => {
    if (this.destroyed) return;
    const { span } = this.spanAt(this.time);
    if (!span) {
      renderComposition(this.ctx, this.layout, { slide: null, presenter: null });
      return;
    }
    const visual = sceneVisualState({
      transitions: this.transitions,
      slides: span.slides.map((sl) => ({ assetId: sl.assetId, start: sl.start - span.start, end: sl.end - span.start })),
      duration: span.duration,
      t: this.time - span.start,
      hasVideo: !!span.video,
    });
    const v = span.video ? this.videos.get(span.video.id) : undefined;
    const presenterReady = v && v.el.readyState >= 2 ? v.el : null;
    renderComposition(this.ctx, this.layout, {
      slide: this.imageFor(visual.slide),
      incoming: this.imageFor(visual.incoming),
      incomingAlpha: visual.incomingAlpha,
      black: visual.black,
      presenter: presenterReady,
      presenterAlpha: visual.presenterAlpha,
    });
  };

  destroy() {
    this.destroyed = true;
    this.pause();
    for (const v of this.videos.values()) {
      v.el.removeAttribute('src');
      v.el.load();
      URL.revokeObjectURL(v.url);
    }
    this.videos.clear();
    for (const img of this.images.values()) {
      if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
    }
    this.images.clear();
  }
}
