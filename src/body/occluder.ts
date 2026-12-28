// What stands in the way of the light above the waist, for the rays (render/rays.ts).
//
// A ray does not care for the last half millimetre of what it runs into, and the tree of all the
// triangles has to be fitted anew whenever the figure moves. So the rays are not sent against
// the skin and the top as they are drawn, some quarter of a million triangles, but against one coarse
// mesh of both, a little way inside them: far enough that no ray that starts on the skin itself
// begins behind it. (The ears are left out of it: a sheet as thin as they are would lie between
// their own two sides. What they keep from themselves is painted: render/facePaint.ts. Where they
// stand on the head the mesh has a dent, as the skin goes in there behind and before their root.)

import { ARCH_TOP, UP } from './figure';
import { headDist, headHalf } from './headModel';
import { HEAD } from './headShape';
import { made } from './prebuilt';
import { type NetMesh, surfaceNet } from './surfaceNets';
import { Skinned, type UpperRig } from './upperBody';
import { SLEEVE_X, TOP, WAIST_SEAM, belowEdge, join, pastWrist, topCovers } from './upperMesh';
import { ARM_A, FORE, JOINT, LEN, UPPER_ARM, sdfUpper } from './upperShape';

/** how far inside the skin it lies, metres (a chord of its cells dips no further into a hollow than this), and how far out from it under the top */
const INSIDE = 0.0014, CLOTH = 0.0030;
/** its cells: the trunk and the arms; the head and the hands */
const COARSE = 0.009, FINE = 0.0045;

/**
 * How much further in it lies about the root of the ear, metres. The distance to the head without
 * its ears runs smoothly over the place where they stand, but behind them the skin goes down as
 * much as 5 mm under that. How far is read off the mesh, over height and depth (the head's frame).
 */
const DENT = { y: 0.055, z: -0.055, ny: 17, nz: 17, h: 0.005 };
let dents: Float32Array | null = null;
function earDent(x: number, y: number, z: number): number {
  const { ny, nz, h } = DENT;
  if (!dents) {
    dents = new Float32Array(ny * nz);
    const { pos, n } = headHalf();
    for (let v = 0; v < n * 3; v += 3) {
      const u = (pos[v + 1] - DENT.y) / h, w = (pos[v + 2] - DENT.z) / h;
      if (pos[v] < 0.045 || u < 1 || w < 1 || u > ny - 2 || w > nz - 2) continue;
      const deep = -headDist(pos[v], pos[v + 1], pos[v + 2]);
      for (let i = Math.floor(u); i <= Math.floor(u) + 1; i++) for (let k = Math.floor(w); k <= Math.floor(w) + 1; k++) dents[i * nz + k] = Math.max(dents[i * nz + k], deep);
    }
  }
  const u = ((y - HEAD.y0) / HEAD.s - DENT.y) / h, w = ((z - HEAD.z0) / HEAD.s - DENT.z) / h, i = Math.floor(u), k = Math.floor(w), a = u - i, b = w - k;
  if (x < 0.045 || i < 0 || k < 0 || i > ny - 2 || k > nz - 2) return 0;
  const o = i * nz + k;
  return HEAD.s * ((dents[o] * (1 - b) + dents[o + 1] * b) * (1 - a) + (dents[o + nz] * (1 - b) + dents[o + nz + 1] * b) * a);
}

/** the coarse mesh at rest; `top`: with the top on */
export function occluderNet(top: boolean): NetMesh {
  const f = (x: number, y: number, z: number) => {
    const d = sdfUpper(x, y, z, 0, false) + INSIDE + earDent(x, y, z);
    if (!top) return d;
    // (the edge of the cloth is a slope here, not a step)
    const in_ = y > TOP.neckTop ? 0 : Math.min(belowEdge(x, y, z), TOP.cuff - pastWrist(x, y, z));
    return d - (INSIDE + CLOTH) * Math.min(1, Math.max(0, in_ / 0.006));
  };
  const s = JOINT.shoulder, w = JOINT.wrist, far = s[0] + ARM_A[0] * (UPPER_ARM + FORE) + 0.06, reach = 0.21 * LEN;
  const chin = UP.chin - 0.025, low = top ? TOP.hem : WAIST_SEAM - 0.004;
  const trunk = surfaceNet(f, {
    box: [0, w[1] - 0.06, -0.16 - ARCH_TOP, far, chin + 0.02, 0.16], h: COARSE, mirror: true,
    keep: (x, y, z) => y < chin + COARSE && (y > low || Math.abs(x) > SLEEVE_X) && pastWrist(x, y, z) < COARSE - 0.02,
  });
  // (its cells go with the head, wherever that stands: between them it dips into lips and nostrils)
  const head = surfaceNet(f, { box: [0, chin - 0.01, HEAD.z0 - 0.152, 0.11, UP.vertex + 0.012, HEAD.z0 + 0.128], h: FINE, mirror: true, keep: (_x, y) => y > chin });
  const hands = surfaceNet(f, {
    box: [w[0] - 0.06, w[1] + ARM_A[1] * reach - 0.02, w[2] - 0.063, w[0] + ARM_A[0] * reach + 0.04, w[1] + 0.06, w[2] + 0.107], h: FINE, mirror: true,
    keep: (x, y, z) => pastWrist(x, y, z) > -0.02,
  });
  return join(join(trunk, head), hands);
}

/** the nearest of the points `to` (rest pose) to every vertex of `net`, and -1 where `cloth` says so */
function twins(net: { n: number; rest: Float32Array }, to: Float32Array[], offsets: number[], cloth: (x: number, y: number, z: number) => boolean): Int32Array {
  const H = 0.006, at = new Map<number, number[]>(), key = (i: number, j: number, k: number) => ((i + 512) * 1024 + (j + 512)) * 1024 + (k + 512);
  to.forEach((p, m) => {
    for (let v = 0; v < p.length / 3; v++) {
      const q = key(Math.floor(p[v * 3] / H), Math.floor(p[v * 3 + 1] / H), Math.floor(p[v * 3 + 2] / H)), l = at.get(q);
      if (l) l.push(m, v); else at.set(q, [m, v]);
    }
  });
  const out = new Int32Array(net.n).fill(-1);
  for (let v = 0; v < net.n; v++) {
    const x = net.rest[v * 3], y = net.rest[v * 3 + 1], z = net.rest[v * 3 + 2];
    if (cloth(x, y, z)) continue;
    let best = Infinity;
    const i = Math.floor(x / H), j = Math.floor(y / H), k = Math.floor(z / H);
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (let c = k - 1; c <= k + 1; c++) {
      const l = at.get(key(a, b, c));
      if (l) for (let e = 0; e < l.length; e += 2) {
        const p = to[l[e]], w = l[e + 1] * 3, d = (p[w] - x) ** 2 + (p[w + 1] - y) ** 2 + (p[w + 2] - z) ** 2;
        if (d < best) { best = d; out[v] = offsets[l[e]] + l[e + 1]; }
      }
    }
  }
  return out;
}

export class Occluder {
  readonly sk: Skinned;
  /** which vertex of the skin each of its vertices stands for (-1: it is the top) */
  readonly skin: Int32Array;
  /** where its vertices are in the picture now */
  readonly shown: Float32Array;

  /** `to`: the meshes of the skin above the waist at rest, and where the vertices of each begin among those of the skin */
  constructor(rig: UpperRig, top: boolean, to: Float32Array[], offsets: number[]) {
    this.sk = new Skinned(top ? made('occluder', () => occluderNet(true)) : occluderNet(false));
    this.skin = twins(this.sk, to, offsets, (x, y, z) => top && topCovers(x, y, z));
    this.sk.skin(rig, true);
    this.shown = this.sk.pos.slice();
  }

  /** bring it to where the skin stands `at` of the way from the step before the last to the last */
  sync(at: number) {
    const out = this.shown, a = this.sk.prevPos, b = this.sk.pos;
    if (at >= 1) out.set(b);
    else for (let k = 0; k < out.length; k++) out[k] = a[k] + (b[k] - a[k]) * at;
  }
}
