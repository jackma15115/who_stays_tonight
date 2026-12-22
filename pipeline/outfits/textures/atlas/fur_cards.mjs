// Cards of soft fur: eight clumps side by side, each of single strands of their own length and lean that end in points.
// Between the strands the picture is clear (alpha), so the outline of a pelt is hair and not a row of blades.
//   node pipeline/outfits/textures/atlas/fur_cards.mjs <name> <base> <dark> <light> [seed] [--sleek]   -> fur_<name>.png, 1024 x 128
// `--sleek`: a combed, dense pelt (mink, a short winter coat): fine hairs of nearly one length lying one way, their tips a
// soft uneven brush instead of single points, quiet in colour, so the pelt's own bands and sheen are what one sees.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

// `--soft`: between the two: a pelt's own short coat, dense, its tips fine and uneven.
// Colours may be lists (`#50351f,#8e7355`): one strip of cards for each, under one another in one picture.
const soft = process.argv.includes('--soft');
const sleek = soft || process.argv.includes('--sleek');
const [name, bases, darks, lights, seed = '7'] = process.argv.slice(2).filter((v) => !v.startsWith('--'));
const COUNT = sleek ? 120 : 58;
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, b, t) => `rgb(${rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * t)).join(',')})`;
let state = Number(seed) * 7919;
const rand = () => ((state = (state * 1664525 + 1013904223) >>> 0) / 4294967296);
const [W, H, N] = [1024, 128, 8];
const w = W / N;
const strips = [];
for (const [row, base] of bases.split(',').entries()) {
const [dark, light] = [darks.split(',')[row], lights.split(',')[row]];
let defs = '';
let body = '';
for (let i = 0; i < N; i += 1) {
  const strands = [];
  for (let k = 0; k < COUNT; k += 1) {
    const at = sleek ? 0.05 + (0.9 * (k + rand() * 0.9)) / COUNT : 0.12 + (0.76 * (k + rand() * 0.9)) / 58;
    const long = sleek ? ((soft ? 0.5 : 0.7) + (soft ? 0.48 : 0.28) * rand()) * (soft ? 1 - 1.15 * Math.abs(at - 0.5) : 1 - 1.5 * Math.max(0, Math.abs(at - 0.5) - 0.22)) : (0.5 + 0.48 * rand()) * (1 - 0.55 * Math.abs(at - 0.5));
    strands.push({ at, long, order: rand() });
  }
  strands.sort((a, b) => a.order - b.order);
  strands.forEach(({ at, long }, k) => {
    const x = (i + at) * w;
    const lean = soft ? ((at - 0.5) * 0.25 + (rand() - 0.5) * 0.22) * w : sleek ? (rand() - 0.5) * 0.07 * w : ((at - 0.5) * 0.34 + (rand() - 0.5) * 0.2) * w;
    const tip = Math.min((i + 1) * w - 5, Math.max(i * w + 5, x + lean));
    const bow = (rand() - 0.5) * (sleek && !soft ? 0.05 : 0.14) * w;
    const y = 4 + long * (H - 10);
    const r = sleek ? 1.2 + 0.7 * rand() : 1.7 + 1.5 * rand();
    const from = sleek ? 1 + 10 * rand() + 90 * Math.max(0, Math.abs(at - 0.5) - 0.3) : 2 + 34 * rand() * rand() + 26 * Math.abs(at - 0.5); // roots at uneven heights: the card has no upper edge
    const half = (from + y) / 2;
    const tone = Math.max(0, Math.min(1, 0.05 + 0.85 * (k / (COUNT - 1)) + (rand() - 0.5) * 0.5)); // the last drawn lie on top: lightest
    const own = rand() < 0.4 ? mix(base, dark, 0.35 + 0.5 * rand()) : mix(base, light, tone * 0.5); // some strands of the undercoat show between the light ones
    const [root, end] = [mix(dark, base, 0.1 + 0.3 * tone), rand() < 0.3 ? mix(base, dark, 0.4 * rand()) : mix(base, light, tone * (0.55 + 0.45 * rand()))];
    if (sleek) {
      // one soft run from the undercoat to the tips; single hairs differ by a breath only
      const own_ = mix(base, rand() < 0.5 ? dark : light, (soft ? 0.4 : 0.16) * rand());
      defs += `<linearGradient id="g${i}_${k}" x1="0" y1="0" x2="0" y2="${H}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${mix(base, dark, soft ? 0.1 + 0.25 * rand() : 0.35)}"/><stop offset="0.5" stop-color="${own_}"/><stop offset="0.95" stop-color="${mix(base, light, soft ? 0.5 * rand() : 0.35 + 0.4 * rand())}"/></linearGradient>`;
    } else defs += `<linearGradient id="g${i}_${k}" x1="0" y1="0" x2="0" y2="${H}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${root}"/><stop offset="0.42" stop-color="${own}"/><stop offset="0.85" stop-color="${end}"/></linearGradient>`;
    body += `<path fill="url(#g${i}_${k})" d="M ${x - 0.8} ${from} Q ${(x + tip) / 2 + bow - r * 1.7} ${half} ${tip - (sleek ? 0.35 : 0.7)} ${y} L ${tip + (sleek ? 0.35 : 0.7)} ${y} Q ${(x + tip) / 2 + bow + r * 1.7} ${half} ${x + 0.8} ${from} Z"/>`;
  });
}
const strandsOnly = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs>${defs}</defs>${body}</svg>`)).raw().toBuffer();
// the clear places keep the colour of the strands beside them: smaller pictures of the card then have no dark seams
const ground = await sharp({ create: { width: W, height: H, channels: 3, background: base } }).raw().toBuffer();
const out = Buffer.alloc(W * H * 4);
for (let i = 0; i < W * H; i += 1) {
  const a = strandsOnly[i * 4 + 3] / 255;
  for (let c = 0; c < 3; c += 1) out[i * 4 + c] = Math.round(ground[i * 3 + c] * (1 - a) + strandsOnly[i * 4 + c] * a);
  out[i * 4 + 3] = Math.max(1, strandsOnly[i * 4 + 3]);
}
strips.push(out);
}
const file = path.join(path.dirname(fileURLToPath(import.meta.url)), `fur_${name}.png`);
await sharp(Buffer.concat(strips), { raw: { width: W, height: H * strips.length, channels: 4 } }).png().toFile(file);
console.log(file);
