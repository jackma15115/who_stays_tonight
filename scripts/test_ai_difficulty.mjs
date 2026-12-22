#!/usr/bin/env node
/**
 * Overtime Liars (凌晨甩锅局) — AI Difficulty Ladder Test (seeded, 1,008,000 matches)
 *
 * What it claims, in every mode (classic, devil, chaos, dice) and on each of three seed lists:
 *  1. Ladder: four bots of Difficulty 0, 1, 2, 3 at one table. The win rate rises with the level:
 *       WinRate(Diff 0) < WinRate(Diff 1) < WinRate(Diff 2) < WinRate(Diff 3)
 *     and Diff 3 wins at least 1.6 times as often as Diff 0.
 *  2. 1v3: Seat 0 is a Difficulty 1 bot (an average human player) against three bots of
 *     Difficulty d. The player's win rate falls as d rises:
 *       PlayerWinRate(vs Diff 0) > PlayerWinRate(vs Diff 1) > PlayerWinRate(vs Diff 2) > PlayerWinRate(vs Diff 3)
 *
 * "<" and ">" mean more than the order of two counts. Two neighbouring rates must differ by at
 * least MIN_GAP_POINTS percentage points and by at least MIN_Z standard errors, so the order is
 * a property of the AI and not of the sample.
 *
 * Same code, same result: every match has its own seed, taken from a fixed seed list (SEED_LISTS)
 * by matchSeed(). The deal, the dice and every AI decision of that match come from that seed.
 * In the ladder the four levels go through all 24 seat orders in turn, which cancels seat order.
 *
 * Sizes: 36,000 ladder matches per mode and 12,000 matches per 1v3 cell, per seed list. That is
 * 336,000 matches per list and 1,008,000 in all, about 40 seconds.
 *
 * Why these sizes. Win rates in percent, measured with 120,000 matches per mode and per cell
 * (seed list 777001, December 2026):
 *
 *            ladder: Diff 0 / 1 / 2 / 3            1v3: vs Diff 0 / 1 / 2 / 3
 *   classic   3.23 / 18.62 / 30.94 / 47.21         44.48 / 24.67 / 10.68 / 4.81
 *   devil     2.47 / 18.80 / 22.02 / 56.71         47.99 / 24.69 / 13.22 / 5.13
 *   chaos     4.64 / 15.72 / 26.41 / 53.23         40.78 / 24.40 / 11.06 / 6.59
 *   dice      1.95 / 10.89 / 37.37 / 49.78         77.65 / 27.82 /  8.80 / 5.63
 *
 * Every neighbouring pair separates. The two narrowest are 3.2 points apart: Diff 1 and Diff 2
 * in the devil ladder (18.80 and 22.02), and the player against three Diff 2 or three Diff 3 bots
 * in dice (8.80 and 5.63). With the sizes above one standard error of those two gaps is 0.34 and
 * 0.33 points, so they stand at about 9.5 standard errors: 5.5 above MIN_Z, and 6.5 standard
 * errors above MIN_GAP_POINTS. (With the 100 matches per cell this test used before, one standard
 * error of the dice gap was 3.7 points, more than the gap itself.)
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

const MODES = ['classic', 'devil', 'chaos', 'dice'];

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

// ---------------- Engine ----------------

async function loadEngineModules() {
  const entryTs = `
    export * from './shared/constants.ts';
    export * from './shared/gameEngine.ts';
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
    aliveSeats,
    applyCallLiar,
    applyDiceBid,
    applyDiceCall,
    applyPhoneCheck,
    applyPickTarget,
    applyPlayCards,
    createTableState,
    decideAiPhoneApp,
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
  const MAX_STEPS = 500;

  while (state.phase !== 'ended' && steps < MAX_STEPS) {
    steps += 1;
    now += 1000;

    if (state.phase === 'playing') {
      const seatIdx = state.turnSeat;
      const move = decideAiTurn(state, seatIdx);
      let res;
      if (move.action === 'call_liar') {
        res = applyCallLiar(state, seatIdx, now);
      } else if (move.action === 'play_cards') {
        res = applyPlayCards(state, seatIdx, move.cardIndices, now);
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
      const res = applyPhoneCheck(state, victimIdx, app, now);
      if (!res.ok) assert.fail(`[${where}] Illegal AI phone check ${app}: ${res.error}`);
    } else if (state.phase === 'phone_result') {
      advanceAfterPhoneResult(state, now);
    } else if (state.phase === 'dice_reveal') {
      advanceAfterDiceReveal(state, now);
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
  console.log(`\n[${tag}] 1v3, ${BENCH_PER_CELL} matches per cell, Seat 0 = Diff 1 player vs 3 bots of Diff d`);
  console.log('    Mode     | vs 3x Diff 0   | vs 3x Diff 1   | vs 3x Diff 2   | vs 3x Diff 3   | Narrowest step            | Holds?');
  console.log('    ---------+----------------+----------------+----------------+----------------+---------------------------+-------');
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

    const cell = (w) => `${pct(w, BENCH_PER_CELL).padStart(6)} (${String(w).padStart(5)})`;
    console.log(
      `    ${mode.padEnd(8)} | ${cell(playerWins[0])} | ${cell(playerWins[1])} | ${cell(playerWins[2])} | ${cell(playerWins[3])} | ` +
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
  console.log('Overtime Liars (凌晨甩锅局) — AI Difficulty Ladder Test');
  console.log(`${seedLists.length} seed lists [${seedLists.join(', ')}], ${perList.toLocaleString('en-US')} seeded matches each`);
  console.log(`A step holds when the two rates differ by >= ${MIN_GAP_POINTS} points and >= ${MIN_Z} standard errors (SE)`);
  console.log('================================================================================');

  const eng = await loadEngineModules();
  const failures = [];
  const narrowest = { label: '', sep: null };
  for (const listSeed of seedLists) runSeedList(eng, listSeed, failures, narrowest);

  const elapsedSec = ((performance.now() - t0) / 1000).toFixed(1);
  console.log('\n================================================================================');
  console.log(`Narrowest step of the run: ${narrowest.label}: ${describe(narrowest.sep)}`);
  if (failures.length > 0) {
    console.error('LADDER FAILURES DETECTED:');
    for (const f of failures) console.error('  - ' + f);
    console.log('================================================================================');
    process.exit(1);
  }

  console.log(
    `ALL ${totalMatches.toLocaleString('en-US')} MATCHES: EVERY LADDER AND 1v3 STEP HOLDS ON ALL ${seedLists.length} SEED LISTS in ${elapsedSec} s`,
  );
  console.log('================================================================================');
}

main().catch((err) => {
  console.error('\n[BENCHMARK ERROR]', err);
  process.exit(1);
});
