// Where the lips and the eye area sit in the MakeHuman skin layout (every skin shares it).
// Read off a CC0 made-up skin that marks them in flat colours, written once as a small mask:
//   R lips, G the lid and socket around each eye, B the eye opening (its rim shows as the lash line).
//
//   node pipeline/tools/make_face_masks.mjs <mpfb user data dir> [out.png]
import path from 'node:path';
import sharp from 'sharp';

const [dataDir, outPath = 'pipeline/assets/face_masks.png'] = process.argv.slice(2);
if (!dataDir) {
  console.error('usage: make_face_masks.mjs <mpfb user data dir> [out.png]');
  process.exit(1);
}
const SIZE = 2048; // the source skin's own size: the face texture is painted denser than the body's
const source = path.join(dataDir, 'skins', 'toigo_light_skin_with_makeup', 'young_lightskinned_female_diffuse3.png');
const px = await sharp(source).resize(SIZE, SIZE).removeAlpha().raw().toBuffer();
const out = Buffer.alloc(SIZE * SIZE * 3);
// the face island; forehead towards -x, chin towards +x
const FACE = { x0: 1520, x1: 2020, y0: 720, y1: 1360 };
for (let y = FACE.y0; y < FACE.y1; y += 1) {
  for (let x = FACE.x0; x < FACE.x1; x += 1) {
    const i = (y * SIZE + x) * 3;
    const r = px[i];
    const g = px[i + 1];
    const b = px[i + 2];
    if (r > 150 && g < 105 && b < 115 && r - g > 80) out[i] = 255;
    else if (r + g + b < 250 && b >= r) out[i + 2] = 255;
    else if (b > r + 8 && b > 110) out[i + 1] = 255;
  }
}
await sharp(out, { raw: { width: SIZE, height: SIZE, channels: 3 } }).png({ compressionLevel: 9 }).toFile(outPath);
console.log('wrote', outPath);
