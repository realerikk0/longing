// What the shapes of the figure above the waist are made of: lofts, round cones, ellipsoids,
// and the smooth joining of distances. (upperShape.ts and headShape.ts build with these.)

export type V3 = [number, number, number];
export const add = (a: V3, b: V3, s = 1): V3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** v turned about the unit axis u by an angle */
export function turn(v: V3, u: V3, ang: number): V3 {
  const c = Math.cos(ang), s = Math.sin(ang), d = dot(u, v), x = cross(u, v);
  return [v[0] * c + x[0] * s + u[0] * d * (1 - c), v[1] * c + x[1] * s + u[1] * d * (1 - c), v[2] * c + x[2] * s + u[2] * d * (1 - c)];
}

/** smooth curve through keys [t, v1, v2, ...], t ascending */
export function curve(keys: number[][], t: number): number[] {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0].slice(1);
  if (t >= keys[n - 1][0]) return keys[n - 1].slice(1);
  let i = 0;
  while (keys[i + 1][0] < t) i++;
  const k0 = keys[Math.max(0, i - 1)], k1 = keys[i], k2 = keys[i + 1], k3 = keys[Math.min(n - 1, i + 2)];
  const h = k2[0] - k1[0], u = (t - k1[0]) / h, u2 = u * u, u3 = u2 * u;
  const out: number[] = [];
  for (let c = 1; c < k1.length; c++) {
    const m1 = i > 0 ? (k2[c] - k0[c]) / (k2[0] - k0[0]) : (k2[c] - k1[c]) / h;
    const m2 = i + 2 < n ? (k3[c] - k1[c]) / (k3[0] - k1[0]) : (k2[c] - k1[c]) / h;
    out.push((2 * u3 - 3 * u2 + 1) * k1[c] + (u3 - 2 * u2 + u) * h * m1 + (-2 * u3 + 3 * u2) * k2[c] + (u3 - u2) * h * m2);
  }
  return out;
}

/**
 * A stack of sections along a straight axis. Every section has a centre and four radii, one
 * per quadrant, and an exponent for how square it is (2: an ellipse).
 */
export interface Loft {
  o: V3; ax: V3; e1: V3; e2: V3;
  t0: number; dt: number; n: number;
  /** per section: centre along e1, e2; radius toward +e1, -e1, +e2, -e2; exponent of the +e2 half, of the -e2 half */
  d: Float64Array;
}
export const LS = 8;

export function makeLoft(o: V3, ax: V3, e1: V3, e2: V3, t0: number, t1: number, keys: number[][], round0 = 0, round1 = 0): Loft {
  // (a key that gives no exponent is an ellipse; one that gives one has it for both halves)
  keys = keys.map((k) => [k[0], k[1], k[2], k[3], k[4], k[5], k[6], k[7] ?? 2, k[8] ?? k[7] ?? 2]);
  const dt = 0.001, n = Math.round((t1 - t0) / dt) + 1, d = new Float64Array(n * LS);
  for (let i = 0; i < n; i++) {
    const t = t0 + i * dt, v = curve(keys, t);
    // toward an end that is rounded off the sections shrink as a dome does
    let g = 1;
    if (round0 > 0 && t < t0 + round0) g = Math.sqrt(Math.max(0, 1 - ((t0 + round0 - t) / round0) ** 2));
    if (round1 > 0 && t > t1 - round1) g = Math.sqrt(Math.max(0, 1 - ((t - (t1 - round1)) / round1) ** 2));
    d[i * LS] = v[0]; d[i * LS + 1] = v[1];
    for (let c = 2; c < 6; c++) d[i * LS + c] = Math.max(v[c] * g, 0.0004);
    d[i * LS + 6] = v[6] ?? 2; d[i * LS + 7] = v[7] ?? v[6] ?? 2;
  }
  return { o, ax, e1, e2, t0, dt, n, d };
}

export function sdLoft(L: Loft, x: number, y: number, z: number): number {
  const px = x - L.o[0], py = y - L.o[1], pz = z - L.o[2];
  const t = px * L.ax[0] + py * L.ax[1] + pz * L.ax[2];
  let u = (t - L.t0) / L.dt, e = 0;
  const nm = L.n - 1;
  if (u < 0) { e = -u * L.dt; u = 0; } else if (u > nm) { e = (u - nm) * L.dt; u = nm; }
  let i = u | 0;
  if (i >= nm) i = nm - 1;
  const f = u - i, g = 1 - f, o = i * LS, p = o + LS, D = L.d;
  const da = px * L.e1[0] + py * L.e1[1] + pz * L.e1[2] - (D[o] * g + D[p] * f);
  const db = px * L.e2[0] + py * L.e2[1] + pz * L.e2[2] - (D[o + 1] * g + D[p + 1] * f);
  const ra = da > 0 ? D[o + 2] * g + D[p + 2] * f : D[o + 3] * g + D[p + 3] * f;
  const rb = db > 0 ? D[o + 4] * g + D[p + 4] * f : D[o + 5] * g + D[p + 5] * f;
  const qa = da / ra, qb = db / rb;
  const nb = db > 0 ? D[o + 6] * g + D[p + 6] * f : D[o + 7] * g + D[p + 7] * f;
  let d: number;
  if (nb !== 2) {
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

export function sdRoundCone(px: number, py: number, pz: number, a: V3, b: V3, r1: number, r2: number): number {
  const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2];
  const l2 = bax * bax + bay * bay + baz * baz, rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
  const pax = px - a[0], pay = py - a[1], paz = pz - a[2];
  const y = pax * bax + pay * bay + paz * baz, z = y - l2;
  const qx = pax * l2 - bax * y, qy = pay * l2 - bay * y, qz = paz * l2 - baz * y;
  const x2 = qx * qx + qy * qy + qz * qz, y2 = y * y * l2, z2 = z * z * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
  return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}

export function sdEllipsoid(px: number, py: number, pz: number, rx: number, ry: number, rz: number): number {
  const ax = px / rx, ay = py / ry, az = pz / rz;
  const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
  if (k0 < 1e-6) return -Math.min(rx, ry, rz);
  const bx = ax / rx, by = ay / ry, bz = az / rz;
  return (k0 * (k0 - 1)) / Math.sqrt(bx * bx + by * by + bz * bz);
}

/** the smaller of two distances, rounded where they meet over a width k */
export function smin(a: number, b: number, k: number): number {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

