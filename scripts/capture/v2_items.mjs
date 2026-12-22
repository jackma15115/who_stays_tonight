// The item mode (道具赛), through its interface.
//   node scripts/capture/v2_items.mjs --states [--size 1366x768] [--touch] [--lang en] [--out captures/wip/game/items/states]
//     every choice the interface offers, brought about by changing the server's messages on their way to the page: what is
//     shown, what is sent for it, and that nothing lies over a face or a card. About a minute.
//     With --strips also the things at work, as the player sees them: strip_<name>_<seconds>.jpg, about every --every (0.3) s.
//   node scripts/capture/v2_items.mjs [--minutes 20] [--level 1] …
//     a whole match against three AI seats by clicks and keys alone, using every item as soon as it can be used.
//     With --states --strips --acts only the four acts: 碎纸机, 老板来电, 信号屏蔽器, 厕纸, by others and by the player.
//     With --strips the first use of each kind by the player and the first by another, as they happen: play_<item>_<by>to<target>_<seconds>.jpg
//     (start the server with ITEM_DRAWS=<item>,… to see the ones you want; --minutes 2 is enough then).
// Same servers as v2_match.mjs.
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
import { enter } from './enter.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const has = (name) => process.argv.includes('--' + name);
const url = arg('url', 'http://127.0.0.1:5183');
const [width, height] = arg('size', '1366x768').split('x').map(Number);
const lang = arg('lang', 'zh');
const touch = has('touch');
const states = has('states');
const out = arg('out', `captures/wip/game/items/${states ? 'states' : 'play'}_${width}x${height}${lang === 'en' ? '_en' : ''}`);
mkdirSync(out, { recursive: true });

const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch, reducedMotion: has('still') ? 'reduce' : 'no-preference' });
const problems = [];
page.on('pageerror', (error) => problems.push('pageerror ' + String(error).slice(0, 300)));
page.on('console', (message) => message.type() === 'error' && !/WebSocket/.test(message.text()) && problems.push('console ' + message.text().slice(0, 300)));

// ---- the line between the server and the page
const line = { page: null, last: null, held: false, sent: [], errors: [] };
await page.routeWebSocket(/.*/, (socket) => {
  if (!/room/.test(socket.url())) { socket.connectToServer(); return; }
  const server = socket.connectToServer();
  line.page = socket;
  socket.onMessage((message) => {
    const data = JSON.parse(String(message));
    if (data.t !== 'ping' && data.t !== 'pose') line.sent.push(data);
    if (!line.held || data.t === 'ping') server.send(message);
  });
  server.onMessage((message) => {
    let data = null;
    try { data = JSON.parse(String(message)); } catch { /* not ours */ }
    if (data?.t === 'state' && !line.held) line.last = data;
    if (data?.t === 'error') line.errors.push(data.msg);
    if (line.held && data?.t !== 'pong') return;
    socket.send(message);
  });
});

const covered = [];
const shots = [];
/** A picture; `open` for one where a list or a panel may lie over somebody. */
const shot = async (name) => {
  await page.screenshot({ path: `${out}/${name}.png` });
  shots.push(name);
  const found = await page.evaluate(() => {
    const parts = [...document.querySelectorAll('.v2-hud .xb-chip, .v2-note, .xb-hint, .v2-item, .v2-peek, .v2-who__plate, .v2-who__line, .v2-status, .v2-tool, .v2-notice')]
      .filter((el) => el.checkVisibility({ opacityProperty: true })).map((el) => ({ what: String(el.className).split(' ').filter((one) => /^(v2|xb-(chip|hint))/.test(one)).join('.') + ` "${el.innerText.replace(/\s+/g, ' ').slice(0, 24)}"`, el, box: el.getBoundingClientRect() })).filter(({ box }) => box.width);
    const list = [];
    for (const { what, box } of parts) if (box.left < -1 || box.top < -1 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1) list.push(`${what} off the picture`);
    for (const { what, el } of parts) if (el.matches('.v2-item, .xb-chip') && [el, ...el.querySelectorAll('*')].some((one) => one.scrollWidth > one.clientWidth + 1 && one.clientWidth > 0 && getComputedStyle(one).display !== 'inline')) list.push(`${what} is cut`);
    parts.forEach((a, i) => parts.slice(i + 1).forEach((b) => {
      if (a.el.contains(b.el) || b.el.contains(a.el)) return;
      const w = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
      const h = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
      if (w > 1 && h > 1) list.push(`${a.what} over ${b.what}`);
    }));
    const spots = window.__match?.spots?.() ?? [];
    for (const { what, box } of parts) {
      const under = [...new Set(spots.filter(({ what: spot, x, y }) => (spot !== 'wall clock' || /notice/.test(what)) && x > box.left && x < box.right && y > box.top && y < box.bottom).map((spot) => spot.what.replace(/\.\d+$/, '')))];
      if (under.length) list.push(`${what} over ${under.join(', ')}`);
    }
    return list;
  });
  for (const one of found) (/v2-tool .* over card/.test(one) && /^(18|19|20)/.test(name) ? covered : problems).push(`${name}: ${one}`);
};
const probe = () => page.evaluate(() => window.__match?.probe() ?? null);
const until = async (label, test, seconds = 20) => {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) { const now = await probe(); if (now && (await test(now))) return now; await page.waitForTimeout(80); }
  problems.push(`${label} did not come up`);
  return null;
};
const press = async (locator) => { try { await (touch ? locator.tap({ timeout: 4000 }) : locator.click({ timeout: 4000 })); return true; } catch (error) { problems.push(`could not press ${locator}: ${String(error).slice(0, 120)}`); return false; } };
const item = (id) => page.locator(`.v2-item[data-item="${id}"]`).first();
/** One of the bar's prompts, by its words. */
const prompt = (words) => page.locator('.v2-hud .xb-chip:not([data-ghost])').filter({ hasText: words }).first();

await enter(page, { url, touch, lang, wear: arg('wear', ''), mode: 4, level: Number(arg('level', '1')) });
await until('the match', (now) => now.live && now.status !== '' && now.items, 90);
if (line.last?.state.gameMode !== 'items') problems.push(`the match is ${line.last?.state.gameMode}`);

said: if (states) {
  const ME = () => line.last.mySeat;
  const at = (k) => (ME() + k) % 4;
  /** The page is told this, and nothing the server says about the match any more. */
  const tell = (change) => {
    line.held = true;
    change(line.last.state, line.last);
    line.page.send(JSON.stringify(line.last));
  };
  let events = 100;
  const use = (state, what) => Object.assign(state.items, { event: { n: (events += 1), target: null, ...what } });
  const seat = (state, k) => state.seats.find((one) => one.seat === at(k));
  const sentLast = (label, want) => {
    const got = line.sent.filter(({ t }) => t !== 'chat' && t !== 'emoji').at(-1) ?? {};
    const bad = Object.entries(want).filter(([key, value]) => JSON.stringify(got[key]) !== JSON.stringify(value));
    if (bad.length) problems.push(`${label}: sent ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
  };
  const T = (zh, en) => (lang === 'en' ? en : zh);
  const wait = (ms) => page.waitForTimeout(ms);
  /** Pictures of what happens now, one after the other (only with --strips). */
  const strip = async (name, seconds = 3.6) => {
    if (!has('strips')) return;
    const every = Number(arg('every', '0.3'));
    const start = Date.now();
    for (let at = every; at <= seconds; at += every) {
      await wait(Math.max(0, start + at * 1000 - Date.now()));
      const took = ((Date.now() - start) / 1000).toFixed(2);
      await page.screenshot({ path: `${out}/strip_${name}_${took}.jpg`, type: 'jpeg', quality: 88 });
    }
  };
  const HAND = ['PRD', 'PRD', 'DDL', 'REPORT', 'JOKER'];
  const deal = (state, all) => {
    Object.assign(state, { phase: 'playing', targetCard: 'PRD', turnSeat: ME(), lastPlay: null, pileCount: 0, deadlineMs: Date.now() + 48000 });
    state.seats.forEach((one) => { one.handCount = state.items.away[one.seat] ? 0 : 5; });
    all.myHand = [...HAND];
    all.myItems.onBreak = false;
  };
  const turnWith = async (mine, more = () => undefined) => {
    tell((state, all) => {
      Object.assign(state, { round: state.round + 1 });
      state.items.away = [false, false, false, false];
      state.items.used = [null, null, null, null];
      Object.assign(state.items, { turnDir: 1, urges: 0, stamped: false });
      deal(state, all);
      all.myItems = { mine, peek: null, onBreak: false };
      state.items.counts[ME()] = mine.length;
      more(state, all);
    });
    await until('the next round', (now) => now.can.raise, 9);
    await page.keyboard.press('Space');
    await until('the hand up', (now) => now.holding[0], 6);
    await wait(500);
  };
  await wait(1500);

  // ---- only the acts that go through the match one by one, as strips: --states --strips --acts
  if (has('acts')) {
    const idle = () => until('everybody done', () => page.evaluate(() => window.__match.lookBefore === null && window.__match.table.performers.every((one) => !one.engaged)), 9);
    const act = async (name, change, seconds = 4.5) => { tell(change); await strip(name, seconds); await idle(); await wait(700); };
    tell((state) => { state.items = { counts: [1, 1, 1, 1], used: [null, null, null, null], away: [false, false, false, false], turnDir: 1, urges: 0, stamped: false, passed: [], event: null }; Object.assign(state, { round: 4, punishedSeat: null }); });
    await turnWith(['shredder']);
    await wait(1200);
    await act('shredder_by_another', (state) => { use(state, { item: 'shredder', seats: [at(1)] }); seat(state, 1).handCount = 4; });
    await press(item('shredder'));
    await until('the shredder', (one) => one.items.arm === 'shredder', 4);
    const card = await page.evaluate(() => window.__match.cardOnScreen(2));
    if (touch) await page.touchscreen.tap(card.x, card.y); else await page.mouse.click(card.x, card.y);
    await until('the card for it', (one) => one.picks === 1, 4);
    if (touch) await press(prompt(T('碎掉', 'Shred it'))); else await page.keyboard.press('Space');
    await wait(150);
    await act('shredder_by_me', (state, all) => { use(state, { item: 'shredder', seats: [ME()] }); seat(state, 0).handCount = 4; all.myHand = HAND.filter((_, i) => i !== 2); all.myItems.mine = []; }, 5);
    await act('call_by_another', (state) => { use(state, { item: 'boss_call', seats: [at(1)], target: at(2), apps: ['slack', 'gmail'] }); seat(state, 2).checkedApps = ['slack', 'gmail']; });
    await act('call_on_me', (state) => { use(state, { item: 'boss_call', seats: [at(2)], target: ME(), apps: ['slack', 'gmail'] }); seat(state, 0).checkedApps = ['slack', 'gmail']; });
    await act('call_by_me', (state) => { use(state, { item: 'boss_call', seats: [ME()], target: at(3), apps: ['slack', 'gmail'] }); seat(state, 3).checkedApps = ['slack', 'gmail']; });
    const owes = (k) => tell((state) => Object.assign(state, { phase: 'phone_check', punishedSeat: at(k), punishQueue: [], deadlineMs: Date.now() + 28000 }));
    const jammed = (state, k) => { use(state, { item: 'jammer', seats: [at(k)] }); Object.assign(state, { phase: 'item_shown', deadlineMs: Date.now() + 4600 }); };
    owes(2);
    await until('the phone across', (one) => one.phone.up[2], 8);
    await wait(1500);
    await act('jammer_by_another', (state) => jammed(state, 2));
    owes(0);
    await until('the phone to take', (one) => one.can.phone, 8);
    if (touch) await press(prompt(T('查手机', 'Phone'))); else await page.keyboard.press('Digit3');
    await until('the choice on the phone', (one) => one.phone.choosing, 8);
    await wait(900);
    await act('jammer_by_me', (state) => jammed(state, 0));
    const gone = (k) => (state, all) => {
      Object.assign(state, { round: state.round + 1 });
      state.items.away = [false, false, false, false];
      if (k !== null) { state.items.away[at(k)] = true; use(state, { item: 'tissue', seats: [at(k)] }); }
      deal(state, all);
      if (k === 0) { all.myHand = []; state.turnSeat = at(1); }
    };
    await act('tissue_by_another', gone(3), 3.6);
    await act('tissue_back_again', gone(null), 3.6);
    await act('tissue_by_me', gone(0), 3.6);
    break said;
  }

  // ---- before the deal
  tell((state, all) => {
    state.items = { counts: [1, 1, 1, 1], used: [null, null, null, null], away: [false, false, false, false], turnDir: 1, urges: 0, stamped: false, passed: [], event: null };
    state.items.counts[ME()] = 3;
    Object.assign(state, { round: 4, phase: 'item_discard', lastPlay: null, pileCount: 0, turnSeat: ME(), punishedSeat: null, deadlineMs: Date.now() + 14000 });
    state.seats.forEach((one) => { one.handCount = 0; });
    Object.assign(all, { myHand: [], myItems: { mine: ['boss_call', 'fruit', 'tissue'], peek: null, onBreak: false } });
  });
  await until('the choice of what goes', (now) => now.items.dropping, 6);
  await wait(900);
  await shot('01_one_has_to_go');
  if (touch) await press(item('boss_call'));
  else await page.keyboard.press('Digit1');
  await wait(200);
  sentLast('dropping', { t: 'drop_item', index: 0 });
  tell((state, all) => { Object.assign(state, { phase: 'item_break', deadlineMs: Date.now() + 9000 }); state.items.counts[ME()] = 2; all.myItems.mine = ['fruit', 'tissue']; });
  await until('the choice to hide', (now) => now.items.breaking, 6);
  await wait(500);
  await shot('02_hide_or_stay');
  if (touch) await press(prompt(T('躲一轮', 'Hide')));
  else await page.keyboard.press('Digit1');
  await wait(150);
  sentLast('hiding', { t: 'take_break', on: true });
  tell((_, all) => { all.myItems.onBreak = true; });
  await wait(400);
  await shot('02b_hiding');
  await press(item('tissue'));
  await wait(150);
  sentLast('staying after all', { t: 'take_break', on: false });

  // ---- the deal: one of them is gone, and it begins with the player
  tell((state, all) => { state.items.away[at(1)] = true; use(state, { item: 'tissue', seats: [at(1)] }); state.items.used[at(1)] = 'tissue'; deal(state, all); });
  await until('the empty chair', () => page.evaluate(() => !window.__match.table.characters[1].root.visible), 6);
  await until('the hand on the table', (now) => now.can.raise, 8);
  await shot('03_one_is_away');
  if (touch) await press(prompt(T('举牌', 'Pick up')));
  else await page.keyboard.press('Space');
  await until('the hand up', (now) => now.holding[0], 6);
  await wait(3000);
  await shot('04_my_turn');
  // (the view goes to a neighbour, the player's cards come up or go down meanwhile, and it still finds its way back)
  const turned = await page.evaluate(() => {
    const m = window.__match;
    const { lookGoal } = m.stage;
    const [yaw, pitch, lean] = [lookGoal.yaw, lookGoal.pitch, m.leaning];
    m.turnTo(3, 0.5);
    m.leanOver(lean + 0.06);
    lookGoal.pitch += 0.03;
    m.turnBack(3);
    const off = lookGoal.yaw - yaw;
    m.leanOver(lean);
    Object.assign(lookGoal, { yaw, pitch });
    return off;
  });
  if (Math.abs(turned) > 0.01) problems.push(`the view stays turned to a neighbour by ${turned.toFixed(2)}`);

  // ---- an item on somebody
  if (touch) await press(item('fruit'));
  else await page.keyboard.press('KeyQ');
  await until('whose hand', (now) => now.items.arm === 'fruit' && now.pointing !== null, 4);
  await wait(900);
  await shot('05_fruit_on_whom');
  // (the empty chair cannot be chosen)
  await until('one of the two who are there, or not now', (now) => now.items.prompts.length === 3, 1);
  if (touch) await press(prompt(T('先不用', 'Not now')));
  else await page.keyboard.press('Escape');
  await until('the choice given up', (now) => now.items.arm === null, 3);
  await press(item('fruit'));
  await until('whose hand again', (now) => now.pointing !== null, 4);
  await wait(900);
  const face = await page.evaluate(() => window.__match.faceOnScreen(2));
  if (touch) await page.touchscreen.tap(face.x, face.y + 12);
  else await page.mouse.click(face.x, face.y + 12);
  await wait(200);
  sentLast('the fruit', { t: 'use_item', item: 'fruit', targetSeat: at(2) });
  tell((state, all) => {
    use(state, { item: 'fruit', seats: [ME()], target: at(2) });
    state.items.used[ME()] = 'fruit';
    state.items.counts[ME()] = 1;
    all.myItems = { mine: ['tissue'], peek: { seat: at(2), cards: ['REPORT', 'PRD', 'JOKER', 'DDL', 'DDL'] }, onBreak: false };
  });
  await strip('fruit_by_me');
  await wait(has('strips') ? 100 : 3400);
  await shot('06_the_hand_seen');
  tell((state) => { use(state, { item: 'fruit', seats: [at(3)], target: ME() }); state.items.used[at(3)] = 'fruit'; });
  await strip('fruit_on_me');

  // ---- the others, with everything there is to say
  tell((state) => { Object.assign(state, { turnSeat: at(2), deadlineMs: Date.now() + 48000, lastPlay: { seat: ME(), count: 0, target: 'PRD' } }); state.lastPlay = null; use(state, { item: 'boss_call', seats: [at(2)], target: ME(), apps: ['slack', 'gmail'] }); state.items.used[at(2)] = 'boss_call'; seat(state, 0).checkedApps = ['slack', 'gmail']; });
  await wait(900);
  await shot('07_the_boss_rings_me');
  tell((state) => { use(state, { item: 'chair', seats: [at(3)] }); state.items.turnDir = -1; state.items.urges = 1; state.turnSeat = at(3); });
  // (the player is on the phone until the boss has hung up: the talk buttons are away as long)
  await page.waitForFunction(() => window.__match.lookBefore === null && !window.__match.table.performers[0].engaged, null, { timeout: 8000 }).catch(() => problems.push('the call does not end'));
  await wait(700);
  if (touch) { const box = await page.locator('.v2-talk__row .v2-tool').last().boundingBox(); await page.mouse.move(box.x + 10, box.y + 10); await page.mouse.down(); } else await page.keyboard.down('Tab');
  await wait(500);
  await shot('08_reversed_and_urged');
  if (touch) await page.mouse.up(); else await page.keyboard.up('Tab');
  await wait(600);

  // ---- a sealed play before the player's turn; then the items that need no person
  await turnWith(['change', 'shredder']);
  tell((state) => { Object.assign(state, { lastPlay: { seat: at(3), count: 2, target: 'PRD' }, pileCount: 2 }); seat(state, 3).handCount = 3; use(state, { item: 'stamp', seats: [at(3)] }); state.items.stamped = true; state.items.used[at(3)] = 'stamp'; });
  await strip('seal_by_another', 6.4);
  // (after the act: while it runs the view is turned to whoever presses the seal)
  await wait(has('strips') ? 100 : 5600);
  await shot('09_a_sealed_play');
  const away = await page.evaluate(() => window.__match.stage.lookGoal.yaw);
  if (Math.abs(away) > 0.02) problems.push(`the view has not come back from whoever pressed the seal: ${away.toFixed(2)}`);
  await wait(2600);
  const now = await probe();
  if (now.can.slam) problems.push('a sealed play can be called');
  if (!/公章|sealed/i.test(now.note)) problems.push(`the line does not say it is sealed: ${now.note}`);
  await press(item('change'));
  await until('the other two cards', (one) => one.items.arm === 'change', 4);
  await wait(500);
  await shot('10_which_card');
  if (touch) await press(prompt(T('账单', 'Invoice')));
  else await page.keyboard.press('Digit1');
  await wait(150);
  sentLast('the change', { t: 'use_item', item: 'change', card: 'DDL' });
  tell((state) => use(state, { item: 'shredder', seats: [at(1)] }));
  // (the player's cards are down for it, and come up at once when the player wants them)
  await wait(2600);
  await press(item('shredder'));
  await until('the shredder', (one) => one.items.arm === 'shredder', 4);
  await wait(700);
  const card = await page.evaluate(() => window.__match.cardOnScreen(2));
  if (touch) await page.touchscreen.tap(card.x, card.y); else await page.mouse.click(card.x, card.y);
  await until('the card for it', (one) => one.picks === 1, 4);
  await wait(500);
  await shot('11_shred_this_one');
  if (touch) await press(prompt(T('碎掉', 'Shred it')));
  else await page.keyboard.press('Space');
  await wait(150);
  sentLast('the shredder', { t: 'use_item', item: 'shredder', cardIndex: 2 });

  await turnWith(['stamp', 'urge']);
  await press(item('stamp'));
  await until('the seal', (one) => one.items.arm === 'stamp', 4);
  for (const index of [0, 1]) { const place = await page.evaluate((i) => window.__match.cardOnScreen(i), index); if (touch) await page.touchscreen.tap(place.x, place.y); else await page.mouse.click(place.x, place.y); await wait(250); }
  await wait(400);
  await shot('12_a_play_with_the_seal');
  if (touch) await press(prompt(T('盖章出牌', 'Seal it')));
  else await page.keyboard.press('Digit1');
  await wait(200);
  sentLast('the sealed play', { t: 'play_cards', cardIndices: [0, 1], stamp: true });
  tell((state, all) => { Object.assign(state, { lastPlay: { seat: ME(), count: 2, target: 'PRD' }, pileCount: 2, turnSeat: at(1) }); seat(state, 0).handCount = 3; all.myHand = HAND.slice(2); all.myItems.mine = ['urge']; use(state, { item: 'stamp', seats: [ME()] }); state.items.stamped = true; state.items.used[ME()] = 'stamp'; });
  await strip('seal_by_me', 6);
  await wait(has('strips') ? 2200 : 3400);
  tell((state) => { state.turnSeat = ME(); state.items.used[ME()] = null; });
  await press(item('urge'));
  await until('the notice', (one) => one.items.arm === 'urge', 4);
  await wait(400);
  await shot('13_use_it');
  await page.keyboard.press('Space');
  await wait(150);
  sentLast('the notice', { t: 'use_item', item: 'urge' });

  // ---- the message that is due: somebody hands it to the player, who has something for it
  tell((state, all) => {
    Object.assign(state, { phase: 'phone_check', punishedSeat: at(2), punishQueue: [], turnSeat: ME(), deadlineMs: Date.now() + 28000 });
    state.items.used[ME()] = null;
    all.myItems = { mine: ['pot', 'jammer'], peek: null, onBreak: false };
  });
  await until('the phone across', (one) => one.phone.up[2], 8);
  await wait(900);
  tell((state) => { use(state, { item: 'pot', seats: [at(2)], target: ME() }); state.items.passed = [at(2)]; state.items.used[at(2)] = 'pot'; Object.assign(state, { punishedSeat: ME(), deadlineMs: Date.now() + 28000 }); });
  await strip('wok_to_me', 4.2);
  await until('the phone to take', (one) => one.can.phone, 8);
  await wait(500);
  await shot('14_the_buck_is_mine');
  if ((await probe()).phone.up[2]) problems.push('whoever passed the buck still holds their phone');
  if (touch) await press(prompt(T('查手机', 'Phone')));
  else await page.keyboard.press('Digit3');
  await until('the choice on the phone', (one) => one.phone.choosing, 8);
  await wait(1200);
  await shot('15_my_phone_with_items');
  await press(item('jammer'));
  await until('the jammer', (one) => one.items.arm === 'jammer', 4);
  await wait(400);
  await shot('16_jam_it');
  await page.keyboard.press('Escape');
  await wait(300);
  await press(item('pot'));
  await until('who gets it', (one) => one.items.arm === 'pot' && one.pointing !== null && !one.phone.up[0], 6);
  await wait(1100);
  await shot('17_who_gets_the_buck');
  // (not back to the one it came from)
  await until('the buck for one of two, or not now', (one) => one.items.prompts.length === 3, 1);
  if (touch) { const to = await page.evaluate(() => window.__match.faceOnScreen(3)); await page.touchscreen.tap(to.x, to.y + 12); }
  else await page.keyboard.press('Digit2');
  await wait(150);
  sentLast('the buck', { t: 'use_item', item: 'pot', targetSeat: at(3) });
  tell((state) => { use(state, { item: 'pot', seats: [ME()], target: at(3) }); state.items.passed = [at(2), ME()]; state.items.used[ME()] = 'pot'; Object.assign(state, { punishedSeat: at(3), deadlineMs: Date.now() + 28000 }); });
  await strip('wok_by_me', 4.2);
  await until('their phone', (one) => one.phone.up[3], 8);
  await wait(800);
  await shot('18_the_buck_is_theirs');
  tell((state) => { use(state, { item: 'jammer', seats: [at(3)] }); state.items.used[at(3)] = 'jammer'; Object.assign(state, { phase: 'item_shown', deadlineMs: Date.now() + 2600 }); });
  await until('the phone down again', (one) => !one.phone.up[3], 6);
  await wait(300);
  await shot('19_jammed');
  // the same seat owes another one: the phone has to come up again
  tell((state) => Object.assign(state, { phase: 'phone_check', punishedSeat: at(3), deadlineMs: Date.now() + 28000 }));
  await until('the second message', (one) => one.phone.up[3], 8);

  // ---- the player is away
  tell((state, all) => {
    Object.assign(state, { round: state.round + 1 });
    state.items.used = [null, null, null, null];
    state.items.away = [false, false, false, false];
    state.items.away[ME()] = true;
    use(state, { item: 'tissue', seats: [ME()] });
    deal(state, all);
    Object.assign(all, { myHand: [], myItems: { mine: ['chair'], peek: null, onBreak: false } });
    state.turnSeat = at(1);
  });
  await wait(6000);
  await shot('20_away');
  if (!/洗手间|restroom/.test((await probe()).note)) problems.push('the line does not say that the player is away');

  // ---- the end: no word of points
  tell((state) => { Object.assign(state, { phase: 'ended', winnerSeat: ME(), rankDeltaWin: 0, rankDeltaLoss: 0 }); state.seats.forEach((one) => { one.alive = one.seat === ME(); }); });
  await page.locator('.v2-paper').waitFor({ state: 'visible', timeout: 25000 }).catch(() => problems.push('the paper did not come up'));
  await wait(900);
  await page.screenshot({ path: `${out}/21_the_paper.png` });
  if (/积分|RP|职级|Grade/i.test(await page.locator('.v2-paper').innerText())) problems.push('the paper speaks of points');
  if (await page.locator('.v2-items').isVisible()) problems.push('the items stay up at the end');
} else {
  // ---- a whole match
  const started = Date.now();
  const minutes = Number(arg('minutes', '20'));
  const used = {};
  const seen = { events: 0, kinds: new Set(), log: [] };
  const taken = new Set();
  const once = async (key) => { if (taken.has(key)) return; taken.add(key); await shot(key); };
  let last = 0;
  let paper = null;
  /** What happens now, every --every (0.3) s. */
  const film = async (name, seconds) => {
    const start = Date.now();
    for (let at = 0.1; at <= seconds; at += Number(arg('every', '0.3'))) {
      await page.waitForTimeout(Math.max(0, start + at * 1000 - Date.now()));
      await page.screenshot({ path: `${out}/play_${name}_${((Date.now() - start) / 1000).toFixed(2)}.jpg`, type: 'jpeg', quality: 88 });
    }
  };
  while (Date.now() - started < minutes * 60000) {
    const now = await probe();
    if (!now?.items && now?.phase !== 'ended') { await page.waitForTimeout(200); continue; }
    const fresh = await page.evaluate((from) => window.__match.events.slice(from), seen.events);
    seen.events += fresh.length;
    for (const event of fresh) {
      seen.log.push(event);
      if (event.kind === 'item' && has('strips')) {
        const [what, , on] = event.info.split(' ');
        const name = `${what}_${event.seat}${on === undefined ? '' : `to${on}`}`;
        const key = `film ${what} ${event.seat === 0 ? 'mine' : on === '0' ? 'on me' : 'other'}`;
        if (!taken.has(key)) { taken.add(key); await film(name, 4.4); }
        continue;
      }
      if (event.kind === 'item') { const what = event.info.split(' ')[0]; if (!seen.kinds.has(what) && !/ on 0/.test(event.info)) { seen.kinds.add(what); await page.waitForTimeout(700); await once(`used_${what}_by_${event.seat}`); } }
    }
    if (await page.locator('.v2-paper').isVisible()) { await page.waitForTimeout(1200); await shot('99_paper'); paper = (await page.locator('.v2-paper').innerText()).replace(/\s+/g, ' '); break; }
    if (Date.now() - last < 700) { await page.waitForTimeout(90); continue; }
    const act = async (what) => { last = Date.now(); await what(); };
    const { items } = now;
    if (items?.dropping) { await once('drop'); await act(() => page.keyboard.press('Digit3')); continue; }
    if (items?.breaking && !items.onBreak && !taken.has(`break${now.round}`)) { taken.add(`break${now.round}`); await once('hide_or_stay'); await act(() => page.keyboard.press('Digit1')); continue; }
    if (items?.arm) {
      await page.waitForTimeout(350);
      await once(`arm_${items.arm}`);
      if (items.arm === 'shredder' && now.picks !== 1) { const place = await page.evaluate(() => window.__match.cardOnScreen(0)); await act(() => (touch ? page.touchscreen.tap(place.x, place.y) : page.mouse.click(place.x, place.y))); continue; }
      if (items.arm === 'stamp') { /* goes with the play below */ }
      else {
        used[items.arm] = (used[items.arm] ?? 0) + 1;
        await act(() => page.keyboard.press(items.arm === 'change' ? 'Digit1' : 'Space'));
        continue;
      }
    }
    const usable = items?.usable.filter((one) => one !== 'tissue' && one !== items.arm) ?? [];
    if (usable.length && !items.arm && !taken.has(`${now.round}:${usable[0]}`)) { taken.add(`${now.round}:${usable[0]}`); await act(() => press(item(usable[0]))); continue; }
    if (now.phase === 'playing' && now.turn === 0) {
      if (now.can.raise) { await act(() => page.keyboard.press('Space')); continue; }
      if (now.can.slam && Math.random() < 0.4 && items.arm !== 'stamp') { await act(() => page.keyboard.press('Digit2')); continue; }
      if (now.holding[0] && !now.picks && now.hands[0].length) { await act(async () => { const place = await page.evaluate(() => window.__match.cardOnScreen(0)); await (touch ? page.touchscreen.tap(place.x, place.y) : page.mouse.click(place.x, place.y)); }); continue; }
      if (now.can.play) { if (items.arm === 'stamp') used.stamp = (used.stamp ?? 0) + 1; await act(() => page.keyboard.press('Digit1')); continue; }
      if (now.can.slam && !now.hands[0].length) { await act(() => page.keyboard.press('Digit2')); continue; }
    }
    if (now.phase === 'phone_check' && now.punished === 0) {
      if (now.can.phone) { await act(() => page.keyboard.press('Digit3')); continue; }
      if (now.phone.choosing) { const app = ['slack', 'teams', 'gchat', 'lark', 'gmail', 'whatsapp', 'wechat'].findIndex((one) => !now.checked.includes(one)); await act(() => page.keyboard.press(`Digit${app + 1}`)); continue; }
    }
    await page.waitForTimeout(80);
  }
  if (!paper) problems.push(`no end after ${minutes} minutes: ${JSON.stringify(await probe()).slice(0, 600)}`);
  else if (/积分|RP|职级|Grade/i.test(paper)) problems.push(`the paper speaks of points: ${paper}`);
  const sent = {};
  line.sent.forEach(({ t, item: what }) => { const key = what ? `${t}:${what}` : t; sent[key] = (sent[key] ?? 0) + 1; });
  writeFileSync(`${out}/log.json`, JSON.stringify(seen.log));
  console.log(JSON.stringify({ seconds: Math.round((Date.now() - started) / 1000), round: line.last.state.round, sent, shown: Object.fromEntries([...seen.kinds].map((kind) => [kind, seen.log.filter((event) => event.kind === 'item' && event.info.startsWith(kind)).length])), refused: line.errors, paper }));
}
console.log(JSON.stringify({ size: `${width}x${height}`, lang, shots: shots.length, problems }));
await browser.close();
process.exit(problems.length ? 1 : 0);
