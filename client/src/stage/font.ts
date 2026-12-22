/**
 * The game's own letters: Noto Sans SC, cut down to the characters the game uses (`pipeline/fonts/cut.py`), one file with every
 * weight from 400 to 900. The face is declared in `base.css` as "Office Sans". What it has not (a name that a player typed)
 * comes from the machine's own fonts, one character at a time.
 */
export const SANS = '"Office Sans", "Noto Sans SC", "PingFang SC", "HarmonyOS Sans SC", "MiSans", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif';

/**
 * A canvas's font string for what is written in the room, on the cards and on the phones. All of that was laid out in Microsoft
 * YaHei, which on the same size is a little larger and, in bold, stronger: this gives our letters the same presence.
 */
export const lettering = (size: number, weight: string | number = ''): string => `${weight === 'bold' || Number(weight) >= 600 ? 800 : 420} ${+(size * 1.03).toFixed(2)}px ${SANS}`;
/** How far down such letters go to stand where they were laid out, in parts of the size, by the canvas's `textBaseline`. */
export const SIT = { middle: -0.085, alphabetic: 0.044 };

/** Code, logs and numbers on the office's screens: JetBrains Mono, cut down. Laid out in Consolas, whose letters are a little narrower. */
export const MONO = '"Office Mono", Consolas, "Cascadia Mono", Menlo, "Office Sans", monospace';
export const typed = (size: number, weight: string | number = ''): string => `${weight === 'bold' ? 700 : weight || 400} ${+(size * 0.92).toFixed(2)}px ${MONO}`;
/** The marker on the whiteboard: LXGW Marker Gothic, only the characters that are written there. */
export const HAND = '"Office Hand", "Office Sans", sans-serif';

/** A line that takes this long to bring 0.3 MB brings the room much later still. */
const PATIENCE = 12_000;

let there: Promise<void> | null = null;

/**
 * Settles when the letters can be drawn. A canvas keeps what was drawn on it, so whatever writes on one waits for this; the
 * page does not, it changes over by itself. When the file does not come the machine's fonts are used.
 */
export function fontReady(): Promise<void> {
  const load = (font: string, sign: string): Promise<unknown> =>
    document.fonts.load(font, sign).catch((error: unknown) => {
      console.warn('[font] the machine\'s own is used', error);
    });
  there ??= Promise.race([
    Promise.all([load('700 16px "Office Sans"', '班'), load('400 16px "Office Mono"', '0'), load('400 16px "Office Hand"', '班')]).then(() => undefined),
    new Promise<void>((done) => window.setTimeout(done, PATIENCE)),
  ]);
  return there;
}
