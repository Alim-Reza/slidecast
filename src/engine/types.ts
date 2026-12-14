// Contract between the app and an export engine. Swap implementations without
// touching the UI as long as they honour this interface.
import type { Project, Resolution } from '../types';

export type ExportRequest = {
  project: Project;
  /** Blob for every asset id referenced by the project. */
  blobs: Map<string, Blob>;
  resolution: Resolution;
  fps: number;
  /** x264 CRF value; lower is better quality. */
  crf?: number;
};

export type ExportProgress = {
  /** 0..1 overall */
  progress: number;
  stage: string;
  detail?: string;
};

export interface ExportEngine {
  readonly id: string;
  readonly label: string;
  /** Resolves with the finished MP4. */
  export(req: ExportRequest, opts: { onProgress: (p: ExportProgress) => void; signal: AbortSignal }): Promise<Blob>;
}
