/** Made by pipeline/voices/record.py. Which words were recorded: the common lines (shared/i18n.ts) or everybody's own (talk/words.json). */
export const RECORDED: 'common' | 'own' = 'own';

/** Who has been recorded in which language, and a mark that changes with the recording. */
export const VOICE_FILES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  zh: {
    lao_zhou: 'e23e6ef43e',
    vivian: 'cb7e60ea84',
    a_jie: '1f32b5f413',
    wang_jie: '0b87403a26',
    xiao_tang: '496410d58b',
    tony: 'b3df3f3182',
    qiang_ge: 'cb6f7820ef',
    keke: '44dcc5728e',
  },
  en: {
    lao_zhou: '146077b48f',
    vivian: '19fb18db80',
    a_jie: 'd7572bcb8c',
    wang_jie: '2dc30bd0e1',
    xiao_tang: '06389f4f83',
    tony: '0330f29ae4',
    qiang_ge: '313fafa7d9',
    keke: 'fc7f15875b',
  },
};
