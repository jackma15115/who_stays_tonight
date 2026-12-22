# Hands, grips, legs under the glass: handoff

Stream owner files: `client/src/stage/Puppet.ts`, `Performer.ts`, `demo.ts`, `clip.ts`, `Cards.ts`,
`scripts/capture/stage_clip.mjs`, `stage_shots.mjs` and the `_*.mjs` helpers. Nothing is committed.
Typecheck for `client/src/(stage|main)` is clean and the stage loads both quartets as of this note
(62 leg solids, `__stage.clip()` empty at rest).

## Done and accepted by the coordinator

- Hand grips (fan, phone, card pull, resting), first-person fan covering the palm, thumb on its pad,
  forearm twist shared with the forearm bone (`GRIP.forearm`).
- Things lie on the glass itself (`TABLE_COVER = 0`); sleeves kept 3 mm off it (`SLEEVE_CLEAR`).
- Seated legs: feet placed from the measured shoes inside each seat's wedge of floor, per-character
  `STANCES`, short legs sit forward (`SEAT_FORWARD`), slump slides the hips forward.
- Leg poses `apart`, `together`, `crossed` (`Stance.pose`, `stanceFor(id, legs?)`,
  `puppet.setStance({ pose })`, `&legs=a,b,c,d`, `__stage.legs(seat, pose)`); a skirt or dress mesh name
  defaults to `together`.
- Leg check in `clip.ts` (`findClipping(..., solids)`): legs against the chairs and the table base, other
  characters' legs and the own other leg below the knee.
- `window.__stage.controls` (`StageControls`, `StageState` in `demo.ts`) and `mountStageHud(container, controls)`.
- Capture helpers pass `&nohud` unless `HUD=1`.

Full clip result on the code as it is now (three runs per quartet, `clip2_a1..3.txt`, `clip2_b1..3.txt`):
all six exit 0, 0 failed, 0 moments over 1.5 mm; worst 1.1 mm (phone), play 0.9, win 0.9.
Leg check on the same code (`legs2_*.txt`, acts lose, win, play, slam, phone): apart and together clean in
both quartets; crossed clean except 0.7 mm (keke, calf on own calf); with 75 mm heels on vivian and
wang_jie clean in all three poses (21° lift 55 mm, 26° lift 50 mm). Crossed holds for lao_zhou, vivian,
wang_jie, xiao_tang, tony, keke; a_jie and qiang_ge sit together.

## Closing pass: state

1. High heels: DONE at stand-in level.
   - `Puppet.ts`: `heel` (pitch and ankle lift per side), `toeBones` (the toes' bone kept flat),
     `measureFeet()` solves pitch and lift from every shoe vertex so the lowest point of the heel and of the
     front are both on the floor, and lifts the ankle by the sole's depth (shoes used to stand 6 to 16 mm
     in the floor); `remeasure()` after shoes change; the crossed leg's hanging foot keeps the shoe's angle
     and droops.
   - Stand-in in `demo.ts`: `raiseHeels(root, metres)`, `&heels=0,75,0,75` (mm per seat),
     `__stage.heels(seat, mm)`. It only takes on shoes whose heel is bound to `foot_*` (vivian's boots,
     wang_jie's flats). Stock shoes bind almost nothing to `foot_*`. For the outfit owner: heeled shoes
     must bind heel and arch to `foot_*` and the toe box to `ball_*`.
   - Measured: vivian 75 mm → pitch 21°, lift 56 mm; wang_jie 75 mm → 26°, 50 mm; heel and front level
     within 1 to 2 mm; apart, together, crossed with lose, win, play, slam, phone: no leg contacts.
     Picture: `legs_heels_cast1.png` (retaken on the final code).
2. Crossed legs safe by rule: DONE. `crossed(to)` in `placeFeet` poses the legs, tests the pose with
   `findClipping` (own legs, the seat's cushion, the table), tries the roomier side, then the other, and
   otherwise sits `together` and logs once ("[stage] ... crossed legs do not fit").
   `legState().pose` is the pose in use. Clean for vivian, wang_jie, xiao_tang, keke, lao_zhou, tony;
   a_jie and qiang_ge at seat 2 fall back.
3. Pictures re-captured under the glass table and final light and looked at: DONE (all eight `v2_*` sheets).
   Nothing to fix in the hands. The lose pose's hands are clear of the chair (fingertips 11 to 32 mm outside
   the cushion's side, measured; what looked like fingertips on the column was perspective). Left for the
   character owner: vivian's jacket cuff shows a ragged edge where the hidden part of the arm ends
   (`v2_take_cast1.png`, holder and inner-side panels).
4. Lay spot and first-person take: DONE.
   - Lay: the wrist goal is already held within the arm's reach by the puppet, so the hand lays the card at
     z 0.300 (arms 423 to 428 mm), 0.330 (408 mm), 0.334 to 0.380 (460 to 528 mm), wrist short 0 mm for all
     eight. `Performer.playCard` also steps the card's spot towards the player to `OWN.lay` (0.95); it does
     not trigger for the eight.
   - Take in first person (seat 0): lao_zhou's arm was straight (0.99) and the wrist 11 to 28 mm short when
     coming over the cards and when drawing the card up. Now the cards come nearer until the taking hand is
     within `OWN.reach` (0.93) of the arm from the seated shoulder (`fanHand(low, taking, closer)`, at most
     `OWN.closer` 0.12 m): stretch 0.73 to 0.87 through the take, 0.88 to 0.91 laying, short 0 to 1 mm, for
     lao_zhou and xiao_tang at seat 0. `_takeshort.mjs`, `_lay.mjs`; strips `fp_take_cast1.png` (now),
     `fp_take_cast1_before.png`.
   - A resting hand leaving the table shows 1.5 to 1.8 mm (ring_03_r, thumb_03_r) on the first frame of a
     gesture: a moving contact under the 2 mm limit, as before.
5. Chair boxes from `room.json` `chairs`: DONE. `roomSolids()` in `demo.ts` reads `chairs` (52) and `base`
   (10); the hand copy is gone. Backrest and spines are in the leg check now.
6. Thigh in the seat's front edge (`captures/wip/room/legs_q2_low_b.png`): FIXED. Clothes are cut for
   standing and hung 30 to 37 mm through the cushion (worksuit, wool trousers, jacket tails) while the
   body sank 12 to 17 mm. `Puppet.pressSeat()` (once, after the legs are placed, again after `setStance`
   and `remeasure`) moves every point of body and clothes inside the seat's outline up to 12 mm below the
   cushion top (`SEAT_PRESS`), let down again over 60 mm past the front edge (`SEAT_DRAPE`), through the
   blended skinning. After: 11 to 15 mm everywhere inside the outline, both quartets. 15 to 28 ms per
   character, once (`__stage.pressTimes()`). Pictures: `seat_edge_cast2_seat2.png`, `seat_edge_cast2_seat0.png`.

## Commands (repo root, dev server already on 5173)

- Typecheck: `npx tsc -p tsconfig.client.json 2>&1 | grep -E "client/src/(stage|main)"` (no output is clean)
- Clip check: `node scripts/capture/stage_clip.mjs [--cast a,b,c,d] [--legs ...] [--heels ...]`
  quartets: `lao_zhou,vivian,a_jie,wang_jie` and `xiao_tang,tony,qiang_ge,keke`
- Legs only: `node scripts/capture/_legs.mjs [--cast] [--legs] [--heels] [--acts lose,win,play,slam,phone]`
- Leg sheet: `node scripts/capture/_legshot.mjs out.png [--cast] [--legs] [--heels] [--act lose]`
- First-person pitches: `node scripts/capture/_pitch.mjs out.png [--cast] [--pitches 0,0.6,1.2]`
- Hand sheets: `node scripts/capture/_hands.mjs out.png <fan|phone|take|carry|rest|fp|fp3|win|lose> [--cast] [--seat n]`
- Lay spot and reach: `node scripts/capture/_lay.mjs [--cast] [--tune json]`, `_reach.mjs [--cast]`
- Cushion contact: `node scripts/capture/_seat.mjs [--cast]`
- Free view: `node scripts/capture/_shot.mjs out.png '<code, e.g. __stage.shot({from, at, fov, light})>' [w h cast]`
- Page snippets: `node scripts/capture/_eval.mjs '<code>' [cast]`; bench: `node scripts/capture/_bench.mjs`

Do not edit source files while a check or capture runs: the shared dev server reloads the page.
Patch scripts: uniquely named, in the session scratchpad, not in `$TEMP` (other workers share it).

## Pictures (`captures/wip/hands/final/`)

- `legs_heels_cast1.png`: heels 80 mm on vivian (crossed) and wang_jie (together), through the glass
- `seat_edge_cast2_seat2.png`, `seat_edge_cast2_seat0.png`: thighs on the seat's front edge after the press
- `v2_win_cast1.png`, `v2_win_cast2.png`, `v2_lose_cast1.png`, `v2_lose_cast2.png`, `v2_fp_cast1.png`,
  `v2_take_cast1.png`, `v2_carry_cast2.png`, `v2_rest_cast1.png`: hand sheets under the glass table
- `fp_pitch_cast1.png`, `fp_pitch_cast2.png`: first person at pitch 0, 0.6, 1.2
- `legs_mixed_cast1.png` (apart, crossed, apart, together), `legs_apart_cast2.png`; `hud_on.png`
- `clip_a1..3.txt`, `clip_b1..3.txt`: the full clip runs at acceptance (before heels, press, chairs list)
- older, from before the glass table: `win_cast2_seat*.png`, `lose_cast2_seat*.png`, `take_*.png`,
  `carry_seat1.png`, `rest_*.png`, `fp_views*.png`, `wrist_before_*.png`, `wrist_after_*.png`

## Next

Nothing open in this stream. For others: heeled outfit shoes need heel and arch bound to `foot_*` and the
toe box to `ball_*`; vivian's jacket cuff edge (character owner).
