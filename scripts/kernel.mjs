// Build the skirt's inner loops (src/sim/skirtKernel.c) into WebAssembly, and that into
// src/sim/skirtKernelCode.ts for the script to carry along:
//
//   npm run build:kernel
//
// Needs clang with the wasm32 target and LLVM's linker (wasm-ld) on the path; CLANG=... names
// another clang. What it writes is kept in the repository, so nothing else needs them.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** the module's memory, all there will be of it (the skirt's arrays are allotted in it and stay where they are) */
const PAGES = 48;

const src = resolve('src/sim/skirtKernel.c'), out = resolve('src/sim/skirtKernelCode.ts');
const clang = process.env.CLANG ?? 'clang';
const dir = mkdtempSync(join(tmpdir(), 'longing-kernel-'));
try {
  const wasm = join(dir, 'skirtKernel.wasm');
  execFileSync(clang, [
    '--target=wasm32', '-O3', '-msimd128',
    // (no library under it: nothing may be turned into a call of one)
    '-nostdlib', '-ffreestanding', '-fno-builtin',
    '-Wall', '-Wextra', '-Werror',
    '-Wl,--no-entry', '-Wl,--strip-all', '-Wl,--export=__heap_base',
    `-Wl,--initial-memory=${PAGES * 65536}`, `-Wl,--max-memory=${PAGES * 65536}`,
    '-o', wasm, src,
  ], { stdio: 'inherit' });
  const code = readFileSync(wasm);
  if (!WebAssembly.validate(code)) throw new Error('what was built is not a module that runs here');
  const sum = createHash('sha256').update(readFileSync(src)).digest('hex');
  const b64 = code.toString('base64'), lines = [];
  for (let i = 0; i < b64.length; i += 100) lines.push(`  '${b64.slice(i, i + 100)}'`);
  const version = execFileSync(clang, ['--version']).toString().split('\n')[0];
  writeFileSync(out, [
    '// Built from skirtKernel.c by `npm run build:kernel` (scripts/kernel.mjs): not to be edited.',
    `// ${version}; ${code.length} bytes.`,
    '',
    '/** what skirtKernel.c was when this was built from it (sha256): tests/kernel.test.ts holds the two together */',
    `export const KERNEL_FROM = '${sum}';`,
    '',
    '/** the module, base64 */',
    'export const KERNEL =',
    lines.join(' +\n') + ';',
    '',
  ].join('\n'));
  console.log(`${out}: ${code.length} bytes of WebAssembly (${version})`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
