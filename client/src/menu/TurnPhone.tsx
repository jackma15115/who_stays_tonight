import React, { useEffect, useRef, useState } from 'react';
import type { Lang } from '../../../shared/constants.ts';
import '../stage/hud/tokens.css';
import '../stage/hud/hud.css';
import './notices.css';

/** Can the page turn the screen itself? (Android in full screen; an iPhone cannot.) */
const canTurn = (): boolean => {
  const turn = window.screen.orientation as (ScreenOrientation & { lock?: unknown }) | undefined;
  return document.fullscreenEnabled === true && typeof turn?.lock === 'function';
};

/** The four at the table: heads and shoulders in a row. The outer two are there once the phone lies on its side. */
const PEOPLE = [29, 56, 84, 111];

/**
 * Over everything while the screen stands upright: four people do not fit. On a computer the same happens with a
 * narrow window, where nothing has to be turned. `onTurn`: full screen, lying on its side, as far as the browser lets us.
 */
const TurnPhone: React.FC<{ lang: Lang; onTurn(): void }> = ({ lang, onTurn }) => {
  const t = (zh: string, en: string): string => (lang === 'en' ? en : zh);
  const phone = matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch');
  const [asked, setAsked] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const before = document.activeElement;
    (button.current ?? (before instanceof HTMLElement ? { focus: () => before.blur() } : null))?.focus();
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, []);
  return (
    <div className="xb-ui mn-turn" role="dialog" aria-modal="true" aria-labelledby="mn-turn-what" data-phone={phone || undefined} lang={lang === 'en' ? 'en' : 'zh-CN'}>
      <div className="mn-turn__what">
        <svg viewBox="0 0 140 140" width="140" height="140" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          {PEOPLE.map((x, i) => (
            <g key={x} className={i === 0 || i === 3 ? 'mn-turn__out' : undefined}>
              <circle cx={x} cy="62" r="6.5" />
              <path d={`M${x - 10} 86v-3a8 8 0 0 1 8-8h4a8 8 0 0 1 8 8v3`} />
            </g>
          ))}
          <g className="mn-turn__phone">
            <rect x="36" y="4" width="68" height="132" rx="7" />
            <path d="M63 10h14" />
          </g>
        </svg>
        <h2 id="mn-turn-what">{phone ? t('把手机横过来', 'Turn your phone') : t('把窗口拉宽', 'Make the window wider')}</h2>
        <p>{phone ? t('四个人，竖着坐不下。', 'Four people do not fit upright.') : t('四个人，这么窄坐不下。', 'Four people do not fit in here.')}</p>
        {phone && canTurn() && !asked && (
          // (`fullscreen-toggle-btn`: the page asks for full screen at the first click anywhere, except on these)
          <button
            ref={button}
            type="button"
            className="fullscreen-toggle-btn"
            onClick={() => {
              onTurn();
              setAsked(true);
            }}
          >
            {t('替我横过来', 'Turn it for me')}
          </button>
        )}
        {phone && (asked || !canTurn()) && <p className="mn-turn__hint">{t('横过来没反应，就把手机的方向锁定关掉。', 'Nothing happens? Switch off the rotation lock.')}</p>}
      </div>
    </div>
  );
};

export default TurnPhone;
