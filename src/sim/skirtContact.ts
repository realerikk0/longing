import type { BodyCollider } from '../body/sdf';

// The simulated sheet stands for several plies of cloth. A row is about a
// centimetre from the next; use overlapping contact spheres large enough
// that the opposing layer cannot slip between them as a column folds over.
const GAP = 0.011;
const RANGE = GAP + 0.006; // include points closing in over the next four substeps
const MASK = (1 << 15) - 1;
const hash = (x: number, y: number, z: number) =>
  (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & MASK;

/** Contact between folds. The original grid still describes intact patches
 * after a tear. Exclude the split vertices, crack tips and detached scraps. */
export class SkirtContact {
  private head = new Int32Array(MASK + 1);
  private next: Int32Array;
  private folded: Uint16Array;
  private pairs: Uint16Array;
  private before: Float32Array;
  private count = 0;
  private release = 0;

  constructor(private width: number, private size: number, private weak: Uint8Array, private loose: Uint8Array, private nInc: Uint8Array) {
    this.next = new Int32Array(size);
    this.folded = new Uint16Array(size);
    this.pairs = new Uint16Array(size * 12);
    this.before = new Float32Array(size * 3);
  }

  /** Keep separating folds during the first swing after a grip.
   * During gait the thigh itself supports the skirt: leave that contact to
   * the body solver, particularly near the tightly constrained waistband. */
  begin(held: boolean, dt: number): boolean {
    this.release = held ? 0.25 : Math.max(0, this.release - dt);
    return this.release > 0;
  }

  reset() {
    this.release = 0;
    this.count = 0;
  }

  /** How far the pleats can stand out of a column that has doubled back.
   * Press them closed within 15 mm of the opposing layer, easing them open
   * again by 35 mm. This only limits the folds drawn on the simulated sheet. */
  pleatRoom(pos: Float32Array, free: Float32Array) {
    if (this.release <= 0) return null;
    const { width, size, weak, loose, nInc } = this;
    const pressed = 0.015, open = 0.035;
    free.fill(1, 0, size);
    for (let p = width; p < size; p++) {
      if (weak[p] || loose[p] || !nInc[p]) continue;
      const o = p * 3, y = pos[o + 1];
      if (y < pos[o + 1 - width * 3] - 0.005 && (p + width >= size || pos[o + 1 + width * 3] < y - 0.005)) continue;
      for (let q = p % width; q < size; q += width) {
        if (Math.abs(p - q) <= 2 * width || weak[q] || loose[q] || !nInc[q]) continue;
        const k = q * 3, dx = pos[o] - pos[k], dy = y - pos[k + 1], dz = pos[o + 2] - pos[k + 2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= open * open) continue;
        const t = Math.max(0, (Math.sqrt(d2) - pressed) / (open - pressed));
        free[p] = Math.min(free[p], t);
        free[q] = Math.min(free[q], t);
      }
    }
    return free;
  }

  /** A grip close to the body cannot compress folded cloth to zero thickness.
   * Estimate how much length has gathered between the hand and the waist.
   * Leave the hand alone when the cloth is taut. */
  cushion(col: BodyCollider, pos: Float32Array, ids: number[], weights: number[], at: number[], pitch: number, margin: number) {
    let best = 0;
    for (let i = 1; i < ids.length; i++) if (weights[i] > weights[best]) best = i;
    const p = ids[best], o = (p % this.width) * 3;
    if (p >= this.size) return;
    for (let q = p; q >= this.width; q -= this.width) if (this.weak[q] || this.loose[q] || !this.nInc[q]) return;
    const span = Math.hypot(at[0] - pos[o], at[1] - pos[o + 1], at[2] - pos[o + 2]);
    const slack = Math.floor(p / this.width) * pitch - span;
    if (slack <= 0) return;
    const room = margin + Math.min(2 * GAP, 0.6 * slack);
    const d = col.sdf(at[0], at[1], at[2]);
    if (d >= room) return;
    col.gradient(d);
    at[0] += (room - d) * col.gx;
    at[1] += (room - d) * col.gy;
    at[2] += (room - d) * col.gz;
  }

  private find(prev: Float32Array) {
    const { width, size, folded, head, next, pairs, before, weak, loose, nInc } = this;
    this.count = 0;
    // Look up neighbours only for stitches on a fold or near a reversal.
    // When hanging freely the columns descend and there is no hash to build.
    let n = 0;
    for (let p = width; p < size; p++) {
      const y = p * 3 + 1;
      if (weak[p] || loose[p] || !nInc[p]) continue;
      if (prev[y] >= prev[y - width * 3] - 0.005 || (p + width < size && prev[y + width * 3] >= prev[y] - 0.005)) folded[n++] = p;
    }
    if (!n) return;
    const inv = 1 / RANGE;
    before.set(prev.subarray(0, size * 3));
    head.fill(-1);
    for (let p = 0, o = 0; p < size; p++, o += 3) {
      if (weak[p] || loose[p] || !nInc[p]) continue;
      const h = hash(Math.floor(prev[o] * inv), Math.floor(prev[o + 1] * inv), Math.floor(prev[o + 2] * inv));
      next[p] = head[h]; head[h] = p;
    }
    for (let i = 0; i < n; i++) {
      const p = folded[i], o = p * 3, u = p % width, v = Math.floor(p / width);
      const x = prev[o], y = prev[o + 1], z = prev[o + 2];
      const ix = Math.floor(x * inv), iy = Math.floor(y * inv), iz = Math.floor(z * inv);
      for (let a = ix - 1; a <= ix + 1; a++) for (let b = iy - 1; b <= iy + 1; b++) for (let c = iz - 1; c <= iz + 1; c++) {
        for (let q = head[hash(a, b, c)]; q >= 0; q = next[q]) {
          const k = q * 3, dx = x - prev[k], dy = y - prev[k + 1], dz = z - prev[k + 2];
          if (dx * dx + dy * dy + dz * dz > RANGE * RANGE) continue;
          // Leave the local weave to its own edge/bend constraints, including across the seam.
          const du = Math.abs(u - q % width), dv = Math.abs(v - Math.floor(q / width));
          const skip = dv ? 2 : 3;
          if (dv < 2 && (du < skip || du > width - skip)) continue;
          if (this.count === pairs.length) return;
          pairs[this.count++] = p; pairs[this.count++] = q;
        }
      }
    }
  }

  solve(pos: Float32Array, prev: Float32Array, invM: Float32Array, substep: number) {
    if ((substep & 3) === 0) this.find(prev);
    // A second sweep propagates the reaction through stacked folds before
    // the next substep. A single sweep can leave the middle layer pinched.
    this.separate(pos, invM);
    this.separate(pos, invM);
  }

  private separate(pos: Float32Array, invM: Float32Array) {
    const { before, pairs, count } = this;
    for (let i = 0; i < count; i += 2) {
      const p = pairs[i], q = pairs[i + 1], o = p * 3, k = q * 3;
      if (this.weak[p] || this.weak[q]) continue; // split since find()
      // Separate along the approach direction from before the solve. Using the
      // current direction would push a point that crossed over further through.
      const x = before[o] - before[k], y = before[o + 1] - before[k + 1], z = before[o + 2] - before[k + 2];
      const d2 = x * x + y * y + z * z;
      const gap = GAP * Math.sqrt(d2);
      const now = x * (pos[o] - pos[k]) + y * (pos[o + 1] - pos[k + 1]) + z * (pos[o + 2] - pos[k + 2]);
      if (now >= gap || d2 < 1e-14 || invM[p] + invM[q] === 0) continue;
      const f = (gap - now) / (d2 * (invM[p] + invM[q])), a = f * invM[p], b = f * invM[q];
      pos[o] += a * x; pos[o + 1] += a * y; pos[o + 2] += a * z;
      pos[k] -= b * x; pos[k + 1] -= b * y; pos[k + 2] -= b * z;
    }
  }
}
