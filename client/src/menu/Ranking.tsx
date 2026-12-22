import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Lang } from '../../../shared/constants.ts';
import type { LeaderboardEntry, UserProfile } from '../../../shared/protocol.ts';
import { api } from '../api.ts';
import { nextStep, photoOf, rankName } from './career.ts';
import { Back, Choice, Icon, moveFocus, pushList, useKeys, type Say } from './kit.tsx';
import { REGIONS, regionName } from './modes.ts';
import type { MenuView } from './view.ts';

interface RankingProps {
  user: UserProfile;
  view: React.RefObject<MenuView | null>;
  t: Say;
  lang: Lang;
  input: 'keys' | 'touch';
  paused: boolean;
  onClick(): void;
  onBack(): void;
}

interface League {
  entries: LeaderboardEntry[];
  /** the player's own place, also below the last line; null when they are not in this region */
  myRank?: { rank?: number | null } | null;
}

/** how many the server puts on the list */
const SHOWN = 50;

/**
 * The ranking, on the screen that hangs on the wall behind the table: the league of who stays longest goes off, this
 * comes on. The page lays it exactly over the real screen (`MenuView.fit`).
 */
export const Ranking: React.FC<RankingProps> = ({ user, view, t, lang, input, paused, onClick, onBack }) => {
  const screen = useRef<HTMLElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const [scope, setScope] = useState<'global' | 'region'>('global');
  const [region, setRegion] = useState(user.region);
  const [picking, setPicking] = useState(false);
  const [again, setAgain] = useState(0);
  const [got, setGot] = useState<League | 'coming' | 'failed'>('coming');

  // the real screen goes where this one is
  useLayoutEffect(() => {
    const fit = (): void => {
      if (screen.current) view.current?.fit(screen.current.getBoundingClientRect());
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [view]);

  useEffect(() => {
    let left = false;
    setGot('coming');
    // (the API's own type is lost to the type check: it is written over an alias that only the bundler knows)
    (api.getLeaderboard(scope, scope === 'region' ? region : undefined) as Promise<unknown> as Promise<League>).then(
      (answer) => !left && setGot(answer),
      () => !left && setGot('failed'),
    );
    return () => {
      left = true;
    };
  }, [scope, region, again]);
  // the player's own line is in sight
  useEffect(() => {
    list.current?.querySelector('[data-mine]')?.scrollIntoView({ block: 'center' });
  }, [got]);

  const pick = (next: 'global' | 'region'): void => {
    onClick();
    setScope(next);
    setPicking(false);
  };
  useKeys((_event, code) => {
    if (code === 'Escape') {
      if (picking) setPicking(false);
      else onBack();
      return true;
    }
    if (picking && screen.current) return moveFocus(screen.current.querySelector<HTMLElement>('.mn-regions')!, code);
    if (code === 'ArrowLeft' || code === 'ArrowRight') {
      const next = code === 'ArrowLeft' ? 'global' : 'region';
      if (next !== scope) pick(next);
      return true;
    }
    return pushList(list.current, code);
  }, !paused);

  const entries = typeof got === 'string' ? [] : got.entries;
  const best = Math.max(1, ...entries.map((entry) => entry.rankPoints));
  const mine = typeof got === 'string' ? null : got.myRank;
  const next = nextStep(entries.find((entry) => entry.userId === user.id)?.rankPoints ?? user.rankPoints, lang);
  return (
    <div className="mn-room mn-ranking">
      <Back t={t} input={input} onBack={onBack} />
      <section className="mn-tv" ref={screen} aria-label={t('绩效排名', 'Rankings')}>
        <header>
          <h2>{t('绩效排名', 'Rankings')}</h2>
          <Choice
            label={t('看哪里', 'Where')}
            value={scope}
            options={[
              { id: 'global', name: t('全公司', 'Company') },
              { id: 'region', name: regionName(region, lang) },
            ]}
            onPick={(id) => pick(id as 'global' | 'region')}
          />
          <button
            type="button"
            className="mn-word"
            aria-expanded={picking}
            onClick={() => {
              onClick();
              setPicking(!picking);
            }}
          >
            {t('换地区', 'Other region')}
          </button>
          {picking && (
            <div className="mn-regions" role="radiogroup" aria-label={t('地区', 'Region')}>
              {REGIONS.map((other) => (
                <button
                  key={other.id}
                  type="button"
                  role="radio"
                  aria-checked={scope === 'region' && other.id === region}
                  autoFocus={other.id === region}
                  // (with the arrows one goes past regions: Enter or a click takes one)
                  onClick={() => {
                    setRegion(other.id);
                    pick('region');
                  }}
                >
                  {other[lang]}
                </button>
              ))}
            </div>
          )}
        </header>

        {got === 'coming' && <p className="mn-tv__say">{t('正在换台', 'Changing channels')}</p>}
        {got === 'failed' && (
          <div className="mn-tv__say" role="alert">
            <p>{t('大屏没信号。', 'No signal.')}</p>
            <button type="button" className="mn-word" onClick={() => setAgain(again + 1)}>
              <b>{t('再试一次', 'Try again')}</b>
            </button>
          </div>
        )}
        {typeof got !== 'string' && !entries.length && <p className="mn-tv__say">{t('这里还没有人下过班。', 'Nobody here has ever left on time.')}</p>}
        {entries.length > 0 && (
          <ol ref={list} className="mn-league" tabIndex={-1}>
            {entries.map((entry) => {
              const photo = photoOf(entry.equippedCharId);
              return (
                <li key={entry.userId} data-mine={entry.userId === user.id || undefined} data-top={entry.rank <= 3 || undefined}>
                  <b>{entry.rank}</b>
                  {photo ? <img src={photo} alt="" draggable={false} /> : <Icon name="person" />}
                  <strong>{entry.username}</strong>
                  <span className="mn-league__rank">{rankName(entry.rankPoints, lang)}</span>
                  <span className="mn-league__bar">
                    <i style={{ width: `${Math.max(1, (entry.rankPoints / best) * 100)}%` }} />
                  </span>
                  <span className="mn-league__points">{t(`${entry.rankPoints} 分`, `${entry.rankPoints}`)}</span>
                  <span className="mn-league__wins">{t(`准点 ${entry.wins} 次`, `${entry.wins} on time`)}</span>
                </li>
              );
            })}
          </ol>
        )}

        <footer>
          {typeof got === 'string' ? null : mine?.rank ? (
            <p>
              <b>{t(`你排第 ${mine.rank}`, `You are number ${mine.rank}`)}</b>
              {next ? t(`再涨 ${next.left} 分升${next.name}`, `${next.left} points to ${next.name}`) : t('上面没人了', 'Nobody above you in rank')}
            </p>
          ) : (
            <p>
              <b>{t('你不在这个地区', 'You are not in this region')}</b>
            </p>
          )}
          <span>{t(`准点下班涨分，留下加班扣分。只挂前 ${SHOWN} 名。`, `Leaving on time earns points, staying costs them. Top ${SHOWN} only.`)}</span>
        </footer>
      </section>
    </div>
  );
};
