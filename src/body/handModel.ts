// The hands as they are drawn: read out of handCode.ts.
//
// Cones melted together make a glove, not a hand: what makes it one are the knuckles and the hollows
// between them, the web of the thumb, the nails. So the hands are a mesh, taken from one that was
// sculpted after scans of people and brought into the way a hand hangs at rest (scripts/hand). What
// is kept of it is told as the head is (headModel.ts): the corners of a coarse mesh of four-sided
// faces, and how far the points between them lie off the middle of their neighbours; the finest of
// these only where the skin curves sharply, and on the nails. It is the hand of the +X arm; the
// other one is its image.
//
// Which bones a vertex follows comes with it, as does where on a finger it lies: that is what the
// shader draws the nails by (render/nails.ts). And how hollow it lies is worked out from the mesh.

import { HAND_AT, HAND_AXES, HAND_CODE, HAND_COUNT, HAND_JOINTS, HAND_NAILS } from './handCode';
import type { NetMesh } from './surfaceNets';
import { ARM_BONES, UB, wristShare } from './upperBody';
import { ARM_A, ARM_F, ARM_P, JOINT, LEN } from './upperShape';

/** both hands, the +X one first: half of the vertices and of the indices are each one's */
export interface HandMesh extends NetMesh {
  bones: NonNullable<NetMesh['bones']>;
  /**
   * What the shader is told of each vertex, three numbers. Two say where on its finger it lies: across, from
   * the middle of the nail or the finger outward in half breadths of the nail (3 more on the side of the
   * pads), and along, where the nail goes from -1 at its root to 1 at its free edge, the last joint is at -3,
   * the one before it at -7 and the knuckle at -11. Off the fingers both are OFF_FINGER. The third says how
   * hollow the skin lies there: 0 on a knuckle, a tendon or round a finger, 1 in the depth between two of them.
   */
  place: Float32Array;
}

const part = (() => {
  let all: Uint8Array | null = null;
  return (name: keyof typeof HAND_AT) => {
    all ??= Uint8Array.from(atob(HAND_CODE), (c) => c.charCodeAt(0));
    return all.slice(HAND_AT[name][0], HAND_AT[name][0] + HAND_AT[name][1]);
  };
})();
/** what the numbers of the code are, millimetres: those of the corners and the finest points, and those of the points between corners */
const STEP = 0.01, WIDE = 0.025;
/** what the first two numbers of HandMesh.place are where there is no finger */
export const OFF_FINGER = 9;
/**
 * How far about a place the skin is looked at to say how hollow it lies, millimetres (half the breadth of a
 * finger); and by how much the middle of that skin stands out over the place where it lies level, as on the
 * back of a tendon, and where it is as hollow as it gets, between two knuckles.
 */
const ABOUT = 4, LEVEL = -0.35, HOLLOW = 0.7;
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** the +X hand in its own frame: millimetres of the code from the wrist, toward the fingertips, toward the thumb, out of the back of the hand */
interface Hand { n: number; p: Float64Array; nrm: Float64Array; tri: number[]; bone: Float32Array; place: Float32Array }
/** the bones a hand hangs on: the end of the forearm, the hand, three to a finger */
const BONES = 17;

function read(): Hand {
  const { cage: nC, mid, small, faces: nF } = HAND_COUNT, n = nC + mid + small;
  const cage = new Int16Array(part('cage').buffer), face = new Uint16Array(part('faces').buffer), offM = new Int8Array(part('mid').buffer), offS = new Int8Array(part('small').buffer);
  const fine = part('fine'), who = part('bones'), isFine = (f: number) => (fine[f >> 3] >> (f & 7)) & 1;
  const p = new Float64Array(n * 3), bone = new Float32Array(n * BONES);
  for (let i = 0; i < nC * 3; i++) p[i] = cage[i] * STEP;
  for (let v = 0, i = 0; v < nC; v++) for (let k = who[i++]; k > 0; k--, i += 2) bone[v * BONES + who[i]] = who[i + 1] / 255;
  let at = nC;
  /** for each of the finest points those it lies between */
  const between: number[][] = [];
  /** the next point: so far off the middle of these, and following what they follow */
  const put = (...near: number[]): number => {
    if (at >= nC + mid) between.push(near);
    const o = (at - nC) * 3, m = near.length;
    for (let k = 0; k < 3; k++) {
      let s = 0;
      for (const v of near) s += p[v * 3 + k];
      p[at * 3 + k] = s / m + (at < nC + mid ? offM[o + k] * WIDE : offS[o + k - mid * 3] * STEP);
    }
    for (const v of near) for (let b = 0; b < BONES; b++) bone[at * BONES + b] += bone[v * BONES + b] / m;
    return at++;
  };
  // the middles of the edges, by their two corners, and of the faces
  const edge = new Map<number, number>(), middle = new Int32Array(nF), key = (a: number, b: number) => (a < b ? a * 65536 + b : b * 65536 + a);
  const corners = (f: number) => [face[f * 4], face[f * 4 + 1], face[f * 4 + 2], face[f * 4 + 3]];
  const mids = (c: number[]) => c.map((a, k) => edge.get(key(a, c[(k + 1) & 3]))!);
  for (let f = 0; f < nF; f++) {
    const c = corners(f);
    for (let k = 0; k < 4; k++) { const e = key(c[k], c[(k + 1) & 3]); if (!edge.has(e)) edge.set(e, put(c[k], c[(k + 1) & 3])); }
    middle[f] = put(...mids(c));
  }
  // (how much of the skin each of these points stands for: a fourth of every four-sided piece it is a corner of, square millimetres)
  const area = new Float64Array(at);
  for (let f = 0; f < nF; f++) {
    const c = corners(f), m = mids(c), M = middle[f];
    for (let k = 0; k < 4; k++) {
      const a = c[k], e1 = m[k], e0 = m[(k + 3) & 3], [x, y, z, u, v, w] = [0, 1, 2, 3, 4, 5].map((i) => (i < 3 ? p[M * 3 + i] - p[a * 3 + i] : p[e1 * 3 + i - 3] - p[e0 * 3 + i - 3]));
      const s = Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u) / 8;
      for (const q of [a, e1, M, e0]) area[q] += s;
    }
  }
  // the finest: a quarter of the way along an edge (by the corner it is near and the other), between the middle of an edge and that of the face, and in the middle of a quarter of the face
  const quarter = new Map<number, number>(), side = new Map<number, number>(), inner = new Map<number, number>();
  for (let f = 0; f < nF; f++) if (isFine(f)) {
    const c = corners(f), m = mids(c);
    for (let k = 0; k < 4; k++) {
      const a = c[k], b = c[(k + 1) & 3];
      if (!quarter.has(a * 65536 + b)) { quarter.set(a * 65536 + b, put(a, m[k])); quarter.set(b * 65536 + a, put(b, m[k])); }
      side.set(f * 4 + k, put(m[k], middle[f]));
    }
    for (let k = 0; k < 4; k++) inner.set(f * 4 + k, put(quarter.get(c[k] * 65536 + c[(k + 3) & 3])!, quarter.get(c[k] * 65536 + c[(k + 1) & 3])!, side.get(f * 4 + ((k + 3) & 3))!, side.get(f * 4 + k)!));
  }
  // the triangles: each face in four corners, each corner finely or coarsely
  const tri: number[] = [];
  const quad = (a: number, b: number, c: number, d: number) => { tri.push(a, b, c, a, c, d); };
  for (let f = 0; f < nF; f++) {
    const c = corners(f), m = mids(c), M = middle[f];
    for (let k = 0; k < 4; k++) {
      const a = c[k], e1 = m[k], e0 = m[(k + 3) & 3], q1 = quarter.get(a * 65536 + c[(k + 1) & 3]), q0 = quarter.get(a * 65536 + c[(k + 3) & 3]);
      if (isFine(f)) {
        const t = inner.get(f * 4 + k)!, s1 = side.get(f * 4 + k)!, s0 = side.get(f * 4 + ((k + 3) & 3))!;
        quad(a, q1!, t, q0!); quad(q1!, e1, s1, t); quad(t, s1, M, s0); quad(q0!, t, s0, e0);
      } else {
        // (where a finer face lies next to it, its edge has a point more: it is taken in, and there is no crack)
        const ring = [e0, ...(q0 === undefined ? [] : [q0]), a, ...(q1 === undefined ? [] : [q1]), e1];
        for (let j = 0; j + 1 < ring.length; j++) tri.push(M, ring[j], ring[j + 1]);
      }
    }
  }
  // the way out of it: each triangle counts by the angle it has at the vertex, so that how the faces are cut does not show
  const nrm = new Float64Array(n * 3), e = new Float64Array(9), l = [0, 0, 0];
  for (let t = 0; t < tri.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = tri[t + k] * 3, b = tri[t + ((k + 1) % 3)] * 3;
      for (let i = 0; i < 3; i++) e[k * 3 + i] = p[b + i] - p[a + i];
      l[k] = Math.hypot(e[k * 3], e[k * 3 + 1], e[k * 3 + 2]) || 1;
    }
    // (the frame of the hand is a left-handed one)
    const x = e[1] * e[8] - e[2] * e[7], y = e[2] * e[6] - e[0] * e[8], z = e[0] * e[7] - e[1] * e[6], m = Math.hypot(x, y, z) || 1;
    for (let k = 0; k < 3; k++) {
      const u = k * 3, v = ((k + 2) % 3) * 3, o = tri[t + k] * 3;
      const angle = Math.acos(Math.max(-1, Math.min(1, -(e[u] * e[v] + e[u + 1] * e[v + 1] + e[u + 2] * e[v + 2]) / (l[k] * l[(k + 2) % 3])))) / m;
      nrm[o] += x * angle; nrm[o + 1] += y * angle; nrm[o + 2] += z * angle;
    }
  }
  for (let i = 0; i < n * 3; i += 3) { const m = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]) || 1; nrm[i] /= m; nrm[i + 1] /= m; nrm[i + 2] /= m; }
  const place = places(n, p, nrm, bone);
  hollows(p, nrm, area, between).forEach((h, v) => { place[v * 3 + 2] = h; });
  return { n, p, nrm, tri, bone, place };
}

/**
 * How hollow the skin lies at each vertex: by how far the middle of the skin about it, of what faces the
 * same way, stands out over it. (`area`: how much of the skin each of the first points stands for; the
 * finest ones, which come after them, lie `between` others and have what is between theirs.)
 */
function hollows(p: Float64Array, nrm: Float64Array, area: Float64Array, between: number[][]): number[] {
  const n = area.length, out: number[] = [], reach = 2.2 * ABOUT, cells = new Map<number, number[]>();
  const cell = (v: number, k: number) => Math.floor(p[v * 3 + k] / reach) + 64, key = (x: number, y: number, z: number) => (x * 128 + y) * 128 + z;
  for (let v = 0; v < n; v++) {
    const k = key(cell(v, 0), cell(v, 1), cell(v, 2)), c = cells.get(k);
    if (c) c.push(v); else cells.set(k, [v]);
  }
  for (let v = 0; v < n; v++) {
    const o = v * 3, x = cell(v, 0), y = cell(v, 1), z = cell(v, 2);
    let sum = 0, over = 0;
    for (let i = x - 1; i <= x + 1; i++) for (let j = y - 1; j <= y + 1; j++) for (let k = z - 1; k <= z + 1; k++) for (const u of cells.get(key(i, j, k)) ?? []) {
      const q = u * 3, a = p[q] - p[o], b = p[q + 1] - p[o + 1], c = p[q + 2] - p[o + 2], d = a * a + b * b + c * c;
      const same = nrm[o] * nrm[q] + nrm[o + 1] * nrm[q + 1] + nrm[o + 2] * nrm[q + 2];
      if (d > reach * reach || same <= 0) continue;
      const w = area[u] * same * Math.exp(-d / (2 * ABOUT * ABOUT));
      sum += w; over += w * (a * nrm[o] + b * nrm[o + 1] + c * nrm[o + 2]);
    }
    out.push(sum > 0 ? ss(LEVEL, HOLLOW, over / sum) : 0);
  }
  for (const near of between) out.push(near.reduce((s, v) => s + out[v], 0) / near.length);
  return out;
}

/** where on its finger each vertex lies: the first two numbers of HandMesh.place */
function places(n: number, p: Float64Array, nrm: Float64Array, bone: Float32Array): Float32Array {
  const out = new Float32Array(n * 3), dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const fingers = HAND_JOINTS.map((J, f) => {
    const [across, along, face] = HAND_NAILS[f], X = HAND_AXES[f];
    // for each bone: the way along it over its length, and the way out of the back of the finger
    const way = [0, 1, 2].map((k) => { const u = [0, 1, 2].map((i) => J[k + 1][i] - J[k][i]), l = dot(u, u); return u.map((c) => c / l); });
    const back = way.map((u) => { const g = [u[1] * X[2] - u[2] * X[1], u[2] * X[0] - u[0] * X[2], u[0] * X[1] - u[1] * X[0]], l = Math.hypot(g[0], g[1], g[2]) * (dot(g, face) < 0 ? -1 : 1); return g.map((c) => c / l); });
    return { J, X, across, along, face, way, back, half: 1 / Math.hypot(across[0], across[1], across[2]), last: dot(along, J[2]) + along[3] };
  });
  for (let v = 0; v < n; v++) {
    const at = [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]], N = [nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2]], w = bone.subarray(v * BONES + 2, (v + 1) * BONES);
    // (the finger it follows most)
    let f = 0, most = 0;
    for (let g = 0; g < 5; g++) { const s = w[3 * g] + w[3 * g + 1] + w[3 * g + 2]; if (s > most) { most = s; f = g; } }
    out[v * 3] = OFF_FINGER; out[v * 3 + 1] = OFF_FINGER;
    if (most < 0.4) continue;
    const F = fingers[f], from = [0, 1, 2].map((k) => at.map((c, i) => c - F.J[k][i])), run = from.map((q, k) => dot(q, F.way[k])), on = dot(F.along, at) + F.along[3];
    // along each of its bones, and about a joint as much of either as the skin follows it
    const place = [-11 + 4 * run[0], -7 + 4 * run[1], on > -1 ? on : -1 - (2 * (on + 1)) / (F.last + 1)];
    const along = (w[3 * f] * place[0] + w[3 * f + 1] * place[1] + w[3 * f + 2] * place[2]) / most;
    // across: from the middle line of the nail, and further up from the plane the finger bends in
    const k = run[2] > 0 ? 2 : run[1] > 0 ? 1 : 0, nail = ss(-2.4, -1.2, along);
    const across = nail * Math.abs(dot(F.across, at) + F.across[3]) + ((1 - nail) * Math.abs(dot(F.X, from[k]))) / F.half;
    // (which side of the finger it is on, by the way it faces)
    out[v * 3] = across + 3 * ss(0.15, -0.35, nail * dot(F.face, N) + (1 - nail) * dot(F.back[k], N));
    out[v * 3 + 1] = along;
  }
  return out;
}

/** the two hands at rest; one and the same for all who ask, and not to be written in */
let both: HandMesh | null = null;
export function handMesh(): HandMesh {
  if (both) return both;
  const h = read(), n = h.n, m = h.tri.length, S = LEN / 1000, w = JOINT.wrist;
  const pos = new Float32Array(n * 6), nrm = new Float32Array(n * 6), indices = new Uint32Array(m * 2), place = new Float32Array(n * 6);
  const wIdx = new Uint8Array(n * 8), wVal = new Float32Array(n * 8), arm = new Float32Array(n * 2).fill(1);
  const turned = (a: Float64Array, v: number, k: number) => a[v * 3] * ARM_A[k] + a[v * 3 + 1] * ARM_F[k] + a[v * 3 + 2] * ARM_P[k];
  for (let v = 0; v < n; v++) {
    for (let k = 0; k < 3; k++) {
      const other = k === 0 ? -1 : 1, x = w[k] + turned(h.p, v, k) * S, y = turned(h.nrm, v, k);
      pos[v * 3 + k] = x; pos[(n + v) * 3 + k] = other * x;
      nrm[v * 3 + k] = y; nrm[(n + v) * 3 + k] = other * y;
    }
    // how much of it is the forearm's goes by the rule for all that is worn there (upperBody.ts), the rest
    // as the sculpt says; the four it follows most, made to add up to one
    const own = h.bone.subarray(v * BONES, (v + 1) * BONES), hand = wristShare(h.p[v * 3] * S), of = hand / Math.max(1e-6, 1 - own[0]), all: [number, number][] = [[0, 1 - hand]];
    for (let b = 1; b < BONES; b++) if (own[b] > 0) all.push([b, own[b] * of]);
    if (own[0] > 0.999) all.push([1, hand]);
    const top = all.filter((q) => q[1] > 1e-3).sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((s, q) => s + q[1], 0);
    top.forEach(([b, s], k) => {
      wIdx[v * 4 + k] = UB.TWIST + b; wIdx[(n + v) * 4 + k] = UB.TWIST + b + ARM_BONES;
      wVal[v * 4 + k] = wVal[(n + v) * 4 + k] = s / sum;
    });
  }
  place.set(h.place); place.set(h.place, n * 3);
  indices.set(h.tri);
  for (let t = 0; t < m; t += 3) { indices[m + t] = n + h.tri[t]; indices[m + t + 1] = n + h.tri[t + 2]; indices[m + t + 2] = n + h.tri[t + 1]; }
  return both = { n: n * 2, pos, nrm, indices, bones: { wIdx, wVal, arm }, place };
}
