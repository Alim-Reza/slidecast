// IndexedDB persistence for asset blobs + project metadata.
import type { Project } from '../types';

const DB_NAME = 'slidecast';
const DB_VERSION = 1;
const ASSETS = 'assets';
const META = 'meta';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(ASSETS)) db.createObjectStore(ASSETS);
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveAssetBlob(id: string, blob: Blob): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(ASSETS, 'readwrite');
  tx.objectStore(ASSETS).put(blob, id);
  await txDone(tx);
}

export async function loadAssetBlob(id: string): Promise<Blob | undefined> {
  const db = await openDB();
  const tx = db.transaction(ASSETS, 'readonly');
  return reqToPromise(tx.objectStore(ASSETS).get(id));
}

export async function deleteAssetBlob(id: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(ASSETS, 'readwrite');
  tx.objectStore(ASSETS).delete(id);
  await txDone(tx);
}

export async function clearAssets(): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(ASSETS, 'readwrite');
  tx.objectStore(ASSETS).clear();
  await txDone(tx);
}

export async function saveProject(project: Project): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(META, 'readwrite');
  tx.objectStore(META).put(project, 'project');
  await txDone(tx);
}

export async function loadProject(): Promise<Project | undefined> {
  const db = await openDB();
  const tx = db.transaction(META, 'readonly');
  return reqToPromise(tx.objectStore(META).get('project'));
}

export async function estimateUsage(): Promise<{ usage: number; quota: number } | null> {
  if (!navigator.storage?.estimate) return null;
  try {
    const e = await navigator.storage.estimate();
    return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
  } catch {
    return null;
  }
}
