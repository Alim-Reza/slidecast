import { useEffect, useRef, useState } from 'react';
import type { Project, Resolution } from '../types';
import { RESOLUTIONS, FPS } from '../types';
import type { ExportProgress } from '../engine/types';
import { FfmpegExportEngine } from '../engine/ffmpegEngine';
import { fmtBytes, fmtTime } from '../lib/time';
import type { SceneSpan } from '../lib/timeline';
import { IconCheck, IconDownload, IconExport, IconWarn, IconX } from './icons';

type Props = {
  project: Project;
  blobs: Map<string, Blob>;
  blobsVersion: number;
  total: number;
  spans: SceneSpan[];
  errors: string[];
  onBeforeExport: () => void;
};

type ExportState =
  | { status: 'idle' }
  | { status: 'running'; progress: ExportProgress }
  | { status: 'done'; blob: Blob; url: string; filename: string; size: number }
  | { status: 'error'; message: string };

const engine = new FfmpegExportEngine();

export function ExportPanel({ project, blobs, blobsVersion, total, spans, errors, onBeforeExport }: Props) {
  const [resolution, setResolution] = useState<Resolution>('720p');
  const [state, setState] = useState<ExportState>({ status: 'idle' });
  const abortRef = useRef<AbortController | null>(null);
  const resultUrlRef = useRef<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    };
  }, []);

  // Any change to the project makes a previous result stale.
  useEffect(() => {
    if (state.status === 'done') {
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = null;
      setState({ status: 'idle' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blobsVersion, spans, total]);

  const start = async () => {
    if (errors.length) {
      setShowErrors(true);
      return;
    }
    onBeforeExport();
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = null;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setState({ status: 'running', progress: { progress: 0, stage: 'Starting…' } });
    try {
      const blob = await engine.export(
        {
          project,
          blobs,
          resolution,
          fps: FPS,
        },
        { onProgress: (p) => setState({ status: 'running', progress: p }), signal: controller.signal },
      );
      const url = URL.createObjectURL(blob);
      resultUrlRef.current = url;
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
      setState({ status: 'done', blob, url, filename: `slidecast-${resolution}-${stamp}.mp4`, size: blob.size });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') setState({ status: 'idle' });
      else setState({ status: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };

  const cancel = () => {
    abortRef.current?.abort();
  };

  const running = state.status === 'running';

  return (
    <section className="flex flex-col gap-3 border-t border-zinc-800 bg-zinc-950 p-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-200">
          <IconExport width={15} height={15} /> Export
        </h2>
        <span className="text-[11px] text-zinc-500">MP4 · H.264 + AAC</span>
      </div>

      <div className="grid grid-cols-2 gap-1 rounded-lg bg-zinc-900 p-1 ring-1 ring-zinc-800">
        {(Object.keys(RESOLUTIONS) as Resolution[]).map((r) => (
          <button
            key={r}
            disabled={running}
            onClick={() => setResolution(r)}
            className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
              resolution === r ? 'bg-indigo-500 text-white' : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
            } disabled:opacity-50`}
          >
            {RESOLUTIONS[r].label}
          </button>
        ))}
      </div>

      <div className="flex items-center justify-between text-[11px] text-zinc-500">
        <span>Duration</span>
        <span className="font-mono text-zinc-300">{fmtTime(total, true)} · {FPS} fps</span>
      </div>

      {errors.length > 0 && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-200">
          <button onClick={() => setShowErrors((v) => !v)} className="flex w-full items-start gap-1.5 text-left">
            <IconWarn width={14} height={14} className="mt-0.5 shrink-0" />
            <span className="flex-1 font-medium">
              {errors.length} issue{errors.length === 1 ? '' : 's'} must be fixed before export
            </span>
            <span className="text-amber-300/80">{showErrors ? 'Hide' : 'Show'}</span>
          </button>
          {showErrors && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-amber-100/90">
              {errors.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {state.status === 'idle' && (
        <button
          onClick={start}
          disabled={errors.length > 0 || total <= 0}
          className="flex items-center justify-center gap-2 rounded-lg bg-indigo-500 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-400 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500"
        >
          <IconExport width={15} height={15} /> Export MP4
        </button>
      )}

      {running && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="truncate text-zinc-200">{state.progress.stage}</span>
            <span className="ml-2 font-mono text-zinc-400">{Math.round(state.progress.progress * 100)}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full bg-indigo-500 transition-[width] duration-200"
              style={{ width: `${Math.max(2, state.progress.progress * 100)}%` }}
            />
          </div>
          {state.progress.detail && <div className="truncate text-[11px] text-zinc-500">{state.progress.detail}</div>}
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-zinc-600">Runs locally in a Web Worker — keep this tab open.</span>
            <button onClick={cancel} className="inline-flex items-center gap-1 rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 hover:border-red-500/60 hover:text-red-300">
              <IconX width={12} height={12} /> Cancel
            </button>
          </div>
        </div>
      )}

      {state.status === 'done' && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 rounded-md bg-emerald-500/10 px-2 py-1.5 text-xs text-emerald-300">
            <IconCheck width={14} height={14} /> Export complete · {fmtBytes(state.size)}
          </div>
          <video src={state.url} controls className="aspect-video w-full rounded-lg bg-black ring-1 ring-zinc-800" />
          <div className="flex gap-2">
            <a
              href={state.url}
              download={state.filename}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-500 px-3 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              <IconDownload width={15} height={15} /> Download MP4
            </a>
            <button
              onClick={() => setState({ status: 'idle' })}
              className="rounded-lg border border-zinc-700 px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
            >
              New export
            </button>
          </div>
          <div className="truncate text-[10px] text-zinc-600">{state.filename}</div>
        </div>
      )}

      {state.status === 'error' && (
        <div className="space-y-2">
          <div className="rounded-md border border-red-500/30 bg-red-500/10 p-2 text-xs text-red-200">
            <div className="font-semibold">Export failed</div>
            <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words text-[11px] text-red-200/90">{state.message}</pre>
          </div>
          <div className="text-[11px] text-zinc-500">
            Try 720p, a shorter composition, or a browser with more available memory (Chrome/Edge recommended).
          </div>
          <button
            onClick={() => setState({ status: 'idle' })}
            className="w-full rounded-lg bg-indigo-500 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-400"
          >
            Try again
          </button>
        </div>
      )}
    </section>
  );
}
