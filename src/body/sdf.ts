// Procedural body: signed-distance primitives bound to bones.
// Rest pose: Y up, metres, model faces +Z, floor at y = 0.
// Side 0 ("L") is the +X leg, side 1 ("R") is the -X leg.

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

export const DIM = {
  /** x of the vertical axis the torso rings are cast from */
  AX: 0.08,
  Y_TOP: 1.16,
  PELVIS: [0, 0.95, 0],
  HIP: [0.083, 0.915, 0.0],
  KNEE: [0.0665, 0.5, 0.0],
  ANKLE: [0.056, 0.085, -0.012],
  /** pivot line of the ankle "elbow" used to fan rings from shin to foot */
  PIVOT_Y: 0.092,
  PIVOT_Z: 0.038,
  NAVEL_Y: 1.07,
};

const STRIDE = 15; // type, bone, k, a(3), b(3), r1, r2, group, minY, maxY, squash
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
function E(kind: Kind, c: number[], r: number[], k = 0.03, central = false) {
  if (central) {
    pushPrim(1, 0, k, c, r, 0, 0, 0);
    return;
  }
  const g = kind === 'pelvis' ? 0 : 1;
  pushPrim(1, boneOf(kind, 0), k, c, r, 0, 0, g);
  pushPrim(1, boneOf(kind, 1), k, [-c[0], c[1], c[2]], r, 0, 0, g === 0 ? 0 : 2);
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
const LS = 8; // centre a, centre b, radius +a, radius -a, radius +b, radius -b, shear, exponent of the -b half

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
  const dt = 0.002;
  const n = Math.round((t1 - t0) / dt) + 1;
  const d = new Float64Array(n * LS);
  const box = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
  for (let i = 0; i < n; i++) {
    const t = t0 + i * dt;
    const v = sec(t);
    for (let c = 0; c < LS; c++) d[i * LS + c] = c >= 2 && c <= 5 ? Math.max(v[c], 0.0005) : c === 7 ? v[7] ?? 2 : v[c];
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
function LF(kind: Kind, loft: number, k: number) {
  const bx = LOFTS[loft].box;
  pushPrim(2, boneOf(kind, 0), k, [loft, 0, 0], [bx[1], bx[4], 0], 0, 0, 1);
  pushPrim(2, boneOf(kind, 1), k, [loft, 1, 0], [bx[1], bx[4], 0], 0, 0, 2);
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
  const nb = D[o + 7] * g + D[p + 7] * f;
  let d: number;
  if (db < 0 && nb !== 2) {
    // superellipse quadrant: below 2 it comes to a ridge, above 2 it flattens
    const aa = Math.abs(qa), ab = Math.abs(qb);
    const pa = Math.pow(aa, nb), pb = Math.pow(ab, nb);
    const G = Math.pow(pa + pb, 1 / nb);
    if (G < 1e-6) d = -Math.min(ra, rb);
    else {
      const gn = Math.pow(G, nb - 1);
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
/** width scale of the torso primitives */
const W = 0.94;
const PE = (c: number[], r: number[], k: number, central = false) =>
  E('pelvis', [c[0] * W, c[1], c[2] * W], [r[0] * W, r[1], r[2] * W], k, central);

// pelvis / torso
PE([0, 0.945, -0.006], [0.148, 0.125, 0.094], 0.045, true); // pelvis core
PE([0, 1.115, 0.004], [0.117, 0.21, 0.08], 0.06, true); // waist + abdomen
PE([0, 1.0, 0.03], [0.098, 0.1, 0.062], 0.04, true); // lower belly
PE([0, 0.864, 0.008], [0.048, 0.052, 0.07], 0.03, true); // crotch
PE([0.082, 0.995, -0.008], [0.064, 0.092, 0.068], 0.05); // flank: eases the waist into the hip
PE([0.098, 0.88, -0.006], [0.08, 0.135, 0.086], 0.05); // hip sides
PE([0.072, 0.905, -0.058], [0.08, 0.118, 0.086], 0.04); // glutes

// The leg, drawn as four outlines from the hip socket down to the ankle:
// [y, inner x, outer x, back z, front z, where the section is widest (0 back .. 1 front)]
const LEG: number[][] = [
  [0.03, 0.0282, 0.0838, -0.0425, 0.026, 0.58],
  [0.07, 0.0282, 0.0838, -0.0425, 0.026, 0.58],
  [0.09, 0.0275, 0.0842, -0.043, 0.025, 0.58], // malleoli
  [0.11, 0.0282, 0.0838, -0.043, 0.0245, 0.57],
  [0.135, 0.0282, 0.0845, -0.0435, 0.0255, 0.54], // ankle, the slimmest point
  [0.165, 0.027, 0.0875, -0.046, 0.0275, 0.5],
  [0.2, 0.0248, 0.092, -0.0505, 0.03, 0.46],
  [0.24, 0.021, 0.0978, -0.0585, 0.033, 0.42],
  [0.28, 0.0165, 0.1045, -0.0685, 0.0365, 0.39],
  [0.32, 0.0125, 0.1105, -0.077, 0.04, 0.37],
  [0.355, 0.012, 0.114, -0.0795, 0.0435, 0.36], // calf: the inner head sits lower and fuller
  [0.385, 0.0148, 0.1147, -0.0755, 0.0465, 0.36], // calf: outer head
  [0.415, 0.0178, 0.1132, -0.0665, 0.0495, 0.38],
  [0.445, 0.018, 0.1125, -0.0575, 0.0535, 0.42], // the hollow below the knee
  [0.47, 0.0148, 0.115, -0.0525, 0.0585, 0.45],
  [0.495, 0.0135, 0.1195, -0.051, 0.0628, 0.46], // knee, with the kneecap as a soft rise
  [0.52, 0.0152, 0.125, -0.054, 0.065, 0.47],
  [0.545, 0.0165, 0.1302, -0.058, 0.0695, 0.48],
  [0.58, 0.0163, 0.137, -0.064, 0.076, 0.48],
  [0.62, 0.0148, 0.144, -0.0705, 0.082, 0.48],
  [0.67, 0.012, 0.152, -0.078, 0.087, 0.48],
  [0.72, 0.009, 0.16, -0.084, 0.089, 0.48], // fullest part of the front of the thigh
  [0.77, 0.0065, 0.1662, -0.0875, 0.088, 0.48],
  [0.81, 0.0055, 0.1695, -0.087, 0.0845, 0.48], // the saddle: widest point of the whole figure
  [0.85, 0.007, 0.17, -0.084, 0.08, 0.5],
  [0.885, 0.013, 0.167, -0.081, 0.073, 0.5], // from here up the thigh tucks into the pelvis
  [0.915, 0.025, 0.159, -0.071, 0.062, 0.5],
  [0.94, 0.045, 0.139, -0.05, 0.04, 0.5],
  [0.955, 0.07, 0.108, -0.02, 0.012, 0.5],
];
const KNEE_DOME = 0.05, ANKLE_DOME = 0.045, ANKLE_TOP = 0.075;

function legSection(y: number): number[] {
  const [xi, xo, zb, zf, wz] = curve(LEG, y);
  const cb = zb + wz * (zf - zb);
  // toward the ankle the back of the section narrows into the Achilles tendon
  const t = Math.min(1, Math.max(0, (0.24 - y) / 0.12));
  const nb = 2 - 0.5 * t * t * (3 - 2 * t);
  return [(xi + xo) / 2, cb, (xo - xi) / 2, (xo - xi) / 2, zf - cb, cb - zb, 0, nb];
}

/** centre line of the leg at height y: [x, z] */
export function legAxis(y: number): [number, number] {
  const v = legSection(Math.min(0.95, Math.max(0.05, y)));
  return [v[0], v[1]];
}

const dome = (u: number) => Math.sqrt(Math.max(0, 1 - u * u));
const shrink = (v: number[], g: number) => [v[0], v[1], v[2] * g, v[3] * g, v[4] * g, v[5] * g, v[6], v[7]];

// thigh: rounds off just below the knee so a bent knee keeps its cap
LF('thigh', makeLoft(0, DIM.KNEE[1] - KNEE_DOME, 0.955, (y) =>
  shrink(legSection(y), y < DIM.KNEE[1] ? dome((DIM.KNEE[1] - y) / KNEE_DOME) : 1)), 0.03);

// shin: the same outlines continue, so the two halves meet without a seam
LF('shin', makeLoft(0, ANKLE_TOP - ANKLE_DOME, DIM.KNEE[1] + KNEE_DOME, (y) =>
  shrink(legSection(y), y > DIM.KNEE[1] ? dome((y - DIM.KNEE[1]) / KNEE_DOME) : y < ANKLE_TOP ? dome((ANKLE_TOP - y) / ANKLE_DOME) : 1)), 1e-6);
const AXK = DIM.ANKLE[0], AZK = DIM.ANKLE[2];
E('shin', [AXK + 0.02, 0.079, AZK - 0.004], [0.0085, 0.022, 0.013], 0.012); // outer malleolus
E('shin', [AXK - 0.0205, 0.09, AZK + 0.006], [0.009, 0.023, 0.014], 0.012); // inner malleolus

// The foot, relative to the ankle, as outlines along its length:
// [z, inner x, outer x, sole y, top y, ridge (0 inner .. 1 outer), widest height (0 sole .. 1 top), tilt]
// The tilt lifts the inner border (the arch) and lets the top slope away to the outside.
const FOOT: number[][] = [
  [-0.047, -0.0245, 0.0285, 0.0, 0.08, 0.48, 0.36, 0.0],
  [-0.02, -0.0245, 0.0285, 0.0, 0.08, 0.48, 0.36, 0.0], // heel: tall, so it runs up into the Achilles tendon
  [0.0, -0.027, 0.031, 0.0, 0.08, 0.46, 0.35, 0.05],
  [0.025, -0.0295, 0.0345, 0.004, 0.0735, 0.42, 0.33, 0.2],
  [0.05, -0.03, 0.0375, 0.0065, 0.0635, 0.38, 0.32, 0.32], // top of the arch
  [0.075, -0.031, 0.041, 0.0055, 0.0515, 0.36, 0.33, 0.26],
  [0.098, -0.033, 0.0435, 0.002, 0.041, 0.34, 0.37, 0.12], // little-toe joint
  [0.11, -0.0345, 0.042, 0.001, 0.0355, 0.33, 0.4, 0.08],
  [0.12, -0.035, 0.037, 0.0008, 0.0305, 0.33, 0.43, 0.05], // big-toe joint
  [0.13, -0.035, 0.028, 0.001, 0.0262, 0.35, 0.46, 0.03], // from here the body ends in a slanted row of knuckles
  [0.138, -0.0345, 0.017, 0.0015, 0.0232, 0.4, 0.48, 0.01],
  [0.146, -0.033, 0.004, 0.002, 0.021, 0.46, 0.5, 0.0],
];
const HEEL_DOME = 0.027, HEEL_AT = -0.02, FRONT_DOME = 0.01, FRONT_AT = 0.136;
function footSection(z: number): number[] {
  const zr = z - AZK;
  const [xm, xl, yb, yt, px, hy, tilt] = curve(FOOT, zr);
  const g = zr < HEEL_AT ? dome((HEEL_AT - zr) / HEEL_DOME) : zr > FRONT_AT ? dome((zr - FRONT_AT) / FRONT_DOME) : 1;
  const ca = AXK + xm + px * (xl - xm), cb = yb + hy * (yt - yb);
  return [ca, cb, (AXK + xl - ca) * g, (ca - AXK - xm) * g, (yt - cb) * g, (cb - yb) * g, tilt, 2.25];
}
const FOOT0 = raw.length / STRIDE;
LF('foot', makeLoft(1, AZK + HEEL_AT - HEEL_DOME, AZK + FRONT_AT + FRONT_DOME, footSection), 0.018);

// Toes, big toe first: base [x, y, z] and radius, tip [x, y, z] and radius, and the z where
// the toe leaves the foot. x and z are relative to the ankle. Toes are a little flatter than round.
const TOE_SQUASH = 0.86;
/** reach of the blend between a toe and whatever it touches */
export const TOE_K = 0.005;
const TOE_DEF: number[][] = [
  [-0.0222, 0.0118, 0.118, 0.0128, -0.0198, 0.01, 0.1742, 0.0113, 0.134],
  [-0.003, 0.0098, 0.122, 0.0086, -0.0012, 0.007, 0.1722, 0.0077, 0.136],
  [0.0108, 0.0094, 0.118, 0.0082, 0.0128, 0.0066, 0.164, 0.0073, 0.131],
  [0.023, 0.009, 0.11, 0.0078, 0.0255, 0.0063, 0.1528, 0.007, 0.123],
  [0.0336, 0.0086, 0.1, 0.0074, 0.0366, 0.006, 0.1392, 0.0066, 0.112],
];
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
    const di = sdfPrim(o, x, y, z);
    const k = P[o + 2];
    const h = Math.max(k - Math.abs(d - di), 0) / k;
    d = Math.min(d, di) - h * h * k * 0.25;
  }
  if (NAVEL.ready && y > 1.03 && y < 1.11 && z > 0.04 && x > -0.05 && x < 0.05) {
    const dx = x, dy = (y - DIM.NAVEL_Y) * 0.8, dz = z - NAVEL.z;
    const dn = Math.sqrt(dx * dx + dy * dy + dz * dz) - 0.0095;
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
  NAVEL.z = lo + 0.0035;
  NAVEL.ready = true;
}

/**
 * Posed collider: every primitive follows its bone rigidly. Used by the skirt.
 */
export class BodyCollider {
  private boneStart = new Int32Array(NBONES + 1);
  private order = new Int32Array(NPRIM);
  private bc = new Float64Array(NBONES * 3);
  private br = new Float64Array(NBONES);
  // bounding sphere of every primitive, indexed like `order`
  private pc = new Float64Array(NPRIM * 3);
  private pr = new Float64Array(NPRIM);
  private loc = new Float64Array(NBONES * 3);
  private nearO = new Int32Array(NPRIM);
  private nearB = new Int32Array(NPRIM);
  private nearD = new Float64Array(NPRIM);
  private nNear = 0;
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
    }
    this.boneStart[NBONES] = n;
  }

  bind(origin: Float64Array, rot: Float64Array, restOrigin: Float64Array) {
    this.o = origin;
    this.R = rot;
    this.ro = restOrigin;
  }

  sdf(x: number, y: number, z: number): number {
    const o = this.o, R = this.R, ro = this.ro, bc = this.bc, pc = this.pc, pr = this.pr, loc = this.loc;
    let d = 1e9;
    let best = 1e9;
    let nn = 0;
    for (let b = 0; b < NBONES; b++) {
      const b3 = b * 3, b9 = b * 9;
      const dx = x - o[b3], dy = y - o[b3 + 1], dz = z - o[b3 + 2];
      // into the bone's rest space (R^T * d + restOrigin)
      const lx = R[b9] * dx + R[b9 + 3] * dy + R[b9 + 6] * dz + ro[b3];
      const ly = R[b9 + 1] * dx + R[b9 + 4] * dy + R[b9 + 7] * dz + ro[b3 + 1];
      const lz = R[b9 + 2] * dx + R[b9 + 5] * dy + R[b9 + 8] * dz + ro[b3 + 2];
      const cx = lx - bc[b3], cy = ly - bc[b3 + 1], cz = lz - bc[b3 + 2];
      const bound = Math.sqrt(cx * cx + cy * cy + cz * cz) - this.br[b];
      if (bound > d + 0.055) continue;
      loc[b3] = lx; loc[b3 + 1] = ly; loc[b3 + 2] = lz;
      const end = this.boneStart[b + 1];
      for (let n = this.boneStart[b]; n < end; n++) {
        const qx = lx - pc[n * 3], qy = ly - pc[n * 3 + 1], qz = lz - pc[n * 3 + 2];
        const lim = d + 0.055 + pr[n];
        if (lim < 1e8 && qx * qx + qy * qy + qz * qz > lim * lim) continue;
        const po = this.order[n];
        const di = sdfPrim(po, lx, ly, lz);
        this.nearO[nn] = po; this.nearB[nn] = b; this.nearD[nn] = di; nn++;
        if (di < best) {
          best = di;
          this.lastBone = b;
        }
        const k = P[po + 2];
        const h = Math.max(k - Math.abs(d - di), 0) / k;
        d = Math.min(d, di) - h * h * k * 0.25;
      }
    }
    this.nNear = nn;
    return d;
  }

  /** numeric gradient at the point of the last sdf() call, using only nearby primitives */
  gradient(d: number) {
    const R = this.R, loc = this.loc;
    const e = 0.0015;
    const cut = d + 0.06;
    let d0 = 1e9, g0 = 1e9, g1 = 1e9, g2 = 1e9;
    for (let i = 0; i < this.nNear; i++) {
      const di = this.nearD[i];
      if (di > cut) continue;
      const po = this.nearO[i], b = this.nearB[i], b3 = b * 3, b9 = b * 9;
      const k = P[po + 2];
      const lx = loc[b3], ly = loc[b3 + 1], lz = loc[b3 + 2];
      let h = Math.max(k - Math.abs(d0 - di), 0) / k;
      d0 = Math.min(d0, di) - h * h * k * 0.25;
      let v = sdfPrim(po, lx + e * R[b9], ly + e * R[b9 + 1], lz + e * R[b9 + 2]);
      h = Math.max(k - Math.abs(g0 - v), 0) / k;
      g0 = Math.min(g0, v) - h * h * k * 0.25;
      v = sdfPrim(po, lx + e * R[b9 + 3], ly + e * R[b9 + 4], lz + e * R[b9 + 5]);
      h = Math.max(k - Math.abs(g1 - v), 0) / k;
      g1 = Math.min(g1, v) - h * h * k * 0.25;
      v = sdfPrim(po, lx + e * R[b9 + 6], ly + e * R[b9 + 7], lz + e * R[b9 + 8]);
      h = Math.max(k - Math.abs(g2 - v), 0) / k;
      g2 = Math.min(g2, v) - h * h * k * 0.25;
    }
    let gx = g0 - d0, gy = g1 - d0, gz = g2 - d0;
    const l = Math.sqrt(gx * gx + gy * gy + gz * gz);
    if (l < 1e-12) { this.gx = 0; this.gy = 1; this.gz = 0; return; }
    this.gx = gx / l; this.gy = gy / l; this.gz = gz / l;
  }
}
