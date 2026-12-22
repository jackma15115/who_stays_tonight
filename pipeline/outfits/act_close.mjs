// The small acts seen closer: each act done by seats 1-3 (as scripts/capture/stage_acts.mjs does them), and at its
// middle a picture of the chosen seats' upper bodies from the player's eye, on one sheet.
//   node pipeline/outfits/act_close.mjs out.jpg <cast a,b:outfit,c,d> [--seats 1,2] [--acts sort_cards,...] [--span 0.75] [--cell 360] [--at spine_03] [--drop 0.12]
//   [--hide name,name] (meshes whose name holds one of these are not drawn) [--side 0.4] (the camera that far to the seat's right of the line from the player's eye)
//   act:<gesture> (act:slam, act:play) is a gesture of seats 1-3, pictured at 0.9 s (act:slam@0.6: at 0.6 s)
//   [--keep-uv x,y,w,h] of the chosen seats' outfit pieces only the triangles painted from that rectangle of the atlas
//   (pixels of 1024) are drawn, and no fur: to see a layer under another
import fs from 'node:fs'; import path from 'node:path'; import { chromium } from 'playwright-core'; import sharp from 'sharp'; import { spawnSync } from 'node:child_process';
import { launchChrome } from '../../scripts/capture/chrome.mjs';
import { confirmDressed, parseCast, seatDressed } from '../../scripts/capture/_worn.mjs';
const args = process.argv.slice(2); const opt = (n, f) => { const i = args.indexOf(`--${n}`); return i > 0 ? args[i + 1] : f; };
const out = args[0], { ids: cast, outfits } = parseCast(args[1]); const seats = opt('seats', '1,2').split(',').map(Number);
const ACTS = { look_cards: 1.6, sort_cards: 2.3, hover_card: 1.7, look_seat: 1.5, stare: 2.4, avert_gaze: 1.6, look_pile: 1.4, peek_neighbor: 1.9, look_phone: 1.6,
  phone_hover: 1.9, nod: 1.1, shake_head: 1.4, shrug: 1.4, smirk: 1.6, fidget: 2, wipe_brow: 2, gulp: 1.2, sip_drink: 2.3, lean_in: 2, lean_back: 2.2,
  tap_table: 1.4, sigh: 2.1, laugh: 1.4, slump: 2.6, celebrate: 1.5 };
const MOMENT = { nod: 0.2, shake_head: 0.14, tap_table: 0.16, celebrate: 0.3, gulp: 0.42, wipe_brow: 0.5, sip_drink: 0.5, shrug: 0.4 };
const acts = opt('acts', Object.keys(ACTS).join(',')).split(','); const hide = opt('hide', '').split(',').filter(Boolean), side = Number(opt('side', 0)); const keepUv = opt('keep-uv', '') ? opt('keep-uv', '').split(',').map((x) => Number(x) / 1024) : null; const span = Number(opt('span', 0.75)), cell = Number(opt('cell', 360)), at = opt('at', 'spine_03'), drop = Number(opt('drop', 0.12));
if (spawnSync('powershell', ['-NoProfile', '-File', 'captures/wip/faces/dec22/slot.ps1']).status) throw new Error('no browser place');
const b = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] }); const cells = [];
try {
  const page = await (await b.newContext({ viewport: { width: cell, height: cell }, deviceScaleFactor: 2 })).newPage(); page.on('pageerror', (e) => console.log('pageerror', String(e)));
  const old = opt('old', ''), oldIds = opt('ids', '').split(',').filter(Boolean);
  if (old) for (const who of oldIds) await page.route(new RegExp(`/models/v2/${who}/`), (route) => {
    const file = path.join(old, who, decodeURIComponent(new URL(route.request().url()).pathname.split(`/models/v2/${who}/`)[1]));
    return fs.existsSync(file) ? route.fulfill({ body: fs.readFileSync(file), contentType: file.endsWith('.json') ? 'application/json' : 'application/octet-stream' }) : route.continue();
  });
  await seatDressed(page, outfits, cast); await page.goto(`http://localhost:5175/?stage&nohud&cast=${cast}`); await page.waitForFunction(() => window.__stage?.frames() > 30, null, { timeout: 90000 }); await confirmDressed(page, outfits);
  await page.evaluate(([hide, keepUv, seats]) => { const S = window.__stage; S.look(0, 0.1); for (let s = 0; s < 4; s++) S.act(s, 'raise'); S.advance(2.4);
    if (hide.length) S.puppets.forEach((q) => q.character.root.traverse((o) => { if (o.isMesh && hide.some((h) => o.name.includes(h))) o.visible = false; }));
    if (keepUv) for (const seat of seats) S.puppets[seat].character.root.traverse((o) => {
      if (!o.isMesh || !String(o.material?.name).startsWith('outfit_')) return;  // the outfit's pieces, in one mesh a material
      if (/fur/.test(o.material.name)) { o.visible = false; return; }
      const g = o.geometry.clone(), uv = g.attributes.uv, index = g.index, [x, y, w, h] = keepUv, kept = [];
      const inside = (i) => { const u = uv.getX(i), v = uv.getY(i); return u >= x && u <= x + w && v >= y && v <= y + h; };
      for (let k = 0; k < index.count; k += 3) { const a = index.getX(k), b = index.getX(k + 1), c = index.getX(k + 2); if (inside(a) && inside(b) && inside(c)) kept.push(a, b, c); }
      g.setIndex(kept); o.geometry = g;
    }); }, [hide, keepUv, seats]);
  for (const name of acts) {
    const first = name.startsWith('act:') ? Number(name.split('@')[1] ?? 0.9) : ACTS[name] * (MOMENT[name] ?? 0.45);
    await page.evaluate(([name, first]) => { const S = window.__stage; S.pause(false); if (name.startsWith('act:')) [1, 2, 3].forEach((seat) => S.act(seat, name.slice(4).split('@')[0])); else [1, 2, 3].forEach((seat) => S.aside(seat, name, { intensity: 0.8, target: name === 'peek_neighbor' ? (seat === 2 ? 3 : 2) : 0 })); S.advance(first); S.pause(true); }, [name, first]);
    for (const seat of seats) {
      await page.evaluate(([seat, span, at, drop, side]) => { const S = window.__stage, c = S.puppets[seat].character, V = c.root.position.constructor; c.root.updateMatrixWorld(true);
        const mid = c.bone(at).getWorldPosition(new V()).add(new V(0, -drop, 0)), from = new V(...S.eye()); if (side) { const to = mid.clone().sub(from), right = new V().crossVectors(to, new V(0, 1, 0)).normalize(); from.add(right.multiplyScalar(-side * to.length())); } S.shot({ from: from.toArray(), at: mid.toArray(), fov: 2 * Math.atan(span / 2 / from.distanceTo(mid)) * 180 / Math.PI, light: 0 }); S.puppets[0].character.setHeadVisible(false); }, [seat, span, at, drop, side]);
      await page.waitForTimeout(250);
      cells.push(await sharp(await page.screenshot()).resize(cell, cell).composite([{ input: Buffer.from(`<svg width="${cell}" height="18"><rect width="100%" height="18" fill="#000a"/><text x="4" y="13" font-family="Arial" font-size="11" fill="#fff">${name} seat ${seat}${ACTS[name] === undefined && !name.startsWith('act:') ? ' ?' : ''}</text></svg>`), left: 0, top: 0 }]).toBuffer());
    }
    await page.evaluate(([left]) => { const S = window.__stage; S.shot(null); S.pause(false); S.advance(left); }, [name.startsWith('act:') ? 2.6 : ACTS[name] - first + 0.8]);
  }
} finally { await b.close(); }
const cols = Math.min(8, Math.max(seats.length * 3, 6)), rows = Math.ceil(cells.length / cols);
await sharp({ create: { width: cols * cell, height: rows * cell, channels: 3, background: '#000' } }).composite(cells.map((input, i) => ({ input, left: (i % cols) * cell, top: Math.floor(i / cols) * cell }))).jpeg({ quality: 90 }).toFile(out); console.log(out);
