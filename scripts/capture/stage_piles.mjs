// Cards that were played against the phones and cans on the table: every seat plays round after round, and no card may end up
// under a phone or through a can. Prints the deepest overlap per seat in millimetres and fails on more than 1.
//   node scripts/capture/stage_piles.mjs [--url http://localhost:5175] [--turns 3] [--picture out.png]
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const url = arg('url', 'http://localhost:5175');
const turns = Number(arg('turns', '3'));
const picture = arg('picture', '');
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
let bad = 0;
await Promise.all(['lao_zhou,vivian,a_jie,wang_jie', 'xiao_tang,tony,qiang_ge,keke'].map(async (cast, at) => {
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  await page.goto(`${url}/?stage&nohud&cast=${cast}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
  const seats = await page.evaluate((times) => {
    const s = window.__stage;
    const { table } = s;
    const V = table.eye.constructor;
    // a flat thing's outline on the table (its long side is Y, as with cards and phones)
    const outline = (object, w, h) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => { const p = new V((x * w) / 2, (y * h) / 2, 0).applyQuaternion(object.quaternion).add(object.position); return [p.x, p.z]; });
    // how far two outlines are into each other (separating axes); below 0 they are apart
    const depth = (a, b) => {
      let least = Infinity;
      for (const shape of [a, b]) for (let i = 0; i < 2; i += 1) {
        const [x, z] = [shape[i + 1][0] - shape[i][0], shape[i + 1][1] - shape[i][1]];
        const long = Math.hypot(x, z);
        const on = (points) => points.map(([px, pz]) => (px * -z + pz * x) / long);
        const [p, q] = [on(a), on(b)];
        least = Math.min(least, Math.min(Math.max(...p), Math.max(...q)) - Math.max(Math.min(...p), Math.min(...q)));
      }
      return least;
    };
    const cans = table.rounds().filter(({ name }) => name.startsWith('can'));
    const report = [];
    s.advance(2);
    for (let seat = 0; seat < 4; seat += 1) {
      table.clearPlayed();
      const worst = {};
      for (let turn = 0; turn < times; turn += 1) {
        for (let k = 0; k < 4; k += 1) table.setHand(k, Array(5).fill('hidden'));
        s.advance(1.5);
        table.playCards(seat, 3);
        s.advance(9);
      }
      for (const card of table.played) {
        const own = outline(card, 0.064, 0.092);
        table.phones.forEach((phone, k) => { const d = depth(own, outline(phone, 0.072, 0.148)); if (d > 0) worst[`phone${k}`] = Math.max(worst[`phone${k}`] ?? 0, d); });
        for (const { name, object, low } of cans) {
          const local = new V(object.position.x, card.position.y, object.position.z).sub(card.position).applyQuaternion(card.quaternion.clone().invert());
          const d = low - Math.hypot(Math.max(0, Math.abs(local.x) - 0.032), Math.max(0, Math.abs(local.y) - 0.046));
          if (d > 0) worst[name] = Math.max(worst[name] ?? 0, d);
        }
      }
      report.push({ seat, cards: table.played.length, worst: Object.fromEntries(Object.entries(worst).map(([key, d]) => [key, Math.round(d * 1000)])) });
    }
    return report;
  }, turns);
  for (const { seat, cards, worst } of seats) {
    if (!cards || Object.values(worst).some((mm) => mm > 1)) bad += 1;
    console.log(`${cast.split(',')[seat]} (seat ${seat}): ${cards} cards,`, Object.keys(worst).length ? JSON.stringify(worst) : 'clear');
  }
  if (picture && at === 0) await page.screenshot({ path: picture });
}));
await browser.close();
process.exit(bad ? 1 : 0);
