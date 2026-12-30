// Makes parts of the figure away from the page (prebuilt.ts). Figure and hair are chosen by the address
// of the page, which a worker does not have: it is given that as its name (makeParts.ts, figure.ts).
//
// All a worker needs is loaded with this file, and built into one. The page has it on its way before
// its own script has come (vite.config.ts): another file would only be asked for once this one runs.

import { MAKE } from './parts';
import type { PartName } from './prebuilt';

/** the buffers of all arrays in what is handed over: they are moved, not copied */
function buffers(v: unknown, out: Set<ArrayBuffer> = new Set()): Set<ArrayBuffer> {
  if (ArrayBuffer.isView(v)) out.add(v.buffer as ArrayBuffer);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) buffers(x, out);
  return out;
}

const page = self as unknown as { postMessage(m: unknown, t?: Transferable[]): void };
self.onmessage = (e: MessageEvent<{ name: PartName; apart: boolean } | null>) => {
  // (asked for no part it says that it is there, and so has all it needs)
  if (!e.data) { page.postMessage(null); return; }
  const { name, apart } = e.data, part = MAKE[name](apart);
  page.postMessage({ name, part }, [...buffers(part)]);
};
