import './tokens.css';
import './hud.css';

/** What the player is using: a keyboard (key caps are shown) or a touch screen (tiles under the thumbs). */
export type InputMode = 'keys' | 'touch';

/** The overlay everything in the interface is put on. One per root, shared by whatever is mounted there. */
export interface HudLayer {
  readonly el: HTMLElement;
  /** Bottom centre: prompts for the player. */
  readonly dock: HTMLElement;
  /** Top right: panels. */
  readonly corner: HTMLElement;
  readonly input: InputMode;
  /** Fix the input mode, or let it follow the device and whatever was used last ('auto', the default). */
  setInput(mode: InputMode | 'auto'): void;
  /** Take the whole interface off the picture, or put it back. Keys keep working. */
  show(on?: boolean): void;
  /** Give the layer back: it is removed once nothing mounted on it is left. */
  release(): void;
}

interface Shared extends HudLayer {
  uses: number;
  close: () => void;
}

const layers = new WeakMap<HTMLElement, Shared>();

/** Shorthand for a new element with a class and, if given, text. */
export function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

/** True where the player asked for less motion. */
export function still(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * The interface layer of `root`: made on first use, shared after that. `root` has to be a positioned box the size of
 * the picture (it is made `position: relative` if it is not positioned at all).
 */
export function useLayer(root: HTMLElement): HudLayer {
  const known = layers.get(root);
  if (known) {
    known.uses += 1;
    return known;
  }
  if (getComputedStyle(root).position === 'static') root.style.position = 'relative';

  const el = make('div', 'xb-ui xb-layer');
  const corner = make('div', 'xb-corner');
  const dock = make('div', 'xb-dock');
  el.append(corner, dock);
  root.appendChild(el);

  const touchFirst = typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches;
  let fixed: InputMode | null = null;
  let seen: InputMode = touchFirst ? 'touch' : 'keys';
  const apply = (): void => {
    el.dataset.input = fixed ?? seen;
  };
  apply();

  // whatever was used last decides: a finger brings the tiles, a mouse or a key the key caps
  const onPointer = (event: PointerEvent): void => {
    seen = event.pointerType === 'mouse' ? 'keys' : 'touch';
    apply();
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Shift' || event.key === 'Control' || event.key === 'Alt' || event.key === 'Meta') return;
    seen = 'keys';
    apply();
  };
  window.addEventListener('pointerdown', onPointer, { capture: true, passive: true });
  window.addEventListener('keydown', onKey, { capture: true, passive: true });

  const layer: Shared = {
    el,
    dock,
    corner,
    uses: 1,
    get input() {
      return fixed ?? seen;
    },
    setInput(mode) {
      fixed = mode === 'auto' ? null : mode;
      apply();
    },
    show(on = true) {
      el.toggleAttribute('data-off', !on);
    },
    release() {
      layer.uses -= 1;
      if (layer.uses <= 0) layer.close();
    },
    close() {
      window.removeEventListener('pointerdown', onPointer, { capture: true });
      window.removeEventListener('keydown', onKey, { capture: true });
      el.remove();
      layers.delete(root);
    },
  };
  layers.set(root, layer);
  return layer;
}
