import { iconSvg } from './icons.ts';
import { make, useLayer } from './layer.ts';

export interface LookHintOptions {
  /** What it says. */
  label?: string;
  /** How far the view has to turn, in radians (sideways and up or down added together), before the hint leaves. Default 0.8. */
  turn?: number;
  /**
   * The localStorage key under which it is remembered that this player has looked around: the hint is then never
   * shown again. `null` remembers nothing. Default 'xb.hud.looked'.
   */
  remember?: string | null;
}

export interface LookHint {
  /** The hint's element, or null if this player has seen it before. */
  readonly el: HTMLElement | null;
  /** True once the player has looked around. */
  readonly done: boolean;
  /** Tell it where the view points now (radians); call as often as you like. */
  report(yaw: number, pitch: number): void;
  /** Take it away for good, as if the player had looked around. */
  dismiss(): void;
  dispose(): void;
}

const recall = (key: string | null): boolean => {
  if (!key) return false;
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
};

/**
 * The one-off prompt that the view can be turned by dragging, down to the table too. It sits over the action bar and
 * goes away for good once the view has been turned far enough.
 */
export function mountLookHint(root: HTMLElement, options: LookHintOptions = {}): LookHint {
  const remember = options.remember === undefined ? 'xb.hud.looked' : options.remember;
  if (recall(remember)) {
    return { el: null, done: true, report: () => undefined, dismiss: () => undefined, dispose: () => undefined };
  }

  const layer = useLayer(root);
  const el = make('div', 'xb-hint xb-glass');
  el.setAttribute('role', 'status');
  // with a mouse: the mouse, its left button held, then the ways the view goes; on a touch screen only the latter
  const icons = make('span', 'xb-hint__icons');
  const mouse = make('span');
  mouse.dataset.for = 'keys';
  mouse.innerHTML = iconSvg('mouse');
  const drag = make('span');
  drag.innerHTML = iconSvg('look');
  icons.append(mouse, drag);
  el.append(icons, make('span', 'xb-hint__label', options.label ?? '拖动转视角，往下拖能看桌面'));
  // above the action bar, whichever was mounted first
  layer.dock.prepend(el);

  const turn = options.turn ?? 0.8;
  let last: { yaw: number; pitch: number } | null = null;
  let turned = 0;
  let done = false;
  let released = false;
  const release = (): void => {
    if (released) return;
    released = true;
    el.remove();
    layer.release();
  };

  const dismiss = (): void => {
    if (done) return;
    done = true;
    if (remember) {
      try {
        localStorage.setItem(remember, '1');
      } catch {
        // (private windows: it will be shown again next time)
      }
    }
    el.setAttribute('data-leaving', '');
    window.setTimeout(release, 260);
  };

  return {
    el,
    get done() {
      return done;
    },
    report(yaw, pitch) {
      if (done) return;
      if (last) turned += Math.abs(yaw - last.yaw) + Math.abs(pitch - last.pitch);
      last = { yaw, pitch };
      if (turned >= turn) dismiss();
    },
    dismiss,
    dispose: release,
  };
}
