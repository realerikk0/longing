import type { Skinned } from '../body/upperBody';
import { ARM_P, sdfUpper } from '../body/upperShape';
import { pastWrist } from '../body/upperMesh';

// The look of the skin above the waist from place to place: what skinRegions.ts says of the
// legs, said of the hands, the neck and the head. (See there for what the numbers mean.)

const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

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
    if (w > -0.03) {
      // the hand: the palm and the tips of the fingers are flushed, the back of the hand is pale
      const palm = palmSide(s, v), tip = ss(0.14, 0.18, w);
      flush = 0.32 * palm + 0.25 * tip * (1 - palm) + 0.12 * ss(0.085, 0.1, w) * (1 - ss(0.1, 0.115, w)) * (1 - palm);
      pallor = 0.12 * (1 - palm);
    }
    // How open: what stands over the skin within a finger's breadth shuts the sky out (between
    // the fingers, under the chin, in the pit of the throat).
    const d1 = sdfUpper(Math.abs(x) + Math.sign(x || 1) * nx * 0.012, y + ny * 0.012, z + nz * 0.012), d2 = sdfUpper(Math.abs(x) + Math.sign(x || 1) * nx * 0.03, y + ny * 0.03, z + nz * 0.03);
    const open = Math.min(1, 0.25 + 0.45 * Math.min(1, Math.max(0, d1 / 0.012)) + 0.3 * Math.min(1, Math.max(0, d2 / 0.03)));
    reg[v * 4] = flush; reg[v * 4 + 1] = pallor; reg[v * 4 + 2] = 0; reg[v * 4 + 3] = open;
  }
  return reg;
}

/** veins, marbling, creased and ridged skin, per vertex */
export function upperTissue(s: Skinned): Float32Array {
  const t = new Float32Array(s.n * 4);
  for (let v = 0; v < s.n; v++) {
    const x = s.rest[v * 3], y = s.rest[v * 3 + 1], z = s.rest[v * 3 + 2];
    const w = pastWrist(x, y, z);
    if (w < -0.03) continue;
    const palm = palmSide(s, v), fingers = ss(0.09, 0.105, w);
    // veins on the back of the hand and inside the wrist; the palm is thick, ridged skin
    t[v * 4] = 0.55 * (1 - palm) * (1 - fingers) + 0.3 * palm * (1 - ss(0.0, 0.02, w));
    t[v * 4 + 1] = 0.15;
    t[v * 4 + 2] = 0.5 * palm + 0.25 * (1 - palm) * fingers;
    t[v * 4 + 3] = 0.45 * palm * ss(-0.005, 0.015, w);
  }
  return t;
}
