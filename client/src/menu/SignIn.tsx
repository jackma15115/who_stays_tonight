import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Lang } from '../../../shared/constants.ts';
import { onKeys } from '../stage/hud/keys.ts';
import { Icon, Main, moveFocus, useKeys, type Say } from './kit.tsx';
import type { MenuProps } from './Menu.tsx';
import { REGIONS, regionName } from './modes.ts';
import { plain } from './trouble.ts';

const NAME = /^[A-Za-z0-9_]{3,20}$/;

type Auth = MenuProps['auth'];
type Input = 'keys' | 'touch';
type Mode = Auth['mode'];

/**
 * Signing in is clocking in; an account is a job. Under the plate: the line about the game, two buttons and the
 * server. Either button opens the form over the scene.
 */
export const SignIn: React.FC<{ auth: Auth; t: Say; lang: Lang; input: Input; paused?: boolean }> = ({ auth, t, lang, input, paused = false }) => {
  const [regions, setRegions] = useState(false);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  /** what opened the form from the keys: the keys are back there when it closes */
  const opener = useRef<HTMLElement | null>(null);
  /** the menus' root: the form lies over all of them (the dock it is asked from moves with a phone's keyboard) */
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(box.current?.closest<HTMLElement>('.mn') ?? null), []);

  const show = (mode: Mode): void => {
    const from = document.activeElement;
    opener.current = from instanceof HTMLElement && box.current?.contains(from) ? from : null;
    setRegions(false);
    auth.onMode(mode);
    setOpen(true);
  };
  const hide = (): void => {
    setOpen(false);
    const from = opener.current;
    opener.current = null;
    if (from && input === 'keys') window.setTimeout(() => from.focus({ preventScroll: true }));
  };

  useKeys(
    (event, code) => {
      if (event.repeat) return code === 'Enter';
      if (code === 'Enter' || code === 'Space') {
        show('login');
        return true;
      }
      return box.current !== null && moveFocus(box.current, code);
    },
    !paused && !open,
  );
  // (the region list closes before the settings open)
  useEffect(() => {
    if (!regions) return undefined;
    return onKeys(30, {
      down: (_event, code) => {
        if (code !== 'Escape') return false;
        setRegions(false);
        return true;
      },
    });
  }, [regions]);

  const where = auth.region || auth.detected;
  return (
    <div ref={box} className="mn-sign" data-away={open || undefined}>
      {regions && (
        <div className="mn-regions xb-panel xb-glass" role="radiogroup" aria-label={t('服务器在哪', 'Server region')}>
          {[{ id: '', zh: '自动', en: 'Automatic' }, ...REGIONS].map((region) => (
            <button
              key={region.id}
              type="button"
              role="radio"
              aria-checked={region.id === auth.region}
              onClick={() => {
                auth.onRegion(region.id);
                setRegions(false);
              }}
            >
              {region[lang]}
            </button>
          ))}
        </div>
      )}
      <p className="mn-said">{t('四个人一桌牌，被抓到撒谎的留下加班。', 'Four people, one deck. Get caught lying and you stay late.')}</p>
      <div className="mn-sign__go">
        <Main onClick={() => show('login')} icon={input === 'touch' ? 'clockIn' : undefined}>
          {t('打卡上班', 'Clock in')}
        </Main>
        <button type="button" className="mn-also xb-glass" onClick={() => show('register')}>
          {input === 'touch' && <Icon name="person" />}
          <span>{t('办理入职', 'Get hired')}</span>
        </button>
      </div>
      <div className="mn-under">
        <button type="button" className="mn-word" aria-expanded={regions} onClick={() => setRegions(!regions)}>
          <Icon name="signal" />
          <span>
            {t(`${regionName(where, lang)}服务器`, `${regionName(where, lang)} server`)}
            {!auth.region && <i>{t('，自动选的', ', picked for you')}</i>}
          </span>
        </button>
      </div>
      {open && host && createPortal(<Form auth={auth} t={t} input={input} onClose={hide} />, host)}
    </div>
  );
};

const reachable = (root: HTMLElement): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')].filter((item) => item.offsetParent !== null);

/**
 * The form, over the scene: clocking in or getting hired, switched at the top. Every key is its own while it is open;
 * Esc or × closes it, and the keys stay inside.
 */
const Form: React.FC<{ auth: Auth; t: Say; input: Input; onClose(): void }> = ({ auth, t, input, onClose }) => {
  /** what is wrong with the fields themselves, said before anything is sent */
  const [wrong, setWrong] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const name = useRef<HTMLInputElement>(null);
  const secret = useRef<HTMLInputElement>(null);
  const joining = auth.mode === 'register';

  // (not on a touch screen: the keyboard would come up over the picture unasked)
  useEffect(() => {
    if (input === 'keys') name.current?.focus({ preventScroll: true });
    else form.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => setWrong(''), [auth.mode, auth.username, auth.password]);
  // what wanders out of the form comes back into it
  useEffect(() => {
    const onFocus = (event: FocusEvent): void => {
      if (form.current && event.target instanceof Node && !form.current.contains(event.target)) form.current.focus({ preventScroll: true });
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, []);

  const close = (): void => {
    if (!auth.busy) onClose();
  };

  const submit = (event: React.FormEvent): void => {
    event.preventDefault();
    if (auth.busy) return;
    const user = auth.username.trim();
    let said = '';
    let field: HTMLInputElement | null = null;
    if (!user) [said, field] = [t('先填账号。', 'Enter your account name.'), name.current];
    else if (joining && !NAME.test(user)) [said, field] = [t('账号要 3 到 20 位，只能用字母、数字和下划线。', 'Account names are 3 to 20 letters, numbers or underscores.'), name.current];
    else if (!auth.password) [said, field] = [t('还没填密码。', 'Enter your password.'), secret.current];
    else if (joining && auth.password.length < 6) [said, field] = [t('密码至少 6 位。', 'Passwords need at least 6 characters.'), secret.current];
    setWrong(said);
    if (field) field.focus();
    else auth.onSubmit(event);
  };

  /** a key, from wherever the focus is in the form; answers whether it was used */
  const act = (code: string, typing: boolean): boolean => {
    const box = form.current;
    if (!box) return false;
    if (code === 'Escape') {
      close();
      return true;
    }
    if (code === 'Enter' && !typing) {
      box.requestSubmit();
      return true;
    }
    const sideways = code === 'ArrowLeft' || code === 'ArrowRight';
    // (in a field left and right belong to the text)
    if (!(code === 'ArrowUp' || code === 'ArrowDown' || (sideways && !typing))) return false;
    if (document.activeElement === box) {
      name.current?.focus();
      return true;
    }
    moveFocus(box, code);
    const now = document.activeElement;
    if (sideways && now instanceof HTMLElement && now.getAttribute('role') === 'tab' && now.getAttribute('aria-selected') !== 'true') now.click();
    return true;
  };
  // (keys on the buttons come here first; keys in the fields go to the form below)
  useKeys((event, code) => (event.repeat ? code !== 'Tab' : act(code, false)), true, true);

  const onKeyDown = (event: React.KeyboardEvent<HTMLFormElement>): void => {
    const box = form.current;
    if (!box) return;
    if (event.key === 'Tab') {
      const items = reachable(box);
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next = event.shiftKey ? (at <= 0 ? items.length - 1 : at - 1) : at < 0 || at === items.length - 1 ? 0 : at + 1;
      items[next]?.focus();
      event.preventDefault();
      return;
    }
    // (a held Enter would send the form again and again)
    if (event.key === 'Enter' && event.repeat) {
      event.preventDefault();
      return;
    }
    if (event.target instanceof HTMLInputElement && act(event.key, true)) event.preventDefault();
  };

  const trouble = wrong || plain(auth.error, t);
  const modes = [
    { id: 'login', name: t('打卡上班', 'Clock in') },
    { id: 'register', name: t('办理入职', 'Get hired') },
  ] as const;
  return (
    <div
      className="mn-modal"
      onMouseDown={(event) => {
        // (a click beside the form leaves the keys where they were)
        if (event.target === event.currentTarget && input === 'keys') event.preventDefault();
      }}
    >
      <form
        ref={form}
        className="mn-dialog xb-panel xb-glass"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`mn-tab-${auth.mode}`}
        tabIndex={-1}
        onSubmit={submit}
        onKeyDown={onKeyDown}
        noValidate
      >
        <header className="mn-dialog__head">
          <div className="mn-tabs" role="tablist">
            {modes.map((mode) => (
              <button
                key={mode.id}
                id={`mn-tab-${mode.id}`}
                type="button"
                role="tab"
                aria-selected={auth.mode === mode.id}
                disabled={auth.busy}
                onClick={(event) => {
                  if (auth.mode !== mode.id) auth.onMode(mode.id);
                  // (picked with the mouse: the keys go on to the account)
                  if (event.detail > 0 && input === 'keys') name.current?.focus({ preventScroll: true });
                }}
              >
                {mode.name}
              </button>
            ))}
          </div>
          <button type="button" className="mn-dialog__close" aria-label={t('关掉', 'Close')} disabled={auth.busy} onClick={close}>
            {input === 'keys' && <kbd className="xb-key">Esc</kbd>}
            <Icon name="close" />
          </button>
        </header>
        <div className="mn-dialog__fields">
          <label className="mn-field">
            <span>{t('账号', 'Account')}</span>
            <input
              ref={name}
              value={auth.username}
              onChange={(event) => auth.onUsername(event.target.value)}
              readOnly={auth.busy}
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              maxLength={20}
              enterKeyHint="next"
            />
          </label>
          <label className="mn-field">
            <span>{t('密码', 'Password')}</span>
            <input
              ref={secret}
              type="password"
              value={auth.password}
              onChange={(event) => auth.onPassword(event.target.value)}
              readOnly={auth.busy}
              name="password"
              autoComplete={joining ? 'new-password' : 'current-password'}
              maxLength={72}
              enterKeyHint="go"
            />
          </label>
        </div>
        <footer className="mn-dialog__foot">
          <p className="mn-dialog__said" role="alert" data-bad={trouble ? true : undefined}>
            {trouble ||
              (joining ? (
                // (two halves: a line breaks between them, not inside)
                <>
                  <span>{t('账号 3 到 20 位，字母、数字或下划线。', 'Account: 3 to 20 letters, numbers or underscores.')}</span>{' '}
                  <span>{t('密码至少 6 位。', 'Password: at least 6.')}</span>
                </>
              ) : (
                t('用入职时办的账号和密码。没有账号就先办理入职。', 'Use the account you were hired with. No account? Get hired first.')
              ))}
          </p>
          <Main submit busy={auth.busy} icon={input === 'touch' ? (joining ? 'person' : 'clockIn') : undefined}>
            {auth.busy ? t('稍等', 'One moment') : joining ? t('办理入职', 'Get hired') : t('打卡上班', 'Clock in')}
          </Main>
        </footer>
      </form>
    </div>
  );
};
