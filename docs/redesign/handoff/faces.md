# Faces: handoff

All eight faces are on the pilots' method: `vivian` and `a_jie` were the pilots (rounds one to three), the other six were rolled out on 2026-12-21 (see "Rollout to the other six" at the end).
Nothing is committed. One third-party asset added in round three (a CC0 community target, see the credits). Reference pictures (`.tools/dl/ref_sims/`) are to look at only.

## State

- **2026-12-29: Blender finishing pass on all eight base characters.** After a fresh web build of a character, run
  `node pipeline/tools/refine_face.mjs <optimized character directory>` once. Skip this for an outfit-only build.
  See [character bases and Blender workflow](../character-bases.md) for editable snapshots, the in-game comparisons and the checks.
- **2026-12-22, 12:10: hands without crease lines, and out seats without resting grins** (see "Hands and out-seat faces" at the end).
- **2026-12-22, 06:20: the painted faces are OFFICIAL for all eight and all 24 sets.** See "Roll-out" at the end
  (who built what last, the way back, the checks). Way back: `.tools/backup/faces_dec22/README.txt`.
- Before that (2026-12-21, evening): part 1, its corrections and part 2 are done, whole and checked, with outfits worn too.
  Read "Shape pass", "Corrections after the shape pass" and "Outfit support, part 2" at the end; they replace older verdicts.
- The four women's cosplays are being remade by the outfit worker as `p4_*`; it converts them
  itself with the commands under "From a trial to the game". Piece faults it has to mend: `pipeline/outfits/build_needs.md`, 16.
- All eight folders are current with the hair styles; `pipeline/hair/**` is kept here from now on. Outfits current:
  `xiao_tang.cos`, `lao_zhou.cos`, `lao_zhou.cave`, `tony.cos`, `wang_jie.socialite`, `qiang_ge.cos`.

Older rounds, for reference:

- **Round one: done, reported, layering accepted, faces not passed.** Pictures kept in `captures/wip/faces/pilot/r1/`.
- **Round two: all seven points are implemented and both pilots are built, optimised and load on the stage.**
  Own judgement: clearly better than round one, **not yet at the references** (see "Where round two falls short").
  Nothing is half applied.
- **Round three: done for both pilots, built, optimised, checked, loading on the stage.** 薇薇安 has a new mesh
  (sculpted targets, relaxed cheeks, filled under-eye) and the lighter look; 阿杰 has the cheek relaxing and the
  lighter look. Own judgement: 薇薇安 now reads as a pretty, cold young woman in three-quarter view, in profile and
  across the table; from straight in front she is still plainer than the references (see "Round three log").
  Nothing is half applied. Round two's pictures are kept in `captures/wip/faces/pilot/r2/`.

## What is on disk from round one

Owned files: `pipeline/blender/build_character.py`, `pipeline/tools/optimize_glb.mjs`, `pipeline/characters/*.json`,
`client/public/models/v2/<id>/` for the eight characters, `client/src/stage/Character.ts`, `faces.ts`, `studio.ts`,
`scripts/capture/studio_shot.mjs`.

- Spec, structure: `macro`, `targets`, and `face` (a warp for what stock targets cannot reach; keys in the docstring of
  `face_warp` in the build script: `features`, `eyes`, `eye_apart`, `eye_tilt`, `mouth`, `mouth_back`, `taper`, `neck`,
  `teeth`, `head`).
- Spec, styling: `look` (skin paint), `rest_face`, hair; named alternates in `looks: {name: {look, rest_face}}`.
  Each look is one extra face texture `face_<name>.webp`; the client switches with `character.setLook(name | null)`.
  `LOOK_PINNED` in the optimiser lists what a look cannot change.
- Brows are painted into the skin (`look.brow_paint`, `brow_shape`); the brow mesh is dropped when `brow_strength` is 0.
- Eyes and brows have their own islands in the head texture at 3x density (`eyeIslands`); applies to every character
  optimised from now on.
- Teeth follow the lips for specs with `face` (`TEETH_OVER_LIP`).
- Studio has a third light: `?light=pool` (hard lamp from above, dark room).

## Commands (repo root; pages come from the web server without reloads on 5175, started by the coordinator: leave it running)

```sh
bash captures/wip/faces/build.sh vivian a_jie            # Blender build + optimise, both in parallel, about 3 min
node pipeline/tools/optimize_glb.mjs captures/characters/<id> client/public/models/v2/<id>   # paint only, 20 s
node captures/wip/faces/relook.mjs <id> '<json look patch>'   # patch the built manifest's look and re-optimise
node captures/wip/faces/lab.mjs <id> '<json>'            # variant specs as _lab_<name> (delete them afterwards)
node captures/wip/faces/labshot.mjs out.jpg id id --views front,side,profile,table,tside,tprofile,pool,pside,pprofile [--bare] [--cell WxH] [--distance d]
node captures/wip/faces/exprshot.mjs out.jpg <id> [--light soft|table|pool] [--look glam] [--yaw d] [--lift m]
node captures/wip/faces/presetshot.mjs out.jpg <id>      # the game's own face presets
node captures/wip/faces/pilot_sheet.mjs                  # report sheets -> captures/wip/faces/pilot/sheet_<id>.jpg
node scripts/capture/_shot.mjs out.png 'window.__stage.look(0, 0.14);' 1440 900 lao_zhou,vivian,a_jie,wang_jie
node captures/wip/faces/stage_errors.mjs lao_zhou,vivian,a_jie,wang_jie
node scripts/capture/stage_acts.mjs --cast tony,qiang_ge,keke,xiao_tang --url http://localhost:5175   # --cast is needed
node scripts/capture/stage_clip.mjs --cast <four> --url http://localhost:5175 --only rest,lower,raise,play,slam   # and phone,sip,point and win,lose,rest, side by side
node captures/wip/faces/outfits/worn.mjs table out.png a,b:cos,c:socialite,d [--look yaw,pitch] [--act name]   # outfits at the table (pitch > 0 looks down)
node captures/wip/faces/outfits/worn.mjs studio out.jpg b:cos,c:cos --views front,head,bust,body,back --light soft|table
node scripts/capture/stage_clip.mjs --cast lao_zhou:cos,vivian,tony:cos,wang_jie:socialite ...   # both checks take outfits; second cast: lao_zhou:cave,qiang_ge:cos,keke,xiao_tang:cos
node captures/wip/faces/outfits/lap.mjs out.jpg <id>:<outfit> [--flat]   # seated lap and shoes close; --flat: one colour per part, to see what comes through
node captures/wip/faces/outfits/underside.mjs <id>:<outfit> [act ...]    # how low each forearm's cloth comes, and with which side
node captures/wip/faces/outfits/seam_worn.mjs <id> <outfit>              # the neck seam under an outfit with shape_keys
node captures/wip/faces/shape/readgame.mjs <prefix> <four> 3      # pictures the table while a head is bent over its cards
node captures/wip/faces/shape/lids.mjs out.jpg <four> <seat> [outfit]   # one neighbour's eyes over 9 s, with bend, look-down and blink
node captures/wip/faces/shape/sidegaze.mjs out.jpg a,b:cos       # eyes turned far to the side, close
node captures/wip/faces/seam_probe.mjs client/public/models/v2/<id>
npx tsc -p tsconfig.client.json 2>&1 | grep -E "client/src/(stage|main)"   # prints nothing when clean
npx vite build --config vite.config.ts
```

Shots sometimes fail once with "Execution context was destroyed" when the dev server reloads: run again.

## Round two brief (coordinator)

Same two faces. Order of work: lips and eyes, then skin volume, then proportions, then hair wiring.

1. Proportions: shorter, softer face; lower hairline, less forehead; eyes at mid-height; fuller cheeks with a pad under
   the eye; shorter upper lip and chin; narrow rounded jaw.
2. Lips with real form: scripted displacement in the `face` block (fuller lower lip, bow, clean border, soft corners),
   through basis and every shape key; then painted form (gradient, soft highlight). Form is not make-up.
3. Eyes: painted lid crease; lashes as one alpha-tested strip per upper lid in the head's own material and atlas;
   larger iris, dark rim, catch-light that survives the top light; lid shadow on the eyeball; whites never pure white.
4. Skin with painted volume baked into the face texture, plus subtle colour zones.
5. Top light: sockets and under-nose must not go black; handled in the skin's lamp response (wrap or floor).
6. Hair: call the generator from the build as `docs/redesign/handoff/hair.md` describes (styles `vivian`, `a_jie`).
7. Default look: tired, tense, good-looking office worker at midnight; glamour stays in `looks`.

Report: the round-one sheets beside round two and the references, plus the first-person table picture, judged in
the stage as served now as well as in the studio. Queued until these pass: outfit support, garment surface classes,
the white-cloth cap, the other six characters.

## Round two log

### Landed: eyes and the top light (optimiser and client only; no Blender run needed)

Both pilots are re-optimised with these and load on the stage. Spec looks updated in `pipeline/characters/vivian.json`, `a_jie.json`.

- **Lamp response for skin** (`Character.ts`, `softSkin`, `LAMP_RESPONSE.wrap 0.5`, `floor 0.12`): on the head the lamp
  wraps past the lit edge and every part keeps a floor of it; the body (shadow-mapped) is lit as before, the two join
  over the neck through `vShadowTake`. Sockets and the underside of the nose are no longer black under `pool`.
  It applies to all eight characters (it is the material, not the model).
- **Eyes shader** (`softEyes`, `followEyes`): wrapped lamp term; the upper lid's shadow across the top of the eyeball,
  placed by the head (eye bone centres, head up, lid height mixed by the blink keys; needs `manifest.eyes`, written by the
  optimiser); the painted catch-light (the only pure white in the eye texture) glows with the lamp. Characters without
  `manifest.eyes` (the other six) keep plain eyes with no glow.
- **Eye paint** (`paintEyes`): whites 224/218/214 with fall-off (never pure white), no painted lid shade, larger main catch-light.
  Pilots: `iris_scale` 1.28 / 1.22, `iris_ring` 0.75 / 0.7.
- **Lid crease** (`lidPaint`, look keys `lid_crease`, `lid_crease_height`): drawn by place in the front view (the front map
  now carries depth, normals and which layer shows), a fine line with a soft shade above and a little light on the lid.
  The old layout-space `crease` is set to 0 for the pilots.
- **Lashes as geometry** (`lashFringe`, `lashTile`, look keys `lash_strip`, `lash_length`): a fringe of about 56 triangles
  on the two upper lids, part of the Head mesh, mapped to a tile in the free end of the eye strip of the face texture; the
  face texture is RGBA and the Head material is alpha MASK (cutoff 0.25), `alphaToCoverage` in the client. The separate
  `Eyelashes` mesh is dropped (one draw call fewer). Each look paints its own tile (length and density from `lash_strength`).
  Roots: the slit's edge is 7 mm inside the eye, so the fringe is rooted on the lid's front edge (`frontEdge`), only where
  the lid travels in a blink. `manifest.lashes = 'fringe'`. Debug: `LASH_DEBUG=solid` draws the fringe as a red card.
- **Brows**: may sit on skin that a blink drags up to 4.5 mm (`BROW_TRAVEL`), and only on the layer that shows.
- Scratch tools added: `captures/wip/faces/inspect_head.mjs`, `inspect_fringe.mjs`, `head_probe.mjs`.

### Landed: lips, proportions, painted volume, generated hair (Blender build + optimiser + client)

- **Lips** (`lip_form` in the build, spec `face.lips`: a number or a dict over `LIP_FORM`): vertices pushed along their
  normals by place in the skin layout (lips read from `pipeline/assets/face_masks.png`): lower and upper body, cupid's
  bow, border roll, hollow under the lip, tucked corners; nothing moves on the line the lips meet on; the same offsets
  go on the basis and every shape key. Pilots: 薇薇安 1.0 (2.2 mm lower lip), 阿杰 0.55. Paint: look key `lip_form`
  (upper lip in shade, matte light on the lower lip and the bow ridges, gradient). Pinned: a look cannot remove it.
- **Proportions** (new `face` keys in `face_warp`): `lower` (shorter below the eyes), `forehead` (lower crown),
  `width` (the head's outline comes in, only outside the eyes), `cheeks` (pad under the eye; set to 0 on both pilots).
  The log line "face warp: head ... below the eye line: x of the height" gives the result (薇薇安 0.54 -> 0.50).
  Tried and rejected (all gave a mask: rims round the eyes, crowded nose bridge, hollow temples): `eyes` above 1.3,
  `features` 1.35, narrowing the whole head with the eyes moved as blocks, cheek pads of 3 mm.
  **Judge geometry with `captures/wip/faces/clay.mjs` (grey clay, raking light): paint hides what the mesh does.**
- **Painted volume** (`formPaint`, look key `form`, pinned): shade read from the head's own normals (what faces down,
  and a little of what turns sideways, more beside the nose), a little light where it faces front-above, faint warm and
  cool zones. Pilots 0.8 / 0.7. Ears are not in the warm zone (their place in the layout was not looked up).
- **Brows nearer the eyes** (`steadyBrow`, look key `brow_steady`): the blink keys are eased off above the lids, so
  painted brows can sit 5.6 mm above the lid (was 8.4) without dipping in a blink.
- **Generated hair**: spec key `hair_style` (wins over `hair`) calls `pipeline/hair/hairgen.py` on the body mesh after
  the warp and the clothes, before the skin masks; mhclo-only steps are skipped for it; the manifest gets
  `parts[].generated`, `tints.hair` (a multiplier), `look.scalp`, the style's `look` block and `hairEdge.line`.
  Optimiser: generated hair skips `neutralHair`/`colourHair`, keeps its atlas at 1024, alpha MASK 0.3 double-sided;
  the soft hairline is painted from `hairEdge.line` at the head texture's density (`hairLineRoots`, formula from
  hair.md; `pipeline/hair/tools/soft_hairline.mjs` is not needed in this path); the scalp never takes `tints.hair`.
  The optimiser now also deletes `.glb`/`.webp` files in the public folder that the build no longer names.
  Client: hair emissive 0.03 x (0.8, 0.9, 1.15) with the map (all hair, generated or not).

### Checks on the final builds (all run)

- typecheck filter: clean; `npx vite build`: passes; `node --check pipeline/tools/optimize_glb.mjs`: passes; the build script parses.
- stage loads with `lao_zhou,vivian,a_jie,wang_jie` and `vivian,xiao_tang,qiang_ge,a_jie`: no errors; meshes per puppet
  vivian 8 (was 9), a_jie 9 (was 10): the lash mesh is gone.
- seam probe: 59 of 59 head/body vertices identical on both; texture tone across the neck seam worst 8 and 9 of 255 (was 5).
- sizes: vivian 1,336 KB loaded + 55 KB glam; a_jie 1,240 KB.
- expressions, game presets and `setLook('glam')` exercised (pictures below).

### Pictures (`captures/wip/faces/pilot/`)

- `compare_vivian.jpg`, `compare_a_jie.jpg`: round one above round two, references at the left, three lights, with and without hair.
- `sheet_vivian.jpg`, `sheet_a_jie.jpg`: round two alone; `r1/`: round one's pictures.
- `table_first_person.jpg`: the stage as served now, first person.
- `expressions_r2.jpg`: 薇薇安 raw keys (rest, blink, smile, jaw, frown), then the game presets of both.
- `vivian_default_vs_glam.jpg`: default look and `glam`. `clay_r2.jpg`: both heads as clay (the final geometry).

### Where round two falls short

- 薇薇安 is not yet a face that stands beside the references: the eyes take about 0.15 of the face's width (references
  about 0.22), the cheek has a plane break from the nose wing to the jaw that the lamp picks out in three-quarter view,
  the nose is small but shapeless (no defined tip or nostril form), the skin is pale and even in soft light.
  The stock mesh with a smooth warp does not go further without the mask artefacts listed above; the next step would be
  sculpted targets of our own for eye size, cheek and nose (per-vertex offsets like `lip_form`, not a warp of space).
- Lashes are fine and short from the front: they read as a darker, slightly broken lid line at table distance, not as lashes.
- The lid crease shows as a thin second line between brow and eye in wide-eyed expressions (accuse, frown).
- 阿杰 reads well behind his glasses; without them the same cheek plane and plain nose show.
- Hair: as the hair note lists (cap edge as a dark arc on the forehead, the parting a dark line).

### Next

1. The user's verdict on the two pilots (coordinator shows them).
2. If the faces must go further: own sculpted offsets for eyes, cheeks and nose (see above), judged in clay first.
3. Then the queue: outfit support from `pipeline/outfits/build_needs.md`, garment surface classes, the white-cloth cap,
   the other six characters (they need `hair_style`, `face` and the new look keys; nothing of them was touched).

## Round three log

Brief: (A) the look layer the other way round (even light skin, colour and small lights instead of shade, soft thin
brows, real lashes, larger lighter iris, dusty-rose lips); (B) shapes for eyes, cheeks and nose that a warp cannot
give, community CC0 targets first, judged as grey clay before paint.

### Tools added

```sh
bash captures/wip/faces/bclay.sh <out.jpg> <id> [patch.json]   # the head as grey clay, rendered in Blender straight after the shape steps: 20 s, nothing exported
bash captures/wip/faces/bclay_many.sh <id> <patch dir> name name ...   # several of those, three at a time
node captures/wip/faces/labshot.mjs ... --distance 1.5 --fov 8.9      # long lens: the face as a camera across the table sees it
node captures/wip/faces/r3_compose.mjs                                # the report pictures, from the sheets and shots in pilot/
```

- Build script: `--clay <dir>` (six clay pictures: soft front and 35 degrees; lamp front, 35, profile; hard pool
  front; then it stops), `--patch <file.json>` (a JSON laid over the spec, for trying a shape without editing it).
- The build logs the measure the faces are compared by: "eyes: ... the opening shows W x H mm on a face F mm wide"
  (what shows of the eyeball between the lids from the front, by ray casts; the face's width includes the ears).
  薇薇安: 26.2 x 13.3 mm, 0.180 of the width in round two; 29.9 x 17.2 mm, 0.214 now (wide open); at rest 0.172 -> 0.203.
- The 0.6 m framing of the pilot sheets is a selfie distance: it widens the middle of the face. Judge the outline
  with the long lens.

### The mesh (build script, spec keys)

- `shape_targets: {"<file without .target>": weight}`: sculpted targets from `pipeline/assets/targets/`, loaded
  with the stock ones before the bake. In use: `elvs_extralargeeyes1` at 0.4 (薇薇安). It opens the eye wider and
  taller with clean lids. At 0.6 and above a ring shows under the eye.
- Stock targets that did real work and were not used before: `sym:eye-epicanthus-out` (opens the inner corner),
  `nose-width1/2/3-decr`, `nose-point-width-decr` (narrow bridge, small tip, soft wings; the profile is kept).
  Tried and dropped: `eye-height1/3-incr` (a round, startled eye), `nose-volume-decr` with `nose-curve-concave`
  (a cone in profile).
- `face.cheek_smooth` (0..1), `face.cheek_full` (metres), `face.under_eye` (metres): `cheek_form` in the build.
  The cheek's skin, picked by its place in the skin layout (under the lower lid to the jaw, beside nose and mouth
  to in front of the ear), is relaxed in forty pairs of steps, one in and a slightly longer one out, so the folds
  go and the volume stays; then filled along its normals high on the cheek, and straight forward just under the
  lower lid. The same offsets go onto every shape key. Steps in alone (plain smoothing) flatten the cheek: gaunt.
- `face.taper_power` (default 1.8): lower, and the taper also narrows the cheeks beside nose and mouth.
  薇薇安: taper 0.22, power 1.2, width 0.85, `eye_back` 0.85, mouth 0.93.
- `rest_face` of 薇薇安: blink 0.28 (the upper lid rests on the iris: calm, not startled).

Community targets tried as clay and not used (downloads stay in `.tools/dl/mh_targets/`): toonify, the anime heads
and "toon eyes" (alien or goggle rims), "realistic eyelids" and "thinner eyelids" (gaps at the corners on our
warped eyes), "high chubby cheekbones", "chipmunk cheeks" and "eyebag smoothen" (a crescent ridge under the eye),
"elvish nose" (no gain over the stock nose targets). Sheets: `pilot/clay3_community.jpg`, `clay3_stock.jpg`.

### The look (optimiser)

- New look keys: `under_eye` (one small cool tint under the eye, in place of `dark_circles`), `lash_flick`
  (the fringe's outer quarter longer and swept out and up; pinned).
- The lash fringe leaves the lid nearly flat (`LASH_RISE` 0.2, was 0.42): steeper, only its tips came out above
  the lid's fold, a row of loose ticks. The lash tile is a comb: a deep band with short broad teeth.
- 薇薇安's look now: `variation` 0.35, `form` 0.25, `contour` 0.18 with `cheek_shade` 0, `shadow_strength` 0.06,
  `dark_circles` 0, `under_eye` 0.25, `highlight` 0.5, cool pink blush 0.12, lips `#b0727a` at 0.72, brows
  `#4d3d38` at 0.85 with `{gap 0.15, thick 0.2, arch 0.3, tilt 0.08, drop 0.1, start -0.08, end 0.12}`, iris
  `#5c5552` scale 1.34, lashes 12 mm with flick 0.6, `lid_crease` 0.3.
- 阿杰's look now: `form` 0.3, `contour` 0.2, `cheek_shade` 0, `shadow_strength` 0.12, `dark_circles` 0,
  `under_eye` 0.6, brows a little thinner and lighter, iris scale 1.28 and lighter. Mesh: `cheek_smooth` 1,
  `cheek_full` 0.001; nothing else.

### Checks on the final builds (all run, all pass)

Typecheck filter prints nothing; `vite build` builds; `node --check` on the optimiser; the build script parses;
`stage_errors.mjs` with `lao_zhou,vivian,a_jie,wang_jie` and `vivian,xiao_tang,qiang_ge,a_jie`: frames ok, meshes
per puppet 10,8,9,12 and 8,11,11,9 (as in round two), no errors; `seam_probe.mjs`: 59 of 59 seam vertices identical
on both, texture tone across the neck seam worst 4 (薇薇安) and 5 (阿杰) of 255; sizes 1,372,884 bytes (薇薇安, with
47 KB glam) and 1,234,673 bytes (阿杰); blink closes; presets and `setLook('glam')` shown in pictures.

### Pictures (`captures/wip/faces/pilot/`)

`compare_vivian.jpg`, `compare_a_jie.jpg` (round two above round three, references at left); `long_lens_r3.jpg`;
`table_first_person.jpg`, `table_first_person_left.jpg`; `clay_r2_vs_r3.jpg`; `expressions_r3.jpg`,
`presets_r3.jpg`, `presets_r3_a_jie.jpg`; `vivian_default_vs_glam.jpg`; the working sheets `clay3_*.jpg`,
`r3_step*.jpg`.

### Where round three falls short

- 薇薇安 from straight in front: the nose is little more than a shadow at its tip, the lips are small beside the
  references', and the lower face is a plain V. Three-quarter, profile and table views are much better.
- Under the hard pool from straight above a dark ring still forms under each eye (the form, not the paint).
- Painted brows thin to a line under the brow-down presets (accuse, focus); the same in round two.
- In the joy preset the upper teeth show only at the corners of the mouth (round two showed a row).
- The dark band at the hair's front edge is the hair's (see the hair note).

### Next

Queued, not started: outfit support from `pipeline/outfits/build_needs.md`, garment surface classes, the
white-cloth cap, the other six characters (they need `cheek_smooth`, the lighter look and the lash fringe;
rebuilding any of them also gives it the eye islands).

## Outfits, surface classes, white cap, cuffs (after round three; the two pilot faces and the other six are not touched)

Task from the coordinator: outfit support from `pipeline/outfits/build_needs.md`, surface classes in the loader, the white
cap, 薇薇安's cuff. **State: all four work and are proven on real builds; paused for the face rollout with nothing half applied. See "Outfit log" below for what is proven, what is not, and where to resume.**

### How an outfit is delivered (decided)

An outfit is an **overlay on the character's spec** (`pipeline/characters/outfits/<character>.<name>.json`, or any path):
same body, same skeleton, other garments, shoes, hair, paint, resting face, scripted pieces. It is built by the official
build and written **beside the character**, into `client/public/models/v2/<character>/outfits/<name>/`. The character's
own files are not touched and its download does not grow; the client loads an outfit's folder only when it is worn.

- Build: `bash pipeline/tools/build_outfit.sh <overlay.json> [<poses.json>]`:
  1. `build_character.py --outfit <overlay>` (spec = `pipeline/characters/<base>.json`) into `captures/characters/<character>.<name>/`;
  2. when the overlay names `props`: `pipeline/outfits/props/try_on.py` on the kept `character.blend` (needs the poses file);
  3. `optimize_glb.mjs <that build> client/public/models/v2/<character>`: a build whose manifest carries `outfit` is
     written as an outfit folder (`--standalone` writes it as a whole character folder, as the trials are, for the
     outfit line's pose dump). It needs the character's own raw build in `captures/characters/<character>` (or `--base <dir>`).
- What the folder holds: the outfit's part files (a part the outfit leaves exactly as the character has it is only named,
  `base: true`, and the character's file is used), `face.webp` (the character's own head painted for the outfit: the head's
  texture layout is the character's, so it is painted on the character's raw body with the outfit's look and its hair's
  masks), `eyes.webp` when the iris changes, `occlusion.bin` (one byte per base vertex: the body file carries the occlusion
  baked under the character's own clothes, and a bare arm must not stay as dark as one baked inside a sleeve), `shape.bin`
  for a shaped outfit (ids, offsets in 0.01 mm, normals: the skin's difference to the character's, measured between the two
  raw builds by `_VID`), and `outfit.json` (parts with their hidden skin, tints, resting face, lash share, hair finish,
  `legs`, bytes). The character's `manifest.json` gets `outfits.<name> = {file, bytes}`; a later build of the character
  keeps that list (and says the outfits must be built again if body, face or hair changed).
- Client: `await character.wear(name | null)` puts an outfit on or the character's own clothes back; `Character.load(url,
  {outfit})` loads a character already dressed (its own garments are then never loaded). `character.outfits` lists the
  names, `character.wornOutfit` is the worn outfit's manifest (`legs`). A seated puppet must measure the character again
  after a change (`Puppet.remeasure()`, the stage owner's).
- Not chosen: a full character folder per outfit (as the trials are): 0.7 MB of body, face keys and teeth again per outfit,
  24 times.

### Overlay fields (all in the docstring block "outfits" of `build_character.py`)

`garments`, `dyes`, `fit`, `tuck`, `tints` replace; `hair` / `hair_style` replaces the hair and every `hair_*` key;
`look`, `rest_face` are laid over the character's; `makeup` picks a layer of `pipeline/assets/makeup.json`.
New: `outfit`, `remove` (part names from `pipeline/assets/garment_parts.json` plus `pipeline/outfits/parts.json` if the
outfit line adds one, vertex counts, or `{box}`; runs before hidden skin and occlusion), `dyes.<slot>.parts`
(`_DYE` vertex attribute, becomes `COLOR_0` over a flat white material), `surfaces` (alias `materials`; per slot, or per
part: those faces get a material `<name>@<class>`), `facial_hair` / `moustache` (slots `beard`, `moustache`, cut-out),
`hair_finish`, `cull_inside`, `decimate`, `shape_keys` (baked only), `legs`, `props`. `look.iris_left` / `iris_right`.
`skin_overlay` is withdrawn by the note and not built. `look.nails` is not applied in outfits (the body texture is shared).

### Outfit log (paused on 2026-12-21 for the face rollout; resume here)

**Safe to leave: nothing is half applied.** Build script parses, optimiser passes `node --check`, typecheck filter prints
nothing, `vite build` passes, both casts load without errors (`lao_zhou,vivian,a_jie,wang_jie` and
`xiao_tang,tony,qiang_ge,keke`). A character without outfits builds and loads exactly as before.

Proven end to end, through `build_outfit.sh`, worn and removed in the studio and at the table:

| what | where it was proven |
| --- | --- |
| overlay over the spec, own build folder, outfit folder beside the character, manifest `outfits` | `pipeline/characters/outfits/wang_jie.socialite.json` -> `client/public/models/v2/wang_jie/outfits/socialite/` (**391 KB** added download: dress 138, shoes 92, scripted pieces 142, occlusion 19, json 10; hair and glasses kept from the character, no face file) |
| scripted pieces (`props`), their hidden skin, their surfaces | same outfit: recipe `oldmoney`; 19 meshes worn, 12 after taking off |
| `wear(name)`, `wear(null)`, `Character.load(url, {outfit})` | studio: the worn-then-removed figure is identical to the never-changed one; loading dressed fetches none of the character's own garments (9 requests), taking off then fetches them, wearing again fetches nothing |
| legs and heels | `wornOutfit.legs` = `together`; after `Puppet.remeasure()` both feet report pitch 0.342 rad, lift 38 mm |
| surface classes from the build | velvet dress, leather shoes, metal piping, sheer stockings, fur stole, satin pearls (`extras.surface` survives dedup and compression) |
| `shape_keys` (baked, masked, faded on the upper arm), `shape.bin`, `face.webp`, `remove`, `dyes.<slot>.parts`, `surfaces.<slot>.parts`, `makeup`, `rest_face` | test overlay `captures/wip/faces/outfits/tony.strongtest.json`: "8441 of 19158 vertices moved, most 52.2 mm; forearms and hands 0.0 mm"; tie removed (675 vertices), 38 skin vertices shown again; 429 KB. Worn and removed in the studio, the base figure comes back whole |
| `decimate`, `facial_hair`, `moustache`, `look.iris_left/right`, `eyes.webp`, three part classes on one garment | test overlay `captures/wip/faces/outfits/a_jie.fieldtest.json`: 8125 -> 6209 faces; 575 KB (beard 225 and moustache 160 are heavy: the outfit line should decimate them) |
| white cap | shader, every garment class but metal; dyes and per-part dyes capped in the optimiser. `captures/wip/faces/white_scan.mjs` lists which textures go over the cap (小唐's T-shirt 52 % of its texels, 薇薇安's blouse 7 %, 托尼's and 强哥's tops 7 to 8 %): all are held by the shader without building them again |
| cuffs | 薇薇安 built again with the same spec: "the arm stays whole 6 cm up the sleeve, {'l': 64, 'r': 67} vertices shown again". Before `captures/wip/hands/final/v2_take_cast1.png`, after `captures/wip/faces/outfits/cuff_take_after.png` (holder and inner side: the arm now goes whole into the sleeve). Her folder is 1.37 MB with the other look; neck seam 0.0000 mm |

Pictures (`captures/wip/faces/outfits/`): `studio_wear.png` (never changed / worn / worn then removed), `stage_worn.png`,
`stage_legs.png` (stockings, court heels, knees together under the table), `stage_removed.png`, `zoom_ab.jpg` (the
trial's single matte value beside the classes), `surfaces_before_after.png`, `tony_strong.png`, `a_jie_field.png`,
`cuff_take_after.png`, `cuff_take_a_jie.png`.

Found on the way, and fixed:
- the character's own clothes showed skin through after an outfit was taken off (`applyHiddenSkin` now reads the part's own list);
- **an outfit's face is painted in the head layout of the current web build.** A character whose public folder was written
  by an older web build has another layout, and the paint landed beside the features (托尼's first test). The optimiser
  now compares the two layouts and stops with the command to run. The six get the current layout with the rollout;
  until then an outfit that needs a face file (make-up, other hair, a shape) can only be built for 薇薇安 and 阿杰.

Half done or not done (nothing of it is in the way):
- **阿杰's sleeve has the same ragged edge** (`cuff_take_a_jie.png`); the fix is in the build and arrives with his next
  build. The other six get it with the rollout.
- `cull_inside` ran without error but had nothing to delete in the test (trouser hems are not inside the shoes): unproven on a real pair.
- Bones a piece brings that the body lacks (tails) are grafted by the loader: written, **never run** (no piece with its own bones yet).
- Leather and satin were tuned later: see "Outfit support, part 2".
- The Viking beard draws on the wearer's right side only in `a_jie_field.png`: not looked into (asset, cut-out or winding).
- `pipeline/assets/makeup.json` layers are untuned; `strongman` with `stubble` paints a grey block round the mouth.
- `look.nails` per outfit, `ship: "key"` shape keys, `skin_overlay` (withdrawn): not built.
- `wang_jie.socialite` must be built again after 王姐's rollout build (body, face and hair change).
- The scripted pieces came out with other numbers than the outfit line's own trial (7224 triangles and one failing pose
  check, `qipao_knots` in `phone@2`, against 9174 and none): their recipe or pose process, theirs to judge.

For the stage owner: `wear` at the table needs `Puppet.remeasure()` and the surfaces measured again, or the character
loaded dressed (`Character.load(url, {outfit})`, which needs a cast syntax in `demo.ts` / `Table.ts`).
For the outfit owner: tails are best delivered with their own bones in the piece (`tail_01…` under `pelvis`), the loader
grafts them; `stand_shoes` stays in `try_on.py`; `OUTFIT_PUBLIC=<folder>` makes `build_outfit.sh` write beside a copy of
the character for a trial.

## Rollout to the other six (started 2026-12-21, after the user saw round three and said to roll out)

Brief: 王姐, 小唐, 可可 by 薇薇安's method; 老周, 托尼, 强哥 by 阿杰's; each its own person; plain, muted, tired default;
the decided default clothing and hair colours; shared faults fixed once; hair styles arrive from the hair owner.
Spec backups from before the rollout: `captures/wip/faces/rollout/before/<id>.before_rollout.json`.

Tools added (`captures/wip/faces/rollout/`): `patch_spec.cjs <patches.json>` (deep merge into the specs; `null` deletes,
`"$replace": true` replaces a block), `clay6.sh <tag> [ids]` (clay of several heads, sheets `<tag>_women.jpg`, `<tag>_men.jpg`),
`obj_islands.cjs <asset.obj>` (a garment's parts by vertex count, for `pipeline/assets/garment_parts.json`).
The patches applied, in order, all in that folder: `heads1.cjs`, `heads2.json`, `heads3.json`, `heads4.json`, `paint1.json`, `paint2.json`, `hair1.json`, `paint3.json`, `paint4.json`; `resync.cjs <ids>` carries paint-only changes of a spec into its raw build and runs the web build (no Blender run).

### Head forms: FINAL for all six (hair owner: go)

Structure keys (`macro`, `targets`, `face`, `shape_targets`) are in `pipeline/characters/<id>.json` and judged as clay
(`rollout/clay1_*.jpg` first draft, `clay2_*.jpg`, `clay3_women.jpg` 小唐 above 薇薇安, `clay4_women.jpg` 可可).
The raw builds in `captures/characters/<id>/` carry these heads from the first rollout build on.

| id | the type | what carries it | eye opening / face width at rest |
| --- | --- | --- | --- |
| `wang_jie` | round, soft, full cheeks, short nose, wide calm mouth | `head-round` 0.5, `head-fat-incr`, cheek fullness 2.5 mm, `cheek_smooth` 0.8 (a little of the fold beside the mouth stays), eyes 1.2, elvs 0.25 | 0.16 |
| `xiao_tang` | baby face: round, short below the eyes, large round eyes, small upturned nose, small mouth | `lower` 0.11, eyes 1.26, elvs 0.3, cheek fullness 3 mm, mouth 0.9 | 0.19 |
| `keke` | heart-shaped: wide cheekbones, pointed chin, almond eyes a little tilted, wide full mouth | `cheek-bones-incr` 0.5, `chin-triangle` 0.2, taper 0.22, eye tilt 6, mouth 1.08 | 0.178 |
| `lao_zhou` | broad, square jaw, heavier lower face, wide mouth | `head-square` 0.25, `chin-width-incr` 0.3, `chin-bones-incr`, eyes 1.24, `cheek_smooth` 0.75 | 0.154 |
| `tony` | long and narrow, high cheekbones, sharp chin, straight narrow nose, eyes tilted up | `head-rectangular` 0.35, width 0.88, `chin-jaw-drop-incr`, `nose-greek-incr`, eye tilt 7 | 0.178 |
| `qiang_ge` | big square head, thick neck, full cheeks, broad nose, small kind eyes | `head-square` 0.5, width 1.04, `head` 1.05, `neck-scale-horiz-incr` 0.4, eyes 1.22, corners a little down | 0.141 |

For comparison 薇薇安 0.203, 阿杰 0.169. Tried and taken back: 小唐 with eyes 1.36 and elvs 0.5 (0.225: bug eyes, rings
under the lamp, and with `features` 1.14 the temples stood out from the skull like a light bulb); 可可 with eye tilt 14
and a long pointed chin (a second 薇薇安).

### Rollout log: all six built, painted, with generated hair, checked (2026-12-21)

**State: done for all six; nothing half applied.** The two pilots were not reshaped or repainted; both were built again
with their specs unchanged (薇薇安 for the cuff earlier, 阿杰 for the cuff now: geometry identical to before by hash,
`rollout/cmp_body.mjs`; his textures differ because the hair owner's `a_jie` style changed the same day).

Paint (the specs' `look`, `rest_face`, `tints`, `dyes`; patches `rollout/paint1.json` .. `paint4.json`, `hair1.json`):
- Women by 薇薇安's look (even light skin, `form` 0.25, no `dark_circles`, `under_eye` tint, thin soft painted brows,
  lash strip with flick, larger lighter iris, dusty lips); men by 阿杰's (`form` 0.3, `under_eye` 0.5 to 0.7, painted
  brows at full strength and thicker: 老周 0.32, 托尼 0.25, 强哥 0.38; `stubble`; `age_lines` 0.4 / 0.1 / 0.35).
  王姐 `age_lines` 0.25. Iris: 王姐 brown-grey, 小唐 warm brown, 可可 grey, 老周 dark brown, 托尼 grey, 强哥 warm brown.
- Resting faces toned down to tired and plain: the smiles of the third pass are gone (at most 0.06 to 0.14 on one corner),
  lids rest at 0.16 to 0.2, 可可 at 0.34.
- Default clothing and hair colours as decided: 王姐 taupe jumper `#857b79`, dark trousers, thin red glasses `#a03038`;
  小唐 off-white T-shirt `#e8e5df`, duller jeans; 可可 slate jumper `#34393f`, grey metal frames, hair dark with a faded
  dusty tip (the style's); 老周 the tie alone dyed `#4d242b` (pinstripes kept); 托尼 jacket `#2b2f3a`, trousers
  `#23262e`, bow tie `#15161a`, shirt left white (capped by the shader). The tie is **not loosened** (no geometry for it).
- New for this: **`dyes.<slot>.parts` without `flat`** keeps the texture and recolours it inside each named part
  (`dyePartsTextured` in the optimiser; the build marks unnamed parts -1 in `_DYE`). Parts of
  `toigo_suit_with_dinner_jacket` added to `pipeline/assets/garment_parts.json` (read from the asset's OBJ).

Hair: all six styles of the hair owner are wired in (`"hair_style": "<id>"`), grown in the build (0.9 to 5.7 k
triangles). 强哥: the style itself keeps nothing above the band and the generator treats what reaches the top of the
head as a hat; no rule of mine was needed. A later change of a style needs that character built again
(`bash captures/wip/faces/build.sh <id>`). For the hair owner: in profile the hair in front of the ear is a hard dark
block on all six (`rollout/profiles.jpg`), 小唐's fringe is a row of dark spikes from the front.

Shared faults:
- **Brows thinning in brow-down faces: fixed** (`rigidBrow` in the optimiser, on by default with painted brows,
  `look.brow_rigid: 0` turns it off): across its thickness the painted band takes one move per place along the brow in
  19 shape keys; `rollout/presets_six.jpg` (accuse, focus).
- **Joy showing teeth only at the corners: fixed in the preset** (`faces.ts`: upper lip 0.9, jaw 0.26): a row of
  upper teeth on all eight. The inside of the mouth under the teeth is lit pink, not dark.
- **Ring under the eyes under the hard pool: tried once, dropped.** `face.under_eye` 3 mm in place of 1.5 mm lightens
  the ring but leaves a ridge like a bag in the three-quarter lamp view (`rollout/under_eye_ab.jpg`).
- Cuffs: every character is now built with the open cuff (`cuff_take_a_jie.png` was the before of 阿杰).

Checks (all run on the final builds): typecheck filter prints nothing; `vite build` builds; optimiser `node --check`;
build script parses; `stage_errors.mjs` on `lao_zhou,vivian,a_jie,wang_jie` and `xiao_tang,tony,qiang_ge,keke`: frames
ok, no errors (meshes 8,8,9,10 and 9,8,9,10); `stage_clip.mjs` both quartets exit 0 (0 contacts over the limit);
`stage_acts.mjs` both quartets exit 0, every act "deepest 0 mm" (`rollout/acts_head.jpg`: wipe_brow and sip_drink);
neck seams 59 of 59 identical on all eight, tone across the seam worst 4 to 7 of 255.
Sizes (bytes the character itself downloads): 老周 1,263,595; 薇薇安 1,373,208 (with glam); 阿杰 1,243,273;
王姐 1,289,170; 小唐 1,143,004; 托尼 1,258,972; 强哥 1,162,262; 可可 1,365,142; **9.63 MB for the eight**.
`wang_jie/outfits/socialite` was built again on the new 王姐 (389 KB, 0 failing pose checks).

Pictures (`captures/wip/faces/rollout/`): `eight_long.jpg` (all eight, long lens: soft front, three-quarter, table
lamp), `eight_vs_refs.jpg` (the same beside the reference sheet), `table_first_person.jpg` (both quartets, two seatings
each, baked light), `presets_six.jpg`, `profiles.jpg`, `clay1_*.jpg` .. `clay4_women.jpg`, `paint1.jpg` (first paint,
old hair), `acts_head.jpg`, `under_eye_ab.jpg`, `pilots_now.jpg`.

Own judgement against the references, per face:
- 小唐: closest. Round baby face, large clear eyes, small nose; would stand beside the softer references.
- 可可: a clear type (heart shape, almond eyes, full mouth); stands beside them in three-quarter, plainer from the front.
- 王姐: reads as a pleasant plump woman in her fifties with good skin; the references have no one of her age, in style she fits the cast.
- 托尼: clean long face, the nearest of the men to the male references; the lips are pale and thin.
- 老周: handsome enough and clearly older than 阿杰, but soft: jaw and brow ridge are weaker than the male references'.
- 强哥: big, solid, kind; a character face more than a pretty one, which is his part.
- All six share the pilots' limits: noses little more than a tip from the front, small pale lips beside the references'.

Not done: 薇薇安's nose tip and lips (pilots left as they are); 老周's tie loosened; glasses on 可可 keep the dotted
lower lens edge of the asset.

## Polish pass on all eight (2026-12-21, after the rollout was accepted as the base)

Brief: every face had a small pale mouth and almost no nose from the front, the women did not read as women without
their hair. Mostly shared numbers; the default stays plain (form and natural colour, no make-up).

Shared (optimiser, `DEFAULT_LOOK`):
- `look.nose` (0..1, default 0): the nose read from the front, from the head's own form: more shade where it truly turns
  away (under the tip, the wings, down the sides; warm tone), light where it faces the lamp, a fine light down the bridge
  and a clearer one on the tip (the tip is at u 890.5 of the 1024 layout on every head). Not contour make-up.
- `look.warmth` (0..1, default 0): a faint warm tint on cheeks, the end of the nose and the ears (the ears are found as
  what stands furthest out to the side: `formPaint` now also returns `ear`), and a soft light on top of the cheekbone.
- `look.lining` (default 0.3; 1 = as before): the head's small UV islands (mouth cavity, throat, the two eye sockets) are
  painted dark and red, **graded from the island's own edge** (`islandDepth`), so the rim that joins the lips stays skin.
  The mouth cavity no longer glows pink behind the teeth.
- the upper lip is painted less dark against the lower (`0.08 + 0.05 * formed`, was `0.12 + 0.08`).
- loader (`Character.ts`): the tongue's colour is (0.4, 0.28, 0.28) and it takes little of the room's reflection.

Per character (specs; the state before is in `captures/wip/faces/rollout/before_polish/`; patches `polish1.json` ..
`polish3.json` beside it):
- women: lip displacement as a dict (`face.lips {lower 2.6..2.8 mm, upper 1.5..1.6, bow 1.0..1.2, border 0.5}`),
  `mouth-upperlip/lowerlip-volume-incr` 0.1..0.2 / 0.2..0.25, `face.mouth` a little wider; lips `#9c4f58` (薇薇安),
  `#96504f` (王姐), `#b25e68` (小唐), `#8f4a56` (可可) at 0.9..0.92; `nose` 0.55..0.6, `warmth` 0.6..0.7,
  `nose-scale-depth-incr` 0.2..0.3. 王姐, 小唐, 可可: brows lighter (`#6a5a54`, `#6e5a4e`, `#62525a`), `brow_paint`
  0.7, `brow_shape.thick` 0.15..0.16; lashes 9 / 12 / 13 mm (王姐's least, with `lash_strength` 0.7).
- men: `face.lips` 0.7..0.75, lips `#8e5a52` (阿杰), `#8a5248` (老周), `#8c5650` (托尼), `#7e4c40` (强哥) at 0.6..0.66;
  `nose` 0.7, `warmth` 0.5, `nose-scale-depth-incr` 0.15..0.25.
- 老周: age 0.67, `head-square` 0.4, `chin-width-incr` 0.45, `chin-bones-incr` 0.6, `chin-prominent-incr` 0.7,
  `eyebrows-trans-forward` 0.6 (the brow ridge), `mouth-laugh-lines-out` 0.4, `cheek_smooth` 0.55, `age_lines` 0.45;
  tie `#3d2026`.

Tried and taken back: taller lips through `mouth-*lip-height-incr` 0.45 / 0.6, `mouth-cupidsbow-incr` and an upper
displacement of 1.8 mm made the open mouth read as a tongue and hid the upper teeth in `joy`. Heights are now a little
below the rollout's, the cupid's bow comes from the displacement's `bow` alone.

**`resync.cjs` had a fault and is fixed**: it replaced the raw manifest's `look` and `tints` with the spec's and so
dropped what the build adds for generated hair (`tints.hair`, which the hair's own colours are multiplied by,
`look.scalp`, and the style's `look`). The hair then came out near black and flat. It now keeps the three and stops if a
manifest has already lost them (build that character again). All eight were built again after the fix.

### Hair picked up, and the cap (folded into the same builds)

The hair owner reworked all eight styles during the pass (`pipeline/hair/styles/<id>.json`, generator and atlas; their
note is `docs/redesign/handoff/hair.md`). **All eight official folders were built after their last change** (styles
12:45:58, generator 12:41:17; raw builds 13:00 to 13:02), so they show the new hair. In the specs `hair_knot` (王姐) and
`hair_fringe` (可可, 托尼) are removed: they do not apply to generated hair. The pilots' old hair keys
(`hair_trim`, `hair_mirror`, `hair_fringe` on 阿杰) are still in their specs and are ignored by the generator.

强哥's cap: the generator grows no hair above the band, so the cap's back opening showed bare scalp. Done:
- `scalp_fill` also takes `{"amount": 0..1, "whole": true}`: the whole scalp takes the hair's colour, behind the ears
  from 2 cm under the eye line (where the hair under the band takes over). 强哥's spec has it; his old
  `look.scalp_strength: 0` (from the asset-hair time) is removed.
- `bake_vertex_mask` bleeds two texels over the edges of what it draws: the UV seam down the back of the head no longer
  shows as a line of bare skin. This applies to every vertex mask of every character.
- Seen in `captures/wip/faces/rollout/polish_cap.jpg` (from straight behind): the opening is dark. The painted scalp is a
  little warmer than the hair under the band, and a faint seam line is left.

### Checks on the final builds (all run after the last build, all pass)

Typecheck filter prints nothing; `vite build` builds; build script parses; optimiser `node --check`; both casts load
(`stage_errors.mjs`: frames ok, meshes 8,8,9,10 and 9,8,9,10, errors none); neck seam 59 of 59 identical on all eight
(worst gap 0.0000 mm), tone across it worst 5..7 of 255. Not run again after the last build: `stage_clip.mjs`,
`stage_acts.mjs` (the rig and the shape keys did not change in this pass; lips and nose depth did).

Sizes (bytes the character itself downloads): 老周 1,257,555; 薇薇安 1,386,452 (with glam); 阿杰 1,241,953;
王姐 1,281,470; 小唐 1,142,072; 托尼 1,269,060; 强哥 1,161,155; 可可 1,365,146; **10.10 MB for the eight**.
Outfit folders: `wang_jie/outfits/socialite` 398 KB, `qiang_ge/outfits/cos` 244 KB (both built after the last
character builds, 0 failing pose checks each).

Pictures (`captures/wip/faces/rollout/`): `polish_eight.jpg` (final: soft front, three-quarter, table lamp),
`polish_eight_vs_refs.jpg` (the same above the reference sheet), `polish_table.jpg` (final: both quartets, two
seatings each), `polish_mouths.jpg` (final lips: 小唐 accuse and joy, 薇薇安 and 可可 joy), `polish_cap.jpg`,
`polish_backs.jpg`, `polish2_close_w.jpg`, `polish2_close_m.jpg` (close, second round's paint, before the lips were
taken back a little), `polish_presets.jpg` (first round's lips: superseded).

The verdicts of this pass are replaced by those under "Shape pass" below.

Tools added: `captures/wip/faces/rollout/layout_probe.mjs` (where nose, wings, ears lie in the layout),
`island_probe.mjs` (the head's UV islands and where each lies on the head), `scalp_probe.mjs` (the scalp mask down the
back of the head), `crop_cells.cjs` (cells out of preset rows); view `behind` in `captures/wip/faces/labshot.mjs`.

## Shape pass on all eight (2026-12-21, after the takeover)

Before-models, specs and scripts: `captures/wip/faces/shape/before_models/` (not `studio.ts`). Spec patches in order:
`captures/wip/faces/shape/s2.json` .. `s12.json` (`python captures/wip/faces/shape/spec.py <patch>` merges one in).

**Neck.** The dark block was not `_AO`: `look.lining` painted every small UV island of the head dark, and the front of the
neck is one (u 365..415, y 90..200). It is now recognised by meeting the Body mesh (`outside`) and left as skin. `_AO` on
the neck is spread and softened too, and skin occlusion keeps its hue (`SKIN_SHADE`, `lightLeft`; also in `wear`).

**Mesh, new `face` keys** (docstring of `face_warp`): `relief` {bridge, straight, sides, inner, socket, brow},
`eye_corners`, `corners` {up, close, tick}. Always on: `settle_gaze` (the eyeballs turned so the iris sits in the opening;
`eyesTurned` in the manifest) and `seat_eyewear` (glasses moved forward clear of the nose). Spec key
`thicken: {slot: {by, under}}` makes thin wires of a part stouter.

**Paint.** `look.relief` (soft half-tone between brow, inner eye and bridge), `look.lip_upper`, flesh at the inner eye
corner, lighter lip line towards the corners. Lash fringe: forward first, then up in front of the lid's fold; root points
that found no front edge are left out (they were the dark specks at 小唐's outer corners); default `lash` `#0d0a09`.

**Client.** `lidsForGaze` (`faces.ts`): the upper lid follows the iris about four fifths of the way; `studio.ts` uses the
same rule. `joy`: the row of upper teeth comes from `mouthShrugUpper` 0.9 with less smile and jaw, one preset for all
eight, so no per-character scale. `despair` closes the eyes less. Hair floor near neutral (0.95, 0.95, 1.0). Eyewear
textures of 64 px or less are not mipmapped: that, not the wire alone, broke 可可's rim into dots.

Tools (`captures/wip/faces/shape/`): `zoom.mjs` (close-ups at mouth, eyes, neck, nose, face), `gaze.mjs` (eight gaze
directions), `sets.mjs` (any sets of raw keys side by side), `game.mjs` (n frames of the running table), `spec.py`.

Checks on the final files: typecheck filter prints nothing; `vite build` passes; both casts load without errors;
`stage_clip.mjs --cast` exits 0 for both; neck seam 59 of 59 identical on all eight. `stage_acts.mjs --cast` exits 1 on
both (see State). **Both stage scripts need `--cast`: a bare list is ignored and the default cast is tested.**
Sizes: 9.30 MB for the eight without outfits (was 10.10; part of the drop is the new hair).

Pictures (`captures/wip/faces/part1/`): `before_after_front.jpg` (rows: before, after, before, after, references),
`before_after_side.jpg`, `before_after_table.jpg`, `game_a.png`, `game_b.png`. Expressions and blinks:
`captures/wip/faces/shape/expr_all.jpg`.

### Verdict per face (own judgement, against the reference sheet)

| face | what works | what is still not good enough |
| --- | --- | --- |
| 薇薇安 | cold and awake, bridge and sockets there, eyes less slanted (`eye_tilt` 7) | the lash band and the painted lid line show as two lines at the outer corner in close-up |
| 阿杰 | nose has a root, eyes clear behind the frames | the upper lip is thin and flat; jaw still soft |
| 小唐 | the most attractive of the eight | irises light amber, a little strong for a plain look; same double lid line |
| 王姐 | warm, clearly older, own shape | skin very even for her age |
| 可可 | whole rim, sharp face | brows weak above the frames; the fringe covers part of one eye |
| 老周 | bridge and brow turn, the heaviest mouth | forehead smooth from the front; laugh lines read as drawn strokes in close-up |
| 托尼 | the best of the men | brows heavy and flat, like a stamp |
| 强哥 | friendly, no longer sulking | the nose is wide and flat from the front |

Shared: from straight in front under soft light the bridge is still faint next to the references, which also carry blush
and gloss that ours leave out by decision. The skin has little fine texture in close-up. When a head is bent over its
cards the lids come close to shut from the viewer's side; it reads as reading, but it is the weakest gaze.

## Corrections after the shape pass (2026-12-21)

1. **Reading**: a head over its cards is bent 28 degrees while the eyes add only 6, so lids at rest hid the iris from whoever
   sits opposite. `lidsForGaze(lookDown, bend)` in `faces.ts` opens the lids with the head's bend (`Character.headBend()`):
   less look-down, less resting droop, `eyeWide` up to 0.75. The lids trail the eyeball (`lidDown`, `lidBend`, rate 9).
2. **Red round the eyes and the nose tip**: came from the socket lining and the warm hue of the occlusion round the eyeball
   (`eyeballs()` and `occlude()` in the optimiser: lighter and without colour there), plus rim and nose paint. In outfits the
   client lays its own occlusion over the skin: a byte 0 in `occlusion.bin` now means "as the character has it".
3. **One lid line** (the painted one fades at the outer end where the lash strip has a flick), 托尼's brows arched and fading
   (`brow_shape.fade`), clear lens triangles dropped (`dropLenses`). **可可's hair over the eye is the style's own flow**
   ("long side" in `pipeline/hair/styles/keke.json`, first guides), not placement: for the hair owner.

## Outfit support, part 2 (2026-12-21)

Read "Outfits, surface classes, white cap, cuffs" above for how an outfit is delivered; that is still true.

| outfit | proves | download |
| --- | --- | --- |
| `xiao_tang.cos` (`p3` pieces, recipe `whale`) | own hair (`cos_xiao_tang`), make-up (`doll` with changes), lens colour, own resting face | 679 KB |
| `lao_zhou.cos` (recipe `biker`) | leather | 490 KB |
| `tony.cos` | the strongman: `shape_keys` with `swell` and `push`, `tailor`, `makeup: strongman`, parts dyed apart | 666 KB |
| `lao_zhou.cave` (recipe `cave_shareholder`) | a `p3` trial turned into an overlay by the converter | 251 KB |
| `wang_jie.socialite` (recipe `oldmoney`) | velvet, fur, pearls | 389 KB |
| `qiang_ge.cos` (recipe `outram`) | `own_view`, the lamp | 239 KB |

- **a. Hair, make-up, lenses**: works through `hair_style`, `makeup`, `look.iris` in the overlay, no code needed. All four `cos_*`
  hair styles are accepted; only `cos_xiao_tang` was built through this path.
- **b. Leather and satin** (`SURFACES` and `grained()` in `Character.ts`): the wet look came from one smooth, tight, white
  highlight. Leather: creases and pores as a slope computed from the rest pose (no texture), rougher where they are too fine
  to see. Satin: rough base, a broad highlight in the cloth's own colour, soft hanging folds. Cost on the stage with four
  outfits, 7 such meshes, 1920x1080: 6.2 ms a frame with, 6.1 without (within the noise). Satin was judged on 托尼's suit and on
  a throw-away satin version of 王姐's dress; her real dress is velvet, as its recipe says.
  An overlay's `surfaces` now wins over the recipe's (before, the recipe's `slot:dress` won silently).
- **c. `own_view`**: box, material and slot rules, and the `_OWN` vertex attribute, are all proven in the web build (the
  attribute on a marked copy; no recipe writes it yet). To choose a box: `piece_probe.mjs <build>/props.glb`.
  `_OWN` from a recipe is the sturdier way. The own view looking down, at rest, was looked at for all but 托尼: nothing blocks it. Not looked at during a play.
  **`outfit_light` is wired**: any worn material of that name is driven by `Character.glow()`, called each frame by `FaceLife`:
  steady dim red; blinking red while the wanted face has `browInnerUp` over 0.3 (nervous, despair); running through the
  colours while both mouth corners smile over 0.5 (joy). Nothing to do for the stage's owner.
- **d. The strongman** (`tony.cos`, second round). Body: stock targets stop far short of a caricature, so a `shape_keys` entry can
  also `swell` a limb about its bone line (neck, upper arm, forearm fading out before the wrist) and `push` skin softly (jaw
  corners, chest, trapezius). `spare` keeps the side of the forearm that lies on the table as it is. The chin may not come
  forward: at 4 mm it met the can in a sip. Suit: `pipeline/tools/tailor.mjs` (overlay key `tailor`) paints a flat-dyed garment
  as cut and sewn cloth in its own UV layout: yarn and twill, seams and stitches along the panels' edges, folds from the
  garment's skeleton (elbow, armpit, crotch, knee, drag lines to the closed buttons) as colour and normal map, and `gaps` where
  the front is pulled open. Against his default: jaw 114 to 149 mm, neck 96 to 139 mm, chest 8 cm further out (pictures: `captures/wip/faces/part3/`).
  Works on any garment whose UV islands are its cut panels. Stubble is a shade broken up by single hairs.
- **可可's long side** (`pipeline/hair/styles/keke.json`): the front guide passed 29 degrees from the middle at eye height, over the
  outer eye; now 46. Both eyes are free from the front and from all three other seats; outline as before.
- **e. 王姐's socialite, seated**: both faults are in the scripted pieces, not in the build. The brown patches are the briefs of the
  tights (`outfit_brief_nude`) coming through the dress; the stripes are the stocking standing higher than the shoe's upper.
- **Worn checks**: `stage_clip` and `stage_acts` exit 0 on both casts above, which cover all six outfits. **The stage measures an arm's
  sleeve once, when the puppet is made**: `scripts/capture/_worn.mjs` therefore loads the characters already dressed (it
  changes one line of `demo.ts` on its way to the browser), refuses unknown outfits and confirms what each seat wears.
  A match must do the same: `Character.load(url, { outfit })`. If outfits are ever changed on a seated player,
  `Puppet.remeasure()` has to measure the arms too (it does shoes and legs only): a T-shirt's arm height under a jacket sleeve
  puts the sleeve 6 mm into the glass.
- A loose cuff can be pressed onto the arm on the side that lies on the table: `"fit": {"top": {"sleeves": true}}` (used by 托尼,
  强哥, 小唐).

### From a trial to the game (for the outfit worker)

```sh
# 1. the overlay, pipeline/characters/outfits/<character>.<name>.json (cave, soc, cos become cave, socialite, cos; a second argument names it otherwise)
node pipeline/tools/outfit_from_trial.mjs p4_xiao_tang_cos
# 2. build, pieces, web build; it prints this line with the right poses file. Two at a time at most, about 40 s each
bash pipeline/tools/build_outfit.sh pipeline/characters/outfits/xiao_tang.cos.json captures/outfits/p4/poses/p4_xiao_tang_cos.json
# 3. look, at the table and close
node captures/wip/faces/outfits/worn.mjs table out.png tony,xiao_tang:cos,lao_zhou,keke
node captures/wip/faces/outfits/lap.mjs lap.jpg xiao_tang:cos
# 4. check, with --only rest,lower,raise,play,slam / phone,sip,point / win,lose,rest side by side
node scripts/capture/stage_clip.mjs --url http://localhost:5175 --cast tony,xiao_tang:cos,lao_zhou,keke --only rest,lower,raise,play,slam
node scripts/capture/stage_acts.mjs --url http://localhost:5175 --cast tony,xiao_tang:cos,lao_zhou,keke --out captures/wip/acts
```

Run for real on `p3_lao_zhou_cave` (official) and on `p4_xiao_tang_cos` (into a copy outside the game: built, 0 failing pose
checks, 579 KB; not looked at). The converter keeps an overlay it replaces as `<file>.before`. To try a build without touching
the game: `OUTFIT_PUBLIC=<a copy of the character's public folder>` before step 2. From a `p3` trial only what is worn is taken
over; its face, body, hair and `rest_face` are older than the character's and stay out. The overlay is the source from then
on: change it there, not in the trial.

Open:
- Piece faults, all listed in `build_needs.md` 16: briefs and shorts through the cloth, stocking at the shoe, two buried collars,
  the caveman's tie, 王姐's fur.
- `xiao_tang.cos`: 1 failing pose check (`p3` skirt, being remade).
- Still open from before: `cull_inside` unproven on a real pair; bones a piece brings never run; the Viking beard draws on one
  side only; `glam`, `glam_red`, `stage` layers untuned; `look.nails` per outfit not built.

**After any new build of a character its outfits must be built again** (`build_outfit.sh`, poses in `captures/outfits/p3/poses/`;
after a paint-only change the web step alone is enough: `node pipeline/tools/optimize_glb.mjs captures/characters/<id>.<name>
client/public/models/v2/<id>`).
**Paint-only changes**: `node captures/wip/faces/rollout/resync.cjs <id>…`. Mesh, hair or masks: `bash captures/wip/faces/build.sh <id>…`.

## Changes to the client for the outfits (by the outfit worker, 2026-12-21)

All small, in `client/src/stage/Character.ts` unless named. After the first two both default casts passed every clip group, the dice and
the acts. After the third 薇薇安, 阿杰, 托尼, 可可 passed all of it again, and 强哥, 王姐, 老周, 小唐 all but the acts, which were not run.

- `client/src/stage/hairShadow.ts` (new): `thinHairShadow(mesh, head)`, called for hair with the `glossy` finish (the long cosplay hair).
  Loose strands in front of the chest throw no shadow, the mass of the hair does.
- Garment materials with an alpha test get `alphaToCoverage`: cards of fur (`outfit_*_card_*`) are cut out as hair is.
- `glow()`: a lamp of several diodes (`outfit_light_0` … `_3`) rests in a dim gradient from cyan to violet, blinks red when its wearer
  sweats and runs through the hues after a win; `outfit_light_halo` is its glow on the cloth and throws no shadow. A single
  `outfit_light` behaves as before. The web build merges materials that differ in nothing but their name, so the diodes differ a hair in
  their base colour (`lamp()` in `props/suits.py`).
- Garment materials whose name ends in `_nap` (the hair of a short fur, laid as thin shells over it) throw no shadow, like the
  halo: they only lie on what does.
- New surface class `sequin` (`SURFACES.sequin`, `sequined()` in the fragment shader; the name is also in `SURFACE_CLASSES` of
  `pipeline/tools/optimize_glb.mjs`): the cloth is divided into round cells of a few millimetres, each a small mirror with a tilt of its
  own, so single sequins flash as the wearer moves. The cells double in size with the distance, so that they do not turn to noise. Only
  materials that ask for the class run the code.
- `lit` in a material's surface (0..1): a little light of its own in its own colours. Pearls (0.13) and cut stones (0.2) keep it, or they
  go grey under the chin, where the lamp above the table does not reach. Written by the kit (`SURFACE` in `pipeline/outfits/props/kit.py`).

After these three (nap, `sequin`, `lit`; 2026-12-21) both default casts passed every clip group, the dice and the acts.

`pipeline/tools/optimize_glb.mjs` (outfit worker, 2026-12-21): one new look key, `cheek_paint` ('#rrggbb', default null): two strokes of
paint on each cheek, mixed in last over the finished skin, with the face's own light and shade on them. Only 可可's caveman outfit sets it.
Without the key no line of it runs: a default character made again with it (阿杰) gives the same files, byte for byte. Both default casts passed every clip group, the dice and the acts afterwards.

## Changes to the build and the optimiser (by the outfit worker, 2026-12-21 and 22)

- `pipeline/blender/build_character.py`, `lap_front(obj)`, for `top` and `outer`, after the other garment fixes: between the legs the
  lower front edge of a jacket was bound to the pelvis while the cloth beside it went forward with the thighs, so a strip hung down
  between the legs. The strip (|x| under 85 mm, 26 cm under the hip to 10 cm over it) takes the weights of the cloth beside it. Of
  a part that goes down to the feet (阿杰's shirt sewn to its trousers, 强哥's overalls) only the front above the crotch; trousers are left alone.
- `pipeline/tools/optimize_glb.mjs`, `packPieces`: the pictures of the scripted pieces (`props`) as webp q78 at up to 1024, alpha
  q55 for fur. The cave sets went from about 1 MB to 630 to 790 KB; garments and bodies are packed as before.
- `pipeline/tools/tailor.mjs`: new keys, nothing changes without them: `cloth` (jersey, denim, poplin, wool; one, or by dye),
  `relief` (draped cloth shades its own picture), `hems`, `thread`, `fade`, `marks` (prints, stains, sewn lines, painted creases).
- `captures/wip/faces/build.sh`: a character whose spec names `props` gets the scripted pieces of its usual clothes
  (`pipeline/outfits/props/usual.py`), on the poses in `captures/outfits/p4/poses/p4_<id>_usual.json`. Build one character at a time then.
  Outfits listed in the manifest survive a rebuild, as before.
- `pipeline/blender/build_character.py`, 2026-12-22: `bare_arms` ({"l": 0.6, "r": 0.5}): sleeves that a recipe pushes up to that share of the
  forearm, whose skin is then not shaded as if covered. And an outfit overlay with its own `garments` takes `tailor`, `surfaces`, `remove` and
  `decimate` (like `fit` and `dyes` before) from the usual clothes only for slots that keep the same garment, never `bare_arms` or `props`.
- `pipeline/tools/tailor.mjs`: further cloths (`flannel`, `twill`, knitted `rib` and `fisherman`), `armpit`, `plain`, `relief` and `thread` by dye,
  `relief_soft` (rounds that even out the painted folds, 0 without it), and `quality`: the webp quality of a garment's two pictures (88 without it), read by `pipeline/tools/optimize_glb.mjs`. A coarse knit's
  normal map weighed more than the body.
- `pipeline/tools/tailor.mjs`, 2026-12-22 (second round): `ribs` ([colour contrast, height] of a knit's ribs, 1 without it; 王姐's jumper has
  [0.5, 0.6] so that it does not flicker), and a `hems` entry with `rib: true` that holds a pair of cuffs counts the ribs round each cuff
  (before: round the middle between the two, which made them as wide as the sleeve). Nothing else changes.
- `pipeline/blender/build_character.py`, 2026-12-22: `shape_keys` take `soften` ([{"at", "size", "rounds"}]): the skin evened out softly round a
  place after `swell` and `push`. Only `tony.cos` has it: under the corner of the widened jaw the skin stepped 7 to 10 mm back and forth over
  the swollen neck, which the light drew as a second chin. The jaw's width and the face stay as they were.
- `node pipeline/outfits/retailor.mjs <who | who.outfit | p4_trial>` paints a built garment again after a change of `tailor` keys alone, without Blender (about 10 s).
- `pipeline/tools/tailor.mjs`, 2026-12-22 (third round): `bleed` (texels past a panel's edge that still take its cloth; 2 without it, as
  before). Texels no face covers come out mid-grey; where the library leaves a narrow opening between two panels (on `toigo_male_suit_3`
  under the left lapel, about 8 texels wide) that grey showed as a light slit once the picture was shrunk for distance. Only `tony.cos`
  has it (6). Nothing else changes.
- `pipeline/blender/build_character.py`, `open_cuffs`, 2026-12-22 (about 11:00): skin bound in part to the hand or the fingers is no longer kept hidden
  under a sleeve, tight cuff or not (before: hidden wherever the cloth lay within 4 mm). The sleeve follows the forearm alone (`sleeves_to_forearm`),
  so that skin turns out of the cuff with the hand, and hidden it was a hole at the wrist: a white zigzag above the cuff in the player's own hand
  holding the phone (薇薇安's suit). Forearm skin keeps the 4 mm rule. It changes the hidden skin of 薇薇安, 可可 and 老周 (usual clothes), `lao_zhou.cos`,
  `tony.cos` and `qiang_ge.cos`, nothing else (counted on all 18 builds with sleeves). The outfit worker's `pipeline/outfits/props/fit.py` has the
  same rule as `open_cuffs(manifest, w, slot, sleeve)` for the usual clothes whose top is draped again (`usual.py`: 薇薇安, 可可, 王姐), whose hidden
  skin `hide_under` makes anew. Both default casts through `stage_clip` afterwards: see `docs/redesign/handoff/outfits.md`, section "The player's own wrists".
- `pipeline/blender/build_character.py`, `press_sleeves`, 2026-12-22 (about 13:30): two opt-in keys under `fit.top.sleeves`, both left out by
  default, so every build that does not name them is as before: `turn` [from, to] (default [0.55, 0.85], the range of the dot with the table
  side over which the press comes in) and `even` (default 0: the share of the press given to every side of the sleeve near the hem, from 70 %
  of the forearm on). The smoothing of the press share moved two lines up, the same for the default. Only `tony.cos` names them (`turn`
  [0.0, 0.85], `even` 0.75): his strongman sleeve stood 31 mm off the wrist on one side and 2 mm on the pressed side, and the hem folded into a
  pointed corner in the player's own view. `qiang_ge.cos` (the only other set with `fit.top.sleeves`) is unchanged. Both default casts through
  `stage_clip` afterwards: see `docs/redesign/handoff/outfits.md`, section "Follow-up: 老周's neck from seat 2, 托尼's hem".

## Painted faces (pilot, 2026-12-22)

Rules from the user that decide here: no pores, no wrinkles, no detail map, no photo skin; clean skin whose life comes from
paint, form and gloss. Eyes stay large. The nose stays small and narrow, but has a tip, wings and nostrils.

**Everything happens in the web step** (`pipeline/tools/optimize_glb.mjs`, about 10 s a character), on the raw build as it is; no
Blender run is needed, except for new hair. Two look keys switch it on. Without them the output is byte for byte the old one
(checked on xiao_tang, lao_zhou, a_jie, xiao_tang.cos, lao_zhou.socialite).

- `look.sculpt`: strokes on the head's mesh (`pipeline/tools/face_form.mjs`): `{at, off, r, core, move | swell | ball | relax, by}`, sizes in
  mm of a nose 25 mm wide, `at` one of tip, root, ridge, base, wing, nostril, bow, lip, line, corner, fold, chin, smile, cheek,
  hollow, jaw. Skin within 4 mm of the neck's seam does not move. The same for every outfit (`LOOK_PINNED`).
- `look.paint`: the face paint (`pipeline/tools/face_paint.mjs`, `PAINT` holds every key and its default). Colours and strengths of
  lips, gloss, blush, lids still come from the old keys, so an outfit's make-up works unchanged. `contour`, `highlight`, `nose`,
  `relief`, `lip_form`, `lip_gradient` stay 0 beside it. It also brings: single lashes above and below (`lash_rise`,
  `paint.lower_lashes`), a new iris and white, lashes that lie down on a shut eye, lids that close without a gap (`shutLids`),
  scalp paint that thins at the hairline (`paint.thin_edge`), and `painted: 1` in the manifest.
- `look.brow_shape.soft`: 0 single hairs .. 1 a fuller, powdered brow with a head that thins out.
- Gloss: `_GLOSS` per head vertex, read in `softSkin` (`Character.ts`), roughness 0.6 down to 0.3. No texture read. A head without
  it looks as before.
- Skin in shade is less red under a painted face (`SKIN_SHADE_PAINTED` in the optimiser and in `Character.ts`, and the emissive colour).
- Hair: lock key `grow` in `pipeline/hair/flow.py` (share of the length over which a lock widens from its root; 0.3 as before).
  老周's new style is `captures/wip/faces/dec22/lao_zhou_hair.json`: flatter front, pointed roots at uneven depth, 64 fine edge hairs.

Commands (repo root, folder `captures/wip/faces/dec22/`):

```sh
node captures/wip/faces/dec22/trial.mjs xiao_tang [--fresh]     # <id>.look.json over the official raw build -> trial_face_<id>; --fresh copies the raw build again
node captures/wip/faces/dec22/outfit.mjs lao_zhou cos socialite cave   # the sets on the trial's face
sh captures/wip/faces/dec22/hair.sh lao_zhou                   # Blender, 5 s: <id>_hair.json -> hair_<id>/
node captures/wip/faces/dec22/rig.mjs out.jpg trial_face_xiao_tang[:cos] near,across,bent,side,eyes,benteyes,blinkeyes,nosef,mouth,hairline,smile,speak,joy [--clay] [--cell n] [--cols n]
node captures/wip/faces/dec22/cost.mjs                          # frame time, official two against trial two
```

The scripts as they were before the merge: `captures/wip/faces/dec22/shared_before/`.

Roll-out, when it is allowed: put `look`, `restFace` and the hair of the two into their specs (the outfit worker writes to the same
files: agree first), then give the other six their own `sculpt` and `paint`. 托尼's and 阿杰's hairline and 老周's own cosplay hair
(`lao_zhou.cos` brings the old helmet) need the treatment of 老周's hair.

Checks on the pilot as it stands (2026-12-22, 03:04), all passed: type check of `client/src/stage`, `vite build` (into a scratch
folder), page errors, `stage_clip` and `stage_acts` with `trial_face_lao_zhou,vivian,a_jie,wang_jie` and
`tony,qiang_ge,keke,trial_face_xiao_tang`, neck seam, the stretched neck through the real item (`stage_items.mjs --item fruit`; the
older `_neck.mjs` no longer draws the neck out). Frame time 4.69 ms before, 4.78 ms after (medians of nine, the runs scatter by 1 ms).
Folder size: 小唐 1340 -> 1348 KB, 老周 1232 -> 1300 KB (his hair: 6,726 -> 11,648 triangles, budget 12,000).
Not done: a picture comparison of the other six with the changed shader (their files have no `_gloss`, so it should not touch them).

Pictures: `sheet_pilot.jpg` (references, before, after), `sheet_expressions.jpg`, `sheet_outfits.jpg` (left official, right pilot), `neck.jpg`.

### Round two (2026-12-22, from 03:05): fixes, then the other six in trial folders

**The tools are merged (2026-12-22, 04:45): `pipeline/tools/{optimize_glb,face_form,face_paint,face_teeth}.mjs`.** Without the key
`look.paint` their output is the same to the byte as before (39 files, `sh bytecheck.sh old_tools pipeline/tools`). `trial.mjs` and `outfit.mjs` use them.
`captures/wip/faces/dec22/tools/` is an old private copy: do not edit it.

New in them this round, all only with `look.paint`:
- Teeth (`face_teeth.mjs`): one clean upper row that follows the upper lip, a low shaded lower row. Optional keys in `look.teeth`.
- Hairline: `paint.thin_edge` paints a soft ragged shadow and single hairs in many directions. Lock keys `slant` and `ragged` in
  `pipeline/hair/flow.py`: roots that lean in tufts, thin places in the edge.
- Brows with `soft`: thinner, a head that fades, a clean lower edge. `paint.lower_count`, `lower_from`, `lower_long` for the lower lashes.
- No lashes in the inner corner of the upper lid (`LASH_BEGIN` in `face_paint.mjs`): from the side they hung there as a hook.

- The scalp colour ends at the hair's own line (`endScalpAtLine`): the mask holds all skin with hair within 25 mm, so swept-up hair had a brown band
  in front of its roots. Style key `hairline.paint_up` (`pipeline/hair/hairgen.py`): the painted line that many texels higher at the front (`soc_a_jie` 11).
- An outfit's own `contour` and `highlight` count 0.4 and 0.5 on a painted face (it has its own shade there; `tony.cos` had orange bars beside the nose).
- `paint.thin_edge` belongs at 1 (托尼, 阿杰): below that a constant veil stays a centimetre past the hairline (老周 has 0.75).

State (2026-12-22, 04:30): **all eight faces done in trial folders `trial_face_<id>`, all 24 sets built on them, nothing official.**
Looks `<id>.look.json`, hair `<id>_hair.json` (托尼 10,536 triangles, after cf_05: parted, swept to both temples, strands on the forehead;
薇薇安 8,750 sleek with an exact centre parting; 可可 8,344 loose side parting; 王姐 10,141 pinned back; 阿杰 8,234; 老周; `soc_a_jie` 7,861).
Hair that is swept back needs its hairline raised onto the slope of the skull (`hairline.raise` 4 to 6) and roots flat on the skin (6.5 mm at
38 degrees over): on the upright forehead any thickness stands out as a visor. `paint.edge_reach` 5: painted hairs stay close to the edge.
托尼 has no raise (his forehead must be low) and hides the edge under the sweep. 老周 keeps `thin_edge` 0.75.

**Eyes that look down** (`client/src/stage`, live): `Puppet.ts` measures the sight from the eyes, the head takes 0.75 of the way down, the
eyeballs are limited softly (`EYE_TURN` down 0.21, up 0.26, side 0.45 rad); `lookDown` is the sine of the eyeballs' real angle. `faces.ts`
`lidsForGaze`: the upper lid follows (`down * 2.4` on eyeLookDown, `down * 0.38` on the blink key), a bent head gives back 0.22 of the droop and
never opens the lids wide. **Joy** (`faces.ts`): corners wide and up, no upper-lip shrug (it made the lip a dark trumpet), cheeks and lower lids up.

Commands: `sh pair.sh <tag> <views> <cols> <id> <id> [hair]`; `sh hair.sh a_jie.socialite` (a set's own style, `outfit.mjs` takes it from
`hair_<id>.<set>/`); `sh checks.sh` rebuilds the trials and runs every check (results in `checks/`); `sh bytecheck.sh old_tools pipeline/tools`.
Pictures: `sheet_pairs.jpg` (four people: reference, before, after), `x_vk.jpg`, `x_ta.jpg` (ten expressions each), `lo.jpg`, `lo2.jpg`, `lo3.jpg` (sets), `gz1.jpg`, `gz2.jpg`
(eyes at work, all eight, `gazerig.mjs`), `e1.jpg`, `e2.jpg` (expressions, `facesets.mjs` + `exprig.mjs`), `sets/` (every set on every new face).

Final pictures of this round (all in `captures/wip/faces/dec22/`): `final_table1.jpg`, `final_table2.jpg` (usual clothes), `final_table3.jpg` (dressed),
`final_faces1.jpg`, `final_faces2.jpg` (joy, accuse, despair, blink), `final_eyes1.jpg`, `final_eyes2.jpg` (reading, both sides), `final_fruit.jpg` (neck),
`sets/a.jpg`, `sets/b.jpg` (all 24 sets). Tools: `tables.mjs`, `facesets.mjs` + `exprig.mjs`, `gazerig.mjs`.

Checks on this state (2026-12-22, 05:00 to 05:10), all passed: byte check of `pipeline/tools` without the new keys (39 files), types, `vite build` (scratch
folder), page errors, `stage_clip` (three groups) and `stage_acts` for `lao_zhou,vivian,a_jie,wang_jie` and `tony,qiang_ge,keke,xiao_tang` as `trial_face_*`,
neck seam 59 of 59 on all eight. Dressed (王姐 socialite, 强哥 cave, 可可 cos, 托尼 socialite): `stage_clip` passed; the other 20 sets were not run on the new heads.
Frame time, official against new: 6.27 / 6.27 ms and 6.17 / 6.04 ms. Default looks 1 to 67 KB smaller than official.
Known before the roll-out (now mended, see below): 薇薇安's crease at the corners of the mouth in joy, her banded fringe, 王姐's bristles, the warm
bar on `tony.cos`'s jaw. Still known: 可可's frame covers part of her eyes at full gaze down; 强哥's cap covers his eyes from across when he reads.

### Roll-out (2026-12-22, 05:15 to 06:20): official

**The three fixes, before it** (pictures `n1.jpg` to `n4b.jpg`, `n3.jpg` the last state of all three):
- 薇薇安's laugh: new `evenCorners` in `face_form.mjs`, look key `even_laugh {reach 36, rounds 30, by 0.6}`: round each corner of the mouth the
  smile keys' movement (`mouthSmile`, `mouthDimple`, `mouthStretch`, `mouthUpperUp`, `cheekSquint`, `noseSneer`) is evened out vertex to vertex,
  lips spared, normals of those keys made again. The cheek rises as one form; no cut from the corner across the cheek.
- 薇薇安's front: hair falls from the parting to both temples (guides at 13/22, 27/7, 39/-11 degrees), a flat upside-down V of forehead free,
  hairline raised 8, the parting starts 35 degrees over (fine roots, no notch). 8,738 triangles.
- 王姐's hairline: main tiers `slant` .045 to .09, `ragged` .07/.08, roots .03, two fine tiers of 44 hairs; `paint_up` -1, `edge_reach` 6. 10,077 triangles.
- `tony.cos`: look key `paint_over` (any look key: strokes of `look.paint` replaced for one outfit), `{jaw: 0.3}`: the strongman's wide jaw put the
  jaw stroke on the face as a warm bar. It is in `pipeline/characters/outfits/tony.cos.json` (`look`).
- Without the new keys the web step is the same to the byte as before (39 files).

**Who built what last** (the outfit worker held its builds from 05:13 until my "done"):
- Specs: `look` and `rest_face` of all eight in `pipeline/characters/<id>.json` (from `captures/wip/faces/dec22/<id>.look.json`; nothing else in the
  specs changed); styles `pipeline/hair/styles/{vivian,keke,tony,a_jie,wang_jie,lao_zhou,soc_a_jie}.json` (from `<id>_hair.json`); 小唐 and 强哥 keep theirs.
- The eight characters: built by me from the specs (Blender + web step, `captures/wip/faces/build.sh <id>`, one at a time, 05:25 to 05:40), so they wear the
  newest usual clothes the specs name. Compared with the tested trials: look, resting face, masks the same; garment files differ by a few bytes
  (小唐's lower garment and 强哥's top by 3 to 4 KB: the outfit worker's last versions).
- The 24 sets: the outfit worker's raw builds, NOT through Blender again. `captures/wip/faces/dec22/rollout_sets.mjs` writes into each
  `captures/characters/<id>.<set>/manifest.json` what a build on the new spec would give (the character's new look and resting face under the
  set's own keys; own = what differed from the old character in the backup), puts the character's new hair in where the set wears the character's
  style (a set's own dye or finish stays), `soc_a_jie` grown again (`hair_a_jie.socialite/`), then the web step beside the character (05:41).
  The set's own styles (`cos_*`, `soc_vivian`, `soc_keke`) are unchanged. No key in `pipeline/outfits/make_p4_specs.mjs` changed.

**Checks on the official folders (all run after the last build, all pass):** byte check (39 files); types 0 lines; `vite build` exit 0 (scratch folder);
neck seam 59 of 59 on all eight; page errors none for both casts and for all 24 sets in six dressed casts (`errors_worn.mjs`); `stage_clip` three groups
and `stage_acts` exit 0 for `lao_zhou,vivian,a_jie,wang_jie` and `tony,qiang_ge,keke,xiao_tang`; `stage_clip` three groups exit 0 for all 24 sets
(cos, socialite, cave; four people each); the fruit's neck on both casts clean (`fruit_off.jpg`); pieces on the new hair seen close (`pc.jpg`,
`pc2.jpg`: 阿杰's headset, the bones of 薇薇安, 王姐 and 可可 in the cave sets sit in the hair). Script: `sh captures/wip/faces/dec22/checks_official.sh
base|chainA|chainB` (logs `checks_off/`). Frame time, old against new (medians of nine, interleaved, `cost_off.mjs`, with the old
folders served as `old_face_<id>`): 5.73 / 5.79 ms and 5.86 / 5.55 ms. Folder sizes, default look (KB, before -> after): 小唐 1360 -> 1296, 老周 1252 -> 1248,
薇薇安 1256 -> 1212, 可可 1384 -> 1328, 托尼 1296 -> 1396 (his hair 4,760 -> 10,536 triangles), 阿杰 1260 -> 1208, 王姐 1416 -> 1392, 强哥 1332 -> 1288;
with all sets every folder is smaller than before.

Portraits (pictures of the people that are stored, not drawn): the eight staff photos `client/src/menu/photos/<id>.webp` (locker room's row,
contacts and ranking through `photoOf` in `client/src/menu/career.ts`), made again with their own script in the same frame and light
(`MENU_URL=http://localhost:5175 node captures/wip/menu/photos.mjs`; strip `captures/wip/menu/photos.jpg`; old ones in `dec22/photos_before/`,
`photos_compare.jpg`), and the same photos inside `captures/review/lines.html` (swapped in place by `dec22/lines_photos.py`, nothing recorded again).
Drawn live, nothing to do: the locker room's person, the stage, the studio. Not the eight: `client/public/textures/portraits/` and `textures/faces/`
belong to the old look (`?old`). Review pages in `captures/review/index.html` show older pictures as a record; they were not remade.
When a face, hair or usual clothes change again: the photos script, then `lines_photos.py`.
Before and after for the user: `captures/review/faces_eight.jpg` (`faces_eight.mjs`: the backup served as `old_face_<id>` for the shot, removed after).
Others' work after the roll-out: the outfit worker builds vivian's usual clothes, `xiao_tang.socialite`, `tony.cos`, `a_jie.cave` again (keeping `paint_over`).

Way back: `.tools/backup/faces_dec22/` (git-ignored by `.tools/`), see its `README.txt`: copy `web/<id>` to `client/public/models/v2/<id>`, `raw/*` to
`captures/characters/`, `characters/*` to `pipeline/characters/`, `hair_styles/*` to `pipeline/hair/styles/`.

### Hands and out-seat faces (2026-12-22, from 11:45)

- **Hands.** The thin red lines on hands (palm folds, joint folds, double wrinkle lines on the backs of the fingers) read like cuts or veins in the
  player's own close view. `paintHand` in `pipeline/tools/optimize_glb.mjs` now paints them as broad soft shading: the palm-side fold of a joint a
  faint hollow (3.7 mm wide, a fifth as strong), no wrinkle lines on the backs, the palm's folds broad and faint, the fold round a nail lighter. Kept:
  red knuckles, shade down the sides of the fingers, pink pads and palm mounds. No new key: every web step from now on paints hands this way. The eight
  bases were web-stepped (only `body.glb` changes; outfits share it). Pictures `captures/wip/faces/dec22/hands/`: `hands_before_after.jpg` (all eight, before left, after right), `before_own.jpg`, `after_own.jpg`
  (`pipeline/outfits/own_view.mjs`, phone close, phone, cards), `side.jpg` (other seats' hands, before above, after below: not flatter).
- **Out seats.** A resting smile (`restFace` smile, dimple, cheek squint, upper lip up, open jaw) is added to whatever the face is doing, so the tired
  face of an out seat (`TIRED` in `Performer.ts`, mouth smile 0) kept 托尼's smirk in cos and 强哥's whole party grin in socialite. Rule in `FaceLife`
  (`client/src/stage/faces.ts`): while the face frowns (eased `mouthFrown` above 0.05, full at 0.2), those keys lose their resting amount; the goal's own
  smile stays. `Character.resting(name)` gives the resting amount. Holds for every character and all 24 sets, and for the other frowning faces
  (beaten, angry, afraid). No data or file of the match worker changed. Pictures `hands/stuck_tony.jpg`, `hands/stuck_more.jpg` (`stuckrig.mjs`: tired and
  chin on hand, across, before/after).
- Checks: types client and worker 0 lines; page errors none; `stage_clip` three groups and `stage_acts` exit 0 for both casts; frame time
  before / after 4.92 / 5.06 ms and 4.91 / 4.83 ms (medians of nine, the same within the noise). Backup `.tools/backup/hands_dec22/` (README).

- Boss-call contact (checked 14:10 at the coordinator's request): neither change above moves it. Cast `qiang_ge:cave,xiao_tang:cos,wang_jie,keke`,
  `stage_items.mjs --round --item boss_call`, two runs each: current code collar 5.4 / 4.8 mm, bodice 4.3 / 4.2 mm; the 11:46 `faces.ts` and
  `Character.ts` collar 5.4 / 4.1 mm, bodice 4.9 / 4.7 mm (the same within run-to-run spread). The 11:53 bodies decode identical to the 11:46 ones in
  every position, normal, weight, joint, morph target and inverse bind matrix (only the texture differs): `dec22/glbacc.mjs <a.glb> <b.glb>`.
  A/B server without touching the tree: `FACES_PORT=5192 OLD_CODE=1 OLD_BODIES=id,id npx vite --config captures/wip/faces/dec22/vite.faces.config.ts`.
