/** Made by pipeline/voices/record.py. Which words were recorded: the common lines (shared/i18n.ts) or everybody's own (talk/words.json). */
export const RECORDED: 'common' | 'own' = 'own';

/** Who has been recorded in which language, and a mark that changes with the recording. */
export const VOICE_FILES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  zh: {
    lao_zhou: '16d1f19589',
    vivian: '5ad400d4e6',
    a_jie: '538b575be3',
    wang_jie: 'd02e40769b',
    xiao_tang: '2e58c55b0b',
    tony: '572748efd7',
    qiang_ge: '26772ce9fe',
    keke: '2b2451b568',
  },
  en: {
    lao_zhou: 'ce148a7ce5',
    vivian: '884a1f1dbc',
    a_jie: '30129b7c1e',
    wang_jie: '5536e08cf1',
    xiao_tang: 'fb15918fe3',
    tony: 'f09955436a',
    qiang_ge: 'a462cf0de4',
    keke: '046be7be62',
  },
};
