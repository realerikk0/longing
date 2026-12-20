import * as THREE from 'three';
import { HAIR, hairFree, hairInner, hairTip, sdfHair } from '../body/hairShape';
import { UP } from '../body/figure';
import { surfaceNet } from '../body/surfaceNets';
import { UB, type UpperRig } from '../body/upperBody';
import { sdfUpper } from '../body/upperShape';
import { GLSL_NOISE } from './shade';

// The hair of the head as it is drawn: one mesh over the mass of hairShape.ts.
//
// It goes with the head, and below the shoulders with the chest; what hangs free swings a
// little behind the head's movements and settles (no hair is reckoned on its own). The single
// hairs are drawn on it: each runs down from the crown, so which hair a point is of is told by
// which way from the crown it lies. They give the colour its streaks, bend the light along
// themselves (two highlights across the hair, one white, one of the hair's colour), and end
// each at its own length, which makes the ends ragged.

const f = (v: number) => v.toFixed(5);
const swap = (src: string, what: string, by: string) => {
  if (!src.includes(what)) throw new Error('hair material: nothing to swap for ' + what);
  return src.replace(what, by);
};

const PARS = /* glsl */ `
varying vec3 vRest;
varying float vTip;
varying float vOpen;
${GLSL_NOISE}
vec3 hairT;
float hairShift, hairGlint;
vec3 hairSpec(vec3 L, vec3 V, vec3 N) {
  vec3 H = normalize(L + V);
  vec3 t1 = normalize(hairT + N * (hairShift - 0.09)), t2 = normalize(hairT + N * (hairShift + 0.16));
  float a = dot(t1, H), b = dot(t2, H);
  float s1 = pow(max(0.0, 1.0 - a * a), 110.0), s2 = pow(max(0.0, 1.0 - b * b), 16.0);
  float lit = clamp(dot(N, L) * 0.85 + 0.3, 0.0, 1.0);
  return (vec3(0.032) * s1 + vec3(0.30, 0.19, 0.11) * 0.05 * s2 * hairGlint) * lit;
}
float hairDiff(vec3 L, vec3 N) {
  // hair is lit round its far side a little, and most where the light falls across it
  float w = clamp((dot(N, L) + 0.35) / 1.35, 0.0, 1.0), tl = dot(hairT, L);
  return w * (0.55 + 0.45 * sqrt(max(0.0, 1.0 - tl * tl)));
}`;

export function makeHairMaterial(): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    // soft black, a little brown where the light goes through it
    color: new THREE.Color(0.012, 0.008, 0.0065),
    roughness: 0.6, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.2,
  });
  m.shadowSide = THREE.DoubleSide;
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = swap(sh.vertexShader, '#include <common>', '#include <common>\nattribute vec3 aRest;\nattribute float aTip;\nattribute float aOpen;\nvarying vec3 vRest;\nvarying float vTip;\nvarying float vOpen;');
    sh.vertexShader = swap(sh.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>\nvRest = aRest; vTip = aTip; vOpen = aOpen;');
    sh.fragmentShader = swap(sh.fragmentShader, '#include <common>', '#include <common>\n' + PARS);
    sh.fragmentShader = swap(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
// which hair: by the way from the crown
vec2 hairCS = normalize(vec2(vRest.x, vRest.z - ${f(HAIR.crownZ)}) + 1e-5);
float hairFine = vnoise(vec3(hairCS * 170.0, vRest.y * 2.0));
float hairLock = vnoise(vec3(hairCS * 36.0, 5.0 + vRest.y * 1.2));
// each ends at its own length
if (vTip < 0.06 + 0.95 * pow(hairFine, 1.2) * (0.45 + 0.9 * hairLock)) discard;
diffuseColor.rgb *= (0.55 + 0.9 * hairLock) * (0.7 + 0.6 * hairFine);
hairShift = (hairLock - 0.5) * 0.22 + (hairFine - 0.5) * 0.10;
hairGlint = 0.5 + hairFine;`);
    sh.fragmentShader = swap(sh.fragmentShader, '#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  // the hairs run down, and out from the crown where they lie level
  vec3 down = (viewMatrix * vec4(0.0, -1.0, 0.0, 0.0)).xyz, out_ = (viewMatrix * vec4(hairCS.x, 0.0, hairCS.y, 0.0)).xyz;
  vec3 g = down + 0.2 * out_;
  hairT = normalize(g - dot(g, normal) * normal);
  // a lock is round across: the normal leans off its middle to either side
  vec3 across = (viewMatrix * vec4(hairCS.y, 0.0, -hairCS.x, 0.0)).xyz;
  vec2 cs2 = normalize(hairCS + 0.012 * vec2(hairCS.y, -hairCS.x));
  float slope = vnoise(vec3(cs2 * 36.0, 5.0 + vRest.y * 1.2)) - hairLock;
  normal = normalize(normal - across * slope * 1.3);
}`);
    let lights = THREE.ShaderChunk.lights_physical_pars_fragment;
    lights = swap(lights, 'reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;',
      'reflectedLight.directSpecular += directLight.color * hairSpec( directLight.direction, geometryViewDir, geometryNormal );');
    lights = swap(lights, 'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );',
      'reflectedLight.directDiffuse += directLight.color * hairDiff( directLight.direction, geometryNormal ) * diffuseBRDF;');
    sh.fragmentShader = swap(sh.fragmentShader, '#include <lights_physical_pars_fragment>', lights);
    // what is close over the hair, and the hair over itself, keep the light of the room from it
    sh.fragmentShader = swap(sh.fragmentShader, '#include <aomap_fragment>', `#include <aomap_fragment>
reflectedLight.indirectDiffuse *= vOpen;
reflectedLight.indirectSpecular *= vOpen * vOpen;
reflectedLight.directDiffuse *= mix(0.55, 1.0, vOpen);
reflectedLight.directSpecular *= mix(0.3, 1.0, vOpen);`);
  };
  m.customProgramCacheKey = () => 'hair-v3';
  return m;
}

/** the cells of the hair's mesh */
const CELL = 0.003;

export class HeadHair {
  readonly n: number;
  readonly mesh: THREE.Mesh;
  /** where its vertices are now (what stands in the light: render/rays.ts) */
  readonly pos: Float32Array;
  readonly indices: Uint32Array;
  private rest: Float32Array;
  private restN: Float32Array;
  private nrm: Float32Array;
  /** how much of each vertex goes with the head (the rest with the chest), and how freely it swings */
  private wHead: Float32Array;
  private free: Float32Array;
  /** how far the ends have swung from where they hang, and how fast: metres (x, z) */
  private sway = [0, 0];
  private swayV = [0, 0];
  private headWas: number[] | null = null;
  private headV = [0, 0];
  private clock = 0;
  private was = '';

  constructor(rig: UpperRig) {
    const top = UP.vertex + 0.03, bottom = HAIR.backTip - 0.01;
    const net = surfaceNet(sdfHair, {
      box: [-0.125, bottom, -0.16, 0.125, top, 0.13], h: CELL,
      // (not what lies against the skin and the cloth: it is never seen)
      keep: (x, y, z) => !hairInner(x, y, z),
    });
    const n = this.n = net.n;
    this.rest = net.pos; this.restN = net.nrm; this.indices = net.indices;
    this.pos = new Float32Array(net.pos); this.nrm = new Float32Array(net.nrm);
    this.wHead = new Float32Array(n); this.free = new Float32Array(n);
    const tip = new Float32Array(n), open = new Float32Array(n);
    const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const reach = [0.012, 0.035, 0.08], share = [0.3, 0.35, 0.35];
    for (let v = 0; v < n; v++) {
      const x = net.pos[v * 3], y = net.pos[v * 3 + 1], z = net.pos[v * 3 + 2];
      this.wHead[v] = ss(UP.neckSide - 0.05, UP.chin + 0.01, y);
      this.free[v] = hairFree(x, y, z);
      tip[v] = hairTip(x, y, z);
      // how open to the room: little under the hair, against the neck, between the locks
      let o = 0;
      for (let k = 0; k < 3; k++) {
        const d = reach[k], px = x + net.nrm[v * 3] * d, py = y + net.nrm[v * 3 + 1] * d, pz = z + net.nrm[v * 3 + 2] * d;
        o += share[k] * Math.min(1, Math.max(0, Math.min(sdfHair(px, py, pz), sdfUpper(Math.abs(px), py, pz)) / d));
      }
      open[v] = 0.25 + 0.75 * o;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nrm, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aRest', new THREE.BufferAttribute(this.rest, 3));
    g.setAttribute('aTip', new THREE.BufferAttribute(tip, 1));
    g.setAttribute('aOpen', new THREE.BufferAttribute(open, 1));
    g.setIndex(new THREE.BufferAttribute(this.indices, 1));
    this.mesh = new THREE.Mesh(g, makeHairMaterial());
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.update(rig, 0, false);
  }

  /**
   * Move the hair with the head and the chest, and let what hangs swing: `dt` seconds on,
   * stirred a little by the air while `lively`. Returns whether it has moved.
   */
  update(rig: UpperRig, dt: number, lively: boolean): boolean {
    const R = rig.R, T = rig.T, h = UB.HEAD, c = UB.CHEST;
    // the swing: the ends lag behind the head and come after it, as a weight on a string does
    const hx = rig.o[h * 3], hz = rig.o[h * 3 + 2];
    if (dt > 0 && this.headWas) {
      const vx = (hx - this.headWas[0]) / dt, vz = (hz - this.headWas[1]) / dt;
      const ax = (vx - this.headV[0]) / dt, az = (vz - this.headV[1]) / dt;
      this.headV = [vx, vz];
      this.clock += dt;
      const W = 2 * Math.PI * 1.1, Z = 0.22;
      // (the air: a slow, small push now this way, now that)
      const air = lively ? [0.0035 * Math.sin(this.clock * 0.9) + 0.002 * Math.sin(this.clock * 2.3 + 1), 0.0015 * Math.sin(this.clock * 1.4 + 2)] : [0, 0];
      const acc = [Math.max(-6, Math.min(6, ax)), Math.max(-6, Math.min(6, az))];
      for (let k = 0; k < 2; k++) {
        this.swayV[k] += (-W * W * (this.sway[k] - air[k]) - 2 * Z * W * this.swayV[k] - 0.6 * acc[k]) * dt;
        this.sway[k] = Math.max(-0.04, Math.min(0.04, this.sway[k] + this.swayV[k] * dt));
      }
      if (!lively && Math.abs(this.sway[0]) + Math.abs(this.sway[1]) < 2e-5 && Math.abs(this.swayV[0]) + Math.abs(this.swayV[1]) < 2e-4) { this.sway = [0, 0]; this.swayV = [0, 0]; }
    }
    this.headWas = [hx, hz];
    const key = `${this.sway[0].toFixed(5)} ${this.sway[1].toFixed(5)} ${R[h * 9].toFixed(6)} ${R[h * 9 + 1].toFixed(6)} ${R[h * 9 + 5].toFixed(6)} ${T[h * 3].toFixed(5)} ${T[h * 3 + 1].toFixed(5)} ${T[h * 3 + 2].toFixed(5)} ${R[c * 9 + 1].toFixed(6)} ${T[c * 3].toFixed(5)} ${T[c * 3 + 2].toFixed(5)}`;
    if (key === this.was) return false;
    this.was = key;
    const { rest, restN, pos, nrm, wHead, free } = this;
    const a = h * 9, b = c * 9, ta = h * 3, tb = c * 3, sx = this.sway[0], sz = this.sway[1];
    for (let v = 0; v < this.n; v++) {
      const o = v * 3, x = rest[o], y = rest[o + 1], z = rest[o + 2], w = wHead[v], u = 1 - w;
      const f2 = free[v] * free[v];
      pos[o] = w * (R[a] * x + R[a + 1] * y + R[a + 2] * z + T[ta]) + u * (R[b] * x + R[b + 1] * y + R[b + 2] * z + T[tb]) + sx * f2;
      pos[o + 1] = w * (R[a + 3] * x + R[a + 4] * y + R[a + 5] * z + T[ta + 1]) + u * (R[b + 3] * x + R[b + 4] * y + R[b + 5] * z + T[tb + 1]);
      // (what lies on the back swings sideways; away from the body only, and less)
      pos[o + 2] = w * (R[a + 6] * x + R[a + 7] * y + R[a + 8] * z + T[ta + 2]) + u * (R[b + 6] * x + R[b + 7] * y + R[b + 8] * z + T[tb + 2]) + (z < 0 ? -Math.abs(sz) : Math.abs(sz)) * 0.5 * f2;
      const nx = restN[o], ny = restN[o + 1], nz = restN[o + 2];
      nrm[o] = R[a] * nx + R[a + 1] * ny + R[a + 2] * nz;
      nrm[o + 1] = R[a + 3] * nx + R[a + 4] * ny + R[a + 5] * nz;
      nrm[o + 2] = R[a + 6] * nx + R[a + 7] * ny + R[a + 8] * nz;
    }
    const g = this.mesh.geometry;
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.normal as THREE.BufferAttribute).needsUpdate = true;
    return true;
  }

  /** whether the hair is still swinging */
  get busy(): boolean { return this.sway[0] !== 0 || this.sway[1] !== 0 || this.swayV[0] !== 0 || this.swayV[1] !== 0; }
}
