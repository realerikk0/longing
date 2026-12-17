import type { BodyMesh } from './bodyMesh';
import { H } from './figure';
import { B } from './sdf';
import { legFK, qmul, qrot, restJoint, type Q, type Skeleton } from './skeleton';

/**
 * Contact between a moving leg and the leg it stands on, in the frame of the pelvis.
 * Approximate the calf, ankle, heel and forefoot separately. Their widths come from
 * the skin, so they follow changes to the figure. The upper thighs join at the hip.
 */
export class LegContact {
  private samples: { bone: number; local: number[]; radius: number }[] = [];
  private centers: Float64Array[];

  constructor(body: BodyMesh) {
    const bins = new Map<number, { bone: number; lo: number[]; hi: number[] }>();
    const p = body.rest;
    for (let v = 0; v < body.n; v++) {
      const bone = body.boneOf(v);
      if (bone < B.THIGH_L || bone > B.FOOT_L || p[3 * v + 1] > H.thighGirth) continue;
      // Sections every 30 mm down the leg, then along the foot from heel to toes.
      const axis = bone === B.FOOT_L ? 2 : 1;
      const key = 100 * bone + Math.floor(p[3 * v + axis] / 0.03);
      let bin = bins.get(key);
      if (!bin) {
        bin = { bone, lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
        bins.set(key, bin);
      }
      for (let k = 0; k < 3; k++) {
        bin.lo[k] = Math.min(bin.lo[k], p[v * 3 + k]);
        bin.hi[k] = Math.max(bin.hi[k], p[v * 3 + k]);
      }
    }
    for (const { bone, lo, hi } of bins.values()) {
      const local = restJoint(bone).map((x, k) => (hi[k] + lo[k]) / 2 - x);
      // A little room between sections, and for soft tissue moving over the bones.
      this.samples.push({ bone, local, radius: (hi[0] - lo[0]) * 0.5 + 0.003 });
    }
    this.centers = [new Float64Array(3 * this.samples.length), new Float64Array(3 * this.samples.length)];
  }

  /** Use the solved joints: the pelvis has shifted and the planted foot is locked in place. */
  place(s: number, sk: Skeleton, back: Q) {
    const leg = legFK(s, sk.leg[s]);
    const origins = [leg.hip, leg.knee, leg.ankle];
    const rotations = [leg.qThigh, leg.qShin, qmul(back, sk.footQ[s]!)];
    const out = this.centers[s];
    for (let i = 0; i < this.samples.length; i++) {
      const { bone, local } = this.samples[i];
      const o = origins[bone - 1];
      const d = qrot(rotations[bone - 1], [s ? -local[0] : local[0], local[1], local[2]]);
      for (let j = 0; j < 3; j++) out[3 * i + j] = o[j] + d[j];
    }
  }

  /** Lateral distance needed to clear the other leg where their sections meet. */
  gap(): number {
    const [a, b] = this.centers;
    let need = 0;
    for (let i = 0; i < a.length; i += 3) {
      for (let j = 0; j < b.length; j += 3) {
        const dx = a[i] - b[j], r = this.samples[i / 3].radius + this.samples[j / 3].radius;
        if (dx >= r) continue;
        const dy = a[i + 1] - b[j + 1], dz = a[i + 2] - b[j + 2];
        const room = r * r - dy * dy - dz * dz;
        if (room > 0) need = Math.max(need, Math.sqrt(room) - dx);
      }
    }
    return need;
  }
}
