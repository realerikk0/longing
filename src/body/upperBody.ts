// The figure above the waist as it moves: bones, the skin's share in each, and the skinning.
//
// The shape at rest is upperShape.ts and its mesh surfaceNets.ts. Here it is hung on bones: the
// trunk in three lengths over the pelvis of skeleton.ts, neck and head, and per arm collarbone,
// upper arm, forearm (in two: the wrist end turns with the hand), hand and three bones a finger.
// What a vertex follows is told from where it lies at rest, by the same rules for the skin and
// for cloth worn on it: so the two move as one.

import { H, UP } from './figure';
import { upNeck } from './headModel';
import { HEAD } from './headShape';
import type { Skeleton, Q } from './skeleton';
import { qconj, qmul, qrot, qslerp, qx, qy, qz } from './skeleton';
import type { NetMesh } from './surfaceNets';
import { ARM_A, ARM_F, ARM_P, FINGERS, FORE, JOINT, UPPER_ARM, partDist, type V3 } from './upperShape';

const ss = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };

export const UB = {
  PELVIS: 0, SPINE: 1, CHEST: 2, NECK: 3, HEAD: 4,
  /** the first bone of the +X arm; the -X arm's are ARM_BONES further on */
  CLAV: 5, UPPER: 6, FORE: 7, TWIST: 8, HAND: 9, FINGER: 10,
} as const;
export const ARM_BONES = 5 + 15;
export const NUB = 5 + 2 * ARM_BONES;
/** the bones of the trunk and the head over the pelvis, and the two collarbones */
const TRUNK = [1, 2, 3, 4, 5, 5 + ARM_BONES];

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
  /** the shoulder let down, radians at the inner end of the collarbone: 0.031 is 4 mm at the shoulder */
  drop: number;
  /** each finger curled further than at rest, thumb first: radians at each of its joints */
  curl: number[];
}

/**
 * How the arms are carried when nothing is asked of them (side 0: the +X one, her left). The upper arm hangs some
 * 7 degrees off the plumb line, as close to the side of the chest as the sleeve allows; the elbow is a
 * little bent, and the forearm falls forward and a little outward beside the thigh, turned so that the back of
 * the hand looks out and forward. So the hands hang 10 and 17 mm clear of the skirt, just before its broadest
 * place, and no further apart than that asks for: 465 mm at their outer edges. The fingers are curled as they
 * are at rest.
 * The two arms are not each other's image, as they never are on one who stands at ease: the right shoulder
 * hangs 4 mm lower and its arm straighter, so that the hand hangs 8 mm lower and as much further back; and
 * it is turned further in, its fingers a little more curled.
 */
export function easyArm(side = 0): ArmPose {
  const d = Math.PI / 180;
  return side === 0
    ? { down: 34 * d, fwd: 3.2 * d, twist: 0.06, elbow: 19 * d, turn: 0.46, wrist: 3 * d, drop: 0, curl: [0, -0.02, 0, 0.01, 0.02] }
    : { down: 31.5 * d, fwd: 5 * d, twist: -0.12, elbow: 13.5 * d, turn: 0.60, wrist: 4 * d, drop: 0.031, curl: [0.03, 0.02, 0.04, 0.06, 0.07] };
}

/**
 * How far outward an arm that hangs goes as it swings back, radians. The shoulder blade lies aslant on the
 * ribs, so the plane an arm swings in is turned outward behind the body: here by 32 degrees, from 4.5 degrees
 * forward (BACK_OF) on. So the hand passes beside the skirt, which is widest there, and not through it.
 */
const BACK_OF = (4.5 * Math.PI) / 180, OUTWARD = 0.62, OUT_MOST = 0.20;
function outward(p: ArmPose): number {
  const back = BACK_OF - p.fwd;
  return OUT_MOST * Math.tanh((OUTWARD * 0.5 * (back + Math.hypot(back, 0.02))) / OUT_MOST) * ss(p.down / 0.4);
}

const axisQ = (a: V3, ang: number): Q => { const s = Math.sin(ang / 2); return [a[0] * s, a[1] * s, a[2] * s, Math.cos(ang / 2)]; };
/** a turn as its image in the mid-plane does it */
const mirrorQ = (q: Q): Q => [q[0], -q[1], -q[2], q[3]];
const ID: Q = [0, 0, 0, 1];

/** how the bones above the waist stand: the turn of each, row by row, where it puts the origin, and where its joint is */
export interface Stand { R: Float64Array; T: Float64Array; o: Float64Array }
const stand = (): Stand => ({ R: new Float64Array(NUB * 9), T: new Float64Array(NUB * 3), o: new Float64Array(NUB * 3) });

/** the bones above the waist: where their joints are and how they are turned */
export class UpperRig implements Stand {
  restO = new Float64Array(NUB * 3);
  o = new Float64Array(NUB * 3);
  q = new Float64Array(NUB * 4);
  arm: [ArmPose, ArmPose] = [easyArm(0), easyArm(1)];
  /** how much of the pelvis's tilt the trunk takes back, on its way up to the head (0: none, it leans as one) */
  upright = 0.85;
  /** how far the head is turned to the figure's left, up, and leaned to its right, radians: two fifths of it the neck does (carriage.ts) */
  look = [0, 0, 0];
  /** how far the chest is turned to the figure's left against the pelvis, radians: neck and head take it back, and look where they looked (carriage.ts) */
  turn = 0;
  /** where the breath is (0 out .. 1 in): the shoulders rise with it, 3 mm at their ends */
  breath = 0;
  /**
   * The arms let go: how the upper arm, the forearm, its wrist end and the hand of each are turned against what
   * they hang on (four turns an arm, the +X arm first), as what hangs them has left them (body/loose.ts), and how
   * much of that they take in place of what `arm` says (0 none .. 1 all of it). And the trunk let go: `trunk`, how
   * the loins, the chest, the neck, the head and the two collarbones are turned against what they hang on, of which
   * they take `whole` (nothing rights itself in a trunk that lies as it fell).
   */
  limp: { q: Float64Array; share: number; trunk?: Float64Array; whole?: number } | null = null;
  /** the bone each bone hangs on */
  private parent = new Int8Array(NUB);
  /** a pair of numbers per bone for the skinning: see Skinned */
  dq = new Float64Array(NUB * 8);
  R = new Float64Array(NUB * 9);
  T = new Float64Array(NUB * 3);
  /** as the step before the last left them, and as they were between the two */
  private was = stand();
  private mid = stand();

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

  /**
   * The bones as they were `at` of the way from the step before the last (0) to the last one (1).
   * A picture taken between two steps shows every vertex of the skin on the straight line between
   * where the two left it (present() in main.ts), and what goes with one bone alone, the eyes and
   * the hair, goes by this: it is on that line too, and stays with the skin.
   */
  between(at: number): Stand {
    if (at >= 1) return this;
    const { was, mid } = this;
    for (const k of ['R', 'T', 'o'] as const) { const a = was[k], b = this[k], m = mid[k]; for (let i = 0; i < m.length; i++) m[i] = a[i] + (b[i] - a[i]) * at; }
    return mid;
  }

  /** how each bone is turned against the one it hangs on, over a pelvis turned by qp */
  private locals(qp: Q): Q[] {
    const local: Q[] = new Array(NUB).fill(ID);
    // the trunk rights itself over a pelvis that tips: a share of the way at each of its joints
    const back = qconj(qp), u = this.upright;
    local[UB.SPINE] = qmul(qslerp(ID, back, 0.32 * u), qy(0.45 * this.turn));
    local[UB.CHEST] = qmul(qslerp(ID, back, 0.30 * u), qy(0.55 * this.turn));
    const looks = (share: number): Q => qmul(qmul(qy(share * this.look[0]), qx(-share * this.look[1])), qz(share * this.look[2]));
    local[UB.NECK] = qmul(qmul(qslerp(ID, back, 0.20 * u), qy(-0.4 * this.turn)), looks(0.4));
    local[UB.HEAD] = qmul(qmul(qslerp(ID, back, 0.18 * u), qy(-0.6 * this.turn)), looks(0.6));
    const back_: V3 = [-ARM_P[0], -ARM_P[1], -ARM_P[2]], palm_: V3 = [-ARM_F[0], -ARM_F[1], -ARM_F[2]];
    const limp = this.limp, whole = limp?.trunk ? limp.whole ?? 0 : 0;
    const lies = (b: number, i: number) => { const t = limp!.trunk!; local[b] = qslerp(local[b], [t[i * 4], t[i * 4 + 1], t[i * 4 + 2], t[i * 4 + 3]], whole); };
    if (whole > 0) for (let i = 0; i < 4; i++) lies(UB.SPINE + i, i);
    for (let s = 0; s < 2; s++) {
      const a = s * ARM_BONES, p = this.arm[s];
      const side = (q: Q) => (s ? mirrorQ(q) : q);
      // (an arm that hangs lower takes its shoulder down a little with it)
      local[UB.CLAV + a] = side(qz(-0.08 * p.down - p.drop + 0.020 * this.breath));
      if (whole > 0) lies(UB.CLAV + a, 4 + s);
      local[UB.UPPER + a] = side(qmul(qmul(qx(-p.fwd), qz(-0.92 * p.down + outward(p))), axisQ(ARM_A, p.twist)));
      local[UB.FORE + a] = side(axisQ(back_, p.elbow));
      local[UB.TWIST + a] = side(axisQ(ARM_A, p.turn));
      local[UB.HAND + a] = side(axisQ(palm_, p.wrist));
      // (an arm that is let go lies as what hangs it has left it)
      if (limp && limp.share > 0) for (let k = 0; k < 4; k++) {
        const b = UB.UPPER + a + k, o = (s * 4 + k) * 4;
        local[b] = qslerp(local[b], [limp.q[o], limp.q[o + 1], limp.q[o + 2], limp.q[o + 3]], limp.share);
      }
      for (let f = 0; f < 5; f++) for (let k = 0; k < 3; k++) {
        local[UB.FINGER + a + f * 3 + k] = side(axisQ(FINGERS[f].axis, (p.curl[f] ?? 0) * (f === 0 && k === 0 ? 0.3 : 1)));
      }
    }
    return local;
  }

  /** bone b hung on the one it hangs on, which has been hung already: where its joint comes to be and how it is turned */
  private hang(b: number, local: Q[], o: Float64Array, q: Float64Array) {
    const { restO, parent } = this;
    const P = parent[b], qP: Q = [q[P * 4], q[P * 4 + 1], q[P * 4 + 2], q[P * 4 + 3]];
    const d = qrot(qP, [restO[b * 3] - restO[P * 3], restO[b * 3 + 1] - restO[P * 3 + 1], restO[b * 3 + 2] - restO[P * 3 + 2]]);
    o[b * 3] = o[P * 3] + d[0]; o[b * 3 + 1] = o[P * 3 + 1] + d[1]; o[b * 3 + 2] = o[P * 3 + 2] + d[2];
    q.set(qmul(qP, local[b]), b * 4);
  }

  /**
   * Where the trunk, the head and the collarbones would stand over a pelvis whose joint is at `at` and that is
   * turned by qp: written to `o` and `q` (those bones only), and nothing of the rig changed. For what hangs the
   * arms on them before the rig itself is moved (body/loose.ts).
   */
  trunk(at: ArrayLike<number>, qp: Q, o: Float64Array, q: Float64Array) {
    const local = this.locals(qp);
    o[0] = at[0]; o[1] = at[1]; o[2] = at[2];
    q.set(qp, 0);
    for (const b of TRUNK) this.hang(b, local, o, q);
  }

  /** one step on: the bones, from the pelvis as it stands and the arms as they are posed */
  update(skel: Skeleton) {
    for (const k of ['R', 'T', 'o'] as const) this.was[k].set(this[k]);
    const qp: Q = [skel.q[0], skel.q[1], skel.q[2], skel.q[3]];
    const local = this.locals(qp);
    const { o, q, restO } = this;
    o[0] = skel.o[0]; o[1] = skel.o[1]; o[2] = skel.o[2];
    q.set(qp, 0);
    for (let b = 1; b < NUB; b++) this.hang(b, local, o, q);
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
const band = (a: number, b: number, x: number) => ss((x - a) / (b - a));
const PD = new Float64Array(7);
/** how far the arm's share reaches into the trunk and the trunk's into the arm, as a difference of their distances; and how much further in the armpit */
const ARM_BLEND = 0.032, PIT_BLEND = 0.046;
/** likewise a finger's and the palm's */
const FINGER_BLEND = 0.0045;
/** and one finger's and the next's, where they lie side by side */
const NEIGHBOUR_BLEND = 0.0012;
const FDIR = FINGERS.map((f) => [0, 1, 2].map((k) => {
  const a = f.joint[k], b = f.joint[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l];
}));

/**
 * How much of a point at rest is the arm's, not the trunk's (0..1), by the distances to the two in PD.
 * In the armpit the one goes over into the other on more than twice the way it does elsewhere: the arm
 * is let down by 31 degrees there onto the side of the chest, some 35 mm, and on a way no longer than
 * that the skin would turn over, and the arm would go into the chest instead of resting against it.
 */
function shareOf(x: number, y: number): number {
  const s = JOINT.shoulder, out = (x - s[0]) * ARM_P[0] + (y - s[1]) * ARM_P[1];
  const b = ARM_BLEND + PIT_BLEND * band(s[1] + 0.010, s[1] - 0.030, y) * band(0, -0.030, out);
  return ss((PD[0] - PD[1] + b) / (2 * b));
}

/** how much of a point at rest is the arm's, not the trunk's (0..1): what weigh() returns, without the bones */
export function armShare(px: number, y: number, z: number): number {
  const x = Math.abs(px);
  partDist(x, y, z, PD);
  return shareOf(x, y);
}

/** how much of what lies so far past the wrist (before it: negative) is the hand's, not the forearm's */
export const wristShare = (past: number): number => band(-0.020, 0.014, past);

/**
 * The bones a point at rest follows and how much each: up to four, written to idx and val at
 * place o. Returns how much of it is the arm's, not the trunk's (see shareOf).
 */
export function weigh(px: number, y: number, z: number, idx: Uint8Array, val: Float32Array, o: number): number {
  const x = Math.abs(px), a = px < 0 ? ARM_BONES : 0;
  const W = new Map<number, number>();
  const put = (b: number, w: number) => { if (w > 1e-4) W.set(b, (W.get(b) ?? 0) + w); };
  partDist(x, y, z, PD);
  const wa = shareOf(x, y);
  if (wa < 1) {
    // the trunk: bands across it, one above the other; neck and head are cut off aslant,
    // lower in front (the pit of the throat, the chin) than behind
    const sp = band(H.top - 0.005, H.top + 0.065, y);
    const ch = band(UP.underbust - 0.035, UP.underbust + 0.055, y);
    // (aslant about the middle of the neck, which stands 10 mm before its joint: further back on a figure who carries it so)
    const yn = y + 0.5 * (z - JOINT.neck[2] - 0.010), mid = (UP.suprasternale + UP.cervicale) / 2;
    let nk = band(mid - 0.012, mid + 0.045, yn);
    // (not the tops of the shoulders, which are as high)
    nk *= 1 - band(0.050, 0.090, x) * (1 - band(UP.neckSide, UP.neckSide + 0.03, y));
    // (the head is one piece from the line of the jaw up: what bends lies below it, across the way the neck leans)
    const hd = band(-0.024, 0.014, upNeck((y - HEAD.y0) / HEAD.s, HEAD.deep(y, z)));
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
    const wr = wristShare(ta - UPPER_ARM - FORE);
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

/** a mesh with the bones its vertices follow: those it brings with it, or else those weigh() says */
export function withBones(net: NetMesh): NetMesh & { bones: NonNullable<NetMesh['bones']> } {
  if (net.bones) return { ...net, bones: net.bones };
  const { n, pos } = net, bones = { wIdx: new Uint8Array(n * 4), wVal: new Float32Array(n * 4), arm: new Float32Array(n) };
  for (let v = 0; v < n; v++) bones.arm[v] = weigh(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], bones.wIdx, bones.wVal, v * 4);
  return { ...net, bones };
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
    ({ wIdx: this.wIdx, wVal: this.wVal, arm: this.arm } = withBones(net).bones);
    this.solo = new Int8Array(n);
    for (let v = 0; v < n; v++) this.solo[v] = this.wVal[v * 4 + 1] > 0 ? -1 : this.wIdx[v * 4];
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
