// Holds the body to the figure it is meant to be: npm run check:figure
//
// 1. Anthropometry: every target of src/body/figure.ts within its tolerance, for each preset.
// 2. Silhouettes: the outlines measured from reference photographs (tests/refs, numbers only),
//    root mean square error at most 0.03 hip breadths per photograph.

import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

type Measure = typeof import('../src/dev/measure');

async function load(figure: string): Promise<Measure> {
  vi.resetModules();
  (globalThis as { __LONGING_FIGURE__?: string }).__LONGING_FIGURE__ = figure;
  return import('../src/dev/measure');
}

const mm = (x: number, unit: string) => (unit === 'm' ? `${(x * 1000).toFixed(1)} mm` : x.toFixed(3));

for (const preset of ['default', 'slim', 'mean', 'ideal']) {
  const dev = await load(preset);
  const m = dev.measureFigure();
  describe(`figure "${preset}": anthropometry`, () => {
    for (const r of m.rows) {
      it(`${r.label} (${r.key})`, () => {
        const msg = `${r.key}: ${mm(r.value, r.unit)}, target ${mm(r.target!, r.unit)}, off by ${(r.dev! * 100).toFixed(1)}% (allowed ±${(r.tol! * 100).toFixed(1)}%)`;
        expect(Math.abs(r.dev!), msg).toBeLessThanOrEqual(r.tol!);
      });
    }
    it('the waist is a waist: the trunk widens again above it', () => {
      expect(m.v.waistAtTop).toBe(0);
    });
    it('the thighs meet below the crotch and part again toward the knee', () => {
      // the default figure and the one it is drawn out from stand with the tops of the thighs all but touching; a slimmer one leaves more
      expect(m.v.thighGap).toBeLessThanOrEqual(preset === 'default' || preset === 'slim' ? 0.006 : 0.01);
      expect(m.v.kneeGap).toBeGreaterThan(0.008);
      expect(m.v.ankleGap).toBeGreaterThan(0.02);
    });
  });
}

// ---- silhouettes -------------------------------------------------------------
interface Ref {
  source: string;
  view: 'front' | 'back' | 'side';
  /** per unit of leg length (crotch to the slimmest point above the ankle) when true, else per hip breadth */
  perLeg?: boolean;
  leg?: { samples: number[][] };
  trunk?: { samples: number[][] };
  /**
   * Side views where neither the crotch nor the ankle shows: the leg's depth around the calf, each
   * sample how far below the deepest point of the calf (in calf depths, negative toward the knee)
   * and the depth there over the depth of the calf.
   */
  calf?: { samples: number[][] };
}

const dir = fileURLToPath(new URL('./refs/', import.meta.url));
const refs = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => ({ file: f, ref: JSON.parse(readFileSync(dir + f, 'utf8')) as Ref }));

// (the photographs are of the build the shape tables are drawn on, the preset `slim`: the default is drawn out from it)
describe('figure "slim": silhouettes against photographs', async () => {
  const dev = await load('slim');
  const m = dev.measureFigure();
  const hipB = m.v.hipBreadth, crotch = m.v.crotchH, legLen = crotch - m.v.legMinH;
  for (const { file, ref } of refs) {
    it(`${file} (${ref.view})`, () => {
      const unit = ref.perLeg ? legLen : hipB;
      const err: number[] = [];
      for (const [t, w] of ref.leg?.samples ?? []) {
        const s = dev.legSection(crotch - t * legLen, 96);
        err.push(((ref.view === 'side' ? s.depth : s.breadth) - w * unit) / hipB);
      }
      for (const [h, w] of ref.trunk?.samples ?? []) {
        const s = dev.bodySection(crotch + h * unit, 144);
        err.push(((ref.view === 'side' ? s.depth : s.breadth) - w * unit) / hipB);
      }
      if (ref.calf) {
        // the deepest stretch of a calf is flat: its place is the middle of where the depth is within 1.5 % of the most
        let deep = 0;
        const ys: number[] = [];
        for (let y = 0.2; y <= 0.4; y += 0.002) deep = Math.max(deep, dev.legSection(y, 96).depth);
        for (let y = 0.2; y <= 0.4; y += 0.002) if (dev.legSection(y, 96).depth >= 0.985 * deep) ys.push(y);
        const at = (ys[0] + ys[ys.length - 1]) / 2;
        for (const [off, w] of ref.calf.samples) err.push((dev.legSection(at - off * deep, 96).depth - w * deep) / hipB);
      }
      const rms = Math.sqrt(err.reduce((a, e) => a + e * e, 0) / err.length);
      const worst = err.reduce((a, e) => (Math.abs(e) > Math.abs(a) ? e : a), 0);
      console.log(`${file}: rms ${rms.toFixed(4)} hip breadths over ${err.length} samples, worst ${worst.toFixed(3)}`);
      expect(rms, `${file}: rms ${rms.toFixed(4)} hip breadths over ${err.length} samples, worst ${worst.toFixed(3)}`).toBeLessThanOrEqual(0.03);
    });
  }
});
