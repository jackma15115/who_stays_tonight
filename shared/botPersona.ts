import type { AiDifficulty, GameMode } from './constants.ts';

/**
 * Tuning tables for the AI opponents: what each of the four levels does, and how each of the
 * eight characters tilts it. Nothing here reads game state. The Go twin is
 * go-server/internal/engine/bot_persona.go; keep the numbers the same in both.
 */

/** Why a bot made its move. Drives think time and the acts it shows. Never sent to clients. */
export type BotIntent =
  | 'truth' // honest play, nothing to hide
  | 'bluff_forced' // no true card left, has to lie
  | 'bluff_planned' // lies on purpose while still holding true cards, saving them for later
  | 'bluff_clumsy' // careless lie of a weak player
  | 'trap' // honest play dressed up to bait a call
  | 'special' // DEVIL / MASTER / CHAOS card
  | 'call_sure'
  | 'call_gamble';

export function isBluffIntent(intent: BotIntent | undefined): boolean {
  return intent === 'bluff_forced' || intent === 'bluff_planned' || intent === 'bluff_clumsy';
}

export interface BotLevelProfile {
  // ---- think time, in ms at pace 1 ----
  // Every decision takes the floor in BOT_THINK_LIMITS plus an extra that varies like a person's.
  // These are the typical extras; a hard decision, a tell or a long think stretch them.
  playExtraMs: number;
  callExtraMs: number;
  phoneExtraMs: number;
  targetExtraMs: number;
  /** 1 = ordinary human spread; higher = more uneven. */
  timeSpread: number;
  /**
   * The timing tell the acts of a turn are laid out on (as it was before December 2026): the acts, and every random
   * number drawn after them, stay as they were; the time the move really takes (below) only stretches them.
   */
  timingTell: number;
  /** How much longer the extra gets when lying (0.9 = 90% longer). A real tell, the one people can time. */
  lieSlow: number;
  /**
   * How much shorter the extra gets over a true card (0.5 = half). Together with `lieSlow` the mean stays as it was. Both
   * are for laying cards; over the dice the tell stays as it was (`timingTell`), as lies are much rarer there.
   */
  truthQuick: number;

  // ---- tells ----
  /** Chance that real nervousness or real confidence shows in the acts. */
  leak: number;
  /** Chance to stage a false tell when there is something to gain. */
  falseTell: number;

  // ---- acts ----
  /** Idle acts per 10 seconds of thinking. */
  actRate: number;
  /** Weight of trying to sneak a look at a neighbour's hand. */
  peekRate: number;
  /** Weight of staring at another player. */
  stareRate: number;

  // ---- emotes and chat ----
  /** Multiplier on every emote chance. */
  emoteRate: number;
  /** Share of emotes sent as a chat line instead of an emoji. */
  chatShare: number;

  // ---- strategy ----
  /** Base chance of a planned bluff when it looks safe. */
  planBluff: number;
  /** Base chance of laying two true cards at once to bait a call. */
  trapRate: number;
  /** Chance of an unplanned lie while holding a true card. */
  impulseBluff: number;
  /** How much the bot trusts what it has seen of each player (0 = ignores it). */
  memory: number;

  // ---- difficulty: the two knobs, by mode ----
  // Tuned so that a 老员工 against three bots of the level wins about 45 / 25 / 15 / 9 of a hundred, in every mode
  // (scripts/test_ai_difficulty.mjs; docs/redesign/ai-behaviour.md, 难度怎么控制). 老员工 is the yardstick: both 0.
  /**
   * 老油条 and 老狐狸: the share of turns played the way a 老员工 plays them (`decideAiTurn` as level 1), drawn afresh
   * each turn. The higher, the weaker.
   */
  asRegular: Readonly<Record<GameMode, number>>;
  /**
   * 实习生: the chance to call a play (over the dice: a bid) on a whim, whatever the cards or dice say. The higher, the
   * weaker. Only level 0 reads it.
   */
  whim: Readonly<Record<GameMode, number>>;
}

export const BOT_LEVELS: readonly BotLevelProfile[] = [
  // 0 实习生: slow, uneven, everything shows
  {
    playExtraMs: 4_000,
    callExtraMs: 5_000,
    phoneExtraMs: 4_000,
    targetExtraMs: 2_500,
    timeSpread: 1.4,
    timingTell: 0.6,
    lieSlow: 0.95,
    truthQuick: 0.47,
    leak: 0.85,
    falseTell: 0,
    actRate: 3.0,
    peekRate: 0.9,
    stareRate: 0.25,
    emoteRate: 1.15,
    chatShare: 0.3,
    planBluff: 0,
    trapRate: 0,
    impulseBluff: 0,
    memory: 0,
    asRegular: { classic: 0, devil: 0, chaos: 0, dice: 0, items: 0 },
    whim: { classic: 0.34, devil: 0.35, chaos: 0.58, dice: 0.07, items: 0.32 },
  },
  // 1 老员工: steadier, half of the tells still show
  {
    playExtraMs: 3_500,
    callExtraMs: 4_500,
    phoneExtraMs: 3_500,
    targetExtraMs: 2_200,
    timeSpread: 1.15,
    timingTell: 0.3,
    lieSlow: 0.55,
    truthQuick: 0.26,
    leak: 0.5,
    falseTell: 0,
    actRate: 2.6,
    peekRate: 0.6,
    stareRate: 0.45,
    emoteRate: 1.0,
    chatShare: 0.4,
    planBluff: 0,
    trapRate: 0,
    impulseBluff: 0.08,
    memory: 0.25,
    asRegular: { classic: 0, devil: 0, chaos: 0, dice: 0, items: 0 },
    whim: { classic: 0, devil: 0, chaos: 0, dice: 0, items: 0 },
  },
  // 2 老油条: composed, sets traps now and then
  {
    playExtraMs: 3_000,
    callExtraMs: 4_000,
    phoneExtraMs: 3_000,
    targetExtraMs: 1_800,
    timeSpread: 0.95,
    timingTell: 0.06,
    lieSlow: 0.3,
    truthQuick: 0.13,
    leak: 0.15,
    falseTell: 0.35,
    actRate: 2.3,
    peekRate: 0.35,
    stareRate: 0.9,
    emoteRate: 0.85,
    chatShare: 0.5,
    planBluff: 0.5,
    trapRate: 0.15,
    impulseBluff: 0,
    memory: 0.6,
    asRegular: { classic: 0.26, devil: 0.12, chaos: 0.29, dice: 0.41, items: 0.14 },
    whim: { classic: 0, devil: 0, chaos: 0, dice: 0, items: 0 },
  },
  // 3 老狐狸: chooses what to show, plans the round
  {
    playExtraMs: 2_600,
    callExtraMs: 3_500,
    phoneExtraMs: 2_500,
    targetExtraMs: 1_500,
    timeSpread: 0.85,
    timingTell: 0,
    lieSlow: 0,
    truthQuick: 0,
    leak: 0.05,
    falseTell: 0.6,
    actRate: 2.1,
    peekRate: 0.2,
    stareRate: 1.1,
    emoteRate: 0.75,
    chatShare: 0.55,
    planBluff: 0.9,
    trapRate: 0.35,
    impulseBluff: 0,
    memory: 1,
    asRegular: { classic: 0.19, devil: 0.18, chaos: 0.08, dice: 0.27, items: 0.115 },
    whim: { classic: 0, devil: 0, chaos: 0, dice: 0, items: 0 },
  },
];

export function botLevel(difficulty: AiDifficulty | number | undefined): BotLevelProfile {
  const n = Number(difficulty);
  const idx = Number.isFinite(n) ? Math.max(0, Math.min(3, Math.trunc(n))) : 1;
  return BOT_LEVELS[idx];
}

/** Limits of one kind of decision, in ms at pace 1. `extra`: the share of a level's typical extra (above) that is used. */
export interface BotThinkLimit {
  min: number;
  max: number;
  extra: number;
}

/**
 * Hard limits on think time in ms at pace 1, per kind of decision. `min` is the floor every
 * decision starts from: a bot never lays cards in under five seconds. Lowered on 22 December 2026
 * (from 10 to 28 s for laying cards) so that a match takes about 5 to 15 minutes.
 */
export const BOT_THINK_LIMITS = {
  play: { min: 5_000, max: 16_000, extra: 0.6 },
  call: { min: 2_500, max: 12_000, extra: 0.6 },
  phone: { min: 3_000, max: 11_000, extra: 0.6 },
  target: { min: 2_000, max: 7_000, extra: 0.6 },
  item: { min: 2_500, max: 8_000, extra: 0.6 },
} as const satisfies Record<string, BotThinkLimit>;

/**
 * The limits as they were before 22 December 2026. The acts of a decision are laid out on this
 * clock and then pressed into the real think time, so every random number drawn stays as it was:
 * the same seed plays the same moves whatever the limits above.
 */
export const BOT_LAYOUT_LIMITS = {
  play: { min: 10_000, max: 28_000, extra: 1 },
  call: { min: 3_500, max: 22_000, extra: 1 },
  phone: { min: 4_500, max: 20_000, extra: 1 },
  target: { min: 3_000, max: 11_000, extra: 1 },
  item: { min: 4_000, max: 13_000, extra: 1 },
} as const satisfies Record<string, BotThinkLimit>;

/**
 * Character tilt. Every field is about -1..1 and moves a level's numbers by a few tenths at most,
 * so four bots of one level are not four copies.
 */
export interface BotPersona {
  /** Lies more readily. */
  bluff: number;
  /** Calls more readily. */
  call: number;
  /** Plays faster (+) or slower (-). */
  tempo: number;
  /** Uses emoji more. */
  chatty: number;
  /** Speaks more. By the person who sits there now (client/src/stage/game/names.ts), not by the old name below. */
  talk: number;
  /** Keeps a straight face (+) or leaks (-). */
  nerve: number;
  /** Looks at people more. */
  stare: number;
  /** Likes big plays and taunts. */
  showy: number;
  /** Likes baiting with false tells. */
  bait: number;
}

const NEUTRAL_PERSONA: BotPersona = { bluff: 0, call: 0, tempo: 0, chatty: 0, talk: 0, nerve: 0, stare: 0, showy: 0, bait: 0 };

export const BOT_PERSONAS: Readonly<Record<string, BotPersona>> = {
  // 阿杰: bluffs with a straight face
  char_m1: { bluff: 0.6, call: -0.1, tempo: 0.2, chatty: 0, talk: -0.8, nerve: 0.5, stare: 0, showy: 0, bait: 0 },
  // 温宁: counts cards, hardly speaks
  char_f1: { bluff: -0.2, call: 0.3, tempo: -0.1, chatty: -0.7, talk: -0.1, nerve: 0.6, stare: 0.2, showy: -0.3, bait: 0 },
  // 老周: big plays with a smile
  char_m2: { bluff: 0.3, call: 0, tempo: -0.2, chatty: 0.5, talk: 0.9, nerve: 0.3, stare: 0.3, showy: 0.8, bait: 0.2 },
  // 韩默: watches faces
  char_m3: { bluff: -0.1, call: 0.4, tempo: 0, chatty: -0.3, talk: 0.1, nerve: 0.2, stare: 0.9, showy: 0, bait: 0 },
  // 陆川: acts guilty on a true hand
  char_m4: { bluff: 0.1, call: -0.1, tempo: 0.3, chatty: 0.4, talk: -0.3, nerve: 0, stare: 0.1, showy: 0.3, bait: 0.8 },
  // 沈曼: slow and unreadable
  char_f2: { bluff: 0.4, call: -0.2, tempo: -0.5, chatty: 0, talk: 1.0, nerve: 0.8, stare: 0.4, showy: 0.2, bait: 0.2 },
  // 唐棠: calls everything that smells off
  char_f3: { bluff: -0.4, call: 0.8, tempo: 0.1, chatty: -0.1, talk: 0.1, nerve: 0.3, stare: 0.3, showy: 0, bait: 0 },
  // 小夏: looks nervous, acts suddenly
  char_f4: { bluff: 0.2, call: 0.2, tempo: 0.4, chatty: 0.6, talk: -0.9, nerve: -0.7, stare: -0.2, showy: 0.5, bait: 0 },
};

export function botPersona(charId: string | undefined): BotPersona {
  return (charId && BOT_PERSONAS[charId]) || NEUTRAL_PERSONA;
}

/**
 * Speed factor for everything a bot does on the clock: 1 is the human-like pace of real play,
 * 0.2 makes bots five times faster for tests and local work. Set once at server start from the
 * AI_PACE environment variable.
 */
let botPace = 1;

export const BOT_PACE_MIN = 0.02;
export const BOT_PACE_MAX = 3;

export function parseBotPace(raw: unknown): number {
  if (raw === undefined || raw === null || raw === '') return 1;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.max(BOT_PACE_MIN, Math.min(BOT_PACE_MAX, n));
}

export function setBotPace(pace: unknown): void {
  botPace = parseBotPace(pace);
}

export function getBotPace(): number {
  return botPace;
}
