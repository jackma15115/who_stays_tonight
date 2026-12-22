// node pipeline/outfits/keep_hair.mjs <id> <set>, then the web step: node pipeline/tools/optimize_glb.mjs captures/characters/<id>.<set> client/public/models/v2/<id> --base captures/characters/<id>
// Needed after build_outfit.sh for a set with shape_keys (tony.cos): the build marks no part "same", so the hair, grown again to the byte
// nearly alike, was written into the set's folder (+170 KB).
// keep_hair.mjs <id> <set>: a set that wears the character's hair style takes the character's hair files and is told so
// (outfit.same), as the faces worker's roll-out did, so that the web step names the character's hair instead of writing it again
import fs from 'node:fs';
const [id, set] = process.argv.slice(2);
const base = `captures/characters/${id}`, dir = `captures/characters/${id}.${set}`;
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const now = read(`${base}/manifest.json`), m = read(`${dir}/manifest.json`);
const mine = now.parts.find((p) => p.slot === 'hair'), theirs = m.parts.find((p) => p.slot === 'hair');
if (!mine || !theirs || theirs.file !== mine.file) { console.log('not the character\'s style:', theirs?.file, mine?.file); process.exit(1); }
console.log('hair bytes', fs.statSync(`${dir}/${theirs.file}`).size, '->', fs.statSync(`${base}/${mine.file}`).size, 'tint', m.tints?.hair, now.tints?.hair);
m.parts = m.parts.map((p) => (p.slot === 'hair' ? { ...mine } : p));
if (m.tints?.hair !== undefined || now.tints?.hair !== undefined) m.tints = { ...(m.tints ?? {}), hair: now.tints?.hair };
for (const f of [mine.file, now.scalpMask, now.shadeMask, now.hairEdge?.file].filter(Boolean)) fs.copyFileSync(`${base}/${f}`, `${dir}/${f}`);
for (const k of ['scalpMask', 'shadeMask', 'hairEdge', 'hairFinish']) { if (now[k] !== undefined) m[k] = now[k]; else delete m[k]; }
m.outfit.same = [...new Set([...(m.outfit.same ?? []), 'hair'])];
fs.writeFileSync(`${dir}/manifest.json`, JSON.stringify(m));
console.log('same', m.outfit.same.join(','));
