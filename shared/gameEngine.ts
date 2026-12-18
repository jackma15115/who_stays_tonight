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
  MAX_PLAY_CARDS,
  PHONE_BOMB_DELAY_MS,
  PHONE_CHECK_TIMEOUT_MS,
  PHONE_SAFE_DELAY_MS,
  REVEAL_DELAY_MS,
  ROUND_INTRO_MS,
  TARGET_CARDS,
  TURN_TIMEOUT_MS,
  WORK_APPS,
  type AiDifficulty,
  type CardType,
  type GameMode,
  type TargetCardType,
  type WorkAppId,
} from './constants.ts';
import type {
  DiceBid,
  DiceRevealInfo,
  GamePhase,
  PhoneResultInfo,
  PublicGameState,
  PublicSeat,
  RevealInfo,
} from './protocol.ts';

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
  botThinkDelayMs?: number;
  pile: CardType[];
  lastPlay: { seat: number; cards: CardType[] } | null;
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

export function randomBotThinkDelayMs(): number {
  return AI_THINK_MIN_MS + Math.floor(Math.random() * (AI_THINK_MAX_MS - AI_THINK_MIN_MS));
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
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function randomBombApp(): WorkAppId {
  return WORK_APPS[Math.floor(Math.random() * WORK_APPS.length)];
}

function rollDice(n: number): number[] {
  return Array.from({ length: n }, () => 1 + Math.floor(Math.random() * 6));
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

function nextAliveSeat(state: TableEngineState, fromSeat: number): number {
  for (let step = 1; step <= state.seats.length; step++) {
    const idx = (fromSeat + step) % state.seats.length;
    if (state.seats[idx]?.alive) return idx;
  }
  return fromSeat;
}

export function nextActiveSeat(state: TableEngineState, fromSeat: number): number {
  for (let step = 1; step <= state.seats.length; step++) {
    const idx = (fromSeat + step) % state.seats.length;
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
  state.pile = [];
  state.lastPlay = null;
  state.reveal = null;
  state.chooserSeat = null;
  state.punishedSeat = null;
  state.punishQueue = [];
  state.phoneResult = null;
  state.currentBid = null;
  state.diceReveal = null;
  state.phase = 'playing';

  if (state.gameMode === 'dice') {
    for (const seat of state.seats) {
      seat.hand = [];
      seat.handCount = 0;
      seat.dice = seat.alive ? rollDice(DICE_COUNT) : [];
    }
  } else {
    const targets = state.gameMode === 'chaos' ? CHAOS_TARGET_CARDS : TARGET_CARDS;
    state.targetCard = targets[Math.floor(Math.random() * targets.length)];
    const shuffled = buildDeck(state.gameMode);
    const dealN = state.gameMode === 'chaos' ? CHAOS_HAND_SIZE : HAND_SIZE;
    for (const seat of state.seats) {
      seat.dice = [];
      if (seat.alive) {
        seat.hand = shuffled.splice(0, dealN);
        seat.handCount = seat.hand.length;
      } else {
        seat.hand = [];
        seat.handCount = 0;
      }
    }
  }

  if (firstSeat !== undefined && state.seats[firstSeat]?.alive) {
    state.turnSeat = firstSeat;
  } else {
    state.turnSeat = survivors[Math.floor(Math.random() * survivors.length)].seat;
  }
  state.phaseEnteredMs = now;
  state.botThinkDelayMs = ROUND_INTRO_MS + randomBotThinkDelayMs();
  state.deadlineMs = now + ROUND_INTRO_MS + TURN_TIMEOUT_MS;
}

export function isCardTruthful(card: CardType, target: TargetCardType): boolean {
  return card === target || card === 'JOKER';
}

export function applyPlayCards(
  state: TableEngineState,
  seatIdx: number,
  cardIndices: number[],
  now: number,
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

  unique.sort((a, b) => b - a);
  const played: CardType[] = [];
  for (const idx of unique) played.push(seat.hand.splice(idx, 1)[0]);
  seat.handCount = seat.hand.length;
  state.pile.push(...played);
  state.lastPlay = { seat: seatIdx, cards: played };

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

  const targetSeat = state.lastPlay.seat;
  const played = state.lastPlay.cards;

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
    wasLie = played.some((c) => !isCardTruthful(c, state.targetCard));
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
  state.punishedSeat = punishedSeats[0] ?? null;
  state.phase = 'reveal';
  state.phaseEnteredMs = now;
  state.deadlineMs = now + REVEAL_DELAY_MS;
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
  if (hitBomb) {
    seat.alive = false;
    seat.overtimeApp = app;
    seat.hand = [];
    seat.handCount = 0;
  }

  state.phoneResult = { seat: seatIdx, app, hitBomb };
  state.phase = 'phone_result';
  state.phaseEnteredMs = now;
  state.botThinkDelayMs = 0;
  state.deadlineMs = now + (hitBomb ? PHONE_BOMB_DELAY_MS : PHONE_SAFE_DELAY_MS);
  return { ok: true };
}

export function advanceAfterPhoneResult(state: TableEngineState, now: number): void {
  if (state.phase !== 'phone_result') return;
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
  state.deadlineMs = now + DICE_REVEAL_DELAY_MS;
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

function binomPmf(n: number, k: number, p: number): number {
  if (k < 0 || k > n) return 0;
  if (n === 0) return k === 0 ? 1 : 0;
  let coeff = 1;
  const kk = Math.min(k, n - k);
  for (let i = 1; i <= kk; i++) {
    coeff = (coeff * (n - kk + i)) / i;
  }
  return coeff * Math.pow(p, k) * Math.pow(1 - p, n - k);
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

type AiMove =
  | { action: 'call_liar' }
  | { action: 'play_cards'; cardIndices: number[] }
  | { action: 'dice_bid'; quantity: number; face: number }
  | { action: 'dice_call'; callType: 'liar' | 'spot_on' };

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

  // --- Difficulty 0: Clueless Intern (misjudges wild 1s, random bids, reckless calls) ---
  if (diff === 0) {
    if (!cur) {
      const randFace = 1 + Math.floor(Math.random() * 6);
      const randQ = Math.min(totalDice, 1 + Math.floor(Math.random() * Math.min(4, totalDice)));
      return { action: 'dice_bid', quantity: randQ, face: randFace };
    }
    if (cur.quantity >= totalDice) {
      return { action: 'dice_call', callType: 'liar' };
    }
    if (Math.random() < 0.14) {
      return { action: 'dice_call', callType: 'spot_on' };
    }
    const useWild = Math.random() < 0.3;
    const naiveMy = countMatchingDice(seat.dice, cur.face, useWild);
    const naiveExp = naiveMy + unknownDice * 0.22;
    if (Math.random() < 0.28 || (cur.quantity > naiveExp + 2.2 && Math.random() < 0.55)) {
      return { action: 'dice_call', callType: 'liar' };
    }
    if (cur.face < 6 && Math.random() < 0.5) {
      return { action: 'dice_bid', quantity: cur.quantity, face: cur.face + 1 };
    }
    const nextF = 1 + Math.floor(Math.random() * 6);
    return { action: 'dice_bid', quantity: Math.min(totalDice, cur.quantity + 1), face: nextF };
  }

  // --- Difficulty 1: Office Regular (basic EV check, sequential stepping) ---
  if (diff === 1) {
    if (!cur) {
      const pickedFace = Math.random() < 0.78 ? bestWildFace : 2 + Math.floor(Math.random() * 5);
      const myCount = counts[pickedFace] + counts[1];
      const startQ = Math.max(1, Math.min(totalDice, myCount + (Math.random() < 0.35 ? 1 : 0)));
      return { action: 'dice_bid', quantity: startQ, face: pickedFace };
    }
    if (cur.quantity >= totalDice) {
      return { action: 'dice_call', callType: 'liar' };
    }
    const myMatches = countMatchingDice(seat.dice, cur.face, true);
    const expected = myMatches + unknownDice * (cur.face === 1 ? 1 / 6 : 1 / 3);
    const overbid = cur.quantity - expected;
    if (Math.abs(overbid) < 0.25 && Math.random() < 0.05) {
      return { action: 'dice_call', callType: 'spot_on' };
    }
    const callProb = overbid > 1.5 ? 0.82 : overbid > 0.65 ? 0.45 : overbid > 0 ? 0.14 : 0.035;
    if (Math.random() < callProb) {
      return { action: 'dice_call', callType: 'liar' };
    }
    const nextFace = cur.face < 6 ? cur.face + 1 : Math.random() < 0.25 ? 1 : 2;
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

    if (aliveN >= 3 && seat.energyDrinks === 0 && Math.abs(overbid) < 0.18 && overbid >= 0 && Math.random() < 0.1) {
      return { action: 'dice_call', callType: 'spot_on' };
    }

    let raiseQ = Math.min(totalDice, cur.quantity + 1);
    let raiseF = bestWildFace;
    let bestMargin = (counts[bestWildFace] + counts[1] + unknownDice / 3) - raiseQ;
    if (Math.random() < 0.62) {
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
    if (Math.random() < callProb) {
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

export function decideAiTurn(state: TableEngineState, seatIdx: number): AiMove {
  const seat = state.seats[seatIdx];
  const diff = seat.difficulty;

  if (state.gameMode === 'dice') {
    return decideDiceAiTurn(state, seat, diff);
  }

  // ---------------- Card Modes: classic / devil / chaos ----------------
  const target = state.targetCard;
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
  const otherAliveWithCards = survivors.filter((s) => s.seat !== seatIdx && s.hand.length > 0).length;

  // --- Difficulty 0: Clueless Intern (high blunder rate, forgets targetCard, panic liar calls) ---
  if (diff === 0) {
    if (state.lastPlay) {
      const opponentEmptied = state.seats[state.lastPlay.seat].hand.length === 0;
      const playedCount = state.lastPlay.cards.length;
      const basePanic = state.gameMode === 'chaos' ? 0.48 : state.gameMode === 'devil' ? 0.4 : 0.34;
      const naiveCallProb = opponentEmptied || playedCount >= 3 ? 0.42 : basePanic;
      if (Math.random() < naiveCallProb) {
        return { action: 'call_liar' };
      }
    }
    if (state.gameMode === 'chaos') {
      if (lieIdx.length > 0 && Math.random() < 0.72) {
        return { action: 'play_cards', cardIndices: [lieIdx[0]] };
      }
      if (truthIdx.length > 0) return { action: 'play_cards', cardIndices: [truthIdx[0]] };
      return { action: 'play_cards', cardIndices: [0] };
    }
    if (devilIdx >= 0 && (seat.hand.length === 1 || Math.random() < 0.12)) {
      return { action: 'play_cards', cardIndices: [devilIdx] };
    }
    const nonDevil = seat.hand.map((_, i) => i).filter((i) => i !== devilIdx);
    if (nonDevil.length > 0 && Math.random() < 0.6) {
      const shuffledIdx = shuffle(nonDevil);
      const cnt = Math.min(maxN, shuffledIdx.length, Math.random() < 0.55 ? 2 : 1);
      return { action: 'play_cards', cardIndices: shuffledIdx.slice(0, cnt) };
    }
    if (truthIdx.length > 0) {
      const dump = Math.min(maxN, truthIdx.length, truthIdx.length >= 2 && Math.random() < 0.7 ? 2 : 1);
      return { action: 'play_cards', cardIndices: truthIdx.slice(0, dump) };
    }
    if (lieIdx.length > 0) {
      const lieCnt = Math.min(maxN, lieIdx.length, lieIdx.length >= 2 && Math.random() < 0.6 ? 2 : 1);
      return { action: 'play_cards', cardIndices: lieIdx.slice(0, lieCnt) };
    }
    return { action: 'play_cards', cardIndices: [0] };
  }

  // --- Difficulty 1: Office Regular (basic rule awareness, moderate bluffing) ---
  if (diff === 1) {
    if (state.lastPlay) {
      const prevSeat = state.seats[state.lastPlay.seat];
      const playedCount = state.lastPlay.cards.length;
      const opponentEmptied = prevSeat.hand.length === 0;
      let liarProb = 0.14 + (playedCount - 1) * 0.16 + truthIdx.length * 0.055 + (opponentEmptied ? 0.34 : 0);
      if (Math.random() < Math.max(0.09, Math.min(0.86, liarProb))) {
        return { action: 'call_liar' };
      }
    }
    if (devilIdx >= 0 && (seat.hand.length === 1 || Math.random() < 0.24)) {
      return { action: 'play_cards', cardIndices: [devilIdx] };
    }
    if (masterIdx >= 0 && Math.random() < 0.38) {
      return { action: 'play_cards', cardIndices: [masterIdx] };
    }
    if (chaosIdx >= 0 && Math.random() < 0.3) {
      return { action: 'play_cards', cardIndices: [chaosIdx] };
    }
    if (truthIdx.length > 0) {
      const cnt = Math.min(maxN, truthIdx.length, truthIdx.length >= 2 && Math.random() < 0.32 ? 2 : 1);
      return { action: 'play_cards', cardIndices: truthIdx.slice(0, cnt) };
    }
    if (lieIdx.length > 0) {
      const lieCnt = Math.min(maxN, lieIdx.length, maxN > 1 && lieIdx.length >= 2 && Math.random() < 0.2 ? 2 : 1);
      return { action: 'play_cards', cardIndices: lieIdx.slice(0, lieCnt) };
    }
    return { action: 'play_cards', cardIndices: [0] };
  }

  // --- Combinatorial Deck State for Difficulty 2 & 3 ---
  const deckTotal = state.gameMode === 'chaos' ? 12 : 20;
  const totalTruthInDeck = state.gameMode === 'chaos' ? 5 : state.gameMode === 'devil' ? 7 : 8;
  const unknownCards = Math.max(1, deckTotal - seat.hand.length);
  const remTruth = Math.max(0, totalTruthInDeck - truthIdx.length);
  const hasSafeCard = truthIdx.length > 0 || devilIdx >= 0 || masterIdx >= 0;
  const myRemainingApps = Math.max(1, WORK_APPS.length - seat.checkedApps.length);
  const myDeathRisk = 1 / myRemainingApps;

  // --- Difficulty 2: Senior Lead (card-pool tracking, smart DEVIL/MASTER usage, calibrated ~1.6x Regular) ---
  if (diff === 2) {
    if (state.lastPlay) {
      const prevSeat = state.seats[state.lastPlay.seat];
      const playedCount = state.lastPlay.cards.length;
      const opponentEmptied = prevSeat.hand.length === 0;

      const spotsEndgame = otherAliveWithCards === 0 && Math.random() < 0.25;
      if (spotsEndgame && !hasSafeCard && chaosIdx < 0) {
        return { action: 'call_liar' };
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

        const thresh = hasSafeCard && aliveN >= 3 ? 0.62 : 0.55;
        if (pLie + (Math.random() - 0.5) * 0.28 >= thresh) {
          return { action: 'call_liar' };
        }
      }
    }

    if (devilIdx >= 0) {
      if (seat.hand.length === 2 && truthIdx.length === 1 && Math.random() < 0.6) {
        return { action: 'play_cards', cardIndices: [truthIdx[0]] };
      }
      if (truthIdx.length === 0 || seat.hand.length === 1 || Math.random() < 0.6) {
        return { action: 'play_cards', cardIndices: [devilIdx] };
      }
    }
    if (masterIdx >= 0 && (truthIdx.length === 0 || seat.hand.length === 1 || Math.random() < 0.58)) {
      return { action: 'play_cards', cardIndices: [masterIdx] };
    }
    if (truthIdx.length > 0) {
      const cnt = Math.min(maxN, truthIdx.length, truthIdx.length >= 2 && Math.random() < 0.16 ? 2 : 1);
      return { action: 'play_cards', cardIndices: truthIdx.slice(0, cnt) };
    }
    if (chaosIdx >= 0) {
      return { action: 'play_cards', cardIndices: [chaosIdx] };
    }
    if (lieIdx.length > 0) {
      const lieCnt = Math.min(maxN, lieIdx.length, maxN > 1 && lieIdx.length >= 2 && Math.random() < 0.08 ? 2 : 1);
      return { action: 'play_cards', cardIndices: lieIdx.slice(0, lieCnt) };
    }
    return { action: 'play_cards', cardIndices: [0] };
  }

  // --- Difficulty 3: Ruthless Director (Exact Endgame Lemma + Combinatorial Posterior + Safe Round-Exit Dump) ---
  if (state.lastPlay) {
    const prevSeat = state.seats[state.lastPlay.seat];
    const playedCount = state.lastPlay.cards.length;
    const opponentEmptied = prevSeat.hand.length === 0;

    if (otherAliveWithCards === 0) {
      if (hasSafeCard) {
        // Never challenge; fall through to play guaranteed-win truth / DEVIL / MASTER!
      } else if (chaosIdx >= 0) {
        const pT = hypergeomAllTruth(unknownCards, remTruth, playedCount);
        if (pT < 0.32 && myDeathRisk > 0.34) {
          return { action: 'call_liar' };
        }
      } else {
        return { action: 'call_liar' };
      }
    } else {
      const pAllTruth = hypergeomAllTruth(unknownCards, remTruth, playedCount);
      const unseenDevil = state.gameMode === 'devil' && playedCount === 1 && devilIdx < 0 ? 1 : 0;
      const unseenMaster = state.gameMode === 'chaos' && masterIdx < 0 ? 1 : 0;
      const unseenChaos = state.gameMode === 'chaos' && chaosIdx < 0 ? 1 : 0;

      if (pAllTruth === 0 && unseenDevil === 0 && unseenMaster === 0 && unseenChaos === 0) {
        return { action: 'call_liar' };
      }

      const prevHandBefore = prevSeat.hand.length + playedCount;
      let pHadEnoughTruth = 0;
      if (remTruth >= playedCount) {
        if (playedCount === 1) {
          const nonTruthPool = Math.max(0, unknownCards - remTruth);
          pHadEnoughTruth = 1 - hypergeomAllTruth(unknownCards, nonTruthPool, Math.min(prevHandBefore, unknownCards));
        } else {
          pHadEnoughTruth = Math.min(0.95, pAllTruth * (1 + 0.25 * (prevHandBefore - playedCount)));
        }
      }

      let pHonestPlay = pHadEnoughTruth * (playedCount >= 3 ? 0.62 : playedCount === 2 ? 0.78 : 0.92);
      if (opponentEmptied && prevHandBefore >= 2) pHonestPlay *= 0.76;

      const repShift = prevSeat.caughtLies * 0.08 - prevSeat.honestPlays * 0.035;
      let pCatchableLie = Math.max(0, Math.min(1, 1 - pHonestPlay + repShift));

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
        threshold = 0.47 + myDeathRisk * 0.08;
      } else if (aliveN === 2) {
        threshold = 0.52 + myDeathRisk * 0.08;
      }

      if (pCatchableLie >= threshold) {
        return { action: 'call_liar' };
      }
    }
  }

  // --- Optimal Card Selection for Difficulty 3 ---
  if (devilIdx >= 0) {
    if (otherAliveWithCards === 0 || seat.hand.length === 1 || truthIdx.length === 0) {
      return { action: 'play_cards', cardIndices: [devilIdx] };
    }
    if (seat.hand.length === 2 && truthIdx.length === 1) {
      return { action: 'play_cards', cardIndices: [truthIdx[0]] };
    }
    if (state.pile.length >= 2 || Math.random() < 0.72) {
      return { action: 'play_cards', cardIndices: [devilIdx] };
    }
  }

  if (masterIdx >= 0) {
    if (otherAliveWithCards === 0 || seat.hand.length === 1 || truthIdx.length === 0) {
      return { action: 'play_cards', cardIndices: [masterIdx] };
    }
    if (seat.hand.length === 2 && truthIdx.length === 1) {
      return { action: 'play_cards', cardIndices: [truthIdx[0]] };
    }
    return { action: 'play_cards', cardIndices: [masterIdx] };
  }

  if (chaosIdx >= 0) {
    const maxOppChecked = Math.max(
      0,
      ...survivors.filter((s) => s.seat !== seatIdx).map((s) => s.checkedApps.length),
    );
    if (truthIdx.length === 0 || (seat.checkedApps.length <= 1 && maxOppChecked >= 4)) {
      return { action: 'play_cards', cardIndices: [chaosIdx] };
    }
  }

  if (truthIdx.length > 0) {
    const onlyTruthsLeft = lieIdx.length === 0 && devilIdx < 0 && masterIdx < 0 && chaosIdx < 0;
    if (onlyTruthsLeft) {
      const exitCount = truthIdx.length === 4 && maxN === 3 ? 2 : Math.min(maxN, truthIdx.length);
      return { action: 'play_cards', cardIndices: truthIdx.slice(0, exitCount) };
    }
    return { action: 'play_cards', cardIndices: [truthIdx[0]] };
  }

  if (lieIdx.length > 0) {
    return { action: 'play_cards', cardIndices: [lieIdx[0]] };
  }
  return { action: 'play_cards', cardIndices: [0] };
}

export function decideAiTarget(state: TableEngineState, chooserSeat: number): number {
  const chooser = state.seats[chooserSeat];
  const diff = chooser?.difficulty ?? 1;
  const cands = aliveSeats(state).filter((s) => s.seat !== chooserSeat);
  if (cands.length === 0) return chooserSeat;

  // Diff 0 (Intern): completely random scapegoat pick
  if (diff === 0) {
    return cands[Math.floor(Math.random() * cands.length)].seat;
  }

  // Diff 1 (Regular): 55% random, 45% most checked apps
  if (diff === 1 && Math.random() < 0.55) {
    return cands[Math.floor(Math.random() * cands.length)].seat;
  }

  // Diff 2 (Senior): highest checkedApps (random tie-break)
  if (diff === 2) {
    const shuffled = shuffle(cands);
    shuffled.sort((a, b) => b.checkedApps.length - a.checkedApps.length);
    return shuffled[0].seat;
  }

  // Diff 3 (Ruthless Director): prioritize lethal elimination (most checkedApps), tie-breaking against strongest disciplined table threat
  cands.sort((a, b) => {
    if (b.checkedApps.length !== a.checkedApps.length) {
      return b.checkedApps.length - a.checkedApps.length;
    }
    const threatA = (a.honestPlays - a.caughtLies) * 2 + a.hand.length;
    const threatB = (b.honestPlays - b.caughtLies) * 2 + b.hand.length;
    return threatB - threatA;
  });
  return cands[0].seat;
}

export function decideAiPhoneApp(seat: InternalSeat): WorkAppId {
  const left = remainingAppsForSeat(seat);
  return left[Math.floor(Math.random() * left.length)] ?? WORK_APPS[0];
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
    pileCount: state.pile.length,
    lastPlay: state.lastPlay ? { seat: state.lastPlay.seat, count: state.lastPlay.cards.length } : null,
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
  };
}
