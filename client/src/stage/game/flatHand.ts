/**
 * Whether the player's own cards are shown flat along the bottom of the picture (big faces, a tap to choose) instead of in the hand
 * at the table: on by default on a touch phone, off on a computer, kept in the browser once switched. No import of the stage here:
 * the menus use it too.
 */
const KEY = 'ol_flat_hand';

const touchPhone = (): boolean => new URLSearchParams(location.search).has('touch') || matchMedia('(hover: none) and (pointer: coarse)').matches;

const read = (): boolean | null => {
  try {
    const kept = localStorage.getItem(KEY);
    return kept === '1' ? true : kept === '0' ? false : null;
  } catch {
    return null;
  }
};

class FlatHand {
  private kept = read();
  private readonly listeners = new Set<() => void>();

  readonly on = (): boolean => this.kept ?? touchPhone();

  readonly toggle = (): void => {
    this.kept = !this.on();
    try {
      localStorage.setItem(KEY, this.kept ? '1' : '0');
    } catch {
      /* (private windows: it lasts as long as the page) */
    }
    this.listeners.forEach((listener) => listener());
  };

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}

export const flatHand = new FlatHand();
