import type { Project, SceneTransition, SlideTransition } from '../types';
import { DEFAULT_TRANSITIONS } from '../types';
import type { ProjectApi } from '../hooks/useProject';

const SLIDE_OPTIONS: { value: SlideTransition; label: string }[] = [
  { value: 'crossfade', label: 'Crossfade (dissolve)' },
  { value: 'fade', label: 'Fade through black' },
  { value: 'none', label: 'None (hard cut)' },
];

const SCENE_OPTIONS: { value: SceneTransition; label: string }[] = [
  { value: 'fade', label: 'Fade through black' },
  { value: 'none', label: 'None (hard cut)' },
];

export function TransitionsPanel({ project, api }: { project: Project; api: ProjectApi }) {
  const tr = project.transitions ?? DEFAULT_TRANSITIONS;
  const hasScenes = project.scenes.length > 0;
  const sceneHasVideo = project.scenes.some((s) => s.videoId);

  return (
    <section className="flex flex-col gap-2.5 border-t border-zinc-800 p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-zinc-200">Transitions</h2>
        <span className="text-[11px] text-zinc-500">keeps slide timings</span>
      </div>

      <label className="flex flex-col gap-1 text-[11px] text-zinc-400">
        Between slides
        <select
          value={tr.slide}
          disabled={!hasScenes}
          onChange={(e) => api.setTransitions({ slide: e.target.value as SlideTransition })}
          className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-indigo-500 disabled:opacity-50"
        >
          {SLIDE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </label>

      {tr.slide !== 'none' && (
        <label className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
          Slide transition length
          <span className="inline-flex items-center rounded-md border border-zinc-700 bg-zinc-900 focus-within:border-indigo-500">
            <input
              type="number"
              min={0.2}
              max={2}
              step={0.1}
              value={tr.slideDuration}
              onChange={(e) => {
                const n = parseFloat(e.target.value);
                if (isFinite(n)) api.setTransitions({ slideDuration: Math.min(2, Math.max(0.2, n)) });
              }}
              className="w-14 bg-transparent px-1.5 py-1 text-right text-xs tabular-nums text-zinc-100 outline-none"
            />
            <span className="pr-1.5 text-[11px] text-zinc-500">s</span>
          </span>
        </label>
      )}

      <label className="flex flex-col gap-1 text-[11px] text-zinc-400">
        Between scenes
        <select
          value={tr.scene}
          disabled={!hasScenes}
          onChange={(e) => api.setTransitions({ scene: e.target.value as SceneTransition })}
          className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-indigo-500 disabled:opacity-50"
        >
          {SCENE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </label>

      {(tr.scene !== 'none' || tr.presenterFade) && (
        <label className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
          Scene fade length
          <span className="inline-flex items-center rounded-md border border-zinc-700 bg-zinc-900 focus-within:border-indigo-500">
            <input
              type="number"
              min={0.2}
              max={2}
              step={0.1}
              value={tr.sceneDuration}
              onChange={(e) => {
                const n = parseFloat(e.target.value);
                if (isFinite(n)) api.setTransitions({ sceneDuration: Math.min(2, Math.max(0.2, n)) });
              }}
              className="w-14 bg-transparent px-1.5 py-1 text-right text-xs tabular-nums text-zinc-100 outline-none"
            />
            <span className="pr-1.5 text-[11px] text-zinc-500">s</span>
          </span>
        </label>
      )}

      <label className="flex items-start gap-2 text-[11px] text-zinc-400">
        <input
          type="checkbox"
          checked={tr.presenterFade}
          disabled={!hasScenes || !sceneHasVideo}
          onChange={(e) => api.setTransitions({ presenterFade: e.target.checked })}
          className="mt-0.5 accent-indigo-500"
        />
        <span>
          Fade presenter overlay &amp; audio at scene edges
          <span className="block text-[10px] text-zinc-600">Makes scene handovers smooth; off = instant switch.</span>
        </span>
      </label>

      <p className="text-[10px] leading-relaxed text-zinc-600">
        Fades happen inside each slide&apos;s duration, centered on the slide change, so durations and audio sync stay exactly as configured.
      </p>
    </section>
  );
}
