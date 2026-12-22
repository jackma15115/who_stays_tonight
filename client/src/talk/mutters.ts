import type { Lang } from '@shared/constants.ts';
import { voices } from '../audio/voices.ts';
import WORDS from './words.json';

/**
 * What an AI player says under the breath while it thinks long (`think`) or looks at its phone before opening a message (`phone`):
 * each of the eight in their own words (`words.json`, `mutters`), recorded quieter and a little slower than what they say aloud
 * (`pipeline/voices/record.py`). Nothing in them says anything about the cards or the messages.
 */

export type MutterKind = 'think' | 'phone';

/** `text` for the plate, in the player's language; `clip` names its recording. */
export interface Mutter {
  text: string;
  clip: string;
}

type Wording = [zh: string, en: string];
const MUTTERS = WORDS.mutters as unknown as Record<string, Record<MutterKind, Wording[]>>;

/**
 * What `who` (a character id of the cast, as `voices.who` gives it) mutters on that occasion: always the same list in the same order,
 * so the same roll picks the same line on every page. Empty for anybody without lines of their own.
 */
export function mutterLines(who: string | null, lang: Lang, kind: MutterKind): readonly Mutter[] {
  const all = who ? MUTTERS[who]?.[kind] : undefined;
  return (all ?? []).map(([zh, en], n) => ({ text: lang === 'en' ? en : zh, clip: `mutter_${kind}#${n + 1}` }));
}

/**
 * Speaks it from that seat, quietly: the room does not step back, the mouth moves a little. Only into a silence, never in front of a
 * line that waits (then the plate alone). Without sound, or without the recording, the mouth moves and nothing is heard, as with any
 * line. Whether it was begun.
 */
export function mutterAloud(seat: number, clip: string): boolean {
  return voices.mutter(seat, clip);
}

/** The think or the phone is over: ends that seat's mutter in a short fade if it is still being said. Lines aloud, and lines that wait, are left alone. */
export function mutterEnd(seat: number): boolean {
  return voices.endMutter(seat);
}
