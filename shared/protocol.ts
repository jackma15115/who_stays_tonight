import type { AiDifficulty, CardType, GameMode, ItemId, Lang, TargetCardType, WorkAppId } from './constants.ts';

export type { AiDifficulty, CardType, GameMode, ItemId, Lang, TargetCardType, WorkAppId };

export type ServerMode = 'ALL_IN_ONE' | 'GAME_MASTER' | 'GAME_UNIT';

export type PoseGesture = 'none' | 'nod' | 'shake' | 'stare' | 'shrug' | 'taunt';

export interface SeatPoseFrame {
  seat: number;
  yaw: number;
  pitch: number;
  lean: number;
  gesture: PoseGesture;
  lookAtSeat: number | null;
  ts: number;
}

/**
 * Small human acts a seat performs between and during moves. Renderer-neutral: the server names
 * the act, who it is aimed at and how long it lasts; each client shows it with what it has.
 * Acts carry no hidden information. `peek_neighbor` in particular is theatre: nobody learns a card.
 * Clients must ignore names they do not know.
 */
export const SEAT_ACTS = [
  'look_cards', // looks down at own hand (in dice mode: lifts own cup a little)
  'sort_cards', // rearranges the cards in hand
  'hover_card', // pulls a card half out, hesitates, pushes it back
  'look_seat', // glances at the target seat
  'stare', // holds a hard look at the target seat
  'avert_gaze', // looks away from the target seat (or from the table)
  'look_pile', // eyes the face-down pile in the middle of the table
  'peek_neighbor', // leans toward the target neighbour's hand, trying to see it
  'look_phone', // glances down at own phone
  'phone_hover', // finger hovers over the unread messages without tapping
  'nod',
  'shake_head',
  'shrug',
  'smirk',
  'fidget', // shifts in the seat, drums fingers, tugs at the collar
  'wipe_brow', // wipes the forehead
  'gulp', // swallows hard
  'sip_drink', // takes a sip, or toys with the character's own prop
  'lean_in', // leans over the table toward the target seat
  'lean_back', // sits back, relaxed
  'tap_table', // taps the table, impatient with the target seat
  'sigh',
  'laugh',
  'slump', // shoulders and head drop
  'celebrate', // small fist pump
] as const;

export type SeatActName = (typeof SEAT_ACTS)[number];

/** The wall clock as read at a moment: seconds since 23:52 at server time `at` (ms). */
export interface NightMark {
  wall: number;
  at: number;
}

export interface SeatActFrame {
  seat: number;
  act: SeatActName;
  /** Seat the act is aimed at, or null. */
  targetSeat: number | null;
  /** How long the act lasts, in ms. */
  durMs: number;
  /** 0..1: 0.3 is barely visible, 1 is impossible to miss. */
  intensity: number;
  ts: number;
}

export interface UserProfile {
  id: string;
  username: string;
  coins: number;
  rankPoints: number;
  region: string;
  wins: number;
  gamesPlayed: number;
  equippedCharId: string;
  equippedOutfitId: string;
  preferredLang: Lang;
  inventory: string[];
  unlockedChars?: string[];
  unlockedOutfits?: string[];
}

export interface AuthResponse {
  token: string;
  user: UserProfile;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  username: string;
  rankPoints: number;
  wins: number;
  region: string;
  equippedCharId: string;
}

export interface FriendItem {
  userId: string;
  username: string;
  rankPoints: number;
  region: string;
  equippedCharId: string;
  status: 'accepted' | 'pending_in' | 'pending_out';
}

export interface RoomInviteItem {
  id: string;
  fromUserId: string;
  fromUsername: string;
  roomId: string;
  roomCode: string;
  gameMode: GameMode;
  expiresAt: number;
}

export interface PublicSeat {
  seat: number;
  userId: string | null;
  name: string;
  bot: boolean;
  difficulty: AiDifficulty;
  charId: string;
  outfitId: string;
  alive: boolean;
  connected: boolean;
  handCount: number;
  checkedApps: WorkAppId[];
  overtimeApp: WorkAppId | null;
  energyDrinks: number; // for Liar's Dice mode (2 = overtime elimination)
}

export interface LastPlayInfo {
  seat: number;
  count: number;
  /** Item mode only: the true card at the time of the play (it can have been changed since). */
  target?: TargetCardType;
}

/** Something that was used, for everybody to see. `n` counts them through the match. */
export interface ItemEvent {
  n: number;
  item: ItemId;
  /** Who used it (more than one only for a break before the deal). */
  seats: number[];
  target: number | null;
  /** change: the new true card */
  card?: TargetCardType;
  /** boss_call: the messages that are read now */
  apps?: WorkAppId[];
  /** tissue: too few would have been left, nobody gets away */
  void?: boolean;
}

/** What everybody at the table sees of the items. Only there in the item mode. */
export interface PublicItems {
  /** By seat: how many, what was used in this round, who sits this round out. */
  counts: number[];
  used: (ItemId | null)[];
  away: boolean[];
  /** 1: play goes round as always, -1: the other way for the rest of the round */
  turnDir: 1 | -1;
  /** How many more messages the loser of this round has to open. */
  urges: number;
  /** The last play cannot be called. */
  stamped: boolean;
  /** Who has handed on the message that is due now: it cannot come back to them. */
  passed: number[];
  event: ItemEvent | null;
}

/** What only its owner is told. Only there in the item mode. */
export interface PrivateItems {
  mine: ItemId[];
  /** The hand seen with a 怪果 in this round. */
  peek: { seat: number; cards: CardType[] } | null;
  /** The secret choice before the deal. */
  onBreak: boolean;
}

export interface RevealInfo {
  accuserSeat: number;
  targetSeat: number;
  cards: CardType[];
  wasLie: boolean;
  specialTrigger?: 'DEVIL' | 'MASTER' | 'CHAOS';
  punishedSeats: number[];
  /** Item mode only: the true card these were laid as. */
  target?: TargetCardType;
}

export interface DiceBid {
  seat: number;
  quantity: number;
  face: number; // 1..6 (1 is wildcard)
}

export interface DiceRevealInfo {
  callerSeat: number;
  bidderSeat: number;
  callType: 'liar' | 'spot_on';
  bid: DiceBid;
  actualCount: number;
  allDice: Record<number, number[]>;
  punishedSeats: number[];
}

export interface PhoneResultInfo {
  seat: number;
  app: WorkAppId;
  hitBomb: boolean;
}

export interface ChatMessage {
  id: string;
  seat: number;
  name: string;
  text?: string;
  emoji?: string;
  /**
   * Set on lines spoken by AI seats: the key of the line in `botLines` (shared/i18n.ts), so a
   * client can show it in its own language. `text` always carries the Chinese line as a fallback.
   */
  key?: string;
  ts: number;
}

export type GamePhase =
  | 'lobby'
  | 'playing'
  | 'reveal'
  | 'choose_target' // Chaos / Master card: pick which coworker checks their phone
  | 'phone_check'
  | 'phone_result'
  | 'dice_reveal'
  | 'item_discard' // Item mode: whoever holds three drops one
  | 'item_break' // Item mode: the secret choice before the deal
  | 'item_shown' // Item mode: a message that was not opened
  | 'ended';

export interface PublicGameState {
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
  /** When this match began, on the server's clock (0: not yet): the clock on the wall is the same for everybody. */
  startedAt?: number;
  /**
   * The wall clock of the match: the furthest that one of its people's pages has reported (`ping.night`), read at server time `at`
   * (ms). Pages run it on from there (client `stage/night.ts`). Null until one has reported.
   */
  night?: NightMark | null;
  pileCount: number;
  lastPlay: LastPlayInfo | null;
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
  seats: PublicSeat[];
  /** Item mode only. */
  items?: PublicItems;
}

export type MatchClientMsg =
  /** I am still here: sent every few seconds while queued; a ticket that has been silent for 20 s is dropped */
  | { t: 'ping' }
  | { t: 'cancel' }
  | { t: 'accept'; proposalId: string }
  | { t: 'decline'; proposalId?: string }
  | { t: 'pick_ai'; difficulty: AiDifficulty };

export type MatchServerMsg =
  | { t: 'queued'; region: string; name: string; gameMode: GameMode }
  | { t: 'status'; waitMs: number; stage: 'local' | 'nearby' | 'any' }
  | { t: 'can_ai' }
  | { t: 'found'; proposalId: string; readyMs: number; players: string[] }
  | { t: 'ready'; accepted: number; total: number }
  | { t: 'requeued' }
  | { t: 'matched'; roomId: string; ticket: string; region: string; unitUrl?: string; wsUrl?: string }
  | { t: 'error'; msg: string };

export interface MatchSettlementEntry {
  userId: string;
  coinsDelta: number;
  rankDelta: number;
  newRankPoints: number;
}

export type RoomClientMsg =
  | { t: 'start_private'; aiDifficulty: AiDifficulty; actionId?: string }
  | { t: 'start_now'; aiDifficulty?: AiDifficulty; actionId?: string }
  | { t: 'ready'; actionId?: string }
  | { t: 'rematch'; actionId?: string }
  | { t: 'play_cards'; cardIndices: number[]; /** item mode: with the 公章 on it */ stamp?: boolean; actionId?: string }
  | { t: 'use_item'; item: ItemId; targetSeat?: number; card?: TargetCardType; cardIndex?: number; actionId?: string }
  | { t: 'drop_item'; index: number; actionId?: string }
  | { t: 'take_break'; on: boolean; actionId?: string }
  | { t: 'call_liar'; actionId?: string }
  | { t: 'pick_target'; targetSeat: number; actionId?: string }
  | { t: 'check_phone'; app: WorkAppId; actionId?: string }
  | { t: 'phone_tap'; app: WorkAppId; actionId?: string }
  | { t: 'dice_bid'; quantity: number; face: number; actionId?: string }
  | { t: 'dice_call'; callType: 'liar' | 'spot_on'; actionId?: string }
  | {
      t: 'pose';
      yaw: number;
      pitch: number;
      lean?: number;
      gesture?: PoseGesture;
      lookAtSeat?: number | null;
    }
  | { t: 'chat'; text: string }
  | { t: 'emoji'; emoji: string }
  | {
      t: 'ping';
      ts: number;
      /** this page's wall clock (seconds since 23:52, under 22080), so that the match's clock is never behind it */
      night?: number;
    };

export type RoomServerMsg =
  | {
      t: 'state';
      state: PublicGameState;
      mySeat: number;
      myHand: CardType[];
      myDice: number[];
      /** Item mode only. */
      myItems?: PrivateItems;
      serverTs?: number;
      ackActionId?: string;
      seq?: number;
    }
  | {
      t: 'pose';
      seat: number;
      yaw: number;
      pitch: number;
      lean: number;
      gesture: PoseGesture;
      lookAtSeat: number | null;
      ts: number;
      /**
       * True when this frame only stands in for an `act` message sent just before it. A client that
       * renders acts should skip such frames; a client that only knows poses shows them as usual.
       */
      fromAct?: boolean;
    }
  | {
      /** A named act by a seat (see SEAT_ACTS). Added after protocol 2; older clients ignore it. */
      t: 'act';
      seat: number;
      act: SeatActName;
      targetSeat: number | null;
      durMs: number;
      intensity: number;
      ts: number;
    }
  | { t: 'chat'; msg: ChatMessage }
  | { t: 'emoji'; seatIndex: number; emoji: string; username: string; ts: number }
  | {
      t: 'match_result';
      winnerSeat: number | null;
      rewardCoins?: number;
      rankDeltaWin?: number;
      rankDeltaLoss?: number;
      settlements?: Record<string, MatchSettlementEntry>;
    }
  | { t: 'pong'; ts: number; serverTs?: number }
  /** An AI seat may say a line under the breath now: its think goes on for at least 1.5 s more (the page picks the line and whether). */
  | { t: 'mutter'; seat: number; ts: number }
  | { t: 'error'; msg: string };
