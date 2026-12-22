import React, { useEffect, useRef } from 'react';
import { QUEUE_FILL_MS } from '../../../shared/constants.ts';
import { Choice, Main, moveFocus, Side, useKeys, type Say } from './kit.tsx';
import type { MenuProps } from './Menu.tsx';
import { LEVELS, MODES } from './modes.ts';
import { usePeopleOnly } from './peopleOnly.ts';

/** What the page knows about the search. */
export interface Waiting {
  seconds: number;
  reach: 'local' | 'nearby' | 'any';
  /** nobody has come for a while: the computer may fill the chairs */
  canFill: boolean;
  found: { players: readonly string[]; seconds: number; accepted: number; total: number; mine: boolean } | null;
}

const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** The request is with the others: waiting for three people, then for four signatures. */
export const Queue: React.FC<MenuProps & { waiting: Waiting; t: Say; input: 'keys' | 'touch'; paused: boolean }> = ({ waiting, t, lang, input, mode, level, onLevel, onCancelQueue, onFill, onAccept, onDecline, onClick, paused }) => {
  const box = useRef<HTMLDivElement>(null);
  const { found } = waiting;
  const signable = found !== null && !found.mine;
  // people first; when nobody else has come in time, colleagues fill the table (said on the plate, then done)
  const only = usePeopleOnly();
  const filling = !only && !found && waiting.seconds * 1000 >= QUEUE_FILL_MS;
  const asked = useRef(false);
  useEffect(() => {
    if (!filling) {
      asked.current = false;
      return;
    }
    if (asked.current) return;
    asked.current = true;
    const timer = window.setTimeout(onFill, 1400);
    return () => window.clearTimeout(timer);
  }, [filling]);
  useKeys((event, code) => {
    if (code === 'Escape') {
      if (found) onDecline();
      else onCancelQueue();
      return true;
    }
    if (code === 'Enter') {
      if (!event.repeat && signable) onAccept();
      else if (!event.repeat && !found && waiting.canFill) onFill();
      return true;
    }
    return box.current !== null && moveFocus(box.current, code);
  }, !paused);
  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>): void => {
    if (event.key !== 'Enter' || (event.target as HTMLElement).getAttribute('role') !== 'radio') return;
    event.preventDefault();
    if (!event.repeat && waiting.canFill) onFill();
  };
  const name = MODES.find((item) => item.id === mode)?.name[lang];

  if (found) {
    const late = found.seconds <= 3 && !found.mine;
    return (
      <div className="mn-queue xb-panel xb-glass" ref={box} role="alertdialog" aria-label={t('人齐了，签字就开始', 'Everyone is here. Sign to start.')}>
        <ol className="mn-names">
          {found.players.map((player, i) => (
            <li key={`${player}-${i}`}>{player}</li>
          ))}
        </ol>
        <footer>
          <p>
            <time data-late={late || undefined}>{found.seconds}</time>
            {t(`${found.accepted}/${found.total} 人已签`, `${found.accepted} of ${found.total} signed`)}
          </p>
          <Side cap={input === 'keys' ? 'Esc' : undefined} onClick={onDecline}>
            {t('不签', 'Decline')}
          </Side>
          {!found.mine && <Main onClick={onAccept}>{t('签字开始', 'Sign and start')}</Main>}
        </footer>
      </div>
    );
  }

  const reach = { local: t('先找附近的人', 'looking for people nearby first'), nearby: t('附近地区也在找', 'nearby regions are looking too'), any: t('全国都在找', 'looking everywhere') }[waiting.reach];
  return (
    <div className="mn-queue xb-panel xb-glass" ref={box} onKeyDown={onKeyDown}>
      <footer>
        <p>
          <time>{clock(waiting.seconds)}</time>
          {filling ? t('没人来，叫了几个同事补位', 'Nobody came. A few colleagues are filling in.') : !waiting.canFill && `${name}${t('，', ', ')}${reach}`}
        </p>
        {/* (what is asked stands on the plate: people are short, may the computer fill in) */}
        {waiting.canFill && !filling && (
          <div className="mn-queue__fill">
            <span className="mn-label">{t('AI 水平', 'Level')}</span>
            <Choice
              label={t('AI 水平', 'AI level')}
              value={level}
              options={LEVELS.map((item) => ({ id: item.id, name: item.name[lang] }))}
              onPick={(id) => {
                onClick();
                onLevel(id);
              }}
            />
          </div>
        )}
        <Side cap={input === 'keys' ? 'Esc' : undefined} onClick={onCancelQueue}>
          {t('撤回', 'Withdraw')}
        </Side>
        {waiting.canFill && !filling && <Main onClick={onFill}>{t('AI 补位', 'Fill with AI')}</Main>}
      </footer>
    </div>
  );
};
