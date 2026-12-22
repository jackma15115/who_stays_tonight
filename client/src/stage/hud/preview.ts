import { onKeys } from './keys.ts';
import { mountStageHud, type PlayerAction, type StageHud, type StageHudOptions, type StageTable, type TableState } from './stageHud.ts';

/**
 * The interface over the running stage page, before the demo itself mounts it: for looking at it and for screenshots.
 * In the page's console, or in a capture snippet:
 *
 *   const { mountPreview } = await import('/src/stage/hud/preview.ts');
 *   const hud = mountPreview();            // also window.__hud
 *
 * It drives the real table through the demo's `window.__stage.controls` (the cards really go up and down), hides the
 * demo's old line of text and keeps the demo's old keys from acting a second time. On a page without those controls
 * it runs on a made-up table. Not needed once the demo mounts the interface itself.
 */

export interface PreviewOptions extends StageHudOptions {
  /** Automated browsers get the page's "no backdrop blur" rule; true takes it out so the glass is seen as players see it. */
  blur?: boolean;
}

/** A table that only exists in memory: five cards, every gesture takes a second. */
function madeUpTable(): StageTable {
  const listeners = new Set<(state: TableState) => void>();
  let holding = true;
  let cards = 5;
  let busy = false;
  const state = (): TableState => ({
    holdingCards: holding,
    cards,
    can: { raise: !busy && !holding && cards > 0, lower: !busy && holding, play: !busy && holding && cards > 0, slam: !busy, phone: !busy },
  });
  const tell = (): void => listeners.forEach((listener) => listener(state()));
  return {
    state,
    perform(action: PlayerAction) {
      if (!state().can[action]) return false;
      if (action === 'raise') holding = true;
      else if (action === 'lower') holding = false;
      else if (action === 'play') cards -= 1;
      busy = true;
      tell();
      window.setTimeout(() => {
        busy = false;
        tell();
      }, 1000);
      return true;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function mountPreview(options: PreviewOptions = {}): StageHud {
  const root = document.getElementById('root') ?? document.body;
  const table = (window as { __stage?: { controls?: StageTable } }).__stage?.controls ?? madeUpTable();

  // the old hint line
  for (const child of Array.from(root.children)) {
    if (child instanceof HTMLElement && child.textContent?.startsWith('拖动看四周')) child.style.display = 'none';
  }
  if (options.blur) {
    for (const style of Array.from(document.head.querySelectorAll('style'))) {
      if (style.textContent?.includes('backdrop-filter: none !important')) style.remove();
    }
  }
  // the old key handling: whatever the interface does not take is kept from it
  onKeys(-100, { down: (_event, code) => /^(Space|Digit[0-7]|Key[AQWE])$/.test(code) });
  // (and Space on a focused button, which the interface leaves to the browser, is kept from it without being cancelled)
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.code === 'Space' && event.target instanceof HTMLElement && event.target.closest('button')) event.stopPropagation();
    },
    true,
  );

  return mountStageHud(root, table, { remember: null, ...options });
}
