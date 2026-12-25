import { readFileSync } from 'node:fs';
import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { describe, expect, it } from 'vitest';
import { BodyMesh, J_FAN, NU } from '../src/body/bodyMesh';
import { Skeleton } from '../src/body/skeleton';
import { KNIT_PARS } from '../src/render/shade';
import { Hosiery, KNIT_EDGE } from '../src/sim/hosiery';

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

describe('the knit over the ankle', () => {
  // The rows of the mesh lie a millimetre apart over the instep, and a foot that points bends right there: row by row
  // the knit would be drawn out to eight times its area in a band 10 mm broad, and be gone from sight, like a plaster on the skin.
  it('goes on evenly from the leg to the foot, standing and with the toes pointed', () => {
    const own = new BodyMesh(), skel = new Skeleton();
    for (const side of [0, 1]) for (const [bent, most, step] of [[0, 1.9, 0.1], [0.62, 2.8, 0.9]]) {
      skel.leg[0].ankle = skel.leg[1].ankle = 0;
      skel.leg[side].ankle = bent;
      skel.update(); own.skin(skel);
      const h = new Hosiery(own);
      for (let i = 0; i < 2; i++) h.step(STEP, true);
      const row = (j: number) => Array.from({ length: NU }, (_, i) => h['stretch'][own.vid(side, i, j)]);
      for (let j = J_FAN - 20, was = row(j - 1); j < J_FAN + 34; j++) {
        const now = row(j), where = `leg ${side} bent ${bent}, row ${j - J_FAN} of the fan`;
        expect(Math.max(...now), where).toBeLessThan(most);
        expect(Math.min(...now), where).toBeGreaterThan(1.2);
        expect(Math.max(...now.map((v, i) => Math.abs(v - was[i]))), where).toBeLessThan(step);
        was = now;
      }
    }
  });
});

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

describe('mending the tights', () => {
  const ROWS = [100, 136], FINE = 8;
  /** Where the knit is open, at eight places to a cell each way: what the shaders make of the damage between the middles of four cells (knitCell in render/shade.ts). */
  function open(h: Hosiery) {
    const out: boolean[] = [];
    for (const side of [0, 1]) {
      const d = h.tex[side].image.data as Uint8Array;
      const whole = (i: number, j: number) => { const o = (j * NU + (i % NU)) * 4; return (d[o] / 255) * (1 + d[o + 3] / 255); };
      for (let j = ROWS[0]; j < ROWS[1]; j++) for (let i = 0; i < NU; i++) {
        const a = whole(i, j), b = whole(i + 1, j), c = whole(i, j + 1), e = whole(i + 1, j + 1);
        for (let t = 0; t < 1; t += 1 / FINE) for (let s = 0; s < 1; s += 1 / FINE) out.push((a * (1 - s) + b * s) * (1 - t) + (c * (1 - s) + e * s) * t < KNIT_EDGE);
      }
    }
    return out;
  }
  const count = (places: boolean[]) => places.filter(Boolean).length;
  const seen = (h: Hosiery) => h.tex.map((t) => Array.from(t.image.data as Uint8Array));
  const rest = (h: Hosiery) => { for (let i = 0; i < 600 && h.busy; i++) h.step(STEP, false); return h; };

  // All of a hole used to rise from gone to whole at once: it stood open to the end, then its cells came up as a block, with a zigzag
  // for an edge and too dark, and the last step put that right with a jump.
  it('closes every hole from its edge inward, a little with every step', () => {
    const h = new Hosiery(body);
    h.punch(0, 20, 110, 4); // a big one, one of a single cell, and one that is long and narrow
    h.punch(0, 44, 128, 0);
    for (let j = 106; j < 124; j++) h.punch(1, 12, j, 0);
    rest(h);
    const all = count(open(h));
    h.mend();
    let was = open(h), last = 0, steps = 0, stretch = h.stretch.slice();
    while (h['mendT'] > 0) {
      stretch = h.stretch.slice();
      h.step(STEP, false);
      steps++;
      const now = open(h), left = count(now);
      expect(now.filter((o, k) => o && !was[k]).length, `opened again in step ${steps}`).toBe(0);
      expect(count(was) - left, `closed in step ${steps}`).toBeLessThan(0.1 * all);
      if (left > 0) last = steps;
      was = now;
    }
    expect(steps * STEP).toBeCloseTo(0.9, 2);
    // it is closed for some steps before the mend is over, and by then the knit is as dense there as it stays
    expect(last / steps).toBeGreaterThan(0.75);
    expect(last / steps).toBeLessThan(0.95);
    expect(Math.max(...h.stretch.map((s, v) => Math.abs(s - stretch[v])))).toBeLessThan(0.02);
  });

  // (.a, the fourth number of a cell, is what makes the shaders draw a hole that is closing: at 0 they draw holes as they lie)
  it('shows damage as it lies before, and none after', () => {
    const h = new Hosiery(body);
    h.step(STEP, false);
    const whole = seen(h), stretch = h.stretch.slice();
    h.punch(0, 20, 110, 3);
    rest(h);
    const torn = seen(h), was = h.snapshot();
    for (const d of torn) for (let o = 0; o < d.length; o += 4) if ((d[o] !== 0 && d[o] !== 255) || d[o + 3] !== 0) expect.fail(`cell ${o / 4}: ${d.slice(o, o + 4)}`);
    h.mend();
    for (let i = 0; i < 20; i++) h.step(STEP, false);
    expect(seen(h)).not.toEqual(torn);
    // a mend that is cut short by undoing something leaves nothing behind
    h.restore(was);
    h.step(STEP, false);
    expect(seen(h)).toEqual(torn);
    h.mend();
    rest(h);
    expect(h.damaged).toBe(false);
    expect(seen(h)).toEqual(whole);
    expect(Math.max(...h.stretch.map((s, v) => Math.abs(s - stretch[v])))).toBeLessThan(0.02);
  });

  it('starts from where the knit lies that has slid off, round the bend of the leg too', () => {
    const h = new Hosiery(body), v = body.vid(0, 10, 106), drag = take(h, v);
    for (let i = 1; i <= 60; i++) drag(i * 0.002, i * 0.0003, 0);
    h.release();
    rest(h);
    expect(h.holeCount).toBeGreaterThan(5);
    const lay = h.pos.slice();
    h.mend();
    h['followSkin']();
    let most = 0;
    for (let u = 0; u < h.n; u++) most = Math.max(most, Math.hypot(h.pos[3 * u] - lay[3 * u], h.pos[3 * u + 1] - lay[3 * u + 1], h.pos[3 * u + 2] - lay[3 * u + 2]));
    expect(most).toBeLessThan(0.001);
  });

  // The page looked at its buttons again 1.1 s after the mend began, by the clock: on a slow machine, or while nobody was looking at
  // the page, the holes were not closed by then, and there was something to mend for good.
  it('says when it is over, for the page to look at its buttons', () => {
    const h = new Hosiery(body), told: boolean[] = [];
    h.punch(0, 20, 110, 3);
    rest(h);
    expect(h.evMended).toBe(false);
    h.mend();
    while (h['mendT'] > 0) {
      expect(h.damaged).toBe(true);
      h.step(STEP, false);
      told.push(h.evMended);
    }
    expect(h.damaged).toBe(false);
    expect(told.indexOf(true)).toBe(told.length - 1);
    h.step(STEP, false);
    expect(h.evMended).toBe(false);
    // (the page itself cannot be loaded without a browser: its words are looked at)
    const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
    expect(main).toMatch(/\n  if \(hos\.evMended\) refreshButtons\(\);/);
    expect(main).not.toMatch(/setTimeout\(refreshButtons/);
  });

  // The skirt can be taken hold of while the tights are still closing, and what is kept then is what an undo brings back.
  it('is not taken back by an undo of what is done while the holes close', () => {
    const h = new Hosiery(body);
    h.step(STEP, false);
    const whole = seen(h);
    h.punch(0, 20, 110, 3);
    rest(h);
    h.mend();
    for (let i = 0; i < 20; i++) h.step(STEP, false);
    // undone when they are closed, they stay closed
    const kept = h.snapshot();
    rest(h);
    h.restore(kept);
    rest(h);
    expect(h.damaged).toBe(false);
    expect(seen(h)).toEqual(whole);
    // and undone at once, they go on closing: they are not closed all at once
    h.punch(1, 12, 120, 2);
    rest(h);
    h.mend();
    for (let i = 0; i < 20; i++) h.step(STEP, false);
    h.restore(h.snapshot());
    for (let i = 0; i < 20; i++) h.step(STEP, false);
    expect(h.damaged).toBe(true);
    rest(h);
    expect(seen(h)).toEqual(whole);
    // Nor by what was kept for a hand that had hold of the cloth when the mend was asked for (from the keyboard).
    const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
    expect(main).toMatch(/\n    undoStack\.length = 0;\n(?: +\/\/.*\n)* +pending = null;\n/);
  });
});

describe('a hole seen from afar', () => {
  /** How much of a pixel the knit covers that is `level` whole (the outline of a hole is at 0.5), where the pixel takes in so many wales and courses: by the words of the shader (knitAt in render/shade.ts). */
  const covers = (() => {
    const says = (name: string) => new RegExp(`[ ,]${name} = (.+?)(?:;|, \\w+ = )`).exec(KNIT_PARS.slice(KNIT_PARS.indexOf('float level = dmg.r')))![1];
    const work = new Function('level', 'fw', 'dmg', 'clamp', 'max', 'min', `const slope = ${says('slope')}, whole = ${says('whole')}; return ${says('edge')};`);
    return (level: number, wales: number, courses: number): number => work(level, { x: wales, y: courses }, { a: 0 }, (x: number, a: number, b: number) => Math.min(b, Math.max(a, x)), Math.max, Math.min);
  })();

  // A pixel that takes in several stitches was reckoned to stand on the outline wherever it was: a third of the knit
  // was drawn all over a hole, and a fifth was missing from the whole knit beside it.
  it('has nothing of the knit left in it, and none missing beside it', () => {
    // (from the cell next to a hole, or gone, on: the unevenness of the outline is 0.07 either way)
    for (const [wales, courses] of [[0.1, 0.05], [0.6, 0.4], [1.5, 1], [3, 2], [6, 4]]) {
      const where = `${wales} wales and ${courses} courses to a pixel`;
      expect(covers(1.5 - KNIT_EDGE, wales, courses), where).toBe(1);
      expect(covers(0.57, wales, courses), where).toBeGreaterThan(0.9);
      expect(covers(0.5, wales, courses), where).toBeCloseTo(0.5, 5);
      expect(covers(0.4, wales, courses), where).toBe(0);
      expect(covers(0.5 - KNIT_EDGE, wales, courses), where).toBe(0);
    }
  });
});

describe('a ladder seen from afar', () => {
  // By the words of the shader (knitAt in render/shade.ts), as above.
  const from = KNIT_PARS.indexOf('float wide = '), to = KNIT_PARS.indexOf('lad = max(lad, run', from);
  /** how much of a pixel is ladder whose middle lies `at` wales around the leg and that is so many wales wide, where the wale numbered 10 has run */
  const share = (() => {
    const code = KNIT_PARS.slice(from, to).replace('vec4(0.0)', 'null').replace(/\b(?:float|int|vec4) (?=\w+ =)/g, 'let ').replace(/\bfloat\(/g, 'Number(');
    const work = new Function('kf', 'fw', 'own', 'knitLadder', 'side', 'g', 'clamp', 'floor', 'min', 'max', `${code} return run / wide;`);
    return (at: number, wales: number): number => work({ x: at }, { x: wales }, { x: Math.floor(at) }, (wale: number) => ({ x: wale === 10 ? 1 : 0 }), 0, { y: 0 },
      (x: number, a: number, b: number) => Math.min(b, Math.max(a, x)), Math.floor, Math.min, Math.max);
  })();

  // It was looked for at three places across the pixel: it came and went by thirds as the view turned, and stood there as a row of dots.
  it('takes up as much of a pixel as it is wide, wherever in the pixel it lies', () => {
    expect(from).toBeGreaterThan(0);
    expect(to).toBeGreaterThan(from);
    const STEP = 1 / 64;
    for (const wales of [0.1, 0.7, 1.4, 2.6, 4]) {
      let all = 0, jump = 0;
      for (let at = 5; at < 16; at += STEP) {
        all += share(at, wales) * STEP;
        jump = Math.max(jump, Math.abs(share(at + STEP, wales) - share(at, wales)));
      }
      expect(all, `${wales} wales to a pixel`).toBeCloseTo(1, 3);
      expect(jump, `${wales} wales to a pixel`).toBeLessThan(STEP / wales + 1e-6);
      expect(share(10.5, wales), `${wales} wales to a pixel`).toBeCloseTo(Math.min(1, 1 / wales), 6);
    }
  });

  // (Their optical depths were mixed: beside a knit that lets nothing through nothing was left of it.)
  it('lets its share of the light through, however dense the knit beside it is', () => {
    const says = /if \(lad > 0\.0\) tau = (.+);/.exec(KNIT_PARS)![1].replace(/knitRungs\(.+?\)/, 'rungs');
    const work = new Function('tau', 'rungs', 'lad', 'log', 'exp', 'mix', `return ${says};`);
    const passes = (tau: number, rungs: number, lad: number): number => Math.exp(-work(tau, rungs, lad, Math.log, Math.exp, (a: number, b: number, t: number) => a + (b - a) * t));
    for (const tau of [0.3, 1.2, 5]) for (const lad of [0.2, 0.5, 1]) expect(passes(tau, 0.1, lad)).toBeCloseTo(lad * Math.exp(-0.1) + (1 - lad) * Math.exp(-tau), 6);
  });
});
