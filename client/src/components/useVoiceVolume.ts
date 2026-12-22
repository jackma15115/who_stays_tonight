import { useCallback, useState } from 'react';
import { voices, VOICE_STEPS } from '../audio/voices.ts';
import type { IconName } from '../stage/hud/icons.ts';

const NAMES = [
  ['关', 'Off'],
  ['低', 'Low'],
  ['中', 'Mid'],
  ['高', 'High'],
] as const;
const ICONS: readonly IconName[] = ['voice0', 'voice1', 'voice2', 'voice3'];

/** How loud the AI players speak, as the two settings panels show it; `next` goes one step up, and from the top to silence. */
export function useVoiceVolume(t: (zh: string, en: string) => string): { name: string; icon: IconName; next(): void } {
  const [step, setStep] = useState(voices.volume);
  const next = useCallback(() => {
    voices.volume = (voices.volume + 1) % VOICE_STEPS;
    setStep(voices.volume);
    voices.sample();
  }, []);
  const [zh, en] = NAMES[step];
  return { name: t(zh, en), icon: ICONS[step], next };
}
