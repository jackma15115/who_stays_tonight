// The table from the player's seat at one moment of an act, as the game shows it: node pipeline/outfits/table_look.mjs out.jpg <cast a,b:outfit,c,d>
//   [--act look_cards] [--at 0.45] (share of the act's length) [--look 0,0.1] (yaw, pitch) [--zoom 48] (fov) [--size 1366x768]
//   [--old <folder> --ids a,b] the files of those characters from <folder>/<id>/... (a backup of client/public/models/v2), for a picture before a change
import fs from 'node:fs'; import path from 'node:path'; import { chromium } from 'playwright-core'; import { spawnSync } from 'node:child_process';
import { launchChrome } from '../../scripts/capture/chrome.mjs';
import { confirmDressed, parseCast, seatDressed } from '../../scripts/capture/_worn.mjs';
const args = process.argv.slice(2); const opt = (n, f) => { const i = args.indexOf(`--${n}`); return i > 0 ? args[i + 1] : f; };
const out = args[0], { ids: cast, outfits } = parseCast(args[1]); const act = opt('act', 'look_cards'), at = Number(opt('at', 0.45)), [yaw, pitch] = opt('look', '0,0.1').split(',').map(Number);
const zoom = opt('zoom', ''), [W, H] = opt('size', '1366x768').split('x').map(Number), old = opt('old', ''), ids = opt('ids', '').split(',').filter(Boolean);
const LEN = { look_cards: 1.6, sort_cards: 2.3, stare: 2.4, look_pile: 1.4, nod: 1.1, sigh: 2.1, look_phone: 1.6, lean_in: 2, laugh: 1.4, slump: 2.6 };
if (spawnSync('powershell', ['-NoProfile', '-File', 'captures/wip/faces/dec22/slot.ps1']).status) throw new Error('no browser place');
const b = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
try {
  const page = await b.newPage({ viewport: { width: W, height: H } }); page.on('pageerror', (e) => console.log('pageerror', String(e)));
  if (old) for (const id of ids) await page.route(new RegExp(`/models/v2/${id}/`), (route) => {
    const file = path.join(old, id, decodeURIComponent(new URL(route.request().url()).pathname.split(`/models/v2/${id}/`)[1]));
    return fs.existsSync(file) ? route.fulfill({ body: fs.readFileSync(file), contentType: file.endsWith('.json') ? 'application/json' : 'application/octet-stream' }) : route.continue();
  });
  await seatDressed(page, outfits, cast); await page.goto(`http://localhost:5175/?stage&nohud&cast=${cast}`); await page.waitForFunction(() => window.__stage?.frames() > 30, null, { timeout: 90000 }); await confirmDressed(page, outfits);
  await page.evaluate(([act, first, yaw, pitch, zoom]) => { const S = window.__stage; S.look(yaw, pitch); if (zoom) S.zoom(zoom); for (let s = 0; s < 4; s++) S.act(s, 'raise'); S.advance(2.4);
    if (act !== 'rest') [1, 2, 3].forEach((seat) => S.aside(seat, act, { intensity: 0.8, target: 0 })); S.advance(first); S.pause(true); }, [act, (LEN[act] ?? 2) * at, yaw, pitch, zoom ? Number(zoom) : null]);
  await page.waitForTimeout(400); await page.screenshot({ path: out, type: out.endsWith('.png') ? 'png' : 'jpeg', ...(out.endsWith('.png') ? {} : { quality: 90 }) }); console.log(out);
} finally { await b.close(); }
