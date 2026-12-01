import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CCDIKSolver } from 'three/examples/jsm/animation/CCDIKSolver.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  BodyProportions,
  BonePoseOffset,
  CameraPreset,
  CameraViewMode,
  JellyPhysicsConfig,
  LoadedMMDModel,
  ParsedVMD,
  SavedModelState,
  SceneCharacterSummary,
  ShaderId,
  ShaderParams,
  StageBackdrop,
  TapJiggleZone,
  VideoExportQuality,
} from '../types';
import {
  applyShaderPresetToModel,
  createGlobalShaderUniforms,
  DEFAULT_BODY_PROPORTIONS,
  getDefaultShaderParams,
  JiggleShaderUniforms,
  syncAnatomyUniforms,
} from './ShaderLibrary';
import { DEFAULT_JELLY_CONFIG, JellyJiggleEngine } from './JellyJiggleEngine';
import { createStudioMMDCharacter, isBreastBone, isGluteBone, parsePMXOrPMD } from './PMXParser';
import {
  createBuiltinDanceVMD,
  evaluateVMDCameraAtTime,
  evaluateVMDAtTime,
} from './VMDParser';
import { audioSyncManager } from './AudioSyncManager';

// Pre-allocated math helpers (zero GC inside render loop & tap raycast)
const _camTarget = new THREE.Vector3(0, 0.95, 0);
const _camGoalPos = new THREE.Vector3();
const _camGoalTarget = new THREE.Vector3();
const _poseEuler = new THREE.Euler();
const _poseQuat = new THREE.Quaternion();
const _grantDeltaQ = new THREE.Quaternion();
const _grantLerpQ = new THREE.Quaternion();
const _grantVec = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _pointerNdc = new THREE.Vector2();
const _raySphereCenter = new THREE.Vector3();
const _rayToCenter = new THREE.Vector3();
const _hitBoneWorld = new THREE.Vector3();
const _hitBoneWorldB = new THREE.Vector3();
const _camRightVec = new THREE.Vector3();
const _camUpVec = new THREE.Vector3();
const _camLookDir = new THREE.Vector3();
const _camSwipeAccel = new THREE.Vector3();
const _holdDriveVec = new THREE.Vector3();

interface HitBoneCache {
  headBone: THREE.Bone | null;
  chestCenterBone: THREE.Bone | null;
  chestLeftBone: THREE.Bone | null;
  chestRightBone: THREE.Bone | null;
  hipCenterBone: THREE.Bone | null;
  gluteLeftBone: THREE.Bone | null;
  gluteRightBone: THREE.Bone | null;
  thighLeftBone: THREE.Bone | null;
  thighRightBone: THREE.Bone | null;
  kneeLeftBone: THREE.Bone | null;
  kneeRightBone: THREE.Bone | null;
  armLeftBone: THREE.Bone | null;
  elbowLeftBone: THREE.Bone | null;
  armRightBone: THREE.Bone | null;
  elbowRightBone: THREE.Bone | null;
}

export interface ResolvedGrant {
  bone: THREE.Bone;
  parent: THREE.Bone;
  restP: THREE.Quaternion | undefined;
  restPos: THREE.Vector3 | undefined;
  ratio: number;
  grantRotation: boolean;
  grantTranslation: boolean;
}

export interface FaceMorphTarget {
  mesh: THREE.SkinnedMesh;
  idx: number;
  name: string;
}

export interface FaceAnimState {
  blinkTargets: FaceMorphTarget[];
  smileMouthTargets: FaceMorphTarget[];
  smileEyeTargets: FaceMorphTarget[];
  faceMaterial: THREE.MeshStandardMaterial | null;
  blinkMaps: THREE.Texture[] | null;
  currentBlinkFrame: number;
  blinkTimer: number;
  nextBlinkAt: number;
  blinkDuration: number;
  isBlinking: boolean;
  doubleBlinkPending: boolean;
}

export interface SceneCharacterSlot {
  id: string;
  model: LoadedMMDModel;
  uniforms: JiggleShaderUniforms;
  jiggleEngine: JellyJiggleEngine;
  bonesByName: Map<string, THREE.Bone>;
  boneList: THREE.Bone[];
  restPosList: THREE.Vector3[];
  restQuatList: THREE.Quaternion[];
  restPositions: Map<THREE.Bone, THREE.Vector3>;
  restQuaternions: Map<THREE.Bone, THREE.Quaternion>;
  resolvedGrants: ResolvedGrant[];
  ikSolver: CCDIKSolver | null;
  legIkLinkBones: Set<THREE.Bone>;
  hitBones: HitBoneCache;
  faceAnim: FaceAnimState;
  skeletonHelper: THREE.SkeletonHelper | null;
  contactShadow: THREE.Mesh;
  poseOverrides: Map<string, BonePoseOffset>;
  morphOverrides: Map<string, number>;
  bodyProportions: BodyProportions;
  posX: number;
  posZ: number;
  rotationY: number;
  manualPositioned: boolean;
  holdSwayPos: THREE.Vector3;
  holdSwayVel: THREE.Vector3;
  holdTargetSway: THREE.Vector3;
  holdYaw: number;
  holdYawVel: number;
  holdTargetYaw: number;
  smoothHeadQuat: THREE.Quaternion;
  smoothNeckQuat: THREE.Quaternion;
}

export interface EngineSnapshotCallbacks {
  onTimeUpdate?: (time: number, duration: number) => void;
  onFpsUpdate?: (fps: number) => void;
  onModelLoaded?: (model: LoadedMMDModel, cast: SceneCharacterSummary[], activeId: string) => void;
  onCastChanged?: (cast: SceneCharacterSummary[], activeId: string, activeModel: LoadedMMDModel | null) => void;
  onCastSummaryChanged?: (cast: SceneCharacterSummary[]) => void;
  onPokeFeedback?: (zone: TapJiggleZone) => void;
  onHoldJiggleChange?: (active: boolean, zone?: TapJiggleZone) => void;
  onContextLost?: (lost: boolean) => void;
}

export class MMDStageEngine {
  container: HTMLDivElement;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  isSoftwareGl = false;
  isMobileDevice = false;

  // Lighting & Stage
  keyLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  floorMesh: THREE.Mesh;
  gridHelper: THREE.GridHelper;
  private contactShadowTex: THREE.CanvasTexture;
  private envTexture: THREE.Texture | null = null;

  // Multi-Model Scene Cast
  characters: SceneCharacterSlot[] = [];
  activeCharacterId: string | null = null;
  private fallbackJiggle = new JellyJiggleEngine();

  // Motion & Playback
  activeVMD: ParsedVMD | null = null;
  isPlaying = true;
  currentTime = 0;
  playbackSpeed = 1.0;
  useVMDCamera = false;
  cameraMode: CameraViewMode = 'free360';
  freeViewMode: 'free360' = 'free360';
  autoOrbit360 = false;
  showSkeleton = false;
  gazeAtCamera = true;

  setGazeAtCamera(enabled: boolean) {
    this.gazeAtCamera = enabled;
  }

  cameraAutoAdjust = true;

  setCameraAutoAdjust(enabled: boolean) {
    this.cameraAutoAdjust = enabled;
  }

  private camTransitionActive = false;

  // Motion-aware Physics 2 Jiggle Experiment Defaults
  jellyConfig: JellyPhysicsConfig = {
    ...DEFAULT_JELLY_CONFIG,
    parts: { ...DEFAULT_JELLY_CONFIG.parts },
  };

  shaderId: ShaderId = 'dlss5';
  shaderParams: ShaderParams = getDefaultShaderParams('dlss5');

  private frameId = 0;
  private frameCounter = 0;
  private disposed = false;
  private lastTickMs = performance.now();
  private lastHudNotifyMs = 0;
  private fpsFrameCount = 0;
  private fpsWindowStart = performance.now();
  private currentPixelRatio = 1;
  private lowFpsStreak = 0;
  private highFpsStreak = 0;
  private isExportRecording = false;
  private exportTargetFps = 60;
  private exportShadowInterval = 2;
  private exportAccumRawDt = 0;
  private envWarmTimer = 0;
  private pointerDownPos = { x: 0, y: 0, time: 0 };
  private holdGesture = {
    pointerId: -1,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    startTime: 0,
    lastMoveTime: 0,
    holdActive: false,
    timerId: 0,
    slotId: '',
    zone: 'all' as TapJiggleZone,
    driveX: 0,
    driveY: 0,
    driveZ: 0,
    yawDrive: 0,
  };
  private prevCamAzimuth = 0;
  private camAzimuthInitialized = false;
  private smoothOrbitYawVel = 0;
  private swipeDriveActive = false;
  private callbacks: EngineSnapshotCallbacks;

  constructor(container: HTMLDivElement, callbacks: EngineSnapshotCallbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;

    const glProbe = document.createElement('canvas').getContext('webgl2');
    if (glProbe) {
      const ext = glProbe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : glProbe.RENDERER;
      const gpu = String(glProbe.getParameter(param));
      glProbe.getExtension('WEBGL_lose_context')?.loseContext();
      this.isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } else {
      this.isSoftwareGl = true;
    }

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.isMobileDevice = w < 820 || /Android|Mobile|Mali|Helio/i.test(navigator.userAgent);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
      stencil: false,
    });
    this.renderer.setSize(w, h);
    this.currentPixelRatio = this.computeTargetPixelRatio();
    this.renderer.setPixelRatio(this.currentPixelRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    if (this.isMobileDevice && !this.isSoftwareGl) {
      this.renderer.shadowMap.autoUpdate = false;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored);
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
    this.renderer.domElement.addEventListener('pointerup', this.onPointerUp);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b0d12);
    this.scene.fog = new THREE.FogExp2(0x0b0d12, 0.045);

    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.05, 80);
    this.camera.position.set(0, 1.15, 2.75);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.92, 0);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.09;
    this.controls.rotateSpeed = 0.85;
    this.controls.zoomSpeed = 0.9;
    this.controls.panSpeed = 0.75;
    this.controls.screenSpacePanning = true;
    this.controls.minDistance = 0.35;
    this.controls.maxDistance = 16;
    this.controls.minPolarAngle = 0.04;
    this.controls.maxPolarAngle = Math.PI - 0.04;
    this.controls.minAzimuthAngle = -Infinity;
    this.controls.maxAzimuthAngle = Infinity;
    this.controls.enabled = true;

    this.controls.addEventListener('start', this.onCameraControlStart);
    this.controls.update();

    // 3-Point Studio Lighting Rig (tight shadow frustum for Mali-G57 MC2 speed & sharpness)
    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e2230, 0.62);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff5ea, 1.30);
    this.keyLight.position.set(2.8, 4.5, 3.2);
    this.keyLight.castShadow = !this.isSoftwareGl;
    if (this.keyLight.castShadow) {
      const shadowRes = this.isMobileDevice ? 512 : 1024;
      this.keyLight.shadow.mapSize.set(shadowRes, shadowRes);
      this.keyLight.shadow.camera.near = 0.5;
      this.keyLight.shadow.camera.far = 12;
      this.keyLight.shadow.camera.left = -1.9;
      this.keyLight.shadow.camera.right = 1.9;
      this.keyLight.shadow.camera.top = 2.3;
      this.keyLight.shadow.camera.bottom = -0.35;
      this.keyLight.shadow.bias = -0.0005;
      this.keyLight.shadow.normalBias = 0.02;
    }
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.78);
    this.rimLight.position.set(-2.5, 2.5, -3.0);
    this.scene.add(this.rimLight);

    // Lightweight Lambert stage floor saves ~35% fragment shader cost on mobile GPUs
    const floorGeo = new THREE.CircleGeometry(14, 32);
    const floorMat = new THREE.MeshLambertMaterial({
      color: 0x11141e,
    });
    this.floorMesh = new THREE.Mesh(floorGeo, floorMat);
    this.floorMesh.rotation.x = -Math.PI / 2;
    this.floorMesh.receiveShadow = !this.isSoftwareGl;
    this.scene.add(this.floorMesh);

    this.gridHelper = new THREE.GridHelper(10, 20, 0x2a324a, 0x181d2c);
    this.gridHelper.position.y = 0.004;
    this.scene.add(this.gridHelper);

    this.contactShadowTex = this.createContactShadowTexture();

    this.loadBuiltinModel('aria_idol', 'replace');
    this.setVMDMotion(createBuiltinDanceVMD('model_walk'));

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    window.addEventListener('resize', this.onWindowResize);
    if (!this.isSoftwareGl) {
      this.envWarmTimer = window.setTimeout(() => {
        if (!this.disposed) this.ensureRoomEnvironment();
      }, 650);
    }
    this.startLoop();
  }

  private computeTargetPixelRatio(): number {
    if (this.isSoftwareGl) return 1;
    // Cap initial mobile DPR at 1.5x (44% fewer pixels than 2x on Mali-G57 MC2 while preserving crispness)
    return Math.min(window.devicePixelRatio || 1, this.isMobileDevice ? 1.5 : 2);
  }

  private ensureRoomEnvironment() {
    if (this.envTexture) return;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
  }

  get activeCharacter(): SceneCharacterSlot | null {
    return (
      this.characters.find((c) => c.id === this.activeCharacterId) ??
      this.characters[0] ??
      null
    );
  }

  get model(): LoadedMMDModel | null {
    return this.activeCharacter?.model ?? null;
  }

  get jiggleEngine(): JellyJiggleEngine {
    return this.activeCharacter?.jiggleEngine ?? this.fallbackJiggle;
  }

  getSaveKey(slot: SceneCharacterSlot): string {
    if (slot.model.cacheId) return slot.model.cacheId;
    if (slot.model.builtinVariant) return `builtin:${slot.model.builtinVariant}`;
    return `model:${slot.model.name}`;
  }

  getCastSummaries(): SceneCharacterSummary[] {
    return this.characters.map((c) => ({
      id: c.id,
      name: c.model.name,
      source: c.model.source,
      saveKey: this.getSaveKey(c),
      posX: c.posX,
      posZ: c.posZ,
      rotationY: c.rotationY,
      proportions: { ...c.bodyProportions },
    }));
  }

  exportCharacterSaveState(characterId?: string): SavedModelState | null {
    const slot = characterId
      ? this.characters.find((c) => c.id === characterId)
      : this.activeCharacter;
    if (!slot) return null;

    const partVisibility: Record<string, boolean> = {};
    for (const p of slot.model.parts) {
      partVisibility[p.id] = p.visible;
    }
    const poseOverrides: Record<string, BonePoseOffset> = {};
    slot.poseOverrides.forEach((v, k) => {
      poseOverrides[k] = { ...v };
    });
    const morphOverrides: Record<string, number> = {};
    slot.morphOverrides.forEach((v, k) => {
      morphOverrides[k] = v;
    });

    return {
      key: this.getSaveKey(slot),
      modelName: slot.model.name,
      proportions: { ...slot.bodyProportions },
      partVisibility,
      poseOverrides,
      morphOverrides,
      posX: slot.posX,
      posZ: slot.posZ,
      rotationY: slot.rotationY,
      shaderId: this.shaderId,
      shaderParams: { ...this.shaderParams },
      jellyConfig: {
        ...this.jellyConfig,
        parts: { ...this.jellyConfig.parts },
      },
      savedAt: Date.now(),
    };
  }

  applySavedModelState(saved: SavedModelState, characterId?: string) {
    const slot = characterId
      ? this.characters.find((c) => c.id === characterId)
      : this.activeCharacter;
    if (!slot) return;

    slot.bodyProportions = { ...saved.proportions };
    syncAnatomyUniforms(slot.uniforms, slot.model.anatomy, slot.model.modelHeight, slot.bodyProportions);

    for (const part of slot.model.parts) {
      if (part.id in saved.partVisibility) {
        const visible = Boolean(saved.partVisibility[part.id]);
        part.visible = visible;
        const mesh = slot.model.skinnedMeshes[part.meshIndex];
        const mats = mesh ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
        const mat = mats[part.materialIndex];
        if (mat) mat.visible = visible;
      }
    }

    slot.poseOverrides.clear();
    Object.entries(saved.poseOverrides || {}).forEach(([boneName, offset]) => {
      slot.poseOverrides.set(boneName, { ...offset });
    });

    slot.morphOverrides.clear();
    Object.entries(saved.morphOverrides || {}).forEach(([morphName, weight]) => {
      slot.morphOverrides.set(morphName, weight);
    });

    if (typeof saved.posX === 'number' && typeof saved.posZ === 'number') {
      slot.posX = saved.posX;
      slot.posZ = saved.posZ;
      slot.rotationY = saved.rotationY ?? slot.rotationY;
      if (saved.posX !== 0 || saved.posZ !== 0 || (saved.rotationY ?? 0) !== 0) {
        slot.manualPositioned = true;
      }
      slot.model.root.position.set(slot.posX, slot.model.baseY, slot.posZ);
      slot.model.root.rotation.y = slot.rotationY;
      slot.contactShadow.position.set(slot.posX, 0.008, slot.posZ);
    }

    this.callbacks.onCastChanged?.(
      this.getCastSummaries(),
      this.activeCharacterId || slot.id,
      this.model
    );
  }

  private createContactShadowTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    g.addColorStop(0, 'rgba(0,0,0,0.85)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.32)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }

  private createContactShadowMesh(): THREE.Mesh {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 0.95),
      new THREE.MeshBasicMaterial({
        map: this.contactShadowTex,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      })
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.008;
    return m;
  }

  private disposeSlot(slot: SceneCharacterSlot) {
    // Collect textures still referenced by OTHER remaining slots so shared textures stay intact
    const sharedTextures = new Set<THREE.Texture>();
    for (const other of this.characters) {
      if (other === slot) continue;
      other.model.originalMaterials.forEach((orig, mat) => {
        if (orig.map) sharedTextures.add(orig.map);
        const bMaps = mat.userData?.blinkMaps as THREE.Texture[] | undefined;
        if (Array.isArray(bMaps)) {
          for (const t of bMaps) sharedTextures.add(t);
        }
      });
    }

    const texturesToDispose = new Set<THREE.Texture>();
    slot.model.originalMaterials.forEach((orig, mat) => {
      if (orig.map && !sharedTextures.has(orig.map)) {
        texturesToDispose.add(orig.map);
      }
      const bMaps = mat.userData?.blinkMaps as THREE.Texture[] | undefined;
      if (Array.isArray(bMaps)) {
        for (const t of bMaps) {
          if (t && !sharedTextures.has(t)) texturesToDispose.add(t);
        }
      }
      mat.dispose();
    });
    texturesToDispose.forEach((tex) => tex.dispose());

    this.scene.remove(slot.model.root);
    slot.model.skinnedMeshes.forEach((m) => {
      m.geometry.dispose();
      m.skeleton?.dispose();
    });
    if (slot.skeletonHelper) {
      this.scene.remove(slot.skeletonHelper);
      slot.skeletonHelper.dispose();
    }
    this.scene.remove(slot.contactShadow);
    slot.contactShadow.geometry.dispose();
    (slot.contactShadow.material as THREE.Material).dispose();
  }

  private autoArrangeCast() {
    const n = this.characters.length;
    this.characters.forEach((slot, idx) => {
      if (slot.manualPositioned) return;
      if (n === 1) {
        slot.posX = 0;
        slot.posZ = 0;
      } else if (n === 2) {
        slot.posX = idx === 0 ? -0.52 : 0.52;
        slot.posZ = 0;
      } else if (n === 3) {
        slot.posX = (idx - 1) * 0.84;
        slot.posZ = idx === 1 ? 0.12 : -0.14;
      } else {
        const spacing = 0.78;
        slot.posX = (idx - (n - 1) / 2) * spacing;
        slot.posZ = idx % 2 === 0 ? 0.08 : -0.18;
      }
      slot.model.root.position.set(slot.posX, slot.model.baseY, slot.posZ);
      slot.model.root.rotation.y = slot.rotationY;
      slot.contactShadow.position.set(slot.posX, 0.008, slot.posZ);
    });
  }

  private buildHitBoneCache(bones: THREE.Bone[]): HitBoneCache {
    const find = (pred: (b: THREE.Bone) => boolean): THREE.Bone | null =>
      bones.find(pred) ?? null;

    return {
      headBone: find((b) => /^(頭|head)$/i.test(b.name.trim())),
      chestCenterBone:
        find((b) => /^(上半身2|upper_chest|spine2)$/i.test(b.name.trim())) ||
        find((b) => /^(上半身|upper_body|spine)$/i.test(b.name.trim())),
      chestLeftBone: find((b) => isBreastBone(b.name) && /(左|_l\b|\.l\b|left)/i.test(b.name)),
      chestRightBone: find((b) => isBreastBone(b.name) && /(右|_r\b|\.r\b|right)/i.test(b.name)),
      hipCenterBone:
        find((b) => /^(下半身|lower_body|lowerbody)$/i.test(b.name.trim())) ||
        find((b) => /^(腰|pelvis|hips)$/i.test(b.name.trim())),
      gluteLeftBone: find((b) => isGluteBone(b.name) && /(左|_l\b|\.l\b|left)/i.test(b.name)),
      gluteRightBone: find((b) => isGluteBone(b.name) && /(右|_r\b|\.r\b|right)/i.test(b.name)),
      thighLeftBone: find((b) => /^(左足|thigh_l|leg_l|l_leg|l_thigh)$/i.test(b.name.trim())),
      thighRightBone: find((b) => /^(右足|thigh_r|leg_r|r_leg|r_thigh)$/i.test(b.name.trim())),
      kneeLeftBone: find((b) => /^(左ひざ|左膝|knee_l|l_knee)$/i.test(b.name.trim())),
      kneeRightBone: find((b) => /^(右ひざ|右膝|knee_r|r_knee)$/i.test(b.name.trim())),
      armLeftBone: find((b) => /^(左腕|arm_l|upperarm_l|l_arm)$/i.test(b.name.trim())),
      elbowLeftBone: find((b) => /^(左ひじ|elbow_l|forearm_l|l_elbow)$/i.test(b.name.trim())),
      armRightBone: find((b) => /^(右腕|arm_r|upperarm_r|r_arm)$/i.test(b.name.trim())),
      elbowRightBone: find((b) => /^(右ひじ|elbow_r|forearm_r|r_elbow)$/i.test(b.name.trim())),
    };
  }

  private buildCharacterSlot(
    model: LoadedMMDModel,
    uniforms: JiggleShaderUniforms,
    existingTransform?: { posX: number; posZ: number; rotationY: number; manualPositioned: boolean }
  ): SceneCharacterSlot {
    const bonesByName = new Map<string, THREE.Bone>();
    const restPositions = new Map<THREE.Bone, THREE.Vector3>();
    const restQuaternions = new Map<THREE.Bone, THREE.Quaternion>();
    const boneList: THREE.Bone[] = [];
    const restPosList: THREE.Vector3[] = [];
    const restQuatList: THREE.Quaternion[] = [];
    const legIkLinkBones = new Set<THREE.Bone>();

    for (const b of model.bones) {
      bonesByName.set(b.name, b);
      bonesByName.set(b.name.toLowerCase(), b);
      const rp = b.position.clone();
      const rq = b.quaternion.clone();
      restPositions.set(b, rp);
      restQuaternions.set(b, rq);
      boneList.push(b);
      restPosList.push(rp);
      restQuatList.push(rq);
    }

    const resolvedGrants: ResolvedGrant[] = [];
    for (const g of model.grants) {
      const bone = model.bones[g.boneIndex];
      const parent = model.bones[g.parentIndex];
      if (!bone || !parent) continue;
      resolvedGrants.push({
        bone,
        parent,
        restP: restQuaternions.get(parent),
        restPos: restPositions.get(parent),
        ratio: g.ratio,
        grantRotation: g.grantRotation,
        grantTranslation: g.grantTranslation,
      });
    }

    for (const ik of model.iks) {
      const targetName = model.bones[ik.target]?.name || '';
      if (/足|つま先|foot|toe|leg/i.test(targetName)) {
        for (const link of ik.links) {
          const linkBone = model.bones[link.index];
          if (linkBone) legIkLinkBones.add(linkBone);
        }
      }
    }

    const bodyProportions = { ...DEFAULT_BODY_PROPORTIONS };
    syncAnatomyUniforms(uniforms, model.anatomy, model.modelHeight, bodyProportions);

    this.scene.add(model.root);
    model.root.updateMatrixWorld(true);

    const ikSolver =
      model.iks.length > 0 && model.skinnedMeshes[0]
        ? new CCDIKSolver(model.skinnedMeshes[0], model.iks as any)
        : null;

    const jiggleEngine = new JellyJiggleEngine();
    jiggleEngine.attachModel(model, uniforms);
    if (this.shaderId === 'metallic') {
      this.ensureRoomEnvironment();
    }
    applyShaderPresetToModel(model, this.shaderId, this.shaderParams, uniforms, this.envTexture);

    const skeletonHelper = new THREE.SkeletonHelper(model.root);
    skeletonHelper.visible = this.showSkeleton;
    // Only attach SkeletonHelper to scene when visible so Three.js skips per-frame bone line buffer rebuilds
    if (this.showSkeleton) {
      this.scene.add(skeletonHelper);
    }

    const contactShadow = this.createContactShadowMesh();
    this.scene.add(contactShadow);

    const slot: SceneCharacterSlot = {
      id: model.id,
      model,
      uniforms,
      jiggleEngine,
      bonesByName,
      boneList,
      restPosList,
      restQuatList,
      restPositions,
      restQuaternions,
      resolvedGrants,
      ikSolver,
      legIkLinkBones,
      hitBones: this.buildHitBoneCache(model.bones),
      faceAnim: this.buildFaceAnimState(model, this.characters.length),
      skeletonHelper,
      contactShadow,
      poseOverrides: new Map(),
      morphOverrides: new Map(),
      bodyProportions,
      posX: existingTransform?.posX ?? 0,
      posZ: existingTransform?.posZ ?? 0,
      rotationY: existingTransform?.rotationY ?? 0,
      manualPositioned: existingTransform?.manualPositioned ?? false,
      holdSwayPos: new THREE.Vector3(),
      holdSwayVel: new THREE.Vector3(),
      holdTargetSway: new THREE.Vector3(),
      holdYaw: 0,
      holdYawVel: 0,
      holdTargetYaw: 0,
      smoothHeadQuat: new THREE.Quaternion(),
      smoothNeckQuat: new THREE.Quaternion(),
    };

    model.root.position.set(slot.posX, model.baseY, slot.posZ);
    model.root.rotation.y = slot.rotationY;
    contactShadow.position.set(slot.posX, 0.008, slot.posZ);
    this.renderer.shadowMap.needsUpdate = true;

    return slot;
  }

  private mountModel(
    builder: (uniforms: JiggleShaderUniforms) => LoadedMMDModel,
    mode: 'replace' | 'add'
  ): LoadedMMDModel {
    const uniforms = createGlobalShaderUniforms();
    const model = builder(uniforms);
    const shouldReplace = mode === 'replace' && this.characters.length > 0;

    if (shouldReplace) {
      const target = this.activeCharacter || this.characters[0];
      const idx = this.characters.indexOf(target);
      const prevTransform = {
        posX: target.posX,
        posZ: target.posZ,
        rotationY: target.rotationY,
        manualPositioned: target.manualPositioned,
      };
      this.disposeSlot(target);
      const slot = this.buildCharacterSlot(model, uniforms, prevTransform);
      this.characters[idx] = slot;
      this.activeCharacterId = slot.id;
    } else {
      const slot = this.buildCharacterSlot(model, uniforms);
      this.characters.push(slot);
      this.activeCharacterId = slot.id;
      this.autoArrangeCast();
    }

    const h = model.modelHeight || 1.65;
    if (this.characters.length === 1 && shouldReplace === false) {
      this.camTransitionActive = false;
      this.camera.up.set(0, 1, 0);
      this.controls.target.set(0, h * 0.56, 0);
      this.camera.position.set(0, h * 0.68, h * 1.68);
    } else if (!shouldReplace && this.characters.length >= 2) {
      const spreadDist = Math.max(h * 1.85, h * (1.55 + this.characters.length * 0.42));
      this.camTransitionActive = false;
      this.controls.target.set(0, h * 0.56, 0);
      if (this.camera.position.length() < spreadDist) {
        this.camera.position.set(0, h * 0.72, spreadDist);
      }
    }

    if (this.cameraMode === 'free360') {
      this.controls.update();
    }

    const cast = this.getCastSummaries();
    this.callbacks.onModelLoaded?.(model, cast, this.activeCharacterId!);
    return model;
  }

  loadBuiltinModel(variant: 'aria_idol' | 'luna_cyber', mode: 'replace' | 'add' = 'replace') {
    return this.mountModel((uniforms) => {
      const m = createStudioMMDCharacter(variant, uniforms);
      m.builtinVariant = variant;
      return m;
    }, mode);
  }

  loadBinaryModel(
    buffer: ArrayBuffer,
    fileName: string,
    textures: Map<string, THREE.Texture>,
    mode: 'replace' | 'add' = 'replace',
    cacheId?: string
  ) {
    return this.mountModel((uniforms) => {
      const m = parsePMXOrPMD(buffer, fileName, textures, uniforms);
      if (cacheId) m.cacheId = cacheId;
      return m;
    }, mode);
  }

  clearAllCharacters() {
    this.characters.forEach((slot) => this.disposeSlot(slot));
    this.characters = [];
    this.activeCharacterId = null;
  }

  selectCharacter(characterId: string) {
    const slot = this.characters.find((c) => c.id === characterId);
    if (!slot) return;
    this.activeCharacterId = slot.id;
    this.callbacks.onCastChanged?.(this.getCastSummaries(), slot.id, slot.model);
  }

  removeCharacter(characterId: string) {
    if (this.characters.length <= 1) return;
    const idx = this.characters.findIndex((c) => c.id === characterId);
    if (idx === -1) return;
    const [removed] = this.characters.splice(idx, 1);
    this.disposeSlot(removed);
    if (this.activeCharacterId === characterId) {
      this.activeCharacterId = this.characters[Math.max(0, idx - 1)]?.id ?? this.characters[0]?.id ?? null;
    }
    this.autoArrangeCast();
    const active = this.activeCharacter;
    if (active) {
      this.callbacks.onCastChanged?.(this.getCastSummaries(), active.id, active.model);
    }
  }

  setBodyProportions(characterId: string, proportions: BodyProportions) {
    const slot = this.characters.find((c) => c.id === characterId) ?? this.activeCharacter;
    if (!slot) return;
    slot.bodyProportions = { ...proportions };
    syncAnatomyUniforms(slot.uniforms, slot.model.anatomy, slot.model.modelHeight, slot.bodyProportions);
    this.callbacks.onCastSummaryChanged?.(this.getCastSummaries());
  }

  setCharacterTransform(characterId: string, posX: number, posZ: number, rotationY: number) {
    const slot = this.characters.find((c) => c.id === characterId) ?? this.activeCharacter;
    if (!slot) return;
    slot.posX = posX;
    slot.posZ = posZ;
    slot.rotationY = rotationY;
    slot.manualPositioned = true;
    slot.model.root.position.set(posX, slot.model.baseY, posZ);
    slot.model.root.rotation.y = rotationY;
    slot.contactShadow.position.set(posX, 0.008, posZ);
    this.callbacks.onCastSummaryChanged?.(this.getCastSummaries());
  }

  injectImpulseAll(target: TapJiggleZone, strength = 1.35) {
    for (const slot of this.characters) {
      slot.jiggleEngine.injectImpulse(target, strength);
    }
  }

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.callbacks.onContextLost?.(true);
  };

  private onContextRestored = () => {
    this.callbacks.onContextLost?.(false);
  };

  private onCameraControlStart = () => {
    this.camTransitionActive = false;
  };

  private onPointerDown = (e: PointerEvent) => {
    this.pointerDownPos = { x: e.clientX, y: e.clientY, time: performance.now() };
  };

  private onPointerUp = (e: PointerEvent) => {
    const dx = e.clientX - this.pointerDownPos.x;
    const dy = e.clientY - this.pointerDownPos.y;
    const elapsed = performance.now() - this.pointerDownPos.time;
    if (elapsed >= 260 || dx * dx + dy * dy >= 64 || this.characters.length === 0) {
      return;
    }

    const hit = this.findHitTarget(e.clientX, e.clientY);
    if (hit) {
      if (hit.slot.id !== this.activeCharacterId) {
        this.selectCharacter(hit.slot.id);
      }
      hit.slot.jiggleEngine.injectImpulse(hit.zone, 1.45);
      this.callbacks.onPokeFeedback?.(hit.zone);
    }
  };

  private testSphereHit(
    ray: THREE.Ray,
    cx: number,
    cy: number,
    cz: number,
    radius: number
  ): number {
    _raySphereCenter.set(cx, cy, cz);
    _rayToCenter.subVectors(_raySphereCenter, ray.origin);
    const proj = _rayToCenter.dot(ray.direction);
    if (proj < 0) return Infinity;
    const distSq = _rayToCenter.lengthSq() - proj * proj;
    const rSq = radius * radius;
    if (distSq > rSq) return Infinity;
    return proj - Math.sqrt(rSq - distSq);
  }

  private findHitTarget(clientX: number, clientY: number): { slot: SceneCharacterSlot; zone: TapJiggleZone } | null {
    if (this.characters.length === 0) return null;

    const rect = this.renderer.domElement.getBoundingClientRect();
    _pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    _raycaster.setFromCamera(_pointerNdc, this.camera);
    const ray = _raycaster.ray;

    let bestSlot: SceneCharacterSlot | null = null;
    let bestZone: TapJiggleZone = 'all';
    let bestDist = Infinity;

    const considerBone = (
      slot: SceneCharacterSlot,
      zone: TapJiggleZone,
      bone: THREE.Bone | null,
      radius: number,
      offsetX = 0,
      offsetY = 0,
      offsetZ = 0
    ) => {
      if (!bone) return;
      bone.getWorldPosition(_hitBoneWorld);
      const t = this.testSphereHit(
        ray,
        _hitBoneWorld.x + offsetX,
        _hitBoneWorld.y + offsetY,
        _hitBoneWorld.z + offsetZ,
        radius
      );
      if (t < bestDist) {
        bestDist = t;
        bestSlot = slot;
        bestZone = zone;
      }
    };

    const considerMidpoint = (
      slot: SceneCharacterSlot,
      zone: TapJiggleZone,
      boneA: THREE.Bone | null,
      boneB: THREE.Bone | null,
      radius: number
    ) => {
      if (!boneA) return;
      boneA.getWorldPosition(_hitBoneWorld);
      if (boneB) {
        boneB.getWorldPosition(_hitBoneWorldB);
        _hitBoneWorld.lerp(_hitBoneWorldB, 0.5);
      }
      const t = this.testSphereHit(ray, _hitBoneWorld.x, _hitBoneWorld.y, _hitBoneWorld.z, radius);
      if (t < bestDist) {
        bestDist = t;
        bestSlot = slot;
        bestZone = zone;
      }
    };

    for (const slot of this.characters) {
      const h = slot.model.modelHeight || 1.65;
      const hb = slot.hitBones;
      const anat = slot.model.anatomy;
      const props = slot.bodyProportions;

      // Priority 1: Precise Chest L / R
      const boobRad = h * 0.088 * (0.85 + 0.2 * props.boobSize);
      if (hb.chestLeftBone) {
        considerBone(slot, 'chest_l', hb.chestLeftBone, boobRad);
      } else {
        _hitBoneWorld.set(anat.chestHalfX, anat.chestCenterY, anat.chestCenterZ).applyMatrix4(slot.model.root.matrixWorld);
        const t = this.testSphereHit(ray, _hitBoneWorld.x, _hitBoneWorld.y, _hitBoneWorld.z, boobRad);
        if (t < bestDist) { bestDist = t; bestSlot = slot; bestZone = 'chest_l'; }
      }
      if (hb.chestRightBone) {
        considerBone(slot, 'chest_r', hb.chestRightBone, boobRad);
      } else {
        _hitBoneWorld.set(-anat.chestHalfX, anat.chestCenterY, anat.chestCenterZ).applyMatrix4(slot.model.root.matrixWorld);
        const t = this.testSphereHit(ray, _hitBoneWorld.x, _hitBoneWorld.y, _hitBoneWorld.z, boobRad);
        if (t < bestDist) { bestDist = t; bestSlot = slot; bestZone = 'chest_r'; }
      }

      // Priority 2: Ass / Glutes L / R
      const assRad = h * 0.102 * (0.85 + 0.22 * props.assSize);
      if (hb.gluteLeftBone) {
        considerBone(slot, 'ass_l', hb.gluteLeftBone, assRad);
      } else {
        _hitBoneWorld.set(anat.hipHalfX, anat.hipCenterY, anat.hipCenterZ).applyMatrix4(slot.model.root.matrixWorld);
        const t = this.testSphereHit(ray, _hitBoneWorld.x, _hitBoneWorld.y, _hitBoneWorld.z, assRad);
        if (t < bestDist) { bestDist = t; bestSlot = slot; bestZone = 'ass_l'; }
      }
      if (hb.gluteRightBone) {
        considerBone(slot, 'ass_r', hb.gluteRightBone, assRad);
      } else {
        _hitBoneWorld.set(-anat.hipHalfX, anat.hipCenterY, anat.hipCenterZ).applyMatrix4(slot.model.root.matrixWorld);
        const t = this.testSphereHit(ray, _hitBoneWorld.x, _hitBoneWorld.y, _hitBoneWorld.z, assRad);
        if (t < bestDist) { bestDist = t; bestSlot = slot; bestZone = 'ass_r'; }
      }

      // Priority 3: Thighs L / R
      const thighRad = h * 0.105 * (0.85 + 0.2 * props.thighSize);
      considerMidpoint(slot, 'thigh_l', hb.thighLeftBone, hb.kneeLeftBone, thighRad);
      considerMidpoint(slot, 'thigh_r', hb.thighRightBone, hb.kneeRightBone, thighRad);

      // Priority 4: Belly / Waist
      considerMidpoint(slot, 'belly', hb.chestCenterBone, hb.hipCenterBone, h * 0.115);

      // Priority 5: Arms L / R
      considerMidpoint(slot, 'arm_l', hb.armLeftBone, hb.elbowLeftBone, h * 0.095);
      considerMidpoint(slot, 'arm_r', hb.armRightBone, hb.elbowRightBone, h * 0.095);

      // Priority 6: Head & Hair
      if (hb.headBone) {
        considerBone(slot, 'head', hb.headBone, h * 0.13);
      } else {
        _hitBoneWorld.set(0, h * 0.88, 0).applyMatrix4(slot.model.root.matrixWorld);
        const t = this.testSphereHit(ray, _hitBoneWorld.x, _hitBoneWorld.y, _hitBoneWorld.z, h * 0.13);
        if (t < bestDist) { bestDist = t; bestSlot = slot; bestZone = 'head'; }
      }

      // Broad Lower-Body / Full-Body fallback (calves / skirt / shoulders)
      if (hb.hipCenterBone) {
        considerBone(slot, 'hips', hb.hipCenterBone, h * 0.16);
      }
    }

    return bestSlot ? { slot: bestSlot, zone: bestZone } : null;
  }



  setVMDMotion(vmd: ParsedVMD | null) {
    this.activeVMD = vmd;
    this.currentTime = 0;
    for (const slot of this.characters) {
      this.resetBonesToRest(slot);
    }
  }

  resetBonesToRest(slot?: SceneCharacterSlot) {
    const target = slot ?? this.activeCharacter;
    if (!target) return;
    const bones = target.boneList;
    const restPos = target.restPosList;
    const restQuat = target.restQuatList;
    for (let i = 0; i < bones.length; i++) {
      const b = bones[i];
      b.position.copy(restPos[i]);
      b.quaternion.copy(restQuat[i]);
      b.scale.set(1, 1, 1);
    }
  }

  private buildFaceAnimState(model: LoadedMMDModel, slotOrder: number): FaceAnimState {
    const blinkTargets: FaceMorphTarget[] = [];
    const winkFallbacks: FaceMorphTarget[] = [];
    const smileMouthTargets: FaceMorphTarget[] = [];
    const smileEyeTargets: FaceMorphTarget[] = [];

    const isBlinkName = (s: string) => {
      const lower = s.toLowerCase();
      return (
        lower.includes('まばたき') ||
        lower.includes('目閉じ') ||
        lower.includes('目つぶり') ||
        lower.includes('目を閉じ') ||
        /^(blink|eye_?close[ds]?|eyes_?close[ds]?|close_?eyes?|eyeblink)/i.test(lower)
      );
    };

    const isWinkName = (s: string) => {
      const lower = s.toLowerCase();
      return (
        lower.includes('ウィンク') ||
        lower.includes('ウインク') ||
        /^(wink|wink_?[lr])/i.test(lower)
      );
    };

    const isSmileMouthName = (s: string) => {
      const lower = s.toLowerCase();
      return /にこり|にっこり|微笑|笑顔|口角|smile|happy_mouth|smirk/i.test(lower);
    };

    const isSmileEyeName = (s: string) => {
      const lower = s.toLowerCase();
      return /笑い|目笑い|なごみ|eye_smile|happy_eye|grin/i.test(lower);
    };

    for (const mesh of model.skinnedMeshes) {
      const dict = mesh.morphTargetDictionary;
      if (!dict) continue;
      const seenIndices = new Set<number>();

      for (const [name, idx] of Object.entries(dict)) {
        if (typeof idx !== 'number') continue;
        const clean = name.trim();
        if (isBlinkName(clean)) {
          if (!seenIndices.has(idx)) {
            blinkTargets.push({ mesh, idx, name: clean });
            seenIndices.add(idx);
          }
        } else if (isWinkName(clean)) {
          winkFallbacks.push({ mesh, idx, name: clean });
        } else if (isSmileMouthName(clean)) {
          if (!seenIndices.has(idx)) {
            smileMouthTargets.push({ mesh, idx, name: clean });
            seenIndices.add(idx);
          }
        } else if (isSmileEyeName(clean)) {
          if (!seenIndices.has(idx)) {
            smileEyeTargets.push({ mesh, idx, name: clean });
            seenIndices.add(idx);
          }
        }
      }
    }

    // If model has separate left/right winks but no combined blink morph, pair them cleanly
    if (blinkTargets.length === 0 && winkFallbacks.length > 0) {
      const used = new Set<number>();
      for (const w of winkFallbacks) {
        if (!used.has(w.idx)) {
          blinkTargets.push(w);
          used.add(w.idx);
          if (blinkTargets.length >= 2) break;
        }
      }
    }

    // If still no blink targets found on a custom PMX model, fallback to smiling eyes
    if (blinkTargets.length === 0 && smileEyeTargets.length > 0) {
      const used = new Set<number>();
      for (const se of smileEyeTargets) {
        if (!used.has(se.idx)) {
          blinkTargets.push(se);
          used.add(se.idx);
          if (blinkTargets.length >= 2) break;
        }
      }
    }

    let faceMaterial: THREE.MeshStandardMaterial | null = null;
    let blinkMaps: THREE.Texture[] | null = null;

    // Check originalMaterials first
    model.originalMaterials.forEach((_, mat) => {
      const std = mat as THREE.MeshStandardMaterial;
      if (Array.isArray(std.userData?.blinkMaps) && std.userData.blinkMaps.length === 3) {
        faceMaterial = std;
        blinkMaps = std.userData.blinkMaps as THREE.Texture[];
      }
    });

    // Also check skinnedMeshes materials directly for built-in models
    if (!faceMaterial) {
      for (const mesh of model.skinnedMeshes) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          const std = mat as THREE.MeshStandardMaterial;
          if (Array.isArray(std.userData?.blinkMaps) && std.userData.blinkMaps.length === 3) {
            faceMaterial = std;
            blinkMaps = std.userData.blinkMaps as THREE.Texture[];
            break;
          }
        }
        if (faceMaterial) break;
      }
    }

    return {
      blinkTargets,
      smileMouthTargets,
      smileEyeTargets,
      faceMaterial,
      blinkMaps,
      currentBlinkFrame: 0,
      blinkTimer: 0,
      nextBlinkAt: 1.1 + slotOrder * 1.35 + Math.random() * 1.8,
      blinkDuration: 0.16,
      isBlinking: false,
      doubleBlinkPending: false,
    };
  }

  private updateFaceAnimation(slot: SceneCharacterSlot, dt: number) {
    const fa = slot.faceAnim;
    const vmdMorphs = this.activeVMD?.morphFrames;

    // Advance natural periodic blink timer (always runs on real dt so she blinks at all times, playing or paused)
    fa.blinkTimer += dt;
    let blinkWeight = 0;

    if (!fa.isBlinking) {
      if (fa.blinkTimer >= fa.nextBlinkAt) {
        fa.isBlinking = true;
        fa.blinkTimer = 0;
        if (!fa.doubleBlinkPending && Math.random() < 0.18) {
          fa.doubleBlinkPending = true;
        }
      }
    } else {
      const p = fa.blinkTimer / fa.blinkDuration;
      if (p >= 1) {
        fa.isBlinking = false;
        fa.blinkTimer = 0;
        if (fa.doubleBlinkPending) {
          fa.doubleBlinkPending = false;
          fa.nextBlinkAt = 0.12;
        } else {
          fa.nextBlinkAt = 2.4 + Math.random() * 2.5;
        }
      } else if (p < 0.4) {
        blinkWeight = Math.sin((p / 0.4) * Math.PI * 0.5);
      } else if (p < 0.55) {
        blinkWeight = 1.0;
      } else {
        blinkWeight = Math.cos(((p - 0.55) / 0.45) * Math.PI * 0.5);
      }
    }

    // 1. Built-in character face texture blink frame swap (zero GPU texture re-upload)
    if (fa.faceMaterial && fa.blinkMaps) {
      const frame = blinkWeight < 0.25 ? 0 : blinkWeight < 0.72 ? 1 : 2;
      if (frame !== fa.currentBlinkFrame) {
        fa.currentBlinkFrame = frame;
        const targetTex = fa.blinkMaps[frame];
        fa.faceMaterial.map = targetTex;
        fa.faceMaterial.needsUpdate = true;
        for (const mesh of slot.model.skinnedMeshes) {
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            if ((m as any).userData?.blinkMaps) {
              (m as THREE.MeshStandardMaterial).map = targetTex;
            }
          }
        }
      }
    }

    // 2. Imported PMX/PMD blink morphs (layer with VMD so she blinks at all times, playing or paused)
    for (let i = 0; i < fa.blinkTargets.length; i++) {
      const t = fa.blinkTargets[i];
      if (slot.morphOverrides.has(t.name)) continue;
      if (t.mesh.morphTargetInfluences) {
        const vmdWeight = t.mesh.morphTargetInfluences[t.idx] || 0;
        t.mesh.morphTargetInfluences[t.idx] = Math.max(vmdWeight, blinkWeight);
      }
    }

    // 3. Pleasant natural resting smile (reduces gently during lip-sync & blinks so geometry never clips)
    const hasLipSync = Boolean(
      vmdMorphs &&
        (vmdMorphs.has('あ') || vmdMorphs.has('い') || vmdMorphs.has('う') || vmdMorphs.has('え') || vmdMorphs.has('お'))
    );
    const mouthSmileWeight = hasLipSync ? 0.28 : 0.44;
    for (let i = 0; i < fa.smileMouthTargets.length; i++) {
      const t = fa.smileMouthTargets[i];
      if (slot.morphOverrides.has(t.name)) continue;
      if (t.mesh.morphTargetInfluences) {
        const vmdWeight = t.mesh.morphTargetInfluences[t.idx] || 0;
        t.mesh.morphTargetInfluences[t.idx] = Math.max(vmdWeight, mouthSmileWeight);
      }
    }

    const eyeSmileBase = fa.smileMouthTargets.length > 0 ? 0.16 : 0.28;
    const eyeSmileWeight = eyeSmileBase * (1 - blinkWeight);
    for (let i = 0; i < fa.smileEyeTargets.length; i++) {
      const t = fa.smileEyeTargets[i];
      if (slot.morphOverrides.has(t.name)) continue;
      if (t.mesh.morphTargetInfluences) {
        const vmdWeight = t.mesh.morphTargetInfluences[t.idx] || 0;
        t.mesh.morphTargetInfluences[t.idx] = Math.max(vmdWeight, eyeSmileWeight);
      }
    }
  }

  private applyGrants(slot: SceneCharacterSlot) {
    const grants = slot.resolvedGrants;
    if (grants.length === 0) return;
    for (let i = 0; i < grants.length; i++) {
      const grant = grants[i];
      const bone = grant.bone;
      const parent = grant.parent;

      if (grant.grantRotation) {
        if (grant.restP) {
          _grantDeltaQ.copy(grant.restP).invert().multiply(parent.quaternion);
        } else {
          _grantDeltaQ.copy(parent.quaternion);
        }
        if (grant.ratio < 0) _grantDeltaQ.invert();
        const absRatio = Math.min(1, Math.abs(grant.ratio));
        _grantLerpQ.set(0, 0, 0, 1).slerp(_grantDeltaQ, absRatio);
        bone.quaternion.multiply(_grantLerpQ);
      }

      if (grant.grantTranslation && grant.restPos) {
        _grantVec.copy(parent.position).sub(grant.restPos).multiplyScalar(grant.ratio);
        bone.position.add(_grantVec);
      }
    }
  }

  setShader(id: ShaderId, params: ShaderParams) {
    this.shaderId = id;
    this.shaderParams = params;
    if (id === 'metallic') {
      this.ensureRoomEnvironment();
    }
    const rad = THREE.MathUtils.degToRad(params.lightAzimuth);
    this.keyLight.position.set(Math.sin(rad) * 4.2, 4.5, Math.cos(rad) * 4.2);
    for (const slot of this.characters) {
      applyShaderPresetToModel(slot.model, id, params, slot.uniforms, this.envTexture);
    }
  }

  setBackdrop(backdrop: StageBackdrop) {
    const floorMat = this.floorMesh.material as THREE.MeshLambertMaterial;
    if (backdrop === 'transparent_dark') {
      this.scene.background = null;
      this.scene.fog = null;
      this.floorMesh.visible = false;
      this.gridHelper.visible = false;
    } else if (backdrop === 'midnight_cyclorama') {
      this.scene.background = new THREE.Color(0x060913);
      this.scene.fog = new THREE.FogExp2(0x060913, 0.05);
      this.floorMesh.visible = true;
      floorMat.color.setHex(0x0b1020);
      this.gridHelper.visible = false;
    } else if (backdrop === 'studio_grid') {
      this.scene.background = new THREE.Color(0x0d1018);
      this.scene.fog = new THREE.FogExp2(0x0d1018, 0.045);
      this.floorMesh.visible = true;
      floorMat.color.setHex(0x131824);
      this.gridHelper.visible = true;
    } else {
      this.scene.background = new THREE.Color(0x0b0d12);
      this.scene.fog = new THREE.FogExp2(0x0b0d12, 0.045);
      this.floorMesh.visible = true;
      floorMat.color.setHex(0x11141e);
      this.gridHelper.visible = true;
    }
  }

  setShowSkeleton(show: boolean) {
    this.showSkeleton = show;
    for (const slot of this.characters) {
      if (slot.skeletonHelper) {
        slot.skeletonHelper.visible = show;
        if (show) {
          if (slot.skeletonHelper.parent !== this.scene) {
            this.scene.add(slot.skeletonHelper);
          }
        } else {
          this.scene.remove(slot.skeletonHelper);
        }
      }
    }
  }

  setPartVisibility(partId: string, visible: boolean) {
    const slot = this.activeCharacter;
    if (!slot) return;
    const part = slot.model.parts.find((p) => p.id === partId);
    if (!part) return;
    part.visible = visible;
    const mesh = slot.model.skinnedMeshes[part.meshIndex];
    if (!mesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const mat = mats[part.materialIndex];
    if (mat) mat.visible = visible;
  }

  setAllPartsVisible(visible: boolean) {
    const slot = this.activeCharacter;
    if (!slot) return;
    for (const part of slot.model.parts) {
      part.visible = visible;
      const mesh = slot.model.skinnedMeshes[part.meshIndex];
      const mats = mesh ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
      const mat = mats[part.materialIndex];
      if (mat) mat.visible = visible;
    }
  }

  setBonePoseOffset(boneName: string, offset: BonePoseOffset) {
    this.activeCharacter?.poseOverrides.set(boneName, offset);
  }

  clearPoseOverrides() {
    const slot = this.activeCharacter;
    if (!slot) return;
    slot.poseOverrides.clear();
    this.resetBonesToRest(slot);
  }

  setMorphWeight(morphName: string, weight: number) {
    this.activeCharacter?.morphOverrides.set(morphName, weight);
  }

  applyPosePreset(preset: 'idle' | 'model_pose' | 'hip_sway' | 't_pose') {
    const slot = this.activeCharacter;
    if (!slot) return;
    slot.poseOverrides.clear();
    if (preset === 't_pose') return;

    if (preset === 'model_pose') {
      slot.poseOverrides.set('腰', { rx: 0, ry: 0.22, rz: 0.08 });
      slot.poseOverrides.set('上半身', { rx: -0.05, ry: -0.18, rz: -0.06 });
      slot.poseOverrides.set('頭', { rx: 0.05, ry: -0.08, rz: 0.08 });
      slot.poseOverrides.set('左腕', { rx: 0.15, ry: 0, rz: 0.95 });
      slot.poseOverrides.set('左ひじ', { rx: 0, ry: 0, rz: 0.55 });
      slot.poseOverrides.set('右腕', { rx: 0.2, ry: 0, rz: -1.1 });
      slot.poseOverrides.set('右ひじ', { rx: -0.3, ry: 0, rz: -0.45 });
      slot.poseOverrides.set('左足', { rx: -0.08, ry: 0, rz: -0.04 });
      slot.poseOverrides.set('右足', { rx: 0.08, ry: 0, rz: 0.07 });
    } else if (preset === 'hip_sway') {
      slot.poseOverrides.set('腰', { rx: 0.06, ry: -0.25, rz: -0.22 });
      slot.poseOverrides.set('上半身', { rx: -0.06, ry: 0.22, rz: 0.18 });
      slot.poseOverrides.set('左腕', { rx: 0.25, ry: 0, rz: 0.85 });
      slot.poseOverrides.set('右腕', { rx: -0.1, ry: 0, rz: -0.95 });
      slot.jiggleEngine.injectImpulse('all', 1.35);
    } else {
      slot.poseOverrides.set('左腕', { rx: 0.05, ry: 0, rz: -1.05 });
      slot.poseOverrides.set('右腕', { rx: 0.05, ry: 0, rz: 1.05 });
    }
  }

  setCameraMode(mode: CameraViewMode) {
    this.camTransitionActive = false;
    this.cameraMode = mode;
    this.useVMDCamera = mode === 'vmd';

    if (mode === 'free360') {
      this.camera.up.set(0, 1, 0);
      this.controls.enabled = true;
      this.controls.update();
    } else {
      this.controls.enabled = false;
    }
  }

  setAutoOrbit360(enabled: boolean) {
    this.autoOrbit360 = enabled;
    this.controls.autoRotate = enabled;
    this.controls.autoRotateSpeed = 2.0;
  }

  setCameraPreset(preset: CameraPreset) {
    const h = this.model?.modelHeight || 1.65;
    const spread = this.characters.length > 1 ? 1 + (this.characters.length - 1) * 0.24 : 1;
    const dist = h * 1.68 * spread;
    const targetY = h * 0.56;

    if (this.cameraMode === 'vmd') {
      this.setCameraMode('free360');
    }

    _camGoalTarget.set(0, targetY, 0);
    this.camera.up.set(0, 1, 0);

    switch (preset) {
      case 'front':
        _camGoalPos.set(0, h * 0.68, dist);
        break;
      case 'back':
        _camGoalPos.set(0, h * 0.68, -dist);
        break;
      case 'left':
        _camGoalPos.set(dist, h * 0.68, 0);
        break;
      case 'right':
        _camGoalPos.set(-dist, h * 0.68, 0);
        break;
      case 'top':
        _camGoalPos.set(0, targetY + dist, 0.12);
        break;
      case 'under':
        _camGoalPos.set(0, Math.max(-0.4, targetY - dist * 0.72), dist * 0.58);
        break;
    }
    this.camTransitionActive = true;
  }

  resetCameraView() {
    const h = this.model?.modelHeight || 1.65;
    const spread = this.characters.length > 1 ? 1 + (this.characters.length - 1) * 0.24 : 1;
    this.camTransitionActive = false;
    this.setCameraMode('free360');
    this.camera.fov = 40;
    this.camera.up.set(0, 1, 0);
    this.camera.updateProjectionMatrix();
    this.controls.target.set(0, h * 0.56, 0);
    this.camera.position.set(0, h * 0.68, h * 1.68 * spread);
    this.controls.update();
  }

  capturePNG(transparentBg: boolean): string {
    const prevBg = this.scene.background;
    const prevFog = this.scene.fog;
    const prevFloor = this.floorMesh.visible;
    const prevGrid = this.gridHelper.visible;
    const prevShadows = this.characters.map((c) => c.contactShadow.visible);

    if (transparentBg) {
      this.scene.background = null;
      this.scene.fog = null;
      this.floorMesh.visible = false;
      this.gridHelper.visible = false;
      this.characters.forEach((c) => {
        c.contactShadow.visible = false;
      });
    }

    this.renderer.render(this.scene, this.camera);
    const dataUrl = this.renderer.domElement.toDataURL('image/png');

    if (transparentBg) {
      this.scene.background = prevBg;
      this.scene.fog = prevFog;
      this.floorMesh.visible = prevFloor;
      this.gridHelper.visible = prevGrid;
      this.characters.forEach((c, idx) => {
        c.contactShadow.visible = prevShadows[idx];
      });
    }
    return dataUrl;
  }

  start60FPSRecording(
    quality: VideoExportQuality,
    onComplete: (blob: Blob, ext: string) => void,
    onError: (msg: string) => void
  ): () => void {
    const canvas = this.renderer.domElement;
    if (typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      onError('Video MediaRecorder capture is not supported in this browser.');
      return () => {};
    }

    const origWidth = this.container.clientWidth || window.innerWidth;
    const origHeight = this.container.clientHeight || window.innerHeight;
    const aspect = origWidth / Math.max(1, origHeight);

    const is1080p = quality === '1080p_60' || quality === '1080p_30';
    const targetFps = quality === '720p_30' || quality === '1080p_30' ? 30 : 60;
    const shortEdgeTarget = is1080p ? 1080 : 720;
    const maxLongEdge = is1080p ? 2400 : 1600;

    let recW: number;
    let recH: number;
    if (aspect >= 1) {
      recH = shortEdgeTarget;
      recW = Math.round(shortEdgeTarget * aspect);
      if (recW > maxLongEdge) {
        const s = maxLongEdge / recW;
        recW = maxLongEdge;
        recH = Math.round(recH * s);
      }
    } else {
      recW = shortEdgeTarget;
      recH = Math.round(shortEdgeTarget / Math.max(0.25, aspect));
      if (recH > maxLongEdge) {
        const s = maxLongEdge / recH;
        recH = maxLongEdge;
        recW = Math.round(recW * s);
      }
    }
    // Enforce even macroblock-friendly dimensions for Helio G96 / H.264 / VP8 hardware encoders
    recW = Math.max(320, recW & ~1);
    recH = Math.max(320, recH & ~1);

    const bitrate =
      quality === '1080p_60'
        ? 9_000_000
        : quality === '1080p_30'
        ? 6_200_000
        : quality === '720p_60'
        ? 5_000_000
        : 3_200_000;

    this.isExportRecording = true;
    this.exportTargetFps = targetFps;
    this.exportAccumRawDt = 0;
    this.exportShadowInterval = targetFps === 30 ? 1 : is1080p ? 3 : 2;

    // Lock DPR to 1.0 so 720p/1080p never oversamples on high-DPI mobile screens
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(recW, recH, false);
    this.renderer.shadowMap.needsUpdate = true;

    const canvasStream = canvas.captureStream(targetFps);
    const audioTracks = audioSyncManager.getRecordingAudioTracks();
    const combinedStream = new MediaStream([
      ...canvasStream.getVideoTracks(),
      ...audioTracks,
    ]);

    // Prefer hardware-accelerated H.264 / VP8 encoders over CPU-heavy software VP9
    const mimeCandidates = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=avc1',
      'video/webm;codecs=h264,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp8',
      'video/webm',
    ];

    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';

    const restoreRenderer = () => {
      this.isExportRecording = false;
      this.exportTargetFps = 60;
      this.exportAccumRawDt = 0;
      canvasStream.getTracks().forEach((t) => t.stop());
      if (!this.disposed) {
        const w = this.container.clientWidth || window.innerWidth;
        const h = this.container.clientHeight || window.innerHeight;
        this.currentPixelRatio = this.computeTargetPixelRatio();
        this.renderer.setPixelRatio(this.currentPixelRatio);
        this.renderer.setSize(w, h);
        this.renderer.shadowMap.needsUpdate = true;
      }
    };

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(combinedStream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: bitrate,
        audioBitsPerSecond: 128_000,
      });
    } catch {
      restoreRenderer();
      onError('Could not initialize video encoder on this device.');
      return () => {};
    }

    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onstop = () => {
      restoreRenderer();
      const blob = new Blob(chunks, { type: mimeType || 'video/webm' });
      onComplete(blob, ext);
    };

    // Larger timeslice reduces main-thread Blob allocation spikes during recording
    recorder.start(2000);
    return () => {
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
    };
  }

  private startLoop() {
    const tick = () => {
      if (this.disposed) return;

      const now = performance.now();
      const frameRawDt = Math.min((now - this.lastTickMs) / 1000, 0.05);
      this.lastTickMs = now;
      this.frameCounter++;

      // True 30 FPS pacing optimization during 720p30 / 1080p30 recording:
      // skip odd VSyncs cleanly so CPU bone eval + Mali-G57 rendering run half as often
      if (this.isExportRecording && this.exportTargetFps === 30) {
        this.exportAccumRawDt += frameRawDt;
        if ((this.frameCounter & 1) === 1) {
          this.frameId = requestAnimationFrame(tick);
          return;
        }
      }

      const rawDt =
        this.isExportRecording && this.exportTargetFps === 30
          ? Math.min(this.exportAccumRawDt > 0 ? this.exportAccumRawDt : frameRawDt, 0.05)
          : frameRawDt;
      this.exportAccumRawDt = 0;
      const dt = rawDt * this.playbackSpeed;

      // Measure real FPS smoothly every ~500ms & adapt pixel ratio if GPU falls behind
      this.fpsFrameCount++;
      const fpsElapsed = now - this.fpsWindowStart;
      if (fpsElapsed >= 500) {
        const measuredFps = Math.round((this.fpsFrameCount * 1000) / fpsElapsed);
        this.callbacks.onFpsUpdate?.(measuredFps);

        if (!this.isSoftwareGl && !this.isExportRecording) {
          const maxDpr = this.computeTargetPixelRatio();
          const minDpr = this.isMobileDevice ? 1.0 : 1.25;
          if (measuredFps < 55) {
            this.highFpsStreak = 0;
            this.lowFpsStreak++;
            if (this.lowFpsStreak >= 2 && this.currentPixelRatio > minDpr) {
              this.currentPixelRatio = Math.max(minDpr, +(this.currentPixelRatio - 0.15).toFixed(2));
              this.renderer.setPixelRatio(this.currentPixelRatio);
              this.lowFpsStreak = 0;
            }
          } else if (measuredFps >= 59) {
            this.lowFpsStreak = 0;
            this.highFpsStreak++;
            if (this.highFpsStreak >= 4 && this.currentPixelRatio < maxDpr) {
              this.currentPixelRatio = Math.min(maxDpr, +(this.currentPixelRatio + 0.1).toFixed(2));
              this.renderer.setPixelRatio(this.currentPixelRatio);
              this.highFpsStreak = 0;
            }
          } else {
            this.lowFpsStreak = 0;
            this.highFpsStreak = 0;
          }
        }

        this.fpsFrameCount = 0;
        this.fpsWindowStart = now;
      }

      if (this.isPlaying && this.activeVMD) {
        this.currentTime = (this.currentTime + dt) % Math.max(0.1, this.activeVMD.duration);
      }

      const nowSec = now / 1000;
      const swayK = 145;
      const swayC = 17;
      if (this.holdGesture.holdActive) {
        const driveDecay = Math.exp(-9 * rawDt);
        this.holdGesture.driveX *= driveDecay;
        this.holdGesture.driveY *= driveDecay;
        this.holdGesture.driveZ *= driveDecay;
        this.holdGesture.yawDrive *= driveDecay;
      }

      // Update Camera & Free Look Orbit Dynamics first so jiggle engine reads current frame look velocity
      if (this.useVMDCamera && this.activeVMD && this.activeVMD.hasCamera) {
        evaluateVMDCameraAtTime(this.activeVMD, this.currentTime, this.camera, _camTarget, this.cameraAutoAdjust);
      } else {
        this.camera.up.set(0, 1, 0);
        if (this.camTransitionActive) {
          const dampAlpha = 1 - Math.exp(-9 * rawDt);
          this.controls.target.lerp(_camGoalTarget, dampAlpha);
          this.camera.position.lerp(_camGoalPos, dampAlpha);
          if (
            this.camera.position.distanceToSquared(_camGoalPos) < 0.0004 &&
            this.controls.target.distanceToSquared(_camGoalTarget) < 0.0004
          ) {
            this.camera.position.copy(_camGoalPos);
            this.controls.target.copy(_camGoalTarget);
            this.camTransitionActive = false;
          }
        }
        this.controls.update();

        // Track horizontal camera orbit velocity around target for free look swipe jiggle
        const camTarget = this.controls.target;
        const camRelX = this.camera.position.x - camTarget.x;
        const camRelZ = this.camera.position.z - camTarget.z;
        const currentCamAzimuth = Math.atan2(camRelX, camRelZ);

        if (!this.camAzimuthInitialized || this.camTransitionActive) {
          this.prevCamAzimuth = currentCamAzimuth;
          this.camAzimuthInitialized = true;
          this.smoothOrbitYawVel = 0;
        }

        let dAzimuth = currentCamAzimuth - this.prevCamAzimuth;
        while (dAzimuth > Math.PI) dAzimuth -= Math.PI * 2;
        while (dAzimuth < -Math.PI) dAzimuth += Math.PI * 2;

        if (Math.abs(dAzimuth) > 0.45) {
          this.prevCamAzimuth = currentCamAzimuth;
          this.smoothOrbitYawVel = 0;
          dAzimuth = 0;
        }

        const rawOrbitYawVel = rawDt > 0.001 ? dAzimuth / rawDt : 0;
        const orbitAlpha = 1 - Math.exp(-22 * rawDt);
        this.smoothOrbitYawVel += (rawOrbitYawVel - this.smoothOrbitYawVel) * orbitAlpha;
        this.prevCamAzimuth = currentCamAzimuth;
      }

      // Swiping left and right in free look triggers inertial jiggle on all soft-body parts
      const isFreeLookSwipe =
        !this.useVMDCamera &&
        this.cameraMode === 'free360' &&
        Math.abs(this.smoothOrbitYawVel) > 0.035;

      if (isFreeLookSwipe) {
        this.swipeDriveActive = true;
        this.camera.getWorldDirection(_camLookDir);
        _camRightVec.crossVectors(_camLookDir, this.camera.up).normalize();

        // Tangential acceleration opposite to orbit direction
        _camSwipeAccel.copy(_camRightVec).multiplyScalar(-this.smoothOrbitYawVel * 8.2);
        const swipeYaw = -this.smoothOrbitYawVel * 5.4;

        for (const slot of this.characters) {
          if (!this.holdGesture.holdActive) {
            slot.jiggleEngine.setExternalHoldDrive(
              true,
              'all',
              _camSwipeAccel.x,
              _camSwipeAccel.y,
              _camSwipeAccel.z,
              swipeYaw
            );
            slot.holdTargetYaw = THREE.MathUtils.clamp(-this.smoothOrbitYawVel * 0.065, -0.22, 0.22);
          }
        }
      } else if (this.swipeDriveActive) {
        this.swipeDriveActive = false;
        for (const slot of this.characters) {
          if (!this.holdGesture.holdActive) {
            slot.jiggleEngine.setExternalHoldDrive(false, 'all', 0, 0, 0, 0);
            slot.holdTargetYaw = 0;
          }
        }
      }

      for (const slot of this.characters) {
        slot.uniforms.uTime.value = nowSec;
        this.resetBonesToRest(slot);

        // Hold-on-model left/right sway + look spring (works even when motion playback is paused)
        if (this.holdGesture.holdActive && slot.id === this.holdGesture.slotId) {
          slot.jiggleEngine.setExternalHoldDrive(
            true,
            this.holdGesture.zone,
            this.holdGesture.driveX,
            this.holdGesture.driveY,
            this.holdGesture.driveZ,
            this.holdGesture.yawDrive
          );
        }
        const axSway = swayK * (slot.holdTargetSway.x - slot.holdSwayPos.x) - swayC * slot.holdSwayVel.x;
        const aySway = swayK * (slot.holdTargetSway.y - slot.holdSwayPos.y) - swayC * slot.holdSwayVel.y;
        const azSway = swayK * (slot.holdTargetSway.z - slot.holdSwayPos.z) - swayC * slot.holdSwayVel.z;
        slot.holdSwayVel.x += axSway * rawDt;
        slot.holdSwayVel.y += aySway * rawDt;
        slot.holdSwayVel.z += azSway * rawDt;
        slot.holdSwayPos.addScaledVector(slot.holdSwayVel, rawDt);

        const ayYaw = swayK * (slot.holdTargetYaw - slot.holdYaw) - swayC * slot.holdYawVel;
        slot.holdYawVel += ayYaw * rawDt;
        slot.holdYaw += slot.holdYawVel * rawDt;

        slot.model.root.position.set(
          slot.posX + slot.holdSwayPos.x,
          slot.model.baseY + slot.holdSwayPos.y,
          slot.posZ + slot.holdSwayPos.z
        );
        slot.model.root.rotation.y = slot.rotationY + slot.holdYaw;
        slot.contactShadow.position.set(
          slot.posX + slot.holdSwayPos.x,
          0.008,
          slot.posZ + slot.holdSwayPos.z
        );

        if (this.activeVMD) {
          evaluateVMDAtTime(
            this.activeVMD,
            this.currentTime,
            slot.bonesByName,
            slot.restPositions,
            slot.restQuaternions,
            slot.model.skinnedMeshes,
            slot.model.movableBones,
            this.activeVMD.hasFootIKMotion ? slot.legIkLinkBones : undefined
          );
        }

        this.updateFaceAnimation(slot, rawDt);

        if (this.gazeAtCamera) {
          const headBone = slot.bonesByName.get('頭') || slot.bonesByName.get('head') || slot.hitBones.headBone;
          if (headBone) {
            const headWorldY = slot.model.root.position.y + (slot.model.modelHeight || 1.65) * 0.84;
            const dx = this.camera.position.x - (slot.posX + slot.holdSwayPos.x);
            const dz = this.camera.position.z - (slot.posZ + slot.holdSwayPos.z);
            const dy = this.camera.position.y - headWorldY;

            // Normalize horizontal yaw angle relative to model facing direction
            let camAngleY = Math.atan2(dx, dz) - (slot.rotationY + slot.holdYaw);
            while (camAngleY > Math.PI) camAngleY -= Math.PI * 2;
            while (camAngleY < -Math.PI) camAngleY += Math.PI * 2;

            const horizDist = Math.sqrt(dx * dx + dz * dz);
            const camAngleX = Math.atan2(-dy, horizDist);

            // Natural human field of attention: if camera is behind or out of view, smoothly ease gaze back
            const gazeWeight = THREE.MathUtils.clamp((1.45 - Math.abs(camAngleY)) / 0.45, 0, 1);

            // Gentle natural angles: avoid stiff uncanny neck locks or robotic snapping
            const clampedPitch = THREE.MathUtils.clamp(camAngleX * 0.38, -0.28, 0.28) * gazeWeight;
            const clampedHeadYaw = THREE.MathUtils.clamp(camAngleY * 0.42, -0.45, 0.45) * gazeWeight;
            // Slight organic roll when glancing diagonally (human head natural tilt)
            const subtleRoll = -clampedHeadYaw * clampedPitch * 0.25;

            _poseEuler.set(clampedPitch, clampedHeadYaw, subtleRoll, 'XYZ');
            _poseQuat.setFromEuler(_poseEuler);
            slot.smoothHeadQuat.slerp(_poseQuat, 1 - Math.exp(-9 * rawDt));

            const clampedNeckYaw = THREE.MathUtils.clamp(camAngleY * 0.22, -0.22, 0.22) * gazeWeight;
            _poseEuler.set(clampedPitch * 0.35, clampedNeckYaw, 0, 'XYZ');
            _grantDeltaQ.setFromEuler(_poseEuler);
            slot.smoothNeckQuat.slerp(_grantDeltaQ, 1 - Math.exp(-8 * rawDt));
          } else {
            _poseQuat.set(0, 0, 0, 1);
            slot.smoothHeadQuat.slerp(_poseQuat, 1 - Math.exp(-8 * rawDt));
            slot.smoothNeckQuat.slerp(_poseQuat, 1 - Math.exp(-8 * rawDt));
          }
        } else {
          _poseQuat.set(0, 0, 0, 1);
          slot.smoothHeadQuat.slerp(_poseQuat, 1 - Math.exp(-8 * rawDt));
          slot.smoothNeckQuat.slerp(_poseQuat, 1 - Math.exp(-8 * rawDt));
        }

        const headBone = slot.bonesByName.get('頭') || slot.bonesByName.get('head') || slot.hitBones.headBone;
        if (headBone) {
          headBone.quaternion.multiply(slot.smoothHeadQuat);
        }
        const neckBone = slot.bonesByName.get('首') || slot.bonesByName.get('neck');
        if (neckBone) {
          neckBone.quaternion.multiply(slot.smoothNeckQuat);
        }

        if (slot.poseOverrides.size > 0) {
          slot.poseOverrides.forEach((offset, boneName) => {
            const bone = slot.bonesByName.get(boneName);
            if (bone) {
              _poseEuler.set(offset.rx, offset.ry, offset.rz, 'XYZ');
              _poseQuat.setFromEuler(_poseEuler);
              bone.quaternion.multiply(_poseQuat);
            }
          });
        }

        if (slot.morphOverrides.size > 0) {
          slot.morphOverrides.forEach((weight, morphName) => {
            for (const mesh of slot.model.skinnedMeshes) {
              const idx = mesh.morphTargetDictionary?.[morphName];
              if (idx !== undefined && mesh.morphTargetInfluences) {
                mesh.morphTargetInfluences[idx] = weight;
              }
            }
          });
        }

        if (slot.ikSolver && this.activeVMD?.hasFootIKMotion) {
          slot.model.root.updateMatrixWorld(false);
          slot.ikSolver.update();
        }
        this.applyGrants(slot);

        // Single clean world matrix sync post-IK so JellyJiggleEngine & Tap Hitboxes read exact transforms
        slot.model.root.updateMatrixWorld(true);
        slot.jiggleEngine.update(rawDt, this.jellyConfig, slot.uniforms, slot.model.modelHeight);
      }

      audioSyncManager.syncPlayback(this.isPlaying, this.currentTime, this.playbackSpeed);

      if (now - this.lastHudNotifyMs > 160) {
        this.lastHudNotifyMs = now;
        this.callbacks.onTimeUpdate?.(this.currentTime, this.activeVMD?.duration || 8.0);
      }

      if (this.isMobileDevice && !this.isSoftwareGl) {
        const interval = this.isExportRecording ? this.exportShadowInterval : 2;
        if (interval <= 1 || this.frameCounter % interval === 0) {
          this.renderer.shadowMap.needsUpdate = true;
        }
      }

      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    this.frameId = requestAnimationFrame(tick);
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private onWindowResize = () => {
    if (!this.container || this.disposed || this.isExportRecording) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.currentPixelRatio = this.computeTargetPixelRatio();
    this.renderer.setPixelRatio(this.currentPixelRatio);
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.needsUpdate = true;
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    clearTimeout(this.envWarmTimer);
    window.removeEventListener('resize', this.onWindowResize);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.onPointerUp);
    this.controls.removeEventListener('start', this.onCameraControlStart);
    this.controls.dispose();
    const allSlots = [...this.characters];
    this.characters = [];
    allSlots.forEach((slot) => this.disposeSlot(slot));
    this.envTexture?.dispose();
    this.contactShadowTex.dispose();
    audioSyncManager.stopProceduralGroove();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
