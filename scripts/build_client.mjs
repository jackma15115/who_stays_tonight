#!/usr/bin/env node
/**
 * Builds the page (`client/` and `shared/`) into `dist/client/`: the same as `npx vite build --config vite.config.ts`,
 * under the name that the README, the browser tests and the deploy script call.
 *
 *   node scripts/build_client.mjs [--minify]
 *
 * VITE_API_BASE in the environment is the address of the API when it is not the page's own. The output is always minified;
 * `--minify` is still allowed.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT_DIR, 'dist', 'client');

const vite = path.join(ROOT_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
if (!fs.existsSync(vite)) {
  console.error('vite is not installed: run npm install first.');
  process.exit(1);
}
const { status } = spawnSync(process.execPath, [vite, 'build', '--config', path.join(ROOT_DIR, 'vite.config.ts'), '--outDir', OUT_DIR, '--emptyOutDir'], { cwd: ROOT_DIR, stdio: 'inherit' });
if (status !== 0) process.exit(status ?? 1);

const files = fs.readdirSync(OUT_DIR, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
const bytes = files.reduce((sum, entry) => sum + fs.statSync(path.join(entry.parentPath, entry.name)).size, 0);
console.log(`dist/client: ${files.length} files, ${(bytes / 1e6).toFixed(1)} MB`);
