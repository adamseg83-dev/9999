import * as THREE from 'three';
import { BuiltinMotionPreset, ParsedVMD, VMDBoneKeyframe, VMDCameraKeyframe, VMDMorphKeyframe } from '../types';

const shiftJisDecoder = new TextDecoder('shift-jis', { fatal: false });

function readShiftJis(view: DataView, offset: number, length: number): string {
  const bytes = new Uint8Array(view.buffer, view.byteOffset + offset, length);
  let end = bytes.indexOf(0);
  if (end === -1) end = length;
  return shiftJisDecoder.decode(bytes.subarray(0, end)).trim();
}

export function parseVMD(buffer: ArrayBuffer, fileName: string): ParsedVMD {
  const view = new DataView(buffer);
  let offset = 0;

  const header = readShiftJis(view, 0, 30);
  if (!header.startsWith('Vocaloid Motion Data')) {
    throw new Error(`Invalid VMD file header: ${fileName}`);
  }
  offset = 30;

  const modelName = readShiftJis(view, offset, 20);
  offset += 20;

  const boneFrames = new Map<string, VMDBoneKeyframe[]>();
  const morphFrames = new Map<string, VMDMorphKeyframe[]>();
  const cameraFrames: VMDCameraKeyframe[] = [];

  let maxFrame = 0;

  // 1. Bone keyframes (111 bytes each)
  if (offset + 4 <= view.byteLength) {
    const boneCount = view.getUint32(offset, true);
    offset += 4;

    for (let i = 0; i < boneCount && offset + 111 <= view.byteLength; i++) {
      const boneName = readShiftJis(view, offset, 15);
      offset += 15;
      const frame = view.getUint32(offset, true);
      offset += 4;

      // VMD -> Three.js right-handed space: invert Z position and X/Y quaternion
      const px = view.getFloat32(offset, true) * 0.08; // MMD unit (~8cm) -> meters
      const py = view.getFloat32(offset + 4, true) * 0.08;
      const pz = -view.getFloat32(offset + 8, true) * 0.08;
      offset += 12;

      const qx = -view.getFloat32(offset, true);
      const qy = -view.getFloat32(offset + 4, true);
      const qz = view.getFloat32(offset + 8, true);
      const qw = view.getFloat32(offset + 12, true);
      offset += 16;

      // Skip 64-byte Bezier interpolation table (we interpolate smoothly via slerp/lerp)
      offset += 64;

      if (frame > maxFrame) maxFrame = frame;

      let list = boneFrames.get(boneName);
      if (!list) {
        list = [];
        boneFrames.set(boneName, list);
      }
      list.push({
        boneName,
        frame,
        position: [px, py, pz],
        quaternion: [qx, qy, qz, qw],
      });
    }
  }

  // Sort bone keyframes by frame
  boneFrames.forEach((list) => list.sort((a, b) => a.frame - b.frame));

  // 2. Morph keyframes (23 bytes each)
  if (offset + 4 <= view.byteLength) {
    const morphCount = view.getUint32(offset, true);
    offset += 4;

    for (let i = 0; i < morphCount && offset + 23 <= view.byteLength; i++) {
      const morphName = readShiftJis(view, offset, 15);
      offset += 15;
      const frame = view.getUint32(offset, true);
      offset += 4;
      const weight = view.getFloat32(offset, true);
      offset += 4;

      if (frame > maxFrame) maxFrame = frame;

      let list = morphFrames.get(morphName);
      if (!list) {
        list = [];
        morphFrames.set(morphName, list);
      }
      list.push({ morphName, frame, weight });
    }
  }
  morphFrames.forEach((list) => list.sort((a, b) => a.frame - b.frame));

  // 3. Camera keyframes (61 bytes each)
  if (offset + 4 <= view.byteLength) {
    const cameraCount = view.getUint32(offset, true);
    offset += 4;

    for (let i = 0; i < cameraCount && offset + 61 <= view.byteLength; i++) {
      const frame = view.getUint32(offset, true);
      offset += 4;
      const distance = view.getFloat32(offset, true) * 0.08;
      offset += 4;

      const tx = view.getFloat32(offset, true) * 0.08;
      const ty = view.getFloat32(offset + 4, true) * 0.08;
      const tz = -view.getFloat32(offset + 8, true) * 0.08;
      offset += 12;

      const rx = view.getFloat32(offset, true);
      const ry = view.getFloat32(offset + 4, true);
      const rz = view.getFloat32(offset + 8, true);
      offset += 12;

      // 24 bytes interpolation
      offset += 24;

      const fov = view.getUint32(offset, true);
      offset += 4;
      const perspective = view.getUint8(offset) === 0;
      offset += 1;

      if (frame > maxFrame) maxFrame = frame;

      cameraFrames.push({
        frame,
        distance,
        position: [tx, ty, tz],
        rotation: [rx, ry, rz],
        fov: Math.max(15, Math.min(110, fov || 40)),
        perspective,
      });
    }
  }
  cameraFrames.sort((a, b) => a.frame - b.frame);

  let hasFootIKMotion = false;
  boneFrames.forEach((list, name) => {
    if (/^(左足ＩＫ|左足ik|右足ＩＫ|右足ik|左つま先ＩＫ|左つま先ik|右つま先ＩＫ|右つま先ik)$/i.test(name)) {
      if (list.length > 1) {
        hasFootIKMotion = true;
      } else if (list.length === 1) {
        const k = list[0];
        const posMag = Math.abs(k.position[0]) + Math.abs(k.position[1]) + Math.abs(k.position[2]);
        const rotMag = Math.abs(k.quaternion[0]) + Math.abs(k.quaternion[1]) + Math.abs(k.quaternion[2]);
        if (posMag > 1e-4 || rotMag > 1e-4) hasFootIKMotion = true;
      }
    }
  });

  return {
    id: `vmd_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: fileName.replace(/\.vmd$/i, ''),
    modelName,
    duration: Math.max(4.0, maxFrame / 30),
    boneFrames,
    morphFrames,
    cameraFrames,
    hasCamera: cameraFrames.length > 0,
    hasFootIKMotion,
  };
}

// Evaluate parsed VMD or procedural choreography onto bones & camera
const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _eulerCam = new THREE.Euler(0, 0, 0, 'YXZ');
const _camOffset = new THREE.Vector3();

// Map Japanese MMD bone aliases -> normalized lookup keys (including full/half-width IK & kanji)
const BONE_ALIAS_GROUPS: string[][] = [
  ['全ての親', 'mother', 'master', 'all_parent'],
  ['センター', 'center', 'root', 'hips_center'],
  ['グルーブ', 'groove'],
  ['腰', 'hips', 'pelvis', 'waist'],
  ['下半身', 'lower_body', 'lowerbody'],
  ['上半身', 'upper_body', 'spine', 'torso'],
  ['上半身2', 'upper_body2', 'chest', 'spine2'],
  ['首', 'neck'],
  ['頭', 'head'],
  ['左肩', 'shoulder_l', 'l_shoulder'],
  ['左腕', 'arm_l', 'upperarm_l', 'l_arm'],
  ['左ひじ', '左肘', 'elbow_l', 'forearm_l', 'l_elbow'],
  ['左手首', 'wrist_l', 'hand_l', 'l_hand'],
  ['右肩', 'shoulder_r', 'r_shoulder'],
  ['右腕', 'arm_r', 'upperarm_r', 'r_arm'],
  ['右ひじ', '右肘', 'elbow_r', 'forearm_r', 'r_elbow'],
  ['右手首', 'wrist_r', 'hand_r', 'r_hand'],
  ['左足', 'leg_l', 'thigh_l', 'l_leg'],
  ['左ひざ', '左膝', 'knee_l', 'calf_l', 'l_knee'],
  ['左足首', 'ankle_l', 'foot_l', 'l_foot'],
  ['右足', 'leg_r', 'thigh_r', 'r_leg'],
  ['右ひざ', '右膝', 'knee_r', 'calf_r', 'r_knee'],
  ['右足首', 'ankle_r', 'foot_r', 'r_foot'],
  ['左足ＩＫ', '左足ik', 'foot_ik_l', 'leg_ik_l', 'l_foot_ik'],
  ['右足ＩＫ', '右足ik', 'foot_ik_r', 'leg_ik_r', 'r_foot_ik'],
  ['左つま先ＩＫ', '左つま先ik', 'toe_ik_l', 'l_toe_ik'],
  ['右つま先ＩＫ', '右つま先ik', 'toe_ik_r', 'r_toe_ik'],
];

function isDefaultMovableBoneName(name: string): boolean {
  return /全ての親|センター|グルーブ|腰|ik|ｉｋ|center|groove|root|hips|pelvis/i.test(name);
}

const resolvedBoneCache = new WeakMap<Map<string, THREE.Bone>, Map<string, THREE.Bone | null>>();

export function resolveBoneByVMDName(bonesByName: Map<string, THREE.Bone>, vmdName: string): THREE.Bone | undefined {
  let cache = resolvedBoneCache.get(bonesByName);
  if (!cache) {
    cache = new Map();
    resolvedBoneCache.set(bonesByName, cache);
  }
  const cached = cache.get(vmdName);
  if (cached !== undefined) return cached ?? undefined;

  let resolved = bonesByName.get(vmdName);
  if (!resolved) {
    const lower = vmdName.toLowerCase();
    for (const group of BONE_ALIAS_GROUPS) {
      if (group.some((alias) => alias.toLowerCase() === lower)) {
        for (const alias of group) {
          const match = bonesByName.get(alias) || bonesByName.get(alias.toLowerCase());
          if (match) {
            resolved = match;
            break;
          }
        }
        if (resolved) break;
      }
    }
  }
  cache.set(vmdName, resolved ?? null);
  return resolved;
}

interface CompiledBoneTrack {
  bone: THREE.Bone;
  keyframes: VMDBoneKeyframe[];
  canTranslate: boolean;
  restPos: THREE.Vector3 | undefined;
  restQuat: THREE.Quaternion | undefined;
  cursor: number;
}

interface CompiledMorphTrack {
  keyframes: VMDMorphKeyframe[];
  targets: { influences: number[]; index: number }[];
  cursor: number;
}

interface CompiledVMDBinding {
  boneTracks: CompiledBoneTrack[];
  morphTracks: CompiledMorphTrack[];
}

const vmdBindingCache = new WeakMap<ParsedVMD, WeakMap<Map<string, THREE.Bone>, CompiledVMDBinding>>();
const cameraCursorCache = new WeakMap<ParsedVMD, { cursor: number }>();

function getCompiledVMDBinding(
  vmd: ParsedVMD,
  bonesByName: Map<string, THREE.Bone>,
  restPositions: Map<THREE.Bone, THREE.Vector3>,
  restQuaternions: Map<THREE.Bone, THREE.Quaternion>,
  skinnedMeshes: THREE.SkinnedMesh[],
  movableBones?: Set<THREE.Bone>,
  ikLinkBones?: Set<THREE.Bone>
): CompiledVMDBinding {
  let byRig = vmdBindingCache.get(vmd);
  if (!byRig) {
    byRig = new WeakMap();
    vmdBindingCache.set(vmd, byRig);
  }
  const existing = byRig.get(bonesByName);
  if (existing) return existing;

  const boneTracks: CompiledBoneTrack[] = [];
  vmd.boneFrames.forEach((keyframes, boneName) => {
    if (keyframes.length === 0) return;
    const bone = resolveBoneByVMDName(bonesByName, boneName);
    if (!bone) return;
    if (vmd.hasFootIKMotion && ikLinkBones?.has(bone)) return;

    boneTracks.push({
      bone,
      keyframes,
      canTranslate: movableBones ? movableBones.has(bone) : isDefaultMovableBoneName(bone.name),
      restPos: restPositions.get(bone),
      restQuat: restQuaternions.get(bone),
      cursor: 0,
    });
  });

  const morphTracks: CompiledMorphTrack[] = [];
  vmd.morphFrames.forEach((keyframes, morphName) => {
    if (keyframes.length === 0) return;
    const targets: { influences: number[]; index: number }[] = [];
    for (const mesh of skinnedMeshes) {
      if (mesh.morphTargetDictionary && mesh.morphTargetInfluences) {
        const idx = mesh.morphTargetDictionary[morphName];
        if (idx !== undefined) {
          targets.push({ influences: mesh.morphTargetInfluences, index: idx });
        }
      }
    }
    if (targets.length > 0) {
      morphTracks.push({ keyframes, targets, cursor: 0 });
    }
  });

  const compiled = { boneTracks, morphTracks };
  byRig.set(bonesByName, compiled);
  return compiled;
}

function findKeyframePair<T extends { frame: number }>(
  keyframes: T[],
  frame: number,
  cursorHint: number
): number {
  const hi = keyframes.length - 1;
  let c = cursorHint;
  if (c >= 0 && c < hi) {
    if (frame >= keyframes[c].frame && frame <= keyframes[c + 1].frame) {
      return c;
    }
    if (c + 1 < hi && frame >= keyframes[c + 1].frame && frame <= keyframes[c + 2].frame) {
      return c + 1;
    }
  }
  let lo = 0;
  let r = hi;
  while (lo + 1 < r) {
    const mid = (lo + r) >> 1;
    if (keyframes[mid].frame <= frame) lo = mid;
    else r = mid;
  }
  return lo;
}

export function evaluateVMDAtTime(
  vmd: ParsedVMD,
  timeSeconds: number,
  bonesByName: Map<string, THREE.Bone>,
  restPositions: Map<THREE.Bone, THREE.Vector3>,
  restQuaternions: Map<THREE.Bone, THREE.Quaternion>,
  skinnedMeshes: THREE.SkinnedMesh[],
  movableBones?: Set<THREE.Bone>,
  ikLinkBones?: Set<THREE.Bone>
) {
  const frame = (timeSeconds % vmd.duration) * 30;
  const binding = getCompiledVMDBinding(
    vmd,
    bonesByName,
    restPositions,
    restQuaternions,
    skinnedMeshes,
    movableBones,
    ikLinkBones
  );

  const boneTracks = binding.boneTracks;
  for (let i = 0; i < boneTracks.length; i++) {
    const tr = boneTracks[i];
    const keyframes = tr.keyframes;
    const hi = keyframes.length - 1;
    const bone = tr.bone;
    const restPos = tr.restPos;
    const restQuat = tr.restQuat;

    if (frame <= keyframes[0].frame) {
      tr.cursor = 0;
      const kf = keyframes[0];
      if (tr.canTranslate && restPos) {
        bone.position.set(restPos.x + kf.position[0], restPos.y + kf.position[1], restPos.z + kf.position[2]);
      }
      _qA.set(kf.quaternion[0], kf.quaternion[1], kf.quaternion[2], kf.quaternion[3]);
      if (restQuat) bone.quaternion.copy(restQuat).multiply(_qA);
      else bone.quaternion.copy(_qA);
      continue;
    }
    if (frame >= keyframes[hi].frame) {
      tr.cursor = Math.max(0, hi - 1);
      const kf = keyframes[hi];
      if (tr.canTranslate && restPos) {
        bone.position.set(restPos.x + kf.position[0], restPos.y + kf.position[1], restPos.z + kf.position[2]);
      }
      _qA.set(kf.quaternion[0], kf.quaternion[1], kf.quaternion[2], kf.quaternion[3]);
      if (restQuat) bone.quaternion.copy(restQuat).multiply(_qA);
      else bone.quaternion.copy(_qA);
      continue;
    }

    const lo = findKeyframePair(keyframes, frame, tr.cursor);
    tr.cursor = lo;
    const k0 = keyframes[lo];
    const k1 = keyframes[lo + 1];
    const span = Math.max(1e-5, k1.frame - k0.frame);
    const t = THREE.MathUtils.clamp((frame - k0.frame) / span, 0, 1);

    if (tr.canTranslate && restPos) {
      _vA.set(k0.position[0], k0.position[1], k0.position[2]);
      _vB.set(k1.position[0], k1.position[1], k1.position[2]);
      _vA.lerp(_vB, t);
      bone.position.copy(restPos).add(_vA);
    }

    _qA.set(k0.quaternion[0], k0.quaternion[1], k0.quaternion[2], k0.quaternion[3]);
    _qB.set(k1.quaternion[0], k1.quaternion[1], k1.quaternion[2], k1.quaternion[3]);
    _qA.slerp(_qB, t);
    if (restQuat) bone.quaternion.copy(restQuat).multiply(_qA);
    else bone.quaternion.copy(_qA);
  }

  const morphTracks = binding.morphTracks;
  for (let i = 0; i < morphTracks.length; i++) {
    const mt = morphTracks[i];
    const keyframes = mt.keyframes;
    const hi = keyframes.length - 1;
    let weight = keyframes[0].weight;

    if (frame >= keyframes[hi].frame) {
      mt.cursor = Math.max(0, hi - 1);
      weight = keyframes[hi].weight;
    } else if (frame > keyframes[0].frame) {
      const lo = findKeyframePair(keyframes, frame, mt.cursor);
      mt.cursor = lo;
      const k0 = keyframes[lo];
      const k1 = keyframes[lo + 1];
      const t = (frame - k0.frame) / Math.max(1e-5, k1.frame - k0.frame);
      weight = THREE.MathUtils.lerp(k0.weight, k1.weight, t);
    } else {
      mt.cursor = 0;
    }

    const targets = mt.targets;
    for (let j = 0; j < targets.length; j++) {
      const tg = targets[j];
      tg.influences[tg.index] = weight;
    }
  }
}

export function evaluateVMDCameraAtTime(
  vmd: ParsedVMD,
  timeSeconds: number,
  camera: THREE.PerspectiveCamera,
  targetOut: THREE.Vector3,
  smartAutoAdjust = true
) {
  const frames = vmd.cameraFrames;
  if (frames.length === 0) return;

  let camState = cameraCursorCache.get(vmd);
  if (!camState) {
    camState = { cursor: 0 };
    cameraCursorCache.set(vmd, camState);
  }

  const frame = (timeSeconds % vmd.duration) * 30;
  const hi = frames.length - 1;

  let dist = frames[0].distance;
  let fov = frames[0].fov;
  let rx = frames[0].rotation[0];
  let ry = frames[0].rotation[1];
  let rz = frames[0].rotation[2];
  targetOut.set(frames[0].position[0], frames[0].position[1], frames[0].position[2]);

  if (frame >= frames[hi].frame) {
    camState.cursor = Math.max(0, hi - 1);
    const k = frames[hi];
    dist = k.distance;
    fov = k.fov;
    rx = k.rotation[0];
    ry = k.rotation[1];
    rz = k.rotation[2];
    targetOut.set(k.position[0], k.position[1], k.position[2]);
  } else if (frame > frames[0].frame) {
    const lo = findKeyframePair(frames, frame, camState.cursor);
    camState.cursor = lo;
    const k0 = frames[lo];
    const k1 = frames[lo + 1];
    const t = THREE.MathUtils.clamp((frame - k0.frame) / Math.max(1e-5, k1.frame - k0.frame), 0, 1);
    targetOut.set(
      THREE.MathUtils.lerp(k0.position[0], k1.position[0], t),
      THREE.MathUtils.lerp(k0.position[1], k1.position[1], t),
      THREE.MathUtils.lerp(k0.position[2], k1.position[2], t)
    );
    dist = THREE.MathUtils.lerp(k0.distance, k1.distance, t);
    fov = THREE.MathUtils.lerp(k0.fov, k1.fov, t);
    rx = THREE.MathUtils.lerp(k0.rotation[0], k1.rotation[0], t);
    ry = THREE.MathUtils.lerp(k0.rotation[1], k1.rotation[1], t);
    rz = THREE.MathUtils.lerp(k0.rotation[2], k1.rotation[2], t);
  } else {
    camState.cursor = 0;
  }

  // Convert MMD camera distance & Euler to Three.js camera position with Smart AI Vertical Aspect Auto-Adjuster
  let effectiveDist = Math.max(0.4, Math.abs(dist) || 3.2);
  let effectiveFov = THREE.MathUtils.clamp(fov, 18, 85);
  let effectiveRz = rz;

  const winAspect = typeof window !== 'undefined' ? window.innerWidth / Math.max(1, window.innerHeight) : 1.0;

  if (smartAutoAdjust && winAspect < 1.05) {
    // Smart AI Vertical Aspect Auto-Adjuster:
    // MMD camera motions were typically authored for 16:9 widescreen (~1.777 aspect ratio).
    // On vertical/portrait screens (e.g. 9:16 ~0.562 aspect ratio), the horizontal width is cut down by >60%.
    const aspectDeficit = Math.min(2.1, Math.max(1.08, 1.48 - winAspect * 0.45));
    effectiveDist *= aspectDeficit;

    // Smart target auto-framing: ensure vertical camera target doesn't drop to floor, keeping the model's upper body & face in view
    if (targetOut.y < 0.72) {
      targetOut.y = THREE.MathUtils.lerp(targetOut.y, 0.88, 0.45);
    }

    // Soften extreme Dutch roll angles that cause models to clip out of portrait viewport
    if (Math.abs(effectiveRz) > 0.35) {
      effectiveRz *= 0.65;
    }
  }

  _eulerCam.set(-rx, ry, effectiveRz, 'YXZ');
  _camOffset.set(0, 0, effectiveDist).applyEuler(_eulerCam);
  camera.position.copy(targetOut).add(_camOffset);
  camera.lookAt(targetOut);
  if (Math.abs(camera.fov - effectiveFov) > 0.25) {
    camera.fov = effectiveFov;
    camera.updateProjectionMatrix();
  }
}

// Generate Built-In Studio VMD Motions (with Camera Motion)
export function createBuiltinDanceVMD(
  preset: BuiltinMotionPreset
): ParsedVMD {
  const fps = 30;
  const duration = 8.0;
  const totalFrames = fps * duration;

  const boneFrames = new Map<string, VMDBoneKeyframe[]>();
  const cameraFrames: VMDCameraKeyframe[] = [];

  const pushBone = (
    name: string,
    frame: number,
    pos: [number, number, number],
    rx: number,
    ry: number,
    rz: number
  ) => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ'));
    let arr = boneFrames.get(name);
    if (!arr) {
      arr = [];
      boneFrames.set(name, arr);
    }
    arr.push({ boneName: name, frame, position: pos, quaternion: [q.x, q.y, q.z, q.w] });
  };

  for (let f = 0; f <= totalFrames; f += 2) {
    const t = f / fps;
    const beat = t * Math.PI * 2.0; // Seamless 120 BPM 8-second loop

    if (preset === 'model_walk') {
      // 01. Seductive Runway Model Walk — clean thigh clearance + wide arms swaying front & back
      const stride = Math.sin(beat);
      const liftPhase = Math.cos(beat);
      const hipDropY = -0.032 + Math.abs(liftPhase) * 0.026;
      // Shift weight gently over the planted stance leg (-liftPhase) without collapsing hip separation
      const hipSwayX = -liftPhase * 0.024;
      // Pop the stance hip UP and drop the swinging hip gently (capped so thighs never tilt together)
      const hipRoll = -liftPhase * 0.14;
      // Forward leg's hip reaches slightly forward (ry < 0 pushes +X left hip toward +Z)
      const hipYaw = -stride * 0.18;

      pushBone('センター', f, [hipSwayX, hipDropY, 0], 0, 0, 0);
      pushBone('腰', f, [0, 0, 0], 0.045 + Math.sin(beat * 2) * 0.025, hipYaw, hipRoll);
      pushBone('下半身', f, [0, 0, 0], 0, hipYaw * 0.35, hipRoll * 0.18);
      pushBone('上半身', f, [0, 0, 0], -0.04, -hipYaw * 0.88, -hipRoll * 0.85);
      pushBone('上半身2', f, [0, 0, 0], -0.03 + Math.sin(beat * 2) * 0.025, hipYaw * 0.22, -hipRoll * 0.22);
      pushBone('頭', f, [0, 0, 0], 0.04, -hipYaw * 0.36, -hipRoll * 0.15);

      // Arms angled far away from torso (abducted wide) swinging smoothly front (+Z) and back (-Z) via ry
      const armSwingY = stride * 0.46;
      pushBone('左肩', f, [0, 0, 0], 0, armSwingY * 0.18, -0.06);
      pushBone('右肩', f, [0, 0, 0], 0, armSwingY * 0.18, 0.06);
      pushBone('左腕', f, [0, 0, 0], 0.06, armSwingY, -0.28 + Math.cos(beat * 2) * 0.05);
      pushBone('右腕', f, [0, 0, 0], 0.06, armSwingY, 0.28 - Math.cos(beat * 2) * 0.05);
      pushBone('左ひじ', f, [0, 0, 0], 0, -0.18 - Math.max(0, -stride) * 0.14, -0.10);
      pushBone('右ひじ', f, [0, 0, 0], 0, 0.18 + Math.max(0, stride) * 0.14, 0.10);
      pushBone('左手首', f, [0, 0, 0], 0, 0.10 * liftPhase, -0.12);
      pushBone('右手首', f, [0, 0, 0], 0, -0.10 * liftPhase, 0.12);

      // Clean Foot IK stride with slight outward passing offset relative to restPos (+0.09 / -0.09)
      const stepL = Math.max(0, liftPhase);
      const stepR = Math.max(0, -liftPhase);
      const passOffsetL = stepL * 0.018;
      const passOffsetR = -stepR * 0.018;
      pushBone('左足ＩＫ', f, [passOffsetL, stepL * 0.085, stride * 0.19], 0, 0, 0);
      pushBone('右足ＩＫ', f, [passOffsetR, stepR * 0.085, -stride * 0.19], 0, 0, 0);

      cameraFrames.push({
        frame: f,
        distance: 2.6 + Math.sin(beat * 0.25) * 0.26,
        position: [hipSwayX * 0.35, 0.94 + hipDropY * 0.35, 0],
        rotation: [0.06 + Math.sin(beat * 0.25) * 0.05, Math.sin(beat * 0.25) * 0.44, 0],
        fov: 38,
        perspective: true,
      });
    } else {
      // 02. Twerk Dance — low wide athletic squat with snappy double-beat pelvis/hip pop
      const doubleBeat = beat * 2.0;
      const pop = Math.tanh(Math.sin(doubleBeat) * 2.1);
      const cheekRoll = Math.sin(beat) * 0.13;
      const squatBounceY = -0.165 + Math.max(0, pop) * 0.032;

      pushBone('センター', f, [Math.sin(beat) * 0.025, squatBounceY, -0.04], 0, 0, 0);
      pushBone('腰', f, [0, 0, 0], 0.15 + pop * 0.36, Math.sin(beat) * 0.08, cheekRoll);
      pushBone('下半身', f, [0, 0, 0], 0.10 + pop * 0.22, 0, cheekRoll * 0.4);
      pushBone('上半身', f, [0, 0, 0], 0.44 - pop * 0.15, 0, -cheekRoll * 0.45);
      pushBone('上半身2', f, [0, 0, 0], 0.18 - pop * 0.08, 0, -cheekRoll * 0.25);
      pushBone('頭', f, [0, 0, 0], -0.42 + pop * 0.06, Math.sin(beat * 0.5) * 0.12, 0);

      // Hands braced downward & forward past outer thighs toward knees
      pushBone('左腕', f, [0, 0, 0], 0.22, -0.28, -0.68);
      pushBone('右腕', f, [0, 0, 0], 0.22, 0.28, 0.68);
      pushBone('左ひじ', f, [0, 0, 0], 0, -0.35, -0.15);
      pushBone('右ひじ', f, [0, 0, 0], 0, 0.35, 0.15);

      // Wide planted squat stance relative to Foot IK restPos
      pushBone('左足ＩＫ', f, [0.035, 0, 0.03], 0, 0.18, 0);
      pushBone('右足ＩＫ', f, [-0.035, 0, 0.03], 0, -0.18, 0);

      cameraFrames.push({
        frame: f,
        distance: 2.35,
        position: [0, 0.78 + squatBounceY * 0.35, 0],
        rotation: [0.14, Math.PI * 0.82 + Math.sin(beat * 0.25) * 0.32, 0],
        fov: 40,
        perspective: true,
      });
    }
  }

  const labelMap: Record<BuiltinMotionPreset, string> = {
    model_walk: '01. Seductive Model Walk',
    twerk: '02. Twerk Hip Pop',
  };

  return {
    id: `builtin_${preset}`,
    name: labelMap[preset],
    modelName: 'Studio Character',
    builtinPreset: preset,
    duration,
    boneFrames,
    morphFrames: new Map(),
    cameraFrames,
    hasCamera: true,
    hasFootIKMotion: true,
  };
}
