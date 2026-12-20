// The meshes of the figure above the waist: the skin that shows, and the knitted top over the rest.
//
// The top is a fitted one with long sleeves and a wide round neck. While it is worn, what it
// covers is not drawn as skin at all: the skin is the head, the neck and the chest inside the
// neckline, and the hands from the cuffs on. The skin under it (underNet) is drawn when it is
// taken off.

import { H, UP } from './figure';
import { type NetMesh, surfaceNet } from './surfaceNets';
import { ARM_A, FORE, JOIN0, JOINT, LEN, UPPER_ARM, sdfUpper } from './upperShape';

export const TOP = {
  /** how far off the skin the cloth lies, metres */
  thick: 0.0024,
  /** how much more widely the cloth spans what is hollow than the skin does (see sdfUpper) */
  bridge: 0.008,
  /** the neck opening: all of the cloth that lies inside this ellipsoid is cut away (centre, radii) */
  neck: { c: [0, UP.suprasternale + 0.040 * LEN, -0.003], r: [0.095, 0.085 * LEN, 0.075] },
  /** above this nothing is the top's */
  neckTop: UP.suprasternale + 0.070 * LEN,
  /** how far past the wrist the sleeves reach (short of it: negative) */
  cuff: -0.003,
  /** where the hem is: inside the waistband of the skirt, a little over its seam (Y_WAIST of sim/skirt.ts) */
  hem: H.abdomen - 0.007,
  /** how wide the ribbing is at the neck and at the cuffs */
  band: 0.011, cuffBand: 0.042,
};

/** at rest, what lies further out than this is arm, whatever its height */
export const SLEEVE_X = 0.26;

/** how far along the arm, past the wrist, a point at rest lies (before it: negative) */
export function pastWrist(x: number, y: number, z: number): number {
  const w = JOINT.wrist;
  return (Math.abs(x) - w[0]) * ARM_A[0] + (y - w[1]) * ARM_A[1] + (z - w[2]) * ARM_A[2];
}
/** how far outside the neck opening a point at rest lies, roughly in metres (inside: negative) */
export function outsideNeck(x: number, y: number, z: number): number {
  const n = TOP.neck;
  return (Math.hypot((x - n.c[0]) / n.r[0], (y - n.c[1]) / n.r[1], (z - n.c[2]) / n.r[2]) - 1) * 0.08;
}
/** whether the top covers a point of the figure at rest; `in_`: only what lies this far inside its edges */
export function topCovers(x: number, y: number, z: number, in_ = 0): boolean {
  // (below the hem there are only the sleeves, far out from the hips)
  return y < TOP.neckTop && (y > TOP.hem + in_ || Math.abs(x) > SLEEVE_X) && outsideNeck(x, y, z) > in_ && pastWrist(x, y, z) < TOP.cuff - in_;
}

function join(a: NetMesh, b: NetMesh): NetMesh {
  const pos = new Float32Array((a.n + b.n) * 3), nrm = new Float32Array((a.n + b.n) * 3), indices = new Uint32Array(a.indices.length + b.indices.length);
  pos.set(a.pos); pos.set(b.pos, a.n * 3);
  nrm.set(a.nrm); nrm.set(b.nrm, a.n * 3);
  indices.set(a.indices);
  for (let i = 0; i < b.indices.length; i++) indices[a.indices.length + i] = b.indices[i] + a.n;
  return { n: a.n + b.n, pos, nrm, indices };
}

/** the skin goes on this far under the edges of the cloth */
const UNDER = 0.03;

/**
 * Behind this the head, the neck and the shoulders are meshed coarsely: the hair hangs over all
 * of it. (The two meshes lap over each other there by a cell.)
 */
const SEAM_Z = -0.040;
/** the cells of the mesh of the face, the neck and the chest; of what is behind them; of the hands; of what the top covers */
export const CELL = { face: 0.002, back: 0.003, hand: 0.002, under: 0.003 };

/** the skin that shows: head, neck and chest down into the neckline, and the two hands */
export function skinNet(): NetMesh {
  const f = (x: number, y: number, z: number) => sdfUpper(x, y, z);
  const n = TOP.neck, y0 = n.c[1] - n.r[1] - 0.03, y1 = UP.vertex + 0.012, x1 = n.r[0] + 0.04;
  const face = surfaceNet(f, {
    box: [0, y0, SEAM_Z - 0.004, x1, y1, 0.14], h: CELL.face, mirror: true,
    keep: (x, y, z) => z > SEAM_Z && !topCovers(x, y, z, UNDER),
  });
  const back = surfaceNet(f, {
    box: [0, y0, -0.14, x1, y1, SEAM_Z + 0.008], h: CELL.back, mirror: true,
    keep: (x, y, z) => z < SEAM_Z + CELL.back && !topCovers(x, y, z, UNDER),
  });
  const w = JOINT.wrist, reach = 0.21 * LEN;
  const hands = surfaceNet(f, {
    box: [w[0] - 0.05, w[1] + ARM_A[1] * reach - 0.02, -0.075, w[0] + ARM_A[0] * reach + 0.04, w[1] + 0.05, 0.095], h: CELL.hand, mirror: true,
    keep: (x, y, z) => pastWrist(x, y, z) > TOP.cuff - UNDER,
  });
  return join(join(face, back), hands);
}

/**
 * With the top off, the skin of the trunk goes over from the mesh of the legs to the one here
 * at this height: the highest at which the two are the same surface (above it the trunk turns
 * into the one upperShape.ts has, and the mesh of the legs knows nothing of that).
 */
export const WAIST_SEAM = JOIN0;

/**
 * The skin the top covers: the trunk from the seam above the waist to the neckline, and the
 * arms to the cuffs. It laps over the skin that always shows by a cell; at the waist the
 * shader cuts both meshes along the seam (skinMaterial.ts).
 */
export function underNet(): NetMesh {
  const s = JOINT.shoulder, far = s[0] + ARM_A[0] * (UPPER_ARM + FORE) + 0.06;
  return surfaceNet((x, y, z) => sdfUpper(x, y, z), {
    box: [0, JOINT.wrist[1] - 0.04, -0.16, far, TOP.neckTop + 0.008, 0.16], h: CELL.under, mirror: true,
    keep: (x, y, z) => (y > WAIST_SEAM - 2 * CELL.under || Math.abs(x) > SLEEVE_X) && topCovers(x, y, z, UNDER - CELL.under),
  });
}

/** the top: the figure a little way out from its skin, cut off a little past the top's edges (the material cuts it to the line) */
export function topNet(): NetMesh {
  const s = JOINT.shoulder, far = s[0] + ARM_A[0] * (UPPER_ARM + FORE) + 0.06;
  return surfaceNet((x, y, z) => sdfUpper(x, y, z, TOP.bridge) - TOP.thick, {
    box: [0, JOINT.wrist[1] - 0.04, -0.16, far, TOP.neckTop + 0.008, 0.16], h: 0.004, mirror: true,
    keep: (x, y, z) => topCovers(x, y, z, -0.005),
  });
}
