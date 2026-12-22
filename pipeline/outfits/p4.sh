#!/usr/bin/env bash
# One pass-4 trial outfit from overlay to the game (the official character build with an outfit overlay).
#   bash pipeline/outfits/p4.sh <name> <legs> [build|poses|props]
#     build   from the start: overlay, character build (kept in captures/outfits/p4/build/<name>), poses, pieces
#     poses   read the game's poses again (after a change of shoes), then the pieces
#     props   only the scripted pieces and the web build (the default when a build and poses are there; about half a minute)
# The atlas is drawn beforehand: node pipeline/outfits/textures/atlas/<cat|whale|dragon|scholar>.mjs
# STAGE_URL (http://localhost:5175) is the page the poses are read from; it is never started or stopped here.
set -u
cd "$(dirname "$0")/../.."
name="$1"; legs="${2:-together}"; from="${3:-props}"
B=captures/outfits/p4/build/$name; L=captures/outfits/p4/logs; Q=captures/outfits/p4/poses/$name.json
T=client/public/models/v2/trial_$name
BL=.tools/blender-4.5.18-windows-x64/blender.exe
mkdir -p "$L" captures/outfits/p4/poses captures/outfits/p4/game
if [ "$from" = build ] || [ ! -f "$B/character.blend" ]; then
  node pipeline/outfits/make_p4_specs.mjs "$name" || exit 1
  rm -f "$B/manifest.build.json" "$B/outfit.json" "$B/props.glb"
  "$BL" -b --python pipeline/blender/build_character.py -- --outfit "pipeline/outfits/trial/$name.json" --out "$B" --preview > "$L/$name.build.log" 2>&1
  echo "build exit $?"
  [ -f "$B/character.blend" ] || { tail -5 "$L/$name.build.log"; exit 1; }
fi
recipe=$(node -p "JSON.parse(require('fs').readFileSync('pipeline/outfits/trial/$name.json','utf8')).props.join('+')")
pieces() {
  "$BL" -b "$B/character.blend" --python pipeline/outfits/props/try_on.py -- --recipe "$recipe" --build "$B" --poses "$1" --render 0 > "$L/$name.try.log" 2>&1
  grep -q '^TOTAL' "$L/$name.try.log" || { grep -vE '^$|Blender' "$L/$name.try.log" | tail -25; exit 1; }
  node pipeline/tools/optimize_glb.mjs "$B" "$T" --standalone > "$L/$name.web.log" 2>&1 || { tail -5 "$L/$name.web.log"; exit 1; }
  cp "$B/outfit.json" "$T/outfit.json"; echo "{\"legs\":\"$legs\"}" > "$T/legs.json"
}
dump() { timeout 180 node pipeline/outfits/pose_dump.mjs "$Q" "trial_$name" "$legs" > "$L/$name.poses.log" 2>&1; echo "poses exit $?"; }
old=captures/outfits/p3/poses/p3_${name#p4_}.json
if [ "$from" != props ] || [ ! -f "$Q" ]; then
  # the shoes decide how the legs sit: the pieces once on last pass's poses, then on those the game gives this build
  [ -f "$Q" ] || cp "$old" "$Q"
  pieces "$Q"; dump
fi
pieces "$Q"
grep -E '^PIECE .*failing poses \{.+\}|^BAKED|^TOTAL' "$L/$name.try.log" | cut -c1-260
echo "$(du -sk "$T" | cut -f1) KB in $T; props $(stat -c %s "$T/props.glb") bytes"
