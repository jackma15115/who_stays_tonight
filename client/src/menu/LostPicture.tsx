import React, { useEffect, useState } from 'react';
import type { Lang } from '../../../shared/constants.ts';
import { onNoStage, onStage } from '../stage/game/index.ts';
import '../stage/hud/tokens.css';
import '../stage/hud/hud.css';
import './notices.css';

/**
 * How it stands with the picture:
 *   on       it is drawn
 *   lost     the graphics card was taken from the page a moment ago; mostly it comes back by itself
 *   gone     it does not come back, but a page that is loaded again gets one
 *   blocked  the browser keeps 3D from the page for a while (Chrome: two minutes, from the second loss on)
 *   none     this browser has no 3D on this machine
 *   broken   there is 3D, but the stage's own files did not come
 */
export type Picture = 'on' | 'lost' | 'gone' | 'blocked' | 'none' | 'broken';

/** how long it may take to come back before the player is told (ms) */
const PATIENCE = 5000;
/** how long Chrome keeps 3D from a page (ms). Only for the clock that is shown: the page asks, and reloads when it gets it. */
const BLOCK = 120_000;
const ASK_EVERY = 2000;

/** When the card was last taken away, kept in the tab: a page that starts in the dark has to know. */
const KEY = 'ol_dark';
const lostAt = (): number => {
  try {
    return Number(sessionStorage.getItem(KEY)) || 0;
  } catch {
    return 0;
  }
};
const noteLoss = (): void => {
  try {
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    /* no storage: only the clock is off */
  }
};

/** Would a page that starts now get a graphics card? */
function askCard(): 'yes' | 'blocked' | 'none' {
  const canvas = document.createElement('canvas');
  let why = '';
  canvas.addEventListener('webglcontextcreationerror', (event) => {
    why = (event as WebGLContextEvent).statusMessage;
  });
  const context = canvas.getContext('webgl2');
  if (context) {
    context.getExtension('WEBGL_lose_context')?.loseContext();
    return 'yes';
  }
  // (Chrome says so; another browser is judged by what has just happened to the page)
  return /caused context loss/i.test(why) || Date.now() - lostAt() < BLOCK + 15_000 ? 'blocked' : 'none';
}

/** Whether the picture can be drawn. Works wherever the stage runs, or should: menus or match. */
export function useLostPicture(): Picture {
  const [picture, setPicture] = useState<Picture>('on');
  const [card, setCard] = useState<{ isContextLost(): boolean } | null>(null);
  useEffect(() => {
    let leave = (): void => undefined;
    const stop = onStage((run) => {
      leave();
      leave = () => undefined;
      setCard(run?.stage.renderer.getContext() ?? null);
      setPicture('on');
      if (!run) return;
      const canvas = run.stage.renderer.domElement;
      const lost = (): void => {
        noteLoss();
        setPicture('lost');
      };
      const back = (): void => setPicture('on');
      canvas.addEventListener('webglcontextlost', lost);
      canvas.addEventListener('webglcontextrestored', back);
      leave = () => {
        canvas.removeEventListener('webglcontextlost', lost);
        canvas.removeEventListener('webglcontextrestored', back);
      };
    });
    // the page started without a picture, and there will be none
    const never = onNoStage(() => {
      const card = askCard();
      setPicture(card === 'yes' ? 'broken' : card);
    });
    return () => {
      stop();
      never();
      leave();
    };
  }, []);
  useEffect(() => {
    if (picture !== 'lost') return undefined;
    // (a page that was busy loading hears of the return late: the card itself is asked)
    const timer = window.setTimeout(() => {
      if (card && !card.isContextLost()) setPicture('on');
      else setPicture(askCard() === 'yes' ? 'gone' : 'blocked');
    }, PATIENCE);
    return () => window.clearTimeout(timer);
  }, [picture, card]);
  return picture;
}

const PHONE = matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch');
const APPLE = /Mac/.test(navigator.platform);

/**
 * While 3D is kept from the page: how long still (seconds), and the page loads itself again as soon as it gets it. (Its own
 * `location.reload()` does nothing before that; the browser's reload lifts the block at once, which is why it is named.)
 */
function useBlock(on: boolean): number {
  const [left, setLeft] = useState(BLOCK / 1000);
  useEffect(() => {
    if (!on) return undefined;
    const since = lostAt();
    const until = (Date.now() - since < BLOCK ? since : Date.now()) + BLOCK;
    let asked = Date.now();
    const tick = (): void => {
      const now = Date.now();
      setLeft(Math.max(0, Math.ceil((until - now) / 1000)));
      if (now - asked < ASK_EVERY) return;
      asked = now;
      // (not from under somebody's hands)
      const field = document.activeElement;
      if (field instanceof HTMLInputElement && field.value !== '') return;
      if (askCard() === 'yes') location.reload();
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [on]);
  return left;
}

/** Is there a browser round the page, with a menu to reload it from? (Not when it runs as an installed app.) */
const hasMenu = (): boolean => !matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;

/**
 * What is said when there is no picture, over everything else on the page; nothing otherwise. A button only where it helps.
 * `seat`: the player sits in a match, which goes on without them until the page is back.
 *
 *   const picture = useLostPicture();
 *   <LostPicture picture={picture} lang={lang} />
 */
export const LostPicture: React.FC<{ picture: Picture; lang: Lang; seat?: boolean }> = ({ picture, lang, seat = false }) => {
  const t = (zh: string, en: string): string => (lang === 'en' ? en : zh);
  const blocked = picture === 'blocked';
  // (the page went dark under the player, or was dark from the start)
  const [saw, setSaw] = useState(false);
  useEffect(() => {
    if (picture === 'lost') setSaw(true);
  }, [picture]);
  const left = useBlock(blocked);
  // the browser's menu is out of reach in full screen
  const [menu, setMenu] = useState(true);
  useEffect(() => {
    if (!blocked || !PHONE) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else setMenu(hasMenu());
  }, [blocked]);
  if (picture === 'on' || picture === 'lost') return null;

  const keeps = seat ? t('座位给你留着。', 'Your seat is kept.') : t('不会掉东西。', 'Nothing is lost.');
  const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  const reload = picture === 'gone' || picture === 'broken';
  return (
    <div className="xb-ui xb-panel mn-lost" role="alert" data-picture={picture} lang={lang === 'en' ? 'en' : 'zh-CN'}>
      {picture === 'gone' && <p>{t(`停电了，画面没回来。刷新一下就好，${keeps}`, `The power went and the picture did not come back. Reload the page. ${keeps}`)}</p>}
      {picture === 'broken' && <p>{t(`有一部分没加载出来。刷新一下就好，${keeps}`, `Part of the page did not load. Reload it. ${keeps}`)}</p>}
      {picture === 'none' && (
        <>
          <p>{t('这个浏览器画不出画面。', 'This browser cannot draw the picture.')}</p>
          <p className="mn-lost__more">{PHONE ? t('换个浏览器试试，或者换台手机。', 'Try another browser, or another phone.') : t('多半是没开图形加速。到设置里打开，或者换个浏览器。', 'Turn on graphics acceleration in its settings, or use another browser.')}</p>
        </>
      )}
      {blocked && (
        <>
          <p>
            {saw ? t('停电了，画面没回来。', 'The power went and the picture did not come back. ') : t('刚才停过电，画面还没来。', 'The power went a moment ago, and there is no picture yet. ')}
            {PHONE ? (
              menu && t(`从浏览器的菜单里刷新一下，${keeps}`, `Reload the page from the browser's menu. ${keeps}`)
            ) : (
              <>
                {t('按 ', 'Press ')}
                <kbd className="xb-key">{APPLE ? '⌘R' : 'F5'}</kbd>
                {t(` 刷新，${keeps}`, ` to reload. ${keeps}`)}
              </>
            )}
          </p>
          <p className="mn-lost__more" aria-live="off">
            {left > 0
              ? PHONE && !menu
                ? t(`${clock} 后自己刷新，${keeps}`, `The page reloads by itself in ${clock}. ${keeps}`)
                : t(`不动它也行，${clock} 后自己刷新。`, `Or wait: it reloads by itself in ${clock}.`)
              : t('马上就好。', 'Any moment now.')}
          </p>
        </>
      )}
      {reload && (
        <button type="button" onClick={() => location.reload()}>
          {t('刷新', 'Reload')}
        </button>
      )}
    </div>
  );
};
