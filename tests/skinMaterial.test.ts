import { readdirSync, readFileSync } from 'node:fs';
import { DataUtils, type Material, type Mesh, ShaderLib, type ShaderMaterial, type WebGLRenderer } from 'three';
import { expect, it } from 'vitest';
import { Eyes } from '../src/render/eyes';
import { makeHosieryMaterial } from '../src/render/hosieryMaterial';
import { lightsBegin } from '../src/render/shade';
import { makeSkinMaterial } from '../src/render/skinMaterial';
import { makeSkirtMaterial } from '../src/render/skirtMaterial';
import { makeTopMaterial } from '../src/render/topMaterial';
import { flatSkinDetail, flatSkinPigment } from '../src/render/skinDetail';
import { flatScatterLUT, makeScatterLUT, SCATTER_MAX_CURV } from '../src/render/skinScatter';
import { turned } from './glsl';

it('keeps the unlit base colour within the band it was matched to photographs in', () => {
  // (fairer and pinker than the forearms measured, for the lamps as they are: docs/optimization-plan.md 2.3)
  // The material has already decoded sRGB to linear RGB.
  const { material } = makeSkinMaterial(flatSkinDetail(), flatSkinPigment());
  const { r, g, b } = material.color;
  const x = Math.cbrt((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
  const y = Math.cbrt(0.2126729 * r + 0.7151522 * g + 0.072175 * b);
  const z = Math.cbrt((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
  for (const [actual, lo, hi] of [[116 * y - 16, 72, 75], [500 * (x - y), 6, 9], [200 * (y - z), 12, 15]]) {
    expect(actual).toBeGreaterThanOrEqual(lo);
    expect(actual).toBeLessThanOrEqual(hi);
  }
});

it('preserves flat lighting and resolves the red diffusion lobe on a curved surface', () => {
  const { width, height, data } = makeScatterLUT().image;
  const flat = flatScatterLUT().image.data;
  if (!data || !flat) throw new Error('Missing scatter table');
  const read = (i: number, j: number, channel: number) => DataUtils.fromHalfFloat(data[(j * width + i) * 4 + channel]);
  for (let i = 0; i < width; i++) {
    for (let c = 0; c < 3; c++) {
      expect(read(i, 0, c)).toBeCloseTo(DataUtils.fromHalfFloat(flat[i * 4 + c]), 3);
    }
  }
  // At grazing incidence on a broad cylinder the softbox response is quadratic.
  // Its excess over flat lighting is approximately variance / (4 * lightSin * R²).
  // The six Gaussian weights imply a red variance near 1.38 mm² and much smaller G, B.
  const j = Math.round((height - 1) / Math.sqrt(30 * SCATTER_MAX_CURV));
  const horizon = (row: number, c: number) => 0.5 * (read(width / 2 - 1, row, c) + read(width / 2, row, c));
  const red = horizon(j, 0) - horizon(0, 0);
  expect(red).toBeGreaterThan(0.001);
  expect(red).toBeLessThan(0.0017);
  expect(horizon(j, 1) - horizon(0, 1)).toBeLessThan(red / 5);
  expect(horizon(j, 2) - horizon(0, 2)).toBeLessThan(red / 5);
  expect(horizon(height - 1, 0)).toBeGreaterThan(horizon(j, 0));
  for (let k = 0; k < data.length; k++) {
    const light = DataUtils.fromHalfFloat(data[k]);
    if (!(light >= 0 && light <= 1)) throw new Error('Invalid scatter coefficient at ' + k);
  }
});

/** a material's shader as it is handed to three.js to be put together */
function shaderOf(m: Pick<Material, 'onBeforeCompile'>) {
  const shader = { uniforms: { ...ShaderLib.physical.uniforms }, vertexShader: ShaderLib.physical.vertexShader, fragmentShader: ShaderLib.physical.fragmentShader } as Parameters<Material['onBeforeCompile']>[0];
  m.onBeforeCompile(shader, {} as WebGLRenderer);
  return shader;
}

/** the part of it that goes over the lamps with a direction: those that throw shadows, and the others */
function lampLoop(m: Pick<Material, 'onBeforeCompile'>): string {
  const shader = shaderOf(m);
  const from = shader.fragmentShader.indexOf('NUM_DIR_LIGHTS > 0');
  return shader.fragmentShader.slice(from, shader.fragmentShader.indexOf('NUM_RECT_AREA_LIGHTS', from));
}

it('puts every hook into the loop over the lamps, whatever the shadow is wrapped in', () => {
  // (a hook that is not found because the shadow has been wrapped must not be left out without a word: the
  // tights would lose the light of their yarn, and the skin under them the shade of the knit)
  const loop = lightsBegin({ shadowed: (s) => `one( ( ${s} ) * two( three ) )`, unshadowed: 'four', every: 'five' });
  let at = 0;
  for (const next of ['directLight.color *= one( ( ( directLight.visible', '* two( three ) );', 'directLight.color *= four;', 'directLight.color *= five;', 'RE_Direct( directLight, geometryPosition']) {
    const found = loop.indexOf(next, at);
    expect(found, next).toBeGreaterThan(at);
    at = found;
  }
  const count = (c: string) => loop.split(c).length;
  expect(count('(')).toBe(count(')'));
  expect(count('#if')).toBe(count('#endif'));
});

it('lights the tights by their yarn, and the skin under them through the knit', () => {
  const tights = lampLoop(makeHosieryMaterial().material);
  for (const hook of ['hosBend( directLight.direction )', 'hosLit( directLight.direction )', 'yarnLight( directLight.direction, directLight.color )']) expect(tights).toContain(hook);
  const { material, head } = makeSkinMaterial(flatSkinDetail(), flatSkinPigment());
  expect(lampLoop(material)).toContain('skinUnderKnit( directLight.direction )');
  // (the head wears none)
  expect(lampLoop(head)).not.toContain('skinUnderKnit');
});

it('lets every lamp fall on the skin only past the hair and the head, and at the share set for the portrait', () => {
  const { material, head } = makeSkinMaterial(flatSkinDetail(), flatSkinPigment());
  for (const m of [material, head]) expect(lampLoop(m).match(/directLight\.color \*=[^;]*skinLamp\(/g)).toHaveLength(2);
});

/** what the page draws the figure and her clothes with; and how often each may stop a pixel before the end, having made sure that the other three of its square stop as well */
function materials(): [string, Pick<Material, 'onBeforeCompile'>, number][] {
  const { material, head } = makeSkinMaterial(flatSkinDetail(), flatSkinPigment());
  return [['skin', material, 1], ['head', head, 0], ['tights', makeHosieryMaterial().material, 0],
    ['top', makeTopMaterial(), 0], ['skirt', makeSkirtMaterial(), 1], ['waistband', makeSkirtMaterial(true), 1]];
}

it('draws the tights a set way before the skin, and no further', () => {
  // (The card's own offset grows with the slope of a triangle, and has no limit where that stands edge-on to the eye:
  // at the outline of the hips the tights stood before waistband and skirt, single dark dots in a row. Without that
  // part of it bare skin showed in the folds of a leg lifted high.)
  const { material } = makeHosieryMaterial();
  expect(material.polygonOffset).toBe(false);
  expect(shaderOf(material).vertexShader).toContain('gl_Position = projectionMatrix * vec4(mvPosition.xyz * (1.0 - 0.0008 / length(mvPosition.xyz)), 1.0);');
});

it('gives every smoothstep its edges in order', () => {
  expect(turned('smoothstep(2.0, -1.0, x) + smoothstep( 0.1, 0.2, y )')).toEqual(['smoothstep(2.0, -1.0,']);
  const at = new URL('../src/render/', import.meta.url);
  for (const file of readdirSync(at)) expect(turned(readFileSync(new URL(file, at), 'utf8')), file).toEqual([]);
  // and where an edge is a measure of the figure, once it stands there as a number (the hair's shader: hair.test.ts, the down's: follicles.test.ts)
  const eyes: [string, Material][] = [];
  new Eyes().group.traverse((o) => { if ((o as Mesh).isMesh) eyes.push(['eyes', (o as Mesh).material as Material]); });
  expect(eyes.length).toBeGreaterThan(4);
  for (const [name, m] of [...materials(), ...eyes]) {
    const s = (m as ShaderMaterial).isShaderMaterial ? m as ShaderMaterial : shaderOf(m);
    expect(turned(s.vertexShader + s.fragmentShader), name).toEqual([]);
  }
});

it('throws a pixel away last, when its neighbours have taken from it what they need', () => {
  // (Once one pixel of a square of four has stopped, every later difference between them is undefined: some
  // graphics cards drew black dashes along the collar and the cuffs, and the runs of the tights as rows of dots.)
  for (const [name, m, sooner] of materials()) {
    const { fragmentShader } = shaderOf(m);
    expect(fragmentShader, name).toMatch(/if \(cutAway\) discard;\s*}\s*$/);
    expect(fragmentShader.match(/\bdiscard;/g), name).toHaveLength(1 + sooner);
    expect(fragmentShader, name).toContain('cutAway = true;');
  }
});

it('works out inside the triangle what its corners hand to a pixel at its edge', () => {
  // (from beside it a pixel would now and then get the whole light of the key: bright dots at the rims of fingers and nostrils)
  const { material, head } = makeSkinMaterial(flatSkinDetail(), flatSkinPigment());
  for (const m of [material, head]) {
    const { vertexShader, fragmentShader } = shaderOf(m);
    expect(vertexShader).toMatch(/^#undef varying\n#define varying centroid out\n/);
    expect(fragmentShader).toMatch(/^#undef varying\n#define varying centroid in\n/);
    // (what is declared otherwise than by that word would be left out)
    expect(vertexShader + fragmentShader).not.toMatch(/^\s*(flat |smooth )?(in|out) /m);
  }
});

it('gives her shaded side a light as pale as that from before, once one has walked round to it', () => {
  // (a dim warm card alone left the cheek there at L* 42, and what is dark comes out brown in the toned picture)
  const { material, head, uniforms } = makeSkinMaterial(flatSkinDetail(), flatSkinPigment());
  const beside = uniforms.uFaceRound.value, before = uniforms.uFaceFill.value;
  expect(beside.x / beside.z).toBeLessThan(1.15);
  expect(beside.y / before.y).toBeGreaterThan(0.45);
  // seen from before there is none of it, so that the shade models the face; from 45 degrees on there is all of it
  expect(beside.w).toBeLessThan(0.71);
  for (const m of [material, head]) expect(shaderOf(m).fragmentShader).toMatch(/seenFrom\(\) { return normalize\(cameraPosition - vec3\([^)]*\)\)\.x [^]*turned = seenFrom\(\)[^]*round_ = smoothstep\(0\.0, uFaceRound\.w, turned\)/);
  // (and the wing of the nose keeps a shade behind it from that light, or it would run into the cheek: L* 64 between 72 and 67)
  expect(shaderOf(head).fragmentShader).toMatch(/soft \*= 1\.0 - turned \* [^;]*vec3\(0\.17, 0\.27, 0\.26\);/);
  // (and hardly any of it gets into a nostril, whose inner wall would shine out under the rim of the wing: L* 46 where it should be some 30)
  expect(shaderOf(head).fragmentShader).toMatch(/round_ \*= 1\.0 - 0\.94 \* smoothstep\(0\.20, 0\.55, skHole\) \* step\(abs\(r\.x\), /);
});
