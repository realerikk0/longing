// The head at rest, as a signed distance: skull and jaw, nose, lips, the sockets and lids of the
// eyes, the ears. Made by rule, not from a scan: a young woman's head in the proportions of the
// Japanese head database 2001 (docs/optimization-plan.md, G), drawn a little toward the look of
// an illustration: the eyes larger, the nose and the jaw smaller.
//
// Written in the frame of the head: metres on a head 228 mm high, x to the figure's left, y up
// from the bottom of the chin, z forward from the opening of the ear. HEAD carries it to where
// the figure's head is and to its size. Only the +X half is written; ask with |x|.

import { UP } from './figure';
import { type V3, makeLoft, sdEllipsoid, sdLoft, sdRoundCone, smin } from './shapeKit';

/** the size of this head over the one the numbers are written for */
const S = (UP.vertex - UP.chin) / 0.228;
/**
 * Where the opening of the ear is, front to back, on the figure: 82 mm before the skin over the
 * seventh neck vertebra and 127 mm above it, so the line from the one to the other stands at
 * 57 degrees (standing at ease it is 50 to 55 in young adults; a head carried further back
 * than that has its chin against its throat).
 */
const Z0 = 0.012;
export const HEAD = {
  s: S, y0: UP.chin, z0: Z0,
  /** a point of the head's frame, on the figure (+X side) */
  at: (p: number[]): V3 => [p[0] * S, UP.chin + p[1] * S, Z0 + p[2] * S],
};
/** a ball the whole head lies within, on the figure: centre, radius */
export const HEAD_BALL = [0, UP.chin + 0.118 * S, Z0, 0.135 * S];

const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);
const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1];

// ---- skull and jaw ---------------------------------------------------------------
// Level sections from the chin up: centre front to back; half the breadth; how far forward
// and back of the centre; how square the front half and the back half are.
// The front of it is the face without nose and lips. Seen from the side that is no plumb line:
// measured from the ear, the root of the nose and the place under the nose stand equally far
// forward (92 and 93 mm) and the chin 14 mm behind them (AIST 1991-92; docs, G), so the
// sections draw back from the brow down.
// (it starts a little above the bottom of the chin, inside the chin's own roundness: a loft's
// distances are poor about its pointed end, and blended there it would hang a drop under the chin)
const SKULL = makeLoft([0, 0, 0], Y, X, Z, 0.004, 0.228, [
  [0.000, 0, 0.062, 0.0185, 0.0185, 0.0100, 0.0200, 2.0, 2.0],
  [0.012, 0, 0.0515, 0.0295, 0.0295, 0.0210, 0.0290, 2.0, 2.2],
  [0.030, 0, 0.029, 0.0465, 0.0465, 0.0450, 0.0410, 2.0, 2.6],
  [0.045, 0, 0.022, 0.0555, 0.0555, 0.0550, 0.0480, 2.05, 2.6],
  [0.060, 0, 0.019, 0.0608, 0.0608, 0.0605, 0.0610, 2.15, 2.4],
  [0.080, 0, 0.016, 0.0645, 0.0645, 0.0655, 0.0730, 2.3, 2.1],
  [0.100, 0, 0.010, 0.0672, 0.0672, 0.0740, 0.0820, 2.3, 2.0],
  [0.120, 0, 0.000, 0.0715, 0.0715, 0.0870, 0.0880, 2.3, 2.0],
  [0.140, 0, -0.006, 0.0765, 0.0765, 0.0920, 0.0880, 2.25, 2.0],
  [0.170, 0, -0.006, 0.0765, 0.0765, 0.0920, 0.0880, 2.1, 2.0],
  [0.228, 0, -0.006, 0.0765, 0.0765, 0.0920, 0.0880, 2.0, 2.0],
], 0.020, 0.088);

/** distance to the bare skull and jaw alone, in the head's frame (x >= 0): what the hair lies on */
export const sdSkull = (x: number, y: number, z: number) => sdLoft(SKULL, x, y, z);

// ---- the face: where its parts are -------------------------------------------------
export const FACE = {
  /**
   * The middle of an eye, and the half-axes of what shows of it between the lids: not a ball
   * but a flatter, wider round, as the lids hold it, so that it fills the whole of an opening
   * that is wider than an eyeball. (Nothing turns it: the iris is moved over it.)
   */
  eye: [0.0315, 0.1060, 0.0655] as V3, eyeRad: [0.0190, 0.0140, 0.0125] as V3,
  /** the lids lie over it: their half-axes */
  lidRad: [0.0197, 0.0147, 0.0134] as V3,
  /** the iris and the pupil: radius */
  iris: 0.00605, pupil: 0.0021,
  /**
   * The corners of the eye, from the middle of the eye (where the pupil is when it looks
   * straight ahead) as seen from the front: inner, outer. The outer one is the higher by some
   * 8 degrees, and the line between them passes under the pupil: the upper lid's edge is 4 mm
   * over the pupil, the lower one's 5 mm under it, so the upper lid covers the top of the iris.
   */
  canthus: [[-0.0139, -0.0026], [0.0145, 0.0007]] as [number, number][],
  /** how far the upper lid arches over the line between the corners, and the lower one sags under it */
  lidUp: 0.0057, lidDown: 0.0046,
  /** the line the lips meet on: its height at the middle, how far it rises to the corners; half its width */
  mouthY: 0.0362, mouthRise: 0.0010, mouthHalf: 0.0225,
  /** the red of the lips at the middle: how high the upper lip, how deep the lower */
  lipUp: 0.0082, lipDown: 0.0100,
  /** a nostril */
  nostril: [0.0060, 0.0620, 0.0850] as V3,
  /** under the nose */
  subnasale: [0, 0.0570, 0.0863] as V3,
  /** the eyebrow: its inner end, its peak, its tail (x, y), and half its width at each */
  brow: [[0.0165, 0.1215, 0.0029], [0.0400, 0.1250, 0.0024], [0.0535, 0.1228, 0.0005]] as number[][],
  /** the middle of the ear */
  ear: [0.0730, 0.0980, -0.0100] as V3,
};

/** a circle through the two corners of the eye that bulges `sag` off the line between them, to one side */
function arc(sag: number, up: boolean) {
  const [a, b] = FACE.canthus, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
  const c = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2, R = (c * c + sag * sag) / (2 * sag);
  // the centre lies off the chord, on the side away from the bulge
  const nx = -(b[1] - a[1]) / (2 * c), ny = (b[0] - a[0]) / (2 * c), off = (R - sag) * (up ? -1 : 1);
  return { cx: mx + nx * off, cy: my + ny * off, R };
}
/**
 * How far the front of the eyeball stands forward of its plain round at a place seen from the
 * front (from the middle of the +X eye): toward the inner corner, where the lids of a face
 * with a low root of the nose stand well before the ball, the flesh of the corner fills in.
 */
export function eyeBulge(ex: number, ey: number): number {
  const t = Math.min(1, Math.max(0, (ex + 0.004) / -0.009));
  return 0.0042 * t * t * (3 - 2 * t) * Math.exp(-(((ey + 0.002) / 0.007) ** 2));
}

/** the edges of the two lids as circles in the frontal view: centre (from the middle of the eyeball) and radius */
export const LID = { up: arc(FACE.lidUp, true), down: arc(FACE.lidDown, false) };

/**
 * How far inside the opening between the lids a point of the head's frame is, seen from the
 * front (+X eye; metres, outside: negative). `shut`: 0 open, 1 the upper lid all the way down.
 */
export function eyeOpening(x: number, y: number, shut = 0): number {
  const ex = x - FACE.eye[0], ey = y - FACE.eye[1];
  const u = LID.up, l = LID.down;
  // (shutting, the upper lid's edge flattens down onto the lower one's)
  const up = u.R - Math.hypot(ex - u.cx, ey - u.cy) - shut * (FACE.lidUp + FACE.lidDown) * 1.02;
  const down = l.R - Math.hypot(ex - l.cx, ey - l.cy);
  return Math.min(up, down);
}

/** the height of the line the lips meet on, at x */
const mouthLine = (x: number) => FACE.mouthY + FACE.mouthRise * (x / FACE.mouthHalf) ** 2;
/** how much of the lips' fullness is left at x, toward the corners */
const lipTaper = (x: number) => { const t = Math.min(1, Math.abs(x) / FACE.mouthHalf); return Math.pow(1 - t * t, 0.75); };
/** the bow of the upper lip: the dip at the middle and the peak to each side of it, as parts of the lip's height, and where and how wide */
export const LIP_BOW = { dip: 0.13, dipWide: 0.0042, peak: 0.09, peakAt: 0.0058, peakWide: 0.004 };
/** the upper edge of the upper lip's red: a bow, with a dip in the middle */
function lipTop(x: number): number {
  const a = Math.abs(x);
  const bow = 1 - LIP_BOW.dip * Math.exp(-((a / LIP_BOW.dipWide) ** 2)) + LIP_BOW.peak * Math.exp(-(((a - LIP_BOW.peakAt) / LIP_BOW.peakWide) ** 2));
  return mouthLine(x) + FACE.lipUp * bow * Math.pow(lipTaper(x), 0.9);
}
/** the lower edge of the lower lip's red */
const lipBottom = (x: number) => mouthLine(x) - FACE.lipDown * Math.pow(lipTaper(x), 1.25);

/** how far inside the red of the lips a point of the face is, seen from the front (metres; outside: negative) */
export function lipInside(x: number, y: number): number {
  const a = Math.abs(x);
  return Math.min(lipTop(a) - y, y - lipBottom(a), (FACE.mouthHalf - a) * 0.6);
}

/** how far inside an eyebrow a point of the face is, seen from the front (metres; outside: negative) */
export function browInside(x: number, y: number): number {
  const a = Math.abs(x), B = FACE.brow;
  let best = -1;
  for (let i = 0; i < 2; i++) {
    const p = B[i], q = B[i + 1], dx = q[0] - p[0], dy = q[1] - p[1];
    const t = Math.min(1, Math.max(0, ((a - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy)));
    // (the line between the three is bowed a little, so the brow is an arch and not a corner)
    const bow = (i === 0 ? 0.0010 : 0.0006) * Math.sin(Math.PI * t);
    const d = Math.hypot(a - (p[0] + dx * t), y - (p[1] + dy * t) - bow);
    best = Math.max(best, p[2] + (q[2] - p[2]) * t - d);
  }
  return best;
}

const bell = (...d: number[]) => { let s = 0; for (const v of d) s += v * v; return Math.exp(-s); };
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** what the skin of the face rises (+) or sinks (-) by, over the form under it: lips, the groove over them, the fold of the lid */
function relief(x: number, y: number, z: number): number {
  if (z < 0.045 || y > 0.160 || x > 0.06) return 0;
  let h = 0;
  // the mouth
  if (y < FACE.subnasale[1] + 0.002 && x < 0.034) {
    const m = mouthLine(x), tp = lipTaper(x), top = lipTop(x), bot = lipBottom(x);
    if (x < FACE.mouthHalf) {
      // the red of each lip is a roll. Where the two meet, the rolls come down to one height and
      // level off: a round valley and not a crease, which the face's mesh (2 mm) cannot hold: it
      // came out as a row of teeth. The line itself is painted (skinMaterial.ts).
      const roll = (t: number, c: number) => c * Math.cos(0.5 * Math.PI * t) ** 2 + (1 - c) * Math.sin(Math.PI * t) ** 2;
      if (y >= m && y < top) h += 0.0030 * tp * roll((y - m) / Math.max(top - m, 1e-4), 0.40);
      if (y < m && y > bot) h += 0.0030 * tp * roll((m - y) / Math.max(m - bot, 1e-4), 0.40);
    }
    const reach = ss(FACE.mouthHalf + 0.0015, FACE.mouthHalf - 0.004, x);
    h -= 0.0006 * reach * Math.exp(-(((y - m) / 0.0026) ** 2));
    // the corners are tucked in
    h -= 0.0012 * bell((x - FACE.mouthHalf - 0.0008) / 0.004, (y - m) / 0.004);
    // the hollow under the lower lip
    h -= 0.0012 * bell(x / 0.016, (y - (FACE.mouthY - 0.0172)) / 0.0055);
    // the groove from the nose to the bow of the lip, between two low ridges
    const ph = ss(lipTop(0) - 0.001, lipTop(0) + 0.004, y) * ss(FACE.subnasale[1] + 0.001, FACE.subnasale[1] - 0.004, y);
    h += ph * (-0.0009 * Math.exp(-((x / 0.0030) ** 2)) + 0.0005 * Math.exp(-(((x - 0.0052) / 0.0026) ** 2)));
  }
  // the nostrils: shallow hollows under the wings of the nose (the dark of them is painted: skinMaterial.ts)
  h -= 0.0012 * bell((x - FACE.nostril[0]) / 0.0034, (y - FACE.nostril[1]) / 0.0022, (z - FACE.nostril[2]) / 0.0050);
  // the brow: slight, as a woman's is, no ridge; only that the eye lies a little behind it
  h += 0.0018 * bell((y - 0.1250) / 0.0110) * ss(0.058, 0.034, x);
  // (the fold of the upper lid is painted, not modelled: it is finer than the face's mesh, which made a row of lumps of it)
  return h * ss(0.045, 0.055, z);
}

// ---- the ear ----------------------------------------------------------------------
// A plate that stands off the side of the head, hollowed on its outer face, with a lobe.
const EAR = (() => {
  const tilt = (12 * Math.PI) / 180, flare = (10 * Math.PI) / 180;
  // its axes: across its thickness, up along it, back along it
  const up: V3 = [0, Math.cos(tilt), -Math.sin(tilt)];
  const back: V3 = [Math.sin(flare), -Math.sin(tilt) * Math.cos(flare), -Math.cos(tilt) * Math.cos(flare)];
  const thick: V3 = [up[1] * back[2] - up[2] * back[1], up[2] * back[0] - up[0] * back[2], up[0] * back[1] - up[1] * back[0]];
  return { up, back, thick };
})();
function sdEar(x: number, y: number, z: number): number {
  const c = FACE.ear, dx = x - c[0], dy = y - c[1], dz = z - c[2];
  if (dx * dx + dy * dy + dz * dz > 0.045 * 0.045) return 1;
  const t = dx * EAR.thick[0] + dy * EAR.thick[1] + dz * EAR.thick[2];
  const u = dx * EAR.up[0] + dy * EAR.up[1] + dz * EAR.up[2];
  const b = dx * EAR.back[0] + dy * EAR.back[1] + dz * EAR.back[2];
  // (narrower below than above)
  const w = u > 0 ? 0.0150 : 0.0150 - 0.0045 * Math.min(1, -u / 0.028);
  let d = sdEllipsoid(t, u - 0.002, b - 0.006, 0.0042, 0.0270, w);
  // the hollow of it, open to the side; the rim stands around it
  const hollow = sdEllipsoid(t + 0.0055, u - 0.0045, b - 0.0045, 0.0043, 0.0200, 0.0090);
  d = smax(d, -hollow, 0.0025);
  // the lobe
  d = smin(d, sdEllipsoid(t - 0.0005, u + 0.0245, b - 0.0010, 0.0036, 0.0080, 0.0066), 0.006);
  return d;
}

/** how a nostril is turned from straight fore and aft (its front end toward the middle) */
export const NOSTRIL_TURN = (25 * Math.PI) / 180;
const NOSTRIL_COS = Math.cos(NOSTRIL_TURN), NOSTRIL_SIN = Math.sin(NOSTRIL_TURN);

/** the head on its own, in its frame (x >= 0) */
function head(x: number, y: number, z: number): number {
  let d = sdLoft(SKULL, x, y, z);
  // (over its top the loft does not tell how far off a point is: the round of the cranium does)
  if (y > 0.18) d = Math.min(d, sdEllipsoid(x, y - 0.140, z + 0.0060, 0.0760, 0.088, 0.0880));
  if (z > 0 && y < 0.15) {
    // the fullness about the mouth: it draws back toward the chin
    d = smin(d, sdEllipsoid(x, y - 0.0430, z - 0.0575, 0.0230, 0.0240, 0.0262), 0.016);
    // the cheek: full under the eye, falling away to the jaw
    d = smin(d, sdEllipsoid(x - 0.0340, y - 0.0760, z - 0.0490, 0.0210, 0.0220, 0.0225), 0.022);
    // the chin: a low, broad round
    d = smin(d, sdEllipsoid(x, y - 0.0130, z - 0.0675, 0.0185, 0.0120, 0.0115), 0.014);
    // (and the floor of the mouth behind it, which runs up and back to the throat without a step)
    d = smin(d, sdEllipsoid(x, y - 0.0185, z - 0.0440, 0.0210, 0.0135, 0.0190), 0.014);
    // The nose: a low, narrow ridge that widens downward, a tip that is wider than it is
    // high, a wing each side (the other side's too, where they melt together) and the
    // pillar between the nostrils; the nostrils are hollowed out from below.
    const ridge = sdRoundCone(x, y, z, [0, 0.1090, 0.0795], [0, 0.0735, 0.0935], 0.0036, 0.0052);
    let nose = smin(ridge, sdEllipsoid(x, y - 0.0668, z - 0.0950, 0.0068, 0.0060, 0.0072), 0.008);
    // (what stands between the ridge and the face behind it: without it there is a void inside the nose)
    nose = smin(nose, sdRoundCone(x, y, z, [0, 0.1040, 0.0770], [0, 0.0700, 0.0868], 0.0050, 0.0068), 0.006);
    nose = smin(nose, sdRoundCone(x, y, z, [0, 0.0648, 0.0940], [0, 0.0606, 0.0845], 0.0030, 0.0034), 0.004);
    d = smin(d, nose, 0.010);
    // The wings are joined on more sharply than the rest, so that a crease runs round each of
    // them where it meets the cheek, and a shallower one between it and the tip.
    d = smin(d, sdEllipsoid(x - 0.0100, y - 0.0622, z - 0.0808, 0.0060, 0.0060, 0.0088), 0.0075);
    d = smin(d, sdEllipsoid(x + 0.0100, y - 0.0622, z - 0.0808, 0.0060, 0.0060, 0.0088), 0.0075);
    // The nostrils: long hollows in the underside, between the pillar and the wings, that
    // run toward the tip and toward each other.
    const n = FACE.nostril, nx = x - n[0], nz = z - n[2];
    // (the hollows keep off the middle: where the two met over the pillar they left a void inside the nose)
    d = smax(d, -Math.max(sdEllipsoid(nx * NOSTRIL_COS + nz * NOSTRIL_SIN, y - n[1], nz * NOSTRIL_COS - nx * NOSTRIL_SIN, 0.0024, 0.0028, 0.0038), 0.0030 - x), 0.0040);
    const e = FACE.eye;
    d = smax(d, -sdEllipsoid(x - 0.0168, y - (e[1] + 0.0003), z - (e[2] + 0.0200), 0.0060, 0.0080, 0.0060), 0.007);
    // the lids, over the eyeball
    d = smin(d, sdEllipsoid(x - e[0], y - e[1], z - e[2], FACE.lidRad[0], FACE.lidRad[1], FACE.lidRad[2]), 0.0050);
  }
  d = smin(d, sdEar(x, y, z), 0.007);
  return d - relief(x, y, z);
}

/** distance to the head of the figure at rest, for x >= 0 */
export function sdfHead(x: number, y: number, z: number): number {
  return head(x / S, (y - UP.chin) / S, (z - Z0) / S) * S;
}
