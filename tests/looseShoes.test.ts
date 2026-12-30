import { expect, it } from 'vitest';
import { legsIntersect } from './legSkin';
import { Balance } from '../src/body/balance';
import { BodyMesh } from '../src/body/bodyMesh';
import { Carriage } from '../src/body/carriage';
import { PoseController } from '../src/body/ik';
import { Loose } from '../src/body/loose';
import { B } from '../src/body/sdf';
import { SHOE, makeShoe } from '../src/body/shoe';
import { LEN, SKIRT_SUPPORT, Y_WAIST } from '../src/sim/skirt';
import { Skeleton } from '../src/body/skeleton';
import { UpperRig } from '../src/body/upperBody';

const STEP = 1 / 60;

it('keeps both rigid shoes above the floor through a fall and lets bare feet hang freely after taking them off', () => {
  const body = new BodyMesh(), skel = new Skeleton(), pose = new PoseController(skel);
  const balance = new Balance(skel, body), shoe = makeShoe(body);
  balance.aim = pose.target;
  balance.alive = 0;
  balance.shoes(shoe.low);
  balance.wear(true, true);
  balance.update(STEP);
  skel.update();
  const rig = new UpperRig(skel), carriage = new Carriage(rig), eye = { x: 0, y: 1.3, z: 3 };
  const loose = new Loose(skel, rig, body, balance, pose, { low: shoe.low, pitch: SHOE.pitch, shod: () => balance.shod });

  loose.skirt(SKIRT_SUPPORT, Y_WAIST - LEN);

  // Use every vertex as rendered, independently of the reduced contacts in shoe.low.
  function clearance(b: number) {
    const { o, restO, R } = skel, at = b * 3, m = b * 9 + 3, x = b === B.FOOT_L ? 1 : -1;
    const p = shoe.pos;
    let bottom = Infinity;
    for (let i = 0; i < p.length; i += 3) {
      const y = R[m] * (x * p[i] - restO[at]) + R[m + 1] * (p[i + 1] - restO[at + 1]) + R[m + 2] * (p[i + 2] - restO[at + 2]);
      bottom = Math.min(bottom, y);
    }
    return o[at + 1] + bottom - balance.floor;
  }

  let worst = Infinity;
  function step(n = 1) {
    while (n-- > 0) {
      const hangs = loose.phase === 'in';
      carriage.limp = hangs;
      if (hangs) {
        balance.breathe(STEP);
        carriage.update(STEP, skel, eye, balance.alive, balance.breath);
      } else {
        pose.update(STEP);
        balance.update(STEP);
      }
      loose.update(STEP);
      skel.update();
      if (!hangs) carriage.update(STEP, skel, eye, balance.alive, balance.breath);
      rig.update(skel);
      if (balance.shod) {
        expect(skel.toes).toEqual([SHOE.pitch, SHOE.pitch]);
        worst = Math.min(worst, clearance(B.FOOT_L), clearance(B.FOOT_R));
      }
    }
  }

  step(30);
  loose.set('full');
  const shod = loose.doll;
  step(150);
  for (let i = 0; i < 1200 && !loose.still; i++) step();
  expect(loose.still).toBe(true);
  body.skin(skel);
  expect(legsIntersect(body)).toBe(false);
  expect(skel.pelvis.y).toBeLessThan(-0.25);
  loose.set('off');
  for (let i = 0; i < 360 && loose.phase !== 'off'; i++) step();
  expect(loose.phase).toBe('off');
  expect(worst).toBeGreaterThan(-0.001);
  for (const b of [B.FOOT_L, B.FOOT_R]) expect(Math.abs(clearance(b))).toBeLessThan(0.0005);

  balance.wear(false);
  step(60);
  loose.set('half');
  expect(loose.doll).not.toBe(shod);
  step(65);
  for (const toe of skel.toes) expect(toe).toBeLessThan(0);
  loose.set('off');
  step(65);
  expect(loose.phase).toBe('off');
  expect(Math.abs(skel.pelvis.y)).toBeLessThan(0.002);
  balance.wear(true);
  step(60);
  loose.set('half');
  expect(loose.doll).toBe(shod);
  step(65);
  expect(skel.toes).toEqual([SHOE.pitch, SHOE.pitch]);
  expect(worst).toBeGreaterThan(-0.001);
});
