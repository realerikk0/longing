// The figure above the waist as it moves: bones, the skin's share in each, and the skinning.
//
// The shape at rest is upperShape.ts and its mesh surfaceNets.ts. Here it is hung on bones: the
// trunk in three lengths over the pelvis of skeleton.ts, neck and head, and per arm collarbone,
// upper arm, forearm (in two: the wrist end turns with the hand), hand and three bones a finger.
// What a vertex follows is told from where it lies at rest, by the same rules for the skin and
// for cloth worn on it: so the two move as one.

import { H, UP } from './figure';
import type { Skeleton, Q } from './skeleton';
import { qconj, qmul, qrot, qslerp, qx, qz } from './skeleton';
import type { NetMesh } from './surfaceNets';
import { ARM_A, ARM_F, ARM_P, FINGERS, FORE, JOINT, UPPER_ARM, partDist, type V3 } from './upperShape';

export const UB = {
  PELVIS: 0, SPINE: 1, CHEST: 2, NECK: 3, HEAD: 4,
  /** the first bone of the +X arm; the -X arm's are ARM_BONES further on */
  CLAV: 5, UPPER: 6, FORE: 7, TWIST: 8, HAND: 9, FINGER: 10,
} as const;
export const ARM_BONES = 5 + 15;
export const NUB = 5 + 2 * ARM_BONES;

export interface ArmPose {
  /** the arm let down toward the body from where it is held at rest, radians */
  down: number;
  /** swung forward (back: negative) */
  fwd: number;
  /** the upper arm turned about itself: + turns the elbow's bend inward */
  twist: number;
  /** the elbow bent */
  elbow: number;
  /** the forearm turned about itself: + turns the palm to face back */
  turn: number;
  /** the wrist bent toward the palm */
  wrist: number;
  /** each finger curled further than at rest, thumb first: radians at each of its joints */
  curl: number[];
}

/** how the arms are carried when nothing is asked of them */
export function easyArm(): ArmPose {
  const d = Math.PI / 180;
  return { down: 25 * d, fwd: 3 * d, twist: 0.14, elbow: 17 * d, turn: 0.14, wrist: 4 * d, curl: [0.02, -0.20, -0.15, -0.09, -0.02] };
}

const axisQ = (a: V3, ang: number): Q => { const s = Math.sin(ang / 2); return [a[0] * s, a[1] * s, a[2] * s, Math.cos(ang / 2)]; };
/** a turn as its image in the mid-plane does it */
const mirrorQ = (q: Q): Q => [q[0], -q[1], -q[2], q[3]];
const ID: Q = [0, 0, 0, 1];

/** the bones above the waist: where their joints are and how they are turned */
export class UpperRig {
  restO = new Float64Array(NUB * 3);
  o = new Float64Array(NUB * 3);
  q = new Float64Array(NUB * 4);
  arm: [ArmPose, ArmPose] = [easyArm(), easyArm()];
  /** how much of the pelvis's tilt the trunk takes back, on its way up to the head (0: none, it leans as one) */
  upright = 0.85;
  /** the bone each bone hangs on */
  private parent = new Int8Array(NUB);
  /** a pair of numbers per bone for the skinning: see Skinned */
  dq = new Float64Array(NUB * 8);
  R = new Float64Array(NUB * 9);
  T = new Float64Array(NUB * 3);

  constructor(skel: Skeleton) {
    const set = (b: number, p: number[], parent: number, m = 1) => {
      this.restO[b * 3] = p[0] * m; this.restO[b * 3 + 1] = p[1]; this.restO[b * 3 + 2] = p[2];
      this.parent[b] = parent;
    };
    set(UB.PELVIS, [skel.restO[0], skel.restO[1], skel.restO[2]], -1);
    set(UB.SPINE, JOINT.spine, UB.PELVIS);
    set(UB.CHEST, JOINT.chest, UB.SPINE);
    set(UB.NECK, JOINT.neck, UB.CHEST);
    set(UB.HEAD, JOINT.head, UB.NECK);
    for (let s = 0; s < 2; s++) {
      const a = s * ARM_BONES, m = s ? -1 : 1;
      set(UB.CLAV + a, JOINT.clav, UB.CHEST, m);
      set(UB.UPPER + a, JOINT.shoulder, UB.CLAV + a, m);
      set(UB.FORE + a, JOINT.elbow, UB.UPPER + a, m);
      set(UB.TWIST + a, JOINT.elbow, UB.FORE + a, m);
      set(UB.HAND + a, JOINT.wrist, UB.TWIST + a, m);
      for (let f = 0; f < 5; f++) for (let k = 0; k < 3; k++) {
        set(UB.FINGER + a + f * 3 + k, FINGERS[f].joint[k], k === 0 ? UB.HAND + a : UB.FINGER + a + f * 3 + k - 1, m);
      }
    }
    this.update(skel);
  }

  /** the bones, from the pelvis as it stands and the arms as they are posed */
  update(skel: Skeleton) {
    const local: Q[] = new Array(NUB).fill(ID);
    const qp: Q = [skel.q[0], skel.q[1], skel.q[2], skel.q[3]];
    // the trunk rights itself over a pelvis that tips: a share of the way at each of its joints
    const back = qconj(qp), u = this.upright;
    local[UB.SPINE] = qslerp(ID, back, 0.32 * u);
    local[UB.CHEST] = qslerp(ID, back, 0.30 * u);
    local[UB.NECK] = qslerp(ID, back, 0.20 * u);
    local[UB.HEAD] = qslerp(ID, back, 0.18 * u);
    const back_: V3 = [-ARM_P[0], -ARM_P[1], -ARM_P[2]], palm_: V3 = [-ARM_F[0], -ARM_F[1], -ARM_F[2]];
    for (let s = 0; s < 2; s++) {
      const a = s * ARM_BONES, p = this.arm[s];
      const side = (q: Q) => (s ? mirrorQ(q) : q);
      // (an arm that hangs lower takes its shoulder down a little with it)
      local[UB.CLAV + a] = side(qz(-0.2 * p.down));
      local[UB.UPPER + a] = side(qmul(qmul(qx(-p.fwd), qz(-0.8 * p.down)), axisQ(ARM_A, p.twist)));
      local[UB.FORE + a] = side(axisQ(back_, p.elbow));
      local[UB.TWIST + a] = side(axisQ(ARM_A, p.turn));
      local[UB.HAND + a] = side(axisQ(palm_, p.wrist));
      for (let f = 0; f < 5; f++) for (let k = 0; k < 3; k++) {
        local[UB.FINGER + a + f * 3 + k] = side(axisQ(FINGERS[f].axis, (p.curl[f] ?? 0) * (f === 0 && k === 0 ? 0.3 : 1)));
      }
    }
    const { o, q, restO, parent } = this;
    o[0] = skel.o[0]; o[1] = skel.o[1]; o[2] = skel.o[2];
    q.set(qp, 0);
    for (let b = 1; b < NUB; b++) {
      const P = parent[b], qP: Q = [q[P * 4], q[P * 4 + 1], q[P * 4 + 2], q[P * 4 + 3]];
      const d = qrot(qP, [restO[b * 3] - restO[P * 3], restO[b * 3 + 1] - restO[P * 3 + 1], restO[b * 3 + 2] - restO[P * 3 + 2]]);
      o[b * 3] = o[P * 3] + d[0]; o[b * 3 + 1] = o[P * 3 + 1] + d[1]; o[b * 3 + 2] = o[P * 3 + 2] + d[2];
      q.set(qmul(qP, local[b]), b * 4);
    }
    // what the skinning takes: the turn of each bone and where it puts the origin
    const { dq, R, T } = this;
    for (let b = 0; b < NUB; b++) {
      const x = q[b * 4], y = q[b * 4 + 1], z = q[b * 4 + 2], w = q[b * 4 + 3], r = b * 9;
      R[r] = 1 - 2 * (y * y + z * z); R[r + 1] = 2 * (x * y - z * w); R[r + 2] = 2 * (x * z + y * w);
      R[r + 3] = 2 * (x * y + z * w); R[r + 4] = 1 - 2 * (x * x + z * z); R[r + 5] = 2 * (y * z - x * w);
      R[r + 6] = 2 * (x * z - y * w); R[r + 7] = 2 * (y * z + x * w); R[r + 8] = 1 - 2 * (x * x + y * y);
      const rx = restO[b * 3], ry = restO[b * 3 + 1], rz = restO[b * 3 + 2];
      const tx = o[b * 3] - (R[r] * rx + R[r + 1] * ry + R[r + 2] * rz);
      const ty = o[b * 3 + 1] - (R[r + 3] * rx + R[r + 4] * ry + R[r + 5] * rz);
      const tz = o[b * 3 + 2] - (R[r + 6] * rx + R[r + 7] * ry + R[r + 8] * rz);
      const d = b * 8;
      dq[d] = x; dq[d + 1] = y; dq[d + 2] = z; dq[d + 3] = w;
      dq[d + 4] = 0.5 * (tx * w + ty * z - tz * y);
      dq[d + 5] = 0.5 * (-tx * z + ty * w + tz * x);
      dq[d + 6] = 0.5 * (tx * y - ty * x + tz * w);
      dq[d + 7] = 0.5 * (-tx * x - ty * y - tz * z);
      T[b * 3] = tx; T[b * 3 + 1] = ty; T[b * 3 + 2] = tz;
    }
  }
}

// ---- whose a point is ------------------------------------------------------------
const ss = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };
const band = (a: number, b: number, x: number) => ss((x - a) / (b - a));
const PD = new Float64Array(7);
/** how far the arm's share reaches into the trunk and the trunk's into the arm, as a difference of their distances */
const ARM_BLEND = 0.032;
/** likewise a finger's and the palm's */
const FINGER_BLEND = 0.0045;
/** and one finger's and the next's, where they lie side by side */
const NEIGHBOUR_BLEND = 0.0012;
const FDIR = FINGERS.map((f) => [0, 1, 2].map((k) => {
  const a = f.joint[k], b = f.joint[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l];
}));

/** how much of a point at rest is the arm's, not the trunk's (0..1) */
export function armShare(px: number, y: number, z: number): number {
  const x = Math.abs(px);
  partDist(x, y, z, PD);
  return ss((PD[0] - PD[1] + ARM_BLEND) / (2 * ARM_BLEND));
}

/**
 * The bones a point at rest follows and how much each: up to four, written to idx and val at
 * place o. Returns how much of it is the arm's (see armShare).
 */
export function weigh(px: number, y: number, z: number, idx: Uint8Array, val: Float32Array, o: number): number {
  const x = Math.abs(px), a = px < 0 ? ARM_BONES : 0;
  const W = new Map<number, number>();
  const put = (b: number, w: number) => { if (w > 1e-4) W.set(b, (W.get(b) ?? 0) + w); };
  partDist(x, y, z, PD);
  const wa = ss((PD[0] - PD[1] + ARM_BLEND) / (2 * ARM_BLEND));
  if (wa < 1) {
    // the trunk: bands across it, one above the other; neck and head are cut off aslant,
    // lower in front (the pit of the throat, the chin) than behind
    const sp = band(H.top - 0.005, H.top + 0.065, y);
    const ch = band(UP.underbust - 0.035, UP.underbust + 0.055, y);
    const yn = y + 0.5 * (z + 0.02), mid = (UP.suprasternale + UP.cervicale) / 2;
    let nk = band(mid - 0.012, mid + 0.045, yn);
    // (not the tops of the shoulders, which are as high)
    nk *= 1 - band(0.050, 0.090, x) * (1 - band(UP.neckSide, UP.neckSide + 0.03, y));
    const hd = band(UP.chin - 0.008, UP.chin + 0.040, y + 0.45 * (z - 0.03));
    // the girdle of the shoulder goes a little with its collarbone
    const cl = 0.6 * band(0.06, 0.15, x) * band(UP.axilla + 0.02, UP.axilla + 0.07, y);
    const t = 1 - wa;
    put(UB.PELVIS, t * (1 - sp));
    put(UB.SPINE, t * sp * (1 - ch));
    put(UB.CHEST, t * ch * (1 - nk) * (1 - cl));
    put(UB.CLAV + a, t * ch * (1 - nk) * cl);
    put(UB.NECK, t * nk * (1 - hd));
    put(UB.HEAD, t * nk * hd);
  }
  if (wa > 0) {
    const s = JOINT.shoulder;
    const ta = (x - s[0]) * ARM_A[0] + (y - s[1]) * ARM_A[1] + (z - s[2]) * ARM_A[2];
    const e = band(UPPER_ARM - 0.038, UPPER_ARM + 0.038, ta);
    const tw = band(UPPER_ARM + 0.03, UPPER_ARM + FORE - 0.03, ta);
    const wr = band(UPPER_ARM + FORE - 0.020, UPPER_ARM + FORE + 0.014, ta);
    put(UB.UPPER + a, wa * (1 - e));
    put(UB.FORE + a, wa * e * (1 - tw));
    put(UB.TWIST + a, wa * e * tw * (1 - wr));
    if (wr > 0) {
      // the hand: each finger takes what is nearer to it than to the palm, and shares it out along
      // itself. Between two fingers a point is the nearer one's: the fingers curl each on its own,
      // and skin that followed a neighbour would be drawn out between them.
      let hand = wa * e * tw * wr, left = hand;
      for (let f = 0; f < 5 && left > 1e-4; f++) {
        if (PD[2 + f] > 0.02) continue;
        let other = 1e9;
        for (let g = 0; g < 5; g++) if (g !== f) other = Math.min(other, PD[2 + g]);
        const mine = ss((other - PD[2 + f] + NEIGHBOUR_BLEND) / (2 * NEIGHBOUR_BLEND));
        if (mine <= 0) continue;
        const F = FINGERS[f], D = FDIR[f];
        const along = (k: number, dir: number[]) => (x - F.joint[k][0]) * dir[0] + (y - F.joint[k][1]) * dir[1] + (z - F.joint[k][2]) * dir[2];
        const mid = (k: number) => { const u = D[k - 1], v = D[k], l = Math.hypot(u[0] + v[0], u[1] + v[1], u[2] + v[2]); return [(u[0] + v[0]) / l, (u[1] + v[1]) / l, (u[2] + v[2]) / l]; };
        const g = Math.min(left, hand * mine * ss((PD[1] - PD[2 + f] + FINGER_BLEND) / (2 * FINGER_BLEND)) * band(f === 0 ? -0.012 : -0.008, f === 0 ? 0.012 : 0.006, along(0, D[0])));
        if (g <= 0) continue;
        const b1 = band(-0.005, 0.005, along(1, mid(1))), b2 = band(-0.004, 0.004, along(2, mid(2)));
        const fb = UB.FINGER + a + f * 3;
        put(fb, g * (1 - b1));
        put(fb + 1, g * b1 * (1 - b2));
        put(fb + 2, g * b1 * b2);
        left -= g;
      }
      hand = left;
      put(UB.HAND + a, hand);
    }
  }
  // the four it follows most, made to add up to one
  const top = [...W.entries()].sort((p, q) => q[1] - p[1]).slice(0, 4);
  let sum = 0;
  for (const t of top) sum += t[1];
  for (let k = 0; k < 4; k++) {
    idx[o + k] = k < top.length ? top[k][0] : 0;
    val[o + k] = k < top.length ? top[k][1] / sum : 0;
  }
  return wa;
}

/** a mesh that is drawn at rest and moved by the bones above the waist */
export class Skinned {
  readonly n: number;
  rest: Float32Array;
  restN: Float32Array;
  pos: Float32Array;
  prevPos: Float32Array;
  nrm: Float32Array;
  indices: Uint32Array;
  wIdx: Uint8Array;
  wVal: Float32Array;
  /** how much of each vertex is the arm's */
  arm: Float32Array;
  /** the one bone a vertex follows, where it follows only one (-1: several) */
  private solo: Int8Array;

  constructor(net: NetMesh) {
    const n = this.n = net.n;
    this.rest = net.pos; this.restN = net.nrm; this.indices = net.indices;
    this.pos = new Float32Array(n * 3); this.prevPos = new Float32Array(n * 3); this.nrm = new Float32Array(n * 3);
    this.wIdx = net.bones?.wIdx ?? new Uint8Array(n * 4); this.wVal = net.bones?.wVal ?? new Float32Array(n * 4);
    this.arm = net.bones?.arm ?? new Float32Array(n);
    this.solo = new Int8Array(n);
    for (let v = 0; v < n; v++) {
      if (!net.bones) this.arm[v] = weigh(net.pos[v * 3], net.pos[v * 3 + 1], net.pos[v * 3 + 2], this.wIdx, this.wVal, v * 4);
      this.solo[v] = this.wVal[v * 4 + 1] > 0 ? -1 : this.wIdx[v * 4];
    }
  }

  /** where the vertices are for the bones as they stand (dual quaternions, as the legs are skinned) */
  skin(rig: UpperRig, first = false) {
    this.prevPos.set(this.pos);
    const { rest, restN, pos, nrm, wIdx, wVal, solo } = this;
    const dq = rig.dq, R = rig.R, T = rig.T;
    for (let v = 0; v < this.n; v++) {
      const o4 = v * 4, o3 = v * 3;
      const one = solo[v];
      if (one >= 0) {
        const o9 = one * 9, t3 = one * 3;
        const px = rest[o3], py = rest[o3 + 1], pz = rest[o3 + 2], nx = restN[o3], ny = restN[o3 + 1], nz = restN[o3 + 2];
        pos[o3] = R[o9] * px + R[o9 + 1] * py + R[o9 + 2] * pz + T[t3];
        pos[o3 + 1] = R[o9 + 3] * px + R[o9 + 4] * py + R[o9 + 5] * pz + T[t3 + 1];
        pos[o3 + 2] = R[o9 + 6] * px + R[o9 + 7] * py + R[o9 + 8] * pz + T[t3 + 2];
        nrm[o3] = R[o9] * nx + R[o9 + 1] * ny + R[o9 + 2] * nz;
        nrm[o3 + 1] = R[o9 + 3] * nx + R[o9 + 4] * ny + R[o9 + 5] * nz;
        nrm[o3 + 2] = R[o9 + 6] * nx + R[o9 + 7] * ny + R[o9 + 8] * nz;
        continue;
      }
      let r0 = 0, r1 = 0, r2 = 0, r3 = 0, d0 = 0, d1 = 0, d2 = 0, d3 = 0;
      let fx = 0, fy = 0, fz = 0, fw = 0, start = true;
      for (let k = 0; k < 4; k++) {
        let w = wVal[o4 + k];
        if (w <= 0) continue;
        const o = wIdx[o4 + k] * 8;
        if (start) { fx = dq[o]; fy = dq[o + 1]; fz = dq[o + 2]; fw = dq[o + 3]; start = false; }
        else if (fx * dq[o] + fy * dq[o + 1] + fz * dq[o + 2] + fw * dq[o + 3] < 0) w = -w;
        r0 += w * dq[o]; r1 += w * dq[o + 1]; r2 += w * dq[o + 2]; r3 += w * dq[o + 3];
        d0 += w * dq[o + 4]; d1 += w * dq[o + 5]; d2 += w * dq[o + 6]; d3 += w * dq[o + 7];
      }
      const il = 1 / Math.sqrt(r0 * r0 + r1 * r1 + r2 * r2 + r3 * r3);
      r0 *= il; r1 *= il; r2 *= il; r3 *= il; d0 *= il; d1 *= il; d2 *= il; d3 *= il;
      const tx = 2 * (-d3 * r0 + d0 * r3 - d1 * r2 + d2 * r1);
      const ty = 2 * (-d3 * r1 + d0 * r2 + d1 * r3 - d2 * r0);
      const tz = 2 * (-d3 * r2 - d0 * r1 + d1 * r0 + d2 * r3);
      let px = rest[o3], py = rest[o3 + 1], pz = rest[o3 + 2];
      let ax = r1 * pz - r2 * py + r3 * px, ay = r2 * px - r0 * pz + r3 * py, az = r0 * py - r1 * px + r3 * pz;
      pos[o3] = px + 2 * (r1 * az - r2 * ay) + tx;
      pos[o3 + 1] = py + 2 * (r2 * ax - r0 * az) + ty;
      pos[o3 + 2] = pz + 2 * (r0 * ay - r1 * ax) + tz;
      px = restN[o3]; py = restN[o3 + 1]; pz = restN[o3 + 2];
      ax = r1 * pz - r2 * py + r3 * px; ay = r2 * px - r0 * pz + r3 * py; az = r0 * py - r1 * px + r3 * pz;
      nrm[o3] = px + 2 * (r1 * az - r2 * ay);
      nrm[o3 + 1] = py + 2 * (r2 * ax - r0 * az);
      nrm[o3 + 2] = pz + 2 * (r0 * ay - r1 * ax);
    }
    if (first) this.prevPos.set(this.pos);
  }
}
