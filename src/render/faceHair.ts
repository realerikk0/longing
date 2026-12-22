import * as THREE from 'three';
import { FACE, HEAD, LID, browInside, sdfHead } from '../body/headShape';

// The short hairs of the face: the eyebrows and the lashes, each hair on its own.
//
// A hair is a curved ribbon that turns its breadth to the camera, tapering to a point. As with
// the hair of the head (headHair.ts) none is drawn thinner than a pixel: from further off fewer
// are drawn instead, and the brow keeps its density.

/** one hair: points along it (metres), how wide it is at the root */
export interface Hair { p: number[][]; wide: number }

const POINTS = 6;

export function hairGeometry(hairs: Hair[]): THREE.BufferGeometry {
  const n = hairs.length, pos = new Float32Array(n * POINTS * 6), dir = new Float32Array(n * POINTS * 6), at = new Float32Array(n * POINTS * 8), idx: number[] = [];
  // (which of them are left out from afar: any, all over)
  const order = hairs.map((_, i) => ((i * 0.6180339887 + 0.31) % 1));
  hairs.forEach((h, i) => {
    for (let k = 0; k < POINTS; k++) {
      // (a curve through three points: the start, the middle's pull, the end)
      const t = k / (POINTS - 1), [a, b, c] = h.p, u = 1 - t;
      const p = [0, 1, 2].map((m) => u * u * a[m] + 2 * u * t * b[m] + t * t * c[m]);
      const d = [0, 1, 2].map((m) => 2 * u * (b[m] - a[m]) + 2 * t * (c[m] - b[m]));
      for (let e = 0; e < 2; e++) {
        const v = (i * POINTS + k) * 2 + e;
        pos.set(p, v * 3); dir.set(d, v * 3);
        at.set([e * 2 - 1, h.wide * (1 - 0.85 * t * t), order[i], t], v * 4);
      }
      if (k < POINTS - 1) { const v = (i * POINTS + k) * 2; idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
  g.setAttribute('aAt', new THREE.BufferAttribute(at, 4));
  g.setIndex(idx);
  return g;
}

export function faceHairMaterial(colour: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uColour: { value: colour }, uPixel: { value: 0.001 } },
    vertexShader: /* glsl */ `
attribute vec3 aDir;
attribute vec4 aAt; // which side of it; how wide; where it stands among them (0..1); how far along
uniform float uPixel;
varying float vShade;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 t = (modelViewMatrix * vec4(aDir, 0.0)).xyz;
  vec3 side = normalize(cross(t, mv.xyz) + 1e-9);
  float px = 0.95 * uPixel * -mv.z;
  // (thinner than a pixel: so many fewer of them)
  mv.xyz += side * aAt.x * 0.5 * max(aAt.y, px) * step(aAt.z * px, aAt.y);
  vShade = 0.8 + 0.5 * aAt.w + 0.4 * fract(aAt.z * 37.0);
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uColour;
varying float vShade;
void main() {
  gl_FragColor = vec4(uColour * vShade, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
}

/** tell the hairs how large a pixel is, whenever they are drawn */
export function sizePixels(mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>) {
  const size = new THREE.Vector2();
  mesh.onBeforeRender = (renderer, _s, camera) => {
    renderer.getDrawingBufferSize(size);
    mesh.material.uniforms.uPixel.value = (2 * Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360)) / size.y;
    mesh.material.uniformsNeedUpdate = true;
  };
}

const S = HEAD.s;
/** numbers that look like chance, the same at every start */
const chance = (n: number) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

/** how far forward the skin of the face is at a place seen from the front (the head's frame) */
function faceAt(x: number, y: number): number {
  let lo = 0.03, hi = 0.11;
  for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2, p = HEAD.at([Math.abs(x), y, m]); if (sdfHead(p[0], p[1], p[2]) < 0) lo = m; else hi = m; }
  return lo;
}

/** the hairs of both eyebrows, on the figure at rest */
export function browHairs(): Hair[] {
  const out: Hair[] = [], B = FACE.brow, N = 820;
  for (const sg of [1, -1]) for (let i = 0; i < N; i++) {
    const r = chance(i * 3 + 1 + (sg < 0 ? 5000 : 0)), q = chance(i * 3 + 2 + (sg < 0 ? 5000 : 0)), w = chance(i * 3 + 3 + (sg < 0 ? 5000 : 0));
    // anywhere on the brow, fewer where it begins
    const x = B[0][0] - 0.0012 + (B[2][0] - B[0][0] + 0.0004) * r, y = B[0][1] - 0.0045 + 0.011 * q;
    const into = browInside(x, y);
    if (into < -0.0003 || (r < 0.16 && w > 0.35 + 3.8 * r)) continue;
    // at the inner end they stand up and lean outward; further out they lie along the brow, the
    // upper ones slanting down onto the lower, which slant up
    const t = Math.min(1, (x - B[0][0]) / (B[1][0] - B[0][0]));
    const mid = y - (B[0][1] + (B[1][1] - B[0][1]) * t), flat = Math.min(1, t * 1.5);
    const rise = (1 - flat) * 1.1 + flat * (0.10 - 95 * mid * 1.6) - (t >= 1 ? 0.30 : 0) + 0.35 * (w - 0.5);
    const len = (0.0036 + 0.0020 * w) * (0.70 + 0.30 * flat) * (x > 0.047 ? 0.75 : 1);
    const l = Math.hypot(1, rise), dx = (len * 1) / l, dy = (len * rise) / l;
    const root = [x, y], tip = [x + dx, y + dy * 0.8], bend = [x + dx * 0.5, y + dy * 0.62];
    const put = (p: number[], up: number) => { const h = HEAD.at([p[0], p[1], faceAt(p[0], p[1]) + up]); return [h[0] * sg, h[1], h[2]]; };
    out.push({ p: [put(root, 0.0000), put(bend, 0.0007), put(tip, 0.00035)], wide: 0.00012 * S });
  }
  return out;
}

/** the lashes of the +X eye about the middle of the eye: of the upper lid, or of the lower */
export function lashHairs(lower: boolean): Hair[] {
  const out: Hair[] = [], u = lower ? LID.down : LID.up, [rx, ry, rz] = FACE.lidRad, N = lower ? 40 : 132;
  const x0 = FACE.canthus[0][0] + (lower ? 0.0075 : 0.0030), x1 = FACE.canthus[1][0] - (lower ? 0.0008 : 0.0001);
  for (let i = 0; i < N; i++) {
    const c = chance(i + (lower ? 900 : 0)), t = Math.min(1, Math.max(0, (i + c) / N)), ex = x0 + (x1 - x0) * t;
    const arch = Math.sqrt(Math.max(0, u.R * u.R - (ex - u.cx) ** 2));
    const ey = u.cy + (lower ? -arch - 0.0004 : arch + 0.0001);
    const ez = rz * Math.sqrt(Math.max(0.02, 1 - (ex / rx) ** 2 - (ey / ry) ** 2)) + 0.0002;
    // they lean outward, more the further out; by threes and fours they draw together at the tips
    const lean = -0.30 + 1.45 * t + 0.30 * (chance(Math.floor(i / 4) + 40) - 0.5) - 0.22 * ((i % 4) / 3 - 0.5);
    const len = (lower ? 0.0022 : 0.0044 + 0.0034 * Math.sin(Math.PI * Math.min(1, 0.18 + 0.66 * t))) * (0.72 + 0.42 * chance(i * 7 + 3));
    const p0 = [ex, ey, ez];
    const p1 = lower ? [ex + lean * len * 0.25, ey - len * 0.35, ez + len * 0.55] : [ex + lean * len * 0.42, ey - len * 0.22, ez + len * 0.66];
    const p2 = lower ? [ex + lean * len * 0.6, ey - len * 0.85, ez + len * 0.65] : [ex + lean * len * 0.95, ey + len * 0.36, ez + len * 0.92];
    out.push({ p: [p0, p1, p2].map((p) => p.map((v) => v * S)), wide: (lower ? 0.00009 : 0.00016) * S });
  }
  return out;
}
