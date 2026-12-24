// Holds the figure above the waist to what it is meant to be.
//
// 1. Its measures against the women of the AIST/HQL 2003 survey (see docs/optimization-plan.md),
//    lengths scaled to the stature of the figure; where the slim build of the default figure
//    departs from the survey's mean (bust, breasts, upper arm, wrist), against Size Korea's slim group.
// 2. The meshes: closed where they should be, on their surfaces, the same on both sides (but for the
//    creases of the sleeves), the collar and the cuffs lying on the skin.
// 3. The bones: nothing moves at rest, bones keep their lengths, the two sides mirror each other,
//    the head stays up over a pelvis that tips.
// 4. The shoulders with the arms hanging, as the page shows them: how they slope, how broad they
//    are, how little the top adds, and that they keep their form when the arms move.

import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { describe, expect, it, vi } from 'vitest';
import { H, UP } from '../src/body/figure';
import { Skeleton } from '../src/body/skeleton';
import { type NetMesh } from '../src/body/surfaceNets';
import { ARM_BONES, type ArmPose, NUB, Skinned, UB, UpperRig, easyArm } from '../src/body/upperBody';
import { BodyMesh } from '../src/body/bodyMesh';
import { Occluder } from '../src/body/occluder';
import { RIB, SIDE_SEAM, SLEEVE_X, TOP, WAIST_SEAM, makeTop, onSleeveSide, outsideNeck, sdfTop, topLoose, pastWrist, skinNet, topCovers, topNet, underNet } from '../src/body/upperMesh';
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
    within(girth(hull(p)), 0.791 * (UP.vertex / 1.633), 0.05, 'bust girth');
    within(extent(p, 1), 0.197 * (UP.vertex / 1.633), 0.06, 'bust depth');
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
    within(least, 0.3065 * LEN, 0.05, 'neck girth');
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
  it('head height', () => within(UP.vertex - UP.chin, 0.2235 * LEN, 0.04, 'vertex to chin'));
});

for (const preset of ['default', 'mean', 'ideal']) {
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
      for (let y = fig.H.top; y < fig.UP.vertex - 0.005; y += 0.01) expect(shape.sdfUpper(0, y, y > fig.UP.chin ? 0.01 : -0.01), `y = ${y.toFixed(3)}`).toBeLessThan(0);
      const s = shape.JOINT.shoulder;
      for (let t = 0; t < shape.UPPER_ARM + shape.FORE + 0.09 * shape.LEN; t += 0.01) {
        expect(shape.sdfUpper(s[0] + shape.ARM_A[0] * t, s[1] + shape.ARM_A[1] * t, s[2] + shape.ARM_A[2] * t), `${t.toFixed(2)} m along the arm`).toBeLessThan(0);
      }
      for (const f of shape.FINGERS) for (const j of f.joint) expect(shape.sdfUpper(j[0], j[1], j[2])).toBeLessThan(0);
    });
  });
}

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
    // (the body of the top; its collar and its cuffs are strips of their own: see below. The two sleeves have creases of their own, so the side is asked for)
    for (let v = 0; v < top.body.n; v++) {
      const x = top.pos[v * 3], y = top.pos[v * 3 + 1], z = top.pos[v * 3 + 2], off = Math.abs(sdfTop(x, y, z));
      if (Math.abs(x) < SLEEVE_X && y < UP.underbust + 0.045) loins = Math.max(loins, off); else worst = Math.max(worst, off);
      under = Math.min(under, sdfUpper(Math.abs(x), y, z));
    }
    // (a vertex is a mean over its cell, and the creases are laid on along the way it faces)
    expect(worst).toBeLessThan(0.0010);
    // (from under the breasts to the waistband the cloth goes evenly over what is short in the loins)
    expect(loins).toBeLessThan(0.0015);
    // the cloth is nowhere nearer the skin than where it comes down under the foot of a band
    expect(under).toBeGreaterThan(0.0012);
  });
  it('the collar lies on the neck and the chest all the way round', () => {
    // its edge is let into the skin by half a millimetre and follows the neck opening; from there it
    // rises to what a doubled band of ribbing is thick, and nowhere stands off
    let edge = 0, low = 1, high = 0;
    const end = top.body.n + top.collar.n;
    for (let v = top.body.n; v < end; v++) {
      const x = Math.abs(top.pos[v * 3]), y = top.pos[v * 3 + 1], z = top.pos[v * 3 + 2], off = sdfUpper(x, y, z), out = top.band[v * 2];
      if (out === 0 && off < 0) edge = Math.max(edge, Math.abs(outsideNeck(x, y, z)));
      if (out > 0.2 * TOP.band && out < 0.9 * TOP.band) low = Math.min(low, off);
      high = Math.max(high, off);
      expect(off).toBeGreaterThan(-0.0008);
    }
    expect(edge).toBeLessThan(0.0008);
    expect(low).toBeGreaterThan(0.0020);
    expect(high).toBeLessThan(0.0040);
    // and the body of the top reaches under its foot, so that there is no gap between the two
    let gap = 0;
    for (let v = top.body.n; v < end; v++) {
      if (top.band[v * 2] < TOP.band) continue;
      let near = 1;
      for (let b = 0; b < top.body.n; b++) near = Math.min(near, Math.hypot(top.pos[v * 3] - top.pos[b * 3], top.pos[v * 3 + 1] - top.pos[b * 3 + 1], top.pos[v * 3 + 2] - top.pos[b * 3 + 2]));
      gap = Math.max(gap, near);
    }
    expect(gap).toBeLessThan(0.005);
  });
  it('the cuffs close on the wrists with a round edge, and the sleeves end over their feet', () => {
    const wrist = 0.0008, loop = new Map<number, number>();
    let edge = 0, high = 0, gap = 0;
    for (let v = top.body.n + top.collar.n; v < top.n; v++) {
      const x = top.pos[v * 3], y = top.pos[v * 3 + 1], z = top.pos[v * 3 + 2], off = sdfUpper(Math.abs(x), y, z), out = top.band[v * 2], along = TOP.cuff - pastWrist(x, y, z);
      // what is let into the skin is the edge, at the line where the cuff ends: it stands off nowhere, or one would see in under it
      if (off < 0) { edge = Math.max(edge, Math.abs(along)); loop.set(Math.sign(x), (loop.get(Math.sign(x)) ?? 0) + 1); }
      expect(off).toBeGreaterThan(-wrist);
      // (over what is hollow beside the tendons of the wrist the ribbing goes straight)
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
    // The ribs run along the arm and are stiff that way, and the ribbing is drawn together most at the wrist. (The edge lies
    // on the knob of the ulna, over which the forearm is thinner again: a cuff that follows the skin there stands out like a bell, by 2.3 mm.)
    const N = 72, base = top.body.n + top.collar.n, rows = (top.n - base) / 2 / N, s = JOINT.shoulder;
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
  it('the top hangs loose where it is loose, and lies on the skin at its edges', () => {
    let most = 0;
    for (let v = 0; v < top.n; v++) {
      const d = topLoose(top.pos[v * 3], top.pos[v * 3 + 1], top.pos[v * 3 + 2]);
      expect(d).toBeGreaterThanOrEqual(-0.0005);
      most = Math.max(most, d);
    }
    expect(most).toBeGreaterThan(0.004);
    expect(most).toBeLessThan(0.014);
    // (it goes into the waistband, and closes about the wrist)
    for (let a = 0; a < 6.3; a += 0.2) {
      expect(topLoose(0.13 * Math.sin(a), TOP.hem + 0.02, 0.09 * Math.cos(a))).toBeLessThan(0.0005);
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
  it('the ribs of the knit lie 4 to 6.4 mm apart on the trunk, round the side of the breasts and in the flank too', () => {
    // A rib of the knit is 4.2 mm wide as it is cut, and cloth of this kind gives by two fifths or so where it is
    // stretched most, at the side of the breasts: no rib there is a board twice as wide as those of the sleeve beside it.
    // How far apart they are is one over how fast their count goes up along the cloth, as it lies with the arms hanging.
    const sk = new Skinned(top), { rest, pos } = sk, I = top.indices, ROWS = 7, ROUND = 12, y0 = TOP.hem + 0.005, y1 = UP.axilla - 0.015;
    sk.skin(new UpperRig(new Skeleton()), true);
    const apart = Array.from({ length: ROWS * ROUND }, () => [] as number[]);
    for (let t = 0; t < top.body.count; t += 3) {
      const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3], mid = [0, 1, 2].map((k) => (rest[a + k] + rest[b + k] + rest[c + k]) / 3), z = mid[2] - SIDE_SEAM;
      // (the seam in the flank is left out: there the count of the front ends and that of the back begins)
      if (mid[0] < 0 || mid[0] > 0.145 || mid[1] < y0 || mid[1] >= y1 || Math.abs(z) < 0.004) continue;
      const e = [0, 1, 2].map((k) => pos[b + k] - pos[a + k]), g = [0, 1, 2].map((k) => pos[c + k] - pos[a + k]);
      const count = (v: number) => top.hang[(v / 3) * 4 + (z > 0 ? 0 : 3)], de = count(b) - count(a), dg = count(c) - count(a), ee = dot(e, e), gg = dot(g, g), eg = dot(e, g), area = ee * gg - eg * eg;
      if (area < 1e-16) continue;
      const fast = Math.sqrt((gg * de * de - 2 * eg * de * dg + ee * dg * dg) / area);
      apart[Math.floor(((mid[1] - y0) / (y1 - y0)) * ROWS) * ROUND + Math.min(ROUND - 1, Math.floor((Math.atan2(mid[0], z) / Math.PI) * ROUND))].push(1 / fast);
    }
    apart.forEach((v, i) => {
      const where = `${Math.round(((i % ROUND) + 0.5) * (180 / ROUND))} degrees round from the front, ${(y0 + (Math.floor(i / ROUND) + 0.5) * ((y1 - y0) / ROWS)).toFixed(2)} m up`;
      expect(v.length, where).toBeGreaterThan(20);
      const middle = v.sort((p, q) => p - q)[v.length >> 1];
      expect(middle, where).toBeGreaterThan(0.004); expect(middle, where).toBeLessThan(0.0064);
    });
    // And it is one piece of cloth that is stretched, not a pattern laid over a form: from the hem to under the breasts there
    // are as many ribs from the middle to the seam in the flank at every height, to two more or less, so they run up and do not lean.
    const ribs: number[][] = [[], []];
    for (let v = 0; v < top.body.n; v++) {
      if (rest[v * 3] < 0 || rest[v * 3] > 0.2 || Math.abs(rest[v * 3 + 2] - SIDE_SEAM) > 0.003 || rest[v * 3 + 1] < y0 + 0.01 || rest[v * 3 + 1] > UP.underbust) continue;
      ribs[0].push(top.hang[v * 4]); ribs[1].push(top.hang[v * 4 + 3]);
    }
    for (const n of ribs) { expect(n.length).toBeGreaterThan(40); expect(Math.max(...n) - Math.min(...n)).toBeLessThan(4); }
  });
  it('and they go on into the pit of the arm one by one: nowhere between the hem and the shoulder does their count jump', () => {
    // (Behind and before the armpit the cloth turns back before it comes to the seam of the sleeve. Counted by the way round the
    // figure, two places of one direction and a finger's breadth from each other took turns there, and five ribs lay in the room
    // of one: a knot.) From one corner of a triangle to the next there are no more ribs than have room there.
    const rest = top.pos, I = top.indices, tight: number[] = [], level: number[] = [];
    let looked = 0;
    for (let t = 0; t < top.body.count; t += 3) {
      const v = [I[t], I[t + 1], I[t + 2]], mid = [0, 1, 2].map((k) => v.reduce((s, q) => s + rest[q * 3 + k], 0) / 3);
      if (mid[0] < 0.02 || mid[1] < TOP.hem || mid[1] > 1.34 || onSleeveSide(mid[0], mid[1], mid[2]) > 0) continue;
      const end = mid[2] < SIDE_SEAM ? 3 : 0;
      looked++;
      tight.push(Math.max(...v.map((p, e) => { const q = v[(e + 1) % 3]; return (Math.abs(top.hang[p * 4 + end] - top.hang[q * 4 + end]) * RIB) / Math.max(1e-5, Math.hypot(...[0, 1, 2].map((k) => rest[p * 3 + k] - rest[q * 3 + k]))); })));
      // how fast the count changes with the height, in ribs to the breadth of one
      if (mid[1] < UP.axilla - 0.055 || Math.abs(mid[2] - SIDE_SEAM) > 0.025) continue;
      const [e, g] = [1, 2].map((q) => [0, 1, 2].map((k) => rest[v[q] * 3 + k] - rest[v[0] * 3 + k])), [de, dg] = [1, 2].map((q) => top.hang[v[q] * 4 + end] - top.hang[v[0] * 4 + end]);
      const ee = dot(e, e), gg = dot(g, g), eg = dot(e, g), area = ee * gg - eg * eg;
      level.push((Math.abs((de * gg - dg * eg) * e[1] + (dg * ee - de * eg) * g[1]) / area) * RIB);
    }
    expect(looked).toBeGreaterThan(5000);
    expect(tight.filter((n) => n > 1.25).length).toBeLessThan(12);
    expect(Math.max(...tight)).toBeLessThan(2);
    // And in the top of the armpit, where one height still comes round to the seam in the flank and the next does not, they
    // go on up. (Taken half from the one and half from the other they ran level there, some of them black and as if torn.)
    expect(level.length).toBeGreaterThan(200);
    expect(Math.max(...level)).toBeLessThan(0.9);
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
  it('the skin goes on under the edges of the top, and the top stops where it should', () => {
    // every vertex of the top is the top's to cover (give or take the margin it is cut with)
    let out = 0;
    for (let v = 0; v < top.n; v++) {
      const x = top.pos[v * 3], y = top.pos[v * 3 + 1], z = top.pos[v * 3 + 2];
      if (!topCovers(x, Math.min(y, TOP.neckTop - 1e-6), z, -0.015) || y > TOP.neckTop + 0.005) out++;
    }
    expect(out).toBe(0);
    // skin is there at the edges: just inside the neckline at the front, and at the cuff
    const near = (x: number, y: number, z: number) => {
      let best = 1;
      for (let v = 0; v < skin.n; v++) best = Math.min(best, Math.hypot(skin.pos[v * 3] - x, skin.pos[v * 3 + 1] - y, skin.pos[v * 3 + 2] - z));
      return best;
    };
    const w = JOINT.wrist;
    expect(near(w[0] - ARM_A[0] * 0.02, w[1] - ARM_A[1] * 0.02, w[2])).toBeLessThan(0.04);
    expect(near(0, UP.suprasternale - 0.03, 0.08)).toBeLessThan(0.05);
  });
  it('the skin under the top: whole, on the surface, and with the skin that shows it leaves nothing bare', () => {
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
    // it reaches down past the seam above the waist, and up to the skin inside the neckline
    expect(low).toBeLessThan(WAIST_SEAM - 0.002);
    expect(high).toBeGreaterThan(UP.suprasternale);
    // any point of the trunk and the arms above the seam is near a vertex of one mesh or the other
    const all = [under, skin];
    const near = (x: number, y: number, z: number) => {
      let best = 1;
      for (const m of all) for (let v = 0; v < m.n; v++) best = Math.min(best, Math.hypot(m.pos[v * 3] - x, m.pos[v * 3 + 1] - y, m.pos[v * 3 + 2] - z));
      return best;
    };
    const front = (x: number, y: number) => { let a = 0.25, b = -0.05; for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if (sdfUpper(x, y, m) > 0) a = m; else b = m; } return a; };
    for (const [x, y] of [[0, WAIST_SEAM + 0.004], [0.05, UP.underbust], [0.08, UP.bust], [0, UP.axilla], [0.06, UP.suprasternale - 0.04], [0.1, UP.suprasternale - 0.02]]) {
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
  it('the hem is inside the waistband of the skirt, the neckline below the chin', () => {
    expect(TOP.hem).toBeGreaterThan(Y_WAIST - 0.004);
    expect(TOP.hem).toBeLessThan(Y_WAIST + 0.032);
    expect(TOP.hem).toBeLessThan(H.top);
    expect(TOP.neckTop).toBeLessThan(UP.chin);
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
    // and the hands hang clear of the hips, which reach 166 mm to either side (and of the skirt: hand.test.ts)
    expect(rig.o[UB.HAND * 3]).toBeGreaterThan(0.166 + 0.025);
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
  const under = new Skinned(underNet()), top = new Skinned(topNet()), bare = [new Skinned(skinNet()), under], worn = [top];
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
    // 22 have 22.5 and 23.3 (SD 4). Taken here between 75 and 150 mm from the middle
    pose({});
    for (const [what, ms, from] of [['bare', bare, 0.075], ['with the top on', worn, 0.090]] as const) {
      const all = slope(ms, from, 0.150);
      expect(all, what).toBeGreaterThan(21);
      expect(all, what).toBeLessThan(27);
      // no dip and no ball: every stretch of 15 mm of it slopes as the whole does, or nearly
      for (let x = from; x < 0.149; x += 0.015) expect(Math.abs(slope(ms, x, x + 0.015) - all), `${what}, ${(x * 1000).toFixed(0)} mm out`).toBeLessThan(4.5);
      // and from there it turns down over the shoulder, never up
      let was = 0;
      for (let x = 0.150; x < 0.185; x += 0.007) { const now = slope(ms, x, x + 0.007); expect(now).toBeGreaterThan(was); was = now; }
    }
  });
  it('they are as broad as on a slim woman of this stature, and the top adds a few millimetres', () => {
    pose({});
    // across the deltoids, 60 mm below the tip of the shoulder: 395 mm were meant (docs/optimization-plan.md)
    const at = (ms: Skinned[], below: number) => 2 * outline(ms, 1, UP.acromion - below);
    within(at(bare, 0.060), 0.395, 0.025, 'breadth across the deltoids');
    // further down the arms go on, a little outward: nowhere over the length of the deltoid is it broader than 405
    for (let d = 0; d <= 0.13; d += 0.01) {
      expect(at(bare, d)).toBeLessThan(0.405);
      expect(at(worn, d) - at(bare, d), `${(d * 1000).toFixed(0)} mm below the acromion`).toBeLessThan(0.0085);
    }
    for (let x = 0.105; x < 0.17; x += 0.01) expect(outline(worn, 0, x) - outline(bare, 0, x)).toBeLessThan(0.0045);
  });
  it('they keep their form with the arms swung to and fro and raised to the side', () => {
    const d = Math.PI / 180, s = JOINT.shoulder;
    const cross = (m: Skinned, p: Float32Array, t: number) => {
      const [a, b, c] = [0, 1, 2].map((k) => m.indices[t + k] * 3), u = [0, 1, 2].map((k) => p[b + k] - p[a + k]), v = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
      return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    };
    for (const p of [{}, { fwd: 25 * d }, { fwd: -25 * d }, { down: -20 * d, fwd: 0 }]) {
      pose(p);
      for (const m of [under, top]) {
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
        expect(size.length).toBeGreaterThan(5000);
        // no face turns over, in the fold of the armpit either (with the arm forward one or two of the top's stand upright there)
        expect(turned).toBeLessThan(5);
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
        if (h && h.distance < 0.012 && h.face!.normal.dot(n) > 0) bad++;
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
