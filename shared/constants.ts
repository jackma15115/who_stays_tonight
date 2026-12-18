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
export const DICE_REVEAL_DELAY_MS = 3_800;

export const AI_THINK_MIN_MS = 2_500;
export const AI_THINK_MAX_MS = 3_700;
export const AI_CHOOSE_DELAY_MS = 2_800;
export const AI_PHONE_DELAY_MS = 4_400;

export type Lang = 'zh' | 'en';
export type GameMode = 'classic' | 'devil' | 'chaos' | 'dice';

export type CardType = 'PRD' | 'DDL' | 'REPORT' | 'JOKER' | 'DEVIL' | 'MASTER' | 'CHAOS';
export type TargetCardType = 'PRD' | 'DDL' | 'REPORT';

export const TARGET_CARDS: TargetCardType[] = ['PRD', 'DDL', 'REPORT'];
export const CHAOS_TARGET_CARDS: TargetCardType[] = ['PRD', 'DDL'];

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

export interface RankTierDef {
  id: string;
  minRp: number;
  icon: string;
  color: string;
  name: { zh: string; en: string };
}

export const RANK_TIERS: readonly RankTierDef[] = [
  { id: 'intern',   minRp: 0,    icon: '🥉', color: '#94a3b8', name: { zh: '青铜牌客',   en: 'Bronze Player' } },
  { id: 'junior',   minRp: 1100, icon: '🥈', color: '#38bdf8', name: { zh: '白银老手',   en: 'Silver Regular' } },
  { id: 'senior',   minRp: 1300, icon: '🥇', color: '#22c55e', name: { zh: '黄金诈唬师', en: 'Gold Bluffer' } },
  { id: 'manager',  minRp: 1550, icon: '💎', color: '#a855f7', name: { zh: '铂金读心者', en: 'Platinum Reader' } },
  { id: 'director', minRp: 1850, icon: '🔥', color: '#f97316', name: { zh: '钻石控场王', en: 'Diamond Shark' } },
  { id: 'god',      minRp: 2200, icon: '👑', color: '#f59e0b', name: { zh: '暗夜大庄家', en: 'Midnight House' } },
];

export function getRankTier(rp: number): RankTierDef {
  let best = RANK_TIERS[0];
  for (const tier of RANK_TIERS) {
    if (rp >= tier.minRp) best = tier;
  }
  return best;
}

export const QUICK_EMOJIS = ['😅', '🤡', '💀', '🔥', '👀', '💻', '☕', '🙏'] as const;
