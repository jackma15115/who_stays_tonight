import { DICE_COUNT, MAX_PLAY_CARDS, QUICK_EMOJIS, ROUND_INTRO_MS, WITHOUT_PEOPLE_PACE, type WorkAppId } from './constants.ts';
import {
  aliveSeats,
  decideAiPhoneApp,
  decideAiTarget,
  decideAiTurn,
  nextActiveSeat,
  withoutPeople,
  readingMs,
  type AiMove,
  type InternalSeat,
  type ItemUse,
  type TableEngineState,
} from './gameEngine.ts';
import {
  BOT_LAYOUT_LIMITS,
  BOT_THINK_LIMITS,
  botLevel,
  botPersona,
  getBotPace,
  isBluffIntent,
  type BotIntent,
  type BotLevelProfile,
  type BotPersona,
  type BotThinkLimit,
} from './botPersona.ts';
import { decideAiBreak, decideAiItem, decideAiSave } from './itemAi.ts';
import { clampPoseLean, clampPosePitch, clampPoseYaw, seatRelativeLookYaw } from './poseBehaviorTree.ts';
import type { ItemEvent, PoseGesture, SeatActName, SeatPoseFrame } from './protocol.ts';
import { rnd } from './rng.ts';

/**
 * The bot director: makes AI seats behave like people at the table.
 *
 * The rules engine decides what a bot plays. This layer decides everything around it:
 *   - how long the bot thinks, by level, by kind of decision and by how hard the decision was;
 *   - the small acts it performs meanwhile (a behaviour tree, see `pickTurnAct` and friends);
 *   - when it sends an emoji or says a line.
 *
 * A room calls `directorSync` after every change of the game state. The director then plans the
 * acting bot's move right away, sets the engine's think delay, and queues timed cues. The room
 * sends each cue when its time comes (`directorPopDue`) and plays the planned move when the
 * think delay is over (`directorTurnMove` and friends).
 *
 * Nothing here is sent ahead of time and nothing a cue carries depends on another seat's cards.
 * The Go twin is go-server/internal/engine/bot_behavior.go: same tables, same order of random
 * draws, so one seed gives the same plan in both.
 */

export type BotDisplay = 'calm' | 'neutral' | 'nervous';

/** `mutter`: the seat may say a line under the breath now (the page picks the line, and whether). */
export type BotCueKind = 'act' | 'emoji' | 'chat' | 'mutter';

export interface BotCue {
  /** Server time at which the cue is due. */
  atMs: number;
  seat: number;
  /** Phase generation the cue belongs to; cues of an older generation are dropped. */
  gen: number;
  kind: BotCueKind;
  act?: SeatActName;
  targetSeat?: number | null;
  durMs?: number;
  intensity?: number;
  emoji?: string;
  /** Key of the spoken line in `botLines` (shared/i18n.ts). */
  lineKey?: string;
}

export interface BotPlan {
  gen: number;
  seat: number;
  kind: 'turn' | 'target' | 'phone';
  move?: AiMove;
  targetSeat?: number;
  app?: WorkAppId;
  /** Item mode: used instead of opening the message. */
  save?: ItemUse | null;
  /** Delay from the start of the phase to the move, in ms, already scaled by the pace. */
  thinkMs: number;
  /** A turn: when the move comes. */
  movesAtMs?: number;
  display: BotDisplay;
  /** True when the display is a deliberate false tell. */
  staged: boolean;
}

interface BotMood {
  round: number;
  intent: BotIntent;
  display: BotDisplay;
  staged: boolean;
  cards: number;
}

/** Small talk that a bot could begin in this moment (`settleTalk` picks). */
interface TalkOffer {
  seat: number;
  event: BotEmoteEvent;
  atMs: number;
  chance: number;
  r: number;
}

interface DirectorSnapshot {
  phase: string;
  round: number;
  /** Item mode: how many items had been used. */
  used: number;
}

export interface BotDirector {
  gen: number;
  sig: string;
  cues: BotCue[];
  plan: BotPlan | null;
  /** What each bot showed on its last play of the current round. */
  mood: Record<number, BotMood>;
  lastEmoteAt: Record<number, number>;
  emotesSent: Record<number, number>;
  lastTableEmoteAt: number;
  /** The last line that was sent: whose it was, and when. */
  lastLine: { seat: number; atMs: number } | null;
  linesSent: Record<number, number>;
  /** What each bot has said already: it says something else first. */
  said: Record<number, string[]>;
  /** Seats that already complained once about a slow player in this match. */
  nagged: Record<number, boolean>;
  /** What could be said in this moment about what everybody saw. Empty again after each `directorSync`. */
  offers: TalkOffer[];
  /** The last plays of this round: how many cards the last one had (or dice the last bid), and how many in a row had as many. */
  row: { many: number; times: number };
  /** When the turn began that is running (after the deal). */
  turnFromMs: number;
  /** When somebody last spoke of the hour. */
  hourAtMs: number;
  /** The only bot that is still in, or -1. */
  alone: number;
  prev: DirectorSnapshot;
  /** Delivered cues per seat, for simulations: [acts, emojis, chat lines]. */
  stats: Record<number, [number, number, number]>;
}

export function createBotDirector(): BotDirector {
  return {
    gen: 0,
    sig: '',
    cues: [],
    plan: null,
    mood: {},
    lastEmoteAt: {},
    emotesSent: {},
    lastTableEmoteAt: 0,
    lastLine: null,
    linesSent: {},
    said: {},
    nagged: {},
    offers: [],
    row: { many: 0, times: 0 },
    turnFromMs: 0,
    hourAtMs: 0,
    alone: -1,
    prev: { phase: 'lobby', round: 0, used: 0 },
    stats: {},
  };
}

// ---------------- Tuning ----------------

/** Before an emoji: this long since anything the bot itself sent, and since anything any bot at the table sent. */
export const BOT_EMOTE_COOLDOWN_MS = 9_000;
export const BOT_TABLE_EMOTE_GAP_MS = 2_500;
export const BOT_EMOTE_CAP_PER_MATCH = 14;
/**
 * Spoken lines: this long between two at a table, whoever speaks; an answer, or a word after one's own play, may follow
 * sooner. In the time people listen in: it does not shrink when the rest of a match is played quickly.
 */
export const BOT_LINE_GAP_MS = 9_000;
export const BOT_LINE_GAP_SHORT_MS = 4_500;
/** The last bot at the table has nobody to take turns with: it may go on after this long. */
export const BOT_LINE_GAP_ALONE_MS = 22_000;
/** After this long without a word, small talk is as likely as its number says: less before that, more after it. */
const BOT_QUIET_MS = 15_000;
/** Nobody begins with small talk this shortly before a bot moves: the line would run into the hand on the table. */
const BOT_BEFORE_MOVE_MS = 2_500;
export const BOT_LINE_CAP_PER_MATCH = 26;
/** Between two remarks about the hour at one table. */
const BOT_HOUR_GAP_MS = 75_000;
/** A person who plays sooner than this after their turn began was quick (a bot never is). */
export const BOT_FAST_PLAY_MS = 5_000;
/** A bid for more than one in this many of the dice on the table is a very high one: more than there are on average. */
const BOT_HIGH_BID = 3;
/** Cues that are this late (a paused room that just resumed) are dropped instead of sent in a burst. */
export const BOT_CUE_STALE_MS = 1_500;
/** The bot plays at least this long before the turn timer runs out. */
const BOT_DEADLINE_MARGIN_MS = 2_500;

export type BotEmoteEvent =
  | 'nervous'
  | 'bait'
  | 'play_big'
  | 'right_call'
  | 'wrong_call'
  | 'caught'
  | 'trapped'
  | 'watch_reveal'
  | 'phone_safe_self'
  | 'phone_bomb_self'
  | 'phone_bomb_other'
  | 'phone_safe_other'
  | 'pressure'
  | 'phone_watch'
  | 'slow'
  | 'stared'
  | 'round_start'
  | 'win'
  | 'lose_end'
  // What somebody says who has no part in it, about something that everybody at the table saw:
  | 'see_many'
  | 'see_same'
  | 'see_fast'
  | 'bid_high'
  | 'see_item'
  | 'see_caught'
  | 'see_wrong'
  | 'see_safe'
  | 'hour';

/** What a bot may send for each occasion. Emoji come from QUICK_EMOJIS; line keys from `botLines`. */
export const BOT_EMOTES: Readonly<Record<BotEmoteEvent, { emoji: readonly string[]; lines: readonly string[] }>> = {
  nervous: { emoji: ['😅'], lines: ['nervous_1', 'nervous_2'] },
  bait: { emoji: ['😅', '🙏'], lines: ['bait_1', 'bait_2'] },
  play_big: { emoji: ['🔥'], lines: ['play_big_1', 'play_big_2'] },
  right_call: { emoji: ['👀', '🔥'], lines: ['right_call_1', 'right_call_2'] },
  wrong_call: { emoji: ['💀', '😅'], lines: ['wrong_call_1', 'wrong_call_2'] },
  caught: { emoji: ['😅', '🤡'], lines: ['caught_1', 'caught_2', 'caught_3'] },
  trapped: { emoji: ['🤡', '☕'], lines: ['trapped_1', 'trapped_2', 'trapped_3'] },
  watch_reveal: { emoji: ['👀', '🤡'], lines: [] },
  phone_safe_self: { emoji: ['🙏', '☕'], lines: ['phone_safe_1', 'phone_safe_2', 'phone_safe_3'] },
  phone_bomb_self: { emoji: ['💀', '💻'], lines: ['phone_self_bomb_1', 'phone_self_bomb_2'] },
  phone_bomb_other: { emoji: ['💻', '🙏'], lines: ['phone_other_bomb_1', 'phone_other_bomb_2', 'phone_other_bomb_3'] },
  phone_safe_other: { emoji: ['👀'], lines: [] },
  pressure: { emoji: ['👀', '💀'], lines: ['pressure_1', 'pressure_2'] },
  phone_watch: { emoji: [], lines: ['pressure_2'] },
  slow: { emoji: ['☕', '👀'], lines: ['turn_slow_1', 'turn_slow_2'] },
  stared: { emoji: ['👀', '😅'], lines: ['stare_back_1', 'stare_back_2'] },
  round_start: { emoji: ['☕', '💻'], lines: ['round_1', 'round_2'] },
  win: { emoji: ['🔥', '☕'], lines: ['win_1', 'win_2'] },
  lose_end: { emoji: ['🙏', '💻'], lines: [] },
  see_many: { emoji: [], lines: ['see_many_1', 'see_many_2'] },
  see_same: { emoji: [], lines: ['see_same_1', 'see_same_2'] },
  see_fast: { emoji: [], lines: ['see_fast_1', 'see_fast_2'] },
  bid_high: { emoji: [], lines: ['bid_high_1', 'bid_high_2'] },
  see_item: { emoji: [], lines: ['see_item_1', 'see_item_2'] },
  see_caught: { emoji: [], lines: ['see_caught_1', 'see_caught_2'] },
  see_wrong: { emoji: [], lines: ['see_wrong_1', 'see_wrong_2'] },
  see_safe: { emoji: [], lines: ['see_safe_1', 'see_safe_2', 'see_safe_3'] },
  hour: { emoji: [], lines: ['hour_1', 'hour_2', 'hour_3'] },
};

/**
 * How likely a line is on each occasion, for somebody who talks as much as most. These are moments that everybody at
 * the table sees, so that a line tells nothing. What is said after one's own play (nervous, bait, play_big) is not in
 * this list: it depends on what was played, and comes as often as ever (see `maybeEmote`).
 */
const LINE_CHANCE: Readonly<Partial<Record<BotEmoteEvent, number>>> = {
  round_start: 0.3,
  right_call: 0.62,
  wrong_call: 0.62,
  caught: 0.66,
  trapped: 0.66,
  phone_safe_self: 0.6,
  phone_bomb_self: 0.95,
  phone_bomb_other: 0.5,
  pressure: 0.3,
  phone_watch: 0.35,
  slow: 0.8,
  stared: 0.55,
  win: 0.95,
};

/**
 * Small talk (`maybeTalk`), in the order in which it goes first: what just happened at the table before the hour, the
 * hour before an answer to a look. How likely each is, for somebody who talks as much as most, after a quarter of a
 * minute without a word. None of it depends on a card that is not on the table for all to see, nor on what the speaker holds.
 */
const TALK_CHANCE = {
  see_item: 0.5,
  see_many: 0.45,
  see_fast: 0.5,
  bid_high: 0.5,
  see_same: 0.4,
  see_caught: 0.55,
  see_wrong: 0.55,
  see_safe: 0.4,
  /** (a bot that is still thinking after eight seconds or so: longer than most take) */
  slow: 0.6,
  hour: 0.1,
  /** (an answer to the look of another bot; a stare counts for more) */
  stared: 0.12,
} as const satisfies Partial<Record<BotEmoteEvent, number>>;
type SmallTalk = keyof typeof TALK_CHANCE;
const TALK_ORDER = Object.keys(TALK_CHANCE) as BotEmoteEvent[];
const STARE_FACTOR = 1.6;
/** Less happens over the dice (no cards, no plays to look at): there `slow` and `hour` are likelier by this much. */
const DICE_TALK = 1.5;

/** Somebody has just turned to this bot (a stare, a challenge): it may answer although it was the last to speak. */
const SPOKEN_TO: ReadonlySet<BotEmoteEvent> = new Set<BotEmoteEvent>(['stared', 'caught', 'trapped']);
/** Said at a moment of its own: a shorter pause before it is enough. */
const SOON: ReadonlySet<BotEmoteEvent> = new Set<BotEmoteEvent>(['stared', 'nervous', 'bait', 'play_big']);

/** Every line key a bot can say. */
export const BOT_LINE_KEYS: readonly string[] = [...new Set(Object.values(BOT_EMOTES).flatMap((e) => [...e.lines]))];

/** Base length of each act in ms at pace 1. */
const ACT_BASE_MS: Readonly<Record<SeatActName, number>> = {
  look_cards: 1_500,
  sort_cards: 1_800,
  hover_card: 1_600,
  look_seat: 1_100,
  stare: 2_800,
  avert_gaze: 1_500,
  look_pile: 1_100,
  peek_neighbor: 1_800,
  look_phone: 1_800,
  phone_hover: 1_300,
  nod: 900,
  shake_head: 1_000,
  shrug: 1_100,
  smirk: 1_200,
  fidget: 1_400,
  wipe_brow: 1_300,
  gulp: 900,
  sip_drink: 2_000,
  lean_in: 1_800,
  lean_back: 2_200,
  tap_table: 1_500,
  sigh: 1_300,
  laugh: 1_500,
  slump: 2_500,
  celebrate: 2_200,
};

// ---------------- Small helpers ----------------

function clampNum(val: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, val));
}

interface ActOption {
  act: SeatActName;
  w: number;
  target: number | null;
}

/** Weighted random leaf of the behaviour tree. Always draws exactly one random number. */
function pickWeighted(opts: ActOption[]): ActOption | null {
  let total = 0;
  for (const o of opts) if (o.w > 0) total += o.w;
  const r = rnd() * total;
  if (total <= 0) return null;
  let acc = 0;
  let last: ActOption | null = null;
  for (const o of opts) {
    if (o.w <= 0) continue;
    acc += o.w;
    last = o;
    if (r < acc) return o;
  }
  return last;
}

function isBotSeat(state: TableEngineState, seatIdx: number): boolean {
  const s = state.seats[seatIdx];
  return !!s && s.bot;
}

/** 0..1: how close the seat is to overtime. Public information. */
function seatDanger(state: TableEngineState, seat: InternalSeat): number {
  if (state.gameMode === 'dice') return clampNum(seat.energyDrinks / 2, 0, 1);
  return clampNum(seat.checkedApps.length / 6, 0, 1);
}

function lastActorSeat(state: TableEngineState): number | null {
  if (state.gameMode === 'dice') return state.currentBid ? state.currentBid.seat : null;
  return state.lastPlay ? state.lastPlay.seat : null;
}

/** A neighbour whose hand could be peeked at: the previous player if adjacent, else either side. */
function peekTarget(state: TableEngineState, seatIdx: number): number | null {
  const n = state.seats.length;
  if (n < 2) return null;
  const left = (seatIdx + 1) % n;
  const right = (seatIdx + n - 1) % n;
  const ok = (i: number): boolean => {
    const s = state.seats[i];
    if (!s || !s.alive || i === seatIdx) return false;
    return state.gameMode === 'dice' ? true : s.handCount > 0;
  };
  const prev = lastActorSeat(state);
  if (prev !== null && (prev === left || prev === right) && ok(prev)) return prev;
  if (ok(left)) return left;
  if (ok(right)) return right;
  return null;
}

function firstOtherAlive(state: TableEngineState, seatIdx: number): number | null {
  for (const s of state.seats) if (s.alive && s.seat !== seatIdx) return s.seat;
  return null;
}

function pushAct(
  dir: BotDirector,
  seat: number,
  atMs: number,
  act: SeatActName,
  target: number | null,
  durMs: number,
  intensity: number,
): void {
  dir.cues.push({
    atMs: Math.round(atMs),
    seat,
    gen: dir.gen,
    kind: 'act',
    act,
    targetSeat: target === seat ? null : target, // nobody looks at themselves
    durMs: Math.max(200, Math.round(durMs)),
    intensity: Math.round(clampNum(intensity, 0.1, 1) * 100) / 100,
  });
}

/**
 * A line under the breath in a long think (a turn) or over the phone before a message is opened: from this far in (ms, by the pace),
 * plus up to the spread, and only if the move is at least `clear` ms after it.
 */
const MUTTER_CUE = { turn: [3500, 3000], phone: [2000, 1200], clear: 1500 } as const;

/** 0 to 1 from three counts, the same in both backends (`cueFraction` in bot_behavior.go). No random number is drawn for it. */
export function cueFraction(a: number, b: number, c: number): number {
  let x = (Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b) ^ Math.imul(c + 1, 0xc2b2ae35)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** Lays the moment for a line under the breath between `startMs` and the move at `endMs`, if there is room for it. */
function pushMutter(dir: BotDirector, seat: number, round: number, startMs: number, endMs: number, [from, spread]: readonly [number, number], pace: number): void {
  const at = startMs + (from + spread * cueFraction(round, seat, dir.gen)) * pace;
  if (at <= endMs - MUTTER_CUE.clear) dir.cues.push({ atMs: Math.round(at), seat, gen: dir.gen, kind: 'mutter' });
}

/** The pace of the AI seats at this table: faster once no living person is left to play with or wait for, or none is connected. */
export function tablePace(state: Pick<TableEngineState, 'seats'>): number {
  return getBotPace() * (withoutPeople(state) ? WITHOUT_PEOPLE_PACE : 1);
}

/** Length of an act in ms, with human variation. Draws one random number. */
function actDurMs(act: SeatActName, lv: BotLevelProfile, pace: number): number {
  let base = ACT_BASE_MS[act];
  // A clumsy peek is long and obvious; a practised one is a flick of the eyes.
  if (act === 'peek_neighbor') base = 1_000 + 1_800 * lv.leak;
  return base * (0.8 + 0.4 * rnd()) * pace;
}

function showIntensity(lv: BotLevelProfile, display: BotDisplay, staged: boolean): number {
  if (display === 'nervous') return staged ? 0.7 : 0.45 + 0.5 * lv.leak;
  return 0.5;
}

// ---------------- Emotes and chat ----------------

/**
 * Whether this seat may say something at that time: one speaks at a time, nobody twice in a row unless they are spoken
 * to or nobody else is left who could. What is queued counts like what was sent; a queued line that is dropped with its moment was never said.
 */
function mayTalk(dir: BotDirector, seatIdx: number, at: number, gapMs: number, spokenTo: boolean): boolean {
  if ((dir.linesSent[seatIdx] ?? 0) >= BOT_LINE_CAP_PER_MATCH) return false;
  const gap = gapMs * getBotPace();
  const own = dir.lastEmoteAt[seatIdx] ?? -1e15; // (nor on top of its own emoji, nor shortly before one that is to come)
  if (Math.abs(at - own) < (own > at ? BOT_EMOTE_COOLDOWN_MS : BOT_LINE_GAP_SHORT_MS) * getBotPace()) return false;
  let last = dir.lastLine;
  if (last && at - last.atMs < gap) return false;
  for (const c of dir.cues) {
    if (c.kind !== 'chat') continue;
    if (Math.abs(at - c.atMs) < gap) return false;
    if (c.atMs > at && c.seat === seatIdx) return false;
    if (c.atMs < at && (!last || c.atMs > last.atMs)) last = c;
  }
  return !last || last.seat !== seatIdx || spokenTo || (dir.alone === seatIdx && at - last.atMs >= BOT_LINE_GAP_ALONE_MS * getBotPace());
}

/** One of the lines for this occasion, first those this bot has not said yet. */
function pickLine(dir: BotDirector, seatIdx: number, lines: readonly string[], r: number): string {
  const said = dir.said[seatIdx] ?? [];
  const fresh = lines.filter((key) => !said.includes(key));
  const from = fresh.length > 0 ? fresh : lines;
  return from[Math.min(from.length - 1, Math.floor(r * from.length))];
}

/**
 * Maybe queues an emoji or a spoken line for a seat. Always draws three random numbers, so the random stream depends
 * neither on cooldowns nor on what is said: however much they talk, the match is the same. Returns true when something
 * was queued. `baseChance` and the level's share of lines say how likely an emoji is; a line has its own chance
 * (`LINE_CHANCE`) and its own time (`lineAtMs`), except after a play, where it is the level's share of `baseChance`.
 */
function maybeEmote(
  state: TableEngineState,
  dir: BotDirector,
  seatIdx: number,
  event: BotEmoteEvent,
  atMs: number,
  baseChance: number,
  lineAtMs: number = atMs,
  lineScale = 1,
): boolean {
  const rChance = rnd();
  rnd(); // (kept: the stream of random numbers stays as it was)
  const rPick = rnd();
  const seat = state.seats[seatIdx];
  if (!seat || !seat.bot) return false;
  const lv = botLevel(seat.difficulty);
  const persona = botPersona(seat.charId);
  const table = BOT_EMOTES[event];
  const chance = baseChance * lv.emoteRate * (1 + 0.5 * persona.chatty);
  const share = table.lines.length > 0 ? lv.chatShare : 0;
  const own = LINE_CHANCE[event];
  const talk = own === undefined ? chance * share : own * lineScale * (1 + 0.5 * persona.talk);
  if (rChance < talk) {
    const at = Math.round(lineAtMs);
    if (!mayTalk(dir, seatIdx, at, SOON.has(event) ? BOT_LINE_GAP_SHORT_MS : BOT_LINE_GAP_MS, SPOKEN_TO.has(event))) return false;
    dir.cues.push({ atMs: at, seat: seatIdx, gen: dir.gen, kind: 'chat', lineKey: pickLine(dir, seatIdx, table.lines, rPick) });
    return true;
  }
  if (rChance >= talk + chance * (1 - share)) return false;

  const pace = tablePace(state);
  const at = Math.round(atMs);
  const lastOwn = dir.lastEmoteAt[seatIdx] ?? -1e15;
  if (at - lastOwn < BOT_EMOTE_COOLDOWN_MS * pace) return false;
  if (at - dir.lastTableEmoteAt < BOT_TABLE_EMOTE_GAP_MS * pace) return false;
  if (dir.cues.some((c) => c.kind === 'chat' && Math.abs(at - c.atMs) < (c.seat === seatIdx ? BOT_EMOTE_COOLDOWN_MS : BOT_TABLE_EMOTE_GAP_MS) * pace)) return false;
  if ((dir.emotesSent[seatIdx] ?? 0) >= BOT_EMOTE_CAP_PER_MATCH) return false;
  const emoji = table.emoji[Math.min(table.emoji.length - 1, Math.floor(rPick * table.emoji.length))];
  dir.cues.push({ atMs: at, seat: seatIdx, gen: dir.gen, kind: 'emoji', emoji });
  dir.lastEmoteAt[seatIdx] = at;
  dir.lastTableEmoteAt = at;
  dir.emotesSent[seatIdx] = (dir.emotesSent[seatIdx] ?? 0) + 1;
  return true;
}

/** A second number from one that was drawn already, for talk that must not take one from the stream of random numbers. */
function again(r: number): number {
  const x = r * 997;
  return x - Math.floor(x);
}

/** Maybe queues a spoken line, never an emoji, without drawing a random number: `r` is one of `again`. */
function maybeTalk(state: TableEngineState, dir: BotDirector, seatIdx: number, event: BotEmoteEvent, atMs: number, chance: number, r: number): boolean {
  const seat = state.seats[seatIdx];
  if (!seat || !seat.bot || !seat.alive) return false;
  const at = Math.round(atMs);
  if (dir.plan?.movesAtMs !== undefined && at > dir.plan.movesAtMs - BOT_BEFORE_MOVE_MS * getBotPace()) return false;
  const quiet = dir.lastLine ? clampNum((at - dir.lastLine.atMs) / (BOT_QUIET_MS * getBotPace()), 0, 6) : 1;
  if (r >= chance * quiet * (1 + 0.5 * botPersona(seat.charId).talk)) return false;
  if (!mayTalk(dir, seatIdx, at, BOT_LINE_GAP_MS, false)) return false;
  dir.cues.push({ atMs: at, seat: seatIdx, gen: dir.gen, kind: 'chat', lineKey: pickLine(dir, seatIdx, BOT_EMOTES[event].lines, again(r)) });
  return true;
}

/** Something this bot could say in this moment. Whether it does is settled when all that could be said is known. */
function offerTalk(dir: BotDirector, seatIdx: number, event: SmallTalk, atMs: number, r: number, factor = 1): void {
  dir.offers.push({ seat: seatIdx, event, atMs, chance: TALK_CHANCE[event] * factor, r });
}

/** One after the other, what matters more first, and among equals in no order that the seats would give. */
function settleTalk(state: TableEngineState, dir: BotDirector): void {
  const offers = dir.offers;
  dir.offers = [];
  offers.sort((a, b) => TALK_ORDER.indexOf(a.event) - TALK_ORDER.indexOf(b.event) || a.r - b.r);
  for (const o of offers) {
    if (o.event === 'hour' && dir.hourAtMs > 0 && o.atMs - dir.hourAtMs < BOT_HOUR_GAP_MS * getBotPace()) continue;
    maybeTalk(state, dir, o.seat, o.event, o.atMs, o.chance, o.r);
  }
}

function diceTalk(state: TableEngineState): number {
  return state.gameMode === 'dice' ? DICE_TALK : 1;
}

/** The bots that have no part in what just happened, for a remark about it. */
function onlookers(state: TableEngineState, ...parts: readonly (number | null)[]): InternalSeat[] {
  return state.seats.filter((s) => s.bot && s.alive && !s.away && !parts.includes(s.seat));
}

/** A number for a seat and a moment, for talk where none was drawn that could be used `again`. */
function odds(nowMs: number, seatIdx: number): number {
  const x = ((nowMs % 10_007) + seatIdx * 2_503) * 0.6180339887;
  return x - Math.floor(x);
}

/** A bot that is looked at by another one may say so. Everybody sees the look, so the answer tells nothing. */
function answerLook(state: TableEngineState, dir: BotDirector, opt: ActOption, atMs: number, r: number): void {
  if (opt.target === null || (opt.act !== 'stare' && opt.act !== 'look_seat')) return;
  offerTalk(dir, opt.target, 'stared', atMs + 900 * tablePace(state), r, opt.act === 'stare' ? STARE_FACTOR : 1);
}

// ---------------- Timing ----------------

export type BotThinkKind = 'play' | 'call' | 'phone' | 'target' | 'item';

/**
 * Think time in ms for one decision, already scaled by the pace. Always draws six random numbers.
 * The time is the floor for that kind of decision plus an extra. `confidence` is 0..1 (marginal
 * decisions take longer); `factor` stretches the extra and carries tells and special cases.
 */
export function sampleThinkMs(
  kind: BotThinkKind,
  lv: BotLevelProfile,
  persona: BotPersona,
  confidence: number,
  factor: number,
  pace: number = getBotPace(),
): number {
  return thinkMsOf(drawThink(), kind, lv, persona, confidence, factor, pace);
}

/** The six random numbers of one think time, so that one draw can give it with two factors. */
function drawThink(): readonly number[] {
  return [rnd(), rnd(), rnd(), rnd(), rnd(), rnd()];
}

function thinkMsOf(
  draws: readonly number[],
  kind: BotThinkKind,
  lv: BotLevelProfile,
  persona: BotPersona,
  confidence: number,
  factor: number,
  pace: number,
  limits: Readonly<Record<BotThinkKind, BotThinkLimit>> = BOT_THINK_LIMITS,
): number {
  const [u1, u2, u3, rSnap, rTank, rCap] = draws;
  const lim = limits[kind];

  const typical =
    kind === 'play'
      ? lv.playExtraMs
      : kind === 'call'
        ? lv.callExtraMs
        : kind === 'phone'
          ? lv.phoneExtraMs
          : lv.targetExtraMs;
  // Mean of three uniforms, squared: a bell with a long right tail whose middle value is 1.
  const s = (u1 + u2 + u3) / 3;
  let spread = 1 + lv.timeSpread * (4 * s * s - 1);
  if (spread < 0.08) spread = 0.08;
  const conf = clampNum(confidence, 0, 1);
  const hard = 0.8 + 0.6 * (1 - conf);
  let extra = typical * lim.extra * spread * hard * factor * (1 - 0.3 * persona.tempo);
  if (conf >= 0.85 && rSnap < 0.22) {
    extra *= 0.45; // now and then a quick, sure move
  } else if (rTank < 0.07) {
    extra *= 1.7; // now and then a long think
  }
  let ms = lim.min + extra;
  if (ms > lim.max) ms = lim.max - rCap * (lim.max - lim.min) * 0.06; // no pile-up on the exact maximum
  return Math.round(ms * pace);
}

/** What the bot lets show while it makes this move. Always draws two random numbers. */
export function chooseDisplay(
  lv: BotLevelProfile,
  persona: BotPersona,
  intent: BotIntent,
  danger: number,
): { display: BotDisplay; staged: boolean } {
  const rStage = rnd();
  const rLeak = rnd();
  const bluff = isBluffIntent(intent);

  // Chosen tells: show the opposite of the truth when there is something to gain.
  if (lv.falseTell > 0) {
    const stageP = clampNum(lv.falseTell * (1 + 0.3 * persona.bait), 0, 0.95);
    if (intent === 'trap' && rStage < stageP) return { display: 'nervous', staged: true };
    if (intent === 'truth' && rStage < stageP * 0.3) return { display: 'nervous', staged: true };
    if (bluff && rStage < stageP) return { display: 'calm', staged: true };
  }

  // Real tells: what the bot feels leaks out, less with a steady nerve.
  const leakP = clampNum(lv.leak * (1 - 0.35 * persona.nerve), 0, 0.97);
  let nervous: number;
  if (bluff) nervous = 0.8 + 0.2 * danger;
  else if (intent === 'call_gamble') nervous = 0.4 + 0.5 * danger;
  else nervous = 0.15 + 0.5 * danger;
  if (rLeak < leakP) {
    if (nervous >= 0.5) return { display: 'nervous', staged: false };
    return { display: 'calm', staged: false }; // a good hand shows as ease
  }
  return { display: 'neutral', staged: false };
}

/**
 * Multiplier on the extra think time that carries the timing tell. `laidOut`: the old, milder one that the acts are laid
 * out on (see `timingTell`). The real one: the two low levels take visibly longer over a lie and are quick over a true
 * card, the third less so, the top level shows nothing of its own; the two upper levels sometimes stage the opposite.
 */
function timingTellFactor(lv: BotLevelProfile, intent: BotIntent, display: BotDisplay, staged: boolean, laidOut = false): number {
  if (staged) return display === 'nervous' ? 1.5 : 0.7; // staged hesitation, or staged ease
  if (isBluffIntent(intent)) return 1 + (laidOut ? lv.timingTell : lv.lieSlow);
  if (intent === 'truth' || intent === 'special' || intent === 'trap') return 1 - (laidOut ? lv.timingTell * 0.25 : lv.truthQuick);
  return 1;
}

// ---------------- The behaviour tree: which act, when ----------------

interface ActCtx {
  state: TableEngineState;
  seat: InternalSeat;
  lv: BotLevelProfile;
  persona: BotPersona;
  danger: number;
  /** Seat that made the last play or bid, if it is someone else. */
  prev: number | null;
  /** Next seat to act after this one, if it is someone else. */
  next: number | null;
  peek: number | null;
  cards: boolean;
}

function makeActCtx(state: TableEngineState, seatIdx: number): ActCtx {
  const seat = state.seats[seatIdx];
  const prevRaw = lastActorSeat(state);
  const nextRaw = nextActiveSeat(state, seatIdx);
  return {
    state,
    seat,
    lv: botLevel(seat.difficulty),
    persona: botPersona(seat.charId),
    danger: seatDanger(state, seat),
    prev: prevRaw !== null && prevRaw !== seatIdx && state.seats[prevRaw]?.alive ? prevRaw : null,
    next: nextRaw !== seatIdx ? nextRaw : null,
    peek: peekTarget(state, seatIdx),
    cards: state.gameMode !== 'dice',
  };
}

/** Branch "it is my turn and I am thinking": one act, weighted by what the bot lets show. */
function pickTurnAct(c: ActCtx, display: BotDisplay): ActOption | null {
  const { lv, persona, danger } = c;
  const watch = c.prev ?? c.next ?? firstOtherAlive(c.state, c.seat.seat);
  const stareW = lv.stareRate * (1 + 0.5 * persona.stare);
  const peekW = c.peek !== null ? lv.peekRate * (1 + 0.3 * persona.showy) : 0;
  const cardW = c.cards ? 1 : 0;
  let opts: ActOption[];
  if (display === 'nervous') {
    opts = [
      { act: 'look_cards', w: 2.5, target: null },
      { act: 'sort_cards', w: 0.8 * cardW, target: null },
      { act: 'hover_card', w: 2.0 * cardW, target: null },
      { act: 'fidget', w: 3.0, target: null },
      { act: 'avert_gaze', w: watch !== null ? 1.2 : 0, target: watch },
      { act: 'wipe_brow', w: 0.5 + 1.5 * danger, target: null },
      { act: 'gulp', w: 0.8, target: null },
      { act: 'sigh', w: 0.6, target: null },
      { act: 'look_phone', w: 0.5 + danger, target: null },
      { act: 'look_pile', w: 0.6, target: null },
      { act: 'look_seat', w: watch !== null ? 0.8 : 0, target: watch },
      { act: 'peek_neighbor', w: 0.5 * peekW, target: c.peek },
      { act: 'sip_drink', w: 0.2, target: null },
    ];
  } else if (display === 'calm') {
    opts = [
      { act: 'look_cards', w: 1.0, target: null },
      { act: 'sort_cards', w: 0.5 * cardW, target: null },
      { act: 'look_pile', w: 1.0, target: null },
      { act: 'look_seat', w: watch !== null ? 1.5 : 0, target: watch },
      { act: 'stare', w: watch !== null ? stareW : 0, target: watch },
      { act: 'peek_neighbor', w: 0.8 * peekW, target: c.peek },
      { act: 'sip_drink', w: 1.5, target: null },
      { act: 'lean_back', w: 1.4, target: null },
      { act: 'lean_in', w: watch !== null ? 0.6 : 0, target: watch },
      { act: 'smirk', w: watch !== null ? 0.6 + 0.5 * persona.showy : 0, target: watch },
      { act: 'nod', w: 0.4, target: null },
      { act: 'look_phone', w: 0.3, target: null },
    ];
  } else {
    opts = [
      { act: 'look_cards', w: 2.2, target: null },
      { act: 'sort_cards', w: 1.0 * cardW, target: null },
      { act: 'hover_card', w: 0.6 * cardW, target: null },
      { act: 'look_pile', w: 1.0, target: null },
      { act: 'look_seat', w: watch !== null ? 1.2 : 0, target: watch },
      { act: 'stare', w: watch !== null ? 0.6 * stareW : 0, target: watch },
      { act: 'peek_neighbor', w: peekW, target: c.peek },
      { act: 'fidget', w: 0.5, target: null },
      { act: 'sip_drink', w: 0.7, target: null },
      { act: 'look_phone', w: 0.4 + 0.6 * danger, target: null },
      { act: 'lean_back', w: 0.3, target: null },
      { act: 'lean_in', w: watch !== null ? 0.4 : 0, target: watch },
      { act: 'wipe_brow', w: 0.3 * danger, target: null },
      { act: 'sigh', w: 0.2, target: null },
    ];
  }
  return pickWeighted(opts);
}

/** Branch "I just played and the next player is deciding": what shows on me. */
function pickAfterPlayAct(c: ActCtx, display: BotDisplay): ActOption | null {
  const { lv, persona } = c;
  const next = c.next;
  const stareW = lv.stareRate * (1 + 0.5 * persona.stare);
  let opts: ActOption[];
  if (display === 'nervous') {
    opts = [
      { act: 'avert_gaze', w: next !== null ? 3.0 : 0, target: next },
      { act: 'look_cards', w: 2.0, target: null },
      { act: 'fidget', w: 2.5, target: null },
      { act: 'gulp', w: 1.5, target: null },
      { act: 'look_pile', w: 0.8, target: null },
      { act: 'sip_drink', w: 0.3, target: null },
    ];
  } else if (display === 'calm') {
    opts = [
      { act: 'lean_back', w: 2.0, target: null },
      { act: 'sip_drink', w: 1.5, target: null },
      { act: 'look_seat', w: next !== null ? 2.0 : 0, target: next },
      { act: 'smirk', w: next !== null ? 0.5 + 0.5 * persona.showy : 0, target: next },
      { act: 'nod', w: 0.6, target: null },
      { act: 'stare', w: next !== null ? stareW : 0, target: next },
    ];
  } else {
    opts = [
      { act: 'look_seat', w: next !== null ? 2.0 : 0, target: next },
      { act: 'look_pile', w: 1.0, target: null },
      { act: 'look_cards', w: 0.8, target: null },
      { act: 'sip_drink', w: 0.6, target: null },
      { act: 'lean_back', w: 0.5, target: null },
    ];
  }
  return pickWeighted(opts);
}

/** Branch "someone else is thinking": idle acts of a bystander. `turn` is the seat on the clock. */
function pickIdleAct(c: ActCtx, turn: number | null): ActOption | null {
  const { lv, persona, danger } = c;
  const stareW = lv.stareRate * (1 + 0.5 * persona.stare);
  const peekW = c.peek !== null ? lv.peekRate * (1 + 0.3 * persona.showy) : 0;
  const opts: ActOption[] = [
    { act: 'look_seat', w: turn !== null ? 2.5 : 0, target: turn },
    { act: 'look_cards', w: 1.5, target: null },
    { act: 'look_phone', w: 0.8 + danger, target: null },
    { act: 'sip_drink', w: 1.0, target: null },
    { act: 'fidget', w: 0.6 + 1.5 * danger * lv.leak, target: null },
    { act: 'peek_neighbor', w: 1.2 * peekW, target: c.peek },
    { act: 'stare', w: turn !== null ? stareW : 0, target: turn },
    { act: 'look_pile', w: 0.8, target: null },
    { act: 'lean_back', w: 0.7, target: null },
  ];
  return pickWeighted(opts);
}

/** Queues one idle act for a bystander bot inside [fromMs, toMs]. Draws a fixed number of randoms. */
function scheduleIdleAct(
  state: TableEngineState,
  dir: BotDirector,
  seatIdx: number,
  turn: number | null,
  fromMs: number,
  toMs: number,
): void {
  const c = makeActCtx(state, seatIdx);
  const rAt = rnd();
  const opt = pickIdleAct(c, turn);
  const rDur = actDurMs(opt ? opt.act : 'look_seat', c.lv, tablePace(state));
  if (!opt) return;
  const at = fromMs + rAt * Math.max(0, toMs - fromMs);
  pushAct(dir, seatIdx, at, opt.act, opt.target, rDur, 0.5);
  answerLook(state, dir, opt, at, again(rAt));
  // The neighbour notices a clumsy peek now and then.
  if (opt.act === 'peek_neighbor' && opt.target !== null) {
    schedulePeekNotice(state, dir, seatIdx, opt.target, at + rDur * 0.5);
  }
}

/** A bot whose hand is being peeked at may look back at the peeker. Draws five random numbers. */
function schedulePeekNotice(
  state: TableEngineState,
  dir: BotDirector,
  peeker: number,
  victim: number,
  atMs: number,
): void {
  const rNotice = rnd();
  const rDur = rnd();
  const seat = state.seats[victim];
  const isBot = !!seat && seat.bot && seat.alive;
  const peekerLv = botLevel(state.seats[peeker]?.difficulty);
  // An obvious peek is noticed more often than a practised one.
  const noticed = isBot && rNotice < 0.2 + 0.5 * peekerLv.leak;
  if (noticed) {
    pushAct(dir, victim, atMs, 'look_seat', peeker, ACT_BASE_MS.look_seat * (0.8 + 0.4 * rDur) * tablePace(state), 0.6);
  }
  maybeEmote(state, dir, victim, 'stared', atMs + 400 * tablePace(state), noticed ? 0.15 : 0, atMs + 400 * tablePace(state), noticed ? 1 : 0);
}

// ---------------- Planning the acting bot ----------------

function turnBudgetMs(state: TableEngineState, now: number, introMs: number): number {
  if (state.deadlineMs <= 0) return 1e12;
  return Math.max(400, state.deadlineMs - now - introMs - BOT_DEADLINE_MARGIN_MS);
}

/**
 * Fills the bot's thinking time with acts. `startMs` is when it starts thinking, `endMs` when it moves. They are laid out
 * over `laidOutMs` (the think time of the old timing tell) and stretched to the real one: the same acts, the same random
 * numbers, only further apart over a long think, or closer together and shorter over a quick one.
 */
function scheduleThinkingActs(
  dir: BotDirector,
  c: ActCtx,
  display: BotDisplay,
  staged: boolean,
  startMs: number,
  endMs: number,
  settleChance: number,
  laidOutMs: number = endMs - startMs,
): void {
  const pace = tablePace(c.state);
  const seatIdx = c.seat.seat;
  const intensity = showIntensity(c.lv, display, staged);
  const realEnd = endMs;
  endMs = startMs + laidOutMs;
  const k = laidOutMs > 0 ? (realEnd - startMs) / laidOutMs : 1;
  const at = (t: number): number => startMs + (t - startMs) * k;
  const short = Math.min(1, k);
  let t = startMs + (500 + 800 * rnd()) * pace;
  const lastStart = endMs - 1_000 * pace;

  // First of all, people look at their own hand.
  const rSettle = rnd();
  const settleDur = actDurMs('look_cards', c.lv, pace);
  if (rSettle < settleChance && t + settleDur < lastStart) {
    pushAct(dir, seatIdx, at(t), 'look_cards', null, settleDur * short, 0.5);
    t += settleDur + (300 + 900 * rnd()) * pace;
  }

  const slot = (10_000 / Math.max(0.5, c.lv.actRate)) * pace;
  let count = 0;
  while (count < 7 && t < lastStart) {
    const opt = pickTurnAct(c, display);
    const dur = actDurMs(opt ? opt.act : 'look_cards', c.lv, pace);
    const rGap = rnd();
    const gap = slot * (0.45 + 0.9 * rGap);
    if (opt && t + Math.min(dur, 900 * pace) < endMs) {
      pushAct(dir, seatIdx, at(t), opt.act, opt.target, Math.min(dur * short, realEnd - at(t)), intensity);
      answerLook(c.state, dir, opt, at(t), again(rGap));
      if (opt.act === 'peek_neighbor' && opt.target !== null) {
        schedulePeekNotice(c.state, dir, seatIdx, opt.target, at(t) + dur * short * 0.5);
      }
    }
    t += dur * 0.6 + gap;
    count += 1;
  }
}

/** `introMs`: the deal is still going on when the turn begins. */
function planTurn(state: TableEngineState, dir: BotDirector, seatIdx: number, now: number, introMs: number): void {
  const c = makeActCtx(state, seatIdx);
  const firstOfRound = lastActorSeat(state) === null;
  const pace = tablePace(state);

  const move = (state.items ? decideAiItem(state, seatIdx) : null) ?? decideAiTurn(state, seatIdx);
  const intent: BotIntent = move.intent ?? 'truth';
  const confidence = move.confidence ?? 0.6;
  const isCall = move.action === 'call_liar' || move.action === 'dice_call';
  const shown = chooseDisplay(c.lv, c.persona, intent, c.danger);

  const other = (isCall && intent === 'call_sure' ? 0.6 : 1) * (!isCall && firstOfRound ? 1.1 : 1); // "that cannot be true": said at once; a fresh hand takes a moment to read
  const kind: BotThinkKind = isCall ? 'call' : move.action === 'use_item' ? 'item' : 'play';
  const draws = drawThink();
  const budget = turnBudgetMs(state, now, introMs);
  const think = Math.min(thinkMsOf(draws, kind, c.lv, c.persona, confidence, timingTellFactor(c.lv, intent, shown.display, shown.staged, !c.cards) * other, pace), budget);
  const laidOut = Math.min(
    thinkMsOf(draws, kind, c.lv, c.persona, confidence, timingTellFactor(c.lv, intent, shown.display, shown.staged, true) * other, pace, BOT_LAYOUT_LIMITS),
    budget,
  );

  state.botThinkDelayMs = introMs + think;
  dir.plan = {
    gen: dir.gen,
    seat: seatIdx,
    kind: 'turn',
    move,
    thinkMs: introMs + think,
    movesAtMs: now + introMs + think,
    display: shown.display,
    staged: shown.staged,
  };
  if (!isCall && move.action !== 'use_item') {
    dir.mood[seatIdx] = {
      round: state.round,
      intent,
      display: shown.display,
      staged: shown.staged,
      cards: move.action === 'play_cards' ? move.cardIndices.length : 1,
    };
  }

  const startMs = now + introMs;
  const endMs = startMs + think;
  scheduleThinkingActs(dir, c, shown.display, shown.staged, startMs, endMs, firstOfRound ? 0.9 : 0.55, laidOut);
  pushMutter(dir, seatIdx, state.round, startMs, endMs, MUTTER_CUE.turn, pace);

  // The last thing before the move is the clearest tell of all.
  const rLast = rnd();
  const lastAt = endMs - (700 + 300 * rLast) * pace;
  const intensity = showIntensity(c.lv, shown.display, shown.staged);
  if (lastAt > startMs + 300 * pace) {
    if (isCall) {
      const accused = c.prev;
      if (accused !== null) {
        const act: SeatActName = c.lv.stareRate >= 0.8 ? 'stare' : shown.display === 'nervous' ? 'look_seat' : 'shake_head';
        pushAct(dir, seatIdx, lastAt, act, accused, 900 * pace, 0.7);
      }
    } else if (shown.display === 'nervous') {
      pushAct(dir, seatIdx, lastAt, c.cards ? 'hover_card' : 'fidget', null, 800 * pace, intensity);
    } else if (shown.display === 'calm' && c.next !== null) {
      pushAct(dir, seatIdx, lastAt, 'look_seat', c.next, 800 * pace, 0.5);
    }
  }
}

function planTarget(state: TableEngineState, dir: BotDirector, seatIdx: number, now: number): void {
  const c = makeActCtx(state, seatIdx);
  const pace = tablePace(state);
  const target = decideAiTarget(state, seatIdx);
  let think = sampleThinkMs('target', c.lv, c.persona, 0.6, 1, pace);
  think = Math.min(think, turnBudgetMs(state, now, 0));
  state.botThinkDelayMs = think;
  dir.plan = { gen: dir.gen, seat: seatIdx, kind: 'target', targetSeat: target, thinkMs: think, display: 'calm', staged: false };

  // Looks the candidates over one by one, then settles on the pick.
  let t = now + (400 + 500 * rnd()) * pace;
  const endMs = now + think;
  for (const s of aliveSeats(state)) {
    if (s.seat === seatIdx) continue;
    const dur = actDurMs('look_seat', c.lv, pace);
    if (t + dur < endMs - 900 * pace) {
      pushAct(dir, seatIdx, t, 'look_seat', s.seat, dur, 0.5);
      t += dur + 250 * pace;
    }
  }
  const lastAt = endMs - 800 * pace;
  if (lastAt > now + 300 * pace && target !== seatIdx) {
    pushAct(dir, seatIdx, lastAt, c.lv.stareRate >= 0.8 ? 'stare' : 'look_seat', target, 800 * pace, 0.7);
  }
}

function planPhone(state: TableEngineState, dir: BotDirector, seatIdx: number, now: number): void {
  const c = makeActCtx(state, seatIdx);
  const pace = tablePace(state);
  const app = decideAiPhoneApp(c.seat);
  const save = state.items ? decideAiSave(state, seatIdx) : null;
  // The fewer safe messages are left, the longer the finger hovers.
  const draws = drawThink();
  const budget = turnBudgetMs(state, now, 0);
  const think = Math.min(thinkMsOf(draws, 'phone', c.lv, c.persona, 0.5, 1 + 0.9 * c.danger, pace), budget);
  // (the acts are laid out on the old clock and pressed into the real time, as on a turn)
  const laidOut = Math.min(thinkMsOf(draws, 'phone', c.lv, c.persona, 0.5, 1 + 0.9 * c.danger, pace, BOT_LAYOUT_LIMITS), budget);
  state.botThinkDelayMs = think;
  const shown = chooseDisplay(c.lv, c.persona, 'call_gamble', Math.max(c.danger, 0.4));
  dir.plan = { gen: dir.gen, seat: seatIdx, kind: 'phone', app, save, thinkMs: think, display: shown.display, staged: false };

  const realEnd = now + think;
  pushMutter(dir, seatIdx, state.round, now, realEnd, MUTTER_CUE.phone, pace);
  const endMs = now + laidOut;
  const k = laidOut > 0 ? think / laidOut : 1;
  const at = (t: number): number => now + (t - now) * k;
  const short = Math.min(1, k);
  let t = now + (350 + 500 * rnd()) * pace;
  const first = actDurMs('look_phone', c.lv, pace);
  pushAct(dir, seatIdx, at(t), 'look_phone', null, Math.min(first * short, Math.max(300 * pace, realEnd - at(t))), 0.6);
  t += first + 200 * pace;
  let count = 0;
  while (count < 5 && t < endMs - 700 * pace) {
    const opts: ActOption[] = [
      { act: 'phone_hover', w: 3.0, target: null },
      { act: 'gulp', w: shown.display === 'nervous' ? 1.5 : 0.2, target: null },
      { act: 'wipe_brow', w: shown.display === 'nervous' ? 1.0 + c.danger : 0.1, target: null },
      { act: 'sigh', w: shown.display === 'calm' ? 0.2 : 0.7, target: null },
      { act: 'fidget', w: shown.display === 'nervous' ? 1.2 : 0.2, target: null },
    ];
    const opt = pickWeighted(opts);
    const dur = actDurMs(opt ? opt.act : 'phone_hover', c.lv, pace);
    const gap = (300 + 900 * rnd()) * pace;
    if (opt) pushAct(dir, seatIdx, at(t), opt.act, null, Math.min(dur * short, realEnd - at(t)), showIntensity(c.lv, shown.display, false));
    t += dur + gap;
    count += 1;
  }
}

// ---------------- Reactions to what just happened ----------------

function scheduleRoundOpening(state: TableEngineState, dir: BotDirector, now: number): void {
  const pace = tablePace(state);
  const introMs = readingMs(state, ROUND_INTRO_MS);
  const turn = state.turnSeat;
  for (const s of state.seats) {
    if (!s.bot || !s.alive || s.seat === turn) continue; // the seat on the clock plans its own acts
    const lv = botLevel(s.difficulty);
    const rAt = rnd();
    const dur = actDurMs('look_cards', lv, pace);
    pushAct(dir, s.seat, now + introMs * 0.7 + rAt * 1_500 * pace, 'look_cards', null, dur, 0.5);
    maybeEmote(state, dir, s.seat, 'round_start', now + introMs + 1_200 * pace, state.round > 1 ? 0.04 : 0, now + introMs + (1_200 + 2_500 * rAt) * pace);
  }
}

/** After a play: the tells of the seat that played, and what it may say. */
function scheduleAfterPlay(state: TableEngineState, dir: BotDirector, actor: number, now: number): void {
  const seat = state.seats[actor];
  const mood = dir.mood[actor];
  if (!seat || !seat.bot || !seat.alive || !mood || mood.round !== state.round) return;
  const pace = tablePace(state);
  const c = makeActCtx(state, actor);
  const intensity = showIntensity(c.lv, mood.display, mood.staged);

  const rAt = rnd();
  const first = pickAfterPlayAct(c, mood.display);
  const firstDur = actDurMs(first ? first.act : 'look_pile', c.lv, pace);
  const at = now + (450 + 900 * rAt) * pace;
  if (first) pushAct(dir, actor, at, first.act, first.target, firstDur, intensity);

  const rMore = rnd();
  const rAt2 = rnd();
  const second = pickAfterPlayAct(c, mood.display);
  const secondDur = actDurMs(second ? second.act : 'look_pile', c.lv, pace);
  if (second && rMore < 0.55) {
    pushAct(dir, actor, at + firstDur + (1_500 + 3_000 * rAt2) * pace, second.act, second.target, secondDur, intensity);
  }

  // What it says. A weak player blurts out its nerves; a strong one says the same line on a lie and on a true hand.
  const sayAt = now + (900 + 600 * rAt) * pace;
  const bluff = isBluffIntent(mood.intent);
  if (mood.display === 'nervous' && !mood.staged) {
    maybeEmote(state, dir, actor, 'nervous', sayAt, bluff ? 0.16 : 0.05);
  } else if (mood.display === 'nervous' && mood.staged) {
    maybeEmote(state, dir, actor, 'nervous', sayAt, 0.3);
  } else if (mood.cards >= 2 && c.persona.showy > 0.2) {
    maybeEmote(state, dir, actor, 'play_big', sayAt, 0.3);
  } else if (c.lv.falseTell > 0 && (bluff || mood.intent === 'trap' || mood.intent === 'truth')) {
    maybeEmote(state, dir, actor, 'bait', sayAt, bluff ? 0.16 : 0.12);
  } else {
    maybeEmote(state, dir, actor, 'bait', sayAt, 0);
  }
}

/**
 * A play or a bid as everybody saw it: a remark from one that is neither on the clock nor made it. By the number of
 * cards, the time it took or the size of the bid alone, whatever the cards are and whatever the speaker holds.
 */
function remarkOnPlay(state: TableEngineState, dir: BotDirector, actor: number, now: number): void {
  const dice = state.gameMode === 'dice';
  const many = (dice ? state.currentBid?.quantity : state.lastPlay?.cards.length) ?? 0;
  dir.row = { many, times: dir.row.many === many ? dir.row.times + 1 : 1 };
  let event: SmallTalk | null = null;
  if (dice && many * BOT_HIGH_BID > DICE_COUNT * aliveSeats(state).length) event = 'bid_high';
  else if (!dice && many >= MAX_PLAY_CARDS) event = 'see_many';
  else if (dir.row.times === 3 && state.gameMode !== 'chaos') event = 'see_same'; // (one card at a time is the rule there)
  if (event !== 'see_many' && event !== 'bid_high' && !isBotSeat(state, actor) && now - dir.turnFromMs < BOT_FAST_PLAY_MS) event = 'see_fast';
  if (!event) return;
  for (const s of onlookers(state, actor, state.turnSeat)) {
    const r = odds(now, s.seat);
    offerTalk(dir, s.seat, event, now + (1_500 + 1_000 * again(r)) * tablePace(state), r);
  }
}

/** Something was used on somebody: a remark from one that has no part in it. */
function remarkOnItem(state: TableEngineState, dir: BotDirector, event: ItemEvent, now: number): void {
  if (event.target === null) return;
  for (const s of onlookers(state, event.target, ...event.seats, state.turnSeat)) {
    const r = odds(now, s.seat);
    offerTalk(dir, s.seat, 'see_item', now + (1_500 + 1_000 * again(r)) * tablePace(state), r);
  }
}

/** Idle acts of the bots that are neither on the clock nor fresh from a play. */
function scheduleBystanders(
  state: TableEngineState,
  dir: BotDirector,
  turn: number,
  skip: number | null,
  now: number,
  introMs: number,
): void {
  const pace = tablePace(state);
  const turnIsHuman = !isBotSeat(state, turn);
  let nagUsed = false;
  for (const s of state.seats) {
    if (!s.bot || !s.alive || s.seat === turn || s.seat === skip) continue;
    const lv = botLevel(s.difficulty);
    const persona = botPersona(s.charId);
    const rFirst = rnd();
    const rSecond = rnd();
    const rNag = rnd();
    const base = now + introMs;
    if (rFirst < clampNum(0.22 * lv.actRate, 0, 0.9)) {
      scheduleIdleAct(state, dir, s.seat, turn, base + 1_200 * pace, base + 6_500 * pace);
    }
    if (rSecond < 0.35) {
      scheduleIdleAct(state, dir, s.seat, turn, base + 6_500 * pace, base + 12_000 * pace);
    }
    // Whoever is still thinking after eight seconds or so may hear about it (a person later, and with a tap, see below).
    if (!turnIsHuman) offerTalk(dir, s.seat, 'slow', base + (7_500 + 2_000 * rFirst) * pace, again(rNag), diceTalk(state));
    offerTalk(dir, s.seat, 'hour', base + (4_500 + 9_000 * rNag) * pace, again(rSecond), diceTalk(state));
    // A person who takes forever gets a tap on the table, once, from one coworker.
    if (turnIsHuman && !nagUsed && !dir.nagged[s.seat] && rNag < 0.3 * (1 + 0.5 * persona.tempo)) {
      nagUsed = true;
      dir.nagged[s.seat] = true;
      const at = base + (21_000 + 6_000 * rNag) * pace;
      pushAct(dir, s.seat, at, 'tap_table', turn, ACT_BASE_MS.tap_table * pace, 0.6);
      maybeEmote(state, dir, s.seat, 'slow', at + 1_500 * pace, 0.5);
    }
  }
}

// ---------------- Item mode ----------------

/** Before the deal: whoever holds a 厕纸 makes up their mind (nobody is told), and people look at each other. */
function scheduleBreak(state: TableEngineState, dir: BotDirector, now: number): void {
  const pace = tablePace(state);
  for (const s of state.seats) {
    if (!s.bot || !s.alive) continue;
    // (decided by all alike: nothing that follows may differ by who really has one)
    const go = decideAiBreak(state, s.seat);
    s.onBreak = go && (s.items?.includes('tissue') ?? false);
  }
  for (const s of state.seats) {
    if (!s.bot || !s.alive) continue;
    const lv = botLevel(s.difficulty);
    const rAct = rnd();
    const rAt = rnd();
    const rWho = rnd();
    const dur = actDurMs('look_seat', lv, pace);
    const others = aliveSeats(state).filter((o) => o.seat !== s.seat);
    const at = now + (700 + 3_000 * rAt) * pace;
    if (rAct < 0.4) pushAct(dir, s.seat, at, 'look_seat', others[Math.min(others.length - 1, Math.floor(rWho * others.length))].seat, dur, 0.5);
    else if (rAct < 0.55) pushAct(dir, s.seat, at, 'fidget', null, dur, 0.4);
  }
}

/** Something was used: everybody looks at who did it, and whom it was used on looks up, or at their phone. */
function scheduleItemUsed(state: TableEngineState, dir: BotDirector, event: ItemEvent, now: number): void {
  const pace = tablePace(state);
  const user = event.seats[0];
  for (const s of state.seats) {
    if (!s.bot || !s.alive) continue;
    const lv = botLevel(s.difficulty);
    const rAct = rnd();
    const rAt = rnd();
    const dur = actDurMs('look_seat', lv, pace);
    const at = now + (300 + 900 * rAt) * pace;
    if (s.seat === user) {
      if (event.item === 'jammer') pushAct(dir, s.seat, at, 'lean_back', null, dur, 0.5);
    } else if (s.seat === event.target) {
      pushAct(dir, s.seat, at, event.item === 'boss_call' ? 'look_phone' : 'stare', event.item === 'boss_call' ? null : user, dur * 1.4, 0.7);
    } else if (rAct < 0.8) pushAct(dir, s.seat, at, 'look_seat', user, dur, 0.5);
  }
}

interface RevealView {
  accuser: number;
  target: number;
  targetLied: boolean;
  punished: number[];
}

function revealView(state: TableEngineState): RevealView | null {
  if (state.phase === 'reveal' && state.reveal) {
    const r = state.reveal;
    return {
      accuser: r.accuserSeat,
      target: r.targetSeat,
      targetLied: r.wasLie && !r.specialTrigger,
      punished: r.punishedSeats,
    };
  }
  if (state.phase === 'dice_reveal' && state.diceReveal) {
    const r = state.diceReveal;
    return {
      accuser: r.callerSeat,
      target: r.bidderSeat,
      targetLied: r.punishedSeats.includes(r.bidderSeat) && !r.punishedSeats.includes(r.callerSeat),
      punished: r.punishedSeats,
    };
  }
  return null;
}

/** The cards are turned over: the caller, the caught or cleared player, and the onlookers react. */
function scheduleReveal(state: TableEngineState, dir: BotDirector, now: number): void {
  const view = revealView(state);
  if (!view) return;
  const accuserPunished = view.punished.includes(view.accuser);
  const watchSeat = view.punished.length > 0 ? view.punished[0] : view.target;
  // (nothing is said over the hand on the table and the cards turning over, nor over the count of the dice)
  const shownMs = state.phase === 'dice_reveal' ? 4_000 : 2_600;
  for (const s of state.seats) {
    if (!s.bot) continue;
    const lv = botLevel(s.difficulty);
    const rAt = rnd();
    const rAct = rnd();
    const rDur = actDurMs('look_seat', lv, tablePace(state));
    const at = now + 500 + 900 * rAt;
    const sayAt = now + readingMs(state, shownMs) + 700 * rAt;
    if (!s.alive) continue;
    if (s.seat === view.accuser) {
      if (accuserPunished) {
        pushAct(dir, s.seat, at, rAct < 0.5 ? 'slump' : rAct < 0.8 ? 'sigh' : 'wipe_brow', null, rDur * 1.4, 0.4 + 0.5 * lv.leak);
        maybeEmote(state, dir, s.seat, 'wrong_call', at + 700, 0.45, sayAt);
      } else {
        pushAct(dir, s.seat, at, rAct < 0.45 ? 'nod' : rAct < 0.8 ? 'smirk' : 'lean_back', view.target, rDur, 0.6);
        maybeEmote(state, dir, s.seat, 'right_call', at + 700, 0.4, sayAt);
      }
    } else if (s.seat === view.target) {
      if (view.targetLied) {
        const act: SeatActName = lv.leak >= 0.5 ? (rAct < 0.6 ? 'slump' : 'avert_gaze') : rAct < 0.6 ? 'shrug' : 'sigh';
        pushAct(dir, s.seat, at, act, view.accuser, rDur * 1.3, 0.4 + 0.5 * lv.leak);
        maybeEmote(state, dir, s.seat, 'caught', at + 700, 0.5, sayAt);
      } else {
        pushAct(dir, s.seat, at, rAct < 0.4 ? 'smirk' : rAct < 0.7 ? 'lean_back' : rAct < 0.9 ? 'laugh' : 'nod', view.accuser, rDur, 0.7);
        maybeEmote(state, dir, s.seat, 'trapped', at + 700, 0.55, sayAt);
      }
    } else if (view.punished.includes(s.seat)) {
      // Dragged in by someone else's card or bid: no looking around, only dread.
      pushAct(dir, s.seat, at, rAct < 0.5 ? 'gulp' : 'wipe_brow', null, rDur, 0.4 + 0.5 * lv.leak);
      maybeEmote(state, dir, s.seat, 'watch_reveal', at + 900, 0);
    } else {
      if (rAct < 0.7) pushAct(dir, s.seat, at, rAct < 0.08 ? 'laugh' : 'look_seat', watchSeat, rDur, 0.5);
      maybeEmote(state, dir, s.seat, 'watch_reveal', at + 900, 0.1);
      if (view.targetLied) offerTalk(dir, s.seat, 'see_caught', sayAt, again(rAt));
      else if (view.punished.length === 1 && accuserPunished) offerTalk(dir, s.seat, 'see_wrong', sayAt, again(rAt));
    }
  }
}

/** Someone has to open a message: the others watch, and the bold ones turn the screw. */
function schedulePhoneWatch(state: TableEngineState, dir: BotDirector, victim: number, now: number): void {
  const pace = tablePace(state);
  const victimSeat = state.seats[victim];
  const victimDanger = victimSeat ? seatDanger(state, victimSeat) : 0;
  for (const s of state.seats) {
    if (!s.bot || !s.alive || s.seat === victim) continue;
    const lv = botLevel(s.difficulty);
    const persona = botPersona(s.charId);
    const rAt = rnd();
    const rAct = rnd();
    const dur = actDurMs('look_seat', lv, pace);
    const at = now + (400 + 1_400 * rAt) * pace;
    const stareP = clampNum(0.25 * lv.stareRate * (1 + 0.5 * persona.stare), 0, 0.8);
    if (rAct < stareP) pushAct(dir, s.seat, at, 'stare', victim, dur * 2, 0.7);
    else if (rAct < 0.85) pushAct(dir, s.seat, at, rAct < 0.6 ? 'look_seat' : 'lean_in', victim, dur * 1.4, 0.5);
    // Pressure on a player whose phone is running out of safe messages: strong players say it out loud.
    const pressure = victimDanger >= 0.5 ? 0.12 + 0.3 * lv.falseTell + 0.1 * persona.showy : 0;
    maybeEmote(state, dir, s.seat, victimDanger >= 0.5 ? 'pressure' : 'phone_watch', at + 1_200 * pace, pressure);
  }
}

function schedulePhoneResult(state: TableEngineState, dir: BotDirector, now: number): void {
  const res = state.phoneResult;
  if (!res) return;
  for (const s of state.seats) {
    if (!s.bot) continue;
    const lv = botLevel(s.difficulty);
    const rAt = rnd();
    const rAct = rnd();
    const dur = actDurMs('sigh', lv, tablePace(state));
    const at = now + 450 + 800 * rAt;
    if (s.seat === res.seat) {
      if (res.hitBomb) {
        pushAct(dir, s.seat, at, 'slump', null, dur * 2, 0.9);
        maybeEmote(state, dir, s.seat, 'phone_bomb_self', at + 800, 0.6);
      } else {
        pushAct(dir, s.seat, at, rAct < 0.5 ? 'sigh' : rAct < 0.8 ? 'lean_back' : 'wipe_brow', null, dur, 0.4 + 0.5 * lv.leak);
        maybeEmote(state, dir, s.seat, 'phone_safe_self', at + 800, 0.45);
      }
      continue;
    }
    if (!s.alive) continue;
    if (res.hitBomb) {
      if (rAct < 0.75) pushAct(dir, s.seat, at, rAct < 0.25 ? 'laugh' : rAct < 0.5 ? 'nod' : 'look_seat', res.seat, dur, 0.6);
      maybeEmote(state, dir, s.seat, 'phone_bomb_other', at + 900, 0.3);
    } else {
      if (rAct < 0.5) pushAct(dir, s.seat, at, rAct < 0.2 ? 'shrug' : 'look_cards', null, dur, 0.4);
      maybeEmote(state, dir, s.seat, 'phone_safe_other', at + 900, 0.06);
      offerTalk(dir, s.seat, 'see_safe', at + 900, again(rAt));
    }
  }
}

function scheduleMatchEnd(state: TableEngineState, dir: BotDirector, now: number): void {
  for (const s of state.seats) {
    if (!s.bot) continue;
    const lv = botLevel(s.difficulty);
    const rAt = rnd();
    const dur = actDurMs('celebrate', lv, getBotPace());
    const at = now + 600 + 900 * rAt;
    if (s.seat === state.winnerSeat) {
      pushAct(dir, s.seat, at, lv.leak >= 0.5 ? 'celebrate' : 'lean_back', null, dur, 0.8);
      maybeEmote(state, dir, s.seat, 'win', at + 900, 0.8);
    } else {
      maybeEmote(state, dir, s.seat, 'lose_end', at + 1_400, 0.2);
    }
  }
}

// ---------------- The entry points a room uses ----------------

function stateSignature(state: TableEngineState): string {
  const play = state.lastPlay ? `${state.lastPlay.seat}:${state.pile.length}` : '-';
  const bid = state.currentBid ? `${state.currentBid.seat}:${state.currentBid.quantity}:${state.currentBid.face}` : '-';
  return [
    state.phase,
    state.round,
    state.turnSeat,
    state.phaseEnteredMs ?? 0,
    state.punishedSeat ?? -1,
    state.chooserSeat ?? -1,
    play,
    bid,
    state.items?.event?.n ?? 0,
  ].join('|');
}

/** Forgets everything about the last match. Call on rematch. */
export function directorResetMatch(dir: BotDirector): void {
  dir.gen += 1;
  dir.cues = [];
  dir.plan = null;
  dir.mood = {};
  dir.lastEmoteAt = {};
  dir.emotesSent = {};
  dir.lastTableEmoteAt = 0;
  dir.lastLine = null;
  dir.linesSent = {};
  dir.said = {};
  dir.nagged = {};
  dir.offers = [];
  dir.row = { many: 0, times: 0 };
  dir.turnFromMs = 0;
  dir.hourAtMs = 0;
  dir.alone = -1;
  dir.sig = '';
  dir.prev = { phase: 'lobby', round: 0, used: 0 };
}

/**
 * Call after every change of the game state. If the phase, the turn or the round moved on, this
 * drops the cues of the old moment, queues the reactions to what just happened, and plans the
 * move of the bot that has to act now (setting `state.botThinkDelayMs`).
 */
export function directorSync(state: TableEngineState, dir: BotDirector, now: number): void {
  const sig = stateSignature(state);
  if (sig === dir.sig) return;
  const prev = dir.prev;
  dir.sig = sig;
  dir.gen += 1;
  dir.cues = [];
  dir.plan = null;
  dir.offers = [];
  const botsIn = state.seats.filter((s) => s.bot && s.alive);
  dir.alone = botsIn.length === 1 ? botsIn[0].seat : -1;
  dir.prev = { phase: state.phase, round: state.round, used: state.items?.event?.n ?? 0 };

  if (state.phase === 'playing') {
    const turn = state.turnSeat;
    const newRound = prev.phase !== 'playing' || prev.round !== state.round;
    const actor = lastActorSeat(state);
    let introMs = 0;
    const itemUsed = !!state.items?.event && state.items.event.n !== prev.used && state.items.event.item !== 'stamp';
    if (newRound) {
      dir.mood = {};
      dir.row = { many: 0, times: 0 };
      introMs = readingMs(state, ROUND_INTRO_MS);
      scheduleRoundOpening(state, dir, now);
    } else if (itemUsed && state.items?.event) {
      // (somebody used something, and it is still their turn)
      scheduleItemUsed(state, dir, state.items.event, now);
      remarkOnItem(state, dir, state.items.event, now);
    } else if (actor !== null && actor !== turn) {
      scheduleAfterPlay(state, dir, actor, now);
      remarkOnPlay(state, dir, actor, now);
    }
    if (newRound || !itemUsed) dir.turnFromMs = now + introMs;
    const turnSeat = state.seats[turn];
    if (turnSeat && turnSeat.bot && turnSeat.alive) planTurn(state, dir, turn, now, introMs);
    scheduleBystanders(state, dir, turn, newRound ? null : actor, now, introMs);
    settleTalk(state, dir);
    return;
  }
  if (state.phase === 'reveal' || state.phase === 'dice_reveal') {
    scheduleReveal(state, dir, now);
    settleTalk(state, dir);
    return;
  }
  if (state.phase === 'choose_target') {
    const chooser = state.chooserSeat;
    if (chooser !== null) {
      const seat = state.seats[chooser];
      if (seat && seat.bot && seat.alive) planTarget(state, dir, chooser, now);
    }
    return;
  }
  if (state.phase === 'phone_check') {
    const victim = state.punishedSeat;
    if (victim !== null) {
      const seat = state.seats[victim];
      if (seat && seat.bot && seat.alive) planPhone(state, dir, victim, now);
      // (somebody had the message passed on to them)
      if (state.items?.event && state.items.event.n !== prev.used) remarkOnItem(state, dir, state.items.event, now);
      settleTalk(state, dir);
      schedulePhoneWatch(state, dir, victim, now);
    }
    return;
  }
  if (state.phase === 'phone_result') {
    schedulePhoneResult(state, dir, now);
    settleTalk(state, dir);
    return;
  }
  if (state.phase === 'item_break') {
    scheduleBreak(state, dir, now);
    return;
  }
  if (state.phase === 'item_shown' && state.items?.event) {
    scheduleItemUsed(state, dir, state.items.event, now);
    return;
  }
  if (state.phase === 'ended') {
    scheduleMatchEnd(state, dir, now);
  }
}

/** Time of the next queued cue, or 0 when there is none. */
export function directorNextCueAt(dir: BotDirector): number {
  let next = 0;
  for (const c of dir.cues) if (next === 0 || c.atMs < next) next = c.atMs;
  return next;
}

/** A line goes out. A bot that has said all there is for an occasion begins again. */
function noteLine(dir: BotDirector, seat: number, atMs: number, key: string): void {
  dir.lastLine = { seat, atMs };
  dir.lastEmoteAt[seat] = Math.max(dir.lastEmoteAt[seat] ?? -1e15, atMs);
  dir.lastTableEmoteAt = Math.max(dir.lastTableEmoteAt, atMs);
  dir.linesSent[seat] = (dir.linesSent[seat] ?? 0) + 1;
  if (key.startsWith('hour_')) dir.hourAtMs = atMs;
  const said = dir.said[seat] ?? [];
  const kin = Object.values(BOT_EMOTES).find((e) => e.lines.includes(key))?.lines ?? [];
  dir.said[seat] = kin.every((k) => k === key || said.includes(k)) ? [...said.filter((k) => !kin.includes(k)), key] : [...said, key];
}

/** Removes and returns the cues that are due, oldest first. Cues that are far too late are dropped. */
export function directorPopDue(state: TableEngineState, dir: BotDirector, now: number): BotCue[] {
  if (dir.cues.length === 0) return [];
  const due: BotCue[] = [];
  const keep: BotCue[] = [];
  for (const c of dir.cues) {
    if (c.atMs > now) {
      keep.push(c);
      continue;
    }
    const seat = state.seats[c.seat];
    if (c.gen !== dir.gen || !seat || !seat.bot) continue;
    if (now - c.atMs > BOT_CUE_STALE_MS) continue;
    due.push(c);
  }
  dir.cues = keep;
  due.sort((a, b) => a.atMs - b.atMs);
  for (const c of due) {
    const st = dir.stats[c.seat] ?? (dir.stats[c.seat] = [0, 0, 0]);
    if (c.kind !== 'mutter') st[c.kind === 'act' ? 0 : c.kind === 'emoji' ? 1 : 2] += 1;
    if (c.kind === 'chat' && c.lineKey) noteLine(dir, c.seat, c.atMs, c.lineKey);
  }
  return due;
}

function planFor(dir: BotDirector, seatIdx: number, kind: BotPlan['kind']): BotPlan | null {
  const p = dir.plan;
  return p && p.gen === dir.gen && p.seat === seatIdx && p.kind === kind ? p : null;
}

/** The move for a turn: the planned one for a bot that planned it, a fresh decision otherwise. */
export function directorTurnMove(state: TableEngineState, dir: BotDirector, seatIdx: number): AiMove {
  const p = planFor(dir, seatIdx, 'turn');
  if (p && p.move) return p.move;
  return decideAiTurn(state, seatIdx);
}

export function directorTarget(state: TableEngineState, dir: BotDirector, seatIdx: number): number {
  const p = planFor(dir, seatIdx, 'target');
  if (p && p.targetSeat !== undefined) return p.targetSeat;
  return decideAiTarget(state, seatIdx);
}

export function directorPhoneApp(state: TableEngineState, dir: BotDirector, seatIdx: number): WorkAppId {
  const p = planFor(dir, seatIdx, 'phone');
  const seat = state.seats[seatIdx];
  if (p && p.app && seat && !seat.checkedApps.includes(p.app)) return p.app;
  return decideAiPhoneApp(seat);
}

/** What a bot uses instead of opening the message it has to open, or null. */
export function directorSave(dir: BotDirector, seatIdx: number): ItemUse | null {
  return planFor(dir, seatIdx, 'phone')?.save ?? null;
}

/** A person stares at a bot: it may answer with an emoji or a line (its pose is handled by the pose tree). */
export function directorOnStare(state: TableEngineState, dir: BotDirector, botSeat: number, now: number): void {
  maybeEmote(state, dir, botSeat, 'stared', now + 700 * tablePace(state), 0.2);
}

// ---------------- Showing acts on clients that only know poses ----------------

/** The pose frame that stands in for an act on a client that only knows `pose` messages. */
export function actToPose(cue: BotCue, now: number): SeatPoseFrame | null {
  if (cue.kind !== 'act' || !cue.act) return null;
  const seat = cue.seat;
  const tgt = cue.targetSeat ?? null;
  const toward = seatRelativeLookYaw(seat, tgt);
  const away = toward > 0.1 ? -1.0 : toward < -0.1 ? 1.0 : 0.95;
  const frame = (yaw: number, pitch: number, lean: number, gesture: PoseGesture, lookAtSeat: number | null): SeatPoseFrame => ({
    seat,
    yaw: clampPoseYaw(yaw),
    pitch: clampPosePitch(pitch),
    lean: clampPoseLean(lean),
    gesture,
    lookAtSeat,
    ts: now,
  });
  switch (cue.act) {
    case 'look_cards':
    case 'sort_cards':
    case 'hover_card':
      return frame(0, -0.42, 0.06, 'none', null);
    case 'look_seat':
      return frame(toward, -0.02, 0.08, 'none', tgt);
    case 'stare':
      return frame(toward, -0.04, 0.38, 'stare', tgt);
    case 'avert_gaze':
      return frame(away, -0.3, -0.14, 'none', null);
    case 'look_pile':
      return frame(0, -0.22, 0.12, 'none', null);
    case 'peek_neighbor':
      return frame(toward * 1.25, -0.3, 0.42, 'none', tgt);
    case 'look_phone':
    case 'phone_hover':
      return frame(0.18, -0.58, 0.1, 'none', null);
    case 'nod':
      return frame(toward, 0.03, 0.12, 'nod', tgt);
    case 'shake_head':
      return frame(toward, 0, 0.2, 'shake', tgt);
    case 'shrug':
      return frame(0, -0.05, 0, 'shrug', null);
    case 'smirk':
      return frame(toward, 0.04, 0.3, 'taunt', tgt);
    case 'fidget':
      return frame(0.12, -0.2, -0.06, 'none', null);
    case 'wipe_brow':
    case 'gulp':
      return frame(0, -0.3, -0.08, 'none', null);
    case 'sip_drink':
      return frame(0, 0.12, -0.05, 'none', null);
    case 'lean_in':
      return frame(toward, -0.03, 0.4, 'none', tgt);
    case 'lean_back':
      return frame(0, 0.1, -0.2, 'none', null);
    case 'tap_table':
      return frame(toward, -0.05, 0.2, 'none', tgt);
    case 'sigh':
      return frame(0, -0.3, -0.1, 'shrug', null);
    case 'laugh':
      return frame(toward, 0.2, -0.1, 'nod', tgt);
    case 'slump':
      return frame(0, -0.6, -0.22, 'none', null);
    case 'celebrate':
      return frame(0, 0.25, 0.1, 'taunt', null);
    default:
      return null;
  }
}

/** The act name that describes a pose frame (used for the pose tree's reaction to being stared at). */
export function poseToAct(frame: SeatPoseFrame): { act: SeatActName; targetSeat: number | null } {
  switch (frame.gesture) {
    case 'stare':
      return { act: 'stare', targetSeat: frame.lookAtSeat };
    case 'taunt':
      return { act: 'smirk', targetSeat: frame.lookAtSeat };
    case 'nod':
      return { act: 'nod', targetSeat: frame.lookAtSeat };
    case 'shake':
      return { act: 'shake_head', targetSeat: frame.lookAtSeat };
    case 'shrug':
      return { act: 'shrug', targetSeat: frame.lookAtSeat };
    default:
      return frame.lookAtSeat !== null
        ? { act: 'look_seat', targetSeat: frame.lookAtSeat }
        : { act: 'avert_gaze', targetSeat: null };
  }
}

/** True when every emoji a bot can send is one a player could send. Checked by the tests. */
export function botEmojisAreQuickEmojis(): boolean {
  const allowed = QUICK_EMOJIS as readonly string[];
  return Object.values(BOT_EMOTES).every((e) => e.emoji.every((x) => allowed.includes(x)));
}
