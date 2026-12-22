import React, { useEffect, useRef, useState } from 'react';
import { onKeys, type KeyHandler } from '../stage/hud/keys.ts';
import { menuIconSvg, type MenuIcon } from './icons.ts';

/** One line in both languages: the menus' copy is written where it is shown. */
export type Say = (zh: string, en: string) => string;

export const query = new URLSearchParams(location.search);

export const Icon: React.FC<{ name: MenuIcon }> = ({ name }) => <span className="mn-i" dangerouslySetInnerHTML={{ __html: menuIconSvg(name) }} />;

/** Keys or a touch screen, by what was used last (as the match does it; `?touch` keeps it on touch). */
export function useInput(): 'keys' | 'touch' {
  const [input, setInput] = useState<'keys' | 'touch'>(() => (query.has('touch') || matchMedia('(hover: none) and (pointer: coarse)').matches ? 'touch' : 'keys'));
  useEffect(() => {
    if (query.has('touch')) return undefined;
    const onPointer = (event: PointerEvent): void => setInput(event.pointerType === 'mouse' ? 'keys' : 'touch');
    window.addEventListener('pointerdown', onPointer, { capture: true, passive: true });
    return () => window.removeEventListener('pointerdown', onPointer, { capture: true });
  }, []);
  return input;
}

/** Something lies over the menu (the screen stands upright): its keys are its own. */
export const covered = (): boolean => document.querySelector('.modal-backdrop, .mn-turn') !== null;

/** Listen for keys while this is on screen, before the stage does. `alone`: over a match, where every key is this one's. */
export function useKeys(down: KeyHandler, active = true, alone = false): void {
  const latest = useRef(down);
  latest.current = down;
  useEffect(() => {
    if (!active) return undefined;
    if (alone) return onKeys(40, { down: (event, code) => latest.current(event, code) || code !== 'Tab' });
    return onKeys(20, { down: (event, code) => !covered() && latest.current(event, code) });
  }, [active, alone]);
}

const reachable = (root: ParentNode): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')].filter((item) => item.offsetParent !== null && item.tabIndex >= 0);

/**
 * The arrow keys go to the nearest thing that way, as they do on a console. A choice (`role="radio"`) is made by
 * going to it. Answers whether there was something.
 */
export function moveFocus(root: HTMLElement, code: string): boolean {
  const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[code];
  if (!way) return false;
  const items = reachable(root);
  const from = document.activeElement instanceof HTMLElement && root.contains(document.activeElement) ? document.activeElement : null;
  if (!from) {
    items[0]?.focus();
    return items.length > 0;
  }
  const a = from.getBoundingClientRect();
  let best: { item: HTMLElement; far: number } | null = null;
  for (const item of items) {
    if (item === from) continue;
    const b = item.getBoundingClientRect();
    const dx = (b.left + b.right - a.left - a.right) / 2;
    const dy = (b.top + b.bottom - a.top - a.bottom) / 2;
    const along = dx * way[0] + dy * way[1];
    // (sideways only along the same row; up and down to whatever is nearest in the rows there)
    const overlap = way[0] ? Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) : 1;
    if (along <= 4 || overlap <= 0 || (way[1] && Math.abs(dy) < a.height / 2)) continue;
    const off = Math.abs(way[0] ? dy : dx);
    const picked = item.getAttribute('aria-checked') === 'true' ? 0.35 : 1;
    const far = along * (way[1] ? 4 : 1) + off * picked;
    if (!best || far < best.far) best = { item, far };
  }
  if (!best) return true;
  best.item.focus();
  if (best.item.getAttribute('role') === 'radio' && way[0]) best.item.click();
  return true;
}

/** The way back to the table, top right beside the settings. */
export const Back: React.FC<{ t: Say; input: 'keys' | 'touch'; onBack(): void }> = ({ t, input, onBack }) => (
  <button type="button" className="mn-back xb-glass" onClick={onBack} aria-label={t('回到桌边', 'Back to the table')}>
    {input === 'keys' ? <kbd className="xb-key">Esc</kbd> : <Icon name="back" />}
    <span>{t('回到桌边', 'Back')}</span>
  </button>
);

/** A list longer than its place: the arrows push it. Answers whether that was the key. */
export function pushList(list: HTMLElement | null, code: string): boolean {
  if (!list) return false;
  const row = list.firstElementChild instanceof HTMLElement ? list.firstElementChild.offsetHeight : 40;
  const by = { ArrowDown: row, ArrowUp: -row, PageDown: list.clientHeight - row, PageUp: row - list.clientHeight, Home: -list.scrollHeight, End: list.scrollHeight }[code];
  if (by === undefined) return false;
  list.scrollBy({ top: by, behavior: 'smooth' });
  return true;
}

/** A segmented choice. */
export function Choice<T extends string | number>({ label, value, options, onPick, disabled }: { label: string; value: T; options: readonly { id: T; name: string; icon?: MenuIcon }[]; onPick(id: T): void; disabled?: boolean }): React.ReactElement {
  return (
    <div className="mn-choice" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button key={option.id} type="button" role="radio" aria-checked={option.id === value} disabled={disabled} onClick={() => option.id !== value && onPick(option.id)}>
          {option.icon && <Icon name={option.icon} />}
          <span>{option.name}</span>
        </button>
      ))}
    </div>
  );
}

/** The one thing to do now. */
export const Main: React.FC<{ onClick?: () => void; submit?: boolean; disabled?: boolean; busy?: boolean; cap?: string | null; icon?: MenuIcon; children: React.ReactNode }> = ({ onClick, submit, disabled, busy, cap = 'Enter', icon, children }) => (
  <button type={submit ? 'submit' : 'button'} className="mn-main" disabled={disabled} aria-busy={busy || undefined} onClick={busy ? (event) => event.preventDefault() : onClick}>
    {cap && !disabled && (
      <kbd className="xb-key" data-tone="accent">
        {cap}
      </kbd>
    )}
    {icon && <Icon name={icon} />}
    <span>{children}</span>
  </button>
);

/** After a click with the mouse the keys do not stay on what was clicked: Enter is the blue button's again. */
export const letGo = (event: React.MouseEvent<HTMLElement>): void => {
  if (event.detail > 0) event.currentTarget.blur();
};

/** A quiet button with its key beside it. */
export const Side: React.FC<{ onClick(): void; cap?: string; icon?: MenuIcon; children: React.ReactNode; disabled?: boolean }> = ({ onClick, cap, icon, children, disabled }) => (
  <button type="button" className="mn-side" disabled={disabled} onClick={onClick}>
    {cap && <kbd className="xb-key">{cap}</kbd>}
    {icon && <Icon name={icon} />}
    <span>{children}</span>
  </button>
);
