import * as THREE from 'three';
import { GLSL_NOISE } from './skinMaterial';
import { bodyRing } from '../body/bodyMesh';
import { Y_WAIST } from '../sim/skirt';

/** brushed wool with hem stripes, frayed tear edges and a dithered fade for fallen pieces */
export function makeSkirtMaterial(): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#1d1f24'),
    roughness: 0.95,
    metalness: 0,
    sheen: 1,
    sheenRoughness: 0.75,
    sheenColor: new THREE.Color(0.2, 0.21, 0.24),
    side: THREE.DoubleSide,
    envMapIntensity: 0.6,
  });
  m.shadowSide = THREE.DoubleSide;
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec2 aAng;
attribute float aTear;
attribute float aFade;
varying vec2 vAng;
varying float vTear;
varying float vFade;
varying vec2 vSuv;`,
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAng = aAng; vTear = aTear; vFade = aFade; vSuv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec2 vAng;
varying float vTear;
varying float vFade;
varying vec2 vSuv;
${GLSL_NOISE}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 pc = vec3(vAng * 0.42, vSuv.y * 0.3);
  // screen-door fade for pieces that have fallen off
  if (vFade < 0.999 && hash31(vec3(gl_FragCoord.xy, 1.0)) > vFade) discard;
  // ragged edge along tears
  float fr = vnoise(pc * 420.0) * 0.6 + vnoise(pc * 1100.0) * 0.4;
  if (vTear > 0.01 && fr < vTear * 0.42 - 0.1) discard;
  float fray = smoothstep(0.25, 0.9, vTear);
  // heathered wool
  float sp = vnoise(pc * 900.0);
  float sp2 = vnoise(pc * 2600.0);
  vec3 c = diffuseColor.rgb * (0.82 + 0.3 * sp + 0.22 * sp2);
  // hem trim
  float v = vSuv.y;
  float aa = fwidth(v) * 1.2;
  float s1 = smoothstep(0.878 - aa, 0.878 + aa, v) - smoothstep(0.894 - aa, 0.894 + aa, v);
  float s2 = smoothstep(0.91 - aa, 0.91 + aa, v) - smoothstep(0.926 - aa, 0.926 + aa, v);
  float s3 = smoothstep(0.942 - aa, 0.942 + aa, v) - smoothstep(0.958 - aa, 0.958 + aa, v);
  float stripe = clamp(s1 + s2 + s3, 0.0, 1.0);
  c = mix(c, vec3(0.86, 0.85, 0.82) * (0.9 + 0.15 * sp), stripe);
  // loose threads at torn edges read lighter
  c = mix(c, c * 1.6 + 0.03, fray * step(0.55, fr));
  if (!gl_FrontFacing) c *= 0.8;
  diffuseColor.rgb = c;
}`,
      );
  };
  m.customProgramCacheKey = () => 'skirt-v1';
  return m;
}

/** static elastic waistband hugging the hips */
export function makeWaistband(): THREE.Mesh {
  const N = 128, ROWS = 8;
  const y0 = Y_WAIST - 0.006, y1 = Y_WAIST + 0.042;
  const pos = new Float32Array(N * ROWS * 3);
  const uv = new Float32Array(N * ROWS * 2);
  for (let r = 0; r < ROWS; r++) {
    const t = r / (ROWS - 1);
    const y = y0 + (y1 - y0) * t;
    const edge = Math.sin(t * Math.PI);
    const ring = bodyRing(y, N, 0.0035 + 0.0065 * Math.pow(edge, 0.6));
    pos.set(ring, r * N * 3);
    for (let i = 0; i < N; i++) { uv[(r * N + i) * 2] = i / N; uv[(r * N + i) * 2 + 1] = t; }
  }
  const idx: number[] = [];
  for (let r = 0; r < ROWS - 1; r++) for (let i = 0; i < N; i++) {
    const a = r * N + i, b = r * N + ((i + 1) % N), c = a + N, d = b + N;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#131417'),
    roughness: 0.9,
    sheen: 1,
    sheenRoughness: 0.7,
    sheenColor: new THREE.Color(0.16, 0.17, 0.19),
    side: THREE.DoubleSide,
    envMapIntensity: 0.5,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
