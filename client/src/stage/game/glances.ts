import type * as THREE from 'three';
import type { Guide } from '../Performer.ts';

/** Somebody at the table: `k` the table's seat (0 the player of this page), `seat` the match's. */
export interface Company {
  k: number;
  seat: number;
  /** a person, whose own page tells when they turn to somebody (others.ts); not an AI player */
  person: boolean;
  /** still in the match, and in this round */
  here: boolean;
}

/** One look lasts about so long (milliseconds), and its beginning is moved by up to so much of it. */
const LOOK = 2000;
const SWAY = 0.6;
/** nobody studies their own cards for longer */
const CARDS = 1700;

/**
 * Where everybody's eyes go between their moves. "He looked at me" is something to go by in this game, so it has to be true on every
 * page: nothing here is left to chance or to when a page began. Each seat's looks follow from the match, the seat and the server's
 * time alone, and are cut out of that time in pieces of unequal length.
 */
export class Glances {
  private seed = 0;
  private company: Company[] = [];

  /** `now`: the server's time (milliseconds). */
  constructor(private readonly now: () => number) {}

  match(name: string, company: Company[]): void {
    let seed = 0x811c9dc5;
    for (let i = 0; i < name.length; i += 1) seed = Math.imul(seed ^ name.charCodeAt(i), 0x01000193);
    this.seed = seed;
    // (in the match's order, which is the same on every page)
    this.company = [...company].sort((a, b) => a.seat - b.seat);
  }

  /** The looks of the one at the table's seat `k`; `eyes`: everybody's, by the table's seats. */
  guide(k: number, eyes: readonly THREE.Vector3[]): Guide {
    const me = (): Company | undefined => this.company.find((one) => one.k === k);
    return {
      on: () => {
        const one = me();
        if (!one) return null;
        const what = one.person ? this.ahead(one) : this.around(one);
        return typeof what === 'number' ? eyes[what] : what;
      },
      company: () => {
        const one = me();
        if (!one) return null;
        const who = one.person ? this.across(one) : this.someone(one, this.look(one.seat).n);
        return who === null ? null : eyes[who];
      },
      chance: (what) => {
        const seat = me()?.seat ?? 0;
        return this.roll(seat, this.look(seat).n, 16 + what);
      },
      since: () => this.look(me()?.seat ?? 0).since / 1000,
      heeds: () => {
        const one = me();
        return one !== undefined && !one.person && this.roll(one.seat, this.look(one.seat).n, 5) < 0.62;
      },
    };
  }

  /** 0 to 1, always the same for the same seat, look and question. */
  private roll(seat: number, n: number, what: number): number {
    let x = this.seed ^ Math.imul(seat + 1, 0x9e3779b1) ^ Math.imul(n | 0, 0x85ebca6b) ^ Math.imul(what + 1, 0xc2b2ae35);
    x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
    return ((x ^ (x >>> 16)) >>> 0) / 0x100000000;
  }

  /** Which look of theirs it is now, and for how long already. */
  private look(seat: number): { n: number; since: number } {
    const now = this.now();
    const begins = (n: number): number => (n + SWAY * this.roll(seat, n, 1)) * LOOK;
    let n = Math.floor(now / LOOK);
    if (now < begins(n)) n -= 1;
    return { n, since: now - begins(n) };
  }

  /** Whoever they look at when they look at somebody: rather at a person than at another AI player. */
  private someone(me: Company, n: number): number | null {
    const others = this.company.filter((one) => one !== me && one.here);
    const people = others.filter((one) => one.person);
    const among = people.length && this.roll(me.seat, n, 3) < 0.67 ? people : others;
    return among.length ? among[Math.floor(this.roll(me.seat, n, 4) * among.length)].k : null;
  }

  private around(me: Company): number | 'cards' | null {
    const { n, since } = this.look(me.seat);
    const by = (at: number): number | 'cards' | null => {
      const roll = this.roll(me.seat, at, 2);
      return roll < 0.6 ? this.someone(me, at) : roll < 0.86 ? 'cards' : null;
    };
    let what = by(n);
    // not the same thing twice running
    if (what === by(n - 1)) what = what === 'cards' ? this.someone(me, n) : 'cards';
    return what === 'cards' && since > CARDS ? this.someone(me, n) : what;
  }

  /** A person who has not turned to anybody: what is before them. */
  private ahead(me: Company): number | 'cards' | null {
    const roll = this.roll(me.seat, this.look(me.seat).n, 2);
    return roll < 0.5 ? this.across(me) : roll < 0.75 ? 'cards' : null;
  }

  private across(me: Company): number | null {
    return this.company.find((one) => one.here && one.k === (me.k + 2) % 4)?.k ?? null;
  }
}
