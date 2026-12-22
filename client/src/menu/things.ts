/**
 * The handbook's pictures: the real cards, phone, cup, dice and cans, made by captures/wip/menu/things.mjs. Make them
 * again when a card's drawing or one of the models changes. The phone and the plate have words on them.
 */
const at = (name: string): string => new URL(`./things/${name}.webp`, import.meta.url).href;

export const THINGS = {
  hand: { zh: at('hand'), en: at('hand') },
  down: { zh: at('down'), en: at('down') },
  turned: { zh: at('turned'), en: at('turned') },
  phone: { zh: at('phone'), en: at('phone_en') },
  devil: { zh: at('devil'), en: at('devil') },
  phones: { zh: at('phones'), en: at('phones_en') },
  hand3: { zh: at('hand3'), en: at('hand3') },
  master: { zh: at('master'), en: at('master') },
  chaos: { zh: at('chaos'), en: at('chaos') },
  cup: { zh: at('cup'), en: at('cup') },
  bid: { zh: at('bid'), en: at('bid_en') },
  one: { zh: at('one'), en: at('one') },
  cans: { zh: at('cans'), en: at('cans') },
} as const;
export type Thing = keyof typeof THINGS;
