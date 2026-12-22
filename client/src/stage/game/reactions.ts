import type { IconName } from '../hud/icons.ts';

/**
 * The reactions of the match. On the wire each is one character of a fixed set (`QUICK_EMOJIS`, unchanged); at the
 * table each is one of our own icons. Nothing else pictorial is drawn: such characters in what people type are left out.
 */
export const REACTIONS: readonly { wire: string; icon: IconName; zh: string; en: string }[] = [
  { wire: '\u{1F605}', icon: 'sweat', zh: '捏把汗', en: 'Close one' },
  { wire: '\u{1F921}', icon: 'mask', zh: '真会演', en: 'Nice act' },
  { wire: '\u{1F480}', icon: 'skull', zh: '完了', en: 'I’m done' },
  { wire: '\u{1F525}', icon: 'flame', zh: '火大', en: 'Fuming' },
  { wire: '\u{1F440}', icon: 'eyes', zh: '盯着你', en: 'Watching' },
  { wire: '\u{1F4BB}', icon: 'laptop', zh: '加班吧', en: 'Overtime' },
  { wire: '\u{2615}', icon: 'coffee', zh: '续一杯', en: 'Refill' },
  { wire: '\u{1F64F}', icon: 'plead', zh: '放过我', en: 'Spare me' },
];

export const reactionOf = (wire: string): (typeof REACTIONS)[number] | undefined => REACTIONS.find((reaction) => wire.startsWith(reaction.wire));

/** A line as it was typed, without pictures. */
export const plainLine = (text: string): string => text.replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{1F1E6}-\u{1F1FF}\u{200D}\u{FE0F}\u{20E3}]/gu, '').replace(/\s{2,}/g, ' ').trim();
