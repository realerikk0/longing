// What a browser does with the files of the built page: it keeps for good what cannot change (public/_headers). The
// page is built here as it is for publishing, only that nothing is written.

import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { beforeAll, describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
/** every file of the built page by its name, and what is in it */
const files = new Map<string, string>();
beforeAll(async () => {
  const { output } = (await build({ root, logLevel: 'error', build: { write: false } })) as unknown as { output: { fileName: string; code?: string; source?: string | Uint8Array }[] };
  for (const f of output) files.set(f.fileName, f.code ?? String(f.source));
  // (seconds, and more of them where all other tests run beside it)
}, 60_000);

describe('the page as it is handed out', () => {
  it('may be kept for good but for the files that change under the same name', () => {
    const rules: string[][] = [];
    for (const line of readFileSync(`${root}/public/_headers`, 'utf8').split('\n')) {
      if (/^\s*(#|$)/.test(line)) continue;
      if (/^\S/.test(line)) rules.push([line.trim()]);
      else rules.at(-1)!.push(line.trim());
    }
    expect(rules).toEqual([['/assets/*', 'Cache-Control: public, max-age=31536000, immutable']]);
    // so all that vite puts there has to be named after what is in it, and the page itself has to be elsewhere
    for (const name of files.keys()) if (name !== 'index.html') expect(name).toMatch(/^assets\/[\w.]+-[\w-]{8}\.\w+$/);
    // (and nothing is to be laid there by hand, but what is answered for a file that is not there)
    expect(readdirSync(`${root}/public/assets`)).toEqual(['404.html']);
  });
});
