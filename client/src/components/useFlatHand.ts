import { useSyncExternalStore } from 'react';
import { flatHand } from '../stage/game/flatHand.ts';

/** The flat hand of cards (the phone's way of holding them), as the two settings panels show it. */
export function useFlatHand(t: (zh: string, en: string) => string): { on: boolean; name: string; next(): void } {
  const on = useSyncExternalStore(flatHand.subscribe, flatHand.on);
  return { on, name: on ? t('开', 'On') : t('关', 'Off'), next: flatHand.toggle };
}
