# Outfit line: handoff note

Kept current by the outfit worker. Last update: 2026-12-22, 16:30 (small round: nothing shipped changed): all 24 sets and the usual clothes of all eight characters are official;
nine sets and three usual clothes were given better cloth afterwards (section "Real cloth"), four more on the new faces after that
(section "Open list on the new faces"), four leftovers seen in a played match were mended (section "Four leftovers from a match"), and the
player's own wrists (section "The player's own wrists"), 老周's cosplay collar (section "老周's cosplay collar"), and last its follow-up with
托尼's sleeve hem (section "Follow-up: 老周's neck from seat 2, 托尼's hem").

## The 24 sets

`official`: in the game (`pipeline/characters/outfits/<who>.<cave|socialite|cos>.json`, files in the model folder).

| | caveman | socialite | cosplay |
|---|---|---|---|
| 老周 | official, `share4` | official, `cellar4` | official, `biker4` |
| 薇薇安 | official, `hr4` | official, `redcarpet4` | official, `cat4` |
| 阿杰 | official, `handmade4` | official, `ipo4` | official, `twenty4` |
| 王姐 | official, `matriarch4` | official, `oldmoney4` | official, `dragon4` |
| 小唐 | official, `intern4` | official, `firstparty4` | official, `whale4` |
| 托尼 | official, `method4` | official, `client4` | official, strongman form with `tailor` cloth, no scripted pieces |
| 强哥 | official, `works4` | official, `windfall4` | official, `outram4` |
| 可可 | official, `draft4` | official, `gallery4` | official, `scholar4` |

## Mended after the acceptance (2026-12-21 and 22)

- Laps: no strip of a jacket hangs down between the legs any more (`lap_front` in the character build, see the last section of `faces.md`).
  Built again with it: the four men's evening sets, 托尼's cosplay, the usual clothes of the four men. `captures/outfits/p4/hems_men_*.jpg`
  shows the usual, evening and cosplay sets of the four at rest and in the slam.
- 强哥 「拆迁到账」: cap in the navy satin of the collar with a round gold 「拆」; the armpit gives (worst stretch 3.0 to 2.4 times).
- 托尼's cosplay chest: 4.7 to 10.2 mm from the can (was -3.4 to +3.0).
- 阿杰's usual trainers have no maker's mark (`usual_a_jie`); his socks end lower, they came through the trousers at the shin.
- The heavy cave sets: 薇薇安 628 KB, 小唐 627, 可可 640, 王姐 690 (hair kept from the character), 阿杰 731, 托尼 793.

- For the match worker, who says that both were mended after this was measured (part D, late on 21 December) and checks them again. Measured
  with `Puppet.ts` of 23:34 and `Performer.ts` of 23:43 (21 December): the little finger still goes into the dice
  cup in the shake, for 0.1 s, in about half of the runs, at a different moment each time, so one good run proves nothing. Six shakes
  each: 王姐 cos 2 (3.3 mm), 王姐 socialite 4 (3.1), 小唐 socialite 2 (4.9, in the glove), 小唐 usual 3 (2.1). And 强哥 in 「拆迁到账」 only: his right
  thumb goes 2.5 mm into the table in the first knock, every time; not in his other clothes. Everything else passes.

## The usual clothes

    # pipeline/characters/<id>.json: "dyes" (flat, by part), "tailor" (cloth, folds, hems, marks), "bare_arms", "remove", "props": ["usual_<id>"]
    # the source of these keys is the overlay p4_<id>_usual in pipeline/outfits/make_p4_specs.mjs, not the character's file
    node pipeline/outfits/textures/atlas/usual_<...>.mjs                     # the pieces' atlas
    bash pipeline/outfits/p4.sh p4_<id>_usual <apart|together> build         # a trial; `props` when only the recipe or the atlas changed
    node pipeline/outfits/make_p4_specs.mjs p4_<id>_usual && node pipeline/outfits/usual_in.mjs <id>    # overlay into the character's file
    bash captures/wip/faces/build.sh <id>                                    # the character; one at a time
    node pipeline/outfits/before_after.mjs out.jpg <name>=<near before>,<near after>,<across before>,<across after>
    node pipeline/outfits/eight.mjs usual captures/outfits/p4/compare/usual_eight.jpg

`props/usual.py` holds the recipes, `props/drape.py` the folds: `drape()` lets a garment fall on the seated wearer with Blender's cloth and
carries the result back to the rest pose, so it needs no more bones or time in the game. `held` keeps the neck band, `cut` says where
the spare width is, `calm` smooths a place again (a fold hung from the neck band like a pleat). A main garment has 9,000 to 11,000 triangles.

| | what it is | the small thing |
|---|---|---|
| 小唐 | the anniversary tee, washed too often (「10 周年庆」), jeans | a hair tie round the wrist |
| 托尼 | wool dinner jacket with a dull collar, poplin shirt, the bow tie askew | the front desk's sticker (「访客」) |
| 可可 | charcoal turtleneck in a coarse rib, stretched collar, sleeves too long | masking tape on the sleeve |
| 强哥 | worn work denim with paint, dust and a mended place, a grey work shirt | the patch |
| 老周 | navy worsted that sat through a dinner, top button open, tie pulled loose | a wine spot |
| 王姐 | heavy knit with bobbles, stretched cuffs pushed up unevenly | a loose thread at the cuff |
| 阿杰 | navy flannel shirt (no grey tee: that is his cosplay), one collar leaf turned in, bagged jeans | the badge turned round |
| 薇薇安 | pressed suit, exact; opaque charcoal tights (sheer ones read as bare legs through the smoked glass) | a red pen on the lapel |

State on 2026-12-22, 02:56, official files: both default casts pass every gesture, the dice and the acts, and four men side by side (two orders)
pass lose, win and the dice; the ten items are checked by the match worker. Folders 1,236 to 1,453 KB. Frame time 1920 x 1080 against the old
files (`captures/wip/faces/outfits/frame_old_new.mjs`): the four heaviest 4.83 ms (4.45), 小唐 强哥 王姐 托尼 4.86 ms (4.86).
Pictures: `captures/outfits/p4/compare/usual_eight.jpg`, `usual_table_1.png`, `usual_table_2.png`, `usual_before_after_1.jpg`, `_2.jpg`;
`captures/outfits/p4/hems_usual_{1,2}_{rest,slam}.jpg`.

Learned here:
- The crotch of trousers has to be held in the cloth simulation, and the build's list of hidden skin kept there (`show_skin` opens only the
  places that came out); else skin shows between the legs through the glass.
- `K.stockings` is never the first piece added: thinned it has no bones, all pieces are joined to the first, and none of them is drawn.
- A piece copied from a garment brings its `_AO`; the others joined with it come out black unless `c.bake = 0.5`.
- Sleeves pushed up need `bare_arms`, or the forearm keeps the soot baked under the old sleeve.
- Colours under the warm lamp: a neutral dark turns brown, '#485762' reads green, saturated navy reads purple; suits must be lighter than one thinks
  before a fold shows.
- An edge cut out of a simulation ripples like torn cloth: `even_edge` on every hem, then `turned_hem`. A pushed-up sleeve has too few points
  for that: `clean_cuff` fits a round band to its end and keeps the crumpled cloth behind it.
- The own view (`worn.mjs table ... --look 0,0.8`) shows the sleeves larger than any other picture: look at it for each person. 阿杰's ragged
  cuffs and 老周's shirt cuff coming through his sleeve were seen only there.
- Folds behind a sitting knee stand out up to 14 cm from the bone, and the game counts a leg as round (`client/src/stage/clip.ts`): a neighbour's
  leg then goes into it. `slim_calf` holds them in; `captures/wip/faces/outfits/calf_radii.mjs <folder>` shows the figures. 老周 95, 阿杰 100; 强哥 is at 118 (103 before).
- Sheer dark tights read as bare brown legs through the smoked glass; opaque ones are used, darker towards the top.

## Real cloth for the sets that looked flat beside the usual clothes (2026-12-22)

    node pipeline/outfits/retailor.mjs <p4_trial | who | who.outfit> [--keys]    # paint again after a change of `tailor` keys, no Blender, 10 s
    bash pipeline/outfits/p4.sh p4_<who>_<kind> <apart|together> poses           # record the poses again, with the stance the game gives that person

| set | what was done |
|---|---|
| 王姐 usual | the ribs of the jumper at about half the contrast (`ribs: [0.5, 0.6]`), thickness and folds kept |
| 薇薇安 usual | the hem at the knee straight, level and pressed (`straight_hem`, `pressed_flat`, `laid_on`, `sunk_under`) |
| 王姐, 可可 usual | dark teeth over the collar: holes in the skin of the throat, not the collar. `hide_under(..., neck=0.034)` keeps the skin there |
| 阿杰 cos | heavy cotton that falls and folds; doubled collar and dark bands at the sleeves gone (`cloth.py`, `settled_top`) |
| 强哥 cos | jumper and trousers fall as cloth; ribbed cuffs on the sleeve's real end; the thigh modules lie on the cloth |
| 托尼 cos | jacket closed at the belly, buttons strain with folds running to them, a shirt behind it. The crease at the collar was in the skin under the widened jaw: `soften` in `shape_keys` |
| 老周 cos, socialite | creases at the elbows and seat of the leather, lapels without torn tips, the rib of the tee on its real edge; folds and nap in the velvet |
| 小唐 socialite | the velvet bodice drawn anew: soft creases from breast to sash, paler nap |
| 托尼 socialite, 阿杰 cave (trousers), 老周 cave (hide) | folds and strain by `tailor` keys only |

Learned here:
- A character sits with the stance of `STANCES` in `client/src/stage/Puppet.ts`, a trial folder with the plain one. `pipeline/outfits/stances.mjs` now gives the
  real one to `pose_dump.mjs` and `seated.mjs`. Only `p4_a_jie_cos` and `p4_qiang_ge_cos` are recorded with it; the men's usual clothes and their other sets
  still hang on poses with the legs up to 3.5 cm nearer together. It does not show at the table; record again before the next change of their trousers.
- Library garments turn their ends in as a second layer. In a simulation it crumples and comes out as dark splinters: `single_rims` takes it away, `turned_hem`
  gives the edge its thickness back. A modelled step near an edge (rib band, cuff) has to be `relaxed` first.
- 薇薇安's jacket over her lap: points of the turned-in edge and of the skirt come through, and they were black because the build had shaded them as covered.
  Cutting the edge off after the simulation, or holding the jacket fully, opened holes; giving both a floor of shade (`_AO` 0.62) makes them read as cloth.
- `Shell` (`props_lib.py`) read the weights of a garment only when a piece was bound to it. A garment cut in between has other indices, so the piece followed the
  wrong bones: the torn tips on 老周's leather lapels. It keeps the weights it was built with now; no other set was built again for it.
- `hide_under` takes skin away that a ray from it finds covered. The throat looks down and out and meets a wide collar from above: dark teeth over the collar.
- The simulation does not give exactly the same cloth twice: look at the official build again, not only at the trial.
- Folds drawn on dark velvet look like ribs when they are even and parallel; three or four of different length, under the breast and to the sash, read as cloth.

State on 2026-12-22, 05:15, official files on the old heads: both default casts, the four men's cosplays side by side, 阿杰 cave / 老周 socialite / 托尼 socialite /
小唐 socialite, and 老周 cave with three cosplays pass every gesture, the dice and the acts (`check_worn.mjs`). The ten items are the match worker's check.
Folders in KB, before in brackets: usual 薇薇安 1,238 (1,239), 王姐 1,396 (1,453), 可可 1,365 (1,352); cos 阿杰 622 (547), 强哥 716 (745), 托尼 642 (656), 老周 695 (725);
cave 阿杰 745 (731), 老周 418 (445); socialite 老周 370 (384), 托尼 387 (410), 小唐 313 (347). Frame time 1920 x 1080, old against new files in turns, with
another page open: the men's cosplays 5.83 and 5.89 ms, 薇薇安 王姐 可可 阿杰 5.88 and 5.80 (`frame_old_new.mjs`, takes dressed casts now).
Pictures: `captures/outfits/p4/compare/{cosplays,socialites,caves,usual}_eight.jpg`, `table_all_lines.png`; hems `captures/outfits/p4/hems_{men_cos,real_cloth,usual_1,usual_2}_{rest,slam}.jpg`.
Files as they were before this round: only in the session's scratch folder (`o/before2`), it goes with the session.

New faces, put in by the faces worker after this (05:25 to 05:41): it changed `look` and `rest_face` in `pipeline/characters/<id>.json` (all eight), the hair
styles `pipeline/hair/styles/{vivian,keke,tony,a_jie,wang_jie,lao_zhou,soc_a_jie}.json`, and one set key, `"look": {"paint_over": {"jaw": 0.3}}` in
`pipeline/characters/outfits/tony.cos.json` (`make_p4_specs.mjs` copies that file for `p4_tony_cos`, so a rebuild keeps it). The eight characters were built
again from their specs, with the usual clothes they name. The 24 sets were not run through Blender again: the new look, resting face and hair went into the
raw builds' manifests, then the web step. So the cloth of every set is the one described above. A later `build_outfit.sh` gives the same faces.
The sets and characters as they were before: `.tools/backup/faces_dec22/` (README there). Its checks on the official folders: page errors, `stage_clip` of
all 24 sets in six dressed casts and of both default casts, `stage_acts` for both casts, all passing. It looked closely at 阿杰's headset and the bones of the
women's cave sets on the new hair; no skull changed. Face and hair keys of a set otherwise have their source in `make_p4_specs.mjs`, not in the json files.

Would take longer than half an hour each, not done:
- The men's usual clothes and their caveman and evening sets on the real stance: poses and build again for each.
(The rest of that list was done in the next section, except 小唐's gloves.)

## Open list on the new faces (2026-12-22, 06:00 to 07:00)

Built on the faces worker's new official faces; it was asked first and had no portrait running from these folders (薇薇安's folder
was held until it wrote "vivian free").

| Set | What was wrong | What was done |
|---|---|---|
| 薇薇安 usual | small dark nicks on the jacket's lower edge over her lap | `usual_vivian`: the library turns that edge in, a second layer a few mm behind; cut away ring by ring before the simulation (17 points, only where a ray outwards from an edge point meets its own cloth within 8 mm, lowest 7 cm of the jacket), and a sewn hem (`turned_hem`) along the new edge after it. Clean in close light. |
| 小唐 socialite 「第一次年会」 | glossy navy bodice above a brown-black striped skirt | `textures/atlas/littleblack.mjs`: one cloth, a very dark navy velvet (`#121829`, nap `#36405c`, sheen `#46506c`) with the same low matte pile on bodice and skirt; the skirt's pleats are soft folds of pile, no stripes. Both pieces were already one `velvet` material. |
| 托尼 cos | a slit on the left lapel, lapel points standing off | The slit was no cut: the library suit leaves a narrow opening between two panels under the left lapel (UV v 0.286 to 0.294), about 8 texels wide, which tailor painted mid-grey; shrunk for distance it read as a light slit. New tailor key `bleed` (6 here, 2 without it) lets each panel's cloth run 6 texels past its edge. The points: new recipe `lapels4` (`suits.py`, adds nothing, edits the jacket): its edge points near the notch come down to 2.5 mm over the jacket's own cloth under them (at most 5 mm), and the front of the chest under the collar follows the spine instead of the upper arm and collarbone (85 and 50 per cent of their weight moved, fading out towards the armpit), so the points no longer lift when the arms come forward for the cards. A faint dark line stays where the opening is (tailor's seam groove), navy on navy. `look.paint_over.jaw` 0.3 kept. |
| 阿杰 cave 「刀耕火种」 | the hide tunic smooth like a moulded shell | `handmade4` (`cave.py`): the library jacket under the hide is welded, thinned to half (it is thinned to 0.34 later in any case; whole, the simulation ran out of time), hung from the shoulders and draped as cloth (grow 0.08, bend 1.2: an old soft hide) before it is laid anew on the hide atlas. Folds over chest, belly and sleeves now. |
| 小唐 socialite, gloves | seven pose checks fail (at most 3.15 times an edge's length, play) | Not done: the stretch is the skin's own at the web of the right thumb (`hand_r` against `thumb_02_r`), which the glove copies with the skin's weights. Thinned less (0.5 instead of 0.38) it stayed 3.15 with more long edges, so it went back to 0.38. It would need weights painted by hand round the thumb. |

Lessons:
- A set with `shape_keys` (only `tony.cos`) is built with `"same": []`, so the hair, grown again and a few bytes off the character's, is written into the
  set's folder (+170 KB, 708 KB instead of 534). After `build_outfit.sh` for it run `node pipeline/outfits/keep_hair.mjs tony cos` and the web step
  again (`node pipeline/tools/optimize_glb.mjs captures/characters/tony.cos client/public/models/v2/tony --base captures/characters/tony`): it takes the
  character's hair files and masks and adds `hair` to `outfit.same`, as the faces worker's roll-out did. Sets without shape keys keep the hair by themselves.
- Texels no face covers come out of tailor mid-grey. An opening between two panels shows as a light line from afar; `bleed` is the cure, not a mark.
- `seated.mjs` has two more close views, `lapel_l` and `lapel_q`.

Checks: contacts of 薇薇安, 小唐 socialite, 托尼 cos and 阿杰 cave together (rest, lower, raise, play, slam; phone, sip, point; win, lose, rest; dice; acts) all
pass, and both default casts after the tailor change. Hems at rest and slam (`captures/outfits/p4/hems_round3_{rest,slam}.jpg`): nothing but cloth and
stockings from the players' seats and through the glass. 阿杰's hide sleeves stretch up to 2.8 times under the arm in the slam (13 pose checks, 9 before),
under the fur waistcoat. Folders in KB, before in brackets: usual 薇薇安 1,199 (1,193 on the new faces); socialite 小唐 314 (315); cos 托尼 534 (537); cave
阿杰 721 (745). Frame time 1920 x 1080, old against new files in turns: 5.76 and 5.82 ms. Sheets renewed at 06:53:
`captures/outfits/p4/compare/{socialites,cosplays,caves}_eight.jpg`. Files as they were before this round: the session's scratch folder (`o/before3`).
Afterwards the match worker found 托尼's right cuff 7.4 mm in the bell of the slap act (urge, seat 2). The cuff is as it was before this round (points
and weights `lowerarm_r` 1.0 alike to the byte). Cuffs drawn in to 6 mm off the skin left the 7.4 mm as it was, so that change was taken out again: the act
puts the wrist just above the bell (the bare hand touches it too), and any sleeve round it dips in. The match worker was told; the cure is on the act's side
(about 1 cm more room for a jacket sleeve), or a shorter sleeve for 托尼 if the coordinator wants that.

## 老周's cosplay collar (2026-12-22, 11:55 to 13:00)

From the match notes: `lao_zhou.cos` (`biker4`) showed the skin of his neck through the collar from every seat. Pictures in
`captures/outfits/p4/collar/`. Everything replaced is backed up in `.tools/backup/outfits_dec22_collar/` (`README.txt` there says how to put it back).

Cause: the jacket, not the table. Seated, his head hangs forward of the rest pose and turns a further 30 to 40 degrees when he looks at his cards
or slumps. The collar's ends sat near the front (opening ±30 degrees), high there (+10 mm) and turned with the neck by only 0.4; the lapel tips
stood up beside the neck (lifted up to 18 mm along the sheet's cell-by-cell direction, so they came out kinked) and follow the chest (neck 0.12).
Skin bound to the neck and head (the jaw is head 1.0) went through the collar's ends, the lapel tips and their edging: dark jagged teeth on both
sides of the neck. Largest share before: the edging ropes, then the lapels, the collar, the zip teeth.

| What | Done (`pipeline/outfits/props/suits.py` `biker4`, `kit.py`) |
|---|---|
| Collar | ends further back and lower (opening ±38 degrees, front top +4 mm), the top turns with the neck by 0.7 |
| Lapels | begin 16 mm lower and lie nearly flat at their tips, rising to the full roll over the first 15 %; lifted along a direction that goes smoothly over the sheet (`Sheet(smooth_out=True)`, new option, off by default), so no kinks where the sheet bends into the neck. Same outline, notch, zip teeth and studs |
| Kept off the neck | `kit.keep_off_neck(c, obj, where)`, new: in every dumped game pose of the seats the front's points near the neck are pushed out of the skin of neck and jaw (4 mm to spare), spread over 12 mm so the edging moves with its panel; 377 points, most 15.9 mm |
| Poses | `captures/outfits/p4/poses/p4_lao_zhou_cos.json` gained nine `aside_*` poses for seat 2 (look at cards, slump, nod, look at pile, phone, sigh, look at a seat, shake head, peek), each at the moment the head is turned furthest: `pipeline/outfits/pose_asides.mjs`, new |

Measured with `pipeline/outfits/neck_poke.mjs` (new: for seats 1 to 3 at 13 moments, how often an edge of shown skin goes through cloth near the
neck; `--cloth`, `--uv`, `--old`): the jacket's cloth 13,140 crossings before, 0 after (39 seat-moments, cast `vivian,lao_zhou:cos` x 3); all cloth
22,068 before, 8,606 after, all of that on the tee's round neck (8,664 before; first taken for the chin hanging over it, but it was the dark
teeth still seen from seat 2: see "Follow-up" below). TOTAL 4,804 triangles as before, worst stretch of the
front 1.25 to 1.34, failing pose checks 0; folder 536 KB (536). Pictures: `lao_zhou_cos_seats_before_after.jpg` (seats 1 to 3; looking at a seat,
playing a card, looking at the cards), `lao_zhou_cos_neck_close_before_after.jpg` (close, both sides and front). His own view (seat 0) is as before.
`act_close.mjs` got `--old <folder> --ids a,b` for the before pictures.

The other sets with a neck band (`kit.neck_band`), all looked at from seats 1 to 3 and measured, nothing changed: `vivian.cos` 0 crossings;
`xiao_tang.cos`, `wang_jie.cos`, `keke.cos`, `wang_jie.socialite`, `lao_zhou.cave` and `lao_zhou.socialite` have crossings only where the chin
hangs over the band or under the cloth's edge, none seen (`other_neck_bands.jpg`).

Checks: contacts (`check_worn.mjs`) of `vivian,lao_zhou:cos,tony,keke` and `lao_zhou:cos,qiang_ge,wang_jie,xiao_tang`: all pass. Types: client
and worker 0 lines. No shared script changed.

### 托尼's cosplay: the navy hem corner (looked at, not changed)

`tony_cos_hem_corner.jpg` (his own view, phone at 0.9 and 2.0 s, the left wrist holding the cards): the jacket's hem has a thin pointed flap on
its under side where the pressed part of the sleeve meets the loose part. `press_sleeves` in `build_character.py` pulls the side that lies on the
table to 0.5 mm off the skin (keeping 6 % of the rest) across about 35 degrees of the arm's turn; 托尼's strongman sleeve stands up to 31 mm off
the forearm (704 vertices moved, most 30.9 mm), so the hem steps from 31 mm to 2 mm within a few centimetres and folds into a corner.

What changing it would touch: only the sets with `fit.top.sleeves`, which are `tony.cos` and `qiang_ge.cos` (`p4_qiang_ge_cos`: 262 vertices,
most 10.9 mm); no usual clothes and no other set use it, and the default values are unused. Risks: (1) cuffs hanging through the glass again
(the reason for the press; `stage_clip`'s contacts must pass); (2) `open_cuffs` decides the hidden skin after the press (4 mm rule), so the
white wrist notch could come back (recheck `own_view` wrists and the 18-build count); (3) layer order with the inner pieces (托尼's shirt cuffs
were removed because they came through the pressed sleeve; 强哥's `outram4` sleeves lie over it); (4) both sets keep the character's hair, so
`keep_hair.mjs` and the web step again; the drape is not byte-exact from run to run; (5) the script has no owner: a small change, both default
casts through `stage_clip`, a note in `faces.md`. Suggested when it is wanted: an opt-in key in `fit.top.sleeves` (a wider, softer turn of the
press, or the whole hem ring pressed evenly) with the default unchanged, used by `tony.cos` alone.

## Follow-up: 老周's neck from seat 2, 托尼's hem (2026-12-22, 13:00 to 14:40)

Everything replaced is backed up in `.tools/backup/outfits_dec22_sleeves/` (12:55; `README.txt` there): `build_character.py`, `kit.py`,
`suits.py`, the specs of `tony.cos`, `qiang_ge.cos`, `lao_zhou.cos`, 托尼's trial, 老周's poses, the three web folders (老周's of 12:40), the raw
`tony.cos` build, and this note and `faces.md` as they were at 13:00. Pictures in `captures/outfits/p4/collar/`.

### 老周's cosplay: dark teeth beside the neck from seat 2

What they were (taken apart by showing one atlas region at a time, `act_close.mjs --keep-uv`): not the leather, the tee under it.
(1) The tee's top was drawn level, but where the neck meets the shoulder the drawing's millimetres climb the neck: its corners sat 5 and 14 mm
up the neck (z 1371 and 1380 against 1366 in the middle) and its sides lay on the neck 16 mm under the collar's top. Seated, with the head
forward, the neck's skin covered them but for their edges: the bars, steps and the tall thin spikes. (2) The tee's rib: the tee's edge across
the front is one straight run between its two corners, 72 mm apart, and all the rib's points were at those corners, so the rib was two lumps
(joined by a closed path, `smooth_path`'s default) whose ends stood beside the neck as flat dark tabs. (3) Smaller: the zip's top segment, the
hook at the top of the roll's edging and the lapel's top edging crossing the collar's end, at the lapel tops.

Done, all in `pipeline/outfits/props/suits.py` `biker4`: the tee's neckline level in height (corners drawn 62 instead of 49 to 58, sides nearly
level at the neck's base); the rib an open path laid along the middle 40 mm of that run only, thinning to 15 % at its ends (seated, the neck's
skin covers that middle); the lapels' drawn line starts 3 points lower, the top narrower with its outer corner rounded, the zip and roll edging
end one point short and smoothed, the top edging is gone. Same outline, notch, zip, studs and collar from a seat's distance
(`lao_zhou_cos_seat2_body_before_after.jpg`).

`lao_zhou_cos_seat2_teeth_before_after.jpg`: seat 2 at the same three moments (looking at a seat, looking at the cards, playing a card); rows
before (the 12:40 build), after, after from the side. Left: two notches a millimetre or two deep at the tee's corners when he looks at a seat.
`neck_poke.mjs` (all cloth, 39 seat-moments, `vivian,lao_zhou:cos` x 3): 8,590 crossings before, 2,810 after (seat 2: 2,860, now 930), all on the
tee and none on the leather; what is left lies 2 to 18 mm under the neck's line, behind the tee's edge, also at rest, and is not seen
(`neck_poke_lao_zhou_cos_followup.txt`). TOTAL 4,408 triangles (4,804), the tee 484 (worst stretch 1.54, the rib in the `aside_*` poses), failing pose checks 0; kept off the neck: 273
points, most 12.8 mm; folder 532 KB (536).

### 托尼's cosplay: the sleeve hem pressed evenly (opt-in)

`press_sleeves` in `pipeline/blender/build_character.py` takes two keys under `fit.top.sleeves`, both left out by default (default unchanged;
`qiang_ge.cos` has neither and its folder is the same as the backup's, byte for byte): `turn` [from, to], the range of the dot with the table
side over which the press comes in (default [0.55, 0.85], about 35 degrees); `even`, the share of the press given to every side of the sleeve
near the hem (from 70 % of the forearm on). `tony.cos` alone uses them: `"turn": [0.0, 0.85], "even": 0.75` (in `p4_tony_cos.json`, carried
into `pipeline/characters/outfits/tony.cos.json`). 960 vertices pressed (704), most 30.9 mm. The hem's stand-off off the skin at the wrist,
on the loose side (right arm, 60 to 150 degrees from the pressed side): 31, 28, 26, 20 mm before, now 4, 10, 8, 6 mm; left 13 to 19, now 2
to 6 mm. The hem ring narrows evenly instead of stepping from 31 to 2 mm and folding into a corner.

Pictures: `tony_cos_hem_own_view_before_after.jpg` (his own view, phone and cards), `tony_cos_sleeve_seats_before_after.jpg` (his sleeve from
seats 1 to 3: sorting cards, looking at his phone, playing a card; nearly the same, the taper is not seen from there),
`tony_cos_wrists_before_after.jpg` (his own wrists over the phone and the raised cards, for the notch).

The five risks: (1) cuffs through the glass: contacts pass (below); (2) the wrist notch: `open_cuffs` runs after the press, hidden skin of
the top 5,945 vertices (5,942), the own wrists picture shows no notch; (3) layer order: `tony.cos` has no pieces over or under the sleeve
(its shirt cuffs were removed before), `qiang_ge.cos` unchanged; (4) the hair kept and the web step run again (`keep_hair.mjs`, optimiser),
folder 544 KB (544); (5) the shared script: a small change, noted in `faces.md`, both default casts through `stage_clip` (below).

Checks: contacts (`check_worn.mjs`: `stage_clip`'s three groups, dice and acts) of both default casts, `lao_zhou:cos,tony:cos,qiang_ge:cos,keke`
and `tony:cos,vivian,keke,lao_zhou:cos`: all pass. Types: client and worker 0 lines.

## Small round: glove, sleeve, phone thumb, tee corners (2026-12-22, 14:50 to 16:30)

Backup first: `.tools/backup/outfits_dec22_small/` (`README.txt`). Pictures in `captures/outfits/p4/small/`. Nothing shipped changed in
the end: every attempt below was put back, and the three sets' web folders are the same as the backup's.

- 小唐 socialite glove (`gala.py` `long_gloves`, `firstparty4`): 1.97 to 1.98 times in `play` (6 or 7 edges of 4 to 6 mm at the right
  thumb's root, between points bound 0.5 to 0.8 to `thumb_02_r` and points bound mostly to `hand_r`), 1.66 in `phone_up` (2 edges); the
  same with the poses dumped again today. Tried: the web blurred wider (20 to 46 mm, 30 rounds) 1.77 but new long edges at the wrist in
  `phone`; with the wrist kept, 50 rounds, 1.8; the thumb's root painted by how far along the thumb a point lies, 2.74; blurred wholly
  out to 32 mm, 80 rounds, 1.97. Why: the game bends the thumb's middle joint far when it plays a card, over a web about 15 mm across, and
  the glove is the skin's own surface; however the weights are spread over the glove, its edges there take that bend. Not seen from a
  seat (`1_2_glove_and_sleeve_as_is.jpg`).
- 阿杰 caveman sleeve (`cave.py` `handmade4`): 1.62 to 1.66 times at the slam, 1 or 2 edges of 26 and 42 mm across the armpit, where the
  arm's and the trunk's weights meet (a blur of 48 rounds is already there). Tried: a second blur under the arm, 2.2; the sleeves
  decimated less (0.5 instead of 0.34), 1.67. Not cheap; the fur vest hides it.
- The thumb on the phone: not the phone's place and not the held phone. In a held phone check the thumb's pad stays 19 to 22 mm off
  the screen. The contact comes after the phone is put back: the empty right hand goes from over the phone (flat) to its rest and the
  thumb lies on the phone's back, its pad 0.7 to 2 mm off it, its flesh 2.6 to 4 mm in (plain check: 4.35 s, seats 1 and 3 2.6 mm,
  seat 2 4 mm; jammer: 2.95 s, 2.9 and 4 mm; `pipeline/outfits/phone_thumb_probe.mjs`). It is the hand's pose in `Performer.phoneBack` (and the jammer's
  end), not mine to change: lifting the right hand 5 mm before it goes to rest would clear it without changing how the check reads
  from the other seats (`3_phone_thumb_as_is.jpg`).
- 老周 cos tee corners: tried the corners 4 mm lower and no point of the tee's top edge above both neighbours; the 1 to 2 mm notches
  at look_seat stayed (`4_lao_zhou_cos_tee_corners_tried_not_kept.jpg`), so the 14:20 build stays.

## The player's own wrists (2026-12-22, 10:30 to 11:45)

From the coordinator's match (`captures/wip/game/full_h/07_phone_check_me_taking.png`): in seat 0, 薇薇安's own hand holding the phone had a
white crown-shaped notch above the navy cuff. Pictures in `captures/outfits/p4/own_view/` and `captures/outfits/p4/cuffs/`. Everything replaced is
backed up in `.tools/backup/outfits_dec22_cuffs/` (`README.txt` there says how to put it back).

Cause: the body's hidden skin. Under a sleeve the skin is left out where cloth covers it; the build's `open_cuffs` kept it out wherever the cloth
lay within 4 mm, and the usual clothes whose top is draped again (`usual.py`) made the list anew with `hide_under`, which keeps all of it out but a
rim. The sleeve follows the forearm alone, the hand turns inside it, and the skin bound to the hand came out of the cuff with a hole where it was
left out: what showed through was the far side of the wrist from inside. With all skin shown (`own_view.mjs --whole-skin`) the notch was gone.
Counted on all 18 builds with sleeves (`cuff_dry.py` of the session): 薇薇安 64/67 such vertices (left/right), 可可 130/127, 老周 0/5, `lao_zhou.cos`
4/4, `tony.cos` 22/23, `qiang_ge.cos` 12/12, the other twelve none. After: 0 on all six.

| What | Done |
|---|---|
| Skin bound to the hand under a sleeve | `build_character.py` `open_cuffs` (shared script, noted in `faces.md`): such skin is never hidden by a sleeve; forearm skin keeps the 4 mm rule. `fit.py` `open_cuffs(manifest, w, slot, sleeve)`: the same for a part whose hidden skin `hide_under` made, called in `usual.py` after it for 薇薇安, 可可 and 王姐; forearm skin under cloth that partly follows the hand stays hidden |
| 可可's long cuffs folded into a peak over the back of the hand with the phone up | `usual_keke`: the cloth past the wrist follows the hand (`longer_sleeves`), the ring before it the forearm, and the weights stepped between them. They are blurred over the cloth 7 to 2 cm before the wrist (`soften_weights`, 16 rounds); the cloth past that keeps the skin's weights (blurred too, the skin came through the cuff) |
| 托尼's cosplay: a dark zigzag at the wrist | The shirt's cuffs (dyed the dark lining's colour, hardly seen) came through the jacket sleeve where `fit.top.sleeves` presses it onto the arm on the table's side (cuff and sleeve a fraction of a millimetre apart). `p4_tony_cos` now removes them (`remove.top: tie, cuffs`). What is left there is the jacket's own hem with a small corner on its under side, navy |

Rebuilt (Blender, then the web step): 薇薇安, 可可, 老周, 王姐 (usual clothes), `lao_zhou.cos`, `tony.cos`, `qiang_ge.cos`; `tony.cos` and `lao_zhou.cos`
keep the character's hair (`keep_hair.mjs`; without it `lao_zhou.cos` wrote its own hair and face, 780 KB). Byte check against the backup: bodies,
heads, hair and faces the same; changed are the tops (the drape is not exact to the byte from run to run), the scripted pieces by a few bytes and
the manifests. Folders in KB, before in brackets: 薇薇安 root 1,200 (1,199), 可可 1,321 (1,324), 老周 1,235 (1,234), 王姐 1,371 (1,373), `lao_zhou.cos`
516 (516), `tony.cos` 528 (534), `qiang_ge.cos` 716 (715).

The sweep: all 32 sets in seat 0 (`pipeline/outfits/own_view.mjs`, new: one row a set, one cell a moment; `name/yaw_pitch_fov@seconds`; `--old`
for a backup's files, `--hide`, `--whole-skin`). Sheets `own_view/{usual,cave,socialite,cos}_before.jpg` (cards up, card pulled, phone close,
phone, slam) and `own_view/wrists_{usual,cave,socialite,cos}_before.jpg` (right wrist with the phone at 1 s and 2 s, left wrist holding the cards,
the hand at the card), after for the lines that changed: `wrists_usual_after.jpg`, `wrists_cos_after.jpg`. Found besides the three above: nothing
at bracelets, watches, gloves or the scripted sleeves (the cos sleeves hide skin only up to 45 % down the forearm; gloves move with the hand).
Before and after: `cuffs/wrists_before.jpg`, `cuffs/wrists_after.jpg`, `cuffs/wrists_before_after.jpg` (薇薇安, 托尼's cosplay, 可可, 老周,
`lao_zhou.cos`, `qiang_ge.cos`, 王姐; five moments each, the old files from the backup). All 32 with the phone up after: `own_view/phone_32_after.jpg`
(the player's own view; rows: usual, cave, socialite, cos) and `own_view/phone_32_after_close.jpg` (closer, at 2 s).

Seen, not mine: the backs of all hands and fingers have thin reddish lines across them (the skin's creases), clear in the player's own close view.

Checks: contacts (`check_worn.mjs`, which runs `stage_clip`'s three groups, dice and acts) of both default casts, `lao_zhou:cos,tony:cos,qiang_ge:cos,keke`
and, after 托尼's last build, `tony:cos,vivian,keke,lao_zhou:cos`: all pass. Frame time (old files from the backup against the new in turns, middle of
27): `vivian,tony:cos,keke,lao_zhou:cos` 5.32 and 5.25 ms. Types: client and worker 0 lines. Hidden skin vertices of the tops, before in brackets:
薇薇安 2,301 (2,429), 可可 1,905 (2,200), 老周 6,111 (6,128), 王姐 1,620 (1,640).

## Four leftovers from a match (2026-12-22, 07:30 to 10:00)

From the coordinator's own match (`captures/wip/game/full_h/`, t0181, t0262, 09b). Pictures in `captures/outfits/p4/leftovers/`. Everything this round
replaced is backed up in `.tools/backup/outfits_dec22_leftovers/` (git-ignored; `README.txt` there says how to put it back): the four model folders
as they were (`web/`), the raw builds (`raw/`), the character and set specs, `make_p4_specs.mjs`, the recipe files and the 小唐 atlas.

| Leftover | Cause | What was done |
|---|---|---|
| 强哥's cap hides his eyes | The brim stood 11 cm in front of his eyes and 5 cm above them. The lamp hangs over the middle of the table, about 46 degrees above his eyes from his seat, so the brim's shadow always covered them; looking down at his cards, the brim itself came down in front of them | The cap is turned 15 degrees back about the middle of his skull (a sphere fitted to the top of his head, y -0.041, z 1.487), so it slides back on the head the way a cap is pushed back, and the brim points a little upwards. As one fit (`fit.headwear` in `p4_qiang_ge_usual`, `_soc`, `_cos`, and so in `qiang_ge.json` and both sets): tilt -24 (was -9), move [0, 0.0277, 0.0118] (was [0, 0.004, 0.006]); the numbers come from the old fit and the turn about that point together (`cap_fit.py` of the session, exact to the vertex). His hair is whole under it (the cave set wears it without a cap), so what shows at the front is hair |
| 可可's glasses cover her pupils looking down | The top rim sat 5 to 8 mm above the middle of her eyes, 12 mm in front of them. With the head bowed 27 degrees the rim drops about 5 mm in front of the eyes as seen across the table, onto the line of the lowered lids | `fit.eyewear` move [0, 0, 0.005] (5 mm up) in `p4_keke_usual`, `_cave`, `_cos`, `_soc`, so in `keke.json` and all three sets. The rim now lies just under the brows at rest and above the lids at full gaze down; the frame is the same |
| 阿杰's hide sleeves stretch under the arm | The library jacket's weights go from the upper arm to the chest within a finger's width under the arm; a reach pulled the cloth there to 2.8 times its length (hidden by the fur waistcoat) | `handmade4` (`cave.py`): after the drape, the jacket's weights are blurred over its own surface round each armpit (full within 5 cm, nothing past 10 cm; 48 rounds; `soften_weights` from `gala.py`), before the tee and the sleeves are cut from it, so the two pieces keep one seam. Pose checks failing 13 to 2: `hide_shirt` passes (1.41), `hide_sleeves` 2.83 to 1.66 times, one edge in the slam only |
| 小唐's evening gloves | They are short gloves (cut 4 cm above the wrist bone), so there is no elbow in them. At the wrist the painted gathers lay right on the joint and turned into chevrons when the wrist bent; the three stitched points on the back of the hand came out as zigzags on a curled hand (the picture's u goes round the forearm's line, which bends on the flat of the hand); at the web of the thumb the glove copies the skin's own stretch (3.15 times in a play) | `long_gloves(..., soft=)` (`gala.py`, only 小唐's set uses it): the weights over the back of the wrist and the heel of the hand, and at the web of the right thumb, are blurred over the glove (`soften_weights`), the fingers and the glove's top keep the skin's (blurred at the left web as well, the glove went 5 mm into the fan the left hand holds all along, so the left web keeps the skin's weights); thinned to 0.45 (was 0.38) so the fingers are rounder (gloves 2,591 to 3,060 triangles, the set 15,015 to 15,494). `littleblack.mjs`: the gathers moved up to the first 28 mm below the hem, above the bend; the points are gone. Worst stretch 3.15 to 1.98 (the web, play), pose checks failing 7 to 5, all at the right thumb in the play and phone grips |

Checks: contacts (`check_worn.mjs`: rest, lower, raise, play, slam; phone, sip, point; win, lose, rest; dice; acts) of both default casts (so 可可's and
强哥's usual clothes), `a_jie:cave,xiao_tang:socialite,keke:cave,qiang_ge:cos` and `keke:cos,qiang_ge:socialite,keke:socialite,vivian`: all pass (the
third cast after the left web was taken out of the blur). `stage_acts.mjs` with 小唐's set in seats 1 to 3, and with `vivian,a_jie:cave,qiang_ge:cos,keke:cave`
(阿杰's set acting): all 25 acts and the give-way pass, no contact. Frame time (1920 x 1080, old files from the backup against the new in turns,
middle of 9): `a_jie:cave,xiao_tang:socialite,keke:cave,qiang_ge:cos` 5.54 and 5.80 ms, `keke,qiang_ge,keke:socialite,qiang_ge:socialite` 5.32 and 5.48;
single rounds ran from 4.95 to 6.17 ms, and the only new geometry is 479 triangles of glove. Folders in KB, before in brackets: 可可 root files 1,324
(1,310; the turtleneck came out of its rebuild 14 KB larger, the glasses 4 bytes), cave 643 (643), cos 564 (564), socialite 462 (462); 强哥 root
files 1,270 (1,268), cos 716 (716), socialite 388 (388); 阿杰 cave 720 (722); 小唐 socialite 318 (315). No shared script was changed this round.

Pictures (`captures/outfits/p4/leftovers/`, before and after): `qiang_cap_table_{before,after}.jpg` (强哥 in three seats looking at their cards, the
player's view), `qiang_sets_table_{before,after}.jpg` (cosplay, usual, evening), `qiang_cap_close_{before,after}.jpg` (eyes from the near and the
opposite seat; after: all three sets), `qiang_cap_head_after.jpg`; `keke_glasses_{before,after}.jpg` (all four clothes, near and opposite seat, half
and full gaze down, to the sides), `keke_table_{before,after}.jpg`; `a_jie_sleeves_xray_{before,after}.jpg` (the waistcoat and fur left out);
`gloves_hands_{before,after}.jpg`, `gloves_acts_{before,after}.jpg`, `acts_gloves_before/`, `acts_gloves_after/` (the stage_acts pictures and sheets).

New tools (mine): `pipeline/outfits/gaze_fit.mjs` (the faces worker's gaze sheet with a fit tried on in the page, before a build: how the cap and glasses
were chosen), `act_close.mjs` (the small acts or gestures closer, also with the outfit's top layer left out by its atlas rectangle, `--keep-uv`),
`hand_close.mjs` (hands at the middle of acts), `table_look.mjs` (the player's view at one moment, also with a backup's files for a before picture).

## Pass 4: painted cloth

One painted atlas per outfit, deep muted colours, weave, folds, seams and shade in the picture, geometry only for what shows in the
outline. The `p3` builds stay as they are. The rules of the coordinator that stay in force: names, jokes and pieces come from
the table in `docs/redesign/outfits.md` and the personas in `docs/redesign/step1-personas-and-apps.md` (强哥 is the building's
maintenance man, 托尼 a consultant billed by the hour); painted recesses in white cloth stay light lilac or warm grey, never
black; every neck piece is looked at from the side and with the head turned; after each conversion the contact checks worn, also
beside the men and with the dice; at most two browser pages and one Blender at once since 2026-12-21, the
machine is short of memory (`check_worn.mjs` keeps to two), and no pictures while a check runs.

From a picture to the game:

    node pipeline/outfits/textures/atlas/<name>.mjs                          # the atlas (paint.mjs, common.mjs)
    # the overlay in pipeline/outfits/make_p4_specs.mjs, the recipe in props/{cos4,stone,suits,gala,cave,rich}.py (kit: props/kit.py)
    bash pipeline/outfits/p4.sh p4_<who>_<cave|soc|cos> <apart|together> [build|poses|props]
    node pipeline/outfits/seated.mjs out.jpg trial_p4_<...> <legs> - rest front,quarter,back,above 760x1000
    node pipeline/tools/outfit_from_trial.mjs p4_<...>                       # again whenever the overlay changes
    bash pipeline/tools/build_outfit.sh pipeline/characters/outfits/<who>.<kind>.json captures/outfits/p4/poses/p4_<...>.json
    node pipeline/outfits/worn_set.mjs <who>:<kind> - seated,bust,next,across,own    # captures/outfits/p4/<who>_<kind>_*.{jpg,png}
    node pipeline/outfits/check_worn.mjs <cast of four> [--quick] [--no-dice] [--no-acts]
    node pipeline/outfits/hem_look.mjs out.jpg <cast of four>                # hems through the glass and from under the table

Tools of the kit made in this pass: `K.Sheet` (drawing coordinates on the body: millimetres on a sheet laid round it), `K.edge_frames`,
`K.fuller`; kinds of the atlas material `glow, velvet, fur, glass, steel, board`; fur as cards of painted strands
(`textures/atlas/fur_cards.mjs`, `K.fur_card`, `K.fringe(card=)`); in `suits.py`: `uv_panels` and `cut_from` (a garment's own panel in
another cloth), `edge_band` (ribs and hems on an open edge), `lift_shade` (the build's soot along open edges), `lamp` (a light the game
drives), `memory`, `mine` (marks a piece hidden from its wearer's own view: the optimiser reads `_OWN`, no box needed);
`limb_cloth(onward=)` for cuffs that reach past a cut sleeve; `F.heels_into(upright=1)`; the overlay key `tailor` (weave, seams, folds on a
library garment; needs a `flat` dye with `parts`). `hand_watch.mjs` follows one finger through a clip.

Short dense fur (mink, 托尼's pelt): `mink()` in `gala.py` and `K.shells`: thin shells of combed hair over a plump roll, each a step
thinner, the picture from `textures/atlas/fur_shell.mjs`; the shells' material ends in `_nap` and throws no shadow in the game;
`obj["shade_of"] = "<piece>"` gives them the shade of the pelt under them.

Evening parts in `gala.py`, for any set: `long_gloves` (cut straight at the top, rolled hem, the skin under them hidden), `collier` and
`cut_stone`, `strand`, `lobes_of` and `drop_earrings`, `pumps` with `without_strap` (a pump out of the strapped cloth shoe), `sash`,
`laid_skirt` (a skirt over knees together, lying across from thigh to thigh and not down between them like trousers). `body_sheet(whole=True)` cuts a bodice from a
drawing 610 mm wide; `K.Sheet(b.uncut).at(degrees, y)` then lays anything on that garment (a lanyard, a tag, a dot). Drawings can carry
words: `g.text()` in `paint.mjs`. Surfaces in the kit: `sequin` (each one a small mirror, drawn by the client), `silk`, `crystal` and
`pearl` (both with `lit`, or they go grey under the chin). Waved hair: `pipeline/hair/styles/soc_vivian.json`, `soc_keke.json`.

The stone age and the men in evening dress (`cave.py`, `rich.py`): `pelt_body` and `pelt_skirt` (a short dress cut from a hide, opaque hide
shorts under it), `pelt_cape` (a shaggy pelt over the shoulders, its weights shared with its fur by `rides`), `plush` (thick fur
along an edge), `tufts` (tier over tier of long clumps, rooted above the pelt, in wavy rows or they look like roof tiles), `hem_fur`,
`hole_fur`, `girdle` (a belt round a sheet), `slab` (a flat stone or bone with a picture), `ahead` (the place in front of a chest, clear of
it over a width and a height), `dipped` (fingers in paint: undecimated skin 0.4 mm out, cut straight), `lighter` (collapses a copy of a
heavy garment); `Jacket` (lapels, pocket, cuffs of the library's dinner jackets), `relaid` (a garment with a tiled picture laid anew on an
atlas by place), `white_trainers` with `trainers()` in `rich.mjs` (the library's `shoes05` painted without its maker's marks), `curb_chain`.
Atlas brushes: `rosettes`, `stripes` in `stone.mjs`, `corp.mjs` (the company's fur and its sewn-on label, shared by 小唐 and 阿杰). Fur pictures:
`fur_shell.mjs <name> <base> <dark> <light> --long --also <base,dark,light>`; the shells only ever take the first colour, the second is for cards.
Paint on a cheek: look key `cheek_paint` (skin paint in `optimize_glb.mjs`, see faces.md).

Colours under this lamp: neutral black turns brown (take a blue-black), gold turns mustard (paler and rosier), warm white turns khaki (a cool
white), navy turns purple, grey fur turns olive (a bluish grey).

`Scripted`: triangles of our own pieces (budget 16,000); `all`: with the library clothes, shoes, hair and glasses the set brings; `KB`: what loads
beside the character; `poses`: failing (piece, pose) pairs in the poses the game took, stricter than the eye. Official builds of 2026-12-21.

| Set | Scripted | All | KB | Poses | Open |
|---|---|---|---|---|---|
| 老周 cave | 5,747 | 14,484 | 445 | 0 | a few dark specks in the fur at the hip |
| 老周 socialite | 5,430 | 17,462 | 410 | 0 | - |
| 老周 cosplay | 4,858 | 23,370 | 725 | 8 | glasses half-rimmed; the leather keeps the library jumper's outline |
| 薇薇安 cave | 11,816 | 11,816 | 994 | 0 | size: two noisy textures (atlas and fur) |
| 薇薇安 socialite | 13,878 | 23,816 | 480 | 9 | hem ends at the top of the knee, a little lower at the sides |
| 薇薇安 cosplay | 15,999 | 28,895 | 697 | 4 | at the budget; back bow, coat tails left out |
| 阿杰 cave | 14,349 | 27,657 | 1,085 | 12 | the hide shirt stretches under the waistcoat when he reaches; the library trousers (12,816) are heavy |
| 阿杰 socialite | 8,668 | 35,132 | 684 | 0 | the library suit alone is 20,924 triangles |
| 阿杰 cosplay | 5,952 | 11,542 | 547 | 0 | the chain looks a little like a cord close by |
| 王姐 cave | 14,916 | 21,944 | 1,249 | 5 | largest file: her hair is written again with it (138 KB) |
| 王姐 socialite | 15,891 | 24,851 | 729 | 22 | inner edge of the mink dark at the shoulders; the flats (8,960) are heavy |
| 王姐 cosplay | 14,222 | 25,790 | 572 | 3 | the wings read dark behind the lamp |
| 小唐 cave | 15,312 | 15,312 | 957 | 0 | size, as 薇薇安 |
| 小唐 socialite | 15,015 | 16,019 | 347 | 7 | small steps in the edge of the shoe's opening, close by only |
| 小唐 cosplay | 12,718 | 24,574 | 574 | 0 | the embroidered whale is mostly behind her card hand |
| 托尼 cave | 12,922 | 21,296 | 1,129 | 0 | the fangs are a little dull; size |
| 托尼 socialite | 4,008 | 20,802 | 428 | 0 | - |
| 托尼 cosplay | 0 | 23,098 | 656 | 0 | one dark shard at the back of the arm hole; a small gap between two buttons at the belly |
| 强哥 cave | 8,434 | 26,932 | 717 | 0 | beard without a moustache; the vine is mostly under the glass |
| 强哥 socialite | 11,218 | 20,754 | 481 | 34 | the library pyjamas' own weights: they stretch in the armpit and touch the cushion |
| 强哥 cosplay | 4,080 | 20,762 | 745 | 1 | the cap's modules stand off the round cap at their upper end |
| 可可 cave | 9,750 | 15,800 | 1,108 | 13 | the hem touches the cushion; the gold glasses look dark; size |
| 可可 socialite | 10,388 | 23,010 | 482 | 0 | the word on the cork cannot be read at the table |
| 可可 cosplay | 14,597 | 29,013 | 655 | 0 | pointed ears left out |

Contact checks worn (`check_worn.mjs`: every card gesture, the dice, the small acts), last run of each cast on 2026-12-21:

| Cast (final builds) | Result |
|---|---|
| 薇薇安 cave, 托尼 soc, 王姐 cave, 阿杰 cave | all ok |
| 老周 cave, 可可 soc, 强哥 cave, 小唐 soc | all ok |
| 小唐 cave, 强哥 soc, 可可 cave, 阿杰 soc | all ok; one thumb 2.5 mm in the table with the dice, not there in a second run nor in default clothes |
| 薇薇安 cos, 老周 soc, 王姐 soc, 小唐 cos | all ok |
| 可可 cos, 强哥 cos, 薇薇安 soc, 托尼 cave | all ok |
| 王姐 cos, 阿杰 cos, 可可 soc, 老周 cos | all ok but the dice: 王姐's little finger in her cup, 3.3 mm for 0.1 s |
| 小唐 soc, 托尼 cos, 王姐 cave, 强哥 cave | dice: 小唐's little finger in her cup, 5.5 mm for 0.1 s; acts: 托尼's strongman chest at the can in a sip, 2.1 mm once (limit 2), 1.1 to 1.6 mm in four repeats |
| default clothes: 薇薇安, 阿杰, 托尼, 可可 | all ok, after `cheek_paint` |
| default clothes: 强哥, 王姐, 老周, 小唐 | all ok, after `cheek_paint` |

The little finger is the match worker's; it is left alone here.
The finger in the cup is in default clothes too, at 1.0 mm; figures and what is not proven in `build_needs.md`, end of section 17.
Hems (`hem_look.mjs`), all eight women's sets of each line and the caveman men, looked at in `captures/outfits/p4/hems_{cave_women,evening}_{rest,slam,lean_in}.jpg`,
`hems_cos_women_{rest,slam,lean_in}.jpg`, `hems_cave_men_rest.jpg`: all opaque. White between the thighs reads as underwear from low down, opaque or not: the four
cosplays have shorts of dark cloth over their tights (`dark_shorts` in `cos4.py`); the opaque top of dark tights is painted black (`brief="black"`).

Heels, refitted on 2026-12-21, all eight pairs: `K.slip_in` draws the foot of the stocking in behind the shoe's wall and sole and binds it to the shoe's
bones there (it broke through the rim); `K.in_boot` leaves out the whole foot in a closed boot (可可's toes stood out under the sole);
`even_rim` in `gala.py` evens the opening where a strap was cut off; `F.skin_weights` for straps round an ankle (on the shin alone they dive into it);
`heels_into` bevels the platform's rear and rounds its corners; cosplay heels stand upright. Close views: `seated.mjs` views `shoes,shoes_l,shoes_top`.
`slip_in(over=, fade=, above=)` also puts a waistband under a jumper (强哥's cosplay).

The three lines, eight each (`node pipeline/outfits/eight.mjs <cave|socialite|cos> <out.jpg>`, from the `_seated` pictures):
`captures/outfits/p4/compare/{caves,socialites,cosplays}_eight.jpg`. Older ones: `compare/evening_four.jpg`, `evening_beside_real.jpg`, `table_evening_{1,2}.png`
(可可 still green, 小唐 brown-black), `table_{men,women}.png`; all three lines at one table: `table_all_lines.png`. Frame time on this machine (1920 x 1080, read back, `node captures/wip/faces/outfits/frame.mjs <casts>`): default clothes 5.3 to 8.7 ms (the first page, noisy), the heaviest
mix of evening and cosplay 5.7 to 6.3 ms, four caveman sets 5.2 to 5.5 ms: no cost that can be told from the noise. No weaker machine was tried.

Knees together for every woman, 薇薇安's and 可可's socialites too (decided 2026-12-21; no crossed legs, no second skirt). The stage takes the pose
from the mesh names (skirt, dress, qipao: together), not from an outfit's `legs`. Look at a skirt in the worn form (`hem_look.mjs`,
`worn_set.mjs`), never only in a trial with `&legs=`.

Rules found on the way: a cord round an armhole stands off as soon as the arm comes down (the flesh covers the cloth's edge, not the
cord): paint it; trims are bound to the garment they edge (`w.shell([body])`), not to the skin; necklaces are laid on a shell that
includes the head's mesh and leaves the arms with their fingers out; a recipe that makes the bodice takes the `top` garment out of the overlay (the build bakes the
garment's shade on the skin); the library's stilettos cannot hold the toes, `toigo_mj_cloth_shoes` with `F.heels_into` can;
trims are painted gold or silver in the cloth material, metal goes brown in this room; skirts are shaped for the seated
pose, so judge the figure with `node pipeline/outfits/seated.mjs`, not in the standing studio view; lapels and collars take no weight
from the neck; shoe shafts are dropped under trouser legs; a piece made of single flat things (a module, a pocket square) is one rigid
thing with one set of weights, or it crumples when the arm moves; the web build merges materials that differ only by name.

Found when the sets were worn (none of it shows in the pose checks):

- The stage lifts a hand off the table by its sleeve. A wrist frill as long below as above holds the wrist up and pushes the
  little finger into the glass (`fidget`). Cuffs are flat and frills short on the under side: `K.under_side`, `K.short_under`,
  `limb_cloth(flat=)`. A band on the forearm of the card hand stays under about 5 mm: it lies on the table's edge.
- Leg warmers are flatter on the inner side, the calves lie side by side; bulky trousers at the knee touch the neighbour.
- What is full under a cape is pressed flat there (`K.sink_under`), else it comes through when the arm goes up.
- Two layers of cuff need rings at the same places along the arm: it twists there, and a layer with few rings draws in.
- Tights that follow only the leg bones leave a strip of skin at the lower belly, seen from under the hem: `F.tights(belly=True)`
  (`K.stockings` does it for the opaque ones). The older sets use `F.tights` without it: look at them with `hem_look.mjs`.
- Which layer comes through at a pixel of the picture: `node pipeline/outfits/under_pixel.mjs <cast> <seat> <atlas> x,y`.

## Decisions in force

- 24 outfits (8 people x caveman / socialite / cosplay); names and rows in `docs/redesign/outfits.md`.
- Seated only. No long skirts. Every woman's socialite outfit has stockings and heels; cosplays follow the reference
  pictures in `.tools/dl/ref_mascots/` piece for piece, hems above the knee, opaque white stockings where the pictures
  have them. Tails: whale (小唐), cat (薇薇安), dragon (王姐). No wings this pass.
- Never nudity: every short hem has an opaque layer under it (tights with an opaque top, or `under_shorts`).
- Cosplay: no real names, no logos, no change to a face to resemble anyone. 托尼's cosplay is 「猛男发布会」, strongman
  form only; the face part is the face worker's (see `pipeline/outfits/build_needs.md` need 9).

## How a trial is made and checked (all local; the shared dev server on 5173 is used, never started or stopped)

    bash pipeline/outfits/p3.sh <spec name> <recipe> <apart|together|crossed> [redo]   # ROUNDS=1: no heels, or poses already read with the heels on
    node pipeline/outfits/views.mjs captures/outfits/p3/game/<name> trial_<name> <legs> captures/outfits/p3/poses/<name>.json   # 24 views
    node pipeline/outfits/feet.mjs captures/outfits/p3/game/<name> trial_<name> <legs>      # close views: feet, profile, lap
    python pipeline/outfits/check_table.py [names]                                          # numeric checks of all trials
    node pipeline/outfits/probe_long.mjs trial_<name> [legs] [seat] [metres]                # over-long triangles after skinning, in the page
    node pipeline/outfits/probe_page.mjs trial_<name> [legs]                                # meshes and materials the page has

- specs: `pipeline/outfits/make_trial_specs.mjs` (names `p3_*`); recipes: `pipeline/outfits/props/try_on.py` (`RECIPES`);
  helpers `fit.py`, `pieces.py`, `props_lib.py` beside it.
- per trial: `captures/outfits/p3/build/<name>/` (the build, `props.glb`, `outfit.json`), Blender renders
  `captures/outfits/p3/blender/<name>/`, game sheet `captures/outfits/p3/game/<name>/_views_classes.png` with the single
  pictures beside it, close views `_close.png` (heeled outfits only), logs `captures/outfits/p3/logs/`.
- What the build-script owner builds from: `pipeline/outfits/build_needs.md` (need 0 says what is current, the file
  formats, and the first test: `p3_qiang_ge_cos`, then `p3_wang_jie_soc`).

## State

Views: all 24 sheets were looked at at sheet size (cells about 400 px): no spike, tear or see-through strip seen in any.
Ten outfits were rebuilt after their full sheet was looked at (the eight women's socialite and cosplay sets, 强哥's
socialite and cosplay): of their last build only four cells (across at rest and in a play, own view down, left
neighbour in the slam) and the close views were looked at again.
Numeric = failing (piece, pose) pairs out of 13 poses per piece (an edge over 1.6 times its built length, or points in
the cushion or under the floor); stricter than the eye. Total 47.

| Trial | Recipe | Legs | Pieces | Triangles in props | Numeric | Which |
|---|---|---|---|---|---|---|
| `p3_lao_zhou_cave` | `cave_shareholder` | apart | 4 | 5108 | 1 | fur_edges 1 (x1.8) |
| `p3_lao_zhou_soc` | `cellar` | apart | 2 | 836 | 0 | - |
| `p3_lao_zhou_cos` | `biker` | apart | 3 | 1234 | 0 | - |
| `p3_vivian_cave` | `cave_hr` | together | 4 | 4604 | 0 | - |
| `p3_vivian_soc` | `redcarpet` | crossed | 5 | 8156 | 0 | - |
| `p3_vivian_cos` | `cat` | together | 11 | 11212 | 6 | cat_skirt 1 (x1.59), bell_sleeve_r 5 (x1.74) |
| `p3_a_jie_cave` | `cave_handmade` | apart | 3 | 2138 | 9 | fur_vest 9 (x2.95) |
| `p3_a_jie_soc` | `ipo` | apart | 3 | 1248 | 0 | - |
| `p3_a_jie_cos` | `plain` | apart | 0 | 0 | 0 | - |
| `p3_wang_jie_cave` | `cave_matriarch` | together | 4 | 3104 | 0 | - |
| `p3_wang_jie_soc` | `oldmoney` | together | 8 | 7224 | 0 | - |
| `p3_wang_jie_cos` | `dragon` | together | 11 | 19600 | 17 | cape_layers 7 (x2.37), dragon_sleeve_r 10 (x2.14) |
| `p3_xiao_tang_cave` | `cave_intern` | together | 4 | 4416 | 4 | hide_skirt 4 (x1.16) |
| `p3_xiao_tang_soc` | `firstparty` | together | 4 | 9204 | 0 | - |
| `p3_xiao_tang_cos` | `whale` | together | 12 | 17948 | 6 | maid_skirt 6 (x1.71) |
| `p3_tony_cave` | `cave_method` | apart | 1 | 332 | 0 | - |
| `p3_tony_soc` | `client_pays` | apart | 2 | 404 | 0 | - |
| `p3_tony_cos` | `plain` | apart | 0 | 0 | 0 | - |
| `p3_qiang_ge_cave` | `plain` | apart | 0 | 0 | 0 | - |
| `p3_qiang_ge_soc` | `windfall` | apart | 2 | 880 | 0 | - |
| `p3_qiang_ge_cos` | `outram` | apart | 3 | 1476 | 0 | - |
| `p3_keke_cave` | `cave_draft` | together | 2 | 1380 | 0 | - |
| `p3_keke_soc` | `gallery` | crossed | 5 | 6960 | 0 | - |
| `p3_keke_cos` | `scholar` | together | 12 | 19320 | 4 | tassel_cord 4 (x2.58) |

Built with the final code: the four cosplays, the four women's socialites, `p3_qiang_ge_cos`. The other men's sets and
the caveman line were built before the last fix (element weights held on the vertices) and not rebuilt; that fix only
changes builds that put a sphere between rigid elements, and their sheets show nothing wrong.

## Facts found in pass 3

- Library high heels are modelled pitched round a flat foot. `stand_shoes` (fit.py) carries them back to the flat foot
  and binds heel and arch to `foot_*`, toe box to `ball_*`; the stance then stands them (stilettos 0.78 rad, 65 mm).
  The carry-back angle is an estimate from the shoe's tip (52 to 53 degrees; the stance pitches 45). The low toe cap
  does not hold the toes: they lie over it in their stockings (close views only). Need 12 of `build_needs.md`.
- The build's `_AO` is baked with the pitched shoe standing through the foot: black patches on a carried-back shoe
  until lifted (done in `stand_shoes`).
- A piece's own bone weights must not be looked up by vertex index: the sphere primitive welds its poles and later
  vertices fill the gaps. That tore the dragon's ankle and skirt flowers. Fixed in `props_lib.py` (`Build._stamp`).
- Sheer stockings: the mix is in linear colour; black needs base 0.82 (0.6 reads as a tanned leg). Need 10.
- Satin at roughness 0.3 reads as wet vinyl on a tight dress; 0.5 with `env` 0.55 is in use.
- A scripted skirt is let fall like cloth (`Skirt._settle`); a ruffle under its hem lies on the cushion.
- Necklaces, knots, brooches: no weight from the arms (`ON_CHEST`), or they stretch when an arm reaches.
- Leg warmers must follow the calf's skin, not a tube round the bone: the calf is off the bone's line.
- A shoe left as it came keeps the build's hidden-skin list; making it again from a low flat shoe showed the foot.
- Stage `solids()` has no backrest; the chair gap comes from `client/public/models/room/room.json`.
- Two batches at once made `pose_dump.mjs` hang; run one batch at a time (it now has a 3 minute limit).

## Open

1. (Done in pass 4: heels refitted, no library pumps in use.)
2. Numeric residue: dragon cape and right sleeve, cat right sleeve, whale skirt, scholar tassel cord, 阿杰's fur vest.
3. Men's suits take one dye for the whole mesh and keep their own tie or bow tie (老周 wine jacket, 托尼 blue suit,
   阿杰 velvet suit): needs 1 and 2 of `build_needs.md`.
4. 老周's biker cosplay reads as a tight leather top: no CC0 jacket mesh fits. 托尼's caveman set does not read as one.
5. Own view: bell sleeves (cat, dragon) cover about a third of it during a play; capelet and stole rims fill the
   bottom of the own-down view (scholar, 小唐's cave cape, 王姐's stole). A design or client decision (asked in the sheet).
6. Not made: strongman face and body, hair and make-up per outfit, wings, rings; tails ride the pelvis (no chain).
7. Not checked: the raised foot of `crossed` from the neighbour seats at full size; one cell of 王姐's caveman sheet
   (`phone_glass`) was shot with the wrong camera.

## Trial folders under `client/public/models/v2/`

All 77 are unused by the game: nothing in `client/src`, `go-server`, `scripts` or `shared` names one, and `vite.config.ts` leaves `trial_*` out of the build.
Together 100,008 KB. None is deleted (decision of the coordinator). Sizes in KB, names without `trial_`.

- Pass 4 (23, 33,183 KB, and since 2026-12-22 the eight `p4_<id>_usual`), the sources the official sets were taken from; `p4.sh` writes them again, `worn.mjs` and `seated.mjs` read them only while a set is reworked: `p4_a_jie_cave` 1,920, `p4_a_jie_cos` 1,376, `p4_a_jie_soc` 1,338, `p4_keke_cave` 1,811, `p4_keke_cos` 1,353, `p4_keke_soc` 1,119, `p4_lao_zhou_cave` 1,256, `p4_lao_zhou_cos` 1,363, `p4_lao_zhou_soc` 1,221, `p4_qiang_ge_cave` 1,490, `p4_qiang_ge_cos` 1,518, `p4_qiang_ge_soc` 1,255, `p4_tony_cave` 1,910, `p4_tony_soc` 1,216, `p4_vivian_cave` 1,806, `p4_vivian_cos` 1,330, `p4_vivian_soc` 1,118, `p4_wang_jie_cave` 1,921, `p4_wang_jie_cos` 1,237, `p4_wang_jie_soc` 1,540, `p4_xiao_tang_cave` 1,764, `p4_xiao_tang_cos` 1,204, `p4_xiao_tang_soc` 1,117.
- Pass 3 (24, 29,356 KB): `p3_a_jie_cave` 1,367, `p3_a_jie_cos` 1,111, `p3_a_jie_soc` 1,319, `p3_keke_cave` 1,155, `p3_keke_cos` 1,506, `p3_keke_soc` 1,189, `p3_lao_zhou_cave` 1,061, `p3_lao_zhou_cos` 1,135, `p3_lao_zhou_soc` 1,129, `p3_qiang_ge_cave` 1,227, `p3_qiang_ge_cos` 1,184, `p3_qiang_ge_soc` 1,081, `p3_tony_cave` 1,095, `p3_tony_cos` 1,092, `p3_tony_soc` 1,118, `p3_vivian_cave` 1,296, `p3_vivian_cos` 1,271, `p3_vivian_soc` 1,496, `p3_wang_jie_cave` 1,207, `p3_wang_jie_cos` 1,329, `p3_wang_jie_soc` 1,255, `p3_xiao_tang_cave` 1,206, `p3_xiao_tang_cos` 1,231, `p3_xiao_tang_soc` 1,296.
- Pass 2 (18, 22,780 KB): `a_jie_furvest` 1,334, `a_jie_grey` 1,004, `keke_cos` 1,177, `keke_scholar` 1,185, `lao_zhou_biker` 1,124, `lao_zhou_robe` 1,057, `qiang_ge_gold` 1,057, `qiang_ge_outram` 1,168, `tony_bluesuit` 1,049, `vivian_cat` 1,148, `vivian_gown` 1,510, `wang_jie_dragon` 1,344, `wang_jie_leopard` 1,607, `wang_jie_oldmoney` 1,458, `xiao_tang_black` 1,725, `xiao_tang_cos` 1,193, `xiao_tang_poncho` 1,407, `xiao_tang_whale` 1,233.
- Hair and face trials (12, 14,689 KB): `hair_a_jie` 1,125, `hair_cos_keke` 1,600, `hair_cos_vivian` 1,206, `hair_cos_wang_jie` 1,385, `hair_cos_xiao_tang` 1,349, `hair_keke` 1,245, `hair_lao_zhou` 1,145, `hair_qiang_ge` 1,044, `hair_tony` 1,130, `hair_vivian` 1,243, `hair_wang_jie` 1,168, `hair_xiao_tang` 1,049.

## Changed but not created by the outfit worker

- MPFB data folder (`.tools/blender-4.5.18-windows-x64/portable/extensions/.user/user_default/mpfb/data/`): 39 fetched
  folders in `clothes/`, 3 in `hair/`; `clothes/el_toba_jacket_t01/Jacket_T01.mhclo` re-encoded Latin-1 to UTF-8.
- `docs/redesign/asset-credits.md`: the Outfits section.
- `client/src/stage/Character.ts` and `pipeline/tools/optimize_glb.mjs` (`sequin`, `cheek_paint`): see the last section of `faces.md`.
- `pipeline/tools/tailor.mjs` (`ribs`, paired rib cuffs, and on 2026-12-22 `bleed`, 2 without it) and `pipeline/blender/build_character.py` (`soften`):
  noted in `faces.md`; nothing changes for a garment that does not name them.
- `client/public/models/v2/trial_tony_bluesuit/body.glb` (pass 2, my own trial folder): head texture overlay.
- Outside the project: `C:\captures\outfits\p3\pose_test\` held 7 PNG pose renders (about 2 MB) written on 2026-12-18
  by a scratch script of mine through `props/shots.py`, whose relative render path Blender resolved from the drive
  root. `shots.py` now makes its paths absolute; the folder was removed after its contents were listed. The three empty
  parent folders `C:\captures`, `C:\captures\outfits`, `C:\captures\outfits\p3` were left as they are.
