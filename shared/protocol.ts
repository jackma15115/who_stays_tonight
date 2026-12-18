import type { AiDifficulty, CardType, GameMode, Lang, TargetCardType, WorkAppId } from './constants.ts';

export type { AiDifficulty, CardType, GameMode, Lang, TargetCardType, WorkAppId };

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
}

export interface RevealInfo {
  accuserSeat: number;
  targetSeat: number;
  cards: CardType[];
  wasLie: boolean;
  specialTrigger?: 'DEVIL' | 'MASTER' | 'CHAOS';
  punishedSeats: number[];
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
}

export type MatchClientMsg =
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
  | { t: 'play_cards'; cardIndices: number[]; actionId?: string }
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
  | { t: 'ping'; ts: number };

export type RoomServerMsg =
  | {
      t: 'state';
      state: PublicGameState;
      mySeat: number;
      myHand: CardType[];
      myDice: number[];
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
  | { t: 'error'; msg: string };
