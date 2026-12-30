// What she wears on her feet, round her waist, at her ears and round her neck: that the shoes are made on the
// foot that stands in them, that she stands on them and comes down from them, and that the sash and what is of
// gold are where they are said to be.

import { BufferAttribute, BufferGeometry, DoubleSide, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { describe, expect, it } from 'vitest';
import { Balance } from '../src/body/balance';
import { BodyMesh, NR, NU } from '../src/body/bodyMesh';
import { H, SHOD, UP } from '../src/body/figure';
import { PoseController } from '../src/body/ik';
import { JEWELS, lobeAt, makeDrop, makeNecklace, makeStud } from '../src/body/jewels';
import { SASH, SASH_SEAM, makeSash, sashEnd } from '../src/body/sash';
import { B } from '../src/body/sdf';
import { SHOE, makeShoe, shodTurn } from '../src/body/shoe';
import { Skeleton } from '../src/body/skeleton';
import { sdfTop } from '../src/body/upperMesh';
import { sdfUpper } from '../src/body/upperShape';
import { DRAPE, DRAPE_PARS, seamAngleGLSL } from '../src/render/drape';
import { LEN, Y_WAIST } from '../src/sim/skirt';
import { WEARS } from '../src/ui/ui';

const LONG = 120_000, STEP = 1 / 60;

/** a mesh's faces that have no area, and whether all of it is told in numbers and faces some way */
function sound(net: { pos: Float32Array; nrm: Float32Array; indices: Uint32Array }) {
  const n = net.pos.length / 3;
  let flat = 0, bad = 0;
  for (let i = 0; i < net.pos.length; i++) if (!Number.isFinite(net.pos[i]) || !Number.isFinite(net.nrm[i])) bad++;
  for (let v = 0; v < n; v++) if (Math.abs(Math.hypot(net.nrm[v * 3], net.nrm[v * 3 + 1], net.nrm[v * 3 + 2]) - 1) > 1e-3) bad++;
  for (let t = 0; t < net.indices.length; t += 3) {
    const [a, b, c] = [net.indices[t] * 3, net.indices[t + 1] * 3, net.indices[t + 2] * 3];
    if (a >= n * 3 || b >= n * 3 || c >= n * 3) { bad++; continue; }
    const u = [0, 1, 2].map((k) => net.pos[b + k] - net.pos[a + k]), w = [0, 1, 2].map((k) => net.pos[c + k] - net.pos[a + k]);
    if (Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) < 1e-12) flat++;
  }
  return { n, bad, flat: flat / (net.indices.length / 3) };
}

/** a point of the figure at rest that goes with a bone, as that bone has carried it */
function carried(skel: Skeleton, bone: number, p: ArrayLike<number>, i: number, mirror = false): [number, number, number] {
  const o = skel.o, q = skel.q, R = skel.restO, m = mirror ? -1 : 1;
  const x = p[i] * m - R[bone * 3], y = p[i + 1] - R[bone * 3 + 1], z = p[i + 2] - R[bone * 3 + 2];
  const qx = q[bone * 4], qy = q[bone * 4 + 1], qz = q[bone * 4 + 2], qw = q[bone * 4 + 3];
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  return [o[bone * 3] + x + qw * tx + qy * tz - qz * ty, o[bone * 3 + 1] + y + qw * ty + qz * tx - qx * tz, o[bone * 3 + 2] + z + qw * tz + qx * ty - qy * tx];
}

function figure() {
  const body = new BodyMesh(), skel = new Skeleton(), pose = new PoseController(skel), balance = new Balance(skel, body);
  balance.aim = pose.target;
  balance.alive = 0;
  const shoe = makeShoe(body);
  balance.shoes(shoe.low);
  const feet = [B.FOOT_L, B.FOOT_R];
  const step = (n = 1) => { for (let i = 0; i < n; i++) { pose.update(STEP); balance.update(STEP); skel.update(); } };
  /** how low each shoe comes, over the floor */
  const shoeLow = () => feet.map((b, s) => { let lo = Infinity; for (let i = 0; i < shoe.pos.length; i += 3) lo = Math.min(lo, carried(skel, b, shoe.pos, i, s === 1)[1]); return lo - balance.floor; });
  /** and how low the skin of each foot */
  const skinLow = () => {
    body.skin(skel);
    const lo = [Infinity, Infinity];
    // (what lies past the two legs' own vertices is not drawn)
    for (let v = 0; v < 2 * NR * NU; v++) if (body.rest[v * 3 + 1] < 0.2) lo[body.sideOf[v]] = Math.min(lo[body.sideOf[v]], body.pos[v * 3 + 1] - balance.floor);
    return lo;
  };
  return { body, skel, pose, balance, shoe, step, shoeLow, skinLow, feet };
}

describe('the shoes', () => {
  it('are a sound mesh, as long and as high as a court shoe on a thin heel is', () => {
    const body = new BodyMesh(), shoe = makeShoe(body), s = sound(shoe);
    expect(s.bad).toBe(0);
    // (at the point and at the back of the heel its slices run together: the faces between them there have no area)
    expect(s.flat).toBeLessThan(0.06);
    expect(shoe.low.length % 3).toBe(0);
    expect(shoe.low.length / 3).toBeGreaterThan(40);
    // making it leaves the figure as it was
    const again = new BodyMesh();
    expect(Array.from(body.pos.subarray(0, 600))).toEqual(Array.from(again.pos.subarray(0, 600)));
    // as it stands: turned up about the knuckles of the toes
    const skel = new Skeleton();
    skel.footQ[0] = shodTurn(0);
    skel.toes[0] = SHOE.pitch;
    skel.update();
    let lo = Infinity, hi = -Infinity, back = Infinity, front = -Infinity;
    for (let i = 0; i < shoe.pos.length; i += 3) {
      const p = carried(skel, B.FOOT_L, shoe.pos, i);
      lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]); back = Math.min(back, p[2]); front = Math.max(front, p[2]);
    }
    // (a foot of 235 mm on a heel of some 95 mm and a point of 46 mm before the toes: 26 cm from the back of the heel
    // to the point as it stands, the top of the back 14 cm up)
    expect(front - back).toBeGreaterThan(0.22);
    expect(front - back).toBeLessThan(0.275);
    expect(hi - lo).toBeGreaterThan(0.12);
    expect(hi - lo).toBeLessThan(0.16);
  }, LONG);

  it('stand on the tip of the heel and on the sole under the balls of the toes at once', () => {
    const F = figure();
    F.balance.wear(true, true);
    F.step(3);
    expect(F.balance.shod).toBe(true);
    for (let s = 0; s < 2; s++) {
      // the lowest of the shoe behind the ankle, and before it
      let heel = Infinity, ball = Infinity;
      const ank = F.skel.o[F.feet[s] * 3 + 2];
      for (let i = 0; i < F.shoe.pos.length; i += 3) {
        const p = carried(F.skel, F.feet[s], F.shoe.pos, i, s === 1);
        if (p[2] < ank) heel = Math.min(heel, p[1]); else if (p[2] > ank + 0.06) ball = Math.min(ball, p[1]);
      }
      expect(Math.abs(heel - F.balance.floor)).toBeLessThan(0.0015);
      expect(Math.abs(ball - F.balance.floor)).toBeLessThan(0.0015);
    }
  }, LONG);

  it('hold the foot that stands in them: no skin comes out through the sole or the leather', () => {
    const F = figure();
    F.balance.wear(true, true);
    F.step(3);
    F.body.skin(F.skel);
    const g = new BufferGeometry(), at = new Float32Array(F.shoe.pos.length);
    for (let i = 0; i < at.length; i += 3) at.set(carried(F.skel, B.FOOT_L, F.shoe.pos, i), i);
    g.setAttribute('position', new BufferAttribute(at, 3));
    g.setIndex(new BufferAttribute(F.shoe.indices, 1));
    const bvh = new MeshBVH(g), ray = new Ray(), down = new Vector3(0, -1, 0);
    // every place of the skin of the +X foot that faces the floor has the sole under it, and not far
    let asked = 0, bare = 0, far = 0, under = 0;
    for (let v = 0; v < F.body.n; v++) {
      if (F.body.sideOf[v] !== 0 || F.body.boneOf(v) !== B.FOOT_L || F.body.nrm[v * 3 + 1] > -0.85) continue;
      asked++;
      ray.origin.set(F.body.pos[v * 3], F.body.pos[v * 3 + 1], F.body.pos[v * 3 + 2]);
      ray.direction.copy(down);
      const hit = bvh.raycastFirst(ray, DoubleSide);
      if (!hit) bare++;
      else far = Math.max(far, hit.distance);
      if (F.body.pos[v * 3 + 1] < F.balance.floor + SHOE.sole * 0.5) under++;
    }
    expect(asked).toBeGreaterThan(150);
    expect(bare).toBe(0);
    expect(under).toBe(0);
    expect(far).toBeLessThan(0.012);
  }, LONG);
});

describe('standing in shoes', () => {
  it('raises her by the height of the heel, and by nothing when she has none on', () => {
    const F = figure();
    F.step(3);
    expect(F.balance.shod).toBe(false);
    expect(F.balance.raised).toBe(0);
    const bare = F.skel.o[B.FOOT_L * 3 + 1];
    for (const lo of F.skinLow()) expect(Math.abs(lo)).toBeLessThan(0.001);
    F.balance.wear(true, true);
    F.step(3);
    // (the heel comes up some 90 mm; the ankle lies two thirds of the way back from the balls of the toes to the
    // heel, and so she stands 5 to 6 cm taller)
    expect(F.balance.raised).toBeGreaterThan(0.045);
    expect(F.balance.raised).toBeLessThan(0.065);
    // (the view the page opens with is laid out for her as she stands so)
    expect(Math.abs(F.balance.raised - SHOD)).toBeLessThan(0.003);
    expect(F.skel.o[B.FOOT_L * 3 + 1] - bare).toBeCloseTo(F.balance.raised, 3);
    for (const lo of F.shoeLow()) expect(Math.abs(lo)).toBeLessThan(0.0015);
    // the skin of the foot is on the sole, not on the floor
    for (const lo of F.skinLow()) { expect(lo).toBeGreaterThan(SHOE.sole * 0.5); expect(lo).toBeLessThan(0.012); }
  }, LONG);

  it('comes down evenly when the shoes are taken off, and up again when they are put on', () => {
    const F = figure();
    F.balance.wear(true, true);
    F.step(3);
    const up = F.balance.raised;
    F.balance.wear(false);
    let was = up, steps = 0;
    while (F.balance.raised > 0 && steps < 120) {
      F.step();
      steps++;
      // she is out of them at once, and never goes up on the way down; no skin goes under the floor
      expect(F.balance.shod).toBe(false);
      expect(F.balance.raised).toBeLessThanOrEqual(was + 1e-9);
      expect(was - F.balance.raised).toBeLessThan(0.012);
      was = F.balance.raised;
      if (steps % 5 === 0) for (const lo of F.skinLow()) expect(lo).toBeGreaterThan(-0.001);
    }
    // (half a second)
    expect(steps).toBeGreaterThan(20);
    expect(steps).toBeLessThan(40);
    F.step(5);
    for (const lo of F.skinLow()) expect(Math.abs(lo)).toBeLessThan(0.001);
    F.balance.wear(true);
    for (let i = 0; i < 60; i++) { F.step(); if (i < 20) expect(F.balance.shod).toBe(false); }
    expect(F.balance.shod).toBe(true);
    expect(F.balance.raised).toBeCloseTo(up, 6);
    for (const lo of F.shoeLow()) expect(Math.abs(lo)).toBeLessThan(0.0015);
  }, LONG);

  it('keeps the shoe of the leg she stands on at the floor, and no shoe under it, while the other leg is lifted and set down', () => {
    const F = figure();
    F.balance.wear(true, true);
    F.step(3);
    Object.assign(F.pose.target[1], { flex: 1.2, knee: 1.4, abd: 0.2 });
    let high = 0;
    for (let i = 0; i < 150; i++) {
      if (i === 80) Object.assign(F.pose.target[1], { flex: 0, knee: 0, abd: 0 });
      F.step();
      const lo = F.shoeLow();
      expect(Math.abs(lo[0])).toBeLessThan(0.002);
      expect(lo[1]).toBeGreaterThan(-0.002);
      high = Math.max(high, lo[1]);
    }
    expect(high).toBeGreaterThan(0.15);
    F.step(60);
    for (const lo of F.shoeLow()) expect(Math.abs(lo)).toBeLessThan(0.002);
  }, LONG);
});

describe('the sash', () => {
  const net = makeSash();
  it('is a sound mesh that lies on the dress and nowhere in it', () => {
    const s = sound(net);
    expect(s.bad).toBe(0);
    expect(s.flat).toBeLessThan(0.01);
    expect(net.uv.length).toBe(s.n * 2);
    let deep = 0, off = 0;
    for (let i = 0; i < net.pos.length; i += 3) {
      const d = sdfTop(net.pos[i], net.pos[i + 1], net.pos[i + 2]);
      // (below the seam of the skirt there is no dress to ask: the ends hang before the skirt there)
      if (net.pos[i + 1] < Y_WAIST + 0.01) continue;
      deep = Math.min(deep, d); off = Math.max(off, d);
    }
    expect(deep).toBeGreaterThan(-0.0005);
    // the loops of the bow stand some 4 cm off, and nothing further
    expect(off).toBeGreaterThan(0.02);
    expect(off).toBeLessThan(0.06);
  }, LONG);

  it('goes round the natural waist, tied before her left hip, with two ends that stop short of the hem', () => {
    let lo = Infinity, hi = -Infinity, farX = 0, farZ = 0, far = 0;
    const round = new Set<number>();
    for (let i = 0; i < net.pos.length; i += 3) {
      const [x, y, z] = [net.pos[i], net.pos[i + 1], net.pos[i + 2]];
      lo = Math.min(lo, y); hi = Math.max(hi, y);
      if (Math.abs(y - SASH.y) < SASH.half) round.add(Math.floor(((Math.atan2(x, z + 0.012) + Math.PI) / (2 * Math.PI)) * 36) % 36);
      if (y > Y_WAIST + 0.01 && sdfTop(x, y, z) > 0.02) { far++; farX += x; farZ += z; }
    }
    farX /= far; farZ /= far;
    expect(Math.abs(SASH.y - H.waist)).toBeLessThan(0.02);
    expect(round.size).toBe(36);
    // what stands off the dress is the bow: on her left (+x), in front
    expect(farX).toBeGreaterThan(0.03);
    expect(farZ).toBeGreaterThan(0.03);
    // the mesh goes down to the seam of the skirt; from there the ends are drawn on the skirt's own cloth, and go
    // with it. The longer one stops 1 to 6 cm above the hem; the loops reach a little over the band
    expect(Math.abs(lo - (SASH.y - SASH_SEAM))).toBeLessThan(0.004);
    const hem = Y_WAIST - LEN;
    for (let k = 0; k < 2; k++) {
      const long = SASH.ends[k].long;
      expect(sashEnd(k, long - 0.001, 0).over).toBe(false);
      expect(sashEnd(k, long + 0.001, 0).over).toBe(true);
      expect(SASH.y - long - hem).toBeGreaterThan(0.01);
      expect(SASH.y - long - hem).toBeLessThan(0.075);
      // it lies on the cloth, a few millimetres off, and never in it
      for (let d = 0; d < long; d += 0.01) for (const sAt of [-1, 0, 1]) { const e = sashEnd(k, d, sAt); expect(e.off).toBeGreaterThan(0.0005); expect(e.off).toBeLessThan(0.01); }
    }
    expect(hi - SASH.y).toBeLessThan(0.07);
    expect(Math.abs(SASH.ends[0].long - SASH.ends[1].long)).toBeGreaterThan(0.02);
  }, LONG);
});

describe('what is of gold', () => {
  it('is a chain that lies on the skin round the foot of the neck, with its flower at the middle of the front', () => {
    const net = makeNecklace(), s = sound(net);
    expect(s.bad).toBe(0);
    expect(net.gold % 3).toBe(0);
    expect(net.gold).toBeGreaterThan(0);
    expect(net.gold).toBeLessThan(net.indices.length);
    let deep = 0, off = 0, lo = Infinity, loX = 0, hi = -Infinity;
    const round = new Set<number>();
    for (let i = 0; i < net.pos.length; i += 3) {
      const [x, y, z] = [net.pos[i], net.pos[i + 1], net.pos[i + 2]], d = sdfUpper(Math.abs(x), y, z);
      deep = Math.min(deep, d); off = Math.max(off, d);
      round.add(Math.floor(((Math.atan2(x, z - JEWELS.axis) + Math.PI) / (2 * Math.PI)) * 24) % 24);
      if (y < lo) { lo = y; loX = x; }
      hi = Math.max(hi, y);
    }
    // nowhere under the skin by more than its own thickness, nowhere further off than the flower stands
    expect(deep).toBeGreaterThan(-0.0006);
    expect(off).toBeLessThan(0.005);
    expect(round.size).toBe(24);
    // it hangs lowest in front, at the middle, a little over the pit of the throat; behind it lies under the nape
    expect(Math.abs(loX)).toBeLessThan(0.004);
    expect(lo).toBeGreaterThan(UP.suprasternale - 0.005);
    expect(lo).toBeLessThan(UP.suprasternale + 0.02);
    expect(hi).toBeLessThan(UP.cervicale + 0.002);
    expect(hi).toBeGreaterThan(UP.cervicale - 0.03);
  }, LONG);

  it('is a flower on the lobe of each ear, and a pearl that hangs from it on a chain clear of the shoulder', () => {
    const stud = makeStud(), drop = makeDrop(), at = lobeAt();
    expect(sound(stud).bad).toBe(0);
    expect(sound(drop).bad).toBe(0);
    for (const net of [stud, drop]) { expect(net.gold % 3).toBe(0); expect(net.gold).toBeGreaterThan(0); expect(net.gold).toBeLessThan(net.indices.length); }
    // where it is hung: on the outside of the lobe, within 3 mm of the skin of the ear
    expect(at[0]).toBeGreaterThan(0.05);
    expect(Math.abs(sdfUpper(at[0], at[1], at[2]))).toBeLessThan(0.003);
    let far = 0;
    for (let i = 0; i < stud.pos.length; i += 3) far = Math.max(far, Math.hypot(stud.pos[i] - at[0], stud.pos[i + 1] - at[1], stud.pos[i + 2] - at[2]));
    expect(far).toBeLessThan(0.006);
    // what hangs: straight down from the origin, as long as said; its end stays over the shoulder
    let lo = 0, wide = 0;
    for (let i = 0; i < drop.pos.length; i += 3) { lo = Math.min(lo, drop.pos[i + 1]); wide = Math.max(wide, Math.hypot(drop.pos[i], drop.pos[i + 2])); }
    expect(-lo).toBeCloseTo(JEWELS.hang.long, 3);
    expect(wide).toBeLessThan(0.005);
    expect(at[1] - JEWELS.hang.long).toBeGreaterThan(UP.acromion + 0.02);
  }, LONG);
});

describe('how the skirt is wrapped', () => {
  it('tells the angle of a column of the skirt from how far round its seam it lies', () => {
    const text = seamAngleGLSL(), body = /return (.*);/.exec(text)![1];
    // (the text is a sum of sines and cosines: read here as it is written)
    const seam = new Function('u', `const t = 6.2831853 * u, sin = Math.sin, cos = Math.cos; return ${body};`) as (u: number) => number;
    // the middle of the front is where the columns begin, and half way round is the middle of the back; it goes on evenly
    expect(Math.abs(seam(0))).toBeLessThan(0.02);
    expect(Math.abs(seam(0.5) - Math.PI)).toBeLessThan(0.02);
    expect(Math.abs(seam(1) - 2 * Math.PI)).toBeLessThan(0.02);
    let was = seam(0), least = Infinity, most = 0;
    for (let i = 1; i <= 200; i++) { const a = seam(i / 200), d = (a - was) * 200 / (2 * Math.PI); least = Math.min(least, d); most = Math.max(most, d); was = a; }
    expect(least).toBeGreaterThan(0.5);
    // (the hips are broader than deep: at her sides a step along the seam turns less far round than before her)
    expect(most).toBeGreaterThan(1.1);
    expect(most).toBeLessThan(2);
    // mirrored: as far round to her right as to her left
    for (const u of [0.1, 0.25, 0.4]) expect(seam(u) + seam(1 - u)).toBeCloseTo(2 * Math.PI, 1);
  }, LONG);

  it('cuts the notch out of the hem before her left thigh, and no higher than a quarter of the skirt', () => {
    expect(DRAPE_PARS).toContain('float drapeHigh(float a, float y)');
    expect(DRAPE_PARS).toContain('float drapeNotch(float a)');
    expect(DRAPE_PARS).toContain('vec3 drapeTurn(vec3 n, float h)');
    expect(DRAPE.notch.high).toBeLessThan(LEN / 4);
    expect(DRAPE.notch.high).toBeGreaterThan(0.03);
    // the edge of the wrap leaves the sash at the bow and has come toward her middle by the hem, but stays on her left
    const down = SASH.y - Y_WAIST + LEN, edge = DRAPE.edge.at - DRAPE.edge.by * (down - DRAPE.edge.from);
    const at = SASH.at + edge / DRAPE.round;
    expect(at).toBeGreaterThan(0.1);
    expect(at).toBeLessThan(SASH.at);
    // the folds stand a few millimetres high and a few centimetres apart: cloth, not pinstripes
    expect(DRAPE.high).toBeLessThan(0.008);
    expect(DRAPE.apart).toBeGreaterThan(0.03);
  });
});

describe('what she has on when the page opens', () => {
  it('is black tights of 50 denier', () => {
    expect(WEARS.color).toBe('black');
    expect(WEARS.denier).toBe(50);
  });
});
