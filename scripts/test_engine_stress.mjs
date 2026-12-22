#!/usr/bin/env node
/**
 * Overtime Liars (凌晨甩锅局) — 400-Match Game Engine Fuzz & Stress Suite
 *
 * 1. Compiles & loads the live TypeScript engine (`shared/gameEngine.ts` + `shared/constants.ts`)
 *    in-memory via esbuild (or TypeScript compiler if installed), leaving zero build artifacts.
 * 2. Runs deterministic unit assertions covering:
 *    - DEVIL solo-card rule & mass phone-check punishQueue draining (multi-bomb safe)
 *    - CHAOS 12-card deck, 1-card max/turn, MASTER target choice, CHAOS all-player punishQueue
 *      including simultaneous final-2 P0 bomb wipeout deterministic winner guarantee
 *    - DICE 5 dice/player, wildcard 1s counting, isBidHigher monotonicity, liar vs spot_on,
 *      and 2-energyDrinks elimination
 *    - Single remaining card-holder forced challenge hand-off & self-accusation rejection
 * 3. Simulates 400 full 4-player AI matches (100 classic, 100 devil, 100 chaos, 100 dice)
 *    across AI difficulties 0..3, asserting < 500 steps, phase === 'ended', winnerSeat !== null,
 *    and exactly 1 alive survivor.
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runEsbuild } from './platform_support.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

async function loadEngineModules() {
  const entryTs = `
    export * from './shared/constants.ts';
    export * from './shared/gameEngine.ts';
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

function makeSeeds(difficulties = [0, 1, 2, 3]) {
  const chars = ['char_m1', 'char_f1', 'char_m2', 'char_f2'];
  const outfits = ['outfit_m1_1', 'outfit_f1_1', 'outfit_m2_1', 'outfit_f2_1'];
  return difficulties.map((difficulty, idx) => ({
    userId: null,
    name: `Bot_${idx}_Lv${difficulty + 1}`,
    bot: true,
    difficulty,
    charId: chars[idx % chars.length],
    outfitId: outfits[idx % outfits.length],
    connected: true,
  }));
}

// ---------------------------------------------------------------------------
// Deterministic Unit Assertions
// ---------------------------------------------------------------------------

function runDeterministicUnitTests(eng) {
  const {
    CHAOS_HAND_SIZE,
    DICE_COUNT,
    DICE_MAX_DRINKS,
    HAND_SIZE,
    WORK_APPS,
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
    decideAiTarget,
    isActorTimedOut,
    isBidHigher,
  } = eng;

  let passed = 0;

  // 1. DEVIL solo-card rule + mass phone-check punishQueue draining (all 3 victims hit P0 bombs)
  {
    const now = 1_000_000;
    const st = createTableState('unit_devil', makeSeeds([2, 2, 2, 2]), {
      isPrivate: false,
      gameMode: 'devil',
      startImmediately: true,
    });

    const allCards = st.seats.flatMap((s) => s.hand);
    assert.equal(allCards.length, 4 * HAND_SIZE, 'Devil mode should deal 20 cards across 4 players');
    assert.equal(allCards.filter((c) => c === 'DEVIL').length, 1, 'Devil deck must have exactly 1 DEVIL card');
    assert.equal(allCards.filter((c) => c === 'JOKER').length, 1, 'Devil deck must have exactly 1 JOKER card');

    st.turnSeat = 0;
    st.seats[0].hand = ['DEVIL', 'PRD', 'DDL', 'REPORT', 'PRD'];
    st.seats[0].handCount = 5;

    // Playing DEVIL with another card must fail
    const badRes = applyPlayCards(st, 0, [0, 1], now);
    assert.equal(badRes.ok, false, 'DEVIL card must not be playable with other cards');
    assert.equal(st.seats[0].hand.length, 5, 'Failed DEVIL play must not mutate hand');

    // Playing DEVIL solo must succeed
    const okRes = applyPlayCards(st, 0, [0], now);
    assert.equal(okRes.ok, true, 'DEVIL card played solo must succeed');
    assert.equal(st.turnSeat, 1);

    // Seat 1 calls Liar on Seat 0's DEVIL card -> seats 1, 2, 3 all enter punishQueue
    const callRes = applyCallLiar(st, 1, now + 100);
    assert.equal(callRes.ok, true);
    assert.equal(st.phase, 'reveal');
    assert.equal(st.reveal.specialTrigger, 'DEVIL');
    assert.equal(st.reveal.punishedSeats.length, 3);
    assert.ok(!st.reveal.punishedSeats.includes(0), 'DEVIL player must not be punished');

    // Force all 3 victims to hit their P0 bombApp sequentially -> queue drains without deadlock, seat 0 wins
    advanceAfterReveal(st, now + 3000);
    let checks = 0;
    while (st.phase === 'phone_check') {
      const victim = st.punishedSeat;
      assert.notEqual(victim, null);
      assert.notEqual(victim, 0);
      const bombApp = st.seats[victim].bombApp;
      const pcRes = applyPhoneCheck(st, victim, bombApp, now + 4000 + checks * 100);
      assert.equal(pcRes.ok, true);
      assert.equal(st.phoneResult.hitBomb, true);
      checks += 1;
      advanceAfterPhoneResult(st, now + 8000 + checks * 100);
    }
    assert.equal(checks, 3, 'All 3 victims in DEVIL punishQueue should check phones');
    assert.equal(st.phase, 'ended');
    assert.equal(st.winnerSeat, 0, 'DEVIL player (seat 0) should win when all 3 victims hit P0 bombs');
    assert.equal(aliveSeats(st).length, 1);
    passed += 1;
  }

  // 2. CHAOS 12-card deck, 1-card max/turn, MASTER target choice, lie-accuser target choice
  {
    const now = 2_000_000;
    const st = createTableState('unit_chaos_master', makeSeeds([1, 2, 3, 0]), {
      isPrivate: false,
      gameMode: 'chaos',
      startImmediately: true,
    });

    const allCards = st.seats.flatMap((s) => s.hand);
    assert.equal(allCards.length, 4 * CHAOS_HAND_SIZE, 'Chaos mode must deal 12 cards (3 per player)');
    assert.equal(allCards.filter((c) => c === 'PRD').length, 5);
    assert.equal(allCards.filter((c) => c === 'DDL').length, 5);
    assert.equal(allCards.filter((c) => c === 'MASTER').length, 1);
    assert.equal(allCards.filter((c) => c === 'CHAOS').length, 1);
    assert.ok(['PRD', 'DDL'].includes(st.targetCard), 'Chaos targetCard must be PRD or DDL');

    st.turnSeat = 0;
    st.seats[0].hand = ['MASTER', 'PRD', 'DDL'];
    st.seats[0].handCount = 3;

    // Playing >1 card in chaos mode must fail
    const multiRes = applyPlayCards(st, 0, [0, 1], now);
    assert.equal(multiRes.ok, false, 'Chaos mode must reject >1 card play');

    // Play MASTER solo, Seat 1 calls Liar -> Seat 0 gets choose_target
    assert.equal(applyPlayCards(st, 0, [0], now).ok, true);
    assert.equal(applyCallLiar(st, 1, now + 100).ok, true);
    assert.equal(st.reveal.specialTrigger, 'MASTER');
    assert.equal(st.chooserSeat, 0);

    advanceAfterReveal(st, now + 3000);
    assert.equal(st.phase, 'choose_target');
    // Self-target must be rejected
    assert.equal(applyPickTarget(st, 0, 0, now + 3100).ok, false);
    // Picking alive coworker seat 2 must transition to phone_check for seat 2
    assert.equal(applyPickTarget(st, 0, 2, now + 3200).ok, true);
    assert.equal(st.phase, 'phone_check');
    assert.equal(st.punishedSeat, 2);
    passed += 1;
  }

  // 3. CHAOS all-player punishQueue: final 2 alive players BOTH hit P0 bombs in same CHAOS queue
  {
    const now = 3_000_000;
    const st = createTableState('unit_chaos_final2', makeSeeds([3, 3, 3, 3]), {
      isPrivate: false,
      gameMode: 'chaos',
      startImmediately: true,
    });

    // Eliminate seats 0 and 2 so only seats 1 and 3 remain alive
    st.seats[0].alive = false;
    st.seats[0].hand = [];
    st.seats[0].handCount = 0;
    st.seats[2].alive = false;
    st.seats[2].hand = [];
    st.seats[2].handCount = 0;

    st.turnSeat = 1;
    st.seats[1].hand = ['CHAOS', 'PRD'];
    st.seats[1].handCount = 2;
    st.seats[3].hand = ['PRD', 'DDL'];
    st.seats[3].handCount = 2;

    assert.equal(applyPlayCards(st, 1, [0], now).ok, true);
    assert.equal(st.turnSeat, 3);
    assert.equal(applyCallLiar(st, 3, now + 100).ok, true);
    assert.equal(st.reveal.specialTrigger, 'CHAOS');
    assert.equal(st.reveal.punishedSeats.length, 2, 'Both final alive players must be in CHAOS punishQueue');

    advanceAfterReveal(st, now + 3000);
    let chaosChecks = 0;
    while (st.phase === 'phone_check') {
      const victim = st.punishedSeat;
      assert.notEqual(victim, null);
      const bomb = st.seats[victim].bombApp;
      const r = applyPhoneCheck(st, victim, bomb, now + 3500 + chaosChecks * 100);
      assert.equal(r.ok, true);
      chaosChecks += 1;
      advanceAfterPhoneResult(st, now + 7000 + chaosChecks * 100);
    }

    assert.equal(
      chaosChecks,
      2,
      'CHAOS all-player punishQueue must check BOTH final alive players before ending',
    );
    assert.equal(st.phase, 'ended', 'Match must terminate when final 2 players both hit bombs in CHAOS');
    assert.notEqual(st.winnerSeat, null, 'Deterministic winnerSeat must be crowned (not null)');
    assert.equal(st.winnerSeat, 1, 'CHAOS player (seat 1) is deterministically crowned on simultaneous final-2 wipeout');
    assert.equal(
      aliveSeats(st).length,
      1,
      'Exactly 1 survivor must remain alive when deterministic winner is crowned (not 0 alive)',
    );
    assert.equal(st.seats[st.winnerSeat].alive, true);
    passed += 1;
  }

  // 4. Single remaining card-holder hand-off (forced challenge by next alive coworker, no self-accusation)
  {
    const now = 3_500_000;
    const st = createTableState('unit_last_holder', makeSeeds([2, 2, 2, 2]), {
      isPrivate: false,
      gameMode: 'classic',
      startImmediately: true,
    });

    // Seats 0, 1, 2 already emptied their hands; Seat 3 has 3 cards left
    st.seats[0].hand = [];
    st.seats[0].handCount = 0;
    st.seats[1].hand = [];
    st.seats[1].handCount = 0;
    st.seats[2].hand = [];
    st.seats[2].handCount = 0;
    st.seats[3].hand = ['PRD', 'DDL', 'REPORT'];
    st.seats[3].handCount = 3;
    st.lastPlay = { seat: 2, cards: ['PRD'] };
    st.turnSeat = 3;

    // Explicit self-accusation check when lastPlay.seat === accuserSeat
    st.lastPlay = { seat: 3, cards: ['PRD'] };
    assert.equal(applyCallLiar(st, 3, now).ok, false, 'Self-accusation must be rejected');

    // Seat 3 plays 1 card while still holding 2 cards and all other seats have 0 cards -> auto-challenged by seat 0
    st.lastPlay = { seat: 2, cards: ['PRD'] };
    const playRes = applyPlayCards(st, 3, [0], now);
    assert.equal(playRes.ok, true);
    assert.equal(st.phase, 'reveal', 'Playing when no other seat holds cards must trigger forced challenge');
    assert.equal(st.reveal.accuserSeat, 0);
    assert.equal(st.reveal.targetSeat, 3);
    passed += 1;
  }

  // 5. Liar's Dice: 5 dice/player, wildcard 1s, isBidHigher monotonicity, liar vs spot_on, 2-drink elimination
  {
    const now = 4_000_000;
    const st = createTableState('unit_dice', makeSeeds([0, 1, 2, 3]), {
      isPrivate: false,
      gameMode: 'dice',
      startImmediately: true,
    });

    for (const s of st.seats) {
      assert.equal(s.dice.length, DICE_COUNT, 'Each player in dice mode must have 5 dice');
      assert.ok(s.dice.every((d) => d >= 1 && d <= 6), 'All dice faces must be 1..6');
    }

    // Monotonicity checks
    assert.equal(isBidHigher(0, 3, null), false);
    assert.equal(isBidHigher(2, 0, null), false);
    assert.equal(isBidHigher(2, 7, null), false);
    assert.equal(isBidHigher(2, 3, null), true);
    assert.equal(isBidHigher(2, 3, { seat: 0, quantity: 2, face: 3 }), false);
    assert.equal(isBidHigher(2, 2, { seat: 0, quantity: 2, face: 3 }), false);
    assert.equal(isBidHigher(2, 4, { seat: 0, quantity: 2, face: 3 }), true);
    assert.equal(isBidHigher(3, 1, { seat: 0, quantity: 2, face: 6 }), true);

    // Deterministic dice setup:
    // Total 4s (including wildcard 1s) = 5; Total pure 1s = 3
    st.seats[0].dice = [1, 1, 4, 2, 3];
    st.seats[1].dice = [4, 5, 6, 2, 3];
    st.seats[2].dice = [1, 2, 2, 5, 6];
    st.seats[3].dice = [2, 3, 5, 6, 6];
    st.turnSeat = 0;

    // Bid above totalDice (21 > 20) rejected
    assert.equal(applyDiceBid(st, 0, 21, 4, now).ok, false);
    // Seat 0 bids five 4s (exact match = 5!)
    assert.equal(applyDiceBid(st, 0, 5, 4, now).ok, true);
    assert.equal(st.turnSeat, 1);

    // Pre-load seats 0, 2, 3 with 1 energyDrink so a successful Spot On by Seat 1 eliminates all 3!
    st.seats[0].energyDrinks = DICE_MAX_DRINKS - 1;
    st.seats[2].energyDrinks = DICE_MAX_DRINKS - 1;
    st.seats[3].energyDrinks = DICE_MAX_DRINKS - 1;

    const spotRes = applyDiceCall(st, 1, 'spot_on', now + 100);
    assert.equal(spotRes.ok, true);
    assert.equal(st.phase, 'dice_reveal');
    assert.equal(st.diceReveal.actualCount, 5, 'Wildcard 1s must count toward face 4');
    assert.deepEqual(st.diceReveal.punishedSeats.sort(), [0, 2, 3]);
    assert.equal(st.seats[0].alive, false);
    assert.equal(st.seats[2].alive, false);
    assert.equal(st.seats[3].alive, false);
    assert.equal(st.seats[1].alive, true);

    advanceAfterDiceReveal(st, now + 4000);
    assert.equal(st.phase, 'ended');
    assert.equal(st.winnerSeat, 1);

    // Also verify face=1 bid does NOT double-count 1s + liar call logic
    const st2 = createTableState('unit_dice_ones', makeSeeds([1, 1, 1, 1]), {
      isPrivate: false,
      gameMode: 'dice',
      startImmediately: true,
    });
    st2.seats[0].dice = [1, 1, 4, 2, 3];
    st2.seats[1].dice = [4, 5, 6, 2, 3];
    st2.seats[2].dice = [1, 2, 2, 5, 6];
    st2.seats[3].dice = [2, 3, 5, 6, 6];
    st2.turnSeat = 0;
    assert.equal(applyDiceBid(st2, 0, 4, 1, now).ok, true); // Overbid: actual 1s = 3
    assert.equal(applyDiceCall(st2, 1, 'liar', now + 100).ok, true);
    assert.equal(st2.diceReveal.actualCount, 3, 'Face=1 bid must count only pure 1s without double counting');
    assert.deepEqual(st2.diceReveal.punishedSeats, [0], 'Overbidding bidder must drink on liar call');
    assert.equal(st2.seats[0].energyDrinks, 1);
    assert.equal(WORK_APPS.length, 7);
    passed += 1;
  }

  // A wrong spot-on: only the caller drinks, is out at their last can, and the match goes on without them
  {
    const now = 4_000_000;
    const st = createTableState('unit_dice_wrong_spot_on', makeSeeds([1, 1, 1, 1]), { isPrivate: false, gameMode: 'dice', startImmediately: true });
    const roll = () => {
      st.seats[0].dice = [1, 1, 4, 2, 3];
      st.seats[1].dice = [4, 5, 6, 2, 3];
      st.seats[2].dice = [1, 2, 2, 5, 6];
      st.seats[3].dice = [2, 3, 5, 6, 6];
    };
    // (five 4s lie there: one too few said, then one too many)
    for (const [i, said] of [4, 6].entries()) {
      roll();
      st.turnSeat = 0;
      const at = now + i * 60_000;
      const round = st.round;
      assert.equal(applyDiceBid(st, 0, said, 4, at).ok, true);
      assert.equal(applyDiceCall(st, 1, 'spot_on', at + 100).ok, true);
      assert.equal(st.diceReveal.actualCount, 5);
      assert.deepEqual(st.diceReveal.punishedSeats, [1], 'A wrong spot-on must cost the caller, and nobody else');
      assert.deepEqual(st.seats.map((s) => s.energyDrinks), [0, i + 1, 0, 0]);
      assert.equal(st.seats[1].alive, i + 1 < DICE_MAX_DRINKS);
      advanceAfterDiceReveal(st, st.deadlineMs);
      assert.equal(st.phase, 'playing', 'The match must go on after a wrong spot-on');
      assert.equal(st.round, round + 1);
      assert.equal(st.currentBid, null);
      assert.ok(st.seats[st.turnSeat].alive, 'The next round must begin with somebody who is still in');
    }
    assert.equal(st.seats[1].dice.length, 0, 'Whoever is out has no dice');
    passed += 1;
  }

  // The time to choose a target runs out on a person: after the grace somebody else is chosen for them, and that one checks
  {
    const now = 5_000_000;
    const seeds = makeSeeds([1, 1, 1, 1]);
    Object.assign(seeds[0], { bot: false, userId: 'u_slow' });
    const st = createTableState('unit_chaos_slow_chooser', seeds, { isPrivate: false, gameMode: 'chaos', startImmediately: true });
    st.turnSeat = 0;
    st.seats[0].bot = false;
    st.seats[0].connected = true;
    st.seats[0].hand = ['MASTER', 'PRD', 'DDL'];
    st.seats[0].handCount = 3;
    assert.equal(applyPlayCards(st, 0, [0], now).ok, true);
    assert.equal(applyCallLiar(st, 1, now + 100).ok, true);
    advanceAfterReveal(st, st.deadlineMs);
    assert.equal(st.phase, 'choose_target');
    assert.equal(st.chooserSeat, 0);
    assert.equal(isActorTimedOut(st, st.seats[0], st.deadlineMs - 1), false, 'Not before the time is up');
    assert.equal(isActorTimedOut(st, st.seats[0], st.deadlineMs + 1), false, 'A slow line gets its grace');
    const late = st.deadlineMs + 1_200;
    assert.equal(isActorTimedOut(st, st.seats[0], late), true);
    const target = decideAiTarget(st, 0);
    assert.ok(target !== 0 && st.seats[target].alive);
    assert.equal(applyPickTarget(st, 0, target, late).ok, true);
    assert.equal(st.phase, 'phone_check');
    assert.equal(st.punishedSeat, target);
    assert.equal(applyPickTarget(st, 0, 1, late + 50).ok, false, 'A choice that comes too late must not count');
    passed += 1;
  }

  return passed;
}

// ---------------------------------------------------------------------------
// 400-Match Full 4-Player AI Stress & Fuzz Simulation
// ---------------------------------------------------------------------------

function simulateSingleMatch(eng, mode, matchIdx) {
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

  const diffPresets = [
    [0, 0, 0, 0],
    [1, 1, 1, 1],
    [2, 2, 2, 2],
    [3, 3, 3, 3],
    [0, 1, 2, 3],
    [3, 1, 0, 2],
  ];
  const diffs = diffPresets[matchIdx % diffPresets.length];
  const state = createTableState(`stress_${mode}_${matchIdx}`, makeSeeds(diffs), {
    isPrivate: false,
    gameMode: mode,
    startImmediately: true,
  });

  let now = 10_000_000 + matchIdx * 100_000;
  let steps = 0;
  const MAX_STEPS = 500;
  const triggers = { DEVIL: 0, MASTER: 0, CHAOS: 0, spot_on: 0 };

  while (state.phase !== 'ended' && steps < MAX_STEPS) {
    steps += 1;
    now += 1000;

    if (state.phase === 'playing') {
      const seatIdx = state.turnSeat;
      const seat = state.seats[seatIdx];
      assert.ok(seat && seat.alive, `[${mode}#${matchIdx}] active turnSeat ${seatIdx} must be alive`);

      const move = decideAiTurn(state, seatIdx);
      let res;
      if (move.action === 'call_liar') {
        res = applyCallLiar(state, seatIdx, now);
      } else if (move.action === 'play_cards') {
        res = applyPlayCards(state, seatIdx, move.cardIndices, now);
      } else if (move.action === 'dice_bid') {
        res = applyDiceBid(state, seatIdx, move.quantity, move.face, now);
      } else if (move.action === 'dice_call') {
        if (move.callType === 'spot_on') triggers.spot_on += 1;
        res = applyDiceCall(state, seatIdx, move.callType, now);
      } else {
        assert.fail(`Unknown AI action: ${JSON.stringify(move)}`);
      }
      assert.equal(
        res.ok,
        true,
        `[${mode}#${matchIdx} step=${steps}] AI move failed: ${JSON.stringify(move)} -> ${res.error}`,
      );
    } else if (state.phase === 'reveal') {
      assert.notEqual(
        state.reveal.accuserSeat,
        state.reveal.targetSeat,
        `[${mode}#${matchIdx}] Self-accusation detected at seat ${state.reveal.accuserSeat}`,
      );
      if (state.reveal.specialTrigger) {
        triggers[state.reveal.specialTrigger] += 1;
      }
      advanceAfterReveal(state, now);
    } else if (state.phase === 'choose_target') {
      const chooser = state.chooserSeat;
      assert.notEqual(chooser, null);
      const target = decideAiTarget(state, chooser);
      const res = applyPickTarget(state, chooser, target, now);
      assert.equal(res.ok, true, `[${mode}#${matchIdx}] decideAiTarget returned invalid target ${target}: ${res.error}`);
    } else if (state.phase === 'phone_check') {
      const victimIdx = state.punishedSeat;
      assert.notEqual(victimIdx, null);
      const victim = state.seats[victimIdx];
      assert.ok(victim && victim.alive, `[${mode}#${matchIdx}] phone_check seat ${victimIdx} must be alive`);
      const app = decideAiPhoneApp(victim);
      const res = applyPhoneCheck(state, victimIdx, app, now);
      assert.equal(res.ok, true, `[${mode}#${matchIdx}] decideAiPhoneApp failed for app ${app}: ${res.error}`);
    } else if (state.phase === 'phone_result') {
      advanceAfterPhoneResult(state, now);
    } else if (state.phase === 'dice_reveal') {
      advanceAfterDiceReveal(state, now);
    } else {
      assert.fail(`[${mode}#${matchIdx}] Unexpected phase: ${state.phase}`);
    }
  }

  assert.ok(steps < MAX_STEPS, `[${mode}#${matchIdx}] Match exceeded ${MAX_STEPS} steps (phase=${state.phase})`);
  assert.equal(state.phase, 'ended', `[${mode}#${matchIdx}] Match did not end cleanly`);
  assert.notEqual(state.winnerSeat, null, `[${mode}#${matchIdx}] winnerSeat is null`);
  assert.ok(
    state.winnerSeat >= 0 && state.winnerSeat < 4,
    `[${mode}#${matchIdx}] Invalid winnerSeat ${state.winnerSeat}`,
  );
  const survivors = aliveSeats(state);
  assert.equal(survivors.length, 1, `[${mode}#${matchIdx}] Expected 1 alive survivor, got ${survivors.length}`);
  assert.equal(survivors[0].seat, state.winnerSeat);

  return { steps, rounds: state.round, winnerSeat: state.winnerSeat, triggers };
}

async function main() {
  const t0 = performance.now();
  console.log('========================================================================');
  console.log('Overtime Liars (凌晨甩锅局) — 400-Match Engine Fuzz & Stress Suite');
  console.log('========================================================================');

  const eng = await loadEngineModules();

  const unitCount = runDeterministicUnitTests(eng);
  console.log(`\n[Unit Suite] PASS (${unitCount}/${unitCount} deterministic test groups passed)`);

  const modes = ['classic', 'devil', 'chaos', 'dice'];
  const MATCHES_PER_MODE = 100;
  let totalPassed = 0;

  console.log('\n[Stress Suite] Simulating 400 full 4-player AI matches (100 per mode)...');
  for (const mode of modes) {
    let minSteps = Infinity;
    let maxSteps = 0;
    let sumSteps = 0;
    let sumRounds = 0;
    const winCounts = [0, 0, 0, 0];
    const trigTotals = { DEVIL: 0, MASTER: 0, CHAOS: 0, spot_on: 0 };

    for (let i = 0; i < MATCHES_PER_MODE; i++) {
      const res = simulateSingleMatch(eng, mode, i);
      totalPassed += 1;
      minSteps = Math.min(minSteps, res.steps);
      maxSteps = Math.max(maxSteps, res.steps);
      sumSteps += res.steps;
      sumRounds += res.rounds;
      winCounts[res.winnerSeat] += 1;
      for (const k of Object.keys(trigTotals)) {
        trigTotals[k] += res.triggers[k] || 0;
      }
    }

    const avgSteps = (sumSteps / MATCHES_PER_MODE).toFixed(1);
    const avgRounds = (sumRounds / MATCHES_PER_MODE).toFixed(1);
    const extra =
      mode === 'devil'
        ? ` | DEVIL triggers: ${trigTotals.DEVIL}`
        : mode === 'chaos'
          ? ` | MASTER: ${trigTotals.MASTER}, CHAOS: ${trigTotals.CHAOS}`
          : mode === 'dice'
            ? ` | Spot-On calls: ${trigTotals.spot_on}`
            : '';
    console.log(
      `  - ${mode.padEnd(7)} : 100/100 PASS | steps min=${String(minSteps).padStart(2)} avg=${avgSteps.padStart(5)} max=${String(maxSteps).padStart(3)} (<500) | avgRounds=${avgRounds} | wins=[${winCounts.join(',')}]${extra}`,
    );
  }

  const elapsedMs = (performance.now() - t0).toFixed(1);
  console.log('\n========================================================================');
  console.log(`OVERALL RESULT: ${totalPassed}/400 AI MATCHES + ${unitCount}/${unitCount} UNIT SUITES PASSED in ${elapsedMs} ms`);
  console.log('========================================================================');
}

main().catch((err) => {
  console.error('\n[STRESS SUITE FAILURE]', err);
  process.exit(1);
});
