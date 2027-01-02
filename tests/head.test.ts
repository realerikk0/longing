// Holds the head to what it is meant to be. (The hair: hair.test.ts.)
//
// 1. Its measures against the Japanese head data cited in docs/optimization-plan.md (section G),
//    scaled to the head of the figure: what a face is built on, its breadth and length, the
//    cheekbones, how it is carried. Where this face departs from the survey both numbers
//    are given.
// 2. The eyes: the lids open as wide as eyes do and can shut; the ball lies behind them.
// 3. The nose and the mouth, which look wrong at a glance when they are off by a millimetre: a
//    slim nose with a broad, round bridge, the nostrils small and in their place, the lips closed
//    on each other; and what frames the face: ears that lie close, a jaw with an edge.
// 4. The mesh: whole, the same on both sides, without creases; and near the distance that stands
//    for it wherever something is laid on the head.

import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { describe, expect, it } from 'vitest';
import { UP } from '../src/body/figure';
import { NECK_JOIN, ZONE, faceFront, headDist, headHalf, headMesh, upNeck } from '../src/body/headModel';
import { FACE, HEAD, browAt, eyeOpening, lidEdges, sdfHead } from '../src/body/headShape';
import { sdfUpper } from '../src/body/upperShape';

const S = HEAD.s;
const at = (p: number[]) => HEAD.at(p) as [number, number, number];
const mm = (v: number) => (v * 1000).toFixed(1);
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
  expect(Math.abs(value / target - 1), `${what}: ${mm(value)} mm, target ${mm(target)} mm`).toBeLessThanOrEqual(tol);

// the +X half of the mesh, and what is told of it
const H = headHalf(), L = H.line;
const point = (v: number): number[] => [H.pos[v * 3], H.pos[v * 3 + 1], H.pos[v * 3 + 2]];
const far = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** where a row of points that runs outward from the middle of the face is at x */
function along(row: number[], x: number): number[] {
  let i = 0;
  while (i < row.length - 2 && H.pos[row[i + 1] * 3] < x) i++;
  const a = point(row[i]), b = point(row[i + 1]), t = Math.min(1, Math.max(0, (x - a[0]) / (b[0] - a[0] || 1)));
  return a.map((v, k) => v + (b[k] - v) * t);
}

describe('head: measures (Japanese head data, AIST 2001)', () => {
  it('is as high as the figure is said to be, on a chin where it is said to be', () => {
    let top = UP.vertex + 0.02;
    const c = at([0, 0, -0.01]);
    while (sdfUpper(0, top, c[2]) > 0) top -= 0.0002;
    expect(Math.abs(top - UP.vertex)).toBeLessThan(0.0015);
    // the chin: the head alone ends 1 to 3 mm under it, as long in the face as it is meant to be (1.8: the sculpt's
    // ended 2.8 under it, and her chin is a millimetre shorter. Looked for from 48 mm before the ear: further back
    // the throat goes down from it)
    let low = 9;
    for (let hz = 0.048; hz < 0.085; hz += 0.003) {
      const p = at([0, 0, hz]);
      let y = UP.chin + 0.03;
      while (sdfHead(0, y, p[2]) < 0 && y > UP.chin - 0.03) y -= 0.0002;
      if (y < UP.chin + 0.029) low = Math.min(low, y);
    }
    expect(UP.chin - low, mm(UP.chin - low)).toBeGreaterThan(0.001);
    expect(UP.chin - low, mm(UP.chin - low)).toBeLessThan(0.003);
  });
  it('breadth, length, and across the cheekbones', () => {
    let breadth = 0;
    for (let hy = 0.13; hy < 0.20; hy += 0.005) for (let hz = -0.05; hz < 0.03; hz += 0.005) breadth = Math.max(breadth, 2 * half(hy, hz));
    within(breadth, 0.153, 0.04, 'head breadth');
    let length = 0;
    const glabella = reach(0.130, 1);
    for (let hy = 0.10; hy < 0.20; hy += 0.004) length = Math.max(length, glabella - reach(hy, -1));
    within(length, 0.180, 0.04, 'head length');
    // (the arches of the cheekbones run from under the eyes, which stand 101 mm over the chin,
    // back to the opening of the ear; higher up is the temple)
    let cheeks = 0;
    for (let hy = 0.080; hy < 0.098; hy += 0.004) for (let hz = 0.015; hz < 0.05; hz += 0.005) cheeks = Math.max(cheeks, 2 * half(hy, hz));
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
    // narrower at the jaw than at the cheekbones, the nose before everything else (its tip
    // stands 105 mm before the ear and the brow at 96: a short nose)
    expect(2 * half(0.030, 0.005)).toBeLessThan(cheeks - 0.02);
    expect(reach(FACE.tip[1], 1)).toBeGreaterThan(reach(0.130, 1) + 0.008);
  });
  it('the outline from the front is the oval it is meant to be', () => {
    // Half as wide as this at these heights over the chin, the mean of both sides, as a lens sees
    // it that stands 2.5 m before the face at the height of the eyes. (What lies further back looks
    // smaller: the jaw by three of a hundred, so that is how much wider it is than it looks.) It is the outline of the
    // pictures she is made after: the chin a millimetre shorter than the sculpt's, which makes it 1.7 mm narrower
    // 5 mm up, and the sides of the face a good millimetre further in from under the cheekbones to the angle of the
    // jaw (scripts/head/face.py).
    const level = 0.0946, lens = (hz: number) => 2.488 / (2.588 - hz);
    for (const [y, x, back] of [[0.0050, 0.0171, 0.045], [0.0135, 0.0296, 0.040], [0.0255, 0.0415, 0.025], [0.0398, 0.0504, 0.010], [0.0560, 0.0566, 0.010], [0.0690, 0.0605, 0.010]]) {
      // (what stands further back than that at the height of the chin is the neck, and higher up the ear)
      let m = 0;
      for (let hz = back; hz < 0.09; hz += 0.002) m = Math.max(m, half(level + (y - level) / lens(hz), hz) * lens(hz));
      expect(Math.abs(m - x), `${mm(m)} mm at ${mm(y)}, target ${mm(x)}`).toBeLessThan(0.0012);
    }
  });
  it('the eyes are as far apart as eyes are, halfway up the head', () => {
    // (62 mm in the survey; up to 65 here)
    expect(2 * FACE.eye[0]).toBeGreaterThan(0.058);
    expect(2 * FACE.eye[0]).toBeLessThan(0.066);
    expect(FACE.eye[1] / 0.228).toBeGreaterThan(0.40);
    expect(FACE.eye[1] / 0.228).toBeLessThan(0.50);
  });
  it('the features stand at the heights they are meant to have', () => {
    // Above the chin, on a head of 228 mm. On this face the eyes and the nose stand lower, under a
    // higher forehead, than on the mean of the survey (AIST 1991-92, women of 18 to 29) and on the
    // finalists of a pageant (Jang 2017). The inner corner of the eye at 96.9
    // (105.4 in the survey), under the nose 51 to 52 (56.6 in the finalists, 59.8 in others);
    // the lips meet at 34.1 to 34.9 (36.1 and 38.6): a mouth at rest, all but level, and in the middle
    // half a millimetre lower than the sculpt's, which smiled.
    const l = lidEdges(), corner = { x: l.from, y: (l.up(l.from).y + l.down(l.from).y) / 2 }, outer = { x: l.to, y: (l.up(l.to).y + l.down(l.to).y) / 2 };
    expect(Math.abs(corner.y - 0.0969)).toBeLessThan(0.0015);
    expect(Math.abs(FACE.subnasale[1] - 0.0515)).toBeLessThan(0.0015);
    expect(Math.abs(FACE.mouthY - 0.0361)).toBeLessThan(0.0025);
    // the brows lie low over the eyes: their middle line 17.9 mm over the middle of the eye
    expect(browAt(FACE.eye[0]).y - FACE.eye[1]).toBeGreaterThan(0.015);
    expect(browAt(FACE.eye[0]).y - FACE.eye[1]).toBeLessThan(0.021);
    // Mouth 42.4 mm wide (45.5 on the sculpt). The eyes are those of the pictures she is made after, rounder and
    // with an iris a trace larger than eyes in life: the iris 12.4 across (11.3 to 12.2 in life; it was 13.6, as under a lens worn to enlarge it), the eye 27 long (31.1 in
    // the finalists, 29.7 in others) and 12 high (11.6, 10.6); the inner corners 36.2 apart.
    expect(2 * FACE.mouthHalf).toBeGreaterThan(0.041);
    expect(2 * FACE.mouthHalf).toBeLessThan(0.045);
    expect(2 * FACE.iris).toBeGreaterThan(0.0120);
    expect(2 * FACE.iris).toBeLessThan(0.0128);
    expect(outer.x - corner.x).toBeGreaterThan(0.026);
    expect(outer.x - corner.x).toBeLessThan(0.031);
    let open = 0;
    for (let y = -0.012; y <= 0.012; y += 0.0002) if (eyeOpening(FACE.eye[0], FACE.eye[1] + y) > 0) open += 0.0002;
    expect(open).toBeGreaterThan(0.0110);
    expect(open).toBeLessThan(0.0130);
    expect(Math.abs(2 * corner.x - 0.0362)).toBeLessThan(0.002);
    // the outer corner higher than the inner one, by 5 to 11 degrees
    const tilt = Math.atan2(outer.y - corner.y, outer.x - corner.x) * 180 / Math.PI;
    expect(tilt).toBeGreaterThan(5);
    expect(tilt).toBeLessThan(11);
  });
  it('in profile: a low root of the nose, a short tip, the chin behind the lip', () => {
    const top = (a: number, b: number) => { let m = -1; for (let hy = a; hy <= b; hy += 0.001) m = Math.max(m, reach(hy, 1)); return m; };
    // (the hollow under the lower lip lies 20 mm over the bottom of the chin: what is higher is lip)
    const root = reach(FACE.eye[1] + 0.003, 1), under = reach(FACE.subnasale[1], 1), tip = top(0.055, 0.070), chin = top(0.006, 0.020);
    // (front to back, from the ear: root of the nose 92.0, under the nose 93.0, tip 107.1, chin 77.2 mm; 93.3, 93, 105 and 83 wanted)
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
  it('on a slender neck: 85 mm across under the jaw, seen from the front', () => {
    // (42 to 43 mm to either side; how far it is round: upper.test.ts)
    let narrow = 1;
    for (let hy = -0.030; hy < 0.013; hy += 0.003) {
      let wide = 0;
      for (let hz = -0.05; hz < 0.03; hz += 0.004) wide = Math.max(wide, half(hy, hz));
      narrow = Math.min(narrow, wide);
    }
    expect(narrow).toBeGreaterThan(0.0415);
    expect(narrow).toBeLessThan(0.0435);
  });
});

describe('head: the eyes', () => {
  const E = FACE.eye, off = (v: number) => far(point(v), E) - FACE.eyeRad;
  it('the lids open as wide as eyes do', () => {
    const xs: number[] = [], ys: number[] = [];
    for (let x = -0.02; x < 0.02; x += 0.0005) for (let y = -0.012; y < 0.012; y += 0.00025) if (eyeOpening(E[0] + x, E[1] + y) > 0) { xs.push(x); ys.push(y); }
    const wide = Math.max(...xs) - Math.min(...xs), high = Math.max(...ys) - Math.min(...ys);
    expect(wide).toBeGreaterThan(0.026);
    expect(wide).toBeLessThan(0.033);
    expect(high).toBeGreaterThan(0.008);
    expect(high).toBeLessThan(0.0125);
  });
  it('and can shut: the upper edge comes down onto the lower one when it turns about the ball', () => {
    // (seen from the side both edges are about as far from the middle of the ball: 2.4 mm apart
    // at the inner corner, 1 mm over the iris. render/facePaint.ts turns the lid)
    const l = lidEdges();
    for (let i = 1; i < 20; i++) {
      const x = l.from + ((l.to - l.from) * i) / 20, u = l.up(x), d = l.down(x);
      expect(u.y).toBeGreaterThan(d.y);
      expect(Math.abs(Math.hypot(u.y - E[1], u.z - E[2]) - Math.hypot(d.y - E[1], d.z - E[2])), `at ${mm(x)}`).toBeLessThan(0.0027);
    }
  });
  it('the ball lies behind the lids: never through them, never far back', () => {
    // the edges where the lashes stand are before it all along, and over the iris by less than 2.7 mm (2.6 the
    // lower one, where the iris ends toward the nose; the lower lid lies as far from the ball as the sculpt's)
    for (const v of [...L.lidUp, ...L.lidDown]) {
      expect(off(v)).toBeGreaterThan(0.0005);
      if (Math.abs(H.pos[v * 3] - E[0]) < FACE.iris) expect(off(v)).toBeLessThan(0.0027);
    }
    // The inner edges of the rims lie on it there, or a little in it, so that no gap shows. (Toward the nose the lower
    // one leaves it for the corner of the eye, as on the sculpt: by 1.5 mm at 6 mm from the middle of the eye and by
    // 1.8 where the iris ends, which is 13.6 across. Seen from before the ball is behind it there all the same.)
    for (const v of [...L.rimUp, ...L.rimDown]) if (Math.abs(H.pos[v * 3] - E[0]) < FACE.iris) {
      expect(off(v)).toBeGreaterThan(-0.0010);
      expect(off(v)).toBeLessThan(E[0] - H.pos[v * 3] > 0.0062 ? 0.0018 : 0.0015);
    }
    // and no skin of the face is in it
    for (let v = 0; v < H.n; v++) if (H.zone[v] === ZONE.skin) expect(off(v)).toBeGreaterThan(0);
  });
  it('they lie in full sockets: beside the root of the nose the skin does not fall away into a pit', () => {
    // (18 mm out and 5 mm over the inner corner, 8 mm behind the root of the nose. At 10 it is a hollow that reads as a bruise)
    expect(faceFront(0, 0.106) - faceFront(0.018, 0.106)).toBeGreaterThan(0.006);
    expect(faceFront(0, 0.106) - faceFront(0.018, 0.106)).toBeLessThan(0.0092);
  });
});

describe('head: nose, mouth, chin, ears and jaw', () => {
  const mesh = headMesh();
  const tree = (() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(mesh.pos, 3));
    // (a copy: the tree puts the triangles in an order of its own)
    g.setIndex(new THREE.BufferAttribute(mesh.indices.slice(), 1));
    return new MeshBVH(g);
  })();
  const ray = new THREE.Ray(), way = new THREE.Vector3();
  /** what one sees at a place of the head, looking from so many degrees to its left and so many above: how far behind the place it lies, and what it is part of */
  const seen = (p: number[], left: number, above: number) => {
    const a = (left * Math.PI) / 180, e = (above * Math.PI) / 180;
    way.set(-Math.sin(a) * Math.cos(e), -Math.sin(e), -Math.cos(a) * Math.cos(e));
    ray.origin.set(p[0], p[1], p[2]).addScaledVector(way, -0.1);
    ray.direction.copy(way);
    const h = tree.raycastFirst(ray, THREE.DoubleSide);
    return h ? { behind: h.distance - 0.1, zone: Math.min(...[h.face!.a, h.face!.b, h.face!.c].map((v) => H.zone[mesh.of[v]])) } : null;
  };

  it('the nose is slim, with a small round tip of its own', () => {
    // 28.4 mm across the wings: so far apart are the places where their sides are steepest. (They go
    // over into the cheek in a soft hollow, so that there is no edge that could be measured.)
    const y = 0.0605, falls = (x: number, h = y) => faceFront(x - 0.0005, h) - faceFront(x + 0.0005, h);
    let wing = 0.011;
    for (let x = 0.011; x < 0.020; x += 0.0001) if (falls(x) > falls(wing)) wing = x;
    expect(Math.abs(wing - 0.0142), `${mm(wing)} mm`).toBeLessThan(0.0008);
    // There is no furrow behind them: from the wing out over the cheek the skin nowhere comes
    // forward again, and it falls no steeper than 73 degrees. (A furrow stands round the nose as a drawn line,
    // and with one that runs on up beside the bridge the nose looks cut out of the face.)
    for (let h = 0.058; h < 0.0755; h += 0.0015) for (let x = 0.0125; x < 0.024; x += 0.0005) {
      expect(falls(x, h), `${mm(x)} out, at ${mm(h)}`).toBeGreaterThan(0);
      expect(falls(x, h), `${mm(x)} out, at ${mm(h)}`).toBeLessThan(0.0033);
    }
    // Across it at the height of the wings the tip falls away as a ball does, and between it and
    // the wing, 10 to 11 mm out, the skin is hollow (a nose without that is one broad lump)
    const bend = (x: number) => faceFront(x - 0.002, y) - 2 * faceFront(x, y) + faceFront(x + 0.002, y);
    for (const x of [0, 0.002, 0.004, 0.006]) expect(bend(x)).toBeLessThan(-0.0003);
    expect(Math.max(bend(0.010), bend(0.011))).toBeGreaterThan(0.0001);
    // the bridge runs straight, or in a shallow hollow, from under the eyes to over the tip
    const a = faceFront(0, 0.090), b = faceFront(0, 0.068);
    for (let h = 0.070; h < 0.0895; h += 0.002) {
      const off = faceFront(0, h) - (b + ((a - b) * (h - 0.068)) / 0.022);
      expect(off, `at ${mm(h)}`).toBeLessThan(0.0003);
      expect(off, `at ${mm(h)}`).toBeGreaterThan(-0.0015);
    }
  });
  it('its bridge is broad and round, not a ridge', () => {
    // How far the skin lies behind the middle at these breadths. The shade on the side away from
    // the light is to begin 4 mm out and to be deepest at 8 to 12. (A bridge that falls
    // away by 3.5 mm at 5.4 is a ridge, on which the light stands as a ruled line.) Toward its root, which lies a
    // millimetre and a half deeper on her than on the sculpt, it is flatter: there it may fall away by 0.4 mm less at 8.5.
    for (const y of [0.078, 0.084, 0.090, 0.096]) for (const [x, from, to] of [[0.0027, 0, 0.0006], [0.0054, 0.0014, 0.0025], [0.0085, 0.0047, 0.0068]]) {
      const back = faceFront(0, y) - faceFront(x, y), flatter = y > 0.087 ? (0.0004 * x) / 0.0085 : 0;
      expect(back, `${mm(x)} out, at ${mm(y)}`).toBeGreaterThan(from - flatter);
      expect(back, `${mm(x)} out, at ${mm(y)}`).toBeLessThan(to);
    }
  });
  it('the nostrils are in it: small slits seen from the front, open below, deep', () => {
    // what is seen of one from the front, every tenth of a millimetre: 4.5 by 2 mm at 7.5, 56 wanted
    let n = 0, x0 = 1, x1 = 0, sx = 0, sy = 0;
    for (let x = 0; x < 0.018; x += 0.0001) for (let y = 0.048; y < 0.066; y += 0.0001) if (seen([x, y, 0.09], 0, 0)?.zone === ZONE.nostril) {
      n++; sx += x; sy += y; x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    }
    expect(Math.abs(sx / n - 0.0075), `${mm(sx / n)} mm out`).toBeLessThan(0.0008);
    expect(Math.abs(sy / n - 0.0560), `${mm(sy / n)} mm up`).toBeLessThan(0.0010);
    expect(x1 - x0).toBeGreaterThan(0.0040);
    expect(x1 - x0).toBeLessThan(0.0065);
    expect(n * 0.01, 'square millimetres').toBeGreaterThan(5);
    expect(n * 0.01, 'square millimetres').toBeLessThan(11);
    // its rim: between the septum and the wing, over the lip, under the tip
    for (const v of L.nostril) {
      const [x, y, z] = point(v);
      expect(x).toBeGreaterThan(0.0030);
      expect(x).toBeLessThan(0.0120);
      expect(y).toBeGreaterThan(FACE.subnasale[1] + 0.002);
      expect(y).toBeLessThan(FACE.tip[1] - 0.003);
      expect(z).toBeLessThan(FACE.tip[2] - 0.005);
    }
    // it is dark because it is deep: its end is 5 mm in, or more
    let deep = 0;
    for (let v = 0; v < H.n; v++) if (H.zone[v] === ZONE.nostril) deep = Math.max(deep, Math.min(...L.nostril.map((r) => far(point(r), point(v)))));
    expect(deep).toBeGreaterThan(0.005);
  });
  it('a soft groove runs from it down to the bow of the lip', () => {
    // (hollow from 2.5 mm on the one side to 2.5 mm on the other, on a lip that is round there without it: by 0.6 mm)
    for (const y of [0.044, 0.046, 0.048]) {
      const hollow = 2 * faceFront(0.0025, y) - 2 * faceFront(0, y);
      expect(hollow, `at ${mm(y)}`).toBeGreaterThan(0.0001);
      expect(hollow, `at ${mm(y)}`).toBeLessThan(0.0010);
    }
  });
  it('the red of the lips is on the mouth and nowhere else', () => {
    let red = 0;
    for (let v = 0; v < H.n; v++) if (H.zone[v] === ZONE.lip) {
      const [x, y, z] = point(v);
      red++;
      expect(x).toBeLessThan(FACE.mouthHalf + 0.001);
      expect(y).toBeGreaterThan(0.0226);
      expect(y).toBeLessThan(0.0425);
      expect(z).toBeGreaterThan(0.074);
    }
    expect(red).toBeGreaterThan(400);
    // Its edges, x to height, as measured on the pictures she is made after (scripts/head/face.py): the bow of the
    // upper lip 2 mm deep with its tops 5 mm from the middle, the lower lip full and round, 11 mm under the line
    // they meet on in the middle
    for (const [x, y] of [[0, 0.0399], [0.0055, 0.0420], [0.010, 0.0403], [0.015, 0.0380], [0.020, 0.0362]]) expect(Math.abs(along(L.lipUp, x)[1] - y), `upper, at ${mm(x)}`).toBeLessThan(0.0006);
    for (const [x, y] of [[0, 0.0231], [0.010, 0.0246], [0.015, 0.0276], [0.020, 0.0334]]) expect(Math.abs(along(L.lipDown, x)[1] - y), `lower, at ${mm(x)}`).toBeLessThan(0.0006);
    // where they meet: all but level, a mouth at rest: the corners 0.8 mm over the middle (1.9 on the sculpt, which smiled)
    for (const [x, y] of [[0, 0.0341], [0.005, 0.0345], [0.010, 0.0345], [0.015, 0.0342], [0.020, 0.0349]]) expect(Math.abs(along(L.meetUp, x)[1] - y), `where they meet, at ${mm(x)}`).toBeLessThan(0.0006);
  });
  it('the mouth is shut, from wherever one looks', () => {
    // the edges of the two lips lie on each other, a tenth of a millimetre apart, to the very corner
    const end = Math.min(...[L.meetUp, L.meetDown].map((r) => point(r[r.length - 1])[0]));
    expect(Math.abs(end - FACE.mouthHalf)).toBeLessThan(0.001);
    for (let x = 0; x <= end; x += 0.0005) expect(far(along(L.meetUp, x), along(L.meetDown, x)), `at ${mm(x)}`).toBeLessThan(0.0002);
    // Looking at that line from the front, from either side, from below or from above, one sees a
    // lip, or skin less than 2 mm behind it (a mouth a millimetre open lets the eye through to the back of the head)
    for (const [left, above] of [[0, 0], [35, 0], [-35, 0], [0, -30], [0, 30], [35, -30]]) for (let x = -0.021; x <= 0.021; x += 0.0005) for (let y = -0.0015; y <= 0.0015; y += 0.0001) {
      const p = along(L.meetUp, Math.abs(x)), s = seen([x, p[1] + y, p[2]], left, above);
      expect(s, `at ${mm(x)}, from ${left}, ${above}`).not.toBeNull();
      expect(s!.behind, `at ${mm(x)}, from ${left}, ${above}`).toBeLessThan(0.002);
    }
  });
  it('the chin is round: no crease runs down beside it from the corners of the mouth', () => {
    // how much the skin of the chin bends inward from side to side, 1/mm: next to nothing (at 0.03 and more a fold is seen on either side, as of an old face)
    const bend = (x: number, y: number) => (faceFront(x - 0.003, y) - 2 * faceFront(x, y) + faceFront(x + 0.003, y)) / 0.003 ** 2 / 1000;
    for (let y = 0.012; y < 0.023; y += 0.002) for (let x = 0; x < 0.0205; x += 0.001) expect(bend(x, y), `at ${mm(x)}, ${mm(y)}`).toBeLessThan(0.02);
    // Over that, under each corner of the mouth, lies the hollow every face has there (on her from 30 down to 23 mm
    // over the chin: the lower lip is fuller than the sculpt's, whose hollow ended at 25). It is a soft one: at 0.16
    // it stood as a kink at the end of the shade under the lip.
    for (let y = 0.024; y < 0.031; y += 0.002) for (let x = 0; x < 0.0245; x += 0.001) expect(bend(x, y), `at ${mm(x)}, ${mm(y)}`).toBeLessThan(0.12);
  });
  it('the cheeks are full below the cheekbones', () => {
    // How far back the skin goes there from 32 to 44 mm out, millimetres. (Where it is 9 and 11, the cheek
    // goes straight in from the bone to the jaw: from there on it lies in the shade, and the face looks bony.)
    const back = (y: number) => faceFront(0.032, y) - faceFront(0.044, y);
    expect(back(0.060), `${mm(back(0.060))} mm`).toBeLessThan(0.0074);
    expect(back(0.052), `${mm(back(0.052))} mm`).toBeLessThan(0.0093);
  });
  it('the ears lean: far out above, close to the head at the lobe, with a bowl', () => {
    const rim = (y: number) => { let out = 0; for (let v = 0; v < H.n; v++) { const [x, h, z] = point(v); if (Math.abs(h - y) < 0.0012 && z > -0.032 && z < 0.012) out = Math.max(out, x); } return out; };
    // seen from the front: 77 to 78 mm out a little over the eye, 68 at the lobe (one that is 74 out there hangs free, like a handle)
    expect(Math.abs(rim(0.108) - 0.0775), `${mm(rim(0.108))} mm`).toBeLessThan(0.0010);
    expect(Math.abs(rim(0.070) - 0.0685), `${mm(rim(0.070))} mm`).toBeLessThan(0.0012);
    // the bowl lies 9 mm deep below the fold behind it
    const side = (y: number, z: number) => -seen([0, y, z], 90, 0)!.behind;
    expect(side(0.090, -0.0203) - side(0.088, -0.0050)).toBeGreaterThan(0.0080);
  });
  it('the jaw has an edge: the cheek turns under there before the neck begins', () => {
    // How steeply the skin goes inward on the way down, degrees, before the ear by so much: at the edge of the jaw, over it, and under it on the neck.
    // (Where that is the same all the way down, the face goes over into the neck and has no end.)
    for (const z of [0.031, 0.024, 0.017]) {
      const side = (y: number) => -seen([0, y, z], 90, 0)!.behind, slope = (y: number) => (Math.atan2(side(y + 0.002) - side(y - 0.002), 0.004) * 180) / Math.PI;
      const edge = (0.032 - 0.6 * z) / 0.8;
      expect(slope(edge) - slope(edge + 0.014), `${mm(z)} before the ear`).toBeGreaterThan(12);
      expect(slope(edge) - slope(edge - 0.014), `${mm(z)} before the ear`).toBeGreaterThan(8);
      expect(slope(edge)).toBeLessThan(62);
    }
  });
});

describe('head: the mesh', () => {
  const m = headMesh();
  it('is whole: open only where it is cut off at the neck, in the mouth and behind the lids', () => {
    const count = new Map<number, number>();
    for (let t = 0; t < m.indices.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = m.indices[t + k], b = m.indices[t + (k + 1) % 3], e = Math.min(a, b) * m.n + Math.max(a, b);
      count.set(e, (count.get(e) ?? 0) + 1);
    }
    const hidden: number[] = [ZONE.mouth, ZONE.lidUp, ZONE.lidDown];
    for (const [e, n] of count) {
      expect(n).toBeLessThan(3);
      if (n === 2) continue;
      const ends = [Math.floor(e / m.n), e % m.n], neck = ends.every((v) => upNeck(m.pos[v * 3 + 1], m.pos[v * 3 + 2]) < NECK_JOIN[0]);
      expect(neck || ends.every((v) => hidden.includes(H.zone[m.of[v]])), `an open edge at ${ends.map((v) => [0, 1, 2].map((k) => mm(m.pos[v * 3 + k])).join(' '))}`).toBe(true);
    }
    // (the bones move all of it at every step: 27,000 points of the 77,000 of the skin)
    expect(m.n).toBeGreaterThan(20000);
    expect(m.n).toBeLessThan(30000);
  });
  it('is the same on both sides, point for point', () => {
    const image = new Map<number, number>();
    for (let v = 0; v < m.n; v++) if (m.pos[v * 3] < 0) image.set(m.of[v], v);
    for (let v = 0; v < m.n; v++) if (m.pos[v * 3] >= 0) {
      const w = m.pos[v * 3] === 0 ? v : image.get(m.of[v]);
      expect(w).toBeDefined();
      for (const a of [m.pos, m.nrm]) for (let k = 0; k < 3; k++) expect(a[w! * 3 + k] === (k === 0 ? -1 : 1) * a[v * 3 + k]).toBe(true);
      image.delete(m.of[v]);
    }
    expect(image.size).toBe(0);
  });
  it('the places told of the face are where the mesh has them', () => {
    let tip = 0;
    for (let v = 0; v < H.n; v++) if (H.pos[v * 3 + 2] > H.pos[tip * 3 + 2]) tip = v;
    expect(far(point(tip), FACE.tip)).toBeLessThan(0.0006);
    expect(Math.abs(faceFront(0, FACE.subnasale[1]) - FACE.subnasale[2])).toBeLessThan(0.0006);
    const rim = L.nostril.slice(1).map(point), middle = [0, 1, 2].map((k) => rim.reduce((s, p) => s + p[k], 0) / rim.length);
    expect(far(middle, FACE.nostril)).toBeLessThan(0.0006);
    expect(Math.abs(point(L.meetUp[0])[1] - FACE.mouthY)).toBeLessThan(0.0003);
    expect(Math.abs(point(L.meetUp[L.meetUp.length - 1])[1] - FACE.mouthCorner)).toBeLessThan(0.0003);
  });
  it('the distance to the head stands for it: to a millimetre, and to some millimetres on the ear', () => {
    // (it is told every 4 mm and evened out between, and the ear is a plain plate in it. Inside
    // the mouth, the nose and the lids it knows nothing of the skin, and nothing asks it there)
    const skin: number[] = [];
    let ear = 0, inward = 0, folded = 0;
    // (Outward of the corner of the eye the edges of the two lids lie on each other, and for 2 mm past where they
    // end the skin of the upper one still lies on that of the lower, a tenth of a millimetre from it, where the
    // sculpt's eye was open: a fold too fine for what is told every 4 mm, which knows one skin there. Which way
    // that skin faces is not asked in it.)
    const l = lidEdges(), end = [l.end, (l.up(l.end).y + l.down(l.end).y) / 2, (l.up(l.end).z + l.down(l.end).z) / 2];
    for (let v = 0; v < H.n; v++) {
      const [x, y, z] = point(v), k = H.zone[v];
      if ((k !== ZONE.skin && k !== ZONE.lip) || upNeck(y, z) < NECK_JOIN[0]) continue;
      if (x > 0.045 && far([x, y, z], FACE.ear) < 0.045) { ear = Math.max(ear, Math.abs(sdfHead(...at([x, y, z])))); continue; }
      const d = headDist(x, y, z), n = [0, 1, 2].map((c) => H.nrm[v * 3 + c] * 0.002);
      skin.push(Math.abs(d));
      if (k === ZONE.skin && headDist(x + n[0], y + n[1], z + n[2]) < d) { if (far([x, y, z], end) < 0.0025) folded++; else inward++; }
    }
    expect(folded).toBeLessThan(12);
    skin.sort((a, b) => a - b);
    expect(skin[Math.floor(skin.length * 0.99)]).toBeLessThan(0.0010);
    expect(skin[skin.length - 1]).toBeLessThan(0.0020);
    expect(ear).toBeLessThan(0.0050);
    expect(inward).toBe(0);
  });
});
