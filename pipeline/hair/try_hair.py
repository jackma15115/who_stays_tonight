"""Try a generated hair style on a character that is already built, without touching the build script.

    blender.exe -b --python pipeline/hair/try_hair.py -- --built <built dir> --style <name or json> --out <new built dir> [--masks] [--save]

<built dir> is the output of build_character.py run with --preview (it holds character.blend).
The old hair is removed, hairgen grows the new one on the same head, and <new built dir> gets
the hair GLB and a manifest that names it; with --masks the skin masks that depend on the hair
(scalp_mask.png, hair_edge.png, shade_mask.png) are baked again with the build script's own
functions (lifted from its source, not copied), and every other file is copied over, so that
pipeline/tools/optimize_glb.mjs can finish the folder. --save keeps the scene as character_hair.blend, for the outfit's
scripted pieces to be fitted on the new hair (tools/try_cos.sh).

This is a trial harness. In the real build, build_character.py calls hairgen.build_hair itself.
"""

import ast
import json
import math
import os
import shutil
import sys
import time

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.interpolate import poly_3d_calc

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import hairgen  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []


def arg(name, default=None):
    return ARGS[ARGS.index(name) + 1] if name in ARGS else default


BUILT = os.path.abspath(arg("--built"))
OUT = os.path.abspath(arg("--out"))
STYLE = arg("--style")
BUILD_SCRIPT = os.path.join(HERE, "..", "blender", "build_character.py")
HEAD_PARTS = ("Head", "Eyes", "Eyebrows", "Eyelashes", "Teeth", "Tongue", "Hair")


def log(*parts):
    print("[try_hair]", *parts, flush=True)


t0 = time.time()
bpy.ops.wm.open_mainfile(filepath=os.path.join(BUILT, "character.blend"))
rig = bpy.data.objects["Rig"]
head_obj = bpy.data.objects["Head"]
body_obj = bpy.data.objects["Body"]
eyes_obj = bpy.data.objects.get("Eyes")
old = bpy.data.objects.get("Hair")
if old is not None:
    bpy.data.objects.remove(old, do_unlink=True)
worn = [o for o in bpy.data.objects if o.type == "MESH" and o.parent is rig and o.name not in HEAD_PARTS and o is not body_obj]
log("worn:", [o.name for o in worn])

style = hairgen._load_style(STYLE)
hair = hairgen.build_hair(head_obj, rig, style, colliders=[body_obj] + worn, eyes=eyes_obj, log=lambda *p: print(*p, flush=True))


# ------------------------------------------------------------------ occlusion, as bake_occlusion in build_character.py has it for hair
def bake_hair_occlusion(hair_obj, blockers):
    points, faces, offset = [], [], 0
    for obj in blockers:
        world = obj.matrix_world
        points.extend(world @ v.co for v in obj.data.vertices)
        for poly in obj.data.polygons:
            faces.append(tuple(i + offset for i in poly.vertices))
        offset += len(obj.data.vertices)
    tree = BVHTree.FromPolygons(points, faces)
    reach = 0.22
    rays = [(0.0, 0.0)] + [(math.radians(38), 2 * math.pi * k / 5) for k in range(5)] + [(math.radians(68), 2 * math.pi * (k + 0.5) / 7) for k in range(7)]
    rays = [(math.cos(tilt), math.sin(tilt) * math.cos(turn), math.sin(tilt) * math.sin(turn)) for tilt, turn in rays]
    eye = [eyes_obj.matrix_world @ v.co for v in eyes_obj.data.vertices]
    skull = sum(eye, Vector()) / len(eye) + Vector((0.0, 0.09, 0.02))
    data = hair_obj.data
    ao = np.ones(len(data.vertices), dtype=np.float32)
    for v in data.vertices:
        p = hair_obj.matrix_world @ v.co
        n = v.normal.normalized()
        if n.dot(p - skull) < 0:
            n = -n
        t = n.orthogonal().normalized()
        b = n.cross(t)
        origin = p + n * 0.003
        shut = 0.0
        for along, right, up in rays:
            hit = tree.ray_cast(origin, n * along + t * right + b * up, reach)
            if hit[0] is not None and hit[3] > 0.002:
                shut += (1.0 - hit[3] / reach) ** 0.6
        ao[v.index] = 1.0 - shut / len(rays)
    edges = np.empty(len(data.edges) * 2, dtype=np.int32)
    data.edges.foreach_get("vertices", edges)
    e0, e1 = edges[0::2], edges[1::2]
    for _ in range(2):
        total = np.zeros(len(ao), dtype=np.float32)
        count = np.zeros(len(ao), dtype=np.float32)
        np.add.at(total, e0, ao[e1])
        np.add.at(total, e1, ao[e0])
        np.add.at(count, e0, 1.0)
        np.add.at(count, e1, 1.0)
        ao = np.where(count > 0, 0.5 * ao + 0.5 * total / np.maximum(count, 1.0), ao).astype(np.float32)
    data.attributes.new("_AO", "FLOAT", "POINT").data.foreach_set("value", ao)


bake_hair_occlusion(hair, [body_obj, head_obj] + [o for o in worn if not o.name.lower().startswith("eyewear")])
log("occlusion baked")

# ------------------------------------------------------------------ the masks the skin paint takes from the hair
os.makedirs(OUT, exist_ok=True)
# an outfit's build keeps the manifest from before its scripted pieces; with --save those are fitted again, on the new hair
first = os.path.join(BUILT, "manifest.build.json")
with open(first if "--save" in ARGS and os.path.exists(first) else os.path.join(BUILT, "manifest.json"), encoding="utf-8") as fh:
    manifest = json.load(fh)

if "--masks" in ARGS:
    wanted = ("face_marks", "bake_vertex_mask", "scalp_under", "hair_cover", "contact_shade")
    with open(BUILD_SCRIPT, encoding="utf-8") as fh:
        tree = ast.parse(fh.read())
    lifted = ast.Module(body=[node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name in wanted], type_ignores=[])
    spec_path = os.path.join(HERE, "..", "characters", manifest["id"] + ".json")
    if not os.path.exists(spec_path):  # an outfit's trial build has its own full spec
        spec_path = os.path.join(HERE, "..", "outfits", "trial", manifest["id"] + ".json")
    with open(spec_path, encoding="utf-8") as fh:
        spec = json.load(fh)
    spec = {**spec, **style.get("spec", {})}  # what a style asks of the character's spec (scalp_fill and the like)
    mesh = head_obj.data  # every vertex the masks concern is on the head
    count = len(mesh.vertices)
    pairs = np.empty(len(mesh.edges) * 2, dtype=np.int32)
    mesh.edges.foreach_get("vertices", pairs)
    env = {
        "bpy": bpy, "np": np, "math": math, "Vector": Vector, "BVHTree": BVHTree, "poly_3d_calc": poly_3d_calc,
        "SPEC": spec, "basemesh": head_obj, "mesh": mesh, "vertex_count": count, "edge_pairs": pairs.reshape(-1, 2),
        "eyes_obj": eyes_obj, "members": {}, "parts": [("headwear", o.name, o) for o in worn if o.name.lower().startswith("headwear")],
        "EDGE_WINDOW": (756, 344, 148, 372), "EDGE_SCALE": 2, "log": log,
    }
    for node in tree.body:  # the window is the build's own, if it still names it so
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and getattr(node.targets[0], "id", "") in ("EDGE_WINDOW", "EDGE_SCALE"):
            env[node.targets[0].id] = ast.literal_eval(node.value)
    exec(compile(lifted, BUILD_SCRIPT, "exec"), env)
    env["bake_vertex_mask"](env["scalp_under"](hair), 512, os.path.join(OUT, "scalp_mask.png"))
    seen, covered = env["hair_cover"](hair, os.path.join(OUT, "hair_edge.png"))
    env["bake_vertex_mask"](env["contact_shade"](hair), 512, os.path.join(OUT, "shade_mask.png"))
    log("masks baked:", covered, "of", seen, "forehead texels behind hair")

# ------------------------------------------------------------------ export, as build_character.py does
filename = f"hair_gen_{hair['hair_style']}.glb"
if bpy.context.object and bpy.context.object.mode != "OBJECT":
    bpy.ops.object.mode_set(mode="OBJECT")
bpy.ops.object.select_all(action="DESELECT")
bpy.context.view_layer.objects.active = rig
rig.select_set(True)
hair.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT, filename),
    export_format="GLB",
    use_selection=True,
    export_apply=False,
    export_skins=True,
    export_all_influences=False,
    export_morph=True,
    export_morph_normal=False,
    export_try_sparse_sk=True,
    export_attributes=True,
    export_animations=False,
    export_cameras=False,
    export_lights=False,
    export_yup=True,
)

parts = [p for p in manifest["parts"] if p["slot"] != "hair"]
parts.insert(0, {"slot": "hair", "asset": "gen_" + hair["hair_style"], "file": filename, "bytes": os.path.getsize(os.path.join(OUT, filename)), "generated": True,
                 "triangles": hair["hair_triangles"]})
manifest["parts"] = parts
manifest.setdefault("tints", {})["hair"] = hair["hair_tint"]
manifest.setdefault("look", {})["scalp"] = hair["hair_root"]
for key, value in style.get("look", {}).items():  # what a style asks of the skin paint (hairline roots and the like)
    manifest["look"][key] = value
if "--masks" in ARGS and os.path.exists(os.path.join(OUT, "hair_edge.png")):
    # the build names the outline mask only when its own spec asks for painted roots; a generated style always may
    manifest["scalpMask"], manifest["shadeMask"] = "scalp_mask.png", "shade_mask.png"
    manifest["hairEdge"] = {"file": "hair_edge.png", "window": list(env["EDGE_WINDOW"]),
                            "line": [[hair["hair_line"][n], hair["hair_line"][n + 1]] for n in range(0, len(hair["hair_line"]), 2)]}
with open(os.path.join(OUT, "manifest.json"), "w", encoding="utf-8") as fh:
    json.dump(manifest, fh, indent=1)
if os.path.abspath(BUILT) != os.path.abspath(OUT):
    for name in os.listdir(BUILT):
        keep = name.endswith((".glb", ".png")) and not name.startswith(("hair_", "preview_"))
        if keep and not os.path.exists(os.path.join(OUT, name)):
            shutil.copy2(os.path.join(BUILT, name), os.path.join(OUT, name))
if "--save" in ARGS:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "character_hair.blend"))
log("wrote", filename, "tint", hair["hair_tint"], "triangles", hair["hair_triangles"], "in", round(time.time() - t0, 1), "s")
