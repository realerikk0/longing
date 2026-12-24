import * as THREE from 'three';
import { expect, it } from 'vitest';
import { RayTree, WALK, type RayPart } from '../src/render/rayTree';

/** a fixed sequence of random numbers */
function dice(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** a sheet of cloth or skin, bent: `u` by `v` places, from (x0, y0) on */
function sheet(u: number, v: number, z: number, x0 = 0, y0 = 0): RayPart & { index: Uint32Array } {
  const pos = new Float32Array(u * v * 3), index: number[] = [];
  for (let j = 0; j < v; j++) for (let i = 0; i < u; i++) pos.set([x0 + i * 0.01, y0 + j * 0.01, z + 0.02 * Math.sin(i * 0.4) * Math.cos(j * 0.3)], (j * u + i) * 3);
  for (let j = 0; j + 1 < v; j++) for (let i = 0; i + 1 < u; i++) { const a = j * u + i; index.push(a, a + 1, a + u, a + 1, a + u + 1, a + u); }
  return { pos, index: Uint32Array.from(index), count: index.length };
}

/** what the card reads: the walk of render/rayTree.ts over the same numbers, step for step (the lines it is made of are held further down). `stack`: the longest list it kept */
function walk(tree: RayTree, o: THREE.Vector3, d: THREE.Vector3, tmax: number) {
  const { uNodes, uTris, uVerts } = tree.uniforms, box = uNodes.value!.image.data as Float32Array, tri = uTris.value!.image.data as unknown as Uint32Array, at = uVerts.value!.image.data as Float32Array;
  const still: number[] = [], got = { dist: Infinity, hit: [] as number[], who: 0, tested: [] as number[], stack: 0 };
  const inside = (k: number) => {
    let a = 0, b = Math.min(tmax, got.dist);
    for (let c = 0; c < 3; c++) {
      const e = d.getComponent(c), p = (box[k + c] - o.getComponent(c)) / e, q = (box[k + 4 + c] - o.getComponent(c)) / e;
      a = Math.max(a, Math.min(p, q)); b = Math.min(b, Math.max(p, q));
    }
    return a <= b ? a : -1;
  };
  const v = (i: number) => new THREE.Vector3(at[i * 4], at[i * 4 + 1], at[i * 4 + 2]), ray = new THREE.Ray(o, d), meet = new THREE.Vector3();
  let node = 0;
  for (;;) {
    if (node >= 0) {
      const a = inside(node * 16), b = inside(node * 16 + 8), l = box[node * 16 + 3], r = box[node * 16 + 11];
      if (a >= 0 && b >= 0) { still.push(a <= b ? r : l); got.stack = Math.max(got.stack, still.length); node = a <= b ? l : r; continue; }
      if (a >= 0 || b >= 0) { node = a >= 0 ? l : r; continue; }
    } else {
      for (let i = -1 - node; ; i++) {
        got.tested.push(i);
        const f = [tri[i * 4], tri[i * 4 + 1], tri[i * 4 + 2]];
        if (ray.intersectTriangle(v(f[0]), v(f[1]), v(f[2]), false, meet)) {
          const dist = meet.distanceTo(o);
          if (dist < Math.min(tmax, got.dist)) { got.dist = dist; got.hit = f; got.who = at[f[0] * 4 + 3]; }
        }
        if (tri[i * 4 + 3]) break;
      }
    }
    if (!still.length) return got;
    node = still.pop()!;
  }
}
/** the same, asking every triangle */
function every(parts: RayPart[], o: THREE.Vector3, d: THREE.Vector3, tmax: number) {
  let best = Infinity, part = -1;
  const ray = new THREE.Ray(o, d), meet = new THREE.Vector3(), v = (p: RayPart, i: number) => new THREE.Vector3().fromArray(p.pos, p.index[i] * 3);
  parts.forEach((p, q) => {
    for (let i = 0; i < p.count; i += 3) if (ray.intersectTriangle(v(p, i), v(p, i + 1), v(p, i + 2), false, meet)) { const dist = meet.distanceTo(o); if (dist < Math.min(tmax, best)) { best = dist; part = q; } }
  });
  return { dist: best, part };
}
const figure = () => {
  const skin = sheet(40, 60, 0), arm = sheet(12, 30, 0.12, 0.1, 0.2), skirt = { ...sheet(50, 25, 0.06, -0.05, 0.1), cut: true };
  return [{ ...skin, skin: Int32Array.from({ length: 2400 }, (_, i) => i) }, { ...arm, skin: Int32Array.from({ length: 360 }, (_, i) => 5000 + i) }, skirt];
};
/** rays from about the sheets, any way */
function* rays(n: number, seed = 1): Generator<[THREE.Vector3, THREE.Vector3, number]> {
  const r = dice(seed);
  for (let i = 0; i < n; i++) yield [new THREE.Vector3(0.5 * r() - 0.05, 0.7 * r() - 0.05, 0.3 * r() - 0.08), new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), 0.05 + 0.8 * r()];
}
const agrees = (tree: RayTree, parts: RayPart[], n = 400) => {
  const from = parts.map((_, i) => parts.slice(0, i).reduce((a, p) => a + p.pos.length / 3, 0));
  let hits = 0, tested = 0;
  for (const [o, d, tmax] of rays(n)) {
    const a = walk(tree, o, d, tmax), b = every(parts, o, d, tmax);
    expect(a.dist).toBeCloseTo(b.dist, 5);
    tested += a.tested.length;
    if (b.part < 0) continue;
    hits++;
    const p = parts[b.part], v = a.hit[0] - from[b.part];
    expect(a.who).toBe(p.skin ? p.skin[v] : -1);
  }
  expect(hits).toBeGreaterThan(n / 8);
  // (and it is a tree: of some seven thousand triangles a ray has to ask one or two)
  expect(tested / n).toBeLessThan(3);
};

it('finds on every ray the triangle that asking all of them does', () => {
  const tree = new RayTree(), parts = figure();
  tree.build(parts);
  agrees(tree, parts);
  // each triangle of each mesh hangs in it once, in one leaf
  const tri = tree.uniforms.uTris.value!.image.data as unknown as Uint32Array, box = tree.uniforms.uNodes.value!.image.data as Float32Array, seen = new Set<string>(), first = new Set<number>();
  let met = 0;
  for (let k = 0; k < tree.nodes * 2; k++) if (box[k * 8 + 3] < 0) {
    expect(first.has(box[k * 8 + 3])).toBe(false);
    first.add(box[k * 8 + 3]);
    for (let i = -1 - box[k * 8 + 3]; ; i++) { met++; seen.add([tri[i * 4], tri[i * 4 + 1], tri[i * 4 + 2]].sort((a, b) => a - b).join()); if (tri[i * 4 + 3]) break; }
  }
  expect(seen.size).toBe(parts.reduce((a, p) => a + p.count / 3, 0));
  expect(met).toBe(seen.size);
});

// (The walk above is told in the language of these tests. This is what the card is given, where one letter makes another walk of it.)
it('walks on the card as it does here', () => {
  for (const line of [
    // where a number stands: textures 1024 texels across, four texels to a node
    'vec4 vertexAt(uint i) { return texelFetch(uVerts, ivec2(i & 1023u, i >> 10u), 0); }',
    'ivec2 c = ivec2((at << 2) & 1023, at >> 8);',
    'vec4 a0 = texelFetch(uNodes, c, 0), a1 = texelFetch(uNodes, c + ivec2(1, 0), 0), b0 = texelFetch(uNodes, c + ivec2(2, 0), 0), b1 = texelFetch(uNodes, c + ivec2(3, 0), 0);',
    'uvec4 f = texelFetch(uTris, ivec2(i & 1023, i >> 10), 0);',
    // of two boxes the nearer one first, and the other on the list; of one, that one
    'still[left++] = int(a <= b ? b0.w : a0.w);',
    'at = int(a <= b ? a0.w : b0.w);',
    'if (inA || inB) { at = int(inA ? a0.w : b0.w); continue; }',
    'if (f.w == 1u) break;',
    'at = still[--left];',
    // cloth close to where a ray starts lets it through, skin does not
    'dist > (a.w >= 0.0 ? 0.0 : uClothThru) && dist < tmax)',
  ]) expect(WALK.split(line), line).toHaveLength(line.startsWith('vec4 vertexAt') ? 2 : 3);
  expect(WALK).toContain('int still[32], left = 0, at = 0;');
});

it('goes with the meshes when it is fitted, its boxes no larger than they have to be', () => {
  const tree = new RayTree(), parts = figure(), r = dice(7);
  tree.build(parts);
  let o = 0;
  for (const p of parts) {
    for (let v = 0; v < p.pos.length; v += 3) { p.pos[v] += 0.03 * Math.sin(p.pos[v + 1] * 20); p.pos[v + 2] += 0.002 * r(); }
    tree.pos.set(p.pos, o);
    o += p.pos.length;
  }
  // (what the card is not told of it does not take)
  const { uNodes, uVerts, uTris } = tree.uniforms, told = () => [uNodes, uVerts, uTris].map((u) => u.value!.version), was = told();
  tree.fit();
  expect(told()).toEqual([was[0] + 1, was[1] + 1, was[2]]);
  agrees(tree, parts);
  const box = tree.uniforms.uNodes.value!.image.data as Float32Array, all = new THREE.Box3();
  for (const p of parts) all.union(new THREE.Box3().setFromArray(p.pos));
  for (let c = 0; c < 3; c++) {
    expect(Math.min(box[c], box[8 + c])).toBeCloseTo(all.min.getComponent(c), 6);
    expect(Math.max(box[4 + c], box[12 + c])).toBeCloseTo(all.max.getComponent(c), 6);
  }
});

it('takes a cut skirt anew and leaves the figure as it is shared out', () => {
  const tree = new RayTree(), parts = figure(), skirt = parts[2] as RayPart & { index: Uint32Array };
  tree.build(parts);
  const figureTris = (parts[0].count + parts[1].count) / 3, list = () => (tree.uniforms.uTris.value!.image.data as unknown as Uint32Array), was = list().slice(0, figureTris * 4), texture = tree.uniforms.uTris.value;
  // (half of its triangles gone: a ray goes through where they were, whether or not it was told that the skirt had been cut)
  skirt.count = skirt.index.length / 6 - ((skirt.index.length / 6) % 3);
  tree.build(parts, false);
  agrees(tree, parts);
  // (the figure has turned about meanwhile: shared out anew, its triangles would lie in another order)
  for (const p of parts) for (let v = 0; v < p.pos.length; v += 3) p.pos[v] = 0.4 - p.pos[v];
  tree.build(parts);
  agrees(tree, parts);
  expect([...list().slice(0, figureTris * 4)]).toEqual([...was]);
  expect(tree.uniforms.uTris.value).toBe(texture);
  // the same number of triangles, but others: it is told so
  skirt.index.copyWithin(0, skirt.count, skirt.count * 2);
  tree.build(parts);
  agrees(tree, parts);
  // nothing left of it
  skirt.count = 0;
  tree.build(parts);
  for (const [o, d, tmax] of rays(200, 3)) expect(walk(tree, o, d, tmax).dist).toBeCloseTo(every(parts.slice(0, 2), o, d, tmax).dist, 5);
  // and taken off
  tree.build(parts.slice(0, 2));
  agrees(tree, parts.slice(0, 2));
});

it('holds one mesh as well as many, and keeps its lists short enough for the card', () => {
  const tree = new RayTree(), one = sheet(2, 2, 0.05, 0.1, 0.1);
  tree.build([one]);
  const o = new THREE.Vector3(0.104, 0.104, 0), d = new THREE.Vector3(0.01, 0.01, 1).normalize();
  expect(walk(tree, o, d, 1).dist).toBeCloseTo(every([one], o, d, 1).dist, 5);
  // triangles strung along a line, each twice as far out as the last, so that each step parts off one or two of them: as
  // lopsided as a tree gets. A ray along that line meets all its boxes, and it is there four times over
  const n = 90, pos = new Float32Array(n * 9), index = Uint32Array.from({ length: n * 3 }, (_, i) => i);
  for (let t = 0; t < n; t++) { const x = 2 ** t; pos.set([x, 0, -x * 0.01, x * 1.01, 0, x * 0.01, x, x * 0.01, 0], t * 9); }
  tree.build(Array.from({ length: 4 }, () => ({ pos, index, count: n * 3 })));
  const deepest = walk(tree, new THREE.Vector3(-1, 0, 0), new THREE.Vector3(1, 1e-6, 1e-6), 1e30).stack;
  expect(deepest).toBeGreaterThan(20);
  expect(deepest).toBeLessThanOrEqual(32);
});
