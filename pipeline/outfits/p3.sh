#!/usr/bin/env bash
# One pass-3 trial outfit from spec to the game.
#   bash pipeline/outfits/p3.sh <trial spec name> <recipe|-> <legs: apart|together|crossed> [redo]
# 1. writes the trial spec and builds it with the unchanged character build (kept in captures/outfits/p3/build/<name>);
# 2. makes a first web build into client/public/models/v2/trial_<name> and reads the game's poses for it
#    (captures/outfits/p3/poses/<name>.json; the shared dev server on port 5173 must be up, it is never started here);
# 3. builds the scripted pieces on the seated figure (try_on.py), with renders in captures/outfits/p3/blender/<name>/;
# 4. makes the web build again, with the pieces, and copies outfit.json beside it;
# 5. does 2 to 4 once more (ROUNDS=1 to skip): heels change how the feet stand, and only the second reading of the poses has them.
# `redo` builds the character again even when it is there.
set -u
cd "$(dirname "$0")/../.."
name="$1"; recipe="$2"; legs="${3:-apart}"; redo="${4:-}"
B=captures/outfits/p3/build/$name
L=captures/outfits/p3/logs
T=client/public/models/v2/trial_$name
BL=.tools/blender-4.5.18-windows-x64/blender.exe
mkdir -p "$L" captures/outfits/p3/poses "captures/outfits/p3/blender/$name"
if [ ! -f "$B/character.blend" ] || [ "$redo" = "redo" ]; then
  node pipeline/outfits/make_trial_specs.mjs "$name" >/dev/null || exit 1
  "$BL" -b --python pipeline/blender/build_character.py -- --spec "pipeline/outfits/trial/$name.json" --out "$B" --preview > "$L/$name.build.log" 2>&1
  echo "build exit $?"
  rm -f "captures/outfits/p3/poses/$name.json"
fi
if [ ! -f "captures/outfits/p3/poses/$name.json" ]; then
  node pipeline/tools/optimize_glb.mjs "$B" "$T" > "$L/$name.web0.log" 2>&1
  echo "first web build exit $?"
  timeout 180 node pipeline/outfits/pose_dump.mjs "captures/outfits/p3/poses/$name.json" "trial_$name" "$legs" > "$L/$name.poses.log" 2>&1
  echo "poses exit $?"
fi
rounds="${ROUNDS:-2}"
for round in $(seq 1 "$rounds"); do
  if [ "$recipe" != "-" ]; then
    render=0; [ "$round" = "$rounds" ] && render="${RENDER:-1}"
    "$BL" -b "$B/character.blend" --python pipeline/outfits/props/try_on.py -- --recipe "$recipe" --build "$B" --poses "captures/outfits/p3/poses/$name.json" --shots "captures/outfits/p3/blender/$name" --render "$render" > "$L/$name.try.log" 2>&1
    echo "try-on $round exit $?"
    [ "$round" = "$rounds" ] && grep -E "^TOTAL|^PIECE|Error|Traceback|^  File" "$L/$name.try.log" | cut -c1-260 | tail -40
  fi
  node pipeline/tools/optimize_glb.mjs "$B" "$T" > "$L/$name.web.log" 2>&1
  echo "web build $round exit $? ($(du -sk "$T" | cut -f1) KB)"
  [ -f "$B/outfit.json" ] && cp "$B/outfit.json" "$T/outfit.json"
  # the heels and the edited shoes are in the game only now: read the poses again, then build the pieces on those
  if [ "$round" != "$rounds" ]; then
    timeout 180 node pipeline/outfits/pose_dump.mjs "captures/outfits/p3/poses/$name.json" "trial_$name" "$legs" > "$L/$name.poses.log" 2>&1
    echo "poses $round exit $?"
  fi
done
echo "{\"legs\":\"$legs\"}" > "$T/legs.json"
