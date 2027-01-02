// What she does by herself while she stands and nobody is at her: now and then she looks aside, tilts her head,
// takes a deep breath, turns a little from side to side, shifts her weight onto one leg, lifts a heel behind her,
// puts a hand to her hair or to the chain at her neck. Then she stands as before.
//
// Nothing of it is played back: each is a few numbers that rise and fall, added to how she carries her head and
// her arms (carriage.ts) and asked of her legs (ik.ts), which go there as they go anywhere, on their springs, and
// her balance follows (balance.ts). So the skirt swings with it, and whoever takes hold of her meanwhile has her:
// what she was doing is given up at once.

import { zeroPose, type LegPose } from './skeleton';
import { dice } from './spring';
import { easyArm, type ArmPose } from './upperBody';

const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** up over the first `a` of the way, held, and down again from `b` on */
const held = (u: number, a: number, b: number) => ss(0, a, u) * (1 - ss(b, 1, u));

/** the joints of an arm that a gesture moves */
export const ARM_JOINTS = ['down', 'fwd', 'twist', 'elbow', 'turn', 'wrist'] as const;
type ArmAt = Pick<ArmPose, (typeof ARM_JOINTS)[number]>;

/** what is added to how she carries herself (carriage.ts) */
export interface Gesture {
  /** the head turned to her left, up, and leaned to her right, radians */
  look: [number, number, number];
  /** the chest turned to her left against the hips */
  turn: number;
  /** the shoulders lifted as by a breath drawn (1: a full one) */
  lift: number;
  /** each arm (the +X one first): where it is to be, and how far it has gone there from where it hangs (0..1) */
  arm: [{ to: ArmAt; share: number }, { to: ArmAt; share: number }];
}

const hangs = (s: number): ArmAt => { const a = easyArm(s); return { down: a.down, fwd: a.fwd, twist: a.twist, elbow: a.elbow, turn: a.turn, wrist: a.wrist }; };
const blank = (): Gesture => ({ look: [0, 0, 0], turn: 0, lift: 0, arm: [{ to: hangs(0), share: 0 }, { to: hangs(1), share: 0 }] });

/**
 * Where an arm is with its hand at the hair beside the ear, and at the chain under the throat: the tips of the
 * fingers a centimetre off the skin, the wrist and the forearm clear of the chest. (Found for the +X arm by trying,
 * against the figure as it is shaped: body/upperShape.ts.)
 */
const AT_HAIR: ArmAt = { down: 0.48, fwd: 0.75, twist: -0.25, elbow: 2.6, turn: -0.67, wrist: 0.5 };
const AT_CHAIN: ArmAt = { down: 0.44, fwd: 0.28, twist: 0.3, elbow: 2.6, turn: -0.3, wrist: 0.26 };

interface Act {
  id: string;
  /** how long it takes, seconds */
  secs: number;
  /** it asks something of the legs: only while nothing else does */
  legs?: boolean;
  /** `u`: how far through it she is (0..1); `m`: +1 or -1, the side it is done to (her left: +1); `leg`: the leg of that side, if it moves one */
  play(u: number, m: number, g: Gesture, leg: LegPose | null): void;
}

/** the arm she lifts: the -X one, her right (the long hair of most hairstyles hangs before the other shoulder) */
const HAND = 1;

export const ACTS: Act[] = [
  // she looks aside, and back
  { id: 'glance', secs: 3.4, play(u, m, g) { const e = held(u, 0.3, 0.72); g.look[0] = 0.34 * m * e; g.look[1] = 0.03 * e; g.turn = 0.05 * m * e; } },
  // her head to one side
  { id: 'tilt', secs: 3.2, play(u, m, g) { const e = held(u, 0.35, 0.7); g.look[2] = 0.15 * m * e; g.look[0] = 0.07 * m * e; } },
  // a deep breath: the shoulders come up with it and the head goes back a little, and all of it sinks
  { id: 'sigh', secs: 3.8, play(u, _m, g) { const e = ss(0, 0.45, u) * (1 - ss(0.5, 1, u)); g.lift = 1.3 * e; g.look[1] = 0.09 * e; } },
  // she turns a little to one side and to the other, and her arms go with it
  {
    id: 'sway', secs: 5.2,
    play(u, m, g) {
      const e = held(u, 0.2, 0.8) * Math.sin(u * Math.PI * 4) * m;
      g.turn = 0.11 * e; g.look[0] = -0.05 * e; g.look[2] = 0.04 * e;
      for (let s = 0; s < 2; s++) { const a = g.arm[s], h = hangs(s); a.to = { ...h, fwd: h.fwd + (s ? -1 : 1) * 0.5 * Math.sign(e || 1) }; a.share = 0.2 * Math.abs(e); }
    },
  },
  // the weight goes onto one leg: the knee of the other gives, and its heel comes off the floor
  {
    id: 'shift', secs: 7, legs: true,
    play(u, m, g, leg) {
      const e = held(u, 0.16, 0.86);
      if (leg) { leg.knee = 0.40 * e; leg.flex = 0.18 * e; leg.twist = 0.10 * e; }
      g.turn = -0.04 * m * e; g.look[2] = 0.05 * m * e;
    },
  },
  // a heel lifted behind her, and she looks down after it
  {
    id: 'heel', secs: 3.2, legs: true,
    play(u, m, g, leg) {
      const e = held(u, 0.34, 0.62);
      if (leg) { leg.knee = 1.1 * e; leg.flex = -0.05 * e; }
      g.look[0] = 0.22 * m * e; g.look[1] = -0.12 * e; g.turn = 0.05 * m * e;
    },
  },
  // a hand to her hair: up beside the ear, down along it a little, and away
  {
    id: 'hair', secs: 4.4,
    play(u, _m, g) {
      const e = held(u, 0.36, 0.7), stroke = ss(0.36, 0.7, u), a = g.arm[HAND];
      a.to = { ...AT_HAIR, fwd: AT_HAIR.fwd - 0.12 * stroke, elbow: AT_HAIR.elbow - 0.12 * stroke };
      a.share = e;
      g.look[2] = 0.07 * e; g.look[0] = 0.08 * e; g.look[1] = -0.03 * e;
    },
  },
  // a hand to the chain at her neck
  {
    id: 'chain', secs: 4.2,
    play(u, _m, g) {
      const e = held(u, 0.36, 0.72), a = g.arm[HAND];
      a.to = AT_CHAIN; a.share = e;
      g.look[1] = -0.07 * e; g.look[2] = -0.04 * e;
    },
  },
];

/** how long she stands between two of them, seconds: at least, and up to so much longer */
const PAUSE = [4.5, 7];
/** what she was doing when somebody came is given up within a few of these, seconds */
const GIVEN_UP = 0.12;
const nothing = (p: LegPose) => p.flex === 0 && p.abd === 0 && p.twist === 0 && p.knee === 0 && p.ankle === 0;

export class Idle {
  /** she does these things (off: she only stands) */
  on = true;
  /** what it adds to how she carries herself now */
  readonly gesture = blank();
  private act: Act | null = null;
  private u = 0;
  private side = 1;
  /** the leg it moves (-1: none) */
  private leg = -1;
  private pause = 3;
  private lastId = '';
  private rnd = dice(20270102);

  /** what she is doing ('': nothing) */
  get doing(): string { return this.act?.id ?? ''; }
  /** something of it is still on her: she does one of them, or has not quite given it up */
  get busy(): boolean {
    const g = this.gesture;
    return this.act !== null || g.turn !== 0 || g.lift !== 0 || g.look.some((v) => v !== 0) || g.arm.some((a) => a.share !== 0);
  }

  /**
   * A step on. `free`: she stands by herself, stirs, and nobody has a hand on her; `legs`: what is asked of her legs
   * (PoseController.target), which are hers to move while nothing else is asked of them; `led`: the leg a hand
   * leads (-1: none; 2: both are spoken for, she walks).
   */
  update(dt: number, free: boolean, legs: [LegPose, LegPose], led = -1) {
    const g = this.gesture, legsFree = led < 0;
    if (this.act && !(free && this.on)) this.drop(led, legs);
    if (!this.act) {
      // (what is left of one that was given up dies away)
      const k = Math.exp(-dt / GIVEN_UP), small = (v: number) => (Math.abs(v) < 2e-4 ? 0 : v * k);
      g.look = [small(g.look[0]), small(g.look[1]), small(g.look[2])];
      g.turn = small(g.turn); g.lift = small(g.lift);
      for (const a of g.arm) a.share = small(a.share);
      if (!free || !this.on) return;
      this.pause -= dt;
      if (this.pause > 0 || this.busy) return;
      this.begin(legsFree && nothing(legs[0]) && nothing(legs[1]));
      if (!this.act) return;
    }
    const act = this.act!;
    this.u = Math.min(1, this.u + dt / act.secs);
    this.clear();
    act.play(this.u, this.side, g, this.leg < 0 ? null : legs[this.leg]);
    if (this.u >= 1) {
      this.clear();
      if (this.leg >= 0) Object.assign(legs[this.leg], zeroPose());
      this.act = null;
      this.leg = -1;
      this.pause = PAUSE[0] + PAUSE[1] * this.rnd();
    }
  }

  /** the next of them: any but the one she did last, and none for the legs unless they are free */
  private begin(legs: boolean) {
    const may = ACTS.filter((a) => a.id !== this.lastId && (legs || !a.legs));
    const act = may[Math.floor(this.rnd() * may.length)];
    if (!act) return;
    this.start(act, this.rnd() < 0.5 ? 1 : -1);
  }

  private start(act: Act, side: number) {
    this.act = act;
    this.lastId = act.id;
    this.u = 0;
    this.side = side;
    // (the +X leg is her left: side +1)
    this.leg = act.legs ? (side > 0 ? 0 : 1) : -1;
  }

  /** she does this one now, if she can (for the checks, and for who wants to see one) */
  play(id: string, side = 1): boolean {
    const act = ACTS.find((a) => a.id === id);
    if (!act || this.act) return false;
    this.start(act, side);
    return true;
  }

  /** what she was doing is given up: the leg she had lifted is let down, unless somebody else has that one now */
  private drop(led: number, legs: [LegPose, LegPose]) {
    if (this.leg >= 0 && led !== this.leg && led !== 2) Object.assign(legs[this.leg], zeroPose());
    this.act = null;
    this.leg = -1;
    this.pause = PAUSE[0];
  }

  /** nothing is added, as far as the one she does does not say otherwise */
  private clear() {
    const g = this.gesture;
    g.look[0] = g.look[1] = g.look[2] = 0;
    g.turn = g.lift = 0;
    for (const a of g.arm) a.share = 0;
  }

  /** she only stands, at once */
  rest() {
    this.clear();
    this.act = null;
    this.leg = -1;
    this.pause = PAUSE[0];
  }
}
