// The figure above the waist, at rest: trunk, neck, arms and hands as a signed distance.
//
// The pelvis and legs are sdf.ts; this takes over from their top edge. The rest pose has the
// arms held out and down (ARM_REST from the plumb line), the palms toward the body and the
// thumbs forward, the fingers a little curled: the middle of what shoulders and hands do, so
// that the skin is carried the least far from where it was shaped.
//
// Side 0 is the +X arm. Only that one is written down; the other is its mirror image, and the
// distance is asked with |x|.
//
// Sizes: heights from the landmarks of figure.ts (UP), lengths in metres of the mean figure
// times LEN, breadths, depths and radii times SLIM.

import { H, KNOBS, SLIM, UP, built } from './figure';
import { sdfRest } from './sdf';
import { sdfHead, HEAD_BALL } from './headShape';
import { type Loft, LS, type V3, add, cross, makeLoft, sdEllipsoid, sdLoft, sdRoundCone, smin, turn, unit } from './shapeKit';

export { type V3, turn };

/** lengths of the mean figure (stature 1578 mm) on this one */
export const LEN = KNOBS.stature / 1.578;
const W = SLIM;

// ---- the arm at rest -----------------------------------------------------------
/** how far from the plumb line the arms are held at rest */
export const ARM_REST = (40 * Math.PI) / 180;
/** along the arm, shoulder to hand; square to it in the plane of the trunk, away from the body; forward */
export const ARM_A: V3 = [Math.sin(ARM_REST), -Math.cos(ARM_REST), 0];
export const ARM_P: V3 = [Math.cos(ARM_REST), Math.sin(ARM_REST), 0];
export const ARM_F: V3 = [0, 0, 1];

/** from the middle of the shoulder joint to that of the elbow, and on to that of the wrist */
export const UPPER_ARM = 0.245 * LEN, FORE = 0.232 * LEN;
/** the joints of the +X arm at rest */
export const JOINT = (() => {
  // the middle of the head of the humerus: in from the tip of the shoulder and below it
  const shoulder: V3 = [0.150 * W, UP.acromion - 0.040 * LEN, -0.012];
  const elbow = add(shoulder, ARM_A, UPPER_ARM);
  const wrist = add(elbow, ARM_A, FORE);
  return {
    /** where the trunk bends on the pelvis, and the chest on the loins */
    spine: [0, H.top + 0.030, -0.030] as V3,
    chest: [0, UP.underbust + 0.020, -0.042] as V3,
    neck: [0, UP.neckSide - 0.005, -0.030] as V3,
    head: [0, UP.chin + 0.040 * LEN, -0.008] as V3,
    /** the inner end of the collarbone */
    clav: [0.022 * W, UP.suprasternale - 0.004, 0.040] as V3,
    shoulder, elbow, wrist,
  };
})();

// ---- the hand at rest ----------------------------------------------------------
// In the frame of the hand: d toward the fingertips, t toward the thumb, n out of the palm.
const HAND_D = ARM_A, HAND_T = ARM_F, HAND_N: V3 = [-ARM_P[0], -ARM_P[1], -ARM_P[2]];
const HS = LEN;
/** a point of the hand: so far toward the fingers, the thumb and out of the palm from the wrist */
const hp = (d: number, t: number, n: number): V3 => add(add(add(JOINT.wrist, HAND_D, d * HS), HAND_T, t * HS), HAND_N, n * HS);

export interface Finger {
  /** the knuckle, the two joints of the finger and its tip (the middle of the ball it ends in) */
  joint: [V3, V3, V3, V3];
  /** radius at each of them */
  r: [number, number, number, number];
  /** the axis each joint bends about (to bend is to turn about it by a positive angle) */
  axis: V3;
}

/**
 * The fingers, thumb first. Each from where its knuckle lies in the hand, how long its three
 * bones are, how thick it is at the joints, how far each joint is bent at rest and how far the
 * finger is spread toward the thumb.
 */
export const FINGERS: Finger[] = (() => {
  const deg = Math.PI / 180;
  const out: Finger[] = [];
  // the thumb stands out of the side of the palm, turned to face the fingers
  {
    const j0 = hp(0.012, 0.021, 0.006);
    const d0 = unit(add(add(add([0, 0, 0], HAND_D, 0.78), HAND_T, 0.50), HAND_N, 0.38));
    const axis = unit(cross(d0, add(HAND_N, HAND_T, -0.9)));
    const d1 = turn(d0, axis, 14 * deg), d2 = turn(d1, axis, 16 * deg);
    const j1 = add(j0, d0, 0.041 * HS), j2 = add(j1, d1, 0.030 * HS), j3 = add(j2, d2, 0.019 * HS);
    out.push({ joint: [j0, j1, j2, j3], r: [0.0135 * HS, 0.0100 * HS, 0.0088 * HS, 0.0076 * HS], axis });
  }
  const def = [
    // knuckle (d, t), bones, radii, bend at the three joints, spread
    { at: [0.088, 0.0275], len: [0.035, 0.021, 0.0135], r: [0.0084, 0.0076, 0.0068, 0.0061], bend: [20, 30, 14], spread: 1.5 },
    { at: [0.092, 0.0085], len: [0.038, 0.0245, 0.0145], r: [0.0087, 0.0078, 0.0070, 0.0063], bend: [24, 34, 16], spread: 0 },
    { at: [0.087, -0.0105], len: [0.0355, 0.0230, 0.014], r: [0.0082, 0.0073, 0.0066, 0.0059], bend: [28, 38, 18], spread: -2 },
    { at: [0.079, -0.0280], len: [0.0290, 0.0175, 0.0125], r: [0.0072, 0.0065, 0.0058, 0.0052], bend: [32, 42, 20], spread: -6.5 },
  ];
  for (const f of def) {
    // (the knuckles lie a little behind the middle of the palm's thickness)
    const j0 = hp(f.at[0], f.at[1], -0.002);
    const axis = turn(HAND_T, HAND_N, -f.spread * deg);
    let dir = turn(HAND_D, HAND_N, -f.spread * deg);
    const joint: V3[] = [j0];
    for (let k = 0; k < 3; k++) {
      // to bend: the finger turns toward the palm
      dir = turn(dir, axis, -f.bend[k] * deg);
      joint.push(add(joint[k], dir, f.len[k] * HS));
    }
    out.push({ joint: joint as Finger['joint'], r: f.r.map((v) => v * HS) as Finger['r'], axis: [-axis[0], -axis[1], -axis[2]] });
  }
  return out;
})();

// ---- primitives ----------------------------------------------------------------
interface Prim {
  /** 0 round cone, 1 ellipsoid, 2 loft, 3 the head, 4 a breast */
  type: number;
  /** how widely it melts into what is there already, metres */
  k: number;
  /** a ball it lies within: centre and radius */
  ball: number[];
  a: V3; b: V3; r1: number; r2: number;
  /** ellipsoid: the three axes it is turned to (rows), or none */
  rot?: number[];
  loft?: Loft;
}

function evalPrim(p: Prim, x: number, y: number, z: number): number {
  if (p.type === 0) return sdRoundCone(x, y, z, p.a, p.b, p.r1, p.r2);
  if (p.type === 1) {
    let dx = x - p.a[0], dy = y - p.a[1], dz = z - p.a[2];
    if (p.rot) {
      const R = p.rot, u = R[0] * dx + R[1] * dy + R[2] * dz, v = R[3] * dx + R[4] * dy + R[5] * dz, w = R[6] * dx + R[7] * dy + R[8] * dz;
      dx = u; dy = v; dz = w;
    }
    return sdEllipsoid(dx, dy, dz, p.b[0], p.b[1], p.b[2]);
  }
  if (p.type === 3) return sdfHead(x, y, z);
  if (p.type === 4) return sdBreast(p, x, y, z);
  return sdLoft(p.loft!, x, y, z);
}

/**
 * A breast: a round that is longer above its fullest point than below it (it hangs: the slope
 * down to it is long and nearly straight, the turn under it short and round), with that
 * point drawn outward and a little down. a: its middle (x of the +X one), b: half-axes across,
 * below, forward; r1: the half-axis above; r2: which side (1 or -1).
 */
const BREAST = { lean: 0.22, droop: 0.12, fold: 0.010, tail: 0.12, narrow: 0.3 };
/** how widely it melts into the chest: widely above and at its sides, where it rises out of the chest; hardly at the fold under it */
function breastK(p: Prim, y: number, x: number): number {
  const t = Math.min(1, Math.max(0, (y - (p.a[1] - 0.055 * LEN)) / (0.040 * LEN)));
  // (on the slim build less widely toward the breastbone as well, up to its fullest point:
  // small breasts leave the breastbone bare between them, and no fold runs across it)
  const u = Math.min(1, x / 0.055), v = Math.min(1, Math.max(0, (y - p.a[1] + 0.02 * LEN) / (0.05 * LEN)));
  const mid = built(1, 1 - 0.5 * (1 - u * u * (3 - 2 * u)) * (1 - v * v * (3 - 2 * v)));
  return BREAST.fold + (p.k * mid - BREAST.fold) * t * t * (3 - 2 * t);
}
function sdBreast(p: Prim, x: number, y: number, z: number): number {
  // (forward of its middle only, and coming in smoothly there)
  const dz = z - p.a[2], f = 0.5 * (dz + Math.sqrt(dz * dz + 1e-4));
  let dx = x * p.r2 - p.a[0] - BREAST.lean * f;
  let dy = y - p.a[1] + BREAST.droop * f;
  if (dy > 0) {
    // (above, it narrows, and draws toward the armpit)
    const t = Math.min(1, dy / p.r1);
    dx = (dx - BREAST.tail * dy * t) * (1 + BREAST.narrow * t * t);
    dy *= p.b[1] / p.r1;
  }
  return sdEllipsoid(dx, dy, dz, p.b[0], p.b[1], p.b[2]);
}

const core: Prim[] = [];
function cone(a: V3, r1: number, b: V3, r2: number, k: number): Prim {
  const c: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  return { type: 0, k, a, b, r1, r2, ball: [...c, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 2 + Math.max(r1, r2)] };
}
function ball(c: V3, r: V3, k: number, rot?: V3[]): Prim {
  return { type: 1, k, a: c, b: r, r1: 0, r2: 0, ball: [...c, Math.max(r[0], r[1], r[2])], rot: rot ? [...rot[0], ...rot[1], ...rot[2]] : undefined };
}
function loft(L: Loft, k: number): Prim {
  // the ball: about the middle of the axis, out to the widest section
  let most = 0;
  for (let i = 0; i < L.n; i++) {
    const o = i * LS;
    most = Math.max(most, Math.hypot(Math.abs(L.d[o]) + Math.max(L.d[o + 2], L.d[o + 3]), Math.abs(L.d[o + 1]) + Math.max(L.d[o + 4], L.d[o + 5])));
  }
  const len = (L.n - 1) * L.dt, c = add(L.o, L.ax, L.t0 + len / 2);
  return { type: 2, k, a: [0, 0, 0], b: [0, 0, 0], r1: 0, r2: 0, loft: L, ball: [...c, Math.hypot(len / 2, most)] };
}

// ---- the trunk -----------------------------------------------------------------
const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1];
{
  // Sections up the trunk: centre in z; half the breadth; depth forward and back of the
  // centre; how square the front and the back are. The first two are the trunk as sdf.ts
  // leaves it at the waist and at its top edge. Above the armpits the sections are the
  // shoulder girdle: they narrow along the slope of the shoulders to the root of the neck.
  const y = UP;
  // (the trunk of sdf.ts at a height: found by feeling for its front, its back and its flank)
  const low = (yy: number): number[] => {
    const edge = (f: (t: number) => number, hi: number) => {
      let lo = 0;
      for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (f(m) < 0) lo = m; else hi = m; }
      return lo;
    };
    const zf = edge((t) => sdfRest(0, yy, t, 0xffff), 0.3), zb = -edge((t) => sdfRest(0, yy, -t, 0xffff), 0.3);
    let cz = 0, hb = 0;
    for (let i = 0; i <= 80; i++) {
      const z = zb + ((zf - zb) * (i + 0.5)) / 81, w = edge((t) => sdfRest(t, yy, z, 0xffff), 0.4);
      if (w > hb) { hb = w; cz = z; }
    }
    return [yy, 0, cz, hb, hb, zf - cz, cz - zb, 2.2, 2.3];
  };
  const waist = low(H.waist);
  const keys = [
    [H.waist - 0.03, ...waist.slice(1)],
    waist,
    low((H.waist + H.top) / 2),
    low(H.top),
    // (the ribs of the slim build are as wide and a little shallower: figure.ts, BUILD)
    [y.underbust, 0, 0.0030, 0.1265 * W, 0.1265 * W, built(0.0920, 0.0905) * W, built(0.0890, 0.0880) * W, 2.25, 2.3],
    [y.bust, 0, -0.0060, 0.1310 * W, 0.1310 * W, built(0.0900, 0.0885) * W, built(0.0960, 0.0945) * W, 2.3, 2.3],
    [y.axilla, 0, -0.0120, 0.1370 * W, 0.1370 * W, built(0.0840, 0.0830) * W, built(0.0970, 0.0955) * W, 2.3, 2.3],
    [y.axilla + 0.045 * LEN, 0, -0.0150, 0.1560 * W, 0.1560 * W, 0.0730 * W, 0.0900 * W, 2.2, 2.25],
    [y.acromion - 0.018 * LEN, 0, -0.0170, 0.1700 * W, 0.1700 * W, 0.0600 * W, 0.0750 * W, 2.1, 2.15],
    [y.acromion, 0, -0.0190, 0.1650 * W, 0.1650 * W, 0.0500 * W, 0.0670 * W, 2, 2],
    [y.acromion + 0.4 * (y.neckSide - y.acromion), 0, -0.0200, 0.1200 * W, 0.1200 * W, 0.0500 * W, 0.0600 * W, 2, 2],
    [y.acromion + 0.75 * (y.neckSide - y.acromion), 0, -0.0200, 0.0820 * W, 0.0820 * W, 0.0500 * W, 0.0555 * W, 2, 2],
    [y.neckSide, 0, -0.0200, 0.0585 * W, 0.0585 * W, 0.0490 * W, 0.0520 * W, 2, 2],
    // the neck: it leans forward as it rises, and ends inside the head
    // (its front stands well behind the chin: the chin is 14 mm behind the root of the nose,
    // and under it the jaw runs back some 35 mm to the throat)
    [y.neckSide + 0.025 * LEN, 0, -0.0175, 0.0512 * W, 0.0512 * W, 0.0482 * W, 0.0502 * W, 2, 2],
    [y.neckSide + 0.055 * LEN, 0, -0.0140, 0.0466 * W, 0.0466 * W, 0.0480 * W, 0.0500 * W, 2, 2],
    [y.chin + 0.050 * LEN, 0, -0.0085, 0.0467 * W, 0.0467 * W, 0.0482 * W, 0.0500 * W, 2, 2],
    [y.chin + 0.110 * LEN, 0, -0.0040, 0.0470 * W, 0.0470 * W, 0.0484 * W, 0.0500 * W, 2, 2],
  ];
  const top = y.chin + 0.110 * LEN;
  const trunk = makeLoft([0, 0, 0], Y, X, Z, H.waist - 0.03, top, keys, 0, 0.02 * LEN);
  core.push(loft(trunk, 0));

  // the head (headShape.ts)
  core.push({ type: 3, k: 0.018, a: [0, 0, 0], b: [0, 0, 0], r1: 0, r2: 0, ball: HEAD_BALL });

  // The breasts. Their base lies on the ribs from beside the breastbone to the front of the
  // armpit and from the second rib to the fold under them, which is at the underbust line;
  // they stand some 45 mm off the chest at their fullest, a little below the middle.
  // (both of them: where they melt into each other across the breastbone, the +X half of
  // the shape has to know of the other one, or the two halves would meet in a crease)
  for (const m of [1, -1]) {
    // (smaller on the slim build: the bust is some 11 cm more than the underbust there, 14 on the other)
    const c: V3 = [built(0.070, 0.074) * W, y.bust + built(0.005, 0.004) * LEN, built(0.060, 0.052) * W];
    const r: V3 = [built(0.055, 0.056) * W, built(0.053, 0.046) * LEN, built(0.062, 0.052) * W];
    core.push({ type: 4, k: 0.048, a: c, b: r, r1: built(0.095, 0.074) * LEN, r2: m, ball: [c[0] * m, c[1] + 0.02, c[2], 0.105 * LEN] });
  }
}

// The fold in front of the armpit: the great muscle of the chest runs out from the ribs over
// the breast to the arm, and the skin goes with it, so that chest and shoulder are one
// surface in front and the hollow of the armpit lies behind it.
{
  const s = JOINT.shoulder;
  // (slighter on the slim build, and lying further back: there it is a strand under the skin, not a pad)
  const a: V3 = [0.104 * W, UP.axilla + 0.034 * LEN, built(0.040, 0.034) * W];
  const b = add(add(s, ARM_A, 0.055 * LEN), ARM_F, built(0.014, 0.011) * W);
  core.push(cone(a, built(0.019, 0.016) * W, b, built(0.017, 0.015) * W, 0.035));
}

// ---- the arm -------------------------------------------------------------------
/** the first of the primitives that are of the arm: those before it are the trunk */
const ARM0 = core.length;
{
  const s = JOINT.shoulder, e = JOINT.elbow;
  // the cap of the shoulder
  core.push(ball(add(s, ARM_P, 0.001), [0.0425 * W, 0.044 * W, 0.0435 * W], 0.04));
  // Sections down the arm, shoulder to wrist: centre (p, f); radius outward, inward, forward,
  // back. One shape for the whole of it: it is straight at rest, and what bends it is the
  // skinning. Round below the elbow, flat and turned on edge at the wrist.
  const U = UPPER_ARM;
  // (the slim build: the upper arm gives the most, the elbow next to nothing, the forearm and the wrist nothing)
  const A1 = built(1, 0.915) * W, A2 = built(1, 0.95) * W, A3 = built(1, 0.985) * W;
  const arm = [
    [-0.040 * LEN, 0, 0, 0.0405 * W, 0.040 * W, 0.0425 * W, 0.0430 * W],
    [0.000 * LEN, 0, 0, 0.0425 * W, 0.040 * W, 0.0435 * W, 0.0440 * W],
    [0.074 * LEN, 0, 0, 0.0400 * A1, 0.0385 * A1, 0.0435 * A1, 0.0440 * A1],
    [0.138 * LEN, 0, 0.001, 0.0375 * A1, 0.0370 * A1, 0.0420 * A1, 0.0425 * A1],
    [0.198 * LEN, 0, 0, 0.0345 * A2, 0.0345 * A2, 0.0355 * A2, 0.0365 * A2],
    [U, 0, -0.001, 0.0360 * A3, 0.0360 * A3, 0.0305 * A3, 0.0330 * A3],
    [U + 0.050 * LEN, 0, 0, 0.0372 * W, 0.0368 * W, 0.0345 * W, 0.0355 * W],
    [U + 0.130 * LEN, 0, 0, 0.0295 * W, 0.0290 * W, 0.0295 * W, 0.0295 * W],
    [U + 0.200 * LEN, 0, 0, 0.0205 * W, 0.0200 * W, 0.0262 * W, 0.0262 * W, 2.3],
    [U + FORE, 0, 0, 0.0180 * W, 0.0178 * W, 0.0258 * W, 0.0258 * W, 2.5],
    // The palm, to the knuckles: flat, squarer than an ellipse, and ending askew, as the
    // knuckles lie. (Here "outward" is the back of the hand and "forward" the side of the thumb.)
    ...[
      [0.028, 0.0015, 0.0020, 0.0125, 0.0170, 0.0340, 0.0335, 2.6],
      [0.060, 0.0005, 0.0005, 0.0115, 0.0135, 0.0365, 0.0360, 2.8],
      [0.078, -0.0005, 0, 0.0118, 0.0126, 0.0365, 0.0355, 2.8],
      [0.088, -0.0010, 0.0005, 0.0118, 0.0122, 0.0360, 0.0290, 2.7],
      [0.096, -0.0012, 0.0020, 0.0105, 0.0105, 0.0335, 0.0200, 2.6],
      [0.101, -0.0015, 0.0040, 0.0095, 0.0095, 0.0300, 0.0140, 2.5],
    ].map((k) => [U + FORE + k[0] * HS, k[1] * HS, k[2] * HS, k[3] * HS, k[4] * HS, k[5] * HS, k[6] * HS, k[7]]),
  ];
  core.push(loft(makeLoft(s, ARM_A, ARM_P, ARM_F, -0.040 * LEN, U + FORE + 0.101 * HS, arm, 0.03 * LEN, 0.007 * HS), 0.03));
  // the point of the elbow, and the knob of the ulna at the back of the wrist
  core.push(ball(add(add(e, ARM_F, -0.027 * W), ARM_A, 0.004), [0.013, 0.013, 0.011], 0.014));
  core.push(ball(add(add(JOINT.wrist, ARM_P, 0.0105 * W), ARM_F, -0.016 * W), [0.0075, 0.0085, 0.0075], 0.010));

  // the ball of the thumb and the heel of the hand
  core.push(ball(hp(0.036, 0.022, 0.010), [0.029 * HS, 0.015 * HS, 0.012 * HS], 0.012, [unit(add(HAND_D, HAND_T, 0.45)), unit(add(HAND_T, HAND_D, -0.45)), HAND_N]));
  core.push(ball(hp(0.040, -0.026, 0.007), [0.031 * HS, 0.0105 * HS, 0.011 * HS], 0.010, [HAND_D, HAND_T, HAND_N]));
}

/** each finger: its three bones, as round cones end to end */
const fingerPrims: Prim[][] = FINGERS.map((f) => [0, 1, 2].map((k) => cone(f.joint[k], f.r[k], f.joint[k + 1], f.r[k + 1], 0)));
/** a ball each finger lies within */
const fingerBall = FINGERS.map((f) => {
  const c: V3 = [(f.joint[0][0] + f.joint[3][0]) / 2, (f.joint[0][1] + f.joint[3][1]) / 2, (f.joint[0][2] + f.joint[3][2]) / 2];
  let r = 0;
  for (let k = 0; k < 4; k++) r = Math.max(r, Math.hypot(f.joint[k][0] - c[0], f.joint[k][1] - c[1], f.joint[k][2] - c[2]) + f.r[k]);
  return [...c, r];
});
/** how widely a finger melts into the palm */
const WEB = 0.0055 * HS, WEB_THUMB = 0.016 * HS;
/** how widely the bones of a finger melt into each other at its joints */
const JOINT_K = 0.0016 * HS;

/**
 * The collarbones and the pit of the throat between them, as a rise and a hollow of the skin
 * of the chest: a ridge from the pit of the throat out toward the tip of the shoulder, proud
 * by a few millimetres at its inner end and running out to nothing at the outer one.
 */
const CLAV = { x0: 0.017 * W, x1: 0.150 * W, y0: UP.suprasternale + 0.006, y1: UP.acromion + 0.026, bow: -0.004, rise: 0.0036, half: 0.0085 };
function collar(x: number, y: number, z: number): number {
  if (y < CLAV.y0 - 0.05 || y > CLAV.y0 + 0.05 || z < -0.02 || x > CLAV.x1 + 0.03) return 0;
  const front = Math.min(1, Math.max(0, (z + 0.015) / 0.02));
  // the ridge: its height over the chest goes with how far along it and how far off its line
  const u = Math.min(1, Math.max(0, (x - CLAV.x0) / (CLAV.x1 - CLAV.x0)));
  const line = CLAV.y0 + (CLAV.y1 - CLAV.y0) * u + CLAV.bow * Math.sin(Math.PI * u);
  let off = y - line;
  if (x < CLAV.x0) off = Math.hypot(off, x - CLAV.x0); else if (x > CLAV.x1) off = Math.hypot(off, x - CLAV.x1);
  const q = off / CLAV.half;
  const ridge = CLAV.rise * (1 - 0.6 * u * u) * Math.exp(-q * q);
  // the pit of the throat
  const px = x / 0.011, py = (y - UP.suprasternale - 0.004) / 0.012;
  const pit = 0.0030 * Math.exp(-(px * px + py * py));
  return (ridge - pit) * front;
}

/**
 * The back, as a rise and a hollow of its skin: the furrow over the spine from the small of
 * the back up to between the shoulders, and the shoulder blades to either side of it.
 */
const BACK = { blade: [0.078 * W, UP.axilla + 0.030 * LEN], bladeR: [0.036 * W, 0.052 * LEN], rise: 0.0030, furrow: 0.0024, furrowHalf: 0.013 * W };
function back(x: number, y: number, z: number): number {
  if (z > -0.02 || y < H.top || y > UP.cervicale) return 0;
  const behind = Math.min(1, (-0.02 - z) / 0.03);
  // (the furrow fades in above where the trunk is sdf.ts's, and out below the nape)
  const span = Math.min(1, (y - H.top) / 0.05) * Math.min(1, (UP.cervicale - y) / 0.08);
  const q = x / BACK.furrowHalf;
  const furrow = BACK.furrow * span * Math.exp(-q * q);
  const bx = (x - BACK.blade[0]) / BACK.bladeR[0], by = (y - BACK.blade[1]) / BACK.bladeR[1];
  const blade = BACK.rise * Math.exp(-(bx * bx + by * by));
  return (blade - furrow) * behind;
}

/** nothing of the pelvis and legs at rest reaches out past the first of these; from the second on they are not asked */
const HIP_X = 0.180 * W, FAR_X = HIP_X + 0.085;
/** the trunk passes from sdf.ts to this between these two heights */
export const JOIN0 = H.top - 0.030, JOIN1 = H.top + 0.004;

/**
 * Distance to the skin of the figure above the waist at rest, for x >= 0 (ask with |x|).
 * `bridge`: everything melts together this much more widely (cloth on the skin does not go
 * down into what is narrow, and it spans the fold under the breast).
 */
export function sdfUpper(x: number, y: number, z: number, bridge = 0): number {
  let d = 1e9;
  for (let i = 0; i < core.length; i++) {
    // below its top edge the trunk is the one sdf.ts has; the arms hang down past it
    if (i === ARM0 && y < JOIN1) {
      // (out where the hands hang, nothing of the pelvis and legs is near: there it is only said to be far)
      const low = x > FAR_X ? x - HIP_X : sdfRest(x, y, z, 0xffff, false, bridge > 0);
      const t = Math.min(1, Math.max(0, (y - JOIN0) / (JOIN1 - JOIN0)));
      d = low + (d - low) * t * t * (3 - 2 * t);
    }
    const p = core[i], b = p.ball, k = (p.type === 4 && bridge === 0 ? breastK(p, y, x) : p.k) + bridge;
    // (nothing of it within reach of what is there already)
    const far = Math.hypot(x - b[0], y - b[1], z - b[2]) - b[3];
    if (far > d + k) continue;
    d = i === 0 ? evalPrim(p, x, y, z) : smin(d, evalPrim(p, x, y, z), k);
  }
  d -= collar(x, y, z) + back(x, y, z);
  // the fingers melt into the hand each on its own, not into one another
  let out = d;
  for (let f = 0; f < fingerPrims.length; f++) {
    const b = fingerBall[f];
    if (Math.hypot(x - b[0], y - b[1], z - b[2]) - b[3] > d + WEB_THUMB) continue;
    let df = 1e9;
    for (const p of fingerPrims[f]) df = smin(df, evalPrim(p, x, y, z), JOINT_K);
    out = Math.min(out, smin(d, df, (f === 0 ? WEB_THUMB : WEB) + bridge));
  }
  return out;
}

/**
 * How far a point (x >= 0) is from each part on its own: what tells whose it is.
 * out[0] the trunk with neck and head, out[1] the arm with the palm, out[2..6] the fingers,
 * thumb first (far off: a large number, not measured).
 */
export function partDist(x: number, y: number, z: number, out: Float64Array) {
  let dt = 1e9, da = 1e9;
  for (let i = 0; i < core.length; i++) {
    const p = core[i], b = p.ball;
    const far = Math.hypot(x - b[0], y - b[1], z - b[2]) - b[3];
    if (i < ARM0) { if (far < dt + p.k) dt = i === 0 ? evalPrim(p, x, y, z) : smin(dt, evalPrim(p, x, y, z), p.k); }
    else if (far < da + p.k) da = da > 1e8 ? evalPrim(p, x, y, z) : smin(da, evalPrim(p, x, y, z), p.k);
  }
  out[0] = dt; out[1] = da;
  for (let f = 0; f < fingerPrims.length; f++) {
    const b = fingerBall[f];
    let df = 1e9;
    if (Math.hypot(x - b[0], y - b[1], z - b[2]) - b[3] < 0.03) for (const p of fingerPrims[f]) df = Math.min(df, evalPrim(p, x, y, z));
    out[2 + f] = df;
  }
}
