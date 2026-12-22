#!/bin/sh
# Several styles at once through tools/try.sh, stacked into sheets of two heads:  sh pipeline/hair/tools/six.sh <tag> <styles dir> <id> [id ...]
TAG=$1; DIR=$2; shift 2
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"; cd "$ROOT"
H=captures/wip/hair
for id in "$@"; do (sh pipeline/hair/tools/try.sh $id $H/${TAG}_$id.jpg $DIR/$id.json --distance ${DIST:-0.75} --size ${SIZE:-700x760} --lift ${LIFT:-0.02} --yaws ${YAWS:-0,35,90,180} --lights ${LIGHTS:-soft} | grep -E "tris|Error|inside|rror") & done; wait
