"""Make the rigid props of the outfit line, each as its own GLB with a preview picture.

    blender -b --factory-startup --python pipeline/outfits/props/make_props.py [-- name ...]

Writes pipeline/outfits/props/<name>.glb, <name>.png and props.json (triangles, size, materials, how it attaches).
The fitted pieces (necklaces, the bandolier, capes, aprons, sleeves) are made on a wearer by try_on.py.
"""
import json
import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import pieces as P  # noqa: E402
import shots  # noqa: E402
from props_lib import M, Build, bone_into, bow_into, move, ram_stick_into, solid, tooth_into, triangles, turn, work_badge_into  # noqa: E402
from mathutils import Matrix  # noqa: E402

I = Matrix.Identity(4)
NAVY, WHITE = "#22366b", "#f5f5f2"


def pair(make, gap):
    """A left and a right piece side by side, as they sit on a head."""
    def both(b):
        for side in (1, -1):
            make(b, move(side * gap, 0, 0), side)
    return both


def cat_tail(b):
    pts = [(0, 0, 0), (0.0, 0.06, -0.03), (0.02, 0.1, -0.12), (0.05, 0.11, -0.24), (0.07, 0.09, -0.36), (0.07, 0.05, -0.46), (0.05, 0.0, -0.52)]
    P.tail_into(b, I, pts, [0.02, 0.026, 0.03, 0.032, 0.033, 0.03, 0.012], solid("#4a6fe0", 0.9), tip=solid("#9a78e8", 0.9))


def whale_tail(b):
    pts = [(0, 0, 0), (0, 0.08, -0.04), (0, 0.16, -0.12), (0, 0.24, -0.16), (0, 0.33, -0.15), (0, 0.4, -0.1)]
    P.tail_into(b, I, pts, [0.05, 0.06, 0.055, 0.042, 0.028, 0.016], solid(NAVY, 0.6))
    P.flukes_into(b, move(0, 0.42, -0.09) @ turn(-25, "X"), 0.3, solid(NAVY, 0.6), solid("#dfe8f2", 0.6))


# name, how it attaches, what makes it
CATALOGUE = [
    ("ram_stick", "rigid: laid on the table or held (hand_r)", lambda b: ram_stick_into(b, I)),
    ("chest_light", "rigid on spine_03, on the chest; the bar is the material outfit_light", lambda b: (b.box(move(0, 0.003, 0), (0.2, 0.004, 0.066), M["chip"]()), ram_stick_into(b, move(0, -0.002, 0), length=0.18, height=0.042, lit=True))),
    ("bone_hairpin", "rigid on head, through the bun", lambda b: bone_into(b, I, 0.14, 0.0042)),
    ("bone_bow_tie", "rigid on neck_01, at the collar", lambda b: (bone_into(b, I, 0.115, 0.0062), b.tube([(-0.009, 0, 0), (0.009, 0, 0)], 0.0085, 8, M["cord"]()))),
    ("bone_big", "rigid: laid on the table or held (hand_r)", lambda b: bone_into(b, I, 0.3, 0.014)),
    ("tooth", "one fang of the tooth necklace (the necklace itself is fitted)", lambda b: tooth_into(b, I, 0.032, 0.0055)),
    ("ring_signet", "rigid on ring_01_l (finger along X)", lambda b: P.ring_into(b, I)),
    ("watch", "rigid on lowerarm_l at the wrist (arm along X)", lambda b: P.watch_into(b, I)),
    ("brooch", "rigid on spine_03, on the chest", lambda b: P.brooch_into(b, I, 1.5)),
    ("work_badge", "hangs from the lanyard (fitted); alone: rigid on spine_03", lambda b: work_badge_into(b, I)),
    ("dragon_horns", "rigid on head, above the temples", pair(lambda b, m, side: P.horn_into(b, m, side), 0.055)),
    ("dragon_wings", "rigid on spine_03, behind the shoulders (only if they clear the chair)", pair(lambda b, m, side: P.wing_into(b, m, side), 0.04)),
    ("rosette", "anchored on the dress (follows the bone under it)", lambda b: P.rosette_into(b, I, 0.032)),
    ("cat_ears", "rigid on head", pair(lambda b, m, side: P.cat_ear_into(b, m @ turn(-side * 16, "Y"), side, solid("#4a6fe0", 0.8), solid("#f3a6c8", 0.8)), 0.055)),
    ("sparkle_clip", "rigid on head, on the hair", lambda b: P.sparkle_into(b, I, 0.03)),
    ("cat_tail", "rigid on pelvis (only if it seats cleanly)", cat_tail),
    ("ear_fins", "rigid on head, above the ears", pair(lambda b, m, side: P.ear_fin_into(b, m, side, solid(NAVY, 0.7), solid(WHITE, 0.7)), 0.08)),
    ("whale_tail", "rigid on pelvis (only if it clears the chair)", whale_tail),
    ("flower_ornament", "rigid on head, at the side", lambda b: P.flower_into(b, I)),
    ("thick_book", "rigid: laid on the table or held (hand_l)", lambda b: P.book_into(b, turn(90, "X"))),
    ("ribbon_bow", "anchored at the collar", lambda b: bow_into(b, I, 0.085, 0.05, solid("#17171a", 0.6), tails=0.06)),
    ("tassel", "hangs from the waist cord (fitted)", lambda b: P.tassel_into(b, I, 0.09, solid("#e8762c", 0.7))),
]


def main():
    only = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    bpy.ops.wm.read_factory_settings(use_empty=True)
    shots.studio()
    cam = shots.camera()
    index_path = os.path.join(HERE, "props.json")
    index = json.load(open(index_path)) if os.path.exists(index_path) else {}
    for name, attach, make in CATALOGUE:
        if only and name not in only:
            continue
        b = Build(name)
        make(b)
        obj = b.finish()
        shots.export_glb(os.path.join(HERE, f"{name}.glb"), [obj])
        shots.frame_on(cam, [obj])
        shots.render(os.path.join(HERE, f"{name}.png"))
        index[name] = {
            "file": f"{name}.glb",
            "preview": f"{name}.png",
            "attach": attach,
            "triangles": triangles(obj),
            "size_mm": [round(d * 1000) for d in obj.dimensions],
            "materials": [m.name for m in obj.data.materials],
            "bytes": os.path.getsize(os.path.join(HERE, f"{name}.glb")),
        }
        print(f"PROP {name}: {index[name]['triangles']} triangles, {index[name]['size_mm']} mm, {len(obj.data.materials)} materials")
        obj.hide_render = True
    json.dump(index, open(index_path, "w"), indent=1)


main()
