"""Long hair against the game's poses: which of its points lie inside the body, the clothes, the outfit's pieces, the chair
or the table while the sitter rests, plays, slams and looks at the phone.

    blender.exe -b --python pipeline/hair/tools/pose_check.py -- <file from pose_export.mjs> [...]

The hair is taken from the file itself, as the game skinned it. Per moment: points inside by more than 2 mm, the deepest,
and into what; then where on the hair it happens (height under the eyes, in centimetres, and left/right, front/back)."""

import collections
import os
import sys

import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import poses  # noqa: E402

HEAD_ONLY = ("face", "teeth", "tongue", "eyebrow", "eyelashes", "high-poly", "horn", "cat_fur", "sparkle", "glasses")
for path in sys.argv[sys.argv.index("--") + 1 :]:
    head, P = poses.load(path)
    hair = [m for m in head["meshes"] if "Hair.generated" in m["material"]]
    solids = [m for m in head["meshes"] if m not in hair and not any(w in m["material"] for w in HEAD_ONLY)]
    eyes = next(m for m in head["meshes"] if "high-poly" in m["material"])["span"]
    a, b = hair[0]["span"]
    print("=====", os.path.basename(path), b - a, "hair points")
    where, into, spots = collections.Counter(), collections.Counter(), collections.Counter()
    # where a point sits in the style's own terms (["x", x, y, z], centimetres), when the build it came from is at hand
    built = os.path.join(os.path.dirname(path), "..", "trial", os.path.basename(path)[:-4], "body.glb")
    rest = poses.rest_bones(built) if os.path.exists(built) else None
    worst = 0
    for k, moment in enumerate(head["moments"]):
        Q = P[k]
        eye = Q[eyes[0] : eyes[1]].mean(axis=0)
        chest = moment["bones"]["spine_03"][:3, :3]
        chest = chest / np.linalg.norm(chest, axis=0)
        seat = moment["bones"]["spine_03"][:3, 3]
        ahead = eye - seat
        found = collections.Counter()
        deepest = 0.0
        hit = np.zeros(b - a, bool)
        low = Q[a:b, 1] < eye[1] + 0.03  # what the outfit wears on the head lies in the hair by design
        for m in solids:
            p0, p1 = m["span"]
            tree = BVHTree.FromPolygons([Vector(p) for p in Q[p0:p1]], [tuple(int(i) for i in t) for t in m["triangles"] - p0])
            for i in a + np.flatnonzero(low):
                loc, nrm, _, dist = tree.find_nearest(Vector(Q[i]), 0.03)
                if loc is not None and dist > 0.002 and (Vector(Q[i]) - loc).normalized().dot(nrm) < -0.5:
                    found[m["material"].replace("Body.", "")] += 1
                    deepest = max(deepest, dist)
                    hit[i - a] = True
        for item in head["chairs"]:
            c = poses.box(item).reshape(2, 2, 2, 3)
            o = c[0, 0, 0]
            axes = [c[1, 0, 0] - o, c[0, 1, 0] - o, c[0, 0, 1] - o]
            t = np.stack([(Q[a:b] - o) @ v / (v @ v) for v in axes], axis=1)
            inside = ((t > 0) & (t < 1)).all(axis=1)
            if inside.any():
                found[item["name"]] += int(inside.sum())
                hit |= inside
        into.update(found)
        worst = max(worst, int(hit.sum()))
        for i in np.flatnonzero(hit):
            where[f"{int(round((Q[a + i][1] - eye[1]) * 20)) * 5} cm"] += 1
        if rest is not None and hit.any():
            back = rest["spine_03"] @ np.linalg.inv(moment["bones"]["spine_03"])
            level = poses.blender(poses.into(rest["head"] @ np.linalg.inv(moment["bones"]["head"]), Q[eyes[0] : eyes[1]])).mean(axis=0)
            for q in poses.blender(poses.into(back, Q[a:b][hit])) - level:
                spots[tuple(int(round(v)) for v in (q[0] * 50, (q[1] - 0.0725) * 50, q[2] * 50))] += 1
        print(f"{moment['state']:>6} {moment['time']:<4} {int(hit.sum()):5d} deepest {deepest * 1000:4.0f} mm ", dict(found.most_common(5)))
    print("spots (x, y, z from the skull's middle at eye height, cm):", {tuple(2 * v for v in k): n for k, n in spots.most_common(14)})
    print("into", dict(into.most_common(8)))
    print("height under the eyes", dict(sorted(where.items(), key=lambda kv: -int(kv[0].split()[0]))), "worst moment", worst)
