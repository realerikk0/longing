// Puts together the programs of all that the page draws, with three.js and on a graphics card that only keeps
// their text, and reads them. A card refuses a program that uses a name nothing declares, and what it was to draw
// is then simply not there: the skirt was gone whenever the shadows were switched off, for it went on telling
// their filter how the cloth lies. (That shows on the page alone, and only once the switch is touched.)

import { BufferGeometry, type DirectionalLight, Group, type Material, Mesh, type Object3D, PlaneGeometry, type Scene, Texture } from 'three';
import { expect, it, vi } from 'vitest';
import { BodyMesh } from '../src/body/bodyMesh';
import { Skeleton } from '../src/body/skeleton';
import { UpperRig } from '../src/body/upperBody';
import { BodyHair } from '../src/render/bodyHair';
import { Eyes } from '../src/render/eyes';
import { HeadHair } from '../src/render/headHair';
import { makeHosieryMaterial } from '../src/render/hosieryMaterial';
import { KnitBuffer } from '../src/render/knitBuffer';
import { KnitMesh } from '../src/render/knitMesh';
import { Rays, rayFloor } from '../src/render/rays';
import { Stage } from '../src/render/renderer';
import { flatSkinDetail, flatSkinPigment } from '../src/render/skinDetail';
import { makeSkinMaterial } from '../src/render/skinMaterial';
import { toRender } from '../src/render/skinRegions';
import { SkirtFringe } from '../src/render/skirtFringe';
import { makeSkirtMaterial } from '../src/render/skirtMaterial';
import { Studio } from '../src/render/studio';
import { makeTopMaterial } from '../src/render/topMaterial';
import { Hosiery } from '../src/sim/hosiery';
import { taken, undeclared, unhanded } from './glsl';

/** a stage before a graphics card that does whatever it is told and keeps the text of every shader; `lacks`: the extensions the card has not got */
function stageBefore(lacks: RegExp) {
  const texts: string[] = [], numbers: string[] = [];
  const does: Record<string, unknown> = {
    getContextAttributes: () => ({}), getSupportedExtensions: () => [], isContextLost: () => false,
    getExtension: (name: string) => (lacks.test(name) ? null : {}),
    getParameter: (n: number) => ({ VERSION: 'WebGL 2.0', VIEWPORT: [0, 0, 1, 1], SCISSOR_BOX: [0, 0, 1, 1] })[numbers[n - 1]] ?? 16,
    getInternalformatParameter: () => [4], getShaderPrecisionFormat: () => ({ precision: 23 }),
    shaderSource: (_: object, text: string) => { texts.push(text); },
  };
  // (what is written in capitals is a number)
  const number = (key: string) => (numbers.includes(key) ? numbers.indexOf(key) + 1 : numbers.push(key));
  const gl = new Proxy(does, { get: (own, key: string) => own[key] ?? (/^[A-Z]/.test(key) ? number(key) : () => ({})) });
  const stage = new Stage(Object.assign(new EventTarget(), { clientWidth: 9, clientHeight: 9, getContext: () => gl }) as unknown as HTMLCanvasElement);
  return { stage, texts };
}

/** everything the page draws, part by part */
function drawn({ scene, renderer }: Stage): { rays: Rays; parts: Record<string, Object3D> } {
  const lamps = scene.children.filter((o): o is DirectionalLight => (o as DirectionalLight).isDirectionalLight);
  const body = new BodyMesh(), rest = toRender(body, body.rest, 3), normal = toRender(body, body.restN, 3);
  const rays = new Rays(renderer, rest, normal, () => []), knit = new KnitBuffer(new BufferGeometry()), skin = makeSkinMaterial(flatSkinDetail(), flatSkinPigment());
  // (all that a program here takes from its mesh is whether that has normals: the mesh of the tights has none)
  const flat = new PlaneGeometry(), sheet = (m: Material) => new Mesh(flat, m);
  /** what is drawn by itself, before the picture */
  const before = (o: object, where = 'scene') => new Group().add(...(Reflect.get(o, where) as Scene).children);
  return {
    rays,
    parts: {
      skin: sheet(skin.material), head: sheet(skin.head), eyes: new Eyes().group, hair: new HeadHair(new UpperRig(new Skeleton()), lamps).mesh, down: new BodyHair(body, rest, normal, () => 1, rays.uniforms, lamps).mesh,
      tights: new Mesh(new KnitMesh(body, new Hosiery(body), rest).geometry, makeHosieryMaterial().material), skirt: sheet(makeSkirtMaterial()), waistband: sheet(makeSkirtMaterial(true)), fringe: new SkirtFringe().mesh, top: sheet(makeTopMaterial()),
      rays: before(rays), knit: before(knit), softKnit: before(knit, 'softScene'),
    },
  };
}

/** the programs of every part, as `prepare` has them made: with the shadows and with them switched off, on a card that can draw linear light and on one that cannot */
const programs = (() => {
  vi.stubGlobal('window', { devicePixelRatio: 1 });
  // (the light of the room is baked on the card: here is what three.js knows such a light by)
  const bake = vi.spyOn(Studio.prototype, 'light').mockImplementation(() => {}), room = Object.assign(new Texture(), { isPMREMTexture: true, mipmaps: [256, 128, 64, 32, 16, 8].map((width) => ({ width, height: width })) });
  const made: { part: string; shadows: boolean; linear: boolean; vertex: string; fragment: string }[] = [];
  let all: ReturnType<typeof drawn> | undefined;
  for (const linear of [true, false]) {
    const { stage, texts } = stageBefore(linear ? /^$/ : /^EXT_color_buffer_/);
    // (this puts the filter of the shadows into three.js itself: once is enough)
    if (!all) new Studio(stage);
    all ??= drawn(stage);
    rayFloor(stage.floor.material, all.rays);
    const parts: Record<string, Object3D> = { ...all.parts, floor: stage.floor, backdrop: stage.scene.children[0] };
    for (const [part, o] of Object.entries(parts)) {
      o.traverse((m) => { if (m instanceof Mesh) m.material.name = part; });
      stage.scene.add(o);
    }
    stage.scene.environment = room;
    for (const shadows of [true, false]) {
      stage.key.castShadow = shadows;
      stage.prepare();
      for (; texts.length > 0; texts.splice(0, 2)) made.push({ part: /#define SHADER_NAME (.*)/.exec(texts[0])![1], shadows, linear, vertex: texts[0], fragment: texts[1] });
      expect(new Set(made.filter((p) => p.shadows === shadows && p.linear === linear).map((p) => p.part))).toEqual(new Set(Object.keys(parts)));
    }
  }
  bake.mockRestore();
  vi.unstubAllGlobals();
  return made;
})();
type Program = (typeof programs)[number];
/** what is wrong with some of them, and with which */
const wrong = (look: (p: Program) => string[]) => programs.flatMap((p) => look(p).map((what) => `${what}: ${p.part}${p.shadows ? '' : ', without shadows'}${p.linear ? '' : ', without linear light'}`));

it('knows a name that nothing declares', () => {
  const main = (body: string, before = '') => undeclared(`${before}\nvoid main() {\n${body}\n}`);
  expect(main('x = 1.0;')).toEqual(['x']);
  expect(main('float x = 1.0, y[2], z = max(x, y[0]); z += gl_FragCoord.x; // w = 1.0;')).toEqual([]);
  // what it stands under decides
  const under = (first: string) => main('#if N > 0 && ! defined( OFF )\nx = 1.0;\n#endif', `${first}\n#ifdef ON\nfloat x;\n#elif N == 2\nvec2 x;\n#else\n/* float x; */\n#endif`);
  expect(under('#define N 1\n#define ON')).toEqual([]);
  expect(under('#define N 2')).toEqual([]);
  expect(under('#define N 1')).toEqual(['x']);
  expect(under('#define N 1\n#define OFF')).toEqual([]);
  expect(under('')).toEqual(['#if N == 2', '#if N > 0 && ! defined( OFF )']);
  expect(under('#define N\n#define ON')).toEqual(['#if N > 0 && ! defined( OFF )']);
  expect(under('#define N M\n#define M 2')).toEqual([]);
  expect(main('#endif\n#ifndef ON')).toEqual(['#endif', '#if']);
  // and so does the place
  expect(main('{ int i = 0; } i++;')).toEqual(['i']);
  expect(main('f(a);', 'float f(const in float a, vec2 b) { return a + b.x + c; }')).toEqual(['c', 'a']);
  expect(main('float a = f(1.0);\n}\nfloat f(float x) { return x;')).toEqual(['f']);
  expect(main('Lamp l; l.dir = vec3(0.0); l.far; far;', 'struct Lamp { vec3 dir; float far; };')).toEqual(['far']);
  expect(main('if (true) {')).toEqual(['{']);
  expect(main('}')).toEqual(['}']);
  expect(main('float a = TWICE( b ), c = HALF;', '#define TWICE( v ) ( 2.0 * v + d )\n#define HALF 0.5')).toEqual(['d', 'b']);
});

it('knows what is not handed on from the corners to the pixels', () => {
  const pair = (out: string, uses: string) => unhanded(`#define varying out\n${out}\nvoid main() {}`, `#define varying in\nvarying highp vec2 a, b[2];\nvoid main() {\n${uses}\n}`);
  expect(pair('varying vec2 a;', 'vec2 x = a;')).toEqual([]);
  expect(pair('varying vec2 a;\n#ifdef ON\nvarying vec2 b[2];\n#endif', 'vec2 x = a + b[0];')).toEqual(['b']);
  expect(pair('varying vec3 a;\nvarying vec2 b[2];', 'vec2 x = a + b[0];')).toEqual(['a']);
});

it('declares every name that is used, with the shadows and without them', () => {
  expect(wrong(({ vertex, fragment }) => [vertex, fragment].flatMap(undeclared))).toEqual([]);
});

it('hands on from the corners whatever the pixels ask for', () => {
  expect(wrong(({ vertex, fragment }) => unhanded(vertex, fragment))).toEqual([]);
});

it('tells the filter of the shadows how the cloth lies, before the lamps are added up', () => {
  for (const { part, shadows, vertex, fragment } of programs.filter((p) => p.part === 'skirt' || p.part === 'waistband')) {
    const [corner, pixel] = [vertex, fragment].map((s) => taken(s).join(' '));
    expect(/vShadowN = /.test(corner), part).toBe(shadows);
    expect(/shadowPlaneSlope = - vShadowN [^]* getShadow \( directionalShadowMap \[ 0 \]/.test(pixel), part).toBe(shadows);
  }
});
