// The player's cards raised on a touch phone, in a real match against AI seats: whether the faces are shown whenever the hand is up.
//   node scripts/capture/raise_items.mjs [--mode 4] [--size 844x390] [--flat 0|1] [--minutes 4] [--out captures/wip/game/raise_items]
// (mode: 0 classic, 4 items.) Plays by taps alone, as on a phone: the pile, a card, the bar's prompts; uses items as they come.
// Writes a picture whenever the hand is up and no faces can be seen (FLAG), and one of each round's raised hand; logs the flat hand's
// room whenever what it keeps clear of changes, and the last round's cards left in the hand at an item break.
// Same servers as v2_match.mjs (AI_PACE=0.3 on the game server makes it quicker; ITEM_DRAWS picks the items).
import { launchChrome } from './chrome.mjs';
import { enter } from './enter.mjs';
import { mkdirSync } from 'node:fs';
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const url = arg('url', 'http://127.0.0.1:5183');
const [width, height] = arg('size', '844x390').split('x').map(Number);
const mode = Number(arg('mode', '4'));
const flat = arg('flat', '');
const minutes = Number(arg('minutes', '4'));
const out = arg('out', 'captures/wip/game/raise_items');
mkdirSync(out, { recursive: true });
const tag = `${mode === 4 ? 'items' : mode === 0 ? 'classic' : `mode${mode}`}${flat === '0' ? '_3d' : ''}_${width}x${height}`;

const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width, height }, hasTouch: true });
const problems = [];
page.on('pageerror', (error) => problems.push('pageerror ' + String(error).slice(0, 300)));
if (flat) await page.addInitScript((value) => localStorage.setItem('ol_flat_hand', value), flat);
const probe = () => page.evaluate(() => window.__match?.probe() ?? null);
const tap = async (locator) => { try { await locator.tap({ timeout: 2500 }); return true; } catch { return false; } };
const chip = (words) => page.locator('.v2-hud .xb-chip:not([data-ghost])').filter({ hasText: words }).first();
/** What the player sees of their own raised cards. */
const seen = () => page.evaluate(() => {
  const m = window.__match;
  const fan = document.querySelector('.v2-fan');
  const cards = fan && !fan.hidden && !fan.hasAttribute('data-down') ? [...fan.querySelectorAll('.v2-fan__card')].filter((b) => b.getBoundingClientRect().width > 8) : [];
  const t = m.table;
  return {
    flatCards: cards.length,
    tableFan: t.fans[0].group.visible,
    inHand: t.fans[0].inHand,
    moving: t.fans[0].moving,
    phone: t.performers[0].holdingPhone,
    engaged: t.performers[0].engaged,
    playing: t.playing(0),
    thing: t.performers[0].thing ?? null,
    room: (({ x, width, height, seen }) => ({ x, width, height, seen }))(m.flatRoom),
    now: [...document.querySelectorAll('.v2-hud .xb-bar .xb-chip, .v2-items:not([hidden]) .v2-item, .v2-hud .v2-note, .v2-talk__row, .v2-talk__panel')].filter((el) => el.checkVisibility()).map((el) => { const r = el.getBoundingClientRect(); return `${String(el.className).split(' ')[0]}:${Math.round(r.left)}-${Math.round(r.right)}/${Math.round(r.top)}-${Math.round(r.bottom)}`; }),
  };
});

await enter(page, { url, touch: true, mode, level: 1 });
await until('the match', (now) => now.live && now.status !== '', 90);
async function until(label, test, seconds = 20) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) { const now = await probe(); if (now && (await test(now))) return now; await page.waitForTimeout(80); }
  problems.push(`${label} did not come up`);
  return null;
}

const started = Date.now();
const flagged = [];
const rounds = new Set();
let bad = 0;
let lastSpans = '';
const lingered = new Set();
let last = 0;
const usedIn = new Set();
while (Date.now() - started < minutes * 60000) {
  const now = await probe();
  if (!now) { await page.waitForTimeout(200); continue; }
  if (now.phase === 'ended' || (await page.locator('.v2-paper').isVisible())) break;
  if ((now.phase === 'item_break' || now.phase === 'item_discard') && now.hands[0].length && !lingered.has(now.round)) {
    lingered.add(now.round);
    console.log(`  linger r${now.round}: ${now.hands[0].length} cards of the last round still in the hand at the break, flat shown ${now.flat.shown}`);
  }
  const spans = await page.evaluate(() => JSON.stringify(window.__match.flatRoom.seen ?? []) + ' w' + Math.round(window.__match.flatRoom.width ?? -1));
  if (spans !== lastSpans) {
    lastSpans = spans;
    const s = await seen();
    console.log(`  room r${now.round} ${now.phase} ${spans} | ${s.now.join(' ')} | tray ${await page.evaluate(() => { const t = document.querySelector('.v2-items'); return t ? `${t.hidden ? 'hidden' : 'shown'}${t.hasAttribute('data-open') ? ' open' : ''}${t.hasAttribute('data-drop') ? ' drop' : ''}` : 'none'; })}`);
  }
  // ---- the check: the hand is up (held, in the hand, still), and neither the flat row nor the table's fan shows it
  if (now.holding[0] && now.hands[0].length && now.alive[0]) {
    const s = await seen();
    const up = s.inHand && !s.moving;
    // (while the phone is up the cards are not shown, by design)
    const none = up && !s.phone && s.flatCards === 0 && !s.tableFan;
    if (none) {
      bad += 1;
      if (bad === 4) {
        const name = `${tag}_FLAG_r${now.round}_${flagged.length}`;
        await page.screenshot({ path: `${out}/${name}.png` });
        flagged.push({ name, round: now.round, phase: now.phase, turn: now.turn, flat: now.flat, items: now.items, ...s, hand: now.hands[0].join(','), lastAct: now.lastAct });
        console.log('FLAG', JSON.stringify(flagged.at(-1)));
      }
    } else bad = 0;
    if (up && !rounds.has(now.round) && (s.flatCards || s.tableFan) && !s.phone) {
      rounds.add(now.round);
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${out}/${tag}_r${now.round}.png` });
      console.log(`round ${now.round}: up, flat cards ${s.flatCards}, table fan ${s.tableFan}, faces ${now.hands[0].join(',')} room ${JSON.stringify(s.room)} now ${s.now.join(' ')}`);
    }
  }
  if (Date.now() - last < 600) { await page.waitForTimeout(90); continue; }
  const act = async (what) => { last = Date.now(); return what(); };
  const { items } = now;
  // ---- items: drop the third, never hide, use what can be used once a round
  if (items?.dropping) { await act(() => tap(page.locator('.v2-item').last())); continue; }
  if (items?.arm) {
    if (items.arm === 'shredder' && now.picks !== 1) { await act(() => tap(page.locator('.v2-fan__card:not(:disabled)').first())); continue; }
    if (now.pointing !== null) { await act(() => tap(page.locator('.v2-hud .xb-chip:not([data-ghost])').first())); continue; }
    if (items.arm !== 'stamp') { await act(() => tap(page.locator('.v2-hud .xb-chip:not([data-ghost])').last())); continue; }
  }
  const usable = items?.usable.filter((one) => one !== 'tissue' && one !== items.arm) ?? [];
  if (usable.length && !items.arm && !usedIn.has(`${now.round}:${usable[0]}`)) { usedIn.add(`${now.round}:${usable[0]}`); await act(() => tap(page.locator(`.v2-item[data-item="${usable[0]}"]`).first())); continue; }
  // ---- the hand: up by the pile (or the prompt), a card, the play
  if (now.can.raise) {
    const pile = page.locator('.v2-fan__pile');
    await act(async () => ((await pile.isVisible()) ? tap(pile) : tap(chip(/举牌|Pick up/))));
    continue;
  }
  if (now.phase === 'playing' && now.turn === 0) {
    if (now.can.slam && Math.random() < 0.3) { await act(() => tap(chip(/质疑|Call/))); continue; }
    if (now.holding[0] && !now.picks && now.hands[0].length) { await act(() => tap(page.locator('.v2-fan__card:not(:disabled)').first())); continue; }
    if (now.can.play) { await act(() => tap(chip(/出牌|盖章出牌|Play|Seal/))); continue; }
    if (now.can.slam && !now.hands[0].length) { await act(() => tap(chip(/质疑|Call/))); continue; }
  }
  if (now.phase === 'phone_check' && now.punished === 0) {
    if (now.can.phone) { await act(() => tap(chip(/查手机|Phone/))); continue; }
    if (now.phone.choosing) { await act(() => page.keyboard.press(`Digit${['slack', 'teams', 'gchat', 'lark', 'gmail', 'whatsapp', 'wechat'].findIndex((one) => !now.checked.includes(one)) + 1}`)); continue; }
  }
  await page.waitForTimeout(80);
}
console.log(JSON.stringify({ seconds: Math.round((Date.now() - started) / 1000), rounds: [...rounds], flagged: flagged.length, problems }));
await browser.close();
