import { useCallback, useEffect, useRef, useState } from 'react';
import type { Asset, Project, Scene, SceneSlide, SlideAsset, VideoAsset } from '../types';
import { DEFAULT_SLIDE_DURATION, DEFAULT_TRANSITIONS } from '../types';
import { uid } from '../lib/ids';
import { clampTrim, trimmedLength } from '../lib/timeline';
import { probeFile } from '../lib/probe';
import * as storage from '../lib/storage';

const EMPTY: Project = { assets: [], scenes: [], transitions: { ...DEFAULT_TRANSITIONS } };

export type Notice = { id: string; kind: 'error' | 'info'; text: string };

function newScene(name: string, video: VideoAsset | null, slides: SceneSlide[]): Scene {
  return { id: uid('sc'), name, videoId: video?.id ?? null, trimStart: 0, trimEnd: null, slides };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export function useProject() {
  const [project, setProject] = useState<Project>(EMPTY);
  const [blobsVersion, setBlobsVersion] = useState(0);
  const blobsRef = useRef<Map<string, Blob>>(new Map());
  const [ready, setReady] = useState(false);
  const [uploading, setUploading] = useState<string[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(null);
  const [selectedSlideId, setSelectedSlideId] = useState<string | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const persistTimer = useRef<number | undefined>(undefined);

  const notify = useCallback((text: string, kind: Notice['kind'] = 'error') => {
    const id = uid('n');
    setNotices((n) => [...n.slice(-3), { id, kind, text }]);
    window.setTimeout(() => setNotices((n) => n.filter((x) => x.id !== id)), 6000);
  }, []);

  const dismissNotice = useCallback((id: string) => {
    setNotices((n) => n.filter((x) => x.id !== id));
  }, []);

  // Restore persisted project + blobs on first mount.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const saved = await storage.loadProject();
        if (!alive || !saved) return;
        const map = new Map<string, Blob>();
        const assets: Asset[] = [];
        for (const a of saved.assets) {
          const blob = await storage.loadAssetBlob(a.id);
          if (blob) {
            map.set(a.id, blob);
            assets.push(a);
          }
        }
        const ids = new Set(assets.map((a) => a.id));
        const scenes = saved.scenes
          .map((sc) => ({
            ...sc,
            videoId: sc.videoId && ids.has(sc.videoId) ? sc.videoId : null,
            slides: sc.slides.filter((s) => ids.has(s.assetId)),
          }))
          .filter((sc) => sc.slides.length > 0 || sc.videoId);
        blobsRef.current = map;
        setProject({ assets, scenes, transitions: { ...DEFAULT_TRANSITIONS, ...(saved.transitions ?? {}) } });
        setBlobsVersion((v) => v + 1);
        setSelectedSceneId(scenes[0]?.id ?? null);
      } catch (e) {
        console.warn('Could not restore saved project', e);
      } finally {
        if (alive) setReady(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Persist project metadata (debounced).
  useEffect(() => {
    if (!ready) return;
    window.clearTimeout(persistTimer.current);
    persistTimer.current = window.setTimeout(() => {
      storage.saveProject(project).catch((e) => {
        console.warn('Project save failed', e);
        setStorageWarning('Could not save project to IndexedDB.');
      });
    }, 250);
    return () => window.clearTimeout(persistTimer.current);
  }, [project, ready]);

  const addFiles = useCallback(
    async (files: File[]) => {
      for (const file of files) {
        setUploading((u) => [...u, file.name]);
        try {
          const asset = await probeFile(file);
          if (!asset) {
            notify(`Unsupported file type: ${file.name}`);
            continue;
          }
          blobsRef.current.set(asset.id, file);
          try {
            await storage.saveAssetBlob(asset.id, file);
          } catch (e) {
            console.warn('IndexedDB save failed', e);
            setStorageWarning('Browser storage is full — assets will work now but may not persist after reload.');
          }
          setProject((p) => ({ ...p, assets: [...p.assets, asset] }));
          setBlobsVersion((v) => v + 1);
        } catch (e) {
          notify(e instanceof Error ? e.message : `Could not read ${file.name}`);
        } finally {
          setUploading((u) => u.filter((n) => n !== file.name));
        }
      }
    },
    [notify],
  );

  const removeAsset = useCallback((id: string) => {
    blobsRef.current.delete(id);
    storage.deleteAssetBlob(id).catch(() => {});
    setProject((p) => ({
      ...p,
      assets: p.assets.filter((a) => a.id !== id),
      scenes: p.scenes
        .map((sc) => ({
          ...sc,
          videoId: sc.videoId === id ? null : sc.videoId,
          slides: sc.slides.filter((s) => s.assetId !== id),
        }))
        .filter((sc) => sc.slides.length > 0 || sc.videoId),
    }));
    setBlobsVersion((v) => v + 1);
  }, []);

  const reorderAssets = useCallback((kind: 'video' | 'slide', fromId: string, toId: string) => {
    if (fromId === toId) return;
    setProject((p) => {
      const list = [...p.assets];
      const from = list.findIndex((a) => a.id === fromId && a.kind === kind);
      const to = list.findIndex((a) => a.id === toId && a.kind === kind);
      if (from < 0 || to < 0) return p;
      const [moved] = list.splice(from, 1);
      list.splice(to, 0, moved);
      return { ...p, assets: list };
    });
  }, []);

  const updateScene = useCallback((sceneId: string, patch: Partial<Scene> | ((sc: Scene) => Scene)) => {
    setProject((p) => ({
      ...p,
      scenes: p.scenes.map((sc) => {
        if (sc.id !== sceneId) return sc;
        return typeof patch === 'function' ? patch(sc) : { ...sc, ...patch };
      }),
    }));
  }, []);

  const addScene = useCallback(() => {
    const sceneId = uid('sc');
    setProject((p) => {
      const videos = p.assets.filter((a): a is VideoAsset => a.kind === 'video');
      const slides = p.assets.filter((a): a is SlideAsset => a.kind === 'slide');
      const usedVideos = new Set(p.scenes.map((s) => s.videoId));
      const usedSlides = new Set(p.scenes.flatMap((s) => s.slides.map((x) => x.assetId)));
      const video = videos.find((v) => !usedVideos.has(v.id)) ?? videos[0] ?? null;
      const slide = slides.find((s) => !usedSlides.has(s.id)) ?? slides[0] ?? null;
      const scene = newScene(`Scene ${p.scenes.length + 1}`, video, []);
      scene.id = sceneId;
      if (slide) {
        const dur = video ? Math.max(1, round2(trimmedLength(video, 0, null))) : DEFAULT_SLIDE_DURATION;
        scene.slides.push({ id: uid('sl'), assetId: slide.id, duration: dur });
      }
      return { ...p, scenes: [...p.scenes, scene] };
    });
    setSelectedSceneId(sceneId);
    setSelectedSlideId(null);
  }, []);

  /** Creates a new scene pre-populated with the given asset. */
  const addSceneWith = useCallback((asset: Asset) => {
    const sceneId = uid('sc');
    setProject((p) => {
      const scene = newScene(`Scene ${p.scenes.length + 1}`, asset.kind === 'video' ? asset : null, []);
      scene.id = sceneId;
      if (asset.kind === 'slide') scene.slides.push({ id: uid('sl'), assetId: asset.id, duration: DEFAULT_SLIDE_DURATION });
      return { ...p, scenes: [...p.scenes, scene] };
    });
    setSelectedSceneId(sceneId);
    setSelectedSlideId(null);
  }, []);

  const duplicateScene = useCallback((sceneId: string) => {
    const copyId = uid('sc');
    setProject((p) => {
      const idx = p.scenes.findIndex((s) => s.id === sceneId);
      if (idx < 0) return p;
      const src = p.scenes[idx];
      const copy: Scene = { ...src, id: copyId, name: `${src.name} copy`, slides: src.slides.map((s) => ({ ...s, id: uid('sl') })) };
      const scenes = [...p.scenes];
      scenes.splice(idx + 1, 0, copy);
      return { ...p, scenes };
    });
    setSelectedSceneId(copyId);
  }, []);

  const removeScene = useCallback(
    (sceneId: string) => {
      setProject((p) => ({ ...p, scenes: p.scenes.filter((s) => s.id !== sceneId) }));
      setSelectedSceneId((cur) => {
        if (cur !== sceneId) return cur;
        return null; // App will fall back to a neighbouring scene
      });
      setSelectedSlideId(null);
    },
    [],
  );

  const moveScene = useCallback((sceneId: string, dir: -1 | 1) => {
    setProject((p) => {
      const i = p.scenes.findIndex((s) => s.id === sceneId);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= p.scenes.length) return p;
      const scenes = [...p.scenes];
      [scenes[i], scenes[j]] = [scenes[j], scenes[i]];
      return { ...p, scenes };
    });
  }, []);

  const reorderScenes = useCallback((fromId: string, toId: string) => {
    if (fromId === toId) return;
    setProject((p) => {
      const from = p.scenes.findIndex((s) => s.id === fromId);
      const to = p.scenes.findIndex((s) => s.id === toId);
      if (from < 0 || to < 0) return p;
      const scenes = [...p.scenes];
      const [moved] = scenes.splice(from, 1);
      scenes.splice(to, 0, moved);
      return { ...p, scenes };
    });
  }, []);

  const addSlideToScene = useCallback((sceneId: string, assetId: string) => {
    setProject((p) => ({
      ...p,
      scenes: p.scenes.map((sc) => {
        if (sc.id !== sceneId) return sc;
        const video = sc.videoId ? (p.assets.find((a) => a.id === sc.videoId) as VideoAsset | undefined) : undefined;
        // First slide of a scene with a presenter video defaults to the video length.
        const duration =
          sc.slides.length === 0 && video
            ? Math.max(1, round2(trimmedLength(video, sc.trimStart, sc.trimEnd)))
            : DEFAULT_SLIDE_DURATION;
        return { ...sc, slides: [...sc.slides, { id: uid('sl'), assetId, duration }] };
      }),
    }));
  }, []);

  const removeSlide = useCallback((sceneId: string, slideId: string) => {
    updateScene(sceneId, (sc) => ({ ...sc, slides: sc.slides.filter((s) => s.id !== slideId) }));
    setSelectedSlideId((cur) => (cur === slideId ? null : cur));
  }, [updateScene]);

  const updateSlide = useCallback((sceneId: string, slideId: string, patch: Partial<SceneSlide>) => {
    updateScene(sceneId, (sc) => ({
      ...sc,
      slides: sc.slides.map((s) => (s.id === slideId ? { ...s, ...patch } : s)),
    }));
  }, [updateScene]);

  const moveSlide = useCallback((sceneId: string, slideId: string, dir: -1 | 1) => {
    updateScene(sceneId, (sc) => {
      const i = sc.slides.findIndex((s) => s.id === slideId);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= sc.slides.length) return sc;
      const slides = [...sc.slides];
      [slides[i], slides[j]] = [slides[j], slides[i]];
      return { ...sc, slides };
    });
  }, [updateScene]);

  const reorderSlides = useCallback((sceneId: string, fromId: string, toId: string) => {
    if (fromId === toId) return;
    updateScene(sceneId, (sc) => {
      const from = sc.slides.findIndex((s) => s.id === fromId);
      const to = sc.slides.findIndex((s) => s.id === toId);
      if (from < 0 || to < 0) return sc;
      const slides = [...sc.slides];
      const [moved] = slides.splice(from, 1);
      slides.splice(to, 0, moved);
      return { ...sc, slides };
    });
  }, [updateScene]);

  const assignVideo = useCallback((sceneId: string, videoId: string | null) => {
    updateScene(sceneId, { videoId, trimStart: 0, trimEnd: null });
  }, [updateScene]);

  const setTrim = useCallback((sceneId: string, trimStart: number, trimEnd: number | null) => {
    setProject((p) => ({
      ...p,
      scenes: p.scenes.map((sc) => {
        if (sc.id !== sceneId) return sc;
        const video = sc.videoId ? (p.assets.find((a) => a.id === sc.videoId) as VideoAsset | undefined) : undefined;
        if (!video) return sc;
        const c = clampTrim({ trimStart, trimEnd }, video.duration);
        const end = trimEnd === null || c.end >= video.duration - 0.001 ? null : c.end;
        return { ...sc, trimStart: round2(c.start), trimEnd: end === null ? null : round2(end) };
      }),
    }));
  }, []);

  const fitSlidesToVideo = useCallback((sceneId: string) => {
    setProject((p) => ({
      ...p,
      scenes: p.scenes.map((sc) => {
        if (sc.id !== sceneId) return sc;
        const video = sc.videoId ? (p.assets.find((a) => a.id === sc.videoId) as VideoAsset | undefined) : undefined;
        if (!video || sc.slides.length === 0) return sc;
        const target = trimmedLength(video, sc.trimStart, sc.trimEnd);
        const sum = sc.slides.reduce((s, x) => s + Math.max(0, x.duration), 0);
        if (sum <= 0) return sc;
        // Scale proportionally, then put the rounding remainder on the last slide.
        const scaled = sc.slides.map((s) => Math.max(0.1, round2((s.duration / sum) * target)));
        const diff = round2(target - scaled.reduce((a, b) => a + b, 0));
        scaled[scaled.length - 1] = Math.max(0.1, round2(scaled[scaled.length - 1] + diff));
        return { ...sc, slides: sc.slides.map((s, i) => ({ ...s, duration: scaled[i] })) };
      }),
    }));
  }, []);

  const setTransitions = useCallback((patch: Partial<Project['transitions']>) => {
    setProject((p) => ({ ...p, transitions: { ...(p.transitions ?? DEFAULT_TRANSITIONS), ...patch } }));
  }, []);

  const resetProject = useCallback(async () => {
    for (const a of project.assets) blobsRef.current.delete(a.id);
    blobsRef.current = new Map();
    setProject(EMPTY);
    setSelectedSceneId(null);
    setSelectedSlideId(null);
    setBlobsVersion((v) => v + 1);
    await storage.clearAssets().catch(() => {});
    await storage.saveProject(EMPTY).catch(() => {});
  }, [project.assets]);

  // Keep selection valid as scenes change.
  useEffect(() => {
    if (project.scenes.length === 0) {
      if (selectedSceneId !== null) setSelectedSceneId(null);
      return;
    }
    if (!selectedSceneId || !project.scenes.some((s) => s.id === selectedSceneId)) {
      setSelectedSceneId(project.scenes[0].id);
    }
  }, [project.scenes, selectedSceneId]);

  return {
    project,
    blobs: blobsRef.current,
    blobsVersion,
    ready,
    uploading,
    notices,
    notify,
    dismissNotice,
    storageWarning,
    selectedSceneId,
    setSelectedSceneId,
    selectedSlideId,
    setSelectedSlideId,
    addFiles,
    removeAsset,
    reorderAssets,
    updateScene,
    addScene,
    addSceneWith,
    duplicateScene,
    removeScene,
    moveScene,
    reorderScenes,
    addSlideToScene,
    removeSlide,
    updateSlide,
    moveSlide,
    reorderSlides,
    assignVideo,
    setTrim,
    fitSlidesToVideo,
    setTransitions,
    resetProject,
  };
}

export type ProjectApi = ReturnType<typeof useProject>;
