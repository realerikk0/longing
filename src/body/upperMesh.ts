// The meshes of the figure above the waist: the skin that shows, and the knitted top over the rest.
//
// The top is a fitted one with long sleeves and a wide round neck. While it is worn, what it
// covers is not drawn as skin at all: the skin is the head, the neck and the chest inside the
// neckline, and the hands from the cuffs on. The skin under it (underNet) is drawn when it is
// taken off.

import { H, UP } from './figure';
import { made } from './prebuilt';
import { type NetMesh, surfaceNet } from './surfaceNets';
import { ARM_A, ARM_P, FORE, JOIN0, JOINT, LEN, UPPER_ARM, sdfUpper } from './upperShape';

export const TOP = {
  /** how far off the skin the cloth lies, metres */
  thick: 0.0024,
  /** how much more widely the cloth spans what is hollow than the skin does (see sdfUpper) */
  bridge: 0.018,
  /** the neck opening: all of the cloth that lies inside this ellipsoid is cut away (centre, radii) */
  neck: { c: [0, UP.suprasternale + 0.040 * LEN, -0.003], r: [0.086, 0.078 * LEN, 0.072] },
  /** above this nothing is the top's */
  neckTop: UP.suprasternale + 0.070 * LEN,
  /** how far past the wrist the sleeves reach (short of it: negative) */
  cuff: -0.001,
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

/** noise that is smooth and the same at every start, -1..1 */
function wander(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j;
  const h = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  const u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return 2 * ((h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v) - 1;
}
const st = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * How much further out than the cloth on the skin the top hangs at a place at rest: it is worn
 * easy, not painted on. It blouses a little over the waistband it is tucked into, is drawn into
 * folds from the armpit and lies in rings inside the elbow and above the cuff.
 */
export function topLoose(x: number, y: number, z: number): number {
  const s = JOINT.shoulder, ax = Math.abs(x) - s[0], ay = y - s[1], az = z - s[2], ta = ax * ARM_A[0] + ay * ARM_A[1];
  // how far round the arm, from outward (0) toward the front
  const out = ax * ARM_P[0] + ay * ARM_P[1], round = Math.atan2(az, out);
  const arm = st(0.055, 0.125, ta) * st(0.090, 0.062, Math.hypot(out, az));
  let d = 0;
  if (arm > 0) {
    const U = UPPER_ARM, end = U + FORE + TOP.cuff - ta, cuff = st(0.036, 0.052, end), front = 0.5 + 0.5 * Math.sin(round);
    const wob = 0.8 * wander(ta * 30, round * 1.1 + 5);
    let a = 0.0026 + 0.0014 * wander(ta * 17 + 1.3 * Math.sin(round), 3 + 1.2 * Math.cos(round));
    const e = (ta - U) / 0.040;
    a += 0.0015 * Math.exp(-e * e) * (0.25 + 0.75 * front) * (1 + Math.sin(ta * 330 + 2.2 * wob + 0.9 * Math.cos(round)));
    a += 0.0015 * st(0.150, 0.075, end) * (1 + Math.sin(ta * 350 + 2.6 * wob + 1.4 * Math.sin(round + 0.6)));
    d += a * arm * cuff;
  }
  const trunk = 1 - arm;
  if (trunk > 0) {
    const th = Math.atan2(Math.sqrt(x * x + 0.0004) * (x < 0 ? -1 : 1), z + 0.01), up = y - TOP.hem;
    // over the waistband
    const low = st(0.030, 0.075, up) * st(UP.underbust + 0.035, H.waist, y);
    let t = low * (0.0060 + 0.0030 * wander(th * 1.9 + up * 11, up * 21 + 0.7 * Math.sin(th * 2)) + 0.0016 * wander(th * 4.1 - up * 16 + 9, up * 38));
    // from the armpit toward the breast and down the side
    const rx = Math.abs(x) - 0.128, ry = y - (UP.axilla + 0.012), rr = Math.hypot(rx, ry), way = Math.atan2(ry, -rx);
    t += 0.0015 * st(0.012, 0.030, rr) * Math.exp(-rr / 0.042) * (1 + Math.sin(way * 7.5 + 0.8 * wander(rr * 40, 2))) * st(-0.03, 0.03, z);
    d += t * trunk;
  }
  return d;
}

/** from here on, before the wrist, a cuff goes straight on, and does not widen as the hand does */
const STRAIGHT = -0.032;
/** the outside of the top at rest (x >= 0) */
export function sdfTop(x: number, y: number, z: number): number {
  const on = x > SLEEVE_X ? pastWrist(x, y, z) - STRAIGHT : 0;
  if (on > 0) {
    // (the ribbing is as wide here as where it closes about the forearm; the ball of the thumb pushes it out a little)
    const a = sdfUpper(x - ARM_A[0] * on, y - ARM_A[1] * on, z, 0.006) - TOP.thick, b = sdfUpper(x, y, z) - 0.0016;
    const k = 0.004, h = Math.max(0, k - Math.abs(a - b)) / k;
    return Math.min(a, b) - h * h * k * 0.25;
  }
  const bridge = on > -0.03 && x > SLEEVE_X ? TOP.bridge + (0.006 - TOP.bridge) * st(-0.03, -0.004, on) : TOP.bridge;
  return sdfUpper(x, y, z, bridge) - TOP.thick - topLoose(x, y, z);
}

/** two meshes as one */
export function join(a: NetMesh, b: NetMesh): NetMesh {
  const pos = new Float32Array((a.n + b.n) * 3), nrm = new Float32Array((a.n + b.n) * 3), indices = new Uint32Array(a.indices.length + b.indices.length);
  pos.set(a.pos); pos.set(b.pos, a.n * 3);
  nrm.set(a.nrm); nrm.set(b.nrm, a.n * 3);
  indices.set(a.indices);
  for (let i = 0; i < b.indices.length; i++) indices[a.indices.length + i] = b.indices[i] + a.n;
  let bones: NetMesh['bones'];
  if (a.bones && b.bones) {
    bones = { wIdx: new Uint8Array((a.n + b.n) * 4), wVal: new Float32Array((a.n + b.n) * 4), arm: new Float32Array(a.n + b.n) };
    bones.wIdx.set(a.bones.wIdx); bones.wIdx.set(b.bones.wIdx, a.n * 4);
    bones.wVal.set(a.bones.wVal); bones.wVal.set(b.bones.wVal, a.n * 4);
    bones.arm.set(a.bones.arm); bones.arm.set(b.bones.arm, a.n);
  }
  return { n: a.n + b.n, pos, nrm, indices, bones };
}

/** the skin goes on this far under the edges of the cloth */
const UNDER = 0.03;

/**
 * Behind this the head, the neck and the shoulders are meshed coarsely: the hair hangs over all
 * of it. (The two meshes lap over each other there by a cell.)
 */
const SEAM_Z = -0.040;
/** and below this the throat and the chest, which are smooth, are coarser as well */
const THROAT = UP.chin - 0.030;
/** the cells of the mesh of the face; of the neck, the chest and what is behind the face; of the hands; of what the top covers */
export const CELL = { face: 0.002, back: 0.003, hand: 0.0022, under: 0.004 };

/** the skin that shows, in three meshes: the face; the back of the head with the neck and the chest down into the neckline; the two hands */
export function skinPart(which: 'face' | 'back' | 'hands'): NetMesh {
  const f = (x: number, y: number, z: number) => sdfUpper(x, y, z);
  const n = TOP.neck, y0 = n.c[1] - n.r[1] - 0.03, y1 = UP.vertex + 0.012, x1 = n.r[0] + 0.04;
  if (which === 'face') return surfaceNet(f, {
    box: [0, THROAT - 0.004, SEAM_Z - 0.004, x1, y1, 0.14], h: CELL.face, mirror: true,
    keep: (_x, y, z) => z > SEAM_Z && y > THROAT,
  });
  if (which === 'back') return surfaceNet(f, {
    box: [0, y0, -0.14, x1, y1, 0.14], h: CELL.back, mirror: true,
    keep: (x, y, z) => (z < SEAM_Z + CELL.back || y < THROAT + CELL.back) && !topCovers(x, y, z, UNDER),
  });
  const w = JOINT.wrist, reach = 0.21 * LEN;
  return surfaceNet(f, {
    box: [w[0] - 0.05, w[1] + ARM_A[1] * reach - 0.02, -0.075, w[0] + ARM_A[0] * reach + 0.04, w[1] + 0.05, 0.095], h: CELL.hand, mirror: true,
    keep: (x, y, z) => pastWrist(x, y, z) > TOP.cuff - UNDER,
  });
}
/** the skin that shows: head, neck and chest down into the neckline, and the two hands */
export function skinNet(): NetMesh {
  const [face, back, hands] = (['face', 'back', 'hands'] as const).map((p) => made(`skin.${p}`, () => skinPart(p)));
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
  return surfaceNet(sdfTop, {
    box: [0, JOINT.wrist[1] - 0.04, -0.16, far, TOP.neckTop + 0.008, 0.16], h: 0.005, mirror: true,
    keep: (x, y, z) => topCovers(x, y, z, -0.011),
  });
}

/**
 * How open each place of the top is to the room, 0.3..1: less in the armpit, under
 * the bust, inside the elbow. From how much room there is over the cloth a finger's breadth,
 * a hand's breadth and a span out.
 */
function openness(net: NetMesh): Float32Array {
  const out = new Float32Array(net.n), reach = [0.012, 0.035, 0.08], share = [0.3, 0.35, 0.35];
  for (let v = 0; v < net.n; v++) {
    const x = net.pos[v * 3], y = net.pos[v * 3 + 1], z = net.pos[v * 3 + 2];
    let o = 0;
    for (let k = 0; k < 3; k++) {
      const d = reach[k];
      o += share[k] * Math.min(1, Math.max(0, sdfTop(Math.abs(x + net.nrm[v * 3] * d), y + net.nrm[v * 3 + 1] * d, z + net.nrm[v * 3 + 2] * d) / d));
    }
    out[v] = 0.3 + 0.7 * o;
  }
  return out;
}

/** the top with how open it is to the light from place to place */
export function makeTop(): { net: NetMesh; open: Float32Array } {
  const net = topNet();
  return { net, open: openness(net) };
}
