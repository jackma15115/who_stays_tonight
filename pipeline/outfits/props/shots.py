"""Cameras, lights and renders for the prop previews."""
import os
import math

import bpy
from mathutils import Vector


def camera(name="PropCam"):
    cam = bpy.data.objects.get(name)
    if cam is None:
        cam = bpy.data.objects.new(name, bpy.data.cameras.new(name))
        bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam
    return cam


def aim(cam, target, direction, distance, lens=70):
    """Put the camera `distance` from `target` along `direction` (from the target towards the camera)."""
    cam.data.lens = lens
    cam.data.clip_start = 0.01
    cam.location = Vector(target) + Vector(direction).normalized() * distance
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat("-Z", "Y").to_euler()


def frame_on(cam, objects, direction=(0.5, -1.0, 0.45), margin=1.35, lens=70):
    """Aim at some objects so that they fill the picture."""
    corners = [obj.matrix_world @ Vector(c) for obj in objects for c in obj.bound_box]
    low = Vector((min(c[i] for c in corners) for i in range(3)))
    high = Vector((max(c[i] for c in corners) for i in range(3)))
    radius = max((high - low).length / 2, 0.01)
    half = math.atan(min(cam.data.sensor_width, 36.0) / 2 / lens)
    aim(cam, (low + high) / 2, direction, radius * margin / math.tan(half), lens)


def studio():
    """Plain light for a prop on its own: a grey room, a key and a fill."""
    scene = bpy.context.scene
    world = scene.world or bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.2, 0.21, 0.23, 1.0)
    world.node_tree.nodes["Background"].inputs[1].default_value = 1.0
    for name, place, power in (("PropKey", (0.6, -0.9, 1.0), 2.5), ("PropFill", (-0.9, -0.4, 0.3), 0.8)):
        light = bpy.data.objects.new(name, bpy.data.lights.new(name, "SUN"))
        light.data.energy = power
        light.data.angle = 0.3
        scene.collection.objects.link(light)
        light.rotation_euler = (Vector((0, 0, 0)) - Vector(place)).to_track_quat("-Z", "Y").to_euler()


def render(path, size=(400, 400), samples=24):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    # always absolute: Blender takes a relative path from the root of a drive, not from the working folder
    # (that is how seven pictures once landed in C:\\captures instead of the project's captures folder)
    path = os.path.abspath(path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def export_glb(path, objects, rig=None):
    """Write objects to a GLB; with a rig, as skinned meshes on its bones (the way the character build writes garments)."""
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    if rig is not None:
        rig.select_set(True)
        bpy.context.view_layer.objects.active = rig
    else:
        bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.export_scene.gltf(
        filepath=os.path.abspath(path), export_format="GLB", use_selection=True, export_apply=False, export_skins=rig is not None,
        export_all_influences=False, export_morph=False, export_attributes=True, export_animations=False,
        export_cameras=False, export_lights=False, export_yup=True, export_vertex_color="ACTIVE",
    )
