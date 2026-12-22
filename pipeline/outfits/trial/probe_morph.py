"""Feasibility probe: a "strongman" version of one character, kept off his forearms and hands.

    blender.exe -b --python pipeline/outfits/trial/probe_morph.py -- --spec pipeline/outfits/trial/cos_tony.json --out captures/outfits/probe_tony_strong [--hand-scale 0.2]

It builds the character twice with MPFB (A: his own values; B: muscle at maximum plus jaw, chin,
cheekbone, neck, chest and upper-arm targets), fits the same clothes to both, and answers:

    1. which targets were used, and do vertex counts and order match between the two builds, for
       the body and for every fitted part (so that B can be expressed as offsets on A)?
    2. can the difference be kept to head, neck, shoulders, chest and upper arms, with a smooth
       falloff that ends above the elbow, so that forearms and hands are exactly A's? Do the fitted
       clothes follow?
    3. what does he look like chest-up, normal build and strongman build?
    4. what does it cost as one shape key (measured on an exported GLB)?

The strongman shape is "A plus masked offsets": B's own skeleton is not used. Each vertex's offset is
taken about A's joints (what B's longer or wider skeleton would carry it by is removed), then faded
out by bone weights (torso) and by position along the upper arm (arms).

It does not touch the build script and writes nothing the game uses. The style constants below are
copied from pipeline/blender/build_character.py as it stood when this was written; the probe only
needs both builds to share them.
"""

import json
import os
import re
import sys
import time

import bpy
import numpy as np
from mathutils import Vector

from bl_ext.user_default.mpfb.services.assetservice import AssetService
from bl_ext.user_default.mpfb.services.faceservice import ARKIT_FACEUNITS, FaceService
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService

ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []


def arg(name, default=None):
    return ARGS[ARGS.index(name) + 1] if name in ARGS else default


SPEC_PATH = os.path.abspath(arg("--spec"))
OUT_DIR = os.path.abspath(arg("--out"))
HAND_SCALE = float(arg("--hand-scale", "0.2"))
RIG_NAME = "game_engine"
BODY_PART_KINDS = ("eyes", "eyebrows", "eyelashes", "teeth", "tongue")

STYLE_TARGETS = {
    "head-scale-horiz-incr": 0.25,
    "head-scale-vert-incr": 0.5,
    "head-scale-depth-incr": 0.4,
    "sym:eye-scale-incr": 0.65,
    "sym:eye-height2-incr": 0.2,
    "eyebrows-trans-up": 0.4,
    "mouth-angles-up": 0.4,
}
STYLE_MACRO = {"muscle": 0.08, "weight": 0.06}

# The strongman end. Macro: muscle at its maximum. Targets, by what they are for:
STRONG_MACRO = {"muscle": 1.0}
STRONG_TARGETS = {
    # jaw: square head outline, wide heavy chin
    "head-square": 0.85,
    "chin-width-incr": 0.8,
    "chin-bones-incr": 0.8,
    "chin-prominent-incr": 0.6,
    # cheeks: sharp cheekbones over hollow cheeks
    "sym:cheek-bones-incr": 0.9,
    "sym:cheek-volume-decr": 0.7,
    # brow: low
    "eyebrows-trans-up": 0.0,
    "eyebrows-trans-down": 0.5,
    # neck: thick
    "neck-scale-horiz-incr": 0.9,
    "neck-scale-depth-incr": 0.7,
    # upper body: chest, back, V shape, shoulders and upper arms
    "torso-muscle-pectoral-incr": 0.8,
    "torso-muscle-dorsi-incr": 0.6,
    "torso-vshape-incr": 0.6,
    "sym:upperarm-muscle-incr": 0.9,
    "sym:upperarm-shoulder-muscle-incr": 0.9,
}
# bones whose skin may change; everything else (forearms, hands, fingers, pelvis, legs, feet) must not
ALLOWED = ("head", "neck", "clavicle", "upperarm", "spine_02", "spine_03", "spine_04", "spine_05")
ARM_BONES = re.compile(r"(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)(_\d+)?_(l|r)$")
BELOW_ELBOW = re.compile(r"(lowerarm|hand|thumb|index|middle|ring|pinky)(_\d+)?_(l|r)$")
ARM_FADE = (0.50, 0.90)  # along the upper arm, shoulder 0 to elbow 1: full offset before, none after
SCOWL = {"browDownLeft": 0.75, "browDownRight": 0.75, "eyeSquintLeft": 0.35, "eyeSquintRight": 0.35, "mouthPressLeft": 0.5, "mouthPressRight": 0.5, "noseSneerLeft": 0.2, "noseSneerRight": 0.2, "mouthFrownLeft": 0.2, "mouthFrownRight": 0.2}

os.makedirs(OUT_DIR, exist_ok=True)
with open(SPEC_PATH, encoding="utf-8") as fh:
    SPEC = json.load(fh)
REPORT = {"spec": os.path.basename(SPEC_PATH), "hand_scale": HAND_SCALE, "strong_macro": STRONG_MACRO, "strong_targets": STRONG_TARGETS,
          "allowed_bones": ALLOWED, "arm_fade": ARM_FADE}


def log(*parts):
    print("[morph]", *parts, flush=True)


def asset(subdir, folder, kind="mhclo"):
    listing = AssetService.list_mhmat_assets(subdir) if kind == "mhmat" else AssetService.list_mhclo_assets(subdir)
    for path in listing:
        if os.path.basename(os.path.dirname(str(path))) == folder:
            return str(path)
    raise SystemExit(f"asset not found: {subdir}/{folder}")


def activate(obj):
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)


def expand_targets(targets):
    stack = []
    for name, value in targets.items():
        names = [f"l-{name[4:]}", f"r-{name[4:]}"] if name.startswith("sym:") else [name]
        for n in names:
            full = TargetService.target_full_path(n)
            if full and os.path.basename(full).startswith(n + ".target"):
                stack.append({"target": n, "value": float(value)})
            else:
                log("MISSING TARGET", n)
                REPORT.setdefault("missing_targets", []).append(n)
    return stack


def build(tag, macro_over, target_over, skin):
    """One human with his parts fitted. Returns (body, rig, {part name: object})."""
    macro = TargetService.get_default_macro_info_dict()
    for key, value in SPEC["macro"].items():
        macro[key] = value
    for key, value in STYLE_MACRO.items():
        macro[key] = min(1.0, macro[key] + value)
    for key, value in macro_over.items():
        macro[key] = value
    body = HumanService.create_human(scale=0.1, macro_detail_dict=macro, feet_on_ground=True)
    body.name = "Body_" + tag
    # the build solves the hand-scale target per character; pass the value its log prints (negative: smaller)
    hand = {"sym:hand-scale-incr" if HAND_SCALE > 0 else "sym:hand-scale-decr": abs(HAND_SCALE)}
    targets = {**STYLE_TARGETS, **SPEC.get("targets", {}), **hand, **target_over}
    TargetService.bulk_load_targets(body, expand_targets(targets))
    TargetService.bake_targets(body)
    rig = HumanService.add_builtin_rig(body, RIG_NAME)
    rig.name = "Rig_" + tag
    if skin:
        HumanService.set_character_skin(asset("skins", SPEC["skin"], "mhmat"), body, skin_type="GAMEENGINE", material_instances=False)
    parts = {}
    for kind in BODY_PART_KINDS:
        if SPEC.get(kind):
            parts[kind] = HumanService.add_mhclo_asset(asset(kind, SPEC[kind]), body, asset_type=kind.capitalize(), subdiv_levels=0, material_type="GAMEENGINE")
    if SPEC.get("hair"):
        parts["hair"] = HumanService.add_mhclo_asset(asset("hair", SPEC["hair"]), body, asset_type="Hair", subdiv_levels=0, material_type="GAMEENGINE")
    for garment in SPEC.get("garments", []):
        parts[garment["slot"]] = HumanService.add_mhclo_asset(asset("clothes", garment["asset"]), body, asset_type="Clothes", subdiv_levels=0, material_type="GAMEENGINE")
    for name, obj in parts.items():
        obj.name = f"{name}_{tag}"
    bpy.context.view_layer.update()
    return body, rig, parts


def world_co(obj):
    count = len(obj.data.vertices)
    co = np.empty(count * 3, dtype=np.float64)
    obj.data.vertices.foreach_get("co", co)
    matrix = np.array(obj.matrix_world)
    return co.reshape(count, 3) @ matrix[:3, :3].T + matrix[:3, 3]


def to_local(obj, world):
    matrix = np.array(obj.matrix_world.inverted())
    return world @ matrix[:3, :3].T + matrix[:3, 3]


def topology(obj):
    mesh = obj.data
    loops = np.empty(len(mesh.loops), dtype=np.int64)
    mesh.loops.foreach_get("vertex_index", loops)
    sizes = np.empty(len(mesh.polygons), dtype=np.int64)
    mesh.polygons.foreach_get("loop_total", sizes)
    return len(mesh.vertices), loops, sizes


def joints(rig):
    return {bone.name: np.array(rig.matrix_world @ bone.head_local) for bone in rig.data.bones}


def bone_weights(obj, bone_names):
    """{bone: per-vertex weight} for the vertex groups that are bones."""
    names = {g.index: g.name for g in obj.vertex_groups if g.name in bone_names}
    count = len(obj.data.vertices)
    weights = {}
    for v in obj.data.vertices:
        for g in v.groups:
            name = names.get(g.group)
            if name and g.weight > 0.0:
                weights.setdefault(name, np.zeros(count))[v.index] = g.weight
    return weights


def smoothstep(lo, hi, x):
    t = np.clip((x - lo) / (hi - lo), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


# ------------------------------------------------------------------ the two builds
t0 = time.time()
for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)

body_a, rig_a, parts_a = build("A", {}, {}, True)
co_a = {"body": world_co(body_a), **{name: world_co(obj) for name, obj in parts_a.items()}}
topo_a = {"body": topology(body_a), **{name: topology(obj) for name, obj in parts_a.items()}}
joints_a = joints(rig_a)
log("A built:", {name: len(co) for name, co in co_a.items()})

body_b, rig_b, parts_b = build("B", STRONG_MACRO, STRONG_TARGETS, False)
co_b = {"body": world_co(body_b), **{name: world_co(obj) for name, obj in parts_b.items()}}
topo_b = {"body": topology(body_b), **{name: topology(obj) for name, obj in parts_b.items()}}
joints_b = joints(rig_b)
log("B built:", {name: len(co) for name, co in co_b.items()})

REPORT["bones"] = sorted(joints_a)
same = {}
for name in co_a:
    count_a, loops_a, sizes_a = topo_a[name]
    count_b, loops_b, sizes_b = topo_b[name]
    same[name] = {
        "verts_a": count_a,
        "verts_b": count_b,
        "same_count": count_a == count_b,
        "same_order": count_a == count_b and len(loops_a) == len(loops_b) and bool(np.array_equal(loops_a, loops_b)) and bool(np.array_equal(sizes_a, sizes_b)),
    }
REPORT["topology"] = same
log("topology", json.dumps(same))

# how far the skeleton itself moves between the two builds (this part is NOT put into the shape)
watch = [n for n in ("pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "head", "clavicle_l", "upperarm_l", "lowerarm_l", "hand_l", "middle_01_l", "thigh_l", "calf_l", "foot_l") if n in joints_a]
REPORT["joint_shift_mm"] = {n: [round(float(x) * 1000, 1) for x in joints_b[n] - joints_a[n]] for n in watch}
log("joint shift mm (x, y, z)", REPORT["joint_shift_mm"])

for obj in [body_b, rig_b, *parts_b.values()]:
    bpy.data.objects.remove(obj, do_unlink=True)

# ------------------------------------------------------------------ the difference, kept to the allowed region
BONES = set(joints_a)
HEAD_PARTS = {"eyes", "eyebrows", "eyelashes", "teeth", "tongue", "hair", "eyewear", "headwear"}
ARM_AXES = {}
for side in ("l", "r"):
    shoulder, elbow = joints_a[f"upperarm_{side}"], joints_a[f"lowerarm_{side}"]
    ARM_AXES[side] = (shoulder, (elbow - shoulder) / np.dot(elbow - shoulder, elbow - shoulder))


def difference(name, obj):
    """Per-vertex: raw offset, offset about A's own skeleton, mask, masked offset, dominant bone, place along the arm."""
    raw = co_b[name] - co_a[name]
    count = len(raw)
    weights = bone_weights(obj, BONES)
    total = np.zeros(count)
    for w in weights.values():
        total += w
    carried = np.zeros((count, 3))  # what B's different skeleton alone would move each vertex by
    allowed = np.zeros(count)
    arm = {"l": np.zeros(count), "r": np.zeros(count)}
    best = np.zeros(count)
    dominant = np.array(["" for _ in range(count)], dtype=object)
    for bone, w in weights.items():
        carried += w[:, None] * (joints_b[bone] - joints_a[bone])
        if bone.startswith(ALLOWED):
            allowed += w
        if ARM_BONES.match(bone):
            arm[bone[-1]] += w
        lead = w > best
        best[lead] = w[lead]
        dominant[lead] = bone
    bound = total > 1e-6
    safe = np.maximum(total, 1e-6)
    carried[bound] /= total[bound, None]
    share = np.where(bound, allowed / safe, 1.0 if name in HEAD_PARTS else 0.0)
    if name in HEAD_PARTS:
        carried[~bound] = joints_b["head"] - joints_a["head"]
        dominant[~bound] = "head"
    local = raw - carried
    mask = smoothstep(0.25, 0.85, share)
    along = np.full(count, -1.0)
    for side, (shoulder, axis) in ARM_AXES.items():
        part = np.where(bound, arm[side] / safe, 0.0)  # how much of this vertex belongs to the arm
        t = (co_a[name] - shoulder) @ axis  # 0 at the shoulder joint, 1 at the elbow joint
        fade = 1.0 - smoothstep(ARM_FADE[0], ARM_FADE[1], t)
        mask = mask * ((1.0 - part) + part * fade)
        mine = part > 0.5
        along[mine] = t[mine]
    mask[mask < 0.005] = 0.0  # no sliver of an offset past the end of a fade
    return raw, local, mask, local * mask[:, None], dominant, along


OBJECTS = {"body": body_a, **parts_a}
DIFF = {name: difference(name, obj) for name, obj in OBJECTS.items()}
helper_groups = {g.index for g in body_a.vertex_groups if g.name in ("HelperGeometry", "JointCubes")}
is_helper = np.array([any(g.group in helper_groups and g.weight > 0.0 for g in v.groups) for v in body_a.data.vertices])


def regions(name):
    raw, local, mask, masked, dominant, _ = DIFF[name]
    keep = ~is_helper if name == "body" else np.ones(len(raw), dtype=bool)
    out = {}
    for bone in sorted(set(dominant[keep])):
        if not bone:
            continue
        pick = (dominant == bone) & keep
        key = re.sub(r"_(l|r)$", "", bone)
        key = "fingers" if re.match(r"(thumb|index|middle|ring|pinky)_", key) else key
        cur = out.setdefault(key, {"verts": 0, "raw_max_mm": 0.0, "about_own_skeleton_max_mm": 0.0, "kept_max_mm": 0.0})
        cur["verts"] += int(pick.sum())
        cur["raw_max_mm"] = max(cur["raw_max_mm"], round(float(np.linalg.norm(raw[pick], axis=1).max()) * 1000, 1))
        cur["about_own_skeleton_max_mm"] = max(cur["about_own_skeleton_max_mm"], round(float(np.linalg.norm(local[pick], axis=1).max()) * 1000, 1))
        cur["kept_max_mm"] = max(cur["kept_max_mm"], round(float(np.linalg.norm(masked[pick], axis=1).max()) * 1000, 2))
    return out


REPORT["regions"] = {name: regions(name) for name in OBJECTS}
for name in OBJECTS:
    log("regions", name, json.dumps(REPORT["regions"][name]))

# forearms and hands: every vertex at or past the end of the fade, and every vertex led by a bone below the elbow
checks = {}
for name in OBJECTS:
    raw, local, mask, masked, dominant, along = DIFF[name]
    keep = ~is_helper if name == "body" else np.ones(len(raw), dtype=bool)
    past = (along >= ARM_FADE[1]) & keep
    led = np.array([bool(BELOW_ELBOW.match(b)) for b in dominant]) & keep
    if not (past.any() or led.any()):
        continue
    moved = np.linalg.norm(masked, axis=1)
    checks[name] = {
        "verts_past_fade": int(past.sum()),
        "past_fade_max_move_mm": round(float(moved[past].max()) * 1000, 4) if past.any() else 0.0,
        "verts_led_by_forearm_or_hand": int(led.sum()),
        "led_max_move_mm": round(float(moved[led].max()) * 1000, 4) if led.any() else 0.0,
        "would_move_unmasked_mm": round(float(np.linalg.norm(local[led], axis=1).max()) * 1000, 1) if led.any() else 0.0,
    }
REPORT["forearms_and_hands"] = checks
log("forearms and hands", json.dumps(checks))

# the seam: edges inside the arm's fade, how much the shape stretches them
raw, local, mask, masked, dominant, along = DIFF["body"]
edges = np.empty(len(body_a.data.edges) * 2, dtype=np.int64)
body_a.data.edges.foreach_get("vertices", edges)
edges = edges.reshape(-1, 2)
in_fade = (along > ARM_FADE[0] - 0.1) & (along < ARM_FADE[1] + 0.05) & ~is_helper
zone = in_fade[edges[:, 0]] & in_fade[edges[:, 1]]
base_len = np.linalg.norm(co_a["body"][edges[:, 0]] - co_a["body"][edges[:, 1]], axis=1)
new = co_a["body"] + masked
new_len = np.linalg.norm(new[edges[:, 0]] - new[edges[:, 1]], axis=1)
stretch = new_len[zone] / np.maximum(base_len[zone], 1e-9) - 1.0
upper_len = float(np.linalg.norm(joints_a["lowerarm_l"] - joints_a["upperarm_l"]))
REPORT["arm_seam"] = {
    "upper_arm_length_mm": round(upper_len * 1000, 1),
    "fade_length_mm": round(upper_len * (ARM_FADE[1] - ARM_FADE[0]) * 1000, 1),
    "fade_ends_above_elbow_mm": round(upper_len * (1.0 - ARM_FADE[1]) * 1000, 1),
    "edges_in_fade": int(zone.sum()),
    "edge_stretch_max_pct": round(float(np.abs(stretch).max()) * 100, 1) if zone.any() else 0.0,
    "edge_stretch_mean_pct": round(float(np.abs(stretch).mean()) * 100, 2) if zone.any() else 0.0,
    "largest_offset_in_fade_mm": round(float(np.linalg.norm(masked[in_fade], axis=1).max()) * 1000, 1) if in_fade.any() else 0.0,
}
chest = np.array([b.startswith("spine_0") for b in dominant]) & ~is_helper
REPORT["chest_growth_mm"] = {"forward_max": round(float(-masked[chest][:, 1].min()) * 1000, 1), "sideways_max": round(float(np.abs(masked[chest][:, 0]).max()) * 1000, 1)}
log("arm seam", REPORT["arm_seam"], "chest", REPORT["chest_growth_mm"])

# ------------------------------------------------------------------ the shape key, and what it costs
TargetService.bulk_load_targets(body_a, [{"target": name, "value": 0.0} for name in ARKIT_FACEUNITS])
FaceService.interpolate_targets(body_a)

cost = {}
head_group = body_a.vertex_groups["head"].index
head_weight = np.zeros(len(body_a.data.vertices))
for v in body_a.data.vertices:
    for g in v.groups:
        if g.group == head_group:
            head_weight[v.index] = g.weight
for name, obj in OBJECTS.items():
    masked = DIFF[name][3]
    moved = np.linalg.norm(masked, axis=1) > 1e-5
    if name == "body":
        moved &= ~is_helper
        face = (head_weight > 0.35) & ~is_helper  # the build splits these off as the mesh that carries face keys
        cost["body: face mesh"] = {"verts": int(face.sum()), "moved": int((moved & face).sum())}
        cost["body: the rest"] = {"verts": int((~face & ~is_helper).sum()), "moved": int((moved & ~face).sum())}
    else:
        cost[name] = {"verts": int(len(moved)), "moved": int(moved.sum()), "largest_mm": round(float(np.linalg.norm(masked, axis=1).max()) * 1000, 1)}
    if not obj.data.shape_keys:
        obj.shape_key_add(name="Basis")
    key = obj.shape_key_add(name="Strong")
    key.data.foreach_set("co", to_local(obj, co_a[name] + masked).ravel())
    key.slider_max = 2.0  # the offsets can be overdriven for a broader caricature
    key.value = 0.0
for row in cost.values():
    row["dense_bytes"] = row["verts"] * 12 if row["moved"] else 0  # one float32 position per vertex
    row["sparse_bytes"] = row["moved"] * 16  # index + position for the vertices that move
REPORT["shape_key_cost"] = cost
log("shape key cost", json.dumps(cost))


def export(filename, objects):
    activate(rig_a)
    for obj in objects:
        obj.select_set(True)
    path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=False, export_skins=True,
                              export_all_influences=False, export_morph=True, export_morph_normal=False, export_try_sparse_sk=True,
                              export_attributes=True, export_animations=False, export_cameras=False, export_lights=False, export_yup=True,
                              export_image_format="NONE")
    size = os.path.getsize(path)
    os.remove(path)
    return size


# ------------------------------------------------------------------ pictures
scene = bpy.context.scene
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
scene.cycles.device = "CPU"
for candidate in ("OPTIX", "CUDA"):
    try:
        prefs.compute_device_type = candidate
        prefs.get_devices()
        if any(d.type == candidate for d in prefs.devices):
            for d in prefs.devices:
                d.use = d.type == candidate
            scene.cycles.device = "GPU"
            break
    except Exception:  # noqa: BLE001
        continue
scene.cycles.samples = 96
scene.cycles.use_denoising = True
scene.view_settings.view_transform = "AgX"
world = bpy.data.worlds.new("ProbeWorld")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.02, 0.022, 0.03, 1.0)
scene.world = world


def recolour(obj, tint, grey, gain):
    colour = [gain * (int(tint[i : i + 2], 16) / 255) ** 2.2 for i in (1, 3, 5)] + [1.0]
    for material in obj.data.materials:
        if not material or not material.use_nodes:
            continue
        tree = material.node_tree
        for node in list(tree.nodes):
            if node.type != "BSDF_PRINCIPLED":
                continue
            base = node.inputs["Base Color"]
            if not base.links:
                base.default_value = colour
                continue
            source = base.links[0].from_socket
            if grey:
                value = tree.nodes.new("ShaderNodeRGBToBW")
                tree.links.new(source, value.inputs[0])
                source = value.outputs[0]
            mix = tree.nodes.new("ShaderNodeMixRGB")
            mix.blend_type = "MULTIPLY"
            mix.inputs[0].default_value = 1.0
            mix.inputs[2].default_value = colour
            tree.links.new(source, mix.inputs[1])
            tree.links.new(mix.outputs[0], base)


def ramp(obj, dark, light, lo, hi):
    """Stand-in colouring for a suit that is one mesh with its shirt: the dark cloth takes one colour, the pale shirt another."""
    rgb = lambda tint: [(int(tint[i : i + 2], 16) / 255) ** 2.2 for i in (1, 3, 5)] + [1.0]
    for material in obj.data.materials:
        if not material or not material.use_nodes:
            continue
        tree = material.node_tree
        for node in list(tree.nodes):
            if node.type != "BSDF_PRINCIPLED" or not node.inputs["Base Color"].links:
                continue
            base = node.inputs["Base Color"]
            value = tree.nodes.new("ShaderNodeRGBToBW")
            tree.links.new(base.links[0].from_socket, value.inputs[0])
            blend = tree.nodes.new("ShaderNodeValToRGB")
            blend.color_ramp.elements[0].position, blend.color_ramp.elements[0].color = lo, rgb(dark)
            blend.color_ramp.elements[1].position, blend.color_ramp.elements[1].color = hi, rgb(light)
            tree.links.new(value.outputs[0], blend.inputs[0])
            tree.links.new(blend.outputs[0], base)


def matte(obj, roughness):
    for material in obj.data.materials:
        if not material or not material.use_nodes:
            continue
        for node in material.node_tree.nodes:
            if node.type == "BSDF_PRINCIPLED":
                for link in list(node.inputs["Roughness"].links):
                    material.node_tree.links.remove(link)
                node.inputs["Roughness"].default_value = roughness


SUIT_RAMP = arg("--suit-ramp")  # "#dark,#light": colours the "top" by its brightness instead of by the spec's dye
for slot, obj in parts_a.items():
    dye = SPEC.get("dyes", {}).get(slot)
    tint = SPEC.get("tints", {}).get(slot)
    if slot == "top" and SUIT_RAMP:
        ramp(obj, *SUIT_RAMP.split(","), 0.12, 0.45)
    elif dye:
        recolour(obj, dye["color"] if isinstance(dye, dict) else dye, True, 1.6)
    elif tint and slot != "eyewear":
        recolour(obj, tint, slot == "hair", 5.5 if slot == "hair" else 1.0)
    if slot not in ("eyes", "eyebrows", "eyelashes", "eyewear"):
        matte(obj, {"shoes": 0.42, "teeth": 0.25, "tongue": 0.35, "hair": 0.6}.get(slot, 0.82))
matte(body_a, 0.52)


def area(name, loc, target, energy, color, size):
    data = bpy.data.lights.new(name, "AREA")
    data.energy, data.color, data.size = energy, color, size
    obj = bpy.data.objects.new(name, data)
    obj.location = loc
    obj.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(obj)


height = float(co_a["body"][~is_helper][:, 2].max())
head_z = height * 0.93
area("Key", (0.9, -1.5, head_z + 0.9), (0, 0, head_z - 0.1), 80, (1.0, 0.86, 0.70), 0.9)
area("Fill", (-1.4, -1.1, head_z + 0.1), (0, 0, head_z - 0.2), 14, (0.60, 0.72, 1.0), 1.6)
area("Rim", (-0.8, 1.5, head_z + 0.6), (0, 0, head_z), 90, (1.0, 0.9, 0.78), 0.6)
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


def pose(strong, face):
    for obj in OBJECTS.values():
        for key in obj.data.shape_keys.key_blocks[1:]:
            key.value = strong if key.name == "Strong" else face.get(key.name, 0.0)


elbow = joints_a["lowerarm_l"]
for label, strong, face in (("normal", 0.0, {}), ("strong", 1.0, {}), ("strong_scowl", 1.0, SCOWL), ("strong_x150_scowl", 1.5, SCOWL)):
    pose(strong, face)
    shoot(f"chest_{label}.png", (0.3, -2.0, head_z - 0.08), (0, 0, head_z - 0.2), 62, (900, 800))
    if label in ("normal", "strong"):
        shoot(f"face_{label}.png", (0.22, -0.9, head_z + 0.02), (0, 0, head_z - 0.02), 85, (640, 768))
        shoot(f"arm_{label}.png", (float(elbow[0]) - 0.05, -0.9, float(elbow[2]) + 0.3), (float(elbow[0]) - 0.1, 0.0, float(elbow[2]) + 0.08), 60, (800, 600))
pose(0.0, {})

# measured: the body exported with and without the Strong key (textures left out of both)
with_key = export("size_body.glb", [body_a])
for obj in OBJECTS.values():
    obj.shape_key_remove(obj.data.shape_keys.key_blocks["Strong"])
without_key = export("size_body.glb", [body_a])
REPORT["measured_body_glb_bytes"] = {"with_key": with_key, "without_key": without_key, "extra": with_key - without_key}
log("measured", REPORT["measured_body_glb_bytes"])

with open(os.path.join(OUT_DIR, "report.json"), "w", encoding="utf-8") as fh:
    json.dump(REPORT, fh, indent=1)
log("done in", round(time.time() - t0, 1), "s")
