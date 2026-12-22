import { WORK_APPS, type WorkAppId } from '../../../../shared/constants.ts';

/** The seven apps on the phone, in the order of their keys (1 to 7). The ids are the wire's; they do not change. */
export const APPS: readonly WorkAppId[] = WORK_APPS;

/**
 * What each app is called on the phone. The one table of names: swap them here.
 * (The parody names of docs/redesign/step1-personas-and-apps.md.)
 */
export const APP_NAMES: Record<WorkAppId, { zh: string; en: string }> = {
  slack: { zh: 'Snack', en: 'Snack' },
  teams: { zh: 'Tears', en: 'Tears' },
  gchat: { zh: 'Goggle Chat', en: 'Goggle Chat' },
  lark: { zh: '飞鼠', en: 'Lurk' },
  gmail: { zh: 'Gmeh 邮箱', en: 'Gmeh' },
  whatsapp: { zh: 'WhatsNap', en: 'WhatsNap' },
  wechat: { zh: '危信', en: 'WeCheat' },
};

/** The icons: client/src/art/apps/<id>.svg. */
const ICON_URLS: Record<WorkAppId, string> = {
  slack: new URL('../../art/apps/slack.svg', import.meta.url).href,
  teams: new URL('../../art/apps/teams.svg', import.meta.url).href,
  gchat: new URL('../../art/apps/gchat.svg', import.meta.url).href,
  lark: new URL('../../art/apps/lark.svg', import.meta.url).href,
  gmail: new URL('../../art/apps/gmail.svg', import.meta.url).href,
  whatsapp: new URL('../../art/apps/whatsapp.svg', import.meta.url).href,
  wechat: new URL('../../art/apps/wechat.svg', import.meta.url).href,
};

let icons: Record<WorkAppId, HTMLImageElement> | null = null;
const waiting = new Set<() => void>();

/** The icons as pictures to draw. They load once; `onLoad` is called for each that arrives after this call. */
export function appIcons(onLoad?: () => void): Record<WorkAppId, HTMLImageElement> {
  if (!icons) {
    icons = {} as Record<WorkAppId, HTMLImageElement>;
    for (const id of APPS) {
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => waiting.forEach((listener) => listener());
      image.src = ICON_URLS[id];
      icons[id] = image;
    }
  }
  if (onLoad && APPS.some((id) => !icons![id].complete)) waiting.add(onLoad);
  return icons;
}

/** Stop telling `onLoad` (a screen that is gone). */
export function forgetIcons(onLoad: () => void): void {
  waiting.delete(onLoad);
}
