import * as THREE from 'three';

// Light that enters skin comes out again a little way off: blue within a few tenths of a
// millimetre, red up to a few millimetres away. Where the surface curves, light that went in on
// the lit side comes out past the terminator, red the furthest, and the turn from light to
// shadow is soft and warm. Where it is flat, nothing of this shows: a leg is some 60 mm across,
// so the red reaches a degree or two past the terminator on a thigh, but ten on a toe.
//
// The table holds, for every angle to the light and every curvature, what comes out of the
// surface (Penner, "Pre-Integrated Skin Shading", GPU Pro 2, 2011): the light falling on a ring
// of the surface, weighed by how far it travels under the skin. The diffusion profile is that of
// d'Eon and Luebke ("Advanced Techniques for Realistic Real-Time Skin Rendering", GPU Gems 3,
// 2007), six Gaussians per colour. The light itself is a softbox, not a point: its own size
// softens the turn too (a sphere of the given angular radius, Snyder 1996).

/** variance (mm²) and weights for red, green and blue of the six Gaussians */
const PROFILE: [number, number, number, number][] = [
  [0.0064, 0.233, 0.455, 0.649],
  [0.0484, 0.1, 0.336, 0.344],
  [0.187, 0.118, 0.198, 0.0],
  [0.567, 0.113, 0.007, 0.007],
  [1.99, 0.358, 0.004, 0.0],
  [7.41, 0.078, 0.0, 0.0],
];

/** angular radius of the softboxes as the skin sees them (sine): the key is 1.5 by 2.1 m, 3.2 m off */
export const LIGHT_SIN = 0.3;
/** curvature at the top row of the table, 1/mm (a radius of 2 mm) */
export const SCATTER_MAX_CURV = 0.5;
const NX = 128, NY = 48, NS = 1024;
/** mm: as far as light gets under the skin */
const FAR = 8 * Math.sqrt(PROFILE[PROFILE.length - 1][0]);

/** light from a sphere of angular radius asin(s) on a surface at the cosine c to its middle */
function sphereLight(c: number, s: number) {
  if (s <= 0) return Math.max(c, 0);
  if (c >= s) return c;
  if (c <= -s) return 0;
  return ((c + s) * (c + s)) / (4 * s);
}

/**
 * The table: across, the cosine between the normal and the light from -1 to 1; up, the square
 * root of the curvature over SCATTER_MAX_CURV. RGB: the light that comes out, for a light of 1.
 */
export function makeScatterLUT(lightSin = LIGHT_SIN): THREE.DataTexture {
  const data = new Uint16Array(NX * NY * 4);
  // the ring, from -pi to pi (k = NS/2 is the point itself)
  const xs = new Float64Array(NS), cx = new Float64Array(NS), sx = new Float64Array(NS), w = new Float64Array(NS * 3);
  for (let k = 0; k < NS; k++) {
    xs[k] = -Math.PI + (2 * Math.PI * k) / NS;
    cx[k] = Math.cos(xs[k]);
    sx[k] = Math.sin(xs[k]);
  }
  for (let j = 0; j < NY; j++) {
    const t = j / (NY - 1), curv = SCATTER_MAX_CURV * t * t;
    // the weights of the ring, per colour: the profile at the distance along the chord
    const sum = [0, 0, 0];
    let reach = 0;
    for (let k = 0; k < NS; k++) {
      const d = curv > 0 ? (2 / curv) * Math.sin(Math.abs(xs[k]) / 2) : xs[k] === 0 ? 0 : 1e9;
      // (the widest Gaussian is gone by eight of its widths: nothing further off counts)
      if (d > FAR) {
        w[k * 3] = w[k * 3 + 1] = w[k * 3 + 2] = 0;
        continue;
      }
      reach = Math.max(reach, Math.abs(k - NS / 2));
      for (let c = 0; c < 3; c++) {
        let r = 0;
        for (const g of PROFILE) if (g[1 + c] > 0) r += (g[1 + c] * Math.exp((-d * d) / (2 * g[0]))) / (2 * Math.PI * g[0]);
        w[k * 3 + c] = r;
        sum[c] += r;
      }
    }
    const k0 = NS / 2 - reach, k1 = Math.min(NS - 1, NS / 2 + reach);
    for (let i = 0; i < NX; i++) {
      const ct = -1 + (2 * i) / (NX - 1), st = Math.sqrt(Math.max(0, 1 - ct * ct));
      const out = [0, 0, 0];
      for (let k = k0; k <= k1; k++) {
        const f = sphereLight(ct * cx[k] - st * sx[k], lightSin);
        if (f === 0) continue;
        for (let c = 0; c < 3; c++) out[c] += f * w[k * 3 + c];
      }
      const o = (j * NX + i) * 4;
      for (let c = 0; c < 3; c++) data[o + c] = THREE.DataUtils.toHalfFloat(out[c] / sum[c]);
      data[o + 3] = THREE.DataUtils.toHalfFloat(1);
    }
  }
  return lutTexture(data, NY);
}

/**
 * A stand-in for the table, to draw the first frame with: the light of the softboxes on flat
 * skin, the same at every curvature (one row).
 */
export function flatScatterLUT(lightSin = LIGHT_SIN): THREE.DataTexture {
  const data = new Uint16Array(NX * 4);
  for (let i = 0; i < NX; i++) {
    const f = THREE.DataUtils.toHalfFloat(sphereLight(-1 + (2 * i) / (NX - 1), lightSin));
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = f;
    data[i * 4 + 3] = THREE.DataUtils.toHalfFloat(1);
  }
  return lutTexture(data, 1);
}

function lutTexture(data: Uint16Array, rows: number) {
  const tex = new THREE.DataTexture(data, NX, rows, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** GLSL: what comes out of the skin for a light at the cosine c, on skin of curvature curv (1/mm) */
export const SCATTER_PARS = /* glsl */ `
uniform sampler2D uScatter;
vec3 skinScatter(float c, float curv) {
  vec2 uv = vec2(clamp(c * 0.5 + 0.5, 0.0, 1.0) * ${((NX - 1) / NX).toFixed(6)} + ${(0.5 / NX).toFixed(6)},
    sqrt(clamp(curv / ${SCATTER_MAX_CURV.toFixed(4)}, 0.0, 1.0)) * ${((NY - 1) / NY).toFixed(6)} + ${(0.5 / NY).toFixed(6)});
  return texture2D(uScatter, uv).rgb;
}
`;
