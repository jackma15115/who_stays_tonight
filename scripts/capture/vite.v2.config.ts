// A second dev server for the match checks: its own port and cache, its API on a local e2e server.
// Hot reload is off: a page under a long check keeps the code it was loaded with while files are edited (by anyone);
// the next page load gets the new code.
//   V2_API=8796 npx vite --config scripts/capture/vite.v2.config.ts
import { mergeConfig } from 'vite';
import path from 'node:path';
import base from '../../vite.config.ts';

const api = Number(process.env.V2_API) || 8796;
const port = Number(process.env.V2_PORT) || 5183;

export default mergeConfig(base, {
  cacheDir: path.resolve(__dirname, `../../node_modules/.vite-v2${port === 5183 ? '' : `-${port}`}`),
  server: {
    port,
    strictPort: true,
    host: '127.0.0.1',
    hmr: false,
    proxy: {
      '/api': { target: `http://127.0.0.1:${api}`, changeOrigin: true },
      '/ws': { target: `ws://127.0.0.1:${api}`, ws: true, changeOrigin: true },
    },
  },
});
