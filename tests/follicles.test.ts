import { expect, it } from 'vitest';
import { BodyMesh } from '../src/body/bodyMesh';
import { BodyHair } from '../src/render/bodyHair';
import { DETAIL_TILE, makeSkinPigment } from '../src/render/skinDetail';
import { toRender } from '../src/render/skinRegions';
import { turned, untold } from './glsl';

it('anchors the down on the pores visible in the rest-space pigment map', () => {
  const body = new BodyMesh();
  const rest = toRender(body, body.rest, 3), normal = toRender(body, body.restN, 3);
  const rays = { uRt0: { value: null }, uRt1: { value: null }, uRtW: { value: 0 } };
  const hair = new BodyHair(body, rest, normal, () => 1, rays, []);
  const { aV, aRoot } = hair.mesh.geometry.attributes;
  const { width, data } = makeSkinPigment().image;
  if (!data) throw new Error('Missing pigment pixels');
  const wrap = (u: number) => Math.floor((u - Math.floor(u)) * width);
  const pore = (u: number, v: number) => data[4 * (wrap(u) + width * wrap(v))] / 255;

  // Reconstruct the roots and sample the closest texel using the shader's three projections.
  // This also exercises triangles straddling the edge of a tile, on both legs.
  let positive = 0, negative = 0, outside = 0, aligned = 0;
  for (let k = 0; k < hair.count; k++) {
    const a = aV.getX(k) * 3, b = aV.getY(k) * 3, c = aV.getZ(k) * 3;
    const u = aRoot.getX(k), v = aRoot.getY(k), w = 1 - u - v;
    if (!(u >= 0 && v >= 0 && w >= -1e-7)) outside++;
    const at = (p: Float32Array, i: number) => w * p[a + i] + u * p[b + i] + v * p[c + i];
    const x = at(rest, 0) / DETAIL_TILE, y = at(rest, 1) / DETAIL_TILE, z = at(rest, 2) / DETAIL_TILE;
    const ax = at(normal, 0) ** 4, ay = at(normal, 1) ** 4, az = at(normal, 2) ** 4;
    const red = (ax * pore(z, y) + ay * pore(x, z) + az * pore(x, y)) / (ax + ay + az);
    if (red > 0.2) aligned++;
    if (x > 0) positive++;
    else negative++;
  }
  expect(outside).toBe(0);
  // (none grow from the seam above the waist up, where the skin of the trunk takes over)
  expect(positive).toBeGreaterThan(45000);
  expect(negative).toBeGreaterThan(45000);
  expect(aligned / hair.count).toBeGreaterThan(0.99);
  // (and its shader gives every smoothstep its edges in order: glsl.ts)
  for (const wrong of [turned, untold]) expect(wrong(hair.mesh.material.vertexShader + hair.mesh.material.fragmentShader)).toEqual([]);
});
