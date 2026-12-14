import { useEffect, useRef, useSyncExternalStore, type RefObject } from 'react';
import type { Project } from '../types';
import type { SceneSpan } from '../lib/timeline';
import { PreviewEngine } from '../preview/PreviewEngine';
import type { TimeStore } from '../preview/timeStore';
import { fmtTime } from '../lib/time';
import { IconNext, IconPause, IconPlay, IconPrev, IconVolume } from './icons';

type Props = {
  project: Project;
  blobs: Map<string, Blob>;
  blobsVersion: number;
  spans: SceneSpan[];
  total: number;
  timeStore: TimeStore;
  playing: boolean;
  onPlayingChange: (p: boolean) => void;
  selectedSceneId: string | null;
  onSelectScene: (id: string) => void;
  seekRef?: RefObject<((t: number) => void) | null>;
};

export function Preview({
  project,
  blobs,
  blobsVersion,
  spans,
  total,
  timeStore,
  playing,
  onPlayingChange,
  selectedSceneId,
  onSelectScene,
  seekRef,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<PreviewEngine | null>(null);
  const t = useSyncExternalStore(timeStore.subscribe, timeStore.get);

  // Create engine once.
  useEffect(() => {
    if (!canvasRef.current) return;
    const engine = new PreviewEngine(canvasRef.current);
    engine.onTime = (time) => timeStore.set(time);
    engine.onPlayingChange = (p) => onPlayingChange(p);
    engineRef.current = engine;
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Push project / timeline updates into the engine.
  useEffect(() => {
    engineRef.current?.setProject(project, blobs, spans, total);
    // Clamp the store too when total shrinks.
    const cur = timeStore.get();
    if (cur > total) {
      timeStore.set(total);
      engineRef.current?.seek(total);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, blobs, blobsVersion, spans, total]);

  // Keyboard: space toggles playback when not typing in an input.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        const eng = engineRef.current;
        if (!eng) return;
        if (eng.playing) eng.pause();
        else eng.play();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const currentSpan = spans.find((s) => t >= s.start && t < s.end) ?? (spans.length && t >= total ? spans[spans.length - 1] : null);

  const togglePlay = () => {
    const eng = engineRef.current;
    if (!eng) return;
    if (eng.playing) eng.pause();
    else eng.play();
  };

  const goScene = (dir: -1 | 1) => {
    const eng = engineRef.current;
    if (!eng || spans.length === 0) return;
    let idx = spans.findIndex((s) => t >= s.start && t < s.end);
    if (idx < 0) idx = spans.length - 1;
    if (dir === -1) {
      // Jump to start of current scene, or previous scene if already near its start.
      if (t - spans[idx].start > 0.35) eng.seek(spans[idx].start);
      else if (idx > 0) eng.seek(spans[idx - 1].start);
      else eng.seek(0);
    } else {
      if (idx < spans.length - 1) eng.seek(spans[idx + 1].start);
      else eng.seek(total);
    }
  };

  const seekTo = (time: number) => engineRef.current?.seek(time);
  if (seekRef) seekRef.current = seekTo;

  const hasContent = spans.length > 0 && total > 0;
  const currentScene = currentSpan?.scene ?? null;
  const selectedScene = spans.find((s) => s.scene.id === selectedSceneId) ?? null;

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-zinc-900/40">
      {/* Canvas stage: frame is as large as fits (container query units) */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4 [container-type:size]">
        <div className="relative aspect-video w-[min(100cqw,calc(100cqh*16/9))]">
          <div className="relative h-full w-full overflow-hidden rounded-xl bg-black shadow-2xl shadow-black/50 ring-1 ring-zinc-800">
            <canvas ref={canvasRef} className="block h-full w-full" />
            {!hasContent && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center">
                <div className="text-sm font-medium text-zinc-300">Your preview will appear here</div>
                <div className="max-w-sm text-xs text-zinc-500">
                  Upload presenter videos and slides on the left, then create a scene. Slides fill the canvas and the presenter video plays in the top-right corner.
                </div>
              </div>
            )}
            {hasContent && currentScene && (
              <div className="pointer-events-none absolute bottom-3 left-3 rounded-md bg-black/60 px-2.5 py-1 text-xs font-medium text-zinc-100 backdrop-blur-sm">
                {currentScene.name}
                {currentSpan && currentSpan.slides.length > 0 && (
                  <span className="ml-2 text-zinc-400">
                    Slide {Math.max(0, currentSpan.slides.findIndex((s) => t >= s.start && t < s.end)) + 1}/{currentSpan.slides.length}
                  </span>
                )}
                {currentScene.videoId === null && <span className="ml-2 text-amber-300/80">slide-only</span>}
              </div>
            )}
            {hasContent && !playing && (
              <button
                onClick={togglePlay}
                className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors hover:bg-black/15"
                aria-label="Play"
              >
                <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/55 text-white opacity-0 backdrop-blur-sm transition-opacity hover:opacity-100">
                  <IconPlay width={26} height={26} />
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Transport controls */}
      <div className="shrink-0 border-t border-zinc-800 bg-zinc-950/80 px-4 py-3">
        <div className="mb-2 flex items-center gap-2">
          <span className="w-14 shrink-0 font-mono text-xs tabular-nums text-zinc-300">{fmtTime(t, true)}</span>
          <input
            type="range"
            min={0}
            max={Math.max(0.01, total)}
            step={0.01}
            value={Math.min(t, total)}
            onChange={(e) => seekTo(Number(e.target.value))}
            className="h-1.5 w-full cursor-pointer"
            disabled={!hasContent}
            aria-label="Seek"
          />
          <span className="w-14 shrink-0 text-right font-mono text-xs tabular-nums text-zinc-500">{fmtTime(total)}</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => goScene(-1)}
              disabled={!hasContent}
              title="Previous scene"
              className="rounded-md p-2 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
            >
              <IconPrev />
            </button>
            <button
              onClick={togglePlay}
              disabled={!hasContent}
              title={playing ? 'Pause (Space)' : 'Play (Space)'}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-500 text-white hover:bg-indigo-400 disabled:opacity-40"
            >
              {playing ? <IconPause /> : <IconPlay className="translate-x-[1px]" />}
            </button>
            <button
              onClick={() => goScene(1)}
              disabled={!hasContent}
              title="Next scene"
              className="rounded-md p-2 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
            >
              <IconNext />
            </button>
          </div>

          <div className="flex min-w-0 items-center gap-2 text-xs text-zinc-500">
            {selectedScene && (
              <button
                onClick={() => seekTo(selectedScene.start)}
                className="truncate rounded-md border border-zinc-800 px-2 py-1 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
                title="Jump to the selected scene"
              >
                Selected: <span className="text-zinc-200">{selectedScene.scene.name}</span>
              </button>
            )}
            {currentScene?.videoId && (
              <span className="hidden items-center gap-1 text-zinc-500 sm:inline-flex" title="Audio comes from the scene's presenter video">
                <IconVolume width={13} height={13} /> presenter audio
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {spans.length > 0 && (
              <div className="flex items-center gap-1">
                {spans.map((sp) => (
                  <button
                    key={sp.scene.id}
                    onClick={() => {
                      onSelectScene(sp.scene.id);
                      seekTo(sp.start);
                    }}
                    title={`${sp.scene.name} · ${sp.duration.toFixed(1)}s`}
                    className={`h-2.5 rounded-full transition-all ${
                      sp.scene.id === (currentSpan?.scene.id ?? '') ? 'w-6 bg-indigo-400' : 'w-2.5 bg-zinc-700 hover:bg-zinc-500'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
