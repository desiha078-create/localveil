#!/usr/bin/env node
import { statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const entryPoint = resolve(packageRoot, 'src', 'server-entry.ts');
const outfile = resolve(packageRoot, 'dist', 'server.cjs');

try {
  await build({
    entryPoints: [entryPoint],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    sourcemap: false,
    minify: false,
    legalComments: 'none',
    logLevel: 'info',
  });
  const size = statSync(outfile).size;
  console.log(`LocalVeil desktop server bundle: ${outfile} (${size} bytes)`);
} catch (error) {
  console.error(
    `Failed to bundle LocalVeil desktop server: ${
      error instanceof Error ? error.message : String(error)
    }`,
  );
  process.exitCode = 1;
}
