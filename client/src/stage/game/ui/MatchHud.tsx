import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useSettledPoints } from '../../../components/useSettledPoints.ts';
import { LostPicture, useLostPicture } from '../../../menu/LostPicture.tsx';
import { plain } from '../../../menu/trouble.ts';
import { getRankTier, isRankedMode, type AiDifficulty, type Lang } from '../../../../../shared/constants.ts';
import { I18N } from '../../../../../shared/i18n.ts';
import type { PoseGesture, PublicGameState } from '../../../../../shared/protocol.ts';
import { iconSvg, type IconName } from '../../hud/icons.ts';
import '../../hud/tokens.css';
import '../../hud/hud.css';
import { seatName } from '../names.ts';
import { stageNews } from '../news.ts';
import { plainLine, reactionOf, REACTIONS } from '../reactions.ts';
import './match-hud.css';
import { useQuality } from '../../../components/useQuality.ts';
import { useVoiceVolume } from '../../../components/useVoiceVolume.ts';
import { useFirstMatch } from '../../../components/useFirstMatch.ts';
import { useFlatHand } from '../../../components/useFlatHand.ts';

export interface MatchHudProps {
  lang: Lang;
  state: PublicGameState;
  mySeat: number;
  myRankPoints: number;
  /** the player's own pay for this match; null until it is settled */
  myPay: number | null;
  aiDifficulty: AiDifficulty;
  chat: { id: string; seat: number; name: string; text?: string; emoji?: string }[];
  muted: boolean;
  full: boolean;
  pingMs: number | null;
  connection: 'connected' | 'reconnecting' | 'offline';
  attempt: number;
  attempts: number;
  /** a move or a click is on its way to the server */
  waiting: boolean;
  error: string | null;
  onDismissError(): void;
  onReconnect(): void;
  onSay(text: string): void;
  onReact(wire: string): void;
  onGesture(gesture: PoseGesture): void;
  onPlates(on: boolean): void;
  onStart(difficulty: AiDifficulty): void;
  onRematch(): void;
  onLeave(): void;
  onMute(): void;
  onFull(): void;
  onInvite?: () => void;
}

type Say = { t: (zh: string, en: string) => string };

/** over this (milliseconds) the delay is worth a word */
const SLOW = 350;

const query = new URLSearchParams(location.search);

const Icon: React.FC<{ name: IconName }> = ({ name }) => <span className="v2-i" dangerouslySetInnerHTML={{ __html: iconSvg(name) }} />;

/** Keys or a touch screen, by what was used last (as the stage's own layer does it). */
function useInput(): 'keys' | 'touch' {
  const [input, setInput] = useState<'keys' | 'touch'>(() => (query.has('touch') || matchMedia('(hover: none) and (pointer: coarse)').matches ? 'touch' : 'keys'));
  useEffect(() => {
    if (query.has('touch')) return undefined;
    const onPointer = (event: PointerEvent): void => setInput(event.pointerType === 'mouse' ? 'keys' : 'touch');
    window.addEventListener('pointerdown', onPointer, { capture: true, passive: true });
    return () => window.removeEventListener('pointerdown', onPointer, { capture: true });
  }, []);
  return input;
}

const GESTURES: { id: PoseGesture; icon: IconName; zh: string; en: string }[] = [
  { id: 'nod', icon: 'nod', zh: '点头', en: 'Nod' },
  { id: 'shake', icon: 'shake', zh: '摇头', en: 'Shake head' },
  { id: 'stare', icon: 'stare', zh: '盯着看', en: 'Stare' },
  { id: 'shrug', icon: 'shrug', zh: '摊手', en: 'Shrug' },
];

/**
 * What lies over the match besides the stage's own line, plates and action bar: the corner's panel, talk, trouble with
 * the connection, the waiting room and the paper at the end. Quiet by default: two small buttons.
 */
export default function MatchHud(props: MatchHudProps): React.ReactElement {
  const { lang, state, mySeat, chat } = props;
  const t = (zh: string, en: string): string => (lang === 'en' ? en : zh);
  const input = useInput();
  const news = useSyncExternalStore(stageNews.subscribe, stageNews.get);
  const picture = useLostPicture();
  const [open, setOpen] = useState<'menu' | 'talk' | null>(null);
  const hand = useFlatHand(t);
  // (the dice have no hand to show)
  const cards = state.phase !== 'lobby' && state.phase !== 'ended' && state.gameMode !== 'dice';

  // a panel closes with Escape and with a click beside it
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(null);
    };
    const onDown = (event: PointerEvent): void => {
      if (event.target instanceof Element && !event.target.closest('.v2-ui .xb-panel, .v2-ui .v2-tool')) setOpen(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown, { capture: true, passive: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown, { capture: true });
    };
  }, [open]);

  // T opens the talk panel, as in most games
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.code !== 'KeyT' || event.repeat || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('.modal-backdrop')) return;
      if (event.target instanceof HTMLElement && event.target.matches('input, textarea, select')) return;
      event.preventDefault();
      setOpen('talk');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // unread: what others have said since the panel was last open
  const others = chat.filter((line) => line.seat !== mySeat).length;
  const seen = useRef(others);
  if (open === 'talk' || others < seen.current) seen.current = others;
  const unread = others > seen.current;

  const change = state.winnerSeat === mySeat ? state.rankDeltaWin : state.rankDeltaLoss;
  const points = useSettledPoints(state.phase, props.myRankPoints, change);

  const over = state.phase === 'ended' && news.ended;
  const bad = props.connection === 'connected' && props.pingMs !== null && props.pingMs > SLOW;

  // (on the page itself, beside the stage's own layer: over the plates, under the dialogs)
  return createPortal(
    <>
    {/* (a graphics card that is gone leaves the canvas white: the room is dark instead, and when it does not come back the page
        says so. The match goes on at the server, and a reload leads back to the seat) */}
    {picture !== 'on' && <div className="v2-dark" data-gone={picture !== 'lost' || undefined} />}
    <LostPicture picture={picture} lang={lang} seat={state.phase !== 'lobby' && state.phase !== 'ended'} />
    <div
      lang={lang}
      className="xb-ui v2-ui"
      data-input={input}
      data-reading={news.reading || undefined}
      data-items={state.items ? '' : undefined}
      hidden={query.has('nohud')}
      // (a click must not leave the keyboard focus on a button: Space would press it again instead of raising the cards)
      onMouseDown={(event) => event.target instanceof Element && event.target.closest('button') && event.preventDefault()}
    >
      <div className="v2-corner">
        <div className="v2-corner__row">
          {bad && (
            <span className="v2-slow xb-glass">
              <Icon name="signal" />
              {t(`网络 ${props.pingMs} ms`, `${props.pingMs} ms`)}
            </span>
          )}
          {/* (not while a panel is open: on a phone the panels lie along the top, where it stands) */}
          {input === 'touch' && cards && open === null && (
            <button type="button" className="v2-tool xb-glass" aria-label={t('平铺手牌', 'Flat hand')} aria-pressed={hand.on} onClick={hand.next}>
              <Icon name="handFlat" />
            </button>
          )}
          <button type="button" className="v2-tool xb-glass" aria-label={t('菜单', 'Menu')} aria-expanded={open === 'menu'} onClick={() => setOpen(open === 'menu' ? null : 'menu')}>
            <Icon name={open === 'menu' ? 'close' : 'menu'} />
          </button>
        </div>
        {open === 'menu' && <Menu {...props} t={t} />}
      </div>

      <Notices {...props} t={t} />

      {!over && (
        <div className="v2-talk">
          {open === 'talk' ? <Talk {...props} t={t} onDone={() => setOpen(null)} /> : <Mine chat={chat} mySeat={mySeat} t={t} />}
          <div className="v2-talk__row">
          <button type="button" className="v2-tool xb-glass" aria-label={t('说话', 'Talk')} aria-expanded={open === 'talk'} data-new={unread || undefined} onClick={() => setOpen(open === 'talk' ? null : 'talk')}>
            <Icon name={open === 'talk' ? 'close' : 'chat'} />
            <kbd className="xb-key">T</kbd>
          </button>
          {input === 'touch' && state.phase !== 'lobby' && <People label={t('看大家的情况', 'Everyone')} onPlates={props.onPlates} />}
          </div>
        </div>
      )}

      {state.phase === 'lobby' && <Waiting {...props} t={t} />}
      {over && <Paper {...props} change={change} points={points} t={t} clock={news.clock} side={news.side} placed={news.placed} />}
    </div>
    </>,
    document.body,
  );
}

/** The player's own last line, for a moment, over the button it came from. */
const Mine: React.FC<Pick<MatchHudProps, 'chat' | 'mySeat'> & Say> = ({ chat, mySeat, t }) => {
  const own = chat.filter((line) => line.seat === mySeat);
  const last = own.at(-1);
  const count = own.length;
  const [gone, setGone] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(() => setGone(count), 3500);
    return () => window.clearTimeout(timer);
  }, [count]);
  if (!last || gone === count) return null;
  const reaction = reactionOf(last.emoji ?? last.text ?? '');
  const text = reaction ? t(reaction.zh, reaction.en) : plainLine(last.text ?? '');
  if (!text) return null;
  return <div className={reaction ? 'v2-who__line v2-who__line--icon xb-glass' : 'v2-who__line xb-glass'}>{reaction ? <Icon name={reaction.icon} /> : text}</div>;
};

/** The button that shows everyone's plate while it is held (Tab does it on a keyboard). */
const People: React.FC<{ label: string; onPlates(on: boolean): void }> = ({ label, onPlates }) => {
  const [held, setHeld] = useState(false);
  useEffect(() => () => onPlates(false), [onPlates]);
  const hold = (on: boolean): void => {
    setHeld(on);
    onPlates(on);
  };
  return (
    <button
      type="button"
      className="v2-tool xb-glass"
      aria-label={label}
      data-held={held || undefined}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        hold(true);
      }}
      onPointerUp={() => hold(false)}
      onPointerCancel={() => hold(false)}
      onContextMenu={(event) => event.preventDefault()}
    >
      <Icon name="people" />
    </button>
  );
};

const Menu: React.FC<MatchHudProps & Say> = ({ t, state, mySeat, muted, full, onMute, onFull, onInvite, onLeave }) => {
  const [sure, setSure] = useState(false);
  const [copied, setCopied] = useState(false);
  const voice = useVoiceVolume(t);
  const picture = useQuality(t);
  const help = useFirstMatch(t);
  const hand = useFlatHand(t);
  const { code } = state;
  const ongoing = state.phase !== 'lobby' && state.phase !== 'ended';
  // (out of the match: going costs nothing, the pay comes when it is settled)
  const out = ongoing && state.seats.find((seat) => seat.seat === mySeat)?.alive === false;
  return (
    <div className="xb-panel xb-glass v2-menu">
      <button type="button" className="v2-row" onClick={onMute}>
        <Icon name={muted ? 'soundOff' : 'soundOn'} />
        {t('声音', 'Sound')}
        <em>{muted ? t('关', 'Off') : t('开', 'On')}</em>
      </button>
      <button type="button" className="v2-row" onClick={voice.next}>
        <Icon name={voice.icon} />
        {t('人声', 'Voices')}
        <em>{voice.name}</em>
      </button>
      <button type="button" className="v2-row" onClick={picture.next}>
        <Icon name="picture" />
        {t('画质', 'Picture')}
        <em>{picture.name}</em>
      </button>
      <button type="button" className="v2-row" onClick={help.next}>
        <Icon name="tips" />
        {t('新手提示', 'Tips')}
        <em>{help.name}</em>
      </button>
      {state.gameMode !== 'dice' && (
        <button type="button" className="v2-row" aria-pressed={hand.on} onClick={hand.next}>
          <Icon name="handFlat" />
          {t('平铺手牌', 'Flat hand')}
          <em>{hand.name}</em>
        </button>
      )}
      <button type="button" className="v2-row fullscreen-toggle-btn" onClick={onFull}>
        <Icon name={full ? 'screenSmall' : 'screenFull'} />
        {full ? t('退出全屏', 'Leave full screen') : t('全屏', 'Full screen')}
      </button>
      {state.isPrivate && code && (
        <button
          type="button"
          className="v2-row"
          onClick={() => {
            void navigator.clipboard?.writeText(code).then(
              () => setCopied(true),
              () => undefined,
            );
          }}
        >
          <Icon name={copied ? 'done' : 'copy'} />
          {copied ? t('房间号复制好了', 'Code copied') : t('房间号', 'Room code')}
          <em>{code}</em>
        </button>
      )}
      {/* (nobody can come to a table that has begun) */}
      {onInvite && state.phase === 'lobby' && (
        <button type="button" className="v2-row" onClick={onInvite}>
          <Icon name="invite" />
          {t('叫人来', 'Invite')}
        </button>
      )}
      <button type="button" className="v2-row v2-row--leave" data-sure={sure || undefined} onClick={() => (sure || !ongoing || out ? onLeave() : setSure(true))}>
        <Icon name={out ? 'laptop' : 'leave'} />
        {out ? t('先去加班', 'Off to work') : sure ? t('这局还没完，再点一次离开', 'Mid-game. Again to go') : t('离开牌桌', 'Leave the table')}
      </button>
    </div>
  );
};

const Notices: React.FC<MatchHudProps & Say> = ({ t, connection, attempt, attempts, error, onReconnect, onLeave, onDismissError }) => {
  if (connection === 'connected' && !error) return null;
  return (
    <div className="v2-notices" role="status">
      {connection === 'reconnecting' && (
        <div className="v2-notice xb-glass">
          <span>{t(`断线了，正在连回来（${attempt}/${attempts}）`, `Connection lost, trying again (${attempt}/${attempts})`)}</span>
        </div>
      )}
      {connection === 'offline' && (
        <div className="v2-notice xb-glass" data-bad>
          <span>{t('连不上了', 'No connection')}</span>
          <button type="button" className="xb-btn" onClick={onReconnect}>
            <Icon name="again" />
            {t('再试一次', 'Try again')}
          </button>
          <button type="button" className="xb-btn" onClick={onLeave}>
            <Icon name="leave" />
            {t('离开', 'Leave')}
          </button>
        </div>
      )}
      {error && (
        <button type="button" className="v2-notice xb-glass" data-bad onClick={onDismissError}>
          <span>{plain(error, t)}</span>
          <Icon name="close" />
        </button>
      )}
    </div>
  );
};

const Talk: React.FC<MatchHudProps & Say & { onDone(): void }> = ({ t, lang, state, mySeat, chat, onSay, onReact, onGesture, onDone }) => {
  const [text, setText] = useState('');
  /** (on a phone what was said before is one more tap away) */
  const [past, setPast] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const lines = chat
    .map((line) => {
      const reaction = reactionOf(line.emoji ?? line.text ?? '');
      return { ...line, icon: reaction?.icon, text: reaction ? t(reaction.zh, reaction.en) : plainLine(line.text ?? '') };
    })
    .filter((line) => line.text !== '');
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [lines.length, past]);
  // (not on a touch screen: its keyboard would cover the table at once)
  useEffect(() => {
    if (!field.current?.closest('[data-input="touch"]')) field.current?.focus();
  }, []);
  return (
    <div className="xb-panel xb-glass v2-talk__panel" data-past={past || undefined}>
      {lines.length > 0 && (
        <div ref={list} className="v2-talk__list">
          {lines.map((line) => (
            <p key={line.id}>
              <b>{line.seat === mySeat ? t('你', 'You') : seatName(state.seats.find((seat) => seat.seat === line.seat), lang) || line.name}</b>
              {line.icon ? <Icon name={line.icon} /> : line.text}
            </p>
          ))}
        </div>
      )}
      <div className="v2-talk__icons">
        {REACTIONS.map(({ wire, icon, zh, en }) => (
          <button key={icon} type="button" title={t(zh, en)} aria-label={t(zh, en)} onClick={() => onReact(wire)}>
            <Icon name={icon} />
          </button>
        ))}
        {GESTURES.map(({ id, icon, zh, en }) => (
          <button key={id} type="button" title={t(zh, en)} aria-label={t(zh, en)} onClick={() => onGesture(id)}>
            <Icon name={icon} />
          </button>
        ))}
      </div>
      <form
        className="v2-talk__say"
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim()) onSay(text);
          else onDone();
          setText('');
        }}
      >
        <input ref={field} value={text} maxLength={120} placeholder={t('说点什么，真假随你', 'Say something. True or not')} onChange={(event) => setText(event.target.value)} />
        <button type="submit" aria-label={t('说', 'Say it')}>
          <Icon name="send" />
        </button>
      </form>
      <button type="button" className="v2-talk__past" aria-label={t('前面说了什么', 'What was said')} aria-expanded={past} disabled={!lines.length} onClick={() => setPast(!past)}>
        <Icon name="chat" />
      </button>
      <button type="button" className="v2-talk__shut" aria-label={t('收起来', 'Close')} onClick={onDone}>
        <Icon name="close" />
      </button>
    </div>
  );
};

const Waiting: React.FC<MatchHudProps & Say> = ({ t, lang, state, mySeat, aiDifficulty, waiting, onStart, onInvite }) => {
  const host = mySeat === state.hostSeat;
  return (
    <div className="v2-waiting xb-panel xb-glass">
      <div className="v2-waiting__head">
        <span>{t('房间号', 'Room code')}</span>
        <b>{state.code}</b>
      </div>
      <ol>
        {[0, 1, 2, 3].map((k) => {
          const seat = state.seats[k];
          const name = seatName(seat, lang);
          return (
            <li key={k} data-empty={seat ? undefined : true}>
              {!seat ? t('空位', 'Empty seat') : seat.seat === mySeat ? t(`${name}（你）`, `${name} (you)`) : name}
            </li>
          );
        })}
      </ol>
      <div className="v2-waiting__do">
        {onInvite && (
          <button type="button" className="xb-btn" onClick={onInvite}>
            <Icon name="invite" />
            {t('叫人来', 'Invite')}
          </button>
        )}
        {host ? (
          <button type="button" className="xb-btn v2-btn--go" disabled={waiting} onClick={() => onStart(aiDifficulty)}>
            {state.seats.length < 4 ? t('空位给 AI，开局', 'Fill with AI and start') : t('开局', 'Start')}
          </button>
        ) : (
          <span className="v2-waiting__wait">{t('等房主开局', 'The host starts the game')}</span>
        )}
      </div>
    </div>
  );
};

/** The end, as the office would file it: a request for overtime that nobody made, or the record of having got out. */
const Paper: React.FC<MatchHudProps & Say & { clock: string; change: number; points: number; side: 'left' | 'right' | null; placed: boolean }> = ({ t, lang, state, mySeat, myPay, change, points, waiting, onRematch, onLeave, clock, side, placed }) => {
  const won = state.winnerSeat === mySeat;
  const tier = getRankTier(points).name[lang];
  const name = (seat: PublicGameState['seats'][number] | undefined): string => seatName(seat, lang);
  const winner = state.seats.find((seat) => seat.seat === state.winnerSeat);
  const stay = state.seats.filter((seat) => seat.seat !== state.winnerSeat && seat.seat !== mySeat).map(name);
  const me = name(state.seats.find((seat) => seat.seat === mySeat));
  const dice = state.gameMode === 'dice';
  const L = I18N[lang];
  // (the last of a line: it stands on a phone's small slip too)
  const rows: [string, string, true?][] = won
    ? [
        [t('姓名', 'Name'), me, true],
        [t('还没走的', 'Still here'), stay.join(t('、', ', '))],
      ]
    : [
        [t('申请人', 'Applicant'), me],
        [t('申请事由', 'Reason'), dice ? t('两罐下肚，睡不着', 'Two cans in. Not sleepy') : t('手机响了，领导找', 'The boss called')],
        [t('加班时间', 'Hours'), t(`${clock} 至天亮`, `${clock} until daylight`)],
        [t('先走的人', 'Left on time'), winner ? name(winner) : t('没有', 'Nobody'), true],
      ];
  // (once the match is settled: no label without a number)
  if (myPay !== null) rows.push([L.earnedCoins, `${myPay >= 0 ? '+' : ''}${myPay}`, true]);
  // (the item mode is not ranked: the paper says nothing of points)
  if (isRankedMode(state.gameMode)) rows.push([L.rp, `${change >= 0 ? '+' : ''}${change}`, true], [t('职级', 'Grade'), t(`${tier}（共 ${points} 积分）`, `${tier} (${points})`), true]);
  return (
    // (on a phone held sideways the stage says where it covers the least: the winner's face first, then faces, then cards)
    <div className="v2-end" data-side={side ?? (winner && (winner.seat - mySeat + 4) % 4 === 3 ? 'left' : 'right')} data-placed={placed || undefined}>
      <section className={won ? 'v2-paper v2-paper--out' : 'v2-paper'} aria-label={won ? L.winnerBanner : L.loserBanner}>
        <header>
          <h2>{won ? t('下班打卡记录', 'Clock-out record') : t('加班申请单', 'Overtime request')}</h2>
          <span>{won ? t('考勤机 03', 'Terminal 03') : t('一式一份', 'No copies')}</span>
        </header>
        {won && (
          <p className="v2-paper__time">
            {clock}
            <small>{t('下班', 'OUT')}</small>
          </p>
        )}
        <dl>
          {rows.map(([label, value, short]) => (
            <div key={label} data-short={short}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <footer>{won ? t('明早九点，照常打卡。', 'Doors open at nine. So do you.') : t('本单无需本人签字。', 'Your signature is not required.')}</footer>
        {!won && <i className="v2-paper__stamp">{t('已批准', 'Approved')}</i>}
      </section>
      <div className="v2-end__do">
        <button type="button" className="xb-chip xb-glass v2-btn--go" disabled={waiting} onClick={onRematch}>
          <Icon name="again" />
          {L.playAgain}
        </button>
        <button type="button" className="xb-chip xb-glass" onClick={onLeave}>
          <Icon name="leave" />
          {L.backToLobby}
        </button>
      </div>
    </div>
  );
};
