import React, { useEffect, useRef, useState } from 'react';
import type { Lang } from '../../../shared/constants.ts';
import type { UserProfile } from '../../../shared/protocol.ts';
import { api, type RecentMatchItem } from '../api.ts';
import { gains, ladder, nextStep, rankId } from './career.ts';
import { Back, pushList, useKeys, type Say } from './kit.tsx';
import { MODES } from './modes.ts';

interface RecordProps {
  user: UserProfile;
  t: Say;
  lang: Lang;
  input: 'keys' | 'touch';
  paused: boolean;
  onBack(): void;
}

/** the lines on the card: as many as the server keeps for it */
const LINES = 15;

const two = (n: number): string => String(n).padStart(2, '0');
const when = (time: number): string => {
  const d = new Date(time);
  return `${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
};

/** The attendance record: the player's time card on the glass. Left who they have become, right the last punches. */
export const Record: React.FC<RecordProps> = ({ user, t, lang, input, paused, onBack }) => {
  const list = useRef<HTMLTableSectionElement>(null);
  const [again, setAgain] = useState(0);
  const [got, setGot] = useState<RecentMatchItem[] | 'coming' | 'failed'>('coming');
  useEffect(() => {
    let left = false;
    setGot('coming');
    api.getRecentMatches().then(
      (answer) => !left && setGot(answer.matches),
      () => !left && setGot('failed'),
    );
    return () => {
      left = true;
    };
  }, [again]);
  useKeys((_event, code) => {
    if (code === 'Escape') {
      onBack();
      return true;
    }
    return pushList(list.current, code);
  }, !paused);

  const { gamesPlayed, wins, rankPoints } = user;
  const stayed = Math.max(0, gamesPlayed - wins);
  const next = nextStep(rankPoints, lang);
  const now = rankId(rankPoints);
  const steps = ladder(lang);
  const at = steps.findIndex((step) => step.id === now);
  const punches = typeof got === 'string' ? [] : got.slice(0, LINES);
  const note =
    got === 'coming'
      ? t('正在翻考勤', 'Looking it up')
      : got === 'failed'
        ? t('考勤机没反应。', 'The time clock does not answer.')
        : punches.length
          ? ''
          : t('还没打过卡，玩一局就有了。', 'No punches yet. Play a round and it shows up here.');
  return (
    <div className="mn-room mn-record">
      <Back t={t} input={input} onBack={onBack} />
      <section className="mn-paper mn-timecard" aria-label={t('考勤记录', 'Time sheet')}>
        <header>
          <h2>{t('考勤记录', 'Time sheet')}</h2>
          <strong>{user.username}</strong>
        </header>
        <div className="mn-timecard__me">
          <dl>
            <div>
              <dt>{t('出勤', 'Nights')}</dt>
              <dd>{gamesPlayed}</dd>
            </div>
            <div>
              <dt>{t('准点下班', 'Left on time')}</dt>
              <dd>{wins}</dd>
            </div>
            <div>
              <dt>{t('留下加班', 'Stayed')}</dt>
              <dd data-red={stayed > 0 || undefined}>{stayed}</dd>
            </div>
            <div>
              <dt>{t('准点率', 'On time')}</dt>
              <dd>{gamesPlayed ? `${Math.round((wins / gamesPlayed) * 100)}%` : t('无', 'None')}</dd>
            </div>
          </dl>
          <h3>
            {t('职级', 'Rank')}
            <span>{t(`${rankPoints} 分`, `${rankPoints} points`)}</span>
          </h3>
          <ol className="mn-ladder">
            {steps.map((step, i) => (
              <li key={step.id} data-now={i === at || undefined} data-done={i > at || undefined}>
                <b>{step.name}</b>
                <span>{i === at ? step.truth : i === at - 1 && next ? t(`还差 ${next.left} 分`, `${next.left} to go`) : step.from ? t(`${step.from} 分起`, `from ${step.from}`) : ''}</span>
              </li>
            ))}
          </ol>
          <p>{t(`右边是最近 ${LINES} 局`, `On the right: the last ${LINES} nights`)}</p>
        </div>
        <div className="mn-timecard__log">
          <table>
            <thead>
              <tr>
                <th>{t('时间', 'Time')}</th>
                <th>{t('玩法', 'Mode')}</th>
                <th>{t('和谁', 'With')}</th>
                <th>{t('结果', 'Result')}</th>
                <th>{t('积分', 'Points')}</th>
                <th>{t('加班费', 'Pay')}</th>
              </tr>
            </thead>
            <tbody ref={list} tabIndex={-1}>
              {note && (
                <tr data-note role={got === 'failed' ? 'alert' : undefined}>
                  <td>
                    {note}
                    {got === 'failed' && (
                      <button type="button" className="mn-word" onClick={() => setAgain(again + 1)}>
                        <b>{t('再试一次', 'Try again')}</b>
                      </button>
                    )}
                  </td>
                </tr>
              )}
              {punches.map((match) => {
                const { points, pay } = gains(match);
                return (
                  <tr key={match.id}>
                    <td>{when(match.playedAt)}</td>
                    <td>{MODES.find((mode) => mode.id === match.gameMode)?.name[lang]}</td>
                    <td>{match.mode === 'online' ? t('真人', 'People') : 'AI'}</td>
                    <td>
                      <em data-red={!match.won || undefined}>{match.won ? t('准点', 'On time') : t('加班', 'Stayed')}</em>
                    </td>
                    <td>{points === null ? t('不计', 'None') : points > 0 ? `+${points}` : `−${-points}`}</td>
                    <td>+{pay}</td>
                  </tr>
                );
              })}
              {/* (the lines that are not punched yet) */}
              {Array.from({ length: Math.max(0, LINES - punches.length - (note ? 1 : 0)) }, (_, i) => (
                <tr key={i} data-blank aria-hidden="true" />
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
