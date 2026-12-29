"""Open the finished game character in Blender, with its actual clothes and pose keys.

Invoked by refine_face.mjs --blend-dir. This is an editable snapshot, not a
replacement for the MPFB source used when fitting new garments.
"""
import base64
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector


def group(name):
    coll = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(coll)
    return coll


def move(obj, target):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    target.objects.link(obj)


def load(path):
    old = set(bpy.context.scene.objects)
    # The importer otherwise creates a display sphere for each imported armature.
    # Those helper meshes must not come along when the wardrobe is regrouped.
    bpy.ops.import_scene.gltf(filepath=str(path), merge_vertices=False, disable_bone_shape=True)
    return set(bpy.context.scene.objects) - old


def hide_under_clothes(ob, hidden):
    # Mask whole triangles when *any* of their vertices is hidden, as in Character.applyHiddenSkin.
    attrs = ob.data.attributes["_VID"].data
    covered = [i for i, v in enumerate(attrs) if (hidden >> round(v.value)) & 1]
    if not covered:
        return
    layer = ob.vertex_groups.new(name="Under clothes")
    layer.add(covered, 1.0, 'REPLACE')
    mask = ob.modifiers.new("Under clothes", 'MASK')
    mask.vertex_group = layer.name
    mask.invert_vertex_group = True


def link_mouth(ob, head):
    # Change jawOpen etc. in one place. Use native single-property drivers, no scripts.
    for key in ob.data.shape_keys.key_blocks[1:]:
        source = head.data.shape_keys.key_blocks.get(key.name)
        if not source:
            continue
        driver = key.driver_add("value").driver
        driver.type = 'SUM'
        var = driver.variables.new()
        var.type = 'SINGLE_PROP'
        prop = var.targets[0]
        prop.id_type = 'KEY'
        prop.id = head.data.shape_keys
        prop.data_path = source.path_from_id("value")


def studio(eyes):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    scene.render.resolution_x, scene.render.resolution_y = 800, 960
    scene.render.resolution_percentage = 100
    scene.world = bpy.data.worlds.new("Slate")
    scene.view_settings.view_transform = "Khronos PBR Neutral"
    scene.world.color = (.034, .049, .079)
    coll = group("04    Portrait studio")
    focus = eyes.matrix_world @ (sum((Vector(p) for p in eyes.bound_box), Vector()) / 8)
    crown = max((ob.matrix_world @ Vector(p)).z for ob in scene.objects if ob.type == 'MESH' for p in ob.bound_box)
    focus.z = max(focus.z - .045, crown - .175)

    def aim(data, offset):
        obj = bpy.data.objects.new(data.name, data)
        coll.objects.link(obj)
        obj.location = focus + Vector(offset)
        obj.rotation_euler = (focus - obj.location).to_track_quat('-Z', 'Y').to_euler()
        return obj

    cam = bpy.data.cameras.new("Portrait")
    cam.lens = 87
    cam.clip_start = .01
    scene.camera = aim(cam, (.213, -.94, .068))
    for name, offset, size, power, color in [
        ("Silk", (-.52, -.76, .55), .78, 12, (1, .866, .76)),
        ("Fill", (.54, -.66, .09), .76, 6, (.81, .888, 1)),
        ("Edge", (.21, .51, .45), .55, 19, (.8, .89, 1)),
    ]:
        light = bpy.data.lights.new(name, 'AREA')
        light.shape, light.size, light.energy, light.color = 'DISK', size, power, color
        aim(light, offset)
    for area in bpy.context.screen.areas:
        view = area.spaces.active
        if area.type == 'VIEW_3D':
            view.overlay.show_overlays = False
            view.shading.type = 'MATERIAL'
            view.shading.use_scene_lights = True
            view.shading.use_scene_world = True
            view.clip_start = .008
            view.region_3d.view_location = focus
            view.region_3d.view_rotation = scene.camera.rotation_euler.to_quaternion()
            view.region_3d.view_distance = .57
            view.region_3d.view_perspective = 'CAMERA'
            view.region_3d.view_camera_zoom = 12
        elif area.type == 'PROPERTIES':
            view.context = 'DATA'


def assemble(folder, output):
    spec = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    face, figure, clothes = group("01    Face"), group("02    Figure"), group("03    Wardrobe")
    parts = load(folder / spec["body"]["file"])
    rig = bpy.data.objects["Rig"]
    head = bpy.data.objects["Head"]
    for ob in parts:
        move(ob, figure if ob.name in {"Rig", "Body"} else face)
    for name, value in spec["restFace"].items():
        if name in head.data.shape_keys.key_blocks:
            head.data.shape_keys.key_blocks[name].value = value
    for name in ["Teeth", "Tongue"]:
        link_mouth(bpy.data.objects[name], head)

    hidden = 0
    for part in spec["parts"]:
        hidden |= int.from_bytes(base64.b64decode(part.get("hide", "")), "little")
        objects = load(folder / part["file"])
        arm = next(o for o in objects if o.type == 'ARMATURE')
        assert set(arm.data.bones.keys()) == set(rig.data.bones.keys()), part["file"]
        for ob in objects - {arm}:
            if ob.parent == arm:
                ob.parent = rig
            for mod in ob.modifiers:
                if mod.type == 'ARMATURE':
                    mod.object = rig
            move(ob, clothes)
        bpy.data.objects.remove(arm, do_unlink=True)
    for name in ["Body", "Head"]:
        skin = bpy.data.objects[name]
        hide_under_clothes(skin, hidden)
        bsdf = skin.active_material.node_tree.nodes["Principled BSDF"]
        bsdf.inputs["Roughness"].default_value = .58
        bsdf.inputs["Specular IOR Level"].default_value = .25
        bsdf.inputs["Subsurface Weight"].default_value = .045
        bsdf.inputs["Subsurface Scale"].default_value = .006
    for ob in bpy.context.scene.objects:
        ob.select_set(False)
    head.select_set(True)
    bpy.context.view_layer.objects.active = head
    rig.show_in_front = True
    rig.hide_set(True)
    bpy.context.view_layer.update()
    studio(bpy.data.objects["Eyes"])
    bpy.ops.file.pack_all()
    bpy.ops.outliner.orphans_purge(do_recursive=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(output), compress=True)


if __name__ == "__main__":
    directory, filename = sys.argv[sys.argv.index("--") + 1:]
    assemble(Path(directory), Path(filename))
