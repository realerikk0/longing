import { B, DIM, NBONES } from './sdf';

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

export function clampPose(p: LegPose) {
  p.flex = Math.min(LIMITS.flex[1], Math.max(LIMITS.flex[0], p.flex));
  p.abd = Math.min(LIMITS.abd[1], Math.max(LIMITS.abd[0], p.abd));
  p.twist = Math.min(LIMITS.twist[1], Math.max(LIMITS.twist[0], p.twist));
  p.knee = Math.min(LIMITS.knee[1], Math.max(LIMITS.knee[0], p.knee));
  p.ankle = Math.min(LIMITS.ankle[1], Math.max(LIMITS.ankle[0], p.ankle));
}

// quaternions are [x, y, z, w]
type Q = [number, number, number, number];

function qmul(a: Q, b: Q): Q {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
const qx = (a: number): Q => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
const qy = (a: number): Q => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
const qz = (a: number): Q => [0, 0, Math.sin(a / 2), Math.cos(a / 2)];

function qrot(q: Q, v: number[]): [number, number, number] {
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
  const t = qrot(qFoot, [0, -0.06, 0.16]);
  const toe = [ankle[0] + t[0], ankle[1] + t[1], ankle[2] + t[2]];
  return { hip: hipR, knee, ankle, toe, qThigh, qShin, qFoot };
}

export class Skeleton {
  restO = new Float64Array(NBONES * 3);
  o = new Float64Array(NBONES * 3);
  q = new Float64Array(NBONES * 4);
  R = new Float64Array(NBONES * 9);
  prevO = new Float64Array(NBONES * 3);
  prevR = new Float64Array(NBONES * 9);
  pose: [LegPose, LegPose] = [zeroPose(), zeroPose()];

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

  update() {
    this.prevO.set(this.o);
    this.prevR.set(this.R);
    this.setBone(B.PELVIS, REST[B.PELVIS], [0, 0, 0, 1]);
    for (let s = 0; s < 2; s++) {
      const j = legFK(s, this.pose[s]);
      this.setBone(1 + s * 3, j.hip, j.qThigh);
      this.setBone(2 + s * 3, j.knee, j.qShin);
      this.setBone(3 + s * 3, j.ankle, j.qFoot);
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
