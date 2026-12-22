import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { missing } from './pipeline/fonts/characters.mjs';

/**
 * `client/public` goes into the build without the `trial_*` folders: work pieces that lie beside the finished models while
 * outfits are made, and that no player loads. Then it is checked that every file a model's notes (`manifest.json`,
 * `outfit.json`) name is really there, and said when the sources use a character that our font has not.
 */
function publicFiles(): Plugin {
  let from = '';
  let to = '';
  return {
    name: 'public-files',
    apply: 'build',
    config: () => ({ build: { copyPublicDir: false } }),
    configResolved(config) {
      from = config.publicDir;
      to = path.resolve(config.root, config.build.outDir);
    },
    writeBundle() {
      fs.cpSync(from, to, { recursive: true, filter: (file) => !path.basename(file).startsWith('trial_') });
      const absent: string[] = [];
      const look = (value: unknown, folder: string, notes: string): void => {
        if (typeof value === 'string') {
          if (/\.(glb|webp|png|jpg|bin|json)$/.test(value) && !fs.existsSync(path.join(folder, value))) absent.push(`${notes} names ${value}`);
        } else if (value && typeof value === 'object') Object.values(value).forEach((inner) => look(inner, folder, notes));
      };
      const models = path.join(to, 'models');
      for (const file of fs.readdirSync(models, { recursive: true, encoding: 'utf8' })) {
        if (!/(^|[\\/])(manifest|outfit)\.json$/.test(file)) continue;
        const notes = path.join(models, file);
        look(JSON.parse(fs.readFileSync(notes, 'utf8')), path.dirname(notes), file);
      }
      if (absent.length) this.error(`files are missing in the build:\n  ${absent.join('\n  ')}`);
      const letters = missing();
      if (letters.length) this.warn(`the font has not: ${letters.map(([letter, file]) => `${letter} (${file})`).join(', ')}. Run pipeline/fonts/cut.py`);
    },
  };
}

export default defineConfig({
  root: path.resolve(__dirname, 'client'),
  plugins: [react(), publicFiles()],
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'shared'),
    },
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8787', changeOrigin: true },
      '/ws': { target: 'ws://127.0.0.1:8787', ws: true, changeOrigin: true },
    },
  },
  build: {
    outDir: path.resolve(__dirname, 'dist/client'),
    emptyOutDir: true,
  },
});
