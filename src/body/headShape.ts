// The head at rest: where it is on the figure, where the parts of the face are, and how far a
// place is from it. What it looks like is a mesh (headModel.ts); this is what the rest of the
// figure asks of it.
//
// Written in the frame of the head: metres on a head 228 mm high, x to the figure's left, y up
// from the height of the figure's chin (this face is a little longer: its chin ends 2.8 mm under
// that), z forward from the opening of the ear. HEAD carries it to where the figure's head is and
// to its size. Only the +X half is written; ask with |x|.

import { UP } from './figure';
import { BALL, NECK_JOIN, headDist, headHalf, upNeck } from './headModel';
import { type V3, sdEllipsoid, smin } from './shapeKit';

/** the size of this head over the one the numbers are written for */
const S = (UP.vertex - UP.chin) / 0.228;
/**
 * Where the opening of the ear is, front to back, on the figure: 79 mm before the skin over the
 * seventh neck vertebra and 97 mm above it, so the line from the one to the other stands at
 * 51 degrees (standing at ease it is 50 to 55 in young adults).
 */
const Z0 = 0.0095;
export const HEAD = {
  s: S, y0: UP.chin, z0: Z0,
  /** a point of the head's frame, on the figure (+X side) */
  at: (p: number[]): V3 => [p[0] * S, UP.chin + p[1] * S, Z0 + p[2] * S],
};
/** a ball the whole head lies within, on the figure: centre, radius */
export const HEAD_BALL = [0, UP.chin + 0.112 * S, Z0, 0.143 * S];

const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

/** distance to the head without the ears, in the head's frame (x >= 0): what the hair lies on */
export const sdSkull = headDist;

// ---- where the head goes over into the neck ------------------------------------------
/** how much of a place on the figure the head has the say of, not the neck (0..1) */
export function headSay(y: number, z: number): number {
  const t = Math.min(1, Math.max(0, (upNeck((y - UP.chin) / S, (z - Z0) / S) - NECK_JOIN[0]) / (NECK_JOIN[1] - NECK_JOIN[0])));
  return t * t * (3 - 2 * t);
}

// ---- the face: where its parts are -------------------------------------------------
// (as the mesh has them; scripts/head/fit.py says what they were measured on)
export const FACE = {
  /** the eyeball: its middle, its radius; the iris on it: radius */
  eye: BALL.at as V3, eyeRad: BALL.r, iris: 0.0060,
  /** the line the lips meet on: its height at the middle and at the corners; half the breadth of the mouth */
  mouthY: 0.0345, mouthCorner: 0.0367, mouthHalf: 0.0222,
  /** the middle of a nostril; under the nose, where it goes over into the lip; its tip */
  nostril: [0.0076, 0.0554, 0.0929] as V3, subnasale: [0, 0.0508, 0.0932] as V3, tip: [0, 0.0618, 0.1051] as V3,
  /** the eyebrow, from its inner end to its tail: x, height, half its breadth. Straight and soft: only the last centimetre goes down */
  brow: [[0.0165, 0.1197, 0.0017], [0.0205, 0.1208, 0.0026], [0.0255, 0.1220, 0.0031], [0.0335, 0.1231, 0.0031], [0.0415, 0.1233, 0.0029], [0.0490, 0.1224, 0.0023], [0.0560, 0.1202, 0.0012]] as number[][],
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
let lids: { up: ReturnType<typeof over>; down: ReturnType<typeof over>; from: number; to: number } | null = null;
/** the edges of the two lids of the +X eye where the lashes stand, over x, and from where to where they run */
export function lidEdges() {
  if (!lids) {
    const { line, pos } = headHalf(), u = line.lidUp, d = line.lidDown;
    lids = { up: over(u), down: over(d), from: Math.max(pos[u[0] * 3], pos[d[0] * 3]), to: Math.min(pos[u[u.length - 1] * 3], pos[d[d.length - 1] * 3]) };
  }
  return lids;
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
  const hx = x / S, hy = (y - UP.chin) / S, hz = (z - Z0) / S, d = headDist(hx, hy, hz);
  return (ears ? smin(d, sdEar(hx, hy, hz), 0.005) : d) * S;
}
