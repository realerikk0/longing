// A mesh of the surface where a signed distance is zero.
//
// The legs are a grid wound round two axes (bodyMesh.ts), which suits two tubes. A trunk with
// arms, hands with fingers and a head are not tubes: here the surface is found where it lies,
// whatever its shape, on a grid of cubes (naive surface nets: one vertex in every cube the
// surface passes through, one quad across every edge of the grid it crosses).
//
// The distance need not be exact, but it may not be far too large: a cube further from the
// surface than the distance says is skipped unseen (see `slack`).

export interface NetMesh {
  /** vertices */
  n: number;
  pos: Float32Array;
  nrm: Float32Array;
  indices: Uint32Array;
  /** the bones its vertices follow, where that is known already (Skinned of upperBody.ts) */
  bones?: { wIdx: Uint8Array; wVal: Float32Array; arm: Float32Array };
}

export interface NetOptions {
  /** the box that is searched: min x, y, z, max x, y, z */
  box: number[];
  /** the edge of a cube, metres */
  h: number;
  /** a quad is kept where this says so of its middle (none: all are) */
  keep?: (x: number, y: number, z: number) => boolean;
  /** by how much the true distance may be less than the function says, as a factor (1: it is exact) */
  slack?: number;
  /** the surface is the same on both sides of x = 0: the function is only asked for x >= 0 */
  mirror?: boolean;
}

/** cubes to a block: a block whose middle is far from the surface is not looked into */
const BLOCK = 4;
/** how far each node of a block is from its middle, and the diagonal of a cube more, in cubes: a node's number is a + (BLOCK + 1) (b + (BLOCK + 1) c) */
const REACH = Float64Array.from({ length: (BLOCK + 1) ** 3 }, (_, n) => {
  const a = n % (BLOCK + 1), b = Math.floor(n / (BLOCK + 1)) % (BLOCK + 1), c = Math.floor(n / (BLOCK + 1) ** 2);
  return Math.hypot(a - BLOCK / 2, b - BLOCK / 2, c - BLOCK / 2) + Math.sqrt(3);
});

export function surfaceNet(sdf: (x: number, y: number, z: number) => number, opt: NetOptions): NetMesh {
  const h = opt.h, slack = opt.slack ?? 1.4, mirror = opt.mirror ?? false;
  const round = (n: number) => Math.ceil(n / BLOCK) * BLOCK;
  let x0 = opt.box[0];
  const y0 = opt.box[1], z0 = opt.box[2];
  let nx = round(Math.ceil((opt.box[3] - x0) / h));
  if (mirror) {
    // nodes on both sides of x = 0 at the same distances from it, and one on it
    const half = round(Math.ceil(Math.max(-opt.box[0], opt.box[3]) / h));
    nx = 2 * half;
    x0 = -half * h;
  }
  const ny = round(Math.ceil((opt.box[4] - y0) / h)), nz = round(Math.ceil((opt.box[5] - z0) / h));
  const sx = nx + 1, sy = ny + 1, sz = nz + 1;
  const node = (i: number, j: number, k: number) => (k * sy + j) * sx + i;
  const val = new Float32Array(sx * sy * sz);
  const f = mirror ? (x: number, y: number, z: number) => sdf(Math.abs(x), y, z) : sdf;

  // the distance at the nodes: block by block, and only where the surface can be
  const far = Math.sqrt(3) * 0.5 * BLOCK * h * slack + h;
  const iFrom = mirror ? nx / 2 : 0;
  for (let k = 0; k < nz; k += BLOCK) for (let j = 0; j < ny; j += BLOCK) for (let i = iFrom; i < nx; i += BLOCK) {
    const d = f(x0 + (i + BLOCK / 2) * h, y0 + (j + BLOCK / 2) * h, z0 + (k + BLOCK / 2) * h);
    const whole = Math.abs(d) > far;
    // (the far faces of a block belong to the next one, except at the end of the grid)
    const ie = i + BLOCK === nx ? BLOCK : BLOCK - 1, je = j + BLOCK === ny ? BLOCK : BLOCK - 1, ke = k + BLOCK === nz ? BLOCK : BLOCK - 1;
    for (let c = 0; c <= ke; c++) for (let b = 0; b <= je; b++) for (let a = 0; a <= ie; a++) {
      // (a node of which the middle of the block says that no cube at it can have the surface in it is not asked for either)
      const skip = whole || Math.abs(d) > slack * h * REACH[a + (BLOCK + 1) * (b + (BLOCK + 1) * c)];
      val[node(i + a, j + b, k + c)] = skip ? d : f(x0 + (i + a) * h, y0 + (j + b) * h, z0 + (k + c) * h);
    }
  }
  if (mirror) {
    for (let k = 0; k < sz; k++) for (let j = 0; j < sy; j++) for (let i = 0; i < nx / 2; i++) val[node(i, j, k)] = val[node(nx - i, j, k)];
  }

  // a vertex in every cube the surface passes through: the mean of where it crosses the cube's edges
  const cube = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  const vert = new Int32Array(nx * ny * nz).fill(-1);
  const P: number[] = [];
  const corner = new Float32Array(8);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let inside = 0;
    for (let c = 0; c < 8; c++) {
      const v = val[node(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))];
      corner[c] = v;
      if (v < 0) inside++;
    }
    if (inside === 0 || inside === 8) continue;
    let px = 0, py = 0, pz = 0, m = 0;
    for (let e = 0; e < 12; e++) {
      const axis = e >> 2, r = e & 3;
      // the two corners of an edge along `axis`: the other two axes take the bits of r
      const u = axis === 0 ? 1 : 0, v = axis === 2 ? 1 : 2;
      const a = ((r & 1) << u) | ((r >> 1) << v), b = a | (1 << axis);
      const da = corner[a], db = corner[b];
      if ((da < 0) === (db < 0)) continue;
      const t = da / (da - db);
      px += (a & 1) + (axis === 0 ? t : 0);
      py += ((a >> 1) & 1) + (axis === 1 ? t : 0);
      pz += (a >> 2) + (axis === 2 ? t : 0);
      m++;
    }
    vert[cube(i, j, k)] = P.length / 3;
    P.push(x0 + (i + px / m) * h, y0 + (j + py / m) * h, z0 + (k + pz / m) * h);
  }

  // a quad across every edge of the grid whose ends lie on either side of the surface
  const I: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (opt.keep) {
      const x = (P[a * 3] + P[b * 3] + P[c * 3] + P[d * 3]) / 4, y = (P[a * 3 + 1] + P[b * 3 + 1] + P[c * 3 + 1] + P[d * 3 + 1]) / 4, z = (P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2] + P[d * 3 + 2]) / 4;
      if (!opt.keep(x, y, z)) return;
    }
    // split along the shorter diagonal
    const d1 = (P[a * 3] - P[c * 3]) ** 2 + (P[a * 3 + 1] - P[c * 3 + 1]) ** 2 + (P[a * 3 + 2] - P[c * 3 + 2]) ** 2;
    const d2 = (P[b * 3] - P[d * 3]) ** 2 + (P[b * 3 + 1] - P[d * 3 + 1]) ** 2 + (P[b * 3 + 2] - P[d * 3 + 2]) ** 2;
    if (d1 <= d2) { if (flip) I.push(a, c, b, a, d, c); else I.push(a, b, c, a, c, d); }
    else if (flip) I.push(a, d, b, b, d, c); else I.push(a, b, d, b, c, d);
  };
  for (let k = 1; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) {
    const v0 = val[node(i, j, k)] < 0;
    if (v0 !== (val[node(i + 1, j, k)] < 0)) quad(vert[cube(i, j - 1, k - 1)], vert[cube(i, j, k - 1)], vert[cube(i, j, k)], vert[cube(i, j - 1, k)], !v0);
    if (v0 !== (val[node(i, j + 1, k)] < 0)) quad(vert[cube(i - 1, j, k - 1)], vert[cube(i - 1, j, k)], vert[cube(i, j, k)], vert[cube(i, j, k - 1)], !v0);
    if (v0 !== (val[node(i, j, k + 1)] < 0)) quad(vert[cube(i - 1, j - 1, k)], vert[cube(i, j - 1, k)], vert[cube(i, j, k)], vert[cube(i - 1, j, k)], !v0);
  }

  // only the vertices that are used, each drawn onto the surface, with the way out of it
  const used = new Int32Array(P.length / 3).fill(-1);
  let n = 0;
  for (let t = 0; t < I.length; t++) { if (used[I[t]] < 0) used[I[t]] = n++; I[t] = used[I[t]]; }
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3);
  const e = h * 0.25;
  const settle = (v: number) => {
    const u = used[v];
    let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], gx = 0, gy = 1, gz = 0;
    for (let it = 0; it < 2; it++) {
      const d = f(x, y, z);
      gx = f(x + e, y, z) - f(x - e, y, z); gy = f(x, y + e, z) - f(x, y - e, z); gz = f(x, y, z + e) - f(x, y, z - e);
      const l = Math.hypot(gx, gy, gz) || 1;
      gx /= l; gy /= l; gz /= l;
      // (no further than it could have been off: a distance that is wrong does not throw it across the body)
      const step = Math.max(-h, Math.min(h, d * ((2 * e) / l)));
      x -= gx * step; y -= gy * step; z -= gz * step;
    }
    pos[u * 3] = x; pos[u * 3 + 1] = y; pos[u * 3 + 2] = z;
    nrm[u * 3] = gx; nrm[u * 3 + 1] = gy; nrm[u * 3 + 2] = gz;
  };
  if (mirror) {
    // one half is worked out and the other is its image
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = nx / 2; i < nx; i++) {
      const v = vert[cube(i, j, k)], w = vert[cube(nx - 1 - i, j, k)];
      if (v >= 0 && used[v] >= 0) settle(v);
      if (w < 0 || used[w] < 0) continue;
      const u = used[w] * 3;
      if (v >= 0 && used[v] >= 0) {
        const o = used[v] * 3;
        pos[u] = -pos[o]; pos[u + 1] = pos[o + 1]; pos[u + 2] = pos[o + 2];
        nrm[u] = -nrm[o]; nrm[u + 1] = nrm[o + 1]; nrm[u + 2] = nrm[o + 2];
      } else settle(w);
    }
  } else for (let v = 0; v < used.length; v++) if (used[v] >= 0) settle(v);
  return { n, pos, nrm, indices: Uint32Array.from(I) };
}
