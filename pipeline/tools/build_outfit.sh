#!/usr/bin/env bash
# One outfit from its overlay to the game, beside its character.
#   bash pipeline/tools/build_outfit.sh <overlay.json> [<poses.json>]
# 1. the character build with the overlay laid over the character's spec (pipeline/blender/build_character.py --outfit),
#    into captures/characters/<character>.<name>;
# 2. when the overlay names "props": the scripted pieces of pipeline/outfits/props/try_on.py on that build (they need
#    the game's poses for the outfit: <poses.json>, from pipeline/outfits/pose_dump.mjs);
# 3. the web build, which writes client/public/models/v2/<character>/outfits/<name>/ and lists the outfit in the
#    character's manifest. The character itself must have been built before (captures/characters/<character>).
# Logs: captures/build_logs/<character>.<name>.log, .try.log, .opt.log.
set -u
cd "$(dirname "$0")/../.." || exit 1
overlay="$1"; poses="${2:-}"
BL=.tools/blender-4.5.18-windows-x64/blender.exe
id=$(node -e "const o=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));console.log(o.outfit ?? o.base + '.outfit')" "$overlay") || exit 1
base=${id%%.*}
recipes=$(node -e "const o=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));console.log((o.props ?? []).join('+'))" "$overlay")
B=captures/characters/$id
L=captures/build_logs
mkdir -p "$L"
keep=""; [ -n "$recipes" ] && keep="--preview"   # the scripted pieces start from the kept character.blend
"$BL" -b --python pipeline/blender/build_character.py -- --outfit "$overlay" --out "$B" $keep > "$L/$id.log" 2>&1
echo "build exit $? ($(grep -c 'MISSING TARGET\|NO SUCH PART' "$L/$id.log") warnings)"
[ -f "$B/manifest.json" ] || { tail -15 "$L/$id.log"; exit 1; }
rm -f "$B/manifest.build.json" "$B/outfit.json" "$B/props.glb"
if [ -n "$recipes" ]; then
  mkdir -p "$B/shots"
  [ -f "$poses" ] || { echo "the overlay names props ($recipes): give the poses file as the second argument"; exit 1; }
  "$BL" -b "$B/character.blend" --python pipeline/outfits/props/try_on.py -- --recipe "$recipes" --build "$B" --poses "$poses" --shots "$B/shots" --render 0 > "$L/$id.try.log" 2>&1
  echo "scripted pieces exit $?"
  grep -E "^TOTAL|Error|Traceback" "$L/$id.try.log" | cut -c1-240 | tail -8
fi
# OUTFIT_PUBLIC=<folder> writes beside a copy of the character there (a trial), in place of the game's folder.
node pipeline/tools/optimize_glb.mjs "$B" "${OUTFIT_PUBLIC:-client/public/models/v2/$base}" --base "captures/characters/$base" > "$L/$id.opt.log" 2>&1
echo "web build exit $?"
grep -E "^outfit|WARNING|Error" "$L/$id.opt.log" | cut -c1-300
