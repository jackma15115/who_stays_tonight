// The staff handbook, every spread, and the prologue that plays after signing up. Says which text runs past its place.
//   node scripts/capture/handbook.mjs [--url http://127.0.0.1:5183] [--out captures/wip/menu/teach] [--lang zh|en] [--size 844x390] [--touch] [--no-prologue] [--request]
//   --request: instead of the handbook, the overtime request form with each mode chosen in turn (where the modes' lines are)
import { launchChrome } from './chrome.mjs';
import { mkdirSync } from 'node:fs';
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const flag = (name) => process.argv.includes('--' + name);
const url = arg('url', 'http://127.0.0.1:5183');
const lang = arg('lang', 'zh');
const size = arg('size', '844x390');
const [wide, high] = size.split('x').map(Number);
const touch = flag('touch');
const tag = `${lang}_${size}${touch ? '_touch' : ''}`;
const out = arg('out', 'captures/wip/menu/teach');
mkdirSync(out, { recursive: true });
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: wide, height: high }, hasTouch: touch, isMobile: touch, locale: lang === 'en' ? 'en-US' : 'zh-CN' });
const problems = [];
page.on('pageerror', (error) => problems.push(String(error).slice(0, 300)));
const shot = (name) => page.screenshot({ path: `${out}/${tag}_${name}.jpg`, type: 'jpeg', quality: 85 });
const text = async (selector) => (await page.locator(selector).allInnerTexts()).join(' | ').replace(/\s+/g, ' ');

await page.addInitScript((value) => localStorage.setItem('ol_lang', value), lang);
await page.goto(`${url}/${touch ? '?touch' : ''}`, { waitUntil: 'domcontentloaded' });
await page.locator('.mn-sign').waitFor({ state: 'visible', timeout: 60000 });
await page.waitForTimeout(2000);
await page.locator('.mn-sign .mn-also').click();
await page.locator('.mn-dialog').waitFor({ state: 'visible', timeout: 5000 });
const name = 'h' + Math.random().toString(36).slice(2, 9);
await page.locator('.mn-dialog input').first().fill(name);
await page.locator('.mn-dialog input').nth(1).fill('pw_' + name);
await page.locator('.mn-dialog .mn-main').click();
await page.locator('.mn-prologue').waitFor({ state: 'attached', timeout: 8000 }).catch(() => {});
// (the prologue that comes with a new account: a picture of each line, or skipped)
let lines = 0;
let lastLine = '';
const until = Date.now() + 90000;
while (Date.now() < until && (await page.locator('.mn-prologue').count())) {
  if (flag('no-prologue')) { await page.keyboard.press('Escape'); await page.waitForTimeout(600); continue; }
  const line = await text('.mn-prologue p');
  if (line && lines < 4 && line !== lastLine) {
    lastLine = line;
    lines += 1;
    await page.waitForTimeout(900);
    // (the bar under the picture: past the screen, or past the bar, or how many lines)
    const fit = await page.evaluate(() => {
      const p = document.querySelector('.mn-prologue p');
      const b = p.getBoundingClientRect();
      const bar = p.parentElement.getBoundingClientRect();
      return { out: b.right > innerWidth || b.left < 0 || b.bottom > innerHeight || b.top < bar.top - 1, rows: Math.round(b.height / parseFloat(getComputedStyle(p).lineHeight)) };
    });
    if (fit.out) problems.push(`prologue line ${lines} runs past its bar: ${line}`);
    console.log(`prologue ${lines} (${fit.rows} row${fit.rows > 1 ? 's' : ''}): ${line}`);
    await shot(`0_prologue_${lines}`);
  }
  await page.waitForTimeout(300);
}
await page.locator('.mn-home .mn-main').waitFor({ state: 'visible', timeout: 60000 });
await page.waitForTimeout(1200);
if (flag('request')) {
  await page.locator('.mn-home .mn-main').click();
  await page.locator('.mn-request').waitFor({ state: 'visible', timeout: 8000 });
  const modes = page.locator('.mn-modes button');
  for (let i = 0; i < (await modes.count()); i++) {
    await modes.nth(i).click();
    await page.waitForTimeout(600);
    // the form inside the screen, and every line inside its button
    const over = await page.evaluate(() => {
      const found = [];
      const form = document.querySelector('.mn-request').getBoundingClientRect();
      if (form.top < 0 || form.bottom > innerHeight) found.push(`form ${Math.round(form.top)}..${Math.round(form.bottom)} of ${innerHeight}`);
      for (const el of document.querySelectorAll('.mn-modes__line, .mn-request footer p')) {
        if (!el.offsetParent) continue;
        const b = el.getBoundingClientRect();
        const box = el.parentElement.getBoundingClientRect();
        if (b.bottom > box.bottom + 1 || b.right > box.right + 1) found.push(`"${el.innerText.replace(/\s+/g, ' ').slice(0, 30)}" by ${Math.round(b.bottom - box.bottom)}px`);
      }
      return found;
    });
    const line = (await text('.mn-request__line:visible')) || (await text('.mn-modes button[aria-checked=true] .mn-modes__line'));
    console.log(`request ${i + 1}: ${over.length ? 'OVER ' + over.join('; ') : 'fits'} | ${line}`);
    for (const o of over) problems.push(`request ${i + 1}: ${o}`);
    await shot(`9_request_${i + 1}`);
  }
  console.log('problems', JSON.stringify(problems));
  await browser.close();
  process.exit(0);
}
await page.locator('.mn-bar .mn-item').last().click();
await page.locator('.mn-book').waitFor({ state: 'visible', timeout: 8000 });
// (the book opens at the chosen mode: start from the first tab)
await page.locator('.mn-book__tabs button').first().click();
await page.waitForTimeout(800);
const seen = new Set();
for (let i = 0; i < 9; i++) {
  const spread = await page.locator('.mn-book__pages').getAttribute('data-page');
  if (seen.has(spread)) break;
  seen.add(spread);
  await page.waitForTimeout(700);
  // anything whose words reach past its own place, or past the page
  const over = await page.evaluate(() => {
    const book = document.querySelector('.mn-book__pages').getBoundingClientRect();
    const found = [];
    for (const el of document.querySelectorAll('.mn-book__pages p, .mn-book__pages h3, .mn-book__pages dd')) {
      const b = el.getBoundingClientRect();
      const box = (el.closest('li, .mn-keys dl div') ?? el.parentElement).getBoundingClientRect();
      if (el.scrollHeight > el.clientHeight + 1 || b.bottom > book.bottom + 1 || b.bottom > box.bottom + 1 || b.right > book.right + 1)
        found.push(`${el.tagName.toLowerCase()} "${el.innerText.replace(/\s+/g, ' ').slice(0, 40)}" by ${Math.round(Math.max(b.bottom - Math.min(book.bottom, box.bottom), el.scrollHeight - el.clientHeight))}px`);
    }
    return found;
  });
  for (const o of over) problems.push(`${spread}: ${o}`);
  console.log(`${spread}: ${over.length ? 'OVER ' + over.join('; ') : 'fits'}`);
  await shot(`${String(seen.size).padStart(1, '0')}_${spread}`);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(500);
}
console.log('problems', JSON.stringify(problems));
await browser.close();
