// Match after match in one tab, then the lockers with their clothes on and off, then a match again: does what the page holds level off?
//   node scripts/capture/v2_endure.mjs [--url http://127.0.0.1:5183] [--modes 0,4,3] [--after 4] [--minutes 6] [--again] [--out captures/wip/game/endure]
// After each part, with the garbage collected: three's geometries, textures and programs, the JS heap, the page's nodes and listeners,
// the memory that the graphics process and the page's own have (Windows). --again: the matches are played on with "another one".
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { enter } from './enter.mjs';
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const has = (name) => process.argv.includes('--' + name);
const url = arg('url', 'http://127.0.0.1:5183');
const out = arg('out', 'captures/wip/game/endure');
const minutes = Number(arg('minutes', '6'));
const modes = arg('modes', '0,4,3').split(',').map(Number);
const last = Number(arg('after', '4'));
mkdirSync(out, { recursive: true });
const started = Date.now();
const say = (...what) => console.log(((Date.now() - started) / 1000).toFixed(0), ...what);
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
const problems = [];
page.on('pageerror', (error) => problems.push(String(error).slice(0, 300)));
page.on('console', (message) => message.type() === 'error' && problems.push(message.text().slice(0, 300)));
page.on('crash', () => { say('THE PAGE HAS CRASHED'); process.exit(3); });
const cdp = await page.context().newCDPSession(page);
const whole = await browser.newBrowserCDPSession();
await cdp.send('Performance.enable');
const rows = [];
const memory = async () => {
  const { processInfo } = await whole.send('SystemInfo.getProcessInfo');
  const ids = Object.fromEntries(processInfo.map(({ type, id }) => [id, type]));
  const text = execFileSync('powershell', ['-NoProfile', '-Command', `Get-Process -Id ${Object.keys(ids).join(',')} -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id) $([math]::Round($_.PrivateMemorySize64/1MB))" }`]).toString();
  const by = {};
  text.trim().split(/\r?\n/).forEach((line) => { const [id, mb] = line.split(' '); const type = ids[id]; if (type === 'GPU' || type === 'renderer') by[type] = Math.max(by[type] ?? 0, Number(mb)); });
  return by;
};
const measure = async (what) => {
  for (let i = 0; i < 2; i += 1) { await cdp.send('HeapProfiler.collectGarbage'); await page.waitForTimeout(400); }
  const metrics = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value]));
  const three = await page.evaluate(() => {
    const { renderer, scene } = window.__match.stage;
    let things = 0; scene.traverse(() => { things += 1; });
    return { geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, programs: renderer.info.programs.length, things };
  });
  const row = { what, ...three, heap: +(metrics.JSHeapUsedSize / 1048576).toFixed(1), nodes: metrics.Nodes, listeners: metrics.JSEventListeners, ...(await memory()) };
  rows.push(row);
  say(JSON.stringify(row));
};

const probe = () => page.evaluate(() => window.__match?.probe() ?? null);
const key = (code) => page.keyboard.press(code);
const APPS = ['slack', 'teams', 'gchat', 'lark', 'gmail', 'whatsapp', 'wechat'];
/** One whole match by the keys; whatever may be done is done, items too. */
const play = async () => {
  const from = Date.now();
  let at = 0;
  let tried = '';
  let told = Date.now();
  while (Date.now() - from < minutes * 60000) {
    const now = await probe();
    if (now?.endShown && (await page.locator('.v2-paper').isVisible())) return Math.round((Date.now() - from) / 1000);
    if (!now || Date.now() - at < 650) { await page.waitForTimeout(120); continue; }
    at = Date.now();
    if (at - told > 60000) { told = at; say(`  round ${now.round} ${now.phase} turn ${now.turn} alive ${now.alive.join()}`); }
    const { items } = now;
    if (now.dice) {
      const ids = now.dice.prompts;
      if (ids.length && now.turn === 0) await key(Math.random() < 0.35 && ids.length > 1 ? 'Digit2' : 'Digit1');
      if (now.dice.cup === false) await key('Space');
      continue;
    }
    if (items?.dropping) { await key('Digit1'); continue; }
    if (items?.breaking && !items.onBreak && Math.random() < 0.3) { await key('Digit1'); continue; }
    if (items?.arm === 'shredder' && now.picks !== 1) { const spot = await page.evaluate(() => window.__match.cardOnScreen(0)); if (spot) await page.mouse.click(spot.x, spot.y); continue; }
    if (items?.arm && items.arm !== 'stamp') { await key(items.arm === 'change' ? 'Digit1' : 'Space'); continue; }
    const next = items?.usable.find((one) => one !== 'tissue' && one !== items.arm);
    if (next && !items.arm && tried !== `${now.round}:${next}`) { tried = `${now.round}:${next}`; await page.locator(`.v2-item[data-item="${next}"]`).first().click({ timeout: 2000 }).catch(() => undefined); continue; }
    if (now.can.raise) { await key('Space'); continue; }
    if (now.phase === 'phone_check' && now.punished === 0) {
      if (now.can.phone) await key('Digit3');
      else if (now.phone.choosing) await key(`Digit${APPS.findIndex((one) => !now.checked.includes(one)) + 1}`);
      continue;
    }
    if (now.pointing !== null) { const spot = await page.evaluate((k) => window.__match.faceOnScreen(k), [2, 1, 3].find((k) => now.alive[k])); await page.mouse.click(spot.x, spot.y + 15); continue; }
    if (now.phase !== 'playing' || now.turn !== 0) continue;
    if (now.can.slam && Math.random() < 0.6) { await key('Digit2'); continue; }
    if (now.can.play) { await key('Digit1'); continue; }
    if (now.holding[0] && now.hands[0].length) { const spot = await page.evaluate(() => window.__match.cardOnScreen(0)); if (spot) await page.mouse.click(spot.x, spot.y); }
  }
  problems.push(`no end after ${minutes} minutes`);
  return null;
};
/** From the start screen into a match against AI. */
const into = async (mode) => {
  await page.locator('.mn-home .mn-main').click();
  const form = page.locator('.mn-request');
  await form.locator('.mn-modes button').nth(mode).click({ timeout: 10000 });
  await form.locator('.mn-choice').first().locator('button').nth(1).click();
  await form.locator('footer .mn-main').click();
  await page.waitForFunction(() => window.__match?.probe().live === true, null, { timeout: 60000 });
};

// (who holds what: three listens to every shape and picture that it has on the card until it is given back)
const watch = () => page.evaluate(() => {
  let root = Object.getPrototypeOf(window.__match.stage.scene);
  while (!Object.hasOwn(root, 'dispatchEvent')) root = Object.getPrototypeOf(root);
  const held = (window.__held = new Map());
  let turn = 0;
  window.__turn = () => (turn += 1);
  const { addEventListener, removeEventListener } = root;
  root.addEventListener = function (type, listener) { if (type === 'dispose' && !this.isMaterial) held.set(this, turn); return addEventListener.call(this, type, listener); };
  root.removeEventListener = function (type, listener) { if (type === 'dispose') held.delete(this); return removeEventListener.call(this, type, listener); };
});
const holders = () => page.evaluate(() => {
  const inScene = new Set();
  window.__match.stage.scene.traverse((node) => node.geometry && inScene.add(node.geometry));
  const list = {};
  window.__held.forEach((turn, thing) => {
    if (inScene.has(thing)) return;
    const size = thing.isBufferGeometry ? `${thing.type} ${thing.name} ${thing.getAttribute('position')?.count} ${Object.keys(thing.attributes).join()} ${thing.parameters?.options?.depth ?? ''}` : `${thing.type ?? ''} picture ${thing.name} ${thing.image?.width}x${thing.image?.height} ${(thing.image?.src ?? '').slice(-40)}`;
    const name = `${turn}: ${size}`;
    list[name] = (list[name] ?? 0) + 1;
  });
  window.__turn();
  return list;
});

// (--hop 12: into a match and away from the table again, so many times: other people at the table each time, and nothing else)
if (arg('hop')) {
  const leave = async () => {
    await page.locator('.v2-corner__row .v2-tool').last().click();
    await page.locator('.v2-row--leave').click();
    await page.waitForTimeout(300);
    if (await page.locator('.v2-row--leave').isVisible()) await page.locator('.v2-row--leave').click();
    await page.locator('.mn-home .mn-main').waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForTimeout(1500);
  };
  await enter(page, { url, mode: modes[0], onHome: async () => { await page.waitForFunction(() => window.__match?.stage?.scene); await watch(); } });
  let before = {};
  for (let n = 1; n <= Number(arg('hop')); n += 1) {
    if (n > 1) await into(modes[n % modes.length]);
    await page.waitForFunction(() => { const now = window.__match?.probe(); return now?.live && window.__match.tableCast === window.__match.wantedCast; }, null, { timeout: 60000 });
    await page.waitForTimeout(3500);
    await leave();
    await measure(`away from table ${n}`);
    const now = await holders();
    if (n > 2) say('  new and held, not in the scene:', JSON.stringify(Object.fromEntries(Object.entries(now).filter(([name, count]) => count > (before[name] ?? 0)))));
    before = now;
  }
  say('done', JSON.stringify({ problems }));
  await browser.close();
  process.exit(problems.length ? 1 : 0);
}

await enter(page, { url, mode: modes[0], onHome: async () => { await page.waitForTimeout(4000); await measure('the menus'); } });
await page.waitForFunction(() => window.__match?.probe().live === true, null, { timeout: 60000 });
for (const [i, mode] of modes.entries()) {
  if (i && has('again')) { await page.locator('.v2-end__do .v2-btn--go').click(); await page.waitForTimeout(1500); }
  else if (i) {
    await page.locator('.v2-end__do button').nth(1).click();
    await page.locator('.mn-home .mn-main').waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForTimeout(1500);
    await into(mode);
  }
  const seconds = await play();
  await page.waitForTimeout(1500);
  await measure(`match ${i + 1}, mode ${has('again') ? modes[0] : mode}, ${seconds} s`);
}
await page.locator('.v2-end__do button').nth(1).click();
await page.locator('.mn-home .mn-main').waitFor({ state: 'visible', timeout: 20000 });
await page.waitForTimeout(2000);
await measure('back in the menus');
if (!has('no-lockers')) {
  await page.locator('.mn-bar button').first().click();
  await page.locator('.mn-locker').waitFor({ timeout: 15000 });
  for (let round = 1; round <= 2; round += 1) {
    // everybody, in everything they have
    for (let who = 0; who < 8; who += 1) {
      const dresses = await page.locator('.mn-dresses button').count();
      for (let n = 0; n < dresses; n += 1) {
        if (n) await key('ArrowDown');
        await page.waitForTimeout(250);
        await page.waitForFunction(() => document.querySelector('.mn-locker')?.dataset.here !== 'coming', null, { timeout: 30000 }).catch(() => problems.push('nobody came to the locker room'));
      }
      await key('ArrowRight');
      await page.waitForTimeout(300);
    }
    await page.waitForTimeout(1200);
    await measure(`the lockers, everybody in everything, ${round}`);
  }
  await page.screenshot({ path: `${out}/lockers.jpg`, type: 'jpeg', quality: 85 });
  await key('Escape');
  await page.locator('.mn-home .mn-main').waitFor({ state: 'visible', timeout: 20000 });
}
await page.waitForTimeout(1500);
await measure('the menus again');
await into(last);
const seconds = await play();
await page.waitForTimeout(1500);
await measure(`one more match, mode ${last}, ${seconds} s`);
await page.screenshot({ path: `${out}/end.jpg`, type: 'jpeg', quality: 85 });
writeFileSync(`${out}/rows.json`, JSON.stringify(rows, null, 1));
say('done', JSON.stringify({ problems }));
await browser.close();
process.exit(problems.length ? 1 : 0);
