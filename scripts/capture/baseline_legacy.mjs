#!/usr/bin/env node
/**
 * Baseline capture of the pre-overhaul client, on the local GPU.
 *
 * Drives the installed Chrome through the old UI (title, lobby, wardrobe, a solo
 * table) and saves one PNG per screen to captures/baseline/.
 *
 * Usage: node scripts/capture/baseline_legacy.mjs [--url http://127.0.0.1:8787] [--stage N] [--dump]
 */
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const BASE_URL = argOf('--url', 'http://127.0.0.1:8787');
const OUT_DIR = path.join(ROOT, argOf('--out', 'captures/baseline'));
const MAX_STAGE = Number(argOf('--stage', '99'));
const DUMP = args.includes('--dump');

fs.mkdirSync(OUT_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function dumpButtons(page, label) {
  if (!DUMP) return;
  const rows = await page.evaluate(() =>
    [...document.querySelectorAll('button, input, [role="tab"]')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })
      .slice(0, 60)
      .map((el) => {
        const text = (el.innerText || el.getAttribute('placeholder') || el.getAttribute('aria-label') || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 46);
        return `${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 2).join('.')} | ${text}${el.disabled ? ' [disabled]' : ''}`;
      }),
  );
  console.log(`\n--- ${label} (${rows.length} controls)`);
  for (const r of rows) console.log('   ', r);
}

async function shot(page, name) {
  const file = path.join(OUT_DIR, `${name}.png`);
  await page.screenshot({ path: file });
  console.log('saved', path.relative(ROOT, file));
}

async function clickByText(page, pattern, opts = {}) {
  const loc = page.locator('button', { hasText: pattern }).first();
  await loc.waitFor({ state: 'visible', timeout: opts.timeout ?? 8000 });
  await loc.click();
}

const browser = await launchChrome({
  channel: 'chrome',
  headless: true,
  args: [
    '--disable-blink-features=AutomationControlled',
    '--ignore-gpu-blocklist',
    '--enable-gpu',
    '--use-angle=d3d11',
    '--autoplay-policy=no-user-gesture-required',
  ],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const consoleErrors = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200));
});
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${String(e).slice(0, 200)}`));

try {
  await page.goto(`${BASE_URL}/?old`, { waitUntil: 'load' });
  const gpu = await page.evaluate(() => {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return 'no webgl';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'renderer hidden';
  });
  console.log('WebGL renderer:', gpu);
  console.log('navigator.webdriver:', await page.evaluate(() => navigator.webdriver));

  // Stage 1: title / sign-in screen over the live 3D diorama
  await sleep(6000);
  await shot(page, '01_title');
  await dumpButtons(page, 'title');
  if (MAX_STAGE < 2) throw new Error('stop');

  // Stage 2: register a throwaway account, pass the comic intro, land in the lobby
  const user = `base_${Date.now().toString(36)}`;
  await clickByText(page, /注册|Register|Sign ?Up|新/i).catch(() => {});
  const inputs = page.locator('input');
  await inputs.nth(0).fill(user);
  await inputs.nth(1).fill('Baseline_pw_1');
  await page.locator('button[type="submit"]').first().click();
  await sleep(3500);
  await dumpButtons(page, 'after register');
  await shot(page, '02a_after_register');
  for (let i = 0; i < 8; i++) {
    const closer = page.locator('button', { hasText: /入座|开局|跳过|Skip|Take a Seat|Start|知道|Got it|完成|Done/i }).first();
    if (!(await closer.isVisible().catch(() => false))) break;
    await closer.click().catch(() => {});
    await sleep(700);
  }
  await sleep(2500);
  await shot(page, '02_lobby');
  await dumpButtons(page, 'lobby');
  if (MAX_STAGE < 3) throw new Error('stop');

  // Stage 3: wardrobe
  const blades = page.locator('.ol-menu-blade');
  const bladeCount = await blades.count();
  console.log('menu blades:', bladeCount);
  if (bladeCount > 1) {
    await blades.nth(1).click();
    await sleep(4500);
    await shot(page, '03_wardrobe');
    await dumpButtons(page, 'wardrobe');
    await page.keyboard.press('Escape');
    await sleep(600);
    const closeBtn = page.locator('.modal-card button', { hasText: /关闭|Close|返回|Back|×|✕/i }).first();
    if (await closeBtn.isVisible().catch(() => false)) await closeBtn.click();
    await sleep(800);
  }
  if (MAX_STAGE < 4) throw new Error('stop');

  // Stage 4: play lobby -> solo vs 3 AI
  await blades.nth(0).click();
  await sleep(1500);
  await shot(page, '04a_play_lobby');
  await dumpButtons(page, 'play lobby');
  const soloTab = page.locator('.ol-entry-tab-btn').nth(1);
  if (await soloTab.isVisible().catch(() => false)) await soloTab.click();
  await sleep(600);
  await page.locator('.ol-entry-body .ol-launch-blade:visible').first().click();
  await sleep(9000);
  await shot(page, '04_table');
  await dumpButtons(page, 'table');
  if (MAX_STAGE < 5) throw new Error('stop');

  // Stage 5: play until a reveal and a phone check have each been seen (bounded)
  let sawReveal = false;
  let sawPhone = false;
  let sawEnd = false;
  const deadline = Date.now() + 240000;
  let turnShots = 0;
  while (Date.now() < deadline && !(sawReveal && sawPhone && sawEnd)) {
    const state = await page.evaluate(() => ({
      reveal: !!document.querySelector('.reveal-cards'),
      phone: !!document.querySelector('.phone-overlay, .phone-device'),
      end: !!document.querySelector('.end-actions'),
      cards: document.querySelectorAll('.hand-fan button:not([disabled])').length,
      canPlayTurn: !!document.querySelector('.btn-play-seal'),
    }));
    if (state.reveal && !sawReveal) {
      await sleep(900);
      await shot(page, '05_reveal');
      sawReveal = true;
    }
    if (state.phone && !sawPhone) {
      await sleep(1200);
      await shot(page, '06_phone');
      await dumpButtons(page, 'phone');
      sawPhone = true;
    }
    if (state.phone) {
      const app = page.locator('.app-icon-btn:not([disabled])').first();
      if (await app.isVisible().catch(() => false)) await app.click().catch(() => {});
    }
    if (state.end && !sawEnd) {
      await sleep(1500);
      await shot(page, '07_match_end');
      sawEnd = true;
      break;
    }
    // On our turn: call the bluff when possible, otherwise play the first card.
    const call = page.locator('.btn-liar-slam:not([disabled])').first();
    if (await call.isEnabled().catch(() => false)) {
      await call.click().catch(() => {});
    } else if (state.cards > 0) {
      await page.locator('.hand-fan button:not([disabled])').first().click().catch(() => {});
      await sleep(400);
      if (turnShots === 0) {
        await shot(page, '04b_my_turn_card_selected');
        turnShots++;
      }
      const play = page.locator('.btn-play-seal:not([disabled])').first();
      if (await play.isEnabled().catch(() => false)) await play.click().catch(() => {});
    }
    await sleep(1200);
  }
  console.log(`reveal=${sawReveal} phone=${sawPhone} end=${sawEnd}`);
} catch (err) {
  if (String(err.message) !== 'stop') {
    console.error('capture failed:', err.message);
    await shot(page, 'zz_failure').catch(() => {});
    process.exitCode = 1;
  }
} finally {
  if (consoleErrors.length) console.log('console errors:', consoleErrors.slice(0, 6));
  await browser.close();
}
