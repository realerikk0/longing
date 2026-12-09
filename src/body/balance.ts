import type { BodyMesh } from './bodyMesh';
import { B, DIM, KNUCKLES, aheadOfKnuckles } from './sdf';
import {
  hipQuat, legBones, legFK, pelvisQuat, qconj, qmul, qrot, qslerp, qx, qy, restJoint,
  type LegPose, type Q, type Skeleton,
} from './skeleton';

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const wrapPi = (a: number) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a <= -Math.PI) a += Math.PI * 2;
  return a;
};

/** follows where it is sent like a weight on a damped spring */
class Lag {
  x = 0;
  v = 0;
  step(to: number, w: number, zeta: number, dt: number) {
    // (two half steps: the stiffest of them turns a third of a radian in a whole one)
    const h = dt / 2;
    for (let i = 0; i < 2; i++) {
      this.v += (w * w * (to - this.x) - 2 * zeta * w * this.v) * h;
      this.x += this.v * h;
    }
  }
  /** at rest where it was sent */
  settle(to: number): boolean {
    if (Math.abs(to - this.x) > 2e-6 || Math.abs(this.v) > 2e-5) return false;
    this.x = to; this.v = 0;
    return true;
  }
}

/** as far as the toes bend up */
const TOE_MAX = 1.1;
/** no part of a foot is further from its ankle than this */
const FOOT_REACH = 0.215;
/** what counts as on the floor and not in it (m) */
const TOUCH = 1e-7;

/**
 * Of a cloud of points, those that can be the lowest of it, however it is turned: the lowest in
 * each of many directions spread over the sphere. (For something as round as the toes; of a
 * thing with flat sides this would leave out points that matter.)
 */
function lowPoints(pts: number[], dirs = 1200): number[] {
  const n = pts.length / 3, keep = new Uint8Array(n);
  for (let k = 0; k < dirs; k++) {
    const y = 1 - (2 * (k + 0.5)) / dirs, r = Math.sqrt(1 - y * y), a = k * 2.399963229728653;
    const dx = r * Math.cos(a), dz = r * Math.sin(a);
    let best = 0, lo = Infinity;
    for (let i = 0; i < n; i++) {
      const h = dx * pts[i * 3] + y * pts[i * 3 + 1] + dz * pts[i * 3 + 2];
      if (h < lo) { lo = h; best = i; }
    }
    keep[best] = 1;
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]);
  return out;
}

/**
 * Where f, below zero at 0 and not below it at `hi`, first is not: found from that side, so
 * that what is returned is never a place where it is below. To within `tol` of f.
 */
function crossing(f: (t: number) => number, f0: number, hi: number, f1: number, tol: number): number {
  let a = 0, fa = f0, b = hi, fb = f1, at = f1, last = 0;
  for (let i = 0; i < 16 && at > tol; i++) {
    const t = (a * fb - b * fa) / (fb - fa);
    const ft = f(t);
    // (the end that stays put twice running counts for half: else a bent f pins it there)
    if (ft >= 0) { b = t; fb = at = ft; if (last > 0) fa *= 0.5; last = 1; }
    else { a = t; fa = ft; if (last < 0) fb *= 0.5; last = -1; }
  }
  return b;
}
/**
 * The leg that brings its ankle to t, counted from its hip in the frame of the pelvis: how far
 * the knee bends and how the hip turns, for a thigh twisted as given. Of the two ways the hip can
 * do it, the one nearer to `near`. A place out of reach is pointed at with a straight leg.
 */
export function reachLeg(side: number, t: number[], twist: number, near: LegPose): { flex: number; abd: number; knee: number } {
  const [a, g] = legBones(side);
  const D2 = t[0] * t[0] + t[1] * t[1] + t[2] * t[2];
  // |a + Rx(k) g| = |t|
  const C = a[1] * g[1] + a[2] * g[2], S = a[2] * g[1] - a[1] * g[2];
  const M = Math.hypot(C, S), ph = Math.atan2(S, C);
  const rhs = (D2 - (a[0] * a[0] + a[1] * a[1] + a[2] * a[2]) - (g[0] * g[0] + g[1] * g[1] + g[2] * g[2]) - 2 * a[0] * g[0]) / 2;
  const knee = Math.max(0, ph + Math.acos(clamp(rhs / M, -1, 1)));
  const ck = Math.cos(knee), sk = Math.sin(knee);
  const q = [a[0] + g[0], a[1] + g[1] * ck - g[2] * sk, a[2] + g[1] * sk + g[2] * ck];
  // Rx(-flex) Rz(beta) Ry(tw) q = t
  const sg = side === 0 ? 1 : -1, tw = twist * sg;
  const ct = Math.cos(tw), st = Math.sin(tw);
  const x1 = q[0] * ct + q[2] * st, z1 = -q[0] * st + q[2] * ct;
  const A = Math.hypot(x1, q[1]) || 1e-9, p0 = Math.atan2(q[1], x1);
  const ql = Math.hypot(q[0], q[1], q[2]), tl = Math.sqrt(D2) || 1e-9;
  const ac = Math.acos(clamp((t[0] * ql) / (tl * A), -1, 1));
  const want = near.abd * sg;
  const b1 = wrapPi(ac - p0), b2 = wrapPi(-ac - p0);
  const beta = Math.abs(b1 - want) <= Math.abs(b2 - want) ? b1 : b2;
  const y2 = x1 * Math.sin(beta) + q[1] * Math.cos(beta);
  const flex = wrapPi(Math.atan2(z1, y2) - Math.atan2(t[2], t[1]));
  return { flex, abd: beta * sg, knee };
}

/** the hand on the tights: the bone under it, where on the body it holds, and how far it has pulled the knit from there */
export interface Pull {
  bone: number;
  at: number[];
  by: number[];
}

/**
 * What stands the figure on its feet. The pose says how the legs are bent, counted from the
 * pelvis; this says where the pelvis is and what the floor makes of the feet.
 *
 * - A foot that the pose leaves on the floor stands there: flat, and where it stood, whatever
 *   the pelvis does over it.
 * - When a foot is lifted the weight goes over the other one: the pelvis moves across, the
 *   hip of the lifted leg rides up, and a leg held out is leaned away from.
 * - No foot goes through the floor. A foot that comes down on it turns flat as it lands, toes
 *   or heel first, and the toes bend at their knuckles while the heel is still up.
 * - Pulled by its tights the figure gives: it sways after the pull, the knee of a standing leg
 *   comes forward, a lifted leg swings.
 * - Standing, it is never quite still.
 */
export class Balance {
  pull: Pull | null = null;
  /** how much the figure stirs while it stands: 0 stock-still .. 1 */
  alive = 1;
  /** nothing has moved in the last step */
  still = false;
  /** how much of the weight each leg carries: 0 lifted .. 1 standing */
  readonly support = [1, 1];
  /** height of the floor: where the soles are at rest */
  readonly floor: number;
  /** the +X foot behind the fold of its toes, from the ankle: what of it can come to the floor */
  private sole: Float32Array;
  /**
   * Its toes, and the fold they bend in: per point where it is from the line of the knuckles,
   * that turned a quarter round the line, how far along the line it is, and its share of the bend.
   * Those with a full share come first: `whole` numbers of them.
   */
  private toe: Float32Array;
  private whole: number;
  /** the line of the knuckles from the ankle */
  private knuckle: number[];
  /** how high over the floor the ankle of a flat foot is */
  private need0: number;
  private lag = { x: new Lag(), y: new Lag(), z: new Lag(), roll: new Lag(), yaw: new Lag(), pitch: new Lag() };
  private give = [new Lag(), new Lag(), new Lag()];
  /** what the hand holds, kept while the give of it dies away */
  private held = { side: -1, kind: 0, local: [0, 0, 0], up: 1, along: 1 };
  private clock = 0;
  private last = new Float64Array(6 + 2 * 5 + 2 * 4 + 2);

  constructor(private skel: Skeleton, body: BodyMesh) {
    const R = body.rest, ar = restJoint(B.FOOT_L);
    const K = KNUCKLES, d = K.dir;
    const pts: number[] = [], toes: number[] = [], fold: number[] = [];
    for (let v = 0; v < body.n; v++) {
      if (body.sideOf[v] !== 0 || R[v * 3 + 1] > 0.045 || body.boneOf(v) !== B.FOOT_L) continue;
      // (the share of the bend a vertex of the skin has: BodyMesh.buildToes)
      const t = clamp((aheadOfKnuckles(R[v * 3], R[v * 3 + 2]) + 0.012) / 0.024, 0, 1), share = t * t * (3 - 2 * t);
      if (share <= 0) pts.push(R[v * 3] - ar[0], R[v * 3 + 1] - ar[1], R[v * 3 + 2] - ar[2]);
      else if (share >= 1) toes.push(R[v * 3] - K.at[0], R[v * 3 + 1] - K.at[1], R[v * 3 + 2] - K.at[2]);
      else if (R[v * 3 + 1] < 0.012) fold.push(R[v * 3] - K.at[0], R[v * 3 + 1] - K.at[1], R[v * 3 + 2] - K.at[2], share);
    }
    this.sole = new Float32Array(pts);
    const low = lowPoints(toes);
    this.whole = low.length / 3;
    const T = this.toe = new Float32Array((this.whole + fold.length / 4) * 8);
    const put = (i: number, x: number, y: number, z: number, share: number) => {
      T[i] = x; T[i + 1] = y; T[i + 2] = z;
      T[i + 3] = d[1] * z - d[2] * y; T[i + 4] = d[2] * x - d[0] * z; T[i + 5] = d[0] * y - d[1] * x;
      T[i + 6] = d[0] * x + d[1] * y + d[2] * z;
      T[i + 7] = share;
    };
    for (let i = 0; i < this.whole; i++) put(i * 8, low[i * 3], low[i * 3 + 1], low[i * 3 + 2], 1);
    for (let i = 0; i < fold.length; i += 4) put(this.whole * 8 + i * 2, fold[i], fold[i + 1], fold[i + 2], fold[i + 3]);
    this.knuckle = [K.at[0] - ar[0], K.at[1] - ar[1], K.at[2] - ar[2]];
    const flat: Q = [0, 0, 0, 1];
    this.need0 = Math.max(this.need(0, flat), -this.lowToes(0, flat, 0));
    this.floor = ar[1] - this.need0;
  }

  /** how high over the floor the ankle of a foot turned by q must be for its sole to clear it */
  private need(side: number, q: Q): number {
    const [x, y, z, w] = q;
    const m = side === 0 ? 1 : -1;
    const rx = 2 * (x * y + z * w) * m, ry = 1 - 2 * (x * x + z * z), rz = 2 * (y * z - x * w);
    const P = this.sole;
    let lo = 0;
    for (let i = 0; i < P.length; i += 3) {
      const h = rx * P[i] + ry * P[i + 1] + rz * P[i + 2];
      if (h < lo) lo = h;
    }
    return -lo;
  }

  /**
   * How low the toes of a foot turned by q come, bent up by `bend`, counted from its ankle
   * (negative: below it). As the skin has it: BodyMesh.bendToes.
   */
  private lowToes(side: number, q: Q, bend: number): number {
    const [x, y, z, w] = q;
    const m = side === 0 ? 1 : -1;
    const rx = 2 * (x * y + z * w) * m, ry = 1 - 2 * (x * x + z * z), rz = 2 * (y * z - x * w);
    const d = KNUCKLES.dir, k = this.knuckle, T = this.toe;
    const hd = rx * d[0] + ry * d[1] + rz * d[2];
    let lo = Infinity;
    let c = Math.cos(bend), sn = -Math.sin(bend);
    const full = this.whole * 8;
    for (let i = 0; i < full; i += 8) {
      const h = c * (rx * T[i] + ry * T[i + 1] + rz * T[i + 2]) + sn * (rx * T[i + 3] + ry * T[i + 4] + rz * T[i + 5]) + (1 - c) * T[i + 6] * hd;
      if (h < lo) lo = h;
    }
    for (let i = full; i < T.length; i += 8) {
      const th = bend * T[i + 7];
      c = Math.cos(th); sn = -Math.sin(th);
      const h = c * (rx * T[i] + ry * T[i + 1] + rz * T[i + 2]) + sn * (rx * T[i + 3] + ry * T[i + 4] + rz * T[i + 5]) + (1 - c) * T[i + 6] * hd;
      if (h < lo) lo = h;
    }
    return rx * k[0] + ry * k[1] + rz * k[2] + lo;
  }

  update(dt: number) {
    const sk = this.skel, pose = sk.pose, w = this.support;
    // the legs as posed, under a pelvis at rest
    const nom = [legFK(0, pose[0]), legFK(1, pose[1])];
    for (let s = 0; s < 2; s++) w[s] = 1 - smooth(0.004, 0.022, nom[s].ankle[1] - DIM.ANKLE[1]);

    // ---- where the weight wants the pelvis
    let tx = 0, ty = 0, tz = 0, roll = 0, yaw = 0, pitch = 0;
    for (let s = 0; s < 2; s++) {
      // (off the floor, while the other leg stands)
      const free = (1 - w[s]) * w[1 - s];
      if (free <= 0) continue;
      const sg = s === 0 ? 1 : -1;
      const kr = restJoint(2 + s * 3), ar = restJoint(3 + s * 3), k = nom[s].knee, a = nom[s].ankle;
      // over the foot that stands; and further from a leg held out, by where its own weight hangs
      tx -= sg * 0.03 * free + 0.14 * free * (0.5 * (k[0] - kr[0]) + 0.5 * (a[0] - ar[0]));
      tz -= 0.14 * free * (0.5 * (k[2] - kr[2]) + 0.5 * (a[2] - ar[2]));
      // the hip of the lifted leg rides up, the more the higher its knee
      roll += sg * free * (0.012 + 0.04 * smooth(0, 0.25, k[1] - kr[1]));
      // a thigh brought far up tips the pelvis back under it, and a leg swung forward takes its side along
      pitch -= free * 0.06 * smooth(0.3, 1.6, pose[s].flex);
      yaw -= sg * free * 0.2 * clamp(k[2] - kr[2], -0.3, 0.3);
    }
    tx = clamp(tx, -0.048, 0.048);
    tz = clamp(tz, -0.03, 0.03);
    // standing, it is never quite still: it sways a little and breathes
    this.clock += dt;
    const al = this.alive * Math.min(1, w[0] + w[1]), t = this.clock;
    if (al > 0) {
      tx += al * 0.0015 * Math.sin(t * 1.57);
      tz += al * 0.0008 * Math.sin(t * 1.19 + 1.3);
      // (a breath is the trunk tipping a little over the hips: up and down would pump the knees)
      pitch += al * 0.0022 * Math.sin(t * 1.73);
    }
    const L = this.lag;
    L.x.step(tx, 9, 1, dt); L.y.step(ty, 9, 1, dt); L.z.step(tz, 9, 1, dt);
    L.roll.step(roll, 9, 1, dt); L.yaw.step(yaw, 9, 1, dt); L.pitch.step(pitch, 9, 1, dt);
    let settled = L.x.settle(tx) && L.y.settle(ty) && L.z.settle(tz) && L.roll.settle(roll) && L.yaw.settle(yaw) && L.pitch.settle(pitch);
    if (al > 0) settled = false;

    // ---- the pull of a hand on the tights: the figure gives, quickly, and comes back slowly
    const gv = this.give, hd = this.held;
    let gx = 0, gy = 0, gz = 0;
    if (this.pull) {
      const p = this.pull, len = Math.hypot(p.by[0], p.by[1], p.by[2]);
      if (len > 1e-5) {
        const d = (0.05 * (1 - Math.exp(-len / 0.06))) / len;
        gx = p.by[0] * d; gy = p.by[1] * d; gz = p.by[2] * d;
      }
      const bone = p.bone;
      hd.side = bone === 0 ? -1 : bone >= 4 ? 1 : 0;
      hd.kind = bone === 0 ? 0 : (bone - 1) % 3;
      // (a foot is held by its shin)
      const lb = bone === 0 ? 0 : hd.kind === 2 ? bone - 1 : bone;
      hd.local = sk.toLocal(lb, p.at);
      const hipY = DIM.HIP[1], kneeY = DIM.KNEE[1], ankY = DIM.ANKLE[1];
      hd.up = clamp((p.at[1] - ankY) / (hipY - ankY), 0.3, 1);
      hd.along = hd.kind === 0 ? clamp((hipY - p.at[1]) / (hipY - kneeY), 0.3, 1) : clamp((p.at[1] - ankY) / (kneeY - ankY), 0.3, 1);
    }
    const wg = gx * gx + gy * gy + gz * gz > gv[0].x * gv[0].x + gv[1].x * gv[1].x + gv[2].x * gv[2].x ? 18 : 9;
    gv[0].step(gx, wg, 0.9, dt); gv[1].step(gy, wg, 0.9, dt); gv[2].step(gz, wg, 0.9, dt);
    if (!(gv[0].settle(gx) && gv[1].settle(gy) && gv[2].settle(gz))) settled = false;
    const P = sk.pelvis;
    P.x = L.x.x; P.z = L.z.x; P.roll = L.roll.x; P.yaw = L.yaw.x; P.pitch = L.pitch.x;
    // how much shorter than straight each leg is to stand: a straight leg is a locked one, and the
    // least slack lets its knee come well forward (a millimetre of it, two centimetres)
    const slack = [0, 0];
    if (al > 0) for (let s = 0; s < 2; s++) slack[s] = al * 2.5e-5 * (0.5 - 0.5 * Math.cos(t * 1.73 + s * 2.1));
    const swing = [0, 0, 0];
    const gl = Math.hypot(gv[0].x, gv[1].x, gv[2].x);
    if (gl > 1e-6) {
      // how much of it the floor takes: the leg that is held stands, or the trunk is held and either does
      const ws = hd.side < 0 ? Math.max(w[0], w[1]) : w[hd.side];
      if (ws > 0) {
        // the whole figure sways after the pull over its feet,
        const k = (0.75 * ws) / (hd.side < 0 ? 1 : hd.up);
        P.x += clamp(gv[0].x * k, -0.04, 0.04);
        P.z += clamp(gv[2].x * k, -0.04, 0.04);
        // and a knee pulled forward gives that way: for which the leg must stand that much shorter
        if (hd.side >= 0) {
          const [a, g] = legBones(hd.side);
          const f = Math.min(0.045, (0.25 * Math.max(0, gv[2].x)) / hd.along) * ws;
          slack[hd.side] += (f * f * (1 / Math.hypot(a[0], a[1], a[2]) + 1 / Math.hypot(g[0], g[1], g[2]))) / 2;
        }
      }
      if (hd.side >= 0 && ws < 1) this.swing(hd, [gv[0].x * (1 - ws), gv[1].x * (1 - ws), gv[2].x * (1 - ws)], swing);
    }

    // ---- no leg that stands is longer than it is. Standing on both, the pelvis settles on them:
    // it comes down and tips until each leg is as long as it is to be, so that swaying over
    // straight legs does not pump the knees. On one, it comes down over that one.
    const ankY = this.floor + this.need0;
    const far = [0, 0];
    for (let s = 0; s < 2; s++) {
      const [a, g] = legBones(s);
      far[s] = Math.hypot(a[0] + g[0], a[1] + g[1], a[2] + g[2]) - 2e-5 - slack[s];
    }
    const roll0 = P.roll;
    const long = (s: number, y: number, tip: number) => {
      P.y = y; P.roll = roll0 + tip;
      const hip = sk.hipAt(s, P, pelvisQuat(P)), na = nom[s].ankle;
      return Math.hypot(hip[0] - na[0], hip[1] - ankY, hip[2] - na[2]) - far[s];
    };
    const both = Math.min(w[0], w[1]);
    const py = L.y.x;
    let tip = 0;
    if (both > 0) {
      let y = py;
      for (let it = 0; it < 3; it++) {
        const e = 1e-5, r0 = long(0, y, tip), r1 = long(1, y, tip);
        const a0 = (long(0, y + e, tip) - r0) / e, b0 = (long(0, y, tip + e) - r0) / e;
        const a1 = (long(1, y + e, tip) - r1) / e, b1 = (long(1, y, tip + e) - r1) / e;
        const det = a0 * b1 - a1 * b0;
        if (Math.abs(det) < 1e-9) break;
        y -= (r0 * b1 - r1 * b0) / det;
        tip -= (a0 * r1 - a1 * r0) / det;
      }
      tip = clamp(tip, -0.08, 0.08) * both;
    }
    P.roll = roll0 + tip;
    // It rides on the legs that stand, as high as the shorter of them lets it: a leg that
    // carries weight is a straight one. (A leg on its way off the floor lets go of it by and by.)
    const qp = pelvisQuat(P);
    let ride = 1e9;
    P.y = 0;
    for (let s = 0; s < 2; s++) {
      if (w[s] <= 0) continue;
      const hip = sk.hipAt(s, P, qp);
      const dx = hip[0] - nom[s].ankle[0], dz = hip[2] - nom[s].ankle[2];
      const h2 = far[s] * far[s] - dx * dx - dz * dz;
      if (h2 > 0) ride = Math.min(ride, ankY + Math.sqrt(h2) - hip[1] + (1 - w[s]) * 0.05);
    }
    P.y = ride < 1e8 ? py + (ride - py) * Math.max(w[0], w[1]) : py;

    // ---- the legs
    for (let s = 0; s < 2; s++) {
      const p = pose[s], [a, g] = legBones(s);
      const hip = sk.hipAt(s, P, qp);
      const ang: LegPose = { flex: p.flex, abd: p.abd, twist: p.twist, knee: p.knee, ankle: p.ankle };
      if (s === hd.side) { ang.flex += swing[0]; ang.abd += swing[1]; ang.knee = Math.max(0, ang.knee + swing[2]); }
      // as posed, hung from the pelvis where it is now
      const qT = qmul(qp, hipQuat(s, ang)), qS = qmul(qT, qx(ang.knee));
      const k = qrot(qT, a), n = qrot(qS, g);
      const A = [hip[0] + k[0] + n[0], hip[1] + k[1] + n[1], hip[2] + k[2] + n[2]];
      let qF = qmul(qS, qx(ang.ankle));
      let solve = false;
      if (w[s] > 0) {
        // on the floor: flat, where the pose puts the foot, turned as the pose turns it
        const f = qrot(nom[s].qFoot, [0, 0, 1]);
        const ws = w[s], na = nom[s].ankle;
        A[0] += (na[0] - A[0]) * ws; A[1] += (ankY - A[1]) * ws; A[2] += (na[2] - A[2]) * ws;
        qF = qslerp(qF, qy(Math.atan2(f[0], f[2])), ws);
        solve = true;
      }
      // The floor. A foot that comes down on its toes bends them up, until they lie on it; one
      // that would still go into it turns toward lying flat, no further than it must.
      let bend = 0;
      const h = A[1] - this.floor;
      if (h < FOOT_REACH) {
        const f = qrot(qF, [0, 0, 1]);
        const flat = qy(Math.atan2(f[0], f[2]));
        // as far as the toes bend for a foot turned by q: until they lie level
        const level = (q: Q) => clamp(Math.asin(clamp(-qrot(q, [0, 0, 1])[1], -1, 1)), 0, TOE_MAX);
        // how far clear of the floor it is then
        const clear = (q: Q) => h + Math.min(-this.need(s, q), this.lowToes(s, q, level(q)));
        if (h < this.need0) {
          A[1] = ankY;
          qF = flat;
          solve = true;
        } else {
          const c0 = clear(qF);
          if (c0 < -TOUCH) {
            const from = qF;
            qF = qslerp(from, flat, crossing((t) => clear(qslerp(from, flat, t)), c0, 1, clear(flat), 2e-5));
          }
          const q = qF, most = level(q);
          const toes = (b: number) => h + this.lowToes(s, q, b);
          const t0 = toes(0);
          if (t0 < -TOUCH && most > 0) bend = crossing(toes, t0, most, toes(most), 2e-5);
        }
      }
      sk.toes[s] = bend;
      sk.footQ[s] = qF;
      const out = sk.leg[s];
      out.twist = ang.twist; out.ankle = ang.ankle;
      if (solve) {
        const r = reachLeg(s, qrot(qconj(qp), [A[0] - hip[0], A[1] - hip[1], A[2] - hip[2]]), ang.twist, ang);
        out.flex = r.flex; out.abd = r.abd; out.knee = r.knee;
      } else {
        out.flex = ang.flex; out.abd = ang.abd; out.knee = ang.knee;
      }
    }

    // ---- has anything moved?
    const now = this.last;
    let moved = !settled, i = 0;
    const put = (v: number) => { if (Math.abs(now[i] - v) > 1e-7) moved = true; now[i++] = v; };
    put(P.x); put(P.y); put(P.z); put(P.roll); put(P.yaw); put(P.pitch);
    for (let s = 0; s < 2; s++) {
      const l = sk.leg[s], q = sk.footQ[s]!;
      put(l.flex); put(l.abd); put(l.twist); put(l.knee); put(l.ankle);
      put(q[0]); put(q[1]); put(q[2]); put(q[3]); put(sk.toes[s]);
    }
    this.still = !moved;
  }

  /**
   * A lifted leg that is pulled swings after the pull: the turns of its hip and knee that move
   * the place held by `by` (as near as they can, and no further than a leg lets itself be led).
   */
  private swing(hd: Balance['held'], by: number[], out: number[]) {
    const sk = this.skel, s = hd.side, p = sk.pose[s];
    const qp = pelvisQuat(sk.pelvis);
    const d = qrot(qconj(qp), by);
    const [a] = legBones(s);
    const at = (flex: number, abd: number, knee: number) => {
      const q = hipQuat(s, { flex, abd, twist: p.twist, knee, ankle: 0 });
      if (hd.kind === 0) return qrot(q, hd.local);
      const l = hd.local, c = Math.cos(knee), sn = Math.sin(knee);
      return qrot(q, [a[0] + l[0], a[1] + l[1] * c - l[2] * sn, a[2] + l[1] * sn + l[2] * c]);
    };
    const e = 1e-4, p0 = at(p.flex, p.abd, p.knee);
    const J = [at(p.flex + e, p.abd, p.knee), at(p.flex, p.abd + e, p.knee), at(p.flex, p.abd, p.knee + e)]
      .map((q) => [(q[0] - p0[0]) / e, (q[1] - p0[1]) / e, (q[2] - p0[2]) / e]);
    // least squares, damped: (JtJ + l2) x = Jt d
    const M: number[][] = [], r: number[] = [];
    for (let i = 0; i < 3; i++) {
      M.push([0, 1, 2].map((j) => J[i][0] * J[j][0] + J[i][1] * J[j][1] + J[i][2] * J[j][2] + (i === j ? 0.004 : 0)));
      r.push(J[i][0] * d[0] + J[i][1] * d[1] + J[i][2] * d[2]);
    }
    const det3 = (m: number[][]) =>
      m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const D = det3(M);
    for (let c = 0; c < 3; c++) {
      const Mc = M.map((row, i) => row.map((v, j) => (j === c ? r[i] : v)));
      out[c] = clamp(det3(Mc) / D, -0.25, 0.25);
    }
  }
}
