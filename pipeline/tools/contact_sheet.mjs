// Contact sheet of MakeHuman asset thumbnails, to choose assets by eye.
//   node pipeline/tools/contact_sheet.mjs <mpfb data dir> <subdir> <out.png> [filter]
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const [dataDir, subdir, outPath, filter = ''] = process.argv.slice(2);
if (!dataDir || !subdir || !outPath) {
  console.error('usage: contact_sheet.mjs <mpfb data dir> <subdir> <out.png> [filter]');
  process.exit(1);
}

const CELL = 150;
const LABEL = 22;
const COLS = 8;

const root = path.join(dataDir, subdir);
const entries = [];
for (const folder of fs.readdirSync(root).sort()) {
  if (filter && !new RegExp(filter, 'i').test(folder)) continue;
  const dir = path.join(root, folder);
  if (!fs.statSync(dir).isDirectory()) continue;
  const thumb = fs.readdirSync(dir).find((f) => f.endsWith('.thumb'));
  if (thumb) entries.push({ folder, file: path.join(dir, thumb) });
}

const rows = Math.ceil(entries.length / COLS);
const composites = [];
for (const [i, entry] of entries.entries()) {
  const left = (i % COLS) * CELL;
  const top = Math.floor(i / COLS) * (CELL + LABEL);
  const image = await sharp(entry.file)
    .resize(CELL, CELL, { fit: 'contain', background: '#808080' })
    .flatten({ background: '#808080' })
    .png()
    .toBuffer();
  composites.push({ input: image, left, top });
  const text = entry.folder.replace(/[<&>]/g, '').slice(0, 24);
  const label = Buffer.from(
    `<svg width="${CELL}" height="${LABEL}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#111"/><text x="3" y="15" font-family="Arial" font-size="11" fill="#fff">${text}</text></svg>`,
  );
  composites.push({ input: label, left, top: top + CELL });
}

await sharp({ create: { width: COLS * CELL, height: Math.max(1, rows) * (CELL + LABEL), channels: 3, background: '#202020' } })
  .composite(composites)
  .png()
  .toFile(outPath);
console.log(`${entries.length} thumbnails -> ${outPath}`);
