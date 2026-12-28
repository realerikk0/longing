// The hair at rest: very long, worn down, parted in the middle. How it is worn is one of the
// hairstyles of hairdos.ts; this lays the hair of any of them.
//
// It is made of locks, and each lock of single hairs. How the locks run is a matter of style, so
// it is drawn, not worked out: for a few places along the parting there is a curve along which
// the hair from there runs, on the outside of all the rest (the sheets of a hairstyle: how the
// hair stands up from the parting, sweeps over the temple and the ear, and falls). Under those
// curves lies the skin, or the cloth, and between the two the hair is laid in layers: what grows
// at the parting lies on the outside, what grows by the hairline next to the skin. A lock grows
// from its place on the scalp up into its layer and follows it. On the way down the locks draw
// together into bundles; each bundle has its own length, its own waves, and strays its own way.
// Single hairs and thin strands that are drawn one by one (the wisps of a hairstyle) lie over
// that, and short hair grows along the hairline.
//
// The hairs of a lock run beside its line; they are not worked out here but where they are drawn
// (render/headHair.ts).
//
// What the hair keeps of the light is worked out here too, once, since it hardly moves over
// itself: all of it is laid into a coarse grid, and from every point of every lock the grid is
// walked toward each lamp and out toward the room.
//
// Everything is in the world at rest. A hairstyle may draw the two sides alike, and then they do
// not fall quite alike; or each for itself.

import { KNOBS, SLIM, UP } from './figure';
import { type Hairdo, type Row, type Style, type Wisps, HAIRDOS, pickHairdo } from './hairdos';
import { HEAD, sdSkull } from './headShape';
import { type V3, sdRoundCone } from './shapeKit';
import { Skeleton } from './skeleton';
import { type NetMesh, surfaceNet } from './surfaceNets';
import { ARM_BONES, UB, UpperRig } from './upperBody';
import { TOP, sdfTop } from './upperMesh';
import { JOINT, sdfUpper } from './upperShape';

const S = HEAD.s;
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** points along a lock */
export const LOCK_POINTS = 48;

/** the hairstyle she wears */
export const HAIRDO: Hairdo = HAIRDOS[pickHairdo()];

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
/**
 * The upper arms as they hang when she stands. (The figure at rest holds its arms out; what falls before a shoulder
 * has to leave them room.) Each goes from a place in the shoulder, well inside the cloth that lies over it, to the
 * elbow where the rig carries that (upperBody.ts's easyArm): told here by numbers of its own, the hair kept clear
 * of an arm that hung 30 mm further out at the elbow than hers does, and a lock before the shoulder came to lie in
 * the sleeve. The two do not hang quite alike, and the hair is laid on a figure that is the same on both sides:
 * so it leaves room for both, the right one as if it were her left.
 */
const HANG = (() => {
  const rig = new UpperRig(new Skeleton()), s = JOINT.shoulder, a: V3 = [s[0] - 0.004, s[1] - 0.011, s[2]];
  return [0, 1].map((side) => { const o = (UB.FORE + side * ARM_BONES) * 3; return { a, b: [Math.abs(rig.o[o]), rig.o[o + 1], rig.o[o + 2]] as V3 }; });
})();
/** the figure the hair lies on: skin and cloth, melted together across what is hollow */
const figureAt = (x: number, y: number, z: number): number => {
  const a = Math.abs(x), arm = Math.min(...HANG.map((h) => sdRoundCone(a, y, z, h.a, h.b, 0.0435 * SLIM, 0.0370 * SLIM))) - TOP.thick - TOP.foldThick;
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
// How the hair runs is drawn (hairdos.ts): here it is laid along what is drawn.

/** where a place of a sheet, counted in its own curves, lies among those its kind is made for (hairdos.ts: `as`) */
function place(s: Style, u: number): number {
  const a = s.as;
  if (!a) return u;
  const i = Math.min(a.length - 2, Math.max(0, Math.floor(u)));
  return a[i] + (a[i + 1] - a[i]) * (u - i);
}

/** below the jaw the under layers of what falls before the shoulder lie so much further in than the outer ones, beside the neck: by the points of its curves, millimetres (on the shoulder those of the last curves less, or it would show between the outer locks) */
const BESIDE_NECK = [0, 0, 0, 0, 0, 0, 0, 0, 0, 8, 32, 58, 62, 60, 58, 55, 47, 33, 21, 13];

/** how thick what falls behind the shoulder is at the most, from the ridge of the shoulder on: metres, by the points from there */
const DEEP = [[0.075], [0.066], [0.056], [0.043], [0.031], [0.024]];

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
const nodeOf = (s: Style, j: number) => NJ * (s.kind === 'bangs' || j <= FINER ? j : 2 * j - FINER);
const pointOf = (s: Style, k: number) => (s.kind === 'bangs' || k <= NJ * FINER ? k / NJ : 0.5 * (k / NJ + FINER));
/** a point of the +X side of the head's frame, millimetres, in the world, on that side of the parting */
const world = (p: number[], side: number): V3 => [(side > 0 ? p[0] : 2000 * HAIR.part - p[0]) * 0.001 * S, HEAD.y0 + p[1] * 0.001 * S, HEAD.z0 + p[2] * 0.001 * S];

function makeSheet(style: Style, side: number): Sheet {
  const lines = NU * (style.runs.length - 1) + 1, nodes = nodeOf(style, style.runs[0].length - 1) + 1, n = lines * nodes * 3;
  const over = new Float64Array(n), under = new Float64Array(n), way = new Float64Array(n), bangs = style.kind === 'bangs', front = style.kind === 'front', back = style.kind === 'back';
  for (let i = 0; i < lines; i++) for (let k = 0; k < nodes; k++) {
    const o = (i * nodes + k) * 3, j = pointOf(style, k), p = world(through(style.runs.map((r) => through(r, j)), i / NU), side), at = place(style, i / NU);
    // (where the two sides of a style do not hang alike)
    style.lean?.(p, side, i / NU, j);
    // (and beside the neck and on the chest the edge of the hair is no plumb line)
    if (front) p[0] += 0.007 * S * wander(j / 2.2, side + 95) * ss(10, 12.5, j) * (1 - ss(0.4, 1.6, at));
    // (and the round of the head is no turned part, nor are its two halves one the mirror of the other: here it stands a few millimetres higher, there lower)
    const swell = 0.0024 * S * ss(1, 3, j) * (1 - ss(7, 11, j)) * wander(0.8 * (i / NU) + 0.5 * (j) + (back ? 2 : 0), side + 33);
    p[0] += side * 0.6 * swell; p[1] += 0.8 * swell;
    // (from the shoulder down it lies before the chest as a sheet some 16 mm thick, one lock over the
    // other. The curves go nearer to the cloth than that, here and there into it: followed as they are
    // all the layers would be laid down on it side by side, and run through one another)
    if (front) for (let it = 0; it < 3; it++) {
      const f = figure(...p), left = SHEET * S * ss(12.4, 14.2, j) * (1 - 0.3 * ss(0.8, 2, at)) - f, by = 0.5 * (left + Math.hypot(left, 0.006 * S)) * ss(12.4, 13.4, j);
      if (by > 1e-4) outOf(...p, f).forEach((g, c) => { p[c] += g * by * (it ? 0.5 : 1); });
    }
    const q = [...p] as V3;
    if (front) q[0] -= side * through(BESIDE_NECK.map((v) => [v]), j)[0] * 0.001 * S * (1 - 0.65 * ss(0.8, 2, at) * ss(12, 15, j)) * (style.beside ? through(style.beside.map((v) => [v]), i / NU)[0] : 1);
    // (down onto the skin or the cloth)
    for (let it = 0; it < 4; it++) { const f = figure(...q), g = outOf(...q, f); for (let c = 0; c < 3; c++) q[c] -= g[c] * (f - HAIR.off - byEar(...q)); }
    if (bangs) {
      // (the bangs stand off the forehead: they lie on no skin but the scalp)
      const h = hairline(q[0] / S, (q[2] - HEAD.z0) / S), bare = ss(0.002, -0.014, (q[1] - HEAD.y0) / S - h);
      for (let c = 0; c < 3; c++) q[c] += (p[c] - q[c]) * 0.4 * bare;
    }
    // (nor does what falls down the back follow the cloth into the small of it: from the shoulder blades on it hangs, one layer behind the other, and closer together the nearer it comes to the ends)
    if ((back || style.deep) && j > 14) {
      const deep = S * through(style.deep ? style.deep.map((v) => [0.001 * v]) : DEEP, j - 14)[0], far = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      if (far > deep) for (let c = 0; c < 3; c++) q[c] = p[c] + (q[c] - p[c]) * (deep / far);
    }
    over.set(p, o); under.set(q, o);
  }
  // (The innermost hair does not follow the skin into every hollow: from behind the ear to the ridge
  // of the shoulder it hangs across, where the nearest of the figure is now the neck, now the shoulder,
  // and laid down onto that it would make a corner)
  for (let i = 0; i < lines; i++) {
    const row = Array.from(under.subarray(i * nodes * 3, (i + 1) * nodes * 3));
    for (let it = 0; it < (bangs ? 9 : 18); it++) {
      even(row, 0.25);
      if (it % 3 === 2) for (let j = 0; j < nodes; j++) {
        const [x, y, z] = row.slice(j * 3, j * 3 + 3), want = HAIR.off + byEar(x, y, z);
        const f = figure(x, y, z);
        if (f < want) outOf(x, y, z, f).forEach((g, c) => { row[j * 3 + c] += g * (want - f); });
      }
    }
    under.set(row, i * nodes * 3);
    // (nor does the outermost keep the corners it got where it was lifted off the cloth: it lies well clear of that)
    if (front) { const top = Array.from(over.subarray((i * nodes + NJ * 10) * 3, (i + 1) * nodes * 3)); for (let it = 0; it < 5; it++) even(top, 0.25); over.set(top, (i * nodes + NJ * 10) * 3); }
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
  const { style, side } = sheet, bangs = style.kind === 'bangs', front = style.kind === 'front', back = style.kind === 'back', c = [0, 130, -6], w = Math.min(style.runs.length - 1, Math.max(0, u)), a = through(style.runs.map((r) => r[0]), w).map((x, i) => x - c[i]), b = through(style.to, w).map((x, i) => x - c[i]);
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
    const k = first + i, j = pointOf(style, k), x = Math.min(style.runs.length - 0.65, Math.max(mix(-0.1, Math.min(u, -0.1) - (back ? 1.2 : 0.2) * Math.abs(wander(u * 61, 5)) - (front ? Math.max(0, leaves) : 0), ss(8, 12, j)), u + drift * ss(from, from + 9, j) - leaves * ss(at, at + 5, j) * (back ? 1 - 0.6 * ss(12.5, 15, j) : 1)));
    read(sheet, sheet.over, x, k, P); read(sheet, sheet.under, x, k, Q); read(sheet, sheet.way, x, k, W);
    if (turn && j > 8) {
      const { by, share } = turn, y = Math.max(-0.1, x - 1);
      read(by, by.over, y, k, R); for (let c = 0; c < 3; c++) P[c] = mix(P[c], R[c], share);
      read(by, by.under, y, k, R); for (let c = 0; c < 3; c++) Q[c] = mix(Q[c], R[c], share);
    }
    // (up from the scalp into its layer: gently, or each hair would stand up from its root and bend over)
    const rise = (1 - v) * ss(0, mix(bangs ? 0.007 : 0.010, 0.055, Math.min(1, v * 5)), run);
    for (let c = 0; c < 3; c++) { P[c] = Q[c] + (P[c] - Q[c]) * rise; if (i === 0) off[c] = root[c] - P[c]; P[c] += off[c] * (1 - ss(0, bangs ? 0.03 : 0.05, run)); }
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
  const path = lay(k.sheet, k.u, k.v, k.end, k.drift, k.leaves, k.at, k.turn), { p, n, first } = path, m = p.length / 3, b: number[] = [], d: number[] = [], { kind } = k.sheet.style, long = kind !== 'bangs', at = place(k.sheet.style, k.u);
  let run = 0;
  for (let i = 0; i < m; i++) {
    const o = i * 3, e = Math.min(m - 1, i + 1) * 3, f = Math.max(0, i - 1) * 3, j = pointOf(k.sheet.style, first + i);
    if (i > 0) run += Math.hypot(p[o] - p[f], p[o + 1] - p[f + 1], p[o + 2] - p[f + 2]);
    const T = [p[e] - p[f], p[e + 1] - p[f + 1], p[e + 2] - p[f + 2]], tl = Math.hypot(T[0], T[1], T[2]) || 1, N = [n[o], n[o + 1], n[o + 2]];
    const B = [(T[1] * N[2] - T[2] * N[1]) / tl, (T[2] * N[0] - T[0] * N[2]) / tl, (T[0] * N[1] - T[1] * N[0]) / tl], bl = Math.hypot(B[0], B[1], B[2]) || 1;
    // (the waves grow stronger toward the ends, and a little shorter; down the back the hair is nearly straight as far as the nape. What goes over the shoulder lies on it, and does not swing out to the side there and back; and the outermost of what falls behind it swings by half: it would stand off the rest as a strap, with the cloth seen in between)
    const loose = long ? ss(5, 12, j) : ss(2, 9, j), late = kind === 'back' ? (0.3 + 1.25 * ss(9, 15.5, j)) * (1 - 0.5 * ss(0.8, 0.2, at) * ss(11, 13, j) * ss(18, 16, j)) : long ? (0.55 + 0.75 * ss(8, 17, j)) * (1 - 0.7 * ss(1.75, 1.95, at) * ss(10.5, 12.5, j) * ss(16.5, 14.5, j)) : 1, thrown = ss(k.end - 5, k.end, j) ** 1.5, turn = k.phase + ((6.2832 * run) / k.length) * (1 + 0.10 * run) + 1.3 * (k.broad ? wander(run / 0.17 + 0.5 * k.u, k.sheet.side + 91) : wander(run / 0.17, k.seed + 8));
    const across = loose * (k.wave * late * Math.sin(turn) + k.broad * late * wander(run / 0.095 + 0.5 * k.u, k.sheet.side + 81) + k.stray * wander(run / 0.12, k.seed)) + 0.0022 * ss(0.01, 0.05, run) * wander(run / 0.08, k.seed + 6);
    const outward = loose * (0.5 * k.wave * late * Math.cos(turn) + 0.3 * k.stray * wander(run / 0.14, k.seed + 3)) + k.off * ss(k.loose[0], k.loose[0] + 3.5, j) * (1 - ss(k.loose[1] - 3.5, k.loose[1], j)) + k.lift * ss(0.03, 0.09, run) * (0.5 + 0.5 * wander(run / 0.05, k.seed + 9)) * (1 - ss(9, 13, j)), down = k.sag * ss(5, 9.5, j) * (1 - ss(10, k.sag < 0 ? 13 : 15, j));
    for (let x = 0; x < 3; x++) { b.push(B[x] / bl); d.push((B[x] / bl) * across + N[x] * outward - (x === 1 ? down : 0) + k.flick[x] * thrown); }
  }
  return { ...path, b, d };
}
/** a lock of a bundle: `a`, `t` its place across and through the bundle (-1..1), `ga` that of the strand of the bundle it belongs to, which has an end of its own; and how far under the curves its end hangs, metres, where the bundle lets go of them */
function join(k: Bundle, core: Core, u: number, v: number, a: number, t: number, ga: number, end: number, seed: number, falls = 0): Path {
  const path = lay(k.sheet, u, v, Math.min(end, k.end), k.drift, k.leaves, k.at, k.turn), { p, n, first } = path, m = p.length / 3, { kind } = k.sheet.style, long = kind !== 'bangs', last = core.p.length / 3 - 1, from = first / NJ, beside = kind === 'back' ? mix(0.62, 1, ss(0.7, 1.5, place(k.sheet.style, k.u))) : 1;
  let run = 0;
  const was = [p[0], p[1], p[2]];
  for (let i = 0; i < m; i++) {
    const o = i * 3, j = pointOf(k.sheet.style, first + i), at = Math.min(last, Math.max(0, first + i - core.first)) * 3;
    if (i > 0) run += Math.hypot(p[o] - was[0], p[o + 1] - was[1], p[o + 2] - was[2]);
    for (let x = 0; x < 3; x++) was[x] = p[o + x];
    // how much it goes with the bundle (not at the root), and how far the bundle has drawn together (over the crown it lies flat, and is round only where it hangs; behind the shoulder those next to the neck draw together by less, or the cloth and the neck would be seen between them and what falls before the shoulder)
    const grown = ss(0, 0.03, run), with_ = k.keep * (long ? 0.7 * ss(0.4, 2.8, j) + 0.3 * ss(5, 11, j) : 0.7 * ss(0.4, 2.8, j) + 0.3 * ss(3, 8, j)) * grown, near = ss(0.35, 0.95, (j - from) / (end - from)) * beside, turn = k.twist * ss(6, 19, j), ca = Math.cos(turn), sa = Math.sin(turn);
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

/** the hair of the figure at rest, before any light falls on it; `lit`: of each lock, how much of the light its own bundle leaves it (see shade) */
function combed(hairdo: Hairdo): { locks: Locks; lit: number[][] } {
  const paths: Lock[] = []; let bundles = 0;
  const fill = (sheet: Sheet, rows: Row[], sweep?: Sheet) => {
    const { kind } = sheet.style, bangs = kind === 'bangs', front = kind === 'front', behind = kind === 'back', part = bangs ? 0 : front ? 1 : 2, at = (u: number) => place(sheet.style, u);
    for (const [row, r] of rows.entries()) for (let i = 0; i < r.count; i++) {
      // (which of the bangs run on, and how the others end, is thrown apart from the rest)
      const more = diceOf(8, part, sheet.side, row, i), sweeps = more() < (r.sweeps?.[sheet.side > 0 ? 1 : 0] ?? 0);
      const roll = diceOf(part, sheet.side, row, i); if (bangs && r.thin && !r.cast && (r.clear ?? 0) >= 1 && sheet.side < 0 && i % 3 === 1) continue;
      const inmost = r.v[0] > 0.2, every = (r.u[1] - r.u[0]) / r.count, u = r.u[0] + (i + 0.5 + (inmost || r.cast ? 0.6 : !bangs && row < 2 ? 0.5 : 1.3) * (roll() - 0.5)) * every, big = inmost ? 0.7 + 0.6 * roll() : 0.55 + 0.95 * Math.pow(roll(), 1.3), layered = !bangs && r.v[0] < 0.1 && roll() < (front ? 0.17 : 0.62);
      // (cut in layers: some of the outer ones end sooner; but by little on the ridge of the shoulder, where a bundle that ended would lie as a brush. Down the back it is most of them, from the shoulder blades on: there one end lies over the other, and each is a point)
      // Over the temple the lower edge of the bangs is no brim: there half of the fine bundles let go of
      // the rest one after the other, beside the end of the brow, and hang out of it, each to its own height.
      // All the others, and all of the thick ones, sweep back over the top of the ear, close together: were
      // they to let go nearer to it, they would hang before the ear as a comb, and one would look at it
      // as through a fence. (What hangs there are a few small locks, thrown by themselves: WISPS.)
      const drop = diceOf(9, part, sheet.side, row, i), goes = r.brow !== undefined && drop() < r.brow ? mix(5, 6.2, drop()) : 0, hangs = goes ? 0.020 + 0.036 * drop() : 0;
      // (down the back the sides are a hand's breadth shorter than the middle, and no two bundles end at one height; before the shoulders one side is a finger's breadth longer than the other)
      const how = roll(), end = goes ? goes + 2.6 + 1.6 * drop() : sweeps ? 13 + 5 * more() : r.ends ? mix(r.ends[0], r.ends[1], how) : bangs ? 16.4 - 6.4 * Math.pow(how, 0.9) : 19 - (behind ? 0.5 * ss(1.5, 0.2, at(u)) + 0.8 * Math.pow(how, 1.5) : 0.9 * Math.pow(how, 1.8)) - (front && sheet.side > 0 ? 0.3 : 0) - (layered ? (behind ? 0.7 + 3.9 * roll() : 1.5 + 5.5 * roll()) * (front ? 1 - 0.6 * ss(1, 1.8, at(u)) : 1) : 0);
      // What hangs under the rest closes its gaps: there the bundles lie side by side, each half
      // over the next, and wave in step, or they would part and the cloth would show through in
      // slits. (Down the back they begin the wave three eighths of it later than before the shoulders: of eight
      // beginnings the one with which the fewest slits are left between them and what hangs over them.)
      // Not so by the neck, where the under layer is seen, and hangs in locks like the rest.
      const seen = inmost && front && at(u) < 0.45 && !r.fills, bare = inmost && front && !seen && at(u) < 0.95, shut = inmost && !bangs && !seen, near = u + 4 * sheet.side;
      const inner = !inmost ? 0 : bangs ? 0.8 * roll() : shut ? (behind ? 0.1 + 0.5 * roll() + 0.6 * ss(1.6, 0.4, at(u)) : 0.6 + 1.2 * roll()) : 0.5 + 1.6 * roll(), v = mix(Math.max(0, r.v[0]), r.v[1], 0.2 + 0.6 * roll()), leave = 5 + 8 * roll(), alone = r.thin && !bangs, high = roll();
      const k: Bundle = {
        sheet, u, v, end: end - inner, keep: seen ? 0.8 : r.keep, drift: r.over ? mix(r.over[0], r.over[1], roll()) - u : (bangs ? 0.24 : shut ? 0.06 : behind ? 0.4 : 0.7) * (roll() - 0.5) + (r.brow !== undefined && !goes ? 0.4 * (r.over ? 1 : ss(2.4, 1.4, u)) : 0), leaves: seen ? 0.75 * wander(7.3 * u + row, sheet.side + 60) : behind && !inmost && !r.thin && at(u) < 0.8 && i % 2 === 0 ? 0.35 + 0.45 * wander(5.3 * u + row, sheet.side + 64) : 0, at: seen ? 12 + 2.5 * wander(5.1 * u + row, sheet.side + 63) : 9, wide: r.wide * big, deep: r.wide * big * 0.42, off: (r.off ?? 0) * (0.35 + 0.65 * roll()) * ss(4, 11, leave), loose: [leave, leave + 7 + 7 * roll()], lift: inmost || r.thin ? 0 : 0.0045 * high,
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
      if (behind && layered && !alone) k.flick = [sheet.side * (0.006 + 0.018 * more()) * ss(2.4, 0.8, at(u)) + 0.010 * (more() - 0.5), 0, -0.012 * more()];
      // (one after the other they lie high and low, and no two neighbours at nearly one height)
      const rank = (0.61803 * ++bundles) % 1;
      const core = lead(k), m = Math.max(2, Math.round(r.locks * big)), strands = (big > 1.1 ? 3 : big > 0.85 ? 2 : 1) + (behind ? 1 : 0), short = Array.from({ length: strands }, () => 0.8 * Math.pow(roll(), 1.7)), own = roll();
      for (let l = 0; l < m; l++) {
        const a = ((l + 0.5) / m) * 2 - 1 + 0.3 * (roll() - 0.5), t = (roll() * 2 - 1) * Math.sqrt(Math.max(0, 1 - a * a * 0.8)), s = Math.min(strands - 1, Math.floor(((a + 1) / 2) * strands));
        // (more of the roots by the parting than further out, and of every three locks one at the very line; of the fine ones in front every other, and all of a small bundle: no skin is seen there but a thread)
        const lu = Math.max(r.fills ? 0.14 : -9, u + (a * (shut ? 1 : 0.65) + 0.3 * (roll() - 0.5)) * every), far = roll(), lv = Math.min(0.999, r.v[0] >= 0 ? mix(r.v[0], r.v[1], far) : l % (r.cast ? 2 : 3) === 1 || (r.cast && m < 4) ? mix(r.v[0], -0.036, bangs ? 0 : front ? ss(0.5, 1.7, at(lu)) : 1) * far : mix(r.v[0], r.v[1], Math.pow(far, 1.8)));
        const path = join(k, core, lu, lv, a, t, strands > 1 ? ((s + 0.5) / strands) * 2 - 1 : 0, k.end - short[Math.max(0, s)] - 0.4 * roll(), Math.floor(9999 * roll()), hangs * 1.1 * drop());
        clear(path);
        // The inmost lies under the rest, spread out to its ends, but for the edge beside the
        // neck, which is seen, and of fine locks, as the veil over the forehead is.
        const edge = (front && lu < 0.12 && lv > 0.12) || (behind && lu < 0.10 && lv > 0.2), fine = r.thin && r.thick < 0.5, tip = (inmost && !bangs ? 0.0020 + 0.0020 * roll() : 0.0005 + 0.0018 * Math.pow(roll(), 2)) + (goes && l % 2 ? 0.0014 : 0);
        const mine = roll(), id = Math.min(1, Math.max(0, own + 0.3 * (mine - 0.5)));
        // (next to the neck the thick locks keep together, and their hairs are the thicker for it: one that hangs beside such a lock is a dotted line along its edge there, with the skin between them)
        const brink = front && (!inmost || seen) && !r.thin ? mix(0.68, 1, ss(0.2, 0.7, at(lu))) : 1;
        paths.push({
          rank: Math.min(1, Math.max(0, rank + 0.2 * (((0.7548 * paths.length) % 1) - 0.5))), path, size: edge ? [0.0040, 0.0014, 0.0004, id] : fine ? ((i + l) % 2 ? [0.0030, 0.0024, 0.0020, id] : [0.0018, 0.0008, 0.0014, id]) : [bangs ? (r.cast ? 0.0040 : 0.0030) * ss(-0.35, 0.3, lu) : 0.0046, ((bangs || shut ? 0.0026 : 0.0014) + 0.0012 * roll()) * brink, tip, id],
          hairs: [seen ? Math.round(1.8 * r.hairs) : goes ? Math.round(0.55 * r.hairs) : r.hairs, edge ? 0.6 : goes ? 0.85 * r.thick : (seen ? 1.05 : bare && !r.fills ? 0.85 * r.thick : r.thick) / brink, r.thin || edge ? 2 + (r.clear ?? 0.05) : inmost && !seen && !bare ? 1 : 0, r.thin && !(r.cast && lu > 0.8) ? 0 : 1],
          // (the deeper it lies in its bundle and the further to its side, the less light it gets: more so in the bangs, where the locks lie over one another, than at the sides and behind the hairline, where they lie close; and no two locks side by side get the same. In the wing, where the bundles of the bangs open, most of that shade is gone)
          lit: inmost ? [0.7, 1, 0] : alone ? [0.75, mix(0.62, 1, high), 0] : [mix(bangs && !r.cast ? 0.25 : 0.5, 1, ss(-1, 0.5, t)) * (1 - (bangs && !r.cast ? 0.7 : 0.45) * Math.min(1, Math.abs(a * a * a))) * mix(0.8, 1.15, mine), mix(0.62, 1, high), bangs ? 0.6 : 0],
        });
      }
    }
  };
  // (her left side first, then her right: each drawn as of the +X side)
  [1, -1].forEach((side, s) => { for (const f of hairdo.long[s]) fill(makeSheet(f.style, side), f.rows); });
  const main = paths.length;
  [1, -1].forEach((side, s) => { for (const f of hairdo.bangs[s]) fill(makeSheet(f.style, side), f.rows, f.sweep && makeSheet(f.sweep, side)); });
  const bangs = paths.length - main;
  for (const h of loners(paths, paths.filter((p) => p.hairs[2] === 0), hairdo.wisps, hairdo.wild)) paths.push(h);
  const n = paths.length, P = LOCK_POINTS;
  const pos = new Float32Array(n * P * 4), out = new Float32Array(n * P * 4), light = new Float32Array(n * P * 4), size = new Float32Array(n * 4), hairs = new Float32Array(n * 4), rank = Float32Array.from(paths, (p) => p.rank);
  paths.forEach(({ path, size: s, hairs: h }, l) => { settle(path, pos, out, l * P); size.set(s, l * 4); hairs.set(h, l * 4); });
  return { locks: { n, bangs, loose: n - main - bangs, pos, out, light, size, hairs, rank }, lit: paths.map((p) => p.lit) };
}

/** how far off the figure those run that lie down on it: over the rim of the neckband too, which stands 2 mm out of the distance function */
const LAID = HAIR.off + 0.004;
/** the single hairs: those that leave the mass, the fine edge of the hairline, and the wisps, a few hairs each */
function loners(all: Lock[], outer: Lock[], wisps: Wisps[], wild = { more: 0, lift: 1 }): Lock[] {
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
  const many = 610 + wild.more;
  for (let i = 0; i < many + 80; i++) {
    const crest = i >= many, short = crest || i % 4 > 0, alone = !crest && i % 4 === 1;
    // (each is thrown by itself, and the places by themselves: else all that come after would fall otherwise as soon as one lock anywhere is longer or shorter)
    roll = diceOf(6, i);
    if (!crest && more-- <= 0) { of = outer[Math.floor(group() * outer.length)]; place = 0.75 * Math.pow(group(), 1.2); more = Math.floor(8 * group() * group()); }
    const { path: q, rank } = crest ? byPart[Math.floor(roll() * byPart.length)] : of, run = runs(q.p), m = run.length, whole = run[m - 1];
    const long = crest ? 0.030 + 0.06 * roll() : short ? 0.030 + 0.050 * roll() : 0.05 + 0.09 * roll() * roll(), lift = wild.lift * (crest ? 0.0008 + 0.0036 * Math.pow(roll(), 2) : alone ? 0.002 + 0.002 * roll() : short ? 0.001 + 0.003 * roll() : 0.002 + 0.004 * roll() * roll()), aside = (crest ? 0.045 : short ? 0.022 : 0.012) * (roll() - 0.5), bow = !crest && !short && roll() < 0.2, seed = Math.floor(999 * roll());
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
  const bend = (c: number[][], side: number, bits: number, thick: number, few: number, { astray, wave = 0, sway = 0, flick = 0, curl = 0, dark = false, lies = false, aside = 0, tight = 1, open = 0, within = false, through: past = dark ? 0.1 : 0.7 }: Omit<Wisps, 'a' | 'b' | 'count' | 'hairs' | 'cut'>, leaves = false) => {
    // (a strand whose end curls does so inward or outward, as it happens: its own throw, and only where one is asked for, so that the others fall as they did)
    const p: number[] = [], n: number[] = [], seed = Math.floor(999 * roll()), out = flick * (0.35 + 0.65 * roll()) + (curl ? curl * (2 * roll() - 1) : 0), turn = 6.2832 * roll(), long = c.reduce((sum, v, j) => (j ? sum + Math.hypot(v[0] - c[j - 1][0], v[1] - c[j - 1][1], v[2] - c[j - 1][2]) : 0), 0);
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
    for (const [k, w] of wisps.entries()) for (let i = 0; i < w.count; i++) {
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
const BROAD = 0.80, REACH = 0.215 + 0.150 * (KNOBS.shoulders - 1), VEILED = { lo: [-REACH, UP.axilla - 0.048, -0.120], hi: [REACH, UP.vertex + 0.012, 0.150] };
function veilOver(g: Grid, off: Float32Array, way: number[]): Veil {
  // (all of that part, whatever the hairstyle: the grid goes only 24 mm past the hair, and the shade of hair that is narrow
  // falls further out than that. Cut off where the grid ends, it had an edge down her upper arm.)
  const lo = VEILED.lo.map((v, a) => Math.floor((v - g.o[a]) / CELL)), n = VEILED.hi.map((v, a) => Math.ceil((v - g.o[a]) / CELL) - lo[a] + 1);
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
    const within = x >= 0 && y >= 0 && z >= 0 && x < nx && y < ny && z < nz;
    const by = within ? off[((z >> 1) * sy + (y >> 1)) * sx + (x >> 1)] : figure(g.o[0] + (2 * (x >> 1) + 1) * CELL, g.o[1] + (2 * (y >> 1) + 1) * CELL, g.o[2] + (2 * (z >> 1) + 1) * CELL);
    if (by < -0.050 || by > 0.036) continue;
    let sum = 0;
    for (const d of rays) {
      let depth = 0, been = false;
      for (let s = 0.5; depth < 5; s++) {
        const a = Math.round(x + d[0] * s), b = Math.round(y + d[1] * s), c = Math.round(z + d[2] * s);
        if (a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz) {
          // (a place beside the grid looks into it; once through it, or on its way from it, there is no more hair to come)
          if (been || (a < 0 ? d[0] <= 0 : a >= nx && d[0] >= 0) || (b < 0 ? d[1] <= 0 : b >= ny && d[1] >= 0) || (c < 0 ? d[2] <= 0 : c >= nz && d[2] >= 0)) break;
          continue;
        }
        been = true;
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
export function makeHair(lamps: number[][], soft: number[], hairdo: Hairdo = HAIRDO): { lamps: number[][]; locks: Locks; veil: Veil; net?: NetMesh } {
  const { locks, lit } = combed(hairdo), { n, pos, out, light, hairs } = locks, g = density(n, pos, out, hairs), off = offFigure(g);
  shade(n, n - locks.loose, pos, out, light, lit, lamps, g, off);
  return { lamps, locks, veil: veilOver(g, off, soft) };
}
/** the mesh of its mass. (Without locks they are laid for it alone: to lay them twice, here and for makeHair, side by side, is done sooner than to do the one after the other) */
export function hairNet(locks: Locks = combed(HAIRDO).locks): NetMesh {
  const { sdf, box } = hairMass(locks);
  return surfaceNet(sdf, { box, h: 0.011 });
}

/** how much of a place at rest goes with the head (the rest goes with the chest) */
export const hairOnHead = (y: number) => ss(UP.neckSide - 0.05, UP.chin + 0.01, y);
/** how freely a place at rest swings (0: it lies on the head; 1: the ends) */
export const hairFree = (y: number) => ss(HEAD.y0 + 0.12 * S, HAIR.frontTip, y);
