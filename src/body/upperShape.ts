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

import { H, KNOBS, SLIM, UP } from './figure';
import { sdfRest } from './sdf';

/** lengths of the mean figure (stature 1578 mm) on this one */
export const LEN = KNOBS.stature / 1.578;
const W = SLIM;

export type V3 = [number, number, number];
const add = (a: V3, b: V3, s = 1): V3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** v turned about the unit axis u by an angle */
export function turn(v: V3, u: V3, ang: number): V3 {
  const c = Math.cos(ang), s = Math.sin(ang), d = dot(u, v), x = cross(u, v);
  return [v[0] * c + x[0] * s + u[0] * d * (1 - c), v[1] * c + x[1] * s + u[1] * d * (1 - c), v[2] * c + x[2] * s + u[2] * d * (1 - c)];
}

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
/** smooth curve through keys [t, v1, v2, ...], t ascending */
function curve(keys: number[][], t: number): number[] {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0].slice(1);
  if (t >= keys[n - 1][0]) return keys[n - 1].slice(1);
  let i = 0;
  while (keys[i + 1][0] < t) i++;
  const k0 = keys[Math.max(0, i - 1)], k1 = keys[i], k2 = keys[i + 1], k3 = keys[Math.min(n - 1, i + 2)];
  const h = k2[0] - k1[0], u = (t - k1[0]) / h, u2 = u * u, u3 = u2 * u;
  const out: number[] = [];
  for (let c = 1; c < k1.length; c++) {
    const m1 = i > 0 ? (k2[c] - k0[c]) / (k2[0] - k0[0]) : (k2[c] - k1[c]) / h;
    const m2 = i + 2 < n ? (k3[c] - k1[c]) / (k3[0] - k1[0]) : (k2[c] - k1[c]) / h;
    out.push((2 * u3 - 3 * u2 + 1) * k1[c] + (u3 - 2 * u2 + u) * h * m1 + (-2 * u3 + 3 * u2) * k2[c] + (u3 - u2) * h * m2);
  }
  return out;
}

interface Prim {
  /** 0 round cone, 1 ellipsoid, 2 loft */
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

/**
 * A stack of sections along a straight axis. Every section has a centre and four radii, one
 * per quadrant, and an exponent for how square it is (2: an ellipse).
 */
interface Loft {
  o: V3; ax: V3; e1: V3; e2: V3;
  t0: number; dt: number; n: number;
  /** per section: centre along e1, e2; radius toward +e1, -e1, +e2, -e2; exponent of the +e2 half, of the -e2 half */
  d: Float64Array;
}
const LS = 8;

function makeLoft(o: V3, ax: V3, e1: V3, e2: V3, t0: number, t1: number, keys: number[][], round0 = 0, round1 = 0): Loft {
  // (a key that gives no exponent is an ellipse; one that gives one has it for both halves)
  keys = keys.map((k) => [k[0], k[1], k[2], k[3], k[4], k[5], k[6], k[7] ?? 2, k[8] ?? k[7] ?? 2]);
  const dt = 0.001, n = Math.round((t1 - t0) / dt) + 1, d = new Float64Array(n * LS);
  for (let i = 0; i < n; i++) {
    const t = t0 + i * dt, v = curve(keys, t);
    // toward an end that is rounded off the sections shrink as a dome does
    let g = 1;
    if (round0 > 0 && t < t0 + round0) g = Math.sqrt(Math.max(0, 1 - ((t0 + round0 - t) / round0) ** 2));
    if (round1 > 0 && t > t1 - round1) g = Math.sqrt(Math.max(0, 1 - ((t - (t1 - round1)) / round1) ** 2));
    d[i * LS] = v[0]; d[i * LS + 1] = v[1];
    for (let c = 2; c < 6; c++) d[i * LS + c] = Math.max(v[c] * g, 0.0004);
    d[i * LS + 6] = v[6] ?? 2; d[i * LS + 7] = v[7] ?? v[6] ?? 2;
  }
  return { o, ax, e1, e2, t0, dt, n, d };
}

function sdLoft(L: Loft, x: number, y: number, z: number): number {
  const px = x - L.o[0], py = y - L.o[1], pz = z - L.o[2];
  const t = px * L.ax[0] + py * L.ax[1] + pz * L.ax[2];
  let u = (t - L.t0) / L.dt, e = 0;
  const nm = L.n - 1;
  if (u < 0) { e = -u * L.dt; u = 0; } else if (u > nm) { e = (u - nm) * L.dt; u = nm; }
  let i = u | 0;
  if (i >= nm) i = nm - 1;
  const f = u - i, g = 1 - f, o = i * LS, p = o + LS, D = L.d;
  const da = px * L.e1[0] + py * L.e1[1] + pz * L.e1[2] - (D[o] * g + D[p] * f);
  const db = px * L.e2[0] + py * L.e2[1] + pz * L.e2[2] - (D[o + 1] * g + D[p + 1] * f);
  const ra = da > 0 ? D[o + 2] * g + D[p + 2] * f : D[o + 3] * g + D[p + 3] * f;
  const rb = db > 0 ? D[o + 4] * g + D[p + 4] * f : D[o + 5] * g + D[p + 5] * f;
  const qa = da / ra, qb = db / rb;
  const nb = db > 0 ? D[o + 6] * g + D[p + 6] * f : D[o + 7] * g + D[p + 7] * f;
  let d: number;
  if (nb !== 2) {
    const aa = Math.abs(qa), ab = Math.abs(qb);
    const pa = Math.pow(aa, nb), pb = Math.pow(ab, nb);
    const G = Math.pow(pa + pb, 1 / nb);
    if (G < 1e-6) d = -Math.min(ra, rb);
    else {
      const gn = (pa + pb) / G;
      const ga = pa / Math.max(aa, 1e-9) / ra / gn, gb = pb / Math.max(ab, 1e-9) / rb / gn;
      d = (G - 1) / Math.sqrt(ga * ga + gb * gb);
    }
  } else {
    const k0 = Math.sqrt(qa * qa + qb * qb);
    if (k0 < 1e-6) d = -Math.min(ra, rb);
    else {
      const ga = qa / ra, gb = qb / rb;
      d = (k0 * (k0 - 1)) / Math.sqrt(ga * ga + gb * gb);
    }
  }
  if (e > 0) return d > 0 ? Math.sqrt(d * d + e * e) : e;
  return d;
}

function sdRoundCone(px: number, py: number, pz: number, a: V3, b: V3, r1: number, r2: number): number {
  const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2];
  const l2 = bax * bax + bay * bay + baz * baz, rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
  const pax = px - a[0], pay = py - a[1], paz = pz - a[2];
  const y = pax * bax + pay * bay + paz * baz, z = y - l2;
  const qx = pax * l2 - bax * y, qy = pay * l2 - bay * y, qz = paz * l2 - baz * y;
  const x2 = qx * qx + qy * qy + qz * qz, y2 = y * y * l2, z2 = z * z * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
  return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}

function sdEllipsoid(px: number, py: number, pz: number, rx: number, ry: number, rz: number): number {
  const ax = px / rx, ay = py / ry, az = pz / rz;
  const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
  if (k0 < 1e-6) return -Math.min(rx, ry, rz);
  const bx = ax / rx, by = ay / ry, bz = az / rz;
  return (k0 * (k0 - 1)) / Math.sqrt(bx * bx + by * by + bz * bz);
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
  return sdLoft(p.loft!, x, y, z);
}

/** the smaller of two distances, rounded where they meet over a width k */
function smin(a: number, b: number, k: number): number {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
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
    [y.underbust, 0, 0.0030, 0.1265 * W, 0.1265 * W, 0.0920 * W, 0.0930 * W, 2.25, 2.3],
    [y.bust, 0, -0.0060, 0.1310 * W, 0.1310 * W, 0.0900 * W, 0.0960 * W, 2.3, 2.3],
    [y.axilla, 0, -0.0120, 0.1370 * W, 0.1370 * W, 0.0840 * W, 0.0970 * W, 2.3, 2.3],
    [y.axilla + 0.045 * LEN, 0, -0.0150, 0.1560 * W, 0.1560 * W, 0.0730 * W, 0.0900 * W, 2.2, 2.25],
    [y.acromion - 0.018 * LEN, 0, -0.0170, 0.1700 * W, 0.1700 * W, 0.0600 * W, 0.0750 * W, 2.1, 2.15],
    [y.acromion, 0, -0.0190, 0.1650 * W, 0.1650 * W, 0.0500 * W, 0.0610 * W, 2, 2],
    [y.acromion + 0.4 * (y.neckSide - y.acromion), 0, -0.0200, 0.1200 * W, 0.1200 * W, 0.0500 * W, 0.0570 * W, 2, 2],
    [y.acromion + 0.75 * (y.neckSide - y.acromion), 0, -0.0200, 0.0820 * W, 0.0820 * W, 0.0500 * W, 0.0540 * W, 2, 2],
    [y.neckSide, 0, -0.0200, 0.0615 * W, 0.0615 * W, 0.0500 * W, 0.0520 * W, 2, 2],
    // the neck: it leans forward as it rises, and ends inside the head
    [y.neckSide + 0.025 * LEN, 0, -0.0170, 0.0525 * W, 0.0525 * W, 0.0490 * W, 0.0500 * W, 2, 2],
    [y.neckSide + 0.055 * LEN, 0, -0.0120, 0.0488 * W, 0.0488 * W, 0.0478 * W, 0.0490 * W, 2, 2],
    [y.chin + 0.050 * LEN, 0, -0.0060, 0.0488 * W, 0.0488 * W, 0.0478 * W, 0.0490 * W, 2, 2],
    [y.chin + 0.085 * LEN, 0, -0.0040, 0.0488 * W, 0.0488 * W, 0.0478 * W, 0.0490 * W, 2, 2],
  ];
  const top = y.chin + 0.085 * LEN;
  const trunk = makeLoft([0, 0, 0], Y, X, Z, H.waist - 0.03, top, keys, 0, 0.02 * LEN);
  core.push(loft(trunk, 0));

  // the head (a plain one, for now)
  const crown = y.vertex;
  core.push(ball([0, crown - 0.090 * LEN, -0.004], [0.0745 * W, 0.090 * LEN, 0.093 * LEN], 0.02));
  core.push(ball([0, crown - 0.148 * LEN, 0.026 * LEN], [0.062 * W, 0.074 * LEN, 0.068 * LEN], 0.04));

  // the breasts: fuller below than above
  // (both of them: where they melt into each other across the breastbone, the +X half of
  // the shape has to know of the other one, or the two halves would meet in a crease)
  for (const m of [1, -1]) {
    const bx = 0.083 * W * m;
    core.push(ball([bx, y.bust + 0.006 * LEN, 0.044 * W], [0.060 * W, 0.070 * LEN, 0.062 * W], 0.05));
    core.push(ball([bx, y.bust - 0.011 * LEN, 0.058 * W], [0.046 * W, 0.038 * LEN, 0.046 * W], 0.04));
  }
}

// ---- the arm -------------------------------------------------------------------
/** the first of the primitives that are of the arm: those before it are the trunk */
const ARM0 = core.length;
{
  const s = JOINT.shoulder, e = JOINT.elbow;
  // the cap of the shoulder
  core.push(ball(add(s, ARM_P, 0.004), [0.045 * W, 0.046 * W, 0.045 * W], 0.04));
  // Sections down the arm, shoulder to wrist: centre (p, f); radius outward, inward, forward,
  // back. One shape for the whole of it: it is straight at rest, and what bends it is the
  // skinning. Round below the elbow, flat and turned on edge at the wrist.
  const U = UPPER_ARM;
  const arm = [
    [-0.040 * LEN, 0, 0, 0.044 * W, 0.040 * W, 0.044 * W, 0.044 * W],
    [0.000 * LEN, 0, 0, 0.046 * W, 0.040 * W, 0.045 * W, 0.045 * W],
    [0.074 * LEN, 0, 0, 0.0415 * W, 0.0385 * W, 0.0435 * W, 0.0440 * W],
    [0.138 * LEN, 0, 0.001, 0.0375 * W, 0.0370 * W, 0.0420 * W, 0.0425 * W],
    [0.198 * LEN, 0, 0, 0.0345 * W, 0.0345 * W, 0.0355 * W, 0.0365 * W],
    [U, 0, -0.001, 0.0360 * W, 0.0360 * W, 0.0305 * W, 0.0330 * W],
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
const CLAV = { x0: 0.017 * W, x1: 0.150 * W, y0: UP.suprasternale + 0.006, y1: UP.acromion + 0.004, bow: 0.003, rise: 0.0036, half: 0.0065 };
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

/** nothing of the pelvis and legs at rest reaches out past the first of these; from the second on they are not asked */
const HIP_X = 0.180 * W, FAR_X = HIP_X + 0.085;
/** the trunk passes from sdf.ts to this between these two heights */
const JOIN0 = H.top - 0.030, JOIN1 = H.top + 0.004;

/**
 * Distance to the skin of the figure above the waist at rest, for x >= 0 (ask with |x|).
 * `bridge`: everything melts together this much more widely (cloth on the skin does not go
 * down into what is narrow).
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
    const p = core[i], b = p.ball, k = p.k + bridge;
    // (nothing of it within reach of what is there already)
    const far = Math.hypot(x - b[0], y - b[1], z - b[2]) - b[3];
    if (far > d + k) continue;
    d = i === 0 ? evalPrim(p, x, y, z) : smin(d, evalPrim(p, x, y, z), k);
  }
  d -= collar(x, y, z);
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
