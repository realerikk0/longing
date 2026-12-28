// Makes parts of the figure away from the page (prebuilt.ts). The figure and the hairstyle are chosen
// by the address of the page, which a worker does not have: it is told, before anything that is built
// on them loads. (So a worker keeps the hairstyle it was first told of: for another, another worker.)

import type { Knobs } from './figure';
import type { PartName } from './prebuilt';

/** the buffers of all arrays in what is handed over: they are moved, not copied */
function buffers(v: unknown, out: Set<ArrayBuffer> = new Set()): Set<ArrayBuffer> {
  if (ArrayBuffer.isView(v)) out.add(v.buffer as ArrayBuffer);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) buffers(x, out);
  return out;
}

const page = self as unknown as { postMessage(m: unknown, t?: Transferable[]): void };
self.onmessage = (e: MessageEvent<{ name: PartName; knobs: Knobs; apart: boolean; hair: string }>) => {
  const g = globalThis as { __LONGING_FIGURE__?: Knobs; __LONGING_HAIR__?: string };
  g.__LONGING_FIGURE__ = e.data.knobs;
  g.__LONGING_HAIR__ ??= e.data.hair;
  import('./parts').then(({ MAKE }) => {
    page.postMessage(null);
    const part = MAKE[e.data.name](e.data.apart);
    page.postMessage({ name: e.data.name, part }, [...buffers(part)]);
    // (the page hears of an error in a worker, but not of a promise there that comes to nothing: it would wait for ever)
  }).catch((why) => { setTimeout(() => { throw why; }); });
};
