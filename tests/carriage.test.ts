// Holds the head and the arms to how they are to be carried: she turns part of the way to who
// looks at her, no further than she still can be seen from the side, and not at all to who stands
// behind her; the arms swing against the legs and open when one is lifted; and all of it comes to
// rest when she does.

import { describe, expect, it } from 'vitest';
import { Carriage } from '../src/body/carriage';
import { UP } from '../src/body/figure';
import { Skeleton } from '../src/body/skeleton';
import { ARM_BONES, UB, UpperRig } from '../src/body/upperBody';

const STEP = 1 / 60;
/** she is looked at from `az` round her (0: from before, + from her left), at a height, for so many seconds; stirring so little that only the turning is seen */
function looked(az: number, high = UP.vertex - 0.12, seconds = 4, was?: { rig: UpperRig; skel: Skeleton; carriage: Carriage }) {
  const skel = was?.skel ?? new Skeleton(), rig = was?.rig ?? new UpperRig(skel), carriage = was?.carriage ?? new Carriage(rig), eye = { x: 3 * Math.sin(az), y: high, z: 3 * Math.cos(az) };
  for (let i = 0; i < seconds * 60; i++) { carriage.update(STEP, skel, eye, 1e-9, 0); rig.update(skel); }
  return { rig, skel, carriage, eye };
}
const DEG = Math.PI / 180;
/** how her arms hang when nothing moves them */
const HANGS = new UpperRig(new Skeleton()).arm;

describe('how she carries herself', () => {
  it('turns her head half of the way to who looks at her, and at most 12 degrees', () => {
    const { rig } = looked(12 * DEG);
    expect(rig.look[0]).toBeGreaterThan(4.5 * DEG);
    expect(rig.look[0]).toBeLessThan(6.5 * DEG);
    for (const az of [30, 60, 75]) expect(looked(az * DEG).rig.look[0]).toBeGreaterThan(8 * DEG);
    for (const az of [30, 60, 90, 120]) expect(looked(az * DEG).rig.look[0]).toBeLessThan(12.1 * DEG);
    // (the same to either side)
    expect(looked(-0.5).rig.look[0]).toBeCloseTo(-looked(0.5).rig.look[0], 6);
  });
  it('looks straight ahead when looked at from behind', () => {
    for (const az of [125, 180, -150]) expect(Math.abs(looked(az * DEG).rig.look[0])).toBeLessThan(0.1 * DEG);
  });
  it('bows to who looks from below and looks up to who looks from above, by 8 degrees at most', () => {
    const low = looked(0, 0.9).rig.look[1], high = looked(0, 2.6).rig.look[1];
    expect(low).toBeLessThan(-3 * DEG); expect(low).toBeGreaterThan(-8.1 * DEG);
    expect(high).toBeGreaterThan(3 * DEG); expect(high).toBeLessThan(8.1 * DEG);
  });
  it('goes there without a jolt and without swinging past', () => {
    const w = looked(0, undefined, 1);
    let last = 0, fastest = 0;
    for (let i = 0; i < 240; i++) {
      looked(0.6, undefined, STEP, w);
      const now = w.rig.look[0], by = now - last;
      expect(by).toBeGreaterThan(-1e-7);
      // (so fast at the most: 25 degrees a second)
      fastest = Math.max(fastest, by / STEP); last = now;
    }
    expect(fastest).toBeGreaterThan(5 * DEG); expect(fastest).toBeLessThan(25 * DEG);
  });
  it('the head turns on the neck, the chest stays', () => {
    const { rig } = looked(0.6), at = (b: number) => 2 * Math.asin(rig.q[b * 4 + 1]);
    expect(at(UB.CHEST)).toBeCloseTo(0, 6);
    expect(at(UB.HEAD)).toBeCloseTo(rig.look[0], 2);
    expect(at(UB.NECK)).toBeCloseTo(0.4 * rig.look[0], 2);
  });
  it('comes to rest where she looked last, and stays there', () => {
    const w = looked(0.6), { rig, carriage, skel } = w, was = [...rig.look];
    for (let i = 0; i < 300; i++) carriage.update(STEP, skel, { x: -3, y: 1.5, z: 1 }, 0, 0);
    expect(carriage.still).toBe(true);
    expect(rig.look[0]).toBeCloseTo(was[0], 3);
    // (and upright again when she is asked to)
    carriage.rest();
    carriage.update(STEP, skel, { x: 0, y: 1.5, z: 3 }, 0, 0);
    expect(Math.hypot(...rig.look)).toBeLessThan(1e-9);
  });
  it('while she stirs her head wanders by a degree or two', () => {
    const skel = new Skeleton(), rig = new UpperRig(skel), carriage = new Carriage(rig);
    let most = 0, least = 9;
    for (let i = 0; i < 60 * 40; i++) { carriage.update(STEP, skel, { x: 0, y: UP.vertex - 0.12, z: 3 }, 1, 0.5); if (i > 300) { most = Math.max(most, Math.abs(rig.look[0])); least = Math.min(least, Math.hypot(...rig.look)); } }
    expect(carriage.still).toBe(false);
    expect(most).toBeGreaterThan(0.5 * DEG); expect(most).toBeLessThan(2.5 * DEG);
    expect(least).toBeGreaterThan(0.2 * DEG);
  });
  it('an arm swings against the leg of its side, and hangs as before when the leg is down again', () => {
    const w = looked(0), { skel, rig } = w, hangs = HANGS;
    skel.leg[0].flex = 1;
    looked(0, undefined, 3, w);
    // (the +X leg is lifted forward: its arm goes back, the other one forward and bends a little. No more than that: she walks at her ease, and does not march)
    const back = hangs[0].fwd - rig.arm[0].fwd, forth = rig.arm[1].fwd - hangs[1].fwd, bent = rig.arm[1].elbow - hangs[1].elbow;
    for (const by of [back, forth]) { expect(by).toBeGreaterThan(7 * DEG); expect(by).toBeLessThan(13 * DEG); }
    expect(bent).toBeGreaterThan(5 * DEG); expect(bent).toBeLessThan(10 * DEG);
    const hand = (s: number) => rig.o[(UB.HAND + s * ARM_BONES) * 3 + 2];
    expect(hand(1) - hand(0)).toBeGreaterThan(0.10);
    skel.leg[0].flex = 0;
    looked(0, undefined, 4, w);
    for (const s of [0, 1]) expect(rig.arm[s].fwd).toBeCloseTo(hangs[s].fwd, 3);
  });
  it('the arms open when a leg is lifted, the one on that side the more, and close again slowly', () => {
    const w = looked(0), { skel, rig } = w, hangs = HANGS, open = (s: number) => hangs[s].down - rig.arm[s].down;
    // (how far out the +X hand is)
    const out = () => Math.abs(rig.o[UB.HAND * 3]), was = out();
    // a step: a little
    skel.leg[0].flex = 0.55; looked(0, undefined, 1, w);
    expect(open(0)).toBeGreaterThan(5 * DEG); expect(open(0)).toBeLessThan(10 * DEG);
    expect(open(1)).toBeGreaterThan(1 * DEG); expect(open(1)).toBeLessThan(open(0) / 2);
    // the leg up in front and aside: the hand goes more than a hand's breadth further out, where the skirt would come to, and it is there as soon as the leg
    skel.leg[0].flex = 1.3; skel.leg[0].abd = 0.25; looked(0, undefined, 0.3, w);
    expect(open(0)).toBeGreaterThan(14 * DEG); expect(open(0)).toBeLessThan(17.2 * DEG);
    expect(out() - was).toBeGreaterThan(0.10); expect(out() - was).toBeLessThan(0.20);
    // down again: half open still after two seconds and a half, and then as they hung
    skel.leg[0].flex = 0; skel.leg[0].abd = 0; looked(0, undefined, 2.5, w);
    expect(open(0)).toBeGreaterThan(4 * DEG); expect(w.carriage.still).toBe(false);
    looked(0, undefined, 4, w);
    for (const s of [0, 1]) expect(rig.arm[s].down).toBeCloseTo(hangs[s].down, 3);
  });
  it('the shoulders rise with the breath, by some 3 mm', () => {
    const skel = new Skeleton(), rig = new UpperRig(skel), at = () => { rig.update(skel); return rig.o[UB.UPPER * 3 + 1]; };
    const out = at();
    rig.breath = 1;
    expect(at() - out).toBeGreaterThan(0.002); expect(at() - out).toBeLessThan(0.004);
  });
});
