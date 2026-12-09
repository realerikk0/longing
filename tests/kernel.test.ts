// The skirt's inner loops in WebAssembly (src/sim/skirtKernel.c) against the script they stand
// in for (Skirt.integrate() and Skirt.solve(); for cloth in a hand Skirt.applyGrab() and
// Skirt.solveCells()): npm test
//
// 1. What is carried along (skirtKernelCode.ts) was built from the source as it is now.
// 2. A substep by the kernel leaves the cloth where a substep in script leaves it, to within
//    what single precision makes of it: with the cloth whole, and torn.
// 3. Whole steps (with the body in the way) stay together as long as nothing is decided
//    differently, and the cloth comes to rest in the same shape.
// 4. Without a kernel the skirt works itself out in script, to the same numbers exactly.
// 5. In a hand the same holds of a substep, whole cloth and torn; and the kernel finds the very
//    threads about to give that the script finds, in the same order (it works several rows at
//    once where the script goes cell after cell: see cells() in skirtKernel.c).
// 6. Pulled the same way, the cloth tears as much in the kernel as in script.
// 7. A hand that holds more than the kernel has room for is worked in script.
// 8. No particle is carried on faster than it may be (SPEED_MOST in skirt.ts), and none of a rag
//    faster than a rag may (RAG_MOST): in the kernel as in script.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { BodyMesh } from '../src/body/bodyMesh';
import { Balance } from '../src/body/balance';
import { Flesh } from '../src/body/flesh';
import { PoseController } from '../src/body/ik';
import { BodyCollider } from '../src/body/sdf';
import { Skeleton } from '../src/body/skeleton';
import { Skirt, SU, SV } from '../src/sim/skirt';
import { KERNEL_FROM } from '../src/sim/skirtKernelCode';

/* eslint-disable @typescript-eslint/no-explicit-any */
const STEP = 1 / 60, H = STEP / 8;

const body = new BodyMesh(), skel = new Skeleton(), col = new BodyCollider();
col.bind(skel.o, skel.R, skel.restO);
const pose = new PoseController(skel), balance = new Balance(skel, body);
body.flesh = new Flesh(body);
balance.alive = 0;

/** the body a step on (it stands still); how far it moved */
function bodyStep(): number {
  pose.update(STEP);
  balance.pull = null;
  balance.update(STEP);
  skel.update();
  body.skin(skel);
  let most = 0;
  const p = body.pos, q = body.prevPos;
  for (let v = 0; v < body.n * 3; v += 15) most = Math.max(most, Math.abs(p[v] - q[v]) + Math.abs(p[v + 1] - q[v + 1]) + Math.abs(p[v + 2] - q[v + 2]));
  return most;
}
for (let i = 0; i < 3; i++) bodyStep();

function skirt(script: boolean): Skirt {
  const s = new Skirt();
  s.skin = body;
  s.script = script;
  return s;
}

/** how far apart the particles of two skirts are, at the most (metres) */
function apart(a: Skirt, b: Skirt): number {
  expect(a.n).toBe(b.n);
  let most = 0;
  for (let k = 0; k < a.n * 3; k++) {
    const d = Math.abs(a.pos[k] - b.pos[k]);
    expect(d).not.toBeNaN();
    if (d > most) most = d;
  }
  return most;
}

/** one substep of a skirt and nothing else, by the kernel or in script; how far its most strained thread was strained, and how low it hangs */
function substep(s: Skirt, went: boolean): { strain: number; low: number } {
  const x = s as any;
  if (!s.script) {
    if (x.linkDirty) x.relink();
    x.kern.tune(x.restV, x.openH, x.bendH / 12, x.shearC, x.bendV, 1 / 26, 1 / 5, 9.81, 7.0, 0.5, 25, 6);
    return { strain: x.kern.advance(s.n, H, went), low: x.kern.low };
  }
  x.evStrain = 0;
  x.integrate(H, went);
  x.nCand = 0;
  x.solve();
  return { strain: x.evStrain, low: x.lowY };
}

/** one substep in a hand and nothing else, by the kernel or in script, with threads free to give or not; the same, and how many are about to give */
function heldSubstep(s: Skirt, went: boolean, tears: boolean): { strain: number; low: number; found: number } {
  const x = s as any;
  if (!s.script) {
    if (x.linkDirty) x.relink();
    x.kern.tune(x.restV, x.openH, x.bendH / 12, x.shearC, x.bendV, 1 / 26, 1 / 5, 9.81, 7.0, 0.5, 25, 6);
    x.kern.grip(true, x.grabAt[0], x.grabAt[1], x.grabAt[2], s.strength);
    const strain = x.kern.advanceHeld(s.n, H, went, tears);
    return { strain, low: x.kern.low, found: x.kern.found };
  }
  x.evStrain = 0;
  x.nCand = 0;
  x.integrate(H, went);
  x.applyGrab();
  x.solveCells();
  // (the script lists the threads about to give in every substep, and uses the list in every third)
  return { strain: x.evStrain, low: x.lowY, found: tears ? x.nCand : 0 };
}

/**
 * Two skirts in the same state, one for the kernel and one for the script, each in a hand: the
 * state a pull has come to after `frames` steps of it, with the hand moved `on` from there.
 */
function inHand(row: number, column: number, by: number[], over: number, frames: number, on: number[], strength: number): { a: Skirt; b: Skirt; gave: number } {
  const a = skirt(false), b = skirt(true);
  a.strength = b.strength = strength;
  a.settle(col, skel, 60);
  const o = (row * SU + column) * 3, from = [a.pos[o], a.pos[o + 1], a.pos[o + 2]];
  expect(a.grab(from)).toBe(true);
  for (let i = 1; i <= frames; i++) {
    const t = Math.min(1, i / over);
    a.moveGrab([from[0] + by[0] * t, from[1] + by[1] * t, from[2] + by[2] * t]);
    a.step(STEP, col, skel, bodyStep());
  }
  const gave = a.evSplits, hand = ((a as any).grabAt as number[]).slice();
  a.release();
  const snap = a.snapshot();
  for (const s of [a, b]) {
    s.restore(snap);
    expect(s.grab(hand)).toBe(true);
    (s as any).grabAt = [hand[0] + on[0], hand[1] + on[1], hand[2] + on[2]];
  }
  expect(apart(a, b)).toBe(0);
  expect((a as any).kernHolds).toBe(true);
  return { a, b, gave };
}

/** three substeps in a hand, by the kernel and in script: the cloth is left in the same place, and the same threads are about to give */
function sameInHand(a: Skirt, b: Skirt): number[] {
  const found: number[] = [];
  for (const [went, tears] of [[false, true], [true, false], [true, true]]) {
    const ka = heldSubstep(a, went, tears), kb = heldSubstep(b, went, tears);
    expect(apart(a, b)).toBeLessThan(1e-6);
    expect(Math.abs(ka.low - kb.low)).toBeLessThan(1e-6);
    expect(Math.abs(ka.strain - kb.strain)).toBeLessThan(1e-4 * Math.max(1, kb.strain));
    expect(ka.found).toBe(kb.found);
    const xa = a as any, xb = b as any;
    for (let k = 0; k < kb.found; k++) {
      expect(xa.candA[k]).toBe(xb.candA[k]);
      expect(xa.candB[k]).toBe(xb.candB[k]);
      expect(Math.abs(xa.candS[k] - xb.candS[k]) / xb.candS[k]).toBeLessThan(1e-4);
    }
    if (tears) found.push(kb.found);
  }
  return found;
}

/** pull the cloth by a particle, hold it, and let go; how many threads gave */
function pull(s: Skirt, row: number, column: number, by: number[], frames: number, hold: number): number {
  const o = (row * SU + column) * 3, from = [s.pos[o], s.pos[o + 1], s.pos[o + 2]];
  expect(s.grab(from)).toBe(true);
  const before = s.evSplits;
  for (let i = 1; i <= frames + hold; i++) {
    const t = Math.min(1, i / frames);
    s.moveGrab([from[0] + by[0] * t, from[1] + by[1] * t, from[2] + by[2] * t]);
    s.step(STEP, col, skel, bodyStep());
  }
  s.release();
  return s.evSplits - before;
}

/** mean distance from the axis and mean height of a row of particles (metres) */
function row(s: Skirt, r: number): number[] {
  let rad = 0, y = 0;
  for (let i = 0; i < SU; i++) {
    const o = (r * SU + i) * 3;
    rad += Math.hypot(s.pos[o], s.pos[o + 2]);
    y += s.pos[o + 1];
  }
  return [rad / SU, y / SU];
}

describe('skirt kernel', () => {
  it('is built from skirtKernel.c as it is now (else: npm run build:kernel)', () => {
    const src = readFileSync(fileURLToPath(new URL('../src/sim/skirtKernel.c', import.meta.url)));
    expect(createHash('sha256').update(src).digest('hex')).toBe(KERNEL_FROM);
  });

  it('is there, one to a skirt', () => {
    const a = new Skirt() as any, b = new Skirt() as any;
    expect(a.kern).not.toBeNull();
    expect(b.kern).not.toBeNull();
    expect(a.kern).not.toBe(b.kern);
    expect(a.pos.buffer).not.toBe(b.pos.buffer);
  });

  it('moves whole cloth on as the script does', () => {
    const a = skirt(false), b = skirt(true);
    a.settle(col, skel, 30);
    // (falling still, and lying on the body)
    const snap = a.snapshot();
    a.restore(snap);
    b.restore(snap);
    expect(apart(a, b)).toBe(0);
    for (const went of [false, true, true]) {
      const ka = substep(a, went), kb = substep(b, went);
      expect(apart(a, b)).toBeLessThan(1e-6);
      expect(Math.abs(ka.low - kb.low)).toBeLessThan(1e-6);
      expect(Math.abs(ka.strain - kb.strain)).toBeLessThan(1e-4);
    }
    // the first row is the seam, which is held
    for (let k = 0; k < SU * 3; k++) expect(a.pos[k]).toBe(snap.pos[k]);
  });

  it('moves torn cloth on as the script does', () => {
    const a = skirt(false), b = skirt(true);
    a.settle(col, skel, 60);
    expect(pull(a, 18, 84, [0, -0.25, 0.3], 24, 20)).toBeGreaterThan(20);
    expect(pull(a, 24, 20, [0.3, -0.1, 0.1], 20, 25)).toBeGreaterThan(20);
    expect(a.damaged).toBe(true);
    const snap = a.snapshot();
    a.restore(snap);
    b.restore(snap);
    for (const went of [false, true, true]) {
      const ka = substep(a, went), kb = substep(b, went);
      expect(apart(a, b)).toBeLessThan(1e-6);
      expect(Math.abs(ka.low - kb.low)).toBeLessThan(1e-6);
      // (threads are strained many times over just after a pull: the two count the same)
      expect(kb.strain).toBeGreaterThan(1.1);
      expect(Math.abs(ka.strain - kb.strain) / kb.strain).toBeLessThan(1e-4);
    }
  });

  it('takes whole steps as the script does, and comes to rest in the same shape', () => {
    const a = skirt(false), b = skirt(true);
    for (let i = 1; i <= 100; i++) {
      a.step(STEP, col, skel, 0);
      b.step(STEP, col, skel, 0);
      // (a step is eight substeps and the body in the way: two microns, as long as nothing is decided differently)
      if (i <= 2) expect(apart(a, b)).toBeLessThan(5e-6);
    }
    // (by then a fold here and there has been laid a little differently)
    expect(apart(a, b)).toBeLessThan(3e-4);
    for (let r = 2; r < SV; r += 2) {
      const ra = row(a, r), rb = row(b, r);
      expect(Math.abs(ra[0] - rb[0])).toBeLessThan(2e-5);
      expect(Math.abs(ra[1] - rb[1])).toBeLessThan(2e-5);
    }
    // and both fall asleep, at the same time
    let slept = [-1, -1];
    for (let i = 0; i < 600 && (slept[0] < 0 || slept[1] < 0); i++) {
      a.step(STEP, col, skel, 0);
      b.step(STEP, col, skel, 0);
      if (a.asleep && slept[0] < 0) slept[0] = i;
      if (b.asleep && slept[1] < 0) slept[1] = i;
    }
    expect(slept[0]).toBeGreaterThan(0);
    expect(Math.abs(slept[0] - slept[1])).toBeLessThanOrEqual(5);
  });

  it('moves whole cloth in a hand on as the script does', () => {
    // the hem lifted at the back, and held out at the side: strained, and nothing gives
    for (const [column, by, on] of [[84, [0, 0.2, -0.1], [0, 0.01, 0]], [42, [0.12, 0.05, 0], [0.02, 0, 0]]] as [number, number[], number[]][]) {
      const { a, b, gave } = inHand(29, column, by, 30, 40, on, 2.2);
      expect(gave).toBe(0);
      expect(sameInHand(a, b)).toEqual([0, 0]);
      // (pulled: its threads are strained)
      expect((b as any).evStrain).toBeGreaterThan(1.2);
    }
  });

  it('moves torn cloth in a hand on as the script does, and finds the same threads about to give', () => {
    // early in a pull that tears, and late in it: by then more threads are about to give than are listed
    const early = inHand(18, 84, [0, -0.25, 0.3], 24, 12, [0, -0.01, 0.012], 1);
    expect(early.gave).toBeGreaterThan(10);
    const few = sameInHand(early.a, early.b);
    expect(Math.min(...few)).toBeGreaterThan(20);
    const late = inHand(18, 84, [0, -0.25, 0.3], 24, 30, [0, -0.02, 0.02], 1);
    expect(late.gave).toBeGreaterThan(50);
    expect(sameInHand(late.a, late.b)).toEqual([48, 48]);
    // and with cloth that gives more easily, torn elsewhere
    const weak = inHand(12, 30, [0.3, 0.2, 0.25], 16, 14, [0.03, 0.02, 0.02], 0.5);
    expect(weak.gave).toBeGreaterThan(20);
    expect(Math.min(...sameInHand(weak.a, weak.b))).toBeGreaterThan(20);
  });

  it('tears as much in a hand as the script does', () => {
    const gave = [0, 0];
    for (const script of [false, true]) {
      const s = skirt(script);
      s.settle(col, skel, 60);
      gave[script ? 1 : 0] = pull(s, 18, 84, [0, -0.25, 0.3], 24, 20) + pull(s, 24, 20, [0.3, -0.1, 0.1], 20, 25);
    }
    expect(gave[1]).toBeGreaterThan(100);
    // (which thread gives next hangs on the last bit of a number, so the two part ways; taken a cell
    // or two at a time and not cell after cell, the cloth tears half as much again)
    expect(Math.abs(gave[0] - gave[1]) / gave[1]).toBeLessThan(0.15);
  }, 30000);

  it('carries no particle on faster than it may, nor one of a rag than a rag may, as the script does', () => {
    const a = skirt(false), b = skirt(true), c = skirt(true);
    a.settle(col, skel, 30);
    const snap = a.snapshot();
    // Two patches of the hem, at the side and at the back, thrown outward at 40 to 360 m/s, as threads strained
    // many times over throw what they hold: left to it they would be 8 to 75 cm away a substep on. The one at the
    // back is as if torn off.
    const thrown: number[] = [], rag: number[] = [];
    for (const first of [40, 82]) for (let r = 23; r < 28; r++) for (let i = first; i < first + 5; i++) {
      const p = r * SU + i, o = p * 3, sp = 40 * (1 + (r - 23) + (i - first));
      const out = Math.hypot(snap.pos[o], snap.pos[o + 2]);
      snap.vel[o] = (snap.pos[o] / out) * sp; snap.vel[o + 1] = 0.3 * sp; snap.vel[o + 2] = (snap.pos[o + 2] / out) * sp;
      (first === 40 ? thrown : rag).push(p);
    }
    for (const s of [a, b, c]) {
      s.restore(snap);
      for (const p of rag) (s as any).loose[p] = 1;
    }
    expect(apart(a, b)).toBe(0);
    // in script, moved on and nothing else: 25 m/s and 6 m/s, to the last bit of a number; and nothing else faster
    (c as any).integrate(H, false);
    const went = (p: number): number => Math.hypot(c.pos[p * 3] - snap.pos[p * 3], c.pos[p * 3 + 1] - snap.pos[p * 3 + 1], c.pos[p * 3 + 2] - snap.pos[p * 3 + 2]) / H;
    for (const p of thrown) expect(went(p)).toBeCloseTo(25, 3);
    for (const p of rag) expect(went(p)).toBeCloseTo(6, 3);
    for (let p = SU; p < c.n; p++) expect(went(p)).toBeLessThan(25.001);
    // and the kernel leaves the cloth where the script leaves it: thrown, and fetched back by its threads
    for (const w of [false, true, true]) {
      const ka = substep(a, w), kb = substep(b, w);
      expect(apart(a, b)).toBeLessThan(1e-6);
      expect(kb.strain).toBeGreaterThan(2);
      expect(Math.abs(ka.strain - kb.strain) / kb.strain).toBeLessThan(1e-4);
    }
    // (they went where they were thrown, as far as they might)
    const o = thrown[12] * 3;
    expect(Math.hypot(b.pos[o] - snap.pos[o], b.pos[o + 2] - snap.pos[o + 2])).toBeGreaterThan(0.02);
  });

  it('leaves a hand that holds more than it has room for to the script', () => {
    const a = skirt(false), b = skirt(true);
    const kern = (a as any).kern;
    expect(kern.hold(new Array(1025).fill(SU), new Array(3075).fill(0), new Array(1025).fill(0.5))).toBe(false);
    expect(kern.hold([SU, SU + 1], [0, 0, 0, 0, 0, 0], [0.5, 0.5])).toBe(true);
    // (two skirts as they are made, so that nothing but the hand has ever been worked in either)
    const o = (29 * SU + 42) * 3, from = [a.pos[o], a.pos[o + 1], a.pos[o + 2]];
    for (const s of [a, b]) expect(s.grab(from)).toBe(true);
    expect((a as any).kernHolds).toBe(true);
    // as if the kernel had refused it
    (a as any).kernHolds = false;
    for (let i = 1; i <= 5; i++) {
      for (const s of [a, b]) {
        s.moveGrab([from[0] + 0.01 * i, from[1], from[2]]);
        s.step(STEP, col, skel, 0);
      }
    }
    expect(a.n).toBe(b.n);
    for (let k = 0; k < a.n * 3; k++) expect(a.pos[k]).toBe(b.pos[k]);
  });

  it('is done without where there is none: the same numbers in script', async () => {
    const b = skirt(true);
    for (let i = 0; i < 20; i++) b.step(STEP, col, skel, 0);
    vi.resetModules();
    vi.doMock('../src/sim/skirtKernel', () => ({ openKernel: () => null }));
    const bare = new (await import('../src/sim/skirt')).Skirt();
    vi.doUnmock('../src/sim/skirtKernel');
    expect((bare as any).kern).toBeNull();
    expect(bare.pos.buffer).not.toBe(b.pos.buffer);
    bare.skin = body;
    for (let i = 0; i < 20; i++) bare.step(STEP, col, skel, 0);
    expect(bare.n).toBe(b.n);
    for (let k = 0; k < b.n * 3; k++) expect(bare.pos[k]).toBe(b.pos[k]);
  });
});
