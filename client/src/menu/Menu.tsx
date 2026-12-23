import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getRankTier, QUEUE_FILL_MS, type AiDifficulty, type GameMode, type Lang } from '../../../shared/constants.ts';
import type { RoomInviteItem, UserProfile } from '../../../shared/protocol.ts';
import '../stage/hud/tokens.css';
import '../stage/hud/hud.css';
import './menu.css';
import './places.css';
import { Contacts } from './Contacts.tsx';
import { Handbook } from './Handbook.tsx';
import { Home } from './Home.tsx';
import { covered, Icon, letGo, query, useInput, useKeys, type Say } from './kit.tsx';
import Prologue from './Prologue.tsx';
import { Ranking } from './Ranking.tsx';
import { Record } from './Record.tsx';
import { Queue, type Waiting } from './Queue.tsx';
import { Request, type Company } from './Request.tsx';
import { SignIn } from './SignIn.tsx';
import { plain } from './trouble.ts';
import { usePeopleOnly } from './peopleOnly.ts';
import { MenuView, type Place } from './view.ts';
import { LockerRoom } from './LockerRoom.tsx';
import { MODES } from './modes.ts';
import { LostPicture, useLostPicture } from './LostPicture.tsx';
import { useQuality } from '../components/useQuality.ts';
import { useVoiceVolume } from '../components/useVoiceVolume.ts';
import { useFirstMatch } from '../components/useFirstMatch.ts';
import { useFlatHand } from '../components/useFlatHand.ts';

/**
 * Everything the menus need of the page. The page keeps the account, the connection and the rules of what may be
 * done; what is here only shows it and passes on what the player does.
 */
export interface MenuProps {
  lang: Lang;
  muted: boolean;
  full: boolean;
  onMute(): void;
  onFull(): void;
  onLang(lang: Lang): void;
  onClick(): void;

  /** null: nobody is signed in; `restoring` while the page still asks who it is */
  user: UserProfile | null;
  restoring: boolean;
  auth: {
    mode: 'login' | 'register';
    username: string;
    password: string;
    region: string;
    detected: string;
    error: string;
    busy: boolean;
    onMode(mode: 'login' | 'register'): void;
    onUsername(value: string): void;
    onPassword(value: string): void;
    onRegion(value: string): void;
    onSubmit(event: React.FormEvent): void;
  };
  onSignOut(): void;

  mode: GameMode;
  onMode(mode: GameMode): void;
  level: AiDifficulty;
  onLevel(level: AiDifficulty): void;
  company: Company;
  onCompany(company: Company): void;
  code: string;
  onCode(code: string): void;
  /** choosing what to play is open (the page's second level) */
  choosing: boolean;
  onChoosing(on: boolean): void;
  busy: boolean;
  error: string;
  onDismissError(): void;
  /** a match that was left early has been settled since: what it paid, said once until it is put away */
  paid?: { coins: number; points: number } | null;
  onPaidSeen?(): void;
  onQueue(): void;
  onSolo(): void;
  onRoom(): void;
  onJoin(): void;

  waiting: Waiting | null;
  onCancelQueue(): void;
  onFill(): void;
  onAccept(): void;
  onDecline(): void;

  invites: readonly RoomInviteItem[];
  requests: number;
  onAcceptInvite(invite: RoomInviteItem): void;
  onDismissInvite(invite: RoomInviteItem): void;

  /** ask a friend in: opens a room for the mode that is chosen */
  onAskFriend(friendId: string, name: string): Promise<void>;
  /** the contacts were looked at: the page counts requests and invitations again */
  onContactsSeen(): void;
  /** the prologue is asked for (the page asks once, after the first sign-in; the handbook whenever the player likes) */
  prologue: boolean;
  onPrologue(): void;
  onPrologueEnd(): void;

  onBuy(itemId: string): Promise<void>;
  onWear(charId: string, outfitId: string): Promise<void>;
}

/** Where the main menu leads: each is a thing in this office. */
type Drawer = 'lockers' | 'ranking' | 'record' | 'contacts' | 'handbook';
type Screen = 'signin' | 'home' | 'request' | 'queue' | Drawer;

const PLACES: Record<Screen, Place> = { signin: 'table', home: 'table', queue: 'table', request: 'form', lockers: 'person', ranking: 'wall', record: 'desk', contacts: 'desk', handbook: 'desk' };

/** The menus: the scene is the title screen, and what is said about it lies on the table before the player. */
export default function Menu(props: MenuProps): React.ReactElement {
  const { lang, user, waiting } = props;
  const t = useCallback<Say>((zh, en) => (lang === 'en' ? en : zh), [lang]);
  const input = useInput();
  const [drawer, setDrawer] = useState<Drawer | null>(null);
  const [settings, setSettings] = useState(false);
  const screen: Screen = !user ? 'signin' : waiting ? 'queue' : props.choosing ? 'request' : drawer ?? 'home';

  // ---- the stage behind it
  const view = useRef<MenuView | null>(null);
  const [room, setRoom] = useState(false);
  const [late, setLate] = useState(false);
  const picture = useLostPicture();
  useEffect(() => {
    const made = new MenuView();
    view.current = made;
    made.onRoom = () => setRoom(true);
    // for checks and pictures
    Object.assign(window, { __menu: made });
    // (a stage that never comes must not keep the prologue waiting; the clock in the dark stays for as long as it takes)
    const timer = window.setTimeout(() => setLate(true), 9000);
    return () => {
      window.clearTimeout(timer);
      made.release();
      view.current = null;
    };
  }, []);
  // The page's first picture, the clock in the dark (index.html), lies on the veil from here on and goes with it: the room
  // shows its own in the same place.
  const veil = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const first = document.getElementById('first');
    if (first) veil.current?.append(first);
  }, []);
  useEffect(() => {
    if (!room) return undefined;
    const timer = window.setTimeout(() => document.getElementById('first')?.remove(), 1000);
    return () => window.clearTimeout(timer);
  }, [room]);
  useEffect(() => {
    view.current?.go(PLACES[screen]);
  }, [screen]);
  // the plate on the table: the title, and while the others are waited for what the wait is about
  // (once nobody has come in time, colleagues are called in: the plate says so with the bar, Queue.tsx)
  const peopleOnly = usePeopleOnly();
  const filling = !!waiting && !waiting.found && !peopleOnly && waiting.seconds * 1000 >= QUEUE_FILL_MS;
  const wait = !waiting ? 'none' : !waiting.found ? (filling ? 'fill' : waiting.canFill ? 'short' : 'search') : waiting.found.mine ? 'signed' : 'sign';
  useEffect(() => {
    if (screen === 'lockers') return;
    const words = {
      none: lang === 'en' ? { big: 'Who Stays Tonight', small: '下班别走' } : { big: '下班别走', small: 'Who Stays Tonight' },
      search: { big: t('审批中', 'Pending'), small: t('正在凑人', 'Finding people') },
      short: { big: t('还差人', 'Short of people'), small: t('让 AI 补上空位？', 'Let the AI fill in?') },
      fill: { big: t('叫同事了', 'Colleagues called'), small: t('没人来，同事来补位', 'Nobody came, colleagues fill in') },
      sign: { big: t('人齐了', 'All here'), small: t('就差你签字', 'Only your signature is missing') },
      signed: { big: t('已签字', 'Signed'), small: t('等其他人', 'Waiting for the others') },
    }[wait];
    view.current?.say(words);
  }, [screen, lang, wait, t]);

  // a phone's keyboard covers the lower part of the page without telling it: what is there goes up with it
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const seen = window.visualViewport;
    if (!seen) return undefined;
    const fit = (): void => {
      const covered = window.innerHeight - seen.height - seen.offsetTop;
      root.current?.style.setProperty('--mn-keyboard', `${covered > 60 && seen.scale < 1.05 ? Math.round(covered) : 0}px`);
    };
    seen.addEventListener('resize', fit);
    seen.addEventListener('scroll', fit);
    fit();
    return () => {
      seen.removeEventListener('resize', fit);
      seen.removeEventListener('scroll', fit);
    };
  }, []);

  // (signed out, or a match found: no drawer is waiting behind it)
  useEffect(() => {
    if (!user || waiting) setDrawer(null);
  }, [user, waiting]);
  const open = (which: Drawer) => () => {
    props.onClick();
    setSettings(false);
    setDrawer(which);
  };
  const back = (): void => {
    props.onClick();
    if (drawer === 'contacts') props.onContactsSeen();
    setDrawer(null);
  };

  // Escape with nothing else to close opens and closes the settings
  useKeys((_event, code) => {
    if (code !== 'Escape' || (!settings && screen !== 'home' && screen !== 'signin')) return false;
    setSettings(!settings);
    props.onClick();
    return true;
  });
  useEffect(() => {
    if (!settings) return undefined;
    const onDown = (event: PointerEvent): void => {
      if (event.target instanceof Element && !event.target.closest('.mn-corner')) setSettings(false);
    };
    window.addEventListener('pointerdown', onDown, { capture: true, passive: true });
    return () => window.removeEventListener('pointerdown', onDown, { capture: true });
  }, [settings]);

  // the prologue plays on the same table; after it the player is at the main menu, wherever they were
  const telling = props.prologue && user !== null && !waiting;
  const [told, setTold] = useState(false);
  useEffect(() => {
    if (!telling) return;
    setDrawer(null);
    setSettings(false);
  }, [telling]);
  useEffect(() => {
    if (!told) return undefined;
    const timer = window.setTimeout(() => setTold(false), 1800);
    return () => window.clearTimeout(timer);
  }, [told]);

  const click = (run: () => void) => () => {
    props.onClick();
    run();
  };

  return (
    <div ref={root} className="xb-ui mn" data-input={input} data-screen={screen} data-lang={lang} data-settings={settings || undefined} data-telling={telling || undefined} data-told={told || undefined} hidden={query.has('nohud')}>
      <div ref={veil} className="mn-veil" data-off={(room && picture === 'on') || undefined} />
      <LostPicture picture={picture} lang={lang} />

      {user && <Status user={user} t={t} />}

      <div className="mn-notices" data-beside={drawer !== null || undefined} aria-live="polite">
        {user && props.error && screen !== 'request' && (
          <button type="button" className="mn-notice xb-glass" data-bad onClick={props.onDismissError}>
            <span>{plain(props.error, t)}</span>
            <Icon name="close" />
          </button>
        )}
        {user && props.paid && (
          <button type="button" className="mn-notice xb-glass" data-paid onClick={props.onPaidSeen}>
            <span>
              {t('上一局结完了：', 'Last match settled: ')}
              <b>{t(`加班费 ${signed(props.paid.coins)}`, `pay ${signed(props.paid.coins)}`)}</b>
              {t('，', ', ')}
              <b>{t(`积分 ${signed(props.paid.points)}`, `points ${signed(props.paid.points)}`)}</b>
            </span>
            <Icon name="close" />
          </button>
        )}
        {user && !waiting?.found && screen !== 'contacts' && props.invites[0] && (
          <Invite invite={props.invites[0]} more={props.invites.length - 1} busy={props.busy} t={t} onAccept={props.onAcceptInvite} onDismiss={props.onDismissInvite} />
        )}
      </div>

      <div className="mn-corner">
        {settings && <Settings {...props} t={t} input={input} />}
        <button type="button" className="mn-tool xb-glass" aria-label={t('设置', 'Settings')} aria-expanded={settings} onClick={(event) => {
            letGo(event);
            props.onClick();
            setSettings(!settings);
          }}>
          <Icon name={settings ? 'close' : 'menu'} />
        </button>
      </div>

      <div className="mn-dock">
        {screen === 'signin' && (props.restoring ? <p className="mn-quiet">{t('正在刷工牌', 'Reading your badge')}</p> : <SignIn auth={props.auth} t={t} lang={lang} input={input} paused={settings} />)}
        {screen === 'home' && (
          <Home
            t={t}
            input={input}
            news={props.requests}
            paused={settings}
            onStart={click(() => props.onChoosing(true))}
            onLockers={open('lockers')}
            onRanking={open('ranking')}
            onRecord={open('record')}
            onFriends={open('contacts')}
            onHandbook={open('handbook')}
          />
        )}
        {screen === 'request' && <Request {...props} t={t} input={input} paused={settings} />}
        {screen === 'queue' && waiting && <Queue {...props} waiting={waiting} t={t} input={input} paused={settings} />}
      </div>
      {screen === 'lockers' && user && <LockerRoom user={user} view={view} t={t} lang={lang} input={input} paused={settings} onBuy={props.onBuy} onWear={props.onWear} onClick={props.onClick} onBack={back} />}
      {screen === 'ranking' && user && <Ranking user={user} view={view} t={t} lang={lang} input={input} paused={settings} onClick={props.onClick} onBack={back} />}
      {screen === 'record' && user && <Record user={user} t={t} lang={lang} input={input} paused={settings} onBack={back} />}
      {screen === 'contacts' && user && (
        <Contacts room={null} mode={props.mode} onMode={props.onMode} onAsk={props.onAskFriend} onJoin={props.onAcceptInvite} t={t} lang={lang} input={input} paused={settings} onClick={props.onClick} onBack={back} />
      )}
      {screen === 'handbook' && <Handbook mode={props.mode} t={t} lang={lang} input={input} paused={settings} onClick={props.onClick} onBack={back} onPrologue={click(props.onPrologue)} />}
      {telling && (
        <Prologue
          view={view}
          ready={room || late}
          t={t}
          lang={lang}
          input={input}
          onEnd={() => {
            setTold(true);
            props.onPrologueEnd();
          }}
        />
      )}
    </div>
  );
}

/** Who the player is, top left, like the match's own line there. */
const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));

const Status: React.FC<{ user: UserProfile; t: Say }> = ({ user, t }) => {
  const tier = getRankTier(user.rankPoints);
  // (overtime pay counts up or down to what it is now, so that a purchase is seen)
  const [pay, setPay] = useState(user.coins);
  useEffect(() => {
    if (pay === user.coins) return undefined;
    const timer = window.setTimeout(() => {
      const left = user.coins - pay;
      setPay(Math.abs(left) < 4 ? user.coins : pay + Math.round(left * 0.22 + Math.sign(left)));
    }, 28);
    return () => window.clearTimeout(timer);
  }, [pay, user.coins]);
  return (
    <div className="mn-status xb-glass">
      <strong>{user.username}</strong>
      <span>{t(tier.name.zh, tier.name.en)}</span>
      <span className="mn-status__points">{t(`${user.rankPoints} 分`, `${user.rankPoints} points`)}</span>
      <span className="mn-status__pay">
        <span className="mn-status__what">{t('加班费', 'Overtime pay')}</span>
        <span className="mn-status__what mn-status__what--short">{t('加班费', 'Pay')}</span> <b>{pay}</b>
      </span>
    </div>
  );
};

const Invite: React.FC<{ invite: RoomInviteItem; more: number; busy: boolean; t: Say; onAccept(invite: RoomInviteItem): void; onDismiss(invite: RoomInviteItem): void }> = ({ invite, more, busy, t, onAccept, onDismiss }) => {
  const mode = MODES.find((other) => other.id === invite.gameMode);
  return (
    <div className="mn-notice xb-glass">
      <span>
        <b>{invite.fromUsername}</b>
        {t(` 叫你加班${mode ? `，${mode.name.zh}` : ''}`, ` wants you for ${mode ? mode.name.en : 'a game'}`)}
        {more > 0 && <em>{t(`还有 ${more} 个`, `${more} more`)}</em>}
      </span>
      <button type="button" className="mn-word" data-strong disabled={busy} onClick={() => onAccept(invite)}>
        {t('去', 'Join')}
      </button>
      <button type="button" className="mn-word" onClick={() => onDismiss(invite)}>
        {t('不去', 'No')}
      </button>
    </div>
  );
};

/**
 * Sound, screen, language and the way out: everything that is not about playing. One row along the upper edge, over
 * the ceiling: a panel there would lie on the face of whoever sits on the right.
 */
const Settings: React.FC<MenuProps & { t: Say; input: 'keys' | 'touch' }> = ({ t, lang, muted, full, onMute, onFull, onLang, onSignOut, user }) => {
  const [sure, setSure] = useState(false);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus({ preventScroll: true }), []);
  const voice = useVoiceVolume(t);
  const picture = useQuality(t);
  const help = useFirstMatch(t);
  const hand = useFlatHand(t);
  const rows = [
    { icon: muted ? 'soundOff' : 'soundOn', name: t('声音', 'Sound'), now: muted ? t('关', 'Off') : t('开', 'On'), run: onMute },
    { icon: voice.icon, name: t('人声', 'Voices'), now: voice.name, run: voice.next },
    { icon: 'picture', name: t('画质', 'Picture'), now: picture.name, run: picture.next },
    { icon: 'tips', name: t('新手提示', 'Tips'), now: help.name, run: help.next },
    { icon: 'handFlat', name: t('平铺手牌', 'Flat hand'), now: hand.name, run: hand.next },
    { icon: full ? 'screenSmall' : 'screenFull', name: full ? t('退出全屏', 'Leave full screen') : t('全屏', 'Full screen'), now: '', run: onFull },
    { icon: 'language', name: '', now: lang === 'en' ? 'English' : '中文', run: () => onLang(lang === 'en' ? 'zh' : 'en') },
  ] as const;
  const onArrows = (event: React.KeyboardEvent<HTMLElement>): void => {
    const way = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!way) return;
    event.preventDefault();
    event.stopPropagation();
    const items = [...event.currentTarget.querySelectorAll('button')];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(at + way + items.length) % items.length]?.focus();
  };
  return (
    <div className="mn-settings xb-glass" role="group" aria-label={t('设置', 'Settings')} onKeyDown={onArrows}>
      {rows.map((row, i) => (
        // (`fullscreen-toggle-btn`: the page asks for full screen at the first click anywhere, except on these)
        <button key={i} ref={i === 0 ? first : undefined} type="button" className="mn-row fullscreen-toggle-btn" aria-label={`${row.name || t('语言', 'Language')} ${row.now}`} onClick={row.run}>
          <Icon name={row.icon} />
          {row.name && <span className="mn-row__name">{row.name}</span>}
          {/* (the other icons change with what is set; this one does not, so its word always stays) */}
          {row.now && <em data-stays={row.icon === 'picture' || row.icon === 'handFlat' || undefined}>{row.now}</em>}
        </button>
      ))}
      {user && (
        <button type="button" className="mn-row mn-row--out" data-sure={sure || undefined} title={t('退出账号', 'Sign out')} onBlur={() => setSure(false)} onClick={() => (sure ? onSignOut() : setSure(true))}>
          <Icon name="leave" />
          {sure ? t('再点一次', 'Press again') : t('下班', 'Clock out')}
        </button>
      )}
    </div>
  );
};

export { covered };
