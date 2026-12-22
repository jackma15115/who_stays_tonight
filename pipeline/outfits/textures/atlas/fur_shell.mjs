// Short dense fur in shells: the pelt itself and three thinner and thinner layers of combed hair to lay over it, a few
// millimetres apart; seen at an angle the layers break up the outline as a nap does. Under them a row of cards for the edges.
//   node pipeline/outfits/textures/atlas/fur_shell.mjs <name> <base> <dark> <light> [--pelts 3] [--seed 7] [--spots 0]
//     -> fur_<name>.png, 1024 x 768: strips of 160 (pelt, three shells; u along the hair, v across `pelts` pelts), then the
//        cards of fur_cards.mjs --sleek (128 high)
//     `--long`: a tousled long coat (a collar of wild fur): no bands of single pelts, longer hair that leans every way, cards --soft
//     `--also base,dark,light`: a second strip of cards in other colours under the first (896 high)
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const args = process.argv.slice(2);
const long = args.includes('--long') && args.splice(args.indexOf('--long'), 1).length > 0;
const also = args.includes('--also') ? args.splice(args.indexOf('--also'), 2)[1].split(',') : null;
const option = (name, fallback) => (args.includes(`--${name}`) ? Number(args.splice(args.indexOf(`--${name}`), 2)[1]) : fallback);
const [pelts, seed, contrast] = [option('pelts', 3), option('seed', 7), option('contrast', 1)];
const [name, base, dark, light] = args;
const here = path.dirname(fileURLToPath(import.meta.url));
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const [B, D, L] = [rgb(base), rgb(dark), rgb(light)];
let state = seed * 7919;
const rand = () => ((state = (state * 1664525 + 1013904223) >>> 0) / 4294967296);
const [W, H, SHELL, N] = [1024, also ? 896 : 768, 160, 4];
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** strokes of hair along u: how light each pixel's topmost hair is, and how much of the strip they cover */
function hairs(count, long, width) {
  const tone = new Float32Array(W * SHELL);
  const cover = new Float32Array(W * SHELL);
  for (let i = 0; i < count; i += 1) {
    const [x0, y0, l, w] = [rand() * W, rand() * SHELL, long * (0.6 + 0.8 * rand()), width * (0.7 + 0.6 * rand())];
    const [lean, bow, own] = [(rand() - 0.5) * (long ? 0.42 : 0.10), (rand() - 0.5) * (long ? 26 : 5), rand()];
    for (let k = 0; k < l; k += 1) {
      const t = k / l;
      const y = y0 + k * lean + bow * t * t;
      const half = (w / 2) * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.88)) ** 0.6;
      const x = Math.floor(x0 + k) % W;
      for (let q = Math.floor(y - half - 1); q <= y + half + 1; q += 1) {
        if (q < 0 || q >= SHELL) continue;
        const a = Math.max(0, Math.min(1, half + 0.5 - Math.abs(q + 0.5 - y)));
        if (a <= 0) continue;
        const at = q * W + x;
        tone[at] = tone[at] * (1 - a) + own * (0.4 + 0.6 * t) * a;
        cover[at] = Math.max(cover[at], a);
      }
    }
  }
  return { tone, cover };
}
// slow uneven patches along the pelt: no two hands' breadths of a coat are alike
const drift = (x, p) => Math.sin((x / W) * Math.PI * 2 + p * 2.3) * Math.sin((x / W) * Math.PI * 6 + p * 5.1);
const out = Buffer.alloc(W * H * 4);
const layers = long ? [hairs(9000, 110, 2.6), hairs(3600, 120, 2.6), hairs(2300, 110, 2.4), hairs(1300, 96, 2.0)] : [hairs(12000, 70, 1.9), hairs(5200, 64, 2.0), hairs(3400, 56, 1.9), hairs(1500, 46, 1.6)];
layers.forEach(({ tone, cover }, layer) => {
  for (let y = 0; y < SHELL; y += 1) for (let x = 0; x < W; x += 1) {
    const at = y * W + x;
    const p = ((y + 0.5) / SHELL) * pelts;
    const across = p - Math.floor(p); // 0..1 over one pelt
    const wander = 0.02 * Math.sin((x / W) * 9 + Math.floor(p) * 2);
    const back = Math.exp(-(((across + wander - 0.5) / 0.13) ** 2)); // the darker line of the back
    const join = 1 - smooth(0.0, 0.15, Math.min(across, 1 - across));
    const sheen = Math.exp(-(((across + wander - 0.26) / 0.10) ** 2)) + 0.8 * Math.exp(-(((across + wander - 0.76) / 0.10) ** 2));
    // single hairs differ by a breath only, or from across a table the pelt breaks up into flecks
    const v = long ? (tone[at] - 0.42) * 1.0 + 0.16 * drift(x, p * 1.7) + (layer - 1.6) * 0.16 : -0.42 * back * contrast - 0.34 * join * contrast + 0.42 * sheen + (tone[at] - 0.45) * 0.42 + 0.16 * drift(x, p);
    const to = v < 0 ? D : L;
    const k = Math.min(1, Math.abs(v));
    const o = ((layer * SHELL + y) * W + x) * 4;
    for (let c = 0; c < 3; c += 1) out[o + c] = Math.round(B[c] + (to[c] - B[c]) * k);
    out[o + 3] = layer ? Math.round(Math.max(1, 255 * cover[at])) : 255;
  }
});
const fs = await import('node:fs');
for (const [i, tones] of [[base, dark, light], ...(also ? [also] : [])].entries()) {
  execFileSync(process.execPath, [path.join(here, 'fur_cards.mjs'), `${name}_edge`, ...tones, String(seed), long ? '--soft' : '--sleek']);
  const edge = path.join(here, `fur_${name}_edge.png`);
  (await sharp(edge).ensureAlpha().raw().toBuffer()).copy(out, (SHELL * N + 128 * i) * W * 4);
  fs.rmSync(edge);
}
await sharp(out, { raw: { width: W, height: H, channels: 4 } }).png().toFile(path.join(here, `fur_${name}.png`));
console.log(path.join(here, `fur_${name}.png`));
