import { useRef, useState, type DragEvent } from 'react';
import type { Asset, SlideAsset, VideoAsset } from '../types';
import { fmtBytes, fmtTime } from '../lib/time';
import { IconFilm, IconGrip, IconImage, IconPlus, IconTrash, IconUpload, IconX } from './icons';

type Props = {
  assets: Asset[];
  urls: Map<string, string>;
  uploading: string[];
  hasScene: boolean;
  onUpload: (files: File[]) => void;
  onRemove: (id: string) => void;
  onReorder: (kind: 'video' | 'slide', fromId: string, toId: string) => void;
  onAddSlideToScene: (assetId: string) => void;
  onAssignVideo: (videoId: string) => void;
  onNewSceneWith: (asset: Asset) => void;
};

function Thumb({ asset, url }: { asset: Asset; url?: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="relative h-12 w-20 shrink-0 overflow-hidden rounded-md bg-zinc-800 ring-1 ring-zinc-700/60">
      {url && !broken ? (
        asset.kind === 'slide' ? (
          <img src={url} alt="" className="h-full w-full object-cover" onError={() => setBroken(true)} draggable={false} />
        ) : (
          <video src={url} muted preload="metadata" className="pointer-events-none h-full w-full object-cover" />
        )
      ) : (
        <div className="flex h-full w-full items-center justify-center text-zinc-500">
          {asset.kind === 'video' ? <IconFilm /> : <IconImage />}
        </div>
      )}
      {asset.kind === 'video' && (
        <span className="absolute right-1 bottom-1 rounded bg-black/75 px-1 text-[10px] font-medium leading-4 text-white">
          {fmtTime(asset.duration)}
        </span>
      )}
    </div>
  );
}

function AssetRow({
  asset,
  url,
  kind,
  onRemove,
  onReorder,
  onAdd,
  onPrimary,
  primaryLabel,
  primaryTitle,
}: {
  asset: Asset;
  url?: string;
  kind: 'video' | 'slide';
  onRemove: () => void;
  onReorder: (fromId: string, toId: string) => void;
  onAdd: () => void;
  onPrimary: () => void;
  primaryLabel: string;
  primaryTitle: string;
}) {
  const [over, setOver] = useState(false);
  const [dragging, setDragging] = useState(false);

  const onDragStart = (e: DragEvent) => {
    e.dataTransfer.setData('application/x-slidecast-asset', JSON.stringify({ kind, id: asset.id }));
    e.dataTransfer.effectAllowed = 'move';
    setDragging(true);
  };
  const onDragOver = (e: DragEvent) => {
    if (Array.from(e.dataTransfer.types).includes('application/x-slidecast-asset')) {
      e.preventDefault();
      setOver(true);
    }
  };
  const onDrop = (e: DragEvent) => {
    const raw = e.dataTransfer.getData('application/x-slidecast-asset');
    if (!raw) return;
    e.preventDefault();
    setOver(false);
    try {
      const d = JSON.parse(raw) as { kind: string; id: string };
      if (d.kind === kind) onReorder(d.id, asset.id);
    } catch {
      /* ignore */
    }
  };

  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragEnd={() => setDragging(false)}
      onDragOver={onDragOver}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={`group flex items-center gap-2 rounded-lg border p-1.5 transition-colors ${
        dragging ? 'opacity-40' : ''
      } ${over ? 'border-indigo-400 bg-indigo-500/10' : 'border-zinc-800 bg-zinc-900/70 hover:border-zinc-700'}`}
    >
      <span className="cursor-grab text-zinc-600 group-hover:text-zinc-400" title="Drag to reorder">
        <IconGrip />
      </span>
      <Thumb asset={asset} url={url} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium text-zinc-100" title={asset.name}>
          {asset.name}
        </div>
        <div className="truncate text-[11px] text-zinc-500">
          {asset.kind === 'video'
            ? `${fmtTime(asset.duration, true)} · ${asset.width}×${asset.height} · ${fmtBytes(asset.size)}`
            : `${asset.width}×${asset.height} · ${fmtBytes(asset.size)}`}
        </div>
        <div className="mt-1 flex items-center gap-1">
          <button
            onClick={onPrimary}
            title={primaryTitle}
            className="rounded bg-zinc-800 px-1.5 py-0.5 text-[11px] font-medium text-zinc-200 hover:bg-indigo-500 hover:text-white"
          >
            {primaryLabel}
          </button>
          <button
            onClick={onAdd}
            title="Create a new scene using this asset"
            className="rounded bg-zinc-800 px-1.5 py-0.5 text-[11px] font-medium text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100"
          >
            + Scene
          </button>
        </div>
      </div>
      <button
        onClick={onRemove}
        title="Remove asset (also removes it from scenes)"
        className="self-start rounded p-1 text-zinc-600 opacity-0 hover:bg-red-500/15 hover:text-red-400 group-hover:opacity-100"
      >
        <IconTrash width={14} height={14} />
      </button>
    </div>
  );
}

export function AssetLibrary({
  assets,
  urls,
  uploading,
  hasScene,
  onUpload,
  onRemove,
  onReorder,
  onAddSlideToScene,
  onAssignVideo,
  onNewSceneWith,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  const videos = assets.filter((a): a is VideoAsset => a.kind === 'video');
  const slides = assets.filter((a): a is SlideAsset => a.kind === 'slide');

  const handleFiles = (list: FileList | null) => {
    if (!list?.length) return;
    onUpload(Array.from(list));
  };

  return (
    <aside className="flex h-full w-[300px] shrink-0 flex-col border-r border-zinc-800 bg-zinc-950">
      <div className="border-b border-zinc-800 px-4 py-3">
        <h2 className="text-sm font-semibold tracking-wide text-zinc-200">Asset Library</h2>
        <p className="mt-0.5 text-[11px] text-zinc-500">Everything stays in your browser.</p>
      </div>

      <div
        onDragOver={(e) => {
          if (Array.from(e.dataTransfer.types).includes('Files')) {
            e.preventDefault();
            setDragOver(true);
          }
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          if (Array.from(e.dataTransfer.types).includes('Files')) {
            e.preventDefault();
            setDragOver(false);
            handleFiles(e.dataTransfer.files);
          }
        }}
        className="p-3"
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="video/*,image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <button
          onClick={() => inputRef.current?.click()}
          className={`flex w-full flex-col items-center gap-1 rounded-xl border border-dashed px-3 py-4 text-center transition-colors ${
            dragOver ? 'border-indigo-400 bg-indigo-500/10 text-indigo-200' : 'border-zinc-700 text-zinc-400 hover:border-zinc-500 hover:bg-zinc-900'
          }`}
        >
          <IconUpload width={20} height={20} />
          <span className="text-[13px] font-medium">Drop files or click to upload</span>
          <span className="text-[11px] text-zinc-500">Videos (MP4, WebM, MOV) · Slides (PNG, JPG, WebP)</span>
        </button>
        {uploading.length > 0 && (
          <div className="mt-2 space-y-1">
            {uploading.map((name) => (
              <div key={name} className="flex items-center gap-2 rounded bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300">
                <span className="sc-spin inline-block h-3 w-3 rounded-full border-2 border-zinc-600 border-t-indigo-400" />
                <span className="truncate">Reading {name}…</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="scroll-slim flex-1 overflow-y-auto px-3 pb-4">
        <div className="mb-1.5 flex items-center justify-between px-1">
          <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            <IconFilm width={13} height={13} /> Presenter videos <span className="text-zinc-600">({videos.length})</span>
          </h3>
        </div>
        <div className="space-y-1.5">
          {videos.length === 0 && <p className="px-1 pb-2 text-[12px] text-zinc-600">No videos yet.</p>}
          {videos.map((v) => (
            <AssetRow
              key={v.id}
              asset={v}
              url={urls.get(v.id)}
              kind="video"
              onRemove={() => onRemove(v.id)}
              onReorder={(from, to) => onReorder('video', from, to)}
              onPrimary={() => onAssignVideo(v.id)}
              primaryLabel={hasScene ? 'Use in scene' : 'Assign'}
              primaryTitle={hasScene ? 'Assign as the selected scene’s presenter video' : 'Select or create a scene first'}
              onAdd={() => onNewSceneWith(v)}
            />
          ))}
        </div>

        <div className="mt-4 mb-1.5 flex items-center justify-between px-1">
          <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            <IconImage width={13} height={13} /> Slides <span className="text-zinc-600">({slides.length})</span>
          </h3>
        </div>
        <div className="space-y-1.5">
          {slides.length === 0 && <p className="px-1 pb-2 text-[12px] text-zinc-600">No slides yet.</p>}
          {slides.map((s) => (
            <AssetRow
              key={s.id}
              asset={s}
              url={urls.get(s.id)}
              kind="slide"
              onRemove={() => onRemove(s.id)}
              onReorder={(from, to) => onReorder('slide', from, to)}
              onPrimary={() => onAddSlideToScene(s.id)}
              primaryLabel="+ Add to scene"
              primaryTitle={hasScene ? 'Append this slide to the selected scene' : 'Select or create a scene first'}
              onAdd={() => onNewSceneWith(s)}
            />
          ))}
        </div>
      </div>
      <div className="border-t border-zinc-800 px-4 py-2 text-[11px] text-zinc-600">
        <span className="inline-flex items-center gap-1"><IconX width={11} height={11} /> Drag rows to reorder</span>
        <span className="mx-1.5">·</span>
        <span className="inline-flex items-center gap-1"><IconPlus width={11} height={11} /> Use in scene adds to the selected scene</span>
      </div>
    </aside>
  );
}
