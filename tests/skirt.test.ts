// The skirt in rough hands: npm test
//
// 1. Worn and handled as a skirt is, it works out to the same numbers as it did before its hoop
//    was told when a row is none (Skirt.hoop()), and before its hand was kept out of the body
//    (Skirt.reach()): neither is to be felt where nothing went wrong.
// 2. A row is a hoop by the least of three measures: how much of it still hangs from the waist,
//    how far its pleats are from laid out flat, and how much of its room it encloses. Torn and
//    dragged about by its rags, the skirt then stays where it is (it used to fly apart).
// 3. The hand that holds the cloth does not go into the body, and the cloth with it: let go, the
//    skirt hangs as one that was never touched.
// 4. Mended, cloth that is strung through the body all the same is put home, also where a leg came
//    through it only while it was being drawn together.
// 5. Pulled away faster than its threads can give, the cloth does not burst: nothing of it goes on
//    faster than SPEED_MOST (it used to end at a thousand metres a second).
// 6. What is torn off goes on no faster than a rag may (RAG_MOST), however it was thrown.
// 7. Mended, a torn skirt closes where it hangs: it is not thrown up by the threads that close it.

import { describe, expect, it } from 'vitest';
import { BufferAttribute, BufferGeometry, Matrix4 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { BodyMesh } from '../src/body/bodyMesh';
import { Balance } from '../src/body/balance';
import { Flesh } from '../src/body/flesh';
import { PoseController } from '../src/body/ik';
import { BodyCollider } from '../src/body/sdf';
import { makeShoe } from '../src/body/shoe';
import { Skeleton } from '../src/body/skeleton';
import { Skirt, SU, SV } from '../src/sim/skirt';

/* eslint-disable @typescript-eslint/no-explicit-any */
const STEP = 1 / 60;
/** (milliseconds: what a test may take that works a skirt through hundreds of steps; the longest takes
 *  seven or eight seconds on the machine this was written on, and several times that elsewhere) */
const LONG = 120000;

/** a figure of its own, standing still, and skirts for it */
function figure(shod = false) {
  const body = new BodyMesh(), skel = new Skeleton(), col = new BodyCollider();
  col.bind(skel.o, skel.R, skel.restO);
  const pose = new PoseController(skel), balance = new Balance(skel, body);
  body.flesh = new Flesh(body);
  balance.alive = 0;
  if (shod) {
    balance.aim = pose.target;
    balance.shoes(makeShoe(body).low);
    balance.wear(true, true);
  }
  /** the body a step on; how far it moved */
  const step = (): number => {
    pose.update(STEP);
    balance.pull = null;
    balance.update(STEP);
    skel.update();
    body.skin(skel);
    let most = 0;
    const p = body.pos, q = body.prevPos;
    for (let v = 0; v < body.n * 3; v += 15) most = Math.max(most, Math.abs(p[v] - q[v]) + Math.abs(p[v + 1] - q[v + 1]) + Math.abs(p[v + 2] - q[v + 2]));
    return most;
  };
  for (let i = 0; i < 3; i++) step();
  /** a skirt hung on it (with something of its own in place of what it is made of, where a test wants to look at it without) */
  const skirt = (own: Record<string, unknown> = {}): Skirt => {
    const s = new Skirt();
    s.skin = body;
    Object.assign(s, own);
    s.settle(col, skel);
    return s;
  };
  /** skirts a step on, with the body */
  const go = (skirts: Skirt[], steps: number, each?: (i: number) => void) => {
    for (let i = 0; i < steps; i++) {
      each?.(i);
      const moved = step();
      for (const s of skirts) s.step(STEP, col, skel, moved);
    }
  };
  /** how far in the body a point is (less than nothing: in it), as it stands now */
  const over = (x: number, y: number, z: number): number => {
    col.frame();
    return col.sdf(x, y, z);
  };
  return { body, skel, col, pose, step, skirt, go, over };
}

function surface(positions: Float32Array, index: Uint32Array) {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(positions, 3));
  g.setIndex(new BufferAttribute(index, 1));
  return new MeshBVH(g, { indirect: true });
}

/** the hoop as it was: every whole row made larger by a fifth of what it lacks, whatever had become of it */
function hoopOfOld(this: any) {
  const pos = this.pos as Float32Array, k = this.hoopK as number;
  for (let r = 1; r < SV; r++) {
    if (this.ringCut[r]) continue;
    const m = this.ringArea(r), A = m[0], want = this.area0[r] * this.hoopA;
    if (A >= want || A < 1e-5) continue;
    const g = (Math.sqrt(want / A) - 1) * k, cx = m[1], cz = m[2];
    for (let o = r * SU * 3, end = o + SU * 3; o < end; o += 3) {
      pos[o] += (pos[o] - cx) * g;
      pos[o + 2] += (pos[o + 2] - cz) * g;
    }
  }
}

/** the hand as it was: where it is wanted at once, through the body or not */
function reachOfOld(this: any) {
  for (let k = 0; k < 3; k++) this.grabAt[k] = this.grabTarget[k];
}

/** in how many of their numbers two skirts differ */
function differ(a: Skirt, b: Skirt): number {
  if (a.n !== b.n) return Infinity;
  let n = 0;
  for (let k = 0; k < a.n * 3; k++) if (a.pos[k] !== b.pos[k]) n++;
  return n;
}

/** how far the rows of two skirts are from each other at the most, by their mean distance from the axis and their mean height (metres) */
function rowsApart(a: Skirt, b: Skirt): number {
  let most = 0;
  for (let r = 1; r < SV; r++) {
    let ra = 0, ya = 0, rb = 0, yb = 0;
    for (let i = 0; i < SU; i++) {
      const o = (r * SU + i) * 3;
      ra += Math.hypot(a.pos[o], a.pos[o + 2]); ya += a.pos[o + 1];
      rb += Math.hypot(b.pos[o], b.pos[o + 2]); yb += b.pos[o + 1];
    }
    most = Math.max(most, Math.abs(ra - rb) / SU, Math.abs(ya - yb) / SU);
  }
  return most;
}

/** how many times its length the most strained thread down the skirt is stretched */
function strained(s: Skirt): number {
  const x = s as any, P = s.pos, cc = s.cc;
  let most = 0;
  for (let c = 0; c < x.nCells; c++) {
    if (!x.alive[c]) continue;
    const a = cc[c * 4] * 3, d = cc[c * 4 + 2] * 3;
    most = Math.max(most, Math.hypot(P[a] - P[d], P[a + 1] - P[d + 1], P[a + 2] - P[d + 2]) / x.restV);
  }
  return most;
}

/** where a particle is */
const where = (s: Skirt, row: number, column: number): number[] => Array.from(s.pos.subarray((row * SU + column) * 3, (row * SU + column) * 3 + 3));

// (Column 84 is the middle of the back, 0 of the front, 42 the side at +X.)
const BACK = 84, SIDE = 42;

describe('a skirt worn and handled as a skirt is', () => {
  it('is drawn where it is worked out: plain cloth, with no pleat laid into it', () => {
    // (The skirt of the dress has no pleats. What draws knife pleats into the surface is still there for a pleated cut,
    // and is not gone through: every corner of every cell is drawn at its particle, facing as the cloth faces there.)
    const F = figure(), s = F.skirt();
    F.go([s], 30);
    s.updateNormals();
    s.updatePleats();
    let off = 0, turned = 0;
    for (let c = 0; c < SU * (SV - 1); c++) for (let k = 0; k < 4; k++) {
      const p = s.cc[c * 4 + k] * 3, v = (c * 4 + k) * 3;
      for (let i = 0; i < 3; i++) off = Math.max(off, Math.abs(s.rPos[v + i] - s.pos[p + i]));
      turned = Math.max(turned, 1 - (s.rNrm[v] * s.nrm[p] + s.rNrm[v + 1] * s.nrm[p + 1] + s.rNrm[v + 2] * s.nrm[p + 2]));
    }
    expect(off).toBe(0);
    expect(turned).toBeLessThan(1e-6);
  }, LONG);

  it('lifts the sewn edge clear of either raised thigh and settles it back on the waist', () => {
    const F = figure(), s = F.skirt(), { body, pose, skel } = F;
    s.rebuildIndex();
    // Test the actual triangles, including the undersides of the folds, not just
    // the distance of the free particles from the collision proxy.
    const skin = surface(body.pos, body.indices.map(i => body.rMap[i]));
    const cloth = surface(s.rPos, s.index.slice(0, s.indexCount));
    const identity = new Matrix4();
    for (const [side, afterGrab] of [[0, false], [1, false], [1, true]] as const) {
      if (afterGrab) {
        // A bunched hem can reach the knee, beyond the thigh distance grid.
        const from = where(s, SV - 2, SIDE);
        expect(s.grab(from)).toBe(true);
        F.go([s], 40, i => {
          const t = Math.min(1, (i + 1) / 30);
          s.moveGrab([from[0] - 0.05 * t, from[1] + 0.22 * t, from[2]]);
        });
        s.release();
      }
      Object.assign(pose.target[side], { flex: 2, knee: 2 });
      for (let i = 1; i <= 60; i++) {
        F.go([s], 1);
        s.updateNormals();
        s.updatePleats();
        if (i % 5 !== 0) continue;
        skin.refit();
        cloth.refit();
        expect(skin.bvhcast(cloth, identity, {
          intersectsTriangles: (a, b) => a.intersectsTriangle(b),
        }), `side ${side}, after grab ${afterGrab}, step ${i}`).toBe(false);
      }
      expect(skel.leg[side].flex).toBeGreaterThan(1.95);
      expect(Math.max(...s.bandRise)).toBeGreaterThan(0.03);
      expect(Math.min(...s.bandRise)).toBe(0);
      pose.reset();
      F.go([s], 90);
      expect(Math.max(...s.bandRise)).toBe(0);
    }
  }, LONG);

  it.each([
    { side: 1, flex: 1.5, knee: 1.6, abd: 0.25, shod: false, steps: 60 },
    { side: 1, flex: 2, knee: 2, abd: 0.6, shod: false, steps: 120 },
    { side: 0, flex: 2, knee: 2, abd: 0.6, shod: true, steps: 120 },
  ])('keeps the cloth from turning through itself at flex $flex, side $side, shod $shod', ({
    side, flex, knee, abd, shod, steps,
  }) => {
    const F = figure(shod), s = F.skirt(), { body } = F;
    Object.assign(F.pose.target[side], { flex, knee, abd });
    s.rebuildIndex();
    const skin = surface(body.pos, body.indices.map(i => body.rMap[i]));
    const cloth = surface(s.pos.subarray(0, 3 * s.n), s.index.slice(0, s.indexCount).map(v => s.cc[v]));
    const identity = new Matrix4();
    for (let i = 1; i <= steps; i++) {
      F.go([s], 1);
      s.updateNormals();
      s.updatePleats();
      // The first fold used to invert as the knee approached level,
      // before the band moved at all. Check the swing as well as the hold.
      if (i % 10 && (i < 20 || i > 40 || i % 2)) continue;
      skin.refit();
      cloth.refit();
      expect(skin.bvhcast(cloth, identity, {
        intersectsTriangles: (a, b) => a.intersectsTriangle(b),
      }), `skin at lift step ${i}`).toBe(false);
      expect(cloth.bvhcast(cloth, identity, {
        intersectsTriangles(a, b, ia, ib) {
          // Exclude only cells sharing an edge or corner, including across
          // the seam. A fold can also run along or across a single row.
          if (ia >= ib) return false;
          const ca = ia >> 1, cb = ib >> 1, du = Math.abs(ca % SU - cb % SU);
          if (Math.floor(cb / SU) - Math.floor(ca / SU) <= 1 && (du <= 1 || du === SU - 1)) return false;
          return a.intersectsTriangle(b);
        },
      }), `cloth at lift step ${i}`).toBe(false);
    }
    expect(F.skel.leg[side].flex).toBeGreaterThan(flex - 0.05);
    expect(F.skel.leg[side].knee).toBeGreaterThan(knee - 0.05);
    expect(F.skel.leg[side].abd).toBeGreaterThan(abd - 0.05);
  }, LONG);

  it('works out to the same numbers as before the hoop and the hand were told of the body', () => {
    const F = figure();
    const a = F.skirt(), b = F.skirt({ hoop: hoopOfOld, reach: reachOfOld });
    expect(differ(a, b)).toBe(0);
    // hanging
    F.go([a, b], 60);
    expect(differ(a, b)).toBe(0);
    // walked in, and stood still again
    F.pose.marching = true;
    F.go([a, b], 120);
    F.pose.marching = false;
    F.go([a, b], 60);
    expect(differ(a, b)).toBe(0);
    // the hem at the side pulled out by a foot and held, and the hem at the back lifted, in cloth that does not give
    a.strength = b.strength = 50;
    for (const [column, by] of [[SIDE, [0.3, 0.05, 0]], [BACK, [0, 0.3, -0.1]]] as [number, number[]][]) {
      const from = where(a, SV - 2, column);
      expect(a.grab(from)).toBe(true);
      expect(b.grab(from)).toBe(true);
      F.go([a, b], 50, (i) => {
        const t = Math.min(1, (i + 1) / 30), to = [from[0] + by[0] * t, from[1] + by[1] * t, from[2] + by[2] * t];
        a.moveGrab(to);
        b.moveGrab(to);
      });
      expect(differ(a, b)).toBe(0);
      a.release();
      b.release();
      F.go([a, b], 90);
      expect(differ(a, b)).toBe(0);
    }
    expect(a.evSplits + b.evSplits).toBe(0);
  }, LONG);
});

describe('a row of the skirt is a hoop', () => {
  const F = figure();
  /** row r made smaller about its middle (or larger) until it encloses `share` of its room; what it then does, exactly */
  function squeeze(s: Skirt, r: number, share: number): number {
    const x = s as any, want = x.area0[r] * x.hoopA;
    const m = x.ringArea(r), f = Math.sqrt((share * want) / m[0]), cx = m[1], cz = m[2];
    for (let o = r * SU * 3, end = o + SU * 3; o < end; o += 3) {
      s.pos[o] = cx + (s.pos[o] - cx) * f;
      s.pos[o + 2] = cz + (s.pos[o + 2] - cz) * f;
    }
    return x.ringArea(r)[0] / want;
  }
  /** by how much hoop() makes row r larger, every way seen from above (0.01: by a hundredth) */
  function grown(s: Skirt, r: number): number {
    const x = s as any, before = x.ringArea(r)[0];
    x.hoop();
    return Math.sqrt(x.ringArea(r)[0] / before) - 1;
  }
  /** what a row that encloses `share` of its room is made larger by where it is a hoop altogether */
  const whole = (s: Skirt, share: number): number => (1 / Math.sqrt(share) - 1) * (s as any).hoopK;
  /** row `row` cut loose of the skirt above it, from a column on, by so many stitches */
  function cut(s: Skirt, row: number, from: number, stitches: number) {
    for (let i = from; i < from + stitches; i++) expect((s as any).split(row * SU + (i % SU), (row + 1) * SU + (i % SU))).toBe(true);
  }
  const rowOf = (s: Skirt, r: number): Float32Array => s.pos.slice(r * SU * 3, (r + 1) * SU * 3);

  it('by how much of its room it encloses: in full from three quarters, not at all from half down', () => {
    const s = F.skirt();
    let q = squeeze(s, 20, 0.9);
    expect(q).toBeCloseTo(0.9, 5);
    expect(grown(s, 20)).toBeCloseTo(whole(s, q), 5);
    expect(whole(s, q)).toBeCloseTo(0.01082, 4);
    q = squeeze(s, 20, 0.625);
    expect(grown(s, 20)).toBeCloseTo(whole(s, q) * 0.5, 5);
    q = squeeze(s, 20, 0.45);
    const was = rowOf(s, 20);
    expect(grown(s, 20)).toBe(0);
    expect(rowOf(s, 20)).toEqual(was);
  });

  it('by how much of it still hangs from the waist: in full by three quarters of its columns, not at all by half', () => {
    // cut along row 12 by 62 stitches, 63 columns of cells hang no longer: 105 of 168 do, five eighths
    const s = F.skirt();
    cut(s, 12, 30, 62);
    (s as any).relink();
    const hung = (s as any).hung as Float32Array;
    for (let r = 1; r < SV; r++) expect(hung[r]).toBeCloseTo(r <= 12 ? 1 : 0.5, 6);
    let q = squeeze(s, 20, 0.9);
    expect(grown(s, 20)).toBeCloseTo(whole(s, q) * 0.5, 5);
    // above the cut nothing is different, and the row cut through is cloth like any other
    q = squeeze(s, 8, 0.9);
    expect(grown(s, 8)).toBeCloseTo(whole(s, q), 5);
    squeeze(s, 12, 0.9);
    expect(grown(s, 12)).toBe(0);
    // a cut of 20 stitches leaves seven eighths: a hoop altogether
    const t = F.skirt();
    cut(t, 12, 30, 20);
    q = squeeze(t, 20, 0.9);
    expect(grown(t, 20)).toBeCloseTo(whole(t, q), 5);
    // and one of 90 less than half: none
    const u = F.skirt();
    cut(u, 12, 30, 90);
    squeeze(u, 20, 0.9);
    const was = rowOf(u, 20);
    expect(grown(u, 20)).toBe(0);
    expect(rowOf(u, 20)).toEqual(was);
  });

  it('by how far its pleats are from laid out flat: in full up to nine tenths of the way, not at all once they are', () => {
    const s = F.skirt(), x = s as any, r = 20;
    const home = rowOf(s, r), m = x.ringArea(r), cx = m[1], cz = m[2];
    const want = x.area0[r] * x.hoopA, room = m[0] / want;
    /** the row drawn out long and narrow, so that it encloses nine tenths of what it did; how far its pleats are then laid open (0 pressed, 1 flat) */
    const draw = (by: number): number => {
      for (let i = 0, o = r * SU * 3; i < SU; i++, o += 3) {
        s.pos[o] = cx + (home[i * 3] - cx) * by;
        s.pos[o + 2] = cz + (home[i * 3 + 2] - cz) * (0.9 / by);
      }
      const rest2 = x.restH[r] ** 2;
      return (x.ringArea(r)[3] - rest2) / (x.openH ** 2 - rest2);
    };
    /** drawn out until the pleats are laid open so far */
    const open = (to: number): number => {
      let lo = 1, hi = 4;
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (draw(mid) < to) lo = mid;
        else hi = mid;
      }
      return draw(lo);
    };
    const q = 0.9 * room;
    expect(q).toBeGreaterThan(0.8);
    expect(q).toBeLessThan(1);
    expect(open(0.5)).toBeCloseTo(0.5, 4);
    expect(grown(s, r)).toBeCloseTo(whole(s, q), 5);
    const half = open(0.95);
    expect(grown(s, r)).toBeCloseTo(whole(s, q) * (1 - half) * 10, 5);
    expect(open(1.2)).toBeGreaterThan(1);
    const was = rowOf(s, r);
    expect(grown(s, r)).toBe(0);
    expect(rowOf(s, r)).toEqual(was);
  });
});

describe('a skirt torn and dragged about by its rags', () => {
  it('does not fly apart', () => {
    // Taken by the top at the front and pulled up over the waist and back, 70 cm in half a second, and held: its
    // rows tear loose one after the other and hang aslant from the hand. (Rows made larger whatever had become of
    // them grew without end here: 50 steps into this, the cloth was hundreds of metres away.)
    const F = figure();
    const s = F.skirt();
    const from = where(s, 4, 154), by = [0.05, 0.65, -0.22];
    expect(s.grab(from)).toBe(true);
    let fastest = 0, far = 0;
    const look = () => {
      let out = 0;
      for (let p = 0, o = 0; p < s.n; p++, o += 3) {
        if (s.nInc[p] === 0) continue;
        const x = s.pos[o], y = s.pos[o + 1], z = s.pos[o + 2];
        expect(Number.isFinite(x + y + z)).toBe(true);
        if (x * x + z * z > 0.36) out++;
        fastest = Math.max(fastest, Math.hypot(s.vel[o], s.vel[o + 1], s.vel[o + 2]));
      }
      far = Math.max(far, out);
    };
    for (let i = 0; i < 33 + 60; i++) {
      const t = Math.min(1, (i + 1) / 33);
      s.moveGrab([from[0] + by[0] * t, from[1] + by[1] * t, from[2] + by[2] * t]);
      F.go([s], 1);
      look();
    }
    s.release();
    for (let i = 0; i < 120; i++) {
      F.go([s], 1);
      look();
    }
    expect(s.evSplits).toBeGreaterThan(200);
    // (threads that give let go at tens of metres a second: that is all)
    expect(fastest).toBeLessThan(400);
    // (60 cm from the axis and more: a rag or two flung off)
    expect(far).toBeLessThan(200);
  }, LONG);
});

describe('a skirt pulled away faster than its threads can give', () => {
  it('does not burst', () => {
    // The hem at the front taken and pulled round the hip and up, 44 cm in half a second, and held. Threads give
    // three a step and no faster, so what is between the hand and the waist is strained ten and twenty times over
    // for as long. (Late in the hold what the threads fetched back flew on past where it belonged and was fetched
    // back harder for it: with these three pulls the cloth under the waist came to 670, 1190 and 670 m/s,
    // strained 280 to 530 times over.)
    const F = figure();
    for (const across of [0.167, 0.168, 0.175]) {
      const s = F.skirt();
      F.go([s], 60);
      const from = where(s, 23, 167), by = [across, 0.147, -0.381];
      expect(s.grab(from)).toBe(true);
      let fastest = 0, strain = 0, far = 0;
      const look = () => {
        for (let p = SU, o = SU * 3; p < s.n; p++, o += 3) {
          if (s.nInc[p] === 0) continue;
          expect(Number.isFinite(s.pos[o] + s.pos[o + 1] + s.pos[o + 2])).toBe(true);
          fastest = Math.max(fastest, Math.hypot(s.vel[o], s.vel[o + 1], s.vel[o + 2]));
          far = Math.max(far, Math.hypot(s.pos[o], s.pos[o + 2]));
        }
        strain = Math.max(strain, s.evStrain);
      };
      for (let i = 0; i < 29 + 17; i++) {
        const t = Math.min(1, (i + 1) / 29);
        s.moveGrab([from[0] + by[0] * t, from[1] + by[1] * t, from[2] + by[2] * t]);
        F.go([s], 1);
        look();
      }
      // (it tears as it did)
      expect(s.evSplits).toBeGreaterThan(80);
      expect(s.evSplits).toBeLessThan(125);
      s.release();
      for (let i = 0; i < 120; i++) {
        F.go([s], 1);
        look();
      }
      // (what a thread or the body does to a particle within a substep is still some tens of metres a second,
      // and the cloth in the hand is strained as before: but neither runs away)
      expect(fastest).toBeLessThan(150);
      expect(strain).toBeLessThan(60);
      // and no rag of it lies across the room
      expect(far).toBeLessThan(5);
    }
  }, LONG);
});

describe('what is torn off the skirt', () => {
  it('goes on no faster than a rag may, however it was thrown', () => {
    const F = figure();
    for (const script of [false, true]) {
      const s = F.skirt({ script }), x = s as any;
      // cut through all round, five rows above the hem: what is below hangs on nothing any more
      for (let i = 0; i < SU; i++) expect(x.split(24 * SU + i, 25 * SU + i)).toBe(true);
      s.wake();
      F.go([s], 1);
      // (the particles of the row cut through were made anew for the cells below it)
      expect(s.n).toBe(SU * SV + SU);
      for (let p = 0; p < s.n; p++) expect(x.loose[p]).toBe(p >= 25 * SU ? 1 : 0);
      // thrown sideways at 30 m/s (half a metre in a step), and upward at 30 m/s, it goes a tenth of a metre
      for (const [vx, vy] of [[30, 0], [0, 30]]) {
        const was = s.pos.slice(0, s.n * 3);
        for (let p = 25 * SU, o = p * 3; p < s.n; p++, o += 3) { s.vel[o] = vx; s.vel[o + 1] = vy; s.vel[o + 2] = 0; }
        F.go([s], 1);
        let gone = 0;
        for (let p = 25 * SU, o = p * 3; p < s.n; p++, o += 3) gone += vx ? s.pos[o] - was[o] : s.pos[o + 1] - was[o + 1];
        gone /= s.n - 25 * SU;
        expect(gone).toBeGreaterThan(0.03);
        expect(gone).toBeLessThan(6 * STEP * 1.02);
      }
      // and cloth that hangs on the waist yet, thrown like that, goes four times as far (it is fetched back by its threads)
      const t = F.skirt({ script });
      const was = t.pos.slice(0, t.n * 3);
      for (let p = 25 * SU, o = p * 3; p < t.n; p++, o += 3) { t.vel[o] = 0; t.vel[o + 1] = 30; t.vel[o + 2] = 0; }
      t.wake();
      F.go([t], 1);
      let gone = 0;
      for (let p = 25 * SU, o = p * 3; p < t.n; p++, o += 3) gone += t.pos[o + 1] - was[o + 1];
      expect(gone / (t.n - 25 * SU)).toBeGreaterThan(6 * STEP * 1.5);
    }
  });
});

describe('the hand that holds the skirt', () => {
  const F = figure();

  it('is where it is wanted at once with nothing in its way', () => {
    const s = F.skirt();
    const from = where(s, SV - 2, SIDE);
    expect(s.grab(from)).toBe(true);
    F.go([s], 20, (i) => {
      s.moveGrab([from[0] + 0.02 * (i + 1), from[1] + 0.01 * (i + 1), from[2]]);
      if (i > 0) expect((s as any).grabAt).toEqual([from[0] + 0.02 * i, from[1] + 0.01 * i, from[2]]);
    });
    s.release();
  });

  it('does not go into the body, and does not take the cloth through it', () => {
    // the hem at the back pulled 45 cm forward in a fifth of a second, through the hips, and held: in cloth that does not give
    const s = F.skirt(), never = F.skirt();
    s.strength = 50;
    const from = where(s, 19, 78), by = [0.183, -0.035, 0.402];
    let through = Infinity;
    for (let t = 0; t <= 1; t += 0.05) through = Math.min(through, F.over(from[0] + by[0] * t, from[1] + by[1] * t, from[2] + by[2] * t));
    expect(through).toBeLessThan(-0.03);
    expect(s.grab(from)).toBe(true);
    let deepest = Infinity;
    F.go([s], 39, (i) => {
      const t = Math.min(1, (i + 1) / 12);
      s.moveGrab([from[0] + by[0] * t, from[1] + by[1] * t, from[2] + by[2] * t]);
      if (i > 0) {
        const at = (s as any).grabAt as number[];
        deepest = Math.min(deepest, F.over(at[0], at[1], at[2]));
      }
    });
    expect(deepest).toBeGreaterThan(-0.0005);
    s.release();
    expect(s.evSplits).toBe(0);
    // let go, it comes to rest as a skirt hangs that was never touched
    let slept = -1;
    F.go([s, never], 600, (i) => { if (s.asleep && slept < 0) slept = i; });
    expect(slept).toBeGreaterThan(0);
    expect(never.asleep).toBe(true);
    expect(rowsApart(s, never)).toBeLessThan(0.001);
    expect(strained(s)).toBeLessThan(1.3);
  }, LONG);
});

describe('a skirt mended', () => {
  const F = figure();

  /**
   * A skirt that is strung through the body, as the hand of old left it, which went through the
   * body: much the same pull. (Whether the cloth is then left strung through the body or comes
   * out of it again hangs on the last bit of a number; the first of a few such pulls that leaves
   * it strung is taken.)
   */
  const strung = (): Skirt => {
    for (const across of [0.186, 0.185, 0.187, 0.188]) {
      const t = F.skirt({ reach: reachOfOld });
      t.strength = 50;
      const from = where(t, 19, 78), by = [across, -0.035, 0.402];
      expect(t.grab(from)).toBe(true);
      F.go([t], 39, (i) => {
        const k = Math.min(1, (i + 1) / 12);
        t.moveGrab([from[0] + by[0] * k, from[1] + by[1] * k, from[2] + by[2] * k]);
      });
      t.release();
      F.go([t], 200);
      expect(t.evSplits).toBe(0);
      if (!t.asleep && strained(t) > 5) return t;
    }
    throw new Error('none of these pulls leaves the skirt strung through the body');
  };
  /** a skirt with a piece torn out of its front, that has hung so for a while */
  const torn = (): Skirt => {
    const s = F.skirt(), from = where(s, 28, 0);
    expect(s.grab(from)).toBe(true);
    F.go([s], 32, (i) => { const t = Math.min(1, (i + 1) / 24), k = t * t * (3 - 2 * t); s.moveGrab([from[0] + 0.45 * k, from[1] - 0.1 * k, from[2] + 0.15 * k]); });
    s.release();
    F.go([s], 150);
    expect(s.damaged).toBe(true);
    return s;
  };

  it('comes home where it was strung through the body', () => {
    const s = strung(), never = F.skirt();
    expect(rowsApart(s, never)).toBeGreaterThan(0.01);
    s.mend();
    let slept = -1;
    F.go([s, never], 700, (i) => { if (s.asleep && slept < 0) slept = i; });
    expect(slept).toBeGreaterThan(0);
    expect(rowsApart(s, never)).toBeLessThan(0.001);
    expect(strained(s)).toBeLessThan(1.3);
  }, LONG);

  it('comes home as well where a leg came through a gap while it was closing', () => {
    // (Mended as she walked on the spot, about one in ninety stayed strung round the thighs for good: it was
    // looked at once, in the step after, when nothing was in its way yet. Here the cloth is put as it hung above.)
    const s = torn(), never = F.skirt(), x = s as any;
    s.mend();
    F.go([s, never], 10);
    const by = strung().pos.subarray(0, SU * SV * 3);
    s.pos.set(by); x.prev.set(by);
    x.vel.fill(0); x.slack.fill(0);
    expect(strained(s)).toBeGreaterThan(5);
    F.go([s, never], 400);
    expect(strained(s)).toBeLessThan(1.3);
    expect(rowsApart(s, never)).toBeLessThan(0.005);
  }, LONG);

  it('closes where it hangs, and is not thrown up', () => {
    // (It used to be sewn together within a step, and what the threads had fetched flew on: the hem came up to over the waist.)
    const s = torn(), never = F.skirt();
    s.mend();
    let up = 0, went = 0, closed = 0;
    for (let i = 0; i < 180; i++) {
      // (and the button pressed twice)
      if (i === 3) s.mend();
      const was = s.pos.slice(0, SU * SV * 3);
      F.go([s, never], 1);
      for (let o = SU * 3; o < SU * SV * 3; o += 3) {
        up = Math.max(up, s.pos[o + 1] - never.pos[o + 1]);
        went = Math.max(went, Math.hypot(s.pos[o] - was[o], s.pos[o + 1] - was[o + 1], s.pos[o + 2] - was[o + 2]));
      }
      if (strained(s) > 1.3) closed = i + 1;
    }
    expect(up).toBeLessThan(0.08);
    expect(went).toBeLessThan(0.02);
    expect(closed).toBeLessThan(20);
    expect(rowsApart(s, never)).toBeLessThan(0.005);
  }, LONG);
});
