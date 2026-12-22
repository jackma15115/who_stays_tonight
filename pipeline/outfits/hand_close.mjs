// Hands at the middle of the small acts, close: node pipeline/outfits/hand_close.mjs out.jpg <cast> [--seats 1,2] [--acts sip_drink,...] [--sides r,l] [--far 0.32] [--fov 28] [--cell 300]
// each act done by seats 1-3 as scripts/capture/stage_acts.mjs does them (act:<gesture> for a gesture such as act:play, at 0.9 s); the camera on the line from the hand to the player's eye.
import { chromium } from 'playwright-core'; import sharp from 'sharp'; import { spawnSync } from 'node:child_process';
import { launchChrome } from '../../scripts/capture/chrome.mjs';
import { confirmDressed, parseCast, seatDressed } from '../../scripts/capture/_worn.mjs';
const args = process.argv.slice(2); const opt = (n, f) => { const i = args.indexOf(`--${n}`); return i > 0 ? args[i + 1] : f; };
const out = args[0], { ids: cast, outfits } = parseCast(args[1]); const seats = opt('seats', '1,2').split(',').map(Number), sides = opt('sides', 'r,l').split(',');
const ACTS = { look_cards: 1.6, sort_cards: 2.3, hover_card: 1.7, look_seat: 1.5, stare: 2.4, avert_gaze: 1.6, look_pile: 1.4, peek_neighbor: 1.9, look_phone: 1.6,
  phone_hover: 1.9, nod: 1.1, shake_head: 1.4, shrug: 1.4, smirk: 1.6, fidget: 2, wipe_brow: 2, gulp: 1.2, sip_drink: 2.3, lean_in: 2, lean_back: 2.2,
  tap_table: 1.4, sigh: 2.1, laugh: 1.4, slump: 2.6, celebrate: 1.5 };
const MOMENT = { nod: 0.2, shake_head: 0.14, tap_table: 0.16, celebrate: 0.3, gulp: 0.42, wipe_brow: 0.5, sip_drink: 0.5, shrug: 0.4 };
const acts = opt('acts', 'sip_drink').split(','); const far = Number(opt('far', 0.32)), fov = Number(opt('fov', 28)), cell = Number(opt('cell', 300));
if (spawnSync('powershell', ['-NoProfile', '-File', 'captures/wip/faces/dec22/slot.ps1']).status) throw new Error('no browser place');
const b = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] }); const cells = [];
try {
  const page = await (await b.newContext({ viewport: { width: cell, height: cell }, deviceScaleFactor: 2 })).newPage(); page.on('pageerror', (e) => console.log('pageerror', String(e)));
  await seatDressed(page, outfits, cast); await page.goto(`http://localhost:5175/?stage&nohud&cast=${cast}`); await page.waitForFunction(() => window.__stage?.frames() > 30, null, { timeout: 90000 }); await confirmDressed(page, outfits);
  await page.evaluate(() => { const S = window.__stage; S.look(0, 0.1); for (let s = 0; s < 4; s++) S.act(s, 'raise'); S.advance(2.4); });
  for (const name of acts) {
    const first = name.startsWith('act:') ? 0.9 : (ACTS[name] ?? 2) * (MOMENT[name] ?? 0.45);
    await page.evaluate(([name, first]) => { const S = window.__stage; S.pause(false); if (name.startsWith('act:')) [1, 2, 3].forEach((seat) => S.act(seat, name.slice(4))); else if (name !== 'rest') [1, 2, 3].forEach((seat) => S.aside(seat, name, { intensity: 0.8, target: name === 'peek_neighbor' ? (seat === 2 ? 3 : 2) : 0 })); S.advance(first); S.pause(true); }, [name, first]);
    for (const seat of seats) for (const side of sides) {
      await page.evaluate(([seat, side, far, fov]) => { const S = window.__stage, c = S.puppets[seat].character, V = c.root.position.constructor; c.root.updateMatrixWorld(true);
        const hand = c.bone(`hand_${side}`).getWorldPosition(new V()).lerp(c.bone(`lowerarm_${side}`).getWorldPosition(new V()), 0.25), eye = new V(...S.eye()), from = hand.clone().add(eye.sub(hand).normalize().multiplyScalar(far));
        S.shot({ from: from.toArray(), at: hand.toArray(), fov, light: 0.25 }); S.puppets[0].character.setHeadVisible(false); }, [seat, side, far, fov]);
      await page.waitForTimeout(250);
      cells.push(await sharp(await page.screenshot()).resize(cell, cell).composite([{ input: Buffer.from(`<svg width="${cell}" height="18"><rect width="100%" height="18" fill="#000a"/><text x="4" y="13" font-family="Arial" font-size="11" fill="#fff">${name} seat ${seat} ${side}</text></svg>`), left: 0, top: 0 }]).toBuffer());
    }
    await page.evaluate(([left]) => { const S = window.__stage; S.shot(null); S.pause(false); S.advance(left); }, [(ACTS[name] ?? 2) - first + 0.8]);
  }
} finally { await b.close(); }
const cols = Math.min(8, seats.length * sides.length * Math.max(1, Math.floor(8 / (seats.length * sides.length)))), rows = Math.ceil(cells.length / cols);
await sharp({ create: { width: cols * cell, height: rows * cell, channels: 3, background: '#000' } }).composite(cells.map((input, i) => ({ input, left: (i % cols) * cell, top: Math.floor(i / cols) * cell }))).jpeg({ quality: 90 }).toFile(out); console.log(out);
