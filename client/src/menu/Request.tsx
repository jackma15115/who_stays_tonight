import React, { useEffect, useRef } from 'react';
import { isRankedMode, RANK_DELTA, REWARD_COINS } from '../../../shared/constants.ts';
import { Choice, Icon, Main, moveFocus, Side, useKeys, type Say } from './kit.tsx';
import type { MenuProps } from './Menu.tsx';
import { LEVELS, MODES } from './modes.ts';
import { peopleOnly, usePeopleOnly } from './peopleOnly.ts';
import { plain } from './trouble.ts';

/** Who one plays with: people found online, the computer, or friends in a room of their own. */
export type Company = 'people' | 'computer' | 'friends';

/** The overtime request: what to play and with whom, on one sheet, and the button that hands it in. */
export const Request: React.FC<MenuProps & { t: Say; input: 'keys' | 'touch'; paused: boolean }> = ({ t, lang, input, mode, onMode, level, onLevel, company, onCompany, code, onCode, busy, onQueue, onSolo, onRoom, onJoin, onChoosing, onClick, error, paused }) => {
  const box = useRef<HTMLDivElement>(null);
  const only = usePeopleOnly();
  const joining = company === 'friends' && code.length > 0;
  const go = (): void => {
    if (busy) return;
    if (company === 'people') onQueue();
    else if (company === 'computer') onSolo();
    else if (!joining) onRoom();
    else if (code.length === 6) onJoin();
  };
  const back = (): void => {
    onClick();
    onChoosing(false);
  };

  // the arrows begin at the mode that is chosen
  useEffect(() => {
    if (input === 'keys') box.current?.querySelector<HTMLElement>('.mn-modes [aria-checked="true"]')?.focus({ preventScroll: true });
  }, []);
  useKeys((event, key) => {
    if (key === 'Escape') {
      back();
      return true;
    }
    if (key === 'Enter') {
      if (!event.repeat) go();
      return true;
    }
    return box.current !== null && moveFocus(box.current, key);
  }, !paused);
  /** Enter on a choice hands the sheet in: the choice is made already by going to it. */
  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>): void => {
    const target = event.target as HTMLElement;
    if (event.key === 'Enter' && target.getAttribute('role') === 'radio') {
      event.preventDefault();
      if (!event.repeat) go();
    }
    if (target instanceof HTMLInputElement) {
      if (event.key === 'Enter') {
        event.preventDefault();
        go();
      } else if (event.key === 'Escape') {
        event.stopPropagation();
        target.blur();
        if (code) onCode('');
        else back();
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        if (box.current) moveFocus(box.current, event.key);
      }
    }
  };

  const pay = company === 'computer' ? { win: REWARD_COINS.aiWinByDifficulty[level], play: REWARD_COINS.aiPlay, points: RANK_DELTA.soloWinByDifficulty[level], lost: RANK_DELTA.soloLoss } : { win: REWARD_COINS.onlineWin, play: REWARD_COINS.onlinePlay, points: RANK_DELTA.onlineWin, lost: RANK_DELTA.onlineLoss };
  const chosen = MODES.find((item) => item.id === mode) ?? MODES[0];
  return (
    <div className="mn-request xb-panel xb-glass" ref={box} onKeyDown={onKeyDown}>
      <header>
        <h2>{t('加班申请', 'Overtime request')}</h2>
        <Side cap={input === 'keys' ? 'Esc' : undefined} icon={input === 'touch' ? 'close' : undefined} onClick={back}>
          {t('不加了', 'Never mind')}
        </Side>
      </header>

      <div className="mn-modes" data-many={MODES.length > 4 || undefined} role="radiogroup" aria-label={t('玩法', 'Mode')}>
        {MODES.map((item) => (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={item.id === mode}
            onClick={() => {
              if (item.id === mode) return;
              onClick();
              onMode(item.id);
            }}
          >
            <span className="mn-modes__name">
              <Icon name={item.icon} />
              {item.name[lang]}
            </span>
            <span className="mn-modes__line">{item.line[lang]}</span>
          </button>
        ))}
      </div>
      <div className="mn-request__row">
        <span className="mn-label">{t('和谁', 'With')}</span>
        <Choice
          label={t('和谁', 'With')}
          value={company}
          options={[
            { id: 'people', name: t('真人', 'People'), icon: 'people' },
            { id: 'computer', name: 'AI', icon: 'computer' },
            { id: 'friends', name: t('好友', 'Friends'), icon: 'invite' },
          ]}
          onPick={(id) => {
            onClick();
            onCompany(id as Company);
          }}
        />
        {company === 'people' && (
          <>
            <span className="mn-label">{t('没人来', 'If nobody comes')}</span>
            <Choice
              label={t('没人来的话', 'If nobody comes')}
              value={only ? 'wait' : 'fill'}
              options={[
                { id: 'fill', name: t('AI 补位', 'AI fills in') },
                { id: 'wait', name: t('只等真人', 'People only') },
              ]}
              onPick={(id) => {
                onClick();
                peopleOnly.set(id === 'wait');
              }}
            />
          </>
        )}
        {company === 'computer' && (
          <>
            <span className="mn-label">{t('水平', 'Level')}</span>
            <Choice
              label={t('AI 水平', 'AI level')}
              value={level}
              options={LEVELS.map((item) => ({ id: item.id, name: item.name[lang] }))}
              onPick={(id) => {
                onClick();
                onLevel(id);
              }}
            />
          </>
        )}
        {company === 'friends' && (
          <label className="mn-field mn-field--code">
            <span>{t('有房间号？', 'Have a code?')}</span>
            <input value={code} onChange={(event) => onCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} maxLength={6} autoComplete="off" autoCapitalize="characters" spellCheck={false} enterKeyHint="go" placeholder={t('6 位', '6 characters')} />
          </label>
        )}
      </div>

      <footer>
        <p data-bad={error ? true : undefined} role={error ? 'alert' : undefined}>
          {/* (a phone has no room for four lines: only the chosen mode's is said, here) */}
          {!error && !joining && <span className="mn-request__line">{chosen.line[lang]}</span>}
          {error
            ? plain(error, t)
            : company === 'friends'
              ? joining
                ? t(code.length < 6 ? `房间号还差 ${6 - code.length} 位` : '玩法由开房的人定', code.length < 6 ? `${6 - code.length} more to go` : 'The host has chosen the mode')
                : t('开了房间再叫人，人不够 AI 来凑', 'Open a room, then invite. AI fills the empty chairs.')
              : isRankedMode(mode)
                ? t(`赢了：加班费 +${pay.win}，积分 +${pay.points}。输了：加班费 +${pay.play}，积分 ${pay.lost}。`, `Win: +${pay.win} pay, +${pay.points} points. Lose: +${pay.play} pay, ${pay.lost} points.`)
                : t(`赢了：加班费 +${pay.win}。输了：加班费 +${pay.play}。${chosen.name.zh}不算积分。`, `Win: +${pay.win} pay. Lose: +${pay.play} pay. No points in ${chosen.name.en}.`)}
        </p>
        <Main onClick={go} busy={busy} disabled={joining && code.length < 6}>
          {busy ? t('稍等', 'One moment') : company === 'people' ? t('提交，开始找人', 'Submit, find people') : company === 'computer' ? t('提交，马上开始', 'Submit and start') : joining ? t('进房间', 'Join room') : t('开个房间', 'Open a room')}
        </Main>
      </footer>
    </div>
  );
};
