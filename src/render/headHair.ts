import * as THREE from 'three';
import { HAIR, LOCK_POINTS, hairFree, hairOnHead, makeHair, type Locks } from '../body/hairStrands';
import { made } from '../body/prebuilt';
import { UP } from '../body/figure';
import { UB, type UpperRig } from '../body/upperBody';

// The hair of the head as it is drawn: single hairs, some twenty thousand of them.
//
// The locks they belong to are worked out once (body/hairStrands.ts) and lie on the card as two
// small pictures. A hair is a ribbon a hair wide that always turns its breadth to the camera; its
// place beside the line of its lock, its own length and its waver are worked out where its
// vertices are drawn, so moving the hair costs nothing here: it goes with the head, below the
// shoulders with the chest, and what hangs free swings a little behind the head's movements.
//
// Hair is lit along itself: a round, shiny thread gives back light in a cone about its own
// direction. So the highlights lie across the hair, one white from its surface and a second,
// wider one of its own colour that has been inside. How much of each lamp gets to a place
// through the rest of the hair is known beforehand.
//
// No hair is drawn thinner than a pixel; seen from further off, fewer of them are drawn instead.

/** hairs to a lock, and to a lock of the fringe */
const PER_LOCK = 17, PER_FRINGE = 22;
/** how thick a hair is drawn, metres (a real one is 0.08 mm; there are five times as many of those) */
const WIDTH = 0.00042;
const f = (v: number) => v.toFixed(5);

const VERT = /* glsl */ `
precision highp float;
precision highp sampler2D;
attribute vec4 aHair;   // which lock; its place in it (across, out); a number of its own
attribute float aRank;  // where it stands among all hairs, 0..1: from afar only the first are drawn
uniform sampler2D uLock, uOut, uLight, uSize;
uniform mat4 uHead, uChest;
uniform vec2 uSway;
uniform float uPixel;   // how large a pixel is at one metre
uniform vec3 uLampDir[4];
varying vec3 vT, vView, vTone;
varying vec4 vLamp;
varying float vSky, vEdge;
float h1(float n) { return fract(sin(n * 78.233 + 1.7) * 43758.5453); }
vec4 along(sampler2D t, int row, float k) {
  int i = int(min(floor(k), ${LOCK_POINTS - 2}.0));
  return mix(texelFetch(t, ivec2(i, row), 0), texelFetch(t, ivec2(i + 1, row), 0), k - float(i));
}
void main() {
  int lock = int(aHair.x);
  float seed = aHair.w, t = position.x;
  vec4 size = texelFetch(uSize, ivec2(lock % 256, lock / 256), 0);
  // each ends at its own length
  float whole = 1.0 - 0.13 * pow(h1(seed), 1.8);
  float s = t * whole, k = s * ${LOCK_POINTS - 1}.0;
  // the line of the lock, smooth through its points
  int i = int(min(floor(k), ${LOCK_POINTS - 2}.0));
  float u = k - float(i);
  vec3 a = texelFetch(uLock, ivec2(max(i - 1, 0), lock), 0).xyz, b = texelFetch(uLock, ivec2(i, lock), 0).xyz;
  vec3 c = texelFetch(uLock, ivec2(i + 1, lock), 0).xyz, d = texelFetch(uLock, ivec2(min(i + 2, ${LOCK_POINTS - 1}), lock), 0).xyz;
  vec3 m1 = 0.5 * (c - a), m2 = 0.5 * (d - b);
  float u2 = u * u, u3 = u2 * u;
  vec3 p = (2.0 * u3 - 3.0 * u2 + 1.0) * b + (u3 - 2.0 * u2 + u) * m1 + (3.0 * u2 - 2.0 * u3) * c + (u3 - u2) * m2;
  vec3 T = normalize((6.0 * u2 - 6.0 * u) * (b - c) + (3.0 * u2 - 4.0 * u + 1.0) * m1 + (3.0 * u2 - 2.0 * u) * m2 + 1e-7);
  vec4 on = along(uOut, lock, k);
  vec3 N = normalize(on.xyz - dot(on.xyz, T) * T), B = cross(T, N);
  float run = on.w;
  // its place beside it: spread over the scalp at the root, drawn together toward the ends
  float across = s < 0.35 ? mix(size.x, size.y, smoothstep(0.0, 0.35, s)) : mix(size.y, size.z, smoothstep(0.55, 1.0, s));
  float stray = step(0.982, h1(seed + 3.0)) * smoothstep(0.1, 0.7, s);
  float deep = mix(0.0008, 0.30 * across + 0.0006, smoothstep(0.0, 0.12, s)) * (1.0 + 1.1 * stray);
  across *= 1.0 + 0.8 * stray;
  // (within a lock the hairs change places on the way down)
  float turn = (h1(seed + 9.0) - 0.5) * 2.2 * s;
  vec2 q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * aHair.yz;
  p += B * q.x * across + N * (0.5 + 0.5 * q.y) * deep;
  // the wave of the lock, and the waver of the hair
  float loose = smoothstep(0.10, 0.45, run) * smoothstep(0.0, 0.35, s);
  float ph = 6.2832 * size.w;
  p += (B * sin(run * 38.0 + ph) + N * 0.55 * abs(sin(run * 31.0 + ph * 1.7))) * mix(0.0050, 0.0105, smoothstep(0.55, 1.0, s)) * loose;
  p += (B * sin(run * 47.0 + 40.0 * seed) + N * sin(run * 36.0 + 23.0 * seed)) * (0.0005 + 0.0010 * stray) * smoothstep(0.02, 0.2, run);
  T = normalize(T + B * cos(run * 38.0 + ph) * mix(0.0050, 0.0105, smoothstep(0.55, 1.0, s)) * 38.0 * loose);

  // with the head, and lower down with the chest
  float w = smoothstep(${f(UP.neckSide - 0.05)}, ${f(UP.chin + 0.01)}, p.y);
  float free = 1.0 - smoothstep(${f(HAIR.frontTip)}, ${f(UP.chin + 0.12)}, p.y);
  vec4 r = vec4(p, 1.0);
  vec3 at = mix((uChest * r).xyz, (uHead * r).xyz, w);
  at.x += uSway.x * free * free;
  at.z += (p.z < 0.0 ? -1.0 : 1.0) * abs(uSway.y) * 0.5 * free * free;
  mat3 turnBy = mat3(uHead);
  T = turnBy * T; N = turnBy * N;

  vec4 mv = viewMatrix * vec4(at, 1.0);
  vec3 tv = (viewMatrix * vec4(T, 0.0)).xyz;
  vec3 side = normalize(cross(tv, mv.xyz) + 1e-7);
  // A hair a pixel or more wide is drawn as wide as it is. Thinner than that each is drawn a
  // pixel wide, and as many fewer of them: hair laid over hair is then as dense as it is near
  // by (faint hairs, every one of them there, would cover the same quarters of a pixel).
  float wide = ${f(WIDTH)} * mix(1.0, size.x < 0.006 ? 0.2 : 0.45, smoothstep(0.72, 1.0, t)) * (size.x < 0.006 ? 0.62 : 1.0) * (0.75 + 0.5 * h1(seed + 5.0)), px = 0.95 * uPixel * -mv.z;
  float drawn = max(wide, px) * step(aRank * px, wide);
  mv.xyz += side * position.y * 0.5 * drawn;
  vEdge = position.y;
  gl_Position = projectionMatrix * mv;

  vT = tv;
  vView = -mv.xyz;
  vLamp = along(uLight, lock, k);
  // (the hairs that lie deeper in a lock get less)
  float under = mix(0.62, 1.0, 0.5 + 0.5 * q.y);
  vLamp *= under;
  // (turned away from a lamp, on the far side of the head, it gets less of it: the grid is coarse)
  for (int l = 0; l < 4; l++) vLamp[l] *= smoothstep(-0.45, 0.35, dot(N, uLampDir[l]));
  vSky = texelFetch(uLock, ivec2(i, lock), 0).w * (1.0 - u) + texelFetch(uLock, ivec2(i + 1, lock), 0).w * u;
  vSky = 0.12 + 0.88 * vSky * under;
  // no two hairs are of one colour, nor are two locks; the ends are paler
  float tone = 0.72 + 0.5 * h1(seed + 11.0) + 0.28 * (size.w - 0.5);
  vTone = vec3(tone * (1.0 + 0.25 * smoothstep(0.45, 1.0, s)), h1(seed + 13.0), s);
}`;

const FRAG = /* glsl */ `
precision highp float;
uniform vec3 uLampDir[4], uLampColor[4];
uniform vec3 uTint;
uniform float uGloss;
varying vec3 vT, vView, vTone;
varying vec4 vLamp;
varying float vSky, vEdge;
#include <common>
#include <dithering_pars_fragment>
void main() {
  vec3 T = normalize(vT), V = normalize(vView);
  // (a thread is round: across its breadth it turns from one side to the other)
  vec3 S = normalize(cross(T, V)), Nr = cross(S, T);
  float round_ = sqrt(max(0.0, 1.0 - vEdge * vEdge));
  vec3 colour = uTint * vTone.x;
  float tv = dot(T, V);
  vec3 sum = vec3(0.0);
  // the scales of a hair lean toward its end: the white highlight lies nearer the root, the coloured one nearer the end
  float lean = 0.07 + 0.05 * (vTone.y - 0.5);
  for (int i = 0; i < 4; i++) {
    if (vLamp[i] < 0.004) continue;
    vec3 L = (viewMatrix * vec4(uLampDir[i], 0.0)).xyz;
    float tl = dot(T, L), sl = sqrt(max(0.0, 1.0 - tl * tl)), sv = sqrt(max(0.0, 1.0 - tv * tv));
    // the angle the two make with the thread, taken together
    float half_ = 0.5 * (asin(clamp(tl, -1.0, 1.0)) + asin(clamp(tv, -1.0, 1.0)));
    float r = half_ - lean, trt = half_ + 1.6 * lean;
    float one = exp(-r * r / (2.0 * 0.075 * 0.075)), two = exp(-trt * trt / (2.0 * 0.15 * 0.15));
    // round the thread: from the front the surface shines, from behind light comes through
    float cphi = dot(normalize(L - tl * T + 1e-5), normalize(V - tv * T + 1e-5));
    float ahead = 0.5 + 0.5 * cphi, through = exp(-half_ * half_ / (2.0 * 0.2 * 0.2)) * pow(max(0.0, -cphi), 6.0);
    vec3 lit = colour * (0.62 * sl * (0.55 + 0.45 * ahead));
    lit += vec3(0.036, 0.033, 0.031) * uGloss * one * sqrt(ahead) * (0.6 + 0.8 * vTone.y);
    lit += pow(uTint, vec3(0.62)) * 0.34 * uGloss * two * ahead * ahead * vTone.x;
    lit += pow(uTint, vec3(0.45)) * 0.55 * through;
    sum += lit * uLampColor[i] * vLamp[i] * mix(0.8, 1.08, round_);
  }
  // the room: a little of its light from all round, and its ceiling mirrored in the crown of the head
  float up = 0.5 + 0.5 * (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz.y * Nr.y;
  sum += (colour * vec3(0.66, 0.68, 0.70) * 1.35 + vec3(0.0035, 0.0037, 0.0040) * up) * vSky;
  gl_FragColor = vec4(sum, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class HeadHair {
  /** the hairs, and the mass that casts their shadow */
  readonly mesh = new THREE.Group();
  /** what of the hair stands in the light (render/rays.ts): a coarse mesh about all of it but the fringe */
  readonly pos: Float32Array;
  readonly indices: Uint32Array;
  readonly n: number;
  readonly locks: Locks;
  /** how far off the camera is, metres: from afar fewer hairs are drawn */
  range = 3;
  private rest: Float32Array;
  private wHead: Float32Array;
  private free: Float32Array;
  private strands: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private hairs: number;
  private caster: THREE.Mesh;
  /** how far the ends have swung from where they hang, and how fast: metres (x, z) */
  private sway = [0, 0];
  private swayV = [0, 0];
  private headWas: number[] | null = null;
  private headV = [0, 0];
  private clock = 0;
  private was = '';

  /** `lamps`: the lamps of the room, the one with a shadow first */
  constructor(rig: UpperRig, private readonly lamps: THREE.DirectionalLight[] = []) {
    const toward = lamps.slice(0, 4).map((l) => new THREE.Vector3().subVectors(l.position, l.target.position).normalize());
    const dirs = toward.map((d) => d.toArray());
    let hair = made('hair', () => makeHair(dirs));
    // (made for other lamps than those that are there: made again)
    if (hair.lamps.length !== dirs.length || hair.lamps.some((d, i) => d.some((v, k) => Math.abs(v - dirs[i][k]) > 1e-6))) hair = makeHair(dirs);
    const L = this.locks = hair.locks, net = hair.mass;
    this.n = net.n; this.rest = net.pos; this.indices = net.indices;
    this.pos = new Float32Array(net.pos);
    this.wHead = new Float32Array(net.n); this.free = new Float32Array(net.n);
    for (let v = 0; v < net.n; v++) { this.wHead[v] = hairOnHead(net.pos[v * 3 + 1]); this.free[v] = hairFree(net.pos[v * 3 + 1]); }
    const cast = new THREE.BufferGeometry();
    cast.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    cast.setIndex(new THREE.BufferAttribute(this.indices, 1));
    // (it is there for its shadow alone)
    this.caster = new THREE.Mesh(cast, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }));
    this.caster.castShadow = true;
    this.caster.frustumCulled = false;

    const tex = (data: Float32Array, w: number, h: number) => { const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; };
    const rows = Math.ceil(L.n / 256), size = new Float32Array(256 * rows * 4);
    size.set(L.size);
    // the hairs, in no order: any first so many of them are spread over the whole head
    const list: number[][] = [];
    let seed = 7;
    const roll = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    for (let l = 0; l < L.n; l++) for (let k = 0; k < (l < L.n - L.fringe ? PER_LOCK : PER_FRINGE); k++) {
      const r = Math.sqrt((k + 0.5) / PER_LOCK), a = k * 2.39996 + l;
      list.push([l, Math.min(1, r) * Math.cos(a) + (roll() - 0.5) * 0.25, Math.min(1, r) * Math.sin(a), roll() * 10]);
    }
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(roll() * (i + 1)), t = list[i]; list[i] = list[j]; list[j] = t; }
    this.hairs = list.length;
    const g = new THREE.InstancedBufferGeometry(), P = LOCK_POINTS + 4;
    const strip = new Float32Array(P * 6), idx: number[] = [];
    for (let k = 0; k < P; k++) for (let e = 0; e < 2; e++) { strip[(k * 2 + e) * 3] = k / (P - 1); strip[(k * 2 + e) * 3 + 1] = e * 2 - 1; }
    for (let k = 0; k < P - 1; k++) idx.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
    g.setAttribute('position', new THREE.BufferAttribute(strip, 3));
    g.setAttribute('aHair', new THREE.InstancedBufferAttribute(new Float32Array(list.flat()), 4));
    g.setAttribute('aRank', new THREE.InstancedBufferAttribute(new Float32Array(list.map((_, i) => i / list.length)), 1));
    g.setIndex(idx);
    g.instanceCount = this.hairs;
    const m = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide,
      uniforms: {
        uLock: { value: tex(L.pos, LOCK_POINTS, L.n) }, uOut: { value: tex(L.out, LOCK_POINTS, L.n) }, uLight: { value: tex(L.light, LOCK_POINTS, L.n) }, uSize: { value: tex(size, 256, rows) },
        uHead: { value: new THREE.Matrix4() }, uChest: { value: new THREE.Matrix4() }, uSway: { value: new THREE.Vector2() }, uPixel: { value: 0.001 },
        uLampDir: { value: [0, 1, 2, 3].map((i) => toward[i] ?? new THREE.Vector3(0, 1, 0)) }, uLampColor: { value: [0, 1, 2, 3].map(() => new THREE.Color(0, 0, 0)) },
        // a dark, cool brown: near black in the shade
        uTint: { value: new THREE.Color(0.0185, 0.0114, 0.0086) }, uGloss: { value: 1 },
      },
    });
    this.strands = new THREE.Mesh(g, m);
    this.strands.frustumCulled = false;
    const size2 = new THREE.Vector2();
    this.strands.onBeforeRender = (renderer, _scene, camera) => {
      const cam = camera as THREE.PerspectiveCamera;
      renderer.getDrawingBufferSize(size2);
      const px = (2 * Math.tan((cam.fov * Math.PI) / 360)) / size2.y;
      m.uniforms.uPixel.value = px;
      // (the hairs further on are none of them drawn at this distance: the vertex shader lets them vanish)
      g.instanceCount = Math.ceil(this.hairs * Math.min(1, (1.25 * WIDTH) / (0.95 * px * Math.max(0.05, this.range - 0.25))));
      this.lamps.slice(0, 4).forEach((l, i) => m.uniforms.uLampColor.value[i].copy(l.color).multiplyScalar(l.intensity));
      m.uniformsNeedUpdate = true;
    };
    this.mesh.add(this.strands, this.caster);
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
    const a = h * 9, b = c * 9, ta = h * 3, tb = c * 3, sx = this.sway[0], sz = this.sway[1], u = this.strands.material.uniforms;
    u.uHead.value.set(R[a], R[a + 1], R[a + 2], T[ta], R[a + 3], R[a + 4], R[a + 5], T[ta + 1], R[a + 6], R[a + 7], R[a + 8], T[ta + 2], 0, 0, 0, 1);
    u.uChest.value.set(R[b], R[b + 1], R[b + 2], T[tb], R[b + 3], R[b + 4], R[b + 5], T[tb + 1], R[b + 6], R[b + 7], R[b + 8], T[tb + 2], 0, 0, 0, 1);
    u.uSway.value.set(sx, sz);
    const { rest, pos, wHead, free } = this;
    for (let v = 0; v < this.n; v++) {
      const o = v * 3, x = rest[o], y = rest[o + 1], z = rest[o + 2], w = wHead[v], q = 1 - w, f2 = free[v] * free[v];
      pos[o] = w * (R[a] * x + R[a + 1] * y + R[a + 2] * z + T[ta]) + q * (R[b] * x + R[b + 1] * y + R[b + 2] * z + T[tb]) + sx * f2;
      pos[o + 1] = w * (R[a + 3] * x + R[a + 4] * y + R[a + 5] * z + T[ta + 1]) + q * (R[b + 3] * x + R[b + 4] * y + R[b + 5] * z + T[tb + 1]);
      // (what lies on the back swings sideways; away from the body only, and less)
      pos[o + 2] = w * (R[a + 6] * x + R[a + 7] * y + R[a + 8] * z + T[ta + 2]) + q * (R[b + 6] * x + R[b + 7] * y + R[b + 8] * z + T[tb + 2]) + (z < 0 ? -Math.abs(sz) : Math.abs(sz)) * 0.5 * f2;
    }
    (this.caster.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    return true;
  }

  /** whether the hair is still swinging */
  get busy(): boolean { return this.sway[0] !== 0 || this.sway[1] !== 0 || this.swayV[0] !== 0 || this.swayV[1] !== 0; }
}
