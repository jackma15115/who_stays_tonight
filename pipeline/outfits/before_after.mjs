// The usual clothes before and after, beside the player and across the table, in one picture.
//   node pipeline/outfits/before_after.mjs <out.jpg> <name>=<near before>,<near after>,<across before>,<across after> [...]
// The four pictures are 1920 x 1080 from the player's seat (captures/wip/faces/outfits/worn.mjs table ...), the first two with the
// person in the second seat of the cast, the others in the third.
import sharp from 'sharp';

const [out, ...rows] = process.argv.slice(2);
const [W, H] = [760, 860];
const box = { near: { left: 0, top: 200, width: 760, height: 860 }, across: { left: 713, top: 235, width: 494, height: 559 } };
const tiles = [];
for (const [r, row] of rows.entries()) {
  const [name, files] = row.split('=');
  for (const [c, file] of files.split(',').entries()) {
    const input = await sharp(file).extract(c < 2 ? box.near : box.across).resize(W, H, { kernel: 'lanczos3' }).toBuffer();
    const [left, top] = [c * (W + 8) + (c > 1 ? 16 : 0), r * (H + 8)];
    tiles.push({ input, left, top });
    const text = `${name}  ${c % 2 ? '后' : '前'}`;
    tiles.push({ input: Buffer.from(`<svg width="260" height="52"><rect width="${text.length * 26 + 14}" height="46" fill="#0c0e13" fill-opacity="0.78"/><text x="14" y="34" font-family="Microsoft YaHei" font-size="27" fill="#d5d9df">${text}</text></svg>`), left, top });
  }
}
await sharp({ create: { width: 4 * W + 40, height: rows.length * (H + 8) - 8, channels: 3, background: '#3a3d44' } }).composite(tiles).jpeg({ quality: 91 }).toFile(out);
console.log(out);
