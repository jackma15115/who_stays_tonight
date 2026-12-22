#!/usr/bin/env node
/**
 * The rules of the item mode as cases, written once for both backends:
 *   node scripts/write_item_cases.mjs   → go-server/internal/engine/testdata/item_cases.json
 * read by scripts/test_item_mode.mjs (shared/gameEngine.ts) and items_test.go. The rules: docs/redesign/item-mode-rules.md.
 *
 * A case: a table in the middle of a match, then steps. A step does something (and names the refusal it expects, if any),
 * or looks: `see` names what has to be so; what it does not name is not looked at.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [P, D, R, J] = ['PRD', 'DDL', 'REPORT', 'JOKER'];
const hand = (...cards) => cards;
const H = [hand(P, D, R, J, P), hand(P, P, D, D, R), hand(D, D, R, R, J), hand(P, D, R, R, R)];
const cases = [];
/** `table`: hands, items, opened (how many messages each has open, from the first of WORK_APPS), bomb (place of the bad one), out, target, turn, round, bots */
const add = (item, name, table, ...steps) =>
  cases.push({ item, name, table: { hands: H, items: [[], [], [], []], opened: [0, 0, 0, 0], bomb: [6, 6, 6, 6], out: [], target: P, turn: 0, round: 2, ...table }, steps });
const use = (seat, item, more = {}) => ({ do: 'use', seat, item, ...more });
const play = (seat, cards, more = {}) => ({ do: 'play', seat, cards, ...more });
const call = (seat, more = {}) => ({ do: 'call', seat, ...more });
/** the time of a reveal, a result or a phase of the item mode is over */
const on = (times = 1) => ({ do: 'on', times });
const open = (seat, app, more = {}) => ({ do: 'open', seat, app, ...more });
const see = (what) => ({ do: 'see', ...what });
const no = (error) => ({ error });
const hold = (seat, ...items) => [0, 1, 2, 3].map((s) => (s === seat ? items : []));

// ---------------- 怪果
add('fruit', 'shows the whole hand to the user only, and everybody that it was used on whom', { items: hold(0, 'fruit') },
  use(0, 'fruit', { target: 2 }),
  see({ peek: [H[2], null, null, null], peekSeat: 2, event: { item: 'fruit', seats: [0], target: 2 }, counts: [0, 0, 0, 0], used: ['fruit', null, null, null], phase: 'playing', turn: 0, left: 48000 }));
add('fruit', 'the loser who has used it opens two', { items: hold(0, 'fruit') },
  use(0, 'fruit', { target: 1 }), play(0, [1]), call(1), see({ phase: 'reveal', loser: 0, queue: [0, 0] }),
  on(), see({ phase: 'phone_check', punished: 0, queue: [0] }), open(0, 0), on(), see({ phase: 'phone_check', punished: 0, queue: [] }), open(0, 1), on(), see({ phase: 'playing', turn: 0, round: 3, peek: [null, null, null, null] }));
add('fruit', 'one more for everybody who is out: four with two at the table', { items: hold(0, 'fruit'), out: [1, 3] },
  use(0, 'fruit', { target: 2 }), play(0, [1]), call(2), see({ queue: [0, 0, 0, 0] }));
add('fruit', 'stops when the overtime message comes up', { items: hold(0, 'fruit'), out: [3], bomb: [1, 6, 6, 6] },
  use(0, 'fruit', { target: 1 }), play(0, [1]), call(1), see({ queue: [0, 0, 0] }), on(), open(0, 0), on(), open(0, 1), see({ alive: [false, true, true, false] }), on(), see({ phase: 'playing', turn: 1, round: 3 }));
add('fruit', 'costs nothing when somebody else loses', { items: hold(0, 'fruit') },
  use(0, 'fruit', { target: 1 }), play(0, [0]), call(1), see({ queue: [1] }));
add('fruit', 'only on another one at the table who has cards', { items: hold(0, 'fruit'), hands: [H[0], [], H[2], H[3]], out: [3] },
  use(0, 'fruit', { target: 0, ...no('not on this one') }), use(0, 'fruit', { target: 1, ...no('not on this one') }), use(0, 'fruit', { target: 3, ...no('not on this one') }), use(0, 'fruit', no('not on this one')), see({ counts: [1, 0, 0, 0], event: null }));

// ---------------- 厕纸
add('tissue', 'whoever is away gets no cards, no turn and no punishment, and nothing can be used on them', { items: [['tissue'], ['boss_call'], [], []] },
  { do: 'round', first: 0 }, see({ phase: 'item_break', left: 6000, handCounts: [0, 0, 0, 0] }), { do: 'break', seat: 0, on: true }, see({ onBreak: [true, false, false, false], event: null, counts: [1, 1, 0, 0] }),
  on(), see({ phase: 'playing', away: [true, false, false, false], handCounts: [0, 5, 5, 5], turn: 1, event: { item: 'tissue', seats: [0], target: null }, counts: [0, 1, 0, 0], used: ['tissue', null, null, null], onBreak: [false, false, false, false] }),
  use(1, 'boss_call', { target: 0, ...no('not on this one') }), play(1, [0]), see({ turn: 2 }), play(2, [0]), see({ turn: 3 }), play(3, [0]), see({ turn: 1 }));
add('tissue', 'is back in the round after', { items: hold(0, 'tissue'), round: 4 },
  { do: 'round', first: 1 }, { do: 'break', seat: 0, on: true }, on(), { do: 'deal', hands: [[], [D], [P], [P]], target: P }, play(1, [0]), call(2), on(), open(1, 0), on(), see({ phase: 'playing', round: 6, away: [false, false, false, false], turn: 1 }));
add('tissue', 'a choice can be taken back', { items: hold(0, 'tissue') },
  { do: 'round', first: 0 }, { do: 'break', seat: 0, on: true }, { do: 'break', seat: 0, on: false }, on(), see({ away: [false, false, false, false], counts: [1, 0, 0, 0], event: null, turn: 0 }));
add('tissue', 'too few left at the table: nobody gets away, and it is used up all the same', { items: [['tissue'], ['tissue', 'jammer'], [], []], out: [3] },
  { do: 'round', first: 0 }, { do: 'break', seat: 0, on: true }, { do: 'break', seat: 1, on: true }, on(),
  see({ away: [false, false, false, false], handCounts: [5, 5, 5, 0], counts: [0, 1, 0, 0], used: ['tissue', 'tissue', null, null], event: { item: 'tissue', seats: [0, 1], target: null, void: true }, turn: 0 }));
add('tissue', 'three of four go: nobody gets away', { items: [['tissue'], ['tissue'], ['tissue'], []] },
  { do: 'round', first: 0 }, { do: 'break', seat: 0, on: true }, { do: 'break', seat: 1, on: true }, { do: 'break', seat: 2, on: true }, on(), see({ away: [false, false, false, false], turn: 0, counts: [0, 0, 0, 0], event: { item: 'tissue', seats: [0, 1, 2], target: null, void: true } }));
add('tissue', 'two of four go: both are away', { items: [['tissue'], ['tissue'], ['tissue'], []] },
  { do: 'round', first: 0 }, { do: 'break', seat: 0, on: true }, { do: 'break', seat: 1, on: true }, on(), see({ away: [true, true, false, false], turn: 2, counts: [0, 0, 1, 0] }));
add('tissue', 'with two people there is no such choice', { items: hold(0, 'tissue'), out: [2, 3] },
  { do: 'round', first: 0 }, see({ phase: 'playing', turn: 0, counts: [1, 0, 0, 0] }), use(0, 'tissue', no('use it before the deal')));
add('tissue', 'the choice is there for the whole table whenever anybody holds anything, whatever it is', { items: hold(2, 'chair') },
  { do: 'round', first: 0 }, see({ phase: 'item_break' }), { do: 'break', seat: 0, on: true, ...no('you do not hold this item') }, { do: 'break', seat: 2, on: true, ...no('you do not hold this item') }, on(), see({ phase: 'playing', turn: 0 }));
add('tissue', 'nobody holds anything: the cards are dealt at once', {}, { do: 'round', first: 0 }, see({ phase: 'playing', turn: 0 }), { do: 'break', seat: 0, on: true, ...no('invalid phase') });

// ---------------- 黑锅
add('pot', 'somebody else opens the message, and the loser begins the next round', { items: hold(0, 'pot') },
  play(0, [1]), call(1), on(), use(0, 'pot', { target: 2 }), see({ phase: 'phone_check', punished: 2, passed: [0], event: { item: 'pot', seats: [0], target: 2 }, left: 28000 }),
  open(0, 0, no('not your phone check')), open(2, 0), see({ opened: [0, 0, 1, 0] }), on(), see({ phase: 'playing', turn: 0, round: 3 }));
add('pot', 'who gets it can hand it on, but not back', { items: [['pot'], [], ['pot'], []] },
  play(0, [1]), call(1), on(), use(0, 'pot', { target: 2 }), use(2, 'pot', { target: 0, ...no('not on this one') }), use(2, 'pot', { target: 3 }), see({ punished: 3, passed: [0, 2] }), open(3, 0), on(), see({ phase: 'playing', turn: 0 }));
add('pot', 'who gets it can use their own 信号屏蔽器', { items: [['pot'], [], ['jammer'], []] },
  play(0, [1]), call(1), on(), use(0, 'pot', { target: 2 }), use(2, 'jammer'), see({ phase: 'item_shown', opened: [0, 0, 0, 0] }), on(), see({ phase: 'playing', turn: 0 }));
add('pot', 'hands on one message of several', { items: [['pot'], ['urge'], [], []], turn: 1 },
  use(1, 'urge'), play(1, [0]), play(2, [0]), play(3, [0]), play(0, [1]), call(1), see({ queue: [0, 0] }), on(), use(0, 'pot', { target: 3 }), open(3, 0), on(), see({ phase: 'phone_check', punished: 0, queue: [], passed: [] }), open(0, 0), on(), see({ opened: [1, 0, 0, 1], turn: 0 }));
add('pot', 'the one who gets the overtime message for somebody is out; the last one left wins at once', { items: [['pot'], ['urge'], [], []], out: [2, 3], bomb: [6, 0, 6, 6], turn: 1 },
  use(1, 'urge'), play(1, [0]), play(0, [1]), call(1), see({ queue: [0, 0] }), on(), use(0, 'pot', { target: 1 }), open(1, 0), see({ alive: [true, false, false, false] }), on(), see({ phase: 'ended', winner: 0 }));
add('pot', 'only when it is one\'s own message', { items: [['pot'], ['pot'], [], []] },
  use(0, 'pot', { target: 1, ...no('not your phone check') }), play(0, [1]), call(1), on(), use(1, 'pot', { target: 2, ...no('not your phone check') }), use(0, 'pot', { target: 0, ...no('not on this one') }), see({ punished: 0 }));

// ---------------- 信号屏蔽器
add('jammer', 'one message less', { items: hold(0, 'jammer') },
  play(0, [1]), call(1), on(), use(0, 'jammer'), see({ phase: 'item_shown', left: 2600, event: { item: 'jammer', seats: [0], target: null } }), on(), see({ phase: 'playing', turn: 0, round: 3, opened: [0, 0, 0, 0] }));
add('jammer', 'only one of several', { items: [['jammer'], [], [], ['urge']], turn: 3 },
  use(3, 'urge'), play(3, [0]), play(0, [1]), call(1), see({ queue: [0, 0] }), on(), use(0, 'jammer'), on(), see({ phase: 'phone_check', punished: 0, queue: [] }), use(0, 'jammer', no('you do not hold this item')));
add('jammer', 'not after another item in the same round', { items: hold(0, 'chair', 'jammer') },
  use(0, 'chair'), play(0, [1]), call(3), on(), use(0, 'jammer', no('one item a round')), open(0, 0), on(), see({ phase: 'item_break', counts: [1, 0, 0, 0] }));

// ---------------- 公章
add('stamp', 'the next one cannot call, only play on; the play after can be called again', { items: hold(0, 'stamp') },
  play(0, [1], { stamp: true }), see({ stamped: true, event: { item: 'stamp', seats: [0], target: null }, used: ['stamp', null, null, null], turn: 1, lastPlay: { seat: 0, count: 1, target: P } }), call(1, no('this play is stamped')), play(1, [2]), see({ stamped: false }), call(2), see({ phase: 'reveal', loser: 1 }));
add('stamp', 'not where nobody else has cards left: the rules have that play called', { items: hold(0, 'stamp'), hands: [[D, D], [], [], []] },
  play(0, [0], { stamp: true, ...no('nobody could play on') }), see({ handCounts: [2, 0, 0, 0], counts: [1, 0, 0, 0] }), play(0, [0]), see({ phase: 'reveal', loser: 0 }));
add('stamp', 'only by who holds it, and only with a play', { items: hold(1, 'stamp') },
  play(0, [0], { stamp: true, ...no('you do not hold this item') }), play(0, [0]), use(1, 'stamp', no('use it with a play')), play(1, [0, 1], { stamp: true }), see({ turn: 2, stamped: true, pile: 3 }));

// ---------------- 需求变更单
add('change', 'what lies on the table keeps the card it was laid as', { items: hold(1, 'change'), hands: [[P, D], [D, D, P], H[2], H[3]] },
  play(0, [0]), use(1, 'change', { card: D }), see({ target: D, event: { item: 'change', seats: [1], target: null, card: D }, lastPlay: { seat: 0, count: 1, target: P }, turn: 1 }), call(1), see({ loser: 1, lie: false, revealTarget: P }));
add('change', 'what is laid after it goes by the new one', { items: hold(1, 'change'), hands: [[P, D], [D, D, P], H[2], H[3]] },
  play(0, [0]), use(1, 'change', { card: D }), play(1, [2]), call(2), see({ loser: 1, lie: true, revealTarget: D }));
add('change', 'one of the other two', { items: hold(0, 'change') },
  use(0, 'change', { card: P, ...no('pick another card') }), use(0, 'change', { card: J, ...no('pick another card') }), use(0, 'change', no('pick another card')), see({ target: P, counts: [1, 0, 0, 0], event: null }));

// ---------------- 碎纸机
add('shredder', 'the card is gone and nobody is told which', { items: hold(0, 'shredder') },
  use(0, 'shredder', { index: 1 }), see({ hands: [[P, R, J, P], H[1], H[2], H[3]], pile: 0, event: { item: 'shredder', seats: [0], target: null }, turn: 0 }), play(0, [1]), see({ turn: 1, pile: 1 }));
add('shredder', 'not the last card, and only a card that is there', { items: [['shredder'], ['shredder'], [], []], hands: [[D], H[1], H[2], H[3]] },
  use(0, 'shredder', { index: 0, ...no('your last card has to be played') }), play(0, [0]), use(1, 'shredder', { index: 5, ...no('no such card') }), use(1, 'shredder', no('no such card')), see({ counts: [1, 1, 0, 0] }));

// ---------------- 老板来电
add('boss_call', 'two safe messages are read, never the overtime one', { items: hold(0, 'boss_call'), opened: [0, 0, 3, 0], bomb: [6, 6, 4, 6] },
  use(0, 'boss_call', { target: 2 }), see({ opened: [0, 0, 5, 0], alive: [true, true, true, true], bombUnread: true, event: { item: 'boss_call', seats: [0], target: 2, apps: 2 }, turn: 0 }));
add('boss_call', 'two always stay unread: with three only one goes', { items: hold(0, 'boss_call'), opened: [0, 4, 0, 0] },
  use(0, 'boss_call', { target: 1 }), see({ opened: [0, 5, 0, 0], bombUnread: true, event: { item: 'boss_call', seats: [0], target: 1, apps: 1 } }));
add('boss_call', 'not on somebody with two unread, nor on oneself', { items: hold(0, 'boss_call'), opened: [0, 5, 5, 5] },
  use(0, 'boss_call', { target: 1, ...no('nobody to use it on') }), see({ counts: [1, 0, 0, 0] }));
add('boss_call', 'not on somebody with two unread while there are others', { items: hold(0, 'boss_call'), opened: [0, 5, 0, 0] },
  use(0, 'boss_call', { target: 1, ...no('not on this one') }), use(0, 'boss_call', { target: 0, ...no('not on this one') }), see({ counts: [1, 0, 0, 0] }));

// ---------------- 转椅
add('chair', 'the other way round for the rest of the round', { items: hold(0, 'chair') },
  use(0, 'chair'), see({ turnDir: -1, turn: 0 }), play(0, [0]), see({ turn: 3 }), play(3, [0]), see({ turn: 2 }), play(2, [0]), see({ turn: 1 }), play(1, [0]), call(0), see({ loser: 0 }), on(), open(0, 0), on(), see({ turnDir: 1, round: 3, phase: 'playing', turn: 0 }));
add('chair', 'twice is the old way again, and those without cards are passed over', { items: [['chair'], [], ['chair'], []], hands: [H[0], H[1], H[2], []] },
  use(0, 'chair'), play(0, [0]), see({ turn: 2 }), use(2, 'chair'), see({ turnDir: 1 }), play(2, [0]), see({ turn: 0 }));

// ---------------- 催办单
add('urge', 'whoever loses the round opens one more, the user too', { items: hold(0, 'urge') },
  use(0, 'urge'), see({ urges: 1, event: { item: 'urge', seats: [0], target: null } }), play(0, [1]), call(1), see({ queue: [0, 0] }));
add('urge', 'two of them add up, and with 怪果 too', { items: [['fruit'], ['urge'], ['urge'], []], turn: 1 },
  use(1, 'urge'), play(1, [0]), use(2, 'urge'), play(2, [4]), play(3, [0]), use(0, 'fruit', { target: 1 }), play(0, [1]), call(1), see({ urges: 2, queue: [0, 0, 0, 0] }));
add('urge', 'is over with the round', { items: hold(0, 'urge') },
  use(0, 'urge'), play(0, [0]), call(1), see({ queue: [1, 1] }), on(), open(1, 0), on(), open(1, 1), on(), see({ phase: 'playing', urges: 0, round: 3, turn: 1 }));

// ---------------- held, handed out, used
add('any', 'one item a round for each', { items: hold(0, 'chair', 'urge') },
  use(0, 'chair'), use(0, 'urge', no('one item a round')), see({ counts: [1, 0, 0, 0], left: 48000 }));
add('any', 'on one\'s own turn, and what one holds', { items: hold(1, 'chair') },
  use(1, 'chair', no('not your turn')), use(0, 'chair', no('you do not hold this item')), use(0, 'tea', no('no items in this mode')));
add('any', 'after an item the play before can still be called', { items: hold(1, 'urge') },
  play(0, [1]), use(1, 'urge'), call(1), see({ loser: 0, queue: [0, 0] }));
add('any', 'everybody gets one as rounds 1, 4 and 7 begin; no more than two are kept', { items: [['pot', 'jammer'], ['urge'], [], ['chair', 'urge']], round: 3 },
  { do: 'round', first: 0 }, see({ phase: 'item_discard', counts: [3, 2, 1, 3], left: 15000, round: 4 }), { do: 'drop', seat: 1, index: 0, ...no('nothing to drop') }, { do: 'drop', seat: 0, index: 3, ...no('no such item') },
  { do: 'drop', seat: 0, index: 1 }, see({ phase: 'item_discard', counts: [2, 2, 1, 3], firstItems: ['pot', 'urge', null, 'chair'] }), { do: 'drop', seat: 0, index: 0, ...no('nothing to drop') }, { do: 'drop', seat: 3, index: 0 }, see({ phase: 'item_break', left: 9000, counts: [2, 2, 1, 2], firstItems: ['pot', 'urge', null, 'urge'] }));
add('any', 'time is up: the new one goes', { items: hold(0, 'pot', 'jammer'), round: 6 },
  { do: 'round', first: 0 }, on(), see({ phase: 'item_break', items0: ['pot', 'jammer'], counts: [2, 1, 1, 1], round: 7 }));
add('any', 'an AI player drops one at once', { items: hold(0, 'pot', 'jammer'), round: 3, bots: [0] },
  { do: 'round', first: 0 }, see({ phase: 'item_break', counts: [2, 1, 1, 1] }));
add('any', 'nothing new in between', { items: hold(0, 'pot'), round: 4 }, { do: 'round', first: 0 }, see({ round: 5, counts: [1, 0, 0, 0], phase: 'item_break', left: 6000 }));
add('any', 'who is out loses what they held', { items: hold(0, 'pot', 'urge'), bomb: [0, 6, 6, 6] },
  play(0, [1]), call(1), on(), open(0, 0), see({ counts: [0, 0, 0, 0], alive: [false, true, true, true] }));

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'go-server', 'internal', 'engine', 'testdata', 'item_cases.json');
fs.writeFileSync(out, `{\n  "note": "Written by scripts/write_item_cases.mjs. Do not edit by hand.",\n  "cases": [\n${cases.map((c) => '    ' + JSON.stringify(c)).join(',\n')}\n  ]\n}\n`);
console.log(`wrote ${out} (${cases.length} cases, ${cases.reduce((n, c) => n + c.steps.length, 0)} steps)`);
