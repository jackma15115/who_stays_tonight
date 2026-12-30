import {
  AI_CHOOSE_DELAY_MS,
  AI_PHONE_DELAY_MS,
  AI_THINK_MAX_MS,
  AI_THINK_MIN_MS,
  CHAOS_HAND_SIZE,
  CHAOS_TARGET_CARDS,
  CHOOSE_TARGET_TIMEOUT_MS,
  DICE_COUNT,
  DICE_MAX_DRINKS,
  DICE_REVEAL_DELAY_MS,
  HAND_SIZE,
  ITEM_BREAK_MS,
  ITEM_BREAK_NEW_MS,
  ITEM_DISCARD_MS,
  ITEM_HOLD_MAX,
  ITEM_ROUNDS,
  ITEM_SHOWN_MS,
  ITEMS,
  MAX_PLAY_CARDS,
  PHONE_BOMB_DELAY_MS,
  PHONE_CHECK_TIMEOUT_MS,
  PHONE_SAFE_DELAY_MS,
  REVEAL_DELAY_MS,
  ROUND_INTRO_MS,
  TARGET_CARDS,
  TURN_TIMEOUT_MS,
  WITHOUT_PEOPLE_READING,
  WORK_APPS,
  type AiDifficulty,
  type CardType,
  type GameMode,
  type ItemId,
  type TargetCardType,
  type WorkAppId,
} from './constants.ts';
import type {
  DiceBid,
  DiceRevealInfo,
  GamePhase,
  ItemEvent,
  PhoneResultInfo,
  PrivateItems,
  PublicGameState,
  PublicSeat,
  RevealInfo,
} from './protocol.ts';
import { botLevel, botPersona, type BotIntent } from './botPersona.ts';
import { rnd } from './rng.ts';

/**
 * High-latency server-side grace window (ms) added beyond the client visual `deadlineMs`
 * for connected humans so actions clicked near 0.0s on 500ms-1000ms RTT links still arrive in time.
 */
export const LATENCY_GRACE_MS = 1_200;

/**
 * Grace window (ms) granted to a human seat that temporarily disconnects mid-turn on a lossy
 * mobile/cross-border link (or is completing initial WS upgrade right after matchmaking)
 * before AI fallback takes over their turn.
 */
export const RECONNECT_GRACE_MS = 3_500;
export const INITIAL_CONNECT_GRACE_MS = 6_000;

export interface InternalSeat extends PublicSeat {
  hand: CardType[];
  dice: number[];
  bombApp: WorkAppId;
  caughtLies: number;
  honestPlays: number;
  disconnectedAtMs?: number;
  /**
   * What the whole table has seen this seat do: turns on which it could have called a bluff, and
   * how often it did. Public information; the bots' memory of who calls and who lets things pass.
   */
  callOpps?: number;
  callsMade?: number;
  /** Cards this seat has laid in the current round. Known only to the seat itself. */
  roundPlayed?: CardType[];
  // ---- item mode only
  /** What it holds, the newest last. Known only to the seat itself. */
  items?: ItemId[];
  /** What it has used in this round. Everybody saw it. */
  itemUsed?: ItemId | null;
  /** It sits this round out: no cards, no turn, no item can be used on it. Everybody knows. */
  away?: boolean;
  /** Its secret choice before the deal. */
  onBreak?: boolean;
  /** The hand it has seen in this round, as it was then. Known only to the seat itself. */
  peek?: { seat: number; cards: CardType[] } | null;
}

/** The item mode's part of the table. Everything in it but `starter` and `fresh` is public. */
export interface ItemTable {
  turnDir: 1 | -1;
  urges: number;
  stamped: boolean;
  passed: number[];
  event: ItemEvent | null;
  /** Who begins once the cards are dealt (null: anybody). */
  starter: number | null;
  /** Items were handed out as this round began. */
  fresh: boolean;
  /** Who lost this round. */
  loser: number | null;
}

export interface TableEngineState {
  roomId: string;
  code?: string;
  isPrivate: boolean;
  gameMode: GameMode;
  hostSeat: number;
  phase: GamePhase;
  round: number;
  targetCard: TargetCardType;
  turnSeat: number;
  deadlineMs: number;
  phaseEnteredMs?: number;
  /** When the first round of this match began. */
  startedAt?: number;
  /** the furthest wall clock its people's pages have reported (`reportNight`) */
  night?: { wall: number; at: number };
  botThinkDelayMs?: number;
  pile: CardType[];
  /** `target`: the true card at the time of the play. */
  lastPlay: { seat: number; cards: CardType[]; target: TargetCardType } | null;
  reveal: RevealInfo | null;
  chooserSeat: number | null;
  punishedSeat: number | null;
  punishQueue: number[];
  phoneResult: PhoneResultInfo | null;
  currentBid: DiceBid | null;
  diceReveal: DiceRevealInfo | null;
  winnerSeat: number | null;
  rewardCoins: number;
  rankDeltaWin: number;
  rankDeltaLoss: number;
  seats: InternalSeat[];
  /** Item mode only. */
  items?: ItemTable;
}

export interface SeatSeed {
  userId: string | null;
  name: string;
  bot: boolean;
  difficulty: AiDifficulty;
  charId: string;
  outfitId: string;
  connected: boolean;
}

/** People sat down to this match, and every one of them is out: only AI seats play on. */
export function onlyBotsLeft(state: { seats: readonly Pick<InternalSeat, 'bot' | 'alive'>[] }): boolean {
  return state.seats.some((s) => !s.bot) && !state.seats.some((s) => !s.bot && s.alive);
}

/**
 * Nobody to play with or wait for: every person who sat down is out, or every one of them has left (was connected and is
 * not any more; somebody not yet arrived is waited for). Their seats play on by themselves to the end, and whoever comes
 * back sits down again at the usual pace.
 */
export function withoutPeople(state: { seats: readonly Pick<InternalSeat, 'bot' | 'alive' | 'connected' | 'disconnectedAtMs'>[] }): boolean {
  return onlyBotsLeft(state) || (state.seats.some((s) => !s.bot) && state.seats.every((s) => s.bot || (!s.connected && (s.disconnectedAtMs ?? 0) > 0)));
}

/** How long something is shown that a person has to take in. */
export function readingMs(state: { seats: readonly Pick<InternalSeat, 'bot' | 'alive' | 'connected' | 'disconnectedAtMs'>[] }, ms: number): number {
  return withoutPeople(state) ? Math.round(ms * WITHOUT_PEOPLE_READING) : ms;
}

/** The wall clock never gets to 06:00 (seconds since 23:52); a page that reports more is not believed. */
export const NIGHT_DAWN_S = 6 * 3600 + 8 * 60;

/**
 * A page tells its wall clock (`wall`, seconds since 23:52) at server time `now`: the match's clock is the furthest of them, so it is
 * never behind what one of its people saw before. Compared as run on at the clock's own pace. Whether it moved the match's clock.
 */
export function reportNight(state: Pick<TableEngineState, 'night'>, wall: unknown, now: number): boolean {
  if (typeof wall !== 'number' || !Number.isFinite(wall) || wall < 0 || wall >= NIGHT_DAWN_S) return false;
  const was = state.night;
  if (was && wall - now / 1000 <= was.wall - was.at / 1000) return false;
  state.night = { wall: Math.round(wall * 1000) / 1000, at: now };
  return true;
}

export function randomBotThinkDelayMs(): number {
  return AI_THINK_MIN_MS + Math.floor(rnd() * (AI_THINK_MAX_MS - AI_THINK_MIN_MS));
}

export function botActionDueMs(
  state: Pick<TableEngineState, 'deadlineMs' | 'phaseEnteredMs' | 'botThinkDelayMs'>,
  fallbackDelayMs = AI_THINK_MIN_MS,
): number {
  const entered = state.phaseEnteredMs ?? 0;
  const delay = state.botThinkDelayMs ?? fallbackDelayMs;
  if (entered <= 0) return 0;
  const due = entered + delay;
  return state.deadlineMs > 0 ? Math.min(state.deadlineMs, due) : due;
}

export function effectiveActionDeadlineMs(
  state: Pick<TableEngineState, 'deadlineMs' | 'phaseEnteredMs' | 'botThinkDelayMs'>,
  actor: Pick<InternalSeat, 'bot' | 'connected' | 'disconnectedAtMs'> | null | undefined,
): number {
  if (state.deadlineMs <= 0) return 0;
  if (!actor) return state.deadlineMs;
  if (actor.bot) return botActionDueMs(state);
  if (actor.connected) {
    return state.deadlineMs + LATENCY_GRACE_MS;
  }
  if (actor.disconnectedAtMs && actor.disconnectedAtMs > 0) {
    return Math.min(state.deadlineMs + LATENCY_GRACE_MS, actor.disconnectedAtMs + RECONNECT_GRACE_MS);
  }
  const entered = state.phaseEnteredMs ?? 0;
  if (entered > 0) {
    return Math.min(state.deadlineMs, entered + INITIAL_CONNECT_GRACE_MS);
  }
  return state.deadlineMs;
}

export function isActorTimedOut(
  state: Pick<TableEngineState, 'deadlineMs' | 'phaseEnteredMs' | 'botThinkDelayMs'>,
  actor: Pick<InternalSeat, 'bot' | 'connected' | 'disconnectedAtMs'> | null | undefined,
  now: number,
): boolean {
  if (!actor) return true;
  if (actor.bot) {
    const due = botActionDueMs(state);
    return due <= 0 ? true : now >= due;
  }
  const eff = effectiveActionDeadlineMs(state, actor);
  return eff > 0 && now >= eff;
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function randomBombApp(): WorkAppId {
  return WORK_APPS[Math.floor(rnd() * WORK_APPS.length)];
}

function rollDice(n: number): number[] {
  return Array.from({ length: n }, () => 1 + Math.floor(rnd() * 6));
}

export function createTableState(
  roomId: string,
  seeds: SeatSeed[],
  opts: { isPrivate: boolean; code?: string; gameMode: GameMode; startImmediately: boolean },
): TableEngineState {
  const seats: InternalSeat[] = seeds.map((s, idx) => ({
    seat: idx,
    userId: s.userId,
    name: s.name,
    bot: s.bot,
    difficulty: s.difficulty,
    charId: s.charId,
    outfitId: s.outfitId,
    alive: true,
    connected: s.connected,
    handCount: 0,
    checkedApps: [],
    overtimeApp: null,
    energyDrinks: 0,
    hand: [],
    dice: [],
    bombApp: randomBombApp(),
    caughtLies: 0,
    honestPlays: 0,
    disconnectedAtMs: 0,
  }));

  const state: TableEngineState = {
    roomId,
    code: opts.code,
    isPrivate: opts.isPrivate,
    gameMode: opts.gameMode,
    hostSeat: 0,
    phase: 'lobby',
    round: 0,
    targetCard: 'PRD',
    turnSeat: 0,
    deadlineMs: 0,
    phaseEnteredMs: 0,
    pile: [],
    lastPlay: null,
    reveal: null,
    chooserSeat: null,
    punishedSeat: null,
    punishQueue: [],
    phoneResult: null,
    currentBid: null,
    diceReveal: null,
    winnerSeat: null,
    rewardCoins: 0,
    rankDeltaWin: 0,
    rankDeltaLoss: 0,
    seats,
  };

  if (opts.startImmediately) startNewRound(state, Date.now());
  return state;
}

export function aliveSeats(state: TableEngineState): InternalSeat[] {
  return state.seats.filter((s) => s.alive);
}

/** The seat `step` places on, the way play goes round just now. */
function seatOn(state: TableEngineState, fromSeat: number, step: number): number {
  const n = state.seats.length;
  return (((fromSeat + step * (state.items?.turnDir ?? 1)) % n) + n) % n;
}

/** The next seat that is part of this round. */
function nextAliveSeat(state: TableEngineState, fromSeat: number): number {
  for (let step = 1; step <= state.seats.length; step++) {
    const idx = seatOn(state, fromSeat, step);
    if (state.seats[idx]?.alive && !state.seats[idx].away) return idx;
  }
  return fromSeat;
}

export function nextActiveSeat(state: TableEngineState, fromSeat: number): number {
  for (let step = 1; step <= state.seats.length; step++) {
    const idx = seatOn(state, fromSeat, step);
    const s = state.seats[idx];
    if (state.gameMode === 'dice') {
      if (s.alive) return idx;
    } else if (s.alive && s.hand.length > 0) {
      return idx;
    }
  }
  return fromSeat;
}

function buildDeck(mode: GameMode): CardType[] {
  const deck: CardType[] = [];
  if (mode === 'chaos') {
    for (let i = 0; i < 5; i++) deck.push('PRD', 'DDL');
    deck.push('MASTER', 'CHAOS');
    return shuffle(deck);
  }
  for (let i = 0; i < 6; i++) deck.push('PRD', 'DDL', 'REPORT');
  if (mode === 'devil') {
    deck.push('JOKER', 'DEVIL');
  } else {
    deck.push('JOKER', 'JOKER');
  }
  return shuffle(deck);
}

export function startNewRound(state: TableEngineState, now: number, firstSeat?: number): void {
  const survivors = aliveSeats(state);
  if (survivors.length <= 1) {
    state.phase = 'ended';
    state.winnerSeat = survivors[0]?.seat ?? null;
    state.deadlineMs = 0;
    state.phaseEnteredMs = now;
    return;
  }

  state.round += 1;
  if (state.round === 1) state.startedAt = now;
  state.pile = [];
  state.lastPlay = null;
  state.reveal = null;
  state.chooserSeat = null;
  state.punishedSeat = null;
  state.punishQueue = [];
  state.phoneResult = null;
  state.currentBid = null;
  state.diceReveal = null;
  if (state.gameMode === 'items') {
    startItemRound(state, now, firstSeat);
    return;
  }
  dealRound(state, now, firstSeat);
}

/** Cards or dice for everybody in the round, and play begins. */
function dealRound(state: TableEngineState, now: number, firstSeat?: number): void {
  const survivors = aliveSeats(state).filter((s) => !s.away);
  state.phase = 'playing';

  if (state.gameMode === 'dice') {
    for (const seat of state.seats) {
      seat.hand = [];
      seat.handCount = 0;
      seat.dice = seat.alive ? rollDice(DICE_COUNT) : [];
    }
  } else {
    const targets = state.gameMode === 'chaos' ? CHAOS_TARGET_CARDS : TARGET_CARDS;
    state.targetCard = targets[Math.floor(rnd() * targets.length)];
    const shuffled = buildDeck(state.gameMode);
    const dealN = state.gameMode === 'chaos' ? CHAOS_HAND_SIZE : HAND_SIZE;
    for (const seat of state.seats) {
      seat.dice = [];
      seat.roundPlayed = [];
      if (seat.alive && !seat.away) {
        seat.hand = shuffled.splice(0, dealN);
        seat.handCount = seat.hand.length;
      } else {
        seat.hand = [];
        seat.handCount = 0;
      }
    }
  }

  if (firstSeat !== undefined && state.seats[firstSeat]?.alive) {
    // (whoever should begin may sit this one out)
    state.turnSeat = state.seats[firstSeat].away ? nextAliveSeat(state, firstSeat) : firstSeat;
  } else {
    state.turnSeat = survivors[Math.floor(rnd() * survivors.length)].seat;
  }
  state.phaseEnteredMs = now;
  const introMs = readingMs(state, ROUND_INTRO_MS);
  state.botThinkDelayMs = introMs + randomBotThinkDelayMs();
  state.deadlineMs = now + introMs + TURN_TIMEOUT_MS;
}

export function isCardTruthful(card: CardType, target: TargetCardType): boolean {
  return card === target || card === 'JOKER';
}

export function applyPlayCards(
  state: TableEngineState,
  seatIdx: number,
  cardIndices: number[],
  now: number,
  /** Item mode: with the 公章 on it, so that it cannot be called. */
  stamp = false,
): { ok: boolean; error?: string } {
  if (state.gameMode === 'dice') return { ok: false, error: 'use dice actions in dice mode' };
  if (state.phase !== 'playing' || state.turnSeat !== seatIdx) return { ok: false, error: 'not your turn' };
  const seat = state.seats[seatIdx];
  if (!seat || !seat.alive) return { ok: false, error: 'seat not alive' };

  const maxAllowed = state.gameMode === 'chaos' ? 1 : MAX_PLAY_CARDS;
  const unique = [...new Set(cardIndices)].filter((i) => Number.isInteger(i) && i >= 0 && i < seat.hand.length);
  if (unique.length < 1 || unique.length > maxAllowed) {
    return { ok: false, error: maxAllowed === 1 ? 'chaos mode allows 1 card per turn' : 'select 1 to 3 cards' };
  }

  // Devil card must be played alone
  if (unique.some((i) => seat.hand[i] === 'DEVIL') && unique.length > 1) {
    return { ok: false, error: 'Devil Boss card must be played alone' };
  }
  if (stamp) {
    const no = itemRefusal(state, seatIdx, 'stamp');
    if (no) return { ok: false, error: no };
  }

  unique.sort((a, b) => b - a);
  const played: CardType[] = [];
  for (const idx of unique) played.push(seat.hand.splice(idx, 1)[0]);
  seat.handCount = seat.hand.length;
  seat.roundPlayed = [...(seat.roundPlayed ?? []), ...played];
  // The seat could have called the previous play and let it pass: the table saw that.
  if (state.lastPlay && state.lastPlay.seat !== seatIdx) seat.callOpps = (seat.callOpps ?? 0) + 1;
  state.pile.push(...played);
  state.lastPlay = { seat: seatIdx, cards: played, target: state.targetCard };
  if (state.items) state.items.stamped = stamp;
  if (stamp) spendItem(state, seatIdx, 'stamp', {});

  // If no OTHER alive player still holds cards, nobody else can play a card turn — force clockwise challenge
  const otherPlayersWithCards = state.seats.filter((s) => s.alive && s.seat !== seatIdx && s.hand.length > 0);
  if (otherPlayersWithCards.length === 0) {
    const nextAlive = nextAliveSeat(state, seatIdx);
    return applyCallLiar(state, nextAlive, now, true);
  }

  state.turnSeat = nextActiveSeat(state, seatIdx);
  state.phaseEnteredMs = now;
  state.botThinkDelayMs = randomBotThinkDelayMs();
  state.deadlineMs = now + TURN_TIMEOUT_MS;
  return { ok: true };
}

export function applyCallLiar(
  state: TableEngineState,
  accuserSeat: number,
  now: number,
  forced = false,
): { ok: boolean; error?: string } {
  if (state.gameMode === 'dice') return { ok: false, error: 'use dice_call in dice mode' };
  if (state.phase !== 'playing') return { ok: false, error: 'invalid phase' };
  if (!forced && state.turnSeat !== accuserSeat) return { ok: false, error: 'not your turn' };
  if (!state.lastPlay) return { ok: false, error: 'no previous play to challenge' };
  if (state.lastPlay.seat === accuserSeat) return { ok: false, error: 'cannot challenge your own play' };
  if (state.items?.stamped) return { ok: false, error: 'this play is stamped' };

  const targetSeat = state.lastPlay.seat;
  const played = state.lastPlay.cards;

  if (!forced) {
    const accuser = state.seats[accuserSeat];
    if (accuser) {
      accuser.callOpps = (accuser.callOpps ?? 0) + 1;
      accuser.callsMade = (accuser.callsMade ?? 0) + 1;
    }
  }

  let specialTrigger: 'DEVIL' | 'MASTER' | 'CHAOS' | undefined;
  let punishedSeats: number[] = [];
  let chooserSeat: number | null = null;
  let wasLie = false;

  if (played.includes('DEVIL')) {
    specialTrigger = 'DEVIL';
    wasLie = false;
    const n = state.seats.length;
    for (let step = 0; step < n; step++) {
      const idx = (accuserSeat + step) % n;
      if (idx !== targetSeat && state.seats[idx]?.alive) punishedSeats.push(idx);
    }
  } else if (played.includes('CHAOS')) {
    specialTrigger = 'CHAOS';
    wasLie = false;
    const n = state.seats.length;
    for (let step = 0; step < n; step++) {
      const idx = (accuserSeat + step) % n;
      if (state.seats[idx]?.alive) punishedSeats.push(idx);
    }
  } else if (played.includes('MASTER')) {
    specialTrigger = 'MASTER';
    wasLie = false;
    chooserSeat = targetSeat;
  } else {
    wasLie = played.some((c) => !isCardTruthful(c, state.lastPlay!.target));
    if (wasLie) {
      state.seats[targetSeat].caughtLies += 1;
      if (state.gameMode === 'chaos') {
        chooserSeat = accuserSeat; // Chaos mode: accuser chooses who checks phone!
      } else {
        punishedSeats = [targetSeat];
      }
    } else {
      state.seats[targetSeat].honestPlays += 1;
      punishedSeats = [accuserSeat];
    }
  }

  state.reveal = { accuserSeat, targetSeat, cards: played, wasLie, specialTrigger, punishedSeats };
  state.chooserSeat = chooserSeat;
  state.punishQueue = [...punishedSeats];
  if (state.items) {
    state.reveal.target = state.lastPlay.target;
    state.items.loser = punishedSeats[0];
    state.punishQueue = new Array<number>(opensOwed(state, punishedSeats[0])).fill(punishedSeats[0]);
  }
  state.punishedSeat = punishedSeats[0] ?? null;
  state.phase = 'reveal';
  state.phaseEnteredMs = now;
  state.deadlineMs = now + readingMs(state, REVEAL_DELAY_MS);
  return { ok: true };
}

export function advanceAfterReveal(state: TableEngineState, now: number): void {
  if (state.phase !== 'reveal') return;
  if (state.chooserSeat !== null && state.punishQueue.length === 0) {
    state.phase = 'choose_target';
    state.phaseEnteredMs = now;
    state.botThinkDelayMs = AI_CHOOSE_DELAY_MS;
    state.deadlineMs = now + CHOOSE_TARGET_TIMEOUT_MS;
    return;
  }
  const next = state.punishQueue.shift();
  if (next === undefined) {
    startNewRound(state, now);
    return;
  }
  state.punishedSeat = next;
  if (state.items) state.items.passed = [];
  state.phase = 'phone_check';
  state.phaseEnteredMs = now;
  state.botThinkDelayMs = AI_PHONE_DELAY_MS;
  state.deadlineMs = now + PHONE_CHECK_TIMEOUT_MS;
}

export function applyPickTarget(
  state: TableEngineState,
  chooserSeat: number,
  targetSeat: number,
  now: number,
): { ok: boolean; error?: string } {
  if (state.phase !== 'choose_target' || state.chooserSeat !== chooserSeat) {
    return { ok: false, error: 'not choosing target' };
  }
  const target = state.seats[targetSeat];
  if (!target || !target.alive || targetSeat === chooserSeat) {
    return { ok: false, error: 'pick an alive coworker' };
  }
  state.chooserSeat = null;
  state.punishedSeat = targetSeat;
  state.phase = 'phone_check';
  state.phaseEnteredMs = now;
  state.botThinkDelayMs = AI_PHONE_DELAY_MS;
  state.deadlineMs = now + PHONE_CHECK_TIMEOUT_MS;
  return { ok: true };
}

export function remainingAppsForSeat(seat: InternalSeat): WorkAppId[] {
  return WORK_APPS.filter((a) => !seat.checkedApps.includes(a));
}

export function applyPhoneCheck(
  state: TableEngineState,
  seatIdx: number,
  app: WorkAppId,
  now: number,
): { ok: boolean; error?: string } {
  if (state.phase !== 'phone_check' || state.punishedSeat !== seatIdx) return { ok: false, error: 'not your phone check' };
  const seat = state.seats[seatIdx];
  if (!seat || !seat.alive) return { ok: false, error: 'seat not alive' };
  if (!WORK_APPS.includes(app) || seat.checkedApps.includes(app)) return { ok: false, error: 'app already checked' };

  seat.checkedApps.push(app);
  const hitBomb = app === seat.bombApp;
  // (asked before the loss: the last person's own is shown at full length)
  const shownMs = readingMs(state, hitBomb ? PHONE_BOMB_DELAY_MS : PHONE_SAFE_DELAY_MS);
  if (hitBomb) {
    seat.alive = false;
    seat.overtimeApp = app;
    seat.hand = [];
    seat.handCount = 0;
    if (seat.items) seat.items = [];
  }

  state.phoneResult = { seat: seatIdx, app, hitBomb };
  state.phase = 'phone_result';
  state.phaseEnteredMs = now;
  state.botThinkDelayMs = 0;
  state.deadlineMs = now + shownMs;
  return { ok: true };
}

export function advanceAfterPhoneResult(state: TableEngineState, now: number): void {
  if (state.phase !== 'phone_result') return;
  if (state.gameMode === 'items') {
    nextOpen(state, now);
    return;
  }
  // Drain all remaining alive coworkers queued by DEVIL / CHAOS before ending or advancing round
  while (state.punishQueue.length > 0) {
    const nextVictim = state.punishQueue.shift()!;
    if (state.seats[nextVictim]?.alive) {
      state.punishedSeat = nextVictim;
      state.phoneResult = null;
      state.phase = 'phone_check';
      state.phaseEnteredMs = now;
      state.botThinkDelayMs = AI_PHONE_DELAY_MS;
      state.deadlineMs = now + PHONE_CHECK_TIMEOUT_MS;
      return;
    }
  }
  const survivors = aliveSeats(state);
  if (survivors.length <= 1) {
    let winner = survivors[0]?.seat ?? null;
    if (winner === null) {
      // Simultaneous elimination in CHAOS all-player queue: deterministically crown CHAOS card player
      const fallback = state.reveal?.targetSeat ?? state.punishedSeat ?? 0;
      const crowned = state.seats[fallback] ?? state.seats[0];
      if (crowned) {
        crowned.alive = true;
        crowned.overtimeApp = null;
        winner = crowned.seat;
      }
    }
    state.phase = 'ended';
    state.winnerSeat = winner;
    state.deadlineMs = 0;
    state.phaseEnteredMs = now;
    return;
  }
  const punished = state.punishedSeat ?? 0;
  const starter = state.seats[punished]?.alive ? punished : nextAliveSeat(state, punished);
  startNewRound(state, now, starter);
}

// ---------------- Item mode (docs/redesign/item-mode-rules.md) ----------------

/** What a use of an item comes with, by item. */
export interface ItemUse {
  item: ItemId;
  /** fruit, boss_call, pot: on whom */
  targetSeat?: number;
  /** change: the new true card */
  card?: TargetCardType;
  /** shredder: which card of the hand */
  cardIndex?: number;
}

type Outcome = { ok: boolean; error?: string };

let fixedDraws: (ItemId | null)[] = [];
let fixedAt = 0;

/**
 * For local tests only: what the draws give, one after the other and then from the start again (`fruit,-,stamp`; `-` is
 * left to chance). Set from the ITEM_DRAWS environment variable of a server that runs as 'dev'. Without it, nothing changes.
 * Returns what it took, for the log.
 */
export function fixItemDraws(raw: string | undefined): string {
  fixedDraws = (raw ?? '').split(',').map((one) => one.trim()).filter(Boolean).map((one) => ITEMS.find((item) => item.id === one)?.id ?? null);
  fixedAt = 0;
  return fixedDraws.map((one) => one ?? '-').join(',');
}

/** One item, by the chances of the rules. Draws one random number. */
export function drawItem(): ItemId {
  let left = rnd() * 100;
  if (fixedDraws.length) {
    const fixed = fixedDraws[fixedAt++ % fixedDraws.length];
    if (fixed) return fixed;
  }
  for (const item of ITEMS) {
    left -= item.weight;
    if (left < 0) return item.id;
  }
  return ITEMS[ITEMS.length - 1].id;
}

/** What is worth keeping, the best first: what an AI seat goes by when it has to drop one. */
const ITEM_WORTH: readonly ItemId[] = ['pot', 'jammer', 'tissue', 'stamp', 'change', 'boss_call', 'fruit', 'urge', 'shredder', 'chair'];

/** Which of its three items an AI seat drops. Draws two random numbers. */
export function decideAiDrop(seat: InternalSeat): number {
  const held = seat.items ?? [];
  const rAny = rnd();
  const rWhich = rnd();
  const careless = seat.difficulty === 0 ? 1 : seat.difficulty === 1 ? 0.4 : 0;
  if (rAny < careless) return Math.floor(rWhich * held.length);
  let worst = 0;
  held.forEach((item, i) => {
    if (ITEM_WORTH.indexOf(item) > ITEM_WORTH.indexOf(held[worst])) worst = i;
  });
  return worst;
}

function startItemRound(state: TableEngineState, now: number, firstSeat?: number): void {
  const before = state.items;
  const first = state.round === 1; // (a match, or a rematch at the same table)
  state.items = {
    turnDir: 1,
    urges: 0,
    stamped: false,
    passed: [],
    event: first ? null : (before?.event ?? null),
    starter: firstSeat ?? null,
    fresh: (state.round - 1) % ITEM_ROUNDS === 0,
    loser: null,
  };
  for (const seat of state.seats) {
    if (first || !seat.alive || !seat.items) seat.items = [];
    Object.assign(seat, { itemUsed: null, away: false, onBreak: false, peek: null, hand: [], handCount: 0, dice: [], roundPlayed: [] });
  }
  if (state.items.fresh) {
    for (const seat of aliveSeats(state)) seat.items!.push(drawItem());
    // (an AI seat drops its third at once, a person is asked)
    for (const seat of aliveSeats(state)) if (seat.bot && seat.items!.length > ITEM_HOLD_MAX) seat.items!.splice(decideAiDrop(seat), 1);
    if (state.seats.some(holdsTooMany)) {
      state.phase = 'item_discard';
      state.phaseEnteredMs = now;
      state.botThinkDelayMs = 0;
      state.deadlineMs = now + ITEM_DISCARD_MS;
      return;
    }
  }
  openBreak(state, now);
}

function holdsTooMany(seat: InternalSeat): boolean {
  return seat.alive && (seat.items?.length ?? 0) > ITEM_HOLD_MAX;
}

/** One of three goes. The new one is the last of them. */
export function applyDropItem(state: TableEngineState, seatIdx: number, index: number, now: number): Outcome {
  if (state.phase !== 'item_discard') return { ok: false, error: 'invalid phase' };
  const seat = state.seats[seatIdx];
  if (!seat || !holdsTooMany(seat)) return { ok: false, error: 'nothing to drop' };
  if (!Number.isInteger(index) || index < 0 || index >= seat.items!.length) return { ok: false, error: 'no such item' };
  seat.items!.splice(index, 1);
  if (!state.seats.some(holdsTooMany)) openBreak(state, now);
  return { ok: true };
}

/**
 * The secret choice before the deal. It is there whenever anybody at a table of three or more holds an item at all, and
 * always takes its full time: that it is there, and how long it takes, must not say who holds a 厕纸.
 */
function openBreak(state: TableEngineState, now: number): void {
  const survivors = aliveSeats(state);
  if (survivors.length < 3 || !survivors.some((s) => s.items!.length > 0)) {
    dealRound(state, now, state.items!.starter ?? undefined);
    return;
  }
  state.phase = 'item_break';
  state.phaseEnteredMs = now;
  state.botThinkDelayMs = 0;
  state.deadlineMs = now + readingMs(state, state.items!.fresh ? ITEM_BREAK_NEW_MS : ITEM_BREAK_MS);
}

export function applyTakeBreak(state: TableEngineState, seatIdx: number, on: boolean): Outcome {
  if (state.phase !== 'item_break') return { ok: false, error: 'invalid phase' };
  const seat = state.seats[seatIdx];
  if (!seat || !seat.alive) return { ok: false, error: 'seat not alive' };
  if (!seat.items!.includes('tissue')) return { ok: false, error: 'you do not hold this item' };
  seat.onBreak = on;
  return { ok: true };
}

/** Everybody who chose the washroom shows it, all at once; with too few left at the table it was for nothing. */
function closeBreak(state: TableEngineState, now: number): void {
  const going = aliveSeats(state).filter((s) => s.onBreak && s.items!.includes('tissue'));
  if (going.length > 0) {
    const tooFew = aliveSeats(state).length - going.length < 2;
    for (const seat of going) {
      seat.items!.splice(seat.items!.indexOf('tissue'), 1);
      seat.itemUsed = 'tissue';
      seat.away = !tooFew;
    }
    showItem(state, 'tissue', going.map((s) => s.seat), tooFew ? { void: true } : {});
  }
  for (const seat of state.seats) seat.onBreak = false;
  dealRound(state, now, state.items!.starter ?? undefined);
}

function showItem(state: TableEngineState, item: ItemId, seats: number[], more: Partial<ItemEvent>): void {
  state.items!.event = { n: (state.items!.event?.n ?? 0) + 1, item, seats, target: null, ...more };
}

/** The item leaves the hand and lies on the table, for all to see. */
function spendItem(state: TableEngineState, seatIdx: number, item: ItemId, more: Partial<ItemEvent>): void {
  const seat = state.seats[seatIdx];
  seat.items!.splice(seat.items!.indexOf(item), 1);
  seat.itemUsed = item;
  showItem(state, item, [seatIdx], more);
}

/** Whether an item can be used on this seat by another one: in the round, and not the user. */
export function canBeTarget(state: TableEngineState, seatIdx: number, item: ItemId, target: number): boolean {
  const seat = Number.isInteger(target) ? state.seats[target] : undefined;
  if (!seat || !seat.alive || seat.away || target === seatIdx) return false;
  if (item === 'fruit') return seat.handCount > 0;
  if (item === 'boss_call') return seat.checkedApps.length < WORK_APPS.length - 2;
  if (item === 'pot') return !(state.items?.passed ?? []).includes(target);
  return false;
}

/** Why a seat cannot use an item just now, or null when it can. Says nothing that the seat does not know. */
export function itemRefusal(state: TableEngineState, seatIdx: number, item: ItemId): string | null {
  const seat = state.seats[seatIdx];
  const def = ITEMS.find((one) => one.id === item);
  if (state.gameMode !== 'items' || !state.items || !def) return 'no items in this mode';
  if (!seat || !seat.alive || seat.away) return 'seat not alive';
  if (!seat.items?.includes(item)) return 'you do not hold this item';
  if (seat.itemUsed) return 'one item a round';
  if (def.moment === 'before_deal') return 'use it before the deal';
  if (def.moment === 'before_phone') {
    if (state.phase !== 'phone_check' || state.punishedSeat !== seatIdx) return 'not your phone check';
  } else if (state.phase !== 'playing' || state.turnSeat !== seatIdx) return 'not your turn';
  if (item === 'fruit' || item === 'boss_call' || item === 'pot') {
    return state.seats.some((s) => canBeTarget(state, seatIdx, item, s.seat)) ? null : 'nobody to use it on';
  }
  if (item === 'stamp') {
    // (with nobody left to play on, the rules have the play called at once)
    return state.seats.some((s) => s.alive && s.seat !== seatIdx && s.handCount > 0) ? null : 'nobody could play on';
  }
  if (item === 'shredder') return seat.hand.length >= 2 ? null : 'your last card has to be played';
  return null;
}

/** Use an item that is not part of a play (`applyPlayCards`) and not chosen in secret (`applyTakeBreak`). */
export function applyUseItem(state: TableEngineState, seatIdx: number, use: ItemUse, now: number): Outcome {
  const { item } = use;
  const no = itemRefusal(state, seatIdx, item);
  if (no) return { ok: false, error: no };
  if (item === 'stamp') return { ok: false, error: 'use it with a play' };
  const seat = state.seats[seatIdx];
  const table = state.items!;
  const targetSeat = use.targetSeat ?? -1;
  if ((item === 'fruit' || item === 'boss_call' || item === 'pot') && !canBeTarget(state, seatIdx, item, targetSeat)) {
    return { ok: false, error: 'not on this one' };
  }

  if (item === 'jammer') {
    // one message less to open
    spendItem(state, seatIdx, item, {});
    state.phase = 'item_shown';
    state.phaseEnteredMs = now;
    state.botThinkDelayMs = 0;
    state.deadlineMs = now + readingMs(state, ITEM_SHOWN_MS);
    return { ok: true };
  }
  if (item === 'pot') {
    // somebody else opens this one
    spendItem(state, seatIdx, item, { target: targetSeat });
    table.passed.push(seatIdx);
    state.punishedSeat = targetSeat;
    state.phaseEnteredMs = now;
    state.botThinkDelayMs = AI_PHONE_DELAY_MS;
    state.deadlineMs = now + PHONE_CHECK_TIMEOUT_MS;
    return { ok: true };
  }

  if (item === 'fruit') {
    seat.peek = { seat: targetSeat, cards: [...state.seats[targetSeat].hand] };
    spendItem(state, seatIdx, item, { target: targetSeat });
  } else if (item === 'boss_call') {
    const target = state.seats[targetSeat];
    const safe = remainingAppsForSeat(target).filter((app) => app !== target.bombApp);
    const apps: WorkAppId[] = [];
    // (two messages stay unread, whatever happens)
    const count = Math.min(2, safe.length - 1);
    for (let i = 0; i < count; i++) apps.push(safe.splice(Math.floor(rnd() * safe.length), 1)[0]);
    target.checkedApps.push(...apps);
    spendItem(state, seatIdx, item, { target: targetSeat, apps });
  } else if (item === 'change') {
    if (!use.card || !TARGET_CARDS.includes(use.card) || use.card === state.targetCard) return { ok: false, error: 'pick another card' };
    state.targetCard = use.card;
    spendItem(state, seatIdx, item, { card: use.card });
  } else if (item === 'shredder') {
    const index = use.cardIndex ?? -1;
    if (!Number.isInteger(index) || index < 0 || index >= seat.hand.length) return { ok: false, error: 'no such card' };
    // (gone, and only its owner knows what it was)
    seat.roundPlayed = [...(seat.roundPlayed ?? []), ...seat.hand.splice(index, 1)];
    seat.handCount = seat.hand.length;
    spendItem(state, seatIdx, item, {});
  } else if (item === 'chair') {
    table.turnDir = table.turnDir === 1 ? -1 : 1;
    spendItem(state, seatIdx, item, {});
  } else {
    table.urges += 1;
    spendItem(state, seatIdx, item, {});
  }
  // the turn goes on, with its full time
  state.phaseEnteredMs = now;
  state.botThinkDelayMs = randomBotThinkDelayMs();
  state.deadlineMs = now + TURN_TIMEOUT_MS;
  return { ok: true };
}

/** How many messages the loser of this round has to open. */
function opensOwed(state: TableEngineState, loser: number): number {
  const out = state.seats.filter((s) => !s.alive).length;
  return (state.seats[loser].itemUsed === 'fruit' ? 2 + out : 1) + state.items!.urges;
}

/** The next message that is owed, or the next round, or the end. */
function nextOpen(state: TableEngineState, now: number): void {
  const survivors = aliveSeats(state);
  while (survivors.length > 1 && state.punishQueue.length > 0) {
    const next = state.punishQueue.shift()!;
    if (!state.seats[next]?.alive) continue;
    state.punishedSeat = next;
    state.phoneResult = null;
    state.items!.passed = [];
    state.phase = 'phone_check';
    state.phaseEnteredMs = now;
    state.botThinkDelayMs = AI_PHONE_DELAY_MS;
    state.deadlineMs = now + PHONE_CHECK_TIMEOUT_MS;
    return;
  }
  // (whoever lost the round begins the next one, also when somebody else opened the message for them)
  const loser = state.items!.loser ?? 0;
  let starter = loser;
  for (let step = 0; step < state.seats.length && !state.seats[starter].alive; step++) starter = (loser + step + 1) % state.seats.length;
  startNewRound(state, now, starter);
}

/** When a phase of the item mode is over by itself (0: not one of them). People get the same grace as on their turn. */
export function itemPhaseDueMs(state: TableEngineState): number {
  if (state.phase === 'item_shown') return state.deadlineMs;
  if (state.phase !== 'item_discard' && state.phase !== 'item_break') return 0;
  return state.deadlineMs + (state.seats.some((s) => s.alive && !s.bot && s.connected) ? LATENCY_GRACE_MS : 0);
}

export function advanceItemPhase(state: TableEngineState, now: number): void {
  if (state.phase === 'item_discard') {
    // (time is up: the new one goes)
    for (const seat of state.seats) while (holdsTooMany(seat)) seat.items!.pop();
    openBreak(state, now);
  } else if (state.phase === 'item_break') closeBreak(state, now);
  else if (state.phase === 'item_shown') nextOpen(state, now);
}

/** What only this seat is told of the items; undefined in the other modes. */
export function privateItems(state: TableEngineState, seatIdx: number): PrivateItems | undefined {
  const seat = state.seats[seatIdx];
  if (!state.items || !seat) return undefined;
  return { mine: [...(seat.items ?? [])], peek: seat.peek ?? null, onBreak: seat.onBreak ?? false };
}

// ---------------- Liar's Dice (Traditional + Spot On + Wildcard 1s) ----------------

export function isBidHigher(nextQ: number, nextF: number, cur: DiceBid | null): boolean {
  if (nextQ < 1 || nextF < 1 || nextF > 6) return false;
  if (!cur) return true;
  if (nextQ > cur.quantity) return true;
  if (nextQ === cur.quantity && nextF > cur.face) return true;
  return false;
}

export function applyDiceBid(
  state: TableEngineState,
  seatIdx: number,
  quantity: number,
  face: number,
  now: number,
): { ok: boolean; error?: string } {
  if (state.gameMode !== 'dice' || state.phase !== 'playing' || state.turnSeat !== seatIdx) {
    return { ok: false, error: 'not your turn' };
  }
  const totalDice = aliveSeats(state).length * DICE_COUNT;
  if (quantity > totalDice || !isBidHigher(quantity, face, state.currentBid)) {
    return { ok: false, error: 'bid must be higher than current bid' };
  }
  state.currentBid = { seat: seatIdx, quantity, face };
  state.turnSeat = nextActiveSeat(state, seatIdx);
  state.phaseEnteredMs = now;
  state.botThinkDelayMs = randomBotThinkDelayMs();
  state.deadlineMs = now + TURN_TIMEOUT_MS;
  return { ok: true };
}

export function applyDiceCall(
  state: TableEngineState,
  callerSeat: number,
  callType: 'liar' | 'spot_on',
  now: number,
): { ok: boolean; error?: string } {
  if (state.gameMode !== 'dice' || state.phase !== 'playing' || state.turnSeat !== callerSeat) {
    return { ok: false, error: 'not your turn' };
  }
  if (!state.currentBid) return { ok: false, error: 'no bid to challenge' };

  const bid = state.currentBid;
  const allDice: Record<number, number[]> = {};
  let actualCount = 0;
  for (const s of aliveSeats(state)) {
    allDice[s.seat] = [...s.dice];
    for (const d of s.dice) {
      if (d === bid.face || (bid.face !== 1 && d === 1)) actualCount += 1;
    }
  }

  let punishedSeats: number[] = [];
  if (callType === 'spot_on') {
    if (actualCount === bid.quantity) {
      punishedSeats = aliveSeats(state).filter((s) => s.seat !== callerSeat).map((s) => s.seat);
    } else {
      punishedSeats = [callerSeat];
    }
  } else {
    punishedSeats = actualCount >= bid.quantity ? [callerSeat] : [bid.seat];
  }

  const shownMs = readingMs(state, DICE_REVEAL_DELAY_MS);
  for (const pIdx of punishedSeats) {
    const ps = state.seats[pIdx];
    if (!ps || !ps.alive) continue;
    ps.energyDrinks += 1;
    if (ps.energyDrinks >= DICE_MAX_DRINKS) {
      ps.alive = false;
      ps.overtimeApp = 'slack';
    }
  }

  state.diceReveal = { callerSeat, bidderSeat: bid.seat, callType, bid, actualCount, allDice, punishedSeats };
  state.phase = 'dice_reveal';
  state.phaseEnteredMs = now;
  state.botThinkDelayMs = 0;
  state.deadlineMs = now + shownMs;
  return { ok: true };
}

export function advanceAfterDiceReveal(state: TableEngineState, now: number): void {
  if (state.phase !== 'dice_reveal') return;
  const survivors = aliveSeats(state);
  if (survivors.length <= 1) {
    state.phase = 'ended';
    state.winnerSeat = survivors[0]?.seat ?? null;
    state.deadlineMs = 0;
    state.phaseEnteredMs = now;
    return;
  }
  const starter = state.diceReveal?.punishedSeats.find((i) => state.seats[i]?.alive) ?? survivors[0].seat;
  startNewRound(state, now, starter);
}

// ---------------- Combinatorial Probability Helpers for AI ----------------

/** base^n for a whole n >= 0, by plain multiplication so the Go twin gets the same bits. */
function powInt(base: number, n: number): number {
  let out = 1;
  for (let i = 0; i < n; i++) out *= base;
  return out;
}

function binomPmf(n: number, k: number, p: number): number {
  if (k < 0 || k > n) return 0;
  if (n === 0) return k === 0 ? 1 : 0;
  let coeff = 1;
  const kk = Math.min(k, n - k);
  for (let i = 1; i <= kk; i++) {
    coeff = (coeff * (n - kk + i)) / i;
  }
  return coeff * powInt(p, k) * powInt(1 - p, n - k);
}

function binomProbGe(n: number, k: number, p: number): number {
  if (k <= 0) return 1;
  if (k > n) return 0;
  let sum = 0;
  for (let i = k; i <= n; i++) {
    sum += binomPmf(n, i, p);
  }
  return Math.min(1, sum);
}

function hypergeomAllTruth(unknownTotal: number, remTruth: number, k: number): number {
  if (k <= 0) return 1;
  if (k > remTruth || k > unknownTotal || unknownTotal <= 0) return 0;
  let prob = 1;
  for (let i = 0; i < k; i++) {
    prob *= (remTruth - i) / (unknownTotal - i);
  }
  return prob;
}

function countMatchingDice(dice: number[], face: number, includeWildOnes = true): number {
  let c = 0;
  for (const d of dice) {
    if (d === face || (includeWildOnes && face !== 1 && d === 1)) c += 1;
  }
  return c;
}

// ---------------- 4-Difficulty Calibrated AI for All 4 Modes ----------------

export type AiMove = (
  | { action: 'call_liar' }
  | { action: 'play_cards'; cardIndices: number[]; stamp?: boolean }
  | { action: 'use_item'; use: ItemUse }
  | { action: 'dice_bid'; quantity: number; face: number }
  | { action: 'dice_call'; callType: 'liar' | 'spot_on' }
) & {
  /** Why the bot chose this. Drives its think time and acts; never sent to clients. */
  intent?: BotIntent;
  /** 0..1, how clear the decision was. Marginal decisions take longer. */
  confidence?: number;
};

function decideDiceAiTurn(state: TableEngineState, seat: InternalSeat, diff: AiDifficulty): AiMove {
  const survivors = aliveSeats(state);
  const aliveN = survivors.length;
  const totalDice = aliveN * DICE_COUNT;
  const unknownDice = Math.max(0, (aliveN - 1) * DICE_COUNT);
  const cur = state.currentBid;

  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const d of seat.dice) counts[d] += 1;
  let bestWildFace = 2;
  for (let f = 2; f <= 6; f++) {
    if (counts[f] >= counts[bestWildFace]) bestWildFace = f;
  }

  // --- Difficulty 0: Clueless Intern (misjudges wild 1s, bids by gut, calls on a whim now and then) ---
  if (diff === 0) {
    if (!cur) {
      const randFace = 1 + Math.floor(rnd() * 6);
      const randQ = Math.min(totalDice, 1 + Math.floor(rnd() * Math.min(4, totalDice)));
      return { action: 'dice_bid', quantity: randQ, face: randFace };
    }
    if (cur.quantity >= totalDice) {
      return { action: 'dice_call', callType: 'liar' };
    }
    if (rnd() < 0.03) {
      return { action: 'dice_call', callType: 'spot_on' };
    }
    const useWild = rnd() < 0.3;
    const naiveMy = countMatchingDice(seat.dice, cur.face, useWild);
    const naiveExp = naiveMy + unknownDice * 0.22;
    if (rnd() < botLevel(0).whim.dice || (cur.quantity > naiveExp + 2.2 && rnd() < 0.55)) {
      return { action: 'dice_call', callType: 'liar' };
    }
    if (cur.face < 6 && rnd() < 0.5) {
      return { action: 'dice_bid', quantity: cur.quantity, face: cur.face + 1 };
    }
    // a face it can see in its own cup, not one out of thin air
    const nextF = seat.dice[Math.floor(rnd() * seat.dice.length)] ?? 2;
    return { action: 'dice_bid', quantity: Math.min(totalDice, cur.quantity + 1), face: nextF };
  }

  // --- Difficulty 1: Office Regular (basic EV check, sequential stepping) ---
  if (diff === 1) {
    if (!cur) {
      const pickedFace = rnd() < 0.78 ? bestWildFace : 2 + Math.floor(rnd() * 5);
      const myCount = counts[pickedFace] + counts[1];
      const startQ = Math.max(1, Math.min(totalDice, myCount + (rnd() < 0.35 ? 1 : 0)));
      return { action: 'dice_bid', quantity: startQ, face: pickedFace };
    }
    if (cur.quantity >= totalDice) {
      return { action: 'dice_call', callType: 'liar' };
    }
    const myMatches = countMatchingDice(seat.dice, cur.face, true);
    const expected = myMatches + unknownDice * (cur.face === 1 ? 1 / 6 : 1 / 3);
    const overbid = cur.quantity - expected;
    if (Math.abs(overbid) < 0.25 && rnd() < 0.05) {
      return { action: 'dice_call', callType: 'spot_on' };
    }
    const callProb = overbid > 1.5 ? 0.82 : overbid > 0.65 ? 0.45 : overbid > 0 ? 0.14 : 0.035;
    if (rnd() < callProb) {
      return { action: 'dice_call', callType: 'liar' };
    }
    const nextFace = cur.face < 6 ? cur.face + 1 : rnd() < 0.25 ? 1 : 2;
    const nextQ = cur.face < 6 ? cur.quantity : Math.min(totalDice, cur.quantity + 1);
    return { action: 'dice_bid', quantity: nextQ, face: nextFace };
  }

  // --- Difficulty 2: Senior Lead (hand-aware face preference, disciplined EV threshold) ---
  if (diff === 2) {
    const myBest = counts[bestWildFace] + counts[1];
    if (!cur) {
      const q2 = Math.max(1, Math.min(totalDice, Math.floor(myBest + unknownDice * 0.16)));
      return { action: 'dice_bid', quantity: q2, face: bestWildFace };
    }
    if (cur.quantity >= totalDice) {
      return { action: 'dice_call', callType: 'liar' };
    }
    const myMatches = countMatchingDice(seat.dice, cur.face, true);
    const expected = myMatches + unknownDice * (cur.face === 1 ? 1 / 6 : 1 / 3);
    const overbid = cur.quantity - expected;

    if (aliveN >= 3 && seat.energyDrinks === 0 && Math.abs(overbid) < 0.18 && overbid >= 0 && rnd() < 0.1) {
      return { action: 'dice_call', callType: 'spot_on' };
    }

    let raiseQ = Math.min(totalDice, cur.quantity + 1);
    let raiseF = bestWildFace;
    let bestMargin = (counts[bestWildFace] + counts[1] + unknownDice / 3) - raiseQ;
    if (rnd() < 0.62) {
      for (let f = cur.face + 1; f <= 6; f++) {
        const margin = (counts[f] + counts[1] + unknownDice / 3) - cur.quantity;
        if (margin > bestMargin) {
          bestMargin = margin;
          raiseQ = cur.quantity;
          raiseF = f;
        }
      }
    } else if (cur.face < 6) {
      raiseQ = cur.quantity;
      raiseF = cur.face + 1;
    }

    const callProb = overbid > 1.25 ? 0.88 : overbid > 0.55 ? 0.52 : overbid > 0.1 ? 0.14 : 0.012;
    if (rnd() < callProb) {
      return { action: 'dice_call', callType: 'liar' };
    }
    return { action: 'dice_bid', quantity: raiseQ, face: raiseF };
  }

  // --- Difficulty 3: Ruthless Director (Exact Binomial PMF/CDF + Safe Pressure Squeeze + Nash Survival Utility) ---
  if (!cur) {
    const myBest = counts[bestWildFace] + counts[1];
    let optimalQ = Math.max(1, myBest);
    for (let q = Math.max(1, myBest); q <= totalDice; q++) {
      const pTrue = binomProbGe(unknownDice, q - myBest, 1 / 3);
      if (pTrue >= 0.86) optimalQ = q;
      else break;
    }
    return { action: 'dice_bid', quantity: optimalQ, face: bestWildFace };
  }

  const pCur = cur.face === 1 ? 1 / 6 : 1 / 3;
  const myCurMatches = countMatchingDice(seat.dice, cur.face, true);
  const pCurTrue = binomProbGe(unknownDice, cur.quantity - myCurMatches, pCur);
  const pCurExact = binomPmf(unknownDice, cur.quantity - myCurMatches, pCur);
  const winLiarProb = 1 - pCurTrue;

  if (cur.quantity >= totalDice) {
    if (pCurExact > winLiarProb && pCurExact >= 0.45) {
      return { action: 'dice_call', callType: 'spot_on' };
    }
    return { action: 'dice_call', callType: 'liar' };
  }

  let bestQ = cur.face < 6 ? cur.quantity : cur.quantity + 1;
  let bestF = cur.face < 6 ? cur.face + 1 : 2;
  let bestRaiseProb = -1;

  const maxSearchQ = Math.min(totalDice, cur.quantity + 2);
  for (let q = cur.quantity; q <= maxSearchQ; q++) {
    for (let f = 1; f <= 6; f++) {
      if (!isBidHigher(q, f, cur)) continue;
      const myM = countMatchingDice(seat.dice, f, true);
      const pf = f === 1 ? 1 / 6 : 1 / 3;
      const pTrue = binomProbGe(unknownDice, q - myM, pf);
      if (pTrue >= 0.86 && bestRaiseProb >= 0.86) {
        if (q > bestQ || (q === bestQ && pTrue >= bestRaiseProb)) {
          bestRaiseProb = pTrue;
          bestQ = q;
          bestF = f;
        }
      } else if (pTrue > bestRaiseProb + 1e-6) {
        bestRaiseProb = pTrue;
        bestQ = q;
        bestF = f;
      }
    }
  }

  const estChallengeProb = bestRaiseProb >= 0.65 ? 0.18 : bestRaiseProb >= 0.38 ? 0.5 : 0.76;
  const effectiveRaiseSurvival = 1 - estChallengeProb * (1 - bestRaiseProb);

  const spotOnScore = pCurExact * (1 + (aliveN - 1) * (seat.energyDrinks === 0 ? 0.22 : 0.04));
  if (spotOnScore > Math.max(winLiarProb, effectiveRaiseSurvival) && pCurExact >= 0.4) {
    return { action: 'dice_call', callType: 'spot_on' };
  }

  const bidder = state.seats[cur.seat];
  const killBonus = bidder && bidder.energyDrinks >= DICE_MAX_DRINKS - 1 ? 0.03 : 0;

  if (winLiarProb + killBonus >= effectiveRaiseSurvival) {
    return { action: 'dice_call', callType: 'liar' };
  }
  return { action: 'dice_bid', quantity: bestQ, face: bestF };
}

// ---------------- What the table has seen (public information only) ----------------

const CALL_RATE_PRIOR = 0.3;
const CALL_RATE_PRIOR_WEIGHT = 3;
const LIE_RATE_PRIOR = 0.4;
const LIE_RATE_PRIOR_WEIGHT = 2;

/** Smoothed share of chances on which a seat called a bluff. */
export function observedCallRate(seat: Pick<InternalSeat, 'callOpps' | 'callsMade'>): number {
  const opps = seat.callOpps ?? 0;
  const made = seat.callsMade ?? 0;
  return (made + CALL_RATE_PRIOR * CALL_RATE_PRIOR_WEIGHT) / (opps + CALL_RATE_PRIOR_WEIGHT);
}

/** Smoothed share of a seat's revealed plays that were lies. */
export function observedLieRate(seat: Pick<InternalSeat, 'caughtLies' | 'honestPlays'>): number {
  return (
    (seat.caughtLies + LIE_RATE_PRIOR * LIE_RATE_PRIOR_WEIGHT) /
    (seat.caughtLies + seat.honestPlays + LIE_RATE_PRIOR_WEIGHT)
  );
}

/** Chance that the next unread message a seat opens is the overtime one. */
export function seatDeathRisk(seat: Pick<InternalSeat, 'checkedApps'>): number {
  return 1 / Math.max(1, WORK_APPS.length - seat.checkedApps.length);
}

function clampNum(val: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, val));
}

function comb(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  const kk = Math.min(k, n - k);
  let c = 1;
  for (let i = 1; i <= kk; i++) c = (c * (n - kk + i)) / i;
  return c;
}

/** Chance that at least `k` of `drawn` cards are true, drawn from `unknownTotal` cards holding `remTruth` true ones. */
function hypergeomAtLeast(unknownTotal: number, remTruth: number, drawn: number, k: number): number {
  if (k <= 0) return 1;
  const h = Math.min(drawn, unknownTotal);
  if (k > remTruth || k > h) return 0;
  const denom = comb(unknownTotal, h);
  if (denom <= 0) return 0;
  let sum = 0;
  const top = Math.min(h, remTruth);
  for (let j = k; j <= top; j++) sum += comb(remTruth, j) * comb(unknownTotal - remTruth, h - j);
  return Math.min(1, sum / denom);
}

function tagDiceMove(state: TableEngineState, seat: InternalSeat, move: AiMove): AiMove {
  const aliveN = aliveSeats(state).length;
  if (move.action === 'dice_bid') {
    const own = countMatchingDice(seat.dice, move.face, true);
    const others = Math.max(0, (aliveN - 1) * DICE_COUNT);
    const over = move.quantity - (own + others * (move.face === 1 ? 1 / 6 : 1 / 3));
    const bluff = own === 0 || over > 0.35;
    return { ...move, intent: bluff ? 'bluff_forced' : 'truth', confidence: clampNum(0.75 - over * 0.2, 0.2, 0.9) };
  }
  if (move.action === 'dice_call') {
    const sure = !!state.currentBid && state.currentBid.quantity >= aliveN * DICE_COUNT;
    return { ...move, intent: sure ? 'call_sure' : 'call_gamble', confidence: sure ? 0.95 : 0.5 };
  }
  return move;
}

/**
 * The bot's move for its turn. Reads only what a player in that seat could know: its own hand,
 * the cards it laid itself this round, and what is public on the table (card counts, opened
 * messages, who called and who was caught). It never looks at another seat's cards, at the
 * face-down pile, or at which message means overtime.
 */
export function decideAiTurn(state: TableEngineState, seatIdx: number): AiMove {
  const seat = state.seats[seatIdx];
  let diff = seat.difficulty;
  // The difficulty knob (`asRegular` in shared/botPersona.ts): now and then a turn is played the 老员工 way. One random
  // number when the knob is set, whatever the table holds.
  const asRegular = botLevel(diff).asRegular[state.gameMode] ?? 0;
  if (asRegular > 0 && rnd() < asRegular) diff = 1;

  if (state.gameMode === 'dice') {
    return tagDiceMove(state, seat, decideDiceAiTurn(state, seat, diff));
  }
  return decideCardAiTurn(state, seat, diff);
}

function decideCardAiTurn(state: TableEngineState, seat: InternalSeat, diff: AiDifficulty): AiMove {
  const seatIdx = seat.seat;
  const lv = botLevel(diff);
  const persona = botPersona(seat.charId);
  const target = state.targetCard;
  // the play this seat may call: not one with a stamp on it; and what it has to be true to (the card can have been changed)
  const facing = state.items?.stamped ? null : state.lastPlay;
  const asked = facing?.target ?? target;
  // (a hand seen with a 怪果, if its owner has played exactly once since)
  const seen = facing && seat.peek?.seat === facing.seat && seat.peek.cards.length === state.seats[facing.seat].handCount + facing.cards.length ? seat.peek.cards : null;
  const seenTrue = seen ? seen.filter((c) => isCardTruthful(c, asked)).length : 0;
  const maxN = state.gameMode === 'chaos' ? 1 : MAX_PLAY_CARDS;
  const truthIdx: number[] = [];
  const lieIdx: number[] = [];
  let devilIdx = -1;
  let masterIdx = -1;
  let chaosIdx = -1;

  seat.hand.forEach((c, i) => {
    if (c === 'DEVIL') devilIdx = i;
    else if (c === 'MASTER') masterIdx = i;
    else if (c === 'CHAOS') chaosIdx = i;
    else if (isCardTruthful(c, target)) truthIdx.push(i);
    else lieIdx.push(i);
  });

  const survivors = aliveSeats(state);
  const aliveN = survivors.length;
  const otherHolders = survivors.filter((s) => s.seat !== seatIdx && s.hand.length > 0);
  const otherAliveWithCards = otherHolders.length;

  const play = (cardIndices: number[], intent?: BotIntent, confidence?: number): AiMove => {
    let why = intent;
    if (!why) {
      const cards = cardIndices.map((i) => seat.hand[i]);
      if (cards.some((c) => c === 'DEVIL' || c === 'MASTER' || c === 'CHAOS')) why = 'special';
      else if (cards.some((c) => !isCardTruthful(c, target))) why = truthIdx.length > 0 ? 'bluff_clumsy' : 'bluff_forced';
      else why = 'truth';
    }
    const conf =
      confidence ??
      (why === 'truth' ? 0.85 : why === 'special' ? 0.75 : why === 'trap' ? 0.7 : why === 'bluff_planned' ? 0.6 : 0.35);
    return { action: 'play_cards', cardIndices, intent: why, confidence: conf };
  };
  const call = (pLie: number, threshold: number): AiMove => ({
    action: 'call_liar',
    intent: pLie >= 0.9 ? 'call_sure' : 'call_gamble',
    confidence: clampNum(0.5 + (pLie - threshold) * 1.5, 0.2, 0.98),
  });

  // --- Level 0, 实习生: forgets the true card, panics, lies in clumsy handfuls ---
  if (diff === 0) {
    if (facing) {
      const opponentEmptied = state.seats[facing.seat].hand.length === 0;
      const playedCount = facing.cards.length;
      const whim = lv.whim[state.gameMode] ?? 0;
      const naiveCallProb = opponentEmptied || playedCount >= 3 ? Math.max(0.42, whim) : whim;
      if (rnd() < naiveCallProb) {
        return { action: 'call_liar', intent: 'call_gamble', confidence: 0.3 };
      }
    }
    if (state.gameMode === 'chaos') {
      if (lieIdx.length > 0 && rnd() < 0.72) {
        return play([lieIdx[0]]);
      }
      if (truthIdx.length > 0) return play([truthIdx[0]]);
      return play([0]);
    }
    if (devilIdx >= 0 && (seat.hand.length === 1 || rnd() < 0.12)) {
      return play([devilIdx]);
    }
    const nonDevil = seat.hand.map((_, i) => i).filter((i) => i !== devilIdx);
    if (nonDevil.length > 0 && rnd() < 0.6) {
      const shuffledIdx = shuffle(nonDevil);
      const cnt = Math.min(maxN, shuffledIdx.length, rnd() < 0.55 ? 2 : 1);
      return play(shuffledIdx.slice(0, cnt));
    }
    if (truthIdx.length > 0) {
      const dump = Math.min(maxN, truthIdx.length, truthIdx.length >= 2 && rnd() < 0.7 ? 2 : 1);
      return play(truthIdx.slice(0, dump));
    }
    if (lieIdx.length > 0) {
      const lieCnt = Math.min(maxN, lieIdx.length, lieIdx.length >= 2 && rnd() < 0.6 ? 2 : 1);
      return play(lieIdx.slice(0, lieCnt));
    }
    return play([0]);
  }

  // --- Level 1, 老员工: knows the rules, true cards first, an impulsive lie now and then ---
  if (diff >= 1 && facing && seen && seenTrue < facing.cards.length) {
    return { action: 'call_liar', intent: 'call_sure', confidence: 0.98 };
  }
  if (diff === 1) {
    if (facing && !seen) {
      const prevSeat = state.seats[facing.seat];
      const playedCount = facing.cards.length;
      const opponentEmptied = prevSeat.hand.length === 0;
      let liarProb = 0.14 + (playedCount - 1) * 0.16 + truthIdx.length * 0.055 + (opponentEmptied ? 0.34 : 0);
      liarProb += lv.memory * (observedLieRate(prevSeat) - LIE_RATE_PRIOR) * 0.5;
      liarProb *= 1 + 0.25 * persona.call;
      const pCall = clampNum(liarProb, 0.09, 0.86);
      if (rnd() < pCall) {
        return { action: 'call_liar', intent: 'call_gamble', confidence: 0.25 + pCall * 0.6 };
      }
    }
    if (devilIdx >= 0 && (seat.hand.length === 1 || rnd() < 0.24)) {
      return play([devilIdx]);
    }
    if (masterIdx >= 0 && rnd() < 0.38) {
      return play([masterIdx]);
    }
    if (chaosIdx >= 0 && rnd() < 0.3) {
      return play([chaosIdx]);
    }
    if (truthIdx.length > 0) {
      if (lieIdx.length > 0 && rnd() < lv.impulseBluff * (1 + 0.5 * persona.bluff)) {
        return play([lieIdx[0]], 'bluff_clumsy');
      }
      const cnt = Math.min(maxN, truthIdx.length, truthIdx.length >= 2 && rnd() < 0.32 ? 2 : 1);
      return play(truthIdx.slice(0, cnt));
    }
    if (lieIdx.length > 0) {
      const lieCnt = Math.min(maxN, lieIdx.length, maxN > 1 && lieIdx.length >= 2 && rnd() < 0.2 ? 2 : 1);
      return play(lieIdx.slice(0, lieCnt));
    }
    return play([0]);
  }

  // --- Shared reading of the table for levels 2 and 3 ---
  const deckTotal = state.gameMode === 'chaos' ? 12 : 20;
  const totalTruthInDeck = state.gameMode === 'chaos' ? 5 : state.gameMode === 'devil' ? 7 : 8;
  const hasSafeCard = truthIdx.length > 0 || devilIdx >= 0 || masterIdx >= 0;
  const myDeathRisk = seatDeathRisk(seat);

  const nextIdx = nextActiveSeat(state, seatIdx);
  const nextSeat = nextIdx !== seatIdx ? state.seats[nextIdx] : null;
  const blendedCallRate = (s: InternalSeat): number =>
    CALL_RATE_PRIOR + lv.memory * (observedCallRate(s) - CALL_RATE_PRIOR);
  /** Estimated chance that the next player calls a play of `k` cards that leaves me `handAfter`. */
  const pCallEst = (k: number, handAfter: number): number => {
    if (!nextSeat) return 1; // nobody else holds cards: the play is checked for certain
    let p = blendedCallRate(nextSeat) * (k === 1 ? 0.8 : k === 2 ? 1.3 : 1.75);
    if (handAfter === 0) p *= 1.45;
    if (seatDeathRisk(nextSeat) >= 0.3) p *= 0.8; // a player close to overtime is slow to call
    return clampNum(p, 0.03, 0.95);
  };
  /** Chance of lying now on purpose, to keep a true card for a later and more dangerous play. */
  const plannedBluffChance = (): number => {
    if (lv.planBluff <= 0 || truthIdx.length === 0 || lieIdx.length === 0 || !nextSeat) return 0;
    const pNow = pCallEst(1, seat.hand.length - 1);
    let othersMaxHand = 0;
    let tableRate = 0;
    for (const s of otherHolders) {
      if (s.hand.length > othersMaxHand) othersMaxHand = s.hand.length;
      tableRate += blendedCallRate(s);
    }
    tableRate /= Math.max(1, otherHolders.length);
    let base: number;
    if (othersMaxHand <= 1 && seat.hand.length >= 2 && truthIdx.length === 1) {
      // Everyone else is about to run out: my last card will be checked for certain. Keep the true one for it.
      base = 1.4 * (1 - pNow);
    } else {
      // A table that lets plays pass runs its rounds deep, and deep rounds are won with true cards.
      const passive = clampNum(1 - tableRate / CALL_RATE_PRIOR, 0, 1);
      base = (passive * clampNum(1 - pNow / 0.25, 0, 1)) / truthIdx.length;
      if (seat.hand.length < 3) base *= 0.5;
    }
    const p = lv.planBluff * base * (1 + 0.3 * persona.bluff) * (1 - 0.6 * myDeathRisk);
    return clampNum(p, 0, 0.9);
  };
  /** Chance of laying two true cards at once: it looks greedy, and a caller pays for it. */
  const trapChance = (): number => {
    if (lv.trapRate <= 0 || maxN < 2 || truthIdx.length < 3 || !nextSeat) return 0;
    const eager = clampNum((blendedCallRate(nextSeat) - CALL_RATE_PRIOR) / 0.2, 0, 1);
    const p = lv.trapRate * (0.25 + 1.5 * eager) * (1 + 0.3 * persona.bait + 0.2 * persona.showy);
    return clampNum(p, 0, 0.8);
  };

  // --- Level 2, 老油条: counts the deck, baits with DEVIL / MASTER, saves a true card when the table is asleep ---
  if (diff === 2) {
    const unknownCards = Math.max(1, deckTotal - seat.hand.length);
    const remTruth = Math.max(0, totalTruthInDeck - seat.hand.filter((c) => isCardTruthful(c, asked)).length);
    if (facing && !seen) {
      const prevSeat = state.seats[facing.seat];
      const playedCount = facing.cards.length;
      const opponentEmptied = prevSeat.hand.length === 0;

      const spotsEndgame = otherAliveWithCards === 0 && rnd() < 0.25;
      if (spotsEndgame && !hasSafeCard && chaosIdx < 0) {
        return { action: 'call_liar', intent: 'call_gamble', confidence: 0.5 };
      }
      if (!(spotsEndgame && hasSafeCard)) {
        const pAllTruth = hypergeomAllTruth(unknownCards, remTruth, playedCount);
        const prevHandBefore = prevSeat.hand.length + playedCount;
        const selectionBoost =
          playedCount === 1 ? 1 + 0.28 * Math.min(4, prevHandBefore - 1) : 1 + 0.1 * (prevHandBefore - playedCount);
        const estTruth = Math.min(0.95, pAllTruth * selectionBoost);
        let pLie = 1 - estTruth;
        if (opponentEmptied && playedCount >= 2) pLie = Math.min(0.95, pLie + 0.16);
        pLie += prevSeat.caughtLies * 0.045 - prevSeat.honestPlays * 0.02;

        if (state.gameMode === 'devil' && playedCount === 1 && devilIdx < 0) {
          pLie *= hasSafeCard ? 0.4 : 0.58;
        }
        if (state.gameMode === 'chaos' && (masterIdx < 0 || chaosIdx < 0)) {
          pLie *= hasSafeCard ? 0.75 : 0.85;
        }

        const thresh = (hasSafeCard && aliveN >= 3 ? 0.62 : 0.55) - 0.04 * persona.call;
        if (pLie + (rnd() - 0.5) * 0.28 >= thresh) {
          return call(pLie, thresh);
        }
      }
    }

    if (devilIdx >= 0) {
      if (seat.hand.length === 2 && truthIdx.length === 1 && rnd() < 0.6) {
        return play([truthIdx[0]]);
      }
      if (truthIdx.length === 0 || seat.hand.length === 1 || rnd() < 0.6) {
        return play([devilIdx]);
      }
    }
    if (masterIdx >= 0 && (truthIdx.length === 0 || seat.hand.length === 1 || rnd() < 0.58)) {
      return play([masterIdx]);
    }
    if (truthIdx.length > 0) {
      const pBluff = plannedBluffChance();
      if (pBluff > 0 && rnd() < pBluff) {
        return play([lieIdx[0]], 'bluff_planned');
      }
      const pTrap = trapChance();
      if (pTrap > 0 && rnd() < pTrap) {
        return play(truthIdx.slice(0, 2), 'trap');
      }
      const cnt = Math.min(maxN, truthIdx.length, truthIdx.length >= 2 && rnd() < 0.16 ? 2 : 1);
      return play(truthIdx.slice(0, cnt));
    }
    if (chaosIdx >= 0) {
      return play([chaosIdx]);
    }
    if (lieIdx.length > 0) {
      const lieCnt = Math.min(maxN, lieIdx.length, maxN > 1 && lieIdx.length >= 2 && rnd() < 0.08 ? 2 : 1);
      return play(lieIdx.slice(0, lieCnt));
    }
    return play([0]);
  }

  // --- Level 3, 老狐狸: remembers its own cards and everyone's habits, plans the round, lies when it is cheap ---
  const myPlayed = seat.roundPlayed ?? [];
  const myPlayedTruth = myPlayed.filter((c) => isCardTruthful(c, asked)).length;
  const unknownCards = Math.max(1, deckTotal - seat.hand.length - myPlayed.length);
  const remTruth = Math.max(0, totalTruthInDeck - seat.hand.filter((c) => isCardTruthful(c, asked)).length - myPlayedTruth);

  if (facing && !seen) {
    const prevSeat = state.seats[facing.seat];
    const playedCount = facing.cards.length;
    const opponentEmptied = prevSeat.hand.length === 0;

    if (otherAliveWithCards === 0) {
      if (hasSafeCard) {
        // Never challenge: the next play is checked for certain, and a true card (or DEVIL / MASTER) wins it.
      } else if (chaosIdx >= 0) {
        const pT = hypergeomAllTruth(unknownCards, remTruth, playedCount);
        if (pT < 0.32 && myDeathRisk > 0.34) {
          return call(1 - pT, 0.5);
        }
      } else {
        return { action: 'call_liar', intent: 'call_gamble', confidence: 0.5 };
      }
    } else {
      const pAllTruth = hypergeomAllTruth(unknownCards, remTruth, playedCount);
      const unseenDevil = state.gameMode === 'devil' && playedCount === 1 && devilIdx < 0 ? 1 : 0;
      const unseenMaster = state.gameMode === 'chaos' && masterIdx < 0 ? 1 : 0;
      const unseenChaos = state.gameMode === 'chaos' && chaosIdx < 0 ? 1 : 0;

      if (pAllTruth === 0 && unseenDevil === 0 && unseenMaster === 0 && unseenChaos === 0) {
        return { action: 'call_liar', intent: 'call_sure', confidence: 0.98 };
      }

      const prevHandBefore = prevSeat.hand.length + playedCount;
      let pHadEnoughTruth = 0;
      if (remTruth >= playedCount) {
        if (playedCount === 1) {
          pHadEnoughTruth = hypergeomAtLeast(unknownCards, remTruth, prevHandBefore, 1);
        } else {
          pHadEnoughTruth = Math.min(0.95, pAllTruth * (1 + 0.25 * (prevHandBefore - playedCount)));
        }
      }

      let pHonestPlay = pHadEnoughTruth * (playedCount >= 3 ? 0.62 : playedCount === 2 ? 0.78 : 0.92);
      if (opponentEmptied && prevHandBefore >= 2) pHonestPlay *= 0.76;

      const repShift = prevSeat.caughtLies * 0.08 - prevSeat.honestPlays * 0.035;
      let pCatchableLie = clampNum(1 - pHonestPlay + repShift, 0, 1);

      if (unseenDevil > 0) {
        const pDevilTrap = Math.min(0.35, (1 / unknownCards) * 1.9);
        pCatchableLie -= pDevilTrap * (1.15 + myDeathRisk * 0.6);
      }
      if (unseenMaster > 0 || unseenChaos > 0) {
        const trapCount = unseenMaster + unseenChaos * 0.85;
        const pChaosTrap = Math.min(0.45, (trapCount / unknownCards) * 1.45);
        pCatchableLie -= pChaosTrap * (0.9 + myDeathRisk * 0.4);
      }

      let threshold = 0.56;
      if (hasSafeCard && aliveN >= 3) {
        threshold = 0.68 + myDeathRisk * 0.16;
      } else if (!hasSafeCard && chaosIdx < 0) {
        // Nothing true to lay: calling now beats lying later.
        threshold = 0.38 + myDeathRisk * 0.08;
      } else if (aliveN === 2) {
        threshold = 0.52 + myDeathRisk * 0.08;
      }
      // Pressure: a likely liar whose phone is nearly out of safe messages is worth a bolder call.
      if (seatDeathRisk(prevSeat) >= 0.3) threshold -= 0.04;
      threshold -= 0.04 * persona.call;

      if (pCatchableLie >= threshold) {
        return call(pCatchableLie, threshold);
      }
    }
  }

  if (devilIdx >= 0) {
    if (otherAliveWithCards === 0 || seat.hand.length === 1 || truthIdx.length === 0) {
      return play([devilIdx]);
    }
    if (seat.hand.length === 2 && truthIdx.length === 1) {
      return play([truthIdx[0]]);
    }
    if (state.pile.length >= 2 || rnd() < 0.72) {
      return play([devilIdx]);
    }
  }

  if (masterIdx >= 0) {
    if (otherAliveWithCards === 0 || seat.hand.length === 1 || truthIdx.length === 0) {
      return play([masterIdx]);
    }
    if (seat.hand.length === 2 && truthIdx.length === 1) {
      return play([truthIdx[0]]);
    }
    return play([masterIdx]);
  }

  if (chaosIdx >= 0) {
    const maxOppChecked = Math.max(
      0,
      ...survivors.filter((s) => s.seat !== seatIdx).map((s) => s.checkedApps.length),
    );
    if (truthIdx.length === 0 || (seat.checkedApps.length <= 1 && maxOppChecked >= 4)) {
      return play([chaosIdx]);
    }
  }

  if (truthIdx.length > 0) {
    const onlyTruthsLeft = lieIdx.length === 0 && devilIdx < 0 && masterIdx < 0 && chaosIdx < 0;
    if (onlyTruthsLeft) {
      const exitCount = truthIdx.length === 4 && maxN === 3 ? 2 : Math.min(maxN, truthIdx.length);
      // Several true cards in one go look greedy: honest, and bait at the same time.
      return play(truthIdx.slice(0, exitCount), exitCount >= 2 ? 'trap' : 'truth');
    }
    if (otherAliveWithCards === 0) {
      return play([truthIdx[0]], 'trap', 0.95);
    }
    const pBluff = plannedBluffChance();
    if (pBluff > 0 && rnd() < pBluff) {
      return play([lieIdx[0]], 'bluff_planned');
    }
    const pTrap = trapChance();
    if (pTrap > 0 && rnd() < pTrap) {
      return play(truthIdx.slice(0, 2), 'trap');
    }
    return play([truthIdx[0]]);
  }

  if (lieIdx.length > 0) {
    // No true card left: one card at a time. Two at once gets checked far too often to be worth it.
    return play([lieIdx[0]]);
  }
  return play([0]);
}

export function decideAiTarget(state: TableEngineState, chooserSeat: number): number {
  const chooser = state.seats[chooserSeat];
  const diff = chooser?.difficulty ?? 1;
  const cands = aliveSeats(state).filter((s) => s.seat !== chooserSeat);
  if (cands.length === 0) return chooserSeat;

  // Diff 0 (Intern): completely random scapegoat pick
  if (diff === 0) {
    return cands[Math.floor(rnd() * cands.length)].seat;
  }

  // Diff 1 (Regular): 55% random, 45% most checked apps
  if (diff === 1 && rnd() < 0.55) {
    return cands[Math.floor(rnd() * cands.length)].seat;
  }

  // Diff 2 (Senior): highest checkedApps (random tie-break)
  if (diff === 2) {
    const shuffled = shuffle(cands);
    shuffled.sort((a, b) => b.checkedApps.length - a.checkedApps.length);
    return shuffled[0].seat;
  }

  // Diff 3 (Ruthless Director): prioritize lethal elimination (most checkedApps), tie-breaking against strongest disciplined table threat
  // (a tie that is left goes either way: never by seat number, which would always pick the first seat)
  const order = shuffle(cands);
  order.sort((a, b) => {
    if (b.checkedApps.length !== a.checkedApps.length) {
      return b.checkedApps.length - a.checkedApps.length;
    }
    const threatA = (a.honestPlays - a.caughtLies) * 2 + a.hand.length;
    const threatB = (b.honestPlays - b.caughtLies) * 2 + b.hand.length;
    return threatB - threatA;
  });
  return order[0].seat;
}

export function decideAiPhoneApp(seat: InternalSeat): WorkAppId {
  const left = remainingAppsForSeat(seat);
  return left[Math.floor(rnd() * left.length)] ?? WORK_APPS[0];
}

export function toPublicState(state: TableEngineState): PublicGameState {
  return {
    roomId: state.roomId,
    code: state.code,
    isPrivate: state.isPrivate,
    gameMode: state.gameMode,
    hostSeat: state.hostSeat,
    phase: state.phase,
    round: state.round,
    targetCard: state.targetCard,
    turnSeat: state.turnSeat,
    deadlineMs: state.deadlineMs,
    startedAt: state.startedAt ?? 0,
    night: state.night ?? null,
    pileCount: state.pile.length,
    lastPlay: state.lastPlay
      ? { seat: state.lastPlay.seat, count: state.lastPlay.cards.length, ...(state.items ? { target: state.lastPlay.target } : {}) }
      : null,
    reveal: state.reveal,
    chooserSeat: state.chooserSeat,
    punishedSeat: state.punishedSeat,
    punishQueue: [...state.punishQueue],
    phoneResult: state.phoneResult,
    currentBid: state.currentBid,
    diceReveal: state.diceReveal,
    winnerSeat: state.winnerSeat,
    rewardCoins: state.rewardCoins,
    rankDeltaWin: state.rankDeltaWin,
    rankDeltaLoss: state.rankDeltaLoss,
    seats: state.seats.map((s) => ({
      seat: s.seat,
      userId: s.userId,
      name: s.name,
      bot: s.bot,
      difficulty: s.difficulty,
      charId: s.charId,
      outfitId: s.outfitId,
      alive: s.alive,
      connected: s.connected,
      handCount: s.handCount,
      checkedApps: [...s.checkedApps],
      overtimeApp: s.overtimeApp,
      energyDrinks: s.energyDrinks,
    })),
    ...(state.items
      ? {
          items: {
            counts: state.seats.map((s) => s.items?.length ?? 0),
            used: state.seats.map((s) => s.itemUsed ?? null),
            away: state.seats.map((s) => s.away ?? false),
            turnDir: state.items.turnDir,
            urges: state.items.urges,
            stamped: state.items.stamped,
            passed: [...state.items.passed],
            event: state.items.event,
          },
        }
      : {}),
  };
}
