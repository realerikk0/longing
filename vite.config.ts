/// <reference types="vitest/config" />
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * Dev server only: lets the page save the pictures of __lab.shots() into docs/shots.
 * Only PNGs with a plain name, only from this page (a custom header keeps other sites out).
 */
function saveShots(): Plugin {
  return {
    name: 'longing-save-shots',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__shot', (req, res) => {
        const name = new URL(req.url ?? '', 'http://localhost').searchParams.get('name') ?? '';
        if (req.method !== 'POST' || req.headers['x-longing'] !== 'shot' || !/^[a-z0-9][a-z0-9._-]{0,60}\.png$/.test(name)) {
          res.statusCode = 400;
          res.end('bad request');
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        req.on('data', (c: Buffer) => {
          size += c.length;
          if (size > 32e6) req.destroy();
          else chunks.push(c);
        });
        req.on('end', () => {
          const dir = resolve(server.config.root, 'docs/shots');
          mkdirSync(dir, { recursive: true });
          writeFileSync(resolve(dir, name), Buffer.concat(chunks));
          res.end('saved');
        });
      });
    },
  };
}

/**
 * The built page starts the first of its workers (src/body/partWorker.ts) before its own script has come, and
 * src/body/makeParts.ts goes on with that one and starts the others. So what they run is on its way along with the
 * page's own script, and not only once that has come and runs: on a slow line that is a trip to the server and back.
 * The others ask for the same file, and share what is on its way or in the browser's cache. The page's own scripts
 * stand before it and are the more urgent ones to a browser: they come first.
 *
 * (A <link> that has the file loaded ahead would not do. To Safari what a worker asks for is another thing than what
 * the page has asked for: it would load the file a second time, and the workers would have it no sooner.)
 */
function firstWorker(): { worker: Plugin; page: Plugin } {
  let files: string[] = [];
  return {
    worker: {
      name: 'longing-worker-files',
      generateBundle(_, bundle) { files = Object.keys(bundle); },
    },
    page: {
      name: 'longing-first-worker',
      apply: 'build',
      transformIndexHtml: {
        order: 'post',
        handler() {
          if (files.length !== 1) this.error(`What the workers run has to be one file, for the page to have it on its way. It has been built into: ${files.join(', ') || 'none'}.`);
          // (one that has failed by the time makeParts.ts looks for it is not to be waited for)
          return [{ tag: 'script', children: `try{(__LONGING_WORKER__=new Worker("/${files[0]}",{type:"module",name:location.search})).onerror=()=>{__LONGING_WORKER__=null}}catch{}`, injectTo: 'head' }];
        },
      },
    },
  };
}
const first = firstWorker();

export default defineConfig({
  plugins: [saveShots(), first.page],
  server: { port: 5183, strictPort: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  worker: { format: 'es', plugins: () => [first.worker] },
  test: {
    // Only the tests of this tree. Other checkouts of the project may lie below it (git worktrees
    // under .claude/worktrees and .worktrees), each with tests of its own, and those are not ours
    // to run.
    include: ['tests/**/*.test.ts'],
    // The tests work cloth out step by step and some take seconds on a fast machine: the five
    // seconds a test is given otherwise are too few on a slower one (the long ones ask for more).
    testTimeout: 60_000,
  },
});
