// The game's page served without reloads, for checks: the shared server on 5173 reloads whenever someone saves a file,
// which breaks a run in the middle. Reload the page to pick up what has changed since.
//   npx vite --config scripts/capture/vite.still.config.ts        -> http://localhost:5175
import path from 'node:path';
import { mergeConfig } from 'vite';
import base from '../../vite.config';

export default mergeConfig(base, {
  cacheDir: path.resolve(__dirname, '../../node_modules/.vite-still'),
  server: { port: 5175, strictPort: true, hmr: false },
});
