#!/usr/bin/env node
/**
 * Browser end-to-end suite for the old look of Who Stays Tonight / 下班别走 (`?old` in the address), on a real headless
 * Chrome with WebGL. The new look, which is what the address alone brings up, has its own checks: scripts/capture/v2_*.mjs.
 *
 *   Self check (--self-check): the browser starts, WebGL works, phone emulation and touch work.
 *   Suite 1, desktop 1440x900: sign-up and the story window, the lobby in both languages, the
 *     wardrobe with its 3D preview (buy and equip), rankings, career, friends (request, accept,
 *     host and invite), a solo card match against 3 AI seats (play a card, chat, quick emoji),
 *     and a solo dice match (raise the bid).
 *   Suite 2, phone 390x844 then 844x390: the rotate-your-phone gate, log-in, a solo match by
 *     touch (camera drag does not scroll the page, tap a card), and the compact landscape layout.
 *   On every screen: no uncaught script errors and no 3D model that failed to load.
 *
 * Usage:
 *   node scripts/test_browser_e2e.mjs [--url http://127.0.0.1:8788] [--port 8795]
 *                                     [--shots-dir <folder>] [--self-check]
 *   Without --url it starts scripts/e2e_local_server.mjs on --port and stops it at the end.
 *   The server serves the built client in dist/client; this test does not rebuild it.
 *
 * Browser: playwright-core from this repo's package.json drives the Google Chrome installed on
 * this machine (the same launch as scripts/capture/). CHROMIUM_BIN names another Chromium program.
 *
 * The AI seats take their time, like people. AI_PACE (default 0.2, five times faster, as in the
 * other end-to-end scripts) sets their pace; every wait on an AI seat is computed from it.
 * With --url, set AI_PACE to the pace of that server.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { chromium } from 'playwright-core';
import { launchChrome } from './capture/chrome.mjs';

import { IS_WINDOWS, PROJECT_ROOT, runEsbuild, tmpPath } from './platform_support.mjs';

process.env.AI_PACE ??= '0.2';

/** What the address asks for: this suite covers the game's old look. */
const OLD_LOOK = '/?old';

// =============================================================================
// The interface this test knows: every selector and every text, in one table.
// When the interface changes, this table is what to update.
// =============================================================================

const UI = {
  /** Keys the client keeps in localStorage. */
  storage: { token: 'ol_token', comicSeen: 'ol_comic_intro_seen', lang: 'ol_lang' },

  /** The 3D scene behind every screen. */
  scene: { canvas: '.canvas-bg canvas' },

  /** The window event the client fires for every act of an AI seat (client/src/App.tsx). */
  seatActEvent: 'seat-act',

  auth: {
    panel: '.auth-panel',
    langButtons: '.lang-toggle button',
    langEnglish: 'EN',
    tabs: '.auth-panel .tab-row button', // [0] log in, [1] sign up
    username: '.auth-form input:not([type="password"])',
    password: '.auth-form input[type="password"]',
    submit: '.auth-form button[type="submit"]',
  },

  /** What every pop-up window shares. */
  modal: {
    backdrop: '.modal-backdrop',
    card: '.modal-backdrop .modal-card',
    close: 'button[aria-label="Close"]',
    tabs: '.tab-row button',
  },

  /** The story and rules window that opens after sign-up. */
  story: {
    marks: ['Story', 'Prologue', '剧情', '序章'],
    panels: 'svg[role="img"]',
    panelCount: 4,
    tabCount: 2, // [0] four-panel comic, [1] rules
    rulesMarks: ['1/7', 'Slack'],
    enter: ['Enter Office', '进入办公室', 'Clock In', '入座开局', '上桌开局', '打卡入座'],
    /** On the phone the window may also be closed with one of these. */
    dismiss: ['Take a Seat', 'Enter Office', '入座开局', '上桌开局', '进入办公室', '✕'],
  },

  lobby: {
    shell: '.ol-lobby-shell',
    title: '.ol-lobby-shell h1',
    titleChinese: '下班别走',
    titleEnglish: 'Who Stays Tonight',
    langToggle: ['EN/中', '中/EN'],
    menuButton: '.ol-menu-blade',
    wardrobe: ['Shop', 'Characters & Skins', 'WARDROBE', 'Wardrobe', '角色与装扮', '角色装扮'],
    rankings: ['Rankings', 'RANKINGS', 'Leaderboard', '排行榜', '段位榜'],
    career: ['Career', 'CAREER', '个人战绩', '生涯档案'],
    friends: ['Friends', 'FRIENDS', '好友同桌', '好友开黑'],
    play: ['PLAY', '开始游戏', '开始入局', '选择玩法'],
    entryTab: '.ol-entry-tab-btn',
    soloTab: ['Solo Practice', 'Solo', '单人练手', '单机演练', '单机'],
    difficulty: '.diff-btn',
    difficultyCount: 4,
    activeClass: 'active',
    modes: '.ol-mode-grid button', // classic, trap card, quick brawl, dice
    modeCount: 4,
    diceMode: ['🎲', 'Dice', '摇骰', 'MOD-04'],
    startSolo: ['START SOLO', 'Start Solo', '立即开局', '立即入座开局', 'vs 3'],
  },

  wardrobe: {
    root: '.shop-modal',
    preview: '.avatar-preview-frame canvas',
    previewFrame: '.avatar-preview-frame',
    loadingText: '3D LOADING...',
    errorText: '3D Asset Unavailable',
    characters: '.char-grid button.char-tile',
    characterCount: 8,
    secondCharacterNames: ['Vera', '温宁', 'Mia Dawn'],
    characterBar: '.char-action-bar',
    outfits: '.outfit-grid .outfit-card',
    outfitCount: 5,
    buy: '.outfit-card button.btn-primary',
    equip: '.outfit-grid button.btn-secondary',
    equipTexts: ['Equip', '换上', '穿戴'],
    equipped: '.outfit-card.equipped',
  },

  rankings: {
    mark: '🏆',
    loadingTexts: ['Loading rankings', '正在拉取'],
    tabCount: 2, // [0] global, [1] regional
    regionPicker: 'select',
  },

  career: {
    marks: ['Corporate Career', '个人战绩', '社畜生涯档案'],
    grades: ['P1', 'P2', 'P3', 'M1', 'M2', 'CTO'],
    figures: ['Total Matches', 'Escaped On Time', 'Win Rate', 'Overtime Survival Rate', 'Overtime Pay', 'Collection Progress'],
  },

  friends: {
    mark: '👥',
    nameInput: 'form input[type="text"]',
    addButton: 'form button[type="submit"]',
    sentTexts: ['sent', '已向'], // compared in lower case
    refresh: ['↻'],
    hostAndInvite: ['Host & Invite', 'Create & Invite', '建房并邀请', '开房并拉人'],
    roomCodeButton: ['🔑'],
  },

  table: {
    root: '.hud-root',
    top: '.hud-top',
    seats: '.hud-root .seat-strip .seat-chip',
    seatStrip: '.seat-strip',
    aiMark: 'AI',
    centerBanner: '.hud-root .center-banner',
    endBanner: '.end-banner',
    leave: ['Lobby', '返回大厅', '←'],
    dock: '.hand-dock',
    actionBar: '.hand-dock .action-bar',
    handCards: '.hand-fan button.hand-card',
    handCardsEnabled: '.hand-fan button.hand-card:not([disabled])',
    /** A card that is what the round asks for: playing it is no lie, so nobody can catch the player with it. */
    handCardsHonest: '.hand-fan button.hand-card.is-role-real:not([disabled])',
    handCardsSelected: '.hand-fan button.hand-card.selected',
    anyHandCard: '.hand-card',
    playSelected: ['Play Selected', 'PLAY ·', '出牌', '甩出选中牌', 'PLAY', '扣牌甩出'],
    playedTexts: ['threw', '甩出'],
    chatToggle: ['💬', 'Chat', '聊天'],
    chatToggleFallback: '.micro-chat-toggle, .chat-toggle-btn',
    chatInput: '.hud-root input[maxlength="120"]',
    emojiFire: '.hud-root button[title="🔥"]',
    emojiSweat: '.hud-root button[title="😅"]',
    floatingAnimations: ['olFloatBubble', 'olChipFloat'],
    /** When the player is caught: the phone with its unread messages. */
    phoneApp: '.phone-overlay button.app-icon-btn:not([disabled])',
    /** When the player must pick who opens a message. */
    pickTargetButtons: '.center-banner button:not([disabled])',
    pickTargetTexts: ['Force Check', '点名查手机'],
  },

  dice: {
    drinkMark: '🧪',
    actionsEnabled: '.hand-dock .action-bar button:not([disabled])',
    dieGridStyle: 'repeat(3, 1fr)', // a die is drawn as a 3x3 grid of pips
    dieCells: 9,
    diceCount: 5,
    stepperPlus: '.hand-dock button:not([disabled])', // the one whose whole text is "+"
    raiseBid: ['Raise Bid', '往上叫点', '加注喊价'],
    openCups: ['OPEN CUPS', 'CALL LIAR', '不信，开盅', '开骰质疑'],
    bidPill: '.hud-top .target-pill',
    bidMark: '×',
  },

  /** The "turn your phone" gate. */
  rotateGate: '.landscape-lock-overlay',
};

const SHOTS = [
  '01_pc_comic_intro.png',
  '02_pc_lobby.png',
  '03_pc_shop_3d.png',
  '04_pc_leaderboard.png',
  '05_pc_friends_room.png',
  '06_pc_table_cards_chat.png',
  '07_pc_table_dice.png',
  '08_mobile_portrait_lobby.png',
  '09_mobile_portrait_game.png',
  '10_mobile_landscape_game.png',
];

const DESKTOP = { width: 1440, height: 900 };
const PHONE_PORTRAIT = { width: 390, height: 844 };
const PHONE_LANDSCAPE = { width: 844, height: 390 };
const PHONE_USER_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';

const DEFAULT_PORT = 8795;
const DEFAULT_SHOTS_DIR = tmpPath('overtime_e2e_shots');

// =============================================================================
// Waits. Nothing here is tuned to instant bots: the waits on AI seats come from AI_PACE.
// =============================================================================

/** Limits of the rules engine and of the bots, read from shared/ so they cannot drift. */
async function loadSharedFacts() {
  const entryTs = `
    export { BOT_THINK_LIMITS, parseBotPace } from './shared/botPersona.ts';
    export { SEAT_ACTS } from './shared/protocol.ts';
    export { ROUND_INTRO_MS, REVEAL_DELAY_MS, PHONE_BOMB_DELAY_MS } from './shared/constants.ts';
  `;
  const bundledJs = runEsbuild(
    ['--bundle', '--format=esm', '--platform=neutral', '--loader:.ts=ts', '--resolve-extensions=.ts,.js'],
    { cwd: PROJECT_ROOT, input: entryTs, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 },
  );
  return import(`data:text/javascript;base64,${Buffer.from(bundledJs, 'utf8').toString('base64')}`);
}

function buildTimeouts(shared) {
  const pace = shared.parseBotPace(process.env.AI_PACE);
  const bot = shared.BOT_THINK_LIMITS;
  // One trip round the table before the player may act: three AI seats play at their slowest; one of
  // them is caught, opens a message at its slowest, and the next round is dealt.
  const oneTrip =
    3 * bot.play.max * pace +
    bot.phone.max * pace +
    shared.REVEAL_DELAY_MS +
    shared.PHONE_BOMB_DELAY_MS +
    shared.ROUND_INTRO_MS;
  return {
    pace,
    page: 30_000, // a page load
    screen: 15_000, // a screen or a window appears, a request to the server comes back
    model: 20_000, // a 3D character loads and draws
    step: 8_000, // the direct effect of one click
    seats: 20_000, // a table is created and the four seats show
    turn: Math.round(2 * oneTrip + 10_000), // until it is the player's turn (two trips and a margin)
    firstAct: Math.round(shared.ROUND_INTRO_MS + bot.play.max * pace + 10_000), // until an AI seat does anything
  };
}

// =============================================================================
// Reporter
// =============================================================================

class Reporter {
  constructor() {
    this.passed = [];
    this.screenshots = [];
    this.notes = [];
    this.skipped = [];
  }

  ok(label) {
    this.passed.push(label);
    console.log(`  [PASS] ${label}`);
  }

  check(cond, label, detail = '') {
    if (!cond) {
      const msg = `ASSERTION FAILED: ${label}${detail ? ` (${detail})` : ''}`;
      console.error(`  [FAIL] ${msg}`);
      throw new Error(msg);
    }
    this.ok(label);
  }

  note(text) {
    this.notes.push(text);
    console.log(`  [NOTE] ${text}`);
  }

  /** A step the page gave no chance to do. It is said aloud, so that silence is not read as coverage. */
  skip(text) {
    this.skipped.push(text);
    console.log(`  [SKIP] ${text}`);
  }

  async shot(page, shotsDir, filename) {
    fs.mkdirSync(shotsDir, { recursive: true });
    const dest = path.join(shotsDir, filename);
    await page.screenshot({ path: dest });
    const size = fs.existsSync(dest) ? fs.statSync(dest).size : 0;
    if (size < 1024) throw new Error(`Screenshot failed or empty: ${dest}`);
    this.screenshots.push(dest);
    console.log(`  [SHOT] Saved ${dest} (${size.toLocaleString('en-US')} bytes)`);
    return dest;
  }
}

// =============================================================================
// Script errors and failed 3D models
// =============================================================================

const GLB_URL = /\.glb(\?|$)/i;

class ConsoleAndAssetGuard {
  constructor(page) {
    this.scriptErrors = [];
    this.modelErrors = [];
    this.modelsLoaded = 0;

    page.on('pageerror', (err) => {
      // Uncaught exceptions and unhandled promise rejections.
      this.scriptErrors.push(String(err && err.stack ? err.stack : err));
    });
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      const text = msg.text();
      const low = text.toLowerCase();
      if (low.includes('favicon.ico') && low.includes('404')) return;
      if (low.includes('.glb') && (low.includes('404') || low.includes('failed to load') || low.includes('err_'))) {
        this.modelErrors.push(text);
      } else if (['uncaught', 'typeerror', 'referenceerror', 'syntaxerror'].some((k) => low.includes(k))) {
        this.scriptErrors.push(text);
      } else if (low.includes('.glb')) {
        this.modelErrors.push(text);
      }
    });
    page.on('response', (res) => {
      const url = res.url();
      const type = res.request().resourceType();
      if (GLB_URL.test(url)) {
        if (res.status() >= 400) this.modelErrors.push(`${res.status()} ${url}`);
        else this.modelsLoaded += 1;
      } else if ((type === 'script' || type === 'image') && res.status() >= 400 && !url.includes('favicon.ico')) {
        this.scriptErrors.push(`Resource error: ${res.status()} ${url}`);
      }
    });
    page.on('requestfailed', (req) => {
      const failure = req.failure()?.errorText ?? '';
      // A request cut short by leaving the page is not a failed asset.
      if (failure.includes('ERR_ABORTED')) return;
      const url = req.url();
      const type = req.resourceType();
      if (GLB_URL.test(url)) this.modelErrors.push(`NETWORK_ERR ${url}: ${failure}`);
      else if ((type === 'script' || type === 'image') && !url.includes('favicon.ico')) {
        this.scriptErrors.push(`Resource error: ${url}: ${failure}`);
      }
    });
  }

  /** Asserts that nothing went wrong since the last call, and starts counting again. */
  drainAndAssert(context, reporter) {
    const scriptErrors = this.scriptErrors.splice(0);
    const modelErrors = this.modelErrors.splice(0);
    const loaded = this.modelsLoaded;
    this.modelsLoaded = 0;
    reporter.check(scriptErrors.length === 0, `[${context}] Zero uncaught JS exceptions`, scriptErrors.slice(0, 3).join('; '));
    reporter.check(modelErrors.length === 0, `[${context}] Zero failed .glb HTTP 404s (${loaded} .glb loaded since the last check)`, modelErrors.slice(0, 3).join('; '));
  }
}

// =============================================================================
// Small helpers over Playwright
// =============================================================================

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function anyOf(texts) {
  return new RegExp(texts.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'));
}

function exactly(texts) {
  return new RegExp(`^\\s*(?:${texts.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\s*$`);
}

/** The first visible button under `root` whose text holds one of `texts`. */
function buttonWith(root, texts, { enabledOnly = true } = {}) {
  return root
    .locator(enabledOnly ? 'button:not([disabled])' : 'button')
    .filter({ hasText: anyOf(texts), visible: true })
    .first();
}

/** Waits for something and names it when it does not come. */
async function need(desc, timeoutMs, action) {
  try {
    return await action(timeoutMs);
  } catch (err) {
    const short = String(err?.message ?? err).split('\n')[0];
    throw new Error(`Timed out after ${(timeoutMs / 1000).toFixed(1)}s waiting for ${desc} (${short})`);
  }
}

/** Calls `probe` until it returns something truthy. For conditions that span the page and the server. */
async function until(desc, timeoutMs, probe, intervalMs = 200) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const value = await probe();
      if (value) return value;
    } catch (err) {
      lastErr = err;
    }
    await sleep(intervalMs);
  }
  const detail = lastErr ? ` (last error: ${String(lastErr.message).split('\n')[0]})` : '';
  throw new Error(`Timed out after ${(timeoutMs / 1000).toFixed(1)}s waiting for ${desc}${detail}`);
}

async function isThere(locator, timeoutMs) {
  try {
    await locator.waitFor({ state: 'visible', timeout: timeoutMs });
    return true;
  } catch {
    return false;
  }
}

/**
 * Clicks like a person. If the element never comes to rest or stays covered, it clicks through
 * script as the old test did, and says so in the report.
 */
async function click(locator, reporter, what) {
  await locator.scrollIntoViewIfNeeded({ timeout: 5_000 }).catch(() => {});
  try {
    await locator.click({ timeout: 5_000 });
  } catch (err) {
    await locator.evaluate((el) => el.click());
    reporter?.note(`${what ?? 'an element'} was clicked through script: ${String(err.message).split('\n')[0]}`);
  }
}

async function textOf(locator) {
  return (await locator.innerText()).replace(/\s+/g, ' ');
}

/** The pop-up window whose text holds one of `marks`. */
function modalWith(page, marks) {
  return page.locator(UI.modal.card).filter({ hasText: anyOf(marks), visible: true }).first();
}

async function waitModalsGone(page, desc, timeoutMs) {
  await need(desc, timeoutMs, (t) => page.waitForFunction((sel) => document.querySelectorAll(sel).length === 0, UI.modal.backdrop, { timeout: t }));
}

async function api(baseUrl, pathname, { method = 'GET', token = null, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(baseUrl.replace(/\/$/, '') + pathname, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(12_000),
  });
  const raw = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${method} ${pathname}: ${raw}`);
  return raw ? JSON.parse(raw) : {};
}

/** Waits until the 3D character preview inside `scopeSelector` has loaded and has a live drawing surface. */
async function waitForTurntable(page, scopeSelector, timeoutMs) {
  const handle = await need(`3D turntable canvas in ${scopeSelector}`, timeoutMs, (t) =>
    page.waitForFunction(
      ({ scopeSel, w }) => {
        const scope = document.querySelector(scopeSel);
        if (!scope) return null;
        const txt = scope.innerText || '';
        if (txt.includes(w.loadingText)) return null;
        const canvas = scope.querySelector(w.preview) || scope.querySelector('canvas');
        if (!canvas) return null;
        canvas.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const rect = canvas.getBoundingClientRect();
        if (canvas.width <= 0 || canvas.height <= 0 || rect.width <= 0 || rect.height <= 0) return null;
        return {
          assetError: txt.includes(w.errorText),
          bufferWidth: canvas.width,
          bufferHeight: canvas.height,
          cssWidth: Math.round(rect.width),
          cssHeight: Math.round(rect.height),
        };
      },
      { scopeSel: scopeSelector, w: UI.wardrobe },
      { timeout: t, polling: 250 },
    ),
  );
  return handle.jsonValue();
}

/**
 * Waits until the player may act in a solo match. If the player is caught first, or must pick who
 * opens a message, it does that so that play goes on. Returns 'ready' or 'ended'.
 */
async function waitForPlayerTurn(page, mode, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const status = await page.evaluate(
      ({ isDice, t, d }) => {
        if (document.querySelector(t.endBanner)) return 'ended';
        if (document.querySelector(t.phoneApp)) return 'phone';
        const picks = Array.from(document.querySelectorAll(t.pickTargetButtons));
        if (picks.some((b) => t.pickTargetTexts.some((s) => (b.innerText || '').includes(s)))) return 'pick';
        const ready = isDice ? document.querySelectorAll(d.actionsEnabled).length : document.querySelectorAll(t.handCardsEnabled).length;
        return ready > 0 ? 'ready' : 'waiting';
      },
      { isDice: mode === 'dice', t: UI.table, d: UI.dice },
    );
    if (status === 'ready' || status === 'ended') return status;
    if (status === 'phone') {
      await page.locator(UI.table.phoneApp).first().click({ timeout: 3_000 }).catch(() => {});
    } else if (status === 'pick') {
      await page
        .locator(UI.table.pickTargetButtons)
        .filter({ hasText: anyOf(UI.table.pickTargetTexts) })
        .first()
        .click({ timeout: 3_000 })
        .catch(() => {});
    }
    await sleep(250);
  }
  throw new Error(`Timed out after ${(timeoutMs / 1000).toFixed(1)}s waiting for the player's turn in mode=${mode}`);
}

/** A finger dragged across the page, through the browser's real touch input. */
async function touchDrag(page, x0, y0, x1, y1, steps = 8) {
  const cdp = await page.context().newCDPSession(page);
  const point = (x, y) => ({ x: Math.round(x), y: Math.round(y), radiusX: 8, radiusY: 8, force: 1, id: 0 });
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(x0, y0)] });
    for (let i = 1; i <= steps; i++) {
      await sleep(25);
      const f = i / steps;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f)] });
    }
    await sleep(30);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(150);
  } finally {
    await cdp.detach().catch(() => {});
  }
}

/** Collects the acts of the AI seats that reach the page. */
async function installSeatActProbe(context) {
  await context.addInitScript((eventName) => {
    window.__olSeatActs = [];
    window.addEventListener(eventName, (ev) => {
      window.__olSeatActs.push(ev.detail);
    });
  }, UI.seatActEvent);
}

// =============================================================================
// Browser
// =============================================================================

async function launchBrowser() {
  const args = [
    '--ignore-gpu-blocklist',
    '--autoplay-policy=no-user-gesture-required',
    '--mute-audio',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    // Windows: the real GPU, as scripts/capture/ does. Elsewhere: the software renderer, for machines without one.
    ...(IS_WINDOWS
      ? ['--enable-gpu', '--use-angle=d3d11']
      : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-webgl', '--no-sandbox', '--disable-dev-shm-usage']),
  ];
  const tries = [];
  if (process.env.CHROMIUM_BIN) tries.push({ name: `CHROMIUM_BIN (${process.env.CHROMIUM_BIN})`, opts: { executablePath: process.env.CHROMIUM_BIN } });
  tries.push({ name: 'Google Chrome installed on this machine', opts: { channel: 'chrome' } });
  tries.push({ name: 'Microsoft Edge installed on this machine', opts: { channel: 'msedge' } });
  tries.push({ name: "Playwright's own Chromium", opts: {} });

  const failures = [];
  for (const attempt of tries) {
    try {
      const browser = await launchChrome({ headless: true, args, ...attempt.opts });
      return { browser, source: attempt.name };
    } catch (err) {
      failures.push(`${attempt.name}: ${String(err.message).split('\n')[0]}`);
    }
  }
  throw new Error(
    `No browser could be started. Install Google Chrome, or set CHROMIUM_BIN to a Chromium program.\n  ${failures.join('\n  ')}`,
  );
}

/** The program the browser really runs from, as the browser itself reports it. */
async function describeBrowser(browser, source) {
  let executable = 'unknown';
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto('chrome://version', { timeout: 10_000 });
    executable = (await page.locator('#executable_path').innerText({ timeout: 5_000 })).trim();
  } catch {
    /* the version page is not there in every build */
  } finally {
    await context.close();
  }
  return `${source}: version ${browser.version()}, program ${executable}`;
}

// =============================================================================
// Local server
// =============================================================================

class ManagedLocalServer {
  constructor(port) {
    this.port = port;
    this.baseUrl = `http://127.0.0.1:${port}`;
    this.proc = null;
    this.logTail = [];
  }

  async start() {
    const distIndex = path.join(PROJECT_ROOT, 'dist', 'client', 'index.html');
    const buildScript = path.join(PROJECT_ROOT, 'scripts', 'build_client.mjs');
    const serverScript = path.join(PROJECT_ROOT, 'scripts', 'e2e_local_server.mjs');

    if (!fs.existsSync(distIndex) && fs.existsSync(buildScript)) {
      console.log('[SETUP] dist/client/index.html missing; running node scripts/build_client.mjs ...');
      const { status } = await new Promise((resolve) => {
        const build = spawn(process.execPath, [buildScript], { cwd: PROJECT_ROOT, stdio: 'inherit' });
        build.once('exit', (code) => resolve({ status: code }));
      });
      if (status !== 0) throw new Error(`scripts/build_client.mjs failed (exit ${status})`);
    }
    if (fs.existsSync(distIndex)) {
      console.log(`[SETUP] Client under test: dist/client, built ${fs.statSync(distIndex).mtime.toISOString()}`);
    }

    console.log(`[SETUP] Starting local E2E server: node scripts/e2e_local_server.mjs --port ${this.port} (AI_PACE=${process.env.AI_PACE})`);
    this.proc = spawn(process.execPath, [serverScript, '--port', String(this.port)], {
      cwd: PROJECT_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });
    let exited = null;
    this.proc.once('exit', (code) => {
      exited = code ?? -1;
    });
    const keep = (chunk) => {
      for (const line of String(chunk).split(/\r?\n/)) {
        if (!line) continue;
        this.logTail.push(line);
        if (this.logTail.length > 80) this.logTail.shift();
      }
    };
    this.proc.stdout.on('data', keep);
    this.proc.stderr.on('data', keep);

    const deadline = Date.now() + 35_000;
    while (Date.now() < deadline) {
      if (exited !== null) {
        throw new Error(`e2e_local_server.mjs exited prematurely (code ${exited}):\n${this.logTail.join('\n')}`);
      }
      try {
        const res = await api(this.baseUrl, '/api/region');
        if ('region' in res) {
          console.log(`[SETUP] Server READY (${this.baseUrl} | region=${res.region})`);
          return this.baseUrl;
        }
      } catch {
        /* not up yet */
      }
      await sleep(300);
    }
    await this.stop();
    throw new Error(`Timed out waiting for e2e_local_server.mjs on ${this.baseUrl}\n${this.logTail.join('\n')}`);
  }

  async stop() {
    const proc = this.proc;
    this.proc = null;
    if (!proc || proc.exitCode !== null) return;
    await new Promise((resolve) => {
      const hard = setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch {
          /* gone */
        }
        resolve();
      }, 5_000);
      proc.once('exit', () => {
        clearTimeout(hard);
        resolve();
      });
      try {
        // The server ends its own SQLite helper; on Windows the helper ends when its input closes.
        proc.kill('SIGTERM');
      } catch {
        clearTimeout(hard);
        resolve();
      }
    });
  }
}

// =============================================================================
// Self check (--self-check)
// =============================================================================

async function runSelfCheck(browser, reporter) {
  console.log('=== Running Headless Chrome + WebGL + Phone Touch Self-Check ===');
  const context = await browser.newContext({
    viewport: PHONE_PORTRAIT,
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  try {
    const page = await context.newPage();
    const guard = new ConsoleAndAssetGuard(page);
    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>SelfCheck</title>
  <style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;}#c{width:320px;height:240px;touch-action:none;}</style>
</head>
<body>
  <canvas id="c" width="320" height="240"></canvas>
  <script>
    window.__touches = 0;
    const c = document.getElementById('c');
    c.addEventListener('pointerdown', () => { window.__touches += 1; });
    c.addEventListener('pointermove', () => { window.__touches += 1; });
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (gl) {
      gl.clearColor(0.1, 0.5, 0.8, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      window.__glRenderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    } else {
      window.__glRenderer = null;
    }
  </script>
</body>
</html>`;
    await page.goto('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    const renderer = await page.evaluate(() => window.__glRenderer);
    reporter.check(Boolean(renderer), `Headless Chrome WebGL context active (renderer: ${renderer})`);

    const portrait = await page.evaluate(() => [window.innerWidth, window.innerHeight]);
    reporter.check(
      portrait[0] === PHONE_PORTRAIT.width && portrait[1] === PHONE_PORTRAIT.height,
      `Phone portrait viewport applied (${portrait[0]}x${portrait[1]})`,
    );

    await touchDrag(page, 80, 80, 180, 100, 5);
    const touches = await page.evaluate(() => window.__touches);
    reporter.check(touches >= 2, `Touch drag triggered pointer events (count=${touches})`);

    await page.setViewportSize(PHONE_LANDSCAPE);
    const landscape = await page.evaluate(() => [window.innerWidth, window.innerHeight]);
    reporter.check(
      landscape[0] === PHONE_LANDSCAPE.width && landscape[1] === PHONE_LANDSCAPE.height,
      `Phone short landscape viewport applied (${landscape[0]}x${landscape[1]})`,
    );

    guard.drainAndAssert('self-check', reporter);
  } finally {
    await context.close();
  }
}

// =============================================================================
// Steps both suites use
// =============================================================================

/** From the lobby's first screen to the solo tab of the play screen, where the level, the mode and the start button are. */
async function openSoloEntry(page, reporter) {
  const playNav = buttonWith(page, UI.lobby.play);
  if (await isThere(playNav, 3_000)) await click(playNav, reporter, 'the PLAY entry');
  const soloTab = page.locator(UI.lobby.entryTab).filter({ hasText: anyOf(UI.lobby.soloTab), visible: true }).first();
  if (await isThere(soloTab, 3_000)) await click(soloTab, reporter, 'the solo tab');
}

async function waitForSeats(page, T, desc) {
  await need(desc, T.seats, (t) =>
    page.waitForFunction(({ sel }) => document.querySelectorAll(sel).length === 4, { sel: UI.table.seats }, { timeout: t }),
  );
}

async function leaveTable(page, reporter, T, desc) {
  const leave = buttonWith(page.locator(UI.table.top), UI.table.leave);
  await need('the leave button of the table', T.step, (t) => leave.waitFor({ state: 'visible', timeout: t }));
  await click(leave, reporter, 'the leave button');
  await need(desc, T.screen, (t) => page.locator(UI.lobby.shell).waitFor({ state: 'visible', timeout: t }));
}

// =============================================================================
// Suite 1: desktop, 1440x900
// =============================================================================

async function runSuiteDesktop(browser, baseUrl, shotsDir, reporter, T, shared) {
  console.log(`\n=== Suite 1: PC Desktop Full Flow (${DESKTOP.width}x${DESKTOP.height}, Mouse + WebGL) ===`);
  const tag = Math.random().toString(36).slice(2, 8);
  const user1 = `pc_boss_${tag}`;
  const user2 = `pc_pal_${tag}`;
  const password = 'Overtime123!';

  const context = await browser.newContext({ viewport: DESKTOP, deviceScaleFactor: 1 });
  await installSeatActProbe(context);
  const page = await context.newPage();
  const guard = new ConsoleAndAssetGuard(page);
  try {
    await page.goto(`${baseUrl}${OLD_LOOK}`, { waitUntil: 'load', timeout: T.page });
    await need('Auth screen', T.screen, (t) => page.locator(UI.auth.panel).waitFor({ state: 'visible', timeout: t }));

    // The 3D office behind the sign-in screen fills the window.
    const bg = await (
      await need('3D office background canvas (1440x900)', T.screen, (t) =>
        page.waitForFunction(
          ({ sel, w, h }) => {
            const c = document.querySelector(sel);
            if (!c || c.clientWidth !== w || c.clientHeight !== h || c.width <= 0) return null;
            return { cw: c.clientWidth, ch: c.clientHeight, bw: c.width, bh: c.height };
          },
          { sel: UI.scene.canvas, w: DESKTOP.width, h: DESKTOP.height },
          { timeout: t },
        ),
      )
    ).jsonValue();
    reporter.ok(`3D OfficeScene background WebGL canvas mounted (${JSON.stringify(bg)})`);

    await click(page.locator(UI.auth.langButtons).filter({ hasText: exactly([UI.auth.langEnglish]) }).first(), reporter, 'the EN button');

    // Sign up.
    const authTabs = page.locator(UI.auth.tabs);
    reporter.check((await authTabs.count()) >= 2, 'Auth Login/Register tabs present');
    await click(authTabs.nth(1), reporter, 'the sign-up tab');
    await page.locator(UI.auth.username).fill(user1);
    await page.locator(UI.auth.password).fill(password);
    await click(page.locator(UI.auth.submit), reporter, 'the sign-up button');

    // 1. The story window opens by itself after the first sign-up.
    const story = modalWith(page, UI.story.marks);
    await need('story window opening after sign-up', T.screen, (t) => story.waitFor({ state: 'visible', timeout: t }));
    reporter.ok(`Registered User 1 (${user1}) & verified ComicIntroModal auto-opened`);

    const panelCount = await story.locator(UI.story.panels).count();
    reporter.check(panelCount === UI.story.panelCount, `ComicIntroModal 4-Panel Comic tab renders ${UI.story.panelCount} SVG panels (got ${panelCount})`);

    const storyTabs = story.locator(UI.modal.tabs);
    reporter.check((await storyTabs.count()) === UI.story.tabCount, `ComicIntroModal has ${UI.story.tabCount} tabs (Comic & Rules)`);
    await click(storyTabs.nth(1), reporter, 'the rules tab');
    await need('rules tab content', T.step, (t) =>
      page.waitForFunction(
        ({ sel, marks }) => {
          const cards = Array.from(document.querySelectorAll(sel));
          return cards.some((el) => marks.every((m) => (el.innerText || '').includes(m)));
        },
        { sel: UI.modal.card, marks: UI.story.rulesMarks },
        { timeout: t },
      ),
    );
    reporter.ok("Switched ComicIntroModal to '4 Modes & Rules' tab & verified rules/apps/tiers");

    await click(storyTabs.nth(0), reporter, 'the comic tab');
    await need('four comic panels again', T.step, (t) => story.locator(UI.story.panels).nth(UI.story.panelCount - 1).waitFor({ state: 'visible', timeout: t }));
    reporter.check((await story.locator(UI.story.panels).count()) === UI.story.panelCount, `ComicIntroModal shows its ${UI.story.panelCount} panels again after switching back`);
    await reporter.shot(page, shotsDir, SHOTS[0]);

    const enter = buttonWith(story, UI.story.enter);
    await click((await isThere(enter, 1_000)) ? enter : story.locator(UI.modal.close).first(), reporter, 'the story window close button');
    await waitModalsGone(page, 'story window closed', T.step);

    // 2. Lobby: live 3D scene, and both languages.
    const shell = page.locator(UI.lobby.shell);
    await need('Lobby', T.screen, (t) => shell.waitFor({ state: 'visible', timeout: t }));
    const diorama = await (
      await need('lobby 3D scene canvas', T.screen, (t) =>
        page.waitForFunction(
          (sel) => {
            const c = document.querySelector(sel);
            if (!c || c.width <= 0 || c.height <= 0) return null;
            return { bw: c.width, bh: c.height };
          },
          UI.scene.canvas,
          { timeout: t },
        ),
      )
    ).jsonValue();
    reporter.check(diorama.bw > 0 && diorama.bh > 0, `Level-1 Main Title 3D Diorama WebGL canvas live (${diorama.bw}x${diorama.bh})`);

    const langToggle = buttonWith(shell, UI.lobby.langToggle);
    reporter.check(await isThere(langToggle, T.step), 'Lobby bilingual toggle button found');
    const title = page.locator(UI.lobby.title).first();
    await click(langToggle, reporter, 'the language toggle');
    await need(`lobby title in Chinese (${UI.lobby.titleChinese})`, T.step, (t) =>
      page.locator(UI.lobby.title).filter({ hasText: UI.lobby.titleChinese }).first().waitFor({ state: 'visible', timeout: t }),
    );
    await click(buttonWith(shell, UI.lobby.langToggle), reporter, 'the language toggle');
    await need(`lobby title in English (${UI.lobby.titleEnglish})`, T.step, (t) =>
      page.locator(UI.lobby.title).filter({ hasText: UI.lobby.titleEnglish }).first().waitFor({ state: 'visible', timeout: t }),
    );
    reporter.ok(`Verified Lobby bilingual live switch (EN <-> 中文), title now "${await textOf(title)}"`);
    await reporter.shot(page, shotsDir, SHOTS[1]);
    guard.drainAndAssert('pc-lobby', reporter);

    // 3. Wardrobe: pick a character, the 3D preview follows, buy and equip.
    const wardrobeBtn = buttonWith(shell, UI.lobby.wardrobe);
    reporter.check(await isThere(wardrobeBtn, T.step), 'Lobby Shop button found');
    await click(wardrobeBtn, reporter, 'the wardrobe button');
    const wardrobe = page.locator(UI.wardrobe.root).first();
    await need('wardrobe window', T.step, (t) => wardrobe.waitFor({ state: 'visible', timeout: t }));
    const turntable = await waitForTurntable(page, UI.wardrobe.root, T.model);
    reporter.check(
      !turntable.assetError && turntable.bufferWidth > 0 && turntable.bufferHeight > 0,
      `ShopModal 3D Turntable canvas live (${turntable.bufferWidth}x${turntable.bufferHeight})`,
    );

    const characters = wardrobe.locator(UI.wardrobe.characters);
    const characterCount = await characters.count();
    reporter.check(characterCount === UI.wardrobe.characterCount, `ShopModal renders ${UI.wardrobe.characterCount} characters (got ${characterCount})`);
    await click(characters.nth(1), reporter, 'the second character');
    await sleep(300);
    const turntableAfter = await waitForTurntable(page, UI.wardrobe.root, T.model);
    reporter.check(!turntableAfter.assetError, 'ShopModal loaded selected character 3D .glb without error');

    const outfits = wardrobe.locator(UI.wardrobe.outfits);
    const outfitCount = await outfits.count();
    reporter.check(outfitCount === UI.wardrobe.outfitCount, `ShopModal renders ${UI.wardrobe.outfitCount} outfits for selected character (got ${outfitCount})`);
    if (outfitCount > 1) {
      await outfits.nth(1).hover({ timeout: 5_000 }).catch(() => {});
      await click(outfits.nth(1), reporter, 'the second outfit');
      await sleep(350);
      await waitForTurntable(page, UI.wardrobe.root, T.model);
    }

    const buyable = wardrobe.locator(`${UI.wardrobe.buy}:not([disabled])`).filter({ visible: true });
    if ((await buyable.count()) > 0) {
      await click(buyable.first(), reporter, 'the buy button');
      await sleep(500);
      reporter.ok('Bought affordable outfit in ShopModal');
    } else {
      reporter.skip('Buying an outfit: a new account cannot afford any outfit of the second character, so no buy button is enabled');
    }

    const equip = wardrobe.locator(`${UI.wardrobe.equip}:not([disabled])`).filter({ hasText: exactly(UI.wardrobe.equipTexts), visible: true });
    reporter.check(await isThere(equip.first(), T.step), 'ShopModal Equip button available inside .outfit-grid for the second character');
    await click(equip.first(), reporter, 'the equip button');
    await need('one outfit equipped and the second character named in the character bar', T.step, (t) =>
      page.waitForFunction(
        ({ w }) => {
          const root = document.querySelector(w.root);
          if (!root || root.querySelectorAll(w.equipped).length !== 1) return false;
          const bar = root.querySelector(w.characterBar);
          return Boolean(bar) && w.secondCharacterNames.some((n) => (bar.innerText || '').includes(n));
        },
        { w: UI.wardrobe },
        { timeout: t },
      ),
    );
    reporter.ok('Equipped the second character and an outfit in ShopModal and synced 3D turntable');
    await reporter.shot(page, shotsDir, SHOTS[2]);

    await click(wardrobe.locator(UI.modal.close).first(), reporter, 'the wardrobe close button');
    await need('wardrobe window closed', T.step, (t) => page.locator(UI.wardrobe.root).first().waitFor({ state: 'detached', timeout: t }));
    guard.drainAndAssert('pc-shop', reporter);

    // 4. Rankings (global and regional) and the career window.
    const rankingsBtn = buttonWith(shell, UI.lobby.rankings);
    reporter.check(await isThere(rankingsBtn, T.step), 'Lobby Leaderboard button found');
    await click(rankingsBtn, reporter, 'the rankings button');
    const rankings = modalWith(page, [UI.rankings.mark]);
    await need('rankings window', T.step, (t) => rankings.waitFor({ state: 'visible', timeout: t }));
    const rankingsLoaded = async () => {
      const txt = await rankings.innerText();
      return !UI.rankings.loadingTexts.some((s) => txt.includes(s));
    };
    await until('rankings loaded', T.screen, rankingsLoaded);
    const rankingTabs = rankings.locator(UI.modal.tabs);
    reporter.check((await rankingTabs.count()) === UI.rankings.tabCount, 'LeaderboardModal Global & Regional tabs present');
    await click(rankingTabs.nth(1), reporter, 'the regional tab');
    await need('region picker on the regional tab', T.step, (t) => rankings.locator(UI.rankings.regionPicker).first().waitFor({ state: 'visible', timeout: t }));
    await click(rankingTabs.nth(0), reporter, 'the global tab');
    await until('User 1 on the global rankings', T.screen, async () => (await rankingsLoaded()) && (await rankings.innerText()).includes(user1));
    reporter.ok('Verified LeaderboardModal Global & Regional tabs');
    await reporter.shot(page, shotsDir, SHOTS[3]);
    await click(rankings.locator(UI.modal.close).first(), reporter, 'the rankings close button');
    await waitModalsGone(page, 'rankings window closed', T.step);

    const careerBtn = page.locator(UI.lobby.menuButton).filter({ hasText: anyOf(UI.lobby.career), visible: true }).first();
    reporter.check(await isThere(careerBtn, T.step), 'Lobby Career button found');
    await click(careerBtn, reporter, 'the career button');
    const career = modalWith(page, UI.career.marks);
    await need('career window', T.step, (t) => career.waitFor({ state: 'visible', timeout: t }));
    const careerText = await career.innerText();
    for (const grade of UI.career.grades) reporter.check(careerText.includes(grade), `CareerModal 6-tier roadmap displays tier ${grade}`);
    for (const figure of UI.career.figures) reporter.check(careerText.includes(figure), `CareerModal displays KPI '${figure}'`);
    await click(career.locator(UI.modal.close).first(), reporter, 'the career close button');
    await waitModalsGone(page, 'career window closed', T.step);

    // 5. Friends: User 1 asks in the page, User 2 accepts through the API, User 1 hosts and invites.
    const token1 = await page.evaluate((key) => localStorage.getItem(key), UI.storage.token);
    reporter.check(Boolean(token1), 'User 1 auth token stored in localStorage');
    const user1Id = (await api(baseUrl, '/api/profile', { token: token1 })).user.id;
    const reg2 = await api(baseUrl, '/api/auth/register', { method: 'POST', body: { username: user2, password, lang: 'en' } });
    const token2 = reg2.token;
    reporter.ok(`Registered User 2 (${user2}) via HTTP /api/auth/register`);

    const friendsBtn = buttonWith(shell, UI.lobby.friends);
    reporter.check(await isThere(friendsBtn, T.step), 'Lobby Friends button found');
    await click(friendsBtn, reporter, 'the friends button');
    const friends = modalWith(page, [UI.friends.mark]);
    await need('friends window', T.step, (t) => friends.waitFor({ state: 'visible', timeout: t }));
    await friends.locator(UI.friends.nameInput).fill(user2);
    await click(friends.locator(UI.friends.addButton), reporter, 'the add-friend button');
    await until('friend request sent message', T.step, async () => {
      const txt = await friends.innerText();
      return txt.toLowerCase().includes(UI.friends.sentTexts[0]) || txt.includes(UI.friends.sentTexts[1]);
    });
    reporter.ok(`Sent friend request from ${user1} -> ${user2} in FriendsModal UI`);

    const accepted = await api(baseUrl, '/api/friends/respond', { method: 'POST', token: token2, body: { requesterId: user1Id, accept: true } });
    reporter.check(Boolean(accepted.ok), 'Accepted friend request via POST /api/friends/respond');

    const refresh = buttonWith(friends, UI.friends.refresh);
    reporter.check(await isThere(refresh, T.step), 'FriendsModal refresh button found');
    await click(refresh, reporter, 'the friends refresh button');
    const hostAndInvite = buttonWith(friends, UI.friends.hostAndInvite);
    await until('accepted friend listed with a host-and-invite button', T.step, async () => (await friends.innerText()).includes(user2) && (await hostAndInvite.isVisible()));
    reporter.ok(`Verified accepted friend ${user2} appears in FriendsModal`);

    await click(hostAndInvite, reporter, 'the host-and-invite button');
    await need('private room after host-and-invite (centre banner and room code)', T.screen, async (t) => {
      await page.locator(UI.table.centerBanner).first().waitFor({ state: 'visible', timeout: t });
      await buttonWith(page, UI.friends.roomCodeButton).waitFor({ state: 'visible', timeout: t });
    });
    const friendsOf2 = await api(baseUrl, '/api/friends', { token: token2 });
    const invites = friendsOf2.roomInvites || friendsOf2.invites || [];
    reporter.check(
      invites.length >= 1 && invites[0].fromUsername === user1,
      `User 2 received live room invite (code=${invites.length ? invites[0].roomCode : 'none'})`,
    );
    await reporter.shot(page, shotsDir, SHOTS[4]);
    await leaveTable(page, reporter, T, 'lobby after leaving the private room');

    // 6. Solo: the four AI levels, the four modes, then a card match against three AI seats.
    await openSoloEntry(page, reporter);
    const levels = page.locator(UI.lobby.difficulty);
    await need('AI level buttons', T.step, (t) => levels.first().waitFor({ state: 'visible', timeout: t }));
    const levelCount = await levels.count();
    reporter.check(levelCount === UI.lobby.difficultyCount, `Lobby renders ${UI.lobby.difficultyCount} AI difficulty buttons (0..3), got ${levelCount}`);
    for (let idx = 0; idx < UI.lobby.difficultyCount; idx++) {
      await click(levels.nth(idx), reporter, `AI level ${idx}`);
      await need(`AI level ${idx} active`, T.step, (t) =>
        page.waitForFunction(
          ({ sel, i, cls }) => document.querySelectorAll(sel)[i]?.classList.contains(cls),
          { sel: UI.lobby.difficulty, i: idx, cls: UI.lobby.activeClass },
          { timeout: t },
        ),
      );
    }
    await click(levels.nth(2), reporter, 'AI level 2');
    reporter.ok('Verified AI Difficulty Selector (0, 1, 2, 3) state transitions');

    const modes = page.locator(UI.lobby.modes);
    const modeCount = await modes.count();
    reporter.check(modeCount === UI.lobby.modeCount, `Lobby renders ${UI.lobby.modeCount} game mode cards (got ${modeCount})`);
    await click(modes.nth(0), reporter, 'the classic mode');
    const startSolo = buttonWith(shell, UI.lobby.startSolo);
    reporter.check(await isThere(startSolo, T.step), 'Solo vs 3 AI launch button found');
    await page.evaluate(() => {
      window.__olSeatActs = [];
    });
    await click(startSolo, reporter, 'the solo start button');

    await waitForSeats(page, T, '4 seats in the solo card match');
    const tableCheck = await page.evaluate(
      ({ canvasSel, t }) => {
        const c = document.querySelector(canvasSel);
        const chips = Array.from(document.querySelectorAll(t.seats));
        return {
          cw: c ? c.clientWidth : 0,
          ch: c ? c.clientHeight : 0,
          seatCount: chips.length,
          aiCount: chips.filter((el) => (el.innerText || '').includes(t.aiMark)).length,
        };
      },
      { canvasSel: UI.scene.canvas, t: UI.table },
    );
    reporter.check(
      tableCheck.cw === DESKTOP.width && tableCheck.ch === DESKTOP.height && tableCheck.seatCount === 4 && tableCheck.aiCount === 3,
      `Card Mode 3D OfficeScene (1440x900) & 4 seats (3 AI bots) verified: ${JSON.stringify(tableCheck)}`,
    );

    // The acts of the AI seats (a glance, a fidget, a sip) reach the page as window events.
    const firstActs = await (
      await need(`a '${UI.seatActEvent}' window event from an AI seat`, T.firstAct, (t) =>
        page.waitForFunction(() => (window.__olSeatActs && window.__olSeatActs.length > 0 ? window.__olSeatActs.slice(0, 20) : null), null, { timeout: t }),
      )
    ).jsonValue();
    const badAct = firstActs.find(
      (a) =>
        !a ||
        !shared.SEAT_ACTS.includes(a.act) ||
        !Number.isInteger(a.seat) ||
        a.seat < 0 ||
        a.seat > 3 ||
        !(a.targetSeat === null || (Number.isInteger(a.targetSeat) && a.targetSeat >= 0 && a.targetSeat <= 3)) ||
        !(a.durMs > 0) ||
        !(a.intensity >= 0 && a.intensity <= 1),
    );
    reporter.check(
      !badAct,
      `AI seat acts reach the page as '${UI.seatActEvent}' events with valid act names (first: seat ${firstActs[0].seat} ${firstActs[0].act})`,
      badAct ? JSON.stringify(badAct) : '',
    );

    const turn = await waitForPlayerTurn(page, 'classic', T.turn);
    reporter.check(turn === 'ready', "Reached player's active turn in Card Mode");

    const enabledCards = page.locator(UI.table.handCardsEnabled);
    const handBefore = await page.locator(UI.table.handCards).count();
    const enabledCount = await enabledCards.count();
    reporter.check(enabledCount >= 1, `Player hand has ${enabledCount} interactive cards`);
    // An honest card if there is one: then the chat and emoji steps are not cut short by the player being caught.
    const honestCards = page.locator(UI.table.handCardsHonest);
    await click((await honestCards.count()) > 0 ? honestCards.first() : enabledCards.first(), reporter, 'a card in hand');
    await need('one card selected', T.step, (t) =>
      page.waitForFunction((sel) => document.querySelectorAll(sel).length === 1, UI.table.handCardsSelected, { timeout: t }),
    );
    const play = buttonWith(page.locator(UI.table.actionBar), UI.table.playSelected);
    reporter.check(await isThere(play, T.step), 'Throw Cards / Play Selected button enabled');
    await click(play, reporter, 'the play button');
    await need('card played onto the table', T.step, (t) =>
      page.waitForFunction(
        ({ tb, before }) => {
          if (document.querySelectorAll(tb.handCards).length < before) return true;
          const top = document.querySelector(tb.top);
          return Boolean(top) && tb.playedTexts.some((s) => (top.innerText || '').includes(s));
        },
        { tb: UI.table, before: handBefore },
        { timeout: t },
      ),
    );
    reporter.ok('Selected card in .hand-fan and threw card onto 3D conference table');

    // Chat and a quick emoji.
    const hud = page.locator(UI.table.root);
    const chatByText = buttonWith(hud, UI.table.chatToggle);
    const chatToggle = (await isThere(chatByText, 2_000)) ? chatByText : page.locator(UI.table.chatToggleFallback).first();
    reporter.check(await isThere(chatToggle, T.step), 'Chat Drawer toggle button found');
    await click(chatToggle, reporter, 'the chat toggle');
    const chatInput = page.locator(UI.table.chatInput).filter({ visible: true }).first();
    await need('chat text input', T.step, (t) => chatInput.waitFor({ state: 'visible', timeout: t }));
    const chatText = '100% authentic PRD, zero bluff!';
    await chatInput.fill(chatText);
    await click(chatInput.locator('xpath=ancestor::form[1]').locator('button[type="submit"]'), reporter, 'the chat send button');
    await need('chat message shown at the table', T.step, (t) => hud.getByText(chatText).first().waitFor({ state: 'visible', timeout: t }));

    await click(page.locator(UI.table.emojiFire).first(), reporter, 'the fire emoji');
    const floating = await need('floating reaction bubble', T.step, (t) =>
      page.waitForFunction(
        ({ root, names, words }) =>
          Array.from(document.querySelectorAll(`${root} div, ${root} span`)).some((el) => {
            const st = el.getAttribute('style') || '';
            return names.some((n) => st.includes(n)) && words.some((w) => (el.innerText || '').includes(w));
          }),
        { root: UI.table.root, names: UI.table.floatingAnimations, words: ['🔥', 'authentic PRD'] },
        { timeout: t },
      ),
    );
    reporter.check(Boolean(floating), 'Floating reaction bubble rendered over player seat');
    await reporter.shot(page, shotsDir, SHOTS[5]);
    guard.drainAndAssert('pc-card-mode', reporter);

    // 7. A solo dice match.
    await leaveTable(page, reporter, T, 'lobby before the dice match');
    await openSoloEntry(page, reporter);
    const modesAgain = page.locator(UI.lobby.modes);
    await need('mode cards', T.step, (t) => modesAgain.first().waitFor({ state: 'visible', timeout: t }));
    const diceByText = modesAgain.filter({ hasText: anyOf(UI.lobby.diceMode) }).first();
    await click((await diceByText.count()) > 0 ? diceByText : modesAgain.nth(3), reporter, 'the dice mode');
    await click(buttonWith(shell, UI.lobby.startSolo), reporter, 'the solo start button');
    await need('dice table with drink counters', T.seats, (t) =>
      page.waitForFunction(
        ({ tb, mark }) => document.querySelectorAll(tb.seats).length === 4 && (document.querySelector(tb.seatStrip)?.innerText || '').includes(mark),
        { tb: UI.table, mark: UI.dice.drinkMark },
        { timeout: t },
      ),
    );

    const diceTurn = await waitForPlayerTurn(page, 'dice', T.turn);
    reporter.check(diceTurn === 'ready', "Reached player's active turn in Liar's Dice Mode");
    const diceShown = await page.evaluate(
      ({ dockSel, d }) => {
        const dock = document.querySelector(dockSel);
        if (!dock) return 0;
        return Array.from(dock.querySelectorAll('div')).filter((el) => (el.getAttribute('style') || '').includes(d.dieGridStyle) && el.children.length === d.dieCells).length;
      },
      { dockSel: UI.table.dock, d: UI.dice },
    );
    reporter.check(diceShown === UI.dice.diceCount, `Personal ${UI.dice.diceCount}-dice tray rendered (${diceShown} dice)`);

    const bidPill = page.locator(UI.dice.bidPill).first();
    const bidBefore = (await bidPill.count()) > 0 ? await textOf(bidPill) : '';
    const plus = page.locator(UI.dice.stepperPlus).filter({ hasText: exactly(['+']), visible: true }).first();
    if ((await plus.count()) > 0) {
      await click(plus, reporter, 'the bid stepper');
      await sleep(150);
    }
    const raise = buttonWith(page.locator(UI.table.actionBar), UI.dice.raiseBid);
    if (await isThere(raise, 1_500)) {
      await click(raise, reporter, 'the raise-bid button');
      await need('bid banner showing a new bid', T.step, (t) =>
        page.waitForFunction(
          ({ sel, mark, before }) => {
            const el = document.querySelector(sel);
            if (!el) return false;
            const txt = (el.innerText || '').replace(/\s+/g, ' ');
            return txt.includes(mark) && txt !== before;
          },
          { sel: UI.dice.bidPill, mark: UI.dice.bidMark, before: bidBefore },
          { timeout: t },
        ),
      );
      reporter.ok("Adjusted bid stepper and placed valid higher bid in Liar's Dice Mode");
    } else {
      const open = buttonWith(page.locator(UI.table.actionBar), UI.dice.openCups);
      reporter.check(await isThere(open, T.step), 'Call LIAR! enabled when bid is at ceiling');
      await click(open, reporter, 'the open-cups button');
      reporter.ok("Called LIAR! at bid ceiling in Liar's Dice Mode");
    }
    await reporter.shot(page, shotsDir, SHOTS[6]);
    guard.drainAndAssert('pc-dice-mode', reporter);

    return { username: user1, password };
  } catch (err) {
    await saveFailureEvidence(page, shotsDir, 'suite1');
    throw err;
  } finally {
    await context.close();
  }
}

// =============================================================================
// Suite 2: phone, portrait 390x844 then landscape 844x390, by touch
// =============================================================================

async function runSuitePhone(browser, baseUrl, shotsDir, login, reporter, T) {
  console.log(
    `\n=== Suite 2: Mobile Portrait Lock Gate (${PHONE_PORTRAIT.width}x${PHONE_PORTRAIT.height}) & Touch Widescreen Landscape (${PHONE_LANDSCAPE.width}x${PHONE_LANDSCAPE.height}) ===`,
  );
  const context = await browser.newContext({
    viewport: PHONE_PORTRAIT,
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent: PHONE_USER_AGENT,
  });
  const page = await context.newPage();
  const guard = new ConsoleAndAssetGuard(page);
  try {
    await page.goto(`${baseUrl}${OLD_LOOK}`, { waitUntil: 'load', timeout: T.page });
    await page.evaluate(
      ({ s }) => {
        localStorage.setItem(s.comicSeen, '1');
        localStorage.setItem(s.lang, 'en');
      },
      { s: UI.storage },
    );
    await page.reload({ waitUntil: 'load', timeout: T.page });

    // 1. Held upright, the phone shows the "turn your phone" gate and nothing overflows.
    const gate = await (
      await need('rotate gate in portrait (390x844)', T.screen, (t) =>
        page.waitForFunction(
          (sel) => {
            const el = document.querySelector(sel);
            if (!el) return null;
            const st = window.getComputedStyle(el);
            const r = el.getBoundingClientRect();
            if (st.display === 'none' || st.visibility === 'hidden' || r.height < 200) return null;
            return { vw: window.innerWidth, vh: window.innerHeight, scrollW: document.documentElement.scrollWidth, lockH: Math.round(r.height) };
          },
          UI.rotateGate,
          { timeout: t },
        ),
      )
    ).jsonValue();
    reporter.check(
      gate.vw === PHONE_PORTRAIT.width && gate.scrollW <= PHONE_PORTRAIT.width + 2,
      `Mobile Portrait 390x844 displays Landscape-Lock Gate cleanly with zero overflow (${JSON.stringify(gate)})`,
    );
    await reporter.shot(page, shotsDir, SHOTS[7]);

    // 2. Turned on its side, the gate goes away.
    await page.setViewportSize(PHONE_LANDSCAPE);
    await need('rotate gate gone in landscape (844x390)', T.step, (t) =>
      page.waitForFunction(
        (sel) => {
          const el = document.querySelector(sel);
          if (!el) return true;
          const st = window.getComputedStyle(el);
          return st.display === 'none' || st.visibility === 'hidden' || el.getBoundingClientRect().height < 5;
        },
        UI.rotateGate,
        { timeout: t },
      ),
    );

    await need('Auth screen in landscape', T.screen, (t) => page.locator(UI.auth.panel).waitFor({ state: 'visible', timeout: t }));
    await page.locator(UI.auth.username).fill(login.username);
    await page.locator(UI.auth.password).fill(login.password);
    await click(page.locator(UI.auth.submit), reporter, 'the log-in button');
    const shell = page.locator(UI.lobby.shell);
    await need('Lobby in landscape', T.screen, (t) => shell.waitFor({ state: 'visible', timeout: t }));

    const backdrop = page.locator(UI.modal.backdrop).first();
    if ((await backdrop.count()) > 0) {
      const dismiss = buttonWith(backdrop, UI.story.dismiss);
      if (await isThere(dismiss, 1_000)) {
        await click(dismiss, reporter, 'the story window close button');
        await sleep(250);
      }
    }

    await openSoloEntry(page, reporter);
    await click(buttonWith(shell, UI.lobby.startSolo), reporter, 'the solo start button');
    await waitForSeats(page, T, '4 seats in the landscape match');

    // 3. Dragging the 3D table with a finger turns the camera and does not scroll the page.
    const touchAction = await page.evaluate((sel) => {
      const c = document.querySelector(sel);
      return c ? window.getComputedStyle(c).touchAction : null;
    }, UI.scene.canvas);
    reporter.check(touchAction === 'none', `3D game canvas touch-action is 'none' (got '${touchAction}')`);
    await touchDrag(page, 480, 185, 320, 175, 6);
    const scrollY = await page.evaluate(() => window.scrollY);
    reporter.check(scrollY === 0, `Touch camera orbit drag on 3D table kept window.scrollY === 0 (got ${scrollY})`);

    const turn = await waitForPlayerTurn(page, 'classic', T.turn);
    reporter.check(turn === 'ready', "Reached player's active turn on Mobile Landscape 844x390");

    // 4. A tap of the finger selects a card.
    let tappedSelected = false;
    for (let attempt = 0; attempt < 3 && !tappedSelected; attempt++) {
      if ((await waitForPlayerTurn(page, 'classic', T.turn)) !== 'ready') break;
      const card = page.locator(UI.table.handCardsEnabled).first();
      try {
        await card.tap({ timeout: 5_000 });
        await page.locator(UI.table.handCardsSelected).first().waitFor({ state: 'visible', timeout: 2_000 });
        tappedSelected = true;
      } catch {
        /* the turn may have passed; try again on the next one */
      }
    }
    reporter.check(tappedSelected, 'Mobile Landscape touch-tapped card in .hand-fan (.selected)');

    const emoji = page.locator(`${UI.table.emojiSweat}, ${UI.table.emojiFire}`).first();
    if ((await emoji.count()) > 0) await emoji.tap({ timeout: 5_000 }).catch(() => {});
    await reporter.shot(page, shotsDir, SHOTS[8]);

    // 5. The compact landscape layout: the scene fills the screen, nothing overflows, seats and hand do not overlap.
    const layout = await (
      await need('scene and table layout resized to 844x390', T.screen, (t) =>
        page.waitForFunction(
          ({ canvasSel, tb, w, h }) => {
            const c = document.querySelector(canvasSel);
            const seats = document.querySelector(tb.seatStrip);
            const dock = document.querySelector(tb.dock);
            const card = document.querySelector(tb.anyHandCard);
            if (!c || !seats || !dock) return null;
            if (Math.abs(c.clientWidth - w) > 2 || Math.abs(c.clientHeight - h) > 2) return null;
            const sr = seats.getBoundingClientRect();
            const dr = dock.getBoundingClientRect();
            return {
              innerWidth: window.innerWidth,
              innerHeight: window.innerHeight,
              scrollWidth: document.documentElement.scrollWidth,
              canvasCssW: c.clientWidth,
              canvasCssH: c.clientHeight,
              canvasBufW: c.width,
              canvasBufH: c.height,
              seatCols: window.getComputedStyle(seats).gridTemplateColumns.trim().split(/\s+/).length,
              seatBottom: Math.round(sr.bottom),
              dockTop: Math.round(dr.top),
              gapPx: Math.round(dr.top - sr.bottom),
              cardHeight: card ? Math.round(card.getBoundingClientRect().height) : 0,
            };
          },
          { canvasSel: UI.scene.canvas, tb: UI.table, w: PHONE_LANDSCAPE.width, h: PHONE_LANDSCAPE.height },
          { timeout: t },
        ),
      )
    ).jsonValue();
    reporter.check(
      layout.canvasCssW === PHONE_LANDSCAPE.width && layout.canvasCssH === PHONE_LANDSCAPE.height,
      `OfficeScene resized WebGL canvas cleanly to 844x390 (buffer=${layout.canvasBufW}x${layout.canvasBufH})`,
    );
    reporter.check(layout.scrollWidth <= layout.innerWidth + 2, `Zero horizontal overflow in Mobile Landscape 844x390 (scrollWidth=${layout.scrollWidth})`);
    reporter.check(
      layout.seatCols >= 4 && (layout.cardHeight === 0 || layout.cardHeight <= 92),
      `@media (max-height: 520px) compact landscape rules active (seatCols=${layout.seatCols}, cardHeight=${layout.cardHeight}px)`,
    );
    reporter.check(
      layout.seatBottom <= layout.dockTop,
      `Mobile Landscape (844x390) HUD non-overlap verified: seatBottom=${layout.seatBottom}px <= dockTop=${layout.dockTop}px (gap=${layout.gapPx}px)`,
    );
    await reporter.shot(page, shotsDir, SHOTS[9]);
    guard.drainAndAssert('mobile-touch-suite', reporter);
  } catch (err) {
    await saveFailureEvidence(page, shotsDir, 'suite2');
    throw err;
  } finally {
    await context.close();
  }
}

/** On a failure: a picture of the page and the controls on it, for whoever updates the table above. */
async function saveFailureEvidence(page, shotsDir, name) {
  try {
    fs.mkdirSync(shotsDir, { recursive: true });
    const dest = path.join(shotsDir, `zz_failure_${name}.png`);
    await page.screenshot({ path: dest });
    console.error(`  [SHOT] Failure screenshot: ${dest}`);
    const controls = await page.evaluate(() =>
      [...document.querySelectorAll('button, input, select')]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        })
        .slice(0, 40)
        .map((el) => {
          const text = (el.innerText || el.getAttribute('placeholder') || '').replace(/\s+/g, ' ').trim().slice(0, 48);
          return `${el.tagName.toLowerCase()}.${String(el.className).split(' ').filter(Boolean).slice(0, 2).join('.')} | ${text}${el.disabled ? ' [disabled]' : ''}`;
        }),
    );
    console.error('  Controls on the page at the failure:');
    for (const c of controls) console.error(`    ${c}`);
  } catch {
    /* the page is gone */
  }
}

// =============================================================================
// Entry point
// =============================================================================

function parseArgs(argv) {
  const args = { url: null, port: DEFAULT_PORT, shotsDir: DEFAULT_SHOTS_DIR, selfCheck: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === '--url') args.url = value();
    else if (a.startsWith('--url=')) args.url = a.slice(6);
    else if (a === '--port') args.port = Number(value());
    else if (a.startsWith('--port=')) args.port = Number(a.slice(7));
    else if (a === '--shots-dir') args.shotsDir = path.resolve(value());
    else if (a.startsWith('--shots-dir=')) args.shotsDir = path.resolve(a.slice(12));
    else if (a === '--self-check') args.selfCheck = true;
    else if (a === '--help' || a === '-h') args.help = true;
    else throw new Error(`Unknown option ${a}`);
  }
  if (!Number.isInteger(args.port) || args.port <= 0 || args.port > 65535) throw new Error('--port takes a port number');
  return args;
}

const HELP = `Headless Chrome PC & Mobile Touch E2E Suite for Who Stays Tonight

  --url <base URL>     A running server (e.g. http://127.0.0.1:8788). If omitted, starts scripts/e2e_local_server.mjs.
  --port <number>      Port for the server this test starts when --url is omitted (default: ${DEFAULT_PORT}).
  --shots-dir <dir>    Folder for the PNG screenshots (default: ${DEFAULT_SHOTS_DIR}).
  --self-check         Only check the browser: WebGL, phone emulation and touch. Starts no server.

  AI_PACE              Pace of the AI seats (default 0.2). The waits on AI seats are computed from it.
  CHROMIUM_BIN         A Chromium program to use instead of the installed Google Chrome.`;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(HELP);
    return 0;
  }

  const reporter = new Reporter();
  const shared = await loadSharedFacts();
  const T = buildTimeouts(shared);
  const timings = [];
  const timed = async (name, fn) => {
    const t0 = Date.now();
    try {
      const out = await fn();
      timings.push({ name, ok: true, sec: (Date.now() - t0) / 1000 });
      console.log(`=== ${name}: PASSED in ${((Date.now() - t0) / 1000).toFixed(1)} s ===`);
      return out;
    } catch (err) {
      timings.push({ name, ok: false, sec: (Date.now() - t0) / 1000 });
      console.error(`=== ${name}: FAILED after ${((Date.now() - t0) / 1000).toFixed(1)} s ===`);
      throw err;
    }
  };

  let browser = null;
  let server = null;
  const stopAll = async () => {
    if (browser) await browser.close().catch(() => {});
    browser = null;
    if (server) await server.stop();
    server = null;
  };
  const onSignal = () => {
    stopAll().finally(() => process.exit(130));
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  try {
    const launched = await launchBrowser();
    browser = launched.browser;
    console.log(`[SETUP] Browser: ${await describeBrowser(browser, launched.source)}`);
    console.log(
      `[SETUP] AI_PACE=${T.pace}: waits up to ${(T.turn / 1000).toFixed(0)} s for the player's turn, ${(T.firstAct / 1000).toFixed(0)} s for the first act of an AI seat`,
    );

    if (args.selfCheck) {
      await timed('Self check', () => runSelfCheck(browser, reporter));
      console.log(`\n[SUCCESS] Self-check passed (${reporter.passed.length} assertions).`);
      return 0;
    }

    if (fs.existsSync(args.shotsDir)) {
      for (const f of fs.readdirSync(args.shotsDir)) {
        if (f.toLowerCase().endsWith('.png')) fs.rmSync(path.join(args.shotsDir, f), { force: true });
      }
    }
    fs.mkdirSync(args.shotsDir, { recursive: true });

    let baseUrl;
    if (args.url) {
      baseUrl = args.url.replace(/\/+$/, '');
      console.log(`[SETUP] Using the server at ${baseUrl}`);
    } else {
      server = new ManagedLocalServer(args.port);
      baseUrl = await server.start();
    }

    await timed('Self check', () => runSelfCheck(browser, reporter));
    const login = await timed('Suite 1 (desktop)', () => runSuiteDesktop(browser, baseUrl, args.shotsDir, reporter, T, shared));
    await timed('Suite 2 (phone, touch)', () => runSuitePhone(browser, baseUrl, args.shotsDir, login, reporter, T));

    for (const name of SHOTS) {
      const file = path.join(args.shotsDir, name);
      reporter.check(fs.existsSync(file) && fs.statSync(file).size > 1024, `Verified screenshot artifact ${name}`);
    }

    console.log(`\n[ALL E2E PASSED] ${reporter.passed.length} assertions succeeded; ${SHOTS.length} screenshots saved to ${args.shotsDir}`);
    return 0;
  } finally {
    if (timings.length) {
      console.log(`[TIMES] ${timings.map((t) => `${t.name}: ${t.ok ? 'pass' : 'FAIL'} ${t.sec.toFixed(1)} s`).join(' | ')}`);
    }
    if (reporter.notes.length) console.log(`[NOTES] ${reporter.notes.length} click(s) needed the script fallback (listed above).`);
    if (reporter.skipped.length) console.log(`[SKIPPED] ${reporter.skipped.length} step(s) could not be done (listed above).`);
    await stopAll();
  }
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(`\n[E2E FAILURE] ${err && err.message ? err.message : err}`);
    process.exit(1);
  },
);
