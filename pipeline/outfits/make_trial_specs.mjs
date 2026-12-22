// Writes the outfit trial specs: each one is a character spec from pipeline/characters/ with its
// clothes (and sometimes hair or hair colour) swapped. Nothing here is final; the trials only show
// how candidate garments sit on the cast.
//   node pipeline/outfits/make_trial_specs.mjs [name...]
// Build one:  blender.exe -b --python pipeline/blender/build_character.py -- --spec pipeline/outfits/trial/<name>.json --out captures/outfits/<name> --preview
//
// Slots: top / bottom / dress / outer hide the skin under them; any other slot name (gloves, legs,
// neck, ears, ring, horns, beard) is exported as its own part. Two garments that need different
// dyes need different slots.
import fs from 'node:fs';
import path from 'node:path';

const g = (slot, asset) => ({ slot, asset });
// 强哥 keeps his cap in every outfit, but the trials leave it off: the Blender preview shows the cap asset's own
// texture (lettering included), which only the web build drops. The cap's fit is already known from his own build.

const TRIALS = {
  // ---------------------------------------------------------------- 原始人
  caveman_lao_zhou: { base: 'lao_zhou', garments: [g('top', 'aethelraed_unraed_male_chiton')], dyes: { top: '#8a6238' } },
  caveman_qiang_ge: {
    base: 'qiang_ge',
    garments: [g('top', 'el_toba_jacket_t01'), g('bottom', 'culturalibre_broken_trousers'), g('beard', 'rehmanpolanski_beard_viking')],
    dyes: { bottom: '#5b4632' },
    tints: { hair: '#6b6764', beard: '#6b6764' },
  },
  caveman_wang_jie: {
    base: 'wang_jie',
    garments: [g('dress', 'toigo_cut_outs_dress'), g('shoes', 'toigo_flats'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_02')],
  },
  caveman_keke: {
    base: 'keke',
    garments: [g('dress', 'toigo_keyhole_neck_dress'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_03')],
    tints: { hair: '#d97fc6', eyewear: '#c8a45c' },
  },
  // the one-shoulder tunic on a woman
  caveman_vivian: { base: 'vivian', garments: [g('dress', 'aethelraed_unraed_male_chiton')], dyes: { dress: '#b08a52' }, tints: { hair: '#2b2424' } },
  // his own overalls in hide colours, instead of the tee and ragged trousers
  caveman_qiang_ge_overalls: {
    base: 'qiang_ge',
    garments: [g('top', 'male_worksuit01'), g('beard', 'rehmanpolanski_beard_viking')],
    dyes: { top: '#8a6238' },
    tints: { hair: '#6b6764', beard: '#6b6764' },
  },
  caveman_xiao_tang: {
    base: 'xiao_tang',
    garments: [g('top', 'el_toba_jacket_t01'), g('bottom', 'culturalibre_broken_trousers')],
    dyes: { bottom: '#6b4a2e' },
  },
  caveman_tony: {
    base: 'tony',
    garments: [g('top', 'rehmanpolanski_viking_tunic'), g('bottom', 'rehmanpolanski_viking_pants'), g('shoes', 'rehmanpolanski_viking_boots')],
    dyes: { top: '#a07a44', bottom: '#5b4632' },
  },
  caveman_a_jie: {
    base: 'a_jie',
    garments: [g('top', 'el_toba_jacket_t01'), g('bottom', 'culturalibre_broken_trousers'), g('eyewear', 'spamrakuen_tbm_glasses_frames_01')],
    dyes: { bottom: '#5b4632' },
  },
  // ---------------------------------------------------------------- 名流
  socialite_vivian: {
    base: 'vivian',
    garments: [g('dress', 'toigo_halter_dress_with_fluted_skirt'), g('gloves', 'toigo_long_gloves'), g('legs', 'jackeboone_nylons_mit_naht_black'), g('shoes', 'toigo_stiletto_booties'), g('ears', 'toigo_pearl_earrings')],
    dyes: { dress: '#7a1220', shoes: '#1c1c20' },
    tints: { hair: '#2b2424' },
  },
  socialite_xiao_tang: {
    base: 'xiao_tang',
    garments: [g('dress', 'kwnet_at_blackdress'), g('neck', 'toigo_pearl_necklace'), g('gloves', 'toigo_hand_gloves'), g('shoes', 'toigo_ballet_flats_with_bows')],
    dyes: { gloves: '#f3f1ec', shoes: '#1c1c20' },
  },
  socialite_wang_jie: {
    base: 'wang_jie',
    garments: [g('dress', 'aethelraed_unraed_flapper_dress_1'), g('headwear', 'aethelraed_unraed_cloche_hat'), g('neck', 'toigo_pearl_necklace'), g('shoes', 'toigo_ballet_flats'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_02')],
    dyes: { dress: '#5a1f4a', headwear: '#5a1f4a' },
  },
  socialite_lao_zhou: {
    base: 'lao_zhou',
    garments: [g('top', 'mindfront_f_kimono'), g('shoes', 'toigo_men_s_loafers')],
    dyes: { top: '#5a1020' },
  },
  socialite_qiang_ge: {
    base: 'qiang_ge',
    garments: [g('top', 'jpujolar_male_pajamas_01'), g('shoes', 'toigo_men_s_loafers'), g('ring', 'joachip_ring_1')],
    dyes: { top: '#b8923a' },
    tints: { hair: '#6b6764' },
  },
  socialite_keke: {
    base: 'keke',
    garments: [g('dress', 'toigo_midi_halter_dress'), g('legs', 'jackeboone_nylons_mit_naht_black'), g('shoes', 'toigo_stiletto_booties'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_03')],
    dyes: { dress: '#1f5a48', shoes: '#1c1c20' },
    tints: { hair: '#d97fc6', eyewear: '#c8a45c' },
  },
  socialite_tony: {
    base: 'tony',
    garments: [g('top', 'toigo_suit_with_jacket_and_bowtie'), g('shoes', 'toigo_men_s_loafers')],
    dyes: { top: '#1f6a4a' },
  },
  socialite_a_jie: {
    base: 'a_jie',
    garments: [g('top', 'toigo_male_double-breasted_suit'), g('shoes', 'shoes04'), g('eyewear', 'spamrakuen_tbm_glasses_frames_01')],
    dyes: { top: '#27335f' },
  },
  // ---------------------------------------------------------------- 整活
  cos_lao_zhou: {
    base: 'lao_zhou',
    garments: [g('outer', 'mrgreaterthan_vietnam_military_jacket'), g('bottom', 'toigo_wool_pants'), g('shoes', 'shoes03'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_03')],
    dyes: { outer: '#161618', bottom: '#1a1a1c' },
    tints: { hair: '#55504e', eyewear: '#3a3a3e' },
  },
  cos_a_jie: {
    base: 'a_jie',
    garments: [g('top', 'toigo_basic_tucked_t-shirt'), g('bottom', 'toigo_wool_pants'), g('shoes', 'shoes05'), g('eyewear', 'spamrakuen_tbm_glasses_frames_01')],
    dyes: { bottom: '#415f93' },
    tuck: { bottom: 'top' },
  },
  // stand-in: the suit's tie and shirt are part of the one mesh, so the dye turns them blue too
  cos_tony: {
    base: 'tony',
    hair: 'short02',
    garments: [g('top', 'toigo_male_suit_3'), g('shoes', 'shoes04'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_04')],
    dyes: { top: '#2748b8' },
  },
  cos_qiang_ge: {
    base: 'qiang_ge',
    garments: [g('top', 'toigo_fisherman_sweater'), g('bottom', 'toigo_wool_pants'), g('shoes', 'shoes03')],
    dyes: { top: '#5d6b5a', bottom: '#a8946c' },
    tints: { hair: '#6b6764' },
    tuck: { bottom: 'top' },
  },
  cos_xiao_tang: {
    base: 'xiao_tang',
    garments: [g('dress', 'kwnet_at_blackdress'), g('legs', 'jackeboone_nylons_mit_naht_black'), g('shoes', 'toigo_ballet_flats_with_bows')],
    dyes: { dress: { color: '#22366b', flat: true }, legs: { color: '#f2f2f0', flat: true }, shoes: '#1c1c20' },
    tints: { hair: '#3f7fe0' },
  },
  cos_wang_jie: {
    base: 'wang_jie',
    garments: [g('dress', 'toigo_halter_dress_with_fluted_skirt'), g('outer', 'toigo_bolero_jacket'), g('horns', 'culturalibre_minotaur_horns'), g('shoes', 'toigo_ballet_flats'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_02')],
    dyes: { dress: '#efe6cf', outer: '#c9a44a', horns: '#e9dcc0' },
    tints: { hair: '#e8e4dc' },
    fit: { horns: { scale: 0.6, move: [0, 0, -0.05] } },
  },
  cos_vivian: {
    base: 'vivian',
    garments: [g('dress', 'toigo_camisole_dress_with_full_skirt'), g('gloves', 'toigo_long_gloves'), g('shoes', 'toigo_ankle_boots_female')],
    dyes: { dress: '#6a3fb0', gloves: '#3a2a78' },
    tints: { hair: '#5a55c8', shoes: '#2b2624' },
  },
  cos_keke: {
    base: 'keke',
    garments: [g('dress', 'toigo_camisole_dress_with_full_skirt'), g('outer', 'toigo_bolero_jacket'), g('shoes', 'toigo_ankle_boots_female'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_03')],
    dyes: { dress: '#efe2c4', outer: '#1b1b1e' },
    tints: { hair: '#e0723a', eyewear: '#c8a45c', shoes: '#2b2624' },
    look: { hair_streaks: { color: '#f4b07a', share: 0.3 } },
  },
  // ---------------------------------------------------------------- seated check
  // Outfits the unchanged build script can already make, with the web build's flat dyes, for a look at the table.
  seated_a_jie_grey: {
    base: 'a_jie',
    garments: [g('top', 'toigo_basic_tucked_t-shirt'), g('bottom', 'toigo_wool_pants'), g('shoes', 'shoes05'), g('eyewear', 'spamrakuen_tbm_glasses_frames_01')],
    dyes: { bottom: '#415f93' },
    tuck: { bottom: 'top' },
  },
  seated_qiang_ge_gold: {
    base: 'qiang_ge',
    garments: [g('top', 'jpujolar_male_pajamas_01'), g('shoes', 'toigo_men_s_loafers'), g('ring', 'joachip_ring_1'), g('headwear', 'toigo_maga_hat')],
    dyes: { top: { color: '#c9a13a', flat: true }, ring: { color: '#d9b24a', flat: true }, headwear: { color: '#46597f', flat: true } },
    tints: { hair: '#6b6764' },
    fit: { headwear: { tilt: -9, move: [0, 0.004, 0.006] } },
  },
  seated_keke_cos: {
    base: 'keke',
    garments: [g('dress', 'toigo_camisole_dress_with_full_skirt'), g('outer', 'toigo_bolero_jacket'), g('shoes', 'toigo_ankle_boots_female'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_03')],
    dyes: { dress: { color: '#efe2c4', flat: true }, outer: { color: '#1b1b1e', flat: true } },
    tints: { hair: '#e0723a', eyewear: '#c8a45c', shoes: '#2b2624' },
  },
  seated_xiao_tang_black: {
    base: 'xiao_tang',
    garments: [g('dress', 'kwnet_at_blackdress'), g('neck', 'toigo_pearl_necklace'), g('gloves', 'toigo_hand_gloves'), g('shoes', 'toigo_ballet_flats_with_bows')],
    dyes: { dress: { color: '#17171a', flat: true }, gloves: { color: '#f3f1ec', flat: true }, shoes: '#1c1c20' },
  },
  seated_xiao_tang_cos: {
    base: 'xiao_tang',
    garments: [g('dress', 'kwnet_at_blackdress'), g('legs', 'jackeboone_nylons_mit_naht_black'), g('shoes', 'toigo_ballet_flats_with_bows')],
    dyes: { dress: { color: '#22366b', flat: true }, legs: { color: '#f2f2f0', flat: true }, shoes: '#1c1c20' },
    tints: { hair: '#3f7fe0' },
  },
  seated_vivian_gown: {
    base: 'vivian',
    garments: [g('dress', 'toigo_halter_dress_with_fluted_skirt'), g('gloves', 'toigo_long_gloves'), g('legs', 'jackeboone_nylons_mit_naht_black'), g('shoes', 'toigo_stiletto_booties'), g('ears', 'toigo_pearl_earrings')],
    dyes: { dress: { color: '#8a1528', flat: true }, gloves: { color: '#141416', flat: true }, legs: { color: '#1a1a1d', flat: true }, shoes: '#1c1c20' },
    tints: { hair: '#2b2424' },
  },
  seated_lao_zhou_robe: {
    base: 'lao_zhou',
    garments: [g('top', 'mindfront_f_kimono'), g('bottom', 'toigo_wool_pants'), g('shoes', 'toigo_men_s_loafers'), g('ring', 'joachip_ring_1')],
    dyes: { top: { color: '#6a1424', flat: true }, bottom: '#17171a', ring: { color: '#d9b24a', flat: true } },
  },
  seated_wang_jie_leopard: {
    base: 'wang_jie',
    garments: [g('dress', 'toigo_cut_outs_dress'), g('shoes', 'toigo_flats'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_02')],
  },
  // ---------------------------------------------------------------- game view
  // Built with --preview so that character.blend is kept: pipeline/outfits/props/try_on.py then edits garments and
  // adds the scripted props on that character, and the result goes to client/public/models/v2/trial_<name>.
  game_qiang_ge_outram: {
    base: 'qiang_ge',
    garments: [g('top', 'toigo_fisherman_sweater'), g('bottom', 'toigo_wool_pants'), g('shoes', 'shoes03'), g('headwear', 'toigo_maga_hat')],
    dyes: { top: '#6f7a68', bottom: '#b9a47a', headwear: { color: '#46597f', flat: true } },
    tints: { hair: '#6b6764' },
    fit: { headwear: { tilt: -9, move: [0, 0.004, 0.006] } },
    tuck: { bottom: 'top' },
  },
  game_xiao_tang_whale: {
    base: 'xiao_tang',
    garments: [g('top', 'toigo_turtle_neck'), g('bottom', 'toigo_long_full_skirt'), g('legwear', 'jackeboone_nylons_mit_naht_black'), g('shoes', 'toigo_mj_cloth_shoes')],
    dyes: { top: { color: '#22366b', flat: true }, bottom: { color: '#22366b', flat: true }, legwear: { color: '#f5f5f2', flat: true }, shoes: { color: '#1b2a55', flat: true } },
    tints: { hair: '#3f7fe0' },
  },
  game_wang_jie_dragon: {
    base: 'wang_jie',
    garments: [g('top', 'toigo_turtleneck_halter_top'), g('bottom', 'toigo_long_full_skirt'), g('shoes', 'toigo_stiletto_booties'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_02')],
    dyes: { top: { color: '#f6f4f8', flat: true }, bottom: { color: '#f6f4f8', flat: true }, shoes: { color: '#f6f4f8', flat: true } },
    tints: { hair: '#f2f0f5' },
    hair: 'long01',
    look: { iris: '#b9a6e0' },
  },
  game_vivian_cat: {
    base: 'vivian',
    garments: [g('top', 'toigo_camisole_top'), g('bottom', 'toigo_tiered_skirt'), g('shoes', 'toigo_ankle_boots_female')],
    dyes: { top: { color: '#2c2a6b', flat: true }, bottom: { color: '#f5f5f2', flat: true }, shoes: { color: '#3a2f7a', flat: true } },
    tints: { hair: '#6b6fe6' },
    hair: 'long01',
  },
  game_keke_scholar: {
    base: 'keke',
    garments: [g('top', 'jwoodwor_bth_shirt_white'), g('bottom', 'toigo_long_full_skirt'), g('gloves', 'toigo_hand_gloves'), g('shoes', 'toigo_ankle_boots_female'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_03')],
    dyes: { top: { color: '#f1e9d6', flat: true }, bottom: { color: '#f1e9d6', flat: true }, gloves: { color: '#f5f5f2', flat: true }, shoes: { color: '#f5f5f2', flat: true } },
    tints: { hair: '#e8762c', eyewear: '#c8a45c' },
    hair: 'long01',
  },
  game_wang_jie_oldmoney: {
    base: 'wang_jie',
    garments: [g('top', 'toigo_shift_dress'), g('legwear', 'jackeboone_nylons_mit_naht_black'), g('shoes', 'toigo_stiletto_booties'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_02')],
    dyes: { top: { color: '#0f5c5a', flat: true }, legwear: { color: '#3a2c2a', flat: true }, shoes: { color: '#2a1a12', flat: true } },
    tints: { hair: '#5e5552', eyewear: '#7a4a1e' },
  },
  game_xiao_tang_poncho: {
    base: 'xiao_tang',
    garments: [g('top', 'el_toba_jacket_t01'), g('bottom', 'culturalibre_broken_trousers'), g('shoes', 'rehmanpolanski_viking_boots')],
    dyes: { top: '#a8845c', bottom: '#8a6a48', shoes: '#7a5a3a' },
    tints: { hair: '#6a4532' },
  },
  game_a_jie_furvest: {
    base: 'a_jie',
    garments: [g('top', 'el_toba_jacket_t01'), g('bottom', 'culturalibre_broken_trousers'), g('shoes', 'rehmanpolanski_viking_boots'), g('eyewear', 'spamrakuen_tbm_glasses_frames_01')],
    dyes: { top: '#a8845c', bottom: '#7a5c40', shoes: '#6a4a30' },
    tints: { hair: '#2a2625' },
  },
  game_lao_zhou_biker: {
    base: 'lao_zhou',
    garments: [g('top', 'toigo_fisherman_sweater'), g('bottom', 'toigo_wool_pants'), g('shoes', 'shoes01'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_03')],
    dyes: { top: { color: '#141416', flat: true }, bottom: { color: '#17171a', flat: true }, shoes: '#141416' },
    tints: { hair: '#55504e', eyewear: '#1c1c1e' },
    tuck: { bottom: 'top' },
  },
  game_tony_bluesuit: {
    base: 'tony',
    garments: [g('top', 'toigo_male_suit_3'), g('shoes', 'shoes04')],
    dyes: { top: { color: '#ffffff', flat: true }, shoes: '#1c1c20' },
    tints: { hair: '#2e2420' },
    look: { stubble: 0.5 },
    extra: { rest_face: { browDownLeft: 0.75, browDownRight: 0.75, eyeSquintLeft: 0.35, eyeSquintRight: 0.35, mouthPressLeft: 0.5, mouthPressRight: 0.5, noseSneerLeft: 0.2, noseSneerRight: 0.2, mouthFrownLeft: 0.2, mouthFrownRight: 0.2 } },
  },
  // ---------------------------------------------------------------- pass 3: short hems, stockings, heels, tails
  // (skirts, stockings, heels and tails are scripted: pipeline/outfits/props/try_on.py, same name as the recipe)
  p3_xiao_tang_cos: {
    base: 'xiao_tang',
    garments: [g('top', 'toigo_turtle_neck'), g('shoes', 'toigo_mj_cloth_shoes')],
    dyes: { top: { color: '#22366b', flat: true }, shoes: { color: '#1b2a55', flat: true } },
    tints: { hair: '#3f7fe0' },
  },
  p3_vivian_soc: {
    base: 'vivian',
    garments: [g('dress', 'toigo_halter_dress_with_fluted_skirt'), g('gloves', 'toigo_long_gloves'), g('shoes', 'toigo_heels_with_lace_frill_socks'), g('ears', 'toigo_pearl_earrings')],
    dyes: { dress: { color: '#8a1528', flat: true }, gloves: { color: '#141416', flat: true }, shoes: { color: '#101012', flat: true } },
    tints: { hair: '#2b2424' },
  },
  p3_wang_jie_soc: {
    base: 'wang_jie',
    garments: [g('dress', 'toigo_shift_dress'), g('shoes', 'toigo_ballet_flats'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_02')],
    dyes: { dress: { color: '#0f5c4a', flat: true }, shoes: { color: '#141416', flat: true } },
    tints: { hair: '#5e5552', eyewear: '#7a4a1e' },
  },
  p3_keke_soc: {
    base: 'keke',
    garments: [g('dress', 'toigo_midi_halter_dress'), g('shoes', 'toigo_heels_with_lace_frill_socks'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_03')],
    dyes: { dress: { color: '#12704f', flat: true }, shoes: { color: '#c9a13a', flat: true } },
    tints: { hair: '#e86aa8', eyewear: '#c8a45c' },
  },
  p3_xiao_tang_soc: {
    base: 'xiao_tang',
    garments: [g('dress', 'kwnet_at_blackdress'), g('gloves', 'toigo_hand_gloves'), g('shoes', 'toigo_heels_with_lace_frill_socks')],
    dyes: { dress: { color: '#17171a', flat: true }, gloves: { color: '#f3f1ec', flat: true }, shoes: { color: '#141416', flat: true } },
  },
  p3_wang_jie_cos: {
    base: 'wang_jie',
    garments: [g('top', 'toigo_turtleneck_halter_top'), g('shoes', 'toigo_heels_with_lace_frill_socks'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_02')],
    dyes: { top: { color: '#f6f4f8', flat: true }, shoes: { color: '#f6f4f8', flat: true } },
    tints: { hair: '#f1eff4', eyewear: '#a8322c' },
    look: { iris: '#b9a6e8' },
  },
  p3_vivian_cos: {
    base: 'vivian',
    garments: [g('top', 'toigo_camisole_top'), g('shoes', 'toigo_mj_cloth_shoes')],
    dyes: { top: { color: '#2c2a6b', flat: true }, shoes: { color: '#5a4fd0', flat: true } },
    tints: { hair: '#6b6fe6' },
    hair: 'long01',
  },
  p3_keke_cos: {
    base: 'keke',
    garments: [g('top', 'jwoodwor_bth_shirt_white'), g('gloves', 'toigo_hand_gloves'), g('shoes', 'toigo_stiletto_booties'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_03')],
    dyes: { top: { color: '#f1e9d6', flat: true }, gloves: { color: '#f5f5f2', flat: true }, shoes: { color: '#f5f5f2', flat: true } },
    tints: { hair: '#e8762c', eyewear: '#c8a45c' },
    hair: 'long01',
  },
  // the men's sets and the caveman line (pass 3)
  p3_qiang_ge_cos: {
    base: 'qiang_ge',
    garments: [g('top', 'toigo_fisherman_sweater'), g('bottom', 'toigo_wool_pants'), g('shoes', 'shoes03'), g('headwear', 'toigo_maga_hat')],
    dyes: { top: '#6f7a68', bottom: '#b9a47a', headwear: { color: '#46597f', flat: true } },
    tints: { hair: '#6b6764' },
    fit: { headwear: { tilt: -9, move: [0, 0.004, 0.006] } },
    tuck: { bottom: 'top' },
  },
  p3_lao_zhou_cos: {
    base: 'lao_zhou',
    garments: [g('top', 'toigo_fisherman_sweater'), g('bottom', 'toigo_wool_pants'), g('shoes', 'shoes01'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_03')],
    dyes: { top: { color: '#141416', flat: true }, bottom: { color: '#17171a', flat: true }, shoes: '#141416' },
    tints: { hair: '#55504e', eyewear: '#1c1c1e' },
    tuck: { bottom: 'top' },
  },
  p3_tony_cos: {
    base: 'tony',
    garments: [g('top', 'toigo_male_suit_3'), g('shoes', 'shoes04')],
    dyes: { top: '#2748b8', shoes: '#1c1c20' },
    tints: { hair: '#2e2420' },
  },
  p3_a_jie_cos: {
    base: 'a_jie',
    garments: [g('top', 'toigo_basic_tucked_t-shirt'), g('bottom', 'toigo_wool_pants'), g('shoes', 'shoes05'), g('eyewear', 'spamrakuen_tbm_glasses_frames_01')],
    dyes: { top: { color: '#8c8f94', flat: true }, bottom: { color: '#415f93', flat: true } },
    tuck: { bottom: 'top' },
  },
  p3_lao_zhou_soc: {
    base: 'lao_zhou',
    garments: [g('top', 'toigo_suit_with_dinner_jacket'), g('shoes', 'toigo_men_s_loafers')],
    dyes: { top: '#5a1020', shoes: '#141416' },
  },
  p3_a_jie_soc: {
    base: 'a_jie',
    garments: [g('top', 'toigo_suit_with_jacket_and_bowtie'), g('shoes', 'shoes05'), g('eyewear', 'spamrakuen_tbm_glasses_frames_01')],
    dyes: { top: '#1b2550' },
  },
  p3_tony_soc: {
    base: 'tony',
    garments: [g('top', 'toigo_suit_with_dinner_jacket'), g('shoes', 'toigo_men_s_loafers')],
    dyes: { shoes: '#141416' },
  },
  p3_qiang_ge_soc: {
    base: 'qiang_ge',
    garments: [g('top', 'jpujolar_male_pajamas_01'), g('shoes', 'toigo_men_s_loafers'), g('headwear', 'toigo_maga_hat')],
    dyes: { top: '#b8923a', headwear: { color: '#46597f', flat: true } },
    tints: { hair: '#6b6764' },
    fit: { headwear: { tilt: -9, move: [0, 0.004, 0.006] } },
  },
  p3_lao_zhou_cave: { base: 'lao_zhou', garments: [g('top', 'aethelraed_unraed_male_chiton')], dyes: { top: '#8a6238' } },
  p3_vivian_cave: {
    base: 'vivian',
    garments: [g('dress', 'toigo_camisole_dress_with_full_skirt')],
    dyes: { dress: '#c9a25a' },
    tints: { hair: '#2b2424' },
  },
  p3_a_jie_cave: {
    base: 'a_jie',
    garments: [g('top', 'el_toba_jacket_t01'), g('bottom', 'culturalibre_broken_trousers'), g('eyewear', 'spamrakuen_tbm_glasses_frames_01')],
    dyes: { top: '#a8845c', bottom: '#5b4632' },
  },
  p3_wang_jie_cave: {
    base: 'wang_jie',
    garments: [g('dress', 'toigo_cut_outs_dress'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_02')],
  },
  p3_xiao_tang_cave: { base: 'xiao_tang', garments: [g('top', 'el_toba_jacket_t01')], dyes: { top: '#a8845c' } },
  p3_tony_cave: {
    base: 'tony',
    garments: [g('top', 'rehmanpolanski_viking_tunic'), g('bottom', 'rehmanpolanski_viking_pants'), g('shoes', 'rehmanpolanski_viking_boots')],
    dyes: { top: '#a07a44', bottom: '#5b4632' },
  },
  p3_qiang_ge_cave: {
    base: 'qiang_ge',
    garments: [g('top', 'male_worksuit01'), g('beard', 'rehmanpolanski_beard_viking'), g('headwear', 'toigo_maga_hat')],
    dyes: { top: '#8a6238', headwear: { color: '#46597f', flat: true } },
    tints: { hair: '#6b6764', beard: '#6b6764' },
    fit: { headwear: { tilt: -9, move: [0, 0.004, 0.006] } },
  },
  p3_keke_cave: {
    base: 'keke',
    garments: [g('dress', 'toigo_keyhole_neck_dress'), g('eyewear', 'spamrakuen_sagerfrogs_glasses_03')],
    tints: { hair: '#d97fc6', eyewear: '#c8a45c' },
  },
};

const only = process.argv.slice(2);
const outDir = 'pipeline/outfits/trial';
fs.mkdirSync(outDir, { recursive: true });
for (const [name, trial] of Object.entries(TRIALS)) {
  if (only.length && !only.includes(name)) continue;
  const spec = JSON.parse(fs.readFileSync(path.join('pipeline/characters', `${trial.base}.json`), 'utf8'));
  spec.id = name;
  spec.garments = trial.garments;
  for (const key of ['dyes', 'tints', 'fit', 'tuck']) {
    if (trial[key]) spec[key] = trial[key];
    else if (key !== 'tints') delete spec[key];
  }
  if (trial.hair) spec.hair = trial.hair;
  if (trial.look) spec.look = { ...spec.look, ...trial.look };
  for (const [key, value] of Object.entries(trial.extra ?? {})) spec[key] = value;
  fs.writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify(spec, null, 2) + '\n');
  console.log('wrote', name);
}
