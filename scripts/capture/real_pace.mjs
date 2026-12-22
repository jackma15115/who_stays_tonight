// One classic match of two people and two AI players at the real pace, written down as a time line: what happens when, who is waited
// for, and how much of it each person really does something. The two act like people: they look before they move (`--think` seconds,
// more or less), and sometimes doubt.
//   node scripts/capture/real_pace.mjs [--url http://127.0.0.1:5183] [--out captures/wip/game/real_pace] [--minutes 40] [--think 6] [--mode 0]
// Needs a game server at the real pace behind that address (AI_PACE left out or 1).
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { enter } from './enter.mjs';
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const url = arg('url', 'http://127.0.0.1:5183');
const out = arg('out', 'captures/wip/game/real_pace');
const minutes = Number(arg('minutes', '40'));
const think = Number(arg('think', '6')) * 1000;
mkdirSync(out, { recursive: true });
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const started = Date.now();
const clock = () => (Date.now() - started) / 1000;
const say = (...what) => console.log(clock().toFixed(1).padStart(7), ...what);
const problems = [];
const open = async (who) => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await context.newPage();
  page.on('pageerror', (error) => problems.push(`${who}: ${String(error).slice(0, 200)}`));
  return { who, page, waitFrom: 0, waitKey: '', acted: 0, busy: 0 };
};
const host = await open('host');
const guest = await open('guest');
await enter(host.page, { url, room: true, mode: Number(arg('mode', '0')) });
const code = await host.page.locator('.v2-waiting__head b').innerText({ timeout: 40000 });
await enter(guest.page, { url, code });
await host.page.waitForFunction(() => document.querySelectorAll('.v2-waiting li, .v2-waiting [data-seat]').length > 0, null, { timeout: 20000 }).catch(() => undefined);
await host.page.waitForTimeout(4000);
await host.page.locator('.v2-btn--go').click();
for (const one of [host, guest]) await one.page.waitForFunction(() => window.__match?.probe().live === true && window.__match.probe().cast !== '', null, { timeout: 60000 });
say('in the match');
const t0 = clock();

const APPS = ['slack', 'teams', 'gchat', 'lark', 'gmail', 'whatsapp', 'wechat'];
const probe = (one) => one.page.evaluate(() => { const m = window.__match; const p = m.probe(); return { ...p, names: [0, 1, 2, 3].map((k) => m.nameAt(k)), me: m.mySeat, talk: [...document.querySelectorAll('.v2-who__said')].map((el) => el.innerText.trim()).filter(Boolean) }; }).catch(() => null);
/** what a person does when it is theirs to do, after looking at it for a while */
const decide = async (one, now) => {
  const key = now.phase === 'phone_check' && now.punished === 0 ? `phone ${now.round}` : now.pointing !== null ? `point ${now.round}` : now.phase === 'playing' && now.turn === 0 && now.alive[0] ? `turn ${now.round} ${now.played}` : '';
  if (!key) { one.waitKey = ''; return; }
  if (key !== one.waitKey) { one.waitKey = key; one.waitFrom = Date.now(); one.wait = think * (0.6 + Math.random() * 0.8); }
  if (Date.now() - one.waitFrom < one.wait || Date.now() - one.acted < 900) return;
  one.acted = Date.now();
  const press = (code) => one.page.keyboard.press(code);
  if (key.startsWith('phone')) {
    if (now.can.phone) return press('Digit3');
    if (!now.phone.choosing) return;
    const app = APPS.find((id) => !now.checked.includes(id));
    const at = await one.page.evaluate((id) => window.__match.appOnScreen(id), app);
    if (at) await one.page.mouse.click(at.x, at.y);
    return;
  }
  if (key.startsWith('point')) {
    const at = await one.page.evaluate((k) => window.__match.faceOnScreen(k), [2, 1, 3].find((k) => now.alive[k]));
    if (at) await one.page.mouse.click(at.x, at.y + 15);
    return;
  }
  if (!now.holding[0]) return press('Space');
  if (now.can.slam && !one.doubted && Math.random() < 0.3) { one.doubted = true; return press('Digit2'); }
  one.doubted = false;
  if (now.picks && now.can.play) return press('Digit1');
  const at = await one.page.evaluate((i) => window.__match.cardOnScreen(i), Math.max(0, now.hands[0].indexOf(now.target)));
  if (at) await one.page.mouse.click(at.x, at.y);
  one.waitFrom = Date.now() - one.wait + 1200;
};

// ---- the time line: every change of who is waited for, from the host's page
const line = [];
let last = null;
const owner = (now, names) => {
  if (now.phase === 'playing') return { who: names[now.turn] ?? '?', k: now.turn };
  if (now.phase === 'phone_check' || now.phase === 'phone_result') return { who: names[now.punished] ?? '?', k: now.punished };
  return { who: '', k: -1 };
};
let ended = false;
const people = { host: { turn: 0, phone: 0, point: 0 }, guest: { turn: 0, phone: 0, point: 0 } };
let tick = Date.now();
while (!ended && clock() < minutes * 60) {
  const [a, b] = await Promise.all([probe(host), probe(guest)]);
  if (!a || !b) continue;
  const dt = (Date.now() - tick) / 1000;
  tick = Date.now();
  for (const [one, now] of [[host, a], [guest, b]]) {
    const mine = people[one.who];
    if (now.phase === 'playing' && now.turn === 0 && now.alive[0]) mine.turn += dt;
    if (now.phase === 'phone_check' && now.punished === 0) mine.phone += dt;
    if (now.pointing !== null) mine.point += dt;
  }
  const guestSeatAtHost = a.names.indexOf(b.names[0]);
  const { who, k } = owner(a, a.names);
  const kind = k === 0 ? 'host' : k === guestSeatAtHost && k >= 0 ? 'guest' : k > 0 ? 'AI' : 'show';
  const key = `${a.round} ${a.phase} ${who}`;
  if (!last || key !== last.key) {
    if (last) last.end = clock() - t0;
    last = { key, round: a.round, phase: a.phase, who, kind, k, start: clock() - t0, end: 0, said: [], acts: [], beats: [], was: false, count: { ...a.thinking }, note: a.note, status: a.status };
    line.push(last);
  }
  for (const text of a.talk) if (!last.said.includes(text)) last.said.push(text);
  a.acting.forEach((act, at) => { if (act && !last.acts.includes(`${a.names[at]} ${act}`)) last.acts.push(`${a.names[at]} ${act}`); });
  // (the one who is waited for: when a small act of theirs begins, whoever sent it; and what thinking.ts did on this page)
  if (k > 0) { const on = (a.moving ?? a.acting)[k] === true; if (on && !last.was) last.beats.push(+(clock() - t0 - last.start).toFixed(1)); last.was = on; }
  if (a.thinking) last.made = Object.fromEntries(Object.entries(a.thinking).map(([name, n]) => [name, n - (last.count?.[name] ?? 0)]));
  if (a.phase === 'ended' && a.endShown) ended = true;
  await Promise.all([decide(host, a), decide(guest, b)]);
  await host.page.waitForTimeout(200);
}
if (last) last.end = clock() - t0;
const total = clock() - t0;
const out1 = await probe(host);
const outAt = (name) => line.find((part) => part.phase === 'phone_result' && part.who === name && line[line.indexOf(part) + 1]?.round === part.round + 1 && false);
writeFileSync(`${out}/timeline.json`, JSON.stringify({ total, people, line, problems }, null, 1));
const fmt = (s) => { const r = Math.round(s); return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, "0")}`; };
say('match', ended ? 'ended' : 'NOT ended', 'after', fmt(total), 'rounds', out1?.round);
for (const [who, mine] of Object.entries(people)) say(who, 'decides', fmt(mine.turn + mine.phone + mine.point), `(turns ${fmt(mine.turn)}, phone ${fmt(mine.phone)}, pointing ${fmt(mine.point)})`, `= ${Math.round(((mine.turn + mine.phone + mine.point) / total) * 100)} %`);
const by = {};
for (const part of line) { const length = part.end - part.start; const id = `${part.phase} ${part.kind}`; by[id] = by[id] ?? { n: 0, s: 0, most: 0 }; by[id].n += 1; by[id].s += length; by[id].most = Math.max(by[id].most, length); }
for (const [id, { n, s, most }] of Object.entries(by).sort((x, y) => y[1].s - x[1].s)) say(id.padEnd(22), 'n', String(n).padStart(3), 'all', fmt(s).padStart(6), 'mean', (s / n).toFixed(1).padStart(5), 'longest', most.toFixed(1));
say('longest stretches:');
for (const part of [...line].sort((x, y) => (y.end - y.start) - (x.end - x.start)).slice(0, 12)) say(`  ${fmt(part.start)} +${(part.end - part.start).toFixed(1)} s r${part.round} ${part.phase} ${part.kind} ${part.who} | ${part.note} | said: ${part.said.slice(0, 3).join(' / ')} | acts: ${part.acts.slice(0, 4).join(', ')}`);
// the AI's long thinks: how far apart what it visibly does is, and whether it says something
const long = line.filter((part) => part.kind === 'AI' && part.end - part.start > 8);
for (const phase of ['playing', 'phone_check']) {
  const parts = long.filter((part) => part.phase === phase);
  if (!parts.length) continue;
  const gaps = parts.map((part) => { const marks = [0, ...part.beats, part.end - part.start]; return Math.max(...marks.slice(1).map((m, i) => m - marks[i])); });
  say(`AI ${phase} over 8 s: ${parts.length}, visible beats ${parts.reduce((s, p) => s + p.beats.length, 0)}, longest stillness mean ${(gaps.reduce((s, g) => s + g, 0) / gaps.length).toFixed(1)} s, worst ${Math.max(...gaps).toFixed(1)} s, with a line ${parts.filter((p) => p.said.length || p.made?.mutters).length}, page beats ${parts.reduce((s, p) => s + (p.made?.beats ?? 0), 0)}, mutters ${parts.reduce((s, p) => s + (p.made?.mutters ?? 0), 0)}, thumb moves ${parts.reduce((s, p) => s + (p.made?.thumbs ?? 0), 0)}`);
}
say('problems', JSON.stringify(problems));
await browser.close();
