// Procedural body: signed-distance primitives bound to bones.
// Rest pose: Y up, metres, model faces +Z, floor at y = 0.
// Side 0 ("L") is the +X leg, side 1 ("R") is the -X leg.
//
// The shape tables below are written for the default figure of figure.ts. Their heights go
// through ry() and their widths through the figure's scale factors, so another set of knobs
// gives another body without touching the tables.

import { FOOT, H, H0, SLIM, STANCE, WAIST, leanAt, ry, waistShare } from './figure';

export const B = {
  PELVIS: 0,
  THIGH_L: 1,
  SHIN_L: 2,
  FOOT_L: 3,
  THIGH_R: 4,
  SHIN_R: 5,
  FOOT_R: 6,
} as const;
export const NBONES = 7;

/** z of the ankle joint: a little behind the middle of the shin, which leans back from the hip */
const ANKLE_Z = -0.012 + leanAt(H.ankleJoint);
export const DIM = {
  /** x of the vertical axis the torso rings are cast from */
  AX: 0.08,
  Y_TOP: H.top,
  PELVIS: [0, H.hipJoint + 0.03, 0],
  HIP: [STANCE.hip, H.hipJoint, 0.0],
  KNEE: [STANCE.knee, H.kneeJoint, leanAt(H.kneeJoint)],
  ANKLE: [STANCE.ankle, H.ankleJoint, ANKLE_Z],
  /** pivot line of the ankle "elbow" used to fan rings from shin to foot */
  PIVOT_Y: H.ankleJoint + 0.007 * FOOT,
  PIVOT_Z: ANKLE_Z + 0.0528 * FOOT,
  NAVEL_Y: H.navel,
};

// type, bone, k, a(3), b(3), r1, r2, group, minY, maxY, squash
// An ellipsoid keeps in r1 whether its blend is the soft kind (see meet).
// A loft keeps in a its index, its mirror flag and the side of the mid-plane it matters on (0:
// both), in the last of b whether its blend is the soft kind, and in r1, r2 the two heights
// between which its blend fades out (both 0: no fade).
const STRIDE = 15;
const raw: number[] = [];
type Kind = 'pelvis' | 'thigh' | 'shin' | 'foot';

function boneOf(kind: Kind, side: number): number {
  if (kind === 'pelvis') return 0;
  return (kind === 'thigh' ? 1 : kind === 'shin' ? 2 : 3) + side * 3;
}

function pushPrim(type: number, bone: number, k: number, a: number[], b: number[], r1: number, r2: number, group: number, squash = 1) {
  let minY: number, maxY: number;
  if (type === 2) {
    minY = b[0];
    maxY = b[1];
  } else if (type === 1) {
    minY = a[1] - b[1];
    maxY = a[1] + b[1];
  } else {
    minY = Math.min(a[1] - r1, b[1] - r2);
    maxY = Math.max(a[1] + r1, b[1] + r2);
  }
  raw.push(type, bone, k, a[0], a[1], a[2], b[0], b[1], b[2], r1, r2, group, minY, maxY, squash);
}

/** ellipsoid; mirrored to both sides unless central */
function E(kind: Kind, c: number[], r: number[], k = 0.03, central = false, soft = false) {
  const s = soft ? 1 : 0;
  if (central) {
    pushPrim(1, 0, k, c, r, s, 0, 0);
    return;
  }
  const g = kind === 'pelvis' ? 0 : 1;
  pushPrim(1, boneOf(kind, 0), k, c, r, s, 0, g);
  pushPrim(1, boneOf(kind, 1), k, [-c[0], c[1], c[2]], r, s, 0, g === 0 ? 0 : 2);
}

/** round cone between two spheres; mirrored */
function RC(kind: Kind, a: number[], r1: number, b: number[], r2: number, k = 0.03) {
  const g = kind === 'pelvis' ? 0 : 1;
  pushPrim(0, boneOf(kind, 0), k, a, b, r1, r2, g);
  pushPrim(0, boneOf(kind, 1), k, [-a[0], a[1], a[2]], [-b[0], b[1], b[2]], r1, r2, g === 0 ? 0 : 2);
}

// ---- lofted limbs ---------------------------------------------------------
// A loft is a stack of egg-shaped sections along one axis (0: y, the legs;
// 1: z, the foot). Every section has a centre and four radii, one per
// quadrant, so each outline of the limb is drawn as its own smooth curve.
interface Loft {
  axis: number;
  t0: number;
  dt: number;
  n: number;
  d: Float64Array;
  /** min x, y, z, max x, y, z */
  box: number[];
}
const LOFTS: Loft[] = [];
const LS = 9; // centre a, centre b, radius +a, radius -a, radius +b, radius -b, shear, exponent of the -b half, of the +b half

/** smooth curve through keys [t, v1, v2, ...], t ascending */
function curve(keys: number[][], t: number): number[] {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0].slice(1);
  if (t >= keys[n - 1][0]) return keys[n - 1].slice(1);
  let i = 0;
  while (keys[i + 1][0] < t) i++;
  const k0 = keys[Math.max(0, i - 1)], k1 = keys[i], k2 = keys[i + 1], k3 = keys[Math.min(n - 1, i + 2)];
  const h = k2[0] - k1[0], u = (t - k1[0]) / h;
  const u2 = u * u, u3 = u2 * u;
  const out: number[] = [];
  for (let c = 1; c < k1.length; c++) {
    const m1 = i > 0 ? (k2[c] - k0[c]) / (k2[0] - k0[0]) : (k2[c] - k1[c]) / h;
    const m2 = i + 2 < n ? (k3[c] - k1[c]) / (k3[0] - k1[0]) : (k2[c] - k1[c]) / h;
    out.push((2 * u3 - 3 * u2 + 1) * k1[c] + (u3 - 2 * u2 + u) * h * m1 + (-2 * u3 + 3 * u2) * k2[c] + (u3 - u2) * h * m2);
  }
  return out;
}

function makeLoft(axis: number, t0: number, t1: number, sec: (t: number) => number[]): number {
  const dt = 0.001;
  const n = Math.round((t1 - t0) / dt) + 1;
  const d = new Float64Array(n * LS);
  const box = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
  for (let i = 0; i < n; i++) {
    const t = t0 + i * dt;
    const v = sec(t);
    for (let c = 0; c < LS; c++) d[i * LS + c] = c >= 2 && c <= 5 ? Math.max(v[c], 0.0005) : c >= 7 ? v[c] ?? 2 : v[c];
    // An exponent of 2 takes the short way through sdLoft: do not miss it by a rounding error.
    // (No more than a rounding error: snapping from further off leaves a step in the surface
    // where a table eases from another exponent into 2.)
    for (let c = 7; c < LS; c++) if (Math.abs(d[i * LS + c] - 2) < 1e-9) d[i * LS + c] = 2;
    const lean = Math.abs(v[6]) * Math.max(v[2], v[3]);
    const a0 = v[0] - v[3], a1 = v[0] + v[2], b0 = v[1] - v[5] - lean, b1 = v[1] + v[4] + lean;
    const lo = axis === 0 ? [a0, t, b0] : [a0, b0, t];
    const hi = axis === 0 ? [a1, t, b1] : [a1, b1, t];
    for (let c = 0; c < 3; c++) {
      box[c] = Math.min(box[c], lo[c]);
      box[c + 3] = Math.max(box[c + 3], hi[c]);
    }
  }
  LOFTS.push({ axis, t0, dt, n, d, box });
  return LOFTS.length - 1;
}

/** add a loft to both legs */
function LF(kind: Kind, loft: number, k: number, ownSide = 0) {
  const bx = LOFTS[loft].box;
  pushPrim(2, boneOf(kind, 0), k, [loft, 0, ownSide], [bx[1], bx[4], 0], 0, 0, 1);
  pushPrim(2, boneOf(kind, 1), k, [loft, 1, -ownSide], [bx[1], bx[4], 0], 0, 0, 2);
}

function sdLoft(L: Loft, x: number, y: number, z: number): number {
  let t: number, b: number;
  if (L.axis === 0) { t = y; b = z; } else { t = z; b = y; }
  let u = (t - L.t0) / L.dt, e = 0;
  const nm = L.n - 1;
  if (u < 0) { e = -u * L.dt; u = 0; } else if (u > nm) { e = (u - nm) * L.dt; u = nm; }
  let i = u | 0;
  if (i >= nm) i = nm - 1;
  const f = u - i, g = 1 - f, o = i * LS, D = L.d;
  const p = o + LS;
  const da = x - (D[o] * g + D[p] * f);
  const db = b - (D[o + 1] * g + D[p + 1] * f) + (D[o + 6] * g + D[p + 6] * f) * da;
  const ra = da > 0 ? D[o + 2] * g + D[p + 2] * f : D[o + 3] * g + D[p + 3] * f;
  const rb = db > 0 ? D[o + 4] * g + D[p + 4] * f : D[o + 5] * g + D[p + 5] * f;
  const qa = da / ra, qb = db / rb;
  const nb = db < 0 ? D[o + 7] * g + D[p + 7] * f : D[o + 8] * g + D[p + 8] * f;
  let d: number;
  if (nb !== 2) {
    // superellipse quadrant: below 2 it comes to a ridge, above 2 it flattens
    const aa = Math.abs(qa), ab = Math.abs(qb);
    const pa = Math.pow(aa, nb), pb = Math.pow(ab, nb);
    const G = Math.pow(pa + pb, 1 / nb);
    if (G < 1e-6) d = -Math.min(ra, rb);
    else {
      const gn = (pa + pb) / G;
      const ga = pa / Math.max(aa, 1e-9) / ra / gn, gb = pb / Math.max(ab, 1e-9) / rb / gn;
      d = (G - 1) / Math.sqrt(ga * ga + gb * gb);
    }
  } else {
    const k0 = Math.sqrt(qa * qa + qb * qb);
    if (k0 < 1e-6) d = -Math.min(ra, rb);
    else {
      const ga = qa / ra, gb = qb / rb;
      d = (k0 * (k0 - 1)) / Math.sqrt(ga * ga + gb * gb);
    }
  }
  if (e > 0) return d > 0 ? Math.sqrt(d * d + e * e) : e;
  return d;
}

// ---- anatomy ------------------------------------------------------------
const ss01 = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };
const dome = (u: number) => Math.sqrt(Math.max(0, 1 - u * u));
const shrink = (v: number[], g: number) => [v[0], v[1], v[2] * g, v[3] * g, v[4] * g, v[5] * g, v[6], v[7], v[8]];

// The leg and, above it, the trunk, drawn as four outlines from the ankle to past the waist:
// [y, inner x, outer x, back z, front z, where the section is widest (0 back .. 1 front),
//  squareness of the front half, of the back half]
// Squareness 2 is an ellipse; below 2 the section comes to a ridge, above 2 it fills out toward
// a rounded box, which is what a waist and a pelvis are.
//
// Up to the crotch a section is one leg. Above it the inner outline crosses the mid-plane and
// runs out to the far flank, so the sections of the two legs grow into each other until they
// are one and the same: the trunk. The outer outline never changes hands on the way, which is
// what keeps the line from the knee over the hip to the waist a single curve.
const LEG: number[][] = [
  [0.02, 0.0222, 0.0788, -0.0455, 0.0275, 0.58, 2.3],
  [0.06, 0.0222, 0.0788, -0.0455, 0.0275, 0.58, 2.3],
  [0.078, 0.0225, 0.0792, -0.045, 0.027, 0.58, 2.3], // malleoli
  [0.097, 0.0238, 0.0786, -0.0445, 0.0266, 0.57, 2.3],
  [0.115, 0.0246, 0.0784, -0.0445, 0.0268, 0.55, 2.25], // the slimmest point, above the ankle
  [0.14, 0.024, 0.0805, -0.0462, 0.028, 0.51, 2.1],
  [0.17, 0.0218, 0.085, -0.0505, 0.0305, 0.47, 1.95],
  [0.205, 0.018, 0.0915, -0.0575, 0.0335, 0.43, 1.85],
  [0.24, 0.0132, 0.0995, -0.0655, 0.0365, 0.4, 1.82],
  [0.272, 0.0088, 0.1068, -0.0705, 0.0388, 0.385, 1.82],
  [0.302, 0.0066, 0.112, -0.071, 0.04, 0.38, 1.85], // calf: the inner head sits lower and fuller
  [0.325, 0.0078, 0.1122, -0.0685, 0.0415, 0.385, 1.88], // calf: outer head
  [0.348, 0.0102, 0.1108, -0.064, 0.0438, 0.395, 1.92],
  [0.372, 0.0125, 0.1102, -0.0592, 0.0472, 0.41, 1.96],
  [0.391, 0.0138, 0.1102, -0.055, 0.0505, 0.43], // the hollow below the knee
  [0.412, 0.013, 0.1112, -0.0525, 0.0535, 0.45],
  [0.43, 0.0108, 0.1138, -0.0515, 0.0568, 0.46],
  [0.445, 0.0088, 0.1166, -0.052, 0.0592, 0.46], // knee; the kneecap is a shape of its own
  [0.462, 0.0084, 0.119, -0.0535, 0.0604, 0.47],
  [0.482, 0.0088, 0.122, -0.056, 0.0622, 0.47],
  [0.51, 0.009, 0.127, -0.0602, 0.0675, 0.48],
  [0.545, 0.0082, 0.134, -0.066, 0.0748, 0.48],
  [0.6, 0.0062, 0.1458, -0.0748, 0.0842, 0.48],
  [0.65, 0.0046, 0.1542, -0.0796, 0.0882, 0.48],
  [0.7, 0.0034, 0.1622, -0.083, 0.089, 0.48], // fullest part of the front of the thigh
  [0.726, 0.0026, 0.1662, -0.0838, 0.0885, 0.49],
  [0.745, 0.005, 0.1681, -0.0834, 0.0876, 0.5], // a small gap is left right under the crotch
  [0.758, 0.0032, 0.169, -0.083, 0.0868, 0.5],
  [0.772, -0.001, 0.1695, -0.0822, 0.0856, 0.5], // the legs meet
  [0.787, -0.007, 0.1698, -0.0812, 0.0845, 0.5],
  [0.805, -0.02, 0.17, -0.0806, 0.0838, 0.5], // widest point of the hips
  [0.823, -0.05, 0.1698, -0.085, 0.0855, 0.5, 2.04, 2.07],
  [0.842, -0.105, 0.1686, -0.0925, 0.0893, 0.495, 2.08, 2.15],
  [0.86, -0.15, 0.1665, -0.0975, 0.0928, 0.49, 2.12, 2.23],
  [0.875, -0.1643, 0.1643, -0.1, 0.095, 0.485, 2.15, 2.29], // from here up one section spans both sides
  [0.905, -0.1575, 0.1575, -0.1, 0.0978, 0.48, 2.2, 2.32],
  [0.942, -0.1455, 0.1455, -0.0905, 0.099, 0.47, 2.2, 2.28], // the belly is fullest here
  [0.968, -0.1355, 0.1355, -0.087, 0.0977, 0.46, 2.2, 2.28],
  [0.992, -0.1265, 0.1265, -0.0835, 0.0955, 0.46, 2.2, 2.3], // navel
  [1.025, -0.118, 0.118, -0.0778, 0.0926, 0.46, 2.2, 2.3],
  [1.057, -0.114, 0.114, -0.0755, 0.0905, 0.46, 2.2, 2.3], // waist
  [1.085, -0.116, 0.116, -0.0768, 0.0915, 0.46, 2.2, 2.3],
  [1.112, -0.1205, 0.1205, -0.079, 0.093, 0.46, 2.2, 2.3],
  [1.18, -0.13, 0.13, -0.083, 0.096, 0.46, 2.2, 2.3],
];
const LEG_K = LEG.map((r) => {
  const w = SLIM * (1 + (WAIST - 1) * waistShare(r[0]));
  const c = (r[1] + r[2]) / 2, m = r[3] + r[5] * (r[4] - r[3]);
  // the table is drawn on a plumb line; the leg leans back from the hip (figure.ts)
  const y = ry(r[0]), dz = leanAt(y);
  return [y, c + (r[1] - c) * w, c + (r[2] - c) * w, m + (r[3] - m) * w + dz, m + (r[4] - m) * w + dz, r[5], r[6] ?? 2, r[7] ?? 2];
});
const LEG_TOP = LEG_K[LEG_K.length - 1][0];
const KNEE_DOME = 0.05, ANKLE_DOME = 0.04, ANKLE_TOP = H.ankleJoint - 0.009 * FOOT;
const ACH_TOP = ry(0.205), ACH_LEN = ry(0.205) - ry(0.105);
/** from here up the sections of the two legs are one and the same */
const Y_ONE = ry(0.905);
/** where the inner outline of a leg, having crossed the mid-plane, reaches the far flank; and the key below it */
const Y_FLANK = ry(0.875), Y_FLANK0 = ry(0.86);
/** where the thigh hands over to the pelvis, for the posed collider: just below the hip joint */
const Y_HIP = H.hipJoint - 0.03, HIP_DOME = 0.045;

/** distance of the inner outline from the far flank at the key below Y_FLANK, and how fast it changes there */
const FLANK_GAP: number[] = [];
function legSection(y: number): number[] {
  const [xi0, xo, zb, zf, wz, nf, nbk] = curve(LEG_K, y);
  // From the far flank up, the inner outline is the outer one of the other leg, exactly, so the
  // sections of the two legs are one. Below, it leaves the flank with no corner: a corner there
  // is a line across the whole belly, where the front of one leg's section hands over to the other's.
  let xi = xi0;
  if (y >= Y_FLANK) xi = -xo;
  else if (y > Y_FLANK0) {
    if (!FLANK_GAP.length) {
      const e = 1e-6, a = curve(LEG_K, Y_FLANK0), b = curve(LEG_K, Y_FLANK0 + e);
      FLANK_GAP.push(a[0] + a[1], (b[0] + b[1] - a[0] - a[1]) / e);
    }
    const h = Y_FLANK - Y_FLANK0, u = (y - Y_FLANK0) / h, u2 = u * u, u3 = u2 * u;
    xi = -xo + (2 * u3 - 3 * u2 + 1) * FLANK_GAP[0] + (u3 - 2 * u2 + u) * h * FLANK_GAP[1];
  }
  const cb = zb + wz * (zf - zb);
  // toward the ankle the back of the section narrows into the Achilles tendon
  const nb = nbk - 0.38 * ss01((ACH_TOP - y) / ACH_LEN);
  return [(xi + xo) / 2, cb, (xo - xi) / 2, (xo - xi) / 2, zf - cb, cb - zb, 0, nb, nf];
}

/** centre line of the leg at height y: [x, z] */
export function legAxis(y: number): [number, number] {
  const v = legSection(Math.min(H.crotch, Math.max(0.05, y)));
  return [v[0], v[1]];
}

// trunk: one section across both sides
{
  const loft = makeLoft(0, Y_ONE, LEG_TOP, (y) => {
    const v = legSection(y);
    return [0, v[1], v[2], v[2], v[4], v[5], 0, v[7], v[8]];
  });
  const bx = LOFTS[loft].box;
  pushPrim(2, B.PELVIS, 1e-6, [loft, 0, 0], [bx[1], bx[4], 0], 0, 0, 0);
}
// hips: the part of each leg's outlines that belongs to the pelvis. Like the two halves of a
// knee, hip and thigh each round off inside the other, so a bent hip keeps a closed shape.
// On its own side of the mid-plane each of the two contains the other, which the collider uses.
LF('pelvis', makeLoft(0, Y_HIP - HIP_DOME, Y_ONE + 0.004, (y) =>
  shrink(legSection(y), y < Y_HIP ? dome((Y_HIP - y) / HIP_DOME) : 1)), 1e-6, 1);
// thigh: rounds off just below the knee so a bent knee keeps its cap
LF('thigh', makeLoft(0, DIM.KNEE[1] - KNEE_DOME, Y_HIP + HIP_DOME, (y) =>
  shrink(legSection(y), y < DIM.KNEE[1] ? dome((DIM.KNEE[1] - y) / KNEE_DOME) : y > Y_HIP ? dome((y - Y_HIP) / HIP_DOME) : 1)), 1e-6);

// The mound between the tops of the thighs, running up into the lower belly:
// [y, half width, back z, front z, where the section is widest, squareness of the back, of the front]
// It blends softly into the thighs, which leaves the two creases of the groin. Higher up it
// lies inside the belly and its blend fades to nothing. The fade is a long one and the blend of
// the soft kind: the mound has to come out of the belly as one slow curve, or the place where
// it starts shows as a crease across the lower belly.
const MOUND: number[][] = [
  [0.757, 0.008, -0.02, 0.022, 0.5, 2, 2],
  [0.768, 0.024, -0.04, 0.042, 0.5, 2, 2],
  [0.785, 0.042, -0.058, 0.06, 0.5, 2, 2],
  [0.803, 0.06, -0.073, 0.0735, 0.5, 2, 2],
  [0.822, 0.08, -0.083, 0.0815, 0.5, 2, 2],
  [0.842, 0.1, -0.088, 0.0855, 0.5, 2, 2],
  [0.862, 0.112, -0.09, 0.0865, 0.5, 2, 2],
  [0.885, 0.115, -0.088, 0.085, 0.49, 2, 2],
];
{
  const K = MOUND.map((r) => {
    const mid = r[2] + r[4] * (r[3] - r[2]);
    return [ry(r[0]), r[1] * SLIM, mid + (r[2] - mid) * SLIM, mid + (r[3] - mid) * SLIM, r[4], r[5], r[6]];
  });
  const loft = makeLoft(0, K[0][0], K[K.length - 1][0], (y) => {
    const [hw, zb, zf, wz, nb, nf] = curve(K, y);
    const cb = zb + wz * (zf - zb);
    return [0, cb, hw, hw, zf - cb, cb - zb, 0, nb, nf];
  });
  const bx = LOFTS[loft].box;
  pushPrim(2, B.PELVIS, 0.045, [loft, 0, 0], [bx[1], bx[4], 1], ry(0.76), ry(0.905), 0);
}

// Buttocks: each a shape of its own, lying on the back of the hips:
// [y, x of its ridge, reach toward the cleft, reach toward the flank, back z]
// It overhangs the back of the thigh, which leaves the fold under it; toward the waist it sinks
// back into the trunk over a long slope, moving outward as it goes, so the small of the back
// stays flat between the two; and the two meet in the cleft.
const BUTT: number[][] = [
  [0.726, 0.06, 0.032, 0.058, -0.04],
  [0.735, 0.06, 0.034, 0.066, -0.071],
  [0.748, 0.06, 0.04, 0.074, -0.0916],
  [0.762, 0.06, 0.052, 0.083, -0.1047],
  [0.78, 0.06, 0.066, 0.093, -0.1154],
  [0.8, 0.06, 0.073, 0.101, -0.122],
  [0.834, 0.06, 0.074, 0.105, -0.1245], // fullest
  [0.875, 0.066, 0.07, 0.095, -0.119],
  [0.905, 0.073, 0.066, 0.08, -0.1055],
  [0.942, 0.082, 0.062, 0.058, -0.083],
  [0.968, 0.088, 0.056, 0.042, -0.072],
  [0.992, 0.092, 0.05, 0.03, -0.06],
  [1.015, 0.095, 0.044, 0.02, -0.044],
  [1.04, 0.097, 0.038, 0.012, -0.02],
];
{
  const yb = ry(0.834);
  const K = BUTT.map((r) => [
    // below its fullest point the buttock keeps its own height, whatever the legs do
    r[0] < 0.834 ? yb - (0.834 - r[0]) * ((H.buttock - H.furrow) / (H0.buttock - H0.furrow)) : ry(r[0]),
    r[1] * SLIM, r[2] * SLIM, r[3] * SLIM, r[4] * SLIM,
  ]);
  const loft = makeLoft(0, K[0][0], K[K.length - 1][0], (y) => {
    const [cx, ri, ro, zb] = curve(K, y);
    return [cx, 0, ro, ri, 0.03, -zb, 0, 2, 2];
  });
  const bx = LOFTS[loft].box;
  pushPrim(2, B.PELVIS, 0.022, [loft, 0, 0], [bx[1], bx[4], 0], 0, 0, 0);
  pushPrim(2, B.PELVIS, 0.022, [loft, 1, 0], [bx[1], bx[4], 0], 0, 0, 0);
}

// shin: the same outlines continue, so the two halves meet without a seam
LF('shin', makeLoft(0, ANKLE_TOP - ANKLE_DOME, DIM.KNEE[1] + KNEE_DOME, (y) =>
  shrink(legSection(y), y > DIM.KNEE[1] ? dome((y - DIM.KNEE[1]) / KNEE_DOME) : y < ANKLE_TOP ? dome((ANKLE_TOP - y) / ANKLE_DOME) : 1)), 1e-6);
// kneecap: a soft, rounded plate in the middle of the front of the knee. It comes after the shin
// so that it blends into both halves of the knee alike.
{
  const zf = curve(LEG_K, H.patella)[3];
  // (set a little high: with the hollow under the knee, the proudest point comes out lower than the plate's middle)
  // Its blend is the soft kind: the hollow under the knee runs out into the shin with no line.
  E('thigh', [STANCE.knee + 0.001, H.patella + 0.005, zf - 0.0095], [0.0235, 0.027, 0.0125], 0.021, false, true);
}
const AXK = DIM.ANKLE[0], AZK = DIM.ANKLE[2];
// the outer ankle bone sits lower and further back than the inner one
E('shin', [AXK + 0.0235 * FOOT, H.malleolusOut, AZK - 0.006 * FOOT], [0.0105 * FOOT, 0.021 * FOOT, 0.014 * FOOT], 0.012);
E('shin', [AXK - 0.0235 * FOOT, H.malleolusIn, AZK + 0.006 * FOOT], [0.0105 * FOOT, 0.022 * FOOT, 0.015 * FOOT], 0.012);

// The foot, relative to the ankle, as outlines along its length:
// [z, inner x, outer x, sole y, top y, ridge (0 inner .. 1 outer), widest height (0 sole .. 1 top), tilt,
//  squareness of the sole, of the top]
// The tilt lifts the inner border (the arch) and lets the top slope away to the outside.
const FOOT_T: number[][] = [
  [-0.0495, -0.0265, 0.0308, 0.0, 0.068, 0.48, 0.36, 0.0, 2.25, 2],
  [-0.021, -0.0265, 0.0308, 0.0, 0.068, 0.48, 0.36, 0.0, 2.25, 2], // heel: tall, so it runs up into the Achilles tendon
  [0.0, -0.029, 0.0335, 0.0, 0.068, 0.46, 0.35, 0.05, 2.25, 2],
  [0.0265, -0.0325, 0.038, 0.004, 0.0655, 0.42, 0.33, 0.2, 2.25, 2],
  [0.053, -0.0335, 0.042, 0.0065, 0.06, 0.38, 0.32, 0.32, 2.25, 2.05], // top of the arch
  [0.079, -0.035, 0.0465, 0.0055, 0.0525, 0.36, 0.33, 0.26, 2.4, 2.2],
  [0.1035, -0.0378, 0.051, 0.002, 0.048, 0.34, 0.37, 0.12, 2.7, 2.45], // little-toe joint
  [0.116, -0.0403, 0.0495, 0.001, 0.0435, 0.33, 0.4, 0.08, 2.8, 2.55],
  [0.1265, -0.041, 0.043, 0.0008, 0.0385, 0.33, 0.43, 0.05, 2.8, 2.55], // big-toe joint
  [0.141, -0.0398, 0.0325, 0.001, 0.0298, 0.35, 0.46, 0.03, 2.6, 2.4], // from here the body ends in a slanted row of knuckles
  [0.1525, -0.0385, 0.0197, 0.0015, 0.0255, 0.4, 0.48, 0.01, 2.4, 2.2], // its edge is the webs between the toes
  [0.1615, -0.037, 0.0046, 0.002, 0.0228, 0.46, 0.5, 0.0, 2.25, 2],
].map((r) => [r[0] * FOOT, r[1] * FOOT, r[2] * FOOT, r[3] * FOOT, r[4] * FOOT, r[5], r[6], r[7], r[8], r[9]]);
const HEEL_DOME = 0.0285 * FOOT, HEEL_AT = -0.021 * FOOT, FRONT_DOME = 0.0105 * FOOT, FRONT_AT = 0.151 * FOOT;
function footSection(z: number): number[] {
  const zr = z - AZK;
  const [xm, xl, yb, yt, px, hy, tilt, ns, nt] = curve(FOOT_T, zr);
  const g = zr < HEEL_AT ? dome((HEEL_AT - zr) / HEEL_DOME) : zr > FRONT_AT ? dome((zr - FRONT_AT) / FRONT_DOME) : 1;
  const ca = AXK + xm + px * (xl - xm), cb = yb + hy * (yt - yb);
  return [ca, cb, (AXK + xl - ca) * g, (ca - AXK - xm) * g, (yt - cb) * g, (cb - yb) * g, tilt, ns, nt];
}
const FOOT0 = raw.length / STRIDE;
LF('foot', makeLoft(1, AZK + HEEL_AT - HEEL_DOME, AZK + FRONT_AT + FRONT_DOME, footSection), 0.018);

// Toes, big toe first: base [x, y, z] and radius, tip [x, y, z] and radius, and the z where
// the toe leaves the foot. x and z are relative to the ankle. Toes are a little flatter than round.
const TOE_SQUASH = 0.86;
/** reach of the blend between a toe and whatever it touches */
export const TOE_K = 0.005;
const TOE_DEF: number[][] = [
  [-0.025, 0.0123, 0.1246, 0.0128, -0.0224, 0.0104, 0.1845, 0.0114, 0.1495],
  [-0.0045, 0.0102, 0.1288, 0.0088, -0.0026, 0.0073, 0.1818, 0.0079, 0.1516],
  [0.0105, 0.0098, 0.1246, 0.0084, 0.0126, 0.0069, 0.1731, 0.0075, 0.1453],
  [0.0245, 0.0094, 0.1161, 0.008, 0.0271, 0.0066, 0.1613, 0.0072, 0.1358],
  [0.0375, 0.0089, 0.1056, 0.0078, 0.0406, 0.0062, 0.1469, 0.007, 0.1222],
].map((r) => r.map((v) => v * FOOT));
export interface Toe {
  bx: number; by: number; bz: number; rb: number;
  tx: number; ty: number; tz: number; rt: number;
  /** z of the first mesh row that belongs to this toe alone */
  zs: number;
}
/** toes of the +X foot in body coordinates */
export const TOES: Toe[] = TOE_DEF.map((t) => ({
  bx: AXK + t[0], by: t[1], bz: AZK + t[2], rb: t[3],
  tx: AXK + t[4], ty: t[5], tz: AZK + t[6], rt: t[7],
  zs: AZK + t[8],
}));
/**
 * The line of the knuckles of the +X foot at rest, where the toes bend: it runs askew, from the
 * knuckle of the big toe back to that of the little one. (The toes are set a little in front.)
 * It is taken at the height of the sole, not of the joints: the foot rolls over the ball of
 * it, and the pads of the toes stay on the floor as it does.
 */
export const KNUCKLES = (() => {
  const a = TOES[0], b = TOES[4];
  const p = [a.bx - 0.004, 0.001, a.bz - 0.002], q = [b.bx + 0.004, 0.001, b.bz - 0.002];
  const l = Math.hypot(q[0] - p[0], q[2] - p[2]);
  const dir = [(q[0] - p[0]) / l, 0, (q[2] - p[2]) / l];
  // level, square to the line, toward the toes
  return { at: p, dir, ahead: [-dir[2], 0, dir[0]] };
})();
/** how far in front of its knuckles a place on a foot lies at rest (behind them: negative) */
export function aheadOfKnuckles(x: number, z: number): number {
  const k = KNUCKLES;
  return (Math.abs(x) - k.at[0]) * k.ahead[0] + (z - k.at[2]) * k.ahead[2];
}
const TOE0 = raw.length / STRIDE;
for (const t of TOES) {
  for (let side = 0; side < 2; side++) {
    const m = side ? -1 : 1;
    // the round cone lives in a space stretched along y; scaling the distance back squashes it
    pushPrim(3, boneOf('foot', side), TOE_K, [m * t.bx, t.by, t.bz], [m * t.tx, t.by + (t.ty - t.by) / TOE_SQUASH, t.tz], t.rb, t.rt, side + 1, TOE_SQUASH);
  }
}

export const PRIMS = new Float64Array(raw);
export const NPRIM = raw.length / STRIDE;
const P = PRIMS;
/**
 * Boxes around the round cones [min x, y, z, max x, y, z], and the factor that turns a gap to
 * the box into a lower bound of the cone's distance. Far from its box a cone cannot change the
 * blend, so it need not be measured.
 */
const BOX = new Float64Array(NPRIM * 7);
for (let p = 0, o = 0; p < NPRIM; p++, o += STRIDE) {
  if (P[o] !== 0 && P[o] !== 3) continue;
  const q = P[o] === 3 ? P[o + 14] : 1, r1 = P[o + 9], r2 = P[o + 10];
  for (let c = 0; c < 3; c++) {
    // a squashed cone is a round one in a space stretched along y, about the y of its first end
    const s = c === 1 ? q : 1, a = P[o + 3 + c], b = a + (P[o + 6 + c] - a) * s;
    BOX[p * 7 + c] = Math.min(a - r1 * s, b - r2 * s);
    BOX[p * 7 + 3 + c] = Math.max(a + r1 * s, b + r2 * s);
  }
  BOX[p * 7 + 6] = q;
}

function sdRoundCone(
  px: number, py: number, pz: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  r1: number, r2: number,
): number {
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const pax = px - ax, pay = py - ay, paz = pz - az;
  const y = pax * bax + pay * bay + paz * baz;
  const z = y - l2;
  const qx = pax * l2 - bax * y, qy = pay * l2 - bay * y, qz = paz * l2 - baz * y;
  const x2 = qx * qx + qy * qy + qz * qz;
  const y2 = y * y * l2;
  const z2 = z * z * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
  return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}

function sdEllipsoid(px: number, py: number, pz: number, rx: number, ry: number, rz: number): number {
  const ax = px / rx, ay = py / ry, az = pz / rz;
  const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
  const bx = ax / rx, by = ay / ry, bz = az / rz;
  const k1 = Math.sqrt(bx * bx + by * by + bz * bz);
  if (k1 < 1e-9) return -Math.min(rx, ry, rz);
  return (k0 * (k0 - 1)) / k1;
}

function sdfPrim(o: number, x: number, y: number, z: number): number {
  if (P[o] === 2) return sdLoft(LOFTS[P[o + 3]], P[o + 4] ? -x : x, y, z);
  if (P[o] === 1) return sdEllipsoid(x - P[o + 3], y - P[o + 4], z - P[o + 5], P[o + 6], P[o + 7], P[o + 8]);
  if (P[o] === 3) {
    const q = P[o + 14];
    return q * sdRoundCone(x, P[o + 4] + (y - P[o + 4]) / q, z, P[o + 3], P[o + 4], P[o + 5], P[o + 6], P[o + 7], P[o + 8], P[o + 9], P[o + 10]);
  }
  return sdRoundCone(x, y, z, P[o + 3], P[o + 4], P[o + 5], P[o + 6], P[o + 7], P[o + 8], P[o + 9], P[o + 10]);
}

/**
 * Two shapes joined: where their distances d and di come within k of each other the surface
 * is rounded between them, by k / 4 at most. The rounding of a plain primitive ends in a
 * change of curvature, which shows as a line in a highlight; a soft one (an ellipsoid or a loft
 * marked so) ends with no such change, and for the same depth it reaches half as far again.
 */
function meet(d: number, di: number, k: number, o: number): number {
  const h = Math.max(k - Math.abs(d - di), 0) / k;
  const soft = P[o] === 1 ? P[o + 9] === 1 : P[o] === 2 && P[o + 8] === 1;
  return Math.min(d, di) - (soft ? h * h * h * k * (1 / 6) : h * h * k * 0.25);
}

/**
 * Reach of a primitive's blend at height y. A loft can fade it out toward a height from which
 * it lies inside the shapes around it: there a blend would only push the surface out.
 */
function kOf(o: number, y: number): number {
  const k = P[o + 2], y1 = P[o + 10];
  if (y1 <= 0 || P[o] !== 2) return k;
  const u = (y1 - y) / (y1 - P[o + 9]);
  return u >= 1 ? k : u <= 0 ? 1e-6 : Math.max(1e-6, k * u * u * (3 - 2 * u));
}

/** distance to one primitive on its own, in rest-pose coordinates (for the development views) */
export function sdfPart(p: number, x: number, y: number, z: number): number {
  return sdfPrim(p * STRIDE, x, y, z);
}

const NAVEL = { z: 0, ready: false };

/**
 * Rest-pose body distance. mask bit 1 includes the +X leg, bit 2 the -X leg;
 * pelvis primitives are always included.
 */
export function sdfRest(x: number, y: number, z: number, mask: number, noToes = false): number {
  let d = 1e9;
  for (let p = 0, o = 0; p < NPRIM; p++, o += STRIDE) {
    const g = P[o + 11];
    if (g !== 0 && !(mask & g)) continue;
    if (noToes && P[o] === 3) continue;
    if (y < P[o + 12] - 0.07 || y > P[o + 13] + 0.07) continue;
    const b = p * 7, q = BOX[b + 6];
    if (q > 0) {
      const gap = Math.max(BOX[b] - x, x - BOX[b + 3], BOX[b + 1] - y, y - BOX[b + 4], BOX[b + 2] - z, z - BOX[b + 5]);
      if ((gap > 0 ? gap * q : gap) >= d + P[o + 2]) continue;
    }
    d = meet(d, sdfPrim(o, x, y, z), kOf(o, y), o);
  }
  if (NAVEL.ready && y > DIM.NAVEL_Y - 0.04 && y < DIM.NAVEL_Y + 0.04 && z > 0.04 && x > -0.05 && x < 0.05) {
    const dx = x, dy = (y - DIM.NAVEL_Y) * 0.8, dz = z - NAVEL.z;
    // (a shallow dimple: the navel itself is finer than the mesh and is drawn by the skin shader, bellyH)
    const dn = Math.sqrt(dx * dx + dy * dy + dz * dz) - 0.011;
    const k = 0.012;
    const a = -d, b = dn;
    const h = Math.max(k - Math.abs(a - b), 0) / k;
    d = -(Math.min(a, b) - h * h * k * 0.25);
  }
  return d;
}

export function sdfSide(x: number, y: number, z: number): number {
  return sdfRest(x, y, z, 1);
}

/** the +X foot on its own: equal to the body's distance wherever nothing but the foot is near */
export function sdfFoot(x: number, y: number, z: number): number {
  let d = sdfPrim(FOOT0 * STRIDE, x, y, z);
  for (let t = 0; t < 5; t++) {
    const o = (TOE0 + 2 * t) * STRIDE;
    const di = sdfPrim(o, x, y, z);
    const k = P[o + 2];
    const h = Math.max(k - Math.abs(d - di), 0) / k;
    d = Math.min(d, di) - h * h * k * 0.25;
  }
  return d;
}

/** distance to one toe of the +X foot on its own (0 is the big toe) */
export function sdToe(k: number, x: number, y: number, z: number): number {
  return sdfPrim((TOE0 + 2 * k) * STRIDE, x, y, z);
}

// locate the navel on the front midline
{
  let lo = 0, hi = 0.25;
  for (let i = 0; i < 30; i++) {
    const m = (lo + hi) / 2;
    if (sdfRest(0, DIM.NAVEL_Y, m, 3) < 0) lo = m;
    else hi = m;
  }
  NAVEL.z = lo + 0.0078;
  NAVEL.ready = true;
}

/** the posed collider does not measure beyond this distance */
const FAR = 0.03;

/**
 * A distance kept on a grid, and worked out there only where it is asked for: what cloth asks
 * of the body it lies on, it asks again and again in the same few places.
 */
class DistGrid {
  private g: Float32Array;
  private nx: number;
  private ny: number;
  private nxy: number;
  private mx: number;
  private my: number;
  private mz: number;
  private inv: number;
  /** corners worked out so far */
  filled = 0;

  constructor(
    private x0: number, private y0: number, private z0: number,
    x1: number, y1: number, z1: number,
    private cell: number,
    private fn: (x: number, y: number, z: number) => number,
  ) {
    this.inv = 1 / cell;
    this.nx = Math.ceil((x1 - x0) / cell) + 1;
    this.ny = Math.ceil((y1 - y0) / cell) + 1;
    const nz = Math.ceil((z1 - z0) / cell) + 1;
    this.nxy = this.nx * this.ny;
    this.mx = this.nx - 1; this.my = this.ny - 1; this.mz = nz - 1;
    this.g = new Float32Array(this.nxy * nz).fill(NaN);
  }

  get bytes() {
    return this.g.byteLength;
  }

  /**
   * The distance at a point, between the corners of its cell; NaN where the grid does not reach
   * (`pad` cells in from its edge already: a caller that goes on to ask a little to the side of
   * a point, with no pad, is then still inside).
   *
   * (Kept short, and what is seldom needed in fill(): this is asked thousands of times a step,
   * and a short function is worked into the one that calls it.)
   */
  at(x: number, y: number, z: number, pad: number): number {
    const fx = (x - this.x0) * this.inv, fy = (y - this.y0) * this.inv, fz = (z - this.z0) * this.inv;
    if (!(fx >= pad && fy >= pad && fz >= pad && fx < this.mx - pad && fy < this.my - pad && fz < this.mz - pad)) return NaN;
    const ix = fx | 0, iy = fy | 0, iz = fz | 0;
    const G = this.g, nx = this.nx, i = ix + nx * iy + this.nxy * iz, j = i + this.nxy;
    const tx = fx - ix, ty = fy - iy, tz = fz - iz;
    const a = G[i], c = G[i + nx], e = G[j], g = G[j + nx];
    const ab = a + (G[i + 1] - a) * tx, cd = c + (G[i + nx + 1] - c) * tx, ef = e + (G[j + 1] - e) * tx, gh = g + (G[j + nx + 1] - g) * tx;
    const lo = ab + (cd - ab) * ty, hi = ef + (gh - ef) * ty;
    const v = lo + (hi - lo) * tz;
    // (not a number: one of the corners has not been asked for yet)
    return v === v ? v : this.fill(ix, iy, iz, tx, ty, tz);
  }

  /** work out the corners of a cell that nobody has asked for yet, and the distance between them */
  private fill(ix: number, iy: number, iz: number, tx: number, ty: number, tz: number): number {
    const { g: G, nx, x0, y0, z0, cell, fn } = this;
    const i = ix + nx * iy + this.nxy * iz, j = i + this.nxy;
    const X = x0 + ix * cell, Y = y0 + iy * cell, Z = z0 + iz * cell, X1 = X + cell, Y1 = Y + cell, Z1 = Z + cell;
    let a = G[i], b = G[i + 1], c = G[i + nx], d = G[i + nx + 1], e = G[j], f = G[j + 1], g = G[j + nx], h = G[j + nx + 1];
    let k = 0;
    // (a corner counts as the grid keeps it, rounded: the first to ask is told what the next will be)
    if (a !== a) { G[i] = fn(X, Y, Z); a = G[i]; k++; }
    if (b !== b) { G[i + 1] = fn(X1, Y, Z); b = G[i + 1]; k++; }
    if (c !== c) { G[i + nx] = fn(X, Y1, Z); c = G[i + nx]; k++; }
    if (d !== d) { G[i + nx + 1] = fn(X1, Y1, Z); d = G[i + nx + 1]; k++; }
    if (e !== e) { G[j] = fn(X, Y, Z1); e = G[j]; k++; }
    if (f !== f) { G[j + 1] = fn(X1, Y, Z1); f = G[j + 1]; k++; }
    if (g !== g) { G[j + nx] = fn(X, Y1, Z1); g = G[j + nx]; k++; }
    if (h !== h) { G[j + nx + 1] = fn(X1, Y1, Z1); h = G[j + nx + 1]; k++; }
    this.filled += k;
    const ab = a + (b - a) * tx, cd = c + (d - c) * tx, ef = e + (f - e) * tx, gh = g + (h - g) * tx;
    const lo = ab + (cd - ab) * ty, hi = ef + (gh - ef) * ty;
    return lo + (hi - lo) * tz;
  }
}

/** cells of the grids the collider keeps (metres); how far past FAR they are exact */
const GRID_CELL = 0.004, GRID_FAR = FAR + 0.008;

/**
 * Posed collider: every primitive follows its bone rigidly. Used by the skirt.
 */
export class BodyCollider {
  private boneStart = new Int32Array(NBONES + 1);
  private order = new Int32Array(NPRIM);
  private bc = new Float64Array(NBONES * 3);
  private br = new Float64Array(NBONES);
  private wc = new Float64Array(NBONES * 3);
  // bounding sphere of every primitive, indexed like `order`
  private pc = new Float64Array(NPRIM * 3);
  private pr = new Float64Array(NPRIM);
  private loc = new Float64Array(NBONES * 3);
  private nearO = new Int32Array(NPRIM);
  private nearB = new Int32Array(NPRIM);
  private nearN = new Int32Array(NPRIM);
  private nearD = new Float64Array(NPRIM);
  private nNear = 0;
  /**
   * What cloth is asked of most, on grids (see DistGrid): the pelvis with all that is on it,
   * joined, where a skirt hangs; and per primitive (indexed like `order`) the upper thigh.
   */
  private whole: DistGrid;
  /** the height its grid reaches up to (below that, a point the grid does not reach is far from the pelvis) */
  private wholeTop: number;
  private part: (DistGrid | undefined)[] = [];
  /** the grid of the upper thigh, and per leg whether it is looked at in a mirror */
  private thigh: DistGrid | undefined;
  private thighFlip = [false, false];
  /** which primitive (of `order`) the loft of each thigh is */
  private thighN = [-1, -1];
  /**
   * Per leg the box, in the room, round everything of it but the loft of its thigh (knee, shin,
   * foot), as far out as any of that is looked at from: a point outside both has only the
   * pelvis and the two thighs to ask (sdf). Set by frame().
   */
  private others = new Float64Array(12);
  private quick = false;
  /** set to false to go the long way always (for checking the short one against it) */
  short = true;
  /** the pelvis as a whole at the point of the last sdf() call, where its grid reaches (else NaN) */
  private pd = NaN;
  /** set to false to measure everything afresh every time (for checking the grids against it) */
  grids = true;
  /** bone that produced the smallest distance in the last sdf() call */
  lastBone = 0;
  /** gradient written by gradient() */
  gx = 0;
  gy = 0;
  gz = 0;

  // current bone transforms (set by bind)
  private o!: Float64Array;
  private R!: Float64Array;
  private ro!: Float64Array;

  constructor() {
    let n = 0;
    let box0 = [0, 0, 0, 0, 0, 0];
    for (let b = 0; b < NBONES; b++) {
      this.boneStart[b] = n;
      let minx = 1e9, miny = 1e9, minz = 1e9, maxx = -1e9, maxy = -1e9, maxz = -1e9;
      for (let p = 0; p < NPRIM; p++) {
        const o = p * STRIDE;
        if (P[o + 1] !== b) continue;
        const pts: number[][] = [];
        if (P[o] === 2) {
          const bx = LOFTS[P[o + 3]].box;
          const x0 = P[o + 4] ? -bx[3] : bx[0], x1 = P[o + 4] ? -bx[0] : bx[3];
          pts.push([x0, bx[1], bx[2]], [x1, bx[4], bx[5]]);
          this.pc[n * 3] = (x0 + x1) / 2; this.pc[n * 3 + 1] = (bx[1] + bx[4]) / 2; this.pc[n * 3 + 2] = (bx[2] + bx[5]) / 2;
          this.pr[n] = 0.5 * Math.hypot(x1 - x0, bx[4] - bx[1], bx[5] - bx[2]);
        } else if (P[o] === 1) {
          pts.push([P[o + 3] - P[o + 6], P[o + 4] - P[o + 7], P[o + 5] - P[o + 8]]);
          pts.push([P[o + 3] + P[o + 6], P[o + 4] + P[o + 7], P[o + 5] + P[o + 8]]);
          this.pc[n * 3] = P[o + 3]; this.pc[n * 3 + 1] = P[o + 4]; this.pc[n * 3 + 2] = P[o + 5];
          this.pr[n] = Math.max(P[o + 6], P[o + 7], P[o + 8]);
        } else {
          const r1 = P[o + 9], r2 = P[o + 10];
          pts.push([P[o + 3] - r1, P[o + 4] - r1, P[o + 5] - r1], [P[o + 3] + r1, P[o + 4] + r1, P[o + 5] + r1]);
          pts.push([P[o + 6] - r2, P[o + 7] - r2, P[o + 8] - r2], [P[o + 6] + r2, P[o + 7] + r2, P[o + 8] + r2]);
          this.pc[n * 3] = (P[o + 3] + P[o + 6]) / 2; this.pc[n * 3 + 1] = (P[o + 4] + P[o + 7]) / 2; this.pc[n * 3 + 2] = (P[o + 5] + P[o + 8]) / 2;
          this.pr[n] = 0.5 * Math.hypot(P[o + 3] - P[o + 6], P[o + 4] - P[o + 7], P[o + 5] - P[o + 8]) + Math.max(r1, r2);
        }
        this.order[n++] = o;
        for (const q of pts) {
          minx = Math.min(minx, q[0]); maxx = Math.max(maxx, q[0]);
          miny = Math.min(miny, q[1]); maxy = Math.max(maxy, q[1]);
          minz = Math.min(minz, q[2]); maxz = Math.max(maxz, q[2]);
        }
      }
      this.bc[b * 3] = (minx + maxx) / 2;
      this.bc[b * 3 + 1] = (miny + maxy) / 2;
      this.bc[b * 3 + 2] = (minz + maxz) / 2;
      this.br[b] = 0.5 * Math.hypot(maxx - minx, maxy - miny, maxz - minz);
      if (b === 0) box0 = [minx, miny, minz, maxx, maxy, maxz];
    }
    this.boneStart[NBONES] = n;

    // The pelvis from under the buttocks to over the waist (a point of it stands as it does at
    // rest). To the sides, to the front and back and underneath, the grid goes as far as the
    // pelvis is measured at all: a point it does not reach there is far from the pelvis.
    {
      const pad = GRID_FAR + 0.012 + 2 * GRID_CELL, y0 = Math.min(H.crotch - 0.14, box0[1] - pad), y1 = H.abdomen + 0.04;
      this.whole = new DistGrid(box0[0] - pad, y0, box0[2] - pad, box0[3] + pad, y1, box0[5] + pad, GRID_CELL,
        (x, y, z) => this.fold(0, x, y, z, GRID_FAR));
      this.wholeTop = y0 + (Math.ceil((y1 - y0) / GRID_CELL) - 0.5) * GRID_CELL;
    }
    // the upper thighs: one loft for both, which the right one looks at in a mirror
    let thigh: DistGrid | undefined;
    for (const b of [B.THIGH_L, B.THIGH_R]) {
      for (let k = this.boneStart[b]; k < this.boneStart[b + 1]; k++) {
        const po = this.order[k];
        if (P[po] !== 2) continue;
        const L = LOFTS[P[po + 3]], bx = L.box, pad = FAR + 0.012;
        thigh ??= new DistGrid(bx[0] - pad, H.crotch - 0.18, bx[2] - pad, bx[3] + pad, bx[4] + pad, bx[5] + pad, GRID_CELL,
          (x, y, z) => sdLoft(L, x, y, z));
        this.part[k] = thigh;
        this.thighFlip[b === B.THIGH_L ? 0 : 1] = P[po + 4] !== 0;
        this.thighN[b === B.THIGH_L ? 0 : 1] = k;
      }
    }
    this.thigh = thigh;
  }

  /** memory the grids take, and how much of them has been worked out */
  get gridStats() {
    const all = [this.whole, ...new Set(this.part.filter((g) => g))] as DistGrid[];
    return { bytes: all.reduce((s, g) => s + g.bytes, 0), filled: all.reduce((s, g) => s + g.filled, 0) };
  }

  /**
   * The primitives of one bone joined, at a point of that bone at rest: as sdf() joins them,
   * exact up to `cap` and never more than it.
   */
  private fold(b: number, lx: number, ly: number, lz: number, cap: number): number {
    const pc = this.pc, pr = this.pr;
    let d = 1e9;
    for (let n = this.boneStart[b], end = this.boneStart[b + 1]; n < end; n++) {
      const po = this.order[n];
      const reach = (d < cap ? d : cap) + P[po + 2] + 0.006;
      const qx = lx - pc[n * 3], qy = ly - pc[n * 3 + 1], qz = lz - pc[n * 3 + 2];
      const lim = reach + pr[n];
      if (qx * qx + qy * qy + qz * qz > lim * lim) continue;
      if (P[po] === 2) {
        if (ly < P[po + 12] - reach || ly > P[po + 13] + reach || lx * P[po + 5] < 0) continue;
        const bx = LOFTS[P[po + 3]].box, mx = P[po + 4] ? -lx : lx;
        if (mx < bx[0] - reach || mx > bx[3] + reach || lz < bx[2] - reach || lz > bx[5] + reach) continue;
      }
      d = meet(d, sdfPrim(po, lx, ly, lz), kOf(po, ly), po);
    }
    return d < cap ? d : cap;
  }

  /** one primitive (the n-th of `order`) at a point of its bone at rest: from its grid where it has one */
  private prim(n: number, po: number, lx: number, ly: number, lz: number, pad: number): number {
    const g = this.part[n];
    if (g !== undefined && this.grids) {
      const v = g.at(P[po + 4] ? -lx : lx, ly, lz, pad);
      if (v === v) return v;
    }
    return sdfPrim(po, lx, ly, lz);
  }

  bind(origin: Float64Array, rot: Float64Array, restOrigin: Float64Array) {
    this.o = origin;
    this.R = rot;
    this.ro = restOrigin;
    this.frame();
  }

  /** where the bounding spheres of the bones are in the room: to be called when the bones have moved, before anything is asked */
  frame() {
    const o = this.o, R = this.R, ro = this.ro, bc = this.bc, wc = this.wc;
    for (let b = 0; b < NBONES; b++) {
      const b3 = b * 3, b9 = b * 9;
      const x = bc[b3] - ro[b3], y = bc[b3 + 1] - ro[b3 + 1], z = bc[b3 + 2] - ro[b3 + 2];
      wc[b3] = o[b3] + R[b9] * x + R[b9 + 1] * y + R[b9 + 2] * z;
      wc[b3 + 1] = o[b3 + 1] + R[b9 + 3] * x + R[b9 + 4] * y + R[b9 + 5] * z;
      wc[b3 + 2] = o[b3 + 2] + R[b9 + 6] * x + R[b9 + 7] * y + R[b9 + 8] * z;
    }
    const Q = this.others, br = this.br, pc = this.pc, pr = this.pr;
    this.quick = this.short && this.thighN[0] >= 0 && this.thighN[1] >= 0;
    for (let leg = 0; leg < 2; leg++) {
      const q = leg * 6, bt = 1 + leg * 3, b3 = bt * 3, b9 = bt * 9;
      Q[q] = Q[q + 1] = Q[q + 2] = 1e9;
      Q[q + 3] = Q[q + 4] = Q[q + 5] = -1e9;
      const grow = (x: number, y: number, z: number, r: number) => {
        if (x - r < Q[q]) Q[q] = x - r;
        if (y - r < Q[q + 1]) Q[q + 1] = y - r;
        if (z - r < Q[q + 2]) Q[q + 2] = z - r;
        if (x + r > Q[q + 3]) Q[q + 3] = x + r;
        if (y + r > Q[q + 4]) Q[q + 4] = y + r;
        if (z + r > Q[q + 5]) Q[q + 5] = z + r;
      };
      // (the shin and the foot: the spheres sdf() leaves them out by)
      for (let b = bt + 1; b <= bt + 2; b++) grow(wc[b * 3], wc[b * 3 + 1], wc[b * 3 + 2], br[b] + FAR + 0.036);
      // (and what else is on the thigh: likewise)
      for (let n = this.boneStart[bt]; n < this.boneStart[bt + 1]; n++) {
        if (n === this.thighN[leg]) continue;
        const x = pc[n * 3] - ro[b3], y = pc[n * 3 + 1] - ro[b3 + 1], z = pc[n * 3 + 2] - ro[b3 + 2];
        grow(
          o[b3] + R[b9] * x + R[b9 + 1] * y + R[b9 + 2] * z, o[b3 + 1] + R[b9 + 3] * x + R[b9 + 4] * y + R[b9 + 5] * z, o[b3 + 2] + R[b9 + 6] * x + R[b9 + 7] * y + R[b9 + 8] * z,
          pr[n] + FAR + P[this.order[n] + 2] + 0.006);
      }
    }
  }

  /**
   * Distance to the posed body, exact up to FAR and never more than that: a caller only needs
   * to know how much room a point has left, and whatever lies further away is not looked at.
   */
  sdf(x: number, y: number, z: number): number {
    const o = this.o, R = this.R, ro = this.ro, wc = this.wc, br = this.br, pc = this.pc, pr = this.pr, loc = this.loc;
    this.pd = NaN;
    // The short way, for a point that only the pelvis and the lofts of the thighs can be near
    // (where a skirt hangs, as long as no knee comes up into it): what the long way below does
    // for those three, step for step, and nothing for the rest, which it would leave out one by one.
    const Q = this.others;
    short: if (this.quick && this.grids
      && (y > Q[4] || y < Q[1] || x < Q[0] || x > Q[3] || z < Q[2] || z > Q[5])
      && (y > Q[10] || y < Q[7] || x < Q[6] || x > Q[9] || z < Q[8] || z > Q[11])) {
      let d = 1e9, best = 1e9, nn = 0;
      {
        const cx = x - wc[0], cy = y - wc[1], cz = z - wc[2], most = FAR + 0.036 + br[0];
        if (cx * cx + cy * cy + cz * cz <= most * most) {
          const dx = x - o[0], dy = y - o[1], dz = z - o[2];
          const lx = R[0] * dx + R[3] * dy + R[6] * dz + ro[0], ly = R[1] * dx + R[4] * dy + R[7] * dz + ro[1], lz = R[2] * dx + R[5] * dy + R[8] * dz + ro[2];
          loc[0] = lx; loc[1] = ly; loc[2] = lz;
          const di = this.whole.at(lx, ly, lz, 0.5);
          if (di === di) {
            this.pd = di;
            best = d = di;
            this.lastBone = 0;
          } else if (!(ly < this.wholeTop)) break short;
        }
      }
      const G = this.thigh!;
      for (let leg = 0; leg < 2; leg++) {
        const b = 1 + leg * 3, b3 = b * 3, b9 = b * 9;
        const cx = x - wc[b3], cy = y - wc[b3 + 1], cz = z - wc[b3 + 2];
        const cap = d < FAR ? d : FAR, most = cap + 0.036 + br[b];
        if (cx * cx + cy * cy + cz * cz > most * most) continue;
        const dx = x - o[b3], dy = y - o[b3 + 1], dz = z - o[b3 + 2];
        const lx = R[b9] * dx + R[b9 + 3] * dy + R[b9 + 6] * dz + ro[b3];
        const ly = R[b9 + 1] * dx + R[b9 + 4] * dy + R[b9 + 7] * dz + ro[b3 + 1];
        const lz = R[b9 + 2] * dx + R[b9 + 5] * dy + R[b9 + 8] * dz + ro[b3 + 2];
        loc[b3] = lx; loc[b3 + 1] = ly; loc[b3 + 2] = lz;
        const n = this.thighN[leg], po = this.order[n];
        const reach = cap + P[po + 2] + 0.006;
        const qx = lx - pc[n * 3], qy = ly - pc[n * 3 + 1], qz = lz - pc[n * 3 + 2];
        const lim = reach + pr[n];
        if (qx * qx + qy * qy + qz * qz > lim * lim) continue;
        if (ly < P[po + 12] - reach || ly > P[po + 13] + reach || lx * P[po + 5] < 0) continue;
        const bx = LOFTS[P[po + 3]].box, mx = P[po + 4] ? -lx : lx;
        if (mx < bx[0] - reach || mx > bx[3] + reach || lz < bx[2] - reach || lz > bx[5] + reach) continue;
        let di = G.at(mx, ly, lz, 0.5);
        if (di !== di) di = sdfPrim(po, lx, ly, lz);
        this.nearO[nn] = po; this.nearB[nn] = b; this.nearN[nn] = n; this.nearD[nn] = di; nn++;
        if (di < best) {
          best = di;
          this.lastBone = b;
        }
        d = meet(d, di, kOf(po, ly), po);
      }
      this.nNear = nn;
      return d < FAR ? d : FAR;
    }
    return this.sdfAll(x, y, z);
  }

  /** sdf() the long way: every bone and every primitive that could be near */
  private sdfAll(x: number, y: number, z: number): number {
    const o = this.o, R = this.R, ro = this.ro, wc = this.wc, br = this.br, pc = this.pc, pr = this.pr, loc = this.loc;
    let d = 1e9;
    let best = 1e9;
    let nn = 0;
    this.pd = NaN;
    for (let b = 0; b < NBONES; b++) {
      const b3 = b * 3, b9 = b * 9;
      // a bone whose sphere is further off than anything is looked for is not near
      const cx = x - wc[b3], cy = y - wc[b3 + 1], cz = z - wc[b3 + 2];
      const most = (d < FAR ? d : FAR) + 0.036 + br[b];
      if (cx * cx + cy * cy + cz * cz > most * most) continue;
      const dx = x - o[b3], dy = y - o[b3 + 1], dz = z - o[b3 + 2];
      // into the bone's rest space (R^T * d + restOrigin)
      const lx = R[b9] * dx + R[b9 + 3] * dy + R[b9 + 6] * dz + ro[b3];
      const ly = R[b9 + 1] * dx + R[b9 + 4] * dy + R[b9 + 7] * dz + ro[b3 + 1];
      const lz = R[b9 + 2] * dx + R[b9 + 5] * dy + R[b9 + 8] * dz + ro[b3 + 2];
      loc[b3] = lx; loc[b3 + 1] = ly; loc[b3 + 2] = lz;
      if (b === 0 && this.grids) {
        // (the first of the bones: nothing has been joined yet)
        const di = this.whole.at(lx, ly, lz, 0.5);
        if (di === di) {
          this.pd = di;
          best = d = di;
          this.lastBone = 0;
          continue;
        }
        // (beside the grid or under it: nowhere near the pelvis)
        if (ly < this.wholeTop) continue;
      }
      const end = this.boneStart[b + 1];
      for (let n = this.boneStart[b]; n < end; n++) {
        const po = this.order[n];
        // a primitive can only change the result from closer than this
        const reach = (d < FAR ? d : FAR) + P[po + 2] + 0.006;
        const qx = lx - pc[n * 3], qy = ly - pc[n * 3 + 1], qz = lz - pc[n * 3 + 2];
        const lim = reach + pr[n];
        if (qx * qx + qy * qy + qz * qz > lim * lim) continue;
        if (P[po] === 2) {
          // a loft: its box, and for the hips the side of the mid-plane it matters on
          if (ly < P[po + 12] - reach || ly > P[po + 13] + reach || lx * P[po + 5] < 0) continue;
          const bx = LOFTS[P[po + 3]].box, mx = P[po + 4] ? -lx : lx;
          if (mx < bx[0] - reach || mx > bx[3] + reach || lz < bx[2] - reach || lz > bx[5] + reach) continue;
        }
        const di = this.prim(n, po, lx, ly, lz, 0.5);
        this.nearO[nn] = po; this.nearB[nn] = b; this.nearN[nn] = n; this.nearD[nn] = di; nn++;
        if (di < best) {
          best = di;
          this.lastBone = b;
        }
        d = meet(d, di, kOf(po, ly), po);
      }
    }
    this.nNear = nn;
    return d < FAR ? d : FAR;
  }

  /**
   * How far a point stands out of the pelvis and of the upper thigh of one leg (0: the one at
   * +X), whichever it is nearer to, from their grids alone: what the skin round a hip is
   * measured against, vertex by vertex. Less than nothing: inside. NaN where no grid reaches.
   */
  cover(x: number, y: number, z: number, leg: number): number {
    const o = this.o, R = this.R, ro = this.ro;
    let dx = x - o[0], dy = y - o[1], dz = z - o[2];
    let d = this.whole.at(
      R[0] * dx + R[3] * dy + R[6] * dz + ro[0], R[1] * dx + R[4] * dy + R[7] * dz + ro[1], R[2] * dx + R[5] * dy + R[8] * dz + ro[2], 0);
    const g = this.thigh;
    if (g !== undefined) {
      const b = 1 + leg * 3, b3 = b * 3, b9 = b * 9;
      dx = x - o[b3]; dy = y - o[b3 + 1]; dz = z - o[b3 + 2];
      const lx = R[b9] * dx + R[b9 + 3] * dy + R[b9 + 6] * dz + ro[b3];
      const t = g.at(this.thighFlip[leg] ? -lx : lx, R[b9 + 1] * dx + R[b9 + 4] * dy + R[b9 + 7] * dz + ro[b3 + 1], R[b9 + 2] * dx + R[b9 + 5] * dy + R[b9 + 8] * dz + ro[b3 + 2], 0);
      // (not a number: the grid does not reach there, and is no nearer than the other)
      if (t === t && !(d <= t)) d = t;
    }
    return d;
  }

  /**
   * How far a point of a bone, where it is at rest, stands out of that bone's own part of what
   * cover() measures (the pelvis as a whole, a thigh). NaN where no grid says.
   */
  own(x: number, y: number, z: number, bone: number): number {
    if (bone === B.PELVIS) return this.whole.at(x, y, z, 0);
    const leg = bone === B.THIGH_L ? 0 : bone === B.THIGH_R ? 1 : -1;
    if (leg < 0 || this.thigh === undefined) return NaN;
    return this.thigh.at(this.thighFlip[leg] ? -x : x, y, z, 0);
  }

  /**
   * Which way is out at the point of the last sdf() call, from the primitives near it: by
   * differences to either side, half a cell of the grids apart, which between the corners of a
   * grid is as good as the grid itself (to one side only it would be as coarse as its cells).
   */
  gradient(d: number) {
    const R = this.R, loc = this.loc;
    const e = GRID_CELL / 2;
    let a0 = 1e9, a1 = 1e9, a2 = 1e9, b0 = 1e9, b1 = 1e9, b2 = 1e9;
    if (this.pd === this.pd) {
      // the pelvis as a whole, which came first
      const W = this.whole, lx = loc[0], ly = loc[1], lz = loc[2];
      const ux = e * R[0], uy = e * R[1], uz = e * R[2], vx = e * R[3], vy = e * R[4], vz = e * R[5], wx = e * R[6], wy = e * R[7], wz = e * R[8];
      a0 = W.at(lx + ux, ly + uy, lz + uz, 0); b0 = W.at(lx - ux, ly - uy, lz - uz, 0);
      a1 = W.at(lx + vx, ly + vy, lz + vz, 0); b1 = W.at(lx - vx, ly - vy, lz - vz, 0);
      a2 = W.at(lx + wx, ly + wy, lz + wz, 0); b2 = W.at(lx - wx, ly - wy, lz - wz, 0);
    }
    for (let i = 0; i < this.nNear; i++) {
      const di = this.nearD[i], po = this.nearO[i];
      // further out than its blend reaches, a primitive does not shape the surface here
      if (di > d + P[po + 2] + 0.004) continue;
      const b = this.nearB[i], b3 = b * 3, b9 = b * 9, n = this.nearN[i];
      const lx = loc[b3], ly = loc[b3 + 1], lz = loc[b3 + 2];
      const k = kOf(po, ly);
      const ux = e * R[b9], uy = e * R[b9 + 1], uz = e * R[b9 + 2], vx = e * R[b9 + 3], vy = e * R[b9 + 4], vz = e * R[b9 + 5], wx = e * R[b9 + 6], wy = e * R[b9 + 7], wz = e * R[b9 + 8];
      a0 = meet(a0, this.prim(n, po, lx + ux, ly + uy, lz + uz, 0), k, po); b0 = meet(b0, this.prim(n, po, lx - ux, ly - uy, lz - uz, 0), k, po);
      a1 = meet(a1, this.prim(n, po, lx + vx, ly + vy, lz + vz, 0), k, po); b1 = meet(b1, this.prim(n, po, lx - vx, ly - vy, lz - vz, 0), k, po);
      a2 = meet(a2, this.prim(n, po, lx + wx, ly + wy, lz + wz, 0), k, po); b2 = meet(b2, this.prim(n, po, lx - wx, ly - wy, lz - wz, 0), k, po);
    }
    const gx = a0 - b0, gy = a1 - b1, gz = a2 - b2;
    const l = Math.sqrt(gx * gx + gy * gy + gz * gz);
    if (!(l > 1e-12)) { this.gx = 0; this.gy = 1; this.gz = 0; return; }
    this.gx = gx / l; this.gy = gy / l; this.gz = gz / l;
  }
}
