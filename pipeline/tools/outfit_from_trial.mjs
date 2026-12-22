// Makes the official overlay of an outfit from a finished trial, and prints the command that builds it.
//   node pipeline/tools/outfit_from_trial.mjs <trial name> [<character>.<name>]
//     p4_xiao_tang_cos              pass 4: the trial is an overlay already; only its name changes
//     p3_lao_zhou_cave              pass 3: the trial is a whole character of its day; only what is worn is taken over
//   -> pipeline/characters/outfits/<character>.<name>.json    (an overlay that is there is kept as <file>.before)
// The name comes from the trial's own ending when it is not given: cave -> cave, soc -> socialite, cos -> cos.
import fs from 'node:fs';
import path from 'node:path';

const [trial, wanted] = process.argv.slice(2);
if (!trial) throw new Error('usage: outfit_from_trial.mjs <trial name> [<character>.<name>]');
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const pass = trial.split('_')[0];
const source = read(`pipeline/outfits/trial/${trial}.json`);
const [, who, kind] = trial.match(/^p\d+_(.+)_([a-z]+)$/) ?? [];
const base = source.base ?? who;
const id = wanted ?? `${base}.${{ cave: 'cave', soc: 'socialite', cos: 'cos' }[kind] ?? kind}`;
const character = read(`pipeline/characters/${base}.json`);

let overlay;
if (source.base) {
  overlay = { ...source, outfit: id };
} else {
  // a pass-3 trial carries the character's old face, body and hair: none of that may come back
  const made = read(`captures/outfits/${pass}/build/${trial}/outfit.json`);
  overlay = { base, outfit: id, garments: source.garments };
  for (const key of ['dyes', 'fit', 'tuck']) if (source[key]) overlay[key] = source[key];
  const slots = new Set(source.garments.map((garment) => garment.slot));
  const tints = Object.fromEntries(Object.entries(source.tints ?? {}).filter(([slot]) => slots.has(slot)));
  if (Object.keys(tints).length) overlay.tints = tints;
  const surfaces = Object.fromEntries(Object.entries(made.surfaces ?? {}).filter(([slot]) => slots.has(slot)));
  if (Object.keys(surfaces).length) overlay.surfaces = surfaces;
  if (source.rest_face && JSON.stringify(source.rest_face) !== JSON.stringify(character.rest_face)) console.log(`the trial's rest_face is left out (the character's own is newer): ${JSON.stringify(source.rest_face)}`);
  overlay.legs = made.legs ?? 'apart';
  if (made.recipe?.length) overlay.props = made.recipe;
}
for (const [slot, asset] of (character.garments ?? []).map((garment) => [garment.slot, garment.asset])) {
  if (slot === 'eyewear' && !overlay.garments.some((garment) => garment.slot === slot)) console.log(`note: ${base} wears glasses (${asset}); this outfit has none`);
}
const file = `pipeline/characters/outfits/${id}.json`;
if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.before`);
fs.writeFileSync(file, `${JSON.stringify(overlay, null, 2)}\n`);
const poses = path.posix.join('captures/outfits', pass, 'poses', `${trial}.json`);
console.log(`wrote ${file}`);
if (overlay.props?.length && !fs.existsSync(poses)) console.log(`no poses at ${poses}: read them first (pipeline/outfits/pose_dump.mjs)`);
console.log(`next: bash pipeline/tools/build_outfit.sh ${file}${overlay.props?.length ? ` ${poses}` : ''}`);
