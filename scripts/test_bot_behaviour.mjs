#!/usr/bin/env node
/**
 * Tests for the AI opponents' human-like layer (shared/botBehavior.ts and the bot decisions in
 * shared/gameEngine.ts). Whole matches are played between bots on a virtual clock.
 *
 *   node scripts/test_bot_behaviour.mjs                 # run the checks
 *   node scripts/test_bot_behaviour.mjs --write-golden  # regenerate the trace the Go twin is checked against
 *   node scripts/test_bot_behaviour.mjs --dump <dir>    # also write the full traces, to diff against the Go ones
 *
 * Needs Node 23.6 or newer (reads the TypeScript sources directly).
 *
 * The golden file go-server/internal/engine/testdata/bot_golden.json is read by this script and
 * by the Go test TestBotGoldenTrace: same seed, same match, same acts in both backends. After a
 * deliberate change of bot behaviour, change both backends and regenerate it.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHAR_IDS, loadShared, runMatch } from './sim_ai_behaviour.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const GOLDEN = path.join(ROOT, 'go-server', 'internal', 'engine', 'testdata', 'bot_golden.json');
const MODES = ['classic', 'devil', 'chaos', 'dice'];

const args = process.argv.slice(2);
const WRITE_GOLDEN = args.includes('--write-golden');
const DUMP_DIR = args.includes('--dump') ? args[args.indexOf('--dump') + 1] : '';

const S = await loadShared(ROOT);
const { E, B, P, R, C, PR } = S;
const { I18N } = await import(new URL('../shared/i18n.ts', import.meta.url).href);

let failures = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`  ok    ${name}`);
  } catch (err) {
    failures += 1;
    console.log(`  FAIL  ${name}\n        ${String(err && err.message ? err.message : err).split('\n').join('\n        ')}`);
  }
}

// ---------------- A trace both backends can produce, line for line ----------------

const useText = (use) => `${use.item}/${use.targetSeat ?? 0}/${use.card ?? ''}/${use.cardIndex ?? 0}`;

/** The whole table in one line, secrets included: both backends have to agree on all of it after every step. */
function digest(state) {
  const { items } = state;
  const { event } = items;
  const by = (of) => state.seats.map(of).join('|');
  return [
    `S ${state.phase} r${state.round} t${state.turnSeat} ${state.targetCard}`,
    `h=${by((s) => s.hand.join(','))}`,
    `i=${by((s) => s.items.join(','))}`,
    `u=${by((s) => s.itemUsed ?? '')}`,
    `a=${by((s) => s.checkedApps.join(','))}`,
    `w=${by((s) => (s.away ? 1 : 0))}`,
    `b=${by((s) => (s.onBreak ? 1 : 0))}`,
    `k=${by((s) => (s.peek ? `${s.peek.seat}:${s.peek.cards.join(',')}` : ''))}`,
    `d${items.turnDir} g${items.urges} x${items.stamped ? 1 : 0} p=${items.passed.join(',')}`,
    `q=${state.punishQueue.join(',')} n=${state.punishedSeat ?? -1}`,
    event ? `e=${event.n} ${event.item} ${event.seats.join(',')} ${event.target ?? -1} ${event.card ?? ''} ${(event.apps ?? []).join(',')} ${event.void ? 1 : 0}` : 'e=',
    `until ${state.deadlineMs - state.phaseEnteredMs}`,
  ].join(' ');
}

function traceMatch(mode, seed, levels, chars, pace, people) {
  P.setBotPace(pace);
  R.setRng(R.mulberry32(seed));
  const lines = [];
  const start = 1_700_000_000_000;
  runMatch(S, {
    mode,
    levels,
    chars,
    people,
    startMs: start,
    afterSync: (state) => {
      if (state.items && state.phase !== 'ended') lines.push(digest(state));
    },
    onEvent: (ev) => {
      const t = ev.now - start;
      if (ev.type === 'move') {
        const m = ev.move;
        let detail = '';
        if (m.action === 'play_cards') detail = m.cardIndices.join(',') + (m.stamp ? '!' : '');
        else if (m.action === 'use_item') detail = useText(m.use);
        else if (m.action === 'dice_bid') detail = `${m.quantity}x${m.face}`;
        else if (m.action === 'dice_call') detail = m.callType;
        lines.push(`M ${t} s${ev.seat} ${m.action} ${detail} i=${m.intent} c=${Math.round(m.confidence * 1000)}`);
      } else if (ev.type === 'target') {
        lines.push(`T ${t} s${ev.seat} ${ev.target}`);
      } else if (ev.type === 'save') {
        lines.push(`U ${t} s${ev.seat} ${useText(ev.use)}`);
      } else if (ev.type === 'phone') {
        lines.push(`P ${t} s${ev.seat} ${ev.app}`);
      } else if (ev.type === 'cue') {
        const c = ev.cue;
        if (c.kind === 'act') {
          lines.push(`C ${t} s${c.seat} ${c.act} ${c.targetSeat ?? -1} ${c.durMs} ${Math.round(c.intensity * 100)}`);
        } else if (c.kind === 'emoji') {
          lines.push(`E ${t} s${c.seat} ${c.emoji}`);
        } else if (c.kind === 'mutter') {
          lines.push(`M ${t} s${c.seat}`);
        } else {
          lines.push(`L ${t} s${c.seat} ${c.lineKey}`);
        }
      } else if (ev.type === 'end') {
        lines.push(`W ${t} ${ev.winnerSeat}`);
      }
    },
  });
  P.setBotPace(1);
  R.setRng(null);
  return lines;
}

function sha(lines) {
  return crypto.createHash('sha256').update(lines.join('\n'), 'utf8').digest('hex');
}

const GOLDEN_CASES = [];
for (const mode of MODES) {
  GOLDEN_CASES.push({ mode, seed: 11, levels: [0, 1, 2, 3], chars: ['char_m1', 'char_f1', 'char_m2', 'char_m3'], pace: 1 });
  GOLDEN_CASES.push({ mode, seed: 2027, levels: [3, 2, 1, 0], chars: ['char_f4', 'char_m4', 'char_f2', 'char_f3'], pace: 1 });
  GOLDEN_CASES.push({ mode, seed: 99, levels: [3, 3, 2, 2], chars: ['char_f3', 'char_m2', 'char_f1', 'char_m4'], pace: 0.25 });
  // a person who loses: the rest of the match is played quickly
  GOLDEN_CASES.push({ mode, seed: 7, levels: [0, 3, 2, 3], chars: ['char_f1', 'char_m2', 'char_f3', 'char_m1'], pace: 1, people: [0] });
}

// the item mode: enough matches for every item to be used many times, at every level
for (let seed = 1; seed <= 12; seed++) {
  const levels = [[0, 1, 2, 3], [3, 3, 3, 3], [2, 3, 1, 2], [0, 0, 1, 1]][seed % 4];
  GOLDEN_CASES.push({ mode: 'items', seed: 300 + seed, levels, chars: CHAR_IDS.slice(seed % 5, (seed % 5) + 4), pace: 1, ...(seed > 8 ? { people: seed > 10 ? [0, 2] : [1] } : {}) });
}

function buildGolden() {
  return GOLDEN_CASES.map((c) => {
    const lines = traceMatch(c.mode, c.seed, c.levels, c.chars, c.pace, c.people);
    if (DUMP_DIR) {
      fs.mkdirSync(DUMP_DIR, { recursive: true });
      fs.writeFileSync(path.join(DUMP_DIR, `ts_${c.mode}_${c.seed}.txt`), lines.join('\n') + '\n');
    }
    return { ...c, lines: lines.length, sha256: sha(lines), head: lines.slice(0, 30) };
  });
}

if (WRITE_GOLDEN) {
  const golden = buildGolden();
  fs.mkdirSync(path.dirname(GOLDEN), { recursive: true });
  fs.writeFileSync(GOLDEN, JSON.stringify({ note: 'Generated by scripts/test_bot_behaviour.mjs --write-golden. Do not edit by hand.', cases: golden }, null, 2) + '\n');
  console.log(`wrote ${GOLDEN} (${golden.length} matches, ${golden.reduce((a, g) => a + g.lines, 0)} trace lines)`);
  process.exit(0);
}

// ---------------- 1. Same seed, same match ----------------

console.log('seeded randomness');
check('the same seed gives the same match, another seed a different one', () => {
  for (const mode of MODES) {
    const a = traceMatch(mode, 5, [0, 1, 2, 3], CHAR_IDS.slice(0, 4), 1);
    const b = traceMatch(mode, 5, [0, 1, 2, 3], CHAR_IDS.slice(0, 4), 1);
    const c = traceMatch(mode, 6, [0, 1, 2, 3], CHAR_IDS.slice(0, 4), 1);
    assert.equal(sha(a), sha(b), `${mode}: two runs with seed 5 differ`);
    assert.notEqual(sha(a), sha(c), `${mode}: seeds 5 and 6 gave the same match`);
    assert.ok(a.length > 50, `${mode}: trace too short (${a.length})`);
  }
});

check('matches the golden trace shared with the Go backend', () => {
  assert.ok(fs.existsSync(GOLDEN), `missing ${GOLDEN}; run with --write-golden`);
  const want = JSON.parse(fs.readFileSync(GOLDEN, 'utf8')).cases;
  const got = buildGolden();
  assert.equal(got.length, want.length, 'number of golden cases');
  for (let i = 0; i < got.length; i++) {
    const label = `${got[i].mode} seed ${got[i].seed}`;
    assert.deepEqual(got[i].head, want[i].head, `${label}: first lines differ`);
    assert.equal(got[i].lines, want[i].lines, `${label}: number of trace lines`);
    assert.equal(got[i].sha256, want[i].sha256, `${label}: trace hash`);
  }
});

// ---------------- 2. Play many matches and collect ----------------

function scramble(state, actorSeat, rand) {
  const pickFrom = (arr) => arr[Math.floor(rand() * arr.length)];
  const cardSet =
    state.gameMode === 'chaos'
      ? ['PRD', 'DDL', 'MASTER', 'CHAOS']
      : state.gameMode === 'devil'
        ? ['PRD', 'DDL', 'REPORT', 'JOKER', 'DEVIL']
        : ['PRD', 'DDL', 'REPORT', 'JOKER'];
  for (const s of state.seats) {
    s.bombApp = pickFrom(C.WORK_APPS); // nobody knows which message means overtime, not even its owner
    if (s.seat === actorSeat) continue;
    s.hand = s.hand.map(() => pickFrom(cardSet));
    s.dice = s.dice.map(() => 1 + Math.floor(rand() * 6));
    if (s.roundPlayed) s.roundPlayed = s.roundPlayed.map(() => pickFrom(cardSet));
    if (s.items) s.items = s.items.map(() => pickFrom(C.ITEMS).id);
    if (s.peek) s.peek = { seat: s.peek.seat, cards: s.peek.cards.map(() => pickFrom(cardSet)) };
  }
  state.pile = state.pile.map(() => pickFrom(cardSet));
  if (state.lastPlay && state.lastPlay.seat !== actorSeat) {
    state.lastPlay = { ...state.lastPlay, cards: state.lastPlay.cards.map(() => pickFrom(cardSet)) };
  }
}

function actingBot(state) {
  if (state.phase === 'playing') return state.turnSeat;
  if (state.phase === 'choose_target') return state.chooserSeat ?? -1;
  if (state.phase === 'phone_check') return state.punishedSeat ?? -1;
  return -1;
}

function collect(pace, matchesPerMode, withLeakCheck, modes = MODES) {
  P.setBotPace(pace);
  const out = {
    moves: [],
    phones: [],
    targets: [],
    cues: [],
    leakChecks: 0,
    leakFailures: [],
    emoteGaps: [],
    emotesPerSeatMax: 0,
    lines: { gaps: [], own: [], twice: 0, perSeatMax: 0 },
    /** from each line under the breath to the move or the message opened that ends its think (ms) */
    mutterGaps: [],
    playedMs: 0,
    matches: 0,
  };
  let seed = 1000;
  const scrambleRand = R.mulberry32(424242);
  for (const mode of modes) {
    for (let m = 0; m < matchesPerMode; m++) {
      R.setRng(R.mulberry32(seed++));
      const perm = [0, 1, 2, 3].sort(() => R.rnd() - 0.5);
      const levels = m % 3 === 0 ? [3, 3, 3, 3] : perm;
      const chars = [...CHAR_IDS].sort(() => R.rnd() - 0.5).slice(0, 4);
      const lastEmote = {};
      const mutterAt = {};
      const emoteCount = {};
      const lineCount = {};
      let lastLine = null;
      let shadow = null;
      let syncSeed = seed * 31;
      out.playedMs += runMatch(S, {
        mode,
        levels,
        chars,
        beforeSync: withLeakCheck
          ? (state, dir, now) => {
              const s0 = structuredClone(state);
              const d0 = structuredClone(dir);
              scramble(s0, actingBot(s0), scrambleRand);
              syncSeed += 1;
              R.setRng(R.mulberry32(syncSeed));
              B.directorSync(s0, d0, now);
              shadow = { plan: d0.plan, cues: d0.cues, think: s0.botThinkDelayMs, phase: state.phase };
              R.setRng(R.mulberry32(syncSeed));
            }
          : undefined,
        afterSync: withLeakCheck
          ? (state, dir) => {
              out.leakChecks += 1;
              const real = { plan: dir.plan, cues: dir.cues, think: state.botThinkDelayMs, phase: state.phase };
              try {
                assert.deepEqual(JSON.parse(JSON.stringify(shadow)), JSON.parse(JSON.stringify(real)));
              } catch (err) {
                if (out.leakFailures.length < 3) out.leakFailures.push(`${mode} ${state.phase}: ${String(err.message).slice(0, 600)}`);
              }
              R.setRng(R.mulberry32(syncSeed * 7 + 3));
            }
          : undefined,
        onEvent: (ev) => {
          if ((ev.type === 'move' || ev.type === 'phone') && mutterAt[ev.seat] !== undefined) {
            out.mutterGaps.push(ev.now - mutterAt[ev.seat]);
            delete mutterAt[ev.seat];
          }
          if (ev.type === 'move') {
            out.moves.push({
              mode,
              level: ev.level,
              action: ev.move.action,
              intent: ev.move.intent,
              thinkMs: ev.thinkMs,
              slack: ev.deadlineMs - ev.now,
              lie: !!ev.lie,
              staged: !!(ev.plan && ev.plan.staged),
              display: ev.plan ? ev.plan.display : '',
            });
          } else if (ev.type === 'phone') {
            out.phones.push({ level: ev.level, thinkMs: ev.thinkMs, slack: ev.deadlineMs - ev.now, opened: ev.opened });
          } else if (ev.type === 'target') {
            out.targets.push({ level: ev.level, thinkMs: ev.thinkMs, slack: ev.deadlineMs - ev.now });
          } else if (ev.type === 'cue') {
            const c = ev.cue;
            out.cues.push({ ...c, level: levels[c.seat], now: ev.now });
            if (c.kind === 'chat') {
              if (lastLine) out.lines.gaps.push(c.atMs - lastLine.atMs);
              // (the last one left may follow on its own earlier line: there is nobody else)
              if (lastLine?.seat === c.seat && !/^(stare_back|caught|trapped)/.test(c.lineKey) && !(/^(win|phone_other_bomb|right_call)/.test(c.lineKey) && c.atMs - lastLine.atMs >= B.BOT_LINE_GAP_ALONE_MS)) out.lines.twice += 1;
              if (lastEmote[c.seat] !== undefined) out.lines.own.push(c.atMs - lastEmote[c.seat]);
              lastLine = c;
              lastEmote[c.seat] = c.atMs;
              lineCount[c.seat] = (lineCount[c.seat] ?? 0) + 1;
              out.lines.perSeatMax = Math.max(out.lines.perSeatMax, lineCount[c.seat]);
            } else if (c.kind === 'mutter') {
              mutterAt[c.seat] = c.atMs;
            } else if (c.kind === 'emoji') {
              if (lastEmote[c.seat] !== undefined) out.emoteGaps.push(c.atMs - lastEmote[c.seat]);
              lastEmote[c.seat] = c.atMs;
              emoteCount[c.seat] = (emoteCount[c.seat] ?? 0) + 1;
              out.emotesPerSeatMax = Math.max(out.emotesPerSeatMax, emoteCount[c.seat]);
            }
          }
        },
      }).durationMs;
      out.matches += 1;
    }
  }
  P.setBotPace(1);
  R.setRng(null);
  return out;
}

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
}

console.log('timing');
const full = collect(1, 60, false);
const isCall = (m) => m.action === 'call_liar' || m.action === 'dice_call';
const L = P.BOT_THINK_LIMITS;

check('laying cards (or bidding) always takes five seconds or more, and never more than the stated maximum', () => {
  const plays = full.moves.filter((m) => !isCall(m));
  assert.ok(plays.length > 3000, `too few plays: ${plays.length}`);
  const lo = Math.min(...plays.map((m) => m.thinkMs));
  const hi = Math.max(...plays.map((m) => m.thinkMs));
  assert.ok(lo >= L.play.min, `fastest play ${lo} ms is under ${L.play.min}`);
  assert.ok(lo >= 5_000, `fastest play ${lo} ms is under five seconds`);
  assert.ok(hi <= L.play.max, `slowest play ${hi} ms is over ${L.play.max}`);
});

check('calling, opening a message and picking a player stay inside their ranges', () => {
  const calls = full.moves.filter(isCall).map((m) => m.thinkMs);
  const phones = full.phones.map((m) => m.thinkMs);
  const targets = full.targets.map((m) => m.thinkMs);
  assert.ok(calls.length > 500 && phones.length > 500 && targets.length > 20, `samples: ${calls.length} ${phones.length} ${targets.length}`);
  for (const [name, arr, lim] of [
    ['call', calls, L.call],
    ['phone', phones, L.phone],
    ['target', targets, L.target],
  ]) {
    assert.ok(Math.min(...arr) >= lim.min, `${name}: fastest ${Math.min(...arr)} < ${lim.min}`);
    assert.ok(Math.max(...arr) <= lim.max, `${name}: slowest ${Math.max(...arr)} > ${lim.max}`);
  }
});

check('every bot move lands well before the turn timer runs out', () => {
  const slack = [...full.moves, ...full.phones, ...full.targets].map((m) => m.slack);
  assert.ok(Math.min(...slack) >= 2_000, `closest move was ${Math.min(...slack)} ms before the deadline`);
});

check('think time varies like a person: not constant, long right tail', () => {
  for (let lv = 0; lv < 4; lv++) {
    const t = full.moves.filter((m) => !isCall(m) && m.level === lv).map((m) => m.thinkMs).sort((a, b) => a - b);
    const p10 = t[Math.floor(t.length * 0.1)];
    const p50 = t[Math.floor(t.length * 0.5)];
    const p90 = t[Math.floor(t.length * 0.9)];
    assert.ok(p90 - p10 >= 0.3 * p50, `level ${lv}: p10..p90 only ${p90 - p10} ms wide around ${p50}`);
    assert.ok(p90 - p50 > p50 - p10, `level ${lv}: no right tail (p10 ${p10}, p50 ${p50}, p90 ${p90})`);
  }
});

check('low levels think visibly longer over a lie; the top level does not', () => {
  const gap = (lv) => {
    const cards = full.moves.filter((m) => m.action === 'play_cards' && m.level === lv);
    return median(cards.filter((m) => m.lie).map((m) => m.thinkMs)) - median(cards.filter((m) => !m.lie).map((m) => m.thinkMs));
  };
  const g = [gap(0), gap(1), gap(2), gap(3)];
  assert.ok(g[0] >= 1_500, `level 0 lie/truth gap is only ${g[0]} ms`);
  assert.ok(g[0] > g[1] && g[1] > g[3], `gaps do not shrink with level: ${g.join(', ')}`);
  assert.ok(Math.abs(g[3]) <= 900, `level 3 lie/truth gap is ${g[3]} ms`);
});

check('opening a message takes longer when few safe ones are left', () => {
  const early = median(full.phones.filter((p) => p.opened <= 1).map((p) => p.thinkMs));
  const late = median(full.phones.filter((p) => p.opened >= 4).map((p) => p.thinkMs));
  assert.ok(late > early + 1_000, `early ${early} ms, late ${late} ms`);
});

check('the item mode: using something takes its own time, and laying cards after it as long as ever', () => {
  const { moves } = collect(1, 60, false, ['items']);
  const uses = moves.filter((m) => m.action === 'use_item').map((m) => m.thinkMs);
  const plays = moves.filter((m) => m.action === 'play_cards').map((m) => m.thinkMs);
  assert.ok(uses.length > 300 && plays.length > 1_000, `${uses.length} uses, ${plays.length} plays`);
  assert.ok(Math.min(...uses) >= L.item.min && Math.max(...uses) <= L.item.max, `uses ${Math.min(...uses)}..${Math.max(...uses)} ms`);
  assert.ok(Math.min(...plays) >= L.play.min && Math.max(...plays) <= L.play.max, `plays ${Math.min(...plays)}..${Math.max(...plays)} ms`);
});

check('the pace setting scales everything: at 0.2 the limits are five times smaller', () => {
  const fast = collect(0.2, 12, false);
  const plays = fast.moves.filter((m) => !isCall(m)).map((m) => m.thinkMs);
  assert.ok(Math.min(...plays) >= L.play.min * 0.2 - 1, `fastest ${Math.min(...plays)}`);
  assert.ok(Math.max(...plays) <= L.play.max * 0.2 + 1, `slowest ${Math.max(...plays)}`);
  assert.equal(P.parseBotPace('abc'), 1);
  assert.equal(P.parseBotPace(undefined), 1);
  assert.equal(P.parseBotPace('0'), 1);
  assert.equal(P.parseBotPace('0.2'), 0.2);
  assert.equal(P.parseBotPace('99'), P.BOT_PACE_MAX);
});

check('once the last person is out the rest is fast-forwarded: the AI by WITHOUT_PEOPLE_PACE, what has to be read by WITHOUT_PEOPLE_READING', () => {
  const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 2, `${what}: ${a} ms instead of ${b}`);
  const rest = { bot: [], person: [] };
  let lost = 0;
  for (const mode of MODES) {
    for (let m = 0; m < 40; m++) {
      for (const people of [[], [0], [0, 2]]) {
        R.setRng(R.mulberry32(5000 + m));
        let outAt = -1;
        let phaseAt = 0;
        const start = 1_700_000_000_000;
        const done = runMatch(S, {
          mode,
          levels: [0, 2, m % 4, 3],
          chars: CHAR_IDS.slice(0, 4),
          people,
          startMs: start,
          beforeSync: (state, _dir, now) => {
            if (state.phaseEnteredMs === phaseAt) return;
            phaseAt = state.phaseEnteredMs;
            const over = people.length > 0 && people.every((k) => !state.seats[k].alive);
            // (a person's own last moment is shown at full length)
            const own = over && outAt < 0;
            if (outAt < 0 && !state.seats[0].alive) outAt = people.length === 2 ? (over ? now : -1) : now;
            if (own) lost += 1;
            const read = over && !own ? C.WITHOUT_PEOPLE_READING : 1;
            const length = state.deadlineMs - now;
            if (state.phase === 'reveal') near(length, C.REVEAL_DELAY_MS * read, `${mode} reveal`);
            else if (state.phase === 'dice_reveal') near(length, C.DICE_REVEAL_DELAY_MS * read, `${mode} count`);
            else if (state.phase === 'phone_result') near(length, (state.phoneResult.hitBomb ? C.PHONE_BOMB_DELAY_MS : C.PHONE_SAFE_DELAY_MS) * read, `${mode} phone`);
            else if (state.phase === 'playing' && !state.lastPlay && !state.currentBid) near(length, C.ROUND_INTRO_MS * read + C.TURN_TIMEOUT_MS, `${mode} deal`);
          },
          onEvent: (ev) => {
            if (people.includes(ev.seat) || !(ev.type === 'move' || ev.type === 'phone' || ev.type === 'target')) return;
            const quick = people.length > 0 && outAt >= 0;
            const kind = ev.type === 'move' ? (isCall(ev.move) ? 'call' : 'play') : ev.type;
            const share = quick ? C.WITHOUT_PEOPLE_PACE : 1;
            const think = ev.thinkMs + (quick && ev.firstOfRound ? Math.round(C.ROUND_INTRO_MS * (1 - C.WITHOUT_PEOPLE_READING)) : 0);
            assert.ok(think >= L[kind].min * share - 2 && think <= L[kind].max * share + 2, `${mode} ${kind} with ${quick ? 'nobody' : 'a person'} left: ${think} ms`);
          },
        });
        if (people.length < 2 && outAt >= 0) rest[people.length ? 'person' : 'bot'].push(done.durationMs - (outAt - start));
      }
    }
  }
  R.setRng(null);
  assert.ok(lost > 150, `people lost only ${lost} times`);
  const [before, after] = [median(rest.bot) / 1000, median(rest.person) / 1000];
  console.log(`        from the loss of seat 0 to the end, median: ${before.toFixed(0)} s at the usual pace, ${after.toFixed(0)} s when that was the last person`);
  assert.ok(after < before * 0.15, `the rest takes ${after} s, ${before} s before`);
});

console.log('acts and emotes');
const NEEDS_TARGET = new Set(['look_seat', 'stare', 'peek_neighbor', 'lean_in', 'tap_table', 'smirk']);
check('every cue uses the fixed vocabulary and carries nothing else', () => {
  const acts = new Set(PR.SEAT_ACTS);
  const emojis = new Set(C.QUICK_EMOJIS);
  const lineKeys = new Set(B.BOT_LINE_KEYS);
  const allowed = new Set(['atMs', 'seat', 'gen', 'kind', 'act', 'targetSeat', 'durMs', 'intensity', 'emoji', 'lineKey', 'level', 'now']);
  assert.ok(full.cues.length > 20_000, `too few cues: ${full.cues.length}`);
  for (const c of full.cues) {
    for (const k of Object.keys(c)) assert.ok(allowed.has(k), `unexpected field ${k}`);
    assert.ok(c.seat >= 0 && c.seat < 4);
    if (c.kind === 'act') {
      assert.ok(acts.has(c.act), `unknown act ${c.act}`);
      assert.ok(c.targetSeat === null || (Number.isInteger(c.targetSeat) && c.targetSeat >= 0 && c.targetSeat < 4 && c.targetSeat !== c.seat), `bad target ${c.targetSeat} for ${c.act}`);
      if (NEEDS_TARGET.has(c.act)) assert.ok(c.targetSeat !== null, `${c.act} without a target`);
      assert.ok(Number.isInteger(c.durMs) && c.durMs >= 200 && c.durMs <= 8_000, `bad duration ${c.durMs}`);
      assert.ok(c.intensity >= 0.1 && c.intensity <= 1);
    } else if (c.kind === 'emoji') {
      assert.ok(emojis.has(c.emoji), `emoji ${c.emoji} is not a quick emoji`);
    } else if (c.kind === 'mutter') {
      for (const k of ['act', 'targetSeat', 'durMs', 'intensity', 'emoji', 'lineKey']) assert.equal(c[k], undefined, `a mutter cue with ${k}`);
    } else {
      assert.equal(c.kind, 'chat');
      assert.ok(lineKeys.has(c.lineKey), `unknown line ${c.lineKey}`);
    }
  }
  assert.ok(B.botEmojisAreQuickEmojis());
  const seen = new Set(full.cues.filter((c) => c.kind === 'act').map((c) => c.act));
  for (const a of PR.SEAT_ACTS) {
    if (a === 'tap_table') continue; // only aimed at a slow person, and there is none in these matches
    assert.ok(seen.has(a), `act ${a} never happened`);
  }
});

check('a line under the breath never comes in the last 1.5 s before the move or the message opened', () => {
  const gaps = full.mutterGaps;
  assert.ok(gaps.length > 300, `too few: ${gaps.length}`);
  const least = Math.min(...gaps);
  assert.ok(least >= 1500, `one came ${least} ms before the move`);
  console.log(`        ${gaps.length} cues, at least ${least} ms before the move, median ${median(gaps)} ms`);
});

check('every spoken line exists in Chinese and in English', () => {
  for (const key of B.BOT_LINE_KEYS) {
    assert.ok(I18N.zh.botLines[key], `zh line ${key} missing`);
    assert.ok(I18N.en.botLines[key], `en line ${key} missing`);
  }
  assert.deepEqual(Object.keys(I18N.zh.botLines).sort(), [...B.BOT_LINE_KEYS].sort(), 'zh botLines and BOT_LINE_KEYS differ');
  assert.deepEqual(Object.keys(I18N.en.botLines).sort(), [...B.BOT_LINE_KEYS].sort(), 'en botLines and BOT_LINE_KEYS differ');
});

check('emoji are not spam: a pause after anything the same bot sent, a cap per match', () => {
  assert.ok(full.emoteGaps.length > 200, `too few emote pairs: ${full.emoteGaps.length}`);
  assert.ok(Math.min(...full.emoteGaps) >= B.BOT_EMOTE_COOLDOWN_MS, `shortest gap ${Math.min(...full.emoteGaps)} ms`);
  assert.ok(full.emotesPerSeatMax <= B.BOT_EMOTE_CAP_PER_MATCH, `one bot sent ${full.emotesPerSeatMax} emotes`);
  const emotes = full.cues.filter((c) => c.kind === 'emoji').length;
  const perMatch = emotes / full.matches;
  assert.ok(perMatch >= 3 && perMatch <= 20, `emoji per match at a table of four bots: ${perMatch.toFixed(1)}`);
});

check('they talk: one at a time, nobody twice in a row unless spoken to, a line about every half minute', () => {
  const { gaps, own, twice, perSeatMax } = full.lines;
  assert.ok(gaps.length > 2000, `too few lines: ${gaps.length}`);
  assert.ok(Math.min(...gaps) >= B.BOT_LINE_GAP_SHORT_MS, `two lines ${Math.min(...gaps)} ms apart`);
  assert.ok(Math.min(...own) >= B.BOT_LINE_GAP_SHORT_MS, `a line ${Math.min(...own)} ms after something of the same bot`);
  assert.equal(twice, 0, 'somebody spoke twice in a row without being spoken to');
  assert.ok(perSeatMax <= B.BOT_LINE_CAP_PER_MATCH, `one bot said ${perSeatMax} lines`);
  const every = full.playedMs / 1000 / full.cues.filter((c) => c.kind === 'chat').length;
  assert.ok(every >= 20 && every <= 45, `a line every ${every.toFixed(1)} s at a table of four bots`);
});

check('what is said after a play tells no more than it did: the share of lies behind each line', () => {
  // (the shares before the bots talked more, in 2,400 such matches: nervous 99, 97, 25 and 4 of a hundred by level, bait 55 and 60 at the two high ones)
  const behind = {};
  const last = {};
  P.setBotPace(1);
  for (let m = 0; m < 1200; m += 1) {
    R.setRng(R.mulberry32(88000 + m));
    const level = m % 4;
    runMatch(S, { mode: ['classic', 'devil', 'chaos'][m % 3], levels: [level, level, level, level], chars: [...CHAR_IDS].sort(() => R.rnd() - 0.5).slice(0, 4), onEvent: (ev) => {
      if (ev.type === 'move' && ev.move.action === 'play_cards') last[ev.seat] = !!ev.lie;
      const said = ev.type === 'cue' && ev.cue.kind === 'chat' ? /^(nervous|bait)/.exec(ev.cue.lineKey)?.[1] : null;
      if (said) ((behind[`${said} ${level}`] ??= [0, 0])[last[ev.cue.seat] ? 1 : 0] += 1);
    } });
  }
  const share = (key) => behind[key][1] / (behind[key][0] + behind[key][1]);
  assert.equal(behind['bait 0'] ?? behind['bait 1'], undefined, 'the two low levels do not bait');
  assert.ok(share('nervous 0') > 0.8 && share('nervous 1') > 0.8, `nervous on a lie: ${share('nervous 0')}, ${share('nervous 1')}`);
  assert.ok(share('nervous 3') < 0.12, `level 3 sounds nervous on a lie: ${share('nervous 3')}`);
  for (const key of ['bait 2', 'bait 3']) assert.ok(share(key) > 0.45 && share(key) < 0.66, `${key}: ${Math.round(100 * share(key))} of a hundred were lies`);
});

// Matches of one person and three bots; the person takes `takesMs(seat)` for each move.
function withPerson(mode, matches, takesMs, onEvent, seed = 91000) {
  let asked = '';
  let takes = 0;
  const SP = {
    ...S,
    E: {
      ...E,
      effectiveActionDeadlineMs: (state, actor) => {
        if (actor.bot) return E.effectiveActionDeadlineMs(state, actor);
        const key = `${state.phase}|${state.round}|${state.phaseEnteredMs}|${actor.seat}`;
        if (key !== asked) [asked, takes] = [key, takesMs()];
        const dealing = state.phase === 'playing' && !state.lastPlay && !state.currentBid ? C.ROUND_INTRO_MS : 0;
        return Math.min(E.effectiveActionDeadlineMs(state, actor), state.phaseEnteredMs + dealing + takes);
      },
    },
  };
  let played = 0;
  P.setBotPace(1);
  for (let m = 0; m < matches; m += 1) {
    R.setRng(R.mulberry32(seed + m));
    let state = null;
    let outAt = Infinity;
    const chars = [...CHAR_IDS].sort(() => R.rnd() - 0.5).slice(0, 4);
    const start = 1_700_000_000_000;
    const done = runMatch(SP, {
      mode,
      levels: [1, m % 4, (m + 1) % 4, (m + 2) % 4],
      chars,
      people: [0],
      startMs: start,
      beforeSync: (now, _dir, at) => {
        state = now;
        if (!now.seats[0].alive && outAt === Infinity) outAt = at;
      },
      onEvent: (ev) => onEvent(ev, state, ev.now < outAt, m),
    });
    played += Math.min(outAt, start + done.durationMs) - start;
  }
  R.setRng(null);
  return played;
}

check('with a person at the table: a line every 30 to 40 s in each mode, and no occasion that wears out', () => {
  const human = R.mulberry32(5);
  for (const mode of [...MODES, 'items']) {
    const n = {};
    let all = 0;
    const played = withPerson(mode, 100, () => 6_000 + 10_000 * human(), (ev, _state, alive) => {
      if (ev.type !== 'cue' || ev.cue.kind !== 'chat' || !alive) return;
      const occasion = ev.cue.lineKey.replace(/_\d+$/, '');
      n[occasion] = (n[occasion] ?? 0) + 1;
      all += 1;
    });
    const every = played / 1000 / all;
    assert.ok(every >= 30 && every <= 40, `${mode}: a line every ${every.toFixed(1)} s`);
    for (const occasion of ['stare_back', 'round']) assert.ok(n[occasion] / all < 0.17, `${mode}: ${occasion} is ${Math.round((100 * n[occasion]) / all)} of a hundred lines`);
  }
});

check('a remark about somebody else’s play, bid or item: only from one that has no part in it, and only what all could see', () => {
  const heard = {};
  let made = null; // the last play or bid
  let row = [0, 0];
  let used = null;
  for (const mode of [...MODES, 'items']) {
    // (120 matches: a remark on three cards at once is rare enough that 60 heard it fewer than five times with some seeds)
    withPerson(mode, 120, () => 3_000, (ev, state) => {
      if (ev.type === 'move' && (ev.move.action === 'play_cards' || ev.move.action === 'dice_bid')) {
        const many = ev.move.action === 'dice_bid' ? ev.move.quantity : ev.cards;
        row = ev.firstOfRound || row[0] !== many ? [many, 1] : [many, row[1] + 1];
        made = { seat: ev.seat, many, times: row[1], quick: ev.seat === 0 };
      }
      if (ev.type === 'move' && ev.move.action === 'use_item') used = { seat: ev.seat, target: ev.move.use.targetSeat ?? null };
      if (ev.type === 'save') used = { seat: ev.seat, target: ev.use.targetSeat ?? null };
      if (ev.type !== 'cue' || ev.cue.kind !== 'chat') return;
      const { seat, lineKey } = ev.cue;
      const occasion = lineKey.replace(/_\d+$/, '');
      if (!/^(see_(many|same|fast|item)|bid_high)$/.test(occasion)) return;
      heard[occasion] = (heard[occasion] ?? 0) + 1;
      assert.ok(state.seats[seat].bot && state.seats[seat].alive, `${lineKey} from seat ${seat}`);
      if (occasion === 'see_item') {
        assert.ok(used.target !== null && seat !== used.seat && seat !== used.target, `${lineKey} from one that has to do with it`);
        return;
      }
      assert.ok(seat !== made.seat && seat !== state.turnSeat, `${lineKey} from the one that played or has to play`);
      if (occasion === 'see_many') assert.equal(made.many, 3);
      if (occasion === 'see_same') assert.equal(made.times, 3);
      if (occasion === 'see_fast') assert.ok(made.quick);
      if (occasion === 'bid_high') assert.ok(made.many * 3 > state.seats.filter((s) => s.alive).length * C.DICE_COUNT, `${made.many} is no high bid`);
    });
  }
  for (const occasion of ['see_many', 'see_same', 'see_fast', 'see_item', 'bid_high']) assert.ok(heard[occasion] >= 5, `${occasion}: ${heard[occasion] ?? 0} heard`);
});

check('a remark about somebody else’s play does not say whether it was a lie', () => {
  const plays = {}; // by kind: [plays, lies] without a remark, and with one
  const human = R.mulberry32(6);
  for (const mode of ['classic', 'devil', 'items']) {
    let row = [0, 0];
    let open = null;
    const close = () => {
      if (open) {
        const count = (plays[open.kind] ??= [[0, 0], [0, 0]])[open.said ? 1 : 0];
        count[0] += 1;
        count[1] += open.lie ? 1 : 0;
      }
      open = null;
    };
    withPerson(mode, 400, () => 2_000 + 12_000 * human(), (ev, state) => {
      if (ev.type === 'move') close();
      if (ev.type === 'move' && ev.move.action === 'play_cards') {
        row = ev.firstOfRound || row[0] !== ev.cards ? [ev.cards, 1] : [ev.cards, row[1] + 1];
        const kind = ev.cards === 3 ? 'see_many' : ev.seat === 0 && ev.thinkMs < B.BOT_FAST_PLAY_MS ? 'see_fast' : row[1] === 3 ? 'see_same' : null;
        // (only where somebody could have said something: with two left there is nobody who has no part in it)
        const next = E.nextActiveSeat(state, ev.seat);
        if (kind && state.seats.some((o) => o.bot && o.alive && !o.away && o.seat !== ev.seat && o.seat !== next)) open = { kind, lie: !!ev.lie, said: false };
      }
      if (ev.type === 'cue' && open && ev.cue.lineKey?.startsWith(`${open.kind}_`)) open.said = true;
    });
  }
  for (const [kind, [without, by]] of Object.entries(plays)) {
    assert.ok(by[0] > 30, `${kind}: ${by[0]} remarks`);
    const gap = by[1] / by[0] - without[1] / without[0];
    const noise = Math.sqrt(0.25 / by[0] + 0.25 / without[0]);
    assert.ok(Math.abs(gap) < 0.03 + 3 * noise, `${kind}: ${Math.round((100 * by[1]) / by[0])} of a hundred were lies with a remark, ${Math.round((100 * without[1]) / without[0])} without`);
  }
  assert.deepEqual(Object.keys(plays).sort(), ['see_fast', 'see_many', 'see_same']);
});

check('acts follow the level: weak players peek and fidget, strong ones stare', () => {
  const rate = (lv, act) => {
    const mine = full.cues.filter((c) => c.kind === 'act' && c.level === lv);
    return mine.filter((c) => c.act === act).length / Math.max(1, mine.length);
  };
  assert.ok(rate(0, 'peek_neighbor') > rate(3, 'peek_neighbor') * 2, `peeks: L0 ${rate(0, 'peek_neighbor')}, L3 ${rate(3, 'peek_neighbor')}`);
  assert.ok(rate(3, 'stare') > rate(0, 'stare') * 3, `stares: L0 ${rate(0, 'stare')}, L3 ${rate(3, 'stare')}`);
  assert.ok(rate(0, 'fidget') > rate(3, 'fidget'), `fidget: L0 ${rate(0, 'fidget')}, L3 ${rate(3, 'fidget')}`);
});

check('only the two top levels stage false tells; the two low levels show what they feel', () => {
  const staged = (lv) => full.moves.filter((m) => m.level === lv && m.staged).length;
  assert.equal(staged(0), 0);
  assert.equal(staged(1), 0);
  assert.ok(staged(2) > 20, `level 2 staged ${staged(2)}`);
  assert.ok(staged(3) > staged(2) / 4, `level 3 staged ${staged(3)}`);
  const nervousOnLie = (lv) => {
    const lies = full.moves.filter((m) => m.level === lv && m.action === 'play_cards' && m.lie);
    return lies.filter((m) => m.display === 'nervous').length / Math.max(1, lies.length);
  };
  assert.ok(nervousOnLie(0) > 0.6, `level 0 looks nervous on ${Math.round(nervousOnLie(0) * 100)}% of its lies`);
  assert.ok(nervousOnLie(3) < 0.15, `level 3 looks nervous on ${Math.round(nervousOnLie(3) * 100)}% of its lies`);
});

check('the top level plans: deliberate bluffs and traps happen there and not at the bottom', () => {
  const n = (lv, intent) => full.moves.filter((m) => m.level === lv && m.intent === intent).length;
  assert.equal(n(0, 'bluff_planned') + n(1, 'bluff_planned'), 0);
  assert.equal(n(0, 'trap') + n(1, 'trap'), 0);
  assert.ok(n(3, 'bluff_planned') > 50, `level 3 planned bluffs: ${n(3, 'bluff_planned')}`);
  assert.ok(n(3, 'trap') > 50, `level 3 traps: ${n(3, 'trap')}`);
});

check('every act has a pose for clients that only know poses', () => {
  for (const act of PR.SEAT_ACTS) {
    const f = B.actToPose({ atMs: 0, seat: 1, gen: 0, kind: 'act', act, targetSeat: 2, durMs: 1000, intensity: 0.5 }, 123);
    assert.ok(f, `no pose for ${act}`);
    assert.ok(f.yaw >= -1.35 && f.yaw <= 1.35 && f.pitch >= -0.65 && f.pitch <= 0.55 && f.lean >= -0.25 && f.lean <= 0.45, `pose out of range for ${act}`);
    assert.ok(['none', 'nod', 'shake', 'stare', 'shrug', 'taunt'].includes(f.gesture));
    assert.equal(f.ts, 123);
  }
  const peek = B.actToPose({ atMs: 0, seat: 0, gen: 0, kind: 'act', act: 'peek_neighbor', targetSeat: 1, durMs: 1, intensity: 1 }, 1);
  assert.equal(peek.lookAtSeat, 1);
  assert.ok(peek.lean > 0.3 && Math.abs(peek.yaw) > 0.8, 'a peek leans toward the neighbour');
});

console.log('hidden information');
check('a bot decides and acts the same whatever the cards it cannot see (others’ hands, the pile, the overtime message)', () => {
  const leak = collect(1, 14, true, [...MODES, 'items']);
  assert.ok(leak.leakChecks > 3_000, `too few checks: ${leak.leakChecks}`);
  assert.equal(leak.leakFailures.length, 0, leak.leakFailures.join('\n'));
});

check('the table memory only counts what everyone saw', () => {
  R.setRng(R.mulberry32(77));
  const res = runMatch(S, { mode: 'classic', levels: [0, 1, 2, 3], chars: CHAR_IDS.slice(0, 4) });
  R.setRng(null);
  let calls = 0;
  for (const s of res.state.seats) {
    assert.ok((s.callsMade ?? 0) <= (s.callOpps ?? 0), `seat ${s.seat}: more calls than chances`);
    calls += s.callsMade ?? 0;
    assert.ok(E.observedCallRate(s) > 0 && E.observedCallRate(s) < 1);
  }
  assert.ok(calls > 3, 'calls were counted');
});

console.log(failures === 0 ? '\nALL BOT BEHAVIOUR CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
