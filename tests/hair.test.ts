// Holds the hair to what it is meant to be, in the hairstyle with bangs (the first that was made;
// hairdos.test.ts holds the others, and what all of them have in common): every lock grows from the
// scalp and hangs down, clear of skin and cloth, over the crown, before the shoulders and down the
// back, the face free. It is parted in the middle; the bangs leave a triangle of the forehead open,
// sweep over the temples and stand out as a wing at the height of the ears. The mass that stands for
// it in the light is a whole mesh, goes with the head above and the chest below, and comes to rest.
// (It was drawn on the figure before her shoulders and neck were made over, and while she wore a top
// that covered her shoulders: on the dress, which leaves them bare, it lies on her skin there. A few of
// its numbers are by a twentieth or so off what they were held to then, and are held to what they are
// now: each says so.)

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SLIM, UP } from '../src/body/figure';
import { HAIR, LOCK_POINTS, hairFree, hairOnHead, hairline, makeHair, strays, veilAt } from '../src/body/hairStrands';
import { HAIRDOS } from '../src/body/hairdos';
import { HEAD } from '../src/body/headShape';
import { sdRoundCone } from '../src/body/shapeKit';
import { Skeleton } from '../src/body/skeleton';
import { ARM_BONES, Skinned, UB, UpperRig, withBones } from '../src/body/upperBody';
import { TOP, belowEdge, skinPart, topNet, underNet } from '../src/body/upperMesh';
import { sdfUpper } from '../src/body/upperShape';
import { Eyes } from '../src/render/eyes';
import { LIT } from '../src/render/faceSkin';
import { BOX, BOXES, CORNER, HeadHair, LIGHTS, downTo } from '../src/render/headHair';
import { FACE_LIGHT, LAMP_AT, LAMP_TO, towardLamps } from '../src/render/lamps';
import { Top } from '../src/render/topMaterial';
import { turned, untold } from './glsl';

const S = HEAD.s;
/** as the shaders have it */
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, blend = (a: number, b: number, t: number) => a + (b - a) * t;
/** what the hair is drawn with, one mesh for each kind of it */
const drawnWith = (hair: HeadHair) => hair.mesh.children.filter((m): m is THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> => m instanceof THREE.Mesh && m.geometry.hasAttribute('aLit0'));

describe('hair', () => {
  const skel = new Skeleton();
  const rig = new UpperRig(skel);
  const hair = new HeadHair(rig, Object.values(LAMP_AT).map((at) => { const l = new THREE.DirectionalLight(); l.position.set(...at); l.target.position.set(...LAMP_TO); return l; }), makeHair(towardLamps(), FACE_LIGHT, HAIRDOS.curtain));
  const rest = new Float32Array(hair.pos);
  const L = hair.locks, P = LOCK_POINTS, meshes = drawnWith(hair);
  // (first the locks of the mass, then those of the bangs, last the single hairs)
  const bangs = L.n - L.loose - L.bangs, loose = L.n - L.loose;
  /**
   * The hairs of each lock as they are drawn: the place of each in it (across, out), how thick it is, how far along the lock it runs (0..1), and
   * `left`, how much of its breadth is left at so much of its own length and how much of what lies behind it it hides there (both 0..1). Read off the
   * shader: a lock reaches further than its hairs do, and toward their ends these are no more than a veil.
   */
  const strands: { across: number; out: number; thick: number; whole: number; left: (t: number) => [number, number] }[][] = Array.from({ length: L.n }, () => []);
  {
    const glsl = meshes[0].material.vertexShader, read = (what: RegExp, ...takes: string[]) => { const f = new Function('smoothstep', 'mix', ...takes, `return ${what.exec(glsl)![1]};`); return (...v: unknown[]): number => f(smooth, blend, ...v); };
    const h1 = read(/float h1\(float n\) { return fract\((sin\([^;]+)\); }/, 'n', 'sin'), whole = read(/whole = (single && [^;]+);/, 'single', 'aMore', 'bangs', 'whole');
    const breadth = read(/float wide = [\d.]+ \* aMore\.y \* \((single \? [^;]+)\);/, 'single', 'aMore', 't'), hides = read(/\(1\.0 - alone\) \* \((1\.0 - smoothstep\(single \? [^;]*, t\))\)\);/, 'single', 't');
    const alone = read(/float alone = (max\([^;]+\)) \* \(leaves/, 'single', 'aMore', 'max');
    for (const { geometry: g } of meshes) {
      const at = g.getAttribute('aHair'), more = g.getAttribute('aMore');
      // (the hairs with soft edges only: of each that is drawn from its root there is one)
      if (g.getAttribute('position').getX(0) === 0) for (let i = 0; i < at.count; i++) {
        const l = at.getX(i), single = l >= loose, aMore = { z: more.getZ(i) }, by = h1(at.getW(i), Math.sin);
        strands[l].push({ across: at.getY(i), out: at.getZ(i), thick: more.getY(i), whole: whole(single, aMore, !single && l >= bangs, by - Math.floor(by)), left: (t) => [breadth(single, aMore, t), (1 - alone(single, aMore, Math.max)) * hides(single, t)] });
      }
    }
  }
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
      // (long hair is cut in layers: the shortest of it ends below the ear, or grows behind it and lies on the shoulder under the place where the rest parts; the longest goes from the parting over the back of the head to the waist, 480 mm under the chin; the bangs are shorter, some 360 mm at the most, those that run on before the shoulder; the single hairs are anything from the down of the hairline to a wisp that starts at the ear and falls over the shoulder)
      expect(long, `lock ${l}`).toBeGreaterThan(l < bangs ? 0.08 : 0.005);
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
    // (it is known in a box of cells; the skin that goes out of that has all of the light. The shoulders are bare, and of the skin that
    // always shows; the arms are of the skin under the dress)
    const w = hair.veil, skins = [new Skinned(withBones(skinPart('chest'))), new Skinned(underNet())];
    let out = 0, most = 0, shade = 0, step = 0, arm = 0;
    for (const m of skins) {
      const { rest: r, pos: p, indices, n } = m;
      m.skin(new UpperRig(new Skeleton()), true);
      const inside = Uint8Array.from({ length: n }, (_, v) => +[0, 1, 2].every((k) => { const c = (p[v * 3 + k] - w.o[k]) / w.cell; return c >= 0 && Math.floor(c) < w.n[k] - 1; }));
      for (let t = 0; t < indices.length; t += 3) for (let e = 0; e < 3; e++) {
        const a = indices[t + e] * 3, b = indices[t + ((e + 1) % 3)], u = Math.min(1, (r[a + 1] - LIT[0]) / (LIT[1] - LIT[0]));
        // (as far as the skin there has this light)
        if (u > 0 && inside[a / 3] && !inside[b]) { out++; most = Math.max(most, (1 - veilAt(w, p[a], p[a + 1], p[a + 2])) * u * u * (3 - 2 * u)); }
      }
      for (let v = 0; v < n; v++) if (r[v * 3 + 1] > LIT[1]) shade = Math.max(shade, 1 - veilAt(w, p[v * 3], p[v * 3 + 1], p[v * 3 + 2]));
      // (nor has it a hole on an arm, which let down passes where the figure at rest holds it out, deep in that)
      const lit = (v: number) => { const u = Math.min(1, Math.max(0, (r[v * 3 + 1] - LIT[0]) / (LIT[1] - LIT[0]))), [x, y, z] = [0, 1, 2].map((k) => p[v * 3 + k] + 0.002 * m.nrm[v * 3 + k]); return 1 - u * u * (3 - 2 * u) * (1 - veilAt(w, x, y, z)); };
      for (let t = 0; t < indices.length; t += 3) for (let e = 0; e < 3; e++) {
        const a = indices[t + e], b = indices[t + ((e + 1) % 3)];
        if (Math.abs(p[a * 3]) < 0.17 || p[a * 3 + 1] > 1.30) continue;
        arm = Math.max(arm, 1 - lit(a));
        step = Math.max(step, Math.abs(lit(a) - lit(b)) * 0.004 / Math.max(0.004, Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2])));
      }
    }
    expect(out).toBeGreaterThan(100);
    expect(shade).toBeGreaterThan(0.9);
    expect(most, `at ${out} edges`).toBeLessThan(0.1);
    expect(arm).toBeGreaterThan(0.3);
    expect(step).toBeLessThan(0.12);
  });
  it('every one of them is a smooth curve: neither the waves nor what pushes it out of skin and cloth leaves a corner', () => {
    // (Between two of its points a hair is drawn as one or two straight pieces: a lock that turns by 30 to 40 degrees at one of them is seen as bent wire. It bends most by the parting and over the back of the ear.)
    let most = 0, single = 0;
    const each: number[] = [];
    for (let l = 0; l < L.n; l++) {
      let turn = 0, was = [0, 0, 0];
      for (let k = 1; k < P; k++) {
        const o = (l * P + k) * 4, d = [0, 1, 2].map((c) => L.pos[o + c] - L.pos[o - 4 + c]), long = Math.hypot(...d), way = d.map((v) => v / (long || 1));
        if (k > 1 && long > 1e-5) turn = Math.max(turn, Math.acos(Math.min(1, way[0] * was[0] + way[1] * was[1] + way[2] * was[2])) * (180 / Math.PI));
        was = way;
      }
      if (l < loose) most = Math.max(most, turn); else single = Math.max(single, turn);
      if (l < bangs) each.push(turn);
    }
    each.sort((a, b) => a - b);
    // (27.4 degrees over the back of her left ear, now that the hair lies on her bare shoulders below: laid on a top that covered them it turned by 25.2 there)
    expect(most).toBeLessThan(28);
    // (of the single hairs one turns by 31 degrees, over a piece of little more than a millimetre)
    expect(single).toBeLessThan(33);
    // (of the long hair half of the locks nowhere turn by more than a tenth of a right angle, and one in twenty by a sixth)
    expect(each[each.length >> 1]).toBeLessThan(10);
    expect(each[Math.floor(0.95 * each.length)]).toBeLessThan(17);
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
  it('they lie on what is under them as it is drawn with the arms let down: on the dress where that covers her, on her skin above its edge', () => {
    // (at rest the figure holds its arms out; with them down the cloth stands up to 5 mm further out before the shoulders, and the hair does not follow it there)
    const top = new Skinned(topNet()), skin = new Skinned(withBones(skinPart('chest'))), H = 0.008, cells = new Map<number, number[]>();
    const cell = (x: number) => Math.floor(x / H) + 500, key = (i: number, j: number, k: number) => (i * 1000 + j) * 1000 + k;
    // (of the skin what shows: that above the upper edge of the dress, and the little the round of that edge stands over)
    const under = [top, skin].map((m, which) => { m.skin(rig, true); return { m, shows: (v: number) => which === 0 || belowEdge(m.rest[v * 3], m.rest[v * 3 + 1], m.rest[v * 3 + 2]) < 0.004 }; });
    under.forEach(({ m, shows }, which) => {
      for (let v = 0; v < m.n; v++) if (shows(v)) { const at = key(cell(m.pos[v * 3]), cell(m.pos[v * 3 + 1]), cell(m.pos[v * 3 + 2])), there = cells.get(at); if (there) there.push(which, v); else cells.set(at, [which, v]); }
    });
    const lie = [0, 0], inside = [0, 0];
    points(0, loose, (_, k, p, h) => {
      if (k < 3 || h[1] > -0.02) return;
      const [a, b, c] = p.map(cell);
      let near = H * H, off = 1, on = 0;
      for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) for (let m = c - 1; m <= c + 1; m++) for (let there = cells.get(key(i, j, m)) ?? [], e = 0; e < there.length; e += 2) {
        const of = under[there[e]].m, v = there[e + 1], d = [0, 1, 2].map((x) => p[x] - of.pos[v * 3 + x]), q = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
        if (q < near) { near = q; on = there[e]; off = d[0] * of.nrm[v * 3] + d[1] * of.nrm[v * 3 + 1] + d[2] * of.nrm[v * 3 + 2]; }
      }
      if (off < H) lie[on]++;
      if (off < -0.0003) inside[on]++;
    });
    // (about as much of it on the cloth as on her shoulders and her neck: 4,600 and 4,800 points)
    expect(lie[0]).toBeGreaterThan(4000); expect(lie[1]).toBeGreaterThan(4000);
    expect(inside).toEqual([0, 0]);
  });
  it('they leave the upper arms room as those hang when she stands', () => {
    for (const s of [0, 1]) {
      const at = (b: number) => Array.from(rig.o.subarray(b * 3, b * 3 + 3)) as [number, number, number], a = at(UB.UPPER + s * ARM_BONES), b = at(UB.FORE + s * ARM_BONES);
      let beside = 0, inside = 0;
      points(0, loose, (_, __, p) => { const d = sdRoundCone(p[0], p[1], p[2], a, b, 0.0435 * SLIM, 0.0370 * SLIM); if (d < 0.03) beside++; if (d < 0) inside++; });
      // (enough of it comes within 30 mm of them for that to say something)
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
    // (on the ridge of the shoulder it lies three times as deep: what hangs before and behind parts there, with the light cloth and the neck in the gap)
    // (on the shoulders as they are now, what hangs behind begins at -50 on her left, with 98 hairs to the first 5 mm of it, and at -60
    // on her right, with 233: in a picture from that side the neck is as well hidden as from the other)
    for (const [side, front] of [[1, -0.050], [-1, -0.060]]) expect(Math.min(...over(-0.05, 2, -0.085, front, (h) => h[0] * side > 0.03)), `on the shoulder, side ${side}`).toBeGreaterThan(95);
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
      // (the locks, and the strands that lie over the parting; a few single hairs go over them in small arcs: how high, a test of its own asks below)
      if (Math.abs(h[0]) < 0.03 && Math.abs(h[2]) < 0.03) { if (l < loose || L.hairs[l * 4 + 3] < 0) crown = Math.max(crown, p[1]); else single = Math.max(single, p[1]); }
      if (p[2] < -0.05) back = Math.min(back, p[1]);
      if (p[2] > 0.03) front = Math.min(front, p[1]);
      // before the eyes, the nose and the mouth there is nothing
      if (h[2] > 0.05 && h[1] < 0.110 && h[1] > 0.01) expect(Math.abs(h[0]), `lock ${l} at ${h.map((v) => v.toFixed(3))}`).toBeGreaterThan(h[1] > 0.085 ? 0.043 : 0.038);
    });
    // (it rises from the parting and stands some 16 mm over the skull)
    expect(crown).toBeGreaterThan(UP.vertex + 0.014);
    expect(crown).toBeLessThan(UP.vertex + 0.023);
    expect(single).toBeGreaterThan(crown - 0.004);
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
  it('and few of the fine and the single hairs cross the opening of the ear', () => {
    // (there were some 200 on either side, one beside the other: they lay over it like wires. It is seen from beside her, 4 mm behind the middle of it to 8 before that, 82 to 92 mm over the chin.)
    const over = [0, 0];
    for (let l = 0; l < L.n; l++) {
      if (L.hairs[l * 4 + 2] < 1.5) continue;
      let was: number[] | undefined, crosses = false;
      points(l, l + 1, (_, __, ___, h) => {
        for (let t = 0; was && t < 1; t += 0.25) { const [x, y, z] = h.map((v, i) => was![i] + (v - was![i]) * t); crosses ||= Math.abs(x) > 0.060 && z > -0.004 && z < 0.008 && y > 0.082 && y < 0.092; }
        was = h;
      });
      if (crosses) over[L.pos[(l * P + P - 1) * 4] > 0 ? 0 : 1] += L.hairs[l * 4];
    }
    for (const n of over) expect(n).toBeLessThan(60);
  });
  it('from the side the bangs have no brim over the temple, where they thin out toward their lower edge, and no comb before the ear, over which they sweep back, closed', () => {
    /** how many hairs deep the bangs lie, seen from the side, over each 4 mm of the vertical line so far before the ear: from 60 mm over the chin up */
    const deep = (side: number, z: number): number[] => {
      const n = new Array<number>(24).fill(0);
      let was = [0, 0, 9];
      points(bangs, loose, (l, k, _, h) => {
        if (k > 0 && (h[2] - z) * (was[2] - z) <= 0 && h[2] !== was[2] && h[0] * side > 0.040) {
          const t = (z - was[2]) / (h[2] - was[2]), at = was[1] + (h[1] - was[1]) * t, slant = Math.hypot(h[1] - was[1], h[2] - was[2]) / Math.abs(h[2] - was[2]), half = 0.75 * L.size[l * 4 + 1] * slant;
          for (let i = 0; i < n.length; i++) { const lo = 0.060 + 0.004 * i; n[i] += (Math.max(0, Math.min(lo + 0.004, at + half) - Math.max(lo, at - half)) / (2 * half)) * L.hairs[l * 4] * L.hairs[l * 4 + 1] * slant * (0.00025 / 0.004); }
        }
        was = h;
      });
      return n;
    };
    for (const side of [1, -1]) {
      // how far it is from where the first of them hangs, a quarter deep, up to where they are closed, twelve deep: the mean over three places
      const over = (places: number[]) => places.reduce((sum, z) => { const n = deep(side, z); return sum + 0.004 * (n.findIndex((v) => v > 12) - n.findIndex((v) => v > 0.25)); }, 0) / places.length;
      // (on her right, where they lie closer to the brow, it is less; were none to let go beside the brow, 33 and 27 mm)
      expect(over([0.065, 0.055, 0.045]), `over the temple, side ${side}`).toBeGreaterThan(side > 0 ? 0.034 : 0.030);
      expect(over([0.025, 0.015, 0.005]), `over the ear, side ${side}`).toBeLessThan(0.025);
    }
  });
  it('they go forward over the shoulder from beside the neck on, steeply', () => {
    // (where they went forward only on the ridge of the shoulder they lay level across the hanging hair, like a strap)
    const steep: number[] = [];
    for (let l = 0; l < loose; l++) {
      if (L.pos[(l * P + P - 1) * 4 + 2] < HEAD.z0) continue;
      let least = 90;
      for (let k = 2; k < P - 2; k++) {
        const a = (l * P + k - 2) * 4, b = (l * P + k + 2) * 4, y = (L.pos[a + 1] - HEAD.y0) / S, d = [0, 1, 2].map((c) => L.pos[b + c] - L.pos[a + c]);
        if (y < 0.020 && y > -0.090 && Math.abs(L.pos[a]) > 0.085 * S) least = Math.min(least, Math.asin(-d[1] / Math.hypot(...d)) * (180 / Math.PI));
      }
      if (least < 90) steep.push(least);
    }
    steep.sort((a, b) => a - b);
    expect(steep.length).toBeGreaterThan(400);
    expect(steep[steep.length >> 1]).toBeGreaterThan(35);
    expect(steep[Math.floor(0.05 * steep.length)]).toBeGreaterThan(15);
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
  it('it is long, and cut in layers: a quarter of what hangs before the shoulders comes down over the chest, a tenth of what hangs behind nearly to the waist, and the light goes with it to the ends', () => {
    const ends: { front: number[]; back: number[] } = { front: [], back: [] };
    for (let l = 0; l < bangs; l++) { const o = (l * P + P - 1) * 4; (L.pos[o + 2] > HEAD.z0 ? ends.front : ends.back).push((L.pos[o + 1] - HEAD.y0) / S); }
    for (const e of [ends.front, ends.back]) e.sort((a, b) => a - b);
    // (before the shoulders the bulk ends about 270 mm under the chin, and on one side a finger's breadth higher than on the other; down the back the ends begin at the shoulder blades, half of them lie lower than 235, a quarter lower than 325, and all but one in a hundred within 450)
    const at = (e: number[], q: number) => e[Math.floor(q * e.length)];
    expect(at(ends.front, 0.25)).toBeLessThan(-0.260);
    expect(at(ends.back, 0.5)).toBeLessThan(-0.235);
    expect(at(ends.back, 0.25)).toBeLessThan(-0.325);
    expect(at(ends.back, 0.1)).toBeLessThan(-0.375);
    expect(at(ends.back, 0.01)).toBeLessThan(-0.430);
    expect(at(ends.back, 0.01)).toBeGreaterThan(-0.450);
    // (of those that hang free no more than a quarter ends within any 30 mm: ends side by side at one height are an edge)
    for (const e of [ends.front, ends.back]) {
      const low = e.filter((y) => y < -0.140);
      for (const y of low) expect(low.filter((v) => v >= y && v < y + 0.030).length / low.length, `${Math.round(-1000 * y)} mm under the chin`).toBeLessThan(0.25);
    }
    // (how open what lies on the outside is to the room, over the shoulder blades and in the last hand's breadth)
    const open = (lo: number, hi: number) => { let sum = 0, n = 0; points(0, bangs, (l, k, _, h) => { if (L.hairs[l * 4 + 2] === 0 && h[2] < 0 && h[1] > lo && h[1] < hi) { sum += L.pos[(l * P + k) * 4 + 3]; n++; } }); return sum / n; };
    expect(open(-0.482, -0.382) / open(-0.160, -0.060)).toBeGreaterThan(0.9);
  });
  it('down the back it hangs in a sheet that runs out toward its ends, and the outermost of it lies by the rest', () => {
    // where the locks of the mass are, across and forward, so far under the chin (millimetres of a head 228 mm high)
    const mass = Array.from({ length: bangs }, (_, l) => l).filter((l) => L.hairs[l * 4 + 2] < 1.5 && L.hairs[l * 4 + 3] > 0.5);
    const under = (mm: number): number[][] => {
      const y = HEAD.y0 - 0.001 * mm * S, at: number[][] = [];
      for (const l of mass) for (let k = P - 1; k > 0; k--) {
        const o = (l * P + k) * 4, a = L.pos[o + 1], b = L.pos[o - 3];
        if ((a - y) * (b - y) > 0 || a === b) continue;
        const u = (y - b) / (a - b);
        at.push([L.pos[o - 4] + u * (L.pos[o] - L.pos[o - 4]), L.pos[o - 2] + u * (L.pos[o + 2] - L.pos[o - 2]) - HEAD.z0].map((v) => (1000 * v) / S));
        break;
      }
      return at;
    };
    // (Laid down into the small of the back it is as deep there as it is broad, and from the side a block. And if as many locks
    // came down to 340 mm as there are at the nape, it would end like a curtain, on a straight edge with two corners; if only
    // a third did, in a few thin tails with the cloth between them.)
    const down = (mm: number) => under(mm).filter(([x, z]) => z < -40 && Math.abs(x) < 90).map((p) => p[1]).sort((a, b) => a - b), nape = down(100).length;
    expect(nape).toBeGreaterThan(450);
    // (at 220 mm it is 47.2 mm deep on the back as it is now, and at 340 mm 43.1)
    for (const [mm, deep, least, most] of [[220, 48, 0.80, 0.95], [300, 47, 0.60, 0.78], [340, 44, 0.44, 0.60], [380, 38, 0.20, 0.34]]) {
      const z = down(mm);
      expect(z.length / nape, `${mm}`).toBeGreaterThan(least);
      expect(z.length / nape, `${mm}`).toBeLessThan(most);
      expect(z[Math.floor(0.97 * z.length)] - z[Math.floor(0.03 * z.length)], `${mm}`).toBeLessThan(deep);
    }
    // (seen from behind and 37 degrees aside, on both sides: how far the outermost lock stands out before the eighth. The end of a layer turns out by a finger's breadth; one that hangs by itself further off is a strap, with the cloth between it and the rest)
    const out: number[] = [];
    for (const side of [1, -1]) for (let mm = 80; mm <= 240; mm += 20) {
      const v = under(mm).filter((p) => p[1] < -60).map(([x, z]) => 0.8 * side * x + 0.6 * z).sort((a, b) => b - a);
      out.push(v[0] - v[7]);
    }
    expect(Math.max(...out)).toBeLessThan(20);
    expect(out.reduce((a, b) => a + b, 0) / out.length).toBeLessThan(12);
  });
  it('where its bundles cross one lies over the other from end to end: each has a rank, and those that grow side by side are far apart in it', () => {
    // (as the shader takes them apart: the rank of a lock, in 255 steps, and the number it has for its own, both in one)
    const size = (drawn().uSize.value as THREE.DataTexture).image.data as Float32Array, ranks: number[] = [];
    for (let l = 0; l < loose; l++) {
      const both = size[l * 4 + 3], rank = Math.floor(both) / 255;
      expect(Math.abs(rank - L.rank[l]), `lock ${l}`).toBeLessThan(0.003);
      expect(Math.abs(2 * (both % 1) - L.size[l * 4 + 3]), `lock ${l}`).toBeLessThan(0.0005);
      ranks.push(rank);
    }
    // (they come one bundle after the other: its locks lie a little over and under one another, and from one bundle to the next it is a good step)
    const bundles = [1];
    for (let l = 1; l < loose; l++) if (Math.abs(ranks[l] - ranks[l - 1]) < 0.166) bundles[bundles.length - 1]++; else bundles.push(1);
    expect(Math.min(...bundles)).toBeGreaterThan(1);
    expect(Math.max(...bundles)).toBeLessThan(15);
    // (and all heights are taken alike)
    for (let i = 0; i < 5; i++) expect(ranks.filter((r) => Math.min(4, Math.floor(5 * r)) === i).length / loose, `${i}`).toBeGreaterThan(0.12);
    // (The single hairs go with the lock they leave, or in the middle: without a rank half of them sank into the mass. What only fills up under the rest has none.)
    let fine = 0, sum = 0;
    for (let l = loose; l < L.n; l++) {
      const rank = Math.floor(size[l * 4 + 3]) / 255;
      if (L.hairs[l * 4 + 3] < 0 && L.hairs[l * 4 + 2] < 2.15) expect(rank, `hair ${l}`).toBe(0); else { fine++; sum += rank; }
    }
    expect(fine).toBeGreaterThan(1000);
    expect(Math.abs(sum / fine - 0.5)).toBeLessThan(0.1);
    // And by it the shader takes a lock to be up to 12 mm nearer, when it is asked what hides it: from the height of the eyes on more and more, and all of it from 20 mm over the chin down.
    // After that comes only the lean of the strand, and with that the depth is worked out.
    for (const { material: { vertexShader: glsl } } of meshes) {
      expect(glsl).toMatch(/float rank = floor\(size\.w\) \/ 255\.0;\s*size\.w = 2\.0 \* fract\(size\.w\);/);
      const nearer = /\bmv\.z \+= ([\d.]+) \* rank \* \(1\.0 - smoothstep\(([\d.]+), ([\d.]+), p\.y\)\);/.exec(glsl)!, rest = glsl.slice(nearer.index + nearer[0].length);
      expect(Number(nearer[1])).toBeCloseTo(0.012, 6);
      expect(Number(nearer[2])).toBeCloseTo(UP.chin + 0.02, 4);
      expect(Number(nearer[3])).toBeCloseTo(UP.chin + 0.12, 4);
      const depth = rest.indexOf('gl_Position.z = gl_Position.w * (projectionMatrix[2].z * mv.z + projectionMatrix[3].z) / (projectionMatrix[2].w * mv.z + projectionMatrix[3].w);');
      expect(depth).toBeGreaterThan(0);
      expect(rest.slice(0, depth).match(/\bmv\.\w+ [-+*]?= /g)).toEqual(['mv.z += ']);
      expect(rest.slice(depth + 20)).not.toMatch(/\bmv\b[.\w]* [-+*]?= |gl_Position/);
    }
  });
  it('and where two run nearly side by side the one beneath goes out in a slant point: every strand leans, toward the eye alone', () => {
    // (a strand flat to the eye was cut off square where the other came to lie over it: black chips and stubs in the lengths)
    for (const { material: { vertexShader: glsl } } of meshes) {
      const [, from, to, band, hairs, by] = /float lean = \(2\.0 \* h1\(seed \+ [\d.]+\) - 1\.0\) \* \(1\.0 - smoothstep\(([\d.]+), ([\d.]+), pixel\)\);\s*mv\.z \+= \(band \? ([\d.]+) \* wide : ([\d.]+) \* smoothstep\(0\.01, 0\.08, run\)\) \* \((.*)\);/.exec(glsl)!;
      // (all of it with the bust before one, where a pixel is less than half a millimetre; none at the distance at which the page opens, where it is one: there the strands only glittered)
      expect(Number(from)).toBeGreaterThan(0.00045);
      expect(Number(to)).toBeLessThan(0.001);
      expect(Number(band)).toBeGreaterThan(0.2);
      expect(Number(hairs)).toBeGreaterThan(0.001);
      // (more than this, and it would come through what lies before it)
      expect(Number(hairs)).toBeLessThan(0.002);
      const nearer = new Function('lean', 'position', 'abs', `return ${by};`) as (lean: number, position: { y: number }, abs: (v: number) => number) => number;
      for (const lean of [-1, -0.3, 0.2, 1]) {
        const [one, other] = [-1, 1].map((y) => nearer(lean, { y }, Math.abs));
        expect(Math.min(one, other)).toBeCloseTo(0, 9);
        expect(Math.abs(one - other)).toBeCloseTo(2 * Math.abs(lean), 9);
      }
    }
  });
  it('a wisp ends hair by hair and not all at once, and each of its hairs bends a little its own way', () => {
    // (all of one length they end as a claw on the temple, and bent all alike they are the teeth of a comb)
    const steps = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (const { material: { vertexShader: glsl } } of meshes) {
      const whole = new Function('single', 'aMore', 'bangs', 'whole', `return ${/whole = (single && [^;]+);/.exec(glsl)![1]};`) as (single: boolean, more: { z: number }, bangs: boolean, by: number) => number;
      // (what lets the light through is a wisp; single hairs that lie dark under the rest are no such thing, nor are the locks)
      const wisp = [0, 0.25, 0.5, 0.75, 1].map((by) => whole(true, { z: 0.7 }, false, by));
      expect(wisp[0]).toBe(1);
      for (let i = 1; i < 5; i++) { expect(wisp[i - 1] - wisp[i]).toBeGreaterThan(0.08); expect(wisp[i - 1] - wisp[i]).toBeLessThan(0.16); }
      for (const [single, z, bangs, least] of [[true, 0.1, false, 0.9], [false, 0, false, 0.9], [false, 0.7, true, 0.7]] as const) expect(whole(single, { z }, bangs, 1)).toBeGreaterThan(least);
      // how far to the side a hair goes, metres: by a number of its own, so far from its root, at the end of its own length
      const side = new Function('single', 'aMore', 'run', 's', 'seed', 'h1', 'min', 'smoothstep', 'sin', `return ${/by\.x \+= (single \? [^;]+);/.exec(glsl)![1]};`);
      const goes = (single: boolean, z: number, run: number, own: number, seed = 0.3): number => side(single, { z }, run, 1, seed, () => own, Math.min, steps, Math.sin);
      expect(goes(true, 0.7, 0, 1)).toBe(0);
      for (const run of [0.03, 0.06, 0.12]) {
        expect(goes(true, 0.7, run, 1) - goes(true, 0.7, run, 0)).toBeGreaterThan(0.004); expect(Math.abs(goes(true, 0.7, run, 1))).toBeLessThanOrEqual(0.0031);
        // (the dark small locks over the shoulders keep closer together, or they are no strands there but a grey net)
        expect(goes(true, 0.1, run, 1) - goes(true, 0.1, run, 0)).toBeGreaterThan(0.002); expect(Math.abs(goes(true, 0.1, run, 1))).toBeLessThanOrEqual(0.0013);
      }
      // (the hairs of a thin lock waver, those of a thick one keep together)
      const waver = Array.from({ length: 20 }, (_, i) => goes(false, 0.05, 0.3, 0.5, i / 20));
      expect(Math.max(...waver) - Math.min(...waver)).toBeGreaterThan(0.002);
      expect(goes(false, 0, 0.3, 1)).toBe(0);
    }
  });
  it('what hangs before the temples are wisps, all of them', () => {
    // (a small dark lock keeps together to its end: beside the eye that is a black claw)
    const dark = Number(/whole = single && aMore\.z > ([\d.]+)/.exec(meshes[0].material.vertexShader)![1]), there = new Set<number>();
    points(loose, L.n, (l, _, __, h) => { if (Math.abs(h[0]) > 0.035 && Math.abs(h[0]) < 0.075 && h[1] > 0.075 && h[1] < 0.140 && h[2] > 0.045) there.add(l); });
    expect(there.size).toBeGreaterThan(80);
    expect([...there].filter((l) => L.hairs[l * 4 + 2] - 2 <= dark)).toEqual([]);
  });
  it('beside the neck the thick hair ends in one edge, and not in single hairs with the skin between them', () => {
    const width = 1000 * Number(/float wide = ([\d.]+) \* aMore\.y \* \(single/.exec(meshes[0].material.vertexShader)![1]);
    for (const side of [1, -1]) {
      const open: number[] = [];
      // from under the ear down to the shoulder, millimetres over the chin
      for (let y = 70; y >= -10; y -= 5) {
        const hangs: { z: number; w: number }[] = [];
        for (let l = 0; l < loose; l++) for (let k = 4; k < P - 1 && L.hairs[l * 4 + 2] < 1.5; k++) {
          const o = (l * P + k) * 4, [a, b] = [o, o + 4].map((i) => ((L.pos[i + 1] - HEAD.y0) / S) * 1000), u = (a - y) / (a - b), s = (k + u) / (P - 1);
          if (!(u >= 0 && u <= 1)) continue;
          if (s > 0.8 || L.pos[o] * side < 0.02) break;
          const [p, q, n] = [L.pos.subarray(o), L.pos.subarray(o + 4), L.out.subarray(o)].map((v) => new THREE.Vector3(v[0], v[1], v[2])), z = p.z + (q.z - p.z) * u;
          const across = q.sub(p).cross(n).normalize().z * THREE.MathUtils.lerp(L.size[l * 4 + 1], L.size[l * 4 + 2], THREE.MathUtils.smoothstep(s, 0.62, 1));
          for (const h of strands[l]) if (s < h.whole) hangs.push({ z: ((z + h.across * across - HEAD.z0) / S) * 1000, w: width * Math.min(h.thick, 4) * h.left(s / h.whole)[0] });
          break;
        }
        // of the foremost two dozen: how much of the way over them is open
        const first = hangs.sort((a, b) => b.z - a.z).slice(0, 24);
        expect(first).toHaveLength(24);
        let gaps = 0;
        for (let i = 1; i < 24; i++) gaps += Math.max(0, first[i - 1].z - first[i].z - 0.5 * (first[i - 1].w + first[i].w));
        open.push(gaps / (first[0].z - first[23].z));
      }
      // (On her left 2.3 hundredths, now that the hair lies on her bare shoulder: at the lowest of these heights, where it comes to lie on that, 15 hundredths
      // of the way over the foremost hairs are open. On a top that covered the shoulder none were there, and 1.3 in the mean.)
      expect(open.reduce((a, v) => a + v) / open.length, `side ${side}: ${open.map((v) => v.toFixed(2)).join(' ')}`).toBeLessThan(0.025);
    }
  });
  it('behind that edge the hair is closed: from beside her one does not look between two locks onto the neck', () => {
    // (a slit of a millimetre is seen even in the whole figure, as an orange dot in the black; seen half from before, down to where the hair lies on the cloth.
    // Counted is how much of the neck comes through: between two hairs all of it, through one that ends there some)
    const width = Number(/float wide = ([\d.]+) \* aMore\.y \* \(single/.exec(meshes[0].material.vertexShader)![1]);
    // the thick locks, and of the single ones the dense and dark
    const dense = (l: number) => (l < loose ? L.hairs[l * 4 + 2] < 1.5 : L.hairs[l * 4 + 2] < 2.2 && L.hairs[l * 4] > 25);
    for (const side of [1, -1]) for (const [round, top, down] of [[30, 35, -60], [45, 60, -60], [60, 70, -60], [75, 70, 5], [90, 70, 5]]) {
      // how far a place lies to the front as it is seen from there
      const seen = (v: THREE.Vector3) => v.z * Math.sin((round * Math.PI) / 180) - v.x * side * Math.cos((round * Math.PI) / 180), comes: number[] = [];
      for (let y = top; y >= down; y -= 5) {
        const hangs: { at: number; half: number; hides: number; mass: boolean }[] = [];
        for (let l = 0; l < L.n; l++) if (dense(l)) for (let k = 1; k < P - 1; k++) {
          const o = (l * P + k) * 4, [a, b] = [o, o + 4].map((i) => ((L.pos[i + 1] - HEAD.y0) / S) * 1000), u = (a - y) / (a - b), s = (k + u) / (P - 1);
          if (!(u >= 0 && u <= 1)) continue;
          if ((l < loose && s > 0.8) || L.pos[o] * side < 0.02) break;
          const [p, q, n] = [L.pos.subarray(o), L.pos.subarray(o + 4), L.out.subarray(o)].map((v) => new THREE.Vector3(v[0], v[1], v[2]));
          const middle = seen(p.clone().lerp(q, u)), beside = seen(q.sub(p).cross(n).normalize()), over = seen(n), across = THREE.MathUtils.lerp(L.size[l * 4 + 1], L.size[l * 4 + 2], THREE.MathUtils.smoothstep(s, 0.62, 1));
          for (const h of strands[l]) {
            const [breadth, hides] = s < h.whole ? h.left(s / h.whole) : [0, 0];
            if (hides > 0) hangs.push({ hides, at: middle + h.across * across * beside + (0.5 + 0.5 * h.out) * (0.45 * across + 0.0005) * over, half: 0.5 * width * Math.min(h.thick, 4) * breadth, mass: l < loose });
          }
          break;
        }
        const edge = Math.max(...hangs.filter((h) => h.mass).map((h) => h.at)), row = hangs.filter((h) => h.at < edge + 0.003).sort((a, b) => b.at - a.at);
        // from 1 to 9 mm behind the first hair, in cells of a twentieth of a millimetre; and the most there is over the breadth of three tenths, a pixel or two of the face as it fills the window
        const cell = 0.00005, open = new Float64Array(160).fill(1);
        for (const h of row) {
          const [from, to] = [edge - 0.001 - h.at - h.half, edge - 0.001 - h.at + h.half].map((v) => v / cell);
          for (let i = Math.max(0, Math.floor(from)); i < Math.min(160, to); i++) open[i] *= 1 - h.hides * (Math.min(to, i + 1) - Math.max(from, i));
        }
        comes.push(Math.max(...Array.from({ length: 155 }, (_, i) => open.subarray(i, i + 6).reduce((a, v) => a + v) / 6)));
        // (and the layer that closes it does not come out before it, or but little where one looks along it)
        expect(Math.max(...row.filter((h) => !h.mass).map((h) => h.at)) - edge, `side ${side}, ${round} degrees, ${y} mm over the chin`).toBeLessThan(round < 60 ? 0.0032 : 0.0022);
      }
      // (beside the neck as it is now half of it comes through at one height on her left, seen at 45 degrees; in the pictures nothing of it shows)
      expect(Math.max(...comes), `side ${side}, ${round} degrees: ${comes.map((v) => v.toFixed(2)).join(' ')}`).toBeLessThan(0.55);
    }
  });
  it('beneath its soft end a hair goes on and runs out to a point', () => {
    // (The soft ends are laid over one another in the order in which they are kept. Ended the dense part where they begin, the ends of the locks behind were painted over it, and it stood there cut off square.)
    const along = (m: (typeof meshes)[number]) => { const at = m.geometry.getAttribute('position'); return Array.from({ length: at.count / 2 }, (_, i) => at.getX(i * 2)); };
    const [dense, soft] = [meshes.filter((m) => !m.material.transparent), meshes.filter((m) => m.material.transparent && along(m)[0] > 0)];
    expect([dense.length, soft.length]).toEqual([3, 3]);
    const begins = along(soft[0])[0];
    for (const m of soft) { expect(along(m)[0]).toBe(begins); expect(along(m).at(-1)).toBe(1); }
    for (const m of dense) {
      const at = along(m), last = at[at.length - 1], [, from, a, b] = /float point = t > ([\d.]+) \? \(1\.0 - smoothstep\(([\d.]+), ([\d.]+), t\)\) \* smoothstep\(1\.0, 2\.0, drawn \/ pixel\) : 1\.0;/.exec(m.material.vertexShader)!.map(Number);
      expect(last).toBeGreaterThan(begins + 0.05);
      expect(last).toBeLessThan(1);
      // (as broad as it is up to where the soft end begins, whichever of its points are drawn, and nothing at its last point)
      expect(a).toBeCloseTo(begins, 5);
      expect(from).toBeGreaterThan(a);
      expect(from - a).toBeLessThan(0.005);
      expect(b).toBeCloseTo(last, 5);
      for (const by of [1, 2]) expect(at.filter((_, i) => i % by === 0).some((t) => Math.abs(t - begins) < 1e-6), `every ${by}`).toBe(true);
      expect(m.material.vertexShader).toMatch(/drawn \*= point;\s*#endif\s*mv\.xyz \+= side \* position\.y \* 0\.5 \* drawn;/);
    }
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
  it('they keep the light from the upper edge of the dress where they hang over it before the shoulders, and leave it on the middle of it, on the arms and on the cloth below', () => {
    const top = new Top(rig);
    top.under(hair.veil);
    const { rest: p } = top.sk, { aOpen, aBand } = top.mesh.geometry.attributes, seen = { under: 0, middle: 0, arms: 0, below: 0 };
    let light = 0;
    for (let v = 0, o = 0; v < top.sk.n; v++, o += 3) {
      const lit = aOpen.getY(v), round = Math.abs(Math.atan2(p[o], p[o + 2] + 0.02));
      if (aBand.getX(v) > -0.5 && Math.abs(p[o]) < 0.26) {
        // The round of the edge. This hair falls before both shoulders, 85 to 135 mm from the middle: under it nothing of the light is left
        // (between two locks a little of it comes through here and there)
        if (round > 0.75 && round < 1.05) { seen.under++; light += lit; expect(lit, `the edge under the hair, ${v}`).toBeLessThan(0.2); }
        // between the two falls, across the chest, the edge lies open; and so it does on the outside of the arms
        if (round < 0.09) { seen.middle++; expect(lit, `the edge in the middle, ${v}`).toBeGreaterThan(0.95); }
        if (round > 1.45 && round < 1.70) { seen.arms++; expect(lit, `the edge on an arm, ${v}`).toBeGreaterThan(0.9); }
      // and the cloth has all of it from 35 mm under the edge on: there the hair lies on it, and hides what it shades
      } else if (aBand.getX(v) < -0.5 && (p[o + 1] < UP.axilla || belowEdge(p[o], p[o + 1], p[o + 2]) > TOP.band + 0.035)) { seen.below++; expect(lit).toBe(1); }
    }
    expect(Math.min(seen.under, seen.middle, seen.arms)).toBeGreaterThan(30);
    expect(seen.below).toBeGreaterThan(20000);
    expect(light / seen.under).toBeLessThan(0.02);
  });
  it('single hairs go over the crown and the parting, some of them off the others, but close to them, and not in hoops', () => {
    // (the outside of the locks from above, in cells of 4 mm; and how high over the highest of the cells round about each single hair comes)
    const cell = 0.004, on = new Map<number, number>(), key = (x: number, z: number) => Math.round(x / cell) * 1000 + Math.round(z / cell);
    const along = (from: number, to: number, f: (l: number, h: number[], s: number) => void) => {
      let was = [0, 0, 0];
      points(from, to, (l, k, _, h) => {
        const n = k ? Math.ceil(Math.hypot(h[0] - was[0], h[1] - was[1], h[2] - was[2]) / 0.002) : 0;
        for (let i = 0; i < n; i++) f(l, h.map((v, c) => was[c] + ((v - was[c]) * i) / n), (k - 1 + i / n) / (P - 1));
        was = h;
      });
    };
    along(0, loose, (_, h) => { if (h[1] > 0.190) on.set(key(h[0], h[2]), Math.max(on.get(key(h[0], h[2])) ?? 0, h[1])); });
    // (each as far as its longest hair is drawn)
    const high = new Map<number, number>(), reach = strands.map((of) => Math.max(...of.map((h) => h.whole)));
    along(loose, L.n, (l, h, s) => {
      if (s > reach[l] || h[1] < 0.190 || Math.abs(h[0]) > 0.045 || h[2] < -0.040 || h[2] > 0.075) return;
      const under = Math.max(...[-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => on.get(key(h[0] + i * cell, h[2] + j * cell)) ?? 0)));
      if (under > 0) high.set(l, Math.max(high.get(l) ?? -1, h[1] - under));
    });
    const all = [...high.values()].sort((a, b) => a - b);
    expect(all.length).toBeGreaterThan(150);
    // (a crest without them has an edge like that of a helmet)
    expect(all.filter((v) => v > 0.0015).length).toBeGreaterThan(6);
    expect(all[Math.floor(0.98 * all.length)]).toBeLessThan(0.003);
    // (the highest by 5.03 mm)
    expect(all[all.length - 1]).toBeLessThan(0.0055);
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
      if (!m?.isShaderMaterial) return;
      looked++;
      expect(turned(m.vertexShader + m.fragmentShader)).toEqual([]);
      // (two of which the text does not tell: over the first of them only what leaves the mass is worked out, and that takes a way to do so; the second is one place and a little to both sides of it)
      expect(untold(m.vertexShader + m.fragmentShader)).toEqual(['0.0, aMore.x', 'last - 0.12, last + 0.12']);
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
    // (the lashes with it: before the fine hair of the far temple stand those of the far eye, and what hangs by the near temple hangs before those of the near one)
    const eyes = new Eyes();
    for (const side of [1, -1, 1]) {
      eyes.update(rig, new THREE.Vector3(side * Math.sin(1), HEAD.at([0, 0.11, 0])[1] + rig.T[UB.HEAD * 3 + 1], Math.cos(1)), 0, false);
      const lashes = eyes.group.children.map((c) => c as THREE.Mesh<THREE.BufferGeometry, THREE.Material>).filter((m) => m.material.transparent)
        .map((m) => ({ x: side * (m.matrix.elements[12] - rig.T[UB.HEAD * 3]), order: m.renderOrder })).filter(({ x }) => Math.abs(x) > 0.02);
      expect(lashes.length).toBe(4);
      for (const { x, order } of lashes) if (x > 0) expect(order).toBeLessThan(Math.min(...dark)); else expect(order).toBeGreaterThan(Math.max(...ends));
    }
  });
  it('they frame the face: loose hair over the temples and before the ears, open at its ends, and nearer to the face on her left', () => {
    /** how far from the middle the hairs before the ear (12 mm and more) are where they cross a height, each hair of a lock by itself and as far as there is a quarter of it to be seen, sorted */
    const frame = (y: number, side: number): number[] => {
      const x: number[] = [];
      let was = [0, 9, 0];
      points(bangs, L.n, (l, k, _, h) => {
        if (k > 0 && (h[1] - y) * (was[1] - y) <= 0 && h[1] !== was[1]) {
          const t = (y - was[1]) / (h[1] - was[1]), at = side * (was[0] + (h[0] - was[0]) * t);
          const s = (k - 1 + t) / (P - 1);
          if (at > 0.044 && was[2] + (h[2] - was[2]) * t > 0.012) for (const { whole, left } of strands[l]) if (s < whole && left(s / whole)[1] > 0.25) x.push(at);
        }
        was = h;
      });
      return x.sort((a, b) => a - b);
    };
    const within = (y: number, side: number, far: number) => frame(y, side).filter((x) => x < far).length;
    for (const side of [1, -1]) {
      // the outer edge of the face is some 70 mm from the middle: over the temple and beside the cheekbone it lies behind hair, and further down behind less and less, down to a few single ones by the lobe of the ear
      const [temple, bone, cheek, low] = [0.108, 0.096, 0.084, 0.060].map((y) => within(y, side, 0.072));
      expect(temple, `temple, side ${side}`).toBeGreaterThan(360);
      expect(bone, `beside the cheekbone, side ${side}`).toBeGreaterThan(90);
      expect(cheek, `beside the cheek, side ${side}`).toBeGreaterThan(55);
      expect(cheek).toBeLessThan(bone);
      expect(low).toBeLessThan(0.75 * cheek);
    }
    // the two sides are not alike: on her left as much hair as on her right hangs some millimetres nearer
    const edge = (y: number, side: number) => frame(y, side)[60];
    // (over the temple by 0.9 mm, on the head as it is now)
    for (const y of [0.108, 0.096]) expect(edge(y, -1) - edge(y, 1), `at ${y}`).toBeGreaterThan(0.0008);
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
    expect(worst).toBeLessThan(1.1e-4);
    expect(Math.max(...['uSwayX', 'uSwayZ', 'uLateX', 'uLateZ'].flatMap(swung).map(Math.abs))).toBe(0);
  });
  it('does not have the light on her reckoned anew for the last of its swing', () => {
    // (each time what throws its shadow moves, the shadows are cast again and all the rays go on as in motion: see SLACK)
    const h = UB.HEAD * 3, from = rig.o[h], STEP = 1 / 60;
    let moved = 0, late = 0, steps = 0;
    for (let i = 0; i < 30; i++) { rig.o[h] = from + 0.015 * Math.sin(2 * Math.PI * (i + 1) * STEP * 2); hair.step(rig, STEP); hair.update(rig, STEP, false); }
    rig.o[h] = from;
    for (; hair.busy && steps < 1200; steps++) {
      hair.step(rig, STEP);
      const casts = hair.update(rig, STEP, false), swings = Math.max(...['uSwayX', 'uSwayZ', 'uLateX', 'uLateZ'].flatMap(swung).map(Math.abs));
      if (casts) moved++;
      if (casts && swings < 0.00005) late++;
    }
    expect(moved).toBeGreaterThan(20);
    expect(late).toBe(0);
    // (the hair itself swings on for a while)
    expect(steps).toBeGreaterThan(moved + 60);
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

// How the light lies on it: thin lights along the strands, no bundle light or dark from the crown to
// its ends, and no holes through it to the skin and the cloth.
describe('the light on the hair', () => {
  const hair = new HeadHair(new UpperRig(new Skeleton()), Object.values(LAMP_AT).map(() => new THREE.DirectionalLight()), makeHair(Object.values(LAMP_AT).map(() => [0, 1, 0]), FACE_LIGHT, HAIRDOS.curtain));
  const L = hair.locks, P = LOCK_POINTS, bangs = L.n - L.loose - L.bangs;
  const meshes = drawnWith(hair);
  // (the hairs of a list and their soft ends are two meshes with the same lights: each list once)
  const lists = [...new Map(meshes.map((m) => [(m.geometry.getAttribute('aLit0') as THREE.InterleavedBufferAttribute).data, m.geometry])).values()];
  /** how much light a hair catches at one of the heights, 0..1 */
  const caught = (g: THREE.BufferGeometry, i: number, row: number) => g.getAttribute(`aLit${row >> 2}`).getComponent(i, row & 3);
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;

  it('hairs side by side catch the same light, of whichever lock they are', () => {
    // Before her chest, where across the hair is from her one side to the other: the locks lie in
    // between one another there, and with a light of its own on each every hair is a line by itself.
    const near: number[] = [], apart: number[] = [];
    for (const row of [10, 11, 12]) {
      const g = lists[0], hairs = g.getAttribute('aHair'), at: { x: number; l: number; lit: number }[] = [];
      for (let i = 0; i < hairs.count; i++) {
        const l = hairs.getX(i), o = l * P * 4, down = (k: number) => downTo(L.pos[o + k * 4], L.pos[o + k * 4 + 1], L.pos[o + k * 4 + 2]), to = row - L.size[l * 4 + 3];
        let k = 0;
        while (k < P - 2 && down(k + 1) < to) k++;
        const u = (to - down(k)) / (down(k + 1) - down(k)), s = (k + u) / (P - 1), a = o + k * 4;
        // (where it lies before the chest, and is past its root: half as broad as it gets, and toward its end narrower)
        if (!(u >= 0 && u <= 1 && s > 0.35 && L.pos[a + 2] > 0.05)) continue;
        const breadth = THREE.MathUtils.lerp(L.size[l * 4 + 1], L.size[l * 4 + 2], THREE.MathUtils.smoothstep(s, 0.62, 1));
        const [p, q, n] = [L.pos.subarray(a), L.pos.subarray(a + 4), L.out.subarray(a)].map((v) => new THREE.Vector3(v[0], v[1], v[2]));
        const side = q.clone().sub(p).cross(n).normalize();
        at.push({ x: p.x + (q.x - p.x) * u + hairs.getY(i) * breadth * side.x, l, lit: caught(g, i, row) });
      }
      at.sort((a, b) => a.x - b.x);
      at.forEach((h, i) => {
        for (let j = i + 1; j < at.length && at[j].x - h.x < 0.012; j++) {
          const far = at[j].x - h.x, d = Math.abs(at[j].lit - h.lit);
          if (at[j].l !== h.l && far < 0.0003) near.push(d); else if (far > 0.008) apart.push(d);
        }
      });
    }
    // (within 0.3 mm of one another they differ by a tenth of what two do that lie 8 to 12 mm apart)
    expect(near.length).toBeGreaterThan(10000);
    expect(mean(apart)).toBeGreaterThan(0.15);
    expect(mean(near) / mean(apart)).toBeLessThan(0.25);
  });
  it('a light on a strand is short: what a hair catches at one height says nothing of the next', () => {
    for (const g of lists.slice(0, 2)) {
      const n = g.getAttribute('aHair').count, all: number[] = [], by: number[] = [];
      for (let i = 0; i < n; i += 5) for (let row = 0; row < LIGHTS.rows; row++) all.push(caught(g, i, row));
      const middle = mean(all), spread = mean(all.map((v) => (v - middle) ** 2));
      for (let i = 0; i < all.length - 1; i++) if (i % LIGHTS.rows < LIGHTS.rows - 1) by.push((all[i] - middle) * (all[i + 1] - middle));
      expect(Math.sqrt(spread)).toBeGreaterThan(0.12);
      expect(Math.abs(mean(by)) / spread).toBeLessThan(0.1);
    }
    // (some 6 cm from the one height to the next: a light is as long as from the one through the next to the third, thinning out toward both)
    expect(LIGHTS.step).toBeGreaterThan(0.035);
    expect(LIGHTS.step).toBeLessThan(0.060);
    // and no hair goes on below the last of them, nor begins above the first: it would have one and the same light all along there
    let first = Infinity, last = 0;
    for (let l = 0; l < L.n; l++) for (let k = 0; k < P; k++) { const o = (l * P + k) * 4, at = downTo(L.pos[o], L.pos[o + 1], L.pos[o + 2]) + L.size[l * 4 + 3]; first = Math.min(first, at); last = Math.max(last, at); }
    expect(first).toBeGreaterThanOrEqual(0);
    expect(last).toBeLessThanOrEqual(LIGHTS.rows - 1);
  });
  it('one hair of every lock of the long mass is the dark band behind the others, and none is added for it', () => {
    // (a lock covers what lies behind it only about once: without the band the skin of the neck and the cloth of the shoulder show between its hairs as rows of bright dots)
    const bands = new Uint8Array(L.n);
    let drawn = 0, given = 0;
    for (const g of lists) {
      const hairs = g.getAttribute('aHair'), more = g.getAttribute('aMore');
      drawn += hairs.count;
      for (let i = 0; i < hairs.count; i++) if (more.getY(i) > 4) {
        bands[hairs.getX(i)]++;
        expect(hairs.getY(i)).toBe(0);
        expect(hairs.getZ(i)).toBe(-1);
      }
    }
    for (let l = 0; l < L.n; l++) {
      const [count, , kind, casts] = L.hairs.subarray(l * 4);
      given += count;
      expect(bands[l], `lock ${l}`).toBe(l < bangs && kind < 2 && casts > 0.5 ? 1 : 0);
    }
    expect(drawn).toBe(given);
  });
  it('and in a small window none of these bands is left out for being too fine', () => {
    // (the shader draws them as broad as their locks; were they counted for less, cloth and skin would show between the hairs)
    const size = new THREE.Vector2(300, 400), camera = new THREE.PerspectiveCamera(30, 0.75), renderer = { getDrawingBufferSize: (v: THREE.Vector2) => v.copy(size) } as unknown as THREE.WebGLRenderer;
    hair.range = 3.56;
    let left = 0;
    for (const m of meshes.filter((k) => !k.material.transparent)) {
      m.onBeforeRender(renderer, null!, camera, m.geometry, m.material, null!);
      const more = m.geometry.getAttribute('aMore');
      for (let i = m.geometry.instanceCount; i < more.count; i++) { left++; expect(more.getY(i)).toBeLessThan(4); }
    }
    expect(left).toBeGreaterThan(1000);
    hair.range = 3;
  });
  it('from near there are more hairs, in more points; and in however many a hair is drawn, it runs whole from its one end to the other', () => {
    const size = new THREE.Vector2(1350, 1800), camera = new THREE.PerspectiveCamera(30, size.x / size.y);
    const renderer = { getDrawingBufferSize: (v: THREE.Vector2) => v.copy(size) } as unknown as THREE.WebGLRenderer;
    /** the points a hair is drawn in, one after the other, and how many hairs there are, with the eye so many metres from the face */
    const drawn = (m: (typeof meshes)[number], away: number) => {
      hair.range = away;
      m.onBeforeRender(renderer, null!, camera, m.geometry, m.material, null!);
      const { start, count } = m.geometry.drawRange, idx = m.geometry.index!.array, at = [idx[start] / 2];
      for (let i = start; i < start + count; i += 6) {
        // (two triangles between this point and the next, each point with its two edges)
        const a = at[at.length - 1] * 2, b = idx[i + 2];
        expect([...idx.slice(i, i + 6)]).toEqual([a, a + 1, b, a + 1, b + 1, b]);
        at.push(b / 2);
      }
      return { at, hairs: m.geometry.instanceCount };
    };
    // (how many kinds of hair have another point between each two of theirs: with the head before one all that are drawn softly but for the dark locks, and those of the outside of the mass; with the bust those soft ones; a step further off only what lies over the cloth one by one; and then none)
    const finer = [0, 0, 0];
    for (const m of meshes) {
      const last = m.geometry.getAttribute('position').count / 2 - 1, seen = [0.8, 1.25, 1.8, 2.2, 3.6].map((away) => drawn(m, away));
      for (const { at } of seen) {
        expect(at[0]).toBe(0);
        expect(at[at.length - 1]).toBe(last);
        expect(at.every((p, i) => i === 0 || p > at[i - 1])).toBe(true);
      }
      const plain = seen[3], far = seen[4];
      finer.forEach((_, i) => { if (seen[i].at.length > plain.at.length) { finer[i]++; expect(seen[i].at.length).toBe(2 * plain.at.length - 1); } });
      // (from afar half as many; but what lies over the cloth one by one keeps them, or it hangs there in knees)
      expect(far.at.length).toBe(seen[2].at.length > plain.at.length ? plain.at.length : Math.ceil((plain.at.length - 1) / 2) + 1);
      for (let i = 1; i < seen.length; i++) expect(seen[i].hairs).toBeLessThanOrEqual(seen[i - 1].hairs);
      expect(far.hairs).toBeGreaterThan(0);
    }
    expect(finer).toEqual([8, 7, 2]);
    // of the outside of the mass a good part is left out at the distance at which the page opens
    expect(drawn(meshes[0], 3.6).hairs).toBeLessThan(0.75 * drawn(meshes[0], 0.8).hairs);
    hair.range = 3;
  });
  it('reads no more pictures for a point of a hair than where it is, how broad, and what gets there', () => {
    for (const { material: m } of meshes) {
      const reads = (glsl: string, by: RegExp) => (glsl.match(by) ?? []).length;
      expect(reads(m.vertexShader, /\btexelFetch\(/g)).toBeLessThanOrEqual(7);
      expect(reads(m.vertexShader, /\btextureLod\(/g)).toBeLessThanOrEqual(2);
      expect(reads(m.fragmentShader, /\btexture\w*\(|\btexelFetch\(/g)).toBe(0);
    }
  });
});
