#!/usr/bin/env bash
# Looks at trial models at the card table, through the shared dev server on port 5173 (never started or stopped here).
#   bash pipeline/outfits/seated_shots.sh <out dir> <trial folder name>...
# Every model sits once in seat 0 (the player's own seat: looking down shows the lap and legs) and once in
# seat 2 (across the table: the front view). Uses scripts/capture/_shot.mjs unchanged.
set -u
out=$1; shift
names=("$@"); n=${#names[@]}
mkdir -p "$out"
for ((i = 0; i < n; i++)); do
  cast="${names[$i]},${names[$(((i + 1) % n))]},${names[$(((i + 2) % n))]},${names[$(((i + 3) % n))]}"
  me=${names[$i]#trial_}; across=${names[$(((i + 2) % n))]#trial_}; left=${names[$(((i + 1) % n))]#trial_}
  settle='const s = window.__stage; s.advance(2); await new Promise((r) => setTimeout(r, 400));'
  node scripts/capture/_shot.mjs "$out/${me}_legs.png" "$settle s.look(0, 1.15); await new Promise((r) => setTimeout(r, 900)); return s.clip().slice(0, 6).map((h) => h.depth + ' mm ' + h.mesh + ' ' + h.bone + ' -> ' + h.target);" 1280 720 "$cast" 2>&1 | sed "s/^/[$me legs] /"
  node scripts/capture/_shot.mjs "$out/${across}_front.png" "$settle s.look(0, 0.1); s.zoom(26); await new Promise((r) => setTimeout(r, 900));" 1280 720 "$cast" 2>&1 | sed "s/^/[$across front] /"
  node scripts/capture/_shot.mjs "$out/${left}_side.png" "$settle s.look(0.95, 0.22); s.zoom(34); await new Promise((r) => setTimeout(r, 900));" 1280 720 "$cast" 2>&1 | sed "s/^/[$left side] /"
done
