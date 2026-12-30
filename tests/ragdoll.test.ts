import { describe, expect, it } from 'vitest';
import { Ragdoll, type JointDef, type PartDef } from '../src/body/ragdoll';

const ID: [number, number, number, number] = [0, 0, 0, 1];
const free = () => {};
const hinge = (a: number[]) => { a[1] = a[2] = 0; };
const LONG = 0.4, MASS = 2, THICK = 0.04;

/** a held block, and rods hung under it one on the other: the first hung at the origin */
function chain(n: number, joint: Partial<JointDef> = {}, more: { balls?: boolean; block?: number[]; pairs?: [number, number][] } = {}) {
  const parts: PartDef[] = [{ name: 'block', mass: 1, com: [0, 0.1, 0], axis: [0, 1, 0], long: 0.2, thick: 0.1, balls: more.block }];
  const joints: JointDef[] = [];
  for (let i = 0; i < n; i++) {
    const balls: number[] = [];
    if (more.balls) for (let k = 0; k <= 4; k++) balls.push(0, -LONG * (i + k / 4), 0, THICK);
    parts.push({ name: 'rod', mass: MASS, com: [0, -LONG * (i + 0.5), 0], axis: [0, -1, 0], long: LONG, thick: THICK, balls });
    joints.push({ parent: i, child: i + 1, at: [0, -LONG * i, 0], frameP: ID, frameC: ID, mirror: false, limit: free, rest: [0, 0, 0], stiff: [0, 0, 0], damp: [0, 0], ...joint });
  }
  const doll = new Ragdoll(parts, joints, more.pairs ?? []);
  doll.hold(0, true);
  doll.floor = -10;
  return { doll, parts, joints };
}
type Chain = ReturnType<typeof chain>;

/** how far apart the two parts of a joint are where they should be one, at the most over all joints */
function gap({ doll, parts, joints }: Chain): number {
  const a = [0, 0, 0], b = [0, 0, 0];
  let far = 0;
  for (const j of joints) {
    doll.bone(j.parent, j.at, parts[j.parent].com, a);
    doll.bone(j.child, j.at, parts[j.child].com, b);
    far = Math.max(far, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
  }
  return far;
}

/** what the rods have of going and of height, joules */
function energy(d: Ragdoll) {
  let e = 0;
  const across = (MASS * (3 * THICK * THICK + LONG * LONG)) / 12, about = (MASS * THICK * THICK) / 2;
  for (let i = 1; i < d.n; i++) {
    const v = d.v.subarray(i * 3, i * 3 + 3), w = d.w.subarray(i * 3, i * 3 + 3), [x, y, z, s] = d.q.subarray(i * 4, i * 4 + 4);
    // the rod's own line, as it is turned
    const l = [-2 * (x * y - s * z), -(1 - 2 * (x * x + z * z)), -2 * (y * z + s * x)];
    const wl = w[0] * l[0] + w[1] * l[1] + w[2] * l[2], w2 = w[0] * w[0] + w[1] * w[1] + w[2] * w[2];
    e += 0.5 * MASS * (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) + 0.5 * about * wl * wl + 0.5 * across * (w2 - wl * wl) + MASS * 9.81 * d.x[i * 3 + 1];
  }
  return e;
}
/** every rod is sent off: sideways, forward, and turning about itself */
const swing = (d: Ragdoll) => { for (let i = 1; i < d.n; i++) { d.v[i * 3] = 1.0 * i; d.v[i * 3 + 2] = 0.6 * i; d.w[i * 3 + 1] = 2; } };
const run = (d: Ragdoll, steps: number, each?: (k: number) => void) => { for (let k = 0; k < steps; k++) { d.step(1 / 60); each?.(k); } };

describe('stiff parts hung on joints', () => {
  it('hold together, however they swing', () => {
    const c = chain(3);
    swing(c.doll);
    let far = 0;
    run(c.doll, 300, () => { far = Math.max(far, gap(c)); });
    expect(far).toBeLessThan(0.002);
    for (let i = 0; i < c.doll.n * 3; i++) expect(Number.isFinite(c.doll.x[i])).toBe(true);
  });

  it('swing on with nothing to brake them, and never faster than they were sent off', () => {
    for (const joint of [{}, { limit: hinge }]) {
      const { doll } = chain(2, joint);
      swing(doll);
      const first = energy(doll);
      let most = first;
      run(doll, 480, () => { most = Math.max(most, energy(doll)); });
      // (Nothing is added to what they were given. Something of it is lost in the working out, the more the
      // wilder they go; after eight seconds they still swing.)
      expect(most).toBeLessThan(first + 0.02);
      expect(energy(doll)).toBeGreaterThan(-MASS * 9.81 * LONG * 2 + 0.5);
      expect(doll.still).toBe(false);
    }
  });

  it('come to rest hanging straight down when they are braked', () => {
    const c = chain(2, { damp: [2.5, 0.2] });
    swing(c.doll);
    run(c.doll, 900);
    expect(c.doll.still).toBe(true);
    for (let i = 1; i < 3; i++) {
      expect(Math.abs(c.doll.x[i * 3])).toBeLessThan(0.003);
      expect(Math.abs(c.doll.x[i * 3 + 2])).toBeLessThan(0.003);
      expect(c.doll.x[i * 3 + 1]).toBeCloseTo(-LONG * (i - 0.5), 2);
    }
    // and what rests is not worked out any more, until something stirs it
    const was = Array.from(c.doll.x);
    run(c.doll, 30);
    expect(Array.from(c.doll.x)).toEqual(was);
    c.doll.push(2, [0, -0.8, 0], [30, 0, 0]);
    run(c.doll, 5);
    expect(c.doll.still).toBe(false);
    expect(c.doll.x[2 * 3]).toBeGreaterThan(0.0005);
  });

  it('turn only as a hinge turns, and no further than it can', () => {
    const c = chain(2, { limit: (a) => { a[0] = Math.min(0.5, Math.max(0, a[0])); a[1] = a[2] = 0; }, damp: [0.2, 0.2] });
    // sent off the way the hinges turn, and pushed across that for a while
    for (let i = 1; i < 3; i++) { c.doll.v[i * 3 + 2] = -1.5 * i; c.doll.w[i * 3] = 1.5 / 0.2; }
    let out = 0, past = 0, bent = 0;
    run(c.doll, 400, (k) => {
      if (k < 60) c.doll.push(2, [c.doll.x[6], c.doll.x[7], c.doll.x[8]], [25, 0, 0]);
      for (let j = 0; j < 2; j++) {
        const [a, b, t] = c.doll.ang.subarray(j * 3, j * 3 + 3);
        out = Math.max(out, Math.abs(b), Math.abs(t));
        past = Math.max(past, -a, a - 0.5);
        bent = Math.max(bent, a);
      }
    });
    expect(bent).toBeGreaterThan(0.45);
    // (Thrown against its stop, and wrung across, a joint gives a few degrees for a moment: what is put right in a
    // short step is put right one thing after the other. Nothing of that is seen: bones are laid out from the angle
    // the hinge has, and from nothing else of it.)
    expect(out).toBeLessThan(0.1);
    expect(past).toBeLessThan(0.08);
  });

  it('are held out against their weight by a joint that is drawn to where it lies by itself', () => {
    // a rod on a hinge that lies at 1.2 radians: it comes to rest where that draws it up as hard as its weight draws it down
    const stiff = 6, lies = 1.2;
    const c = chain(1, { limit: hinge, rest: [lies, 0, 0], stiff: [stiff, 0, 0], damp: [0.6, 0.6] });
    run(c.doll, 900);
    expect(c.doll.still).toBe(true);
    let lo = 0, hi = lies;
    for (let i = 0; i < 50; i++) { const a = (lo + hi) / 2; if (stiff * (lies - a) > MASS * 9.81 * (LONG / 2) * Math.sin(a)) lo = a; else hi = a; }
    expect(c.doll.ang[0]).toBeCloseTo(lo, 2);
    expect(gap(c)).toBeLessThan(0.001);
  });

  it('go with what they hang on when that is moved', () => {
    const c = chain(2, { damp: [0.8, 0.1] });
    let far = 0;
    run(c.doll, 600, (k) => {
      const t = Math.min(1, (k + 1) / 40);
      c.doll.place(0, [0.3 * t, 0.2 * t, 0], [0, 0, 0], c.parts[0].com, ID);
      far = Math.max(far, gap(c));
    });
    expect(far).toBeLessThan(0.003);
    // (it never comes to rest while what it hangs on is told anew where it is; but it hangs still under it)
    expect(c.doll.x[2 * 3]).toBeCloseTo(0.3, 2);
    expect(c.doll.x[2 * 3 + 1]).toBeCloseTo(0.2 - 0.6, 2);
  });

  it('do not go through one another', () => {
    // beside the rod, where it would swing through, the block has a ball
    const ball = [0.25, -0.3, 0, 0.1];
    const c = chain(1, { damp: [0.3, 0.3] }, { balls: true, block: ball, pairs: [[1, 0]] });
    c.doll.w[1 * 3 + 2] = 6;
    c.doll.v[1 * 3] = 6 * (LONG / 2);
    let deep = 0, round = 0;
    run(c.doll, 600, () => {
      const [x, y, z, s] = c.doll.q.subarray(4, 8), l = [-2 * (x * y - s * z), -(1 - 2 * (x * x + z * z)), -2 * (y * z + s * x)];
      round = Math.max(round, Math.atan2(l[0], -l[1]));
      for (let k = 0; k <= 4; k++) {
        const t = (LONG * k) / 4;
        deep = Math.max(deep, ball[3] + THICK - Math.hypot(l[0] * t - ball[0], l[1] * t - ball[1], l[2] * t - ball[2]));
      }
    });
    // (it would have swung to 0.9 radians and more; the ball is in its way from 0.36 on)
    expect(round).toBeGreaterThan(0.3);
    expect(round).toBeLessThan(0.45);
    // (flesh, not bone: struck hard, it gives a centimetre)
    expect(deep).toBeLessThan(0.02);
    expect(c.doll.still).toBe(true);
    expect(Math.abs(c.doll.x[3])).toBeLessThan(0.003);
  });

  it('keeps a light part pressed between a heavy part and the floor from sinking into either', () => {
    const part = (mass: number, r: number, y: number): PartDef => ({
      name: 'ball', mass, com: [0, y, 0], axis: [1, 0, 0], long: 2 * r, thick: r,
      balls: [0, y, 0, r], soles: [0, y - r, 0],
    });
    // The weight of part of the trunk falls four centimetres onto a hand already flat on the floor.
    const doll = new Ragdoll([part(0.3, 0.015, 0.015), part(15, 0.10, 0.17)], [], [[1, 0]]);
    const overlap = () => 0.115 - (doll.x[4] - doll.x[1]);
    let most = 0, under = 0;
    run(doll, 180, () => {
      most = Math.max(most, overlap());
      under = Math.max(under, 0.015 - doll.x[1]);
    });
    expect(most).toBeLessThan(0.008);
    expect(under).toBeLessThan(0.001);
    expect(doll.still).toBe(true);
    expect(overlap()).toBeGreaterThan(0);
    expect(overlap()).toBeLessThan(0.004);
  });

  it('stay on the floor they fall on, and lie still there', () => {
    for (const spin of [0, 1.5]) {
      // a rod that can come down on any of its eight corners, dropped going sideways (and turning)
      const y = 0.3, soles: number[] = [];
      for (const x of [-0.2, 0.2]) for (const u of [-THICK, THICK]) for (const z of [-THICK, THICK]) soles.push(x, y + u, z);
      const doll = new Ragdoll([{ name: 'rod', mass: MASS, com: [0, y, 0], axis: [1, 0, 0], long: LONG, thick: THICK, soles }], [], []);
      doll.w[2] = spin;
      doll.v[0] = 0.4;
      let under = 0;
      for (let k = 0; k < 600; k++) {
        doll.step(1 / 60);
        const [qx, qy, qz, qw] = doll.q;
        for (let i = 0; i < soles.length; i += 3) {
          // (how high the corner is: the second row of the turn, times where it is from the weight)
          const lx = soles[i], ly = soles[i + 1] - y, lz = soles[i + 2];
          under = Math.max(under, -(doll.x[1] + 2 * (qx * qy + qw * qz) * lx + (1 - 2 * (qx * qx + qz * qz)) * ly + 2 * (qy * qz - qw * qx) * lz));
        }
      }
      // (where it strikes it is in the floor for a moment, by less than its own corners are round)
      expect(under).toBeLessThan(0.005);
      // (it does not creep on: it lies where it came to lie)
      expect(doll.still).toBe(true);
      expect(doll.x[1]).toBeCloseTo(THICK, 2);
    }
  });

  it('go after a hand as far as the hand can pull', () => {
    for (const [most, near] of [[200, true], [2, false]] as const) {
      const c = chain(1, { damp: [0.5, 0.5] });
      const tip = [0, -LONG, 0], to = [0.3, -0.25, 0], at = [0, 0, 0];
      c.doll.hand = { part: 1, at: c.doll.local(1, tip), to, most };
      run(c.doll, 300);
      c.doll.bone(1, tip, c.parts[1].com, at);
      const off = Math.hypot(at[0] - to[0], at[1] - to[1], at[2] - to[2]);
      if (near) expect(off).toBeLessThan(0.02); else expect(off).toBeGreaterThan(0.15);
      expect(c.doll.still).toBe(false);
      // let go, it falls back
      c.doll.hand = null;
      run(c.doll, 900);
      expect(c.doll.still).toBe(true);
      expect(Math.abs(c.doll.x[3])).toBeLessThan(0.003);
    }
  });

  it('do the same every time', () => {
    const once = () => { const { doll } = chain(3, { damp: [0.1, 0.1] }); swing(doll); run(doll, 200); return Array.from(doll.x); };
    expect(once()).toEqual(once());
  });
});
