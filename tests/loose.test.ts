import { describe, expect, it } from 'vitest';
import { legsIntersect } from './legSkin';
import { Balance } from '../src/body/balance';
import { BodyMesh } from '../src/body/bodyMesh';
import { Carriage } from '../src/body/carriage';
import { PoseController } from '../src/body/ik';
import { LP, Loose } from '../src/body/loose';
import { BodyCollider } from '../src/body/sdf';
import { Sash } from '../src/render/sash';
import { makeWaistband, poseBand } from '../src/render/skirtMaterial';
import { CLOTH_FLOOR, LEN, SKIRT_SUPPORT, SU, Skirt, TRIM_FLOOR, Y_WAIST } from '../src/sim/skirt';
import { LIMITS, Skeleton, qrot } from '../src/body/skeleton';
import { ARM_BONES, UB, UpperRig } from '../src/body/upperBody';

const STEP = 1 / 60;

function figure() {
  const body = new BodyMesh(), skel = new Skeleton(), rig = new UpperRig(skel);
  const pose = new PoseController(skel), balance = new Balance(skel, body), carriage = new Carriage(rig);
  balance.aim = pose.target;
  balance.alive = 0;
  const loose = new Loose(skel, rig, body, balance, pose);
  const eye = { x: 0, y: 1.3, z: 3 };
  function step(n = 1) {
    for (let i = 0; i < n; i++) {
      const phase = loose.phase;
      if (phase === 'in') balance.breathe(STEP);
      else { pose.update(STEP); balance.update(STEP); }
      carriage.limp = phase === 'in';
      if (phase === 'in') carriage.update(STEP, skel, eye, balance.alive, balance.breath);
      if (phase !== 'off') loose.update(STEP);
      skel.update();
      if (phase !== 'in') carriage.update(STEP, skel, eye, balance.alive, balance.breath);
      rig.update(skel);
    }
  }
  return { body, skel, rig, pose, balance, carriage, loose, step };
}

const fx = (x: number) => x.toFixed(4);
/** how far under the floor the lowest of her feet is, as the skeleton has them */
function sunk(f: ReturnType<typeof figure>): number {
  const { skel } = f, parts = (f.loose as any).parts;
  let low = 0;
  for (let s = 0; s < 2; s++) {
    const b = 3 + s * 3, S = parts[LP.LEG + s * 3 + 2].soles as number[], q = Array.from(skel.q.subarray(b * 4, b * 4 + 4)) as [number, number, number, number];
    for (let i = 0; i < S.length; i += 3) {
      const r = qrot(q, [S[i] - skel.restO[b * 3], S[i + 1] - skel.restO[b * 3 + 1], S[i + 2] - skel.restO[b * 3 + 2]]);
      low = Math.max(low, f.balance.floor - skel.o[b * 3 + 1] - r[1]);
    }
  }
  return low;
}
/** how far the bones are from where the parts hang, at the most: the legs, and the arms */
function off(f: ReturnType<typeof figure>): number[] {
  const { skel, rig } = f, doll = f.loose.doll, parts = (f.loose as any).parts, out = [0, 0], at = [0, 0, 0];
  for (let s = 0; s < 2; s++) for (let k = 0; k < 3; k++) {
    const c = 1 + s * 3 + k, l = LP.LEG + s * 3 + k;
    doll.bone(l, skel.restO.subarray(c * 3, c * 3 + 3), parts[l].com, at);
    out[0] = Math.max(out[0], Math.hypot(at[0] - skel.o[c * 3], at[1] - skel.o[c * 3 + 1], at[2] - skel.o[c * 3 + 2]));
    const b = [UB.UPPER, UB.TWIST, UB.HAND][k] + s * ARM_BONES, i = LP.ARM + s * 3 + k;
    doll.bone(i, rig.restO.subarray(b * 3, b * 3 + 3), parts[i].com, at);
    out[1] = Math.max(out[1], Math.hypot(at[0] - rig.o[b * 3], at[1] - rig.o[b * 3 + 1], at[2] - rig.o[b * 3 + 2]));
  }
  return out;
}

/** numbers that look thrown, and are the same every time */
function dice(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** she has stood for half a second, and is let go; `rest`: and has hung until nothing of her moves */
function hung(rest = true) {
  const f = figure();
  f.step(30);
  const stood = { pelvis: { ...f.skel.pelvis }, leg: f.skel.leg.map((l) => ({ ...l })), o: Array.from(f.rig.o), feet: Array.from(f.skel.o) };
  f.loose.set('half');
  if (rest) for (let k = 0; k < 900 && !f.loose.still; k++) f.step(1);
  return { ...f, stood, doll: f.loose.doll };
}

describe('let go, her trunk held up', () => {
  it('her limbs fall to where they hang, and come to rest there', () => {
    const f = hung(false), d = f.doll;
    let low = 0, away = [0, 0], rest = -1;
    for (let k = 0; k < 600; k++) {
      f.step(1);
      low = Math.max(low, sunk(f));
      const o = off(f);
      away = [Math.max(away[0], o[0]), Math.max(away[1], o[1])];
      if (f.loose.still && rest < 0) rest = k / 60;
    }
    expect(rest).toBeGreaterThan(1);
    expect(rest).toBeLessThan(8);
    // she is held up off the floor, her trunk as upright as it was
    expect(f.skel.pelvis.y).toBeCloseTo(0.15, 6);
    expect(f.loose.lift).toBeCloseTo(0.15, 6);
    expect(low).toBe(0);
    // her bones are where the parts hang, all the way
    expect(away[0]).toBeLessThan(0.002);
    expect(away[1]).toBeLessThan(0.002);
    // The legs hang alike, nearly straight down, the knees all but straight, the feet pointing down.
    const leg = (s: number) => Array.from(d.ang.subarray(18 + s * 9, 27 + s * 9));
    leg(0).forEach((v, i) => expect(v).toBeCloseTo(leg(1)[i], 3));
    const [flex, abd, twist, knee, , , ankle] = leg(0);
    expect(Math.abs(flex)).toBeLessThan(0.1);
    expect(Math.abs(abd)).toBeLessThan(0.1);
    expect(Math.abs(twist)).toBeLessThan(0.2);
    expect(knee).toBeGreaterThanOrEqual(0);
    expect(knee).toBeLessThan(0.1);
    expect(ankle).toBeGreaterThan(0.4);
    expect(ankle).toBeLessThan(0.85);
    // The arms hang beside her: the hands lower than her hips, outside them, neither before her nor far behind.
    for (let s = 0; s < 2; s++) {
      const h = (UB.HAND + s * ARM_BONES) * 3, x = f.rig.o[h] * (s ? -1 : 1), y = f.rig.o[h + 1] - 0.15, z = f.rig.o[h + 2];
      expect(x).toBeGreaterThan(0.17);
      expect(x).toBeLessThan(0.30);
      expect(Math.abs(y - f.stood.o[h + 1])).toBeLessThan(0.04);
      expect(z).toBeGreaterThan(-0.08);
      expect(z).toBeLessThan(0.12);
      // and the elbow a little bent, as one that hangs is
      const elbow = d.ang[(1 + s * 3) * 3];
      expect(elbow).toBeGreaterThan(0.1);
      expect(elbow).toBeLessThan(0.6);
    }
  });

  it('a leg that is lifted goes after the hand as far as a leg goes, and falls back when it is let go', () => {
    const f = hung(), d = f.doll, was = Array.from(d.ang);
    const shin = LP.LEG + 1, at = [d.x[shin * 3], d.x[shin * 3 + 1], d.x[shin * 3 + 2]];
    // (the trunk is held: there is nothing of it to take)
    expect(f.loose.grab(LP.PELVIS, [0, 1, 0])).toBe(false);
    expect(f.loose.grab(LP.CHEST, [0, 1.3, 0])).toBe(false);
    expect(f.loose.grab(shin, at)).toBe(true);
    for (let k = 0; k < 240; k++) {
      const t = Math.min(1, k / 40);
      f.loose.dragTo([at[0] + 0.5 * t, at[1] + 0.6 * t, at[2] + 0.9 * t]);
      f.step(1);
    }
    expect(f.loose.still).toBe(false);
    // it is up before her, as far as a straight leg comes up, and no further
    const l = f.skel.leg[0];
    expect(l.flex).toBeGreaterThan(1.2);
    expect(l.flex).toBeLessThan(2.1);
    expect(l.knee).toBeGreaterThanOrEqual(0);
    expect(l.abd).toBeLessThan(0.97);
    // the other leg hangs as it did
    for (let i = 27; i < 36; i++) expect(d.ang[i]).toBeCloseTo(was[i], 1);
    f.loose.release();
    for (let k = 0; k < 900 && !f.loose.still; k++) f.step(1);
    expect(f.loose.still).toBe(true);
    was.forEach((v, i) => expect(d.ang[i]).toBeCloseTo(v, 2));
  });

  it('whatever is done to a limb, it stays a limb, and hangs as before when it is left alone', () => {
    const f = hung(), d = f.doll, was = Array.from(d.ang);
    const lo = new Float64Array(36).fill(9), hi = new Float64Array(36).fill(-9);
    for (let n = 0; n < 12; n++) {
      // every part of every limb in turn, flung about for a few seconds
      const rnd = dice(n + 1), part = LP.ARM + n, at = [d.x[part * 3], d.x[part * 3 + 1], d.x[part * 3 + 2]];
      expect(f.loose.grab(part, at)).toBe(true);
      const w = [0.5 + rnd(), 0.5 + rnd(), 0.5 + rnd()], r = [0.3 + 0.6 * rnd(), 0.3 + 0.6 * rnd(), 0.3 + 0.6 * rnd()], ph = [6 * rnd(), 6 * rnd(), 6 * rnd()];
      for (let k = 0; k < 150 + Math.floor(150 * rnd()); k++) {
        const t = k / 60, in_ = Math.min(1, t * 2);
        f.loose.dragTo([at[0] + in_ * r[0] * Math.sin(w[0] * 3 * t + ph[0]), at[1] + in_ * r[1] * Math.sin(w[1] * 3 * t + ph[1]), at[2] + in_ * r[2] * Math.sin(w[2] * 3 * t + ph[2])]);
        f.step(1);
        for (let i = 0; i < 36; i++) { lo[i] = Math.min(lo[i], d.ang[i]); hi[i] = Math.max(hi[i], d.ang[i]); }
        // (the bones are laid out from the angles: none is ever longer or shorter than it is, or off its joint)
        for (let s = 0; s < 2; s++) {
          const o = f.skel.o, c = (1 + s * 3) * 3, r0 = f.skel.restO;
          for (const b of [c, c + 3]) {
            expect(Math.hypot(o[b + 3] - o[b], o[b + 4] - o[b + 1], o[b + 5] - o[b + 2])).toBeCloseTo(Math.hypot(r0[b + 3] - r0[b], r0[b + 4] - r0[b + 1], r0[b + 5] - r0[b + 2]), 6);
          }
        }
        expect(Number.isFinite(d.x[part * 3])).toBe(true);
      }
      f.loose.release();
      let rest = -1;
      for (let k = 0; k < 900 && rest < 0; k++) { f.step(1); if (f.loose.still) rest = k / 60; }
      expect(rest).toBeGreaterThan(0);
      was.forEach((v, i) => expect(d.ang[i]).toBeCloseTo(v, 2));
    }
    // No joint was ever bent further than it goes (by more than it gives for a moment under a hand that wrenches it).
    const SLACK = 0.1;
    for (let s = 0; s < 2; s++) {
      const a = s * 9, l = 18 + s * 9;
      // the shoulder: forward to over the head, back a little; out no further than level
      expect(lo[a]).toBeGreaterThan(-2.7 - SLACK); expect(hi[a]).toBeLessThan(0.75 + SLACK);
      expect(hi[a + 1]).toBeLessThan(1.4 + SLACK);
      // the elbow and the knee: never bent backward, the wrist and the ankle within what they do
      expect(lo[a + 3]).toBeGreaterThan(-SLACK); expect(hi[a + 3]).toBeLessThan(2.5 + SLACK);
      expect(lo[a + 6]).toBeGreaterThan(-1.0 - SLACK); expect(hi[a + 6]).toBeLessThan(1.2 + SLACK);
      expect(lo[l]).toBeGreaterThan(-LIMITS.flex[1] - SLACK); expect(hi[l]).toBeLessThan(-LIMITS.flex[0] + SLACK);
      expect(lo[l + 1]).toBeGreaterThan(LIMITS.abd[0] - SLACK); expect(hi[l + 1]).toBeLessThan(LIMITS.abd[1] + SLACK);
      expect(lo[l + 2]).toBeGreaterThan(LIMITS.twist[0] - SLACK); expect(hi[l + 2]).toBeLessThan(LIMITS.twist[1] + SLACK);
      expect(lo[l + 3]).toBeGreaterThan(-SLACK); expect(hi[l + 3]).toBeLessThan(LIMITS.knee[1] + SLACK);
      expect(lo[l + 6]).toBeGreaterThan(LIMITS.ankle[0] - SLACK); expect(hi[l + 6]).toBeLessThan(LIMITS.ankle[1] + SLACK);
    }
  });

  it('a knock sets a limb swinging, and the knit pulled out draws the leg after it', () => {
    const f = hung(), d = f.doll, thigh = LP.LEG, at = [d.x[thigh * 3], d.x[thigh * 3 + 1], d.x[thigh * 3 + 2]];
    f.loose.knock(thigh, at, [0, 0, 3], 1 / 60);
    f.step(12);
    expect(f.loose.still).toBe(false);
    expect(f.skel.leg[0].flex).toBeGreaterThan(0.03);
    for (let k = 0; k < 900 && !f.loose.still; k++) f.step(1);
    expect(f.loose.still).toBe(true);
    const hangs = f.skel.leg[0].flex;
    for (let k = 0; k < 120; k++) { f.loose.pull(1, [d.x[thigh * 3], d.x[thigh * 3 + 1], d.x[thigh * 3 + 2]], [0, 0, 0.2]); f.step(1); }
    expect(f.skel.leg[0].flex).toBeGreaterThan(hangs + 0.05);
    expect(f.skel.leg[0].flex).toBeLessThan(hangs + 0.8);
  });

  it('she stands again as she stood, and no foot goes into the floor on the way', () => {
    const f = hung();
    f.loose.set('off');
    expect(f.loose.phase).toBe('out');
    let low = 0, jump = 0, last = Array.from(f.skel.o);
    for (let k = 0; k < 240; k++) {
      f.step(1);
      low = Math.max(low, sunk(f));
      // (and she is not thrown from the one to the other: no joint goes further in a step than it does when it falls)
      for (let i = 0; i < last.length; i++) jump = Math.max(jump, Math.abs(f.skel.o[i] - last[i]));
      last = Array.from(f.skel.o);
    }
    expect(f.loose.phase).toBe('off');
    expect(f.rig.limp).toBe(null);
    expect(f.loose.lift).toBe(0);
    expect(low).toBeLessThan(1e-9);
    expect(jump).toBeLessThan(0.02);
    for (const k of ['x', 'y', 'z', 'roll', 'yaw', 'pitch'] as const) expect(f.skel.pelvis[k]).toBeCloseTo(f.stood.pelvis[k], 4);
    for (let s = 0; s < 2; s++) for (const k of ['flex', 'abd', 'twist', 'knee', 'ankle'] as const) expect(f.skel.leg[s][k]).toBeCloseTo(f.stood.leg[s][k], 4);
    f.stood.o.forEach((v, i) => expect(f.rig.o[i]).toBeCloseTo(v, 4));
    // and let go once more, she hangs as she did the first time
    const first = hung();
    f.loose.set('half');
    for (let k = 0; k < 900 && !f.loose.still; k++) f.step(1);
    Array.from(first.doll.ang).forEach((v, i) => expect(f.doll.ang[i]).toBeCloseTo(v, 2));
  });

  it('let go while she marches, her legs swing on from how they went', () => {
    const f = figure();
    f.pose.marching = true;
    // (until a knee is on its way up)
    for (let k = 0; k < 300 && !(f.skel.leg[0].knee > 0.4 || f.skel.leg[1].knee > 0.4); k++) f.step(1);
    const up = f.skel.leg[0].knee > 0.4 ? 0 : 1, shin = (2 + up * 3) * 3;
    const went = Math.hypot(f.skel.o[shin] - f.skel.prevO[shin], f.skel.o[shin + 1] - f.skel.prevO[shin + 1], f.skel.o[shin + 2] - f.skel.prevO[shin + 2]) * 60;
    expect(went).toBeGreaterThan(0.1);
    f.pose.marching = false;
    f.loose.set('half');
    // the thigh that was coming up goes on coming up for a moment: it is not stopped in the air
    const thigh = (LP.LEG + up * 3) * 3, v = f.loose.doll.v;
    expect(Math.hypot(v[thigh], v[thigh + 1], v[thigh + 2])).toBeGreaterThan(0.05);
    let low = 0;
    // (Marching, the foot that pushes off rolls over its toes, which bend: counted as one stiff piece, as it is once
    // she is let go, its front is in the floor. It comes out of that at once, and is not thrown out.)
    const before = sunk(f);
    for (let k = 0; k < 900 && !f.loose.still; k++) {
      f.step(1);
      const under = sunk(f);
      expect(under).toBeLessThanOrEqual(before);
      if (k >= 3) low = Math.max(low, under);
    }
    expect(f.loose.still).toBe(true);
    expect(low).toBeLessThan(0.001);
    const a = hung();
    Array.from(a.doll.ang).forEach((v, i) => expect(f.loose.doll.ang[i]).toBeCloseTo(v, 2));
  });

  it('the same every time', () => {
    const once = () => { const f = hung(false); f.step(200); return Array.from(f.doll.ang); };
    expect(once()).toEqual(once());
  });
});

// ---- let go wholly

/** the bone each part goes with: a bone of the legs (skeleton.ts), or of the rig; -1 for the collarbones, which are of the chest */
function boneOf(f: ReturnType<typeof figure>, i: number): { o: Float64Array; q: Float64Array; rest: Float64Array; b: number } | null {
  if (i >= LP.LEG) return { o: f.skel.o, q: f.skel.q, rest: f.skel.restO, b: 1 + i - LP.LEG };
  if (i >= LP.ARM) { const s = i >= LP.ARM + 3 ? 1 : 0; return { o: f.rig.o, q: f.rig.q, rest: f.rig.restO, b: [UB.UPPER, UB.TWIST, UB.HAND][i - LP.ARM - s * 3] + s * ARM_BONES }; }
  return i >= LP.CLAV ? null : { o: f.rig.o, q: f.rig.q, rest: f.rig.restO, b: i };
}
/** how far under the floor the lowest of all of her is, as her bones have her (what is seen of her) */
function deep(f: ReturnType<typeof figure>): number {
  const parts = (f.loose as any).parts;
  let low = 0;
  for (let i = 0; i < LP.N; i++) {
    const at = boneOf(f, i), S = parts[i].soles as number[] | undefined;
    if (!at || !S) continue;
    const { o, rest, b } = at, q = Array.from(at.q.subarray(b * 4, b * 4 + 4)) as [number, number, number, number];
    const up = qrot([-q[0], -q[1], -q[2], q[3]], [0, 1, 0]), y = o[b * 3 + 1] - f.balance.floor - (up[0] * rest[b * 3] + up[1] * rest[b * 3 + 1] + up[2] * rest[b * 3 + 2]);
    for (let k = 0; k < S.length; k += 3) low = Math.max(low, -(y + up[0] * S[k] + up[1] * S[k + 1] + up[2] * S[k + 2]));
  }
  return low;
}
/** how far any bone is from where its part lies */
function astray(f: ReturnType<typeof figure>): number {
  const doll = f.loose.doll, parts = (f.loose as any).parts, p = [0, 0, 0];
  let far = 0;
  for (let i = 0; i < LP.N; i++) {
    const at = boneOf(f, i);
    if (!at) continue;
    doll.bone(i, at.rest.subarray(at.b * 3, at.b * 3 + 3), parts[i].com, p);
    far = Math.max(far, Math.hypot(p[0] - at.o[at.b * 3], p[1] - at.o[at.b * 3 + 1], p[2] - at.o[at.b * 3 + 2]));
  }
  return far;
}
/** by how much any joint is bent further than it goes, radians */
function wrenched(f: ReturnType<typeof figure>): number {
  const doll = f.loose.doll, joints = (doll as any).joints as { limit(a: number[], all: ArrayLike<number>): void }[];
  let most = 0;
  joints.forEach((j, k) => {
    const a = [doll.ang[k * 3], doll.ang[k * 3 + 1], doll.ang[k * 3 + 2]], to = [a[0], a[1], a[2]];
    j.limit(to, doll.ang);
    for (let c = 0; c < 3; c++) most = Math.max(most, Math.abs(to[c] - a[c]));
  });
  return most;
}
/** how far any part lies in another it can run into, beyond how they lie in each other as she stands */
function inOther(f: ReturnType<typeof figure>, onBones = false) {
  const d = f.loose.doll as any, bw = new Float64Array(d.bw.length);
  if (onBones) {
    // The visible limbs are rebuilt from the joint angles. Measure the contact there too,
    // including the small difference from the parts at the end of a loaded chain.
    const parts = (f.loose as any).parts;
    for (let i = 0; i < LP.N; i++) {
      const at = boneOf(f, i);
      if (!at) continue;
      const { o, rest, b } = at, balls = parts[i].balls as number[];
      const q = Array.from(at.q.subarray(b * 4, b * 4 + 4)) as [number, number, number, number];
      for (let k = 0; k < balls.length; k += 4) {
        const r = qrot(q, [balls[k] - rest[b * 3], balls[k + 1] - rest[b * 3 + 1], balls[k + 2] - rest[b * 3 + 2]]);
        for (let c = 0; c < 3; c++) bw[(d.ballAt[i] + k / 4) * 3 + c] = o[b * 3 + c] + r[c];
      }
    }
  } else d.balls(bw);
  const end = (part: number) => part >= LP.ARM && (part - LP.ARM) % 3 === 2;
  let most = 0, handOrFoot = 0;
  for (let p = 0; p < d.pairs.length; p += 2) {
    const a = d.pairs[p], b = d.pairs[p + 1], a0 = d.ballAt[a], a1 = d.ballAt[a + 1], b0 = d.ballAt[b], b1 = d.ballAt[b + 1], spare = d.allow[p / 2];
    for (let i = a0; i < a1; i++) for (let j = b0; j < b1; j++) {
      const r = d.ball[i * 4 + 3] + d.ball[j * 4 + 3] - (spare ? spare[(i - a0) * (b1 - b0) + j - b0] : 0);
      const depth = r - Math.hypot(bw[i * 3] - bw[j * 3], bw[i * 3 + 1] - bw[j * 3 + 1], bw[i * 3 + 2] - bw[j * 3 + 2]);
      most = Math.max(most, depth);
      if (end(a) || end(b)) handOrFoot = Math.max(handOrFoot, depth);
    }
  }
  return { most, handOrFoot };
}

/**
 * She has stood for half a second, `first` is done to her, and she is let go wholly: until nothing of her moves.
 * What became of her on the way is kept: how deep in the floor she was seen at the most, how far a bone was from
 * its part, how far a joint was wrenched, and how long it took.
 */
function lain(first: (f: ReturnType<typeof figure>) => void = () => {}) {
  const f = figure();
  f.step(30);
  const stood = { pelvis: { ...f.skel.pelvis }, leg: f.skel.leg.map((l) => ({ ...l })), o: Array.from(f.rig.o), feet: Array.from(f.skel.o) };
  first(f);
  f.loose.set('full');
  const worst = { deep: 0, astray: 0, wrenched: 0, rest: -1 };
  const watch = () => { worst.deep = Math.max(worst.deep, deep(f)); worst.astray = Math.max(worst.astray, astray(f)); worst.wrenched = Math.max(worst.wrenched, wrenched(f)); };
  for (let k = 0; k < 1500 && !f.loose.still; k++) { f.step(1); watch(); worst.rest = (k + 1) / 60; }
  return { ...f, stood, doll: f.loose.doll, worst, watch };
}

// A shove at the chest or hips, from any side, up to 40 newton seconds.
function pushed(n: number, skirt = false) {
  const rnd = dice(100 + n), a = 6.2832 * rnd(), by = 15 + 25 * rnd();
  return lain(({ loose }) => {
    if (skirt) loose.skirt(SKIRT_SUPPORT, Y_WAIST - LEN);
    loose.set('full');
    const part = n % 2 ? LP.CHEST : LP.PELVIS, i = part * 3;
    loose.knock(part, Array.from(loose.doll.x.subarray(i, i + 3)), [by * Math.cos(a), 5 * (rnd() - 0.5), by * Math.sin(a)], STEP);
  });
}

describe('let go wholly', () => {
  it('she sinks at the knees, comes down, and lies still on the floor', () => {
    const f = figure(), d = f.loose.doll;
    f.step(30);
    const stood = d.x[LP.PELVIS * 3 + 1];
    f.loose.set('full');
    expect(f.loose.slack).toBe('full');
    expect(f.loose.lies).toBe(true);
    f.step(18);
    // her knees have given, and she is on her way down: not gone over like a post
    expect(f.skel.leg[0].knee).toBeGreaterThan(0.3);
    expect(f.skel.leg[1].knee).toBeGreaterThan(0.3);
    expect(d.x[LP.PELVIS * 3 + 1]).toBeLessThan(stood - 0.02);
    let rest = -1, fast = 0;
    for (let k = 0; k < 1500 && !f.loose.still; k++) {
      f.step(1);
      rest = (k + 19) / 60;
      for (let i = 0; i < d.n; i++) fast = Math.max(fast, Math.hypot(d.v[i * 3], d.v[i * 3 + 1], d.v[i * 3 + 2]));
    }
    expect(f.loose.still).toBe(true);
    expect(rest).toBeGreaterThan(1);
    expect(rest).toBeLessThan(12);
    // (nothing of her was ever thrown: she went no faster than what falls from her height)
    expect(fast).toBeLessThan(7);
    // she lies: her hips, her chest and her head are down on the floor, none of them in it
    for (const i of [LP.PELVIS, LP.CHEST, LP.HEAD]) {
      expect(d.x[i * 3 + 1]).toBeGreaterThan(0.03);
      expect(d.x[i * 3 + 1]).toBeLessThan(0.30);
    }
    expect(deep(f)).toBeLessThan(0.004);
    // and what looks at her has gone down with her, and after her where she fell
    expect(f.loose.lift).toBeLessThan(-0.8);
    expect(Math.hypot(f.loose.aside[0], f.loose.aside[1])).toBeLessThan(1.2);
    // nothing more comes of it: left alone she lies as she lies
    const was = Array.from(d.x);
    f.step(120);
    expect(Array.from(d.x)).toEqual(was);
  });

  it('she stays one body: no joint goes further than it goes, no bone leaves its part, nothing of her goes through the floor or through her', () => {
    const f = lain();
    expect(f.worst.rest).toBeGreaterThan(0);
    expect(f.loose.still).toBe(true);
    // on the way down, under her own weight coming down on a joint, it gives for a moment: a wrist most, the hand
    // caught under her arm as that comes down
    expect(f.worst.wrenched).toBeLessThan(0.4);
    expect(f.worst.astray).toBeLessThan(0.05);
    expect(f.worst.deep).toBeLessThan(0.05);
    // and as she lies, by nothing to speak of
    expect(wrenched(f)).toBeLessThan(0.03);
    expect(astray(f)).toBeLessThan(0.008);
    expect(deep(f)).toBeLessThan(0.004);
    expect(inOther(f).most).toBeLessThan(0.005);
    expect(inOther(f, true).most).toBeLessThan(0.005);
    f.body.skin(f.skel);
    expect(legsIntersect(f.body)).toBe(false);
    // every bone as long as it is
    for (let s = 0; s < 2; s++) {
      const o = f.skel.o, c = (1 + s * 3) * 3, r0 = f.skel.restO;
      for (const b of [c, c + 3]) expect(Math.hypot(o[b + 3] - o[b], o[b + 4] - o[b + 1], o[b + 5] - o[b + 2])).toBeCloseTo(Math.hypot(r0[b + 3] - r0[b], r0[b + 4] - r0[b + 1], r0[b + 5] - r0[b + 2]), 6);
    }
    const o = f.rig.o, r0 = f.rig.restO;
    for (const [a, b] of [[UB.PELVIS, UB.SPINE], [UB.SPINE, UB.CHEST], [UB.CHEST, UB.NECK], [UB.NECK, UB.HEAD], [UB.UPPER, UB.FORE], [UB.FORE, UB.HAND]]) {
      expect(Math.hypot(o[b * 3] - o[a * 3], o[b * 3 + 1] - o[a * 3 + 1], o[b * 3 + 2] - o[a * 3 + 2])).toBeCloseTo(Math.hypot(r0[b * 3] - r0[a * 3], r0[b * 3 + 1] - r0[a * 3 + 1], r0[b * 3 + 2] - r0[a * 3 + 2]), 6);
    }
  });

  it('however she is pushed as she is let go, she comes to rest, and as one body', () => {
    for (let n = 0; n < 8; n++) {
      const f = pushed(n);
      expect(f.loose.still).toBe(true);
      expect(f.worst.rest).toBeLessThan(20);
      expect(f.worst.wrenched).toBeLessThan(0.4);
      expect(f.worst.astray).toBeLessThan(0.05);
      expect(f.worst.deep).toBeLessThan(0.05);
      expect(wrenched(f)).toBeLessThan(0.03);
      expect(deep(f)).toBeLessThan(0.004);
      f.body.skin(f.skel);
      expect(legsIntersect(f.body), `shove ${n}`).toBe(false);
      for (const contact of [inOther(f), inOther(f, true)]) {
        expect(contact.most).toBeLessThan(0.008);
        expect(contact.handOrFoot).toBeLessThan(0.005);
      }
      for (const i of [LP.PELVIS, LP.HEAD]) expect(f.doll.x[i * 3 + 1]).toBeLessThan(0.45);
      for (let i = 0; i < f.doll.n * 3; i++) expect(Number.isFinite(f.doll.x[i])).toBe(true);
    }
  });

  it('a hand takes her by the chest and lifts her, and let go she falls again', () => {
    const f = lain(), d = f.doll, c = LP.CHEST * 3, at = [d.x[c], d.x[c + 1], d.x[c + 2]];
    expect(f.loose.grab(LP.CHEST, at)).toBe(true);
    for (let k = 0; k < 240; k++) {
      const t = Math.min(1, k / 90);
      f.loose.dragTo([at[0] * (1 - t), at[1] + (1.45 - at[1]) * t, at[2] * (1 - t)]);
      f.step(1);
      f.watch();
    }
    // her chest is up where the hand is, and the rest of her hangs from it: her hips under it, off the floor
    expect(d.x[c + 1]).toBeGreaterThan(1.2);
    expect(d.x[LP.PELVIS * 3 + 1]).toBeGreaterThan(0.6);
    expect(d.x[LP.PELVIS * 3 + 1]).toBeLessThan(d.x[c + 1]);
    expect(f.loose.still).toBe(false);
    f.loose.release();
    for (let k = 0; k < 1500 && !f.loose.still; k++) { f.step(1); f.watch(); }
    expect(f.loose.still).toBe(true);
    expect(d.x[c + 1]).toBeLessThan(0.45);
    expect(f.worst.wrenched).toBeLessThan(0.4);
    expect(f.worst.deep).toBeLessThan(0.05);
    expect(deep(f)).toBeLessThan(0.004);
  });

  it('a hand that goes by the picture does not take her along with it: what the camera goes by waits while she is held', () => {
    const f = lain(), d = f.doll, p = LP.PELVIS * 3, c = LP.CHEST * 3, at = [d.x[p], d.x[p + 1], d.x[p + 2]];
    const lift = f.loose.lift, aside = [...f.loose.aside];
    expect(f.loose.grab(LP.PELVIS, at)).toBe(true);
    // The hand is where it is in the picture: so the place it asks for in the room goes wherever the picture goes.
    // (A picture that went after her took the hand along, and the hand her: held by a hand that was not quite still
    // she slid on over the floor, 0.2 m a second.)
    const to = [at[0] + 0.25, at[1] + 0.25, at[2]];
    for (let k = 0; k < 360; k++) {
      f.loose.dragTo([to[0] + f.loose.aside[0] - aside[0], to[1] + f.loose.lift - lift, to[2] + f.loose.aside[1] - aside[1]]);
      f.step(1);
    }
    const far = Math.hypot(d.x[p] - to[0], d.x[p + 1] - to[1], d.x[p + 2] - to[2]);
    // she has gone where the hand asked, and no further (short of it by what the hand gives under her weight: 0.08 m; she was 1.9 m off)
    expect(far).toBeLessThan(0.15);
    expect(f.loose.lift).toBe(lift);
    expect(f.loose.aside).toEqual(aside);
    // let go, the picture goes after her again: to where she lies now
    f.loose.release();
    for (let k = 0; k < 1500 && !f.loose.still; k++) f.step(1);
    expect(f.loose.still).toBe(true);
    f.step(180);
    const parts = (f.loose as any).parts as { com: number[] }[];
    const gone = (k: number) => (d.x[p + k] - parts[LP.PELVIS].com[k] + d.x[c + k] - parts[LP.CHEST].com[k]) / 2;
    expect(Math.hypot(f.loose.aside[0] - aside[0], f.loose.aside[1] - aside[1])).toBeGreaterThan(0.03);
    expect(f.loose.lift).toBeCloseTo(gone(1), 3);
    expect(f.loose.aside[0]).toBeCloseTo(gone(0), 3);
    expect(f.loose.aside[1]).toBeCloseTo(gone(2), 3);
  });

  it('taken by the trunk she is lifted off the floor, and hangs as she hangs let go by half', () => {
    const f = lain();
    f.loose.set('half');
    expect(f.loose.slack).toBe('half');
    expect(f.loose.lies).toBe(true);
    // (her trunk is held now: there is nothing of it to take)
    expect(f.loose.grab(LP.CHEST, [0, 1.3, 0])).toBe(false);
    let low = 0, jump = 0, last = Array.from(f.rig.o);
    for (let k = 0; k < 1800 && !f.loose.still; k++) {
      f.step(1);
      low = Math.max(low, deep(f));
      for (let i = 0; i < UB.CLAV * 3; i++) jump = Math.max(jump, Math.abs(f.rig.o[i] - last[i]));
      last = Array.from(f.rig.o);
    }
    expect(f.loose.still).toBe(true);
    expect(f.loose.lies).toBe(false);
    expect(low).toBeLessThan(0.02);
    // (she is lifted, not thrown: no bone of her trunk goes further in a step than at two metres a second)
    expect(jump).toBeLessThan(0.035);
    const P = f.skel.pelvis;
    expect(P.x).toBeCloseTo(0, 9); expect(P.y).toBeCloseTo(0.15, 9); expect(P.z).toBeCloseTo(0, 9);
    expect(Math.abs(f.skel.q[3])).toBeCloseTo(1, 9);
    expect(f.loose.lift).toBeCloseTo(0.15, 9);
    expect(f.loose.aside[0]).toBeCloseTo(0, 9); expect(f.loose.aside[1]).toBeCloseTo(0, 9);
    const first = hung();
    Array.from(first.doll.ang).forEach((v, i) => expect(f.doll.ang[i]).toBeCloseTo(v, 2));
    first.rig.o.forEach((v, i) => { if (i < UB.CLAV * 3) expect(f.rig.o[i]).toBeCloseTo(v, 4); });
  });

  it('and told to stand she is lifted first, and stands again as she stood', () => {
    const f = lain();
    f.loose.set('off');
    // (not at once: from the floor she is taken up to where she hangs)
    expect(f.loose.phase).toBe('in');
    expect(f.loose.slack).toBe('half');
    let low = 0, steps = 0;
    for (; steps < 1200 && f.loose.phase !== 'off'; steps++) { f.step(1); low = Math.max(low, deep(f)); }
    expect(f.loose.phase).toBe('off');
    expect(steps / 60).toBeLessThan(8);
    expect(low).toBeLessThan(0.02);
    f.step(60);
    expect(f.rig.limp).toBe(null);
    expect(f.skel.pelvisQ).toBe(null);
    expect(f.loose.lift).toBe(0);
    expect(Math.hypot(f.loose.aside[0], f.loose.aside[1])).toBe(0);
    expect(sunk(f)).toBeLessThan(1e-9);
    for (const k of ['x', 'y', 'z', 'roll', 'yaw', 'pitch'] as const) expect(f.skel.pelvis[k]).toBeCloseTo(f.stood.pelvis[k], 4);
    for (let s = 0; s < 2; s++) for (const k of ['flex', 'abd', 'twist', 'knee', 'ankle'] as const) expect(f.skel.leg[s][k]).toBeCloseTo(f.stood.leg[s][k], 4);
    f.stood.o.forEach((v, i) => expect(f.rig.o[i]).toBeCloseTo(v, 4));
    // and asked to lie again before she is up, she is let fall from where she has been lifted to
    f.loose.set('full');
    for (let k = 0; k < 1500 && !f.loose.still; k++) f.step(1);
    f.loose.set('off');
    f.step(40);
    expect(f.loose.phase).toBe('in');
    f.loose.set('full');
    expect(f.loose.slack).toBe('full');
    for (let k = 0; k < 1500 && !f.loose.still; k++) f.step(1);
    expect(f.loose.still).toBe(true);
    expect(f.loose.phase).toBe('in');
    expect(deep(f)).toBeLessThan(0.004);
  });

  it('let go by half first, she falls from where she hangs; and let go as she marches, from her stride', () => {
    const a = hung();
    a.loose.set('full');
    expect(a.loose.slack).toBe('full');
    for (let k = 0; k < 1500 && !a.loose.still; k++) a.step(1);
    expect(a.loose.still).toBe(true);
    expect(a.doll.x[LP.PELVIS * 3 + 1]).toBeLessThan(0.3);
    expect(deep(a)).toBeLessThan(0.004);
    expect(wrenched(a)).toBeLessThan(0.03);
    const b = lain((g) => {
      g.pose.marching = true;
      for (let k = 0; k < 300 && !(g.skel.leg[0].knee > 0.4 || g.skel.leg[1].knee > 0.4); k++) g.step(1);
      g.pose.marching = false;
    });
    expect(b.loose.still).toBe(true);
    expect(b.doll.x[LP.PELVIS * 3 + 1]).toBeLessThan(0.3);
    expect(b.worst.wrenched).toBeLessThan(0.4);
    expect(deep(b)).toBeLessThan(0.004);
  });

  it('the same every time', () => {
    const once = () => { const f = lain(); return Array.from(f.doll.x).concat(Array.from(f.doll.q)); };
    expect(once()).toEqual(once());
  });
});

describe('falling in the fitted dress', () => {
  it.each([2, 6])('separates the lower legs and feet when a fall leaves them crossed (shove %i)', (n) => {
    const f = pushed(n, true);
    expect(f.loose.still).toBe(true);
    f.body.skin(f.skel);
    expect(legsIntersect(f.body)).toBe(false);
  });

  // A shove in either direction lands her on a hip, one side with the bow under it.
  it.each([36, -32])('keeps the cloth, waistband and ribbons above the floor throughout a %i N s shove and recovery', (push) => {
    const { skel, body, loose, step } = figure();
    const col = new BodyCollider(), skirt = new Skirt();
    col.bind(skel.o, skel.R, skel.restO);
    loose.skirt(SKIRT_SUPPORT, Y_WAIST - LEN);
    step(30);
    body.skin(skel);
    skirt.skin = body;
    skirt.settle(col, skel, 60);
    const sash = new Sash(skirt), g = makeWaistband().geometry;
    const pos = g.attributes.position.array as Float32Array, nrm = g.attributes.normal.array as Float32Array;
    const rest = { pos: pos.slice(), nrm: nrm.slice() };
    function low(P: ArrayLike<number>, from = 0, end = P.length / 3) {
      let y = Infinity;
      for (let i = from * 3 + 1; i < end * 3; i += 3) y = Math.min(y, P[i]);
      return y;
    }
    loose.set('full');
    const c = LP.CHEST * 3;
    loose.knock(LP.CHEST, Array.from(loose.doll.x.subarray(c, c + 3)), [push, 0, 0], STEP);
    let seam = Infinity, cloth = Infinity, trims = Infinity, surface = Infinity;
    for (let i = 0; i < 180; i++) {
      if (i === 120) loose.set('off');
      step();
      body.skin(skel);
      let move = 0;
      for (let k = 0; k < body.n * 3; k += 15) {
        const p = body.pos, q = body.prevPos;
        move = Math.max(move, Math.abs(p[k] - q[k]) + Math.abs(p[k + 1] - q[k + 1]) + Math.abs(p[k + 2] - q[k + 2]));
      }
      skirt.step(STEP, col, skel, move);
      skirt.updateNormals();
      skirt.updatePleats();
      poseBand(skel, skirt.bandRise, rest, pos, nrm);
      sash.seat(skel.o, skel.R, skel.restO);
      sash.show(1);
      sash.ride(skirt);
      seam = Math.min(seam, low(skirt.pos, 0, SU));
      cloth = Math.min(cloth, low(skirt.pos, SU, skirt.n));
      surface = Math.min(surface, low(skirt.rPos));
      trims = Math.min(trims, low(pos), low(sash.mesh.geometry.attributes.position.array), low(sash.ends.geometry.attributes.position.array));
    }
    expect(seam).toBeGreaterThanOrEqual(CLOTH_FLOOR - 1e-7);
    expect(cloth).toBeCloseTo(CLOTH_FLOOR, 6);
    expect(surface).toBeCloseTo(CLOTH_FLOOR, 6);
    expect(trims).toBeGreaterThanOrEqual(TRIM_FLOOR - 1e-7);
    expect(low(skirt.pos, 0, SU)).toBeGreaterThan(seam + 0.1);
  });
});
