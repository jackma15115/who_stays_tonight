import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { REWARD_COINS, type Lang } from '../../../shared/constants.ts';
import type { UserProfile } from '../../../shared/protocol.ts';
import { Back, Icon, Main, useKeys, type Say } from './kit.tsx';
import { PHOTOS } from './photos.ts';
import { plain } from './trouble.ts';
import type { MenuView } from './view.ts';
import { dressOf, outfitsOf } from '../stage/game/outfits.ts';
import { dressesOf, owns, ROSTER, type Dress } from './wardrobe.ts';

interface LockerRoomProps {
  user: UserProfile;
  view: React.RefObject<MenuView | null>;
  t: Say;
  lang: Lang;
  input: 'keys' | 'touch';
  /** the settings are open: the keys are theirs */
  paused: boolean;
  onBuy(itemId: string): Promise<void>;
  onWear(charId: string, outfitId: string): Promise<void>;
  onClick(): void;
  onBack(): void;
}

type Offer =
  /** they are who the player is, in just this */
  | { kind: 'worn' }
  | { kind: 'wear' }
  /** not theirs yet: a person, or something to wear */
  | { kind: 'hire' | 'buy'; itemId: string; price: number; short: number };

/**
 * The locker room: one of the eight at the table under the lamp, live, in what is picked for them. Left and right go
 * through the people, up and down through their outfits, Enter does what the button says.
 */
export const LockerRoom: React.FC<LockerRoomProps> = ({ user, view, t, lang, input, paused, onBuy, onWear, onClick, onBack }) => {
  const [at, setAt] = useState(() => Math.max(0, ROSTER.findIndex((person) => person.charId === user.equippedCharId)));
  const person = ROSTER[at];
  /** what is on them, by the model's name of it (null: their own clothes) */
  const [outfit, setOutfit] = useState<string | null>(() => dressOf(user.equippedOutfitId));
  const [made, setMade] = useState<{ id: string; list: readonly string[] | null } | null>(null);
  const [here, setHere] = useState<'coming' | 'there' | 'missing'>('coming');
  const [again, setAgain] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sure, setSure] = useState(false);

  // ---- what there is to wear, from the character's own folder
  useEffect(() => {
    let left = false;
    outfitsOf(person.id).then(
      (list) => !left && setMade({ id: person.id, list }),
      () => !left && setMade({ id: person.id, list: null }),
    );
    return () => {
      left = true;
    };
  }, [person.id, again]);
  const known = made?.id === person.id ? made.list : undefined;
  const dresses = useMemo<Dress[]>(() => dressesOf(person, known ?? []), [person, known]);
  const dress = dresses.find((item) => item.outfit === outfit) ?? dresses[0];

  // ---- who sits there
  useEffect(() => {
    // (what they wear is asked of the folder first: an outfit that is not made yet is their own clothes)
    if (known === undefined) return undefined;
    setHere('coming');
    let left = false;
    // (going through the row quickly loads nobody on the way)
    const timer = window.setTimeout(() => {
      view.current?.person(person.id, dress.outfit).then(
        (came) => !left && came && setHere('there'),
        (reason) => {
          console.warn('[menu] could not load', person.id, dress.outfit, reason);
          if (!left) setHere('missing');
        },
      );
    }, 90);
    return () => {
      left = true;
      window.clearTimeout(timer);
    };
  }, [view, person.id, dress.outfit, known === undefined, again]);
  useEffect(() => () => view.current?.leave(), [view]);
  // the plate on the table has their name
  useEffect(() => {
    view.current?.say({ big: person.name[lang], small: '' });
  }, [view, person, lang]);

  // ---- what the button does
  const hired = owns(user, person.charId);
  const mine = user.equippedCharId === person.charId;
  const wornNow = dresses.find((item) => item.outfitId === user.equippedOutfitId) ?? dresses[0];
  const offer = useMemo<Offer>(() => {
    if (!hired) return { kind: 'hire', itemId: person.charId, price: person.price, short: person.price - user.coins };
    if (dress.outfit !== null && !owns(user, dress.outfitId)) return { kind: 'buy', itemId: dress.outfitId, price: dress.price, short: dress.price - user.coins };
    return mine && wornNow === dress ? { kind: 'worn' } : { kind: 'wear' };
  }, [hired, mine, person, dress, wornNow, user]);
  const poor = 'short' in offer && offer.short > 0;

  useEffect(() => {
    setSure(false);
    setError('');
  }, [person, dress.outfitId, user]);
  useEffect(() => {
    if (!sure) return undefined;
    const timer = window.setTimeout(() => setSure(false), 4000);
    return () => window.clearTimeout(timer);
  }, [sure]);

  const act = async (): Promise<void> => {
    if (busy || poor || offer.kind === 'worn') return;
    // (money is spent on the second press)
    if (offer.kind !== 'wear' && !sure) {
      onClick();
      setSure(true);
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (offer.kind === 'wear') await onWear(person.charId, dress.outfitId);
      else await onBuy(offer.itemId);
      view.current?.approve();
    } catch (reason) {
      setError(plain(reason instanceof Error ? reason.message : String(reason), t));
    } finally {
      setBusy(false);
      setSure(false);
    }
  };

  const pick = useCallback(
    (next: number): void => {
      const to = ROSTER[(next + ROSTER.length) % ROSTER.length];
      onClick();
      view.current?.empty();
      setAt(ROSTER.indexOf(to));
      // the player's own comes in what they wear, everybody else in their own clothes
      setOutfit(to.charId === user.equippedCharId ? dressOf(user.equippedOutfitId) : null);
    },
    [view, onClick, user.equippedCharId, user.equippedOutfitId],
  );
  const put = (item: Dress): void => {
    if (item === dress) return;
    onClick();
    setOutfit(item.outfit);
  };

  useKeys((event, code) => {
    switch (code) {
      case 'Escape':
        onBack();
        return true;
      case 'ArrowLeft':
      case 'ArrowRight':
        pick(at + (code === 'ArrowRight' ? 1 : -1));
        return true;
      case 'ArrowUp':
      case 'ArrowDown': {
        const next = dresses[dresses.indexOf(dress) + (code === 'ArrowDown' ? 1 : -1)];
        if (next) put(next);
        return true;
      }
      case 'Enter':
        if (!event.repeat) void act();
        return true;
      default:
        return false;
    }
  }, !paused);
  /** Enter on a photo or an outfit does what the blue button says: going there has picked it already. */
  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>): void => {
    if (event.key !== 'Enter' || (event.target as HTMLElement).getAttribute('role') !== 'radio') return;
    event.preventDefault();
    if (!event.repeat) void act();
  };
  // the one that is picked stays in sight in a narrow row
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    row.current?.children[at]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [at]);

  const he = (him: string, her: string): string => (person.she ? her : him);
  const label = ((): string => {
    if (busy) return t('稍等', 'One moment');
    if (offer.kind === 'wear') return mine ? t('换上', 'Put it on') : t(he('今晚就他', '今晚就她'), he('Go as him', 'Go as her'));
    if (offer.kind === 'hire') return sure ? t(`确定花 ${offer.price} 加班费录用`, `Yes, spend ${offer.price}`) : t(`花 ${offer.price} 加班费录用`, `Hire for ${offer.price}`);
    if (offer.kind === 'buy') return sure ? t(`确定花 ${offer.price} 加班费买下`, `Yes, spend ${offer.price}`) : t(`花 ${offer.price} 加班费买下`, `Buy for ${offer.price}`);
    return '';
  })();
  /** (outfits bought in the old shop that nobody has sewn again yet) */
  const waiting = known ? user.inventory.filter((item) => item.startsWith(`outfit_${person.charId.slice(5)}_`) && !dresses.some((other) => other.outfitId === item)).length : 0;
  const said =
    here === 'missing'
      ? t('人没来，可能是断网了。', 'They did not come. The network may be down.')
      : error
        ? error
        : poor && 'short' in offer
          ? t(`加班费还差 ${offer.short}，和真人赢 ${Math.ceil(offer.short / REWARD_COINS.onlineWin)} 局就够。`, `${offer.short} short. ${Math.ceil(offer.short / REWARD_COINS.onlineWin)} win${offer.short > REWARD_COINS.onlineWin ? 's' : ''} against real people would cover it.`)
          : !hired && dress.outfit !== null
            ? t(he('先录用他，这身才能买。', '先录用她，这身才能买。'), he('Hire him first, then buy this.', 'Hire her first, then buy this.'))
            : '';

  return (
    <div className="mn-locker" data-here={here} onKeyDown={onKeyDown}>
      <Back t={t} input={input} onBack={onBack} />

      <section className="mn-card xb-panel xb-glass" aria-live="polite">
        <h2>
          {person.name[lang]}
          <small>{person.job[lang]}</small>
        </h2>
        <p className="mn-card__line">{person.line[lang]}</p>
        <div className="mn-dresses" role="radiogroup" aria-label={t('穿什么', 'Outfit')}>
          {dresses.map((item) => {
            const got = hired && (item.outfit === null || owns(user, item.outfitId));
            const worn = mine && item === wornNow;
            return (
              <button key={item.outfitId} type="button" role="radio" aria-checked={item === dress} tabIndex={item === dress ? 0 : -1} onClick={() => put(item)}>
                <span>{item.name[lang]}</span>
                <em data-worn={worn || undefined}>{worn ? t('穿着', 'On') : got ? (item.outfit === null ? '' : t('已买', 'Yours')) : item.price || ''}</em>
              </button>
            );
          })}
          {known === undefined && <p className="mn-quiet">{t('在翻柜子', 'Looking in the locker')}</p>}
          {known === null && here !== 'missing' && (
            <p className="mn-quiet">
              {t('衣服没加载出来。', 'The outfits did not load.')}
              <button type="button" className="mn-word" onClick={() => setAgain(again + 1)}>
                <b>{t('再试一次', 'Try again')}</b>
              </button>
            </p>
          )}
        </div>
        <p className="mn-card__dress">{dress.line[lang]}</p>
        {waiting > 0 && <p className="mn-quiet">{t(`以前买的 ${waiting} 套衣服还没做好，做好就挂这儿。`, `${waiting} you bought before ${waiting > 1 ? 'are' : 'is'} being altered and will hang here.`)}</p>}
        <footer>
          {said && (
            <p data-bad={error || here === 'missing' ? true : undefined} role="status">
              {said}
            </p>
          )}
          {here === 'missing' ? (
            <Main onClick={() => setAgain(again + 1)}>{t('再叫一次', 'Call again')}</Main>
          ) : offer.kind === 'worn' ? (
            <p className="mn-card__me">
              <Icon name="done" />
              {t(`今晚你就是${person.name.zh}`, `You are ${person.name.en} tonight`)}
            </p>
          ) : (
            <Main onClick={() => void act()} busy={busy} disabled={poor}>
              {label}
            </Main>
          )}
        </footer>
      </section>

      <div className="mn-roster" ref={row} role="radiogroup" aria-label={t('换谁', 'Who')}>
        {ROSTER.map((other, i) => {
          const theirs = owns(user, other.charId);
          return (
            <button key={other.charId} type="button" className="xb-glass" role="radio" aria-checked={i === at} data-mine={other.charId === user.equippedCharId || undefined} data-locked={!theirs || undefined} tabIndex={i === at ? 0 : -1} onClick={() => i !== at && pick(i)}>
              {PHOTOS[other.id] ? <img src={PHOTOS[other.id]} alt="" draggable={false} /> : <Icon name="person" />}
              <span>
                {other.name[lang]}
                {!theirs && <em>{other.price}</em>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
