import { useRef, useState } from 'react';
import type { Scene, SlideAsset, VideoAsset } from '../types';
import type { SceneSpan } from '../lib/timeline';
import { findMismatches, sceneDuration } from '../lib/timeline';
import { fmtTime } from '../lib/time';
import type { ProjectApi } from '../hooks/useProject';
import { IconCopy, IconDown, IconGrip, IconPlus, IconTrash, IconUp, IconWarn, IconX } from './icons';

type Props = {
  api: ProjectApi;
  spans: SceneSpan[];
  urls: Map<string, string>;
  onSeek: (t: number) => void;
};

function NumberInput({
  value,
  onCommit,
  min,
  max,
  step = 0.1,
  suffix = 's',
  className = '',
}: {
  value: number;
  onCommit: (v: number) => void;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''));
  const commit = () => {
    if (draft === null) return;
    const n = parseFloat(draft);
    if (isFinite(n)) onCommit(Math.min(max, Math.max(min, n)));
    setDraft(null);
  };
  return (
    <span className={`inline-flex items-center rounded-md border border-zinc-700 bg-zinc-900 focus-within:border-indigo-500 ${className}`}>
      <input
        type="number"
        value={shown}
        min={min}
        max={max}
        step={step}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setDraft(null);
            (e.target as HTMLInputElement).blur();
          }
        }}
        className="w-16 bg-transparent px-1.5 py-1 text-right text-xs tabular-nums text-zinc-100 outline-none"
      />
      <span className="pr-1.5 text-[11px] text-zinc-500">{suffix}</span>
    </span>
  );
}

function ScenePicker({ scenes, selectedId, spans, onSelect, onAdd, onReorder }: {
  scenes: Scene[];
  selectedId: string | null;
  spans: SceneSpan[];
  onSelect: (id: string) => void;
  onAdd: () => void;
  onReorder: (fromId: string, toId: string) => void;
}) {
  const [overId, setOverId] = useState<string | null>(null);
  const dragId = useRef<string | null>(null);

  const spanById = new Map(spans.map((s) => [s.scene.id, s]));

  return (
    <div className="border-b border-zinc-800 bg-zinc-950/70 p-3">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Scenes</h3>
        <button
          onClick={onAdd}
          className="inline-flex items-center gap-1 rounded-md bg-indigo-500 px-2 py-1 text-[11px] font-semibold text-white hover:bg-indigo-400"
        >
          <IconPlus width={12} height={12} /> Add scene
        </button>
      </div>
      <div className="scroll-slim flex gap-2 overflow-x-auto pb-1">
        {scenes.length === 0 && (
          <div className="py-2 text-xs text-zinc-600">No scenes yet. Upload media, then click “Add scene”.</div>
        )}
        {scenes.map((sc, i) => {
          const sp = spanById.get(sc.id);
          const selected = sc.id === selectedId;
          const mism = sp ? findMismatches([sp], 0.05)[0] : undefined;
          return (
            <div
              key={sc.id}
              draggable
              onDragStart={(e) => {
                dragId.current = sc.id;
                e.dataTransfer.setData('application/x-slidecast-scene', sc.id);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragEnd={() => {
                dragId.current = null;
                setOverId(null);
              }}
              onDragOver={(e) => {
                if (dragId.current && dragId.current !== sc.id) {
                  e.preventDefault();
                  setOverId(sc.id);
                }
              }}
              onDragLeave={() => setOverId((cur) => (cur === sc.id ? null : cur))}
              onDrop={(e) => {
                e.preventDefault();
                if (dragId.current && dragId.current !== sc.id) onReorder(dragId.current, sc.id);
                dragId.current = null;
                setOverId(null);
              }}
              onClick={() => onSelect(sc.id)}
              className={`group relative w-36 shrink-0 cursor-pointer rounded-lg border p-2 text-left transition-colors ${
                selected ? 'border-indigo-500 bg-indigo-500/10' : 'border-zinc-800 bg-zinc-900 hover:border-zinc-600'
              } ${overId === sc.id ? 'ring-2 ring-indigo-400' : ''}`}
              title="Click to select · drag to reorder scenes"
            >
              <div className="flex items-center gap-1 text-[11px] text-zinc-500">
                <IconGrip width={11} height={11} />
                <span>Scene {i + 1}</span>
                {mism && <IconWarn width={12} height={12} className="ml-auto text-amber-400" />}
              </div>
              <div className="mt-0.5 truncate text-xs font-semibold text-zinc-100">{sc.name}</div>
              <div className="mt-1 truncate text-[10px] text-zinc-500">
                {sp ? `${fmtTime(sp.duration, true)} · ${sc.slides.length} slide${sc.slides.length === 1 ? '' : 's'}` : ''}
              </div>
              <div className="mt-1 truncate text-[10px] text-zinc-500">
                {sc.videoId ? (sp?.video?.name ?? 'video') : <span className="text-amber-400/80">slide-only</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function VideoSection({ scene, span, videos, urls, api, onSeek }: {
  scene: Scene;
  span: SceneSpan | undefined;
  videos: VideoAsset[];
  urls: Map<string, string>;
  api: ProjectApi;
  onSeek: (t: number) => void;
}) {
  const video = span?.video ?? null;
  const [previewTime, setPreviewTime] = useState(0);
  const videoElRef = useRef<HTMLVideoElement>(null);

  const trimEnd = video ? Math.min(scene.trimEnd ?? video.duration, video.duration) : 0;
  const trimStart = video ? Math.min(scene.trimStart, Math.max(0, trimEnd - 0.1)) : 0;
  const trimmed = video ? Math.max(0, trimEnd - trimStart) : 0;
  const sceneDur = sceneDuration(scene);
  const delta = sceneDur - trimmed;

  const setTrim = (start: number, end: number | null) => {
    api.setTrim(scene.id, start, end);
    const el = videoElRef.current;
    if (el) el.currentTime = Math.max(0, Math.min(start, video ? video.duration : 0));
  };

  const seekVideo = (t: number) => {
    const el = videoElRef.current;
    if (!el) return;
    el.currentTime = t;
    setPreviewTime(t);
    if (span) onSeek(span.start + (t - trimStart));
  };

  return (
    <div className="border-b border-zinc-800 p-4">
      <div className="mb-2 flex items-center justify-between">
        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Presenter video</h4>
        {video && <span className="font-mono text-[11px] text-zinc-500">{video.name}</span>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs text-zinc-400" htmlFor="scene-video">Source</label>
        <select
          id="scene-video"
          value={scene.videoId ?? ''}
          onChange={(e) => api.assignVideo(scene.id, e.target.value || null)}
          className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-indigo-500"
        >
          <option value="">No video — slide-only scene</option>
          {videos.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name} ({fmtTime(v.duration, true)})
            </option>
          ))}
        </select>
      </div>

      {!video && (
        <p className="mt-2 text-xs text-zinc-500">
          This scene shows slides only with no presenter overlay and no audio.
        </p>
      )}

      {video && (
        <div className="mt-3 space-y-3">
          <div className="flex gap-3">
            <div className="relative w-44 shrink-0 overflow-hidden rounded-md bg-black ring-1 ring-zinc-800">
              <video
                ref={videoElRef}
                src={urls.get(video.id)}
                muted
                playsInline
                preload="metadata"
                className="aspect-video w-full object-contain"
                onLoadedMetadata={(e) => {
                  e.currentTarget.currentTime = trimStart;
                }}
                onTimeUpdate={(e) => setPreviewTime(e.currentTarget.currentTime)}
                onSeeked={(e) => setPreviewTime(e.currentTarget.currentTime)}
              />
              <span className="pointer-events-none absolute bottom-1 right-1 rounded bg-black/70 px-1 font-mono text-[10px] text-zinc-200">
                {fmtTime(previewTime, true)} / {fmtTime(video.duration, true)}
              </span>
            </div>
            <div className="min-w-0 flex-1 text-[11px] text-zinc-400">
              <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                <span className="text-zinc-500">Source length</span><span className="font-mono">{fmtTime(video.duration, true)}</span>
                <span className="text-zinc-500">Trimmed length</span><span className="font-mono text-zinc-200">{trimmed.toFixed(2)}s</span>
                <span className="text-zinc-500">Scene (slides)</span><span className="font-mono text-zinc-200">{sceneDur.toFixed(2)}s</span>
                <span className="text-zinc-500">Resolution</span><span className="font-mono">{video.width}×{video.height}</span>
              </div>
              <div
                className={`mt-2 rounded-md px-2 py-1.5 text-[11px] ${
                  Math.abs(delta) <= 0.05
                    ? 'bg-emerald-500/10 text-emerald-300'
                    : 'bg-amber-500/10 text-amber-300'
                }`}
              >
                {Math.abs(delta) <= 0.05
                  ? 'Video length matches the slides.'
                  : delta > 0
                    ? `Slides run ${delta.toFixed(2)}s longer than the trimmed video. Shorten slides or extend the trim.`
                    : `Video runs ${Math.abs(delta).toFixed(2)}s longer than the slides. Trim more or lengthen slides.`}
              </div>
            </div>
          </div>

          {/* Trimming */}
          <div>
            <div className="mb-1 flex items-center justify-between text-[11px] text-zinc-500">
              <span>Trim range</span>
              <span className="font-mono">
                {trimStart.toFixed(2)}s → {trimEnd.toFixed(2)}s
              </span>
            </div>
            <div className="relative h-8 w-full rounded-md bg-zinc-900 ring-1 ring-zinc-800">
              {/* selected range */}
              <div
                className="absolute top-0 bottom-0 rounded-sm bg-indigo-500/25 ring-1 ring-indigo-400/60"
                style={{ left: `${(trimStart / video.duration) * 100}%`, width: `${((trimEnd - trimStart) / video.duration) * 100}%` }}
              />
              {/* playhead of the small video preview */}
              <div
                className="pointer-events-none absolute top-0 bottom-0 w-px bg-zinc-300/70"
                style={{ left: `${(Math.min(previewTime, video.duration) / video.duration) * 100}%` }}
              />
              <input
                type="range"
                min={0}
                max={video.duration}
                step={0.05}
                value={trimStart}
                onChange={(e) => setTrim(Math.min(Number(e.target.value), trimEnd - 0.1), scene.trimEnd)}
                onPointerUp={(e) => seekVideo(Number((e.target as HTMLInputElement).value))}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                aria-label="Trim start"
                title="Drag to set trim start"
              />
              <div
                className="pointer-events-none absolute top-0 bottom-0 w-2 cursor-ew-resize rounded-l-sm bg-indigo-400"
                style={{ left: `calc(${(trimStart / video.duration) * 100}% - 2px)` }}
              />
              <div
                className="pointer-events-none absolute top-0 bottom-0 w-2 cursor-ew-resize rounded-r-sm bg-indigo-400"
                style={{ left: `calc(${(trimEnd / video.duration) * 100}% - 6px)` }}
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                Start
                <NumberInput
                  value={trimStart}
                  min={0}
                  max={Math.max(0, trimEnd - 0.1)}
                  onCommit={(v) => setTrim(v, scene.trimEnd)}
                />
              </label>
              <label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                End
                <NumberInput
                  value={trimEnd}
                  min={Math.min(video.duration, trimStart + 0.1)}
                  max={video.duration}
                  onCommit={(v) => setTrim(trimStart, v >= video.duration - 0.01 ? null : v)}
                />
              </label>
              <button
                onClick={() => {
                  setTrim(0, null);
                  seekVideo(0);
                }}
                className="rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 hover:border-zinc-500 hover:bg-zinc-800"
              >
                Reset trim
              </button>
              <button
                onClick={() => {
                  const el = videoElRef.current;
                  if (el) {
                    setTrim(Math.round(el.currentTime * 100) / 100, scene.trimEnd);
                  }
                }}
                className="rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 hover:border-zinc-500 hover:bg-zinc-800"
                title="Set the trim start to the preview position"
              >
                Set start to preview
              </button>
              <button
                onClick={() => {
                  const el = videoElRef.current;
                  if (el && el.currentTime > trimStart + 0.1) setTrim(trimStart, Math.round(el.currentTime * 100) / 100);
                }}
                className="rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 hover:border-zinc-500 hover:bg-zinc-800"
                title="Set the trim end to the preview position"
              >
                Set end to preview
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SlidesSection({ scene, span, slides, urls, api, onSeek, selectedSlideId }: {
  scene: Scene;
  span: SceneSpan | undefined;
  slides: SlideAsset[];
  urls: Map<string, string>;
  api: ProjectApi;
  onSeek: (t: number) => void;
  selectedSlideId: string | null;
}) {
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const dragSlideId = useRef<string | null>(null);
  const slideMap = new Map(slides.map((s) => [s.id, s]));
  const sceneDur = sceneDuration(scene);
  const trimmed = span?.videoDuration ?? 0;
  const hasVideo = !!span?.video;
  const mismatch = hasVideo && Math.abs(sceneDur - trimmed) > 0.05;

  const onDropSlide = (targetId: string) => {
    if (dragSlideId.current && dragSlideId.current !== targetId) api.reorderSlides(scene.id, dragSlideId.current, targetId);
    dragSlideId.current = null;
    setOverIndex(null);
  };

  return (
    <div className="p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
          Slides <span className="text-zinc-600">({scene.slides.length})</span>
        </h4>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-zinc-500">Total</span>
          <span className="rounded-md bg-zinc-800 px-2 py-1 font-mono text-xs font-semibold text-zinc-100">{sceneDur.toFixed(2)}s</span>
          {hasVideo && (
            <button
              onClick={() => api.fitSlidesToVideo(scene.id)}
              disabled={scene.slides.length === 0}
              className="rounded-md border border-indigo-500/50 bg-indigo-500/10 px-2 py-1 text-[11px] font-medium text-indigo-300 hover:bg-indigo-500/20 disabled:opacity-40"
              title="Proportionally rescale slide durations so their total matches the trimmed presenter video"
            >
              Fit to video ({trimmed.toFixed(2)}s)
            </button>
          )}
        </div>
      </div>

      {mismatch && (
        <div className="mb-2 flex items-center gap-1.5 rounded-md bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-300">
          <IconWarn width={13} height={13} className="shrink-0" />
          Slides and trimmed video differ by {Math.abs(sceneDur - trimmed).toFixed(2)}s — fix before export.
        </div>
      )}

      <div className="space-y-1.5">
        {scene.slides.length === 0 && (
          <div className="rounded-lg border border-dashed border-zinc-700 px-3 py-5 text-center text-xs text-zinc-500">
            No slides in this scene. Add one from the asset library or the picker below.
          </div>
        )}
        {scene.slides.map((sl, i) => {
          const asset = slideMap.get(sl.assetId);
          const sp = span?.slides[i];
          const selected = sl.id === selectedSlideId;
          return (
            <div
              key={sl.id}
              draggable
              onDragStart={(e) => {
                dragSlideId.current = sl.id;
                e.dataTransfer.setData('application/x-slidecast-slide', sl.id);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragEnd={() => {
                dragSlideId.current = null;
                setOverIndex(null);
              }}
              onDragOver={(e) => {
                if (dragSlideId.current && dragSlideId.current !== sl.id) {
                  e.preventDefault();
                  setOverIndex(i);
                }
              }}
              onDragLeave={() => setOverIndex((cur) => (cur === i ? null : cur))}
              onDrop={(e) => {
                e.preventDefault();
                onDropSlide(sl.id);
              }}
              onClick={() => api.setSelectedSlideId(sl.id)}
              className={`flex items-center gap-2 rounded-lg border p-1.5 transition-colors ${
                selected ? 'border-indigo-500/70 bg-indigo-500/10' : 'border-zinc-800 bg-zinc-900/60 hover:border-zinc-700'
              } ${overIndex === i ? 'ring-2 ring-indigo-400' : ''}`}
            >
              <span className="cursor-grab text-zinc-600 hover:text-zinc-400" title="Drag to reorder">
                <IconGrip />
              </span>
              <span className="w-5 shrink-0 text-center font-mono text-[11px] text-zinc-500">{i + 1}</span>
              <button
                className="relative h-11 w-[72px] shrink-0 overflow-hidden rounded bg-zinc-800 ring-1 ring-zinc-700"
                onClick={(e) => {
                  e.stopPropagation();
                  if (sp) onSeek(sp.start + 0.01);
                }}
                title="Preview this slide"
              >
                {asset && urls.get(asset.id) && (
                  <img src={urls.get(asset.id)} alt="" className="h-full w-full object-cover" draggable={false} />
                )}
              </button>
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-medium text-zinc-200">{asset?.name ?? 'Missing slide'}</div>
                <div className="mt-0.5 font-mono text-[10px] text-zinc-500">
                  {sp ? `${fmtTime(sp.start)} – ${fmtTime(sp.end)}` : ''}
                </div>
              </div>
              <label className="flex items-center gap-1 text-[11px] text-zinc-500" onClick={(e) => e.stopPropagation()}>
                <NumberInput
                  value={sl.duration}
                  min={0.1}
                  max={3600}
                  onCommit={(v) => api.updateSlide(scene.id, sl.id, { duration: Math.round(v * 100) / 100 })}
                />
              </label>
              <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                <button
                  disabled={i === 0}
                  onClick={() => api.moveSlide(scene.id, sl.id, -1)}
                  className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-25"
                  title="Move up"
                >
                  <IconUp width={13} height={13} />
                </button>
                <button
                  disabled={i === scene.slides.length - 1}
                  onClick={() => api.moveSlide(scene.id, sl.id, 1)}
                  className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-25"
                  title="Move down"
                >
                  <IconDown width={13} height={13} />
                </button>
                <button
                  onClick={() => api.removeSlide(scene.id, sl.id)}
                  className="rounded p-1 text-zinc-500 hover:bg-red-500/15 hover:text-red-400"
                  title="Remove slide from scene"
                >
                  <IconX width={13} height={13} />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <SlidePicker scene={scene} slides={slides} api={api} urls={urls} />
    </div>
  );
}

function SlidePicker({ scene, slides, api, urls }: { scene: Scene; slides: SlideAsset[]; api: ProjectApi; urls: Map<string, string> }) {
  const [open, setOpen] = useState(false);
  const used = new Set(scene.slides.map((s) => s.assetId));
  return (
    <div className="relative mt-3">
      <button
        onClick={() => setOpen((o) => !o)}
        disabled={slides.length === 0}
        className="inline-flex items-center gap-1 rounded-md border border-zinc-700 px-2 py-1 text-[11px] font-medium text-zinc-300 hover:border-zinc-500 hover:bg-zinc-800 disabled:opacity-40"
      >
        <IconPlus width={12} height={12} /> Add slide…
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="scroll-slim absolute left-0 z-20 mt-1 max-h-64 w-72 overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-900 p-1 shadow-xl">
            {slides.length === 0 && <div className="p-2 text-xs text-zinc-500">Upload slides first.</div>}
            {slides.map((s) => (
              <button
                key={s.id}
                onClick={() => {
                  api.addSlideToScene(scene.id, s.id);
                  setOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-md p-1.5 text-left hover:bg-zinc-800"
              >
                <img src={urls.get(s.id)} alt="" className="h-8 w-12 rounded object-cover" />
                <span className="min-w-0 flex-1 truncate text-xs text-zinc-200">{s.name}</span>
                {used.has(s.id) && <span className="text-[10px] text-zinc-500">in scene</span>}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function SceneEditor({ api, spans, urls, onSeek }: Props) {
  const { project, selectedSceneId } = api;
  const videos = project.assets.filter((a): a is VideoAsset => a.kind === 'video');
  const slides = project.assets.filter((a): a is SlideAsset => a.kind === 'slide');
  const scene = project.scenes.find((s) => s.id === selectedSceneId) ?? null;
  const span = spans.find((s) => s.scene.id === selectedSceneId);
  const [renaming, setRenaming] = useState(false);

  return (
    <section className="flex h-[44%] min-h-[280px] shrink-0 flex-col border-t border-zinc-800 bg-zinc-950">
      <ScenePicker
        scenes={project.scenes}
        selectedId={selectedSceneId}
        spans={spans}
        onSelect={(id) => {
          api.setSelectedSceneId(id);
          const sp = spans.find((s) => s.scene.id === id);
          if (sp) onSeek(sp.start + 0.01);
        }}
        onAdd={api.addScene}
        onReorder={api.reorderScenes}
      />

      {!scene && (
        <div className="flex flex-1 items-center justify-center text-sm text-zinc-600">
          Select or create a scene to edit its video and slides.
        </div>
      )}

      {scene && (
        <>
          <div className="flex items-center gap-2 border-b border-zinc-800 px-4 py-2">
            {renaming ? (
              <input
                autoFocus
                defaultValue={scene.name}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v) api.updateScene(scene.id, { name: v });
                  setRenaming(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  if (e.key === 'Escape') setRenaming(false);
                }}
                className="w-56 rounded-md border border-indigo-500 bg-zinc-900 px-2 py-1 text-sm text-zinc-100 outline-none"
              />
            ) : (
              <button onClick={() => setRenaming(true)} className="truncate text-sm font-semibold text-zinc-100 hover:text-indigo-300" title="Click to rename">
                {scene.name}
              </button>
            )}
            <span className="text-xs text-zinc-500">
              {sceneDuration(scene).toFixed(2)}s
              {span?.video ? ` · video ${span.videoDuration.toFixed(2)}s` : ' · slide-only'}
            </span>
            <div className="ml-auto flex items-center gap-1">
              <button
                onClick={() => api.moveScene(scene.id, -1)}
                disabled={project.scenes.findIndex((s) => s.id === scene.id) === 0}
                className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30"
                title="Move scene earlier"
              >
                <IconUp width={14} height={14} />
              </button>
              <button
                onClick={() => api.moveScene(scene.id, 1)}
                disabled={project.scenes.findIndex((s) => s.id === scene.id) === project.scenes.length - 1}
                className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30"
                title="Move scene later"
              >
                <IconDown width={14} height={14} />
              </button>
              <button
                onClick={() => api.duplicateScene(scene.id)}
                className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                title="Duplicate scene"
              >
                <IconCopy width={14} height={14} />
              </button>
              <button
                onClick={() => api.removeScene(scene.id)}
                className="rounded p-1.5 text-zinc-400 hover:bg-red-500/15 hover:text-red-400"
                title="Delete scene"
              >
                <IconTrash width={14} height={14} />
              </button>
            </div>
          </div>
          <div className="scroll-slim min-h-0 flex-1 overflow-y-auto">
            <VideoSection scene={scene} span={span} videos={videos} urls={urls} api={api} onSeek={onSeek} />
            <SlidesSection scene={scene} span={span} slides={slides} urls={urls} api={api} onSeek={onSeek} selectedSlideId={api.selectedSlideId} />
          </div>
        </>
      )}
    </section>
  );
}
