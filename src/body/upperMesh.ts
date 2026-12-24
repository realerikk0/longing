// The meshes of the figure above the waist: the skin that shows, and the knitted top over the rest.
//
// The top is a fitted one with long sleeves and a wide round neck. While it is worn, what it
// covers is not drawn as skin at all: the skin is the head, the neck and the chest inside the
// neckline, and the hands from the cuffs on. The skin under it (underNet) is drawn when it is
// taken off.

import { H, UP } from './figure';
import { handMesh } from './handModel';
import { NECK_JOIN, headMesh, upNeck } from './headModel';
import { HEAD } from './headShape';
import { made } from './prebuilt';
import { type NetMesh, surfaceNet } from './surfaceNets';
import { Skeleton } from './skeleton';
import { ARM_BONES, Skinned, UB, UpperRig, withBones } from './upperBody';
import { ARM_A, ARM_F, ARM_P, FORE, JOIN0, JOINT, LEN, UPPER_ARM, collar, ease, sdfUpper } from './upperShape';

/** from 0 where x is a to 1 where it is b, level at both ends */
const st = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export const TOP = {
  /** how far off the skin the cloth lies, metres */
  thick: 0.0024,
  /** how much more widely the cloth spans what is hollow than the skin does (see sdfUpper) */
  bridge: 0.018,
  /**
   * The neck opening: the cloth that lies in a bowl about the neck is cut away. The bowl is `half`
   * wide to either side at its rim, and open above. How high the rim lies and how deep the bowl
   * is differ before the shoulders and behind them, and go over into each other between the two
   * depths `turn`: in front it goes down to 27 mm under the pit of the throat, so that the
   * collarbones show, behind to 33 mm under the seventh vertebra.
   */
  neck: { half: 0.084, front: [UP.suprasternale + 0.040 * LEN, 0.066 * LEN], back: [UP.suprasternale + 0.048 * LEN, 0.022 * LEN], turn: [0.010, -0.050] },
  /** above this nothing is the top's */
  neckTop: UP.suprasternale + 0.070 * LEN,
  /** how far past the wrist the sleeves reach (short of it: negative) */
  cuff: -0.001,
  /** where the hem is: inside the waistband of the skirt, a little over its seam (Y_WAIST of sim/skirt.ts) */
  hem: H.abdomen - 0.007,
  /** how wide the ribbing is at the neck and at the cuffs */
  band: 0.0145, cuffBand: 0.042,
};

/** at rest, what lies further out than this is arm, whatever its height */
export const SLEEVE_X = 0.26;

/** how far along the arm, past the wrist, a point at rest lies (before it: negative) */
export function pastWrist(x: number, y: number, z: number): number {
  const w = JOINT.wrist;
  return (Math.abs(x) - w[0]) * ARM_A[0] + (y - w[1]) * ARM_A[1] + (z - w[2]) * ARM_A[2];
}
/** how far outside the neck opening a point at rest lies, metres (inside: negative) */
export function outsideNeck(x: number, y: number, z: number): number {
  const n = TOP.neck, t = st(n.turn[0], n.turn[1], z);
  const rim = n.front[0] + (n.back[0] - n.front[0]) * t, deep = n.front[1] + (n.back[1] - n.front[1]) * t;
  const u = x / n.half, v = Math.max(0, rim - y) / deep, g = Math.hypot(u, v);
  return g < 0.05 ? -n.half : ((g - 1) * g) / Math.hypot(u / n.half, v / deep);
}
/** whether the top covers a point of the figure at rest; `in_`: only what lies this far inside its edges */
export function topCovers(x: number, y: number, z: number, in_ = 0): boolean {
  // (below the hem there are only the sleeves, far out from the hips)
  return y < TOP.neckTop && (y > TOP.hem + in_ || Math.abs(x) > SLEEVE_X) && outsideNeck(x, y, z) > in_ && pastWrist(x, y, z) < TOP.cuff - in_;
}

/** noise that is smooth and the same at every start, -1..1 */
function wander(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j;
  const h = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  const u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return 2 * ((h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v) - 1;
}

/**
 * The folds the top is drawn into from the armpit while the arm hangs: which way each runs (radians
 * up from straight toward the middle), how it bends (1/m), how long it is and how high, metres;
 * in front of the body or behind it.
 */
const FOLDS = [
  { way: -0.42, bend: 3.0, long: 0.075, high: 0.0020, front: true },
  { way: 0.62, bend: -4.0, long: 0.055, high: 0.0013, front: true },
  { way: -0.75, bend: 3.0, long: 0.070, high: 0.0009, front: false },
];

/**
 * The creases of the two sleeves. A knit that fits lies smooth on an arm but for two or three soft
 * folds in the crook of the elbow, which is a little bent, and as many above the cuff, onto which the
 * sleeve slides down. Each of them goes part of the way round, no two are alike, and the arms have
 * their own: the first list is the +X one's.
 *
 * at: along the arm from the shoulder, metres; round: where the middle of the fold lies round the arm,
 * radians (0 outward, 1.57 in front, 3.14 toward the body); slant and sag: how far it runs down the arm
 * for a radian away from there, and for the square of that, metres; half: half its width, metres;
 * reach: how far round it goes to either side before it is lost, radians; high: metres.
 */
const CREASES: { at: number; round: number; slant: number; sag: number; half: number; reach: number; high: number }[][] = [[
  { at: 0.2420, round: 1.30, slant: 0.0075, sag: -0.0015, half: 0.0080, reach: 0.80, high: 0.0014 },
  { at: 0.2640, round: 1.70, slant: -0.0035, sag: 0.0020, half: 0.0088, reach: 1.05, high: 0.0023 },
  { at: 0.2900, round: 1.15, slant: -0.0115, sag: 0.0010, half: 0.0095, reach: 0.70, high: 0.0013 },
  { at: 0.3720, round: 0.50, slant: 0.0170, sag: 0, half: 0.0125, reach: 0.85, high: 0.0009 },
  { at: 0.4240, round: 2.30, slant: -0.0085, sag: 0.0015, half: 0.0090, reach: 1.00, high: 0.0016 },
  { at: 0.4410, round: 0.35, slant: 0.0065, sag: -0.0010, half: 0.0075, reach: 1.10, high: 0.0017 },
], [
  { at: 0.2540, round: 1.55, slant: -0.0070, sag: 0.0015, half: 0.0085, reach: 0.95, high: 0.0021 },
  { at: 0.2800, round: 1.95, slant: 0.0090, sag: 0.0010, half: 0.0100, reach: 0.75, high: 0.0015 },
  { at: 0.3450, round: 0.90, slant: -0.0150, sag: 0, half: 0.0125, reach: 0.70, high: 0.0009 },
  { at: 0.4130, round: 1.05, slant: 0.0095, sag: 0, half: 0.0100, reach: 0.80, high: 0.0013 },
  { at: 0.4370, round: 2.60, slant: -0.0065, sag: 0.0010, half: 0.0080, reach: 1.15, high: 0.0018 },
  { at: 0.4440, round: -0.90, slant: 0.0045, sag: 0, half: 0.0075, reach: 0.90, high: 0.0013 },
]];
/** the gathers over the waistband: how many of them go round the waist, and how high the highest stand, metres */
const GATHERS = { round: 25, high: 0.0024 };

/** where on a sleeve a place at rest is: along the arm from the shoulder; round it, from outward (0) toward the front (asked for only where the sleeve is loose); how much of the place is sleeve; how loose the sleeve is there: not at all where it is sewn to the cuff */
function onSleeve(x: number, y: number, z: number): { ta: number; round: number; loose: number; arm: number } {
  const s = JOINT.shoulder, ax = Math.abs(x) - s[0], ay = y - s[1], az = z - s[2], ta = ax * ARM_A[0] + ay * ARM_A[1], out = ax * ARM_P[0] + ay * ARM_P[1];
  const on = st(0.055, 0.125, ta), arm = on > 0 ? on * st(0.090, 0.062, Math.hypot(out, az)) : 0;
  const loose = arm > 0 ? arm * st(TOP.cuffBand + 0.001, TOP.cuffBand + 0.015, UPPER_ARM + FORE + TOP.cuff - ta) : 0;
  return { ta, round: loose > 0 ? Math.atan2(az, out) : 0, arm, loose };
}
/** over the waistband: from the height at which the cloth comes out of it up to the narrowest of the waist, where it lies close again */
const overBand = (y: number): number => st(0.027, 0.060, y - TOP.hem) * st(H.waist + 0.005, TOP.hem + 0.072, y);

/**
 * How much further out than the cloth on the skin the top hangs at a place at rest, but for its
 * creases: it is worn easy, not painted on. It hangs over the waistband it is tucked into by a few
 * millimetres, evenly all round, and keeps one of them at the waist, which it fits; it is drawn into a
 * fold or two from the armpit, and is a little wider on the forearm than on the upper arm. Over the
 * shoulders it lies close.
 */
function hangs(x: number, y: number, z: number): number {
  const { ta, arm, loose } = onSleeve(x, y, z);
  let d = loose > 0 ? (0.0011 + 0.0012 * st(0.6 * UPPER_ARM, UPPER_ARM + 0.02, ta)) * loose : 0;
  const trunk = 1 - arm;
  if (trunk > 0) {
    let t = 0.0040 * overBand(y) + 0.0012 * st(H.waist - 0.040, H.waist, y) * st(UP.underbust + 0.035, H.waist + 0.030, y);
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
 * The creases of the top at a place at rest, metres: those of the sleeves (x tells which arm), and
 * over the waistband fine upright gathers, each of its own height, breadth and length, that are lost
 * within a hand's breadth above it. (They are laid on the mesh once it is made: see topNet.)
 */
function creased(x: number, y: number, z: number): number {
  let d = 0;
  const { ta, round, arm, loose } = onSleeve(x, y, z), side = x < 0 ? 1 : 0;
  if (loose > 0) {
    const low = st(0.6 * UPPER_ARM, UPPER_ARM + 0.02, ta);
    let a = (0.0006 + 0.0005 * low) * wander(ta * 15 + 1.3 * Math.sin(round) + 6.3 * side, 3 + 1.2 * Math.cos(round));
    for (const f of CREASES[side]) {
      const r = Math.atan2(Math.sin(round - f.round), Math.cos(round - f.round)), o = (ta - f.at - f.slant * r - f.sag * r * r) / f.half;
      // (a fold hangs a little over: below it, toward the hand, the cloth goes in)
      if (o * o < 16) a += f.high * Math.exp(-(r * r) / (f.reach * f.reach)) * (Math.exp(-o * o) - 0.30 * Math.exp(-(o - 1.7) * (o - 1.7)));
    }
    d += a * loose;
  }
  const over = (1 - arm) * overBand(y);
  if (over > 0) {
    const N = GATHERS.round, up = y - TOP.hem - 0.028, k = ((Math.atan2(x, z + 0.01) + Math.PI) / (2 * Math.PI)) * N;
    let g = 0;
    for (let i = Math.floor(k) - 2; i <= Math.floor(k) + 2; i++) {
      const c = ((i % N) + N) % N, long = 0.030 + 0.050 * pick(c, 1), o = (k - i - 0.5 - 0.6 * (pick(c, 2) - 0.5) - (pick(c, 3) - 0.5) * (up / 0.05)) / (0.26 + 0.16 * pick(c, 4));
      g += (0.35 + 0.65 * pick(c, 5)) * Math.exp(-o * o) * st(long, 0.25 * long, up);
    }
    d += GATHERS.high * g * over;
  }
  return d;
}
/** how much further out than the cloth on the skin the top hangs at a place at rest, its creases with it */
export const topLoose = (x: number, y: number, z: number): number => hangs(x, y, z) + creased(x, y, z);

/**
 * How far the cloth hangs before the skin in the hollow under the outer half of the collarbone,
 * between the shoulder and the breast: from the one to the other it goes straight, or nearly.
 */
function hung(x: number, y: number, z: number): number {
  const wide = 0.028 - 0.0105 * st(0.070, 0.105, x), q = (y - UP.acromion + 0.010 + 0.35 * (x - 0.060)) / wide;
  return Math.abs(q) > 2.5 || z < 0 ? 0 : 0.0045 * Math.exp(-q * q) * st(0.045, 0.075, x) * st(0.160, 0.115, x) * st(0, 0.025, z);
}

/** how widely the ribbing of a cuff spans what is hollow under it, metres: from 20 mm before its edge on less and less, for the edge closes on the wrist, and to span there would lift it off by what the root of the thumb adds */
const CUFF_SPAN = 0.006;
/** the outside of the top at rest (x >= 0), its collar, its cuffs and its creases not counted; `head`: how far off that is, or as if there were none */
function smoothTop(x: number, y: number, z: number, head = true): number {
  /** how far from the edge of the cuff (on the trunk: far) */
  const end = x > SLEEVE_X ? TOP.cuff - pastWrist(x, y, z) : 1;
  // (only the hollows below the shoulders are spanned, the fold of the armpit and what lies under the
  // breasts. Over the shoulders and round the neck the cloth lies on the skin)
  const span = TOP.bridge * st(UP.acromion - 0.020, UP.acromion - 0.075, y);
  const bridge = span + (CUFF_SPAN - span) * st(TOP.cuffBand + 0.020, TOP.cuffBand, end);
  // (the collar goes with the skin; further out the collarbones show through the cloth, but less)
  const neck = outsideNeck(x, y, z), bones = 0.55 * st(TOP.band, TOP.band + 0.025, neck) * collar(x, y, z);
  // (toward the collar and the cuffs it comes down onto the foot of those)
  const thick = TOP.thick - 0.0011 * st(0.007, 0, Math.min(neck - TOP.band, end - TOP.cuffBand));
  return sdfUpper(x, y, z, bridge, true, head) + bones - thick - hung(x, y, z) * st(TOP.band, TOP.band + 0.030, neck) - hangs(x, y, z);
}
/** the outside of the top at rest, its collar and its cuffs not counted: the same on both sides but for the creases */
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

/** the cells of the mesh of the neck and the chest; of what the top covers */
export const CELL = { chest: 0.003, under: 0.004 };
/** from the edge of the sleeve on, the hand goes over from the forearm of upperShape.ts into its own form on this way */
const HAND_JOIN = 0.014;

/** how far up the neck a place on the figure is (headModel.ts) */
const upAt = (y: number, z: number) => upNeck((y - HEAD.y0) / HEAD.s, (z - HEAD.z0) / HEAD.s);

/** draws the end of a mesh onto the skin of upperShape.ts: `share` says how much of each of its vertices (1: it lies on it) */
function drawOn(net: NetMesh, share: (v: number) => number): NetMesh {
  const { n, pos, nrm } = net, e = 0.0008, f = (x: number, y: number, z: number) => sdfUpper(Math.abs(x), y, z);
  for (let v = 0; v < n; v++) {
    const w = share(v), o = v * 3;
    if (w <= 0) continue;
    const p = [pos[o], pos[o + 1], pos[o + 2]], d = f(p[0], p[1], p[2]);
    const g = [f(p[0] + e, p[1], p[2]) - f(p[0] - e, p[1], p[2]), f(p[0], p[1] + e, p[2]) - f(p[0], p[1] - e, p[2]), f(p[0], p[1], p[2] + e) - f(p[0], p[1], p[2] - e)], l = Math.hypot(g[0], g[1], g[2]) || 1;
    let m = 0;
    for (let k = 0; k < 3; k++) { pos[o + k] = p[k] - (g[k] / l) * d * w; nrm[o + k] += (g[k] / l - nrm[o + k]) * w; m += nrm[o + k] ** 2; }
    for (let k = 0; k < 3; k++) nrm[o + k] /= Math.sqrt(m) || 1;
  }
  return net;
}

/** the head (headModel.ts) on the figure. Toward its lower end it is drawn onto the neck as upperShape.ts has it, whatever the figure's build. */
function headNet(): NetMesh {
  const { n, pos, nrm, indices } = headMesh(), up = new Float32Array(n);
  for (let v = 0; v < n; v++) {
    const o = v * 3;
    up[v] = upNeck(pos[o + 1], pos[o + 2]);
    pos[o] *= HEAD.s; pos[o + 1] = HEAD.y0 + pos[o + 1] * HEAD.s; pos[o + 2] = HEAD.z0 + pos[o + 2] * HEAD.s;
  }
  return drawOn({ n, pos, nrm, indices }, (v) => 1 - st(NECK_JOIN[0], NECK_JOIN[1] + 0.004, up[v]));
}

/** the hands with what the shader is told of each of their vertices (handModel.ts, HandMesh.place) */
export interface HandNet extends NetMesh { place: Float32Array }
/** the two hands (handModel.ts). Up the arm from the edge of the sleeve they are drawn onto the forearm as upperShape.ts has it. */
function handNet(): HandNet {
  const { n, pos, nrm, indices, bones, place } = handMesh(), past = Float32Array.from({ length: n }, (_, v) => pastWrist(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]));
  return { ...drawOn({ n, pos: pos.slice(), nrm: nrm.slice(), indices, bones }, (v) => 1 - st(TOP.cuff, TOP.cuff + HAND_JOIN, past[v])), place };
}

/** the skin that shows, in three meshes: the head; the neck and the chest down into the neckline; the two hands */
export function skinPart(which: 'head' | 'chest'): NetMesh;
export function skinPart(which: 'hands'): HandNet;
export function skinPart(which: 'head' | 'chest' | 'hands'): NetMesh {
  if (which === 'head') return headNet();
  if (which === 'hands') return handNet();
  // (it laps over the lower end of the head by a cell)
  const n = TOP.neck, x1 = n.half + 0.04, y0 = n.front[0] - n.front[1] - 0.03, ends = NECK_JOIN[0] + CELL.chest;
  return surfaceNet((x, y, z) => sdfUpper(x, y, z), {
    box: [0, y0, -0.14, x1, HEAD.at([0, 0.045, 0])[1], 0.14], h: CELL.chest, mirror: true,
    keep: (x, y, z) => upAt(y, z) < ends && !topCovers(x, y, z, UNDER),
  });
}
/**
 * The skin that shows: head, neck and chest down into the neckline, and the two hands. The head comes first:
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
 * The skin the top covers: the trunk from the seam above the waist to the neckline, and the
 * arms to the cuffs. It laps over the skin that always shows by a cell; at the waist the
 * shader cuts both meshes along the seam (skinMaterial.ts).
 */
export function underNet(): NetMesh {
  const s = JOINT.shoulder, far = s[0] + ARM_A[0] * (UPPER_ARM + FORE) + 0.06;
  return surfaceNet((x, y, z) => sdfUpper(x, y, z), {
    box: [0, JOINT.wrist[1] - 0.04, -0.16, far, TOP.neckTop + 0.008, 0.16], h: CELL.under, mirror: true,
    keep: (x, y, z) => (y > WAIST_SEAM - 2 * CELL.under || Math.abs(x) > SLEEVE_X) && topCovers(x, y, z, UNDER - CELL.under),
  });
}

/**
 * The collar across: how far out from the edge of the neck opening (as a share of TOP.band), and how
 * far off the skin (metres). A band of ribbing, doubled: its edge is round and lies on the skin all the
 * way about the neck, and at its foot it dips under the edge of the body of the top, which is sewn to it.
 */
const COLLAR = [
  [0, -0.0005], [0, 0.0008], [0.03, 0.0019], [0.10, 0.0027], [0.24, 0.0031], [0.46, 0.0032], [0.70, 0.0031], [0.88, 0.0027], [0.97, 0.0020], [1.10, 0.0012],
];
/** its columns on one side, from the middle in front to the middle behind, and how far apart its ribs are, metres */
const COLLAR_N = 100, COLLAR_RIB = 0.0026;
/** the upright line the columns stand about */
const COLLAR_Z = -0.020;
/**
 * A cuff along the arm: how far from its edge, and how far off the skin, metres. It is a band of
 * ribbing as the collar is, 42 mm wide, and closes on the wrist: its edge is a round lip of 1.5 mm that
 * lies on the skin, where the ribbing is drawn together most; further up it is 2.3 mm thick, and its
 * foot dips under the end of the sleeve.
 */
const CUFF = [
  [-0.0001, -0.0005], [-0.0003, 0.0002], [0, 0.0007], [0.0009, 0.0012], [0.0024, 0.0015], [0.0055, 0.0016], [0.0110, 0.0018], [0.0170, 0.0020], [0.0230, 0.0022],
  [0.0290, 0.0023], [0.0345, 0.0024], [0.0385, 0.0025], [0.0405, 0.0022], [0.0420, 0.0016], [0.0440, 0.0009],
];
/** its columns on one side, from the outer side of the arm round to the inner, and how far apart its ribs are, metres; so many of its rows are the round edge */
const CUFF_N = 36, CUFF_RIB = 0.0021, CUFF_LIP = 5;
/**
 * Its ribs run along the arm and are stiff that way: from the row at the edge to the one at the foot they go
 * so much of the way straight over what is hollow under them. Above the knob of the ulna, on which the edge
 * lies, the forearm is 2.3 mm thinner within 15 mm; a cuff that went in there would stand out at its edge like a bell.
 */
const CUFF_STIFF = { from: CUFF_LIP - 1, to: 11, much: 0.85 };

/** a mesh, and per vertex how far from the edge of its band of ribbing it lies, metres, and the ribs counted from its first column: -1 and 0 where it is no band */
type BandNet = NetMesh & { band: Float32Array };

/** the top's mesh: its body with the sleeves first, then its collar, then its two cuffs */
export interface TopNet extends BandNet {
  /** so many of the vertices and of the indices are the body's, and so many vertices the collar's */
  body: { n: number; count: number };
  collar: { n: number };
}

/**
 * A band of ribbing that closes on itself, from where its vertices are: row by row from its edge to
 * its foot, `from[j]` how far row j is from the edge, 2 M columns to a row, the first of them where
 * `at` says 0 is; -1 is the one before it, and M lies opposite. Its ribs are counted from the first
 * column both ways, a whole number of them to the one opposite, so that they meet there.
 */
function ribbing(pos: Float32Array, from: number[], M: number, rib: number, inward: boolean): BandNet {
  const rows = from.length, cols = 2 * M, n = rows * cols, nrm = new Float32Array(n * 3), band = new Float32Array(n * 2), mid = rows >> 1, run = [0], I: number[] = [];
  const at = (j: number, i: number) => ribAt(j, i, M);
  for (let i = 1; i <= M; i++) { const a = at(mid, i), b = at(mid, i - 1); run.push(run[i - 1] + Math.hypot(pos[a] - pos[b], pos[a + 1] - pos[b + 1], pos[a + 2] - pos[b + 2])); }
  const ribs = Math.round(run[M] / rib) / run[M];
  for (let j = 0; j < rows; j++) for (let i = 1 - M; i <= M; i++) { const o = (at(j, i) / 3) * 2; band[o] = Math.max(0, from[j]); band[o + 1] = run[Math.abs(i)] * ribs; }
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

/** the collar at rest, row by row on the skin */
function collarNet(): BandNet {
  const rows = COLLAR.length, M = COLLAR_N, e = 0.0004, pos = new Float32Array(rows * 2 * M * 3);
  // one side: in the upright plane at an angle about the neck, the place on the skin that lies so far
  // outside the opening (two unknowns: how far out and how high; from the place before, by Newton's way)
  const row = COLLAR.map(() => [0, 0]);
  for (let i = 0; i <= M; i++) {
    const phi = (Math.PI * i) / M, sx = i === 0 || i === M ? 0 : Math.sin(phi), cz = Math.cos(phi);
    for (let j = 0; j < rows; j++) {
      const want = COLLAR[j][0] * TOP.band, q = row[j];
      const miss = (r: number, y: number) => [sdfUpper(r * sx, y, COLLAR_Z + r * cz), outsideNeck(r * sx, y, COLLAR_Z + r * cz) - want];
      if (i === 0 && j === 0) {
        q[1] = TOP.neck.front[0] - TOP.neck.front[1];
        for (q[0] = 0.12; miss(q[0], q[1])[0] > 0 && q[0] > 0; q[0] -= 0.0005);
      } else if (i === 0) { q[0] = row[j - 1][0]; q[1] = row[j - 1][1]; }
      for (let it = 0; it < 6; it++) {
        const m = miss(q[0], q[1]), a = miss(q[0] + e, q[1]), b = miss(q[0], q[1] + e);
        const A = (a[0] - m[0]) / e, B = (b[0] - m[0]) / e, C = (a[1] - m[1]) / e, D = (b[1] - m[1]) / e, det = A * D - B * C;
        if (Math.abs(m[0]) + Math.abs(m[1]) < 2e-5 || Math.abs(det) < 1e-6) break;
        const dr = (m[0] * D - m[1] * B) / det, dy = (m[1] * A - m[0] * C) / det, far = Math.min(1, 0.006 / Math.hypot(dr, dy));
        q[0] -= dr * far; q[1] -= dy * far;
      }
      const p = [q[0] * sx, q[1], COLLAR_Z + q[0] * cz], f = (x: number, y: number, z: number) => sdfUpper(Math.abs(x), y, z);
      const g = [f(p[0] + e, p[1], p[2]) - f(p[0] - e, p[1], p[2]), f(p[0], p[1] + e, p[2]) - f(p[0], p[1] - e, p[2]), f(p[0], p[1], p[2] + e) - f(p[0], p[1], p[2] - e)], l = Math.hypot(g[0], g[1], g[2]) || 1;
      for (const side of i === 0 || i === M ? [1] : [1, -1]) {
        const o = ribAt(j, i * side, M);
        for (let c = 0; c < 3; c++) pos[o + c] = (p[c] + (g[c] / l) * COLLAR[j][1]) * (c === 0 ? side : 1);
      }
    }
  }
  return ribbing(pos, COLLAR.map((c) => c[0] * TOP.band), M, COLLAR_RIB, false);
}

/** a cuff at rest: of the +X arm (m: 1) or of the other (-1) */
function cuffNet(m: number): BandNet {
  const rows = CUFF.length, M = CUFF_N, s = JOINT.shoulder, pos = new Float32Array(rows * 2 * M * 3), { from, to, much } = CUFF_STIFF;
  for (let i = 1 - M; i <= M; i++) {
    const a = (Math.PI * i) / M, w = [0, 1, 2].map((k) => ARM_P[k] * Math.cos(a) + ARM_F[k] * Math.sin(a));
    const axis = CUFF.map(([d]) => { const t = UPPER_ARM + FORE + TOP.cuff - d; return [s[0] + ARM_A[0] * t, s[1] + ARM_A[1] * t, s[2] + ARM_A[2] * t]; });
    // out from the axis of the arm to the skin, as the ribbing spans it round the arm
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
  const net = ribbing(pos, CUFF.map((c) => c[0]), M, CUFF_RIB, m < 0);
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
 * Let the cloth hang from under the breasts to the waistband. A knit goes evenly over what is short in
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

/** the top: the figure a little way out from its skin, cut off a little past the seams of its bands (the material cuts it to the line), and its collar and cuffs on it */
export function topNet(): TopNet {
  const s = JOINT.shoulder, far = s[0] + ARM_A[0] * (UPPER_ARM + FORE) + 0.06;
  // (the grid begins 2 mm further back than it need: so none of its planes lies along the front of
  // the forearms, where a fold that just touches one would pinch the mesh)
  const body = surfaceNet(smoothTop, {
    box: [0, JOINT.wrist[1] - 0.04, -0.162, far, TOP.neckTop + 0.008, 0.16], h: 0.005, mirror: true,
    keep: (x, y, z) => topCovers(x, y, z, -0.011) && outsideNeck(x, y, z) > TOP.band - 0.008 && pastWrist(x, y, z) < TOP.cuff - TOP.cuffBand + 0.008,
  });
  drape(body);
  crease(body);
  const bands = [collarNet(), cuffNet(1), cuffNet(-1)];
  let net: NetMesh = body;
  const band = new Float32Array((body.n + bands.reduce((t, b) => t + b.n, 0)) * 2);
  for (let v = 0; v < body.n; v++) band[v * 2] = -1;
  for (const b of bands) { band.set(b.band, net.n * 2); net = join(net, b); }
  return { ...net, body: { n: body.n, count: body.indices.length }, collar: { n: bands[0].n }, band };
}

/**
 * How open each place of the top is to the room, 0.3..1: less in the armpit, under
 * the bust, inside the elbow. From how much room there is over the cloth a finger's breadth,
 * a hand's breadth and a span out. (The head is left out: how far it is is known only close by it,
 * further off it is told as nearer than it is. The collar under the chin alone has it within a span,
 * and is told a little too open for that.)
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
    out[v] = 0.3 + 0.7 * o;
  }
  return out;
}

/** from one rib of the knit to the next, metres */
export const RIB = 0.0042;
/** the front of the top is sewn to its back along the flank, from the armpit down: at this depth */
export const SIDE_SEAM = -0.010;
/** where the sleeve is set in: x at the tip of the shoulder, and at the armpit in front and behind */
export const ARMHOLE = { top: 0.157, front: 0.141, back: 0.148, y0: UP.axilla + 0.012, y1: UP.acromion + 0.006 };
/** how far out on the sleeve a place at rest (x >= 0) is from the seam it is set in with (on the body: negative) */
export function onSleeveSide(x: number, y: number, z: number): number {
  const s = ARMHOLE, h = (y - s.y0) / (s.y1 - s.y0), low = s.front + (s.back - s.front) * st(-0.01, 0.045, -z);
  return x - (h > 0 ? low + (s.top - low) * h - 0.022 * h * Math.max(0, 1 - h) : low - 0.42 * (y - s.y0));
}
/**
 * How the ribs lie on the body of the top. Seen from before and from behind they run straight up, one RIB
 * apart. Where the figure turns to the side there would be ever more cloth between two of them, 9 mm at the
 * side of the breasts: there they lie nearer together along the cloth, and there are more of them. The piece
 * is knitted with one number of ribs from the hem to the armpit, so many from the middle to the seam in the
 * flank (`front`, `back`), and is stretched over the breasts and the hips and drawn in at the waist. But it
 * gives no more than by half and draws in to no less than a RIB: they lie `least` to `most` apart along the
 * cloth, and those that are too many for that at a height end in the seam, as they do in cloth that is cut.
 * Over the shoulders, from the lower of the two heights `up` to the upper, they go straight up again.
 * (`every`: from one height to the next they are counted at, and `even` so many heights up and down it changes evenly.)
 */
const RIBS = { front: 43.5, back: 37.5, least: 0.0043, most: 0.0063, up: [UP.axilla + 0.012, UP.axilla + 0.052], every: 0.005, even: 9 };

/**
 * For the count of the ribs, four numbers a vertex, by where the cloth lies while the arms hang: which
 * rib of the front it is on, counted from the middle (on her right side the other way, less than nothing);
 * how far it is from the axis of the upper arm outward, and how far toward the front, metres; and which rib of the back.
 */
function hanging(net: TopNet & { bones: NonNullable<NetMesh['bones']> }): Float32Array {
  const sk = new Skinned(net), rig = new UpperRig(new Skeleton()), out = new Float32Array(net.n * 4), s = JOINT.shoulder, { rest, pos } = sk, { R, T } = rig, I = net.indices;
  sk.skin(rig, true);
  // Each height is gone round on the cloth, from the middle in front and from the middle behind, to the flank and on past
  // it: from one place where an edge of the mesh crosses it to the next, along the triangles. (By the angle about the figure
  // the places cannot be told apart in the pit of the arm: there the way turns back before it comes to the seam of the sleeve.)
  // (Under its hem the top is not drawn.)
  const lo = TOP.hem - 0.002;
  // (A triangle on the flank has corners before it and behind it, 8 mm from it at the most.)
  const PAST = 0.012;
  /** a place: x and z of it at rest, and where it lies while the arms hang */
  type Place = [number, number, number, number, number];
  const rows = Array.from({ length: Math.ceil((RIBS.up[1] - lo) / RIBS.every) + 1 }, () => ({ at: [] as Place[], next: [] as number[][], known: new Map<number, number>() }));
  for (let t = 0; t < net.body.count; t += 3) {
    const a = I[t] * 3;
    if (rest[a] < -0.005 || onSleeveSide(rest[a], rest[a + 1], rest[a + 2]) > 0.012) continue;
    const v = [I[t], I[t + 1], I[t + 2]], y = v.map((k) => rest[k * 3 + 1]);
    for (let j = Math.max(0, Math.ceil((Math.min(...y) - lo) / RIBS.every)); j < rows.length && lo + j * RIBS.every <= Math.max(...y); j++) {
      const row = rows[j], h = lo + j * RIBS.every, ends: number[] = [];
      for (let e = 0; e < 3; e++) {
        const p = Math.min(v[e], v[(e + 1) % 3]), q = Math.max(v[e], v[(e + 1) % 3]), key = p * net.n + q;
        if (rest[p * 3 + 1] < h === rest[q * 3 + 1] < h) continue;
        const u = (h - rest[p * 3 + 1]) / (rest[q * 3 + 1] - rest[p * 3 + 1]), at = (A: Float32Array, k: number) => A[p * 3 + k] + (A[q * 3 + k] - A[p * 3 + k]) * u;
        if (at(rest, 0) < 0) continue;
        if (!row.known.has(key)) { row.known.set(key, row.at.length); row.at.push([at(rest, 0), at(rest, 2), at(pos, 0), at(pos, 1), at(pos, 2)]); row.next.push([]); }
        ends.push(row.known.get(key)!);
      }
      if (ends.length === 2) { row.next[ends[0]].push(ends[1]); row.next[ends[1]].push(ends[0]); }
    }
  }
  /** the places of a height in the order they follow each other, from the middle in front (1) or behind (-1) to `PAST` the flank */
  const round = ({ at, next }: (typeof rows)[number], dir: number): Place[] => {
    let here = -1, last = -1;
    at.forEach((p, i) => { if (dir * (p[1] - SIDE_SEAM) > 0 && next[i].length === 1 && (here < 0 || p[0] < at[here][0])) here = i; });
    if (here < 0) return [];
    // (from the middle itself on)
    const way: Place[] = [[0, at[here][1], 0, at[here][3], at[here][4]]];
    while (here >= 0 && way.length <= at.length && dir * (at[here][1] - SIDE_SEAM) > -PAST) { const on = next[here].find((k) => k !== last) ?? -1; way.push(at[here]); last = here; here = on; }
    return way;
  };
  // the ribs from the middle on to each of a row of places
  const count = (row: Place[], wide: number): number[] => {
    let c = 0;
    return row.map((p, i) => {
      const o = row[Math.max(0, i - 1)], way = Math.hypot(p[2] - o[2], p[3] - o[3], p[4] - o[4]), across = Math.abs(p[2] - o[2]), least = (way * RIB) / wide;
      // (whichever of the two is more, without a corner)
      return (c += (0.5 * (across + least + Math.hypot(across - least, 0.06 * way))) / RIB);
    });
  };
  /** which rib a place is on at each height, for so many of them from the middle to the seam in the flank */
  const counted = (dir: number, ribs: number) => {
    let last = RIBS.most;
    const ways = rows.map((row) => round(row, dir)), wide = ways.map((way) => {
      const flank = way.findIndex((p) => dir * (p[1] - SIDE_SEAM) < 0);
      // (above the armpit there is no flank: there they lie as far apart as they do under it)
      if (flank < 0) return last;
      let near = RIBS.least, far = RIBS.most;
      for (let k = 0; k < 10; k++) { const m = (near + far) / 2, c = count(way.slice(0, flank), m); if (c[c.length - 1] > ribs) near = m; else far = m; }
      return (last = far);
    });
    return ways.map((way, j) => {
      let t = 0, w = 0;
      for (let k = -RIBS.even; k <= RIBS.even; k++) { const u = RIBS.even + 1 - Math.abs(k); t += u * wide[Math.min(wide.length - 1, Math.max(0, j + k))]; w += u; }
      return { way, c: count(way, t / w) };
    });
  };
  const table = [counted(1, RIBS.front), counted(-1, RIBS.back)];
  /** the count of the nearest place of a height, and the square of how far off that is */
  const read = ({ way, c }: (typeof table)[number][number], x: number, z: number): number[] => {
    let near = 1e9, out = 0;
    for (let i = 1; i < way.length; i++) {
      const [px, pz] = way[i - 1], ex = way[i][0] - px, ez = way[i][1] - pz, u = Math.min(1, Math.max(0, ((x - px) * ex + (z - pz) * ez) / (ex * ex + ez * ez || 1))), d = (px + ex * u - x) ** 2 + (pz + ez * u - z) ** 2;
      if (d < near) { near = d; out = c[i - 1] + (c[i] - c[i - 1]) * u; }
    }
    return [out, near];
  };
  for (let v = 0; v < net.n; v++) {
    const o = v * 3, m = rest[o] < 0 ? -1 : 1, b = UB.UPPER + (m < 0 ? ARM_BONES : 0), r = b * 9;
    // (from the elbow on the sleeve follows other bones: there, as on all of the arm, it is where it is at rest)
    let x = rest[o], y = rest[o + 1], z = rest[o + 2];
    if ((x * m - s[0]) * ARM_A[0] + (y - s[1]) * ARM_A[1] < 0.7 * UPPER_ARM) {
      const dx = pos[o] - T[b * 3], dy = pos[o + 1] - T[b * 3 + 1], dz = pos[o + 2] - T[b * 3 + 2];
      x = R[r] * dx + R[r + 3] * dy + R[r + 6] * dz; y = R[r + 1] * dx + R[r + 4] * dy + R[r + 7] * dz; z = R[r + 2] * dx + R[r + 5] * dy + R[r + 8] * dz;
    }
    out[v * 4 + 1] = (x * m - s[0]) * ARM_P[0] + (y - s[1]) * ARM_P[1]; out[v * 4 + 2] = z - s[2];
    // Behind the armpit the hanging arm folds the cloth in, and a count by where it lies then would run back
    // upon itself: there it goes by the figure at rest. (At the height of the joint the two are the same.)
    const back = ease((s[1] + 0.02 - rest[o + 1]) / 0.04) * ease((-0.005 - rest[o + 2]) / 0.03), straight = (m * (pos[o] + (rest[o] - pos[o]) * back)) / RIB;
    const up = st(RIBS.up[0], RIBS.up[1], rest[o + 1]), j = Math.min(rows.length - 1, Math.max(0, (rest[o + 1] - lo) / RIBS.every)), k = Math.min(rows.length - 2, Math.floor(j));
    // (out on the sleeve it is not asked for)
    const asked = up < 1 && v < net.body.n && onSleeveSide(m * rest[o], rest[o + 1], rest[o + 2]) < 0.02;
    table.forEach((t, i) => {
      let c = straight;
      if (asked && (i ? SIDE_SEAM - rest[o + 2] : rest[o + 2] - SIDE_SEAM) > -PAST) {
        // between the height below and the one above. (In the top of the armpit the one above does not come round any more:
        // its nearest place is far off, on another rib, and between the two the ribs would run level. So the far one counts for less.)
        const [low, high] = [0, 1].map((h) => { const [n, far] = read(t[k + h], m * rest[o], rest[o + 2]); return [n, (h ? j - k : 1 + k - j) / (1 + (far / 0.010 ** 2) ** 2) + 1e-9]; });
        c = (low[0] * low[1] + high[0] * high[1]) / (low[1] + high[1]);
      }
      out[v * 4 + i * 3] = m * (c + (straight - c) * up);
    });
  }
  return out;
}

/** the top with the bones it follows, with how open it is to the light from place to place, and with what its ribs are counted by (see hanging) */
export function makeTop(): { net: TopNet & { bones: NonNullable<NetMesh['bones']>; hang: Float32Array }; open: Float32Array } {
  const net = topNet(), worn = { ...net, ...withBones(net) };
  return { net: { ...worn, hang: hanging(worn) }, open: openness(net) };
}
