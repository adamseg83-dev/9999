import * as THREE from 'three';
import {
  BodyProportions,
  LoadedMMDModel,
  ModelAnatomyBounds,
  ShaderId,
  ShaderParams,
  ShaderPresetInfo,
} from '../types';

export const SHADER_PRESETS: ShaderPresetInfo[] = [
  {
    id: 'metallic',
    name: 'Metallic Shader',
    badge: 'PBR · Chrome',
    summary: 'GGX metallic reflections, Schlick Fresnel sheen & studio IBL.',
    swatch: '#facc15',
  },
  {
    id: 'toon',
    name: 'Toon Shaders',
    badge: 'Cel · Bands',
    summary: 'Multi-band cel step shading, crisp specular cut & ink rim edge.',
    swatch: '#38bdf8',
  },
  {
    id: 'simple_anime',
    name: 'Simple Anime',
    badge: 'Anime · Clean',
    summary: 'Bright wrapped anime shading, warm skin fill & hair highlight arc.',
    swatch: '#f472b6',
  },
  {
    id: 'dlss5',
    name: 'DLSS5 Shader',
    badge: 'Ultra · Crisp',
    summary: 'Micro-detail edge sharpening, neural clarity & dermal polish.',
    swatch: '#22d3ee',
  },
];

export const DEFAULT_SHADER_PARAMS: ShaderParams = {
  saturation: 1.10,
  contrast: 1.05,
  lightAzimuth: 32,
  rimIntensity: 0.42,
  glossiness: 0.55,
  specularIntensity: 0.95,
  metallic: 0.65,
  toonSteps: 3,
  toonSoftness: 0.06,
  shadowDepth: 1.05,
  animeWarmth: 0.80,
  animeHairSpec: 0.85,
  dlssSharpness: 0.75,
  dlssClarity: 0.80,
  dlssSkinGlow: 0.70,
};

export const DEFAULT_PER_SHADER_PARAMS: Record<ShaderId, ShaderParams> = {
  metallic: {
    ...DEFAULT_SHADER_PARAMS,
    saturation: 1.12,
    contrast: 1.10,
    metallic: 0.78,
    glossiness: 0.72,
    specularIntensity: 1.20,
    rimIntensity: 0.60,
    lightAzimuth: 35,
  },
  toon: {
    ...DEFAULT_SHADER_PARAMS,
    saturation: 1.16,
    contrast: 1.08,
    toonSteps: 3,
    toonSoftness: 0.04,
    shadowDepth: 1.10,
    glossiness: 0.65,
    specularIntensity: 0.90,
    rimIntensity: 0.55,
    lightAzimuth: 30,
  },
  simple_anime: {
    ...DEFAULT_SHADER_PARAMS,
    saturation: 1.08,
    contrast: 1.04,
    animeWarmth: 0.68,
    animeHairSpec: 0.70,
    glossiness: 0.54,
    specularIntensity: 0.72,
    rimIntensity: 0.28,
    shadowDepth: 1.05,
    lightAzimuth: 28,
  },
  dlss5: {
    ...DEFAULT_SHADER_PARAMS,
    saturation: 1.15,
    contrast: 1.10,
    dlssSharpness: 0.90,
    dlssClarity: 0.90,
    dlssSkinGlow: 0.80,
    glossiness: 0.68,
    specularIntensity: 1.10,
    rimIntensity: 0.52,
    lightAzimuth: 32,
  },
};

export function createDefaultShaderSettingsMap(): Record<ShaderId, ShaderParams> {
  return {
    metallic: { ...DEFAULT_PER_SHADER_PARAMS.metallic },
    toon: { ...DEFAULT_PER_SHADER_PARAMS.toon },
    simple_anime: { ...DEFAULT_PER_SHADER_PARAMS.simple_anime },
    dlss5: { ...DEFAULT_PER_SHADER_PARAMS.dlss5 },
  };
}

const USER_SHADER_PRESETS_KEY = 'mmd_studio_user_shader_presets_v1';
const CUSTOM_SHADER_DEFAULTS_KEY = 'mmd_studio_custom_shader_defaults_v1';
const SHADER_IDS: ShaderId[] = ['metallic', 'toon', 'simple_anime', 'dlss5'];

let customDefaultsLoaded = false;
let customDefaultsCache: Partial<Record<ShaderId, ShaderParams>> = {};

function ensureCustomDefaultsLoaded(): void {
  if (customDefaultsLoaded) return;
  customDefaultsLoaded = true;
  try {
    const raw = localStorage.getItem(CUSTOM_SHADER_DEFAULTS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<Record<ShaderId, Partial<ShaderParams>>>;
    if (!parsed || typeof parsed !== 'object') return;
    const next: Partial<Record<ShaderId, ShaderParams>> = {};
    for (const id of SHADER_IDS) {
      const saved = parsed[id];
      if (!saved || typeof saved !== 'object') continue;
      const merged = { ...DEFAULT_PER_SHADER_PARAMS[id] };
      for (const k of Object.keys(merged) as (keyof ShaderParams)[]) {
        const val = saved[k];
        if (typeof val === 'number' && Number.isFinite(val)) {
          merged[k] = val;
        }
      }
      next[id] = merged;
    }
    customDefaultsCache = next;
  } catch {
    // Ignore storage access or malformed JSON errors
  }
}

function persistCustomDefaultsCache(): void {
  try {
    const keys = Object.keys(customDefaultsCache);
    if (keys.length > 0) {
      localStorage.setItem(CUSTOM_SHADER_DEFAULTS_KEY, JSON.stringify(customDefaultsCache));
    } else {
      localStorage.removeItem(CUSTOM_SHADER_DEFAULTS_KEY);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function getDefaultShaderParams(id: ShaderId): ShaderParams {
  ensureCustomDefaultsLoaded();
  const custom = customDefaultsCache[id];
  return custom ? { ...custom } : { ...DEFAULT_PER_SHADER_PARAMS[id] };
}

export function hasCustomShaderDefault(id: ShaderId): boolean {
  ensureCustomDefaultsLoaded();
  return Boolean(customDefaultsCache[id]);
}

export function setShaderAsDefault(id: ShaderId, params: ShaderParams): void {
  ensureCustomDefaultsLoaded();
  customDefaultsCache[id] = { ...DEFAULT_PER_SHADER_PARAMS[id], ...params };
  persistCustomDefaultsCache();
  // Remove temporary override for this shader since it is now the default
  try {
    const raw = localStorage.getItem(USER_SHADER_PRESETS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Record<ShaderId, ShaderParams>>;
      if (parsed && typeof parsed === 'object' && id in parsed) {
        delete parsed[id];
        if (Object.keys(parsed).length > 0) {
          localStorage.setItem(USER_SHADER_PRESETS_KEY, JSON.stringify(parsed));
        } else {
          localStorage.removeItem(USER_SHADER_PRESETS_KEY);
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
}

export function restoreFactoryShaderDefault(id: ShaderId): ShaderParams {
  ensureCustomDefaultsLoaded();
  delete customDefaultsCache[id];
  persistCustomDefaultsCache();
  return { ...DEFAULT_PER_SHADER_PARAMS[id] };
}

export function isShaderCustomized(id: ShaderId, params: ShaderParams): boolean {
  const def = getDefaultShaderParams(id);
  const keys = Object.keys(def) as (keyof ShaderParams)[];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (Math.abs((params[k] ?? def[k]) - def[k]) > 0.0005) {
      return true;
    }
  }
  return false;
}

export function loadShaderSettingsMap(): Record<ShaderId, ShaderParams> {
  const map: Record<ShaderId, ShaderParams> = {
    metallic: getDefaultShaderParams('metallic'),
    toon: getDefaultShaderParams('toon'),
    simple_anime: getDefaultShaderParams('simple_anime'),
    dlss5: getDefaultShaderParams('dlss5'),
  };
  try {
    const raw = localStorage.getItem(USER_SHADER_PRESETS_KEY);
    if (!raw) return map;
    const parsed = JSON.parse(raw) as Partial<Record<ShaderId, Partial<ShaderParams>>>;
    if (!parsed || typeof parsed !== 'object') return map;
    for (const id of SHADER_IDS) {
      const saved = parsed[id];
      if (!saved || typeof saved !== 'object') continue;
      const merged = { ...map[id] };
      for (const k of Object.keys(merged) as (keyof ShaderParams)[]) {
        const val = saved[k];
        if (typeof val === 'number' && Number.isFinite(val)) {
          merged[k] = val;
        }
      }
      map[id] = merged;
    }
  } catch {
    // Ignore storage access or malformed JSON errors
  }
  return map;
}

export function saveUserShaderPresets(settings: Record<ShaderId, ShaderParams>): void {
  try {
    const overrides: Partial<Record<ShaderId, ShaderParams>> = {};
    let hasAny = false;
    for (const id of SHADER_IDS) {
      if (isShaderCustomized(id, settings[id])) {
        overrides[id] = settings[id];
        hasAny = true;
      }
    }
    if (hasAny) {
      localStorage.setItem(USER_SHADER_PRESETS_KEY, JSON.stringify(overrides));
    } else {
      localStorage.removeItem(USER_SHADER_PRESETS_KEY);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export const DEFAULT_BODY_PROPORTIONS: BodyProportions = {
  boobSize: 1.0,
  assSize: 1.0,
  thighSize: 1.0,
};

export interface JiggleShaderUniforms {
  uChestCenter: { value: THREE.Vector3 };
  uChestOffset: { value: THREE.Vector3 };
  uChestOffsetL: { value: THREE.Vector3 };
  uChestOffsetR: { value: THREE.Vector3 };
  uHipCenter: { value: THREE.Vector3 };
  uHipOffset: { value: THREE.Vector3 };
  uHipOffsetL: { value: THREE.Vector3 };
  uHipOffsetR: { value: THREE.Vector3 };
  uThighOffsetL: { value: THREE.Vector3 };
  uThighOffsetR: { value: THREE.Vector3 };
  uBellyOffset: { value: THREE.Vector3 };
  uJiggleRadius: { value: number };
  uUseVertexChest: { value: number };
  uUseVertexHip: { value: number };
  uUseVertexThigh: { value: number };
  uUseVertexBelly: { value: number };

  // Body Proportions (Boob / Ass / Thigh Size)
  uModelHeight: { value: number };
  uBoobCenter: { value: THREE.Vector3 };
  uBoobSize: { value: number };
  uAssCenter: { value: THREE.Vector3 };
  uAssSize: { value: number };
  uThighBounds: { value: THREE.Vector4 };
  uThighSize: { value: number };

  // Shader Mode & Per-Shader Controls
  uShaderMode: { value: number };
  uTime: { value: number };
  uSaturation: { value: number };
  uContrast: { value: number };
  uMetallic: { value: number };
  uGlossiness: { value: number };
  uRimIntensity: { value: number };
  uShadowDepth: { value: number };
  uSpecularIntensity: { value: number };
  uToonSteps: { value: number };
  uToonSoftness: { value: number };
  uAnimeWarmth: { value: number };
  uAnimeHairSpec: { value: number };
  uDlssSharpness: { value: number };
  uDlssClarity: { value: number };
  uDlssSkinGlow: { value: number };
  uLightDir: { value: THREE.Vector3 };
}

export function createGlobalShaderUniforms(): JiggleShaderUniforms {
  const azRad = (DEFAULT_SHADER_PARAMS.lightAzimuth * Math.PI) / 180;
  const lDir = new THREE.Vector3(Math.sin(azRad) * 0.72, 0.72, Math.cos(azRad) * 0.72).normalize();

  return {
    uChestCenter: { value: new THREE.Vector3(0, 1.18, 0.06) },
    uChestOffset: { value: new THREE.Vector3(0, 0, 0) },
    uChestOffsetL: { value: new THREE.Vector3(0, 0, 0) },
    uChestOffsetR: { value: new THREE.Vector3(0, 0, 0) },
    uHipCenter: { value: new THREE.Vector3(0, 0.84, -0.04) },
    uHipOffset: { value: new THREE.Vector3(0, 0, 0) },
    uHipOffsetL: { value: new THREE.Vector3(0, 0, 0) },
    uHipOffsetR: { value: new THREE.Vector3(0, 0, 0) },
    uThighOffsetL: { value: new THREE.Vector3(0, 0, 0) },
    uThighOffsetR: { value: new THREE.Vector3(0, 0, 0) },
    uBellyOffset: { value: new THREE.Vector3(0, 0, 0) },
    uJiggleRadius: { value: 0.24 },
    uUseVertexChest: { value: 0.0 },
    uUseVertexHip: { value: 0.0 },
    uUseVertexThigh: { value: 1.0 },
    uUseVertexBelly: { value: 1.0 },

    uModelHeight: { value: 1.66 },
    uBoobCenter: { value: new THREE.Vector3(0.070, 1.19, 0.072) },
    uBoobSize: { value: 1.0 },
    uAssCenter: { value: new THREE.Vector3(0.068, 0.83, -0.048) },
    uAssSize: { value: 1.0 },
    uThighBounds: { value: new THREE.Vector4(0.090, 0.81, 0.42, 0.0) },
    uThighSize: { value: 1.0 },

    uShaderMode: { value: 3.0 }, // Default DLSS5 Shader
    uTime: { value: 0.0 },
    uSaturation: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.saturation },
    uContrast: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.contrast },
    uMetallic: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.metallic },
    uGlossiness: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.glossiness },
    uRimIntensity: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.rimIntensity },
    uShadowDepth: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.shadowDepth },
    uSpecularIntensity: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.specularIntensity },
    uToonSteps: { value: DEFAULT_PER_SHADER_PARAMS.toon.toonSteps },
    uToonSoftness: { value: DEFAULT_PER_SHADER_PARAMS.toon.toonSoftness },
    uAnimeWarmth: { value: DEFAULT_PER_SHADER_PARAMS.simple_anime.animeWarmth },
    uAnimeHairSpec: { value: DEFAULT_PER_SHADER_PARAMS.simple_anime.animeHairSpec },
    uDlssSharpness: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.dlssSharpness },
    uDlssClarity: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.dlssClarity },
    uDlssSkinGlow: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.dlssSkinGlow },
    uLightDir: { value: lDir },
  };
}

export function syncAnatomyUniforms(
  uniforms: JiggleShaderUniforms,
  anatomy: ModelAnatomyBounds,
  modelHeight: number,
  proportions: BodyProportions
) {
  uniforms.uModelHeight.value = Math.max(0.4, modelHeight);
  uniforms.uBoobCenter.value.set(anatomy.chestHalfX, anatomy.chestCenterY, anatomy.chestCenterZ);
  uniforms.uBoobSize.value = proportions.boobSize;
  uniforms.uAssCenter.value.set(anatomy.hipHalfX, anatomy.hipCenterY, anatomy.hipCenterZ);
  uniforms.uAssSize.value = proportions.assSize;
  uniforms.uThighBounds.value.set(
    anatomy.thighHalfX,
    anatomy.thighTopY,
    anatomy.kneeY,
    anatomy.thighCenterZ
  );
  uniforms.uThighSize.value = proportions.thighSize;
}

const SHADER_MODE_MAP: Record<ShaderId, number> = {
  metallic: 0.0,
  toon: 1.0,
  simple_anime: 2.0,
  dlss5: 3.0,
};

function smoothstepJS(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function precomputeSoftBodyAttributes(
  geometry: THREE.BufferGeometry,
  anatomy: ModelAnatomyBounds,
  modelHeight: number
) {
  const pos = geometry.attributes.position;
  if (!pos) return;
  const count = pos.count;
  const hScale = Math.max(0.25, modelHeight / 1.66);

  const softSculpt = new Float32Array(count * 4);
  const softJiggle = new Float32Array(count * 4);

  const invRB2 = 1 / Math.max(0.0004, (0.115 * hScale) ** 2);
  const invRA2 = 1 / Math.max(0.0004, (0.135 * hScale) ** 2);
  const invRT2 = 1 / Math.max(0.0004, (0.135 * hScale) ** 2);
  const invRBelly2 = 1 / Math.max(0.0004, (0.125 * hScale) ** 2);
  const invRC0_2 = 1 / Math.max(0.0004, (0.135 * hScale) ** 2);
  const invRH0_2 = 1 / Math.max(0.0004, (0.15 * hScale) ** 2);
  const invRTJ2 = 1 / Math.max(0.0004, (0.13 * hScale) ** 2);

  const hipTopY = anatomy.thighTopY;
  const kneeY = anatomy.kneeY;
  const thighSpan = Math.max(0.08 * hScale, hipTopY - kneeY);
  const bellyY = anatomy.hipCenterY + (anatomy.chestCenterY - anatomy.hipCenterY) * 0.42;
  const bellyZ = 0.045 * hScale;

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const isPosX = x >= 0 ? 1 : 0;
    const sideSign = isPosX ? 1 : -1;

    // 1. Boob sculpt & chest jiggle base weights
    const bx = isPosX ? anatomy.chestHalfX : -anatomy.chestHalfX;
    const dbx = x - bx;
    const dby = y - anatomy.chestCenterY;
    const dbz = z - anatomy.chestCenterZ;
    const dbSq = dbx * dbx + dby * dby + dbz * dbz;
    const wB = Math.exp(-dbSq * invRB2) * smoothstepJS(-0.03 * hScale, 0.035 * hScale, dbz);
    const wC0 = Math.exp(-dbSq * invRC0_2) * smoothstepJS(-0.03 * hScale, 0.03 * hScale, dbz);

    // 2. Ass sculpt & hip jiggle base weights
    const ax = isPosX ? anatomy.hipHalfX : -anatomy.hipHalfX;
    const dax = x - ax;
    const day = y - anatomy.hipCenterY;
    const daz = z - anatomy.hipCenterZ;
    const daSq = dax * dax + day * day + daz * daz;
    const backMask = smoothstepJS(0.038 * hScale, -0.015 * hScale, daz);
    const sideBias = smoothstepJS(0.025 * hScale, 0.085 * hScale, Math.abs(x));
    const wA = Math.exp(-daSq * invRA2) * Math.max(backMask, sideBias * 0.6);
    const wH0 = Math.exp(-daSq * invRH0_2) * smoothstepJS(0.04 * hScale, -0.015 * hScale, daz);

    // 3. Thigh sculpt & thigh jiggle weights
    const dtx = x - sideSign * anatomy.thighHalfX;
    const dtz = z - anatomy.thighCenterZ;
    const dtSq = dtx * dtx + dtz * dtz;
    const vMaskSculpt =
      smoothstepJS(kneeY - 0.01 * hScale, kneeY + thighSpan * 0.28, y) *
      (1 - smoothstepJS(hipTopY - thighSpan * 0.14, hipTopY + 0.05 * hScale, y));
    const wT = vMaskSculpt * Math.exp(-dtSq * invRT2);

    const vMaskJiggle =
      smoothstepJS(kneeY + thighSpan * 0.08, kneeY + thighSpan * 0.40, y) *
      (1 - smoothstepJS(hipTopY - thighSpan * 0.12, hipTopY + 0.03 * hScale, y));
    const wTJ = vMaskJiggle * Math.exp(-dtSq * invRTJ2);

    // 4. Belly jiggle weight
    const dbyBelly = y - bellyY;
    const dbzBelly = z - bellyZ;
    const wBelly =
      Math.exp(-(x * x + dbyBelly * dbyBelly + dbzBelly * dbzBelly) * invRBelly2) *
      smoothstepJS(-0.02 * hScale, 0.035 * hScale, dbzBelly);

    const o = i * 4;
    softSculpt[o] = wB;
    softSculpt[o + 1] = wA;
    softSculpt[o + 2] = wT;
    softSculpt[o + 3] = wBelly;

    softJiggle[o] = wC0;
    softJiggle[o + 1] = wH0;
    softJiggle[o + 2] = wTJ;
    softJiggle[o + 3] = isPosX;
  }

  geometry.setAttribute('aSoftSculpt', new THREE.BufferAttribute(softSculpt, 4));
  geometry.setAttribute('aSoftJiggle', new THREE.BufferAttribute(softJiggle, 4));
}

export function createMMDShaderMaterial(
  baseColor: THREE.Color,
  map: THREE.Texture | null,
  transparent: boolean,
  opacity: number,
  alphaTest: number,
  side: THREE.Side,
  baseRoughness: number,
  baseMetalness: number,
  uniforms: JiggleShaderUniforms,
  initialShaderId: ShaderId = 'dlss5'
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: baseColor.clone(),
    map: map || null,
    transparent,
    opacity,
    alphaTest,
    side,
    roughness: baseRoughness,
    metalness: baseMetalness,
    envMapIntensity: 0.0,
  });

  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
  }

  mat.userData.shaderId = initialShaderId;
  mat.customProgramCacheKey = () => `mmd-studio-v9-${mat.userData.shaderId || 'dlss5'}`;

  mat.onBeforeCompile = (shader) => {
    const activeMode: ShaderId = (mat.userData.shaderId as ShaderId) || 'dlss5';

    shader.uniforms.uChestCenter = uniforms.uChestCenter;
    shader.uniforms.uChestOffset = uniforms.uChestOffset;
    shader.uniforms.uChestOffsetL = uniforms.uChestOffsetL;
    shader.uniforms.uChestOffsetR = uniforms.uChestOffsetR;
    shader.uniforms.uHipCenter = uniforms.uHipCenter;
    shader.uniforms.uHipOffset = uniforms.uHipOffset;
    shader.uniforms.uHipOffsetL = uniforms.uHipOffsetL;
    shader.uniforms.uHipOffsetR = uniforms.uHipOffsetR;
    shader.uniforms.uThighOffsetL = uniforms.uThighOffsetL;
    shader.uniforms.uThighOffsetR = uniforms.uThighOffsetR;
    shader.uniforms.uBellyOffset = uniforms.uBellyOffset;
    shader.uniforms.uJiggleRadius = uniforms.uJiggleRadius;
    shader.uniforms.uUseVertexChest = uniforms.uUseVertexChest;
    shader.uniforms.uUseVertexHip = uniforms.uUseVertexHip;
    shader.uniforms.uUseVertexThigh = uniforms.uUseVertexThigh;
    shader.uniforms.uUseVertexBelly = uniforms.uUseVertexBelly;

    shader.uniforms.uModelHeight = uniforms.uModelHeight;
    shader.uniforms.uBoobCenter = uniforms.uBoobCenter;
    shader.uniforms.uBoobSize = uniforms.uBoobSize;
    shader.uniforms.uAssCenter = uniforms.uAssCenter;
    shader.uniforms.uAssSize = uniforms.uAssSize;
    shader.uniforms.uThighBounds = uniforms.uThighBounds;
    shader.uniforms.uThighSize = uniforms.uThighSize;

    shader.uniforms.uShaderMode = uniforms.uShaderMode;
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uSaturation = uniforms.uSaturation;
    shader.uniforms.uContrast = uniforms.uContrast;
    shader.uniforms.uMetallic = uniforms.uMetallic;
    shader.uniforms.uGlossiness = uniforms.uGlossiness;
    shader.uniforms.uRimIntensity = uniforms.uRimIntensity;
    shader.uniforms.uShadowDepth = uniforms.uShadowDepth;
    shader.uniforms.uSpecularIntensity = uniforms.uSpecularIntensity;
    shader.uniforms.uToonSteps = uniforms.uToonSteps;
    shader.uniforms.uToonSoftness = uniforms.uToonSoftness;
    shader.uniforms.uAnimeWarmth = uniforms.uAnimeWarmth;
    shader.uniforms.uAnimeHairSpec = uniforms.uAnimeHairSpec;
    shader.uniforms.uDlssSharpness = uniforms.uDlssSharpness;
    shader.uniforms.uDlssClarity = uniforms.uDlssClarity;
    shader.uniforms.uDlssSkinGlow = uniforms.uDlssSkinGlow;
    shader.uniforms.uLightDir = uniforms.uLightDir;

    shader.vertexShader = `
      attribute vec4 aSoftSculpt;
      attribute vec4 aSoftJiggle;
      uniform vec3 uChestOffsetL;
      uniform vec3 uChestOffsetR;
      uniform vec3 uHipOffsetL;
      uniform vec3 uHipOffsetR;
      uniform vec3 uThighOffsetL;
      uniform vec3 uThighOffsetR;
      uniform vec3 uBellyOffset;
      uniform float uUseVertexChest;
      uniform float uUseVertexHip;
      uniform float uUseVertexThigh;
      uniform float uUseVertexBelly;
      uniform float uModelHeight;
      uniform vec3 uBoobCenter;
      uniform float uBoobSize;
      uniform vec3 uAssCenter;
      uniform float uAssSize;
      uniform vec4 uThighBounds;
      uniform float uThighSize;
      varying vec3 vCustomNormal;
      varying vec3 vCustomViewDir;
      varying float vWorldNormalY;
    ` + shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      float hScale = max(0.25, uModelHeight / 1.66);
      float isPosX = aSoftJiggle.w;
      float sideSign = isPosX > 0.5 ? 1.0 : -1.0;

      // 1. Live Body Proportion Sculpting (using precomputed weights)
      if (abs(uBoobSize - 1.0) > 0.005 && aSoftSculpt.x > 0.001) {
        vec3 bC = vec3(sideSign * uBoobCenter.x, uBoobCenter.y, uBoobCenter.z);
        vec3 dB = transformed - bC;
        transformed += clamp(dB * ((uBoobSize - 1.0) * 0.55 * aSoftSculpt.x), -0.055, 0.055);
      }

      if (abs(uAssSize - 1.0) > 0.005 && aSoftSculpt.y > 0.001) {
        vec3 aC = vec3(sideSign * uAssCenter.x, uAssCenter.y, uAssCenter.z);
        vec3 dA = transformed - aC;
        transformed += clamp(dA * ((uAssSize - 1.0) * 0.50 * aSoftSculpt.y), -0.065, 0.065);
      }

      if (abs(uThighSize - 1.0) > 0.005 && aSoftSculpt.z > 0.001) {
        vec2 dT = vec2(transformed.x - sideSign * uThighBounds.x, transformed.z - uThighBounds.w);
        float deltaT = uThighSize - 1.0;
        float xGain = mix(0.38, 1.0, step(0.0, dT.x * sideSign));
        transformed.x += clamp(dT.x * (deltaT * 0.50 * xGain * aSoftSculpt.z), -0.04, 0.04);
        transformed.z += clamp(dT.y * (deltaT * 0.50 * aSoftSculpt.z), -0.04, 0.04);
      }

      // 2. Bilateral Soft-Body Jiggle (zero exp() in default proportions, early-out for non-soft vertices)
      if (uUseVertexChest > 0.5 && aSoftJiggle.x > 0.00005) {
        float wC = aSoftJiggle.x;
        if (abs(uBoobSize - 1.0) > 0.005) {
          vec3 dC = transformed - vec3(sideSign * uBoobCenter.x, uBoobCenter.y, uBoobCenter.z);
          float rC = 0.135 * hScale * mix(1.0, uBoobSize, 0.45);
          float frontBias = smoothstep(-0.03 * hScale, 0.03 * hScale, dC.z);
          wC = exp(-dot(dC, dC) / max(0.0004, rC * rC)) * frontBias;
        }
        vec3 chestOff = mix(uChestOffsetR, uChestOffsetL, isPosX);
        transformed += clamp(chestOff * wC, -0.04, 0.04);
      }

      if (uUseVertexHip > 0.5 && aSoftJiggle.y > 0.00005) {
        float wH = aSoftJiggle.y;
        if (abs(uAssSize - 1.0) > 0.005) {
          vec3 dH = transformed - vec3(sideSign * uAssCenter.x, uAssCenter.y, uAssCenter.z);
          float rH = 0.15 * hScale * mix(1.0, uAssSize, 0.45);
          float backBias = smoothstep(0.04 * hScale, -0.015 * hScale, dH.z);
          wH = exp(-dot(dH, dH) / max(0.0004, rH * rH)) * backBias;
        }
        vec3 hipOff = mix(uHipOffsetR, uHipOffsetL, isPosX);
        transformed += clamp(hipOff * wH, -0.055, 0.055);
      }

      if (uUseVertexThigh > 0.5 && aSoftJiggle.z > 0.001) {
        vec3 tOff = mix(uThighOffsetR, uThighOffsetL, isPosX);
        transformed += clamp(tOff * aSoftJiggle.z, -0.028, 0.028);
      }

      if (uUseVertexBelly > 0.5 && aSoftSculpt.w > 0.001) {
        transformed += clamp(uBellyOffset * aSoftSculpt.w, -0.025, 0.025);
      }
      `
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `
      #include <project_vertex>
      vCustomNormal = normalize(normalMatrix * objectNormal);
      vCustomViewDir = normalize(-mvPosition.xyz);
      vWorldNormalY = normalize(mat3(modelMatrix) * objectNormal).y;
      `
    );

    shader.fragmentShader = `
      uniform float uSaturation;
      uniform float uContrast;
      uniform float uMetallic;
      uniform float uGlossiness;
      uniform float uRimIntensity;
      uniform float uShadowDepth;
      uniform float uSpecularIntensity;
      uniform float uToonSteps;
      uniform float uToonSoftness;
      uniform float uAnimeWarmth;
      uniform float uAnimeHairSpec;
      uniform float uDlssSharpness;
      uniform float uDlssClarity;
      uniform float uDlssSkinGlow;
      uniform vec3 uLightDir;
      varying vec3 vCustomNormal;
      varying vec3 vCustomViewDir;
      varying float vWorldNormalY;

      float mmdGGX(float NdotH, float rough) {
        float a = rough * rough;
        float a2 = a * a;
        float d = NdotH * NdotH * (a2 - 1.0) + 1.0;
        return a2 / max(0.001, 3.14159265 * d * d);
      }
    ` + shader.fragmentShader;

    // For non-metallic shaders, skip Three.js's heavy PBR lighting & IBL loops completely
    if (activeMode !== 'metallic') {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <lights_physical_fragment>', '')
        .replace('#include <lights_fragment_begin>', '')
        .replace('#include <lights_fragment_maps>', '')
        .replace('#include <lights_fragment_end>', '')
        .replace('#include <aomap_fragment>', '')
        .replace('#include <envmap_fragment>', '');
    }

    let modeBlock = '';
    if (activeMode === 'metallic') {
      modeBlock = `
        // 0: METALLIC SHADER (Studio IBL + GGX Chrome & Satin + Schlick Fresnel)
        float wrap = clamp((NdotL + 0.28) / 1.28, 0.0, 1.0);
        float D = mmdGGX(NdotH, max(0.06, rough * 0.72));
        float F = mix(0.04, 0.92, uMetallic) + (1.0 - mix(0.04, 0.92, uMetallic)) * pow(1.0 - VdotH, 5.0);
        float spec = min(2.8, D * F * 0.34) * uSpecularIntensity * smoothstep(-0.15, 0.3, NdotL);

        vec3 refl = reflect(-V, N);
        float horizon = smoothstep(-0.25, 0.80, refl.y);
        vec3 studioEnv = mix(vec3(0.14, 0.18, 0.26), vec3(1.08, 1.00, 0.92), horizon);
        vec3 metalTint = mix(vec3(1.0), albedo * 1.15, uMetallic * 0.78);
        vec3 pbrMix = mix(albedo * (0.18 + 0.90 * wrap), gl_FragColor.rgb, 0.40 + uMetallic * 0.42);
        vec3 rim = metalTint * fresnel * (0.20 + uRimIntensity * 0.75);

        col = mix(pbrMix, pbrMix * studioEnv, 0.25 + uMetallic * 0.40) + metalTint * spec + rim;
      `;
    } else if (activeMode === 'toon') {
      modeBlock = `
        // 1: TOON SHADER (Clean Anime Cel Shading + Warm Shadow Tone + Subtle Rim)
        float steps = max(2.0, floor(uToonSteps + 0.5));
        float lit = clamp(NdotL * 0.5 + 0.5, 0.0, 1.0);
        float scaled = lit * steps;
        float bandIdx = floor(scaled);
        float frac = scaled - bandIdx;
        float soft = clamp(uToonSoftness, 0.02, 0.25);
        float celT = (bandIdx + smoothstep(0.5 - soft, 0.5 + soft, frac)) / steps;

        vec3 shadowTint = mix(vec3(0.68, 0.65, 0.82), vec3(0.85, 0.62, 0.60), clamp(uShadowDepth - 0.9, 0.0, 1.0));
        vec3 shadowCol = albedo * shadowTint * 0.82;
        vec3 litCol = albedo * 1.04;
        col = mix(shadowCol, litCol, pow(celT, 0.88));

        float specThresh = 0.88 - uGlossiness * 0.24;
        float celSpec = smoothstep(specThresh - 0.04, specThresh + 0.04, NdotH) * smoothstep(0.05, 0.35, NdotL);
        col += albedo * celSpec * 0.28 * uSpecularIntensity;

        float celRim = smoothstep(0.58, 0.68, 1.0 - NdotV) * smoothstep(-0.2, 0.4, NdotL);
        col += albedo * 0.35 * celRim * uRimIntensity;
      `;
    } else if (activeMode === 'simple_anime') {
      modeBlock = `
        // 2: SIMPLE ANIME SHADER (Soft balanced anime wrap + gentle warm skin fill + hair sheen)
        float animeWrap = clamp((NdotL + 0.35) / 1.35, 0.0, 1.0);
        float bandLift = smoothstep(0.20, 0.45, animeWrap);
        vec3 warmShadow = mix(vec3(0.48, 0.46, 0.54), vec3(0.66, 0.54, 0.56), clamp(uAnimeWarmth * 0.60, 0.0, 1.0)) * clamp(1.35 - uShadowDepth * 0.38, 0.45, 1.15);
        vec3 hemiLift = mix(vec3(0.03, 0.025, 0.04), vec3(0.06, 0.05, 0.06), hemiMix) * (uAnimeWarmth * 0.50);
        vec3 shadowCol = albedo * (warmShadow + hemiLift);
        vec3 litCol = albedo * 0.95;
        vec3 animeBase = mix(shadowCol, litCol, bandLift);

        vec3 T = normalize(cross(N, vec3(0.0, 1.0, 0.001)));
        float TdotH = dot(T, H);
        float aniso = pow(max(0.0, sqrt(max(0.0, 1.0 - TdotH * TdotH))), mix(10.0, 38.0, uGlossiness));
        float softSpec = smoothstep(0.48, 0.84, aniso) * pow(NdotH, 6.0) * 0.18 * uAnimeHairSpec * uSpecularIntensity * smoothstep(0.05, 0.35, NdotL);
        vec3 animeRim = mix(vec3(1.0, 0.94, 0.95), albedo, 0.25) * pow(clamp(1.0 - NdotV, 0.0, 1.0), 3.0) * smoothstep(-0.15, 0.45, NdotL) * uRimIntensity * 0.32;

        col = animeBase + vec3(1.0, 0.98, 0.96) * softSpec + animeRim;
      `;
    } else {
      modeBlock = `
        // 3: DLSS5 SHADER (Micro-detail derivative sharpening + local neural clarity + dermal polish)
        float lumaAl = dot(albedo, vec3(0.2126, 0.7152, 0.0722));
        float texDetail = lumaAl - (lumaAl - 0.5 * (abs(dFdx(lumaAl)) + abs(dFdy(lumaAl))));
        float edgeSharp = clamp((abs(dFdx(lumaAl)) + abs(dFdy(lumaAl))) * 4.5, 0.0, 0.24) * uDlssSharpness;
        vec3 sharpAlbedo = albedo * (1.0 + edgeSharp - 0.12 * edgeSharp) + (albedo - vec3(texDetail)) * (0.22 * uDlssSharpness);
        sharpAlbedo = max(vec3(0.0), sharpAlbedo);

        float normCurv = clamp(length(fwidth(N)) * 1.8, 0.0, 0.35);
        float wrapDiff = clamp((NdotL + 0.26) / 1.26, 0.0, 1.0);
        float shadowCurve = pow(wrapDiff, mix(0.82, 1.24, clamp(uDlssClarity * 0.65, 0.0, 1.0)));

        float termGlow = exp(-pow((NdotL + 0.05) * 2.5, 2.0)) * (1.0 - NdotV * 0.3);
        vec3 sssTint = vec3(0.92, 0.28, 0.18) * termGlow * uDlssSkinGlow * 0.36;
        vec3 studioFill = mix(vec3(0.11, 0.13, 0.18), vec3(0.24, 0.26, 0.32), hemiMix);

        float specSharp = mmdGGX(NdotH, max(0.07, rough * 0.62)) * 0.036;
        float specSheen = pow(NdotH, 18.0) * 0.08;
        float dlssSpec = (specSharp + specSheen) * uSpecularIntensity * smoothstep(-0.12, 0.3, NdotL);

        float cavity = mix(0.80, 1.0, pow(NdotV, 0.32)) * (1.0 - normCurv * 0.18 * uDlssClarity);
        vec3 dlssRim = vec3(0.75, 0.90, 1.0) * fresnel * uRimIntensity * (0.40 + 0.25 * uDlssClarity);

        col = sharpAlbedo * (studioFill + vec3(1.02, 0.99, 0.96) * shadowCurve * 0.96 + sssTint) * cavity;
        col += vec3(1.0, 0.98, 0.96) * dlssSpec + dlssRim;
        float cl = mix(1.0, 1.18, clamp(uDlssClarity * 0.65, 0.0, 1.0));
        col = max(vec3(0.0), (col - 0.16) * cl + 0.16);
      `;
    }

    const opaqueReplacement = activeMode === 'metallic'
      ? '#include <opaque_fragment>'
      : 'gl_FragColor = vec4(0.0, 0.0, 0.0, diffuseColor.a);';

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      ${opaqueReplacement}
      vec3 N = normalize(vCustomNormal);
      vec3 V = normalize(vCustomViewDir);
      vec3 L = normalize((viewMatrix * vec4(normalize(uLightDir), 0.0)).xyz);
      vec3 H = normalize(L + V);

      float NdotV = clamp(dot(N, V), 0.001, 1.0);
      float NdotL = dot(N, L);
      float NdotH = max(dot(N, H), 0.0);
      float VdotH = clamp(dot(V, H), 0.0, 1.0);
      float fresnel = pow(1.0 - NdotV, 3.0);

      vec3 albedo = diffuseColor.rgb;
      float hemiMix = clamp(vWorldNormalY * 0.5 + 0.5, 0.0, 1.0);
      float rough = clamp(0.68 - uGlossiness * 0.58, 0.06, 0.88);
      vec3 col = albedo;

      ${modeBlock}

      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);
      col = max(vec3(0.0), (col - 0.18) * uContrast + 0.18);
      gl_FragColor.rgb = col;
      `
    );
  };

  return mat;
}

export function applyShaderPresetToModel(
  model: LoadedMMDModel,
  shaderId: ShaderId,
  params: ShaderParams,
  uniforms: JiggleShaderUniforms,
  envMap: THREE.Texture | null = null
) {
  const modeCode = SHADER_MODE_MAP[shaderId] ?? 3.0;

  const azRad = ((params.lightAzimuth ?? 32) * Math.PI) / 180;
  uniforms.uLightDir.value.set(
    Math.sin(azRad) * 0.72,
    0.72,
    Math.cos(azRad) * 0.72
  ).normalize();

  uniforms.uShaderMode.value = modeCode;
  uniforms.uSaturation.value = params.saturation;
  uniforms.uContrast.value = params.contrast;
  uniforms.uMetallic.value = params.metallic;
  uniforms.uGlossiness.value = params.glossiness;
  uniforms.uRimIntensity.value = params.rimIntensity;
  uniforms.uShadowDepth.value = params.shadowDepth;
  uniforms.uSpecularIntensity.value = params.specularIntensity;
  uniforms.uToonSteps.value = params.toonSteps;
  uniforms.uToonSoftness.value = params.toonSoftness;
  uniforms.uAnimeWarmth.value = params.animeWarmth;
  uniforms.uAnimeHairSpec.value = params.animeHairSpec;
  uniforms.uDlssSharpness.value = params.dlssSharpness;
  uniforms.uDlssClarity.value = params.dlssClarity;
  uniforms.uDlssSkinGlow.value = params.dlssSkinGlow;

  const useIBL = shaderId === 'metallic';

  model.originalMaterials.forEach((orig, mat) => {
    const std = mat as THREE.MeshStandardMaterial;
    if (!std.isMeshStandardMaterial) return;

    const targetEnv = useIBL ? envMap : null;
    if (std.userData.shaderId !== shaderId || std.envMap !== targetEnv) {
      std.userData.shaderId = shaderId;
      std.envMap = targetEnv;
      std.needsUpdate = true;
    }

    if (useIBL) {
      std.metalness = Math.max(orig.metalness, params.metallic);
      std.roughness = Math.max(0.06, 0.50 - params.glossiness * 0.42);
      std.envMapIntensity = 0.25 + params.metallic * 0.75;
    } else {
      std.metalness = 0.0;
      std.roughness = Math.max(0.16, 0.64 - params.glossiness * 0.38);
      std.envMapIntensity = 0.0;
    }
  });
}
