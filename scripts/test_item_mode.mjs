#!/usr/bin/env node
/**
 * The rules of the item mode (道具赛) in shared/gameEngine.ts:
 *   node scripts/test_item_mode.mjs
 * 1. the cases of go-server/internal/engine/testdata/item_cases.json, which the Go twin plays too (TestItemCases);
 * 2. the chances of the ten items; 3. nothing secret in what a seat is told, at every step of many matches;
 * 4. whole matches between AI players: they end, the rules hold in every step, and the other modes know nothing of items.
 * Needs Node 23.6 or newer (reads the TypeScript sources directly).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CHAR_IDS, loadShared, runMatch } from './sim_ai_behaviour.mjs';

const S = await loadShared();
const { E, C, R } = S;
const NOW = 1_700_000_000_000;
const SEATS = [0, 1, 2, 3];

let failures = 0;
const check = (name, fn) => {
  try {
    const more = fn();
    console.log(`  ok    ${name}${more ? ` (${more})` : ''}`);
  } catch (err) {
    failures += 1;
    console.log(`  FAIL  ${name}\n        ${String(err?.message ?? err).split('\n').join('\n        ')}`);
  }
};

// ---------------- 1. The cases both backends play

function tableOf(t) {
  const seeds = SEATS.map((i) => ({ userId: `u${i}`, name: `P${i}`, bot: (t.bots ?? []).includes(i), difficulty: 3, charId: CHAR_IDS[i], outfitId: 'outfit_m1_1', connected: true }));
  const state = E.createTableState('case', seeds, { isPrivate: false, gameMode: 'items', startImmediately: false });
  E.startNewRound(state, NOW);
  state.items = { turnDir: 1, urges: 0, stamped: false, passed: [], event: null, starter: null, fresh: false, loser: null };
  Object.assign(state, { phase: 'playing', round: t.round, turnSeat: t.turn, targetCard: t.target, phaseEnteredMs: NOW, deadlineMs: NOW + C.TURN_TIMEOUT_MS });
  for (const seat of state.seats) {
    const i = seat.seat;
    seat.alive = !t.out.includes(i);
    seat.hand = seat.alive ? [...t.hands[i]] : [];
    seat.handCount = seat.hand.length;
    seat.items = [...t.items[i]];
    seat.checkedApps = C.WORK_APPS.slice(0, t.opened[i]);
    seat.bombApp = C.WORK_APPS[t.bomb[i]];
  }
  return state;
}

function look(state, want, at) {
  const pub = E.toPublicState(state);
  const { items } = pub;
  const is = (got, expected, what) => assert.deepEqual(got, expected, `${at}: ${what} is ${JSON.stringify(got)}, not ${JSON.stringify(expected)}`);
  const by = (of) => state.seats.map(of);
  const seen = {
    phase: () => pub.phase, round: () => pub.round, turn: () => pub.turnSeat, target: () => pub.targetCard, pile: () => pub.pileCount, winner: () => pub.winnerSeat,
    left: () => state.deadlineMs - state.phaseEnteredMs, punished: () => pub.punishedSeat, queue: () => pub.punishQueue,
    counts: () => items.counts, used: () => items.used, away: () => items.away, turnDir: () => items.turnDir, urges: () => items.urges, stamped: () => items.stamped, passed: () => items.passed,
    alive: () => by((s) => s.alive), opened: () => by((s) => s.checkedApps.length), handCounts: () => pub.seats.map((s) => s.handCount), hands: () => by((s) => s.hand),
    lastPlay: () => pub.lastPlay, lie: () => pub.reveal.wasLie, revealTarget: () => pub.reveal.target, loser: () => pub.reveal.punishedSeats[0],
    onBreak: () => SEATS.map((i) => E.privateItems(state, i).onBreak), peek: () => SEATS.map((i) => E.privateItems(state, i).peek?.cards ?? null), peekSeat: () => state.seats.find((s) => s.peek)?.peek.seat,
    firstItems: () => by((s, i) => (want.firstItems[i] === null ? null : s.items[0])), items0: () => state.seats[0].items, bombUnread: () => by((s) => s.checkedApps.includes(s.bombApp)).every((read) => !read),
    event: () => {
      if (!items.event) return null;
      const { n: _n, apps, ...rest } = items.event;
      return { ...rest, ...(apps ? { apps: apps.length } : {}) };
    },
  };
  for (const [key, expected] of Object.entries(want)) {
    if (key === 'do') continue;
    assert.ok(seen[key], `${at}: a case looks at "${key}", which this test does not know`);
    is(seen[key](), expected, key);
  }
}

function act(state, step, now) {
  switch (step.do) {
    case 'use': return E.applyUseItem(state, step.seat, { item: step.item, targetSeat: step.target, card: step.card, cardIndex: step.index }, now);
    case 'play': return E.applyPlayCards(state, step.seat, step.cards, now, step.stamp === true);
    case 'call': return E.applyCallLiar(state, step.seat, now);
    case 'open': return E.applyPhoneCheck(state, step.seat, C.WORK_APPS[step.app], now);
    case 'drop': return E.applyDropItem(state, step.seat, step.index, now);
    case 'break': return E.applyTakeBreak(state, step.seat, step.on);
    case 'round': E.startNewRound(state, now, step.first); return { ok: true };
    case 'deal': state.seats.forEach((s, i) => { s.hand = [...step.hands[i]]; s.handCount = s.hand.length; }); state.targetCard = step.target; return { ok: true };
    case 'on':
      for (let i = 0; i < step.times; i++) {
        if (state.phase === 'reveal') E.advanceAfterReveal(state, now);
        else if (state.phase === 'phone_result') E.advanceAfterPhoneResult(state, now);
        else E.advanceItemPhase(state, now);
      }
      return { ok: true };
    default: throw new Error(`unknown step ${step.do}`);
  }
}

console.log('the rules, case by case');
const { cases } = JSON.parse(fs.readFileSync(new URL('../go-server/internal/engine/testdata/item_cases.json', import.meta.url), 'utf8'));
for (const { item, name, table, steps } of cases) {
  check(`${item}: ${name}`, () => {
    const state = tableOf(table);
    let now = NOW;
    steps.forEach((step, i) => {
      const at = `step ${i + 1} (${JSON.stringify(step).slice(0, 90)})`;
      if (step.do === 'see') return look(state, step, at);
      now += 1000;
      const before = JSON.stringify(state);
      const res = act(state, step, now);
      if (step.error) {
        assert.equal(res.error, step.error, `${at}: ${res.ok ? 'was allowed' : `refused with "${res.error}"`}, not refused with "${step.error}"`);
        assert.equal(JSON.stringify(state), before, `${at}: a refusal changed something`);
      } else assert.ok(res.ok, `${at}: refused: ${res.error}`);
    });
  });
}

// ---------------- 2. Chances

console.log('what is handed out');
check('the ten items come up as often as the rules say', () => {
  assert.equal(C.ITEMS.length, 10);
  assert.equal(C.ITEMS.reduce((sum, item) => sum + item.weight, 0), 100);
  R.setRng(R.mulberry32(77));
  const n = 200_000;
  const got = {};
  for (let i = 0; i < n; i++) { const item = E.drawItem(); got[item] = (got[item] ?? 0) + 1; }
  R.setRng(null);
  for (const { id, weight } of C.ITEMS) assert.ok(Math.abs((got[id] / n) * 100 - weight) < 0.35, `${id}: ${((got[id] / n) * 100).toFixed(2)} % instead of ${weight} %`);
});

// ---------------- 3. Secrets

/** Everything the room tells a seat about the match (worker/room.ts: sendStateToSeat, broadcastState). */
const told = (state, seat) => JSON.stringify({ state: E.toPublicState(state), myHand: state.seats[seat].hand, myDice: state.seats[seat].dice, myItems: E.privateItems(state, seat) });
const PUBLIC = ['counts', 'used', 'away', 'turnDir', 'urges', 'stamped', 'passed', 'event'];

/** Everything a seat must not know, replaced by something else. */
function scramble(state, viewer, rand) {
  const from = (list) => list[Math.floor(rand() * list.length)];
  const card = () => from(['PRD', 'DDL', 'REPORT', 'JOKER']);
  for (const s of state.seats) {
    s.bombApp = from(C.WORK_APPS);
    if (s.seat === viewer) continue;
    s.hand = s.hand.map(card);
    s.roundPlayed = (s.roundPlayed ?? []).map(card);
    s.items = s.items.map(() => from(C.ITEMS).id);
    s.onBreak = rand() < 0.5;
    s.peek = rand() < 0.5 ? null : { seat: 0, cards: [card(), card()] };
  }
  state.pile = state.pile.map(card);
  if (state.lastPlay && state.phase !== 'reveal') state.lastPlay = { ...state.lastPlay, cards: state.lastPlay.cards.map(card) };
}

console.log('secrets');
check('nothing a seat is told depends on what it must not know, in every step of 120 matches', () => {
  const rand = R.mulberry32(99);
  let steps = 0;
  const met = { peek: 0, away: 0, choosing: 0, holding: 0 };
  for (let m = 0; m < 120; m++) {
    R.setRng(R.mulberry32(7000 + m));
    const look = (state) => {
      steps += 1;
      if (state.seats.some((s) => s.peek)) met.peek += 1;
      if (state.seats.some((s) => s.away)) met.away += 1;
      if (state.seats.some((s) => s.onBreak)) met.choosing += 1;
      if (state.seats.some((s) => s.items?.length)) met.holding += 1;
      for (const viewer of SEATS) {
        const real = told(state, viewer);
        const other = structuredClone(state);
        scramble(other, viewer, rand);
        assert.equal(told(other, viewer), real, `match ${m}, ${state.phase}, seat ${viewer}`);
        assert.deepEqual(Object.keys(JSON.parse(real).state.items), PUBLIC);
      }
    };
    runMatch(S, { mode: 'items', levels: SEATS.map((i) => (i + m) % 4), chars: CHAR_IDS.slice(0, 4), afterSync: look });
  }
  R.setRng(null);
  for (const [what, n] of Object.entries(met)) assert.ok(n > 20, `${what} came up only ${n} times`);
  return `${steps} steps, ${JSON.stringify(met)}`;
});

// ---------------- 4. Whole matches

console.log('whole matches');
check('600 matches end, and the rules hold in every step', () => {
  const used = {};
  let rounds = 0;
  for (let m = 0; m < 600; m++) {
    R.setRng(R.mulberry32(20_000 + m));
    let n = 0;
    let before = null;
    const people = m % 4 === 0 ? [m % 3] : [];
    const watch = (state) => {
      const { items } = state;
      const alive = state.seats.filter((s) => s.alive);
      const at = `match ${m}, round ${state.round}, ${state.phase}`;
      for (const s of state.seats) {
        const held = s.items.length;
        assert.ok(held <= (state.phase === 'item_discard' ? 3 : C.ITEM_HOLD_MAX), `${at}: seat ${s.seat} holds ${held}`);
        if (!s.alive) assert.ok(held === 0 && !s.away, `${at}: seat ${s.seat} is out and holds ${held}`);
        if (s.away) assert.equal(s.hand.length, 0, `${at}: seat ${s.seat} is away with cards`);
        const unread = C.WORK_APPS.length - s.checkedApps.length;
        if (s.alive) assert.ok(unread >= 1 && !s.checkedApps.includes(s.bombApp), `${at}: seat ${s.seat} lives on with ${unread} unread`);
        assert.equal(new Set(s.checkedApps).size, s.checkedApps.length, `${at}: a message is read twice`);
        if (before?.round === state.round && before.used[s.seat]) assert.equal(s.itemUsed, before.used[s.seat], `${at}: seat ${s.seat} used a second item`);
      }
      if (state.phase === 'playing') {
        const turn = state.seats[state.turnSeat];
        assert.ok(turn.alive && !turn.away && turn.hand.length > 0, `${at}: turn of seat ${turn.seat}`);
        assert.ok(alive.filter((s) => !s.away).length >= 2, `${at}: fewer than two at the table`);
      }
      if (state.phase === 'phone_check') assert.ok(state.seats[state.punishedSeat].alive && !state.seats[state.punishedSeat].away, `${at}: seat ${state.punishedSeat} is asked`);
      if (items.event && items.event.n !== n) {
        assert.equal(items.event.n, n + 1, `${at}: an item was used unseen`);
        n = items.event.n;
        used[items.event.item] = (used[items.event.item] ?? 0) + 1;
      }
      before = { round: state.round, used: state.seats.map((s) => s.itemUsed) };
    };
    const done = runMatch(S, { mode: 'items', levels: SEATS.map((i) => (i * 3 + m) % 4), chars: CHAR_IDS.slice(0, 4), people, afterSync: watch });
    assert.equal(done.state.seats.filter((s) => s.alive).length, 1);
    assert.equal(done.state.seats[done.winnerSeat].alive, true);
    rounds += done.rounds;
  }
  R.setRng(null);
  for (const { id } of C.ITEMS) assert.ok((used[id] ?? 0) > 30, `${id} was used only ${used[id] ?? 0} times`);
  return `${(rounds / 600).toFixed(1)} rounds each, ${Object.values(used).reduce((a, b) => a + b, 0)} items used`;
});

check('the draws can be fixed for a local test, and only then', () => {
  assert.equal(E.fixItemDraws(' fruit, nonsense ,stamp,'), 'fruit,-,stamp');
  const got = Array.from({ length: 9 }, () => E.drawItem());
  assert.ok(got.every((item, i) => (i % 3 === 0 ? item === 'fruit' : i % 3 === 2 ? item === 'stamp' : C.ITEMS.some(({ id }) => id === item))), got.join());
  assert.equal(E.fixItemDraws(undefined), '');
  assert.ok(new Set(Array.from({ length: 200 }, () => E.drawItem())).size > 7);
});

check('the other modes know nothing of items', () => {
  for (const mode of ['classic', 'devil', 'chaos', 'dice']) {
    const seeds = SEATS.map((i) => ({ userId: `u${i}`, name: `P${i}`, bot: false, difficulty: 1, charId: CHAR_IDS[i], outfitId: 'outfit_m1_1', connected: true }));
    const state = E.createTableState('x', seeds, { isPrivate: false, gameMode: mode, startImmediately: false });
    E.startNewRound(state, NOW, 0);
    assert.equal(state.phase, 'playing');
    assert.ok(!('items' in E.toPublicState(state)) && E.privateItems(state, 0) === undefined, `${mode}: items in the state`);
    assert.equal(E.applyUseItem(state, 0, { item: 'urge' }, NOW).ok, false);
    assert.equal(E.applyTakeBreak(state, 0, true).ok, false);
    assert.equal(E.applyDropItem(state, 0, 0, NOW).ok, false);
    if (mode === 'dice') continue;
    assert.equal(E.applyPlayCards(state, 0, [0], NOW, true).ok, false, `${mode}: a stamp was accepted`);
    assert.ok(E.applyPlayCards(state, 0, [0], NOW).ok);
    assert.deepEqual(Object.keys(E.toPublicState(state).lastPlay ?? { seat: 0, count: 0 }), ['seat', 'count']);
  }
});

console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL ITEM MODE CHECKS PASSED');
process.exit(failures ? 1 : 0);
