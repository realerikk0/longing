// The head at rest: where it is on the figure, where the parts of the face are, and how far a
// place is from it. What it looks like is a mesh (headModel.ts); this is what the rest of the
// figure asks of it.
//
// Written in the frame of the head: metres on a head 228 mm high, x to the figure's left, y up
// from the height of the figure's chin (this face is a little longer: its chin ends 1.8 mm under
// that), z forward from the opening of the ear. HEAD carries it to where the figure's head is and
// to its size. Only the +X half is written; ask with |x|.

import { BACK_TOP, UP, backAt } from './figure';
import { BALL, NECK_JOIN, headDist, headHalf, upNeck } from './headModel';
import { type V3, sdEllipsoid, smin } from './shapeKit';

/** the size of this head over the one the numbers are written for */
const S = (UP.vertex - UP.chin) / 0.228;
/**
 * Where the opening of the ear is, front to back, on the figure: 79 mm before the skin over the
 * seventh neck vertebra and 97 mm above it, so the line from the one to the other stands at
 * 51 degrees (standing at ease it is 50 to 55 in young adults). That is the database's figure: one who
 * carries her head further back has it so much further back, and the neck under it less and less (figure.ts, poiseAt).
 */
const Z_EASE = 0.0095, Z0 = Z_EASE - BACK_TOP;
/**
 * Under the jaw the head's mesh ends in the front of the throat, and that is of the neck: on a figure whose head is carried
 * back, or whose back is arched, a height of it goes only as far back as the neck does there (figure.ts, backAt), the lower
 * the less far. How far before the place it would have on a head that went as a whole a height stands on the figure:
 * nothing from 10 mm under the chin up, where the head is one piece.
 */
const before = (y: number): number => BACK_TOP - backAt(y);
export const HEAD = {
  s: S, y0: UP.chin, z0: Z0,
  /** where the opening of the ear is on a figure that stands at ease: what is written for the neck is written for that */
  ease: Z_EASE,
  before,
  /** a point of the head's frame, on the figure (+X side) */
  at: (p: number[]): V3 => { const y = UP.chin + p[1] * S; return [p[0] * S, y, Z0 + p[2] * S + before(y)]; },
  /** how far forward of the opening of the ear a place on the figure is in the head's frame, at its height y */
  deep: (y: number, z: number): number => (z - before(y) - Z0) / S,
};
/** a ball the whole head lies within, on the figure: centre, radius */
export const HEAD_BALL = [0, UP.chin + 0.112 * S, Z0, 0.143 * S];

const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

/** distance to the head without the ears, in the head's frame (x >= 0): what the hair lies on */
export const sdSkull = headDist;

// ---- where the head goes over into the neck ------------------------------------------
/** how much of a place on the figure the head has the say of, not the neck (0..1) */
export function headSay(y: number, z: number): number {
  const t = Math.min(1, Math.max(0, (upNeck((y - UP.chin) / S, HEAD.deep(y, z)) - NECK_JOIN[0]) / (NECK_JOIN[1] - NECK_JOIN[0])));
  return t * t * (3 - 2 * t);
}

// ---- the face: where its parts are -------------------------------------------------
// (as the mesh has them; scripts/head/fit.py and face.py say what they were measured on)
export const FACE = {
  /**
   * the eyeball: its middle, its radius; the iris on it: radius. (An iris is 11.7 mm across. Hers is seen 12.4 mm wide, a trace over the largest in life; it was 13.6, as with
   * the lenses that are worn to make it look larger, and she looked a doll by it: its lower rim lies just behind the rim of the lower lid, its upper under the upper lid.)
   */
  eye: BALL.at as V3, eyeRad: BALL.r, iris: 0.0062,
  /** the line the lips meet on: its height at the middle and at the corners; half the breadth of the mouth */
  mouthY: 0.0341, mouthCorner: 0.0350, mouthHalf: 0.0212,
  /** the middle of a nostril; under the nose, where it goes over into the lip; its tip */
  nostril: [0.0077, 0.0560, 0.0924] as V3, subnasale: [0, 0.0508, 0.0932] as V3, tip: [0, 0.0618, 0.1051] as V3,
  /**
   * the eyebrow, from its inner end to its tail: x, height, half its breadth. It lies low over the eye, 17 mm over its middle, and
   * nearly straight: it begins faintly and broad, 10 mm from the middle of the face, rises by 5 mm to its top over the outer corner of
   * the eye, and runs out thinner from there, sinking only over its last centimetre. It is full: 6 to 7 mm from edge to edge over the
   * inner half of the eye (what is seen of that as dark is a fifth less).
   */
  brow: [[0.0105, 0.1144, 0.0026], [0.0140, 0.1153, 0.0033], [0.0180, 0.1164, 0.0037], [0.0250, 0.1180, 0.0038], [0.0320, 0.11905, 0.0033], [0.0390, 0.11945, 0.0031], [0.0450, 0.1194, 0.0027], [0.0500, 0.1187, 0.0021], [0.0540, 0.1175, 0.0012]] as number[][],
  /** the middle of the ear */
  ear: [0.0740, 0.0870, -0.0095] as V3,
};

/** where the eyebrow begins and where it ends */
export const BROW_ENDS = [FACE.brow[0][0], FACE.brow[FACE.brow.length - 1][0]];
/** the eyebrow at x (past its ends: as at them): its height and half its breadth (the head's frame) */
export function browAt(x: number): { y: number; half: number } {
  const B = FACE.brow, a = Math.min(BROW_ENDS[1], Math.max(BROW_ENDS[0], Math.abs(x)));
  let i = 0;
  while (i < B.length - 2 && B[i + 1][0] < a) i++;
  // (a smooth curve through the places)
  const p = B[Math.max(0, i - 1)], q = B[i], r = B[i + 1], s = B[Math.min(B.length - 1, i + 2)], h = r[0] - q[0], t = (a - q[0]) / h, t2 = t * t, t3 = t2 * t;
  const run = (c: number) => {
    const m1 = i > 0 ? (r[c] - p[c]) / (r[0] - p[0]) : (r[c] - q[c]) / h, m2 = i + 2 < B.length ? (s[c] - q[c]) / (s[0] - q[0]) : (r[c] - q[c]) / h;
    return (2 * t3 - 3 * t2 + 1) * q[c] + (t3 - 2 * t2 + t) * h * m1 + (-2 * t3 + 3 * t2) * r[c] + (t3 - t2) * h * m2;
  };
  return { y: run(1), half: run(2) };
}

/** a line of points of the mesh as a curve over x: height and depth at x (the head's frame) */
function over(row: number[]): (x: number) => { y: number; z: number } {
  const { pos } = headHalf(), n = row.length;
  return (x) => {
    let i = 0;
    while (i < n - 2 && pos[row[i + 1] * 3] < x) i++;
    const a = row[i] * 3, b = row[i + 1] * 3, t = Math.min(1, Math.max(0, (x - pos[a]) / (pos[b] - pos[a] || 1)));
    return { y: pos[a + 1] + (pos[b + 1] - pos[a + 1]) * t, z: pos[a + 2] + (pos[b + 2] - pos[a + 2]) * t };
  };
}
let meet: ((x: number) => number) | null = null;
/** how high the line the lips meet on lies at x, either side (the head's frame; past the corner of the mouth: as in it) */
export function lipsMeet(x: number): number {
  if (!meet) {
    const { line } = headHalf(), up = over(line.meetUp), down = over(line.meetDown);
    meet = (a) => (up(a).y + down(a).y) / 2;
  }
  return meet(Math.abs(x));
}
let lids: { up: ReturnType<typeof over>; down: ReturnType<typeof over>; from: number; to: number; end: number } | null = null;
/**
 * The edges of the two lids of the +X eye where the lashes stand, over x, and from where to where the eye is open
 * between them. Toward the outer corner they come together before the two lines of the mesh end (`end`): from the
 * corner on the lids lie on each other (scripts/head/face.py).
 */
export function lidEdges() {
  if (!lids) {
    const { line, pos } = headHalf(), u = line.lidUp, d = line.lidDown, up = over(u), down = over(d);
    const end = Math.min(pos[u[u.length - 1] * 3], pos[d[d.length - 1] * 3]);
    let to = end;
    while (to > FACE.eye[0] && up(to).y - down(to).y < 0.0004) to -= 0.0001;
    lids = { up, down, from: Math.max(pos[u[0] * 3], pos[d[0] * 3]), to, end };
  }
  return lids;
}
let rims: { up: number[][]; low: number[][] } | null = null;
/**
 * The rims of the two lids of the +X eye, where they lie on it, as rows of places from the inner corner outward (the head's
 * frame, metres), as far as the eye is seen between them: they too come together before the lines of the mesh end, and
 * both rows end where they do, in the corner of the eye.
 */
export function lidRims() {
  if (!rims) {
    const { line, pos } = headHalf(), row = (r: number[]) => r.map((v) => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]]), up = row(line.rimUp), low = row(line.rimDown);
    const at = (p: number[][], x: number) => {
      let i = 0;
      while (i < p.length - 2 && p[i + 1][0] < x) i++;
      const t = (x - p[i][0]) / (p[i + 1][0] - p[i][0] || 1);
      return [0, 1, 2].map((k) => p[i][k] + (p[i + 1][k] - p[i][k]) * t);
    };
    let x = Math.min(up[up.length - 1][0], low[low.length - 1][0]);
    while (x > FACE.eye[0] && at(up, x)[1] - at(low, x)[1] < 0.00005) x -= 0.00005;
    const a = at(up, x), b = at(low, x), end = [0, 1, 2].map((k) => (a[k] + b[k]) / 2), cut = (p: number[][]) => [...p.filter((q) => q[0] < x - 0.0002), end];
    rims = { up: cut(up), low: cut(low) };
  }
  return rims;
}
/** how much of the rim of the lower lid is seen from before between the eye and the lashes that stand on that rim (metres) */
export const LASH_UNDER = 0.00055;
let lashRoots: ((x: number) => { up: number; y: number; z: number; ny: number; nz: number }) | null = null;
/**
 * Where the lashes of the lower lid of the +X eye stand, at x. Not on its edge, the line of the mesh the lid turns
 * over into its rim on: that rim is steep, and from before 1.2 to 1.5 mm of it are seen between the eye and that edge,
 * where the pictures she is made after have half a millimetre between the eye and the lashes. They stand on the rim, so
 * far up it from the edge that LASH_UNDER of it is left to see over them (`up`: how far along the rim, metres; y, z: the
 * place, in the head's frame; ny, nz: the way the rim faces there). Toward the outer corner the rim lies down and
 * less of it is seen than that: there they stand on the edge.
 */
export function lowerLashRoot(x: number) {
  if (!lashRoots) {
    const low = lidRims().low, edge = lidEdges().down;
    const rim = (a: number) => {
      let i = 0;
      while (i < low.length - 2 && low[i + 1][0] < a) i++;
      const t = Math.min(1, Math.max(0, (a - low[i][0]) / (low[i + 1][0] - low[i][0] || 1)));
      return [low[i][1] + (low[i + 1][1] - low[i][1]) * t, low[i][2] + (low[i + 1][2] - low[i][2]) * t];
    };
    lashRoots = (a) => {
      const e = edge(a), r = rim(a), dy = r[0] - e.y, dz = r[1] - e.z, broad = Math.hypot(dy, dz) || 1e-9, k = Math.max(0, 1 - LASH_UNDER / Math.max(dy, 1e-9));
      return { up: k * broad, y: e.y + k * dy, z: e.z + k * dz, ny: -dz / broad, nz: dy / broad };
    };
  }
  return lashRoots(x);
}
/** how far inside the opening between the lids a point of the head's frame is, seen from the front (+X eye; metres, outside: negative) */
export function eyeOpening(x: number, y: number): number {
  const l = lidEdges();
  return Math.min(l.up(x).y - y, y - l.down(x).y, x - l.from, l.to - x);
}

// ---- how far a place is from it ------------------------------------------------------
// The ear, for whatever goes by the distance (the hair, the light): a plate that stands off the
// side of the head, hollowed on its outer face. (The mesh has the ear itself.)
const EAR = (() => {
  const tilt = (22 * Math.PI) / 180, flare = (12 * Math.PI) / 180;
  // its axes: across its thickness, up along it, back along it
  const up: V3 = [0.19, 0.91, -0.37].map((v) => v / Math.hypot(0.19, 0.91, 0.37)) as V3;
  const b0: V3 = [Math.sin(flare), -Math.sin(tilt) * Math.cos(flare), -Math.cos(tilt) * Math.cos(flare)], k = b0[0] * up[0] + b0[1] * up[1] + b0[2] * up[2];
  const b1 = b0.map((v, i) => v - k * up[i]), l = Math.hypot(b1[0], b1[1], b1[2]), back = b1.map((v) => v / l) as V3;
  const thick: V3 = [up[1] * back[2] - up[2] * back[1], up[2] * back[0] - up[0] * back[2], up[0] * back[1] - up[1] * back[0]];
  return { up, back, thick };
})();
function sdEar(x: number, y: number, z: number): number {
  const c = FACE.ear, dx = x - c[0], dy = y - c[1], dz = z - c[2];
  if (dx * dx + dy * dy + dz * dz > 0.045 * 0.045) return 1;
  const t = dx * EAR.thick[0] + dy * EAR.thick[1] + dz * EAR.thick[2];
  const u = dx * EAR.up[0] + dy * EAR.up[1] + dz * EAR.up[2];
  const b = dx * EAR.back[0] + dy * EAR.back[1] + dz * EAR.back[2];
  // (narrower below than above)
  const w = u > 0 ? 0.0155 : 0.0155 - 0.0055 * Math.min(1, -u / 0.028);
  const d = sdEllipsoid(t, u, b - (u > 0 ? 0 : 0.004 * Math.min(1, -u / 0.028) * -1), 0.0040, 0.0285, w);
  return smax(d, -sdEllipsoid(t + (EAR.thick[0] < 0 ? 0.0050 : -0.0050), u - 0.004, b + 0.001, 0.0040, 0.0200, 0.0095), 0.0025);
}

/** distance to the head of the figure at rest, for x >= 0; `ears`: with them */
export function sdfHead(x: number, y: number, z: number, ears = true): number {
  const hx = x / S, hy = (y - UP.chin) / S, hz = HEAD.deep(y, z), d = headDist(hx, hy, hz);
  return (ears ? smin(d, sdEar(hx, hy, hz), 0.005) : d) * S;
}
