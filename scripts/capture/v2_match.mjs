// A scripted match against three AI seats, from sign-up to the result, with pictures.
//   node scripts/capture/v2_match.mjs [--url http://127.0.0.1:5183] [--out captures/wip/game/run] [--mode 0] [--level 1]
//                                     [--until room|deal|turn|play|devil|end] [--minutes 30] [--challenge 0.35] [--size 1440x900]
//                                     [--touch] [--lazy] [--wear cos,,cave,socialite] [--lang en] [--ui]   (--ui: pictures of the plates, the corner's panel and the talk panel)
//                                     [--people] [--every 15]   (--people: the people queue, filled by AI after 20 s; --every: a picture every N seconds too)
//                                     [--keep-notice]   (out: leave the notice phone up instead of putting it away after 4 s, as a person would)
//                                     [--leave]   (out, the notice away: 先去加班, leave the table, and wait for the pay; without it 多看一会, watch)
//                                     [--throttle 4]   (the processor slowed so many times over CDP: a weak machine; every frame is timed, by what goes on)
//                                     [--lose]   (a weak player, out early: calls every bid, challenges whenever it can and plays the wrong cards)
//                                     [--pace]   (the picture step found by the page itself, as for a person: see stage/quality.ts)
//                                     [--cpubound on|off]   (dev server only: force quality.cpuBound, the lamp's shadows every second picture or every one, for an A/B)
// Modes: 0 classic, 1 devil, 2 chaos, 3 dice.
// Needs a game server behind that address (scripts/e2e_local_server.mjs, see docs/redesign/handoff/game-wiring.md).
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
import { enter } from './enter.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const url = arg('url', 'http://127.0.0.1:5183');
const out = arg('out', 'captures/wip/game/run');
const mode = Number(arg('mode', '0'));
const level = Number(arg('level', '1'));
const until = arg('until', 'end');
const minutes = Number(arg('minutes', '30'));
const lose = process.argv.includes('--lose');
const challenge = lose ? 1 : Number(arg('challenge', '0.35'));
const [wide, high] = arg('size', '1440x900').split('x').map(Number);
mkdirSync(out, { recursive: true });

const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: wide, height: high }, hasTouch: process.argv.includes('--touch') });
// (every frame's time, from the first page on, with what goes on then; and the long ones, with what ran in them)
await page.addInitScript(() => {
  const frames = [];
  const long = [];
  Object.assign(window, { __frames: frames, __long: long });
  let last = 0;
  let round = -1;
  let roundAt = 0;
  const label = (now) => {
    const m = window.__match;
    const state = m?.state;
    if (!m || !state || !document.documentElement.classList.contains('v2-live')) return 'menu';
    if (m.notice?.up) return 'out phone';
    if (state.round !== round) [round, roundAt] = [state.round, now];
    if (now - roundAt < 3000) return 'deal';
    return state.phase;
  };
  const tick = (now) => {
    if (last) frames.push([Math.round(now), Math.round((now - last) * 10) / 10, label(now)]);
    last = now;
    if (frames.length > 300000) frames.splice(0, 100000);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.duration <= 100) continue;
        long.push({ at: Math.round(e.startTime), ms: Math.round(e.duration), blocking: Math.round(e.blockingDuration ?? 0), layout: e.styleAndLayoutStart ? Math.round(e.startTime + e.duration - e.styleAndLayoutStart) : 0, scripts: [...(e.scripts ?? [])].sort((a, b) => b.duration - a.duration).slice(0, 4).map((x) => `${Math.round(x.duration)}ms ${x.invoker || x.invokerType} ${x.sourceFunctionName || ''} ${String(x.sourceURL || '').split('/').pop().split('?')[0]}`) });
        if (long.length > 400) long.splice(0, 200);
      }
    }).observe({ type: 'long-animation-frame', buffered: true });
  } catch {
    /* no such entries in this browser */
  }
});
// (--pace: the page finds out its own picture step, as for a person; a page driven by a script otherwise keeps the full picture)
if (process.argv.includes('--pace')) await page.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
const cpubound = arg('cpubound', '');
if (cpubound === 'on' || cpubound === 'off') await page.addInitScript((value) => Object.assign(window, { __cpuBound: value }), cpubound === 'on');
const throttle = Number(arg('throttle', '0'));
if (throttle > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: throttle });
const problems = [];
page.on('pageerror', (error) => { problems.push('pageerror ' + String(error).slice(0, 300)); console.log('PAGEERROR', String(error).slice(0, 400)); });
page.on('crash', () => console.log('PAGE CRASHED'));
// (an error, or the picture lost, is a problem; a shader compiler's warning is only printed)
page.on('console', (message) => {
  const text = message.text();
  if (message.type() === 'error' || /context lost/i.test(text)) problems.push('console ' + text.slice(0, 300));
  if (message.type() === 'error' || /context lost|WebGL/i.test(text)) console.log('CONSOLE', message.type(), text.slice(0, 300));
});
const shots = [];
const shot = async (name) => {
  const file = `${out}/${name}.png`;
  const a = await page.evaluate(() => performance.now()).catch(() => 0);
  await page.screenshot({ path: file });
  // (a picture taken holds the page's frames up: those are not counted as the game's)
  await page.evaluate((from) => (window.__drv ??= []).push([from, performance.now() + 100]), a).catch(() => {});
  shots.push(file);
  console.log('shot', file);
};

const touch = process.argv.includes('--touch');
// a card of the flat hand (game/fan.ts): by the strip of it that the next one leaves free
const pressFlat = async (i) => {
  const card = page.locator('.v2-fan__card').nth(i);
  await (touch ? card.tap({ position: { x: 9, y: 40 } }) : card.click({ position: { x: 9, y: 40 } })).catch(() => {});
};
const people = process.argv.includes('--people');
const every = Number(arg('every', '0')) * 1000;
const queueShots = async (step) => {
  if (step === 'form') return shot('00b_request');
  // the queue: at once, a while in, and when the colleagues are called
  for (const [wait, label] of [[1500, '00c_queue'], [8500, '00d_queue_10s'], [10700, '00e_queue_fill']]) {
    await page.waitForTimeout(wait);
    if (await page.evaluate(() => window.__match?.probe().live === true).catch(() => false)) return;
    await shot(label);
  }
};
const name = await enter(page, { url, touch, people, wear: arg('wear', ''), lang: arg('lang', ''), mode, level, room: until === 'room', onHome: () => shot('00_lobby'), onQueue: people ? queueShots : undefined });
const entered = Date.now();
if (until === 'room') {
  // a private room: the panel with its code has to be there to start from
  const panel = page.locator('.v2-waiting');
  const came = await panel.waitFor({ state: 'visible', timeout: 30000 }).then(() => true, () => false);
  console.log('room panel', came ? `up: ${(await panel.innerText()).replace(/\s+/g, ' ').slice(0, 160)}` : 'MISSING');
  await page.waitForTimeout(2500);
  await shot('room');
  await browser.close();
  process.exit(came && !problems.length ? 0 : 1);
}
// (a page that no longer answers ends the run: the picture went black once and the page with it)
const probe = async () => {
  // (how long the probe itself takes in the page is kept: on a slowed processor it is part of a frame, and not the game's)
  const answer = await Promise.race([page.evaluate(() => { const a = performance.now(); const r = window.__match ? { ...window.__match.probe(), log: window.__match.events.slice(-40) } : null; (window.__drv ??= []).push([a, performance.now()]); return r; }), new Promise((resolve) => setTimeout(() => resolve('hung'), 15000))]);
  if (answer === 'hung') { console.log('PAGE HUNG', JSON.stringify(problems.slice(-6))); process.exit(2); }
  return answer;
};
await page.waitForFunction(() => window.__match?.probe().live === true && window.__match.probe().cast !== '', null, { timeout: 90000 });
console.log('in the match as', name, 'after', Math.round((Date.now() - entered) / 1000), 's');
await shot('01_table_first_look');
let nextEvery = Date.now() + every;

const account = () => page.evaluate(async () => (await (await fetch('/api/me', { headers: { authorization: `Bearer ${localStorage.getItem('ol_token')}` } })).json()).user);
const before = await account();
let outAt = 0;
let noticeAt = 0;
const started = Date.now();
let seen = 0;
const taken = new Set();
const once = async (key, wait, label = key) => { if (taken.has(key)) return; taken.add(key); await page.waitForTimeout(wait); await shot(label); };
let lastMove = 0;
let lastEvent = Date.now();
let reveals = 0;
let queued = 0;
let chosen = 0;
let diceRound = -1;
let calls = 0;
let stop = false;
const summary = { name, mode, level, events: [], frameMs: [] };
const actsSeen = new Set();
while (!stop && Date.now() - started < minutes * 60000) {
  const now = await probe();
  // the bots' small acts: a picture of the first few different ones while they run
  if (now && now.lastAct && now.lastAct.done && now.acting[now.lastAct.seat] && !actsSeen.has(now.lastAct.act) && actsSeen.size < 6) {
    actsSeen.add(now.lastAct.act);
    await page.waitForTimeout(300);
    await shot('11_act_' + now.lastAct.act + '_seat' + now.lastAct.seat);
  }
  if (!now) { await page.waitForTimeout(500); continue; }
  if (every && Date.now() >= nextEvery) { nextEvery = Date.now() + every; await shot('t' + String(Math.round((Date.now() - started) / 1000)).padStart(4, '0')); }
  if (!outAt && now.alive[0] === false) { outAt = Date.now(); console.log('the player is out after', Math.round((outAt - started) / 1000), 's'); }
  // (the notice phone of a player who is out: read for 4 s, then put away, as a person would; --keep-notice leaves it to go by itself)
  if (now.notice && !noticeAt) { noticeAt = Date.now(); await shot('08n_my_notice'); }
  if (now.notice && noticeAt && !process.argv.includes('--keep-notice') && Date.now() - noticeAt > 4000 && !taken.has('notice_away')) {
    taken.add('notice_away');
    if (touch) await page.locator('.v2-hud .xb-chip', { hasText: '收起手机' }).or(page.locator('.v2-hud .xb-chip', { hasText: 'Put it away' })).first().tap().catch(() => {});
    else await page.keyboard.press('Space');
    await page.waitForTimeout(1600);
    await shot('08o_out_watching');
  }
  if (noticeAt && !now.notice && !taken.has('notice_gone')) { taken.add('notice_gone'); console.log('notice up for', Math.round((Date.now() - noticeAt) / 100) / 10, 's'); }
  // (out: stay and watch, or go and do the overtime)
  if (now.out === 'ask' && !taken.has('choice')) {
    taken.add('choice');
    await page.waitForTimeout(700);
    await shot('08p_out_choice');
    const chip = (zh, en) => page.locator('.v2-hud .xb-chip', { hasText: zh }).or(page.locator('.v2-hud .xb-chip', { hasText: en })).first();
    const press = (locator) => (touch ? locator.tap() : locator.click());
    if (process.argv.includes('--leave')) {
      await press(chip('先去加班', 'Off to work'));
      const leftAt = Date.now();
      await page.waitForTimeout(2500);
      await shot('08q_left_to_menu');
      console.log('left the table; in the menus:', await page.evaluate(() => !window.__match?.probe().live));
      // (the pay comes when the match is settled: the account shows it)
      let after = await account();
      while (after.gamesPlayed === before.gamesPlayed && Date.now() - leftAt < 300000) { await page.waitForTimeout(5000); after = await account(); }
      console.log('paid after leaving', after.coins - before.coins, 'coins,', after.rankPoints - before.rankPoints, 'points,', Math.round((Date.now() - leftAt) / 1000), 's after leaving');
      summary.paidAfterLeaving = { coins: after.coins - before.coins, points: after.rankPoints - before.rankPoints, seconds: Math.round((Date.now() - leftAt) / 1000) };
      if (after.gamesPlayed === before.gamesPlayed) problems.push('left the table and no pay came in 5 minutes');
      // (and the menus once the page has asked for the account again: it does every 5 s until the pay is in)
      const paidAt = Date.now();
      const shows = () => page.evaluate(([points, coins]) => document.body.innerText.includes(`${points} `) || new RegExp(`(Pay|加班费)\\s+${coins}\\b`).test(document.body.innerText), [after.rankPoints, after.coins]);
      while (!(await shows()) && Date.now() - paidAt < 30000) await page.waitForTimeout(500);
      console.log('the menus show the points', Math.round((Date.now() - paidAt) / 100) / 10, 's after the pay', (await shows()) ? '' : '(not yet)');
      await page.waitForTimeout(800);
      await shot('08s_menu_after_pay');
      // (and it is said once in the menus, until it is put away)
      const paidNote = page.locator('.mn-notice[data-paid]');
      const noted = await paidNote.innerText().catch(() => '');
      console.log('the menus say:', JSON.stringify(noted.replace(/\s+/g, ' ').trim()));
      if (!noted) problems.push('no word of the pay in the menus');
      else {
        await (touch ? paidNote.tap() : paidNote.click()).catch(() => {});
        await page.waitForTimeout(500);
        await shot('08t_menu_after_tap');
        const gone = !(await paidNote.count());
        console.log('the word of the pay, tapped:', gone ? 'gone' : 'STILL THERE');
        if (!gone) problems.push('the word of the pay did not go when tapped');
      }
      stop = true;
      continue;
    }
    await press(chip('多看一会', 'Watch a bit'));
    await page.waitForTimeout(1500);
    await shot('08r_watching');
  }
  if (outAt && /快进|fast/.test(now.status)) await once('quick', 2500, '08z_the_rest_is_quick');
  // the phone check, by what the screens show now: the choice at another seat, a safe message, the overtime notice
  for (let k = 0; k < 4; k += 1) {
    const view = now.phone.views[k];
    const who = k === 0 ? 'me' : 'seat' + k;
    if (k !== 0 && view === 'choose' && now.phone.up[k] && !taken.has('check_other')) { taken.add('check_other'); await page.waitForTimeout(1100); await shot('07_phone_check_' + who); }
    if (view === 'safe' && !taken.has('safe_' + (k === 0 ? 'me' : 'other'))) { taken.add('safe_' + (k === 0 ? 'me' : 'other')); await page.waitForTimeout(450); await shot('07c_phone_safe_' + who); }
    if (view === 'hit' && !taken.has('hit_' + (k === 0 ? 'me' : 'other'))) {
      taken.add('hit_' + (k === 0 ? 'me' : 'other'));
      await page.waitForTimeout(250);
      await shot('08_hit_' + who + '_lamp');
      await page.waitForTimeout(600);
      await shot('08_hit_' + who);
      await page.waitForTimeout(k === 0 ? 3300 : 2300);
      await shot('08_loss_' + who);
    }
  }
  if (until === 'myphone' && (taken.has('safe_me') || taken.has('hit_me'))) { await page.waitForTimeout(1500); stop = true; }
  const all = await page.evaluate(() => window.__match.events.length);
  if (all > seen) {
    const fresh = await page.evaluate((from) => window.__match.events.slice(from), seen);
    seen = all;
    lastEvent = Date.now();
    for (const event of fresh) {
      summary.events.push(event);
      console.log('event', JSON.stringify(event));
      if (event.kind === 'deal') { await once('deal', now.dice ? 750 : 1300, '01_deal'); if (until === 'deal') stop = true; }
      else if (event.kind === 'play' && event.seat === 0) await once('play_me', 950, '03_play_me');
      else if (event.kind === 'play' && event.seat !== 0) await once('play_bot' + event.seat, event.seat === 2 ? 900 : 1100, '04_play_bot_seat' + event.seat);
      else if (event.kind === 'reveal') { reveals += 1; if (reveals <= 3) { await page.waitForTimeout(450); await shot('05_challenge_slam_' + reveals); await page.waitForTimeout(1500); await shot('06_challenge_reveal_' + reveals); } taken.add('reveal_slam'); }
      else if (event.kind === 'special') { await once('special_' + event.info, 500, '06b_special_' + event.info + '_a'); await once('special2_' + event.info, 900, '06b_special_' + event.info + '_b'); }
      else if (event.kind === 'choose' && event.seat !== 0) { await once('choose_other', 1500, '06c_choose_seat' + event.seat); }
      else if (event.kind === 'pick') { await once('pick_' + (event.seat === 0 ? 'me' : event.info === '0' ? 'at_me' : 'other'), 620, '06e_pick_' + event.seat + '_at_' + event.info); }
      else if (event.kind === 'bid') await once('bid' + event.seat, 330, '04_bid_seat' + event.seat);
      else if (event.kind === 'call') { calls += 1; if (calls <= 3) { await page.waitForTimeout(380); await shot('05_call_' + calls); await page.waitForTimeout(1150); await shot('05b_cups_off_' + calls); await page.waitForTimeout(700); await shot('05c_counting_' + calls); } }
      else if (event.kind === 'count' && calls <= 3) { await page.waitForTimeout(250); await shot('06_count_' + calls); }
      else if (event.kind === 'drink') { const key = 'drink_' + (event.seat === 0 ? 'me' : 'other') + (event.info || ''); if (!taken.has(key)) { await once(key, 1450, '07_' + key); await page.waitForTimeout(700); await shot('07b_' + key); if (event.info) { await page.waitForTimeout(3600); await shot('08_' + key + '_loss'); } } }
      else if (event.kind === 'phone' && taken.has('special_DEVIL') && queued < 4) { queued += 1; await page.waitForTimeout(1200); await shot('07q_after_special_' + queued + '_seat' + event.seat); }
      else if (event.kind === 'end') { await once('end', 1700, '09_win_seat' + event.seat); await page.waitForTimeout(1600); await shot('09b_end_before_window'); // the end window has to come up, with a way on
        const again = page.locator('.v2-end').getByRole('button').first();
        const came = await again.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false);
        console.log('end window', came ? `up: ${(await page.locator('.v2-end').allInnerTexts()).join(' | ').replace(/\s+/g, ' ')}` : 'MISSING');
        if (!came) problems.push('the end window did not come up');
        if (outAt) console.log('from the loss to the paper', (summary.lossToPaper = Math.round((Date.now() - outAt) / 100) / 10), 's');
        // (the paper pays what the account is paid)
        await page.waitForTimeout(800);
        const after = await account();
        const paid = await page.evaluate(() => [...document.querySelectorAll('.v2-paper dl > div')].find((row) => /加班费|Overtime Pay/.test(row.textContent))?.querySelector('dd').textContent);
        console.log('paid', paid, 'on paper,', after.coins - before.coins, 'on the account; points', after.rankPoints);
        if (!paid || Number(paid) !== after.coins - before.coins) problems.push(`the paper pays ${paid}, the account got ${after.coins - before.coins}`);
        await page.waitForTimeout(400);
        await shot('10_end');
        stop = true;
      }
    }
    continue;
  }
  // a match that stands still (nothing shown for three minutes) ends the run, with what the page says of it
  if (Date.now() - lastEvent > 180000) {
    const { log, ...rest } = now;
    console.log('STALLED', JSON.stringify(rest).slice(0, 1500));
    problems.push('stalled: no event for 3 minutes');
    stop = true;
    continue;
  }
  summary.frameMs.push(now.frameMs);
  // (the fast-forward, on the page's clock: for the voices spoken in it)
  if (now.speed > 1 && !summary.quick) summary.quick = { from: await page.evaluate(() => performance.now()), to: 0 };
  if (summary.quick && !summary.quick.to && (now.speed <= 1 || now.phase === 'ended')) summary.quick.to = await page.evaluate(() => performance.now());
  // the flat hand's width, by the number of cards in it (with the hand at the table: it should keep one width for each count)
  if (now.flat?.shown && !now.flat.down) {
    const fan = await page.evaluate(() => ({ w: getComputedStyle(document.documentElement).getPropertyValue('--v2-fan-w').trim(), n: document.querySelectorAll('.v2-fan__card').length }));
    ((summary.fanWidths ??= {})[fan.n] ??= {})[fan.w] = (summary.fanWidths[fan.n][fan.w] ?? 0) + 1;
  }
  // what the interface says beside the scene, at each change (a result there before it is seen is an error to look for)
  const says = JSON.stringify([now.status, now.plates, now.time === '' ? '' : 'time']);
  if (says !== summary.says) { summary.says = says; console.log('says', now.at?.toFixed?.(1) ?? '', says, now.note); }
  // the interface's own states, once, while it is the player's turn
  if (process.argv.includes('--ui') && !taken.has('ui') && now.turn === 0 && now.phase === 'playing' && now.time) {
    taken.add('ui');
    await shot('u1_my_turn');
    if (touch) { const at = await page.locator('.v2-talk__row .v2-tool').last().boundingBox(); await page.mouse.move(at.x + 10, at.y + 10); await page.mouse.down(); } else await page.keyboard.down('Tab');
    await page.waitForTimeout(400);
    await shot('u2_plates');
    if (touch) await page.mouse.up(); else await page.keyboard.up('Tab');
    const press = (locator) => (touch ? locator.tap() : locator.click());
    await press(page.locator('.v2-corner .v2-tool').last());
    await page.waitForTimeout(400);
    await shot('u3_menu');
    await press(page.locator('.v2-corner .v2-tool').last());
    await press(page.locator('.v2-talk__row .v2-tool').first());
    await page.waitForTimeout(300);
    await page.locator('.v2-talk__say input').fill(arg('lang', '') === 'en' ? 'Two of those were real, promise' : '这两张真是真的，骗你干嘛');
    await shot('u4_talk');
    await page.keyboard.press('Enter');
    await press(page.locator('.v2-talk__icons button').nth(4));
    await page.waitForTimeout(500);
    await shot('u5_said');
    await press(page.locator('.v2-talk__row .v2-tool').first());
    if (until === 'ui') stop = true;
    continue;
  }
  // the player's own moves, a moment after they become possible
  if (Date.now() - lastMove > 900) {
    if (now.can.raise) { await page.keyboard.press('Space'); lastMove = Date.now(); await once('raise', 1100, '02_cards_raised'); if (until === 'turn') stop = true; continue; }
    if (now.phase === 'phone_check' && now.punished === 0) {
      // (--lazy: the player lets the rule's time run out without touching the phone)
      if (process.argv.includes('--lazy')) { await once('phone_me_waiting', 6000, '07_phone_me_not_taken'); continue; }
      if (now.can.phone) { await page.keyboard.press('Digit3'); lastMove = Date.now(); await once('phone_me_up', 800, '07_phone_check_me_taking'); continue; }
      if (now.phone.choosing) {
        // an app that has not been opened: by the mouse the first time, by its key after that
        const apps = ['slack', 'teams', 'gchat', 'lark', 'gmail', 'whatsapp', 'wechat'];
        const open = apps.filter((app) => !(now.checked ?? []).includes(app));
        const app = open[Math.floor(Math.random() * open.length)];
        await page.waitForTimeout(700);
        if (!taken.has('phone_me_apps')) {
          const at = await page.evaluate((id) => window.__match.appOnScreen(id), app);
          if (process.argv.includes('--touch')) await page.touchscreen.tap(40, 500);
          else await page.mouse.move(at.x, at.y);
          await page.waitForTimeout(350);
          await once('phone_me_apps', 0, '07_phone_me_apps');
          if (process.argv.includes('--touch')) await page.touchscreen.tap(at.x, at.y);
          else await page.mouse.click(at.x, at.y);
          await once('phone_me_opening', 350, '07b_phone_me_opening');
        } else {
          await page.keyboard.press('Digit' + (apps.indexOf(app) + 1));
        }
        lastMove = Date.now();
      }
      continue;
    }
    // choosing a person: by a click on them, then by their number, then by looking at them
    if (now.pointing !== null) {
      // (--lazy: here too)
      if (process.argv.includes('--lazy')) { await once('choose_me_waiting', 11000, '06c_choose_me_no_answer'); continue; }
      await page.waitForTimeout(900);
      await once('choose_me', 0, '06c_choose_me');
      const who = [2, 1, 3].find((k) => now.alive[k]);
      const at = await page.evaluate((k) => window.__match.faceOnScreen(k), who);
      if (chosen % 3 === 0) {
        await page.mouse.move(at.x, at.y + 20);
        await page.waitForTimeout(350);
        await once('choose_me_pointer', 0, '06d_choose_me_pointer');
        if (process.argv.includes('--touch')) await page.touchscreen.tap(at.x, at.y + 20);
        else await page.mouse.click(at.x, at.y + 20);
      } else if (chosen % 3 === 1) await page.keyboard.press('Digit1');
      else await page.keyboard.press('Space');
      chosen += 1;
      lastMove = Date.now();
      continue;
    }
    // the dice: look under the cup, then bid or call by what is there
    if (now.dice) {
      if (now.dice.ready && now.dice.prompts.includes('bid')) {
        if (diceRound !== now.round) {
          diceRound = now.round;
          await page.keyboard.press('Space');
          await page.waitForTimeout(1300);
          await once('dice_look', 0, '02_look_under_cup');
          continue;
        }
        const { bid, mine } = now.dice;
        const others = (now.alive.filter(Boolean).length - 1) * 5;
        const likely = bid ? mine.filter((v) => v === bid.face || (v === 1 && bid.face !== 1)).length + others / (bid.face === 1 ? 6 : 3) : 99;
        if (bid && lose && now.dice.prompts.includes('open')) await page.keyboard.press('Digit2');
        else if (bid && (likely < bid.quantity - 0.5 || Math.random() < challenge * 0.3)) await page.keyboard.press(Math.abs(likely - bid.quantity) < 0.4 ? 'Digit3' : 'Digit2');
        else {
          if (!bid) await page.keyboard.press('ArrowUp');
          await page.keyboard.press('ArrowRight');
          await page.waitForTimeout(250);
          await once('dice_bid', 0, '03_bid_me');
          await page.keyboard.press('Digit1');
        }
        lastMove = Date.now();
      }
      await page.waitForTimeout(150);
      continue;
    }
    if (now.phase === 'playing' && now.turn === 0 && now.holding[0] && now.hands[0].length && !now.can.play) {
      // challenge now and then (always when it is the only move), else choose a card: an honest one if there is one
      if (now.can.slam && (Math.random() < challenge || !taken.has('reveal_slam'))) { await page.keyboard.press('Digit2'); lastMove = Date.now(); continue; }
      const hand = now.hands[0];
      // (a card with a rule of its own first: that is what a run of its mode is for)
      let index = hand.findIndex((face) => ['devil', 'master', 'chaos'].includes(face));
      if (index < 0) index = hand.findIndex((face) => (face === now.target || face === 'joker') !== lose);
      if (index < 0) index = 0;
      // the urgent card goes alone: with another card, before it and after it (what is chosen each time goes in the log)
      if (hand[index] === 'devil' && !taken.has('devil_alone') && hand.length > 1) {
        const other = index === 0 ? 1 : 0;
        const steps = [];
        for (const i of [other, index, other, index]) {
          if (now.flat?.shown) await pressFlat(i);
          else {
            const spot = await page.evaluate((k) => window.__match.cardOnScreen(k), i);
            if (spot) await page.mouse.click(spot.x, spot.y);
          }
          await page.waitForTimeout(450);
          steps.push(`${hand[i]}: ${JSON.stringify((await probe()).picked)}`);
          if (i === index) await once('devil_alone', 200, '02c_devil_alone');
        }
        console.log('devil alone', steps.join(' | '));
        await page.keyboard.press('Digit1');
        lastMove = Date.now();
        await page.waitForTimeout(1500);
        await shot('02d_devil_played');
        if (until === 'devil') stop = true;
        continue;
      }
      // (the flat hand over the picture, when it is up: its cards are the ones to press)
      if (now.flat?.shown) { await pressFlat(index); lastMove = Date.now() - 500; await once('pick', 500, '02b_card_chosen'); continue; }
      const at = await page.evaluate((i) => window.__match.cardOnScreen(i), index);
      if (at) { await page.mouse.move(at.x, at.y); await page.waitForTimeout(120); await page.mouse.click(at.x, at.y); lastMove = Date.now() - 500; await once('pick', 500, '02b_card_chosen'); }
      continue;
    }
    if (now.can.play) { await page.keyboard.press('Digit1'); lastMove = Date.now(); if (until === 'play') { await page.waitForTimeout(3000); stop = true; } continue; }
  }
  await page.waitForTimeout(250);
}
const last = await probe();
summary.last = last;
// the frames: by what went on, the median and the 95th of a hundred, and the long ones
{
  const { frames: every, long, drv } = await page.evaluate(() => ({ frames: window.__frames ?? [], long: window.__long ?? [], drv: window.__drv ?? [] })).catch(() => ({ frames: [], long: [], drv: [] }));
  // (frames the check itself touched, a probe or a picture: counted apart)
  drv.sort((a, b) => a[0] - b[0]);
  const touched = (f) => { const [to, ms] = f; const from = to - ms; let lo = 0; let hi = drv.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (drv[mid][0] < to) lo = mid + 1; else hi = mid; } for (let i = lo - 1; i >= 0 && i >= lo - 40; i--) if (drv[i][1] > from) return true; return false; };
  const frames = every.filter((f) => !touched(f));
  const probeMs = drv.map((d) => d[1] - d[0]).filter((v) => v < 90).sort((a, b) => a - b);
  const stat = (list) => {
    const ms = list.map((f) => f[1]).sort((a, b) => a - b);
    return ms.length ? { n: ms.length, mean: Math.round((ms.reduce((a, b) => a + b, 0) / ms.length) * 10) / 10, median: ms[ms.length >> 1], p95: ms[Math.floor(ms.length * 0.95)], over33: ms.filter((v) => v > 33.4).length, over100: ms.filter((v) => v > 100).length, worst: ms[ms.length - 1] } : null;
  };
  const labels = [...new Set(frames.map((f) => f[2]))];
  summary.frames = { throttle, touchedByCheck: every.length - frames.length, probeMs: probeMs.length ? { median: Math.round(probeMs[probeMs.length >> 1] * 10) / 10, p95: Math.round(probeMs[Math.floor(probeMs.length * 0.95)] * 10) / 10 } : null, step: await page.evaluate(() => window.__quality?.step ?? null).catch(() => null), cpuBound: await page.evaluate(() => window.__quality?.cpuBound ?? null).catch(() => null), all: stat(frames), match: stat(frames.filter((f) => f[2] !== 'menu')), by: Object.fromEntries(labels.map((l) => [l, stat(frames.filter((f) => f[2] === l))])) };
  const near = (at) => every.reduce((best, f) => (Math.abs(f[0] - at) < Math.abs(best[0] - at) ? f : best), frames[0] ?? [0, 0, '?'])[2];
  summary.long = long.sort((a, b) => b.ms - a.ms).slice(0, 14).map((l) => ({ ...l, during: near(l.at + l.ms), check: drv.some((d) => d[0] < l.at + l.ms && d[1] > l.at) }));
  console.log('frames', JSON.stringify(summary.frames));
  for (const l of summary.long) console.log('long frame', JSON.stringify(l));
}
// the voices: each line from its start to where it was heard to (meant end, or cut before), and which of them ran into each other
{
  const log = await page.evaluate(() => window.__voices?.log ?? []).catch(() => []);
  // (the lines that came up with a recording, spoken or not: what could not be said in its time is left unsaid)
  const said = await page.evaluate(() => (window.__foley?.recent ?? []).filter((r) => r.name.startsWith('line ') && !r.name.endsWith('(no file)')).map((r) => ({ at: r.at, key: r.name.split(' ')[2] }))).catch(() => []);
  const now = await page.evaluate(() => performance.now());
  const clips = log.map((c) => ({ ...c, to: Math.min(c.meant, c.ended || now) }));
  const sum = (list) => {
    const lap = [];
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const over = Math.min(list[i].to, list[j].to) - Math.max(list[i].began, list[j].began);
      if (over > 0) lap.push(Math.round(over));
    }
    return { clips: list.length, mutters: list.filter((c) => c.key.startsWith('mutter_')).length, overlaps: lap.length, overlapMs: lap.reduce((a, b) => a + b, 0), longestMs: Math.max(0, ...lap), cut: list.filter((c) => c.ended && c.ended < c.meant - 30).map((c) => `${c.key} ${Math.round(c.meant - c.ended)}ms ${c.why}`) };
  };
  const quick = summary.quick ? { from: summary.quick.from, to: summary.quick.to || now } : null;
  const inQuick = (at) => quick && at > quick.from && at < quick.to;
  summary.voices = {
    all: { ...sum(clips), said: said.length },
    quick: quick ? { ...sum(clips.filter((c) => c.to > quick.from && c.began < quick.to)), said: said.filter((l) => inQuick(l.at)).length, late: clips.filter((c) => inQuick(c.began)).map((c) => Math.round(c.began - (said.find((l) => l.key === c.key && l.at <= c.began && c.began - l.at < 2500)?.at ?? c.began))).sort((a, b) => a - b) } : null,
    quickSeconds: quick ? Math.round((quick.to - quick.from) / 100) / 10 : 0,
    // (whether the sound was really running in that page, or the lines went by in silence on the same clock)
    heard: await page.evaluate(() => !!window.__foley?.desk).catch(() => null),
    // (each line of the fast-forward: seat, key, from and to in seconds after it began)
    quickClips: quick ? clips.filter((c) => c.to > quick.from && c.began < quick.to).map((c) => `s${c.seat} ${c.key} ${((c.began - quick.from) / 1000).toFixed(2)}-${((c.to - quick.from) / 1000).toFixed(2)}${c.why && c.why !== 'done' ? ' ' + c.why : ''}`) : [],
  };
  console.log('voices', JSON.stringify(summary.voices));
}
summary.problems = problems;
summary.acts = last?.acts ?? null;
summary.seconds = Math.round((Date.now() - started) / 1000);
const times = summary.frameMs.filter((v) => v > 0).sort((a, b) => a - b);
summary.frame = times.length ? { median: times[times.length >> 1], p90: times[Math.floor(times.length * 0.9)], worst: times[times.length - 1], samples: times.length } : null;
delete summary.frameMs;
if (summary.fanWidths) console.log('flat hand widths by cards', JSON.stringify(summary.fanWidths));
writeFileSync(`${out}/summary.json`, JSON.stringify(summary, null, 1));
console.log('done', JSON.stringify({ acts: summary.acts, seconds: summary.seconds, events: summary.events.length, frame: summary.frame, problems: problems.slice(0, 6), shots: shots.length, phase: last?.phase }));
await browser.close();
