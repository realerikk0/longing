import { B, DIM, NBONES } from './sdf';
import { FOOT } from './figure';

export interface LegPose {
  /** hip flexion, + lifts the thigh forward */
  flex: number;
  /** hip abduction, + moves the leg outward */
  abd: number;
  twist: number;
  /** knee flexion, + folds the shin backward */
  knee: number;
  /** ankle plantarflexion, + points the toes */
  ankle: number;
}

export const LIMITS = {
  flex: [-0.5, 2.05],
  abd: [-0.16, 0.95],
  /** + is external rotation (knee turns outward) */
  twist: [-0.35, 0.95],
  knee: [0, 2.3],
  ankle: [-0.3, 0.85],
} as const;

export function zeroPose(): LegPose {
  return { flex: 0, abd: 0, twist: 0, knee: 0, ankle: 0 };
}

/**
 * A pose held to what a leg can do. The joints do not have their ranges each to itself:
 *
 * - The hamstrings run from the pelvis to the shin. A straight leg comes up to a little short
 *   of level; only as the knee bends does the thigh come further.
 * - A leg behind the body goes out to the side less far than one in front of it.
 * - Far out to the side the thigh has to turn outward for the hip to let it by.
 */
export function clampPose(p: LegPose) {
  const hold = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
  const ease = (a: number, b: number, x: number) => {
    const t = hold((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  p.knee = hold(p.knee, LIMITS.knee[0], LIMITS.knee[1]);
  p.flex = hold(p.flex, LIMITS.flex[0], Math.min(LIMITS.flex[1], STRAIGHT_RAISE + (LIMITS.flex[1] - STRAIGHT_RAISE) * ease(0, 1.1, p.knee)));
  p.abd = hold(p.abd, LIMITS.abd[0], LIMITS.abd[1] - 0.35 * ease(0, 0.5, -p.flex));
  p.twist = hold(p.twist, LIMITS.twist[0] + 0.6 * ease(0.45, 0.95, p.abd), LIMITS.twist[1]);
  p.ankle = hold(p.ankle, LIMITS.ankle[0], LIMITS.ankle[1]);
}
/** how far a straight leg comes up */
export const STRAIGHT_RAISE = 1.5;

// quaternions are [x, y, z, w]
export type Q = [number, number, number, number];

export function qmul(a: Q, b: Q): Q {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
export const qx = (a: number): Q => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
export const qy = (a: number): Q => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
export const qz = (a: number): Q => [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
export const qconj = (q: Q): Q => [-q[0], -q[1], -q[2], q[3]];

/** from a to b by the short way, t of the way */
export function qslerp(a: Q, b: Q, t: number): Q {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = d < 0 ? -1 : 1;
  d = Math.min(1, Math.abs(d));
  let ka = 1 - t, kb = t;
  if (d < 0.9995) {
    const th = Math.acos(d), st = Math.sin(th);
    ka = Math.sin((1 - t) * th) / st; kb = Math.sin(t * th) / st;
  }
  kb *= s;
  const x = ka * a[0] + kb * b[0], y = ka * a[1] + kb * b[1], z = ka * a[2] + kb * b[2], w = ka * a[3] + kb * b[3];
  const l = Math.hypot(x, y, z, w) || 1;
  return [x / l, y / l, z / l, w / l];
}

export function qrot(q: Q, v: number[]): [number, number, number] {
  const [x, y, z, w] = q;
  const tx = y * v[2] - z * v[1] + w * v[0];
  const ty = z * v[0] - x * v[2] + w * v[1];
  const tz = x * v[1] - y * v[0] + w * v[2];
  return [v[0] + 2 * (y * tz - z * ty), v[1] + 2 * (z * tx - x * tz), v[2] + 2 * (x * ty - y * tx)];
}

/** hip rotation: Rx(-flex) * Rz(abd * sigma) * Ry(twist * sigma) */
export function hipQuat(side: number, p: LegPose): Q {
  const s = side === 0 ? 1 : -1;
  return qmul(qmul(qx(-p.flex), qz(p.abd * s)), qy(p.twist * s));
}

const REST: number[][] = [];
REST[B.PELVIS] = DIM.PELVIS;
REST[B.THIGH_L] = DIM.HIP;
REST[B.SHIN_L] = DIM.KNEE;
REST[B.FOOT_L] = DIM.ANKLE;
REST[B.THIGH_R] = [-DIM.HIP[0], DIM.HIP[1], DIM.HIP[2]];
REST[B.SHIN_R] = [-DIM.KNEE[0], DIM.KNEE[1], DIM.KNEE[2]];
REST[B.FOOT_R] = [-DIM.ANKLE[0], DIM.ANKLE[1], DIM.ANKLE[2]];

export function restJoint(bone: number): number[] {
  return REST[bone];
}

export interface LegJoints {
  hip: number[];
  knee: number[];
  ankle: number[];
  toe: number[];
  qThigh: Q;
  qShin: Q;
  qFoot: Q;
}

/** forward kinematics for one leg, independent of the skeleton state */
export function legFK(side: number, p: LegPose): LegJoints {
  const hipR = REST[1 + side * 3], kneeR = REST[2 + side * 3], ankR = REST[3 + side * 3];
  const qThigh = hipQuat(side, p);
  const qShin = qmul(qThigh, qx(p.knee));
  const qFoot = qmul(qShin, qx(p.ankle));
  const k = qrot(qThigh, [kneeR[0] - hipR[0], kneeR[1] - hipR[1], kneeR[2] - hipR[2]]);
  const knee = [hipR[0] + k[0], hipR[1] + k[1], hipR[2] + k[2]];
  const a = qrot(qShin, [ankR[0] - kneeR[0], ankR[1] - kneeR[1], ankR[2] - kneeR[2]]);
  const ankle = [knee[0] + a[0], knee[1] + a[1], knee[2] + a[2]];
  const t = qrot(qFoot, [0, 0.012 - DIM.ANKLE[1], 0.165 * FOOT]);
  const toe = [ankle[0] + t[0], ankle[1] + t[1], ankle[2] + t[2]];
  return { hip: hipR, knee, ankle, toe, qThigh, qShin, qFoot };
}

/** where the pelvis stands, counted from where it stands at rest: metres and radians */
export interface PelvisPose {
  x: number;
  y: number;
  z: number;
  /** about the way the figure faces: + lifts its left side */
  roll: number;
  /** about the upright: + turns the left side back */
  yaw: number;
  /** about the line through the hips: + tips the top forward */
  pitch: number;
}

export function pelvisQuat(p: PelvisPose): Q {
  return qmul(qmul(qy(p.yaw), qz(p.roll)), qx(p.pitch));
}

/** the vector from the hip to the knee and from the knee to the ankle of a leg at rest */
export function legBones(side: number): [number[], number[]] {
  const h = REST[1 + side * 3], k = REST[2 + side * 3], a = REST[3 + side * 3];
  return [[k[0] - h[0], k[1] - h[1], k[2] - h[2]], [a[0] - k[0], a[1] - k[1], a[2] - k[2]]];
}

export class Skeleton {
  restO = new Float64Array(NBONES * 3);
  o = new Float64Array(NBONES * 3);
  q = new Float64Array(NBONES * 4);
  R = new Float64Array(NBONES * 9);
  prevO = new Float64Array(NBONES * 3);
  prevR = new Float64Array(NBONES * 9);
  /** the legs as they are posed: angles counted from the pelvis */
  pose: [LegPose, LegPose] = [zeroPose(), zeroPose()];
  /** the legs as they stand: what balance and the floor make of the pose (see Balance) */
  leg: [LegPose, LegPose] = [zeroPose(), zeroPose()];
  pelvis: PelvisPose = { x: 0, y: 0, z: 0, roll: 0, yaw: 0, pitch: 0 };
  /** how the pelvis is turned, in place of what `pelvis` says of that; null: as `pelvis` says. (Let go wholly she lies any way round: body/loose.ts.) */
  pelvisQ: Q | null = null;
  /** which way a foot is turned in the world where the floor holds it; null: it hangs from the shin by its ankle */
  footQ: [Q | null, Q | null] = [null, null];
  /** how far the toes of each foot are bent up at their knuckles, radians */
  toes = [0, 0];

  constructor() {
    for (let b = 0; b < NBONES; b++) this.restO.set(REST[b], b * 3);
    this.update();
    this.prevO.set(this.o);
    this.prevR.set(this.R);
  }

  private setBone(b: number, origin: number[], q: Q) {
    this.o.set(origin, b * 3);
    this.q.set(q, b * 4);
    const [x, y, z, w] = q;
    const R = this.R, o = b * 9;
    R[o] = 1 - 2 * (y * y + z * z); R[o + 1] = 2 * (x * y - z * w); R[o + 2] = 2 * (x * z + y * w);
    R[o + 3] = 2 * (x * y + z * w); R[o + 4] = 1 - 2 * (x * x + z * z); R[o + 5] = 2 * (y * z - x * w);
    R[o + 6] = 2 * (x * z - y * w); R[o + 7] = 2 * (y * z + x * w); R[o + 8] = 1 - 2 * (x * x + y * y);
  }

  /** where a hip joint is, for a pelvis that stands as p */
  hipAt(side: number, p: PelvisPose, qp: Q): number[] {
    const r = REST[B.PELVIS], h = REST[1 + side * 3];
    const d = qrot(qp, [h[0] - r[0], h[1] - r[1], h[2] - r[2]]);
    return [r[0] + p.x + d[0], r[1] + p.y + d[1], r[2] + p.z + d[2]];
  }

  /** the bones, from the pelvis and the legs as they stand */
  update() {
    this.prevO.set(this.o);
    this.prevR.set(this.R);
    const p = this.pelvis, r = REST[B.PELVIS];
    const qp = this.pelvisQ ?? pelvisQuat(p);
    this.setBone(B.PELVIS, [r[0] + p.x, r[1] + p.y, r[2] + p.z], qp);
    for (let s = 0; s < 2; s++) {
      const l = this.leg[s], [a, g] = legBones(s);
      const hip = this.hipAt(s, p, qp);
      const qThigh = qmul(qp, hipQuat(s, l));
      const qShin = qmul(qThigh, qx(l.knee));
      const k = qrot(qThigh, a), n = qrot(qShin, g);
      const knee = [hip[0] + k[0], hip[1] + k[1], hip[2] + k[2]];
      this.setBone(1 + s * 3, hip, qThigh);
      this.setBone(2 + s * 3, knee, qShin);
      this.setBone(3 + s * 3, [knee[0] + n[0], knee[1] + n[1], knee[2] + n[2]], this.footQ[s] ?? qmul(qShin, qx(l.ankle)));
    }
  }

  /** world point -> bone-local offset from the joint (rest orientation) */
  toLocal(bone: number, p: number[]): number[] {
    const R = this.R, o9 = bone * 9, o3 = bone * 3;
    const dx = p[0] - this.o[o3], dy = p[1] - this.o[o3 + 1], dz = p[2] - this.o[o3 + 2];
    return [
      R[o9] * dx + R[o9 + 3] * dy + R[o9 + 6] * dz,
      R[o9 + 1] * dx + R[o9 + 4] * dy + R[o9 + 7] * dz,
      R[o9 + 2] * dx + R[o9 + 5] * dy + R[o9 + 8] * dz,
    ];
  }
}
