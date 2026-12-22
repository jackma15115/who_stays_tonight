// Paints a built garment again after a change of "tailor" keys alone; no Blender, about 20 seconds.
//   node pipeline/outfits/retailor.mjs p4_<who>_<usual|cave|soc|cos>     the trial, from make_p4_specs.mjs
//   node pipeline/outfits/retailor.mjs <who>                             the character's own clothes, from pipeline/characters/<who>.json
//   node pipeline/outfits/retailor.mjs <who>.<cave|socialite|cos>        an official outfit, from pipeline/characters/outfits/
//   … --keys       only writes the keys into the kept build (before `p4.sh <name> <legs> props`)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const [name, only] = process.argv.slice(2);
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const run = (...args) => execFileSync('node', args, { encoding: 'utf8', maxBuffer: 1 << 26 });
const trial = name.startsWith('p4_');
if (trial) run('pipeline/outfits/make_p4_specs.mjs', name);
const [base, outfit] = name.split('.');
const spec = read(trial ? `pipeline/outfits/trial/${name}.json` : outfit ? `pipeline/characters/outfits/${name}.json` : `pipeline/characters/${name}.json`);
const build = trial ? `captures/outfits/p4/build/${name}` : `captures/characters/${name}`;
for (const file of ['manifest.json', 'manifest.build.json']) {
  if (!fs.existsSync(`${build}/${file}`)) continue;
  const manifest = read(`${build}/${file}`);
  manifest.tailor = { ...manifest.tailor, ...spec.tailor };
  fs.writeFileSync(`${build}/${file}`, JSON.stringify(manifest, null, 2));
}
if (only === '--keys') process.exit(0); // the pieces are made next, and the web build with them
const out = trial ? [build, `client/public/models/v2/trial_${name}`, '--standalone'] : [build, `client/public/models/v2/${base}`, ...(outfit ? ['--base', `captures/characters/${base}`] : [])];
const keep = trial ? ['outfit.json', 'legs.json'].map((file) => [`${out[1]}/${file}`, fs.existsSync(`${out[1]}/${file}`) && fs.readFileSync(`${out[1]}/${file}`)]) : [];
const log = run('pipeline/tools/optimize_glb.mjs', ...out);
for (const [file, was] of keep) if (was) fs.writeFileSync(file, was);
console.log(log.split('\n').filter((line) => /WARNING|Error|^outfit|tailor|painted|KB/i.test(line)).map((line) => line.slice(0, 220)).join('\n'));
