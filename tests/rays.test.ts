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
  const body = { pos: pos.subarray(0, RAY_W * 3), index, count: 3 }, skirt = { pos: pos.slice(0, 9), index: index.slice(), count: 3 };
  const parts = [body];
  const rows = [new Float64Array(4), new Float64Array(4)];
  const passes: { first: number; rounds: number; slices: number; keep: number; hands: number; which: number[]; calm: { wait: number; row: number; keep: number; first: number } }[] = [];
  let visibility = 1, glsl = '';
  const renderer = {
    extensions: { has: () => true },
    getRenderTarget: () => null,
    setRenderTarget() {},
    render(scene: THREE.Scene) {
      const { uniforms: u, fragmentShader } = (scene.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material;
      glsl = fragmentShader;
      const kind = u.uKind.value, keep = u.uKeep.value, slices = u.uSlices.value;
      const wait = slices * u.uSlower.value, calm = { wait, row: u.uTick.value % wait, keep: u.uKeepCalm.value, first: u.uFirstCalm.value };
      if (kind === 0) passes.push({ first: u.uFirst.value, rounds: u.uRounds.value, slices, keep, hands: u.uKeepHands.value, which: u.uHands.value.toArray(), calm });
      for (let i = u.uSlice.value; i < 4; i += slices) {
        rows[kind][i] = rows[kind][i] * keep + visibility * (1 - keep);
      }
    },
  } as unknown as THREE.WebGLRenderer;
  const rays = new Rays(renderer, pos, nrm, () => parts);
  return {
    rays, parts, skirt, rows, passes,
    /** the source of the shader */
    get glsl() { return glsl; },
    setLight(v: number) { visibility = v; },
    /** a place on the hands (the last row) goes so far, and nothing else */
    wave(dx: number) { for (let v = RAY_W * 3; v < RAY_W * 4; v++) pos[v * 3] += dx; rays.update(renderer); },
    draw(dx = 0) { pos[0] += dx; rays.update(renderer); },
    /** the cloth alone moves */
    swing(dx: number) { skirt.pos[0] += dx; rays.update(renderer); },
    /** the cloth is cut: the same parts, with other triangles */
    tear() { skirt.index.reverse(); rays.reshape(); rays.update(renderer); },
    settle() { rays.settle(renderer); },
  };
}

it('refreshes every row of both probes when occluders appear or disappear', () => {
  const s = scene();
  s.settle();
  expect(s.rays.pending).toBe(false);
  expect(s.rays.uniforms.uRtW.value).toBe(1);
  for (const row of s.rows) expect([...row]).toEqual([1, 1, 1, 1]);
  for (const light of [0, 1]) {
    if (light === 0) s.parts.push(s.skirt);
    else s.parts.pop();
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

it('does not fall back to the guesses while the cloth is being torn, and lets go of the old light after', () => {
  const s = scene();
  s.parts.push(s.skirt);
  s.settle();
  s.passes.length = 0;
  s.setLight(0);
  for (let i = 0; i < 30; i++) {
    s.tear();
    expect(s.rays.uniforms.uRtW.value).toBe(1);
  }
  // (at the price of any other motion: a cut at every picture must not send every ray at once)
  expect(s.passes).toHaveLength(30);
  expect(s.passes.every(p => p.rounds === 1 && p.slices === 4 && p.keep > 0)).toBe(true);
  s.settle();
  for (const row of s.rows) expect(Math.max(...row)).toBeLessThan(0.0014);
});

it('traces a single cut at rest anew without a flash of the guesses', () => {
  const s = scene();
  s.parts.push(s.skirt);
  s.settle();
  s.setLight(0);
  s.tear();
  expect(s.rays.uniforms.uRtW.value).toBe(1);
  expect(s.rays.pending).toBe(true);
  let pictures = 0;
  while (s.rays.pending && pictures < 100) {
    s.draw();
    expect(s.rays.uniforms.uRtW.value).toBe(1);
    pictures++;
  }
  expect(pictures).toBeLessThan(60);
  for (const row of s.rows) expect(Math.max(...row)).toBeLessThan(0.0014);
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

it('shortens the history of the skin with its own motion only, within the one-in-four ray budget', () => {
  // what a step in the light leaves after nine passes of each row, for a window of n rays
  const left = (n: number) => (n / (n + 1)) ** 9;
  const cases: ['draw' | 'swing', number, number][] = [['draw', 0.0001, 11.3], ['draw', 0.005, 4], ['swing', 0.005, 12]];
  for (const [move, dx, window] of cases) {
    const s = scene();
    s.parts.push(s.skirt);
    s.settle();
    s.setLight(0);
    s.passes.length = 0;
    for (let i = 0; i < 36; i++) s[move](dx);
    expect(s.passes).toHaveLength(36);
    expect(s.passes.every(p => p.rounds === 1 && p.slices === 4)).toBe(true);
    expect(s.passes.map(p => p.first)).toEqual(Array.from({ length: 36 }, (_, i) => 96 + Math.floor(i / 4)));
    for (const v of s.rows[0]) expect(Math.abs(v - left(window))).toBeLessThan(0.02);
    // The floor stands still whatever moves over it.
    for (const v of s.rows[1]) expect(Math.abs(v - left(12))).toBeLessThan(0.02);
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

// The rows where the light changes slowly: neck, face and hands. She breathes for as long as she
// lives, so what they show while things move is what one sees of them.
it('keeps the light above the waist over many more rays while things move, and sends them seldom', () => {
  const s = scene(), ROWS = 16, sent = new Int32Array(ROWS), seen: number[][] = Array.from({ length: ROWS }, () => []);
  s.draw();
  // (which rows these are is the shader's to say)
  for (const line of [
    'bool calm = uKind == 0 && c.y >= uCalm;',
    'int wait = uSlices * (calm ? uSlower : 1);',
    'if (c.y % wait != (calm ? uTick % wait : uSlice)) { out0 = was0; out1 = was1; return; }',
    'float first = calm ? uFirstCalm : uFirst, keep = !calm ? uKeep : id >= uHands.x && id < uHands.y ? uKeepHands : uKeepCalm;',
  ]) expect(s.glsl).toContain(line);
  const pictures = (n: number, dx: number) => {
    sent.fill(0);
    seen.forEach((l) => (l.length = 0));
    for (let i = 0; i < n; i++) {
      s.draw(dx);
      // (as the shader picks its rows)
      const { wait, row, first } = s.passes.at(-1)!.calm;
      for (let r = row; r < ROWS; r += wait) { sent[r]++; seen[r].push(first); }
    }
  };
  // from the start each row gets its rays as often as those of the legs do, until it has had enough of them
  s.draw();
  pictures(4 * 38, 0.0001);
  expect([...sent]).toEqual(new Array(ROWS).fill(38));
  expect(s.rays.skin.n).toBeLessThan(13);
  expect(s.rays.skin.calm).toBeGreaterThan(38);
  // then a quarter as often, and one ray changes a place by no more than a fortieth
  pictures(64, 0.0001);
  pictures(16 * 12, 0.0001);
  expect([...sent]).toEqual(new Array(ROWS).fill(12));
  expect(s.passes.at(-1)!.calm.keep).toBeGreaterThan(1 - 1 / 40);
  // no step of the sequence is left out or sent twice
  for (const l of seen) for (let i = 1; i < l.length; i++) expect(l[i]).toBe(l[i - 1] + 1);
  // a fast motion shortens it, but not to a handful
  pictures(64, 0.005);
  expect(s.rays.skin.n).toBeLessThan(6);
  expect(s.rays.skin.calm).toBeGreaterThan(20);
  expect(s.rays.skin.calm).toBeLessThan(26);
  // and at rest it does not start over from a few rays
  s.draw();
  expect(s.passes.at(-1)!.calm.keep).toBeGreaterThan(0.85);
  s.settle();
  expect(s.rays.pending).toBe(false);
  expect(s.rays.skin.calm).toBeGreaterThanOrEqual(96);
});

it('lets the light on a hand that moves follow four times as soon as that on the face', () => {
  const s = scene();
  s.rays.calmFrom = RAY_W;
  // (they begin and end where they do, and not with a row: points of a hand that went with the face were lit
  // as it had been for seconds after the rest of it)
  s.rays.hands = [RAY_W * 3 - 50, RAY_W * 4 - 7];
  s.draw();
  expect(s.passes.at(-1)!.which).toEqual([RAY_W * 3 - 50, RAY_W * 4 - 7]);
  s.rays.hands = [RAY_W * 3, RAY_W * 4];
  s.settle();
  const after = (n: number, dx: number) => { for (let i = 0; i < n; i++) { s.wave(dx); s.parts[0].pos[0] += 0.0001; } return s.passes.at(-1)!; };
  // she breathes: what a ray changes is no more on the hands than on the face
  let last = after(160, 0.00005);
  expect(last.hands).toBeGreaterThan(1 - 1 / 40);
  expect(last.calm.keep).toBeGreaterThan(1 - 1 / 40);
  // an arm swings: the hands keep no more than a dozen rays, the face all it had
  last = after(32, 0.006);
  expect(last.hands).toBeLessThan(12.5 / 13.5);
  expect(last.hands).toBeGreaterThan(11 / 12.5);
  expect(last.calm.keep).toBeGreaterThan(1 - 1 / 40);
});

it('sends all its rays anew when what they had found is lost with the graphics card', () => {
  const s = scene();
  s.settle();
  expect(s.rays.pending).toBe(false);
  s.passes.length = 0;
  s.rays.forget();
  expect(s.rays.pending).toBe(true);
  expect(s.rays.uniforms.uRtW.value).toBe(0);
  s.setLight(0);
  s.draw();
  expect(s.passes[0]).toMatchObject({ slices: 1, keep: 0 });
  s.settle();
  for (const row of s.rows) expect([...row]).toEqual([0, 0, 0, 0]);
});
