// Puts the usual clothes of a trial into the character's own spec: node pipeline/outfits/usual_in.mjs <id> …
// (then: bash captures/wip/faces/build.sh <id>)
import fs from 'node:fs';
const KEYS = ['garments', 'remove', 'dyes', 'tailor', 'surfaces', 'fit', 'tuck', 'decimate', 'tints', 'bare_arms', 'props'];
for (const id of process.argv.slice(2)) {
  const path = `pipeline/characters/${id}.json`;
  const spec = JSON.parse(fs.readFileSync(path, 'utf8'));
  const trial = JSON.parse(fs.readFileSync(`pipeline/outfits/trial/p4_${id}_usual.json`, 'utf8'));
  const changed = KEYS.filter((key) => key in trial && JSON.stringify(trial[key]) !== JSON.stringify(spec[key]));
  for (const key of changed) spec[key] = trial[key];
  fs.writeFileSync(path, `${JSON.stringify(spec, null, 2)}\n`);
  console.log(id, 'taken over:', changed.join(', ') || 'nothing');
}
