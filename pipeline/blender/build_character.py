"""Build one character from a JSON spec and export web-ready GLBs.

    blender.exe -b --python pipeline/blender/build_character.py -- --spec pipeline/characters/<id>.json --out <dir> [--preview]

Output in <dir>:
    body.glb            skin, face (52 ARKit shape keys), eyes, teeth, tongue, brows, lashes + skeleton
    hair_<asset>.glb    one file per hair / garment, each carrying the same skeleton
    <slot>_<asset>.glb
    manifest.json       parts, slots and which body vertices each garment hides
    preview_*.png       with --preview

The body keeps a `_VID` vertex attribute (the MakeHuman base-mesh vertex index) so the
client can hide skin under clothes for any mix of garments. Body, garments and hair also carry
`_AO`, a baked per-vertex occlusion that the web build turns into vertex colours.

Spec fields besides the parts themselves (all optional):
    macro, targets      the MakeHuman shape; STYLE_MACRO and STYLE_TARGETS below are the cast's shared style
    tints               {slot: "#rrggbb"}: multiplies a part's colour; for hair it is the hair colour
    dyes                {slot: "#rrggbb" or {"color", "flat"}}: replaces a garment's colour (a tint can only darken)
                        {slot: {"parts": {"tie": "#5c2a30"}}}: only the named parts (pipeline/assets/garment_parts.json),
                        the texture's light and dark kept; with "flat": true one flat colour per part and no texture
    look                the painted look: see DEFAULT_LOOK in pipeline/tools/optimize_glb.mjs
    rest_face           {ARKit key: weight}: the character's own resting expression
    looks               {name: {"look": {...}, "rest_face": {...}}}: other ways the same face is made up, each painted
                        as a face texture of its own (face_<name>.webp) for an outfit to wear; "look" holds only what
                        differs from the default look, "rest_face" replaces the default one
    fit                 {slot: {"scale", "tilt", "move"}}: nudges a part whose own fit is off
    tuck                {under slot: over slot}: wears one garment under another
    hair_knot           true or a radius: rolls a hanging tail into a bun
    hair_fringe         {"lift": metres above the eye line or "hairline"} combs a fringe up; {"cut": metres, "slant", "dip"} cuts it clean
    hair_trim           metres taken off the hair's length
    hair_mirror         true wears the hair mirrored: the parting on the other side
    scalp_fill          0..1: the hairline painted onto the skin, for hair combed off the forehead or parted
                        ({"amount": 0..1, "whole": true} paints the whole scalp, the back too: a head under a hat)
    hair_strands, hair_over_eyes, hair_through_hat, lower_lashes: true keeps what the build otherwise removes
    occlusion, style    false skips the occlusion bake / the shared style
    thicken             {slot: {by, under}}: thin wires of a part made stouter (metres; see thicken)
    face                {"features", "eyes", "eye_back", "eye_apart", "eye_tilt", "mouth", "mouth_back", "taper", "neck", "head"}: the stylised face, a warp of the head beyond the stock targets (see face_warp)
"""

import base64
import json
import math
import os
import re
import sys
import time

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.interpolate import poly_3d_calc

from bl_ext.user_default.mpfb.services.assetservice import AssetService
from bl_ext.user_default.mpfb.services.faceservice import ARKIT_FACEUNITS, FaceService
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService

ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []


def arg(name, default=None):
    return ARGS[ARGS.index(name) + 1] if name in ARGS else default


ASSET_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets")
# --outfit <overlay.json>: the character's spec with some fields replaced (see "outfits" below). The spec is then
# pipeline/characters/<the overlay's base>.json unless --spec names another.
OUTFIT_PATH = os.path.abspath(arg("--outfit")) if arg("--outfit") else None
OUTFIT = None
if OUTFIT_PATH:
    with open(OUTFIT_PATH, encoding="utf-8") as fh:
        OUTFIT = json.load(fh)
SPEC_PATH = os.path.abspath(arg("--spec") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "characters", OUTFIT["base"] + ".json"))
OUT_DIR = os.path.abspath(arg("--out"))
PREVIEW = "--preview" in ARGS
CLAY = os.path.abspath(arg("--clay")) if arg("--clay") else None  # a folder: render the finished head shape as grey clay into it and stop (no parts, no bake, no export)
SHAPE_TARGET_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "targets")
RIG_NAME = "game_engine"
BODY_PART_KINDS = ("eyes", "eyebrows", "eyelashes", "teeth", "tongue")
ALPHA_KINDS = ("hair", "eyebrows", "eyelashes", "eyes", "eyewear", "beard", "moustache")  # the eye mesh has a clear cornea shell, glasses clear lenses, a beard is cards like hair
ROUGHNESS = {"shoes": 0.42, "teeth": 0.25, "tongue": 0.35}  # everything else is cloth

# One look for the whole cast: clean realism with a little more presence. Heads, hands
# and eyes are a touch bigger than life and bodies a touch fuller, so faces and
# gestures read across a table. A spec's own targets win over these.
STYLE_TARGETS = {
    "head-scale-horiz-incr": 0.25,
    "head-scale-vert-incr": 0.5,
    "head-scale-depth-incr": 0.4,
    # faces: open, readable eyes, a brow that sits clear of them and a mouth that rests level
    # instead of sagging. Without these the stock head looks sullen at rest.
    "sym:eye-scale-incr": 0.65,
    "sym:eye-height2-incr": 0.2,
    "eyebrows-trans-up": 0.4,
    "mouth-angles-up": 0.4,
}
STYLE_MACRO = {"muscle": 0.08, "weight": 0.06}
# Hands: about 1.1 times a normal hand, so they read across the table without dwarfing a 64 by 92 mm card.
# Metres from the wrist joint to the tip of the middle finger, for a woman and for a man. The stock hand
# grows with height and build (a tall young man's is a fifth longer than life before any scaling), so the
# hand-scale target is solved per character to reach this length. A spec's own hand-scale target wins.
STYLE_HAND_LENGTH = (0.180, 0.204)
# The lifted mouth corners leave the lips a hair apart, and the teeth show as a white line: rest them closed.
STYLE_REST = {"mouthClose": 0.2}

os.makedirs(OUT_DIR, exist_ok=True)
with open(SPEC_PATH, encoding="utf-8") as fh:
    SPEC = json.load(fh)
# ------------------------------------------------------------------ outfits
# An outfit is an overlay on the character's spec: the same body and skeleton in other clothes, hair, paint and
# resting face. "garments", "dyes", "fit", "tuck" and "tints" replace the character's when given; "hair" or
# "hair_style" replaces the hair and everything said about it; "look" and "rest_face" are laid over the character's;
# "makeup" picks a layer of pipeline/assets/makeup.json (a name, or {"layer": name, ...single values}) that goes
# between the character's look and the outfit's own. Fields only outfits use:
#   outfit        "<character>.<name>": the name is the folder the web build writes beside the character
#   fit.<slot>    {"scale", "tilt", "move", "sleeves": true | {"gap", "squash"}}: sleeves presses the side of a loose sleeve
#                 that lies on the table onto the arm (a cuff that `stage_clip` finds in the table)
#   remove        {"<slot>": ["<part>", ...]}: connected parts of a garment taken off before anything is measured on it
#                 (hidden skin, occlusion); a part is a name from pipeline/assets/garment_parts.json, a vertex count,
#                 or {"box": [[x0, y0, z0], [x1, y1, z1]]} (rest pose, metres) for the faces whose middle is inside
#   dyes.<slot>.parts  {"<part>": "#rrggbb", "rest": ...}: one colour per connected part, in one material
#   bare_arms     {"l": 0.6, "r": 0.5}: sleeves that a recipe pushes up to that share of the forearm (its skin is not shaded there)
#   surfaces      {"<slot>": "<class>" | {"class", "roughness", "env"} | {"parts": {"<part>": "<class>"}}}: how the
#                 surface takes light (cloth, leather, satin, velvet, metal, fur, sheer); "materials" is read as the same
#   facial_hair, moustache  {"asset", "tint"}: fitted like a garment, drawn as cut-out cards (slots beard, moustache)
#   hair_finish   "glossy": a tighter, stronger highlight on the hair
#   cull_inside   [["top", "bottom"]]: the faces of the first garment that lie inside the second are deleted
#   decimate      {"<slot>": share}: the garment collapsed to that share of its faces
#   shape_keys    [{"name", "macro", "targets", "bones", "fade": {"bone", "from", "to"}, "strength"}]: the body moved
#                 towards the same body with these macro values and targets, where it follows the listed bones.
#                 Past what targets reach: "swell": [{"from", "to", "by", "window": [in0, in1, out0, out1], "reach", "spare"}] makes a
#                 limb thicker about the line between two bones (a bone named _l counts for both sides; window: along
#                 that line, 0 at the first bone, 1 at the second; spare: a direction whose side does not grow, as the side
#                 of the forearm that lies on the table), "push": [{"at", "size", "by"}] moves the skin softly
#                 (metres, y up, z forward; a place off the middle counts for both sides)
#                 "soften": [{"at", "size", "rounds"}] evens the skin out there afterwards (a crease under a widened jaw)
#   legs          "apart" | "together" | "crossed": how the wearer sits
#   own_view      {"hide": ["<slot>" | {"slot", "material"} | {"slot", "box": [[x0, y0, z0], [x1, y1, z1]]}]}: what blocks
#                 the wearer's own view (a capelet's rim, a chest module, a stole) and is hidden there, with the head:
#                 a whole part, the faces of one material of it, or its connected pieces that lie entirely inside a
#                 box (metres, the part file's own axes: y up, z forward). Resolved by the web build; scripted pieces
#                 can instead carry a vertex attribute _OWN (1 on the vertices of such a piece)
#   tailor        {"<slot>": {"weave", "seams", "folds", "strain", "gaps"}}: a flat-dyed garment gets the look of cut and
#                 sewn cloth (yarn, twill, seams, stitching, folds from its own skeleton): see pipeline/tools/tailor.mjs
#   props         recipe names for pipeline/outfits/props/try_on.py (run after this build by pipeline/tools/build_outfit.sh)
OUTFIT_HAIR_KEYS = ("hair", "hair_style", "hair_knot", "hair_fringe", "hair_trim", "hair_mirror", "scalp_fill", "hair_strands", "hair_over_eyes", "hair_through_hat")
BASE_SPEC = json.loads(json.dumps(SPEC))
if OUTFIT:
    if OUTFIT.get("base", SPEC["id"]) != SPEC["id"]:
        raise SystemExit(f"outfit {OUTFIT.get('outfit')} is made for {OUTFIT.get('base')}; the spec is {SPEC['id']}")
    if "hair" in OUTFIT or "hair_style" in OUTFIT:
        for key in OUTFIT_HAIR_KEYS:
            SPEC.pop(key, None)
    SPEC.pop("looks", None)  # the character's other faces are not the outfit's
    worn_look = dict(SPEC.get("look", {}))
    if OUTFIT.get("makeup"):
        with open(os.path.join(ASSET_DIR, "makeup.json"), encoding="utf-8") as fh:
            layers = json.load(fh)
        chosen = OUTFIT["makeup"] if isinstance(OUTFIT["makeup"], dict) else {"layer": OUTFIT["makeup"]}
        if chosen.get("layer", "none") not in layers:
            raise SystemExit(f"no make-up layer {chosen.get('layer')!r} in pipeline/assets/makeup.json: {sorted(layers)}")
        worn_look.update({k: v for k, v in layers[chosen.get("layer", "none")].items() if not k.startswith("_")})
        worn_look.update({{"gloss": "lip_gloss"}.get(k, k): v for k, v in chosen.items() if k != "layer"})
    worn_look.update(OUTFIT.get("look", {}))
    for key, value in OUTFIT.items():
        if key in ("base", "look", "makeup"):
            continue
        SPEC[key] = {**SPEC.get(key, {}), **value} if key == "rest_face" else value
    SPEC["look"] = worn_look
    if "garments" in OUTFIT:
        # what the character says about a slot (a nudge to its fit, a dye) goes with the garment it was said about
        kept = {g["slot"] for g in SPEC["garments"] if g in BASE_SPEC.get("garments", [])}
        for key in ("fit", "dyes", "tailor", "surfaces", "remove", "decimate"):
            if key not in OUTFIT and key in SPEC:
                SPEC[key] = {slot: value for slot, value in SPEC[key].items() if slot in kept}
        for key in ("bare_arms", "props"):  # said about the usual clothes as a whole
            if key not in OUTFIT:
                SPEC.pop(key, None)
if "materials" in SPEC and "surfaces" not in SPEC:
    SPEC["surfaces"] = SPEC.pop("materials")

if arg("--patch"):  # a JSON file laid over the spec, for trying a shape without editing the spec
    def _lay(over, under):
        for key, value in over.items():
            if isinstance(value, dict) and isinstance(under.get(key), dict):
                _lay(value, under[key])
            else:
                under[key] = value

    with open(os.path.abspath(arg("--patch")), encoding="utf-8") as fh:
        _lay(json.load(fh), SPEC)


def log(*parts):
    print("[build]", *parts, flush=True)


def asset(subdir, folder, kind="mhclo"):
    listing = AssetService.list_mhmat_assets(subdir) if kind == "mhmat" else AssetService.list_mhclo_assets(subdir)
    for path in listing:
        if os.path.basename(os.path.dirname(str(path))) == folder:
            return str(path)
    raise SystemExit(f"asset not found: {subdir}/{folder}")


def activate(obj, mode="OBJECT"):
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    if mode != "OBJECT":
        bpy.ops.object.mode_set(mode=mode)


def expand_targets(targets):
    """`sym:name` loads the left and right variants with the same weight."""
    stack = []
    for name, value in targets.items():
        names = [f"l-{name[4:]}", f"r-{name[4:]}"] if name.startswith("sym:") else [name]
        for n in names:
            if TargetService.target_full_path(n) and os.path.basename(TargetService.target_full_path(n)).startswith(n + ".target"):
                stack.append({"target": n, "value": float(value)})
            else:
                log("MISSING TARGET", n)
    return stack


def opaque(material):
    """Unlink alpha so the exporter writes an opaque glTF material."""
    if not material or not material.use_nodes:
        return
    for node in material.node_tree.nodes:
        if node.type == "BSDF_PRINCIPLED":
            for link in list(node.inputs["Alpha"].links):
                material.node_tree.links.remove(link)
            node.inputs["Alpha"].default_value = 1.0


def matte(material, roughness):
    """The MakeHuman spec maps read as plastic; use one roughness per surface kind."""
    if not material or not material.use_nodes:
        return
    for node in material.node_tree.nodes:
        if node.type == "BSDF_PRINCIPLED":
            for link in list(node.inputs["Roughness"].links):
                material.node_tree.links.remove(link)
            node.inputs["Roughness"].default_value = roughness


# ------------------------------------------------------------------ build
t0 = time.time()
for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)

macro = TargetService.get_default_macro_info_dict()
for key, value in SPEC["macro"].items():
    macro[key] = value
if SPEC.get("style", True):
    for key, value in STYLE_MACRO.items():
        macro[key] = min(1.0, macro[key] + value)


def shape(hand_scale, other_macro=None, more_targets=None):
    """The body in its final shape, rigged. hand_scale: the hand-scale target, negative for smaller; None leaves it to the spec.

    With other_macro and more_targets it is a second body beside the first, for measuring a shape against (see shape_keys).
    """
    second = other_macro is not None
    if not second:
        for obj in list(bpy.data.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
    body = HumanService.create_human(scale=0.1, macro_detail_dict=other_macro if second else macro, feet_on_ground=True)
    body.name = "BodyShaped" if second else "Body"
    targets = {**(STYLE_TARGETS if SPEC.get("style", True) else {}), **SPEC.get("targets", {}), **(more_targets or {})}
    if hand_scale is not None and abs(hand_scale) > 1e-4:
        targets["sym:hand-scale-incr" if hand_scale > 0 else "sym:hand-scale-decr"] = abs(hand_scale)
    detail = expand_targets(targets)
    if detail:
        TargetService.bulk_load_targets(body, detail)
    # sculpted targets from the MakeHuman community library (CC0; see docs/redesign/asset-credits.md),
    # kept in pipeline/assets/targets: {"file name without .target": weight}
    for name, value in SPEC.get("shape_targets", {}).items():
        path = name if os.path.isfile(name) else os.path.join(SHAPE_TARGET_DIR, name + ".target")
        if not os.path.isfile(path):
            log("MISSING TARGET", name)
            continue
        key = TargetService.load_target(body, path, weight=0.0, name="shape_" + os.path.splitext(os.path.basename(path))[0][:40])
        key.slider_min, key.slider_max = -2.0, 2.0
        key.value = float(value)
    TargetService.bake_targets(body)
    skeleton = HumanService.add_builtin_rig(body, RIG_NAME)
    skeleton.name = "RigShaped" if second else "Rig"
    return body, skeleton, len(detail)


def hand_length(body, skeleton):
    """Wrist joint to the tip of the middle finger along the bones, metres (as optimize_glb.mjs measures it)."""
    joint = lambda name: skeleton.matrix_world @ skeleton.data.bones[name].head_local
    wrist, j1, j2, j3 = (joint(name) for name in ("hand_l", "middle_01_l", "middle_02_l", "middle_03_l"))
    along = (j3 - j2).normalized()
    last = body.vertex_groups["middle_03_l"].index
    bones = {g.index for g in body.vertex_groups if g.name in skeleton.data.bones}
    # the helper geometry (joint cubes sit past the fingertips) is not part of the hand
    helpers = {g.index for g in body.vertex_groups if g.name in ("HelperGeometry", "JointCubes")}
    reach = 0.0
    for v in body.data.vertices:
        if any(g.group in helpers and g.weight > 0.0 for g in v.groups):
            continue
        mine = sum(g.weight for g in v.groups if g.group == last)
        if mine > 0.0 and mine > 0.5 * sum(g.weight for g in v.groups if g.group in bones):  # as exported: bone weights add up to one
            reach = max(reach, (body.matrix_world @ v.co - j3).dot(along))
    return (j1 - wrist).length + (j2 - j1).length + (j3 - j2).length + reach


own_hand = any("hand-scale" in name for name in SPEC.get("targets", {}))
if own_hand or not SPEC.get("style", True):
    basemesh, rig, shaped = shape(None)
    log("hands: wrist to middle fingertip", round(hand_length(basemesh, rig) * 1000), "mm (not solved)")
else:
    wanted = STYLE_HAND_LENGTH[0] + (STYLE_HAND_LENGTH[1] - STYLE_HAND_LENGTH[0]) * macro["gender"]
    tried = []  # (hand scale, length)
    scale = 0.2
    for _ in range(4):
        basemesh, rig, shaped = shape(scale)
        tried.append((scale, hand_length(basemesh, rig)))
        if abs(tried[-1][1] - wanted) < 0.001:
            break
        # the length is close to linear in the target: about 55 mm for the whole of it
        slope = 0.055 if len(tried) < 2 or abs(tried[-1][0] - tried[-2][0]) < 1e-4 else (tried[-1][1] - tried[-2][1]) / (tried[-1][0] - tried[-2][0])
        scale = max(-1.0, min(1.0, scale + (wanted - tried[-1][1]) / max(slope, 0.01)))
        if abs(scale - tried[-1][0]) < 1e-4:
            break
    log("hands: wrist to middle fingertip", round(tried[-1][1] * 1000), "mm, wanted", round(wanted * 1000), "; hand scale", round(tried[-1][0], 3), "after", len(tried), "tries")
log("shaped with", shaped, "detail targets")
HAND_SCALE_USED = None if (own_hand or not SPEC.get("style", True)) else tried[-1][0]


def world_coords(obj):
    count = len(obj.data.vertices)
    co = np.empty(count * 3, dtype=np.float64)
    obj.data.vertices.foreach_get("co", co)
    world = np.array(obj.matrix_world)
    return co.reshape(count, 3) @ world[:3, :3].T + world[:3, 3]


# "shape_keys": a masked morph, baked (pipeline/outfits/build_needs.md, need 5). The same body is made once more with
# the entry's macro values and targets; a vertex takes the difference (about this character's own skeleton, which
# stays as it is) by the share of its weights on the listed bones, fading out along the fade bone. It is applied
# here, before anything is fitted, so every part and garment is fitted to the shaped body. The web build ships the
# skin's offsets as a small file beside the outfit (the body file stays the character's).
SHAPE_ARM = re.compile(r"(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)(_\d+)?_(l|r)$")
SHAPE_BELOW_ELBOW = re.compile(r"(lowerarm|hand|thumb|index|middle|ring|pinky)(_\d+)?_(l|r)$")
for entry in SPEC.get("shape_keys", []):
    if entry.get("ship", "baked") != "baked":
        log("shape", entry.get("name"), ": only 'baked' is built (the look is fixed); baking it")
    step = lambda lo, hi, x: (lambda t: t * t * (3.0 - 2.0 * t))(np.clip((x - lo) / (hi - lo), 0.0, 1.0))
    co_a = world_coords(basemesh)
    joints_a = {bone.name: np.array(rig.matrix_world @ bone.head_local) for bone in rig.data.bones}
    other = dict(macro)
    other.update(entry.get("macro", {}))
    body_b, rig_b, _ = shape(HAND_SCALE_USED, other, entry.get("targets", {}))
    co_b = world_coords(body_b)
    joints_b = {bone.name: np.array(rig_b.matrix_world @ bone.head_local) for bone in rig_b.data.bones}
    for obj in (body_b, rig_b):
        bpy.data.objects.remove(obj, do_unlink=True)
    count = len(co_a)
    names = {g.index: g.name for g in basemesh.vertex_groups if g.name in joints_a}
    wanted = tuple(entry.get("bones", []))
    total, allowed, below = np.zeros(count), np.zeros(count), np.zeros(count)
    carried = np.zeros((count, 3))  # what the other body's own skeleton alone would move each vertex by: not part of the shape
    arm = {"l": np.zeros(count), "r": np.zeros(count)}
    for v in basemesh.data.vertices:
        for g in v.groups:
            bone = names.get(g.group)
            if not bone or g.weight <= 0.0:
                continue
            total[v.index] += g.weight
            carried[v.index] += g.weight * (joints_b[bone] - joints_a[bone])
            if not wanted or bone.startswith(wanted):
                allowed[v.index] += g.weight
            if SHAPE_ARM.match(bone):
                arm[bone[-1]][v.index] += g.weight
            if SHAPE_BELOW_ELBOW.match(bone):
                below[v.index] += g.weight
    bound = total > 1e-6
    safe = np.maximum(total, 1e-6)
    carried[bound] /= total[bound, None]
    local = co_b - co_a - carried
    mask = step(0.25, 0.85, np.where(bound, allowed / safe, 0.0))
    fade = entry.get("fade")
    if fade:
        for side in ("l", "r"):
            bone = rig.data.bones[f"{fade['bone']}_{side}"]
            start = joints_a[bone.name]
            end = joints_a[bone.children[0].name] if bone.children else np.array(rig.matrix_world @ bone.tail_local)
            axis = (end - start) / np.dot(end - start, end - start)
            share = np.where(bound, arm[side] / safe, 0.0)  # how much of this vertex belongs to the arm
            along = (co_a - start) @ axis  # 0 at the bone's head, 1 at its end
            mask = mask * ((1.0 - share) + share * (1.0 - step(float(fade["from"]), float(fade["to"]), along)))
    mask[mask < 0.005] = 0.0  # no sliver of an offset past the end of a fade
    moved = local * mask[:, None] * float(entry.get("strength", 1.0))
    # past what the stock targets reach: limbs swollen about their bones, and soft pushes
    for how in entry.get("swell", []):
        for side in ("l", "r") if how["from"].endswith("_l") else ("",):
            name = lambda key: how[key][:-1] + side if side else how[key]
            start, end = joints_a[name("from")], joints_a[name("to")]
            axis = (end - start) / np.dot(end - start, end - start)
            along = (co_a - start) @ axis
            out = co_a - start - along[:, None] * (end - start)
            t = how.get("window", [-0.2, 0.2, 0.8, 1.2])
            take = step(t[0], t[1], along) * (1.0 - step(t[2], t[3], along))
            take = take * (np.where(bound, arm[side] / safe, 0.0) if side else 1.0 - step(0.8, 1.25, np.linalg.norm(out, axis=1) / float(how.get("reach", 0.11))))
            if how.get("spare"):  # the side the arm lies on: it stays, or it sinks into the table
                flip = -1.0 if side == "r" else 1.0
                lee = np.array([how["spare"][0] * flip, -how["spare"][2], how["spare"][1]])
                facing = (out / np.maximum(np.linalg.norm(out, axis=1), 1e-6)[:, None]) @ (lee / np.linalg.norm(lee))
                take = take * (1.0 - step(-0.25, 0.5, facing))
            moved += out * (take * float(how["by"]))[:, None]
    for how in entry.get("push", []):
        for flip in (1.0, -1.0) if how["at"][0] else (1.0,):
            axes = lambda v: np.array([v[0] * flip, -v[2], v[1]])  # the spec speaks as the web files do: y up, z forward
            size = np.array([how["size"][0], how["size"][2], how["size"][1]]) if isinstance(how["size"], list) else np.full(3, float(how["size"]))
            near = np.exp(-(((co_a - axes(how["at"])) / size) ** 2).sum(axis=1) / 2.0)
            near = np.where(near < 0.02, 0.0, near) * (1.0 - np.clip(np.where(bound, below / safe, 0.0), 0.0, 1.0))
            moved += axes(how["by"])[None, :] * near[:, None]
    if entry.get("soften"):  # where a swollen neck runs into a widened jaw the skin creases: evened out with its neighbours, softly round a place
        pairs = np.empty(len(basemesh.data.edges) * 2, dtype=np.int64)
        basemesh.data.edges.foreach_get("vertices", pairs)
        pairs = pairs.reshape(-1, 2)
        pairs = pairs[bound[pairs].all(axis=1)]
        ends, others = np.concatenate([pairs[:, 0], pairs[:, 1]]), np.concatenate([pairs[:, 1], pairs[:, 0]])
        links = np.maximum(np.bincount(ends, minlength=count), 1)
        for how in entry["soften"]:
            near = np.zeros(count)
            for flip in (1.0, -1.0) if how["at"][0] else (1.0,):
                place = np.array([how["at"][0] * flip, -how["at"][2], how["at"][1]])
                size = np.array([how["size"][0], how["size"][2], how["size"][1]])
                near = np.maximum(near, np.exp(-(((co_a - place) / size) ** 2).sum(axis=1) / 2.0))
            near = np.where(bound & (near > 0.05), near, 0.0)[:, None] * 0.6
            for _ in range(int(how.get("rounds", 10))):
                here = co_a + moved
                mean = np.stack([np.bincount(ends, weights=here[others, k], minlength=count) for k in range(3)], axis=1) / links[:, None]
                moved += (mean - here) * near
    far = np.linalg.norm(moved, axis=1)
    moved[far < 5e-6] = 0.0
    back = np.array(basemesh.matrix_world.inverted())[:3, :3]
    co = np.empty(count * 3, dtype=np.float64)
    basemesh.data.vertices.foreach_get("co", co)
    basemesh.data.vertices.foreach_set("co", (co.reshape(count, 3) + moved @ back.T).ravel())
    basemesh.data.update()
    hands = np.where(bound, below / safe, 0.0) > 0.5
    log("shape", entry.get("name"), ":", int((far >= 5e-6).sum()), "of", count, "vertices moved, most", round(float(far.max()) * 1000, 1), "mm; forearms and hands", round(float(far[hands].max()) * 1000, 2) if hands.any() else 0.0, "mm; joints of the other body differ by up to", round(max(float(np.linalg.norm(joints_b[n] - joints_a[n])) for n in joints_a) * 1000, 1), "mm (left out)")
HumanService.set_character_skin(asset("skins", SPEC["skin"], "mhmat"), basemesh, skin_type="GAMEENGINE", material_instances=False)

parts = []  # (slot, asset folder, object)
for kind in BODY_PART_KINDS:
    folder = SPEC.get(kind)
    if not folder:
        continue
    obj = HumanService.add_mhclo_asset(asset(kind, folder), basemesh, asset_type=kind.capitalize(), subdiv_levels=0, material_type="GAMEENGINE")
    obj.name = kind.capitalize()
    parts.append((kind, folder, obj))
GENERATED_HAIR = None  # the hair grown by pipeline/hair/hairgen.py for the spec's "hair_style" (made further down, when the head has its final shape and the clothes are on)
if SPEC.get("hair") and not SPEC.get("hair_style"):
    obj = HumanService.add_mhclo_asset(asset("hair", SPEC["hair"]), basemesh, asset_type="Hair", subdiv_levels=0, material_type="GAMEENGINE")
    obj.name = "Hair"
    parts.append(("hair", SPEC["hair"], obj))
for garment in SPEC.get("garments", []):
    obj = HumanService.add_mhclo_asset(asset("clothes", garment["asset"]), basemesh, asset_type="Clothes", subdiv_levels=0, material_type="GAMEENGINE")
    obj.name = garment["slot"].capitalize() + "_" + garment["asset"]
    parts.append((garment["slot"], garment["asset"], obj))
for field, slot in (("facial_hair", "beard"), ("moustache", "moustache")):
    wanted = SPEC.get(field)
    if not wanted:
        continue
    folder = wanted["asset"] if isinstance(wanted, dict) else wanted
    found = None
    for subdir in ("clothes", "hair"):
        try:
            found = asset(subdir, folder)
            break
        except SystemExit:
            continue
    if not found:
        raise SystemExit(f"asset not found: {folder} (clothes, hair)")
    obj = HumanService.add_mhclo_asset(found, basemesh, asset_type="Clothes", subdiv_levels=0, material_type="GAMEENGINE")
    obj.name = slot.capitalize() + "_" + folder
    parts.append((slot, folder, obj))
    if isinstance(wanted, dict) and wanted.get("tint"):
        SPEC["tints"] = {**SPEC.get("tints", {}), slot: wanted["tint"]}
log("parts", [(slot, folder) for slot, folder, _ in parts])

eyes_obj = next((o for slot, _, o in parts if slot == "eyes"), None)
if SPEC.get("eye_color") or SPEC.get("eye_tint"):
    log("eye_color and eye_tint are ignored: the iris is painted from look.iris")

# face shape keys, copied onto brows / lashes / teeth / tongue by MPFB
TargetService.bulk_load_targets(basemesh, [{"target": name, "value": 0.0} for name in ARKIT_FACEUNITS])
FaceService.interpolate_targets(basemesh)
face_keys = [k.name for k in basemesh.data.shape_keys.key_blocks][1:]
log("face keys", len(face_keys))

# eyes turn on bones, garments and hair do not morph
for slot, _, obj in parts:
    if slot in ("eyes", "hair") or slot not in BODY_PART_KINDS:
        if obj.data.shape_keys:
            obj.shape_key_clear()

def fit_part(obj, fit):
    """Nudge a fitted part: scale it about its own middle, tilt it forwards, then move it.

    "scale" is one factor or [x, y, z]; "tilt" is in degrees, positive lowers the front;
    "move" is in metres: x to the character's left, y backwards, z up.
    """
    world = obj.matrix_world
    back = world.inverted()
    points = [world @ v.co for v in obj.data.vertices]
    lo = Vector([min(p[k] for p in points) for k in range(3)])
    hi = Vector([max(p[k] for p in points) for k in range(3)])
    centre = (lo + hi) / 2
    scale = fit.get("scale", 1.0)
    sx, sy, sz = scale if isinstance(scale, list) else (scale, scale, scale)
    turn = Matrix.Rotation(math.radians(fit.get("tilt", 0.0)), 3, "X")
    move = Vector(fit.get("move", (0.0, 0.0, 0.0)))
    for v, p in zip(obj.data.vertices, points):
        d = p - centre
        v.co = back @ (centre + turn @ Vector((d.x * sx, d.y * sy, d.z * sz)) + move)
    obj.data.update()


def press_sleeves(obj, how):
    """The side of a sleeve that lies on the table is pressed onto the arm.

    Arms are posed so that the skin rests on the table with a thin sleeve's thickness to spare; a loose cuff hangs
    through the glass there. On that side of the forearm the cloth comes down to "gap" metres from the skin and keeps
    the share "squash" of what it stood off beyond that, so its layers stay in order. The other sides stay loose.
    Opt-in, for a sleeve that stands far off the arm (the default leaves both out): "turn": [from, to], the dot with the
    side on the table over which the press comes in (default [0.55, 0.85], about 35 degrees); a wider turn spreads the step
    from pressed to loose round the arm. "even": the share of the press given to every side near the hem (from 70 % of
    the forearm on), so the hem ring narrows evenly instead of stepping in at one side and folding there into a corner.
    """
    gap, squash = float(how.get("gap", 0.0015)), float(how.get("squash", 0.12))
    lo, hi = (float(x) for x in how.get("turn", (0.55, 0.85)))
    even = float(how.get("even", 0.0))
    skin = basemesh.data
    points = [basemesh.matrix_world @ v.co for v in skin.vertices]
    tree = BVHTree.FromPolygons(points, [tuple(f.vertices) for f in skin.polygons if max(f.vertices) < 13380])
    back = obj.matrix_world.inverted()
    moved, most = 0, 0.0
    for side, flip in (("l", 1.0), ("r", -1.0)):
        elbow, wrist = (rig.matrix_world @ rig.data.bones[name + side].head_local for name in ("lowerarm_", "hand_"))
        axis = wrist - elbow
        # as the poses lay it down: on its outer back with cards in the hand, on its under side with the palm flat
        lees = [Vector((0.62 * flip, 0.67, -0.4)).normalized(), Vector((0.1 * flip, 0.6, -0.8)).normalized(), Vector((-0.3 * flip, 0.38, -0.88)).normalized()]
        for v in obj.data.vertices:
            p = obj.matrix_world @ v.co
            along = (p - elbow).dot(axis) / axis.length_squared
            out = p - elbow - along * axis
            if not -0.25 < along < 1.3 or out.length > 0.11 or out.length < 1e-5 or p.x * flip < 0.0:
                continue
            t = min(1.0, max(0.0, (max(out.normalized().dot(lee) for lee in lees) - lo) / (hi - lo))) * min(1.0, (along + 0.25) / 0.25)
            t = t * t * (3.0 - 2.0 * t)
            if even > 0.0:
                h = min(1.0, max(0.0, (along - 0.7) / 0.25))
                t = max(t, even * h * h * (3.0 - 2.0 * h))
            near = tree.find_nearest(p)[0]
            off = p - near if near else None
            if t <= 0.0 or off is None or off.length <= gap:
                continue
            to = off.length + (gap + (off.length - gap) * squash - off.length) * t
            v.co = back @ (near + off.normalized() * to)
            moved, most = moved + 1, max(most, off.length - to)
    obj.data.update()
    log("sleeves of", obj.name, "pressed to the arm on the side that lies on the table:", moved, "verts, most", round(most * 1000, 1), "mm")


# optional per-slot corrections where an asset's own fit is off (a cap that rides too high, a cuff that hangs through the table)
for slot, folder, obj in parts:
    if slot in SPEC.get("fit", {}):
        fit_part(obj, SPEC["fit"][slot])
        log("fit adjusted", slot, SPEC["fit"][slot])
        if SPEC["fit"][slot].get("sleeves"):
            press_sleeves(obj, SPEC["fit"][slot]["sleeves"] if isinstance(SPEC["fit"][slot]["sleeves"], dict) else {})

# ------------------------------------------------------------------ garments in parts: remove, cull, collapse, dye and surface per part
# A MakeHuman garment is often several things in one mesh. A part is a connected island; fitting never changes
# topology, so its vertex count names it (pipeline/assets/garment_parts.json, and pipeline/outfits/parts.json when
# the outfit line keeps one: {"<asset>": {"<part>": count | [counts]}}; what is not named is "rest").
GARMENT_PARTS = {}
for table in (os.path.join(ASSET_DIR, "garment_parts.json"), os.path.join(ASSET_DIR, "..", "outfits", "parts.json")):
    if os.path.isfile(table):
        with open(table, encoding="utf-8") as fh:
            GARMENT_PARTS.update({k: v for k, v in json.load(fh).items() if not k.startswith("_")})


def islands_of(obj):
    """Connected parts of a mesh as lists of vertex indices, largest first."""
    parent = list(range(len(obj.data.vertices)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for edge in obj.data.edges:
        a, b = find(edge.vertices[0]), find(edge.vertices[1])
        if a != b:
            parent[b] = a
    groups = {}
    for i in range(len(parent)):
        groups.setdefault(find(i), []).append(i)
    return sorted(groups.values(), key=len, reverse=True)


def named_parts(folder, obj):
    """{part name: vertex indices} of a garment, and its islands' sizes for the log."""
    by_count = {}
    for name, counts in GARMENT_PARTS.get(folder, {}).items():
        for size in counts if isinstance(counts, list) else [counts]:
            by_count[int(size)] = name
    found, sizes = {}, []
    for island in islands_of(obj):
        found.setdefault(by_count.get(len(island), "rest"), []).extend(island)
        sizes.append(len(island))
    return found, sizes


def delete_geometry(obj, vertices=None, faces=None):
    """Delete vertices by index, or the faces that faces(middle in world space) picks."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    if vertices is not None:
        bm.verts.ensure_lookup_table()
        doomed = [bm.verts[i] for i in vertices]
        bmesh.ops.delete(bm, geom=doomed, context="VERTS")
    else:
        world = obj.matrix_world
        doomed = [f for f in bm.faces if faces(world @ f.calc_center_median())]
        bmesh.ops.delete(bm, geom=doomed, context="FACES")
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    return len(doomed)


def cull_inside(inner, outer):
    """Delete the faces of one garment that lie inside another (a tee inside trousers, a tunic over them when seated)."""
    tree = BVHTree.FromObject(outer, bpy.context.evaluated_depsgraph_get())
    to_local = outer.matrix_world.inverted() @ inner.matrix_world
    turn = to_local.to_3x3()
    data = inner.data
    inside = np.zeros(len(data.vertices), dtype=bool)
    for v in data.vertices:
        inside[v.index] = tree.ray_cast(to_local @ v.co, (turn @ v.normal).normalized(), 0.05)[0] is not None
    pairs = np.empty(len(data.edges) * 2, dtype=np.int32)
    data.edges.foreach_get("vertices", pairs)
    pairs = pairs.reshape(-1, 2)
    rim = np.zeros(len(inside), dtype=bool)  # one ring stays under the outer garment's edge
    rim[pairs[~inside[pairs[:, 0]], 1]] = True
    rim[pairs[~inside[pairs[:, 1]], 0]] = True
    inside &= ~rim
    bm = bmesh.new()
    bm.from_mesh(data)
    doomed = [f for f in bm.faces if all(inside[v.index] for v in f.verts)]
    bmesh.ops.delete(bm, geom=doomed, context="FACES")
    bm.to_mesh(data)
    bm.free()
    data.update()
    return len(doomed)


def srgb_linear(colour):
    out = []
    for i in (1, 3, 5):
        c = int(colour[i : i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return out


CUT_SLOTS = set()  # garments that lost parts: what they declared hidden is looked at again (see hide_bits)
SURFACES = dict(SPEC.get("surfaces", {}))
for slot, folder, obj in parts:
    if slot in BODY_PART_KINDS or slot == "hair":
        continue
    dye = SPEC.get("dyes", {}).get(slot)
    dye_parts = dye.get("parts") if isinstance(dye, dict) else None
    surface = SURFACES.get(slot)
    surface_parts = surface.get("parts") if isinstance(surface, dict) else None
    removal = SPEC.get("remove", {}).get(slot)
    share = SPEC.get("decimate", {}).get(slot)
    if not (OUTFIT or dye_parts or surface_parts or removal or share):
        continue
    found, sizes = named_parts(folder, obj)
    tally = {}
    for size in sizes:
        tally[size] = tally.get(size, 0) + 1
    log("parts of", slot, folder, ":", ", ".join(f"{name} {len(ids)}" for name, ids in found.items()), "| islands:", ", ".join(f"{size}" + (f" x{n}" if n > 1 else "") for size, n in tally.items()))
    if removal:
        doomed, boxes = set(), []
        for item in removal if isinstance(removal, list) else [removal]:
            if isinstance(item, dict):
                boxes.append(item["box"])
            elif isinstance(item, int):
                for island in islands_of(obj):
                    if len(island) == item:
                        doomed.update(island)
            elif item in found:
                doomed.update(found[item])
            else:
                log("NO SUCH PART", item, "in", folder, "(named:", sorted(found), ")")
        if doomed:
            delete_geometry(obj, vertices=sorted(doomed))
        for lo, hi in boxes:
            gone = delete_geometry(obj, faces=lambda p: all(min(lo[k], hi[k]) <= p[k] <= max(lo[k], hi[k]) for k in range(3)))
            log("removed from", slot, ":", gone, "faces in the box", lo, hi)
        CUT_SLOTS.add(slot)
        log("removed from", slot, ":", len(doomed), "vertices;", len(obj.data.vertices), "left")
        found, _ = named_parts(folder, obj)
    # what belongs to which part is kept in vertex groups from here: collapsing changes the counts
    for name, ids in found.items():
        obj.vertex_groups.new(name="_part_" + name).add(ids, 1.0, "REPLACE")
    if share and 0.0 < float(share) < 1.0:
        before = len(obj.data.polygons)
        activate(obj)
        modifier = obj.modifiers.new("Collapse", "DECIMATE")
        modifier.ratio = float(share)
        bpy.ops.object.modifier_move_to_index(modifier=modifier.name, index=0)
        bpy.ops.object.modifier_apply(modifier=modifier.name)
        log("collapsed", slot, folder, ":", before, "->", len(obj.data.polygons), "faces")
    part_of = {}
    groups = {g.index: g.name[6:] for g in obj.vertex_groups if g.name.startswith("_part_")}
    for v in obj.data.vertices:
        best = max((g for g in v.groups if g.group in groups), key=lambda g: g.weight, default=None)
        part_of[v.index] = groups[best.group] if best else "rest"
    for name in [g.name for g in obj.vertex_groups if g.name.startswith("_part_")]:
        obj.vertex_groups.remove(obj.vertex_groups[name])
    if dye_parts:
        # one colour per part as a vertex attribute: the web build makes it the vertex colour over a flat white material
        # flat: a part without a colour is white. Not flat (the texture stays, the web build recolours it inside each
        # dyed part): a part without a colour is marked -1 and keeps the texture as it is.
        whole = srgb_linear(dye["color"]) if dye.get("color") else ([1.0, 1.0, 1.0] if dye.get("flat") else [-1.0, -1.0, -1.0])
        colours = {name: srgb_linear(value) for name, value in dye_parts.items()}
        values = np.array([colours.get(part_of[i], colours.get("rest", whole)) for i in range(len(obj.data.vertices))], dtype=np.float32)
        obj.data.attributes.new("_DYE", "FLOAT_VECTOR", "POINT").data.foreach_set("vector", values.ravel())
        log("dyed", slot, "by part:", dict(dye_parts))
    if surface_parts:
        # a class of its own for some parts: those faces get a copy of the material, named <material>@<class>
        first = obj.data.materials[0]
        default = surface.get("class", "cloth")
        made = {}
        for poly in obj.data.polygons:
            wanted = surface_parts.get(part_of[poly.vertices[0]], surface_parts.get("rest", default))
            wanted = wanted if isinstance(wanted, str) else wanted.get("class", default)
            if wanted == default:
                continue
            if wanted not in made:
                copy = first.copy()
                copy.name = f"{first.name}@{wanted}"
                obj.data.materials.append(copy)
                made[wanted] = len(obj.data.materials) - 1
            poly.material_index = made[wanted]
        log("surfaces of", slot, ":", default, "and", sorted(made))
for inner_slot, outer_slot in SPEC.get("cull_inside", []):
    inner_obj = next((o for slot, _, o in parts if slot == inner_slot), None)
    outer_obj = next((o for slot, _, o in parts if slot == outer_slot), None)
    if inner_obj and outer_obj:
        log("culled", cull_inside(inner_obj, outer_obj), "faces of", inner_slot, "inside", outer_slot)
        CUT_SLOTS.add(inner_slot)

# ------------------------------------------------------------------ the face, stylised
def layout_points(lo, hi, side):
    """World positions of the skin vertices inside a box of the skin layout (1024 texels, y down; see optimize_glb.mjs)."""
    skin = basemesh.data
    uvs = skin.uv_layers.active.data
    world = basemesh.matrix_world
    found = {}
    for loop in skin.loops:
        uv = uvs[loop.index].uv
        if loop.vertex_index not in found and lo < uv.x * 1024.0 < hi and abs((1.0 - uv.y) * 1024.0 - 529.5) < side:
            found[loop.vertex_index] = world @ skin.vertices[loop.vertex_index].co
    return list(found.values())


def layout_spot(u, side, reach):
    """The middle of the skin within `reach` texels of one place of the layout (`side` texels off the face's middle), world space; None if no vertex is there."""
    skin = basemesh.data
    uvs = skin.uv_layers.active.data
    world = basemesh.matrix_world
    found = {}
    for loop in skin.loops:
        uv = uvs[loop.index].uv
        if loop.vertex_index not in found and (uv.x * 1024.0 - u) ** 2 + ((1.0 - uv.y) * 1024.0 - 529.5 - side) ** 2 < reach * reach:
            found[loop.vertex_index] = world @ skin.vertices[loop.vertex_index].co
    return sum(found.values(), Vector()) / len(found) if found else None


def ease(a, b, x):
    """Smooth step from 0 at a to 1 at b, for arrays; a may be the larger."""
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def face_warp(how):
    """A warp of space round the head: the proportions the stock targets cannot reach.

    The stock eye target ends at eyes a little larger than life; a stylised face wants them
    clearly larger, on a face that narrows to the chin. All of it is done here as one smooth map
    of space, world to world, so that whatever is put through it keeps touching what it touched:
    lids still close on the eyeball, lips still meet, lashes stay on their lids. The body, every
    shape key and every part go through the same map.

    "features":  the features (eyes, nose, mouth, brows) made larger on the same head, about a
                 point behind the nose: 1.15 sets them 15% further apart and wider, half as
                 much in depth and "features_tall" (default 0.3) as much in height, so that the
                 face does not grow long. All of it within 5 cm of that point, none of it past
                 10 cm, so ears, hairline and the back of the head stay. A stock head has small
                 features on a large face; this is the main step towards a stylised one.
    "eyes":      the eye openings and the eyeballs, scaled about each eye's centre. Inside 1.15
                 eyeball radii the scaling is rigid (the ball stays a ball and turns on its
                 bone, the lids stay on it), and it fades out over 3.6 radii: a larger eye
                 takes its room from the brow, cheek and temple round it, and taken over a
                 short distance that room shows as a rim round the eye, like goggles.
    "eye_back":  how much of the eyes' growth towards the viewer is taken back (1: the cornea
                 stays where it was), so that larger eyes do not bulge. Default 0.5.
    "eye_apart": how much of the growth towards the nose is taken back by moving the eyes
                 apart. Default 0.3.
    "eye_tilt":  degrees; the lids turn about the eye's own forward axis, outer corner up.
                 The lids slide over the ball, which itself does not turn.
    "mouth":     width of the mouth (0.88: 12% narrower); lips, teeth and the skin round them.
    "mouth_back": metres; the mouth and what is round it set back into the face (a stock
                 mouth stands forward of nose and chin, which reads as a pout in profile).
                 Keep it to a few millimetres: skin that leans back under the nose falls
                 into shade under a lamp from above.
    "taper":     how much narrower the face is at the chin; grows from nothing at the eye line
                 to all of it at the chin, slowly at first (the eyeballs are left out of it),
                 holds down the neck and is gone at the neck's base. "taper_power" (1.8) says how late
                 it comes: lower, and the cheeks beside nose and mouth come in as well.
    "neck":      how much thinner the neck is from front to back (the taper narrows it sideways).
    "teeth":     false leaves the teeth where the stock fit put them; otherwise they follow the
                 lips, so that as much tooth shows in a smile as on a face with stock lips.
    "head":      size of the whole head about its joint (1.04: 4% larger).
    "width":     width of the head's outline (0.88: the sides of the head, 8 cm out, come in by
                 12%), neck included. Only what lies outside the eyes moves: nothing between
                 the outer corners does, and from there the sides come in more and more. Eyes,
                 nose and mouth keep their size and spacing on a narrower face. (Narrowing the
                 whole head and moving each eye as a piece was tried: the eyes crowd the bridge
                 of the nose and the temples hollow, a mask.)
    "lower":     how much shorter the face is below the eyes (0.12: 12%): everything from just
                 under the lower lids to the chin moves up in proportion, the jaw and the top of
                 the neck come up with the chin, and the neck takes up the difference. A stock
                 face is long below the eyes; a young, soft one has its eyes at half height.
    "forehead":  how much lower the top of the head is above the brows (0.08: 8%): less
                 forehead, and the hairline comes down with it.
    "cheeks":    metres; a soft pad under each eye, forward of the cheek (0.003). The eyeballs
                 and lids stay.
    "lips":      see lip_form: not part of the warp (it follows the skin, not space).
    "relief":    see relief_form: bridge, sides of the nose, sockets, brow bone.
    "corners":   see mouth_corners: how high the corners of the mouth stand.
    "eye_corners": see eye_corners: the inner corners of the eyes drawn out to a point.
    "settle_gaze": false leaves the eyeballs as they are; otherwise they are turned until the iris sits in the opening (settle_gaze).
    """
    eye = [eyes_obj.matrix_world @ v.co for v in eyes_obj.data.vertices]
    centres = []
    radius = 0.0
    for sign in (1.0, -1.0):
        pts = [p for p in eye if p.x * sign > 0.0]
        lo = Vector([min(p[k] for p in pts) for k in range(3)])
        hi = Vector([max(p[k] for p in pts) for k in range(3)])
        centres.append((np.array((lo + hi) / 2), sign))
        radius = max(radius, max(hi - lo) / 2)
    chin = layout_points(958.0, 970.0, 6.0)
    chin_z = sum(p.z for p in chin) / len(chin)
    lips = layout_points(926.0, 938.0, 8.0)
    mouth_at = np.array([0.0, sum(p.y for p in lips) / len(lips), sum(p.z for p in lips) / len(lips)])
    base = rig.matrix_world @ rig.data.bones["neck_01"].head_local
    pivot = np.array(rig.matrix_world @ rig.data.bones["head"].head_local)
    base_z, neck_y = base.z, base.y
    grow = float(how.get("eyes", 1.0))
    back = float(how.get("eye_back", 0.5)) * (grow - 1.0) * radius
    apart = float(how.get("eye_apart", 0.3)) * (grow - 1.0) * radius
    tilt = math.radians(float(how.get("eye_tilt", 0.0)))
    mouth = float(how.get("mouth", 1.0))
    taper = float(how.get("taper", 0.0))
    taper_power = float(how.get("taper_power", 1.8))
    neck = float(how.get("neck", 0.0))
    head = float(how.get("head", 1.0))
    features = float(how.get("features", 1.0))
    tall = float(how.get("features_tall", 0.3))
    mouth_back = float(how.get("mouth_back", 0.0))
    width = float(how.get("width", 1.0))
    lower = float(how.get("lower", 0.0))
    forehead = float(how.get("forehead", 0.0))
    cheeks = float(how.get("cheeks", 0.0))
    eye_z = (centres[0][0][2] + centres[1][0][2]) / 2
    under_eyes = eye_z - 1.3 * radius  # just under the lower lids: from here down the face is shortened
    brow_z = eye_z + 1.7 * radius
    pad = layout_spot(891.0, 50.0, 7.0)  # the fullest of the cheek, under the eye
    pads = [np.array([sign * abs(pad.x), pad.y, pad.z]) for sign in (1.0, -1.0)] if pad is not None else []
    middle = np.array([0.0, centres[0][0][1], (eye_z + mouth_at[2]) / 2])

    def enlarged(at):
        """How far the features' enlargement moves a place."""
        d = at - middle
        return d * np.array([1.0, 0.5, tall]) * ((features - 1.0) * ease(0.10, 0.05, np.linalg.norm(d, axis=1)))[:, None]


    def warp(points, ball=False):
        """ball: the points are the eyeballs', which do not turn with the lids."""
        start = points.astype(np.float64)
        p = start.copy()
        # each eye moves as one piece: a ball must stay a ball. "rest" is how much of a place is not an eye's.
        near = [ease(3.6 * radius, 1.15 * radius, np.linalg.norm(start - centre, axis=1)) for centre, _ in centres]
        rest = np.maximum(0.0, 1.0 - near[0] - near[1])
        if features != 1.0:
            shift = rest[:, None] * enlarged(start)
            for share, (centre, _) in zip(near, centres):
                shift += share[:, None] * enlarged(centre[None, :])
            p += shift / (near[0] + near[1] + rest)[:, None]
        for (centre, sign), w in zip(centres, near):
            d = start - centre
            q = d.copy()
            if tilt and not ball:
                turn = sign * tilt * w
                q[:, 0] = d[:, 0] * np.cos(turn) - d[:, 2] * np.sin(turn)
                q[:, 2] = d[:, 0] * np.sin(turn) + d[:, 2] * np.cos(turn)
            q *= (1.0 + (grow - 1.0) * w)[:, None]
            p += q - d
            p[:, 1] += back * w
            p[:, 0] += sign * apart * w
        below = ease(base_z - 0.01, base_z + 0.03, start[:, 2])
        if width != 1.0 and not ball:
            inside = abs(centres[0][0][0]) + 0.9 * radius  # about the outer corners of the eyes
            out = np.clip(np.abs(start[:, 0]) - inside, 0.0, None)
            come = out * out / (out + 0.01)
            edge = 0.08 - inside
            come *= 0.08 / (edge * edge / (edge + 0.01))  # 8 cm out, the sides come in by the share asked
            free = 1.0 - sum(ease(1.7 * radius, 1.2 * radius, np.linalg.norm(start - centre, axis=1)) for centre, _ in centres)
            p[:, 0] -= np.sign(start[:, 0]) * (1.0 - width) * come * below * np.clip(free, 0.0, 1.0)
        if mouth != 1.0:
            p[:, 0] *= 1.0 - (1.0 - mouth) * ease(0.052, 0.02, np.linalg.norm(start - mouth_at, axis=1))
        if mouth_back:
            # wide across the face and shallow in height: the cheeks go back with the mouth and no fold
            # is left beside it, while the nose above and the chin below keep their place
            reach = np.linalg.norm((start - mouth_at) / np.array([0.08, 0.06, 0.036]), axis=1)
            p[:, 1] += mouth_back * ease(1.0, 0.3, reach)
        if cheeks and not ball:
            for at in pads:
                d = (start - at) / np.array([0.02, 0.04, 0.019])
                p[:, 1] -= cheeks * np.exp(-(d * d).sum(axis=1)) * rest
        if lower:
            # one map of height for everything, eyeballs' undersides included (they lie above its start)
            z = start[:, 2]
            rise = lower * np.where(z > chin_z, np.clip(under_eyes - z, 0.0, None), (under_eyes - chin_z) * ease(base_z + 0.005, chin_z, z))
            p[:, 2] += rise
        if forehead:
            p[:, 2] -= forehead * np.clip(start[:, 2] - brow_z, 0.0, None)
        if taper and not ball:
            # starts flat at the eye line: at the lids it moves a tenth of a millimetre, and the balls not at all
            # little of it at the cheeks, most of it at the jaw: the cheeks stay round and the outline
            # curves in to the chin; a taper that grows evenly makes the face a kite
            down = np.clip((eye_z - start[:, 2]) / (eye_z - chin_z), 0.0, 1.0)
            p[:, 0] *= 1.0 - taper * down**taper_power * below
        if neck:
            under = ease(chin_z - 0.004, chin_z - 0.03, start[:, 2]) * below
            p[:, 1] = neck_y + (p[:, 1] - neck_y) * (1.0 - neck * under)
        if head != 1.0:
            p = pivot + (p - pivot) * (1.0 + (head - 1.0) * ease(base_z + 0.005, chin_z, start[:, 2]))[:, None]
        return p

    log("face warp:", how, "; eyeball radius", round(radius * 1000, 1), "mm ->", round(radius * grow * head * 1000, 1), "; chin at", round(chin_z, 3), "neck base", round(base_z, 3))
    return warp


def through_warp(obj, warp, rigid=False, ball=False):
    """Put an object, and every shape key it has, through a warp of world space.

    rigid: the object keeps its shape and is only scaled and moved to where the warp takes it
    (glasses: frames must not bend).
    """
    world = np.array(obj.matrix_world)
    inverse = np.array(obj.matrix_world.inverted())
    count = len(obj.data.vertices)

    def moved(local):
        at = local @ world[:3, :3].T + world[:3, 3]
        to = warp(at, ball)
        if rigid:
            a = at - at.mean(axis=0)
            b = to - to.mean(axis=0)
            to = to.mean(axis=0) + a * (float((a * b).sum()) / float((a * a).sum()))
        return (to @ inverse[:3, :3].T + inverse[:3, 3]).astype(np.float32)

    blocks = obj.data.shape_keys.key_blocks if obj.data.shape_keys else []
    for block in blocks:
        co = np.empty(count * 3, dtype=np.float32)
        block.data.foreach_get("co", co)
        block.data.foreach_set("co", moved(co.reshape(count, 3)).ravel())
    co = np.empty(count * 3, dtype=np.float32)
    obj.data.vertices.foreach_get("co", co)
    obj.data.vertices.foreach_set("co", moved(co.reshape(count, 3)).ravel())
    obj.data.update()


if SPEC.get("face") and eyes_obj:
    warp = face_warp(SPEC["face"])
    head_before = layout_points(700.0, 1010.0, 200.0)
    through_warp(basemesh, warp)
    for slot, _, obj in parts:
        through_warp(obj, warp, rigid=slot in ("eyewear", "headwear"), ball=obj is eyes_obj)
    head_after = layout_points(700.0, 1010.0, 200.0)
    size = lambda pts, k: max(p[k] for p in pts) - min(p[k] for p in pts)

    def eye_share(pts):
        """Where the eye line lies between the chin and the top of the skull: the share of the head's height that is below the eyes."""
        eye_line = sum((eyes_obj.matrix_world @ v.co).z for v in eyes_obj.data.vertices) / len(eyes_obj.data.vertices)
        chin_low = min(p.z for p in layout_points(940.0, 1000.0, 12.0))
        return round((eye_line - chin_low) / (max(p.z for p in pts) - chin_low), 3)

    share_after = eye_share(head_after)
    log("face warp: head", round(size(head_before, 0), 4), "x", round(size(head_before, 2), 4), "->", round(size(head_after, 0), 4), "x", round(size(head_after, 2), 4), "m (width x height); below the eye line:", share_after, "of the height from chin to crown")


def part_points(obj, key=None):
    """World positions of an object's vertices, or of one of its shape keys."""
    count = len(obj.data.vertices)
    co = np.empty(count * 3, dtype=np.float32)
    (obj.data.shape_keys.key_blocks[key].data if key else obj.data.vertices).foreach_get("co", co)
    world = np.array(obj.matrix_world)
    return co.reshape(count, 3) @ world[:3, :3].T + world[:3, 3]


def teeth_to_lips():
    """Where the front teeth stand against the line the lips meet on: (upper incisors' edge, lower incisors' top), metres above it.

    Lip targets move the lips and leave the teeth where they were: under a taller upper lip the
    upper teeth never show, and a smile opens on a dark gap. The line is the mean height of the
    skin round the slit of the mouth, which lies a little above the visible line: the numbers
    compare one face with another, they are not millimetres of tooth on show.
    """
    teeth = next((obj for slot, _, obj in parts if slot == "teeth"), None)
    keys = teeth.data.shape_keys.key_blocks if teeth and teeth.data.shape_keys else None
    if not keys or "jawOpen" not in keys:
        return None
    line = layout_points(929.0, 934.5, 5.0)
    if not line:
        return None
    lip_z = sum(p.z for p in line) / len(line)
    at = part_points(teeth)
    lower = np.linalg.norm(part_points(teeth, "jawOpen") - at, axis=1) > 0.0005  # the lower arch goes with the jaw
    edges = []
    for arch, pick in ((~lower, np.min), (lower, np.max)):
        mine = at[arch & (np.abs(at[:, 0]) < 0.008)]
        if not len(mine):
            return None
        front = mine[mine[:, 1] < mine[:, 1].min() + 0.005]
        edges.append(float(pick(front[:, 2])) - lip_z)
    return teeth, edges


LIP_FORM = {"lower": 0.0022, "upper": 0.0013, "bow": 0.0007, "border": 0.0004, "under": 0.0011, "corners": 0.0006}


def lip_form(how):
    """Lips with a form of their own, pushed out of the skin along its normals.

    The stock lip targets make lips taller or shorter; none makes them full. Here the lips'
    place is read from the skin layout (the lips of pipeline/assets/face_masks.png, as the skin
    paint reads it) and each vertex is moved along its normal:

      lower    the lower lip's body, fullest a little off the middle on either side
      upper    the upper lip's body, with a tubercle in the middle
      bow      the cupid's bow: the two ridges of the philtrum raised, the groove between them
               and the notch in the middle of the lip's upper edge sunk
      border   a fine roll along the lips' outline, so that the lip ends in an edge
      under    the hollow between lower lip and chin
      corners  the corners of the mouth tucked in

    All in metres; `how` is a number (a share of LIP_FORM) or a dict of these (missing keys
    take LIP_FORM's, "full" scales them all). Nothing moves on the line where the lips meet,
    so they still close; the same offsets go onto the basis and every shape key, so every
    expression keeps its own movement on top of the new form.
    """
    amount = dict(LIP_FORM)
    full = 1.0
    if isinstance(how, dict):
        full = float(how.get("full", 1.0))
        amount.update({k: float(v) for k, v in how.items() if k in LIP_FORM})
    else:
        full = float(how)
    skin = basemesh.data
    count = len(skin.vertices)
    loops = np.empty(len(skin.loops), dtype=np.int32)
    skin.loops.foreach_get("vertex_index", loops)
    flat = np.empty(len(skin.loops) * 2, dtype=np.float32)
    skin.uv_layers.active.data.foreach_get("uv", flat)
    uv = np.zeros((count, 2), dtype=np.float64)
    uv[loops] = flat.reshape(-1, 2)
    u = uv[:, 0] * 1024.0
    signed = (1.0 - uv[:, 1]) * 1024.0 - 529.5
    near = (u > 900.0) & (u < 964.0) & (np.abs(signed) < 34.0)
    if not near.any():
        log("lips: not found in the layout")
        return
    image = bpy.data.images.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "face_masks.png"))
    w, h = image.size
    px = np.empty(w * h * 4, dtype=np.float32)
    image.pixels.foreach_get(px)
    bpy.data.images.remove(image)
    k = w / 1024.0
    x0, y0 = int(896 * k), int(490 * k)
    crop = px.reshape(h, w, 4)[::-1, :, 0][y0 : int(570 * k), x0 : int(968 * k)].astype(np.float64)
    crop = (crop > 0.5).astype(np.float64)
    for _ in range(3):  # a soft edge, about a texel and a half of the layout wide
        crop[1:-1, 1:-1] = (crop[1:-1, 1:-1] * 2 + crop[:-2, 1:-1] + crop[2:, 1:-1] + crop[1:-1, :-2] + crop[1:-1, 2:]) / 6.0

    def lips_at(tu, ty):
        fx = np.clip(tu * k - x0 - 0.5, 0.0, crop.shape[1] - 1.001)
        fy = np.clip(ty * k - y0 - 0.5, 0.0, crop.shape[0] - 1.001)
        ix, iy = fx.astype(int), fy.astype(int)
        tx, ty2 = fx - ix, fy - iy
        return (crop[iy, ix] * (1 - tx) + crop[iy, ix + 1] * tx) * (1 - ty2) + (crop[iy + 1, ix] * (1 - tx) + crop[iy + 1, ix + 1] * tx) * ty2

    m = np.where(near, lips_at(u, signed + 529.5), 0.0)
    higher = float(SPEC.get("look", {}).get("lip_upper", 0.0))  # the paint sets the upper lip's outline this much higher (texels)
    if higher:
        raised = u + higher * np.clip(1.0 - (signed / 17.5) ** 2, 0.0, 1.0)
        m = np.where(near & (u < 929.0), np.maximum(m, lips_at(raised, signed + 529.5)), m)
    # the mouth's own measures, from the mask: the line the lips meet on, the corners, the outline on the middle line
    line = 931.6
    half = 16.6  # the corners of the mouth, off the middle line (the layout's own; the mask has stray marks on that line)
    mid = crop[int(round(529.5 * k)) - y0]
    xs = np.arange(crop.shape[1])
    top = ((xs[mid > 0.5].min() + x0) / k if (mid > 0.5).any() else 919.4) - higher
    bottom = (xs[mid > 0.5].max() + x0) / k if (mid > 0.5).any() else 947.0
    sx = signed / half
    ax = np.abs(sx)
    up = np.clip((line - u) / (line - top), 0.0, 1.0)
    down = np.clip((u - line) / (bottom - line), 0.0, 1.0)
    bump = lambda t, power: np.sin(np.pi * np.clip(t, 0.0, 1.0)) ** power
    bell = lambda x, sigma: np.exp(-((x / sigma) ** 2))
    d = np.zeros(count, dtype=np.float64)
    d += amount["upper"] * m * bump(up, 0.8) * np.clip(1.0 - ax**2.2, 0.0, 1.0) * (1.0 + 0.35 * bell(sx, 0.2) + 0.15 * bell(ax - 0.55, 0.25))
    d += amount["lower"] * m * bump(down, 0.7) * np.clip(1.0 - ax**2.6, 0.0, 1.0) * (1.0 - 0.16 * bell(sx, 0.13) + 0.1 * bell(ax - 0.35, 0.2))
    d += amount["border"] * 4.0 * m * (1.0 - m) * np.clip(1.0 - ax**3, 0.0, 1.0)
    above = ease(top - 13.0, top - 1.0, u) * (u < line) * (1.0 - m)
    d += amount["bow"] * above * (bell(ax - 0.24, 0.1) - 1.1 * bell(sx, 0.12))
    d -= amount["bow"] * 0.6 * m * bell(sx, 0.12) * ease(0.55, 1.0, up)
    d -= amount["under"] * (1.0 - m) * bell(u - (bottom + 4.5), 3.5) * bell(sx, 0.8)
    d -= amount["corners"] * bell(ax - 1.08, 0.2) * bell(u - line, 4.5)
    d *= full * near
    normals = np.empty(count * 3, dtype=np.float32)
    skin.vertices.foreach_get("normal", normals)
    world = np.array(basemesh.matrix_world)
    out = normals.reshape(count, 3).astype(np.float64) @ world[:3, :3].T
    out /= np.maximum(np.linalg.norm(out, axis=1), 1e-9)[:, None]
    out = 0.75 * out + 0.25 * np.array([0.0, -1.0, 0.0])  # a little of it straight forward: lips are full towards the viewer
    out /= np.maximum(np.linalg.norm(out, axis=1), 1e-9)[:, None]
    offset = ((out * d[:, None]) @ np.array(basemesh.matrix_world.inverted())[:3, :3].T).astype(np.float32)
    for data in [block.data for block in (skin.shape_keys.key_blocks if skin.shape_keys else [])] + [skin.vertices]:
        co = np.empty(count * 3, dtype=np.float32)
        data.foreach_get("co", co)
        data.foreach_set("co", (co.reshape(count, 3) + offset).ravel())
    skin.update()
    log("lips: form", {name: round(value * full * 1000, 2) for name, value in amount.items()}, "mm; mouth", round(half * 2, 1), "texels wide, lips from", round(top, 1), "to", round(bottom, 1), "; moved", int((np.abs(d) > 0.0001).sum()), "vertices, most", round(float(np.abs(d).max()) * 1000, 2), "mm")


if SPEC.get("face") and SPEC["face"].get("lips"):
    lip_form(SPEC["face"]["lips"])


def skin_layout():
    """Where each vertex of the skin lies in the skin layout: (u, signed side), texels of the 1024 layout."""
    skin = basemesh.data
    count = len(skin.vertices)
    loops = np.empty(len(skin.loops), dtype=np.int32)
    skin.loops.foreach_get("vertex_index", loops)
    flat = np.empty(len(skin.loops) * 2, dtype=np.float32)
    skin.uv_layers.active.data.foreach_get("uv", flat)
    uv = np.zeros((count, 2), dtype=np.float64)
    uv[loops] = flat.reshape(-1, 2)
    return uv[:, 0] * 1024.0, (1.0 - uv[:, 1]) * 1024.0 - 529.5


def add_to_skin(offset):
    """Move the skin by one offset per vertex (object space), basis and every shape key alike: expressions keep their own movement."""
    skin = basemesh.data
    count = len(skin.vertices)
    for data in [block.data for block in (skin.shape_keys.key_blocks if skin.shape_keys else [])] + [skin.vertices]:
        co = np.empty(count * 3, dtype=np.float32)
        data.foreach_get("co", co)
        data.foreach_set("co", (co.reshape(count, 3) + offset.astype(np.float32)).ravel())
    skin.update()


def cheek_form(smooth, full, under=0.0):
    """One smooth, convex cheek from under the eye to the jaw.

    The stock face breaks into planes there: a groove under the lower lid, a fold from the wing
    of the nose past the corner of the mouth, a flat under the cheekbone. Under a lamp from
    above each of them is a line of shade, which ages a face. Here the skin of the cheek (by its
    place in the skin layout, so the same vertices on every character) is relaxed towards the
    mean of its neighbours, with nothing moving at the lids, the nose, the lips and the ear, and
    then filled out along its normals, high on the cheek, a little under the eye and outwards of the nose:

      smooth   0..1: how far the relaxing goes (1: forty rounds; the folds are gone)
      full     metres: the fullness put back on top (a relaxed surface is flatter than a cheek)
      under    metres: the hollow under the lower lid filled. A large eye pushes its lids out, and the
               skin just under the lower lid then leans back and down: under a lamp from above that is
               a dark ring under the eye, on any skin colour
    """
    skin = basemesh.data
    count = len(skin.vertices)
    u, signed = skin_layout()
    side = np.abs(signed)
    inner = 13.0 + 8.0 * ease(908.0, 922.0, u)  # beside the nose, then beside the mouth
    w = ease(862.0, 868.0, u) * ease(992.0, 966.0, u) * ease(inner, inner + 8.0, side) * ease(140.0, 108.0, side)
    active = w > 0.0
    if not active.any():
        log("cheeks: not found in the layout")
        return
    co = np.empty(count * 3, dtype=np.float32)
    skin.vertices.foreach_get("co", co)
    start = co.reshape(count, 3).astype(np.float64)
    p = start.copy()
    edges = np.empty(len(skin.edges) * 2, dtype=np.int32)
    skin.edges.foreach_get("vertices", edges)
    edges = edges.reshape(-1, 2)
    edges = edges[active[edges[:, 0]] | active[edges[:, 1]]]
    degree = np.zeros(count)
    np.add.at(degree, edges[:, 0], 1.0)
    np.add.at(degree, edges[:, 1], 1.0)
    rounds = int(round(40 * smooth))
    for step in range(rounds * 2):
        # in pairs, a step in and a slightly longer step out: the folds go and the cheek keeps its volume
        # (steps in alone flatten the cheek to a plane between its borders: a gaunt face)
        total = np.zeros((count, 3))
        np.add.at(total, edges[:, 0], p[edges[:, 1]])
        np.add.at(total, edges[:, 1], p[edges[:, 0]])
        mean = total[active] / degree[active][:, None]
        p[active] += ((0.5 if step % 2 == 0 else -0.53) * w[active])[:, None] * (mean - p[active])
    relaxed = float(np.linalg.norm(p - start, axis=1).max())
    if full or under:
        skin.vertices.foreach_set("co", p.astype(np.float32).ravel())
        skin.update()
        normals = np.empty(count * 3, dtype=np.float32)
        skin.vertices.foreach_get("normal", normals)
        pad = np.exp(-(((u - 888.0) / 12.0) ** 2) - (((side - 50.0) / 20.0) ** 2)) * w  # high and to the front: lower or further out it widens the jaw's outline
        fill = np.exp(-(((u - 873.0) / 6.5) ** 2) - (((side - 33.0) / 15.0) ** 2)) * w
        towards = np.array(basemesh.matrix_world.inverted().to_3x3() @ Vector((0.0, -1.0, 0.0)))  # the fill goes straight forward: along the normal it would go down
        p += (normals.reshape(count, 3).astype(np.float64) * (full * pad)[:, None] + towards[None, :] / np.linalg.norm(towards) * (under * fill)[:, None]) / abs(basemesh.matrix_world.to_scale().x)
        skin.vertices.foreach_set("co", start.astype(np.float32).ravel())
    add_to_skin(p - start)
    log("cheeks:", int(active.sum()), "vertices relaxed over", rounds, "rounds, most", round(relaxed * abs(basemesh.matrix_world.to_scale().x) * 1000, 2), "mm; fullness", round(full * 1000, 2), "mm; under the eye", round(under * 1000, 2), "mm")


if SPEC.get("face") and (SPEC["face"].get("cheek_smooth") or SPEC["face"].get("cheek_full") or SPEC["face"].get("under_eye")):
    cheek_form(float(SPEC["face"].get("cheek_smooth", 0.0)), float(SPEC["face"].get("cheek_full", 0.0)), float(SPEC["face"].get("under_eye", 0.0)))

RELIEF = {"bridge": 0.0015, "straight": 0.5, "sides": 0.002, "inner": 0.0012, "socket": 0.0015, "brow": 0.001}


def relief_form(how):
    """The middle of the face given depth: brow into socket, socket into nose, and a bridge between the eyes.

    A stock head is a smooth mask there: the bridge stands a few millimetres before the eyes and slopes
    away without an edge, so from the front the nose begins only at its tip and the eyes sit on a plain.
    By place in the skin layout (the same vertices on every character), in metres:

      bridge   forward: the ridge from between the brows to above the tip, some 8 mm wide, so that the
               line from forehead to tip runs straight and the nose has a top plane with two edges
      straight 0..1, not metres: how much of the dip between the root of the nose and its tip is filled, on
               top of `bridge` (0.5: a soft inward curve, 1: a straight line)
      sides    back: the plane beside that ridge, from the ridge's edge to the inner corner of the eye
      inner    back: the inner corner of the eye itself, lids and all (less than `sides`, or the ball shows)
      socket   back: the hollow between brow and upper lid, deepest at its inner end, where it runs
               into the side of the nose
      brow     forward: the bone the brow lies on, from beside the middle to past the pupil
    """
    amount = dict(RELIEF)
    if isinstance(how, dict):
        amount.update({k: float(v) for k, v in how.items() if k in RELIEF})
    else:
        amount = {k: v * float(how) for k, v in RELIEF.items()}  # a number: a share of RELIEF
    u, signed = skin_layout()
    side = np.abs(signed)
    bell = lambda x, sigma: np.exp(-((x / sigma) ** 2))
    near = (u > 815.0) & (u < 905.0) & (side < 80.0)
    ridge = ease(11.5, 4.5, side)
    forward = amount["bridge"] * ease(834.0, 849.0, u) * ease(889.0, 874.0, u) * ridge
    # the dip: how far the middle line lies behind the straight line from the root of the nose to its tip
    at = part_points(basemesh)
    middle = np.where((side < 1.2) & (u > 846.0) & (u < 893.0))[0]
    middle = middle[np.argsort(u[middle])]
    root, tip = at[middle[np.argmin(np.abs(u[middle] - 850.0))]], at[middle[np.argmin(at[middle, 1])]]
    line = root[1] + (tip[1] - root[1]) * np.clip((root[2] - at[middle, 2]) / (root[2] - tip[2]), 0.0, 1.0)
    dip = np.maximum(at[middle, 1] - line, 0.0)
    forward += amount["straight"] * np.interp(u, u[middle], dip) * ease(846.0, 856.0, u) * ease(891.0, 880.0, u) * ridge
    forward -= amount["sides"] * ease(843.0, 851.0, u) * ease(874.0, 862.0, u) * ease(8.0, 13.5, side) * ease(23.0, 17.0, side)
    forward -= amount["inner"] * ease(852.0, 857.0, u) * ease(870.0, 864.0, u) * ease(17.0, 21.0, side) * ease(31.0, 25.0, side)
    inner = 0.65 + 0.7 * ease(38.0, 20.0, side)
    forward -= amount["socket"] * ease(841.0, 847.0, u) * ease(855.0, 850.5, u) * ease(13.0, 20.0, side) * ease(56.0, 40.0, side) * inner
    forward += amount["brow"] * bell(u - 838.5, 5.5) * ease(4.0, 14.0, side) * ease(58.0, 40.0, side)
    forward *= near
    towards = np.array(basemesh.matrix_world.inverted().to_3x3() @ Vector((0.0, -1.0, 0.0)))
    add_to_skin(forward[:, None] * towards[None, :])
    # what the pushes leave between nose and eye (and the stock corner's own creases) relaxed to one soft hollow, clear of the lids
    soft = ease(840.0, 847.0, u) * ease(872.0, 865.0, u) * ease(7.0, 12.0, side) * ease(23.5, 20.0, side)
    active = soft > 0.0
    skin = basemesh.data
    count = len(skin.vertices)
    edges = np.empty(len(skin.edges) * 2, dtype=np.int32)
    skin.edges.foreach_get("vertices", edges)
    edges = edges.reshape(-1, 2)
    edges = edges[active[edges[:, 0]] | active[edges[:, 1]]]
    degree = np.zeros(count)
    np.add.at(degree, edges[:, 0], 1.0)
    np.add.at(degree, edges[:, 1], 1.0)
    co = np.empty(count * 3, dtype=np.float32)
    skin.vertices.foreach_get("co", co)
    start = co.reshape(count, 3).astype(np.float64)
    p = start.copy()
    for step in range(16):
        total = np.zeros((count, 3))
        np.add.at(total, edges[:, 0], p[edges[:, 1]])
        np.add.at(total, edges[:, 1], p[edges[:, 0]])
        p[active] += ((0.5 if step % 2 == 0 else -0.4) * soft[active])[:, None] * (total[active] / degree[active][:, None] - p[active])
    add_to_skin(p - start)
    log("relief:", {name: round(value * 1000, 2) for name, value in amount.items() if name != "straight"}, "mm, dip", round(float(dip.max()) * 1000, 1), "mm filled by", amount["straight"], "; moved", int((np.abs(forward) > 0.0001).sum()), "vertices")


def eye_corners(amount):
    """The inner corners of the eyes drawn out to a point, `amount` metres towards the nose and a third of it down.

    A large eye keeps the stock corner, a short upright edge: from the front the eye ends as if cut off, with the
    lash line running down that edge like a hook. The skin round the corner goes along (it dies out within a
    centimetre, faster upwards), so nothing folds.
    """
    u, signed = skin_layout()
    at = part_points(basemesh)
    out = np.zeros((len(at), 3))
    for sign in (1.0, -1.0):
        mine = (np.sign(at[:, 0]) == sign)
        corner = mine & (np.abs(u - 860.8) < 0.8) & (np.abs(np.abs(signed) - 27.0) < 0.8)
        if not corner.any():
            log("eye corners: not found in the layout")
            return
        c = at[corner].mean(axis=0)
        d = at - c
        across = d[:, 0] * sign  # positive: outwards, to the eye's side
        reach = np.where(across > 0.0, 0.006, 0.0075)
        w = np.exp(-((across / reach) ** 2) - (d[:, 2] / np.where(d[:, 2] > 0.0, 0.0038, 0.006)) ** 2 - (d[:, 1] / 0.012) ** 2) * mine * (np.abs(u - 860.0) < 14.0)
        out[:, 0] -= sign * amount * w
        out[:, 2] -= 0.33 * amount * w
    add_to_skin(out @ np.array(basemesh.matrix_world.inverted())[:3, :3].T)
    log("eye corners: drawn out by", round(amount * 1000, 2), "mm;", int((np.linalg.norm(out, axis=1) > 0.0001).sum()), "vertices")


def mouth_corners(how):
    """The corners of the mouth: how high they stand, and shut.

    The stock mouth's corners lie lower than its middle and end in a small open wedge, through which the dark
    of the mouth shows as a dot; the whole cast looked sullen. In metres:

      up      how far the corners rise, lips and the skin round them alike (dies out towards the middle of the
              lips and into the cheek). Where a face looks neutral is judged by eye, per character
      close   how far the lower lip's edge rises to meet the upper one near the corner
      tick    how far the last few millimetres rise, which on the stock mouth turn down like a tick
    """
    amount = {"up": 0.0018, "close": 0.0014, "tick": 0.0012}
    if isinstance(how, dict):
        amount.update({k: float(v) for k, v in how.items() if k in amount})
    else:
        amount["up"] = float(how)
    u, signed = skin_layout()
    side = np.abs(signed)
    bell = lambda x, sigma: np.exp(-((x / sigma) ** 2))
    near = (u > 895.0) & (u < 975.0) & (side < 60.0)
    rise = amount["up"] * ease(3.0, 17.0, side) * ease(44.0, 20.0, side) * bell(u - 931.0, 15.0)
    rise += amount["close"] * bell(side - 18.0, 2.6) * ease(931.0, 932.6, u) * ease(941.0, 934.0, u)
    rise += amount["tick"] * bell(side - 18.2, 2.8) * bell(u - 931.0, 4.5)
    rise *= near
    up = np.array(basemesh.matrix_world.inverted().to_3x3() @ Vector((0.0, 0.0, 1.0)))
    add_to_skin(rise[:, None] * up[None, :])
    log("mouth: corners up", round(amount["up"] * 1000, 2), "mm, closed by", round(amount["close"] * 1000, 2), "mm; moved", int((np.abs(rise) > 0.0001).sum()), "vertices")


if SPEC.get("face") and SPEC["face"].get("relief"):
    relief_form(SPEC["face"]["relief"])
if SPEC.get("face") and SPEC["face"].get("eye_corners"):
    eye_corners(float(SPEC["face"]["eye_corners"]))
if SPEC.get("face") and SPEC["face"].get("corners"):
    mouth_corners(SPEC["face"]["corners"])


def seat_eyewear(room=0.0006):
    """Glasses forward until nothing of them is inside the skin: the bridge of the nose may stand higher than the stock one."""
    from mathutils.bvhtree import BVHTree

    for slot, _, obj in parts:
        if slot != "eyewear":
            continue
        tree = BVHTree.FromObject(basemesh, bpy.context.evaluated_depsgraph_get())
        inverse = basemesh.matrix_world.inverted()
        towards = (inverse.to_3x3() @ Vector((0.0, -1.0, 0.0))).normalized()
        deep = 0.0
        front = min(p[1] for p in part_points(obj))
        for p in part_points(obj):
            if abs(p[0]) > 0.02 or p[1] > front + 0.03:  # what rests on the nose; the sides go past the temples
                continue
            # from the piece's own vertex straight forward: whatever skin lies before it, it is inside by that much
            start, far = Vector(p), 0.0
            hit = tree.ray_cast(inverse @ start, towards, 0.03)
            if hit[0] is not None:
                far = (basemesh.matrix_world @ hit[0] - start).length
            deep = max(deep, far)
        if deep > 0.0:
            through_warp(obj, lambda points, ball=False: points - np.array([0.0, deep + room, 0.0]))
            log("glasses: moved forward", round((deep + room) * 1000, 1), "mm, clear of the nose")


seat_eyewear()


def thicken(slot, how):
    """Thin pieces of a part made stouter along their normals: a wire of half a millimetre breaks into dots across a table.

    `how`: {"by": metres, "under": metres}: every connected piece whose own thickness (the middle of the distances
    straight through it) is below `under` (default 1 mm) grows by `by` all round.
    """
    from mathutils.bvhtree import BVHTree

    for name, _, obj in parts:
        if name != slot:
            continue
        data = obj.data
        tree = BVHTree.FromObject(obj, bpy.context.evaluated_depsgraph_get())
        scale = abs(obj.matrix_world.to_scale().x)
        grown = []
        for island in islands_of(obj):
            through = []
            for i in list(island)[:: max(1, len(island) // 60)]:
                normal = data.vertices[i].normal
                hit = tree.ray_cast(data.vertices[i].co - normal * 1e-5 / scale, -normal, 0.02 / scale)
                if hit[0] is not None:
                    through.append(hit[3] * scale)
            if through and float(np.median(through)) < float(how.get("under", 0.001)):
                grown.append((len(island), round(float(np.median(through)) * 1000, 2)))
                for i in island:
                    data.vertices[i].co += data.vertices[i].normal * (float(how["by"]) / scale)
        data.update()
        log("thickened", slot, ": pieces (vertices, mm before)", grown, "by", round(float(how["by"]) * 1000, 2), "mm all round")


for thin_slot, thin_how in SPEC.get("thicken", {}).items():
    thicken(thin_slot, thin_how)

# Where the stock fit puts the upper incisors' edge on a face with stock lips, by the measure above.
# Tried lower (teeth that show at rest when the lips part): a wide smile then bares the gums.
TEETH_OVER_LIP = 0.0021
seated = teeth_to_lips()
if seated:
    teeth_obj, (upper_edge, lower_top) = seated
    log("teeth: upper incisors' edge", round(upper_edge * 1000, 1), "mm and lower incisors' top", round(lower_top * 1000, 1), "mm above the line of the lips")
    if SPEC.get("face") and SPEC["face"].get("teeth", True):
        drop = np.array([0.0, 0.0, TEETH_OVER_LIP - upper_edge])
        if abs(drop[2]) > 0.0003:
            for slot, _, obj in parts:
                if slot in ("teeth", "tongue"):
                    through_warp(obj, lambda points, ball=False: points + drop)
            log("teeth: moved", round(drop[2] * 1000, 1), "mm to sit behind the lips (and the tongue with them)")


def eye_opening():
    """(width, height of what shows of one eyeball between the lids, seen from the front; width of the face at the cheekbones), metres.

    The measure the faces are compared by: on the reference faces the opening is about 0.22 of
    the face's width. Taken with the face as it stands (the keys' current values).
    """
    from mathutils.bvhtree import BVHTree

    face = layout_points(840.0, 930.0, 200.0)
    if not eyes_obj or not face:
        return None
    tree = BVHTree.FromObject(basemesh, bpy.context.evaluated_depsgraph_get())
    inverse = basemesh.matrix_world.inverted()
    towards = (inverse.to_3x3() @ Vector((0.0, -1.0, 0.0))).normalized()
    ball = [eyes_obj.matrix_world @ v.co for v in eyes_obj.data.vertices]
    ball = [p for p in ball if p.x > 0.0]
    front = min(p.y for p in ball)
    back = max(p.y for p in ball)
    shown = []
    for p in ball:
        if p.y > front + 0.5 * (back - front):
            continue
        hit = tree.ray_cast(inverse @ p + towards * 1e-4, towards, 5.0)
        if hit[0] is None:
            shown.append(p)
    if not shown:
        return None
    return max(p.x for p in shown) - min(p.x for p in shown), max(p.z for p in shown) - min(p.z for p in shown), 2.0 * max(abs(p.x) for p in face)


EYES_TURNED = 0.0


def settle_gaze(place=0.05):
    """Turn the eyeballs down a little in their sockets, so that the iris sits in the opening when the eyes look straight ahead.

    The stock lids sit low on the ball: the upper one covers a third of the iris and white shows under it, which
    looks half asleep and smug. A few degrees more than the bones say are not seen as a lowered gaze: people judge
    a gaze by where the iris lies between the lids. The bones are not touched. `place`: how far above the middle of
    the opening the iris is put, in shares of its height.
    """
    from mathutils.bvhtree import BVHTree

    global EYES_TURNED
    keys = basemesh.data.shape_keys.key_blocks if basemesh.data.shape_keys else {}
    rest = {name: value for name, value in SPEC.get("rest_face", {}).items() if name in keys}
    for name, value in rest.items():
        keys[name].value = value
    bpy.context.view_layer.update()
    tree = BVHTree.FromObject(basemesh, bpy.context.evaluated_depsgraph_get())
    for name in rest:
        keys[name].value = 0.0
    bpy.context.view_layer.update()
    inverse = basemesh.matrix_world.inverted()
    towards = (inverse.to_3x3() @ Vector((0.0, -1.0, 0.0))).normalized()
    at = part_points(eyes_obj)
    mine = at[at[:, 0] > 0.0]
    lo, hi = mine.min(axis=0), mine.max(axis=0)
    centre = (lo + hi) / 2
    radius = float((hi[2] - lo[2]) / 2)
    shown = []
    for x, y, z in mine:
        if abs(x - centre[0]) < 0.2 * radius and y < centre[1] - 0.3 * radius:
            if tree.ray_cast(inverse @ Vector((x, y, z)) + towards * 1e-4, towards, 5.0)[0] is None:
                shown.append(z - centre[2])
    if not shown:
        return
    bottom, top = min(shown), max(shown)
    target = (bottom + top) / 2 + place * (top - bottom)
    turn = math.asin(min(0.3, max(-0.05, -target / radius)))

    def turned(points, ball=False):
        out = points.copy()
        for sign in (1.0, -1.0):
            side = np.sign(points[:, 0]) == sign
            c = np.array([sign * centre[0], centre[1], centre[2]])
            d = points[side] - c
            # about the axis across the face: the front (-Y) goes down
            out[side, 1] = c[1] + d[:, 1] * math.cos(turn) - d[:, 2] * math.sin(turn)
            out[side, 2] = c[2] + d[:, 2] * math.cos(turn) + d[:, 1] * math.sin(turn)
        return out

    through_warp(eyes_obj, turned)
    EYES_TURNED = turn
    log("eyes: the opening over the pupil runs from", round(bottom * 1000, 1), "to", round(top * 1000, 1), "mm about the ball's middle; the balls turned down", round(math.degrees(turn), 1), "degrees")


def log_eye_opening(what):
    measure = eye_opening()
    if measure:
        log("eyes:", what, "the opening shows", round(measure[0] * 1000, 1), "x", round(measure[1] * 1000, 1), "mm on a face", round(measure[2] * 1000, 1), "mm wide:", round(measure[0] / measure[2], 3), "of its width")


log_eye_opening("wide open,")
if SPEC.get("face") and eyes_obj and SPEC["face"].get("settle_gaze", True):
    settle_gaze()

if CLAY:
    os.makedirs(CLAY, exist_ok=True)
    keys = basemesh.data.shape_keys.key_blocks
    for name, value in SPEC.get("rest_face", {}).items():
        if name in keys:
            keys[name].value = value
    bpy.context.view_layer.update()
    log_eye_opening("at rest,")
    # the head as numbers, for choosing where a shape sits: per vertex its place in the skin layout and in the world
    lay_u, lay_side = skin_layout()
    at = part_points(basemesh)
    chosen = [i for i in range(len(at)) if 780.0 < lay_u[i] < 1010.0 and abs(lay_side[i]) < 150.0]
    kept = set(chosen)
    with open(os.path.join(CLAY, "head.json"), "w", encoding="utf-8") as out:
        json.dump({
            "verts": {i: [round(float(x), 5) for x in (lay_u[i], lay_side[i], *at[i])] for i in chosen},
            "edges": [list(e.vertices) for e in basemesh.data.edges if e.vertices[0] in kept and e.vertices[1] in kept],
        }, out)
    for slot, _, obj in parts:
        obj.hide_render = slot != "eyes"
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
        except Exception:  # noqa: BLE001 - fall through to the next device type
            continue
    scene.cycles.samples = 48
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "Standard"
    world = bpy.data.worlds.new("ClayWorld")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.03, 0.03, 0.035, 1.0)
    scene.world = world
    clay = bpy.data.materials.new("Clay")
    clay.use_nodes = True
    bsdf = next(n for n in clay.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (0.5, 0.5, 0.5, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.6
    bpy.context.view_layer.material_override = clay
    eye_pts = [eyes_obj.matrix_world @ v.co for v in eyes_obj.data.vertices]
    eye_z = sum(p.z for p in eye_pts) / len(eye_pts)
    eye_y = sum(p.y for p in eye_pts) / len(eye_pts)
    centre = Vector((0.0, eye_y + 0.05, eye_z - 0.03))
    lamps = []

    def lamp(name, loc, energy, size):
        data = bpy.data.lights.new(name, "AREA")
        data.energy, data.size = energy, size
        obj = bpy.data.objects.new(name, data)
        obj.location = centre + Vector(loc)
        obj.rotation_euler = (centre - obj.location).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(obj)
        lamps.append(obj)
        return obj

    top = [lamp("Top", (0.15, -0.55, 0.75), 16, 0.35), lamp("TopFill", (-0.3, -1.2, 0.0), 2.5, 1.5)]
    soft = [lamp("Soft", (0.45, -1.2, 0.45), 26, 1.2), lamp("SoftFill", (-0.9, -0.9, 0.0), 3, 1.6)]
    cam_data = bpy.data.cameras.new("ClayCam")
    cam_data.lens = 150
    cam = bpy.data.objects.new("ClayCam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = 560, 680
    scene.render.image_settings.file_format = "PNG"
    pool = [lamp("Pool", (0.0, -0.22, 0.95), 14, 0.2), lamp("PoolFill", (0.0, -1.2, -0.1), 1.2, 1.5)]
    for n, (yaw, lights) in enumerate(((0, soft), (35, soft), (0, top), (35, top), (90, top), (0, pool))):
        for obj in lamps:
            obj.hide_render = obj not in lights
        a = math.radians(yaw)
        cam.location = centre + Vector((math.sin(a), -math.cos(a), 0.0)) * 1.0
        cam.rotation_euler = (centre - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(CLAY, f"clay_{n}.png")
        bpy.ops.render.render(write_still=True)
    log("clay rendered in", round(time.time() - t0, 1), "s:", CLAY)
    sys.stdout.flush()
    os._exit(0)


def face_marks():
    """Where the eyes and the natural hairline are, world space: (eye line z, eye y, hairline z)."""
    eye = [eyes_obj.matrix_world @ v.co for v in eyes_obj.data.vertices]
    eye_z = sum(p.z for p in eye) / len(eye)
    eye_y = sum(p.y for p in eye) / len(eye)
    # the top of the forehead in the skin layout (1024 texels, y down; see optimize_glb.mjs)
    skin = basemesh.data
    uvs = skin.uv_layers.active.data
    top = []
    for loop in skin.loops:
        uv = uvs[loop.index].uv
        if 800.0 < uv.x * 1024.0 < 816.0 and abs((1.0 - uv.y) * 1024.0 - 529.5) < 20.0:
            top.append((basemesh.matrix_world @ skin.vertices[loop.vertex_index].co).z)
    return eye_z, eye_y, sum(top) / len(top)


def shape_fringe(hair, how):
    """Hair in front of the face, restyled: a fringe combed up, or cut to a clean line.

    "lift": the fringe hangs no lower than this many metres above the eye line ("hairline": combed
        right off the forehead). What hung lower is drawn up towards that line, tips and all, so
        the soft ends of the locks stay; "keep" is how much of the drop below the line is left.
    "cut": everything in front of the face below this height above the eye line is cut away, along
        one plane. "slant" (degrees) lowers the cut to the character's left; "dip" lowers it towards
        the temples, in metres per metre of depth, so that from the front the fringe ends in an arc.
        "grow" lengthens the fringe first (1.5: half as long again, measured from the hairline), so
        that the cut runs through solid hair and not through the ragged ends of the locks.
    "width": half the width, in metres, of what counts as in front of the face (0.088: temple to temple).
    """
    eye_z, eye_y, hairline = face_marks()
    world = hair.matrix_world
    back = world.inverted()
    half = float(how.get("width", 0.088))  # half the width of what counts as in front of the face

    def in_front(p):
        # all of it in front of the eyes, none of it by the ears; sideburns stay
        t = min(1.0, max(0.0, (eye_y + 0.07 - p.y) / 0.03)) * min(1.0, max(0.0, (half - abs(p.x)) / 0.016))
        return t * t * (3.0 - 2.0 * t)

    if "lift" in how:
        line = hairline - 0.003 if how["lift"] == "hairline" else eye_z + float(how["lift"])
        keep = float(how.get("keep", 0.15))
        moved = 0
        for v in hair.data.vertices:
            p = world @ v.co
            w = in_front(p)
            if w <= 0.0 or p.z >= line:
                continue
            drop = line - p.z
            p.z += w * drop * (1.0 - keep)
            # drawn up, the locks would stand off the forehead like a visor: lay them back a little
            p.y += w * min(drop, 0.05) * float(how.get("back", 0.0))
            v.co = back @ p
            moved += 1
        hair.data.update()
        log("fringe lifted to", round(line - eye_z, 3), "m above the eyes (hairline at", round(hairline - eye_z, 3), "):", moved, "verts")
    if "cut" in how:
        grow = float(how.get("grow", 1.0))
        if grow != 1.0:
            for v in hair.data.vertices:
                p = world @ v.co
                w = in_front(p)
                if w > 0.0 and p.z < hairline:
                    p.z -= w * (hairline - p.z) * (grow - 1.0)
                    v.co = back @ p
            hair.data.update()
        line = eye_z + float(how["cut"])
        slant = math.tan(math.radians(float(how.get("slant", 0.0))))
        dip = float(how.get("dip", 0.0))
        front = eye_y - 0.02
        normal = Vector((slant, dip, 1.0)).normalized()  # below the plane goes: lower to the left (+x), lower to the back (+y)
        activate(hair, "EDIT")
        bm = bmesh.from_edit_mesh(hair.data)
        faces = [face for face in bm.faces if all(in_front(world @ v.co) > 0.5 for v in face.verts)]
        geom = list({v for face in faces for v in face.verts}) + list({e for face in faces for e in face.edges}) + faces
        before = len(bm.faces)
        bmesh.ops.bisect_plane(bm, geom=geom, dist=0.00001, plane_co=back @ Vector((0.0, front, line)), plane_no=(back.to_3x3().transposed().inverted() @ normal).normalized(), clear_inner=True)
        bmesh.update_edit_mesh(hair.data)
        bpy.ops.object.mode_set(mode="OBJECT")
        log("fringe cut at", round(line - eye_z, 3), "m above the eyes:", before, "->", len(hair.data.polygons), "faces")


def trim_hair(hair, amount):
    """Shorter hair: everything below the eye line is drawn up in proportion, the ends by `amount` metres."""
    eye_z = face_marks()[0]
    world = hair.matrix_world
    back = world.inverted()
    low = min((world @ v.co).z for v in hair.data.vertices)
    if eye_z - low <= amount:
        return
    k = 1.0 - amount / (eye_z - low)
    for v in hair.data.vertices:
        p = world @ v.co
        if p.z < eye_z:
            p.z = eye_z - (eye_z - p.z) * k
            v.co = back @ p
    hair.data.update()
    log("hair trimmed by", amount, "m: ends at", round(low + amount, 3))


def mirror_hair(hair):
    """The same cut, parted on the other side."""
    world = hair.matrix_world
    back = world.inverted()
    for v in hair.data.vertices:
        p = world @ v.co
        p.x = -p.x
        v.co = back @ p
    for group in hair.vertex_groups:  # what hung on the left shoulder hangs on the right
        if group.name.endswith("_l"):
            group.name = group.name[:-2] + "_mirrored"
    for group in hair.vertex_groups:
        if group.name.endswith("_r"):
            group.name = group.name[:-2] + "_l"
    for group in hair.vertex_groups:
        if group.name.endswith("_mirrored"):
            group.name = group.name[:-9] + "_r"
    activate(hair, "EDIT")
    bm = bmesh.from_edit_mesh(hair.data)
    bmesh.ops.reverse_faces(bm, faces=bm.faces[:])  # mirrored faces wind the other way
    bmesh.update_edit_mesh(hair.data)
    bpy.ops.object.mode_set(mode="OBJECT")
    log("hair mirrored")


for slot, folder, obj in parts:
    if slot == "hair" and eyes_obj:
        if SPEC.get("hair_mirror"):
            mirror_hair(obj)
        if SPEC.get("hair_fringe"):
            shape_fringe(obj, SPEC["hair_fringe"])
        if SPEC.get("hair_trim"):
            trim_hair(obj, float(SPEC["hair_trim"]))


def tuck(under, over):
    """Wear one garment under another: the waistband must not poke through the hem above it.

    The hem of the upper garment flares a little and what the lower one has above that hem is
    drawn in. Below the hem nothing moves, so no skin comes to light.
    """
    arms = {g.index for g in over.vertex_groups if g.name.split("_")[0] in ("upperarm", "lowerarm", "hand", "clavicle")}
    over_world = over.matrix_world
    over_back = over_world.inverted()
    torso = []
    for v in over.data.vertices:
        if sum(g.weight for g in v.groups if g.group in arms) < 0.1:
            torso.append((v, over_world @ v.co))
    hem = min(p.z for _, p in torso)
    rim = [p for _, p in torso if p.z < hem + 0.06]
    cx = sum(p.x for p in rim) / len(rim)
    cy = sum(p.y for p in rim) / len(rim)
    for v, p in torso:
        t = min(1.0, max(0.0, (p.z - hem) / 0.06))
        grow = 1.0 + 0.07 * (1.0 - t * t * (3.0 - 2.0 * t))
        if grow > 1.0:
            v.co = over_back @ Vector((cx + (p.x - cx) * grow, cy + (p.y - cy) * grow, p.z))
    over.data.update()
    world = under.matrix_world
    back = world.inverted()
    drawn = 0
    for v in under.data.vertices:
        p = world @ v.co
        t = min(1.0, max(0.0, (p.z - (hem + 0.01)) / 0.03))
        keep = 1.0 - 0.12 * t * t * (3.0 - 2.0 * t)
        if keep < 1.0:
            v.co = back @ Vector((cx + (p.x - cx) * keep, cy + (p.y - cy) * keep, p.z))
            drawn += 1
    under.data.update()
    log("tucked", drawn, "verts under the hem at", round(hem, 3))


def sleeves_to_forearm(obj):
    """Nothing of a sleeve follows the hand.

    The rig has no twist bones: a cuff that is partly bound to the hand is wrung into spikes
    when the wrist turns. Bound to the forearm alone it stays a tube, and the hand turns inside it.
    """
    moved = 0
    for side in ("l", "r"):
        of_hand = [g for g in obj.vertex_groups if g.name.endswith("_" + side) and g.name.split("_")[0] in ("hand", "thumb", "index", "middle", "ring", "pinky")]
        if not of_hand:
            continue
        forearm = obj.vertex_groups.get("lowerarm_" + side) or obj.vertex_groups.new(name="lowerarm_" + side)
        ids = {g.index for g in of_hand}
        for v in obj.data.vertices:
            total = sum(g.weight for g in v.groups if g.group in ids)
            if total > 0.0:
                forearm.add([v.index], total, "ADD")
                moved += 1
        for name in [g.name for g in of_hand]:
            obj.vertex_groups.remove(obj.vertex_groups[name])
    return moved


for slot, folder, obj in parts:
    if slot in ("top", "outer", "dress"):
        count = sleeves_to_forearm(obj)
        if count:
            log("sleeves of", folder, "bound to the forearms:", count, "verts")

# "tuck": {"bottom": "top"} wears the bottom under the top
for under_slot, over_slot in SPEC.get("tuck", {}).items():
    under_obj = next((o for slot, _, o in parts if slot == under_slot), None)
    over_obj = next((o for slot, _, o in parts if slot == over_slot), None)
    if under_obj and over_obj:
        tuck(under_obj, over_obj)


LAP_FLY = 0.12  # metres under the hip: as far down as the front of a one-piece garment is laid on the lap


def lap_front(obj):
    """The front of a jacket or shirt lies on the lap when its wearer sits.

    Between the legs its lower edge is bound to the pelvis, as the skin there is, while the cloth to both sides goes
    forward with the thighs: seated, a strip of it hangs down between the legs. The strip takes the weights of the cloth
    beside it, at the same height left and right, so it bridges the gap at the height of the lap. Trousers (parts that
    end at the waist) are left alone; of a part that goes down to the feet (a shirt sewn to its trousers, overalls) only
    the front above the crotch.
    """
    hip = rig.matrix_world @ rig.data.bones["thigh_l"].head_local
    world = obj.matrix_world
    n = len(obj.data.vertices)
    spots = np.array([tuple(world @ v.co) for v in obj.data.vertices])
    x, ahead, z = spots[:, 0], -spots[:, 1], spots[:, 2]
    # connected by place: the picture's seams part no cloth
    first, same = {}, np.zeros(n, dtype=int)
    for i, p in enumerate(np.round(spots, 5)):
        same[i] = first.setdefault(tuple(p), len(first))
    root = list(range(len(first)))

    def find(i):
        while root[i] != i:
            root[i] = root[root[i]]
            i = root[i]
        return i

    for edge in obj.data.edges:
        a, b = (find(same[i]) for i in edge.vertices)
        root[a] = b
    island = np.array([find(i) for i in same])
    upper = np.zeros(n, dtype=bool)
    floor = np.full(n, hip.z - 0.26)
    for k in np.unique(island):
        mine = island == k
        high, long_ = z[mine].max() - hip.z, z[mine].min() < hip.z - 0.5
        if high > (0.30 if long_ else 0.12):  # (trousers cut high end below that)
            upper |= mine
            if long_:
                floor[mine] = hip.z - LAP_FLY

    def rise(lo, hi, value):
        s = np.clip((value - lo) / (hi - lo), 0.0, 1.0)
        return s * s * (3.0 - 2.0 * s)

    share = (1 - rise(0.055, 0.085, np.abs(x))) * rise(0.065, 0.10, ahead) * (1 - rise(hip.z + 0.05, hip.z + 0.10, z)) * rise(0.0, 0.06, z - floor) * upper
    strip = np.where(share > 0.0)[0]
    if not len(strip):
        return 0
    names = {g.index: g.name for g in obj.vertex_groups}
    held = [{names[g.group]: g.weight for g in v.groups if g.weight > 0.0} for v in obj.data.vertices]

    def bind(i, was, now):
        for name in set(was) - set(now):
            obj.vertex_groups[name].remove([int(i)])
        for name, w in now.items():
            if w > 0.0005:
                obj.vertex_groups[name].add([int(i)], float(w), "REPLACE")
            elif name in was:
                obj.vertex_groups[name].remove([int(i)])

    beside = {}
    for way in (1, -1):
        near = np.where(upper & (x * way > 0.08) & (x * way < 0.13) & (ahead > 0.05) & (z < hip.z + 0.12) & (z > hip.z - 0.30))[0]
        if not len(near):
            return 0
        beside[way] = near
    for i in strip:
        left = float(rise(-0.085, 0.085, x[i]))
        mixed = {name: w * (1 - share[i]) for name, w in held[i].items()}
        for way, part in ((1, left), (-1, 1 - left)):
            near = beside[way]
            far = np.hypot(z[near] - z[i], (ahead[near] - ahead[i]) * 0.5)
            pick = np.argsort(far)[:6]
            pull = 1.0 / (far[pick] + 0.004)
            pull /= pull.sum()
            for j, w in zip(near[pick], pull):
                total = sum(held[j].values()) or 1.0
                for name, own in held[j].items():
                    mixed[name] = mixed.get(name, 0.0) + own / total * w * part * share[i]
        bind(i, held[i], mixed)
        held[i] = mixed
    # a button sewn to the strip goes where the cloth under it goes
    for k in np.unique(island[~upper]):
        mine = np.where(island == k)[0]
        middle = spots[mine].mean(axis=0)
        far = np.linalg.norm(spots[strip] - middle, axis=1)
        if len(mine) < 200 and np.ptp(spots[mine], axis=0).max() < 0.03 and far.min() < 0.02:
            under = held[strip[np.argmin(far)]]
            for i in mine:
                bind(i, held[i], under)
    return len(strip)


for slot, folder, obj in parts:
    if slot in ("top", "outer"):
        count = lap_front(obj)
        if count:
            log("front of", folder, "laid on the lap:", count, "verts")

# ------------------------------------------------------------------ eye bones
if eyes_obj:
    world = eyes_obj.matrix_world
    sides = {"eye_l": [], "eye_r": []}
    for v in eyes_obj.data.vertices:
        sides["eye_l" if (world @ v.co).x > 0 else "eye_r"].append(v.index)
    centers = {}
    for name, indices in sides.items():
        pts = [world @ eyes_obj.data.vertices[i].co for i in indices]
        lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
        hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        centers[name] = (lo + hi) / 2
    activate(rig, "EDIT")
    inv = rig.matrix_world.inverted()
    for name, center in centers.items():
        bone = rig.data.edit_bones.new(name)
        bone.head = inv @ center
        bone.tail = inv @ (center + Vector((0.0, -0.03, 0.0)))
        bone.parent = rig.data.edit_bones["head"]
        bone.use_deform = True
    bpy.ops.object.mode_set(mode="OBJECT")
    eyes_obj.vertex_groups.clear()
    for name, indices in sides.items():
        eyes_obj.vertex_groups.new(name=name).add(indices, 1.0, "REPLACE")
    log("eye bones at", {k: tuple(round(c, 4) for c in v) for k, v in centers.items()})

# ------------------------------------------------------------------ body: ids, hide lists, helpers
mesh = basemesh.data
vertex_count = len(mesh.vertices)
vid = mesh.attributes.new("_VID", "FLOAT", "POINT")
vid.data.foreach_set("value", np.arange(vertex_count, dtype=np.float32))

group_names = {g.index: g.name for g in basemesh.vertex_groups}
members = {}
for v in mesh.vertices:
    for g in v.groups:
        if g.weight > 0.0:
            members.setdefault(group_names[g.group], []).append(v.index)


MHCLO_NAMES = {}
for garment in SPEC.get("garments", []):
    mhclo = asset("clothes", garment["asset"])
    MHCLO_NAMES[garment["asset"]] = (os.path.basename(mhclo).replace(".mhclo", "").replace(" ", "_"),)

COVERING_SLOTS = ("top", "bottom", "dress", "outer")
edge_pairs = np.empty(len(mesh.edges) * 2, dtype=np.int32)
mesh.edges.foreach_get("vertices", edge_pairs)
edge_pairs = edge_pairs.reshape(-1, 2)


def covered_by(garment_obj):
    """Skin that lies under a garment, found by looking outwards from each skin vertex.

    Most garments declare too little of what they cover (or nothing), and a fuller body
    then shows through tight cloth. A rim of skin stays under every opening.
    """
    tree = BVHTree.FromObject(garment_obj, bpy.context.evaluated_depsgraph_get())
    to_local = garment_obj.matrix_world.inverted() @ basemesh.matrix_world
    turn = to_local.to_3x3()
    covered = np.zeros(vertex_count, dtype=bool)
    for v in mesh.vertices:
        origin = to_local @ v.co
        direction = (turn @ v.normal).normalized()
        # cloth a little way outside the skin, or skin poking out through cloth just inside it
        if tree.ray_cast(origin, direction, 0.06)[0] is not None or tree.ray_cast(origin, -direction, 0.02)[0] is not None:
            covered[v.index] = True
    for _ in range(2):
        rim = np.zeros(vertex_count, dtype=bool)
        open_a = ~covered[edge_pairs[:, 0]]
        open_b = ~covered[edge_pairs[:, 1]]
        rim[edge_pairs[open_a, 1]] = True
        rim[edge_pairs[open_b, 0]] = True
        covered &= ~rim
    return covered


def open_cuffs(bits, garment_obj, depth=0.06, room=0.004):
    """A sleeve is a tube one looks into, from one's own seat most of all.

    Where the hidden part of the arm began just inside the cuff, its edge showed there as a ragged line with the
    empty sleeve behind it. The arm now stays whole until depth metres up the sleeve, wherever the cloth leaves
    it room (a tight cuff keeps hiding what it presses on), and ends there in a ring across the arm.
    Skin bound in part to the hand or fingers is never hidden by a sleeve, tight or not: the sleeve follows the
    forearm alone (sleeves_to_forearm), so that skin turns out of the cuff with the hand, and hidden it was a hole
    at the wrist, a white zigzag above the cuff in the player's own hand holding cards or the phone.
    """
    tree = BVHTree.FromObject(garment_obj, bpy.context.evaluated_depsgraph_get())
    to_local = garment_obj.matrix_world.inverted() @ basemesh.matrix_world
    turn = to_local.to_3x3()
    cloth_world = garment_obj.matrix_world
    skin_world = basemesh.matrix_world
    opened = {}
    for side in ("l", "r"):
        group = garment_obj.vertex_groups.get("lowerarm_" + side)
        if not group:
            continue
        elbow = rig.matrix_world @ rig.data.bones["lowerarm_" + side].head_local
        wrist = rig.matrix_world @ rig.data.bones["hand_" + side].head_local
        axis = (wrist - elbow).normalized()
        reach = [(cloth_world @ v.co - elbow).dot(axis) for v in garment_obj.data.vertices if any(g.group == group.index and g.weight > 0.5 for g in v.groups)]
        if len(reach) < 12 or max(reach) < 0.15 * (wrist - elbow).length:
            continue  # no sleeve on this forearm
        cut = max(reach) - depth
        arm, hand = set(), set()
        for name, indices in members.items():
            if name.endswith("_" + side) and name.split("_")[0] in ("lowerarm", "hand", "thumb", "index", "middle", "ring", "pinky"):
                arm.update(indices)
                if not name.startswith("lowerarm"):
                    hand.update(indices)
        count = 0
        for i in arm:
            v = mesh.vertices[i]
            if not bits[i] or (skin_world @ v.co - elbow).dot(axis) < cut:
                continue
            if i in hand:
                bits[i] = 0
                count += 1
                continue
            hit = tree.ray_cast(to_local @ v.co, (turn @ v.normal).normalized(), 0.08)
            if hit[0] is None or hit[3] >= room:
                bits[i] = 0
                count += 1
        opened[side] = count
    return opened


def hide_bits(slot, asset_folder, garment_obj):
    """Base64 bitset over base-mesh vertex ids that this garment covers."""
    bits = np.zeros(vertex_count, dtype=np.uint8)
    for name, indices in members.items():
        if name.startswith("Delete.") and name[7:].replace(" ", "_") in (asset_folder, *MHCLO_NAMES.get(asset_folder, ())):
            bits[indices] = 1
    if slot in CUT_SLOTS and bits.any():
        # parts of this garment were taken off: what it declares hidden shows again where nothing of it is left over the skin
        tree = BVHTree.FromObject(garment_obj, bpy.context.evaluated_depsgraph_get())
        to_local = garment_obj.matrix_world.inverted() @ basemesh.matrix_world
        turn = to_local.to_3x3()
        shown = 0
        for i in np.nonzero(bits)[0]:
            v = mesh.vertices[int(i)]
            origin, direction = to_local @ v.co, (turn @ v.normal).normalized()
            if tree.ray_cast(origin, direction, 0.08)[0] is None and tree.ray_cast(origin, -direction, 0.03)[0] is None:
                bits[i] = 0
                shown += 1
        log("hidden skin of", slot, ":", shown, "vertices shown again where parts were removed")
    if slot in COVERING_SLOTS:
        bits[covered_by(garment_obj)] = 1
    if slot in ("top", "outer", "dress"):
        opened = open_cuffs(bits, garment_obj)
        if opened:
            log("cuffs of", asset_folder, ": the arm stays whole 6 cm up the sleeve,", opened, "vertices shown again")
    return base64.b64encode(np.packbits(bits, bitorder="little").tobytes()).decode("ascii"), int(bits.sum())


# worked out now, while the body still has every base-mesh vertex
HIDE = {folder: hide_bits(slot, folder, obj) for slot, folder, obj in parts if slot not in BODY_PART_KINDS and slot != "hair"}


def bake_vertex_mask(weights, size, path):
    """Write per-vertex weights (0..1) as a grey image in the skin's UV layout."""
    uv = mesh.uv_layers.active.data
    image = np.zeros((size, size), dtype=np.float32)
    covered = np.zeros((size, size), dtype=bool)
    for poly in mesh.polygons:
        ws = [weights[v] for v in poly.vertices]
        if max(ws) <= 0.0:
            continue
        pts = [(uv[l].uv.x * size, uv[l].uv.y * size) for l in poly.loop_indices]
        for k in range(1, len(pts) - 1):
            (x0, y0), (x1, y1), (x2, y2) = pts[0], pts[k], pts[k + 1]
            area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
            if abs(area) < 1e-9:
                continue
            lo_x, hi_x = max(0, int(min(x0, x1, x2))), min(size - 1, int(max(x0, x1, x2)) + 1)
            lo_y, hi_y = max(0, int(min(y0, y1, y2))), min(size - 1, int(max(y0, y1, y2)) + 1)
            if hi_x < lo_x or hi_y < lo_y:
                continue
            gx, gy = np.meshgrid(np.arange(lo_x, hi_x + 1) + 0.5, np.arange(lo_y, hi_y + 1) + 0.5)
            b1 = ((gx - x0) * (y2 - y0) - (x2 - x0) * (gy - y0)) / area
            b2 = ((x1 - x0) * (gy - y0) - (gx - x0) * (y1 - y0)) / area
            b0 = 1.0 - b1 - b2
            inside = (b0 >= -0.02) & (b1 >= -0.02) & (b2 >= -0.02)
            value = np.clip(b0 * ws[0] + b1 * ws[k] + b2 * ws[k + 1], 0.0, 1.0)
            block = image[lo_y : hi_y + 1, lo_x : hi_x + 1]
            np.maximum(block, np.where(inside, value, 0.0), out=block)
            covered[lo_y : hi_y + 1, lo_x : hi_x + 1] |= inside
    # bleed two texels over the edges of what was drawn: a UV seam (the middle line at the back of the head) is
    # otherwise filtered against the empty texels beside it and shows as a line of bare skin
    for _ in range(2):
        grown = image.copy()
        grown[1:, :] = np.maximum(grown[1:, :], image[:-1, :])
        grown[:-1, :] = np.maximum(grown[:-1, :], image[1:, :])
        grown[:, 1:] = np.maximum(grown[:, 1:], image[:, :-1])
        grown[:, :-1] = np.maximum(grown[:, :-1], image[:, 1:])
        image = np.where(covered, image, grown)
    out = bpy.data.images.new("vertex_mask", size, size, alpha=False)
    rgba = np.ones((size, size, 4), dtype=np.float32)
    rgba[:, :, :3] = image[:, :, None]  # image rows run upwards, as UVs do
    out.pixels.foreach_set(rgba.ravel())
    out.filepath_raw = path
    out.file_format = "PNG"
    out.save()


def scalp_under(hair_obj):
    """How much of each skin vertex lies under the hair, so the scalp can take the hair's colour.

    Hair cards never close completely and their cut-out edge is hard; a scalp in the
    hair's colour with a soft edge hides both.

    "scalp_fill" (0..1) paints the hairline on as well: the front and top of the head above the
    natural hairline take the hair's colour even where the hair is combed away from them (a
    parting, a temple), and the colour fades out a little way below the hairline, so that hair
    lifted off the forehead grows out of the skin instead of ending in a line. As {"amount", "whole": true}
    the whole scalp is painted, the back of the head too: for a head under a hat, where the generated hair
    stops at the band.
    """
    fill_spec = SPEC.get("scalp_fill", 0.0)
    whole = isinstance(fill_spec, dict) and bool(fill_spec.get("whole"))
    fill = float(fill_spec.get("amount", 1.0) if isinstance(fill_spec, dict) else fill_spec)
    eye_z, eye_y, _ = face_marks() if fill > 0.0 and eyes_obj else (0.0, 0.0, 0.0)
    tree = BVHTree.FromObject(hair_obj, bpy.context.evaluated_depsgraph_get())
    to_local = hair_obj.matrix_world.inverted() @ basemesh.matrix_world
    turn = to_local.to_3x3()
    head = basemesh.vertex_groups["head"].index
    # where each vertex sits in the skin layout (1024 texels, y down); see optimize_glb.mjs
    texel = {}
    for loop in mesh.loops:
        if loop.vertex_index not in texel:
            uv = mesh.uv_layers.active.data[loop.index].uv
            texel[loop.vertex_index] = (uv.x * 1024.0, (1.0 - uv.y) * 1024.0)
    under = np.zeros(vertex_count, dtype=np.float32)
    for v in mesh.vertices:
        if not any(g.group == head and g.weight > 0.5 for g in v.groups):
            continue
        tx, ty = texel.get(v.index, (0.0, 0.0))
        side = abs(ty - 529.5)
        reach = 0.025
        if tx > 808.0 and side < 165.0:
            # below the natural hairline: the face and the ears stay skin whatever hangs over
            # them (a fringe, a bob), and a sideburn counts only where hair lies on the skin
            if side < 100.0 or tx > 866.0 or side > 122.0:
                if fill > 0.0 and tx < 822.0 and side < 100.0:
                    under[v.index] = fill * 0.5 * (822.0 - tx) / 14.0  # the roots thin out below the hairline
                continue
            reach = 0.006
        elif fill > 0.0:
            p = basemesh.matrix_world @ v.co
            if whole:
                # under a hat no hair grows above the band: the whole scalp takes the colour, also at the back of the head
                # (behind the ears from below the eye line, where the hair under the band takes over), or the
                # cap's back opening and the gaps under its strap show bare skin
                if p.z > eye_z + (0.03 if p.y < eye_y + 0.13 else -0.02):
                    under[v.index] = fill
            elif p.z > eye_z + 0.03 and p.y < eye_y + 0.11:
                under[v.index] = fill
        origin = to_local @ v.co
        direction = (turn @ v.normal).normalized()
        if tree.ray_cast(origin, direction, reach)[0] is not None or tree.ray_cast(origin, -direction, 0.006)[0] is not None:
            under[v.index] = 1.0
    # pull the edge in by one ring: the paint must end inside the hair's own edge
    open_a = under[edge_pairs[:, 0]] <= 0.0
    open_b = under[edge_pairs[:, 1]] <= 0.0
    rim = np.zeros(vertex_count, dtype=bool)
    rim[edge_pairs[open_a, 1]] = True
    rim[edge_pairs[open_b, 0]] = True
    under[rim] *= 0.35
    if fill > 0.0:
        log("hairline painted on:", int((under > 0.0).sum()), "skin vertices carry the hair's colour")
    return under


EDGE_WINDOW = (756, 344, 148, 372)  # forehead and temples in the skin layout (1024 texels, y down): x, y, width, height
EDGE_SCALE = 2  # texels of the mask per texel of the layout: about 0.6 mm on the skin


def hair_cover(hair_obj, path):
    """Which texels of the forehead and temples lie behind hair, seen from across the table.

    Hair is a cut-out: where it ends on the forehead it ends in a hard line. With the hair's
    outline drawn on the skin itself, the skin paint can grow roots along it (see `hairline` in
    optimize_glb.mjs). A vertex mask is too coarse for an outline, so this one is cast texel by
    texel: from each point of skin towards a viewer a metre in front at eye height, through the
    holes of the hair's texture. Skin that faces away from that viewer is cast along its own normal.

    The image's red is the cover (0 or 1). Its green is how much the outline there is worth: all
    of it where the skin faces the viewer and the hair lies close, none where the skin turns away
    or the hair hangs centimetres clear of it (seen from the side, roots painted under such hair
    would sit apart from its edge).
    """
    x0, y0, w, h = EDGE_WINDOW
    W, H = w * EDGE_SCALE, h * EDGE_SCALE
    hair_world = hair_obj.matrix_world
    hair_mesh = hair_obj.data
    points = [hair_world @ v.co for v in hair_mesh.vertices]
    tree = BVHTree.FromPolygons(points, [tuple(p.vertices) for p in hair_mesh.polygons])
    hair_uv = hair_mesh.uv_layers.active.data if hair_mesh.uv_layers.active else None
    alpha = None
    for slot in hair_obj.material_slots:
        nodes = slot.material.node_tree.nodes if slot.material and slot.material.use_nodes else []
        for node in nodes:
            if node.type == "TEX_IMAGE" and node.image and node.image.channels == 4 and node.image.size[0] > 0:
                buffer = np.empty(node.image.size[0] * node.image.size[1] * 4, dtype=np.float32)
                node.image.pixels.foreach_get(buffer)
                alpha = buffer.reshape(node.image.size[1], node.image.size[0], 4)[:, :, 3].copy()
                break
        if alpha is not None:
            break

    def solid(index, location):
        if alpha is None or hair_uv is None:
            return True
        poly = hair_mesh.polygons[index]
        weights = poly_3d_calc([points[i] for i in poly.vertices], location)
        u = sum(wt * hair_uv[l].uv.x for wt, l in zip(weights, poly.loop_indices))
        v = sum(wt * hair_uv[l].uv.y for wt, l in zip(weights, poly.loop_indices))
        return alpha[int(v * alpha.shape[0]) % alpha.shape[0], int(u * alpha.shape[1]) % alpha.shape[1]] >= 0.3

    world = basemesh.matrix_world
    turn = world.to_3x3()
    skip = set(members.get("HelperGeometry", [])) | set(members.get("JointCubes", []))
    head = basemesh.vertex_groups["head"].index
    on_head = {v.index for v in mesh.vertices if any(g.group == head and g.weight > 0.5 for g in v.groups)}
    uv = mesh.uv_layers.active.data
    forward = Vector((0.0, -1.0, 0.0))
    eye_z, eye_y, _ = face_marks() if eyes_obj else (None, 0.0, 0.0)
    cover = np.zeros((H, W), dtype=np.float32)
    worth = np.zeros((H, W), dtype=np.float32)
    done = np.zeros((H, W), dtype=bool)
    for poly in mesh.polygons:
        vs = poly.vertices
        if not all(i in on_head and i not in skip for i in vs):
            continue
        pts = [((uv[l].uv.x * 1024.0 - x0) * EDGE_SCALE, ((1.0 - uv[l].uv.y) * 1024.0 - y0) * EDGE_SCALE) for l in poly.loop_indices]
        if max(p[0] for p in pts) < 0 or min(p[0] for p in pts) > W or max(p[1] for p in pts) < 0 or min(p[1] for p in pts) > H:
            continue
        corner = [(world @ mesh.vertices[i].co, (turn @ mesh.vertices[i].normal).normalized()) for i in vs]
        for k in range(1, len(pts) - 1):
            (ax, ay), (bx, by), (cx, cy) = pts[0], pts[k], pts[k + 1]
            area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
            if abs(area) < 1e-9:
                continue
            for py in range(max(0, int(min(ay, by, cy))), min(H - 1, int(max(ay, by, cy)) + 1) + 1):
                for px in range(max(0, int(min(ax, bx, cx))), min(W - 1, int(max(ax, bx, cx)) + 1) + 1):
                    if done[py, px]:
                        continue
                    gx, gy = px + 0.5, py + 0.5
                    b1 = ((gx - ax) * (cy - ay) - (cx - ax) * (gy - ay)) / area
                    b2 = ((bx - ax) * (gy - ay) - (gx - ax) * (by - ay)) / area
                    b0 = 1.0 - b1 - b2
                    if b0 < -0.02 or b1 < -0.02 or b2 < -0.02:
                        continue
                    done[py, px] = True
                    normal = (corner[0][1] * b0 + corner[k][1] * b1 + corner[k + 1][1] * b2).normalized()
                    start = corner[0][0] * b0 + corner[k][0] * b1 + corner[k + 1][0] * b2 + normal * 0.0005
                    facing = max(0.0, normal.dot(forward))
                    if facing > 0.15:
                        direction = (Vector((0.0, eye_y - 1.0, eye_z)) - start).normalized() if eye_z is not None else forward
                    else:
                        direction = normal
                    origin = start
                    for _ in range(4):  # through the holes of the cut-out
                        location, _, index, _ = tree.ray_cast(origin, direction, 0.07)
                        if location is None:
                            break
                        if solid(index, location):
                            cover[py, px] = 1.0
                            off = (location - start).length
                            near = min(1.0, max(0.0, (0.04 - off) / 0.03))
                            turned = min(1.0, max(0.0, (facing - 0.15) / 0.35))
                            worth[py, px] = near * near * (3.0 - 2.0 * near) * turned * turned * (3.0 - 2.0 * turned)
                            break
                        origin = location + direction * 0.0004
    out = bpy.data.images.new("hair_edge", W, H, alpha=False)
    rgba = np.ones((H, W, 4), dtype=np.float32)
    rgba[:, :, 0] = cover[::-1]  # image rows run upwards; the file's first row is the window's top
    rgba[:, :, 1] = worth[::-1]
    rgba[:, :, 2] = 0.0
    out.pixels.foreach_set(rgba.ravel())
    out.filepath_raw = path
    out.file_format = "PNG"
    out.save()
    return int(done.sum()), int(cover.sum())


def contact_shade(hair_obj):
    """Soft shade where a lamp above and in front cannot reach: under hair on the brow and cheeks, under the jaw.

    The stage throws no shadows onto faces (a shadow map is too coarse for a face and leaves
    ragged patches), so the two shadows a face needs are painted into the skin instead.
    """
    skip = set(members.get("HelperGeometry", [])) | set(members.get("JointCubes", []))
    world = basemesh.matrix_world
    turn = world.to_3x3()
    points = [world @ v.co for v in mesh.vertices]
    body_tree = BVHTree.FromPolygons(points, [tuple(p.vertices) for p in mesh.polygons if not any(i in skip for i in p.vertices)])
    covers = []  # hair and anything worn on the head: (tree, into its space, direction into its space)
    for obj in [hair_obj] + [o for slot, _, o in parts if slot == "headwear"]:
        if obj:
            into = obj.matrix_world.inverted()
            covers.append((BVHTree.FromObject(obj, bpy.context.evaluated_depsgraph_get()), into, into.to_3x3()))
    head = basemesh.vertex_groups["head"].index
    # the character faces -Y: three lamp directions from low in front to nearly overhead
    lamps = [Vector((0.0, -0.82, 0.57)), Vector((0.0, -0.57, 0.82)), Vector((0.0, -0.17, 0.98))]
    shade = np.zeros(vertex_count, dtype=np.float32)
    for v in mesh.vertices:
        if v.index in skip or not any(g.group == head and g.weight > 0.35 for g in v.groups):
            continue
        origin = points[v.index] + (turn @ v.normal).normalized() * 0.004
        amount = 0.0
        for lamp in lamps:
            near = min((hit[3] for hit in (tree.ray_cast(into @ origin, (turn_in @ lamp).normalized(), 0.07) for tree, into, turn_in in covers) if hit[0] is not None), default=None)
            if near is not None:
                amount += (1.0 - near / 0.07) / len(lamps)
                continue
            # the body's own shadow counts only from a distance: nose, lips and lids keep their painted shading
            hit = body_tree.ray_cast(origin, lamp, 0.12)
            if hit[0] is not None and hit[3] > 0.03:
                amount += min(1.0, (0.12 - hit[3]) / 0.06) / len(lamps)
        shade[v.index] = amount
    for _ in range(2):
        total = shade.copy()
        count = np.ones(vertex_count, dtype=np.float32)
        np.add.at(total, edge_pairs[:, 0], shade[edge_pairs[:, 1]])
        np.add.at(total, edge_pairs[:, 1], shade[edge_pairs[:, 0]])
        np.add.at(count, edge_pairs[:, 0], 1.0)
        np.add.at(count, edge_pairs[:, 1], 1.0)
        shade = total / count
    return shade


def mesh_islands(bm):
    """Connected pieces of a mesh, as lists of vertices."""
    seen = set()
    islands = []
    for start in bm.verts:
        if start.index in seen:
            continue
        island, stack = [], [start]
        seen.add(start.index)
        while stack:
            vert = stack.pop()
            island.append(vert)
            for edge in vert.link_edges:
                other = edge.other_vert(vert)
                if other.index not in seen:
                    seen.add(other.index)
                    stack.append(other)
        islands.append(island)
    return islands


def knot_hair(hair_obj, radius):
    """Rolls a hanging tail into a bun at its root: each ring of the tail becomes a ring of a ball.

    The tail is every piece much narrower than the whole hair that sits behind the head. The
    ball is pressed flat against the skull and sunk into the hair it grows from, so that bun
    and head are one shape from every side: a ball that only touches the head at the tie
    shows daylight between the two.
    """
    activate(hair_obj, "EDIT")
    bm = bmesh.from_edit_mesh(hair_obj.data)
    bm.verts.ensure_lookup_table()
    world = hair_obj.matrix_world
    back = world.inverted()
    pieces = mesh_islands(bm)
    at = {v.index: world @ v.co for piece in pieces for v in piece}
    xs = [p.x for p in at.values()]
    ys = [p.y for p in at.values()]
    width, middle = max(xs) - min(xs), (max(ys) + min(ys)) / 2
    tail = []
    for piece in pieces:
        px = [at[v.index].x for v in piece]
        if max(px) - min(px) < 0.5 * width and sum(at[v.index].y for v in piece) / len(piece) > middle:
            tail.extend(piece)
    if not tail:
        bpy.ops.object.mode_set(mode="OBJECT")
        log("hair knot: no tail found")
        return
    top = max(at[v.index].z for v in tail)
    length = max(1e-4, top - min(at[v.index].z for v in tail))
    # centre line and reach of the tail by height
    BINS = 10
    bins = [[] for _ in range(BINS)]
    for v in tail:
        bins[min(BINS - 1, int((top - at[v.index].z) / length * BINS))].append(at[v.index])
    profile = []
    for points in bins:
        if points:
            cx = sum(p.x for p in points) / len(points)
            cy = sum(p.y for p in points) / len(points)
            profile.append((cx, cy, max(1e-3, max(math.hypot(p.x - cx, p.y - cy) for p in points))))
        else:
            profile.append(profile[-1] if profile else (0.0, middle, 1e-3))
    root = profile[0]
    # where the tail leaves the head, and which way is out of the skull there
    tail_ids = {v.index for v in tail}
    cap = [p for i, p in at.items() if i not in tail_ids]
    tie = Vector((root[0], root[1], top))
    anchor = min(cap, key=lambda p: (p - tie).length) if cap else tie
    skull = Vector((sum(p.x for p in cap) / len(cap), (min(p.y for p in cap) + max(p.y for p in cap)) / 2,
                    (min(p.z for p in cap) + max(p.z for p in cap)) / 2)) if cap else tie - Vector((0.0, 1.0, 0.0))
    out = (anchor - skull).normalized()
    FLAT, SUNK = 0.62, 0.42  # the ball's depth along `out`, and how much of that depth lies inside the hair
    centre = anchor + out * (radius * FLAT * (1.0 - 2.0 * SUNK))
    for v in tail:
        p = at[v.index]
        t = (top - p.z) / length
        f = min(BINS - 1.0, max(0.0, t * BINS - 0.5))
        lo = int(f)
        hi = min(BINS - 1, lo + 1)
        mix = f - lo
        cx, cy, reach = (profile[lo][k] * (1 - mix) + profile[hi][k] * mix for k in range(3))
        angle = math.pi * (0.12 + 0.86 * t)
        # no vertex leaves its ring, or stray tufts poke out of the ball
        ring = radius * math.sin(angle) / max(reach, math.hypot(p.x - cx, p.y - cy))
        offset = Vector(((p.x - cx) * ring, (p.y - cy) * ring, radius * math.cos(angle)))
        v.co = back @ (centre + offset - out * (offset.dot(out) * (1.0 - FLAT)))
    # the tuft the tail grew from stood up where the tie was: pressed down, it stays inside the bun
    pressed = 0
    for v in bm.verts:
        if v.index in tail_ids:
            continue
        rel = at[v.index] - centre
        height = rel.dot(out)
        if height > 0.0 and (rel - out * height).length < radius * 0.9:
            v.co = back @ (at[v.index] - out * height)
            pressed += 1
    rolled = [v.index for v in tail]
    bm.normal_update()
    bmesh.update_edit_mesh(hair_obj.data)
    bpy.ops.object.mode_set(mode="OBJECT")
    # the tail hung down the back and was bound to the spine and the neck; the bun sits on the
    # head and goes where the head goes, or it stays behind in the air when the head bows
    for group in hair_obj.vertex_groups:
        group.remove(rolled)
    (hair_obj.vertex_groups.get("head") or hair_obj.vertex_groups.new(name="head")).add(rolled, 1.0, "REPLACE")
    log("hair knot:", len(tail), "verts rolled into a bun, radius", radius, "and bound to the head;", pressed, "verts of the tie pressed under it")


HAIR_STYLE = None
if SPEC.get("hair_style"):
    # hair grown by script on this head (docs/redesign/handoff/hair.md): one mesh bound to the head bone,
    # fitted to the head as it is now, resting on what is worn
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "hair"))
    import hairgen

    t_hair = time.time()
    HAIR_STYLE = hairgen._load_style(SPEC["hair_style"])
    worn = [o for slot, _, o in parts if slot not in BODY_PART_KINDS]
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    GENERATED_HAIR = hairgen.build_hair(basemesh, rig, HAIR_STYLE, colliders=worn, eyes=eyes_obj, log=lambda *p: log("hair:", *p))
    parts.append(("hair", "gen_" + GENERATED_HAIR["hair_style"], GENERATED_HAIR))
    log("hair grown:", GENERATED_HAIR["hair_style"], GENERATED_HAIR["hair_triangles"], "triangles,", round(time.time() - t_hair, 1), "s")

SCALP_MASK = None
hair_obj = next((o for slot, _, o in parts if slot == "hair"), None)
if hair_obj and not GENERATED_HAIR and not SPEC.get("hair_strands", False):
    # loose strand ribbons around a solid hair shape turn into stray dashes at game size
    activate(hair_obj, "EDIT")
    hair_bm = bmesh.from_edit_mesh(hair_obj.data)
    hair_bm.verts.ensure_lookup_table()
    pieces = mesh_islands(hair_bm)
    total = sum(len(p) for p in pieces)
    largest = max(len(p) for p in pieces)
    small = [p for p in pieces if len(p) < 0.15 * largest]
    # a spray of many small ribbons around one main shape; a single small piece is an accessory and stays
    if largest >= 0.25 * total and len(small) >= 6:
        loose = [v for p in small for v in p]
        bmesh.ops.delete(hair_bm, geom=loose, context="VERTS")
        bmesh.update_edit_mesh(hair_obj.data)
        log("loose hair strands removed:", len(small), "pieces,", len(loose), "verts of", total)
    bpy.ops.object.mode_set(mode="OBJECT")
if hair_obj and not GENERATED_HAIR and eyes_obj and not SPEC.get("hair_over_eyes", False):
    # a loose lock hanging across an eye (or a lens) hides the one thing a face is read by
    activate(hair_obj, "EDIT")
    hair_bm = bmesh.from_edit_mesh(hair_obj.data)
    hair_bm.verts.ensure_lookup_table()
    hair_world = hair_obj.matrix_world
    pieces = mesh_islands(hair_bm)
    total = sum(len(p) for p in pieces)

    def over_eye(p):
        return any(abs(p.x - c.x) < 0.02 and abs(p.z - c.z) < 0.013 and p.y < c.y - 0.01 for c in centers.values())

    drop = [v for piece in pieces if len(piece) < 0.15 * total and any(over_eye(hair_world @ v.co) for v in piece) for v in piece]
    if drop:
        bmesh.ops.delete(hair_bm, geom=drop, context="VERTS")
        bmesh.update_edit_mesh(hair_obj.data)
        log("hair across the eyes removed:", len(drop), "verts of", total)
    bpy.ops.object.mode_set(mode="OBJECT")
hat_obj = next((o for slot, _, o in parts if slot == "headwear"), None)
if hair_obj and not GENERATED_HAIR and hat_obj and eyes_obj and not SPEC.get("hair_through_hat", False):
    # hair under a hat pokes through it: keep only what the hat leaves showing, and a rim under its edge
    hat_tree = BVHTree.FromObject(hat_obj, bpy.context.evaluated_depsgraph_get())
    hat_into = hat_obj.matrix_world.inverted()
    hat_turn = hat_into.to_3x3()
    skull = sum(centers.values(), Vector()) / len(centers) + Vector((0.0, 0.09, 0.02))
    activate(hair_obj, "EDIT")
    hair_bm = bmesh.from_edit_mesh(hair_obj.data)
    hair_bm.verts.ensure_lookup_table()
    hair_world = hair_obj.matrix_world
    under = set()
    for v in hair_bm.verts:
        p = hair_world @ v.co
        if hat_tree.ray_cast(hat_into @ p, (hat_turn @ (p - skull)).normalized(), 0.08)[0] is not None:
            under.add(v.index)
    drop = [v for v in hair_bm.verts if v.index in under and all(e.other_vert(v).index in under for e in v.link_edges)]
    if drop:
        bmesh.ops.delete(hair_bm, geom=drop, context="VERTS")
        bmesh.update_edit_mesh(hair_obj.data)
        log("hair under the hat removed:", len(drop), "verts")
    bpy.ops.object.mode_set(mode="OBJECT")
if hair_obj and not GENERATED_HAIR and SPEC.get("hair_knot"):
    # optional: a ponytail asset worn as a bun; the value is the bun's radius in metres (true: 0.06)
    knot_hair(hair_obj, 0.06 if SPEC["hair_knot"] is True else float(SPEC["hair_knot"]))
HAIR_EDGE = None
if hair_obj:
    SCALP_MASK = "scalp_mask.png"
    bake_vertex_mask(scalp_under(hair_obj), 512, os.path.join(OUT_DIR, SCALP_MASK))
    log("scalp mask baked")
    HAIR_EDGE = "hair_edge.png"
    t_edge = time.time()
    seen, covered = hair_cover(hair_obj, os.path.join(OUT_DIR, HAIR_EDGE))
    log("hair edge cast onto the skin:", covered, "of", seen, "texels behind hair,", round(time.time() - t_edge, 1), "s")
SHADE_MASK = "shade_mask.png"
bake_vertex_mask(contact_shade(hair_obj), 512, os.path.join(OUT_DIR, SHADE_MASK))
log("contact shade baked")

# lower lashes read as spider legs at game distance: only the upper fringe stays
lash_obj = next((o for slot, _, o in parts if slot == "eyelashes"), None)
if lash_obj and not SPEC.get("lower_lashes", False):
    activate(lash_obj, "EDIT")
    lash_bm = bmesh.from_edit_mesh(lash_obj.data)
    lash_bm.verts.ensure_lookup_table()
    islands = mesh_islands(lash_bm)
    lash_total = sum(len(i) for i in islands)
    drop = []
    for sign in (1, -1):
        side = [i for i in islands if sum(v.co.x for v in i) * sign > 0]
        if len(side) >= 2:
            side.sort(key=lambda i: sum(v.co.z for v in i) / len(i))
            for island in side[: len(side) // 2]:
                drop.extend(island)
    bmesh.ops.delete(lash_bm, geom=drop, context="VERTS")
    bmesh.update_edit_mesh(lash_obj.data)
    bpy.ops.object.mode_set(mode="OBJECT")
    log("lower lashes removed:", len(drop), "verts of", lash_total)


for modifier in list(basemesh.modifiers):
    if modifier.type == "MASK":
        basemesh.modifiers.remove(modifier)

helpers = set(members.get("HelperGeometry", [])) | set(members.get("JointCubes", []))
activate(basemesh, "EDIT")
bm = bmesh.from_edit_mesh(mesh)
bm.verts.ensure_lookup_table()
bmesh.ops.delete(bm, geom=[bm.verts[i] for i in helpers], context="VERTS")
bmesh.update_edit_mesh(mesh)
bpy.ops.object.mode_set(mode="OBJECT")
log("helpers removed", len(helpers), "-> body verts", len(mesh.vertices))

# ------------------------------------------------------------------ occlusion
def bake_occlusion():
    """Per-vertex occlusion (1 open .. 0 shut in), kept as the float attribute _AO.

    The stage has one shadow-mapped lamp and no ambient occlusion. What a collar does to a neck,
    a cuff to a wrist, a lapel to a shirt, an arm to a flank and one lock of hair to the next is
    worked out here once, and the web build turns it into vertex colours.
    """
    blockers = [basemesh] + [o for slot, _, o in parts if slot not in BODY_PART_KINDS and slot != "eyewear"]
    points, faces, owner, offset = [], [], [], 0
    for obj in blockers:
        world = obj.matrix_world
        points.extend(world @ v.co for v in obj.data.vertices)
        for poly in obj.data.polygons:
            faces.append(tuple(i + offset for i in poly.vertices))
            owner.append(obj)
        offset += len(obj.data.vertices)
    tree = BVHTree.FromPolygons(points, faces)
    reach = 0.22
    rays = [(0.0, 0.0)] + [(math.radians(38), 2 * math.pi * k / 5) for k in range(5)] + [(math.radians(68), 2 * math.pi * (k + 0.5) / 7) for k in range(7)]
    rays = [(math.cos(tilt), math.sin(tilt) * math.cos(turn), math.sin(tilt) * math.sin(turn)) for tilt, turn in rays]
    skull = (sum(centers.values(), Vector()) / len(centers) + Vector((0.0, 0.09, 0.02))) if eyes_obj else None
    head_group = basemesh.vertex_groups["head"].index
    for obj in blockers:
        data = obj.data
        world = obj.matrix_world
        turn = world.to_3x3()
        is_hair = any(o is obj and slot == "hair" for slot, _, o in parts)
        ao = np.ones(len(data.vertices), dtype=np.float32)
        for v in data.vertices:
            p = world @ v.co
            n = (turn @ v.normal).normalized()
            if is_hair and skull is not None and n.dot(p - skull) < 0:
                n = -n  # hair cards face either way: look outwards from the head
            t = n.orthogonal().normalized()
            b = n.cross(t)
            origin = p + n * 0.003
            shut = 0.0
            for along, right, up in rays:
                hit = tree.ray_cast(origin, n * along + t * right + b * up, reach)
                # a lock of hair is not shaded by its own neighbours: the cards cross each other everywhere
                if hit[0] is not None and hit[3] > 0.002 and not (is_hair and owner[hit[2]] is obj):
                    shut += (1.0 - hit[3] / reach) ** 0.6
            ao[v.index] = 1.0 - shut / len(rays)
        if obj is basemesh:
            # the face keeps its painted shade: occlusion fades out from the neck upwards (the front of the neck, an
            # island of its own in the layout, is no face: under the chin the shade is wanted)
            layout_u, layout_side = skin_layout()
            for v in data.vertices:
                if layout_u[v.index] < 500.0 or abs(layout_side[v.index]) > 230.0:
                    continue
                weight = next((g.weight for g in v.groups if g.group == head_group), 0.0)
                ao[v.index] = 1.0 - (1.0 - ao[v.index]) * (1.0 - min(1.0, max(0.0, (weight - 0.35) / 0.5)))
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
        if obj is basemesh and SPEC.get("bare_arms"):
            # sleeves that the usual clothes' recipe pushes up afterwards ({"l": share of the way from elbow to wrist}): the
            # skin that comes out is not shaded by the sleeve it had, only by the cuff's new end
            at = part_points(basemesh)
            for side, share in SPEC["bare_arms"].items():
                elbow, wrist = (np.array(rig.matrix_world @ rig.data.bones[f"{n}_{side}"].head_local) for n in ("lowerarm", "hand"))
                way = wrist - elbow
                along = (at - elbow) @ way / (way @ way)
                arm = (along > share - 0.05) & (np.sign(at[:, 0]) == np.sign(elbow[0])) & (np.abs(at[:, 0]) > np.abs(elbow[0]) - 0.02)
                past = (along - share) * np.linalg.norm(way)
                ao[arm] = np.maximum(ao[arm], (0.96 - 0.38 * np.exp(-np.maximum(past[arm], 0.0) / 0.018)).astype(np.float32))
        if obj is basemesh:
            # the neck has few, long faces: what one vertex sees and the next does not (chin, collar, hair) came out as a
            # saw-toothed block of shade. There the values are spread over a few centimetres, so it fades down the neck
            at = part_points(basemesh)
            base = rig.matrix_world @ rig.data.bones["neck_01"].head_local
            spread = (ease(base.z - 0.09, base.z - 0.03, at[:, 2]) * ease(0.15, 0.1, np.abs(at[:, 0]))).astype(np.float32)
            for _ in range(40):
                total = np.zeros(len(ao), dtype=np.float32)
                count = np.zeros(len(ao), dtype=np.float32)
                np.add.at(total, e0, ao[e1])
                np.add.at(total, e1, ao[e0])
                np.add.at(count, e0, 1.0)
                np.add.at(count, e1, 1.0)
                ao = np.where(count > 0, ao + 0.5 * spread * (total / np.maximum(count, 1.0) - ao), ao).astype(np.float32)
        data.attributes.new("_AO", "FLOAT", "POINT").data.foreach_set("value", ao)
    log("occlusion baked for", len(blockers), "meshes,", offset, "verts")


if SPEC.get("occlusion", True):
    bake_occlusion()

# ------------------------------------------------------------------ split the face off, so only it carries shape keys
mesh.normals_split_custom_set_from_vertices([v.normal[:] for v in mesh.vertices])
count = len(mesh.vertices)
keys = mesh.shape_keys.key_blocks
base = np.empty(count * 3, dtype=np.float32)
keys[0].data.foreach_get("co", base)
moved = np.zeros(count, dtype=bool)
for key in keys[1:]:
    co = np.empty(count * 3, dtype=np.float32)
    key.data.foreach_get("co", co)
    moved |= np.abs(co - base).reshape(count, 3).max(axis=1) > 1e-5
head_group = basemesh.vertex_groups["head"].index
for v in mesh.vertices:
    for g in v.groups:
        if g.group == head_group and g.weight > 0.35:
            moved[v.index] = True
face_verts = set()
for poly in mesh.polygons:
    if any(moved[i] for i in poly.vertices):
        face_verts.update(poly.vertices)

before = set(bpy.data.objects)
activate(basemesh, "EDIT")
bpy.ops.mesh.select_mode(type="VERT")
bm = bmesh.from_edit_mesh(mesh)
for v in bm.verts:
    v.select = v.index in face_verts
bm.select_flush_mode()
bmesh.update_edit_mesh(mesh)
bpy.ops.mesh.separate(type="SELECTED")
bpy.ops.object.mode_set(mode="OBJECT")
head_obj = next(o for o in bpy.data.objects if o not in before)
head_obj.name = "Head"
basemesh.shape_key_clear()
log("head verts", len(head_obj.data.vertices), "body verts", len(basemesh.data.vertices))

# ------------------------------------------------------------------ materials
for slot, _, obj in parts:
    for material in obj.data.materials:
        if slot not in ALPHA_KINDS:
            opaque(material)
        if slot not in ("eyes", "eyebrows", "eyelashes") and obj is not GENERATED_HAIR:  # generated hair brings its own material
            matte(material, ROUGHNESS.get(slot, 0.6 if slot == "hair" else 0.82))
for material in basemesh.data.materials:
    opaque(material)
    matte(material, 0.52)

# ------------------------------------------------------------------ export
def export(filename, objects):
    activate(rig)
    for obj in objects:
        obj.select_set(True)
    path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=path,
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
    return os.path.getsize(path)


body_objects = [basemesh, head_obj] + [o for slot, _, o in parts if slot in BODY_PART_KINDS]
manifest = {
    "id": SPEC["id"],
    "rig": RIG_NAME,
    "baseVertexCount": vertex_count,
    "faceKeys": face_keys,
    "tints": dict(SPEC.get("tints", {})),
    "look": dict(SPEC.get("look", {})),
    "dyes": SPEC.get("dyes", {}),
    "eyesTurned": round(EYES_TURNED, 5),
    "restFace": {**(STYLE_REST if SPEC.get("style", True) else {}), **SPEC.get("rest_face", {})},
    "looks": {
        name: {"look": other.get("look", {}), "restFace": {**(STYLE_REST if SPEC.get("style", True) else {}), **other.get("rest_face", SPEC.get("rest_face", {}))}}
        for name, other in SPEC.get("looks", {}).items()
    },
    "body": {"file": "body.glb", "bytes": export("body.glb", body_objects)},
    "parts": [],
}
for slot, folder, obj in parts:
    if slot in BODY_PART_KINDS:
        continue
    filename = f"{slot}_{folder}.glb"
    entry = {"slot": slot, "asset": folder, "file": filename, "bytes": export(filename, [obj])}
    if slot != "hair":
        entry["hide"], entry["hidden"] = HIDE[folder]
    if obj is GENERATED_HAIR:
        entry["generated"] = True
        entry["triangles"] = obj["hair_triangles"]
    manifest["parts"].append(entry)
    log("exported", filename, entry["bytes"], "bytes", "hides", entry.get("hidden", 0))
if SCALP_MASK:
    manifest["scalpMask"] = SCALP_MASK
# how the surfaces take light: {"<slot>": "<class>" | {"class", "roughness", "env", ...}}; parts with a class of their own are materials named <material>@<class>
if SURFACES:
    manifest["surfaces"] = {slot: ({k: v for k, v in value.items() if k != "parts"} if isinstance(value, dict) else value) for slot, value in SURFACES.items()}
    manifest["surfaces"] = {slot: value for slot, value in manifest["surfaces"].items() if value}
if SPEC.get("hair_finish"):
    manifest["hairFinish"] = SPEC["hair_finish"]
if SPEC.get("own_view"):
    manifest["ownView"] = SPEC["own_view"]
if SPEC.get("tailor"):
    manifest["tailor"] = SPEC["tailor"]
if OUTFIT:
    # what the outfit leaves as the character has it: those files are not written again beside the outfit
    def untouched(slot, folder):
        if SPEC.get("shape_keys"):
            return False
        if slot == "hair":
            return all(SPEC.get(key) == BASE_SPEC.get(key) for key in OUTFIT_HAIR_KEYS) and SPEC.get("tints", {}).get("hair") == BASE_SPEC.get("tints", {}).get("hair")
        if not any(g["slot"] == slot and g["asset"] == folder for g in BASE_SPEC.get("garments", [])):
            return False
        if slot in CUT_SLOTS or any(slot in pair for pair in list(SPEC.get("tuck", {}).items()) + list(BASE_SPEC.get("tuck", {}).items())):
            return False
        return all(SPEC.get(key, {}).get(slot) == BASE_SPEC.get(key, {}).get(slot) for key in ("dyes", "fit", "decimate", "surfaces"))

    outfit_id = OUTFIT.get("outfit", SPEC["id"] + ".outfit")
    manifest["outfit"] = {
        "id": outfit_id,
        "name": outfit_id.split(".", 1)[1] if "." in outfit_id else outfit_id,
        "base": SPEC["id"],
        "legs": SPEC.get("legs"),
        "props": SPEC.get("props", []),
        "same": [slot for slot, folder, _ in parts if slot not in BODY_PART_KINDS and untouched(slot, folder)],
        "shaped": [entry.get("name", "shape") for entry in SPEC.get("shape_keys", [])],
    }
manifest["shadeMask"] = SHADE_MASK
if HAIR_EDGE:
    manifest["hairEdge"] = {"file": HAIR_EDGE, "window": list(EDGE_WINDOW)}
if GENERATED_HAIR:
    # the tint is what the hair's own colours are multiplied by, not its colour: the colour for the scalp is hair_root
    manifest["tints"]["hair"] = GENERATED_HAIR["hair_tint"]
    manifest["look"]["scalp"] = GENERATED_HAIR["hair_root"]
    for key, value in HAIR_STYLE.get("look", {}).items():  # what the style asks of the skin paint (the painted hairline)
        manifest["look"][key] = value
    line = list(GENERATED_HAIR["hair_line"])
    manifest["hairEdge"]["line"] = [[line[n], line[n + 1]] for n in range(0, len(line), 2)]
bounds = [basemesh.matrix_world @ Vector(c) for c in basemesh.bound_box] + [head_obj.matrix_world @ Vector(c) for c in head_obj.bound_box]
manifest["height"] = round(max(v.z for v in bounds), 4)
with open(os.path.join(OUT_DIR, "manifest.json"), "w", encoding="utf-8") as fh:
    json.dump(manifest, fh, indent=1)
log("body.glb", manifest["body"]["bytes"], "bytes; height", manifest["height"])

# ------------------------------------------------------------------ preview
if PREVIEW:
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
        except Exception:  # noqa: BLE001 - fall through to the next device type
            continue
    scene.cycles.samples = 128
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "AgX"
    world = bpy.data.worlds.new("PreviewWorld")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.02, 0.022, 0.03, 1.0)
    scene.world = world

    # the previews show the colours the web build gives: a tint multiplies a part's colour, hair is
    # tinted from its grey values, and a dye replaces a garment's colour outright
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
                    base.default_value = colour if grey else [base.default_value[i] * colour[i] for i in range(3)] + [1.0]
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

    for slot, _, obj in parts:
        dye = SPEC.get("dyes", {}).get(slot)
        tint = SPEC.get("tints", {}).get(slot)
        if isinstance(dye, dict) and dye.get("flat") and dye.get("color"):
            # as the web build: the dye is the colour, whatever the asset has printed on it
            for material in obj.data.materials:
                for node in material.node_tree.nodes if material and material.use_nodes else []:
                    if node.type == "BSDF_PRINCIPLED":
                        for link in list(node.inputs["Base Color"].links):
                            material.node_tree.links.remove(link)
                        node.inputs["Base Color"].default_value = srgb_linear(dye["color"]) + [1.0]
        elif dye and (not isinstance(dye, dict) or dye.get("color")):
            recolour(obj, dye["color"] if isinstance(dye, dict) else dye, True, 1.6)
        elif tint and slot != "eyewear":  # a tint would colour the clear lenses too; the web build cuts them out
            if obj is GENERATED_HAIR:
                continue  # its colours are in its vertices
            recolour(obj, tint, slot == "hair", 5.5 if slot == "hair" else 1.0)

    # hide skin the garments cover, as the client will
    hidden = np.zeros(vertex_count, dtype=bool)
    for entry in manifest["parts"]:
        if "hide" in entry:
            hidden |= np.unpackbits(np.frombuffer(base64.b64decode(entry["hide"]), dtype=np.uint8), bitorder="little")[:vertex_count].astype(bool)
    for obj in (basemesh, head_obj):
        ids = np.empty(len(obj.data.vertices), dtype=np.float32)
        obj.data.attributes["_VID"].data.foreach_get("value", ids)
        group = obj.vertex_groups.new(name="PreviewHide")
        group.add([i for i, v in enumerate(ids) if hidden[int(v)]], 1.0, "REPLACE")
        mask = obj.modifiers.new("PreviewHide", "MASK")
        mask.vertex_group = "PreviewHide"
        mask.invert_vertex_group = True

    def area(name, loc, target, energy, color, size):
        data = bpy.data.lights.new(name, "AREA")
        data.energy, data.color, data.size = energy, color, size
        obj = bpy.data.objects.new(name, data)
        obj.location = loc
        obj.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(obj)

    height = manifest["height"]
    head_z = height * 0.93
    area("Key", (0.9, -1.5, head_z + 0.9), (0, 0, head_z - 0.1), 80, (1.0, 0.86, 0.70), 0.9)
    area("Fill", (-1.4, -1.1, head_z + 0.1), (0, 0, head_z - 0.2), 14, (0.60, 0.72, 1.0), 1.6)
    area("Rim", (-0.8, 1.5, head_z + 0.6), (0, 0, head_z), 90, (1.0, 0.9, 0.78), 0.6)
    cam_data = bpy.data.cameras.new("PreviewCam")
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    def shoot(name, loc, target, lens, res):
        cam.location = loc
        cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        cam_data.lens = lens
        scene.render.resolution_x, scene.render.resolution_y = res
        scene.render.filepath = os.path.join(OUT_DIR, name)
        bpy.ops.render.render(write_still=True)

    shoot("preview_face.png", (0.22, -0.9, head_z + 0.02), (0, 0, head_z - 0.02), 85, (800, 960))
    shoot("preview_side.png", (0.85, -0.45, head_z + 0.04), (0, 0, head_z - 0.02), 85, (800, 960))
    face = head_obj.data.shape_keys.key_blocks
    for name, value in SPEC.get("preview_expression", {}).items():
        face[name].value = value
    shoot("preview_expression.png", (0.22, -0.9, head_z + 0.02), (0, 0, head_z - 0.02), 85, (800, 960))
    for key in face:
        key.value = 0.0
    shoot("preview_full.png", (1.1, -3.2, height * 0.56), (0, 0, height * 0.5), 50, (800, 1200))
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT_DIR, "character.blend"))
    log("previews rendered")

log("done in", round(time.time() - t0, 1), "s")
