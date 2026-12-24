// The hair at rest: very long, worn down, parted in the middle, with curtain bangs.
//
// It is made of locks, and each lock of single hairs. How the locks run is a matter of style, so
// it is drawn, not worked out: for a few places along the parting there is a curve along which
// the hair from there runs, on the outside of all the rest (BANGS, FRONT, BACK: how it stands up
// from the parting, sweeps over the temple and the ear, and falls). Under those curves lies the
// skin, or the cloth, and between the two the hair is laid in layers: what grows at the parting
// lies on the outside, what grows by the hairline next to the skin. A lock grows from its place
// on the scalp up into its layer and follows it. On the way down the locks draw together into
// bundles; each bundle has its own length, its own waves, and strays its own way.
//
// The hairs of a lock run beside its line; they are not worked out here but where they are drawn
// (render/headHair.ts).
//
// What the hair keeps of the light is worked out here too, once, since it hardly moves over
// itself: all of it is laid into a coarse grid, and from every point of every lock the grid is
// walked toward each lamp and out toward the room.
//
// Everything is in the world at rest. The two sides are drawn alike but do not fall alike.

import { SLIM, UP } from './figure';
import { HEAD, sdSkull } from './headShape';
import { type V3, sdRoundCone } from './shapeKit';
import { type NetMesh, surfaceNet } from './surfaceNets';
import { TOP, sdfTop } from './upperMesh';
import { JOINT, UPPER_ARM, sdfUpper } from './upperShape';

const S = HEAD.s;
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** points along a lock */
export const LOCK_POINTS = 48;

export const HAIR = {
  /** where the parting is, across; from the front hairline back to the crown (front to back, in the head's frame) */
  part: 0.0015, partFront: 0.0835, crown: -0.012,
  /** the ends: of what hangs before the shoulders, and down the back */
  frontTip: HEAD.y0 - 0.338 * S, backTip: HEAD.y0 - 0.482 * S,
  /** it keeps this far off the skin and the cloth */
  off: 0.0025,
};

/** the hair grows above this height on the head (its own frame) at a place seen from above: the hairline */
export function hairline(hx: number, hz: number): number {
  const a = Math.abs(hx);
  // the forehead is bare up to 53 mm over the brows in the middle, a little less to the sides;
  // at the temple the line comes down before the ear, runs over it, and behind it down to the nape
  const front = 0.1750 - 0.007 * ss(0.012, 0.045, a) - 0.028 * ss(0.045, 0.064, a);
  const side = mix(0.128, 0.150, ss(0.020, 0.050, hz)), over = 0.128, nape = 0.050;
  const f = ss(0.040, 0.062, hz);
  const s = hz > -0.004 ? mix(over - 0.010, side, ss(-0.004, 0.030, hz)) : mix(nape, over - 0.010, ss(-0.050, -0.018, hz));
  return mix(s, front, f);
}

/** the parting is no ruled line: how far aside of `HAIR.part` it goes at a place (the head's frame: metres to her left, by how far forward) */
export const strays = (hz: number) => 0.0021 * wander(hz / 0.017, 71) * ss(HAIR.partFront + 0.004, HAIR.partFront - 0.012, hz) * ss(HAIR.crown - 0.010, HAIR.crown + 0.010, hz);

/** a small random number generator: the hair is the same at every start */
function dice(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** the dice of one part of the hair, known by its numbers: what is changed in one part leaves the others as they were */
const diceOf = (...part: number[]) => dice(part.reduce((h, v) => Math.imul(h ^ (v + 1), 0x9e3779b1) ^ (h >>> 13), 20261222));
/** a number that wanders smoothly between -1 and 1 as x goes on, a new one every whole number */
function wander(x: number, seed: number): number {
  const i = Math.floor(x), f = x - i;
  return mix(tossed(i, seed), tossed(i + 1, seed), f * f * (3 - 2 * f));
}
/** what falls to one whole number of such a walk. (The points of a lock ask for the same few again and again, and a sine takes long: the last 4096 of them are kept) */
const TOSSED = { of: new Float64Array(4096).fill(NaN), is: new Float64Array(4096) };
function tossed(k: number, seed: number): number {
  const of = seed * 1024 + k, at = (seed * 37 + k) & 4095;
  if (TOSSED.of[at] !== of) { const s = Math.sin(k * 127.1 + seed * 311.7) * 43758.5453; TOSSED.of[at] = of; TOSSED.is[at] = 2 * (s - Math.floor(s)) - 1; }
  return TOSSED.is[at];
}

// ---- what the hair lies on ---------------------------------------------------------
/** the upper arm as it hangs when she stands. (The figure at rest holds its arms out; what falls before a shoulder has to leave them room.) */
const HANG = (() => { const s = JOINT.shoulder, a: V3 = [s[0] - 0.004, s[1] - 0.011, s[2]]; return { a, b: [a[0] + 0.256 * UPPER_ARM, a[1] - 0.965 * UPPER_ARM, a[2] + 0.05 * UPPER_ARM] as V3 }; })();
/** the figure the hair lies on: skin and cloth, melted together across what is hollow */
const figureAt = (x: number, y: number, z: number): number => {
  const a = Math.abs(x), arm = sdRoundCone(a, y, z, HANG.a, HANG.b, 0.0435 * SLIM, 0.0370 * SLIM) - TOP.thick;
  if (y > TOP.neckTop) return Math.min(sdfUpper(a, y, z, 0.012) - TOP.thick, arm);
  // (where the top is worn, its own outside. With the arm let down the front of the shoulder is pushed out: the cloth stands up to 5 mm further off there than at rest)
  const u = (a - 0.137) / 0.032, v = (y - UP.acromion + 0.047) / 0.048, top = sdfTop(a, y, z) - 0.0050 * Math.exp(-u * u - v * v) * ss(-0.010, 0.020, z);
  return Math.min(y > TOP.neckTop - 0.030 ? Math.min(top, sdfUpper(a, y, z, 0.012) - TOP.thick) : top, arm);
};
/**
 * The same from a net of places 6 mm apart, each worked out when it is first asked about. The hair
 * asks a million times, and nearly always within a finger's breadth of the skin, so that is done four
 * times sooner; what lies between the places is off by less than 0.1 mm on the mean.
 */
const KEPT = { cell: 0.006, lo: [0, 0.90, -0.27], n: [61, 142, 91], at: null as Float32Array | null };
function figure(x: number, y: number, z: number): number {
  const { cell, lo, n: [nx, ny, nz] } = KEPT, at = (KEPT.at ??= new Float32Array(nx * ny * nz).fill(NaN));
  const p = Math.abs(x) / cell, q = (y - lo[1]) / cell, r = (z - lo[2]) / cell, i = Math.floor(p), j = Math.floor(q), k = Math.floor(r);
  if (i >= nx - 1 || j < 0 || j >= ny - 1 || k < 0 || k >= nz - 1) return figureAt(x, y, z);
  let d = 0;
  for (let m = 0; m < 8; m++) {
    const a = i + (m & 1), b = j + ((m >> 1) & 1), c = k + (m >> 2), o = (c * ny + b) * nx + a;
    if (Number.isNaN(at[o])) at[o] = figureAt(a * cell, lo[1] + b * cell, lo[2] + c * cell);
    d += (m & 1 ? p - i : 1 - p + i) * (m & 2 ? q - j : 1 - q + j) * (m & 4 ? r - k : 1 - r + k) * at[o];
  }
  return d;
}
/** the way out of the figure at a place `f0` off it (some 30 mm off the neck the distance is cut off at a limit, and has no slope: away from the middle there) */
function outOf(x: number, y: number, z: number, f0: number): V3 {
  const e = 0.0012, g: V3 = [figure(x + e, y, z) - f0, figure(x, y + e, z) - f0, figure(x, y, z + e) - f0], [a, b, c] = Math.hypot(...g) > 1e-9 ? g : [x, 0, z], l = Math.hypot(a, b, c) || 1;
  return [a / l, b / l, c / l];
}
/** how much further off it keeps by the ear: the ear as it is drawn stands up to 4.3 mm out of the distance function, and a lock is some millimetres broad */
const byEar = (x: number, y: number, z: number) => 0.0065 * ss(0.048, 0.030, Math.hypot(Math.abs(x) / S - 0.072, (y - HEAD.y0) / S - 0.086, (z - HEAD.z0) / S + 0.010));
/** a place on the bare skull in a direction from its middle (the head's frame) */
function onSkull(dx: number, dy: number, dz: number): V3 {
  const c = [0, 0.130, -0.006];
  let lo = 0.03, hi = 0.14;
  for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (sdSkull(Math.abs(c[0] + dx * m), c[1] + dy * m, c[2] + dz * m) < 0) lo = m; else hi = m; }
  return [c[0] + dx * lo, c[1] + dy * lo, c[2] + dz * lo];
}

// ---- the style ---------------------------------------------------------------------
// Curves of the outermost hair of the +X side, from the parting to the ends, for places along the
// parting from the front backward. Millimetres in the frame of the head (headShape.ts). `to`: where
// the scalp ends under each of them: the hindmost roots of its hair.
interface Style { runs: number[][][]; to: number[][]; /** they are bangs: short, and off the forehead */ bangs?: boolean }

/** the curtain bangs: from the front of the parting up and aside, along the hairline, and forward only by the temple, down over the side of the forehead, over the outer end of the brow and the temple; from there they swing back and outward over the top of the ear, and end as a wing that stands off the rest. The first curve is that of the thin veil at their inner edge, the second the edge of the thick hair: it lies close to the temple and comes down behind the end of the brow (64 mm before the ear), so that from the side the eye and the brow are free. What hangs between the two is fine, and lies one lock before the other as seen from the front: from there it looks dense, from the side one looks between them. Right behind the hairline they rise as high over the skull as on the crown: seen from the side the head is round in front too. In the wing the last three curves lie one above the other as a sheet that faces forward and outward; were the middle one further forward, one would look at its underside */
const BANGS: Style = {
  bangs: true,
  runs: [
    [[1.5, 177, 83.5], [7, 183, 87.5], [13.5, 184.5, 92.5], [19, 180.5, 96.5], [22.5, 172, 99.5], [25, 162.5, 101], [27, 153, 101], [29.5, 144, 99.5], [33.5, 135.5, 97], [39, 128.5, 94], [45, 121.5, 90.5], [50.5, 113.5, 86.5], [55, 105, 82], [58, 95, 77.5], [59.5, 84.5, 73.5], [59.5, 74, 69.5], [58.5, 63, 66], [57, 52, 63], [55, 41, 61]],
    [[1.5, 196, 67], [10.5, 204, 70], [21, 204, 75.5], [31.5, 196, 81.5], [40, 183, 85], [45.5, 167.5, 84.5], [50, 151, 79.5], [54.5, 136, 72], [60.5, 124.5, 62.5], [67.5, 115.5, 50.5], [75, 108, 36.5], [83.5, 101.5, 20], [92.5, 95.5, 3.5], [102, 88.5, -10.5], [110.5, 79.5, -21.5], [118, 67.5, -30], [121.5, 53.5, -36], [121, 36, -41], [118, 20, -44]],
    [[1.5, 208.5, 49.5], [8.5, 215.5, 52.3], [20.5, 223, 56.8], [34.5, 217, 61.3], [48, 203, 64.5], [58, 185.5, 65.5], [65, 167, 63.5], [70.5, 148, 58], [76.5, 131.5, 46.5], [84, 118, 31.5], [92.5, 108, 13.5], [101.5, 100.5, -4], [110, 91.5, -19], [117, 80, -30.5], [122, 65, -39], [123.5, 49.5, -45], [122, 35, -49], [119.5, 20, -51], [118, 3, -50]],
    [[1.5, 216, 34], [8, 225.5, 34.8], [20, 235, 36.5], [35, 230.5, 38], [50, 217.5, 38.5], [64, 200.5, 36.5], [76, 179, 32.5], [85.5, 159, 26], [93.5, 139, 16], [101, 121, 3], [108.5, 106, -12], [115.5, 95, -27], [122.5, 85, -39], [128, 71.5, -49], [128.5, 56, -56], [124.5, 42, -60], [119.5, 27, -63], [116.5, 9, -64], [117, -11, -61]],
  ],
  to: [[22, 173.5, 82], [38, 169, 75], [52, 157, 62], [62, 146, 48]],
};
/**
 * Not all of the bangs go out into that wing. These curves leave the temple with the last three of
 * them, but by the ear they turn down and run on into what falls before the shoulder, on the
 * outside of it. Each bundle goes its own way somewhere between the two: so they turn down one here
 * and one there, the wing has no closed lower edge, and no ground shows behind its ends.
 */
const SWEEP: Style = {
  bangs: true,
  runs: [
    [...BANGS.runs[1].slice(0, 11), [82, 100.5, 21], [90, 91, 4], [98, 78, -11], [104, 62, -22], [107, 43, -28], [107, 20, -27], [104, -6, -18], [101, -35, -1], [100, -66, 21]],
    [...BANGS.runs[2].slice(0, 11), [100, 99, -3], [107.5, 88, -18], [112, 73, -30], [113.5, 55, -37], [112.5, 34, -39], [112, 8, -34], [114.5, -19, -21], [118.5, -48, -1], [123, -80, 23]],
    [...BANGS.runs[3].slice(0, 11), [114, 92, -28], [117, 76, -41], [117, 57, -48], [115, 35, -50], [114.5, 9, -46], [118.5, -18, -32], [124.5, -46, -10], [131, -77, 15], [138, -108, 36]],
  ],
  to: BANGS.to.slice(1),
};
/** what falls before the shoulder: back over the top of the ear, down behind it, and forward again onto the chest. The last two curves start forward behind the neck, some 50 mm over the cloth, under the hair of the back, and go over the ridge of the shoulder (it is highest 30 mm behind the ear, 50 to 63 mm under the chin) at 45 degrees and more: hair that came down on the ridge first and turned there would lie across the shoulder like a strap */
const FRONT: Style = {
  runs: [
    [[1.5, 214.5, 38], [9, 224.5, 38.8], [22, 232.5, 40], [41, 224.5, 40.6], [58, 205, 37.5], [71, 181, 32], [82, 160, 24], [90, 138, 13], [97, 117, -2], [104.5, 95, -18], [108, 70, -30], [106, 36, -28], [102, 0, -13], [98, -33, 6], [95, -66, 28], [96, -104, 51], [99, -153, 79], [99, -206, 101], [95, -270, 109], [88, -352, 103]],
    [[1.5, 222.5, 19], [6, 234.5, 19.6], [18.5, 245, 20.6], [40, 236, 21.3], [62, 212, 18], [76, 191, 13], [87, 168, 5], [96.5, 145, -6], [105.5, 121, -19], [111.5, 97, -31], [111.5, 72, -40], [109.5, 37, -41], [111, 3, -31], [115.5, -29, -12], [120, -61, 10], [124, -100, 38], [130, -151, 63], [130, -206, 84], [122, -274, 95], [108, -358, 93]],
    [[1.5, 227.5, 1], [3.5, 244, 1], [15, 249.5, 0], [40, 238, -4], [63, 216, -10], [78, 196, -17], [90, 173.5, -25], [99, 152, -34], [107, 127, -42], [111.5, 101, -49], [111.5, 75, -53], [111, 40, -53], [114, 6, -46], [120, -24, -30], [127, -53, -4], [135, -89, 26], [143, -144, 50], [144, -201, 62], [136, -266, 73], [122, -348, 79]],
  ],
  to: [[67, 139, 34], [75, 121, 5], [70, 107, -27]],
};
/** what falls down the back, from beside the ear round to the middle. Its first curve falls over the place where the hair before the shoulder starts forward, and covers it */
const BACK: Style = {
  runs: [
    [[1.5, 227.5, 1], [3.5, 244, 1], [15, 249.5, 0], [40, 238, -5], [63, 216, -12], [78, 195.5, -19], [90, 172.5, -28], [99, 151, -38], [107, 126, -48], [114, 100, -55], [116.5, 73, -57], [118.5, 37, -56], [121.5, 0, -53], [125, -41, -58], [122, -86, -83], [115, -137, -111], [111, -192, -128], [107, -252, -130], [100, -320, -128], [86, -398, -120]],
    [[1.5, 227.5, -2], [4, 245, -5], [14, 248.5, -17], [33, 236, -36], [50, 218, -51], [62.5, 195.5, -63.5], [71, 172, -75], [77, 147, -80], [81, 122, -84], [84, 97, -87], [87.5, 72, -90], [91, 37, -96], [93.5, 0, -103], [96, -43, -110], [97, -90, -120], [97, -142, -133], [95, -202, -140], [90, -268, -137], [82, -343, -132], [68, -432, -124]],
    [[1, 227.5, -3], [2.5, 245.5, -8], [7, 248.5, -21], [18, 237.5, -43], [29, 219, -62], [37.5, 196, -78], [43, 172, -92], [46, 146, -96], [48, 120, -98], [49, 95, -99], [50, 70, -101], [51, 35, -107], [52, -2, -114], [53, -46, -121], [54, -94, -130], [54, -147, -142], [54, -211, -148], [52, -282, -143], [47, -366, -135], [38, -466, -127]],
    [[0, 227.5, -4], [0, 246, -9], [0, 248.5, -22], [0, 238, -44], [0, 219.5, -65], [0, 194.5, -83], [0, 169, -98], [0, 143, -102], [0, 118, -102], [0, 93, -102], [0, 68, -104], [0, 33, -110], [0, -4, -117], [0, -49, -124], [0, -99, -133], [0, -154, -145], [0, -221, -149], [0, -297, -143], [0, -386, -134], [0, -490, -127]],
  ],
  to: [[69, 104, -30], [51, 66, -46], [27, 52, -63], [0, 51, -71]],
};
/** below the jaw the under layers of what falls before the shoulder lie so much further in than the outer ones, beside the neck: by the points of its curves, millimetres (on the shoulder those of the last curves less, or it would show between the outer locks) */
const BESIDE_NECK = [0, 0, 0, 0, 0, 0, 0, 0, 0, 8, 32, 58, 62, 60, 58, 55, 47, 33, 21, 13];

/** how thick what falls before the shoulders is over the cloth of the chest, metres */
const SHEET = 0.016;

/** a smooth curve through points, at t counted in points */
function through(p: number[][], t: number): number[] {
  const n = p.length - 1, i = Math.min(n - 1, Math.max(0, Math.floor(t))), u = t - i, u2 = u * u, u3 = u2 * u, a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(n, i + 2)];
  return b.map((v, k) => (2 * u3 - 3 * u2 + 1) * v + 0.5 * (u3 - 2 * u2 + u) * (c[k] - a[k]) + (3 * u2 - 2 * u3) * c[k] + 0.5 * (u3 - u2) * (d[k] - v));
}

/** one side of a style in the world, as a net: lines side by side (`NU` to a curve given), each of nodes one after the other (`NJ` to a point given) */
interface Sheet {
  side: number; lines: number; nodes: number;
  /** where the outermost hair runs, where the innermost, and the way out of the layers: x, y, z */
  over: Float64Array; under: Float64Array; way: Float64Array;
  style: Style;
}
const NU = 4, NJ = 3;
/** From this point of the curves on the long hair has twice as many nodes: below the shoulder the points lie up to 104 mm apart, and with 35 mm from one node to the next a wave of 12 cm would be drawn as a zigzag */
const FINER = 12;
/** the node at a point of a style's curves, and the point at a node */
const nodeOf = (s: Style, j: number) => NJ * (s.bangs || j <= FINER ? j : 2 * j - FINER);
const pointOf = (s: Style, k: number) => (s.bangs || k <= NJ * FINER ? k / NJ : 0.5 * (k / NJ + FINER));
/** a point of the +X side of the head's frame, millimetres, in the world, on that side of the parting */
const world = (p: number[], side: number): V3 => [(side > 0 ? p[0] : 2000 * HAIR.part - p[0]) * 0.001 * S, HEAD.y0 + p[1] * 0.001 * S, HEAD.z0 + p[2] * 0.001 * S];

function makeSheet(style: Style, side: number): Sheet {
  const lines = NU * (style.runs.length - 1) + 1, nodes = nodeOf(style, style.runs[0].length - 1) + 1, n = lines * nodes * 3;
  const over = new Float64Array(n), under = new Float64Array(n), way = new Float64Array(n), bangs = style.bangs === true;
  for (let i = 0; i < lines; i++) for (let k = 0; k < nodes; k++) {
    const o = (i * nodes + k) * 3, j = pointOf(style, k), p = world(through(style.runs.map((r) => through(r, j)), i / NU), side);
    // (the hair before the shoulders falls a little to her right: there it stands out further over the shoulder, and on her left all of it lies closer to the middle)
    if (style === FRONT) p[0] -= S * (side < 0 ? 0.008 * ss(0.6, 1.8, i / NU) * ss(11.5, 14, j) * (1 - ss(15, 17.5, j)) : 0.016 * ss(-0.4, 1.9, i / NU) * ss(12, 15.5, j) * (1 - 0.7 * ss(16.5, 19, j)));
    // (nor do the two hang alike: on her left they stand out furthest some 140 mm under the chin and draw in below that, on her right they do so only at 220 to 240)
    if (style === FRONT) { const at = (c: number, r: number) => Math.exp(-(((j - c) / r) ** 2)); p[0] += side * S * ss(0.5, 1.7, i / NU) * (side > 0 ? 0.007 * at(15, 0.9) - 0.020 * at(17.3, 1.4) : 0.011 * at(17.7, 1.1) - 0.018 * at(15.1, 1.2)); }
    // (the curtain before the temple hangs some 4 mm nearer to the face on her left than on her right)
    if (style === BANGS) p[0] -= 0.0036 * S * ss(5, 10, j) * (1 - ss(0.8, 1.8, i / NU));
    // (and beside the neck and on the chest the edge of the hair is no plumb line)
    if (style === FRONT) p[0] += 0.007 * S * wander(j / 2.2, side + 95) * ss(10, 12.5, j) * (1 - ss(0.4, 1.6, i / NU));
    // (and the round of the head is no turned part, nor are its two halves one the mirror of the other: here it stands a few millimetres higher, there lower)
    const swell = 0.0024 * S * ss(1, 3, j) * (1 - ss(7, 11, j)) * wander(0.8 * (i / NU) + 0.5 * (j) + (style === BACK ? 2 : 0), side + 33);
    p[0] += side * 0.6 * swell; p[1] += 0.8 * swell;
    // (from the shoulder down it lies before the chest as a sheet some 16 mm thick, one lock over the
    // other. The curves go nearer to the cloth than that, here and there into it: followed as they are
    // all the layers would be laid down on it side by side, and run through one another)
    if (style === FRONT) for (let it = 0; it < 3; it++) {
      const f = figure(...p), left = SHEET * S * ss(12.4, 14.2, j) * (1 - 0.3 * ss(0.8, 2, i / NU)) - f, by = 0.5 * (left + Math.hypot(left, 0.006 * S)) * ss(12.4, 13.4, j);
      if (by > 1e-4) outOf(...p, f).forEach((g, c) => { p[c] += g * by * (it ? 0.5 : 1); });
    }
    const q = [...p] as V3;
    if (style === FRONT) q[0] -= side * through(BESIDE_NECK.map((v) => [v]), j)[0] * 0.001 * S * (1 - 0.65 * ss(0.8, 2, i / NU) * ss(12, 15, j));
    // (down onto the skin or the cloth)
    for (let it = 0; it < 4; it++) { const f = figure(...q), g = outOf(...q, f); for (let c = 0; c < 3; c++) q[c] -= g[c] * (f - HAIR.off - byEar(...q)); }
    if (bangs) {
      // (the bangs stand off the forehead: they lie on no skin but the scalp)
      const h = hairline(q[0] / S, (q[2] - HEAD.z0) / S), bare = ss(0.002, -0.014, (q[1] - HEAD.y0) / S - h);
      for (let c = 0; c < 3; c++) q[c] += (p[c] - q[c]) * 0.4 * bare;
    }
    // (nor does what falls down the back follow the cloth into the small of it: from the shoulder blades on it hangs, one layer behind the other, and closer together the nearer it comes to the ends)
    if (style === BACK && j > 14) {
      const deep = S * through([[0.075], [0.066], [0.056], [0.043], [0.031], [0.024]], j - 14)[0], far = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      if (far > deep) for (let c = 0; c < 3; c++) q[c] = p[c] + (q[c] - p[c]) * (deep / far);
    }
    over.set(p, o); under.set(q, o);
  }
  // (The innermost hair does not follow the skin into every hollow: from behind the ear to the ridge
  // of the shoulder it hangs across, where the nearest of the figure is now the neck, now the shoulder,
  // and laid down onto that it would make a corner)
  for (let i = 0; i < lines; i++) {
    const row = Array.from(under.subarray(i * nodes * 3, (i + 1) * nodes * 3));
    for (let it = 0; it < (style.bangs ? 9 : 18); it++) {
      even(row, 0.25);
      if (it % 3 === 2) for (let j = 0; j < nodes; j++) {
        const [x, y, z] = row.slice(j * 3, j * 3 + 3), want = HAIR.off + byEar(x, y, z);
        const f = figure(x, y, z);
        if (f < want) outOf(x, y, z, f).forEach((g, c) => { row[j * 3 + c] += g * (want - f); });
      }
    }
    under.set(row, i * nodes * 3);
    // (nor does the outermost keep the corners it got where it was lifted off the cloth: it lies well clear of that)
    if (style === FRONT) { const top = Array.from(over.subarray((i * nodes + NJ * 10) * 3, (i + 1) * nodes * 3)); for (let it = 0; it < 5; it++) even(top, 0.25); over.set(top, (i * nodes + NJ * 10) * 3); }
  }
  // the way out is square to the outermost layer
  const at = (i: number, j: number, c: number) => over[(Math.min(lines - 1, Math.max(0, i)) * nodes + Math.min(nodes - 1, Math.max(0, j))) * 3 + c];
  for (let i = 0; i < lines; i++) for (let j = 0; j < nodes; j++) {
    const a = [0, 1, 2].map((c) => at(i, j + 1, c) - at(i, j - 1, c)), b = [0, 1, 2].map((c) => at(i + 1, j, c) - at(i - 1, j, c));
    const w = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = (Math.hypot(w[0], w[1], w[2]) || 1) * side;
    way.set(w.map((v) => v / l), (i * nodes + j) * 3);
  }
  return { side, lines, nodes, over, under, way, style };
}
/** a value of a net at one of its nodes, between two of its lines: at u counted in curves */
function read(s: Sheet, a: Float64Array, u: number, node: number, out: number[]) {
  const x = u * NU, i = Math.min(s.lines - 2, Math.max(0, Math.floor(x))), f = x - i, o = (i * s.nodes + Math.min(s.nodes - 1, node)) * 3, p = o + s.nodes * 3;
  for (let c = 0; c < 3; c++) out[c] = (1 - f) * a[o + c] + f * a[p + c];
}

/** the locks as they lie at rest */
export interface Locks {
  /** how many: first those of the mass, then the `bangs` of the bangs, last the `loose` ones that are single hairs */
  n: number; bangs: number; loose: number;
  /** per lock, LOCK_POINTS points: x, y, z, and how open the place is to the room (0..1) */
  pos: Float32Array;
  /** per point: the way out from the figure, and how long the lock is up to there (metres) */
  out: Float32Array;
  /** per point: how much of each of the lamps gets there (0..1) */
  light: Float32Array;
  /** per lock: half its breadth at the root, along it and at the ends (metres), and a number of its own (0..1) */
  size: Float32Array;
  /** per lock: how many hairs it has, how thick they are drawn against the others, whether it is one of the outside (0), lies under the rest (1), is short and fine but dense (2) or so thin that it is seen through (from there, where it lies on the rest, to 3, where light comes through it from the skin or the room behind), and whether it is part of the mass that stands in the light (1) or light goes through it (0; and -1 of single hairs that come out of the mass and have no root where they begin) */
  hairs: Float32Array;
  /** per lock: how far up it lies among those it crosses (0..1): all the locks of a bundle about as far, and the bundles beside it otherwise; a hair that leaves a lock as far as that, one that falls by itself in the middle, and what only fills up under the rest under all of it */
  rank: Float32Array;
}

/** a row of points and at each the way out of the layer; `first`: the node of the sheet it starts at, each further point lies at the next one */
interface Path { p: number[]; n: number[]; first: number }

/** how far a lock of the bangs has gone over to those that turn down (`by`: the net of their curves, `share`: 0 not at all, 1 all the way) */
interface Turn { by: Sheet; share: number }

/** a lock left to itself: from its root on the scalp, `u` along the parting (counted in curves) and `v` on the way from there to the hairline (0..1), up into its layer and along it to the point `end` of the curves; on the way it goes `drift` curves aside, so that no two run quite alike and some cross */
function lay(sheet: Sheet, u: number, v: number, end: number, drift: number, leaves = 0, at = 9, turn?: Turn): Path {
  const { style, side } = sheet, c = [0, 130, -6], w = Math.min(style.runs.length - 1, Math.max(0, u)), a = through(style.runs.map((r) => r[0]), w).map((x, i) => x - c[i]), b = through(style.to, w).map((x, i) => x - c[i]);
  // the root: on the way over the round of the scalp, and not past the hairline
  const la = Math.hypot(a[0], a[1], a[2]), lb = Math.hypot(b[0], b[1], b[2]), ang = Math.acos(Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb)));
  let h: V3 = [0, 0, 0];
  for (let way = v; ; way -= 0.02) {
    const wa = Math.sin((1 - way) * ang) / la, wb = Math.sin(way * ang) / lb, d = [0, 1, 2].map((i) => a[i] * wa + b[i] * wb), l = Math.hypot(d[0], d[1], d[2]);
    h = onSkull(d[0] / l, d[1] / l, d[2] / l);
    if (way <= 0 || h[1] > hairline(h[0], h[2]) + 0.001) break;
  }
  // (the parting is drawn by hand: it goes a little to the one side and the other, and what grows by it with it)
  const bent = side * strays(h[2]) * ss(0.25, 0, v), d = Math.hypot(h[0] + bent, h[1] - 0.130, h[2] + 0.006);
  if (bent) h = onSkull((h[0] + bent) / d, (h[1] - 0.130) / d, (h[2] + 0.006) / d);
  const root = world(h.map((x) => x * 1000), side);
  // where it joins the sheet: at the point over the root
  const P = [0, 0, 0], Q = [0, 0, 0], W = [0, 0, 0], R = [0, 0, 0];
  let first = 0, near = 9;
  for (let k = 0; k < 11 * NJ; k++) { read(sheet, sheet.under, u, k, Q); const e = Math.hypot(Q[0] - root[0], Q[1] - root[1], Q[2] - root[2]); if (e < near) { near = e; first = k; } }
  const from = first / NJ, m = Math.max(4, Math.ceil(nodeOf(style, end)) - first), p: number[] = [], n: number[] = [], off = [0, 0, 0];
  let run = 0;
  for (let i = 0; i <= m; i++) {
    // (what lies before the first curve does so only from the shoulder down: on the round of the head it would stand off. And what leaves the edge of the back does so on the ridge of the shoulder, where it covers the neck, and comes back for the greater part below it, or it would hang beside the rest as a strap)
    const k = first + i, j = pointOf(style, k), x = Math.min(style.runs.length - 0.65, Math.max(mix(-0.1, Math.min(u, -0.1) - (style === BACK ? 1.2 : 0.2) * Math.abs(wander(u * 61, 5)) - (style === FRONT ? Math.max(0, leaves) : 0), ss(8, 12, j)), u + drift * ss(from, from + 9, j) - leaves * ss(at, at + 5, j) * (style === BACK ? 1 - 0.6 * ss(12.5, 15, j) : 1)));
    read(sheet, sheet.over, x, k, P); read(sheet, sheet.under, x, k, Q); read(sheet, sheet.way, x, k, W);
    if (turn && j > 8) {
      const { by, share } = turn, y = Math.max(-0.1, x - 1);
      read(by, by.over, y, k, R); for (let c = 0; c < 3; c++) P[c] = mix(P[c], R[c], share);
      read(by, by.under, y, k, R); for (let c = 0; c < 3; c++) Q[c] = mix(Q[c], R[c], share);
    }
    // (up from the scalp into its layer: gently, or each hair would stand up from its root and bend over)
    const rise = (1 - v) * ss(0, mix(style.bangs ? 0.007 : 0.010, 0.055, Math.min(1, v * 5)), run);
    for (let c = 0; c < 3; c++) { P[c] = Q[c] + (P[c] - Q[c]) * rise; if (i === 0) off[c] = root[c] - P[c]; P[c] += off[c] * (1 - ss(0, style.bangs ? 0.03 : 0.05, run)); }
    if (i > 0) run += Math.hypot(P[0] - p[i * 3 - 3], P[1] - p[i * 3 - 2], P[2] - p[i * 3 - 1]);
    p.push(P[0], P[1], P[2]); n.push(W[0], W[1], W[2]);
  }
  // (round where it bends over by the parting: a hair makes no corner)
  for (let it = 0; it < 3; it++) for (let c = 0; c < 3; c++) { let was = p[c]; for (let i = 1; i < Math.min(m, 16); i++) { const o = i * 3 + c, x = p[o]; p[o] = mix(0.25 * was + 0.5 * x + 0.25 * p[o + 3], x, ss(11, 16, i)); was = x; } }
  return { p, n, first };
}

/** a bundle: locks that run together from the height of the ears on */
interface Bundle {
  sheet: Sheet; u: number; v: number; end: number; keep: number; drift: number;
  /** how far it leaves the edge of its sheet, curves, and from which point of them on */
  leaves: number; at: number;
  /** how far it lies off the outermost layer, metres, and between which points of the curves; and how far here and there on the head */
  off: number; loose: number[]; lift: number;
  /** half its breadth and half its thickness, metres */
  wide: number; deep: number;
  /** how much lower than the curves it hangs over the temple, metres (below nought: how much higher) */
  sag: number;
  /** its waves: how far they go, how long they are (metres), where they start; how far it strays, and a seed for that; how far it turns about itself */
  wave: number; length: number; phase: number; stray: number; seed: number; twist: number;
  /** how far it goes with the broad waves that all the hair about it makes, metres */
  broad: number;
  /** of the bangs: how far it turns down by the ear, and how far its end is thrown aside, up or down, and back, metres */
  turn?: Turn; flick: number[];
  /** of the bangs: from this point of the curves on it lets go of the rest, and hangs down out of their lower edge */
  goes: number;
}
/** the middle of a bundle, with its waves: and at each point the way across it */
interface Core extends Path { b: number[]; /** by how much the waves have moved it */ d: number[] }
function lead(k: Bundle): Core {
  const path = lay(k.sheet, k.u, k.v, k.end, k.drift, k.leaves, k.at, k.turn), { p, n, first } = path, m = p.length / 3, b: number[] = [], d: number[] = [], long = !k.sheet.style.bangs;
  let run = 0;
  for (let i = 0; i < m; i++) {
    const o = i * 3, e = Math.min(m - 1, i + 1) * 3, f = Math.max(0, i - 1) * 3, j = pointOf(k.sheet.style, first + i);
    if (i > 0) run += Math.hypot(p[o] - p[f], p[o + 1] - p[f + 1], p[o + 2] - p[f + 2]);
    const T = [p[e] - p[f], p[e + 1] - p[f + 1], p[e + 2] - p[f + 2]], tl = Math.hypot(T[0], T[1], T[2]) || 1, N = [n[o], n[o + 1], n[o + 2]];
    const B = [(T[1] * N[2] - T[2] * N[1]) / tl, (T[2] * N[0] - T[0] * N[2]) / tl, (T[0] * N[1] - T[1] * N[0]) / tl], bl = Math.hypot(B[0], B[1], B[2]) || 1;
    // (the waves grow stronger toward the ends, and a little shorter; down the back the hair is nearly straight as far as the nape. What goes over the shoulder lies on it, and does not swing out to the side there and back; and the outermost of what falls behind it swings by half: it would stand off the rest as a strap, with the cloth seen in between)
    const loose = long ? ss(5, 12, j) : ss(2, 9, j), late = k.sheet.style === BACK ? (0.3 + 1.25 * ss(9, 15.5, j)) * (1 - 0.5 * ss(0.8, 0.2, k.u) * ss(11, 13, j) * ss(18, 16, j)) : long ? (0.55 + 0.75 * ss(8, 17, j)) * (1 - 0.7 * ss(1.75, 1.95, k.u) * ss(10.5, 12.5, j) * ss(16.5, 14.5, j)) : 1, thrown = ss(k.end - 5, k.end, j) ** 1.5, turn = k.phase + ((6.2832 * run) / k.length) * (1 + 0.10 * run) + 1.3 * (k.broad ? wander(run / 0.17 + 0.5 * k.u, k.sheet.side + 91) : wander(run / 0.17, k.seed + 8));
    const across = loose * (k.wave * late * Math.sin(turn) + k.broad * late * wander(run / 0.095 + 0.5 * k.u, k.sheet.side + 81) + k.stray * wander(run / 0.12, k.seed)) + 0.0022 * ss(0.01, 0.05, run) * wander(run / 0.08, k.seed + 6);
    const outward = loose * (0.5 * k.wave * late * Math.cos(turn) + 0.3 * k.stray * wander(run / 0.14, k.seed + 3)) + k.off * ss(k.loose[0], k.loose[0] + 3.5, j) * (1 - ss(k.loose[1] - 3.5, k.loose[1], j)) + k.lift * ss(0.03, 0.09, run) * (0.5 + 0.5 * wander(run / 0.05, k.seed + 9)) * (1 - ss(9, 13, j)), down = k.sag * ss(5, 9.5, j) * (1 - ss(10, k.sag < 0 ? 13 : 15, j));
    for (let x = 0; x < 3; x++) { b.push(B[x] / bl); d.push((B[x] / bl) * across + N[x] * outward - (x === 1 ? down : 0) + k.flick[x] * thrown); }
  }
  return { ...path, b, d };
}
/** a lock of a bundle: `a`, `t` its place across and through the bundle (-1..1), `ga` that of the strand of the bundle it belongs to, which has an end of its own; and how far under the curves its end hangs, metres, where the bundle lets go of them */
function join(k: Bundle, core: Core, u: number, v: number, a: number, t: number, ga: number, end: number, seed: number, falls = 0): Path {
  const path = lay(k.sheet, u, v, Math.min(end, k.end), k.drift, k.leaves, k.at, k.turn), { p, n, first } = path, m = p.length / 3, long = !k.sheet.style.bangs, last = core.p.length / 3 - 1, from = first / NJ;
  let run = 0;
  const was = [p[0], p[1], p[2]];
  for (let i = 0; i < m; i++) {
    const o = i * 3, j = pointOf(k.sheet.style, first + i), at = Math.min(last, Math.max(0, first + i - core.first)) * 3;
    if (i > 0) run += Math.hypot(p[o] - was[0], p[o + 1] - was[1], p[o + 2] - was[2]);
    for (let x = 0; x < 3; x++) was[x] = p[o + x];
    // how much it goes with the bundle (not at the root), and how far the bundle has drawn together (over the crown it lies flat, and is round only where it hangs; behind the shoulder those next to the neck draw together by less, or the cloth and the neck would be seen between them and what falls before the shoulder)
    const grown = ss(0, 0.03, run), with_ = k.keep * (long ? 0.7 * ss(0.4, 2.8, j) + 0.3 * ss(5, 11, j) : 0.7 * ss(0.4, 2.8, j) + 0.3 * ss(3, 8, j)) * grown, near = ss(0.35, 0.95, (j - from) / (end - from)) * (k.sheet.style === BACK ? mix(0.62, 1, ss(0.7, 1.5, k.u)) : 1), turn = k.twist * ss(6, 19, j), ca = Math.cos(turn), sa = Math.sin(turn);
    const x1 = mix(a, ga, Math.max(0.85 * near, k.lift > 0 ? 0.55 * ss(0.5, 2.5, j) * (1 - 0.5 * ss(6, 11, j)) : 0)), w = k.wide * mix(1, long ? 0.34 : 0.85, near), h = k.deep * mix(1, 0.25, near) * mix(0.35, 1, ss(2, 8, j)), q = x1 * w * ca - t * h * sa, r = x1 * w * sa + t * h * ca;
    // (it wavers a little by itself, more where it hangs, most in what is seen of the lengths: side by side in step the locks would be ribbons)
    // (what lets go bends down further and further, as a thread does that is held at one end, and stays behind the others on the way back)
    const let_ = falls ? Math.max(0, (j - k.goes) / (end - k.goes)) ** 2 : 0;
    const free = ss(0.18, 0.5, run) * (k.broad ? 1.5 : 1), own = mix(0.0021, 0.0052, free) * ss(0.01, 0.06, run) * wander(run / (long ? 0.105 : 0.07), seed), own2 = mix(0.0011, 0.0026, free) * ss(0.02, 0.08, run) * wander(run / (long ? 0.11 : 0.075), seed + 5);
    for (let x = 0; x < 3; x++) {
      const y = at + x, B = core.b[y], N = core.n[y], to = core.p[y] + B * q + N * r;
      p[o + x] = mix(p[o + x], to, with_) + core.d[y] * grown + B * own + N * own2 - (x === 1 ? 1 : x === 2 ? -0.35 : -0.15 * k.sheet.side) * falls * let_;
      n[o + x] = mix(n[o + x], N * ca - B * sa * 0.6, with_);
    }
  }
  return path;
}

/** a row of points evened out, but for its two ends: each takes this share of what the two beside it are off it */
function even(p: number[], share: number) {
  for (let c = 0; c < 3; c++) { let was = p[c]; for (let o = c + 3; o < p.length - 3; o += 3) { const x = p[o]; p[o] = share * (was + p[o + 3]) + (1 - 2 * share) * x; was = x; } }
}

/** out of whatever it runs into, and smooth again: a point that is pushed out by itself makes a corner. (The last time only what evening out has taken in again by a fifth is pushed) */
function clear({ p }: Path) {
  const m = p.length / 3, far = new Uint8Array(m);
  for (let it = 0; it < 4; it++) {
    let hit = false;
    for (let i = 0; i < m; i++) {
      // (what was well clear is not looked at again: what its neighbours are moved by moves it by a quarter of that)
      if (far[i]) continue;
      // (the root is on the skin)
      const o = i * 3, want = i === 0 ? 0 : (HAIR.off + byEar(p[o], p[o + 1], p[o + 2])) * Math.min(1, 0.4 + 0.2 * i) * (it < 3 ? 1 : 0.8), f = figure(p[o], p[o + 1], p[o + 2]);
      if (f > want + 0.006) far[i] = 1;
      if (f >= want) continue;
      const g = outOf(p[o], p[o + 1], p[o + 2], f);
      for (let c = 0; c < 3; c++) p[o + c] += g[c] * (want - f);
      hit = true;
    }
    if (!hit || it === 3) return;
    even(p, 0.25);
  }
}

/** a place on a smooth curve through a row of points, `t` counted in points */
function spot(p: number[], t: number): V3 {
  const m = p.length / 3, i = Math.min(m - 2, Math.max(0, Math.floor(t))), u = t - i, u2 = u * u, u3 = u2 * u, a = i * 3, b = Math.max(0, i - 1) * 3, d = Math.min(m - 1, i + 2) * 3;
  const at = (c: number) => (2 * u3 - 3 * u2 + 1) * p[a + c] + 0.5 * (u3 - 2 * u2 + u) * (p[a + 3 + c] - p[b + c]) + (3 * u2 - 2 * u3) * p[a + 3 + c] + 0.5 * (u3 - u2) * (p[d + c] - p[a + c]);
  return [at(0), at(1), at(2)];
}
/** a direction out of a row of them, `t` counted in points */
function facing(n: number[], t: number): V3 {
  const i = Math.min(n.length / 3 - 2, Math.max(0, Math.floor(t))) * 3, f = t - i / 3, v = [mix(n[i], n[i + 3], f), mix(n[i + 1], n[i + 4], f), mix(n[i + 2], n[i + 5], f)], l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
/** how far along a row of points each of them is, metres */
function runs(p: number[]): Float64Array {
  const run = new Float64Array(p.length / 3);
  for (let i = 1; i < run.length; i++) run[i] = run[i - 1] + Math.hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 1] - p[i * 3 - 2], p[i * 3 + 2] - p[i * 3 - 1]);
  return run;
}

/** a path taken at LOCK_POINTS places along it: the closer the more it bends there, so that what is drawn from one to the next strays nowhere far from the curve */
function settle({ p, n }: Path, out: Float32Array, nrm: Float32Array, at: number) {
  const m = p.length / 3, run = runs(p), bent = new Float64Array(m), share = new Float64Array(m);
  for (let i = 1; i < m - 1; i++) {
    const o = i * 3, a = run[i] - run[i - 1] || 1, b = run[i + 1] - run[i] || 1;
    bent[i] = Math.hypot((p[o + 3] - p[o]) / b - (p[o] - p[o - 3]) / a, (p[o + 4] - p[o + 1]) / b - (p[o + 1] - p[o - 2]) / a, (p[o + 5] - p[o + 2]) / b - (p[o + 2] - p[o - 1]) / a) / (0.5 * (a + b));
  }
  // (by as much as it bends, so that it turns as far from each point to the next: where it goes over by the parting, within 8 mm, it would make corners else. And no fewer points than for a round of 40 cm)
  for (let i = 1; i < m; i++) share[i] = share[i - 1] + (run[i] - run[i - 1]) * (2.5 + 0.5 * (bent[i - 1] + bent[i]));
  let i = 0;
  for (let k = 0; k < LOCK_POINTS; k++) {
    const want = (share[m - 1] * k) / (LOCK_POINTS - 1), o = (at + k) * 4;
    while (i < m - 2 && share[i + 1] < want) i++;
    const f = Math.min(1, (want - share[i]) / (share[i + 1] - share[i] || 1));
    out.set(spot(p, i + f), o); nrm.set(facing(n, i + f), o); nrm[o + 3] = mix(run[i], run[i + 1], f);
  }
}

/** a lock before it is taken down into the rows of `Locks`; `lit`: how much of the light its place in its bundle leaves it, how much of it the whole bundle gets where it hangs apart from the others, and how much of that shade is gone toward its end, where the bundle opens (0..1) */
interface Lock { path: Path; size: number[]; hairs: number[]; lit: number[]; rank: number }

/** a row of bundles through a sheet */
interface Row {
  /** how many bundles, over which part of the parting (counted in curves), and from where to where on the way from the parting to the hairline their hair grows (from below nought: a little across the parting) */
  count: number; u: number[]; v: number[];
  /** half the breadth of a bundle, metres, how many locks it has and how many hairs those, and how thick these are drawn */
  wide: number; locks: number; hairs: number; thick: number;
  /** how much a lock keeps to its bundle (0..1): what lies under the rest is spread out, and closes the gaps */
  keep: number;
  /** at which points of the curves they end, one here, one there (else as long as the rest) */
  ends?: number[];
  /** where along the parting they have gone over to on the way down, one here, one there, in curves (else about where they grow) */
  over?: number[];
  /** these have come loose, and stand off the rest by up to so much for a while, metres */
  off?: number;
  /** so thin that they are seen through; light goes through them too, but for those that `cast` a shadow */
  thin?: boolean; cast?: boolean;
  /** how much light comes through them from behind (0: they are dense, and hide what lies behind; 1: only skin lies behind) */
  clear?: number;
  /** they hang straight and close together, never before the edge of the mass: they shut what one would look through to */
  fills?: boolean;
  /** of the bangs: how many of them go on into what hangs before the shoulder (0..1), on her right and on her left; the others end in the wing */
  sweeps?: number[];
  /** of the bangs: these end at their lower edge. Over the temple they keep a little higher than the curves and run back sooner; and so many of them (0..1) let go of the rest beside the end of the brow, and hang out of it */
  brow?: number;
}
const ROWS: { bangs: Row[]; front: Row[]; back: Row[] } = {
  bangs: [
    // (the front of the parting is covered by hair that goes over to the sides; from the hairline the veil falls, fine locks with the skin seen between them, and short hair before it)
    { count: 15, u: [-0.05, 1.55], v: [-0.01, 0.18], wide: 0.0034, locks: 5, hairs: 11, thick: 0.85, keep: 0.8, over: [0.92, 1.7], ends: [9.5, 14], thin: true, cast: true, clear: 0, brow: 0.6 },
    { count: 13, u: [0.14, 0.75], v: [0.7, 1], wide: 0.0040, locks: 3, hairs: 3, thick: 0.36, keep: 0.75, ends: [9.5, 15], thin: true, clear: 1 },
    { count: 11, u: [0.35, 1.05], v: [0.7, 1], wide: 0.0046, locks: 3, hairs: 5, thick: 0.40, keep: 0.8, ends: [10, 15.5], thin: true, clear: 1 },
    { count: 12, u: [0.5, 1.15], v: [0.3, 1], wide: 0.0050, locks: 3, hairs: 6, thick: 0.45, keep: 0.8, ends: [9.5, 14], thin: true, clear: 0.8 },
    { count: 9, u: [0.2, 1], v: [0.7, 1], wide: 0.0040, locks: 2, hairs: 3, thick: 0.32, keep: 0.7, ends: [7.5, 12], thin: true, clear: 1 },
    // (these stand before the edge of the thick hair, over the end of the brow and the temple: they leave it one after the other and hang out of it, each to its own point)
    { count: 18, u: [1, 1.8], v: [0, 0.5], wide: 0.0030, locks: 3, hairs: 8, thick: 0.55, keep: 0.92, over: [0.35, 1.05], ends: [8.5, 13.5], thin: true, clear: 0.5 },
    { count: 4, u: [1.05, 1.7], v: [0, 0.3], wide: 0.0050, locks: 4, hairs: 11, thick: 0.65, keep: 0.95, over: [0.6, 1.1], ends: [10.5, 13.5], thin: true, clear: 0.2, brow: 0.5 },
    { count: 13, u: [1.2, 3.1], v: [-0.012, 0.2], wide: 0.0065, locks: 7, hairs: 15, thick: 1, keep: 0.92, sweeps: [0.38, 0.62], brow: 0 },
    // (what lies under those ends sooner than they do, or its ends, where no light comes, would hang out from under the wing as a black tuft)
    { count: 11, u: [1.25, 3], v: [0.15, 0.55], wide: 0.0070, locks: 7, hairs: 13, thick: 1.1, keep: 0.85, ends: [9.5, 13.5], sweeps: [0.5, 0.7], brow: 0 },
    { count: 10, u: [1.45, 3], v: [0.45, 1], wide: 0.0090, locks: 7, hairs: 11, thick: 1.5, keep: 0.4, ends: [9.5, 13.5], sweeps: [0.4, 0.5], brow: 0 },
    { count: 11, u: [1.35, 3.1], v: [0, 0.10], wide: 0.0034, locks: 2, hairs: 10, thick: 0.5, keep: 0.95, ends: [9, 18], off: 0.011, thin: true, sweeps: [0.3, 0.5] },
    // (over the top of the ear)
    { count: 4, u: [2, 3.2], v: [0.2, 0.8], wide: 0.0090, locks: 7, hairs: 9, thick: 1.8, keep: 0.4, ends: [12, 13.5] },
    // (short ones along the hairline, under those that rise from the parting: the scalp would show there)
    { count: 9, u: [-0.05, 1.1], v: [0.15, 0.95], wide: 0.0036, locks: 4, hairs: 9, thick: 0.95, keep: 0.6, over: [0.9, 1.7], ends: [5.5, 8.5], thin: true, cast: true, clear: 0 },
  ],
  front: [
    { count: 11, u: [0, 2.25], v: [-0.012, 0.10], wide: 0.010, locks: 9, hairs: 15, thick: 1, keep: 0.94 },
    { count: 9, u: [0, 2.25], v: [0.04, 0.32], wide: 0.011, locks: 9, hairs: 14, thick: 1.1, keep: 0.9 },
    { count: 10, u: [0, 2.2], v: [0.3, 0.65], wide: 0.013, locks: 9, hairs: 10, thick: 1.9, keep: 0.45 },
    { count: 10, u: [0, 2.2], v: [0.6, 1], wide: 0.014, locks: 9, hairs: 9, thick: 2.2, keep: 0.3 },
    // (beside the neck, where the layers lie far apart)
    { count: 5, u: [0, 0.45], v: [0.45, 1], wide: 0.0095, locks: 7, hairs: 8, thick: 1, keep: 0.8 },
    { count: 9, u: [0.4, 2.1], v: [0, 0.10], wide: 0.004, locks: 2, hairs: 13, thick: 0.6, keep: 0.95, off: 0.022, thin: true },
    { count: 8, u: [0.2, 2.1], v: [0, 0.10], wide: 0.004, locks: 2, hairs: 12, thick: 0.6, keep: 0.95, ends: [9, 16], off: 0.006, thin: true },
    // (on the chest, where those from the neck part from those over the shoulder: what lies under them would be bare there)
    { count: 2, u: [0.05, 0.65], v: [0, 0.10], wide: 0.011, locks: 8, hairs: 14, thick: 1, keep: 0.94, ends: [18.2, 19] },
    // (behind the locks that are seen beside the neck: closed, or the skin shines through them)
    { count: 7, u: [0.15, 0.75], v: [0.8, 1], wide: 0.010, locks: 9, hairs: 10, thick: 2.2, keep: 0.3, fills: true },
    // (and over the shoulder, where the hair parts: under the first of the back and the last of the front, or the neck is seen between them)
    { count: 3, u: [1.6, 2.35], v: [0.5, 1], wide: 0.012, locks: 8, hairs: 8, thick: 2.2, keep: 0.3, ends: [12.8, 13.8], fills: true },
  ],
  back: [
    { count: 14, u: [-0.1, 3.3], v: [-0.012, 0.09], wide: 0.013, locks: 10, hairs: 12, thick: 1.12, keep: 0.94 },
    { count: 12, u: [-0.1, 3.3], v: [0.05, 0.28], wide: 0.014, locks: 9, hairs: 11, thick: 1.15, keep: 0.9 },
    // (these begin a little before the first curve, on the ridge of the shoulder: from above one looks in there)
    { count: 14, u: [-0.55, 3.3], v: [0.25, 0.6], wide: 0.014, locks: 9, hairs: 10, thick: 2.5, keep: 0.45 },
    { count: 13, u: [-0.65, 3.3], v: [0.55, 1], wide: 0.014, locks: 9, hairs: 9, thick: 2.7, keep: 0.3 },
    { count: 9, u: [-0.1, 3], v: [0, 0.09], wide: 0.004, locks: 2, hairs: 12, thick: 0.6, keep: 0.95, off: 0.020, thin: true },
    { count: 9, u: [-0.1, 3.1], v: [0, 0.09], wide: 0.004, locks: 2, hairs: 11, thick: 0.6, keep: 0.95, ends: [9, 16], off: 0.006, thin: true },
    // (behind the outermost of them, and behind the shoulder blades, where the bundles draw apart: under the gaps between them, or the cloth shows there in slits)
    { count: 2, u: [-0.35, 0.45], v: [0.2, 0.6], wide: 0.012, locks: 7, hairs: 9, thick: 2.4, keep: 0.3, ends: [16, 17.5] },
    { count: 7, u: [0.1, 2.6], v: [0.4, 0.9], wide: 0.015, locks: 8, hairs: 8, thick: 2.6, keep: 0.3, ends: [16, 17.5] },
  ],
};
/** the hair of the figure at rest, before any light falls on it; `lit`: of each lock, how much of the light its own bundle leaves it (see shade) */
function combed(): { locks: Locks; lit: number[][] } {
  const paths: Lock[] = []; let bundles = 0;
  const fill = (sheet: Sheet, rows: Row[], sweep?: Sheet) => {
    const bangs = sheet.style.bangs === true, part = [BANGS, FRONT, BACK].indexOf(sheet.style);
    for (const [row, r] of rows.entries()) for (let i = 0; i < r.count; i++) {
      // (which of the bangs run on, and how the others end, is thrown apart from the rest)
      const more = diceOf(8, part, sheet.side, row, i), sweeps = more() < (r.sweeps?.[sheet.side > 0 ? 1 : 0] ?? 0);
      const roll = diceOf(part, sheet.side, row, i); if (bangs && r.thin && !r.cast && (r.clear ?? 0) >= 1 && sheet.side < 0 && i % 3 === 1) continue;
      const inmost = r.v[0] > 0.2, every = (r.u[1] - r.u[0]) / r.count, u = r.u[0] + (i + 0.5 + (inmost || r.cast ? 0.6 : !bangs && row < 2 ? 0.5 : 1.3) * (roll() - 0.5)) * every, big = inmost ? 0.7 + 0.6 * roll() : 0.55 + 0.95 * Math.pow(roll(), 1.3), layered = !bangs && r.v[0] < 0.1 && roll() < (sheet.style === FRONT ? 0.17 : 0.62);
      // (cut in layers: some of the outer ones end sooner; but by little on the ridge of the shoulder, where a bundle that ended would lie as a brush. Down the back it is most of them, from the shoulder blades on: there one end lies over the other, and each is a point)
      // Over the temple the lower edge of the bangs is no brim: there half of the fine bundles let go of
      // the rest one after the other, beside the end of the brow, and hang out of it, each to its own height.
      // All the others, and all of the thick ones, sweep back over the top of the ear, close together: were
      // they to let go nearer to it, they would hang before the ear as a comb, and one would look at it
      // as through a fence. (What hangs there are a few small locks, thrown by themselves: WISPS.)
      const drop = diceOf(9, part, sheet.side, row, i), goes = r.brow !== undefined && drop() < r.brow ? mix(5, 6.2, drop()) : 0, hangs = goes ? 0.020 + 0.036 * drop() : 0;
      // (down the back the sides are a hand's breadth shorter than the middle, and no two bundles end at one height; before the shoulders one side is a finger's breadth longer than the other)
      const how = roll(), behind = sheet.style === BACK, end = goes ? goes + 2.6 + 1.6 * drop() : sweeps ? 13 + 5 * more() : r.ends ? mix(r.ends[0], r.ends[1], how) : bangs ? 16.4 - 6.4 * Math.pow(how, 0.9) : 19 - (behind ? 0.5 * ss(1.5, 0.2, u) + 0.8 * Math.pow(how, 1.5) : 0.9 * Math.pow(how, 1.8)) - (sheet.style === FRONT && sheet.side > 0 ? 0.3 : 0) - (layered ? (behind ? 0.7 + 3.9 * roll() : 1.5 + 5.5 * roll()) * (sheet.style === FRONT ? 1 - 0.6 * ss(1, 1.8, u) : 1) : 0);
      // What hangs under the rest closes its gaps: there the bundles lie side by side, each half
      // over the next, and wave in step, or they would part and the cloth would show through in
      // slits. (Down the back they begin the wave three eighths of it later than before the shoulders: of eight
      // beginnings the one with which the fewest slits are left between them and what hangs over them.)
      // Not so by the neck, where the under layer is seen, and hangs in locks like the rest.
      const seen = inmost && sheet.style === FRONT && u < 0.45 && !r.fills, bare = inmost && sheet.style === FRONT && !seen && u < 0.95, shut = inmost && !bangs && !seen, near = u + 4 * sheet.side;
      const inner = !inmost ? 0 : bangs ? 0.8 * roll() : shut ? (behind ? 0.1 + 0.5 * roll() + 0.6 * ss(1.6, 0.4, u) : 0.6 + 1.2 * roll()) : 0.5 + 1.6 * roll(), v = mix(Math.max(0, r.v[0]), r.v[1], 0.2 + 0.6 * roll()), leave = 5 + 8 * roll(), alone = r.thin && !bangs, high = roll();
      const k: Bundle = {
        sheet, u, v, end: end - inner, keep: seen ? 0.8 : r.keep, drift: r.over ? mix(r.over[0], r.over[1], roll()) - u : (bangs ? 0.24 : shut ? 0.06 : sheet.style === BACK ? 0.4 : 0.7) * (roll() - 0.5) + (r.brow !== undefined && !goes ? 0.4 * (r.over ? 1 : ss(2.4, 1.4, u)) : 0), leaves: seen ? 0.75 * wander(7.3 * u + row, sheet.side + 60) : sheet.style === BACK && !inmost && !r.thin && u < 0.8 && i % 2 === 0 ? 0.35 + 0.45 * wander(5.3 * u + row, sheet.side + 64) : 0, at: seen ? 12 + 2.5 * wander(5.1 * u + row, sheet.side + 63) : 9, wide: r.wide * big, deep: r.wide * big * 0.42, off: (r.off ?? 0) * (0.35 + 0.65 * roll()) * ss(4, 11, leave), loose: [leave, leave + 7 + 7 * roll()], lift: inmost || r.thin ? 0 : 0.0045 * high,
        wave: r.fills ? 0.002 : bangs ? (r.thin && !r.cast ? 0.0025 + 0.0035 * roll() : 0.001 + 0.002 * roll()) : shut ? 0.007 : seen ? 0.002 + 0.003 * roll() : behind ? 0.007 + (alone ? 0.008 : 0.0105) * roll() : 0.006 + (alone ? 0.008 : 0.007) * roll(), length: bangs ? 0.10 + 0.05 * roll() : shut ? 0.19 : (behind ? 0.148 : 0.160) + 0.03 * wander(0.9 * near, 50 + part) + 0.055 * roll(), phase: shut ? 2.2 * u + 2 * row + (behind ? 2.36 : 0) : bangs ? 6.2832 * roll() : 6.2832 * (0.8 * wander(0.8 * near, 40 + part) + 0.35 * roll()), stray: r.fills ? 0.002 : bangs ? 0.004 : seen ? 0.005 : shut ? 0.007 : 0.006, broad: bangs || shut || seen || r.fills ? 0 : 0.010, seed: shut ? 10 * part + row : Math.floor(1000 * roll()), twist: (roll() - 0.5) * 2.4, sag: bangs && r.v[0] < 0.4 ? 0.008 * roll() * roll() * ss(1.7, 1.2, u) : 0,
        flick: [0, 0, 0], goes,
      };
      // (Over the temple the closed mass ends some 115 mm over the chin, a little over the first of the thick curves: what hangs between that and the cheekbone are the locks that let go, with the skin seen between them)
      if (r.brow !== undefined) k.sag = -0.006 * ss(0.7, 1.05, u + k.drift) * ss(2.4, 1.5, u + k.drift);
      // (The fine ones that run along the lower edge end before the ear, one here, one there: over its opening they lay side by side like wires. Those further up go on, in the wing.)
      const goesBy = u + k.drift;
      if (bangs && r.thin && !r.sweeps) k.end = Math.min(k.end, 11.4 + (goesBy < 1 ? (1 - goesBy) * (2.5 + 10 * (1 - goesBy)) : 4 * ss(1.05, 1.4, goesBy)) - 1.6 * more());
      // (each of those that end in the wing turns out at its own place, one more, one less, and some of them upward: a wing whose ends all turn at one height is a roll. What lies under them draws in toward the head instead, or it would stand out from under them as a brush)
      if (sweep && r.sweeps) {
        const far = more();
        k.turn = { by: sweep, share: sweeps ? 0.6 + 0.4 * more() : inmost ? 0.6 + 0.3 * more() : 0.9 * more() };
        if (!sweeps) k.flick = [sheet.side * (r.thin ? 0.001 + 0.018 * far * far : inmost ? -0.006 : 0.001 + 0.012 * far * far), (0.008 - 0.030 * more()) * mix(0.4, 1, ss(10.5, 13, end)), -0.010 * more()];
      }
      // (the tips of what lets go are turned, one forward, the next back)
      if (goes) k.flick = [sheet.side * (0.001 + 0.006 * drop()), 0, 0.026 * (drop() - 0.45)];
      // (and the ends of the layers down the back turn out, most at the sides, and stand off what lies under them)
      if (behind && layered && !alone) k.flick = [sheet.side * (0.006 + 0.018 * more()) * ss(2.4, 0.8, u) + 0.010 * (more() - 0.5), 0, -0.012 * more()];
      // (one after the other they lie high and low, and no two neighbours at nearly one height)
      const rank = (0.61803 * ++bundles) % 1;
      const core = lead(k), m = Math.max(2, Math.round(r.locks * big)), strands = (big > 1.1 ? 3 : big > 0.85 ? 2 : 1) + (behind ? 1 : 0), short = Array.from({ length: strands }, () => 0.8 * Math.pow(roll(), 1.7)), own = roll();
      for (let l = 0; l < m; l++) {
        const a = ((l + 0.5) / m) * 2 - 1 + 0.3 * (roll() - 0.5), t = (roll() * 2 - 1) * Math.sqrt(Math.max(0, 1 - a * a * 0.8)), s = Math.min(strands - 1, Math.floor(((a + 1) / 2) * strands));
        // (more of the roots by the parting than further out, and of every three locks one at the very line; of the fine ones in front every other, and all of a small bundle: no skin is seen there but a thread)
        const lu = Math.max(r.fills ? 0.14 : -9, u + (a * (shut ? 1 : 0.65) + 0.3 * (roll() - 0.5)) * every), far = roll(), lv = Math.min(0.999, r.v[0] >= 0 ? mix(r.v[0], r.v[1], far) : l % (r.cast ? 2 : 3) === 1 || (r.cast && m < 4) ? mix(r.v[0], -0.036, bangs ? 0 : sheet.style === FRONT ? ss(0.5, 1.7, lu) : 1) * far : mix(r.v[0], r.v[1], Math.pow(far, 1.8)));
        const path = join(k, core, lu, lv, a, t, strands > 1 ? ((s + 0.5) / strands) * 2 - 1 : 0, k.end - short[Math.max(0, s)] - 0.4 * roll(), Math.floor(9999 * roll()), hangs * 1.1 * drop());
        clear(path);
        // The inmost lies under the rest, spread out to its ends, but for the edge beside the
        // neck, which is seen, and of fine locks, as the veil over the forehead is.
        const edge = (sheet.style === FRONT && lu < 0.12 && lv > 0.12) || (sheet.style === BACK && lu < 0.10 && lv > 0.2), fine = r.thin && r.thick < 0.5, tip = (inmost && !bangs ? 0.0020 + 0.0020 * roll() : 0.0005 + 0.0018 * Math.pow(roll(), 2)) + (goes && l % 2 ? 0.0014 : 0);
        const mine = roll(), id = Math.min(1, Math.max(0, own + 0.3 * (mine - 0.5)));
        // (next to the neck the thick locks keep together, and their hairs are the thicker for it: one that hangs beside such a lock is a dotted line along its edge there, with the skin between them)
        const brink = sheet.style === FRONT && (!inmost || seen) && !r.thin ? mix(0.68, 1, ss(0.2, 0.7, lu)) : 1;
        paths.push({
          rank: Math.min(1, Math.max(0, rank + 0.2 * (((0.7548 * paths.length) % 1) - 0.5))), path, size: edge ? [0.0040, 0.0014, 0.0004, id] : fine ? ((i + l) % 2 ? [0.0030, 0.0024, 0.0020, id] : [0.0018, 0.0008, 0.0014, id]) : [bangs ? (r.cast ? 0.0040 : 0.0030) * ss(-0.35, 0.3, lu) : 0.0046, ((bangs || shut ? 0.0026 : 0.0014) + 0.0012 * roll()) * brink, tip, id],
          hairs: [seen ? Math.round(1.8 * r.hairs) : goes ? Math.round(0.55 * r.hairs) : r.hairs, edge ? 0.6 : goes ? 0.85 * r.thick : (seen ? 1.05 : bare && !r.fills ? 0.85 * r.thick : r.thick) / brink, r.thin || edge ? 2 + (r.clear ?? 0.05) : inmost && !seen && !bare ? 1 : 0, r.thin && !(r.cast && lu > 0.8) ? 0 : 1],
          // (the deeper it lies in its bundle and the further to its side, the less light it gets: more so in the bangs, where the locks lie over one another, than at the sides and behind the hairline, where they lie close; and no two locks side by side get the same. In the wing, where the bundles of the bangs open, most of that shade is gone)
          lit: inmost ? [0.7, 1, 0] : alone ? [0.75, mix(0.62, 1, high), 0] : [mix(bangs && !r.cast ? 0.25 : 0.5, 1, ss(-1, 0.5, t)) * (1 - (bangs && !r.cast ? 0.7 : 0.45) * Math.min(1, Math.abs(a * a * a))) * mix(0.8, 1.15, mine), mix(0.62, 1, high), bangs ? 0.6 : 0],
        });
      }
    }
  };
  for (const side of [1, -1]) { fill(makeSheet(FRONT, side), ROWS.front); fill(makeSheet(BACK, side), ROWS.back); }
  const main = paths.length;
  for (const side of [1, -1]) fill(makeSheet(BANGS, side), ROWS.bangs, makeSheet(SWEEP, side));
  const bangs = paths.length - main;
  for (const h of loners(paths, paths.filter((p) => p.hairs[2] === 0))) paths.push(h);
  const n = paths.length, P = LOCK_POINTS;
  const pos = new Float32Array(n * P * 4), out = new Float32Array(n * P * 4), light = new Float32Array(n * P * 4), size = new Float32Array(n * 4), hairs = new Float32Array(n * 4), rank = Float32Array.from(paths, (p) => p.rank);
  paths.forEach(({ path, size: s, hairs: h }, l) => { settle(path, pos, out, l * P); size.set(s, l * 4); hairs.set(h, l * 4); });
  return { locks: { n, bangs, loose: n - main - bangs, pos, out, light, size, hairs, rank }, lit: paths.map((p) => p.lit) };
}

/** wisps: each falls somewhere between two curves (of the +X side, millimetres in the frame of the head) and strays from there by up to about `astray` millimetres, cut off at its own length, `cut` of the curve at least; `count` of them on each side, of so many hairs */
interface Wisps {
  a: number[][]; b: number[][]; count: number; hairs: number[]; cut: number; astray: number;
  /** how far the long ones swing in waves, how far they bend forward or back, each its own way, and how far their ends turn outward, millimetres */
  wave?: number; sway?: number; flick?: number;
  /** small locks as dense and dark as the mass, and not a veil; whether they come down on the figure and lie there; and how much further out they do so on her right, and less on her left, millimetres */
  dark?: boolean; lies?: boolean; aside?: number;
  /** how close together the hairs of a strand lie, against the others (below 1: they stick together to one dark strand); and how far they part again toward their ends, against the breadth of its middle (else they run together to a point) */
  tight?: number; open?: number;
  /** how much light comes through them from the skin behind (0..1): little where there is none behind them */
  through?: number;
  /** they lie side by side, evenly from the one curve to the other, and not where it falls to them */
  even?: boolean;
  /** they come out of the mass and run along before it at first: there they get as little light as the locks beside them, or they would be drawn on those as pale lines */
  within?: boolean;
  /** on one side only: 1 her left, -1 her right */
  only?: number;
}
const WISPS: Wisps[] = [
  // over the side of the forehead, single hairs that turn aside above the brow
  { a: [[5, 179, 85], [10, 178, 93], [12.5, 168, 99.5], [14, 154, 102.5], [22, 141, 101.5], [32, 132, 96.5], [40, 128.5, 91.5]], b: [[14, 183, 90], [20, 177, 97], [25, 165, 102], [29, 150, 103], [36, 136, 99.5], [45, 126, 93.5], [54, 119, 86.5]], count: 11, hairs: [1, 4], cut: 0.55, astray: 4 },
  // short ones out of the upper edge of the bangs, each of its own length: that edge is soft
  { a: [[3, 180, 84], [9, 181, 91], [13, 175, 97], [17, 165.5, 101], [20, 154.5, 102.5]], b: [[18, 182.5, 91], [24, 177, 97.5], [29.5, 167.5, 101], [34, 157, 100.5], [38, 147, 98]], count: 26, hairs: [1, 6], cut: 0.35, astray: 3 },
  // at the temple, short: they break the lower edge of the bangs
  { a: [[36, 172, 83], [44.5, 160, 87], [49.5, 145, 86], [53, 131, 82], [56, 118, 76], [58.5, 105, 70], [59, 92, 64], [57.5, 79, 58], [55.5, 67, 54]], b: [[46, 160, 72], [57, 146, 70], [64, 130, 63], [69, 114, 53], [73, 100, 43], [75, 87, 36], [74.5, 75, 30], [73, 63, 27], [71, 52, 26]], count: 16, hairs: [2, 12], cut: 0.4, astray: 6, sway: 9, tight: 0.6, open: 0.9 },
  // small locks before the ear, that draw together to a point beside the cheek; short hairs that curl there; and single ones down the cheek to the jaw
  { a: [[55, 150, 61], [62, 134, 52], [67, 119, 43], [70, 105, 36], [71, 94, 31], [70.5, 83, 28], [69, 72, 26], [66.5, 62, 26], [63, 52, 28]], b: [[61, 148, 49], [68, 132, 40], [72, 117, 32], [74.5, 104, 27], [75, 94, 23], [74, 83, 21], [72, 72, 21], [69, 62, 23], [65, 53, 26]], count: 11, hairs: [3, 24], cut: 0.42, astray: 4, sway: 6, open: 0.9 },
  // from there to the ear: small locks that hang out of the lower edge of the bangs, one further, one less
  { a: [[56, 150, 62], [64, 132, 52], [70, 116, 42], [74, 104, 33.5], [75, 94, 28], [74, 84, 25], [72, 74, 24]], b: [[66, 146, 38], [75, 128, 27], [80, 113, 19], [82, 102, 14], [82, 92, 11], [81, 83, 10], [79, 74, 10]], count: 12, hairs: [3, 14], cut: 0.42, astray: 6, sway: 16, tight: 0.8, open: 1 },
  { a: [[58, 128, 62], [63, 114, 56], [66, 101, 50], [67, 90, 45], [66, 82, 41], [64, 78, 42], [62.5, 79, 46]], b: [[62, 126, 54], [67, 112, 47], [70, 99, 40], [71, 88, 34], [70, 79, 30], [68, 74, 31], [66.5, 75, 35]], count: 6, hairs: [1, 4], cut: 0.8, astray: 5 },
  { a: [[46, 160, 76], [54, 143, 73], [58, 124, 65], [61, 104, 57], [61, 82, 50], [57, 58, 47], [52, 36, 46]], b: [[56, 150, 64], [63, 132, 58], [68, 113, 47], [71, 92, 38], [70, 70, 31], [66, 47, 28], [58, 22, 28]], count: 14, hairs: [1, 4], cut: 0.5, astray: 4 },
  // over the back of the ear and down behind it: the hair there has an edge that is too clean without them
  { a: [[79, 115, 23], [87, 107, 7], [92, 97, -6], [93, 84, -11], [90, 67, -13], [86, 47, -12], [82, 25, -7]], b: [[84, 113, 15], [92, 104, -1], [97, 92, -13], [97, 76, -18], [94, 56, -20], [90, 33, -19], [87, 9, -13]], count: 16, hairs: [2, 12], cut: 0.5, astray: 5, tight: 0.7, open: 0.9 },
  // these leave the outline below the ears and fall over the shoulder
  { a: [[101, 120, -20], [113, 88, -36], [121, 50, -44], [125, 10, -36], [131, -30, -18], [139, -70, 6], [146, -105, 28], [150, -140, 40], [147, -180, 46], [142, -220, 63]], b: [[104, 110, -35], [117, 80, -46], [125, 45, -48], [132, 5, -42], [142, -35, -28], [155, -70, -8], [167, -98, 10], [180, -128, 18], [186, -160, 26], [186, -195, 30]], count: 11, hairs: [4, 16], cut: 0.35, astray: 9, wave: 8, dark: true, tight: 0.6, open: 0.6 },
  // small locks that part from the mass above the shoulder, run out over it and curl in again on the chest: the edge of the hair would be cut out of paper without them
  { a: [[107, 40, -40], [111, 5, -34], [119, -28, -18], [133, -60, 2], [148, -90, 22], [157, -120, 38], [159, -155, 46], [154, -190, 55], [149, -225, 63]], b: [[110, 45, -48], [117, 8, -43], [130, -28, -30], [151, -60, -14], [171, -88, 6], [181, -118, 22], [178, -152, 32], [168, -187, 42], [160, -222, 52]], count: 13, hairs: [6, 24], cut: 0.5, astray: 6, wave: 5, dark: true, lies: true, aside: 6, tight: 0.8, open: 0.6 },
  { a: [[121, -40, -10], [133, -71, 12], [148, -105, 32], [156, -140, 44], [156, -175, 54], [151, -210, 64], [144, -245, 74], [139, -280, 80]], b: [[125, -36, -18], [141, -70, 4], [158, -105, 24], [169, -140, 34], [168, -175, 44], [161, -212, 54], [153, -248, 64], [150, -285, 72]], count: 10, hairs: [7, 26], cut: 0.45, astray: 6, wave: 5, dark: true, lies: true, aside: 7, tight: 0.8, open: 0.6 },
  // and these the hair beside the neck, over the collarbone
  { a: [[60, 30, -30], [52, 6, -14], [43, -21, 5], [34, -50, 24], [27, -78, 34], [22, -105, 40], [22, -132, 50], [26, -160, 64]], b: [[74, 26, -32], [68, 0, -19], [60, -30, 2], [53, -62, 22], [48, -95, 34], [46, -125, 44], [48, -155, 60], [52, -185, 76]], count: 8, hairs: [2, 10], cut: 0.5, astray: 9, wave: 7, lies: true, tight: 0.4, open: 1 },
  // the ends of the bangs: fine locks part from the wing one after the other, and hang beside it with their tips turned out
  { a: [[95, 110, 9], [106, 101, -8], [116, 90, -20], [123, 77, -29], [126, 62, -35], [126, 46, -39], [124, 30, -41], [121, 14, -42]], b: [[104, 116, -6], [115, 104, -23], [125, 91, -34], [132, 76, -42], [136, 59, -48], [137, 42, -51], [137, 25, -53], [136, 8, -53]], count: 13, hairs: [2, 16], cut: 0.5, astray: 6, wave: 3, flick: 7 },
  // small locks at the sides of the back: each leaves the outline at its own height, and its end turns out
  { a: [[108, 40, -74], [114, -6, -80], [118, -50, -87], [118, -94, -101], [114, -135, -114], [109, -175, -122], [104, -212, -123], [98, -248, -120]], b: [[92, 30, -88], [95, -20, -98], [96, -70, -108], [94, -120, -122], [90, -165, -132], [85, -210, -134], [79, -252, -130], [73, -292, -122]], count: 22, hairs: [4, 24], cut: 0.35, astray: 12, wave: 9, flick: 20, open: 0.9 },
  { a: [[64, 34, -34], [57, 16, -24], [50, -4, -10], [44, -24, 4], [40, -46, 17], [40, -68, 28]], b: [[72, 28, -38], [65, 8, -26], [58, -12, -12], [52, -34, 4], [49, -58, 18], [50, -82, 30]], count: 7, hairs: [2, 8], cut: 0.55, astray: 5, wave: 4, lies: true, tight: 0.4, open: 1 },
  // locks out of the edge of the mass beside the neck: they come forward over the collarbone, one here, one there, and turn back again
  { a: [[60, 18, -24], [53, -6, -8], [44, -28, 9], [34, -50, 25], [27, -72, 36], [27, -94, 43], [34, -118, 50], [42, -142, 58]], b: [[70, 0, -28], [62, -24, -7], [52, -46, 13], [41, -68, 30], [34, -92, 41], [35, -116, 49], [43, -140, 60], [53, -166, 70]], count: 8, hairs: [5, 28], cut: 0.55, astray: 6, wave: 5, dark: true, lies: true, tight: 0.6, open: 1.1 },
  // and further down on the chest
  { a: [[72, -80, 30], [65, -108, 46], [58, -134, 58], [55, -160, 68], [58, -186, 78], [66, -212, 86], [75, -236, 92]], b: [[86, -100, 38], [80, -130, 54], [73, -158, 66], [70, -186, 76], [75, -212, 86], [84, -238, 94], [92, -262, 98]], count: 7, hairs: [4, 24], cut: 0.5, astray: 6, wave: 4, dark: true, lies: true, tight: 0.7, open: 1.3 },
  // out of the bangs at the end of the brow, before the edge of the cheek, down to the cheekbone: they make the face slim; on her left they hang some 4 mm nearer to it
  { a: [[44, 150, 90], [50, 136, 87], [54.5, 122, 83], [57.5, 108, 77], [58.5, 94, 71], [58, 82, 66], [59, 70, 62], [62, 60, 58]], b: [[53, 148, 82], [59, 132, 78], [62.5, 116, 72], [64.5, 101, 65], [65, 88, 58], [64, 76, 53], [65, 65, 50], [68, 56, 48]], count: 9, hairs: [5, 19], cut: 0.62, astray: 3, wave: 2, tight: 0.45, open: 1.2, aside: 3.5 },
  // strands that come out of the mass where the bangs turn down (they start inside it, or they would lie across it like strings), stand off the forehead with air behind them, and hang to the height of the eye
  { a: [[6, 193, 66], [12, 195, 75], [18, 190.5, 87.5], [24, 183.5, 97.5], [29, 174, 105.5], [34, 160, 109], [39, 145, 108.5], [44, 130, 104], [50, 115, 96], [55, 101, 87]], b: [[14, 199, 58], [22, 200, 66.5], [31, 194.5, 79], [39, 185.5, 89.5], [46, 174, 97], [51, 159, 100.5], [55, 144, 99], [59, 129, 93.5], [63, 114, 85], [66, 100, 76]], count: 9, hairs: [3, 11], cut: 0.62, astray: 4, wave: 3, tight: 0.5, open: 1.2, through: 0.15, within: true },
  // by the crown the parting ends: there hair from her right goes over it aslant and backward, and the dome of the hair is closed, only a little ruffled
  { a: [[-21, 226, 24], [-13, 234.5, 19.5], [-5, 237, 14], [3, 238.5, 8], [11, 241.5, 1.5], [20, 242, -5], [30, 237.5, -12], [41, 229, -19], [51, 217, -26], [60, 203, -32]], b: [[-22, 233, -4], [-14, 240.5, -9], [-5, 243.2, -15], [2, 243.8, -21], [10, 243.6, -28], [19, 240, -36], [28, 233, -44], [36, 224, -52], [43, 212, -59], [49, 198, -65]], count: 24, hairs: [2, 6], cut: 0.7, astray: 3, dark: true, open: 1.5, only: 1 },
  // the parting is not cleanly drawn: here and there a small strand of the one side lies over it to the other, further front from her right, further back from her left
  { a: [[-7, 189, 73], [-2, 194.5, 72], [5, 199.5, 72], [14, 201.5, 74], [25, 199.5, 78], [35, 190, 82], [42, 178.5, 84]], b: [[-8, 208, 47], [-3, 212, 47], [4, 215.5, 48], [13, 219.5, 50], [25, 223, 53], [37, 216, 57], [48, 203, 61]], count: 6, hairs: [2, 6], cut: 0.6, astray: 3, dark: true, open: 1.5, only: 1 },
  { a: [[-7, 210.5, 44], [-2, 215, 44], [5, 218.5, 44.5], [14, 222.5, 45.5], [26, 226.5, 48], [39, 221.5, 51], [51, 209, 54]], b: [[-6, 222.5, 20], [-1, 227.5, 19.5], [6, 231, 19.5], [17, 236.5, 20], [30, 237, 21], [46, 229, 21], [60, 215.5, 18]], count: 7, hairs: [2, 6], cut: 0.6, astray: 3, dark: true, open: 1.5, only: -1 },
  // over the forehead, a strand or two that stick together: straight down from the hairline, then aside to the brow. On her right they make one thicker lock, on her left they are few
  { a: [[12, 178, 88], [17, 174, 94], [19.5, 163, 98], [21.5, 152, 100], [26.5, 142, 99.5], [34, 133, 96], [41, 127.5, 91], [47, 122.5, 85.5]], b: [[19, 177, 88], [24, 171, 94], [26.5, 160, 98.5], [29, 149, 100], [34, 139.5, 98], [41, 131.5, 93], [48, 125.5, 86.5], [54, 119, 80]], count: 6, hairs: [8, 23], cut: 0.85, astray: 2.5, tight: 0.45, open: 1.2, only: -1 },
  { a: [[8, 177, 87], [13, 175, 93], [14, 165, 97.5], [13.5, 154, 100], [19, 143, 100], [29, 133.5, 97], [38, 128, 92]], b: [[20, 178, 88], [26, 171, 95], [29, 159, 99], [32, 148, 99.5], [38, 138, 95], [44, 130, 89], [50, 122, 83]], count: 6, hairs: [3, 9], cut: 0.7, astray: 3, tight: 0.4, open: 1.2, only: 1 },
  // from the temple to the ear, locks of the bangs that let go of the rest one after the other: their lower edge is no line
  { a: [[50, 140, 78], [57, 126, 72], [62, 112, 64], [65, 100, 57], [66.5, 89, 52], [66.5, 79, 49]], b: [[70, 134, 34], [77, 119, 24], [80, 106, 17], [81, 95, 13], [81, 85, 11], [80, 75, 11]], count: 4, hairs: [4, 15], cut: 0.45, astray: 5, wave: 3, sway: 10, tight: 0.9, open: 1.3 },
  // a dense lock before the front of the ear, that draws together beside the cheek: the face ends at it. And over the temple before it more hair, open at its ends, with the skin seen through it
  { a: [[50, 152, 77], [56, 136, 73], [60, 121, 67], [63.5, 107, 59], [67, 93, 49], [68, 80, 39], [68, 67, 31], [67, 56, 27]], b: [[60, 148, 61], [65, 132, 56], [68.5, 118, 49], [70.5, 104, 41], [71.5, 91, 33], [71.5, 78, 27], [70.5, 66, 24], [68.5, 54, 23]], count: 9, hairs: [3, 22], cut: 0.42, astray: 4, wave: 2, tight: 0.8, open: 1.2, aside: 2.5 },
  { a: [[44, 158, 84], [51, 143, 82], [55.5, 128, 77], [58.5, 114, 71], [60.5, 101, 64], [61.5, 90, 58]], b: [[58, 146, 66], [64, 131, 60], [67.5, 117, 53], [69.5, 104, 45], [70.5, 92, 38], [70.5, 81, 33]], count: 9, hairs: [6, 24], cut: 0.5, astray: 4, open: 1.5, aside: 3 },
  // from under the wing of the bangs into the long hair behind the ear: the one goes over into the other, and one does not look in between them
  { a: [[88, 114, 16], [101, 105, -1], [113, 94, -15], [122, 80, -25], [125, 64, -33], [123, 46, -38], [117, 26, -39], [112, 4, -36], [110, -18, -28]], b: [[94, 119, 2], [107, 109, -14], [118, 97, -28], [126, 81, -38], [127, 63, -45], [124, 43, -49], [119, 23, -50], [116, 1, -47], [116, -22, -38]], count: 13, hairs: [10, 32], cut: 0.7, astray: 4, wave: 3, dark: true, open: 1.5, even: true },
  // from behind the lobe of the ear, well before the edge of the mass, over the side of the neck and onto the collarbone
  { a: [[74, 66, -36], [70, 48, -27], [64, 26, -13], [55, 2, 4], [46, -22, 21], [39, -46, 34], [34, -68, 41]], b: [[80, 58, -42], [77, 38, -34], [71, 14, -20], [62, -10, -2], [54, -36, 17], [48, -62, 32], [45, -88, 41]], count: 8, hairs: [2, 8], cut: 0.5, astray: 6, wave: 4, lies: true, tight: 0.5, open: 1.2 },
  // and along that edge single hairs, that leave it one here, one there: it is cut with a knife else
  { a: [[88, 92, -20], [83, 73, -9], [73, 53, -6], [62, 33, -3], [54, 13, 5], [48, -8, 17]], b: [[92, 88, -30], [87, 68, -20], [78, 48, -18], [67, 28, -15], [58, 8, -7], [53, -14, 4]], count: 10, hairs: [1, 4], cut: 0.4, astray: 4, wave: 2, open: 1.5 },
  // under the outer locks before the shoulder: the cloth would shine through between them
  { a: [[111, 24, -46], [115, -10, -36], [121, -43, -14], [129, -77, 14], [137, -112, 38], [139, -145, 52], [136, -180, 60], [131, -215, 68]], b: [[114, 14, -50], [120, -18, -36], [129, -50, -12], [139, -84, 16], [146, -118, 37], [147, -150, 50], [144, -186, 57], [138, -222, 66]], count: 4, hairs: [22, 38], cut: 0.8, astray: 4, dark: true, lies: true, open: 1.3, aside: 5, even: true },
  // on her left more strands along the inner edge of the bangs: there the forehead is open as far as on her right
  { a: [[16, 178, 88], [22, 174, 94], [25, 164, 98.5], [27.5, 152, 100], [32, 141, 99], [38.5, 132, 95], [45, 125.5, 89.5], [51, 118, 83]], b: [[24, 177, 87], [31, 171, 93.5], [34.5, 160, 97], [37.5, 149, 97.5], [41.5, 139, 95.5], [46.5, 130.5, 91], [52, 123, 85], [57, 115, 79]], count: 8, hairs: [4, 17], cut: 0.75, astray: 3, wave: 2, tight: 0.7, open: 1.3, only: 1 },
  // and there the bangs cover more of the temple, to 56 mm from the middle: open locks one before the other, each to its own height
  // (light enough to end hair by hair: ended all at once, the one beside the eye was a small black claw)
  { a: [[45, 154, 87], [51, 140, 83], [54.5, 125, 79], [56.5, 111, 73], [58.5, 98, 66], [60, 86, 59]], b: [[56, 149, 76], [61, 133, 71], [63.5, 118, 65], [65, 104, 58], [66, 91, 50], [66.5, 79, 43]], count: 7, hairs: [8, 23], cut: 0.45, astray: 5, wave: 3, dark: true, through: 0.2, open: 1.8, only: 1 },
  // one lock of them goes on before the edge of the cheek, hangs clear of it, and thins out by the lobe of the ear; nearer to the face a few single hairs
  { a: [[54, 150, 80], [59.5, 134, 75], [62.5, 119, 69], [64, 105, 62], [64.5, 94, 58], [63.5, 83, 57], [61.5, 72, 57.5], [60, 61, 57], [59, 52, 56]], b: [[58, 147, 74], [63.5, 131, 68], [66.5, 116, 61], [68, 102, 54], [68, 91, 50], [67, 80, 49.5], [65, 69, 50.5], [63.5, 58, 51], [62, 50, 51]], count: 3, hairs: [9, 21], cut: 0.55, astray: 3, wave: 2, tight: 0.8, open: 1.4, only: 1, even: true },
  { a: [[50, 142, 86], [55, 123, 81.5], [57.5, 105, 76], [57, 87, 71.5], [57.5, 69, 68], [59, 51, 64]], b: [[55, 139, 82], [60, 119, 77], [61.5, 101, 71], [61, 83, 66], [61.5, 65, 63], [62, 48, 60]], count: 5, hairs: [1, 3], cut: 0.6, astray: 4, wave: 2, only: 1 },
  // and some of those that arch before the forehead hang on down before the end of the brow to the height of the eye
  { a: [[10, 195, 68], [18, 195.5, 79], [26, 188.5, 92.5], [33, 177.5, 103], [39, 163, 107.5], [44, 147, 108.5], [48, 131, 106.5], [51.5, 115, 102], [54, 101, 95], [55.5, 90, 88]], b: [[18, 199, 60], [27, 197.5, 71.5], [36, 189, 85.5], [43, 177.5, 95], [48, 163, 99], [52, 147, 99], [55.5, 131, 95.5], [58.5, 115, 90], [60.5, 100, 84], [61.5, 88, 78]], count: 7, hairs: [3, 10], cut: 0.72, astray: 4, wave: 3, tight: 0.6, open: 1.3, through: 0.3, within: true },
  // on her right the temple is covered too, 4 mm further out, by fewer of them
  { a: [[50, 148, 84], [55.5, 133, 79], [58.5, 118, 74], [60.5, 104, 67], [62, 92, 61], [63, 81, 55]], b: [[60, 143, 70], [65, 127, 64], [67.5, 112, 57], [69, 98, 50], [69.5, 86, 43], [69.5, 75, 37]], count: 4, hairs: [8, 19], cut: 0.45, astray: 4, wave: 3, dark: true, through: 0.2, open: 1.8, only: -1 },
  // on her left between the lock before the shoulder and those that part from it there: they would stand beside it as an open ring over the pit of the arm
  { a: [[112, -45, 8], [121, -78, 28], [131, -112, 50], [136, -145, 66], [138, -180, 77], [140, -216, 84], [138, -254, 90], [132, -292, 94]], b: [[119, -45, -2], [130, -77, 19], [142, -110, 41], [150, -144, 57], [153, -180, 69], [153, -216, 77], [149, -254, 85], [141, -290, 91]], count: 8, hairs: [14, 32], cut: 0.74, astray: 3, wave: 4, dark: true, lies: true, tight: 0.9, open: 1, even: true, only: 1 },
  // over her left shoulder, under the lock that parts from the mass there: one would see her neck through the gap
  { a: [[80, 44, -68], [81, 14, -65], [83, -10, -61], [87, -27, -57], [96, -39, -55], [109, -51, -54]], b: [[80, 44, -50], [81, 14, -46], [83, -10, -42], [87, -27, -38], [96, -39, -34], [109, -51, -31]], count: 12, hairs: [34, 46], cut: 0.9, astray: 2, dark: true, tight: 1.4, open: 2, even: true, only: 1 },
  // long fine strands that hang out of the bangs before the edge of the cheek and bend in over it, one as far down as the mouth, one less
  { a: [[50, 146, 86], [54.5, 130, 83], [57, 114, 78], [58, 99, 73], [56.5, 84, 71], [53.5, 70, 70], [50.5, 57, 68], [49, 46, 65]], b: [[57, 143, 77], [61, 126, 72], [63.5, 110, 66], [64, 95, 62], [62.5, 80, 61], [59, 66, 62], [55.5, 53, 61], [53.5, 42, 59]], count: 3, hairs: [6, 12], cut: 0.8, astray: 3, wave: 2, tight: 0.4, open: 1.6, even: true },
  // close behind the edge of the mass beside the neck, a little further in: between its first locks one would look onto the skin, and it would shine there as bright as beside them
  { a: [[88.5, 92, -9], [88.5, 80, -12.5], [85.5, 70, -15.5], [76, 60, -17.5], [65.5, 50, -17.5], [58.5, 40, -16], [53.5, 28, -14.5], [51.5, 15, -12.5], [49.5, 2, -6], [47, -10, 2]], b: [[89, 92, -18], [89, 80, -21.5], [86.5, 70, -24.5], [78, 60, -26.5], [69, 50, -26.5], [63, 40, -25], [58.5, 28, -23.5], [56, 15, -21.5], [53.5, 2, -15], [51, -10, -7]], count: 9, hairs: [34, 44], cut: 0.92, astray: 1, dark: true, even: true, within: true, open: 1 },
  // (and the same from the collarbone down to the chest, where those end)
  { a: [[52, 16, -11], [50, 3, -4], [49.5, -10, 3], [48, -20, 10], [46, -30, 15], [43.3, -41, 18.5], [41, -52, 22.5], [39, -64, 26.5], [38.5, -77, 31], [39.5, -90, 37]], b: [[56, 16, -21], [53.5, 3, -14], [52.5, -10, -6], [51.5, -20, 2], [50, -30, 8], [48, -41, 13], [46, -52, 17], [44, -64, 22], [43.5, -77, 27], [44.5, -90, 33]], count: 8, hairs: [30, 40], cut: 0.92, astray: 1, dark: true, even: true, within: true, open: 1 },
];
/** how far off the figure those run that lie down on it: over the rim of the neckband too, which stands 2 mm out of the distance function */
const LAID = HAIR.off + 0.004;
/** the single hairs: those that leave the mass, the fine edge of the hairline, and the wisps, a few hairs each */
function loners(all: Lock[], outer: Lock[]): Lock[] {
  let roll = diceOf(6);
  const done: Lock[] = [];
  const add = (p: number[], n: number[], thick: number, few = 1, through = 0.7, tight = 1, open = 0, within = false, leaves = false, rank = 0) => {
    const path = { p, n, first: 0 }, half = 0.0004 * Math.sqrt(few);
    clear(path);
    // (where the skin has pushed one out it would make a corner)
    if (p.length > 27) for (let it = 0; it < 3; it++) even(p, 0.25);
    done.push({ rank, path, size: [1.75 * half * tight, half * tight, Math.max(0.0002, half * open), roll()], hairs: [few, thick, 2 + through, leaves ? -1 : 0], lit: within ? [0.5, 1, 0.4] : [tight < 1 || through < 0.5 ? 0.7 : 1, 1, 0] });
  };
  // Away from the mass: along one of its locks for a while, and off it by little: 30 to 140 mm long, and drawn
  // over half of that at the least (each ends at a length of its own), they lift 1 to 6 mm, and part toward their ends. They make the outline soft, where long ones side by side
  // would be wires about it; and they come out of it a few at one place, then none for a stretch (one
  // beside the other at a finger's breadth, all bent alike, they are a row of lashes). Every fourth of them
  // stands alone, bends back again, and is as thick as is needed to be seen. The last of them all rise
  // beside the parting and go over the crown in small arcs, each leaning its own way and up to 4 mm high:
  // the crest is seen against the light
  const byPart = all.filter(({ path: { p } }) => Math.abs(p[0] / S - HAIR.part) < 0.006 && (p[2] - HEAD.z0) / S > HAIR.crown && (p[2] - HEAD.z0) / S < 0.055);
  const group = diceOf(3);
  let of = outer[0], place = 0, more = 0;
  for (let i = 0; i < 690; i++) {
    const crest = i >= 610, short = crest || i % 4 > 0, alone = !crest && i % 4 === 1;
    // (each is thrown by itself, and the places by themselves: else all that come after would fall otherwise as soon as one lock anywhere is longer or shorter)
    roll = diceOf(6, i);
    if (!crest && more-- <= 0) { of = outer[Math.floor(group() * outer.length)]; place = 0.75 * Math.pow(group(), 1.2); more = Math.floor(8 * group() * group()); }
    const { path: q, rank } = crest ? byPart[Math.floor(roll() * byPart.length)] : of, run = runs(q.p), m = run.length, whole = run[m - 1];
    const long = crest ? 0.030 + 0.06 * roll() : short ? 0.030 + 0.050 * roll() : 0.05 + 0.09 * roll() * roll(), lift = crest ? 0.0008 + 0.0036 * Math.pow(roll(), 2) : alone ? 0.002 + 0.002 * roll() : short ? 0.001 + 0.003 * roll() : 0.002 + 0.004 * roll() * roll(), aside = (crest ? 0.045 : short ? 0.022 : 0.012) * (roll() - 0.5), bow = !crest && !short && roll() < 0.2, seed = Math.floor(999 * roll());
    const from = crest ? 0.05 * whole * roll() + 0.021 : Math.max(0.014, place * whole + 0.05 * (roll() - 0.5)), bits = Math.max(8, Math.ceil(long / 0.008)), p: number[] = [], n: number[] = [];
    let k = 0;
    if (from + long > whole) continue;
    for (let j = 0; j <= bits; j++) {
      const t = j / bits, r = from + long * t;
      while (k < m - 2 && run[k + 1] < r) k++;
      const at = k + (r - run[k]) / (run[k + 1] - run[k] || 1), c = spot(q.p, at), e = spot(q.p, Math.min(m - 1, at + 0.3)), f = spot(q.p, Math.max(0, at - 0.3)), N = facing(q.n, at), T = [e[0] - f[0], e[1] - f[1], e[2] - f[2]], tl = Math.hypot(T[0], T[1], T[2]) || 1;
      const up = (crest ? mix(-0.003, 0.003, ss(0, 0.25, t)) : 0.003) + lift * (bow || crest ? Math.sin(3.1416 * Math.pow(t, 0.8)) : alone ? 1.3 * Math.sin(2.2 * t) : t * t) + 0.002 * t * wander(r / 0.04, seed), by = aside * t * t + 0.003 * t * wander(r / 0.045, seed + 7);
      const B = [(T[1] * N[2] - T[2] * N[1]) / tl, (T[2] * N[0] - T[0] * N[2]) / tl, (T[0] * N[1] - T[1] * N[0]) / tl];
      for (let x = 0; x < 3; x++) { p.push(c[x] + N[x] * up + B[x] * by); n.push(N[x]); }
    }
    if (short) add(p, n, crest ? 0.35 + 0.3 * roll() : alone ? 0.5 + 0.35 * roll() : 0.3 + 0.2 * roll(), crest || alone ? 1 : 1 + Math.floor(2.99 * roll()), 0.7, 3, 4, false, false, rank);
    else add(p, n, 0.5 + 0.3 * roll(), 1, 0.7, 1, 0, false, false, rank);
  }
  const bend = (c: number[][], side: number, bits: number, thick: number, few: number, { astray, wave = 0, sway = 0, flick = 0, dark = false, lies = false, aside = 0, tight = 1, open = 0, within = false, through: past = dark ? 0.1 : 0.7 }: Omit<Wisps, 'a' | 'b' | 'count' | 'hairs' | 'cut'>, leaves = false) => {
    const p: number[] = [], n: number[] = [], seed = Math.floor(999 * roll()), out = flick * (0.35 + 0.65 * roll()), turn = 6.2832 * roll(), long = c.reduce((sum, v, j) => (j ? sum + Math.hypot(v[0] - c[j - 1][0], v[1] - c[j - 1][1], v[2] - c[j - 1][2]) : 0), 0);
    for (let k = 0; k <= bits; k++) {
      const t = k / bits, swing = wave * ss(0.1, 0.7, t), at = turn + (6.2832 * long * t) / 125;
      const q = through(c, t * (c.length - 1)).map((v, x) => v + astray * t * wander(t * 2.2, seed + x) + [swing * Math.sin(at) + out * ss(0.45, 1, t) * t - side * aside * ss(0.1, 0.4, t), 0, 0.6 * swing * Math.cos(at) + sway * ss(0.1, 0.9, t) * Math.sin(2 * turn + (6.2832 * long * t) / 70)][x]), w = world(q, side);
      if (lies) for (let r = 0; r < 3; r++) { const f = figure(...w), g = outOf(...w, f), by = (f - LAID) * ss(0.2, 0.55, t); for (let x = 0; x < 3; x++) w[x] -= g[x] * by; }
      p.push(...w);
    }
    // (over a seam, or from the skin onto the rim of the cloth, it goes in one sweep)
    if (lies) for (let it = 0; it < 6; it++) {
      even(p, 0.25);
      if (it % 2) for (let k = 1; k <= bits; k++) { const [x, y, z] = p.slice(k * 3), f = figure(x, y, z); if (f < LAID) outOf(x, y, z, f).forEach((g, c) => { p[k * 3 + c] += g * (LAID - f); }); }
    }
    for (let k = 0; k <= bits; k++) { const [x, y, z] = p.slice(k * 3); n.push(...outOf(x, y, z, figure(x, y, z))); }
    add(p, n, dark ? 2.2 * thick : thick, few, past, tight, open, within, leaves, dark ? 0 : 0.5);
  };
  for (const side of [1, -1]) {
    for (const [k, w] of WISPS.entries()) for (let i = 0; i < w.count; i++) {
      roll = diceOf(4, side, k, i);
      if (w.only && w.only !== side) continue;
      const f = w.even ? (i + roll()) / w.count : roll(), cut = mix(w.cut, 1, roll()), c = w.a.map((_, j) => { const a = through(w.a, j * cut), b = through(w.b, j * cut); return a.map((v, x) => mix(v, b[x], f)); });
      bend(c, side, w.wave ? 28 : 20, 0.4 + 0.25 * roll(), Math.round(mix(w.hairs[0], w.hairs[1], roll() * roll())), w, true);
    }
    // the hairline: fine short hairs that turn aside with the rest, a few of them from across the
    // parting, whose end would be a notch else; and finer ones, two or three together, that fall
    // over it: without those the forehead has an edge like that of a cap
    roll = diceOf(5, side);
    for (let i = 0; i < 205; i++) {
      const falls = i >= 130, x = falls ? 0.5 + 29 * roll() : 52 * Math.pow(roll(), 1.4) - 2, z = mix(83, 66, ss(8, 50, x)), y = hairline(x / 1000, z / 1000) * 1000 + (falls ? 6 * roll() - 1.5 : 7 * roll() - 1), l = Math.hypot(x, y - 130, z + 6), d = onSkull(x / l, (y - 130) / l, (z + 6) / l).map((v) => v * 1000);
      const far = falls ? 5 + 11 * roll() * roll() : 7 + 13 * roll(), way = falls ? mix(0.25, 1, roll()) : mix(0.75, 1.35, roll());
      bend([0, 0.33, 0.66, 1].map((t) => [d[0] + far * t * Math.sin(way), d[1] - far * (falls ? t : t * t) * Math.cos(way), d[2] + 1 + 3.5 * Math.sin(2.4 * t) - far * t * 0.35 * Math.sin(way)]), side, 8, falls ? 0.22 + 0.10 * roll() : 0.3 + 0.2 * roll(), falls ? 2 + Math.round(1.4 * roll()) : 1, { astray: 0.8 });
    }
  }
  return done;
}

// ---- the light the hair keeps ------------------------------------------------------
const CELL = 0.008;
/** a box of cells about the hair, and where it starts */
interface Grid { n: number[]; o: number[]; v: Float32Array }
function gridOver(pos: Float32Array, pad: number): Grid {
  const lo = [9, 9, 9], hi = [-9, -9, -9];
  for (let i = 0; i < pos.length; i += 4) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pos[i + k]); hi[k] = Math.max(hi[k], pos[i + k]); }
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k] - lo[k] + 2 * pad) / CELL) + 1);
  return { n, o: lo.map((v) => v - pad), v: new Float32Array(n[0] * n[1] * n[2]) };
}

/** how much hair is in each cell of a grid about it: how much of the light that crosses the cell it stops, as an optical depth */
function density(n: number, pos: Float32Array, out: Float32Array, hairs: Float32Array): Grid {
  const P = LOCK_POINTS, g = gridOver(pos, 0.024), [nx, ny] = g.n, V = g.v;
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  // its length there by how many hairs run in it
  for (let l = 0; l < n; l++) {
    const share = (hairs[l * 4] * hairs[l * 4 + 1]) / 17;
    for (let k = 0; k < P - 1; k++) {
      const o = (l * P + k) * 4, len = out[o + 7] - out[o + 3], cuts = Math.max(1, Math.ceil(len / 0.006));
      for (let c = 0; c < cuts; c++) {
        const t = (c + 0.5) / cuts, q = [0, 1, 2].map((a) => (mix(pos[o + a], pos[o + 4 + a], t) - g.o[a]) / CELL), b = q.map(Math.floor), f = q.map((v, a) => v - b[a]);
        for (let m = 0; m < 8; m++) {
          const w = (m & 1 ? f[0] : 1 - f[0]) * (m & 2 ? f[1] : 1 - f[1]) * (m & 4 ? f[2] : 1 - f[2]);
          V[at(b[0] + (m & 1), b[1] + ((m >> 1) & 1), b[2] + (m >> 2))] += (w * share * len) / cuts;
        }
      }
    }
  }
  for (let i = 0; i < V.length; i++) V[i] *= 42;
  return g;
}

/** how far off the figure the middle of each block of 2 x 2 x 2 cells of a grid is */
function offFigure(g: Grid): Float32Array {
  const [sx, sy, sz] = g.n.map((v) => Math.ceil(v / 2)), off = new Float32Array(sx * sy * sz);
  for (let k = 0; k < sz; k++) for (let j = 0; j < sy; j++) for (let i = 0; i < sx; i++) off[(k * sy + j) * sx + i] = figure(g.o[0] + (2 * i + 1) * CELL, g.o[1] + (2 * j + 1) * CELL, g.o[2] + (2 * k + 1) * CELL);
  return off;
}

/**
 * How much of the broad soft light before the face (render/lamps.ts) gets through the hair to each
 * place about the skin: 1 all of it, 0 none. The source is wide, so the shade of the hair has no
 * edge: it is the mean over a cone about the way to its middle.
 */
export interface Veil { n: number[]; o: number[]; cell: number; v: Float32Array }
/** half the breadth of that cone, radians, and what part of the figure has this light: from the pit of the arm up, before and beside the neck, and out over the shoulders as far as the shade of the hair falls (cut off sooner it ends in an edge on them) */
const BROAD = 0.80, VEILED = { lo: [-0.215, 1.200, -0.120], hi: [0.215, UP.vertex + 0.012, 0.150] };
function veilOver(g: Grid, off: Float32Array, way: number[]): Veil {
  const lo = VEILED.lo.map((v, a) => Math.max(0, Math.floor((v - g.o[a]) / CELL))), n = VEILED.hi.map((v, a) => Math.min(g.n[a] - 1, Math.ceil((v - g.o[a]) / CELL)) - lo[a] + 1);
  const [nx, ny, nz] = g.n, [sx, sy] = g.n.map((v) => Math.ceil(v / 2)), v = new Float32Array(n[0] * n[1] * n[2]).fill(1);
  // directions spread evenly over the cone; the nearer to its middle the more light comes from there
  const flat = Math.hypot(way[0], way[2]), e = [way[2] / flat, 0, -way[0] / flat], h = [way[1] * e[2] - way[2] * e[1], way[2] * e[0] - way[0] * e[2], way[0] * e[1] - way[1] * e[0]], rays: number[][] = [], M = 16;
  for (let i = 0; i < M; i++) {
    const c = 1 - ((i + 0.5) / M) * (1 - Math.cos(BROAD)), r = Math.sqrt(1 - c * c), a = i * 2.39996;
    rays.push([...[0, 1, 2].map((x) => c * way[x] + r * (Math.cos(a) * e[x] + Math.sin(a) * h[x])), c * c]);
  }
  const all = rays.reduce((sum, d) => sum + d[3], 0);
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) {
    const x = i + lo[0], y = j + lo[1], z = k + lo[2];
    // (only what lies 2 mm over her skin as she stands, or over the top at rest, is ever asked for: the cells about
    // such a place have their corners within 14 mm of it, and those lie within 14 mm of the middle of their block.
    // Inward it goes deeper: an arm let down passes where the figure at rest holds it out, and its skin lies up to
    // 43 mm inside that)
    const by = off[((z >> 1) * sy + (y >> 1)) * sx + (x >> 1)];
    if (by < -0.050 || by > 0.036) continue;
    let sum = 0;
    for (const d of rays) {
      let depth = 0;
      for (let s = 0.5; depth < 5; s++) {
        const a = Math.round(x + d[0] * s), b = Math.round(y + d[1] * s), c = Math.round(z + d[2] * s);
        if (a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz) break;
        depth += g.v[(c * ny + b) * nx + a];
      }
      sum += d[3] * Math.exp(-depth);
    }
    v[(k * n[1] + j) * n[0] + i] = sum / all;
  }
  return { n, o: g.o.map((q, a) => q + lo[a] * CELL), cell: CELL, v };
}
/** how much of that light there is at a place about her as she stands, the arms let down */
export function veilAt(w: Veil, x: number, y: number, z: number): number {
  const q = [x, y, z].map((v, a) => (v - w.o[a]) / w.cell), b = q.map(Math.floor), f = q.map((v, a) => v - b[a]);
  if (b.some((v, a) => v < 0 || v >= w.n[a] - 1)) return 1;
  let sum = 0;
  for (let m = 0; m < 8; m++) sum += (m & 1 ? f[0] : 1 - f[0]) * (m & 2 ? f[1] : 1 - f[1]) * (m & 4 ? f[2] : 1 - f[2]) * w.v[((b[2] + (m >> 2)) * w.n[1] + b[1] + ((m >> 1) & 1)) * w.n[0] + b[0] + (m & 1)];
  return sum;
}

/**
 * The parting is a groove some 12 mm deep and as wide at its top: finer than the cells of the grid,
 * in which its two flanks run together, and what grows by the line would lie in the dark. So near
 * the line (from 30 mm on, all of it within 6 mm) this is known beforehand: how much of the room is
 * seen out of such a groove, as the grid counts it (more from the flank that is turned to the key lamp,
 * less from the other: what gets there of a lamp is evened over both of them where it is drawn), and
 * how much of a lamp gets in that stands straight over it.
 */
const GROOVE = { sky: 0.66, lamp: 0.75 };
const byParting = (x: number, y: number, z: number) => { const hz = (z - HEAD.z0) / S; return ss(0.030, 0.006, Math.abs(x / S - HAIR.part - strays(hz))) * ss(0.150, 0.175, (y - HEAD.y0) / S) * ss(HAIR.crown - 0.028, HAIR.crown + 0.007, hz); };

/** how open every point of the locks is to the room, and to each of the lamps, through the rest of them (`g`: density, `off`: offFigure); `lit`: how much of that a lock's own bundle leaves it; from the lock `single` on they are single hairs */
function shade(n: number, single: number, pos: Float32Array, out: Float32Array, light: Float32Array, lit: number[][], lamps: number[][], g: Grid, off: Float32Array) {
  const P = LOCK_POINTS, [nx, ny, nz] = g.n, V = g.v;
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  // (the figure stops all of it)
  const [sx, sy] = [nx, ny].map((v) => Math.ceil(v / 2));
  const through_ = (x: number, y: number, z: number, d: number[], far: number, skip: number): number => {
    let sum = 0;
    for (let s = skip; s < far; s += CELL) {
      const i = Math.round((x + d[0] * s - g.o[0]) / CELL), j = Math.round((y + d[1] * s - g.o[1]) / CELL), k = Math.round((z + d[2] * s - g.o[2]) / CELL);
      if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) break;
      if (off[((k >> 1) * sy + (j >> 1)) * sx + (i >> 1)] < -0.006) return 0;
      sum += V[at(i, j, k)];
      if (sum > 5) return 0;
    }
    return Math.exp(-sum);
  };
  const dirs: number[][] = [];
  for (let i = 0; i < 14; i++) { const y = 1 - (2 * (i + 0.5)) / 14, r = Math.sqrt(1 - y * y), a = i * 2.39996; dirs.push([r * Math.cos(a), y, r * Math.sin(a)]); }
  // (looked at from every other point, for the single hairs, which are short, from every eighth, and evened out along each lock)
  const five = [[pos, 3], [light, 0], [light, 1], [light, 2], [light, 3]] as [Float32Array, number][], row = new Float32Array(P);
  for (let l = 0; l < n; l++) {
    const [inside, whole, opens] = lit[l], step = l < single ? 2 : 8;
    for (let k = 0; k < P; k++) {
      if (k % step && k < P - 1) continue;
      const o = (l * P + k) * 4, x = pos[o] + out[o] * 0.003, y = pos[o + 1] + out[o + 1] * 0.003, z = pos[o + 2] + out[o + 2] * 0.003;
      // (on the round of the head the locks lie close, side by side, and all of them are darker)
      const hangs = ss(0.2, 0.5, k / P), own = mix(mix(0.86 * mix(1, inside, 0.9), inside, hangs), 1, opens * ss(0.55, 0.8, k / P)) * mix(1, whole, 0.75 + 0.25 * hangs), by = byParting(x, y, z);
      let sky = 0, all = 0;
      for (const d of dirs) { const w = 0.6 + 0.4 * d[1]; all += w; sky += w * through_(x, y, z, d, 0.12, CELL * 1.4); }
      const lit = by > 0 && lamps[0] ? 0.75 + 0.5 * (out[o] * lamps[0][0] + out[o + 1] * lamps[0][1] + out[o + 2] * lamps[0][2]) : 1;
      pos[o + 3] = mix(Math.min(1, (sky / all) * 2.2), GROOVE.sky * lit, by) * own;
      for (let i = 0; i < 4; i++) light[o + i] = lamps[i] ? mix(through_(x, y, z, lamps[i], 0.30, CELL * 1.4), GROOVE.lamp * Math.max(0, lamps[i][1]), i < 2 ? by : 0) * own : 0;
    }
    for (const [a, c] of five) {
      const at_ = (k: number) => a[(l * P + k) * 4 + c];
      for (let k = 0; k < P; k++) { const from = k - (k % step), to = Math.min(P - 1, from + step); row[k] = k > from ? mix(at_(from), at_(to), (k - from) / (to - from)) : at_(k); }
      for (let it = 0; it < 2; it++) { let was = row[0]; for (let k = 0; k < P; k++) { const v = row[k]; row[k] = 0.25 * was + 0.5 * v + 0.25 * row[Math.min(P - 1, k + 1)]; was = v; } }
      for (let k = 0; k < P; k++) a[(l * P + k) * 4 + c] = row[k];
    }
  }
}

/**
 * The hair as a mass, as a signed distance: what lies within a finger's breadth of a lock, clear
 * of the figure. It is not drawn: it casts the hair's shadows, and stands in the way of the rays
 * (render/rays.ts). The thin locks and the single hairs are left out: light goes through them.
 */
export function hairMass(locks: Locks, reach = 0.0095): { sdf: (x: number, y: number, z: number) => number; box: number[] } {
  const P = LOCK_POINTS, g = gridOver(locks.pos, 0.03), [nx, ny, nz] = g.n, V = g.v.fill(0.02), R = 2;
  for (let l = 0; l < locks.n; l++) if (locks.hairs[l * 4 + 3] > 0.5) for (let k = 0, slim = reach * mix(0.55, 0.95, (locks.size[l * 4 + 3] * 7.3) % 1); k < P - 1; k++) for (let c = 0; c < 2; c++) {
    // (toward its end a lock tapers, one more and one less, and its shadow with it, or that would end in a level line)
    const o = (l * P + k) * 4, t = c / 2, thin = slim * ss(0.64, 0.95, k / P), x = mix(locks.pos[o], locks.pos[o + 4], t) - g.o[0], y = mix(locks.pos[o + 1], locks.pos[o + 5], t) - g.o[1], z = mix(locks.pos[o + 2], locks.pos[o + 6], t) - g.o[2];
    const bx = Math.round(x / CELL), by = Math.round(y / CELL), bz = Math.round(z / CELL);
    for (let w = Math.max(0, bz - R); w <= Math.min(nz - 1, bz + R); w++) for (let j = Math.max(0, by - R); j <= Math.min(ny - 1, by + R); j++) {
      const row = (w * ny + j) * nx, side = (j * CELL - y) ** 2 + (w * CELL - z) ** 2;
      for (let i = Math.max(0, bx - R); i <= Math.min(nx - 1, bx + R); i++) { const left = V[row + i] - thin, d = (i * CELL - x) ** 2 + side; if (left > 0 && d < left * left) V[row + i] = Math.sqrt(d) + thin; }
    }
  }
  // Evened out from cell to cell: a lock that hangs by itself lets nearly all the light past, and
  // the edge of the shadow is soft, not notched. On the chest and the back, where the hair lies as
  // a sheet thinner than the cells of the mesh, it is evened out twice more and taken 3 mm
  // thicker, or the shadow would break into beads there; not so by the face, which is to stay free.
  const low = Array.from({ length: ny }, (_, j) => 1 - hairOnHead(g.o[1] + j * CELL));
  for (let it = 0; it < 3; it++) for (const s of [1, nx, nx * ny]) {
    const was = V.slice();
    for (let i = s; i < V.length - s; i++) V[i] += (it ? low[Math.floor(i / nx) % ny] : 1) * (0.25 * was[i - s] - 0.5 * was[i] + 0.25 * was[i + s]);
  }
  const sdf = (x: number, y: number, z: number): number => {
    const q = [(x - g.o[0]) / CELL, (y - g.o[1]) / CELL, (z - g.o[2]) / CELL], b = q.map(Math.floor);
    if (b[0] < 0 || b[1] < 0 || b[2] < 0 || b[0] >= nx - 1 || b[1] >= ny - 1 || b[2] >= nz - 1) return 0.02;
    let d = 0;
    for (let m = 0; m < 8; m++) d += (m & 1 ? q[0] - b[0] : 1 - q[0] + b[0]) * (m & 2 ? q[1] - b[1] : 1 - q[1] + b[1]) * (m & 4 ? q[2] - b[2] : 1 - q[2] + b[2]) * V[((b[2] + (m >> 2)) * ny + b[1] + ((m >> 1) & 1)) * nx + b[0] + (m & 1)];
    d -= reach + 0.003 * (1 - hairOnHead(y)) * ss(HAIR.frontTip, HAIR.frontTip + 0.06, y);
    return d < 0.012 ? Math.max(d, HAIR.off - figure(x, y, z)) : d;
  };
  return { sdf, box: [...g.o, g.o[0] + (nx - 1) * CELL, g.o[1] + (ny - 1) * CELL, g.o[2] + (nz - 1) * CELL] };
}

/** the hair as it is lit by lamps that way: its locks, and what it keeps from the skin of a soft light that way */
export function makeHair(lamps: number[][], soft: number[]): { lamps: number[][]; locks: Locks; veil: Veil; net?: NetMesh } {
  const { locks, lit } = combed(), { n, pos, out, light, hairs } = locks, g = density(n, pos, out, hairs), off = offFigure(g);
  shade(n, n - locks.loose, pos, out, light, lit, lamps, g, off);
  return { lamps, locks, veil: veilOver(g, off, soft) };
}
/** the mesh of its mass. (Without locks they are laid for it alone: to lay them twice, here and for makeHair, side by side, is done sooner than to do the one after the other) */
export function hairNet(locks: Locks = combed().locks): NetMesh {
  const { sdf, box } = hairMass(locks);
  return surfaceNet(sdf, { box, h: 0.011 });
}

/** how much of a place at rest goes with the head (the rest goes with the chest) */
export const hairOnHead = (y: number) => ss(UP.neckSide - 0.05, UP.chin + 0.01, y);
/** how freely a place at rest swings (0: it lies on the head; 1: the ends) */
export const hairFree = (y: number) => ss(HEAD.y0 + 0.12 * S, HAIR.frontTip, y);
