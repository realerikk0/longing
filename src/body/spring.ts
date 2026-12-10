/**
 * A weight on a damped spring: what a part of the body does that is sent somewhere, or thrown.
 * It sets off without a jolt, and a spring damped less than critically (zeta < 1) carries it a
 * little past where it was sent before it comes to rest there.
 */
export class Lag {
  x = 0;
  v = 0;

  /**
   * A step on toward `to`, for a spring that swings at w rad/s. Worked out as the spring really
   * goes while `to` holds still, so it is as steady for a long step as for a short one.
   */
  step(to: number, w: number, zeta: number, dt: number) {
    const y = this.x - to, v = this.v;
    if (zeta < 0.999) {
      const a = zeta * w, wd = w * Math.sqrt(1 - zeta * zeta);
      const e = Math.exp(-a * dt), c = Math.cos(wd * dt), s = Math.sin(wd * dt);
      this.x = to + e * (y * c + ((v + a * y) / wd) * s);
      this.v = e * (v * c - ((a * v + w * w * y) / wd) * s);
    } else {
      const e = Math.exp(-w * dt), b = v + w * y;
      this.x = to + e * (y + b * dt);
      this.v = e * (v - w * b * dt);
    }
  }

  /** at rest where it was sent */
  settle(to: number, near = 2e-6, slow = 2e-5): boolean {
    if (Math.abs(to - this.x) > near || Math.abs(this.v) > slow) return false;
    this.x = to; this.v = 0;
    return true;
  }

  /** held between lo and hi: what runs into an end stops there */
  hold(lo: number, hi: number) {
    if (this.x < lo) { this.x = lo; if (this.v < 0) this.v = 0; }
    else if (this.x > hi) { this.x = hi; if (this.v > 0) this.v = 0; }
  }

  set(x: number) {
    this.x = x; this.v = 0;
  }
}

/** numbers that look thrown, and come out the same every time the page is loaded (mulberry32) */
export function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A line that wanders between -1 and 1 and never comes round to the same place: a few slow
 * waves that do not keep step with one another. (Smooth, and the same for the same t.)
 */
export function wander(t: number, k = 0): number {
  return (
    0.5 * Math.sin(t * 1.0 + k * 1.7) +
    0.3 * Math.sin(t * 2.31 + k * 4.1 + 1.3) +
    0.2 * Math.sin(t * 0.37 + k * 2.9 + 4.0) +
    0.15 * Math.sin(t * 3.73 + k * 0.6 + 2.2)
  ) / 1.15;
}
