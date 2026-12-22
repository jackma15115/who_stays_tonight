// The fur the company hands out, one kind for everybody: 小唐's 「史前实习生」 and 阿杰's 「刀耕火种」 are cut from it. Shared
// brushes: the shaggy pelt, the sewn-on label.
import { hide, pelt, sinew } from './stone.mjs';

export const CORP = { base: '#5f4b38', dark: '#251811', light: '#94785a' };
export const PALE = { base: '#a89a84', dark: '#4f4233', light: '#e2d8c4' };

/** Several hides pieced together with sinew: `seams`: lines in the region's mm. */
export function pieced(g, seams, { length = 17, step = 4.2, tone = CORP } = {}) {
  pelt(g, { tone, length, step, spread: 0.34, patches: 16 });
  for (const s of seams) { g.path(s.map(([x, y], i) => `${i ? 'L' : 'M'} ${x} ${y}`).join(' '), { stroke: '#120a06', w: 7, blur: 2.4, opacity: 0.6 }); sinew(g, s, { step: 13, long: 13, w: 2.2 }); }
}

/** The label: pale rawhide, two lines burnt in, sewn on by somebody in a hurry. */
export function label(a, name, box, lines, { mm = [70, 78] } = {}) {
  a.region(name, box, { mm }, (g) => {
    hide(g, { tone: { base: '#b59a72', dark: '#66492a', light: '#d8c39c' }, creases: 10, wear: 4 });
    g.path(`M 3 3 H ${mm[0] - 3} V ${mm[1] - 3} H 3 Z`, { stroke: '#7a5c36', w: 4, blur: 1.4, opacity: 0.7 });
    const n = lines.length;
    lines.forEach(([words, size, y]) => {
      g.text(words, mm[0] / 2, y, size, { colour: '#3b1c0c', weight: 900, opacity: 0.55, spacing: 1 });
      g.text(words, mm[0] / 2, y, size * 0.985, { colour: '#1c0c05', weight: 800, spacing: 1 });
    });
    for (const s of [[[2, 5], [mm[0] - 2, 4]], [[mm[0] - 4, 2], [mm[0] - 5, mm[1] - 2]], [[2, mm[1] - 4], [mm[0] - 2, mm[1] - 5]], [[4, 2], [5, mm[1] - 2]]]) sinew(g, s, { step: 9, long: 8, w: 2 });
    return n;
  });
}
