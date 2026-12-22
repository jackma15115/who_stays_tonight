/**
 * Which outfit of the new characters stands for an item of the old catalogue. The one place that says it: the table
 * (`match.ts`) and the menus' locker room read the same lines. Catalogue IDs, prices and saves are used as they are.
 *
 * The catalogue has five outfits for each character, `outfit_<character>_<slot>`; the new characters have up to three
 * lines beside their usual clothes. Slot 1 is those usual clothes. Slot 3 has no counterpart.
 */
export const OUTFIT_SLOTS: Readonly<Record<string, number>> = { cave: 2, socialite: 4, cos: 5 };
/** The lines in the order they are shown. */
export const OUTFIT_LINES: readonly string[] = Object.keys(OUTFIT_SLOTS);

/** The slot an outfit of the catalogue is sold under (0: not an outfit's ID). */
export const slotOf = (outfitId: string): number => Number(/^outfit_[a-z0-9]+_(\d+)$/.exec(outfitId)?.[1] ?? 0);

/** The line that stands for this item of the catalogue; null: their usual clothes. Whether it has been made is another matter (`wornBy`). */
export function dressOf(outfitId: string): string | null {
  const slot = slotOf(outfitId);
  return OUTFIT_LINES.find((line) => OUTFIT_SLOTS[line] === slot) ?? null;
}

const made = new Map<string, Promise<string[]>>();

/** The outfits a character has now, as its own folder says: more are being made, and nothing in the code has to know. */
export function outfitsOf(id: string): Promise<string[]> {
  let known = made.get(id);
  if (!known) {
    known = fetch(`/models/v2/${id}/manifest.json`)
      .then((answer) => {
        if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
        return answer.json() as Promise<{ outfits?: Record<string, unknown> }>;
      })
      .then((manifest) => Object.keys(manifest.outfits ?? {}));
    // (asked again the next time)
    known.catch(() => made.delete(id));
    made.set(id, known);
  }
  return known;
}

/**
 * What this character wears at the table for what the catalogue says they have on: the outfit, if there is one for
 * it and it has been made, else null for their usual clothes. An item of another character's is nobody's to wear.
 */
export async function wornBy(id: string, charId: string, outfitId: string): Promise<string | null> {
  if (!outfitId.startsWith(`outfit_${charId.slice(5)}_`)) return null;
  const line = dressOf(outfitId);
  if (!line) return null;
  return (await outfitsOf(id).catch((): string[] => [])).includes(line) ? line : null;
}
