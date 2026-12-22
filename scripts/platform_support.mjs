/**
 * What the test scripts in this folder need in order to run the same way on Windows, Linux and
 * macOS: temp paths from the OS, finding programs without a shell, esbuild through its package
 * entry, and a Python 3 that really runs.
 *
 * Nothing here goes through `which`, a `.bin` shim or a shell.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const IS_WINDOWS = process.platform === 'win32';
export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** A path in the temp directory of this OS (`/tmp` on Linux unless TMPDIR says otherwise). */
export function tmpPath(name) {
  return path.join(os.tmpdir(), name);
}

/** The file name of a program on this OS: `name.exe` on Windows, `name` elsewhere. */
export function exeName(name) {
  return IS_WINDOWS ? `${name}.exe` : name;
}

/** Every program called `name` on PATH, in PATH order. */
export function findAllOnPath(name) {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  // On Windows only real programs count: a .cmd or .bat wrapper needs a shell to run.
  const fileNames = IS_WINDOWS ? [`${name}.exe`, `${name}.com`] : [name];
  const found = [];
  for (const dir of dirs) {
    for (const fileName of fileNames) {
      const full = path.join(dir, fileName);
      try {
        if (fs.lstatSync(full).isDirectory()) continue;
        if (!IS_WINDOWS) fs.accessSync(full, fs.constants.X_OK);
        if (!found.includes(full)) found.push(full);
      } catch {
        /* not here */
      }
    }
  }
  return found;
}

/** The first program called `name` on PATH, or null. */
export function findOnPath(name) {
  return findAllOnPath(name)[0] ?? null;
}

// ---------------- esbuild ----------------

/** Places where older sandboxes kept their node_modules. Checked after the project's own. */
const LEGACY_MODULE_ROOTS = ['/app', '/opt/react-compiler'];

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

/** The entry of the esbuild package (`esbuild/bin/esbuild`), or a program on PATH, or null. */
export function findEsbuildEntry(projectRoot = PROJECT_ROOT) {
  const roots = [projectRoot, ...(IS_WINDOWS ? [] : LEGACY_MODULE_ROOTS)];
  for (const root of roots) {
    const entry = path.join(root, 'node_modules', 'esbuild', 'bin', 'esbuild');
    if (isFile(entry)) return entry;
  }
  try {
    const pkg = createRequire(import.meta.url).resolve('esbuild/package.json');
    const entry = path.join(path.dirname(pkg), 'bin', 'esbuild');
    if (isFile(entry)) return entry;
  } catch {
    /* not installed next to these scripts */
  }
  return findOnPath('esbuild');
}

/**
 * The entry of the esbuild package is a Node script, until the package's install step replaces
 * it by the native program (it does on Linux and macOS, never on Windows).
 */
function isNodeScript(file) {
  try {
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(80);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    const firstLine = buf.subarray(0, n).toString('latin1').split('\n')[0];
    return firstLine.startsWith('#!') && /\bnode\b/.test(firstLine);
  } catch {
    return false;
  }
}

/**
 * Runs esbuild with command-line arguments, the way `execFileSync(esbuild, args, options)` would.
 * Returns what execFileSync returns.
 */
export function runEsbuild(args, options = {}, projectRoot = PROJECT_ROOT) {
  const entry = findEsbuildEntry(projectRoot);
  if (!entry) throw new Error('esbuild not found (run npm install first)');
  if (isNodeScript(entry)) return execFileSync(process.execPath, [entry, ...args], options);
  return execFileSync(entry, args, options);
}

// ---------------- Python ----------------

let cachedPython = null;

/**
 * A Python 3 with sqlite3 that really runs here. The answer is checked by running it: on Windows
 * `python3` can be a store alias that starts nothing. Set PYTHON to choose one yourself.
 */
export function findPython() {
  if (cachedPython) return cachedPython;
  const names = IS_WINDOWS ? ['python', 'python3', 'py'] : ['python3', 'python'];
  const candidates = [];
  if (process.env.PYTHON) candidates.push(process.env.PYTHON);
  for (const name of names) candidates.push(...findAllOnPath(name));
  candidates.push(...names); // last: let the OS look the bare name up
  for (const cmd of candidates) {
    try {
      const res = spawnSync(cmd, ['-c', 'import sqlite3, sys; print(sys.version_info[0])'], {
        encoding: 'utf8',
        timeout: 20_000,
        windowsHide: true,
      });
      if (res.status === 0 && String(res.stdout).trim() === '3') {
        cachedPython = cmd;
        return cmd;
      }
    } catch {
      /* try the next one */
    }
  }
  throw new Error('Python 3 not found: install Python 3, or set PYTHON to the path of its program.');
}

// ---------------- Go ----------------

/** The Go compiler: GO_BIN, the places the test scripts always looked in, then PATH. */
export function findGo() {
  const candidates = [
    process.env.GO_BIN,
    path.join(os.homedir(), 'go-sdk', 'go', 'bin', exeName('go')),
    ...(IS_WINDOWS ? [] : ['/home/spark/go-sdk/go/bin/go', '/usr/local/go/bin/go']),
  ].filter(Boolean);
  for (const c of candidates) {
    if (isFile(c)) return c;
  }
  const onPath = findOnPath('go');
  if (onPath) return onPath;
  throw new Error('Go compiler not found: install Go, or set GO_BIN to the path of its program.');
}

/** Where the test scripts put the Go server they build. One place, so a later script can reuse it. */
export const GO_SERVER_BINARY = tmpPath(exeName('overtime-go-server'));

/** The environment of this process with `dir` in front of PATH (spelled `Path` on Windows). */
export function envWithPathFirst(dir) {
  const env = { ...process.env };
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
  env[key] = [dir, env[key] || ''].filter(Boolean).join(path.delimiter);
  return env;
}

/** Deletes a file if it is there. A file still held by a process that is just exiting is retried, then left. */
export function removeFileQuietly(file) {
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      fs.rmSync(file, { force: true });
      return;
    } catch {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 120);
    }
  }
}
