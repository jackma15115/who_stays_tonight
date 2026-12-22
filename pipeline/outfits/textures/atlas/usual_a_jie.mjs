// 阿杰's usual clothes: trainers of nobody's make, not new any more; the band and the back of his staff card.
//   node pipeline/outfits/textures/atlas/usual_a_jie.mjs
import { Atlas } from './paint.mjs';
import { trainers } from './rich.mjs';

const a = new Atlas('usual_a_jie', { size: 512, seed: 41 });
trainers(a, 'trainer', [4, 4, 360, 503], { leather: '#b4b4b3', sole: '#bdbab2', tab: '#2c3546' });
a.region('band', [370, 4, 138, 28], { mm: [60, 12] }, (g) => {
  g.fill('#2b3140', { weave: 0.6 });
  g.path('M -2 1.6 H 62 M -2 10.4 H 62', { stroke: '#4a5264', w: 0.7, opacity: 0.8 });
});
a.region('steel', [370, 38, 60, 30], { mm: [20, 10] }, (g) => {
  g.fill('#858b94', { weave: 0 });
  g.path('M -2 3 H 22', { stroke: '#c6ccd4', w: 1.6, blur: 0.6, opacity: 0.8 });
});
// nobody sees whose card it is: a magnetic stripe, two lines of small print, a number
a.region('card_back', [370, 74, 138, 212], { mm: [56, 86] }, (g) => {
  g.fill('#a9afb7', { weave: 0.03 });
  g.path('M -2 9 H 58 V 20 H -2 Z', { fill: '#2a2e37' });
  g.text('拾到请交前台', 28, 38, 5.2, { colour: '#565c67', weight: 600, spacing: 0.8 });
  g.path('M 10 47 H 46 M 10 52 H 39', { stroke: '#868d97', w: 0.9 });
  const bars = [0, 1.7, 2.6, 4.6, 6, 7, 9.4, 10.4, 12.2, 14, 15, 17.3, 18.4, 20.4, 21.6, 23, 25.2, 26.4, 28.2, 30, 31];
  for (const [i, x] of bars.entries()) g.path(`M ${12 + x} 64 V 76`, { stroke: '#2f343e', w: i % 3 ? 0.55 : 1.0 });
  g.path('M -2 86 L 58 60', { stroke: '#8a9099', w: 0.5, h: -8 });
  g.shade('M -2 86 H 58', { w: 8, blur: 4, opacity: 0.35, colour: '#4a4d55' });
});
await a.write({ cavity: 0.6, relief: 0.8 });
