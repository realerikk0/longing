import type { Skinned } from '../body/upperBody';
import { FACE, HEAD, browInside } from '../body/headShape';
import { UP } from '../body/figure';
import { hairline } from '../body/hairStrands';
import { ARM_P, sdfUpper } from '../body/upperShape';
import { pastWrist } from '../body/upperMesh';

// The look of the skin above the waist from place to place: what skinRegions.ts says of the
// legs, said of the trunk, the arms, the hands, the neck and the head. (See there for what the
// numbers mean.) Where the skin of the trunk goes on from that of the legs (H.top) the two say
// the same.

const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** how much a height has of the skin of the body below the neck (the neck and the face have their own) */
const bodyShare = (y: number) => 1 - ss(UP.suprasternale - 0.02, UP.suprasternale + 0.04, y);
/** how much a point so far past the wrist has of the skin of the hand */
const handShare = (w: number) => ss(-0.06, -0.02, w);

/** how much of a vertex of a hand faces the way the palm does (0: the back of the hand) */
function palmSide(s: Skinned, v: number): number {
  const m = s.rest[v * 3] < 0 ? -1 : 1;
  return ss(-0.2, 0.5, -(s.restN[v * 3] * m * ARM_P[0] + s.restN[v * 3 + 1] * ARM_P[1] + s.restN[v * 3 + 2] * ARM_P[2]));
}

/** flush, pallor, polish and how open to the sky, per vertex */
export function upperRegions(s: Skinned): Float32Array {
  const reg = new Float32Array(s.n * 4);
  for (let v = 0; v < s.n; v++) {
    const x = s.rest[v * 3], y = s.rest[v * 3 + 1], z = s.rest[v * 3 + 2];
    const nx = s.restN[v * 3], ny = s.restN[v * 3 + 1], nz = s.restN[v * 3 + 2];
    const w = pastWrist(x, y, z);
    let flush = 0, pallor = 0;
    const hand = handShare(w);
    if (hand > 0) {
      // the hand: the palm and the tips of the fingers are flushed, the back of the hand is pale
      const palm = palmSide(s, v), tip = ss(0.14, 0.18, w);
      flush = hand * (0.32 * palm + 0.25 * tip * (1 - palm) + 0.12 * ss(0.085, 0.1, w) * (1 - ss(0.1, 0.115, w)) * (1 - palm));
      pallor = hand * 0.12 * (1 - palm);
    }
    // the back of the trunk is pale, as the seat under it is
    pallor += 0.2 * bodyShare(y) * (1 - s.arm[v]) * ss(0.2, 0.8, -nz);
    const hy = (y - HEAD.y0) / HEAD.s;
    if (hy > -0.01 && w < -0.03) {
      // the face: the cheeks, the tip of the nose, the chin and the ears are flushed; the lids are thin and a little dark
      const hx = Math.abs(x) / HEAD.s, hz = (z - HEAD.z0) / HEAD.s, front = ss(0.03, 0.06, hz);
      flush += front * (0.36 * bell((hx - 0.040) / 0.020, (hy - 0.077) / 0.015) + 0.22 * bell(hx / 0.010, (hy - 0.0695) / 0.010) + 0.10 * bell(hx / 0.016, (hy - 0.014) / 0.012));
      flush += 0.30 * ss(0.071, 0.079, hx) * (1 - ss(0.02, 0.035, hz)) * bell((hy - FACE.ear[1]) / 0.035);
      flush += 0.05 * front * bell((hx - FACE.eye[0]) / 0.020, (hy - FACE.eye[1]) / 0.012);
      pallor += 0.10 * front * bell(hx / 0.030, (hy - 0.150) / 0.030);
    }
    // How open: what stands over the skin within a finger's breadth shuts the sky out (between
    // the fingers, under the chin, in the pit of the throat).
    const d1 = sdfUpper(Math.abs(x) + Math.sign(x || 1) * nx * 0.012, y + ny * 0.012, z + nz * 0.012), d2 = sdfUpper(Math.abs(x) + Math.sign(x || 1) * nx * 0.03, y + ny * 0.03, z + nz * 0.03);
    const open = Math.min(1, 0.25 + 0.45 * Math.min(1, Math.max(0, d1 / 0.012)) + 0.3 * Math.min(1, Math.max(0, d2 / 0.03)));
    reg[v * 4] = flush; reg[v * 4 + 1] = pallor; reg[v * 4 + 2] = 0; reg[v * 4 + 3] = open;
  }
  return reg;
}

const bell = (...d: number[]) => { let q = 0; for (const v of d) q += v * v; return Math.exp(-q); };

/**
 * What is painted on the head, per vertex: how far over the hairline it is (x: half centimetres),
 * how far inside (+) or outside (-) an eyebrow it is,
 * in millimetres, as seen from the front (y), and whether the vertex is of the front of the
 * face at all (w: 0 or 1). The lips are worked out in the shader from the place itself (z is
 * not used).
 */
export function upperFace(s: Skinned): Float32Array {
  const out = new Float32Array(s.n * 4);
  for (let v = 0; v < s.n; v++) {
    const x = Math.abs(s.rest[v * 3]) / HEAD.s, y = (s.rest[v * 3 + 1] - HEAD.y0) / HEAD.s, z = (s.rest[v * 3 + 2] - HEAD.z0) / HEAD.s;
    const face = y > 0 && y < 0.16 && z > 0.05 && x < 0.07;
    out[v * 4] = y > 0.03 && x < 0.09 ? Math.min(4, Math.max(-4, (y - hairline(x, z)) * 200)) : -4;
    out[v * 4 + 1] = face ? Math.max(-4, browInside(x, y) * 1000) : -4;
    out[v * 4 + 3] = face ? 1 : 0;
  }
  return out;
}

/** veins, marbling, creased and ridged skin, per vertex */
export function upperTissue(s: Skinned): Float32Array {
  const t = new Float32Array(s.n * 4);
  for (let v = 0; v < s.n; v++) {
    const x = s.rest[v * 3], y = s.rest[v * 3 + 1], z = s.rest[v * 3 + 2];
    const w = pastWrist(x, y, z);
    // the trunk and the arms: as the belly has it (skinTissue)
    const body = bodyShare(y), hand = handShare(w);
    let veins = 0.1 * body, marbling = 0.25 * body, creased = 0, ridged = 0;
    if (hand > 0) {
      const palm = palmSide(s, v), fingers = ss(0.09, 0.105, w);
      // veins on the back of the hand and inside the wrist; the palm is thick, ridged skin
      veins += (0.55 * (1 - palm) * (1 - fingers) + 0.3 * palm * (1 - ss(0.0, 0.02, w)) - veins) * hand;
      marbling += (0.15 - marbling) * hand;
      creased = hand * (0.5 * palm + 0.25 * (1 - palm) * fingers);
      ridged = hand * 0.45 * palm * ss(-0.005, 0.015, w);
    }
    t[v * 4] = veins; t[v * 4 + 1] = marbling; t[v * 4 + 2] = creased; t[v * 4 + 3] = ridged;
  }
  return t;
}
