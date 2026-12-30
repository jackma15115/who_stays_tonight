#!/usr/bin/env node
/**
 * Blindfold test: an AI seat decides only by what a person in that seat could know.
 *
 *   node scripts/test_ai_blind.mjs                 # 240 matches per mode, five modes
 *   node scripts/test_ai_blind.mjs --matches 60    # quicker
 *
 * Whole matches are played between bots (the director of shared/botBehavior.ts running, as in a room). At every
 * moment an AI seat has to decide something, the table is copied, and on the copy everything that seat cannot know is
 * dealt anew:
 *   - the hands of the others (same number of cards each, out of the same deck: the deck minus the seat's own hand,
 *     the cards it laid or shredded itself, and the cards turned over in a reveal),
 *   - the face-down cards on the pile laid by the others (and the last play, when nobody has turned it over),
 *   - the cards the others shredded, and the cards left over from the deal,
 *   - which unread message is the overtime one, for everybody (the seat itself included),
 *   - the dice of the others,
 *   - the items of the others (same number each), their secret choice of a break, and what they saw with a 怪果.
 * Then each decision function is called on the real table and on the copy with the same random numbers, and the
 * answers must be the same, and so must the number of random numbers they took (the next one drawn must match).
 * What the seat knows stays as it is: its own hand, dice and items, the cards it laid this round, the hand it saw with
 * a 怪果 (`seat.peek`, allowed by the rules), and everything public.
 *
 * Decisions checked: decideAiTurn (cards and dice), decideAiItem, decideAiTarget, decideAiPhoneApp, decideAiSave,
 * decideAiBreak, decideAiDrop, and the whole director step (`directorSync`: the planned move, think time, acts,
 * emojis and lines of every bot) with the acting seat's knowledge kept and everybody else's dealt anew; where nobody
 * acts (reveal, results, the break), everybody's is dealt anew.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runEsbuild } from './platform_support.mjs';
import { CHAR_IDS, runMatch } from './sim_ai_behaviour.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

const args = process.argv.slice(2);
const MATCHES = args.includes('--matches') ? Number(args[args.indexOf('--matches') + 1]) : 240;
/** How many blind copies of each moment are checked. */
const VARIANTS = 2;
const MODES = ['classic', 'devil', 'chaos', 'dice', 'items'];

async function loadBundle() {
  const entry = `
    export * as E from './shared/gameEngine.ts';
    export * as I from './shared/itemAi.ts';
    export * as B from './shared/botBehavior.ts';
    export * as P from './shared/botPersona.ts';
    export * as R from './shared/rng.ts';
    export * as C from './shared/constants.ts';
  `;
  const js = runEsbuild(['--bundle', '--format=esm', '--platform=neutral', '--loader:.ts=ts', '--resolve-extensions=.ts,.js'], {
    cwd: ROOT,
    input: entry,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });
  return import(`data:text/javascript;base64,${Buffer.from(js, 'utf8').toString('base64')}`);
}

const S = await loadBundle();
const { E, I, B, R, C } = S;

// ---------------- The deck, as the rules build it ----------------

function deckOf(mode) {
  if (mode === 'chaos') return [...Array(5).fill('PRD'), ...Array(5).fill('DDL'), 'MASTER', 'CHAOS'];
  const deck = [];
  for (let i = 0; i < 6; i++) deck.push('PRD', 'DDL', 'REPORT');
  deck.push(...(mode === 'devil' ? ['JOKER', 'DEVIL'] : ['JOKER', 'JOKER']));
  return deck;
}

// ---------------- What the round has seen: who laid which card of the pile, which were shredded ----------------

/** Kept from the moves of the match: `owners[j]` laid `pile[j]`; `shredded[seat]` are indexes into its `roundPlayed`. */
function newTrack(round) {
  return { round, owners: [], shredded: {} };
}

// ---------------- A copy of the table with everything `me` cannot know dealt anew ----------------

function blindState(state, me, rand, track) {
  const s = structuredClone(state);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };

  // nobody knows which message means overtime, not even its owner
  for (const seat of s.seats) {
    if (!seat.alive) continue;
    const left = C.WORK_APPS.filter((a) => !seat.checkedApps.includes(a));
    if (left.length > 0) seat.bombApp = pick(left);
  }

  if (s.gameMode === 'dice') {
    for (const seat of s.seats) if (seat.seat !== me) seat.dice = seat.dice.map(() => 1 + Math.floor(rand() * 6));
  } else {
    assert.equal(track.round, s.round, 'pile track belongs to another round');
    assert.equal(track.owners.length, s.pile.length, 'pile track out of step with the pile');
    const pool = deckOf(s.gameMode);
    const take = (card) => {
      const i = pool.indexOf(card);
      assert.ok(i >= 0, `card ${card} is not left in the deck`);
      pool.splice(i, 1);
    };
    const laidIdx = {};
    for (const seat of s.seats) {
      const shredded = track.shredded[seat.seat] ?? [];
      laidIdx[seat.seat] = (seat.roundPlayed ?? []).map((_, i) => i).filter((i) => !shredded.includes(i));
    }
    // the track must agree with the table before anything is dealt anew
    {
      const at = {};
      s.pile.forEach((card, j) => {
        const owner = track.owners[j];
        const k = at[owner] ?? 0;
        at[owner] = k + 1;
        assert.equal(card, s.seats[owner].roundPlayed[laidIdx[owner][k]], `pile card ${j} is not the one its owner laid`);
      });
    }
    const mine = me >= 0 ? s.seats[me] : null;
    if (mine) {
      mine.hand.forEach(take);
      (mine.roundPlayed ?? []).forEach(take);
    }
    // a play turned over is known to all
    const shownOwner = s.reveal && s.lastPlay ? s.lastPlay.seat : -1;
    const shownN = shownOwner >= 0 && shownOwner !== me ? s.lastPlay.cards.length : 0;
    const fixed = {};
    if (shownN > 0) {
      fixed[shownOwner] = laidIdx[shownOwner].slice(-shownN);
      for (const i of fixed[shownOwner]) take(s.seats[shownOwner].roundPlayed[i]);
    }
    shuffle(pool);
    for (const seat of s.seats) {
      if (seat.seat === me) continue;
      seat.hand = seat.hand.map(() => {
        assert.ok(pool.length > 0, 'deck ran out');
        return pool.pop();
      });
      seat.handCount = seat.hand.length;
      if (seat.roundPlayed) {
        const keep = fixed[seat.seat] ?? [];
        seat.roundPlayed = seat.roundPlayed.map((card, i) => {
          if (keep.includes(i)) return card;
          assert.ok(pool.length > 0, 'deck ran out');
          return pool.pop();
        });
      }
    }
    const at = {};
    s.pile = s.pile.map((card, j) => {
      const owner = track.owners[j];
      const k = at[owner] ?? 0;
      at[owner] = k + 1;
      return owner === me ? card : s.seats[owner].roundPlayed[laidIdx[owner][k]];
    });
    if (s.lastPlay && s.lastPlay.seat !== me) {
      s.lastPlay.cards = s.pile.slice(s.pile.length - s.lastPlay.cards.length);
      if (s.reveal) s.reveal.cards = s.lastPlay.cards;
    }
  }

  const cardSet = [...new Set(deckOf(s.gameMode === 'dice' ? 'classic' : s.gameMode))];
  for (const seat of s.seats) {
    if (seat.seat === me) continue;
    if (seat.items) seat.items = seat.items.map(() => pick(C.ITEMS).id);
    if (seat.onBreak !== undefined) seat.onBreak = rand() < 0.5;
    if (seat.peek) seat.peek = { seat: seat.peek.seat, cards: seat.peek.cards.map(() => pick(cardSet)) };
  }
  return s;
}

// ---------------- Checks ----------------

const counts = {}; // mode -> fn -> level -> n
const failures = [];
let checkSeed = 1;

function count(mode, fn, level) {
  counts[mode] ??= {};
  counts[mode][fn] ??= [0, 0, 0, 0];
  counts[mode][fn][level] += 1;
}

/** `fn(table)` on the real table and on blind copies, the same random numbers each time. */
function sameBlind(mode, name, level, state, me, track, rand, fn) {
  const seed = checkSeed++;
  const run = (table) => {
    R.setRng(R.mulberry32(seed));
    const out = fn(table);
    return JSON.stringify({ out, next: R.rnd() });
  };
  const want = run(structuredClone(state));
  for (let v = 0; v < VARIANTS; v++) {
    const got = run(blindState(state, me, rand, track));
    if (got !== want && failures.length < 40) {
      failures.push({ mode, name, level, phase: state.phase, round: state.round, me, want: want.slice(0, 400), got: got.slice(0, 400) });
    }
  }
  count(mode, name, level);
}

function actorOf(state) {
  if (state.phase === 'playing') return state.turnSeat;
  if (state.phase === 'choose_target') return state.chooserSeat ?? -1;
  if (state.phase === 'phone_check') return state.punishedSeat ?? -1;
  return -1;
}

/** One key per moment, so that a moment is checked once however often the room syncs on it. */
function momentKey(state) {
  return [
    state.phase,
    state.round,
    state.turnSeat,
    state.chooserSeat,
    state.punishedSeat,
    state.pile.length,
    state.lastPlay?.seat ?? -1,
    JSON.stringify(state.currentBid),
    state.items?.event?.n ?? 0,
    state.seats.map((s) => `${s.alive ? 1 : 0}${s.checkedApps.length}${s.items?.length ?? 0}${s.hand.length}`).join(''),
  ].join('|');
}

/**
 * The blindfold itself is checked: a function that does read something hidden must come out different on the copies.
 * `cheats[name] = [moments it could tell, moments it told]`.
 */
const cheats = {};
const CHEATS = {
  'the hands of the others': (t, me) => t.seats.filter((s) => s.seat !== me).map((s) => s.hand.join()),
  'the face-down pile': (t, me) => (t.reveal ? null : t.pile.join()),
  'the last play, face down': (t, me) => (t.lastPlay && !t.reveal && t.lastPlay.seat !== me ? t.lastPlay.cards.join() : null),
  'the overtime message (own)': (t, me) => t.seats[me].bombApp,
  'the overtime message (others)': (t, me) => t.seats.filter((s) => s.seat !== me && s.alive).map((s) => s.bombApp).join(),
  'the dice of the others': (t, me) => (t.gameMode === 'dice' ? t.seats.filter((s) => s.seat !== me).map((s) => s.dice.join()).join('|') : null),
  'the items of the others': (t, me) => (t.seats.some((s) => s.seat !== me && s.items?.length) ? t.seats.filter((s) => s.seat !== me).map((s) => s.items.join()).join('|') : null),
};

function checkBlindfold(state, me, track, rand) {
  for (const [name, fn] of Object.entries(CHEATS)) {
    const want = JSON.stringify(fn(structuredClone(state), me));
    if (want === 'null' || want === '""') continue;
    const c = (cheats[name] ??= [0, 0]);
    c[0] += 1;
    if (JSON.stringify(fn(blindState(state, me, rand, track), me)) !== want) c[1] += 1;
  }
}

/** How often the acting seat holds a hand it saw with a 怪果 that still counts (its owner made the play it faces). */
let peeksInForce = 0;

function checkMoment(state, dir, now, track, rand) {
  const mode = state.gameMode;
  const actor = actorOf(state);
  const seat = actor >= 0 ? state.seats[actor] : null;
  const bot = seat && seat.bot && seat.alive;
  if (bot) checkBlindfold(state, actor, track, rand);
  if (state.phase === 'playing' && bot && seat.peek && state.lastPlay && seat.peek.seat === state.lastPlay.seat) peeksInForce += 1;

  if (state.phase === 'playing' && bot) {
    if (state.items) sameBlind(mode, 'decideAiItem', seat.difficulty, state, actor, track, rand, (t) => I.decideAiItem(t, actor));
    sameBlind(mode, 'decideAiTurn', seat.difficulty, state, actor, track, rand, (t) => E.decideAiTurn(t, actor));
  } else if (state.phase === 'choose_target' && bot) {
    sameBlind(mode, 'decideAiTarget', seat.difficulty, state, actor, track, rand, (t) => E.decideAiTarget(t, actor));
  } else if (state.phase === 'phone_check' && bot) {
    sameBlind(mode, 'decideAiPhoneApp', seat.difficulty, state, actor, track, rand, (t) => E.decideAiPhoneApp(t.seats[actor]));
    if (state.items) sameBlind(mode, 'decideAiSave', seat.difficulty, state, actor, track, rand, (t) => I.decideAiSave(t, actor));
  } else if (state.phase === 'item_break') {
    for (const s of state.seats) {
      if (!s.bot || !s.alive) continue;
      sameBlind(mode, 'decideAiBreak', s.difficulty, state, s.seat, track, rand, (t) => I.decideAiBreak(t, s.seat));
      // which of three it drops: its own three, the third one drawn at random
      const three = structuredClone(state);
      const own = three.seats[s.seat];
      while (own.items.length < 3) own.items.push(C.ITEMS[Math.floor(rand() * C.ITEMS.length)].id);
      sameBlind(mode, 'decideAiDrop', s.difficulty, three, s.seat, track, rand, (t) => E.decideAiDrop(t.seats[s.seat]));
    }
  }

  // the whole director step: the planned move, the think time, and every act, emoji and line it queues
  const level = seat ? seat.difficulty : 0;
  const me = bot ? actor : -1;
  sameBlind(mode, bot ? 'directorSync (acting seat)' : 'directorSync (nobody acting)', level, state, me, track, rand, (t) => {
    const d = structuredClone(dir);
    B.directorSync(t, d, now);
    return { plan: d.plan, cues: d.cues, think: t.botThinkDelayMs };
  });
}

// ---------------- Matches ----------------

const started = Date.now();
let seed = 7_000;
for (const mode of MODES) {
  const rand = R.mulberry32(0x5eed + MODES.indexOf(mode));
  for (let m = 0; m < MATCHES; m++) {
    const matchRng = R.mulberry32(seed++);
    R.setRng(matchRng);
    // every fifth table is one level only, the others all four levels in a random order
    const perm = [0, 1, 2, 3].sort(() => R.rnd() - 0.5);
    const levels = m % 5 === 4 ? Array(4).fill(Math.floor(m / 5) % 4) : perm;
    const chars = [...CHAR_IDS].sort(() => R.rnd() - 0.5).slice(0, 4);
    let state = null;
    let track = newTrack(-1);
    let lastKey = '';
    // (in half the item matches every other item drawn is a 怪果, so that a hand seen with one is often in force)
    E.fixItemDraws(mode === 'items' && m % 2 === 1 ? 'fruit,-' : '');
    runMatch(S, {
      mode,
      levels,
      chars,
      beforeSync: (st, dir, now) => {
        state = st;
        if (track.round !== st.round) track = newTrack(st.round);
        const key = momentKey(st);
        if (key === lastKey) return;
        lastKey = key;
        checkMoment(st, dir, now, track, rand);
        R.setRng(matchRng);
      },
      onEvent: (ev) => {
        if (ev.type !== 'move' || !state) return;
        if (track.round !== state.round) track = newTrack(state.round);
        const mv = ev.move;
        if (mv.action === 'play_cards') {
          // (a play that nobody can answer is called at once: the round is still the same)
          for (let k = 0; k < mv.cardIndices.length; k++) track.owners.push(ev.seat);
        } else if (mv.action === 'use_item' && mv.use.item === 'shredder') {
          const played = state.seats[ev.seat].roundPlayed;
          (track.shredded[ev.seat] ??= []).push(played.length - 1);
        }
      },
    });
  }
}
R.setRng(null);
E.fixItemDraws('');

// ---------------- Report ----------------

let total = 0;
for (const mode of MODES) {
  console.log(`\n${mode}`);
  for (const [fn, byLevel] of Object.entries(counts[mode] ?? {})) {
    const n = byLevel.reduce((a, b) => a + b, 0);
    total += n;
    console.log(`  ${fn.padEnd(28)} ${String(n).padStart(6)}` + (fn.includes('nobody') ? '' : `   L0 ${byLevel[0]}  L1 ${byLevel[1]}  L2 ${byLevel[2]}  L3 ${byLevel[3]}`));
  }
}
console.log(`\n${total} moments, each checked against ${VARIANTS} blind copies, in ${((Date.now() - started) / 1000).toFixed(1)} s`);
console.log(`(a hand seen with a 怪果 was in force on ${peeksInForce} turns: that knowledge is kept on the copies)`);

console.log('\nthe blindfold works: a cheat that reads it comes out different on the copies');
let blindfoldOk = true;
for (const [name, [could, told]] of Object.entries(cheats)) {
  const share = could ? told / could : 0;
  console.log(`  ${name.padEnd(32)} ${String(told).padStart(6)} / ${String(could).padStart(6)}  (${(share * 100).toFixed(1)}%)`);
  if (could < 100 || share < 0.6) blindfoldOk = false;
}
assert.ok(blindfoldOk, 'the blind copies do not change enough of what is hidden');

if (failures.length > 0) {
  const by = {};
  for (const f of failures) by[`${f.mode} ${f.name} L${f.level}`] = (by[`${f.mode} ${f.name} L${f.level}`] ?? 0) + 1;
  console.log(`\nFAIL: a decision changed with what the seat cannot know (first ${failures.length}):`);
  for (const [k, n] of Object.entries(by)) console.log(`  ${k}: ${n}`);
  for (const f of failures.slice(0, 6)) console.log(`\n  ${f.mode} ${f.name} L${f.level} ${f.phase} r${f.round} seat ${f.me}\n    real  ${f.want}\n    blind ${f.got}`);
  process.exit(1);
}
for (const mode of MODES) {
  const n = Object.values(counts[mode] ?? {}).flat().reduce((a, b) => a + b, 0);
  assert.ok(n >= (2_000 * MATCHES) / 240, `${mode}: only ${n} moments`);
}
console.log('\nALL BLIND CHECKS PASSED: no AI decision depends on what its seat cannot know');
