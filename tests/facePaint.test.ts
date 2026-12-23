import { describe, expect, it } from 'vitest';
import { headMesh } from '../src/body/headModel';
import { HEAD } from '../src/body/headShape';
import type { Skinned } from '../src/body/upperBody';
import { paintFace } from '../src/render/facePaint';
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
    // it is darkest right behind the flap before its opening, and lighter toward the back, where it lies open
    expect(about(0.0615, [0.080, 0.089], [-0.005, 0.0015]).mean - about(0.0615, [0.080, 0.089], [-0.013, -0.008]).mean, 'inward').toBeGreaterThan(0.2);
    // the lobe throws a soft shade on the skin behind it, which is gone a centimetre further down
    expect(about(0.0540, [0.0575, 0.0625], [-0.014, -0.002]).mean, 'under the lobe').toBeGreaterThan(0.25);
    expect(about(0.0480, [0.044, 0.050], [-0.012, 0.006]).most, 'further down').toBeLessThan(0.05);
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
