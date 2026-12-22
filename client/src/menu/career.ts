import { getRankTier, isRankedMode, RANK_DELTA, RANK_TIERS, REWARD_COINS, type Lang } from '../../../shared/constants.ts';
import type { RecentMatchItem } from '../api.ts';
import { PHOTOS } from './photos.ts';
import { ROSTER } from './wardrobe.ts';

/** What each step of the ladder really is. */
const TRUTH: Record<string, { zh: string; en: string }> = {
  intern: { zh: '试用期背锅位', en: 'Takes the blame on probation' },
  junior: { zh: '全栈牛马专员', en: 'Does everything, thanked for nothing' },
  senior: { zh: '茶水间情报员', en: 'Knows it all from the pantry' },
  manager: { zh: '跨部门甩锅负责人', en: 'Moves blame between departments' },
  director: { zh: 'PPT 赋能副总裁', en: 'Leads by slide deck' },
  god: { zh: '到点就走的大老板', en: 'Leaves on time. Nobody asks' },
};

export interface Step {
  id: string;
  from: number;
  name: string;
  truth: string;
}
/** The ladder, highest first: as it hangs on the wall. */
export const ladder = (lang: Lang): Step[] => RANK_TIERS.map((tier) => ({ id: tier.id, from: tier.minRp, name: tier.name[lang], truth: TRUTH[tier.id]?.[lang] ?? '' })).reverse();
export const rankName = (points: number, lang: Lang): string => getRankTier(points).name[lang];
export const rankId = (points: number): string => getRankTier(points).id;
/** The step after this one and how far it is; null at the top. */
export function nextStep(points: number, lang: Lang): { name: string; left: number } | null {
  const next = RANK_TIERS.find((tier) => tier.minRp > points);
  return next ? { name: next.name[lang], left: next.minRp - points } : null;
}

/**
 * What a match brought. The server keeps the winner's pay and the kind of match; what the player got follows from
 * that and the game's constants (the API's own `rankDelta` is a guess and is not used). `points` is null where the mode
 * does not count for the ranking.
 */
export function gains(match: RecentMatchItem): { points: number | null; pay: number } {
  const { points, pay } = asRanked(match);
  return { points: isRankedMode(match.gameMode ?? 'classic') ? points : null, pay };
}

function asRanked(match: RecentMatchItem): { points: number; pay: number } {
  const online = match.mode === 'online';
  if (!match.won) return online ? { points: RANK_DELTA.onlineLoss, pay: REWARD_COINS.onlinePlay } : { points: RANK_DELTA.soloLoss, pay: REWARD_COINS.aiPlay };
  const pay = match.rewardCoins ?? match.coinsEarned;
  if (online) return { points: RANK_DELTA.onlineWin, pay };
  const level = REWARD_COINS.aiWinByDifficulty.indexOf(pay);
  return { points: RANK_DELTA.soloWinByDifficulty[Math.max(0, level)], pay };
}

/** The badge photo of whoever somebody goes as (older characters: nobody's). */
export function photoOf(charId: string | undefined): string | undefined {
  const person = ROSTER.find((other) => other.charId === charId);
  return person && PHOTOS[person.id];
}
