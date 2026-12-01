import * as THREE from 'three';

export type ShaderId = 'metallic' | 'toon' | 'simple_anime' | 'dlss5';

export interface ShaderPresetInfo {
  id: ShaderId;
  name: string;
  badge: string;
  summary: string;
  swatch: string;
}

export interface ShaderParams {
  saturation: number;
  contrast: number;
  lightAzimuth: number;
  rimIntensity: number;
  glossiness: number;
  specularIntensity: number;
  // Metallic Shader settings
  metallic: number;
  // Toon Shader settings
  toonSteps: number;          // 2 to 5 cel bands
  toonSoftness: number;       // 0.01 to 0.25 band edge feather
  shadowDepth: number;        // shadow tint / darkness
  // Simple Anime Shader settings
  animeWarmth: number;        // 0.0 to 1.5 warm skin/fill lift
  animeHairSpec: number;      // 0.0 to 1.8 anime specular ribbon
  // DLSS5 Shader settings
  dlssSharpness: number;      // 0.0 to 1.5 micro-detail clarity
  dlssClarity: number;        // 0.0 to 1.5 local contrast & crispness
  dlssSkinGlow: number;       // 0.0 to 1.5 subtle SSS & polish
}

export type PhysicsEngineMode = 'classic' | 'experiment_v2' | 'zzz_impact';

export interface JigglePartToggles {
  boobs: boolean;
  ass: boolean;
  thighs: boolean;
  belly: boolean;
  arms: boolean;
  hair: boolean;
  skirt: boolean;
  head: boolean;
}

export type TapJiggleZone =
  | 'chest_l'
  | 'chest_r'
  | 'chest'
  | 'ass_l'
  | 'ass_r'
  | 'hips'
  | 'thigh_l'
  | 'thigh_r'
  | 'belly'
  | 'arm_l'
  | 'arm_r'
  | 'head'
  | 'all';

export interface JellyPhysicsConfig {
  enabled: boolean;
  engineMode: PhysicsEngineMode; // 'classic' | 'experiment_v2' (Physics 2: Jiggle Experiment)
  chestFrequency: number;
  chestDamping: number;
  chestAmplitude: number;
  chestSoftness?: number;        // 0.2 to 2.5 (breast adipose tear-drop ripple)
  hipFrequency: number;
  hipDamping: number;
  hipAmplitude: number;
  hipSoftness?: number;          // 0.2 to 2.5 (glute adipose cheek ripple)
  thighAmplitude?: number;       // 0.2 to 2.4 (thigh soft flesh jiggle)
  gravity: number;
  hairSkirtSway: number;
  // Physics 2: Jiggle Experiment settings
  jellySoftness?: number;        // legacy shared softness
  centrifugalWhip: number;       // 0.0 to 2.5 (rotational dance spin & pelvic whip snap)
  parts: JigglePartToggles;      // Per-body-part jiggle Add/Remove toggles
}

export type VideoExportQuality = '720p_60' | '720p_30' | '1080p_60' | '1080p_30';

export interface BonePoseOffset {
  rx: number;
  ry: number;
  rz: number;
}

export interface PMXIKLink {
  index: number;
  enabled?: boolean;
  rotationMin?: THREE.Vector3;
  rotationMax?: THREE.Vector3;
}

export interface PMXIKData {
  target: number;
  effector: number;
  iteration: number;
  maxAngle: number;
  links: PMXIKLink[];
}

export interface PMXGrantData {
  boneIndex: number;
  parentIndex: number;
  ratio: number;
  grantRotation: boolean;
  grantTranslation: boolean;
}

export interface ModelPartInfo {
  id: string;
  materialIndex: number;
  meshIndex: number;
  rawName: string;
  name: string;
  category: 'clothing' | 'hair' | 'accessory' | 'body' | 'face';
  visible: boolean;
}

export interface ModelAnatomyBounds {
  minY: number;
  chestCenterY: number;
  chestCenterZ: number;
  chestHalfX: number;
  hipCenterY: number;
  hipCenterZ: number;
  hipHalfX: number;
  thighTopY: number;
  kneeY: number;
  thighHalfX: number;
  thighCenterZ: number;
}

export interface BodyProportions {
  boobSize: number;   // 0.50 to 2.20, default 1.0
  assSize: number;    // 0.50 to 2.20, default 1.0
  thighSize: number;  // 0.50 to 2.00, default 1.0
}

export interface SavedModelState {
  key: string; // cacheId or builtin:<variant> or name:<name>
  modelName: string;
  proportions: BodyProportions;
  partVisibility: Record<string, boolean>;
  poseOverrides: Record<string, BonePoseOffset>;
  morphOverrides: Record<string, number>;
  posX: number;
  posZ: number;
  rotationY: number;
  shaderId?: ShaderId;
  shaderParams?: ShaderParams;
  backdrop?: StageBackdrop;
  jellyConfig?: JellyPhysicsConfig;
  savedAt: number;
}

export interface SceneCharacterSummary {
  id: string;
  name: string;
  source: 'builtin' | 'pmx' | 'pmd';
  saveKey: string;
  posX: number;
  posZ: number;
  rotationY: number;
  proportions: BodyProportions;
}

export type BuiltinMotionPreset = 'model_walk' | 'twerk';

export interface LoadedMMDModel {
  id: string;
  name: string;
  source: 'builtin' | 'pmx' | 'pmd';
  builtinVariant?: 'aria_idol' | 'luna_cyber';
  cacheId?: string;
  root: THREE.Group;
  skinnedMeshes: THREE.SkinnedMesh[];
  bones: THREE.Bone[];
  boneNames: string[];
  morphNames: string[];
  parts: ModelPartInfo[];
  iks: PMXIKData[];
  grants: PMXGrantData[];
  movableBones: Set<THREE.Bone>;
  vertexCount: number;
  materialCount: number;
  chestCenterY: number;
  hipCenterY: number;
  modelHeight: number;
  baseY: number;
  anatomy: ModelAnatomyBounds;
  originalMaterials: Map<THREE.Material, {
    color: THREE.Color;
    map: THREE.Texture | null;
    emissive: THREE.Color;
    transparent: boolean;
    opacity: number;
    alphaTest: number;
    side: THREE.Side;
    roughness: number;
    metalness: number;
  }>;
}

export interface VMDBoneKeyframe {
  boneName: string;
  frame: number;
  position: [number, number, number];
  quaternion: [number, number, number, number];
}

export interface VMDMorphKeyframe {
  morphName: string;
  frame: number;
  weight: number;
}

export interface VMDCameraKeyframe {
  frame: number;
  distance: number;
  position: [number, number, number];
  rotation: [number, number, number];
  fov: number;
  perspective: boolean;
}

export interface ParsedVMD {
  id: string;
  name: string;
  modelName: string;
  cacheId?: string;
  builtinPreset?: BuiltinMotionPreset;
  duration: number;
  boneFrames: Map<string, VMDBoneKeyframe[]>;
  morphFrames: Map<string, VMDMorphKeyframe[]>;
  cameraFrames: VMDCameraKeyframe[];
  hasCamera: boolean;
  hasFootIKMotion: boolean;
}

export interface ImportedAudioTrack {
  id: string;
  name: string;
  url: string;
  duration: number;
  isProcedural?: boolean;
}

export interface CachedAssetEntry {
  id: string;
  name: string;
  kind: 'model' | 'motion' | 'audio';
  sizeBytes: number;
  createdAt: number;
}

export type DockTab = 'import' | 'physics' | 'shaders' | 'editor' | 'export';

export type StageBackdrop = 'obsidian' | 'studio_grid' | 'midnight_cyclorama' | 'transparent_dark';

export type CameraViewMode = 'free360' | 'vmd';

export type CameraPreset = 'front' | 'back' | 'left' | 'right' | 'top' | 'under';
