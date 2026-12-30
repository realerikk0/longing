import * as THREE from 'three';
import { SU, SV, TRIM_FLOOR, type Skirt } from '../sim/skirt';

/** yarn ends drawn at the most */
const MOST = 9000;
/** yarn ends to a metre of torn edge; how long one is (m, from .. to); how thick (m) */
const PER_M = 900, LEN = [0.002, 0.0075], THICK = 0.00028;
/** how far inside the edge an end begins (m): the cloth's own edge is ragged, and eaten into */
const ROOT = 0.0012;

/** numbers that look thrown, the same for the same edge every time (so an end does not jump when the list is made anew) */
function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** corners of a cell at the two ends of each of its edges: left, right, top, bottom */
const EDGE = [[0, 2], [1, 3], [0, 1], [2, 3]];

/** a yarn end: as wide as a pixel, and as faint as it is thinner than one */
export function fringeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uPixel: { value: new THREE.Vector2(1, 1) }, uColour: { value: new THREE.Color('#2b2e36') } },
    vertexShader: /* glsl */ `
uniform vec2 uPixel;
attribute vec3 aTip;
attribute float aFade;
attribute vec2 aCorner;
varying float vShow;
varying float vAlong;
void main() {
  vec4 a = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vec4 b = projectionMatrix * modelViewMatrix * vec4(aTip, 1.0);
  vec4 p = mix(a, b, aCorner.x);
  // across the end as it is seen, in pixels
  vec2 way = (b.xy / b.w - a.xy / a.w) / uPixel;
  float l = length(way);
  vec2 across = l > 1e-5 ? vec2(-way.y, way.x) / l : vec2(1.0, 0.0);
  // An end is finer than a pixel from most of where it is seen: it is drawn a pixel wide and as
  // faint as the share of the pixel it covers. It tapers to its tip.
  float wide = ${THICK.toFixed(6)} * projectionMatrix[1][1] / (p.w * uPixel.y) * (1.0 - 0.6 * aCorner.x);
  float drawn = max(wide, 1.0);
  p.xy += across * aCorner.y * 0.5 * drawn * uPixel * p.w;
  vShow = aFade * min(1.0, wide / drawn);
  vAlong = aCorner.x;
  gl_Position = p;
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uColour;
varying float vShow;
varying float vAlong;
void main() {
  // (a loose end catches more light than the cloth it came out of, most at its tip)
  gl_FragColor = vec4(uColour * (0.8 + 0.7 * vAlong), vShow);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/**
 * Where woven cloth is torn, the yarns that ran across the tear stand out of the edge as loose
 * ends: a fringe. Every cell of the skirt that has lost its neighbour across an edge (the cloth
 * split there, or the neighbour fell away) gets a row of ends along that edge, each a hair-thin
 * strip that faces the eye. They are short, of uneven length, and hang a little.
 *
 * Which edges are torn is looked up when the cloth has split (rebuild); where the ends are is
 * taken from the cloth as it is drawn, whenever that has moved (sync).
 */
export class SkirtFringe {
  readonly mesh: THREE.Mesh;
  /** yarn ends there are now */
  count = 0;
  /** per end: the two vertices of the cloth it stands between (as drawn), and the cell's other two */
  private at = new Int32Array(MOST * 4);
  /** per end: where between the two it stands, how long it is, how far it leans along the edge, how much it hangs */
  private how = new Float32Array(MOST * 4);
  private root = new Float32Array(MOST * 4 * 3);
  private tip = new Float32Array(MOST * 4 * 3);
  private fade = new Float32Array(MOST * 4);
  private geo = new THREE.BufferGeometry();

  constructor() {
    const corner = new Float32Array(MOST * 4 * 2), index = new Uint32Array(MOST * 6);
    for (let k = 0; k < MOST; k++) {
      // (along the end 0 .. 1, across it -1 .. 1)
      corner.set([0, -1, 0, 1, 1, -1, 1, 1], k * 8);
      index.set([k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 2, k * 4 + 1, k * 4 + 3], k * 6);
    }
    const g = this.geo;
    g.setAttribute('position', new THREE.BufferAttribute(this.root, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aTip', new THREE.BufferAttribute(this.tip, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aFade', new THREE.BufferAttribute(this.fade, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.setDrawRange(0, 0);
    const material = fringeMaterial();
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.onBeforeRender = (renderer) => {
      const s = renderer.getDrawingBufferSize(new THREE.Vector2());
      (material.uniforms.uPixel.value as THREE.Vector2).set(2 / s.x, 2 / s.y);
    };
  }

  /** look up which edges of the cloth are torn now, and set yarn ends along them */
  rebuild(skirt: Skirt) {
    const { cc, alive } = skirt, at = this.at, how = this.how;
    const rows = SV - 1;
    let n = 0;
    for (let c = 0; c < skirt.nCells && n < MOST; c++) {
      if (!alive[c]) continue;
      const row = (c / SU) | 0, col = c % SU;
      for (let e = 0; e < 4 && n < MOST; e++) {
        // the cell across this edge, and its two corners that should be this cell's own
        let o = -1, k0 = 0, k1 = 0;
        if (e === 0) { o = row * SU + ((col + SU - 1) % SU); k0 = 1; k1 = 3; }
        else if (e === 1) { o = row * SU + ((col + 1) % SU); k0 = 0; k1 = 2; }
        else if (e === 2) { if (row > 0) o = c - SU; k0 = 2; k1 = 3; }
        else { if (row < rows - 1) o = c + SU; k0 = 0; k1 = 1; }
        // (the waist and the hem are edges the cloth was made with)
        if (o < 0) continue;
        const [a, b] = EDGE[e];
        if (alive[o] && (cc[c * 4 + a] === cc[o * 4 + k0] || cc[c * 4 + b] === cc[o * 4 + k1])) continue;
        // the yarns that ran across it: as many as its length takes (it is as long as it was woven)
        const ua = skirt.rCloth[(c * 4 + a) * 2] - skirt.rCloth[(c * 4 + b) * 2], va = skirt.rCloth[(c * 4 + a) * 2 + 1] - skirt.rCloth[(c * 4 + b) * 2 + 1];
        const len = Math.hypot(ua, va), ends = Math.max(1, Math.round(len * PER_M));
        const rnd = dice(c * 4 + e + 1);
        const [p, q] = EDGE[e ^ 1];
        for (let i = 0; i < ends && n < MOST; i++, n++) {
          at[n * 4] = c * 4 + a; at[n * 4 + 1] = c * 4 + b; at[n * 4 + 2] = c * 4 + p; at[n * 4 + 3] = c * 4 + q;
          how[n * 4] = (i + 0.15 + 0.7 * rnd()) / ends;
          // (most are short, a few long)
          const r = rnd();
          how[n * 4 + 1] = LEN[0] + (LEN[1] - LEN[0]) * r * r;
          how[n * 4 + 2] = 0.7 * (rnd() - 0.5);
          how[n * 4 + 3] = 0.25 + 0.6 * rnd();
        }
      }
    }
    this.count = n;
    this.geo.setDrawRange(0, n * 6);
  }

  /** put the ends where the cloth is, as it is drawn now */
  sync(skirt: Skirt) {
    const n = this.count;
    if (n === 0) return;
    const P = skirt.rPos, F = skirt.rFade, at = this.at, how = this.how, R = this.root, T = this.tip, A = this.fade;
    for (let k = 0; k < n; k++) {
      const a = at[k * 4] * 3, b = at[k * 4 + 1] * 3, p = at[k * 4 + 2] * 3, q = at[k * 4 + 3] * 3, t = how[k * 4];
      const ex = P[b] - P[a], ey = P[b + 1] - P[a + 1], ez = P[b + 2] - P[a + 2];
      const x = P[a] + ex * t, y = P[a + 1] + ey * t, z = P[a + 2] + ez * t;
      // out of the cell: away from its far edge
      let ox = x - (P[p] + (P[q] - P[p]) * t), oy = y - (P[p + 1] + (P[q + 1] - P[p + 1]) * t), oz = z - (P[p + 2] + (P[q + 2] - P[p + 2]) * t);
      const ol = 1 / Math.max(1e-9, Math.hypot(ox, oy, oz)), el = 1 / Math.max(1e-9, Math.hypot(ex, ey, ez));
      ox *= ol; oy *= ol; oz *= ol;
      // it leans a little along the edge, and hangs
      const lean = how[k * 4 + 2];
      let dx = ox + ex * el * lean, dy = oy + ey * el * lean - how[k * 4 + 3], dz = oz + ez * el * lean;
      const len = how[k * 4 + 1], dl = len / Math.max(1e-9, Math.hypot(dx, dy, dz));
      dx *= dl; dy *= dl; dz *= dl;
      const rx = x - ox * ROOT, ry = y - oy * ROOT, rz = z - oz * ROOT, f = Math.min(F[at[k * 4]], F[at[k * 4 + 1]]);
      for (let c = 0; c < 4; c++) {
        const o = (k * 4 + c) * 3;
        R[o] = rx; R[o + 1] = ry; R[o + 2] = rz;
        T[o] = x + dx; T[o + 1] = Math.max(TRIM_FLOOR, y + dy); T[o + 2] = z + dz;
        A[k * 4 + c] = f;
      }
    }
    for (const name of ['position', 'aTip', 'aFade']) {
      const attr = this.geo.attributes[name] as THREE.BufferAttribute;
      attr.addUpdateRange(0, n * 4 * attr.itemSize);
      attr.needsUpdate = true;
    }
  }
}
