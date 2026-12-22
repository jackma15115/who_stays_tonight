// 王姐's usual clothes: the yarn of her jumper, for the thread that has come loose.   node pipeline/outfits/textures/atlas/usual_wang_jie.mjs
import { Atlas } from './paint.mjs';

const a = new Atlas('usual_wang_jie', { size: 128, seed: 9 });
a.region('yarn', [4, 4, 120, 60], { mm: [60, 30] }, (g) => {
  g.fill('#8f8b93', { weave: 0.3 });
  for (let x = -8; x < 66; x += 6) g.path(`M ${x} -2 L ${x + 9} 32`, { stroke: '#625e67', w: 1.6, h: -10, opacity: 0.8 });
});
await a.write({ cavity: 0.6, relief: 0.8 });
