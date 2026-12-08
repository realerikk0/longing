// The skirt's inner loops in WebAssembly (src/sim/skirtKernel.c) against the script they stand
// in for (Skirt.integrate() and Skirt.solve()): npm test
//
// 1. What is carried along (skirtKernelCode.ts) was built from the source as it is now.
// 2. A substep by the kernel leaves the cloth where a substep in script leaves it, to within
//    what single precision makes of it: with the cloth whole, and torn.
// 3. Whole steps (with the body in the way) stay together as long as nothing is decided
//    differently, and the cloth comes to rest in the same shape.
// 4. Without a kernel the skirt works itself out in script, to the same numbers exactly.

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
    x.kern.tune(x.restV, x.openH, x.bendH / 12, x.shearC, x.bendV, 1 / 26, 1 / 5, 9.81, 7.0, 0.5);
    return { strain: x.kern.advance(s.n, H, went), low: x.kern.low };
  }
  x.evStrain = 0;
  x.integrate(H, went);
  x.nCand = 0;
  x.solve();
  return { strain: x.evStrain, low: x.lowY };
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
