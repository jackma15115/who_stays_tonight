// node pipeline/outfits/phone_thumb_probe.mjs [seat] [cast] [jammer|check]: the jammer act by one seat; through the moment the phone is held out, where the right thumb's pad
// and the thumb's bones are in the phone's own space (mm), the phone's own extent, and the clip hits on its phone
import { launchChrome } from '../../scripts/capture/chrome.mjs';
const seat = Number(process.argv[2] ?? 2), cast = process.argv[3] ?? 'lao_zhou,vivian,a_jie,wang_jie';
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 480, height: 300 } });
page.on('pageerror', (e) => console.log('pageerror', String(e)));
await page.goto('http://localhost:5173/?stage&nohud&cast=' + cast);
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 120000 });
const out = await page.evaluate(([k, process_act]) => {
  const s = window.__stage, T = s.table, lines = [];
  s.advance(1.0);
  if (process_act === 'check') T.performers[k].checkPhone(false); else s.use('jammer', k, (k + 2) % 4);
  const mm = (v) => v.toArray().map((q) => Math.round(q * 10000) / 10).join(',');
  let best = null;
  const V = T.phones[k].position.constructor;
  for (let f = 0; f < 300; f++) {
    s.advance(1 / 60);
    const hits = s.clip().filter((h) => String(h.bone).startsWith('thumb') && String(h.target).startsWith('phone'));
    if (!hits.length) continue;
    const h = hits[0];
    if (best && best.depth >= h.depth) continue;
    const p = T.puppets[k], phone = T.phones[Number(String(h.target).slice(5)) || k];
    phone.updateWorldMatrix(true, true);
    const th = p.thumbs.r;
    const pad = phone.worldToLocal(th.pad.clone().applyMatrix4(th.joints[2].bone.matrixWorld));
    const bone = (n) => phone.worldToLocal(new V().setFromMatrixPosition(p.character.root.getObjectByName(n).matrixWorld));
    const others = ['index_03_r', 'middle_03_r', 'ring_03_r'].map((n) => n.slice(0, 3) + ' ' + mm(bone(n))).join(' ');
    const grip = (T.held?.[k]?.item === phone) ? 'held by its hand' : ('held: ' + (T.held?.[k]?.item ? 'other' : 'nothing'));
    best = { depth: h.depth, line: `deepest ${h.depth}mm at act ${(f / 60).toFixed(2)}s: ${h.mesh} ${h.bone}->${h.target} (${grip}) | pad ${mm(pad)} | t03 ${mm(bone('thumb_03_r'))} t02 ${mm(bone('thumb_02_r'))} | ${others}` };
  }
  lines.push(best ? best.line : 'no thumb on a phone');
  return lines.join('\n');
}, [seat, process.argv[4] ?? 'jammer']);
console.log(out);
await page.close(); await browser.close();
