// Small things worn to work every day: a black cloth hair tie.   node pipeline/outfits/textures/atlas/usual_plain.mjs
import { Atlas } from './paint.mjs';

const a = new Atlas('usual_plain', { size: 128, seed: 5 });
a.region('band', [4, 4, 120, 60], { mm: [60, 30] }, (g) => {
  g.fill('#23262e', { weave: 0.4 });
  for (let x = -6; x < 66; x += 5) g.path(`M ${x} -2 L ${x + 6} 32`, { stroke: '#3a3f4a', w: 1.4, h: 10, opacity: 0.8 });
});
await a.write({ cavity: 0.6, relief: 0.8 });
