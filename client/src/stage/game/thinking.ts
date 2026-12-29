import { PHONE_CHECK_TIMEOUT_MS, TURN_TIMEOUT_MS, type WorkAppId } from '../../../../shared/constants.ts';
import type { PublicGameState } from '../../../../shared/protocol.ts';
import type { Aside } from '../Performer.ts';
import { APPS } from './apps.ts';
import { mutterLines, type MutterKind } from '../../talk/mutters.ts';

/** What the page lends to show it with. Seats are the match's; `at` gives the table's. */
export interface ThinkingHost {
  /** the server's time (milliseconds) */
  now(): number;
  state(): PublicGameState | null;
  at(seat: number): number;
  aside(k: number, act: Aside, seconds: number, target: number | null): boolean;
  /** the thumb over the messages on the phone that seat `k` holds up: the one it is over (null: lifted), the list pulled by so much */
  thumb(k: number, app: WorkAppId | null, drag: number): boolean;
  /** a few words under the breath by match seat `seat` (table seat `k`), with its recording if there is one; whether it came up (not when another bubble is up or due) */
  mutter(k: number, seat: number, text: string, clip: string | null): boolean;
  /** the character at a match seat (its id), and the player's language */
  who(seat: number): string | null;
  lang(): 'zh' | 'en';
  /** whether a line under the breath may not come up now (somebody is saying something, a bubble is due, the player decides), or this seat has said something since then (server time) */
  talking(): boolean;
  said(seat: number, since: number): boolean;
  t(zh: string, en: string): string;
}

/** A long think: beats from about this far in, one every three to four seconds (milliseconds). */
const FIRST = 3000;
const GAP = 3000;
const GAP_MORE = 1000;
/** after a beat, the next waits for it to be over and this much more */
const AFTER = 450;

/** The small set a thinking AI player does by itself: its cards, a card touched, a look at the one before it or at the pile, a sip. */
const CARDS: readonly { act: Aside; w: number; seconds: number }[] = [
  { act: 'look_cards', w: 3, seconds: 1.4 },
  { act: 'sort_cards', w: 2, seconds: 1.8 },
  { act: 'hover_card', w: 1.2, seconds: 1.5 },
  { act: 'look_seat', w: 2, seconds: 1.1 },
  { act: 'look_pile', w: 1.5, seconds: 1.1 },
  { act: 'sip_drink', w: 0.8, seconds: 2 },
];
/** over the dice: the cup, the one before, the plate with the bid, a sip */
const DICE: readonly { act: Aside; w: number; seconds: number }[] = [
  { act: 'look_cards', w: 2, seconds: 1.4 },
  { act: 'look_seat', w: 2, seconds: 1.1 },
  { act: 'look_pile', w: 2.5, seconds: 1.2 },
  { act: 'sip_drink', w: 0.8, seconds: 2 },
];

/** Under the breath, at most once in a long think. Nothing in them says what the cards are. */
const MUTTER: readonly [string, string][] = [
  ['嗯……等一下。', 'Hm. Hang on.'],
  ['我想想。', 'Let me think.'],
  ['这把不好办。', 'Tricky one.'],
  ['别催，在算。', 'No rushing me. Counting.'],
  ['行吧行吧。', 'Fine. Fine.'],
];
const MUTTER_CARDS: readonly [string, string][] = [['刚才出了几张来着……', 'How many was that again…']];
/**
 * How likely a long think has one, and one over the phone before a message is opened. When is the server's (`mutter` cue: 7 to 12 s
 * into a turn's think, 2.6 to 4.2 s after the phone came up, never in the last 1.5 s before the move).
 */
const MUTTER_CHANCE = 0.35;
const PHONE_MUTTER_CHANCE = 0.45;

/**
 * What an AI player shows while it thinks, on top of the acts the server sends with it. On a long think a small beat every three to
 * four seconds, and at most one line under the breath; over its phone the thumb goes along the messages, stops over one, goes on, and
 * the list is pulled a little. Presentation only: the time it takes is the server's. Everything follows from the match, the seat and
 * the server's time (and the acts the server sent, which every page gets), so the pages of a match show the same.
 */
export class Thinking {
  private seed = 0;
  private turn: { key: string; seat: number; start: number; n: number; last: number; until: number; sipped: boolean; muttered: boolean } | null = null;
  private phone: { key: string; k: number; start: number; shown: string; muttered: boolean } | null = null;
  /** for checks: beats made here, lines muttered, moves of the thumb */
  readonly count = { beats: 0, yielded: 0, mutters: 0, thumbs: 0 };

  constructor(private readonly host: ThinkingHost) {}

  /** The think on now (a key for it: a turn, or a phone before a message is opened), null when no AI player thinks: it is over when this changes. */
  get current(): string | null {
    return this.turn?.key ?? this.phone?.key ?? null;
  }

  /**
   * The server's moment for a line under the breath by match seat `seat`, in its turn's think or over its phone: one at most, by a
   * roll fixed for the occasion, and only if nobody is speaking and the one who thinks has said nothing since it began.
   */
  cue(seat: number): void {
    const state = this.host.state();
    const k = this.host.at(seat);
    if (!state || k === 0) return;
    const turn = this.turn?.seat === seat ? this.turn : null;
    const phone = this.phone && state.phase === 'phone_check' && state.punishedSeat === seat ? this.phone : null;
    const it = turn ?? phone;
    if (!it || it.muttered) return;
    it.muttered = true;
    const chance = turn ? MUTTER_CHANCE : PHONE_MUTTER_CHANCE;
    if (this.roll(it.key, 0, turn ? 91 : 94) >= chance || this.host.talking() || this.host.said(seat, it.start)) return;
    this.say(k, seat, turn ? 'think' : 'phone', it.key, turn !== null && state.gameMode !== 'dice');
  }

  /** A line under the breath: the character's own (recorded) by a roll fixed for the occasion, else one of the five said by anybody. */
  private say(k: number, seat: number, kind: MutterKind, key: string, cards: boolean): void {
    const own = mutterLines(this.host.who(seat), this.host.lang(), kind);
    const pick = this.roll(key, 0, 92);
    let said = false;
    if (own.length) {
      const line = own[Math.floor(pick * own.length)];
      said = this.host.mutter(k, seat, line.text, line.clip);
    } else if (kind === 'think') {
      const lines = cards ? [...MUTTER, ...MUTTER_CARDS] : MUTTER;
      const [zh, en] = lines[Math.floor(pick * lines.length)];
      said = this.host.mutter(k, seat, this.host.t(zh, en), null);
    }
    if (said) this.count.mutters += 1;
  }

  match(name: string): void {
    let seed = 0x9747b28c;
    for (let i = 0; i < name.length; i += 1) seed = Math.imul(seed ^ name.charCodeAt(i), 0x01000193);
    this.seed = seed;
  }

  /** An act the server sent for a seat: a beat of its own, which the next one waits for. */
  heard(seat: number, ts: number, durMs: number): void {
    const turn = this.turn;
    if (!turn || turn.seat !== seat || ts < turn.start) return;
    turn.last = Math.max(turn.last, ts);
    turn.until = Math.max(turn.until, ts + durMs);
  }

  update(): void {
    const state = this.host.state();
    this.turnFrame(state);
    this.phoneFrame(state);
  }

  /** 0 to 1, always the same for the same turn, beat and question. */
  private roll(key: string, n: number, what: number): number {
    let x = this.seed ^ Math.imul(n + 1, 0x9e3779b1) ^ Math.imul(what + 1, 0xc2b2ae35);
    for (let i = 0; i < key.length; i += 1) x = Math.imul(x ^ key.charCodeAt(i), 0x01000193);
    x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
    return ((x ^ (x >>> 16)) >>> 0) / 0x100000000;
  }

  private turnFrame(state: PublicGameState | null): void {
    const seat = state?.phase === 'playing' ? state.seats[state.turnSeat] : undefined;
    if (!state || !seat || !seat.bot || !seat.alive || state.deadlineMs <= 0) {
      this.turn = null;
      return;
    }
    const key = `${state.round} ${state.turnSeat} ${state.deadlineMs}`;
    if (this.turn?.key !== key) {
      const start = state.deadlineMs - TURN_TIMEOUT_MS;
      this.turn = { key, seat: seat.seat, start, n: 0, last: start, until: start, sipped: false, muttered: false };
    }
    const turn = this.turn;
    const now = this.host.now();
    const k = this.host.at(seat.seat);
    if (k === 0) return;
    const due = Math.max(turn.last + (turn.n === 0 ? FIRST : GAP) + GAP_MORE * this.roll(key, turn.n, 1), turn.until + AFTER);
    if (now < due) return;
    // (a page that was away does not make up for the beats it missed)
    if (now - due < 1500) {
      const set = (state.gameMode === 'dice' ? DICE : CARDS).filter((one) => one.act !== 'sip_drink' || !turn.sipped);
      const total = set.reduce((sum, one) => sum + one.w, 0);
      let pick = this.roll(key, turn.n, 2) * total;
      const beat = set.find((one) => (pick -= one.w) < 0) ?? set[0];
      if (beat.act === 'sip_drink') turn.sipped = true;
      const before = state.gameMode === 'dice' ? state.currentBid?.seat : state.lastPlay?.seat;
      const target = beat.act === 'look_seat' ? this.host.at(before !== undefined && before !== seat.seat ? before : this.previous(state, seat.seat)) : null;
      this.count[this.host.aside(k, beat.act, beat.seconds, target) ? 'beats' : 'yielded'] += 1;
      turn.until = due + beat.seconds * 1000;
    } else turn.until = now;
    turn.last = due;
    turn.n += 1;
  }

  /** whoever sits before this seat and is still in */
  private previous(state: PublicGameState, seat: number): number {
    for (let i = 1; i < state.seats.length; i += 1) {
      const other = state.seats[(seat - i + state.seats.length) % state.seats.length];
      if (other.alive) return other.seat;
    }
    return seat;
  }

  private phoneFrame(state: PublicGameState | null): void {
    const seat = state?.phase === 'phone_check' && state.punishedSeat !== null ? state.seats[state.punishedSeat] : undefined;
    if (!state || !seat || !seat.bot || state.deadlineMs <= 0) {
      this.phone = null;
      return;
    }
    const key = `${state.round} ${seat.seat} ${state.deadlineMs}`;
    const k = this.host.at(seat.seat);
    if (k === 0) return;
    if (this.phone?.key !== key) this.phone = { key, k, start: state.deadlineMs - PHONE_CHECK_TIMEOUT_MS, shown: '', muttered: false };
    // the thumb's way, cut out of the time since the phone came up: over one message, lifted, over another, the list pulled
    const left = APPS.filter((app) => !seat.checkedApps.includes(app));
    if (!left.length) return;
    let at = state.deadlineMs - PHONE_CHECK_TIMEOUT_MS + 1800;
    const now = this.host.now();
    if (now < at) return;
    let n = 0;
    let length = 0;
    for (; n < 60; n += 1) {
      length = 700 + 1500 * this.roll(key, n, 10);
      if (at + length > now) break;
      at += length;
    }
    const lifted = this.roll(key, n, 11) < 0.22;
    const app = lifted ? null : left[Math.floor(this.roll(key, n, 12) * left.length)];
    const pulled = lifted && this.roll(key, n, 13) < 0.6;
    // (pulled: down a little, held, back, in three steps over the first half second)
    const into = now - at;
    const drag = pulled ? [26, 44, 26, 0][Math.min(3, Math.floor(into / 140))] : 0;
    // (or it stops over one, comes off it, and goes back down on the same one: the more often the fewer are left)
    const doubt = app !== null && length > 1100 && this.roll(key, n, 14) < 0.2 + 0.4 * (1 - (left.length - 1) / (APPS.length - 1));
    const over = doubt && into > length * 0.42 && into < length * 0.68 ? null : app;
    const shown = `${over} ${drag}`;
    if (shown === this.phone.shown) return;
    if (this.host.thumb(k, over, drag)) {
      this.phone.shown = shown;
      this.count.thumbs += 1;
    }
  }
}
