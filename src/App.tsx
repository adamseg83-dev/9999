import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, FolderOpen, GripVertical, Pause, Play } from 'lucide-react';
import {
  BodyProportions,
  BonePoseOffset,
  BuiltinMotionPreset,
  CachedAssetEntry,
  CameraPreset,
  CameraViewMode,
  DockTab,
  ImportedAudioTrack,
  JellyPhysicsConfig,
  LoadedMMDModel,
  ModelPartInfo,
  ParsedVMD,
  SavedModelState,
  SceneCharacterSummary,
  ShaderId,
  ShaderParams,
  StageBackdrop,
  TapJiggleZone,
  VideoExportQuality,
} from './types';
import { MMDStageEngine } from './mmd/MMDStageEngine';
import {
  DEFAULT_BODY_PROPORTIONS,
  DEFAULT_PER_SHADER_PARAMS,
  getDefaultShaderParams,
  hasCustomShaderDefault,
  isShaderCustomized,
  loadShaderSettingsMap,
  restoreFactoryShaderDefault,
  saveUserShaderPresets,
  setShaderAsDefault,
} from './mmd/ShaderLibrary';
import { DEFAULT_JELLY_CONFIG, saveUserJellyConfig } from './mmd/JellyJiggleEngine';
import { StudioDock } from './components/StudioDock';
import { decodeTexturesFromCache, processImportedFiles } from './mmd/AssetImporter';
import {
  deleteCachedAsset,
  deleteSavedModelChanges,
  findMatchingAudioAsset,
  getCachedAsset,
  getSavedModelChanges,
  linkMotionToAudio,
  listCachedAssets,
  listSavedModelChanges,
  saveModelChanges,
} from './mmd/AssetCache';
import { createBuiltinDanceVMD, parseVMD } from './mmd/VMDParser';
import { audioSyncManager } from './mmd/AudioSyncManager';
import { downloadFreeWebToAPKBundle, downloadFullSourceZip } from './mmd/ZipExporter';
import { isShirtPartName, isSkirtPartName } from './mmd/AutoTranslator';

const FLOATING_PAUSE_POS_KEY = 'mmd_studio_floating_pause_pos_v1';

interface FloatingPauseProps {
  isPlaying: boolean;
  onTogglePlay: () => void;
}

function getInitialFloatingPausePos(): { x: number; y: number } {
  const defaultX = typeof window !== 'undefined' ? Math.max(12, window.innerWidth - 132) : 240;
  const defaultY = 64;
  try {
    const raw = localStorage.getItem(FLOATING_PAUSE_POS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
        return { x: parsed.x, y: parsed.y };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { x: defaultX, y: defaultY };
}

const FloatingFreeViewPause = React.memo(function FloatingFreeViewPause({
  isPlaying,
  onTogglePlay,
}: FloatingPauseProps) {
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const initialPos = useMemo(() => getInitialFloatingPausePos(), []);
  const posRef = useRef<{ x: number; y: number }>(initialPos);

  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: -1,
    startClientX: 0,
    startClientY: 0,
    startX: 0,
    startY: 0,
    moved: false,
  });

  const clampAndApply = useCallback((rawX: number, rawY: number) => {
    const el = btnRef.current;
    const w = el?.offsetWidth || 112;
    const h = el?.offsetHeight || 40;
    const maxX = Math.max(8, window.innerWidth - w - 8);
    const maxY = Math.max(56, window.innerHeight - h - 8);
    const nx = Math.min(maxX, Math.max(8, rawX));
    const ny = Math.min(maxY, Math.max(56, rawY));
    posRef.current = { x: nx, y: ny };
    if (el) {
      el.style.transform = `translate3d(${nx}px, ${ny}px, 0)`;
    }
    return { x: nx, y: ny };
  }, []);

  useEffect(() => {
    clampAndApply(posRef.current.x, posRef.current.y);
    const onResize = () => {
      clampAndApply(posRef.current.x, posRef.current.y);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [clampAndApply]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: posRef.current.x,
      startY: posRef.current.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const ds = dragStateRef.current;
    if (!ds.active || e.pointerId !== ds.pointerId) return;
    e.stopPropagation();
    const dx = e.clientX - ds.startClientX;
    const dy = e.clientY - ds.startClientY;
    if (!ds.moved && dx * dx + dy * dy >= 36) {
      ds.moved = true;
    }
    if (ds.moved) {
      clampAndApply(ds.startX + dx, ds.startY + dy);
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    const ds = dragStateRef.current;
    if (!ds.active || e.pointerId !== ds.pointerId) return;
    e.stopPropagation();
    ds.active = false;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    if (ds.moved) {
      try {
        localStorage.setItem(FLOATING_PAUSE_POS_KEY, JSON.stringify(posRef.current));
      } catch {
        // ignore
      }
    } else if (e.type === 'pointerup') {
      onTogglePlay();
    }
  };

  return (
    <button
      ref={btnRef}
      type="button"
      aria-label={isPlaying ? 'Pause animation (drag to move)' : 'Play animation (drag to move)'}
      title="Tap to Play/Pause · Drag to move"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onTouchStart={(e) => e.stopPropagation()}
      style={{
        transform: `translate3d(${posRef.current.x}px, ${posRef.current.y}px, 0)`,
        touchAction: 'none',
      }}
      className="fixed top-0 left-0 z-30 min-h-[40px] px-3 py-1.5 rounded-xl bg-[#05070c]/65 hover:bg-[#05070c]/80 backdrop-blur-md border border-cyan-400/45 shadow-lg flex items-center gap-1.5 text-xs font-semibold neon-ui select-none cursor-grab active:cursor-grabbing"
    >
      <GripVertical className="w-3.5 h-3.5 opacity-55 shrink-0" />
      {isPlaying ? (
        <>
          <Pause className="w-4 h-4 neon-pink shrink-0" />
          <span className="neon-pink whitespace-nowrap">Pause</span>
        </>
      ) : (
        <>
          <Play className="w-4 h-4 neon-cyan shrink-0" />
          <span className="neon-cyan whitespace-nowrap">Play</span>
        </>
      )}
    </button>
  );
});

const FLOATING_REC_POS_KEY = 'mmd_studio_floating_rec_pos_v1';

function getInitialFloatingRecPos(): { x: number; y: number } {
  const defaultX = typeof window !== 'undefined' ? Math.max(12, window.innerWidth - 116) : 240;
  const defaultY = 16;
  try {
    const raw = localStorage.getItem(FLOATING_REC_POS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
        return { x: parsed.x, y: parsed.y };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { x: defaultX, y: defaultY };
}

const FloatingRecordingIndicator = React.memo(function FloatingRecordingIndicator({
  timerRef,
  onStopRecording,
}: {
  timerRef: React.RefObject<HTMLSpanElement | null>;
  onStopRecording: () => void;
}) {
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const initialPos = useMemo(() => getInitialFloatingRecPos(), []);
  const posRef = useRef<{ x: number; y: number }>(initialPos);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: -1,
    startClientX: 0,
    startClientY: 0,
    startX: 0,
    startY: 0,
    moved: false,
  });

  const clampAndApply = useCallback((rawX: number, rawY: number) => {
    const el = btnRef.current;
    const w = el?.offsetWidth || 96;
    const h = el?.offsetHeight || 36;
    const maxX = Math.max(8, window.innerWidth - w - 8);
    const maxY = Math.max(12, window.innerHeight - h - 12);
    const nx = Math.min(maxX, Math.max(8, rawX));
    const ny = Math.min(maxY, Math.max(12, rawY));
    posRef.current = { x: nx, y: ny };
    if (el) {
      el.style.transform = `translate3d(${nx}px, ${ny}px, 0)`;
    }
    return { x: nx, y: ny };
  }, []);

  useEffect(() => {
    clampAndApply(posRef.current.x, posRef.current.y);
    const onResize = () => {
      clampAndApply(posRef.current.x, posRef.current.y);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [clampAndApply]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: posRef.current.x,
      startY: posRef.current.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const ds = dragStateRef.current;
    if (!ds.active || e.pointerId !== ds.pointerId) return;
    e.stopPropagation();
    const dx = e.clientX - ds.startClientX;
    const dy = e.clientY - ds.startClientY;
    if (!ds.moved && dx * dx + dy * dy >= 36) {
      ds.moved = true;
    }
    if (ds.moved) {
      clampAndApply(ds.startX + dx, ds.startY + dy);
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    const ds = dragStateRef.current;
    if (!ds.active || e.pointerId !== ds.pointerId) return;
    e.stopPropagation();
    ds.active = false;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    if (ds.moved) {
      try {
        localStorage.setItem(FLOATING_REC_POS_KEY, JSON.stringify(posRef.current));
      } catch {
        // ignore
      }
    } else if (e.type === 'pointerup') {
      onStopRecording();
    }
  };

  return (
    <button
      ref={btnRef}
      type="button"
      aria-label="Stop recording (drag to move)"
      title="Tap to Stop Recording · Drag to move"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onTouchStart={(e) => e.stopPropagation()}
      style={{
        transform: `translate3d(${posRef.current.x}px, ${posRef.current.y}px, 0)`,
        touchAction: 'none',
      }}
      className="fixed top-0 left-0 z-50 px-3.5 py-2 rounded-full bg-[#05070c]/55 hover:bg-[#05070c]/75 backdrop-blur-md border border-red-500/45 shadow-lg flex items-center gap-2.5 select-none cursor-grab active:cursor-grabbing"
    >
      <span className="w-3.5 h-3.5 rounded-full bg-red-500 animate-pulse shadow-[0_0_12px_3px_rgba(239,68,68,0.9)] shrink-0" />
      <span ref={timerRef} className="font-mono-tabular text-xs font-semibold text-white tracking-wider whitespace-nowrap">
        00:00
      </span>
    </button>
  );
});

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<MMDStageEngine | null>(null);
  const stopRecordingRef = useRef<(() => void) | null>(null);
  const countdownTimerRef = useRef<number>(0);
  const fpsTextRef = useRef<HTMLSpanElement>(null);
  const timelineTimeRef = useRef<HTMLSpanElement | null>(null);
  const timelineSliderRef = useRef<HTMLInputElement | null>(null);
  const recordingTimerRef = useRef<HTMLSpanElement | null>(null);
  const floatingRecTimerRef = useRef<HTMLSpanElement | null>(null);
  const isScrubbingTimelineRef = useRef(false);
  const durationRef = useRef(8);
  const timelineVisibleRef = useRef(true);

  const [zenMode, setZenMode] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<DockTab>('editor');
  const [dragActive, setDragActive] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  // Playback & Camera state
  const [isPlaying, setIsPlaying] = useState(true);
  const [duration, setDuration] = useState(8);
  const [playbackSpeed, setPlaybackSpeed] = useState(1.0);
  const [cameraMode, setCameraMode] = useState<CameraViewMode>('free360');
  const [autoOrbit360, setAutoOrbit360] = useState(false);
  const [gazeAtCamera, setGazeAtCamera] = useState(true);
  const handleToggleGazeAtCamera = useCallback(() => {
    setGazeAtCamera((prev) => {
      const next = !prev;
      engineRef.current?.setGazeAtCamera(next);
      return next;
    });
  }, []);

  // Multi-Model Cast & Motion state
  const [model, setModel] = useState<LoadedMMDModel | null>(null);
  const [cast, setCast] = useState<SceneCharacterSummary[]>([]);
  const [activeCharacterId, setActiveCharacterId] = useState('');
  const [importMode, setImportMode] = useState<'replace' | 'add'>('replace');
  const [modelParts, setModelParts] = useState<ModelPartInfo[]>([]);
  const [activeBuiltinModel, setActiveBuiltinModel] = useState<'aria_idol' | 'luna_cyber' | 'custom'>('aria_idol');
  const [activeVMD, setActiveVMD] = useState<ParsedVMD | null>(null);
  const activeVmdCacheIdRef = useRef<string | undefined>(undefined);
  activeVmdCacheIdRef.current = activeVMD?.cacheId;
  const [importStatus, setImportStatus] = useState('');
  const [cachedAssets, setCachedAssets] = useState<CachedAssetEntry[]>([]);

  // Saved Model Changes state
  const [savedModels, setSavedModels] = useState<SavedModelState[]>([]);
  const [saveStatus, setSaveStatus] = useState('');

  // Audio state
  const [audioTrack, setAudioTrack] = useState<ImportedAudioTrack | null>(null);
  const [audioMuted, setAudioMuted] = useState(false);
  const [audioVolume, setAudioVolume] = useState(0.85);

  // Motion-Aware Physics 2 + Per-Part Toggles
  const [jellyConfig, setJellyConfig] = useState<JellyPhysicsConfig>(() => ({
    ...DEFAULT_JELLY_CONFIG,
    parts: { ...DEFAULT_JELLY_CONFIG.parts },
  }));

  // Shaders (each with independent settings, user values replace defaults persistently) & Stage
  const [shaderId, setShaderId] = useState<ShaderId>('dlss5');
  const [shaderSettings, setShaderSettings] = useState<Record<ShaderId, ShaderParams>>(() =>
    loadShaderSettingsMap()
  );
  const [customDefaultTick, setCustomDefaultTick] = useState(0);
  const initialShaderSettingsRef = useRef(shaderSettings);
  const shaderSaveTimerRef = useRef<number>(0);
  const [backdrop, setBackdrop] = useState<StageBackdrop>('obsidian');

  // Bone & Morph Editor
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [selectedBone, setSelectedBone] = useState('腰');
  const [boneOffsets, setBoneOffsets] = useState<Record<string, BonePoseOffset>>({});
  const [morphValues, setMorphValues] = useState<Record<string, number>>({});

  // Export & APK
  const [exportQuality, setExportQuality] = useState<VideoExportQuality>('720p_60');
  const [isRecording, setIsRecording] = useState(false);
  const [recordingCountdown, setRecordingCountdown] = useState<number | null>(null);
  const [transparentSnapshot, setTransparentSnapshot] = useState(false);
  const [exportStatus, setExportStatus] = useState('');

  useEffect(() => {
    timelineVisibleRef.current = !zenMode && !dockCollapsed && !isRecording;
  }, [zenMode, dockCollapsed, isRecording]);

  const refreshCachedLibrary = useCallback(async () => {
    const items = await listCachedAssets();
    setCachedAssets(items);
  }, []);

  const refreshSavedModels = useCallback(async () => {
    const saves = await listSavedModelChanges();
    setSavedModels(saves);
  }, []);

  const syncFromSlot = useCallback((loaded: LoadedMMDModel | null, nextCast: SceneCharacterSummary[], activeId: string) => {
    setModel(loaded);
    setCast(nextCast);
    setActiveCharacterId(activeId);
    setModelParts(loaded ? loaded.parts.map((p) => ({ ...p })) : []);
    if (loaded) {
      setSelectedBone(loaded.boneNames.find((n) => n === '腰' || n.toLowerCase().includes('hip')) || loaded.boneNames[0] || '');
    }
    const slot = engineRef.current?.activeCharacter;
    if (slot) {
      const po: Record<string, BonePoseOffset> = {};
      slot.poseOverrides.forEach((v, k) => {
        po[k] = v;
      });
      setBoneOffsets(po);
      const mo: Record<string, number> = {};
      slot.morphOverrides.forEach((v, k) => {
        mo[k] = v;
      });
      setMorphValues(mo);
    } else {
      setBoneOffsets({});
      setMorphValues({});
    }
  }, []);

  const tryAutoApplySavedForSlot = useCallback(async (charId: string) => {
    const engine = engineRef.current;
    if (!engine) return;
    const slot = engine.characters.find((c) => c.id === charId);
    if (!slot) return;
    const key = engine.getSaveKey(slot);
    const saved = await getSavedModelChanges(key);
    if (!saved) return;
    engine.applySavedModelState(saved, slot.id);
    if (saved.shaderId && saved.shaderId in DEFAULT_PER_SHADER_PARAMS) {
      const safeId = saved.shaderId;
      const mergedParams: ShaderParams = {
        ...DEFAULT_PER_SHADER_PARAMS[safeId],
        ...(saved.shaderParams || {}),
      };
      setShaderId(safeId);
      setShaderSettings((prev) => ({ ...prev, [safeId]: mergedParams }));
      engine.setShader(safeId, mergedParams);
    }
    if (saved.backdrop) {
      setBackdrop(saved.backdrop);
      engine.setBackdrop(saved.backdrop);
    }
    if (saved.jellyConfig) {
      const merged: JellyPhysicsConfig = {
        ...DEFAULT_JELLY_CONFIG,
        ...saved.jellyConfig,
        parts: { ...DEFAULT_JELLY_CONFIG.parts, ...(saved.jellyConfig.parts || {}) },
      };
      setJellyConfig(merged);
      engine.jellyConfig = merged;
    }
    setSaveStatus(`Loaded saved changes for ${saved.modelName}`);
  }, []);

  useEffect(() => {
    if (!canvasMountRef.current) return;

    const engine = new MMDStageEngine(canvasMountRef.current, {
      onTimeUpdate: (t, d) => {
        if (!timelineVisibleRef.current) return;
        const s = Math.max(0, Math.floor(t));
        const m = Math.floor(s / 60);
        const rem = s % 60;
        if (timelineTimeRef.current) {
          timelineTimeRef.current.textContent = `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
        }
        if (timelineSliderRef.current && !isScrubbingTimelineRef.current) {
          timelineSliderRef.current.value = String(Math.min(t, d));
        }
        if (Math.abs(durationRef.current - d) > 0.01) {
          durationRef.current = d;
          setDuration(d);
        }
      },
      onFpsUpdate: (measured) => {
        if (fpsTextRef.current) {
          fpsTextRef.current.textContent = `${measured} FPS`;
        }
      },
      onModelLoaded: (loaded, nextCast, activeId) => {
        syncFromSlot(loaded, nextCast, activeId);
      },
      onCastChanged: (nextCast, activeId, activeModel) => {
        syncFromSlot(activeModel, nextCast, activeId);
      },
      onCastSummaryChanged: (nextCast) => {
        setCast(nextCast);
      },

      onContextLost: (lost) => setContextLost(lost),
    });

    engineRef.current = engine;
    engine.setShader('dlss5', initialShaderSettingsRef.current.dlss5);
    syncFromSlot(engine.model, engine.getCastSummaries(), engine.activeCharacterId || '');
    setActiveVMD(engine.activeVMD);
    refreshCachedLibrary();
    refreshSavedModels();
    if (engine.activeCharacterId) {
      tryAutoApplySavedForSlot(engine.activeCharacterId);
    }

    return () => {
      clearTimeout(shaderSaveTimerRef.current);
      clearInterval(countdownTimerRef.current);
      engine.dispose();
      engineRef.current = null;
    };
  }, [refreshCachedLibrary, refreshSavedModels, syncFromSlot, tryAutoApplySavedForSlot]);

  useEffect(() => {
    if (!isRecording) return;
    let sec = 0;
    const updateLabel = () => {
      const m = Math.floor(sec / 60);
      const rem = sec % 60;
      const txt = `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
      if (recordingTimerRef.current) {
        recordingTimerRef.current.textContent = txt;
      }
      if (floatingRecTimerRef.current) {
        floatingRecTimerRef.current.textContent = txt;
      }
    };
    updateLabel();
    const id = window.setInterval(() => {
      sec += 1;
      updateLabel();
    }, 1000);
    return () => clearInterval(id);
  }, [isRecording]);

  const activeSummary = useMemo(
    () => cast.find((c) => c.id === activeCharacterId) ?? cast[0] ?? null,
    [cast, activeCharacterId]
  );

  const activeBodyProportions: BodyProportions = activeSummary?.proportions ?? DEFAULT_BODY_PROPORTIONS;
  const activeCharacterTransform = useMemo(
    () => ({
      posX: activeSummary?.posX ?? 0,
      posZ: activeSummary?.posZ ?? 0,
      rotationY: activeSummary?.rotationY ?? 0,
    }),
    [activeSummary]
  );

  const handleUploadFiles = useCallback(
    async (files: FileList | File[], forceMode?: 'replace' | 'add') => {
      const engine = engineRef.current;
      if (!engine) return;
      setImportStatus('Parsing MMD assets...');

      try {
        const res = await processImportedFiles(files);
        const loadMode = forceMode ?? importMode;

        if (res.modelFiles.length > 0) {
          for (let idx = 0; idx < res.modelFiles.length; idx++) {
            const mf = res.modelFiles[idx];
            const mode = idx === 0 ? loadMode : 'add';
            const loaded = engine.loadBinaryModel(mf.buffer, mf.name, mf.textures, mode, mf.cacheId);
            await tryAutoApplySavedForSlot(loaded.id);
          }
          setActiveBuiltinModel('custom');
        }

        if (res.vmdFiles.length > 0) {
          const primaryVMD = parseVMD(res.vmdFiles[0].buffer, res.vmdFiles[0].name);
          primaryVMD.cacheId = res.vmdFiles[0].cacheId;
          for (let i = 1; i < res.vmdFiles.length; i++) {
            const extra = parseVMD(res.vmdFiles[i].buffer, res.vmdFiles[i].name);
            if (extra.hasCamera && !primaryVMD.hasCamera) {
              primaryVMD.cameraFrames = extra.cameraFrames;
              primaryVMD.hasCamera = true;
              primaryVMD.duration = Math.max(primaryVMD.duration, extra.duration);
            } else if (extra.boneFrames.size > 0 && primaryVMD.boneFrames.size === 0) {
              primaryVMD.boneFrames = extra.boneFrames;
              primaryVMD.morphFrames = extra.morphFrames;
              primaryVMD.hasFootIKMotion = extra.hasFootIKMotion;
              primaryVMD.duration = Math.max(primaryVMD.duration, extra.duration);
            }
          }
          engine.setVMDMotion(primaryVMD);
          engine.isPlaying = true;
          setIsPlaying(true);
          setActiveVMD(primaryVMD);
          setDuration(primaryVMD.duration);
          if (primaryVMD.hasCamera) {
            engine.setCameraMode('vmd');
            setCameraMode('vmd');
          }
        }

        let autoSyncedAudioName: string | null = null;

        if (res.audioFiles.length > 0) {
          const af = res.audioFiles[0];
          const track = await audioSyncManager.loadAudioFile(af.buffer, af.name, af.mimeType);
          setAudioTrack(track);
          if (audioMuted) {
            audioSyncManager.setMuted(false);
            setAudioMuted(false);
          }
          if (res.vmdFiles.length > 0) {
            linkMotionToAudio(res.vmdFiles[0].cacheId, af.cacheId);
          } else if (activeVmdCacheIdRef.current) {
            linkMotionToAudio(activeVmdCacheIdRef.current, af.cacheId);
          }
          engine.currentTime = 0;
          engine.isPlaying = true;
          setIsPlaying(true);
        } else if (res.vmdFiles.length > 0) {
          const matchedAudio = await findMatchingAudioAsset(
            res.vmdFiles[0].name,
            res.vmdFiles[0].cacheId
          );
          if (matchedAudio) {
            const track = await audioSyncManager.loadAudioFile(
              matchedAudio.buffer,
              matchedAudio.name,
              matchedAudio.mimeType
            );
            setAudioTrack(track);
            if (audioMuted) {
              audioSyncManager.setMuted(false);
              setAudioMuted(false);
            }
            linkMotionToAudio(res.vmdFiles[0].cacheId, matchedAudio.id);
            autoSyncedAudioName = matchedAudio.name;
            engine.currentTime = 0;
            engine.isPlaying = true;
            setIsPlaying(true);
          }
        }

        setImportStatus(
          autoSyncedAudioName
            ? `${res.summary} · Audio: ${autoSyncedAudioName}`
            : res.summary
        );
        await refreshCachedLibrary();
      } catch (err) {
        setImportStatus(err instanceof Error ? err.message : 'Failed to parse MMD file.');
      }
    },
    [audioMuted, importMode, refreshCachedLibrary, tryAutoApplySavedForSlot]
  );

  const handleUploadCameraVMD = useCallback(async (files: FileList | File[]) => {
    const engine = engineRef.current;
    if (!engine) return;
    const file = files[0];
    if (!file) return;
    setImportStatus('Loading camera motion...');
    try {
      const buf = await file.arrayBuffer();
      const vmd = parseVMD(buf, file.name);
      if (!vmd.hasCamera || vmd.cameraFrames.length === 0) {
        setImportStatus('Selected VMD has no camera keyframes.');
        return;
      }
      if (engine.activeVMD) {
        engine.activeVMD.cameraFrames = vmd.cameraFrames;
        engine.activeVMD.hasCamera = true;
        engine.activeVMD.duration = Math.max(engine.activeVMD.duration, vmd.duration);
        engine.setCameraMode('vmd');
        setCameraMode('vmd');
      } else {
        engine.setVMDMotion(vmd);
        engine.setCameraMode('vmd');
        setCameraMode('vmd');
        setActiveVMD(vmd);
        setDuration(vmd.duration);
      }
      setImportStatus(`Loaded camera motion: ${vmd.name}`);
    } catch (err: any) {
      setImportStatus(`Failed to load camera VMD: ${err?.message || err}`);
    }
  }, []);

  const handleLoadCachedAsset = async (entry: CachedAssetEntry) => {
    const engine = engineRef.current;
    if (!engine) return;
    const payload = await getCachedAsset(entry.id);
    if (!payload) return;

    if (payload.kind === 'model') {
      const texMap = await decodeTexturesFromCache(payload.textures || []);
      const loaded = engine.loadBinaryModel(payload.buffer, payload.name, texMap, importMode, entry.id);
      setActiveBuiltinModel('custom');
      await tryAutoApplySavedForSlot(loaded.id);
      setImportStatus(`${importMode === 'add' ? 'Added' : 'Loaded'} cached model: ${payload.name}`);
    } else if (payload.kind === 'motion') {
      const vmd = parseVMD(payload.buffer, payload.name);
      vmd.cacheId = entry.id;
      engine.setVMDMotion(vmd);
      engine.isPlaying = true;
      setIsPlaying(true);
      setActiveVMD(vmd);
      setDuration(vmd.duration);
      if (vmd.hasCamera) {
        engine.setCameraMode('vmd');
        setCameraMode('vmd');
      }

      const matchedAudio = await findMatchingAudioAsset(
        payload.name,
        entry.id,
        payload.linkedAudioId
      );
      if (matchedAudio) {
        const track = await audioSyncManager.loadAudioFile(
          matchedAudio.buffer,
          matchedAudio.name,
          matchedAudio.mimeType
        );
        setAudioTrack(track);
        if (audioMuted) {
          audioSyncManager.setMuted(false);
          setAudioMuted(false);
        }
        engine.currentTime = 0;
        setImportStatus(`Loaded motion: ${payload.name} · Auto-synced audio: ${matchedAudio.name}`);
      } else {
        setImportStatus(`Loaded cached motion: ${payload.name}`);
      }
    } else if (payload.kind === 'audio') {
      const track = await audioSyncManager.loadAudioFile(payload.buffer, payload.name, payload.mimeType);
      setAudioTrack(track);
      if (audioMuted) {
        audioSyncManager.setMuted(false);
        setAudioMuted(false);
      }
      if (activeVmdCacheIdRef.current) {
        linkMotionToAudio(activeVmdCacheIdRef.current, entry.id);
      }
      engine.currentTime = 0;
      setImportStatus(`Synced cached audio: ${payload.name}`);
    }
  };

  const handleDeleteCachedAsset = async (id: string) => {
    await deleteCachedAsset(id);
    await refreshCachedLibrary();
  };

  const handleSaveModelChanges = async () => {
    const engine = engineRef.current;
    if (!engine) return;
    const state = engine.exportCharacterSaveState(activeCharacterId);
    if (!state) return;
    state.backdrop = backdrop;
    await saveModelChanges(state);
    await refreshSavedModels();
    setSaveStatus(`Saved changes for ${state.modelName}`);
  };

  const handleExportPMX = () => {
    const engine = engineRef.current;
    if (!engine) return;
    const state = engine.exportCharacterSaveState(activeCharacterId);
    if (!state) return;
    state.backdrop = backdrop;
    state.shaderId = shaderId;
    state.shaderParams = shaderSettings[shaderId];
    state.jellyConfig = jellyConfig;
    const jsonStr = JSON.stringify(state, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${state.modelName || 'mmd-model'}-modified-export.pmx.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    setSaveStatus(`Exported modified PMX model package for ${state.modelName}`);
  };

  const handleApplySavedChanges = async (key: string) => {
    const engine = engineRef.current;
    if (!engine) return;
    const saved = await getSavedModelChanges(key);
    if (!saved) return;
    engine.applySavedModelState(saved, activeCharacterId);
    if (saved.shaderId && saved.shaderId in DEFAULT_PER_SHADER_PARAMS) {
      const safeId = saved.shaderId;
      const mergedParams: ShaderParams = {
        ...DEFAULT_PER_SHADER_PARAMS[safeId],
        ...(saved.shaderParams || {}),
      };
      setShaderId(safeId);
      setShaderSettings((prev) => ({ ...prev, [safeId]: mergedParams }));
      engine.setShader(safeId, mergedParams);
    }
    if (saved.backdrop) {
      setBackdrop(saved.backdrop);
      engine.setBackdrop(saved.backdrop);
    }
    if (saved.jellyConfig) {
      const merged: JellyPhysicsConfig = {
        ...DEFAULT_JELLY_CONFIG,
        ...saved.jellyConfig,
        parts: { ...DEFAULT_JELLY_CONFIG.parts, ...(saved.jellyConfig.parts || {}) },
      };
      setJellyConfig(merged);
      engine.jellyConfig = merged;
    }
    setSaveStatus(`Applied saved preset: ${saved.modelName}`);
  };

  const handleDeleteSavedChanges = async (key: string) => {
    await deleteSavedModelChanges(key);
    await refreshSavedModels();
    setSaveStatus('Removed saved model preset.');
  };

  const handleTogglePlay = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.isPlaying = !engine.isPlaying;
    setIsPlaying(engine.isPlaying);
  }, []);

  const handleSeek = useCallback((t: number) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.currentTime = t;
    const s = Math.max(0, Math.floor(t));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    if (timelineTimeRef.current) {
      timelineTimeRef.current.textContent = `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    }
    if (timelineSliderRef.current && !isScrubbingTimelineRef.current) {
      timelineSliderRef.current.value = String(t);
    }
  }, []);

  const handleSpeedChange = useCallback((s: number) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.playbackSpeed = s;
    setPlaybackSpeed(s);
  }, []);

  const handleCameraModeChange = useCallback((mode: CameraViewMode) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setCameraMode(mode);
    setCameraMode(mode);
  }, []);

  const handleToggleAutoOrbit360 = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    setAutoOrbit360((prev) => {
      const next = !prev;
      engine.setAutoOrbit360(next);
      if (next && engine.cameraMode === 'vmd') {
        engine.setCameraMode(engine.freeViewMode);
        setCameraMode(engine.freeViewMode);
      }
      return next;
    });
  }, []);

  const handleSelectCameraPreset = useCallback((preset: CameraPreset) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setCameraPreset(preset);
    setCameraMode(engine.cameraMode);
  }, []);

  const handleResetCamera = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.resetCameraView();
    setCameraMode(engine.cameraMode || 'free360');
  }, []);

  const handleJellyChange = useCallback((cfg: JellyPhysicsConfig) => {
    setJellyConfig(cfg);
    saveUserJellyConfig(cfg);
    if (engineRef.current) {
      engineRef.current.jellyConfig = cfg;
    }
  }, []);

  const handleSelectShader = useCallback((id: ShaderId) => {
    setShaderId(id);
    setShaderSettings((prev) => {
      const nextParams = prev[id] ?? getDefaultShaderParams(id);
      engineRef.current?.setShader(id, nextParams);
      return prev;
    });
  }, []);

  const handleShaderChange = useCallback((id: ShaderId, params: ShaderParams) => {
    setShaderId(id);
    setShaderSettings((prev) => {
      const next = { ...prev, [id]: params };
      clearTimeout(shaderSaveTimerRef.current);
      shaderSaveTimerRef.current = window.setTimeout(() => {
        saveUserShaderPresets(next);
        setShaderAsDefault(id, params);
        setCustomDefaultTick((t) => t + 1);
      }, 200);
      return next;
    });
    engineRef.current?.setShader(id, params);
  }, []);

  const handleResetShader = useCallback((id: ShaderId) => {
    const factoryParams = restoreFactoryShaderDefault(id);
    setShaderId(id);
    setShaderSettings((prev) => {
      const next = { ...prev, [id]: factoryParams };
      clearTimeout(shaderSaveTimerRef.current);
      saveUserShaderPresets(next);
      return next;
    });
    engineRef.current?.setShader(id, factoryParams);
    setCustomDefaultTick((t) => t + 1);
  }, []);

  const handleSetShaderAsDefault = useCallback((id: ShaderId) => {
    setShaderSettings((prev) => {
      const current = prev[id] ?? getDefaultShaderParams(id);
      setShaderAsDefault(id, current);
      return prev;
    });
    setCustomDefaultTick((t) => t + 1);
  }, []);

  const handleRestoreFactoryShader = useCallback((id: ShaderId) => {
    const factoryParams = restoreFactoryShaderDefault(id);
    setShaderId(id);
    setShaderSettings((prev) => {
      const next = { ...prev, [id]: factoryParams };
      clearTimeout(shaderSaveTimerRef.current);
      saveUserShaderPresets(next);
      return next;
    });
    engineRef.current?.setShader(id, factoryParams);
    setCustomDefaultTick((t) => t + 1);
  }, []);

  const handleBackdropChange = useCallback((b: StageBackdrop) => {
    setBackdrop(b);
    engineRef.current?.setBackdrop(b);
  }, []);

  const handleBoneOffsetChange = useCallback((boneName: string, offset: BonePoseOffset) => {
    if (!boneName) return;
    setBoneOffsets((prev) => ({ ...prev, [boneName]: offset }));
    engineRef.current?.setBonePoseOffset(boneName, offset);
  }, []);

  const handleApplyPosePreset = useCallback((preset: 'idle' | 'model_pose' | 'hip_sway' | 't_pose') => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setVMDMotion(null);
    engine.isPlaying = false;
    setActiveVMD(null);
    setIsPlaying(false);
    engine.applyPosePreset(preset);
    setBoneOffsets({});
  }, []);

  const handleResetPose = useCallback(() => {
    engineRef.current?.clearPoseOverrides();
    setBoneOffsets({});
  }, []);

  const handleTogglePart = useCallback((partId: string, visible: boolean) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setPartVisibility(partId, visible);
    setModelParts((prev) => prev.map((p) => (p.id === partId ? { ...p, visible } : p)));
  }, []);

  const handleTogglePartKeyword = useCallback((keyword: 'skirt' | 'shirt', visible: boolean) => {
    const engine = engineRef.current;
    if (!engine) return;
    const matcher = keyword === 'skirt' ? isSkirtPartName : isShirtPartName;
    const slotParts = engine.activeCharacter?.model.parts || [];
    for (const p of slotParts) {
      if (matcher(p.rawName, p.name)) {
        engine.setPartVisibility(p.id, visible);
      }
    }
    setModelParts((prev) =>
      prev.map((p) => (matcher(p.rawName, p.name) ? { ...p, visible } : p))
    );
  }, []);

  const handleRestoreAllParts = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setAllPartsVisible(true);
    setModelParts((prev) => prev.map((p) => ({ ...p, visible: true })));
  }, []);

  const beginActualRecording = useCallback(
    (quality: VideoExportQuality) => {
      const engine = engineRef.current;
      if (!engine) return;
      const qLabel =
        quality === '1080p_60'
          ? '1080p 60FPS'
          : quality === '1080p_30'
          ? '1080p 30FPS'
          : quality === '720p_60'
          ? '720p 60FPS'
          : '720p 30FPS';
      setExportStatus(`Recording ${qLabel} video + synced audio...`);
      setIsRecording(true);
      stopRecordingRef.current = engine.start60FPSRecording(
        quality,
        (blob, ext) => {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `mmd-studio-${quality}-${Date.now()}.${ext}`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 4000);
          setExportStatus(`Saved ${qLabel} ${ext.toUpperCase()} (${(blob.size / (1024 * 1024)).toFixed(2)} MB)`);
        },
        (msg) => {
          setIsRecording(false);
          setExportStatus(msg);
        }
      );
    },
    []
  );

  const handleCancelCountdown = useCallback(() => {
    clearInterval(countdownTimerRef.current);
    countdownTimerRef.current = 0;
    setRecordingCountdown(null);
    setExportStatus('Video recording cancelled.');
  }, []);

  const handleStopRecording = useCallback(() => {
    stopRecordingRef.current?.();
    stopRecordingRef.current = null;
    setIsRecording(false);
  }, []);

  const handleToggleRecording = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;

    if (isRecording) {
      handleStopRecording();
      return;
    }

    if (recordingCountdown !== null) {
      handleCancelCountdown();
      return;
    }

    const selectedQuality = exportQuality;
    let remaining = 3;
    setRecordingCountdown(remaining);
    clearInterval(countdownTimerRef.current);
    countdownTimerRef.current = window.setInterval(() => {
      remaining -= 1;
      if (remaining > 0) {
        setRecordingCountdown(remaining);
      } else {
        clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = 0;
        setRecordingCountdown(null);
        beginActualRecording(selectedQuality);
      }
    }, 1000);
  }, [beginActualRecording, exportQuality, handleCancelCountdown, handleStopRecording, isRecording, recordingCountdown]);

  const handleCapturePNG = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const dataUrl = engine.capturePNG(transparentSnapshot);
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `mmd-studio-render-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setExportStatus('Saved PNG snapshot to device.');
  }, [transparentSnapshot]);

  const handleDownloadAPKBundle = useCallback(async () => {
    setExportStatus('Compiling offline FreeWebToAPK HTML5 bundle...');
    try {
      const { fileCount } = await downloadFreeWebToAPKBundle();
      setExportStatus(`FreeWebToAPK .ZIP ready (${fileCount} compiled files) — upload directly to FreeWebToAPK.`);
    } catch (err) {
      setExportStatus(err instanceof Error ? err.message : 'Failed to package FreeWebToAPK bundle.');
    }
  }, []);

  const handleDownloadSourceZip = useCallback(async () => {
    setExportStatus('Packaging WebFreeAPK-ready .zip + source/ folder...');
    try {
      const { fileCount } = await downloadFullSourceZip();
      setExportStatus(`Source .ZIP ready (${fileCount} files, compiled index.html at root + source/).`);
    } catch {
      setExportStatus('Failed to package source zip.');
    }
  }, []);

  const handleTabChange = useCallback((tab: DockTab) => {
    setActiveTab(tab);
    setDockCollapsed(false);
  }, []);

  const handleToggleCollapse = useCallback(() => {
    setDockCollapsed((c) => !c);
  }, []);

  const handleToggleMute = useCallback(() => {
    setAudioMuted((prev) => {
      const next = !prev;
      audioSyncManager.setMuted(next);
      return next;
    });
  }, []);

  const handleVolumeChange = useCallback((v: number) => {
    setAudioVolume(v);
    audioSyncManager.setVolume(v);
  }, []);

  const handleClearAudio = useCallback(() => {
    audioSyncManager.clearExternalTrack();
    setAudioTrack(null);
  }, []);

  const handleSelectCharacter = useCallback((id: string) => {
    engineRef.current?.selectCharacter(id);
  }, []);

  const handleRemoveCharacter = useCallback((id: string) => {
    engineRef.current?.removeCharacter(id);
  }, []);

  const handleAddBuiltinModel = useCallback(async (v: 'aria_idol' | 'luna_cyber') => {
    const loaded = engineRef.current?.loadBuiltinModel(v, 'add');
    if (loaded) await tryAutoApplySavedForSlot(loaded.id);
  }, [tryAutoApplySavedForSlot]);

  const handleUploadExtraModelFiles = useCallback(
    (files: FileList | File[]) => handleUploadFiles(files, 'add'),
    [handleUploadFiles]
  );

  const handleBodyProportionsChange = useCallback(
    (p: BodyProportions) => {
      if (activeCharacterId) {
        engineRef.current?.setBodyProportions(activeCharacterId, p);
      }
    },
    [activeCharacterId]
  );

  const handleCharacterTransformChange = useCallback(
    (posX: number, posZ: number, rotationY: number) => {
      if (activeCharacterId) {
        engineRef.current?.setCharacterTransform(activeCharacterId, posX, posZ, rotationY);
      }
    },
    [activeCharacterId]
  );

  const handleSelectBuiltinModel = useCallback(
    async (v: 'aria_idol' | 'luna_cyber') => {
      const loaded = engineRef.current?.loadBuiltinModel(v, importMode);
      setActiveBuiltinModel(v);
      if (loaded) await tryAutoApplySavedForSlot(loaded.id);
    },
    [importMode, tryAutoApplySavedForSlot]
  );

  const handleSelectBuiltinVMD = useCallback((preset: BuiltinMotionPreset) => {
    const vmd = createBuiltinDanceVMD(preset);
    engineRef.current?.setVMDMotion(vmd);
    if (engineRef.current) engineRef.current.isPlaying = true;
    setActiveVMD(vmd);
    setDuration(vmd.duration);
    setIsPlaying(true);
  }, []);

  const handleClearVMD = useCallback(() => {
    engineRef.current?.setVMDMotion(null);
    setActiveVMD(null);
  }, []);

  const handleUploadPrimaryFiles = useCallback((files: FileList | File[]) => handleUploadFiles(files), [handleUploadFiles]);

  const handleTriggerImpulse = useCallback(
    (target: TapJiggleZone) => engineRef.current?.injectImpulseAll(target, 1.35),
    []
  );

  const handleToggleSkeleton = useCallback(() => {
    setShowSkeleton((prev) => {
      const next = !prev;
      engineRef.current?.setShowSkeleton(next);
      return next;
    });
  }, []);

  const handleMorphChange = useCallback((name: string, val: number) => {
    setMorphValues((prev) => ({ ...prev, [name]: val }));
    engineRef.current?.setMorphWeight(name, val);
  }, []);

  const handleToggleTransparentSnapshot = useCallback(() => {
    setTransparentSnapshot((t) => !t);
  }, []);

  const activeBoneOffset = useMemo(
    () => boneOffsets[selectedBone] || { rx: 0, ry: 0, rz: 0 },
    [boneOffsets, selectedBone]
  );

  const formattedVerts = useMemo(
    () => model?.vertexCount.toLocaleString() || '0',
    [model]
  );

  const customizedShaders = useMemo<Record<ShaderId, boolean>>(
    () => ({
      metallic: isShaderCustomized('metallic', shaderSettings.metallic),
      toon: isShaderCustomized('toon', shaderSettings.toon),
      simple_anime: isShaderCustomized('simple_anime', shaderSettings.simple_anime),
      dlss5: isShaderCustomized('dlss5', shaderSettings.dlss5),
    }),
    // customDefaultTick ensures customized badge updates immediately after Set Default / Factory restore
    [shaderSettings, customDefaultTick]
  );

  const customDefaultShaders = useMemo<Record<ShaderId, boolean>>(
    () => ({
      metallic: hasCustomShaderDefault('metallic'),
      toon: hasCustomShaderDefault('toon'),
      simple_anime: hasCustomShaderDefault('simple_anime'),
      dlss5: hasCustomShaderDefault('dlss5'),
    }),
    [customDefaultTick]
  );

  const activeSaveKey = activeSummary?.saveKey || '';
  const hasSavedForActive = Boolean(activeSaveKey && savedModels.some((s) => s.key === activeSaveKey));

  return (
    <div
      className="relative w-full h-[100dvh] bg-[#0b0d12] overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        if (e.dataTransfer.files?.length) {
          setActiveTab('import');
          setDockCollapsed(false);
          handleUploadFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Isolated 3D WebGL Canvas Mount */}
      <div ref={canvasMountRef} className="absolute inset-0 w-full h-full" />

      {/* Drag & Drop Overlay */}
      {dragActive && (
        <div className="fixed inset-0 z-40 bg-[#05070c]/15 border-2 border-dashed border-cyan-400 flex flex-col items-center justify-center pointer-events-none neon-ui">
          <FolderOpen className="w-12 h-12 neon-cyan mb-3" />
          <div className="font-display text-xl font-semibold neon-cyan">
            Drop PMX / PMD, VMD Motion, Audio, or ZIP
          </div>
          <div className="text-sm neon-ui opacity-85 mt-1">Instant offline loading with motion-aware jiggle physics</div>
        </div>
      )}

      {/* WebGL Context Lost Banner */}
      {contextLost && (
        <div className="fixed inset-0 z-50 bg-[#05070c]/85 flex flex-col items-center justify-center p-6 text-center neon-ui">
          <div className="font-display text-lg font-semibold neon-pink">WebGL Context Paused</div>
          <p className="text-sm neon-ui opacity-80 mt-1">Restoring 3D viewport cleanly without reloading...</p>
        </div>
      )}

      {/* 3-Second Pre-Recording Countdown Overlay (Only visible to user, never in video) */}
      {recordingCountdown !== null && (
        <div className="fixed inset-0 z-50 bg-[#05070c]/35 backdrop-blur-[2px] flex flex-col items-center justify-center gap-4 pointer-events-auto neon-ui">
          <div className="text-xs uppercase tracking-[0.25em] neon-cyan opacity-90">
            Recording Starts In
          </div>
          <div className="w-24 h-24 rounded-full bg-[#05070c]/75 border-2 border-cyan-400/70 shadow-[0_0_28px_rgba(34,211,238,0.45)] flex items-center justify-center font-display text-5xl font-bold neon-cyan">
            {recordingCountdown}
          </div>
          <button
            type="button"
            onClick={handleCancelCountdown}
            className="min-h-[34px] px-4 rounded-full bg-[#05070c]/70 hover:bg-rose-500/25 border border-white/20 hover:border-rose-400/60 text-xs font-medium text-white/85 hover:text-rose-200"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Full-Screen Recording Mode: ONLY floating moveable red glowing dot + elapsed time (not in footage) */}
      {isRecording && (
        <FloatingRecordingIndicator
          timerRef={floatingRecTimerRef}
          onStopRecording={handleStopRecording}
        />
      )}

      {/* Compact Top Bar with 15% Opacity Dark & Neon Fonts (hidden during full-screen recording) */}
      {!isRecording && (
        <header className="fixed top-0 left-0 right-0 z-20 h-12 px-3 sm:px-5 flex items-center justify-between gap-4 bg-[#05070c]/15 border-b border-cyan-400/20 pointer-events-auto neon-ui">
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-display text-base font-semibold tracking-tight neon-cyan whitespace-nowrap shrink-0">
              MMD Studio
            </span>
            <span ref={fpsTextRef} className="font-mono-tabular text-[11px] neon-pink whitespace-nowrap shrink-0">
              60 FPS
            </span>
          </div>

          <div className="hidden sm:flex items-center gap-2 text-xs neon-ui truncate">
            <span className="font-medium neon-cyan truncate">{model?.name || 'Loading...'}</span>
            {cast.length > 1 && (
              <>
                <span aria-hidden="true" className="opacity-60">·</span>
                <span className="font-mono-tabular neon-pink whitespace-nowrap">{cast.length} models</span>
              </>
            )}
            <span aria-hidden="true" className="opacity-60">·</span>
            <span className="font-mono-tabular whitespace-nowrap opacity-85">{model?.bones.length || 0} bones</span>
            <span aria-hidden="true" className="opacity-60">·</span>
            <span className="font-mono-tabular whitespace-nowrap opacity-85">{formattedVerts} verts</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!zenMode && (
              <button
                onClick={() => {
                  setActiveTab('import');
                  setDockCollapsed(false);
                }}
                className="min-h-[34px] px-3 rounded-lg bg-[#05070c]/15 hover:bg-cyan-500/15 border border-cyan-400/30 text-xs font-medium neon-ui whitespace-nowrap"
              >
                Import
              </button>
            )}
            <button
              onClick={() => setZenMode((z) => !z)}
              className="min-h-[34px] px-3 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-xs font-medium neon-cyan flex items-center gap-1.5 whitespace-nowrap"
            >
              {zenMode ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>{zenMode ? 'Show UI' : 'Zen'}</span>
            </button>
          </div>
        </header>
      )}

      {/* Floating & Moveable Free-View Play/Pause Button (hidden during full-screen recording) */}
      {!isRecording && (cameraMode === 'free360' || zenMode || dockCollapsed) && (
        <FloatingFreeViewPause isPlaying={isPlaying} onTogglePlay={handleTogglePlay} />
      )}

      {/* Collapsible Bottom Studio Dock (kept mounted inside hidden wrapper during recording to preserve tab state) */}
      {!zenMode && (
        <div className={isRecording ? 'hidden' : 'contents'}>
          <StudioDock
          activeTab={activeTab}
          onTabChange={handleTabChange}
          collapsed={dockCollapsed}
          onToggleCollapse={handleToggleCollapse}
          isPlaying={isPlaying}
          onTogglePlay={handleTogglePlay}
          currentTime={0}
          duration={duration}
          onSeek={handleSeek}
          timelineTimeRef={timelineTimeRef}
          timelineSliderRef={timelineSliderRef}
          isScrubbingTimelineRef={isScrubbingTimelineRef}
          playbackSpeed={playbackSpeed}
          onSpeedChange={handleSpeedChange}
          cameraMode={cameraMode}
          hasVMDCamera={Boolean(activeVMD?.hasCamera)}
          onCameraModeChange={handleCameraModeChange}
          autoOrbit360={autoOrbit360}
          onToggleAutoOrbit360={handleToggleAutoOrbit360}
          onSelectCameraPreset={handleSelectCameraPreset}
          onResetCamera={handleResetCamera}
          audioTrack={audioTrack}
          audioMuted={audioMuted}
          onToggleMute={handleToggleMute}
          audioVolume={audioVolume}
          onVolumeChange={handleVolumeChange}
          onClearAudio={handleClearAudio}
          model={model}
          cast={cast}
          activeCharacterId={activeCharacterId}
          onSelectCharacter={handleSelectCharacter}
          onRemoveCharacter={handleRemoveCharacter}
          importMode={importMode}
          onImportModeChange={setImportMode}
          onAddBuiltinModel={handleAddBuiltinModel}
          onUploadExtraModelFiles={handleUploadExtraModelFiles}
          bodyProportions={activeBodyProportions}
          onBodyProportionsChange={handleBodyProportionsChange}
          characterTransform={activeCharacterTransform}
          onCharacterTransformChange={handleCharacterTransformChange}
          parts={modelParts}
          onTogglePart={handleTogglePart}
          onTogglePartKeyword={handleTogglePartKeyword}
          onRestoreAllParts={handleRestoreAllParts}
          activeBuiltinModel={activeBuiltinModel}
          onSelectBuiltinModel={handleSelectBuiltinModel}
          activeVMD={activeVMD}
          onSelectBuiltinVMD={handleSelectBuiltinVMD}
          onClearVMD={handleClearVMD}
          onUploadFiles={handleUploadPrimaryFiles}
          importStatus={importStatus}
          cachedAssets={cachedAssets}
          onLoadCachedAsset={handleLoadCachedAsset}
          onDeleteCachedAsset={handleDeleteCachedAsset}
          savedModels={savedModels}
          hasSavedForActive={hasSavedForActive}
          activeSaveKey={activeSaveKey}
          saveStatus={saveStatus}
          onSaveModelChanges={handleSaveModelChanges}
          onApplySavedChanges={handleApplySavedChanges}
          onDeleteSavedChanges={handleDeleteSavedChanges}
          onExportPMX={handleExportPMX}
          jellyConfig={jellyConfig}
          onJellyChange={handleJellyChange}
          onTriggerImpulse={handleTriggerImpulse}
          shaderId={shaderId}
          shaderParams={shaderSettings[shaderId]}
          customizedShaders={customizedShaders}
          customDefaultShaders={customDefaultShaders}
          onSelectShader={handleSelectShader}
          onShaderChange={handleShaderChange}
          onResetShader={handleResetShader}
          onSetShaderAsDefault={handleSetShaderAsDefault}
          onRestoreFactoryShader={handleRestoreFactoryShader}
          backdrop={backdrop}
          onBackdropChange={handleBackdropChange}
          showSkeleton={showSkeleton}
          onToggleSkeleton={handleToggleSkeleton}
          selectedBone={selectedBone}
          onSelectBone={setSelectedBone}
          boneOffset={activeBoneOffset}
          onBoneOffsetChange={handleBoneOffsetChange}
          onApplyPosePreset={handleApplyPosePreset}
          onResetPose={handleResetPose}
          morphValues={morphValues}
          onMorphChange={handleMorphChange}
          exportQuality={exportQuality}
          onExportQualityChange={setExportQuality}
          isRecording={isRecording}
          recordingTimerRef={recordingTimerRef}
          onToggleRecording={handleToggleRecording}
          transparentSnapshot={transparentSnapshot}
          onToggleTransparentSnapshot={handleToggleTransparentSnapshot}
          onCapturePNG={handleCapturePNG}
          onDownloadAPKBundle={handleDownloadAPKBundle}
          onDownloadSourceZip={handleDownloadSourceZip}
          exportStatus={exportStatus}
          gazeAtCamera={gazeAtCamera}
          onToggleGazeAtCamera={handleToggleGazeAtCamera}
          onUploadCameraVMD={handleUploadCameraVMD}
          />
        </div>
      )}
    </div>
  );
}
