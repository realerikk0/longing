// Holds the head, the eyes and the hair to what they are meant to be.
//
// 1. The head's measures against the Japanese head data cited in docs/optimization-plan.md
//    (section G), scaled to the head of the figure; the face is drawn after a manner, so only
//    what it is built on is held: breadth, length, cheekbones, where the eyes are.
// 2. The eyes: the lids open as wide as eyes do and shut all the way; the ball lies behind them.
// 3. The hair: every lock grows from the scalp and hangs down, clear of skin and cloth, over the
//    crown, before the shoulders and down the back, the face free. The mass that stands for it in
//    the light is a whole mesh, goes with the head above and the chest below, and comes to rest.

import { describe, expect, it } from 'vitest';
import { UP } from '../src/body/figure';
import { HAIR, LOCK_POINTS, hairFree, hairOnHead, hairline } from '../src/body/hairStrands';
import { FACE, HEAD, eyeBulge, eyeOpening, lipInside, sdfHead } from '../src/body/headShape';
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
    // An oval face and not a triangle: seen from the front, the jaw at the height of the mouth
    // is three quarters to seven eighths as wide as the cheekbones (119 to 144 mm between the
    // angles of the jaw and the cheekbones in the pageant's finalists: Jang 2017), and it
    // narrows evenly from there to the chin.
    const front = (hy: number) => { let m = 0; for (let hz = 0.0; hz < 0.06; hz += 0.004) m = Math.max(m, 2 * half(hy, hz)); return m; };
    expect(front(0.040) / cheeks).toBeGreaterThan(0.74);
    expect(front(0.040) / cheeks).toBeLessThan(0.88);
    expect(front(0.030) / cheeks).toBeGreaterThan(0.60);
    expect(front(0.030) / cheeks).toBeLessThan(0.72);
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
  it('the features stand at the heights measured on young East Asian women', () => {
    // (above the chin, on a head of 228 mm. The eyes: AIST 1991-92, women of 18 to 29. The
    // lower face is that of the finalists of a pageant, who were measured against other young
    // women (Jang 2017): under the nose 56.6 mm over the chin and not 59.8, the lips meeting
    // at 36.1 and not 38.6)
    expect(Math.abs(FACE.eye[1] + FACE.canthus[0][1] - 0.1054)).toBeLessThan(0.004); // the inner corner of the eye
    expect(Math.abs(FACE.subnasale[1] - 0.0566)).toBeLessThan(0.002); // under the nose
    expect(Math.abs(FACE.mouthY - 0.0361)).toBeLessThan(0.002); // where the lips meet
    // the brows lie over the eyes by about as much as the eye is long
    expect(FACE.brow[1][1] - FACE.eye[1]).toBeGreaterThan(0.015);
    expect(FACE.brow[1][1] - FACE.eye[1]).toBeLessThan(0.024);
    // mouth 45.5 mm wide, iris 11.3 to 12.2 across; the eye 27 to 31 long (31.1 in that
    // group, 29.7 in the others) and 10 to 12 high (11.6, 10.6), the inner corners 36.2 apart
    expect(2 * FACE.mouthHalf).toBeGreaterThan(0.043);
    expect(2 * FACE.mouthHalf).toBeLessThan(0.047);
    expect(2 * FACE.iris).toBeGreaterThan(0.0108);
    expect(2 * FACE.iris).toBeLessThan(0.0122);
    expect(FACE.canthus[1][0] - FACE.canthus[0][0]).toBeGreaterThan(0.027);
    expect(FACE.canthus[1][0] - FACE.canthus[0][0]).toBeLessThan(0.031);
    let open = 0;
    for (let y = -0.012; y <= 0.012; y += 0.0002) if (eyeOpening(FACE.eye[0], FACE.eye[1] + y) > 0) open += 0.0002;
    expect(open).toBeGreaterThan(0.0098);
    expect(open).toBeLessThan(0.0120);
    expect(Math.abs(2 * (FACE.eye[0] + FACE.canthus[0][0]) - 0.0362)).toBeLessThan(0.002);
    // the outer corner higher than the inner one, by 8 degrees or so
    const tilt = Math.atan2(FACE.canthus[1][1] - FACE.canthus[0][1], FACE.canthus[1][0] - FACE.canthus[0][0]) * 180 / Math.PI;
    expect(tilt).toBeGreaterThan(5);
    expect(tilt).toBeLessThan(11);
  });
  it('in profile: a low root of the nose, a short tip, the chin behind the lip', () => {
    const top = (a: number, b: number) => { let m = -1; for (let hy = a; hy <= b; hy += 0.001) m = Math.max(m, reach(hy, 1)); return m; };
    const root = reach(FACE.eye[1] + 0.003, 1), under = reach(FACE.subnasale[1], 1), tip = top(0.062, 0.080), chin = top(0.006, 0.024);
    // (front to back, from the ear: root of the nose 92.0, under the nose 93.0, tip 107.1, chin 77.2 mm)
    expect(Math.abs(root - under)).toBeLessThan(0.005);
    expect(tip - under).toBeGreaterThan(0.010);
    expect(tip - under).toBeLessThan(0.017);
    // (a straight profile: the chin stands 5 to 12 mm behind the place under the nose, where
    // the average of the head data has it 16 mm behind)
    expect(under - chin).toBeGreaterThan(0.005);
    expect(under - chin).toBeLessThan(0.012);
    // the lips stand before the chin and behind the tip of the nose
    const lips = top(FACE.mouthY - 0.008, FACE.mouthY + 0.008);
    expect(lips).toBeGreaterThan(chin);
    expect(lips).toBeLessThan(tip - 0.006);
  });
  it('is carried before the neck: the ear well ahead of the seventh vertebra, the throat well behind the chin', () => {
    let back = HEAD.z0;
    while (sdfUpper(0, UP.cervicale, back) < 0 && back > -0.3) back -= 0.0005;
    // (the line from the vertebra to the ear stands at 50 to 60 degrees)
    const ear = at([0, FACE.ear[1], 0]);
    const angle = Math.atan2(ear[1] - UP.cervicale, HEAD.z0 - back) * 180 / Math.PI;
    expect(angle).toBeGreaterThan(50);
    expect(angle).toBeLessThan(60);
    // under the jaw: from the chin back to the throat, 30 mm at the least
    let throat = HEAD.z0 + 0.09 * S;
    while (sdfUpper(0, UP.chin - 0.012, throat) > 0 && throat > -0.1) throat -= 0.0005;
    let chin = HEAD.z0 + 0.12 * S;
    while (sdfUpper(0, UP.chin + 0.012 * S, chin) > 0 && chin > -0.1) chin -= 0.0005;
    expect(chin - throat).toBeGreaterThan(0.030);
    expect(chin - throat).toBeLessThan(0.066);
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
      const d = sdfHead(...at([FACE.eye[0] + x, FACE.eye[1] + y, FACE.eye[2] + r[2] * Math.sqrt(q) + eyeBulge(x, y)]));
      near = Math.max(near, d); far = Math.min(far, d);
    }
    expect(near).toBeLessThan(-0.0005);
    expect(far).toBeGreaterThan(-0.0045);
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
  const L = hair.locks, P = LOCK_POINTS;
  /** every point of the locks `from`..`to`: lock, point, and where it is (and in the head's frame) */
  const points = (from: number, to: number, f: (l: number, k: number, p: number[], h: number[]) => void) => {
    for (let l = from; l < to; l++) for (let k = 0; k < P; k++) {
      const o = (l * P + k) * 4, p = [L.pos[o], L.pos[o + 1], L.pos[o + 2]];
      f(l, k, p, [p[0] / S, (p[1] - HEAD.y0) / S, (p[2] - HEAD.z0) / S]);
    }
  };
  it('the locks are whole: finite, and each as long as hair is', () => {
    expect(L.n).toBeGreaterThan(1000);
    expect(L.fringe).toBe(HAIR.fringe);
    for (const a of [L.pos, L.out, L.light, L.size]) expect(a.every(Number.isFinite)).toBe(true);
    for (let l = 0; l < L.n; l++) {
      const long = L.out[(l * P + P - 1) * 4 + 3];
      expect(long, `lock ${l}`).toBeGreaterThan(l < L.n - L.fringe ? 0.20 : 0.05);
      expect(long, `lock ${l}`).toBeLessThan(0.75);
    }
  });
  it('they grow inside the hairline, and lie clear of the skin and the cloth', () => {
    let nearest = 1, deep = 0;
    points(0, L.n, (l, k, p, h) => {
      if (k === 0 && l < L.n - L.fringe) expect(h[1]).toBeGreaterThan(hairline(h[0], h[2]) - 0.004);
      if (k < 3) return;
      const d = sdfUpper(Math.abs(p[0]), p[1], p[2]);
      nearest = Math.min(nearest, d);
      if (d < 0) deep++;
    });
    expect(deep).toBe(0);
    expect(nearest).toBeGreaterThan(0.0005);
  });
  it('they fall: past the first bend no lock climbs, and none flies off the figure', () => {
    let up = 0, off = 0;
    points(0, L.n - L.fringe, (l, k, p) => {
      if (k > P / 3) up = Math.max(up, p[1] - L.pos[(l * P + k - 1) * 4 + 1]);
      off = Math.max(off, sdfUpper(Math.abs(p[0]), p[1], p[2]));
    });
    expect(up).toBeLessThan(0.001);
    // (what hangs from the temple past the neck is a hand's breadth from it, no more)
    expect(off).toBeLessThan(0.075);
  });
  it('they are over the crown, on the forehead, before the shoulders and down the back, and leave the face free', () => {
    let crown = -9, back = 9, front = 9, brow = 0;
    points(0, L.n, (l, k, p, h) => {
      if (Math.abs(h[0]) < 0.03 && Math.abs(h[2]) < 0.03) crown = Math.max(crown, p[1]);
      if (p[2] < -0.05) back = Math.min(back, p[1]);
      if (p[2] > 0.03) front = Math.min(front, p[1]);
      if (l >= L.n - L.fringe && h[2] > 0.07 && h[1] > 0.135 && h[1] < 0.17) brow++;
      // before the eyes, the nose and the mouth there is nothing
      if (h[2] > 0.05 && h[1] < 0.110 && h[1] > 0.01) expect(Math.abs(h[0]), `lock ${l} at ${h.map((v) => v.toFixed(3))}`).toBeGreaterThan(h[1] > 0.085 ? 0.043 : 0.038);
    });
    expect(crown).toBeGreaterThan(UP.vertex + 0.002);
    expect(crown).toBeLessThan(UP.vertex + 0.02);
    expect(brow).toBeGreaterThan(200);
    expect(back).toBeLessThan(HAIR.backTip + 0.02);
    expect(back).toBeGreaterThan(HAIR.backTip - 0.02);
    expect(front).toBeLessThan(HAIR.frontTip + 0.02);
    expect(front).toBeGreaterThan(HAIR.frontTip - 0.02);
  });
  it('its mass is a whole mesh, clear of the skin', () => {
    expect(hair.n).toBeGreaterThan(3000);
    // (it is in the tree the rays walk, which is fitted anew whenever the figure moves)
    expect(hair.n).toBeLessThan(9000);
    for (let i = 0; i < hair.n * 3; i++) expect(Number.isFinite(hair.pos[i])).toBe(true);
    for (let i = 0; i < hair.indices.length; i++) expect(hair.indices[i]).toBeLessThan(hair.n);
    let nearest = 1;
    for (let v = 0; v < hair.n; v++) nearest = Math.min(nearest, sdfUpper(Math.abs(rest[v * 3]), rest[v * 3 + 1], rest[v * 3 + 2]));
    // (a chord of its wide cells dips into the round of the skin a little)
    expect(nearest).toBeGreaterThan(-0.004);
  });
  it('what hangs is free to swing; what is on the head is not, and goes with it', () => {
    expect(hairFree(UP.vertex)).toBe(0);
    expect(hairFree(HAIR.backTip)).toBeCloseTo(1, 5);
    expect(hairOnHead(UP.vertex)).toBe(1);
    expect(hairOnHead(HAIR.backTip)).toBe(0);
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
    expect(nHead).toBeGreaterThan(500);
    expect(nBack).toBeGreaterThan(500);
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
