import type { AiDifficulty, GameMode } from '../../../shared/constants.ts';
import type { MenuIcon } from './icons.ts';

type Both = { zh: string; en: string };

/**
 * The ways to play, each with the one thing that sets it apart; `short` where they share a phone's width. Names are the
 * game's own. The form, the contacts, the record and the handbook go by this list: a mode that is not in it is offered
 * nowhere. Five is what there is room for, with an English name no wider than "Classic Bluff".
 */
export const MODES: readonly { id: GameMode; icon: MenuIcon; name: Both; short: Both; line: Both }[] = [
  { id: 'classic', icon: 'classic', name: { zh: '经典牌局', en: 'Classic Bluff' }, short: { zh: '经典', en: 'Classic' }, line: { zh: '扣着出 1 到 3 张，真假自己知道。下家不信就掀。', en: 'Play 1 to 3 face down, true or not. The next one may call it.' } },
  { id: 'devil', icon: 'devil', name: { zh: '单张急件', en: 'Trap Card' }, short: { zh: '急件', en: 'Trap' }, line: { zh: '混着一张急件，掀到它，别人全倒霉。', en: 'One card is a trap. Turn it over and everyone else pays.' } },
  { id: 'chaos', icon: 'chaos', name: { zh: '短局乱斗', en: 'Quick Brawl' }, short: { zh: '乱斗', en: 'Brawl' }, line: { zh: '一次只出一张，还能点名拉人下水。', en: 'Fewer cards, one at a time, and two that name who suffers.' } },
  { id: 'dice', icon: 'dice', name: { zh: '吹牛骰子', en: 'Bluff Dice' }, short: { zh: '骰子', en: 'Dice' }, line: { zh: '不打牌，摇骰子往上叫，错两次出局。', en: 'No cards. Shake, bid higher, be wrong twice and you are out.' } },
  { id: 'items', icon: 'perks', name: { zh: '道具赛', en: 'Office Perks' }, short: { zh: '道具', en: 'Perks' }, line: { zh: '经典打法，手里还捏着几样东西，看准时机再用。', en: 'Classic, plus a few things you hold back for the right moment.' } },
];

export const LEVELS: readonly { id: AiDifficulty; name: { zh: string; en: string }; line: { zh: string; en: string } }[] = [
  { id: 0, name: { zh: '实习生', en: 'Intern' }, line: { zh: '撒谎会脸红', en: 'Blushes when lying' } },
  { id: 1, name: { zh: '老员工', en: 'Old-Timer' }, line: { zh: '真假掺着来', en: 'Mixes truth and lies' } },
  { id: 2, name: { zh: '老油条', en: 'Old Hand' }, line: { zh: '爱给人下套', en: 'Sets traps' } },
  { id: 3, name: { zh: '老狐狸', en: 'Old Fox' }, line: { zh: '每张牌都记着', en: 'Remembers every card' } },
];

/** The regions a player can be connected to. (The page's own list has the codes in the names.) */
export const REGIONS: readonly { id: string; zh: string; en: string }[] = [
  { id: 'AS-SE', zh: '东南亚', en: 'Southeast Asia' },
  { id: 'AS-E', zh: '东亚', en: 'East Asia' },
  { id: 'AS-S', zh: '南亚', en: 'South Asia' },
  { id: 'OC', zh: '大洋洲', en: 'Oceania' },
  { id: 'NA-E', zh: '北美东部', en: 'US East' },
  { id: 'NA-W', zh: '北美西部', en: 'US West' },
  { id: 'EU-W', zh: '西欧', en: 'West Europe' },
  { id: 'EU-E', zh: '东欧', en: 'East Europe' },
  { id: 'SA', zh: '南美', en: 'South America' },
  { id: 'ME', zh: '中东', en: 'Middle East' },
  { id: 'AF', zh: '非洲', en: 'Africa' },
];
export const regionName = (id: string, lang: 'zh' | 'en'): string => REGIONS.find((region) => region.id === id)?.[lang] ?? id;
