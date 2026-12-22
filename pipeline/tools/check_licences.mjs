// Lists every MakeHuman asset the character specs use with the licence its own file states and the
// licence its pack index states. An asset is clear only when it is CC0 everywhere it says anything.
//   node pipeline/tools/check_licences.mjs <mpfb user data dir> [spec dir]
import fs from 'node:fs';
import path from 'node:path';

const [dataDir, specDir = 'pipeline/characters'] = process.argv.slice(2);
if (!dataDir) {
  console.error('usage: check_licences.mjs <mpfb user data dir> [spec dir]');
  process.exit(1);
}
const index = new Map();
for (const file of fs.readdirSync(path.join(dataDir, 'packs'))) {
  const pack = JSON.parse(fs.readFileSync(path.join(dataDir, 'packs', file), 'utf8'));
  for (const [name, entry] of Object.entries(pack)) index.set(name, { pack: file.replace('.json', ''), licence: entry.license ?? '?', author: entry.author ?? '' });
}
const KINDS = { skin: 'skins', hair: 'hair', eyebrows: 'eyebrows', eyelashes: 'eyelashes', eyes: 'eyes', teeth: 'teeth', tongue: 'tongue' };
const used = new Map(); // "dir/asset" -> character ids
for (const file of fs.readdirSync(specDir).filter((f) => f.endsWith('.json'))) {
  const spec = JSON.parse(fs.readFileSync(path.join(specDir, file), 'utf8'));
  const add = (dir, asset) => asset && (used.get(`${dir}/${asset}`) ?? used.set(`${dir}/${asset}`, []).get(`${dir}/${asset}`)).push(spec.id);
  for (const [key, dir] of Object.entries(KINDS)) add(dir, spec[key]);
  for (const garment of spec.garments ?? []) add('clothes', garment.asset);
}
const cc0 = (text) => /^cc-?0$/i.test(text.trim());
let unclear = 0;
const oneSided = []; // CC0 where a licence is stated, but stated in one place only
for (const [key, ids] of [...used].sort()) {
  const [dir, asset] = key.split('/');
  const folder = path.join(dataDir, dir, asset);
  let header = '';
  let released = false;
  if (fs.existsSync(folder)) {
    for (const file of fs.readdirSync(folder).filter((f) => /\.(mhclo|mhmat|proxy)$/.test(f))) {
      const text = fs.readFileSync(path.join(folder, file), 'utf8').slice(0, 4000);
      const line = text.match(/^#?\s*licen[sc]e:?\s+(.+)$/im);
      if (line && !header) header = line[1].replace(/\(.*$/, '').trim();
      if (/explicitly released as CC0/i.test(text)) released = true;
    }
  }
  const stated = header || (released ? 'CC0' : '');
  const listed = index.get(asset);
  const clear = (stated ? cc0(stated) : Boolean(listed)) && (listed ? cc0(listed.licence) : cc0(stated));
  if (!clear) unclear += 1;
  else if (!stated || !listed) oneSided.push(`${key} (${stated ? 'file only' : 'index only'})`);
  console.log(`${clear ? 'ok     ' : 'UNCLEAR'} ${key.padEnd(48)} file: ${(stated || '-').padEnd(8)} index: ${(listed ? `${listed.licence} (${listed.pack}, ${listed.author})` : '-').padEnd(44)} ${ids.join(', ')}`);
}
if (unclear) console.log(`${unclear} asset(s) not clearly CC0`);
else if (oneSided.length) console.log(`no asset states a licence other than CC0; CC0 is stated in one place only for: ${oneSided.join(', ')}`);
else console.log('all assets are CC0 in their file and in their pack index');
process.exit(unclear ? 1 : 0);
