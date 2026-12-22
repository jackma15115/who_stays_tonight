#!/usr/bin/env node
/**
 * The item mode (道具赛) over real sockets, on both backends side by side (3 to 5 minutes, both at once):
 *   node scripts/test_item_mode_e2e.mjs [--only worker|go]
 * For each: one person against three AI players, and four people in a private room, both from the start to the pay.
 *  - the match ends; `match_result`, the state and the accounts have the pay and not a single ranking point;
 *  - what a seat is sent holds its own items and nothing about anybody else's; the secret choice is answered to its maker only;
 *  - every message a client can send is used, in the right moment and in a wrong one.
 * The rules themselves: scripts/test_item_mode.mjs and items_test.go.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { findGo, tmpPath } from './platform_support.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : '';
const APPS = ['slack', 'teams', 'gchat', 'lark', 'gmail', 'whatsapp', 'wechat'];
const CARDS = ['PRD', 'DDL', 'REPORT'];
const ON_TURN = ['fruit', 'change', 'shredder', 'boss_call', 'chair', 'urge'];
const PUBLIC = ['counts', 'used', 'away', 'turnDir', 'urges', 'stamped', 'passed', 'event'];
const running = [];

function start(name, port) {
  const env = { ...process.env, AI_PACE: '0.05' };
  let proc;
  if (name === 'worker') proc = spawn(process.execPath, [path.join(ROOT, 'scripts', 'e2e_local_server.mjs'), '--port', String(port)], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'inherit'] });
  else {
    const bin = tmpPath(process.platform === 'win32' ? 'overtime-items-e2e.exe' : 'overtime-items-e2e');
    execFileSync(findGo(), ['build', '-o', bin, './cmd/overtime-server'], { cwd: path.join(ROOT, 'go-server'), stdio: 'inherit' });
    proc = spawn(bin, ['-port', String(port), '-db', ':memory:', '-mode', 'ALL_IN_ONE', '-secret', 'item-mode-e2e'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'inherit'] });
  }
  running.push(proc);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${name} did not start`)), 20_000);
    readline.createInterface({ input: proc.stdout }).on('line', (line) => { if (line.includes('READY')) { clearTimeout(timer); resolve(`http://127.0.0.1:${port}`); } });
    proc.once('exit', (code) => reject(new Error(`${name} ended with ${code}`)));
  });
}

async function api(url, where, body, token) {
  const res = await fetch(url + where, { method: body ? 'POST' : 'GET', headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = await res.json();
  assert.ok(res.ok, `${where}: ${res.status} ${JSON.stringify(data)}`);
  return data;
}

async function person(url, name) {
  const { token } = await api(url, '/api/register', { username: name, password: 'pass-' + name, lang: 'zh' });
  const before = (await api(url, '/api/me', undefined, token)).user;
  return { name, token, before, got: [], errors: [], sent: {} };
}

/** Sits down and plays until the pay has come. `asks(state message)` decides what this person does with their items. */
function sit(url, who, roomId, { host = false, players = 1, onState } = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${url.replace('http', 'ws')}/ws/room/${roomId}?v=2&token=${encodeURIComponent(who.token)}`);
    who.ws = ws;
    let result = null;
    let state = null;
    let last = '';
    let n = 0;
    const tell = (msg) => { who.sent[msg.t] = (who.sent[msg.t] ?? 0) + 1; ws.send(JSON.stringify({ ...msg, actionId: `${who.name}-${++n}` })); };
    who.tell = tell;
    const done = () => { if (result && state?.state.phase === 'ended') resolve({ result, state }); };
    ws.onerror = () => reject(new Error(`${who.name}: socket error`));
    ws.onclose = () => { if (!result) reject(new Error(`${who.name}: the room closed`)); };
    ws.onmessage = ({ data }) => {
      try {
        const msg = JSON.parse(data);
        who.got.push(msg);
        if (msg.t === 'error') who.errors.push(msg.msg);
        if (msg.t === 'match_result') { result = msg; done(); }
        if (msg.t !== 'state') return;
        state = msg;
        // ---- nothing in it that this seat must not know
        const { state: s, mySeat: me, myItems: mine } = msg;
        if (s.phase !== 'lobby') {
          assert.deepEqual(Object.keys(s.items).sort(), [...PUBLIC].sort(), 'something else is told about the items');
          assert.deepEqual(Object.keys(mine).sort(), ['mine', 'onBreak', 'peek']);
          assert.equal(mine.mine.length, s.items.counts[me], 'the own items are not the number everybody sees');
          assert.ok(!mine.peek || s.items.used[me] === 'fruit', 'a hand is shown to somebody who has not used the fruit');
          for (const seat of s.seats) for (const key of ['items', 'hand', 'bombApp', 'onBreak', 'peek', 'itemUsed']) assert.ok(!(key in seat), `seat ${seat.seat} comes with "${key}"`);
          assert.equal(s.rankDeltaWin || s.rankDeltaLoss || 0, 0, 'ranking points in the state');
        }
        onState?.(msg, who);
        if (s.phase === 'ended') return done();
        if (host && s.phase === 'lobby' && s.seats.length === players) return tell({ t: 'start_now' });
        // ---- and what this person does now: once for every moment
        const moment = [s.phase, s.round, s.turnSeat, s.punishedSeat, s.pileCount, s.items?.event?.n, mine?.mine.length].join();
        if (moment === last || !s.seats[me]?.alive) return;
        last = moment;
        const others = s.seats.filter((seat) => seat.seat !== me && seat.alive && !s.items?.away[seat.seat]).map((seat) => seat.seat);
        const fresh = s.items && !s.items.used[me];
        if (s.phase === 'item_discard' && mine.mine.length > 2) tell({ t: 'drop_item', index: 0 });
        else if (s.phase === 'item_break') {
          if (mine.mine.includes('tissue')) { tell({ t: 'take_break', on: true }); if (s.round % 2) { tell({ t: 'take_break', on: false }); tell({ t: 'take_break', on: true }); } }
          else if (s.round === 1) tell({ t: 'take_break', on: true }); // (refused: they have none)
        } else if (s.phase === 'playing' && s.turnSeat === me) {
          const item = fresh && ON_TURN.find((one) => mine.mine.includes(one));
          const on = others.find((seat) => (item === 'fruit' ? s.seats[seat].handCount > 0 : s.seats[seat].checkedApps.length < APPS.length - 2));
          if (item && !(item === 'shredder' && msg.myHand.length < 2) && !(['fruit', 'boss_call'].includes(item) && on === undefined)) {
            tell({ t: 'use_item', item, ...(['fruit', 'boss_call'].includes(item) ? { targetSeat: on } : {}), ...(item === 'change' ? { card: CARDS.find((card) => card !== s.targetCard) } : {}), ...(item === 'shredder' ? { cardIndex: 0 } : {}) });
          } else if (s.lastPlay && s.lastPlay.seat !== me && !s.items.stamped) tell({ t: 'call_liar' });
          else tell({ t: 'play_cards', cardIndices: [0], ...(fresh && mine.mine.includes('stamp') && others.some((seat) => s.seats[seat].handCount > 0) ? { stamp: true } : {}) });
        } else if (s.phase === 'phone_check' && s.punishedSeat === me) {
          const to = others.find((seat) => !s.items.passed.includes(seat));
          if (fresh && mine.mine.includes('jammer')) tell({ t: 'use_item', item: 'jammer' });
          else if (fresh && mine.mine.includes('pot') && to !== undefined) tell({ t: 'use_item', item: 'pot', targetSeat: to });
          else tell({ t: 'check_phone', app: APPS.find((app) => !s.seats[me].checkedApps.includes(app)) });
        }
      } catch (error) { reject(error); }
    };
  });
}

async function paid(url, who, { result, state }) {
  const { user } = await api(url, '/api/me', undefined, who.token);
  const own = result.settlements[who.before.id];
  assert.ok(own, `${who.name} is not in the settlement`);
  assert.equal(result.rankDeltaWin, 0);
  assert.equal(result.rankDeltaLoss, 0);
  assert.equal(own.rankDelta, 0);
  assert.equal(own.newRankPoints, who.before.rankPoints);
  assert.equal(user.rankPoints, who.before.rankPoints, 'the account has other ranking points');
  assert.equal(user.coins, who.before.coins + own.coinsDelta, 'the account is not paid what the match says');
  assert.equal(user.gamesPlayed, who.before.gamesPlayed + 1);
  return `${who.name} ${result.winnerSeat === state.mySeat ? 'won' : 'lost'}, +${own.coinsDelta}`;
}

async function alone(name, url) {
  const who = await person(url, `solo_${name}`);
  const { roomId, gameMode } = await api(url, '/api/solo', { gameMode: 'items', aiDifficulty: 3 }, who.token);
  assert.equal(gameMode, 'items');
  const used = new Set();
  const end = await sit(url, who, roomId, { onState: (msg) => msg.state.items?.event && used.add(`${msg.state.items.event.n}`) });
  const line = await paid(url, who, end);
  const { matches } = await api(url, '/api/matches', undefined, who.token);
  assert.equal(matches[0].gameMode, 'items', 'the record has another mode');
  return `${name}: against AI: ${end.state.state.round} rounds, ${used.size} items used, ${line}`;
}

async function together(name, url) {
  const people = await Promise.all([1, 2, 3, 4].map((i) => person(url, `four_${name}_${i}`)));
  const room = await api(url, '/api/room', { gameMode: 'items' }, people[0].token);
  // ---- a secret choice is answered to its maker only
  const choices = [];
  const onState = (msg, who) => {
    if (msg.state.phase !== 'item_break') return;
    const own = msg.myItems.onBreak;
    if (own && msg.ackActionId && who.checked !== msg.state.round) {
      who.checked = msg.state.round;
      const before = people.map((one) => one.got.filter((m) => m.t === 'state').length);
      choices.push(new Promise((resolve) => setTimeout(() => {
        const phase = people.map((one) => one.got.filter((m) => m.t === 'state').slice(before[people.indexOf(one)]).filter((m) => m.state.phase === 'item_break' && !m.ackActionId).length);
        resolve(phase.reduce((a, b) => a + b, 0));
      }, 1500)));
    }
  };
  const joined = [];
  for (const [i, who] of people.entries()) {
    if (i > 0) assert.equal((await api(url, '/api/room/join', { roomCode: room.code }, who.token)).roomId, room.roomId);
    joined.push(sit(url, who, room.roomId, { host: i === 0, players: 4, onState }));
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  const ends = await Promise.all(joined);
  const lines = [];
  for (const [i, who] of people.entries()) lines.push(await paid(url, who, ends[i]));
  const heard = await Promise.all(choices);
  assert.ok(heard.every((n) => n === 0), `others were sent something while somebody made the secret choice: ${heard}`);
  // everybody saw the same items used
  const seen = people.map((who) => [...new Set(who.got.filter((m) => m.t === 'state' && m.state.items?.event).map((m) => JSON.stringify(m.state.items.event)))].join());
  assert.equal(new Set(seen).size, 1, 'not everybody was told the same about what was used');
  const sent = {};
  for (const who of people) for (const [t, n] of Object.entries(who.sent)) sent[t] = (sent[t] ?? 0) + n;
  const refused = [...new Set(people.flatMap((who) => who.errors))];
  assert.deepEqual(refused.filter((msg) => msg !== 'you do not hold this item'), [], 'a move in the right moment was refused');
  return `${name}: four people: ${ends[0].state.state.round} rounds, sent ${JSON.stringify(sent)}, ${choices.length} secret choices, ${lines.join('; ')}`;
}

let failed = 0;
await Promise.all([['worker', 8791], ['go', 8792]].filter(([name]) => !only || only === name).map(async ([name, port]) => {
  try {
    const url = await start(name, port);
    for (const run of [alone, together].map((one) => one(name, url).then((line) => console.log(`  ok    ${line}`), (error) => { failed += 1; console.log(`  FAIL  ${name}: ${error.stack}`); }))) await run;
  } catch (error) { failed += 1; console.log(`  FAIL  ${name}: ${error.message}`); }
}));
for (const proc of running) { proc.removeAllListeners('exit'); proc.kill(); }
console.log(failed ? `\n${failed} PART(S) FAILED` : '\nTHE ITEM MODE RUNS TO THE END ON BOTH BACKENDS');
process.exit(failed ? 1 : 0);
