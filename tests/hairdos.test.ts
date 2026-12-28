// Holds the hairstyles to what they are meant to be. What every one of them has to be is asked of
// each: whole locks that grow inside the hairline and hang down, clear of skin and cloth and of the
// arms as they hang; a parting in the middle and the face free; a mass that stands for it in the
// light, a shade on the skin that has no edge, and pictures no larger than a card takes. Then the
// one she wears: down, the forehead open but for a few strands; on her left it covers the ear and
// hangs before the shoulder down over the chest, on her right it is tucked behind the ear and goes
// down the back. And the second, behind both ears and down the back. (hair.test.ts holds the
// first that was made, the one with bangs, and how hair is drawn and swings, whichever it is.)

import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { SLIM, UP } from '../src/body/figure';
import { HAIR, LOCK_POINTS, hairline, makeHair, strays, veilAt } from '../src/body/hairStrands';
import { HAIRDOS, HAIRDO_NAMES, pickHairdo } from '../src/body/hairdos';
import { HEAD } from '../src/body/headShape';
import { sdRoundCone } from '../src/body/shapeKit';
import { Skeleton } from '../src/body/skeleton';
import { ARM_BONES, Skinned, UB, UpperRig, withBones } from '../src/body/upperBody';
import { belowEdge, skinPart, topNet, underNet } from '../src/body/upperMesh';
import { sdfUpper } from '../src/body/upperShape';
import { LIT } from '../src/render/faceSkin';
import { BOX, BOXES, CORNER, HeadHair } from '../src/render/headHair';
import { FACE_LIGHT, LAMP_AT, LAMP_TO, towardLamps } from '../src/render/lamps';

const S = HEAD.s, P = LOCK_POINTS;
/** her hair of a hairstyle, under the lamps of the room: made once, the first time a test asks for it */
const worn = new Map<string, { skel: Skeleton; rig: UpperRig; hair: HeadHair }>();
const wearing = (id: string) => {
  let w = worn.get(id);
  if (!w) {
    const skel = new Skeleton(), rig = new UpperRig(skel);
    w = { skel, rig, hair: new HeadHair(rig, Object.values(LAMP_AT).map((at) => { const l = new THREE.DirectionalLight(); l.position.set(...at); l.target.position.set(...LAMP_TO); return l; }), makeHair(towardLamps(), FACE_LIGHT, HAIRDOS[id])) };
    worn.set(id, w);
  }
  return w;
};
/** what one asks of the locks of a head of hair, however it is done */
function read(hair: HeadHair) {
  const L = hair.locks, mass = L.n - L.loose - L.bangs, loose = L.n - L.loose;
  /** every point of the locks `from`..`to`: lock, point, where it is, and where in the frame of the head (metres of a head 228 mm high, from under the chin, the middle and the ears) */
  const points = (from: number, to: number, f: (l: number, k: number, p: number[], h: number[]) => void) => {
    for (let l = from; l < to; l++) for (let k = 0; k < P; k++) {
      const o = (l * P + k) * 4, p = [L.pos[o], L.pos[o + 1], L.pos[o + 2]];
      f(l, k, p, [p[0] / S, (p[1] - HEAD.y0) / S, (p[2] - HEAD.z0) / S]);
    }
  };
  /** where the locks `from`..`to` cross a height (the head's frame): across and forward, and which lock */
  const crossing = (from: number, to: number, y: number): { x: number; z: number; l: number }[] => {
    const at: { x: number; z: number; l: number }[] = [];
    let was = [0, 9, 0];
    points(from, to, (l, k, _, h) => {
      if (k > 0 && (h[1] - y) * (was[1] - y) <= 0 && h[1] !== was[1]) { const t = (y - was[1]) / (h[1] - was[1]); at.push({ x: was[0] + (h[0] - was[0]) * t, z: was[2] + (h[2] - was[2]) * t, l }); }
      was = h;
    });
    return at;
  };
  /** where a lock ends, in the head's frame */
  const end = (l: number) => { const o = (l * P + P - 1) * 4; return [L.pos[o] / S, (L.pos[o + 1] - HEAD.y0) / S, (L.pos[o + 2] - HEAD.z0) / S]; };
  /** how many hairs of the thick locks, and of the others, lie over the opening of an ear (seen from beside her: 4 mm behind the middle of it to 8 before that, 82 to 92 mm over the chin), on her left and on her right */
  const overEar = (): { thick: number; fine: number }[] => {
    const over = [{ thick: 0, fine: 0 }, { thick: 0, fine: 0 }];
    for (let l = 0; l < L.n; l++) {
      let was: number[] | undefined, side = -1;
      points(l, l + 1, (_, __, ___, h) => {
        for (let t = 0; was && t < 1; t += 0.25) { const [x, y, z] = h.map((v, i) => was![i] + (v - was![i]) * t); if (Math.abs(x) > 0.060 && z > -0.004 && z < 0.008 && y > 0.082 && y < 0.092) side = x > 0 ? 0 : 1; }
        was = h;
      });
      if (side >= 0) over[side][L.hairs[l * 4 + 2] < 1.5 ? 'thick' : 'fine'] += L.hairs[l * 4];
    }
    return over;
  };
  /** the value a share `q` of a list lies under */
  const at = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  /** from where to where across the thick hair lies at a height: all of it but a fiftieth at either side */
  const breadth = (y: number): [number, number] => { const x = crossing(0, mass, y).map((c) => c.x).sort((a, b) => a - b); return [at(x, 0.02), at(x, 0.98)]; };
  return { L, mass, loose, points, crossing, end, overEar, at, breadth };
}

describe.each(Object.keys(HAIRDOS))('the hairstyle %s', (id) => {
  const { skel, rig, hair } = wearing(id), { L, mass, loose, points } = read(hair);
  const rest = new Float32Array(hair.pos);

  it('has whole locks: finite, and each as long as hair is', () => {
    expect(mass).toBeGreaterThan(1000);
    expect(L.loose).toBeGreaterThan(1000);
    for (const a of [L.pos, L.out, L.light, L.size, L.hairs]) expect(a.every(Number.isFinite)).toBe(true);
    for (let o = 0; o < L.out.length; o += 4) expect(Math.abs(Math.hypot(L.out[o], L.out[o + 1], L.out[o + 2]) - 1)).toBeLessThan(0.01);
    for (let l = 0; l < L.n; l++) {
      const long = L.out[(l * P + P - 1) * 4 + 3];
      // (the shortest of the long hair ends below the ear, the longest goes from the parting to the waist; a single hair is anything from the down of the hairline to a strand that falls past the shoulder)
      expect(long, `lock ${l}`).toBeGreaterThan(l < mass ? 0.08 : 0.005);
      expect(long, `lock ${l}`).toBeLessThan(l < mass ? 0.86 : 0.42);
    }
  });
  it('grows inside the hairline, and lies clear of the skin and the cloth', () => {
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
  it('lies on what is under it as that is drawn with the arms let down, the dress where it covers her and her skin above its edge, and leaves the arms room as they hang', () => {
    // (at rest the figure holds its arms out. What hangs before a shoulder comes down beside the upper arm: where the hair took the
    // arm to hang 30 mm further out at the elbow than it does, the ends of a lock lay in the sleeve)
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
    // (on the cloth, and on her shoulders and her neck: 4,700 to 7,000 points on the one and 4,000 to 5,800 on the other, by the hairstyle)
    expect(lie[0]).toBeGreaterThan(4000); expect(lie[1]).toBeGreaterThan(3500);
    expect(inside, 'points inside the dress, and inside her skin').toEqual([0, 0]);
    for (const s of [0, 1]) {
      const at = (b: number) => Array.from(rig.o.subarray(b * 3, b * 3 + 3)) as [number, number, number], a = at(UB.UPPER + s * ARM_BONES), b = at(UB.FORE + s * ARM_BONES);
      let nearest = 1;
      points(0, loose, (_, __, p) => { nearest = Math.min(nearest, sdRoundCone(p[0], p[1], p[2], a, b, 0.0435 * SLIM, 0.0370 * SLIM)); });
      // (the sleeve is 3 mm of that)
      expect(nearest, `arm ${s}`).toBeGreaterThan(0.004);
    }
  });
  it('is made of smooth curves: no lock has a corner, but a few in the fold behind an ear or over the rim of one', () => {
    // (Between two of its points a hair is drawn as one or two straight pieces: a lock that turns by 30 to 40 degrees at one of them is seen as
    // bent wire. Hair that is tucked behind an ear turns there from running back to hanging down, on the skin between the ear and the skull:
    // a handful of locks do so within a few millimetres. And of hair that hangs over an ear, what grows right above it comes out over its
    // upper rim, 10 mm within as many. The ear and what hangs over them hide either. The fold behind the ear is a right angle within 12 mm,
    // on three or four points of a lock: how much of it the sharpest of them gets is as the points fall, half of it at the most.)
    let most = 0, single = 0, tucked = 0, sharp = 0;
    const each: number[] = [];
    for (let l = 0; l < L.n; l++) {
      let turn = 0, was = [0, 0, 0], behindEar = false;
      for (let k = 1; k < P; k++) {
        const o = (l * P + k) * 4, d = [0, 1, 2].map((c) => L.pos[o + c] - L.pos[o - 4 + c]), long = Math.hypot(...d), way = d.map((v) => v / (long || 1));
        if (k > 1 && long > 1e-5) {
          const by = Math.acos(Math.min(1, way[0] * was[0] + way[1] * was[1] + way[2] * was[2])) * (180 / Math.PI);
          // (where it turns: the point before this one)
          const h = [Math.abs(L.pos[o - 4]) / S, (L.pos[o - 3] - HEAD.y0) / S, (L.pos[o - 2] - HEAD.z0) / S];
          if (by > turn) { turn = by; behindEar = h[0] > 0.065 && h[0] < 0.095 && ((h[1] > 0.080 && h[1] < 0.110 && h[2] > -0.045 && h[2] < -0.030) || (h[1] >= 0.110 && h[1] < 0.120 && h[2] > -0.035 && h[2] < -0.020)); }
        }
        was = way;
      }
      if (l >= loose) single = Math.max(single, turn);
      else if (behindEar) { tucked = Math.max(tucked, turn); if (turn > 27) sharp++; } else most = Math.max(most, turn);
      if (l < mass) each.push(turn);
    }
    each.sort((a, b) => a - b);
    expect(most).toBeLessThan(27);
    expect(tucked).toBeLessThan(45);
    expect(sharp).toBeLessThan(7);
    expect(single).toBeLessThan(33);
    // (of the long hair half of the locks nowhere turn by more than a tenth of a right angle, and one in twenty by a fifth)
    expect(each[each.length >> 1]).toBeLessThan(10);
    expect(each[Math.floor(0.95 * each.length)]).toBeLessThan(20);
  });
  it('falls: past the first bend no lock climbs, and none flies off the figure', () => {
    let up = 0, off = 0;
    points(0, mass, (l, k, p) => {
      if (k > P / 3) up = Math.max(up, p[1] - L.pos[(l * P + k - 1) * 4 + 1]);
      off = Math.max(off, sdfUpper(Math.abs(p[0]), p[1], p[2]));
    });
    expect(up).toBeLessThan(0.003);
    // (a hand's breadth from it at the most: where it stands off the neck below the ears)
    expect(off).toBeLessThan(0.095);
  });
  it('is parted in the middle: from the forehead to the crown both sides grow up to the line, and none crosses it', () => {
    const N = 8, near = [new Array<number>(N).fill(0), new Array<number>(N).fill(0)];
    for (let l = 0; l < loose; l++) {
      const o = l * P * 4, z = (L.pos[o + 2] - HEAD.z0) / S, part = Math.floor(((HAIR.partFront - z) / (HAIR.partFront - HAIR.crown)) * N);
      if (z < HAIR.crown || z > HAIR.partFront) continue;
      // (the side a lock belongs to is the one it hangs on)
      let k = 1;
      while (k < P - 1 && L.out[(l * P + k) * 4 + 3] < 0.05) k++;
      const line = HAIR.part + strays(z), x = L.pos[(l * P + k) * 4] / S - line, side = x > 0 ? 1 : -1, root = side * (L.pos[o] / S - line);
      // (by the crown some of the hair falls straight back)
      if (z > HAIR.crown + 0.025) expect(Math.abs(x), `lock ${l} leaves the parting`).toBeGreaterThan(0.010);
      expect(root, `lock ${l}`).toBeGreaterThan(-0.0075);
      if (root < 0.006) near[side > 0 ? 0 : 1][part]++;
    }
    for (const side of near) for (const [i, n] of side.entries()) expect(n, `roots by the parting, part ${i}`).toBeGreaterThan(5);
  });
  it('leaves the face free: before the eyes, the nose and the mouth there is nothing', () => {
    points(0, L.n, (l, _, __, h) => {
      if (h[2] > 0.05 && h[1] < 0.110 && h[1] > 0.01) expect(Math.abs(h[0]), `lock ${l} at ${h.map((v) => v.toFixed(3))}`).toBeGreaterThan(h[1] > 0.085 ? 0.043 : 0.038);
    });
  });
  it('has a mass that is a whole mesh, clear of the skin and out of the face', () => {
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
  it('keeps within the boxes it is lit by as one round, and its pictures are no larger than any card takes', () => {
    points(0, L.n, (l, k, p) => { const c = p.map((v, a) => Math.floor((v - CORNER[a]) / BOX)); if (c.some((v, a) => v < 0 || v >= BOXES[a])) throw new Error(`lock ${l} outside of them at its point ${k}: ${p}`); });
    // (WebGL 2 promises 2048; Chrome on Android gives 4096 and no more)
    const first = hair.mesh.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>, drawn = first.material.uniforms;
    for (const [name, u] of Object.entries(drawn)) {
      const t = u.value as THREE.DataTexture;
      if (t?.isTexture) expect(Math.max(t.image.width, t.image.height), name).toBeLessThanOrEqual(2048);
    }
    // and they hold every point of every lock where the shader looks for it
    const [, rows, count] = /ivec2 first = ivec2\(\(lock \/ (\d+)\) \* (\d+), lock % \d+\);/.exec(first.material.vertexShader)!.map(Number);
    expect(count).toBe(P);
    for (const [name, data] of [['uLock', L.pos], ['uOut', L.out]] as const) {
      const { data: held, width } = (drawn[name].value as THREE.DataTexture).image as unknown as { data: Float32Array; width: number };
      let wrong = 0;
      for (let l = 0; l < L.n; l++) for (let k = 0; k < P; k++) for (let c = 0; c < 4; c++) if (held[((l % rows) * width + Math.floor(l / rows) * count + k) * 4 + c] !== data[(l * P + k) * 4 + c]) wrong++;
      expect(wrong, name).toBe(0);
    }
  });
  it('keeps the soft light before the face off the skin under it, not off the face, and its shade there has no edge', () => {
    const w = hair.veil, veil = (x: number, y: number, z: number) => { const [a, b, c] = HEAD.at([x / 1000, y / 1000, z / 1000]); return veilAt(w, a, b, c); };
    expect(w.v.every((v) => v >= 0 && v <= 1)).toBe(true);
    // (places 2 mm over the skin: the chin, the cheeks, between the brows, the middle of the forehead; and under the crown)
    for (const p of [[0, 12, 98], [-40, 74, 76], [40, 74, 76], [0, 121, 100], [0, 150, 96]]) expect(veil(p[0], p[1], p[2]), p.join(' ')).toBeGreaterThan(0.85);
    expect(veil(0, 226, 10)).toBeLessThan(0.02);
    // It is known in a box of cells, and the skin that goes out of that has all of the light: so where the skin leaves the box, the shade
    // has to have run out, or the skin to have none of this light. (The box went no further than 24 mm past the hair: the shade of hair
    // that does not hang over the shoulders ended in an edge down the upper arm.)
    const m = new Skinned(underNet()), { rest: r, pos: p, indices, n } = m;
    m.skin(new UpperRig(new Skeleton()), true);
    const inside = Uint8Array.from({ length: n }, (_, v) => +[0, 1, 2].every((k) => { const c = (p[v * 3 + k] - w.o[k]) / w.cell; return c >= 0 && Math.floor(c) < w.n[k] - 1; }));
    let out = 0, most = 0;
    for (let t = 0; t < indices.length; t += 3) for (let e = 0; e < 3; e++) {
      const a = indices[t + e] * 3, b = indices[t + ((e + 1) % 3)], u = Math.min(1, (r[a + 1] - LIT[0]) / (LIT[1] - LIT[0]));
      if (u > 0 && inside[a / 3] && !inside[b]) { out++; most = Math.max(most, (1 - veilAt(w, p[a], p[a + 1], p[a + 2])) * u * u * (3 - 2 * u)); }
    }
    expect(out).toBeGreaterThan(100);
    expect(most, `at ${out} edges`).toBeLessThan(0.1);
    // (nor has it a step on an arm, which let down passes where the figure at rest holds it out)
    const lit = (v: number) => { const u = Math.min(1, Math.max(0, (r[v * 3 + 1] - LIT[0]) / (LIT[1] - LIT[0]))), [x, y, z] = [0, 1, 2].map((k) => p[v * 3 + k] + 0.002 * m.nrm[v * 3 + k]); return 1 - u * u * (3 - 2 * u) * (1 - veilAt(w, x, y, z)); };
    let step = 0;
    for (let t = 0; t < indices.length; t += 3) for (let e = 0; e < 3; e++) {
      const a = indices[t + e], b = indices[t + ((e + 1) % 3)];
      if (Math.abs(p[a * 3]) < 0.17 || p[a * 3 + 1] > 1.30) continue;
      step = Math.max(step, Math.abs(lit(a) - lit(b)) * 0.004 / Math.max(0.004, Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2])));
    }
    expect(step).toBeLessThan(0.12);
  });
  it('rests where it was made, goes with the head above and with the back below when the figure leans, and comes back', () => {
    expect(hair.update(rig, 0, false)).toBe(false);
    const off = () => { let worst = 0; for (let i = 0; i < hair.n * 3; i++) worst = Math.max(worst, Math.abs(hair.pos[i] - rest[i])); return worst; };
    expect(off()).toBeLessThan(1e-6);
    expect(hair.busy).toBe(false);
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
    skel.pelvis.roll = 0;
    skel.update();
    rig.update(skel);
    hair.update(rig, 0, false);
    expect(off()).toBeLessThan(1e-6);
  });
});

// Down, parted in the middle, no bangs. Her left side falls forward: over the ear, before the shoulder and
// down over the chest. Her right side is tucked behind the ear and hangs down the back. (Measured on the
// pictures it was made after: the outline of what is drawn lay within some 10 mm of theirs, seen from
// before her, from behind and from her right.)
describe('the hairstyle she wears', () => {
  const { hair } = wearing('shoulder'), { L, mass, loose, points, end, overEar, at, breadth } = read(hair);

  it('is the first of them', () => {
    expect(Object.keys(HAIRDOS)[0]).toBe('shoulder');
  });
  it('has no bangs: the forehead is open, and the thick hair parts over it and stays off it', () => {
    expect(L.bangs).toBe(0);
    // (how near the middle the thick hair comes before the forehead: 24 mm under the hairline, 45 at half the height of the forehead, more than 52 beside the brows)
    points(0, mass, (l, _, __, h) => {
      if (h[2] > 0.05 && h[1] >= 0.110 && h[1] < 0.170) expect(Math.abs(h[0]), `lock ${l} at ${h.map((v) => v.toFixed(3))}`).toBeGreaterThan(h[1] >= 0.150 ? 0.024 : h[1] >= 0.130 ? 0.038 : 0.048);
    });
  });
  it('falls over the corners of the forehead: what is open of it is an arch, and not the whole breadth between the temples', () => {
    // (147 mm over the chin, at half the height of the forehead, the thick hair comes within 48 mm of the middle on either side: the
    // hairline is 55 to 60 mm out there)
    const within = [9, 9];
    let was: number[] | undefined, of = -1;
    points(0, mass, (l, _, __, h) => {
      for (let t = 0; was && of === l && t < 1; t += 0.125) {
        const [x, y, z] = h.map((v, i) => was![i] + (v - was![i]) * t);
        if (z > 0.04 && Math.abs(y - 0.147) < 0.0015) { const s = x > 0 ? 0 : 1; within[s] = Math.min(within[s], Math.abs(x)); }
      }
      was = h; of = l;
    });
    for (const w of within) expect(w).toBeLessThan(0.0485);
  });
  it('has one thin lock before the forehead on either side, at the edge of that arch, and a few strands beside the cheeks, down to the jaw', () => {
    for (const side of [1, -1]) {
      // (single locks of five hairs and more with a point before the face, beside the middle of it)
      const there: number[] = [];
      let low = 9;
      for (let l = loose; l < L.n; l++) {
        if (L.hairs[l * 4] < 5) continue;
        let least = 9;
        points(l, l + 1, (_, __, ___, h) => { if (h[0] * side > 0.008 && h[0] * side < 0.075 && h[1] > 0.060 && h[1] < 0.165 && h[2] > 0.045) least = Math.min(least, h[1]); });
        if (least < 9) { there.push(l); low = Math.min(low, least); }
      }
      // (few: the lock, four strands by the cheek, and on her right what hangs before the ear. Many thin ones that go apart over the
      // forehead from one place are a fan of wires)
      expect(there.length, `side ${side}`).toBeGreaterThan(3);
      expect(there.length, `side ${side}`).toBeLessThan(16);
      // (down past the cheekbone; and none of them a thick lock)
      expect(low, `side ${side}`).toBeLessThan(0.075);
      for (const l of there) expect(L.hairs[l * 4 + 2], `lock ${l}`).toBeGreaterThanOrEqual(2);
      const nearest = (lo: number, hi: number) => { let m = 9; for (const l of there) points(l, l + 1, (_, __, ___, h) => { if (h[1] > lo && h[1] < hi && h[2] > 0.045) m = Math.min(m, h[0] * side); }); return m; };
      // under the hairline the middle of the forehead is open, 15 mm to either side, and the lock hangs at the edge of the thick hair
      expect(nearest(0.150, 0.170)).toBeGreaterThan(0.015);
      expect(nearest(0.150, 0.170)).toBeLessThan(0.035);
      // over the brow the lock of her right side has turned in, toward the inner end of the brow; that of her left is shorter, and hangs over its arch
      if (side < 0) expect(nearest(0.115, 0.135)).toBeLessThan(0.020);
      else expect(nearest(0.115, 0.135)).toBeGreaterThan(0.028);
      // and beside the eye there is none but at the edge of the face: seen from the side the eye is free
      expect(nearest(0.090, 0.110)).toBeGreaterThan(0.050);
    }
  });
  it('covers her left ear and leaves her right ear free', () => {
    const [left, right] = overEar();
    expect(left.thick).toBeGreaterThan(500);
    expect(right.thick).toBe(0);
    expect(right.fine).toBeLessThan(30);
  });
  it('hangs before her left shoulder and behind her right one', () => {
    const ends = { leftFront: 0, leftBack: 0, rightFront: 0, rightBack: 0 };
    for (let l = 0; l < mass; l++) { const e = end(l); ends[`${e[0] > 0 ? 'left' : 'right'}${e[2] > 0 ? 'Front' : 'Back'}` as keyof typeof ends]++; }
    // (of 2800 locks: 1250 end before her left shoulder, 370 behind it, 1190 behind her right one)
    expect(ends.leftFront).toBeGreaterThan(1000);
    expect(ends.rightBack).toBeGreaterThan(1000);
    expect(ends.leftBack).toBeGreaterThan(250);
    expect(ends.rightFront).toBe(0);
    // under the chin none of it is before her right shoulder
    points(0, mass, (l, _, __, h) => { if (h[0] < 0 && h[1] < -0.06 && h[2] > 0) throw new Error(`lock ${l} before her right shoulder at ${h.map((v) => v.toFixed(3))}`); });
  });
  it('is long, and cut in layers: before the shoulder it comes down over the chest, behind nearly as far', () => {
    const front: number[] = [], back: number[] = [], behindLeft: number[] = [];
    for (let l = 0; l < mass; l++) { const e = end(l); (e[2] > 0 ? front : e[0] < 0 ? back : behindLeft).push(e[1]); }
    for (const e of [front, back, behindLeft]) e.sort((a, b) => a - b);
    // (before the shoulder half of it ends lower than 250 mm under the chin and a tenth lower than 350; behind her right shoulder half lower than 235, a tenth lower than 340; and nothing lower than 420)
    expect(at(front, 0.5)).toBeLessThan(-0.240);
    expect(at(front, 0.1)).toBeLessThan(-0.340);
    expect(at(back, 0.5)).toBeLessThan(-0.220);
    expect(at(back, 0.1)).toBeLessThan(-0.330);
    for (const e of [front, back, behindLeft]) expect(e[0]).toBeGreaterThan(-0.430);
    // (of those that hang free no more than three in ten end within any 30 mm: ends side by side at one height are an edge)
    for (const e of [front, back, behindLeft]) {
      const low = e.filter((y) => y < -0.140);
      expect(low.length).toBeGreaterThan(300);
      for (const y of low) expect(low.filter((v) => v >= y && v < y + 0.030).length / low.length, `${Math.round(-1000 * y)} mm under the chin`).toBeLessThan(0.30);
    }
  });
  it('has the outline it was drawn to: close to the head beside the face, out over her left shoulder below, and in to the middle of her back on her right', () => {
    // (millimetres across, where the thick hair lies at heights over the chin: from her right to her left, all of it but a fiftieth at either side.
    // Beside the eyes and the chin that is some 25 mm off the skull and the neck's breadth off the neck: seen from before her the hair is 105 to
    // 110 mm from the middle there with the single hairs about it, which is what the pictures it is made after show.)
    for (const [y, right, left] of [[100, -100, 104], [0, -94, 106], [-100, -115, 166], [-200, -84, 185], [-300, -77, 193]]) {
      const [lo, hi] = breadth(y / 1000);
      expect(Math.abs(1000 * lo - right), `her right at ${y}: ${(1000 * lo).toFixed(0)}`).toBeLessThan(10);
      expect(Math.abs(1000 * hi - left), `her left at ${y}: ${(1000 * hi).toFixed(0)}`).toBeLessThan(10);
    }
  });
  it('is tousled: more single hairs leave the mass than of hair that is combed, and nothing else differs for that', () => {
    const combed = makeHair(towardLamps(), FACE_LIGHT, { ...HAIRDOS.shoulder, wild: undefined }).locks;
    expect(HAIRDOS.shoulder.wild!.more).toBe(200);
    expect(L.loose - combed.loose).toBe(200);
    expect(combed.n - combed.loose).toBe(loose);
    let differs = 0;
    for (let i = 0; i < loose * P * 4; i += 4) for (let c = 0; c < 3; c++) if (combed.pos[i + c] !== L.pos[i + c]) differs++;
    expect(differs).toBe(0);
  });
  it('is the same hair every time it is made', () => {
    const again = makeHair(towardLamps(), FACE_LIGHT, HAIRDOS.shoulder).locks;
    expect(again.n).toBe(L.n);
    for (const k of ['pos', 'out', 'light', 'size', 'hairs', 'rank'] as const) {
      let differs = 0;
      for (let i = 0; i < L[k].length; i++) if (again[k][i] !== L[k][i]) differs++;
      expect(differs, k).toBe(0);
    }
  });
});

// Behind both ears and down the back, in one sheet that runs out to a point: before the shoulders there is nothing of it.
describe('the hairstyle down the back', () => {
  const { hair } = wearing('back'), { L, mass, points, end, overEar, at, breadth } = read(hair);

  it('has no bangs, and leaves both ears free', () => {
    expect(L.bangs).toBe(0);
    // (but for the short hairs of the temple that come down over the top of it: three strands or so, 45 hairs at the most)
    for (const ear of overEar()) { expect(ear.thick).toBe(0); expect(ear.fine).toBeLessThan(45); }
  });
  it('hangs behind both shoulders: under the chin none of it is before them', () => {
    for (let l = 0; l < mass; l++) expect(end(l)[2], `lock ${l}`).toBeLessThan(0);
    points(0, mass, (l, _, __, h) => { if (h[1] < -0.06 && h[2] > 0) throw new Error(`lock ${l} before a shoulder at ${h.map((v) => v.toFixed(3))}`); });
  });
  it('is as broad on the one side as on the other, and runs out to one point in the middle of the back', () => {
    const wide: number[] = [];
    for (const y of [100, 0, -100, -200, -300]) {
      const [lo, hi] = breadth(y / 1000);
      // (within 15 mm: the two sides do not hang quite alike)
      expect(Math.abs(hi + lo), `at ${y}: ${(1000 * lo).toFixed(0)} ${(1000 * hi).toFixed(0)}`).toBeLessThan(0.015);
      wide.push(hi - lo);
    }
    // (200 mm beside the face, 245 where it lies on the shoulders, 180 a hand's breadth below them and 170 two)
    expect(wide[0]).toBeLessThan(0.215);
    expect(wide[1]).toBeLessThan(0.215);
    expect(wide[2]).toBeGreaterThan(0.235);
    expect(wide[3]).toBeLessThan(wide[2] - 0.05);
    expect(wide[4]).toBeLessThan(wide[3]);
    // the lowest hundredth of the ends: 390 to 420 mm under the chin, within 60 mm of the middle
    const ends = Array.from({ length: mass }, (_, l) => end(l)).sort((a, b) => a[1] - b[1]), low = ends.slice(0, Math.ceil(mass / 100));
    expect(low[0][1]).toBeGreaterThan(-0.430);
    expect(low[low.length - 1][1]).toBeLessThan(-0.380);
    for (const e of low) expect(Math.abs(e[0])).toBeLessThan(0.060);
    // (and half of it ends lower than 220 mm under the chin)
    expect(at(ends.map((e) => e[1]), 0.5)).toBeLessThan(-0.220);
  });
});

describe('which hairstyle she wears', () => {
  const g = globalThis as { __LONGING_HAIR__?: string; location?: { search?: string } };
  const was = { hair: g.__LONGING_HAIR__, location: g.location };
  afterEach(() => { g.__LONGING_HAIR__ = was.hair; g.location = was.location; if (was.hair === undefined) delete g.__LONGING_HAIR__; if (was.location === undefined) delete g.location; });

  it('is the first of them unless another is asked for', () => {
    delete g.__LONGING_HAIR__;
    delete g.location;
    expect(pickHairdo()).toBe('shoulder');
    g.location = { search: '' };
    expect(pickHairdo()).toBe('shoulder');
  });
  it('is the one the address of the page names, if there is such a one', () => {
    delete g.__LONGING_HAIR__;
    g.location = { search: '?hair=back' };
    expect(pickHairdo()).toBe('back');
    g.location = { search: '?figure=slim&hair=curtain' };
    expect(pickHairdo()).toBe('curtain');
    for (const search of ['?hair=', '?hair=bob', '?hair=toString', '?hair=__proto__', '?hairs=back']) { g.location = { search }; expect(pickHairdo(), search).toBe('shoulder'); }
  });
  it('is the one a worker is told, which has no address', () => {
    delete g.location;
    g.__LONGING_HAIR__ = 'back';
    expect(pickHairdo()).toBe('back');
    g.__LONGING_HAIR__ = 'none of them';
    expect(pickHairdo()).toBe('shoulder');
  });
  it('has a name to choose it by, each its own, in the order in which they are kept', () => {
    expect(HAIRDO_NAMES.map((h) => h.id)).toEqual(Object.keys(HAIRDOS));
    expect(new Set(HAIRDO_NAMES.map((h) => h.name)).size).toBe(HAIRDO_NAMES.length);
    for (const h of HAIRDO_NAMES) expect(h.name.length).toBeGreaterThan(0);
  });
});
