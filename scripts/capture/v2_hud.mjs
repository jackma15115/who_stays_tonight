// Pictures of everything the interface can show over a match, at one size, in about a minute.
//   node scripts/capture/v2_hud.mjs --size 1920x1080 [--touch] [--lang en] [--dice | --room] [--wear cos,,cave,socialite] [--out captures/wip/game/hud/1080]
//     [--across char_f3]: who sits across (char_m3, the tallest, if not said: over their head is the least room; char_f3 is the shortest)
//     [--flat on|off]: the flat hand of cards (on by itself with --touch)
// The page plays a solo match on a real server (same set-up as v2_match.mjs). What would take a whole match to come by (being
// asked to choose, both ends, a bad line) is brought about by changing the server's messages on their way to the page.
// It fails when a state does not come up, on a page error, when a button of the interface leaves the picture, and when it lies
// over a face, a card, a cup or the bid (`Match.spots`). An open panel or the paper over somebody is listed as `covered`.
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
import { enter } from './enter.mjs';
import { mkdirSync } from 'node:fs';
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const has = (name) => process.argv.includes('--' + name);
const url = arg('url', 'http://127.0.0.1:5183');
const size = arg('size', '1920x1080');
const [width, height] = size.split('x').map(Number);
const lang = arg('lang', 'zh');
const touch = has('touch');
const across = arg('across', 'char_m3');
const out = arg('out', `captures/wip/game/hud/${size}${lang === 'en' ? '_en' : ''}`);
mkdirSync(out, { recursive: true });

const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch });
// (--flat on | off: the player's own cards flat along the bottom, or in the hand; as the browser has it if not said)
if (arg('flat', '')) await page.addInitScript((on) => localStorage.setItem('ol_flat_hand', on === 'on' ? '1' : '0'), arg('flat', ''));
const problems = [];
page.on('pageerror', (error) => problems.push('pageerror ' + String(error).slice(0, 300)));
page.on('console', (message) => message.type() === 'error' && !/WebSocket/.test(message.text()) && problems.push('console ' + message.text().slice(0, 300)));

// ---- the line between the server and the page
const line = { page: null, last: null, held: false, lag: 0, cut: false };
await page.routeWebSocket(/.*/, (socket) => {
  if (!/room/.test(socket.url())) { socket.connectToServer(); return; }
  if (line.cut) { socket.close(); return; }
  const server = socket.connectToServer();
  line.page = socket;
  socket.onMessage((message) => server.send(message));
  server.onMessage((message) => {
    let data = null;
    try { data = JSON.parse(String(message)); } catch { /* not ours */ }
    if (data?.t === 'state') {
      // (the server draws the people: who sits across is always the same here, and whoever has that character gets theirs)
      const seats = data.state.seats;
      const there = seats.find((seat) => seat.seat === (data.mySeat + 2) % 4);
      if (there?.bot && there.charId !== across) {
        const same = seats.find((seat) => seat.bot && seat.charId === across);
        if (same) same.charId = there.charId;
        there.charId = across;
      }
      line.last = data;
      if (!line.held) { socket.send(JSON.stringify(data)); return; }
    }
    if (data?.t === 'pong' && line.lag) { data.ts -= line.lag; socket.send(JSON.stringify(data)); return; }
    if (line.held && data?.t !== 'pong') return;
    socket.send(message);
  });
});
/** The page is told this from now on, and nothing the server says about the match. */
const tell = (change) => { line.held = true; const state = structuredClone(line.last); change(state.state, state.mySeat); line.page.send(JSON.stringify(state)); };

const press = (locator) => (touch ? locator.tap() : locator.click());
const shots = [];
const covered = [];
const shot = async (name) => {
  await page.screenshot({ path: `${out}/${name}.png` });
  shots.push(name);
  // whatever can be pressed or read has to be on the picture
  const off = await page.evaluate(() => [...document.querySelectorAll('.v2-ui button, .v2-ui .xb-panel, .v2-paper, .v2-status, .v2-note, .v2-bid, .v2-hud .xb-chip, .v2-who__plate, .v2-who__line, .v2-last, .v2-turn, .v2-notice')]
    .filter((el) => el.checkVisibility({ opacityProperty: true }))
    .map((el) => ({ el, box: el.getBoundingClientRect() }))
    .filter(({ box }) => box.width && (box.left < -1 || box.top < -1 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1))
    .map(({ el, box }) => `${el.className} ${[box.left, box.top, box.right, box.bottom].map(Math.round)}`));
  if (off.length) problems.push(`${name}: off the picture: ${off.join('; ')}`);
  // and nothing of it over what is played with
  const over = await page.evaluate(() => {
    const spots = window.__match?.spots?.() ?? [];
    const parts = [...document.querySelectorAll('.v2-hud .xb-chip, .v2-note, .v2-bid, .xb-hint, .v2-who__plate, .v2-who__line, .v2-last, .v2-turn, .v2-status, .v2-tool, .v2-notice, .v2-ui .xb-panel, .v2-talk__list, .v2-paper, .v2-end__do')].filter((el) => el.checkVisibility({ opacityProperty: true }));
    const found = new Map();
    for (const el of parts) {
      const box = el.getBoundingClientRect();
      // (the clock on the wall: only a notice, which stays, has to leave it free)
      const under = spots.filter(({ what }) => what !== 'wall clock' || el.classList.contains('v2-notice')).filter(({ x, y }) => x > box.left && x < box.right && y > box.top && y < box.bottom).map(({ what }) => what);
      if (under.length) found.set(String(el.className).split(' ').filter((one) => /^(v2|xb-(chip|hint|panel))/.test(one)).join('.'), [...new Set(under.map((what) => what.replace(/\.\d+$/, '')))].join(', '));
    }
    return [...found].map(([part, what]) => `${part} over ${what}`);
  });
  // (with the head back, for three seconds, somebody is low in the corner where the talk button is)
  for (const line of over) (/panel|menu|talk__list|paper|end__do/.test(line) || name === '07d_my_loss' ? covered : problems).push(`${name}: ${line}`);
};
const probe = () => page.evaluate(() => window.__match?.probe() ?? null);
const until = async (label, test, seconds = 40) => {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) { const now = await probe(); if (now && (await test(now))) return now; await page.waitForTimeout(100); }
  problems.push(`${label} did not come up`);
  return null;
};
const done = async () => {
  console.log(JSON.stringify({ size, lang, shots: shots.length, problems, covered }));
  await browser.close();
  process.exit(problems.length ? 1 : 0);
};

// ---- in
await enter(page, { url, touch, lang, wear: arg('wear', ''), mode: has('dice') ? 3 : 0, level: 1, room: has('room') });
if (has('room')) {
  await page.locator('.v2-waiting').waitFor({ state: 'visible', timeout: 30000 }).catch(() => problems.push('the waiting room did not come up'));
  await page.waitForTimeout(2500);
  await shot('10_waiting_room');
  await press(page.locator('.v2-corner .v2-tool[aria-expanded]'));
  await page.waitForTimeout(300);
  await shot('10b_waiting_room_menu');
  await done();
}
// ---- the match
await until('the match', (now) => now.live && now.status !== '', 90);
// (another's turn, or the player's own where they begin)
// (nobody's plate is up by itself: whose turn it is says that the first turn has come)
await until('the first turn', (now) => now.time !== '' || (now.turn > 0 && now.phase === 'playing'), 20);
await page.waitForTimeout(1300);
await shot('01_rest');
{
  // the true card: on a computer over the middle of the table (in the picture, clear of faces and cards) and not in the status line;
  // on a touch screen in the status line only; none in the dice game (trueCard.ts)
  const held = await page.evaluate(() => ({ ...window.__match.trueCardOnScreen(), tag: document.querySelector('.v2-status__card')?.checkVisibility() ?? false, spots: window.__match.spots() }));
  const desk = !touch && !has('dice');
  const box = held.box;
  if (desk && (!box || held.shown < 1)) problems.push('01_rest: the true card is not over the table');
  if (desk && box && (box.left < 0 || box.top < 0 || box.right > width || box.bottom > height)) problems.push(`01_rest: the true card leaves the picture ${[box.left, box.top, box.right, box.bottom].map(Math.round)}`);
  const under = box ? held.spots.filter(({ what, x, y }) => what !== 'true card' && what !== 'wall clock' && x > box.left && x < box.right && y > box.top && y < box.bottom).map(({ what }) => what) : [];
  if (under.length) problems.push(`01_rest: the true card over ${[...new Set(under)].join(', ')}`);
  if (!desk && box) problems.push('01_rest: a true card over the table ' + (touch ? 'on a touch screen' : 'in the dice game'));
  if (desk && held.tag) problems.push('01_rest: the true card is in the status line too');
  if (touch && !has('dice') && !held.tag) problems.push('01_rest: no true card in the status line on a touch screen');
}
await until("the player's turn", (now) => now.turn === 0 && now.time !== '' && (now.dice ? now.dice.ready : now.can.raise || now.holding[0]), 60);
// (no more news from the server: the match stands still for the pictures)
line.held = true;
if (!has('dice') && !(await probe()).holding[0]) await page.keyboard.press('Space');
await page.waitForTimeout(2200);
await shot('02_my_turn');
if (!has('dice')) {
  // the one before the player has just played: once both cards lie on the table, the mark over their head says how many and how
  // many are left, lit as it is the player's to answer. Not said over the bar, not in the status line, and no plate stays up
  tell((state, me) => {
    const seat = (me + 3) % 4;
    Object.assign(state, { lastPlay: { seat, count: 2 }, pileCount: state.pileCount + 2, turnSeat: me, deadlineMs: Date.now() + 45000 });
    const who = state.seats.find((one) => one.seat === seat);
    who.handCount = Math.max(0, who.handCount - 2);
  });
  const marked = await until('the mark of the last play, lit', (now) => /^(出 2 剩 \d+|2 played \d+ left)$/.test(now.marks[3]?.play ?? '') && now.marks[3].lit, 8);
  await page.waitForTimeout(150);
  await shot('02c_just_played');
  await page.waitForTimeout(1200);
  await shot('02d_answer_it');
  const now = await probe();
  if (/上家|桌上|出了|on the table|played/.test(now.status)) problems.push(`02d: the status line says the last play: ${now.status}`);
  if (/出了 2|played 2/.test(now.note)) problems.push(`02d: the last play is said over the bar: ${now.note}`);
  if (marked && now.marks.some((mark, k) => k !== 3 && mark.play)) problems.push(`02d: more than one mark of a play: ${JSON.stringify(now.marks)}`);
  const plates = await page.evaluate(() => [...document.querySelectorAll('.v2-who:not(.v2-who--me) .v2-who__plate')].filter((el) => el.checkVisibility()).length);
  if (plates) problems.push(`02d: ${plates} plates up that nobody asked for`);
}
if (has('dice')) {
  await page.keyboard.press('Space');
  await page.waitForTimeout(1500);
  await shot('02b_under_the_cup');
  await page.keyboard.press('Space');
  await page.waitForTimeout(1200);
}

if (touch) {
  const at = await page.locator('.v2-talk__row .v2-tool').last().boundingBox();
  await page.mouse.move(at.x + 10, at.y + 10);
  await page.mouse.down();
} else await page.keyboard.down('Tab');
await page.waitForTimeout(400);
await shot('03_plates');
// (asked for: everybody's plate is up)
const asked = await page.evaluate(() => [...document.querySelectorAll('.v2-who:not(.v2-who--me) .v2-who__plate')].filter((el) => el.checkVisibility()).length);
if (asked < 3) problems.push(`03_plates: ${asked} of the others' plates up when they are asked for`);
if (touch) await page.mouse.up();
else await page.keyboard.up('Tab');
if (has('dice')) {
  // the player's turn, and a bid on the table: everything about the bid is up at once
  tell((state, me) => Object.assign(state, { currentBid: { seat: (me + 3) % 4, quantity: (line.last.state.currentBid?.quantity ?? 2) + 1, face: 2 }, turnSeat: me, deadlineMs: Date.now() + 45000 }));
  await page.waitForTimeout(3500);
  await until('the bid to answer', (now) => now.turn === 0 && now.dice.ready, 15);
  if (!(await page.locator('.v2-bid').isVisible())) problems.push('the bid panel is not up');
  await shot('03b_a_bid_to_answer');
}
await press(page.locator('.v2-corner .v2-tool[aria-expanded]'));
await page.waitForTimeout(300);
await shot('04_menu');
await press(page.locator('.v2-corner .v2-tool[aria-expanded]'));

// ---- talk: from the others at their heads, then the player's own
const seatOf = (k) => (line.last.mySeat + k) % 4;
// (words without a key are what a person types: they always come up, however many at once. An AI line has a key, and an AI reaction
// comes as an emoji: of those one at a time, chatter.ts)
const said = (k, words) => line.page.send(JSON.stringify({ t: 'chat', msg: { id: 'x' + k + Math.random(), seat: seatOf(k), name: line.last.state.seats[seatOf(k)].name, text: words, ts: Date.now() } }));
const spoken = (k, key) => line.page.send(JSON.stringify({ t: 'chat', msg: { id: 'k' + k + Math.random(), seat: seatOf(k), name: line.last.state.seats[seatOf(k)].name, text: '……', key, ts: Date.now() } }));
said(1, lang === 'en' ? 'You keep looking at your phone. Nervous?' : '你老看手机干什么，心虚？');
said(2, lang === 'en' ? 'Mine were real.' : '我那张是真的。');
// (an AI reaction beside two people's lines: it does not come up)
line.page.send(JSON.stringify({ t: 'emoji', seatIndex: seatOf(3), emoji: '\u{1F921}', username: 'x', ts: Date.now() }));
await page.waitForTimeout(500);
await shot('05_said');
// (as long as people type, by all three at once; then as long as a person can type)
await page.waitForTimeout(5200);
const LONG = lang === 'en' ? ['Not many messages left on that phone, are there?', 'Decided yet? I have a last train to catch.', 'Want me to order you a late snack?'] : ['你手机里没点开的，可没剩几条了。', '想好没有？我还赶末班车呢。', '要不要顺便帮你点份夜宵？'];
LONG.forEach((words, i) => said(i + 1, words));
await page.waitForTimeout(500);
await shot('05b_said_long');
await page.waitForTimeout(6500);
const TYPED = lang === 'en' ? 'I have been here since eight in the morning and I am telling you those two cards were exactly what I said they were' : '我从早上八点坐到现在，一口热饭没吃上，这两张牌真的就是我说的那种，你要是不信你就掀开看，掀错了你自己去点手机，别到时候又说是我坑你，咱们俩工位挨着呢';
said(1, TYPED);
await page.waitForTimeout(500);
await shot('05c_said_typed_side');
said(2, TYPED);
await page.waitForTimeout(500);
await shot('05d_said_typed_both');
await page.waitForTimeout(6500);
await press(page.locator('.v2-talk__row .v2-tool').first());
await page.waitForTimeout(300);
await page.locator('.v2-talk__say input').fill(lang === 'en' ? 'Two of those were real, promise' : '这两张真是真的，骗你干嘛');
// (all three AI players at once, and a reaction: one bubble comes up, the rest is dropped, voice and all)
['wrong_call_1', 'round_1', 'hour_1'].forEach((key, i) => spoken(i + 1, key));
line.page.send(JSON.stringify({ t: 'emoji', seatIndex: seatOf(2), emoji: '\u{1F440}', username: 'x', ts: Date.now() }));
await page.waitForTimeout(400);
await shot('06_talk');
const bubbles = await page.locator('.v2-who:not(.v2-who--me) .v2-who__line').count();
if (bubbles !== 1) problems.push(`06_talk: ${bubbles} bubbles of the others at once (one wanted: chatter.ts)`);
await page.keyboard.press('Enter');
await press(page.locator('.v2-talk__icons button').nth(4));
// (a phone's bar has a button of its own for what was said, and one to close it)
const past = page.locator('.v2-talk__past');
if (await past.isVisible()) {
  await press(past);
  await page.waitForTimeout(300);
  await shot('06a_what_was_said');
  await press(page.locator('.v2-talk__shut'));
} else await press(page.locator('.v2-talk__row .v2-tool').first());
await page.waitForTimeout(300);
await shot('06b_own_reaction');
if (!touch && !has('dice')) {
  // the button that was clicked last must not keep the keyboard: Space lays the cards down and raises them again
  for (const up of [false, true]) {
    await page.keyboard.press('Space');
    await until(up ? 'the cards raised again by Space' : 'the cards laid down by Space', (now) => now.holding[0] === up, 6);
    await page.waitForTimeout(700);
  }
  if (await page.locator('.v2-talk__panel').isVisible()) problems.push('Space opened the talk panel');
}

// ---- the player chooses who checks
if (!has('dice')) {
  await page.waitForTimeout(3500);
  tell((state, me) => Object.assign(state, { phase: 'choose_target', chooserSeat: me, turnSeat: me, deadlineMs: Date.now() + 13000 }));
  await until('the choice', (now) => now.pointing !== null, 12);
  await page.waitForTimeout(1500);
  if (!touch) {
    const at = await page.evaluate(() => window.__match.faceOnScreen(3));
    await page.mouse.move(at.x, at.y + 20);
    await page.waitForTimeout(900);
  }
  await shot('07_choose');
  if (!touch) await page.mouse.move(width / 2, height / 2);
  // the time to choose runs out: the server has chosen, and the picture goes on to that person's phone
  tell((state, me) => Object.assign(state, { phase: 'phone_check', chooserSeat: null, punishedSeat: (me + 2) % 4, deadlineMs: Date.now() + 20000 }));
  await until('the phone of whoever was chosen for the player', (now) => now.pointing === null && now.phone.up[2], 12);
  await page.waitForTimeout(900);
  await shot('07b_chosen_for_me');
  // the player's own phone, and the one message that keeps them here
  tell((state, me) => Object.assign(state, { phase: 'phone_check', chooserSeat: null, punishedSeat: me, deadlineMs: Date.now() + 20000 }));
  await until("the player's phone to take", (now) => now.can.phone, 12);
  await page.keyboard.press('Digit3');
  await until('the choice on the phone', (now) => now.phone.choosing, 12);
  await page.waitForTimeout(1200);
  await shot('07c_my_phone');
  tell((state, me) => {
    Object.assign(state, { phase: 'phone_result', punishedSeat: me, phoneResult: { seat: me, app: 'gmail', hitBomb: true }, deadlineMs: Date.now() + 5000 });
    Object.assign(state.seats.find((seat) => seat.seat === me), { alive: false, overtimeApp: 'gmail' });
  });
  await until('the line about the loss', (now) => /今晚加班|overtime tonight/.test(now.note), 15);
  // (the view sinks to the hands as the phone goes down, and the picture goes a shade darker)
  await until('the view going down to the hands', (now) => now.exposure < 0.9 && page.evaluate(() => window.__match.stage.look.pitch > 0.5), 8);
  await shot('07d_my_loss');
  // (then the view is the player's again, and the phone comes up with the notice; Space or a tap puts it away)
  await until('the view back up', () => page.evaluate(() => window.__match.stage.look.pitch < 0.3), 8);
  await until('the notice on the phone', (now) => now.notice && now.phone.up[0], 12);
  await page.waitForTimeout(1300);
  await shot('07d2_my_notice');
  if (touch) await page.locator('.v2-hud .xb-chip', { hasText: '收起手机' }).or(page.locator('.v2-hud .xb-chip', { hasText: 'Put it away' })).first().tap();
  else await page.keyboard.press('Space');
  await until('the notice put away', (now) => !now.notice && !now.phone.up[0], 6);
  // nobody is left to wait for: the match says that it hurries
  await until('the line about the rest being quick', (now) => /快进|fast/.test(now.status), 12);
  await page.waitForTimeout(3500);
  await shot('07e_the_rest_is_quick');
} else {
  // a wrong 正好 of the player's own: the dice are counted, and it is they who drink
  tell((state, me) => {
    const allDice = {};
    state.seats.forEach((seat, i) => { allDice[seat.seat] = seat.seat === me ? line.last.myDice ?? [1, 2, 3, 4, 5] : [2, 3, 5, 6, (i % 6) + 1]; });
    const bid = { seat: (me + 3) % 4, quantity: 9, face: 4 };
    const actualCount = Object.values(allDice).flat().filter((die) => die === 4 || die === 1).length;
    state.seats.find((seat) => seat.seat === me).energyDrinks = 1;
    Object.assign(state, { phase: 'dice_reveal', currentBid: bid, turnSeat: me, deadlineMs: Date.now() + 7000, diceReveal: { callerSeat: me, bidderSeat: bid.seat, callType: 'spot_on', bid, actualCount, allDice, punishedSeats: [me] } });
  });
  await until('the count after a wrong call', () => page.evaluate(() => window.__match.events.some(({ kind }) => kind === 'count')), 15);
  await page.waitForTimeout(500);
  await shot('07_wrong_exact');
  await until("the player's own can", () => page.evaluate(() => window.__match.events.some(({ kind, seat }) => kind === 'drink' && seat === 0)), 15);
  await page.waitForTimeout(1300);
  await shot('07b_my_can');
  await page.waitForTimeout(4200);
  await shot('07c_after_my_can');
}

// ---- both ends
// (the paper pays what the account is paid, whichever of the two messages comes first; until then the row is not there)
const pay = () => page.evaluate(() => [...document.querySelectorAll('.v2-paper dl > div')].find((row) => /加班费|Overtime Pay/.test(row.querySelector('dt').textContent))?.querySelector('dd').textContent);
const settle = (won) => {
  const uid = line.last.state.seats.find((seat) => seat.seat === line.last.mySeat).userId;
  line.page.send(JSON.stringify({ t: 'match_result', winnerSeat: 0, rewardCoins: 200, rankDeltaWin: 32, rankDeltaLoss: -20, settlements: { [uid]: { userId: uid, coinsDelta: won ? 200 : 40, rankDelta: won ? 32 : -20, newRankPoints: 1000 } } }));
};
const finish = async (won, label) => {
  if (won) settle(won);
  tell((state, me) => {
    const winner = won ? me : (me + 2) % 4;
    Object.assign(state, { phase: 'ended', winnerSeat: winner, rewardCoins: 200, rankDeltaWin: 32, rankDeltaLoss: -20, turnSeat: winner });
    state.seats.forEach((seat) => { seat.alive = seat.seat === winner; });
  });
  await page.locator('.v2-paper').waitFor({ state: 'visible', timeout: 25000 }).catch(() => problems.push(`${label} did not come up`));
  await page.waitForTimeout(900);
  if (!won) {
    if ((await pay()) !== undefined) problems.push(`${label}: pay before it is settled: ${await pay()}`);
    settle(won);
    await page.waitForTimeout(200);
  }
  if ((await pay()) !== (won ? '+200' : '+40')) problems.push(`${label}: the paper pays ${await pay()}`);
  await shot(label);
};
await finish(false, '08_overtime');
tell((state) => Object.assign(state, { round: state.round + 1 }));
await page.waitForTimeout(1500);
if (await page.locator('.v2-paper').isVisible()) problems.push('the paper stays up in a new match');
await finish(true, '09_clocked_out');

// ---- trouble with the line
// (dice: the player's turn on a bid, before they have looked under their cup)
tell((state, me) => Object.assign(state, { round: state.round + 2 }, has('dice') ? { turnSeat: me, currentBid: { seat: (me + 3) % 4, quantity: 4, face: 2 }, deadlineMs: Date.now() + 45000 } : {}));
await page.waitForTimeout(3500);
line.lag = 1400;
await page.waitForFunction(() => document.querySelector('.v2-slow'), null, { timeout: 15000 }).catch(() => problems.push('the delay did not come up'));
line.page.send(JSON.stringify({ t: 'error', msg: lang === 'en' ? 'Not your turn' : '还没轮到你' }));
await page.waitForTimeout(400);
await shot('11_slow_and_refused');
line.cut = true;
line.page.close();
await page.waitForTimeout(4200);
await shot('12_reconnecting');
await page.locator('.v2-notice .xb-btn').first().waitFor({ state: 'visible', timeout: 25000 }).catch(() => problems.push('the offline notice did not come up'));
await page.waitForTimeout(400);
await shot('13_offline');
await done();
