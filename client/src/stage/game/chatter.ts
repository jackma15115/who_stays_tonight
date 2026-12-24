/**
 * Who may have a bubble over their head now. The rules for everything the others say at the table: AI lines (talk/tableTalk.ts),
 * their reactions, lines under the breath (thinking.ts), and what people type (they are never held back). The player's own line
 * beside the button is not counted here.
 *
 * - One bubble of the others at a time. What cannot come up now is dropped, not kept for later: a late line is worse than none.
 *   Only a line that matters (`POINTED`) may wait a little, and only where its caller lets it (tableTalk's patience).
 * - What counts more: a person's (always up) > a line at the player, or about a call or what was turned (`POINTED`) > small
 *   talk and AI reactions (`CHATTER`) > under the breath (`MUTTER`). A line under the breath gives way at once to anything else.
 * - Between two bubbles a quiet of `GAP`.
 * - While the player decides something: one line at most, and nothing under the breath.
 * - While a word of help is up, or waits for a bubble to go: no new bubble but a person's.
 *
 * No imports and no clock of its own: every call says when it is (milliseconds), so it can be checked by itself (scripts/test_chatter.mjs).
 */

export const MUTTER = 0;
export const CHATTER = 1;
export const POINTED = 2;
export const PERSON = 3;
export type Rank = typeof MUTTER | typeof CHATTER | typeof POINTED | typeof PERSON;

/** quiet between two bubbles (milliseconds) */
export const GAP = 3000;
/** how long a line or a reaction stays up (App.tsx keeps it for as long), and a line under the breath */
export const UP_MS = 3500;
export const MUTTER_MS = 2800;

/** Lines that are about the call, what was turned, the phone that follows, or said at somebody (the player among them). */
const POINTED_KEYS = /^(right_call|wrong_call|caught|trapped|phone_safe|phone_self_bomb|phone_other_bomb|pressure|stare_back|turn_slow|see_caught|see_wrong|see_fast|win)_/;

/** How much an AI line counts, by its key (`BOT_EMOTES` in shared/botBehavior.ts). Answers (`to_…`) are small talk. */
export function rankOf(key: string): Rank {
  return POINTED_KEYS.test(key) ? POINTED : CHATTER;
}

export interface Bubble {
  id: string;
  seat: number;
  rank: Rank;
  from: number;
  until: number;
  /** what it says, where it is known (an AI line) */
  text?: string;
}

export type Tip = 'none' | 'waiting' | 'up';

export class Chatter {
  /** the bubbles up now */
  private up: Bubble[] = [];
  /** when the last one that is down went down (cut short ones do not count) */
  private last = -Infinity;
  private tipNow: Tip = 'none';
  /** the decision the player has before them now (a key), and the one in which a line was already up */
  private decide: string | null = null;
  private saidIn: string | null = null;
  /** for checks: what came up, what was dropped, and lines under the breath cut short */
  readonly count = { shown: 0, dropped: 0, cut: 0 };

  private prune(at: number): void {
    for (let i = this.up.length - 1; i >= 0; i -= 1) {
      if (this.up[i].until > at) continue;
      this.last = Math.max(this.last, this.up[i].until);
      this.up.splice(i, 1);
    }
  }

  /** The earliest time something of that rank may come up (now or later); Infinity: not while things stay as they are. */
  when(rank: Rank, at: number): number {
    this.prune(at);
    if (rank === PERSON) return at;
    if (this.tipNow !== 'none') return Infinity;
    if (this.decide !== null && (rank === MUTTER || this.saidIn === this.decide)) return Infinity;
    let from = Math.max(at, this.last + GAP);
    for (const bubble of this.up) if (!(bubble.rank === MUTTER && rank > MUTTER)) from = Math.max(from, bubble.until + GAP);
    return from;
  }

  /** Whether a bubble may come up now; if it may, it is up (for `ms`), and a line under the breath that was in the way is cut. */
  claim(id: string, seat: number, rank: Rank, at: number, ms = UP_MS, text?: string): boolean {
    if (this.when(rank, at) > at) {
      this.count.dropped += 1;
      return false;
    }
    // (a line under the breath that is in the way goes down now: whoever shows it sees that with `isUp`)
    for (const bubble of this.up.filter((other) => other.rank === MUTTER && rank > MUTTER)) {
      this.up.splice(this.up.indexOf(bubble), 1);
      this.count.cut += 1;
    }
    this.up.push({ id, seat, rank, from: at, until: at + ms, text });
    if (rank !== PERSON && this.decide !== null) this.saidIn = this.decide;
    this.count.shown += 1;
    return true;
  }

  /** It went down before its time (the think it was said in is over): the quiet after it begins now. */
  end(id: string, at: number): void {
    const bubble = this.up.find((other) => other.id === id);
    if (!bubble) return;
    bubble.until = Math.min(bubble.until, at);
    this.prune(at);
  }

  /** Whether that seat has a line with these words up now that was let through here (an AI line): else words without a bubble here were typed by a person. */
  saying(seat: number, text: string, at: number): boolean {
    this.prune(at);
    return this.up.some((bubble) => bubble.seat === seat && bubble.text === text);
  }

  /** Whether that bubble is still up (not over, not cut). */
  isUp(id: string, at: number): boolean {
    this.prune(at);
    return this.up.some((bubble) => bubble.id === id);
  }

  /** Anything of the others up now (a person's too). */
  busy(at: number): boolean {
    this.prune(at);
    return this.up.length > 0;
  }

  /** A word of help is up, waits for the bubble that is up to go, or neither. */
  tip(now: Tip): void {
    this.tipNow = now;
  }

  /** The decision the player has before them (a key that changes with it), or null. */
  deciding(key: string | null): void {
    this.decide = key;
  }

  /** Another match: nothing carries over. */
  reset(): void {
    this.up = [];
    this.last = -Infinity;
    this.tipNow = 'none';
    this.decide = this.saidIn = null;
  }

  /** For checks. */
  read(at: number): { up: Bubble[]; tip: Tip; deciding: string | null } {
    this.prune(at);
    return { up: this.up.map((bubble) => ({ ...bubble })), tip: this.tipNow, deciding: this.decide };
  }
}

/** The one the page goes by (on the page's clock, `performance.now()`). */
export const chatter = new Chatter();
