import * as THREE from 'three';

// The fine relief of skin, as a tile that repeats without a seam, and what colours it in the small.
//
// Skin is crossed by fine lines: a few families of them, each running its own way, a little
// wavy, deeper here and gone there. Where two families cross they cut the surface into small
// lozenges and triangles, half a millimetre to a millimetre across, and finer lines divide
// those again. A follicle sits every two millimetres or so, a small pit on a faint mound. All
// of it lies on a gentle unevenness a few millimetres across. (Cells with walls between them,
// all of a size, are what leather looks like, not skin.)
//
// None of it is modelled in the mesh; the shader bends the normal by the slopes stored here,
// and where a pixel is too coarse to show the lines it widens the highlight by the slope it can
// no longer see (the mean square of the slopes is stored too, so every mip level knows how much
// it has averaged away).

/** side of the tile, metres */
export const DETAIL_TILE = 0.024;
const N = 512;
/** unit of the stored height, metres */
const H_UNIT = 0.0001;
/** One pore per jittered cell. 25 sites/cm² head-on leave room for the denser down of the trunk. */
export const FOLLICLE_GRID = 12;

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

/** a smooth unevenness over the tile that repeats with it, -1..1, with L knots across: kept M texels across, read anywhere */
function field(rnd: () => number, L: number, M = 128) {
  const lat = new Float32Array(L * L).map(() => rnd() * 2 - 1);
  const f = new Float32Array(M * M);
  for (let y = 0; y < M; y++) {
    const gy = (y / M) * L, j = Math.floor(gy);
    let fy = gy - j;
    fy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const j0 = j % L, j1 = (j0 + 1) % L;
    for (let x = 0; x < M; x++) {
      const gx = (x / M) * L, i = Math.floor(gx);
      let fx = gx - i;
      fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
      const i0 = i % L, i1 = (i0 + 1) % L;
      const a = lat[j0 * L + i0] + (lat[j0 * L + i1] - lat[j0 * L + i0]) * fx;
      const b = lat[j1 * L + i0] + (lat[j1 * L + i1] - lat[j1 * L + i0]) * fx;
      f[y * M + x] = a + (b - a) * fy;
    }
  }
  /** at (u, v) of the tile, 0..1 */
  return (u: number, v: number) => {
    const x = u * M, y = v * M, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    const i0 = i & (M - 1), i1 = (i + 1) & (M - 1), j0 = (j & (M - 1)) * M, j1 = ((j + 1) & (M - 1)) * M;
    const a = f[j0 + i0] + (f[j0 + i1] - f[j0 + i0]) * fx, b = f[j1 + i0] + (f[j1 + i1] - f[j1 + i0]) * fx;
    return a + (b - a) * fy;
  };
}

/** where the follicles of the tile sit (0..1), and how large each is */
function follicles() {
  const PG = FOLLICLE_GRID, rnd = mulberry32(0xf011);
  const at: [number, number, number][] = [];
  for (let j = 0; j < PG; j++) for (let i = 0; i < PG; i++) at.push([(i + 0.08 + 0.84 * rnd()) / PG, (j + 0.08 + 0.84 * rnd()) / PG, 0.55 + 0.9 * rnd()]);
  return at;
}

export const FOLLICLES = follicles();

/** add to a tile of n by n texels, around each follicle, what `f` gives at a distance (metres) and for a size, out to `reach` */
function stamp(out: Float32Array, n: number, reach: number, f: (d2: number, size: number) => number) {
  const texel = DETAIL_TILE / n, r = Math.ceil(reach / texel);
  for (const [fu, fv, size] of FOLLICLES) {
    const cx = fu * n - 0.5, cy = fv * n - 0.5, x0 = Math.round(cx), y0 = Math.round(cy);
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const ex = (x0 + dx - cx) * texel, ey = (y0 + dy - cy) * texel, d2 = ex * ex + ey * ey;
      if (d2 > reach * reach) continue;
      out[(((y0 + dy) % n) + n) % n * n + (((x0 + dx) % n) + n) % n] += f(d2, size);
    }
  }
}

/**
 * The families of lines. Each runs across the tile a whole number of times each way (so the
 * tile repeats), `ku` times along u and `kv` along v: its lines lie across (ku, kv), the
 * tile's side over the length of that apart. Deep and wide in metres; `wave` is how far, in
 * spacings, the unevenness pushes a line aside.
 *
 * (v runs up the body on the legs and the trunk: the two main families lie across the limb
 * and slanting over it, the way the lines of the thigh and the shin do.)
 */
const LINES = [
  { ku: 7, kv: 33, deep: 17e-6, wide: 68e-6, wave: 0.5 },
  { ku: 27, kv: -20, deep: 14e-6, wide: 62e-6, wave: 0.5 },
  { ku: 64, kv: 30, deep: 5.5e-6, wide: 50e-6, wave: 0.45 },
  { ku: -24, kv: 70, deep: 5e-6, wide: 50e-6, wave: 0.45 },
  { ku: 52, kv: -55, deep: 4e-6, wide: 48e-6, wave: 0.4 },
];

/**
 * Heights of the tile, metres, and how far each place lies down in a line or a pit (`sunk`, zero
 * or less: the unevenness the lines lie on is not in it).
 */
function heights(): { h: Float32Array; sunk: Float32Array } {
  const rnd = mulberry32(0x51c1a);
  const h = new Float32Array(N * N), sunk = new Float32Array(N * N);
  const warpA = field(rnd, 5), warpB = field(rnd, 9), low = field(rnd, 3), mid = field(rnd, 7);
  const there = LINES.map((_, k) => field(rnd, 4 + k));
  const lines = LINES.map((l) => {
    const space = DETAIL_TILE / Math.hypot(l.ku, l.kv);
    return { ...l, k2: (space / l.wide) ** 2, a: 0.6 + 0.8 * rnd(), b: 0.6 + 0.8 * rnd() };
  });
  for (let y = 0; y < N; y++) {
    const v = (y + 0.5) / N;
    for (let x = 0; x < N; x++) {
      const u = (x + 0.5) / N;
      const wa = warpA(u, v), wb = warpB(u, v);
      let z = 0;
      for (let k = 0; k < lines.length; k++) {
        const l = lines[k];
        const ph = l.ku * u + l.kv * v + l.wave * (l.a * wa + 0.5 * l.b * wb);
        const d = ph - Math.round(ph), e = d * d * l.k2;
        if (e > 7) continue;
        // (a line is deep along one stretch and all but gone along the next)
        z -= l.deep * Math.exp(-e) * Math.min(1.5, Math.max(0.12, 0.75 + 1.5 * there[k](u, v)));
      }
      sunk[y * N + x] = z;
      h[y * N + x] = z + 10e-6 * mid(u, v) + 24e-6 * low(u, v) + 1.2e-6 * (rnd() * 2 - 1);
    }
  }
  // the follicles: a pit on a mound
  const PIT = 30e-6, PIT_R = 85e-6, MOUND = 11e-6, MOUND_R = 380e-6;
  stamp(h, N, 3 * MOUND_R, (d2, s) => s * (MOUND * Math.exp(-d2 / (MOUND_R * MOUND_R)) - PIT * Math.exp(-d2 / (PIT_R * PIT_R))));
  stamp(sunk, N, 3 * PIT_R, (d2, s) => -s * PIT * Math.exp(-d2 / (PIT_R * PIT_R)));
  return { h, sunk };
}

/**
 * What colours the skin in the small, as a tile laid like the relief: .r a follicle (each
 * shows a little darker and redder than the skin around it, a third of a millimetre across),
 * .g how the pigment is grained, .b how the blood is, .a how the film of oil on the skin is
 * (each about one half, and uneven over a millimetre and less).
 */
export function makeSkinPigment(): THREE.DataTexture {
  const M = 256;
  const rnd = mulberry32(0x91e3);
  const dot = new Float32Array(M * M);
  stamp(dot, M, 0.0006, (d2, s) => Math.min(1, s) * Math.exp(-d2 / (0.00017 * 0.00017)));
  // (nothing in it is wider than a millimetre or two: what is uneven over more than that would
  // be seen to come round again with every tile, and is left to the shader)
  const grain = [field(rnd, 23), field(rnd, 47)];
  const blood = [field(rnd, 17), field(rnd, 37)];
  const oil = [field(rnd, 15), field(rnd, 31)];
  const data = new Uint8Array(M * M * 4);
  const byte = (x: number) => Math.round(255 * Math.min(1, Math.max(0, x)));
  for (let y = 0; y < M; y++) {
    const v = (y + 0.5) / M;
    for (let x = 0; x < M; x++) {
      const u = (x + 0.5) / M, o = (y * M + x) * 4;
      data[o] = byte(dot[y * M + x]);
      data[o + 1] = byte(0.5 + 0.3 * grain[0](u, v) + 0.2 * grain[1](u, v));
      // (the blood shows in specks: more of it in a few places, not less in others)
      const b = 0.6 * blood[0](u, v) + 0.4 * blood[1](u, v);
      data[o + 2] = byte(0.45 + 0.3 * b + 0.9 * Math.max(0, b - 0.2));
      data[o + 3] = byte(0.5 + 0.3 * oil[0](u, v) + 0.2 * oil[1](u, v));
    }
  }
  const texture = new THREE.DataTexture(data, M, M, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** a stand-in for the tile of makeSkinPigment until it is made: even skin */
export function flatSkinPigment(): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Uint8Array([0, 128, 128, 128]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export interface SkinDetail {
  /**
   * .xy slope of the relief along u and v, .z the mean square of the slope, .w how far the place lies down in a line
   * or a pit, in units of 0.1 mm, over the tile's mean of that (so from afar, where a pixel takes in many, it is nothing)
   */
  texture: THREE.DataTexture;
  /** mean square of the slope over the whole tile */
  variance: number;
}

/** mean square of the slope of the tile, for a stand-in until the tile is made (makeSkinDetail reports the true value) */
const VARIANCE = 0.0115;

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
  const { h, sunk } = heights();
  const texel = DETAIL_TILE / N;
  let level = new Float32Array(N * N * 4);
  let mean = 0, variance = 0;
  for (let i = 0; i < N * N; i++) mean += sunk[i];
  mean /= N * N;
  for (let y = 0; y < N; y++) {
    const yu = ((y + 1) % N) * N, yd = ((y + N - 1) % N) * N;
    for (let x = 0; x < N; x++) {
      const sx = (h[y * N + ((x + 1) % N)] - h[y * N + ((x + N - 1) % N)]) / (2 * texel);
      const sy = (h[yu + x] - h[yd + x]) / (2 * texel);
      const o = (y * N + x) * 4;
      level[o] = sx; level[o + 1] = sy; level[o + 2] = sx * sx + sy * sy; level[o + 3] = (sunk[y * N + x] - mean) / H_UNIT;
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
