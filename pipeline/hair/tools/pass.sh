#!/bin/sh
# One style through the official path: the character's own spec with "hair_style" set to this style, built by
# pipeline/blender/build_character.py and optimised by pipeline/tools/optimize_glb.mjs (both untouched), into
# captures/wip/hair/full/<id> and client/public/models/v2/trial_hair_<id>; then four views in soft light.
#   sh pipeline/hair/tools/pass.sh <character id> [tag] [style name]
set -e
ID=$1; TAG=${2:-p}; STYLE=${3:-$1}
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"; cd "$ROOT"
mkdir -p captures/wip/hair/specs captures/wip/hair/full
.tools/blender-4.5.18-windows-x64/4.5/python/bin/python.exe -c "
import json, sys
s = json.load(open('pipeline/characters/$ID.json', encoding='utf-8'))
s['hair_style'] = '$STYLE'
json.dump(s, open('captures/wip/hair/specs/$ID.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)"
.tools/blender-4.5.18-windows-x64/blender.exe -b --python pipeline/blender/build_character.py -- --spec captures/wip/hair/specs/$ID.json --out captures/wip/hair/full/$ID > captures/wip/hair/full/$ID.log 2>&1 || { tail -25 captures/wip/hair/full/$ID.log; exit 1; }
grep -E "hair: \[hairgen\] (flow|[a-z_]+: [0-9]+ flows|[0-9]+ of)|hair grown|Traceback|Error" captures/wip/hair/full/$ID.log | cut -c1-230
node pipeline/tools/optimize_glb.mjs captures/wip/hair/full/$ID client/public/models/v2/trial_hair_$ID > captures/wip/hair/full/$ID.opt.log 2>&1 || { tail -15 captures/wip/hair/full/$ID.opt.log; exit 1; }
node pipeline/hair/tools/shots.mjs captures/wip/hair/${TAG}_$ID.jpg --cast trial_hair_$ID --distance 0.85 --size 480x520 --lift 0.03 --lights soft > /dev/null
echo captures/wip/hair/${TAG}_$ID.jpg
