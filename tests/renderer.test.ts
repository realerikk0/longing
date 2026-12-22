import { HalfFloatType, UnsignedByteType } from 'three';
import { describe, expect, it } from 'vitest';
import { sceneOutput } from '../src/render/renderer';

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
