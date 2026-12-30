// Stiff parts hung on one another by their joints, and let go: what their weight, the floor, one
// another and a hand make of them.
//
// Worked out the way Müller et al. have it ("Detailed Rigid Body Simulation with Extended Position
// Based Dynamics", 2020): a step is cut into short ones; in each the parts first go on as they were
// going, then whatever that has broken is put right in place (a joint pulled apart or turned past
// what it can do, a part in another or in the floor), and how fast everything goes is read off from
// where it has come to. Nothing in it can blow up: what is put right is a place, not a force.
//
// A joint is three turns one after the other, about x, then z, then y, counted in a frame of its
// own on the part it hangs from: for a limb that hangs down, how far it is swung back, how far out
// to the side, and how far turned about itself. That is how the legs are posed (skeleton.ts:
// hipQuat), so what a leg can do is asked of the same rule there as here. The parts of the -X side
// are told in the angles of their image in the mid-plane, which are those of the +X side.

import type { Q } from './skeleton';

export interface PartDef {
  name: string;
  /** kilograms */
  mass: number;
  /** where its weight is, at rest (all parts stand unturned at rest) */
  com: number[];
  /** it is weighed as a rod: along this (a unit vector), so long, so thick (its radius), metres */
  axis: number[];
  long: number;
  thick: number;
  /** what of it another part can run into: balls, x y z r each, at rest */
  balls?: number[];
  /** what of it can come to the floor: points, x y z each, at rest */
  soles?: number[];
}

export interface JointDef {
  /** the part it hangs from, and the one that hangs */
  parent: number;
  child: number;
  /** where it is, at rest */
  at: number[];
  /** the frame its turns are counted in, on the one part and on the other, for the +X side */
  frameP: Q;
  frameC: Q;
  /** it is of the -X side: the image of all the above in the mid-plane */
  mirror: boolean;
  /** what it can do: angles beyond that are brought back within it, in place. `all`: the angles of every joint as last found, three each */
  limit(e: number[], all: Float64Array): void;
  /**
   * How far the first two turns (a about x, b about z) turn the limb about itself. Brought somewhere by one turn
   * after the other a limb is turned about itself on the way, as one carried there by the short way is not; where
   * this is given, the third angle is counted with it: it is how far the limb is turned about itself in truth, and
   * what it can do there (limit) and where it lies (rest) are told in that.
   */
  turn?(a: number, b: number): number;
  /** where it lies when nothing bends it, and how stiffly it is held there, N m a radian (0: not at all) */
  rest: number[];
  stiff: number[];
  /** how its swinging is braked, and its turning about the limb (the y of its frame): newton metres for each radian a second */
  damp: number[];
}

const GRAVITY = 9.81;
/** how far a part gives where another lies against it, metres a newton: flesh, not bone */
const SOFT = 2e-5;
/** how far the soft surface can compress before the tissue below it stiffens the contact, metres */
const COMPRESSION = 0.001;
/** what is found in the floor or in another part to begin with comes out of it no faster than this, metres a short step; or, of another part, than this share of how deep it lies in it */
const EASE_OUT = 0.0004, EASE_DEEP = 0.05;
/** no turn put right at once is more than this, radians */
const TURN_MOST = 0.35;
/** a joint found this far beyond what it can do, radians, has all of them gone over again, up to so many times */
const WRENCHED = 0.03, AGAIN = 3;
/** a part that lies on the floor does not give way downward to one that lies on it: the line between them this steep at the least (1: straight up) */
const BORNE = 0.4;
/** how a sole holds on the floor; and how far over the floor it has left it, metres */
const GRIP = 0.8, CLEAR = 0.001;
/**
 * It has come to rest: for so many steps on end no part has been further than REST_SHAKES from where it was (metres;
 * a turn counted at REST_ARM from its weight), and where it was in REST_SPAN steps taken together is no further than
 * REST_WITHIN from where it was in those before. Or it has gone no further than REST_CREEPS from one such span
 * to the next for CREEPS_AFTER steps on end: what lies on the floor with a foot that slips a hair's breadth in a
 * second, a foot propped on its toes that gives way no faster than its joints let it, would be worked out for
 * minutes, and nothing more would be seen to come of it.
 */
const REST_WITHIN = 0.0004, REST_SHAKES = 0.006, REST_SPAN = 20, REST_ARM = 0.3, RESTS_AFTER = 40, REST_CREEPS = 0.002, CREEPS_AFTER = 180;

const sq = (x: number) => x * x;
/** a pair of balls of two parts may lie this much further in each other than they did when they were told to (see Ragdoll.spare) */
const SPARE = 0.0015;

export class Ragdoll {
  readonly n: number;
  /** where the weight of each part is, how it is turned, how fast it goes and turns */
  readonly x: Float64Array;
  readonly q: Float64Array;
  readonly v: Float64Array;
  readonly w: Float64Array;
  /** the angles of each joint as last found: three each */
  readonly ang: Float64Array;
  /** nothing of it moves any more */
  still = false;
  /** the height of the floor */
  floor = 0;
  /** what a hand has: the part, where on it (from its weight, in its own frame), where the hand is, and how hard it can pull, newtons */
  hand: { part: number; at: number[]; to: number[]; most: number } | null = null;

  private xp: Float64Array;
  private qp: Float64Array;
  /** one over the mass, and over the inertia (in its own frame: nine numbers) */
  private im: Float64Array;
  private ii: Float64Array;
  private mass: Float64Array;
  private ii0: Float64Array;
  /** the inertia itself */
  private in0: Float64Array;
  /** held: it goes where it is put, from where it was a step ago to where it is put now */
  private held: Uint8Array;
  private from: Float64Array;
  private to: Float64Array;
  private put: Uint8Array;
  /** what pushes each part during the next step: a force, and its turning about the weight */
  private force: Float64Array;
  private torque: Float64Array;

  private joints: JointDef[];
  /** where each joint is from the weight of its two parts, and its frames as they are for its side */
  private ja: Float64Array;
  private jf: Float64Array;

  /** the balls: which part's, from where on (per part), where from its weight and how large; where they are now, and were a short step ago */
  private ballAt: Int32Array;
  private ball: Float64Array;
  private bw: Float64Array;
  private bwp: Float64Array;
  /** extents of the balls on each part after it has turned, for discarding distant pairs */
  private bounds: Float64Array;
  /** the pairs of parts that can run into each other, and for each how far every pair of their balls may lie in each other (none: not at all) */
  private pairs: Int32Array;
  private allow: (Float32Array | null)[];

  private soleAt: Int32Array;
  private sole: Float64Array;
  /** extra space at each floor contact under a layer of cloth, and the most on each part */
  private padding: Float64Array;
  private thick: Float64Array;
  /** where on the floor each of those points came down (x, z), and whether it is down */
  private stuck: Float64Array;
  private grips: Uint8Array;
  /** how far from its weight the furthest of a part's points is, and whether any of them may be down */
  private reach: Float64Array;
  private down: Uint8Array;
  /** a part had a point on the floor in the last short step: the floor holds it up */
  private onFloor: Uint8Array;
  /** the points of a part that are down, while they are gone through */
  private at: Int32Array;

  private slow = 0;
  /** where every part was when it was last found to have moved, or since then in the steps last looked at together; and what those since add up to */
  private lain: Float64Array;
  private mean: Float64Array;
  private seen = 0;
  /** for how many steps on end it has gone nowhere to speak of */
  private calm = 0;
  private fresh = true;

  constructor(parts: PartDef[], joints: JointDef[], pairs: [number, number][]) {
    const n = this.n = parts.length;
    this.x = new Float64Array(n * 3); this.q = new Float64Array(n * 4);
    this.v = new Float64Array(n * 3); this.w = new Float64Array(n * 3);
    this.xp = new Float64Array(n * 3); this.qp = new Float64Array(n * 4);
    this.im = new Float64Array(n); this.ii = new Float64Array(n * 9);
    this.mass = new Float64Array(n); this.ii0 = new Float64Array(n * 9); this.in0 = new Float64Array(n * 9);
    this.held = new Uint8Array(n); this.put = new Uint8Array(n);
    this.from = new Float64Array(n * 7); this.to = new Float64Array(n * 7); this.lain = new Float64Array(n * 7); this.mean = new Float64Array(n * 7);
    this.force = new Float64Array(n * 3); this.torque = new Float64Array(n * 3);
    const balls: number[] = [], soles: number[] = [];
    this.ballAt = new Int32Array(n + 1); this.soleAt = new Int32Array(n + 1);
    this.bounds = new Float64Array(n * 6);
    this.reach = new Float64Array(n); this.down = new Uint8Array(n); this.onFloor = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const p = parts[i], c = p.com;
      this.x.set(c, i * 3);
      this.q[i * 4 + 3] = 1;
      this.mass[i] = p.mass;
      // a rod: about its own line it turns easily, across it not
      const across = 1 / ((p.mass * (3 * p.thick * p.thick + p.long * p.long)) / 12), about = 1 / ((p.mass * p.thick * p.thick) / 2), a = p.axis;
      for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) {
        this.ii0[i * 9 + r * 3 + k] = (r === k ? across : 0) + (about - across) * a[r] * a[k];
        this.in0[i * 9 + r * 3 + k] = (r === k ? 1 / across : 0) + (1 / about - 1 / across) * a[r] * a[k];
      }
      this.ballAt[i] = balls.length / 4;
      for (let b = 0; b < (p.balls?.length ?? 0); b += 4) {
        const B = p.balls!;
        balls.push(B[b] - c[0], B[b + 1] - c[1], B[b + 2] - c[2], B[b + 3]);
      }
      this.soleAt[i] = soles.length / 3;
      for (let s = 0; s < (p.soles?.length ?? 0); s += 3) {
        soles.push(p.soles![s] - c[0], p.soles![s + 1] - c[1], p.soles![s + 2] - c[2]);
        this.reach[i] = Math.max(this.reach[i], Math.hypot(p.soles![s] - c[0], p.soles![s + 1] - c[1], p.soles![s + 2] - c[2]));
      }
      this.hold(i, false);
    }
    this.ballAt[n] = balls.length / 4; this.soleAt[n] = soles.length / 3;
    this.ball = new Float64Array(balls); this.sole = new Float64Array(soles);
    this.padding = new Float64Array(soles.length / 3); this.thick = new Float64Array(n);
    this.stuck = new Float64Array(soles.length / 3 * 2); this.grips = new Uint8Array(soles.length / 3);
    this.at = new Int32Array(soles.length / 3);
    this.bw = new Float64Array(balls.length / 4 * 3); this.bwp = new Float64Array(balls.length / 4 * 3);
    this.joints = joints;
    this.ang = new Float64Array(joints.length * 3);
    this.ja = new Float64Array(joints.length * 6); this.jf = new Float64Array(joints.length * 8);
    joints.forEach((j, k) => {
      const P = parts[j.parent].com, C = parts[j.child].com;
      this.ja.set([j.at[0] - P[0], j.at[1] - P[1], j.at[2] - P[2], j.at[0] - C[0], j.at[1] - C[1], j.at[2] - C[2]], k * 6);
      const m = j.mirror ? -1 : 1;
      this.jf.set([j.frameP[0], m * j.frameP[1], m * j.frameP[2], j.frameP[3], j.frameC[0], m * j.frameC[1], m * j.frameC[2], j.frameC[3]], k * 8);
    });
    this.pairs = Int32Array.from(pairs.flat());
    this.allow = pairs.map(() => null);
    this.spare();
  }

  /** Support a layer of cloth between this part and the floor. Below its hem (in the
   * part's frame) the skin still meets the floor itself, e.g. at a bent knee. */
  pad(i: number, thickness: number, hem = -Infinity) {
    this.thick[i] = thickness;
    for (let s = this.soleAt[i]; s < this.soleAt[i + 1]; s++) {
      this.padding[s] = this.sole[s * 3 + 1] >= hem ? thickness : 0;
    }
    this.still = false;
    this.slow = this.calm = 0;
  }

  /** a part is held (it goes where it is put: see place), or let go */
  hold(i: number, on: boolean) {
    this.held[i] = on ? 1 : 0;
    this.im[i] = on ? 0 : 1 / this.mass[i];
    for (let k = 0; k < 9; k++) this.ii[i * 9 + k] = on ? 0 : this.ii0[i * 9 + k];
    if (on) { this.from.set(this.x.subarray(i * 3, i * 3 + 3), i * 7); this.from.set(this.q.subarray(i * 4, i * 4 + 4), i * 7 + 3); this.to.set(this.from.subarray(i * 7, i * 7 + 7), i * 7); }
    this.still = false;
  }

  /**
   * A part is put where its bone is: `o` the joint it turns about, `rest` where that is at rest, `q` how it is
   * turned. One that is held goes there in the course of the next step; one that is not is there at once, going
   * as fast as (vx, vy, vz) says and not turning.
   */
  place(i: number, o: ArrayLike<number>, rest: ArrayLike<number>, com: number[], q: ArrayLike<number>, v?: number[]) {
    const [rx, ry, rz] = turned(q[0], q[1], q[2], q[3], com[0] - rest[0], com[1] - rest[1], com[2] - rest[2]);
    const x = o[0] + rx, y = o[1] + ry, z = o[2] + rz;
    if (this.held[i] && !this.fresh) {
      const t = this.to, k = i * 7;
      if (t[k] !== x || t[k + 1] !== y || t[k + 2] !== z || t[k + 3] !== q[0] || t[k + 4] !== q[1] || t[k + 5] !== q[2] || t[k + 6] !== q[3]) this.put[i] = 1;
      t[k] = x; t[k + 1] = y; t[k + 2] = z; t[k + 3] = q[0]; t[k + 4] = q[1]; t[k + 5] = q[2]; t[k + 6] = q[3];
      return;
    }
    this.x.set([x, y, z], i * 3); this.q.set([q[0], q[1], q[2], q[3]], i * 4);
    this.v.set(v ?? [0, 0, 0], i * 3); this.w.fill(0, i * 3, i * 3 + 3);
    this.from.set([x, y, z, q[0], q[1], q[2], q[3]], i * 7); this.to.set(this.from.subarray(i * 7, i * 7 + 7), i * 7);
    this.still = false;
  }

  /** all of it has been put anew (place): nothing is kept of where it was before */
  begin() {
    this.fresh = true;
    this.still = false;
    this.slow = this.seen = this.calm = 0;
    this.mean.fill(0);
    this.hand = null;
    this.grips.fill(0); this.down.fill(0); this.onFloor.fill(0);
    this.force.fill(0); this.torque.fill(0);
  }

  /** where the bone of a part is now, for the joint it turns about at rest: written to out */
  bone(i: number, rest: ArrayLike<number>, com: number[], out: number[]) {
    const q = this.q, k = i * 4;
    const [rx, ry, rz] = turned(q[k], q[k + 1], q[k + 2], q[k + 3], rest[0] - com[0], rest[1] - com[1], rest[2] - com[2]);
    out[0] = this.x[i * 3] + rx; out[1] = this.x[i * 3 + 1] + ry; out[2] = this.x[i * 3 + 2] + rz;
  }

  /** a place of a part that is now at `world`, counted from its weight in its own frame */
  local(i: number, world: number[]): number[] {
    const q = this.q, k = i * 4, x = this.x, o = i * 3;
    return turned(-q[k], -q[k + 1], -q[k + 2], q[k + 3], world[0] - x[o], world[1] - x[o + 1], world[2] - x[o + 2]);
  }

  /** a part is pushed at a place of it (in the room) during the next step, by so many newtons */
  push(i: number, at: number[], f: number[]) {
    if (this.held[i]) return;
    const o = i * 3, x = this.x, rx = at[0] - x[o], ry = at[1] - x[o + 1], rz = at[2] - x[o + 2];
    this.force[o] += f[0]; this.force[o + 1] += f[1]; this.force[o + 2] += f[2];
    this.torque[o] += ry * f[2] - rz * f[1]; this.torque[o + 1] += rz * f[0] - rx * f[2]; this.torque[o + 2] += rx * f[1] - ry * f[0];
    this.still = false;
  }

  /**
   * As the parts lie now, no pair of balls is in the way of another that it lies in: each may go on lying as far in
   * the other as it does. (Where two parts are one flesh, at the top of the thighs and under the arm, their balls lie
   * in each other as she stands.)
   */
  spare() {
    this.balls(this.bw);
    const { pairs, ballAt, ball, bw } = this;
    for (let p = 0; p < pairs.length; p += 2) {
      const a = pairs[p], b = pairs[p + 1], a0 = ballAt[a], na = ballAt[a + 1] - a0, b0 = ballAt[b], nb = ballAt[b + 1] - b0;
      for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) {
        const u = (a0 + i) * 3, t = (b0 + j) * 3;
        const deep = ball[(a0 + i) * 4 + 3] + ball[(b0 + j) * 4 + 3] - Math.hypot(bw[u] - bw[t], bw[u + 1] - bw[t + 1], bw[u + 2] - bw[t + 2]);
        if (deep <= -SPARE) continue;
        const A = this.allow[p / 2] ??= new Float32Array(na * nb);
        A[i * nb + j] = Math.max(A[i * nb + j], deep + SPARE);
      }
    }
  }

  /** where the balls are */
  private balls(out: Float64Array) {
    const { ball, ballAt, x, q, bounds } = this;
    for (let i = 0; i < this.n; i++) {
      const qx = q[i * 4], qy = q[i * 4 + 1], qz = q[i * 4 + 2], qw = q[i * 4 + 3], px = x[i * 3], py = x[i * 3 + 1], pz = x[i * 3 + 2];
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      for (let b = ballAt[i]; b < ballAt[i + 1]; b++) {
        const lx = ball[b * 4], ly = ball[b * 4 + 1], lz = ball[b * 4 + 2];
        const tx = qy * lz - qz * ly + qw * lx, ty = qz * lx - qx * lz + qw * ly, tz = qx * ly - qy * lx + qw * lz;
        const bx = px + lx + 2 * (qy * tz - qz * ty), by = py + ly + 2 * (qz * tx - qx * tz), bz = pz + lz + 2 * (qx * ty - qy * tx), r = ball[b * 4 + 3];
        out[b * 3] = bx; out[b * 3 + 1] = by; out[b * 3 + 2] = bz;
        x0 = Math.min(x0, bx - r); y0 = Math.min(y0, by - r); z0 = Math.min(z0, bz - r);
        x1 = Math.max(x1, bx + r); y1 = Math.max(y1, by + r); z1 = Math.max(z1, bz + r);
      }
      bounds[i * 6] = x0; bounds[i * 6 + 1] = y0; bounds[i * 6 + 2] = z0;
      bounds[i * 6 + 3] = x1; bounds[i * 6 + 4] = y1; bounds[i * 6 + 5] = z1;
    }
  }

  /** one over the inertia of a part, as it is turned, times a vector: written to T */
  private inert(i: number, vx: number, vy: number, vz: number) {
    if (this.held[i]) { T[0] = T[1] = T[2] = 0; return; }
    const q = this.q, k = i * 4, I = this.ii, o = i * 9;
    const [lx, ly, lz] = turned(-q[k], -q[k + 1], -q[k + 2], q[k + 3], vx, vy, vz);
    const ax = I[o] * lx + I[o + 1] * ly + I[o + 2] * lz, ay = I[o + 3] * lx + I[o + 4] * ly + I[o + 5] * lz, az = I[o + 6] * lx + I[o + 7] * ly + I[o + 8] * lz;
    const r = turned(q[k], q[k + 1], q[k + 2], q[k + 3], ax, ay, az);
    T[0] = r[0]; T[1] = r[1]; T[2] = r[2];
  }

  /** a part is turned by a small turn (a vector: its axis, as long as the angle) */
  private turn(i: number, tx: number, ty: number, tz: number) {
    const q = this.q, k = i * 4, x = q[k], y = q[k + 1], z = q[k + 2], w = q[k + 3];
    const nx = x + 0.5 * (tx * w + ty * z - tz * y), ny = y + 0.5 * (ty * w + tz * x - tx * z), nz = z + 0.5 * (tz * w + tx * y - ty * x), nw = w - 0.5 * (tx * x + ty * y + tz * z);
    const l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw);
    q[k] = nx * l; q[k + 1] = ny * l; q[k + 2] = nz * l; q[k + 3] = nw * l;
  }

  /** how hard a part is to move at a place r from its weight, along n: one over that */
  private light(i: number, rx: number, ry: number, rz: number, nx: number, ny: number, nz: number): number {
    if (this.held[i]) return 0;
    const cx = ry * nz - rz * ny, cy = rz * nx - rx * nz, cz = rx * ny - ry * nx;
    this.inert(i, cx, cy, cz);
    return this.im[i] + cx * T[0] + cy * T[1] + cz * T[2];
  }

  /** a part is pushed at r from its weight, along n, by p (a push that is over in the short step: it moves it and turns it) */
  private shove(i: number, rx: number, ry: number, rz: number, nx: number, ny: number, nz: number, p: number) {
    if (this.held[i]) return;
    const x = this.x, o = i * 3, m = this.im[i] * p;
    x[o] += nx * m; x[o + 1] += ny * m; x[o + 2] += nz * m;
    this.inert(i, ry * nz - rz * ny, rz * nx - rx * nz, rx * ny - ry * nx);
    this.turn(i, T[0] * p, T[1] * p, T[2] * p);
  }

  /**
   * The place at ra of part a is brought `far` along n, and that at rb of part b (-1: the room, which does not give)
   * the other way, each by as much as it is the lighter; `soft`: it gives, metres a newton. Returns how hard that
   * was (newtons times the short step squared); `most`: no harder than this.
   */
  private apart(a: number, ra: number[], b: number, rb: number[], nx: number, ny: number, nz: number, far: number, soft: number, h: number, most = Infinity): number {
    const wa = this.light(a, ra[0], ra[1], ra[2], nx, ny, nz), wb = b < 0 ? 0 : this.light(b, rb[0], rb[1], rb[2], nx, ny, nz);
    if (wa + wb <= 0) return 0;
    const p = Math.min(most, far / (wa + wb + soft / (h * h)));
    this.shove(a, ra[0], ra[1], ra[2], nx, ny, nz, p);
    if (b >= 0) this.shove(b, rb[0], rb[1], rb[2], nx, ny, nz, -p);
    return p;
  }

  /** part a is turned about n by `by`, against part b, each by as much as it is the lighter to turn; `soft`: it gives, radians a newton metre */
  private twist(a: number, b: number, nx: number, ny: number, nz: number, by: number, soft: number, h: number) {
    // (what is drawn softly is drawn as hard as it is far: only what is put right at once is put right by so much)
    if (soft === 0) by = Math.max(-TURN_MOST, Math.min(TURN_MOST, by));
    this.inert(a, nx, ny, nz);
    const ax = T[0], ay = T[1], az = T[2], wa = nx * ax + ny * ay + nz * az;
    this.inert(b, nx, ny, nz);
    const bx = T[0], by_ = T[1], bz = T[2], wb = nx * bx + ny * by_ + nz * bz;
    if (wa + wb <= 0) return;
    const p = by / (wa + wb + soft / (h * h));
    if (!this.held[a]) this.turn(a, ax * p, ay * p, az * p);
    if (!this.held[b]) this.turn(b, -bx * p, -by_ * p, -bz * p);
  }

  /** the angles of joint j as its two parts are turned now: written to E */
  private angles(j: number) {
    const J = this.joints[j], q = this.q, f = this.jf, o = j * 8, P = J.parent * 4, C = J.child * 4;
    mul(q[P], q[P + 1], q[P + 2], q[P + 3], f[o], f[o + 1], f[o + 2], f[o + 3], QP);
    mul(q[C], q[C + 1], q[C + 2], q[C + 3], f[o + 4], f[o + 5], f[o + 6], f[o + 7], QC);
    mul(-QP[0], -QP[1], -QP[2], QP[3], QC[0], QC[1], QC[2], QC[3], QE);
    const x = QE[0], y = QE[1], z = QE[2], w = QE[3], m = J.mirror ? -1 : 1;
    E[0] = Math.atan2(2 * (y * z + x * w), 1 - 2 * (x * x + z * z));
    E[1] = m * Math.asin(Math.max(-1, Math.min(1, -2 * (x * y - z * w))));
    E[2] = m * Math.atan2(2 * (x * z + y * w), 1 - 2 * (y * y + z * z));
    if (J.turn) E[2] = wrap(E[2] + J.turn(E[0], E[1]));
  }

  /** the angles of every joint, as the parts are now */
  read() {
    for (let j = 0; j < this.joints.length; j++) { this.angles(j); this.ang.set(E, j * 3); }
  }

  /** the two parts of a joint are where the joint is: it holds together */
  private together(j: number, h: number) {
    const J = this.joints[j], a = J.parent, b = J.child, q = this.q, x = this.x, A = this.ja, o = j * 6;
    const ra = turned(q[a * 4], q[a * 4 + 1], q[a * 4 + 2], q[a * 4 + 3], A[o], A[o + 1], A[o + 2]);
    const rb = turned(q[b * 4], q[b * 4 + 1], q[b * 4 + 2], q[b * 4 + 3], A[o + 3], A[o + 4], A[o + 5]);
    const dx = x[a * 3] + ra[0] - x[b * 3] - rb[0], dy = x[a * 3 + 1] + ra[1] - x[b * 3 + 1] - rb[1], dz = x[a * 3 + 2] + ra[2] - x[b * 3 + 2] - rb[2];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d > 1e-12) this.apart(b, rb, a, ra, dx / d, dy / d, dz / d, d, 0, h);
  }

  private joint(j: number, h: number, again = false): number {
    const J = this.joints[j], a = J.parent, b = J.child;
    // (two parts that are both put where they are have nothing to settle between them)
    if (this.held[a] && this.held[b]) return 0;
    // It holds together, before it is bent right and after: a part is turned about its weight, which takes its end
    // off the joint again, and left so until the next short step a heavy limb is let fall and caught for ever.
    this.together(j, h);
    // and turns no further than it can; within that, it is drawn to where it lies by itself
    this.angles(j);
    const e = [E[0], E[1], E[2]], to = [E[0], E[1], E[2]];
    this.ang.set(e, j * 3);
    J.limit(to, this.ang);
    const m = J.mirror ? -1 : 1, ca = Math.cos(e[0]), sa = Math.sin(e[0]);
    // The lines the three turns are about, in the room (QP and QC are still those of this joint; on the -X side the
    // second and the third are counted the other way round). They do not stand
    // square to one another, so a turn about one of them is not what changes its angle alone and costs nothing
    // else: that is the line that stands square to the other two (D, below). Put right about anything else, a joint
    // is pushed along what holds it as well as off it, and a limb that swings is fed by that and never comes to rest.
    const u0 = turned(QP[0], QP[1], QP[2], QP[3], 1, 0, 0), u1 = turned(QP[0], QP[1], QP[2], QP[3], 0, -m * sa, m * ca), u2 = turned(QC[0], QC[1], QC[2], QC[3], 0, m, 0);
    if (J.turn) {
      // (the third angle is counted with what the first two turn the limb about itself: a change of one of those
      // alone, the third kept, takes that much of the turn about the limb back)
      const ga = wrap(J.turn(e[0] + 1e-4, e[1]) - J.turn(e[0] - 1e-4, e[1])) / 2e-4, gb = wrap(J.turn(e[0], e[1] + 1e-4) - J.turn(e[0], e[1] - 1e-4)) / 2e-4;
      for (let k = 0; k < 3; k++) { u0[k] -= ga * u2[k]; u1[k] -= gb * u2[k]; }
    }
    cross(u1, u2, D[0]); cross(u2, u0, D[1]); cross(u0, u1, D[2]);
    let det = u0[0] * D[0][0] + u0[1] * D[0][1] + u0[2] * D[0][2];
    // (where the second turn comes to a quarter the first and the third are about one line: no further than nearly there)
    if (Math.abs(det) < 0.15) det = det < 0 ? -0.15 : 0.15;
    for (let k = 0; k < 3; k++) { D[k][0] /= det; D[k][1] /= det; D[k][2] /= det; }
    // what is beyond what the joint can do, all of it at once: back by the shortest way
    let gx = 0, gy = 0, gz = 0, far = 0;
    for (let k = 0; k < 3; k++) {
      const d = to[k] - e[k];
      if (d === 0) continue;
      gx += d * D[k][0]; gy += d * D[k][1]; gz += d * D[k][2]; far += d * d;
    }
    if (far > 0) { far = Math.sqrt(far); this.twist(b, a, gx / far, gy / far, gz / far, far, 0, h); }
    if (!again) for (let k = 0; k < 3; k++) {
      if (to[k] === e[k] && J.stiff[k] > 0) this.twist(b, a, D[k][0], D[k][1], D[k][2], J.rest[k] - e[k], 1 / J.stiff[k], h);
    }
    this.together(j, h);
    return far;
  }

  /** no part lies in another */
  private touch(h: number) {
    const t = this.bwp;
    this.bwp = this.bw; this.bw = t;
    this.balls(this.bw);
    const { pairs, ballAt, ball, bw, bwp, bounds, x } = this;
    for (let p = 0; p < pairs.length; p += 2) {
      const a = pairs[p], b = pairs[p + 1];
      if (this.held[a] && this.held[b]) continue;
      const u = a * 6, v = b * 6;
      if (bounds[u] > bounds[v + 3] || bounds[v] > bounds[u + 3] ||
          bounds[u + 1] > bounds[v + 4] || bounds[v + 1] > bounds[u + 4] ||
          bounds[u + 2] > bounds[v + 5] || bounds[v + 2] > bounds[u + 5]) continue;
      // the pair of their balls that lies deepest in each other
      const a0 = ballAt[a], a1 = ballAt[a + 1], b0 = ballAt[b], b1 = ballAt[b + 1], nb = b1 - b0, spare = this.allow[p / 2];
      let deep = 0, bi = -1, bj = -1;
      for (let i = a0; i < a1; i++) {
        const ix = bw[i * 3], iy = bw[i * 3 + 1], iz = bw[i * 3 + 2], ir = ball[i * 4 + 3];
        for (let j = b0; j < b1; j++) {
          const r = ir + ball[j * 4 + 3] - (spare ? spare[(i - a0) * nb + j - b0] : 0);
          const d2 = sq(ix - bw[j * 3]) + sq(iy - bw[j * 3 + 1]) + sq(iz - bw[j * 3 + 2]);
          if (d2 >= r * r) continue;
          const d = r - Math.sqrt(d2);
          if (d > deep) { deep = d; bi = i; bj = j; }
        }
      }
      if (bi < 0) continue;
      const nx = bw[bi * 3] - bw[bj * 3], ny = bw[bi * 3 + 1] - bw[bj * 3 + 1], nz = bw[bi * 3 + 2] - bw[bj * 3 + 2], d = Math.hypot(nx, ny, nz) || 1e-9;
      // (what lay in each other a moment ago comes apart slowly: it is not thrown out)
      const r = ball[bi * 4 + 3] + ball[bj * 4 + 3] - (spare ? spare[(bi - a0) * nb + bj - b0] : 0);
      const was = r - Math.hypot(bwp[bi * 3] - bwp[bj * 3], bwp[bi * 3 + 1] - bwp[bj * 3 + 1], bwp[bi * 3 + 2] - bwp[bj * 3 + 2]);
      // (the deeper, the sooner: what only crept out would not hold up what lies on it, a leg across the other)
      const ease = Math.max(EASE_OUT, EASE_DEEP * was), far = was > ease ? Math.max(0, deep - (was - ease)) : deep;
      if (far <= 0) continue;
      // where the two meet, from the weight of each
      const ra = ball[bi * 4 + 3] / d, rb = ball[bj * 4 + 3] / d;
      R1[0] = bw[bi * 3] - nx * ra - x[a * 3]; R1[1] = bw[bi * 3 + 1] - ny * ra - x[a * 3 + 1]; R1[2] = bw[bi * 3 + 2] - nz * ra - x[a * 3 + 2];
      R2[0] = bw[bj * 3] + nx * rb - x[b * 3]; R2[1] = bw[bj * 3 + 1] + ny * rb - x[b * 3 + 1]; R2[2] = bw[bj * 3 + 2] + nz * rb - x[b * 3 + 2];
      // The recovery speed above is capped, so constant compliance would also cap the load
      // the contact can bear. With a hand pinned under a hip the bones could pass through it.
      // Stiffen progressively after the first millimetre without throwing the parts apart.
      const soft = SOFT * sq(COMPRESSION / Math.max(COMPRESSION, deep));
      // (What lies on the floor under another is held up by the floor: it is the upper one that gives way. Shared
      // out by their weights, a forearm under her hips would be pushed into the floor, put back by the floor, and
      // her hips would sink through it.)
      const up = ny / d;
      if (this.onFloor[b] && up > BORNE && !this.held[a]) this.apart(a, R1, -1, R1, nx / d, ny / d, nz / d, far, soft, h);
      else if (this.onFloor[a] && up < -BORNE && !this.held[b]) this.apart(b, R2, -1, R2, -nx / d, -ny / d, -nz / d, far, soft, h);
      else this.apart(a, R1, b, R2, nx / d, ny / d, nz / d, far, soft, h);
    }
  }

  /**
   * Nothing goes through the floor, and what stands on it does not slide: a point that has come down on the floor
   * stays where it came down, as far as the floor can hold it, and where it cannot, goes no further than it is
   * pushed. (Held to where it was a short step ago instead, it would creep: the points of a part are seen to one
   * after the other, each shoves the part a hair's breadth aside, and nothing would ever take that back.)
   */
  private ground(h: number) {
    const { soleAt, sole, x, q, xp, qp, stuck, grips } = this;
    for (let i = 0; i < this.n; i++) {
      this.onFloor[i] = 0;
      if (this.held[i] || soleAt[i] === soleAt[i + 1]) continue;
      // (a part all of which is clear of the floor is not looked at point by point)
      if (x[i * 3 + 1] - this.floor > this.reach[i] + this.thick[i] + CLEAR) {
        if (this.down[i]) { grips.fill(0, soleAt[i], soleAt[i + 1]); this.down[i] = 0; }
        continue;
      }
      this.down[i] = 1;
      // which way is up, as the part has it: how high a point of it is can be told without turning it
      let up_ = turned(-q[i * 4], -q[i * 4 + 1], -q[i * 4 + 2], q[i * 4 + 3], 0, 1, 0), ux = up_[0], uy = up_[1], uz = up_[2];
      // First it is borne: every point of it that is in the floor is brought up out of it.
      let borne = 0, on = 0;
      for (let s = soleAt[i]; s < soleAt[i + 1]; s++) {
        const lx = sole[s * 3], ly = sole[s * 3 + 1], lz = sole[s * 3 + 2];
        const y = x[i * 3 + 1] + ux * lx + uy * ly + uz * lz;
        const floor = this.floor + this.padding[s];
        if (y >= floor) {
          // (clear of the floor it is let go; a hair's breadth over it, it has only been lifted there by its neighbours)
          if (y > floor + CLEAR) grips[s] = 0;
          continue;
        }
        const r = turned(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3], lx, ly, lz);
        const was = turned(qp[i * 4], qp[i * 4 + 1], qp[i * 4 + 2], qp[i * 4 + 3], lx, ly, lz);
        const wy = xp[i * 3 + 1] + was[1];
        this.onFloor[i] = 1;
        if (!grips[s]) { grips[s] = 1; stuck[s * 2] = xp[i * 3] + was[0]; stuck[s * 2 + 1] = xp[i * 3 + 2] + was[2]; }
        this.at[on++] = s;
        const up = Math.min(floor, wy + EASE_OUT) - y;
        if (up <= 0) continue;
        borne += this.apart(i, r, -1, r, 0, 1, 0, up, 0, h);
        up_ = turned(-q[i * 4], -q[i * 4 + 1], -q[i * 4 + 2], q[i * 4 + 3], 0, 1, 0); ux = up_[0]; uy = up_[1]; uz = up_[2];
      }
      // Then it is held: each of those points to where it came down, as hard as the floor holds its share of what
      // the part is borne by, an even one. (Each held only as hard as it is borne itself, a part would creep: how
      // its weight lies on its points changes from one short step to the next, and a point that carries nothing for
      // a moment would be let slip for that moment.)
      const grip = (GRIP * borne) / Math.max(1, on);
      for (let k = 0; k < on; k++) {
        const s = this.at[k];
        let r = turned(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3], sole[s * 3], sole[s * 3 + 1], sole[s * 3 + 2]);
        const sx = stuck[s * 2] - x[i * 3] - r[0], sz = stuck[s * 2 + 1] - x[i * 3 + 2] - r[2], sl = Math.hypot(sx, sz);
        if (sl < 1e-12) continue;
        if (this.apart(i, r, -1, r, sx / sl, 0, sz / sl, sl, 0, h, grip) < grip) continue;
        // it slides: from now on it is held where it has come to
        r = turned(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3], sole[s * 3], sole[s * 3 + 1], sole[s * 3 + 2]);
        stuck[s * 2] = x[i * 3] + r[0]; stuck[s * 2 + 1] = x[i * 3 + 2] + r[2];
      }
      // The last friction impulse can turn a long foot about the heel and
      // drive the other end through the floor. Recheck the entire support
      // after rotation and translate the residual so no other point sinks.
      if (on) {
        const u = turned(-q[i * 4], -q[i * 4 + 1], -q[i * 4 + 2], q[i * 4 + 3], 0, 1, 0);
        let lift = 0;
        for (let s = soleAt[i]; s < soleAt[i + 1]; s++) {
          const a = s * 3, y = x[i * 3 + 1] + u[0] * sole[a] + u[1] * sole[a + 1] + u[2] * sole[a + 2];
          const floor = this.floor + this.padding[s];
          if (y >= floor - CLEAR) continue;
          const old = turned(qp[i * 4], qp[i * 4 + 1], qp[i * 4 + 2], qp[i * 4 + 3], sole[a], sole[a + 1], sole[a + 2]);
          lift = Math.max(lift, Math.min(floor, xp[i * 3 + 1] + old[1] + EASE_OUT) - y - CLEAR);
        }
        x[i * 3 + 1] += lift;
      }
    }
  }

  /** what the hand has goes with the hand, as far as the hand can pull it */
  private lead(h: number) {
    const g = this.hand;
    if (!g || this.held[g.part]) return;
    const i = g.part, q = this.q, x = this.x;
    const r = turned(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3], g.at[0], g.at[1], g.at[2]);
    const dx = g.to[0] - x[i * 3] - r[0], dy = g.to[1] - x[i * 3 + 1] - r[1], dz = g.to[2] - x[i * 3 + 2] - r[2], d = Math.hypot(dx, dy, dz);
    if (d > 1e-9) this.apart(i, r, -1, r, dx / d, dy / d, dz / d, d, 1 / 4000, h, g.most * h * h);
  }

  /** part b turns against part a as (dx, dy, dz) says, radians a second: less of that, by `by` newton metre seconds for each */
  private brake(a: number, b: number, dx: number, dy: number, dz: number, by: number) {
    const d = Math.hypot(dx, dy, dz), w = this.w;
    if (d < 1e-9 || by <= 0) return;
    const nx = dx / d, ny = dy / d, nz = dz / d;
    this.inert(b, nx, ny, nz);
    const bx = T[0], by_ = T[1], bz = T[2], wb = nx * bx + ny * by_ + nz * bz;
    this.inert(a, nx, ny, nz);
    const ax = T[0], ay = T[1], az = T[2], wa = nx * ax + ny * ay + nz * az;
    // (no more than brings it to a stop)
    const p = Math.min(by, 1 / (wa + wb)) * d;
    w[b * 3] -= bx * p; w[b * 3 + 1] -= by_ * p; w[b * 3 + 2] -= bz * p;
    w[a * 3] += ax * p; w[a * 3 + 1] += ay * p; w[a * 3 + 2] += az * p;
  }

  /** a step on, in so many short ones */
  step(dt: number, short = 10) {
    const { n, x, q, v, w, xp, qp, held, from, to } = this;
    let stirred = this.fresh || this.hand !== null;
    for (let i = 0; i < n; i++) if (this.put[i]) stirred = true;
    for (let i = 0; i < n * 3 && !stirred; i++) if (this.force[i] !== 0) stirred = true;
    if (this.still && !stirred) return;
    if (stirred) { this.still = false; this.slow = this.calm = 0; }
    if (this.fresh) { this.balls(this.bw); this.fresh = false; }
    const h = dt / short;
    for (let s = 1; s <= short; s++) {
      xp.set(x); qp.set(q);
      for (let i = 0; i < n; i++) {
        const o = i * 3, k = i * 4;
        if (held[i]) {
          // on its way from where it was to where it is put
          const f = s / short, a = i * 7;
          for (let c = 0; c < 3; c++) x[o + c] = from[a + c] + (to[a + c] - from[a + c]) * f;
          const near = from[a + 3] * to[a + 3] + from[a + 4] * to[a + 4] + from[a + 5] * to[a + 5] + from[a + 6] * to[a + 6] < 0 ? -1 : 1;
          let l = 0;
          for (let c = 0; c < 4; c++) { q[k + c] = from[a + 3 + c] + (near * to[a + 3 + c] - from[a + 3 + c]) * f; l += q[k + c] * q[k + c]; }
          l = 1 / Math.sqrt(l);
          for (let c = 0; c < 4; c++) q[k + c] *= l;
          continue;
        }
        const m = this.im[i] * h;
        v[o] += this.force[o] * m; v[o + 1] += (this.force[o + 1] * this.im[i] - GRAVITY) * h; v[o + 2] += this.force[o + 2] * m;
        // (what turns about a line that is not one of its own is turned aside by that: the spin times what the spin carries)
        const N = this.in0, m9 = i * 9, [lx, ly, lz] = turned(-q[k], -q[k + 1], -q[k + 2], q[k + 3], w[o], w[o + 1], w[o + 2]);
        const L = turned(q[k], q[k + 1], q[k + 2], q[k + 3], N[m9] * lx + N[m9 + 1] * ly + N[m9 + 2] * lz, N[m9 + 3] * lx + N[m9 + 4] * ly + N[m9 + 5] * lz, N[m9 + 6] * lx + N[m9 + 7] * ly + N[m9 + 8] * lz);
        this.inert(i, this.torque[o] - (w[o + 1] * L[2] - w[o + 2] * L[1]), this.torque[o + 1] - (w[o + 2] * L[0] - w[o] * L[2]), this.torque[o + 2] - (w[o] * L[1] - w[o + 1] * L[0]));
        w[o] += T[0] * h; w[o + 1] += T[1] * h; w[o + 2] += T[2] * h;
        x[o] += v[o] * h; x[o + 1] += v[o + 1] * h; x[o + 2] += v[o + 2] * h;
        this.turn(i, w[o] * h, w[o + 1] * h, w[o + 2] * h);
      }
      // Every joint in turn. Where one was found far beyond what it can do, they are gone over again, the other way
      // round: a light part between two heavy ones (the neck, when the head comes down on the floor and the chest
      // comes after it) is put right at its one end by what puts it wrong at the other, and seen to once in a short
      // step it would be left bent as no neck bends for as long as the chest goes on coming.
      let wrenched = 0;
      for (let j = 0; j < this.joints.length; j++) wrenched = Math.max(wrenched, this.joint(j, h));
      for (let more = 0; more < AGAIN && wrenched > WRENCHED; more++) {
        wrenched = 0;
        for (let j = this.joints.length - 1; j >= 0; j--) wrenched = Math.max(wrenched, this.joint(j, h, true));
      }
      this.lead(h);
      this.touch(h);
      this.ground(h);
      // A hand trapped under the trunk can be turned past its wrist stop by
      // the floor itself, after the joints have had their last turn.
      if (wrenched > WRENCHED) {
        let pressed = false;
        for (let j = 0; j < this.joints.length; j++) {
          const joint = this.joints[j];
          if (!this.onFloor[joint.child]) continue;
          this.angles(j);
          const to = [E[0], E[1], E[2]];
          joint.limit(to, this.ang);
          if (Math.max(Math.abs(to[0] - E[0]), Math.abs(to[1] - E[1]), Math.abs(to[2] - E[2])) <= TURN_MOST) continue;
          this.joint(j, h, true);
          pressed = true;
        }
        if (pressed) this.ground(h);
      }
      // how fast everything goes is what it has done in the short step
      for (let i = 0; i < n; i++) {
        const o = i * 3, k = i * 4;
        v[o] = (x[o] - xp[o]) / h; v[o + 1] = (x[o + 1] - xp[o + 1]) / h; v[o + 2] = (x[o + 2] - xp[o + 2]) / h;
        mul(q[k], q[k + 1], q[k + 2], q[k + 3], -qp[k], -qp[k + 1], -qp[k + 2], qp[k + 3], QE);
        const f = (QE[3] < 0 ? -2 : 2) / h;
        w[o] = QE[0] * f; w[o + 1] = QE[1] * f; w[o + 2] = QE[2] * f;
      }
      // and the swinging of a joint dies away, and its turning about the limb, each as it is braked
      for (let j = 0; j < this.joints.length; j++) {
        const J = this.joints[j], a = J.parent * 3, b = J.child * 3, c = J.child * 4, f = this.jf, o = j * 8;
        if (held[J.child]) continue;
        mul(q[c], q[c + 1], q[c + 2], q[c + 3], f[o + 4], f[o + 5], f[o + 6], f[o + 7], QC);
        const u = turned(QC[0], QC[1], QC[2], QC[3], 0, 1, 0);
        const dx = w[b] - w[a], dy = w[b + 1] - w[a + 1], dz = w[b + 2] - w[a + 2], about = dx * u[0] + dy * u[1] + dz * u[2];
        this.brake(J.parent, J.child, dx - about * u[0], dy - about * u[1], dz - about * u[2], J.damp[0] * h);
        this.brake(J.parent, J.child, about * u[0], about * u[1], about * u[2], J.damp[1] * h);
      }
    }
    for (let i = 0; i < n; i++) if (held[i]) { from.set(to.subarray(i * 7, i * 7 + 7), i * 7); this.put[i] = 0; }
    this.force.fill(0); this.torque.fill(0);
    this.read();
    // Has it come to rest? Not asked of how fast it goes: what hangs still is let fall and caught again in every
    // short step, and goes a hair's breadth to and fro for ever; and what lies wedged, a foot between the floor and
    // the other leg with its ankle as far round as it goes, is put right by the one and put back by the other, and
    // trembles in its place. Asked of where it is, taken over so many steps: for so many steps on end that has not
    // gone anywhere, and no part of it has been far from there.
    const was = this.lain, sum = this.mean;
    let moved = stirred ? Infinity : 0;
    for (let i = 0; i < n && moved <= REST_SHAKES; i++) {
      if (held[i]) continue;
      const o = i * 3, k = i * 4, a = i * 7;
      const same = q[k] * was[a + 3] + q[k + 1] * was[a + 4] + q[k + 2] * was[a + 5] + q[k + 3] * was[a + 6], sign = same < 0 ? -1 : 1;
      moved = Math.max(moved, Math.hypot(x[o] - was[a], x[o + 1] - was[a + 1], x[o + 2] - was[a + 2]) + REST_ARM * 2 * Math.acos(Math.min(1, Math.abs(same))));
      for (let c = 0; c < 3; c++) sum[a + c] += x[o + c];
      for (let c = 0; c < 4; c++) sum[a + 3 + c] += sign * q[k + c];
    }
    if (moved > REST_SHAKES) {
      // it has gone from where it was: from here on it is watched anew
      for (let i = 0; i < n; i++) { was.set(x.subarray(i * 3, i * 3 + 3), i * 7); was.set(q.subarray(i * 4, i * 4 + 4), i * 7 + 3); }
      sum.fill(0);
      this.slow = this.seen = this.calm = 0;
    } else if (++this.seen >= REST_SPAN) {
      // where it has been in these steps, taken together, against where it was in those before
      let gone = 0;
      for (let i = 0; i < n; i++) {
        if (held[i]) continue;
        const a = i * 7;
        let l = 0, same = 0;
        for (let c = 0; c < 4; c++) l += sum[a + 3 + c] * sum[a + 3 + c];
        l = 1 / Math.sqrt(l);
        for (let c = 0; c < 4; c++) { sum[a + 3 + c] *= l; same += sum[a + 3 + c] * was[a + 3 + c]; }
        for (let c = 0; c < 3; c++) sum[a + c] /= this.seen;
        gone = Math.max(gone, Math.hypot(sum[a] - was[a], sum[a + 1] - was[a + 1], sum[a + 2] - was[a + 2]) + REST_ARM * 2 * Math.acos(Math.min(1, Math.abs(same))));
      }
      was.set(sum);
      sum.fill(0);
      this.slow = gone > REST_WITHIN ? 0 : this.slow + this.seen;
      this.calm = gone > REST_CREEPS ? 0 : this.calm + this.seen;
      this.seen = 0;
    }
    if (this.slow >= RESTS_AFTER || this.calm >= CREEPS_AFTER) {
      this.still = true;
      v.fill(0); w.fill(0);
    }
  }
}

const T = [0, 0, 0], E = [0, 0, 0], R1 = [0, 0, 0], R2 = [0, 0, 0];
const QP = [0, 0, 0, 1], QC = [0, 0, 0, 1], QE = [0, 0, 0, 1];
const D = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];

/** an angle as the one between -pi and pi that it is */
const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

function cross(a: number[], b: number[], out: number[]) {
  out[0] = a[1] * b[2] - a[2] * b[1]; out[1] = a[2] * b[0] - a[0] * b[2]; out[2] = a[0] * b[1] - a[1] * b[0];
}

/** a vector turned by a quaternion */
function turned(x: number, y: number, z: number, w: number, vx: number, vy: number, vz: number): [number, number, number] {
  const tx = y * vz - z * vy + w * vx, ty = z * vx - x * vz + w * vy, tz = x * vy - y * vx + w * vz;
  return [vx + 2 * (y * tz - z * ty), vy + 2 * (z * tx - x * tz), vz + 2 * (x * ty - y * tx)];
}

/** a times b, written to out */
function mul(ax: number, ay: number, az: number, aw: number, bx: number, by: number, bz: number, bw: number, out: number[]) {
  out[0] = aw * bx + ax * bw + ay * bz - az * by;
  out[1] = aw * by - ax * bz + ay * bw + az * bx;
  out[2] = aw * bz + ax * by - ay * bx + az * bw;
  out[3] = aw * bw - ax * bx - ay * by - az * bz;
}
