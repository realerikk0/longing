// What she wears besides the dress: a thin chain round the neck with a small flower on it, and at
// each ear a flower on the lobe from which a length of chain hangs with a pearl at its end.
//
// Here: where they are on the figure at rest and how they are made. The chain round the neck lies on
// the skin and goes with the bones under it (render/jewels.ts skins it as the dress is skinned). The
// flowers at the ears go with the head; what hangs from them hangs, and swings when the head moves.

import { UP } from './figure';
import { HEAD } from './headShape';
import type { NetMesh } from './surfaceNets';
import { sdfUpper } from './upperShape';

type V3 = [number, number, number];

export const JEWELS = {
  /**
   * The chain round the neck: how high it lies before the pit of the throat and behind on the nape, how much
   * of the way down it has come by the side of the neck (the larger, the longer it stays high: it lies on the
   * slope of the shoulders there), how far off the skin its middle is, and how thick it is (its radius).
   */
  neck: { front: UP.suprasternale + 0.011, back: UP.cervicale - 0.005, stays: 2.3, off: 0.0006, thick: 0.00042 },
  /** the upright line the chain goes round, front to back */
  axis: -0.020,
  /** the flower on it: how far from its middle its petals are, their radius, and that of the pearl in the middle */
  flower: { out: 0.0024, petal: 0.0012, pearl: 0.0015 },
  /** the lobe of the +X ear, in the head's frame (headShape.ts), and how far out of it the flower stands */
  lobe: [0.0652, 0.0680, -0.0030] as V3, stud: 0.0016,
  /** the flower on the lobe: its petals' middle from its own, and their radius */
  studFlower: { out: 0.0026, petal: 0.0019, heart: 0.0011 },
  /** what hangs from it: how long the chain is, how thick, and the pearl at its end (half its breadth, half its length) */
  hang: { long: 0.074, thick: 0.00032, pearl: [0.0029, 0.0039] },
};

/** a mesh in parts: the faces of the gold first, then those of the pearls */
export interface JewelNet extends NetMesh { gold: number }

class Shapes {
  pos: number[] = [];
  nrm: number[] = [];
  idx: number[] = [];
  /** a ball, drawn out to `r` along each axis */
  ball(c: V3, r: V3, lat = 6, lon = 8) {
    const base = this.pos.length / 3;
    for (let j = 0; j <= lat; j++) for (let i = 0; i < lon; i++) {
      const b = (Math.PI * j) / lat, a = (2 * Math.PI * i) / lon, n: V3 = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)];
      this.pos.push(c[0] + r[0] * n[0], c[1] + r[1] * n[1], c[2] + r[2] * n[2]);
      const m: V3 = [n[0] / r[0], n[1] / r[1], n[2] / r[2]], l = Math.hypot(m[0], m[1], m[2]);
      this.nrm.push(m[0] / l, m[1] / l, m[2] / l);
    }
    for (let j = 0; j < lat; j++) for (let i = 0; i < lon; i++) {
      const a = base + j * lon + i, b = base + j * lon + ((i + 1) % lon), c2 = a + lon, d = b + lon;
      this.idx.push(a, b, c2, b, d, c2);
    }
  }
  /** a wire along a line of points (`shut`: the last goes on into the first) */
  wire(line: V3[], r: number, shut: boolean, sides = 5) {
    const base = this.pos.length / 3, n = line.length;
    let ref: V3 = [0, 0, 1];
    for (let k = 0; k < n; k++) {
      const a = line[shut ? (k + n - 1) % n : Math.max(0, k - 1)], b = line[shut ? (k + 1) % n : Math.min(n - 1, k + 1)];
      const t: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], tl = Math.hypot(t[0], t[1], t[2]) || 1;
      for (let i = 0; i < 3; i++) t[i] /= tl;
      // (a way across it that turns as little as may be from one point to the next)
      const d = ref[0] * t[0] + ref[1] * t[1] + ref[2] * t[2];
      let u: V3 = [ref[0] - d * t[0], ref[1] - d * t[1], ref[2] - d * t[2]];
      if (Math.hypot(u[0], u[1], u[2]) < 1e-3) u = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const ul = Math.hypot(u[0], u[1], u[2]);
      for (let i = 0; i < 3; i++) u[i] /= ul;
      ref = u;
      const w: V3 = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
      for (let i = 0; i < sides; i++) {
        const q = (2 * Math.PI * i) / sides, cs = Math.cos(q), sn = Math.sin(q), o: V3 = [u[0] * cs + w[0] * sn, u[1] * cs + w[1] * sn, u[2] * cs + w[2] * sn];
        this.pos.push(line[k][0] + o[0] * r, line[k][1] + o[1] * r, line[k][2] + o[2] * r);
        this.nrm.push(...o);
      }
    }
    for (let k = 0; k < (shut ? n : n - 1); k++) for (let i = 0; i < sides; i++) {
      const a = base + k * sides + i, b = base + k * sides + ((i + 1) % sides), c = base + ((k + 1) % n) * sides + i, d = base + ((k + 1) % n) * sides + ((i + 1) % sides);
      this.idx.push(a, c, b, b, c, d);
    }
  }
  /** a ring of small balls about a middle, in the plane square to `out`: the petals of a flower */
  petals(c: V3, out: V3, far: number, r: number, count: number, flat = 0.55) {
    const ol = Math.hypot(out[0], out[1], out[2]);
    out = [out[0] / ol, out[1] / ol, out[2] / ol];
    const side: V3 = Math.abs(out[1]) < 0.9 ? [out[2], 0, -out[0]] : [1, 0, 0], sl = Math.hypot(side[0], side[1], side[2]);
    for (let i = 0; i < 3; i++) side[i] /= sl;
    const up: V3 = [out[1] * side[2] - out[2] * side[1], out[2] * side[0] - out[0] * side[2], out[0] * side[1] - out[1] * side[0]];
    for (let k = 0; k < count; k++) {
      const a = (2 * Math.PI * (k + 0.5)) / count, cs = Math.cos(a) * far, sn = Math.sin(a) * far;
      const base = this.pos.length / 3;
      this.ball([0, 0, 0], [r, r, r * flat], 5, 7);
      // (each lies in that plane: its flat way is the way out)
      for (let v = base; v < this.pos.length / 3; v++) for (const A of [this.pos, this.nrm]) {
        const x = A[v * 3], y = A[v * 3 + 1], z = A[v * 3 + 2];
        for (let i = 0; i < 3; i++) A[v * 3 + i] = side[i] * x + up[i] * y + out[i] * z + (A === this.pos ? c[i] + side[i] * cs + up[i] * sn : 0);
      }
    }
  }
}

/** where the skin is the way (sx, cz) from the axis at a height, and so far off it */
function onNeck(a: number, y: number, off: number): V3 {
  const sx = Math.sin(a), cz = Math.cos(a);
  let lo = 0.01, hi = 0.25;
  for (let k = 0; k < 26; k++) { const r = (lo + hi) / 2; if (sdfUpper(Math.abs(r * sx), y, JEWELS.axis + r * cz) < off) lo = r; else hi = r; }
  return [lo * sx, y, JEWELS.axis + lo * cz];
}

/** the chain round the neck with its flower, at rest */
export function makeNecklace(): JewelNet {
  const J = JEWELS, N = J.neck, S = new Shapes(), M = 180, line: V3[] = [];
  for (let k = 0; k < M; k++) {
    const a = (2 * Math.PI * k) / M, y = N.back - (N.back - N.front) * Math.pow(0.5 + 0.5 * Math.cos(a), N.stays);
    line.push(onNeck(a, y, N.off));
  }
  // (it lies evenly: what the outline of the collar bones would put into it in corners is drawn straight)
  for (let pass = 0; pass < 3; pass++) {
    const was = line.map((p) => p.slice() as V3);
    for (let k = 0; k < M; k++) for (let i = 0; i < 3; i++) line[k][i] = 0.25 * was[(k + M - 1) % M][i] + 0.5 * was[k][i] + 0.25 * was[(k + 1) % M][i];
  }
  S.wire(line, N.thick, true);
  // the flower: hung on the chain at the middle of the front, flat on the skin
  const at = line[0], c: V3 = [at[0], at[1] - J.flower.out - 0.0006, at[2] + 0.0011], out: V3 = [0, 0.25, 0.97];
  S.petals(c, out, J.flower.out, J.flower.petal, 5, 0.32);
  const gold = S.idx.length;
  S.ball([c[0] + out[0] * 0.0006, c[1] + out[1] * 0.0006, c[2] + out[2] * 0.0006], [J.flower.pearl, J.flower.pearl, J.flower.pearl]);
  return { n: S.pos.length / 3, pos: Float32Array.from(S.pos), nrm: Float32Array.from(S.nrm), indices: Uint32Array.from(S.idx), gold };
}

/** where what hangs at the +X ear is hung, on the figure at rest: on the outside of the lobe */
export function lobeAt(): V3 {
  const p = HEAD.at(JEWELS.lobe);
  return [p[0] + JEWELS.stud, p[1], p[2]];
}

/** the flower on the lobe of the +X ear, on the figure at rest (it goes with the head) */
export function makeStud(): JewelNet {
  const J = JEWELS, S = new Shapes(), c = lobeAt(), out: V3 = [0.96, 0, 0.28];
  S.ball([c[0] + 0.0007 * out[0], c[1], c[2] + 0.0007 * out[2]], [J.studFlower.heart, J.studFlower.heart, J.studFlower.heart], 5, 7);
  const gold = S.idx.length;
  S.petals(c, out, J.studFlower.out, J.studFlower.petal, 5, 0.35);
  return { n: S.pos.length / 3, pos: Float32Array.from(S.pos), nrm: Float32Array.from(S.nrm), indices: Uint32Array.from(S.idx), gold };
}

/** what hangs from it: the chain from where it is hung (the origin) straight down, and the pearl at its end */
export function makeDrop(): JewelNet {
  const H = JEWELS.hang, S = new Shapes(), line: V3[] = [];
  for (let k = 0; k <= 12; k++) line.push([0, -(H.long - H.pearl[1] * 1.6) * (k / 12), 0]);
  S.wire(line, H.thick, false);
  // (a few small beads along it, as the chain has)
  for (const t of [0.3, 0.52, 0.74]) S.ball([0, -H.long * t, 0], [0.0007, 0.0010, 0.0007], 4, 6);
  S.ball([0, -H.long + H.pearl[1] * 1.75, 0], [0.0011, 0.0011, 0.0011], 4, 6);
  const gold = S.idx.length;
  S.ball([0, -H.long + H.pearl[1], 0], [H.pearl[0], H.pearl[1], H.pearl[0]], 8, 10);
  return { n: S.pos.length / 3, pos: Float32Array.from(S.pos), nrm: Float32Array.from(S.nrm), indices: Uint32Array.from(S.idx), gold };
}
