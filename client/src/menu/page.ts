import { V2 } from '../stage/game/index.ts';

/** The tab's name, in the player's language. (Its picture is in index.html; the old look names its own tab.) */
export function nameTab(lang: string): void {
  if (V2) document.title = lang === 'en' ? 'Who Stays Tonight' : '下班别走';
}
