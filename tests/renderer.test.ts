import { readFileSync } from 'node:fs';
import { DirectionalLight, HalfFloatType, Scene, UnsignedByteType } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Stage, sceneOutput } from '../src/render/renderer';
import { Studio } from '../src/render/studio';

function context(extension: string | null, colour: number[], depth: number[], max = 4) {
  const gl = {
    RENDERBUFFER: 0x8d41, RGBA16F: 0x881a, DEPTH_COMPONENT24: 0x81a6,
    MAX_SAMPLES: 0x8d57, SAMPLES: 0x80a9,
    getExtension: (name: string) => name === extension ? {} : null,
    getParameter: (name: number) => name === gl.MAX_SAMPLES ? max : null,
    getInternalformatParameter(target: number, format: number, name: number) {
      if (!extension || target !== gl.RENDERBUFFER || name !== gl.SAMPLES) throw new Error('unsupported query');
      if (format === gl.RGBA16F) return new Int32Array(colour);
      if (format === gl.DEPTH_COMPONENT24) return new Int32Array(depth);
      throw new Error('unexpected attachment');
    },
  };
  return gl as unknown as WebGL2RenderingContext;
}

describe('scene colour and depth attachments', () => {
  it('composites in linear half float, including on half-float-only devices', () => {
    for (const ext of ['EXT_color_buffer_float', 'EXT_color_buffer_half_float']) {
      expect(sceneOutput(context(ext, [4, 2], [8, 4, 2], 8))).toEqual({ outputBufferType: HalfFloatType, antialias: true });
    }
  });

  it('uses the same sample count as the Three.js output target', () => {
    const ext = 'EXT_color_buffer_float';
    // The global sample limit can exceed the limit for either attachment.
    for (const gl of [context(ext, [], [4]), context(ext, [4], [2]), context(ext, [2], [2], 4)]) {
      expect(sceneOutput(gl)).toEqual({ outputBufferType: HalfFloatType, antialias: false });
    }
    expect(sceneOutput(context(ext, [2], [2], 2)).antialias).toBe(true);
  });

  it('keeps the direct output path if float colour attachments are unavailable', () => {
    expect(sceneOutput(context(null, [], []))).toEqual({ outputBufferType: UnsignedByteType, antialias: false });
  });
});

describe('the graphics card taken away and given back', () => {
  it('the light of the room is baked again from the moment there is one', () => {
    // (only what the studio asks of a stage: whatever comes after it in the start may still be waited for)
    const canvas = new EventTarget(), key = new DirectionalLight(), light = vi.spyOn(Studio.prototype, 'light').mockImplementation(() => {});
    key.shadow.camera.near = 0.5; key.shadow.camera.far = 7.5;
    new Studio({ canvas, key, scene: new Scene(), renderer: {} } as unknown as Stage);
    // (the first time it is baked with the other programs of the start: early.ts)
    expect(light).not.toHaveBeenCalled();
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(light).toHaveBeenCalledTimes(1);
    light.mockRestore();
  });
  it('nor is a window that changed during the start forgotten', () => {
    // (the page listens only once all its parts are there; main.ts cannot be loaded without a browser, so its words are looked at)
    const words = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
    expect(words.lastIndexOf('\nawait ')).toBeGreaterThan(0);
    expect(words.search(/\nstage\.resize\(\);/)).toBeGreaterThan(words.lastIndexOf('\nawait '));
  });
  it('no programs are asked for while it is gone', () => {
    let lost = true;
    const compile = vi.fn(), renderer = { getContext: () => ({ isContextLost: () => lost }), setRenderTarget() {}, compile };
    const prepare = () => Stage.prototype.prepare.call({ renderer, linear: false } as unknown as Stage);
    prepare();
    expect(compile).not.toHaveBeenCalled();
    lost = false;
    prepare();
    expect(compile).toHaveBeenCalledTimes(1);
  });
});
