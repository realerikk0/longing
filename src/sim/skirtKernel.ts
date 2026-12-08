// The skirt's inner loops in WebAssembly: skirtKernel.c, built into skirtKernelCode.ts by
// `npm run build:kernel`. Where there is no WebAssembly, or none with vectors, the skirt works
// itself out in script as before (openKernel() gives null).
import { KERNEL } from './skirtKernelCode';

interface Exports {
  memory: WebAssembly.Memory;
  __heap_base: WebAssembly.Global;
  setup(su: number, sv: number, pos: number, prev: number, vel: number, nrm: number, invM: number, nInc: number, cc: number, link: number, nextU: number, nextL: number, below2: number, restH: number, at: number): void;
  tune(restV: number, openH: number, kF: number, shearC: number, bendV: number, kOpen: number, kPress: number, gravity: number, airN: number, airT: number): void;
  advance(n: number, h: number, went: number): number;
  low(): number;
}

// The module is made ready before anything that uses it is run: a browser will not build one
// of this size on its main thread without being waited for.
let built: WebAssembly.Module | null = null;
let ready: WebAssembly.Instance | null = null;
try {
  const text = atob(KERNEL), code = new Uint8Array(text.length);
  for (let i = 0; i < code.length; i++) code[i] = text.charCodeAt(i);
  built = await WebAssembly.compile(code);
  ready = await WebAssembly.instantiate(built, {});
} catch {
  built = null;
  ready = null;
}

/** the arrays of a skirt that the kernel works on (they have been allotted in its memory: see f32() and the others) */
export interface KernelArrays {
  pos: Float32Array; prev: Float32Array; vel: Float32Array; nrm: Float32Array; invM: Float32Array; nInc: Uint8Array;
  cc: Int32Array; link: Uint8Array; nextU: Int32Array; nextL: Int32Array; below2: Int32Array; restH: Float32Array;
}

export class SkirtKernel {
  private x: Exports;
  private top: number;

  constructor(made: WebAssembly.Instance) {
    this.x = made.exports as unknown as Exports;
    this.top = this.x.__heap_base.value as number;
  }

  /** room in the kernel's memory, which does not grow: what is allotted in it stays where it is */
  private room(bytes: number): number {
    const at = (this.top + 15) & ~15;
    // (and room after it: a vector loaded from the last three floats of an array takes a fourth)
    this.top = at + bytes + 16;
    if (this.top > this.x.memory.buffer.byteLength) throw new Error('skirt kernel: more is asked of its memory than it has (PAGES in scripts/kernel.mjs)');
    return at;
  }
  f32(n: number): Float32Array { return new Float32Array(this.x.memory.buffer, this.room(n * 4), n); }
  i32(n: number): Int32Array { return new Int32Array(this.x.memory.buffer, this.room(n * 4), n); }
  u8(n: number): Uint8Array { return new Uint8Array(this.x.memory.buffer, this.room(n), n); }

  /** tell the kernel where the skirt's arrays are (su columns of particles, sv rows, room for cap of them) */
  setup(su: number, sv: number, cap: number, a: KernelArrays) {
    const mem = this.x.memory.buffer;
    const at = (v: { buffer: ArrayBufferLike; byteOffset: number }) => {
      if (v.buffer !== mem) throw new Error('skirt kernel: an array that is not in its memory');
      return v.byteOffset;
    };
    this.x.setup(su, sv, at(a.pos), at(a.prev), at(a.vel), at(a.nrm), at(a.invM), at(a.nInc), at(a.cc), at(a.link), at(a.nextU), at(a.nextL), at(a.below2), at(a.restH), this.room(cap * 16));
  }

  /** what the cloth is like: the fields and constants of the same names in skirt.ts */
  tune(restV: number, openH: number, kF: number, shearC: number, bendV: number, kOpen: number, kPress: number, gravity: number, airN: number, airT: number) {
    this.x.tune(restV, openH, kF, shearC, bendV, kOpen, kPress, gravity, airN, airT);
  }

  /**
   * A substep of the n particles there are, as long as h: Skirt.integrate() and Skirt.solve().
   * Returns how far the most strained thread was strained (0: none by more than a tenth).
   */
  advance(n: number, h: number, went: boolean): number {
    return this.x.advance(n, h, went ? 1 : 0);
  }

  /** the lowest any particle hung when it was last moved on (metres) */
  get low(): number {
    return this.x.low();
  }
}

/** a kernel for one skirt (each has its own, with its own memory), or null where there is none to be had */
export function openKernel(): SkirtKernel | null {
  if (!built) return null;
  let made = ready;
  ready = null;
  if (!made) {
    // (not the first skirt: one is set up on the spot, which a browser may refuse on its main thread)
    try { made = new WebAssembly.Instance(built, {}); } catch { return null; }
  }
  return new SkirtKernel(made);
}
