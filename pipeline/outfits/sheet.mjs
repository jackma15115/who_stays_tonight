// Contact sheet of pictures with labels.
//   [RATIO=height/width] [CROP=x,y,w,h] node pipeline/outfits/sheet.mjs <out.png> <cell width> <columns> <label=file>...
// CROP cuts each picture first, in fractions of its size (0.15,0.12,0.7,0.42 is the chest-up part of preview_full.png).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(path.join(process.cwd(), 'package.json'));
const sharp = require('sharp');
const [outPath, cellArg, colsArg, ...pairs] = process.argv.slice(2);
const CELL = Number(cellArg);
const COLS = Number(colsArg);
const LABEL = 24;
const H = Math.round(CELL * Number(process.env.RATIO || 1));
const crop = process.env.CROP ? process.env.CROP.split(',').map(Number) : null;
const entries = pairs
  .map((p) => {
    const i = p.indexOf('=');
    return { label: p.slice(0, i), file: p.slice(i + 1) };
  })
  .filter((e) => fs.existsSync(e.file));
const rows = Math.ceil(entries.length / COLS);
const composites = [];
for (const [i, entry] of entries.entries()) {
  const left = (i % COLS) * CELL;
  const top = Math.floor(i / COLS) * (H + LABEL);
  let image = sharp(entry.file);
  if (crop) {
    const meta = await image.metadata();
    image = image.extract({ left: Math.round(crop[0] * meta.width), top: Math.round(crop[1] * meta.height), width: Math.round(crop[2] * meta.width), height: Math.round(crop[3] * meta.height) });
  }
  composites.push({ input: await image.resize(CELL, H, { fit: 'contain', background: '#1c1f27' }).flatten({ background: '#1c1f27' }).png().toBuffer(), left, top });
  const text = entry.label.replace(/[<&>]/g, '').slice(0, Math.floor(CELL / 6.4));
  composites.push({
    input: Buffer.from(`<svg width="${CELL}" height="${LABEL}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#111"/><text x="4" y="16" font-family="Arial" font-size="12" fill="#fff">${text}</text></svg>`),
    left,
    top: top + H,
  });
}
await sharp({ create: { width: COLS * CELL, height: Math.max(1, rows) * (H + LABEL), channels: 3, background: '#202020' } })
  .composite(composites)
  .png()
  .toFile(outPath);
console.log(`${entries.length} pictures -> ${outPath}`);
