# Room stream: handoff

Written 2026-12-21. The restyle is finished in both steps: Step 1 (glass table, pendant, light level, front wall), the four light fixes, and Step 2 (the rest of the room). Light level B is the user's choice and is the baked default. Nothing is committed.

## State on disk

`room.glb`, `room.json`, `lightmap.webp` and `flicker.webp` come from one rebuild of the present `pipeline/room/build_room.py`. `Room.ts`, `content.ts` and `preview.ts` typecheck clean. No edit is half applied.

Copies, should a step have to be redone or taken back (all in `captures/wip/room/`):

- Before Step 2: `step1_build_room.py`, `fixes_Room.ts` (Step 1 plus the four fixes), `step1_content.ts`.
- Step 2 as patches on those copies, in order: `patch_s2_build.py`, `patch_s2b_build.py` (build); `patch_s2_ts.py`, `patch_s2b_ts.py`, `patch_s2c_ts.py` (game). A few small edits came after them by hand: the phone on the camp bed tipped the other way, lighter ducts and slab, the evacuation plan removed, the door's lettering moved clear of its pull, rain and ticker speeds.
- The third pass (felt table, red banners): `pass3_build_room.py`, `pass3_Room.ts`, `pass3_content.ts`, `pass3_room.glb`, `pass3_room.json`, `pass3_lightmap.webp`, `pass3_flicker.webp`.

## The light (level B)

| Light | What | Value |
|---|---|---|
| `room.key` | the pendant: the only light with shadows, 4096 shadow map, colour 0xffe2c6, cone 0.75 rad, penumbra 0.55, at (0, 2.25, 0) | 7.0 cd; soft shadows from `softShadow.ts`, shadow strength 0.8 (a fifth gets through, as bounce from chests and table) |
| `key.map` | a picture over the lamp's cone with a soft dark patch towards the player's seat (`ROOM_LOOK.ownShade`) | 0.7 |
| `room.through` | the lamp below the glass, shadowless, soft | 0.3 of the lamp |
| `room.fill` | nearly grey fill from behind the player's head (0xeceaf0) | 1.2 cd |
| `room.rim` | cool, nearly grey rim from the window side (0xd3def2; a bluer one turns shaded cloth navy, and so does a bluer `fill`, now 0xeceaf0), shadowless, at (0, 2.45, 3.3) aimed at (0, 1.1, 0), cone 0.5 rad, penumbra 0.7 | 3.5 cd |
| `room.bounce` | what the table throws back up (0xdde6f2), shadowless, from just under the glass straight up, cone 1.25 rad, reach 2.4 m; follows the lamp's level | 0.28 cd |
| ambient | the room probe with most colour taken out, cold tint | 0.7 |

For the hair and face owners: the rim reaches the table from ahead of the player at about 25 degrees above the horizontal. It lights the tops and the window-side edges of heads and shoulders; a face turned to the table gets none of it. The bounce gives eye sockets and the underside of chins about a twentieth of what the lamp gives the face. Both are in `ROOM_LOOK` (`rim`, `bounce`) and can be tried live through `__room.look` and `__room.applyLook()`.

`FACE_STOCK` in `props/tableProps.ts` is `#d3cec5` (was `#ebe6dc`): with the patch in the lamp, the player's own hand of cards is at about 0.2 in luma, level with the faces (was 0.46).

The three levels of Step 1, if the choice changes: A is `--key 8.9` with `ROOM_LOOK.fill` 1.53, C is `--key 5.1` with 0.87 (B is 7.0 and 1.2).

## What is in the room

Game coordinates: the player sits at z = -0.82 looking towards +z, their left is +x. The room is x -6 to 6, z -4.6 to 7.2, 2.8 high; the beam with the clock is at z 4.2.

- **Card table** (Step 1): glass top on a black steel base, four mesh meeting chairs with an open gap under the back, black tube pendant. On the table one coffee and one energy can; by the chairs two backpacks and the flexes.
- **Ceiling**: the bare slab in charcoal. Round ducts at 2.55 (along the right wall, and two branches across the room at z -2.1 and z 0.3), two ladder trays of cable at 2.74, sixteen linear fittings on wires at 2.40 in four lines (x -4.5, -1.5, 1.5, 4.5). Two fittings are on, behind the player (x -4.5 and 4.5, z -3.3); one is failing, far right beyond the beam (-4.5, 5.75), and flickers through `flicker.webp`; the rest are off. Rule kept in the layout: within 40 degrees of straight ahead nothing hangs lower than the eye plus 0.36 m for each metre away, so nothing crosses the lettering on the beam.
- **Camera**: a white collar and smoked dome under the beam below the clock, one red light (`room.json` `camera`), which dips every 2.4 s.
- **Desks**: white sit-stand desks on black legs, monitors on arms, black mesh task chairs, hoodies on some backs, backpacks, cans, paper. Three rows ahead (z 3.0, 4.95, 6.72), two desks on the right, three behind the player. Three desks are left raised: (-3.65, 4.95), (3.65, 6.72), (-4.45, -2.75).
- **Glass office**: against the left windows, x 3.2 to 6, z 0.3 to 3.06 (`room.json` `office`). Black steel frame, a door with a long pull in the middle of its long wall, inside it a long dark desk, a monitor, and a high-backed leather chair turned to the card table. Unlit. Its glass is the part `office_glass`, drawn by the game: smoke, a frosted band at desk height, 「总经理室 GENERAL MANAGER」 cut out of the band on the door, and a faint mirror of the room.
- **Left wall, behind the office**: the one accent wall (deep cold blue), the fourth slogan on it as a neon sign, under it a sofa, a low table with a mug and a tub of noodles, a pouf, a floor lamp that is off, a tree in a dark planter.
- **Right wall**: plain. The third slogan on an LED ticker that runs, the glass board, under it the camp bed with a sleeping bag, a pillow, slippers and a phone left on with its screen lit; the leaderboard display; the coffee point (counter and machine) towards the back.
- **Behind the player**: charcoal wall, a drinks fridge that is lit, a snack shelf, the door with a card reader and the exit sign, the printer.
- **Windows**: dark blinds, dark casings under them, rain on the glass (in the skyline's shader: runs of water bend and blur the city's lights and move down slowly; from the seat it is a slow shimmer, not single drops; `ROOM_LOOK.rain`, 0 for a dry night).

Gone: wooden desks and their tops, pedestals, cardboard boxes, carts, crates, steel shelves, cabinets, the suspended ceiling grid with its panels and outlets, dado rail, surface trunking, wall grilles, the red signs (extinguisher, alarm, evacuation plan, no-smoking), terracotta pots, the walnut door, the red and yellow noodle tubs, the rubber duck, pillows and thermos flasks.

## `room.json`

As after Step 1 (`props`, `base`, `chairs`, `glass`, `key`, `lampLow`, `lampBulb`, `lampRadius`, `tints`, `surfaces`, `screens`), and now:

- `troffers`: the two lit fittings; `flicker`: the failing one and its map's scale.
- `camera`: where the camera's red light is.
- `office`: the glass office's extent in x and z.

`demo.ts` still uses its own hard-coded chair boxes for the clip check; `chairs` is there when its owner wants it.

## `content.ts`

Exported names are kept; `RoomContent` has one new member, `officeGlass` (the office's glass, a texture with alpha).

- `banners`: two as wall lettering (3.3 by 0.46), the third on an LED ticker and the fourth as a neon sign (2.4 by 0.4 each). The texts are unchanged.
- `whiteboard`: now the glass board: dark glass, pale marker, grey notes; the heading 「今晚谁加班？」 is kept. Level `SIGN_LEVEL`.
- `television`: the league table 「本月加班时长榜」 in a cold palette, red only on the first row.
- `clock`, `posters`: as after Step 1.

## Commands

All from the repository root; the dev server on 5173 must be up.

```sh
sh pipeline/room/rebuild.sh --lm 2048                      # about 2 min 30 s; do not edit the script while it runs
npx tsc -p tsconfig.client.json 2>&1 | grep -E "client/src/(stage|main)"   # must print nothing
node pipeline/room/room_shots.mjs <out dir> <tag> 1440 900 front,left,right,down [cast]
node pipeline/room/room_shots.mjs <out dir> <tag> 800 1280 front,down [cast]               # portrait
node pipeline/room/light_levels.mjs captures/wip/room <tag> <cast>                          # <tag>_levels.jpg
node pipeline/room/look_variants.mjs captures/wip/room <tag> <cast> 1440 900 0 0.12 name=js ...
node captures/wip/room/p3_checks.mjs [cast]                # clip() and frame time with and without the room
node captures/wip/room/eval.mjs <cast> '<js returning a value>' [seconds]
```

Views of `room_shots.mjs`: `front`, `halfleft`, `left`, `farleft`, `halfright`, `right`, `farright`, `back`, `backright`, `behind`, `down`, `up`, `level`.
Casts: `lao_zhou,vivian,a_jie,wang_jie` and `keke,tony,qiang_ge,xiao_tang`.
Build options: `--key`, `--fill`, `--linear` (the lit fittings, 80), `--fridge`, `--phone`, `--washers`, `--sky-boost`, `--screen-boost`.

## Pictures

Final, in `captures/wip/room/final2/`:

- `q1_sheet.jpg`: the first quartet, twelve directions on one sheet; single frames `q1_front.png`, `q1_halfleft.png`, `q1_left.png`, `q1_farleft.png`, `q1_halfright.png`, `q1_right.png`, `q1_farright.png`, `q1_back.png`, `q1_behind.png`, `q1_backright.png`, `q1_up.png`, `q1_down.png`.
- `q2_sheet.jpg`: the second quartet, eight directions; single frames `q2_*.png`.
- `portrait_sheet.jpg`: portrait, both quartets; single frames `portrait_q1_*.png`, `portrait_q2_*.png`.
- `close_sheet.jpg`: six close views from the final build; single frames `close_office.png` (the office's glass and door), `close_bed.png` (camp bed and glass board), `close_windows.png` (rain on the city), `close_ceiling.png` (the whole room from behind the player's seat), `close_lounge.png` (sofa and neon), `close_coffee.png` (the right-hand desks and the leaderboard).

The four fixes, in `captures/wip/room/`: `f5_front.png`, `f5_down.png`, `f5b_front.png`, `f5b_down.png`, `f4_top.png` (from above, cut at 0.70 m: the ring is gone).

## Checks

- `__stage.clip()`: `[]` for both quartets.
- Frame time, front view, final build, five runs each on a quiet machine: 3.6 to 3.7 ms for the first quartet (2.95 to 2.97 ms with the room hidden), 3.8 to 4.1 ms for the second (3.0 to 3.2 ms hidden). The room costs 0.7 to 0.8 ms, as after Step 1; of that the two new lights are about 0.1 ms and the larger shadow map about 0.1 ms. While other workers' captures were running, single runs reached 5.4 ms, and 4.4 ms with the room hidden in the same run: that is the machine, not the room.
- Download: `room.glb` 2,634,352 bytes, `lightmap.webp` 353,486, `flicker.webp` 56,496, `room.json` 19,783: 3.1 MB in all (7.0 MB after Step 1). The room is 99,039 triangles and 54 draw calls; the front frame of the first quartet is 293,000 triangles in 186 draw calls.
- Typecheck clean for the stage files. `LAYOUT` and the `Stage` API untouched.

## Known and open

- The rooms behind the player are dark on purpose; the wall there is only just readable. `--linear` raises the two lit fittings, `--fill` the whole room.
- From the player's seat the coffee point is partly behind the right-hand rear column, and the fridge shows as a lit strip beside it.
- The exit sign over the door is the usual green; it is behind a column from the player's seat.
- `build_room.py` still loads the downloaded props of the earlier passes without placing them (see the credits file); deleting those loads would shorten the build by a few seconds.
- `pause(true)` in `demo.ts` no longer freezes the heads, so face measurements between variants are noisy.
- Legs: nothing reported by `clip()`. In `legs_q2_low_b.png` (Step 1) the thigh of the player in overalls looks as if it dips into the front edge of the seat: for the hands worker to judge.

## The cans' flicker (2026-12-23)

The user saw stripes flickering on the cups. It was the black 续命 cans: every can on the table, in the menu and at the player's seat (the coffee cup with its lid was steady). In `createCan` (`client/src/stage/props/tableProps.ts`), the metal lathe ran a full-height wall at the label's own radius, between foot and shoulder. The two surfaces fought over the depth of every pixel, so dark aluminium stripes crawled over the label. Now that stretch of metal runs 0.5 mm inside the label, where it cannot be seen. The foot, shoulder, rim and lid have the same points and normals as before, so the can looks the same. Frame-to-frame change over the can (mean luma per pixel, 30 frames at 1366x768): menu 3.3 to 0.3, seat 4.4 to 0.4; the steady coffee cup next to it measures 0.2 to 0.4. Pictures are in `captures/wip/room/cup_flicker/`: `menu_can_before_strip.png` and `menu_can_after_strip.png`, `seat_can_before_strip.png` and `seat_can_after_strip.png` (six frames each, 4x), and `seat_after_full_1366.png`.
