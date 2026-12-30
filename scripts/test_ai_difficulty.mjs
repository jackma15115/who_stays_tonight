#!/usr/bin/env node
/**
 * Overtime Liars (凌晨甩锅局) — AI Difficulty Test (seeded, 1,260,000 matches)
 *
 * What it claims, in every mode (classic, devil, chaos, dice, items) and on each of three seed lists:
 *  1. 1v3 on target: Seat 0 is a Difficulty 1 bot (an average human player) against three bots of Difficulty d. The
 *     player's win rate is within TOLERANCE of TARGET (December 30, 2026, the user's targets):
 *       vs three 实习生 (Diff 0) about 45%, 老员工 (Diff 1) 25%, 老油条 (Diff 2) 15%, 老狐狸 (Diff 3) 9%,
 *     within 3 points (2 for 老狐狸). Against three of its own level the player is one of four equals; in dice seat 0
 *     wins about 27.5% of those matches, a rule of the dice (seat 0 begins after a reveal that punished several
 *     seats), not of the AI: with the player's seat turned round the four seats it is 25.0%. So that one cell is
 *     27.5% ± 3.
 *  2. 1v3 in order: the player's win rate falls as d rises:
 *       PlayerWinRate(vs Diff 0) > PlayerWinRate(vs Diff 1) > PlayerWinRate(vs Diff 2) > PlayerWinRate(vs Diff 3)
 *  3. Ladder: four bots of Difficulty 0, 1, 2, 3 at one table. The win rate rises with the level:
 *       WinRate(Diff 0) < WinRate(Diff 1) < WinRate(Diff 2) < WinRate(Diff 3)
 *     and Diff 3 wins at least 1.6 times as often as Diff 0.
 *
 * "<" and ">" mean more than the order of two counts. Two neighbouring rates must differ by at least MIN_GAP_POINTS
 * percentage points and by at least MIN_Z standard errors, so the order is a property of the AI and not of the sample.
 *
 * How the levels are held to the targets: the two knobs in shared/botPersona.ts (BOT_LEVELS, by mode), `asRegular`
 * for 老油条 and 老狐狸 and `whim` for 实习生; see docs/redesign/ai-behaviour.md, 难度怎么控制. Change a knob, then run
 * this test and copy the new numbers into the table below.
 *
 * Same code, same result: every match has its own seed, taken from a fixed seed list (SEED_LISTS) by matchSeed(). The
 * deal, the dice, the items and every AI decision of that match come from that seed. In the ladder the four levels go
 * through all 24 seat orders in turn, which cancels seat order.
 *
 * Sizes: 36,000 ladder matches per mode and 12,000 matches per 1v3 cell, per seed list. That is 420,000 matches per
 * list and 1,260,000 in all, about 80 seconds.
 *
 * Win rates in percent, measured with 120,000 matches per mode and per cell (seed list 777001, December 30, 2026):
 *
 *            ladder: Diff 0 / 1 / 2 / 3            1v3: vs Diff 0 / 1 / 2 / 3
 *   classic   4.13 / 22.16 / 31.57 / 42.15         44.34 / 24.52 / 15.01 / 8.83
 *   devil     3.55 / 21.46 / 27.38 / 47.60         45.04 / 24.76 / 15.07 / 8.95
 *   chaos     3.27 / 18.67 / 26.66 / 51.40         44.89 / 25.47 / 15.11 / 9.02
 *   dice      6.64 / 15.26 / 29.72 / 48.37         44.95 / 27.70 / 15.19 / 8.97
 *   items     3.94 / 21.79 / 31.66 / 42.61         44.83 / 24.79 / 14.69 / 9.07
 *
 * (Before the knobs, the same way: 1v3 classic 44.34 / 24.52 / 10.70 / 4.89, dice 77.58 / 27.70 / 8.78 / 5.69,
 * items 45.86 / 22.03 / 11.33 / 6.52: the two top levels were too strong and 实习生 over the dice far too weak.)
 *
 * Why these sizes. With 12,000 matches one standard error of a 1v3 rate is 0.45 points at 45%, 0.40 at 25%, 0.33 at
 * 15% and 0.26 at 9%: the farthest cell above (classic against 实习生, 0.66 points off) still stands about 5 standard
 * errors inside its window. The narrowest step of the order is the player against three Diff 2 or three Diff 3 bots in
 * items (14.69 and 9.07), 5.6 points apart, about 13.5 standard errors with 12,000 matches a cell; in the ladder it is
 * Diff 1 and Diff 2 in devil (21.46 and 27.38), 5.9 points apart, about 16 standard errors with 36,000 matches.
 *
 * Other seed lists:  node scripts/test_ai_difficulty.mjs --seeds 1,2,3
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runEsbuild } from './platform_support.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

// ---------------- What is run ----------------

/** Three seed lists. The claims must hold on each of them, not on one lucky list. */
const SEED_LISTS = [20261218, 40960001, 97531];

const MODES = ['classic', 'devil', 'chaos', 'dice', 'items'];

/** Ladder matches per mode and seed list: every one of the 24 seat orders 1,500 times. */
const LADDER_PER_MODE = 36_000;
/** 1v3 matches per cell (mode x opponent level) and seed list. */
const BENCH_PER_CELL = 12_000;

/** Two neighbouring win rates must differ by at least this many percentage points... */
const MIN_GAP_POINTS = 1.0;
/** ...and by at least this many standard errors of their difference. */
const MIN_Z = 4;
/** The top level must win at least this many times as often as the bottom level. */
const TOP_OVER_BOTTOM = 1.6;

/** The player's win rate in percent against three bots of Diff 0, 1, 2, 3 (the user's targets, December 30, 2026)... */
const TARGET = [45, 25, 15, 9];
/** ...and how far from it a rate may be, in points. */
const TOLERANCE = [3, 3, 3, 2];
/** The player against three of its own level in dice: seat 0 begins more rounds there by the rules (see above). */
const TARGET_DICE_SAME_LEVEL = 27.5;

// ---------------- Engine ----------------

async function loadEngineModules() {
  const entryTs = `
    export * from './shared/constants.ts';
    export * from './shared/gameEngine.ts';
    export * from './shared/itemAi.ts';
    export * from './shared/rng.ts';
  `;
  const bundledJs = runEsbuild(
    [
      '--bundle',
      '--format=esm',
      '--platform=neutral',
      '--loader:.ts=ts',
      '--resolve-extensions=.ts,.js',
    ],
    {
      cwd: PROJECT_ROOT,
      input: entryTs,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
    },
  );
  const dataUrl = `data:text/javascript;base64,${Buffer.from(bundledJs, 'utf8').toString('base64')}`;
  return import(dataUrl);
}

// ---------------- Seeds ----------------

/** A 32-bit mixer (the murmur3 finaliser). Different inputs give different outputs. */
function mix32(x) {
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

/**
 * The seed of match number `index` of cell `cell` in the seed list `listSeed`. A match depends on
 * nothing but this seed, so it can be replayed alone. No two matches of a cell share a seed.
 */
function matchSeed(listSeed, cell, index) {
  return mix32(mix32(listSeed ^ mix32(cell + 1)) + index);
}

/** All 24 orders of the four levels over the four seats. */
const SEAT_ORDERS = [];
(function build(prefix, rest) {
  if (rest.length === 0) {
    SEAT_ORDERS.push(prefix);
    return;
  }
  rest.forEach((v, i) => build([...prefix, v], [...rest.slice(0, i), ...rest.slice(i + 1)]));
})([], [0, 1, 2, 3]);

// ---------------- One match ----------------

function makeSeeds(difficulties) {
  const chars = ['char_m1', 'char_f1', 'char_m2', 'char_f2'];
  const outfits = ['outfit_m1_1', 'outfit_f1_1', 'outfit_m2_1', 'outfit_f2_1'];
  return difficulties.map((difficulty, idx) => ({
    userId: null,
    name: `Bot_S${idx}_D${difficulty}`,
    bot: true,
    difficulty,
    charId: chars[idx % chars.length],
    outfitId: outfits[idx % outfits.length],
    connected: true,
  }));
}

function playFullMatch(eng, mode, difficulties, matchId, seed) {
  const {
    advanceAfterDiceReveal,
    advanceAfterPhoneResult,
    advanceAfterReveal,
    advanceItemPhase,
    aliveSeats,
    applyCallLiar,
    applyDiceBid,
    applyDiceCall,
    applyPhoneCheck,
    applyPickTarget,
    applyPlayCards,
    applyUseItem,
    createTableState,
    decideAiBreak,
    decideAiItem,
    decideAiPhoneApp,
    decideAiSave,
    decideAiTarget,
    decideAiTurn,
    mulberry32,
    setRng,
  } = eng;

  setRng(mulberry32(seed));
  const where = `${matchId} seed=${seed}`;

  const state = createTableState(matchId, makeSeeds(difficulties), {
    isPrivate: false,
    gameMode: mode,
    startImmediately: true,
  });

  let now = 1_000_000;
  let steps = 0;
  const MAX_STEPS = 1500;

  while (state.phase !== 'ended' && steps < MAX_STEPS) {
    steps += 1;
    now += 1000;

    if (state.phase === 'playing') {
      const seatIdx = state.turnSeat;
      // (in the item mode an AI seat first sees whether to use something, as in a room)
      const move = (state.items ? decideAiItem(state, seatIdx) : null) ?? decideAiTurn(state, seatIdx);
      let res;
      if (move.action === 'call_liar') {
        res = applyCallLiar(state, seatIdx, now);
      } else if (move.action === 'play_cards') {
        res = applyPlayCards(state, seatIdx, move.cardIndices, now, move.stamp);
      } else if (move.action === 'use_item') {
        res = applyUseItem(state, seatIdx, move.use, now);
      } else if (move.action === 'dice_bid') {
        res = applyDiceBid(state, seatIdx, move.quantity, move.face, now);
      } else {
        res = applyDiceCall(state, seatIdx, move.callType, now);
      }
      if (!res.ok) assert.fail(`[${where}] Illegal AI move ${JSON.stringify(move)}: ${res.error}`);
    } else if (state.phase === 'reveal') {
      advanceAfterReveal(state, now);
    } else if (state.phase === 'choose_target') {
      const chooser = state.chooserSeat;
      const target = decideAiTarget(state, chooser);
      const res = applyPickTarget(state, chooser, target, now);
      if (!res.ok) assert.fail(`[${where}] Illegal AI target ${target}: ${res.error}`);
    } else if (state.phase === 'phone_check') {
      const victimIdx = state.punishedSeat;
      const app = decideAiPhoneApp(state.seats[victimIdx]);
      const save = state.items ? decideAiSave(state, victimIdx) : null;
      if (save) {
        const res = applyUseItem(state, victimIdx, save, now);
        if (!res.ok) assert.fail(`[${where}] Illegal AI save ${JSON.stringify(save)}: ${res.error}`);
      } else {
        const res = applyPhoneCheck(state, victimIdx, app, now);
        if (!res.ok) assert.fail(`[${where}] Illegal AI phone check ${app}: ${res.error}`);
      }
    } else if (state.phase === 'phone_result') {
      advanceAfterPhoneResult(state, now);
    } else if (state.phase === 'dice_reveal') {
      advanceAfterDiceReveal(state, now);
    } else if (state.phase === 'item_break') {
      // whoever holds a 厕纸 decides in secret; everybody draws alike, as in a room
      for (const s of state.seats) {
        if (!s.bot || !s.alive) continue;
        const go = decideAiBreak(state, s.seat);
        s.onBreak = go && (s.items?.includes('tissue') ?? false);
      }
      advanceItemPhase(state, now);
    } else if (state.phase === 'item_discard' || state.phase === 'item_shown') {
      advanceItemPhase(state, now);
    } else {
      assert.fail(`[${where}] Unexpected phase ${state.phase}`);
    }
  }

  assert.ok(steps < MAX_STEPS, `[${where}] Match exceeded ${MAX_STEPS} steps`);
  assert.equal(state.phase, 'ended', `[${where}]`);
  assert.notEqual(state.winnerSeat, null, `[${where}]`);
  assert.equal(aliveSeats(state).length, 1, `[${where}]`);
  return state.winnerSeat;
}

// ---------------- Statistics ----------------

function pct(wins, total) {
  return ((wins / total) * 100).toFixed(1) + '%';
}

/**
 * How far the win rate of `higher` stands above the win rate of `lower`: in percentage points,
 * and in standard errors of that difference.
 *  - `sameMatches`: both counts come out of the same n matches, each with one winner (ladder).
 *  - otherwise each count comes out of its own n matches (two 1v3 cells).
 */
function separation(higher, lower, n, sameMatches) {
  const ph = higher / n;
  const pl = lower / n;
  const diff = ph - pl;
  const variance = sameMatches ? (ph + pl - diff * diff) / n : (ph * (1 - ph) + pl * (1 - pl)) / n;
  const se = Math.sqrt(variance);
  return { points: diff * 100, z: se > 0 ? diff / se : diff > 0 ? Infinity : -Infinity };
}

function separates(sep) {
  return sep.points >= MIN_GAP_POINTS && sep.z >= MIN_Z;
}

function describe(sep) {
  return `${sep.points.toFixed(2)} points, ${sep.z.toFixed(1)} standard errors`;
}

// ---------------- One seed list ----------------

function runSeedList(eng, listSeed, failures, narrowest) {
  const tag = `seed list ${listSeed}`;
  const note = (label, sep) => {
    if (!narrowest.sep || sep.z < narrowest.sep.z) Object.assign(narrowest, { label: `${tag}: ${label}`, sep });
  };

  // Part 1: four levels at one table.
  console.log(`\n[${tag}] Ladder, ${LADDER_PER_MODE} matches per mode, Diff 0..3 in all 24 seat orders`);
  console.log('    Mode     | Diff 0 (Intern) | Diff 1 (Regular) | Diff 2 (Senior) | Diff 3 (Director) | Narrowest step            | Holds?');
  console.log('    ---------+-----------------+------------------+-----------------+-------------------+---------------------------+-------');
  MODES.forEach((mode, modeIdx) => {
    const wins = [0, 0, 0, 0];
    for (let i = 0; i < LADDER_PER_MODE; i++) {
      const seatDiffs = SEAT_ORDERS[i % SEAT_ORDERS.length];
      const winnerSeat = playFullMatch(eng, mode, seatDiffs, `ladder_${mode}_${i}`, matchSeed(listSeed, modeIdx, i));
      wins[seatDiffs[winnerSeat]] += 1;
    }

    let ok = true;
    let worst = null;
    for (let d = 0; d < 3; d++) {
      const sep = separation(wins[d + 1], wins[d], LADDER_PER_MODE, true);
      const label = `ladder ${mode}, Diff ${d} < Diff ${d + 1} (${pct(wins[d], LADDER_PER_MODE)} and ${pct(wins[d + 1], LADDER_PER_MODE)})`;
      note(label, sep);
      if (!worst || sep.z < worst.sep.z) worst = { d, sep };
      if (!separates(sep)) {
        ok = false;
        failures.push(`${tag}: ${label} does not hold: ${describe(sep)}`);
      }
    }
    if (wins[3] < wins[0] * TOP_OVER_BOTTOM) {
      ok = false;
      failures.push(`${tag}: ladder ${mode}, Diff 3 wins ${wins[3]} times, less than ${TOP_OVER_BOTTOM} x Diff 0 (${wins[0]})`);
    }

    const cell = (w, width) => `${pct(w, LADDER_PER_MODE).padStart(6)} (${String(w).padStart(5)})`.padEnd(width);
    console.log(
      `    ${mode.padEnd(8)} | ${cell(wins[0], 15)} | ${cell(wins[1], 16)} | ${cell(wins[2], 15)} | ${cell(wins[3], 17)} | ` +
        `${`${worst.d}<${worst.d + 1}: ${worst.sep.points.toFixed(1)} pts, ${worst.sep.z.toFixed(1)} SE`.padEnd(25)} | ${ok ? 'PASS' : 'FAIL'}`,
    );
  });

  // Part 2: a Diff 1 player in seat 0 against three bots of one level.
  console.log(`\n[${tag}] 1v3, ${BENCH_PER_CELL} matches per cell, Seat 0 = Diff 1 player vs 3 bots of Diff d (target +- tolerance; ! = off target)`);
  const heads = [0, 1, 2, 3].map((d) => `vs 3x D${d} ${TARGET[d]}+-${TOLERANCE[d]}`.padEnd(16));
  console.log(`    Mode     | ${heads.join(' | ')} | Narrowest step            | Holds?`);
  console.log('    ---------+------------------+------------------+------------------+------------------+---------------------------+-------');
  MODES.forEach((mode, modeIdx) => {
    const playerWins = [0, 0, 0, 0];
    for (const oppDiff of [0, 1, 2, 3]) {
      const seatDiffs = [1, oppDiff, oppDiff, oppDiff];
      const cellId = 100 + modeIdx * 4 + oppDiff;
      for (let i = 0; i < BENCH_PER_CELL; i++) {
        const winnerSeat = playFullMatch(eng, mode, seatDiffs, `bench_${mode}_d${oppDiff}_${i}`, matchSeed(listSeed, cellId, i));
        if (winnerSeat === 0) playerWins[oppDiff] += 1;
      }
    }

    let ok = true;
    // on target
    const off = [false, false, false, false];
    for (let d = 0; d < 4; d++) {
      const want = mode === 'dice' && d === 1 ? TARGET_DICE_SAME_LEVEL : TARGET[d];
      const rate = (playerWins[d] / BENCH_PER_CELL) * 100;
      if (Math.abs(rate - want) > TOLERANCE[d]) {
        ok = false;
        off[d] = true;
        failures.push(`${tag}: 1v3 ${mode}, vs Diff ${d}: the player wins ${rate.toFixed(2)}%, not within ${TOLERANCE[d]} points of ${want}%`);
      }
    }
    // in order
    let worst = null;
    for (let d = 0; d < 3; d++) {
      const sep = separation(playerWins[d], playerWins[d + 1], BENCH_PER_CELL, false);
      const label = `1v3 ${mode}, vs Diff ${d} > vs Diff ${d + 1} (${pct(playerWins[d], BENCH_PER_CELL)} and ${pct(playerWins[d + 1], BENCH_PER_CELL)})`;
      note(label, sep);
      if (!worst || sep.z < worst.sep.z) worst = { d, sep };
      if (!separates(sep)) {
        ok = false;
        failures.push(`${tag}: ${label} does not hold: ${describe(sep)}`);
      }
    }

    const cell = (d) => `${pct(playerWins[d], BENCH_PER_CELL).padStart(6)} (${String(playerWins[d]).padStart(5)})${off[d] ? ' !' : '  '}`;
    console.log(
      `    ${mode.padEnd(8)} | ${cell(0)} | ${cell(1)} | ${cell(2)} | ${cell(3)} | ` +
        `${`${worst.d}>${worst.d + 1}: ${worst.sep.points.toFixed(1)} pts, ${worst.sep.z.toFixed(1)} SE`.padEnd(25)} | ${ok ? 'PASS' : 'FAIL'}`,
    );
  });
}

// ---------------- Main ----------------

function seedListsFromArgs() {
  const idx = process.argv.indexOf('--seeds');
  if (idx < 0) return SEED_LISTS;
  const seeds = String(process.argv[idx + 1] ?? '')
    .split(',')
    .map((s) => Number(s.trim()));
  if (seeds.length === 0 || seeds.some((s) => !Number.isInteger(s) || s < 0 || s > 0xffffffff)) {
    throw new Error('--seeds takes whole numbers from 0 to 4294967295, separated by commas');
  }
  return seeds;
}

async function main() {
  const t0 = performance.now();
  const seedLists = seedListsFromArgs();
  const perList = MODES.length * LADDER_PER_MODE + MODES.length * 4 * BENCH_PER_CELL;
  const totalMatches = perList * seedLists.length;

  console.log('================================================================================');
  console.log('Overtime Liars (凌晨甩锅局) — AI Difficulty Test');
  console.log(`${seedLists.length} seed lists [${seedLists.join(', ')}], ${perList.toLocaleString('en-US')} seeded matches each`);
  console.log(`A step holds when the two rates differ by >= ${MIN_GAP_POINTS} points and >= ${MIN_Z} standard errors (SE)`);
  console.log(`1v3 targets: ${TARGET.map((t, d) => `vs Diff ${d} ${t}% +- ${TOLERANCE[d]}`).join(', ')} (dice vs Diff 1: ${TARGET_DICE_SAME_LEVEL}%)`);
  console.log('================================================================================');

  const eng = await loadEngineModules();
  const failures = [];
  const narrowest = { label: '', sep: null };
  for (const listSeed of seedLists) runSeedList(eng, listSeed, failures, narrowest);

  const elapsedSec = ((performance.now() - t0) / 1000).toFixed(1);
  console.log('\n================================================================================');
  console.log(`Narrowest step of the run: ${narrowest.label}: ${describe(narrowest.sep)}`);
  if (failures.length > 0) {
    console.error('DIFFICULTY FAILURES DETECTED:');
    for (const f of failures) console.error('  - ' + f);
    console.log('================================================================================');
    process.exit(1);
  }

  console.log(
    `ALL ${totalMatches.toLocaleString('en-US')} MATCHES: EVERY 1v3 CELL ON TARGET, EVERY LADDER AND 1v3 STEP HOLDS ON ALL ${seedLists.length} SEED LISTS in ${elapsedSec} s`,
  );
  console.log('================================================================================');
}

main().catch((err) => {
  console.error('\n[BENCHMARK ERROR]', err);
  process.exit(1);
});
