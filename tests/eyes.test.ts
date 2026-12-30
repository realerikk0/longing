// Holds the eyes to what they are meant to be: lids that open as wide as eyes do, shut all the way
// and never come through to the ball, and shade it without a break; lashes that stand on the edge of
// the lid, short inward and long outward, no two groups of them alike, and go down with it; brows of
// fine hairs where they are meant to be; and two eyes that look at the same place without squinting.
// Who looks down at her sees the lid with its lashes before the eye, and not the skin under a lowered
// brow. The hairs stay few enough to be drawn.

import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { faceFront, headHalf, headMesh } from '../src/body/headModel';
import { BROW_ENDS, FACE, HEAD, LASH_UNDER, browAt, lidEdges, lidRims, lowerLashRoot } from '../src/body/headShape';
import { Skeleton } from '../src/body/skeleton';
import { UB, UpperRig } from '../src/body/upperBody';
import { Eyes, eyeFront, lidAt, turnTo } from '../src/render/eyes';
import { LASH_ABOVE, browHairs, hairGeometry, lashHairs } from '../src/render/faceHair';
import { BROW_LIFT, browLift, edgeOn, fromAbove, isAbove, lidAxis, lidTurn, paintFace } from '../src/render/facePaint';
import { flatSkinDetail, flatSkinPigment } from '../src/render/skinDetail';
import { makeSkinMaterial } from '../src/render/skinMaterial';

const S = HEAD.s, [cx, cy, cz] = FACE.eye;
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

describe('lids', () => {
  const l = lidEdges(), xs: number[] = [];
  for (let x = l.from; x <= l.to; x += 0.0005) xs.push(x);
  /** a place on the edge of the upper lid with the eye so far shut: height and depth, the head's frame */
  const edge = (x: number, shut: number) => {
    const u = l.up(x), y = lidAxis(x), r = Math.hypot(u.y - y, u.z - cz), a = Math.atan2(u.y - y, u.z - cz) - shut * lidTurn(x);
    return [y + r * Math.sin(a), cz + r * Math.cos(a)];
  };
  it('open as wide as eyes do', () => {
    // (27 to 31 mm long and 10 to 12 high on young East Asian women: AIST 1991-92. Hers are those of the pictures she
    // is made after, rounder than that: 27 long and 12 high between the edges where the lashes stand)
    expect(l.to - l.from).toBeGreaterThan(0.0265);
    expect(l.to - l.from).toBeLessThan(0.0315);
    const high = Math.max(...xs.map((x) => l.up(x).y - l.down(x).y));
    expect(high).toBeGreaterThan(0.0110);
    expect(high).toBeLessThan(0.0125);
    // The upper one covers the top of the iris by two to three millimetres, and the lower one touches it below: where
    // its rim lies on the ball, a millimetre and a half over the edge with the lashes.
    expect(FACE.eye[1] + FACE.iris - l.up(cx).y).toBeGreaterThan(0.001);
    expect(FACE.eye[1] + FACE.iris - l.up(cx).y).toBeLessThan(0.003);
    const rim = lidRims().low.reduce((a, b) => (Math.abs(b[0] - cx) < Math.abs(a[0] - cx) ? b : a));
    expect(Math.abs(FACE.eye[1] - FACE.iris - rim[1])).toBeLessThan(0.0006);
    expect(rim[1] - l.down(cx).y).toBeGreaterThan(0.0008);
    expect(rim[1] - l.down(cx).y).toBeLessThan(0.0020);
  });
  it('shut all the way: the upper edge comes down onto the lower one', () => {
    for (const x of xs) {
      const [y, z] = edge(x, 1), d = l.down(x);
      expect(Math.hypot(y - d.y, z - d.z), `at ${(x * 1000).toFixed(1)}`).toBeLessThan(0.00025);
    }
  });
  it('and never come through to the ball on the way', () => {
    for (const x of xs) for (let b = 0; b <= 1.001; b += 0.1) {
      const [y, z] = edge(x, b);
      expect(Math.hypot(x - cx, y - cy, z - cz) - FACE.eyeRad).toBeGreaterThan(0.0004);
    }
  });
  it('go up and down with the eye, and shut from wherever they are', () => {
    // how far over the edge of the lid the top of the iris stands when the eye looks so far up, over the round of the ball (radians)
    const covered = (up: number) => { const [y, z] = edge(cx, lidAt(up, 0)); return Math.asin(FACE.iris / FACE.eyeRad) + up - Math.atan2(y - cy, z - cz); };
    // (Who looks up from under lids that stay where they are has the pupil half covered: it begins
    // 4.4 mm under the top of the iris, which is 13.6 across, and the lid stays 0.4 mm clear of it. Who looks
    // down stares: white shows over the iris. And the opening does not get narrower than three quarters of what it is.)
    for (const up of [-0.26, -0.13, 0.13, 0.26]) {
      expect(covered(up) * FACE.eyeRad, `${up}`).toBeGreaterThan(0.0002);
      expect(covered(up) * FACE.eyeRad, `${up}`).toBeLessThan(0.0042);
      expect(edge(cx, lidAt(up, 0))[0] - l.down(cx).y, `${up}`).toBeGreaterThan(0.75 * (l.up(cx).y - l.down(cx).y));
    }
    expect(lidAt(0, 0)).toBeCloseTo(0, 9);
    for (const up of [-0.26, 0, 0.26]) expect(lidAt(up, 1)).toBeCloseTo(1, 9);
  });
  it('raised as far as they go, their skin does not turn over', () => {
    const { pos, indices, n } = headHalf(), m = headMesh(), of = paintFace(m).turn, turn = new Float32Array(n), up = lidAt(0.26, 0);
    for (let v = 0; v < m.n; v++) turn[m.of[v]] = of[v];
    const at = (v: number, b: number) => {
      const a = turn[v] * b, y = pos[v * 3 + 1] - lidAxis(pos[v * 3]), z = pos[v * 3 + 2] - cz;
      return [pos[v * 3], y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
    };
    /** the way a face of the mesh looks with the lid there */
    const way = (t: number, b: number) => {
      const [p, q, r] = [0, 1, 2].map((k) => at(indices[t + k], b)), u = q.map((v, k) => v - p[k]), w = r.map((v, k) => v - p[k]);
      return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    };
    let moved = 0;
    for (let t = 0; t < indices.length; t += 3) {
      if (!(turn[indices[t]] + turn[indices[t + 1]] + turn[indices[t + 2]] > 0)) continue;
      const was = way(t, 0), now = way(t, up);
      expect(was[0] * now[0] + was[1] * now[1] + was[2] * now[2], `face ${t / 3}`).toBeGreaterThan(0);
      moved++;
    }
    expect(moved).toBeGreaterThan(200);
  });
  it('tear nothing at the inner corner: where the rim of the upper one comes round to the lower one, it stays with that', () => {
    // (Of its end the points that lie nearer to the edge of the lower lid than to its own do not turn: they stood out of the corner as a small flap.)
    const { edge, turn } = paintFace(headMesh());
    let there = 0;
    for (let v = 0; v < turn.length; v++) {
      if (!(edge[v * 4 + 2] < 0 && edge[v * 4 + 3] + 0.3 < -edge[v * 4 + 2])) continue;
      expect(turn[v]).toBe(0);
      there++;
    }
    expect(there).toBeGreaterThan(0);
  });
});

describe('the surface of the eye', () => {
  const { pos, at } = eyeFront(), n = at.length / 4, V = 30, U = n / (V + 1) - 1, S1000 = 1000 / S;
  const place = (v: number) => [pos[v * 3] * S1000 + cx * 1000, pos[v * 3 + 1] * S1000 + cy * 1000, pos[v * 3 + 2] * S1000];
  const apart = (a: number, b: number) => { const p = place(a), q = place(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
  it('is told how far the lids are without a jump from one point to the next', () => {
    // (The shade that the lids lay on the white follows these numbers. Between two points a distance
    // cannot change by more than the way from one to the other; where it does, a hard edge is seen across the white.
    // What lies behind the lids, or in the corners closer than the first lash, is left out: nobody sees it. Outward
    // that is all from where the lids come together, 12.4 mm from the middle of the eye.)
    let seen = 0;
    const corner = lidEdges().to * 1000;
    for (let i = 0; i < U; i++) for (let j = 0; j < V; j++) {
      const v = i * (V + 1) + j;
      if (place(v)[0] < 19.5 || place(v)[0] > corner) continue;
      for (const w of [v + 1, v + V + 1]) {
        if (Math.min(at[v * 4], at[v * 4 + 1], at[w * 4], at[w * 4 + 1]) < -1) continue;
        for (const k of [0, 1]) expect(Math.abs(at[v * 4 + k] - at[w * 4 + k]), `${place(v).map((c) => c.toFixed(1))}, ${k ? 'lower' : 'upper'} lid`).toBeLessThan(apart(v, w) + 0.3);
        seen++;
      }
    }
    expect(seen).toBeGreaterThan(500);
  });
});

describe('lashes and brows', () => {
  const upper = lashHairs(false), lower = lashHairs(true), brows = browHairs(), l = lidEdges();
  const at = (p: number[]) => [p[0] / S + cx, p[1] / S + cy, p[2] / S + cz], root = (h: { p: number[][] }) => at(h.p[0]), tip = (h: { p: number[][] }) => at(h.p[h.p.length - 1]);
  const long = (h: { p: number[][] }) => h.p.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - h.p[i][0], p[1] - h.p[i][1], p[2] - h.p[i][2]), 0) / S;
  it('are at most four and a half thousand hairs, each of which runs out to nothing', () => {
    // (two thirds of them the brows, which are hairs more than powder: 2651, and 694 lashes to an eye)
    expect(2 * (upper.length + lower.length) + brows.length).toBeLessThan(4500);
    for (const h of [upper, lower, brows]) {
      const wide = hairGeometry(h).getAttribute('aAt'), K = h[0].p.length * 2;
      for (let v = 0; v < wide.count; v++) {
        expect(wide.getY(v)).toBeGreaterThanOrEqual(0);
        expect(wide.getY(v)).toBeLessThan(0.0001 * S); // (a lash is some 0.06 mm across where it is widest)
        if (v % K >= K - 2) expect(wide.getY(v)).toBe(0);
      }
    }
  });
  it('the lashes stand on the lids: the upper ones on its edge, the lower ones on the rim, a little under the eye', () => {
    for (const h of upper) { const r = root(h), e = l.up(r[0]); expect(Math.hypot(r[1] - e.y, r[2] - e.z)).toBeLessThan(0.0004); }
    // (The lower ones stand where lowerLashRoot says: on the rim, never under its edge, and so that LASH_UNDER of it is
    // left to see between them and the eye. Where the rim is no higher than that, toward the outer corner, on the edge.
    // On the edge all along they stood 1.2 to 1.5 mm under the eye, a pale band between it and them.)
    const low = lidRims().low;
    const rim = (x: number) => { let i = 0; while (i < low.length - 2 && low[i + 1][0] < x) i++; return low[i][1] + (low[i + 1][1] - low[i][1]) * Math.min(1, Math.max(0, (x - low[i][0]) / (low[i + 1][0] - low[i][0]))); };
    let raised = 0;
    for (const h of lower) {
      const r = root(h), e = l.down(r[0]), w = lowerLashRoot(r[0]), top = rim(r[0]);
      expect(Math.hypot(r[1] - w.y, r[2] - w.z)).toBeLessThan(0.00005);
      expect(w.up).toBeGreaterThanOrEqual(0);
      expect(Math.abs(top - r[1] - Math.min(LASH_UNDER, top - e.y))).toBeLessThan(0.00006);
      if (w.up > 0.0002) raised++;
    }
    expect(raised).toBeGreaterThan(0.6 * lower.length);
  });
  it('those of the upper lid are short inward and long outward, and rise as they go out from it', () => {
    const part = (a: number, b: number) => upper.filter((h) => { const u = (root(h)[0] - l.from) / (l.to - l.from); return u >= a && u < b; });
    expect(mean(part(0, 0.3).map(long))).toBeLessThan(0.0040);
    expect(mean(part(0.6, 0.9).map(long))).toBeGreaterThan(0.0045);
    expect(Math.max(...part(0.6, 1).map(long))).toBeGreaterThan(0.007);
    expect(Math.max(...upper.map(long))).toBeLessThan(0.009);
    // (most of them stand where the lid is widest open and further out, and not one points down)
    expect(part(0, 0.3).length).toBeLessThan(part(0.6, 0.9).length);
    for (const h of upper) { expect(tip(h)[2]).toBeGreaterThan(root(h)[2]); expect(tip(h)[1]).toBeGreaterThan(root(h)[1]); }
    // outward they fan further to the side
    const aside = (h: { p: number[][] }) => (tip(h)[0] - root(h)[0]) / long(h);
    expect(mean(part(0.8, 1).map(aside))).toBeGreaterThan(mean(part(0.4, 0.6).map(aside)) + 0.2);
  });
  it('and have no common edge: they end in groups, some long and some short, with lid between them', () => {
    // (An even upper edge makes a painted band of them. Taken over strips of the lid 0.6 mm wide, the
    // highest tip of one stands a third of a millimetre or more over or under that of the next.)
    const over = (h: { p: number[][] }) => (tip(h)[1] - l.up(Math.min(l.to, tip(h)[0])).y) * 1000, top: number[] = [];
    for (let x = 0.026; x < 0.044; x += 0.0006) top.push(Math.max(...upper.filter((h) => tip(h)[0] >= x && tip(h)[0] < x + 0.0006).map(over)));
    expect(mean(top.slice(1).map((v, i) => Math.abs(v - top[i])))).toBeGreaterThan(0.3);
    // Over the iris they stay low: with the line under them the dark there is three millimetres high.
    const middle = upper.filter((h) => root(h)[0] > 0.031 && root(h)[0] < 0.035).map(over).sort((a, b) => a - b);
    expect(middle[Math.floor(0.9 * middle.length)]).toBeGreaterThan(2.2);
    expect(middle[Math.floor(0.9 * middle.length)]).toBeLessThan(3.2);
    // And past the outer corner, which lies at 48 mm, they go on for some 3 mm: further out they are a wing.
    expect(Math.max(...upper.map((h) => tip(h)[0]))).toBeLessThan(0.0525);
  });
  it('seen from the side they stand out before the eye, the longest 6 to 9 mm', () => {
    // (how far the tip of one is before its root, for who looks from right beside her; those at the outer
    // corner reach hardly any further there, or they would lie across the white of the eye)
    const out = (h: { p: number[][]; ahead?: [number, number] }) => (tip(h)[2] - root(h)[2] + h.ahead![0] / S) * 1000, along = (h: { p: number[][] }) => (root(h)[0] - l.from) / (l.to - l.from);
    const front = upper.filter((h) => along(h) > 0.2 && along(h) < 0.6).map(out).sort((a, b) => a - b), end = upper.filter((h) => along(h) > 0.9);
    expect(front[front.length - 1]).toBeGreaterThan(6);
    expect(front[front.length - 1]).toBeLessThan(9);
    expect(front[front.length - 1] - front[Math.floor(front.length / 2)], 'all of one length').toBeGreaterThan(1.5);
    for (const h of end) expect(h.ahead![0] / S).toBeLessThan(0.0012);
    // (some of them rise on the way and some sink: a fan, where they would run together in one point)
    const lift = upper.filter((h) => along(h) > 0.2 && along(h) < 0.6).map((h) => (h.ahead![1] / S) * 1000).sort((a, b) => a - b);
    expect(lift[Math.floor(lift.length * 0.95)] - lift[Math.floor(lift.length * 0.05)]).toBeGreaterThan(2.5);
    // (at its root none of them moves, and it reaches further forward from there to its tip)
    const g = hairGeometry(upper).getAttribute('aLid'), K = upper[0].p.length * 2;
    for (let v = 0; v < g.count; v += 2) { if (v % K === 0) { expect(g.getZ(v)).toBe(0); expect(Math.abs(g.getW(v))).toBe(0); } else expect(g.getZ(v)).toBeGreaterThan(g.getZ(v - 2)); }
  });
  it('and go down with it', () => {
    for (const h of upper) {
      const [turn, axis] = h.lid!, r = root(h);
      expect(turn).toBeCloseTo(lidTurn(r[0]), 1);
      const y = axis / S + cy, y1 = y + (r[1] - y) * Math.cos(turn) - (r[2] - cz) * Math.sin(turn);
      expect(Math.abs(y1 - l.down(r[0]).y)).toBeLessThan(0.0006);
    }
    for (const h of [...lower, ...brows]) expect(h.lid).toBeUndefined();
  });
  it('the lower lid has fine short ones, one by one, from 4.5 mm outward of the inner corner on', () => {
    // (as on the pictures she is made after: seen all along the lid, with mascara on them, two thirds as long as the
    // upper ones, and hanging, each its own way along the lid: from before two thirds of their length is seen under
    // it. Standing out toward who looks, all alike, they were a row of stitches along the rim.)
    expect(lower.length).toBeGreaterThan(44);
    expect(lower.length).toBeLessThan(90);
    for (const h of lower) { expect(long(h)).toBeLessThan(0.0036); expect(root(h)[0]).toBeGreaterThan(l.from + 0.004); }
    expect(mean(lower.map(long))).toBeLessThan(0.75 * mean(upper.map(long)));
    expect(mean(lower.map(long))).toBeGreaterThan(0.5 * mean(upper.map(long)));
    const down = lower.map((h) => (h.p[0][1] - h.p[h.p.length - 1][1]) / S), aside = lower.map((h) => (h.p[h.p.length - 1][0] - h.p[0][0]) / S);
    expect(mean(down)).toBeGreaterThan(0.62 * mean(lower.map(long)));
    // (their tips hang to either side of their roots, further toward the outer end)
    expect(Math.min(...aside)).toBeLessThan(-0.0004);
    expect(Math.max(...aside)).toBeGreaterThan(0.0012);
  });
  it('the hairs of the brows are fine, and fewer where a brow begins', () => {
    // (a hair of the brow is 0.04 to 0.09 mm across)
    for (const h of brows) { expect(h.wide / S).toBeGreaterThan(0.000030); expect(h.wide / S).toBeLessThan(0.000090); }
    // (So many to a millimetre of the brow's length: over its first eighth, its second and its middle. On the pictures
    // she is made after a brow begins 10.5 mm from the middle of the face with few hairs, a third as many as in its
    // middle, and is full from 16 mm on, where the first ones began: three quarters as many there.)
    const long_ = BROW_ENDS[1] - BROW_ENDS[0], many = (a: number, b: number) => brows.filter((h) => { const t = (Math.abs(h.p[0][0]) / S - BROW_ENDS[0]) / long_; return t >= a && t < b; }).length / (b - a);
    expect(many(0, 0.125)).toBeLessThan(0.5 * many(0.3, 0.6));
    expect(many(0, 0.125)).toBeGreaterThan(0.25 * many(0.3, 0.6));
    expect(many(0.125, 0.25)).toBeLessThan(0.85 * many(0.3, 0.6));
    expect(many(0.125, 0.25)).toBeGreaterThan(0.6 * many(0.3, 0.6));
  });
  it('the brows are where they are meant to be, and lie on the skin', () => {
    // The middle line in millimetres over the chin: 116.1 at 17 mm from the middle of the face, 119.3 at 35, 119.4 at 45,
    // 117.8 at 53. (Straight brows that lie low over the eyes, as on the pictures she is made after: 4 mm lower than the
    // first ones. They rise by 3 mm to above the outer half of the eye and come down over their last centimetre: on those
    // pictures the line lies within 0.3 mm of this from 16 to 44 mm out. And 6.5 mm broad over the eye, 6.0 to 6.5 there.)
    for (const [x, y] of [[17, 116.1], [25, 118.0], [35, 119.3], [45, 119.4], [53, 117.8]]) expect(Math.abs(browAt(x / 1000).y * 1000 - y)).toBeLessThan(0.5);
    expect(2 * browAt(0.0335).half).toBeGreaterThan(0.0055);
    expect(2 * browAt(0.0335).half).toBeLessThan(0.0070);
    for (const h of brows) for (const q of h.p) {
      const x = Math.abs(q[0]) / S, y = (q[1] - HEAD.y0) / S, z = (q[2] - HEAD.z0) / S;
      expect(x).toBeGreaterThan(BROW_ENDS[0] - 0.004);
      expect(x).toBeLessThan(BROW_ENDS[1] + 0.008);
      expect(z - faceFront(x, y)).toBeGreaterThan(0);
      expect(z - faceFront(x, y)).toBeLessThan(0.0008);
    }
  });
});

// From 0.4 to 0.82 radians over her, which is as far as a hand can tilt the page (47 degrees), the lids are
// raised as far as they go, for the eyes turn up by 15 degrees and no further. (Heights in a picture taken
// from so far above: up is what lies higher and what lies further back.)
describe('who looks down at her', () => {
  const { pos, indices, n } = headHalf(), m = headMesh(), painted = paintFace(m), turn = new Float32Array(n), up = new Float32Array(n), deg = Math.PI / 180;
  for (let v = 0; v < m.n; v++) { turn[m.of[v]] = painted.turn[v]; up[m.of[v]] = painted.edge[v * 4 + 2]; }
  const raised = lidAt(0.26, 0);
  /** the skin of the half head with the lids raised and the brows so much of the way up, as the vertices have it (eyeSkin.ts: LID_POSITION; metres) */
  const skin = (lift: number) => {
    const at = new Float32Array(pos);
    for (let v = 0; v < n; v++) {
      const a = turn[v] * raised * step(0.0180, 0.0212, pos[v * 3]), y = pos[v * 3 + 1] - lidAxis(pos[v * 3]), z = pos[v * 3 + 2] - cz;
      at[v * 3 + 1] += y * Math.cos(a) - z * Math.sin(a) - y + (lift * browLift(pos[v * 3] * 1000, pos[v * 3 + 1] * 1000, pos[v * 3 + 2] * 1000) * step(BROW_LIFT.skin[0], BROW_LIFT.skin[1], up[v])) / 1000;
      at[v * 3 + 2] += y * Math.sin(a) + z * Math.cos(a) - z;
    }
    return at;
  };
  it('sees the edge of the lid: the skin under the brow does not hang before it', () => {
    // (With the brows left where they are it hides 0.4 mm of what lies there from 36 degrees above and 1.7 from 45, most
    // toward the nose: a bare edge of skin that runs down to it across the iris, under which the lashes are lost.)
    for (const [from, most] of [[30, 0.1], [36, 0.15], [45, 0.4], [47, 0.6]]) {
      const at = skin(isAbove(Math.sin(from * deg))), high = (y: number, z: number) => y * Math.cos(from * deg) - z * Math.sin(from * deg);
      for (const x of [22, 25, 28, 31, 33, 36, 39]) {
        // where the mesh cuts the plane so far to the side: how high that is in the picture, and how far up from the edge of the lid (mm)
        const cut: number[][] = [];
        for (let t = 0; t < indices.length; t++) {
          const i = indices[t], j = indices[t % 3 === 2 ? t - 2 : t + 1], a = pos[i * 3] - x / 1000, b = pos[j * 3] - x / 1000;
          if (a < 0 === b < 0) continue;
          const s = a / (a - b), q = [1, 2].map((k) => (at[i * 3 + k] + (at[j * 3 + k] - at[i * 3 + k]) * s) * 1000), over = up[i] + (up[j] - up[i]) * s;
          // (what lies lower than 98 mm over the chin is the lower lid)
          if (q[0] > 98 && over > -2 && over < 25) cut.push([high(q[0], q[1]), over]);
        }
        const edge = cut.reduce((p, q) => (Math.abs(q[1]) < Math.abs(p[1]) ? q : p));
        expect(Math.abs(edge[1])).toBeLessThan(0.3);
        expect(edge[0] - Math.min(...cut.filter((q) => q[1] >= 0).map((q) => q[0])), `${x} mm from the middle, from ${from} degrees`).toBeLessThan(most);
      }
    }
  });
  it('sees the lashes from their backs, before the upper part of the eye', () => {
    // (Raised with the lid they would point straight up at who looks, their tips a little over their roots in the picture.)
    const some = lashHairs(false).filter((h) => { const x = h.p[0][0] / S + cx; return x > 0.022 && x < 0.046; });
    for (const [from, least] of [[30, 2.0], [36, 2.4], [45, 2.8], [47, 2.8]]) {
      const on = isAbove(Math.sin(from * deg)), under = some.map((h) => {
        const a = h.lid![0] * raised + LASH_ABOVE.down * on, long = 1 + (LASH_ABOVE.longer[0] + LASH_ABOVE.longer[1] * h.light) * on, tip = h.p[h.p.length - 1], y = tip[1] - h.p[0][1], z = tip[2] - h.p[0][2];
        return ((long * ((y * Math.sin(a) + z * Math.cos(a)) * Math.sin(from * deg) - (y * Math.cos(a) - z * Math.sin(a)) * Math.cos(from * deg))) / S) * 1000;
      }).sort((p, q) => p - q);
      expect(under[under.length >> 1], `half of them, from ${from} degrees`).toBeGreaterThan(least);
      expect(under[Math.floor(under.length / 10)], `nine in ten, from ${from} degrees`).toBeGreaterThan(0.8);
      // (but they do not hang over the eye: its opening is 12 mm high)
      expect(under[Math.floor(under.length * 0.95)]).toBeLessThan(6.2);
    }
  });
  it('sees the brows go up, more over the inner end of the eye than at their tails, and the skin with them', () => {
    const lift = (h: { p: number[][] }) => browLift((h.p[0][0] / S) * 1000, ((h.p[0][1] - HEAD.y0) / S) * 1000, ((h.p[0][2] - HEAD.z0) / S) * 1000);
    const brows = browHairs(), part = (a: number, b: number) => brows.filter((h) => { const x = Math.abs(h.p[0][0]) / S; return x >= a && x < b; }).map(lift);
    expect(Math.min(...part(0.016, 0.022))).toBeGreaterThan(4);
    expect(Math.max(...part(0.052, 0.070))).toBeLessThan(2.4);
    // (the skin a brow lies on goes all the way with it: it stands far enough over the lid)
    const l = lidEdges();
    for (const h of brows) { const x = Math.abs(h.p[0][0]) / S; if (x > l.from && x < l.to) expect(((h.p[0][1] - HEAD.y0) / S - l.up(x).y) * 1000).toBeGreaterThan(BROW_LIFT.skin[1]); }
    // the ridge of the nose, the edge of the hair, the temples and the lids under it stay where they are
    for (const [x, y, z] of [[0, 90, 92], [0, 78, 105], [15, 153, 72], [66, 115, 30], [33, 100, 79], [25, 99, 79]]) expect(browLift(x, y, z), `${x} ${y} ${z}`).toBe(0);
  });
  it('and nowhere does that skin turn over', () => {
    const was = pos, now = skin(1);
    const way = (at: ArrayLike<number>, t: number) => { const [p, q, r] = [0, 1, 2].map((k) => [0, 1, 2].map((c) => at[indices[t + k] * 3 + c])), u = q.map((v, k) => v - p[k]), w = r.map((v, k) => v - p[k]); return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; };
    let moved = 0;
    for (let t = 0; t < indices.length; t += 3) {
      if (![0, 1, 2].some((k) => [0, 1, 2].some((c) => Math.abs(now[indices[t + k] * 3 + c] - was[indices[t + k] * 3 + c]) > 1e-6))) continue;
      const a = way(was, t), b = way(now, t);
      expect(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], `face ${t / 3}`).toBeGreaterThan(0);
      moved++;
    }
    expect(moved).toBeGreaterThan(1000);
  });
  it('tells the skin how far the head is from where it stands at rest: in her shoes so much higher', () => {
    const eyes = new Eyes(), rig = new UpperRig(new Skeleton()), off = eyes.uniforms.uHeadOff.value, far = new THREE.Vector3(0, 1.5, 2);
    eyes.update(rig, far, 0, false);
    const was = off.clone();
    // (as she stands she is where she is at rest, but for the little her head is carried otherwise)
    expect(was.length()).toBeLessThan(0.03);
    rig.T[UB.HEAD * 3 + 1] += 0.055;
    eyes.update(rig, far, 0, false);
    expect(off.x - was.x).toBeCloseTo(0, 9);
    expect(off.y - was.y).toBeCloseTo(0.055, 9);
    expect(off.z - was.z).toBeCloseTo(0, 9);
  });
  it('sees them go there with the eyes, and not at all when these do not look at who looks', () => {
    const eyes = new Eyes(), rig = new UpperRig(new Skeleton()), { uBrows, uBlink } = eyes.uniforms, [y, z] = [HEAD.at(FACE.eye)[1], HEAD.at(FACE.eye)[2]].map((v, k) => v + rig.T[UB.HEAD * 3 + 1 + k]);
    /** who stands so far over her eyes and so far round to her left, degrees, two metres off */
    const over = (from: number, round = 0) => new THREE.Vector3(2 * Math.cos(from * deg) * Math.sin(round * deg), y + 2 * Math.sin(from * deg), z + 2 * Math.cos(from * deg) * Math.cos(round * deg));
    eyes.update(rig, over(0), 0, false);
    expect(uBrows.value).toBe(0);
    // (as long as they are on their way the page has to go on drawing)
    eyes.update(rig, over(40), 1 / 60, false);
    expect(eyes.busy).toBe(true);
    expect(uBrows.value).toBeGreaterThan(0.05);
    expect(uBrows.value).toBeLessThan(0.4);
    for (let i = 0; i < 90; i++) eyes.update(rig, over(40), 1 / 60, false);
    expect(eyes.busy).toBe(false);
    expect(uBrows.value).toBe(1);
    expect(uBlink.value).toBeCloseTo(raised, 2);
    // (and so it has when the eyes have come to rest and the brows alone still have a way to go)
    for (let i = 0, to = isAbove(Math.sin(20 * deg)); i < 60; i++) { eyes.update(rig, over(20), 1 / 60, false); expect(eyes.busy || Math.abs(uBrows.value - to) < 1e-9, `after ${i + 1} pictures`).toBe(true); }
    // (who stands to one side of her is looked at, and who has gone past her shoulder or behind her is not: eyes and brows let go together)
    for (const [round, up] of [[60, 1], [-60, 1], [90, 0], [-100, 0], [180, 0]]) {
      eyes.update(rig, over(40, round), 0, false);
      expect(uBrows.value, `from ${round} degrees round`).toBe(up);
      expect(uBlink.value, `from ${round} degrees round`).toBeCloseTo(up * raised, 2);
    }
    eyes.update(rig, over(40), 0, false);
    expect(uBrows.value).toBe(1);
    eyes.follow = false;
    eyes.update(rig, over(40), 0, false);
    expect(uBrows.value).toBe(0);
  });
  it('and from before her, up to 8 degrees over her eyes, nothing of it is there', () => {
    for (const from of [-40, 0, 4, 8]) expect(isAbove(Math.sin(from * deg)), `${from}`).toBe(0);
    for (const from of [30, 45, 90]) expect(isAbove(Math.sin(from * deg)), `${from}`).toBeCloseTo(1, 3);
  });
});

// All of that is only seen if it stands in the shaders as well. So here they are put together as the page
// does it, and asked for it: what reckons with single numbers in them is run with some.
describe('what the shaders draw of it', () => {
  const eyes = new Eyes(), skin = makeSkinMaterial(flatSkinDetail(), flatSkinPigment()), deg = Math.PI / 180;
  /** a material's shader as it is handed to three.js to be put together */
  const shaderOf = (m: THREE.Material) => {
    const s = { uniforms: { ...THREE.ShaderLib.physical.uniforms }, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader } as Parameters<THREE.Material['onBeforeCompile']>[0];
    m.onBeforeCompile(s, {} as THREE.WebGLRenderer);
    return s;
  };
  /** the lines of a shader that are left when this name is defined in it, or none */
  const compiled = (glsl: string, name?: string) => {
    let on = true;
    return glsl.split('\n').filter((line) => {
      const q = line.match(/^\s*#(ifdef (\w+)|else|endif)/);
      if (q) on = q[1] === 'endif' || (q[1] === 'else' ? !on : q[2] === name);
      return on && !q;
    }).join('\n');
  };
  const GLSL = { smoothstep: step, mix: (a: number, b: number, t: number) => a + (b - a) * t, clamp: (x: number, a: number, b: number) => Math.min(b, Math.max(a, x)), max: Math.max, min: Math.min, exp: Math.exp, pow: Math.pow, sqrt: Math.sqrt, abs: Math.abs };
  /** a piece of a shader that reckons with single numbers, to be run: what of it is asked for, by the names of what it takes */
  const run = <T extends object>(glsl: string, gives: string, takes: (keyof T & string)[]) => {
    const f = new Function(...Object.keys(GLSL), ...takes, `${glsl.replace(/\bfloat\b/g, 'let')}\nreturn ${gives};`);
    return (with_: T) => f(...Object.values(GLSL), ...takes.map((k) => with_[k])) as number;
  };
  /** the statements of a shader that begin like this, in this order */
  const statements = (glsl: string, ...begin: string[]) => begin.map((b) => { const at = glsl.indexOf(`    ${b}`); expect(at, b).toBeGreaterThan(-1); return glsl.slice(at, glsl.indexOf(';', at) + 1); }).join('\n');
  // (as the page does it when it begins)
  Object.assign(skin.uniforms, eyes.uniforms);
  const head = shaderOf(skin.head), paint = head.fragmentShader, lids = paint.slice(paint.indexOf('    float inward = '));
  const meshes: THREE.Mesh[] = [];
  eyes.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  const hairs = meshes.filter((m) => (m.material as THREE.ShaderMaterial).isShaderMaterial).map((m) => ({ material: m.material as THREE.ShaderMaterial, rooted: !!m.geometry.getAttribute('aRoot') }));

  it('the skin between the lids and the forehead goes up with the brows, once the lids are where they are', () => {
    const v = head.vertexShader, turn = v.indexOf('transformed += uHeadTurn * (lidShut(');
    expect(turn).toBeGreaterThan(-1);
    const lifts = `if (uBrows > 0.0) transformed += uHeadTurn * vec3(0.0, browLift(aRest) * smoothstep(${BROW_LIFT.skin.map((s) => s.toFixed(1)).join(', ')}, lidFrom), 0.0);`, at = v.indexOf(lifts);
    expect(at).toBeGreaterThan(turn);
    // (behind the end of the block of the lid, and not in it: most of that skin has no part in the turn of the lid)
    expect(v.slice(turn, at)).toContain('\n}\n');
    const lift = run<{ h: { x: number; y: number; z: number }; uBrows: number }>('', v.match(/return (uBrows \* [^;]+);/)![1], ['h', 'uBrows']);
    for (const [x, y, z] of [[20, 118, 85], [35, 123, 80], [58, 120, 58], [33, 104, 80], [30, 140, 75], [0, 90, 92]]) for (const on of [0, 0.4, 1]) expect((lift({ h: { x, y, z }, uBrows: on }) / S) * 1000, `${x} ${y} ${z}`).toBeCloseTo(on * browLift(x, y, z), 3);
    // the skin is told by the very number the eyes put there
    expect(head.uniforms.uBrows).toBe(eyes.uniforms.uBrows);
    expect(readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')).toContain('Object.assign(skinMat.uniforms, eyes.uniforms);');
  });
  it('the lashes of the upper lid turn down about their roots, the hairs of the brows go up, and nothing else does either', () => {
    const upper = hairs.filter((h) => h.rooted), others = hairs.filter((h) => !h.rooted);
    expect(upper).toHaveLength(2);
    expect(others).toHaveLength(3);
    for (const { material: m } of upper) {
      const v = compiled(m.vertexShader, Object.keys(m.defines)[0]);
      let at = 0;
      for (const next of [`float above = ${fromAbove('-dot(seen, normalize((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz))')} * open;`, `lies = down(aLid.x * uBlink + ${LASH_ABOVE.down.toFixed(2)} * above);`, 'at = aRoot;', 'vec3 placed = axis + shut * (at - axis);',
        `placed += lies * (position - aRoot) * (1.0 + (${LASH_ABOVE.longer[0].toFixed(2)} + ${LASH_ABOVE.longer[1].toFixed(2)} * aAt.z) * above);`, 'vec4 mv = modelViewMatrix * vec4(placed + ']) { const found = v.indexOf(next, at); expect(found, next).toBeGreaterThan(at); at = found; }
      expect(v).not.toContain('browLift');
    }
    for (const { material: m } of others) {
      expect(m.defines).toEqual({});
      const v = compiled(m.vertexShader), at = v.indexOf('placed.y += browLift(position);');
      expect(at).toBeGreaterThan(v.indexOf('vec3 placed = axis + shut * (at - axis);'));
      expect(v.indexOf('vec4 mv = modelViewMatrix * vec4(placed + ')).toBeGreaterThan(at);
    }
    // (the lashes of the lower lid are drawn by the shader of the brows, and stay where they are)
    const told = others.map(({ material: m }) => m.uniforms.uBrows).filter((u) => u !== eyes.uniforms.uBrows);
    expect(told).toHaveLength(2);
    for (const u of told) expect(u.value).toBe(0);
  });
  it('the ball lies in the shade of the lid from above, and from before it is as it was', () => {
    const f = shaderOf(meshes.find((m) => !hairs.some((h) => h.material === m.material))!.material as THREE.Material).fragmentShader, at = f.search(/shade \*= mix\(1\.0, mix\([\d.]+, 1\.0, smoothstep\([^)]*, up\)\), smoothstep\([^;]*, to\.y\)\);/);
    expect(at).toBeGreaterThan(-1);
    expect(f.indexOf('diffuseColor.rgb = c * shade')).toBeGreaterThan(at);
    const shade = run<{ up: number; to: { y: number } }>('', f.slice(at + 'shade *= '.length, f.indexOf(';', at)), ['up', 'to']);
    expect(shade({ up: 0.3, to: { y: Math.sin(40 * deg) } })).toBeLessThan(0.7);
    expect(shade({ up: 6, to: { y: Math.sin(40 * deg) } })).toBe(1);
    expect(shade({ up: 0.3, to: { y: Math.sin(5 * deg) } })).toBe(1);
  });

  interface Place { e: { x: number; y: number }; lidUp: number; lidLow: number; over: number; above: number; uBlink: number; fromUp: number; facing: number }
  const takes: (keyof Place)[] = ['e', 'lidUp', 'lidLow', 'over', 'above', 'uBlink', 'fromUp', 'facing'];
  /** a place on the upper lid: how far outward from the middle of the eye, how far up from its edge (mm) */
  const on = (x: number, lidUp: number, of: Partial<Place> = {}): Place => ({ e: { x, y: 6 }, lidUp, lidLow: 9, over: 9, above: 1, uBlink: 0, fromUp: 0, facing: 1, ...of });
  /** and seen from well over her, when she looks up */
  const high = { fromUp: 1, uBlink: lidAt(0.26, 0) };
  it('the paint about the eyes is told how much she is looked at from above', () => {
    const [, y, z] = HEAD.at(FACE.eye).map((v) => v.toFixed(5));
    expect(paint).toContain(`float fromUp = ${fromAbove(`dot(normalize(cameraPosition - uHeadOff - vec3(0.0, ${y}, ${z})), uHeadTurn[1])`)}, held = `);
    expect(paint).toContain(', facing = dot(restN, toHer);');
  });
  it('the line on the lid is as fine from above as from before', () => {
    // (Looking up draws the lid up into its fold: what stands 3.45 mm over its edge comes to lie 2.1 mm over it. A shade that
    // goes by how far it is from the lashes would be half as dark as the line there, and run on over the fold.)
    const line = run<Place>(statements(lids, 'float inward', 'float shut', 'float off', 'float ends', 'float core', 'float high', 'float line', 'line *= '), 'line', takes);
    const off = run<Place>(statements(lids, 'float shut', 'float off'), 'off', takes);
    expect(off(on(0, 3.45, high))).toBeLessThan(2.3);
    for (const x of [-8, -4, 0, 4]) {
      expect(line(on(x, 0.2, high)), `${x} mm outward, at the lashes`).toBeGreaterThan(line(on(x, 0.2)) - 0.02);
      expect(line(on(x, 3.45, high)), `${x} mm outward, at the fold`).toBeLessThan(line(on(x, 3.45)) + 0.06);
      expect(line(on(x, 3.45, high)), `${x} mm outward, at the fold`).toBeLessThan(0.16);
    }
    // (and it is put on)
    expect(lids).toMatch(/c \*= exp\(-above \* \([^;]*- line \* mix\(vec3\(\d\.\d+, /);
    // At the outer end of the eye that is further off it runs out before the lid turns away, and at that of the nearer one it does not.
    for (const lidUp of [1.6, 2.2]) {
      expect(line(on(12, lidUp, { ...high, facing: 0.05 })) / line(on(12, lidUp, { ...high, facing: 0.7 })), `${lidUp} mm up`).toBeLessThan(0.5);
      expect(line(on(12, lidUp, { facing: 0.05 }))).toBe(line(on(12, lidUp, { facing: 0.7 })));
    }
  });
  it('from above the skin that hangs over a lid held up ends in a soft shade, and a lid that comes down has none', () => {
    const held = `let held = ${lids.match(/ held = (.*), facing = /)![1]};`, shade = lids.slice(lids.indexOf('float hangs')).match(/c \*= exp\(-hangs \* \(([\s\S]*?)\) \* vec3/)![1];
    const depth = run<Place>(statements(lids, 'float shut') + held + statements(lids, 'float hangs'), `hangs * (${shade})`, takes);
    expect(lids).toContain('if (hangs > 0.0) c *= exp(-hangs * (');
    expect(depth(on(0, 5, { ...high, facing: 0 }))).toBeGreaterThan(0.4);
    // light skin between that and the line would be a bright thread: from the line up to there it is never without a shade
    for (const lidUp of [2.0, 2.5, 3.0, 3.5, 4.0]) expect(depth(on(-4, lidUp, { ...high, facing: 0.2 })), `${lidUp} mm up`).toBeGreaterThan(0.35);
    // (and at the inner corner, where there is no line, the lid under a shade would be a pale strip)
    for (const lidUp of [2.0, 3.0, 4.0]) expect(depth(on(-13.5, lidUp, { ...high, facing: 0.2 })), `${lidUp} mm up`).toBeLessThan(0.15);
    for (const lidUp of [2, 3, 5, 8]) for (const facing of [0, 0.3, 1]) {
      // (on a lid that has come down it would lie like a bruise, and near the inner corner on the lower lid like dirt)
      for (const uBlink of [0.3, 0.5, 1]) expect(depth(on(0, lidUp, { fromUp: 1, uBlink, facing }))).toBeCloseTo(0, 6);
      expect(depth(on(-13, lidUp, { ...high, facing, over: 0.2, above: 0.7 }))).toBeCloseTo(0, 6);
      expect(depth(on(0, lidUp, { facing }))).toBeCloseTo(0, 6);
    }
    // the line of the fold makes room for it, and is there again on the lid that is shut
    const fold = run<Place>(statements(lids, 'float inward', 'float shut', 'float off') + held + statements(lids, 'float outward', 'float crease', 'fold *= '), 'fold', takes);
    for (const x of [-8, 0, 8]) {
      const from = [3.0, 3.5, 4.0, 5.0], most = (of: Partial<Place>) => Math.max(...from.map((lidUp) => fold(on(x, lidUp, of))));
      expect(most({})).toBeGreaterThan(0.05);
      expect(most(high)).toBeCloseTo(0, 6);
      expect(most({ fromUp: 1, uBlink: 1 })).toBeCloseTo(most({ uBlink: 1 }), 6);
    }
  });
  it('from beside her the stains under the eye go out where the skin turns away, and the cheek next to them gets light', () => {
    // how far the skin is turned away from who looks, round the upright axis: in the head's own frame
    expect(paint).toMatch(/vec3 toHer = normalize\(cameraPosition - uHeadOff - vec3\([^)]*\)\) \* uHeadTurn, restN = normalize\(vRestN\);/);
    expect(paint).toContain('float walked = sign(rp.x) * toHer.x, faces = 1.0, edgeOn = 0.0;');
    const at = paint.search(/if \(walked > [\d.]+ && /), told = paint.slice(at, paint.indexOf('\n  }', at));
    expect(at).toBeGreaterThan(-1);
    expect(told).toContain('faces = dot(restN.xz, toHer.xz) / max(length(restN.xz) * length(toHer.xz), 1e-4);');
    expect(told).toContain(`edgeOn = inFront * ${edgeOn('walked', 'faces')} * `);
    // what is left of the lid's pink then (how much that is: facePaint.test.ts)
    expect(paint).toContain('c *= exp(-under * left * (');
    expect(paint).toContain('c *= (1.0 + left * thin * ');
    // The strip of the cheek under it: up to a fifth more light from right beside her, and none from three quarters.
    const strip = paint.indexOf('float under = smoothstep('), under = run<{ walked: number; dim: number; hp: { x: number; y: number } }>(paint.slice(strip, paint.indexOf(';', strip) + 1), 'under', ['walked', 'dim', 'hp']);
    for (const dim of [0, 1]) {
      expect(under({ walked: 1, dim, hp: { x: 24, y: 84 } })).toBeGreaterThan(0.95);
      expect(under({ walked: Math.sin(45 * deg), dim, hp: { x: 24, y: 84 } })).toBe(0);
    }
    expect(paint.indexOf('c *= 1.0 + under * exp(-pow2(faces / 0.42)) * vec3(0.16, 0.20, 0.19);')).toBeGreaterThan(strip);
  });
});

describe('the look', () => {
  const half = HEAD.at(FACE.eye)[0], deg = Math.PI / 180;
  it('both eyes look at who is before them', () => {
    for (const [x, y, z] of [[0, 0, 2.6], [0.4, 0.1, 2.2], [-0.3, -0.2, 1.4]]) for (const s of [1, -1]) {
      const [a, b] = turnTo(s, x, y, z), far = Math.hypot(x - s * half, z);
      expect(s * half + z * Math.tan(a)).toBeCloseTo(x, 6);
      expect(far * Math.tan(b)).toBeCloseTo(y, 6);
    }
  });
  it('do not squint at who comes close, and look straight ahead when nobody is there', () => {
    // (from 0.4 m each would turn in by five degrees; more than two and a half looks cross-eyed)
    for (const z of [0.3, 0.4, 0.6]) {
      const a = turnTo(1, 0, 0, z)[0], b = turnTo(-1, 0, 0, z)[0];
      expect(a).toBeLessThan(0);
      expect(a).toBeGreaterThan(-2.5 * deg);
      expect(b).toBeCloseTo(-a, 9);
    }
    expect(turnTo(1, 0.1, 0.2, -1)).toEqual([0, 0]);
  });
});
