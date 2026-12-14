// Shared layout + drawing rules for the 16:9 composition. Used by the live
// preview canvas and by the export worker so both produce the same picture.

export type Layout = {
  width: number;
  height: number;
  /** presenter overlay box in canvas pixels */
  pi: { x: number; y: number; w: number; h: number };
};

/** Presenter overlay: top-right corner, 20% of canvas width, 16:9 box. */
export function computeLayout(width: number, height: number): Layout {
  const margin = Math.round(width * 0.018);
  const w = Math.round(width * 0.2);
  const h = Math.round((w * 9) / 16);
  return { width, height, pi: { x: width - margin - w, y: margin, w, h } };
}

export const CANVAS_BG = '#0b0d12';

type SizedSource = CanvasImageSource & {
  videoWidth?: number;
  videoHeight?: number;
  naturalWidth?: number;
  naturalHeight?: number;
  width?: number;
  height?: number;
};

export function sourceSize(src: CanvasImageSource): { w: number; h: number } {
  const s = src as SizedSource;
  return {
    w: s.videoWidth || s.naturalWidth || (typeof s.width === 'number' ? s.width : 0),
    h: s.videoHeight || s.naturalHeight || (typeof s.height === 'number' ? s.height : 0),
  };
}

/** Draws a slide filling the canvas (contain / letterbox on dark background). */
export function drawSlide(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  slide: CanvasImageSource,
  width: number,
  height: number,
  alpha = 1,
) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.fillStyle = CANVAS_BG;
  ctx.fillRect(0, 0, width, height);
  const { w: sw, h: sh } = sourceSize(slide);
  if (sw && sh) {
    const scale = Math.min(width / sw, height / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(slide, (width - dw) / 2, (height - dh) / 2, dw, dh);
  }
  ctx.restore();
}

/** Draws the presenter overlay (object-fit: cover) inside the PiP box. */
export function drawPresenter(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  video: CanvasImageSource,
  layout: Layout,
  alpha = 1,
) {
  const { x, y, w, h } = layout.pi;
  const { w: vw, h: vh } = sourceSize(video);
  if (!vw || !vh) return;
  const scale = Math.max(w / vw, h / vh);
  const sw = w / scale;
  const sh = h / scale;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, x, y, w, h);
  ctx.restore();
}

export type CompositionFrame = {
  slide: CanvasImageSource | null;
  /** incoming slide drawn over `slide` during a crossfade */
  incoming?: CanvasImageSource | null;
  incomingAlpha?: number;
  /** 0..1 black overlay for fade-through-black and scene fades */
  black?: number;
  presenter: CanvasImageSource | null;
  presenterAlpha?: number;
};

export function renderComposition(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  layout: Layout,
  frame: CompositionFrame,
) {
  const { width, height } = layout;
  if (frame.slide) drawSlide(ctx, frame.slide, width, height);
  else {
    ctx.fillStyle = CANVAS_BG;
    ctx.fillRect(0, 0, width, height);
  }
  if (frame.incoming && (frame.incomingAlpha ?? 0) > 0.001) {
    drawSlide(ctx, frame.incoming, width, height, frame.incomingAlpha);
  }
  if (frame.presenter) drawPresenter(ctx, frame.presenter, layout, frame.presenterAlpha ?? 1);
  const black = frame.black ?? 0;
  if (black > 0.001) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, black);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}
