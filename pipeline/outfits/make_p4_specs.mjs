// Writes the pass-4 outfit overlays: pipeline/outfits/trial/p4_<who>_<cave|soc|cos>.json.
//   node pipeline/outfits/make_p4_specs.mjs [name...]
// Same format as pipeline/characters/outfits/*.json (an overlay on the character's own spec, see "outfits" in
// pipeline/blender/build_character.py), so a finished one can be copied there as it is. Built by pipeline/outfits/p4.sh.
import fs from 'node:fs';
import path from 'node:path';

// the company's anniversary shirt: a wreath of a ring, the number, one line that nobody has to read
const TEN_YEARS = `<g fill="none" stroke="#4c5f80" stroke-width="3.2"><path d="M 24 78 A 40 40 0 1 1 76 78"/></g>
  <text x="50" y="64" font-family="Noto Sans SC" font-weight="900" font-size="44" text-anchor="middle" fill="#4c5f80" letter-spacing="-2">10</text>
  <text x="50" y="82" font-family="Noto Sans SC" font-weight="700" font-size="14" text-anchor="middle" fill="#a2574a" letter-spacing="3">周年庆</text>
  <path d="M 22 92 H 78" stroke="#a2574a" stroke-width="2.6"/>`;
const MILK_TEA = `<defs><filter id="b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2"/></filter></defs>
  <g filter="url(#b)"><path d="M 34 14 C 56 6 72 20 66 38 C 62 54 40 56 30 44 C 20 34 20 20 34 14 Z" fill="#a98256" fill-opacity="0.45" stroke="#8a6238" stroke-width="4" stroke-opacity="0.65"/>
  <ellipse cx="60" cy="72" rx="9" ry="13" fill="#a98256" fill-opacity="0.45" stroke="#8a6238" stroke-width="3" stroke-opacity="0.6"/><circle cx="36" cy="86" r="5" fill="#8a6238" fill-opacity="0.5"/></g>`;
const JEANS_FRONT = (() => {
  const line = (d) => `<path d="${d}" fill="none" stroke="#0e1522" stroke-width="1.6" stroke-opacity="0.75"/><path d="${d}" fill="none" stroke="#8a6c46" stroke-width="0.5" stroke-dasharray="1.1 0.6" transform="translate(0 2.2)"/><path d="${d}" fill="none" stroke="#8a6c46" stroke-width="0.5" stroke-dasharray="1.1 0.6" transform="translate(0 4.4)"/>`;
  return `${line('M 30 2 C 28 26 18 40 2 44')}${line('M 70 2 C 72 26 82 40 98 44')}<path d="M 50 0 V 78" stroke="#0e1522" stroke-width="0.9" fill="none"/><path d="M 57 0 V 52 C 57 66 54 72 50 75" stroke="#8a6c46" stroke-width="0.6" stroke-dasharray="1.6 1" fill="none"/><path d="M 59 0 V 52 C 59 68 55 76 50 79" stroke="#8a6c46" stroke-width="0.6" stroke-dasharray="1.6 1" fill="none"/>`;
})();
// a shirt front, 100 mm of it drawn as 100: the band with its two rows of stitches, plain buttons, and the creases of a day in a chair
const PLACKET = `<path d="M 21 -2 H 79 V 102 H 21 Z" fill="#d9dde4" fill-opacity="0.35"/><g fill="none" stroke="#6d7480">
  <path d="M 21 -2 V 102 M 79 -2 V 102" stroke-width="1.6" stroke-opacity="0.8"/><path d="M 30 -2 V 102 M 70 -2 V 102" stroke-width="1.1" stroke-dasharray="0.9 0.5" stroke-opacity="0.75"/></g>`;
const SHIRT_BUTTONS = [12, 41, 70, 97].map((y) => `<ellipse cx="50" cy="${y + 0.5}" rx="11.5" ry="2.3" fill="#5d636d" fill-opacity="0.7"/><ellipse cx="50" cy="${y}" rx="11" ry="2.1" fill="#c9cdd4"/><path d="M 46 ${y} h 1 M 53 ${y} h 1" stroke="#474c55" stroke-width="1.4"/>`).join('');
const SHIRT_CREASES = (() => {
  const soft = (d, w, c, o = 0.8) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-opacity="${o}" stroke-linecap="round" filter="url(#s)"/>`;
  const fold = (d, w = 4) => `${soft(d, w, '#ffffff')}<g transform="translate(0 ${w * 0.8})">${soft(d, w, '#000000', 0.65)}</g>`;
  return `<defs><filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.1"/></filter></defs>
    ${fold('M 48 13 C 38 20 28 22 14 18')}${fold('M 52 14 C 62 24 74 26 90 20')}${fold('M 47 41 C 38 44 30 52 18 54', 3.4)}${fold('M 53 42 C 64 40 72 48 86 46', 3.6)}
    ${fold('M 50 60 C 40 62 32 60 22 66', 3)}${fold('M 53 70 C 64 66 70 72 82 66', 3.4)}${fold('M 48 72 C 40 78 34 78 26 84', 3)}${fold('M 54 86 C 62 84 68 90 76 86', 3)}`;
})();
// ---- a worker's bib, 240 by 260 mm, drawn 0..100 both ways: seams with two rows of stitches; the pocket; what was mended; what got on it
const SEAM = (d, edge = true) => `${edge ? `<path d="${d}" fill="none" stroke="#141b28" stroke-width="0.9" stroke-opacity="0.7"/>` : ''}<path d="${d}" fill="none" stroke="#a3947a" stroke-width="0.55" stroke-dasharray="1.7 0.8" transform="translate(0 1.5)"/><path d="${d}" fill="none" stroke="#a3947a" stroke-width="0.55" stroke-dasharray="1.7 0.8" transform="translate(0 3.4)"/>`;
const BIB_POCKET = `<path d="M 27 33 H 73 V 70 L 66 76 H 34 L 27 70 Z" fill="#8d9bb0" fill-opacity="0.12" stroke="#141b28" stroke-width="0.9" stroke-opacity="0.75"/>`;
const BIB_STITCHES = `${SEAM('M 10 7.5 H 90', false)}${SEAM('M 27 33 H 73', false)}<g fill="none" stroke="#a3947a" stroke-width="0.55" stroke-dasharray="1.7 0.8">
  <path d="M 28.4 34 V 69.5 L 34.6 74.7 H 65.4 L 71.6 69.5 V 34"/><path d="M 30.2 38 V 68.7 L 35.2 73 H 64.8 L 69.8 68.7 V 38"/><path d="M 60 37 V 73 M 61.8 37 V 73"/></g>`;
// a piece of older, darker denim over a tear, sewn on by hand: long stitches that are not all alike
const PATCH = (() => {
  const wild = (i, k) => (((Math.sin(i * 12.9 + k * 78.2) * 43758.5) % 1) + 1) % 1;
  const ring = [];
  for (let i = 0; i < 9; i += 1) ring.push([12 + i * 9.4, 11, 0, 1], [13 + i * 9.2, 89, 0, 1], [11, 13 + i * 9.2, 1, 0], [89, 12 + i * 9.4, 1, 0]);
  return `<path d="M 11 12 L 88 9 L 90 88 L 13 91 Z" fill="#2b3547" fill-opacity="0.93" stroke="#101622" stroke-width="2"/>
    <g stroke="#b3ab99" stroke-width="2.1" stroke-linecap="round">${ring.map(([x, y, sx, sy], i) => { const [a, b] = [5 + 2.6 * wild(i, 1), 5 + 2.6 * wild(i, 2)]; const lean = 3 * (wild(i, 3) - 0.5); return `<path d="M ${x - sx * a - sy * lean} ${y - sy * a - sx * lean} L ${x + sx * b + sy * lean} ${y + sy * b + sx * lean}"/>`; }).join('')}</g>`;
})();
const splash = (seed, count, colours, big = 2.6) => {
  let n = seed;
  const next = () => { n = (n * 16807) % 2147483647; return n / 2147483647; };
  return Array.from({ length: count }, () => {
    const [x, y, r, c] = [6 + 88 * next(), 6 + 88 * next(), big * next() ** 3 + 0.35, colours[Math.floor(next() * colours.length)]];
    const run = next() < 0.16 ? `<path d="M ${x} ${y} v ${r * 5 * next() + r}" stroke="${c}" stroke-width="${r * 0.7}" stroke-linecap="round"/>` : '';
    return `${run}<ellipse cx="${x}" cy="${y}" rx="${r * (0.8 + 0.5 * next())}" ry="${r * (0.8 + 0.5 * next())}" fill="${c}"/>`;
  }).join('');
};
const PAINT = ['#b9bdc0', '#a3a9ae', '#c4c3bb'];
const DUST = `<defs><filter id="d" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="7"/></filter></defs>
  <g filter="url(#d)" fill="#a9a69c"><ellipse cx="30" cy="52" rx="20" ry="13" fill-opacity="0.42"/><ellipse cx="68" cy="34" rx="17" ry="11" fill-opacity="0.34"/><ellipse cx="60" cy="76" rx="22" ry="9" fill-opacity="0.38"/></g>`;
const WIPED = `<defs><filter id="w" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="5"/></filter></defs>
  <g filter="url(#w)" fill="#6f7072"><path d="M 20 30 C 40 18 66 24 82 40 L 78 56 C 60 44 40 44 24 52 Z" fill-opacity="0.5"/><path d="M 30 62 C 48 54 60 58 74 70 L 66 80 C 54 72 42 72 34 78 Z" fill-opacity="0.4"/></g>`;
// the buttons of a pressed shirt, 44 by 230 mm: small, pale, all alike
const PRESSED_BUTTONS = [6, 20, 34, 48, 62, 76, 90].map((y) => `<ellipse cx="50" cy="${y + 0.5}" rx="10" ry="1.95" fill="#4d535d" fill-opacity="0.75"/><ellipse cx="50" cy="${y}" rx="9.4" ry="1.8" fill="#b9c0ca"/>`).join('');
// the band of a navy shirt, 50 by 400 mm: its two rows of stitches and small dark buttons
const NAVY_PLACKET = `<g fill="none" stroke="#1d2536"><path d="M 21 -2 V 102 M 79 -2 V 102" stroke-width="2.4" stroke-opacity="0.55"/>
  <path d="M 31 -2 V 102 M 69 -2 V 102" stroke-width="1.2" stroke-opacity="0.3"/></g>${[8, 28, 48, 68, 88].map((y) => `<ellipse cx="50" cy="${y + 0.35}" rx="11.5" ry="1.6" fill="#10141f" fill-opacity="0.7"/><ellipse cx="50" cy="${y}" rx="11" ry="1.45" fill="#2c3345"/><ellipse cx="48" cy="${y - 0.4}" rx="7" ry="0.6" fill="#7a8296" fill-opacity="0.6"/>`).join('')}`;
// a spot of red wine that was dabbed at with a napkin: a rim, a paler middle, one drop that ran
const WINE = `<defs><filter id="v" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.6"/></filter></defs>
  <g filter="url(#v)" fill="#5d2430"><path d="M 40 10 C 56 6 66 16 60 26 C 70 30 72 44 60 48 C 50 54 38 50 36 40 C 24 38 26 22 36 22 C 34 16 36 12 40 10 Z" fill-opacity="0.8"/>
  <path d="M 52 46 C 54 58 51 70 53 84" stroke="#5d2430" stroke-width="5" stroke-opacity="0.65" fill="none"/><ellipse cx="53" cy="86" rx="4.5" ry="5" fill-opacity="0.75"/>
  <ellipse cx="24" cy="50" rx="6" ry="4.6" fill-opacity="0.7"/><ellipse cx="72" cy="62" rx="4" ry="3.4" fill-opacity="0.65"/><circle cx="30" cy="66" r="2.6" fill-opacity="0.6"/></g>`;
// a jacket that is too small for what is in it, 340 by 300 mm: from both upper buttons the cloth is dragged up to the chest and round to the
// back, sharp at the button and running out; between them it bulges
const PULLED = (() => {
  const line = (d, w, c, o) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-opacity="${o}" stroke-linecap="round"/>`;
  const out = [];
  for (const [y, ends] of [[26, [[4, -2, 6], [2, 13, 5], [5, 27, 4.4], [14, 40, 4]]], [57, [[8, 44, 4.6], [4, 57, 5], [9, 70, 4.4]]], [85, [[14, 78, 3.4], [16, 92, 3.4]]]]) {
    for (const side of [1, -1]) {
      for (const [n, [x, to, w]] of ends.entries()) {
        const at = (v) => (side === 1 ? v : 100 - v) + (side === 1 ? 0 : -2);
        const end = to + (side === 1 ? 0 : 2.5 * ((n * 7) % 3) - 2);
        const bend = (end - y) * 0.35 + 1.5 * side;
        const path = (far) => `M ${at(46.5)} ${y + (end - y) * 0.06} C ${at(38)} ${y + bend * 0.5} ${at(26)} ${y + bend * 1.3} ${at(46.5 + (x - 46.5) * far)} ${y + (end - y) * far}`;
        const lower = `transform="translate(0 ${w * 0.62})"`;
        out.push(`<g filter="url(#p)">${line(path(1), w * 0.75, '#ffffff', 0.45)}${line(path(0.62), w * 0.8, '#ffffff', 0.7)}<g ${lower}>${line(path(1), w * 0.7, '#000000', 0.42)}${line(path(0.62), w * 0.75, '#000000', 0.75)}</g></g>`);
      }
    }
  }
  return `<defs><filter id="p" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="0.75"/></filter></defs>${out.join('')}`;
})();
// a shirt whose picture is small: nothing finer than the edge of the band down its front
const CREAM_PLACKET = '<path d="M 24 -2 H 76 V 102 H 24 Z" fill="#e6e2d8" fill-opacity="0.35"/><path d="M 78 -2 V 102" stroke="#6f6a5c" stroke-width="5" stroke-opacity="0.45" fill="none"/>';
const g = (slot, asset) => ({ slot, asset });
const flat = (color) => ({ color, flat: true });

const OUTFITS = {
  // no `top`: the recipe makes the bodice. With one in the build its shade would stay baked on the bare midriff
  p4_vivian_cos: {
    base: 'vivian',
    outfit: 'vivian.cos',
    garments: [g('shoes', 'toigo_mj_cloth_shoes')],
    dyes: { shoes: flat('#2a2650') },
    surfaces: { shoes: 'leather' },
    legs: 'together',
    hair_style: 'cos_vivian',
    hair_finish: 'glossy',
    makeup: { layer: 'doll', blush_strength: 0.2, blush_nose: 0, lips: '#d4607c', shadow: '#8a76c4', shadow_strength: 0.22, wing: 0.45, lower_liner: 0.1 },
    look: { iris_left: '#d6a02c', iris_right: '#d2446c', brow: '#5a5590' },
    rest_face: { mouthSmileLeft: 0.2, mouthSmileRight: 0.14, eyeBlinkLeft: 0.1, eyeBlinkRight: 0.1 },
    props: ['cat4'],
  },
  p4_xiao_tang_cos: {
    base: 'xiao_tang',
    outfit: 'xiao_tang.cos',
    garments: [g('shoes', 'toigo_mj_cloth_shoes')],
    dyes: { shoes: flat('#1d1c3c') },
    surfaces: { shoes: 'leather' },
    legs: 'together',
    hair_style: 'cos_xiao_tang',
    hair_finish: 'glossy',
    makeup: { layer: 'doll', blush_strength: 0.22, blush_nose: 0, lips: '#d9687c', shadow: '#7f93c9', shadow_strength: 0.22, wing: 0.35, lower_liner: 0.1 },
    look: { iris: '#3f78c8', iris_inner: '#8fc0f0', brow: '#4a5a86' },
    rest_face: { mouthSmileLeft: 0.16, mouthSmileRight: 0.16, browInnerUp: 0.2, eyeBlinkLeft: 0.04, eyeBlinkRight: 0.04 },
    props: ['whale4'],
  },
  p4_wang_jie_cos: {
    base: 'wang_jie',
    outfit: 'wang_jie.cos',
    garments: [g('shoes', 'toigo_mj_cloth_shoes'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_02')],
    dyes: { shoes: flat('#d8d4e0') },
    tints: { eyewear: '#a03038' },
    surfaces: { shoes: 'leather' },
    legs: 'together',
    hair_style: 'cos_wang_jie',
    hair_finish: 'glossy',
    makeup: { layer: 'doll', blush_strength: 0.1, blush_nose: 0, lips: '#a8606c', lip_gloss: 0.2, shadow: '#9a8cc0', shadow_strength: 0.18, wing: 0.2, lower_liner: 0.1, highlight: 0.5 },
    look: { iris: '#8d78c6', iris_inner: '#c3b4ec', brow: '#8b8494' },
    props: ['dragon4'],
  },
  p4_keke_cos: {
    base: 'keke',
    outfit: 'keke.cos',
    garments: [g('shoes', 'toigo_ankle_boots_female'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_03')],
    fit: { eyewear: { move: [0, 0, 0.005] } }, // the frame's top rim clear of her pupils when she looks down at her cards
    dyes: { shoes: flat('#d6c8b4'), eyewear: '#4a4e57' },
    surfaces: { shoes: 'leather' },
    legs: 'together',
    hair_style: 'cos_keke',
    hair_finish: 'glossy',
    makeup: { layer: 'doll', blush_strength: 0.1, blush_nose: 0, lips: '#b06058', lip_gloss: 0.2, shadow: '#a8745c', shadow_strength: 0.2, wing: 0.35, lower_liner: 0.1, highlight: 0.6 },
    look: { iris: '#a4642a', iris_inner: '#dc9c4c', brow: '#8a4a28' },
    rest_face: { mouthSmileLeft: 0.12, mouthSmileRight: 0.12, eyeBlinkLeft: 0.12, eyeBlinkRight: 0.12 },
    props: ['scholar4'],
  },
  // ---- the stone age
  p4_tony_cave: {
    base: 'tony',
    outfit: 'tony.cave',
    garments: [g('bottom', 'toigo_wool_pants'), g('shoes', 'rehmanpolanski_viking_boots')], // (the Viking trousers are so wide at the knee that they meet a neighbour's)
    dyes: { bottom: { flat: true, parts: { rest: '#4b3826' } } }, // by part: tailor.mjs takes the colour from there
    surfaces: { shoes: 'leather' },
    tailor: { bottom: { weave: 0.4, seams: 1, folds: 1 } },
    legs: 'apart',
    rest_face: { mouthSmileLeft: 0.22, mouthSmileRight: 0.06, browOuterUpLeft: 0.18, eyeBlinkLeft: 0.1, eyeBlinkRight: 0.12 },
    props: ['method4'],
  },
  p4_qiang_ge_cave: {
    base: 'qiang_ge',
    outfit: 'qiang_ge.cave',
    garments: [g('bottom', 'culturalibre_broken_trousers'), g('beard', 'rehmanpolanski_beard_viking')],
    dyes: { bottom: { flat: true, parts: { rest: '#3d2b1a' } } },
    tints: { hair: '#6b6764', beard: '#6b6764' },
    tailor: { bottom: { weave: 0.4, seams: 1, folds: 1 } },
    legs: 'apart',
    props: ['works4'],
  },
  p4_lao_zhou_cave: {
    base: 'lao_zhou',
    outfit: 'lao_zhou.cave',
    garments: [g('top', 'aethelraed_unraed_male_chiton')],
    dyes: { top: { flat: true, parts: { rest: '#6b4a2b' } } },
    tailor: { top: { weave: 0.5, seams: 0.6, folds: 2.2, strain: 0.4, relief: 1.0, relief_soft: 2, fade: 0.55 } },
    legs: 'apart',
    props: ['share4'],
  },
  p4_vivian_cave: { // no garment of the library: the recipe cuts the dress
    base: 'vivian',
    outfit: 'vivian.cave',
    garments: [],
    legs: 'together',
    props: ['hr4'],
  },
  p4_wang_jie_cave: { // cut by the recipe as well; the glasses are hers
    base: 'wang_jie',
    outfit: 'wang_jie.cave',
    garments: [g('eyewear', 'spamrakuen_sagerfrogs_glasses_02')],
    tints: { hair: '#514a49', eyewear: '#d83a44' }, // the hair's tint is her own: with it the file stays the character's
    rest_face: { eyeBlinkLeft: 0.10, eyeBlinkRight: 0.10, browOuterUpRight: 0.12, mouthPressLeft: 0.12, mouthPressRight: 0.12 },
    legs: 'together',
    props: ['matriarch4'],
  },
  p4_xiao_tang_cave: {
    base: 'xiao_tang',
    outfit: 'xiao_tang.cave',
    garments: [],
    rest_face: { browInnerUp: 0.3, mouthPressLeft: 0.14, mouthPressRight: 0.14, eyeWideLeft: 0.06, eyeWideRight: 0.06 },
    legs: 'together',
    props: ['intern4'],
  },
  p4_a_jie_cave: {
    base: 'a_jie',
    outfit: 'a_jie.cave',
    garments: [g('top', 'el_toba_jacket_t01'), g('bottom', 'culturalibre_broken_trousers'), g('eyewear', 'spamrakuen_tbm_glasses_frames_01')], // the shirt gets the recipe's own hide
    dyes: { bottom: { flat: true, parts: { rest: '#3d2b1a' } } },
    tailor: { bottom: { weave: 0.4, seams: 1.2, folds: 2.0, strain: 0.4, relief: 0.9, relief_soft: 2, fade: 0.5 } },
    decimate: { bottom: 0.5 },
    legs: 'apart',
    props: ['handmade4'],
  },
  p4_keke_cave: { // cut by the recipe; the ochre on her cheeks is skin paint
    base: 'keke',
    outfit: 'keke.cave',
    garments: [g('eyewear', 'spamrakuen_sagerfrogs_glasses_03')],
    fit: { eyewear: { move: [0, 0, 0.005] } }, // the frame's top rim clear of her pupils when she looks down at her cards
    tints: { hair: '#3a2f37', eyewear: '#c8a45c' },
    look: { cheek_paint: '#8c3a1c' },
    rest_face: { eyeBlinkLeft: 0.24, eyeBlinkRight: 0.24, browOuterUpLeft: 0.16, mouthFrownLeft: 0.12, mouthFrownRight: 0.12 },
    legs: 'together',
    props: ['draft4'],
  },
  // ---- the usual clothes, tried on as an outfit first; what is right goes into pipeline/characters/<id>.json
  p4_xiao_tang_usual: {
    base: 'xiao_tang',
    outfit: 'xiao_tang.usual',
    garments: [g('top', 'joepal_crude_t-shirt_female'), g('bottom', 'toigo_wool_pants'), g('shoes', 'shoes06')],
    dyes: { top: { flat: true, parts: { rest: '#d3d6dc' } }, bottom: { flat: true, parts: { rest: '#3a4a66' } } },
    tailor: {
      top: {
        cloth: 'jersey', folds: 0, seams: 0.7, relief: 1.35, relief_soft: 3, fade: 0.3,
        hems: [{ from: 1.13, to: 1.4, deep: 0.017, rib: true, ribs: 160 }, { from: 0.6, to: 1.13, deep: 0.02 }],
        marks: [
          { at: [0, 1.082], size: [0.135, 0.115], worn: 0.75, strength: 0.8, svg: TEN_YEARS },
          { at: [-0.062, 0.945], size: [0.05, 0.075], mode: 'stain', strength: 0.75, svg: MILK_TEA },
        ],
      },
      bottom: {
        cloth: 'denim', folds: 1, seams: 1, thread: '#7d6240', fade: 0.7, relief: 0.5, hems: [{ from: 0, to: 0.3, deep: 0.014 }],
        marks: [{ at: [0, 0.80], size: [0.34, 0.17], strength: 0.85, svg: JEANS_FRONT }],
      },
    },
    legs: 'together',
    props: ['usual_xiao_tang'],
  },
  p4_tony_usual: {
    base: 'tony',
    outfit: 'tony.usual',
    garments: [g('top', 'toigo_suit_with_dinner_jacket'), g('shoes', 'shoes04')],
    dyes: { top: { flat: true, parts: { jacket: '#363b48', trousers: '#2a2e38', collar: '#d3d8e0', shirt: '#d3d8e0', bowtie: '#10131b', buttons: '#161a22', rest: '#d3d8e0' } } },
    tailor: {
      top: {
        cloth: { '#d3d8e0': 'poplin', rest: 'wool' }, weave: 1.2, seams: 1.2, folds: 2.4, strain: 0.55, armpit: 1.6, relief: 0.6, fade: 0.2,
        marks: [
          { at: [0, 1.40], size: [0.20, 0.26], svg: SHIRT_CREASES, mode: 'relief', raise: 0.0028, on: '#d3d8e0' },
          { at: [0, 1.40], size: [0.05, 0.26], svg: PLACKET, mode: 'line', raise: 0.0011, on: '#d3d8e0' },
          { at: [0, 1.40], size: [0.05, 0.26], svg: SHIRT_BUTTONS, mode: 'line', raise: 0.0014, on: '#d3d8e0' },
        ],
      },
    },
    surfaces: { top: { parts: { jacket: 'cloth', trousers: 'cloth', collar: 'cloth', shirt: 'cloth', bowtie: 'satin', buttons: 'leather' } }, shoes: 'leather' },
    legs: 'apart',
    props: ['usual_tony'],
  },
  p4_keke_usual: {
    base: 'keke',
    outfit: 'keke.usual',
    garments: [g('top', 'toigo_turtle_neck'), g('bottom', 'cortu_cargo_pants'), g('shoes', 'shoes02'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_03')],
    fit: { eyewear: { move: [0, 0, 0.005] } }, // the frame's top rim clear of her pupils when she looks down at her cards
    dyes: { top: { flat: true, parts: { rest: '#596172' } }, bottom: { flat: true, parts: { rest: '#3a4152' } }, eyewear: '#4a4e57' },
    tailor: {
      top: { cloth: 'rib', folds: 0, seams: 0.5, relief: 0.9, fade: 0.25 },
      bottom: { cloth: 'twill', folds: 1.2, seams: 1, relief: 0.4, fade: 0.3 },
    },
    legs: 'together',
    props: ['usual_keke'],
  },
  p4_qiang_ge_usual: {
    base: 'qiang_ge',
    outfit: 'qiang_ge.usual',
    garments: [g('top', 'male_worksuit01'), g('shoes', 'shoes03'), g('headwear', 'toigo_maga_hat')],
    fit: { headwear: { tilt: -24, move: [0, 0.0277, 0.0118] } }, // turned 15 degrees back about the skull's middle (from tilt -9, move [0, 0.004, 0.006]): the brim no longer hides his eyes when he looks down
    dyes: { top: { flat: true, parts: { overalls: '#45536b', label: '#45536b', tee: '#8d9299', buttons: '#5d5f62', rest: '#45536b' } }, headwear: { color: '#384152', flat: true } },
    tailor: {
      top: {
        cloth: { '#8d9299': 'jersey', rest: 'denim' }, folds: 1.3, seams: 1.5, relief: { '#8d9299': 0.4, rest: 0.7 }, fade: 0.85, thread: '#a3947a', plain: ['#15181e', '#5d5f62'],
        hems: [{ from: 1.2, to: 1.45, deep: 0.017, rib: true, ribs: 170 }, { from: 0.93, to: 1.2, deep: 0.015 }, { from: 0, to: 0.3, deep: 0.02 }],
        marks: [
          { at: [0, 1.07], size: [0.24, 0.26], mode: 'line', raise: 0.0016, svg: BIB_POCKET, on: '#45536b' },
          { at: [0, 1.07], size: [0.24, 0.26], mode: 'line', svg: BIB_STITCHES, on: '#45536b' },
          { at: [0.0, 1.02], size: [0.34, 0.32], strength: 0.75, svg: DUST, on: '#45536b' },
          { at: [-0.052, 0.985], size: [0.062, 0.058], raise: 0.0018, svg: PATCH, on: '#45536b' },
          { at: [0.0, 1.05], size: [0.23, 0.24], svg: splash(17, 34, PAINT, 1.9), on: '#45536b' },
          { at: [0.0, 0.66], size: [0.4, 0.36], svg: splash(91, 60, PAINT, 1.7), on: '#45536b' },
          { at: [-0.12, 1.22], size: [0.13, 0.14], mode: 'stain', strength: 0.6, svg: WIPED, on: '#8d9299' },
        ],
      },
    },
    legs: 'apart',
    props: ['usual_qiang_ge'],
  },
  p4_lao_zhou_usual: {
    base: 'lao_zhou',
    outfit: 'lao_zhou.usual',
    garments: [g('top', 'toigo_male_suit_3'), g('shoes', 'shoes01')],
    dyes: { top: { flat: true, parts: { jacket: '#3c4559', trousers: '#373f52', shirt: '#c3cad3', cuffs: '#c3cad3', tie: '#46303a', buttons: '#1d222d', rest: '#3c4559' } } },
    tailor: {
      top: {
        cloth: { '#c3cad3': 'poplin', rest: 'wool' }, weave: 1.0, seams: 1.2, folds: 1.5, strain: 0.15, armpit: 1.2, relief: { '#c3cad3': 0.15, rest: 0.7 }, fade: 0.45, plain: ['#1d222d'],
        marks: [
          { at: [0, 1.32], size: [0.20, 0.26], svg: SHIRT_CREASES, mode: 'relief', raise: 0.0026, on: '#c3cad3' },
          { at: [0, 1.32], size: [0.05, 0.26], svg: PLACKET, mode: 'line', raise: 0.0011, on: '#c3cad3' },
          { at: [-0.032, 1.288], size: [0.040, 0.056], svg: WINE, mode: 'stain', on: '#c3cad3' },
        ],
      },
    },
    legs: 'apart',
    props: ['usual_lao_zhou'],
  },
  p4_a_jie_usual: {
    base: 'a_jie',
    outfit: 'a_jie.usual',
    garments: [g('top', 'male_casualsuit01'), g('shoes', 'shoes05'), g('eyewear', 'spamrakuen_tbm_glasses_frames_01')],
    dyes: { top: { flat: true, parts: { rest: '#3f4a63' } } }, // the jeans get theirs in the recipe: they hang together with the shirt
    tailor: {
      top: {
        cloth: { '#3d434f': 'denim', rest: 'flannel' }, seams: 1.2, folds: 0.9, armpit: 1.2, relief: 0.75, fade: 0.6, thread: '#6d6a66',
        hems: [{ from: 0, to: 0.3, deep: 0.02 }],
        marks: [
          { at: [0, 1.23], size: [0.05, 0.40], svg: NAVY_PLACKET, mode: 'line', raise: 0.0012, on: '#3f4a63' },
          { at: [0, 0.93], size: [0.24, 0.16], svg: JEANS_FRONT, mode: 'line', raise: 0.0012, on: '#3d434f' },
        ],
      },
    },
    bare_arms: { l: 0.6, r: 0.86 }, // pushed up unevenly (the recipe does)
    legs: 'apart',
    props: ['usual_a_jie'],
  },
  p4_vivian_usual: {
    base: 'vivian',
    outfit: 'vivian.usual',
    garments: [g('top', 'toigo_female_suit'), g('shoes', 'toigo_ankle_boots_female')],
    remove: { top: ['brooch'] },
    dyes: { top: { flat: true, parts: { jacket: '#4a5462', skirt: '#434c59', shirt: '#cfd6df', buttons: '#1b1f28', rest: '#4a5462' } } },
    tailor: {
      top: {
        cloth: { '#cfd6df': 'poplin', rest: 'wool' }, weave: 0.7, seams: 0.8, folds: 0.35, strain: 0.05, relief: { '#cfd6df': 0.2, rest: 0.75 }, fade: 0, plain: ['#1b1f28'],
        marks: [
          { at: [-0.001, 1.19], size: [0.044, 0.34], svg: PLACKET, mode: 'line', raise: 0.0009, on: '#cfd6df' },
          { at: [-0.001, 1.157], size: [0.044, 0.23], svg: PRESSED_BUTTONS, mode: 'line', raise: 0.0012, on: '#cfd6df' },
        ],
      },
    },
    legs: 'together',
    props: ['usual_vivian'],
  },
  p4_wang_jie_usual: {
    base: 'wang_jie',
    outfit: 'wang_jie.usual',
    garments: [g('top', 'toigo_fisherman_sweater'), g('bottom', 'toigo_wool_pants'), g('shoes', 'toigo_ballet_flats'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_02')],
    dyes: { top: { flat: true, parts: { rest: '#7b8089' } }, bottom: { flat: true, parts: { rest: '#333a49' } } },
    tailor: {
      top: { cloth: 'fisherman', ribs: [0.5, 0.6], folds: 0, seams: 0.7, relief: 0.9, fade: 0.35, quality: 70 },
      bottom: { cloth: 'wool', folds: 1.3, seams: 1, relief: 0.5, fade: 0.25, hems: [{ from: 0, to: 0.3, deep: 0.02 }] },
    },
    bare_arms: { l: 0.62, r: 0.5 }, // she pushes them up (the recipe does)
    legs: 'together',
    props: ['usual_wang_jie'],
  },
  // ---- the men's socialite sets
  p4_lao_zhou_soc: {
    base: 'lao_zhou',
    outfit: 'lao_zhou.socialite',
    garments: [g('top', 'toigo_suit_with_dinner_jacket'), g('shoes', 'toigo_men_s_loafers')],
    remove: { top: ['bowtie'] },
    dyes: { top: { flat: true, parts: { jacket: '#3d0c16', trousers: '#1b1b20', collar: '#e2dacc', shirt: '#dad1c2', buttons: '#141318', rest: '#d3ccbf' } }, shoes: '#141416' },
    tailor: { top: { cloth: { '#dad1c2': 'poplin', '#e2dacc': 'poplin', rest: 'wool' }, weave: 0.25, seams: 1.2, folds: 2.6, strain: 0.6, armpit: 1.6, relief: 0.8, relief_soft: 3, fade: 0.3, plain: ['#141318'] } },
    surfaces: { top: { parts: { jacket: 'velvet', trousers: 'cloth', collar: 'cloth', shirt: 'cloth', buttons: 'satin' } }, shoes: 'leather' },
    rest_face: { mouthSmileLeft: 0.2, mouthDimpleLeft: 0.2, eyeSquintLeft: 0.1, eyeSquintRight: 0.1, browOuterUpRight: 0.15 },
    legs: 'apart',
    props: ['cellar4'],
  },
  p4_tony_soc: {
    base: 'tony',
    outfit: 'tony.socialite',
    garments: [g('top', 'toigo_suit_with_dinner_jacket'), g('shoes', 'toigo_men_s_loafers')],
    dyes: { top: { flat: true, parts: { jacket: '#dddcdb', trousers: '#14151d', collar: '#e4e4e6', shirt: '#dedee0', bowtie: '#0c0f17', buttons: '#141318', rest: '#dedee0' } }, shoes: '#141416' },
    tailor: { top: { cloth: { '#dedee0': 'poplin', '#e4e4e6': 'poplin', rest: 'wool' }, weave: 1.0, seams: 1.2, folds: 2.4, strain: 0.5, armpit: 1.4, relief: 0.6, relief_soft: 2, fade: 0.1, plain: ['#141318', '#0c0f17'] } },
    surfaces: { top: { parts: { jacket: 'cloth', trousers: 'cloth', collar: 'cloth', shirt: 'cloth', bowtie: 'satin', buttons: 'satin' } }, shoes: 'leather' },
    hair_finish: 'glossy',
    rest_face: { mouthSmileLeft: 0.42, mouthSmileRight: 0.42, cheekSquintLeft: 0.12, cheekSquintRight: 0.12, browInnerUp: 0.12 },
    legs: 'apart',
    props: ['client4'],
  },
  p4_qiang_ge_soc: {
    base: 'qiang_ge',
    outfit: 'qiang_ge.socialite',
    garments: [g('top', 'jpujolar_male_pajamas_01'), g('shoes', 'toigo_men_s_loafers'), g('headwear', 'toigo_maga_hat')],
    dyes: { top: { flat: true, parts: { rest: '#a8864f' } }, shoes: '#17171b', headwear: { color: '#141b33', flat: true } },
    tints: { hair: '#6b6764' },
    fit: { headwear: { tilt: -24, move: [0, 0.0277, 0.0118] } }, // as his usual cap
    surfaces: { top: { class: 'satin', roughness: 0.42, env: 0.75 }, shoes: 'leather' },
    rest_face: { mouthSmileLeft: 0.85, mouthSmileRight: 0.85, jawOpen: 0.33, mouthUpperUpLeft: 0.35, mouthUpperUpRight: 0.35, cheekSquintLeft: 0.6, cheekSquintRight: 0.6, eyeSquintLeft: 0.45, eyeSquintRight: 0.45, browOuterUpLeft: 0.2, browOuterUpRight: 0.2 },
    legs: 'apart',
    props: ['windfall4'],
  },
  p4_a_jie_soc: {
    base: 'a_jie',
    outfit: 'a_jie.socialite',
    garments: [g('top', 'toigo_suit_with_jacket_and_bowtie'), g('shoes', 'shoes05'), g('eyewear', 'spamrakuen_tbm_glasses_frames_01')],
    remove: { top: ['bowtie'] },
    dyes: { top: { flat: true, parts: { jacket: '#11203a', trousers: '#101722', shirt: '#dcdce0', buttons: '#0c0f17', rest: '#dcdce0' } } },
    tailor: { top: { weave: 0.3, seams: 1, folds: 1.3, strain: 0.3 } },
    surfaces: { top: { parts: { jacket: 'velvet', trousers: 'velvet', shirt: 'cloth', buttons: 'satin' } } },
    hair_style: 'soc_a_jie',
    hair_finish: 'glossy',
    rest_face: { mouthSmileLeft: 0.42, mouthSmileRight: 0.2, mouthPressLeft: 0.2, mouthPressRight: 0.2, browInnerUp: 0.25, cheekSquintLeft: 0.12 },
    legs: 'apart',
    props: ['ipo4'],
  },
  // 托尼 「猛男发布会」: face, body and design are the accepted overlay's; only its cloth is said here
  p4_tony_cos: {
    ...JSON.parse(fs.readFileSync('pipeline/characters/outfits/tony.cos.json', 'utf8')),
    // the neck of a strongman runs into the wide jaw without a crease between them
    shape_keys: JSON.parse(fs.readFileSync('pipeline/characters/outfits/tony.cos.json', 'utf8')).shape_keys.map((key) => ({
      ...key,
      soften: [{ at: [0.066, 1.535, 0.072], size: [0.024, 0.024, 0.040], rounds: 14 }, { at: [0.028, 1.548, 0.118], size: [0.032, 0.018, 0.028], rounds: 6 }],
    })),
    props: ['lapels4'], // nothing added: the lapels pressed onto the front (their points stood off, a slit on the left)
    // without the shirt's cuffs (they were the dark lining's colour and hardly showed): on the table's side the sleeve is pressed onto
    // the arm (fit.top.sleeves), cuff and sleeve lay a fraction of a millimetre apart there, and the cuff came through the sleeve as a
    // dark zigzag at the wrist, right under the player's eyes holding the phone
    remove: { top: ['tie', 'cuffs'] },
    tailor: {
      top: {
        cloth: { '#dcd9d0': 'poplin', rest: 'wool' }, bleed: 6, weave: 1.2, // (bleed: the opening under the breast pocket's welt showed the picture's grey as a slit) seams: 1.15, folds: 1.5, strain: 0.35, relief: { '#dcd9d0': 0.5, rest: 1.15 }, relief_soft: 2, fade: 0.12, plain: ['#111b3c'],
        marks: [
          { at: [-0.0095, 1.17], size: [0.34, 0.30], svg: PULLED, mode: 'relief', raise: 0.007, on: '#1c2e63' },
          { at: [0, 1.42], size: [0.05, 0.40], svg: CREAM_PLACKET, mode: 'line', raise: 0.0008, on: '#dcd9d0' },
        ],
      },
    },
  },
  p4_a_jie_cos: {
    base: 'a_jie',
    outfit: 'a_jie.cos',
    garments: [g('top', 'toigo_basic_tucked_t-shirt'), g('bottom', 'toigo_wool_pants'), g('shoes', 'shoes05'), g('eyewear', 'spamrakuen_tbm_glasses_frames_01')],
    dyes: { top: { flat: true, parts: { rest: '#74777c' } }, bottom: { flat: true, parts: { rest: '#39506f' } } },
    tuck: { bottom: 'top' },
    tailor: {
      top: { cloth: 'jersey', folds: 0.3, seams: 1, relief: 1.1, relief_soft: 3, fade: 0.25, hems: [{ from: 1.40, to: 1.6, deep: 0.02, rib: true, ribs: 170 }, { from: 0.9, to: 1.40, deep: 0.022 }] },
      bottom: { cloth: 'denim', folds: 0.7, seams: 1.2, relief: 0.7, relief_soft: 2, fade: 0.6, thread: '#6d6a66', hems: [{ from: 0, to: 0.3, deep: 0.02 }], marks: [{ at: [0, 0.93], size: [0.24, 0.16], svg: JEANS_FRONT, mode: 'line', raise: 0.0012 }] },
    },
    legs: 'apart',
    props: ['twenty4'],
  },
  p4_qiang_ge_cos: {
    base: 'qiang_ge',
    outfit: 'qiang_ge.cos',
    garments: [g('top', 'toigo_fisherman_sweater'), g('bottom', 'toigo_wool_pants'), g('shoes', 'shoes03'), g('headwear', 'toigo_maga_hat')],
    dyes: { top: { flat: true, parts: { rest: '#5f655c' } }, bottom: { flat: true, parts: { rest: '#6b6354' } }, headwear: { color: '#33466b', flat: true } },
    tints: { hair: '#6b6764' },
    fit: { headwear: { tilt: -24, move: [0, 0.0277, 0.0118] }, top: { sleeves: { gap: 0.0005, squash: 0.06 } } }, // the cap as his usual one
    tuck: { bottom: 'top' },
    tailor: {
      top: { cloth: 'jersey', weave: 1.4, seams: 0.9, folds: 0.3, relief: 1.1, relief_soft: 3, fade: 0.35, hems: [{ from: 1.25, to: 1.7, deep: 0.036, rib: true, ribs: 150 }] },
      bottom: { cloth: 'twill', folds: 0.6, seams: 1.2, relief: 0.8, relief_soft: 2, fade: 0.55, hems: [{ from: 0, to: 0.3, deep: 0.02 }] },
    },
    legs: 'apart',
    props: ['outram4'],
  },
  // ---- the women's socialite sets
  p4_wang_jie_soc: {
    base: 'wang_jie',
    outfit: 'wang_jie.socialite',
    garments: [g('shoes', 'toigo_ballet_flats'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_02')],
    dyes: { shoes: flat('#17171a') },
    tints: { hair: '#514a49', eyewear: '#7a4a1e' },
    surfaces: { shoes: 'leather' },
    look: { lips: '#8c1f26', lip_strength: 1, lip_gradient: 0, lip_gloss: 0.3, shadow: '#3c6275', shadow_strength: 0.3, liner: 0.85, lash_line: 1, lash_strength: 0.95, highlight: 0.55, blush_strength: 0.16 },
    rest_face: { eyeBlinkLeft: 0.18, eyeBlinkRight: 0.18, browOuterUpRight: 0.16, browOuterUpLeft: 0.06, mouthPressLeft: 0.1, mouthPressRight: 0.1 },
    legs: 'together',
    props: ['oldmoney4'],
  },
  p4_vivian_soc: {
    base: 'vivian',
    outfit: 'vivian.socialite',
    garments: [g('shoes', 'toigo_mj_cloth_shoes')],
    dyes: { shoes: flat('#100f12') },
    surfaces: { shoes: 'leather' },
    look: { lips: '#8f1626', lip_strength: 1, lip_gradient: 0, lip_gloss: 0.45, blush: '#c98f8f', blush_strength: 0.12, blush_nose: 0, shadow: '#4a3038', shadow_strength: 0.5, liner: 1, lash_line: 1.3, wing: 0.8, lower_liner: 0.3, lash_strength: 1, highlight: 0.7, dark_circles: 0 },
    rest_face: { eyeBlinkLeft: 0.22, eyeBlinkRight: 0.22, mouthPressLeft: 0.08, mouthPressRight: 0.08, mouthSmileRight: 0.08 },
    legs: 'together',
    hair_style: 'soc_vivian',
    hair_finish: 'glossy',
    props: ['redcarpet4'],
  },
  p4_xiao_tang_soc: {
    base: 'xiao_tang',
    outfit: 'xiao_tang.socialite',
    garments: [g('shoes', 'toigo_mj_cloth_shoes')],
    dyes: { shoes: flat('#141316') },
    surfaces: { shoes: 'leather' },
    look: { lips: '#a8424c', lip_strength: 0.85, lip_gradient: 0.3, lip_gloss: 0.3, blush: '#cf8d84', blush_strength: 0.14, blush_nose: 0, shadow: '#6e5648', shadow_strength: 0.3, liner: 0.9, lash_line: 1.1, wing: 0.35, lash_strength: 0.9, highlight: 0.5, dark_circles: 0 },
    rest_face: { mouthSmileLeft: 0.2, mouthSmileRight: 0.2, mouthPressLeft: 0.12, mouthPressRight: 0.12, browInnerUp: 0.2, eyeWideLeft: 0.04, eyeWideRight: 0.04 },
    legs: 'together',
    props: ['firstparty4'],
  },
  p4_keke_soc: {
    base: 'keke',
    outfit: 'keke.socialite',
    garments: [g('shoes', 'toigo_mj_cloth_shoes'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_03')],
    fit: { eyewear: { move: [0, 0, 0.005] } }, // the frame's top rim clear of her pupils when she looks down at her cards
    dyes: { shoes: flat('#6e7078') },
    surfaces: { shoes: 'leather' },
    tints: { eyewear: '#a8823c' },
    look: { lips: '#5e1a30', lip_strength: 1, lip_gradient: 0, lip_gloss: 0.4, blush_strength: 0.1, blush_nose: 0, shadow: '#4d5a4a', shadow_strength: 0.5, liner: 1, lash_line: 1.4, wing: 1, lower_liner: 0.35, lash_strength: 1, highlight: 0.7, dark_circles: 0, brow: '#5b2c40' },
    rest_face: { eyeBlinkLeft: 0.3, eyeBlinkRight: 0.3, browOuterUpLeft: 0.3, mouthSmileLeft: 0.14, mouthPressRight: 0.1 },
    legs: 'together',
    hair_style: 'soc_keke',
    hair_finish: 'glossy',
    props: ['gallery4'],
  },
  // ---- the men's cosplays
  p4_lao_zhou_cos: {
    base: 'lao_zhou',
    outfit: 'lao_zhou.cos',
    garments: [g('top', 'toigo_fisherman_sweater'), g('bottom', 'toigo_wool_pants'), g('shoes', 'shoes01'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_03')],
    dyes: { top: { flat: true, parts: { rest: '#26262b' } }, bottom: { flat: true, parts: { rest: '#2c2d35' } }, shoes: '#141416' },
    tuck: { bottom: 'top' },
    tailor: { top: { weave: 0, seams: 1, folds: 2.6, relief: 0.5, relief_soft: 2 }, bottom: { weave: 0.6, seams: 1, folds: 1.6, relief: 0.5, relief_soft: 2 } },
    surfaces: { top: 'leather', shoes: 'leather' },
    tints: { eyewear: '#1c1c1e' },
    rest_face: { browOuterUpLeft: 0.28, eyeSquintLeft: 0.12, eyeSquintRight: 0.12, mouthSmileLeft: 0.24, mouthDimpleLeft: 0.2 },
    legs: 'apart',
    props: ['biker4'],
  },
};

const only = process.argv.slice(2);
const outDir = 'pipeline/outfits/trial';
for (const [name, overlay] of Object.entries(OUTFITS)) {
  if (only.length && !only.includes(name)) continue;
  fs.writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify(overlay, null, 2) + '\n');
  console.log('wrote', name);
}
