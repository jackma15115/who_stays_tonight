// The legs under the table, on one sheet: from straight above with everything over the table top cut away, a low view
// from beside the table, and the player's own view looking down and across through the glass.
//   node scripts/capture/_legshot.mjs out.png [--cast a,b,c,d] [--legs apart,together,crossed,apart] [--act lose]
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
const args = process.argv.slice(2);
const out = args[0];
const option = (name, fallback) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : fallback; };
const cast = option('cast', 'lao_zhou,vivian,a_jie,wang_jie');
const legs = option('legs', '');
const act = option('act', '');
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 900, height: 640 } });
page.on('pageerror', (e) => console.log('pageerror', String(e)));
await page.goto(`http://localhost:5173/?stage${process.env.HUD ? '' : '&nohud'}&cast=${cast}${legs ? `&legs=${legs}` : ''}${option('heels', '') ? `&heels=${option('heels', '')}` : ''}`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
await page.evaluate((act) => {
  const s = window.__stage;
  for (const node of document.querySelectorAll('#root > div')) if (node.textContent?.startsWith('拖动看四周')) node.style.display = 'none';
  if (act) for (let k = 0; k < 4; k += 1) s.act(k, act);
  s.advance(act ? 4 : 2);
  s.pause(true);
}, act);
const shots = [];
const take = async (label, code) => {
  await page.evaluate(code);
  await page.waitForTimeout(700);
  shots.push({ label, data: (await page.screenshot()).toString('base64') });
};
await take('from above, cut at 0.70 m', `(() => { const s = window.__stage; s.cut(0.7); s.shot({ from: [0, 3.4, 0.001], at: [0, 0, 0], fov: 30, light: 1.5 }); })()`);
await take('from beside seats 0 and 3, cut at 0.70 m', `(() => { const s = window.__stage; s.cut(0.7); s.shot({ from: [-1.5, 0.62, -1.55], at: [0, 0.3, 0], fov: 38, light: 3 }); })()`);
await take('from beside seats 1 and 2, cut at 0.70 m', `(() => { const s = window.__stage; s.cut(0.7); s.shot({ from: [1.55, 0.62, 1.5], at: [0, 0.3, 0], fov: 38, light: 5 }); })()`);
await take('the player looking down (pitch 1.0), as drawn', `(() => { const s = window.__stage; s.cut(null); s.shot(null); s.look(0, 1.0); })()`);
await page.waitForTimeout(900);
shots.pop();
await take('the player looking down (pitch 1.0), as drawn', `(() => { window.__stage.look(0, 1.0); })()`);
const sheet = await browser.newPage({ viewport: { width: 1820, height: 100 } });
await sheet.setContent(
  `<body style="margin:0;background:#111;color:#ddd;font:13px system-ui;display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:6px">${shots
    .map((shot) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/png;base64,${shot.data}"><figcaption>${cast}${legs ? ` · ${legs}` : ''}${option('heels', '') ? ` · heels ${option('heels', '')}` : ''}${act ? ` · ${act}` : ''} · ${shot.label}</figcaption></figure>`)
    .join('')}</body>`,
);
await sheet.screenshot({ path: out, fullPage: true });
await browser.close();
console.log('wrote', out);
