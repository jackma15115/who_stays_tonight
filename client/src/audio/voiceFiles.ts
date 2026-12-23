/** Made by pipeline/voices/record.py. Which words were recorded: the common lines (shared/i18n.ts) or everybody's own (talk/words.json). */
export const RECORDED: 'common' | 'own' = 'own';

/** Who has been recorded in which language, and a mark that changes with the recording. */
export const VOICE_FILES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  zh: {
    lao_zhou: 'd4d5e62338',
    vivian: '15cc518b9c',
    a_jie: 'ad3c0ed2a6',
    wang_jie: 'd02e40769b',
    xiao_tang: 'fd968a4ac9',
    tony: '572748efd7',
    qiang_ge: '1912fbf514',
    keke: 'e70b02542a',
  },
  en: {
    lao_zhou: '2c6fe5a383',
    vivian: 'ce411c8a3a',
    a_jie: '10e48af9c5',
    wang_jie: '5536e08cf1',
    xiao_tang: 'fb15918fe3',
    tony: 'f09955436a',
    qiang_ge: 'a462cf0de4',
    keke: '046be7be62',
  },
};
