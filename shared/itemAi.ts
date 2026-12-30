import { ITEMS, ITEM_HOLD_MAX, ITEM_ROUNDS, MAX_PLAY_CARDS, TARGET_CARDS, WORK_APPS, type ItemId, type TargetCardType } from './constants.ts';
import {
  aliveSeats,
  canBeTarget,
  isCardTruthful,
  itemRefusal,
  nextActiveSeat,
  observedCallRate,
  seatDeathRisk,
  type AiMove,
  type InternalSeat,
  type ItemUse,
  type TableEngineState,
} from './gameEngine.ts';
import { rnd } from './rng.ts';

/**
 * How AI seats use their items. By level: 实习生 uses what it has at random and on anybody; 老员工 has the right idea but a
 * poor judgement; 老油条 judges well; 老狐狸 judges coldly and keeps what saves it for when it needs saving.
 *
 * Reads only what a player in that seat knows: its own items, hand and cards laid, and what is public (how many items and
 * cards the others hold, their opened messages, how they have played). The Go twin is go-server/internal/engine/item_ai.go:
 * same numbers, same order of random draws.
 */

/** Chance to give in and use something, whatever it is worth (level 0). */
const CARELESS_USE = 0.4;
/** From this worth on (0..1) an item is used, and how far a level's judgement is off, by level. */
const USE_FROM = [0, 0.5, 0.5, 0.5];
const MISJUDGE = [0, 0.7, 0.25, 0];

function pick<T>(list: readonly T[], r: number): T {
  return list[Math.min(list.length - 1, Math.floor(r * list.length))];
}

function targetsOf(state: TableEngineState, seatIdx: number, item: ItemId): InternalSeat[] {
  return state.seats.filter((s) => canBeTarget(state, seatIdx, item, s.seat));
}

/** One of the seats with the most opened messages, the ones closest to overtime; `r` picks among a tie (never the first seat by number). */
function closest(list: readonly InternalSeat[], r: number): InternalSeat {
  let most = -1;
  for (const s of list) if (s.checkedApps.length > most) most = s.checkedApps.length;
  return pick(list.filter((s) => s.checkedApps.length === most), r);
}

/** What an item is worth on this turn (0..1), and how it would be used. */
function judge(state: TableEngineState, seat: InternalSeat, item: ItemId): { worth: number; move: AiMove } {
  const { hand } = seat;
  const target = state.targetCard;
  const lies: number[] = [];
  hand.forEach((card, i) => {
    if (!isCardTruthful(card, target)) lies.push(i);
  });
  const truths = hand.length - lies.length;
  const risk = seatDeathRisk(seat);
  const use = (worth: number, how: Omit<ItemUse, 'item'>): { worth: number; move: AiMove } => ({
    worth,
    move: { action: 'use_item', use: { item, ...how }, intent: 'special', confidence: 0.6 },
  });

  if (item === 'change') {
    // the card the hand has the most of
    let card: TargetCardType = target === TARGET_CARDS[0] ? TARGET_CARDS[1] : TARGET_CARDS[0];
    let most = -1;
    for (const one of TARGET_CARDS) {
      if (one === target) continue;
      const fits = hand.filter((c) => isCardTruthful(c, one)).length;
      if (fits > most) {
        most = fits;
        card = one;
      }
    }
    const gain = most - truths;
    return use(gain <= 0 ? 0 : truths === 0 ? 0.55 + 0.08 * most : 0.2 + 0.15 * gain, { card });
  }
  if (item === 'shredder') {
    if (lies.length === 0) return use(0, { cardIndex: 0 });
    return use(truths > 0 && lies.length === 1 ? 0.7 : truths === 0 ? 0.52 : 0.35, { cardIndex: lies[0] });
  }
  if (item === 'stamp') {
    // whatever has to go without being looked at
    const cards = lies.length > 0 ? lies.slice(0, MAX_PLAY_CARDS) : [0];
    const worth = lies.length === 0 ? 0.05 : truths === 0 ? 0.7 + 0.05 * cards.length : cards.length >= 2 ? 0.55 : 0.3;
    return {
      worth,
      move: { action: 'play_cards', cardIndices: cards, stamp: true, intent: lies.length > 0 ? 'bluff_planned' : 'truth', confidence: 0.8 },
    };
  }
  if (item === 'chair') {
    // the one before is asked next: worth it to get away from somebody who calls everything
    const next = nextActiveSeat(state, seat.seat);
    const table = state.items!;
    table.turnDir = table.turnDir === 1 ? -1 : 1;
    const other = nextActiveSeat(state, seat.seat);
    table.turnDir = table.turnDir === 1 ? -1 : 1;
    if (next === other || next === seat.seat) return use(0, {});
    const gain = observedCallRate(state.seats[next]) - observedCallRate(state.seats[other]);
    return use((truths === 0 ? 0.42 : 0.2) + gain * 1.2, {});
  }
  if (item === 'boss_call') {
    const on = closest(targetsOf(state, seat.seat, item), rnd());
    const left = WORK_APPS.length - on.checkedApps.length;
    return use(0.33 + 1.4 * (1 / Math.max(2, left - 2) - 1 / left), { targetSeat: on.seat });
  }
  if (item === 'urge') {
    // worth it for somebody who will not be the one
    const others = state.seats.filter((s) => s.alive && !s.away && s.seat !== seat.seat);
    let theirs = 0;
    for (const s of others) theirs += seatDeathRisk(s);
    theirs /= Math.max(1, others.length);
    return use((truths >= 2 ? 0.4 + 0.08 * truths : 0.15) + 0.8 * (theirs - risk), {});
  }
  // fruit: the hand of whoever plays right after, by one who can afford to lose no round
  const list = targetsOf(state, seat.seat, item);
  const next = nextActiveSeat(state, seat.seat);
  const on = list.find((s) => s.seat === next) ?? list[0];
  const out = state.seats.length - aliveSeats(state).length;
  return use((truths >= 2 ? 0.45 + 0.07 * truths : 0.1) - risk * (1 + 0.5 * out) + 0.1, { targetSeat: on.seat });
}

/** What an AI seat does with its items on its turn, before anything else; null: nothing. */
export function decideAiItem(state: TableEngineState, seatIdx: number): AiMove | null {
  const seat = state.seats[seatIdx];
  const usable = (seat.items ?? []).filter((item) => {
    const moment = ITEMS.find((one) => one.id === item)!.moment;
    return (moment === 'before_play' || moment === 'with_play') && itemRefusal(state, seatIdx, item) === null;
  });
  if (usable.length === 0) return null;

  if (seat.difficulty === 0) {
    const [rUse, rItem, rHow] = [rnd(), rnd(), rnd()];
    if (rUse >= CARELESS_USE) return null;
    const item = pick(usable, rItem);
    if (item === 'stamp') return { action: 'play_cards', cardIndices: [Math.floor(rHow * seat.hand.length)], stamp: true, intent: 'bluff_clumsy', confidence: 0.3 };
    const use: ItemUse = { item };
    if (item === 'change') use.card = pick(TARGET_CARDS.filter((card) => card !== state.targetCard), rHow);
    else if (item === 'shredder') use.cardIndex = Math.floor(rHow * seat.hand.length);
    else if (item === 'fruit' || item === 'boss_call') use.targetSeat = pick(targetsOf(state, seatIdx, item), rHow).seat;
    return { action: 'use_item', use, intent: 'special', confidence: 0.3 };
  }

  let best: { worth: number; move: AiMove } | null = null;
  for (const item of usable) {
    const one = judge(state, seat, item);
    one.worth += (rnd() - 0.5) * MISJUDGE[seat.difficulty];
    if (!best || one.worth > best.worth) best = one;
  }
  // (one item a round: whoever holds something against a message, and is close to overtime, does not spend it lightly)
  const saves = seat.items!.includes('jammer') || seat.items!.includes('pot');
  const from = USE_FROM[seat.difficulty] + (seat.difficulty === 3 && saves && seatDeathRisk(seat) >= 0.2 ? 0.2 : 0);
  return best !== null && best.worth >= from ? best.move : null;
}

/** What an AI seat does about the message it has to open; null: it opens it. */
export function decideAiSave(state: TableEngineState, seatIdx: number): ItemUse | null {
  const seat = state.seats[seatIdx];
  const jammer = itemRefusal(state, seatIdx, 'jammer') === null;
  const pot = itemRefusal(state, seatIdx, 'pot') === null;
  if (!jammer && !pot) return null;
  const [rUse, rWhich, rWho] = [rnd(), rnd(), rnd()];
  const on = targetsOf(state, seatIdx, 'pot');
  const risk = seatDeathRisk(seat);
  if (seat.difficulty <= 1) {
    if (rUse >= (seat.difficulty === 0 ? 0.35 : 0.3 + risk)) return null;
    if (jammer && (!pot || rWhich < 0.5)) return { item: 'jammer' };
    return { item: 'pot', targetSeat: pick(on, rWho).seat };
  }
  // a hand full of items as the next ones are handed out is wasted; several messages in a row are worse than one
  const full = seat.items!.length >= ITEM_HOLD_MAX && state.round % ITEM_ROUNDS === 0;
  const several = state.punishQueue.includes(seatIdx);
  const now = seat.difficulty === 3 ? risk >= 0.2 || full || several : rUse < (risk >= 0.2 ? 0.85 : full || several ? 0.6 : 0.25);
  if (!now) return null;
  const victim = pot ? closest(on, rWho) : null;
  if (victim && (!jammer || seatDeathRisk(victim) >= 0.25)) return { item: 'pot', targetSeat: victim.seat };
  return jammer ? { item: 'jammer' } : null;
}

/** The secret choice of an AI seat, if it holds a 厕纸. Draws one random number. */
export function decideAiBreak(state: TableEngineState, seatIdx: number): boolean {
  const seat = state.seats[seatIdx];
  const r = rnd();
  const risk = seatDeathRisk(seat);
  if (seat.difficulty === 0) return r < 0.3;
  if (seat.difficulty === 1) return r < 0.25 + risk;
  if (seat.difficulty === 2) return r < (risk >= 0.2 ? 0.75 : 0.2);
  return risk >= 0.25 || r < (risk >= 0.2 ? 0.6 : 0.08);
}
