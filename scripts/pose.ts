// Poses the body at the limits of its joints and looks for skin that ends up inside another
// part of the body.
//
//   node scripts/run.mjs scripts/pose.ts
//
// From every skin vertex a line is cast outward along its normal. If the first thing it meets
// is the inside of the skin, the vertex is buried; how deep is its distance to the nearest skin
// that it lies behind, leaving out the patch of skin around the vertex itself.
// A fold (the back of a bent knee, the groin of a lifted leg) buries skin by design; what must
// not happen is one part sinking deep into another.
import { BodyMesh } from '../src/body/bodyMesh';
import { DIM } from '../src/body/sdf';
import { LIMITS, Skeleton, zeroPose, type LegPose } from '../src/body/skeleton';

const body = new BodyMesh();
const skel = new Skeleton();
const tri = body.indices, rMap = body.rMap, nTri = Math.floor(tri.length / 3);

const part = (v: number) => {
  const y = body.rest[v * 3 + 1];
  return y > DIM.HIP[1] - 0.075 ? 'pelvis' : y > DIM.KNEE[1] + 0.05 ? 'thigh' : y > DIM.KNEE[1] - 0.05 ? 'knee' : y > DIM.ANKLE[1] + 0.03 ? 'shin' : 'foot';
};
const sideOf = (v: number) => (body.rest[v * 3] >= 0 ? 'L' : 'R');

const CELL = 0.02, REACH = 0.25, EPS = 0.0004, PATCH = 5, FAR = 0.06;
const rowOf = (body as any).rowOf as Int32Array, colOf = (body as any).colOf as Int32Array, legOf = (body as any).sideOf as Int32Array;
const NU = 64;
/** are two vertices neighbours on the grid of the same leg? */
const near = (a: number, b: number) => {
  if (legOf[a] !== legOf[b] || Math.abs(rowOf[a] - rowOf[b]) > PATCH) return false;
  const dc = Math.abs((colOf[a] % NU) - (colOf[b] % NU));
  return Math.min(dc, NU - dc) <= PATCH;
};
/** distance from p to the triangle a b c */
function toTriangle(p: number[], a: number[], b: number[], c: number[]): number {
  const sub = (u: number[], v: number[]) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
  const dot = (u: number[], v: number[]) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  let q: number[];
  if (d1 <= 0 && d2 <= 0) q = a;
  else {
    const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
    if (d3 >= 0 && d4 <= d3) q = b;
    else {
      const vc = d1 * d4 - d3 * d2;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) { const t = d1 / (d1 - d3); q = [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t]; }
      else {
        const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
        if (d6 >= 0 && d5 <= d6) q = c;
        else {
          const vb = d5 * d2 - d1 * d6;
          if (vb <= 0 && d2 >= 0 && d6 <= 0) { const t = d2 / (d2 - d6); q = [a[0] + ac[0] * t, a[1] + ac[1] * t, a[2] + ac[2] * t]; }
          else {
            const va = d3 * d6 - d5 * d4;
            if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const t = (d4 - d3) / (d4 - d3 + d5 - d6); q = [b[0] + (c[0] - b[0]) * t, b[1] + (c[1] - b[1]) * t, b[2] + (c[2] - b[2]) * t]; }
            else { const den = 1 / (va + vb + vc), v = vb * den, w = vc * den; q = [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]; }
          }
        }
      }
    }
  }
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}
function check(name: string, left: Partial<LegPose>, right: Partial<LegPose> = {}) {
  skel.pose = [{ ...zeroPose(), ...left }, { ...zeroPose(), ...right }];
  skel.update();
  body.skin(skel);
  const P = body.pos, N = body.nrm;
  for (let i = 0; i < body.n * 3; i++) if (!Number.isFinite(P[i])) throw new Error(`${name}: the skin has a vertex that is not a number`);

  // triangles in a grid
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let v = 0; v < body.n; v++) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], P[v * 3 + c]); hi[c] = Math.max(hi[c], P[v * 3 + c]); }
  lo = lo.map((x) => x - CELL);
  const dim = hi.map((x, c) => Math.floor((x + CELL - lo[c]) / CELL) + 1);
  const cells = new Map<number, number[]>();
  const key = (x: number, y: number, z: number) => (x * dim[1] + y) * dim[2] + z;
  const at = (x: number, c: number) => Math.min(dim[c] - 1, Math.max(0, Math.floor((x - lo[c]) / CELL)));
  for (let t = 0; t < nTri; t++) {
    const a = rMap[tri[t * 3]] * 3, b = rMap[tri[t * 3 + 1]] * 3, c = rMap[tri[t * 3 + 2]] * 3;
    if (a === b || b === c || a === c) continue;
    const r = [0, 1, 2].map((k) => [at(Math.min(P[a + k], P[b + k], P[c + k]), k), at(Math.max(P[a + k], P[b + k], P[c + k]), k)]);
    for (let x = r[0][0]; x <= r[0][1]; x++) for (let y = r[1][0]; y <= r[1][1]; y++) for (let z = r[2][0]; z <= r[2][1]; z++) {
      const k = key(x, y, z);
      let l = cells.get(k);
      if (!l) cells.set(k, (l = []));
      l.push(t);
    }
  }
  const stamp = new Int32Array(nTri).fill(-1);
  const found = new Map<string, { n: number; deep: number; deeper: number; worst: number; at: number[] }>();
  let buried = 0, worst = 0;
  for (let v = 0; v < body.n; v++) {
    const ox = P[v * 3] + N[v * 3] * EPS, oy = P[v * 3 + 1] + N[v * 3 + 1] * EPS, oz = P[v * 3 + 2] + N[v * 3 + 2] * EPS;
    const dx = N[v * 3], dy = N[v * 3 + 1], dz = N[v * 3 + 2];
    let best = REACH, facing = 0, hit = -1, lastKey = -1;
    for (let s = 0; s <= REACH && s < best + CELL; s += CELL / 2) {
      const cx = at(ox + dx * s, 0), cy = at(oy + dy * s, 1), cz = at(oz + dz * s, 2);
      for (let ix = Math.max(0, cx - 1); ix <= Math.min(dim[0] - 1, cx + 1); ix++) for (let iy = Math.max(0, cy - 1); iy <= Math.min(dim[1] - 1, cy + 1); iy++) for (let iz = Math.max(0, cz - 1); iz <= Math.min(dim[2] - 1, cz + 1); iz++) {
        const k = key(ix, iy, iz);
        if (k === lastKey) continue;
        const l = cells.get(k);
        if (!l) continue;
        for (const t of l) {
          if (stamp[t] === v) continue;
          stamp[t] = v;
          const ia = rMap[tri[t * 3]], ib = rMap[tri[t * 3 + 1]], ic = rMap[tri[t * 3 + 2]];
          if (ia === v || ib === v || ic === v) continue;
          const a = ia * 3, b = ib * 3, c = ic * 3;
          // Möller–Trumbore
          const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2];
          const e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2];
          const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
          const det = e1x * px + e1y * py + e1z * pz;
          if (Math.abs(det) < 1e-14) continue;
          const tx = ox - P[a], ty = oy - P[a + 1], tz = oz - P[a + 2];
          const u = (tx * px + ty * py + tz * pz) / det;
          if (u < 0 || u > 1) continue;
          const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
          const w = (dx * qx + dy * qy + dz * qz) / det;
          if (w < 0 || u + w > 1) continue;
          const dist = (e2x * qx + e2y * qy + e2z * qz) / det;
          if (dist <= 0 || dist >= best) continue;
          best = dist; hit = ia;
          // det > 0: the line meets the triangle from its front
          facing = det > 0 ? 1 : -1;
        }
        lastKey = k;
      }
    }
    if (facing !== -1) continue;
    // how deep: the nearest skin this vertex lies behind
    const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
    let depth = FAR;
    const c0 = [at(p[0] - FAR, 0), at(p[1] - FAR, 1), at(p[2] - FAR, 2)], c1 = [at(p[0] + FAR, 0), at(p[1] + FAR, 1), at(p[2] + FAR, 2)];
    for (let ix = c0[0]; ix <= c1[0]; ix++) for (let iy = c0[1]; iy <= c1[1]; iy++) for (let iz = c0[2]; iz <= c1[2]; iz++) {
      const l = cells.get(key(ix, iy, iz));
      if (!l) continue;
      for (const t of l) {
        if (stamp[t] === -2 - v) continue;
        stamp[t] = -2 - v;
        const ia = rMap[tri[t * 3]], ib = rMap[tri[t * 3 + 1]], ic = rMap[tri[t * 3 + 2]];
        if (near(v, ia) || near(v, ib) || near(v, ic)) continue;
        const a = [P[ia * 3], P[ia * 3 + 1], P[ia * 3 + 2]], b = [P[ib * 3], P[ib * 3 + 1], P[ib * 3 + 2]], c = [P[ic * 3], P[ic * 3 + 1], P[ic * 3 + 2]];
        const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
        const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
        const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if ((p[0] - a[0]) * nx + (p[1] - a[1]) * ny + (p[2] - a[2]) * nz >= 0) continue; // in front of it
        const d = toTriangle(p, a, b, c);
        if (d < depth) { depth = d; hit = ia; }
      }
    }
    best = depth;
    buried++;
    worst = Math.max(worst, best);
    const k = `${sideOf(v)} ${part(v)} in ${sideOf(hit)} ${part(hit)}`;
    const f = found.get(k) ?? { n: 0, deep: 0, deeper: 0, worst: 0, at: [] };
    f.n++;
    if (best > 0.01) f.deep++;
    if (best > 0.02) f.deeper++;
    if (best > f.worst) { f.worst = best; f.at = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]; }
    found.set(k, f);
  }
  console.log(`${name}: ${buried} of ${body.n} vertices under the skin, deepest ${(worst * 1000).toFixed(1)} mm`);
  if (worst > LIMIT) failed.push(`${name}: skin lies ${(worst * 1000).toFixed(1)} mm under other skin`);
  for (const [k, f] of [...found].sort((a, b) => b[1].worst - a[1].worst)) {
    if (f.worst < 0.002) continue;
    console.log(`    ${k.padEnd(26)} ${String(f.n).padStart(5)} vertices, ${String(f.deep).padStart(4)} deeper than 10 mm, ${String(f.deeper).padStart(4)} than 20 mm, deepest ${(f.worst * 1000).toFixed(1)} mm at ${f.at.map((x) => (x * 1000).toFixed(0)).join(' ')}`);
  }
}

/** Folds bury skin up to about 4 cm (the calf against the back of the thigh). Deeper means parts pass through each other. */
const LIMIT = 0.045;
const failed: string[] = [];
const F = LIMITS.flex[1], K = LIMITS.knee[1];
check('standing', {});
check('thigh up, knee folded', { flex: F, knee: K });
check('thigh up, leg straight', { flex: F });
check('heel to the seat', { knee: K });
check('thigh back, knee folded', { flex: LIMITS.flex[0], knee: K });
check('thigh up and out, folded', { flex: 1.2, knee: K, abd: LIMITS.abd[1], twist: LIMITS.twist[1] });
check('legs crossed', { flex: 0.5, abd: LIMITS.abd[0] }, { abd: LIMITS.abd[0] });
check('both thighs up, folded', { flex: F, knee: K }, { flex: F, knee: K });
check('toes pointed', { ankle: LIMITS.ankle[1] }, { ankle: LIMITS.ankle[0] });
if (failed.length) {
  console.log('\nFAILED\n  ' + failed.join('\n  '));
  process.exit(1);
}
console.log('\nno part passes through another');
