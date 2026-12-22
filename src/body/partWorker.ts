// Makes parts of the figure away from the page (prebuilt.ts). The figure is chosen by the address
// of the page, which a worker does not have: it is told, before anything that is built on it loads.

import type { Knobs } from './figure';
import type { PartName } from './prebuilt';

/** the buffers of all arrays in what is handed over: they are moved, not copied */
function buffers(v: unknown, out: Set<ArrayBuffer> = new Set()): Set<ArrayBuffer> {
  if (ArrayBuffer.isView(v)) out.add(v.buffer as ArrayBuffer);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) buffers(x, out);
  return out;
}

self.onmessage = async (e: MessageEvent<{ name: PartName; knobs: Knobs }>) => {
  (globalThis as { __LONGING_FIGURE__?: Knobs }).__LONGING_FIGURE__ = e.data.knobs;
  const { MAKE } = await import('./parts');
  const part = MAKE[e.data.name]();
  (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage({ name: e.data.name, part }, [...buffers(part)]);
};
