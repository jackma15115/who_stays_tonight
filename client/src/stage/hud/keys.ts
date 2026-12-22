/** A physical key: `code` as in KeyboardEvent.code (layout-independent), `cap` what is printed on its key cap. */
export interface KeySpec {
  code: string;
  cap: string;
}

/** Answers true when it used the key: the key then goes no further (not to the page, not to anything below). */
export type KeyHandler = (event: KeyboardEvent, code: string) => boolean;

interface Entry {
  priority: number;
  down?: KeyHandler;
  up?: KeyHandler;
}

const entries: Entry[] = [];

/**
 * Not a game key: typing into a field, and Space or Enter on a button that has the keyboard focus (that works the
 * button, the browser's own way).
 */
const elsewhere = (event: KeyboardEvent): boolean => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
  return (event.code === 'Space' || event.code === 'Enter') && target.closest('button, a[href], [role="button"]') !== null;
};

/** The number pad's digits count as the digit row's. */
const codeOf = (event: KeyboardEvent): string => event.code.replace(/^Numpad(\d)$/, 'Digit$1');

const dispatch =
  (kind: 'down' | 'up') =>
  (event: KeyboardEvent): void => {
    // (key combinations belong to the browser)
    if (event.ctrlKey || event.metaKey || event.altKey || elsewhere(event)) return;
    const code = codeOf(event);
    for (const entry of [...entries]) {
      if (!entry[kind]?.(event, code)) continue;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
  };
const onDown = dispatch('down');
const onUp = dispatch('up');

/**
 * Listen for keys. All of the interface's key handling goes through here, so one piece can take a key before another:
 * the handler with the higher `priority` is asked first, and the first to answer true has the key.
 * Returns the function that stops listening.
 */
export function onKeys(priority: number, handler: { down?: KeyHandler; up?: KeyHandler }): () => void {
  const entry: Entry = { priority, ...handler };
  if (!entries.length) {
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('keyup', onUp, true);
  }
  entries.push(entry);
  entries.sort((a, b) => b.priority - a.priority);
  return () => {
    const at = entries.indexOf(entry);
    if (at >= 0) entries.splice(at, 1);
    if (!entries.length) {
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('keyup', onUp, true);
    }
  };
}
