# Hair generator: handoff

State (2026-12-22, 06:00): **the new default styles are official**: `vivian`, `keke`, `tony`, `a_jie`, `wang_jie`, `lao_zhou` and the set style
`soc_a_jie` in `pipeline/hair/styles/` were replaced by the face round's trial styles (`captures/wip/faces/dec22/<id>_hair.json`) and built into the eight
characters and every set that wears them (see `faces.md`, "Roll-out": who built what last). `xiao_tang`, `qiang_ge` and the set styles `cos_*`, `soc_vivian`,
`soc_keke` are unchanged. The styles as they were: `.tools/backup/faces_dec22/hair_styles/`. Triangles now: 薇薇安 8,738, 可可 8,344, 托尼 10,536,
阿杰 8,234, 王姐 10,077, 老周 11,653 (the table under "Numbers" is older).

## For the faces owner

- **Ready to wire:** `"hair_style": "cos_xiao_tang"`, `"cos_wang_jie"`, `"cos_vivian"`, `"cos_keke"`. 小唐's is already in `xiao_tang.cos.json` and in the game. The build needs nothing new; `build_hair` and the result's properties are unchanged.
- **Two default looks changed after your last rebuild:** `wang_jie` (grey at the hairline, a lighter knot) and `lao_zhou` (calmer outline over the crown). Build 王姐 and 老周 again to pick them up. The other six are unchanged.
- No change to the loader or the optimiser is needed. One old wish, not built or measured: a strand highlight in the shader (Kajiya-Kay along V of the UVs, root to tip on every lock) that moves with the head; the baked band (`colour.sheen.strength`) would then be halved.

## For the outfits owner

`on_head` in `pipeline/outfits/props/pieces.py` lays pieces on the hair (it is part of `head_shell`), so they sit right on the fuller hair without new numbers. The hair is built for these places:

| who | piece | where | in the hair |
|---|---|---|---|
| 小唐 | maid band | over the crown, ear to ear, just behind the fringe | the hair parts across the crown there; the standing strand comes up in front of it |
| 小唐 | whale ears | bearing 90, over the ears | between the front lock and the back hair |
| 王姐 | horns | bearing 50, elevation 50, both sides | they come out through the hair; nothing stands higher there |
| 薇薇安 | cat ears | bearing 36, elevation 58, both sides | free; the buns sit behind them at bearing 104, elevation 44, radius 3.4 cm |
| 可可 | flower and ribbon | her right, bearing -80, elevation 34 | the fringe is parted at that side and swept to the corner of the left eye |

Seen in the trial pictures, not hair:
- 薇薇安's two cat ears meet in the middle of the head; the mascot has them far apart. A larger bearing (about 60) is the first thing to try.
- Her stars and 可可's flower stand on edge from the front: the piece takes its direction from the one lock it hits. The direction from the skull's middle, or an average over a few hits round the place, would be steady.
- The mascot wears the flower on her left; the outfit puts it on her right. If it moves, the fringe has to be mirrored (`fringe, long side` and `short side` in `cos_keke.json`).
- 王姐's cape reaches back about as far as the front of the backrest.

## Verdict: cosplay styles

Judged beside the mascots in `.tools/dl/ref_mascots/` (looked at only; the idea of each hairstyle is theirs, nothing was copied from the files). Pictures in `captures/wip/hair/cos/`: `sheet_<id>.jpg` (mascot; front, three-quarter, back), `game_player_view.png` (1920 x 1080 as the player sees it; 可可 plays), `game_all_four.png` (all four, from a corner of the room), `official_xiao_tang_poses.jpg` (the official outfit in rest, play, slam, phone).

| style | recognisable? | still short of the mascot |
|---|---|---|
| `cos_xiao_tang` | yes | the ends are waves, not the big open curls |
| `cos_wang_jie` | yes | less wild at the sides; the lilac shows only in the lower half |
| `cos_vivian` | yes | the pink ends lose much of their light in the dim room; same calmer waves |
| `cos_keke` | yes | the ends do not loop outwards; from behind a rather plain curtain |

Long hair against the poses (17 moments of rest, play, slam, phone; `pose_check.py`): hair points more than 2 mm inside body, clothes, scripted pieces or chair.

| style | rest and slam | play, worst | phone, worst | chair |
|---|---|---|---|---|
| `cos_xiao_tang` | up to 4 points, 5 mm | 8 (14 mm) | 39 (27 mm) | 0 |
| the same, official outfit | up to 3 (12 mm, tail bow) | 27 (11 mm) | 10 (11 mm) | 0 |
| `cos_wang_jie` | 1 (25 mm) | 50 (14 mm) | 101 (29 mm) | 0 |
| `cos_vivian` | 0 | 1 (3 mm) | 65 (21 mm) | 0 |
| `cos_keke` | 0 | 53 (17 mm) | 0 | 0 |

- **Not fully clean:** when the right hand reaches across for the phone (about 0.2 to 0.5 s into the gesture), the tips of the right front lock pass through the forearm. When a card is played, the lock touches the raised upper arm (about 0.5 to 0.75 s). Looked at frame by frame on 王姐: it reads as hair lying over the sleeve. No shorter variant was made; the way to one is a lower `to` in the flow `side` (tips end at about -0.28 instead of -0.47).
- The check finds points up to 3 cm deep and looks at points, not at the strips between them. Not checked: win, lose, sip and point gestures, the other seats, frame time with four such heads.

## Verdict: default styles

`captures/wip/hair/eight_before_after.jpg` and `game_a.png`, `game_b.png`, `game_c.png` (before the last change to 王姐 and 老周).

| id | holds at close range? | still wrong |
|---|---|---|
| `vivian` | yes | short dark dashes along the parting in three-quarter view: the raised roots of the far side seen from the side. A lighter cap did not help |
| `xiao_tang` | yes | the parting's back end shows as a straight step in colour |
| `a_jie` | yes | the thin fringe locks are a little stringy |
| `wang_jie` | yes | from behind a small pale sliver under the knot |
| `keke` | yes | a small kink in the outline at eye height |
| `lao_zhou` | yes | the outline over the crown is calmer, not smooth |
| `tony` | yes | the hairline is a hard edge with a small notch at the parting |
| `qiang_ge` | yes (little hair shows) | nothing seen |

## Numbers (hair GLB in the trial folders; one mesh, one material, one draw call, one 1024 atlas; budget 12,000)

| style | triangles | bytes | | style | triangles | bytes |
|---|---|---|---|---|---|---|
| `cos_xiao_tang` | 10,850 | 176,240 | | `a_jie` | 6,134 | 128,584 |
| `cos_wang_jie` | 10,562 | 163,328 | | `wang_jie` | 7,028 | 138,764 |
| `cos_vivian` | 11,890 | 182,836 | | `keke` | 6,050 | 126,196 |
| `cos_keke` | 10,294 | 164,940 | | `lao_zhou` | 6,726 | 133,360 |
| `vivian` | 7,448 | 136,584 | | `tony` | 4,760 | 110,604 |
| `xiao_tang` | 7,022 | 137,836 | | `qiang_ge` | 2,522 | 92,068 |

## How it works

- `pipeline/hair/flow.py`, the core. A style draws **flows**: smooth hair surfaces through a few guide lines on the measured head. **Locks** are strips cut from a flow's surface; each narrows to a point by its shape, so edges are smoothed by MSAA and no alpha dots are left. Its docstring is the format of flows and locks.
- `pipeline/hair/hairgen.py`, the entry (`build_hair`): measures the head, adds cap and parting, colours, skinning. Its docstring is the format of the rest of a style.
- `pipeline/hair/strands.py`, the atlas (`atlas/strands*.png`, made again when the script is newer). `colour.light` (0..1) takes a paler atlas: a texture can only darken, and grey strands make white hair grey.

What was learnt, so it is not tried again:
- Hair combed back starts at `["l", u, -0.0012, 0.0012]`: a hair's breadth in front of the hairline, flat on the skin.
- Hair that falls from a parting has to pass **below** the hairline at the front (elevation 11 or less at bearing 14), or a dark hollow opens.
- A swept-back front without a visor (2026-12-22, trial styles of 老周, 托尼, `soc_a_jie`): raise the hairline onto the slope of the skull
  (`hairline.raise` 4 to 6), roots flat on the skin, pointed (`root` 0.05, `grow` 0.12) and uneven (`slant`, `ragged`), a tier of fine edge hairs.
  `hairline.paint_up` lifts the painted scalp's edge to where such roots close (negative: lower, into the roots' own shadow).
- A centre parting without a band (薇薇安, 2026-12-22): the front guides leave the parting and run down and out to the temples (bearing 13/22,
  27/7, 39/-11 at 4.8 to 10 mm), the hairline raised 8, the parting begins 35 degrees over; a level first guide along the hairline makes a band
  with a straight lower edge and a notch at the parting.
- `tip` below 0.05 for loose ends. Grey is thin strands (`mm` with `"streak": 1.0`), not whole locks.
- Two flows that meet at the back must overlap by about 14 degrees. Hair under a band or a glasses temple: `"worn": false`.
- Long hair: `bind.drape` [-0.06, -0.22]. In front of the shoulders keep it 1 to 3 cm off the chest and within 11 cm of the middle. Behind, the backrest begins 23.8 cm behind the skull's middle (`["x", x, y, z]`, y).
- The scripted pieces do not exist yet when the hair grows, so capes and collars are cleared by the guides, not by the colliders. An under-layer below a cape is wasted: end it at the neck.
- Mirrored waves make a diamond pattern at the back: `wave.apart` shifts one side.
- `hairgen.py` draws 9,000 scalp samples and throws them away. They keep the random row, and with it the arrangement the styles were judged with. Do not tidy that line away.

## Commands (repo root)

The picture tools use the server without reloads on port 5175; `STAGE_URL=http://localhost:5173` takes the other. Never start or stop either.

```sh
# a default look through the official path -> client/public/models/v2/trial_hair_<id>, four views in captures/wip/hair/<tag>_<id>.jpg
sh pipeline/hair/tools/pass.sh <id> <tag>

# a cosplay look on its outfit's trial build: grow, fit the pieces on the new hair, optimise, check against the poses (about a minute)
sh pipeline/hair/tools/try_cos.sh <id>
node pipeline/hair/tools/cos_sheet.mjs <out.jpg> <id>                      # beside the mascot
node pipeline/hair/tools/pose_views.mjs <out.jpg> <folder[:outfit]>        # rest, play, slam, phone from three seats

# any build in the game, an outfit too (xiao_tang:cos): export the poses, then check
node pipeline/hair/tools/pose_export.mjs <out.bin> <folder[:outfit]> together
<blender> -b --python pipeline/hair/tools/pose_check.py -- <out.bin>

# the quick loop for a default look: a head to grow on (once, and again after a change to the faces), then as often as needed
<blender> -b --python pipeline/hair/tools/base.py -- --spec pipeline/characters/<id>.json --out captures/wip/hair/base/<id>
sh pipeline/hair/tools/try.sh <id> <out.jpg> <style.json> --distance 0.75 --size 700x760 --lift 0.02 --yaws 0,35,90,180 --lights soft,table
sh pipeline/hair/tools/six.sh <tag> <styles dir> <id> [id ...]             # several at once

node pipeline/hair/tools/shots.mjs <out.jpg> --cast trial_hair_<id> ...    # studio
node pipeline/hair/tools/table.mjs <out.png> --cast a,b,c,d [--legs together] [--from x,y,z --at x,y,z]   # the game, 1920 x 1080
```

## Removed

No spec and no script named them (all twelve hair files are the same to the byte before and after):
- `atlas.py`, `atlas/hair_atlas.png`, and the card, sheet, tail and bun code in `hairgen.py` (1,659 lines, now about 740);
- styles `a_jie_v1`, `a_jie_v2`, `vivian_v1`, `vivian_v2`, `cos_orange_long`, `cos_gradient_buns`;
- tools `round.sh`, `finish_trial.sh`, `rollout_sheets.mjs`, `compare.mjs`, `stage_floor.mjs`, `finish_hair.mjs`, `soft_hairline.mjs`, `atlas_view.mjs`, `final_sheet.mjs`;
- intermediate builds and pictures in `captures/wip/hair`.

`faces.md` still mentions `soft_hairline.mjs`, `cos_orange_long` and `cos_gradient_buns` as text.

## Next, if wanted

1. Build 王姐, 薇薇安 and 可可 with their cosplay hair officially and run `pose_check.py` on them: the faces have changed since the trial builds.
2. Bigger, opening curls at the ends (a `wave.amp` profile that grows further, more rows there; about 1,100 triangles are free on 小唐, 100 on 薇薇安).
