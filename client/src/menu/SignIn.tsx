import React, { useEffect, useRef, useState } from 'react';
import type { Lang } from '../../../shared/constants.ts';
import { Icon, Main, moveFocus, type Say } from './kit.tsx';
import type { MenuProps } from './Menu.tsx';
import { REGIONS, regionName } from './modes.ts';
import { plain } from './trouble.ts';

const NAME = /^[A-Za-z0-9_]{3,20}$/;

/** Signing in is clocking in; an account is a job. One strip on the table, one line under it. */
export const SignIn: React.FC<{ auth: MenuProps['auth']; t: Say; lang: Lang; input: 'keys' | 'touch' }> = ({ auth, t, lang, input }) => {
  const [regions, setRegions] = useState(false);
  /** what is wrong with the fields themselves, said before anything is sent */
  const [wrong, setWrong] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const name = useRef<HTMLInputElement>(null);
  const secret = useRef<HTMLInputElement>(null);
  const joining = auth.mode === 'register';

  // (not on a touch screen: the keyboard would come up over the picture unasked)
  useEffect(() => {
    if (input === 'keys') name.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => setWrong(''), [auth.mode, auth.username, auth.password]);

  const submit = (event: React.FormEvent): void => {
    event.preventDefault();
    if (auth.busy) return;
    const user = auth.username.trim();
    let said = '';
    let field: HTMLInputElement | null = null;
    if (!user) [said, field] = [t('先填账号。', 'Enter your account name.'), name.current];
    else if (joining && !NAME.test(user)) [said, field] = [t('账号要 3 到 20 位，只能用字母、数字和下划线。', 'Account names are 3 to 20 letters, numbers or underscores.'), name.current];
    else if (!auth.password) [said, field] = [t('再填密码。', 'Enter your password.'), secret.current];
    else if (joining && auth.password.length < 6) [said, field] = [t('密码至少 6 位。', 'Passwords need at least 6 characters.'), secret.current];
    setWrong(said);
    if (field) field.focus();
    else auth.onSubmit(event);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>): void => {
    if (event.key === 'Escape' && regions) {
      event.stopPropagation();
      setRegions(false);
      return;
    }
    const typing = event.target instanceof HTMLInputElement;
    const sideways = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
    // (in a field left and right belong to the text)
    if ((event.key === 'ArrowUp' || event.key === 'ArrowDown' || (sideways && !typing)) && form.current && moveFocus(form.current, event.key)) event.preventDefault();
  };

  const trouble = wrong || plain(auth.error, t);
  const where = auth.region || auth.detected;
  return (
    <form ref={form} className="mn-sign" onSubmit={submit} onKeyDown={onKeyDown} noValidate>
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
      <p className="mn-said" role="alert" data-bad={trouble ? true : undefined}>
        {trouble || (joining ? t('入职当天就要加班，工资面议。', 'Overtime from day one. Salary negotiable.') : t('四个人一桌牌，被抓到撒谎的留下加班。', 'Four people, one deck. Get caught lying and you stay late.'))}
      </p>
      <div className="mn-strip xb-glass">
        <label className="mn-field">
          <span>{t('账号', 'Account')}</span>
          <input
            ref={name}
            value={auth.username}
            onChange={(event) => auth.onUsername(event.target.value)}
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={20}
            enterKeyHint="next"
            placeholder={joining ? t('3 到 20 位', '3 to 20') : ''}
          />
        </label>
        <label className="mn-field">
          <span>{t('密码', 'Password')}</span>
          <input
            ref={secret}
            type="password"
            value={auth.password}
            onChange={(event) => auth.onPassword(event.target.value)}
            name="password"
            autoComplete={joining ? 'new-password' : 'current-password'}
            maxLength={72}
            enterKeyHint="go"
            placeholder={joining ? t('至少 6 位', '6 or more') : ''}
          />
        </label>
        <Main submit busy={auth.busy} icon={input === 'touch' ? 'clockIn' : undefined}>
          {auth.busy ? t('稍等', 'One moment') : joining ? t('办理入职', 'Get hired') : t('打卡上班', 'Clock in')}
        </Main>
      </div>
      <div className="mn-under">
        <button type="button" className="mn-word" onClick={() => auth.onMode(joining ? 'login' : 'register')}>
          {joining ? (
            t('有账号了，直接打卡', 'I have an account')
          ) : (
            <>
              {t('新来的？', 'New here? ')}
              <b>{t('办理入职', 'Get hired')}</b>
            </>
          )}
        </button>
        <button type="button" className="mn-word" aria-expanded={regions} onClick={() => setRegions(!regions)}>
          <Icon name="signal" />
          <span>
            {t(`${regionName(where, lang)}服务器`, `${regionName(where, lang)} server`)}
            {!auth.region && <i>{t('，自动选的', ', picked for you')}</i>}
          </span>
        </button>
      </div>
    </form>
  );
};
