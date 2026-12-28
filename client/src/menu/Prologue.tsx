import React, { useEffect, useRef, useState } from 'react';
import type { Story } from './prologue.ts';
import type { MenuView } from './view.ts';
import { Icon, useKeys, type Say } from './kit.tsx';

/** One line for each shot. What they say is what the rules say. */
const LINES: readonly (readonly [string, string])[] = [
  ['今晚项目上线，四个人里只有一个人能下班。', 'The project goes live tonight. Only one of the four gets to go home.'],
  ['谁能走，打一局牌来定。可以撒谎，别被抓到就行。', 'A card game decides who. You may lie. Just do not get caught.'],
  ['撒谎被人抓到，就要在手机上点开一条未读消息。', 'If you are caught lying, you have to open an unread message on your phone.'],
  ['七条未读消息里有一条是加班通知，点到它就得加班。', 'One of the seven unread messages is the overtime notice. Whoever opens it stays tonight.'],
];

const still = matchMedia('(prefers-reduced-motion: reduce)');

/**
 * The prologue over the stage: a line under the picture and the way out of it. Escape ends it, everything else goes to
 * the next shot.
 */
const Prologue: React.FC<{ view: React.RefObject<MenuView | null>; ready: boolean; t: Say; lang: 'zh' | 'en'; input: 'keys' | 'touch'; onEnd(): void }> = ({ view, ready, t, lang, input, onEnd }) => {
  const [shot, setShot] = useState(-1);
  const [dark, setDark] = useState(true);
  const story = useRef<Story | null>(null);
  const picture = useRef<HTMLCanvasElement>(null);
  const born = useRef(performance.now());
  const end = useRef(onEnd);
  end.current = onEnd;

  useEffect(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (!ready) return undefined;
    // (taken away from outside, it only puts the table back)
    let mine = true;
    const told = view.current?.tell(lang, still.matches ? picture.current : null, { cover: setDark, shot: setShot, end: () => mine && end.current() }) ?? null;
    story.current = told;
    // (no stage, no story)
    if (!told) end.current();
    return () => {
      mine = false;
      story.current = null;
      told?.finish();
    };
  }, [view, ready, lang]);

  const skip = (): void => (story.current ? story.current.finish() : end.current());
  // (the key or the click that signed the player in is not meant for this)
  const fresh = (): boolean => performance.now() - born.current < 400;
  useKeys(
    (event, code) => {
      if (code === 'Tab' || event.repeat || fresh()) return false;
      if (code === 'Escape') skip();
      else if (code === 'Enter' || code === 'Space' || code === 'ArrowRight') story.current?.next();
      return true;
    },
    true,
    true,
  );

  return (
    <div className="mn-prologue" role="region" aria-label={t('序章', 'Prologue')} data-shot={shot} data-dark={dark || undefined} onClick={() => !fresh() && story.current?.next()}>
      <canvas ref={picture} hidden={!still.matches} />
      <i className="mn-prologue__dark" />
      <div className="mn-prologue__bar" />
      <div className="mn-prologue__bar mn-prologue__bar--line">
        <p key={shot} aria-live="polite">
          {!dark && LINES[shot] && t(...LINES[shot])}
        </p>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            skip();
          }}
        >
          {input === 'keys' && <kbd className="xb-key">Esc</kbd>}
          <span>{t('跳过', 'Skip')}</span>
          {input === 'touch' && <Icon name="skip" />}
        </button>
      </div>
    </div>
  );
};

export default Prologue;
