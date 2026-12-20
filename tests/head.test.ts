// Holds the head, the eyes and the hair to what they are meant to be.
//
// 1. The head's measures against the Japanese head data cited in docs/optimization-plan.md
//    (section G), scaled to the head of the figure; the face is drawn after a manner, so only
//    what it is built on is held: breadth, length, cheekbones, where the eyes are.
// 2. The eyes: the lids open as wide as eyes do and shut all the way; the ball lies behind them.
// 3. The hair: a whole mesh, clear of skin and cloth, over the crown and down the back, the
//    face free; it goes with the head above and with the back below, and comes to rest.

import { describe, expect, it } from 'vitest';
import { UP } from '../src/body/figure';
import { HAIR, hairFree, hairTip, sdfHair } from '../src/body/hairShape';
import { FACE, HEAD, eyeOpening, lipInside, sdfHead } from '../src/body/headShape';
import { Skeleton } from '../src/body/skeleton';
import { UB, UpperRig } from '../src/body/upperBody';
import { sdfUpper } from '../src/body/upperShape';
import { HeadHair } from '../src/render/headHair';

const S = HEAD.s;
const at = (p: number[]) => HEAD.at(p) as [number, number, number];
/** how far out to the side the head reaches at a place of its own frame */
function half(hy: number, hz: number): number {
  const p = at([0, hy, hz]);
  let x = 0;
  while (sdfUpper(x, p[1], p[2]) < 0 && x < 0.2) x += 0.0002;
  return x / S;
}
/** how far it reaches forward (dir 1) or back (-1) in the middle, at a height of its frame */
function reach(hy: number, dir: number): number {
  const p = at([0, hy, 0]);
  let z = p[2];
  while (sdfUpper(0, p[1], z) < 0 && Math.abs(z) < 0.3) z += dir * 0.0002;
  return (z - HEAD.z0) / S;
}
const within = (value: number, target: number, tol: number, what: string) =>
  expect(Math.abs(value / target - 1), `${what}: ${(value * 1000).toFixed(1)} mm, target ${(target * 1000).toFixed(1)} mm`).toBeLessThanOrEqual(tol);

describe('head: measures (Japanese head data, AIST 2001)', () => {
  it('is as high as the figure is said to be, on a chin where it is said to be', () => {
    let top = UP.vertex + 0.02;
    const c = at([0, 0, -0.01]);
    while (sdfUpper(0, top, c[2]) > 0) top -= 0.0002;
    expect(Math.abs(top - UP.vertex)).toBeLessThan(0.0015);
    // the chin: the head alone ends within a few millimetres of it
    let low = 9;
    for (let hz = 0.03; hz < 0.085; hz += 0.003) {
      const p = at([0, 0, hz]);
      let y = UP.chin + 0.03;
      while (sdfHead(0, y, p[2]) < 0 && y > UP.chin - 0.03) y -= 0.0002;
      if (y < UP.chin + 0.029) low = Math.min(low, y);
    }
    expect(Math.abs(low - UP.chin)).toBeLessThan(0.004);
  });
  it('breadth, length, and across the cheekbones', () => {
    let breadth = 0;
    for (let hy = 0.13; hy < 0.20; hy += 0.005) for (let hz = -0.05; hz < 0.03; hz += 0.005) breadth = Math.max(breadth, 2 * half(hy, hz));
    within(breadth, 0.153, 0.04, 'head breadth');
    let length = 0;
    const glabella = reach(0.130, 1);
    for (let hy = 0.10; hy < 0.20; hy += 0.004) length = Math.max(length, glabella - reach(hy, -1));
    within(length, 0.180, 0.04, 'head length');
    let cheeks = 0;
    for (let hy = 0.085; hy < 0.115; hy += 0.004) for (let hz = 0.015; hz < 0.05; hz += 0.005) cheeks = Math.max(cheeks, 2 * half(hy, hz));
    within(cheeks, 0.138, 0.04, 'bizygomatic breadth');
    // narrower at the jaw than at the cheekbones, the nose before everything else
    expect(2 * half(0.030, 0.005)).toBeLessThan(cheeks - 0.02);
    expect(reach(0.066, 1)).toBeGreaterThan(reach(0.130, 1) + 0.01);
  });
  it('the eyes are as far apart as eyes are, halfway up the head', () => {
    expect(2 * FACE.eye[0]).toBeGreaterThan(0.058);
    expect(2 * FACE.eye[0]).toBeLessThan(0.065);
    expect(FACE.eye[1] / 0.228).toBeGreaterThan(0.40);
    expect(FACE.eye[1] / 0.228).toBeLessThan(0.50);
  });
});

describe('eyes and mouth', () => {
  const cells: number[][] = [];
  for (let x = -0.02; x < 0.02; x += 0.0005) for (let y = -0.012; y < 0.012; y += 0.00025) if (eyeOpening(FACE.eye[0] + x, FACE.eye[1] + y, 0) > 0) cells.push([x, y]);
  it('the lids open as wide as eyes do', () => {
    const xs = cells.map((c) => c[0]), ys = cells.map((c) => c[1]);
    const wide = Math.max(...xs) - Math.min(...xs), high = Math.max(...ys) - Math.min(...ys);
    expect(wide).toBeGreaterThan(0.026);
    expect(wide).toBeLessThan(0.033);
    expect(high).toBeGreaterThan(0.008);
    expect(high).toBeLessThan(0.0115);
  });
  it('and shut all the way', () => {
    for (let x = -0.02; x < 0.02; x += 0.0005) for (let y = -0.012; y < 0.012; y += 0.00025) expect(eyeOpening(FACE.eye[0] + x, FACE.eye[1] + y, 1)).toBeLessThanOrEqual(0);
    // (halfway down, less of it is open than when open)
    let halfOpen = 0;
    for (const [x, y] of cells) if (eyeOpening(FACE.eye[0] + x, FACE.eye[1] + y, 0.5) > 0) halfOpen++;
    expect(halfOpen).toBeGreaterThan(0);
    expect(halfOpen).toBeLessThan(cells.length * 0.75);
  });
  it('the ball lies behind the lids wherever they are open: never through them, never far back', () => {
    const r = FACE.eyeRad;
    let near = -9, far = 9;
    for (const [x, y] of cells) {
      const q = 1 - (x / r[0]) ** 2 - (y / r[1]) ** 2;
      expect(q).toBeGreaterThan(0);
      const d = sdfHead(...at([FACE.eye[0] + x, FACE.eye[1] + y, FACE.eye[2] + r[2] * Math.sqrt(q)]));
      near = Math.max(near, d); far = Math.min(far, d);
    }
    expect(near).toBeLessThan(-0.0005);
    expect(far).toBeGreaterThan(-0.0075);
  });
  it('the red of the lips is on the mouth and nowhere else', () => {
    expect(lipInside(0, FACE.mouthY + 0.003)).toBeGreaterThan(0);
    expect(lipInside(0, FACE.mouthY - 0.004)).toBeGreaterThan(0);
    expect(lipInside(0, FACE.mouthY - 0.020)).toBeLessThan(0);
    expect(lipInside(0, FACE.mouthY + 0.016)).toBeLessThan(0);
    expect(lipInside(FACE.mouthHalf * 1.15, FACE.mouthY)).toBeLessThan(0);
  });
});

describe('hair', () => {
  const skel = new Skeleton();
  const rig = new UpperRig(skel);
  const hair = new HeadHair(rig);
  const rest = new Float32Array(hair.pos);
  it('is a whole mesh', () => {
    expect(hair.n).toBeGreaterThan(15000);
    for (let i = 0; i < hair.n * 3; i++) expect(Number.isFinite(hair.pos[i])).toBe(true);
    for (let i = 0; i < hair.indices.length; i++) expect(hair.indices[i]).toBeLessThan(hair.n);
    const count = new Map<number, number>();
    for (let t = 0; t < hair.indices.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = hair.indices[t + k], b = hair.indices[t + (k + 1) % 3], key = a < b ? a * hair.n + b : b * hair.n + a;
      count.set(key, (count.get(key) ?? 0) + 1);
    }
    let many = 0;
    for (const c of count.values()) if (c > 2) many++;
    // (nowhere three sheets on an edge, but for the odd cell where two locks touch)
    expect(many / count.size).toBeLessThan(0.001);
  });
  it('keeps clear of the skin and the cloth', () => {
    let nearest = 1;
    for (let v = 0; v < hair.n; v++) nearest = Math.min(nearest, sdfUpper(Math.abs(rest[v * 3]), rest[v * 3 + 1], rest[v * 3 + 2]));
    expect(nearest).toBeGreaterThan(HAIR.off - 0.0015);
  });
  it('is over the crown, on the forehead and down the back, and leaves the face free', () => {
    expect(sdfHair(0.01, UP.vertex + 0.008, HAIR.crownZ)).toBeLessThan(0);
    // on the forehead above the brows, a fringe
    const hit = (p: number[]) => { let found = false; for (let d = 0; d < 0.03 && !found; d += 0.0005) found = sdfHair(...at([p[0], p[1], p[2] + d])) < 0; return found; };
    expect(hit([0.01, 0.150, 0.08])).toBe(true);
    // nothing before the eyes, the nose, the mouth
    for (const p of [[FACE.eye[0], FACE.eye[1], FACE.eye[2]], [-FACE.eye[0], FACE.eye[1], FACE.eye[2]], [0, 0.066, 0.09], [0, FACE.mouthY, 0.085]]) expect(hit(p), `before ${p}`).toBe(false);
    // down the back to its ends, and below the shoulders nowhere in front
    let low = 9, front = -9;
    for (let v = 0; v < hair.n; v++) {
      const y = rest[v * 3 + 1];
      low = Math.min(low, y);
      if (y < HAIR.shoulders - 0.03) front = Math.max(front, rest[v * 3 + 2]);
    }
    expect(low).toBeLessThan(HAIR.backTip + 0.02);
    expect(low).toBeGreaterThan(HAIR.backTip - 0.02);
    expect(front).toBeLessThan(0);
  });
  it('what hangs is free to swing and ends ragged; what is on the head is neither', () => {
    expect(hairFree(0, UP.vertex, HAIR.crownZ)).toBe(0);
    expect(hairFree(0, HAIR.backTip, -0.1)).toBeCloseTo(1, 5);
    expect(hairTip(0, UP.vertex, HAIR.crownZ)).toBeGreaterThan(1.5);
    expect(hairTip(0, HAIR.backTip, -0.1)).toBe(0);
  });
  it('rests where it was made', () => {
    expect(hair.update(rig, 0, false)).toBe(false);
    let worst = 0;
    for (let i = 0; i < hair.n * 3; i++) worst = Math.max(worst, Math.abs(hair.pos[i] - rest[i]));
    expect(worst).toBeLessThan(1e-6);
    expect(hair.busy).toBe(false);
  });
  it('goes with the head above and with the back below when the figure leans', () => {
    skel.pelvis.roll = 0.12;
    skel.update();
    rig.update(skel);
    expect(hair.update(rig, 0, false)).toBe(true);
    const moved = (v: number, bone: number) => {
      const R = rig.R, T = rig.T, a = bone * 9, x = rest[v * 3], y = rest[v * 3 + 1], z = rest[v * 3 + 2];
      return Math.hypot(
        R[a] * x + R[a + 1] * y + R[a + 2] * z + T[bone * 3] - hair.pos[v * 3],
        R[a + 3] * x + R[a + 4] * y + R[a + 5] * z + T[bone * 3 + 1] - hair.pos[v * 3 + 1],
        R[a + 6] * x + R[a + 7] * y + R[a + 8] * z + T[bone * 3 + 2] - hair.pos[v * 3 + 2]);
    };
    let head = 0, back = 0, nHead = 0, nBack = 0;
    for (let v = 0; v < hair.n; v++) {
      const y = rest[v * 3 + 1];
      if (y > UP.chin + 0.02) { head = Math.max(head, moved(v, UB.HEAD)); nHead++; }
      if (y < UP.neckSide - 0.06) { back = Math.max(back, moved(v, UB.CHEST)); nBack++; }
    }
    expect(nHead).toBeGreaterThan(1000);
    expect(nBack).toBeGreaterThan(1000);
    expect(head).toBeLessThan(1e-5);
    expect(back).toBeLessThan(1e-5);
  });
  it('swings behind a head that moves, no further than hair does, and comes to rest', () => {
    // the figure straightens up again in a tenth of a second
    for (let k = 0; k < 6; k++) {
      skel.pelvis.roll = 0.12 * (1 - (k + 1) / 6);
      skel.update();
      rig.update(skel);
      hair.update(rig, 1 / 60, false);
    }
    expect(hair.busy).toBe(true);
    let far = 0, steps = 0;
    while (hair.busy && steps < 1200) {
      hair.update(rig, 1 / 60, false);
      for (let v = 0; v < hair.n; v += 97) far = Math.max(far, Math.hypot(hair.pos[v * 3] - rest[v * 3], hair.pos[v * 3 + 2] - rest[v * 3 + 2]));
      steps++;
    }
    expect(far).toBeLessThan(0.05);
    expect(hair.busy).toBe(false);
    expect(steps).toBeLessThan(600);
    let worst = 0;
    for (let i = 0; i < hair.n * 3; i++) worst = Math.max(worst, Math.abs(hair.pos[i] - rest[i]));
    expect(worst).toBeLessThan(1e-5);
  });
});
