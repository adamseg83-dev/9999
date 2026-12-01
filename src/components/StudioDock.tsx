import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  FileArchive,
  FolderOpen,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Lock,
  Minus,
  Music,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Shield,
  Sliders,
  Sparkles,
  Trash2,
  Unlock,
  User,
  Users,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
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
  JigglePartToggles,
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
} from '../types';
import { DEFAULT_BODY_PROPORTIONS, SHADER_PRESETS } from '../mmd/ShaderLibrary';
import { DEFAULT_JIGGLE_PART_TOGGLES } from '../mmd/JellyJiggleEngine';
import {
  isShirtPartName,
  isSkirtPartName,
  translateMMDName,
} from '../mmd/AutoTranslator';

interface StudioDockProps {
  activeTab: DockTab;
  onTabChange: (tab: DockTab) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;

  // Playback & timeline
  isPlaying: boolean;
  onTogglePlay: () => void;
  currentTime: number;
  duration: number;
  onSeek: (time: number) => void;
  timelineTimeRef?: React.RefObject<HTMLSpanElement | null>;
  timelineSliderRef?: React.RefObject<HTMLInputElement | null>;
  isScrubbingTimelineRef?: React.MutableRefObject<boolean>;
  playbackSpeed: number;
  onSpeedChange: (speed: number) => void;
  cameraMode: CameraViewMode;
  hasVMDCamera: boolean;
  onCameraModeChange: (mode: CameraViewMode) => void;
  autoOrbit360: boolean;
  onToggleAutoOrbit360: () => void;
  onSelectCameraPreset: (preset: CameraPreset) => void;
  onResetCamera: () => void;

  // Audio
  audioTrack: ImportedAudioTrack | null;
  audioMuted: boolean;
  onToggleMute: () => void;
  audioVolume: number;
  onVolumeChange: (v: number) => void;
  onClearAudio: () => void;

  // Multi-Model Scene Cast & Import
  model: LoadedMMDModel | null;
  cast: SceneCharacterSummary[];
  activeCharacterId: string;
  onSelectCharacter: (id: string) => void;
  onRemoveCharacter: (id: string) => void;
  importMode: 'replace' | 'add';
  onImportModeChange: (mode: 'replace' | 'add') => void;
  onAddBuiltinModel: (v: 'aria_idol' | 'luna_cyber') => void;
  onUploadExtraModelFiles: (files: FileList | File[]) => void;

  // Model Proportions, Transform & Parts
  bodyProportions: BodyProportions;
  onBodyProportionsChange: (p: BodyProportions) => void;
  characterTransform: { posX: number; posZ: number; rotationY: number };
  onCharacterTransformChange: (posX: number, posZ: number, rotationY: number) => void;
  parts: ModelPartInfo[];
  onTogglePart: (partId: string, visible: boolean) => void;
  onTogglePartKeyword: (keyword: 'skirt' | 'shirt', visible: boolean) => void;
  onRestoreAllParts: () => void;

  activeBuiltinModel: 'aria_idol' | 'luna_cyber' | 'custom';
  onSelectBuiltinModel: (v: 'aria_idol' | 'luna_cyber') => void;
  activeVMD: ParsedVMD | null;
  onSelectBuiltinVMD: (preset: BuiltinMotionPreset) => void;
  onClearVMD: () => void;
  onUploadFiles: (files: FileList | File[]) => void;
  importStatus: string;
  cachedAssets: CachedAssetEntry[];
  onLoadCachedAsset: (entry: CachedAssetEntry) => void;
  onDeleteCachedAsset: (id: string) => void;

  // Save Changes on Models
  savedModels: SavedModelState[];
  hasSavedForActive: boolean;
  activeSaveKey: string;
  saveStatus: string;
  onSaveModelChanges: () => void;
  onApplySavedChanges: (key: string) => void;
  onDeleteSavedChanges: (key: string) => void;
  onExportPMX: () => void;

  // Physics
  jellyConfig: JellyPhysicsConfig;
  onJellyChange: (cfg: JellyPhysicsConfig) => void;
  onTriggerImpulse: (target: TapJiggleZone) => void;

  // Shaders & Stage
  shaderId: ShaderId;
  shaderParams: ShaderParams;
  customizedShaders: Record<ShaderId, boolean>;
  customDefaultShaders: Record<ShaderId, boolean>;
  onSelectShader: (id: ShaderId) => void;
  onShaderChange: (id: ShaderId, params: ShaderParams) => void;
  onResetShader: (id: ShaderId) => void;
  onSetShaderAsDefault: (id: ShaderId) => void;
  onRestoreFactoryShader: (id: ShaderId) => void;
  backdrop: StageBackdrop;
  onBackdropChange: (b: StageBackdrop) => void;

  // Pose & Bone Editor
  showSkeleton: boolean;
  onToggleSkeleton: () => void;
  selectedBone: string;
  onSelectBone: (boneName: string) => void;
  boneOffset: BonePoseOffset;
  onBoneOffsetChange: (boneName: string, offset: BonePoseOffset) => void;
  onApplyPosePreset: (preset: 'idle' | 'model_pose' | 'hip_sway' | 't_pose') => void;
  onResetPose: () => void;
  morphValues: Record<string, number>;
  onMorphChange: (name: string, val: number) => void;

  // Export & APK
  exportQuality: VideoExportQuality;
  onExportQualityChange: (q: VideoExportQuality) => void;
  isRecording: boolean;
  recordingTimerRef?: React.RefObject<HTMLSpanElement | null>;
  onToggleRecording: () => void;
  transparentSnapshot: boolean;
  onToggleTransparentSnapshot: () => void;
  onCapturePNG: () => void;
  onDownloadAPKBundle: () => void;
  onDownloadSourceZip: () => void;
  exportStatus: string;
  gazeAtCamera: boolean;
  onToggleGazeAtCamera: () => void;
  onUploadCameraVMD?: (files: FileList | File[]) => void;
}

type EditorSection = 'shape' | 'parts' | 'camera' | 'pose' | 'morphs' | null;

const TAB_ITEMS: { id: DockTab; label: string; icon: React.ReactNode }[] = [
  { id: 'import', label: 'Import', icon: <FolderOpen className="w-4 h-4" /> },
  { id: 'physics', label: 'Physics', icon: <Sparkles className="w-4 h-4" /> },
  { id: 'shaders', label: 'Shaders', icon: <Layers className="w-4 h-4" /> },
  { id: 'editor', label: 'Editor', icon: <User className="w-4 h-4" /> },
  { id: 'export', label: 'Export', icon: <Download className="w-4 h-4" /> },
];

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

const FLOATING_SHOW_STUDIO_POS_KEY = 'mmd_studio_floating_show_pos_v1';

function getInitialShowStudioPos(): { x: number; y: number } {
  const defaultX = typeof window !== 'undefined' ? Math.max(12, window.innerWidth - 152) : 220;
  const defaultY = typeof window !== 'undefined' ? Math.max(64, window.innerHeight - 56) : 520;
  try {
    const raw = localStorage.getItem(FLOATING_SHOW_STUDIO_POS_KEY);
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

const FloatingShowStudioButton = React.memo(function FloatingShowStudioButton({
  onShowStudio,
}: {
  onShowStudio: () => void;
}) {
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const initialPos = useMemo(() => getInitialShowStudioPos(), []);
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
    const w = el?.offsetWidth || 136;
    const h = el?.offsetHeight || 38;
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
        localStorage.setItem(FLOATING_SHOW_STUDIO_POS_KEY, JSON.stringify(posRef.current));
      } catch {
        // ignore
      }
    } else if (e.type === 'pointerup') {
      onShowStudio();
    }
  };

  return (
    <button
      ref={btnRef}
      type="button"
      aria-label="Show Studio (drag to move)"
      title="Tap to Show Studio · Drag to move"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onTouchStart={(e) => e.stopPropagation()}
      style={{
        transform: `translate3d(${posRef.current.x}px, ${posRef.current.y}px, 0)`,
        touchAction: 'none',
      }}
      className="fixed top-0 left-0 z-30 min-h-[38px] px-3 py-1.5 rounded-xl bg-[#05070c]/75 hover:bg-[#05070c]/90 backdrop-blur-md border border-cyan-400/45 shadow-lg flex items-center gap-1.5 text-xs font-medium neon-cyan select-none cursor-grab active:cursor-grabbing"
    >
      <GripVertical className="w-3.5 h-3.5 opacity-55 shrink-0" />
      <ChevronUp className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
      <span className="whitespace-nowrap">Show Studio</span>
    </button>
  );
});

export const StudioDock: React.FC<StudioDockProps> = React.memo((props) => {
  const {
    activeTab,
    onTabChange,
    collapsed,
    onToggleCollapse,
    isPlaying,
    onTogglePlay,
    currentTime,
    duration,
    onSeek,
    timelineTimeRef,
    timelineSliderRef,
    isScrubbingTimelineRef,
    playbackSpeed,
    onSpeedChange,
    cameraMode,
    hasVMDCamera,
    onCameraModeChange,
    autoOrbit360,
    onToggleAutoOrbit360,
    onSelectCameraPreset,
    onResetCamera,
    audioTrack,
    audioMuted,
    onToggleMute,
    audioVolume,
    onVolumeChange,
    onClearAudio,
    model,
    cast,
    activeCharacterId,
    onSelectCharacter,
    onRemoveCharacter,
    importMode,
    onImportModeChange,
    onAddBuiltinModel,
    onUploadExtraModelFiles,
    bodyProportions,
    onBodyProportionsChange,
    characterTransform,
    onCharacterTransformChange,
    parts,
    onTogglePart,
    onTogglePartKeyword,
    onRestoreAllParts,
    activeBuiltinModel,
    onSelectBuiltinModel,
    activeVMD,
    onSelectBuiltinVMD,
    onClearVMD,
    onUploadFiles,
    importStatus,
    cachedAssets,
    onLoadCachedAsset,
    onDeleteCachedAsset,
    savedModels,
    hasSavedForActive,
    activeSaveKey,
    saveStatus,
    onSaveModelChanges,
    onApplySavedChanges,
    onDeleteSavedChanges,
    onExportPMX,
    jellyConfig,
    onJellyChange,
    onTriggerImpulse,
    shaderId,
    shaderParams,
    customizedShaders,
    customDefaultShaders,
    onSelectShader,
    onShaderChange,
    onResetShader,
    onSetShaderAsDefault,
    onRestoreFactoryShader,
    backdrop,
    onBackdropChange,
    showSkeleton,
    onToggleSkeleton,
    selectedBone,
    onSelectBone,
    boneOffset,
    onBoneOffsetChange,
    onApplyPosePreset,
    onResetPose,
    morphValues,
    onMorphChange,
    exportQuality,
    onExportQualityChange,
    isRecording,
    recordingTimerRef,
    onToggleRecording,
    transparentSnapshot,
    onToggleTransparentSnapshot,
    onCapturePNG,
    onDownloadAPKBundle,
    onDownloadSourceZip,
    exportStatus,
    gazeAtCamera,
    onToggleGazeAtCamera,
    onUploadCameraVMD,
  } = props;

  // Per-section scroll-safe precautions against accidental touch dragging while scrolling
  const [chestLocked, setChestLocked] = useState(true);
  const [hipLocked, setHipLocked] = useState(true);
  const [swayLocked, setSwayLocked] = useState(true);
  const [shaderControlsLocked, setShaderControlsLocked] = useState(true);
  const [shapeLocked, setShapeLocked] = useState(true);
  const [poseLocked, setPoseLocked] = useState(true);
  const [morphsLocked, setMorphsLocked] = useState(true);

  const anySliderUnlocked =
    !chestLocked ||
    !hipLocked ||
    !swayLocked ||
    !shaderControlsLocked ||
    !shapeLocked ||
    !poseLocked ||
    !morphsLocked;

  const toggleAllSliderLocks = () => {
    const nextLocked = anySliderUnlocked; // if any unlocked, lock all; else unlock all
    setChestLocked(nextLocked);
    setHipLocked(nextLocked);
    setSwayLocked(nextLocked);
    setShaderControlsLocked(nextLocked);
    setShapeLocked(nextLocked);
    setPoseLocked(nextLocked);
    setMorphsLocked(nextLocked);
  };

  const [boneQuery, setBoneQuery] = useState('');
  const [openSection, setOpenSection] = useState<EditorSection>('shape');
  const [visitedTabs, setVisitedTabs] = useState<Record<DockTab, boolean>>(() => ({
    import: activeTab === 'import',
    physics: activeTab === 'physics',
    shaders: activeTab === 'shaders',
    editor: activeTab === 'editor',
    export: activeTab === 'export',
  }));

  useEffect(() => {
    setVisitedTabs((prev) => (prev[activeTab] ? prev : { ...prev, [activeTab]: true }));
  }, [activeTab]);

  const translatedBones = useMemo(() => {
    const list = model?.boneNames || [];
    return list.map((raw, idx) => ({
      raw,
      en: translateMMDName(raw, 'Bone', idx + 1),
    }));
  }, [model]);

  const filteredBones = useMemo(() => {
    if (!boneQuery.trim()) return translatedBones.slice(0, 48);
    const q = boneQuery.toLowerCase();
    return translatedBones
      .filter((b) => b.en.toLowerCase().includes(q) || b.raw.toLowerCase().includes(q))
      .slice(0, 48);
  }, [translatedBones, boneQuery]);

  const selectedBoneLabel = useMemo(() => {
    if (!selectedBone) return 'Select a bone';
    return translateMMDName(selectedBone, 'Bone');
  }, [selectedBone]);

  const skirtParts = useMemo(
    () => parts.filter((p) => isSkirtPartName(p.rawName, p.name)),
    [parts]
  );
  const shirtParts = useMemo(
    () => parts.filter((p) => isShirtPartName(p.rawName, p.name)),
    [parts]
  );
  const hasVisibleSkirt = skirtParts.some((p) => p.visible);
  const hasVisibleShirt = shirtParts.some((p) => p.visible);

  const toggleSection = (sec: EditorSection) => {
    setOpenSection((prev) => (prev === sec ? null : sec));
  };

  return (
    <>
      {collapsed && <FloatingShowStudioButton onShowStudio={onToggleCollapse} />}

      <div className="fixed bottom-0 left-0 right-0 z-20 flex flex-col items-center pointer-events-none px-2 pb-[max(8px,env(safe-area-inset-bottom))] neon-ui">
        {/* Collapse Toggle Handle docked top-right above open dock */}
        {!collapsed && (
          <div className="w-full max-w-[920px] flex justify-end pr-2 pointer-events-none">
            <button
              onClick={onToggleCollapse}
              className="pointer-events-auto mb-1 flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#05070c]/85 border border-cyan-400/40 text-xs font-medium neon-cyan hover:border-cyan-400/70 min-h-[32px]"
            >
              <ChevronDown className="w-3.5 h-3.5 text-cyan-300" />
              <span>Hide Panel</span>
            </button>
          </div>
        )}

        {/* Main Dock Container - isolated compositor layer */}
        <div
          className={`studio-dock-layer w-full max-w-[920px] bg-[#05070c]/15 border border-cyan-400/20 rounded-2xl overflow-hidden transition-transform duration-200 ease-out ${
            collapsed ? 'translate-y-[calc(100%+20px)] pointer-events-none' : 'translate-y-0 pointer-events-auto'
          }`}
        >
        {/* Compact Playback & Timeline Bar */}
        <div className="px-3 py-2 border-b border-cyan-400/15 flex flex-wrap items-center gap-2 bg-[#05070c]/15">
          <button
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="min-w-[40px] min-h-[40px] rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 neon-cyan flex items-center justify-center transition-colors shrink-0"
          >
            {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
          </button>

          <div className="flex-1 min-w-[125px] flex items-center gap-2">
            <span ref={timelineTimeRef} className="font-mono-tabular text-[11px] neon-cyan shrink-0">
              {formatTime(currentTime)}
            </span>
            <input
              ref={timelineSliderRef}
              type="range"
              min={0}
              max={Math.max(0.1, duration)}
              step={0.01}
              defaultValue={Math.min(currentTime, duration)}
              onPointerDown={() => {
                if (isScrubbingTimelineRef) isScrubbingTimelineRef.current = true;
              }}
              onPointerUp={() => {
                if (isScrubbingTimelineRef) isScrubbingTimelineRef.current = false;
              }}
              onPointerCancel={() => {
                if (isScrubbingTimelineRef) isScrubbingTimelineRef.current = false;
              }}
              onChange={(e) => onSeek(parseFloat(e.target.value))}
              className="studio-slider flex-1"
            />
            <span className="font-mono-tabular text-[11px] neon-ui opacity-80 shrink-0">
              {formatTime(duration)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => onSpeedChange(playbackSpeed === 1 ? 0.5 : playbackSpeed === 0.5 ? 1.5 : 1)}
              className="min-h-[36px] px-2.5 rounded-lg bg-[#05070c]/15 border border-white/15 text-xs font-mono-tabular neon-ui hover:border-cyan-400/40 whitespace-nowrap"
              title="Playback speed"
            >
              {playbackSpeed}x
            </button>

            <button
              onClick={() => {
                if (cameraMode === 'vmd') onCameraModeChange('free360');
                else if (hasVMDCamera) onCameraModeChange('vmd');
                else onResetCamera();
              }}
              className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium flex items-center gap-1 whitespace-nowrap transition-colors border ${
                cameraMode === 'vmd'
                  ? 'bg-rose-500/15 neon-pink border-rose-400/45'
                  : 'bg-cyan-500/15 neon-cyan border-cyan-400/45'
              }`}
              title={hasVMDCamera ? 'Switch 360° Free View or VMD Camera' : 'Reset 360° Camera'}
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{cameraMode === 'vmd' ? 'VMD' : '360°'}</span>
            </button>

            <button
              onClick={onToggleGazeAtCamera}
              className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium flex items-center gap-1 whitespace-nowrap transition-colors border ${
                gazeAtCamera
                  ? 'bg-cyan-500/20 neon-cyan border-cyan-400/55'
                  : 'bg-[#05070c]/15 neon-ui border-white/25 opacity-70'
              }`}
              title="Toggle Head/Gaze Lock towards camera and user POV"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Gaze {gazeAtCamera ? 'ON' : 'OFF'}</span>
            </button>

            <button
              onClick={onToggleMute}
              aria-label={audioMuted ? 'Unmute audio' : 'Mute audio'}
              className="min-w-[36px] min-h-[36px] rounded-lg bg-[#05070c]/15 border border-white/15 hover:border-cyan-400/40 flex items-center justify-center"
            >
              {audioMuted ? <VolumeX className="w-4 h-4 neon-pink" /> : <Volume2 className="w-4 h-4 neon-cyan" />}
            </button>

            <button
              onClick={toggleAllSliderLocks}
              title={anySliderUnlocked ? 'Lock all settings sliders so scrolling cannot move them' : 'Unlock all settings sliders'}
              className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold border flex items-center gap-1 whitespace-nowrap transition-colors ${
                anySliderUnlocked
                  ? 'bg-amber-500/20 border-amber-400/55 neon-amber'
                  : 'bg-cyan-500/15 border-cyan-400/40 neon-cyan'
              }`}
            >
              {anySliderUnlocked ? <Unlock className="w-3.5 h-3.5" /> : <Shield className="w-3.5 h-3.5" />}
              <span>{anySliderUnlocked ? 'Lock Sliders' : 'Scroll Safe'}</span>
            </button>

            <button
              onClick={() => onTriggerImpulse('all')}
              className="min-h-[36px] px-2.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/45 neon-pink text-xs font-semibold whitespace-nowrap active:scale-95 transition-transform"
            >
              Bounce
            </button>
          </div>
        </div>

        {/* Tab Content Body (keeps visited tabs alive with display:none for instant switching) */}
        <div className={collapsed ? 'hidden' : 'p-3 max-h-[43dvh] overflow-y-auto studio-scroll bg-[#05070c]/15'}>
            {/* TAB 1: IMPORT MODEL / MOTION / AUDIO & MULTI-MODEL STAGE */}
            {(activeTab === 'import' || visitedTabs.import) && (
              <div className={activeTab === 'import' ? 'space-y-3' : 'hidden'}>
                {/* Multi-Model Load Mode Switch */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[#05070c]/15 px-3 py-2 rounded-xl border border-cyan-400/25">
                  <div className="flex items-center gap-2 text-xs neon-cyan font-medium">
                    <Users className="w-4 h-4 shrink-0" />
                    <span>Stage Models ({cast.length})</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => onImportModeChange('replace')}
                      className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border whitespace-nowrap ${
                        importMode === 'replace'
                          ? 'bg-cyan-500/20 border-cyan-400/60 neon-cyan'
                          : 'bg-[#05070c]/15 border-white/15 neon-ui opacity-75'
                      }`}
                    >
                      Replace Selected
                    </button>
                    <button
                      onClick={() => onImportModeChange('add')}
                      className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1 whitespace-nowrap ${
                        importMode === 'add'
                          ? 'bg-rose-500/20 border-rose-400/60 neon-pink'
                          : 'bg-[#05070c]/15 border-white/15 neon-ui opacity-75'
                      }`}
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add to Scene</span>
                    </button>
                  </div>
                </div>

                {/* Explicit One-Tap Import Buttons */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <label className="min-h-[46px] px-2.5 py-2 rounded-xl bg-[#05070c]/15 hover:bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-center gap-2 cursor-pointer text-xs font-semibold neon-cyan text-center transition-colors">
                    <Box className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      {importMode === 'add' ? '+ Add Model (.pmx)' : 'Import Model (.pmx)'}
                    </span>
                    <input
                      type="file"
                      multiple
                      accept=".pmx,.pmd,.zip,.png,.jpg,.jpeg,.webp,.bmp,.tga"
                      onChange={(e) => {
                        if (e.target.files?.length) onUploadFiles(e.target.files);
                        e.target.value = '';
                      }}
                      className="sr-only"
                    />
                  </label>

                  <label
                    title="Load Camera .vmd motion with smart vertical aspect auto-adjuster"
                    className="min-h-[46px] px-2.5 py-2 rounded-xl bg-[#05070c]/15 hover:bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-center gap-2 cursor-pointer text-xs font-semibold neon-cyan text-center transition-colors"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    <span className="truncate">Camera Motion</span>
                    <input
                      type="file"
                      accept=".vmd"
                      onChange={(e) => {
                        if (e.target.files?.length && onUploadCameraVMD) {
                          onUploadCameraVMD(e.target.files);
                        }
                        e.target.value = '';
                      }}
                      className="sr-only"
                    />
                  </label>

                  <label
                    title="Import .vmd motion, .zip bundle, or select .vmd + audio together"
                    className="min-h-[46px] px-2.5 py-2 rounded-xl bg-[#05070c]/15 hover:bg-rose-500/15 border border-rose-400/35 flex items-center justify-center gap-2 cursor-pointer text-xs font-semibold neon-pink text-center transition-colors"
                  >
                    <Video className="w-4 h-4 shrink-0" />
                    <span className="truncate">Import Motion + Audio</span>
                    <input
                      type="file"
                      multiple
                      accept=".vmd,.zip,.mp3,.wav,.ogg,.m4a,.aac,.flac"
                      onChange={(e) => {
                        if (e.target.files?.length) onUploadFiles(e.target.files);
                        e.target.value = '';
                      }}
                      className="sr-only"
                    />
                  </label>

                  <label className="min-h-[46px] px-2.5 py-2 rounded-xl bg-[#05070c]/15 hover:bg-amber-500/15 border border-amber-400/35 flex items-center justify-center gap-2 cursor-pointer text-xs font-semibold neon-amber text-center transition-colors">
                    <Music className="w-4 h-4 shrink-0" />
                    <span className="truncate">Import Audio (.mp3)</span>
                    <input
                      type="file"
                      accept=".mp3,.wav,.ogg,.m4a,.aac"
                      onChange={(e) => {
                        if (e.target.files?.length) onUploadFiles(e.target.files);
                        e.target.value = '';
                      }}
                      className="sr-only"
                    />
                  </label>
                </div>

                {/* Built-In Studio Models + Quick +Add */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-2 bg-[#05070c]/15 p-3 rounded-xl border border-white/15">
                    <div className="text-xs font-medium neon-cyan">Built-In Studio Models</div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="flex gap-1">
                        <button
                          onClick={() => onSelectBuiltinModel('aria_idol')}
                          className={`flex-1 min-h-[38px] px-2.5 rounded-lg text-xs font-semibold text-left truncate border transition-colors ${
                            activeBuiltinModel === 'aria_idol'
                              ? 'bg-cyan-500/20 border-cyan-400/60 neon-cyan'
                              : 'bg-[#05070c]/15 border-white/15 neon-ui hover:border-cyan-400/35'
                          }`}
                        >
                          Aria
                        </button>
                        <button
                          onClick={() => onAddBuiltinModel('aria_idol')}
                          title="Add another Aria to stage"
                          className="min-h-[38px] px-2 rounded-lg bg-rose-500/15 border border-rose-400/40 neon-pink text-xs font-semibold flex items-center gap-0.5 shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add</span>
                        </button>
                      </div>

                      <div className="flex gap-1">
                        <button
                          onClick={() => onSelectBuiltinModel('luna_cyber')}
                          className={`flex-1 min-h-[38px] px-2.5 rounded-lg text-xs font-semibold text-left truncate border transition-colors ${
                            activeBuiltinModel === 'luna_cyber'
                              ? 'bg-cyan-500/20 border-cyan-400/60 neon-cyan'
                              : 'bg-[#05070c]/15 border-white/15 neon-ui hover:border-cyan-400/35'
                          }`}
                        >
                          Luna
                        </button>
                        <button
                          onClick={() => onAddBuiltinModel('luna_cyber')}
                          title="Add Luna to stage"
                          className="min-h-[38px] px-2 rounded-lg bg-rose-500/15 border border-rose-400/40 neon-pink text-xs font-semibold flex items-center gap-0.5 shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 bg-[#05070c]/15 p-3 rounded-xl border border-white/15">
                    <div className="flex items-center justify-between text-xs neon-pink">
                      <span className="truncate">
                        Motion: {activeVMD ? translateMMDName(activeVMD.name, 'Motion') : 'None'}
                      </span>
                      {activeVMD && (
                        <button onClick={onClearVMD} className="neon-pink underline shrink-0 ml-2">
                          Stop
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        onClick={() => onSelectBuiltinVMD('model_walk')}
                        className={`min-h-[38px] px-2 rounded-lg text-xs font-medium truncate border ${
                          activeVMD?.id === 'builtin_model_walk'
                            ? 'bg-rose-500/20 border-rose-400/60 neon-pink'
                            : 'bg-[#05070c]/15 border-white/15 neon-ui hover:border-rose-400/35'
                        }`}
                      >
                        Model Walk
                      </button>
                      <button
                        onClick={() => onSelectBuiltinVMD('twerk')}
                        className={`min-h-[38px] px-2 rounded-lg text-xs font-medium truncate border ${
                          activeVMD?.id === 'builtin_twerk'
                            ? 'bg-rose-500/20 border-rose-400/60 neon-pink'
                            : 'bg-[#05070c]/15 border-white/15 neon-ui hover:border-rose-400/35'
                        }`}
                      >
                        Twerk
                      </button>
                    </div>
                  </div>
                </div>

                {/* Active Stage Cast List */}
                {cast.length > 0 && (
                  <div className="bg-[#05070c]/15 p-2.5 rounded-xl border border-white/15 space-y-1.5">
                    <div className="text-[11px] font-medium neon-cyan">Models Currently on Stage</div>
                    <div className="flex flex-wrap gap-1.5">
                      {cast.map((c, idx) => {
                        const isSelected = c.id === activeCharacterId;
                        return (
                          <div
                            key={c.id}
                            className={`flex items-center gap-1 rounded-lg border px-2 py-1 ${
                              isSelected
                                ? 'bg-cyan-500/20 border-cyan-400/60'
                                : 'bg-[#05070c]/15 border-white/15'
                            }`}
                          >
                            <button
                              onClick={() => onSelectCharacter(c.id)}
                              className={`text-xs font-medium truncate max-w-[140px] ${
                                isSelected ? 'neon-cyan' : 'neon-ui'
                              }`}
                            >
                              #{idx + 1} {c.name}
                            </button>
                            {cast.length > 1 && (
                              <button
                                onClick={() => onRemoveCharacter(c.id)}
                                aria-label={`Remove ${c.name}`}
                                className="p-0.5 neon-pink hover:opacity-100 opacity-80"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 bg-[#05070c]/15 px-3 py-2 rounded-xl border border-white/15">
                  <div className="flex items-center gap-2 min-w-0">
                    <Music className="w-4 h-4 neon-cyan shrink-0" />
                    <span className="text-xs neon-ui truncate">
                      {audioTrack ? `Audio: ${audioTrack.name}` : 'Audio: Offline Studio Beat'}
                    </span>
                    {audioTrack && (
                      <button
                        type="button"
                        onClick={onClearAudio}
                        className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 hover:bg-rose-500/20 border border-white/15 neon-pink shrink-0"
                        title="Switch back to Offline Studio Beat"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] neon-cyan">Vol</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={audioVolume}
                      onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
                      className="studio-slider w-24"
                    />
                  </div>
                </div>

                {importStatus && (
                  <div className="text-xs neon-cyan bg-[#05070c]/15 border border-cyan-400/35 rounded-lg px-3 py-2">
                    {importStatus}
                  </div>
                )}

                {cachedAssets.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium neon-cyan">Offline Saved Library (Instant Load)</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {cachedAssets.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 bg-[#05070c]/15 px-3 py-2 rounded-lg border border-white/15"
                        >
                          <button
                            onClick={() => onLoadCachedAsset(item)}
                            className="flex-1 text-left min-w-0"
                          >
                            <div className="text-xs font-medium neon-ui truncate">
                              {translateMMDName(item.name, item.kind)}
                            </div>
                            <div className="text-[11px] neon-cyan opacity-80 font-mono-tabular">
                              {item.kind.toUpperCase()} · {(item.sizeBytes / (1024 * 1024)).toFixed(2)} MB
                            </div>
                          </button>
                          <button
                            onClick={() => onDeleteCachedAsset(item.id)}
                            aria-label={`Delete ${item.name}`}
                            className="min-w-[36px] min-h-[36px] flex items-center justify-center neon-pink"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: REORGANIZED JIGGLE PHYSICS */}
            {(activeTab === 'physics' || visitedTabs.physics) && (
              <div className={activeTab === 'physics' ? 'space-y-3' : 'hidden'}>
                {/* 1. Engine Switcher + On/Off */}
                <div className="bg-[#05070c]/25 p-3 rounded-xl border border-purple-400/30 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-fuchsia-400 shrink-0" />
                      <div>
                        <div className="text-xs font-bold text-white">Physics Engine</div>
                        <div className="text-[11px] text-white/60">
                          {jellyConfig.engineMode === 'zzz_impact'
                            ? 'Zenless Zone Zero: 2D squash & stretch principles, asymmetric tight-fabric resistance, and snappy 1.5-cycle athletic settle.'
                            : jellyConfig.engineMode === 'experiment_v2'
                            ? 'Physics 2 uses dual-harmonic jelly waves & dance whip for both Boobs and Ass.'
                            : 'Classic single-spring bounce physics.'}
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={() => onJellyChange({ ...jellyConfig, enabled: !jellyConfig.enabled })}
                      className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold border ${
                        jellyConfig.enabled
                          ? 'bg-cyan-500/20 border-cyan-400/60 neon-cyan'
                          : 'bg-[#05070c]/15 border-white/15 neon-ui opacity-70'
                      }`}
                    >
                      {jellyConfig.enabled ? 'Physics: ON' : 'Physics: OFF'}
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 p-1 bg-black/40 rounded-lg border border-white/10">
                    <button
                      onClick={() => onJellyChange({ ...jellyConfig, engineMode: 'classic' })}
                      className={`min-h-[34px] px-2 rounded-md text-[11px] font-semibold transition-colors ${
                        jellyConfig.engineMode === 'classic'
                          ? 'bg-cyan-500/25 border border-cyan-400 text-cyan-300 shadow-sm'
                          : 'text-white/60 hover:text-white'
                      }`}
                    >
                      Classic Spring
                    </button>
                    <button
                      onClick={() => onJellyChange({ ...jellyConfig, engineMode: 'experiment_v2' })}
                      className={`min-h-[34px] px-2 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
                        jellyConfig.engineMode === 'experiment_v2'
                          ? 'bg-gradient-to-r from-fuchsia-600/35 to-rose-600/35 border border-fuchsia-400 text-fuchsia-200 shadow-sm'
                          : 'text-white/60 hover:text-white'
                      }`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-fuchsia-400 inline-block shrink-0" />
                      <span className="truncate">Physics 2: Jelly</span>
                    </button>
                    <button
                      onClick={() => onJellyChange({ ...jellyConfig, engineMode: 'zzz_impact' })}
                      className={`min-h-[34px] px-2 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
                        jellyConfig.engineMode === 'zzz_impact'
                          ? 'bg-gradient-to-r from-amber-500/35 to-orange-600/35 border border-amber-400 text-amber-200 shadow-sm'
                          : 'text-white/60 hover:text-white'
                      }`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-400 inline-block shrink-0" />
                      <span className="truncate">⚡ ZZZ: Impact</span>
                    </button>
                  </div>
                </div>

                {/* 2. Quick Presets & Bounce Tests */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[#05070c]/15 p-2.5 rounded-xl border border-white/10">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-semibold text-white/60 mr-1">Presets:</span>
                    <button
                      onClick={() =>
                        onJellyChange({
                          ...jellyConfig,
                          enabled: true,
                          engineMode: 'zzz_impact',
                          chestFrequency: 4.40,
                          chestDamping: 0.20,
                          chestAmplitude: 2.10,
                          chestSoftness: 1.25,
                          hipFrequency: 2.30,
                          hipDamping: 0.19,
                          hipAmplitude: 2.05,
                          hipSoftness: 1.20,
                          thighAmplitude: 1.15,
                          centrifugalWhip: 1.40,
                          gravity: 0.70,
                        })
                      }
                      className="min-h-[32px] px-2.5 rounded-lg bg-gradient-to-r from-amber-500/25 to-orange-500/25 border border-amber-400/60 text-amber-200 text-xs font-semibold shadow-sm"
                    >
                      ⚡ ZZZ Athletic
                    </button>
                    <button
                      onClick={() =>
                        onJellyChange({
                          ...jellyConfig,
                          enabled: true,
                          engineMode: 'experiment_v2',
                          chestFrequency: 4.70,
                          chestDamping: 0.135,
                          chestAmplitude: 2.30,
                          chestSoftness: 1.65,
                          hipFrequency: 1.80,
                          hipDamping: 0.125,
                          hipAmplitude: 2.40,
                          hipSoftness: 1.65,
                          thighAmplitude: 1.20,
                          centrifugalWhip: 1.35,
                          gravity: 0.72,
                        })
                      }
                      className="min-h-[32px] px-2.5 rounded-lg bg-fuchsia-500/20 border border-fuchsia-400/50 text-fuchsia-200 text-xs font-semibold"
                    >
                      ✨ Voluptuous Jelly
                    </button>
                    <button
                      onClick={() =>
                        onJellyChange({
                          ...jellyConfig,
                          enabled: true,
                          engineMode: 'experiment_v2',
                          chestFrequency: 1.75,
                          chestDamping: 0.15,
                          chestAmplitude: 1.25,
                          chestSoftness: 1.45,
                          hipFrequency: 2.00,
                          hipDamping: 0.13,
                          hipAmplitude: 2.00,
                          hipSoftness: 1.50,
                          thighAmplitude: 1.10,
                          centrifugalWhip: 1.25,
                          gravity: 0.68,
                        })
                      }
                      className="min-h-[32px] px-2.5 rounded-lg bg-rose-500/15 border border-rose-400/45 neon-pink text-xs font-semibold"
                    >
                      Dance Rhythm
                    </button>
                    <button
                      onClick={() =>
                        onJellyChange({
                          ...jellyConfig,
                          enabled: true,
                          chestFrequency: 2.65,
                          chestDamping: 0.24,
                          chestAmplitude: 0.85,
                          chestSoftness: 0.85,
                          hipFrequency: 2.75,
                          hipDamping: 0.22,
                          hipAmplitude: 1.15,
                          hipSoftness: 0.90,
                          thighAmplitude: 0.85,
                          centrifugalWhip: 0.80,
                          gravity: 0.50,
                        })
                      }
                      className="min-h-[32px] px-2.5 rounded-lg bg-[#05070c]/15 border border-white/15 neon-ui text-xs font-medium hover:border-cyan-400/40"
                    >
                      Firm / Sport
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      onClick={() => onTriggerImpulse('chest')}
                      className="min-h-[32px] px-2.5 rounded-lg bg-[#05070c]/15 border border-cyan-400/35 text-xs font-medium neon-cyan"
                    >
                      Test Boobs
                    </button>
                    <button
                      onClick={() => onTriggerImpulse('hips')}
                      className="min-h-[32px] px-2.5 rounded-lg bg-[#05070c]/15 border border-rose-400/35 text-xs font-medium neon-pink"
                    >
                      Test Ass
                    </button>
                    <button
                      onClick={() => onTriggerImpulse('thigh_l')}
                      className="min-h-[32px] px-2.5 rounded-lg bg-[#05070c]/15 border border-amber-400/35 text-xs font-medium neon-amber"
                    >
                      Test Thighs
                    </button>
                    <button
                      onClick={() => onTriggerImpulse('belly')}
                      className="min-h-[32px] px-2.5 rounded-lg bg-[#05070c]/15 border border-white/20 text-xs font-medium neon-ui"
                    >
                      Test Belly
                    </button>
                  </div>
                </div>

                {/* 2b. Per-Body-Part Jiggle Settings (Add / Remove per part) */}
                <div className="bg-[#05070c]/15 p-3 rounded-xl border border-cyan-400/25 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold neon-cyan">Body Part Jiggle (Add / Remove)</div>
                      <div className="text-[11px] text-white/60">
                        Tap a body part to poke, or hold on the model &amp; move left/right to trigger live jelly jiggle.
                      </div>
                    </div>
                    <button
                      onClick={() =>
                        onJellyChange({
                          ...jellyConfig,
                          parts: {
                            boobs: true,
                            ass: true,
                            thighs: true,
                            belly: true,
                            arms: true,
                            hair: true,
                            skirt: true,
                            head: true,
                          },
                        })
                      }
                      className="min-h-[28px] px-2.5 rounded-lg bg-cyan-500/15 border border-cyan-400/40 text-[11px] font-semibold neon-cyan shrink-0"
                    >
                      Enable All
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {(
                      [
                        { key: 'boobs', label: 'Boobs', tag: 'Core', accent: 'rose' },
                        { key: 'ass', label: 'Ass / Glutes', tag: 'Core', accent: 'rose' },
                        { key: 'thighs', label: 'Thighs', tag: 'Flesh', accent: 'amber' },
                        { key: 'belly', label: 'Belly / Waist', tag: 'Soft', accent: 'cyan' },
                        { key: 'arms', label: 'Arms', tag: 'Limb', accent: 'cyan' },
                        { key: 'hair', label: 'Hair & Ribbons', tag: 'Bone', accent: 'cyan' },
                        { key: 'skirt', label: 'Skirt / Cloth', tag: 'Bone', accent: 'cyan' },
                        { key: 'head', label: 'Head Sway', tag: 'Bone', accent: 'cyan' },
                      ] as { key: keyof JigglePartToggles; label: string; tag: string; accent: 'rose' | 'amber' | 'cyan' }[]
                    ).map((item) => {
                      const partMap = jellyConfig.parts || DEFAULT_JIGGLE_PART_TOGGLES;
                      const isOn = partMap[item.key] !== false;
                      return (
                        <button
                          key={item.key}
                          onClick={() =>
                            onJellyChange({
                              ...jellyConfig,
                              parts: {
                                ...partMap,
                                [item.key]: !isOn,
                              },
                            })
                          }
                          className={`min-h-[38px] px-2.5 py-1.5 rounded-lg border text-left flex items-center justify-between gap-1.5 transition-colors ${
                            isOn
                              ? item.accent === 'rose'
                                ? 'bg-rose-500/15 border-rose-400/50 text-rose-100'
                                : item.accent === 'amber'
                                ? 'bg-amber-500/15 border-amber-400/50 text-amber-100'
                                : 'bg-cyan-500/15 border-cyan-400/50 text-cyan-100'
                              : 'bg-[#05070c]/20 border-white/10 text-white/45'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-[11px] font-semibold truncate">{item.label}</div>
                            <div className="text-[9px] opacity-65">{isOn ? `${item.tag} · ON` : `${item.tag} · OFF`}</div>
                          </div>
                          {isOn ? (
                            <Check className="w-3.5 h-3.5 shrink-0 text-cyan-300" />
                          ) : (
                            <Minus className="w-3.5 h-3.5 shrink-0 opacity-60" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Boobs & Ass Individual Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {/* BOOBS / CHEST */}
                  <div className={`bg-[#05070c]/15 p-3 rounded-xl border ${chestLocked ? 'border-cyan-400/20' : 'border-amber-400/60'} space-y-2.5`}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold neon-cyan">Boobs / Chest Physics</div>
                        <div className="text-[11px] text-white/60">
                          Slow, smooth gelatinous jelly jiggle with lush after-rebounds.
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => onTriggerImpulse('chest')}
                          className="min-h-[28px] px-2.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-[11px] font-semibold neon-cyan active:scale-95 transition-transform"
                        >
                          Test Jiggle
                        </button>
                        <button
                          onClick={() => setChestLocked((l) => !l)}
                          className={`min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1 ${
                            chestLocked
                              ? 'bg-cyan-500/15 border-cyan-400/40 neon-cyan'
                              : 'bg-amber-500/20 border-amber-400/60 neon-amber'
                          }`}
                        >
                          {chestLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                          <span>{chestLocked ? 'Locked' : 'Unlocked'}</span>
                        </button>
                      </div>
                    </div>

                    <div className={`space-y-2.5 ${chestLocked ? 'pointer-events-none opacity-65' : ''}`}>
                      <SliderRow
                        label="Bounce Gain"
                        description="How strongly boobs bounce & swing on every move."
                        value={jellyConfig.chestAmplitude}
                        min={0.2}
                        max={2.4}
                        step={0.05}
                        unit="x"
                        locked={chestLocked}
                        testAction={{
                          label: 'Test Jiggle',
                          onClick: () => onTriggerImpulse('chest'),
                        }}
                        onChange={(v) => onJellyChange({ ...jellyConfig, chestAmplitude: v })}
                      />
                      <SliderRow
                        label="Spring Speed"
                        description="Lower Hz = slow heavy wobble. Higher Hz = fast snappy bounce."
                        value={jellyConfig.chestFrequency}
                        min={1.1}
                        max={6.0}
                        step={0.05}
                        unit=" Hz"
                        locked={chestLocked}
                        onChange={(v) => onJellyChange({ ...jellyConfig, chestFrequency: v })}
                      />
                      <SliderRow
                        label="Damping (After-Jiggle)"
                        description="Lower = keeps wobbling longer after stopping."
                        value={jellyConfig.chestDamping}
                        min={0.04}
                        max={0.7}
                        step={0.01}
                        locked={chestLocked}
                        onChange={(v) => onJellyChange({ ...jellyConfig, chestDamping: v })}
                      />
                      {(jellyConfig.engineMode === 'experiment_v2' || jellyConfig.engineMode === 'zzz_impact') && (
                        <SliderRow
                          label="Jelly Ripple Softness"
                          description="Extra secondary soft-flesh wave & beat snap."
                          value={jellyConfig.chestSoftness ?? jellyConfig.jellySoftness ?? 1.35}
                          min={0.2}
                          max={2.5}
                          step={0.05}
                          unit="x"
                          locked={chestLocked}
                          onChange={(v) => onJellyChange({ ...jellyConfig, chestSoftness: v })}
                        />
                      )}
                    </div>
                  </div>

                  {/* ASS / GLUTES */}
                  <div className={`bg-[#05070c]/15 p-3 rounded-xl border ${hipLocked ? 'border-rose-400/20' : 'border-amber-400/60'} space-y-2.5`}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold neon-pink">Ass / Glutes Physics</div>
                        <div className="text-[11px] text-white/60">
                          Alternating Left-Up / Right-Down walk stride + twerk cheek ripple.
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => onTriggerImpulse('hips')}
                          className="min-h-[28px] px-2.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/50 text-[11px] font-semibold neon-pink active:scale-95 transition-transform"
                        >
                          Test Jiggle
                        </button>
                        <button
                          onClick={() => setHipLocked((l) => !l)}
                          className={`min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1 ${
                            hipLocked
                              ? 'bg-rose-500/15 border-rose-400/40 neon-pink'
                              : 'bg-amber-500/20 border-amber-400/60 neon-amber'
                          }`}
                        >
                          {hipLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                          <span>{hipLocked ? 'Locked' : 'Unlocked'}</span>
                        </button>
                      </div>
                    </div>

                    <div className={`space-y-2.5 ${hipLocked ? 'pointer-events-none opacity-65' : ''}`}>
                      <SliderRow
                        label="Bounce Gain"
                        description="How strongly cheeks bounce & alternate on walks/impacts."
                        value={jellyConfig.hipAmplitude}
                        min={0.2}
                        max={2.4}
                        step={0.05}
                        unit="x"
                        rose
                        locked={hipLocked}
                        testAction={{
                          label: 'Test Jiggle',
                          onClick: () => onTriggerImpulse('hips'),
                        }}
                        onChange={(v) => onJellyChange({ ...jellyConfig, hipAmplitude: v })}
                      />
                      <SliderRow
                        label="Spring Speed"
                        description="Lower Hz = slow heavy wobble. Higher Hz = fast snappy bounce."
                        value={jellyConfig.hipFrequency}
                        min={1.1}
                        max={6.0}
                        step={0.05}
                        unit=" Hz"
                        rose
                        locked={hipLocked}
                        onChange={(v) => onJellyChange({ ...jellyConfig, hipFrequency: v })}
                      />
                      <SliderRow
                        label="Damping (After-Jiggle)"
                        description="Lower = keeps wobbling longer after stopping."
                        value={jellyConfig.hipDamping}
                        min={0.04}
                        max={0.7}
                        step={0.01}
                        rose
                        locked={hipLocked}
                        onChange={(v) => onJellyChange({ ...jellyConfig, hipDamping: v })}
                      />
                      {(jellyConfig.engineMode === 'experiment_v2' || jellyConfig.engineMode === 'zzz_impact') && (
                        <SliderRow
                          label="Jelly Ripple Softness"
                          description="Extra secondary soft-flesh wave & beat snap."
                          value={jellyConfig.hipSoftness ?? jellyConfig.jellySoftness ?? 1.35}
                          min={0.2}
                          max={2.5}
                          step={0.05}
                          unit="x"
                          rose
                          locked={hipLocked}
                          onChange={(v) => onJellyChange({ ...jellyConfig, hipSoftness: v })}
                        />
                      )}
                    </div>
                  </div>
                </div>

                {/* 4. Global Dance Whip, Thighs, Gravity & Hair/Skirt Sway */}
                <div className={`bg-[#05070c]/15 p-3 rounded-xl border ${swayLocked ? 'border-white/15' : 'border-amber-400/60'} space-y-2.5`}>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold neon-ui">Thighs, Global Dynamics, Gravity &amp; Sway</div>
                      <div className="text-[11px] text-white/60">
                        Controls thigh flesh bounce, spin whip, gravity sag, and hair/skirt inertia.
                      </div>
                    </div>
                    <button
                      onClick={() => setSwayLocked((l) => !l)}
                      className={`min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1 shrink-0 ${
                        swayLocked
                          ? 'bg-cyan-500/15 border-cyan-400/40 neon-cyan'
                          : 'bg-amber-500/20 border-amber-400/60 neon-amber'
                      }`}
                    >
                      {swayLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                      <span>{swayLocked ? 'Locked' : 'Unlocked'}</span>
                    </button>
                  </div>

                  <div className={`grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 ${swayLocked ? 'pointer-events-none opacity-65' : ''}`}>
                    <SliderRow
                      label="Thigh Flesh Bounce"
                      description="Soft outer/inner thigh jiggle on footsteps."
                      value={jellyConfig.thighAmplitude ?? 1.15}
                      min={0.2}
                      max={2.4}
                      step={0.05}
                      unit="x"
                      rose
                      locked={swayLocked}
                      onChange={(v) => onJellyChange({ ...jellyConfig, thighAmplitude: v })}
                    />
                    {(jellyConfig.engineMode === 'experiment_v2' || jellyConfig.engineMode === 'zzz_impact') && (
                      <SliderRow
                        label="Centrifugal Dance Whip"
                        description="Outward fling when spinning or grinding hips."
                        value={jellyConfig.centrifugalWhip ?? 1.25}
                        min={0.0}
                        max={2.5}
                        step={0.05}
                        unit="x"
                        rose
                        locked={swayLocked}
                        onChange={(v) => onJellyChange({ ...jellyConfig, centrifugalWhip: v })}
                      />
                    )}
                    <SliderRow
                      label="Gravity Sag"
                      description="Natural downward weight pull on soft tissue."
                      value={jellyConfig.gravity}
                      min={0}
                      max={1.5}
                      step={0.05}
                      unit="x"
                      locked={swayLocked}
                      onChange={(v) => onJellyChange({ ...jellyConfig, gravity: v })}
                    />
                    <SliderRow
                      label="Hair &amp; Skirt Sway"
                      description="Secondary inertia swing on hair, ribbons &amp; skirt."
                      value={jellyConfig.hairSkirtSway}
                      min={0}
                      max={2.0}
                      step={0.05}
                      unit="x"
                      locked={swayLocked}
                      onChange={(v) => onJellyChange({ ...jellyConfig, hairSkirtSway: v })}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: 4 DEDICATED SHADERS (EACH WITH INDEPENDENT SETTINGS) & STAGE */}
            {(activeTab === 'shaders' || visitedTabs.shaders) && (
              <div className={activeTab === 'shaders' ? 'space-y-3' : 'hidden'}>
                {/* 4 Shader Presets Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {SHADER_PRESETS.map((preset) => {
                    const isSelected = shaderId === preset.id;
                    const isCustom = customizedShaders[preset.id];
                    return (
                      <button
                        key={preset.id}
                        onClick={() => onSelectShader(preset.id)}
                        className={`p-2.5 rounded-xl text-left border transition-colors flex flex-col justify-between gap-1.5 ${
                          isSelected
                            ? 'bg-gradient-to-br from-cyan-500/20 to-blue-600/25 border-cyan-400 shadow-md ring-1 ring-cyan-400/50'
                            : 'bg-[#05070c]/20 border-white/10 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: preset.swatch }}
                            />
                            <span className={`text-xs font-bold truncate ${isSelected ? 'text-cyan-200' : 'text-white'}`}>
                              {preset.name}
                            </span>
                          </div>
                          {isSelected && (
                            <Check className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                          )}
                        </div>
                        <div className="flex items-center gap-1 flex-wrap">
                          <span
                            className={`text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded font-bold ${
                              preset.id === 'metallic'
                                ? 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                                : preset.id === 'toon'
                                ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                                : preset.id === 'simple_anime'
                                ? 'bg-pink-500/20 text-pink-300 border border-pink-400/30'
                                : 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/30'
                            }`}
                          >
                            {preset.badge}
                          </span>
                          {isCustom && (
                            <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded font-bold bg-rose-500/20 text-rose-300 border border-rose-400/35">
                              User
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-white/60 leading-snug line-clamp-2">
                          {preset.summary}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Per-Shader Independent Settings (Locked by default to prevent accidental scroll edits) */}
                <div className={`bg-[#05070c]/15 p-3 rounded-xl border ${shaderControlsLocked ? 'border-white/15' : 'border-amber-400/60'} space-y-2.5`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-cyan-200">
                          {SHADER_PRESETS.find((s) => s.id === shaderId)?.name} Settings
                        </span>
                        {customDefaultShaders[shaderId] ? (
                          <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/35">
                            Active Default
                          </span>
                        ) : (
                          <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-400/35">
                            Factory Default
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-white/60">
                        {customDefaultShaders[shaderId]
                          ? 'Values automatically saved as default & baked into FreeWebToAPK source exports.'
                          : 'Adjust sliders to customize. User values automatically replace defaults.'}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                      <button
                        onClick={() => setShaderControlsLocked((l) => !l)}
                        className={`min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1 ${
                          shaderControlsLocked
                            ? 'bg-cyan-500/15 border-cyan-400/40 neon-cyan'
                            : 'bg-amber-500/20 border-amber-400/60 neon-amber'
                        }`}
                      >
                        {shaderControlsLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                        <span>{shaderControlsLocked ? 'Locked' : 'Unlocked'}</span>
                      </button>
                      <button
                        onClick={() => onResetShader(shaderId)}
                        className="min-h-[28px] px-2 rounded-lg border text-[11px] font-semibold shrink-0 flex items-center gap-1 bg-[#05070c]/20 border-white/15 hover:border-cyan-400/45 neon-cyan"
                        title="Restore original factory shader preset values"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Factory Reset</span>
                      </button>
                      {customDefaultShaders[shaderId] && (
                        <button
                          onClick={() => onRestoreFactoryShader(shaderId)}
                          className="min-h-[28px] px-2 rounded-lg border text-[10px] font-semibold shrink-0 bg-[#05070c]/25 border-white/15 hover:border-rose-400/45 text-white/70 hover:text-rose-200"
                          title="Restore original built-in factory default values"
                        >
                          Factory
                        </button>
                      )}
                    </div>
                  </div>

                  <div className={`grid grid-cols-1 md:grid-cols-2 gap-3 ${shaderControlsLocked ? 'pointer-events-none opacity-65' : ''}`}>
                    {/* Left Column: Shader-Specific Core Parameters */}
                    <div className="space-y-2">
                      {shaderId === 'metallic' && (
                        <>
                          <SliderRow
                            label="Metallic Reflectivity"
                            description="Controls chrome mirror response and metallic tint."
                            value={shaderParams.metallic}
                            min={0}
                            max={1.0}
                            step={0.02}
                            locked={shaderControlsLocked}
                            onChange={(v) => onShaderChange(shaderId, { ...shaderParams, metallic: v })}
                          />
                          <SliderRow
                            label="Surface Gloss"
                            description="Smoothness of metal highlights and environment sheen."
                            value={shaderParams.glossiness}
                            min={0}
                            max={1.0}
                            step={0.02}
                            locked={shaderControlsLocked}
                            onChange={(v) => onShaderChange(shaderId, { ...shaderParams, glossiness: v })}
                          />
                          <SliderRow
                            label="Specular Strength"
                            description="Brightness of GGX metallic reflections."
                            value={shaderParams.specularIntensity}
                            min={0.2}
                            max={2.2}
                            step={0.05}
                            locked={shaderControlsLocked}
                            onChange={(v) => onShaderChange(shaderId, { ...shaderParams, specularIntensity: v })}
                          />
                          <SliderRow
                            label="Fresnel Rim"
                            description="Edge reflectivity along silhouette angles."
                            value={shaderParams.rimIntensity}
                            min={0}
                            max={1.5}
                            step={0.02}
                            locked={shaderControlsLocked}
                            onChange={(v) => onShaderChange(shaderId, { ...shaderParams, rimIntensity: v })}
                          />
                        </>
                      )}

                      {shaderId === 'toon' && (
                        <>
                          <SliderRow
                            label="Cel Shade Bands"
                            description="Number of discrete anime cel shading steps."
                            value={shaderParams.toonSteps}
                            min={2}
                            max={5}
                            step={1}
                            locked={shaderControlsLocked}
                            onChange={(v) => onShaderChange(shaderId, { ...shaderParams, toonSteps: v })}
                          />
                          <SliderRow
                            label="Band Edge Softness"
                            description="Sharp ink cut vs feathered transition between cel bands."
                            value={shaderParams.toonSoftness}
                            min={0.01}
                            max={0.25}
                            step={0.01}
                            locked={shaderControlsLocked}
                            onChange={(v) => onShaderChange(shaderId, { ...shaderParams, toonSoftness: v })}
                          />
                          <SliderRow
                            label="Shadow Depth"
                            description="Richness of shaded cel zones."
                            value={shaderParams.shadowDepth}
                            min={0.5}
                            max={2.0}
                            step={0.05}
                            locked={shaderControlsLocked}
                            onChange={(v) => onShaderChange(shaderId, { ...shaderParams, shadowDepth: v })}
                          />
                          <SliderRow
                            label="Specular Cut Gloss"
                            description="Tightness of stylized cel specular shape."
                            value={shaderParams.glossiness}
                            min={0}
                            max={1.0}
                            step={0.02}
                            locked={shaderControlsLocked}
                            onChange={(v) => onShaderChange(shaderId, { ...shaderParams, glossiness: v })}
                          />
                          <SliderRow
                            label="Specular Strength"
                            description="Brightness of cel specular cut."
                            value={shaderParams.specularIntensity}
                            min={0}
                            max={2.0}
                            step={0.05}
                            locked={shaderControlsLocked}
                            onChange={(v) => onShaderChange(shaderId, { ...shaderParams, specularIntensity: v })}
                          />
                        </>
                      )}

                      {shaderId === 'simple_anime' && (
                        <>
                          <SliderRow
                            label="Warm Skin & Fill"
                            description="Soft warm blush shadow lift for clean anime skin."
                            value={shaderParams.animeWarmth}
                            min={0}
                            max={1.5}
                            step={0.05}
                            rose
                            locked={shaderControlsLocked}
                            onChange={(v) => onShaderChange(shaderId, { ...shaderParams, animeWarmth: v })}
                          />
                          <SliderRow
                            label="Anime Hair / Cloth Specular"
                            description="Anisotropic anime sheen ribbon along hair & fabric."
                            value={shaderParams.animeHairSpec}
                            min={0}
                            max={1.8}
                            step={0.05}
                            locked={shaderControlsLocked}
                            onChange={(v) => onShaderChange(shaderId, { ...shaderParams, animeHairSpec: v })}
                          />
                          <SliderRow
                            label="Highlight Gloss"
                            description="Focus width of the anime highlight arc."
                            value={shaderParams.glossiness}
                            min={0}
                            max={1.0}
                            step={0.02}
                            locked={shaderControlsLocked}
                            onChange={(v) => onShaderChange(shaderId, { ...shaderParams, glossiness: v })}
                          />
                          <SliderRow
                            label="Specular Strength"
                            description="Overall intensity of anime highlight sheen."
                            value={shaderParams.specularIntensity}
                            min={0}
                            max={2.0}
                            step={0.05}
                            locked={shaderControlsLocked}
                            onChange={(v) => onShaderChange(shaderId, { ...shaderParams, specularIntensity: v })}
                          />
                        </>
                      )}

                      {shaderId === 'dlss5' && (
                        <>
                          <SliderRow
                            label="DLSS5 Edge Sharpness"
                            description="Micro-detail texture & edge reconstruction crispness."
                            value={shaderParams.dlssSharpness}
                            min={0}
                            max={1.5}
                            step={0.05}
                            locked={shaderControlsLocked}
                            onChange={(v) => onShaderChange(shaderId, { ...shaderParams, dlssSharpness: v })}
                          />
                          <SliderRow
                            label="Neural Micro-Clarity"
                            description="Enhances local surface curvature and fine relief."
                            value={shaderParams.dlssClarity}
                            min={0}
                            max={1.5}
                            step={0.05}
                            locked={shaderControlsLocked}
                            onChange={(v) => onShaderChange(shaderId, { ...shaderParams, dlssClarity: v })}
                          />
                          <SliderRow
                            label="Dermal Skin Glow"
                            description="Subtle warm light scatter along skin shadow edges."
                            value={shaderParams.dlssSkinGlow}
                            min={0}
                            max={1.5}
                            step={0.05}
                            rose
                            locked={shaderControlsLocked}
                            onChange={(v) => onShaderChange(shaderId, { ...shaderParams, dlssSkinGlow: v })}
                          />
                          <SliderRow
                            label="Polish Gloss"
                            description="Dual-lobe specular crispness on skin and outfit."
                            value={shaderParams.glossiness}
                            min={0}
                            max={1.0}
                            step={0.02}
                            locked={shaderControlsLocked}
                            onChange={(v) => onShaderChange(shaderId, { ...shaderParams, glossiness: v })}
                          />
                          <SliderRow
                            label="Specular Strength"
                            description="Intensity of micro-surface glints & highlights."
                            value={shaderParams.specularIntensity}
                            min={0.2}
                            max={2.0}
                            step={0.05}
                            locked={shaderControlsLocked}
                            onChange={(v) => onShaderChange(shaderId, { ...shaderParams, specularIntensity: v })}
                          />
                        </>
                      )}
                    </div>

                    {/* Right Column: Rim, Color & Key Light Controls */}
                    <div className="space-y-2">
                      {shaderId !== 'metallic' && (
                        <SliderRow
                          label={
                            shaderId === 'toon'
                              ? 'Ink Rim Edge'
                              : shaderId === 'simple_anime'
                              ? 'Soft Rim Halo'
                              : 'Crisp Rim'
                          }
                          description="Silhouette separation & edge rim glow."
                          value={shaderParams.rimIntensity}
                          min={0}
                          max={1.5}
                          step={0.02}
                          locked={shaderControlsLocked}
                          onChange={(v) => onShaderChange(shaderId, { ...shaderParams, rimIntensity: v })}
                        />
                      )}

                      <SliderRow
                        label="Texture Saturation"
                        description="Natural color vibrance without clipping highlights."
                        value={shaderParams.saturation}
                        min={0.5}
                        max={2.2}
                        step={0.04}
                        locked={shaderControlsLocked}
                        onChange={(v) => onShaderChange(shaderId, { ...shaderParams, saturation: v })}
                      />

                      <SliderRow
                        label="Filmic Contrast"
                        description="Rich tonal shadow-to-highlight separation."
                        value={shaderParams.contrast}
                        min={0.8}
                        max={1.6}
                        step={0.02}
                        locked={shaderControlsLocked}
                        onChange={(v) => onShaderChange(shaderId, { ...shaderParams, contrast: v })}
                      />

                      <SliderRow
                        label="Light Angle (Azimuth)"
                        description="Rotates the key directional light around the character."
                        value={shaderParams.lightAzimuth}
                        min={-180}
                        max={180}
                        step={5}
                        unit="°"
                        locked={shaderControlsLocked}
                        onChange={(v) => onShaderChange(shaderId, { ...shaderParams, lightAzimuth: v })}
                      />
                    </div>
                  </div>

                  {/* Stage Backdrop Selector (always clickable) */}
                  <div className="flex items-center justify-between pt-1 border-t border-white/10">
                    <span className="text-xs neon-ui">Stage Backdrop</span>
                    <div className="flex items-center gap-1">
                      {(['obsidian', 'studio_grid', 'midnight_cyclorama', 'transparent_dark'] as StageBackdrop[]).map((b) => (
                        <button
                          key={b}
                          onClick={() => onBackdropChange(b)}
                          className={`px-2 py-1 rounded text-[11px] font-medium border ${
                            backdrop === b
                              ? 'bg-cyan-500/20 border-cyan-400/60 neon-cyan'
                              : 'bg-[#05070c]/15 border-white/15 neon-ui'
                          }`}
                        >
                          {b === 'obsidian' ? 'Dark' : b === 'studio_grid' ? 'Grid' : b === 'midnight_cyclorama' ? 'Night' : 'Alpha'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: MODEL EDITOR (SAVE CHANGES + CAST + PROPORTIONS + PARTS + 360° + POSE) */}
            {(activeTab === 'editor' || visitedTabs.editor) && (
              <div className={activeTab === 'editor' ? 'space-y-2.5' : 'hidden'}>
                {/* Save Changes on Models Bar */}
                <div className="bg-[#05070c]/20 p-2.5 rounded-xl border border-amber-400/30 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold neon-amber">
                      <Save className="w-3.5 h-3.5 shrink-0" />
                      <span>Model Save Changes</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        onClick={onSaveModelChanges}
                        className="min-h-[32px] px-3 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/60 neon-amber text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap"
                      >
                        <Save className="w-3 h-3" />
                        <span>Save Changes</span>
                      </button>
                      <button
                        onClick={onExportPMX}
                        className="min-h-[32px] px-3 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/60 neon-cyan text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap"
                        title="Export modified model as PMX / JSON package"
                      >
                        <Download className="w-3 h-3" />
                        <span>Export PMX</span>
                      </button>
                      {hasSavedForActive && (
                        <>
                          <button
                            onClick={() => onApplySavedChanges(activeSaveKey)}
                            className="min-h-[32px] px-2.5 rounded-lg bg-cyan-500/15 border border-cyan-400/50 neon-cyan text-[11px] font-semibold whitespace-nowrap"
                          >
                            Load Saved
                          </button>
                          <button
                            onClick={() => onDeleteSavedChanges(activeSaveKey)}
                            aria-label="Delete saved model changes"
                            className="min-h-[32px] px-2 rounded-lg bg-rose-500/15 border border-rose-400/45 neon-pink text-[11px]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="text-[11px] text-white/65">
                    {saveStatus ||
                      'Saves body proportions, removed/added clothes, bone pose, facial morphs, stage placement, physics & shader for this model.'}
                  </div>
                  {savedModels.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {savedModels.slice(0, 6).map((sv) => (
                        <div
                          key={sv.key}
                          className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#05070c]/20 border border-white/15 text-[10px]"
                        >
                          <button
                            onClick={() => onApplySavedChanges(sv.key)}
                            className="neon-cyan hover:underline truncate max-w-[120px]"
                            title="Apply saved preset to active model"
                          >
                            Apply: {sv.modelName}
                          </button>
                          <button
                            onClick={() => onDeleteSavedChanges(sv.key)}
                            aria-label={`Delete saved preset for ${sv.modelName}`}
                            className="neon-pink opacity-75 hover:opacity-100"
                          >
                            <Trash2 className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                {/* Multi-Model Cast Switcher & Add Model Bar */}
                <div className="bg-[#05070c]/15 p-2.5 rounded-xl border border-cyan-400/25 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold neon-cyan">
                      <Users className="w-3.5 h-3.5" />
                      <span>Stage Cast ({cast.length})</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        onClick={() => onAddBuiltinModel('aria_idol')}
                        className="min-h-[30px] px-2 rounded-lg bg-cyan-500/15 border border-cyan-400/40 neon-cyan text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap"
                      >
                        <Plus className="w-3 h-3" /> Aria
                      </button>
                      <button
                        onClick={() => onAddBuiltinModel('luna_cyber')}
                        className="min-h-[30px] px-2 rounded-lg bg-cyan-500/15 border border-cyan-400/40 neon-cyan text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap"
                      >
                        <Plus className="w-3 h-3" /> Luna
                      </button>
                      <label className="min-h-[30px] px-2 rounded-lg bg-rose-500/15 border border-rose-400/45 neon-pink text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap">
                        <Plus className="w-3 h-3" /> Add .PMX
                        <input
                          type="file"
                          multiple
                          accept=".pmx,.pmd,.zip,.png,.jpg,.jpeg,.webp,.bmp,.tga"
                          onChange={(e) => {
                            if (e.target.files?.length) onUploadExtraModelFiles(e.target.files);
                            e.target.value = '';
                          }}
                          className="sr-only"
                        />
                      </label>
                    </div>
                  </div>

                  {cast.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {cast.map((c, idx) => {
                        const active = c.id === activeCharacterId;
                        return (
                          <div
                            key={c.id}
                            className={`flex items-center gap-1 rounded-lg border px-2 py-1 ${
                              active
                                ? 'bg-cyan-500/20 border-cyan-400/60'
                                : 'bg-[#05070c]/15 border-white/15'
                            }`}
                          >
                            <button
                              onClick={() => onSelectCharacter(c.id)}
                              className={`text-xs font-medium truncate max-w-[130px] ${
                                active ? 'neon-cyan' : 'neon-ui'
                              }`}
                            >
                              #{idx + 1} {c.name}
                            </button>
                            {cast.length > 1 && (
                              <button
                                onClick={() => onRemoveCharacter(c.id)}
                                aria-label={`Remove ${c.name}`}
                                className="p-0.5 neon-pink"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Quick One-Tap Outfit Toggles (Skirt & Shirt) */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[#05070c]/15 p-2.5 rounded-xl border border-white/15">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      onClick={() => onTogglePartKeyword('skirt', !hasVisibleSkirt)}
                      disabled={skirtParts.length === 0}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold border flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                        skirtParts.length === 0
                          ? 'bg-[#05070c]/15 border-white/10 opacity-40 cursor-not-allowed'
                          : hasVisibleSkirt
                          ? 'bg-rose-500/15 border-rose-400/50 neon-pink hover:bg-rose-500/25'
                          : 'bg-cyan-500/15 border-cyan-400/50 neon-cyan hover:bg-cyan-500/25'
                      }`}
                    >
                      {hasVisibleSkirt ? <Minus className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                      <span>{hasVisibleSkirt ? 'Remove Skirt' : 'Add Skirt'}</span>
                    </button>

                    <button
                      onClick={() => onTogglePartKeyword('shirt', !hasVisibleShirt)}
                      disabled={shirtParts.length === 0}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold border flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                        shirtParts.length === 0
                          ? 'bg-[#05070c]/15 border-white/10 opacity-40 cursor-not-allowed'
                          : hasVisibleShirt
                          ? 'bg-rose-500/15 border-rose-400/50 neon-pink hover:bg-rose-500/25'
                          : 'bg-cyan-500/15 border-cyan-400/50 neon-cyan hover:bg-cyan-500/25'
                      }`}
                    >
                      {hasVisibleShirt ? <Minus className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                      <span>{hasVisibleShirt ? 'Remove Shirt' : 'Add Shirt'}</span>
                    </button>
                  </div>

                  <button
                    onClick={onRestoreAllParts}
                    className="min-h-[34px] px-3 rounded-lg bg-[#05070c]/15 border border-cyan-400/35 hover:border-cyan-400/60 text-xs font-medium neon-cyan whitespace-nowrap flex items-center gap-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Show All</span>
                  </button>
                </div>

                {/* Slide-Down 1: Body Shape (Boob Size, Ass Size, Thigh Size & Stage Position) */}
                <div className="bg-[#05070c]/15 rounded-xl border border-rose-400/25 overflow-hidden">
                  <button
                    onClick={() => toggleSection('shape')}
                    className="w-full min-h-[40px] px-3 py-2 flex items-center justify-between text-left hover:bg-rose-500/10 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold neon-pink">Body Shape (Boob · Ass · Thigh)</span>
                      <span className="font-mono-tabular text-[11px] neon-ui opacity-75">
                        {bodyProportions.boobSize.toFixed(2)}x / {bodyProportions.assSize.toFixed(2)}x / {bodyProportions.thighSize.toFixed(2)}x
                      </span>
                    </div>
                    {openSection === 'shape' ? (
                      <ChevronUp className="w-4 h-4 neon-pink" />
                    ) : (
                      <ChevronDown className="w-4 h-4 neon-pink" />
                    )}
                  </button>

                  {openSection === 'shape' && (
                    <div className="px-3 pb-3 pt-2 border-t border-white/10 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-white/60">
                          Unlock sliders to sculpt proportions or move model.
                        </span>
                        <button
                          onClick={() => setShapeLocked((l) => !l)}
                          className={`min-h-[26px] px-2.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1 shrink-0 ${
                            shapeLocked
                              ? 'bg-rose-500/15 border-rose-400/40 neon-pink'
                              : 'bg-amber-500/20 border-amber-400/60 neon-amber'
                          }`}
                        >
                          {shapeLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                          <span>{shapeLocked ? 'Locked' : 'Unlocked'}</span>
                        </button>
                      </div>

                      <div className={`grid grid-cols-1 md:grid-cols-3 gap-2.5 ${shapeLocked ? 'pointer-events-none opacity-65' : ''}`}>
                        <SliderRow
                          label="Boob Size"
                          value={bodyProportions.boobSize}
                          min={0.5}
                          max={2.2}
                          step={0.05}
                          unit="x"
                          rose
                          locked={shapeLocked}
                          onChange={(v) => onBodyProportionsChange({ ...bodyProportions, boobSize: v })}
                        />
                        <SliderRow
                          label="Ass Size"
                          value={bodyProportions.assSize}
                          min={0.5}
                          max={2.2}
                          step={0.05}
                          unit="x"
                          rose
                          locked={shapeLocked}
                          onChange={(v) => onBodyProportionsChange({ ...bodyProportions, assSize: v })}
                        />
                        <SliderRow
                          label="Thigh Size"
                          value={bodyProportions.thighSize}
                          min={0.5}
                          max={2.0}
                          step={0.05}
                          unit="x"
                          rose
                          locked={shapeLocked}
                          onChange={(v) => onBodyProportionsChange({ ...bodyProportions, thighSize: v })}
                        />
                      </div>

                      <div className={`grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-1 border-t border-white/10 ${shapeLocked ? 'pointer-events-none opacity-65' : ''}`}>
                        <SliderRow
                          label="Stage X"
                          value={characterTransform.posX}
                          min={-2.5}
                          max={2.5}
                          step={0.05}
                          unit="m"
                          locked={shapeLocked}
                          onChange={(v) =>
                            onCharacterTransformChange(v, characterTransform.posZ, characterTransform.rotationY)
                          }
                        />
                        <SliderRow
                          label="Stage Depth Z"
                          value={characterTransform.posZ}
                          min={-2.5}
                          max={2.5}
                          step={0.05}
                          unit="m"
                          locked={shapeLocked}
                          onChange={(v) =>
                            onCharacterTransformChange(characterTransform.posX, v, characterTransform.rotationY)
                          }
                        />
                        <SliderRow
                          label="Turn Angle"
                          value={Math.round((characterTransform.rotationY * 180) / Math.PI)}
                          min={-180}
                          max={180}
                          step={5}
                          unit="°"
                          locked={shapeLocked}
                          onChange={(deg) =>
                            onCharacterTransformChange(
                              characterTransform.posX,
                              characterTransform.posZ,
                              (deg * Math.PI) / 180
                            )
                          }
                        />
                      </div>

                      <div className="flex justify-end">
                        <button
                          onClick={() => onBodyProportionsChange({ ...DEFAULT_BODY_PROPORTIONS })}
                          className="min-h-[30px] px-2.5 rounded-lg bg-[#05070c]/15 border border-white/15 hover:border-rose-400/45 text-[11px] font-medium neon-pink flex items-center gap-1"
                        >
                          <RotateCcw className="w-3 h-3" /> Reset Proportions
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Slide-Down 2: Parts (Add / Remove) */}
                <div className="bg-[#05070c]/15 rounded-xl border border-white/15 overflow-hidden">
                  <button
                    onClick={() => toggleSection('parts')}
                    className="w-full min-h-[40px] px-3 py-2 flex items-center justify-between text-left hover:bg-cyan-500/10 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold neon-cyan">Parts (Add / Remove)</span>
                      <span className="font-mono-tabular text-[11px] neon-ui opacity-75">
                        {parts.filter((p) => p.visible).length}/{parts.length} active
                      </span>
                    </div>
                    {openSection === 'parts' ? (
                      <ChevronUp className="w-4 h-4 neon-cyan" />
                    ) : (
                      <ChevronDown className="w-4 h-4 neon-cyan" />
                    )}
                  </button>

                  {openSection === 'parts' && (
                    <div className="px-3 pb-3 pt-1 border-t border-white/10 space-y-1.5 max-h-48 overflow-y-auto studio-scroll">
                      {parts.length === 0 ? (
                        <div className="text-xs neon-ui opacity-70 py-2">No editable parts found on model.</div>
                      ) : (
                        parts.map((part) => (
                          <div
                            key={part.id}
                            className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#05070c]/15 border border-white/10"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`text-xs font-medium truncate ${
                                  part.visible ? 'neon-ui' : 'neon-ui opacity-45 line-through'
                                }`}
                              >
                                {part.name}
                              </span>
                              <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border border-cyan-400/25 neon-cyan shrink-0">
                                {part.category}
                              </span>
                            </div>

                            <button
                              onClick={() => onTogglePart(part.id, !part.visible)}
                              className={`min-h-[32px] min-w-[78px] px-2.5 rounded-lg text-xs font-semibold border flex items-center justify-center gap-1 shrink-0 transition-colors ${
                                part.visible
                                  ? 'bg-rose-500/15 border-rose-400/45 neon-pink hover:bg-rose-500/25'
                                  : 'bg-cyan-500/15 border-cyan-400/45 neon-cyan hover:bg-cyan-500/25'
                              }`}
                            >
                              {part.visible ? <Minus className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                              <span>{part.visible ? 'Remove' : 'Add'}</span>
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>

                {/* Slide-Down 3: Free 360° Camera */}
                <div className="bg-[#05070c]/15 rounded-xl border border-white/15 overflow-hidden">
                  <button
                    onClick={() => toggleSection('camera')}
                    className="w-full min-h-[40px] px-3 py-2 flex items-center justify-between text-left hover:bg-cyan-500/10 transition-colors"
                  >
                    <span className="text-xs font-semibold neon-cyan">Free 360° Camera</span>
                    {openSection === 'camera' ? (
                      <ChevronUp className="w-4 h-4 neon-cyan" />
                    ) : (
                      <ChevronDown className="w-4 h-4 neon-cyan" />
                    )}
                  </button>

                  {openSection === 'camera' && (
                    <div className="px-3 pb-3 pt-2 border-t border-white/10 space-y-2">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          onClick={() => onCameraModeChange('free360')}
                          className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold border whitespace-nowrap ${
                            cameraMode === 'free360'
                              ? 'bg-cyan-500/20 border-cyan-400/60 neon-cyan'
                              : 'bg-[#05070c]/15 border-white/15 neon-ui'
                          }`}
                        >
                          360° Free
                        </button>
                        {hasVMDCamera && (
                          <button
                            onClick={() => onCameraModeChange('vmd')}
                            className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold border whitespace-nowrap ${
                              cameraMode === 'vmd'
                                ? 'bg-rose-500/20 border-rose-400/60 neon-pink'
                                : 'bg-[#05070c]/15 border-white/15 neon-ui'
                            }`}
                          >
                            VMD Cam
                          </button>
                        )}
                        <button
                          onClick={onToggleAutoOrbit360}
                          className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold border whitespace-nowrap ${
                            autoOrbit360
                              ? 'bg-rose-500/20 border-rose-400/60 neon-pink'
                              : 'bg-[#05070c]/15 border-white/15 neon-ui'
                          }`}
                        >
                          Auto 360°
                        </button>
                        <button
                          onClick={onResetCamera}
                          className="min-h-[34px] px-2.5 rounded-lg bg-[#05070c]/15 border border-white/15 neon-cyan text-[11px] font-medium whitespace-nowrap"
                        >
                          Reset Cam
                        </button>
                        <label
                          title="Load Camera Motion (.vmd)"
                          className="min-h-[34px] px-2.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-[11px] font-semibold neon-cyan flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>Load Cam (.vmd)</span>
                          <input
                            type="file"
                            accept=".vmd"
                            onChange={(e) => {
                              if (e.target.files?.length && onUploadCameraVMD) {
                                onUploadCameraVMD(e.target.files);
                              }
                              e.target.value = '';
                            }}
                            className="sr-only"
                          />
                        </label>
                      </div>

                      <div className="flex items-center justify-between text-[11px] px-2.5 py-1.5 rounded-lg bg-[#05070c]/20 border border-cyan-400/20 text-white/70">
                        <span className="flex items-center gap-1.5 neon-cyan font-medium">
                          <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
                          <span>Smart AI Camera Auto-Adjuster</span>
                        </span>
                        <span className="text-[10px] text-cyan-300/80 font-mono-tabular">
                          Active &middot; Auto 16:9 &rarr; 9:16 Vertical
                        </span>
                      </div>

                      <div className="grid grid-cols-6 gap-1.5">
                        {(
                          [
                            ['front', 'Front'],
                            ['back', 'Back'],
                            ['left', 'Left'],
                            ['right', 'Right'],
                            ['top', 'Top'],
                            ['under', 'Under'],
                          ] as const
                        ).map(([presetId, label]) => (
                          <button
                            key={presetId}
                            onClick={() => onSelectCameraPreset(presetId)}
                            className="min-h-[34px] px-2 rounded-lg bg-[#05070c]/15 border border-white/15 hover:border-cyan-400/45 text-[11px] font-medium neon-ui whitespace-nowrap"
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Slide-Down 4: Pose & Bones */}
                <div className="bg-[#05070c]/15 rounded-xl border border-white/15 overflow-hidden">
                  <button
                    onClick={() => toggleSection('pose')}
                    className="w-full min-h-[40px] px-3 py-2 flex items-center justify-between text-left hover:bg-cyan-500/10 transition-colors"
                  >
                    <span className="text-xs font-semibold neon-cyan">Pose & Bones</span>
                    {openSection === 'pose' ? (
                      <ChevronUp className="w-4 h-4 neon-cyan" />
                    ) : (
                      <ChevronDown className="w-4 h-4 neon-cyan" />
                    )}
                  </button>

                  {openSection === 'pose' && (
                    <div className="px-3 pb-3 pt-2 border-t border-white/10 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap gap-1.5">
                          {(
                            [
                              ['idle', 'Idle'],
                              ['model_pose', 'Model Pose'],
                              ['hip_sway', 'Hip Sway'],
                              ['t_pose', 'T-Pose'],
                            ] as const
                          ).map(([id, label]) => (
                            <button
                              key={id}
                              onClick={() => onApplyPosePreset(id)}
                              className="min-h-[34px] px-2.5 rounded-lg bg-[#05070c]/15 border border-white/15 hover:border-cyan-400/45 text-xs font-medium neon-ui"
                            >
                              {label}
                            </button>
                          ))}
                          <button
                            onClick={onResetPose}
                            className="min-h-[34px] px-2.5 rounded-lg bg-rose-500/15 border border-rose-400/40 neon-pink text-xs font-medium flex items-center gap-1"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Reset
                          </button>
                        </div>

                        <button
                          onClick={onToggleSkeleton}
                          className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 ${
                            showSkeleton
                              ? 'bg-cyan-500/20 border-cyan-400/60 neon-cyan'
                              : 'bg-[#05070c]/15 border-white/15 neon-ui'
                          }`}
                        >
                          <Sliders className="w-3.5 h-3.5" /> Bones
                        </button>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="bg-[#05070c]/15 p-2.5 rounded-xl border border-white/10 space-y-2">
                          <input
                            type="text"
                            value={boneQuery}
                            onChange={(e) => setBoneQuery(e.target.value)}
                            placeholder="Search bones in English (Breast, Glute, Waist, Head)..."
                            className="w-full px-3 py-1.5 rounded-lg bg-[#05070c]/15 border border-cyan-400/30 text-xs neon-ui placeholder-cyan-200/45 focus:outline-none focus:border-cyan-400"
                          />
                          <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto studio-scroll">
                            {filteredBones.map((b) => (
                              <button
                                key={b.raw}
                                onClick={() => onSelectBone(b.raw)}
                                className={`px-2 py-1 rounded text-[11px] font-medium border ${
                                  selectedBone === b.raw
                                    ? 'bg-cyan-500/20 border-cyan-400/60 neon-cyan'
                                    : 'bg-[#05070c]/15 border-white/15 neon-ui hover:border-cyan-400/40'
                                }`}
                              >
                                {b.en}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className={`bg-[#05070c]/15 p-2.5 rounded-xl border ${poseLocked ? 'border-white/10' : 'border-amber-400/50'} space-y-2`}>
                          <div className="flex items-center justify-between gap-2">
                            <div className="text-xs font-semibold neon-ui truncate">
                              Bone: <span className="neon-cyan">{selectedBoneLabel}</span>
                            </div>
                            <button
                              onClick={() => setPoseLocked((l) => !l)}
                              className={`min-h-[24px] px-2 rounded-md text-[10px] font-semibold border flex items-center gap-1 shrink-0 ${
                                poseLocked
                                  ? 'bg-cyan-500/15 border-cyan-400/40 neon-cyan'
                                  : 'bg-amber-500/20 border-amber-400/60 neon-amber'
                              }`}
                            >
                              {poseLocked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
                              <span>{poseLocked ? 'Locked' : 'Unlocked'}</span>
                            </button>
                          </div>
                          <div className={`space-y-2 ${poseLocked ? 'pointer-events-none opacity-65' : ''}`}>
                            <SliderRow
                              label="Rotate X (Pitch)"
                              value={Math.round((boneOffset.rx * 180) / Math.PI)}
                              min={-120}
                              max={120}
                              step={1}
                              unit="°"
                              locked={poseLocked}
                              onChange={(deg) =>
                                onBoneOffsetChange(selectedBone, { ...boneOffset, rx: (deg * Math.PI) / 180 })
                              }
                            />
                            <SliderRow
                              label="Rotate Y (Yaw)"
                              value={Math.round((boneOffset.ry * 180) / Math.PI)}
                              min={-120}
                              max={120}
                              step={1}
                              unit="°"
                              locked={poseLocked}
                              onChange={(deg) =>
                                onBoneOffsetChange(selectedBone, { ...boneOffset, ry: (deg * Math.PI) / 180 })
                              }
                            />
                            <SliderRow
                              label="Rotate Z (Roll)"
                              value={Math.round((boneOffset.rz * 180) / Math.PI)}
                              min={-120}
                              max={120}
                              step={1}
                              unit="°"
                              locked={poseLocked}
                              onChange={(deg) =>
                                onBoneOffsetChange(selectedBone, { ...boneOffset, rz: (deg * Math.PI) / 180 })
                              }
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Slide-Down 5: Facial Morphs */}
                {model && model.morphNames.length > 0 && (
                  <div className="bg-[#05070c]/15 rounded-xl border border-white/15 overflow-hidden">
                    <button
                      onClick={() => toggleSection('morphs')}
                      className="w-full min-h-[40px] px-3 py-2 flex items-center justify-between text-left hover:bg-cyan-500/10 transition-colors"
                    >
                      <span className="text-xs font-semibold neon-pink">Facial Expressions</span>
                      {openSection === 'morphs' ? (
                        <ChevronUp className="w-4 h-4 neon-pink" />
                      ) : (
                        <ChevronDown className="w-4 h-4 neon-pink" />
                      )}
                    </button>

                    {openSection === 'morphs' && (
                      <div className="px-3 pb-3 pt-2 border-t border-white/10 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-white/60">
                            Unlock sliders to adjust facial expressions.
                          </span>
                          <button
                            onClick={() => setMorphsLocked((l) => !l)}
                            className={`min-h-[26px] px-2.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1 shrink-0 ${
                              morphsLocked
                                ? 'bg-rose-500/15 border-rose-400/40 neon-pink'
                                : 'bg-amber-500/20 border-amber-400/60 neon-amber'
                            }`}
                          >
                            {morphsLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                            <span>{morphsLocked ? 'Locked' : 'Unlocked'}</span>
                          </button>
                        </div>
                        <div className={`grid grid-cols-1 sm:grid-cols-2 gap-2 ${morphsLocked ? 'pointer-events-none opacity-65' : ''}`}>
                          {model.morphNames.slice(0, 14).map((mn, idx) => (
                            <SliderRow
                              key={mn}
                              label={translateMMDName(mn, 'Expression', idx + 1)}
                              value={morphValues[mn] ?? 0}
                              min={0}
                              max={1}
                              step={0.05}
                              rose
                              locked={morphsLocked}
                              onChange={(v) => onMorphChange(mn, v)}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* TAB 5: 60FPS/30FPS EXPORT & FREEWEBTOAPK */}
            {(activeTab === 'export' || visitedTabs.export) && (
              <div className={activeTab === 'export' ? 'space-y-3' : 'hidden'}>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="bg-[#05070c]/15 p-3 rounded-xl border border-white/15 flex flex-col justify-between gap-2">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 text-sm font-semibold neon-pink">
                        <Video className="w-4 h-4" />
                        <span>Video Export</span>
                      </div>
                      <p className="text-[11px] neon-ui opacity-75">
                        Mobile-tuned hardware encoding with synced audio.
                      </p>
                      <div className="grid grid-cols-2 gap-1">
                        {(
                          [
                            ['720p_60', '720p · 60FPS'],
                            ['720p_30', '720p · 30FPS'],
                            ['1080p_60', '1080p · 60FPS'],
                            ['1080p_30', '1080p · 30FPS'],
                          ] as const
                        ).map(([qId, qLabel]) => (
                          <button
                            key={qId}
                            disabled={isRecording}
                            onClick={() => onExportQualityChange(qId)}
                            className={`min-h-[28px] px-1.5 rounded text-[10px] font-semibold border whitespace-nowrap ${
                              exportQuality === qId
                                ? 'bg-rose-500/20 border-rose-400 neon-pink'
                                : 'bg-[#05070c]/15 border-white/15 text-white/65'
                            }`}
                          >
                            {qLabel}
                          </button>
                        ))}
                      </div>
                    </div>
                    <button
                      onClick={onToggleRecording}
                      className={`min-h-[42px] w-full rounded-xl text-xs font-semibold border flex items-center justify-center gap-1 ${
                        isRecording
                          ? 'bg-rose-500/30 border-rose-400 neon-pink'
                          : 'bg-rose-500/15 hover:bg-rose-500/25 border-rose-400/45 neon-pink'
                      }`}
                    >
                      {isRecording ? (
                        <>
                          <span>Stop &amp; Save (</span>
                          <span ref={recordingTimerRef} className="font-mono-tabular">00:00</span>
                          <span>)</span>
                        </>
                      ) : (
                        'Start Video Record'
                      )}
                    </button>
                  </div>

                  <div className="bg-[#05070c]/15 p-3 rounded-xl border border-white/15 flex flex-col justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 text-sm font-semibold neon-cyan">
                        <ImageIcon className="w-4 h-4" />
                        <span>PNG Render Capture</span>
                      </div>
                      <label className="flex items-center gap-2 text-xs neon-ui mt-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={transparentSnapshot}
                          onChange={onToggleTransparentSnapshot}
                          className="accent-cyan-400 w-4 h-4"
                        />
                        <span>Transparent Background</span>
                      </label>
                    </div>
                    <button
                      onClick={onCapturePNG}
                      className="min-h-[42px] w-full rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/45 neon-cyan text-xs font-semibold"
                    >
                      Save PNG to Device
                    </button>
                  </div>

                  <div className="bg-[#05070c]/15 p-3 rounded-xl border border-amber-400/25 flex flex-col justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 text-sm font-semibold neon-amber">
                        <FileArchive className="w-4 h-4" />
                        <span>WebFreeAPK &amp; Source</span>
                      </div>
                      <p className="text-xs neon-ui opacity-80 mt-1">
                        Both ZIPs include compiled index.html + PNG icon at root. Use FreeWebToAPK .ZIP for fastest APK builds.
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        onClick={onDownloadAPKBundle}
                        className="min-h-[42px] rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/55 neon-amber text-[11px] font-semibold px-2"
                      >
                        FreeWebToAPK .ZIP
                      </button>
                      <button
                        onClick={onDownloadSourceZip}
                        className="min-h-[42px] rounded-xl bg-[#05070c]/15 hover:bg-cyan-500/15 border border-white/15 neon-ui text-[11px] font-semibold px-2"
                      >
                        Full Source .ZIP
                      </button>
                    </div>
                  </div>
                </div>

                {exportStatus && (
                  <div className="text-xs neon-cyan bg-[#05070c]/15 border border-cyan-400/35 rounded-lg px-3 py-2">
                    {exportStatus}
                  </div>
                )}
              </div>
            )}
        </div>

        {/* Bottom 5-Tab Bar */}
        <div className="grid grid-cols-5 border-t border-cyan-400/15 bg-[#05070c]/15">
          {TAB_ITEMS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => onTabChange(tab.id)}
                className={`min-h-[50px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                  active ? 'neon-cyan bg-cyan-500/15' : 'neon-ui opacity-70 hover:opacity-100'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>
      </div>
    </>
  );
});

interface SliderRowProps {
  label: string;
  description?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  rose?: boolean;
  locked?: boolean;
  testAction?: {
    label: string;
    onClick: () => void;
  };
  onChange: (val: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = React.memo(({
  label,
  description,
  value,
  min,
  max,
  step,
  unit = '',
  rose,
  locked = false,
  testAction,
  onChange,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const rectRef = useRef<{ left: number; width: number } | null>(null);
  const rafIdRef = useRef(0);
  const pendingValRef = useRef<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));

  useEffect(() => {
    return () => {
      if (rafIdRef.current) cancelAnimationFrame(rafIdRef.current);
    };
  }, []);

  const applyVisualDOM = (snapped: number) => {
    const p = Math.max(0, Math.min(100, ((snapped - min) / (max - min)) * 100));
    if (fillRef.current) fillRef.current.style.width = `${p}%`;
    if (thumbRef.current) thumbRef.current.style.left = `calc(${p}% - 10px)`;
  };

  const snapFromClientX = (clientX: number): number | null => {
    const rect = rectRef.current || trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || locked) return null;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const rawVal = min + ratio * (max - min);
    const steps = Math.round((rawVal - min) / step);
    return Math.max(min, Math.min(max, min + steps * step));
  };

  const scheduleChange = (snapped: number, immediate = false) => {
    applyVisualDOM(snapped);
    if (immediate) {
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      pendingValRef.current = null;
      onChange(snapped);
      return;
    }
    pendingValRef.current = snapped;
    if (!rafIdRef.current) {
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = 0;
        if (pendingValRef.current !== null) {
          const val = pendingValRef.current;
          pendingValRef.current = null;
          onChange(val);
        }
      });
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (locked || !trackRef.current) return;
    e.preventDefault();
    const r = trackRef.current.getBoundingClientRect();
    rectRef.current = { left: r.left, width: r.width };
    setIsDragging(true);
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}
    const snapped = snapFromClientX(e.clientX);
    if (snapped !== null) scheduleChange(snapped, true);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || locked) return;
    e.preventDefault();
    const snapped = snapFromClientX(e.clientX);
    if (snapped !== null) scheduleChange(snapped, false);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (isDragging) {
      setIsDragging(false);
      rectRef.current = null;
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      if (pendingValRef.current !== null) {
        const val = pendingValRef.current;
        pendingValRef.current = null;
        onChange(val);
      }
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {}
    }
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="neon-ui truncate pr-1 font-medium">{label}</span>
        <div className="flex items-center gap-1.5 shrink-0">
          {testAction && (
            <button
              type="button"
              onClick={testAction.onClick}
              className={`pointer-events-auto px-2 py-0.5 rounded-md text-[10px] font-semibold border active:scale-95 ${
                rose
                  ? 'bg-rose-500/20 hover:bg-rose-500/30 border-rose-400/50 neon-pink'
                  : 'bg-cyan-500/20 hover:bg-cyan-500/30 border-cyan-400/50 neon-cyan'
              }`}
            >
              {testAction.label}
            </button>
          )}
          <span className={`font-mono-tabular ${rose ? 'neon-pink' : 'neon-cyan'}`}>
            {Number.isInteger(step) ? value : value.toFixed(2)}
            {unit}
          </span>
        </div>
      </div>

      <div
        ref={trackRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`relative w-full h-8 flex items-center cursor-pointer select-none touch-none ${
          locked ? 'opacity-55 pointer-events-none' : ''
        }`}
      >
        <div className={`w-full h-2 rounded-full ${rose ? 'bg-rose-500/25' : 'bg-cyan-500/25'}`}>
          <div
            ref={fillRef}
            className={`h-full rounded-full ${rose ? 'bg-rose-400' : 'bg-cyan-400'}`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <div
          ref={thumbRef}
          className={`absolute top-1/2 -translate-y-1/2 w-5 h-5 rounded-full border-2 border-[#060912] ${
            isDragging ? 'scale-125 ring-2 ring-cyan-300' : ''
          } ${
            rose ? 'bg-rose-400' : 'bg-cyan-400'
          }`}
          style={{ left: `calc(${pct}% - 10px)` }}
        />
      </div>

      {description && (
        <div className="text-[10px] text-white/50 leading-tight">{description}</div>
      )}
    </div>
  );
});
