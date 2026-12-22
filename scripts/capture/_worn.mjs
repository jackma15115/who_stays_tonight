// Lets a check seat characters in their outfits: "--cast lao_zhou:cos,vivian,tony:cos,wang_jie".
//   const { ids, outfits } = parseCast(value);  await seatDressed(page, outfits, ids);  then open
//   ?stage&cast=<ids> and, once it runs, await confirmDressed(page, outfits);
// The stage measures an arm's sleeve once, when the puppet is made, and rests the arm by it. So the character has to
// be loaded in the outfit, as a match would do, not dressed at the table (`character.wear` on a seated puppet leaves
// the arms at the height of the clothes it was seated in). The demo page has no option for it; while a check asks for
// an outfit, the one line that loads the cast is changed on its way to the browser. Nothing on disk is touched.
import fs from 'node:fs';

export function parseCast(value) {
  const members = value.split(',').map((one) => one.split(':'));
  return { ids: members.map(([id]) => id).join(','), outfits: members.map(([, outfit]) => outfit ?? null) };
}

const LOADS = '.map((id) => Character.load(`/models/v2/${id}`))';

export async function seatDressed(page, outfits, ids) {
  if (!outfits.some(Boolean)) return;
  for (const [seat, id] of ids.split(',').entries()) {
    const manifest = `client/public/models/v2/${id}/manifest.json`;
    if (outfits[seat] && !JSON.parse(fs.readFileSync(manifest, 'utf8')).outfits?.[outfits[seat]]) {
      console.error(`${id} has no outfit "${outfits[seat]}" (${manifest})`);
      process.exit(2);
    }
  }
  await page.route(/\/stage\/demo\.ts/, async (route) => {
    const response = await route.fetch();
    const code = await response.text();
    if (!code.includes(LOADS)) throw new Error('stage/demo.ts loads its cast in another way now: mend scripts/capture/_worn.mjs');
    const dressed = `.map((id, seat) => Character.load(\`/models/v2/\${id}\`, { outfit: ${JSON.stringify(outfits)}[seat] }))`;
    await route.fulfill({ response, body: code.replace(LOADS, dressed) });
  });
}

/** Throws unless every seat wears what was asked for: a check that passes on the wrong clothes says nothing. */
export async function confirmDressed(page, outfits) {
  const worn = await page.evaluate(() => window.__stage.puppets.map((puppet) => puppet.character.outfit?.name ?? null));
  outfits.forEach((name, seat) => {
    if ((worn[seat] ?? null) !== name) throw new Error(`seat ${seat} wears ${worn[seat] ?? 'its own clothes'}, not ${name ?? 'its own clothes'}`);
  });
}
