#!/usr/bin/env bash
# Put one trial outfit in front of the game camera.
#   bash pipeline/outfits/game_view.sh <trial spec name> <recipe|-> [across|left|both]
# Builds captures/outfits/game_build/<name> (with --preview, so character.blend is kept) unless it is there already,
# fits the scripted pieces of the recipe (pipeline/outfits/props/try_on.py), runs the unchanged web build into
# client/public/models/v2/trial_<short>, and takes screenshots at the table through the shared dev server.
set -u
cd "$(dirname "$0")/../.."
name="$1"; recipe="$2"; views="${3:-both}"
short="${name#game_}"
B=captures/outfits/game_build/$name
L=captures/outfits/_logs
BL=.tools/blender-4.5.18-windows-x64/blender.exe
mkdir -p captures/outfits/game $L
if [ ! -f "$B/character.blend" ]; then
  node pipeline/outfits/make_trial_specs.mjs "$name" >/dev/null || exit 1
  "$BL" -b --python pipeline/blender/build_character.py -- --spec "pipeline/outfits/trial/$name.json" --out "$B" --preview > "$L/$name.build.log" 2>&1
  echo "build exit $?"
fi
if [ "$recipe" != "-" ]; then
  "$BL" -b "$B/character.blend" --python pipeline/outfits/props/try_on.py -- --recipe "$recipe" --build "$B" > "$L/$name.try.log" 2>&1
  echo "try-on exit $?"
  grep -E "^TOTAL|Error|Traceback" "$L/$name.try.log" | head -5
fi
node pipeline/tools/optimize_glb.mjs "$B" "client/public/models/v2/trial_$short" > "$L/$name.web.log" 2>&1
echo "web build exit $? ($(du -sk "client/public/models/v2/trial_$short" | cut -f1) KB)"
others="trial_a_jie_grey,trial_keke_cos"
if [ "$views" = "across" ] || [ "$views" = "both" ]; then
  node scripts/capture/_shot.mjs "captures/outfits/game/${short}_front.png" "const s = window.__stage; s.advance(2); s.look(0, 0.1); s.zoom(26); s.advance(0.5); return 1;" 1280 720 "trial_a_jie_grey,trial_keke_cos,trial_$short,trial_qiang_ge_gold" > "$L/$name.shot.log" 2>&1
  echo "front shot exit $?"
fi
if [ "$views" = "left" ] || [ "$views" = "both" ]; then
  node scripts/capture/_shot.mjs "captures/outfits/game/${short}_side.png" "const s = window.__stage; s.advance(2); s.look(0.95, 0.2); s.zoom(34); s.advance(0.5); return 1;" 1280 720 "trial_a_jie_grey,trial_$short,trial_keke_cos,trial_qiang_ge_gold" >> "$L/$name.shot.log" 2>&1
  echo "side shot exit $?"
fi
