/** Made by pipeline/voices/record.py. Which words were recorded: the common lines (shared/i18n.ts) or everybody's own (talk/words.json). */
export const RECORDED: 'common' | 'own' = 'own';

/** Who has been recorded in which language, and a mark that changes with the recording. */
export const VOICE_FILES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  zh: {
    lao_zhou: '5d3524e5d9',
    vivian: 'eeae0dc2c3',
    a_jie: '25f7701939',
    wang_jie: '41c0118a60',
    xiao_tang: 'fd968a4ac9',
    tony: '572748efd7',
    qiang_ge: '4fb75976f7',
    keke: '9926a70191',
  },
  en: {
    lao_zhou: '2c6fe5a383',
    vivian: 'd25edb9a36',
    a_jie: 'b8cd6d4ea0',
    wang_jie: 'bec206ae2e',
    xiao_tang: 'fb15918fe3',
    tony: 'f09955436a',
    qiang_ge: '5d354f0526',
    keke: '299feef3d4',
  },
};
