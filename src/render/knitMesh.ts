import * as THREE from 'three';
import { BodyMesh, J_WEB, NR, NU } from '../body/bodyMesh';
import type { Hosiery } from '../sim/hosiery';
import { SHARED } from './shade';

/** vertices to a row of the mesh as drawn by the skin (the seam is doubled) */
const W = NU + 1;
/** vertices to a row, and rows, of the knit as drawn */
const FW = 2 * NU + 1, FH = 2 * NR - 1;

/**
 * The knit as it is drawn: twice as fine each way as it is simulated. A pinch lifts the knit
 * into a tent whose sides are a few cells of the simulation stretched long; drawn cell by cell
 * they show as flat facets with a kinked outline. The vertices in between are laid on the
 * smooth surface through the simulated ones (a Catmull-Rom patch), by the graphics card: it is
 * given where the simulated vertices are as a texture, and every vertex of the fine mesh
 * knows only its place in the grid.
 *
 * Above the legs, where a row is not a ring, and over the toes, where the knit spans from one
 * toe to the next, the vertices in between lie straight between their neighbours: the knit
 * is pinned there anyway.
 */
export class KnitMesh {
  readonly geometry = new THREE.BufferGeometry();
  /** per vertex of the coarse mesh, side by side: where it is; its normal; how the knit is stretched there */
  readonly texture: THREE.DataTexture;
  private data: Float32Array;

  /** rest: where each render vertex of the body lies at rest; lay: how the garment lies there (BodyMesh.rLay) */
  constructor(private body: BodyMesh, hos: Hosiery, rest: Float32Array) {
    const n = 2 * FW * FH;
    const grid = new Float32Array(n * 4), uv = new Float32Array(n * 2), side = new Float32Array(n);
    const pos = new Float32Array(n * 3), lay = new Float32Array(n * 2);
    const jA = body.jCrotch + 2, jB = J_WEB - 2;
    for (let s = 0, f = 0; s < 2; s++) {
      for (let b = 0; b < FH; b++) {
        for (let a = 0; a < FW; a++, f++) {
          const i = a / 2, j = b / 2;
          grid[f * 4] = i; grid[f * 4 + 1] = j; grid[f * 4 + 2] = s; grid[f * 4 + 3] = j >= jA && j <= jB ? 1 : 0;
          uv[f * 2] = i / NU; uv[f * 2 + 1] = j / (NR - 1);
          side[f] = s;
          // where it lies at rest, and how the garment lies there: between its neighbours
          const i0 = a >> 1, j0 = b >> 1, i1 = i0 + (a & 1), j1 = j0 + (b & 1);
          for (const r of [(s * NR + j0) * W + i0, (s * NR + j0) * W + i1, (s * NR + j1) * W + i0, (s * NR + j1) * W + i1]) {
            for (let k = 0; k < 3; k++) pos[f * 3 + k] += 0.25 * rest[r * 3 + k];
            lay[f * 2] += 0.25 * body.rLay[r * 2]; lay[f * 2 + 1] += 0.25 * body.rLay[r * 2 + 1];
          }
        }
      }
    }
    const fid = (s: number, a: number, b: number) => (s * FH + b) * FW + a;
    const index: number[] = [];
    for (let s = 0; s < 2; s++) {
      for (let j = 0; j < NR - 1; j++) {
        for (let i = 0; i < NU; i++) {
          // only the cells below the waist line of the tights
          if (!hos.cellOK[body.cellId(s, i, j)]) continue;
          for (let q = 0; q < 4; q++) {
            const A = fid(s, 2 * i + (q & 1), 2 * j + (q >> 1)), B = A + 1, C = A + FW, D = C + 1;
            if (s === 0) index.push(A, C, B, B, C, D);
            else index.push(A, B, C, B, D, C);
          }
        }
      }
    }
    // the gusset
    const src = body.gIndices;
    for (let k = body.nCells * 6; k < src.length; k++) {
      const r = src[k], s = (r / (NR * W)) | 0, rem = r - s * NR * W;
      index.push(fid(s, 2 * (rem % W), 2 * ((rem / W) | 0)));
    }
    const g = this.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aRest', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aGrid', new THREE.BufferAttribute(grid, 4));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    g.setAttribute('aLay', new THREE.BufferAttribute(lay, 2));
    g.setIndex(index);

    this.data = new Float32Array(3 * W * 2 * NR * 4);
    this.texture = new THREE.DataTexture(this.data, 3 * W, 2 * NR, THREE.RGBAFormat, THREE.FloatType);
    this.texture.magFilter = this.texture.minFilter = THREE.NearestFilter;
    this.texture.generateMipmaps = false;
    this.texture.colorSpace = THREE.NoColorSpace;
    SHARED.uKnitTex.value = this.texture;
    this.sync(hos);
  }

  /**
   * Hand the knit to the graphics card: as it lies now, or (at < 1) as it lay on the way from
   * `was`, where it was a step ago, to where it is now. Nothing is sent if nothing has changed.
   */
  sync(hos: Hosiery, was: Float32Array | null = null, at = 1) {
    const map = this.body.rMap, D = this.data;
    const P = hos.pos, N = hos.nrm, S = hos.stretch, Lw = hos.lengthwise, Al = hos.along;
    const block = W * 4, f = Math.fround;
    const whole = was === null || at >= 1;
    let changed = false;
    for (let row = 0, r = 0, a = 0; row < 2 * NR; row++, a += 2 * block) {
      for (let i = 0; i < W; i++, r++, a += 4) {
        const u = map[r], v = u * 3, b = a + block, c = b + block;
        const x = whole ? P[v] : f(was[v] + (P[v] - was[v]) * at), y = whole ? P[v + 1] : f(was[v + 1] + (P[v + 1] - was[v + 1]) * at), z = whole ? P[v + 2] : f(was[v + 2] + (P[v + 2] - was[v + 2]) * at);
        if (D[a] !== x || D[a + 1] !== y || D[a + 2] !== z || D[b] !== N[v] || D[b + 1] !== N[v + 1] || D[b + 2] !== N[v + 2] || D[c] !== S[u] || D[c + 1] !== Lw[u] || D[c + 2] !== Al[u]) {
          changed = true;
          D[a] = x; D[a + 1] = y; D[a + 2] = z;
          D[b] = N[v]; D[b + 1] = N[v + 1]; D[b + 2] = N[v + 2];
          D[c] = S[u]; D[c + 1] = Lw[u]; D[c + 2] = Al[u];
        }
      }
    }
    if (changed) this.texture.needsUpdate = true;
  }
}

/**
 * Vertex side of whatever draws the knit: knitVertex() finds where the vertex is (kPos), its
 * normal (kNrm) and how the knit is stretched there (kStr: its area over its area off the body,
 * how much of its length along the leg it has kept, how far down its wale it lies).
 */
export const KNIT_VERT_PARS = /* glsl */ `
uniform sampler2D uKnitTex;
// column and row in the mesh that is simulated (whole, or half way to the next), leg, and whether
// the knit between the simulated vertices is laid on the smooth surface through them
attribute vec4 aGrid;
vec3 kPos, kNrm, kStr;
vec4 knitTexel(float i, float j, int block) {
  return texelFetch(uKnitTex, ivec2(int(i) + block * ${W}, int(j) + int(aGrid.z) * ${NR}), 0);
}
vec4 knitWeights(float fr, bool smooth_) {
  return fr < 0.25 ? vec4(0.0, 1.0, 0.0, 0.0) : smooth_ ? vec4(-0.0625, 0.5625, 0.5625, -0.0625) : vec4(0.0, 0.5, 0.5, 0.0);
}
void knitVertex() {
  vec2 g0 = floor(aGrid.xy + 0.01), fr = aGrid.xy - g0;
  bool smooth_ = aGrid.w > 0.5;
  vec4 wu = knitWeights(fr.x, smooth_), wv = knitWeights(fr.y, smooth_);
  kPos = vec3(0.0);
  for (int b = 0; b < 4; b++) {
    if (wv[b] == 0.0) continue;
    float j = clamp(g0.y + float(b) - 1.0, 0.0, ${NR - 1}.0);
    for (int a = 0; a < 4; a++) {
      if (wu[a] == 0.0) continue;
      float i = g0.x + float(a) - 1.0;
      // (where it is smooth a row is a ring)
      i = smooth_ ? mod(i + ${NU}.0, ${NU}.0) : clamp(i, 0.0, ${NU}.0);
      kPos += wu[a] * wv[b] * knitTexel(i, j, 0).xyz;
    }
  }
  vec2 g1 = g0 + step(0.25, fr);
  kNrm = normalize(knitTexel(g0.x, g0.y, 1).xyz + knitTexel(g1.x, g0.y, 1).xyz + knitTexel(g0.x, g1.y, 1).xyz + knitTexel(g1.x, g1.y, 1).xyz);
  kStr = 0.25 * (knitTexel(g0.x, g0.y, 2).xyz + knitTexel(g1.x, g0.y, 2).xyz + knitTexel(g0.x, g1.y, 2).xyz + knitTexel(g1.x, g1.y, 2).xyz);
}
`;
