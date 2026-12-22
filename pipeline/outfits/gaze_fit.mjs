// The faces worker's gazerig (captures/wip/faces/dec22) with a fit tried on in the page, before a build: node pipeline/outfits/gaze_fit.mjs out.jpg <id[:outfit]>... [--cell 300] [--kinds half,full]
//   [--fit "slot:s,tilt,mx,my,mz"] s = metres per geometry unit of that part's web file; tilt degrees (positive lowers
//   the front), move in metres x left, y back, z up (as the build's fit key). Several --fit may be given.
import { chromium } from 'playwright-core'; import sharp from 'sharp'; import { spawnSync } from 'node:child_process';
import { launchChrome } from '../../scripts/capture/chrome.mjs';
import { confirmDressed, seatDressed } from '../../scripts/capture/_worn.mjs';
const args = process.argv.slice(2); const opt = (n, f) => { const i = args.indexOf(`--${n}`); return i > 0 ? args[i + 1] : f; };
const fits = []; args.forEach((a, i) => { if (a === '--fit') { const [slot, rest] = args[i + 1].split(':'); const [s, tilt, mx, my, mz, sz] = rest.split(',').map(Number); fits.push({ slot, s, tilt, mx, my, mz, sz: sz || 1 }); } });
const cell = Number(opt('cell', 300)); const kinds = opt('kinds', 'half,full,left,right').split(','); const out = args[0];
const who = []; for (let i = 1; i < args.length; i++) { if (args[i].startsWith('--')) { i++; continue; } who.push(args[i]); }
if (spawnSync('powershell', ['-NoProfile', '-File', 'captures/wip/faces/dec22/slot.ps1']).status) throw new Error('no browser place');
const b = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] }); const cells = [];
try { for (const w of who) {
  const [id, outfit] = w.split(':'), page = await (await b.newContext({ viewport: { width: cell, height: cell }, deviceScaleFactor: 2 })).newPage(); page.on('pageerror', (e) => console.log('pageerror', String(e)));
  const others = ['tony', 'keke', 'vivian'].filter((x) => x !== id), cast = [others[0], id, id, others[1]], worn = [null, outfit ?? null, outfit ?? null, null];
  await seatDressed(page, worn, cast.join(',')); await page.goto(`http://localhost:5175/?stage&nohud&cast=${cast.join(',')}`); await page.waitForFunction(() => window.__stage?.frames() > 30, null, { timeout: 90000 }); await confirmDressed(page, worn);
  const done = await page.evaluate((fits) => {
    const S = window.__stage, done = [];
    for (const seat of [1, 2]) for (const m of S.puppets[seat].character.meshes) for (const f of fits) {
      if (!m.name.toLowerCase().startsWith(f.slot)) continue;
      const g = m.geometry, M = m.matrixWorld.constructor; const a = g.attributes.position;
      let BA = g.index.constructor; if (!(new BA(new Float32Array(3), 3).array instanceof Float32Array)) BA = Object.getPrototypeOf(BA);
      for (const key of ['position', 'normal']) { const at = g.attributes[key]; if (!at) continue; const v = new Float32Array(at.count * 3); for (let i = 0; i < at.count; i++) { v[3 * i] = at.getX(i); v[3 * i + 1] = at.getY(i); v[3 * i + 2] = at.getZ(i); } g.setAttribute(key, new BA(v, 3)); }
      const t = f.tilt * Math.PI / 180, mat = new M().makeTranslation(f.mx / f.s, f.mz / f.s, -f.my / f.s).multiply(new M().makeRotationX(t)).multiply(new M().makeScale(1, f.sz, 1));
      g.applyMatrix4(mat); g.computeBoundingBox(); g.computeBoundingSphere(); done.push(`${seat} ${m.name} ${a.count}`);
    }
    return done;
  }, fits); if (fits.length) console.log('fitted', done.join(' | '));
  for (const seat of [1, 2]) for (const kind of kinds) {
    const r = await page.evaluate(([seat, kind]) => {
      const S = window.__stage, V = S.puppets[0].character.root.position.constructor, q = S.puppets[seat], c = q.character, deg = 180 / Math.PI; let best = null;
      const read = () => { const eye = c.bone('eye_l'), head = q.headDirection.clone().normalize(), right = new V().crossVectors(new V(0, 1, 0), head).normalize(), up = new V().crossVectors(head, right).normalize();
        const at = eye.getWorldPosition(new V()), g = q.gaze.clone().sub(at).normalize(); const f = c.meshes.find((m) => m.name === 'Head'), k = (n) => f.morphTargetInfluences[f.morphTargetDictionary[n]] ?? 0;
        return { head: Math.asin(-head.y) * deg, down: Math.asin(-g.dot(up)) * deg, side: Math.asin(g.dot(right)) * deg, blink: k('eyeBlinkLeft'), look: k('eyeLookDownLeft'), life: q.faceLife.blink }; };
      const fits = (m) => m.life <= 0 && c.mouth.jawOpen < 0.05 && ({ half: m.head > 10 && m.head < 24 && m.down > 3, full: m.head > 26 && m.down > 6, left: m.side > 14 && m.head < 14, right: m.side < -14 && m.head < 14, rest: m.head < 8 && Math.abs(m.side) < 8 }[kind]);
      S.pause(false); let m; for (let t = 0; t < 90; t += 0.1) { S.advance(0.1); m = read(); if (t > 1.2 && fits(m)) { best = m; break; } } S.pause(true);
      c.root.updateMatrixWorld(true); const eyes = ['eye_l', 'eye_r'].map((n) => c.bone(n).getWorldPosition(new V())); const mid = eyes[0].add(eyes[1]).multiplyScalar(0.5); const from = new V(...S.eye()); const span = 0.21;
      S.shot({ from: from.toArray(), at: mid.clone().add(new V(0, -0.025, 0)).toArray(), fov: 2 * Math.atan(span / 2 / from.distanceTo(mid)) * deg, light: 0 }); S.puppets[0].character.setHeadVisible(false); return best ?? { none: 1, ...m };
    }, [seat, kind]);
    await page.waitForTimeout(300); const text = `${w} ${seat === 1 ? 'near' : 'across'} ${kind}${r.none ? ' NOT FOUND' : ''} head ${r.head.toFixed(0)} gaze ${r.down.toFixed(0)}/${r.side.toFixed(0)}`;
    cells.push(await sharp(await page.screenshot()).resize(cell, cell).composite([{ input: Buffer.from(`<svg width="${cell}" height="18"><rect width="100%" height="18" fill="#000a"/><text x="4" y="13" font-family="Arial" font-size="11" fill="#fff">${text}</text></svg>`), left: 0, top: 0 }]).toBuffer());
  } await page.close(); } } finally { await b.close(); }
const cols = Math.min(8, kinds.length * 2), rows = Math.ceil(cells.length / cols); await sharp({ create: { width: cols * cell, height: rows * cell, channels: 3, background: '#000' } }).composite(cells.map((input, i) => ({ input, left: (i % cols) * cell, top: Math.floor(i / cols) * cell }))).jpeg({ quality: 92 }).toFile(out); console.log(out);
