// The skirt's inner loops in WebAssembly: skirtKernel.c, built into skirtKernelCode.ts by
// `npm run build:kernel`. Where there is no WebAssembly, or none with vectors, the skirt works
// itself out in script as before (openKernel() gives null).
import { KERNEL } from './skirtKernelCode';

interface Exports {
  memory: WebAssembly.Memory;
  __heap_base: WebAssembly.Global;
  setup(su: number, sv: number, pos: number, prev: number, vel: number, nrm: number, invM: number, nInc: number, cc: number, link: number, nextU: number, nextL: number, below2: number, restH: number, at: number, loose: number): void;
  setupHand(rowP: number, weak: number, vc: number, candA: number, candB: number, candS: number, heldIds: number, heldOff: number, heldBy: number, listA: number, listB: number, listS: number, listN: number): void;
  tune(restV: number, openH: number, kF: number, shearC: number, bendV: number, kOpen: number, kPress: number, gravity: number, airN: number, airT: number, speedMost: number, ragMost: number): void;
  grip(count: number, x: number, y: number, z: number, strength: number): void;
  advance(n: number, h: number, went: number): number;
  advanceHeld(n: number, h: number, went: number, tears: number): number;
  low(): number;
  found(): number;
}

/** particles a hand can hold, as far as the kernel has room for them (it takes those within reach of a finger: some tens) */
const HELD_MOST = 1024;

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
  /** which particles are of a rag (cloth torn off) */
  loose: Uint8Array;
  cc: Int32Array; link: Uint8Array; nextU: Int32Array; nextL: Int32Array; below2: Int32Array; restH: Float32Array;
  // and for cloth in a hand, where threads may give: the row of a particle, whether a tear ends at
  // it, the cells it is a corner of; and the list of the threads about to give (as long as it is)
  rowP: Uint8Array; weak: Uint8Array; vc: Int32Array; candA: Int32Array; candB: Int32Array; candS: Float32Array;
}

export class SkirtKernel {
  private x: Exports;
  private top: number;
  // what the hand holds (see hold())
  private heldIds!: Int32Array;
  private heldOff!: Float32Array;
  private heldBy!: Float32Array;
  private nHeld = 0;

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
    // (cells(), in skirtKernel.c, takes these for granted)
    if (sv < 3 || su < 16) throw new Error('skirt kernel: too few rows or columns');
    this.x.setup(su, sv, at(a.pos), at(a.prev), at(a.vel), at(a.nrm), at(a.invM), at(a.nInc), at(a.cc), at(a.link), at(a.nextU), at(a.nextL), at(a.below2), at(a.restH), this.room(cap * 16), at(a.loose));
    this.heldIds = this.i32(HELD_MOST);
    this.heldOff = this.f32(HELD_MOST * 4);
    this.heldBy = this.f32(HELD_MOST);
    // (and the threads about to give, row by row of cells: as many to a row as the skirt's list is long)
    const most = a.candA.length, rows = sv - 1;
    this.x.setupHand(at(a.rowP), at(a.weak), at(a.vc), at(a.candA), at(a.candB), at(a.candS), this.heldIds.byteOffset, this.heldOff.byteOffset, this.heldBy.byteOffset,
      this.room(rows * most * 4), this.room(rows * most * 4), this.room(rows * most * 4), this.room(rows * 4));
  }

  /** what the cloth is like: the fields and constants of the same names in skirt.ts */
  tune(restV: number, openH: number, kF: number, shearC: number, bendV: number, kOpen: number, kPress: number, gravity: number, airN: number, airT: number, speedMost: number, ragMost: number) {
    this.x.tune(restV, openH, kF, shearC, bendV, kOpen, kPress, gravity, airN, airT, speedMost, ragMost);
  }

  /**
   * A substep of the n particles there are, as long as h: Skirt.integrate() and Skirt.solve().
   * Returns how far the most strained thread was strained (0: none by more than a tenth).
   */
  advance(n: number, h: number, went: boolean): number {
    return this.x.advance(n, h, went ? 1 : 0);
  }

  /**
   * What a hand has taken hold of: these particles, each where it was from the hand then (three
   * numbers to a particle), and how much of the way back there each is brought in a substep.
   * False: more than there is room for, and nothing is kept of them.
   */
  hold(ids: ArrayLike<number>, off: ArrayLike<number>, by: ArrayLike<number>): boolean {
    this.nHeld = 0;
    if (ids.length > HELD_MOST) return false;
    for (let k = 0; k < ids.length; k++) {
      this.heldIds[k] = ids[k];
      this.heldOff[k * 4] = off[k * 3]; this.heldOff[k * 4 + 1] = off[k * 3 + 1]; this.heldOff[k * 4 + 2] = off[k * 3 + 2]; this.heldOff[k * 4 + 3] = 0;
      this.heldBy[k] = by[k];
    }
    this.nHeld = ids.length;
    return true;
  }

  /**
   * The hand, for the step that follows: where it is and how hard the cloth is to tear
   * (Skirt.strength). `held`: it holds what hold() was last given; else nothing, and
   * advanceHeld() only works the cloth cell after cell.
   */
  grip(held: boolean, x: number, y: number, z: number, strength: number) {
    this.x.grip(held ? this.nHeld : 0, x, y, z, strength);
  }

  /**
   * A substep of cloth in a hand: Skirt.integrate(), Skirt.applyGrab() and Skirt.solveCells().
   * `tears`: threads may give in it, and those about to are put in the skirt's list (`found`
   * of them). Returns how far the most strained thread was strained, as advance() does.
   */
  advanceHeld(n: number, h: number, went: boolean, tears: boolean): number {
    return this.x.advanceHeld(n, h, went ? 1 : 0, tears ? 1 : 0);
  }

  /** how many threads the last advanceHeld() found about to give */
  get found(): number {
    return this.x.found();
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
