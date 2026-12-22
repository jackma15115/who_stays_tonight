import { onKeys, type KeySpec } from './keys.ts';
import { make, useLayer } from './layer.ts';

export interface DevSeat {
  label: string;
  /** Picks this seat while the panel is open. */
  key?: KeySpec;
}

export interface DevAction {
  id: string;
  label: string;
  /** Does it at the picked seat while the panel is open. */
  key?: KeySpec;
}

export interface DevPanelOptions {
  seats: DevSeat[];
  /** The seat picked at first (default 0). */
  seat?: number;
  /** The developer picked a seat (by click or key; not called when `seat` is set from outside). */
  onSeat?: (seat: number) => void;
  actions: DevAction[];
  onAction: (seat: number, id: string) => void;
  /** Open from the start (default closed). */
  open?: boolean;
  /** It was opened or closed. While it is open its keys are its own: whatever else shows those keys should stop. */
  onToggle?: (open: boolean) => void;
  /** The key that opens and closes it (default the backquote key, shown by the tilde printed on it). */
  toggleKey?: KeySpec;
  title?: string;
  /** A line of small print under the buttons. */
  note?: string;
}

export interface DevPanel {
  readonly el: HTMLElement;
  readonly isOpen: boolean;
  /** The seat the buttons and keys act on. */
  seat: number;
  open(): void;
  close(): void;
  toggle(): void;
  dispose(): void;
}

/**
 * Controls that are not the player's: pick a seat, make it do something. Closed until its key is pressed, so the
 * picture shows none of it; while it is open its keys come before the action bar's.
 */
export function mountDevPanel(root: HTMLElement, options: DevPanelOptions): DevPanel {
  const layer = useLayer(root);
  const toggleKey = options.toggleKey ?? { code: 'Backquote', cap: '~' };
  let seat = Math.min(Math.max(options.seat ?? 0, 0), options.seats.length - 1);

  const el = make('section', 'xb-panel xb-glass');
  el.setAttribute('aria-label', options.title ?? '调试');
  el.hidden = !options.open;

  const head = make('div', 'xb-panel__head');
  // (also a button: a touch screen has no backquote key)
  const aside = make('button', 'xb-panel__aside');
  aside.type = 'button';
  const toggleCap = make('span', 'xb-key', toggleKey.cap);
  toggleCap.toggleAttribute('data-glyph', !/^[0-9A-Za-z\u4e00-\u9fff]/.test(toggleKey.cap));
  aside.append(toggleCap, make('span', '', '收起'));
  aside.addEventListener('click', () => close());
  head.append(make('span', 'xb-panel__title', options.title ?? '调试'), aside);

  const seats = make('div', 'xb-seg');
  seats.setAttribute('role', 'group');
  seats.setAttribute('aria-label', '座位');
  const seatButtons = options.seats.map((item, index) => {
    const button = make('button', 'xb-seg__item');
    button.type = 'button';
    if (item.key) button.append(make('span', 'xb-key', item.key.cap));
    button.append(make('span', '', item.label));
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', () => choose(index));
    seats.appendChild(button);
    return button;
  });
  const pick = (index: number): void => {
    seat = index;
    seatButtons.forEach((button, k) => button.setAttribute('aria-pressed', String(k === seat)));
  };
  pick(seat);
  const choose = (index: number): void => {
    if (index === seat) return;
    pick(index);
    options.onSeat?.(index);
  };

  const grid = make('div', 'xb-grid');
  const flash = (button: HTMLElement): void => {
    button.setAttribute('data-flash', '');
    window.setTimeout(() => button.removeAttribute('data-flash'), 140);
  };
  const actionButtons = options.actions.map((item) => {
    const button = make('button', 'xb-btn');
    button.type = 'button';
    if (item.key) button.append(make('span', 'xb-key', item.key.cap));
    button.append(make('span', '', item.label));
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', () => options.onAction(seat, item.id));
    grid.appendChild(button);
    return button;
  });

  el.append(head, make('div', 'xb-panel__label', '座位'), seats, make('div', 'xb-panel__label', '让这个座位'), grid);
  if (options.note) el.append(make('p', 'xb-panel__note', options.note));
  layer.corner.appendChild(el);

  const set = (on: boolean): void => {
    if (el.hidden === !on) return;
    el.hidden = !on;
    options.onToggle?.(on);
  };
  const open = (): void => set(true);
  const close = (): void => set(false);
  const toggle = (): void => set(el.hidden);

  const stopKeys = onKeys(10, {
    down: (event, code) => {
      if (code === toggleKey.code) {
        if (!event.repeat) toggle();
        return true;
      }
      if (el.hidden) return false;
      const seatAt = options.seats.findIndex((item) => item.key?.code === code);
      if (seatAt >= 0) {
        choose(seatAt);
        return true;
      }
      const actionAt = options.actions.findIndex((item) => item.key?.code === code);
      if (actionAt < 0) return false;
      if (!event.repeat) {
        flash(actionButtons[actionAt]);
        options.onAction(seat, options.actions[actionAt].id);
      }
      return true;
    },
  });

  return {
    el,
    get isOpen() {
      return !el.hidden;
    },
    get seat() {
      return seat;
    },
    set seat(index: number) {
      if (index >= 0 && index < options.seats.length) pick(index);
    },
    open,
    close,
    toggle,
    dispose() {
      stopKeys();
      el.remove();
      layer.release();
    },
  };
}
