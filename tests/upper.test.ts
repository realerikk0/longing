// Holds the figure above the waist to what it is meant to be.
//
// 1. Its measures against the women of the AIST/HQL 2003 survey (see docs/optimization-plan.md),
//    lengths scaled to the stature of the figure; where the slim build of the figure
//    departs from the survey's mean (bust, breasts, upper arm, wrist), against Size Korea's slim group.
// 2. The meshes: closed where they should be, on their surfaces, the same on both sides (but for the
//    creases of the sleeves), the rounded upper edge of the dress and the ends of its sleeves lying on the
//    skin, the shoulders and the neck bare above it.
// 3. The bones: nothing moves at rest, bones keep their lengths, the two sides mirror each other,
//    the head stays up over a pelvis that tips.
// 4. The shoulders with the arms hanging, as the page shows them: how they slope, how broad they
//    are, that the dress leaves them bare and how little its band adds below them, and that they
//    keep their form when the arms move.

import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { describe, expect, it, vi } from 'vitest';
import { H, KNOBS, UP } from '../src/body/figure';
import { ZONE, headHalf, upNeck } from '../src/body/headModel';
import { HEAD } from '../src/body/headShape';
import { Skeleton } from '../src/body/skeleton';
import { type NetMesh } from '../src/body/surfaceNets';
import { ARM_BONES, type ArmPose, NUB, Skinned, UB, UpperRig, easyArm } from '../src/body/upperBody';
import { BodyMesh } from '../src/body/bodyMesh';
import { Occluder } from '../src/body/occluder';
import { SLEEVE_X, TOP, WAIST_SEAM, belowEdge, makeTop, sdfTop, topLoose, pastWrist, skinNet, topCovers, topNet, underNet } from '../src/body/upperMesh';
import { ARM_A, ARM_F, ARM_P, FINGERS, FORE, JOINT, LEN, UPPER_ARM, sdfUpper } from '../src/body/upperShape';
import { Y_WAIST } from '../src/sim/skirt';

type Shape = typeof import('../src/body/upperShape');

/** the outline of the figure in a plane through o spanned by e1 and e2, found outward from o */
function ring(sdf: Shape['sdfUpper'], o: number[], e1: number[], e2: number[], rmax: number, n = 180): number[][] {
  const pts: number[][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    const at = (r: number) => sdf(Math.abs(o[0] + (e1[0] * c + e2[0] * s) * r), o[1] + (e1[1] * c + e2[1] * s) * r, o[2] + (e1[2] * c + e2[2] * s) * r);
    let r = 0.002;
    while (r < rmax && at(r) < 0) r += 0.002;
    let lo = r - 0.002, hi = r;
    for (let k = 0; k < 20; k++) { const m = (lo + hi) / 2; if (at(m) < 0) lo = m; else hi = m; }
    pts.push([c * lo, s * lo]);
  }
  return pts;
}
const dot = (p: ArrayLike<number>, q: ArrayLike<number>) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const girth = (p: number[][]) => p.reduce((s, q, i) => s + Math.hypot(q[0] - p[(i + 1) % p.length][0], q[1] - p[(i + 1) % p.length][1]), 0);
/** what a tape measures: it spans the hollows */
function hull(p: number[][]): number[][] {
  const s = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: number[][] = [], up: number[][] = [];
  for (const q of s) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of s.reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
const extent = (p: number[][], c: number) => Math.max(...p.map((q) => q[c])) - Math.min(...p.map((q) => q[c]));
const X = [1, 0, 0], Z = [0, 0, 1];
const within = (value: number, target: number, tol: number, what: string) =>
  expect(Math.abs(value / target - 1), `${what}: ${(value * 1000).toFixed(1)} mm, target ${(target * 1000).toFixed(1)} mm (allowed ±${tol * 100}%)`).toBeLessThanOrEqual(tol);

describe('upper body: measures (AIST/HQL 2003, women, lengths x stature)', () => {
  const trunk = (y: number) => ring(sdfUpper, [0, y, -0.01], X, Z, 0.2);
  const arm = (t: number) => {
    const s = JOINT.shoulder;
    return ring(sdfUpper, [s[0] + ARM_A[0] * t, s[1] + ARM_A[1] * t, s[2] + ARM_A[2] * t], ARM_P, ARM_F, 0.08);
  };
  // (the girths of the trunk are not scaled by stature: the figure is taller than the survey's mean but no heavier)
  it('bust girth and depth', () => {
    const p = trunk(UP.bust);
    // (the slim build: Size Korea's women under a body mass index of 18.5, Lim & Park 2011:
    // 791 and 197 mm at 1633 mm of stature, brought to this figure's)
    // (and a figure with fuller breasts than her build's has a cup more of them for each 1 of the knob:
    // 25 mm of girth, which stand 16 mm further out)
    within(girth(hull(p)), 0.791 * (UP.vertex / 1.633) + 0.025 * KNOBS.bust, 0.05, 'bust girth');
    within(extent(p, 1), 0.197 * (UP.vertex / 1.633) + 0.016 * KNOBS.bust, 0.06, 'bust depth');
  });
  it('underbust girth and depth', () => {
    const p = trunk(UP.underbust);
    // (as the bust: not scaled. It was, while the breasts reached down past this line and made it 759 mm)
    within(girth(hull(p)), 0.7158, 0.05, 'underbust girth');
    within(extent(p, 1), 0.1849, 0.06, 'underbust depth');
  });
  it('the bust stands out from the chest under it by a cup or so (10 to 16 cm of girth)', () => {
    const d = girth(hull(trunk(UP.bust))) - girth(hull(trunk(UP.underbust)));
    expect(d).toBeGreaterThan(0.10);
    expect(d).toBeLessThan(0.16);
  });
  it('the breasts: fullest near the bust line, a hand apart, within the breadth of the chest, a fold under them', () => {
    const front = (x: number, yy: number) => { let z = 0.25; while (sdfUpper(x, yy, z) > 0 && z > -0.1) z -= 0.0005; return z; };
    let bp = [0, 0, -1];
    for (let yy = UP.underbust - 0.02; yy < UP.axilla + 0.04; yy += 0.004) for (let x = 0.03; x < 0.16; x += 0.004) { const z = front(x, yy); if (z > bp[2]) bp = [x, yy, z]; }
    expect(Math.abs(bp[1] - UP.bust)).toBeLessThan(0.015);
    expect(2 * bp[0]).toBeGreaterThan(0.15);
    expect(2 * bp[0]).toBeLessThan(0.19);
    // they stand some 20 mm before the chest between them at that height (30 on a fuller build)
    expect(bp[2] - front(0, bp[1])).toBeGreaterThan(0.015);
    expect(bp[2] - front(0, bp[1])).toBeLessThan(0.035);
    // seen from the front they do not widen the trunk: at the bust line it is no wider than under the arms
    expect(extent(trunk(UP.bust), 0)).toBeLessThan(extent(trunk(UP.axilla - 0.012), 0) + 0.004);
    // under them the chest comes back in: from the fullest point down to the underbust line by 15 mm and more
    expect(bp[2] - front(bp[0], UP.underbust)).toBeGreaterThan(0.015);
    // and above them the slope is long: a third of the way up to the collarbone it is still out before the chest
    const up = bp[1] + (UP.suprasternale - bp[1]) / 3;
    expect(front(bp[0], up)).toBeGreaterThan(front(0, up) + 0.004);
  });
  it('the pit of the throat is a shallow bowl, and collarbones and tendons rise softly from it', () => {
    const front = (x: number, y: number) => { let z = 0.2; for (let k = 0; k < 30; k++) z -= sdfUpper(x, y, z) * 0.8; return z; };
    const S = UP.suprasternale, from = (y: number) => front(0, S + y);
    // the inner ends of the collarbones stand before it by 4 to 5 mm: a finger's tip lies in it. (With 3 mm and less a
    // light from before her makes nothing of it, and the neck goes down into the collar like a column.)
    let deep = 0;
    for (let y = -0.004; y < 0.015; y += 0.003) for (let x = 0.014; x < 0.023; x += 0.002) deep = Math.max(deep, front(x, S + y) - from(y));
    expect(deep).toBeGreaterThan(0.004);
    expect(deep).toBeLessThan(0.0051);
    // Nowhere within 30 mm of the middle does the skin rise by more than one in 2.1, or turn by more than 28 degrees
    // within 4 mm: a lamp that stands to the side draws a bright hook along what is sharper than that.
    let steep = 0, turn = 0;
    for (let y = -0.020; y < 0.021; y += 0.004) for (let x = 0.002; x < 0.031; x += 0.002) {
      const a = (front(x, S + y) - front(Math.abs(x - 0.004), S + y)) / 0.004, b = (front(x + 0.004, S + y) - front(x, S + y)) / 0.004;
      steep = Math.max(steep, Math.abs(b)); turn = Math.max(turn, Math.abs(Math.atan(b) - Math.atan(a)));
    }
    expect(steep).toBeLessThan(0.48);
    expect((turn * 180) / Math.PI).toBeLessThan(28);
  });
  it('neck girth, at its narrowest', () => {
    let least = 1;
    const t = (20 * Math.PI) / 180;
    for (let y = UP.neckSide; y < UP.chin + 0.01; y += 0.004) least = Math.min(least, girth(ring(sdfUpper, [0, y, -0.012], X, [0, -Math.sin(t), Math.cos(t)], 0.12)));
    // (the survey's, and as much slighter as her head is smaller than theirs: figure.ts, the knob `head`)
    within(least, 0.3065 * LEN * KNOBS.head, 0.05, 'neck girth');
  });
  it('upper arm girth, at its fullest', () => {
    let most = 0;
    for (let t = 0.07; t < 0.2; t += 0.01) most = Math.max(most, girth(arm(t * LEN)));
    // (the slim build: the survey's mean less 8 %)
    within(most, 0.258 * 0.92 * LEN, 0.06, 'upper arm girth');
  });
  it('forearm girth, at its fullest', () => {
    let most = 0;
    for (let t = 0.02; t < 0.12; t += 0.01) most = Math.max(most, girth(arm(UPPER_ARM + t * LEN)));
    within(most, 0.2281 * LEN, 0.07, 'forearm girth');
  });
  it('wrist girth, breadth and thickness', () => {
    const p = arm(UPPER_ARM + FORE);
    // (the slim build: the survey's mean less 8 %, as the upper arm has it and as the hand is less broad)
    within(girth(p), 0.1505 * 0.92 * LEN, 0.06, 'wrist girth');
    within(extent(p, 1), 0.0513 * LEN, 0.12, 'wrist breadth');
    within(extent(p, 0), 0.0357 * LEN, 0.12, 'wrist thickness');
  });
  // (its breadth and thickness are those of the mesh that is drawn, which the shape here only stands in for: hand.test.ts)
  it('hand: length with the fingers out straight', () => {
    const f = FINGERS[2];
    let len = f.r[3];
    for (let k = 0; k < 3; k++) len += Math.hypot(f.joint[k + 1][0] - f.joint[k][0], f.joint[k + 1][1] - f.joint[k][1], f.joint[k + 1][2] - f.joint[k][2]);
    len += pastWrist(f.joint[0][0], f.joint[0][1], f.joint[0][2]);
    within(len, 0.173 * LEN, 0.05, 'hand length');
  });
  it('the arm from the acromion to the wrist', () => {
    // (taken between landmarks on the skin: the shoulder joint lies below the acromion)
    const s = JOINT.shoulder, w = JOINT.wrist;
    within(Math.hypot(w[0] - s[0], w[1] - s[1]) + (UP.acromion - s[1]), (0.2924 + 0.2269) * LEN, 0.04, 'acromion to wrist');
  });
  // (the survey's times the knob `head`: hers is that of the pictures she is made after)
  it('head height', () => within(UP.vertex - UP.chin, 0.2235 * LEN * KNOBS.head, 0.04, 'vertex to chin'));
});

for (const preset of ['default', 'slim', 'mean', 'ideal']) {
  describe(`upper body on figure "${preset}"`, async () => {
    vi.resetModules();
    (globalThis as { __LONGING_FIGURE__?: string }).__LONGING_FIGURE__ = preset;
    const shape: Shape = await import('../src/body/upperShape');
    const fig = await import('../src/body/figure');
    it('joins the hips without a step, all the way round', () => {
      // the outline every 2 mm of height across the join: its slope changes by less than half a
      // millimetre from one height to the next, in every direction
      let was: number[] | null = null, was2: number[] | null = null, worst = 0;
      // (up to 35 mm over the top edge: above that is the fold under the breasts, which is meant to be one)
      for (let y = fig.H.top - 0.06; y < fig.H.top + 0.035; y += 0.002) {
        const p = ring(shape.sdfUpper, [0, y, -0.01], X, Z, 0.25, 72).map((q) => Math.hypot(q[0], q[1]));
        if (was && was2) for (let i = 0; i < p.length; i++) worst = Math.max(worst, Math.abs(p[i] - 2 * was[i] + was2[i]));
        was2 = was; was = p;
      }
      expect(worst).toBeLessThan(0.0005);
    });
    it('is solid from the waist to the crown and out to the fingertips', () => {
      for (let y = fig.H.top; y < fig.UP.vertex - 0.005; y += 0.01) expect(shape.sdfUpper(0, y, (y > fig.UP.chin ? 0.01 : -0.01) - fig.backAt(y)), `y = ${y.toFixed(3)}`).toBeLessThan(0);
      const s = shape.JOINT.shoulder;
      for (let t = 0; t < shape.UPPER_ARM + shape.FORE + 0.09 * shape.LEN; t += 0.01) {
        expect(shape.sdfUpper(s[0] + shape.ARM_A[0] * t, s[1] + shape.ARM_A[1] * t, s[2] + shape.ARM_A[2] * t), `${t.toFixed(2)} m along the arm`).toBeLessThan(0);
      }
      for (const f of shape.FINGERS) for (const j of f.joint) expect(shape.sdfUpper(j[0], j[1], j[2])).toBeLessThan(0);
    });
  });
}

describe('upper body on a figure whose head is carried further back', async () => {
  vi.resetModules();
  (globalThis as { __LONGING_FIGURE__?: unknown }).__LONGING_FIGURE__ = { poise: 0.014 };
  const shape: Shape = await import('../src/body/upperShape');
  const fig = await import('../src/body/figure');
  const { HEAD_UNDER, skinPart } = await import('../src/body/upperMesh');
  const { HEAD } = await import('../src/body/headShape');
  const { NECK_JOIN, upNeck } = await import('../src/body/headModel');
  it('the head goes as a whole, the neck under it less and less, the pit of the throat not at all', () => {
    expect(fig.KNOBS.poise).toBe(0.014);
    expect(fig.poiseAt(fig.UP.chin - 0.010)).toBe(0.014);
    expect(fig.poiseAt(fig.UP.neckSide)).toBeCloseTo(0.6 * 0.014, 6);
    expect(fig.poiseAt(fig.UP.suprasternale)).toBe(0);
    // (evenly: nowhere does a millimetre of height take more than 0.7 mm of the way)
    let was = 0;
    for (let y = fig.UP.suprasternale; y < fig.UP.chin; y += 0.001) {
      const p = fig.poiseAt(y);
      expect(p - was).toBeGreaterThanOrEqual(0);
      expect(p - was).toBeLessThan(0.0007);
      was = p;
    }
    // the front of the throat stands so much further back for it, at every height: 40 mm under the chin by what the neck goes there
    const front = (y: number, more: number) => { let z = 0.15; while (shape.sdfUpper(0, y, z) > 0 && z > -0.1) z -= 0.0002; return z + more; };
    for (const d of [0.02, 0.03, 0.04, 0.05, 0.06]) {
      const y = fig.UP.chin - d, e = 0.0005;
      // (a step in it would be a sudden change of how fast it goes back)
      expect(Math.abs(front(y + e, fig.poiseAt(y + e)) - 2 * front(y, fig.poiseAt(y)) + front(y - e, fig.poiseAt(y - e))), `${d * 1000} mm under the chin`).toBeLessThan(0.0005);
    }
  });
  it('and takes what it has of the throat with the neck: its lower end lies on the skin there, as far beneath it as the chest is to cover it', () => {
    const head = skinPart('head');
    let worst = 0, sum = 0, n = 0;
    for (let v = 0; v < head.n; v++) {
      const x = head.pos[v * 3], y = head.pos[v * 3 + 1], z = head.pos[v * 3 + 2];
      if (upNeck((y - HEAD.y0) / HEAD.s, HEAD.deep(y, z)) > NECK_JOIN[0] + 0.004) continue;
      const off = Math.abs(shape.sdfUpper(Math.abs(x), y, z) + HEAD_UNDER);
      worst = Math.max(worst, off); sum += off; n++;
    }
    expect(n).toBeGreaterThan(300);
    // (laid on as a whole, as it was before it was laid on the neck by height, it stood up to 10 mm off)
    expect(sum / n).toBeLessThan(0.0001);
    expect(worst).toBeLessThan(0.0015);
  });
});

function sound(net: NetMesh) {
  for (let i = 0; i < net.n * 3; i++) if (!Number.isFinite(net.pos[i]) || !Number.isFinite(net.nrm[i])) return false;
  for (let i = 0; i < net.indices.length; i++) if (net.indices[i] >= net.n) return false;
  return true;
}
/** how many edges belong to one triangle only, and to more than two */
function edges(net: NetMesh) {
  const count = new Map<number, number>();
  for (let t = 0; t < net.indices.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = net.indices[t + k], b = net.indices[t + (k + 1) % 3], key = a < b ? a * net.n + b : b * net.n + a;
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  let open = 0, many = 0;
  for (const c of count.values()) { if (c === 1) open++; else if (c > 2) many++; }
  return { open, many, all: count.size };
}

describe('the head on the neck', () => {
  // The lower end of the head and the upper end of the chest's skin are two meshes of one surface, the chest's the finer. Where
  // both are, the chest's is to be the one that is seen: in a hollow a large face stands further before the surface than a small
  // one, and between neck and shoulder those of the head showed through as a dark patch with a jagged edge. (Hair that hung
  // before the shoulders hid it; hair worn behind them does not.)
  const net = skinNet(), skinned = new Skinned(net), skel = new Skeleton(), rig = new UpperRig(skel);
  const up = (v: number) => upNeck((skinned.rest[v * 3 + 1] - HEAD.y0) / HEAD.s, HEAD.deep(skinned.rest[v * 3 + 1], skinned.rest[v * 3 + 2]));
  const ofHead: number[] = [], ofChest: number[] = [];
  for (let t = 0; t < net.indices.length; t += 3) {
    const v = [net.indices[t], net.indices[t + 1], net.indices[t + 2]];
    if (v[0] >= net.n - net.hands.n) continue;
    if (t < net.head.count ? Math.min(...v.map(up)) < -0.0225 : Math.max(...v.map(up)) > -0.045) (t < net.head.count ? ofHead : ofChest).push(t);
  }
  const places = (k: number) => { const w: number[][] = []; for (let i = 0; i <= k; i++) for (let j = 0; j <= k - i; j++) w.push([i / k, j / k, (k - i - j) / k]); return w; };
  const coarse = places(4), fine = places(6), CELL = 0.0015, key = (x: number, y: number, z: number) => ((Math.floor(x / CELL) + 500) * 2000 + Math.floor(y / CELL)) * 2000 + Math.floor(z / CELL) + 500;
  /** how far before the places on the head's faces the chest's skin lies, at the least, and over how many of them it lies at all */
  const before = (pos: Float32Array, nrm: Float32Array) => {
    const cells = new Map<number, number[]>(), at = (a: Float32Array, v: number[], w: number[], c: number) => w[0] * a[v[0] * 3 + c] + w[1] * a[v[1] * 3 + c] + w[2] * a[v[2] * 3 + c];
    for (const t of ofChest) { const v = [net.indices[t], net.indices[t + 1], net.indices[t + 2]]; for (const w of fine) { const p = [0, 1, 2].map((c) => at(pos, v, w, c)), k = key(p[0], p[1], p[2]), a = cells.get(k); if (a) a.push(...p); else cells.set(k, p); } }
    let least = 9, covered = 0;
    for (const t of ofHead) {
      const v = [net.indices[t], net.indices[t + 1], net.indices[t + 2]];
      for (const w of coarse) {
        if (w[0] * up(v[0]) + w[1] * up(v[1]) + w[2] * up(v[2]) > -0.0235) continue;
        const p = [0, 1, 2].map((c) => at(pos, v, w, c)), n = [0, 1, 2].map((c) => at(nrm, v, w, c)), l = Math.hypot(n[0], n[1], n[2]) || 1;
        let d = 9;
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
          const a = cells.get(key(p[0] + i * CELL, p[1] + j * CELL, p[2] + k * CELL));
          for (let o = 0; a && o < a.length; o += 3) {
            const q = [a[o] - p[0], a[o + 1] - p[1], a[o + 2] - p[2]], along = (q[0] * n[0] + q[1] * n[1] + q[2] * n[2]) / l, aside = Math.sqrt(Math.max(0, q[0] * q[0] + q[1] * q[1] + q[2] * q[2] - along * along));
            if (aside < 0.0006 && Math.abs(along) < 0.003) d = Math.min(d, along);
          }
        }
        if (d < 8) { covered++; least = Math.min(least, d); }
      }
    }
    return { least, covered };
  };
  it('lies beneath the skin of the chest wherever that covers it, however she holds her head', () => {
    expect(ofHead.length).toBeGreaterThan(900);
    for (const [name, look, turn] of [['standing', [0, 0, 0], 0], ['looking left', [0.6, 0, 0], 0], ['looking down', [0, -0.35, 0], 0], ['leaning', [0, 0, 0.3], 0], ['turned', [0, 0, 0], 0.4]] as const) {
      rig.look = [...look]; rig.turn = turn; rig.update(skel); skinned.skin(rig, true);
      const { least, covered } = before(skinned.pos, skinned.nrm);
      expect(covered, name).toBeGreaterThan(10000);
      // (0.17 mm where it is least, at the upper edge of the chest's skin behind the jaw; 0.7 mm at most places.
      // Drawn on the neck itself the head stood up to half a millimetre before it.)
      expect(least, name).toBeGreaterThan(0.0001);
    }
  });
});

describe('upper body: meshes', () => {
  const skin = skinNet(), top = makeTop().net;
  it('are whole', () => {
    expect(sound(skin)).toBe(true);
    expect(sound(top)).toBe(true);
    expect(skin.n).toBeGreaterThan(20000);
    expect(top.n).toBeGreaterThan(20000);
    // open only along where they are cut off, and nowhere three sheets on an edge
    for (const net of [skin, top]) {
      const e = edges(net);
      expect(e.many).toBe(0);
      expect(e.open / e.all).toBeLessThan(0.02);
    }
  });
  it('lie on their surfaces, normals outward', () => {
    let worst = 0, inward = 0;
    // (the head and the hands are meshes of their own, headModel.ts and handModel.ts: the distance only stands for them, to some millimetres)
    const last = skin.n - skin.hands.n;
    for (let v = skin.head.n; v < last; v++) {
      const x = skin.pos[v * 3], y = skin.pos[v * 3 + 1], z = skin.pos[v * 3 + 2];
      worst = Math.max(worst, Math.abs(sdfUpper(Math.abs(x), y, z)));
      const e = 0.002;
      if (sdfUpper(Math.abs(x + skin.nrm[v * 3] * e), y + skin.nrm[v * 3 + 1] * e, z + skin.nrm[v * 3 + 2] * e) < 0) inward++;
    }
    expect(worst).toBeLessThan(0.0004);
    expect(inward / (last - skin.head.n)).toBeLessThan(0.002);
    worst = 0;
    let under = 1, loins = 0;
    // (the body of the dress; its rounded upper edge and the ends of its sleeves are strips of their own: see below. The two sleeves have creases of their own, so the side is asked for)
    for (let v = 0; v < top.body.n; v++) {
      const x = top.pos[v * 3], y = top.pos[v * 3 + 1], z = top.pos[v * 3 + 2], off = Math.abs(sdfTop(x, y, z));
      if (Math.abs(x) < SLEEVE_X && y < UP.underbust + 0.045) loins = Math.max(loins, off); else worst = Math.max(worst, off);
      under = Math.min(under, sdfUpper(Math.abs(x), y, z));
    }
    // (a vertex is a mean over its cell, and the creases are laid on along the way it faces)
    expect(worst).toBeLessThan(0.0010);
    // (from under the breasts to the band at the hips the cloth goes evenly over what is short in the loins)
    expect(loins).toBeLessThan(0.0015);
    // the cloth is nowhere nearer the skin than where it comes down under the foot of a band
    expect(under).toBeGreaterThan(0.0012);
  });
  // The upper edge of the dress is a strip of its own: row by row from its lip to its foot, so many columns to a row, once round the figure
  // from the middle of the front (each vertex knows how far below the edge its row lies: of the first rows, which turn in to the skin, as of the others).
  const edgeAt = top.body.n, edgeCols = (() => { let i = 1; while (top.band[(edgeAt + i) * 2] === top.band[edgeAt * 2]) i++; return i; })(), edgeRows = top.edge.n / edgeCols;
  /** the row of it that lies along the edge itself: the top of the round */
  const edgeTop = Array.from({ length: edgeRows }, (_, j) => j).find((j) => top.band[(edgeAt + j * edgeCols) * 2] === 0)!;
  it('the upper edge of the dress is turned over in a round that lies on the skin, all the way round the chest, the arms and the back', () => {
    expect(edgeRows).toBeGreaterThan(6); expect(edgeCols).toBeGreaterThan(200); expect(edgeRows * edgeCols).toBe(top.edge.n); expect(edgeTop).toBeGreaterThan(1);
    // Its lip is let into the skin by half a millimetre, 5 mm below the edge on the inside: nowhere does it stand off, or one would see in under it.
    // From there the cloth comes up over the edge and down the outside, as far off the skin as cloth that lies double is thick (5.4 mm), and no further.
    const wrong: string[] = [];
    let line = 0;
    for (let j = 0; j < edgeRows; j++) for (let i = 0; i < edgeCols; i++) {
      const v = edgeAt + j * edgeCols + i, x = Math.abs(top.pos[v * 3]), y = top.pos[v * 3 + 1], z = top.pos[v * 3 + 2], off = sdfUpper(x, y, z), down = top.band[v * 2];
      const ok = off > -0.0008 && (j > 0 || off < 0) && off < 0.0060 && (j <= edgeTop || down < 0.002 || down > 0.0115 || off > 0.0030);
      if (!ok) wrong.push(`row ${j}, column ${i}: ${(off * 1000).toFixed(1)} mm off the skin`);
      // (the top of the round lies along the edge: a row that stands 3 mm off the skin is told a little higher or lower than the skin under it)
      if (j === edgeTop) line = Math.max(line, Math.abs(belowEdge(x, y, z)));
    }
    expect(wrong).toEqual([]);
    expect(line).toBeLessThan(0.0025);
  });
  it('that edge runs round her at one height once the arms hang, 68 mm under the points of the shoulders, and dips between the breasts', () => {
    // (at rest the figure holds its arms out, and the edge goes round each of them square to it)
    const sk = new Skinned(top), rig = new UpperRig(new Skeleton());
    sk.skin(rig, true);
    expect(TOP.edge).toBeCloseTo(UP.acromion - 0.068, 6);
    // (her right shoulder hangs some 4 mm lower than her left, and what is on that arm with it)
    const lower = [0, 1].map((side) => Math.max(0, rig.o[UB.UPPER * 3 + 1] - rig.o[(UB.UPPER + side * ARM_BONES) * 3 + 1]));
    expect(lower[1]).toBeGreaterThan(0.003); expect(lower[1]).toBeLessThan(0.005);
    let dip = 0, trunk = 0, arms = 0;
    for (let i = 0; i < edgeCols; i++) {
      const v = (edgeAt + edgeTop * edgeCols + i) * 3, x = sk.pos[v], up = sk.pos[v + 1] - TOP.edge, z = sk.pos[v + 2];
      // in the middle of the front it lies lower, a finger's breadth to either side of the middle
      if (z > 0 && Math.abs(x) < 0.045) { dip = Math.max(dip, -up); expect(up, `column ${i}`).toBeLessThan(0.003); continue; }
      // across the chest and the back at one height, to 4 mm
      if (Math.abs(x) < 0.105) { trunk++; expect(Math.abs(up), `column ${i}, ${(x * 1000).toFixed(0)} mm from the middle`).toBeLessThan(0.004); continue; }
      // Round an arm it goes with the arm: on the outside of her left one at that height to a millimetre, in the folds before and behind the arm, where the
      // cloth of the trunk goes over into that of the sleeve, lower: by 5 mm before it and by up to 9.5 mm behind it, where the arm hides it.
      arms++;
      expect(up, `column ${i}, ${(x * 1000).toFixed(0)} mm from the middle`).toBeLessThan(0.003);
      expect(up, `column ${i}, ${(x * 1000).toFixed(0)} mm from the middle`).toBeGreaterThan(-0.011 - lower[x > 0 ? 0 : 1]);
      if (z > -0.045 && Math.abs(x) > 0.19) expect(up, `column ${i}, on the outside of the arm`).toBeGreaterThan(-0.0025 - 1.2 * lower[x > 0 ? 0 : 1]);
    }
    expect(trunk).toBeGreaterThan(edgeCols * 0.35); expect(arms).toBeGreaterThan(edgeCols * 0.35);
    expect(dip).toBeGreaterThan(TOP.dip - 0.003); expect(dip).toBeLessThan(TOP.dip + 0.003);
  });
  it('and the body of the dress begins under the foot of that round, so that there is no gap between the two', () => {
    // (the foot of the round dips under the cloth of the body, which lies double there and is so much thicker than the round's foot is high)
    // (In the crease behind the pit of the arm, where the back of the arm lies against the back and nobody looks, the
    // round is found step by step and the body's mesh is drawn in: there its nearest corner may be 7 mm off.)
    let gap = 0, creased = 0, under = 0, where = '';
    for (let v = edgeAt; v < edgeAt + top.edge.n; v++) {
      if (top.band[v * 2] < TOP.band || (v - edgeAt) / edgeCols < edgeTop) continue;
      const x = top.pos[v * 3], y = top.pos[v * 3 + 1], z = top.pos[v * 3 + 2];
      let near = 1;
      for (let b = 0; b < top.body.n; b++) near = Math.min(near, Math.hypot(x - top.pos[b * 3], y - top.pos[b * 3 + 1], z - top.pos[b * 3 + 2]));
      if (Math.abs(x) > 0.125 && Math.abs(x) < 0.165 && z < -0.045) { creased = Math.max(creased, near); continue; }
      if (near > gap) { gap = near; where = `column ${(v - edgeAt) % edgeCols}, at ${[x, y, z].map((c) => (c * 1000).toFixed(0))}`; }
      // how far beneath the outside of the body it lies
      under = Math.max(under, -sdfTop(x, y, z));
    }
    // (the body's mesh has a corner every 4 to 5 mm)
    expect(gap, where).toBeLessThan(0.006);
    expect(creased).toBeLessThan(0.007);
    expect(under).toBeLessThan(0.0045);
  });
  it('above that edge she is bare: neck, collarbones and shoulders are not the dress\'s to cover, and the skin that shows goes on under its edge all the way round', () => {
    const front = (x: number, y: number, back = false) => { let a = back ? -0.25 : 0.25, b = -0.03; for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if (sdfUpper(x, y, m) > 0) a = m; else b = m; } return a; };
    const near = (x: number, y: number, z: number) => {
      let best = 1;
      for (let v = 0; v < skin.n; v++) best = Math.min(best, Math.hypot(skin.pos[v * 3] - x, skin.pos[v * 3 + 1] - y, skin.pos[v * 3 + 2] - z));
      return best;
    };
    // the pit of the throat, a collarbone, the top of a shoulder near the neck and at its point, the hollow over the breast; the nape and a shoulder blade
    for (const [x, y, back] of [[0, UP.suprasternale, 0], [0.07, UP.suprasternale - 0.004, 0], [0.06, UP.neckSide - 0.03, 0], [0.14, UP.acromion - 0.012, 0], [0.09, TOP.edge + 0.02, 0], [0, UP.cervicale - 0.02, 1], [0.08, TOP.edge + 0.02, 1]]) {
      const z = front(x, y, back === 1);
      expect(sdfUpper(x, y, -0.03), `(${x}, ${y.toFixed(3)})`).toBeLessThan(0);
      for (const side of [1, -1]) {
        expect(topCovers(side * x, y, z), `(${x}, ${y.toFixed(3)}, ${z.toFixed(3)})`).toBe(false);
        expect(belowEdge(side * x, y, z), `(${x}, ${y.toFixed(3)}, ${z.toFixed(3)})`).toBeLessThan(-0.015);
        expect(near(side * x, y, z), `(${x}, ${y.toFixed(3)}, ${z.toFixed(3)})`).toBeLessThan(0.004);
      }
    }
    // and just under the edge the dress begins: 4 mm below it, in front and behind
    for (const [x, back] of [[0, 0], [0.08, 0], [0, 1], [0.08, 1]]) {
      const y = TOP.edge - (back ? 0 : TOP.dip * Math.exp(-((x / TOP.dipHalf) ** 2))) - 0.004;
      expect(topCovers(x, y, front(x, y, back === 1)), `(${x}, ${y.toFixed(3)})`).toBe(true);
    }
    // Nothing of the dress reaches above its edge but the top of the round, by what that stands off the skin;
    let over = 0;
    for (let v = 0; v < top.n; v++) over = Math.max(over, -belowEdge(top.pos[v * 3], top.pos[v * 3 + 1], top.pos[v * 3 + 2]));
    expect(over).toBeLessThan(0.003);
    // and under the lip of the round there is skin, wherever round her it lies (the skin that shows ends 30 mm under the edge).
    let bare = 0;
    for (let i = 0; i < edgeCols; i += 2) { const v = (edgeAt + i) * 3; bare = Math.max(bare, near(top.pos[v], top.pos[v + 1], top.pos[v + 2])); }
    expect(bare).toBeLessThan(0.004);
    let deep = 0;
    for (let v = skin.head.n; v < skin.n - skin.hands.n; v++) deep = Math.max(deep, belowEdge(skin.pos[v * 3], skin.pos[v * 3 + 1], skin.pos[v * 3 + 2]));
    expect(deep).toBeGreaterThan(0.025); expect(deep).toBeLessThan(0.035);
  });
  it('the cuffs close on the wrists with a round edge, and the sleeves end over their feet', () => {
    const wrist = 0.0008, loop = new Map<number, number>();
    let edge = 0, high = 0, gap = 0;
    for (let v = top.body.n + top.edge.n; v < top.n; v++) {
      const x = top.pos[v * 3], y = top.pos[v * 3 + 1], z = top.pos[v * 3 + 2], off = sdfUpper(Math.abs(x), y, z), out = top.band[v * 2], along = TOP.cuff - pastWrist(x, y, z);
      // what is let into the skin is the edge, at the line where the cuff ends: it stands off nowhere, or one would see in under it
      if (off < 0) { edge = Math.max(edge, Math.abs(along)); loop.set(Math.sign(x), (loop.get(Math.sign(x)) ?? 0) + 1); }
      expect(off).toBeGreaterThan(-wrist);
      // (over what is hollow beside the tendons of the wrist the band goes straight)
      if (out > 0.002 && out < 0.9 * TOP.cuffBand) { expect(off).toBeGreaterThan(0.0012); high = Math.max(high, off); }
      if (out < TOP.cuffBand) continue;
      let near = 1;
      for (let b = 0; b < top.body.n; b++) near = Math.min(near, Math.hypot(x - top.pos[b * 3], y - top.pos[b * 3 + 1], z - top.pos[b * 3 + 2]));
      gap = Math.max(gap, near);
    }
    expect(edge).toBeLessThan(0.0008);
    // all the way round both wrists
    expect([loop.get(1), loop.get(-1)]).toEqual([loop.get(1), loop.get(1)]);
    expect(loop.get(1)).toBeGreaterThanOrEqual(70);
    expect(high).toBeLessThan(0.0045);
    expect(gap).toBeLessThan(0.005);
  });
  it('a cuff is a straight band: narrowest at its edge, and nowhere drawn in between its edge and its foot', () => {
    // It is cut straight along the arm, and closes on the wrist at its edge. (The edge lies on the knob of the ulna, over which
    // the forearm is thinner again: a cuff that follows the skin there stands out like a bell, by 2.3 mm.)
    const N = 72, base = top.body.n + top.edge.n, rows = (top.n - base) / 2 / N, s = JOINT.shoulder;
    // the rows from 2.4 mm from the edge to 38.5 mm, where the sleeve begins to lap over it
    const at = Array.from({ length: rows }, (_, j) => j).filter((j) => { const d = top.band[(base + j * N) * 2]; return d > 0.002 && d < 0.039; });
    expect(at.length).toBeGreaterThan(5);
    for (const cuff of [0, 1]) {
      const place = (j: number, i: number) => [0, 1, 2].map((k) => top.pos[(base + (cuff * rows + j) * N + (i % N)) * 3 + k] * (k === 0 && cuff ? -1 : 1));
      const across = (j: number, i: number) => { const q = place(j, i).map((c, k) => c - s[k]); return [dot(q, ARM_P), dot(q, ARM_F)]; }, off = (j: number, i: number) => Math.hypot(...across(j, i));
      const round = at.map((j) => girth(Array.from({ length: N }, (_, i) => across(j, i))));
      for (let j = 1; j < round.length; j++) expect(round[j], `the girth of row ${at[j]}`).toBeGreaterThan(round[j - 1] + 0.0004);
      expect(round[0]).toBeGreaterThan(0.145); expect(round[0]).toBeLessThan(0.156);
      const a = at[0], b = at[at.length - 1], from = top.band[(base + a * N) * 2], to = top.band[(base + b * N) * 2];
      for (const j of at) for (let i = 0; i < N; i++) {
        const u = (top.band[(base + j * N) * 2] - from) / (to - from), straight = off(a, i) + (off(b, i) - off(a, i)) * u;
        expect(straight - off(j, i), `row ${j}, column ${i}`).toBeLessThan(0.0007);
      }
    }
  });
  it('the dress is fitted: it stands a few millimetres off at the most, closes about the wrists, and goes into the band at the hips evenly all round', () => {
    let most = 0, least = 0;
    for (let v = 0; v < top.n; v++) {
      const d = topLoose(top.pos[v * 3], top.pos[v * 3 + 1], top.pos[v * 3 + 2]);
      most = Math.max(most, d); least = Math.min(least, d);
    }
    // (most on the forearms, where the sleeves lie pushed up in folds, and over the knot of the sash, where the cloth is gathered: 7 mm; the knitted top hung up to 14 mm off)
    expect(most).toBeGreaterThan(0.003);
    expect(most).toBeLessThan(0.008);
    // (a fold of the band at the upper edge goes in by a millimetre: the cloth lies double there, 5.4 mm off the skin, and comes nowhere near it)
    expect(least).toBeGreaterThan(-0.0011);
    expect(TOP.thick + TOP.foldThick + least).toBeGreaterThan(0.004);
    for (let a = 0; a < 6.3; a += 0.2) {
      // (where it goes into the band the skirt is sewn to it stands as far off the body as the upper edge of that band does, the same all round: render/skirtMaterial.ts)
      for (const up of [0.002, 0.02]) expect(topLoose(0.13 * Math.sin(a), TOP.hem + up, 0.09 * Math.cos(a))).toBeCloseTo(0.0028, 5);
      const w = JOINT.wrist, r = 0.024, q = [w[0] - ARM_A[0] * 0.03 + r * Math.cos(a) * -ARM_A[1], w[1] - ARM_A[1] * 0.03 + r * Math.cos(a) * ARM_A[0], w[2] + r * Math.sin(a)];
      for (const side of [1, -1]) expect(topLoose(q[0] * side, q[1], q[2])).toBeLessThan(0.0005);
    }
  });
  it('the top goes over from the breasts to the rib cage under them without a level line across it', () => {
    // Between the breasts the cloth is stretched and stands nearly upright, on the rib cage under them it leans. Where it goes
    // over from the one to the other within 8 mm, at one height all across, a lamp from above draws a line there: 5 degrees in 16 mm did.
    const STEP = 0.008, rows = Array.from({ length: 12 }, () => [0, 0]);
    for (let v = 0; v < top.body.n; v++) {
      const k = Math.floor((top.pos[v * 3 + 1] - (UP.underbust - 0.056)) / STEP);
      if (k < 0 || k >= rows.length || top.pos[v * 3 + 2] < 0.03 || Math.abs(top.pos[v * 3]) > STEP) continue;
      rows[k][0]++; rows[k][1] += Math.atan2(top.nrm[v * 3 + 1], top.nrm[v * 3 + 2]);
    }
    const lean = rows.map(([n, t]) => { expect(n).toBeGreaterThan(2); return ((t / n) * 180) / Math.PI; });
    for (let k = 2; k < lean.length; k++) expect(Math.abs(lean[k] - lean[k - 2]), `${((k - 7) * STEP * 1000).toFixed(0)} mm over the fold`).toBeLessThan(3.5);
  });
  it('the band turned over at the upper edge is 78 mm wide all the way round, and the cloth lies double in it: 3 mm thicker than under it', () => {
    // How far off the skin the cloth lies, as it spans what is hollow there: in twelve parts round the figure and on either arm, within the band
    // (from 30 mm below the edge to 8 mm short of the band's own) and under it (from 8 mm past that on).
    const parts = Array.from({ length: 14 }, () => ({ band: [] as number[], under: [] as number[] }));
    for (let v = 0; v < top.body.n; v++) {
      const x = top.pos[v * 3], y = top.pos[v * 3 + 1], z = top.pos[v * 3 + 2], below = top.band[v * 2 + 1];
      const within = below > 0.030 && below < TOP.fold - 0.008, under = below > TOP.fold + 0.008 && below < TOP.fold + 0.027;
      if (!within && !under) continue;
      const part = Math.abs(x) > 0.185 ? (x > 0 ? 12 : 13) : Math.min(11, Math.floor(((Math.atan2(x, z + 0.02) + Math.PI) / (2 * Math.PI)) * 12));
      (within ? parts[part].band : parts[part].under).push(sdfUpper(Math.abs(x), y, z, TOP.bridge));
    }
    const mean = (a: number[]) => a.reduce((t, c) => t + c, 0) / a.length;
    parts.forEach(({ band, under }, i) => {
      const where = i < 12 ? `${i * 30 - 180} degrees round from the middle of the back` : `on arm ${i - 12}`;
      expect(band.length, where).toBeGreaterThan(40); expect(under.length, where).toBeGreaterThan(10);
      // (double it is 5.4 mm off the skin, and its folds take a millimetre of that or add one; single 2.4, and a millimetre more on a sleeve)
      expect(Math.min(...band), where).toBeGreaterThan(0.0040);
      expect(Math.max(...band), where).toBeLessThan(0.0078);
      expect(Math.max(...under), where).toBeLessThan(0.0040);
      expect(mean(band) - mean(under), where).toBeGreaterThan(0.0020); expect(mean(band) - mean(under), where).toBeLessThan(0.0038);
    });
    expect(TOP.fold).toBeCloseTo(0.078, 6);
    // (it ends above the fullest of the bust, and well above the elbows)
    expect(TOP.edge - TOP.fold).toBeGreaterThan(UP.bust);
    expect(TOP.arm + TOP.fold).toBeLessThan(0.5 * UPPER_ARM);
  });
  it('the sleeves lie pushed up toward the wrists: four or five small folds go round each forearm, and on the upper arm under the band the cloth is all but smooth', () => {
    // Along the arm at twenty-one places round it, 36 mm from its axis: how often the cloth rises by 0.3 mm and more over the hollow before, and how far it goes up and down in all.
    const s = JOINT.shoulder, at = (side: number, t: number, a: number) => topLoose(side * (s[0] + ARM_A[0] * t + ARM_P[0] * 0.036 * Math.cos(a)), s[1] + ARM_A[1] * t + ARM_P[1] * 0.036 * Math.cos(a), s[2] + 0.036 * Math.sin(a));
    const folds = (side: number, a: number, from: number, to: number) => {
      let n = 0, low = 1, high = -1, rising = false, last = at(side, from, a);
      for (let t = from; t < to; t += 0.001) {
        const v = at(side, t, a);
        low = Math.min(low, v); high = Math.max(high, v);
        if (rising ? v < last - 0.0003 : v > last + 0.0003) { rising = !rising; if (rising) n++; last = v; } else if (rising ? v > last : v < last) last = v;
      }
      return { n, relief: high - low };
    };
    const fore: ReturnType<typeof folds>[] = [], upper: ReturnType<typeof folds>[] = [];
    for (const side of [1, -1]) for (let a = 0; a < 6.28; a += 0.3) {
      // from a little below the elbow, where they are full, to where the sleeve is sewn to its close end; and from under the band to a hand's breadth over the elbow, where they begin
      fore.push(folds(side, a, UPPER_ARM + 0.035, UPPER_ARM + FORE - TOP.cuffBand - 0.018));
      upper.push(folds(side, a, TOP.arm + TOP.fold + 0.010, UPPER_ARM - 0.080));
    }
    const each = (l: { n: number }[]) => l.reduce((t, f) => t + f.n, 0) / l.length;
    // (they lie 27 mm apart, and wander: on a line down the arm two of them may run into one)
    expect(each(fore)).toBeGreaterThan(3.8); expect(each(fore)).toBeLessThan(6);
    for (const f of fore) { expect(f.n).toBeGreaterThanOrEqual(2); expect(f.relief).toBeGreaterThan(0.0012); expect(f.relief).toBeLessThan(0.0060); }
    expect(each(upper)).toBeLessThan(0.5);
    for (const f of upper) { expect(f.n).toBeLessThanOrEqual(1); expect(f.relief).toBeLessThan(0.0010); }
  });
  it('are the same on both sides, but for the creases of the sleeves', () => {
    for (const net of [skin, top]) {
      let left = 0, right = 0, sum = 0;
      for (let v = 0; v < net.n; v++) {
        const x = net.pos[v * 3];
        if (x > 1e-6) right++; else if (x < -1e-6) left++;
        sum += x;
      }
      expect(left).toBe(right);
      // (the creases move a place of a sleeve by up to some 3 mm, most of them by nothing: in the mean by less than a tenth of one)
      expect(Math.abs(sum) / net.n).toBeLessThan(net === top ? 1e-4 : 1e-7);
    }
    // no two folds of the sleeves are alike: at the elbow and above the cuff the one arm is not the mirror image of the other
    let apart = 0;
    for (let a = 0; a < 6.3; a += 0.3) for (let t = UPPER_ARM - 0.02; t < UPPER_ARM + FORE - TOP.cuffBand - 0.01; t += 0.005) {
      const r = 0.036, s = JOINT.shoulder, q = [s[0] + ARM_A[0] * t + ARM_P[0] * r * Math.cos(a), s[1] + ARM_A[1] * t + ARM_P[1] * r * Math.cos(a), s[2] + r * Math.sin(a)];
      apart = Math.max(apart, Math.abs(topLoose(q[0], q[1], q[2]) - topLoose(-q[0], q[1], q[2])));
    }
    expect(apart).toBeGreaterThan(0.0015);
  });
  it('a fold of a sleeve goes round one side of the arm, and is lost before it has gone all the way', () => {
    // how much the cloth goes up and down along the arm at the elbow, on each side of it
    const relief = (side: number, a: number): number => {
      let lo = 1, hi = 0;
      for (let t = 0.235; t < 0.302; t += 0.002) {
        const r = 0.036, s = JOINT.shoulder, v = topLoose(side * (s[0] + ARM_A[0] * t + ARM_P[0] * r * Math.cos(a)), s[1] + ARM_A[1] * t + ARM_P[1] * r * Math.cos(a), s[2] + r * Math.sin(a));
        lo = Math.min(lo, v); hi = Math.max(hi, v);
      }
      return hi - lo;
    };
    for (const side of [1, -1]) {
      const all = Array.from({ length: 21 }, (_, i) => relief(side, i * 0.3));
      expect(Math.max(...all)).toBeGreaterThan(0.0018);
      expect(Math.min(...all)).toBeLessThan(0.5 * Math.max(...all));
    }
  });
  it('the skin goes on under the ends of the sleeves, and the dress stops where it should', () => {
    // every vertex of the dress is the dress's to cover (give or take the margin it is cut with)
    let out = 0;
    for (let v = 0; v < top.n; v++) {
      const x = top.pos[v * 3], y = top.pos[v * 3 + 1], z = top.pos[v * 3 + 2];
      if (!topCovers(x, Math.min(y, TOP.neckTop - 1e-6), z, -0.015) || y > TOP.neckTop + 0.005) out++;
    }
    expect(out).toBe(0);
    // skin is there at the end of a sleeve (at the upper edge: see above)
    const near = (x: number, y: number, z: number) => {
      let best = 1;
      for (let v = 0; v < skin.n; v++) best = Math.min(best, Math.hypot(skin.pos[v * 3] - x, skin.pos[v * 3 + 1] - y, skin.pos[v * 3 + 2] - z));
      return best;
    };
    const w = JOINT.wrist;
    expect(near(w[0] - ARM_A[0] * 0.02, w[1] - ARM_A[1] * 0.02, w[2])).toBeLessThan(0.04);
  });
  it('the skin under the dress: whole, on the surface, and with the skin that shows it leaves nothing bare', () => {
    const under = underNet();
    expect(sound(under)).toBe(true);
    const e = edges(under);
    expect(e.many).toBe(0);
    expect(e.open / e.all).toBeLessThan(0.02);
    let worst = 0, low = 9, high = 0;
    for (let v = 0; v < under.n; v++) {
      const x = under.pos[v * 3], y = under.pos[v * 3 + 1], z = under.pos[v * 3 + 2];
      worst = Math.max(worst, Math.abs(sdfUpper(Math.abs(x), y, z)));
      if (Math.abs(x) < 0.2) { low = Math.min(low, y); high = Math.max(high, y); }
    }
    expect(worst).toBeLessThan(0.0004);
    // it reaches down past the seam above the waist, and up to the skin that shows, which goes on under the cloth for 30 mm from the upper edge
    expect(low).toBeLessThan(WAIST_SEAM - 0.002);
    expect(high).toBeGreaterThan(TOP.edge - 0.028);
    // (above the edge there is none of it: the shoulders are the other mesh's)
    expect(high).toBeLessThan(TOP.edge + 0.005);
    // any point of the trunk and the arms above the seam is near a vertex of one mesh or the other
    const all = [under, skin];
    const near = (x: number, y: number, z: number) => {
      let best = 1;
      for (const m of all) for (let v = 0; v < m.n; v++) best = Math.min(best, Math.hypot(m.pos[v * 3] - x, m.pos[v * 3 + 1] - y, m.pos[v * 3 + 2] - z));
      return best;
    };
    const front = (x: number, y: number) => { let a = 0.25, b = -0.05; for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if (sdfUpper(x, y, m) > 0) a = m; else b = m; } return a; };
    // (the last three where the one mesh goes over into the other, 28 mm under the edge)
    const lap = (x: number) => TOP.edge - TOP.dip * Math.exp(-((x / TOP.dipHalf) ** 2)) - 0.028;
    for (const [x, y] of [[0, WAIST_SEAM + 0.004], [0.05, UP.underbust], [0.08, UP.bust], [0, UP.axilla], [0.06, UP.suprasternale - 0.04], [0.1, UP.suprasternale - 0.02], [0, lap(0)], [0.06, lap(0.06)], [0.11, lap(0.11)]]) {
      expect(near(x, y, front(x, y)), `(${x}, ${y.toFixed(3)})`).toBeLessThan(0.004);
    }
    const s = JOINT.shoulder;
    for (const t of [0.1, UPPER_ARM, UPPER_ARM + FORE - 0.01]) {
      const p = [s[0] + ARM_A[0] * t + ARM_F[0] * 0.03, s[1] + ARM_A[1] * t + ARM_F[1] * 0.03, s[2] + ARM_A[2] * t + ARM_F[2] * 0.03];
      expect(near(p[0], p[1], p[2]), `arm ${t.toFixed(2)}`).toBeLessThan(0.03);
    }
  });
  it('at the seam above the waist the skin of the legs and that of the trunk are one surface', () => {
    const body = new BodyMesh();
    let n = 0, off = 0, turn = 0;
    for (let v = 0; v < body.n; v++) {
      const x = body.rest[v * 3], y = body.rest[v * 3 + 1], z = body.rest[v * 3 + 2];
      if (Math.abs(y - WAIST_SEAM) > 0.003) continue;
      const f = (a: number, b: number, c: number) => sdfUpper(Math.abs(a), b, c);
      const e = 1e-4, g = [f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)], l = Math.hypot(g[0], g[1], g[2]);
      off = Math.max(off, Math.abs(f(x, y, z)));
      turn = Math.max(turn, Math.acos(Math.min(1, (g[0] * body.restN[v * 3] + g[1] * body.restN[v * 3 + 1] + g[2] * body.restN[v * 3 + 2]) / l)));
      n++;
    }
    expect(n).toBeGreaterThan(50);
    expect(off).toBeLessThan(0.0002);
    expect((turn * 180) / Math.PI).toBeLessThan(1);
    // and the mesh of the legs goes on above it, so that there is something to cut
    let top = 0;
    for (let v = 0; v < body.n; v++) top = Math.max(top, body.rest[v * 3 + 1]);
    expect(top).toBeGreaterThan(WAIST_SEAM + 0.02);
  });
  it('the upper half ends inside the band the skirt is sewn to, and its upper edge lies below the shoulders and above the armpits', () => {
    expect(TOP.hem).toBeGreaterThan(Y_WAIST - 0.004);
    expect(TOP.hem).toBeLessThan(Y_WAIST + 0.032);
    expect(TOP.hem).toBeLessThan(H.top);
    expect(TOP.neckTop).toBeLessThan(UP.chin);
    // (68 mm under the points of the shoulders, 43 mm over the pits of the arms: so it holds on the upper arms)
    expect(TOP.edge).toBeLessThan(UP.acromion - 0.05);
    expect(TOP.edge).toBeGreaterThan(UP.axilla + 0.03);
  });
});

const ZERO: ArmPose = { down: 0, fwd: 0, twist: 0, elbow: 0, turn: 0, wrist: 0, drop: 0, curl: [0, 0, 0, 0, 0] };

describe('upper body: bones', () => {
  const skel = new Skeleton();
  const rig = new UpperRig(skel);
  const sk = new Skinned(skinNet());
  const boneLengths = () => {
    const out: number[] = [];
    for (let s = 0; s < 2; s++) {
      const a = s * ARM_BONES;
      const pairs = [[UB.UPPER + a, UB.FORE + a], [UB.FORE + a, UB.HAND + a]];
      for (let f = 0; f < 5; f++) {
        const b = UB.FINGER + a + f * 3;
        pairs.push([UB.HAND + a, b], [b, b + 1], [b + 1, b + 2]);
      }
      for (const [i, j] of pairs) {
        const p = i * 3, q = j * 3;
        out.push(Math.hypot(rig.o[p] - rig.o[q], rig.o[p + 1] - rig.o[q + 1], rig.o[p + 2] - rig.o[q + 2]));
      }
    }
    return out;
  };

  it('every vertex has weights that add up to one', () => {
    for (let v = 0; v < sk.n; v++) {
      const s = sk.wVal[v * 4] + sk.wVal[v * 4 + 1] + sk.wVal[v * 4 + 2] + sk.wVal[v * 4 + 3];
      expect(Math.abs(s - 1)).toBeLessThan(1e-5);
      for (let k = 0; k < 4; k++) expect(sk.wIdx[v * 4 + k]).toBeLessThan(NUB);
    }
  });
  it('nothing moves with the arms as they were made and the pelvis at rest', () => {
    rig.arm = [{ ...ZERO }, { ...ZERO }];
    rig.update(skel);
    sk.skin(rig, true);
    let worst = 0;
    for (let i = 0; i < sk.n * 3; i++) worst = Math.max(worst, Math.abs(sk.pos[i] - sk.rest[i]));
    expect(worst).toBeLessThan(2e-5);
  });
  it('the arms hang lower and keep their lengths; the two sides mirror each other', () => {
    rig.arm = [{ ...ZERO }, { ...ZERO }];
    rig.update(skel);
    const was = boneLengths();
    const tipWas = rig.o[UB.HAND * 3];
    rig.arm = [easyArm(), easyArm()];
    rig.update(skel);
    const now = boneLengths();
    for (let i = 0; i < was.length; i++) expect(Math.abs(now[i] - was[i])).toBeLessThan(1e-9);
    expect(rig.o[UB.HAND * 3]).toBeLessThan(tipWas - 0.05);
    for (let b = UB.CLAV; b < UB.CLAV + ARM_BONES; b++) {
      const m = b + ARM_BONES;
      expect(rig.o[m * 3]).toBeCloseTo(-rig.o[b * 3], 9);
      expect(rig.o[m * 3 + 1]).toBeCloseTo(rig.o[b * 3 + 1], 9);
      expect(rig.o[m * 3 + 2]).toBeCloseTo(rig.o[b * 3 + 2], 9);
    }
    // and the hands hang clear of the hips, which reach 166 mm to either side on the figure the tables are drawn on
    // (and of the skirt: hand.test.ts)
    expect(rig.o[UB.HAND * 3]).toBeGreaterThan(0.166 * KNOBS.hips + 0.025);
  });
  it('the skin stays whole where the arms bend: no edge stretches to twice its length', () => {
    rig.arm = [easyArm(), easyArm()];
    rig.update(skel);
    sk.skin(rig, true);
    let most = 0, least = 9;
    for (let t = 0; t < sk.indices.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = sk.indices[t + k] * 3, b = sk.indices[t + (k + 1) % 3] * 3;
      const r = Math.hypot(sk.rest[a] - sk.rest[b], sk.rest[a + 1] - sk.rest[b + 1], sk.rest[a + 2] - sk.rest[b + 2]);
      if (r < 0.0008) continue;
      const p = Math.hypot(sk.pos[a] - sk.pos[b], sk.pos[a + 1] - sk.pos[b + 1], sk.pos[a + 2] - sk.pos[b + 2]);
      most = Math.max(most, p / r); least = Math.min(least, p / r);
    }
    expect(most).toBeLessThan(2);
    expect(least).toBeGreaterThan(0.4);
  });
  it('between two steps, what goes with the head alone is where the skin of the head is shown', () => {
    // (a display of more than sixty pictures a second shows the skin between two steps: the eyes, the lashes and the hair go by `between`)
    const lean = [0.02, 0.05];
    for (const a of lean) {
      skel.pelvis.roll = a; rig.look = [4 * a, a, -a];
      skel.update();
      rig.update(skel);
      sk.skin(rig);
    }
    let went = 0;
    for (const at of [0, 0.25, 0.6, 1]) {
      const { R, T } = rig.between(at), a = UB.HEAD * 9, t = UB.HEAD * 3;
      let worst = 0, n = 0;
      for (let v = 0; v < sk.n; v++) {
        if (sk.wIdx[v * 4] !== UB.HEAD || sk.wVal[v * 4] < 1) continue;
        const o = v * 3, [x, y, z] = [sk.rest[o], sk.rest[o + 1], sk.rest[o + 2]];
        for (let k = 0; k < 3; k++) {
          const seen = sk.prevPos[o + k] + (sk.pos[o + k] - sk.prevPos[o + k]) * at;
          worst = Math.max(worst, Math.abs(R[a + k * 3] * x + R[a + k * 3 + 1] * y + R[a + k * 3 + 2] * z + T[t + k] - seen));
          went = Math.max(went, Math.abs(sk.pos[o + k] - sk.prevPos[o + k]));
        }
        n++;
      }
      expect(n).toBeGreaterThan(10_000);
      expect(worst, `${at}`).toBeLessThan(1e-6);
    }
    expect(went).toBeGreaterThan(0.005);
    skel.pelvis.roll = 0; rig.look = [0, 0, 0];
    skel.update();
  });
  it('the head stays up over a pelvis that tips', () => {
    skel.pelvis.roll = 0.12;
    skel.update();
    rig.update(skel);
    const h = UB.HEAD * 4;
    const lean = 2 * Math.acos(Math.min(1, Math.abs(rig.q[h + 3])));
    expect(lean).toBeLessThan(0.12 * 0.25);
    // while the top of the hips goes with the pelvis
    expect(2 * Math.acos(Math.min(1, Math.abs(rig.q[3])))).toBeCloseTo(0.12, 6);
    skel.pelvis.roll = 0;
    skel.update();
  });
});

describe('upper body: the shoulders with the arms hanging', () => {
  const skel = new Skeleton(), rig = new UpperRig(skel);
  // (the dress leaves the shoulders bare: what one sees of them with it on is the skin that always shows, and the dress from its upper edge down)
  const under = new Skinned(underNet()), top = new Skinned(topNet()), skin = new Skinned(skinNet()), bare = [skin, under], worn = [skin, top];
  const pose = (p: Partial<ArmPose>) => {
    rig.arm = [{ ...easyArm(), ...p }, { ...easyArm(), ...p }];
    rig.update(skel);
    for (const m of [...bare, ...worn]) m.skin(rig, true);
  };
  /** the outline from the front, below the chin: how high the figure is at a breadth x (across: 0), or how far out at a height y (1) */
  const outline = (ms: Skinned[], across: 0 | 1, at: number) => {
    let most = -1;
    for (const m of ms) for (let t = 0; t < m.indices.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = m.indices[t + k] * 3, b = m.indices[t + (k + 1) % 3] * 3, p = m.pos[a + across] - at, q = m.pos[b + across] - at, o = 1 - across;
      if ((p < 0) === (q < 0) || m.pos[a + 1] > UP.chin - 0.02) continue;
      most = Math.max(most, m.pos[a + o] + ((m.pos[b + o] - m.pos[a + o]) * p) / (p - q));
    }
    return most;
  };
  const slope = (ms: Skinned[], x0: number, x1: number) => (Math.atan2(outline(ms, 0, x0) - outline(ms, 0, x1), x1 - x0) * 180) / Math.PI;

  it('they slope as the shoulders of young women do, evenly from the neck to the tip', () => {
    // The survey has 27.7 and 27.4 degrees (right, left; SD 6 to 8) between the root of the neck and the
    // tip of the shoulder, or 24.5 from the length and the drop of that line; scans of 63 students of 18 to
    // 22 have 22.5 and 23.3 (SD 4). Taken here between 75 and 150 mm from the middle, on shoulders as broad as the
    // database's (on broader ones, as much further out). A figure whose shoulders are squarer than those has their
    // tips higher by the knob `square`, and seven tenths of that are within this stretch: so much flatter it is.
    pose({});
    const S = KNOBS.shoulders, lift = (0.7 * KNOBS.square) / (0.075 * S), flatter = (deg: number) => (Math.atan(Math.tan((deg * Math.PI) / 180) - lift) * 180) / Math.PI;
    for (const [what, ms, from] of [['bare', bare, 0.075 * S], ['with the dress on', worn, 0.075 * S]] as const) {
      const all = slope(ms, from, 0.150 * S);
      expect(all, what).toBeGreaterThan(flatter(21));
      expect(all, what).toBeLessThan(flatter(27));
      // no dip and no ball: every stretch of 15 mm of it slopes as the whole does, or nearly
      for (let x = from; x < 0.149 * S; x += 0.015 * S) expect(Math.abs(slope(ms, x, x + 0.015 * S) - all), `${what}, ${(x * 1000).toFixed(0)} mm out`).toBeLessThan(4.5);
      // and from there it turns down over the shoulder, never up
      let was = 0;
      for (let x = 0.150 * S; x < 0.185 * S; x += 0.007) { const now = slope(ms, x, x + 0.007); expect(now).toBeGreaterThan(was); was = now; }
    }
  });
  it('they are as broad as on a slim woman of this stature; the dress adds nothing to them, and below them what its band is thick', () => {
    pose({});
    // across the deltoids, 60 mm below the tip of the shoulder: 395 mm were meant (docs/optimization-plan.md), and
    // broader shoulders have their joints further apart by as much as they are broader: 300 mm lie between those
    const at = (ms: Skinned[], below: number) => 2 * outline(ms, 1, UP.acromion - below), more = 0.300 * (KNOBS.shoulders - 1);
    within(at(bare, 0.060), 0.395 + more, 0.025, 'breadth across the deltoids');
    // further down the arms go on, a little outward: nowhere over the length of the deltoid is it broader than 405
    let band = 0;
    for (let d = 0; d <= 0.13; d += 0.01) {
      expect(at(bare, d)).toBeLessThan(0.405 + more);
      const adds = at(worn, d) - at(bare, d);
      // down to its upper edge, 68 mm below the tips, the shoulders are bare; from there the cloth lies on the arms turned over double,
      // 5.4 mm and a millimetre of folds on either side (the knitted top added 8.5 mm in all, and that over the shoulders too)
      if (d < 0.065) expect(adds, `${(d * 1000).toFixed(0)} mm below the acromion`).toBe(0);
      else { expect(adds, `${(d * 1000).toFixed(0)} mm below the acromion`).toBeLessThan(0.013); band = Math.max(band, adds); }
    }
    expect(band).toBeGreaterThan(0.009);
    // and on the tops of the shoulders there is nothing of it
    for (let x = 0.105; x < 0.17; x += 0.01) expect(outline(worn, 0, x) - outline(bare, 0, x)).toBe(0);
  });
  it('they keep their form with the arms swung to and fro and raised to the side', () => {
    const d = Math.PI / 180, s = JOINT.shoulder;
    const cross = (m: Skinned, p: Float32Array, t: number) => {
      const [a, b, c] = [0, 1, 2].map((k) => m.indices[t + k] * 3), u = [0, 1, 2].map((k) => p[b + k] - p[a + k]), v = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
      return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    };
    for (const p of [{}, { fwd: 25 * d }, { fwd: -25 * d }, { down: -20 * d, fwd: 0 }]) {
      pose(p);
      // (the skin that shows, which the shoulders are of; the skin under the dress, which begins a finger's breadth under its edge; and the dress)
      for (const [m, enough] of [[skin, 30000], [under, 700], [top, 5000]] as const) {
        let turned = 0;
        const size: number[] = [];
        for (let t = 0; t < m.indices.length; t += 3) {
          const v = m.indices[t] * 3;
          if (Math.hypot(Math.abs(m.rest[v]) - s[0], m.rest[v + 1] - s[1], m.rest[v + 2] - s[2]) > 0.16) continue;
          const now = cross(m, m.pos, t);
          let out = 0;
          for (let k = 0; k < 9; k++) out += now[k % 3] * m.nrm[m.indices[t + Math.floor(k / 3)] * 3 + (k % 3)];
          if (out < 0) turned++;
          // (over the shoulder, down to where the fold of the armpit begins before it and behind it)
          const was = m.rest[v + 1] < UP.axilla + 0.035 ? 0 : Math.hypot(...cross(m, m.rest, t));
          if (was > 2e-6) size.push(Math.hypot(...now) / was);
        }
        size.sort((a, b) => a - b);
        expect(size.length).toBeGreaterThan(enough);
        // no face turns over, in the fold of the armpit either (with the arm forward one or two of the dress's stand upright there)
        expect(turned, `${m === skin ? 'skin' : m === under ? 'skin under the dress' : 'dress'}, arms ${JSON.stringify(p)}`).toBeLessThan(5);
        // the skin is nowhere drawn together to less than half, nor out to more than twice of what it is
        expect(size[Math.floor(size.length * 0.01)]).toBeGreaterThan(0.5);
        expect(size[Math.floor(size.length * 0.99)]).toBeLessThan(1.8);
      }
    }
  });
});

describe('upper body: what stands in the way of the rays', () => {
  const skel = new Skeleton(), rig = new UpperRig(skel), skin = new Skinned(skinNet()), under = new Skinned(underNet());
  skin.skin(rig, true); under.skin(rig, true);
  // Inside the mouth, behind the line the lips meet on, the skin of each lip faces the other, a tenth of a millimetre
  // from it. No light reaches it and nobody sees it, and what leaves it starts in the other lip: it is not asked.
  // (The points of that line itself are: they are the dark between the lips.)
  const half = headHalf(), meet = new Set([...half.line.meetUp, ...half.line.meetDown]);
  const inMouth = (x: number, y: number, z: number) => {
    const p = [Math.abs(x) / HEAD.s, (y - HEAD.y0) / HEAD.s, HEAD.deep(y, z)];
    let best = Infinity, at = -1;
    for (let v = 0; v < half.n; v++) {
      const d = (half.pos[v * 3] - p[0]) ** 2 + (half.pos[v * 3 + 1] - p[1]) ** 2 + (half.pos[v * 3 + 2] - p[2]) ** 2;
      if (d < best) { best = d; at = v; }
    }
    return best < 1e-10 && half.zone[at] === ZONE.mouth && !meet.has(at);
  };
  for (const on of [true, false]) {
    const occ = new Occluder(rig, on, [skin.rest, under.rest], [0, skin.n]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(occ.sk.rest, 3));
    g.setIndex(new THREE.BufferAttribute(occ.sk.indices, 1));
    const tree = new MeshBVH(g);
    /** how many of the vertices of a mesh lie behind it, `lift` metres off the skin */
    const buried = (m: Skinned, lift: number) => {
      const o = new THREE.Vector3(), n = new THREE.Vector3(), ray = new THREE.Ray();
      let bad = 0;
      for (let v = 0; v < m.n; v += 3) {
        const x = m.rest[v * 3], y = m.rest[v * 3 + 1], z = m.rest[v * 3 + 2];
        if (on && topCovers(Math.abs(x), y, z, -0.002)) continue;
        n.set(m.restN[v * 3], m.restN[v * 3 + 1], m.restN[v * 3 + 2]);
        ray.origin.copy(o.set(x, y, z).addScaledVector(n, lift)); ray.direction.copy(n);
        const h = tree.raycastFirst(ray, THREE.DoubleSide);
        if (h && h.distance < 0.012 && h.face!.normal.dot(n) > 0 && !(m === skin && inMouth(x, y, z))) bad++;
      }
      return bad;
    };
    it(`with the top ${on ? 'on' : 'off'}: coarse, and no ray that leaves the skin starts behind it`, () => {
      expect(occ.sk.n).toBeLessThan(30000);
      expect(buried(skin, 0.002)).toBe(0);
      if (!on) expect(buried(under, 0.002)).toBe(0);
      // (and the check can tell: from well inside the skin most do)
      expect(buried(skin, -0.004)).toBeGreaterThan(skin.n / 3 / 3);
    });
    it(`with the top ${on ? 'on' : 'off'}: it knows the skin it stands for, and the cloth from it`, () => {
      const at = (i: number, k: number) => (i < skin.n ? skin.rest[i * 3 + k] : under.rest[(i - skin.n) * 3 + k]);
      let cloth = 0, far = 0;
      for (let v = 0; v < occ.sk.n; v++) {
        const i = occ.skin[v], p = [0, 1, 2].map((k) => occ.sk.rest[v * 3 + k]);
        if (i < 0) { cloth++; expect(on, `vertex ${v} at ${p}`).toBe(true); expect(topCovers(p[0], p[1], p[2]) || p[1] < TOP.hem + 0.002, `vertex ${v} at ${p}`).toBe(true); continue; }
        far = Math.max(far, Math.hypot(at(i, 0) - p[0], at(i, 1) - p[1], at(i, 2) - p[2]));
      }
      expect(far).toBeLessThan(0.008);
      if (on) expect(cloth).toBeGreaterThan(3000); else expect(cloth).toBe(0);
    });
  }
});
