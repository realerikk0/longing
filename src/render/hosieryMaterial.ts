import * as THREE from 'three';
import { GLSL_NOISE } from './skinMaterial';
import { NU, NR } from '../body/bodyMesh';

export interface HosieryUniforms {
  uTex0: { value: THREE.Texture };
  uTex1: { value: THREE.Texture };
  uTau: { value: number };
  uGrid: { value: THREE.Vector2 };
  uFiber: { value: THREE.Color };
}

/**
 * Sheer knit: opacity follows the fibre cover factor, so it thins where the
 * fabric is stretched and thickens towards grazing angles. Holes and ladders
 * come from a per-cell damage texture.
 */
export function makeHosieryMaterial(tex0: THREE.Texture, tex1: THREE.Texture) {
  const uniforms: HosieryUniforms = {
    uTex0: { value: tex0 },
    uTex1: { value: tex1 },
    uTau: { value: 0.6 },
    uGrid: { value: new THREE.Vector2(NU, NR - 1) },
    uFiber: { value: new THREE.Color('#0b0b0d') },
  };
  const m = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.62,
    metalness: 0,
    sheen: 1,
    sheenRoughness: 0.42,
    sheenColor: new THREE.Color(0.32, 0.32, 0.36),
    specularIntensity: 0.35,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    envMapIntensity: 0.7,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float aSide;
attribute float aStretch;
varying float vHSide;
varying float vStretch;
varying vec2 vHuv;`,
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHSide = aSide; vStretch = aStretch; vHuv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uTex0;
uniform sampler2D uTex1;
uniform float uTau;
uniform vec2 uGrid;
uniform vec3 uFiber;
varying float vHSide;
varying float vStretch;
varying vec2 vHuv;
float hTau = 1.0;
float hRim = 0.0;
${GLSL_NOISE}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec4 dmg = vHSide < 0.5 ? texture2D(uTex0, vHuv) : texture2D(uTex1, vHuv);
  vec2 g = vHuv * uGrid;
  float nz = vnoise(vec3(g * 1.9, vHSide * 9.0)) * 0.55 + vnoise(vec3(g * 5.3, 3.0 + vHSide)) * 0.3 + vnoise(vec3(g * 13.0, 1.0)) * 0.15;
  // frayed hole outline, below the grid resolution
  float integ = dmg.r + (nz - 0.5) * 0.34;
  if (integ < 0.5) discard;
  hRim = 1.0 - smoothstep(0.5, 0.66, integ);
  // ladders: only the course floats remain
  float lad = smoothstep(0.25, 0.75, dmg.g + (nz - 0.5) * 0.3);
  float rung = 0.5 + 0.5 * sin(g.y * 6.2831853 * 2.6 + nz * 5.0);
  float wale = 0.5 + 0.5 * sin(g.x * 6.2831853 * 3.0 + nz * 2.0);
  float ladTau = 0.1 + 0.42 * smoothstep(0.62, 0.95, rung) + 0.16 * smoothstep(0.75, 0.98, wale);
  // knit structure, faded out when it would alias
  vec2 kf = g * vec2(9.0, 11.0);
  float px = max(fwidth(kf.x), fwidth(kf.y));
  float knit = 1.0 + 0.32 * sin(kf.x * 6.2831853) * sin(kf.y * 6.2831853 + 1.57 * step(0.5, fract(kf.x * 0.5)));
  knit = mix(knit, 1.0, smoothstep(0.25, 0.7, px));
  hTau = uTau * (2.0 / max(vStretch, 0.5)) * mix(1.0, ladTau, lad) * knit * (1.0 + 2.2 * hRim);
  hTau *= 0.93 + 0.14 * nz;
  diffuseColor.rgb = uFiber * (1.0 + 0.25 * (nz - 0.5));
}`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
  float cosT = abs(dot(normalize(normal), normalize(vViewPosition)));
  float cover = 1.0 - exp(-hTau / max(cosT, 0.1));
  diffuseColor.a = clamp(cover, 0.0, 1.0);
}
#include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => 'hosiery-v1';
  return { material: m, uniforms };
}

export interface FabricColor {
  id: string;
  name: string;
  fiber: string;
  sheen: [number, number, number];
  swatch: string;
}

export const FABRIC_COLORS: FabricColor[] = [
  { id: 'black', name: '墨黑', fiber: '#0b0b0d', sheen: [0.32, 0.32, 0.36], swatch: '#1b1b20' },
  { id: 'grey', name: '烟灰', fiber: '#3a3d44', sheen: [0.4, 0.41, 0.45], swatch: '#555962' },
  { id: 'nude', name: '裸肤', fiber: '#c79a80', sheen: [0.55, 0.42, 0.36], swatch: '#d2a68c' },
  { id: 'white', name: '月白', fiber: '#e9e6e0', sheen: [0.6, 0.6, 0.6], swatch: '#ecebe6' },
  { id: 'wine', name: '酒红', fiber: '#4a0f1c', sheen: [0.5, 0.2, 0.24], swatch: '#5e1626' },
  { id: 'navy', name: '藏青', fiber: '#111a36', sheen: [0.25, 0.3, 0.5], swatch: '#1a2547' },
];

export function tauForDenier(d: number): number {
  return 0.03 * d;
}
