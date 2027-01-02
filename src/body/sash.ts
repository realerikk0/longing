// The sash of the dress and its bow.
//
// A band of satin is tied round the waist over the dress, with a bow before her left hip whose two
// ends hang down the skirt. Here: the band, the knot, the two loops, and the ends as far down as the
// seam at the hips, at rest. All of that is worn on the pelvis and goes where it goes (up to the
// waist the dress follows no other bone). From the seam on the ends lie on the cloth of the skirt and
// go with that: for those, here is only how they are cut (render/sash.ts lays them on the cloth).

import { H } from './figure';
import { TIED, sdfTop } from './upperMesh';

type V3 = [number, number, number];
const st = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** the upright line the angles round the figure are counted about (as the seam of the skirt is laid out: sim/skirt.ts) */
const AXIS_Z = -0.012;
/** where the skirt is sewn on (Y_WAIST of sim/skirt.ts) */
const SEAM = H.abdomen - 0.012;

export const SASH = {
  /** the height of the middle of the band: a little over the narrowest of the waist; and half its width */
  y: TIED.y, half: TIED.half,
  /** where the bow sits: at this angle round the figure from the middle of the front, toward her left */
  at: TIED.at,
  /** a loop of the bow: how far it reaches to the side, half its width where it is widest, how far it stands out, and by how much it rises toward its tip (for a metre to the side) */
  loop: { long: 0.090, half: 0.043, out: 0.024, rise: 0.05 },
  /**
   * The two ends: how far each hangs from the knot along the cloth, where it leaves the knot and how much it
   * goes to the side for every metre down (toward her left: more than nothing), and how far off the cloth it lies.
   * Half its width from the knot down to where it is full, and how much of a metre its end is cut aslant by across its width.
   */
  ends: [{ long: 0.362, from: -0.009, aside: -0.080, off: 0.0026 }, { long: 0.322, from: 0.010, aside: 0.055, off: 0.0050 }],
  endHalf: [0.015, 0.022], endFull: 0.24, aslant: 0.034,
  /** the ends go over from the dress onto the skirt this far above its seam */
  join: 0.002,
};
/** how far down from the knot the ends reach the seam of the skirt */
export const SASH_SEAM = SASH.y - SEAM - SASH.join;

/**
 * An end of the sash `d` down from the knot, at `s` across its width (-1..1): how far to the side of the bow
 * it lies along the cloth (toward her left: more than nothing), how far off the cloth, and whether it has ended.
 */
export function sashEnd(k: number, d: number, s: number): { u: number; off: number; over: boolean } {
  const e = SASH.ends[k], half = SASH.endHalf[0] + (SASH.endHalf[1] - SASH.endHalf[0]) * st(0.01, SASH.endFull, d);
  // (it is creased down its middle a little, as a ribbon that was tied is, and waves as it hangs)
  const off = e.off + 0.0016 * (1 - s * s) + 0.0009 * Math.sin(d * 34 + 2.1 * k) * s + 0.0007 * Math.sin(d * 21 + 1.3 * k + 1);
  return { u: e.from + e.aside * d + s * half, off, over: d > e.long + SASH.aslant * s * (k ? -1 : 1) };
}

/** a mesh of the sash: where its vertices are, which way they face, and how far along and across the ribbon they lie (for the sheen of the satin) */
export interface SashNet { pos: Float32Array; nrm: Float32Array; uv: Float32Array; indices: Uint32Array }

/** sheets of ribbon, gathered into one mesh */
export class Ribbons {
  private pos: number[] = [];
  private nrm: number[] = [];
  private uv: number[] = [];
  private idx: number[] = [];

  /**
   * A sheet from rows of points, each of as many; `shut`: the last column goes on into the first. It faces the
   * way `out` points at its vertex `probe` (row, column). `lay`: how far along the ribbon each row lies, metres
   * (across it: by its columns).
   */
  sheet(rows: V3[][], out: V3, probe: [number, number], shut = false, lay?: (row: number, col: number) => [number, number]): number {
    const R = rows.length, C = rows[0].length, base = this.pos.length / 3, n: V3[][] = [];
    const at = (j: number, i: number): V3 => rows[Math.min(R - 1, Math.max(0, j))][shut ? (i + C) % C : Math.min(C - 1, Math.max(0, i))];
    for (let j = 0; j < R; j++) {
      n.push([]);
      for (let i = 0; i < C; i++) {
        const a = at(j, i + 1), b = at(j, i - 1), c = at(j + 1, i), d = at(j - 1, i);
        const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], v = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
        const w: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(w[0], w[1], w[2]) || 1;
        n[j].push([w[0] / l, w[1] / l, w[2] / l]);
      }
    }
    // (where a sheet is drawn together into a point it faces no way of its own: there it faces as it does beside that)
    for (let pass = 0; pass < 3; pass++) for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) {
      if (n[j][i][0] !== 0 || n[j][i][1] !== 0 || n[j][i][2] !== 0) continue;
      const m: V3 = [0, 0, 0];
      for (const [dj, di] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        const jj = Math.min(R - 1, Math.max(0, j + dj)), ii = shut ? (i + di + C) % C : Math.min(C - 1, Math.max(0, i + di));
        for (let k = 0; k < 3; k++) m[k] += n[jj][ii][k];
      }
      const l = Math.hypot(m[0], m[1], m[2]);
      if (l > 0) n[j][i] = [m[0] / l, m[1] / l, m[2] / l];
    }
    const p = n[probe[0]][probe[1]], turn = p[0] * out[0] + p[1] * out[1] + p[2] * out[2] < 0 ? -1 : 1;
    for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) {
      this.pos.push(...rows[j][i]);
      this.nrm.push(n[j][i][0] * turn, n[j][i][1] * turn, n[j][i][2] * turn);
      this.uv.push(...(lay ? lay(j, i) : [j / (R - 1), i / (C - 1)]));
    }
    for (let j = 0; j + 1 < R; j++) for (let i = 0; i < (shut ? C : C - 1); i++) {
      const a = base + j * C + i, b = base + j * C + ((i + 1) % C), c = a + C, d = b + C;
      if (turn > 0) this.idx.push(a, b, c, b, d, c); else this.idx.push(a, c, b, b, c, d);
    }
    return base;
  }

  net(): SashNet {
    return { pos: Float32Array.from(this.pos), nrm: Float32Array.from(this.nrm), uv: Float32Array.from(this.uv), indices: Uint32Array.from(this.idx) };
  }
}

/** the band round the waist, the bow, and the ends down to the seam of the skirt: at rest */
export function makeSash(): SashNet {
  // The outside of the dress, asked for at the crossings of a grid of angles and heights and nowhere else (each
  // takes some twenty questions put to the figure), and between them taken as even.
  const DA = (2 * Math.PI) / 120, DY = 0.012, Y0 = SEAM - 0.048, known = new Map<number, number>();
  const far = (i: number, j: number): number => {
    const key = (((i % 120) + 120) % 120) * 1000 + j;
    let r = known.get(key);
    if (r === undefined) {
      const a = i * DA, sx = Math.sin(a), cz = Math.cos(a), y = Y0 + j * DY;
      let lo = 0.02, hi = 0.30;
      for (let k = 0; k < 15; k++) { const m = (lo + hi) / 2; if (sdfTop(m * sx, y, AXIS_Z + m * cz) < 0) lo = m; else hi = m; }
      known.set(key, r = (lo + hi) / 2);
    }
    return r;
  };
  /** the curve through four values at even distances, between the second and the third (Catmull and Rom's) */
  const through = (a: number, b: number, c: number, d: number, t: number) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  /** where the outside of the dress is at an angle round the figure and a height (smoothly from crossing to crossing: satin shows every corner) */
  const on = (a: number, y: number): V3 => {
    const u = a / DA, v = (y - Y0) / DY, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j;
    const row = (k: number) => through(far(i - 1, k), far(i, k), far(i + 1, k), far(i + 2, k), f);
    const r = through(row(j - 1), row(j), row(j + 1), row(j + 2), g);
    return [r * Math.sin(a), y, AXIS_Z + r * Math.cos(a)];
  };
  /** the same, and so far out from it the way it faces there */
  const off = (a: number, y: number, out: number): V3 => {
    const p = on(a, y), e = on(a + 0.03, y), w = on(a - 0.03, y), up = on(a, y + 0.006), dn = on(a, y - 0.006);
    const t = [e[0] - w[0], e[1] - w[1], e[2] - w[2]], s = [up[0] - dn[0], up[1] - dn[1], up[2] - dn[2]];
    const n = [t[1] * s[2] - t[2] * s[1], t[2] * s[0] - t[0] * s[2], t[0] * s[1] - t[1] * s[0]], l = Math.hypot(n[0], n[1], n[2]) || 1;
    return [p[0] + (n[0] / l) * out, p[1] + (n[1] / l) * out, p[2] + (n[2] / l) * out];
  };
  const B = new Ribbons(), S = SASH;
  /** the way out of the figure at the bow, roughly: what the sheets are turned by */
  const front: V3 = [Math.sin(S.at), 0, Math.cos(S.at)];

  // ---- the band: once round, in a few soft folds along it
  {
    const M = 120, ROWS = 9, rows: V3[][] = [];
    for (let j = 0; j < ROWS; j++) {
      const v = (2 * j) / (ROWS - 1) - 1, row: V3[] = [];
      for (let i = 0; i < M; i++) {
        const a = (i * 2 * Math.PI) / M;
        // (thin at its edges, which lie on the dress, and drawn together a little toward the bow)
        const fold = 0.0005 * Math.cos(Math.PI * (1.6 * v + 0.5 * Math.sin(3 * a + 1) + 0.4));
        const tight = 1 - 0.25 * Math.exp(-(((a - S.at) / 0.25) ** 2));
        row.push(off(a, S.y + v * S.half * tight, 0.0004 + 0.0017 * (1 - v * v * v * v) + fold));
      }
      rows.push(row);
    }
    B.sheet(rows, [0, 0, 1], [ROWS >> 1, 0], true, (j, i) => [(i / M) * 0.70, j / (ROWS - 1)]);
  }

  // ---- the bow: laid out on the dress about its place, by how far to the side, how far up and how far out
  /** how far round the figure a radian is at a height, metres: the hips are wider than the waist */
  const round = (y: number) => { const here = on(S.at, y), beside = on(S.at + 0.05, y); return Math.hypot(beside[0] - here[0], beside[2] - here[2]) / 0.05; };
  const at = (u: number, v: number, n: number): V3 => off(S.at + u / round(S.y + v), S.y + v, n);
  for (const side of [1, -1]) {
    // a loop: out from the knot along the band, standing off it, and back to the knot flat against the band
    const K = 44, ACROSS = 13, L = S.loop, rows: V3[][] = [];
    for (let k = 0; k <= K; k++) {
      const t = k / K, turn = 2 * Math.PI * t, reach = 0.5 * (1 - Math.cos(turn)), row: V3[] = [];
      // (drawn together at the knot, widest two thirds of the way out; the side that stands off is a little longer than the one that lies flat)
      const wide = L.half * (0.36 + 0.64 * Math.sin(0.5 * Math.PI * Math.min(1, reach / 0.7))) * (1 - 0.14 * st(0.8, 1, reach));
      const u = side * (0.006 + (L.long - 0.006) * reach * (t < 0.5 ? 1 : 0.97)), stand = t < 0.5 ? 0.0045 + L.out * Math.pow(Math.sin(turn), 0.85) : 0.0030 + 0.0015 * Math.sin(turn - Math.PI);
      for (let i = 0; i < ACROSS; i++) {
        const s = (2 * i) / (ACROSS - 1) - 1;
        // (the ribbon lies all but flat across where it stands off, its lower edge a little further out; and it is
        // gathered into the knot: in three folds that run out a third of the way along the loop)
        const cup = t < 0.5 ? (0.0030 * (1 - s * s) - 0.0030 * s) * Math.sin(turn) + 0.0021 * Math.cos(3 * Math.PI * s) * Math.exp(-reach / 0.30) * Math.min(1, reach / 0.06) : 0;
        row.push(at(u, s * wide + L.rise * Math.abs(u) * (side > 0 ? 1 : 0.8), stand + cup));
      }
      rows.push(row);
    }
    B.sheet(rows, front, [Math.round(K / 4), ACROSS >> 1], false, (j, i) => [(j / K) * 0.15, i / (ACROSS - 1)]);
  }
  {
    // the knot: the ribbon wound once about the middle
    const LAT = 14, LON = 20, rows: V3[][] = [];
    for (let j = 0; j <= LAT; j++) {
      const b = (Math.PI * j) / LAT, row: V3[] = [];
      for (let i = 0; i < LON; i++) {
        const a = (2 * Math.PI * i) / LON, sq = (x: number) => Math.sign(x) * Math.pow(Math.abs(x), 0.75);
        row.push(at(0.0125 * sq(Math.cos(b)), 0.0200 * sq(Math.sin(b) * Math.cos(a)), 0.0105 + 0.0070 * sq(Math.sin(b) * Math.sin(a))));
      }
      rows.push(row);
    }
    B.sheet(rows, front, [LAT >> 1, LON >> 2], true, (j, i) => [0.02 * (j / LAT), i / LON]);
  }
  // ---- the ends, from under the knot down to the seam of the skirt
  for (let k = 0; k < 2; k++) {
    const ROWS = 24, ACROSS = 9, rows: V3[][] = [];
    for (let j = 0; j < ROWS; j++) {
      const d = 0.004 + (SASH_SEAM - 0.004) * (j / (ROWS - 1)), y = S.y - d, row: V3[] = [];
      for (let i = 0; i < ACROSS; i++) {
        const s = (2 * i) / (ACROSS - 1) - 1, e = sashEnd(k, d, s);
        // (over the band at the hips, which stands off the body further than the dress does)
        row.push(at(e.u, -d, e.off + 0.0010 + 0.0050 * st(SEAM + 0.050, SEAM + 0.012, y)));
      }
      rows.push(row);
    }
    B.sheet(rows, front, [ROWS >> 1, ACROSS >> 1], false, (j, i) => [(0.004 + (SASH_SEAM - 0.004) * (j / (ROWS - 1))) , i / (ACROSS - 1)]);
  }
  return B.net();
}
