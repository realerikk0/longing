import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { BodyMesh, J_TOES, NR, NU } from '../src/body/bodyMesh';
import { RAY_VERTEX, RAY_W, Rays, rayFloor } from '../src/render/rays';

// Run the real tree and the real order of the pictures. How far a step in the light has come through is
// modelled with four numbers, one for each picture of a turn, by the weights and the slice that the shader
// is sent. (Which points send which rays in a picture is told by the shader itself: see further down.)
function scene() {
  const pos = new Float32Array(RAY_W * 4 * 3), nrm = new Float32Array(pos.length);
  pos[3] = pos[7] = 1;
  for (let j = 2; j < nrm.length; j += 3) nrm[j] = 1;
  const index = [0, 1, 2];
  const body = { pos: pos.subarray(0, RAY_W * 3), index, count: 3 }, skirt = { pos: pos.slice(0, 9), index: index.slice(), count: 3, cut: true };
  const parts = [body];
  const rows = [new Float64Array(4), new Float64Array(4)];
  const passes: { first: number; rounds: number; slices: number; slice: number; keep: number; hands: number; which: number[]; calm: { from: number; slower: number; tick: number; keep: number; first: number } }[] = [], floor: { keep: number; even: number }[] = [];
  let visibility = 1, glsl = '';
  const renderer = {
    extensions: { has: () => true },
    getRenderTarget: () => null,
    setRenderTarget() {},
    render(scene: THREE.Scene) {
      const { uniforms: u, fragmentShader } = (scene.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material;
      glsl = fragmentShader;
      const kind = u.uKind.value, keep = u.uKeep.value, slices = u.uSlices.value;
      const calm = { from: u.uCalm.value, slower: u.uSlower.value, tick: u.uTick.value, keep: u.uKeepCalm.value, first: u.uFirstCalm.value };
      if (kind === 0) passes.push({ first: u.uFirst.value, rounds: u.uRounds.value, slices, slice: u.uSlice.value, keep, hands: u.uKeepHands.value, which: u.uHands.value.toArray(), calm });
      else floor.push({ keep, even: u.uEven.value });
      for (let i = u.uSlice.value; i < 4; i += slices) {
        rows[kind][i] = rows[kind][i] * keep + visibility * (1 - keep);
      }
    },
  } as unknown as THREE.WebGLRenderer;
  const rays = new Rays(renderer, pos, nrm, () => parts);
  return {
    rays, parts, skirt, rows, passes,
    /** what the rays from the floor are kept over, and how much of a mean over the points round about is drawn of them */
    floor,
    /** the source of the shader */
    get glsl() { return glsl; },
    setLight(v: number) { visibility = v; },
    /** a place on the hands (the last row) goes so far, and nothing else */
    wave(dx: number) { for (let v = RAY_W * 3; v < RAY_W * 4; v++) pos[v * 3] += dx; rays.update(renderer); },
    draw(dx = 0) { pos[0] += dx; rays.update(renderer); },
    /** the cloth alone moves */
    swing(dx: number) { skirt.pos[0] += dx; rays.update(renderer); },
    /** the cloth is cut: the same triangles, but one of their corners goes with another thread */
    tear() { skirt.pos[4] += 0.001; rays.cut(); rays.update(renderer); },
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
  // (and it counts as a fast one: what lay under the cloth shows, and must not keep its shade)
  expect(s.passes.every(p => p.keep < 0.81)).toBe(true);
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
  while (s.rays.pending && pictures < 1000) {
    s.draw();
    expect(s.rays.uniforms.uRtW.value).toBe(1);
    pictures++;
  }
  expect(pictures).toBeLessThan(120);
  for (const row of s.rows) expect(Math.max(...row)).toBeLessThan(0.0014);
});

// Sharing the triangles of the skirt out anew takes three times as long as fitting the tree to where they went.
it('shares a torn skirt out anew once, when the tearing is over, and not at every cut', () => {
  const s = scene(), build = vi.spyOn(s.rays['tree'], 'build'), fit = vi.spyOn(s.rays['tree'], 'fit');
  s.parts.push(s.skirt);
  s.settle();
  build.mockClear();
  fit.mockClear();
  for (let i = 0; i < 30; i++) s.tear();
  expect(build).not.toHaveBeenCalled();
  // (but it goes with them all the while)
  expect(fit.mock.calls.length).toBeGreaterThanOrEqual(15);
  s.settle();
  const { n, calm } = s.rays.skin;
  for (let i = 0; i < 40; i++) s.draw();
  expect(build.mock.calls).toEqual([[s.parts, true]]);
  // (and nothing has moved because of that: what the rays had found stays)
  expect(s.rays.skin).toMatchObject({ n, calm });
  // what has fewer triangles now, for a rag of it is gone, is taken as it is at once, and not again when the tearing is over
  s.tear();
  s.skirt.count = 0;
  s.tear();
  expect(build).toHaveBeenCalledTimes(2);
  expect(s.rays.uniforms.uRtW.value).toBe(1);
  for (let i = 0; i < 40; i++) s.draw();
  expect(build).toHaveBeenCalledTimes(2);
  // (what else is put on or taken off meanwhile does not stand for it: the skirt stays as it was shared out then)
  s.tear();
  s.parts.push({ pos: s.skirt.pos.slice(), index: s.skirt.index.slice(), count: 3 });
  for (let i = 0; i < 40; i++) s.draw();
  expect(build).toHaveBeenCalledTimes(4);
  expect(build).toHaveBeenLastCalledWith(s.parts, true);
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
  // (The floor stands still whatever moves over it. But the shade of a foot has to leave it with the foot: where a leg goes
  // fast its points keep no more than three rays, or it would lie there for two seconds after. The cloth throws none so dark.)
  const cases: ['draw' | 'swing', number, number, number][] = [['draw', 0.0001, 11.3, 10.9], ['draw', 0.005, 4, 3], ['swing', 0.005, 12, 12]];
  for (const [move, dx, window, floor] of cases) {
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
    for (const v of s.rows[1]) expect(Math.abs(v - left(floor))).toBeLessThan(0.02);
  }
});

it('retires moving samples at rest and skips the sample used by an unfinished slice cycle', () => {
  const s = scene();
  s.settle();
  s.setLight(0);
  s.draw(0.0001);
  s.draw(0.0001);
  // (for a few pictures yet it goes on as in motion)
  let last = s.passes.at(-1)!;
  for (s.draw(); s.passes.at(-1)!.slices > 1; s.draw()) last = s.passes.at(-1)!;
  expect(last.slice).toBeLessThan(last.slices - 1);
  expect(s.passes.at(-1)).toMatchObject({ first: last.first + 1, slices: 1 });
  expect(s.rays.uniforms.uRtW.value).toBe(1);
  s.settle();
  for (const row of s.rows) expect(Math.max(...row)).toBeLessThan(0.0014);
  const n = s.passes.length;
  s.draw();
  expect(s.passes).toHaveLength(n);
});

it('comes to rest softly, and not before nothing has moved for a while', () => {
  const s = scene();
  s.settle();
  for (let i = 0; i < 80; i++) s.draw(0.001);
  s.passes.length = s.floor.length = 0;
  // (the last of a swing moves something at every few pictures only. Each picture without it would be the first of a rest,
  // and the next would end that rest: the shades on legs and floor glittered for seconds)
  for (let i = 0; i < 40; i++) s.draw(i % 6 ? 0 : 0.0001);
  expect(s.passes.every(p => p.rounds === 1 && p.slices === 4)).toBe(true);
  // then what was found in motion is let go of, but in no picture do its own few rays make up more than a seventh of what is shown
  while (s.rays.pending) s.draw();
  const rest = s.passes.filter(p => p.slices === 1);
  expect(rest.length).toBeGreaterThan(80);
  for (const p of rest) for (const keep of [p.keep, p.hands, p.calm.keep]) expect(keep).toBeGreaterThan(6 / 7);
  // (and it is let go of: at rest there is less than a hundredth of it left)
  for (const of of [(p: Pass) => p.keep, (p: Pass) => p.hands, (p: Pass) => p.calm.keep]) expect(rest.reduce((a, p) => a * of(p), 1)).toBeLessThan(0.01);
  for (const p of s.floor.slice(-rest.length)) expect(p.keep).toBeGreaterThan(6 / 7);
});

/** which kind of ray (to the sky, the key, the strips, the card) each block of rows sends in a picture while things move, as the shader picks them; -1: none */
const BLOCKS = 32, KINDS = 4;
type Pass = ReturnType<typeof scene>['passes'][number];
const legs = ({ slice, slices }: Pass) => Array.from({ length: BLOCKS }, (_, b) => (b + slice) % slices);
const above = ({ slices, calm: { slower, tick } }: Pass) => Array.from({ length: BLOCKS }, (_, b) => (b % slower === tick % slower ? (Math.floor(b / slower) + Math.floor(tick / slower)) % slices : -1));

it('sends one kind of ray from each point of the legs in a picture, and all four in four pictures', () => {
  const s = scene();
  s.draw();
  s.passes.length = 0;
  for (let i = 0; i < 40; i++) s.draw(0.001);
  const seen: number[][] = Array.from({ length: BLOCKS * KINDS }, () => []);
  for (const p of s.passes) {
    const kinds = legs(p);
    // (the picture waits for the longest rays: none has more of them than another)
    for (let k = 0; k < KINDS; k++) expect(kinds.filter((x) => x === k)).toHaveLength(BLOCKS / KINDS);
    kinds.forEach((k, b) => seen[b * KINDS + k].push(p.first));
  }
  for (const l of seen) {
    expect(l).toHaveLength(10);
    for (let i = 1; i < l.length; i++) expect(l[i]).toBe(l[i - 1] + 1);
  }
});

// The rows where the light changes slowly: neck, face and hands. She breathes for as long as she
// lives, so what they show while things move is what one sees of them.
it('keeps the light above the waist over many more rays while things move, and sends them seldom', () => {
  const s = scene(), sent = new Int32Array(BLOCKS * KINDS), seen: number[][] = Array.from({ length: BLOCKS * KINDS }, () => []);
  s.draw();
  // (which rows these are, and which rays they send, is the shader's to say)
  for (const line of [
    'bool calm = uKind == 0 && id >= uCalm;',
    'int block = c.y / 8, wait = uKind != 0 ? uSlices : calm ? uSlower : 1;',
    'if (block % wait != (uKind != 0 ? uSlice : uTick % wait)) { out0 = was0; out1 = was1; return; }',
    'if (uKind == 0 && uSlices > 1) sends = equal(ivec4((calm ? block / uSlower + uTick / uSlower : block + uSlice) % uSlices), ivec4(0, 1, 2, 3));',
    'float first = calm ? uFirstCalm : uFirst, keep = !calm ? uKeep : id >= uHands.x && id < uHands.y ? uKeepHands : uKeepCalm;',
  ]) expect(s.glsl).toContain(line);
  const pictures = (n: number, dx: number) => {
    sent.fill(0);
    seen.forEach((l) => (l.length = 0));
    for (let i = 0; i < n; i++) {
      s.draw(dx);
      const p = s.passes.at(-1)!, kinds = above(p);
      for (let k = 0; k < KINDS; k++) expect(kinds.filter((x) => x === k)).toHaveLength(BLOCKS / KINDS / p.calm.slower);
      kinds.forEach((k, b) => { if (k >= 0) { sent[b * KINDS + k]++; seen[b * KINDS + k].push(p.calm.first); } });
    }
  };
  // from the start each block sends its rays as often as those of the legs do, until it has had enough of them
  s.draw();
  pictures(4 * 38, 0.0001);
  expect([...sent]).toEqual(new Array(BLOCKS * KINDS).fill(38));
  expect(s.rays.skin.n).toBeLessThan(13);
  expect(s.rays.skin.calm).toBeGreaterThan(38);
  // then a quarter as often, and one ray changes a place by no more than a fortieth
  pictures(64, 0.0001);
  pictures(16 * 12, 0.0001);
  expect([...sent]).toEqual(new Array(BLOCKS * KINDS).fill(12));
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
  // (they begin and end where they do, and not with a row, and so does what lies above the waist: points of a hand
  // that went with the face were lit as it had been for seconds after the rest of it, and points of the chin that
  // went with the legs flickered beside others that did not)
  s.rays.calmFrom = RAY_W - 46;
  s.rays.hands = [RAY_W * 3 - 50, RAY_W * 4 - 7];
  s.draw();
  expect(s.passes.at(-1)).toMatchObject({ which: [RAY_W * 3 - 50, RAY_W * 4 - 7], calm: { from: RAY_W - 46 } });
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

it('keeps of each kind of ray what it has where none was sent', () => {
  const s = scene();
  s.draw();
  // (sky, key and the two strips, which go together; the card, and with the ray to the sky the light given back)
  expect(s.glsl).toContain('out0 = mix(got0 * k, was0, mix(vec4(1.0), vec4(keep), vec4(sends.xyzz)));');
  expect(s.glsl).toContain('out1 = uKind != 0 ? was1 : mix(vec4(got1, back) * k, was1, mix(vec4(1.0), vec4(keep), vec4(sends.wxxx)));');
});

it('evens the grain of a few rays out over the points round about, and at rest shows each point as it is', () => {
  const s = scene(), { uRtEven, uFloorRt } = s.rays.uniforms, probes = s.rays as unknown as { floor: { found: { tex0: { value: unknown }; tex1: { value: unknown } } } };
  s.draw();
  // (while she moves, slowly or fast, what is drawn of the legs and of the floor is wholly a mean)
  for (const dx of [0.0001, 0.005]) {
    for (let i = 0; i < 80; i++) s.draw(dx);
    expect(uRtEven.value).toBe(1);
    expect(s.floor.at(-1)!.even).toBe(1);
  }
  // it is let go of by and by, not with a jump, long before the last of the rays is in
  const goes: number[] = [];
  while (s.rays.pending) { s.draw(); goes.push(uRtEven.value); }
  for (let i = 1; i < goes.length; i++) { expect(goes[i]).toBeLessThanOrEqual(goes[i - 1]); expect(goes[i - 1] - goes[i]).toBeLessThan(0.08); }
  expect(goes.indexOf(0)).toBeGreaterThan(5);
  expect(goes.length - goes.indexOf(0)).toBeGreaterThan(20);
  expect(s.floor.at(-1)!.even).toBe(0);
  // And it comes in again as softly when she stirs: in the first of these pictures each point has all its rays yet.
  const comes = [0];
  s.floor.length = 0;
  for (let i = 0; i < 30; i++) { s.draw(0.0001); comes.push(uRtEven.value); }
  const floor = [0, ...s.floor.map(p => p.even)];
  for (const l of [comes, floor]) {
    for (let i = 1; i < l.length; i++) { expect(l[i]).toBeGreaterThanOrEqual(l[i - 1]); expect(l[i] - l[i - 1]).toBeLessThan(0.08); }
    expect(l.at(-1)).toBe(1);
    expect(l.indexOf(1)).toBeLessThan(20);
  }
  // The mean is in what is drawn alone. Were it in what is kept, the light would run from point to point with every picture.
  expect(uFloorRt.value).toBe(probes.floor.found.tex1.value);
  expect(s.glsl).toContain('mean += float((2 - abs(x)) * (2 - abs(y))) / 16.0 * texelFetch(uPrev0, clamp(c + ivec2(x, y), ivec2(0), last), 0).rg;');
  expect(s.glsl).toContain('was1 = vec4(mix(was0.rg, mean, uEven), 0.0, 0.0);');
  expect(s.glsl).toContain('if (block % wait != (uKind != 0 ? uSlice : uTick % wait)) { out0 = was0; out1 = was1; return; }');
});

it('takes for the points round about a point of the leg those that lie next to it, and gives the seam up the back one light', () => {
  const body = new BodyMesh(), [from, to] = [body.jCrotch, J_TOES - 1];
  // (the shader's own words, reckoned here with whole numbers as there)
  const says = /int k = ([^;]+);/.exec(RAY_VERTEX)![1], k = new Function('ring', 'i', 'x', 'y', `return ${says}`) as (ring: number, i: number, x: number, y: number) => number;
  expect(RAY_VERTEX).toContain(`int ring = gl_VertexID / ${NU + 1}, i = gl_VertexID % ${NU + 1};`);
  expect(RAY_VERTEX).toContain(`ring >= ${2 * NR} || j <= uRtRings.x || j >= uRtRings.y`);
  // (the vertices as they are drawn: ring under ring, and the last of a ring lies over the first)
  const at = (v: number) => body.rest.subarray(body.rMap[v] * 3, body.rMap[v] * 3 + 3), far = (a: Float32Array, b: Float32Array) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  let most = 0;
  for (const side of [0, 1]) for (let j = from + 1; j < to; j++) for (let i = 0; i <= NU; i++) {
    const ring = side * NR + j, here = at(ring * (NU + 1) + i);
    expect(far(here, at(k(ring, i, 0, 0)))).toBeLessThan(1e-6);
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) most = Math.max(most, far(here, at(k(ring, i, x, y))));
    // (one place, two vertices: the same nine points)
    if (i === NU) for (let x = -1; x <= 1; x++) expect(k(ring, i, x, 1)).toBe(k(ring, 0, x, 1));
  }
  expect(most).toBeLessThan(0.02);
  // (it is a mean of them: their weights add up to one, and both pictures are read at the same nine places)
  const w = new Function('x', 'y', `const { abs } = Math, float = Number; return ${/float w = ([^;]+);/.exec(RAY_VERTEX)![1]}`) as (x: number, y: number) => number;
  let sum = 0;
  for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { expect(w(x, y)).toBeGreaterThan(0); sum += w(x, y); }
  expect(sum).toBeCloseTo(1, 12);
  for (const line of ['ma += w * texelFetch(uRt0, at, 0);', 'mb += w * texelFetch(uRt1, at, 0);', 'a = mix(a, ma, uRtEven);', 'b = mix(b, mb, uRtEven);']) expect(RAY_VERTEX).toContain(line);
});

it('asks the shadow map for the floor only until the rays are in', () => {
  const m = new THREE.ShadowMaterial(), { vertexShader, fragmentShader } = THREE.ShaderLib.shadow, sh = { uniforms: {}, vertexShader, fragmentShader };
  rayFloor(m, scene().rays);
  m.onBeforeCompile(sh as unknown as Parameters<typeof m.onBeforeCompile>[0], {} as THREE.WebGLRenderer);
  expect(sh.fragmentShader.match(/getShadowMask\(/g)).toHaveLength(1);
  expect(sh.fragmentShader).toContain('uRtW >= 1.0 ? rtDark : mix( opacity * ( 1.0 - getShadowMask() ), rtDark, uRtW )');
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
  // (nothing moved: it goes on as at rest, all rays in each picture, and has done in a second)
  while (s.rays.pending && s.passes.length < 1000) s.draw();
  expect(s.passes.every(p => p.slices === 1)).toBe(true);
  expect(s.passes.length).toBeLessThan(60);
  for (const row of s.rows) expect([...row]).toEqual([0, 0, 0, 0]);
});
