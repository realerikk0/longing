import * as THREE from 'three';

// The fine relief of skin, as a tile that repeats without a seam.
//
// Skin is a mosaic of small plateaus between furrows half a millimetre apart, with a follicle
// every millimetre or two sitting on a faint mound, on top of a gentle unevenness a few
// millimetres across. None of it is modelled in the mesh; the shader bends the normal by the
// slopes stored here, and where a pixel is too coarse to show the furrows it widens the
// highlight by the slope it can no longer see (the mean square of the slopes is stored too,
// so every mip level knows how much it has averaged away).

/** side of the tile, metres */
export const DETAIL_TILE = 0.024;
const N = 512;
/** unit of the stored height, metres */
const H_UNIT = 0.0001;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** heights of the tile, metres */
function heights(): Float32Array {
  const W = DETAIL_TILE;
  const rnd = mulberry32(0x51c1a);
  const h = new Float32Array(N * N);

  // plateaus: one feature point per cell of a jittered grid, a little longer one way
  const GX = 44, GY = 34;
  const px = new Float32Array(GX * GY), py = new Float32Array(GX * GY);
  for (let j = 0; j < GY; j++) for (let i = 0; i < GX; i++) {
    px[j * GX + i] = (i + 0.12 + 0.76 * rnd()) / GX;
    py[j * GX + i] = (j + 0.12 + 0.76 * rnd()) / GY;
  }
  // follicles
  const PG = 14;
  const qx = new Float32Array(PG * PG), qy = new Float32Array(PG * PG), qs = new Float32Array(PG * PG);
  for (let j = 0; j < PG; j++) for (let i = 0; i < PG; i++) {
    qx[j * PG + i] = (i + 0.1 + 0.8 * rnd()) / PG;
    qy[j * PG + i] = (j + 0.1 + 0.8 * rnd()) / PG;
    qs[j * PG + i] = 0.55 + 0.9 * rnd();
  }
  // unevenness: two lattices of smooth noise
  const L1 = 6, L2 = 3;
  const n1 = new Float32Array(L1 * L1).map(() => rnd() * 2 - 1), n2 = new Float32Array(L2 * L2).map(() => rnd() * 2 - 1);
  const smooth = (lat: Float32Array, L: number, u: number, v: number) => {
    const x = u * L, y = v * L, i = Math.floor(x), j = Math.floor(y);
    let fx = x - i, fy = y - j;
    fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    fy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const i0 = ((i % L) + L) % L, i1 = (i0 + 1) % L, j0 = ((j % L) + L) % L, j1 = (j0 + 1) % L;
    const a = lat[j0 * L + i0] + (lat[j0 * L + i1] - lat[j0 * L + i0]) * fx;
    const b = lat[j1 * L + i0] + (lat[j1 * L + i1] - lat[j1 * L + i0]) * fx;
    return a + (b - a) * fy;
  };

  const FURROW = 30e-6, FURROW_W = 76e-6, DOME = 9e-6;
  const PIT = 42e-6, PIT_R = 105e-6, MOUND = 20e-6, MOUND_R = 480e-6;
  for (let y = 0; y < N; y++) {
    const v = (y + 0.5) / N, cj = Math.floor(v * GY), pj = Math.floor(v * PG);
    for (let x = 0; x < N; x++) {
      const u = (x + 0.5) / N, ci = Math.floor(u * GX);
      // the two feature points nearest to this texel
      let d1 = 1e9, d2 = 1e9, x1 = 0, y1 = 0, x2 = 0, y2 = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const i = ci + di, j = cj + dj;
        const iw = ((i % GX) + GX) % GX, jw = ((j % GY) + GY) % GY;
        const fx = (px[jw * GX + iw] + (i - iw) / GX - u) * W, fy = (py[jw * GX + iw] + (j - jw) / GY - v) * W;
        const d = fx * fx + fy * fy;
        if (d < d1) { d2 = d1; x2 = x1; y2 = y1; d1 = d; x1 = fx; y1 = fy; } else if (d < d2) { d2 = d; x2 = fx; y2 = fy; }
      }
      // distance to the line between their plateaus
      const edge = (d2 - d1) / (2 * Math.hypot(x2 - x1, y2 - y1) + 1e-12);
      let z = -FURROW * Math.exp(-((edge / FURROW_W) ** 2)) + DOME * Math.min(1, edge / 150e-6);
      // the nearest follicle: a pit on a mound
      const pi = Math.floor(u * PG);
      let r2 = 1e9, sc = 1;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const i = pi + di, j = pj + dj;
        const iw = ((i % PG) + PG) % PG, jw = ((j % PG) + PG) % PG;
        const fx = (qx[jw * PG + iw] + (i - iw) / PG - u) * W, fy = (qy[jw * PG + iw] + (j - jw) / PG - v) * W;
        const d = fx * fx + fy * fy;
        if (d < r2) { r2 = d; sc = qs[jw * PG + iw]; }
      }
      z += sc * (MOUND * Math.exp(-r2 / (MOUND_R * MOUND_R)) - PIT * Math.exp(-r2 / (PIT_R * PIT_R)));
      z += 16e-6 * smooth(n1, L1, u, v) + 26e-6 * smooth(n2, L2, u, v);
      h[y * N + x] = z;
    }
  }
  return h;
}

export interface SkinDetail {
  /** .xy slope of the relief along u and v, .z the mean square of the slope, .w height in units of 0.1 mm */
  texture: THREE.DataTexture;
  /** mean square of the slope over the whole tile */
  variance: number;
}

/** mean square of the slope of the tile, for a stand-in until the tile is made (makeSkinDetail reports the true value) */
const VARIANCE = 0.0467;

/**
 * A flat stand-in for the tile, to draw the first frame with: no relief to see, but the
 * highlight already as wide as the relief makes it from afar.
 */
export function flatSkinDetail(): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Float32Array([0, 0, VARIANCE, 0]), 1, 1, THREE.RGBAFormat, THREE.FloatType);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = texture.minFilter = THREE.NearestFilter;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function makeSkinDetail(maxAnisotropy = 1): SkinDetail {
  const h = heights();
  const texel = DETAIL_TILE / N;
  let level = new Float32Array(N * N * 4);
  let mean = 0, variance = 0;
  for (let i = 0; i < N * N; i++) mean += h[i];
  mean /= N * N;
  for (let y = 0; y < N; y++) {
    const yu = ((y + 1) % N) * N, yd = ((y + N - 1) % N) * N;
    for (let x = 0; x < N; x++) {
      const sx = (h[y * N + ((x + 1) % N)] - h[y * N + ((x + N - 1) % N)]) / (2 * texel);
      const sy = (h[yu + x] - h[yd + x]) / (2 * texel);
      const o = (y * N + x) * 4;
      level[o] = sx; level[o + 1] = sy; level[o + 2] = sx * sx + sy * sy; level[o + 3] = (h[y * N + x] - mean) / H_UNIT;
      variance += level[o + 2];
    }
  }
  variance /= N * N;

  const half = (src: Float32Array) => {
    const out = new Uint16Array(src.length);
    for (let i = 0; i < src.length; i++) out[i] = THREE.DataUtils.toHalfFloat(src[i]);
    return out;
  };
  const mipmaps: { data: Uint16Array; width: number; height: number }[] = [];
  for (let size = N; size >= 1; size >>= 1) {
    mipmaps.push({ data: half(level), width: size, height: size });
    if (size === 1) break;
    const s2 = size >> 1, next = new Float32Array(s2 * s2 * 4);
    for (let y = 0; y < s2; y++) for (let x = 0; x < s2; x++) {
      const a = (2 * y * size + 2 * x) * 4, b = a + 4, c = a + size * 4, d = c + 4, o = (y * s2 + x) * 4;
      for (let k = 0; k < 4; k++) next[o + k] = 0.25 * (level[a + k] + level[b + k] + level[c + k] + level[d + k]);
    }
    level = next;
  }
  const texture = new THREE.DataTexture(mipmaps[0].data, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.mipmaps = mipmaps as unknown as THREE.DataTexture['mipmaps'];
  texture.generateMipmaps = false;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return { texture, variance };
}
