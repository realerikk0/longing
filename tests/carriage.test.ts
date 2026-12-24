// Holds the head and the arms to how they are to be carried: she turns part of the way to who
// looks at her, no further than she still can be seen from the side, and not at all to who stands
// behind her; the arms swing against the legs, hang a little off the body while one is lifted, and
// open before the skirt that a leg carries out to the side, so that no hand goes into it; and all of
// it comes to rest when she does.

import { BufferAttribute, BufferGeometry, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { describe, expect, it } from 'vitest';
import { Balance } from '../src/body/balance';
import { BodyMesh } from '../src/body/bodyMesh';
import { Carriage } from '../src/body/carriage';
import { UP } from '../src/body/figure';
import { Flesh } from '../src/body/flesh';
import { PoseController } from '../src/body/ik';
import { BodyCollider } from '../src/body/sdf';
import { Skeleton } from '../src/body/skeleton';
import { ARM_BONES, Skinned, UB, UpperRig, withBones } from '../src/body/upperBody';
import { skinPart } from '../src/body/upperMesh';
import { SU, SV, Skirt } from '../src/sim/skirt';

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
  it('looks straight ahead when looked at from behind, and level when from high behind', () => {
    for (const az of [125, 180, -150]) {
      expect(Math.abs(looked(az * DEG).rig.look[0])).toBeLessThan(0.1 * DEG);
      expect(Math.abs(looked(az * DEG, 4).rig.look[1])).toBeLessThan(0.1 * DEG);
    }
  });
  it('bows to who looks from below, by 8 degrees at most, and tips her head up to who stands over her, by 19 at most', () => {
    const low = looked(0, 0.9).rig.look[1], high = looked(0, 2.6).rig.look[1];
    expect(low).toBeLessThan(-3 * DEG); expect(low).toBeGreaterThan(-8.1 * DEG);
    expect(high).toBeGreaterThan(7 * DEG); expect(high).toBeLessThan(10 * DEG);
    // (from close under her and from close over her)
    expect(looked(0, -2).rig.look[1]).toBeGreaterThan(-8.1 * DEG);
    const over = looked(0, 6).rig.look[1];
    expect(over).toBeGreaterThan(15 * DEG); expect(over).toBeLessThan(19.1 * DEG);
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
  it('the arms hang a little off the body while a leg is lifted before her, and as they hung within 0.8 s after', () => {
    const w = looked(0), { skel, rig } = w, open = (s: number) => HANGS[s].down - rig.arm[s].down;
    for (const flex of [0.55, 1.6]) {
      skel.leg[0].flex = flex; skel.leg[0].abd = 0.05; looked(0, undefined, 1, w);
      // (two to three degrees, the same on both sides: the skirt goes up before the hands and not into them)
      for (const s of [0, 1]) { expect(open(s)).toBeGreaterThan(2 * DEG); expect(open(s)).toBeLessThan(3 * DEG); }
      skel.leg[0].flex = 0; skel.leg[0].abd = 0; looked(0, undefined, 0.8, w);
      for (const s of [0, 1]) expect(open(s)).toBeLessThan(1 * DEG);
    }
    looked(0, undefined, 6, w);
    for (const s of [0, 1]) expect(rig.arm[s].down).toBeCloseTo(HANGS[s].down, 3);
  });
  it('an arm opens before a leg that is held out to the side, the other hangs as it does on a walk, and falls back within 0.8 s', () => {
    const w = looked(0), { skel, rig } = w, open = (s: number) => HANGS[s].down - rig.arm[s].down;
    skel.leg[0].flex = 0.4; skel.leg[0].abd = 0.8; looked(0, undefined, 0.8, w);
    // (it has to be 9.4 degrees for the hand to be 6 mm off the skirt)
    expect(open(0)).toBeGreaterThan(10.5 * DEG); expect(open(0)).toBeLessThan(14 * DEG);
    expect(open(1)).toBeLessThan(3 * DEG);
    skel.leg[0].flex = 0; skel.leg[0].abd = 0; looked(0, undefined, 0.25, w);
    // (it falls, it is not snatched away)
    expect(open(0)).toBeGreaterThan(4 * DEG);
    looked(0, undefined, 0.55, w);
    for (const s of [0, 1]) expect(Math.abs(open(s))).toBeLessThan(1 * DEG);
    looked(0, undefined, 6, w);
    for (const s of [0, 1]) expect(rig.arm[s].down).toBeCloseTo(HANGS[s].down, 3);
  });
  it('on a walk the arms neither stand off nor flap, and the chest turns against the hips while the head looks where it did', () => {
    const skel = new Skeleton(), pose = new PoseController(skel), balance = new Balance(skel, new BodyMesh()), rig = new UpperRig(skel), carriage = new Carriage(rig);
    balance.aim = pose.target; balance.alive = 0;
    const open: number[] = [], chest: number[] = [], head: number[] = [], yaw = (b: number) => Math.atan2(rig.R[b * 9 + 2], rig.R[b * 9 + 8]);
    pose.marching = true;
    for (let i = 0; i < 60 * 9; i++) {
      pose.update(STEP); balance.update(STEP); skel.update();
      carriage.update(STEP, skel, { x: 0, y: UP.vertex - 0.12, z: 3 }, 1e-9, 0); rig.update(skel);
      if (i < 200) continue;
      for (const s of [0, 1]) open.push(HANGS[s].down - rig.arm[s].down);
      chest.push(yaw(UB.CHEST) - yaw(UB.PELVIS)); head.push(yaw(UB.HEAD) - yaw(UB.CHEST) + rig.turn);
    }
    expect(Math.min(...open)).toBeGreaterThan(1.2 * DEG); expect(Math.max(...open)).toBeLessThan(3 * DEG);
    // (to both sides by turns)
    for (const most of [Math.max(...chest), -Math.min(...chest)]) { expect(most).toBeGreaterThan(3 * DEG); expect(most).toBeLessThan(6 * DEG); }
    expect(Math.max(...head.map(Math.abs))).toBeLessThan(1.6 * DEG);
  });
  it('looks at who stands before her with a thigh held up too, though her chest is turned then', () => {
    for (const s of [0, 1]) {
      const skel = new Skeleton();
      skel.leg[s].flex = 0.9; skel.update();
      const rig = new UpperRig(skel), w = { rig, skel, carriage: new Carriage(rig) }, yaw = (b: number) => Math.atan2(rig.R[b * 9 + 2], rig.R[b * 9 + 8]) * (s ? -1 : 1);
      looked(0, undefined, 4, w);
      expect(yaw(UB.CHEST)).toBeGreaterThan(3 * DEG);
      expect(Math.abs(yaw(UB.HEAD))).toBeLessThan(0.3 * DEG);
    }
  });
  it('no hand comes nearer to the skirt than 6 mm while a leg is moved, and beside a foot that is snatched away it stays out of it', () => {
    // the hands as they are drawn, thinned out
    const net = withBones(skinPart('hands')), of = Array.from({ length: Math.ceil(net.n / 9) }, (_, i) => i * 9);
    const pick = (a: ArrayLike<number>, k: number) => Float32Array.from({ length: of.length * k }, (_, i) => a[of[Math.floor(i / k)] * k + (i % k)]);
    const thin = { n: of.length, pos: pick(net.pos, 3), nrm: pick(net.nrm, 3), indices: new Uint32Array(0), bones: { wIdx: Uint8Array.from(pick(net.bones.wIdx, 4)), wVal: pick(net.bones.wVal, 4), arm: pick(net.bones.arm, 1) } };
    const asked = { flex: 0, abd: 0, knee: 0, twist: 0, ankle: 0 };
    // (`pulled`: her left foot is taken that far within 0.2 s by a hand that drags it, metres, and held there)
    const near = (moves: [number, number, Partial<typeof asked> | 'walk'][], seconds: number, pulled?: number[]): number => {
      const body = new BodyMesh(), skel = new Skeleton(), col = new BodyCollider();
      col.bind(skel.o, skel.R, skel.restO);
      const pose = new PoseController(skel), balance = new Balance(skel, body), rig = new UpperRig(skel), carriage = new Carriage(rig), skirt = new Skirt(), hands = new Skinned(thin);
      balance.aim = pose.target; body.flesh = new Flesh(body); skirt.skin = body; skirt.settle(col, skel);
      const cc = skirt.cc, cells = SU * (SV - 1), index = new Uint32Array(cells * 6), g = new BufferGeometry(), v = new Vector3(), hit = { point: new Vector3(), distance: 0, faceIndex: 0 };
      for (let c = 0; c < cells; c++) [0, 1, 2, 1, 3, 2].forEach((k, i) => { index[c * 6 + i] = cc[c * 4 + k]; });
      g.setAttribute('position', new BufferAttribute(skirt.pos, 3)); g.setIndex(new BufferAttribute(index, 1));
      const cloth = new MeshBVH(g, { indirect: true });
      const FOOT = 3, stood = [0, 1, 2].map((k) => skel.o[FOOT * 3 + k]);
      let least = 1;
      for (let i = 0; i < seconds * 60; i++) {
        if (pulled && i === 6) pose.beginDrag(FOOT, stood);
        if (pulled && i >= 6) pose.dragTo(stood.map((c, k) => c + pulled[k] * Math.min(1, (i - 6) / 12)), [0, 0.15, 0.989]);
        for (const [at, side, how] of moves) if (i === Math.round(at * 60)) { if (how === 'walk') pose.marching = true; else Object.assign(pose.target[side], asked, how); }
        pose.update(STEP); balance.update(STEP); skel.update();
        carriage.update(STEP, skel, { x: 0, y: 1.4, z: 3.5 }, 0, 0);
        body.skin(skel); rig.update(skel);
        let most = 0;
        for (let k = 0; k < body.n * 3; k += 15) most = Math.max(most, Math.abs(body.pos[k] - body.prevPos[k]) + Math.abs(body.pos[k + 1] - body.prevPos[k + 1]) + Math.abs(body.pos[k + 2] - body.prevPos[k + 2]));
        skirt.step(STEP, col, skel, most);
        if (i % (pulled ? 2 : 3)) continue;
        cloth.refit(); hands.skin(rig);
        for (let k = 0; k < hands.n * 3; k += 3) {
          const r = cloth.closestPointToPoint(v.set(hands.pos[k], hands.pos[k + 1], hands.pos[k + 2]), hit, 0, 0.05);
          if (!r) continue;
          // (inside it the way out to the side goes through the cloth)
          const through = cloth.raycast(new Ray(v, new Vector3(Math.sign(net.pos[of[k / 3] * 3]), 0, 0)), 2).length % 2 === 1;
          least = Math.min(least, through ? -r.distance : r.distance);
        }
      }
      return least;
    };
    // on the walk; a leg kicked up before her and let fall; drawn up high and held; thrown out to either side and let down again
    expect(near([[0.1, 0, 'walk']], 5)).toBeGreaterThan(0.010);
    expect(near([[0.1, 1, { flex: 1.6, knee: 0.5, abd: 0.1 }], [0.7, 1, {}]], 2)).toBeGreaterThan(0.006);
    expect(near([[0.1, 0, { flex: 1.9, knee: 1.9, abd: 0.25 }], [1.6, 0, {}]], 3)).toBeGreaterThan(0.006);
    for (const side of [0, 1]) expect(near([[0.1, side, { flex: 0.4, knee: 0.4, abd: 0.8 }], [1.4, side, {}]], 3)).toBeGreaterThan(0.006);
    // and one that is snatched out to the side by whoever drags it: the arm is away just as fast as that. (It comes to 2 mm. A foot that goes higher still in that time is faster than the arm: the hand touches the cloth then.)
    expect(near([], 0.8, [0.60, 0.40, 0.10])).toBeGreaterThan(0.002);
  }, 120000);
  it('the shoulders rise with the breath, by some 3 mm', () => {
    const skel = new Skeleton(), rig = new UpperRig(skel), at = () => { rig.update(skel); return rig.o[UB.UPPER * 3 + 1]; };
    const out = at();
    rig.breath = 1;
    expect(at() - out).toBeGreaterThan(0.002); expect(at() - out).toBeLessThan(0.004);
  });
});
