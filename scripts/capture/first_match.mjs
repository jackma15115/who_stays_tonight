// Somebody who knows nothing: signs up, takes whatever the screens offer first, and in the match does only what the picture tells them to.
// Everything that is said to them is written down with its time, with a picture of each new line.
//   node scripts/capture/first_match.mjs [--url http://127.0.0.1:5183] [--out captures/wip/game/first] [--lang en] [--size 1366x768] [--touch]
//                                        [--minutes 6] [--solo] [--calls 1] [--slow 2.5]
//   --solo: with AI at once, instead of what the form has chosen. --calls: from their nth turn on they doubt whatever they may. --slow: seconds they look before they do anything.
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const flag = (name) => process.argv.includes('--' + name);
const url = arg('url', 'http://127.0.0.1:5183');
const out = arg('out', 'captures/wip/game/first');
const [wide, high] = arg('size', '1366x768').split('x').map(Number);
const touch = flag('touch');
const slow = Number(arg('slow', '2.5')) * 1000;
mkdirSync(out, { recursive: true });
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: wide, height: high }, hasTouch: touch, isMobile: touch, locale: arg('lang', 'zh') === 'en' ? 'en-US' : 'zh-CN' });
const problems = [];
page.on('pageerror', (error) => problems.push(String(error).slice(0, 300)));
const from = Date.now();
const lines = [];
const say = (...what) => { const line = `${((Date.now() - from) / 1000).toFixed(1).padStart(6)} ${what.join(' ')}`; lines.push(line); console.log(line); };
let shots = 0;
const shot = async (name) => { if (shots >= 90) return; shots += 1; await page.screenshot({ path: `${out}/${String(shots).padStart(2, '0')}_${name}.jpg`, type: 'jpeg', quality: 82 }); };
const text = async (selector) => (await page.locator(selector).allInnerTexts()).join(' | ').replace(/\s+/g, ' ').slice(0, 400);

if (arg('lang', '')) await page.addInitScript((value) => localStorage.setItem('ol_lang', value), arg('lang', ''));
await page.goto(`${url}/${touch ? '?touch' : ''}`, { waitUntil: 'domcontentloaded' });
await page.locator('.mn-sign').waitFor({ state: 'visible', timeout: 60000 });
await page.waitForTimeout(2500);
say('SIGN IN', await text('.mn-sign'));
await shot('signin');
// (the title screen has two buttons; the second, getting hired, opens the form over the scene)
await page.locator('.mn-sign .mn-also').click();
await page.locator('.mn-dialog').waitFor({ state: 'visible', timeout: 5000 });
const name = 'n' + Math.random().toString(36).slice(2, 9);
await page.locator('.mn-dialog input').first().fill(name);
await page.locator('.mn-dialog input').nth(1).fill('pw_' + name);
await shot('register');
await page.locator('.mn-dialog .mn-main').click();
await page.locator('.mn-prologue').waitFor({ state: 'attached', timeout: 8000 }).catch(() => say('no prologue'));
if (await page.locator('.mn-prologue').count()) {
  say('PROLOGUE');
  let last = '';
  const until = Date.now() + 90000;
  while (Date.now() < until && (await page.locator('.mn-prologue').count())) {
    const now = await text('.mn-prologue');
    if (now !== last && now) { last = now; say('  prologue:', now); await shot('prologue'); }
    await page.waitForTimeout(400);
  }
}
await page.locator('.mn-home .mn-main').waitFor({ state: 'visible', timeout: 60000 });
await page.waitForTimeout(1500);
say('HOME', await text('.mn-home'));
await shot('home');
await page.locator('.mn-home .mn-main').click();
await page.waitForTimeout(1500);
say('REQUEST', await text('.mn-request'));
await shot('request');
if (flag('solo')) await page.locator('.mn-choice').first().locator('button').nth(1).click();
await page.locator('.mn-request footer .mn-main').click();
const asked = Date.now();
let fillAt = 0;
while (!(await page.evaluate(() => window.__match?.probe().live === true && window.__match.probe().cast !== ''))) {
  const queue = (await page.locator('.mn-queue').count()) ? await text('.mn-queue') : '';
  if (queue && !fillAt) { fillAt = Date.now(); say('QUEUE', queue); await shot('queue'); }
  // (after ten seconds they press what is there to press)
  if (fillAt && Date.now() - fillAt > 10000 && (await page.locator('.mn-queue .mn-main').count())) { const button = page.locator('.mn-queue .mn-main').first(); say('QUEUE', queue); say('presses', await button.innerText()); await button.click(); fillAt = Date.now() + 60000; }
  if (Date.now() - asked > 120000) { say('no match'); break; }
  await page.waitForTimeout(400);
}
say('IN THE MATCH after', Math.round((Date.now() - asked) / 100) / 10, 's');

const probe = () => page.evaluate(() => { const p = window.__match.probe(); const visible = (el) => el && el.offsetParent !== null; return { ...p, bar: [...document.querySelectorAll('.v2-hud button, .v2-hud .xb-prompt')].filter(visible).map((el) => `${el.innerText.replace(/\s+/g, ' ').trim()}${el.matches('[data-state=dim], .xb-dim, [aria-disabled=true]') ? '(dim)' : ''}`).filter(Boolean).slice(0, 12), hint: [...document.querySelectorAll('.v2-look, .xb-look')].filter(visible).map((el) => el.innerText).join(' '), says: window.__match.events.slice(-1)[0], covers: (() => { const el = document.querySelector('.v2-help:not([hidden])'); if (!el) return null; const b = el.getBoundingClientRect(); return window.__match.taken().filter((o) => o.left < b.right && o.right > b.left && o.top < b.bottom && o.bottom > b.top).length; })() }; });
const minutes = Number(arg('minutes', '6'));
const begun = Date.now();
let last = { note: '', phase: '', bar: '' };
let turnFrom = 0;
let turns = 0;
let phoneFrom = 0;
const press = (key) => page.keyboard.press(key);
while (Date.now() - begun < minutes * 60000) {
  const now = await probe();
  const bar = now.bar.join(', ');
  if (now.covers) problems.push(`the help covers ${now.covers} at ${now.phase} ${now.help}`);
  if (now.note !== last.note || now.phase !== last.phase || now.help !== last.help) {
    say(`r${now.round} ${now.phase} turn ${now.turn} | ${now.note || '-'} | ${now.time || ''} | ${now.status}${now.help ? ` | HELP ${now.help}${now.covers ? ` COVERS ${now.covers}` : ''}` : ''}`);
    if (now.help && now.help !== last.help) await page.waitForTimeout(350);
    await shot(`${now.phase}_${now.round}${now.help && now.help !== last.help ? '_help' : ''}`);
    last = { note: now.note, phase: now.phase, bar, help: now.help };
  }
  if (now.endShown) { await page.waitForTimeout(2500); say('END', await text('.v2-paper, .mn-end, .v2-end')); await shot('end'); break; }
  const mine = now.phase === 'playing' && now.turn === 0 && now.alive[0];
  if (!mine) turnFrom = 0; else if (!turnFrom) { turnFrom = Date.now(); turns += 1; }
  if (mine && Date.now() - turnFrom > slow) {
    if (now.can.slam && turns >= Number(arg('calls', '99'))) { say('  presses 质疑'); await press('2'); await page.waitForTimeout(1200); }
    else if (!now.holding[0]) { say('  raises'); await press('Space'); await page.waitForTimeout(slow * 0.6); }
    else if (!now.picks) { const at = await page.evaluate(() => window.__match.cardOnScreen(0)); if (at) { await page.mouse.click(at.x, at.y); say('  chooses a card'); } await page.waitForTimeout(slow * 0.6); }
    else if (now.can.play) { say('  plays'); await press('1'); await page.waitForTimeout(1200); }
  }
  if (now.can.phone || now.phone.choosing) {
    if (!phoneFrom) phoneFrom = Date.now();
    if (Date.now() - phoneFrom > slow) {
      if (!now.phone.choosing && now.can.phone) { say('  takes the phone'); await press('3'); await page.waitForTimeout(slow); }
      else if (now.phone.choosing) { const left = [1, 2, 3, 4, 5, 6, 7].find((n) => !now.checked.includes(['slack', 'teams', 'lark', 'wechat', 'gmail', 'outlook', 'zoom'][n - 1])) ?? 1; say('  opens', String(left)); await press(String(now.checked.length + 1)); await page.waitForTimeout(1500); }
    }
  } else phoneFrom = 0;
  await page.waitForTimeout(120);
}
say('problems', JSON.stringify(problems));
writeFileSync(`${out}/lines.txt`, lines.join('\n'));
await browser.close();
