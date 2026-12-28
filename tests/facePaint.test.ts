import { describe, expect, it } from 'vitest';
import { ZONE, headHalf, headMesh } from '../src/body/headModel';
import { hairline } from '../src/body/hairStrands';
import { HEAD, lidEdges } from '../src/body/headShape';
import type { Skinned } from '../src/body/upperBody';
import { EYE_COLOR } from '../src/render/eyeSkin';
import { isEdgeOn, paintFace } from '../src/render/facePaint';
import { EAR_OPENING, NOSTRIL_RIM, WING } from '../src/render/faceSkin';
import { upperRegions } from '../src/render/upperSkin';

// The shader draws the lips, the line they meet on and the hairline by how far each point of the
// mesh says it is from them, and what lies between two points it draws from both. So the two have
// to agree: along an edge of the mesh a distance cannot change by more than the edge is long.
// Where it does, the line is torn: the corners of the mouth run in zigzags, or the hairline ends
// in teeth where it is steep.
describe('what is painted on the face', () => {
  const m = headMesh(), { edge, face } = paintFace(m);
  /** how many edges of the mesh a distance changes along by more than their length (and a slack, mm), and by how much at the worst */
  const torn = (of: Float32Array, each: number, k: number, known: (d: number) => boolean, slack = 0.02) => {
    let n = 0, worst = 0, asked = 0;
    for (let t = 0; t < m.indices.length; t++) {
      const a = m.indices[t], b = m.indices[t % 3 === 2 ? t - 2 : t + 1], da = of[a * each + k], db = of[b * each + k];
      if (!known(da) || !known(db)) continue;
      const over = Math.abs(da - db) - 1000 * Math.hypot(m.pos[a * 3] - m.pos[b * 3], m.pos[a * 3 + 1] - m.pos[b * 3 + 1], m.pos[a * 3 + 2] - m.pos[b * 3 + 2]);
      asked++;
      if (over > slack) { n++; worst = Math.max(worst, over); }
    }
    expect(asked).toBeGreaterThan(5000);
    expect(n, `by up to ${worst.toFixed(2)} mm`).toBe(0);
  };

  it('the line the lips meet on is whole, out to the corners', () => torn(edge, 4, 1, (d) => d < 30));
  // (round the corner of the mouth, where the edges of the two lips end half a millimetre apart, a straight piece stands for it)
  it('so is the edge of the red', () => torn(edge, 4, 0, (d) => d > -30, 0.2));
  it('and the hairline, all the way round to the nape', () => torn(face, 3, 0, (d) => Math.abs(d) < 45));
  it('before the ear fine hair is painted lower down than the long hair grows, and over the forehead it is not', () => {
    // (the bangs end there: between the last of their hairs the skin of the temple shone out as pale specks)
    let temple = 0, forehead = 0;
    for (let v = 0; v < m.n; v++) {
      const [x, y, z] = [Math.abs(m.pos[v * 3]), m.pos[v * 3 + 1], m.pos[v * 3 + 2]], under = 1000 * (hairline(m.pos[v * 3], z) - y);
      if (under < 4 || under > 14) continue;
      if (x > 0.062 && z > 0.016 && z < 0.044) { expect(face[v * 3], `${x} ${y} ${z}`).toBeGreaterThan(0); temple++; }
      else if (x < 0.045 && z > 0.070) { expect(face[v * 3], `${x} ${y} ${z}`).toBeLessThan(-2); forehead++; }
    }
    expect(temple).toBeGreaterThan(20);
    expect(forehead).toBeGreaterThan(20);
  });
  // The bowl of the ear is dark because it is a bowl: the paint asks the mesh how deep a point lies
  // among what stands round it. So the lobe, the rim and the cheek before the ear stay skin.
  it('the bowl of the ear is dark, its lobe, its rim and the cheek before it are not', () => {
    /** the paint over a piece of the side of the head, from x outward; of what stands out there only the outermost 2 mm, if asked (what lies further in is the fold behind it, or its back) */
    const about = (x: number, y: number[], z: number[], within = Infinity) => {
      const at: number[][] = [];
      for (let v = 0; v < m.n; v++) if (m.pos[v * 3] > x && m.pos[v * 3 + 1] > y[0] && m.pos[v * 3 + 1] < y[1] && m.pos[v * 3 + 2] > z[0] && m.pos[v * 3 + 2] < z[1]) at.push([m.pos[v * 3], face[v * 3 + 1]]);
      const out = Math.max(...at.map((a) => a[0])), dark = at.filter((a) => a[0] > out - within).map((a) => a[1]);
      expect(dark.length).toBeGreaterThan(8);
      return { mean: dark.reduce((a, b) => a + b) / dark.length, most: Math.max(...dark) };
    };
    expect(about(0.0615, [0.080, 0.092], [-0.012, 0.000]).mean, 'bowl').toBeGreaterThan(0.5);
    expect(about(0.0550, [0.062, 0.073], [-0.012, 0.000], 0.002).most, 'lobe').toBeLessThan(0.1);
    expect(about(0.0550, [0.085, 0.105], [-0.030, -0.018], 0.002).most, 'rim').toBeLessThan(0.25);
    expect(about(0.0550, [0.070, 0.100], [0.012, 0.030]).most, 'cheek').toBeLessThan(0.1);
    // (its lower end is the part of it that shows under the hair)
    expect(about(0.0600, [0.0770, 0.0815], [-0.006, 0.002]).mean, 'down to its lower end').toBeGreaterThan(0.75);
    // it is darkest right behind the flap before its opening, and lighter toward the back, where it lies open
    expect(about(0.0615, [0.080, 0.089], [-0.005, 0.0015]).mean - about(0.0615, [0.080, 0.089], [-0.013, -0.008]).mean, 'inward').toBeGreaterThan(0.2);
    // the lobe throws a soft shade on the skin behind it, which is gone a centimetre further down
    expect(about(0.0540, [0.0575, 0.0625], [-0.014, -0.002]).mean, 'under the lobe').toBeGreaterThan(0.25);
    expect(about(0.0480, [0.044, 0.050], [-0.012, 0.006]).most, 'further down').toBeLessThan(0.05);
  });
  // Where the bowl of the ear shows under the hair the shader draws its dark from a line of its own on
  // (faceSkin.ts), for the points of the mesh are too far apart to do it softly. That line has to lie on
  // the edge the form has there, or one would see both of them.
  it('the drawn edge of the opening of the ear lies on that of the mesh, seen from beside her', () => {
    const inside = (z: number, y: number) => { const d = [EAR_OPENING.flap, EAR_OPENING.under].map((l) => (z - l.at[0]) * l.looks[0] + (y - l.at[1]) * l.looks[1]); return EAR_OPENING.round - Math.hypot(...d.map((v) => Math.max(EAR_OPENING.round - v, 0))); };
    /** the outermost skin in cells of half a millimetre: how far out it is (mm), and how dark it is painted */
    const cell = 0.5, W = 40, H = 32, z0 = -10, y0 = 73, out = new Float32Array(W * H), dark = new Float32Array(W * H), at = (v: number) => [m.pos[v * 3 + 2] * 1000, m.pos[v * 3 + 1] * 1000, m.pos[v * 3] * 1000, face[v * 3 + 1]];
    for (let t = 0; t < m.indices.length; t += 3) {
      const [a, b, c] = [at(m.indices[t]), at(m.indices[t + 1]), at(m.indices[t + 2])], twice = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.min(a[2], b[2], c[2]) < 50 || Math.max(a[1], b[1], c[1]) < y0 || Math.min(a[1], b[1], c[1]) > y0 + H * cell || Math.abs(twice) < 1e-9) continue;
      for (let o = 0; o < W * H; o++) {
        const z = z0 + ((o % W) + 0.5) * cell, y = y0 + (Math.floor(o / W) + 0.5) * cell;
        const u = ((b[1] - c[1]) * (z - c[0]) + (c[0] - b[0]) * (y - c[1])) / twice, v = ((c[1] - a[1]) * (z - c[0]) + (a[0] - c[0]) * (y - c[1])) / twice, w = 1 - u - v, x = u * a[2] + v * b[2] + w * c[2];
        if (u >= 0 && v >= 0 && w >= 0 && x > out[o]) { out[o] = x; dark[o] = u * a[3] + v * b[3] + w * c[3]; }
      }
    }
    // (the edge is where the skin drops by more than 1.2 mm into the dark, going back or up)
    const off: number[] = [];
    for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) for (const [di, dj] of [[-1, 0], [0, 1]]) {
      const z = z0 + (i + 0.5) * cell, y = y0 + (j + 0.5) * cell, o = j * W + i, q = o + dj * W + di;
      if (y > 75 && y < 86 && z > -5 && out[o] - out[q] > 1.2 && dark[q] > 0.3) off.push(Math.abs(inside(z + (di * cell) / 2, y + (dj * cell) / 2)));
    }
    expect(off.length).toBeGreaterThan(25);
    expect(off.reduce((a, b) => a + b) / off.length).toBeLessThan(0.45);
    expect(Math.max(...off)).toBeLessThan(1.0);
  });
  // The lower lid is seen right up to where it turns away from who stands beside her, and next to that stands the
  // side of the nose, which has none of its pink. So the pink has to go out before, over some millimetres of
  // the picture, or it ends in an upright edge there; and from before and from three quarters all of it is there.
  // The rim of the lid is another thing: it looks up, and is seen from the side as a line all along under the eye. Without
  // its pink that would be a pale one. So there the pink stays.
  // (How much is left at the lid's end goes with where its edge lies: 1.55 mm lower than on the sculpt, the band under
  // it is on skin that faces who stands beside her a little more, and a little under half of the pink is left from 75
  // degrees where two fifths were. It is as much 1 mm further, and no edge is seen in the pictures from 70, 80 and 90.
  // Only what lies under the edge is asked: the skin over the inner corner is as near to that line, and has no pink.)
  it('the pink of the lower lid goes out toward the side of the nose for who walks round to her side, and stays on its rim', () => {
    const { pos, nrm, n } = headHalf(), lids = lidEdges(), low = new Float32Array(n).fill(-9), step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (let v = 0; v < m.n; v++) low[m.of[v]] = edge[v * 4 + 3];
    /** how much of the pink the shader leaves where a stain is so far gone, so many millimetres under the edge of the lid */
    const leaves = new Function('smoothstep', 'edgeOn', 'lidLow', `return ${EYE_COLOR.match(/ left = ([^;]+);/)![1]};`) as (ss: typeof step, gone: number, low: number) => number;
    for (const [round, most] of [[0, 1], [30, 1], [44, 1], [75, 0.5], [80, 0.35], [90, 0.1], [100, 0.1]]) {
      const x = Math.sin((round * Math.PI) / 180), z = Math.cos((round * Math.PI) / 180);
      /** what is seen of the lid between so many millimetres and so many under its edge: how far to the side it lies in the picture (mm, toward the nose), and how much of the pink is left there */
      const seen = (from: number, to: number, under = false) => {
        const all: number[][] = [];
        for (let v = 0; v < n; v++) {
          if (low[v] < from || low[v] > to || pos[v * 3] < 0.017 || pos[v * 3] > 0.046 || pos[v * 3 + 1] > 0.103 || pos[v * 3 + 2] < 0.05) continue;
          if (under && pos[v * 3 + 1] > lids.down(Math.min(lids.to, Math.max(lids.from, pos[v * 3]))).y) continue;
          const faces = (nrm[v * 3] * x + nrm[v * 3 + 2] * z) / Math.max(Math.hypot(nrm[v * 3], nrm[v * 3 + 2]), 1e-4);
          if (faces > 0) all.push([(pos[v * 3 + 2] * x - pos[v * 3] * z) * 1000, leaves(step, isEdgeOn(x, faces), low[v])]);
        }
        expect(all.length).toBeGreaterThan(30);
        return all;
      };
      expect(Math.min(...seen(-0.6, 0.4).map((q) => q[1])), `the rim, from ${round} degrees`).toBeGreaterThan(0.85);
      // (by millimetres from its end in the picture, as far as it is seen: from behind her side that is 4 mm of it)
      const skin = seen(2, 5, true), end = Math.max(...skin.map((q) => q[0])), left: number[] = [];
      for (let far = 0; far < 5; far++) { const some = skin.filter((q) => end - q[0] >= far && end - q[0] < far + 1).map((q) => q[1]); if (!some.length) break; left.push(some.reduce((a, b) => a + b) / some.length); }
      expect(left.length).toBeGreaterThan(3);
      if (most === 1) { for (const l of left) expect(l, `from ${round} degrees`).toBe(1); continue; }
      expect(left[0], `at its end, from ${round} degrees`).toBeLessThan(most);
      for (let i = 1; i < left.length; i++) expect(Math.abs(left[i] - left[i - 1]), `${i} mm from its end, from ${round} degrees`).toBeLessThan(0.36);
    }
  });
  it('the rim of a nostril lies in the plane its dark is measured from', () => {
    const { pos, line } = headHalf(), R = NOSTRIL_RIM;
    for (const v of line.nostril) {
      const [x, y, z] = [0, 1, 2].map((k) => pos[v * 3 + k] * 1000);
      expect(Math.abs(y - R.y - R.outward * (x - R.x) - R.forward * Math.max(z - R.z, 0)), `${x} ${y} ${z}`).toBeLessThan(0.8);
    }
  });
  // What is seen of a nostril is the first few millimetres of its walls: they are dark from close behind
  // the rim on, and the rim itself is half as dark already, or it would stand round the dark as a pale line.
  it('the nostrils are dark from their rim in, and the skin beside them is not', () => {
    const { pos, zone, line } = headHalf(), rim = line.nostril.map((v) => v * 3), of = new Map(Array.from(m.of, (v, i) => [v, face[i * 3 + 1]]));
    const off = (v: number) => 1000 * Math.min(...rim.map((r) => Math.hypot(pos[r] - pos[v * 3], pos[r + 1] - pos[v * 3 + 1], pos[r + 2] - pos[v * 3 + 2])));
    let inside = 0, beside = 0;
    for (const [v, dark] of of) {
      const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
      if (zone[v] === ZONE.nostril) { if (off(v) > 2.6) { expect(dark, `${x} ${y} ${z}`).toBeGreaterThan(0.75); inside++; } }
      // (between the nostrils the shade under the nose lies on the skin)
      else if (x > 0.006 && x < 0.016 && z > 0.082 && y > 0.0535 && y < 0.062 && off(v) > 1.5) { expect(dark, `${x} ${y} ${z}`).toBeLessThan(0.2); beside++; }
    }
    expect(inside).toBeGreaterThan(20);
    expect(beside).toBeGreaterThan(20);
    const rims = line.nostril.map((v) => of.get(v)!);
    for (const dark of rims) { expect(dark).toBeGreaterThan(0.1); expect(dark).toBeLessThan(0.6); }
  });
  // The shader draws the crease behind the wing of the nose as a ring round the middle of the wing, some 7 mm
  // from it (WING in faceSkin.ts). It has to lie where the mesh has it, or there would be two edges to the wing.
  it('the wing of the nose ends 7 mm from its middle, all the way from behind it to over it', () => {
    const { pos, nrm, indices, zone } = headHalf(), near = new Map<number, Set<number>>(), join = (a: number, b: number) => { near.set(a, (near.get(a) ?? new Set()).add(b)); near.set(b, (near.get(b) ?? new Set()).add(a)); };
    for (let t = 0; t < indices.length; t += 3) if (pos[indices[t] * 3 + 2] > 0.075) for (let k = 0; k < 3; k++) join(indices[t + k], indices[t + ((k + 1) % 3)]);
    /** how hollow the skin is at a point: how far its neighbours stand over the plane it lies in, by the square of how far off they are (1/m) */
    const hollow = (v: number) => {
      const all = [...near.get(v)!].map((u) => { const d = [0, 1, 2].map((k) => pos[u * 3 + k] - pos[v * 3 + k]); return (2 * (d[0] * nrm[v * 3] + d[1] * nrm[v * 3 + 1] + d[2] * nrm[v * 3 + 2])) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2); });
      return all.reduce((a, b) => a + b) / all.length;
    };
    for (let a = 0; a <= 75; a += 15) {
      let most = 0, at = 0;
      for (const v of near.keys()) {
        const x = pos[v * 3], y = pos[v * 3 + 1] - WING.y / 1000, back = WING.z / 1000 - pos[v * 3 + 2], off = Math.hypot(y, back);
        if (zone[v] !== ZONE.skin || x < 0.006 || x > 0.024 || off < 0.0035 || off > 0.013 || Math.abs((Math.atan2(y, back) * 180) / Math.PI - a) > 7.5) continue;
        const h = hollow(v);
        if (h > most) { most = h; at = off; }
      }
      expect(Math.abs(at * 1000 - WING.dim), `${a} degrees up from straight behind it`).toBeLessThan(0.8);
      // (on the side of the light it is drawn a little closer in, on the wall of the crease that looks at the lamp)
      expect(at * 1000 - WING.lit, `${a} degrees up from straight behind it`).toBeGreaterThan(-0.1);
      expect(at * 1000 - WING.lit, `${a} degrees up from straight behind it`).toBeLessThan(1.5);
    }
  });
  // The skin round the mouth, along the jaw and down the neck is a little yellower than the rest of
  // the face. Where that stopped between the cheek and the neck, the angle of the jaw stood there as a
  // light patch, like powder that was not blended.
  it('the lower face is of one tone, from beside the mouth back to under the ear', () => {
    const rest = new Float32Array(m.n * 3);
    for (let v = 0; v < m.n; v++) rest.set(HEAD.at([m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]]), v * 3);
    const region = upperRegions({ n: m.n, rest, restN: m.nrm, arm: new Float32Array(m.n) } as unknown as Skinned);
    /** how yellow it is (the pallor, turned round), over 4 mm about a height and a depth */
    const tone = (y: number, z: number) => {
      const all: number[] = [];
      for (let v = 0; v < m.n; v++) if (m.pos[v * 3] > 0.02 && Math.hypot(m.pos[v * 3 + 1] - y, m.pos[v * 3 + 2] - z) < 0.004) all.push(-region[v * 4 + 1]);
      expect(all.length).toBeGreaterThan(2);
      return all.reduce((a, b) => a + b) / all.length;
    };
    for (const y of [0.025, 0.035]) for (let z = 0.010; z < 0.052; z += 0.010) {
      expect(tone(y, z), `at ${(y * 1000).toFixed(0)}, ${(z * 1000).toFixed(0)} mm`).toBeGreaterThan(0.25);
      expect(Math.abs(tone(y, z + 0.010) - tone(y, z)), `from ${(z * 1000).toFixed(0)} mm on, at ${(y * 1000).toFixed(0)}`).toBeLessThan(0.2);
    }
  });
});
