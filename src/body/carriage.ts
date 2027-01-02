// How the figure carries its head and its arms: what is above the waist goes with the pelvis by
// itself (upperBody.ts), and beyond that does this.
//
// - She looks at whoever looks at her. The eyes are there at once (render/eyes.ts); the head goes
//   half of the way with them, slowly and a little late, and not so far that who walks round her
//   would not come to see her from the side.
// - While she stirs her head is never quite still, nor quite upright.
// - The chest turns a little against the hips as she steps, and the arms go with it; an arm swings
//   against the leg of its side, the forearm after the upper arm.
// - While a leg is up the arms hang a little off the body. An arm opens further than that only before
//   a leg that goes out to the side, which carries the skirt out to where the hand hangs. As soon as
//   the skirt is out of the way it falls back.
// - The shoulders rise and fall with the breath.
// - What she does by herself now and then (idle.ts) is added to all of that.

import { FACE, HEAD } from './headShape';
import type { Skeleton } from './skeleton';
import { Lag, wander } from './spring';
import { UB, type ArmPose, type UpperRig } from './upperBody';
import { ARM_JOINTS, type Gesture } from './idle';

const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** no more than `most`, and gently up to there */
const within = (a: number, most: number) => most * Math.tanh(a / most);

/**
 * The head's part of the way to where she looks, and the most of it, radians: to the side, up, and down. (Up to somebody who stands
 * over her it goes two and a half times as far as down: with her head left nearly level she would look at them from under her brows.)
 */
const SHARE = 0.5, SIDE = 0.21, UP = 0.34, DOWN = 0.14;
/** she turns to who is before her or beside her; further round than this (radians) less and less, and from behind she looks straight ahead */
const BESIDE = [1.1, 2.1];
/** how fast the head goes there: a spring damped so that it does not swing past (rad/s) */
const TURNS = 4;
/** how far an arm swings for each radian that the leg of the other side is ahead of its own, and how much further the elbow bends when it goes forward; and as far as the legs are counted */
const SWING = 0.17, BENDS = 0.12, STRIDE = 1.1;
/** how far the chest turns against the hips for each radian that one leg is ahead of the other, and as far as the legs are counted for that */
const TURN = 0.062, TURN_STRIDE = 0.9;
/**
 * How far off the body the arms are carried while a leg is up, radians: two degrees and a half, some 25 mm at the
 * hand. They go there before the foot leaves the floor, as soon as the weight goes over to the other leg, and the
 * hips to the side with it, faster than she sways when she stands (metres a second): the skirt stays behind then, and
 * the hand would come upon it. It is given up slowly enough (seconds) that they do not flap with every step of a walk.
 */
const CARRIED = 0.044, WEIGHT_GOES = [0.03, 0.10], CARRIED_FOR = 0.45;
/**
 * How far the skirt comes to the hand. Lifted straight forward, a leg takes it up before the hand and not into it.
 * Held out to the side by more than `from` radians it carries it out, and the arm has to open by `by` for each
 * radian more; the furthest with the thigh lifted half way (`at`), where it passes the hand, and less by up to `less`
 * where it is `wide` and more under or over that. (Measured with the cloth in 126 poses of a leg: so the hand is 6 mm
 * and more off it, and with what the arms are carried off the body anyway some 30 mm.) A leg that is thrown out throws
 * the skirt out before it, and one that is thrown up billows it out to the side: it counts as held out further by so
 * many seconds of how fast it goes out (`ahead`) and up (`billows`), but to no more than `most` radians.
 */
const SKIRT = { from: 0.22, by: 0.356, at: 0.62, wide: 0.42, less: 0.147, ahead: 0.22, billows: 0.03, most: 1.08 };
/**
 * The arm is out of the skirt's way as fast as that comes, also before a leg that is snatched aside by who drags it
 * (rad/s: a spring that does not swing past), and falls back by its own weight, within 0.8 s.
 */
const OPENS = 50, FALLS = 6.5, FALLS_DAMPED = 0.75;

/** how far the arm of a side has to be opened for the skirt, by how far the leg of that side is lifted forward and held out to the side */
function forSkirt(flex: number, abd: number): number {
  const off = (flex - SKIRT.at) / SKIRT.wide, need = SKIRT.by * (abd - SKIRT.from) - SKIRT.less * (1 - Math.exp(-off * off));
  // (from nothing on without a kink)
  return need < -0.1 ? 0 : 0.5 * (need + Math.hypot(need, 0.02));
}

export class Carriage {
  /** she looks at what looks at her (off: straight ahead) */
  follow = true;
  /** nothing of it moves any more */
  still = true;
  /** the legs and the arms are let go (body/loose.ts): the chest does not turn with the legs, and nothing is asked of the arms */
  limp = false;
  /** what she does by herself is added to how she carries herself (idle.ts; null: nothing) */
  gesture: Gesture | null = null;
  /** where the head is on its way to: to her left, up, radians */
  private want = [0, 0];
  private head = [new Lag(), new Lag(), new Lag()];
  private arms = [0, 1].map(() => ({ swing: new Lag(), bend: new Lag(), open: new Lag() }));
  /** how the legs were lifted and held out at the step before, and where the hips were (none: not known) */
  private were: { flex: number; abd: number }[] = [];
  private hips = NaN;
  private turn = new Lag();
  /** how much of CARRIED the arms are carried off the body */
  private carried = 0;
  private hangs: ArmPose[];
  private t = 0;

  constructor(private readonly rig: UpperRig) {
    this.hangs = rig.arm.map((a) => ({ ...a }));
  }

  /** a step on: `eye` where she is looked at from, `alive` how much she stirs (0..1), `breath` where the breath is (0 out .. 1 in) */
  update(dt: number, skel: Skeleton, eye: { x: number; y: number; z: number }, alive: number, breath: number) {
    const { rig, head, want } = this;
    this.t += dt * alive;
    // (once she has come to rest her head stays as it is, whoever goes round her)
    if (!this.follow) want[0] = want[1] = 0;
    else if (alive > 0) {
      // the way to who looks, from between her eyes, as the chest has it
      const R = rig.R, T = rig.T, c = UB.CHEST, r = c * 9, p = HEAD.at([0, FACE.eye[1], FACE.eye[2]]);
      const d = [eye.x, eye.y, eye.z].map((v, k) => v - (R[r + k * 3] * p[0] + R[r + k * 3 + 1] * p[1] + R[r + k * 3 + 2] * p[2] + T[c * 3 + k]));
      const x = R[r] * d[0] + R[r + 3] * d[1] + R[r + 6] * d[2], y = R[r + 1] * d[0] + R[r + 4] * d[1] + R[r + 7] * d[2], z = R[r + 2] * d[0] + R[r + 5] * d[1] + R[r + 8] * d[2];
      // (from the chest as it would be if it did not turn with her steps: the head does not)
      const side = Math.atan2(x, z) + rig.turn, front = ss(BESIDE[1], BESIDE[0], Math.abs(side));
      want[0] = within(SHARE * side, SIDE) * front;
      want[1] = within(SHARE * Math.atan2(y, Math.hypot(x, z)), y > 0 ? UP : DOWN) * front;
    }
    const t = this.t, yaw = want[0] + alive * 0.020 * wander(t * 0.42, 11), pitch = want[1] + alive * 0.014 * wander(t * 0.37, 12);
    // (turned to one side it leans a little to that side)
    const to = [yaw, pitch, alive * (0.020 + 0.012 * wander(t * 0.29, 13)) - 0.12 * want[0]];
    // (let go, nothing in her does anything by itself)
    const g = this.limp ? null : this.gesture;
    if (g) for (let k = 0; k < 3; k++) to[k] += g.look[k];
    let still = alive === 0 && !g?.look.some((v) => v !== 0);
    head.forEach((l, k) => { l.step(to[k], TURNS, 1, dt); if (!l.settle(to[k], 2e-5, 1e-4)) still = false; });
    rig.look[0] = head[0].x; rig.look[1] = head[1].x; rig.look[2] = head[2].x;
    rig.breath = alive * breath + (g?.lift ?? 0);
    const legs = skel.leg, ahead = this.limp ? 0 : legs[0].flex - legs[1].flex, about = TURN * Math.max(-TURN_STRIDE, Math.min(TURN_STRIDE, ahead)) + (g?.turn ?? 0);
    this.turn.step(about, 7, 0.7, dt);
    if (!this.turn.settle(about, 2e-5, 1e-4)) still = false;
    rig.turn = this.turn.x;
    // (how fast each goes up and out, and the hips to the side)
    const goes = legs.map((l, k) => { const was = this.were[k] ?? l; return { flex: Math.max(0, l.flex - was.flex) / dt, abd: Math.max(0, l.abd - was.abd) / dt }; });
    this.were = legs.map(({ flex, abd }) => ({ flex, abd }));
    const hips = Number.isNaN(this.hips) ? 0 : Math.abs(skel.o[0] - this.hips) / dt;
    this.hips = skel.o[0];
    // Lowered onto her feet, the legs are interpolated from wherever they hung.
    // That motion is already carried by the rig and does not lift her arms anew.
    const up = this.limp || rig.limp ? 0 : Math.max(ss(0.05, 0.35, Math.max(...legs.map((l) => Math.max(l.flex, l.abd)))), ss(WEIGHT_GOES[0], WEIGHT_GOES[1], hips));
    this.carried = Math.max(up, this.carried * Math.exp(-dt / CARRIED_FOR));
    if (this.carried < 1e-3) this.carried = 0;
    if (this.carried > up) still = false;
    for (let s = 0; s < 2; s++) {
      const a = this.arms[s], by = Math.max(-STRIDE, Math.min(STRIDE, s ? ahead : -ahead)), { flex, abd } = legs[s];
      const open = this.limp ? 0 : CARRIED * this.carried + forSkirt(flex, Math.max(abd, Math.min(SKIRT.most, abd + SKIRT.ahead * goes[s].abd + SKIRT.billows * goes[s].flex)));
      a.swing.step(SWING * by, 7, 0.6, dt);
      a.bend.step(BENDS * Math.max(0, by), 5, 0.7, dt);
      if (open > a.open.x) a.open.step(open, OPENS, 1, dt); else a.open.step(open, FALLS, FALLS_DAMPED, dt);
      if (!a.swing.settle(SWING * by, 2e-5, 1e-4) || !a.bend.settle(BENDS * Math.max(0, by), 2e-5, 1e-4) || !a.open.settle(open, 2e-5, 1e-4)) still = false;
      rig.arm[s].fwd = this.hangs[s].fwd + a.swing.x;
      rig.arm[s].elbow = this.hangs[s].elbow + a.bend.x;
      rig.arm[s].down = this.hangs[s].down - a.open.x;
      // what she does with it by herself: so far from where it hangs to where that has it
      const does = g?.arm[s], arm = rig.arm[s], hangs = this.hangs[s];
      if (does && does.share !== 0) still = false;
      for (const k of ARM_JOINTS) {
        const by = does && does.share !== 0 ? does.share * (does.to[k] - hangs[k]) : 0;
        if (k === 'down' || k === 'fwd' || k === 'elbow') arm[k] += by; else arm[k] = hangs[k] + by;
      }
    }
    this.still = still;
  }

  /** as she stands when nothing stirs her: the head upright and straight ahead, the arms hanging */
  rest() {
    this.want = [0, 0];
    for (const l of this.head) l.set(0);
    this.turn.set(0);
    this.carried = 0;
    for (const a of this.arms) { a.swing.set(0); a.bend.set(0); a.open.set(0); }
    this.were = [];
    this.hips = NaN;
  }
}
