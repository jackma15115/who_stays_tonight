import * as THREE from 'three';
import type { StuckKind } from '../Performer.ts';
import type { Table } from '../Table.ts';

/**
 * Whoever is out sits on, stuck with tonight's overtime, until the match is over: the phone (work that came in), the head in the
 * hands, the eyes rubbed, a look at the ceiling, a sip, a sigh, the chin on a hand. Each character has its own mix and its own pace,
 * and everything comes from the match's seed and the server's time: every page sees the same seat do the same thing at the same
 * moment, whenever it went out. Something at the table (a reveal, a hit, the bell) gets a glance. At the end the losers hold one
 * pose each, no two the same.
 */

interface Mix {
  weights: Partial<Record<StuckKind, number>>;
  /** seconds of sitting between two things */
  gap: [number, number];
  /** how long things last with them (1 the usual) */
  pace: number;
}

// (from what they do all day: the intern lives on the phone, the salesman sighs and drinks, the designer stares out of the window)
const MIXES: Record<string, Mix> = {
  a_jie: { weights: { phone: 3, hands: 2, eyes: 2, ceiling: 1, sip: 1, sigh: 1, chin: 0.5 }, gap: [3, 6], pace: 1 },
  vivian: { weights: { phone: 3, chin: 1.2, sigh: 1, eyes: 0.6, sip: 1, hands: 0.3, ceiling: 0.5 }, gap: [3, 7], pace: 1.1 },
  lao_zhou: { weights: { phone: 2, sigh: 2, sip: 2, hands: 1, ceiling: 1, eyes: 1, chin: 0.4 }, gap: [4, 8], pace: 1.2 },
  tony: { weights: { phone: 3, eyes: 1.5, hands: 1, sip: 1, ceiling: 1, sigh: 1, chin: 1 }, gap: [3, 6], pace: 0.95 },
  qiang_ge: { weights: { phone: 2, sip: 2, ceiling: 1.5, sigh: 1.5, chin: 1, hands: 0.5, eyes: 1 }, gap: [4, 9], pace: 1.15 },
  wang_jie: { weights: { phone: 3, eyes: 1.5, sigh: 1, sip: 0.5, hands: 0.5, chin: 0.5, ceiling: 0.3 }, gap: [3, 6], pace: 1 },
  xiao_tang: { weights: { phone: 3, hands: 1.5, eyes: 1.5, chin: 1, sigh: 0.5, sip: 0.5, ceiling: 0.5 }, gap: [2.5, 5], pace: 0.9 },
  keke: { weights: { phone: 3, chin: 2, ceiling: 1, eyes: 1, sigh: 1, sip: 0.5, hands: 0.5 }, gap: [3, 6], pace: 1 },
};
const ANYONE: Mix = { weights: { phone: 3, hands: 1, eyes: 1, ceiling: 1, sip: 1, sigh: 1, chin: 1 }, gap: [3, 7], pace: 1 };

/** how long each thing lasts (seconds, before the character's pace) */
const LENGTH: Record<StuckKind, [number, number]> = {
  phone: [7, 14],
  hands: [4, 7.5],
  eyes: [2.2, 3.2],
  ceiling: [2, 2.8],
  sip: [3.4, 3.4],
  sigh: [2.6, 2.6],
  chin: [5, 10],
};
/** the loss itself (Performer.lose) before this takes over */
const BEAT = 2.8;
/** what the losers hold at the end: one each, never two the same */
const END: StuckKind[] = ['hands', 'phone', 'chin', 'eyes'];

interface Thing {
  kind: StuckKind;
  start: number;
  end: number;
}

interface Seat {
  k: number;
  seat: number;
  who: string;
  /** server seconds from which it may do things (the loss is over) */
  from: number;
  /** the plan: where the chain of things stands (n, and the start of the next gap) */
  n: number;
  t: number;
  next: Thing | null;
  doing: Thing | null;
  /** the end's pose, once the match is over */
  final: StuckKind | null;
  finalAt: number;
  thumbUntil: number;
  glanceAt: number;
  glanceTo: THREE.Vector3 | null;
  glanceFor: number;
  lastSip: number;
}

export interface StuckHost {
  table: () => Table | null;
  /** the server's time (seconds) */
  now: () => number;
  /** how fast the table runs now (the fast-forward): what the people do is planned in the server's time */
  speed?: () => number;
  /** where the screens' light goes (two lamps, there from the start: a light that comes or goes builds every shader again) */
  scene: THREE.Scene;
}

/** the cold light of a work chat on a face, from below */
const SCREEN = new THREE.Color(0xa9c2ff);

export class Stuck {
  private seed = 0;
  /** the match's start (server seconds): every seat's chain of things begins there */
  private anchor = 0;
  private readonly seats = new Map<number, Seat>();
  /** how many things were begun, for the checks */
  readonly count = { things: 0, glances: 0, thumbs: 0, finals: 0 };

  private readonly lamps = [0, 1].map(() => new THREE.PointLight(SCREEN, 0, 0.8, 2));

  constructor(private readonly host: StuckHost) {
    this.lamps.forEach((lamp, i) => {
      lamp.name = `stuck screen ${i}`;
      host.scene.add(lamp);
    });
  }

  dispose(): void {
    this.lamps.forEach((lamp) => lamp.removeFromParent());
  }

  /** The faces over a phone get its light (every picture). */
  private light(dt: number): void {
    const table = this.host.table();
    const lit = this.lit();
    this.lamps.forEach((lamp, i) => {
      const k = lit[i];
      const phone = k === undefined ? null : table?.phones[k];
      if (phone) {
        phone.updateWorldMatrix(true, false);
        phone.localToWorld(lamp.position.set(0, 0.01, 0.07));
      }
      const level = phone ? 0.32 : 0;
      lamp.intensity += (level - lamp.intensity) * (1 - Math.exp(-5 * dt));
    });
  }

  match(name: string, startedAtMs: number): void {
    let seed = 0x5bd1e995;
    for (let i = 0; i < name.length; i += 1) seed = Math.imul(seed ^ name.charCodeAt(i), 0x01000193);
    if (seed !== this.seed) this.seats.clear();
    this.seed = seed;
    this.anchor = startedAtMs / 1000;
  }

  /** Nobody is out (a new match, the menus). */
  clear(): void {
    this.seats.clear();
  }

  /** Is this seat out here? */
  has(k: number): boolean {
    return this.seats.has(k);
  }

  /**
   * Table seat `k` (match seat `seat`, character `who`) is out: with `beat` it has just lost (the loss plays first), without it it
   * was out already when this page came.
   */
  out(k: number, seat: number, who: string, beat: boolean): void {
    if (k === 0 || this.seats.has(k)) return;
    const now = this.host.now();
    this.seats.set(k, { k, seat, who, from: now + (beat ? BEAT : 0), n: 0, t: this.anchor, next: null, doing: null, final: null, finalAt: 0, thumbUntil: 0, glanceAt: 0, glanceTo: null, glanceFor: 0, lastSip: -1e9 });
  }

  /** Something happened at the table: the out seats look at it for a moment (each a little later than the last). */
  glance(at: THREE.Vector3, key: number): void {
    const now = this.host.now();
    for (const one of this.seats.values()) {
      if (one.final === 'phone' || (one.doing?.kind === 'phone' && this.roll(one.seat, key, 7) < 0.35)) continue;
      one.glanceAt = now + 0.15 + 0.5 * this.roll(one.seat, key, 8);
      one.glanceTo = at;
      one.glanceFor = 1.3 + 1.1 * this.roll(one.seat, key, 9);
    }
  }

  /** The match is over: `losers` (table seats) hold a pose each, every one different. */
  end(losers: number[]): void {
    const table = this.host.table();
    if (!table) return;
    const order = [...END];
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = Math.floor(this.roll(99, i, 3) * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const now = this.host.now();
    let i = 0;
    for (const k of losers.sort((a, b) => a - b)) {
      if (k === 0) continue;
      const one = this.seats.get(k);
      if (!one) continue;
      one.final = order[i % order.length];
      one.finalAt = Math.max(now + 0.4, one.from);
      i += 1;
    }
  }

  /** The seats whose phone is up just now (their faces get the screen's light). */
  lit(): number[] {
    const table = this.host.table();
    if (!table) return [];
    return [...this.seats.values()].filter((one) => table.performers[one.k]?.holdingPhone && (one.doing?.kind === 'phone' || one.final === 'phone')).map((one) => one.k);
  }

  /** what each out seat is doing (for the checks) */
  doing(): Record<number, string> {
    const out: Record<number, string> = {};
    for (const one of this.seats.values()) out[one.k] = one.final ? `end:${one.final}` : (one.doing?.kind ?? 'sitting');
    return out;
  }

  update(dt: number): void {
    const table = this.host.table();
    this.light(dt);
    if (!table || !this.seats.size) return;
    const now = this.host.now();
    for (const one of this.seats.values()) {
      const performer = table.performers[one.k];
      if (!performer?.isOut) continue;
      if (one.glanceTo && now >= one.glanceAt) {
        performer.stuckGlance(one.glanceTo, one.glanceFor * (this.host.speed?.() ?? 1));
        one.glanceTo = null;
        this.count.glances += 1;
      }
      if (one.final) {
        if (one.finalAt > 0 && now >= one.finalAt) {
          one.finalAt = 0;
          one.doing = { kind: one.final, start: now, end: Infinity };
          performer.stuck(one.final, Infinity);
          this.count.finals += 1;
        }
        if (one.final === 'phone') this.thumbs(one, now);
        continue;
      }
      if (one.doing && now >= one.doing.end) {
        if (one.doing.kind === 'phone') performer.stuckDown();
        one.doing = null;
      }
      if (!one.doing) {
        const next = this.upcoming(one);
        // (a page that comes late, or was away, waits for the next thing to begin rather than starting one half way)
        if (now >= next.start && now < next.start + 0.6 && !performer.engaged) {
          one.doing = next;
          one.next = null;
          performer.stuck(next.kind, (next.end - next.start) * (this.host.speed?.() ?? 1));
          this.count.things += 1;
        } else if (now >= next.start + 0.6) one.next = null;
      }
      if (one.doing?.kind === 'phone') this.thumbs(one, now);
    }
  }

  /** The next thing of this seat's chain that begins after it may do things. */
  private upcoming(one: Seat): Thing {
    if (one.next && one.next.start >= one.from - 1e-6) return one.next;
    const mix = MIXES[one.who] ?? ANYONE;
    let last: StuckKind | null = null;
    for (;;) {
      const n = one.n;
      const gap = (mix.gap[0] + (mix.gap[1] - mix.gap[0]) * this.roll(one.seat, n, 1)) * mix.pace;
      let kind = this.pick(mix, this.roll(one.seat, n, 2));
      // (not the same thing twice running, and a can lasts a while)
      if (kind === last || (kind === 'sip' && one.lastSip > one.t - 40)) kind = this.pick(mix, this.roll(one.seat, n, 3));
      if (kind === 'sip' && one.lastSip > one.t - 40) kind = 'phone';
      const [least, most] = LENGTH[kind];
      const length = kind === 'sip' || kind === 'sigh' ? least : (least + (most - least) * this.roll(one.seat, n, 4)) * mix.pace;
      const start = one.t + gap;
      one.n = n + 1;
      one.t = start + length;
      last = kind;
      if (kind === 'sip') one.lastSip = start;
      if (start >= one.from) {
        one.next = { kind, start, end: start + length };
        return one.next;
      }
    }
  }

  private pick(mix: Mix, roll: number): StuckKind {
    const entries = Object.entries(mix.weights) as [StuckKind, number][];
    const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
    let left = roll * total;
    for (const [kind, weight] of entries) {
      left -= weight;
      if (left <= 0) return kind;
    }
    return entries[0][0];
  }

  /** The thumb on the phone: over a message, lifted, over another; now and then the list pulled down (pieces of 0.6 to 2 s). */
  private thumbs(one: Seat, now: number): void {
    if (now < one.thumbUntil) return;
    const performer = this.host.table()?.performers[one.k];
    if (!performer?.holdingPhone) return;
    // (in pieces cut out of the server's time: the same on every page)
    const slot = Math.floor(now / 0.7);
    const r = this.roll(one.seat, slot, 5);
    one.thumbUntil = (slot + 1 + Math.floor(this.roll(one.seat, slot, 6) * 2)) * 0.7;
    if (r < 0.2) performer.thumb(null, 0);
    else if (r < 0.3) performer.thumb(0.2, 0.7);
    else performer.thumb((r - 0.3) / 0.7, 0);
    this.count.thumbs += 1;
  }

  private roll(seat: number, n: number, what: number): number {
    let x = this.seed ^ Math.imul(seat + 7, 0x27d4eb2d) ^ Math.imul(n + 1, 0x9e3779b1) ^ Math.imul(what + 1, 0xc2b2ae35);
    x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
    return ((x ^ (x >>> 16)) >>> 0) / 0x100000000;
  }
}
