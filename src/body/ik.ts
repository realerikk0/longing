import { DIM } from './sdf';
import { LIMITS, clampPose, legFK, qconj, qrot, restJoint, zeroPose, type LegPose, type Q, type Skeleton } from './skeleton';
import { Lag } from './spring';
import { reachLeg } from './balance';

const wrapPi = (a: number) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a <= -Math.PI) a += Math.PI * 2;
  return a;
};

function segSegDist(p1: number[], q1: number[], p2: number[], q2: number[]): number {
  const d1 = [q1[0] - p1[0], q1[1] - p1[1], q1[2] - p1[2]];
  const d2 = [q2[0] - p2[0], q2[1] - p2[1], q2[2] - p2[2]];
  const r = [p1[0] - p2[0], p1[1] - p2[1], p1[2] - p2[2]];
  const a = d1[0] * d1[0] + d1[1] * d1[1] + d1[2] * d1[2];
  const e = d2[0] * d2[0] + d2[1] * d2[1] + d2[2] * d2[2];
  const f = d2[0] * r[0] + d2[1] * r[1] + d2[2] * r[2];
  const c = d1[0] * r[0] + d1[1] * r[1] + d1[2] * r[2];
  const b = d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2];
  const den = a * e - b * b;
  let s = den > 1e-12 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
  let t = (b * s + f) / e;
  if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
  else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
  return Math.hypot(
    p1[0] + d1[0] * s - p2[0] - d2[0] * t,
    p1[1] + d1[1] * s - p2[1] - d2[1] * t,
    p1[2] + d1[2] * s - p2[2] - d2[2] * t,
  );
}

function legsCollide(a: LegPose, b: LegPose): boolean {
  const A = legFK(0, a), Bq = legFK(1, b);
  const segA = [[A.hip, A.knee, 0.058], [A.knee, A.ankle, 0.04], [A.ankle, A.toe, 0.026]] as const;
  const segB = [[Bq.hip, Bq.knee, 0.058], [Bq.knee, Bq.ankle, 0.04], [Bq.ankle, Bq.toe, 0.026]] as const;
  for (const sa of segA) for (const sb of segB) {
    if (segSegDist(sa[0], sa[1], sb[0], sb[1]) < sa[2] + sb[2]) return true;
  }
  return false;
}

/** knee bend the drag solver stays under before it starts moving the target in depth */
const K_SOFT = 2.1;

interface Drag {
  side: number;
  kind: 'thigh' | 'shin';
  /** grab point in the thigh frame (thigh) or shin frame (shin / foot), relative to the joint */
  g: number[];
}

/**
 * How fast a joint follows what is asked of it (rad/s of its spring) and how it is damped: in
 * the hand it keeps up with the hand, by itself it takes its time and swings a little past.
 * The joints do not keep step: the hip leads, the knee comes after, the thigh turns last.
 */
const FOLLOW = {
  held: { hip: [34, 0.9], knee: [30, 0.85], twist: [18, 1] },
  free: { hip: [10, 0.8], knee: [11.5, 0.75], twist: [8, 1] },
  // (A step of the walk is asked for as a leg would make it: it keeps time with that, and hip
  // and knee keep step, or the foot would not come down where it went up.)
  walk: { hip: [17, 0.8], knee: [17, 0.8], twist: [8, 1] },
} as const;
// Limit the upward pull on the hip spring to about 40 degrees of lead. A
// sudden high target otherwise sweeps the straight thigh through the hem
// before the knee has time to bend. The final angle is unchanged.
const HIP_LEAD = 0.7;
/** the ankle, which nothing holds: looser than the rest */
const ANKLE = [14, 0.6] as const;
/** how far a foot points as it comes off the floor, and over what height it gets there (m) */
const POINT = 0.62, POINT_OVER = 0.04;
/**
 * How far down a foot can point (rad from level) with its ankle this high over where it stands
 * (m), before the tips of its toes are on the floor.
 */
const toesClear = (high: number) => {
  // (the pelvis leans over the leg that stands, and the hip of the other comes down a little: a centimetre and a half is kept for that)
  const h = Math.max(0, high - 0.016);
  return Math.min(1.3, 5.8 * h + 9 * h * h);
};
/** how much further it points over the place it stands in: there it turns on the ball of the foot, and the toes bend */
const TOES_BEND = 0.25;
/**
 * How far forward of where it stands the ankle of a foot is that has turned on its ball until
 * the ankle is this high (m). (As far as the toes bend: higher up the foot is off the floor.)
 */
const onBall = (high: number) => { const h = Math.min(0.045, Math.max(0, high)); return 0.65 * h + 5.5 * h * h; };
/**
 * What hangs from a joint and is not held swings by itself when the limb above it is thrown
 * about: the shin under the thigh, the foot on its ankle. How much of the throw it takes, how
 * fast it swings back (rad/s) and how it is damped, and as far as it goes (rad).
 */
const SHIN = { take: 0.3, w: 11, zeta: 0.42, most: 0.3 };
const FOOT = { take: 0.22, w: 13, zeta: 0.45, most: 0.3 };

/** how fast a foot is let down onto the floor: where it touches (m/s), and how much faster for each metre it is still up */
const LAND_SLOW = 0.04, LAND_RATE = 6;
/** how high over the floor a foot stays while it is still on its way across to where it is to stand (m) */
const LAND_OVER = 0.025;
/** under this a foot stands (m: Balance has the floor carry it); and how high it has come before it is free of the place it stood in */
const STANDS = 0.004, PEEL_OVER = 0.09;

/**
 * The walk on the spot: how many times a second a leg steps (if the feet come down in time for
 * it), and how far up its wave a leg starts to lift.
 */
const MARCH_HZ = 0.62, STEP_FROM = 0.3;

const JOINTS = ['flex', 'abd', 'twist', 'knee', 'ankle'] as const;
type Follow = Record<(typeof JOINTS)[number], Lag>;
const follow = (): Follow => ({ flex: new Lag(), abd: new Lag(), twist: new Lag(), knee: new Lag(), ankle: new Lag() });

/** pose targets, analytic IK for dragging, how the legs follow them, and the auto walk */
export class PoseController {
  /** what is asked of the legs. (Changed in place: Balance looks at it to know where the weight is about to go.) */
  readonly target: [LegPose, LegPose] = [zeroPose(), zeroPose()];
  marching = false;
  /** the legs are where they were asked to be, and nothing is moving them (as of the last update) */
  settled = false;
  private marchPhase = 0;
  private drag: Drag | null = null;
  /** where the hand last asked the grabbed point to be */
  private want: { world: number[]; toCam?: number[] } | null = null;
  /** the legs on their way to what is asked of them */
  private follow: [Follow, Follow] = [follow(), follow()];
  /** how far the shin and the foot of each leg have swung out of where they are held */
  private shin = [new Lag(), new Lag()];
  private foot = [new Lag(), new Lag()];
  /** where each ankle was a step ago and two steps ago (under a pelvis at rest); NaN: not yet known */
  private ankleAt = [new Float64Array(6).fill(NaN), new Float64Array(6).fill(NaN)];
  /** how high over where it stands each foot was a step ago, as the legs follow (m) */
  private liftWas = [0, 0];
  /** The planted foot that is waiting for the other one to land before it can lift. */
  private waiting = -1;
  /**
   * The place of each foot on the floor (under a pelvis at rest): where it last stood, or where
   * the step it is making puts it down (`steps`). `on`: it is still low over that place, or on
   * its way down to it; `near`: how nearly over it (0..1, as of the last update).
   */
  private stood = [{ on: false, steps: false, x: 0, z: 0, gain: 1, near: 0 }, { on: false, steps: false, x: 0, z: 0, gain: 1, near: 0 }];

  constructor(private skel: Skeleton) {}

  get dragging() {
    return this.drag !== null;
  }

  beginDrag(bone: number, world: number[]): boolean {
    if (bone === 0) return false;
    const side = bone >= 4 ? 1 : 0;
    const kind = (bone - 1) % 3; // 0 thigh, 1 shin, 2 foot
    const local = this.skel.toLocal(bone, world);
    if (kind === 0) {
      this.drag = { side, kind: 'thigh', g: local };
    } else if (kind === 1) {
      this.drag = { side, kind: 'shin', g: local };
    } else {
      // a foot is led by its shin (the floor may have turned the foot on its ankle)
      this.drag = { side, kind: 'shin', g: this.skel.toLocal(bone - 1, world) };
    }
    this.want = null;
    this.marching = false;
    // (whatever the legs were on their way to, they are asked to stay where they are)
    for (let s = 0; s < 2; s++) for (const k of JOINTS) this.target[s][k] = this.follow[s][k].x;
    return true;
  }

  /**
   * Move the grabbed point to `world`. `toCam` is the unit direction from that
   * point back along the pointer ray: the solver may slide the target along it,
   * so a foot dragged close to the hip comes forward instead of folding the
   * shin away behind the thigh, and it uses hip rotation to keep the bent leg
   * open toward the viewer.
   */
  dragTo(world: number[], toCam?: number[]) {
    const d = this.drag;
    if (!d) return;
    this.want = { world, toCam };
    const side = d.side;
    const sgn = side === 0 ? 1 : -1;
    const hip = restJoint(1 + side * 3), kneeR = restJoint(2 + side * 3);
    const pose = this.target[side];
    const a = [kneeR[0] - hip[0], kneeR[1] - hip[1], kneeR[2] - hip[2]];
    // The angles are counted from the pelvis, and the pelvis moves (see Balance): the place asked
    // for is taken from the hip where it is now, in the frame of the pelvis as it stands now.
    const sk = this.skel, hb = (1 + side * 3) * 3;
    const back = qconj([sk.q[0], sk.q[1], sk.q[2], sk.q[3]] as Q);
    const t = qrot(back, [world[0] - sk.o[hb], world[1] - sk.o[hb + 1], world[2] - sk.o[hb + 2]]) as number[];
    if (toCam) toCam = qrot(back, toCam);
    let dist = Math.hypot(t[0], t[1], t[2]) || 1e-6;
    let q: number[];
    if (d.kind === 'thigh') {
      q = d.g;
    } else {
      const g = d.g;
      const qk = (k: number) => {
        const c = Math.cos(k), s = Math.sin(k);
        return [a[0] + g[0], a[1] + g[1] * c - g[2] * s, a[2] + g[1] * s + g[2] * c];
      };
      // too close to the hip for a comfortable bend: bring the target toward the viewer
      if (toCam) {
        const v = qk(K_SOFT);
        const rmin = Math.hypot(v[0], v[1], v[2]);
        if (dist < rmin) {
          const b = t[0] * toCam[0] + t[1] * toCam[1] + t[2] * toCam[2];
          const s = -b + Math.sqrt(Math.max(0, b * b - (dist * dist - rmin * rmin)));
          t[0] += toCam[0] * s; t[1] += toCam[1] * s; t[2] += toCam[2] * s;
          dist = Math.hypot(t[0], t[1], t[2]) || 1e-6;
        }
      }
      // pick the knee angle whose reach matches the target distance
      let bestK = 0, bestE = 1e9;
      const N = 96;
      for (let i = 0; i <= N; i++) {
        const k = (LIMITS.knee[1] * i) / N;
        const v = qk(k);
        const e = Math.abs(Math.hypot(v[0], v[1], v[2]) - dist);
        if (e < bestE - 1e-9) { bestE = e; bestK = k; }
      }
      let lo = Math.max(0, bestK - LIMITS.knee[1] / N), hi = Math.min(LIMITS.knee[1], bestK + LIMITS.knee[1] / N);
      for (let it = 0; it < 18; it++) {
        const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
        const v1 = qk(m1), v2 = qk(m2);
        if (Math.abs(Math.hypot(v1[0], v1[1], v1[2]) - dist) < Math.abs(Math.hypot(v2[0], v2[1], v2[2]) - dist)) hi = m2;
        else lo = m1;
      }
      pose.knee = (lo + hi) / 2;
      q = qk(pose.knee);
    }

    const loB = sgn > 0 ? LIMITS.abd[0] : -LIMITS.abd[1];
    const hiB = sgn > 0 ? LIMITS.abd[1] : -LIMITS.abd[0];
    const curB = pose.abd * sgn;
    const ql = Math.hypot(q[0], q[1], q[2]);
    const ts = [(t[0] / dist) * ql, (t[1] / dist) * ql, (t[2] / dist) * ql];
    // hip rotation Rx(-flex) Rz(beta) Ry(tw) applied to a thigh-frame vector
    const rot = (v: number[], tw: number, beta: number, flex: number) => {
      const ct = Math.cos(tw), st = Math.sin(tw);
      const x1 = v[0] * ct + v[2] * st, z1 = -v[0] * st + v[2] * ct;
      const cb = Math.cos(beta), sb = Math.sin(beta);
      const x2 = x1 * cb - v[1] * sb, y2 = x1 * sb + v[1] * cb;
      const cf = Math.cos(flex), sf = Math.sin(flex);
      return [x2, y2 * cf + z1 * sf, -y2 * sf + z1 * cf];
    };
    // aim q at the target for a given twist; returns the clamped [beta, flex]
    const aim = (tw: number): [number, number] => {
      const ct = Math.cos(tw), st = Math.sin(tw);
      const qx = q[0] * ct + q[2] * st, qz = -q[0] * st + q[2] * ct;
      const A = Math.hypot(qx, q[1]) || 1e-9;
      const phi0 = Math.atan2(q[1], qx);
      const ac = Math.acos(Math.min(1, Math.max(-1, ts[0] / A)));
      let best = curB, bestCost = 1e9;
      for (const cand of [wrapPi(ac - phi0), wrapPi(-ac - phi0)]) {
        const viol = Math.max(0, loB - cand, cand - hiB);
        const cost = viol * 10 + Math.abs(cand - curB);
        if (cost < bestCost) { bestCost = cost; best = cand; }
      }
      const beta = Math.min(hiB, Math.max(loB, best));
      const y1 = qx * Math.sin(beta) + q[1] * Math.cos(beta);
      let flex = wrapPi(Math.atan2(qz, y1) - Math.atan2(ts[2], ts[1]));
      flex = Math.min(LIMITS.flex[1], Math.max(LIMITS.flex[0], flex));
      return [beta, flex];
    };

    let twist = pose.twist;
    if (d.kind === 'shin') {
      // how much the knee is bent decides how much the leg's facing matters
      const bend = Math.min(1, Math.max(0, (pose.knee - 0.35) / 1.1));
      let bestCost = 1e9;
      const NTW = 26;
      for (let i = 0; i <= NTW; i++) {
        const tw = LIMITS.twist[0] + ((LIMITS.twist[1] - LIMITS.twist[0]) * i) / NTW;
        const [beta, flex] = aim(tw * sgn);
        const G = rot(q, tw * sgn, beta, flex);
        let cost = 30 * Math.hypot(G[0] - t[0], G[1] - t[1], G[2] - t[2]);
        cost += (tw > 0 ? 0.3 : 0.9) * tw * tw + 0.25 * (tw - pose.twist) * (tw - pose.twist);
        if (toCam && bend > 0) {
          const K = rot(a, tw * sgn, beta, flex);
          const S = [G[0] - K[0], G[1] - K[1], G[2] - K[2]];
          const nx = K[1] * S[2] - K[2] * S[1], ny = K[2] * S[0] - K[0] * S[2], nz = K[0] * S[1] - K[1] * S[0];
          const nl = Math.hypot(nx, ny, nz) || 1e-9;
          const facing = Math.abs(nx * toCam[0] + ny * toCam[1] + nz * toCam[2]) / nl;
          const kl = Math.hypot(K[0], K[1], K[2]) || 1e-9, sl = Math.hypot(S[0], S[1], S[2]) || 1e-9;
          const thighToCam = (K[0] * toCam[0] + K[1] * toCam[1] + K[2] * toCam[2]) / kl;
          const shinAway = -(S[0] * toCam[0] + S[1] * toCam[1] + S[2] * toCam[2]) / sl;
          // edge-on legs overlap on screen; a shin running away behind the thigh disappears
          cost += bend * (0.3 * (1 - facing) + 0.7 * Math.max(0, thighToCam) * Math.max(0, shinAway));
        }
        if (cost < bestCost) { bestCost = cost; twist = tw; }
      }
    }
    const [beta, flex] = aim(twist * sgn);
    pose.twist = twist;
    pose.abd = beta * sgn;
    pose.flex = flex;
    clampPose(pose);

    // keep the legs from passing through each other
    const other = this.target[1 - side];
    for (let it = 0; it < 40; it++) {
      const hit = side === 0 ? legsCollide(pose, other) : legsCollide(other, pose);
      if (!hit || pose.abd >= LIMITS.abd[1]) break;
      pose.abd += 0.012;
    }
  }

  endDrag() {
    // Let go, a leg stays where it is, and only carries on as far as its own swing takes it:
    // it does not go on to where the hand was headed when the hand has gone.
    if (this.drag && this.waiting !== this.drag.side) {
      const s = this.drag.side, f = this.follow[s], t = this.target[s];
      for (const k of ['flex', 'abd', 'twist', 'knee'] as const) t[k] = f[k].x + 0.06 * f[k].v;
      clampPose(t);
    }
    this.drag = null;
    this.want = null;
  }

  /** which leg the hand has, and whether by its shin or foot (-1: none) */
  get held(): { side: number; shin: boolean } | null {
    return this.drag ? { side: this.drag.side, shin: this.drag.kind === 'shin' } : null;
  }

  reset() {
    this.marching = false;
    this.waiting = -1;
    for (let s = 0; s < 2; s++) Object.assign(this.target[s], zeroPose());
  }

  /** as she stands when nothing is asked of the legs, and at once: nothing of them is on its way anywhere */
  rest() {
    this.reset();
    this.drag = null;
    this.want = null;
    for (let s = 0; s < 2; s++) {
      for (const k of JOINTS) this.follow[s][k].set(0);
      this.shin[s].set(0);
      this.foot[s].set(0);
      this.ankleAt[s].fill(NaN);
      this.liftWas[s] = 0;
      Object.assign(this.stood[s], { on: false, steps: false, x: 0, z: 0, gain: 1, near: 0 });
      Object.assign(this.skel.pose[s], zeroPose());
    }
  }

  /** the walk on the spot: what it asks of the legs now */
  private march(dt: number) {
    // (a foot is up for less than half of the time: between two steps both are down)
    const up = (ph: number) => {
      const l = Math.max(0, (Math.sin(ph) - STEP_FROM) / (1 - STEP_FROM));
      return l * l * (3 - 2 * l);
    };
    // A foot is not taken off the floor before the other one stands on it: the step that is
    // about to be made waits for the foot that is still coming down, and the walk keeps the
    // time the legs can keep. (Asked for by the clock alone, the legs, which lag behind what is
    // asked of them and set their feet down slowly, would have both feet in the air.)
    let go = 1;
    for (let s = 0; s < 2; s++) {
      const ph = this.marchPhase + s * Math.PI;
      // (it waits from when nothing more is asked of the other leg than to stand, and no
      // longer once its own heel is on its way up)
      if (Math.cos(ph) <= 0 || up(ph) > 0.03 || up(ph + Math.PI) > 0) continue;
      const h = Math.min(1, Math.max(0, (this.liftWas[1 - s] - 0.003) / 0.025));
      go = Math.min(go, 1 - h * h * (3 - 2 * h));
    }
    this.marchPhase += dt * Math.PI * 2 * MARCH_HZ * Math.max(0.03, go);
    for (let s = 0; s < 2; s++) {
      const u = up(this.marchPhase + s * Math.PI), t = this.target[s];
      t.knee = 1.3 * u;
      // The thigh comes up with the knee, at first by half of what the knee bends: that takes
      // the heel up over the toes, which stay where they stood. (A knee that bent alone would
      // draw the foot back over the floor, a thigh that led would push it forward.) Higher up
      // the thigh gains on the knee and brings the foot forward under it; and the foot comes
      // down the way it went up, onto its toes, where it stood.
      t.flex = 0.85 * u * (0.74 + 0.26 * u);
      // (and a little out to the side, clear of the leg that stands)
      t.abd = 0.03 * u;
      t.twist = 0;
    }
  }

  update(dt: number) {
    // (the pelvis has moved since the hand last did: the grabbed point is brought back under it)
    if (this.drag && this.want) this.dragTo(this.want.world, this.want.toCam);
    if (this.marching && !this.drag) this.march(dt);
    // Only one leg can be held up. If the hand takes the standing leg, put the
    // other one down with the usual landing springs. Keep the new target even
    // if the hand lets go before the change of support is finished.
    this.waiting = -1;
    if (!this.marching) {
      const high = (s: number, p: LegPose) => legFK(s, p).ankle[1] > DIM.ANKLE[1] + STANDS;
      const up = [high(0, this.target[0]), high(1, this.target[1])];
      if (up[0] && up[1]) {
        const take = this.drag?.side ?? (this.liftWas[0] <= this.liftWas[1] ? 0 : 1);
        Object.assign(this.target[1 - take], zeroPose());
        up[1 - take] = false;
      }
      for (let s = 0; s < 2; s++) {
        if (up[s] && high(1 - s, this.skel.pose[1 - s])) this.waiting = s;
      }
    }
    let off = this.waiting < 0 ? 0 : 1;
    for (let s = 0; s < 2; s++) {
      if (s === this.waiting) continue;
      const f = this.follow[s], out = this.skel.pose[s];
      const held = this.drag?.side === s, walk = this.marching && !this.drag;
      // When changing support under the hand, land as promptly as in a step.
      const stepping = walk || this.waiting === 1 - s;
      const by = held ? FOLLOW.held : stepping ? FOLLOW.walk : FOLLOW.free;
      // (asked for more than a leg can do, it goes as far as it can)
      const t = this.target[s];
      clampPose(t);
      const aim = legFK(s, t).ankle, high = this.liftWas[s];
      // A foot points as it leaves the floor, and at once: the heel comes up first and the toes
      // are the last of it to leave, and the first to come down again.
      // (No further than its toes stay clear of the floor: a foot on its way down levels out
      // as it comes near, and its toes do not drag.)
      const st = this.stood[s];
      t.ankle = Math.max(LIMITS.ankle[0], Math.min(POINT * (1 - Math.exp(-Math.max(0, high) / POINT_OVER)), toesClear(high) + TOES_BEND * st.near - (f.knee.x - f.flex.x)));
      const was = f.flex.v;
      // By itself a leg does not snatch its foot off the floor: it sets off slowly while the
      // foot still stands, which gives the weight time to go over to the other one.
      const slow = held || aim[1] - DIM.ANKLE[1] < 0.012 ? 1 : 0.45 + 0.55 * Math.min(1, Math.max(0, high / 0.012));
      const flex = walk ? t.flex : Math.min(t.flex, f.flex.x + HIP_LEAD);
      f.flex.step(flex, by.hip[0] * slow, by.hip[1], dt);
      f.abd.step(t.abd, by.hip[0] * slow, by.hip[1], dt);
      f.knee.step(t.knee, by.knee[0] * slow, by.knee[1], dt);
      f.twist.step(t.twist, by.twist[0], by.twist[1], dt);
      f.ankle.step(t.ankle, ANKLE[0], ANKLE[1], dt);
      // (a joint that swings into its stop stops there)
      const p: LegPose = { flex: f.flex.x, abd: f.abd.x, twist: f.twist.x, knee: f.knee.x, ankle: f.ankle.x };
      clampPose(p);
      for (const k of JOINTS) {
        if (p[k] !== f[k].x) f[k].set(p[k]);
        off = Math.max(off, Math.abs(t[k] - f[k].x), Math.abs(f[k].v) * 0.2);
      }
      // Nor is a foot dropped onto the floor. It is brought over the place it is to stand in
      // and set down there: the nearer the floor, the slower it is let down, and hardly at all
      // while it is still on its way across. (In the hand it comes faster: the hand is not to
      // be left behind. So does a foot that steps: a step is put down, it is not laid down.)
      const at = legFK(s, p).ankle;
      let now = at[1] - DIM.ANKLE[1];
      if (high > 0.0005 && high > now) {
        // (what is left of the way across, as a height the foot keeps over the floor meanwhile)
        // (a foot that steps is brought over its place as it comes down: see below)
        const over = held || stepping ? 0 : LAND_OVER * Math.min(1, Math.hypot(at[0] - aim[0], at[2] - aim[2]) / 0.01);
        const most = (held ? 2.5 : stepping ? 2 : 1) * Math.max(0.2 * LAND_SLOW, LAND_SLOW * (1 - over / LAND_OVER) + LAND_RATE * (high - over)) * dt;
        if (high - now > most) {
          const hip = restJoint(1 + s * 3);
          const r = reachLeg(s, [at[0] - hip[0], DIM.ANKLE[1] + high - most - hip[1], at[2] - hip[2]], p.twist, p);
          p.flex = r.flex; p.abd = r.abd; p.knee = r.knee;
          clampPose(p);
          const held0 = now;
          now = legFK(s, p).ankle[1] - DIM.ANKLE[1];
          off = Math.max(off, now - held0);
        }
      }
      this.liftWas[s] = now;
      // And it comes off the floor where it stood: the heel goes up over the ball of the foot,
      // which stays where it was, and only higher up does the foot go the way the leg swings.
      // (Hip and knee, each going its own way to what is asked of it, would have the foot pushed
      // over the floor before it left it.) A foot that steps comes down the same way, onto the
      // place it is to stand in: it does not come in over the floor with its toes dragging.
      // Not in the hand, which takes a foot where it will.
      const asked = aim[1] - DIM.ANKLE[1] < STANDS;
      if (held) st.on = st.steps = false;
      else if (stepping) {
        // (the walk goes nowhere: every step comes down where the figure stands at rest. And a
        // foot it finds low over the floor somewhere else is not snatched to that place.)
        if (!st.on) st.gain = now < STANDS ? 1 : 0;
        st.on = st.steps = true;
        const rest = restJoint(3 + s * 3);
        st.x = rest[0]; st.z = rest[2];
      } else if (asked && now < STANDS) {
        // it stands: where the leg has it, once the leg has come to where the step put the foot
        if (st.steps && Math.hypot(at[0] - st.x, at[2] - st.z) < 0.0005) st.steps = false;
        if (!st.steps) { st.x = at[0]; st.z = at[2]; }
        if (!st.on) st.gain = 1;
        st.on = true;
      } else if (st.on && !asked && now > PEEL_OVER) st.on = st.steps = false;
      if (st.on && (st.steps || !asked)) {
        st.gain = Math.min(1, st.gain + 4 * dt);
        const l = Math.min(1, Math.max(0, (now - STANDS) / (PEEL_OVER - STANDS))), k = (1 - l * l * (3 - 2 * l)) * st.gain;
        if (k > 0) {
          const j = legFK(s, p), a = j.ankle, hip = restJoint(1 + s * 3);
          // (the ankle of a foot that turns on its ball goes forward as it goes up)
          const f = qrot(j.qFoot, [0, 0, 1]), fl = Math.hypot(f[0], f[2]) || 1, fwd = onBall(now);
          const x = st.x + (f[0] / fl) * fwd, z = st.z + (f[2] / fl) * fwd;
          const r = reachLeg(s, [a[0] + (x - a[0]) * k - hip[0], a[1] - hip[1], a[2] + (z - a[2]) * k - hip[2]], p.twist, p);
          p.flex = r.flex; p.abd = r.abd; p.knee = r.knee;
          clampPose(p);
        }
      }

      // ---- what swings by itself
      // The shin, thrown by the thigh speeding up or stopping: it stays behind and swings
      // after. (Not while the hand has the leg by its shin or foot: that goes where the hand is.)
      const sh = this.shin[s];
      if (!(held && this.drag!.kind === 'shin')) sh.v += SHIN.take * (f.flex.v - was);
      sh.step(0, SHIN.w, SHIN.zeta, dt);
      sh.hold(-SHIN.most, SHIN.most);
      // (a knee does not bend backward: a shin that swings into a straight leg stops there)
      if (p.knee + sh.x < 0) { sh.x = -p.knee; if (sh.v < 0) sh.v = 0; }
      // (nor does it swing over a foot that stands, or that still has its toes on the floor: the floor has that)
      const loose = Math.min(1, Math.max(0, (now - 0.02) / 0.05));
      p.knee = Math.min(LIMITS.knee[1], p.knee + sh.x * loose * loose * (3 - 2 * loose));
      // The foot, thrown by its ankle: where the ankle is under a pelvis at rest, how that
      // speeds up, and what of it turns a foot whose weight lies ahead of the ankle and below it.
      const j = legFK(s, p), gone = this.ankleAt[s], ft = this.foot[s];
      // (how nearly the foot is over its place, now that all of the leg is where it is: within
      // a few millimetres, or two centimetres and more away)
      let near = 0;
      if (st.on) {
        const f = qrot(j.qFoot, [0, 0, 1]), fl = Math.hypot(f[0], f[2]) || 1, fwd = onBall(j.ankle[1] - DIM.ANKLE[1]);
        const n = Math.min(1, Math.max(0, (0.02 - Math.hypot(st.x + (f[0] / fl) * fwd - j.ankle[0], st.z + (f[2] / fl) * fwd - j.ankle[2])) / 0.016));
        near = n * n * (3 - 2 * n);
      }
      // (a foot that arrives does not stab at the floor with its toes: it takes a moment to let them down)
      st.near = Math.min(near, st.near + 5 * dt);
      if (Number.isNaN(gone[0])) { gone.set(j.ankle, 0); gone.set(j.ankle, 3); }
      const a = qrot(qconj(j.qFoot), [
        (j.ankle[0] - 2 * gone[0] + gone[3]) / (dt * dt),
        (j.ankle[1] - 2 * gone[1] + gone[4]) / (dt * dt),
        (j.ankle[2] - 2 * gone[2] + gone[5]) / (dt * dt),
      ]);
      gone.copyWithin(3, 0, 3);
      gone.set(j.ankle, 0);
      // (on the floor it is the floor that holds the foot)
      const up = Math.min(1, Math.max(0, (j.ankle[1] - DIM.ANKLE[1] - 0.01) / 0.05));
      ft.v += FOOT.take * (5.2 * a[2] + 12 * a[1]) * dt * up;
      ft.step(0, FOOT.w, FOOT.zeta, dt);
      ft.hold(-FOOT.most, FOOT.most);
      // (and what swings stops short of the floor too: the ankle lags behind what is asked of it)
      p.ankle = Math.min(LIMITS.ankle[1], Math.max(LIMITS.ankle[0], Math.min(p.ankle + ft.x, toesClear(now) + TOES_BEND * st.near - (p.knee - p.flex))));
      off = Math.max(off, Math.abs(sh.x), Math.abs(sh.v) * 0.2, Math.abs(ft.x), Math.abs(ft.v) * 0.2);
      clampPose(p);
      Object.assign(out, p);
    }
    // (nearer than can be seen, the legs are where they were asked to be: they stop there, and do not creep on for ever)
    this.settled = off < 2e-5 && !this.marching && !this.drag;
    if (this.settled && off > 0) {
      for (let s = 0; s < 2; s++) {
        for (const k of JOINTS) this.follow[s][k].set(this.target[s][k]);
        this.shin[s].set(0);
        this.foot[s].set(0);
        Object.assign(this.skel.pose[s], this.target[s]);
      }
    }
  }
}
