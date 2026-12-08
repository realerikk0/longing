// Anthropometry of the rest-pose body, taken from its distance field the way a tape and a
// calliper take it from a person: a girth is the perimeter of the convex hull of a horizontal
// section (a tape bridges hollows), a breadth or a depth is the extent of the section.
// The definitions follow the AIST/HQL database that the targets in body/figure.ts come from.

import { DIM, legAxis, sdfRest, sdfSide } from '../body/sdf';
import { H, TARGETS, leanAt } from '../body/figure';

type F2 = (a: number, b: number) => number;
/** the mesh keeps each leg on its own side of this plane */
const MID = 0.0012;

/** outermost crossing of the surface along a ray from (ca, cb), searching inward from distance R */
function reach(f: F2, ca: number, cb: number, da: number, db: number, R: number): number {
  let t = R, tPrev = R;
  let d = f(ca + da * t, cb + db * t);
  for (let it = 0; d > 0; it++) {
    tPrev = t;
    t -= Math.max(d * 0.6, 0.0004);
    if (t <= 0 || it > 900) return 0;
    d = f(ca + da * t, cb + db * t);
  }
  let lo = t, hi = tPrev;
  for (let k = 0; k < 18; k++) {
    const m = (lo + hi) / 2;
    if (f(ca + da * m, cb + db * m) < 0) lo = m; else hi = m;
  }
  return (lo + hi) / 2;
}

function outline(f: F2, ca: number, cb: number, n: number, R: number): number[][] {
  const pts: number[][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, da = Math.cos(a), db = Math.sin(a);
    const t = reach(f, ca, cb, da, db, R);
    pts.push([ca + da * t, cb + db * t]);
  }
  return pts;
}

/** convex hull (Andrew's monotone chain), counter-clockwise */
export function hull(pts: number[][]): number[][] {
  const p = pts.slice().sort((u, v) => u[0] - v[0] || u[1] - v[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: number[][] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: number[][] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function perimeter(poly: number[][]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    s += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return s;
}

export interface Section {
  y: number;
  breadth: number;
  depth: number;
  girth: number;
  /** extents: x from x0 to x1, z from z0 (back) to z1 (front) */
  x0: number; x1: number; z0: number; z1: number;
  pts: number[][];
}

function sectionOf(y: number, pts: number[][]): Section {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const p of pts) {
    if (p[0] < x0) x0 = p[0];
    if (p[0] > x1) x1 = p[0];
    if (p[1] < z0) z0 = p[1];
    if (p[1] > z1) z1 = p[1];
  }
  return { y, breadth: x1 - x0, depth: z1 - z0, girth: perimeter(hull(pts)), x0, x1, z0, z1, pts };
}

/** horizontal section of the +X leg on its own, cut off at the mid-plane like the mesh */
export function legSection(y: number, n = 180): Section {
  const [cx, cz] = legAxis(y);
  return sectionOf(y, outline((x, z) => Math.max(sdfSide(x, y, z), MID - x), cx, cz, n, 0.22));
}

/** horizontal section of the whole body: both legs and the trunk */
export function bodySection(y: number, n = 240): Section {
  return sectionOf(y, outline((x, z) => sdfRest(x, y, z, 3), 0, -0.01, n, 0.32));
}

/** highest or lowest value of f over [a, b]: coarse scan, then refined; returns [x, f(x)] */
function extremum(f: (x: number) => number, a: number, b: number, sign: 1 | -1, step = 0.004): [number, number] {
  let bx = a, bv = -1e18;
  for (let x = a; x <= b + 1e-9; x += step) {
    const v = sign * f(x);
    if (v > bv) { bv = v; bx = x; }
  }
  let lo = Math.max(a, bx - step), hi = Math.min(b, bx + step);
  for (let it = 0; it < 14; it++) {
    const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
    if (sign * f(m1) > sign * f(m2)) hi = m2; else lo = m1;
  }
  const x = (lo + hi) / 2;
  return [x, f(x)];
}

/** lowest height at which the body is closed across the mid-plane, by the mesh's own test */
export function crotchHeight(): number {
  const fused = (y: number) => {
    for (let z = -0.15; z <= 0.13; z += 0.004) if (sdfSide(0, y, z) < -0.0005) return true;
    return false;
  };
  let lo = DIM.KNEE[1] + 0.08, hi = DIM.HIP[1];
  for (let it = 0; it < 22; it++) {
    const m = (lo + hi) / 2;
    if (fused(m)) hi = m; else lo = m;
  }
  return (lo + hi) / 2;
}

/** front surface on the mid-line */
export function frontZ(y: number, x = 0): number {
  return reach((_a, z) => sdfRest(x, y, z, 3), 0, 0, 0, 1, 0.3);
}

/** back surface at x, as z (negative behind the hips) */
export function backZ(y: number, x: number): number {
  return -reach((_a, z) => sdfRest(x, y, -z, 3), 0, 0, 0, 1, 0.3);
}

/** rearmost point of the body at height y: [z, x] */
function rearmost(y: number): [number, number] {
  let bz = 1e9, bx = 0;
  for (let x = 0.02; x <= 0.121; x += 0.01) {
    const z = backZ(y, x);
    if (z < bz) { bz = z; bx = x; }
  }
  return [bz, bx];
}

/** outermost x of the body at height y */
export function outerX(y: number): number {
  let best = 0;
  for (let z = -0.09; z <= 0.091; z += 0.01) {
    const x = reach((a, _b) => sdfSide(a, y, z), 0, 0, 1, 0, 0.3);
    if (x > best) best = x;
  }
  return best;
}

/** front and back of the +X leg at height y */
function legFront(y: number): number {
  return legSection(y, 72).z1;
}

export interface Foot {
  length: number;
  /** straight distance between the inner and outer ball of the foot, the way a foot gauge reads it */
  breadth: number;
  /** the same across the foot only */
  breadthAcross: number;
  ballGirth: number;
  heelBreadth: number;
  heelZ: number;
  toeZ: number;
}

/** the +X foot: below the ankle, the lower leg does not count */
export function measureFoot(): Foot {
  const AX = DIM.ANKLE[0];
  const inside = (x: number, y: number, z: number) => sdfSide(x, y, z);
  const ys: number[] = [];
  for (let y = 0.003; y <= 0.05; y += 0.004) ys.push(y);
  let heelZ = 1e9, toeZ = -1e9;
  for (const y of ys) {
    for (let x = AX - 0.06; x <= AX + 0.07; x += 0.003) {
      const f = reach((_a, z) => inside(x, y, z), 0, DIM.ANKLE[2] + 0.06, 0, 1, 0.3);
      if (f > 0) toeZ = Math.max(toeZ, DIM.ANKLE[2] + 0.06 + f);
      const b = reach((_a, z) => inside(x, y, -z), 0, -(DIM.ANKLE[2] + 0.06), 0, 1, 0.3);
      if (b > 0) heelZ = Math.min(heelZ, DIM.ANKLE[2] + 0.06 - b);
    }
  }
  const length = toeZ - heelZ;
  // inner and outer ball: the extreme points of the forefoot in plan view
  let mx = 1e9, mz = 0, lx = -1e9, lz = 0;
  for (let z = heelZ + 0.55 * length; z <= heelZ + 0.86 * length; z += 0.002) {
    for (const y of ys) {
      if (y > 0.04) continue;
      const a = reach((x, _b) => inside(-x, y, z), -(AX + 0.02), 0, 1, 0, 0.2);
      if (a > 0) { const x = AX + 0.02 - a; if (x < mx) { mx = x; mz = z; } }
      const b = reach((x, _b) => inside(x, y, z), AX - 0.02, 0, 1, 0, 0.2);
      if (b > 0) { const x = AX - 0.02 + b; if (x > lx) { lx = x; lz = z; } }
    }
  }
  // girth through both points: the section by the vertical plane that contains them
  const ux = lx - mx, uz = lz - mz, ul = Math.hypot(ux, uz);
  const cx = (mx + lx) / 2, cz = (mz + lz) / 2;
  const ring = outline((s, y) => (y < 0 ? -y + 1e-4 : inside(cx + (ux / ul) * s, y, cz + (uz / ul) * s)), 0, 0.012, 144, 0.15);
  let heel = 0;
  for (let z = heelZ + 0.1 * length; z <= heelZ + 0.2 * length; z += 0.003) {
    let x0 = 1e9, x1 = -1e9;
    for (const y of ys) {
      if (y > 0.04) continue;
      const a = reach((x, _b) => inside(-x, y, z), -(AX + 0.02), 0, 1, 0, 0.2);
      if (a > 0) x0 = Math.min(x0, AX + 0.02 - a);
      const b = reach((x, _b) => inside(x, y, z), AX - 0.02, 0, 1, 0, 0.2);
      if (b > 0) x1 = Math.max(x1, AX - 0.02 + b);
    }
    heel = Math.max(heel, x1 - x0);
  }
  return { length, breadth: ul, breadthAcross: lx - mx, ballGirth: perimeter(hull(ring)), heelBreadth: heel, heelZ, toeZ };
}

export interface Row {
  key: string;
  label: string;
  value: number;
  target?: number;
  /** relative deviation from the target */
  dev?: number;
  tol?: number;
  ok?: boolean;
  unit: 'm' | 'ratio';
}

export interface Measured {
  rows: Row[];
  /** every measurement by key, also the ones without a target */
  v: Record<string, number>;
}

/**
 * Measure the body. Heights that a tape would find by feel are found from the shape (the waist
 * is where the trunk is slimmest, the calf where it is fullest); the girths that are taken at a
 * marked level use the level of the figure's own landmark.
 */
export function measureFigure(): Measured {
  const v: Record<string, number> = {};
  const crotch = crotchHeight();
  v.crotchH = crotch;

  // trunk
  const top = DIM.Y_TOP;
  const [waistY, waistG] = extremum((y) => bodySection(y, 120).girth, crotch + 0.2, top - 0.004, -1);
  const waist = bodySection(waistY);
  v.waistH = waistY;
  v.waistGirth = waistG;
  v.waistBreadth = waist.breadth;
  v.waistDepth = waist.depth;
  v.waistAtTop = waistY > top - 0.008 ? 1 : 0;
  const [abdY] = extremum((y) => frontZ(y), crotch + 0.1, Math.min(waistY, top - 0.02), 1);
  v.abdomenH = abdY;
  v.abdomenFront = frontZ(abdY);
  // the girth changes fast with height here, so it is taken at the landmark, not at the found point
  v.abdomenGirth = bodySection(H.abdomen).girth;
  const [butY] = extremum((y) => rearmost(y)[0], crotch - 0.03, crotch + 0.2, -1);
  const [butZ, butX] = rearmost(butY);
  v.buttockH = butY;
  v.buttockBack = butZ;
  v.buttockX = butX;
  const hip = bodySection(butY);
  v.hipGirth = hip.girth;
  v.hipDepth = hip.depth;
  const [wideY, wideX] = extremum(outerX, crotch - 0.06, crotch + 0.2, 1);
  v.hipWidestH = wideY;
  v.hipBreadth = 2 * wideX;
  // the fold under the buttock: where the back outline turns most sharply from buttock to thigh
  const hh = 0.005;
  const [furY] = extremum((y) => backZ(y + hh, butX) - 2 * backZ(y, butX) + backZ(y - hh, butX), butY - 0.17, butY - 0.03, -1, 0.002);
  v.furrowH = furY;
  v.furrowKink = (backZ(furY + hh, butX) - 2 * backZ(furY, butX) + backZ(furY - hh, butX)) / (hh * hh);
  v.whr = v.waistGirth / v.hipGirth;

  // leg
  const kneeY = DIM.KNEE[1];
  // the kneecap: where the front of the knee stands proudest of the leg on either side of it
  const span = 0.04;
  // (shapes along the leg are read with its lean taken out: that is stance, not shape)
  const front = (y: number) => legFront(y) - leanAt(y);
  const [patY] = extremum((y) => front(y) - 0.5 * (front(y - span) + front(y + span)), kneeY - 0.06, kneeY + 0.07, 1, 0.003);
  v.patellaH = patY;
  const knee = legSection(patY);
  v.kneeBreadth = knee.breadth; v.kneeDepth = knee.depth; v.kneeGirth = knee.girth;
  v.kneeRatio = (crotch - patY) / patY;
  const thigh = legSection(Math.min(H.thighGirth, crotch - 0.004));
  v.thighBreadth = thigh.breadth; v.thighDepth = thigh.depth; v.thighGirth = thigh.girth;
  v.midThighGirth = legSection((crotch + patY) / 2).girth;
  v.belowKneeGirth = legSection(patY - (H.patella - H.belowKnee)).girth;
  const [calfY, calfG] = extremum((y) => legSection(y, 90).girth, DIM.ANKLE[1] + 0.1, patY - 0.07, 1);
  const calf = legSection(calfY);
  v.calfH = calfY;
  v.calfGirth = calfG;
  v.calfBreadth = calf.breadth; v.calfDepth = calf.depth;
  v.calfBehindKnee = knee.z0 - leanAt(patY) - (calf.z0 - leanAt(calfY));
  const [minY, minG] = extremum((y) => legSection(y, 90).girth, DIM.ANKLE[1] + 0.025, calfY - 0.06, -1);
  const lmin = legSection(minY);
  v.legMinH = minY;
  v.legMinGirth = minG;
  v.legMinBreadth = lmin.breadth; v.legMinDepth = lmin.depth;
  v.malleolusInH = H.malleolusIn;
  v.malleolusOutH = H.malleolusOut;

  // how far apart the legs stand
  v.thighGap = 2 * extremum((y) => legSection(y, 72).x0, patY + 0.12, crotch - 0.004, -1, 0.01)[1];
  // lowest height at which the thighs lie against each other
  let touch = crotch;
  for (let y = crotch - 0.002; y > patY + 0.1; y -= 0.002) {
    if (legSection(y, 72).x0 > MID + 0.0004) break;
    touch = y;
  }
  v.thighsTouchFrom = touch;
  v.kneeGap = 2 * knee.x0;
  v.calfGap = 2 * calf.x0;
  v.ankleGap = 2 * lmin.x0;

  const foot = measureFoot();
  v.footLength = foot.length;
  v.footBreadth = foot.breadth;
  v.footBreadthAcross = foot.breadthAcross;
  v.ballGirth = foot.ballGirth;
  v.heelBreadth = foot.heelBreadth;

  const rows: Row[] = [];
  for (const key of Object.keys(TARGETS)) {
    const t = TARGETS[key];
    const value = v[key];
    const dev = value / t.value - 1;
    rows.push({ key, label: t.label, value, target: t.value, dev, tol: t.tol, ok: Math.abs(dev) <= t.tol, unit: t.unit });
  }
  return { rows, v };
}

/** half-widths of the front silhouette at a list of heights: [outer x, inner x (0 above the crotch)] */
export function frontSilhouette(ys: number[]): number[][] {
  const crotch = crotchHeight();
  return ys.map((y) => (y > crotch ? [outerX(y), 0] : [legSection(y, 72).x1, legSection(y, 72).x0]));
}

/** front and back of the side silhouette at a list of heights: [front z, back z] */
export function sideSilhouette(ys: number[]): number[][] {
  const crotch = crotchHeight();
  return ys.map((y) => {
    if (y > crotch) return [Math.max(frontZ(y), frontZ(y, 0.06)), rearmost(y)[0]];
    const s = legSection(y, 72);
    return [s.z1, s.z0];
  });
}

export function formatReport(m: Measured): string {
  const mm = (x: number, unit: string) => (unit === 'm' ? (x * 1000).toFixed(1).padStart(7) : x.toFixed(3).padStart(7));
  const lines = m.rows.map((r) =>
    `${r.ok ? ' ok ' : 'FAIL'} ${r.key.padEnd(15)} ${mm(r.value, r.unit)} ${mm(r.target!, r.unit)} ${((r.dev! * 100).toFixed(1) + '%').padStart(7)}  ±${(r.tol! * 100).toFixed(1)}%  ${r.label}`);
  // whatever has no target: lengths in millimetres, a flag or a curvature as it is
  const plain = (k: string) => k === 'waistAtTop' || k.endsWith('Kink');
  const extra = Object.keys(m.v).filter((k) => !TARGETS[k]).map((k) => `${k}=${plain(k) ? m.v[k].toFixed(0) : (m.v[k] * 1000).toFixed(1)}`);
  return lines.join('\n') + '\n' + extra.join('  ');
}
