// What the player sees of their own arms (seat 0), set by set: one row a set, one cell a moment.
//   node pipeline/outfits/own_view.mjs out.jpg <set> [<set> ...] [--moments raise,play,phone,slam] [--cell 480x270] [--others vivian,keke,tony] [--zoom fov] [--hide name,name] (seat 0's meshes whose name or material holds one are not drawn) [--whole-skin] (seat 0 without its hidden skin)
//   [--old <folder> --ids a,b] (those characters' files from a backup of client/public/models/v2, for a picture before a change)
// A set is an id or id:outfit (usual clothes: the id alone). Moments: raise (cards held up, looking at them), play (the card pulled),
// phone (the phone up, looking at it), slam, lower; name@seconds for another time, name/yaw_pitch[_fov] for another look.
import fs from 'node:fs'; import path from 'node:path'; import sharp from 'sharp'; import { chromium } from 'playwright-core'; import { spawnSync } from 'node:child_process';
import { launchChrome } from '../../scripts/capture/chrome.mjs';
import { confirmDressed, seatDressed } from '../../scripts/capture/_worn.mjs';
const args = process.argv.slice(2); const opt = (n, f) => { const i = args.indexOf(`--${n}`); return i > 0 ? args[i + 1] : f; };
const out = args[0]; const sets = []; for (let i = 1; i < args.length; i++) { if (args[i].startsWith('--')) { i++; continue; } sets.push(args[i]); }
const moments = opt('moments', 'raise,play,phone,slam').split(','); const [W, H] = opt('cell', '480x270').split('x').map(Number); const others = opt('others', 'vivian,keke,tony').split(',');
const old = opt('old', ''), ids = opt('ids', '').split(',').filter(Boolean); const zoom = opt('zoom', '') ? Number(opt('zoom', '')) : null; const hide = opt('hide', '').split(',').filter(Boolean);
// when, and where the eyes are: [action, seconds after it, yaw, pitch]
const PLAN = { raise: ['raise', 2.2, 0, 0.5], play: ['play', 0.45, 0, 0.5], phone: ['phone', 2.0, -0.18, 0.62], slam: ['slam', 0.55, 0, 0.42], lower: ['lower', 1.5, 0, 0.5] };
if (spawnSync('powershell', ['-NoProfile', '-File', 'captures/wip/faces/dec22/slot.ps1']).status) throw new Error('no browser place');
const b = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] }); const cells = [];
try { for (const set of sets) {
  const [id, outfit] = set.split(':'); const rest = others.filter((x) => x !== id).slice(0, 3); const cast = [id, ...rest].join(','), worn = [outfit ?? null, null, null, null];
  const page = await (await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 })).newPage(); page.on('pageerror', (e) => console.log('pageerror', set, String(e)));
  if (old) for (const who of ids) await page.route(new RegExp(`/models/v2/${who}/`), (route) => {
    const file = path.join(old, who, decodeURIComponent(new URL(route.request().url()).pathname.split(`/models/v2/${who}/`)[1]));
    return fs.existsSync(file) ? route.fulfill({ body: fs.readFileSync(file), contentType: file.endsWith('.json') ? 'application/json' : 'application/octet-stream' }) : route.continue();
  });
  await seatDressed(page, worn, cast); await page.goto(`http://localhost:5175/?stage&nohud&cast=${cast}`); await page.waitForFunction(() => window.__stage?.frames() > 30, null, { timeout: 90000 }); await confirmDressed(page, worn);
  if (args.includes('--whole-skin')) await page.evaluate(() => { const c = window.__stage.puppets[0].character; for (const m of c.skinMeshes) m.geometry.setIndex(c.wholeSkin(m)); });
  for (const moment of moments) {
    const [name, when] = moment.split('@'); const [base, look] = name.split('/'); const [action, at, yaw, pitch] = PLAN[base];
    const [y, p, z] = look ? look.split('_').map(Number) : [yaw, pitch];
    await page.evaluate(([action, at, y, p, zoom]) => { const S = window.__stage; S.pause(false); S.look(y, p); S.zoom(zoom || null);
      if (action === 'play' || action === 'lower') { S.act(0, 'raise'); S.advance(2.2); } else { S.act(0, 'lower'); S.advance(1.6); }
      S.act(0, action); S.advance(at); S.pause(true); }, [action, when ? Number(when) : at, y, p, z || zoom || 0]);
    if (hide.length) await page.evaluate((hide) => window.__stage.puppets[0].character.root.traverse((o) => { if (o.isMesh) o.visible = !hide.some((h) => o.name.includes(h) || String(o.material?.name).includes(h)); }), hide);
    await page.waitForTimeout(350);
    cells.push(await sharp(await page.screenshot()).resize(W, H).composite([{ input: Buffer.from(`<svg width="${W}" height="18"><rect width="100%" height="18" fill="#000a"/><text x="4" y="13" font-family="Arial" font-size="12" fill="#fff">${set} ${moment}</text></svg>`), left: 0, top: 0 }]).toBuffer());
    await page.evaluate(() => { const S = window.__stage; S.pause(false); S.act(0, 'lower'); S.advance(1.6); });
  }
  await page.close();
} } finally { await b.close(); }
const cols = Number(opt('cols', moments.length)), rows = Math.ceil(cells.length / cols);
await sharp({ create: { width: cols * W, height: rows * H, channels: 3, background: '#000' } }).composite(cells.map((input, i) => ({ input, left: (i % cols) * W, top: Math.floor(i / cols) * H }))).jpeg({ quality: 90 }).toFile(out); console.log(out);
