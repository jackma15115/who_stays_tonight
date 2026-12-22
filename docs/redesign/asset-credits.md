# Asset credits

Third-party assets fetched for the redesign, one line per asset: name, author, URL, licence.
Everything here is CC0, except the font (below). Downloads live under `.tools/dl/` (git-ignored), each in its own folder.

## Fonts

- Noto Sans SC 2.004, by Adobe and Google: https://github.com/notofonts/noto-cjk (tag Sans2.004). SIL Open Font License 1.1. Original in
  `.tools/dl/noto-sans-sc/`; the game's cut is `client/public/fonts/office-sans.woff2`, with the licence `OFL.txt` beside it.
- JetBrains Mono 2.304, by the JetBrains Mono project authors: https://github.com/JetBrains/JetBrainsMono (tag v2.304,
  `fonts/variable/JetBrainsMono[wght].ttf`). SIL Open Font License 1.1. Original in `.tools/dl/jetbrains-mono/`; the cut is
  `client/public/fonts/office-mono.woff2`, licence `office-mono-OFL.txt`.
- LXGW Marker Gothic 1.016, by the LXGW Marker Gothic project authors: https://github.com/lxgw/LxgwMarkerGothic (tag v1.016). SIL Open
  Font License 1.1. Original in `.tools/dl/lxgw-marker-gothic/`; the cut is `client/public/fonts/office-hand.woff2`, licence
  `office-hand-OFL.txt`.

## Voices

What the AI players say (`client/public/voices/`) is recorded from this game's own lines with Microsoft's speech service, through
edge-tts 7.4.2 (https://github.com/rany2/edge-tts, a tool only, not part of the game); `pipeline/voices/voices.json` names the voice of
each person. All other sound is computed in the browser (`client/src/audio/foley.ts`, `SoundEngine.ts`): no recordings.

## Characters

No part of the eight characters states any licence but CC0, in its own file or in the index that lists it.
`node pipeline/tools/check_licences.mjs <MPFB data folder>` prints, for every asset the specs in
`pipeline/characters/` use, the licence its file states and the licence its pack index states, and fails
when a file or an index states anything else, or when neither states a licence. All but one asset come from the official MakeHuman CC0 asset packs installed in
MPFB (the `*_cc0.zip` files in `.tools/dl/`; pack list: https://static.makehumancommunity.org/assets/assetpacks.html;
each pack's index is `data/packs/<pack>.json` in the MPFB data folder).

Downloaded singly from the MakeHuman community repository (index:
`http://www.makehumancommunity.org/sites/default/files/assets.json`, entry number in brackets). To install,
copy the folder from `.tools/dl/` into `clothes/` in the MPFB data folder:

- Turtle Neck, by MargaretToigo [1104]: http://files.makehumancommunity.org/sites/default/files/clothes/1968/876388974/turtle_neck.mhclo (CC0 in the file and in the repository index). Folder `toigo_turtle_neck`, worn by 可可.
- Elvs very large Eyes1, a face target by Elvaerwyn [2248]: http://files.makehumancommunity.org/sites/default/files/targets/2512/elvs_extralargeeyes1.target (its file is vertex offsets only and states no licence; the repository index says CC0). Not installed into MPFB: the build reads it from `pipeline/assets/targets/elvs_extralargeeyes1.target` (spec key `shape_targets`). Used at 0.4 on 薇薇安 for a wider eye opening.

From the installed packs:

- Skins (pack `makehuman_system_assets`): `middleage_asian_male` (老周, 强哥), `young_asian_female` (Vivian, 小唐, 可可), `young_asian_male` (阿杰, 托尼), `middleage_asian_female` (王姐). The build repaints them (even tone, blush, lips, eye line, scalp, hands), so only their tone variation is left.
- Face masks: `pipeline/assets/face_masks.png` (lips, eye socket and eye opening in skin UV space) is derived from the skin `toigo_light_skin_with_makeup`, by MargaretToigo (pack `skins01`).
- Hair (pack `makehuman_system_assets`): `short04` (老周; 强哥 under his cap), `short03` (阿杰: mirrored, fringe drawn up to just above the glasses; 托尼: fringe combed off the forehead), `bob02` (可可: fringe drawn up above the glasses, lighter streaks painted in), `long01` (小唐), `ponytail01` (王姐, rolled into a bun by the build). Pack `hair01`: `toigo_curled_under_bob`, by MargaretToigo (Vivian, ends shortened to clear her collar). The restyling is done by the build (`hair_fringe`, `hair_mirror`, `hair_trim`, `scalp_fill` in the character specs).
- Eyebrows `eyebrow001`, `eyebrow002`, `eyebrow009`, `eyebrow010`, `eyebrow012`, eyelashes `eyelashes01`, `eyelashes02`, eyes `high-poly`, teeth `teeth_base`, tongue `tongue01`: all from `makehuman_system_assets`. Iris, teeth, brow and lash textures are painted by `pipeline/tools/optimize_glb.mjs`.
- Glasses, by spamrakuen (pack `glasses01`): `spamrakuen_tbm_glasses_frames_01` (阿杰), `spamrakuen_sagerfrogs_glasses_02` (王姐), `spamrakuen_sagerfrogs_glasses_03` (可可).
- Garments by MargaretToigo (packs `suits01`, `shirts01`, `pants01`, `shoes01`, `hats01`): `toigo_male_suit_3` (老周), `toigo_female_suit` and `toigo_ankle_boots_female` (Vivian), `toigo_fisherman_sweater` and `toigo_ballet_flats` (王姐), `toigo_wool_pants` (王姐; 小唐, dyed denim blue), `toigo_suit_with_dinner_jacket` (托尼), `toigo_maga_hat` (强哥: the cap's shape only; its texture, slogan included, is dropped by the build and the cap is one plain blue).
- Other garments: `joepal_crude_t-shirt_female`, by Joel Palmius (pack `shirts01`; 小唐); `cortu_cargo_pants`, by Cortu (pack `pants01`; 可可; its file states no licence, the pack index says CC0); `male_casualsuit01` (阿杰), `male_worksuit01` (强哥) and `shoes01` to `shoes06` from `makehuman_system_assets`.

Replaced for licence reasons. Each of these carries the old exporter header `license AGPL3` in its own
`.mhclo` file while an index lists it as CC0; none is used or shipped any more:

- `culturalibre_mhair02` (托尼's hair, community download): replaced by `short01`, later by `short03`.
- "male short hair", by abumeqbel [220] (community download, tried for 托尼): never installed, the download is deleted.
- `vitalemarco_bootcut_jeans` (小唐's jeans, community download): replaced by `toigo_wool_pants`, dyed.
- `jujube_newsboy_cap` (强哥's cap, pack `hats01`): replaced by `toigo_maga_hat`, texture dropped.
- `kwnet_at_optical_glasses` (可可's glasses, pack `glasses01`): replaced by `spamrakuen_sagerfrogs_glasses_03`.
- Earlier: `rehmanpolanski_hair_bun_brown` (王姐's bun) and `culturalibre_hair_02`, for the same reason.

Reference only, not used as assets: five public store screenshots of The Sims 4 (Steam app 1222670) in
`.tools/dl/ref_sims4/` (URLs in `_urls.txt` there), looked at for style proportions. No game or community
meshes, presets or textures were downloaded.

## Room

Models and surface textures from Poly Haven, all CC0 (https://polyhaven.com/license). Fetched at 1k by
`pipeline/room/fetch_polyhaven.mjs` and `fetch_textures.mjs` into `.tools/dl/room/<id>/` (three textures were already in
`.tools/dl/polyhaven/`). `pipeline/room/build_room.py` cuts their triangle counts and bakes them into
`client/public/models/room/room.glb`; `pack_room.mjs` ships each one's colour picture with its normal map and the
roughness channel of its occlusion-roughness-metal map.

Since the restyle to a modern office at midnight (December 2026), nearly everything in the room is modelled or drawn by
the scripts in `pipeline/room/`: shell, windows, slab ceiling with ducts, trays and light fittings, glass card table,
pendant, sit-stand desks, monitors on arms, chairs, the glass office and its furniture, sofa, coffee point, fridge, snack
shelf, camp bed, glass board, camera, the decal sheets, carpet and wall paint.

Shipped in the room now:

- Office Notepads, by Ulan Cabanilla: https://polyhaven.com/a/office_notepads (CC0): paper on the desks
- Pachira Aquatica 01, by Rob Tuytel, Rico Cilliers: https://polyhaven.com/a/pachira_aquatica_01 (CC0): the tree by the door
- Calathea Orbifolia 01, by Rob Tuytel, Rico Cilliers: https://polyhaven.com/a/calathea_orbifolia_01 (CC0): the plants in the dark planters
- Denim Fabric 05 (texture), by colormass, Rico Cilliers: https://polyhaven.com/a/denim_fabric_05 (CC0): chair seats, hoodies, backpacks (colour, normal)

Used by the earlier passes of the room, still loaded by `build_room.py` but no longer placed or shipped:

- Metal Office Desk, by Ulan Cabanilla: https://polyhaven.com/a/metal_office_desk (CC0)
- Desk Lamp Arm 01, by Yann Kervran, Kuutti Siitonen: https://polyhaven.com/a/desk_lamp_arm_01 (CC0)
- Drawer Cabinet, by Ulan Cabanilla: https://polyhaven.com/a/drawer_cabinet (CC0)
- Modern Wooden Cabinet, by Patrik Pangerl: https://polyhaven.com/a/modern_wooden_cabinet (CC0)
- Steel Frame Shelves 01, by James Ray Cock: https://polyhaven.com/a/steel_frame_shelves_01 (CC0)
- Steel Frame Shelves 03, by Ulan Cabanilla: https://polyhaven.com/a/steel_frame_shelves_03 (CC0)
- Industrial Storage Cart, by Jule Bielitz: https://polyhaven.com/a/industrial_storage_cart (CC0)
- Metal Stool 01, by Ulan Cabanilla: https://polyhaven.com/a/metal_stool_01 (CC0)
- Hand Truck, by Mutanzom3D: https://polyhaven.com/a/hand_truck (CC0)
- Plastic Crate 01, by PierreB3D: https://polyhaven.com/a/plastic_crate_01 (CC0)
- Cardboard Box 01, by Rahul Chaudhary: https://polyhaven.com/a/cardboard_box_01 (CC0)
- Trashbag, by Benny Weimer: https://polyhaven.com/a/trashbag (CC0)
- Book Encyclopedia Set 01, by John Malcolm: https://polyhaven.com/a/book_encyclopedia_set_01 (CC0)
- Binder Notebook, by DaDrood: https://polyhaven.com/a/binder_notebook (CC0)
- Clipboard, by ProgrammerOnCoffee: https://polyhaven.com/a/clipboard (CC0)
- Plastic Thermos, by PierreB3D: https://polyhaven.com/a/plastic_thermos (CC0)
- Modified Thermos, by Alex Weber: https://polyhaven.com/a/modified_thermos (CC0)
- Rubber Duck Toy, by Plat251: https://polyhaven.com/a/rubber_duck_toy (CC0)
- Vintage Electric Kettle, by SV Garip: https://polyhaven.com/a/vintage_electric_kettle (CC0)
- Vintage Microwave, by Adam Nekola: https://polyhaven.com/a/vintage_microwave (CC0)
- Long Life Food, by Mia Pecina Zorko: https://polyhaven.com/a/long_life_food (CC0)
- Throw Pillows 01, by Serhii Khromov: https://polyhaven.com/a/throw_pillows_01 (CC0)
- Wet Floor Sign 01, by Fran Calvente: https://polyhaven.com/a/WetFloorSign_01 (CC0)
- Korean Fire Extinguisher 01, by UM JOORIN: https://polyhaven.com/a/korean_fire_extinguisher_01 (CC0)
- Fire Alarm, by Slinc: https://polyhaven.com/a/fire_alarm (CC0)
- Potted Plant 01, by Rico Cilliers: https://polyhaven.com/a/potted_plant_01 (CC0)
- Potted Plant 02, by Rico Cilliers: https://polyhaven.com/a/potted_plant_02 (CC0)
- Potted Plant 04, by James Ray Cock: https://polyhaven.com/a/potted_plant_04 (CC0)
- Walnut Veneer (texture), by Jenelle van Heerden: https://polyhaven.com/a/walnut_veneer (CC0)
- Black Walnut Veneer 01 (texture), by Jenelle van Heerden: https://polyhaven.com/a/black_walnut_veneer_01 (CC0)
- Velour Velvet (texture), by colormass, Rico Cilliers: https://polyhaven.com/a/velour_velvet (CC0)
- Fabric Leather 02 (texture), by Rob Tuytel: https://polyhaven.com/a/fabric_leather_02 (CC0)

Downloaded but never shipped: `stationery_supplies`, `hanging_industrial_lamp`, `dirty_carpet`, `painted_plaster_wall`,
`white_plaster_02` and a few other candidates left in `.tools/dl/room/` and `.tools/dl/polyhaven/`.
Reference only, not used as assets: the Liar's Bar pictures in `.tools/dl/ref_liarsbar/` (density and lighting principles)
and the office pictures in `.tools/dl/ref_office/` (the look of a modern office at night).

## Outfits

Candidates for the three outfit lines (原始人, 名流, 整活), fetched singly from the MakeHuman community repository
(index: `.tools/dl/mh_index/assets.json`, entry number in brackets). Each is CC0 in the repository index and in the
header of its own `.mhclo` file (several also in their `.mhmat`; none states another licence anywhere). Downloads are in
`.tools/dl/outfits/<folder>/`, each asset in its own folder as fetched; the repository's preview pictures (reference only) are kept apart in
`.tools/dl/outfits/_previews/`. To install, copy a folder into `clothes/` (hair: `hair/`) in the MPFB data folder. The
design sheet, the sourcing status of every piece and the trial pictures are in `docs/redesign/outfits.md`. These are
candidates: nothing here is in a character spec or in the game yet. All of them are copied into the MPFB data folder
except `culturalibre_heroine_cape_1`, `spamrakuen_sr_santa_dress_01_christmas_xmas`,
`toigo_bodice_dress_with_lace_ruffle_skirt` and `toigo_strapless_ruffle_top_dress`.

Many repository entries that the index lists as CC0 carry the old exporter header `license AGPL3` (or CC-BY) in their
own file. Those were checked by downloading only the `.mhclo` (kept in `.tools/dl/outfits/_headers/`) and were not
fetched; the usable ones are the list below.

Garments:

- Male Chiton, by Aethelraed_Unraed [657]: http://files.makehumancommunity.org/sites/default/files/clothes/995/1408315127/male_chiton.mhclo (CC0). Folder `aethelraed_unraed_male_chiton`. One-shoulder tunic; the base of the caveman line.
- Broken trousers, by culturalibre [2441]: http://files.makehumancommunity.org/sites/default/files/clothes/4881/1278571750/broken_trousers.mhclo (CC0). Folder `culturalibre_broken_trousers`.
- Jacket_T01, by el_toba [2953]: http://files.makehumancommunity.org/sites/default/files/clothes/6738/1130548557/Jacket_T01.mhclo (CC0). Folder `el_toba_jacket_t01`. A T-shirt with a hide texture; the texture file is named `fabric_leather_01_diff_4k.jpg`, which matches a Poly Haven (CC0) texture name; that origin was not verified. The installed copy of the `.mhclo` has its description line re-encoded from Latin-1 to UTF-8 (MPFB stops on the original byte); the download is untouched.
- Cut Outs Dress, by MargaretToigo [1704]: http://files.makehumancommunity.org/sites/default/files/clothes/1968/356717782/dress_cut_outs.mhclo (CC0). Folder `toigo_cut_outs_dress`. Leopard print.
- Keyhole Neck Dress, by MargaretToigo [1613]: http://files.makehumancommunity.org/sites/default/files/clothes/1968/700741083/dress_keyhole_neck.mhclo (CC0). Folder `toigo_keyhole_neck_dress`. Zebra print.
- Halter Dress with Fluted Skirt, by MargaretToigo [1855]: http://files.makehumancommunity.org/sites/default/files/clothes/1968/1355097364/dress_long_fluted_skirt.mhclo (CC0). Folder `toigo_halter_dress_with_fluted_skirt`.
- Midi Halter Dress, by MargaretToigo [1854]: http://files.makehumancommunity.org/sites/default/files/clothes/1968/661335185/dress_midi_halter.mhclo (CC0). Folder `toigo_midi_halter_dress`.
- Shift Dress, by MargaretToigo [1724]: http://files.makehumancommunity.org/sites/default/files/clothes/1968/1198588559/dress_shift.mhclo (CC0). Folder `toigo_shift_dress`. Not planned for use.
- Camisole Dress with Full Skirt, by MargaretToigo [1730]: http://files.makehumancommunity.org/sites/default/files/clothes/1968/754988546/dress_camisole_full_skirt.mhclo (CC0). Folder `toigo_camisole_dress_with_full_skirt`.
- Strapless Ruffle Top Dress, by MargaretToigo [1705]: http://files.makehumancommunity.org/sites/default/files/clothes/1968/1998537584/dress_strapless_ruffle_top.mhclo (CC0). Folder `toigo_strapless_ruffle_top_dress`. Not planned for use.
- Bodice Dress with Lace Ruffle Skirt, by MargaretToigo [1706]: http://files.makehumancommunity.org/sites/default/files/clothes/1968/488650181/dress_bodice_ruffle_skirt.mhclo (CC0). Folder `toigo_bodice_dress_with_lace_ruffle_skirt`. Not planned for use.
- Long Full Skirt, by MargaretToigo [1727]: http://files.makehumancommunity.org/sites/default/files/clothes/1968/822388727/skirt_full_long.mhclo (CC0). Folder `toigo_long_full_skirt`. Not planned for use.
- Tiered Skirt, by MargaretToigo [1641]: http://files.makehumancommunity.org/sites/default/files/clothes/1968/1195803132/tier_skirt.mhclo (CC0). Folder `toigo_tiered_skirt`. Not planned for use.
- Bolero Jacket, by MargaretToigo [1658]: http://files.makehumancommunity.org/sites/default/files/clothes/1968/257123954/bolerojacket.mhclo (CC0). Folder `toigo_bolero_jacket`.
- BlackDress, by kwnet_at [2521]: http://files.makehumancommunity.org/sites/default/files/clothes/2539/1785278/BlackDress.mhclo (CC0). Folder `kwnet_at_blackdress`.
- Flapper Dress 1, by Aethelraed_Unraed [581]: http://files.makehumancommunity.org/sites/default/files/clothes/995/207027916/flapper_dress_1.mhclo (CC0). Folder `aethelraed_unraed_flapper_dress_1`.
- F Kimono, by Mindfront [3171]: http://files.makehumancommunity.org/sites/default/files/clothes/1422/1838098717/f_kimono.mhclo (CC0). Folder `mindfront_f_kimono`. A robe; its author warns that it deforms badly when posed.
- Male pajamas 01, by jpujolar [2626]: http://files.makehumancommunity.org/sites/default/files/clothes/5736/937454473/Male_pajamas2.mhclo (CC0). Folder `jpujolar_male_pajamas_01`.
- Vietnam Military Jacket, by MrGreaterThan [2694]: http://files.makehumancommunity.org/sites/default/files/clothes/5933/2029717067/Vietnam_Military_Jacket.mhclo (CC0). Folder `mrgreaterthan_vietnam_military_jacket`. Stand-in for a black leather jacket.
- Casual Pants, by green_tomato [3244]: http://files.makehumancommunity.org/sites/default/files/clothes/7571/2066641808/Casual_Pants.mhclo (CC0). Folder `green_tomato_casual_pants`. Not planned for use (the installed wool pants do the same job).
- Vestit vintage, by jpujolar [2762]: http://files.makehumancommunity.org/sites/default/files/clothes/5736/1668021041/Vestit_vintage.mhclo (CC0). Folder `jpujolar_vestit_vintage`. Not planned for use.
- Qixiong ruqun 01, by squeekimamouse [3438]: http://files.makehumancommunity.org/sites/default/files/clothes/8018/9608697/qixiong_ruqun_01.mhclo (CC0). Folder `squeekimamouse_qixiong_ruqun_01`. Not planned for use.
- SR Santa Dress 01 Christmas XMAS, by spamrakuen [3606]: http://files.makehumancommunity.org/sites/default/files/clothes/6454/1189327367/sr_santa_dress01.mhclo (CC0). Folder `spamrakuen_sr_santa_dress_01_christmas_xmas`. Not planned for use.
- Wind skirt 1, by green_tomato [3440]: http://files.makehumancommunity.org/sites/default/files/clothes/7571/146908117/Wind_skirt_1.mhclo (CC0). Folder `green_tomato_wind_skirt_1`. Not planned for use.
- BTH Shirt_White, by jwoodwor [3165]: http://files.makehumancommunity.org/sites/default/files/clothes/7277/991480436/Shirt_White.mhclo (CC0). Folder `jwoodwor_bth_shirt_white`. Not planned for use.
- Heroine cape 1, by culturalibre [2048]: http://files.makehumancommunity.org/sites/default/files/clothes/4881/1357343205/heroine_cape_1.mhclo (CC0). Folder `culturalibre_heroine_cape_1`. Not planned for use.

Gloves, legs, shoes, jewellery:

- Long Gloves, by MargaretToigo [1850]: http://files.makehumancommunity.org/sites/default/files/clothes/1968/1548841739/gloves_long.mhclo (CC0). Folder `toigo_long_gloves`.
- Hand Gloves, by MargaretToigo [1852]: http://files.makehumancommunity.org/sites/default/files/clothes/1968/1057981328/gloves_hand.mhclo (CC0). Folder `toigo_hand_gloves`.
- Crude long gloves, by Joel Palmius [136]: http://files.makehumancommunity.org/sites/default/files/clothes/1/298669643/crudelonggloves.mhclo (CC0). Folder `joel_palmius_crude_long_gloves`. Not planned for use.
- Nylons mit Naht black, by JackeBoone [3231]: http://files.makehumancommunity.org/sites/default/files/clothes/7646/995315463/Nylons_Naht_black.mhclo (CC0). Folder `jackeboone_nylons_mit_naht_black`. Thigh-high stockings; to be worn opaque.
- Men's Loafers, by MargaretToigo [1732]: http://files.makehumancommunity.org/sites/default/files/clothes/1968/1711036613/shoes_loafers.mhclo (CC0). Folder `toigo_men_s_loafers`.
- Heels with Lace Frill Socks, by MargaretToigo [1630]: http://files.makehumancommunity.org/sites/default/files/clothes/1968/1909338016/heels_frill_socks.mhclo (CC0). Folder `toigo_heels_with_lace_frill_socks`. Not planned for use (18,230 vertices; the installed `toigo_stiletto_booties` are the heels).
- Pearl Necklace, by MargaretToigo [1028]: http://files.makehumancommunity.org/sites/default/files/clothes/1968/687729841/pearl_necklace.mhclo (CC0). Folder `toigo_pearl_necklace`. 28,178 vertices as fetched: needs cutting down.
- Pearl Earrings, by MargaretToigo [1029]: http://files.makehumancommunity.org/sites/default/files/clothes/1968/1271567380/pearl_earrings.mhclo (CC0). Folder `toigo_pearl_earrings`.
- Ring_1, by joachip [3119]: http://files.makehumancommunity.org/sites/default/files/clothes/7237/1002146310/Ring_1.mhclo (CC0). Folder `joachip_ring_1`.
- Diamond Ring and Wedding Band, by MargaretToigo [1625]: http://files.makehumancommunity.org/sites/default/files/clothes/1968/799560020/diamond_ring+wedding_band.mhclo (CC0). Folder `toigo_diamond_ring_and_wedding_band`. Its description says it is based on another repository asset (wolgade's diamond ring, entry 558, CC0 in the index; that file's header was not checked). Not planned for use (17,330 vertices).

Hair, facial hair, horns, hand props:

- Beard Viking, by RehmanPolanski [2614]: http://files.makehumancommunity.org/sites/default/files/clothes/536/2138932537/beardviking.mhclo (CC0). Folder `rehmanpolanski_beard_viking`.
- Moustache Viking, by RehmanPolanski [2615]: http://files.makehumancommunity.org/sites/default/files/clothes/536/2106310503/moustacheviking.mhclo (CC0). Folder `rehmanpolanski_moustache_viking`. Not planned for use.
- Scalp Viking, by RehmanPolanski [2616]: http://files.makehumancommunity.org/sites/default/files/clothes/536/405770286/scalpviking.mhclo (CC0). Folder `rehmanpolanski_scalp_viking`. Not planned for use.
- twintails, by mobbarley [2895]: http://files.makehumancommunity.org/sites/default/files/clothes/6665/288291991/twintails.mhclo (CC0). Folder `mobbarley_twintails`. Not planned for use.
- Messy Bun, by Umongus [3542]: http://files.makehumancommunity.org/sites/default/files/clothes/6969/1954641260/Messy_Bun.mhclo (CC0). Folder `umongus_messy_bun`. Not planned for use.
- Minotaur horns, by culturalibre [2352]: http://files.makehumancommunity.org/sites/default/files/clothes/4881/779047069/minotaur_horns.mhclo (CC0). Folder `culturalibre_minotaur_horns`.
- Faun horns, by culturalibre [2355]: http://files.makehumancommunity.org/sites/default/files/clothes/4881/1004936439/faun_horns.mhclo (CC0). Folder `culturalibre_faun_horns`. Not planned for use.
- Axe, by culturalibre [2487]: http://files.makehumancommunity.org/sites/default/files/clothes/4881/1406587955/axe.mhclo (CC0). Folder `culturalibre_axe`. Its description names an original by quaternius on OpenGameArt; that original's licence was not checked. Not planned for use.
- War hammer, by culturalibre [2051]: http://files.makehumancommunity.org/sites/default/files/clothes/4881/2022157972/warhammer.mhclo (CC0). Folder `culturalibre_war_hammer`. Not planned for use.

Fetched, then set aside in `.tools/dl/outfits/_rejected/`; none is installed or to be used:

- Peep-toe Pumps, by MargaretToigo [1039]: http://files.makehumancommunity.org/sites/default/files/clothes/1968/1023079303/peeptoepumps.mhclo. CC0 in its file and in the index, but its own description says it is based on "Universal Low Poly High heel 10cm" (entry 209, by grinsegold), which the index lists as CC-BY.
- Wristwatch, by green_tomato [3522]: http://files.makehumancommunity.org/sites/default/files/clothes/7571/1357272350/Wristwatch.mhclo. CC0 in its file and in the index, but its colour texture is a photograph of a real watch dial with the maker's crown mark and model wording.
- Kiki skirt, by green_tomato [3232]: http://files.makehumancommunity.org/sites/default/files/clothes/7571/102470158/Kiki_skirt.mhclo (CC0). Folder `green_tomato_kiki_skirt`. A plain dark long-sleeved dress and a hair bow, modelled after an anime character's dress; only the dress is planned, with the bow cut off and the part renamed. Set aside by decision: the dress is modelled after an anime character, so it is not used for any outfit; uninstalled.

Already installed from the official CC0 asset packs and planned for the outfits; each states CC0 in its own file:

- By MargaretToigo: `toigo_male_suit_3`, `toigo_suit_with_jacket_and_bowtie`, `toigo_male_double-breasted_suit` (pack `suits01`); `toigo_basic_tucked_t-shirt`, `toigo_fisherman_sweater` (pack `shirts01`); `toigo_wool_pants` (pack `pants01`); `toigo_stiletto_booties`, `toigo_flats`, `toigo_ballet_flats`, `toigo_ballet_flats_with_bows`, `toigo_ankle_boots_female` (pack `shoes01`).
- By RehmanPolanski (pack `suits02`): `rehmanpolanski_viking_tunic`, `rehmanpolanski_viking_pants`, `rehmanpolanski_viking_boots`.
- By Aethelraed_Unraed (pack `hats01`): `aethelraed_unraed_cloche_hat`.
- By spamrakuen (pack `glasses01`): `spamrakuen_sagerfrogs_glasses_03`, `spamrakuen_sagerfrogs_glasses_04`.
- Pack `makehuman_system_assets`: `male_worksuit01`, `short02`, `shoes03`, `shoes04`, `shoes05`.

Also from the installed packs, added in the second pass (each states CC0 in its own file; author MRT is MargaretToigo):
`toigo_turtle_neck`, `toigo_turtleneck_halter_top`, `toigo_camisole_top`, `toigo_mj_cloth_shoes`, `toigo_ankle_boots_female`,
`toigo_basic_tucked_t-shirt`; `namuhekam_male_polo_shirt` (Namuhekam). Looked at and left out: `cortu_t-bar` (no licence line in its
file) and `scailman_gogo_platform_boots` (its file says AGPL3).

Scripted pieces: everything under `pipeline/outfits/props/` (memory modules, bandolier, chest light, bones, tooth necklace, chain,
ring, watch, pearls, brooch, stole, lanyard and staff card, horns, wings, rosettes, cat ears, sparkle clips, tails, ear-fins,
headband, apron, collars, sleeves, capelets, corset, flower, book) and every texture under `pipeline/outfits/textures/` is made by
our own scripts from primitives and noise. No third-party mesh, picture or logo is in them; the watch and ring carry no maker's
mark; where a reference design wears a company mark, a plain rosette or sparkle of our own stands in.

### Character designs the four AI-product costumes follow

The cosplay outfits of 小唐, 王姐, 薇薇安 and 可可 are costumes after community-made personifications of four AI products. The
costumes are modelled by our scripts on our own characters; no picture file is traced or used as an asset or texture, and no
company logo is used. Reference pictures (front, side, back) are kept for looking at only in `.tools/dl/ref_mascots/`.

Reference only, not used as assets: photographs of real evening dresses, qipaos and waved hair from Wikimedia Commons in
`.tools/dl/ref_evening/` (each folder has its `sources.tsv`), looked at for the women's socialite outfits. Nothing in them is traced,
sampled or shipped.

| Costume | Design followed | Designer | Terms as stated on the source page | Source |
|---|---|---|---|---|
| 小唐: whale maid | "DeepSeek娘" | original character by 上善无形, redesign by ZipZipPipe | "CC BY-NC-SA 4.0（署名、非商用、相同方式共享）" | https://aigengtu.com/DeepSeek%E5%A8%98 , https://www.pixiv.net/artworks/148186519 |
| 王姐: white dragon | "GPT娘" | ZipZipPipe | "需署名、不可商用" | https://aigengtu.com/GPT%E5%A8%98 |
| 薇薇安: twin-star cat | "Gemini娘" | ZipZipPipe | "需署名、不可商用" | https://aigengtu.com/Gemini%E5%A8%98 |
| 可可: orange scholar | "Claude娘" | ZipZipPipe | "需署名、不可商用" | https://aigengtu.com/Claude%E5%A8%98 |

- This project is a non-commercial hobby release; these four costumes must stay out of anything sold. Credit the designers by name
  wherever the game lists credits.
- The whale outfit follows a CC BY-NC-SA 4.0 design: its derived model (the pieces made by the `whale` recipe in
  `pipeline/outfits/props/try_on.py` and the outfit spec) is shared under the same terms, CC BY-NC-SA 4.0, with credit to 上善无形 and
  ZipZipPipe.
- The terms of all four were read on the source pages on 2026-12-18 (each page gives them for the ZipZipPipe version as
  "作者声明的使用条件"). The source site notes "使用前请以作者最新声明为准；本站只做出处标注，不代授任何权利": check the designers' own pages
  again before any release. The pixiv page could not be opened from here (it refuses automated readers).
- Earlier reading for the first design pass (text only, no pictures kept): https://help.apiyi.com/en/deepseek-dafeiyu-whale-girl-ai-product-culture ,
  https://eu.36kr.com/en/p/3947452108789632 , https://github.com/larcgpt/ai-model-musume/blob/main/settings.md . The pictures in
  `.tools/dl/ref_meme/` were looked at for 托尼's blue-suit outfit, for clothes and build only.
