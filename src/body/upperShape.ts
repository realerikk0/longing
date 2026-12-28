// The figure above the waist, at rest: trunk, neck, arms and hands as a signed distance.
//
// The pelvis and legs are sdf.ts; this takes over from their top edge. The rest pose has the
// arms held out and down (ARM_REST from the plumb line), the palms toward the body and the
// thumbs forward, the fingers a little curled: the middle of what shoulders and hands do, so
// that the skin is carried the least far from where it was shaped.
//
// Side 0 is the +X arm. Only that one is written down; the other is its mirror image, and the
// distance is asked with |x|.
//
// Sizes: heights from the landmarks of figure.ts (UP), lengths in metres of the mean figure
// times LEN, breadths, depths and radii times SLIM.
//
// A figure whose back is arched, or whose head is carried back (figure.ts, archAt and poiseAt: together
// backAt), is written here as one that stands plumb and at ease: every number below is of that one,
// "upright". She is set back where she is asked for (sdfUpper, partDist, neckDist, collar) and where
// she is told (JOINT, FINGERS): the trunk and the neck at each height by what there is of it there, the
// arm as a whole with the shoulder it hangs from. The head is headShape.ts's and stands where that has
// it, as far back as the top of the neck; what it has of the throat goes with the neck.

import { H, KNOBS, SLIM, UP, backAt, built } from './figure';
import { HAND_AXES, HAND_JOINTS } from './handCode';
import { sdfRest } from './sdf';
import { HEAD, HEAD_BALL, headSay, sdfHead } from './headShape';
import { type Loft, LS, type V3, add, cross, makeLoft, sdEllipsoid, sdLoft, sdRoundCone, smin, sub, turn, unit } from './shapeKit';

export { type V3, turn };

/** lengths of the mean figure (stature 1578 mm) on this one */
export const LEN = KNOBS.stature / 1.578;
const W = SLIM;
/** the shoulders over the database's: breadth at their tips, and so much of that (0..1) elsewhere */
const SH = (share = 1) => 1 + (KNOBS.shoulders - 1) * share;
/** the head over the database's: the neck under the jaw is as much slighter, and stands as much nearer to where the head is hung */
const HD = KNOBS.head;
/** a size of the breasts: the database's and the slim build's as `built`, and so much of the way back to the database's as the knob `bust` says */
const busted = (base: number, slim: number) => base + (slim - base) * (KNOBS.build - KNOBS.bust);
/** from 0 to 1 while t goes from 0 to 1, level at both ends */
export const ease = (t: number): number => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };

// ---- the arm at rest -----------------------------------------------------------
/** how far from the plumb line the arms are held at rest */
export const ARM_REST = (40 * Math.PI) / 180;
/** along the arm, shoulder to hand; square to it in the plane of the trunk, away from the body; forward */
export const ARM_A: V3 = [Math.sin(ARM_REST), -Math.cos(ARM_REST), 0];
export const ARM_P: V3 = [Math.cos(ARM_REST), Math.sin(ARM_REST), 0];
export const ARM_F: V3 = [0, 0, 1];

/** from the middle of the shoulder joint to that of the elbow, and on to that of the wrist */
export const UPPER_ARM = 0.245 * LEN, FORE = 0.232 * LEN;
/** the joints of the +X arm at rest, upright */
const J0 = (() => {
  // the middle of the head of the humerus: in from the tip of the shoulder and below it
  const shoulder: V3 = [0.150 * W * SH(), UP.acromion - 0.040 * LEN, -0.012];
  const elbow = add(shoulder, ARM_A, UPPER_ARM);
  const wrist = add(elbow, ARM_A, FORE);
  return {
    /** where the trunk bends on the pelvis, and the chest on the loins */
    spine: [0, H.top + 0.030, -0.030] as V3,
    chest: [0, UP.underbust + 0.020, -0.042] as V3,
    neck: [0, UP.neckSide - 0.005, -0.030] as V3,
    head: [0, UP.chin + 0.040 * LEN, -0.008] as V3,
    /** the inner end of the collarbone */
    clav: [0.022 * W, UP.suprasternale - 0.004, 0.040] as V3,
    shoulder, elbow, wrist,
  };
})();
/** how far back the arm stands, all of it, on a figure whose back is arched */
const ARCH_ARM = backAt(J0.shoulder[1]);
const setBack = (p: V3, by = backAt(p[1])): V3 => [p[0], p[1], p[2] - by];
/** the joints of the +X arm at rest */
export const JOINT = {
  spine: setBack(J0.spine), chest: setBack(J0.chest), neck: setBack(J0.neck), head: setBack(J0.head), clav: setBack(J0.clav),
  shoulder: setBack(J0.shoulder, ARCH_ARM), elbow: setBack(J0.elbow, ARCH_ARM), wrist: setBack(J0.wrist, ARCH_ARM),
};

// ---- the hand at rest ----------------------------------------------------------
// In the frame of the hand: d toward the fingertips, t toward the thumb, n out of the palm.
const HAND_D = ARM_A, HAND_T = ARM_F, HAND_N: V3 = [-ARM_P[0], -ARM_P[1], -ARM_P[2]];
const HS = LEN;
/** a point of the hand: so far toward the fingers, the thumb and out of the palm from the wrist */
const hp = (d: number, t: number, n: number): V3 => add(add(add(J0.wrist, HAND_D, d * HS), HAND_T, t * HS), HAND_N, n * HS);

export interface Finger {
  /** the knuckle, the two joints of the finger and its tip (the middle of the ball it ends in) */
  joint: [V3, V3, V3, V3];
  /** where the cones run that stand for the finger here: a little nearer to its pads than the bones turn about */
  line: [V3, V3, V3, V3];
  /** radius at each of them */
  r: [number, number, number, number];
  /** the axis each joint bends about (to bend is to turn about it by a positive angle) */
  axis: V3;
}

/**
 * The hand that is drawn is a mesh (handModel.ts): what stands here for it is a coarse one of a loft,
 * cones and two balls, by which the light and the cloth go. It lies under the skin of the drawn hand
 * but for a twentieth of it, which is up to 0.8 mm outside; scripts/hand/under.py finds the numbers of it.
 *
 * The fingers, thumb first: the radius of each at its four places, and how much nearer to the pads than
 * the joints its cones run.
 */
const F0: Finger[] = [
  { r: [0.0030, 0.0069, 0.0063, 0.0047], low: [0.0010, 0.0013, 0.0008, 0.0006] },
  { r: [0.0081, 0.0066, 0.0050, 0.0030], low: [0.0002, 0, 0.0009, 0.0006] },
  { r: [0.0072, 0.0067, 0.0050, 0.0035], low: [0.0010, -0.0003, 0.0006, 0.0011] },
  { r: [0.0080, 0.0057, 0.0046, 0.0032], low: [0.0030, -0.0007, 0.0007, 0.0014] },
  { r: [0.0045, 0.0052, 0.0039, 0.0030], low: [0.0030, -0.0001, 0.0007, 0.0009] },
].map(({ r, low }, f) => {
  const at = HAND_JOINTS[f].map(([d, t, b]) => hp(d / 1000, t / 1000, -b / 1000)), [d, t, b] = HAND_AXES[f];
  const axis = unit(add(add(add([0, 0, 0], HAND_D, d), HAND_T, t), HAND_N, -b)), way = [0, 1, 2].map((k) => unit(sub(at[k + 1], at[k])));
  // (the last of them is told as the very end of the finger)
  at[3] = add(at[3], way[2], -(r[3] + 0.0006) * HS);
  const line = at.map((p, k) => add(p, unit(cross(axis, add(way[Math.max(0, k - 1)], way[Math.min(2, k)]))), low[k] * HS));
  return { joint: at as Finger['joint'], line: line as Finger['line'], r: r.map((v) => v * HS) as Finger['r'], axis };
});
export const FINGERS: Finger[] = F0.map((f) => ({ ...f, joint: f.joint.map((p) => setBack(p, ARCH_ARM)) as Finger['joint'], line: f.line.map((p) => setBack(p, ARCH_ARM)) as Finger['line'] }));

// ---- primitives ----------------------------------------------------------------
interface Prim {
  /** 0 round cone, 1 ellipsoid, 2 loft, 3 the head, 4 a breast */
  type: number;
  /** how widely it melts into what is there already, metres */
  k: number;
  /** a ball it lies within: centre and radius */
  ball: number[];
  a: V3; b: V3; r1: number; r2: number;
  /** ellipsoid: the three axes it is turned to (rows), or none */
  rot?: number[];
  loft?: Loft;
}

function evalPrim(p: Prim, x: number, y: number, z: number): number {
  if (p.type === 0) return sdRoundCone(x, y, z, p.a, p.b, p.r1, p.r2);
  if (p.type === 1) {
    let dx = x - p.a[0], dy = y - p.a[1], dz = z - p.a[2];
    if (p.rot) {
      const R = p.rot, u = R[0] * dx + R[1] * dy + R[2] * dz, v = R[3] * dx + R[4] * dy + R[5] * dz, w = R[6] * dx + R[7] * dy + R[8] * dz;
      dx = u; dy = v; dz = w;
    }
    return sdEllipsoid(dx, dy, dz, p.b[0], p.b[1], p.b[2]);
  }
  if (p.type === 3) return sdfHead(x, y, z - backAt(y));
  if (p.type === 4) return sdBreast(p, x, y, z);
  return p === core[0] ? sdTrunk(p.loft!, x, y, z) : p === core[ARM0] ? sdArm(p.loft!, x, y, z) : sdLoft(p.loft!, x, y, z);
}

/** the heights between which the sections of the trunk change fast: the shoulders, up to the root of the neck */
const TOPS = [UP.axilla + 0.045 * LEN, UP.acromion - 0.018 * LEN, UP.neckSide, UP.neckSide + 0.030 * LEN];
/** how fast the trunk falls away upward at the place it was last asked about: see sdTrunk */
let steep = 0;
/**
 * Distance to the trunk with the neck. The loft measures straight across, within the section a
 * place is at. The tops of the shoulders fall by no more than some 24 degrees, and straight
 * across it is two and a half times as far to them as the nearest way: what is laid over them
 * by a distance (the cloth) or melted into them would be that much too thin. So there it is
 * divided by how steeply it changes.
 */
function sdTrunk(L: Loft, x: number, y: number, z: number): number {
  const d = sdLoft(L, x, y, z), w = Math.min((y - TOPS[0]) / (TOPS[1] - TOPS[0]), (TOPS[3] - y) / (TOPS[3] - TOPS[2]));
  steep = 0;
  if (w <= 0) return d;
  const e = 0.0015;
  steep = ((sdLoft(L, x, y + e, z) - sdLoft(L, x, y - e, z)) / (2 * e)) * Math.min(1, w);
  return d / Math.sqrt(1 + steep * steep);
}

/**
 * A breast: a round that is longer above its fullest point than below it (it hangs: the slope
 * down to it is long and nearly straight, the turn under it short and round), with that
 * point drawn outward and a little down. a: its middle (x of the +X one), b: half-axes across,
 * below, forward; r1: the half-axis above; r2: which side (1 or -1).
 */
const BREAST = { lean: 0.22, droop: 0.12, fold: 0.010, tail: 0.12, narrow: 0.3 };
/** how widely it melts into the chest: widely above and at its sides, where it rises out of the chest; hardly at the fold under it */
function breastK(p: Prim, y: number, x: number): number {
  const t = Math.min(1, Math.max(0, (y - (p.a[1] - 0.055 * LEN)) / (0.040 * LEN)));
  // (on the slim build less widely toward the breastbone as well, up to its fullest point:
  // small breasts leave the breastbone bare between them, and no fold runs across it)
  const u = Math.min(1, x / 0.055), v = Math.min(1, Math.max(0, (y - p.a[1] + 0.02 * LEN) / (0.05 * LEN)));
  const mid = busted(1, 1 - 0.5 * (1 - u * u * (3 - 2 * u)) * (1 - v * v * (3 - 2 * v)));
  return BREAST.fold + (p.k * mid - BREAST.fold) * t * t * (3 - 2 * t);
}
function sdBreast(p: Prim, x: number, y: number, z: number): number {
  // (forward of its middle only, and coming in smoothly there)
  const dz = z - p.a[2], f = 0.5 * (dz + Math.sqrt(dz * dz + 1e-4));
  let dx = x * p.r2 - p.a[0] - BREAST.lean * f;
  let dy = y - p.a[1] + BREAST.droop * f;
  if (dy > 0) {
    // (above, it narrows, and draws toward the armpit)
    const t = Math.min(1, dy / p.r1);
    dx = (dx - BREAST.tail * dy * t) * (1 + BREAST.narrow * t * t);
    dy *= p.b[1] / p.r1;
  }
  return sdEllipsoid(dx, dy, dz, p.b[0], p.b[1], p.b[2]);
}

const core: Prim[] = [];
function cone(a: V3, r1: number, b: V3, r2: number, k: number): Prim {
  const c: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  return { type: 0, k, a, b, r1, r2, ball: [...c, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 2 + Math.max(r1, r2)] };
}
function ball(c: V3, r: V3, k: number, rot?: V3[]): Prim {
  return { type: 1, k, a: c, b: r, r1: 0, r2: 0, ball: [...c, Math.max(r[0], r[1], r[2])], rot: rot ? [...rot[0], ...rot[1], ...rot[2]] : undefined };
}
function loft(L: Loft, k: number): Prim {
  // the ball: about the middle of the axis, out to the widest section
  let most = 0;
  for (let i = 0; i < L.n; i++) {
    const o = i * LS;
    most = Math.max(most, Math.hypot(Math.abs(L.d[o]) + Math.max(L.d[o + 2], L.d[o + 3]), Math.abs(L.d[o + 1]) + Math.max(L.d[o + 4], L.d[o + 5])));
  }
  const len = (L.n - 1) * L.dt, c = add(L.o, L.ax, L.t0 + len / 2);
  return { type: 2, k, a: [0, 0, 0], b: [0, 0, 0], r1: 0, r2: 0, loft: L, ball: [...c, Math.hypot(len / 2, most)] };
}

// ---- the trunk -----------------------------------------------------------------
const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1];
{
  // Sections up the trunk: centre in z; half the breadth; depth forward and back of the
  // centre; how square the front and the back are. The first two are the trunk as sdf.ts
  // leaves it at the waist and at its top edge. Above the armpits the sections are the
  // shoulder girdle: they narrow along the slope of the shoulders to the root of the neck.
  const y = UP;
  // (the trunk of sdf.ts at a height: found by feeling for its front, its back and its flank)
  const low = (yy: number): number[] => {
    const edge = (f: (t: number) => number, hi: number) => {
      let lo = 0;
      for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (f(m) < 0) lo = m; else hi = m; }
      return lo;
    };
    const zf = edge((t) => sdfRest(0, yy, t, 0xffff), 0.3), zb = -edge((t) => sdfRest(0, yy, -t, 0xffff), 0.3);
    let cz = 0, hb = 0;
    for (let i = 0; i <= 80; i++) {
      const z = zb + ((zf - zb) * (i + 0.5)) / 81, w = edge((t) => sdfRest(t, yy, z, 0xffff), 0.4);
      if (w > hb) { hb = w; cz = z; }
    }
    return [yy, 0, cz, hb, hb, zf - cz, cz - zb, 2.2, 2.3];
  };
  // The shoulder girdle, from the armpits to the root of the neck. Its breadths belong to the slope of the
  // shoulders, which the knob `square` lifts at its outer end; its depths, and how far back it stands, belong
  // to the breastbone and the spine, which that leaves where they are (lifted with the breadths, the chest
  // would fall away from the pit of the throat twice as steeply). So the depths are written against the
  // heights of the database's shoulders, and read off there for wherever a section stands on hers.
  const SQ = KNOBS.square, ax0 = y.axilla - 0.5 * SQ, ac0 = y.acromion - SQ;
  // [height on the database's shoulders, centre in z, depth forward and back of it, how square the front and the back are]
  const deep = [
    [y.bust, -0.0060, built(0.0900, 0.0885) * W, built(0.0960, 0.0945) * W, 2.3, 2.3],
    [ax0, -0.0120, built(0.0840, 0.0830) * W, built(0.0970, 0.0955) * W, 2.3, 2.3],
    [ax0 + 0.045 * LEN, -0.0150, 0.0730 * W, 0.0900 * W, 2.2, 2.25],
    [ac0 - 0.018 * LEN, -0.0175, 0.0622 * W, 0.0750 * W, 2.35, 2.15],
    [ac0 - 0.006 * LEN, -0.0186, 0.0568 * W, 0.0693 * W, 2.4, 2.05],
    [ac0, -0.0190, 0.0545 * W, 0.0670 * W, 2.4, 2],
    [ac0 + 0.075 * (y.neckSide - ac0), -0.0194, 0.0528 * W, 0.0653 * W, 2.3, 2],
    [ac0 + 0.15 * (y.neckSide - ac0), -0.0198, 0.0517 * W, 0.0640 * W, 2.2, 2],
    [ac0 + 0.3 * (y.neckSide - ac0), -0.0205, 0.0510 * W, 0.0610 * W, 2, 2],
    [ac0 + 0.55 * (y.neckSide - ac0), -0.0215, 0.0518 * W, 0.0570 * W, 2, 2],
    [ac0 + 0.77 * (y.neckSide - ac0), -0.0215, 0.0540 * W, 0.0535 * W, 2, 2],
    [y.neckSide, -0.0185, 0.0560 * W, 0.0535 * W, 2, 2],
  ];
  const deepAt = (h: number): number[] => {
    let i = 1;
    while (i < deep.length - 1 && deep[i][0] < h) i++;
    const a = deep[i - 1], b = deep[i], t = Math.min(1, Math.max(0, (h - a[0]) / (b[0] - a[0])));
    return a.slice(1).map((v, k) => (t === 1 ? b[k + 1] : v + (b[k + 1] - v) * t));
  };
  // [height on hers, half the breadth]
  const girdle = [
    [y.axilla, 0.1360 * W * SH(0.3)],
    [y.axilla + 0.045 * LEN, 0.1480 * W * SH(0.7)],
    [y.acromion - 0.018 * LEN, 0.1640 * W * SH()],
    [y.acromion - 0.006 * LEN, 0.1625 * W * SH()],
    [y.acromion, 0.1595 * W * SH()],
    [y.acromion + 0.075 * (y.neckSide - y.acromion), 0.1550 * W * SH()],
    [y.acromion + 0.15 * (y.neckSide - y.acromion), 0.1492 * W * SH()],
    [y.acromion + 0.3 * (y.neckSide - y.acromion), 0.1370 * W * SH()],
    [y.acromion + 0.55 * (y.neckSide - y.acromion), 0.1050 * W * SH(0.7)],
    [y.acromion + 0.77 * (y.neckSide - y.acromion), 0.0730 * W * SH(0.3)],
    [y.neckSide, 0.0528 * W],
  ].map(([h, half]) => { const [cz, fore, aft, front, back] = deepAt(h); return [h, 0, cz, half, half, fore, aft, front, back]; });
  const waist = low(H.waist);
  const keys = [
    [H.waist - 0.03, ...waist.slice(1)],
    waist,
    low((H.waist + H.top) / 2),
    low(H.top),
    // (the ribs of the slim build are as wide and a little shallower: figure.ts, BUILD)
    [y.underbust, 0, 0.0030, 0.1265 * W, 0.1265 * W, built(0.0920, 0.0905) * W, built(0.0890, 0.0880) * W, 2.25, 2.3],
    [y.bust, 0, -0.0060, 0.1310 * W, 0.1310 * W, built(0.0900, 0.0885) * W, built(0.0960, 0.0945) * W, 2.3, 2.3],
    ...girdle,
    // the neck: it leans forward as it rises, and ends inside the head (headShape.ts takes over
    // under the jaw: see ontoNeck). Slender from the front, 85 mm across under the jaw, and deeper
    // than it is broad, so that it is as far round as measured. Its front runs up to the throat some
    // 42 mm behind the front of the chin; its back draws in under the skull before it goes out to
    // the seventh vertebra. (These four are of the head: with a smaller head they are as much smaller
    // about the place the head is hung at, or its lower edge, which was fitted to them, would not meet them.)
    ...[
      [-0.0105, -0.0125, 0.0440, 0.0550, 0.0565, 2.1],
      [0.0216, -0.0050, 0.0422, 0.0580, 0.0585, 2.15],
      [0.050, -0.0025, 0.0418, 0.0530, 0.0580, 2.1],
      [0.110, -0.0025, 0.0418, 0.0500, 0.0560, 2],
    ].map(([up, z, half, fore, aft, sq]) => [y.chin + up * LEN * HD, 0, HEAD.ease + (z - HEAD.ease) * HD, half * W * HD, half * W * HD, fore * W * HD, aft * W * HD, sq, sq]),
  ];
  const top = y.chin + 0.110 * LEN * HD;
  const trunk = makeLoft([0, 0, 0], Y, X, Z, H.waist - 0.03, top, keys, 0, 0.02 * LEN);
  core.push(loft(trunk, 0));

  // the head (headShape.ts)
  core.push({ type: 3, k: 0, a: [0, 0, 0], b: [0, 0, 0], r1: 0, r2: 0, ball: HEAD_BALL });

  // The breasts. Their base lies on the ribs from beside the breastbone to the front of the
  // armpit and from the second rib to the fold under them, which is at the underbust line;
  // they stand some 45 mm off the chest at their fullest, a little below the middle.
  // (both of them: where they melt into each other across the breastbone, the +X half of
  // the shape has to know of the other one, or the two halves would meet in a crease)
  for (const m of [1, -1]) {
    // (smaller on the slim build: the bust is some 11 cm more than the underbust there, 14 on the other)
    const c: V3 = [busted(0.070, 0.074) * W, y.bust + busted(0.005, 0.004) * LEN, busted(0.060, 0.052) * W];
    const r: V3 = [busted(0.055, 0.056) * W, busted(0.053, 0.046) * LEN, busted(0.062, 0.052) * W];
    core.push({ type: 4, k: 0.048, a: c, b: r, r1: busted(0.095, 0.074) * LEN, r2: m, ball: [c[0] * m, c[1] + 0.02, c[2], 0.105 * LEN] });
  }
}

// The fold in front of the armpit: the great muscle of the chest runs out from the ribs over
// the breast to the arm, and the skin goes with it, so that chest and shoulder are one
// surface in front and the hollow of the armpit lies behind it.
{
  const s = J0.shoulder;
  // (slighter on the slim build, and lying further back: there it is a strand under the skin, not a pad)
  const a: V3 = [0.104 * W * SH(0.6), UP.axilla + 0.034 * LEN, built(0.040, 0.034) * W];
  const b = add(add(s, ARM_A, 0.055 * LEN), ARM_F, built(0.014, 0.011) * W);
  core.push(cone(a, built(0.019, 0.016) * W, b, built(0.017, 0.015) * W, 0.035));
}

// ---- the arm -------------------------------------------------------------------
/** the first of the primitives that are of the arm: those before it are the trunk */
const ARM0 = core.length;
/** how far the arm goes on over the middle of the shoulder joint: the head of the humerus and what lies over it */
const DOME = 0.0422 * LEN;
/**
 * Distance to the arm with the palm: a loft from the shoulder joint on, and over the joint a dome
 * as wide as the loft begins. The dome is a little fuller than an ellipsoid (the power is 2.5):
 * so it goes over into the arm without an edge in the light, and the deltoid is not a ball.
 */
function sdArm(L: Loft, x: number, y: number, z: number): number {
  const s = J0.shoulder, qx = x - s[0], qy = y - s[1], f = z - s[2], t = qx * ARM_A[0] + qy * ARM_A[1];
  if (t >= 0) return sdLoft(L, x, y, z);
  const p = qx * ARM_P[0] + qy * ARM_P[1], rp = L.d[p > 0 ? 2 : 3], rf = L.d[f > 0 ? 4 : 5];
  const u = -t / DOME, v = Math.hypot(p / rp, f / rf) + 1e-9, u15 = Math.pow(u, 1.5), v15 = Math.pow(v, 1.5);
  const G = Math.pow(u15 * u + v15 * v, 0.4);
  if (G < 0.2) return -0.8 * DOME;
  return ((G - 1) * Math.pow(G, 1.5)) / Math.hypot(u15 / DOME, (v15 / v) * Math.hypot(p / (rp * rp), f / (rf * rf)));
}
/** the arm melts into the trunk as if a ball of the first radius had been rolled along the crease between them, but nowhere more widely than the second; the third is added everywhere, to take the edge off where there is no crease */
const ARM_FILL = [0.070, 0.038, 0.012];
/**
 * How widely the arm melts into the trunk at a place: by the angle between the ways out of the
 * two, which is what is to be filled (the width that fills it as a ball of the radius r does is
 * r (1 - cos)). Along the top of the shoulder, where the one goes on as the other, it is no more
 * than 10 mm: there melting only heaps the shoulder up, by a quarter of its width.
 */
function armK(x: number, y: number, z: number, za: number, bridge: number): number {
  const L = core[0].loft!, D = L.d, o = LS * Math.min(L.n - 1, Math.max(0, Math.round((y - L.t0) / L.dt)));
  // out of the trunk: as its section lies there, and as fast as it falls away upward
  const c = z - D[o + 1], b = c > 0 ? D[o + 4] : D[o + 5], tx = x / (D[o + 2] * D[o + 2]), tz = c / (b * b);
  const h = Math.hypot(tx, tz) || 1;
  // out of the arm: from its axis, and above the joint from that
  const s = J0.shoulder, qx = x - s[0], qy = y - s[1], qz = za - s[2], t = Math.max(0, qx * ARM_A[0] + qy * ARM_A[1]);
  const ax = qx - t * ARM_A[0], ay = qy - t * ARM_A[1], l = Math.hypot(ax, ay, qz) || 1;
  const cos = ((tx * ax + tz * qz) / h + steep * ay) / (l * Math.sqrt(1 + steep * steep));
  const most = ARM_FILL[1] + bridge;
  return most * (1 - Math.exp(-(ARM_FILL[2] + (ARM_FILL[0] + 3 * bridge) * (1 - cos)) / most));
}
{
  const s = J0.shoulder, e = J0.elbow;
  // Sections down the arm, shoulder to wrist: centre (p, f); radius outward, inward, forward,
  // back. One shape for the whole of it: it is straight at rest, and what bends it is the
  // skinning. It begins as a dome about the shoulder joint, the head of the humerus under the
  // deltoid; the deltoid is fullest a thumb's breadth further down and runs out into the arm a
  // hand's breadth below. (Its outer side is drawn for the arm that hangs: about 60 mm down it lies
  // a millimetre further in than it need at rest, which the skin before and behind it, that follows
  // the trunk in part, makes up for then.) Round below the elbow, flat and turned on edge at the wrist.
  const U = UPPER_ARM;
  // (the slim build: the upper arm gives the most, the elbow next to nothing, the forearm and the wrist nothing)
  const A1 = built(1, 0.915) * W, A2 = built(1, 0.95) * W, A3 = built(1, 0.985) * W;
  const arm = [
    [0, 0, 0, 0.0452 * W, 0.0398 * W, 0.0443 * W, 0.0453 * W],
    [0.010 * LEN, 0, 0, 0.0452 * W, 0.0398 * W, 0.0443 * W, 0.0453 * W],
    [0.024 * LEN, 0, 0, 0.0453 * W, 0.0390 * W, 0.0439 * W, 0.0449 * W],
    [0.042 * LEN, 0, 0, 0.0441 * W, 0.0375 * W, 0.0425 * W, 0.0435 * W],
    [0.058 * LEN, 0, 0, 0.0420 * W, 0.0363 * W, 0.0411 * W, 0.0418 * W],
    [0.074 * LEN, 0, 0, 0.0445 * A1, 0.0385 * A1, 0.0435 * A1, 0.0440 * A1],
    [0.095 * LEN, 0, 0, 0.0422 * A1, 0.0380 * A1, 0.0431 * A1, 0.0436 * A1],
    [0.118 * LEN, 0, 0, 0.0396 * A1, 0.0375 * A1, 0.0426 * A1, 0.0431 * A1],
    [0.138 * LEN, 0, 0.001, 0.0377 * A1, 0.0370 * A1, 0.0420 * A1, 0.0425 * A1],
    [0.198 * LEN, 0, 0, 0.0345 * A2, 0.0345 * A2, 0.0355 * A2, 0.0365 * A2],
    [U, 0, -0.001, 0.0360 * A3, 0.0360 * A3, 0.0305 * A3, 0.0330 * A3],
    [U + 0.050 * LEN, 0, 0, 0.0372 * W, 0.0368 * W, 0.0345 * W, 0.0355 * W],
    [U + 0.130 * LEN, 0, 0, 0.0295 * W, 0.0290 * W, 0.0295 * W, 0.0295 * W],
    [U + 0.200 * LEN, 0, 0, 0.0200 * W, 0.0195 * W, 0.0254 * W, 0.0254 * W, 2.3],
    [U + FORE, 0, 0, 0.0171 * W, 0.0169 * W, 0.0243 * W, 0.0243 * W, 2.5],
    // The palm, to the knuckles, inside the one that is drawn. (Here "outward" is the back of the
    // hand and "forward" the side of the thumb.)
    ...[
      [0.014, -0.0001, 0.0004, 0.0154, 0.0186, 0.0216, 0.0254, 2],
      [0.030, -0.0067, 0.0009, 0.0184, 0.0164, 0.0217, 0.0298, 2],
      [0.048, -0.0042, 0.0103, 0.0152, 0.0124, 0.0119, 0.0371, 2],
      [0.066, -0.0022, 0.0133, 0.0128, 0.0107, 0.0134, 0.0380, 2],
      [0.080, -0.0023, 0.0067, 0.0128, 0.0087, 0.0242, 0.0258, 2],
      [0.090, -0.0044, 0.0009, 0.0120, 0.0070, 0.0240, 0.0096, 2.6],
      [0.097, -0.0064, -0.0010, 0.0102, 0.0041, 0.0183, 0.0010, 2],
      [0.101, -0.0064, -0.0010, 0.0102, 0.0041, 0.0183, 0.0010, 2],
    ].map((k) => [U + FORE + k[0] * HS, ...k.slice(1, 7).map((v) => v * HS), k[7]]),
  ];
  const end = U + FORE + 0.101 * HS;
  // (the ball it lies in takes in the dome)
  core.push({ ...loft(makeLoft(s, ARM_A, ARM_P, ARM_F, 0, end, arm, 0, 0.007 * HS), 0), ball: [...add(s, ARM_A, (end - DOME) / 2), (end + DOME) / 2 + 0.01] });
  // the point of the elbow, and the knob of the ulna at the back of the wrist (it swells the wrist by two
  // millimetres on the side of the little finger, no more: the cuff ends right on it, and would stand out there)
  core.push(ball(add(add(e, ARM_F, -0.027 * W), ARM_A, 0.004), [0.013, 0.013, 0.011], 0.014));
  core.push(ball(add(add(add(J0.wrist, ARM_P, 0.0085 * W), ARM_F, -0.0090 * W), ARM_A, -0.004), [0.009, 0.009, 0.0085], 0.012));

  // the ball of the thumb and the heel of the hand: each turned so far toward the thumb, and so far out of the palm
  const lies = (a: number, c: number): V3[] => {
    const u = add(add(add([0, 0, 0], HAND_D, Math.cos(a) * Math.cos(c)), HAND_T, Math.sin(a) * Math.cos(c)), HAND_N, Math.sin(c)), v = add(add([0, 0, 0], HAND_D, -Math.sin(a)), HAND_T, Math.cos(a));
    return [u, v, cross(u, v)];
  };
  core.push(ball(hp(0.0261, 0.0128, 0.0092), [0.0361 * HS, 0.0122 * HS, 0.0122 * HS], 0.009 * HS, lies(0.596, 0.436)));
  core.push(ball(hp(0.0520, -0.0221, 0.0121), [0.0433 * HS, 0.0123 * HS, 0.0092 * HS], 0.008 * HS, lies(-0.233, -0.037)));
}

/** each finger: its three bones, as round cones end to end */
const fingerPrims: Prim[][] = F0.map((f) => [0, 1, 2].map((k) => cone(f.line[k], f.r[k], f.line[k + 1], f.r[k + 1], 0)));
/** a ball each finger lies within */
const fingerBall = F0.map((f) => {
  const p = f.line, c: V3 = [(p[0][0] + p[3][0]) / 2, (p[0][1] + p[3][1]) / 2, (p[0][2] + p[3][2]) / 2];
  let r = 0;
  for (let k = 0; k < 4; k++) r = Math.max(r, Math.hypot(p[k][0] - c[0], p[k][1] - c[1], p[k][2] - c[2]) + f.r[k]);
  return [...c, r];
});
/** a ball all five of them lie within, about the middle of the third */
const handBall = (() => { const [x, y, z] = fingerBall[2]; return [x, y, z, Math.max(...fingerBall.map((b) => Math.hypot(b[0] - x, b[1] - y, b[2] - z) + b[3]))]; })();
/** how widely a finger melts into the palm */
const WEB = 0.0040 * HS, WEB_THUMB = 0.0090 * HS;
/** how widely the bones of a finger melt into each other at its joints */
const JOINT_K = 0.0016 * HS;

/**
 * The collarbones and the pit of the throat between them, as rises and hollows of the skin of
 * the chest. Each runs from beside the pit outward, bowed a little upward, and is lost in the
 * shoulder before it reaches the tip: proud by some four millimetres at its inner end, softer
 * below than above. That end is no knob with a wall to it: over 22 mm (`inner`) it rises out of the
 * pit, or a light from the side would draw a hook there. The pit is a shallow bowl (`r`: across, up,
 * down); with the bones and the tendons round it (TENDON) its floor lies 5 mm behind them, no more: so
 * a soft light from the side leaves one wall of it a little darker than the other. Over the inner half
 * of the bone lies the hollow between it, the neck and the trapezius.
 */
const CLAV = {
  x0: 0.020 * W, x1: 0.128 * W * SH(), y0: UP.suprasternale + 0.004, y1: UP.acromion + 0.011, bow: 0.0065,
  rise: 0.0042, above: 0.0070, below: 0.0130, inner: 0.022,
  // (the hollow lies over the inner third of the bone, and goes up with it by as much as that end does when the shoulders are squarer)
  hollow: { at: [0.055 * W, UP.acromion + 0.0365 - 0.68 * KNOBS.square], r: [0.025 * W, 0.0105], deep: 0.0030 },
  pit: { at: UP.suprasternale + 0.003, r: [0.0125, 0.0125, 0.0130], deep: 0.0028 },
};
function collar0(x: number, y: number, z: number): number {
  if (y < CLAV.y0 - 0.045 || y > CLAV.y0 + 0.055 || z < -0.018 || x > CLAV.x1 + 0.02) return 0;
  const front = ease((z + 0.018) / 0.024);
  const u = Math.min(1, Math.max(0, (x - CLAV.x0) / (CLAV.x1 - CLAV.x0)));
  let off = y - (CLAV.y0 + (CLAV.y1 - CLAV.y0) * u + CLAV.bow * Math.sin(Math.PI * u));
  off /= off > 0 ? CLAV.above : CLAV.below;
  // (between the two inner ends it goes by the square of x, so that the skin has no crease on the middle line)
  const end = Math.max(0, CLAV.x0 * CLAV.x0 - x * x) / (CLAV.x0 * CLAV.inner);
  const ridge = CLAV.rise * (1 - ease((u - 0.15) / 0.85)) * Math.exp(-off * off - end * end);
  const h = CLAV.hollow, qx = (x - h.at[0]) / h.r[0], qy = (y - h.at[1]) / h.r[1];
  const p = CLAV.pit, up = y - p.at, px = x / p.r[0], py = up / p.r[up > 0 ? 1 : 2];
  return (ridge - h.deep * Math.exp(-(qx * qx + qy * qy)) - p.deep * Math.exp(-(px * px + py * py))) * front;
}

/**
 * The tendons of the two great muscles of the neck: each comes down from behind the ear onto the
 * breastbone, beside the pit. Of a neck that is held straight only their last few centimetres are
 * seen, as two soft strands that run together toward the pit: `at` from the middle at the edge of the
 * breastbone, so much further out for every metre up, rounder toward the pit than away from it. In the
 * corner between each of them and the collarbone lies a small hollow, longer than it is wide, that runs
 * up and out along the tendon (`notch`: where, how long and how wide to either side, how steeply it runs, how deep).
 * All of it fades out up the throat, and the mesh of the head, which takes over there, has none of it
 * (upperMesh.ts, headNet): so neckDist below, which the head's edge was fitted to, leaves it out.
 */
const TENDON = {
  at: 0.0118 * W, out: 0.36, high: 0.0026, half: [0.0075, 0.0095], from: UP.suprasternale - 0.003, to: UP.suprasternale + 0.050,
  notch: { at: [0.024 * W, UP.suprasternale + 0.012], half: [0.0120, 0.0055], way: [Math.cos((52 * Math.PI) / 180), Math.sin((52 * Math.PI) / 180)], deep: 0.0022 },
};
/** the collarbones, the hollows over them and the pit of the throat: how far the skin stands out for them at a place of the figure as she stands */
export const collar = (x: number, y: number, z: number): number => collar0(x, y, z + backAt(y));
function tendon(x: number, y: number, z: number): number {
  if (y < TENDON.from || y > TENDON.to || z < 0) return 0;
  const off = x - TENDON.at - TENDON.out * Math.max(0, y - UP.suprasternale), q = off / TENDON.half[off < 0 ? 0 : 1];
  const n = TENDON.notch, dx = x - n.at[0], dy = y - n.at[1], a = (dx * n.way[0] + dy * n.way[1]) / n.half[0], b = (dy * n.way[0] - dx * n.way[1]) / n.half[1];
  return (TENDON.high * Math.exp(-q * q) - n.deep * Math.exp(-(a * a + b * b))) * ease((y - TENDON.from) / 0.015) * ease((TENDON.to - y) / 0.026) * ease(z / 0.012);
}

/**
 * The back, as a rise and a hollow of its skin: the furrow over the spine from the small of
 * the back up to between the shoulders, and the shoulder blades to either side of it.
 */
const BACK = { blade: [0.078 * W, UP.axilla + 0.030 * LEN], bladeR: [0.036 * W, 0.052 * LEN], rise: 0.0030, furrow: 0.0024, furrowHalf: 0.013 * W };
function back(x: number, y: number, z: number): number {
  if (z > -0.02 || y < H.top || y > UP.cervicale) return 0;
  const behind = Math.min(1, (-0.02 - z) / 0.03);
  // (the furrow fades in above where the trunk is sdf.ts's, and out below the nape)
  const span = Math.min(1, (y - H.top) / 0.05) * Math.min(1, (UP.cervicale - y) / 0.08);
  const q = x / BACK.furrowHalf;
  const furrow = BACK.furrow * span * Math.exp(-q * q);
  const bx = (x - BACK.blade[0]) / BACK.bladeR[0], by = (y - BACK.blade[1]) / BACK.bladeR[1];
  const blade = BACK.rise * Math.exp(-(bx * bx + by * by));
  return (blade - furrow) * behind;
}

/** nothing of the pelvis and legs at rest reaches out past the first of these; from the second on they are not asked */
const HIP_X = 0.180 * W * KNOBS.hips, FAR_X = HIP_X + 0.085;
/** the trunk passes from sdf.ts to this between these two heights */
export const JOIN0 = H.top - 0.030, JOIN1 = H.top + 0.004;

/**
 * The head on the neck: `d` is how far off the trunk with its neck a place is, `h` how far off
 * the head. The two are one surface where the one hands over to the other (headShape.ts), so
 * they are not melted together, which would make a collar there; further up the neck goes on
 * inside the head.
 */
const ontoNeck = (d: number, h: number, y: number, z: number): number => (h < d ? d + (h - d) * headSay(y, z) : d);

/** distance to the trunk with the neck alone, going on up into where the head is, with the relief of its skin: what the head's lower edge is fitted to (scripts/head) */
export const neckDist = (x: number, y: number, zw: number): number => { const z = zw + backAt(y); return evalPrim(core[0], x, y, z) - collar0(x, y, z) - back(x, y, z); };

/** whether a place is further than r from a ball (its middle, its radius). Every part of the figure is asked this at every place, some millions of times at a start: so no root is taken */
function beyond(b: number[], x: number, y: number, z: number, r: number): boolean {
  const dx = x - b[0], dy = y - b[1], dz = z - b[2], out = r + b[3];
  return out < 0 || dx * dx + dy * dy + dz * dz > out * out;
}

/**
 * Distance to the skin of the figure above the waist at rest, for x >= 0 (ask with |x|).
 * `bridge`: everything melts together this much more widely (cloth on the skin does not go
 * down into what is narrow, and it spans the fold under the breast).
 * `head`: with it, or only the neck, which then goes on up into where it is.
 */
export function sdfUpper(x: number, y: number, zw: number, bridge = 0, ears = true, head = true): number {
  // (upright: the trunk at this height, and the arm)
  const z = zw + backAt(y), za = zw + ARCH_ARM;
  let d = 1e9;
  for (let i = 0; i < ARM0; i++) {
    const p = core[i], b = p.ball;
    if (p.type === 3) {
      // (the head stands where headShape.ts has it)
      if (head && !beyond(b, x, y, zw, d + p.k + bridge)) d = ontoNeck(d, sdfHead(x, y, zw, ears), y, zw);
      continue;
    }
    // (nothing of it within reach of what is there already)
    let k = p.k + bridge;
    if (beyond(b, x, y, z, d + k)) continue;
    // (a breast melts no more widely than its k says, and mostly less)
    if (p.type === 4 && bridge === 0) { k = breastK(p, y, x); if (beyond(b, x, y, z, d + k)) continue; }
    d = i === 0 ? evalPrim(p, x, y, z) : smin(d, evalPrim(p, x, y, z), k);
  }
  // below its top edge the trunk is the one sdf.ts has; the arms hang down past it
  if (y < JOIN1) {
    // (out where the hands hang, nothing of the pelvis and legs is near: there it is only said to be far)
    const low = x > FAR_X ? x - HIP_X : sdfRest(x, y, z, 0xffff, false, bridge > 0);
    const t = Math.min(1, Math.max(0, (y - JOIN0) / (JOIN1 - JOIN0)));
    d = low + (d - low) * t * t * (3 - 2 * t);
  }
  // The arm is put together on its own and melts into the trunk as a whole. (Were its pieces
  // melted into the trunk one after the other, whatever lies in the same place in two of them
  // would be melted with itself, which swells it by a quarter of the width.)
  const most = ARM_FILL[1] + bridge;
  let a = 1e9;
  for (let i = ARM0; i < core.length; i++) {
    const p = core[i], k = p.k + bridge;
    if (beyond(p.ball, x, y, za, Math.min(a + k, d + most))) continue;
    a = a > 1e8 ? evalPrim(p, x, y, za) : smin(a, evalPrim(p, x, y, za), k);
  }
  d = Math.abs(a - d) < most ? smin(d, a, armK(x, y, z, za, bridge)) : Math.min(d, a);
  d -= collar0(x, y, z) + tendon(x, y, z) + back(x, y, z);
  // the fingers melt into the hand each on its own, not into one another
  let out = d;
  if (beyond(handBall, x, y, za, d + WEB_THUMB)) return out;
  for (let f = 0; f < fingerPrims.length; f++) {
    if (beyond(fingerBall[f], x, y, za, d + WEB_THUMB)) continue;
    let df = 1e9;
    for (const p of fingerPrims[f]) df = smin(df, evalPrim(p, x, y, za), JOINT_K);
    out = Math.min(out, smin(d, df, (f === 0 ? WEB_THUMB : WEB) + bridge));
  }
  return out;
}

/**
 * How far a point (x >= 0) is from each part on its own: what tells whose it is.
 * out[0] the trunk with neck and head, out[1] the arm with the palm, out[2..6] the fingers,
 * thumb first (far off: a large number, not measured).
 */
export function partDist(x: number, y: number, zw: number, out: Float64Array) {
  const zt = zw + backAt(y), za = zw + ARCH_ARM;
  let dt = 1e9, da = 1e9;
  for (let i = 0; i < core.length; i++) {
    const p = core[i], b = p.ball, z = p.type === 3 ? zw : i < ARM0 ? zt : za;
    const far = Math.hypot(x - b[0], y - b[1], z - b[2]) - b[3];
    if (i < ARM0) { if (far < dt + p.k) dt = i === 0 ? evalPrim(p, x, y, z) : p.type === 3 ? ontoNeck(dt, sdfHead(x, y, z), y, z) : smin(dt, evalPrim(p, x, y, z), p.k); }
    else if (far < da + p.k) da = da > 1e8 ? evalPrim(p, x, y, z) : smin(da, evalPrim(p, x, y, z), p.k);
  }
  out[0] = dt; out[1] = da;
  for (let f = 0; f < fingerPrims.length; f++) {
    const b = fingerBall[f], z = za;
    let df = 1e9;
    if (Math.hypot(x - b[0], y - b[1], z - b[2]) - b[3] < 0.03) for (const p of fingerPrims[f]) df = Math.min(df, evalPrim(p, x, y, z));
    out[2 + f] = df;
  }
}
