import React, { useEffect, useState } from 'react';
import type { Lang } from '../../../shared/constants.ts';
import '../stage/hud/tokens.css';
import '../stage/hud/hud.css';
import './menu.css';
import { Main, Side, useInput, useKeys, type Say } from './kit.tsx';
import { LostPicture, useLostPicture } from './LostPicture.tsx';
import { plain } from './trouble.ts';

export interface EnteringProps {
  lang: Lang;
  connection: 'connected' | 'reconnecting' | 'offline';
  attempt: number;
  attempts: number;
  /** what the table answered, if it did not let the player in; the page forgets it after a few seconds */
  error: string | null;
  onRetry(): void;
  onLeave(): void;
}

/** quicker than this nothing is said (ms); from the second on there is a way back */
const QUICK = 500;
const LONG = 3500;

/**
 * On the way to a table: from the moment the player goes to it until it answers for the first time. Mostly nobody sees
 * this. It is there for a slow line, a table that is gone, and no line at all.
 */
const Entering: React.FC<EnteringProps> = ({ lang, connection, attempt, attempts, error, onRetry, onLeave }) => {
  const t: Say = (zh, en) => (lang === 'en' ? en : zh);
  const input = useInput();
  const picture = useLostPicture();
  const [waited, setWaited] = useState(0);
  useEffect(() => {
    // (the page's first picture is the menus')
    document.getElementById('first')?.remove();
    const timers = [QUICK, LONG].map((ms) => window.setTimeout(() => setWaited(ms), ms));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, []);
  const [trouble, setTrouble] = useState('');
  useEffect(() => {
    if (error) setTrouble(plain(error, t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);

  const off = connection === 'offline';
  const canLeave = off || trouble !== '' || waited >= LONG;
  const retry = (): void => {
    setTrouble('');
    onRetry();
  };
  useKeys((_event, code) => {
    if (code === 'Escape' && canLeave) onLeave();
    else if (code === 'Enter' && off) retry();
    else return false;
    return true;
  });
  if (!canLeave && waited < QUICK) return <LostPicture picture={picture} lang={lang} />;

  const words = trouble || (off ? t('这桌连不上。', 'Cannot reach this table.') : connection === 'reconnecting' ? t(`没连上，再试第 ${attempt} 次，最多 ${attempts} 次`, `No answer. Trying again, ${attempt} of ${attempts}`) : t('正在入座', 'Taking your seat'));
  return (
    <div className="xb-ui mn" data-input={input} data-lang={lang} data-screen="entering">
      <LostPicture picture={picture} lang={lang} />
      <div className="mn-dock">
        {canLeave ? (
          <div className="mn-queue xb-panel xb-glass" role="status">
            <footer>
              <p data-bad={off || trouble !== '' || undefined}>{words}</p>
              <Side cap={input === 'keys' ? 'Esc' : undefined} onClick={onLeave}>
                {t('回主菜单', 'Main menu')}
              </Side>
              {off && (
                <Main cap={input === 'keys' ? 'Enter' : null} onClick={retry}>
                  {t('再试一次', 'Try again')}
                </Main>
              )}
            </footer>
          </div>
        ) : (
          <p className="mn-quiet" role="status">
            {words}
          </p>
        )}
      </div>
    </div>
  );
};

export default Entering;
