import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { describe, expect, it } from 'vitest';
import { BodyMesh } from '../src/body/bodyMesh';
import { Hosiery } from '../src/sim/hosiery';

const body = new BodyMesh();
const STEP = 1 / 60;
const skin = new BufferGeometry();
skin.setAttribute('position', new BufferAttribute(body.pos, 3));
skin.setIndex(new BufferAttribute(body.indices.map((v) => body.rMap[v]), 1));
const bvh = new MeshBVH(skin, { indirect: true });

/** Signed distance to the closest rendered skin triangle, independent of the contact solver. */
function clearance(h: Hosiery, v: number) {
  const p = new Vector3().fromArray(h.pos, 3 * v);
  const hit = bvh.closestPointToPoint(p)!;
  const n = new Vector3().fromArray(body.nrm, 3 * body.rMap[body.indices[3 * hit.faceIndex]]);
  return hit.distance * Math.sign(p.sub(hit.point).dot(n));
}

function take(h: Hosiery, v: number) {
  const from = Array.from(body.pos.subarray(3 * v, 3 * v + 3));
  expect(h.grabAt(v, from)).toBe(true);
  return (dx: number, dy: number, dz: number) => {
    h.moveGrab([from[0] + dx, from[1] + dy, from[2] + dz]);
    h.step(STEP, false);
  };
}

describe('pinching the tights', () => {
  it('keeps the whole pinch outside the calf on an inward drag, without losing the slide', () => {
    const h = new Hosiery(body), v = body.vid(0, 28, 126);
    const drag = take(h, v);
    for (let i = 1; i <= 60; i++) {
      const dx = -0.0084 * Math.min(1, i / 12);
      drag(dx, 0, -dx / 2);
      for (const u of h['grabIds']) expect(clearance(h, u)).toBeGreaterThan(0);
    }
    expect(h.grabbing).toBe(true);
    expect(h.damaged).toBe(false);
    expect(h.pinch.pull[2]).toBeGreaterThan(0.003);
  });

  it('keeps the pinch outside the bend of the ankle as it slides onto new skin', () => {
    const h = new Hosiery(body), v = body.vid(0, 20, 171);
    const drag = take(h, v);
    const n = new Vector3().fromArray(body.nrm, 3 * v);
    const held = new Vector3();
    for (let i = 0; i <= 15; i++) {
      const d = Math.min(i / 10, 1) * 0.032;
      drag(-d * n.x, d * (0.4 - n.y), -d * n.z);
      expect(h.grabbing).toBe(true);
      for (const u of h['grabIds']) expect(clearance(h, u)).toBeGreaterThan(0);
      if (i === 10) held.fromArray(h.pos, 3 * v);
      if (i > 10) expect(held.distanceTo(new Vector3().fromArray(h.pos, 3 * v))).toBeLessThan(1e-6);
    }
  });

  it('still lets an outward pull stretch and then tear the knit', () => {
    const h = new Hosiery(body), drag = take(h, body.vid(0, 21, 125));
    for (let i = 1; i <= 10; i++) drag(i * 0.002, 0, i * 0.001);
    expect(h.pinch.pull[0]).toBeCloseTo(0.02, 6);
    expect(h.damaged).toBe(false);
    for (let i = 11; i <= 60 && !h.damaged; i++) drag(i * 0.002, 0, i * 0.001);
    expect(h.holeCount).toBeGreaterThan(0);
  });

  it('springs back even when another grab takes an undo snapshot during the recoil', () => {
    const v = body.vid(0, 21, 125), other = body.vid(1, 21, 125);
    const fresh = () => {
      const h = new Hosiery(body), drag = take(h, v);
      for (let i = 1; i <= 20; i++) drag(i * 0.002, 0, i * 0.001);
      h.release();
      h.step(STEP, false);
      h.step(STEP, false);
      return h;
    };
    const h = fresh(), control = fresh();
    expect(clearance(h, v)).toBeGreaterThan(0.005);
    const before = h.snapshot();
    take(h, other);
    h.release();
    for (let i = 0; i < 88; i++) {
      h.step(STEP, false);
      control.step(STEP, false);
    }
    expect(clearance(h, v)).toBeLessThan(0.001);
    expect(clearance(h, v)).toBeCloseTo(clearance(control, v), 6);
    expect(h.damaged).toBe(false);

    // Undoing damage must not leave the saved pinch suspended in mid-air either.
    h.punch(1, 21, 125);
    expect(h.damaged).toBe(true);
    h.restore(before);
    expect(h.damaged).toBe(false);
    for (let i = 0; i < 60; i++) h.step(STEP, false);
    expect(clearance(h, v)).toBeLessThan(0.001);
  });
});
