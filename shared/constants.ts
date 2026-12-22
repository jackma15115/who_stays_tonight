export const PROTOCOL_VERSION = 2;
export const OUTDATED_MSG = '客户端版本已更新，请刷新页面 / Client updated, please refresh';

export const TABLE_SIZE = 4;
export const HAND_SIZE = 5;
export const CHAOS_HAND_SIZE = 3;
export const MAX_PLAY_CARDS = 3;
export const DICE_COUNT = 5;
export const DICE_MAX_DRINKS = 2;

export const ROUND_INTRO_MS = 3_400;
export const TURN_TIMEOUT_MS = 48_000;
export const CHOOSE_TARGET_TIMEOUT_MS = 15_000;
export const PHONE_CHECK_TIMEOUT_MS = 28_000;
export const REVEAL_DELAY_MS = 4_200;
export const PHONE_SAFE_DELAY_MS = 3_000;
export const PHONE_BOMB_DELAY_MS = 4_300;
export const DICE_REVEAL_DELAY_MS = 7_000;

export const AI_THINK_MIN_MS = 2_500;
export const AI_THINK_MAX_MS = 3_700;
export const AI_CHOOSE_DELAY_MS = 2_800;
export const AI_PHONE_DELAY_MS = 4_400;

/**
 * Once the last living person is out, or every person has left the table, the rest is fast-forwarded: everything the AI
 * seats do on the clock is multiplied by the first (on top of AI_PACE), and what a spectator has to read (the deal, a
 * reveal, a count, a phone) by the second. The pages play their side of it faster by the third (`QUICK_SPEED`), from the
 * deal after the last person's own loss: what lasted as long as the page needs at two thirds still fits. No decision
 * changes with any of them.
 */
export const WITHOUT_PEOPLE_PACE = 1 / 16;
export const WITHOUT_PEOPLE_READING = 1 / 5;
export const QUICK_SPEED = 2 / 3 / WITHOUT_PEOPLE_READING;

/** The queue: a waiting page says it is still there this often, and is dropped after this long without a word. */
export const MATCH_HEARTBEAT_MS = 5_000;
export const MATCH_SILENT_DROP_MS = 20_000;
/** People first: when nobody else has come this long, the table is filled with AI (unless the form says people only). */
export const QUEUE_FILL_MS = 20_000;

export type Lang = 'zh' | 'en';
export type GameMode = 'classic' | 'devil' | 'chaos' | 'dice' | 'items';

export type CardType = 'PRD' | 'DDL' | 'REPORT' | 'JOKER' | 'DEVIL' | 'MASTER' | 'CHAOS';
export type TargetCardType = 'PRD' | 'DDL' | 'REPORT';

export const TARGET_CARDS: TargetCardType[] = ['PRD', 'DDL', 'REPORT'];
export const CHAOS_TARGET_CARDS: TargetCardType[] = ['PRD', 'DDL'];

/**
 * The item mode (`items`, 道具赛): classic play, and everybody holds a few things to use at set moments. The rules are in
 * docs/redesign/item-mode-rules.md. The Go twin is go-server/internal/engine/items.go: same order, same numbers.
 */
export type ItemId = 'fruit' | 'tissue' | 'pot' | 'jammer' | 'stamp' | 'change' | 'shredder' | 'boss_call' | 'chair' | 'urge';
/** When an item can be used: before the deal, on the holder's turn before they act, with a play, or before opening a message. */
export type ItemMoment = 'before_deal' | 'before_play' | 'with_play' | 'before_phone';

/** In the order of the rules. `weight`: the chance in percent that one drawn item is this one. */
export const ITEMS: readonly { id: ItemId; weight: number; moment: ItemMoment }[] = [
  { id: 'fruit', weight: 3, moment: 'before_play' },
  { id: 'tissue', weight: 6, moment: 'before_deal' },
  { id: 'pot', weight: 6, moment: 'before_phone' },
  { id: 'jammer', weight: 10, moment: 'before_phone' },
  { id: 'stamp', weight: 10, moment: 'with_play' },
  { id: 'change', weight: 10, moment: 'before_play' },
  { id: 'shredder', weight: 14, moment: 'before_play' },
  { id: 'boss_call', weight: 14, moment: 'before_play' },
  { id: 'chair', weight: 14, moment: 'before_play' },
  { id: 'urge', weight: 13, moment: 'before_play' },
];
/** Items are handed out as rounds 1, 4, 7, … begin; nobody keeps more than two. */
export const ITEM_ROUNDS = 3;
export const ITEM_HOLD_MAX = 2;
/** Time to drop one of three; time for the secret choice before the deal, longer where there is a new item to read. */
export const ITEM_DISCARD_MS = 15_000;
export const ITEM_BREAK_MS = 6_000;
export const ITEM_BREAK_NEW_MS = 9_000;
/** How long the table is shown that a message was not opened. */
export const ITEM_SHOWN_MS = 2_600;

export type WorkAppId = 'slack' | 'teams' | 'gchat' | 'lark' | 'gmail' | 'whatsapp' | 'wechat';

export const WORK_APPS: readonly WorkAppId[] = [
  'slack', 'teams', 'gchat', 'lark', 'gmail', 'whatsapp', 'wechat',
] as const;

export const WORK_APP_META: Record<WorkAppId, { label: string; color: string; badge: string }> = {
  slack:    { label: 'Slack',       color: '#4A154B', badge: '#' },
  teams:    { label: 'Teams',       color: '#464EB8', badge: 'T' },
  gchat:    { label: 'Google Chat', color: '#00AC47', badge: 'G' },
  lark:     { label: '飞书',         color: '#3370FF', badge: '飞' },
  gmail:    { label: '邮件',         color: '#EA4335', badge: '邮' },
  whatsapp: { label: 'WhatsApp',    color: '#25D366', badge: 'W' },
  wechat:   { label: '微信',         color: '#07C160', badge: '微' },
};

export type AiDifficulty = 0 | 1 | 2 | 3;

export const REWARD_COINS = {
  onlineWin: 200,
  onlinePlay: 40,
  aiWinByDifficulty: [60, 90, 130, 180] as readonly number[],
  aiPlay: 15,
};

export const RANK_DELTA = {
  onlineWin: 32,
  onlineLoss: -20,
  soloWinByDifficulty: [5, 10, 16, 22] as readonly number[],
  soloLoss: -8,
};

/** Whether a mode counts for the ranking. Pay and matches played count in every mode. */
export function isRankedMode(mode: GameMode): boolean {
  return mode !== 'items';
}

export interface RankTierDef {
  id: string;
  minRp: number;
  icon: string;
  color: string;
  name: { zh: string; en: string };
}

export const RANK_TIERS: readonly RankTierDef[] = [
  { id: 'intern',   minRp: 0,    icon: '🥉', color: '#94a3b8', name: { zh: '青铜实习生', en: 'Bronze Intern' } },
  { id: 'junior',   minRp: 1100, icon: '🥈', color: '#38bdf8', name: { zh: '白银专员',   en: 'Silver Associate' } },
  { id: 'senior',   minRp: 1300, icon: '🥇', color: '#22c55e', name: { zh: '黄金主管',   en: 'Gold Supervisor' } },
  { id: 'manager',  minRp: 1550, icon: '💎', color: '#a855f7', name: { zh: '铂金经理',   en: 'Platinum Manager' } },
  { id: 'director', minRp: 1850, icon: '🔥', color: '#f97316', name: { zh: '钻石总监',   en: 'Diamond Director' } },
  { id: 'god',      minRp: 2200, icon: '👑', color: '#f59e0b', name: { zh: '下班之神',   en: 'Clock-Out God' } },
];

export function getRankTier(rp: number): RankTierDef {
  let best = RANK_TIERS[0];
  for (const tier of RANK_TIERS) {
    if (rp >= tier.minRp) best = tier;
  }
  return best;
}

export const QUICK_EMOJIS = ['😅', '🤡', '💀', '🔥', '👀', '💻', '☕', '🙏'] as const;
