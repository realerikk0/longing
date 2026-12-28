// A shoe: a court shoe with a pointed toe and a thin high heel.
//
// It is made on the foot it is worn on, as a shoe is made on a last. The foot as it lies at rest,
// flat and with straight toes, is gone through from the heel to the toes in slices across it; round
// each slice goes the leather, a little way off the skin, down to a flat sole. Before the toes it
// runs on into a point. Above, it is cut away along the line a court shoe has: high behind the heel,
// low along the sides, and closed again over the toes. Then the shoe is bent as the foot is in it:
// in a high heel the foot stands on the balls of the toes, the toes level and all the rest of it
// raised about the line of their knuckles (SHOE.pitch). What was made before that line is turned
// with the toes, exactly as the skin of the toes is (BodyMesh.bendToes): so it fits the foot that
// stands in it. Under the heel stands the heel of the shoe, plumb for a foot that stands so.
//
// All of it is in the frame of the foot's bone at rest, and goes with that bone as one piece.

import type { BodyMesh } from './bodyMesh';
import { B, DIM, KNUCKLES, aheadOfKnuckles } from './sdf';
import { Skeleton } from './skeleton';

type V3 = [number, number, number];
const st = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export const SHOE = {
  /** how far the foot is turned up about the line of the toes' knuckles, radians: the heel stands some 90 mm high */
  pitch: 0.60,
  /** how thick the sole is, and how far off the skin the leather lies, metres */
  sole: 0.004, upper: 0.0022,
  /** how far the point reaches past the longest toe, and from how far behind the tips of the toes the shoe narrows toward it */
  point: 0.046,
  /** how high the shoe is cut behind the heel, along the sides and beside the balls of the toes, over the floor of a foot that lies flat; from how far before the knuckles of the toes to how far before them it closes over the toes, and half the breadth of what is open where that begins */
  back: 0.050, side: 0.026, ball: 0.021, closes: [-0.006, 0.024], open: 0.036,
  /** the heel: half its breadth and half its length where it is set on, and at its tip */
  heel: { top: [0.0165, 0.0200], tip: 0.004 },
};

/** the way a point goes when what lies before the knuckles of the +X foot is turned up about their line by `th`, as far as its `share` of that */
function bend(p: V3, th: number, share: number): V3 {
  const K = KNUCKLES, d = K.dir, a = -th * share, c = Math.cos(a), s = Math.sin(a);
  const x = p[0] - K.at[0], y = p[1] - K.at[1], z = p[2] - K.at[2], along = (d[0] * x + d[1] * y + d[2] * z) * (1 - c);
  return [K.at[0] + x * c + (d[1] * z - d[2] * y) * s + d[0] * along, K.at[1] + y * c + (d[2] * x - d[0] * z) * s + d[1] * along, K.at[2] + z * c + (d[0] * y - d[1] * x) * s + d[2] * along];
}
/** the share of the toes' bend a place of the foot at rest has (as the skin has it: BodyMesh.buildToes) */
const share = (x: number, z: number) => st(-0.012, 0.012, aheadOfKnuckles(x, z));
/** and the share a place of the leather has, that high over the sole: the higher, the longer the bow it bends in, where the skin under it folds */
const shareOver = (x: number, z: number, over: number) => { const w = 0.012 + 0.9 * Math.max(0, over - 0.012); return st(-w, w, aheadOfKnuckles(x, z)); };

/** the outline that goes round a handful of points in a plane without a dent: its corners, anticlockwise */
function hull(pts: number[][]): number[][] {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), turn = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const low: number[][] = [], up: number[][] = [];
  for (const q of p) { while (low.length > 1 && turn(low[low.length - 2], low[low.length - 1], q) <= 0) low.pop(); low.push(q); }
  for (const q of p.reverse()) { while (up.length > 1 && turn(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return low.slice(0, -1).concat(up.slice(0, -1));
}
/** how far from c the outline `poly` lies the way (ux, uy): its far side, and nothing where that way misses it */
function reach(poly: number[][], c: number[], ux: number, uy: number): number {
  let far = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], ex = b[0] - a[0], ey = b[1] - a[1], det = ux * ey - uy * ex;
    if (Math.abs(det) < 1e-12) continue;
    const t = ((a[0] - c[0]) * ey - (a[1] - c[1]) * ex) / det, w = ((a[0] - c[0]) * uy - (a[1] - c[1]) * ux) / det;
    if (w >= -1e-9 && w <= 1 + 1e-9 && t > far) far = t;
  }
  return far;
}

/** a shoe's mesh for the +X foot, and what of it can come to the floor (points, from the foot's joint at rest) */
export interface ShoeNet { pos: Float32Array; nrm: Float32Array; indices: Uint32Array; low: Float32Array }

export function makeShoe(body: BodyMesh): ShoeNet {
  // ---- the foot as it stands in the shoe: turned up on its toes under a shin that stands plumb. The skin
  // about the ankle goes partly with the shin, so it is the skin of that foot that the shoe is made on:
  // taken in the frame of the foot's bone, and its toes laid straight again.
  const S = SHOE, R = body.rest, foot: V3[] = [];
  {
    const keep = [body.pos.slice(), body.prevPos.slice(), body.nrm.slice(), body.gPos.slice(), body.gPrev.slice(), body.gNrm.slice()];
    const sk = new Skeleton();
    sk.footQ[0] = shodTurn(0);
    sk.toes[0] = S.pitch;
    sk.update();
    body.skin(sk);
    const o = B.FOOT_L * 3, M = sk.R, m = B.FOOT_L * 9, P = body.pos;
    for (let v = 0; v < body.n; v++) {
      const y = R[v * 3 + 1];
      if (body.sideOf[v] !== 0 || y > 0.10 || (y > 0.05 && body.boneOf(v) !== B.FOOT_L && body.boneOf(v) !== B.SHIN_L)) continue;
      // (what lies at the toes goes with the foot's bone alone, but for their bend: laid straight, it is where it is at rest)
      if (share(R[v * 3], R[v * 3 + 2]) > 0) { foot.push([R[v * 3], y, R[v * 3 + 2]]); continue; }
      const dx = P[v * 3] - sk.o[o], dy = P[v * 3 + 1] - sk.o[o + 1], dz = P[v * 3 + 2] - sk.o[o + 2];
      foot.push([sk.restO[o] + M[m] * dx + M[m + 3] * dy + M[m + 6] * dz, sk.restO[o + 1] + M[m + 1] * dx + M[m + 4] * dy + M[m + 7] * dz, sk.restO[o + 2] + M[m + 2] * dx + M[m + 5] * dy + M[m + 8] * dz]);
    }
    body.pos.set(keep[0]); body.prevPos.set(keep[1]); body.nrm.set(keep[2]); body.gPos.set(keep[3]); body.gPrev.set(keep[4]); body.gNrm.set(keep[5]);
  }
  let z0 = Infinity, z1 = -Infinity, floor = Infinity;
  for (const p of foot) floor = Math.min(floor, p[1]);
  /** what of the foot the shoe can hold is below this */
  const brim = floor + S.back + 0.004;
  for (const p of foot) if (p[1] < brim) { z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); }
  const tip = z1 + S.point, bottom = floor - S.sole;
  /**
   * Where the shoe is cut away: above a line that is high behind the heel, low along the sides and lowest
   * beside the balls of the toes; and before those only between its two sides, which come together over
   * the toes in a bow. (Above nothing: the leather is there. `mid`: the middle of the foot at that slice.)
   */
  const cutAt = (x: number, y: number, z: number, mid: number) => {
    const along = (z - z0) / (KNUCKLES.at[2] - z0), t = (aheadOfKnuckles(x, z) - S.closes[0]) / (S.closes[1] - S.closes[0]);
    const line = floor + S.back + (S.side - S.back) * st(0.02, 0.42, along) + (S.ball - S.side) * st(0.5, 1.0, along);
    return Math.max(line - y, t <= 0 ? -1 : Math.abs(x - mid) - S.open * Math.pow(Math.max(0, 1 - t), 0.75));
  };
  /** the slice of the foot at z: the outline of what of it the shoe can hold, in x and y */
  const slice = (z: number): number[][] => {
    for (let half = 0.0055; ; half += 0.003) {
      const pts = foot.filter((p) => Math.abs(p[2] - z) < half && p[1] < brim).map((p) => [p[0], p[1]]);
      if (pts.length >= 8 || half > 0.03) return hull(pts);
    }
  };
  const middle = (poly: number[][]) => { let lo = Infinity, hi = -Infinity; for (const p of poly) { lo = Math.min(lo, p[0]); hi = Math.max(hi, p[0]); } return [(lo + hi) / 2, floor + 0.014]; };
  /** how far back the heel reaches at each height: from the sole up, a step of 2 mm apart */
  const backAt = (() => {
    const N = Math.ceil((brim - bottom) / 0.002) + 1, at = new Float64Array(N).fill(Infinity);
    for (const p of foot) {
      if (p[1] >= brim + 0.004 || p[2] > z0 + 0.03) continue;
      for (let i = Math.max(0, Math.floor((p[1] - 0.004 - bottom) / 0.002)); i < N && bottom + i * 0.002 < p[1] + 0.004; i++) at[i] = Math.min(at[i], p[2]);
    }
    for (let i = N - 2; i >= 0; i--) if (!(at[i] < Infinity)) at[i] = at[i + 1];
    for (let pass = 0; pass < 2; pass++) { const w = at.slice(); for (let i = 1; i + 1 < N; i++) at[i] = 0.25 * w[i - 1] + 0.5 * w[i] + 0.25 * w[i + 1]; }
    return (y: number) => { const f = Math.min(N - 1.001, Math.max(0, (y - bottom) / 0.002)), i = Math.floor(f); return at[i] + (at[i + 1] - at[i]) * (f - i) - S.upper; };
  })();

  // ---- the leather: slice by slice from behind the heel to the point; in each, from the inner side of its upper edge down round the sole and up to the outer side of it
  const NS = 64, NJ = 41, FINE = 96, pts: V3[][] = [];
  /**
   * The slices the ends are made of. Behind, the one a little way into the heel: it is drawn in toward
   * the back of the heel, at each height as far back as the heel reaches there. Before, the one at the
   * balls of the toes: the shoe narrows from it to the point as a last does, evenly, and holds the toes
   * wherever they would stand out of that.
   */
  const zh = z0 + 0.006, zm = KNUCKLES.at[2] - 0.004, heelCut = slice(zh), heelC = middle(heelCut), ballCut = slice(zm), ballC = middle(ballCut), toeC = middle(slice(z1 - 0.005));
  /** the point lies before the second toe */
  const pointX = toeC[0];
  const zs: number[] = [], cs: number[][] = [], far: Float64Array[] = [], owns: number[][][] = [], lasts: (Float64Array | undefined)[] = [];
  for (let k = 0; k < NS; k++) {
    // (closer together at both ends, where the shoe is round)
    const u = k / (NS - 1), ends = Math.cos(Math.PI * 0.03), z = z0 - S.upper + (tip - z0 + S.upper) * (ends - Math.cos(Math.PI * (0.03 + 0.94 * u))) / (2 * ends);
    const own = z > zh && z < z1 ? slice(z) : [], v = Math.max(0, (z - zm) / (tip - zm));
    zs.push(z); owns.push(own);
    cs.push(z <= zh ? heelC.slice() : [own.length > 2 ? middle(own)[0] : pointX, ballC[1] - 0.004 * v]);
  }
  // (the middles the slices are told about go evenly from one to the next)
  for (let pass = 0; pass < 4; pass++) {
    const w = cs.map((c) => c[0]);
    for (let k = 1; k + 1 < NS; k++) if (zs[k] > zh) cs[k][0] = 0.25 * w[k - 1] + 0.5 * w[k] + 0.25 * w[k + 1];
  }
  for (let k = 0; k < NS; k++) {
    const z = zs[k], own = owns[k], c = cs[k], r = new Float64Array(FINE);
    const v = Math.max(0, (z - zm) / (tip - zm)), wide = Math.pow(Math.max(0, 1 - Math.pow(v, 1.7)), 0.78), tall = (1 - 0.72 * Math.pow(v, 1.2)) * Math.min(1, wide / 0.3);
    const inside = own.length > 2 && reach(own, c, 1, 0) > 0 && reach(own, c, -1, 0) > 0 && reach(own, c, 0, 1) > 0 && reach(own, c, 0, -1) > 0;
    for (let i = 0; i < FINE; i++) {
      const a = (2 * Math.PI * i) / FINE, ux = Math.cos(a), uy = Math.sin(a);
      if (z <= zh) r[i] = reach(heelCut, heelC, ux, uy) + S.upper;
      else if (v <= 0) r[i] = reach(own, c, ux, uy) + S.upper;
      else {
        // the last; and by how much the toes stand out of it here
        const last = (reach(ballCut, ballC, ux, uy) + S.upper) * Math.hypot(ux * wide, uy * tall);
        r[i] = inside ? Math.max(1, (reach(own, c, ux, uy) + S.upper) / Math.max(1e-6, last)) : 1;
        (lasts[k] ??= new Float64Array(FINE))[i] = last;
      }
    }
    far.push(r);
  }
  // Before the balls of the toes the leather is the last, let out where the toes need it: by as much as the
  // toe that stands out furthest does, and evenly round it and along it, so that no toe shows in the shoe.
  {
    const fore: number[] = [];
    for (let k = 0; k < NS; k++) if (lasts[k]) fore.push(k);
    const spread = (get: (k: number, i: number) => number, set: (k: number, i: number, x: number) => void, reachK: number, reachI: number) => {
      const out = fore.map((k, n) => Array.from({ length: FINE }, (_, i) => {
        let hi = 0;
        for (let dn = -reachK; dn <= reachK; dn++) { const m = n + dn; if (m < 0 || m >= fore.length) continue; for (let di = -reachI; di <= reachI; di++) hi = Math.max(hi, get(fore[m], (i + di + FINE) % FINE)); }
        return hi;
      }));
      const even = out.map((row, n) => row.map((_, i) => {
        let sum = 0, wt = 0;
        for (let dn = -reachK; dn <= reachK; dn++) { const m = n + dn; if (m < 0 || m >= fore.length) continue; for (let di = -reachI; di <= reachI; di++) { const w = (reachK + 1 - Math.abs(dn)) * (reachI + 1 - Math.abs(di)); sum += w * out[m][(i + di + FINE) % FINE]; wt += w; } }
        return sum / wt;
      }));
      fore.forEach((k, n) => { for (let i = 0; i < FINE; i++) set(k, i, even[n][i]); });
    };
    spread((k, i) => far[k][i], (k, i, x) => { far[k][i] = x; }, 2, 7);
    for (const k of fore) { const last = lasts[k]!; for (let i = 0; i < FINE; i++) far[k][i] *= last[i]; }
  }
  // (from slice to slice the leather runs evenly: no lump of the foot shows in it, and it is nowhere drawn in under the skin)
  for (let pass = 0; pass < 3; pass++) {
    const was = far.map((r) => r.slice());
    for (let k = 1; k + 1 < NS; k++) {
      if (zs[k] <= zh) continue;
      for (let i = 0; i < FINE; i++) far[k][i] = Math.max(was[k][i] - 0.0007, 0.25 * was[k - 1][i] + 0.5 * was[k][i] + 0.25 * was[k + 1][i]);
    }
  }
  for (let k = 0; k < NS; k++) {
    const z = zs[k], c = cs[k], at: number[][] = [];
    for (let i = 0; i < FINE; i++) {
      const a = (2 * Math.PI * i) / FINE, ux = Math.cos(a), uy = Math.sin(a);
      const p = [c[0] + ux * far[k][i], Math.max(bottom, c[1] + uy * far[k][i]), z];
      // (the sole is flat, and what comes down to within a little of it is sole)
      if (p[1] < bottom + 0.0045 && uy < -0.3) p[1] = bottom;
      // (behind, the slice is drawn in round the back of the heel: at each height to where the heel ends there, and no slice goes further back than that)
      if (z <= zh) {
        const end = Math.min(zh - 0.001, backAt(p[1])), t = Math.min(1, (zh - z) / (zh - end));
        p[0] = c[0] + (p[0] - c[0]) * Math.sqrt(Math.max(0, 1 - t * t));
        p[2] = Math.max(z, end);
      }
      at.push(p);
    }
    // where it is cut, on either side
    const down = Math.round(FINE * 0.75);
    const upTo = (dir: number) => {
      let n = 1;
      for (; n < FINE / 2; n++) { const p = at[(down + dir * n + FINE) % FINE]; if (cutAt(p[0], p[1], z, c[0]) <= 0) break; }
      if (n >= FINE / 2) return FINE / 2;
      // (to the line itself, between the two angles it lies between)
      const a = at[(down + dir * (n - 1) + FINE) % FINE], b = at[(down + dir * n + FINE) % FINE], ha = cutAt(a[0], a[1], z, c[0]), hb = cutAt(b[0], b[1], z, c[0]);
      return n - 1 + Math.min(1, Math.max(0, ha / Math.max(1e-9, ha - hb)));
    };
    const out = upTo(1), inn = upTo(-1);
    const row: V3[] = [];
    for (let j = 0; j < NJ; j++) {
      const f = j / (NJ - 1), g = down - inn + (inn + out) * f, i = Math.floor(g), w = g - i, a = at[((i % FINE) + FINE) % FINE], b = at[(((i + 1) % FINE) + FINE) % FINE];
      row.push([a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w]);
    }
    pts.push(row);
  }
  const P: number[] = [], I: number[] = [], low: number[] = [], ar = DIM.ANKLE;
  const bent = pts.map((row) => row.map((p) => bend(p, S.pitch, shareOver(p[0], p[2], p[1] - bottom))));
  for (let k = 0; k < NS; k++) for (let j = 0; j < NJ; j++) {
    P.push(...bent[k][j]);
    if (pts[k][j][1] <= bottom + 1e-6 && share(pts[k][j][0], pts[k][j][2]) > 0.999 && j % 3 === 0) low.push(bent[k][j][0] - ar[0], bent[k][j][1] - ar[1], bent[k][j][2] - ar[2]);
  }
  for (let k = 0; k + 1 < NS; k++) for (let j = 0; j + 1 < NJ; j++) {
    const a = k * NJ + j, b = a + 1, c = a + NJ, d = c + 1;
    I.push(a, b, c, b, d, c);
  }

  // ---- the heel: from where it is set on under the heel of the foot down to the floor the toes lie on
  {
    const up = bend([KNUCKLES.at[0], KNUCKLES.at[1] + 1, KNUCKLES.at[2]], S.pitch, 1), K = KNUCKLES.at, n: V3 = [up[0] - K[0], up[1] - K[1], up[2] - K[2]];
    const seatC = middle(slice(z0 + 0.024)), seat: V3 = [seatC[0], bottom + 0.002, backAt(bottom + 0.008) + S.heel.top[1] + 0.001];
    const high = (seat[0] - K[0]) * n[0] + (seat[1] - K[1]) * n[1] + (seat[2] - K[2]) * n[2] + (K[1] - bottom);
    // across the foot, square to the way down; and the way back along the floor
    const e1: V3 = [1, 0, 0], dot = e1[0] * n[0] + e1[1] * n[1] + e1[2] * n[2];
    const ex: V3 = [e1[0] - dot * n[0], e1[1] - dot * n[1], e1[2] - dot * n[2]], lx = Math.hypot(ex[0], ex[1], ex[2]);
    for (let k = 0; k < 3; k++) ex[k] /= lx;
    const fwd: V3 = [ex[1] * n[2] - ex[2] * n[1], ex[2] * n[0] - ex[0] * n[2], ex[0] * n[1] - ex[1] * n[0]];
    const RINGS = 14, ROUND = 14, base = P.length / 3, H = S.heel;
    for (let i = 0; i <= RINGS; i++) {
      const t = i / RINGS, thin = Math.pow(1 - t, 3.0), a = H.tip + (H.top[0] - H.tip) * thin, b = H.tip + (H.top[1] - H.tip) * thin;
      // (its back runs all but straight down from the back of the shoe: so as it thins, its middle goes back)
      const back = (H.top[1] - b) * 0.80 - 0.010 * t;
      // (where it is set on it lies in the sole, which is aslant; a little way down it is square to the way down)
      const lie = 1 - st(0, 0.3, t), fx = fwd[0] * (1 - lie), fy = fwd[1] * (1 - lie), fz = fwd[2] * (1 - lie) + lie;
      for (let j = 0; j < ROUND; j++) {
        const q = (2 * Math.PI * j) / ROUND, cs = Math.cos(q) * a, sn = Math.sin(q) * b;
        const p: V3 = [seat[0] - n[0] * high * t + ex[0] * cs + fx * sn - fwd[0] * back, seat[1] - n[1] * high * t + ex[1] * cs + fy * sn - fwd[1] * back, seat[2] - n[2] * high * t + ex[2] * cs + fz * sn - fwd[2] * back];
        P.push(...p);
        if (i === RINGS && j % 3 === 0) low.push(p[0] - ar[0], p[1] - ar[1], p[2] - ar[2]);
      }
    }
    for (let i = 0; i < RINGS; i++) for (let j = 0; j < ROUND; j++) {
      const a = base + i * ROUND + j, b = base + i * ROUND + ((j + 1) % ROUND), c = a + ROUND, d = b + ROUND;
      I.push(a, c, b, b, c, d);
    }
    // (its tip is closed)
    const end = P.length / 3, lastRing = base + RINGS * ROUND, m: V3 = [0, 0, 0];
    for (let j = 0; j < ROUND; j++) for (let k = 0; k < 3; k++) m[k] += P[(lastRing + j) * 3 + k] / ROUND;
    P.push(...m);
    for (let j = 0; j < ROUND; j++) I.push(lastRing + j, end, lastRing + ((j + 1) % ROUND));
  }

  // ---- which way it faces: by its faces, and out of the shoe
  const pos = Float32Array.from(P), nrm = new Float32Array(pos.length), indices = Uint32Array.from(I);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const o of [a, b, c]) { nrm[o] += nx; nrm[o + 1] += ny; nrm[o + 2] += nz; }
  }
  // (where slices run together into one point, as at the tip, the faces have no area and face no way: such a
  // corner faces as the corners beside it do)
  for (let pass = 0; pass < 8; pass++) {
    const lent = new Float32Array(nrm.length);
    for (let t = 0; t < indices.length; t += 3) for (let i = 0; i < 3; i++) {
      const o = indices[t + i] * 3;
      if (nrm[o] !== 0 || nrm[o + 1] !== 0 || nrm[o + 2] !== 0) continue;
      for (let j = 1; j < 3; j++) {
        const q = indices[t + ((i + j) % 3)] * 3, l = Math.hypot(nrm[q], nrm[q + 1], nrm[q + 2]);
        if (l > 0) { lent[o] += nrm[q] / l; lent[o + 1] += nrm[q + 1] / l; lent[o + 2] += nrm[q + 2] / l; }
      }
    }
    for (let o = 0; o < nrm.length; o++) if (lent[o] !== 0) nrm[o] = lent[o];
  }
  for (let o = 0; o < nrm.length; o += 3) { const l = Math.hypot(nrm[o], nrm[o + 1], nrm[o + 2]) || 1; nrm[o] /= l; nrm[o + 1] /= l; nrm[o + 2] /= l; }
  // what of it can come to the floor, however the foot is turned: besides the sole and the tip of the heel, whatever of it is the lowest some way
  const seen = new Uint8Array(pos.length / 3);
  for (let k = 0; k < 700; k++) {
    const y = 1 - (2 * (k + 0.5)) / 700, r = Math.sqrt(1 - y * y), a = k * 2.399963229728653, dx = r * Math.cos(a), dz = r * Math.sin(a);
    let best = 0, lo = Infinity;
    for (let i = 0; i < seen.length; i++) { const h = dx * pos[i * 3] + y * pos[i * 3 + 1] + dz * pos[i * 3 + 2]; if (h < lo) { lo = h; best = i; } }
    if (!seen[best]) { seen[best] = 1; low.push(pos[best * 3] - ar[0], pos[best * 3 + 1] - ar[1], pos[best * 3 + 2] - ar[2]); }
  }
  return { pos, nrm, indices, low: Float32Array.from(low) };
}

/** how a foot in the shoe is turned when it stands (side 0: the +X one): about the line of its toes' knuckles, the heel up */
export function shodTurn(side: number): [number, number, number, number] {
  const m = side === 0 ? 1 : -1, d = KNUCKLES.dir, s = Math.sin(SHOE.pitch / 2) * m;
  return [m * d[0] * s, d[1] * s, d[2] * s, Math.cos(SHOE.pitch / 2)];
}
