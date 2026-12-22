// 托尼's usual clothes: the collar of a dinner jacket gone dull, the visitor's sticker he was given at the desk, a plain pen.
//   node pipeline/outfits/textures/atlas/usual_tony.mjs
import { Atlas } from './paint.mjs';
import { linen, satinLapel } from './rich.mjs';

const a = new Atlas('usual_tony', { size: 512, seed: 77 });
satinLapel(a, 'lapel', [4, 4, 236, 300], { mm: [236, 300], tone: { base: '#141a26', sheen: '#222b3c' } });
a.region('visitor', [250, 4, 256, 182], { mm: [72, 51] }, (g) => {
  g.fill('#d9dbdd', { weave: 0.05 });
  g.path('M -2 -2 H 74 V 13 H -2 Z', { fill: '#43546c' });
  g.text('访 客', 36, 9.6, 9, { colour: '#dfe3e8', weight: 800, spacing: 2 });
  g.path('M 7 25 H 48 M 7 33 H 58 M 7 41 H 40', { stroke: '#9aa0a8', w: 0.5 });
  g.path('M 9 24 c 3 -5 5 -1 4 1 c 3 -6 6 -3 5 0 c 4 -5 7 -2 6 0 c 3 -3 6 -3 9 -1 c 3 2 6 -4 9 -2', { stroke: '#27324d', w: 0.9 });
  g.path('M 9 32 c 4 -4 6 0 8 -1 c 3 -3 6 -1 7 0 c 3 -4 7 1 11 -2 c 5 2 8 -3 13 0', { stroke: '#27324d', w: 0.8 });
  g.path('M 46 46 h 20', { stroke: '#b7bbc1', w: 2.4 });
  // worn: a crease, a grey edge, the lower corner that keeps coming off
  g.path('M 50 51 L 72 30', { stroke: '#8d9197', w: 0.5, h: -14 });
  g.shade('M -2 51 L 74 51', { w: 7, blur: 3, opacity: 0.35, colour: '#4a4d55' });
  g.shade('M -2 0 L -2 51', { w: 5, blur: 2, opacity: 0.35, colour: '#4a4d55' });
});
a.region('pen', [250, 196, 180, 50], { mm: [36, 10] }, (g) => {
  g.fill('#9ba3ae', { weave: 0 });
  g.path('M -2 3 H 40', { stroke: '#d5dae1', w: 1.6, blur: 0.7, opacity: 0.8 });
});
a.region('clip', [250, 256, 120, 40], { mm: [24, 8] }, (g) => {
  g.fill('#7d838c', { weave: 0 });
  g.path('M -2 2.4 H 26', { stroke: '#d8dde4', w: 1.6, blur: 0.5, opacity: 0.9 });
});
a.region('cord', [380, 256, 100, 40], { mm: [20, 8] }, (g) => g.fill('#10141d', { weave: 0.05 })); // the lapels' edge: no light on it, or it is a dotted line from across the table
linen(a, 'linen', [250, 306, 250, 90], { base: '#c3c8d0', light: '#d6dae0', dark: '#4b515c' });
await a.write({ cavity: 0.6, relief: 0.8 });
