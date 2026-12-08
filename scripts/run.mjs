// Run a TypeScript module of this project in Node with Vite's resolution:
//   node scripts/run.mjs scripts/measure.ts [args...]
import { createServer } from 'vite';
import { resolve } from 'node:path';

const file = process.argv[2];
if (!file) {
  console.error('usage: node scripts/run.mjs <module.ts> [args...]');
  process.exit(2);
}
const server = await createServer({
  configFile: false,
  root: process.cwd(),
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: 'custom',
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
});
try {
  await server.ssrLoadModule(resolve(file));
} finally {
  await server.close();
}
