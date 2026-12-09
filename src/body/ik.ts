import { DIM } from './sdf';
import { LIMITS, clampPose, legFK, qconj, qrot, restJoint, zeroPose, type LegPose, type Q, type Skeleton } from './skeleton';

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

/** pose targets, analytic IK for dragging, smoothing and the auto walk */
export class PoseController {
  target: [LegPose, LegPose] = [zeroPose(), zeroPose()];
  marching = false;
  /** the legs are where they were asked to be, and nothing is moving them (as of the last update) */
  settled = false;
  private marchPhase = 0;
  private drag: Drag | null = null;
  /** where the hand last asked the grabbed point to be */
  private want: { world: number[]; toCam?: number[] } | null = null;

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
    this.target[0] = { ...this.skel.pose[0] };
    this.target[1] = { ...this.skel.pose[1] };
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
    this.drag = null;
    this.want = null;
  }

  reset() {
    this.marching = false;
    this.target = [zeroPose(), zeroPose()];
  }

  update(dt: number) {
    // (the pelvis has moved since the hand last did: the grabbed point is brought back under it)
    if (this.drag && this.want) this.dragTo(this.want.world, this.want.toCam);
    if (this.marching && !this.drag) {
      this.marchPhase += dt * Math.PI * 2 * 0.62;
      for (let s = 0; s < 2; s++) {
        const lift = Math.max(0, Math.sin(this.marchPhase + s * Math.PI));
        const e = lift * lift * (3 - 2 * lift);
        this.target[s].flex = 0.85 * e;
        this.target[s].knee = 1.3 * e;
        this.target[s].abd = 0.03;
        this.target[s].twist = 0;
      }
    }
    const k = 1 - Math.exp(-dt * (this.drag ? 22 : 11));
    let off = 0;
    for (let s = 0; s < 2; s++) {
      const p = this.skel.pose[s], t = this.target[s];
      // point the toes when the foot leaves the floor
      const j = legFK(s, t);
      const lift = Math.max(0, j.ankle[1] - DIM.ANKLE[1]);
      t.ankle = Math.min(0.62, lift * 3.2);
      p.flex += (t.flex - p.flex) * k;
      p.abd += (t.abd - p.abd) * k;
      p.twist += (t.twist - p.twist) * k;
      p.knee += (t.knee - p.knee) * k;
      p.ankle += (t.ankle - p.ankle) * k;
      off = Math.max(off, Math.abs(t.flex - p.flex), Math.abs(t.abd - p.abd), Math.abs(t.twist - p.twist), Math.abs(t.knee - p.knee), Math.abs(t.ankle - p.ankle));
    }
    // (nearer than can be seen, the legs are where they were asked to be: they stop there, and do not creep on for ever)
    this.settled = off < 2e-5 && !this.marching && !this.drag;
    if (this.settled && off > 0) {
      for (let s = 0; s < 2; s++) {
        const p = this.skel.pose[s], t = this.target[s];
        p.flex = t.flex; p.abd = t.abd; p.twist = t.twist; p.knee = t.knee; p.ankle = t.ankle;
      }
    }
  }
}
