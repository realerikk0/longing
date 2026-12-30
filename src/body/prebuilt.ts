// The meshes above the waist and the hair are worked out at the start, point by point, and that
// is seconds of work. It is shared out among workers (partWorker.ts) while the rest of the page
// sets itself up; where there are none, or one fails, a part is made where it is asked for.

/** what the workers have made so far (makeParts.ts puts it here) */
export const done = new Map<string, unknown>();

/** a part by its name: as a worker made it, or else made here and now */
export function made<T>(name: string, make: () => T): T {
  const p = done.get(name) as T | undefined;
  // (it is handed out once: whoever has it may write in it)
  if (p === undefined) return make();
  done.delete(name);
  return p;
}

/**
 * The parts that take long: the hair and the dress first, which take longest; then the skin, which the page waits
 * for first (the chest among the first five, which are begun at once: bare to the shoulders it takes longer than
 * it did under a top with a collar); the sash last, which takes no time.
 */
export const PARTS = ['hair', 'hair.net', 'top', 'under', 'skin.chest', 'skin.head', 'skin.hands', 'occluder', 'sash'] as const;
export type PartName = (typeof PARTS)[number];
