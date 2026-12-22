/**
 * Which of the new characters stands in for each character of the catalogue (same name where there is one, else the
 * same sex and a like temper), and what they are called.
 */
export const CAST: Record<string, string> = {
  char_m1: 'a_jie', // 阿杰
  char_f1: 'vivian', // 温宁
  char_m2: 'lao_zhou', // 老周
  char_m3: 'tony', // 韩默
  char_m4: 'qiang_ge', // 陆川
  char_f2: 'wang_jie', // 沈曼
  char_f3: 'xiao_tang', // 唐棠
  char_f4: 'keke', // 小夏
};

/** (English: only Coco is given in the personas; the others are the names as they are said) */
export const CAST_NAMES: Record<string, { zh: string; en: string }> = {
  a_jie: { zh: '阿杰', en: 'Ah Jie' },
  vivian: { zh: '薇薇安', en: 'Vivian' },
  lao_zhou: { zh: '老周', en: 'Lao Zhou' },
  tony: { zh: '托尼', en: 'Tony' },
  qiang_ge: { zh: '强哥', en: 'Qiang Ge' },
  wang_jie: { zh: '王姐', en: 'Wang Jie' },
  xiao_tang: { zh: '小唐', en: 'Xiao Tang' },
  keke: { zh: '可可', en: 'Coco' },
};

/** A seat's name as the interface says it: an AI seat has its character's, a person their own, without the marks the match puts on. */
export function seatName(seat: { name: string; bot: boolean; charId: string } | undefined, lang: 'zh' | 'en'): string {
  if (!seat) return '';
  const known = seat.bot ? CAST_NAMES[CAST[seat.charId]] : undefined;
  return known ? known[lang] : seat.name.replace(/^\[AI\]\s*/, '').replace(/\s*\(Lv\.?\s*\d+\)\s*$/, '');
}
