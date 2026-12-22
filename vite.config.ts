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

export default defineConfig({
  plugins: [saveShots()],
  server: { port: 5183, strictPort: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  // (the workers load what they build on only once they know which figure it is: src/body/partWorker.ts)
  worker: { format: 'es' },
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
