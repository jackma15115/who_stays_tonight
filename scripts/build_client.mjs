#!/usr/bin/env node
/**
 * Production Frontend Bundler for "Overtime Liars / 凌晨甩锅局"
 * Builds `client/` + `shared/` into `dist/client/` offline using esbuild.
 *
 * Outputs:
 *   - dist/client/index.html
 *   - dist/client/assets/app.js
 *   - dist/client/assets/app.css
 *   - dist/client/models/** (all 50 .glb 3D models)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const CLIENT_DIR = path.join(ROOT_DIR, 'client');
const SHARED_DIR = path.join(ROOT_DIR, 'shared');
const DIST_DIR = path.join(ROOT_DIR, 'dist', 'client');
const ASSETS_DIR = path.join(DIST_DIR, 'assets');

const require = createRequire(import.meta.url);

function loadEsbuild() {
  const candidates = [
    path.join(ROOT_DIR, 'node_modules', 'esbuild'),
    '/app/node_modules/esbuild',
    '/opt/react-compiler/node_modules/esbuild',
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return require(candidate);
    }
  }
  throw new Error(`Could not locate esbuild in any of: ${candidates.join(', ')}`);
}

function getNodePaths() {
  const candidates = [
    path.join(ROOT_DIR, 'node_modules'),
    '/opt/react-compiler/node_modules',
    '/app/node_modules',
  ];
  return candidates.filter((p) => fs.existsSync(p));
}

function resolveWithExtensions(targetBase) {
  if (fs.existsSync(targetBase) && fs.statSync(targetBase).isFile()) {
    return targetBase;
  }
  for (const ext of ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.json']) {
    const withExt = targetBase + ext;
    if (fs.existsSync(withExt) && fs.statSync(withExt).isFile()) {
      return withExt;
    }
  }
  if (fs.existsSync(targetBase) && fs.statSync(targetBase).isDirectory()) {
    for (const idx of ['index.ts', 'index.tsx', 'index.js', 'index.mjs']) {
      const idxPath = path.join(targetBase, idx);
      if (fs.existsSync(idxPath)) return idxPath;
    }
  }
  return null;
}

function copyDirRecursive(srcDir, destDir) {
  if (!fs.existsSync(srcDir)) return { files: 0, bytes: 0 };
  fs.mkdirSync(destDir, { recursive: true });
  let files = 0;
  let bytes = 0;

  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      const sub = copyDirRecursive(srcPath, destPath);
      files += sub.files;
      bytes += sub.bytes;
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
      files += 1;
      bytes += fs.statSync(destPath).size;
    }
  }
  return { files, bytes };
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function main() {
  const t0 = Date.now();
  const esbuild = loadEsbuild();
  const nodePaths = getNodePaths();
  const viteApiBase = process.env.VITE_API_BASE ?? '';
  const minify = process.argv.includes('--minify');

  // 1. Clean & prepare dist/client
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(ASSETS_DIR, { recursive: true });

  // Plugin to resolve @shared/* -> ./shared/* and bare packages across nodePaths
  const resolverPlugin = {
    name: 'overtime-liars-resolver',
    setup(build) {
      build.onResolve({ filter: /^@shared\// }, (args) => {
        const subPath = args.path.slice('@shared/'.length);
        const target = resolveWithExtensions(path.join(SHARED_DIR, subPath));
        if (!target) {
          return {
            errors: [{ text: `Cannot resolve ${args.path} inside ${SHARED_DIR}` }],
          };
        }
        return { path: target };
      });
    },
  };

  // 2. Bundle client/src/main.tsx -> dist/client/assets/app.js (+ app.css)
  const entryPoint = path.join(CLIENT_DIR, 'src', 'main.tsx');
  const outJs = path.join(ASSETS_DIR, 'app.js');
  const outCss = path.join(ASSETS_DIR, 'app.css');

  const result = await esbuild.build({
    entryPoints: [entryPoint],
    outfile: outJs,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: ['es2020'],
    jsx: 'automatic',
    minify,
    sourcemap: false,
    logLevel: 'warning',
    metafile: true,
    nodePaths,
    plugins: [resolverPlugin],
    define: {
      'process.env.NODE_ENV': '"production"',
      'import.meta.env.VITE_API_BASE': JSON.stringify(viteApiBase),
      'import.meta.env': JSON.stringify({
        VITE_API_BASE: viteApiBase,
        MODE: 'production',
        PROD: true,
        DEV: false,
      }),
    },
  });

  if (result.errors.length > 0) {
    console.error('esbuild reported errors:', result.errors);
    process.exit(1);
  }
  if (result.warnings.length > 0) {
    console.warn('esbuild reported warnings:', result.warnings);
  }

  // Ensure dist/client/assets/app.css exists (esbuild emits app.css from `import './styles.css'`)
  const srcStyles = path.join(CLIENT_DIR, 'src', 'styles.css');
  if (!fs.existsSync(outCss) && fs.existsSync(srcStyles)) {
    fs.copyFileSync(srcStyles, outCss);
  }

  // 3. Transform client/index.html -> dist/client/index.html
  const rawHtml = fs.readFileSync(path.join(CLIENT_DIR, 'index.html'), 'utf8');
  let prodHtml = rawHtml.replace(
    /<script\s+type=["']module["']\s+src=["']\/src\/main\.tsx["']\s*><\/script>/i,
    '<script type="module" src="/assets/app.js"></script>',
  );
  if (!prodHtml.includes('/assets/app.css')) {
    prodHtml = prodHtml.replace(
      /<\/head>/i,
      '  <link rel="stylesheet" href="/assets/app.css" />\n</head>',
    );
  }
  if (!prodHtml.includes('/assets/app.js')) {
    prodHtml = prodHtml.replace(
      /<\/body>/i,
      '  <script type="module" src="/assets/app.js"></script>\n</body>',
    );
  }
  const outHtml = path.join(DIST_DIR, 'index.html');
  fs.writeFileSync(outHtml, prodHtml, 'utf8');

  // 4. Copy client/public/* (including all 50 .glb files in client/public/models/) -> dist/client/
  const publicDir = path.join(CLIENT_DIR, 'public');
  const copied = copyDirRecursive(publicDir, DIST_DIR);

  const jsSize = fs.statSync(outJs).size;
  const cssSize = fs.existsSync(outCss) ? fs.statSync(outCss).size : 0;
  const htmlSize = fs.statSync(outHtml).size;
  const elapsedMs = Date.now() - t0;

  console.log('================================================================');
  console.log(`Overtime Liars Production Client Build Complete (${elapsedMs} ms)`);
  console.log('================================================================');
  console.log(`  HTML   : dist/client/index.html      (${formatBytes(htmlSize)})`);
  console.log(`  JS     : dist/client/assets/app.js   (${formatBytes(jsSize)})`);
  console.log(`  CSS    : dist/client/assets/app.css  (${formatBytes(cssSize)})`);
  console.log(`  Models : dist/client/models/**       (${copied.files} files, ${formatBytes(copied.bytes)})`);
  console.log(`  Errors : ${result.errors.length} | Warnings: ${result.warnings.length}`);
  console.log('================================================================');
}

main().catch((err) => {
  console.error('Frontend build failed:', err);
  process.exit(1);
});
