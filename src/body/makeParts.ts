// Hands the parts that take long to workers (prebuilt.ts says why).

import { KNOBS } from './figure';
import { PARTS, type PartName, done } from './prebuilt';

/**
 * Have the parts made by workers. What comes back is what to wait for some of them with: settled
 * when all of those are there, or are known not to come. (The page can go on with what needs the
 * quick ones while the last is still being made.)
 */
export function makeParts(): (...names: PartName[]) => Promise<void> {
  if (typeof Worker === 'undefined') return () => Promise.resolve();
  const left: PartName[] = [...PARTS];
  let crew = Math.min(PARTS.length, Math.max(2, (navigator.hardwareConcurrency || 4) - 1));
  // (the mesh of the hair's mass is made beside its locks where there are hands enough, though those have to be laid twice for that; where there are few, with them)
  const apart = crew > 4;
  const say = new Map<string, () => void>(), known = new Map(PARTS.map((name) => [name, new Promise<void>((ok) => { say.set(name, ok); })] as const));
  if (!apart) { left.splice(left.indexOf('hair.net'), 1); say.get('hair.net')!(); }
  const hand = () => {
    let w: Worker | null = null, at: PartName | undefined;
    // (what it was at does not come, and once nobody is left at work nothing else does)
    const end = () => { w?.terminate(); if (at) say.get(at)!(); if (--crew === 0) for (const ok of say.values()) ok(); };
    const next = () => { at = left.shift(); if (at) w!.postMessage({ name: at, knobs: KNOBS, apart }); else end(); };
    try { w = new Worker(new URL('./partWorker.ts', import.meta.url), { type: 'module' }); } catch { end(); return; }
    w.onmessage = (e: MessageEvent<{ name: PartName; part: unknown }>) => { done.set(e.data.name, e.data.part); say.get(e.data.name)!(); next(); };
    w.onerror = w.onmessageerror = end;
    next();
  };
  for (let n = crew; n > 0; n--) hand();
  return (...names) => Promise.all(names.map((name) => known.get(name))).then(() => undefined);
}
