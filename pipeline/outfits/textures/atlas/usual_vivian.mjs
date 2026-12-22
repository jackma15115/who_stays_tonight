// 薇薇安's usual clothes: the lining of her skirt, her tights, a shirt cuff, the red pen.   node pipeline/outfits/textures/atlas/usual_vivian.mjs
import { Atlas } from './paint.mjs';
import { linen } from './rich.mjs';

const a = new Atlas('usual_vivian', { size: 512, seed: 21 });
linen(a, 'linen', [4, 4, 300, 108], { base: '#c5ccd5', light: '#dbe0e7', dark: '#4b515c' });
a.region('lining', [4, 120, 90, 60], { mm: [60, 40] }, (g) => g.fill('#1c2029', { weave: 0.4 }));
a.region('tights', [104, 120, 90, 60], { mm: [60, 40] }, (g) => {
  g.fill('#2a3040', { weave: 0.25 });
  g.path('M -5 0 H 65', { stroke: '#0f1218', w: 34, blur: 9, opacity: 1 }); // the top, under the skirt
});
a.region('pen', [312, 4, 180, 50], { mm: [36, 10] }, (g) => {
  g.fill('#762930', { weave: 0 });
  g.path('M -2 3 H 40', { stroke: '#b5696f', w: 1.2, blur: 0.7, opacity: 0.6 });
});
a.region('clip', [312, 62, 120, 40], { mm: [24, 8] }, (g) => {
  g.fill('#868d97', { weave: 0 });
  g.path('M -2 2.4 H 26', { stroke: '#dfe4ea', w: 1.6, blur: 0.5, opacity: 0.9 });
});
await a.write({ cavity: 0.6, relief: 0.8 });
