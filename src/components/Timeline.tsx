import { useRef, useSyncExternalStore } from 'react';
import type { SceneSpan } from '../lib/timeline';
import type { TimeStore } from '../preview/timeStore';
import { fmtTime } from '../lib/time';

type Props = {
  spans: SceneSpan[];
  total: number;
  timeStore: TimeStore;
  selectedSceneId: string | null;
  onSelectScene: (id: string) => void;
  onSeek: (t: number) => void;
};

const SLIDE_COLORS = ['bg-indigo-500/70', 'bg-sky-500/70', 'bg-violet-500/70', 'bg-cyan-500/70', 'bg-fuchsia-500/70', 'bg-blue-500/70'];

export function Timeline({ spans, total, timeStore, selectedSceneId, onSelectScene, onSeek }: Props) {
  const t = useSyncExternalStore(timeStore.subscribe, timeStore.get);
  const barRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const seekFromEvent = (clientX: number) => {
    const el = barRef.current;
    if (!el || total <= 0) return;
    const r = el.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    onSeek(frac * total);
  };

  // Tick marks every ~5-15s depending on total length.
  const step = total > 600 ? 60 : total > 240 ? 30 : total > 90 ? 15 : 5;
  const ticks: number[] = [];
  for (let s = 0; s <= total + 0.001; s += step) ticks.push(s);

  return (
    <div className="shrink-0 border-t border-zinc-800 bg-zinc-950 px-4 py-2.5">
      <div className="mb-1.5 flex items-center justify-between text-[11px] text-zinc-500">
        <span className="font-semibold uppercase tracking-wider">Timeline</span>
        <span>
          {spans.length} scene{spans.length === 1 ? '' : 's'} · {fmtTime(total)} total
        </span>
      </div>

      <div
        ref={barRef}
        className="relative h-14 w-full cursor-pointer select-none overflow-hidden rounded-lg bg-zinc-900 ring-1 ring-zinc-800"
        onPointerDown={(e) => {
          if (total <= 0) return;
          dragging.current = true;
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
          // Clicking a scene selects it; the playhead moves to the clicked position.
          const el = barRef.current;
          if (el && total > 0) {
            const r = el.getBoundingClientRect();
            const time = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * total;
            const sp = spans.find((s) => time >= s.start && time < s.end);
            if (sp) onSelectScene(sp.scene.id);
          }
          seekFromEvent(e.clientX);
        }}
        onPointerMove={(e) => {
          if (dragging.current) seekFromEvent(e.clientX);
        }}
        onPointerUp={() => {
          dragging.current = false;
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
      >
        {total <= 0 && (
          <div className="flex h-full items-center justify-center text-xs text-zinc-600">Add scenes to see the timeline</div>
        )}
        {spans.map((sp) => {
          const left = (sp.start / total) * 100;
          const width = (sp.duration / total) * 100;
          const selected = sp.scene.id === selectedSceneId;
          return (
            <div
              key={sp.scene.id}
              className={`absolute top-0 flex h-full flex-col overflow-hidden border-r-2 border-zinc-950 ${
                selected ? 'bg-zinc-800/80' : 'bg-zinc-900'
              }`}
              style={{ left: `${left}%`, width: `${Math.max(width, 0.4)}%` }}
              title={`${sp.scene.name} — ${sp.duration.toFixed(1)}s${sp.video ? ` · video ${sp.videoDuration.toFixed(1)}s` : ' · slide-only'}`}
            >
              <div className="flex min-w-0 items-center gap-1 px-1.5 pt-1 text-[10px] font-medium leading-3 text-zinc-300">
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${sp.video ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                <span className="truncate">{sp.scene.name}</span>
              </div>
              <div className="relative mt-1 flex h-6 w-full">
                {sp.slides.map((sl, i) => (
                  <div
                    key={sl.slideId}
                    className={`h-full border-r border-zinc-950/70 ${SLIDE_COLORS[i % SLIDE_COLORS.length]} ${
                      selected ? 'opacity-100' : 'opacity-60'
                    }`}
                    style={{ width: `${sp.duration > 0 ? (sl.duration / sp.duration) * 100 : 0}%` }}
                    title={`Slide ${i + 1}: ${sl.duration.toFixed(2)}s`}
                  />
                ))}
                {sp.slides.length === 0 && <div className="h-full w-full bg-zinc-800" />}
              </div>
              <div className="truncate px-1.5 pt-0.5 text-[9px] text-zinc-500">{sp.duration.toFixed(1)}s</div>
            </div>
          );
        })}

        {/* Playhead */}
        {total > 0 && (
          <div
            className="pointer-events-none absolute top-0 bottom-0 z-10 w-px bg-red-400"
            style={{ left: `${Math.min(100, (t / total) * 100)}%` }}
          >
            <div className="absolute -left-[5px] top-0 h-2.5 w-2.5 rounded-full bg-red-400 shadow" />
          </div>
        )}
      </div>

      <div className="relative mt-1 h-3 text-[10px] text-zinc-600">
        {total > 0 &&
          ticks.map((s) => (
            <span key={s} className="absolute -translate-x-1/2 font-mono" style={{ left: `${Math.min(100, (s / total) * 100)}%` }}>
              {fmtTime(s)}
            </span>
          ))}
      </div>

      {/* Legend */}
      {spans.length > 0 && (
        <div className="mt-1 flex items-center gap-3 text-[10px] text-zinc-500">
          <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> presenter video</span>
          <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-amber-400" /> slide-only</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded-sm bg-indigo-500/70" /> slides (width = duration)</span>
          <span className="ml-auto">Click or drag to seek · each segment is a scene</span>
        </div>
      )}
    </div>
  );
}
