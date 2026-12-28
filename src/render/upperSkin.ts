import type { Skinned } from '../body/upperBody';
import type { HeadMesh } from '../body/headModel';
import { FACE, HEAD } from '../body/headShape';
import { UP } from '../body/figure';
import { ARM_P, FINGERS, sdfUpper } from '../body/upperShape';
import { TOP, belowEdge, pastWrist } from '../body/upperMesh';
import { paintFace } from './facePaint';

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

/**
 * How flushed a place on a hand at rest is by what lies under it: the blood shows over the knuckles and
 * the joints of the fingers, where the skin is drawn over bone, and most in the ends of the fingers.
 * `x` as on the +X hand, `palm`: how much it faces the way the palm does.
 */
function overJoints(x: number, y: number, z: number, palm: number): number {
  let red = 0;
  FINGERS.forEach((f, i) => f.joint.forEach((p, k) => {
    // (the first joint of the thumb lies deep in the hand)
    if (i === 0 && k === 0) return;
    const wide = [0.0115, 0.0085, 0.0070, 0.0110][k], much = [0.28, 0.32, 0.22, 0.30][k];
    red = Math.max(red, much * (k < 3 ? 1 - 0.6 * palm : 1) * bell(Math.hypot(x - p[0], y - p[1], z - p[2]) / wide));
  }));
  return red;
}

/** flush, pallor, polish and how open to the sky, per vertex */
export function upperRegions(s: Skinned): Float32Array {
  const reg = new Float32Array(s.n * 4);
  for (let v = 0; v < s.n; v++) {
    const x = s.rest[v * 3], y = s.rest[v * 3 + 1], z = s.rest[v * 3 + 2];
    const nx = s.restN[v * 3], ny = s.restN[v * 3 + 1], nz = s.restN[v * 3 + 2];
    const w = pastWrist(x, y, z);
    let flush = 0, pallor = 0, polish = 0;
    const hand = handShare(w);
    if (hand > 0) {
      // the palm is rosier than the back of the hand (how dark the hand is: nails.ts)
      const palm = palmSide(s, v);
      flush = hand * (0.20 + 0.12 * palm + overJoints(Math.abs(x), y, z, palm));
      // (its skin is drier than that of the legs, and duller)
      polish = -0.6 * hand;
    }
    // the back of the trunk is pale, as the seat under it is
    pallor += 0.2 * bodyShare(y) * (1 - s.arm[v]) * ss(0.2, 0.8, -nz);
    const hy = (y - HEAD.y0) / HEAD.s;
    if (hy > -0.12 && w < -0.03) {
      const hx = Math.abs(x) / HEAD.s, hz = (z - HEAD.z0) / HEAD.s, front = ss(0.03, 0.06, hz) * ss(-0.01, 0.0, hy);
      // The face. A blush lies on the cheeks, from under the outer half of the eye outward and down;
      // the tip of the nose and, less, its bridge, the chin and the ears are flushed, and there is a trace of red about
      // the wings of the nose, on the cheek beside them and under the eyes, where the skin is thin.
      const down = (hx - 0.044 - (hy - 0.081)) * Math.SQRT1_2, up = (hx - 0.044 + (hy - 0.081)) * Math.SQRT1_2, under = bell((hx - FACE.eye[0]) / 0.016, (hy - 0.0895) / 0.0065);
      flush += front * (0.34 * bell(down / 0.017, up / 0.011) + 0.24 * bell(hx / 0.011, (hy - FACE.tip[1]) / 0.009) + 0.10 * bell(hx / 0.014, (hy - 0.012) / 0.010) + 0.16 * bell(hx / 0.009, (hy - 0.094) / 0.013));
      flush += front * (0.10 * bell((hx - 0.0165) / 0.005, (hy - 0.059) / 0.007) + 0.14 * bell((hx - 0.0280) / 0.010, (hy - 0.062) / 0.015) + 0.28 * under);
      flush += 0.09 * ss(0.066, 0.074, hx) * bell((hy - FACE.ear[1]) / 0.034, (hz - FACE.ear[2]) / 0.017);
      // The forehead, the nose and the skin under the eyes are the palest; round the mouth, along the jaw and down the neck the skin is a little sallow.
      pallor += front * (0.74 * bell(hx / 0.030, (hy - 0.146) / 0.026) + 0.82 * bell(hx / 0.011, (hy - 0.071) / 0.013) + 0.42 * under + 0.25 * bell((hx - 0.027) / 0.012, (hy - 0.081) / 0.007));
      // (deepest where the light of the room is kept off: beside the root of the nose and its wings, under the nose, under the lower lip and on the throat)
      const kept = front * (bell(hx / 0.008, (hy - 0.0490) / 0.0040) + 0.7 * bell((hx - 0.008) / 0.006, (hy - 0.052) / 0.003) + 0.3 * bell((hx - 0.0185) / 0.006, (hy - 0.055) / 0.007) + bell(hx / 0.011, (hy - 0.0215) / 0.0028) + 0.8 * bell((hx - 0.0125) / 0.008, (hy - 0.110) / 0.009) + 0.45 * bell(hx / 0.009, (hy - 0.103) / 0.009));
      const throat = ss(0.012, -0.010, hy) * ss(-0.078, -0.052, hy) * (1 - 0.8 * ss(0.022, 0.036, hx)), jaw = front * bell((hx - 0.029) / 0.012, (hy - 0.014 - 0.8 * (hx - 0.029)) / 0.010);
      // (All of the lower face is, back to under the ear, and most of all the edge of the jaw: left as pale as skin is by
      // itself it stands there as a light patch between the cheek and the neck, like powder that was not blended.)
      const alongJaw = 0.508 * (hz - 0.016) - 0.863 * (hy - 0.031), overJaw = 0.863 * (hz - 0.016) + 0.508 * (hy - 0.031);
      const edge = ss(0.024, 0.036, hx) * bell(Math.max(Math.abs(alongJaw) - 0.014, 0) / 0.010, overJaw / 0.010);
      const lower = ss(0.060, 0.034, hy) * ss(-0.030, -0.006, hy) * ss(-0.012, 0.004, hz);
      flush += 0.24 * kept + (0.12 + 0.18 * ss(-0.025, -0.012, hy)) * throat;
      pallor -= 0.9 * kept + 0.30 * lower + 0.55 * jaw + 0.20 * edge + (0.80 + 0.60 * ss(-0.025, -0.012, hy)) * throat + 0.34 * ss(-0.010, -0.05, hy) * ss(-0.125, -0.07, hy);
    }
    // The upper edge of the dress and the ends of its sleeves lie on the skin with a round edge, and throw a soft shade on it for some 8 mm: darker, and redder.
    // (Under the cloth it is lost at once: that skin is seen when the top is off. What stays of it then is a trace, as a band leaves on the skin.)
    const rim = w > -0.03 ? w - TOP.cuff : y < TOP.neckTop ? -belowEdge(x, y, z) : 1, under = ss(0.008, 0, rim) * ss(-0.005, -0.001, rim);
    flush += 0.25 * under; pallor -= 1.1 * under;
    // How open: what stands over the skin within a finger's breadth shuts the sky out (between
    // the fingers, under the chin, in the pit of the throat).
    const d1 = sdfUpper(Math.abs(x) + Math.sign(x || 1) * nx * 0.012, y + ny * 0.012, z + nz * 0.012), d2 = sdfUpper(Math.abs(x) + Math.sign(x || 1) * nx * 0.03, y + ny * 0.03, z + nz * 0.03);
    const open = Math.min(1, 0.25 + 0.45 * Math.min(1, Math.max(0, d1 / 0.012)) + 0.3 * Math.min(1, Math.max(0, d2 / 0.03)));
    reg[v * 4] = flush; reg[v * 4 + 1] = pallor; reg[v * 4 + 2] = polish; reg[v * 4 + 3] = open;
  }
  return reg;
}

const bell = (...d: number[]) => { let q = 0; for (const v of d) q += v * v; return Math.exp(-q); };

/**
 * What is painted on the head (facePaint.ts), put in the place of what is said of its vertices as
 * skin: they are the first of `net`, from vertex `at` on in the arrays of the whole skin.
 */
export function paintHead(net: HeadMesh, at: number, region: Float32Array, tissue: Float32Array, face: Float32Array) {
  const p = paintFace(net);
  tissue.set(p.edge, at * 4);
  for (let v = 0; v < net.n; v++) for (let c = 0; c < 3; c++) face[(at + v) * 4 + c] = p.face[v * 3 + c];
  for (let v = 0; v < net.n; v++) region[(at + v) * 4 + 2] = p.turn[v];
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
      // a trace of veins on the back of the hand and inside the wrist; the palm is thick, ridged skin
      veins += (0.30 * (1 - palm) * (1 - fingers) + 0.3 * palm * (1 - ss(0.0, 0.02, w)) - veins) * hand;
      marbling += (0.15 - marbling) * hand;
      // (The back of a young hand is smoother than the skin of the limbs, which has the same net of lines, and the
      // palm has other lines than these: as deep as on the limbs they would look like scales where a light from
      // behind runs along the skin, at the edge of the thumb and in the web beside it.)
      creased = hand * (-0.5 * palm - 0.85 * (1 - palm) * (1 - 0.3 * fingers));
      ridged = hand * 0.45 * palm * ss(-0.005, 0.015, w);
    }
    t[v * 4] = veins; t[v * 4 + 1] = marbling; t[v * 4 + 2] = creased; t[v * 4 + 3] = ridged;
  }
  return t;
}
