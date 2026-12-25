// The programs of the first picture are asked for before there is a figure, for triangles that stand in for its
// parts (src/render/early.ts). Here three.js itself puts them together, for a graphics card that does nothing: it
// has to find them again when the parts come, or the first picture waits for them after all.

import * as THREE from 'three';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { Early } from '../src/render/early';
import { Eyes } from '../src/render/eyes';
import { makeHosieryMaterial } from '../src/render/hosieryMaterial';
import { KnitBuffer } from '../src/render/knitBuffer';
import { rayFloor, rayUniforms } from '../src/render/rays';
import { Stage } from '../src/render/renderer';
import { flatSkinDetail, flatSkinPigment } from '../src/render/skinDetail';
import { makeSkinMaterial } from '../src/render/skinMaterial';
import { SkirtFringe } from '../src/render/skirtFringe';
import { makeSkirtMaterial, makeWaistband } from '../src/render/skirtMaterial';
import { Studio } from '../src/render/studio';

/** a graphics card that does nothing, and says of a program that it is there when it is told to */
function card() {
  const is = { lost: false, there: (_program: object) => false, drawn: 0 };
  // (every constant of WebGL is a number of its own here)
  const COMPLETION_STATUS = 0x91b1, numbers = new Map<string, number>(), number = (name: string) => numbers.get(name) ?? numbers.set(name, 1000 + numbers.size).get(name)!;
  const says: Record<string, unknown> = {
    isContextLost: () => is.lost,
    getContextAttributes: () => ({}),
    getExtension: (name: string) => (['KHR_parallel_shader_compile', 'EXT_color_buffer_float'].includes(name) ? {} : null),
    getParameter: (what: number) => (what === number('VERSION') ? 'WebGL 2.0' : what === number('VIEWPORT') || what === number('SCISSOR_BOX') ? [0, 0, 100, 100] : 16),
    getInternalformatParameter: () => [4],
    getShaderPrecisionFormat: () => ({ precision: 23 }),
    getProgramParameter: (program: object, what: number) => (what === COMPLETION_STATUS ? is.there(program) : what === number('LINK_STATUS') ? true : 0),
    getShaderInfoLog: () => '', getProgramInfoLog: () => '',
  };
  for (const draw of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) says[draw] = () => { is.drawn++; };
  const gl = new Proxy(says, { get: (_, name: string) => says[name] ?? (/^[A-Z]/.test(name) ? number(name) : (says[name] = name.startsWith('create') ? () => ({}) : () => null)) });
  const canvas = Object.assign(new EventTarget(), { getContext: () => gl, clientWidth: 100, clientHeight: 100, width: 100, height: 100 }) as unknown as HTMLCanvasElement;
  return { is, canvas };
}

beforeAll(() => { vi.stubGlobal('window', { devicePixelRatio: 1 }); });
afterAll(() => { vi.unstubAllGlobals(); });
const open = () => { const { is, canvas } = card(), stage = new Stage(canvas), studio = new Studio(stage); return { is, stage, studio, programs: stage.renderer.info.programs!, early: () => new Early(stage, studio) }; };

it('all programs are asked for at once, drawn with when they are there, and found again by the parts', async () => {
  const { is, stage, programs, early } = open(), start = early(), asked = programs.length;
  expect(asked).toBeGreaterThan(20);
  // none is waited for
  await start.turn();
  expect(is.drawn).toBe(0);
  // one that is there is drawn with, once, while the others are not
  is.there = (p) => p === programs.at(-1)!.program;
  await start.turn();
  await start.turn();
  expect(is.drawn).toBe(1);
  is.there = () => true;
  await start.done();
  expect(is.drawn).toBeGreaterThan(asked);

  // the parts, as main.ts puts them on the stage
  const had = [...programs], solid = new THREE.BufferGeometry(), knit = new THREE.BufferGeometry(), at = () => new THREE.BufferAttribute(new Float32Array(9), 3);
  solid.setAttribute('position', at()).setAttribute('normal', at());
  knit.setAttribute('position', at());
  const skin = makeSkinMaterial(flatSkinDetail(), flatSkinPigment());
  for (const [geometry, material] of [[solid, skin.material], [solid, skin.head], [solid, makeSkirtMaterial()], [knit, makeHosieryMaterial().material]] as const) {
    const part = new THREE.Mesh(geometry, material);
    part.castShadow = part.receiveShadow = true;
    stage.scene.add(part);
  }
  stage.scene.add(makeWaistband(), new SkirtFringe().mesh, new Eyes().group);
  rayFloor(stage.floor.material, { uniforms: rayUniforms() });
  stage.prepare();
  new KnitBuffer(knit).render(stage.renderer, stage.camera);
  stage.render();
  expect(programs.filter((p) => !had.includes(p)).map((p) => p.name)).toEqual([]);
});

it('the workers are let go ahead when half of them are compiled, and need not wait long for that', async () => {
  const turn = () => new Promise((ok) => { setTimeout(ok, 30); });
  const { is, programs, early } = open(), start = early(), half = Math.ceil(programs.length / 2);
  /** the first so many of them are there */
  const there = (n: number) => { is.there = (p) => programs.findIndex((q) => q.program === p) < n; };
  let free = false;
  void start.half().then(() => { free = true; });
  there(half - 1);
  await turn();
  expect(free).toBe(false);
  there(half);
  await turn();
  expect(free).toBe(true);
  // (a driver that has kept them since another visit holds nobody up, not even for a moment)
  free = false;
  void start.half().then(() => { free = true; });
  await Promise.resolve();
  expect(free).toBe(true);
  // nor does one that takes for ever, or a card that is taken away
  const slow = open(), start2 = slow.early(), since2 = performance.now(), now = vi.spyOn(performance, 'now');
  free = false;
  void start2.half().then(() => { free = true; });
  now.mockReturnValue(since2 + 800);
  await turn();
  expect(free).toBe(false);
  now.mockReturnValue(since2 + 1300);
  await turn();
  expect(free).toBe(true);
  now.mockRestore();
  const gone = open(), lost = gone.early();
  gone.is.lost = true;
  const since = performance.now();
  await lost.half();
  expect(performance.now() - since).toBeLessThan(500);
});

it('a card that is taken away is not waited for', async () => {
  const { is, stage, programs, early } = open();
  // (gone from the start: nothing is asked of it)
  is.lost = true;
  await early().done();
  expect(programs).toHaveLength(0);
  // (taken away and given back again at once: what was asked for before never comes)
  is.lost = false;
  const bake = vi.spyOn(THREE.PMREMGenerator.prototype, 'fromScene'), start = early();
  stage.canvas.dispatchEvent(new Event('webglcontextlost'));
  await start.done();
  expect(is.drawn).toBe(0);
  // (once it is back the light of the room is baked, with nothing that went with the card)
  stage.canvas.dispatchEvent(new Event('webglcontextrestored'));
  expect(is.drawn).toBeGreaterThan(0);
  expect(bake).toHaveBeenCalledTimes(2);
  expect(bake.mock.contexts[1]).not.toBe(bake.mock.contexts[0]);
  bake.mockRestore();
});

it('nor one that never says that they are there, but the light of the room is baked all the same', async () => {
  const light = vi.spyOn(Studio.prototype, 'light'), { is, early } = open(), late = early().done(), now = vi.spyOn(performance, 'now');
  expect(light.mock.calls).toEqual([[true]]);
  now.mockReturnValue(performance.now() + 30000);
  await late;
  now.mockRestore();
  expect(light.mock.calls).toEqual([[true], [false]]);
  expect(is.drawn).toBeGreaterThan(0);
  light.mockRestore();
});

it('of the light that is baked only the last stays on the card', () => {
  const { stage, studio } = open(), kept = () => stage.renderer.info.memory.textures;
  studio.light();
  const one = kept();
  studio.light(true);
  studio.light();
  expect(kept()).toBe(one);
});
