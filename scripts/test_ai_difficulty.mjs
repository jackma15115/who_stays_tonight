#!/usr/bin/env node
/**
 * Overtime Liars (凌晨甩锅局) — AI Difficulty Calibration & 5,600-Match Ladder Benchmark
 *
 * Runs:
 *  1. 4,000 Mixed-Difficulty Ladder Matches (1,000 per mode: classic, devil, chaos, dice)
 *     - Seats [Difficulty 0, Difficulty 1, Difficulty 2, Difficulty 3] in randomly shuffled
 *       seat positions 0..3 each match to cancel all turn-order bias.
 *     - Asserts strict monotonicity in EVERY mode:
 *       WinRate(Diff 0) < WinRate(Diff 1) < WinRate(Diff 2) < WinRate(Diff 3)
 *       and WinRate(Diff 3) substantially outperforms WinRate(Diff 0).
 *  2. 1,600 1v3 Benchmark Matches (100 matches × 4 modes × 4 opponent difficulties 0..3)
 *     - Seat 0 fixed at Difficulty 1 (representing an average human player) vs 3 bots of
 *       Difficulty d (d = 0, 1, 2, 3).
 *     - Asserts strict monotonic drop in player win rate in EVERY mode:
 *       PlayerWinRate(vs Diff 0) > PlayerWinRate(vs Diff 1) > PlayerWinRate(vs Diff 2) > PlayerWinRate(vs Diff 3)
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

function findEsbuild() {
  const candidates = [
    path.join(PROJECT_ROOT, 'node_modules', '.bin', 'esbuild'),
    '/app/node_modules/.bin/esbuild',
    '/opt/react-compiler/node_modules/.bin/esbuild',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  try {
    return execFileSync('which', ['esbuild'], { encoding: 'utf8' }).trim() || null;
  } catch {
    return null;
  }
}

async function loadEngineModules() {
  const entryTs = `
    export * from './shared/constants.ts';
    export * from './shared/gameEngine.ts';
  `;
  const esbuildBin = findEsbuild();
  if (!esbuildBin) {
    throw new Error('esbuild binary not found');
  }
  const bundledJs = execFileSync(
    esbuildBin,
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

function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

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

function playFullMatch(eng, mode, difficulties, matchId) {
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
  } = eng;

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
      assert.equal(res.ok, true, `[${matchId}] Illegal AI move ${JSON.stringify(move)}: ${res.error}`);
    } else if (state.phase === 'reveal') {
      advanceAfterReveal(state, now);
    } else if (state.phase === 'choose_target') {
      const chooser = state.chooserSeat;
      const target = decideAiTarget(state, chooser);
      const res = applyPickTarget(state, chooser, target, now);
      assert.equal(res.ok, true, `[${matchId}] Illegal AI target ${target}: ${res.error}`);
    } else if (state.phase === 'phone_check') {
      const victimIdx = state.punishedSeat;
      const app = decideAiPhoneApp(state.seats[victimIdx]);
      const res = applyPhoneCheck(state, victimIdx, app, now);
      assert.equal(res.ok, true, `[${matchId}] Illegal AI phone check ${app}: ${res.error}`);
    } else if (state.phase === 'phone_result') {
      advanceAfterPhoneResult(state, now);
    } else if (state.phase === 'dice_reveal') {
      advanceAfterDiceReveal(state, now);
    } else {
      assert.fail(`[${matchId}] Unexpected phase ${state.phase}`);
    }
  }

  assert.ok(steps < MAX_STEPS, `[${matchId}] Match exceeded ${MAX_STEPS} steps`);
  assert.equal(state.phase, 'ended');
  assert.notEqual(state.winnerSeat, null);
  assert.equal(aliveSeats(state).length, 1);
  return state.winnerSeat;
}

function pct(wins, total) {
  return ((wins / total) * 100).toFixed(1) + '%';
}

async function main() {
  const t0 = performance.now();
  console.log('================================================================================');
  console.log('Overtime Liars (凌晨甩锅局) — AI Difficulty Calibration & 5,600-Match Benchmark');
  console.log('================================================================================');

  const eng = await loadEngineModules();
  const modes = ['classic', 'devil', 'chaos', 'dice'];

  // -------------------------------------------------------------------------
  // Part 1: 4,000 Mixed-Difficulty 4-Way Ladder Matches (1,000 per mode)
  // -------------------------------------------------------------------------
  const LADDER_PER_MODE = 1000;
  const ladderResults = {};

  console.log(`\n[1] 4,000 Mixed-Difficulty Ladder Matches (${LADDER_PER_MODE}/mode, shuffled seats [0, 1, 2, 3])`);
  console.log('    Mode     | Diff 0 (Intern) | Diff 1 (Regular) | Diff 2 (Senior) | Diff 3 (Director) | Monotonic?');
  console.log('    ---------+-----------------+------------------+-----------------+-------------------+-----------');

  const ladderFailures = [];
  for (const mode of modes) {
    const winsByDiff = [0, 0, 0, 0];
    for (let i = 0; i < LADDER_PER_MODE; i++) {
      const seatDiffs = shuffleArray([0, 1, 2, 3]);
      const winnerSeat = playFullMatch(eng, mode, seatDiffs, `ladder_${mode}_${i}`);
      const winningDiff = seatDiffs[winnerSeat];
      winsByDiff[winningDiff] += 1;
    }
    ladderResults[mode] = winsByDiff;

    const monotonic =
      winsByDiff[0] < winsByDiff[1] &&
      winsByDiff[1] < winsByDiff[2] &&
      winsByDiff[2] < winsByDiff[3] &&
      winsByDiff[3] >= winsByDiff[0] * 1.6;

    if (!monotonic) {
      ladderFailures.push(
        `Ladder [${mode}] failed strict monotonicity: [${winsByDiff.map((w) => pct(w, LADDER_PER_MODE)).join(' < ')}]`,
      );
    }

    console.log(
      `    ${mode.padEnd(8)} | ${pct(winsByDiff[0], LADDER_PER_MODE).padStart(7)} (${String(winsByDiff[0]).padStart(3)})   | ${pct(winsByDiff[1], LADDER_PER_MODE).padStart(7)} (${String(winsByDiff[1]).padStart(3)})    | ${pct(winsByDiff[2], LADDER_PER_MODE).padStart(7)} (${String(winsByDiff[2]).padStart(3)})   | ${pct(winsByDiff[3], LADDER_PER_MODE).padStart(8)} (${String(winsByDiff[3]).padStart(3)})    | ${monotonic ? 'PASS' : 'FAIL'}`,
    );
  }

  // -------------------------------------------------------------------------
  // Part 2: 1,600 1v3 Benchmark Matches (100 matches × 4 modes × 4 opp diffs)
  //         Seat 0 = Diff 1 ("Average Human") vs Seats 1..3 = Diff d (0..3)
  // -------------------------------------------------------------------------
  const BENCH_PER_CELL = 100;
  const benchResults = {};

  console.log(
    `\n[2] 1,600 1v3 Benchmark Matches (${BENCH_PER_CELL}/cell, Seat 0 = Diff 1 Player vs 3 Bots of Diff d)`,
  );
  console.log('    Mode     | vs 3x Diff 0 | vs 3x Diff 1 | vs 3x Diff 2 | vs 3x Diff 3 | Monotonic?');
  console.log('    ---------+--------------+--------------+--------------+--------------+-----------');

  const benchFailures = [];
  for (const mode of modes) {
    const playerWinsVs = [0, 0, 0, 0];
    for (const oppDiff of [0, 1, 2, 3]) {
      const seatDiffs = [1, oppDiff, oppDiff, oppDiff];
      for (let i = 0; i < BENCH_PER_CELL; i++) {
        const winnerSeat = playFullMatch(eng, mode, seatDiffs, `bench_${mode}_d${oppDiff}_${i}`);
        if (winnerSeat === 0) playerWinsVs[oppDiff] += 1;
      }
    }
    benchResults[mode] = playerWinsVs;

    const monotonic =
      playerWinsVs[0] > playerWinsVs[1] &&
      playerWinsVs[1] > playerWinsVs[2] &&
      playerWinsVs[2] > playerWinsVs[3];

    if (!monotonic) {
      benchFailures.push(
        `1v3 Benchmark [${mode}] failed strict monotonicity: [${playerWinsVs.map((w) => pct(w, BENCH_PER_CELL)).join(' > ')}]`,
      );
    }

    console.log(
      `    ${mode.padEnd(8)} | ${pct(playerWinsVs[0], BENCH_PER_CELL).padStart(7)} (${String(playerWinsVs[0]).padStart(2)}) | ${pct(playerWinsVs[1], BENCH_PER_CELL).padStart(7)} (${String(playerWinsVs[1]).padStart(2)}) | ${pct(playerWinsVs[2], BENCH_PER_CELL).padStart(7)} (${String(playerWinsVs[2]).padStart(2)}) | ${pct(playerWinsVs[3], BENCH_PER_CELL).padStart(7)} (${String(playerWinsVs[3]).padStart(2)}) | ${monotonic ? 'PASS' : 'FAIL'}`,
    );
  }

  const allFailures = [...ladderFailures, ...benchFailures];
  const elapsedMs = (performance.now() - t0).toFixed(1);

  console.log('\n================================================================================');
  if (allFailures.length > 0) {
    console.error('BENCHMARK FAILURES DETECTED:');
    for (const f of allFailures) console.error('  - ' + f);
    console.log('================================================================================');
    process.exit(1);
  }

  console.log(`ALL 5,600 MATCHES (4,000 LADDER + 1,600 1v3) PASSED STRICT MONOTONICITY in ${elapsedMs} ms`);
  console.log('================================================================================');
}

main().catch((err) => {
  console.error('\n[BENCHMARK ERROR]', err);
  process.exit(1);
});
