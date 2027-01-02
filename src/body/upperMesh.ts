// The meshes of the figure above the waist: the skin that shows, and the upper half of the dress over the rest.
//
// The dress is a fitted one of black velvet, off the shoulders, with long sleeves. Its upper edge
// goes level across the chest above the breasts, round both upper arms and across the back, and is
// turned over there into a band a hand's breadth wide. While it is worn, what it covers is not
// drawn as skin at all: the skin is the head, the neck, the shoulders and the chest above that
// edge, and the hands from the ends of the sleeves on. The skin under it (underNet) is drawn when
// it is taken off. Its skirt is cloth of its own (sim/skirt.ts), sewn on at the hips.
// (In the names here it is still "the top": what is worn above the waist.)

import { ARCH_TOP, H, UP } from './figure';
import { handMesh } from './handModel';
import { NECK_JOIN, headMesh, upNeck } from './headModel';
import { HEAD } from './headShape';
import { made } from './prebuilt';
import { type NetMesh, surfaceNet } from './surfaceNets';
import { armShare, withBones } from './upperBody';
import { ARM_A, ARM_F, ARM_P, FORE, JOIN0, JOINT, UPPER_ARM, sdfUpper } from './upperShape';

/** from 0 where x is a to 1 where it is b, level at both ends */
const st = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** the upper edge of the dress across the trunk: 68 mm under the points of the shoulders, 43 mm over the armpits */
const EDGE = UP.acromion - 0.068;
export const TOP = {
  /** how far off the skin the cloth lies, metres */
  thick: 0.0024,
  /**
   * How much more widely the cloth spans what is hollow than the skin does (see sdfUpper). Between the breasts
   * that lifts it into a low ridge, which is highest some 20 mm over the fold under them: with 18 mm the cloth
   * turned by 3.8 degrees within 16 mm on the upper slope of that ridge, with 12 by as much on the lower; 15 is
   * the least of it, 3.3 on either (tests/upper.test.ts: no level line across it).
   */
  bridge: 0.015,
  /**
   * The upper edge. Across the trunk it lies at one height, `edge`, but for the middle of the front,
   * where it dips by `dip` between the breasts (half as wide as `dipHalf` to either side). Round an arm
   * it lies square to the arm, `arm` from the joint of the shoulder: which is at the same height once
   * the arm hangs, and so one line all the way round.
   */
  edge: EDGE, dip: 0.013, dipHalf: 0.030, arm: JOINT.shoulder[1] - EDGE,
  /** from the edge down the cloth is turned over outward, so far, and lies double there: so much thicker */
  fold: 0.078, foldThick: 0.0030,
  /** the rounded edge itself is a mesh of its own (edgeNet) and is this wide: the body of the dress begins under it */
  band: 0.0095,
  /** above this nothing is the dress's */
  neckTop: JOINT.shoulder[1] + 0.032,
  /** how far past the wrist the sleeves reach (short of it: negative) */
  cuff: -0.001,
  /** where the upper half ends: inside the band the skirt is sewn to, a little over its seam (Y_WAIST of sim/skirt.ts) */
  hem: H.abdomen - 0.007,
  /** how wide the close end of a sleeve is */
  cuffBand: 0.042,
};

/** at rest, what lies further out than this is arm, whatever its height */
export const SLEEVE_X = 0.26;

/** how far along the arm, past the wrist, a point at rest lies (before it: negative) */
export function pastWrist(x: number, y: number, z: number): number {
  const w = JOINT.wrist;
  return (Math.abs(x) - w[0]) * ARM_A[0] + (y - w[1]) * ARM_A[1] + (z - w[2]) * ARM_A[2];
}
/**
 * How far below the upper edge of the dress a point at rest lies, metres (above it, where the skin is
 * bare: negative). On the trunk by its height, on an arm by how far along the arm it is, and where the
 * one goes over into the other by as much of each as the point follows the bones of each.
 */
export function belowEdge(x: number, y: number, z: number): number {
  const s = JOINT.shoulder, ax = Math.abs(x), u = ax / TOP.dipHalf;
  const trunk = TOP.edge - TOP.dip * Math.exp(-u * u) * st(0, 0.03, z) - y;
  // (far from the arms there is no need to ask whose the point is)
  if (ax < 0.07) return trunk;
  const arm = (ax - s[0]) * ARM_A[0] + (y - s[1]) * ARM_A[1] - TOP.arm;
  return trunk + (arm - trunk) * armShare(ax, y, z);
}
/** whether the dress covers a point of the figure at rest; `in_`: only what lies this far inside its edges */
export function topCovers(x: number, y: number, z: number, in_ = 0): boolean {
  // (below the hem there are only the sleeves, far out from the hips)
  return (y > TOP.hem + in_ || Math.abs(x) > SLEEVE_X) && belowEdge(x, y, z) > in_ && pastWrist(x, y, z) < TOP.cuff - in_;
}

/** noise that is smooth and the same at every start, -1..1 */
function wander(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j;
  const h = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  const u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return 2 * ((h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v) - 1;
}

/**
 * The folds the dress is drawn into from the armpit while the arm hangs: which way each runs (radians
 * up from straight toward the middle), how it bends (1/m), how long it is and how high, metres;
 * in front of the body or behind it.
 */
const FOLDS = [
  { way: -0.42, bend: 3.0, long: 0.075, high: 0.0020, front: true },
  { way: 0.62, bend: -4.0, long: 0.055, high: 0.0013, front: true },
  { way: -0.75, bend: 3.0, long: 0.070, high: 0.0009, front: false },
];

/**
 * The larger creases of the two sleeves: two or three soft folds in the crook of the elbow, which is a
 * little bent, and as many above the wrist. Each of them goes part of the way round, no two are alike,
 * and the arms have their own: the first list is the +X one's. (The sleeves are cut longer than the arms
 * and pushed up on them: see RUCHED for the many small folds that makes.)
 *
 * at: along the arm from the shoulder, metres; round: where the middle of the fold lies round the arm,
 * radians (0 outward, 1.57 in front, 3.14 toward the body); slant and sag: how far it runs down the arm
 * for a radian away from there, and for the square of that, metres; half: half its width, metres;
 * reach: how far round it goes to either side before it is lost, radians; high: metres.
 */
const CREASES: { at: number; round: number; slant: number; sag: number; half: number; reach: number; high: number }[][] = [[
  { at: 0.2420, round: 1.30, slant: 0.0075, sag: -0.0015, half: 0.0080, reach: 0.80, high: 0.0022 },
  { at: 0.2640, round: 1.70, slant: -0.0035, sag: 0.0020, half: 0.0088, reach: 1.05, high: 0.0037 },
  { at: 0.2900, round: 1.15, slant: -0.0115, sag: 0.0010, half: 0.0095, reach: 0.70, high: 0.0021 },
  { at: 0.3720, round: 0.50, slant: 0.0170, sag: 0, half: 0.0125, reach: 0.85, high: 0.0014 },
  { at: 0.4240, round: 2.30, slant: -0.0085, sag: 0.0015, half: 0.0090, reach: 1.00, high: 0.0026 },
  { at: 0.4410, round: 0.35, slant: 0.0065, sag: -0.0010, half: 0.0075, reach: 1.10, high: 0.0027 },
], [
  { at: 0.2540, round: 1.55, slant: -0.0070, sag: 0.0015, half: 0.0085, reach: 0.95, high: 0.0034 },
  { at: 0.2800, round: 1.95, slant: 0.0090, sag: 0.0010, half: 0.0100, reach: 0.75, high: 0.0024 },
  { at: 0.3450, round: 0.90, slant: -0.0150, sag: 0, half: 0.0125, reach: 0.70, high: 0.0014 },
  { at: 0.4130, round: 1.05, slant: 0.0095, sag: 0, half: 0.0100, reach: 0.80, high: 0.0021 },
  { at: 0.4370, round: 2.60, slant: -0.0065, sag: 0.0010, half: 0.0080, reach: 1.15, high: 0.0029 },
  { at: 0.4440, round: -0.90, slant: 0.0045, sag: 0, half: 0.0075, reach: 0.90, high: 0.0021 },
]];
/**
 * A sleeve of the dress is longer than the arm and lies pushed up on it in many small folds that go round
 * it, most of them between the elbow and the wrist: from where along the arm (from the shoulder) they begin
 * to where they are full, how far apart they lie and how high they stand, metres.
 */
const RUCHED = { from: UPPER_ARM - 0.075, full: UPPER_ARM + 0.035, apart: 0.027, high: 0.0020 };
/**
 * The band the dress is turned over into at its upper edge lies in soft folds that run along it: so many
 * of them down its width, so high, metres; they wander up and down the band from place to place round the figure.
 */
const BAND_FOLDS = { down: 2.6, high: 0.0010 };
/** where the sash is tied round the dress: the height of its middle, half its width, and the angle round the figure its knot sits at (body/sash.ts lays it there) */
export const TIED = { y: H.waist + 0.010, half: 0.023, at: 0.66 };
/**
 * The sash draws the cloth in. Over it the dress is gathered into the knot: folds run up out of it like the ribs of a
 * fan, so many of them to the radian, so far, so high (metres). And between the sash and the ribs the cloth is longer
 * than the waist it lies on and stands in folds that go round her, least before her and most in the small of her
 * back: so far apart and so high, metres.
 */
const GATHER = { ribs: 7.5, long: 0.090, high: 0.0042 };
const WAIST_FOLDS = { apart: 0.030, high: 0.0038 };

/** where on a sleeve a place at rest is: along the arm from the shoulder; round it, from outward (0) toward the front (asked for only where the sleeve is loose); how much of the place is sleeve; how loose the sleeve is there: not at all where it is sewn to the cuff */
function onSleeve(x: number, y: number, z: number): { ta: number; round: number; loose: number; arm: number } {
  const s = JOINT.shoulder, ax = Math.abs(x) - s[0], ay = y - s[1], az = z - s[2], ta = ax * ARM_A[0] + ay * ARM_A[1], out = ax * ARM_P[0] + ay * ARM_P[1];
  const on = st(0.055, 0.125, ta), arm = on > 0 ? on * st(0.090, 0.062, Math.hypot(out, az)) : 0;
  const loose = arm > 0 ? arm * st(TOP.cuffBand + 0.001, TOP.cuffBand + 0.015, UPPER_ARM + FORE + TOP.cuff - ta) : 0;
  return { ta, round: loose > 0 ? Math.atan2(az, out) : 0, arm, loose };
}

/** how much of the band turned over at the upper edge a place so far below the edge is in */
const inFold = (e: number): number => st(-0.002, 0.004, e) * st(TOP.fold + 0.003, TOP.fold - 0.003, e);

/**
 * How much further out than the cloth on the skin the dress lies at a place at rest, but for its creases.
 * It is fitted: it keeps a millimetre at the waist and one where it goes into the band at the hips, is
 * drawn into a fold or two from the armpit, and is a little wider on the forearm than on the upper arm.
 */
function hangs(x: number, y: number, z: number): number {
  const { ta, arm, loose } = onSleeve(x, y, z);
  let d = loose > 0 ? (0.0011 + 0.0012 * st(0.6 * UPPER_ARM, UPPER_ARM + 0.02, ta)) * loose : 0;
  const trunk = 1 - arm;
  if (trunk > 0) {
    // (where it goes into the band at the hips it stands as far off the body as the band's upper edge does: the two are one surface there)
    let t = 0.0028 * st(TOP.hem + 0.085, TOP.hem + 0.036, y) + 0.0012 * st(H.waist - 0.040, H.waist, y) * st(UP.underbust + 0.035, H.waist + 0.030, y);
    const rx = 0.134 - Math.abs(x), ry = y - (UP.axilla + 0.014);
    if (Math.hypot(rx, ry) < 0.1) for (const f of FOLDS) {
      const c = Math.cos(f.way), n = Math.sin(f.way), along = rx * c + ry * n, off = (ry * c - rx * n - f.bend * along * along) / (0.0065 + 0.05 * along);
      if (along > 0) t += f.high * st(0, 0.025, along) * st(f.long, 0.35 * f.long, along) * Math.exp(-off * off) * (f.front ? st(-0.01, 0.03, z) : st(-0.04, -0.07, z));
    }
    d += t * trunk;
  }
  return d;
}

/** a number between 0 and 1 for a whole one, the same at every start */
const pick = (i: number, j: number): number => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };

/**
 * The creases of the dress at a place at rest, metres: those of the sleeves (x tells which arm), and the
 * folds along the band at its upper edge. (They are laid on the mesh once it is made: see topNet.)
 */
function creased(x: number, y: number, z: number): number {
  let d = 0;
  const { ta, round, loose, arm } = onSleeve(x, y, z), side = x < 0 ? 1 : 0;
  if (loose > 0) {
    const low = st(0.6 * UPPER_ARM, UPPER_ARM + 0.02, ta);
    let a = (0.0006 + 0.0011 * low) * wander(ta * 15 + 1.3 * Math.sin(round) + 6.3 * side, 3 + 1.2 * Math.cos(round));
    for (const f of CREASES[side]) {
      const r = Math.atan2(Math.sin(round - f.round), Math.cos(round - f.round)), o = (ta - f.at - f.slant * r - f.sag * r * r) / f.half;
      // (a fold hangs a little over: below it, toward the hand, the cloth goes in)
      if (o * o < 16) a += f.high * Math.exp(-(r * r) / (f.reach * f.reach)) * (Math.exp(-o * o) - 0.30 * Math.exp(-(o - 1.7) * (o - 1.7)));
    }
    // the small folds of a sleeve pushed up: rings that wander along the arm as they go round it, and are not all as high
    const much = st(RUCHED.from, RUCHED.full, ta);
    if (much > 0) {
      // (they run aslant: once round the arm a fold has come one fold further down it, as cloth lies that is pushed up and turned a little)
      const k = ta / RUCHED.apart + round / (2 * Math.PI) + 0.55 * wander(1.4 * Math.cos(round) + 3.1 * side, 1.4 * Math.sin(round) + ta * 9) + 0.35 * Math.sin(round + 2.4 * side);
      const w = 0.5 + 0.5 * Math.cos(2 * Math.PI * k);
      a += RUCHED.high * much * (0.45 + 0.55 * (0.5 + 0.5 * wander(ta * 31 + 5.7 * side, 2.2 * Math.cos(round) + 9))) * (w * w - 0.375);
    }
    d += a * loose;
  }
  // the cloth over the sash (see GATHER): it lies flat where the sash holds it and where it comes onto the breasts
  const up = y - TIED.y - TIED.half, held = arm < 1 && up > 0 ? (1 - arm) * st(0.002, 0.016, up) * st(UP.underbust + 0.012, UP.underbust - 0.022, y) : 0;
  if (held > 0) {
    const about = Math.atan2(x, z + 0.02), from = Math.atan2(Math.sin(about - TIED.at), Math.cos(about - TIED.at)) * 0.125, far = Math.hypot(from, up + 0.022), way = Math.atan2(from, up + 0.022);
    const fan = st(0.024, 0.042, far) * st(GATHER.long, 0.45 * GATHER.long, far) * st(1.30, 0.85, Math.abs(way));
    if (fan > 0) { const w = 0.5 + 0.5 * Math.cos(GATHER.ribs * way + 1.2 * wander(way * 2.3 + 3, far * 16)); d += GATHER.high * held * fan * (w * w - 0.375); }
    // (none before her middle: a fold that lay level across it between the breasts and the sash would be a line drawn there)
    const round = 0.65 * st(0.22, 1.3, Math.abs(about)) + 0.35 * st(1.7, 2.5, Math.abs(about));
    const k = y / WAIST_FOLDS.apart + 0.50 * wander(about * 1.7 + 7, y * 11) + 0.16 * Math.sin(about * 2 + 1), w = 0.5 + 0.5 * Math.cos(2 * Math.PI * k);
    d += WAIST_FOLDS.high * held * round * (1 - 0.8 * fan) * (0.35 + 0.65 * (0.5 + 0.5 * wander(about * 3.1 + 2, y * 23))) * (w * w - 0.375);
  }
  const e = y > UP.axilla - 0.07 ? belowEdge(x, y, z) : 1, band = inFold(e);
  if (band > 0) {
    // (round the figure by the angle about its middle: the folds keep their place from the trunk onto the arms)
    const about = Math.atan2(x, z + 0.02), k = (BAND_FOLDS.down * e) / TOP.fold + 0.30 * wander(about * 2.2 + 4, 1.5) + 0.12 * Math.sin(about * 3 + 1);
    d += BAND_FOLDS.high * band * st(0.006, 0.016, e) * Math.cos(2 * Math.PI * k);
  }
  return d;
}
/** how much further out than the cloth on the skin the dress lies at a place at rest, its creases with it */
export const topLoose = (x: number, y: number, z: number): number => hangs(x, y, z) + creased(x, y, z);

/** how widely the close end of a sleeve spans what is hollow under it, metres: from 20 mm before its edge on less and less, for the edge closes on the wrist, and to span there would lift it off by what the root of the thumb adds */
const CUFF_SPAN = 0.006;
/** the outside of the dress at rest (x >= 0), its rounded edge, the ends of its sleeves and its creases not counted; `head`: how far off that is, or as if there were none */
function smoothTop(x: number, y: number, z: number, head = true): number {
  /** how far from the end of the sleeve (on the trunk: far) */
  const end = x > SLEEVE_X ? TOP.cuff - pastWrist(x, y, z) : 1;
  // (only the hollows below the shoulders are spanned, the fold of the armpit and what lies under the breasts)
  // (and at its upper edge the dress spans nothing: there it is drawn in and lies on the chest, and its rounded edge on the skin)
  const under = y > UP.axilla - 0.07 ? belowEdge(x, y, z) : 1;
  const span = TOP.bridge * st(UP.acromion - 0.020, UP.acromion - 0.075, y) * st(0.004, 0.030, under);
  const bridge = span + (CUFF_SPAN - span) * st(TOP.cuffBand + 0.020, TOP.cuffBand, end);
  // (where it is turned over it lies double; toward the end of a sleeve it comes down onto the foot of that)
  const thick = TOP.thick + (y > UP.axilla - 0.07 ? TOP.foldThick * inFold(under) : 0) - 0.0011 * st(0.007, 0, end - TOP.cuffBand);
  return sdfUpper(x, y, z, bridge, true, head) - thick - hangs(x, y, z);
}
/** the outside of the dress at rest, its rounded edge and the ends of its sleeves not counted: the same on both sides but for the creases */
export const sdfTop = (x: number, y: number, z: number): number => smoothTop(Math.abs(x), y, z) - creased(x, y, z);

/** two meshes as one */
export function join(a: NetMesh, b: NetMesh): NetMesh {
  const pos = new Float32Array((a.n + b.n) * 3), nrm = new Float32Array((a.n + b.n) * 3), indices = new Uint32Array(a.indices.length + b.indices.length);
  pos.set(a.pos); pos.set(b.pos, a.n * 3);
  nrm.set(a.nrm); nrm.set(b.nrm, a.n * 3);
  indices.set(a.indices);
  for (let i = 0; i < b.indices.length; i++) indices[a.indices.length + i] = b.indices[i] + a.n;
  let bones: NetMesh['bones'];
  if (a.bones && b.bones) {
    bones = { wIdx: new Uint8Array((a.n + b.n) * 4), wVal: new Float32Array((a.n + b.n) * 4), arm: new Float32Array(a.n + b.n) };
    bones.wIdx.set(a.bones.wIdx); bones.wIdx.set(b.bones.wIdx, a.n * 4);
    bones.wVal.set(a.bones.wVal); bones.wVal.set(b.bones.wVal, a.n * 4);
    bones.arm.set(a.bones.arm); bones.arm.set(b.bones.arm, a.n);
  }
  return { n: a.n + b.n, pos, nrm, indices, bones };
}

/** the skin goes on this far under the edges of the cloth */
const UNDER = 0.03;

/** the cells of the mesh of the neck, the shoulders and the chest; of what the dress covers */
export const CELL = { chest: 0.003, under: 0.004 };
/** from the edge of the sleeve on, the hand goes over from the forearm of upperShape.ts into its own form on this way */
const HAND_JOIN = 0.014;

/** how far up the neck a place on the figure is (headModel.ts) */
const upAt = (y: number, z: number) => upNeck((y - HEAD.y0) / HEAD.s, HEAD.deep(y, z));

/**
 * Draws the end of a mesh onto the skin of upperShape.ts: `share` says how much of each of its vertices (1: it lies on it).
 * `level`: a way along which the vertices stay where they are, and go to the skin across it. The head ends at a level up the
 * neck, and the skin of the chest begins a cell short of that level: on a neck that stands elsewhere than the one the head
 * was made on, its edge would come to lie higher or lower if it went the nearest way, and leave the chest's.
 * `under`: how far beneath that skin a vertex is to lie, metres (none: on it).
 */
function drawOn(net: NetMesh, share: (v: number) => number, level?: number[], under?: (v: number) => number): NetMesh {
  const { n, pos, nrm } = net, e = 0.0008, f = (x: number, y: number, z: number) => sdfUpper(Math.abs(x), y, z);
  const slope = (p: number[]) => {
    const g = [f(p[0] + e, p[1], p[2]) - f(p[0] - e, p[1], p[2]), f(p[0], p[1] + e, p[2]) - f(p[0], p[1] - e, p[2]), f(p[0], p[1], p[2] + e) - f(p[0], p[1], p[2] - e)], l = Math.hypot(g[0], g[1], g[2]) || 1;
    return g.map((c) => c / l);
  };
  for (let v = 0; v < n; v++) {
    const w = share(v), o = v * 3;
    if (w <= 0) continue;
    const p = [pos[o], pos[o + 1], pos[o + 2]], deep = under ? under(v) : 0;
    let g = slope(p);
    if (level) {
      // (some steps: it may be a centimetre and more, and the skin is curved)
      for (let i = 0; i < 5; i++) {
        const up = g[0] * level[0] + g[1] * level[1] + g[2] * level[2], way = g.map((c, k) => c - up * level[k]), l2 = way[0] ** 2 + way[1] ** 2 + way[2] ** 2;
        if (l2 < 0.04) break;
        const t = Math.max(-0.008, Math.min(0.008, (f(p[0], p[1], p[2]) + deep) / l2));
        for (let k = 0; k < 3; k++) p[k] -= way[k] * t;
        g = slope(p);
        if (Math.abs(t) < 2e-5) break;
      }
    } else { const d = f(p[0], p[1], p[2]) + deep; for (let k = 0; k < 3; k++) p[k] -= g[k] * d; }
    let m = 0;
    for (let k = 0; k < 3; k++) { pos[o + k] += (p[k] - pos[o + k]) * w; nrm[o + k] += (g[k] - nrm[o + k]) * w; m += nrm[o + k] ** 2; }
    for (let k = 0; k < 3; k++) nrm[o + k] /= Math.sqrt(m) || 1;
  }
  return net;
}

/**
 * How far beneath the skin of the neck the lower end of the head lies, where the skin of the chest laps over it. The two are
 * meshes of the same surface, the chest's the finer: in the hollow between neck and shoulder the faces of the head, 5 to 8 mm
 * long, stood up to half a millimetre before the skin they are drawn on, and so before the chest's. There they showed through
 * it as a patch with a jagged edge, darker than the skin round it (the shade of the collar is told of each vertex, and large
 * faces carry it further than small ones). Hair that hung before the shoulders hid it; hair worn behind them does not.
 */
export const HEAD_UNDER = 0.0008;
/** how far up the neck the skin of the chest goes (the middles of its faces: a face reaches some 2 mm further) */
const CHEST_ENDS = NECK_JOIN[0] + CELL.chest;

/**
 * The head (headModel.ts) on the figure. What it has of the throat under the jaw stands as far back as the neck does at each
 * height, not as the head (HEAD.before): on a figure whose head is carried back it is as much straighter as the neck is.
 * Toward its lower end it is drawn onto the neck as upperShape.ts has it, whatever the figure's build, and beneath the skin
 * of the chest where that covers it (HEAD_UNDER).
 */
function headNet(): NetMesh {
  const { n, pos, nrm, indices } = headMesh(), up = new Float32Array(n), e = 0.0005;
  for (let v = 0; v < n; v++) {
    const o = v * 3, y = HEAD.y0 + pos[o + 1] * HEAD.s, lean = (HEAD.before(y + e) - HEAD.before(y - e)) / (2 * e);
    up[v] = upNeck(pos[o + 1], pos[o + 2]);
    pos[o] *= HEAD.s; pos[o + 1] = y; pos[o + 2] = HEAD.z0 + pos[o + 2] * HEAD.s + HEAD.before(y);
    // (a face that is leant so looks elsewhere)
    if (lean !== 0) {
      const ny = nrm[o + 1] - lean * nrm[o + 2], l = Math.hypot(nrm[o], ny, nrm[o + 2]) || 1;
      nrm[o] /= l; nrm[o + 1] = ny / l; nrm[o + 2] /= l;
    }
  }
  // (upNeck is level along 0.80 y + 0.60 z)
  return drawOn({ n, pos, nrm, indices }, (v) => 1 - st(NECK_JOIN[0], NECK_JOIN[1] + 0.004, up[v]), [0, 0.80, 0.60], (v) => HEAD_UNDER * (1 - st(CHEST_ENDS + 0.003, CHEST_ENDS + 0.007, up[v])));
}

/** the hands with what the shader is told of each of their vertices (handModel.ts, HandMesh.place) */
export interface HandNet extends NetMesh { place: Float32Array }
/** the two hands (handModel.ts). Up the arm from the edge of the sleeve they are drawn onto the forearm as upperShape.ts has it. */
function handNet(): HandNet {
  const { n, pos, nrm, indices, bones, place } = handMesh(), past = Float32Array.from({ length: n }, (_, v) => pastWrist(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]));
  return { ...drawOn({ n, pos: pos.slice(), nrm: nrm.slice(), indices, bones }, (v) => 1 - st(TOP.cuff, TOP.cuff + HAND_JOIN, past[v])), place };
}

/** the skin that shows, in three meshes: the head; the neck, the shoulders and the chest down to under the edge of the dress; the two hands */
export function skinPart(which: 'head' | 'chest'): NetMesh;
export function skinPart(which: 'hands'): HandNet;
export function skinPart(which: 'head' | 'chest' | 'hands'): NetMesh {
  if (which === 'head') return headNet();
  if (which === 'hands') return handNet();
  // (it laps over the lower end of the head by a cell; out on the arms it ends UNDER the edge, which is as far out and as low as this)
  const s = JOINT.shoulder, far = TOP.arm + UNDER + 0.012, x1 = s[0] + far * ARM_A[0] + 0.075, y0 = Math.min(TOP.edge - TOP.dip - UNDER, s[1] + far * ARM_A[1] - 0.055) - 0.012;
  return surfaceNet((x, y, z) => sdfUpper(x, y, z), {
    box: [0, y0, -0.14 - ARCH_TOP, x1, HEAD.at([0, 0.045, 0])[1], 0.14], h: CELL.chest, mirror: true,
    keep: (x, y, z) => upAt(y, z) < CHEST_ENDS && belowEdge(x, y, z) < UNDER,
  });
}
/**
 * The skin that shows: head, neck, shoulders and chest down to the edge of the dress, and the two hands. The head comes first:
 * so many of the vertices and of the indices are its; the hands come last.
 */
export function skinNet(): NetMesh & { head: { n: number; count: number }; hands: { n: number; place: Float32Array } } {
  const [head, chest] = (['head', 'chest'] as const).map((p) => made(`skin.${p}`, () => skinPart(p))), hands = made('skin.hands', () => skinPart('hands'));
  // (the hands know their bones; so have the others to, or the whole would forget them)
  return { ...join(join(withBones(head), withBones(chest)), hands), head: { n: head.n, count: head.indices.length }, hands: { n: hands.n, place: hands.place } };
}

/**
 * With the top off, the skin of the trunk goes over from the mesh of the legs to the one here
 * at this height: the highest at which the two are the same surface (above it the trunk turns
 * into the one upperShape.ts has, and the mesh of the legs knows nothing of that).
 */
export const WAIST_SEAM = JOIN0;

/**
 * The skin the dress covers: the trunk from the seam above the waist to its upper edge, and the
 * arms to the ends of the sleeves. It laps over the skin that always shows by a cell; at the waist the
 * shader cuts both meshes along the seam (skinMaterial.ts).
 */
export function underNet(): NetMesh {
  const s = JOINT.shoulder, far = s[0] + ARM_A[0] * (UPPER_ARM + FORE) + 0.06;
  return surfaceNet((x, y, z) => sdfUpper(x, y, z), {
    box: [0, JOINT.wrist[1] - 0.04, -0.16 - ARCH_TOP, far, TOP.neckTop + 0.008, 0.16], h: CELL.under, mirror: true,
    keep: (x, y, z) => (y > WAIST_SEAM - 2 * CELL.under || Math.abs(x) > SLEEVE_X) && topCovers(x, y, z, UNDER - CELL.under),
  });
}

/**
 * The upper edge across: how far below the edge, and how far off the skin, metres. The cloth comes up the
 * outside, turns over in a round of some 5 mm and lies down on the skin inside; at its foot it dips under
 * the body of the dress, which begins there (TOP.band).
 */
const EDGE_ROLL = [
  [0.0050, -0.0006], [0.0022, 0.0003], [0.0005, 0.0014], [0, 0.0029], [0.0009, 0.0043], [0.0026, 0.0051], [0.0052, 0.0054], [0.0080, 0.0054], [0.0110, 0.0049], [0.0135, 0.0036],
];
/** so many of its rows turn in to the skin */
const EDGE_LIP = 3;
/** its columns on one side, from the middle in front to the middle behind */
const EDGE_N = 150;
/** the upright line the columns stand about */
const EDGE_Z = -0.020;
/**
 * The end of a sleeve along the arm: how far from its edge, and how far off the skin, metres. A band of
 * its own, 42 mm wide, that closes on the wrist: its edge is a round lip of 1.5 mm that lies on the skin;
 * further up it is 2.3 mm thick, and its foot dips under the sleeve.
 */
const CUFF = [
  [-0.0001, -0.0005], [-0.0003, 0.0002], [0, 0.0007], [0.0009, 0.0012], [0.0024, 0.0015], [0.0055, 0.0016], [0.0110, 0.0018], [0.0170, 0.0020], [0.0230, 0.0022],
  [0.0290, 0.0023], [0.0345, 0.0024], [0.0385, 0.0025], [0.0405, 0.0022], [0.0420, 0.0016], [0.0440, 0.0009],
];
/** its columns on one side, from the outer side of the arm round to the inner; so many of its rows are the round edge */
const CUFF_N = 36, CUFF_LIP = 5;
/**
 * It is cut straight along the arm: from the row at the edge to the one at the foot it goes
 * so much of the way straight over what is hollow under it. Above the knob of the ulna, on which the edge
 * lies, the forearm is 2.3 mm thinner within 15 mm; a cuff that went in there would stand out at its edge like a bell.
 */
const CUFF_STIFF = { from: CUFF_LIP - 1, to: 11, much: 0.85 };

/** a mesh, and per vertex two numbers. On a band (the rounded upper edge, the end of a sleeve): how far from the band's edge it lies, and how far round the band from its first column, metres. On the body of the dress: -1, and how far below the upper edge (belowEdge) */
type BandNet = NetMesh & { band: Float32Array };

/** the dress's mesh above the hips: its body with the sleeves first, then its rounded upper edge, then the two ends of its sleeves */
export interface TopNet extends BandNet {
  /** so many of the vertices and of the indices are the body's, and so many vertices the upper edge's */
  body: { n: number; count: number };
  edge: { n: number };
}

/**
 * A band that closes on itself, from where its vertices are: row by row from its edge to its foot,
 * `from[j]` how far row j is from the edge, 2 M columns to a row, the first of them where `at` says 0
 * is; -1 is the one before it, and M lies opposite.
 */
function ringNet(pos: Float32Array, from: number[], M: number, inward: boolean): BandNet {
  const rows = from.length, cols = 2 * M, n = rows * cols, nrm = new Float32Array(n * 3), band = new Float32Array(n * 2), mid = rows >> 1, run = [0], I: number[] = [];
  const at = (j: number, i: number) => ribAt(j, i, M);
  for (let i = 1; i <= M; i++) { const a = at(mid, i), b = at(mid, i - 1); run.push(run[i - 1] + Math.hypot(pos[a] - pos[b], pos[a + 1] - pos[b + 1], pos[a + 2] - pos[b + 2])); }
  for (let j = 0; j < rows; j++) for (let i = 1 - M; i <= M; i++) { const o = (at(j, i) / 3) * 2; band[o] = Math.max(0, from[j]); band[o + 1] = run[Math.abs(i)]; }
  // the ways out of it, across from its neighbours along and across; and its faces
  const turn = inward ? -1 : 1;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const o = at(j, i), a = at(j, i + 1), b = at(j, i - 1), c = at(Math.min(rows - 1, j + 1), i), d = at(Math.max(0, j - 1), i);
    const u = [pos[a] - pos[b], pos[a + 1] - pos[b + 1], pos[a + 2] - pos[b + 2]], v = [pos[c] - pos[d], pos[c + 1] - pos[d + 1], pos[c + 2] - pos[d + 2]];
    const w = [v[1] * u[2] - v[2] * u[1], v[2] * u[0] - v[0] * u[2], v[0] * u[1] - v[1] * u[0]], l = (Math.hypot(w[0], w[1], w[2]) || 1) * turn;
    for (let k = 0; k < 3; k++) nrm[o + k] = w[k] / l;
    if (j + 1 < rows) { const p = o / 3, q = a / 3, r = at(j + 1, i) / 3, t = at(j + 1, i + 1) / 3; if (inward) I.push(p, q, r, q, t, r); else I.push(p, r, q, q, r, t); }
  }
  return { n, pos, nrm, indices: Uint32Array.from(I), band };
}
/** where the vertex of a band in row j and column i begins in its array of places */
const ribAt = (j: number, i: number, M: number): number => (j * 2 * M + ((i + 2 * M) % (2 * M))) * 3;

/** the rounded upper edge at rest, row by row on the skin: once round the trunk and both arms */
function edgeNet(): BandNet {
  const rows = EDGE_ROLL.length, M = EDGE_N, e = 0.0004, pos = new Float32Array(rows * 2 * M * 3);
  // one side: in the upright plane at an angle about the figure, the place on the skin that lies so far
  // below the edge (two unknowns: how far out and how high; from the place before, by Newton's way)
  const row = EDGE_ROLL.map(() => [0, 0]);
  for (let i = 0; i <= M; i++) {
    const phi = (Math.PI * i) / M, sx = i === 0 || i === M ? 0 : Math.sin(phi), cz = Math.cos(phi);
    for (let j = 0; j < rows; j++) {
      const want = EDGE_ROLL[j][0], q = row[j];
      const miss = (r: number, y: number) => [sdfUpper(r * sx, y, EDGE_Z + r * cz), belowEdge(r * sx, y, EDGE_Z + r * cz) - want];
      if (i === 0 && j === 0) {
        q[1] = TOP.edge - TOP.dip - want;
        for (q[0] = 0.14; miss(q[0], q[1])[0] > 0 && q[0] > 0; q[0] -= 0.0005);
      } else if (i === 0) { q[0] = row[j - 1][0]; q[1] = row[j - 1][1]; }
      for (let it = 0; it < 30; it++) {
        const m = miss(q[0], q[1]), a = miss(q[0] + e, q[1]), b = miss(q[0], q[1] + e);
        const A = (a[0] - m[0]) / e, B = (b[0] - m[0]) / e, C = (a[1] - m[1]) / e, D = (b[1] - m[1]) / e, det = A * D - B * C;
        if (Math.abs(m[0]) + Math.abs(m[1]) < 2e-5 || Math.abs(det) < 1e-6) break;
        const dr = (m[0] * D - m[1] * B) / det, dy = (m[1] * A - m[0] * C) / det, far = Math.min(1, 0.004 / Math.hypot(dr, dy));
        q[0] -= dr * far; q[1] -= dy * far;
      }
      // (Behind the pit of the arm the back of the arm and the back meet in a crease, and that way does not come
      // to rest there. Then the place is looked for step by step: at each height the skin furthest out in this
      // plane, and among those heights the one that lies so far below the edge.)
      const left = miss(q[0], q[1]);
      if (Math.abs(left[0]) + Math.abs(left[1]) > 1e-4) {
        const start = i > 0 ? row[j] : q, near = j > 0 ? row[j - 1] : start;
        const skinAt = (y: number): number => {
          let hi = Math.max(start[0], near[0]) + 0.02;
          while (hi > 0.02 && miss(hi, y)[0] > 0) hi -= 0.001;
          let lo = hi; hi += 0.001;
          for (let k = 0; k < 16; k++) { const mid = (lo + hi) / 2; if (miss(mid, y)[0] < 0) lo = mid; else hi = mid; }
          return (lo + hi) / 2;
        };
        const short = (y: number) => miss(skinAt(y), y)[1];
        let best = Infinity, found = false;
        for (const y0 of [near[1], start[1]]) {
          for (let k = -12; k < 12 && !found; k++) {
            let a = y0 + k * 0.001, b = a + 0.001, fa = short(a);
            const fb = short(b);
            if (Math.abs(fa) < best) best = Math.abs(fa);
            if (fa * fb > 0) continue;
            for (let n = 0; n < 18; n++) { const mid = (a + b) / 2, fm = short(mid); if (fa * fm <= 0) b = mid; else { a = mid; fa = fm; } }
            q[1] = (a + b) / 2; q[0] = skinAt(q[1]); found = true;
          }
          if (found) break;
        }
      }
      const p = [q[0] * sx, q[1], EDGE_Z + q[0] * cz], f = (x: number, y: number, z: number) => sdfUpper(Math.abs(x), y, z);
      const g = [f(p[0] + e, p[1], p[2]) - f(p[0] - e, p[1], p[2]), f(p[0], p[1] + e, p[2]) - f(p[0], p[1] - e, p[2]), f(p[0], p[1], p[2] + e) - f(p[0], p[1], p[2] - e)], l = Math.hypot(g[0], g[1], g[2]) || 1;
      for (const side of i === 0 || i === M ? [1] : [1, -1]) {
        const o = ribAt(j, i * side, M);
        for (let c = 0; c < 3; c++) pos[o + c] = (p[c] + (g[c] / l) * EDGE_ROLL[j][1]) * (c === 0 ? side : 1);
      }
    }
  }
  const net = ringNet(pos, EDGE_ROLL.map((c) => c[0]), M, false);
  // The round edge turns in to the skin, and what the skin throws back at it lights it: it is shaded as if it
  // turned in half as far, or the thickness of the cloth would stand on the skin as a black line.
  for (let j = 0; j < EDGE_LIP; j++) for (let i = 0; i < 2 * M; i++) {
    const o = ribAt(j, i, M), up = ribAt(EDGE_LIP, i, M), t = 0.65 * (1 - j / EDGE_LIP);
    const w = [0, 1, 2].map((k) => net.nrm[o + k] + (net.nrm[up + k] - net.nrm[o + k]) * t), l = Math.hypot(w[0], w[1], w[2]);
    for (let k = 0; k < 3; k++) net.nrm[o + k] = w[k] / l;
  }
  return net;
}

/** the end of a sleeve at rest: of the +X arm (m: 1) or of the other (-1) */
function cuffNet(m: number): BandNet {
  const rows = CUFF.length, M = CUFF_N, s = JOINT.shoulder, pos = new Float32Array(rows * 2 * M * 3), { from, to, much } = CUFF_STIFF;
  for (let i = 1 - M; i <= M; i++) {
    const a = (Math.PI * i) / M, w = [0, 1, 2].map((k) => ARM_P[k] * Math.cos(a) + ARM_F[k] * Math.sin(a));
    const axis = CUFF.map(([d]) => { const t = UPPER_ARM + FORE + TOP.cuff - d; return [s[0] + ARM_A[0] * t, s[1] + ARM_A[1] * t, s[2] + ARM_A[2] * t]; });
    // out from the axis of the arm to the skin, as the band spans it round the arm
    const out = CUFF.map(([d, off], j) => {
      const o = axis[j], span = CUFF_SPAN * st(0.002, 0.020, d);
      let lo = 0.005, hi = 0.055;
      for (let k = 0; k < 22; k++) { const r = (lo + hi) / 2; if (sdfUpper(o[0] + w[0] * r, o[1] + w[1] * r, o[2] + w[2] * r, span) < 0) lo = r; else hi = r; }
      return lo + off;
    });
    for (let j = 0; j < rows; j++) {
      // and along it: up to the highest of the straight lines from a row before this one to a row behind it
      let high = out[j];
      if (j > from && j < to) for (let p = from; p < j; p++) for (let q = j + 1; q <= to; q++) high = Math.max(high, out[p] + ((out[q] - out[p]) * (CUFF[j][0] - CUFF[p][0])) / (CUFF[q][0] - CUFF[p][0]));
      const at = ribAt(j, i, M), r = out[j] + (high - out[j]) * much;
      for (let k = 0; k < 3; k++) pos[at + k] = (axis[j][k] + w[k] * r) * (k === 0 ? m : 1);
    }
  }
  const net = ringNet(pos, CUFF.map((c) => c[0]), M, m < 0);
  // The round edge turns in to the skin there, and what the skin throws back at it lights it: it is shaded as if it
  // turned in half as far, or the thickness of the cuff would stand on the hand as a black line.
  for (let j = 0; j < CUFF_LIP; j++) for (let i = 0; i < 2 * M; i++) {
    const o = ribAt(j, i, M), up = ribAt(CUFF_LIP, i, M), t = 0.65 * (1 - j / CUFF_LIP);
    const w = [0, 1, 2].map((k) => net.nrm[o + k] + (net.nrm[up + k] - net.nrm[o + k]) * t), l = Math.hypot(w[0], w[1], w[2]);
    for (let k = 0; k < 3; k++) net.nrm[o + k] = w[k] / l;
  }
  return net;
}

/** over what heights the cloth evens out the loins under it: so far up and down, metres, and with what weight */
const EVEN = [[-0.028, 0.088], [-0.014, 0.242], [0.014, 0.242], [0.028, 0.088]];
/**
 * Let the cloth hang from under the breasts to the band at the hips. Cloth goes evenly over what is short in
 * the loins under it, the rim of the pelvis at the flank above all, which the light would draw as a
 * step there: so it lies where the skin lies in the mean over some 50 mm up and down, and spans the
 * hollow of the waist by a millimetre with that. That begins a little over the fold under the breasts,
 * between which the cloth is stretched: where it comes to lie on the rib cage under them its slope
 * would change by four degrees within 8 mm, at one height all across, and the light would draw a level line there.
 */
function drape({ n, pos, nrm, indices }: NetMesh) {
  const share = new Float32Array(n), sum = new Float32Array(n * 3);
  for (let v = 0, o = 0; v < n; v++, o += 3) {
    const x = Math.abs(pos[o]), y = pos[o + 1], z = pos[o + 2], s = x > SLEEVE_X ? 0 : st(UP.underbust + 0.045, UP.underbust + 0.015, y) * st(TOP.hem, TOP.hem + 0.020, y);
    if (!s) continue;
    // (how much further off the skin the same place is a little higher and lower)
    const here = sdfUpper(x, y, z, TOP.bridge), off = EVEN.reduce((t, [up, w]) => t + w * (sdfUpper(x, y + up, z, TOP.bridge) - here), 0);
    share[v] = s;
    for (let k = 0; k < 3; k++) pos[o + k] -= nrm[o + k] * off * s;
  }
  // the ways out of it: the mean of those of the faces about a place, by their size
  for (let t = 0; t < indices.length; t += 3) {
    if (!share[indices[t]] && !share[indices[t + 1]] && !share[indices[t + 2]]) continue;
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3], u = [0, 1, 2].map((k) => pos[b + k] - pos[a + k]), w = [0, 1, 2].map((k) => pos[c + k] - pos[a + k]);
    const f = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (const o of [a, b, c]) for (let k = 0; k < 3; k++) sum[o + k] += f[k];
  }
  for (let v = 0, o = 0; v < n; v++, o += 3) {
    const l = Math.hypot(sum[o], sum[o + 1], sum[o + 2]);
    if (!share[v] || !l) continue;
    const m = [0, 1, 2].map((k) => nrm[o + k] + (sum[o + k] / l - nrm[o + k]) * share[v]), r = Math.hypot(m[0], m[1], m[2]);
    for (let k = 0; k < 3; k++) nrm[o + k] = m[k] / r;
  }
}

/** lay the creases on a mesh of the top that has none: each place goes out along the way it faces, and turns with the slope of the crease there */
function crease({ n, pos, nrm }: NetMesh) {
  const e = 0.0005;
  for (let v = 0; v < n * 3; v += 3) {
    const x = pos[v], y = pos[v + 1], z = pos[v + 2], d = creased(x, y, z);
    const g = [creased(x + e, y, z) - creased(x - e, y, z), creased(x, y + e, z) - creased(x, y - e, z), creased(x, y, z + e) - creased(x, y, z - e)].map((c) => c / (2 * e));
    const along = g[0] * nrm[v] + g[1] * nrm[v + 1] + g[2] * nrm[v + 2], m = [0, 1, 2].map((k) => nrm[v + k] * (1 + along) - g[k]), l = Math.hypot(m[0], m[1], m[2]);
    for (let k = 0; k < 3; k++) { pos[v + k] += nrm[v + k] * d; nrm[v + k] = m[k] / l; }
  }
}

/** the dress above the hips: the figure a little way out from its skin, cut off a little past where its bands begin (the material cuts it to the line), and its rounded edge and the ends of its sleeves on it */
export function topNet(): TopNet {
  const s = JOINT.shoulder, far = s[0] + ARM_A[0] * (UPPER_ARM + FORE) + 0.06;
  // (the grid begins 2 mm further back than it need: so none of its planes lies along the front of
  // the forearms, where a fold that just touches one would pinch the mesh)
  const body = surfaceNet(smoothTop, {
    box: [0, JOINT.wrist[1] - 0.04, -0.162 - ARCH_TOP, far, TOP.neckTop + 0.008, 0.16], h: 0.005, mirror: true,
    keep: (x, y, z) => topCovers(x, y, z, -0.011) && belowEdge(x, y, z) > TOP.band - 0.008 && pastWrist(x, y, z) < TOP.cuff - TOP.cuffBand + 0.008,
  });
  drape(body);
  crease(body);
  const bands = [edgeNet(), cuffNet(1), cuffNet(-1)];
  let net: NetMesh = body;
  const band = new Float32Array((body.n + bands.reduce((t, b) => t + b.n, 0)) * 2);
  for (let v = 0; v < body.n; v++) { band[v * 2] = -1; band[v * 2 + 1] = belowEdge(body.pos[v * 3], body.pos[v * 3 + 1], body.pos[v * 3 + 2]); }
  for (const b of bands) { band.set(b.band, net.n * 2); net = join(net, b); }
  return { ...net, body: { n: body.n, count: body.indices.length }, edge: { n: bands[0].n }, band };
}

/**
 * How open each place of the dress is to the room, 0.3..1: less in the armpit, under
 * the bust, inside the elbow. From how much room there is over the cloth a finger's breadth,
 * a hand's breadth and a span out. (The head is left out: how far it is is known only close by it,
 * further off it is told as nearer than it is.)
 */
function openness(net: NetMesh): Float32Array {
  const out = new Float32Array(net.n), reach = [0.012, 0.035, 0.08], share = [0.3, 0.35, 0.35];
  const room = (x: number, y: number, z: number) => smoothTop(Math.abs(x), y, z, false) - creased(x, y, z);
  for (let v = 0; v < net.n; v++) {
    const x = net.pos[v * 3], y = net.pos[v * 3 + 1], z = net.pos[v * 3 + 2];
    let o = 0;
    for (let k = 0; k < 3; k++) {
      const d = reach[k];
      o += share[k] * Math.min(1, Math.max(0, room(x + net.nrm[v * 3] * d, y + net.nrm[v * 3 + 1] * d, z + net.nrm[v * 3 + 2] * d) / d));
    }
    // (down in a crease the cloth on either side stands in the light: from the top of a fold to its bottom, 2.4 mm lower, half of what it has over the least goes)
    out[v] = 0.3 + 0.7 * o * (0.45 + 0.55 * st(-0.0012, 0.0012, creased(x, y, z)));
  }
  return out;
}

/** the dress above the hips with the bones it follows, and with how open it is to the light from place to place */
export function makeTop(): { net: TopNet & { bones: NonNullable<NetMesh['bones']> }; open: Float32Array } {
  const net = topNet();
  return { net: { ...net, ...withBones(net) }, open: openness(net) };
}
