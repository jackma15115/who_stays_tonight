#!/bin/sh
# The quick loop: grow one style on an already built character (tools/base.py made it), finish the trial folder
# client/public/models/v2/trial_hair_<id> with the stock optimiser and take pictures.
#   sh pipeline/hair/tools/try.sh <character id> <out.jpg> [style name or json] [more options for shots.mjs]
set -e
ID=$1; PIC=$2; STYLE=${3:-$1}
[ $# -ge 3 ] && shift 3 || shift 2
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"; cd "$ROOT"
OUT=captures/wip/hair/trial/$ID; mkdir -p "$OUT"
.tools/blender-4.5.18-windows-x64/blender.exe -b --python pipeline/hair/try_hair.py -- --built captures/wip/hair/base/$ID --style "$STYLE" --out "$OUT" --masks > "$OUT.log" 2>&1 || true
grep -E "hairgen\]|Traceback|Error|^\[try_hair\] wrote" "$OUT.log" | cut -c1-220
grep -q "^\[try_hair\] wrote" "$OUT.log" || { tail -20 "$OUT.log"; exit 1; }
node pipeline/tools/optimize_glb.mjs "$OUT" client/public/models/v2/trial_hair_$ID > "$OUT.opt.log" 2>&1 || { tail -15 "$OUT.opt.log"; exit 1; }
node pipeline/hair/tools/shots.mjs "$PIC" --cast trial_hair_$ID "$@"
