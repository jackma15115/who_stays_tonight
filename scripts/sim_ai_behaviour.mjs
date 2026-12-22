#!/usr/bin/env node
/**
 * AI-against-AI simulation of whole matches on a virtual clock, with the bot director running:
 * think times, acts, emotes and decisions are exactly what a room would produce, only without
 * waiting for them.
 *
 *   node scripts/sim_ai_behaviour.mjs                       # 1500 matches per mode, all four modes
 *   node scripts/sim_ai_behaviour.mjs --matches 6000 --modes classic,devil --seed 7
 *   node scripts/sim_ai_behaviour.mjs --json out.json       # also write the numbers as JSON
 *
 * Reads the TypeScript sources in shared/ directly, so it needs Node 23.6 or newer
 * (or `node --experimental-strip-types` on Node 22).
 *
 * The match driver (`loadShared`, `runMatch`) is exported; scripts/test_bot_behaviour.mjs uses it.
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

export async function loadShared(root = ROOT) {
  const load = (rel) => import(pathToFileURL(path.join(root, rel)).href);
  const [E, B, P, R, C, PR] = await Promise.all([
    load('shared/gameEngine.ts'),
    load('shared/botBehavior.ts'),
    load('shared/botPersona.ts'),
    load('shared/rng.ts'),
    load('shared/constants.ts'),
    load('shared/protocol.ts'),
  ]);
  return { E, B, P, R, C, PR };
}

export const CHAR_IDS = ['char_m1', 'char_f1', 'char_m2', 'char_m3', 'char_m4', 'char_f2', 'char_f3', 'char_f4'];

const SPECIAL = new Set(['DEVIL', 'MASTER', 'CHAOS']);

function actorOf(state) {
  if (state.phase === 'playing') return state.seats[state.turnSeat] ?? null;
  if (state.phase === 'choose_target') return state.chooserSeat !== null ? state.seats[state.chooserSeat] : null;
  if (state.phase === 'phone_check') return state.punishedSeat !== null ? state.seats[state.punishedSeat] : null;
  return null;
}

/**
 * Plays one match between four bots. `opts`: { mode, levels[4], chars[4], people?, startMs?, onEvent?, beforeSync? }.
 * `people`: seats that are people. They do what a bot of their level would, but only as their time runs out, and the
 * director leaves them alone.
 * Events: { type: 'move' | 'reveal' | 'target' | 'phone' | 'save' | 'cue' | 'end', now, ... }.
 * Returns { winnerSeat, rounds, durationMs, state, dir }.
 */
export function runMatch(S, opts) {
  const { E, B, C } = S;
  const emit = opts.onEvent ?? (() => {});
  const seeds = opts.levels.map((difficulty, idx) => ({
    userId: opts.people?.includes(idx) ? 'u' + idx : null,
    name: 'Bot' + idx,
    bot: !opts.people?.includes(idx),
    difficulty,
    charId: opts.chars?.[idx] ?? CHAR_IDS[idx],
    outfitId: 'outfit_m1_1',
    connected: true,
  }));
  const startMs = opts.startMs ?? 1_700_000_000_000;
  let now = startMs;
  const state = E.createTableState('sim', seeds, {
    isPrivate: false,
    gameMode: opts.mode,
    startImmediately: false,
  });
  E.startNewRound(state, now);
  const dir = B.createBotDirector();

  // (the first turn after a deal starts with the deal itself)
  let dealt = false;
  let last = '';
  const sync = () => {
    const at = `${state.phase}${state.round}`;
    dealt = state.phase === 'playing' && at !== last;
    last = at;
    if (opts.beforeSync) opts.beforeSync(state, dir, now);
    B.directorSync(state, dir, now);
    if (opts.afterSync) opts.afterSync(state, dir, now);
  };
  const flush = () => {
    for (const cue of B.directorPopDue(state, dir, now)) emit({ type: 'cue', now, cue });
  };

  sync();
  let guard = 0;
  while (state.phase !== 'ended') {
    if (++guard > 400_000) throw new Error('match did not end');
    const actor = actorOf(state);
    const due = actor ? E.effectiveActionDeadlineMs(state, actor) : E.itemPhaseDueMs(state) || state.deadlineMs;
    const cueAt = B.directorNextCueAt(dir);
    if (cueAt > 0 && cueAt <= due) {
      now = Math.max(now, cueAt);
      flush();
      continue;
    }
    now = Math.max(now, due);

    if (state.phase === 'playing') {
      const i = state.turnSeat;
      const seat = state.seats[i];
      if (!seat || !seat.alive) {
        E.startNewRound(state, now);
      } else {
        const firstOfRound = state.gameMode === 'dice' ? !state.currentBid : !state.lastPlay;
        const move = B.directorTurnMove(state, dir, i);
        const ev = {
          type: 'move',
          now,
          seat: i,
          level: seat.difficulty,
          move,
          firstOfRound,
          thinkMs: now - (state.phaseEnteredMs ?? now) - (dealt ? C.ROUND_INTRO_MS : 0),
          deadlineMs: state.deadlineMs,
          plan: dir.plan,
        };
        let res;
        if (move.action === 'call_liar') {
          ev.accused = state.lastPlay?.seat ?? null;
          res = E.applyCallLiar(state, i, now);
        } else if (move.action === 'play_cards') {
          const cards = move.cardIndices.map((k) => seat.hand[k]);
          ev.cards = cards.length;
          ev.special = cards.some((c) => SPECIAL.has(c));
          ev.lie = !ev.special && cards.some((c) => !E.isCardTruthful(c, state.targetCard));
          res = E.applyPlayCards(state, i, move.cardIndices, now, move.stamp);
        } else if (move.action === 'use_item') {
          res = E.applyUseItem(state, i, move.use, now);
        } else if (move.action === 'dice_bid') {
          res = E.applyDiceBid(state, i, move.quantity, move.face, now);
        } else {
          ev.accused = state.currentBid?.seat ?? null;
          res = E.applyDiceCall(state, i, move.callType, now);
        }
        if (!res.ok) throw new Error(`bot move rejected: ${res.error} ${JSON.stringify(move)}`);
        emit(ev);
        if (state.phase === 'reveal' && state.reveal) {
          emit({ type: 'reveal', now, reveal: state.reveal, forced: move.action === 'play_cards' });
        } else if (state.phase === 'dice_reveal' && state.diceReveal) {
          emit({ type: 'dice_reveal', now, reveal: state.diceReveal });
        }
      }
    } else if (state.phase === 'reveal') {
      E.advanceAfterReveal(state, now);
    } else if (state.phase === 'choose_target') {
      const c = state.chooserSeat;
      const target = B.directorTarget(state, dir, c);
      emit({ type: 'target', now, seat: c, level: state.seats[c].difficulty, target, thinkMs: now - state.phaseEnteredMs, deadlineMs: state.deadlineMs });
      const res = E.applyPickTarget(state, c, target, now);
      if (!res.ok) throw new Error('target rejected: ' + res.error);
    } else if (state.phase === 'phone_check') {
      const p = state.punishedSeat;
      const save = state.seats[p].bot ? B.directorSave(dir, p) : null;
      if (save) {
        emit({ type: 'save', now, seat: p, level: state.seats[p].difficulty, use: save, thinkMs: now - state.phaseEnteredMs });
        const used = E.applyUseItem(state, p, save, now);
        if (!used.ok) throw new Error('item rejected: ' + used.error);
        sync();
        continue;
      }
      const app = B.directorPhoneApp(state, dir, p);
      emit({ type: 'phone', now, seat: p, level: state.seats[p].difficulty, app, thinkMs: now - state.phaseEnteredMs, deadlineMs: state.deadlineMs, opened: state.seats[p].checkedApps.length });
      const res = E.applyPhoneCheck(state, p, app, now);
      if (!res.ok) throw new Error('phone rejected: ' + res.error);
    } else if (state.phase === 'phone_result') {
      E.advanceAfterPhoneResult(state, now);
    } else if (state.phase === 'dice_reveal') {
      E.advanceAfterDiceReveal(state, now);
    } else {
      E.advanceItemPhase(state, now);
    }
    sync();
  }

  // The match is over: let the last reactions play out.
  let cueAt;
  let tail = 0;
  while ((cueAt = B.directorNextCueAt(dir)) > 0 && ++tail < 1000) {
    now = Math.max(now, cueAt);
    flush();
  }
  emit({ type: 'end', now, winnerSeat: state.winnerSeat });
  return { winnerSeat: state.winnerSeat, rounds: state.round, durationMs: now - startMs, state, dir };
}

// ---------------- Statistics ----------------

function newLevelStats() {
  return {
    seatMatches: 0,
    wins: 0,
    think: { play: [], call: [], phone: [], target: [], item: [] },
    acts: 0,
    emojis: 0,
    lines: 0,
    actNames: {},
    plays: 0,
    lies: 0,
    liesCaught: 0,
    specials: 0,
    intents: {},
    calls: 0,
    callsRight: 0,
    phones: 0,
  };
}

function quantile(sorted, q) {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function summarize(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const sec = (ms) => Math.round(ms / 100) / 10;
  return {
    n: s.length,
    min: sec(s[0] ?? 0),
    p10: sec(quantile(s, 0.1)),
    p50: sec(quantile(s, 0.5)),
    p90: sec(quantile(s, 0.9)),
    max: sec(s[s.length - 1] ?? 0),
    under10s: s.length ? Math.round((s.filter((x) => x < 10_000).length / s.length) * 1000) / 10 : 0,
  };
}

function shuffled(S, arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(S.R.rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Runs `matches` matches of one mode with the given seat levels (shuffled every match). */
export function runSeries(S, mode, levelSet, matches) {
  const levels = [0, 1, 2, 3].map(() => newLevelStats());
  let rounds = 0;
  let durationMs = 0;
  for (let m = 0; m < matches; m++) {
    const lv = shuffled(S, levelSet);
    const chars = shuffled(S, CHAR_IDS).slice(0, 4);
    const lastPlayLie = {};
    const res = runMatch(S, {
      mode,
      levels: lv,
      chars,
      onEvent: (ev) => {
        if (ev.type === 'cue') {
          const st = levels[lv[ev.cue.seat]];
          if (ev.cue.kind === 'act') {
            st.acts += 1;
            st.actNames[ev.cue.act] = (st.actNames[ev.cue.act] ?? 0) + 1;
          } else if (ev.cue.kind === 'emoji') st.emojis += 1;
          else st.lines += 1;
        } else if (ev.type === 'move') {
          const st = levels[ev.level];
          const isCall = ev.move.action === 'call_liar' || ev.move.action === 'dice_call';
          st.think[isCall ? 'call' : ev.move.action === 'use_item' ? 'item' : 'play'].push(ev.thinkMs);
          if (ev.move.action === 'use_item') return;
          st.intents[ev.move.intent ?? '?'] = (st.intents[ev.move.intent ?? '?'] ?? 0) + 1;
          if (ev.move.action === 'play_cards') {
            st.plays += 1;
            if (ev.special) st.specials += 1;
            if (ev.lie) st.lies += 1;
            lastPlayLie[ev.seat] = ev.lie;
          } else if (ev.move.action === 'dice_bid') {
            st.plays += 1;
            if (ev.move.intent === 'bluff_forced') st.lies += 1;
            lastPlayLie[ev.seat] = ev.move.intent === 'bluff_forced';
          } else {
            st.calls += 1;
          }
        } else if (ev.type === 'reveal') {
          const r = ev.reveal;
          if (!ev.forced) {
            if (r.wasLie && !r.specialTrigger) levels[lv[r.accuserSeat]].callsRight += 1;
          }
          if (r.wasLie && !r.specialTrigger) levels[lv[r.targetSeat]].liesCaught += 1;
        } else if (ev.type === 'dice_reveal') {
          const r = ev.reveal;
          if (!r.punishedSeats.includes(r.callerSeat)) {
            levels[lv[r.callerSeat]].callsRight += 1;
            if (lastPlayLie[r.bidderSeat]) levels[lv[r.bidderSeat]].liesCaught += 1;
          }
        } else if (ev.type === 'phone') {
          levels[ev.level].think.phone.push(ev.thinkMs);
          levels[ev.level].phones += 1;
        } else if (ev.type === 'target') {
          levels[ev.level].think.target.push(ev.thinkMs);
        }
      },
    });
    for (const d of lv) levels[d].seatMatches += 1;
    if (res.winnerSeat !== null) levels[lv[res.winnerSeat]].wins += 1;
    rounds += res.rounds;
    durationMs += res.durationMs;
  }
  return { mode, matches, rounds: rounds / matches, minutes: durationMs / matches / 60_000, levels };
}

function pct(a, b) {
  return b > 0 ? Math.round((a / b) * 1000) / 10 : 0;
}

function report(series) {
  const out = [];
  for (let d = 0; d < 4; d++) {
    const st = series.levels[d];
    if (st.seatMatches === 0) continue;
    out.push({
      level: d,
      winPct: pct(st.wins, series.matches),
      winPerSeatPct: pct(st.wins, st.seatMatches),
      thinkPlay: summarize(st.think.play),
      thinkCall: summarize(st.think.call),
      thinkPhone: summarize(st.think.phone),
      thinkTarget: summarize(st.think.target),
      actsPerMatch: Math.round((st.acts / st.seatMatches) * 10) / 10,
      emojisPerMatch: Math.round((st.emojis / st.seatMatches) * 100) / 100,
      linesPerMatch: Math.round((st.lines / st.seatMatches) * 100) / 100,
      peeksPerMatch: Math.round(((st.actNames.peek_neighbor ?? 0) / st.seatMatches) * 100) / 100,
      staresPerMatch: Math.round(((st.actNames.stare ?? 0) / st.seatMatches) * 100) / 100,
      bluffSharePct: pct(st.lies, st.plays),
      bluffsCaughtPct: pct(st.liesCaught, st.lies),
      callsPerPlayPct: pct(st.calls, st.plays),
      callAccuracyPct: pct(st.callsRight, st.calls),
      intents: st.intents,
      actNames: st.actNames,
    });
  }
  return out;
}

const LEVEL_NAMES = ['L0 intern', 'L1 old-timer', 'L2 old hand', 'L3 old fox'];

function fmtThink(t) {
  return `${t.p10}/${t.p50}/${t.p90}s (min ${t.min}, max ${t.max})`;
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (name, def) => {
    const i = args.indexOf('--' + name);
    return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : def;
  };
  const matches = Number(arg('matches', 1500));
  const modes = String(arg('modes', 'classic,devil,chaos,dice')).split(',').filter(Boolean);
  const seed = Number(arg('seed', 20261218));
  const pace = arg('pace', '1');
  const jsonOut = arg('json', '');
  const skipPairs = args.includes('--no-pairs');

  const S = await loadShared();
  S.P.setBotPace(pace);
  S.R.setRng(S.R.mulberry32(seed));

  const all = { seed, matches, pace: S.P.getBotPace(), ladder: {}, pairs: {} };
  console.log(`seed ${seed}, ${matches} matches per table, pace ${S.P.getBotPace()}`);

  for (const mode of modes) {
    const series = runSeries(S, mode, [0, 1, 2, 3], matches);
    const rows = report(series);
    all.ladder[mode] = { rounds: series.rounds, minutes: series.minutes, levels: rows };
    console.log(`\n== ${mode}: one bot of each level at the table ==`);
    console.log(`   rounds per match ${series.rounds.toFixed(1)}, match length ${series.minutes.toFixed(1)} min`);
    for (const r of rows) {
      console.log(`   ${LEVEL_NAMES[r.level].padEnd(13)} wins ${String(r.winPct).padStart(5)}%`);
      console.log(`      think p10/p50/p90: play ${fmtThink(r.thinkPlay)}, under 10s: ${r.thinkPlay.under10s}%`);
      console.log(`                         call ${fmtThink(r.thinkCall)}`);
      console.log(`                         phone ${fmtThink(r.thinkPhone)}; pick ${fmtThink(r.thinkTarget)}`);
      console.log(
        `      per match: ${r.actsPerMatch} acts (${r.peeksPerMatch} peeks, ${r.staresPerMatch} stares), ${r.emojisPerMatch} emoji, ${r.linesPerMatch} lines`,
      );
      console.log(
        `      plays that are lies ${r.bluffSharePct}%, lies caught ${r.bluffsCaughtPct}%, calls per play ${r.callsPerPlayPct}%, calls that were right ${r.callAccuracyPct}%`,
      );
      console.log(`      intents ${JSON.stringify(r.intents)}`);
    }
  }

  if (!skipPairs) {
    const pairMatches = Math.max(200, Math.floor(matches / 2));
    for (const mode of modes) {
      console.log(`\n== ${mode}: two against two (${pairMatches} matches each), share of wins of the higher level ==`);
      all.pairs[mode] = {};
      for (let a = 0; a < 4; a++) {
        for (let b = a + 1; b < 4; b++) {
          const series = runSeries(S, mode, [a, a, b, b], pairMatches);
          const share = pct(series.levels[b].wins, series.matches);
          all.pairs[mode][`${b}v${a}`] = share;
          console.log(`   L${b} vs L${a}: ${share}%`);
        }
      }
    }
  }

  if (jsonOut) {
    fs.writeFileSync(path.resolve(jsonOut), JSON.stringify(all, null, 2));
    console.log(`\nwrote ${path.resolve(jsonOut)}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
