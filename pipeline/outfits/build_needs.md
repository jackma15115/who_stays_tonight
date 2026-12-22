# What the outfit line needs from the build

For the owner of `pipeline/blender/build_character.py`, `pipeline/tools/optimize_glb.mjs` and
`client/src/stage/Character.ts`. Everything below was found while fitting the 24 outfits with the unchanged
scripts. Each need names the spec field, what it must do, and where the working trial code is.

An outfit is a character spec with some fields replaced. The trial generator
(`pipeline/outfits/make_trial_specs.mjs`) already does this merge: `garments`, `dyes`, `fit`, `tuck` replace,
`tints` replaces when given, `hair` replaces, `look` merges. Keep that rule and add the fields below.

## 0. Status on 2026-12-21, and where to start

This note is being built from, so first what in it is exact and what is older.

- Needs 1 to 8 were written in pass 2. The needs stand. Where they pointed at trial code that the pass-3 rewrite
  removed, the text now says so: `edit_garment()` and `islands()` are gone from `try_on.py` (islands are listed by
  `island_table()` in `pipeline/outfits/props/fit.py`); `game_view.sh` is replaced by `p3.sh` and `views.mjs`.
- Needs 9 to 15 are pass 3 and describe the code as it is.
- `materials` (needs 1 and 3) is superseded by `surfaces` (need 10). Build `surfaces`, not `materials`.

### What a finished trial outfit is, file by file

Made with the unchanged build and web build, with `pipeline/outfits/props/try_on.py` run between them
(`bash pipeline/outfits/p3.sh <spec> <recipe> <legs>`). Example folder: `client/public/models/v2/trial_p3_wang_jie_soc/`.

| File | What it is |
|---|---|
| `body.glb`, `hair_<asset>.glb`, `<slot>_<asset>.glb` | as the build and the web build make them |
| `<slot>_<asset>.glb` of an edited garment | written again by `try_on.py` over the build's file: a dress cut short or slit, shoes with their socks off and bound to the foot bones. Named under `edited` in `outfit.json` |
| `props.glb` | every scripted piece of the outfit, skinned to the body's bones by name, one mesh per material |
| `manifest.json` | the build's, plus one part `{ "slot": "props", "asset": "<recipe>", "file": "props.glb", "hide": "<base64>", "hidden": <count> }` (`hide` only when the pieces cover skin: stockings), and with the `hide` lists of edited garments put right (need 14) |
| `outfit.json` | below |
| `legs.json` | `{ "legs": "<pose>" }`; read by the capture scripts only |

`outfit.json`, as written today (a real one, shortened). The loader needs `legs` and `surfaces`; the rest is the record
of how the outfit was made and checked:

```json
{
  "recipe": ["oldmoney"],
  "legs": "together",
  "surfaces": {
    "outfit_gold": {"class": "metal"},
    "slot:dress": {"class": "velvet"},
    "slot:shoes": {"class": "leather", "roughness": 0.22},
    "outfit_sheer_nude": {"class": "sheer", "base": 0.3, "tint": "#a87c5c"},
    "outfit_brief_nude": {"class": "cloth"},
    "outfit_court_heel": {"class": "leather", "roughness": 0.22},
    "outfit_qipao_collar": {"class": "velvet"},
    "outfit_fur_cream": {"class": "fur"},
    "outfit_pearl": {"class": "satin", "roughness": 0.2}
  },
  "notes": ["dress: hem already at 0.437 m (knee joint 0.424), not cut", "dress: side slit at the front of the left thigh, 46 faces out, top at 0.584 m", "shoes: 0 sock parts dropped, 2 kept; ..."],
  "pieces": [{"name": "fur_stole", "attach": "surface under it, arms limited", "triangles": 676, "materials": ["outfit_fur_cream"], "worst_stretch": 1.36, "failing_poses": {}}, "... one entry per piece, 8 here"],
  "tail": null,
  "failing_pose_checks": 0,
  "edited": ["dress_toigo_shift_dress.glb", "shoes_toigo_ballet_flats.glb"],
  "triangles": 7224, "materials": 8, "props_glb_bytes": 1014444
}
```

`surfaces` is keyed two ways, looked up in this order: by **material name as the page has it** (scripted pieces all
have materials named `outfit_<something>`), then by **`slot:<slot>`** for every material of that garment part (the build
names every garment material `Body.<asset material>`, so a garment is addressed by its slot). A value is the class
(need 10) and optional single overrides: `roughness`, `env` (the room reflection strength), and for `sheer` its `base`
and `tint`. A material with no entry is `cloth`.

### The best first test for the official build

1. **`p3_qiang_ge_cos`: 强哥's 「Out-RAM-an」** (spec in `pipeline/outfits/make_trial_specs.mjs`, recipe `outram`, legs
   `apart`). It is the smallest finished outfit that goes through the whole path: two garments swapped for library ones
   with ordinary dyes (jumper and khakis instead of his overalls; shoes and cap stay), and a `props` part of three
   scripted pieces (bandolier, chest light, pocket modules: 1,476 triangles, 7 materials). No garment is edited, no
   hidden-skin list changes, no heels, no stockings, no scripted skirt. It tests: the overlay on the character spec,
   an outfit built into its own files, put on and taken off at run time, a part bound by bone names, the `metal` class
   on two materials (`outfit_gold`, `outfit_steel`), and the one material the game drives (`outfit_light`).
   Checks: 0 failing in all 13 dumped poses; the 24 views
   (`captures/outfits/p3/game/p3_qiang_ge_cos/_views_classes.png`) were looked at and show no spike, tear or gap.
   One cosmetic point: in the own view looking fully down, the chest module shows as a strip along the bottom edge.
2. **Then `p3_wang_jie_soc`: 王姐's 「老钱」** (recipe `oldmoney`, legs `together`). Everything the first test leaves out,
   in one outfit: an edited dress (a slit, with its hide list), edited shoes (bound to the foot bones, with a scripted
   heel the stance stands on: 0.34 rad, 38 mm), tights that hide the leg skin under them and use `sheer`, and `velvet`,
   `fur`, `satin`, `metal`, `leather` side by side. 8 pieces, 7,224 triangles in `props.glb`. Checks: 0 failing in
   all 13 dumped poses; the 24 views and the close views of feet and lap looked at.
3. Not good first tests: the four cosplays (scripted skirts, capes and bell sleeves still have stretched edges in the
   far reaches of play and slam; see `python pipeline/outfits/check_table.py`), and the outfits on library stilettos
   and ankle boots, whose carry-back is an estimate (need 12).

### White cloth

The whites of the outfit line are `#f5f5f2` (aprons, cuffs, collars, the opaque cosplay stockings, gloves) and
`#f6f4f8` (the dragon dress and sleeves). Under the table lamp they already read as cream; none of them needs to be
brighter than the cards. A cap on white cloth in the loader suits all of them; nothing here relies on a white above it.

## 1. Spec fields

| Field | Shape | What the build must do |
|---|---|---|
| `outfit` | `"lao_zhou.cosplay"` | Output folder and manifest `outfit` id. The character `id` stays the character's. |
| `remove` | `{ "<slot>": ["<part name>", ...] }` | Delete connected parts (islands) of a garment **before the occlusion bake**. Part names come from `pipeline/outfits/parts.json` (need 2). Deleting after the bake leaves a ghost: with the tie removed at export time, the shirt still carries a tie-shaped shadow in the game (`captures/outfits/game/_third.png`). |
| `dyes.<slot>.parts` | `{ "jacket": "#1f4fd1", "shirt": "#f2f2f0" }` beside the existing `color` / `flat` | One colour per connected part. Write it as the vertex colour `COLOR_0` (linear) and dye the texture flat white: one material, one draw call. `occlude()` already multiplies an existing `COLOR_0`, so the web build needs no change for this. Tested in the game in pass 2 (托尼's suit with jacket and trousers royal blue and the shirt white). The trial code for it was removed in the pass-3 rewrite; today's trials dye the whole suit one colour, which is why 托尼's blue suit still has a blue shirt and tie and 老周's wine jacket a wine shirt. |
| `surfaces` (was `materials`) | the `surfaces` object of `outfit.json` (need 0): `{ "slot:<slot>": { "class": "leather" }, "<material name>": { "class": "metal" } }` | The surface class per garment or per prop material: need 10. A different class for one part of a garment (satin lapels on a velvet jacket) needs that part as a primitive with a material name of its own; one class per garment is enough to start. |
| `facial_hair` | `{ "asset": "rehmanpolanski_beard_viking", "tint": "#6b6764" }` (also `moustache`) | Fit like a garment, slot `beard` / `moustache`, drawn as cut-out alpha like hair. Today only `hair, eyebrows, eyelashes, eyes, eyewear` keep alpha (`ALPHA_KINDS`), so a beard card comes out as a solid slab. |
| `hair` | asset name, as today | Every outfit carries its own hairstyle; absent means the character's. The four AI-product looks need their own hair (the hair worker has the list); 可可's vivid pink bob, now out of her default, is the hair of one of her outfits. |
| `hair_finish` | `"matte"` (default) or `"glossy"` | Glossy hair for the socialite line: lower roughness and a stronger highlight on the hair material. Client: the hair case of `prepareMesh` fixes `roughness = 0.5`, `envMapIntensity = 0.6` today. |
| `makeup` | `"<layer name>"` or `{ "layer": "<name>", ...overrides }` | The make-up layer this outfit selects, from the face worker's set (names are theirs to define; the outfit sheet asks for `none`, `glam`, `glam_red`, `doll`, `stage`). Overrides are single values of the layer, in the same keys the skin paint already reads: `lips`, `lip_strength`, `lip_line`, `liner`, `lash_strength`, `crease`, `shadow_strength`, `blush_strength`, `contour`, plus what glamour needs and does not exist yet: `shadow` (eyeshadow colour), `gloss` (lip shine), `highlight` (cheekbone and nose), `nails` (nail colour). The character's default face stays plain; an outfit without `makeup` gets the default. |
| `look` | merged over the character's | As today (skin, brows, stubble, age lines), plus `iris_left` and `iris_right` (the wearer's left and right). When absent both eyes use `iris`. 薇薇安's cat look has one pink-red eye and one gold eye; 王姐's dragon look has pale violet eyes; colour only. |
| `rest_face` | merged over the character's | Every outfit may carry its own resting face: the strongman scowl, a pout for the cute looks, a slow smile for the lavish ones. The default characters rest tired. |
| `skin_overlay` | withdrawn | Do not build this. The strongman face is a look made from the face worker's layers (need 9), not a picture pasted over the skin. |
| `props` | `["outram"]`: recipe names from `RECIPES` in `pipeline/outfits/props/try_on.py` | Build the scripted pieces on the fitted character and export them as one more part, slot `props`, file `props.glb`. A recipe may also edit garments (cut a dress, re-bind shoes) and hidden-skin lists. See needs 4 and 14. |
| `legs` | `"apart"`, `"together"` or `"crossed"` | The leg pose the outfit sits in: need 11. A scripted skirt is shaped for it. |
| `shape_keys` | list, see need 5 | A masked morph baked at a fixed strength, as one shape key on the body, the head and every garment it moves. |
| `cull_inside` | `[["top", "bottom"]]` | Delete the faces of the first garment that lie inside the second (not only below its hem as `tuck` does). 小唐's hide tee pokes through the trousers at the crotch; a tunic over trousers does the same when seated. |
| `decimate` | `{ "<slot>": 0.5 }` | Collapse a heavy garment to a share of its faces before export. `toigo_turtle_neck` has 9,492 vertices, `toigo_tiered_skirt` 6,552, `toigo_camisole_top` 4,224. |
| `flat` dye in previews | existing field | The Blender preview should also drop the asset's texture when the dye is flat. Today only the web build does: the cap used for 强哥 shows the asset's printed lettering in every preview. |

## 2. Parts of a garment (`pipeline/outfits/parts.json`, to be created by the build owner)

MakeHuman garments are often several things in one mesh. A part is a connected island, and its vertex count is stable
because fitting never changes topology. Measured:

| Asset | Parts (vertices) |
|---|---|
| `toigo_male_suit_3` | jacket 4256, trousers 2053, shirt 766, tie 675, buttons |
| `toigo_suit_with_jacket_and_bowtie` | jacket 6425, trousers 1129, shirt 806, bow tie 625 + 625 + 349, buttons 289 each |
| `mrgreaterthan_vietnam_military_jacket` | body 11830, collar 890, pockets 4 x 288, flaps 4 x 144 |
| `green_tomato_kiki_skirt` | not used any more (rejected) |

Suggested file: `{ "toigo_male_suit_3": { "jacket": 4256, "trousers": 2053, "shirt": 766, "tie": 675 } }`; anything not
named is `rest`. Code that lists islands today: `island_table()` in `pipeline/outfits/props/fit.py` (each island with its
height range); `shoes_only()` there drops the sock islands of a shoe asset by height.

## 3. Surface presets (needs a client change)

Superseded by need 10 as the thing to implement; kept for the reasoning and for the textures.

`Character.prepareMesh` sets `metalness = 0` on every mesh and `roughness = 0.86`, `envMapIntensity = 0.4` on every
garment. So leather, satin, velvet and gold cannot show in the game whatever the GLB says: 老周's jacket "lives or dies
on the leather sheen", and today it is drawn as matte cloth.

Needed:
- build: write `material: "<preset>"` on the manifest part (or per primitive when a garment has parts);
- web build: keep that field (it deletes `dyes`, `look`, `scalpMask`, `shadeMask` today) and put the preset's small
  normal map on the material, tiled by the preset's `repeat` (tiles per metre; garments' own UVs are not to scale, so
  either re-scale UVs per part or use a second UV set);
- client: when a part has a preset, use its `roughness`, `metalness`, `envMapIntensity` instead of the fixed numbers.
  For the props part, keep each material's own values (gold and steel are metal, pearls are glossy).

The presets and their textures (512 px, tileable, made by `pipeline/outfits/textures/make_textures.mjs`):
`materials.json` in that folder. `_arm` files pack occlusion, roughness, metalness in R, G, B like the room textures.

## 4. Props

Made by `pipeline/outfits/props/` (`props_lib.py`, `pieces.py`, `try_on.py`); the rigid ones also exist alone with a
preview (`make_props.py`, `props.json`). Two ways to attach, both end as ordinary skinned meshes on the body's bones,
which `Character.attachPart` already binds by bone name:

- **rigid on one bone**: every vertex has weight 1 on that bone (`bind_rigid`). Horns, ears, hair ornaments and the
  headband on `head`; the chest light on `spine_03`; a ring on `ring_01_l`; a watch on `lowerarm_l`.
- **skinned from the surface under it**: every vertex takes the bone weights at the nearest point of the clothed body
  (`bind_skinned`); a hard piece riding on a soft one (a memory module on the strap, a pearl, a rosette) takes the
  weights of its anchor point for all its vertices, so it does not bend. Skirt pieces blend left and right across the
  middle so they do not split between the thighs.

What the build must do: after fitting garments and before export, run the recipes named in `props` on the character.
A recipe is `RECIPES[name](c)` with `c = Outfit()` (`try_on.py`): it needs the fitted character and the game's poses for
it (need 15), and it leaves in `c.items` the scripted objects with how each is attached, in `c.edited` the garments it
changed (to be exported again), in `c.hidden` the base vertex ids of skin its pieces cover (the `props` part's `hide`),
and in `c.info` the leg pose and the surfaces. `main()` in `try_on.py` then joins the objects per material, exports
`props.glb`, writes the edited garments again, adds `{ "slot": "props", "asset": "<recipes>", "file": "props.glb" }` to
the manifest parts and writes `outfit.json`. It does this today from a kept `character.blend`, and the unchanged web
build and client load the result. The pass-2 previews of single rigid props (`make_props.py`, `props.json`) are not
kept up: the memory module changed since.

Client details:
- the part comes as one skinned mesh per material: 7 materials for Out-RAM-an, so 7 draw calls; 13 for 可可's scholar,
  the most of any outfit. If that is too many,
  bake the flat colours into vertex colours and keep separate materials only for metal and for the light;
- the material named **`outfit_light`** is the one the game drives (emissive colour and strength): 强哥's chest light.
  It ships dark red with red emission; blink it, or turn it blue, from the game;
- very dark prop colours are lifted to a warm brown by the table lamp and the even-lit shader; nothing to do in the
  build, but black props will not read as black;
- props never replace the character's own prop on the table (decided: props do not change with outfits). The thick
  book of 可可's scholar look hangs at her hip on a strap, as part of that outfit's `props`.

## 5. The strongman shape key (托尼's blue-suit look)

Probe: `pipeline/outfits/trial/probe_morph.py`, results in `captures/outfits/probe_tony_strong/report.json`.

```json
"shape_keys": [{
  "name": "strong",
  "macro": { "muscle": 1.0 },
  "targets": {
    "head-square": 0.85, "chin-width-incr": 0.8, "chin-bones-incr": 0.8, "chin-prominent-incr": 0.6,
    "sym:cheek-bones-incr": 0.9, "sym:cheek-volume-decr": 0.7, "eyebrows-trans-down": 0.5,
    "neck-scale-horiz-incr": 0.9, "neck-scale-depth-incr": 0.7,
    "torso-muscle-pectoral-incr": 0.8, "torso-muscle-dorsi-incr": 0.6, "torso-vshape-incr": 0.6,
    "sym:upperarm-muscle-incr": 0.9, "sym:upperarm-shoulder-muscle-incr": 0.9
  },
  "bones": ["head", "neck", "clavicle", "upperarm", "spine_02", "spine_03", "spine_04", "spine_05"],
  "fade": { "bone": "upperarm", "from": 0.5, "to": 0.9 },
  "strength": 1.5,
  "ship": "baked"
}]
```

- Build the character twice (as specified, and with `macro` and `targets` added); the key is the per-vertex difference,
  measured about the unchanged character's own skeleton. Topology is identical, so the difference is exact.
- A vertex keeps its offset only by the share of its weights on the listed bones; along the upper arm the offset fades
  from full at `from` to none at `to` (shoulder 0, elbow 1). Offsets under 5 thousandths of a millimetre are dropped.
  Result in the probe: forearms and hands (3,730 vertices) move 0.0 mm, so cards, phone and table reach are untouched.
- `strength` multiplies the offsets. The user decided the look is fixed, so ship it one of two ways: `"baked"` moves
  the vertices and writes no shape key (smallest, nothing for the client to do), or `"key"` writes one shape key named
  `strong` at full strength on the body, the head and each garment (the body mesh has no morph targets today; the key
  added 126,568 bytes to an uncompressed body GLB in the probe). Baked is enough unless the game wants to animate it.
- Garments get the same treatment through their fitting: fit them to both bodies and take the difference (the suit
  moved up to 30.5 mm on 4,280 of 8,527 vertices).
- With it go `rest_face` (the scowl: `browDownLeft/Right 0.75, eyeSquintLeft/Right 0.35, mouthPressLeft/Right 0.5,
  noseSneerLeft/Right 0.2, mouthFrownLeft/Right 0.2`) and the strongman look of need 9.
  No face is shaped after a real person: these are the generic bodybuilder targets.

## 6. Example outfit spec

```json
{
  "base": "tony",
  "outfit": "tony.cosplay",
  "garments": [
    { "slot": "top", "asset": "toigo_male_suit_3" },
    { "slot": "shoes", "asset": "shoes04" }
  ],
  "remove": { "top": ["tie"] },
  "dyes": {
    "top": { "flat": true, "parts": { "jacket": "#1f4fd1", "trousers": "#1f4fd1", "shirt": "#f2f2f0", "rest": "#16306f" } },
    "shoes": "#1c1c20"
  },
  "surfaces": { "slot:top": { "class": "satin" }, "slot:shoes": { "class": "leather" } },
  "legs": "apart",
  "hair": "short03",
  "tints": { "hair": "#2e2420" },
  "look": { "stubble": 0.5 },
  "rest_face": { "browDownLeft": 0.75, "browDownRight": 0.75, "eyeSquintLeft": 0.35, "eyeSquintRight": 0.35, "mouthPressLeft": 0.5, "mouthPressRight": 0.5 },
  "makeup": "strongman",
  "shape_keys": [{ "name": "strong", "macro": { "muscle": 1.0 }, "targets": { "head-square": 0.85 }, "bones": ["head", "neck", "clavicle", "upperarm", "spine_02", "spine_03"], "fade": { "bone": "upperarm", "from": 0.5, "to": 0.9 }, "strength": 1.5, "ship": "baked" }],
  "props": []
}
```

And one with props and overrides:

```json
{
  "base": "vivian",
  "outfit": "vivian.cosplay",
  "garments": [
    { "slot": "top", "asset": "toigo_camisole_top" },
    { "slot": "shoes", "asset": "toigo_mj_cloth_shoes" }
  ],
  "dyes": { "top": { "color": "#2c2a6b", "flat": true }, "shoes": { "color": "#5a4fd0", "flat": true } },
  "legs": "together",
  "hair": "<from the hair worker: long wavy, two buns>",
  "hair_finish": "glossy",
  "makeup": { "layer": "doll", "blush_strength": 0.5, "lips": "#e0607a", "shadow": "#8e6fe0", "nails": "#8e6fe0" },
  "look": { "iris_left": "#e8b93a", "iris_right": "#e0486a" },
  "rest_face": { "mouthSmileLeft": 0.35, "mouthSmileRight": 0.35, "cheekSquintLeft": 0.2, "cheekSquintRight": 0.2 },
  "props": ["cat"]
}
```

(The cat's skirt, sleeves, ears, collar, socks, platform soles and tail are all scripted pieces of the `cat` recipe.)

Rule from the user that these fields serve: cute and lavish live only in the outfits, the default characters are plain,
muted and tired. So an outfit is a full look (clothes, hair, make-up, resting face, props), not only clothes.

## 7. Found in the game view

Found in pass 2, with the pass-2 pieces (the pictures named here are of that pass; today's trials are made with
`p3.sh` and shot with `views.mjs`, need 15). What it showed, and what became of each point:

- **Long full skirts are too wide under the table.** `toigo_long_full_skirt` passes through the wearer's own calves by 11 to
  15 cm when seated and reaches a neighbour's calf (`clip()` in the stage reports it). Needed: a `fit` that narrows a skirt
  below the knee (scale about the leg axis by height), or a narrower asset.
- **Wide sleeves hide the wearer's own hands in first person.** The kimono robe (老周) filled the view with torn sleeve
  polygons and was replaced by a narrow-sleeved jacket. Still true in pass 3 for the bell sleeves of the cat and the
  dragon, which end at the wrist as decided: during the reach of a play the wearer's own sleeve covers about a third of
  the own view for that moment. If that is not wanted, the client must hide or shorten a part for the wearer's own view.
- **Cut-outs show skin from the side** (王姐's leopard dress at the waist): needs filling faces, or another asset.
- **A gown with no slit hides stockings and heels entirely** when the wearer looks down. Long gowns are gone (no long
  skirts, by the user's ruling). The one slit left, on 王姐's qipao, is cut by `slit()` in `fit.py` (the cloth between two
  upright planes through the thigh's axis, from the hem up to a height); as a spec field it would be a `remove` by a
  wedge or a box in the rest pose, beside `remove` by part name.
- **Copied weights tear where a sheet bridges trunk and arm.** A poncho reaching the forearm had edges stretched 13.9 times
  when seated; shortened to above the elbow and with the weights smoothed three times along its own edges the worst edge is
  1.94 times (`bind_skinned(..., smooth=3)`). Straps and stoles lying on the trunk need no smoothing (worst edge 1.26 and 2.06).
- **A layer copied from a dense garment is heavy**: the fur vest copied from the hide tee was 12,498 triangles; decimated to
  a tenth it is 1,249 and looks the same at the table.
- **A picture pasted over the finished head texture reads as dirt on the cheek** (托尼, pass 2). Withdrawn: see need 9.
  `pipeline/outfits/patch_face_overlay.mjs` is not to be used; no outfit patches `body.glb` after the build.

## 8. What already works with nothing changed

- any slot name (`legwear`, `gloves`, `ring`, `props`) passes through the build, the web build and the client;
- flat dyes (`{ "color": "#...", "flat": true }`) give true colours in the game;
- an extra manifest part whose meshes are skinned to bones named like the body's is bound by `attachPart`;
- emissive from a prop's material survives the web build and shows in the game.

## 9. The strongman look (托尼's 「猛男发布会」), for the face worker's layers

Not a patch of `body.glb` and not a picture over the skin. A named look, selected by the outfit as `"makeup": "strongman"`,
made with the same layers every other face uses:

| Layer | What it must do |
|---|---|
| shape | heavier brow ridge; wider, squarer jaw; thicker neck (the targets and strengths of need 5 are the tested starting point) |
| contour | hard shadow under the cheekbone and along the jaw line, drawn as form shading, not as a patch: it must follow the cheek's own shape and fade into the skin |
| stubble | an even blue-grey shadow over jaw, chin and upper lip |
| brows | thicker and lower, level |
| rest face | stern: `browDown 0.75, eyeSquint 0.35, mouthPress 0.5, noseSneer 0.2, mouthFrown 0.2` (left and right) |

It exaggerates 托尼's own face. It is not shaped or painted after any person.
Reference pictures for the kind of exaggeration (to look at only, never as assets):
`.tools/dl/ref_meme/a_blue_small.jpg`, `a_blue_sohu.jpg`, `b_tough.jpg`, `b_tough_sohu.jpg`, `c_slider.gif`,
`c_slider_anim.gif`, `d_titles.png`, `e_xhs_search.jpg`. Our own probe renders: `captures/outfits/probe_tony_strong/`.

## 10. Surface classes (a request to the client owner; replaces the preset list of need 3 as the thing to implement)

Every garment and prop surface is drawn matte today. The outfit line needs seven classes. One number set and one cheap
highlight each; no extra texture is required for any of them. Each outfit names a class per garment slot and per prop
material in `outfit.json` beside the manifest; the exact shape and the lookup order are in need 0
(`"surfaces": { "slot:dress": { "class": "velvet" }, "outfit_gold": { "class": "metal" } }`).

| Class | Roughness | Metalness | Cheap highlight | Used by |
|---|---|---|---|---|
| `cloth` | 0.86 | 0 | none (today's look) | tees, shirts, wool, cotton, hide |
| `leather` | 0.35 | 0 | one tight highlight from the table lamp; room reflection at about 0.5 | 老周's jacket, straps, belts, patent shoes (roughness 0.15 for patent) |
| `satin` | 0.3 | 0 | a broad highlight stretched across the folds (anisotropy if it is free; else a wide lobe) | 可可's halter dress, 强哥's pyjamas, lapels, gloves |
| `velvet` | 0.9 | 0 | no highlight facing the viewer; a soft light rim at grazing angles (sheen) | 王姐's qipao, the smoking jacket, the dinner jackets, 小唐's black dress |
| `metal` | 0.25 | 1 | room reflection at full strength; a sparkle is optional | gold chains, rings, watches, zips, buckles, sequins |
| `fur` | 1.0 | 0 | a light rim at grazing angles, wider than velvet's | stoles, trims, the fur vest |
| `sheer` | 0.5 | 0 | see below | stockings |

`sheer` is stockings: an opaque mesh (no blending, no sorting) whose colour is mixed from the wearer's skin colour and the
stocking's tint by the viewing angle: `colour = mix(skin, tint, d)` with `d = base + (1 - base) * (1 - N.V)^2`. Facing the
viewer the leg shows through; at the edges of the leg it goes to the full tint. The mix is done in linear colour (as the
shader has it), where the numbers are denser than they sound: measured at the table in the room's final light, a `base`
of 0.6 with a black tint still reads as a tanned bare leg. Values in use: black sheer 0.82 with tint `#0c0c10`, smoke grey
0.74 with tint `#3a3c44`, skin-tone 0.3 with tint `#a87c5c`. The white cosplay stockings are not `sheer`: at any base
below 1 they read beige, so they are opaque white `cloth`. No pattern, nothing that shimmers at game size. The skin under
a stocking is hidden like under any garment, so there is no double surface. The opaque top of the tights (hip to the top
of the thigh) is a second material in the plain `cloth` class; the back seam is a thin tube of its own.
Fallback until the class exists: a flat colour mixed at `d = min(1, base + 0.25)` (what the trial files carry now).

The client change is not ours; this table is the request. Trial pictures that show these classes get them from a
page-side material tweak in the capture script (`views.mjs`: the class numbers above with `env` 0.4 / 0.9 / 0.8 / 0.2 /
1.4 / 0.15 / 0.5 in the table's order, a grazing-angle rim for velvet and fur, the `sheer` mix) and are named
`_views_classes.png`. Seen there: `satin` at roughness 0.3 reads as wet vinyl on a tight dress at the table; the two
satin dresses use roughness 0.5 and `env` 0.55, gloves 0.6 and 0.35. Take 0.5 as the class default if one number is wanted.

## 11. Leg pose per outfit

Characters only sit and the table is glass. Each outfit names its leg pose (`"legs": "together" | "crossed" | "apart"`
in `outfit.json`). Skirts and dresses must never sit apart.

| Character | Caveman | Socialite | Cosplay |
|---|---|---|---|
| 老周 | apart (the hide robe ends above the knee: needs the under-layer shorts) | apart | apart |
| 薇薇安 | together | crossed | together |
| 阿杰 | apart | apart | apart |
| 王姐 | together | together (the qipao's slit at the front-left of the left thigh, 16 cm up from the hem) | together |
| 小唐 | together | together | together |
| 托尼 | apart | apart | apart |
| 强哥 | apart | apart | apart |
| 可可 | together | crossed | together |

`together`: knees and ankles together, both feet set a little to one side. `crossed`: the upper leg's calf must clear the
table base. Every short hem has an opaque under-layer (`tight_shorts` in `pipeline/outfits/props/fit.py`, or the closed
hem of the dress), so nothing is exposed from across the table or from a neighbour's seat in either pose.
A skirt made by script (`Skirt` in `fit.py`) is shaped for the pose it names; changing the pose of such an outfit means
rebuilding it with the other pose dump.

## 12. Heels (done by the stance owner; what an outfit must supply)

The stance now stands a heeled shoe on its heel by itself: it measures the shoe (every skinned mesh of the character
that follows the foot and toe bones, the scripted `props` part included), pitches the foot and lifts the ankle until
the heel tip and the front of the shoe are both on the floor, in all three leg poses. Nothing per shoe has to be
written down. What an outfit must supply:

- the shoe's **heel and arch bound to `foot_l` / `foot_r`, its toe box to `ball_l` / `ball_r`**. The library's shoes
  bind almost nothing to those bones as fitted, so the outfit rebinds them;
- **a high heel from the library must first be carried back to the flat foot.** The library's high heels are modelled
  as they stand: pitched toes-down round a foot that is flat in the rest pose, with the toe box 6 to 7 cm under the
  floor. Bound as they come, the stance finds the front lower than the heel and does not pitch the foot at all (measured:
  pitch 0, and the toes stand out of the shoe). `stand_shoes` in `pipeline/outfits/props/fit.py` turns the shoe back
  round the ankle (so the heel then reaches far below the floor, which is what the stance measures), bends the toe box
  flat, and binds it as above. When the stance pitches the foot, the shoe is again as it was modelled.
  **How far to turn it** is the weak point. A first version went by how deep the toe box was under the floor: 39 degrees
  for a shoe that is nearer 52, and in the close view the toes stood out over the toe box. The version in use goes by
  the shoe's tip: the pitch at which the toes, flat again from the ball of the foot, end 8 mm inside the tip (52 to 53
  degrees for the stilettos, 41 for the ankle boots). That is an estimate from the outside of the shoe; the boots are
  still a little under-turned. The build should do this from the shoe's sole line, or better, the library heels
  should be refitted once on a flat foot and kept that way;
- **the toe cap of the library pumps does not hold the toes.** It is low and pointed; the toes of the game's foot are
  flat and wider, so in the close view the toes, in their stockings, lie over the cap. From the table through the
  glass it does not show. Hiding the toes (`hide_toes`: all skin in front of the ball of the foot goes into the shoe's
  hidden-skin list, and the stocking leaves it out) was tried on every heel: under opaque white stockings it looks
  clean and is kept (王姐's dragon); under sheer stockings the open end of the foot shows above the cap, so there the
  toes stay. The ankle boots (可可's scholar) are peep-toed and show the toes by design. A real fix is a shoe refitted
  to the game's foot;
- **the baked shading of a carried-back shoe is lifted**: the build bakes `_AO` with the pitched shoe standing through
  the flat foot, so the part that was inside the foot is black, and it stayed black on the shoe once carried back
  (seen as dark blotches on white boots). `stand_shoes` raises `_AO` to at least 0.9 on such a shoe. In the build the
  bake should come after the shoe is put right;
- shoes that come with socks lose the socks (`shoes_only`): `remove` of need 1; the skin inside the shoe is hidden
  again afterwards (`hide_under`), and stockings leave out what the shoe covers. A shoe that is left as it came keeps
  the build's own hidden-skin list (making it again from a low flat shoe hid almost nothing, and the foot came through);
- a heel made by script under a flat shoe (`heels_into`) has its underside cut on the slant the floor has once the
  foot is pitched, so it stands flat; a platform under the toes may be up to 4 cm (the stance lifts a sole that far).

Measured in the game (seat 2, both feet the same, `legState().heel`):

| Shoe | Legs | Foot pitch | Ankle lift |
|---|---|---|---|
| flat strap shoes + scripted 4 cm block heel (小唐, whale maid) | together | 0.27 rad | 35 mm |
| flats + scripted 5 cm court heel (王姐, qipao) | together | 0.34 rad | 38 mm |
| library stilettos, carried back by 52 to 53 degrees (小唐, 薇薇安, 可可 socialite) | together / crossed / crossed | 0.78 rad (45 degrees) | 65 mm |
| the same stilettos in white (王姐, dragon) | together | 0.76 rad | 63 mm |
| library ankle boots, carried back by 41 degrees (可可, scholar) | together | 0.71 rad | 69 mm |
| strap shoes on a scripted platform and heel (薇薇安, cat) | together | 0.35 rad | 71 mm |

Seen in the close views (`node pipeline/outfits/feet.mjs`, pictures `_close.png` beside each sheet): every heel stands
on its tip with the front of the sole on the floor, in `together` and in `crossed` (the planted foot; the raised foot
hangs toes-down). The stance pitches the stilettos by 45 degrees where the shoe was carried back by 52 to 53: the
carry-back is some degrees too far, another sign that the estimate is rough (carried back by 39 degrees, the stance
pitched by 38). Not checked: whether 0.78 rad is past what the ankle skin takes without a crease (stockings cover
it in all four outfits), and the raised foot of `crossed` from the neighbour seats at full size.

## 13. Tails (a request to the rig owner)

Three outfits carry a tail: 小唐 (whale), 薇薇安 (cat), 王姐 (dragon). A tail leaves at the base of the spine, passes
through the gap between seat and backrest, or curls round the hip to one side, and hangs beside the chair. It must
not pass through the seat, the backrest, the wearer's legs or a neighbour.

- Needed: a short chain of bones `tail_01 ... tail_04` (cat: up to 6), child of `pelvis`, head of `tail_01` at the base
  of the spine, in the body skeleton of the outfits that carry a tail, so the client can let it sway a little
  (a few degrees, slow; no physics needed).
- Today the client refuses a part with a bone that is not in the body skeleton. Until the chain exists the tail is
  one rigid piece on `pelvis`, shaped for the seated pose (`tail_path` in `fit.py`); `tail_weights` switches to the chain
  by itself when the rig has it.
- The path uses the chair as it is in `client/public/models/room/room.json` (`chairs`): an open gap between cushion top
  (0.455 m) and the backrest's lower edge (about 0.58 m), 12.5 cm high and about 40 cm wide between the two side rails.
  `Seat` in `fit.py` reads the cushion from the pose file and the backrest and rails from `room.json` (the stage's
  `solids()` has no backrest). If the chair changes, the tails must be rebuilt.
- Wings (王姐) are not made in this pass: the backrest is in their way.

## 14. Hidden skin when a garment is cut

`manifest.parts[].hide` is a bit list over base vertex ids. An outfit that cuts a dress short, drops a part of a garment
or adds stockings changes what skin must be hidden:

- cut or dropped: the bits of the skin that is now uncovered must be cleared (`unhide_below` in `fit.py`);
- stockings and other scripted layers that cover skin must add their bits (`hide_under`), or the skin shows through at
  the far points of a move.

- shoes: when the socks are dropped and the shoe is carried back to the flat foot (need 12), the shoe's own list is
  thrown away and made again from the shoe as it then is (`reset_hidden`, `hide_under`: skin whose outward ray meets
  the shoe within 3 cm, less a rim of two rings under every opening); the stockings then leave out what the shoe hides.

So `remove` (need 1) must run before the hide list is computed, and scripted covering pieces need a way into it: the
`props` part carries a `hide` list of its own, which the client already unions with the others.
Until the build does this, `try_on.py` edits the lists in the build folder's manifest before the web build. It keeps
the build's own manifest aside as `manifest.build.json` and starts from that on every run, so runs do not pile up.

## 15. How the scripted pieces are made now (pass 3)

- The game's real poses come from `pipeline/outfits/pose_dump.mjs` (rest, far points of play, slam and phone; own seat and
  the seat across), as per-bone rest-to-posed matrices.
- Pieces are built on the seated figure (`Wearer.pose_as`) and carried back to the rest pose when bound (`unpose`), so
  the seated pose shows them as built. Close pieces (cuffs, collars, bands) are carried by one or two bones; skirts
  carry their own weights (trunk above the hips, the two thighs blended across the lap).
- Every open edge has a rolled hem; ruffles are round waves, smooth shaded.
- A scripted skirt is let fall like cloth on the seated figure (`Skirt._settle`: every point sinks, held by the lengths
  to its neighbours, kept out of the body and the cushion); a ruffle under its hem lies on the cushion, not in it.
- Necklaces, knots, brooches, bibs and straps on the chest take no weight from the arms (`ON_CHEST` in `pieces.py`);
  capes and stoles at most 0.2 from the upper arm (`CAPE_LIMIT`). Without that they stretch when an arm reaches.
- With heels the pieces are built twice: the game's poses are read again once the shoes are in the game, because the
  heel changes how the legs sit (`p3.sh`, `ROUNDS`).
- A piece's own bone weights are held on the vertices themselves, never looked up by vertex index. The sphere
  primitive welds its poles, which removes vertices; the next vertices fill the gaps, and index order is then not
  the order of making. A first version went by index: part of one ankle flower followed the other leg and showed as a
  thin line from the ankle (`Build._stamp`, `_since`, `_give` in `props_lib.py`).
- `node pipeline/outfits/probe_long.mjs <model> [legs] [seat] [metres]` lists, per material, triangles that are longer
  than a length after skinning in the page: a torn piece shows there even when it is too thin to see in the sheets.
- `check_piece` measures every piece in every dumped pose (13: rest and the far points of play, slam and phone, for the
  own seat and the seat across): an edge stretched more than 1.6 times against the built shape is a spike or a tear;
  vertices more than 12 mm inside the cushion or under the floor are counted. The counts are in each trial's
  `outfit.json`; `python pipeline/outfits/check_table.py` prints them for all trials.
- The numeric check does not see everything: it passed a shoe the foot was not inside. `node pipeline/outfits/feet.mjs`
  takes the close views (feet from the side, profile, lap from the front) that the 24 table views do not give.


## 16. Faults in the pieces, found on 王姐's official socialite (for the outfit worker)

Found by painting every part a flat colour and looking at the seated lap and shoes from close by:
`node captures/wip/faces/outfits/lap.mjs out.jpg <id>:<outfit> [--flat] [--act play]` (four views; `--flat` prints which
colour is which part). The dress, the build's hidden skin and the web build are not the cause.

- **Brown patches at hip and lap: the briefs of the tights** (material `outfit_brief_nude`, `stockings()` in `try_on.py`,
  `F.tights(..., brief=top)` in `fit.py`). They are a copy of the skin 1.2 mm off it with the skin's own weights; the dress
  has other weights, and where the hip folds in the seated pose the briefs come out through it, on both hips and in the
  lap. All four recipes that call `stockings()` can show it. What would cure it: with the pieces in the seated pose (and
  the far points of a play), take every vertex of the briefs that has the dress or skirt within 15 mm outside it and
  move it 3 mm inside that cloth, or leave its face out when all three have it. Keep the briefs whole where no cloth
  covers them from below: they are what a view under the hem meets.
- **Stripes and teeth on the stocking at the shoe**: the stocking keeps the two rings of skin under the shoe's opening
  that the shoe does not hide, and there it stands 1.2 mm off the foot, higher than the upper of `toigo_ballet_flats`
  sits. The two surfaces cross along the opening (jagged edge over the toes, a hole beside the heel). What would cure
  it: no offset for the stocking within 15 mm of the shoe's opening, or the shoe's upper lifted 2 mm off the foot there.
- The two gold buckles on the shoes stand clear of the upper; they should lie on it.
- **老周's caveman (`lao_zhou.cave`, recipe `cave_shareholder`), the same fault**: the material `outfit_under_shorts` comes
  through the tunic in dark patches, on both hips and in the lap when seated and on the skirt when standing. Same cure.
  Also: a fold of the tunic cuts across the red tie, and the tie's neck band shows as a loose red scrap behind the
  necklace on his left (it should lie on the neck). From across the table only the cut tie is seen.
- Still open from earlier: the collars of `biker` (老周) and of the qipao (王姐) are buried in the neck; 王姐's fur stole.
- For your own checks: `stage_clip.mjs` and `stage_acts.mjs` take outfits now, `--cast lao_zhou:cave,vivian,tony:cos,keke`.

## 17. Pass 4, the four women's cosplays (recipes `cat4`, `whale4`, `dragon4`, `scholar4` in `props/cos4.py`)

What differs from section 15, for whoever builds or changes them:

- One painted atlas each, `textures/atlas/{cat,whale,dragon,scholar}.png` (1024) and `_n.png` (512), written by the script of the
  same name beside them; nothing is downloaded. `outfit.json` marks the props part `generated: true`, so the web build keeps the
  picture at 1024.
- The overlays have no `top`. The build bakes a garment's shade into the skin (`_AO`), and a top that the recipe takes off
  again leaves a dark belly and neck. The recipe makes the bodice and lists the skin under it as hidden.
- The pieces carry `_AO` of their own, baked in the seated pose (`kit.bake`). `obj["shade"]` below 1 is for what lies under a
  loose layer in that pose and comes out from under it in another (the scholar's sleeves under her cape).
- After a new build of a character run `pipeline/outfits/p4.sh <name> <legs>` again: collars, bodices and hats are fitted to the
  body, face and hair as they are.

The three hair points noted here earlier (hatched strand shadows on 薇薇安, 可可's fringe, 王姐's locks at the wings) are cured, and
so are all faults of section 16: 王姐's and 老周's sets were made again from scratch.

Client changes that came with pass 4 are in `docs/redesign/handoff/faces.md` ("Changes to the client for the outfits").

Open, for the owner of `client/src/stage/Puppet.ts`: **the little finger goes into the wearer's own dice cup when the shaken cup is set
down** (`stage_clip.mjs --dice`, gesture `shake`, t = 1.7 s, one step of 0.1 s). Measured on 2026-12-21 in one seating (强哥, 王姐, 老周, 小唐):

| Worn | Deepest in `shake` |
|---|---|
| all in default clothes, two runs | 1.0 mm, 1.0 mm |
| 小唐 cosplay, or 王姐 cosplay, the others default | 1.0 mm, 1.0 mm |
| 王姐 socialite, the others default, two runs | 1.8 mm, 1.9 mm |
| 强哥 cosplay, 王姐 socialite, 老周 socialite, 小唐 cosplay | 2.8 mm (王姐), 2.2 mm (小唐): over the limit of 2 mm |

Other mixed casts gave 2.3 to 3.8 mm on 王姐 or 小唐, one of them with 王姐's cosplay; some gave none. So the contact is there without outfits, outfits
deepen it, and it differs from run to run. The cause is not proven. Suspected: the fingers are solved on the pose of the step before
(`touchTable`), and what is worn on the arm changes how the hand comes down. It lasts 0.1 s and was not seen in any picture.

## 18. Crossed legs: the stage does not read an outfit's `legs` (for the owner of `client/src/stage/{Table,Puppet}.ts`)

Section 11 asks for 薇薇安's and 可可's socialites with crossed legs, and `outfit.json` can say so, but nobody hands it on: `Character.wear()`
returns the outfit's manifest with `legs`, and `Table.ts` builds each `Puppet` with `stanceFor(cast[k], options.legs)` only. Without a pose
the puppet takes 'together' when a worn mesh is named skirt, dress or qipao, else 'apart'. The trial pictures (`seated.mjs`, `&legs=crossed`)
did not show it; `hem_look.mjs` on the worn form did: skirts shaped for crossed legs stood open in the lap.

Decided (coordinator, 2026-12-21): knees together, for both; no crossed legs and no second skirt. Both sets are built for 'together'
(`legs: 'together'` in `make_p4_specs.mjs`) and whole in the game. Nothing is needed from the stage.
