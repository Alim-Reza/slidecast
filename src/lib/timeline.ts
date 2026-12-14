import type { Project, Scene, VideoAsset } from '../types';

export type SlideSpan = { slideId: string; assetId: string; start: number; end: number; duration: number };
export type SceneSpan = {
  scene: Scene;
  index: number;
  start: number;
  end: number;
  duration: number;
  slides: SlideSpan[];
  video: VideoAsset | null;
  /** length of the video's assigned trim range (0 if none) */
  videoDuration: number;
  /** signed difference: scene duration - trimmed video duration */
  delta: number;
};

export type SceneMismatch = {
  sceneIndex: number;
  sceneName: string;
  kind: 'scene-longer' | 'scene-shorter';
  sceneDuration: number;
  videoDuration: number;
  delta: number;
};

export function clampTrim(scene: Pick<Scene, 'trimStart' | 'trimEnd'>, videoDuration: number) {
  const start = Math.min(Math.max(0, scene.trimStart), Math.max(0, videoDuration - 0.1));
  const end = Math.min(scene.trimEnd ?? videoDuration, videoDuration);
  return { start, end: Math.max(start + 0.1, end) };
}

export function trimmedLength(video: VideoAsset, trimStart: number, trimEnd: number | null): number {
  const { start, end } = clampTrim({ trimStart, trimEnd }, video.duration);
  return Math.max(0, end - start);
}

export function sceneDuration(scene: Scene): number {
  return scene.slides.reduce((sum, s) => sum + (isFinite(s.duration) && s.duration > 0 ? s.duration : 0), 0);
}

export function buildTimeline(project: Project): { scenes: SceneSpan[]; total: number } {
  const videos = new Map<string, VideoAsset>();
  for (const a of project.assets) if (a.kind === 'video') videos.set(a.id, a);
  const scenes: SceneSpan[] = [];
  let t = 0;
  project.scenes.forEach((scene, index) => {
    const start = t;
    const slides: SlideSpan[] = [];
    for (const s of scene.slides) {
      const d = isFinite(s.duration) && s.duration > 0 ? s.duration : 0;
      slides.push({ slideId: s.id, assetId: s.assetId, start: t, end: t + d, duration: d });
      t += d;
    }
    const duration = t - start;
    const video = scene.videoId ? (videos.get(scene.videoId) ?? null) : null;
    const videoDuration = video ? trimmedLength(video, scene.trimStart, scene.trimEnd) : 0;
    scenes.push({
      scene,
      index,
      start,
      end: t,
      duration,
      slides,
      video,
      videoDuration,
      delta: duration - videoDuration,
    });
  });
  return { scenes, total: t };
}

/** Scenes whose assigned presenter video does not line up with the slide timing. */
export function findMismatches(spans: SceneSpan[], tolerance = 0.05): SceneMismatch[] {
  const out: SceneMismatch[] = [];
  for (const sp of spans) {
    if (!sp.video) continue;
    if (sp.delta > tolerance) {
      out.push({
        sceneIndex: sp.index,
        sceneName: sp.scene.name,
        kind: 'scene-longer',
        sceneDuration: sp.duration,
        videoDuration: sp.videoDuration,
        delta: sp.delta,
      });
    } else if (sp.delta < -tolerance) {
      out.push({
        sceneIndex: sp.index,
        sceneName: sp.scene.name,
        kind: 'scene-shorter',
        sceneDuration: sp.duration,
        videoDuration: sp.videoDuration,
        delta: sp.delta,
      });
    }
  }
  return out;
}

/** Validation performed before an export starts. Returns human-readable errors. */
export function validateForExport(project: Project, spans: SceneSpan[]): string[] {
  const errors: string[] = [];
  if (project.scenes.length === 0) return ['Add at least one scene before exporting.'];
  if (spans.some((s) => s.duration <= 0)) errors.push('Every scene needs at least one slide with a duration greater than 0s.');
  const mismatches = findMismatches(spans);
  for (const m of mismatches) {
    const diff = Math.abs(m.delta).toFixed(2);
    errors.push(
      m.kind === 'scene-longer'
        ? `Scene ${m.sceneIndex + 1} "${m.sceneName}": slides run ${fmtS(m.sceneDuration)} but the presenter video is ${fmtS(m.videoDuration)} (${diff}s too long). Trim the video or adjust slide durations.`
        : `Scene ${m.sceneIndex + 1} "${m.sceneName}": presenter video is ${fmtS(m.videoDuration)} but slides only run ${fmtS(m.sceneDuration)} (${diff}s too short). Trim the video or adjust slide durations.`,
    );
  }
  return errors;
}

const fmtS = (n: number) => `${n.toFixed(2)}s`;
