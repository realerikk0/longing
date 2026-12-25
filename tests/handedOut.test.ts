// What a browser does with the built page on a slow line: it has the script of the workers on its way along with the
// page's own (vite.config.ts), and keeps for good what cannot change (public/_headers). The page is built here as it is
// for publishing, only that nothing is written.

import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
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
  it('starts the first of its workers before its own script has come', () => {
    const html = files.get('index.html')!, main = /<script type="module"[^>]* src="\/([^"]+)"/.exec(html)!;
    const inline = [...html.matchAll(/<script>([^<]*)<\/script>/g)];
    expect(inline).toHaveLength(1);
    // (nothing is painted before a script that is not a module has run: there is to be none that has to come first)
    expect(html.match(/<script\b/g)).toHaveLength(2);
    // (what the page waits for itself is asked for first)
    for (const own of html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)=/g)) expect(own.index).toBeLessThan(inline[0].index);
    interface Hand { at: string; says: unknown; onerror?: () => void }
    const start = (Worker?: unknown) => { const page: { __LONGING_WORKER__?: Hand | null } = {}; runInNewContext(inline[0][1], Object.assign(page, { Worker, location: { search: '?figure=ideal' } })); return page; };
    const page = start(class { constructor(public at: string, public says: unknown) {} }), first = page.__LONGING_WORKER__!;
    // it runs what the others will, and is told the same (tests/parts.test.ts): only so do they have the file from each other
    const run = [...files.get(main[1])!.matchAll(/new Worker\(new URL\(["'`]([^"'`]+)["'`]/g)].map((m) => m[1]);
    expect(run).toEqual([first.at]);
    expect({ ...(first.says as object) }).toEqual({ type: 'module', name: '?figure=ideal' });
    // one that fails is not to be found there: the page would wait for it
    first.onerror!();
    expect(page.__LONGING_WORKER__).toBe(null);
    expect(start(class { constructor() { throw new Error('no workers here'); } }).__LONGING_WORKER__).toBeUndefined();
    expect(start().__LONGING_WORKER__).toBeUndefined();
    // it needs no other file: that would be asked for only once it runs
    const code = files.get(first.at.slice(1))!;
    expect(code.length).toBeGreaterThan(1e5);
    expect(code).not.toMatch(/\bimport\s*[({*"'`\w]|\bfrom\s*["'`]|importScripts/);
    // nor is it asked for in any other way (Safari would take that for another file, and load it again for the workers)
    expect(html.split(first.at)).toHaveLength(2);
  });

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
