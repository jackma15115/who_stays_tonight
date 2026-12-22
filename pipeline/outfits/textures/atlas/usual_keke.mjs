// 可可's usual clothes: a strip of masking tape with pencil marks, from the design desk.
//   node pipeline/outfits/textures/atlas/usual_keke.mjs
import { Atlas } from './paint.mjs';

const a = new Atlas('usual_keke', { size: 256, seed: 31 });
a.region('tape', [4, 4, 248, 80], { mm: [78, 24] }, (g) => {
  g.fill('#bdbab0', { weave: 0.04 });
  // crepe paper: fine wrinkles across it
  for (let x = 0; x < 80; x += 1.1) g.path(`M ${x} -1 q ${0.8 * Math.sin(x * 7.3)} 6 ${0.3 * Math.sin(x * 3.1)} 12 q ${0.9 * Math.sin(x * 5.7)} 7 0 15`, { stroke: '#98948a', w: 0.28 + 0.2 * Math.abs(Math.sin(x * 2.9)), h: -10 });
  // a corner that has caught dust, and what she measured on it
  g.shade('M 76 -2 V 26', { w: 6, blur: 2, opacity: 0.4, colour: '#5c574c' });
  g.path('M 10 16 H 60', { stroke: '#4c4e55', w: 0.55 });
  for (const [i, x] of [10, 18, 26, 34, 42, 52, 60].entries()) g.path(`M ${x} ${i % 3 ? 13 : 10} V 18.5`, { stroke: '#4c4e55', w: 0.6 });
  g.path('M 26 8 c 4 -4 9 -4 13 -1 m -3.2 -2.4 l 3.4 2.4 l -3.8 1.6', { stroke: '#4c4e55', w: 0.65 });
});
await a.write({ cavity: 0.6, relief: 0.8 });
