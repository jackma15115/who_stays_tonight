import React, { useEffect, useRef } from 'react';
import type { MenuIcon } from './icons.ts';
import { Icon, letGo, Main, moveFocus, useKeys, type Say } from './kit.tsx';

interface HomeProps {
  t: Say;
  input: 'keys' | 'touch';
  /** friend requests that wait for an answer */
  news: number;
  /** the settings are open: the keys are theirs */
  paused: boolean;
  onStart(): void;
  onLockers(): void;
  onRanking(): void;
  onRecord(): void;
  onFriends(): void;
  onHandbook(): void;
}

/** The main menu: start, and the five drawers of the office. */
export const Home: React.FC<HomeProps> = ({ t, input, news, paused, onStart, onLockers, onRanking, onRecord, onFriends, onHandbook }) => {
  const box = useRef<HTMLDivElement>(null);
  const items: { icon: MenuIcon; name: string; about: string; run(): void; news?: number }[] = [
    { icon: 'hanger', name: t('更衣室', 'Locker room'), about: t('换角色，换衣服', 'Characters and outfits'), run: onLockers },
    { icon: 'ranks', name: t('绩效排名', 'Rankings'), about: t('排行榜', 'Leaderboard'), run: onRanking },
    { icon: 'timecard', name: t('考勤记录', 'Time sheet'), about: t('战绩', 'Your record'), run: onRecord },
    { icon: 'contacts', name: t('通讯录', 'Contacts'), about: t('好友', 'Friends'), run: onFriends, news },
    { icon: 'handbook', name: t('员工手册', 'Handbook'), about: t('规则和序章', 'Rules and prologue'), run: onHandbook },
  ];
  useKeys((event, code) => {
    if (event.repeat) return code === 'Enter';
    const digit = /^Digit([1-5])$/.exec(code);
    if (digit) {
      items[Number(digit[1]) - 1].run();
      return true;
    }
    if (code === 'Enter' || code === 'Space') {
      onStart();
      return true;
    }
    return box.current !== null && moveFocus(box.current, code);
  }, !paused);
  // (back from somewhere: the keys start from the top again)
  useEffect(() => {
    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();
  }, []);

  return (
    <div className="mn-home" ref={box}>
      <Main onClick={onStart} icon={input === 'touch' ? 'cardsUp' : undefined}>
        {t('开始加班', 'Start overtime')}
      </Main>
      <nav className="mn-bar">
        {items.map((item, i) => (
          <button key={item.name} type="button" className="mn-item xb-glass" aria-label={`${item.name}: ${item.about}`} title={item.about} onClick={(event) => {
              letGo(event);
              item.run();
            }}>
            {input === 'keys' ? <kbd className="xb-key">{i + 1}</kbd> : <Icon name={item.icon} />}
            <span>{item.name}</span>
            {item.news ? <i className="mn-count">{item.news}</i> : null}
          </button>
        ))}
      </nav>
    </div>
  );
};
