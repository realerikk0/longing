import { DataUtils } from 'three';
import { expect, it } from 'vitest';
import { makeSkinMaterial } from '../src/render/skinMaterial';
import { flatSkinDetail, flatSkinPigment } from '../src/render/skinDetail';
import { flatScatterLUT, makeScatterLUT, SCATTER_MAX_CURV } from '../src/render/skinScatter';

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
