#!/bin/sh
# Bake the room and pack it for the game. Run from the project root: sh pipeline/room/rebuild.sh [build_room.py options]
# Takes about three minutes (Cycles on the GPU: four bakes at 2048, each denoised). Needs the drawn pictures in pipeline/room/tex:
#   node pipeline/room/make_decals.mjs && node pipeline/room/make_decals2.mjs && node pipeline/room/make_surfaces.mjs
# and the Poly Haven downloads in .tools/dl/room (fetch_polyhaven.mjs, fetch_textures.mjs).
set -e
BLENDER=".tools/blender-4.5.18-windows-x64/blender.exe"
"$BLENDER" --background --factory-startup --python pipeline/room/build_room.py -- --bake "$@" 2>&1 | grep -E "^\[room|Error|Traceback|File \"|line [0-9]+" || true
node pipeline/room/pack_room.mjs 2>&1 | grep -E "room.glb|lightmap|flicker|atlas|Error" || true
