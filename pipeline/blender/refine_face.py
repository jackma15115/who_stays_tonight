"""A finishing sculpt on the dressed cast. Called by pipeline/tools/refine_face.mjs.

Work on Blender's actual Basis and shape keys. Send back only the edited channels:
re-exporting the rig changes the vertex IDs used by the clothing masks. Distances
in the brushes are millimetres; glTF axes here are right, up, towards the viewer.
"""
import json
import sys
from pathlib import Path

import bpy
import numpy as np


# eye size, share of lid travel at rest, jaw breadth, cheek pad, chin lift,
# half-width added at the mouth, upper lip setback. Keep each sitter's silhouette.
SCULPT = {
    "vivian":    (.878, .069, 4.7, 3.2, 2.8, 1.6, 2.0),
    "xiao_tang": (.900, .105, 3.3, 2.9, 2.7, 1.1, 1.9),
    "keke":      (.922, .015, 4.2, 2.7, 2.7, 0.5, 2.1),
    "wang_jie":  (.940, .060, 1.5, 2.0, 2.4, 0.6, 1.6),
    "a_jie":     (.930, .035, 3.5, 2.7, 2.9, 1.5, 1.3),
    "tony":      (.935, .095, 4.2, 2.1, 3.4, 1.0, 1.5),
    "lao_zhou":  (.965, .022, 0.3, 3.1, 2.4, 0.4, 0.9),
    "qiang_ge":  (.960, .038, 0.5, 2.1, 1.5, 0.5, 0.7),
}


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def falloff(x, centre, width):
    return np.exp(-0.5 * ((x - centre) / width) ** 2)


def read_vec(items, key):
    v = np.empty((len(items), 3), dtype=np.float32)
    items.foreach_get(key, v.ravel())
    return v[:, [0, 2, 1]] * [1, 1, -1]


def blender_coords(v):
    return np.ascontiguousarray(v[:, [0, 2, 1]] * [1, -1, 1], dtype=np.float32)


def ids(mesh):
    values = np.empty(len(mesh.vertices), dtype=np.float32)
    mesh.attributes["_VID"].data.foreach_get("value", values)
    return values.astype(int)


class Surface:
    """One surface across UV cuts, without joining lashes to lids by their shared _VID."""
    def __init__(self, mesh, points):
        unique, self.first, self.index = np.unique(
            np.round(points, 3), axis=0, return_index=True, return_inverse=True
        )
        self.index = self.index.ravel()
        faces = self.index[np.array([p.vertices[:] for p in mesh.polygons])]
        self.mesh = bpy.data.meshes.new("Sculpt surface")
        self.mesh.from_pydata(blender_coords(unique).tolist(), [], faces.tolist())
        self.mesh.update()
        edges = np.array([e.vertices[:] for e in self.mesh.edges])
        self.dst, self.src = np.concatenate((edges, edges[:, ::-1])).T
        self.count = np.bincount(self.dst, minlength=len(unique)).clip(min=1)

    def average(self, a):
        return np.column_stack([np.bincount(self.dst, col[self.src], minlength=len(a)) / self.count for col in a.T])

    def soften(self, p, mask, rounds):
        # Relax along the normal only. Ordinary smoothing slides painted landmarks.
        q = p[self.first].copy()
        n = read_vec(self.mesh.vertices, "normal")
        for _ in range(rounds):
            depth = np.sum((self.average(q) - q) * n, axis=1)
            q += n * (mask[self.first] * depth)[:, None]
        return (q - p[self.first])[self.index]

    def normals(self, p, softness, nose=None):
        self.mesh.vertices.foreach_set("co", blender_coords(p[self.first]).ravel())
        self.mesh.update()
        n = read_vec(self.mesh.vertices, "normal")
        # Leave the lip line and the rim of the lids crisp.
        n += (self.average(n) - n) * softness[self.first, None]
        if nose is not None:
            for _ in range(2):
                n += (self.average(n) - n) * nose[self.first, None]
        return (n / np.maximum(1e-8, np.linalg.norm(n, axis=1, keepdims=True)))[self.index]


def sculpt(who, folder, manifest):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(folder / "body.glb"), merge_vertices=False)
    head = bpy.data.objects["Head"].data
    eyes = bpy.data.objects["Eyes"].data
    keys = head.shape_keys.key_blocks
    vid = ids(head)
    seam = np.isin(vid, ids(bpy.data.objects["Body"].data))
    eye_size, droop, jaw, pad, lift, widen, setback = SCULPT[who]
    balls = read_vec(eyes.vertices, "co") * 1000
    half = balls[balls[:, 0] > 0]
    centre = (half.min(axis=0) + half.max(axis=0)) / 2
    origin = np.array([0, centre[1], centre[2]])
    radius = manifest["eyes"]["radius"] * 1000
    p = read_vec(keys[0].data, "co") * 1000 - origin
    surface = Surface(head, p)

    def landmark(index):
        return p[np.flatnonzero(vid == index)[0]]

    # MakeHuman hm08 landmarks. Scale the tools with this face, not the height of the actor.
    mx, my, mz = landmark(7192)  # left corner
    line = landmark(474)[1]
    tip = landmark(294)[1]
    chin = landmark(5162)[1]
    x, y, z = p.T
    ax = np.abs(x)
    side = np.sign(x)
    u = ax / centre[0]
    front = smooth(-54, -6, z)
    lower = (y - tip) / (chin - tip)
    eye_band = smooth(1.78, 1.05, np.sqrt(((ax - centre[0]) / radius) ** 2 +
                                          (y / radius) ** 2 + ((z - 11) / (1.65 * radius)) ** 2))
    mouth = falloff(ax, 0, mx * 1.03) * falloff(y, line, 11) * smooth(mz - 10, mz, z)
    under = falloff(u, 1.12, .55) * falloff(y, -.92 * radius, 12)
    cheek = falloff(u, 1.4, .58) * falloff(lower, .07, .45)
    nose = falloff(ax, 0, 14) * falloff(y, tip, 14)
    free = front * (1 - eye_band) * (1 - smooth(.12, .55, mouth))

    # Lose the hollow under the cheekbone and the hard ridge from nose to lip.
    # Keep the ear, the skull under the hair and every shared neck vertex fixed.
    softness = np.clip(.76 * cheek + .68 * under + .52 * nose + .43 * falloff(lower, .78, .42), 0, .92) * free
    shift = surface.soften(p, softness * .52, 5)
    jaw_area = falloff(lower, .66, .36) * smooth(0, .85, u) * smooth(2.12, 1.42, u)
    shift[:, 0] += side * jaw * jaw_area * front * (1 - .85 * smooth(0, .5, mouth))
    shift[:, 1] += lift * smooth(.57, 1.32, lower) * front
    shift[:, 2] += (pad * falloff(u, 1.09, .58) * falloff(lower, .28, .31) +
                    1.8 * under + 1.2 * falloff(lower, .83, .2) * falloff(u, .56, .35)) * free
    shift[:, 2] -= 2.3 * nose * smooth(25, 39, z)
    # A softer transition between the tip and the wings on the narrower noses.
    fine = smooth(-41, -30, tip)
    wing = falloff(ax, 10, 6) * falloff(y, tip - 5, 7) * smooth(15, 28, z)
    shift[:, 0] += side * (.53 + 1.42 * fine) * wing * smooth(0, 8, ax)
    shift[:, 1] -= fine * nose * smooth(16, 34, z) * 1.3
    shift[:, 2] += 1.1 * falloff(lower, .76, .11) * falloff(ax, 0, 15) * front

    # Un-purse the lips: bring the corners round the face, not up into a permanent smile.
    corners = falloff(ax, mx, 12) * falloff(y, my, 13) * smooth(mz - 12, mz, z) * smooth(0, mx, ax)
    shift[:, 0] += side * widen * corners
    shift[:, 1] -= (.235 + .053 * fine) * (y - line) * mouth + .58 * corners
    bow = falloff(ax, 0, 5) - .62 * falloff(ax, 9.5, 4.3)
    shift[:, 1] += (.7 + 1.41 * fine + .62 * bow) * mouth
    shift[:, 1] += .36 * side * corners
    shift[:, 2] += 1.35 * corners - setback * mouth * smooth(mz + 3, mz + 12, z)
    shift[:, 2] -= .85 * mouth * smooth(mz + 6, mz + 13, z)
    # Keep the teeth behind the slimmer upper lip, including while speaking.
    teeth_delta = np.array([0, .65 + 1.5 * fine, -setback - .9])

    # The eye, lid, liner and lash move together about the existing eye pivot.
    # Blend a little of the blink into Basis; subtract exactly that from its travel
    # so that a full blink still lands on the lower lid.
    def pivot(q):
        return np.column_stack((np.sign(q[:, 0]) * centre[0], np.zeros((len(q), 2))))

    scale = 1 + (eye_size - 1) * eye_band[:, None]
    shift += (p - pivot(p)) * (scale - 1)
    shift[:, 1] -= (.035 + .025 * fine) * (ax - centre[0]) * eye_band
    # Bring the brow and lid into one expression. Ease the inner end down to
    # avoid that permanently startled arch, keeping the two brows a little different.
    brow = falloff(y, radius * 1.17, 9.3) * falloff(u, 1, .91) * front * smooth(4, 14, y)
    shift[:, 0] -= side * 3.15 * brow * smooth(0, .55, u)
    shift[:, 1] += brow * (1.05 * falloff(u, 1.36, .27) - 2.6 + .67 * side)
    shift[:, 2] += .74 * brow
    shift[:, 2] += .74 * under * eye_band * smooth(-5, -12, y)
    rest = p + shift
    offsets = {k.name: (read_vec(k.data, "co") * 1000 - origin - p) * scale for k in list(keys)[1:]}
    # Locate the original lid edge before reshaping its arc. A point on a lash
    # can be higher but won't have the same travel from the open to the shut pose.
    opened, shut = manifest["eyes"]["lid"]
    r = radius * eye_size
    raw_blink = offsets["eyeBlinkLeft"][:, 1] + offsets["eyeBlinkRight"][:, 1]
    top = np.argmin(abs(y - opened * radius) + abs(raw_blink - (shut - opened) * r))

    # The original lip seal was for a much fuller mouth. Don't roll the whole
    # coloured area under the upper lip as it closes.
    offsets["mouthClose"] *= .66
    # A smile rolls the cheek towards the viewer; it doesn't just pull the lip
    # away from the centre. Don't move the corners beyond the cheek fold.
    for key, sign in [("mouthSmileLeft", 1), ("mouthSmileRight", -1)]:
        smile = offsets[key]
        smile[:, 0] *= 1 - .16 * corners
        smile[:, 1] *= 1 - .10 * corners
        smile[:, 2] += (2.25 * falloff(u, 1.1, .43) * falloff(y, -.95 * radius - 10, 12)
                        * smooth(-2, 12, z) * smooth(0, 12, sign * x))
    for name in ["eyeBlinkLeft", "eyeBlinkRight"]:
        rest += droop * offsets[name]
        offsets[name] *= 1 - droop
    # Round the flat lower rim and taper the upper lid towards the outside.
    # Evaluate the same field on the closed shape so the two lids still meet.
    def lid_arc(q):
        across = (np.abs(q[:, 0]) - centre[0]) / radius
        high = smooth(-radius * .31, .17 * radius, q[:, 1])
        bottom = 2.15 * falloff(across, -.65, .27) + 1.23 * falloff(across, .65, .3) - .6
        top = .31 * falloff(across, -.02, .38) - 1.79 * falloff(across, .78, .32)
        return (bottom + (top - bottom) * high) * eye_band

    arc = lid_arc(rest)
    for name, move in offsets.items():
        if name.startswith("eye"):
            move[:, 1] += lid_arc(rest + move) - arc
    rest[:, 1] += arc
    rest[seam] = p[seam]
    original_eyes = balls - origin
    new_eyes = pivot(original_eyes) + (original_eyes - pivot(original_eyes)) * eye_size
    eyes.vertices.foreach_set("co", blender_coords((new_eyes + origin) / 1000).ravel())
    eyes.update()
    for seq in [keys[0].data, head.vertices]:
        seq.foreach_set("co", blender_coords((rest + origin) / 1000).ravel())

    def write(name, array):
        np.asarray(array, dtype="<f4").tofile(folder / name)

    write("ids.bin", vid)
    write("head.bin", (rest - p) / 1000)
    write("eyes.bin", (new_eyes - original_eyes) / 1000)
    before = surface.normals(p, softness * 0)
    # Let the eye corner and nose bridge catch a continuous streak of light.
    bridge = falloff(ax, 9, 8) * falloff(y, tip * .4, 15) * smooth(8, 21, z)
    corner = falloff(u, .38, .15) * falloff(y, -4, 6) * smooth(5, 12, z)
    softness = np.maximum(softness, np.maximum(.78 * bridge, .74 * corner))
    ridge = .59 * falloff(ax, 0, 13) * falloff(y, tip * .78, 18) * smooth(10, 24, z)
    normal = surface.normals(rest, softness, ridge)
    normal[seam] = before[seam]
    write("normal.bin", normal - before)
    # The old export has positions only. A shut eye still catches the light as
    # if it were open. Bake the normal change into each pose as well.
    with (folder / "keys.bin").open("wb") as out:
        for name, move in offsets.items():
            keys[name].data.foreach_set("co", blender_coords((rest + move + origin) / 1000).ravel())
            bent = surface.normals(rest + move, softness, ridge)
            delta = (bent - normal) * .72
            delta[seam] = 0
            for v in (move / 1000, delta):
                np.asarray(v, dtype="<f4").tofile(out)
    head.update()
    bpy.data.meshes.remove(surface.mesh)
    active = offsets["eyeBlinkLeft"][:, 1] + offsets["eyeBlinkRight"][:, 1]
    info = {"radius": round(r / 1000, 6),
            "lid": [round(rest[top, 1] / r, 4), round((rest[top, 1] + active[top]) / r, 4)]}
    (folder / "sculpt.json").write_text(json.dumps({
        "eyes": info, "keys": list(offsets), "teeth": (teeth_delta / 1000).tolist(),
    }))
    print(who, "largest move: %.2f mm;" % np.max(np.linalg.norm(rest - p, axis=1)),
          np.count_nonzero(seam), "seam vertices pinned,", len(offsets), "poses")


if __name__ == "__main__":
    work = Path(sys.argv[sys.argv.index("--") + 1])
    spec = json.loads((work / "manifest.json").read_text(encoding="utf-8"))
    sculpt(spec["id"], work, spec)
