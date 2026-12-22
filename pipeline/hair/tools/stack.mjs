// Pictures one under the other:  node pipeline/hair/tools/stack.mjs <out.jpg> a.jpg b.jpg ...
import sharp from 'sharp';
const [out, ...files] = process.argv.slice(2);
const metas = await Promise.all(files.map((file) => sharp(file).metadata()));
let top = 0;
const layers = files.map((file, n) => ({ input: file, left: 0, top: (top += n ? metas[n - 1].height : 0) }));
await sharp({ create: { width: Math.max(...metas.map((m) => m.width)), height: top + metas.at(-1).height, channels: 3, background: '#000' } }).composite(layers).jpeg({ quality: 90 }).toFile(out);
console.log(out);
