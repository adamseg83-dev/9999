import * as THREE from 'three';
import { JellyPhysicsConfig, JigglePartToggles, LoadedMMDModel, TapJiggleZone } from '../types';
import { JiggleShaderUniforms } from './ShaderLibrary';
import { isBreastBone, isGluteBone } from './PMXParser';

// Pre-allocated math scratch objects (zero GC per frame)
const _chestWorldPos = new THREE.Vector3();
const _hipWorldPos = new THREE.Vector3();
const _chestWorldQuat = new THREE.Quaternion();
const _hipWorldQuat = new THREE.Quaternion();
const _invQuat = new THREE.Quaternion();
const _deltaQuat = new THREE.Quaternion();
const _rootPos = new THREE.Vector3();
const _rawVel = new THREE.Vector3();
const _rawAccel = new THREE.Vector3();
const _rawAngVel = new THREE.Vector3();
const _rawAngAccel = new THREE.Vector3();
const _rawJerk = new THREE.Vector3();
const _localGrav = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _jiggleEuler = new THREE.Euler();
const _jiggleQuat = new THREE.Quaternion();
const _hipEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _thighEulerL = new THREE.Euler(0, 0, 0, 'XYZ');
const _thighEulerR = new THREE.Euler(0, 0, 0, 'XYZ');
const _scratchPos = new THREE.Vector3();
const _scratchScale = new THREE.Vector3();

export const DEFAULT_JIGGLE_PART_TOGGLES: JigglePartToggles = {
  boobs: true,
  ass: true,
  thighs: true,
  belly: false,
  arms: true,
  hair: true,
  skirt: true,
  head: true,
};

export const DEFAULT_JELLY_CONFIG_FACTORY: JellyPhysicsConfig = {
  enabled: true,
  engineMode: 'zzz_impact',
  // ZZZ Athletic Default Boob Physics
  chestFrequency: 4.40,
  chestDamping: 0.20,
  chestAmplitude: 2.10,
  chestSoftness: 1.25,
  // ZZZ Athletic Default Ass Physics
  hipFrequency: 2.30,
  hipDamping: 0.19,
  hipAmplitude: 2.05,
  hipSoftness: 1.20,
  thighAmplitude: 1.15,
  gravity: 0.70,
  hairSkirtSway: 0.72,
  jellySoftness: 1.25,
  centrifugalWhip: 1.40,
  parts: { ...DEFAULT_JIGGLE_PART_TOGGLES },
};

const USER_PHYSICS_DEFAULTS_KEY = 'mmd_studio_user_physics_defaults_v1';

export function loadUserJellyConfig(): JellyPhysicsConfig {
  const base: JellyPhysicsConfig = {
    ...DEFAULT_JELLY_CONFIG_FACTORY,
    parts: { ...DEFAULT_JELLY_CONFIG_FACTORY.parts },
  };
  try {
    const raw = localStorage.getItem(USER_PHYSICS_DEFAULTS_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return {
        ...base,
        ...parsed,
        parts: { ...base.parts, ...(parsed.parts || {}) },
      };
    }
  } catch {
    // ignore
  }
  return base;
}

export function saveUserJellyConfig(cfg: JellyPhysicsConfig): void {
  try {
    localStorage.setItem(USER_PHYSICS_DEFAULTS_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

export const DEFAULT_JELLY_CONFIG: JellyPhysicsConfig = loadUserJellyConfig();

interface SpringBoneNode {
  bone: THREE.Bone;
  restPos: THREE.Vector3;
  angle: THREE.Vector3;
  angVel: THREE.Vector3;
  rippleAngle: THREE.Vector3;
  rippleVel: THREE.Vector3;
  kind: 'chest' | 'hip' | 'hair' | 'skirt' | 'arm' | 'head';
  side: number; // -1 left (+X in MMD), 1 right (-X in MMD), 0 center
}

export class JellyJiggleEngine {
  private nodes: SpringBoneNode[] = [];
  private chestRefBone: THREE.Bone | null = null;
  private hipRefBone: THREE.Bone | null = null;
  private pelvisRotBone: THREE.Bone | null = null;
  private leftThighBone: THREE.Bone | null = null;
  private rightThighBone: THREE.Bone | null = null;
  private rootRef: THREE.Object3D | null = null;

  private hasChestBones = false;
  private hasHipBones = false;

  // Motion tracking state (2-pole filtered to kill 30fps VMD step noise)
  private prevChestWorld = new THREE.Vector3();
  private prevHipWorld = new THREE.Vector3();
  private prevChestQuat = new THREE.Quaternion();
  private prevHipQuat = new THREE.Quaternion();
  private smoothChestVel = new THREE.Vector3();
  private smoothHipVel = new THREE.Vector3();
  private smoothChestAngVel = new THREE.Vector3();
  private smoothHipAngVel = new THREE.Vector3();

  private localChestAccel = new THREE.Vector3();
  private localHipAccel = new THREE.Vector3();
  private localChestAngVel = new THREE.Vector3();
  private localHipAngVel = new THREE.Vector3();
  private localChestAngAccel = new THREE.Vector3();
  private localHipAngAccel = new THREE.Vector3();

  // Interactive Hold & Move/Look Right-Left External Impulse Drive
  private holdZone: TapJiggleZone = 'all';
  private holdActive = false;
  private holdWorldAccel = new THREE.Vector3();
  private holdYawAccel = 0;

  // Stride / Pelvic alternating walk phase tracking (for real Left-Up / Right-Down ass biomechanics)
  private prevThighPitchL = 0;
  private prevThighPitchR = 0;
  private smoothThighVelL = 0;
  private smoothThighVelR = 0;
  private smoothThighAccelL = 0;
  private smoothThighAccelR = 0;
  private prevHipRoll = 0;
  private smoothHipRollVel = 0;

  private initializedTracking = false;

  // Bilateral Gaussian Vertex Springs (full deformation on boneless PMX + subtle volume squish on boned models)
  private fallbackChestDispL = new THREE.Vector3();
  private fallbackChestVelL = new THREE.Vector3();
  private fallbackChestDispR = new THREE.Vector3();
  private fallbackChestVelR = new THREE.Vector3();

  private fallbackHipDispL = new THREE.Vector3();
  private fallbackHipVelL = new THREE.Vector3();
  private fallbackHipDispR = new THREE.Vector3();
  private fallbackHipVelR = new THREE.Vector3();

  // Dedicated Thigh & Belly soft-flesh springs (active on all models when toggled ON)
  private thighDispL = new THREE.Vector3();
  private thighVelL = new THREE.Vector3();
  private thighDispR = new THREE.Vector3();
  private thighVelR = new THREE.Vector3();
  private bellyDisp = new THREE.Vector3();
  private bellyVel = new THREE.Vector3();

  setExternalHoldDrive(active: boolean, zone: TapJiggleZone, worldAccelX: number, worldAccelY: number, worldAccelZ: number, yawAccel: number) {
    this.holdActive = active;
    this.holdZone = zone;
    if (active) {
      this.holdWorldAccel.set(worldAccelX, worldAccelY, worldAccelZ);
      this.holdYawAccel = yawAccel;
    } else {
      this.holdWorldAccel.set(0, 0, 0);
      this.holdYawAccel = 0;
    }
  }

  attachModel(model: LoadedMMDModel, uniforms: JiggleShaderUniforms) {
    this.nodes = [];
    this.chestRefBone = null;
    this.hipRefBone = null;
    this.pelvisRotBone = null;
    this.leftThighBone = null;
    this.rightThighBone = null;
    this.rootRef = model.root;
    this.initializedTracking = false;
    this.hasChestBones = false;
    this.hasHipBones = false;
    this.holdActive = false;
    this.holdWorldAccel.set(0, 0, 0);
    this.holdYawAccel = 0;

    this.localChestAccel.set(0, 0, 0);
    this.localHipAccel.set(0, 0, 0);
    this.localChestAngVel.set(0, 0, 0);
    this.localHipAngVel.set(0, 0, 0);
    this.localChestAngAccel.set(0, 0, 0);
    this.localHipAngAccel.set(0, 0, 0);
    this.smoothChestVel.set(0, 0, 0);
    this.smoothHipVel.set(0, 0, 0);
    this.smoothChestAngVel.set(0, 0, 0);
    this.smoothHipAngVel.set(0, 0, 0);
    this.prevThighPitchL = 0;
    this.prevThighPitchR = 0;
    this.smoothThighVelL = 0;
    this.smoothThighVelR = 0;
    this.smoothThighAccelL = 0;
    this.smoothThighAccelR = 0;
    this.prevHipRoll = 0;
    this.smoothHipRollVel = 0;

    this.fallbackChestDispL.set(0, 0, 0);
    this.fallbackChestVelL.set(0, 0, 0);
    this.fallbackChestDispR.set(0, 0, 0);
    this.fallbackChestVelR.set(0, 0, 0);
    this.fallbackHipDispL.set(0, 0, 0);
    this.fallbackHipVelL.set(0, 0, 0);
    this.fallbackHipDispR.set(0, 0, 0);
    this.fallbackHipVelR.set(0, 0, 0);
    this.thighDispL.set(0, 0, 0);
    this.thighVelL.set(0, 0, 0);
    this.thighDispR.set(0, 0, 0);
    this.thighVelR.set(0, 0, 0);
    this.bellyDisp.set(0, 0, 0);
    this.bellyVel.set(0, 0, 0);

    uniforms.uChestCenter.value.set(0, model.anatomy.chestCenterY, model.anatomy.chestCenterZ);
    uniforms.uHipCenter.value.set(0, model.anatomy.hipCenterY, model.anatomy.hipCenterZ);
    uniforms.uJiggleRadius.value = Math.max(0.22, model.modelHeight * 0.16);

    let chestPrio = 99;
    let hipPrio = 99;

    for (const bone of model.bones) {
      const n = bone.name.toLowerCase();

      if (n.includes('上半身2') || n.includes('upper_chest') || n === 'spine2') {
        if (chestPrio > 1) {
          this.chestRefBone = bone;
          chestPrio = 1;
        }
      } else if (n === '上半身' || n === 'upper_body' || n === 'spine') {
        if (chestPrio > 2) {
          this.chestRefBone = bone;
          chestPrio = 2;
        }
      }

      if (n.includes('下半身') || n.includes('lower_body') || n.includes('lowerbody')) {
        if (hipPrio > 1) {
          this.hipRefBone = bone;
          hipPrio = 1;
        }
      } else if (n.includes('腰') || n.includes('pelvis') || n.includes('hips')) {
        this.pelvisRotBone = bone;
        if (hipPrio > 2) {
          this.hipRefBone = bone;
          hipPrio = 2;
        }
      } else if (n === 'センター' || n === 'center') {
        if (hipPrio > 3) {
          this.hipRefBone = bone;
          hipPrio = 3;
        }
      }

      if (!this.leftThighBone && /^(左足|thigh_l|leg_l|l_leg|l_thigh)$/i.test(bone.name.trim())) {
        this.leftThighBone = bone;
      }
      if (!this.rightThighBone && /^(右足|thigh_r|leg_r|r_leg|r_thigh)$/i.test(bone.name.trim())) {
        this.rightThighBone = bone;
      }

      const isBreast = isBreastBone(bone.name);
      const isAss = isGluteBone(bone.name);
      const isSkirt = /スカート|skirt/i.test(bone.name);
      const isHairOrAcc =
        /髪|hair|ツイン|twin|tail|ribbon|リボン|アクセ|acc|ear|耳|wing|羽|マント|cape|ネクタイ|tie/i.test(bone.name);
      const isArm = /^(左腕|右腕|左ひじ|右ひじ|arm_l|arm_r|upperarm_l|upperarm_r|elbow_l|elbow_r)$/i.test(bone.name.trim());
      const isHead = /^(頭|首|head|neck)$/i.test(bone.name.trim());

      if (isBreast || isAss || isSkirt || isHairOrAcc || isArm || isHead) {
        if (isBreast) this.hasChestBones = true;
        if (isAss) this.hasHipBones = true;

        const side =
          /左|_l\b|\.l\b|left/i.test(bone.name)
            ? -1
            : /右|_r\b|\.r\b|right/i.test(bone.name)
            ? 1
            : 0;

        this.nodes.push({
          bone,
          restPos: bone.position.clone(),
          angle: new THREE.Vector3(),
          angVel: new THREE.Vector3(),
          rippleAngle: new THREE.Vector3(),
          rippleVel: new THREE.Vector3(),
          kind: isBreast
            ? 'chest'
            : isAss
            ? 'hip'
            : isSkirt
            ? 'skirt'
            : isArm
            ? 'arm'
            : isHead
            ? 'head'
            : 'hair',
          side,
        });
      }
    }

    if (!this.pelvisRotBone) this.pelvisRotBone = this.hipRefBone;

    uniforms.uUseVertexChest.value = 1.0;
    uniforms.uUseVertexHip.value = 1.0;
  }

  injectImpulse(target: TapJiggleZone, strength = 1.0) {
    const hitChestL = target === 'chest_l' || target === 'chest' || target === 'all';
    const hitChestR = target === 'chest_r' || target === 'chest' || target === 'all';
    const hitAssL = target === 'ass_l' || target === 'hips' || target === 'all';
    const hitAssR = target === 'ass_r' || target === 'hips' || target === 'all';
    const hitThighL = target === 'thigh_l' || target === 'all';
    const hitThighR = target === 'thigh_r' || target === 'all';
    const hitBelly = target === 'belly' || target === 'all';
    const hitArmL = target === 'arm_l' || target === 'all';
    const hitArmR = target === 'arm_r' || target === 'all';
    const hitHead = target === 'head' || target === 'all';

    // Smooth, weighty jelly impulses (calibrated so impacts sink & rebound slowly instead of snapping)
    if (hitChestL) {
      this.fallbackChestVelL.y -= 0.34 * strength;
      this.fallbackChestVelL.z += 0.28 * strength;
      this.fallbackChestVelL.x -= 0.14 * strength;
    }
    if (hitChestR) {
      this.fallbackChestVelR.y -= 0.34 * strength;
      this.fallbackChestVelR.z += 0.28 * strength;
      this.fallbackChestVelR.x += 0.14 * strength;
    }
    if (hitAssL) {
      this.fallbackHipVelL.y -= 0.56 * strength;
      this.fallbackHipVelL.z -= 0.48 * strength;
    }
    if (hitAssR) {
      this.fallbackHipVelR.y -= 0.56 * strength;
      this.fallbackHipVelR.z -= 0.48 * strength;
    }
    if (hitThighL) {
      this.thighVelL.y -= 0.34 * strength;
      this.thighVelL.x += 0.22 * strength;
      this.thighVelL.z += 0.20 * strength;
    }
    if (hitThighR) {
      this.thighVelR.y -= 0.34 * strength;
      this.thighVelR.x -= 0.22 * strength;
      this.thighVelR.z += 0.20 * strength;
    }
    if (hitBelly) {
      this.bellyVel.z -= 0.30 * strength;
      this.bellyVel.y -= 0.20 * strength;
    }

    for (const node of this.nodes) {
      if (node.kind === 'chest') {
        const match =
          target === 'chest' ||
          target === 'all' ||
          (target === 'chest_l' && node.side <= 0) ||
          (target === 'chest_r' && node.side >= 0);
        if (match) {
          // Deep slow-jelly drop + subtle outward bounce + trailing ripple wave
          node.angVel.x += 5.2 * strength;
          node.angVel.y += (node.side !== 0 ? -node.side * 3.2 : 0) * strength;
          node.angVel.z += (node.side !== 0 ? node.side * 2.4 : 0) * strength;
          node.rippleVel.x += 4.2 * strength;
          node.rippleVel.y += (node.side !== 0 ? -node.side * 2.8 : 0) * strength;
          node.rippleVel.z += (node.side !== 0 ? node.side * 2.0 : 0) * strength;
        }
      } else if (node.kind === 'hip') {
        const match =
          target === 'hips' ||
          target === 'all' ||
          (target === 'ass_l' && node.side <= 0) ||
          (target === 'ass_r' && node.side >= 0) ||
          (target === 'thigh_l' && node.side <= 0) ||
          (target === 'thigh_r' && node.side >= 0);
        const mult = target === 'thigh_l' || target === 'thigh_r' ? 0.55 : 1.0;
        if (match) {
          node.angVel.x -= 6.8 * strength * mult;
          node.angVel.y += (node.side !== 0 ? node.side * 3.8 : 0) * strength * mult;
          node.angVel.z += (node.side !== 0 ? -node.side * 2.8 : 0) * strength * mult;
          node.rippleVel.x -= 5.8 * strength * mult;
          node.rippleVel.y += (node.side !== 0 ? node.side * 3.4 : 0) * strength * mult;
        }
      } else if (node.kind === 'arm') {
        const match =
          target === 'all' ||
          (hitArmL && node.side <= 0) ||
          (hitArmR && node.side >= 0);
        if (match) {
          node.angVel.z += (node.side !== 0 ? node.side * 2.8 : 2.2) * strength;
          node.angVel.x += 2.2 * strength;
        }
      } else if (node.kind === 'head' && hitHead) {
        node.angVel.x += 2.4 * strength;
        node.angVel.z += 1.6 * strength;
      } else if (node.kind === 'hair' || node.kind === 'skirt') {
        if (target === 'all' || hitHead || hitAssL || hitAssR) {
          node.angVel.x += 2.8 * strength;
          node.angVel.z += (node.side !== 0 ? node.side * 2.2 : 1.4) * strength;
        }
      }
    }
  }

  update(dt: number, config: JellyPhysicsConfig, uniforms: JiggleShaderUniforms, modelHeight = 1.65) {
    const parts: JigglePartToggles = config.parts || DEFAULT_JIGGLE_PART_TOGGLES;

    if (!config.enabled) {
      uniforms.uUseVertexChest.value = 0;
      uniforms.uUseVertexHip.value = 0;
      uniforms.uUseVertexThigh.value = 0;
      uniforms.uUseVertexBelly.value = 0;
      uniforms.uChestOffsetL.value.set(0, 0, 0);
      uniforms.uChestOffsetR.value.set(0, 0, 0);
      uniforms.uHipOffsetL.value.set(0, 0, 0);
      uniforms.uHipOffsetR.value.set(0, 0, 0);
      uniforms.uThighOffsetL.value.set(0, 0, 0);
      uniforms.uThighOffsetR.value.set(0, 0, 0);
      uniforms.uBellyOffset.value.set(0, 0, 0);
      return;
    }

    // Keep soft-tissue vertex squish active on all models (100% boneless, subtle volume squish on boned)
    uniforms.uUseVertexChest.value = parts.boobs ? 1.0 : 0.0;
    uniforms.uUseVertexHip.value = parts.ass ? 1.0 : 0.0;
    uniforms.uUseVertexThigh.value = parts.thighs ? 1.0 : 0.0;
    uniforms.uUseVertexBelly.value = parts.belly ? 1.0 : 0.0;

    const clampedDt = Math.max(0.002, Math.min(dt, 0.033));
    const maxFreq = Math.max(config.chestFrequency, config.hipFrequency);
    const subSteps = clampedDt > 0.014 || maxFreq > 3.5 ? (clampedDt > 0.018 ? 3 : 2) : 1;
    const h = clampedDt / subSteps;

    if (this.chestRefBone) {
      this.chestRefBone.matrixWorld.decompose(_chestWorldPos, _chestWorldQuat, _scratchScale);
    } else if (this.rootRef) {
      this.rootRef.matrixWorld.decompose(_rootPos, _chestWorldQuat, _scratchScale);
      _chestWorldPos.set(_rootPos.x, _rootPos.y + modelHeight * 0.72, _rootPos.z);
    }

    if (this.hipRefBone) {
      this.hipRefBone.matrixWorld.decompose(_hipWorldPos, _hipWorldQuat, _scratchScale);
    } else if (this.rootRef) {
      this.rootRef.matrixWorld.decompose(_rootPos, _hipWorldQuat, _scratchScale);
      _hipWorldPos.set(_rootPos.x, _rootPos.y + modelHeight * 0.50, _rootPos.z);
    }
    void _scratchPos;

    // Track left/right thigh pitch & pelvic roll for real-life alternating walk/stride glute sway
    let thighPitchL = 0;
    let thighPitchR = 0;
    if (this.leftThighBone) {
      _thighEulerL.setFromQuaternion(this.leftThighBone.quaternion, 'XYZ');
      thighPitchL = _thighEulerL.x;
    }
    if (this.rightThighBone) {
      _thighEulerR.setFromQuaternion(this.rightThighBone.quaternion, 'XYZ');
      thighPitchR = _thighEulerR.x;
    }
    let hipRoll = 0;
    if (this.pelvisRotBone) {
      _hipEuler.setFromQuaternion(this.pelvisRotBone.quaternion, 'YXZ');
      hipRoll = _hipEuler.z;
    }

    if (!this.initializedTracking) {
      this.prevChestWorld.copy(_chestWorldPos);
      this.prevHipWorld.copy(_hipWorldPos);
      this.prevChestQuat.copy(_chestWorldQuat);
      this.prevHipQuat.copy(_hipWorldQuat);
      this.smoothChestVel.set(0, 0, 0);
      this.smoothHipVel.set(0, 0, 0);
      this.smoothChestAngVel.set(0, 0, 0);
      this.smoothHipAngVel.set(0, 0, 0);
      this.prevThighPitchL = thighPitchL;
      this.prevThighPitchR = thighPitchR;
      this.prevHipRoll = hipRoll;
      this.initializedTracking = true;
    }

    const invDt = 1 / clampedDt;
    // 2-pole low-pass filtering eliminates 30fps VMD frame discretization spikes & sharp walk cusps
    const velAlpha = 1 - Math.exp(-15 * clampedDt);
    const accAlpha = 1 - Math.exp(-12 * clampedDt);
    const hipAccAlpha = 1 - Math.exp(-16 * clampedDt);

    // --- Thigh & Pelvic Roll Stride Signals ---
    const rawThighVelL = THREE.MathUtils.clamp((thighPitchL - this.prevThighPitchL) * invDt, -12, 12);
    const rawThighVelR = THREE.MathUtils.clamp((thighPitchR - this.prevThighPitchR) * invDt, -12, 12);
    const prevSmoothVelL = this.smoothThighVelL;
    const prevSmoothVelR = this.smoothThighVelR;
    this.smoothThighVelL += (rawThighVelL - this.smoothThighVelL) * velAlpha;
    this.smoothThighVelR += (rawThighVelR - this.smoothThighVelR) * velAlpha;
    const rawThighAccL = THREE.MathUtils.clamp((this.smoothThighVelL - prevSmoothVelL) * invDt, -50, 50);
    const rawThighAccR = THREE.MathUtils.clamp((this.smoothThighVelR - prevSmoothVelR) * invDt, -50, 50);
    this.smoothThighAccelL += (rawThighAccL - this.smoothThighAccelL) * accAlpha;
    this.smoothThighAccelR += (rawThighAccR - this.smoothThighAccelR) * accAlpha;
    this.prevThighPitchL = thighPitchL;
    this.prevThighPitchR = thighPitchR;

    const rawHipRollVel = THREE.MathUtils.clamp((hipRoll - this.prevHipRoll) * invDt, -10, 10);
    this.smoothHipRollVel += (rawHipRollVel - this.smoothHipRollVel) * velAlpha;
    this.prevHipRoll = hipRoll;

    // --- Chest smooth linear & angular inertia (no noisy 3rd-derivative jerk) ---
    _rawVel.subVectors(_chestWorldPos, this.prevChestWorld).multiplyScalar(invDt);
    _rawAccel.subVectors(_rawVel, this.smoothChestVel).multiplyScalar(invDt);
    this.smoothChestVel.lerp(_rawVel, velAlpha);
    this.prevChestWorld.copy(_chestWorldPos);

    if (this.holdActive) {
      const chestHoldWeight =
        this.holdZone === 'chest' || this.holdZone === 'chest_l' || this.holdZone === 'chest_r'
          ? 1.55
          : 1.0;
      _rawAccel.addScaledVector(this.holdWorldAccel, chestHoldWeight);
    }

    // Soft-compress vertical step cusps so walks glide smoothly while keeping dance/drop impacts rich
    _rawAccel.y = Math.tanh(_rawAccel.y / 6.0) * 6.0;
    _rawAccel.clampLength(0, 22);

    _invQuat.copy(this.prevChestQuat).invert();
    _deltaQuat.multiplyQuaternions(_chestWorldQuat, _invQuat);
    if (_deltaQuat.w < 0) _deltaQuat.set(-_deltaQuat.x, -_deltaQuat.y, -_deltaQuat.z, -_deltaQuat.w);
    _rawAngVel.set(_deltaQuat.x, _deltaQuat.y, _deltaQuat.z).multiplyScalar(2 * invDt);
    _rawAngAccel.subVectors(_rawAngVel, this.smoothChestAngVel).multiplyScalar(invDt);
    this.smoothChestAngVel.lerp(_rawAngVel, velAlpha);
    _rawAngAccel.clampLength(0, 60);
    this.prevChestQuat.copy(_chestWorldQuat);

    _invQuat.copy(_chestWorldQuat).invert();
    _rawAccel.applyQuaternion(_invQuat);
    _rawAngAccel.applyQuaternion(_invQuat);
    this.localChestAngVel.copy(this.smoothChestAngVel).applyQuaternion(_invQuat);
    this.localChestAccel.lerp(_rawAccel, accAlpha);
    this.localChestAngAccel.lerp(_rawAngAccel, accAlpha);

    // Local gravity tilt vector on chest (creates natural sag/shift on dance leans)
    _localGrav.copy(_worldUp).applyQuaternion(_invQuat);

    // --- Hip / Pelvis smooth linear & angular inertia ---
    _rawVel.subVectors(_hipWorldPos, this.prevHipWorld).multiplyScalar(invDt);
    _rawAccel.subVectors(_rawVel, this.smoothHipVel).multiplyScalar(invDt);
    this.smoothHipVel.lerp(_rawVel, velAlpha);
    this.prevHipWorld.copy(_hipWorldPos);

    if (this.holdActive) {
      const hipHoldWeight =
        this.holdZone === 'hips' || this.holdZone === 'ass_l' || this.holdZone === 'ass_r'
          ? 1.55
          : 1.0;
      _rawAccel.addScaledVector(this.holdWorldAccel, hipHoldWeight);
    }
    _rawAccel.clampLength(0, 32);

    _invQuat.copy(this.prevHipQuat).invert();
    _deltaQuat.multiplyQuaternions(_hipWorldQuat, _invQuat);
    if (_deltaQuat.w < 0) _deltaQuat.set(-_deltaQuat.x, -_deltaQuat.y, -_deltaQuat.z, -_deltaQuat.w);
    _rawAngVel.set(_deltaQuat.x, _deltaQuat.y, _deltaQuat.z).multiplyScalar(2 * invDt);
    _rawAngAccel.subVectors(_rawAngVel, this.smoothHipAngVel).multiplyScalar(invDt);
    this.smoothHipAngVel.lerp(_rawAngVel, velAlpha);
    _rawAngAccel.clampLength(0, 85);
    this.prevHipQuat.copy(_hipWorldQuat);

    _invQuat.copy(_hipWorldQuat).invert();
    _rawAccel.applyQuaternion(_invQuat);
    _rawAngAccel.applyQuaternion(_invQuat);
    this.localHipAngVel.copy(this.smoothHipAngVel).applyQuaternion(_invQuat);
    this.localHipAccel.lerp(_rawAccel, hipAccAlpha);
    this.localHipAngAccel.lerp(_rawAngAccel, hipAccAlpha);

    // Spring parameters
    const isExperimentV2 = config.engineMode === 'experiment_v2';
    const isZZZ = config.engineMode === 'zzz_impact';
    const hasSecondaryDynamics = isExperimentV2 || isZZZ;
    const chestSoft = config.chestSoftness ?? config.jellySoftness ?? 1.65;
    const hipSoft = config.hipSoftness ?? config.jellySoftness ?? 1.65;
    const whipGain = config.centrifugalWhip ?? 1.25;

    const omegaChest = Math.PI * 2 * config.chestFrequency;
    const kChest = omegaChest * omegaChest;
    const cChest = 2 * config.chestDamping * omegaChest;

    const omegaHip = Math.PI * 2 * config.hipFrequency;
    const kHip = omegaHip * omegaHip;
    const cHip = 2 * config.hipDamping * omegaHip;

    // Secondary ripple/squash wave (in ZZZ: punchy impact & rapid athletic settle)
    const omegaChestRipple = omegaChest * (isZZZ ? 1.75 : 1.42);
    const kChestRipple = omegaChestRipple * omegaChestRipple;
    const cChestRipple = 2 * Math.max(isZZZ ? 0.38 : 0.18, config.chestDamping * (isZZZ ? 2.2 : 1.45)) * omegaChestRipple;
    const chestCouplingK = kChest * (isZZZ ? 0.65 : 0.48);

    const omegaHipRipple = omegaHip * (isZZZ ? 1.80 : 1.48);
    const kHipRipple = omegaHipRipple * omegaHipRipple;
    const cHipRipple = 2 * Math.max(isZZZ ? 0.36 : 0.16, config.hipDamping * (isZZZ ? 2.2 : 1.45)) * omegaHipRipple;
    const hipCouplingK = kHip * (isZZZ ? 0.60 : 0.45);

    const omegaSway = Math.PI * 2 * 1.85;
    const kSway = omegaSway * omegaSway;
    const cSway = 2 * 0.36 * omegaSway;

    const spinSpeedSq =
      this.smoothHipAngVel.x * this.smoothHipAngVel.x +
      this.smoothHipAngVel.y * this.smoothHipAngVel.y +
      this.smoothHipAngVel.z * this.smoothHipAngVel.z;

    const chestSpinSpeedSq =
      this.smoothChestAngVel.x * this.smoothChestAngVel.x +
      this.smoothChestAngVel.y * this.smoothChestAngVel.y +
      this.smoothChestAngVel.z * this.smoothChestAngVel.z;

    // Alternating stride phase signal for realistic Left-Up / Right-Down glute swing during walks
    const thighAngleDiff = thighPitchL - thighPitchR;
    const thighVelDiff = this.smoothThighVelL - this.smoothThighVelR;

    let chestBoneAvgX = 0;
    let chestBoneAvgY = 0;
    let chestBoneAvgZ = 0;
    let chestBoneCount = 0;
    let hipBoneAvgX = 0;
    let hipBoneAvgY = 0;
    let hipBoneAvgZ = 0;
    let hipBoneCount = 0;

    for (const node of this.nodes) {
      if (node.kind === 'hair' || node.kind === 'skirt') {
        const enabled = node.kind === 'hair' ? parts.hair : parts.skirt;
        if (!enabled) {
          node.angle.set(0, 0, 0);
          node.angVel.set(0, 0, 0);
          node.bone.position.copy(node.restPos);
          continue;
        }
        const acc = node.kind === 'skirt' ? this.localHipAccel : this.localChestAccel;
        const angAcc = node.kind === 'skirt' ? this.localHipAngAccel : this.localChestAngAccel;
        const gain = config.hairSkirtSway;
        const maxSway = node.kind === 'skirt' ? 0.22 : 0.16;

        const torqueX = (acc.z * 1.8 + acc.y * 0.60 + angAcc.x * 0.30) * gain;
        const torqueY = (-acc.x * 1.6 - this.localChestAngVel.y * 1.2 + angAcc.y * 0.32) * gain;
        const torqueZ = (-acc.x * 2.0 - angAcc.z * 0.42) * gain;

        for (let s = 0; s < subSteps; s++) {
          const speed = node.angVel.length();
          const cEff = cSway + 0.10 * speed;
          const ax = -kSway * node.angle.x * (1 + 5 * node.angle.x * node.angle.x) - cEff * node.angVel.x + torqueX;
          const ay = -kSway * node.angle.y * (1 + 5 * node.angle.y * node.angle.y) - cEff * node.angVel.y + torqueY;
          const az = -kSway * node.angle.z * (1 + 5 * node.angle.z * node.angle.z) - cEff * node.angVel.z + torqueZ;
          node.angVel.x += ax * h;
          node.angVel.y += ay * h;
          node.angVel.z += az * h;
          node.angle.x += node.angVel.x * h;
          node.angle.y += node.angVel.y * h;
          node.angle.z += node.angVel.z * h;
        }

        node.bone.position.copy(node.restPos);
        _jiggleEuler.set(
          maxSway * Math.tanh(node.angle.x / maxSway),
          maxSway * 0.85 * Math.tanh(node.angle.y / (maxSway * 0.85)),
          maxSway * Math.tanh(node.angle.z / maxSway),
          'XYZ'
        );
        _jiggleQuat.setFromEuler(_jiggleEuler);
        node.bone.quaternion.multiply(_jiggleQuat);
        continue;
      }

      if (node.kind === 'arm' || node.kind === 'head') {
        const enabled = node.kind === 'arm' ? parts.arms : parts.head;
        if (!enabled) {
          node.angle.set(0, 0, 0);
          node.angVel.set(0, 0, 0);
          node.bone.position.copy(node.restPos);
          continue;
        }
        const omegaPart = Math.PI * 2 * (node.kind === 'arm' ? 2.2 : 2.5);
        const kPart = omegaPart * omegaPart;
        const cPart = 2 * 0.42 * omegaPart;
        const maxPart = node.kind === 'arm' ? 0.08 : 0.055;
        const driveGain = node.kind === 'arm' ? 0.45 : 0.30;

        const torqueX = (this.localChestAccel.z * 0.60 + this.localChestAngAccel.x * 0.22) * driveGain;
        const torqueY = (-this.localChestAccel.x * 0.55 - this.localChestAngVel.y * 1.2) * driveGain;
        const torqueZ = (-this.localChestAccel.x * 0.65 + (node.side !== 0 ? node.side * this.localChestAccel.y * 0.30 : 0)) * driveGain;

        for (let s = 0; s < subSteps; s++) {
          const ax = -kPart * node.angle.x - cPart * node.angVel.x + torqueX;
          const ay = -kPart * node.angle.y - cPart * node.angVel.y + torqueY;
          const az = -kPart * node.angle.z - cPart * node.angVel.z + torqueZ;
          node.angVel.x += ax * h;
          node.angVel.y += ay * h;
          node.angVel.z += az * h;
          node.angle.x += node.angVel.x * h;
          node.angle.y += node.angVel.y * h;
          node.angle.z += node.angVel.z * h;
        }

        node.bone.position.copy(node.restPos);
        _jiggleEuler.set(
          maxPart * Math.tanh(node.angle.x / maxPart),
          maxPart * Math.tanh(node.angle.y / maxPart),
          maxPart * Math.tanh(node.angle.z / maxPart),
          'XYZ'
        );
        _jiggleQuat.setFromEuler(_jiggleEuler);
        node.bone.quaternion.multiply(_jiggleQuat);
        continue;
      }

      if (node.kind === 'chest') {
        if (!parts.boobs) {
          node.angle.set(0, 0, 0);
          node.angVel.set(0, 0, 0);
          node.rippleAngle.set(0, 0, 0);
          node.rippleVel.set(0, 0, 0);
          node.bone.position.copy(node.restPos);
          continue;
        }

        const gain = config.chestAmplitude;
        const effGain = Math.min(2.5, gain * (isZZZ ? 1.05 : isExperimentV2 ? 1.0 : 0.90));
        // Natural soft-tissue gravity rest sag & lean coupling
        const eqPitch = config.gravity * (0.042 + _localGrav.z * 0.048) * effGain;
        const eqRoll = config.gravity * _localGrav.x * 0.042 * effGain;
        const side = node.side; // -1 Left (+X), 1 Right (-X)

        // Physically true inertial lag signs:
        // - Chest pitching forward (angVel.x > 0) pulls breast backward/up initially (-rx), then drops
        // - Chest turning right (angVel.y > 0) lags breast toward -X (-ry)
        // - Chest rolling sideways (angVel.z > 0) drops left breast (+rx) & lifts right breast (-rx)
        const lagMultiplier = isZZZ ? 1.25 : 1.0;
        const lagAngX = (-this.localChestAngVel.x * 1.45 - this.localChestAngAccel.x * 0.75 - side * this.localChestAngAccel.z * 0.55) * lagMultiplier;
        const lagAngY = (-this.localChestAngVel.y * 2.6 - this.localChestAngAccel.y * 1.15 - this.holdYawAccel * 1.8) * lagMultiplier;
        const lagAngZ = (-this.localChestAngVel.z * 1.65 - this.localChestAngAccel.z * 0.85) * lagMultiplier;

        // Balanced inertial axes: moderate damped vertical + rich forward/back + lush lateral sway
        let torqueX = (this.localChestAccel.y * (isZZZ ? 3.9 : 3.4) + this.localChestAccel.z * (isZZZ ? 4.8 : 4.2) + lagAngX) * effGain;

        const lateralYaw = -this.localChestAccel.x * (isZZZ ? 5.2 : 4.8) + lagAngY;
        const dropSpreadY = Math.max(0, -this.localChestAccel.y) * 1.15 * (side !== 0 ? -side : 0);
        let torqueY = (lateralYaw + dropSpreadY) * effGain;

        const lateralRoll = side !== 0 ? side * this.localChestAccel.x * 3.2 : 0;
        const bounceRoll = side !== 0 ? side * Math.abs(this.localChestAccel.y) * 0.85 : 0;
        let torqueZ = (lateralRoll + bounceRoll + lagAngZ) * effGain;

        if (hasSecondaryDynamics) {
          const centrifugalPitch = -chestSpinSpeedSq * 0.036 * whipGain;
          const centrifugalRoll = (side !== 0 ? side * chestSpinSpeedSq * 0.046 : 0) * whipGain;
          torqueX += centrifugalPitch;
          torqueZ += centrifugalRoll;

          // Soft cleavage collision boundary so L/R never intersect across center sternum
          if (side === -1 && node.angle.y < -0.04) {
            torqueY += (-node.angle.y - 0.04) * 32.0;
          } else if (side === 1 && node.angle.y > 0.04) {
            torqueY -= (node.angle.y - 0.04) * 32.0;
          }
        }

        for (let s = 0; s < subSteps; s++) {
          const speed = node.angVel.length();
          const cEff = cChest + (isZZZ ? 0.32 : isExperimentV2 ? 0.14 : 0.18) * speed;

          const deltaX = node.angle.x - eqPitch;
          const deltaZ = node.angle.z - eqRoll;
          // Asymmetric pectoral cushion: soft lush downward/outward give, cushioned snappy upward rebound
          const asymX = isZZZ ? (deltaX < 0 ? 1.45 : 0.80) : (deltaX < 0 ? 1.24 : 0.90);
          const hardX = asymX * (1 + (isZZZ ? 8.2 : 5.2) * deltaX * deltaX);
          const hardY = 1 + (isZZZ ? 8.5 : 6.0) * node.angle.y * node.angle.y;
          const hardZ = 1 + (isZZZ ? 8.5 : 6.0) * deltaZ * deltaZ;

          const ax = -kChest * deltaX * hardX - cEff * node.angVel.x + torqueX;
          const ay = -kChest * node.angle.y * hardY - cEff * node.angVel.y + torqueY;
          const az = -kChest * deltaZ * hardZ - cEff * node.angVel.z + torqueZ;

          node.angVel.x += ax * h;
          node.angVel.y += ay * h;
          node.angVel.z += az * h;
          node.angle.x += node.angVel.x * h;
          node.angle.y += node.angVel.y * h;
          node.angle.z += node.angVel.z * h;

          if (hasSecondaryDynamics) {
            // Smooth viscoelastic wave coupled to core deflection & velocity (zero jerk noise!)
            const driveRipX = this.localChestAccel.y * 0.75 + this.localChestAccel.z * 0.95 - node.angVel.x * (isZZZ ? 2.8 : 2.2);
            const driveRipY = -this.localChestAccel.x * 1.15 - node.angVel.y * (isZZZ ? 2.8 : 2.2);
            const driveRipZ = (side !== 0 ? side * this.localChestAccel.x * 0.85 : 0) - node.angVel.z * (isZZZ ? 2.5 : 2.0);

            const ripAx = -kChestRipple * node.rippleAngle.x - cChestRipple * node.rippleVel.x - chestCouplingK * (node.rippleAngle.x - deltaX) + driveRipX;
            const ripAy = -kChestRipple * node.rippleAngle.y - cChestRipple * node.rippleVel.y - chestCouplingK * (node.rippleAngle.y - node.angle.y) + driveRipY;
            const ripAz = -kChestRipple * node.rippleAngle.z - cChestRipple * node.rippleVel.z - chestCouplingK * (node.rippleAngle.z - deltaZ) + driveRipZ;

            node.rippleVel.x += ripAx * h;
            node.rippleVel.y += ripAy * h;
            node.rippleVel.z += ripAz * h;
            node.rippleAngle.x += node.rippleVel.x * h;
            node.rippleAngle.y += node.rippleVel.y * h;
            node.rippleAngle.z += node.rippleVel.z * h;
          }
        }

        const maxAngle = isZZZ ? 0.38 : isExperimentV2 ? 0.36 : 0.30;
        let totalX = node.angle.x;
        let totalY = node.angle.y;
        let totalZ = node.angle.z;
        if (isZZZ) {
          totalX += node.rippleAngle.x * (chestSoft * 0.28);
          totalY += node.rippleAngle.y * (chestSoft * 0.28);
          totalZ += node.rippleAngle.z * (chestSoft * 0.25);
        } else if (isExperimentV2) {
          totalX += node.rippleAngle.x * (chestSoft * 0.42);
          totalY += node.rippleAngle.y * (chestSoft * 0.44);
          totalZ += node.rippleAngle.z * (chestSoft * 0.40);
        }

        node.bone.position.copy(node.restPos);
        _jiggleEuler.set(
          maxAngle * Math.tanh(totalX / maxAngle),
          maxAngle * 0.76 * Math.tanh(totalY / (maxAngle * 0.76)),
          maxAngle * 0.62 * Math.tanh(totalZ / (maxAngle * 0.62)),
          'XYZ'
        );
        _jiggleQuat.setFromEuler(_jiggleEuler);
        node.bone.quaternion.multiply(_jiggleQuat);

        chestBoneAvgX += node.rippleAngle.x;
        chestBoneAvgY += node.rippleAngle.y;
        chestBoneAvgZ += node.rippleAngle.z;
        chestBoneCount++;
        continue;
      }

      // HIP / GLUTES: Biomechanical Left-Up / Right-Down stride & hip sway + max-ready smooth jelly wave
      if (!parts.ass) {
        node.angle.set(0, 0, 0);
        node.angVel.set(0, 0, 0);
        node.rippleAngle.set(0, 0, 0);
        node.rippleVel.set(0, 0, 0);
        node.bone.position.copy(node.restPos);
        continue;
      }

      const gain = config.hipAmplitude;
      const effGain = Math.min(2.8, gain * (isZZZ ? 1.05 : isExperimentV2 ? 1.02 : 0.92));
      const eqPitch = -config.gravity * 0.044 * effGain;

      const acc = this.localHipAccel;
      const angAcc = this.localHipAngAccel;
      const angVel = this.localHipAngVel;
      const side = node.side; // -1 for Left, 1 for Right, 0 for Center

      const myThighVel = side < 0 ? this.smoothThighVelL : side > 0 ? this.smoothThighVelR : 0;
      const myThighAcc = side < 0 ? this.smoothThighAccelL : side > 0 ? this.smoothThighAccelR : 0;
      const walkAlternatingPitch =
        side !== 0
          ? side * (thighVelDiff * (isZZZ ? 3.6 : 3.0) + this.smoothHipRollVel * (isZZZ ? 4.8 : 4.0) + thighAngleDiff * (isZZZ ? 14.0 : 12.0) + hipRoll * (isZZZ ? 15.5 : 13.5)) +
            myThighVel * 1.8 -
            myThighAcc * 0.18
          : 0;
      const walkAlternatingRoll =
        side !== 0
          ? -side * (this.smoothHipRollVel * (isZZZ ? 3.4 : 2.8) + thighVelDiff * 1.9 + hipRoll * 9.5)
          : 0;

      // Smoothly capped vertical & sagittal drive so max 2.40x Ass Bounce looks lusciously heavy, not jittery
      const softHipAccY = Math.tanh(acc.y / 7.5) * 7.5;
      let torqueX = (-softHipAccY * (isZZZ ? 8.2 : 7.4) + acc.z * (isZZZ ? 6.2 : 5.6) - angAcc.x * 1.8 - angVel.x * 2.2 + walkAlternatingPitch) * effGain;

      const lateralYaw = -acc.x * (isZZZ ? 5.8 : 5.2) + angAcc.y * 1.2 - angVel.y * 2.2 - this.holdYawAccel * 2.0;
      const verticalSpreadY = Math.max(0, -softHipAccY) * 1.8 * side;
      let torqueY = (lateralYaw + verticalSpreadY) * effGain;

      const lateralRoll = side !== 0 ? -side * acc.x * 3.4 : 0;
      const bounceRoll = side !== 0 ? -side * Math.abs(softHipAccY) * 1.3 : 0;
      const pelvicRoll = -angAcc.z * 0.9 + walkAlternatingRoll;
      let torqueZ = (lateralRoll + bounceRoll + pelvicRoll) * effGain;

      if (hasSecondaryDynamics) {
        const centrifugalPitch = -spinSpeedSq * 0.042 * whipGain;
        const centrifugalRoll = (side !== 0 ? -side * spinSpeedSq * 0.052 : 0) * whipGain;
        torqueX += centrifugalPitch;
        torqueZ += centrifugalRoll;

        if (side === -1 && node.angle.y > 0.05) {
          torqueY -= (node.angle.y - 0.05) * 38.0;
        } else if (side === 1 && node.angle.y < -0.05) {
          torqueY -= (node.angle.y + 0.05) * 38.0;
        }
      }

      for (let s = 0; s < subSteps; s++) {
        const speed = node.angVel.length();
        const cEff = cHip + (isZZZ ? 0.30 : isExperimentV2 ? 0.13 : 0.16) * speed;

        const deltaX = node.angle.x - eqPitch;
        const hardX = 1 + (isZZZ ? 7.8 : isExperimentV2 ? 4.8 : 6.0) * deltaX * deltaX;
        const hardY = 1 + (isZZZ ? 8.2 : isExperimentV2 ? 5.6 : 7.0) * node.angle.y * node.angle.y;
        const hardZ = 1 + (isZZZ ? 8.2 : isExperimentV2 ? 5.6 : 7.0) * node.angle.z * node.angle.z;

        const ax = -kHip * deltaX * hardX - cEff * node.angVel.x + torqueX;
        const ay = -kHip * node.angle.y * hardY - cEff * node.angVel.y + torqueY;
        const az = -kHip * node.angle.z * hardZ - cEff * node.angVel.z + torqueZ;

        node.angVel.x += ax * h;
        node.angVel.y += ay * h;
        node.angVel.z += az * h;
        node.angle.x += node.angVel.x * h;
        node.angle.y += node.angVel.y * h;
        node.angle.z += node.angVel.z * h;

        if (hasSecondaryDynamics) {
          const driveRipX = -softHipAccY * 0.95 + acc.z * 0.85 - node.angVel.x * (isZZZ ? 2.8 : 2.2) + walkAlternatingPitch * 0.14;
          const driveRipY = -acc.x * 1.15 - node.angVel.y * (isZZZ ? 2.6 : 2.0);
          const driveRipZ = walkAlternatingRoll * 0.14 - node.angVel.z * (isZZZ ? 2.4 : 1.9);

          const ripAx = -kHipRipple * node.rippleAngle.x - cHipRipple * node.rippleVel.x - hipCouplingK * (node.rippleAngle.x - deltaX) + driveRipX;
          const ripAy = -kHipRipple * node.rippleAngle.y - cHipRipple * node.rippleVel.y - hipCouplingK * (node.rippleAngle.y - node.angle.y) + driveRipY;
          const ripAz = -kHipRipple * node.rippleAngle.z - cHipRipple * node.rippleVel.z - hipCouplingK * (node.rippleAngle.z - node.angle.z) + driveRipZ;

          node.rippleVel.x += ripAx * h;
          node.rippleVel.y += ripAy * h;
          node.rippleVel.z += ripAz * h;
          node.rippleAngle.x += node.rippleVel.x * h;
          node.rippleAngle.y += node.rippleVel.y * h;
          node.rippleAngle.z += node.rippleVel.z * h;
        }
      }

      const maxAngle = isZZZ ? 0.42 : isExperimentV2 ? 0.44 : 0.36;
      let totalX = node.angle.x;
      let totalY = node.angle.y;
      let totalZ = node.angle.z;
      if (isZZZ) {
        totalX += node.rippleAngle.x * (hipSoft * 0.26);
        totalY += node.rippleAngle.y * (hipSoft * 0.26);
        totalZ += node.rippleAngle.z * (hipSoft * 0.24);
      } else if (isExperimentV2) {
        totalX += node.rippleAngle.x * (hipSoft * 0.42);
        totalY += node.rippleAngle.y * (hipSoft * 0.42);
        totalZ += node.rippleAngle.z * (hipSoft * 0.38);
      }

      node.bone.position.copy(node.restPos);
      _jiggleEuler.set(
        maxAngle * Math.tanh(totalX / maxAngle),
        maxAngle * 0.78 * Math.tanh(totalY / (maxAngle * 0.78)),
        maxAngle * 0.68 * Math.tanh(totalZ / (maxAngle * 0.68)),
        'XYZ'
      );
      _jiggleQuat.setFromEuler(_jiggleEuler);
      node.bone.quaternion.multiply(_jiggleQuat);

      hipBoneAvgX += node.rippleAngle.x;
      hipBoneAvgY += node.rippleAngle.y;
      hipBoneAvgZ += node.rippleAngle.z;
      hipBoneCount++;
    }

    // 2. Bilateral Gaussian Vertex Soft-Body Springs:
    // Full displacement on boneless PMX; volume-preserving squishy bulge on boned models!
    if (parts.boobs) {
      const fGain = config.chestAmplitude * (this.hasChestBones ? 0.38 : 0.95);
      const baseFx = (-this.localChestAccel.x * 0.45 + this.localChestAngVel.y * 0.25) * fGain;
      const baseFy = (-this.localChestAccel.y * 0.38 + this.localChestAngVel.x * 0.24) * fGain;
      const baseFz = (-this.localChestAccel.z * 0.52 - this.localChestAngVel.x * 0.22) * fGain;

      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const disp = sideIdx === 0 ? this.fallbackChestDispL : this.fallbackChestDispR;
        const vel = sideIdx === 0 ? this.fallbackChestVelL : this.fallbackChestVelR;
        const sideSign = sideIdx === 0 ? -1 : 1;
        const rippleSquish = chestBoneCount > 0 ? (chestBoneAvgX / chestBoneCount) * 0.015 * chestSoft : 0;
        const fxDrive = baseFx + sideSign * this.localChestAngVel.z * 0.18 * fGain - sideSign * rippleSquish * 8.0;
        const fyDrive = baseFy - sideSign * this.localChestAngVel.z * 0.18 * fGain;
        const fzDrive = baseFz + Math.abs(rippleSquish) * 6.0;
        for (let s = 0; s < subSteps; s++) {
          const cEff = cChest + (isZZZ ? 0.34 : 0.16) * vel.length();
          const fx = -kChest * disp.x * (1 + 26 * disp.x * disp.x) - cEff * vel.x + fxDrive;
          const fy = -kChest * disp.y * (1 + 26 * disp.y * disp.y) - cEff * vel.y + fyDrive;
          const fz = -kChest * disp.z * (1 + 26 * disp.z * disp.z) - cEff * vel.z + fzDrive;
          vel.x += fx * h; vel.y += fy * h; vel.z += fz * h;
          disp.x += vel.x * h; disp.y += vel.y * h; disp.z += vel.z * h;
        }
        disp.clampLength(0, modelHeight * (this.hasChestBones ? 0.013 : 0.026));
      }
      uniforms.uChestOffsetL.value.copy(this.fallbackChestDispL);
      uniforms.uChestOffsetR.value.copy(this.fallbackChestDispR);
    } else {
      uniforms.uChestOffsetL.value.set(0, 0, 0);
      uniforms.uChestOffsetR.value.set(0, 0, 0);
    }

    // 3. Bilateral Gaussian Vertex Soft-Body Springs for Glutes (Left-Up / Right-Down + Cheek Squish)
    if (parts.ass) {
      const hGain = config.hipAmplitude * (this.hasHipBones ? 0.36 : 1.02);
      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const disp = sideIdx === 0 ? this.fallbackHipDispL : this.fallbackHipDispR;
        const vel = sideIdx === 0 ? this.fallbackHipVelL : this.fallbackHipVelR;
        const side = sideIdx === 0 ? -1 : 1;
        const walkShiftY = side * (thighVelDiff * 0.40 + this.smoothHipRollVel * 0.55 + thighAngleDiff * 1.45);
        const rippleSquish = hipBoneCount > 0 ? (hipBoneAvgX / hipBoneCount) * 0.015 * hipSoft : 0;
        const fxDrive = (-this.localHipAccel.x * 0.90 + this.localHipAngVel.y * 0.35 - side * rippleSquish * 6.0) * hGain;
        const fyDrive = (-this.localHipAccel.y * 0.95 - this.localHipAngAccel.x * 0.25 + walkShiftY) * hGain;
        const fzDrive = (-this.localHipAccel.z * 0.95 + this.localHipAngAccel.x * 0.22 + side * this.localHipAngVel.y * 0.28) * hGain;

        for (let s = 0; s < subSteps; s++) {
          const cEff = cHip + (isZZZ ? 0.32 : 0.16) * vel.length();
          const fx = -kHip * disp.x * (1 + 22 * disp.x * disp.x) - cEff * vel.x + fxDrive;
          const fy = -kHip * disp.y * (1 + 22 * disp.y * disp.y) - cEff * vel.y + fyDrive;
          const fz = -kHip * disp.z * (1 + 22 * disp.z * disp.z) - cEff * vel.z + fzDrive;
          vel.x += fx * h; vel.y += fy * h; vel.z += fz * h;
          disp.x += vel.x * h; disp.y += vel.y * h; disp.z += vel.z * h;
        }
        disp.clampLength(0, modelHeight * (this.hasHipBones ? 0.016 : 0.042));
      }
      uniforms.uHipOffsetL.value.copy(this.fallbackHipDispL);
      uniforms.uHipOffsetR.value.copy(this.fallbackHipDispR);
    } else {
      uniforms.uHipOffsetL.value.set(0, 0, 0);
      uniforms.uHipOffsetR.value.set(0, 0, 0);
    }

    // 4. Dedicated Thigh Soft-Flesh Jiggle (independent Left & Right legs)
    if (parts.thighs) {
      const tGain = (config.thighAmplitude ?? 1.20) * 0.85;
      const omegaThigh = Math.PI * 2 * 2.25;
      const kThigh = omegaThigh * omegaThigh;
      const cThigh = 2 * 0.17 * omegaThigh;

      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const disp = sideIdx === 0 ? this.thighDispL : this.thighDispR;
        const vel = sideIdx === 0 ? this.thighVelL : this.thighVelR;
        const side = sideIdx === 0 ? -1 : 1;
        const myThighAcc = sideIdx === 0 ? this.smoothThighAccelL : this.smoothThighAccelR;
        const myThighVel = sideIdx === 0 ? this.smoothThighVelL : this.smoothThighVelR;

        const fxDrive = (-this.localHipAccel.x * 0.45 - side * Math.abs(myThighAcc) * 0.06) * tGain;
        const fyDrive = (-this.localHipAccel.y * 0.50 - myThighAcc * 0.10) * tGain;
        const fzDrive = (-this.localHipAccel.z * 0.45 - myThighVel * 0.25) * tGain;

        for (let s = 0; s < subSteps; s++) {
          const cEff = cThigh + 0.14 * vel.length();
          const fx = -kThigh * disp.x * (1 + 28 * disp.x * disp.x) - cEff * vel.x + fxDrive;
          const fy = -kThigh * disp.y * (1 + 28 * disp.y * disp.y) - cEff * vel.y + fyDrive;
          const fz = -kThigh * disp.z * (1 + 28 * disp.z * disp.z) - cEff * vel.z + fzDrive;
          vel.x += fx * h; vel.y += fy * h; vel.z += fz * h;
          disp.x += vel.x * h; disp.y += vel.y * h; disp.z += vel.z * h;
        }
        disp.clampLength(0, modelHeight * 0.018);
      }
      uniforms.uThighOffsetL.value.copy(this.thighDispL);
      uniforms.uThighOffsetR.value.copy(this.thighDispR);
    } else {
      uniforms.uThighOffsetL.value.set(0, 0, 0);
      uniforms.uThighOffsetR.value.set(0, 0, 0);
    }

    // 5. Dedicated Belly / Waist Soft-Tissue Jiggle
    if (parts.belly) {
      const bGain = Math.min(2.0, (config.chestAmplitude + config.hipAmplitude) * 0.30);
      const omegaBelly = Math.PI * 2 * 2.15;
      const kBelly = omegaBelly * omegaBelly;
      const cBelly = 2 * 0.18 * omegaBelly;

      const fxDrive = -this.localHipAccel.x * 0.35 * bGain;
      const fyDrive = -this.localHipAccel.y * 0.35 * bGain;
      const fzDrive = (-this.localHipAccel.z * 0.42 - this.localChestAccel.z * 0.24) * bGain;

      for (let s = 0; s < subSteps; s++) {
        const cEff = cBelly + 0.14 * this.bellyVel.length();
        const fx = -kBelly * this.bellyDisp.x * (1 + 30 * this.bellyDisp.x * this.bellyDisp.x) - cEff * this.bellyVel.x + fxDrive;
        const fy = -kBelly * this.bellyDisp.y * (1 + 30 * this.bellyDisp.y * this.bellyDisp.y) - cEff * this.bellyVel.y + fyDrive;
        const fz = -kBelly * this.bellyDisp.z * (1 + 30 * this.bellyDisp.z * this.bellyDisp.z) - cEff * this.bellyVel.z + fzDrive;
        this.bellyVel.x += fx * h; this.bellyVel.y += fy * h; this.bellyVel.z += fz * h;
        this.bellyDisp.x += this.bellyVel.x * h; this.bellyDisp.y += this.bellyVel.y * h; this.bellyDisp.z += this.bellyVel.z * h;
      }
      this.bellyDisp.clampLength(0, modelHeight * 0.014);
      uniforms.uBellyOffset.value.copy(this.bellyDisp);
    } else {
      uniforms.uBellyOffset.value.set(0, 0, 0);
    }
  }
}

