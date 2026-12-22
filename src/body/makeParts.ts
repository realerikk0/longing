// Hands the parts that take long to workers (prebuilt.ts says why).

import { KNOBS } from './figure';
import { PARTS, type PartName, done } from './prebuilt';

/** have the parts made by workers: settled when all of them are there, or are known not to come */
export function makeParts(): Promise<void> {
  if (typeof Worker === 'undefined') return Promise.resolve();
  const left: PartName[] = [...PARTS], crew = Math.min(PARTS.length, Math.max(2, (navigator.hardwareConcurrency || 4) - 1));
  const hand = () => new Promise<void>((over) => {
    let w: Worker;
    try { w = new Worker(new URL('./partWorker.ts', import.meta.url), { type: 'module' }); } catch { over(); return; }
    const end = () => { w.terminate(); over(); };
    const next = () => { const name = left.shift(); if (name) w.postMessage({ name, knobs: KNOBS }); else end(); };
    w.onmessage = (e: MessageEvent<{ name: string; part: unknown }>) => { done.set(e.data.name, e.data.part); next(); };
    w.onerror = w.onmessageerror = end;
    next();
  });
  return Promise.all(Array.from({ length: crew }, hand)).then(() => undefined);
}
