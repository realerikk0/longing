import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { cutHeight, headSplatCut, headSplatMatrix, loadHeadSplatConfig, type HeadSplatConfig } from '../src/render/headSplat';
import { FACE } from '../src/body/headShape';

// The head as a file of splats (render/headSplat.ts): what can be said of it without a
// browser. How a file lies on the head, where it is cut off under the chin, and that nothing
// is loaded where no file is named.

describe('a head of splats', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('a file in a frame of its own is brought to the head\'s', () => {
    // a file with y down and z backward, a tenth of a metre to its unit, its origin between the eyes and the ears
    const o = [0, 0.11, 0.02], k = 0.1;
    const config: HeadSplatConfig = { url: 'x.ply', scale: k, rotation: [180, 0, 0], position: [o[0], o[1], o[2]] };
    const m = headSplatMatrix(config);
    for (const p of [FACE.eye, [-FACE.eye[0], FACE.eye[1], FACE.eye[2]], [0, 0, 0.06], [0.07, 0.1, -0.01]]) {
      const inFile = new THREE.Vector3((p[0] - o[0]) / k, -(p[1] - o[1]) / k, -(p[2] - o[2]) / k);
      const back = inFile.applyMatrix4(m);
      expect(back.distanceTo(new THREE.Vector3(p[0], p[1], p[2]))).toBeLessThan(1e-6);
    }
    // turned and scaled, never mirrored: its left stays its left
    expect(m.determinant()).toBeGreaterThan(0);
    // nothing said: the file is taken to be in the head's frame already
    expect(headSplatMatrix({ url: 'x.ply' }).equals(new THREE.Matrix4())).toBe(true);
  });

  it('the skin of the neck goes up into where the splats are whole', () => {
    const configs: HeadSplatConfig[] = [
      { url: 'x.ply' },
      { url: 'x.ply', cut: { y: -0.04, slope: -0.3, soft: 0.02 } },
      { url: 'x.ply', cut: { y: -0.01, soft: 0 } },
    ];
    for (const c of configs) {
      const cut = headSplatCut(c);
      // whole from half the fade above the cut
      const whole = cut.y + cut.soft / 2;
      expect(cut.skin).toBeGreaterThan(whole + 0.003);
      expect(cut.skin).toBeLessThan(whole + 0.02);
    }
    // where it is said, it is as said
    expect(headSplatCut({ url: 'x.ply', skin: 0.01 }).skin).toBe(0.01);
    // under the chin unless said otherwise: the face is not cut into
    expect(headSplatCut({ url: 'x.ply' }).y).toBeLessThan(0);
    // a cut that falls toward the back is lower at the nape than under the chin
    const c = headSplatCut(configs[1]);
    expect(cutHeight(c.y, c.slope, -0.09)).toBeLessThan(cutHeight(c.y, c.slope, 0.06) - 0.03);
    expect(cutHeight(c.y, c.slope, 0)).toBe(c.y);
  });

  it('where no file is named, none is asked for', async () => {
    const answer = (body: unknown, ok = true) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, json: async () => body })));
    answer({ url: null });
    expect(await loadHeadSplatConfig()).toBeNull();
    answer({});
    expect(await loadHeadSplatConfig()).toBeNull();
    answer({ url: '' });
    expect(await loadHeadSplatConfig()).toBeNull();
    answer({ url: 'head.spz' }, false);
    expect(await loadHeadSplatConfig()).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    expect(await loadHeadSplatConfig()).toBeNull();
    answer({ url: 'head.spz', scale: 0.25 });
    expect(await loadHeadSplatConfig()).toEqual({ url: 'head.spz', scale: 0.25 });
  });

  it('this repository names no file: the head made by rule is what it shows', () => {
    const c = JSON.parse(readFileSync(new URL('../public/head-splat.json', import.meta.url), 'utf8'));
    expect(c.url).toBeNull();
  });
});
