import { BufferAttribute, BufferGeometry, Matrix4 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { describe, expect, it } from 'vitest';
import { Balance } from '../src/body/balance';
import { BodyMesh, NR, NU } from '../src/body/bodyMesh';
import { H } from '../src/body/figure';
import { Flesh } from '../src/body/flesh';
import { PoseController } from '../src/body/ik';
import { Skeleton } from '../src/body/skeleton';

/** Intersect the skin triangles below mid-thigh, independently of the solver's collision shapes. */
function legsIntersect(body: BodyMesh): boolean {
  const indices: number[][] = [[], []];
  const { indices: tris, rMap, sideOf, rest } = body;
  for (let i = 0; i < tris.length; i += 3) {
    const a = rMap[tris[i]], b = rMap[tris[i + 1]], c = rMap[tris[i + 2]];
    if (a === b || b === c || c === a || rest[3 * a + 1] > H.midThigh) continue;
    indices[sideOf[a]].push(a, b, c);
  }
  const legs = indices.map((index) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(body.pos, 3));
    geometry.setIndex(index);
    return new MeshBVH(geometry);
  });
  return legs[0].bvhcast(legs[1], new Matrix4(), { intersectsTriangles: (a, b) => a.intersectsTriangle(b) });
}

function figure() {
  const body = new BodyMesh(), skel = new Skeleton();
  const pose = new PoseController(skel), balance = new Balance(skel, body);
  balance.aim = pose.target;
  const flesh = body.flesh = new Flesh(body);
  const low = [0, 0];
  function step(n: number) {
    for (let i = 0; i < n; i++) {
      pose.update(1 / 60);
      balance.gripped = pose.held?.side ?? -1;
      balance.update(1 / 60);
      flesh.breath = balance.breath;
      skel.update();
      body.skin(skel);
      // Exclude the unused seam vertices below the hips.
      low.fill(Infinity);
      for (let v = 0; v < 2 * NR * NU; v++) {
        const side = body.sideOf[v];
        low[side] = Math.min(low[side], body.pos[v * 3 + 1] - balance.floor);
      }
      expect(Math.abs(Math.min(...low))).toBeLessThan(0.001);
    }
  }
  // Take the front of the shin about 18 cm above the floor. Drag for half a second, then hold.
  function lift(side: number, up: number, inward = 0) {
    const bone = 2 + 3 * side;
    let vertex = -1, best = -Infinity;
    for (let v = 0; v < body.n; v++) {
      if (body.boneOf(v) !== bone) continue;
      const score = body.pos[3 * v + 2] - 4 * Math.abs(body.pos[3 * v + 1] - 0.18);
      if (score > best) { best = score; vertex = v; }
    }
    expect(vertex).toBeGreaterThanOrEqual(0);
    const [x, y, z] = body.pos.subarray(3 * vertex, 3 * vertex + 3);
    expect(pose.beginDrag(bone, [x, y, z])).toBe(true);
    for (let i = 1; i <= 30; i++) {
      pose.dragTo([x + (side ? 1 : -1) * inward * i / 30, y + up * i / 30, z], [0, 0, 1]);
      step(1);
    }
    step(30);
  }
  function release() {
    pose.endDrag();
    step(180);
  }
  step(90);
  return { body, lift, release, low };
}

describe('posing the legs', () => {
  it.each([0, 1])('keeps the raised foot clear of the opposite calf, side %i', (side) => {
    const { body, lift, release, low } = figure();
    expect(legsIntersect(body)).toBe(false);
    lift(side, 0.2, 0.1);
    expect(low[side]).toBeGreaterThan(0.1);
    expect(legsIntersect(body)).toBe(false);
    release();
    expect(low[side]).toBeGreaterThan(0.1);
    expect(legsIntersect(body)).toBe(false);
  });

  it('lands one foot before raising the other', () => {
    const { lift, release, low } = figure();
    for (const side of [0, 1]) {
      lift(side, 0.3);
      release();
      expect(low[side]).toBeGreaterThan(0.18);
      expect(Math.abs(low[1 - side])).toBeLessThan(0.001);
    }
  });
});
