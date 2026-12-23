// Holds the eyes to what they are meant to be: lids that open as wide as eyes do, shut all the way
// and never come through to the ball, and shade it without a break; lashes that stand on the edge of
// the lid, short inward and long outward, no two groups of them alike, and go down with it; brows of
// fine hairs where they are meant to be; and two eyes that look at the same place without squinting.
// The hairs stay few enough to be drawn.

import { describe, expect, it } from 'vitest';
import { faceFront, headHalf, headMesh } from '../src/body/headModel';
import { BROW_ENDS, FACE, HEAD, browAt, lidEdges } from '../src/body/headShape';
import { eyeFront, lidAt, turnTo } from '../src/render/eyes';
import { browHairs, hairGeometry, lashHairs } from '../src/render/faceHair';
import { lidAxis, lidTurn, paintFace } from '../src/render/facePaint';

const S = HEAD.s, [cx, cy, cz] = FACE.eye;
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;

describe('lids', () => {
  const l = lidEdges(), xs: number[] = [];
  for (let x = l.from; x <= l.to; x += 0.0005) xs.push(x);
  /** a place on the edge of the upper lid with the eye so far shut: height and depth, the head's frame */
  const edge = (x: number, shut: number) => {
    const u = l.up(x), y = lidAxis(x), r = Math.hypot(u.y - y, u.z - cz), a = Math.atan2(u.y - y, u.z - cz) - shut * lidTurn(x);
    return [y + r * Math.sin(a), cz + r * Math.cos(a)];
  };
  it('open as wide as eyes do', () => {
    // (27 to 31 mm long and 10 to 12 high on young East Asian women: AIST 1991-92; hers are a little lidded)
    expect(l.to - l.from).toBeGreaterThan(0.027);
    expect(l.to - l.from).toBeLessThan(0.0315);
    const high = Math.max(...xs.map((x) => l.up(x).y - l.down(x).y));
    expect(high).toBeGreaterThan(0.0095);
    expect(high).toBeLessThan(0.0115);
    // the upper one covers the top of the iris by about two millimetres, the lower one touches it below
    expect(FACE.eye[1] + FACE.iris - l.up(cx).y).toBeGreaterThan(0.001);
    expect(FACE.eye[1] + FACE.iris - l.up(cx).y).toBeLessThan(0.003);
    expect(Math.abs(FACE.eye[1] - FACE.iris - l.down(cx).y)).toBeLessThan(0.0012);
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
    // 3.85 mm under the top of the iris. Who looks down stares: white shows over the iris. And the
    // opening does not get narrower than three quarters of what it is.)
    for (const up of [-0.26, -0.13, 0.13, 0.26]) {
      expect(covered(up) * FACE.eyeRad, `${up}`).toBeGreaterThan(0.0002);
      expect(covered(up) * FACE.eyeRad, `${up}`).toBeLessThan(0.0036);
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
    // What lies behind the lids, or in the corners closer than the first lash, is left out: nobody sees it.)
    let seen = 0;
    for (let i = 0; i < U; i++) for (let j = 0; j < V; j++) {
      const v = i * (V + 1) + j;
      if (place(v)[0] < 19.5 || place(v)[0] > 46.5) continue;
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
  it('are at most three thousand hairs, each of which runs out to nothing', () => {
    expect(2 * (upper.length + lower.length) + brows.length).toBeLessThan(3000);
    for (const h of [upper, lower, brows]) {
      const wide = hairGeometry(h).getAttribute('aAt'), K = h[0].p.length * 2;
      for (let v = 0; v < wide.count; v++) {
        expect(wide.getY(v)).toBeGreaterThanOrEqual(0);
        expect(wide.getY(v)).toBeLessThan(0.0001 * S); // (a lash is some 0.06 mm across where it is widest)
        if (v % K >= K - 2) expect(wide.getY(v)).toBe(0);
      }
    }
  });
  it('the lashes stand on the edges of the lids', () => {
    for (const [hairs, edge] of [[upper, l.up], [lower, l.down]] as const) for (const h of hairs) {
      const r = root(h), e = edge(r[0]);
      expect(Math.hypot(r[1] - e.y, r[2] - e.z)).toBeLessThan(0.0004);
    }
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
  it('and go down with it', () => {
    for (const h of upper) {
      const [turn, axis] = h.lid!, r = root(h);
      expect(turn).toBeCloseTo(lidTurn(r[0]), 1);
      const y = axis / S + cy, y1 = y + (r[1] - y) * Math.cos(turn) - (r[2] - cz) * Math.sin(turn);
      expect(Math.abs(y1 - l.down(r[0]).y)).toBeLessThan(0.0006);
    }
    for (const h of [...lower, ...brows]) expect(h.lid).toBeUndefined();
  });
  it('the lower lid has a few, short, on its outer half', () => {
    expect(lower.length).toBeLessThan(40);
    for (const h of lower) { expect(long(h)).toBeLessThan(0.003); expect(root(h)[0]).toBeGreaterThan(0.030); }
  });
  it('the hairs of the brows are fine, and few where a brow begins', () => {
    for (const h of brows) { expect(h.wide / S).toBeGreaterThan(0.000025); expect(h.wide / S).toBeLessThan(0.000075); }
    // (so many to a millimetre of the brow's length: over its first eighth and over its middle)
    const long_ = BROW_ENDS[1] - BROW_ENDS[0], many = (a: number, b: number) => brows.filter((h) => { const t = (Math.abs(h.p[0][0]) / S - BROW_ENDS[0]) / long_; return t >= a && t < b; }).length / (b - a);
    expect(many(0, 0.125)).toBeLessThan(0.6 * many(0.3, 0.6));
  });
  it('the brows are where they are meant to be, and lie on the skin', () => {
    // the middle line in millimetres over the chin: 120.5 at 17 mm from the middle of the face, 123.2 at 35, 122.7 at 45
    for (const [x, y] of [[17, 120.5], [25, 122], [35, 123.2], [45, 122.7], [55, 119.5]]) expect(Math.abs(browAt(x / 1000).y * 1000 - y)).toBeLessThan(1.4);
    expect(2 * browAt(0.0335).half).toBeGreaterThan(0.005);
    expect(2 * browAt(0.0335).half).toBeLessThan(0.0065);
    for (const h of brows) for (const q of h.p) {
      const x = Math.abs(q[0]) / S, y = (q[1] - HEAD.y0) / S, z = (q[2] - HEAD.z0) / S;
      expect(x).toBeGreaterThan(BROW_ENDS[0] - 0.004);
      expect(x).toBeLessThan(BROW_ENDS[1] + 0.008);
      expect(z - faceFront(x, y)).toBeGreaterThan(0);
      expect(z - faceFront(x, y)).toBeLessThan(0.0008);
    }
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
