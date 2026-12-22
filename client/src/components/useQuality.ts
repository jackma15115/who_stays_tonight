import { useCallback, useState } from 'react';
import { quality, type Choice } from '../stage/quality.ts';

const CHOICES: readonly { choice: Choice; name: readonly [string, string] }[] = [
  { choice: null, name: ['自动', 'Auto'] },
  { choice: 0, name: ['高', 'High'] },
  { choice: 1, name: ['中', 'Mid'] },
  { choice: 2, name: ['低', 'Low'] },
];

/** How finely the picture is drawn, as the two settings panels show it; `next` goes on to the next choice. */
export function useQuality(t: (zh: string, en: string) => string): { name: string; next(): void } {
  const [choice, setChoice] = useState(quality.choice);
  const at = CHOICES.findIndex((other) => other.choice === choice);
  const next = useCallback(() => {
    quality.choice = CHOICES[(CHOICES.findIndex((other) => other.choice === quality.choice) + 1) % CHOICES.length].choice;
    setChoice(quality.choice);
  }, []);
  return { name: t(...CHOICES[at].name), next };
}
