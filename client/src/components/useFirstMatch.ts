import { useSyncExternalStore } from 'react';
import { firstMatch } from '../stage/game/firstMatch.ts';

/** The help in the first match, as the two settings panels show it. */
export function useFirstMatch(t: (zh: string, en: string) => string): { name: string; next(): void } {
  const on = useSyncExternalStore(firstMatch.subscribe, firstMatch.on);
  return { name: on ? t('开', 'On') : t('关', 'Off'), next: firstMatch.toggle };
}
