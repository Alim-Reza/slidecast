import { useEffect, useMemo, useRef, useState } from 'react';
import { AssetLibrary } from './components/AssetLibrary';
import { Preview } from './components/Preview';
import { Timeline } from './components/Timeline';
import { SceneEditor } from './components/SceneEditor';
import { ExportPanel } from './components/ExportPanel';
import { TransitionsPanel } from './components/TransitionsPanel';
import { useProject } from './hooks/useProject';
import { useAssetUrls } from './hooks/useAssetUrls';
import { buildTimeline, findMismatches, validateForExport } from './lib/timeline';
import { TimeStore } from './preview/timeStore';
import { fmtBytes } from './lib/time';
import { estimateUsage } from './lib/storage';
import { IconX } from './components/icons';

export default function App() {
  const api = useProject();
  const { project, blobs, blobsVersion } = api;
  const urls = useAssetUrls(blobs, blobsVersion);
  const timeStore = useMemo(() => new TimeStore(), []);
  const [playing, setPlaying] = useState(false);
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  const previewSeekRef = useRef<((t: number) => void) | null>(null);

  const timeline = useMemo(() => buildTimeline(project), [project]);
  const mismatches = useMemo(() => findMismatches(timeline.scenes), [timeline]);
  const exportErrors = useMemo(() => validateForExport(project, timeline.scenes), [project, timeline]);

  useEffect(() => {
    if (!api.ready) return;
    estimateUsage().then(setUsage);
  }, [api.ready, blobsVersion]);

  const seek = (t: number) => {
    timeStore.set(t);
    previewSeekRef.current?.(t);
  };

  return (
    <div className="flex h-full flex-col">
      {/* Top bar */}
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-zinc-800 bg-zinc-950 px-4">
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-500 text-[11px] font-black text-white">S</div>
          <span className="text-sm font-semibold tracking-tight text-zinc-100">SlideCast</span>
          <span className="text-xs text-zinc-500">Video + Slide Composer</span>
        </div>
        <div className="ml-auto flex items-center gap-3 text-[11px] text-zinc-500">
          {usage && (
            <span title="Approximate browser storage used by saved assets">
              Local storage: {fmtBytes(usage.usage)}
            </span>
          )}
          <span className="hidden items-center gap-1 md:inline-flex">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> 100% on-device
          </span>
          {(project.assets.length > 0 || project.scenes.length > 0) && (
            <button
              onClick={() => {
                if (confirm('Clear all assets and scenes? This cannot be undone.')) {
                  api.resetProject();
                  timeStore.set(0);
                }
              }}
              className="rounded-md border border-zinc-800 px-2 py-1 text-zinc-400 hover:border-red-500/50 hover:text-red-300"
            >
              Clear project
            </button>
          )}
        </div>
      </header>

      {/* Main three-area layout */}
      <div className="flex min-h-0 flex-1">
        <AssetLibrary
          assets={project.assets}
          urls={urls}
          uploading={api.uploading}
          hasScene={project.scenes.length > 0}
          onUpload={api.addFiles}
          onRemove={api.removeAsset}
          onReorder={api.reorderAssets}
          onAddSlideToScene={(assetId) => {
            const target = api.selectedSceneId ?? project.scenes[0]?.id;
            if (target) api.addSlideToScene(target, assetId);
          }}
          onAssignVideo={(videoId) => {
            const target = api.selectedSceneId ?? project.scenes[0]?.id;
            if (target) api.assignVideo(target, videoId);
          }}
          onNewSceneWith={(asset) => api.addSceneWith(asset)}
        />

        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col">
            <Preview
              project={project}
              blobs={blobs}
              blobsVersion={blobsVersion}
              spans={timeline.scenes}
              total={timeline.total}
              timeStore={timeStore}
              playing={playing}
              onPlayingChange={setPlaying}
              selectedSceneId={api.selectedSceneId}
              onSelectScene={api.setSelectedSceneId}
              seekRef={previewSeekRef}
            />
          </div>
          <SceneEditor api={api} spans={timeline.scenes} urls={urls} onSeek={seek} />
        </main>

        <aside className="flex h-full w-[300px] shrink-0 flex-col border-l border-zinc-800 bg-zinc-950">
          <div className="scroll-slim min-h-0 flex-1 overflow-y-auto">
            <TransitionsPanel project={project} api={api} />
            <ExportPanel
              project={project}
              blobs={blobs}
              blobsVersion={blobsVersion}
              total={timeline.total}
              spans={timeline.scenes}
              errors={exportErrors}
              onBeforeExport={() => setPlaying(false)}
            />
          </div>
          <div className="border-t border-zinc-800 p-4 text-[11px] leading-relaxed text-zinc-500">
            <div className="mb-1.5 font-semibold uppercase tracking-wider text-zinc-400">Composition</div>
            <ul className="space-y-1">
              <li>· Slides fill the 16:9 canvas.</li>
              <li>· Presenter video overlays the top-right corner and plays continuously through the scene's slides.</li>
              <li>· Audio comes from the active scene's presenter video.</li>
              <li>· Scene changes hand over to the next scene's presenter video.</li>
            </ul>
            {mismatches.length > 0 && (
              <div className="mt-2 rounded-md bg-amber-500/10 px-2 py-1.5 text-amber-300">
                {mismatches.length} scene{mismatches.length === 1 ? '' : 's'} with timing mismatches
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Timeline spans the width below the three areas */}
      <Timeline
        spans={timeline.scenes}
        total={timeline.total}
        timeStore={timeStore}
        selectedSceneId={api.selectedSceneId}
        onSelectScene={(id) => {
          api.setSelectedSceneId(id);
        }}
        onSeek={seek}
      />

      {/* Notices */}
      <div className="pointer-events-none fixed right-4 top-14 z-50 flex w-80 flex-col gap-2">
        {api.storageWarning && (
          <div className="pointer-events-auto flex items-start gap-2 rounded-lg border border-amber-500/40 bg-zinc-900 p-2.5 text-xs text-amber-200 shadow-xl">
            <span className="flex-1">{api.storageWarning}</span>
          </div>
        )}
        {api.notices.map((n) => (
          <div
            key={n.id}
            className={`pointer-events-auto flex items-start gap-2 rounded-lg border p-2.5 text-xs shadow-xl ${
              n.kind === 'error' ? 'border-red-500/40 bg-zinc-900 text-red-200' : 'border-zinc-700 bg-zinc-900 text-zinc-200'
            }`}
          >
            <span className="flex-1">{n.text}</span>
            <button
              onClick={() => api.dismissNotice(n.id)}
              className="text-zinc-500 hover:text-zinc-200"
              aria-label="Dismiss"
            >
              <IconX width={12} height={12} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
