import { readdirSync, readFileSync } from 'node:fs';
import { DataUtils, type Material, type Mesh, ShaderLib, type ShaderMaterial, type WebGLRenderer } from 'three';
import { expect, it } from 'vitest';
import { HEAD } from '../src/body/headShape';
import { TOP } from '../src/body/upperMesh';
import { Eyes } from '../src/render/eyes';
import { ALONG, NOSTRIL_RIM, REACH } from '../src/render/faceSkin';
import { makeHosieryMaterial } from '../src/render/hosieryMaterial';
import { FACE_LIGHT } from '../src/render/lamps';
import { lightsBegin } from '../src/render/shade';
import { makeSkinMaterial } from '../src/render/skinMaterial';
import { makeSkirtMaterial } from '../src/render/skirtMaterial';
import { makeTopMaterial } from '../src/render/topMaterial';
import { flatSkinDetail, flatSkinPigment } from '../src/render/skinDetail';
import { flatScatterLUT, makeScatterLUT, SCATTER_MAX_CURV } from '../src/render/skinScatter';
import { turned, untold } from './glsl';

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

it('makes none of its guesses at the light once the rays are in', () => {
  // (they would be thrown away: how the legs, the skirt and the knees stand in the light, and of the key lamp its shadow map, asked some fifty times for every pixel)
  const { material, head } = makeSkinMaterial(flatSkinDetail(), flatSkinPigment());
  for (const m of [material, head]) expect(lampLoop(m)).toMatch(/skinLamp\( UNROLLED_LOOP_INDEX, directLight\.direction, uRtW >= 1\.0 \? 1\.0 : \( \( directLight\.visible && receiveShadow \) \? getShadow\(/);
  const body = shaderOf(material).fragmentShader;
  for (const guess of ['skinLit', 'skinBend']) expect(body).toContain(`float ${guess}(vec3 l) { if (uRtW >= 1.0) return 1.0;`);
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
  expect(turned('smoothstep(2.0, -1.0, x) + smoothstep( 0.1, 0.2, y )')).toEqual(['2.0, -1.0']);
  expect(turned('smoothstep(mix(0.8, 0.9, a), mix(0.3, 0.4, b), x) + smoothstep(vec2(0.1, 0.5), vec2(0.4), y) + smoothstep(mix(-2.0, -9.0, a), mix(6.0, -4.0, a), z)')).toEqual(['mix(0.8, 0.9, a), mix(0.3, 0.4, b)', 'vec2(0.1, 0.5), vec2(0.4)']);
  expect(untold('smoothstep(a, 1.0, x) + smoothstep(b ? 0.1 : 0.2, 1.0, y) + smoothstep(vec4(0.0), vec4(1.0), z)')).toEqual(['a, 1.0']);
  /** a place so far past the lower end of the band of the dress, as its shader writes it */
  const fold = (past: number) => (TOP.fold + past).toFixed(5);
  // Of these the text does not tell. They have been looked at one by one: the first edge lies under the second, whatever they are measured by comes to (a new one has to be looked at too).
  const seen = new Set(['0.6 * R_KNEE, 1.4 * R_KNEE', 'cut - 0.003, cut + 0.003', 'toes - 0.004, toes + 0.004', '0.55 * r, r', '1.0 - soft, 1.0 + 0.4 * soft', '1.0 - soft, 1.0 + soft', '0.035, 0.035 + max(0.035, fine)', '0.5 * len, len',
    '0.3 * px, 0.0012 + 1.5 * px', '0.0, 0.0015 + 2.0 * px', ...[0.878, 0.894, 0.91, 0.926, 0.942, 0.958].map((v) => `${v} - aa, ${v} + aa`),
    '0.5 * wide, 1.5 * wide', '-0.4, skInto', 'tip, tip + 4.5', '0.0, size', 'core - 0.6 - 0.4 * third, core + 0.8 + 0.4 * third', 'deep - 2.0, deep + 2.5',
    'half_ - 1.2 * soft, half_ + 1.0 * soft', '-half_ - 1.4 * soft, 1.6 * soft - half_', '-0.7 * half_, 0.5 * half_', '6.4600 - 0.9 * flank, 7.0800 + 0.5 * flank',
    // (the dress: the shade under the band turned over at its upper edge, 78 mm below that edge, drawn softer by the breadth of a pixel, which is no less than nothing)
    `${fold(-0.0025)} - px, ${fold(0.0005)} + px`, `${fold(0.001)}, ${fold(0.011)} + 2.0 * px`]);
  const at = new URL('../src/render/', import.meta.url);
  for (const file of readdirSync(at)) expect(turned(readFileSync(new URL(file, at), 'utf8')), file).toEqual([]);
  // and where an edge is a measure of the figure, once it stands there as a number (the hair's shader: hair.test.ts, the down's: follicles.test.ts)
  const eyes: [string, Material][] = [];
  new Eyes().group.traverse((o) => { if ((o as Mesh).isMesh) eyes.push(['eyes', (o as Mesh).material as Material]); });
  expect(eyes.length).toBeGreaterThan(4);
  for (const [name, m] of [...materials(), ...eyes]) {
    const s = (m as ShaderMaterial).isShaderMaterial ? m as ShaderMaterial : shaderOf(m);
    expect(turned(s.vertexShader + s.fragmentShader), name).toEqual([]);
    expect(untold(s.vertexShader + s.fragmentShader).filter((edges) => !seen.has(edges)), name).toEqual([]);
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

it('takes a light along for whoever walks round her, in the place of that from before and not on top of it', () => {
  // (Added to it, the second light made the forehead swell from L* 72 to 80 within 40 degrees and sink to 63 in 30 more;
  // on the other side, where there was none, the cheek before the ear lay at L* 57 and the edge of the jaw at 49.)
  const { material, head, uniforms } = makeSkinMaterial(flatSkinDetail(), flatSkinPigment());
  const along = uniforms.uFaceRound.value, before = uniforms.uFaceFill.value;
  for (const m of [material, head]) {
    const { fragmentShader } = shaderOf(m);
    expect(fragmentShader).toMatch(/seenFrom\(\) { return normalize\(cameraPosition - uHeadOff - vec3\([^)]*\)\)\.x [^]*turned = seenFrom\(\), aside = abs\(turned\)[^]*goes = aside \* aside \* \(1\.0 \+ uFaceRound\.w\) \/ \(aside \+ uFaceRound\.w\)/);
    expect(fragmentShader).toMatch(/soft = mix\(soft, [^;]*uFaceRound\.rgb[^;]*, goes\);/);
    expect(fragmentShader).not.toContain('soft += ');
  }
  // seen from before there is none of it, so that the shade models the face; a quarter turn round there is no other; and between two places ten degrees apart never more than a fifth of the way
  const goes = (degrees: number) => { const s = Math.sin((degrees * Math.PI) / 180); return (s * s * (1 + along.w)) / (s + along.w); };
  expect(goes(0)).toBe(0);
  expect(goes(90)).toBeCloseTo(1, 6);
  for (let a = 0; a < 90; a += 10) {
    expect(goes(a + 10), `at ${a + 10} degrees`).toBeGreaterThan(goes(a));
    expect(goes(a + 10) - goes(a), `at ${a + 10} degrees`).toBeLessThan(0.2);
  }
  // it is as pale as that from before, what looks straight ahead has as much from the one as from the other to a sixth, and the side of the cheek no less than that
  expect(along.x / along.z).toBeLessThan(1.15);
  const gets = (n: number[], way: number[], reach: number) => (n[0] * way[0] + n[1] * way[1] + n[2] * way[2] + reach) / (1 + reach);
  const ahead = along.y * gets([0, 0, 1], ALONG, REACH), was = before.y * gets([0, 0, 1], FACE_LIGHT, before.w);
  expect(Math.abs(ahead / was - 1)).toBeLessThan(1 / 6);
  expect(along.y * gets([0.95, 0, 0.31], ALONG, REACH)).toBeGreaterThan(ahead);
  // (that light throws no shade, and the wing of the nose would run into the cheek, L* 73 to 65 over 10 mm: the crease
  // behind it is told by how far round to either side one stands, L* 61 between 73 and 67, and from before there is none)
  expect(shaderOf(head).fragmentShader).toMatch(/told = smoothstep\(0\.30, 0\.80, walked\)[^]*c \*= exp\(-told \* \([^;]*crease/);
  // (and hardly any of it gets into a nostril, whose inner wall would shine out under the rim of the wing: L* 46 where it should be some 30)
  expect(shaderOf(head).fragmentShader).toMatch(/round_ \*= 1\.0 - 0\.94 \* smoothstep\(0\.20, 0\.55, skHole\) \* step\(abs\(r\.x\), /);
});

const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, mix = (a: number, b: number, t: number) => a + (b - a) * t;

it('shades the temple under the bangs, and not where the skin lies open or the hair ends lower down', () => {
  const { head } = makeSkinMaterial(flatSkinDetail(), flatSkinPigment()), [, at, by] = /float roof = ([^;]+);\s*hung \*= 1\.0 - ([\d.]+) \* roof;/.exec(shaderOf(head).fragmentShader)!;
  const roof = new Function('smoothstep', 'height', 'held', `return ${at};`) as (s: typeof ss, height: number, held: number) => number, shade = (mm: number, held: number) => Number(by) * roof(ss, (mm / 1000) * HEAD.s, held);
  // (under the hair, 115 mm over the chin: were it as light there as beside it, it would shine out between the hairs; much darker than this it is a brown smudge)
  expect(shade(115, 0)).toBeGreaterThan(0.35);
  expect(shade(115, 0)).toBeLessThan(0.55);
  for (const [mm, held] of [[115, 0.3], [115, 1], [90, 0], [60, 0]]) expect(shade(mm, held), `at ${mm} mm, ${held} of the light let through`).toBe(0);
  // (and of the light that goes round with the viewer it keeps as much off: without that the temple is twice as light for who stands beside her)
  expect(shaderOf(head).fragmentShader).toMatch(/soft = mix\(soft, [^;]*\* mix\(1\.0, veil, max\(hides, 0\.7 \* roof\)\) \* uFaceRound\.rgb [^;]*, goes\);/);
});

it('lets the inside of a nostril sink into the dark: at once for who stands before her, further in for who looks up into it', () => {
  const { head } = makeSkinMaterial(flatSkinDetail(), flatSkinPigment()), glsl = shaderOf(head).fragmentShader;
  const reach = new Function('mix', 'smoothstep', 'level', `return ${/skInto = (mix\([^;]+);/.exec(glsl)![1]};`) as (m: typeof mix, s: typeof ss, level: number) => number;
  const lit = new Function('smoothstep', 'skInto', 'skSill', `return ${/exp\((\(1\.0 - smoothstep\(-0\.4, skInto, skSill\)\)) \* vec3/.exec(glsl)![1]};`) as (s: typeof ss, into: number, sill: number) => number;
  /** how much of the light at its rim there is so many millimetres over it, seen from so many degrees under the level of her nose */
  const at = (mm: number, under: number) => lit(ss, reach(mix, ss, -Math.sin((under * Math.PI) / 180)), mm);
  // from before her: gone after a millimetre and a half (lit deeper in it looks as if it were filled), and not at the rim itself, or it would be a hole cut into the face
  expect(at(1.5, 0)).toBeLessThan(0.01);
  expect(at(0, 0)).toBeGreaterThan(0.6);
  // from below: half of it there yet at 2 mm, and gone at 5
  expect(at(2, 30)).toBeGreaterThan(0.4);
  expect(at(5, 30)).toBeLessThan(0.01);
  for (const under of [0, 10, 20, 30]) for (let mm = -0.5; mm < 5; mm += 0.5) expect(at(mm + 0.5, under)).toBeLessThanOrEqual(at(mm, under));
  // the wall takes all of it from wherever one gets to with her face before one (19 degrees under it at the most): else it is up to twice as light as it should be
  const wall = new Function('smoothstep', 'level', `return ${/skInner = [^;]* \* (smoothstep\([^;*]*, level\));/.exec(glsl)![1]};`) as (s: typeof ss, level: number) => number;
  for (const under of [-60, -30, 0, 10, 20]) expect(wall(ss, -Math.sin((under * Math.PI) / 180)), `${under} degrees under her`).toBe(1);
  expect(glsl).toMatch(/reflectedLight\.directDiffuse = mix\(reflectedLight\.directDiffuse, vec3\([^;]*skSill[^;]*\), skInner\);/);
  // and it is measured from the rim, wherever on that one looks
  const sill = new Function('max', 'hp', `return ${/skSill = (hp\.y [^;]+);/.exec(glsl)![1]};`) as (max: typeof Math.max, hp: { x: number; y: number; z: number }) => number;
  for (const [x, z] of [[NOSTRIL_RIM.x, NOSTRIL_RIM.z - 5], [NOSTRIL_RIM.x + 3, NOSTRIL_RIM.z + 4]]) {
    const rim = NOSTRIL_RIM.y + NOSTRIL_RIM.outward * (x - NOSTRIL_RIM.x) + NOSTRIL_RIM.forward * Math.max(z - NOSTRIL_RIM.z, 0);
    for (const mm of [0, 2]) expect(sill(Math.max, { x, y: rim + mm, z })).toBeCloseTo(mm, 1);
  }
});

it('lays the shade of the jaw on the neck and not on its edge, seen from beside her', () => {
  const { material, head } = makeSkinMaterial(flatSkinDetail(), flatSkinPigment());
  const at = shaderOf(head).fragmentShader.match(/round_ \*= (1\.0 - [\d.]+ \* \(1\.0 - smoothstep\(mix\([^;]*down\)\) \* smoothstep\([^;]*, down\));/)?.[1];
  if (!at) throw new Error('no shade of the jaw');
  expect(shaderOf(material).fragmentShader).toContain(at);
  const shade = new Function('smoothstep', 'mix', 'r', 'down', `return ${at};`) as (s: typeof ss, m: typeof mix, r: { z: number }, down: number) => number;
  /** how much of the light is left at a height over the chin and a depth before the ear, millimetres */
  const left = (y: number, z: number) => shade(ss, mix, { z: (z / 1000) * HEAD.s }, ((0.8 * y + 0.6 * z) / 1000) * HEAD.s);
  // along the edge, from beside the chin to under the ear
  for (const [y, z] of [[10, 60], [16, 48], [26, 32], [40, 14]]) expect(left(y, z), `on the edge at ${y}, ${z}`).toBeGreaterThan(0.92);
  // on the neck some 15 mm behind it; and it goes out slowly, over some 70 mm
  for (const [y, z] of [[2, 32], [4, 20], [12, 8]]) expect(left(y, z), `behind it at ${y}, ${z}`).toBeLessThan(0.6);
  expect(left(-30, 14)).toBeGreaterThan(0.55);
  expect(left(-75, 14)).toBeGreaterThan(0.9);
});

it('ends her jaw by a shade on the neck behind it for who stands half round to the side of the light, and not for who stands before her', () => {
  const { head } = makeSkinMaterial(flatSkinDetail(), flatSkinPigment());
  const body = shaderOf(head).fragmentShader.match(/float neckShade\(vec3 r\) {([^}]*)}/)?.[1].replaceAll('float ', 'let ');
  if (!body) throw new Error('no shade on the neck');
  const shade = new Function('smoothstep', 'mix', 'max', 'seenFrom', 'r', body) as (s: typeof ss, m: typeof mix, max: typeof Math.max, seen: () => number, r: { x: number; y: number; z: number }) => number;
  /** how much of the light from before is left at a place of the head, in millimetres, for who has walked so many degrees round to that side (her right, -x) */
  const left = ([x, y, z]: number[], degrees: number) => shade(ss, mix, Math.max, () => -Math.sin((degrees * Math.PI) / 180), { x: (x / 1000) * HEAD.s, y: (y / 1000) * HEAD.s + HEAD.y0, z: (z / 1000) * HEAD.s + HEAD.z0 });
  // (With the shade on the flank of the neck alone the throat stood there at L* 60 beside a jaw of 63, and the face ran on into the neck.)
  for (const edge of [[-40, 26, 48], [-48, 28, 25], [-50, 34, 27]]) expect(left(edge, 35), `on the edge at ${edge}`).toBeGreaterThan(0.95);
  for (const neck of [[-20, 0, 30], [-22, -6, 26], [-32, 4, 17]]) expect(left(neck, 35), `behind it at ${neck}`).toBeLessThan(0.7);
  for (const neck of [[-20, 0, 30], [-22, -6, 26]]) expect(left(neck, 0), `from before at ${neck}`).toBeGreaterThan(0.95);
  // between the two it comes in little by little
  for (let a = 0; a < 35; a += 5) expect(left([-20, 0, 30], a) - left([-20, 0, 30], a + 5), `at ${a + 5} degrees`).toBeLessThan(0.1);
});
