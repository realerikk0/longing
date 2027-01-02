import { bodyRing } from '../body/bodyMesh';
import { SASH } from '../body/sash';
import { LEN, Y_WAIST } from '../sim/skirt';

// How the dress is wrapped below its sash.
//
// The skirt is one length of cloth wound once about the hips, from under the bow before her left
// hip to her right, round her back and to the bow again, where its end lies over its beginning. It
// is gathered into the bow: folds run out of the knot down across her front and level off round
// her right hip, as cloth hangs that is held at one place. Where the end lies over the beginning
// the hem is cut away upward on both, in a notch before her left thigh.
//
// None of that is in the mesh: the cloth that is worked out is a plain tube (sim/skirt.ts). The
// folds are a height the light is turned by, and the notch is not drawn. Both are told from where a
// place lies round the figure and how high, at rest; so the same folds go on from the skirt over the
// band at the hips into the cloth above it (render/skirtMaterial.ts, render/topMaterial.ts).

const f = (v: number) => v.toFixed(5);

export const DRAPE = {
  /** how far round the figure a radian is where the skirt hangs, metres (the folds are laid out by it) */
  round: 0.146,
  /** how far apart the folds lie where they have levelled off, and how high they stand, metres */
  apart: 0.056, high: 0.0058,
  /** within how far round from the knot a fold comes down to its level, metres */
  falls: 0.13,
  /** the edge of the end that lies on top: how far to her left of the knot it leaves the sash, how far below the knot it begins to go toward her middle, and by how much for a metre down */
  edge: { at: 0.012, from: 0.10, by: 0.24 },
  /** how far the end on top stands over the beginning under it at that edge, metres */
  lap: 0.0016,
  /** the notch in the hem: how high it goes and half its breadth at the hem, metres */
  notch: { high: 0.058, half: 0.050 },
};
/** how far below the knot the hem is, along the cloth */
const HEM = SASH.y - Y_WAIST + LEN;

/**
 * GLSL. `drapeHigh(a, y)`: how high the folds stand at the angle a round the figure (from the middle of her front
 * toward her left) and the height y at rest, metres. `drapeNotch(a)`: how far up from the hem the cloth is cut away
 * there, metres along the cloth. `drapeTurn(n, h)`: the normal n turned by a height h. (Wants vnoise: shade.ts.)
 */
export const DRAPE_PARS = /* glsl */ `
float drapeRound(float a) { return (mod(a - ${f(SASH.at)} + 3.14159265, 6.2831853) - 3.14159265) * ${f(DRAPE.round)}; }
float drapeEdge(float down) { return ${f(DRAPE.edge.at)} - ${f(DRAPE.edge.by)} * max(0.0, down - ${f(DRAPE.edge.from)}); }
float drapeHigh(float a, float y) {
  float X = drapeRound(a), down = ${f(SASH.y)} - y, d = X - drapeEdge(down);
  // how far round from the edge into the cloth on top: all the way round the figure
  float s = mod(-d, ${f(2 * Math.PI * DRAPE.round)});
  // (a fold is at one height where it has levelled off, and comes up to the knot from there)
  float open = 1.0 - exp(-max(s, 0.004) / ${f(DRAPE.falls)}), level = down / open;
  // (the angle counted the same way whoever asks, from her back round either side to the front: the cloth above the
  // seam and the cloth below it are told it differently, and the folds go on from one into the other)
  float aw = mod(a + 3.14159265, 6.2831853) - 3.14159265;
  float wob = 0.45 * vnoise(vec3(aw * 1.5, y * 4.0, 1.7)) + 0.14 * vnoise(vec3(aw * 5.0, y * 13.0, 4.1));
  float turn = 6.2831853 * (level / ${f(DRAPE.apart)} + wob), ridge = 0.5 + 0.5 * cos(turn) + 0.12 * cos(2.0 * turn + 1.0);
  float much = smoothstep(0.025, 0.100, s) * (1.0 - smoothstep(0.62, 0.84, s)) * smoothstep(0.035, 0.080, down) * (1.0 - smoothstep(${f(HEM + 0.02)}, ${f(HEM + 0.16)}, level)) * mix(1.0, 0.32, smoothstep(0.17, 0.36, s));
  // the end on top stands over the beginning under it, along its edge
  float lap = ${f(DRAPE.lap)} * (1.0 - smoothstep(-0.0035, 0.0, d)) * (1.0 - smoothstep(0.03, 0.14, -d)) * smoothstep(0.03, 0.06, down);
  // (toward the knot the folds come closer together, and are as much lower: a fold is no steeper there than where it
  // has levelled off, or the light would draw it as a bar; and none of them is left where a pixel holds more than one)
  much *= min(1.0, 1.3 * open) * (1.0 - smoothstep(1.2, 2.6, fwidth(level) * ${f(2 * Math.PI / DRAPE.apart)}));
  return ${f(DRAPE.high)} * much * ridge + lap;
}
float drapeNotch(float a) {
  float d = (drapeRound(a) - drapeEdge(${f(HEM)})) / ${f(DRAPE.notch.half)};
  return ${f(DRAPE.notch.high)} * pow(max(0.0, 1.0 - abs(d)), 0.75);
}
vec3 drapeTurn(vec3 n, float h) {
  vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
  vec3 r1 = cross(py, n), r2 = cross(n, px);
  float det = dot(px, r1);
  if (abs(det) < 1e-12) return n;
  return normalize(n - (dFdx(h) * r1 + dFdy(h) * r2) / det);
}
`;

/**
 * GLSL: `seamAngle(u)`, the angle round the figure at which the column of the skirt lies that is `u` of the way
 * round its seam. (The seam is laid out at even distances along the outline of the hips, which is no circle.)
 */
export function seamAngleGLSL(): string {
  const N = 384, ring = bodyRing(Y_WAIST, N, 0.0075), cum = new Float64Array(N + 1);
  for (let i = 0; i < N; i++) { const j = (i + 1) % N; cum[i + 1] = cum[i] + Math.hypot(ring[j * 3] - ring[i * 3], ring[j * 3 + 2] - ring[i * 3 + 2]); }
  // the angle at even shares of the way round, less what it would be on a circle: as a sum of a few waves
  const M = 256, K = 6, sin = new Float64Array(K + 1), cos = new Float64Array(K + 1);
  for (let m = 0, k = 0; m < M; m++) {
    const at = (cum[N] * m) / M;
    while (k < N - 1 && cum[k + 1] < at) k++;
    const a = ((k + (at - cum[k]) / (cum[k + 1] - cum[k])) / N) * 2 * Math.PI, more = a - (2 * Math.PI * m) / M;
    for (let h = 1; h <= K; h++) { sin[h] += (2 / M) * more * Math.sin((2 * Math.PI * h * m) / M); cos[h] += (2 / M) * more * Math.cos((2 * Math.PI * h * m) / M); }
    cos[0] += more / M;
  }
  let sum = f(cos[0]);
  for (let h = 1; h <= K; h++) sum += ` + ${f(sin[h])} * sin(${h}.0 * t) + ${f(cos[h])} * cos(${h}.0 * t)`;
  return `float seamAngle(float u) { float t = 6.2831853 * u; return t + ${sum}; }\n`;
}
