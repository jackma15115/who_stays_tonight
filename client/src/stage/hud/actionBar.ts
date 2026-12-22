import { iconSvg, type IconName } from './icons.ts';
import { onKeys, type KeySpec } from './keys.ts';
import { make, still, useLayer } from './layer.ts';

/**
 * ready: can be done now. primary: the thing the game is waiting for (the one place the accent goes).
 * dim: shown, but not possible at this moment. hidden: not shown at all.
 */
export type PromptState = 'ready' | 'primary' | 'dim' | 'hidden';

/** One thing the player can do: a key cap and a short label, or an icon tile on a touch screen. */
export interface ActionPrompt {
  id: string;
  label: string;
  /** The key that does it. Leave it out while that key belongs to something else: the chip then shows no key cap. */
  key?: KeySpec;
  /** Shown on the tile on touch screens. */
  icon?: IconName;
  /** Default 'ready'. */
  state?: PromptState;
  /** Which thumb it sits under when a touch screen is held sideways. Default 'right'. */
  thumb?: 'left' | 'right';
}

export interface ActionBarOptions {
  prompts: ActionPrompt[];
  /** A prompt was used: by its key, or by a click or tap on it. Never called for a dim or hidden prompt. */
  onAction: (id: string, from: 'key' | 'pointer') => void;
  /** Milliseconds without input before the bar fades (default 4000); 0 keeps it up. */
  idleAfter?: number;
  /** What the bar is called for screen readers. */
  name?: string;
}

export interface ActionBar {
  readonly el: HTMLElement;
  /** Show these prompts now. Prompts keep their identity by `id`: labels change in place, the rest slide over. */
  update(prompts: ActionPrompt[]): void;
  /** Bring the bar back and start the idle timer again. */
  wake(): void;
  /** Fade the bar now. */
  sleep(): void;
  dispose(): void;
}

interface Chip {
  el: HTMLButtonElement;
  key: HTMLElement;
  icon: HTMLElement;
  label: HTMLElement;
  prompt: ActionPrompt;
  iconName: IconName | undefined;
}

const MOVE = 200;
const FAST = 150;
const EASE = 'cubic-bezier(0.2, 0, 0, 1)';
const RISE = 4;

/**
 * The row of prompts at the bottom of the picture. On a keyboard each is a key cap and a label; on a touch screen an
 * icon tile. Each is also a button. The bar fades when nothing has been pressed or moved for a while and returns
 * on input, or when what can be done changes.
 */
export function mountActionBar(root: HTMLElement, options: ActionBarOptions): ActionBar {
  const layer = useLayer(root);
  const el = make('div', 'xb-bar');
  el.setAttribute('role', 'toolbar');
  el.setAttribute('aria-label', options.name ?? '操作');
  layer.dock.appendChild(el);

  const chips = new Map<string, Chip>();
  const idleAfter = options.idleAfter ?? 4000;
  // The idle time is counted in frames that were shown, not by the clock: a page that is busy starting up, or a tab
  // that is not in front, must not use the bar's time up before the player has seen it.
  let quiet = 0;
  let last = 0;
  let ticking = 0;
  // (a mouse resting on the bar, that is: a touch screen leaves :hover on whatever was tapped last)
  let hovered = false;

  const tick = (now: number): void => {
    ticking = 0;
    quiet += Math.min(now - last, 100);
    last = now;
    if (quiet < idleAfter) ticking = requestAnimationFrame(tick);
    // not while the pointer is on it or it has the keyboard focus
    else if (hovered || el.querySelector(':focus-visible')) wake();
    else el.setAttribute('data-idle', '');
  };
  const wake = (): void => {
    el.removeAttribute('data-idle');
    quiet = 0;
    if (idleAfter <= 0 || ticking) return;
    last = performance.now();
    ticking = requestAnimationFrame(tick);
  };
  const sleep = (): void => {
    cancelAnimationFrame(ticking);
    ticking = 0;
    el.setAttribute('data-idle', '');
  };

  const usable = (chip: Chip): boolean => chip.prompt.state !== 'dim' && chip.prompt.state !== 'hidden';
  const press = (chip: Chip, on: boolean): void => {
    chip.el.toggleAttribute('data-pressed', on);
  };

  const create = (prompt: ActionPrompt): Chip => {
    const button = make('button', 'xb-chip xb-glass');
    button.type = 'button';
    const key = make('span', 'xb-key');
    key.setAttribute('aria-hidden', 'true');
    const icon = make('span', 'xb-chip__icon');
    const label = make('span', 'xb-chip__label');
    button.append(key, icon, label);
    const chip: Chip = { el: button, key, icon, label, prompt, iconName: undefined };
    // a click must not leave the keyboard focus on the chip: Space would then press it a second time
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', () => {
      wake();
      if (usable(chip)) options.onAction(chip.prompt.id, 'pointer');
    });
    return chip;
  };

  /** Bring a chip in line with its prompt; true if whether it can be used changed. */
  const apply = (chip: Chip, prompt: ActionPrompt, index: number, fresh: boolean): boolean => {
    const before = chip.prompt.state ?? 'ready';
    const state = prompt.state ?? 'ready';
    if (chip.label.textContent !== prompt.label) {
      chip.label.textContent = prompt.label;
      if (!fresh && !still() && state !== 'hidden') {
        chip.label.animate([{ opacity: 0, transform: `translateY(${RISE - 1}px)` }, { opacity: 1, transform: 'translateY(0)' }], { duration: FAST, easing: EASE });
      }
    }
    const cap = prompt.key?.cap ?? '';
    if (chip.key.textContent !== cap) chip.key.textContent = cap;
    chip.key.hidden = !cap;
    chip.el.toggleAttribute('data-bare', !cap);
    if (chip.iconName !== prompt.icon) {
      chip.iconName = prompt.icon;
      chip.icon.innerHTML = prompt.icon ? iconSvg(prompt.icon) : '';
    }
    chip.el.dataset.state = state;
    chip.el.dataset.thumb = prompt.thumb ?? 'right';
    // (not the `disabled` attribute: a chip that goes dim for a moment would drop the keyboard focus)
    chip.el.setAttribute('aria-disabled', String(state === 'dim' || state === 'hidden'));
    // sideways on a touch screen the right thumb's prompts run from the corner inwards
    chip.el.style.setProperty('--xb-order', String(100 - index));
    if (prompt.key) chip.el.setAttribute('aria-keyshortcuts', prompt.key.code.replace(/^(Key|Digit)/, ''));
    else chip.el.removeAttribute('aria-keyshortcuts');
    chip.prompt = prompt;
    return fresh || (before === 'dim' || before === 'hidden') !== (state === 'dim' || state === 'hidden');
  };

  const update = (next: ActionPrompt[]): void => {
    const moving = !still() && el.isConnected && !el.hasAttribute('data-idle');
    // where everything stands before the change
    const was = new Map<Chip, DOMRect>();
    if (moving) {
      for (const chip of chips.values()) if (chip.prompt.state !== 'hidden') was.set(chip, chip.el.getBoundingClientRect());
    }

    let changed = false;
    const kept = new Set<string>();
    const fresh = new Set<Chip>();
    next.forEach((prompt, index) => {
      kept.add(prompt.id);
      let chip = chips.get(prompt.id);
      if (!chip) {
        chip = create(prompt);
        chips.set(prompt.id, chip);
        fresh.add(chip);
      }
      if (el.children[index] !== chip.el) el.insertBefore(chip.el, el.children[index] ?? null);
      if (apply(chip, prompt, index, fresh.has(chip))) changed = true;
    });
    const gone: Chip[] = [];
    for (const [id, chip] of chips) {
      if (kept.has(id)) continue;
      chips.delete(id);
      chip.el.remove();
      gone.push(chip);
      changed = true;
    }

    if (moving) {
      const box = el.getBoundingClientRect();
      const leave = (chip: Chip, from: DOMRect): void => {
        const ghost = chip.el.cloneNode(true) as HTMLElement;
        ghost.setAttribute('data-ghost', '');
        ghost.dataset.state = 'ready';
        ghost.setAttribute('aria-hidden', 'true');
        ghost.style.cssText = `left:${from.left - box.left}px;top:${from.top - box.top}px;width:${from.width}px;height:${from.height}px`;
        el.appendChild(ghost);
        const fade = ghost.animate([{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: `translateY(${RISE}px)` }], { duration: FAST, easing: EASE, fill: 'forwards' });
        fade.onfinish = fade.oncancel = () => ghost.remove();
      };
      for (const chip of gone) {
        const from = was.get(chip);
        if (from) leave(chip, from);
      }
      for (const chip of chips.values()) {
        const from = was.get(chip);
        const shown = chip.prompt.state !== 'hidden';
        if (from && !shown) leave(chip, from);
        else if (!from && shown) {
          // (no end value for opacity: it runs to whatever the chip's state gives it)
          chip.el.animate([{ opacity: 0, transform: `translateY(${RISE}px)` }, { transform: 'translateY(0)' }], { duration: MOVE, easing: EASE });
        } else if (from && shown) {
          const now = chip.el.getBoundingClientRect();
          const dx = from.left - now.left;
          const dy = from.top - now.top;
          if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
            chip.el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], { duration: MOVE, easing: EASE });
          }
        }
      }
    }
    // something new can be done, or no longer can: say so even if the bar had faded
    if (changed) wake();
  };

  // input brings the bar back; turning the view with the mouse held does not (the player is looking at the picture)
  const onMove = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.buttons === 0) wake();
  };
  const onDown = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse' || (event.target instanceof Node && el.contains(event.target))) wake();
  };
  const onAnyKey = (): void => wake();
  el.addEventListener('pointerover', (event) => {
    if (event.pointerType === 'mouse') hovered = true;
  });
  el.addEventListener('pointerout', (event) => {
    if (!(event.relatedTarget instanceof Node && el.contains(event.relatedTarget))) hovered = false;
  });
  window.addEventListener('pointermove', onMove, { capture: true, passive: true });
  window.addEventListener('pointerdown', onDown, { capture: true, passive: true });
  window.addEventListener('keydown', onAnyKey, { capture: true, passive: true });

  const byCode = (code: string): Chip | undefined => {
    for (const chip of chips.values()) if (chip.prompt.key?.code === code) return chip;
    return undefined;
  };
  const stopKeys = onKeys(0, {
    down: (event, code) => {
      const chip = byCode(code);
      if (!chip) return false;
      // (a key that can do nothing right now is still the game's: Space must not scroll the page)
      if (!usable(chip) || event.repeat) return true;
      press(chip, true);
      options.onAction(chip.prompt.id, 'key');
      return true;
    },
    up: (_event, code) => {
      const chip = byCode(code);
      if (chip) press(chip, false);
      return false;
    },
  });
  const onBlur = (): void => chips.forEach((chip) => press(chip, false));
  window.addEventListener('blur', onBlur);

  update(options.prompts);
  wake();

  return {
    el,
    update,
    wake,
    sleep,
    dispose() {
      cancelAnimationFrame(ticking);
      stopKeys();
      window.removeEventListener('pointermove', onMove, { capture: true });
      window.removeEventListener('pointerdown', onDown, { capture: true });
      window.removeEventListener('keydown', onAnyKey, { capture: true });
      window.removeEventListener('blur', onBlur);
      el.remove();
      layer.release();
    },
  };
}
