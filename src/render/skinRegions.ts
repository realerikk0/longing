import type { BodyMesh } from '../body/bodyMesh';
import { DIM, sdfRest } from '../body/sdf';
import { H, STANCE } from '../body/figure';

// Skin is not one colour. Where bone lies right under it (kneecap, shin, ankle) it is tight
// and pale or flushed; where it never sees the sun (inside of the thigh, hollow of the knee)
// it is lighter; where it bears weight or rubs (heel, ball of the foot, knee) it is redder
// and rougher. Each vertex of the body gets four numbers for this, worked out once from the
// landmarks of the figure:
//
//   .x  flush     0..1    how much redder than the body's tone
//   .y  pallor   -1..1    lighter and cooler (+) or deeper and warmer (-)
//   .z  polish   -1..1    smoother (+) or rougher (-) than the average
//   .w  open      0..1    share of the sky its own leg and the trunk leave it in the rest pose

const ss = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const bell = (...d: number[]) => {
  let s = 0;
  for (const v of d) s += v * v;
  return Math.exp(-s);
};

/** columns of the grid around a leg: 0 inside, 16 front, 32 outside, 48 back */
const FRONT = 16, BACK = 48;

export function skinRegions(body: BodyMesh): Float32Array {
  const R = body.rest, N = body.restN;
  /** rest position of the +X leg's skin in a column of the grid, at a height */
  const at = (col: number, y: number) => {
    let best = 1, bd = 1e9;
    for (let j = 1; j < 170; j++) {
      const d = Math.abs(R[body.vid(0, col, j) * 3 + 1] - y);
      if (d < bd) { bd = d; best = j; }
    }
    const v = body.vid(0, col, best) * 3;
    return [R[v], R[v + 1], R[v + 2]];
  };
  const knee = at(FRONT, H.patella), hollow = at(BACK, H.kneeJoint + 0.012);
  const az = DIM.ANKLE[2];

  const reg = new Float32Array(body.n * 4);
  for (let v = 0; v < body.n; v++) {
    const x = R[v * 3], y = R[v * 3 + 1], z = R[v * 3 + 2];
    const sg = x < 0 ? -1 : 1, ax = Math.abs(x);
    /** how far the skin faces away from the other leg, and forward */
    const out = N[v * 3] * sg, ny = N[v * 3 + 1], nz = N[v * 3 + 2];
    let flush = 0, pallor = 0, polish = 0;

    // knee: flushed over and under the kneecap, paler where the bone itself shows through
    const front = ss(-0.1, 0.5, nz);
    const patch = bell((ax - knee[0]) / 0.043, (y - (knee[1] - 0.014)) / 0.064) * front;
    const cap = bell((ax - knee[0]) / 0.019, (y - (knee[1] + 0.004)) / 0.023) * front;
    flush += 0.6 * patch - 0.32 * cap;
    pallor += -0.3 * patch + 0.4 * cap;
    polish += -0.35 * patch + 0.3 * cap;

    // hollow of the knee: thin skin that never sees the sun
    const back = ss(-0.1, 0.5, -nz);
    pallor += 0.45 * bell((ax - hollow[0]) / 0.042, (y - hollow[1]) / 0.052) * back;

    // inside of the thigh, up into the groin
    pallor += 0.38 * ss(0.15, 0.75, -out) * ss(H.kneeJoint + 0.05, H.kneeJoint + 0.17, y);
    // seat: pale as well
    pallor += 0.2 * ss(H.crotch - 0.01, H.crotch + 0.06, y) * ss(0.2, 0.8, -nz);

    // shin: tight over the bone along its crest
    const shin = ss(H.ankleJoint + 0.06, H.ankleJoint + 0.15, y) * (1 - ss(H.kneeJoint - 0.11, H.kneeJoint - 0.04, y)) * ss(0.35, 0.9, nz);
    polish += 0.5 * shin;
    pallor += 0.1 * shin;

    // what the sun reaches: the outside and the front, more toward the feet
    const sun = ss(0.1, 0.8, Math.max(out, nz)) * (1 - ss(H.crotch - 0.06, H.crotch + 0.08, y)) * (1 - 0.5 * ss(0, H.crotch, y));
    pallor -= 0.16 * sun;

    if (y < H.ankleJoint + 0.05) {
      const fz = z - az; // forward of the ankle joint
      // heel
      const heel = bell((ax - STANCE.ankle) / 0.036, (y - 0.022) / 0.03, (fz + 0.034) / 0.034);
      flush += 0.85 * heel;
      polish -= 0.3 * heel;
      // Sole: no pigment, and flushed where it carries the weight. That is the pad of the heel,
      // the ball (a band askew across the foot, under the joints of the toes: further forward
      // under the big toe than under the little one), the outer border between the two, and the
      // pads of the toes. The arch never touches the floor and stays pale, and so does the
      // groove between the ball and the toes.
      const sole = ss(0.2, 0.7, -ny) * (1 - ss(0.022, 0.042, y));
      const across = ax - STANCE.ankle;
      const heelPad = 1 - ss(-0.018, 0.04, fz);
      const ball = bell((fz - (0.112 - 0.3 * across)) / 0.027);
      const border = ss(0.0, 0.03, across) * ss(-0.01, 0.03, fz) * (1 - ss(0.08, 0.115, fz));
      const pads = ss(0.148, 0.168, fz);
      pallor += 0.3 * sole;
      flush += sole * (0.12 + Math.max(0.55 * heelPad, 0.62 * ball, 0.45 * border, 0.65 * pads));
      polish -= 0.25 * sole;
      // toes
      flush += 0.24 * ss(0.115, 0.14, fz) + 0.4 * ss(0.14, 0.185, fz);
      // the instep: thin skin over tendons and veins, with little blood of its own
      pallor += 0.22 * ss(0.3, 0.75, ny) * (1 - ss(0.085, 0.115, fz)) * ss(0.028, 0.045, y);
      // ankle bones
      const inner = bell((y - H.malleolusIn) / 0.021, (fz - 0.004) / 0.024) * ss(0.3, 0.8, -out);
      const outer = bell((y - H.malleolusOut) / 0.021, (fz + 0.008) / 0.024) * ss(0.3, 0.8, out);
      flush += 0.25 * (inner + outer);
      polish += 0.25 * (inner + outer);
    }
    reg[v * 4] = Math.min(1, Math.max(0, flush));
    reg[v * 4 + 1] = Math.min(1, Math.max(-1, pallor));
    reg[v * 4 + 2] = Math.min(1, Math.max(-1, polish));
    reg[v * 4 + 3] = 1;
  }
  return reg;
}

/**
 * What lies under the skin, and how the skin itself is made, from place to place: four more
 * numbers per vertex.
 *
 *   .x  veins     0..1    how plainly the veins under the skin show through it
 *   .y  marbling  0..1    how plainly the net of small vessels does
 *   .z  creased   0..1    skin that folds and unfolds all day, coarser and more deeply lined
 *   .w  ridged    0..1    the thick skin of the sole, with its ridges and without follicles
 */
export function skinTissue(body: BodyMesh): Float32Array {
  const R = body.rest, N = body.restN;
  const az = DIM.ANKLE[2];
  const out4 = new Float32Array(body.n * 4);
  for (let v = 0; v < body.n; v++) {
    const x = R[v * 3], y = R[v * 3 + 1], z = R[v * 3 + 2];
    const sg = x < 0 ? -1 : 1, ax = Math.abs(x);
    const out = N[v * 3] * sg, ny = N[v * 3 + 1], nz = N[v * 3 + 2];
    const inner = ss(0.1, 0.7, -out), back = ss(0.0, 0.6, -nz), front = ss(0.0, 0.6, nz);
    const fz = z - az;
    const leg = 1 - ss(H.crotch, H.crotch + 0.06, y);

    // Veins show where the skin is thin and pale and they lie right under it: the instep, behind
    // the inner ankle, the hollow of the knee, the inside of the thigh, the groin and the flank
    // of the belly; a little along the inside of the shin.
    let veins = 0.1;
    veins += 0.9 * ss(0.3, 0.75, ny) * (1 - ss(0.085, 0.115, fz)) * (1 - ss(H.ankleJoint + 0.01, H.ankleJoint + 0.06, y)) * ss(0.028, 0.045, y);
    veins += 0.5 * bell((y - H.malleolusIn) / 0.05, (fz + 0.02) / 0.04) * inner;
    veins += 0.6 * bell((y - (H.kneeJoint + 0.012)) / 0.06) * back * leg;
    veins += 0.45 * inner * ss(H.kneeJoint + 0.08, H.kneeJoint + 0.2, y) * leg;
    veins += 0.3 * inner * (1 - ss(H.kneeJoint - 0.3, H.kneeJoint - 0.08, y)) * ss(H.ankleJoint + 0.04, H.ankleJoint + 0.1, y);
    veins += 0.35 * (1 - leg) * front * bell((ax - 0.1) / 0.05, (y - (H.crotch + 0.1)) / 0.07);

    // The marbling: on the thighs and the seat above all, less on the calves, hardly on the
    // shin, the belly and the feet.
    const thigh = ss(H.kneeJoint + 0.04, H.kneeJoint + 0.12, y) * (1 - ss(H.buttock + 0.02, H.buttock + 0.1, y));
    const calf = ss(H.ankleJoint + 0.08, H.ankleJoint + 0.16, y) * (1 - ss(H.kneeJoint - 0.1, H.kneeJoint - 0.03, y));
    const marbling = Math.min(1, thigh * (0.75 + 0.25 * back) + calf * (0.25 + 0.3 * back) + 0.25 * (1 - leg));

    // Creased skin: over the kneecap and under it, the back of the heel and the tendon above it,
    // the front of the ankle, the knuckles of the toes.
    let creased = 0.9 * bell((y - (H.patella - 0.004)) / 0.05) * front * leg;
    creased += 0.6 * bell((y - 0.045) / 0.04, (fz + 0.04) / 0.03);
    creased += 0.5 * bell((y - (H.ankleJoint + 0.012)) / 0.022, (fz - 0.03) / 0.03) * front;
    creased += 0.7 * ss(0.085, 0.105, fz) * ss(0.2, 0.7, ny) * (1 - ss(0.045, 0.06, y));

    // (the thick skin runs up around the back and the sides of the heel)
    const ridged = Math.max(ss(0.2, 0.7, -ny) * (1 - ss(0.018, 0.032, y)), 0.85 * bell((ax - STANCE.ankle) / 0.04, (y - 0.016) / 0.024, (fz + 0.034) / 0.036));
    out4[v * 4] = Math.min(1, veins);
    out4[v * 4 + 1] = marbling;
    out4[v * 4 + 2] = Math.min(1, creased);
    out4[v * 4 + 3] = ridged;
  }
  return out4;
}

/**
 * How open each vertex of the rest pose is to the sky, given its own leg and the trunk (the
 * other leg moves, so the shader accounts for it frame by frame). Folds and clefts close in:
 * the cleft of the seat, the groin, the gaps between the toes, the navel.
 */
export function skinOpenness(body: BodyMesh, reg: Float32Array) {
  const R = body.rest, N = body.restN;
  const REACH = [0.004, 0.01, 0.02, 0.035, 0.055], SHARE = [0.3, 0.26, 0.2, 0.14, 0.1];
  for (let v = 0; v < body.n; v++) {
    const mask = body.sideOf[v] === 0 ? 1 : 2;
    const x = R[v * 3], y = R[v * 3 + 1], z = R[v * 3 + 2];
    const nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
    let closed = 0;
    for (let k = 0; k < REACH.length; k++) {
      const h = REACH[k];
      const d = sdfRest(x + nx * h, y + ny * h, z + nz * h, mask);
      closed += SHARE[k] * Math.min(1.2, Math.max(0, 1 - d / h));
    }
    reg[v * 4 + 3] = Math.min(1, Math.max(0, 1 - 1.15 * closed));
  }
}

/** a per-vertex array of the body spread over the vertices the renderer draws */
export function toRender(body: BodyMesh, src: Float32Array, size: number, out: Float32Array = new Float32Array(body.nRender * size)): Float32Array {
  for (let r = 0; r < body.nRender; r++) {
    const v = body.rMap[r] * size;
    for (let k = 0; k < size; k++) out[r * size + k] = src[v + k];
  }
  return out;
}
