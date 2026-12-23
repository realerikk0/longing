// How the figure carries its head and its arms: what is above the waist goes with the pelvis by
// itself (upperBody.ts), and beyond that does this.
//
// - She looks at whoever looks at her. The eyes are there at once (render/eyes.ts); the head goes
//   half of the way with them, slowly and a little late, and not so far that who walks round her
//   would not come to see her from the side.
// - While she stirs her head is never quite still, nor quite upright.
// - An arm swings against the leg of its side, the forearm after the upper arm. And when a leg is
//   lifted the arms open, the one on that side the more: it keeps the balance, and clears the skirt
//   that the leg carries out to where the hand hangs.
// - The shoulders rise and fall with the breath.

import { FACE, HEAD } from './headShape';
import type { Skeleton } from './skeleton';
import { Lag, wander } from './spring';
import { UB, type ArmPose, type UpperRig } from './upperBody';

const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** no more than `most`, and gently up to there */
const within = (a: number, most: number) => most * Math.tanh(a / most);

/** the head's part of the way to where she looks, and the most of it, radians: to the side, and up or down */
const SHARE = 0.5, SIDE = 0.21, UPDOWN = 0.14;
/** she turns to who is before her or beside her; further round than this (radians) less and less, and from behind she looks straight ahead */
const BESIDE = [1.1, 2.1];
/** how fast the head goes there: a spring damped so that it does not swing past (rad/s) */
const TURNS = 4;
/** how far an arm swings for each radian that the leg of the other side is ahead of its own, and how much further the elbow bends when it goes forward; and as far as the legs are counted */
const SWING = 0.17, BENDS = 0.12, STRIDE = 1.1;
/**
 * How far an arm opens for each radian that the leg of its side is lifted, and that it is held out to
 * the side; the other arm goes along by a share (`ALONG`); never further than `OPEN`, radians. It opens
 * as fast as the leg goes, before the skirt is there, and closes slowly (radians a second): on a walk
 * the arms are carried a little open, and do not flap with every step.
 */
const OPENS = 0.26, ASIDE = 0.5, ALONG = 0.3, OPEN = 0.30, CLOSES = 0.06;

/** how far the arm of a side is opened by the leg of that side */
const opens = (skel: Skeleton, s: number) => OPENS * Math.max(0, skel.leg[s].flex) + ASIDE * Math.max(0, skel.leg[s].abd);

export class Carriage {
  /** she looks at what looks at her (off: straight ahead) */
  follow = true;
  /** nothing of it moves any more */
  still = true;
  /** where the head is on its way to: to her left, up, radians */
  private want = [0, 0];
  private head = [new Lag(), new Lag(), new Lag()];
  private arms = [0, 1].map(() => ({ swing: new Lag(), bend: new Lag(), open: new Lag(), wide: 0 }));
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
      const side = Math.atan2(x, z), front = ss(BESIDE[1], BESIDE[0], Math.abs(side));
      want[0] = within(SHARE * side, SIDE) * front;
      want[1] = within(SHARE * Math.atan2(y, Math.hypot(x, z)), UPDOWN) * front;
    }
    const t = this.t, yaw = want[0] + alive * 0.020 * wander(t * 0.42, 11), pitch = want[1] + alive * 0.014 * wander(t * 0.37, 12);
    // (turned to one side it leans a little to that side)
    const to = [yaw, pitch, alive * (0.020 + 0.012 * wander(t * 0.29, 13)) - 0.12 * want[0]];
    let still = alive === 0;
    head.forEach((l, k) => { l.step(to[k], TURNS, 1, dt); if (!l.settle(to[k], 2e-5, 1e-4)) still = false; });
    rig.look[0] = head[0].x; rig.look[1] = head[1].x; rig.look[2] = head[2].x;
    rig.breath = alive * breath;
    for (let s = 0; s < 2; s++) {
      const a = this.arms[s], by = Math.max(-STRIDE, Math.min(STRIDE, skel.leg[1 - s].flex - skel.leg[s].flex)), open = within(opens(skel, s) + ALONG * opens(skel, 1 - s), OPEN);
      a.swing.step(SWING * by, 7, 0.6, dt);
      a.bend.step(BENDS * Math.max(0, by), 5, 0.7, dt);
      a.wide = Math.max(open, a.wide - CLOSES * dt);
      a.open.step(a.wide, 20, 0.9, dt);
      if (!a.swing.settle(SWING * by, 2e-5, 1e-4) || !a.bend.settle(BENDS * Math.max(0, by), 2e-5, 1e-4) || !a.open.settle(a.wide, 2e-5, 1e-4) || a.wide > open) still = false;
      rig.arm[s].fwd = this.hangs[s].fwd + a.swing.x;
      rig.arm[s].elbow = this.hangs[s].elbow + a.bend.x;
      rig.arm[s].down = this.hangs[s].down - a.open.x;
    }
    this.still = still;
  }

  /** as she stands when nothing stirs her: the head upright and straight ahead, the arms hanging */
  rest() {
    this.want = [0, 0];
    for (const l of this.head) l.set(0);
    for (const a of this.arms) { a.swing.set(0); a.bend.set(0); a.open.set(0); a.wide = 0; }
  }
}
