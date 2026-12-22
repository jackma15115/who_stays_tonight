"""Feasibility probe: build one MPFB human headless, render it, export it.

    blender.exe -b --python pipeline/blender/probe_human.py -- <out_dir> [--list] [--skin-type ENHANCED_SSS|GAMEENGINE]

Answers the open questions from the plan: does MPFB run without a UI, what rig and
face shape keys do we get, and does the result survive glTF export.
"""

import json
import math
import os
import sys
import time

import bpy
from mathutils import Vector

from bl_ext.user_default.mpfb.services.assetservice import AssetService
from bl_ext.user_default.mpfb.services.faceservice import FaceService
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService

ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
OUT_DIR = os.path.abspath(ARGS[0]) if ARGS and not ARGS[0].startswith("--") else os.path.abspath("captures/mpfb_probe")
LIST_ONLY = "--list" in ARGS
SKIN_TYPE = ARGS[ARGS.index("--skin-type") + 1] if "--skin-type" in ARGS else "ENHANCED_SSS"
RIG = ARGS[ARGS.index("--rig") + 1] if "--rig" in ARGS else "default"
HAIR = ARGS[ARGS.index("--hair") + 1] if "--hair" in ARGS else "short02"
SKIN = ARGS[ARGS.index("--skin") + 1] if "--skin" in ARGS else "middleage_asian_male"
AGE = float(ARGS[ARGS.index("--age") + 1]) if "--age" in ARGS else 0.7
TAG = ARGS[ARGS.index("--tag") + 1] if "--tag" in ARGS else ""
PORTRAIT_ONLY = "--portrait-only" in ARGS
os.makedirs(OUT_DIR, exist_ok=True)


def log(*parts) -> None:
    print("[probe]", *parts, flush=True)


def by_folder(paths, folder):
    """Asset whose containing folder is exactly this name."""
    for p in paths:
        if os.path.basename(os.path.dirname(str(p))) == folder:
            return str(p)
    return None


def pick(paths, *needles, default_index=0):
    """First asset whose path contains every needle; falls back to default_index."""
    for p in paths:
        low = str(p).lower().replace("\\", "/")
        if all(n in low for n in needles):
            return str(p)
    return str(paths[default_index]) if paths else None


def short(paths) -> list[str]:
    return sorted({os.path.basename(os.path.dirname(str(p))) for p in paths})


skins = AssetService.list_mhmat_assets("skins")
eyes = AssetService.list_mhclo_assets("eyes")
eyebrows = AssetService.list_mhclo_assets("eyebrows")
eyelashes = AssetService.list_mhclo_assets("eyelashes")
teeth = AssetService.list_mhclo_assets("teeth")
tongue = AssetService.list_mhclo_assets("tongue")
hair = AssetService.list_mhclo_assets("hair")
clothes = AssetService.list_mhclo_assets("clothes")

if LIST_ONLY:
    for label, items in (("skins", skins), ("eyes", eyes), ("eyebrows", eyebrows), ("eyelashes", eyelashes),
                         ("teeth", teeth), ("hair", hair), ("clothes", clothes)):
        log(label, len(items), ":", ", ".join(short(items)))
    raise SystemExit(0)

t0 = time.time()
for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)

# ---------------------------------------------------------------- the human
macro = TargetService.get_default_macro_info_dict()
macro.update({"gender": 1.0, "age": AGE, "muscle": 0.42, "weight": 0.7, "proportions": 0.42, "height": 0.48})
macro["race"] = {"asian": 1.0, "caucasian": 0.0, "african": 0.0}
basemesh = HumanService.create_human(scale=0.1, macro_detail_dict=macro, feet_on_ground=True)
log("basemesh", basemesh.name, "verts", len(basemesh.data.vertices))

rig = HumanService.add_builtin_rig(basemesh, RIG)
log("rig", RIG, "bones", len(rig.data.bones) if rig else None)

skin = by_folder(skins, SKIN) or by_folder(skins, "middleage_asian_male")
HumanService.set_character_skin(skin, basemesh, skin_type=SKIN_TYPE)
log("skin", os.path.basename(os.path.dirname(skin)), SKIN_TYPE)

parts = [
    (pick(eyes, "high-poly") or pick(eyes), "Eyes"),
    (pick(eyebrows, "eyebrow001") or pick(eyebrows), "Eyebrows"),
    (pick(eyelashes, "eyelashes01") or pick(eyelashes), "Eyelashes"),
    (pick(teeth, "teeth_base") or pick(teeth), "Teeth"),
    (pick(tongue), "Tongue"),
    (by_folder(hair, HAIR) or pick(hair, "short"), "Hair"),
    (pick(clothes, "male_suit_3") or pick(clothes, "suit"), "Clothes"),
    (pick(clothes, "shoes01") or pick(clothes, "shoes"), "Clothes"),
]
added = []
for path, kind in parts:
    if not path:
        log("missing asset for", kind)
        continue
    try:
        obj = HumanService.add_mhclo_asset(path, basemesh, asset_type=kind)
        added.append((kind, obj))
        log("added", kind, os.path.basename(path), "verts", len(obj.data.vertices))
    except Exception as exc:  # noqa: BLE001 - report and carry on, this is a probe
        log("FAILED", kind, os.path.basename(path), repr(exc)[:200])

# ---------------------------------------------------------------- face shapes
try:
    FaceService.load_targets(basemesh, load_microsoft_visemes=True, load_meta_visemes=False, load_arkit_faceunits=True)
    FaceService.interpolate_targets(basemesh)
    keys = basemesh.data.shape_keys.key_blocks if basemesh.data.shape_keys else []
    log("shape keys on basemesh", len(keys))
    log("sample keys", [k.name for k in keys][:12])
except Exception as exc:  # noqa: BLE001
    log("FACE TARGETS FAILED", repr(exc)[:300])

stats = {
    "rig": RIG,
    "bones": [b.name for b in rig.data.bones] if rig else [],
    "objects": [],
}
for obj in bpy.data.objects:
    if obj.type != "MESH":
        continue
    stats["objects"].append({
        "name": obj.name,
        "verts": len(obj.data.vertices),
        "polys": len(obj.data.polygons),
        "shape_keys": len(obj.data.shape_keys.key_blocks) if obj.data.shape_keys else 0,
        "materials": [m.name for m in obj.data.materials if m],
        "modifiers": [f"{m.type}" for m in obj.modifiers],
        "vertex_groups": len(obj.vertex_groups),
    })
stats["shape_key_names"] = [k.name for k in basemesh.data.shape_keys.key_blocks] if basemesh.data.shape_keys else []
with open(os.path.join(OUT_DIR, "stats.json"), "w", encoding="utf-8") as fh:
    json.dump(stats, fh, indent=1)

# ---------------------------------------------------------------- an expression, to prove the keys drive the face
if basemesh.data.shape_keys:
    kb = basemesh.data.shape_keys.key_blocks
    for name, value in (("browInnerUp", 0.9), ("eyeWideLeft", 0.7), ("eyeWideRight", 0.7), ("mouthSmileLeft", 0.75), ("jawOpen", 0.18)):
        if name in kb:
            kb[name].value = value

# ---------------------------------------------------------------- render
scene = bpy.context.scene
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
device_type = "NONE"
for candidate in ("OPTIX", "CUDA"):
    try:
        prefs.compute_device_type = candidate
        prefs.get_devices()
        if any(d.type == candidate for d in prefs.devices):
            for d in prefs.devices:
                d.use = d.type == candidate
            device_type = candidate
            break
    except Exception:  # noqa: BLE001
        continue
scene.cycles.device = "GPU" if device_type != "NONE" else "CPU"
scene.cycles.samples = 160
scene.cycles.use_denoising = True
scene.render.film_transparent = False
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
log("cycles device", device_type)

world = bpy.data.worlds.new("ProbeWorld")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.012, 0.014, 0.02, 1.0)
world.node_tree.nodes["Background"].inputs[1].default_value = 1.0
scene.world = world


def add_area(name, loc, target, energy, color, size):
    data = bpy.data.lights.new(name, "AREA")
    data.energy = energy
    data.color = color
    data.size = size
    obj = bpy.data.objects.new(name, data)
    obj.location = loc
    direction = Vector(target) - Vector(loc)
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(obj)
    return obj


bounds = [basemesh.matrix_world @ Vector(c) for c in basemesh.bound_box]
height = max(v.z for v in bounds)
head_z = height * 0.93
add_area("Key", (0.9, -1.5, head_z + 0.9), (0, 0, head_z - 0.1), 70, (1.0, 0.86, 0.70), 0.9)
add_area("Fill", (-1.4, -1.1, head_z + 0.1), (0, 0, head_z - 0.2), 10, (0.60, 0.72, 1.0), 1.6)
add_area("Rim", (-0.8, 1.5, head_z + 0.6), (0, 0, head_z), 90, (1.0, 0.9, 0.78), 0.6)

cam_data = bpy.data.cameras.new("ProbeCam")
cam = bpy.data.objects.new("ProbeCam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam


def shoot(name, loc, target, lens, res):
    cam.location = loc
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    cam_data.lens = lens
    scene.render.resolution_x, scene.render.resolution_y = res
    scene.render.filepath = os.path.join(OUT_DIR, name)
    bpy.ops.render.render(write_still=True)
    log("rendered", name)


shoot(f"portrait{TAG}.png", (0.28, -0.95, head_z + 0.02), (0, 0, head_z - 0.03), 85, (900, 1100))
if PORTRAIT_ONLY:
    log("done in", round(time.time() - t0, 1), "s")
    raise SystemExit(0)
shoot(f"full{TAG}.png", (0.9, -3.4, height * 0.55), (0, 0, height * 0.5), 50, (900, 1300))

# ---------------------------------------------------------------- export
if basemesh.data.shape_keys:
    for k in basemesh.data.shape_keys.key_blocks:
        k.value = 0.0
glb_path = os.path.join(OUT_DIR, "probe.glb")
try:
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        use_selection=False,
        export_apply=False,
        export_skins=True,
        export_morph=True,
        export_morph_normal=True,
        export_animations=False,
        export_cameras=False,
        export_lights=False,
        export_yup=True,
    )
    log("exported", glb_path, os.path.getsize(glb_path), "bytes")
except Exception as exc:  # noqa: BLE001
    log("EXPORT FAILED", repr(exc)[:400])

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT_DIR, "probe.blend"))
log("done in", round(time.time() - t0, 1), "s")
