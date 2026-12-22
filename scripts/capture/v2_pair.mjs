// Two people in one private room, from the waiting room to the end paper: the host at 1366x768 with
// mouse and keys, the guest on a phone held sideways (844x390, touch only). AI players fill the other two seats.
//   node scripts/capture/v2_pair.mjs [--url http://127.0.0.1:5183] [--out captures/wip/game/pair] [--mode 0] [--level 1] [--minutes 12]
//                                    [--db <file the server was started with>]   (then the host owns and wears a cosplay)
//                                    [--back] [--slow] [--leave]
//   --back: the guest closes the tab in the second round and opens the game again. --slow: the host lets a turn's time run out.
//   --leave: the guest leaves for good in the third round.
// All the way through: what both see is compared (cards, phones, turn, who looks at whom), what the server tells each is read for
// secrets, and at the end when each saw what (scripts/capture/v2_pair.page.js).
// It fails on a page error, when what the two see does not agree, when a word said by one is not over that one's head at the
// other, when a paper does not come up, or when a paper's points or pay are not the account's.
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { enter } from './enter.mjs';
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const url = arg('url', 'http://127.0.0.1:5183');
const out = arg('out', 'captures/wip/game/pair');
const mode = Number(arg('mode', '0'));
const minutes = Number(arg('minutes', '12'));
const db = arg('db', '');
const has = (name) => process.argv.includes('--' + name);
const items = mode === 4;
mkdirSync(out, { recursive: true });

const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const problems = [];
const say = (...what) => console.log(((Date.now() - started) / 1000).toFixed(1), ...what);
const started = Date.now();
const open = async (who, viewport, touch) => {
  const context = await browser.newContext({ viewport, hasTouch: touch });
  const page = await context.newPage();
  page.on('pageerror', (error) => problems.push(`${who}: ${String(error).slice(0, 300)}`));
  page.on('console', (message) => message.type() === 'error' && problems.push(`${who}: console ${message.text().slice(0, 300)}`));
  const player = { who, page, context, touch, moved: 0, shots: new Set(), name: '', told: null, refused: [], sent: {} };
  hear(player);
  return player;
};
// ---- what the server tells each of them: nothing that only somebody else may know
const SEAT = 'seat userId name bot difficulty charId outfitId alive connected handCount checkedApps overtimeApp energyDrinks'.split(' ');
const STATE = 'roomId code isPrivate gameMode hostSeat phase round targetCard turnSeat deadlineMs startedAt pileCount lastPlay reveal chooserSeat punishedSeat punishQueue phoneResult currentBid diceReveal winnerSeat rewardCoins rankDeltaWin rankDeltaLoss seats items'.split(' ');
const ITEMS = 'counts used away turnDir urges stamped passed event'.split(' ');
const EVENT = 'n item seats target card apps void'.split(' ');
const secrets = new Set();
const only = (what, thing, keys) => Object.keys(thing ?? {}).forEach((key) => keys.includes(key) || secrets.add(`${what}.${key}`));
const hear = (player) => player.page.on('websocket', (socket) => {
  socket.on('framesent', ({ payload }) => { try { const { t } = JSON.parse(payload); player.sent[t] = (player.sent[t] ?? 0) + 1; } catch { /* not ours */ } });
  socket.on('framereceived', ({ payload }) => {
    let msg; try { msg = JSON.parse(payload); } catch { return; }
    if (msg.t === 'error') player.refused.push(msg.msg);
    if (msg.t !== 'state') return;
    player.told = msg;
    only('message', msg, 't state mySeat myHand myDice myItems serverTs ackActionId seq'.split(' '));
    only('state', msg.state, STATE);
    msg.state.seats.forEach((seat) => only('seat', seat, SEAT));
    only('items', msg.state.items, ITEMS);
    only('event', msg.state.items?.event, EVENT);
    if (msg.state.items?.event?.item === 'shredder' && msg.state.items.event.card) secrets.add('the shredded card');
    // (the bomb of somebody who is still in is known to nobody)
    msg.state.seats.forEach((seat) => seat.alive && seat.overtimeApp && msg.state.phase !== 'phone_result' && msg.state.phase !== 'ended' && secrets.add(`the overtime app of seat ${seat.seat}, who is in`));
  });
});
const host = await open('host', { width: 1366, height: 768 }, false);
const guest = await open('guest', { width: 844, height: 390 }, true);
const both = [host, guest];
const page = readFileSync(new URL('./v2_pair.page.js', import.meta.url), 'utf8');
const pageSide = (player) => player.page.evaluate(page);
const shot = async (player, name) => { if (player.shots.has(name)) return; player.shots.add(name); await player.page.screenshot({ path: `${out}/${name}_${player.who}.png` }); };
const press = (player, locator) => (player.touch ? locator.tap({ timeout: 5000 }) : locator.click({ timeout: 5000 }));
const probe = (player) => player.page.evaluate(() => window.__match?.probe() ?? null);
const api = (player, path, body) => player.page.evaluate(async ([where, what]) => {
  const answer = await fetch(where, { method: what ? 'POST' : 'GET', headers: { 'content-type': 'application/json', authorization: `Bearer ${localStorage.getItem('ol_token')}` }, body: what ? JSON.stringify(what) : undefined });
  return answer.json();
}, [path, body ?? null]);

// ---- the waiting room
host.name = await enter(host.page, {
  url, mode, room: true,
  onAccount: async (name) => {
    if (!db) return;
    spawnSync('python', ['-c', 'import sqlite3,sys; c=sqlite3.connect(sys.argv[1],timeout=10); c.execute("UPDATE users SET coins=5000 WHERE username=?",(sys.argv[2],)); c.commit()', db, name], { stdio: 'inherit' });
    await api(host, '/api/shop/buy', { itemId: 'outfit_f1_5' });
    const { user, error } = await api(host, '/api/shop/equip', { charId: 'char_f1', outfitId: 'outfit_f1_5' });
    say('host wears', error ?? `${user.equippedCharId} ${user.equippedOutfitId}`);
  },
});
const code = await host.page.locator('.v2-waiting__head b').innerText({ timeout: 40000 });
say('room', code);
guest.name = await enter(guest.page, { url, touch: true, code });
await guest.page.locator('.v2-waiting').waitFor({ state: 'visible', timeout: 40000 });
await host.page.waitForFunction((name) => document.querySelector('.v2-waiting')?.innerText.includes(name), guest.name, { timeout: 20000 }).catch(() => problems.push('the host does not see the guest come'));
await host.page.waitForTimeout(6000);
for (const player of both) {
  say(player.who, 'reads', (await player.page.locator('.v2-waiting').innerText()).replace(/\s+/g, ' '));
  await shot(player, '01_waiting');
}
await press(host, host.page.locator('.v2-btn--go'));
for (const player of both) player.coins = (await api(player, '/api/me')).user.coins;
for (const player of both) await player.page.waitForFunction(() => window.__match?.probe().live === true && window.__match.probe().hands[0].length > 0, null, { timeout: 60000 }).catch(() => problems.push(`${player.who}: no match`));
for (const player of both) await pageSide(player);
say('both in the match');
const first = [await probe(host), await probe(guest)];
say('worn', JSON.stringify(first.map(({ cast, worn }) => [cast, worn])));
if (db && !first[0].worn[0]) problems.push('the host does not wear what they have equipped');
if (first[0].target !== first[1].target || first[0].round !== first[1].round) problems.push('the two see different rounds');

// ---- the moves: what each may do, by their own means
const chip = (player, label) => player.page.locator('.v2-hud .xb-chip', { hasText: label }).first();
const act = async (player, key, label) => { player.moved = Date.now(); if (player.touch) await press(player, chip(player, label)).catch((error) => problems.push(`guest: ${label}: ${String(error).slice(0, 120)}`)); else await player.page.keyboard.press(key); };
const APPS = ['slack', 'teams', 'gchat', 'lark', 'gmail', 'whatsapp', 'wechat'];
const itemMove = async (player, now) => {
  const { items: have } = now;
  const key = async (code) => { player.moved = Date.now(); await player.page.keyboard.press(code); return true; };
  if (have.dropping) return key('Digit1');
  // (in the second round the guest hides, so that both see an empty place)
  if (have.breaking && !have.onBreak && player === guest && have.usable.includes('tissue') && !player.hid) { player.hid = true; return key('Digit1'); }
  if (have.arm === 'shredder' && now.picks !== 1) {
    const at = await player.page.evaluate(() => window.__match.cardOnScreen(0));
    player.moved = Date.now();
    if (at) await (player.touch ? player.page.touchscreen.tap(at.x, at.y) : player.page.mouse.click(at.x, at.y));
    return true;
  }
  if (have.arm && have.arm !== 'stamp') { await same(`item_${have.arm}`); return key(have.arm === 'change' ? 'Digit1' : 'Space'); }
  const next = have.usable.filter((one) => one !== 'tissue' && one !== have.arm)[0];
  if (next && !have.arm && player.tried !== `${now.round}:${next}`) {
    player.tried = `${now.round}:${next}`;
    player.moved = Date.now();
    await press(player, player.page.locator(`.v2-item[data-item="${next}"]`).first()).catch((error) => problems.push(`${player.who}: item ${next}: ${String(error).slice(0, 120)}`));
    return true;
  }
  return false;
};
const move = async (player, now) => {
  if (Date.now() - player.moved < 900 || player.away || player.asleep) return;
  if (now.items && (await itemMove(player, now))) return;
  if (now.can.raise) return void (await act(player, 'Space', '举牌'));
  if (now.phase === 'phone_check' && now.punished === 0) {
    if (now.can.phone) return void (await act(player, 'Digit3', '查手机'));
    if (!now.phone.choosing) return;
    const app = APPS.filter((one) => !now.checked.includes(one))[0];
    const at = await player.page.evaluate((id) => window.__match.appOnScreen(id), app);
    await player.page.waitForTimeout(700);
    await shot(player, '05_my_phone');
    if (player.touch) await player.page.touchscreen.tap(at.x, at.y); else await player.page.mouse.click(at.x, at.y);
    player.moved = Date.now();
    return;
  }
  if (now.pointing !== null) {
    const at = await player.page.evaluate((k) => window.__match.faceOnScreen(k), [2, 1, 3].find((k) => now.alive[k]));
    if (player.touch) await player.page.touchscreen.tap(at.x, at.y + 15); else await player.page.mouse.click(at.x, at.y + 15);
    player.moved = Date.now();
    return;
  }
  if (now.phase !== 'playing' || now.turn !== 0 || !now.holding[0] || !now.hands[0].length) return;
  await shot(player, '02_my_turn');
  if (now.can.play) return void (await act(player, 'Digit1', '出牌'));
  if (now.can.slam && Math.random() < 0.45) return void (await act(player, 'Digit2', '质疑'));
  const at = await player.page.evaluate((i) => window.__match.cardOnScreen(i), Math.max(0, now.hands[0].indexOf(now.target)));
  if (at) { if (player.touch) await player.page.touchscreen.tap(at.x, at.y); else await player.page.mouse.click(at.x, at.y); player.moved = Date.now() - 500; }
};

// ---- talk: each says something, the other has to see it over the right head
const talk = async (from, to, words) => {
  const hears = (await probe(to)).plates.length;
  await press(from, from.page.locator('.v2-talk__row .v2-tool').first());
  await from.page.locator('.v2-talk__say input').fill(words);
  await from.page.locator('.v2-talk__say button').click();
  const seen = await to.page.waitForFunction((text) => { const k = window.__match.probe().plates.findIndex((line) => line.includes(text)); return k < 0 ? false : String(k); }, words, { timeout: 6000 }).then((found) => found.jsonValue(), () => null);
  await to.page.waitForTimeout(350);
  await shot(to, `03_hears_${from.who}`);
  const name = await to.page.evaluate((k) => window.__match.nameAt?.(Number(k)) ?? '', seen);
  say(to.who, 'hears', from.who, 'at seat', seen, name);
  if (seen === null || hears === 0) problems.push(`${to.who} does not see what ${from.who} says`);
  else if (name !== from.name) problems.push(`${to.who} hears ${from.who} from ${name}`);
  await press(from, from.page.locator(from.touch ? '.v2-talk__shut' : '.v2-talk__row .v2-tool').first());
};
await host.page.waitForTimeout(2500);
await talk(host, guest, '这两张是真的');
await talk(guest, host, '你先质疑他');

// ---- what both see, at the same time
const sees = (player) => player.page.evaluate(() => window.__sees?.() ?? null).catch(() => null);
/** Both screens in the same second. */
const pairs = new Map();
async function same(name) {
  if (pairs.has(name) || both.some((player) => player.away)) return;
  pairs.set(name, true);
  await Promise.all(both.map((player) => player.page.screenshot({ path: `${out}/same_${String(pairs.size).padStart(2, '0')}_${name}_${player.who}.jpg`, type: 'jpeg', quality: 86 })));
}
// (each page shows a thing when its own table is ready for it: what differs for longer than this is a fault)
const LAG = 4500;
const differs = new Map();
const lasting = {};
const looks = { asked: 0, met: 0, by: {}, clocks: 0 };
let comparedAt = 0;
const compare = (a, b) => {
  const now = Date.now();
  // (while the script did something else nobody looked: what differed before that has no length)
  if (now - comparedAt > 1500) differs.clear();
  comparedAt = now;
  const check = (what, one, other) => {
    if (one === other) { const since = differs.get(what); if (since) { const kind = what.replace(/^seat \d /, ''); lasting[kind] = Math.max(lasting[kind] ?? 0, now - since.at); } differs.delete(what); return; }
    const since = differs.get(what) ?? { at: now, told: false };
    differs.set(what, since);
    if (!since.told && now - since.at > LAG) { since.told = true; problems.push(`round ${a.round} ${a.phase}: ${what} host ${one} guest ${other} for ${LAG} ms`); }
  };
  for (const what of ['phase', 'round', 'target', 'turn', 'alive', 'played', 'open']) check(what, a[what], b[what]);
  for (let seat = 0; seat < 4; seat += 1) for (const what of ['cards', 'up', 'phone', 'there', 'name']) check(`seat ${seat} ${what}`, a.seats[seat][what], b.seats[seat][what]);
  // (nobody can read another's cards)
  [a, b].forEach((one, i) => one.seats.forEach((seat, at) => { if (at !== one.me && seat.read && one.phase !== 'ended') secrets.add(`${['host', 'guest'][i]} can read ${seat.read} cards of seat ${at}`); }));
  // (a frame of one page may be a little older than the other's)
  if (a.phase === b.phase && a.phase !== 'ended') looks.clocks = Math.max(looks.clocks, Math.abs(a.wall - b.wall - (a.asked - b.asked) / 1000));
  // whose eyes are on the one whose turn it is, and is it the same person in both pages
  if (a.phase === 'playing' && b.phase === 'playing') for (let seat = 0; seat < 4; seat += 1) {
    const of = [a, b].map((one) => one.seats[seat].looks);
    if (seat === a.me || seat === b.me || a.alive.split(',')[seat] !== 'true') continue;
    looks.asked += 1; if (of[0] === of[1]) looks.met += 1;
    looks.by[of.join('/')] = (looks.by[of.join('/')] ?? 0) + 1;
  }
};

// ---- where the two look, and how they hold their cards, is seen by the other
const drag = async (player, dx) => {
  const { width, height } = player.page.viewportSize();
  await player.page.mouse.move(width / 2, height * 0.35);
  await player.page.mouse.down();
  for (let i = 1; i <= 8; i += 1) { await player.page.mouse.move(width / 2 + (dx * i) / 8, height * 0.35); await player.page.waitForTimeout(25); }
  await player.page.mouse.up();
};
const regard = async () => {
  for (const player of both) player.asleep = true;
  const seats = (await Promise.all(both.map(sees))).map((one) => one.me);
  // (0.0042 radians for a pixel; the other sits 47 degrees round)
  const round = (from, to) => ((to - from + 4) % 4 === 1 ? 190 : (to - from + 4) % 4 === 3 ? -190 : 0);
  await Promise.all([drag(host, round(seats[0], seats[1])), drag(guest, round(seats[1], seats[0]))]);
  await host.page.waitForTimeout(2500);
  const looked = await Promise.all([0, 1].map((i) => both[i].page.evaluate(async (seat) => { const m = window.__match; const list = []; for (let n = 0; n < 12; n += 1) { const { looks, busy } = window.__sees().seats[seat]; list.push(busy ? 'busy' : looks); await new Promise((done) => setTimeout(done, 200)); } const performer = m.table.performers[(seat - m.mySeat + 4) % 4]; return { list, on: list.filter((one) => one === m.mySeat).length, free: list.filter((one) => one !== 'busy').length, seen: m.others.seen[seat], me: m.mySeat, led: performer.led === null ? null : performer.led === 'cards' ? 'cards' : m.table.eyesAt.indexOf(performer.led) }; }, seats[1 - i])));
  await same('they_look_at_each_other');
  say('the other one looks at me:', JSON.stringify(looked));
  // (a short look at their own cards in between is nobody's fault, and in the middle of a gesture the eyes have work)
  looked.forEach(({ on, free }, i) => on < free * 0.6 && problems.push(`${both[1 - i].who} looks at ${both[i].who}, and is not seen to (${on} of ${free})`));
  await Promise.all([drag(host, -round(seats[0], seats[1])), drag(guest, -round(seats[1], seats[0]))]);
  await Promise.all(both.map(async (player, i) => {
    const other = both[1 - i];
    const round = (await probe(player)).round;
    // (only the hands of whoever has to open a phone, and everybody's while cards are turned over, are the match's own)
    const going = async () => { const now = await probe(other); say(`  ${player.who}'s cards, ${other.who} is at`, now.phase, now.round, 'up', await up()); return ['playing', 'phone_check', 'phone_result'].includes(now.phase) && now.round === round && now.punished !== [0, 1, 2, 3].find((k) => (seats[1 - i] + k) % 4 === seats[i]); };
    const up = () => other.page.evaluate((seat) => window.__sees().seats[seat].up, seats[i]);
    if (!(await up())) { await act(player, 'Space', '举牌'); await other.page.waitForTimeout(2200); }
    if (!(await up()) && (await going())) problems.push(`${player.who} takes up the cards, and ${other.who} does not see it`);
    await act(player, 'Space', '放牌');
    await other.page.waitForTimeout(2200);
    if ((await up()) && (await going())) problems.push(`${player.who} lays the cards down, and ${other.who} does not see it`);
  }));
  await same('both_have_laid_their_cards_down');
  for (const player of both) player.asleep = false;
};

// ---- going away and coming back
const awayAt = {};
const goBack = async () => {
  const before = await sees(guest);
  await same('before_the_tab_closes');
  guest.away = true;
  say('the guest closes the tab');
  await guest.page.close();
  await host.page.waitForTimeout(2500);
  await shot(host, '06_the_other_is_gone');
  say('the host reads', (await probe(host)).status, '|', (await probe(host)).note, '|', (await probe(host)).plates.join(' / '));
  await host.page.waitForTimeout(4000);
  guest.page = await guest.context.newPage();
  guest.page.on('pageerror', (error) => problems.push(`guest again: ${String(error).slice(0, 300)}`));
  hear(guest);
  const from = Date.now();
  await guest.page.goto(`${url}/?touch`, { waitUntil: 'domcontentloaded' });
  const back = await guest.page.waitForFunction(() => window.__match?.probe().live === true && window.__match.table && window.__match.shown, null, { timeout: 25000 }).then(() => true, () => false);
  await guest.page.screenshot({ path: `${out}/07_back_guest.png` });
  if (!back) { problems.push(`the guest opens the game again and is not back at the table: ${(await guest.page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 160)}`); return; }
  await pageSide(guest);
  guest.away = false;
  say('the guest is back after', Date.now() - from, 'ms; round', before.round, '->', (await sees(guest)).round);
  await host.page.waitForTimeout(2500);
  await shot(host, '07_the_other_is_back');
  await same('after_the_tab_is_back');
};
const leaveForGood = async () => {
  await same('before_one_leaves');
  say('the guest leaves for good');
  await press(guest, guest.page.locator('.v2-corner__row .v2-tool').last());
  await guest.page.waitForTimeout(500);
  await guest.page.screenshot({ path: `${out}/08_menu_guest.png` });
  await press(guest, guest.page.locator('.v2-row--leave'));
  await guest.page.waitForTimeout(400);
  if (await guest.page.locator('.v2-row--leave').isVisible().catch(() => false)) await press(guest, guest.page.locator('.v2-row--leave'));
  guest.away = true; guest.left = true;
  await guest.page.waitForTimeout(3000);
  await guest.page.screenshot({ path: `${out}/08_out_guest.png` });
  await shot(host, '08_one_has_left');
  say('the host reads', (await probe(host)).status, '|', (await probe(host)).note, '|', (await probe(host)).plates.join(' / '));
  // (whoever left and loads the page is not put back)
  await guest.page.reload({ waitUntil: 'domcontentloaded' });
  await guest.page.waitForTimeout(8000);
  if (await guest.page.evaluate(() => window.__match?.probe().live === true)) problems.push('who left the table is put back by a reload');
};
const did = {};

// ---- to the end
let ended = false;
let rounds = 0;
let seen = '';
while (!ended && Date.now() - started < minutes * 60000) {
  const [now, views] = await Promise.all([Promise.all(both.map((player) => (player.away ? null : probe(player)))), Promise.all(both.map((player) => (player.away ? null : sees(player))))]);
  if (views[0] && views[1]) compare(...views); else differs.clear();
  const at = now[0];
  if (views[1] && !did[`${at.phase}`] && views[0].phase === views[1].phase) { did[at.phase] = Date.now(); setTimeout(() => same(at.phase).catch(() => undefined), 900); }
  if (!did.regard && at.round >= 1 && at.phase === 'playing' && at.turn !== 0 && now[1]?.turn !== 0 && at.hands[0].length && now[1]?.hands[0].length && at.at > 12) { did.regard = true; await regard().catch((error) => problems.push(`regard: ${String(error).slice(0, 200)}`)); continue; }
  if (has('back') && !did.back && at.round === 2 && at.phase === 'playing') { did.back = true; await goBack(); continue; }
  if (has('leave') && !did.leave && at.round === 3 && at.phase === 'playing') { did.leave = true; await leaveForGood(); continue; }
  // somebody else's phone is checked, and meanwhile the guest lays the cards down and takes them up again
  if ((did.hands ?? 0) < 3 && at.phase === 'phone_check' && at.punished > 0 && now[1]?.phase === 'phone_check' && now[1].punished > 0 && now[1].alive[0] && now[1].holding[0] && now[1].can.lower) {
    did.hands = (did.hands ?? 0) + 1;
    const seat = await guest.page.evaluate(() => window.__match.mySeat);
    const up = () => host.page.evaluate((one) => window.__sees().seats[one].up, seat);
    const list = [await up()];
    await act(guest, 'Space', '放牌');
    for (let n = 0; n < 8 && list.at(-1); n += 1) { await host.page.waitForTimeout(300); list.push(await up()); }
    if (did.hands === 1) await same('laid_down_during_a_check');
    const after = (await probe(host)).phase;
    say('the guest lays the cards down during a check, the host sees them up:', list.join(), '| now', after);
    if (list.at(-1) && ['phone_check', 'phone_result'].includes(after)) problems.push('the guest lays the cards down during a check, and the host does not see it');
    continue;
  }
  // the host's time runs out once: what do both see of the last seconds, and what is done for them
  if (has('slow') && !did.slow && at.round >= 2 && at.phase === 'playing' && at.turn === 0 && at.alive[0]) { did.slow = Date.now(); host.asleep = true; say('the host does nothing from here'); }
  if (host.asleep && (at.turn !== 0 || at.phase !== 'playing')) { host.asleep = false; say('time was up after', Date.now() - did.slow, 'ms:', JSON.stringify(host.told?.state.lastPlay), at.note); await same('time_was_up'); }
  if (host.asleep) for (const left of [40, 12, 6, 2]) if (host.told && host.told.state.deadlineMs - Date.now() < left * 1000) await same(`${left}s_left`);
  const key = now.map((one) => (one ? `${one.round}/${one.phase}/${one.turn}` : 'away')).join(' ');
  if (key !== seen) { seen = key; rounds += 1; if (rounds % 5 === 0) say(key, now[0].status); }
  // (the other person's phone in their hand, and the loss)
  for (const [i, player] of both.entries()) {
    if (!now[i]) continue;
    const k = now[i].phone.views.findIndex((view, at) => at !== 0 && view === 'choose' && now[i].phone.up[at]);
    if (k > 0) await shot(player, '04_other_phone');
  }
  await Promise.all(both.map((player, i) => now[i] && move(player, now[i])));
  ended = now.every((one) => !one || one.phase === 'ended');
  await host.page.waitForTimeout(150);
}
if (!ended) problems.push('the match did not end in time');
else {
  const papers = await Promise.all(both.map(async (player) => {
    if (player.left) return '';
    const paper = player.page.locator('.v2-paper');
    if (!(await paper.waitFor({ state: 'visible', timeout: 25000 }).then(() => true, () => false))) { problems.push(`${player.who}: no paper`); return ''; }
    await player.page.waitForTimeout(1200);
    await shot(player, '09_paper');
    return (await paper.evaluate((el) => el.textContent)).replace(/\s+/g, ' ');
  }));
  for (const [i, player] of both.entries()) {
    const { user } = await api(player, '/api/me');
    if (player.left) { say(player.who, 'has left, and has', user.coins - player.coins, 'coins more and', user.rankPoints, 'points'); continue; }
    say(player.who, 'paper:', papers[i], '| account', user?.rankPoints, user?.coins);
    const paid = await player.page.evaluate(() => [...document.querySelectorAll('.v2-paper dl > div')].find((row) => /加班费/.test(row.textContent))?.querySelector('dd').textContent);
    say(player.who, 'is paid', paid, 'on paper,', user.coins - player.coins, 'on the account');
    if (Number(paid) !== user.coins - player.coins || !paid) problems.push(`${player.who}: the paper pays ${paid}, the account got ${user.coins - player.coins}`);
    // (the item mode has no ranking points, and its paper says nothing of them)
    if (user && mode !== 4 && !papers[i].includes(String(user.rankPoints))) problems.push(`${player.who}: the paper does not say the account's points (${user.rankPoints})`);
  }
}
// ---- one wants another match, and both are in it
if (ended && has('again') && !guest.left) {
  await press(host, host.page.locator('.v2-end__do .v2-btn--go'));
  const again = await Promise.all(both.map((player) => player.page.waitForFunction(() => { const now = window.__match.probe(); return now.round === 1 && now.phase !== 'ended' && now.hands[0].length > 0 && !document.querySelector('.v2-paper'); }, null, { timeout: 15000 }).then(() => true, () => false)));
  await host.page.waitForTimeout(2500);
  await same('another_match');
  say('another match for both:', again.join());
  again.forEach((is, i) => is || problems.push(`${both[i].who} is not in the next match`));
}
// ---- when each saw what: the same things in the same order, and how far apart
const seenBy = await Promise.all(both.map((player) => player.page.evaluate(() => window.__seen ?? []).catch(() => [])));
writeFileSync(`${out}/seen.json`, JSON.stringify(seenBy, null, 1));
const apart = {};
const missing = [];
if (!has('back') && !has('leave')) {
  const left = seenBy[1].slice();
  for (const one of seenBy[0]) {
    const i = left.findIndex((other) => other.kind === one.kind && other.seat === one.seat && other.info === one.info && Math.abs(other.wall - one.wall) < 15000);
    if (i < 0) { missing.push(`only the host: ${one.kind} ${one.seat} ${one.info ?? ''}`); continue; }
    (apart[one.kind] = apart[one.kind] ?? []).push(left.splice(i, 1)[0].wall - one.wall);
  }
  left.forEach((one) => missing.push(`only the guest: ${one.kind} ${one.seat} ${one.info ?? ''}`));
}
for (const kind of Object.keys(apart)) { const all = apart[kind].map(Math.abs).sort((x, y) => x - y); apart[kind] = { n: all.length, middle: all[all.length >> 1], most: all.at(-1) }; }
say('apart (ms)', JSON.stringify(apart), 'not at both', JSON.stringify(missing));
say('differences that went away, the longest (ms)', JSON.stringify(lasting));
say('the clocks on the wall, at most apart (s)', Math.round(looks.clocks * 100) / 100);
if (looks.clocks > 0.5) problems.push(`the clocks on the wall are ${looks.clocks.toFixed(1)} s apart`);
say('AI eyes: on the same person or thing in both pages', `${looks.met} of ${looks.asked}`, JSON.stringify(looks.by));
say('sent', JSON.stringify(both.map((player) => player.sent)), 'refused', JSON.stringify(both.map((player) => player.refused)));
if (secrets.size) problems.push(`told what is secret: ${[...secrets].join(', ')}`);
say('done', JSON.stringify({ ended, problems }));
await browser.close();
process.exit(problems.length ? 1 : 0);
