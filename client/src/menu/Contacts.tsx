import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { GameMode, Lang } from '../../../shared/constants.ts';
import type { FriendItem, RoomInviteItem } from '../../../shared/protocol.ts';
import '../stage/hud/tokens.css';
import '../stage/hud/hud.css';
import './menu.css';
import './places.css';
import { api } from '../api.ts';
import { photoOf, rankName } from './career.ts';
import { Back, Choice, Icon, moveFocus, useInput, useKeys, type Say } from './kit.tsx';
import { MODES } from './modes.ts';
import { plain } from './trouble.ts';
import { night, phoneTime } from '../stage/night.ts';

export interface ContactsProps {
  lang: Lang;
  /** the room the player waits in: whoever is asked comes there. Without one a new room is opened. */
  room: { roomId: string; roomCode: string; gameMode: GameMode } | null;
  /** who sits at that table already */
  seated?: readonly (string | null)[];
  mode: GameMode;
  onMode(mode: GameMode): void;
  /** open a room (or take the one there is) and ask them in */
  onAsk(friendId: string, name: string): Promise<void>;
  onJoin(invite: RoomInviteItem): void;
  onClick(): void;
  onBack(): void;
}

/** The address book: the player's own phone, on the glass before them, at the night's time (Stage.ts). */
export const Contacts: React.FC<ContactsProps & { t: Say; input: 'keys' | 'touch'; paused?: boolean; alone?: boolean }> = ({ lang, room, seated = [], mode, onMode, onAsk, onJoin, onClick, onBack, t, input, paused = false, alone = false }) => {
  const box = useRef<HTMLElement>(null);
  const [people, setPeople] = useState<FriendItem[] | 'coming' | 'failed'>('coming');
  const [invites, setInvites] = useState<RoomInviteItem[]>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState('');
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  /** who is about to be crossed out, and who has been asked in */
  const [sure, setSure] = useState('');
  const [asked, setAsked] = useState<readonly string[]>([]);

  const read = useCallback(async (): Promise<void> => {
    try {
      const got = await api.getFriends();
      setPeople(got.friends);
      setInvites(got.invites);
    } catch {
      // (what is on the screen stays there: only a first look that fails says so)
      setPeople((before) => (typeof before === 'string' ? 'failed' : before));
    }
  }, []);
  useEffect(() => {
    void read();
    // (requests and invitations come in while the phone lies there)
    const timer = window.setInterval(() => void read(), 6000);
    return () => window.clearInterval(timer);
  }, [read]);
  useEffect(() => {
    if (!sure) return undefined;
    const timer = window.setTimeout(() => setSure(''), 4000);
    return () => window.clearTimeout(timer);
  }, [sure]);
  useEffect(() => {
    if (!said || said.bad) return undefined;
    const timer = window.setTimeout(() => setSaid(null), 5000);
    return () => window.clearTimeout(timer);
  }, [said]);

  /** One thing at a time. What came of it is said on the screen: `done`, or what the work itself has to say. */
  const run = async (id: string, work: () => Promise<unknown>, done?: string): Promise<void> => {
    if (busy) return;
    onClick();
    setBusy(id);
    setSaid(null);
    try {
      const answer = await work();
      const text = typeof answer === 'string' ? answer : done;
      if (text) setSaid({ text, bad: false });
      await read();
    } catch (reason) {
      setSaid({ text: plain(reason instanceof Error ? reason.message : String(reason), t), bad: true });
    } finally {
      setBusy('');
      setSure('');
    }
  };
  const add = (event: React.FormEvent): void => {
    event.preventDefault();
    const who = name.trim();
    if (!who) return;
    void run('add', async () => {
      const { status } = await api.sendFriendRequest(who);
      setName('');
      // (they had asked already: then this was the answer)
      return status === 'accepted' ? t(`${who} 进通讯录了`, `${who} is in your contacts now`) : t(`申请发给 ${who} 了，等对方通过`, `Asked ${who}. It is up to them now`);
    });
  };

  useKeys((event, code) => {
    if (code === 'Escape') {
      onBack();
      return true;
    }
    if (code === 'Enter' && !event.repeat && box.current) return moveFocus(box.current, 'ArrowDown');
    return box.current !== null && moveFocus(box.current, code);
  }, !paused, alone);
  const inField = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      event.currentTarget.blur();
      if (name) setName('');
      else onBack();
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && box.current) {
      event.preventDefault();
      moveFocus(box.current, event.key);
    }
  };

  const known = typeof people === 'string' ? [] : people;
  const friends = known.filter((person) => person.status === 'accepted');
  const asking = known.filter((person) => person.status === 'pending_in');
  const waiting = known.filter((person) => person.status === 'pending_out');
  const now = Date.now();
  const live = invites.filter((invite) => !invite.expiresAt || invite.expiresAt > now);

  const row = (person: FriendItem, line: React.ReactNode, buttons: React.ReactNode): React.ReactElement => {
    const photo = photoOf(person.equippedCharId);
    return (
      <li key={person.userId}>
        {photo ? <img src={photo} alt="" draggable={false} /> : <Icon name="person" />}
        <span>
          <strong>{person.username}</strong>
          <em>{line}</em>
        </span>
        {buttons}
      </li>
    );
  };
  return (
    <div className="mn-room mn-contacts">
      <Back t={t} input={input} onBack={onBack} />
      <section className="mn-phone" ref={box} aria-label={t('通讯录', 'Contacts')}>
        <div className="mn-phone__top" aria-hidden="true">
          <span>{phoneTime(night.wall)}</span>
          <i />
          <span>{t('电量 3%', '3%')}</span>
        </div>

        <div className="mn-phone__first">
          <h2>{t('通讯录', 'Contacts')}</h2>
          <form onSubmit={add}>
            <input value={name} onChange={(event) => setName(event.target.value.replace(/\s/g, '').slice(0, 20))} onKeyDown={inField} aria-label={t('对方的账号', 'Their account')} placeholder={t('对方的账号', 'Their account')} maxLength={20} autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="send" />
            <button type="submit" className="mn-do" disabled={!name.trim()} aria-busy={busy === 'add' || undefined}>
              {t('加人', 'Add')}
            </button>
          </form>
          {said && (
            <p className="mn-phone__said" data-bad={said.bad || undefined} role={said.bad ? 'alert' : 'status'}>
              {said.text}
            </p>
          )}
          <div className="mn-phone__room" data-many={MODES.length > 4 || undefined}>
            {room ? (
              <p>{t(`叫来的人直接进房间 ${room.roomCode}`, `They come straight to room ${room.roomCode}`)}</p>
            ) : (
              <>
                <p>{t('叫人来玩', 'Call them for')}</p>
                <Choice
                  label={t('玩法', 'Mode')}
                  value={mode}
                  options={MODES.map((item) => ({ id: item.id, name: item.short[lang] }))}
                  onPick={(id) => {
                    onClick();
                    onMode(id);
                  }}
                />
              </>
            )}
          </div>
        </div>

        <div className="mn-phone__list">
          {people === 'coming' && <p className="mn-phone__say">{t('正在加载', 'Loading')}</p>}
          {people === 'failed' && (
            <div className="mn-phone__say" role="alert">
              <p>{t('没信号，名单刷不出来。', 'No signal. The list did not load.')}</p>
              <button
                type="button"
                className="mn-do"
                onClick={() => {
                  setPeople('coming');
                  void read();
                }}
              >
                {t('再试一次', 'Try again')}
              </button>
            </div>
          )}
          {live.length > 0 && !room && (
            <>
              <h3>{t('叫你加班', 'Calling you in')}</h3>
              <ul>
                {live.map((invite) => (
                  <li key={invite.id}>
                    <Icon name="invite" />
                    <span>
                      <strong>{invite.fromUsername}</strong>
                      <em>{MODES.find((item) => item.id === invite.gameMode)?.name[lang]}</em>
                    </span>
                    <button type="button" className="mn-do" data-strong disabled={Boolean(busy)} onClick={() => onJoin(invite)}>
                      {t('去', 'Go')}
                    </button>
                    <button type="button" className="mn-do" disabled={Boolean(busy)} onClick={() => void run(invite.id, () => api.dismissInvite(invite.id))}>
                      {t('不去', 'No')}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {asking.length > 0 && (
            <>
              <h3>{t('想加你', 'Want to add you')}</h3>
              <ul>
                {asking.map((person) =>
                  row(
                    person,
                    rankName(person.rankPoints ?? 0, lang),
                    <>
                      <button type="button" className="mn-do" data-strong disabled={Boolean(busy)} onClick={() => void run(person.userId, () => api.respondFriendRequest(person.userId, true), t(`${person.username} 进通讯录了`, `${person.username} is in your contacts now`))}>
                        {t('通过', 'Accept')}
                      </button>
                      <button type="button" className="mn-do" disabled={Boolean(busy)} onClick={() => void run(person.userId, () => api.respondFriendRequest(person.userId, false))}>
                        {t('拒绝', 'Decline')}
                      </button>
                    </>,
                  ),
                )}
              </ul>
            </>
          )}
          {friends.length > 0 && (
            <>
              <h3>{t(`好友 ${friends.length} 人`, `${friends.length} friend${friends.length > 1 ? 's' : ''}`)}</h3>
              <ul>
                {friends.map((person) =>
                  row(
                    person,
                    t(`${rankName(person.rankPoints, lang)}，${person.rankPoints} 分`, `${rankName(person.rankPoints, lang)}, ${person.rankPoints}`),
                    sure === person.userId ? (
                      <button type="button" className="mn-do" data-bad autoFocus disabled={Boolean(busy)} onBlur={() => setSure('')} onClick={() => void run(person.userId, () => api.removeFriend(person.userId))}>
                        {t('确定删掉', 'Yes, remove')}
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="mn-do"
                          disabled={Boolean(busy) || asked.includes(person.userId) || seated.includes(person.userId)}
                          aria-busy={busy === person.userId || undefined}
                          onClick={() =>
                            void run(person.userId, async () => {
                              await onAsk(person.userId, person.username);
                              setAsked((list) => [...list, person.userId]);
                            })
                          }
                        >
                          {seated.includes(person.userId) ? t('坐下了', 'Is here') : asked.includes(person.userId) ? t('叫过了', 'Called') : t('叫来加班', 'Call in')}
                        </button>
                        <button type="button" className="mn-do mn-do--icon" aria-label={t(`删掉 ${person.username}`, `Remove ${person.username}`)} title={t('删掉', 'Remove')} disabled={Boolean(busy)} onClick={() => setSure(person.userId)}>
                          <Icon name="close" />
                        </button>
                      </>
                    ),
                  ),
                )}
              </ul>
            </>
          )}
          {waiting.length > 0 && (
            <>
              <h3>{t('等对方通过', 'Waiting for them')}</h3>
              <ul>
                {waiting.map((person) =>
                  row(
                    person,
                    t('申请已发', 'Request sent'),
                    <button type="button" className="mn-do" disabled={Boolean(busy)} onClick={() => void run(person.userId, () => api.removeFriend(person.userId))}>
                      {t('撤回', 'Take back')}
                    </button>,
                  ),
                )}
              </ul>
            </>
          )}
          {typeof people !== 'string' && !friends.length && !asking.length && !waiting.length && (
            <p className="mn-phone__say">{t('一个人都没有。在上面输入对方的账号，把人拉下水。', 'Nobody here. Type their account name above and drag someone in.')}</p>
          )}
        </div>
      </section>
    </div>
  );
};

/** The same phone over a table that is still waiting for people. */
export default function ContactsOver(props: ContactsProps): React.ReactElement {
  const { lang } = props;
  const t = useCallback<Say>((zh, en) => (lang === 'en' ? en : zh), [lang]);
  const input = useInput();
  // (on the page itself, as the match's own interface is: over it, not under)
  return createPortal(
    <div className="xb-ui mn mn--over" data-input={input} data-screen="contacts" data-lang={lang} onPointerDown={(event) => event.target === event.currentTarget && props.onBack()}>
      {/* (the match leaves the keys alone while a dialog of the page is open; this is how it knows) */}
      <i className="modal-backdrop" hidden style={{ display: 'none' }} />
      <Contacts {...props} t={t} input={input} alone />
    </div>,
    document.body,
  );
}
