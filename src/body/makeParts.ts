// Hands the parts that take long to workers (prebuilt.ts says why).

import { KNOBS } from './figure';
import { pickHairdo } from './hairdos';
import { PARTS, type PartName, done } from './prebuilt';

/** What to wait for some of the parts with: settled when all of those are there, or are known not to come. */
export interface Parts {
  (...names: PartName[]): Promise<void>;
  /** settled when the workers are at work (or after so long that the page had better go on): not one of them starts, nor loads what it needs, while the page is busy */
  begun: Promise<unknown>;
}

/**
 * Have the parts made by workers. (The page can go on with what needs the quick ones while the
 * last is still being made.)
 */
export function makeParts(): Parts {
  if (typeof Worker === 'undefined') return Object.assign(() => Promise.resolve(), { begun: Promise.resolve() });
  const left: PartName[] = [...PARTS];
  // (the longest part takes as long as five need for all of them: more would only take time from the page and from the driver, which has the shaders to compile)
  let crew = Math.min(5, Math.max(2, (navigator.hardwareConcurrency || 4) - 1));
  // (the mesh of the hair's mass is made beside its locks where there are hands enough, though those have to be laid twice for that; where there are few, with them)
  const apart = crew > 4;
  const say = new Map<string, () => void>(), known = new Map(PARTS.map((name) => [name, new Promise<void>((ok) => { say.set(name, ok); })] as const));
  if (!apart) { left.splice(left.indexOf('hair.net'), 1); say.get('hair.net')!(); }
  const hand = (begins: () => void) => {
    let w: Worker | null = null, at: PartName | undefined;
    // (what it was at does not come, and once nobody is left at work nothing else does)
    const end = () => { w?.terminate(); begins(); if (at) say.get(at)!(); if (--crew === 0) for (const ok of say.values()) ok(); };
    const next = () => { at = left.shift(); if (at) w!.postMessage({ name: at, knobs: KNOBS, apart, hair: pickHairdo() }); else end(); };
    try { w = new Worker(new URL('./partWorker.ts', import.meta.url), { type: 'module' }); } catch { end(); return; }
    w.onmessage = (e: MessageEvent<{ name: PartName; part: unknown } | null>) => {
      // (before a part it lets the page know that it has all it needs)
      if (!e.data) { begins(); return; }
      done.set(e.data.name, e.data.part); say.get(e.data.name)!(); next();
    };
    w.onerror = w.onmessageerror = end;
    next();
  };
  const all = Promise.all(Array.from({ length: crew }, () => new Promise<void>(hand)));
  return Object.assign((...names: PartName[]) => Promise.all(names.map((name) => known.get(name))).then(() => undefined), { begun: Promise.race([all, new Promise((ok) => { setTimeout(ok, 200); })]) });
}

/**
 * The hair of another hairstyle, with the mesh of its mass: made by a worker of its own, while the
 * page goes on showing the one she wears. Nothing where there are no workers, or this one fails:
 * then it is made where it is wanted.
 */
export function makeHairdo(hair: string): Promise<unknown> {
  if (typeof Worker === 'undefined') return Promise.resolve(undefined);
  return new Promise((ok) => {
    let w: Worker;
    try { w = new Worker(new URL('./partWorker.ts', import.meta.url), { type: 'module' }); } catch { ok(undefined); return; }
    const end = (part?: unknown) => { w.terminate(); ok(part); };
    w.onmessage = (e: MessageEvent<{ part: unknown } | null>) => { if (e.data) end(e.data.part); };
    w.onerror = w.onmessageerror = () => end();
    w.postMessage({ name: 'hair', knobs: KNOBS, apart: false, hair });
  });
}
