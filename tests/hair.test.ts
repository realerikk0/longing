// Holds the hair to what it is meant to be: every lock grows from the scalp and hangs down, clear
// of skin and cloth, over the crown, before the shoulders and down the back, the face free. It is
// parted in the middle; the bangs leave a triangle of the forehead open, sweep over the temples
// and stand out as a wing at the height of the ears. The mass that stands for it in the light is a
// whole mesh, goes with the head above and the chest below, and comes to rest.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SLIM, UP } from '../src/body/figure';
import { HAIR, LOCK_POINTS, hairFree, hairOnHead, hairline, strays, veilAt } from '../src/body/hairStrands';
import { HEAD } from '../src/body/headShape';
import { sdRoundCone } from '../src/body/shapeKit';
import { Skeleton } from '../src/body/skeleton';
import { ARM_BONES, Skinned, UB, UpperRig } from '../src/body/upperBody';
import { topNet, underNet } from '../src/body/upperMesh';
import { sdfUpper } from '../src/body/upperShape';
import { LIT } from '../src/render/faceSkin';
import { BOX, BOXES, CORNER, HeadHair } from '../src/render/headHair';
import { LAMP_AT, LAMP_TO, towardLamps } from '../src/render/lamps';
import { Top } from '../src/render/topMaterial';
import { turned } from './glsl';

const S = HEAD.s;

describe('hair', () => {
  const skel = new Skeleton();
  const rig = new UpperRig(skel);
  const hair = new HeadHair(rig, Object.values(LAMP_AT).map((at) => { const l = new THREE.DirectionalLight(); l.position.set(...at); l.target.position.set(...LAMP_TO); return l; }));
  const rest = new Float32Array(hair.pos);
  const L = hair.locks, P = LOCK_POINTS;
  // (first the locks of the mass, then those of the bangs, last the single hairs)
  const bangs = L.n - L.loose - L.bangs, loose = L.n - L.loose;
  /** every point of the locks `from`..`to`: lock, point, and where it is (and in the head's frame) */
  const points = (from: number, to: number, f: (l: number, k: number, p: number[], h: number[]) => void) => {
    for (let l = from; l < to; l++) for (let k = 0; k < P; k++) {
      const o = (l * P + k) * 4, p = [L.pos[o], L.pos[o + 1], L.pos[o + 2]];
      f(l, k, p, [p[0] / S, (p[1] - HEAD.y0) / S, (p[2] - HEAD.z0) / S]);
    }
  };
  /** where the locks `from`..`to` cross a height before the forehead (the head's frame): how far from the middle, sorted */
  const across = (from: number, to: number, y: number): number[] => {
    const x: number[] = [];
    let was = [0, 0, 0];
    points(from, to, (_, k, __, h) => {
      if (k > 0 && (h[1] - y) * (was[1] - y) <= 0 && h[1] !== was[1] && Math.max(h[2], was[2]) > 0.06) x.push(Math.abs(was[0] + ((h[0] - was[0]) * (y - was[1])) / (h[1] - was[1])));
      was = h;
    });
    return x.sort((a, b) => a - b);
  };
  it('the locks are whole: finite, and each as long as hair is', () => {
    expect(L.n).toBeGreaterThan(1000);
    expect(bangs).toBeGreaterThan(1000);
    for (const a of [L.pos, L.out, L.light, L.size, L.hairs]) expect(a.every(Number.isFinite)).toBe(true);
    // (without a way out at every point there is no light to work out there)
    for (let o = 0; o < L.out.length; o += 4) expect(Math.abs(Math.hypot(L.out[o], L.out[o + 1], L.out[o + 2]) - 1)).toBeLessThan(0.01);
    for (let l = 0; l < L.n; l++) {
      const long = L.out[(l * P + P - 1) * 4 + 3];
      // (long hair is cut in layers: the shortest of it ends below the ear; the longest goes from the parting over the back of the head to the waist, 480 mm under the chin; the bangs are shorter, some 360 mm at the most, those that run on before the shoulder; the single hairs are anything from the down of the hairline to a wisp that starts at the ear and falls over the shoulder)
      expect(long, `lock ${l}`).toBeGreaterThan(l < bangs ? 0.17 : 0.005);
      expect(long, `lock ${l}`).toBeLessThan(l < bangs ? 0.86 : l < loose ? 0.40 : 0.42);
    }
  });
  it('they keep the soft light before the face off the skin under them, not off the face', () => {
    const veil = (x: number, y: number, z: number) => { const [a, b, c] = HEAD.at([x / 1000, y / 1000, z / 1000]); return veilAt(hair.veil, a, b, c); };
    expect(hair.veil.v.every((v) => v >= 0 && v <= 1)).toBe(true);
    // (places 2 mm over the skin: the chin, the cheeks, between the brows, the middle of the forehead)
    for (const p of [[0, 12, 98], [-40, 74, 76], [40, 74, 76], [0, 121, 100], [0, 150, 96]]) expect(veil(p[0], p[1], p[2]), p.join(' ')).toBeGreaterThan(0.85);
    // by the hairline, where the bangs hang over it, about half of it is left; under the crown nothing
    for (const side of [-1, 1]) expect(veil(side * 40, 142, 84)).toBeLessThan(0.55);
    expect(veil(0, 226, 10)).toBeLessThan(0.02);
  });
  it('and the shade they throw there runs out: nowhere does it end in an edge on the shoulders', () => {
    // (it is known in a box of cells; the skin that goes out of that has all of the light)
    const w = hair.veil, m = new Skinned(underNet()), { rest: r, pos: p, indices, n } = m;
    m.skin(new UpperRig(new Skeleton()), true);
    const inside = Uint8Array.from({ length: n }, (_, v) => +[0, 1, 2].every((k) => { const c = (p[v * 3 + k] - w.o[k]) / w.cell; return c >= 0 && Math.floor(c) < w.n[k] - 1; }));
    let out = 0, most = 0;
    for (let t = 0; t < indices.length; t += 3) for (let e = 0; e < 3; e++) {
      const a = indices[t + e] * 3, b = indices[t + ((e + 1) % 3)], u = Math.min(1, (r[a + 1] - LIT[0]) / (LIT[1] - LIT[0]));
      // (as far as the skin there has this light)
      if (u > 0 && inside[a / 3] && !inside[b]) { out++; most = Math.max(most, (1 - veilAt(w, p[a], p[a + 1], p[a + 2])) * u * u * (3 - 2 * u)); }
    }
    let shade = 0;
    for (let v = 0; v < n; v++) if (r[v * 3 + 1] > LIT[1]) shade = Math.max(shade, 1 - veilAt(w, p[v * 3], p[v * 3 + 1], p[v * 3 + 2]));
    expect(shade).toBeGreaterThan(0.9);
    expect(most, `at ${out} edges`).toBeLessThan(0.1);
    // (nor has it a hole on an arm, which let down passes where the figure at rest holds it out, deep in that)
    const lit = (v: number) => { const u = Math.min(1, Math.max(0, (r[v * 3 + 1] - LIT[0]) / (LIT[1] - LIT[0]))), [x, y, z] = [0, 1, 2].map((k) => p[v * 3 + k] + 0.002 * m.nrm[v * 3 + k]); return 1 - u * u * (3 - 2 * u) * (1 - veilAt(w, x, y, z)); };
    let step = 0, arm = 0;
    for (let t = 0; t < indices.length; t += 3) for (let e = 0; e < 3; e++) {
      const a = indices[t + e], b = indices[t + ((e + 1) % 3)];
      if (Math.abs(p[a * 3]) < 0.17 || p[a * 3 + 1] > 1.30) continue;
      arm = Math.max(arm, 1 - lit(a));
      step = Math.max(step, Math.abs(lit(a) - lit(b)) * 0.004 / Math.max(0.004, Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2])));
    }
    expect(arm).toBeGreaterThan(0.3);
    expect(step).toBeLessThan(0.12);
  });
  it('they grow inside the hairline, and lie clear of the skin and the cloth', () => {
    let nearest = 1, deep = 0;
    points(0, L.n, (l, k, p, h) => {
      if (k === 0 && l < loose) expect(h[1]).toBeGreaterThan(hairline(h[0], h[2]) - 0.004);
      if (k < 3) return;
      const d = sdfUpper(Math.abs(p[0]), p[1], p[2]);
      nearest = Math.min(nearest, d);
      if (d < 0) deep++;
    });
    expect(deep).toBe(0);
    expect(nearest).toBeGreaterThan(0.0005);
  });
  it('they lie on the top as it is drawn, with the arms let down', () => {
    // (at rest the figure holds its arms out; with them down the cloth stands up to 5 mm further out before the shoulders, and the hair does not follow it there)
    const top = new Skinned(topNet()), H = 0.008, cells = new Map<number, number[]>();
    const cell = (x: number) => Math.floor(x / H) + 500, key = (i: number, j: number, k: number) => (i * 1000 + j) * 1000 + k;
    top.skin(rig, true);
    for (let v = 0; v < top.n; v++) { const at = key(cell(top.pos[v * 3]), cell(top.pos[v * 3 + 1]), cell(top.pos[v * 3 + 2])), there = cells.get(at); if (there) there.push(v); else cells.set(at, [v]); }
    let lie = 0, inside = 0;
    points(0, loose, (_, k, p, h) => {
      if (k < 3 || h[1] > -0.02) return;
      const [a, b, c] = p.map(cell);
      let near = H * H, off = 1;
      for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) for (let m = c - 1; m <= c + 1; m++) for (const v of cells.get(key(i, j, m)) ?? []) {
        const d = [0, 1, 2].map((x) => p[x] - top.pos[v * 3 + x]), q = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
        if (q < near) { near = q; off = d[0] * top.nrm[v * 3] + d[1] * top.nrm[v * 3 + 1] + d[2] * top.nrm[v * 3 + 2]; }
      }
      if (off < H) lie++;
      if (off < -0.0003) inside++;
    });
    expect(lie).toBeGreaterThan(5000);
    expect(inside).toBe(0);
  });
  it('they leave the upper arms room as those hang when she stands', () => {
    for (const s of [0, 1]) {
      const at = (b: number) => Array.from(rig.o.subarray(b * 3, b * 3 + 3)) as [number, number, number], a = at(UB.UPPER + s * ARM_BONES), b = at(UB.FORE + s * ARM_BONES);
      let beside = 0, inside = 0;
      points(0, loose, (_, __, p) => { const d = sdRoundCone(p[0], p[1], p[2], a, b, 0.0435 * SLIM, 0.0370 * SLIM); if (d < 0.02) beside++; if (d < 0) inside++; });
      // (enough of it comes within 20 mm of them for that to say something)
      expect(beside).toBeGreaterThan(25);
      expect(inside).toBe(0);
    }
  });
  it('the lamps reach what lies on the outside where it is turned to them; the room sees that, and little of what lies under it', () => {
    const open = [0, 0], many = [0, 0];
    const turned = towardLamps().map((d, i) => {
      const got = { to: 0, away: 0 }, n = { to: 0, away: 0 };
      points(0, bangs, (l, k) => {
        const o = (l * P + k) * 4, under = L.hairs[l * 4 + 2];
        if (i === 0 && under < 2) { open[under] += L.pos[o + 3]; many[under]++; }
        if (under !== 0 || k < 4) return;
        const by = L.out[o] * d[0] + L.out[o + 1] * d[1] + L.out[o + 2] * d[2], side = by > 0.7 ? 'to' : by < -0.3 ? 'away' : null;
        if (side) { got[side] += L.light[o + i]; n[side]++; }
      });
      return { to: got.to / n.to, away: got.away / n.away };
    });
    for (const [i, { to, away }] of turned.entries()) {
      // (0.46 of the key gets there, 0.26 of the fill, 0.44 and 0.42 of the rims)
      expect(to, `lamp ${i}`).toBeGreaterThan(0.2);
      expect(to, `lamp ${i}`).toBeLessThan(0.7);
      expect(away, `lamp ${i}`).toBeLessThan(0.03);
    }
    // (0.29 of the room outside, 0.08 underneath)
    expect(open[0] / many[0]).toBeGreaterThan(0.2);
    expect(open[0] / many[0]).toBeLessThan(0.45);
    expect(open[1] / many[1]).toBeLessThan(0.4 * (open[0] / many[0]));
  });
  it('they close: from behind no cloth shows between them, and from the side no neck', () => {
    /** how many hairs, each counted as thick as it is drawn, run over each 5 mm of a level line at a height: from `lo` to `hi` along `axis` (0: across, 2: forward), of those that hang where `there` says */
    const over = (y: number, axis: number, lo: number, hi: number, there: (h: number[]) => boolean): number[] => {
      const n = new Array<number>(Math.round((hi - lo) / 0.005)).fill(0);
      let was = [0, 9, 0];
      points(0, bangs, (l, k, _, h) => {
        if (k > 0 && (h[1] - y) * (was[1] - y) <= 0 && h[1] !== was[1]) {
          const t = (y - was[1]) / (h[1] - was[1]), p = h.map((v, c) => was[c] + (v - was[c]) * t), half = L.size[l * 4 + 1] / S, a = p[axis] - half;
          if (there(p)) for (let i = 0; i < n.length; i++) n[i] += Math.max(0, Math.min(p[axis] + half, lo + (i + 1) * 0.005) - Math.max(a, lo + i * 0.005)) * (L.hairs[l * 4] * L.hairs[l * 4 + 1]) / (2 * half);
        }
        was = h;
      });
      return n;
    };
    // (hairs of a quarter of a millimetre: thirty to 5 mm lie one and a half deep)
    for (const y of [-0.06, -0.09, -0.12, -0.15, -0.18]) expect(Math.min(...over(y, 0, -0.070, 0.070, (h) => h[2] < -0.05)), `down the back at ${y}`).toBeGreaterThan(30);
    for (const side of [1, -1]) for (const y of [-0.01, -0.03]) expect(Math.min(...over(y, 2, -0.085, -0.030, (h) => h[0] * side > 0.03)), `beside the neck at ${y}`).toBeGreaterThan(30);
  });
  it('they fall: past the first bend no lock climbs, and none flies off the figure', () => {
    let up = 0, off = 0;
    points(0, bangs, (l, k, p) => {
      if (k > P / 3) up = Math.max(up, p[1] - L.pos[(l * P + k - 1) * 4 + 1]);
      off = Math.max(off, sdfUpper(Math.abs(p[0]), p[1], p[2]));
    });
    // (in the depth of a wave a lock may run level for a moment)
    expect(up).toBeLessThan(0.003);
    // (it stands off the sides of the head, 125 mm from the middle at the cheeks, and hangs down past the hollow of the neck: a hand's breadth from it, no more)
    expect(off).toBeLessThan(0.095);
  });
  it('they are over the crown, before the shoulders and down the back, and leave the face free', () => {
    let crown = -9, back = 9, front = 9, single = -9;
    points(0, L.n, (l, k, p, h) => {
      // (the locks, and the strands that lie over the parting; a few single hairs go over them in small arcs)
      if (Math.abs(h[0]) < 0.03 && Math.abs(h[2]) < 0.03) { if (l < loose || L.hairs[l * 4 + 3] < 0) crown = Math.max(crown, p[1]); else single = Math.max(single, p[1]); }
      if (p[2] < -0.05) back = Math.min(back, p[1]);
      if (p[2] > 0.03) front = Math.min(front, p[1]);
      // before the eyes, the nose and the mouth there is nothing
      if (h[2] > 0.05 && h[1] < 0.110 && h[1] > 0.01) expect(Math.abs(h[0]), `lock ${l} at ${h.map((v) => v.toFixed(3))}`).toBeGreaterThan(h[1] > 0.085 ? 0.043 : 0.038);
    });
    // (it rises from the parting and stands some 18 mm over the skull)
    expect(crown).toBeGreaterThan(UP.vertex + 0.014);
    expect(crown).toBeLessThan(UP.vertex + 0.023);
    expect(single).toBeGreaterThan(crown + 0.002);
    expect(single).toBeLessThan(crown + 0.010);
    expect(back).toBeLessThan(HAIR.backTip + 0.02);
    expect(back).toBeGreaterThan(HAIR.backTip - 0.02);
    expect(front).toBeLessThan(HAIR.frontTip + 0.02);
    expect(front).toBeGreaterThan(HAIR.frontTip - 0.02);
  });
  it('it is parted: from the forehead to the crown both sides grow up to the line, and none crosses it', () => {
    const N = 8, near = [new Array<number>(N).fill(0), new Array<number>(N).fill(0)];
    for (let l = 0; l < loose; l++) {
      const o = l * P * 4, z = (L.pos[o + 2] - HEAD.z0) / S, part = Math.floor(((HAIR.partFront - z) / (HAIR.partFront - HAIR.crown)) * N);
      if (z < HAIR.crown || z > HAIR.partFront) continue;
      // (the side a lock belongs to is the one it hangs on)
      let k = 1;
      while (k < P - 1 && L.out[(l * P + k) * 4 + 3] < 0.05) k++;
      // (and the line itself goes a little to the one side and the other)
      const line = HAIR.part + strays(z), x = L.pos[(l * P + k) * 4] / S - line, side = x > 0 ? 1 : -1, root = side * (L.pos[o] / S - line);
      // (by the crown some of the hair falls straight back)
      if (z > HAIR.crown + 0.025) expect(Math.abs(x), `lock ${l} leaves the parting`).toBeGreaterThan(0.010);
      expect(root, `lock ${l}`).toBeGreaterThan(-0.007);
      if (root < 0.006) near[side > 0 ? 0 : 1][part]++;
    }
    for (const side of near) for (const [i, n] of side.entries()) expect(n, `roots by the parting, part ${i}`).toBeGreaterThan(5);
  });
  it('the bangs open over the forehead, cover the ends of the brows, and stand out as a wing by the ears', () => {
    // a triangle of the forehead is bare, but for a few single hairs at its sides
    for (let y = 0.165; y > 0.115; y -= 0.005) {
      expect(across(bangs, loose, y)[0], `bangs at ${y}`).toBeGreaterThan(0.012 + 0.45 * (0.165 - y));
      expect(across(loose, L.n, y)[0], `single hairs at ${y}`).toBeGreaterThan(0.006);
    }
    // behind the hairline the hair rises as from the rest of the parting: 70 mm before the ears, where the scalp is 195 mm over the chin, it stands more than 10 mm over that, and the head is round from the side
    let crest = 0;
    points(bangs, loose, (_, __, ___, h) => { if (Math.abs(h[2] - 0.070) < 0.003 && Math.abs(h[0]) < 0.035) crest = Math.max(crest, h[1]); });
    expect(crest).toBeGreaterThan(0.205);
    expect(crest).toBeLessThan(0.220);
    // the edge of the veil runs past (28, 150) and (45, 128), and there lie some hundred locks behind it
    const edge = (y: number) => { const x = across(bangs, loose, y); expect(x.length).toBeGreaterThan(100); return x[Math.floor(x.length * 0.05)]; };
    expect(Math.abs(edge(0.150) - 0.030)).toBeLessThan(0.008);
    expect(Math.abs(edge(0.128) - 0.044)).toBeLessThan(0.008);
    // before the open forehead hangs none of the thick hair, only fine locks
    points(bangs, loose, (l, _, __, h) => { if (h[2] > 0.08 && h[1] < 0.165 && h[1] > 0.13 && Math.abs(h[0]) < 0.036) expect(L.hairs[l * 4 + 2], `lock ${l}`).toBeGreaterThanOrEqual(2); });
    // from the side the eye and the brow are free: the thick hair begins behind the end of the brow (64 mm before the ear), and what hangs further forward is thin
    points(bangs, loose, (l, _, __, h) => { if (h[2] > 0.068 && h[1] > 0.095 && h[1] < 0.122) expect(L.hairs[l * 4 + 2], `lock ${l}`).toBeGreaterThanOrEqual(2); });
    // the wing: it stands out furthest at the lobes of the ears, further than what hangs beneath, and turns in again below them
    // (measured by the twentieth lock from without: a few fine ones stray, and are to)
    const out = (from: number, to: number, lo: number, hi: number) => { const far = new Float64Array(L.n); points(from, to, (l, __, ___, h) => { if (h[1] > lo && h[1] < hi) far[l] = Math.max(far[l], Math.abs(h[0])); }); return far.sort()[L.n - 20]; };
    const wing = out(bangs, loose, 0.055, 0.080);
    expect(wing).toBeGreaterThan(0.118);
    expect(wing).toBeLessThan(0.134);
    expect(wing).toBeGreaterThan(out(0, bangs, 0.055, 0.080) + 0.002);
    expect(wing).toBeGreaterThan(out(bangs, loose, 0.105, 0.130) + 0.008);
    expect(wing).toBeGreaterThan(out(bangs, loose, 0, 0.025) + 0.003);
  });
  it('the ends of the bangs are spread: each turns out at its own height, part of them run on before the shoulder, and the two sides differ', () => {
    // (a wing whose locks all end within a finger's breadth is a roll of hair stuck to the head)
    const half = [1, -1].map((side) => {
      const ends: number[] = [];
      for (let l = bangs; l < loose; l++) { const o = (l * P + P - 1) * 4; if (L.pos[o] * side > 0.088 * S) ends.push((L.pos[o + 1] - HEAD.y0) / S); }
      const wing = ends.filter((y) => y > 0.005).sort((a, b) => a - b), at = (q: number) => wing[Math.floor(q * wing.length)];
      expect(wing.length, `side ${side}`).toBeGreaterThan(200);
      expect(at(0.9) - at(0.1), `side ${side}`).toBeGreaterThan(0.050);
      // (those that run on: as many as cover what lies behind the wing)
      expect(1 - wing.length / ends.length, `side ${side}`).toBeGreaterThan(0.08);
      expect(1 - wing.length / ends.length, `side ${side}`).toBeLessThan(0.35);
      return at(0.5);
    });
    expect(Math.abs(half[0] - half[1])).toBeGreaterThan(0.006);
  });
  it('the parting goes a little to the one side and the other, and is lit down to its line', () => {
    const line = Array.from({ length: 50 }, (_, i) => strays(HAIR.crown + 0.012 + (i / 49) * (HAIR.partFront - HAIR.crown - 0.026)));
    expect(Math.max(...line) - Math.min(...line)).toBeGreaterThan(0.002);
    for (const x of line) expect(Math.abs(x)).toBeLessThan(0.0025);
    // (of the light that is there, by the line and 40 mm beside it, over the front of the head: in the grid of the hair's density the two flanks of the groove run together, and it would be a black trench)
    const light = (near: number, far: number) => { let lamp = 0, sky = 0, n = 0; points(0, loose, (l, k, _, h) => { const off = Math.abs(h[0] - HAIR.part - strays(h[2])), o = (l * P + k) * 4; if (h[1] > 0.180 && h[2] > 0 && h[2] < 0.075 && off > near && off < far && L.hairs[l * 4 + 2] === 0) { lamp += L.light[o]; sky += L.pos[o + 3]; n++; } }); return { lamp: lamp / n, sky: sky / n, n }; };
    const by = light(0, 0.006), beside = light(0.035, 0.045);
    expect(Math.min(by.n, beside.n)).toBeGreaterThan(300);
    expect(by.sky / beside.sky, JSON.stringify({ by, beside })).toBeGreaterThan(0.7);
    expect(by.lamp / beside.lamp, JSON.stringify({ by, beside })).toBeGreaterThan(0.7);
  });
  it('it is long to its ends: a quarter of what hangs before the shoulders comes down over the chest, a quarter of what hangs behind nearly to the waist, and the light goes with it', () => {
    const ends: { front: number[]; back: number[] } = { front: [], back: [] };
    for (let l = 0; l < bangs; l++) { const o = (l * P + P - 1) * 4; (L.pos[o + 2] > HEAD.z0 ? ends.front : ends.back).push((L.pos[o + 1] - HEAD.y0) / S); }
    for (const e of [ends.front, ends.back]) e.sort((a, b) => a - b);
    expect(ends.front[Math.floor(ends.front.length / 4)]).toBeLessThan(-0.280);
    expect(ends.back[Math.floor(ends.back.length / 4)]).toBeLessThan(-0.340);
    // (how open what lies on the outside is to the room, over the shoulder blades and in the last hand's breadth)
    const open = (lo: number, hi: number) => { let sum = 0, n = 0; points(0, bangs, (l, k, _, h) => { if (L.hairs[l * 4 + 2] === 0 && h[2] < 0 && h[1] > lo && h[1] < hi) { sum += L.pos[(l * P + k) * 4 + 3]; n++; } }); return sum / n; };
    expect(open(-0.482, -0.382) / open(-0.160, -0.060)).toBeGreaterThan(0.9);
  });
  it('before the chest it hangs in layers, one lock over the other, and is not laid down flat on the cloth', () => {
    // (seen from the front, in cells of 4 mm between the shoulder and the waist: how deep the foremost thirty hairs lie. Within 2 mm all the layers run through one another, and what one sees is a hatch of single hairs)
    for (const side of [1, -1]) {
      const cells = new Map<number, { z: number; hairs: number }[]>();
      points(0, bangs, (l, _, __, h) => {
        const i = Math.floor((h[0] * side - 0.085) / 0.004), j = Math.floor((h[1] + 0.200) / 0.004);
        if (i < 0 || i >= 10 || j < 0 || j >= 35 || h[2] < 0) return;
        const c = cells.get(j * 10 + i) ?? [];
        c.push({ z: h[2], hairs: L.hairs[l * 4] });
        cells.set(j * 10 + i, c);
      });
      const deep = [...cells.values()].filter((c) => c.length > 2).map((c) => {
        c.sort((p, q) => q.z - p.z);
        let hairs = 0, last = c[0].z;
        for (const e of c) { last = e.z; hairs += e.hairs; if (hairs > 30) break; }
        return c[0].z - last;
      }).sort((p, q) => p - q);
      expect(deep.length, `side ${side}`).toBeGreaterThan(200);
      expect(deep[deep.length >> 1], `side ${side}`).toBeGreaterThan(0.005);
    }
  });
  it('they keep the light from the collar beside and behind the neck, and leave it on the middle of it and on the chest', () => {
    const top = new Top(rig);
    top.under(hair.veil);
    const { rest: p } = top.sk, { aOpen, aBand } = top.mesh.geometry.attributes, seen = { side: 0, middle: 0, chest: 0 };
    for (let v = 0, o = 0; v < top.sk.n; v++, o += 3) {
      const lit = aOpen.getY(v), round = Math.abs(Math.atan2(p[o], p[o + 2] + 0.02));
      if (aBand.getX(v) > -0.5 && Math.abs(p[o]) < 0.2) {
        if (round > 0.9 && round < 1.6) { seen.side++; expect(lit, `collar at the side, ${v}`).toBeLessThan(0.1); }
        if (round < 0.09) { seen.middle++; expect(lit, `collar in the middle, ${v}`).toBeGreaterThan(0.95); }
      } else if (p[o + 1] < UP.axilla) { seen.chest++; expect(lit).toBe(1); }
    }
    expect(Math.min(seen.side, seen.middle, seen.chest)).toBeGreaterThan(30);
  });
  it('of the single hairs only the fine ones have their root where they begin; whatever comes out of the mass comes out of it softly, short or long', () => {
    let rooted = 0, short = 0;
    for (const m of hair.mesh.children) {
      const { aHair, aMore } = (m as THREE.Mesh).geometry.attributes;
      if (aHair) for (let i = 0; i < aHair.count; i++) {
        const l = aHair.getX(i);
        if (l < loose) continue;
        const comes = L.hairs[l * 4 + 3] < 0;
        if (aMore.getX(i) > 0) { if (comes && L.out[(l * P + P - 1) * 4 + 3] < 0.08) short++; continue; }
        rooted++;
        // (no more than three together, or they stand there as a tuft that is cut off)
        expect(comes, `lock ${l}`).toBe(false);
        expect(L.hairs[l * 4], `lock ${l}`).toBeLessThanOrEqual(3);
      }
    }
    expect(rooted).toBeGreaterThan(1000);
    expect(short).toBeGreaterThan(500);
  });
  it('its shaders give every smoothstep its edges in order', () => {
    // (what stands in them as a measure of the head is a number only here: glsl.ts)
    let looked = 0;
    hair.mesh.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
      if (m?.isShaderMaterial) { looked++; expect(turned(m.vertexShader + m.fragmentShader)).toEqual([]); }
    });
    expect(looked).toBeGreaterThan(8);
  });
  it('what is drawn softly is drawn in one order from every side: the dark locks under the rest, the loose hair, the ends of the mass', () => {
    /** which of them a mesh holds, by its first hair and by which part of it is drawn */
    const order = (kind: 'dark' | 'loose' | 'ends') => hair.mesh.children.map((c) => c as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).filter((m) => m.geometry.attributes.aHair && m.material.transparent && m.geometry.attributes.aHair.count > 0)
      .filter((m) => { const l = m.geometry.attributes.aHair.getX(0), dark = l >= loose && L.hairs[l * 4 + 3] < 0 && L.hairs[l * 4 + 2] < 2.15; return kind === (m.geometry.attributes.position.getX(0) > 0 ? 'ends' : dark ? 'dark' : 'loose'); }).map((m) => m.renderOrder);
    const [dark, fine, ends] = [order('dark'), order('loose'), order('ends')];
    expect([dark.length, fine.length, ends.length]).toEqual([1, 4, 3]);
    expect(Math.max(...dark)).toBeLessThan(Math.min(...fine));
    expect(Math.max(...fine)).toBeLessThan(Math.min(...ends));
  });
  it('they frame the face: loose hair over the temples and before the ears, open at its ends, and nearer to the face on her left', () => {
    /** how far from the middle the hairs before the ear (12 mm and more) are where they cross a height, each hair of a lock by itself, sorted */
    const frame = (y: number, side: number): number[] => {
      const x: number[] = [];
      let was = [0, 9, 0];
      points(bangs, L.n, (l, k, _, h) => {
        if (k > 0 && (h[1] - y) * (was[1] - y) <= 0 && h[1] !== was[1]) {
          const t = (y - was[1]) / (h[1] - was[1]), at = side * (was[0] + (h[0] - was[0]) * t);
          if (at > 0.044 && was[2] + (h[2] - was[2]) * t > 0.012) for (let i = 0; i < L.hairs[l * 4]; i++) x.push(at);
        }
        was = h;
      });
      return x.sort((a, b) => a - b);
    };
    const within = (y: number, side: number, far: number) => frame(y, side).filter((x) => x < far).length;
    for (const side of [1, -1]) {
      // the outer edge of the face is some 70 mm from the middle: over the temple and beside the cheekbone it lies behind hair, and further down behind less and less, down to a few single ones by the lobe of the ear
      const [temple, bone, cheek, low] = [0.108, 0.096, 0.084, 0.060].map((y) => within(y, side, 0.072));
      expect(temple, `temple, side ${side}`).toBeGreaterThan(650);
      expect(bone, `beside the cheekbone, side ${side}`).toBeGreaterThan(250);
      expect(cheek, `beside the cheek, side ${side}`).toBeGreaterThan(160);
      expect(cheek).toBeLessThan(bone);
      expect(low).toBeLessThan(0.75 * cheek);
    }
    // the two sides are not alike: on her left as much hair as on her right hangs some millimetres nearer
    const edge = (y: number, side: number) => frame(y, side)[60];
    for (const y of [0.108, 0.096]) expect(edge(y, -1) - edge(y, 1), `at ${y}`).toBeGreaterThan(0.001);
  });
  it('single strands stand off the forehead before the bangs, and the parting ends under one dome', () => {
    // in profile there is air between the forehead (95 mm before the ears) and the strands before it: they arch 104 to 118 mm before the ears
    for (const side of [1, -1]) {
      let before = 0, far = 0;
      for (let l = loose; l < L.n; l++) {
        let most = 0;
        for (let k = 0; k < P; k++) { const o = (l * P + k) * 4, y = (L.pos[o + 1] - HEAD.y0) / S; if (L.pos[o] * side > 0.020 * S && y > 0.140 && y < 0.175) most = Math.max(most, (L.pos[o + 2] - HEAD.z0) / S); }
        if (most > 0.104) before++;
        far = Math.max(far, most);
      }
      expect(before, `side ${side}`).toBeGreaterThan(4);
      expect(far).toBeLessThan(0.118);
    }
    // over the crown the top line has one small break where the hair parts, no notch: every 4 mm across it is nearly as high as at its highest
    const top = new Array<number>(9).fill(0);
    // (not counting the single hairs that rise off it)
    points(0, L.n, (l, _, __, h) => { const i = Math.round(h[0] / 0.004) + 4; if ((l < loose || L.hairs[l * 4 + 3] < 0) && i >= 0 && i < 9 && h[2] > -0.050 && h[2] < 0.025) top[i] = Math.max(top[i], h[1]); });
    expect(Math.max(...top) - Math.min(...top), top.map((y) => y.toFixed(4)).join(' ')).toBeLessThan(0.0055);
  });
  it('its mass is a whole mesh, clear of the skin and out of the face', () => {
    expect(hair.n).toBeGreaterThan(3000);
    // (it is in the tree the rays walk, which is fitted anew whenever the figure moves)
    expect(hair.n).toBeLessThan(9000);
    for (let i = 0; i < hair.n * 3; i++) expect(Number.isFinite(hair.pos[i])).toBe(true);
    for (let i = 0; i < hair.indices.length; i++) expect(hair.indices[i]).toBeLessThan(hair.n);
    let nearest = 1;
    for (let v = 0; v < hair.n; v++) {
      nearest = Math.min(nearest, sdfUpper(Math.abs(rest[v * 3]), rest[v * 3 + 1], rest[v * 3 + 2]));
      // (its shadow falls beside the face and the open forehead, not on them)
      const h = [Math.abs(rest[v * 3]) / S, (rest[v * 3 + 1] - HEAD.y0) / S, (rest[v * 3 + 2] - HEAD.z0) / S];
      if (h[2] > 0.06 && h[1] > 0 && h[1] < 0.155) expect(h[0], `${h.map((x) => x.toFixed(3))}`).toBeGreaterThan(0.028);
    }
    // (a chord of its wide cells dips into the round of the skin a little)
    expect(nearest).toBeGreaterThan(-0.004);
  });
  it('what hangs is free to swing; what is on the head is not, and goes with it', () => {
    expect(hairFree(UP.vertex)).toBe(0);
    expect(hairFree(HAIR.backTip)).toBeCloseTo(1, 5);
    expect(hairOnHead(UP.vertex)).toBe(1);
    expect(hairOnHead(HAIR.backTip)).toBe(0);
  });
  it('rests where it was made', () => {
    expect(hair.update(rig, 0, false)).toBe(false);
    let worst = 0;
    for (let i = 0; i < hair.n * 3; i++) worst = Math.max(worst, Math.abs(hair.pos[i] - rest[i]));
    expect(worst).toBeLessThan(1e-6);
    expect(hair.busy).toBe(false);
  });
  it('goes with the head above and with the back below when the figure leans', () => {
    skel.pelvis.roll = 0.12;
    skel.update();
    rig.update(skel);
    expect(hair.update(rig, 0, false)).toBe(true);
    const moved = (v: number, bone: number) => {
      const R = rig.R, T = rig.T, a = bone * 9, x = rest[v * 3], y = rest[v * 3 + 1], z = rest[v * 3 + 2];
      return Math.hypot(
        R[a] * x + R[a + 1] * y + R[a + 2] * z + T[bone * 3] - hair.pos[v * 3],
        R[a + 3] * x + R[a + 4] * y + R[a + 5] * z + T[bone * 3 + 1] - hair.pos[v * 3 + 1],
        R[a + 6] * x + R[a + 7] * y + R[a + 8] * z + T[bone * 3 + 2] - hair.pos[v * 3 + 2]);
    };
    let head = 0, back = 0, nHead = 0, nBack = 0;
    for (let v = 0; v < hair.n; v++) {
      const y = rest[v * 3 + 1];
      if (y > UP.chin + 0.02) { head = Math.max(head, moved(v, UB.HEAD)); nHead++; }
      if (y < UP.neckSide - 0.06) { back = Math.max(back, moved(v, UB.CHEST)); nBack++; }
    }
    expect(nHead).toBeGreaterThan(500);
    expect(nBack).toBeGreaterThan(500);
    expect(head).toBeLessThan(1e-5);
    expect(back).toBeLessThan(1e-5);
  });
  // (what the hairs themselves are drawn with, one set of values for all of them; `hair.pos` is only the mass that casts their shadow)
  const drawn = () => (hair.mesh.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material.uniforms;
  const swung = (name: string): number[] => (drawn()[name].value as THREE.Vector4).toArray();
  it('its pictures are no larger than any card takes, and hold every point of every lock where the shader looks for it', () => {
    // (WebGL 2 promises 2048; Chrome on Android gives 4096 and no more)
    for (const [name, u] of Object.entries(drawn())) {
      const t = u.value as THREE.DataTexture;
      if (t?.isTexture) expect(Math.max(t.image.width, t.image.height), name).toBeLessThanOrEqual(2048);
    }
    const code = (hair.mesh.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material.vertexShader;
    const [, rows, points, again] = /ivec2 first = ivec2\(\(lock \/ (\d+)\) \* (\d+), lock % (\d+)\);/.exec(code)!.map(Number);
    expect(again).toBe(rows);
    expect(points).toBe(P);
    for (const [name, data] of [['uLock', L.pos], ['uOut', L.out]] as const) {
      const { data: held, width } = (drawn()[name].value as THREE.DataTexture).image as unknown as { data: Float32Array; width: number };
      let wrong = 0;
      for (let l = 0; l < L.n; l++) for (let k = 0; k < P; k++) for (let c = 0; c < 4; c++) {
        if (held[((l % rows) * width + Math.floor(l / rows) * points + k) * 4 + c] !== data[(l * P + k) * 4 + c]) wrong++;
      }
      expect(wrong, name).toBe(0);
    }
    expect(code.match(/texelFetch\(u(Lock|Out), first \+ ivec2\(/g)!.length).toBe(code.match(/texelFetch\(u(Lock|Out),/g)!.length);
  });
  it('what it is lit by as one round is the way its locks run there, and the light that gets to them', () => {
    const picture = (name: string) => (drawn()[name].value as THREE.Data3DTexture).image as unknown as { data: Uint8Array; width: number; height: number; depth: number }, way = picture('uWay'), reach = picture('uReach'), lamps = towardLamps();
    for (const p of [way, reach]) expect([p.width, p.height, p.depth]).toEqual(BOXES);
    let along = 0, n = 0;
    const lit = lamps.map(() => ({ to: 0, away: 0, nTo: 0, nAway: 0 }));
    points(0, bangs, (l, k, p) => {
      if (k < 4 || k > P - 2 || L.hairs[l * 4 + 2] !== 0) return;
      const o = (l * P + k) * 4, c = p.map((v, a) => Math.floor((v - CORNER[a]) / BOX)), at = (c[0] + BOXES[0] * (c[1] + BOXES[1] * c[2])) * 4, T = [0, 1, 2].map((a) => L.pos[o + 4 + a] - L.pos[o - 4 + a]);
      // (no lock lies outside of the boxes)
      if (c.some((v, a) => v < 0 || v >= BOXES[a])) throw new Error(`a lock outside of them, at ${p}`);
      along += [0, 1, 2].reduce((sum, a) => sum + T[a] * (way.data[at + a] / 127.5 - 1), 0) / Math.hypot(...T); n++;
      lamps.forEach((d, i) => {
        const by = L.out[o] * d[0] + L.out[o + 1] * d[1] + L.out[o + 2] * d[2];
        if (by > 0.7) { lit[i].to += reach.data[at + i] / 255; lit[i].nTo++; } else if (by < -0.3) { lit[i].away += reach.data[at + i] / 255; lit[i].nAway++; }
      });
    });
    expect(along / n).toBeGreaterThan(0.8);
    for (const [i, { to, away, nTo, nAway }] of lit.entries()) {
      expect(to / nTo, `lamp ${i}`).toBeGreaterThan(0.2);
      expect(away / nAway, `lamp ${i}`).toBeLessThan(0.25 * (to / nTo));
    }
  });
  it('swings behind a head that moves, no further than hair does, and comes to rest', () => {
    /** how far the hairs drawn are from going with a bone */
    const off = (name: string, bone: number) => {
      const e = (drawn()[name].value as THREE.Matrix4).elements, r = [0, 1, 2];
      return Math.max(...r.map((k) => Math.abs(e[12 + k] - rig.T[bone * 3 + k])), ...r.flatMap((k) => r.map((c) => Math.abs(e[c * 4 + k] - rig.R[bone * 9 + k * 3 + c]))));
    };
    // the figure straightens up again in a tenth of a second: the hair stays behind
    const from = rig.o[UB.HEAD * 3];
    hair.step(rig, 1 / 60);
    for (let k = 0; k < 6; k++) {
      skel.pelvis.roll = 0.12 * (1 - (k + 1) / 6);
      skel.update();
      rig.update(skel);
      hair.step(rig, 1 / 60);
      hair.update(rig, 1 / 60, false);
      expect(Math.max(off('uHead', UB.HEAD), off('uChest', UB.CHEST))).toBeLessThan(1e-6);
    }
    const way = Math.sign(rig.o[UB.HEAD * 3] - from);
    for (const v of [...swung('uSwayX'), ...swung('uLateX')]) expect(v * way).toBeLessThan(-0.0005);
    expect(hair.busy).toBe(true);
    let far = 0, ends = 0, steps = 0;
    while (hair.busy && steps < 1200) {
      hair.step(rig, 1 / 60);
      hair.update(rig, 1 / 60, false);
      for (let v = 0; v < hair.n; v += 97) far = Math.max(far, Math.hypot(hair.pos[v * 3] - rest[v * 3], hair.pos[v * 3 + 2] - rest[v * 3 + 2]));
      ends = Math.max(ends, ...swung('uLateX').map(Math.abs));
      steps++;
    }
    for (const v of [far, ends]) { expect(v).toBeGreaterThan(0.002); expect(v).toBeLessThan(0.05); }
    expect(hair.busy).toBe(false);
    expect(steps).toBeLessThan(600);
    let worst = 0;
    for (let i = 0; i < hair.n * 3; i++) worst = Math.max(worst, Math.abs(hair.pos[i] - rest[i]));
    expect(worst).toBeLessThan(1e-5);
    expect(Math.max(...['uSwayX', 'uSwayZ', 'uLateX', 'uLateZ'].flatMap(swung).map(Math.abs))).toBe(0);
  });
  it('swings as far on a display of 144 pictures a second as on one of sixty', () => {
    // (the head goes 15 mm to either side, once a second; it does so in steps of a sixtieth of a second, whatever the display shows)
    const h = UB.HEAD * 3, from = rig.o[h], STEP = 1 / 60;
    const ends = (hz: number) => {
      let t = 0, left = 0, far = 0;
      for (let i = 0; i < 3 * hz; i++) {
        for (left += 1 / hz; left > STEP - 1e-9; left -= STEP) { t += STEP; rig.o[h] = from + 0.015 * Math.sin(2 * Math.PI * t); hair.step(rig, STEP); }
        hair.update(rig, 1 / hz, false);
        far = Math.max(far, ...swung('uLateX').map(Math.abs));
      }
      rig.o[h] = from;
      for (let i = 0; i < 1200 && hair.busy; i++) { hair.step(rig, STEP); hair.update(rig, STEP, false); }
      expect(hair.busy).toBe(false);
      return far;
    };
    const as = ends(60);
    expect(as).toBeGreaterThan(0.008);
    for (const hz of [30, 90, 144, 240]) expect(ends(hz) / as, `${hz}`).toBeGreaterThan(0.97);
    for (const hz of [30, 90, 144, 240]) expect(ends(hz) / as, `${hz}`).toBeLessThan(1.03);
  });
});
