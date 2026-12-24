// The head as it is drawn, and how far off it a place is: read out of headCode.ts.
//
// The form of a face is not to be had from a handful of balls and lofts: what makes it one lies
// in the lids, the lips, the wings of the nose. So the head is a mesh, bent from one that was
// sculpted after scans of people onto the measures of this face (scripts/head). What
// is kept of it is half: the corners of a coarse mesh of four-sided faces, and for the points
// that halve its edges and faces, and halve them once more about the eyes, the nose and the
// mouth, how far each lies off the middle of its neighbours. The other half is its image.
//
// Whatever asks how far a place is from the head (the hair that lies on it, the light it stands
// in, the bones that move the skin) asks a grid of distances made from the same mesh.
//
// Frame: that of the head (headShape.ts): metres on a head 228 mm high, x to the figure's left,
// y up from the height of the chin, z forward from the opening of the ear.

import { HEAD_AT, HEAD_BALL_AT, HEAD_CODE, HEAD_COUNT, HEAD_GRID } from './headCode';

/** the eyeball of the +X side: its middle and its radius */
export const BALL = { at: [HEAD_BALL_AT[0] / 1000, HEAD_BALL_AT[1] / 1000, HEAD_BALL_AT[2] / 1000] as [number, number, number], r: HEAD_BALL_AT[3] / 1000 };

/** what a place on the head is part of (HeadHalf.zone) */
export const ZONE = { skin: 0, lip: 1, mouth: 2, lidUp: 3, lidDown: 4, nostril: 5 } as const;

/** lines on the face, as rows of points of the mesh, from the middle of the face or the inner corner of the eye outward */
export interface FaceLines {
  /** the outer edge of the rim of the upper lid, where the lashes stand, and of the lower one */
  lidUp: number[]; lidDown: number[];
  /** the inner edge of the rims, on the eyeball */
  rimUp: number[]; rimDown: number[];
  /** the edge of the red of the lips, and where the two of them meet */
  lipUp: number[]; lipDown: number[]; meetUp: number[]; meetDown: number[];
  /** the rim of the nostril (it closes on itself) */
  nostril: number[];
}

export interface HeadHalf {
  n: number;
  /** x, y, z (metres), those on the middle line at x = 0 */
  pos: Float32Array;
  nrm: Float32Array;
  indices: Uint32Array;
  zone: Uint8Array;
  line: FaceLines;
}

const bytes = (() => {
  let got: Uint8Array | null = null;
  return () => got ??= Uint8Array.from(atob(HEAD_CODE), (c) => c.charCodeAt(0));
})();
const part = (name: keyof typeof HEAD_AT) => bytes().slice(HEAD_AT[name][0], HEAD_AT[name][0] + HEAD_AT[name][1]);

/** the step of the numbers the mesh is told in, metres */
const STEP = 1e-5;

function readHalf(): HeadHalf {
  const { cage: nC, mid, small, faces: nF } = HEAD_COUNT, n = nC + mid + small;
  const cage = new Int16Array(part('cage').buffer), face = new Uint16Array(part('faces').buffer), offM = new Int16Array(part('mid').buffer), offS = new Int8Array(part('small').buffer);
  const fine = part('fine'), kind = part('zone'), rings = new Uint16Array(part('rings').buffer);
  const p = new Float64Array(n * 3), zone = new Uint8Array(n);
  for (let i = 0; i < nC * 3; i++) p[i] = cage[i] * STEP;
  let at = nC;
  /** the next point: so far off the middle of these */
  const put = (z: number, ...near: number[]): number => {
    const o = (at - nC) * 3;
    for (let k = 0; k < 3; k++) {
      let s = 0;
      for (const v of near) s += p[v * 3 + k];
      p[at * 3 + k] = s / near.length + (at < nC + mid ? offM[o + k] : offS[o + k - mid * 3]) * STEP;
    }
    zone[at] = z;
    return at++;
  };
  // the middles of the edges (by the two corners, the smaller first) and of the faces
  const edge = new Map<number, number>(), middle = new Int32Array(nF);
  const key = (a: number, b: number) => (a < b ? a * 65536 + b : b * 65536 + a);
  const corners = (f: number) => { const o = f * 4; return face[o + 3] === 0xffff ? [face[o], face[o + 1], face[o + 2]] : [face[o], face[o + 1], face[o + 2], face[o + 3]]; };
  for (let f = 0; f < nF; f++) {
    const c = corners(f), z = kind[f];
    for (let k = 0; k < c.length; k++) {
      const a = c[k], b = c[(k + 1) % c.length], e = key(a, b), have = edge.get(e);
      if (z > zone[a]) zone[a] = z;
      if (have === undefined) edge.set(e, put(z, a, b)); else if (z > zone[have]) zone[have] = z;
    }
    middle[f] = put(z, ...c);
  }
  // the finer points: a quarter of the way along an edge (by the corner it is near and the other), between the middle of an edge and that of the face, and in the middle of a quarter of the face
  const quarter = new Map<number, number>(), isFine = (f: number) => (fine[f >> 3] >> (f & 7)) & 1;
  const side = new Map<number, number>(), inner = new Map<number, number>();
  for (let f = 0; f < nF; f++) if (isFine(f)) {
    const c = corners(f), m = c.length, z = kind[f], mids = c.map((a, k) => edge.get(key(a, c[(k + 1) % m]))!);
    for (let k = 0; k < m; k++) {
      const a = c[k], b = c[(k + 1) % m], q = a * 65536 + b, r = b * 65536 + a;
      const qa = quarter.get(q), qb = quarter.get(r);
      if (qa === undefined) { quarter.set(q, put(z, a, mids[k])); quarter.set(r, put(z, b, mids[k])); }
      else { if (z > zone[qa]) zone[qa] = z; if (z > zone[qb!]) zone[qb!] = z; }
      side.set(f * 4 + k, put(z, mids[k], middle[f]));
    }
    for (let k = 0; k < m; k++) inner.set(f * 4 + k, put(z, c[k], mids[k], middle[f], mids[(k + m - 1) % m]));
  }
  // the triangles: each face in as many corners as it has, each corner finely or coarsely
  const tri: number[] = [];
  const quad = (a: number, b: number, c: number, d: number) => { tri.push(a, b, c, a, c, d); };
  for (let f = 0; f < nF; f++) {
    const c = corners(f), m = c.length, M = middle[f];
    for (let k = 0; k < m; k++) {
      const a = c[k], b = c[(k + 1) % m], w = c[(k + m - 1) % m], e1 = edge.get(key(a, b))!, e0 = edge.get(key(a, w))!, q1 = quarter.get(a * 65536 + b), q0 = quarter.get(a * 65536 + w);
      if (isFine(f)) {
        const t = inner.get(f * 4 + k)!, s1 = side.get(f * 4 + k)!, s0 = side.get(f * 4 + (k + m - 1) % m)!;
        quad(a, q1!, t, q0!); quad(q1!, e1, s1, t); quad(t, s1, M, s0); quad(q0!, t, s0, e0);
      } else {
        // (where a finer face lies next to it, its edge has a point more: it is taken in, and there is no crack)
        const ring = [e0, ...(q0 === undefined ? [] : [q0]), a, ...(q1 === undefined ? [] : [q1]), e1];
        for (let j = 0; j + 1 < ring.length; j++) tri.push(M, ring[j], ring[j + 1]);
      }
    }
  }
  const pos = Float32Array.from(p), indices = Uint32Array.from(tri), nrm = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) if (Math.abs(pos[i * 3]) < 1e-8) pos[i * 3] = 0;
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t] * 3, b = tri[t + 1] * 3, c = tri[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const v of [a, b, c]) { nrm[v] += nx * 1e6; nrm[v + 1] += ny * 1e6; nrm[v + 2] += nz * 1e6; }
  }
  for (let i = 0; i < n * 3; i += 3) {
    // (on the middle line the other half pulls as much the other way)
    if (pos[i] === 0) nrm[i] = 0;
    const l = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]) || 1;
    nrm[i] /= l; nrm[i + 1] /= l; nrm[i + 2] /= l;
  }
  // the lines, with all the points there are along them
  const rows: number[][] = [];
  for (let i = 0; i < rings.length; i += rings[i] + 1) rows.push([...rings.subarray(i + 1, i + 1 + rings[i])]);
  const along = (row: number[], close = false): number[] => {
    const out: number[] = [];
    for (let i = 0; i < row.length - (close ? 0 : 1); i++) {
      const a = row[i], b = row[(i + 1) % row.length], q = quarter.get(a * 65536 + b), r = quarter.get(b * 65536 + a);
      out.push(a); if (q !== undefined) out.push(q); out.push(edge.get(key(a, b))!); if (r !== undefined) out.push(r);
    }
    out.push(close ? row[0] : row[row.length - 1]);
    return out;
  };
  const [lidUp, lidDown, rimUp, rimDown, lipUp, lipDown, meetUp, meetDown] = rows.map((r) => along(r));
  return { n, pos, nrm, indices, zone, line: { lidUp, lidDown, rimUp, rimDown, lipUp, lipDown, meetUp, meetDown, nostril: along(rows[8], true) } };
}
let half: HeadHalf | null = null;
/** the +X half of the head, eyeballs left out. (It is one and the same for all who ask: not to be written in.) */
export const headHalf = (): HeadHalf => half ??= readHalf();

/** how far up the neck a place is, along the way it leans forward */
export const upNeck = (y: number, z: number) => 0.80 * y + 0.60 * z;
/**
 * Below the first of these heights up the neck the neck is that of upperShape.ts, above the
 * second it is the head's; between them the two are the same surface to half a millimetre.
 */
export const NECK_JOIN = [-0.028, -0.012];

/** the whole head, down to where the neck takes over: the points of the +X half first, then the images of those that are not on the middle line */
export interface HeadMesh {
  n: number; pos: Float32Array; nrm: Float32Array; indices: Uint32Array;
  /** the point of the +X half each point is, or is the image of */
  of: Int32Array;
}
export function headMesh(): HeadMesh {
  const h = headHalf(), ends = NECK_JOIN[0] - 0.004, high = (v: number) => upNeck(h.pos[v * 3 + 1], h.pos[v * 3 + 2]) > ends;
  // (the faces that reach above its end, and the points they have)
  const at = new Int32Array(h.n).fill(-1), image = new Int32Array(h.n).fill(-1), of: number[] = [], tri: number[] = [];
  for (let t = 0; t < h.indices.length; t += 3) if (high(h.indices[t]) || high(h.indices[t + 1]) || high(h.indices[t + 2])) tri.push(h.indices[t], h.indices[t + 1], h.indices[t + 2]);
  for (const v of tri) at[v] = 0;
  for (let v = 0; v < h.n; v++) if (at[v] === 0) { at[v] = image[v] = of.length; of.push(v); }
  for (let v = 0; v < h.n; v++) if (at[v] >= 0 && h.pos[v * 3] !== 0) { image[v] = of.length; of.push(v); }
  const n = of.length, half = at.reduce((m, v) => Math.max(m, v + 1), 0), pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), indices = new Uint32Array(tri.length * 2);
  for (let i = 0; i < n; i++) {
    const a = of[i] * 3, m = i < half ? 1 : -1;
    pos[i * 3] = m * h.pos[a]; pos[i * 3 + 1] = h.pos[a + 1]; pos[i * 3 + 2] = h.pos[a + 2];
    nrm[i * 3] = m * h.nrm[a]; nrm[i * 3 + 1] = h.nrm[a + 1]; nrm[i * 3 + 2] = h.nrm[a + 2];
  }
  for (let t = 0, o = tri.length; t < tri.length; t += 3, o += 3) {
    indices[t] = at[tri[t]]; indices[t + 1] = at[tri[t + 1]]; indices[t + 2] = at[tri[t + 2]];
    indices[o] = image[tri[t]]; indices[o + 1] = image[tri[t + 2]]; indices[o + 2] = image[tri[t + 1]];
  }
  return { n, pos, nrm, indices, of: Int32Array.from(of) };
}

/** the front of the +X half as a map: how far forward the skin is, every millimetre across (from the middle line) and up */
const MAP = { nx: 82, ny: 236, h: 0.001 };
let front: Float32Array | null = null;
function readFront(): Float32Array {
  const { pos, indices } = headHalf(), out = new Float32Array(MAP.nx * MAP.ny).fill(NaN), { h } = MAP;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3], ax = pos[a], ay = pos[a + 1], bx = pos[b], by = pos[b + 1], cx = pos[c], cy = pos[c + 1];
    const w = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (!(w > 1e-12)) continue;
    for (let j = Math.max(0, Math.ceil(Math.min(ay, by, cy) / h)); j <= Math.min(MAP.ny - 1, Math.floor(Math.max(ay, by, cy) / h)); j++) for (let i = Math.max(0, Math.ceil(Math.min(ax, bx, cx) / h)); i <= Math.min(MAP.nx - 1, Math.floor(Math.max(ax, bx, cx) / h)); i++) {
      const x = i * h, y = j * h, u = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / w, v = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / w;
      if (u < -1e-9 || v < -1e-9 || u + v > 1 + 1e-9) continue;
      const z = pos[a + 2] + (pos[b + 2] - pos[a + 2]) * u + (pos[c + 2] - pos[a + 2]) * v, o = j * MAP.nx + i;
      if (!(out[o] > z)) out[o] = z;
    }
  }
  return out;
}
/** how far forward the skin of the face is at a place seen from the front (NaN: there is none, or it is beside the face) */
export function faceFront(x: number, y: number): number {
  const m = front ??= readFront(), u = Math.abs(x) / MAP.h, v = y / MAP.h, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
  if (j < 0 || i >= MAP.nx - 1 || j >= MAP.ny - 1) return NaN;
  const o = j * MAP.nx + i;
  return (m[o] * (1 - a) + m[o + 1] * a) * (1 - b) + (m[o + MAP.nx] * (1 - a) + m[o + MAP.nx + 1] * a) * b;
}

// ---- how far off it a place is -------------------------------------------------------
const [GX, GY, GZ] = HEAD_GRID.n, CELL = HEAD_GRID.h / 1000, O = HEAD_GRID.o.map((v) => v / 1000);
/** what a unit of the grid's numbers is, metres */
const UNIT = 2.5e-4;
function readGrid(): Float32Array {
  // (half a byte a node: how far it is off a straight run on from the two before it in its row, or 8 and the number itself)
  const b = part('grid'), out = new Float32Array(GX * GY * GZ);
  let i = 0;
  const next = () => { const v = i & 1 ? b[i >> 1] & 15 : b[i >> 1] >> 4; i++; return v; };
  for (let r = 0; r < GX * GY; r++) {
    let a = 0, c = 0;
    for (let k = 0; k < GZ; k++) {
      const q = next();
      let v: number;
      if (q === 8) { const hi = next(); v = hi * 16 + next() - 128; } else v = (k > 1 ? 2 * a - c : a) + (q > 7 ? q - 16 : q);
      out[r * GZ + k] = v * UNIT;
      c = a; a = v;
    }
  }
  return out;
}
let grid: Float32Array | null = null;
/**
 * How far a place (x >= 0) is outside the head, metres (inside: negative): the skull with the
 * face, the eyes and the neck a little way down, without the ears. Never too much further from
 * it, though further off than 32 mm it may be told as nearer than it is.
 */
export function headDist(x: number, y: number, z: number): number {
  const G = grid ??= readGrid();
  let u = (x - O[0]) / CELL, v = (y - O[1]) / CELL, w = (z - O[2]) / CELL, off = 0;
  if (u < 0) u = 0; else if (u > GX - 1) { off += (u - GX + 1) ** 2; u = GX - 1; }
  if (v < 0) { off += v * v; v = 0; } else if (v > GY - 1) { off += (v - GY + 1) ** 2; v = GY - 1; }
  if (w < 0) { off += w * w; w = 0; } else if (w > GZ - 1) { off += (w - GZ + 1) ** 2; w = GZ - 1; }
  const i = Math.min(GX - 2, u | 0), j = Math.min(GY - 2, v | 0), k = Math.min(GZ - 2, w | 0), a = u - i, b = v - j, c = w - k;
  const o = (i * GY + j) * GZ + k, oy = o + GZ, ox = o + GY * GZ, oxy = ox + GZ, c1 = 1 - c;
  const d = (1 - a) * ((1 - b) * (G[o] * c1 + G[o + 1] * c) + b * (G[oy] * c1 + G[oy + 1] * c)) + a * ((1 - b) * (G[ox] * c1 + G[ox + 1] * c) + b * (G[oxy] * c1 + G[oxy + 1] * c));
  if (off === 0) return d;
  return d > 0 ? Math.sqrt(d * d + off * CELL * CELL) : Math.sqrt(off) * CELL;
}
