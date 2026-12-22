#!/bin/sh
# A cosplay style on its outfit's trial build (captures/outfits/p3/build/p3_<id>_cos, scripted pieces included):
# grow, fit the scripted pieces on the new hair, optimise into client/public/models/v2/trial_hair_cos_<id>, read the game's poses back and check the hair in them.
#   sh pipeline/hair/tools/try_cos.sh <id> [style.json] [nocheck]
ID=$1; STYLE=${2:-pipeline/hair/styles/cos_$ID.json}
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"; cd "$ROOT"
BL=.tools/blender-4.5.18-windows-x64/blender.exe
OUT=captures/wip/hair/trial/cos_$ID; rm -rf "$OUT"; mkdir -p "$OUT" captures/wip/hair/poses
$BL -b --python pipeline/hair/try_hair.py -- --built captures/outfits/p3/build/p3_${ID}_cos --style "$STYLE" --out "$OUT" --masks --save > "$OUT.log" 2>&1
grep -E "hairgen\] (flow|head|[a-z_]+: |[0-9]+ of)|Traceback|Error" "$OUT.log" | cut -c1-200
grep -q "^\[try_hair\] wrote" "$OUT.log" || { tail -20 "$OUT.log"; exit 1; }
# the outfit's pieces lie on the hair (horns, ears, flower, band): fitted again on the new one, by the outfit's own script
RECIPE=$(node -p "require('./captures/outfits/p3/build/p3_${ID}_cos/outfit.json').recipe.join('+')")
$BL -b "$OUT/character_hair.blend" --python pipeline/outfits/props/try_on.py -- --recipe "$RECIPE" --build "$OUT" --poses captures/outfits/p3/poses/p3_${ID}_cos.json --render 0 > "$OUT.props.log" 2>&1
grep "^TOTAL" "$OUT.props.log" || { tail -15 "$OUT.props.log"; exit 1; }
T=client/public/models/v2/trial_hair_cos_$ID
node pipeline/tools/optimize_glb.mjs "$OUT" "$T" > "$OUT.opt.log" 2>&1 || node pipeline/tools/optimize_glb.mjs "$OUT" "$T" > "$OUT.opt.log" 2>&1 || { tail -15 "$OUT.opt.log"; exit 1; }
cp "$OUT/outfit.json" "$T/outfit.json"; rm -f "$OUT"/character_hair.blend*
[ "$3" = "nocheck" ] && exit 0
node pipeline/hair/tools/pose_export.mjs captures/wip/hair/poses/cos_$ID.bin trial_hair_cos_$ID together > "$OUT.poses.log" 2>&1 || { tail -5 "$OUT.poses.log"; exit 1; }
$BL -b --python pipeline/hair/tools/pose_check.py -- captures/wip/hair/poses/cos_$ID.bin 2>&1 | grep -v "^Blender\|^$"
