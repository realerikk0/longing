// The hair at rest, as a signed distance: long, straight, worn down, with a fringe.
//
// One mass, not hairs: a cap over the skull; from the rim of the cap, where the head is widest,
// it hangs straight down all round; at the sides it ends on the shoulders, behind it goes on
// down the back (it is worn behind the shoulders). A window is cut out of it for the face: its
// upper edge is the fringe, which lies on the forehead down to the brows; its sides frame the
// cheeks. Locks are
// raised on it that run the way the hair does (down from the crown), so that it takes the
// light as hair does; the single hairs and the ragged ends are drawn (render/headHair.ts).
//
// In the world at rest, for either side (the locks are not the same left and right).

import { UP } from './figure';
import { HEAD, sdSkull } from './headShape';
import { sdEllipsoid, smin } from './shapeKit';
import { TOP } from './upperMesh';
import { sdfUpper } from './upperShape';

const S = HEAD.s;
const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export const HAIR = {
  /** the height on the head (its own frame) where the hair leaves the skull and hangs */
  rim: 0.140,
  /** how thick it lies on the skull; the fringe where it leaves the skull, and on the forehead */
  thick: 0.013, fringe: 0.0080, brow: 0.0045,
  /** the window for the face, in the head's frame: an ellipsoid, carried on straight down below its middle */
  window: { c: [0, 0.050, 0.105], r: [0.078, 0.087, 0.085] },
  /** by this height what hangs from the head has come to lie on the shoulders */
  shoulders: UP.neckSide - 0.020,
  /** the ends down the back */
  backTip: UP.bust - 0.020,
  /** half the breadth of what lies on the back, and how thick it lies there */
  backHalf: 0.098, backThick: 0.016,
  /** the plumb line through the crown, front to back: the hair runs away from it */
  crownZ: HEAD.z0 - 0.008 * S,
  /** it keeps this far off the skin and the cloth */
  off: 0.0035,
};

/** value noise on a plane, 0..1 */
function noise2(x: number, y: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const h = (i: number, j: number) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return (h(xi, yi) * (1 - u) + h(xi + 1, yi) * u) * (1 - v) + (h(xi, yi + 1) * (1 - u) + h(xi + 1, yi + 1) * u) * v;
}

/** how far outside the window for the face a point of the head's frame is (inside: negative) */
function faceWindow(hx: number, hy: number, hz: number): number {
  const w = HAIR.window;
  return sdEllipsoid(hx - w.c[0], Math.max(hy, w.c[1]) - w.c[1], hz - w.c[2], w.r[0], w.r[1], w.r[2]);
}

/** how fully it is there at a height above its ends (it thins out to them) */
const taper = (u: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, u)), 2.5);

/** the figure the hair lies on: skin and cloth, melted together across what is hollow */
const figure = (x: number, y: number, z: number) => sdfUpper(Math.abs(x), y, z, 0.012) - TOP.thick;

/** the locks: how far the hair's surface stands out (+) or in (-) at a place, by which way from the crown it lies */
function locks(x: number, y: number, z: number): number {
  const dx = x, dz = z - HAIR.crownZ, r = Math.hypot(dx, dz);
  if (r < 1e-4) return 0;
  // (they wander a little on the way down)
  const c = dx / r + 0.03 * Math.sin(y * 23), s = dz / r + 0.03 * Math.cos(y * 19);
  const n = noise2(c * 8 + 20, s * 8 + 20) - 0.5 + 0.4 * (noise2(c * 21 + 5, s * 21 + 5) - 0.5);
  return 0.0048 * n * Math.min(1, r / 0.04);
}

/** distance to the hair at rest */
export function sdfHair(x: number, y: number, z: number): number {
  const ax = Math.abs(x);
  const hx = ax / S, hy = (y - HEAD.y0) / S, hz = (z - HEAD.z0) / S;
  const body = figure(x, y, z);
  let d = 1e9;
  const zSplit = -0.010;
  // how thick it lies on the back
  const t = HAIR.backThick * (0.35 + 0.65 * ss(0, 0.25, y - HAIR.backTip));
  {
    // the cap; below its rim, the same outline carried straight down
    const tc = HAIR.thick + (HAIR.fringe - HAIR.thick) * ss(0.02, 0.06, hz) * ss(0.178, 0.150, hy);
    // (over the crown the skull is a plain round: its own top, made thicker, would come to a point)
    const skull = Math.min(sdSkull(hx, Math.max(hy, HAIR.rim), hz), sdEllipsoid(hx, Math.max(hy, HAIR.rim) - 0.140, hz + 0.0060, 0.0760, 0.088, 0.0880));
    d = (skull - tc) * S;
    // (it lies over the ears)
    d = smin(d, sdEllipsoid(hx - 0.076, Math.max(hy, 0.098) - 0.098, hz + 0.010, 0.016, 0.038, 0.026) * S, 0.02);
    // At the sides and in front it ends on the shoulders. Behind it hangs on as it is, plumb
    // from the back of the head, till the back comes out to meet it at the shoulder blades;
    // from there down it is no thicker than hair lying on a back is, and narrows to its ends.
    // (how far behind the ears a place is: 0 beside them, 1 at the back of the head)
    const behind = ss(HEAD.z0 - 0.001, HEAD.z0 - 0.046, z);
    d = smax(d, HAIR.shoulders - (HAIR.shoulders - HAIR.backTip + 0.03) * behind - y, 0.012);
    if (y < HAIR.shoulders + 0.03) {
      const lie = t + 0.006 + 0.09 * ss(HAIR.backTip + 0.03, HAIR.shoulders + 0.03, y);
      d = smax(d, body - lie, 0.015);
      d = smax(d, ax - HAIR.backHalf * (0.4 + 0.6 * taper((y - HAIR.backTip) / 0.12)), 0.006);
    }
  }
  if (y < UP.neckSide + 0.04) {
    // what lies on the back
    const top = y - (HAIR.shoulders + 0.02);
    const back = Math.max(ax - HAIR.backHalf * (0.4 + 0.6 * taper((y - HAIR.backTip) / 0.12)), HAIR.backTip - y, z - zSplit, top);
    d = smin(d, smax(body - t, back, 0.008), 0.03);
  }
  // the fringe lies on the forehead (which stands further forward than the rim it hangs from)
  // (thinning away toward the cheeks, and reaching less far forward there, so that its edge runs
  // on into the edge of what hangs beside the face; and thinning away upward into the cap, which
  // it would swell where it stopped short)
  if (hz > 0.02 && hy > 0.09 && hy < 0.175) {
    const th = HAIR.brow * (0.15 + 0.85 * ss(0.092, 0.118, hy)) * ss(0.174, 0.150, hy);
    const fore = 0.062 + 0.06 * ss(0.092, 0.125, hy);
    d = smin(d, smax(body - HAIR.off - th, Math.max((0.022 - hz) * S, (hy - 0.172) * S, (hz - fore) * S), 0.010), 0.008);
  }
  d = smax(d, -faceWindow(hx, hy, hz) * S, 0.006);
  // Below the chin none of it is beside the neck, between the locks at the sides, forward of
  // the middle of the neck: the window is the face's and does not reach back to the throat of
  // a head carried before its neck, and what it left there lay on the neck in slivers.
  // (the cut runs back from under the jaw to there, and out from beside the chin to the locks)
  if (hy < 0.012) {
    const wall = -0.030 + 0.065 * ss(-0.035, 0.012, hy), side = 0.050 + 0.022 * ss(0.0, -0.05, hy);
    d = smax(d, -Math.max((hx - side) * S, (wall - hz) * S), 0.008);
  }
  // (the fringe is finer than the rest)
  d -= locks(x, y, z) * (1 - 0.6 * ss(0.04, 0.07, hz) * ss(0.175, 0.15, hy));
  return smax(d, -(body - HAIR.off), 0.003);
}

/** whether a place just over the hair's surface is where it lies against the figure (not drawn) */
export function hairInner(x: number, y: number, z: number): boolean {
  const f = figure(x, y, z);
  if (f > HAIR.off + 0.0015) return false;
  // (its side toward the figure, that is: a step away from the figure leads into the hair. Where
  // it is thin, as the fringe on the forehead is, its outer side is as near the skin, and is seen)
  const e = 0.001, gx = figure(x + e, y, z) - f, gy = figure(x, y + e, z) - f, gz = figure(x, y, z + e) - f;
  const g = 0.004 / (Math.hypot(gx, gy, gz) || 1);
  return sdfHair(x + gx * g, y + gy * g, z + gz * g) < 0;
}

/**
 * How far a place on the hair is from where the hair ends, in lengths of the ragged ends there
 * (0 at the end; the drawing cuts hair by hair below about 1): the ends down the back and of
 * the front locks, the fringe, and, more finely, the edges along the cheeks.
 */
export function hairTip(x: number, y: number, z: number): number {
  const ax = Math.abs(x), hx = ax / S, hy = (y - HEAD.y0) / S, hz = (z - HEAD.z0) / S;
  let t = 4;
  // (at the sides it ends on the shoulders, behind down the back)
  const behind = ss(HEAD.z0 - 0.001, HEAD.z0 - 0.046, z), end = HAIR.shoulders - 0.012 - (HAIR.shoulders - 0.012 - HAIR.backTip) * behind;
  t = Math.min(t, (y - end) / (0.03 + 0.015 * behind));
  if (hz > 0.0) {
    const w = faceWindow(hx, hy, hz) * S;
    t = Math.min(t, w / (hy > 0.095 ? 0.004 : 0.003));
  }
  return Math.max(0, t);
}

/** how freely a place on the hair swings (0: it lies on the head; 1: the ends down the back) */
export function hairFree(_x: number, y: number, z: number): number {
  const rimY = HEAD.y0 + HAIR.rim * S;
  const hang = ss(rimY - 0.02, HAIR.backTip, y);
  // (the fringe swings a little too)
  const fringe = (z - HEAD.z0) / S > 0.05 ? 0.12 * ss(HEAD.y0 + 0.17 * S, HEAD.y0 + 0.125 * S, y) : 0;
  return Math.max(hang, fringe);
}
