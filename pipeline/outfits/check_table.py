"""The numeric checks of the pass-3 trials as one table.   python pipeline/outfits/check_table.py [name...]

Reads captures/outfits/p3/build/<name>/outfit.json (written by props/try_on.py). A failing pair is one piece in one
dumped pose with an edge more than 1.6 times as long as built, points in the cushion, or points under the floor."""
import glob
import json
import os
import sys

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "captures", "outfits", "p3", "build")
names = sys.argv[1:] or sorted(os.path.basename(os.path.dirname(p)) for p in glob.glob(os.path.join(root, "*", "outfit.json")))
print("| Trial | Recipe | Legs | Pieces | Failing pairs | Stretch | Cushion | Floor | Which |")
print("|---|---|---|---|---|---|---|---|---|")
for name in names:
    path = os.path.join(root, name, "outfit.json")
    if not os.path.exists(path):
        print(f"| `{name}` | not built | | | | | | | |")
        continue
    o = json.load(open(path, encoding="utf-8"))
    pieces = o.get("pieces", [])
    pieces = pieces.items() if isinstance(pieces, dict) else [(p.get("name"), p) for p in pieces]
    kinds = {"stretch": 0, "cushion": 0, "floor": 0}
    which = []
    count = 0
    for piece, entry in pieces:
        count += 1
        poses = entry.get("failing_poses") or {}
        own_skin = False  # try_on.py has already left the cushion out for copies of the body's own surface
        bad = 0
        worst = 1.0
        for pose, e in poses.items():
            if not isinstance(e, dict):
                continue
            hit = False
            if e.get("long_edges"):
                kinds["stretch"] += 1
                hit = True
                worst = max(worst, e.get("worst_stretch", 1.0))
            if e.get("in_cushion") and not own_skin:
                kinds["cushion"] += 1
                hit = True
            if e.get("under_floor"):
                kinds["floor"] += 1
                hit = True
            bad += hit
        if bad:
            which.append(f"{piece} {bad}" + (f" (x{worst})" if worst > 1.0 else ""))
    print(f"| `{name}` | `{'+'.join(o.get('recipe') or []) if isinstance(o.get('recipe'), list) else o.get('recipe')}` | {o.get('legs')} | {count} | {o.get('failing_pose_checks')} | {kinds['stretch']} | {kinds['cushion']} | {kinds['floor']} | {', '.join(which) or '-'} |")
