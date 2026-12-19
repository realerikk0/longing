import type * as THREE from 'three';
import { expect, it } from 'vitest';
import { RAY_W, Rays } from '../src/render/rays';

// Run the real BVH and draw scheduler. Model a step in visibility with one scalar per
// interleaved group of rows, using the weights and slice selection sent to the shader.
function scene() {
  const pos = new Float32Array(RAY_W * 4 * 3), nrm = new Float32Array(pos.length);
  pos[3] = pos[7] = 1;
  for (let j = 2; j < nrm.length; j += 3) nrm[j] = 1;
  const index = [0, 1, 2];
  const body = { pos, index, count: 3 }, skirt = { pos: pos.slice(0, 9), index: index.slice(), count: 3 };
  const parts = [body];
  const rows = [new Float64Array(4), new Float64Array(4)];
  const passes: { first: number; rounds: number; slices: number; keep: number }[] = [];
  let visibility = 1;
  const renderer = {
    extensions: { has: () => true },
    getRenderTarget: () => null,
    setRenderTarget() {},
    render(scene: THREE.Scene) {
      const u = (scene.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material.uniforms;
      const kind = u.uKind.value, keep = u.uKeep.value, slices = u.uSlices.value;
      if (kind === 0) passes.push({ first: u.uFirst.value, rounds: u.uRounds.value, slices, keep });
      for (let i = u.uSlice.value; i < 4; i += slices) {
        rows[kind][i] = rows[kind][i] * keep + visibility * (1 - keep);
      }
    },
  } as unknown as THREE.WebGLRenderer;
  const rays = new Rays(renderer, pos, nrm, () => parts);
  return {
    rays, parts, skirt, rows, passes,
    setLight(v: number) { visibility = v; },
    draw(dx = 0) { pos[0] += dx; rays.update(renderer); },
    settle() { rays.settle(renderer); },
  };
}

it('refreshes every row of both probes when occluders appear, disappear or are reindexed', () => {
  const s = scene();
  s.settle();
  expect(s.rays.pending).toBe(false);
  expect(s.rays.uniforms.uRtW.value).toBe(1);
  for (const row of s.rows) expect([...row]).toEqual([1, 1, 1, 1]);
  for (const light of [0, 0.5, 1]) {
    if (light === 0) s.parts.push(s.skirt);
    if (light === 0.5) {
      s.skirt.index.reverse();
      s.rays.reshape();
      expect(s.rays.pending).toBe(true);
    }
    if (light === 1) s.parts.pop();
    s.setLight(light);
    s.draw();
    expect(s.passes.at(-1)).toMatchObject({ first: 0, slices: 1, keep: 0 });
    expect(s.rays.uniforms.uRtW.value).toBe(0);
    for (const row of s.rows) expect([...row]).toEqual(new Array(4).fill(light));
    s.settle();
    expect(s.rays.uniforms.uRtW.value).toBe(1);
    for (const row of s.rows) expect([...row]).toEqual(new Array(4).fill(light));
  }
});

it('starts clean after changes to ray tracing or the shadow source, even mid-motion', () => {
  const s = scene();
  s.settle();
  s.draw(0.005);
  s.rays.on = false;
  const draws = s.passes.length;
  s.draw(0.005);
  expect(s.passes).toHaveLength(draws);
  expect(s.rays.pending).toBe(false);
  expect(s.rays.uniforms.uRtW.value).toBe(0);
  s.rays.on = true;
  expect(s.rays.pending).toBe(true);
  s.setLight(0);
  s.draw(0.005);
  expect(s.rays.skin.pos.image.data?.[0]).toBe(s.parts[0].pos[0]);
  for (const row of s.rows) expect([...row]).toEqual([0, 0, 0, 0]);
  for (let i = 0; i < 28; i++) s.draw(0.005);
  expect(s.rays.uniforms.uRtW.value).toBe(1);
  s.rays.lightScale *= 0.5;
  s.setLight(1);
  s.draw(0.005);
  expect(s.rays.uniforms.uRtW.value).toBe(0);
  for (const row of s.rows) expect([...row]).toEqual([1, 1, 1, 1]);
});

it('shortens history for larger motion and keeps the one-in-four ray budget', () => {
  for (const dx of [0.0001, 0.005]) {
    const s = scene();
    s.settle();
    s.setLight(0);
    s.passes.length = 0;
    for (let i = 0; i < 36; i++) s.draw(dx);
    expect(s.passes).toHaveLength(36);
    expect(s.passes.every(p => p.rounds === 1 && p.slices === 4)).toBe(true);
    expect(s.passes.map(p => p.first)).toEqual(Array.from({ length: 36 }, (_, i) => 96 + Math.floor(i / 4)));
    for (const row of s.rows) {
      expect(Math.max(...row)).toBeLessThan(dx > 0.001 ? 0.003 : 0.12);
      expect(Math.min(...row)).toBeGreaterThan(dx > 0.001 ? 0 : 0.10);
    }
  }
});

it('retires moving samples at rest and skips the sample used by an unfinished slice cycle', () => {
  const s = scene();
  s.settle();
  s.setLight(0);
  s.draw(0.0001);
  s.draw(0.0001);
  const last = s.passes.at(-1)!;
  s.draw();
  expect(s.passes.at(-1)).toMatchObject({ first: last.first + 1, slices: 1 });
  expect(s.rays.uniforms.uRtW.value).toBe(1);
  s.settle();
  for (const row of s.rows) expect(Math.max(...row)).toBeLessThan(0.0014);
  const n = s.passes.length;
  s.draw();
  expect(s.passes).toHaveLength(n);
});
