"""The game's poses as tools/pose_export.mjs wrote them, in the space the hair is grown in (Blender's: x to the
character's left, y backwards, z up; the build's rest pose)."""

import json
import struct

import numpy as np


def load(path):
    raw = open(path, "rb").read()
    size = struct.unpack("<I", raw[:4])[0]
    head = json.loads(raw[4 : 4 + size])
    at = 4 + size
    n = sum(m["indices"] for m in head["meshes"])
    index = np.frombuffer(raw, "<u4", n, at)
    at += 4 * n
    count = sum(m["points"] for m in head["meshes"])
    points = np.frombuffer(raw, "<f4", 3 * count * len(head["moments"]), at).reshape(len(head["moments"]), count, 3).astype(float)
    p = t = 0
    for mesh in head["meshes"]:
        mesh["span"] = (p, p + mesh["points"])
        mesh["triangles"] = index[t : t + mesh["indices"]].reshape(-1, 3).astype(int) + p
        p += mesh["points"]
        t += mesh["indices"]
    for m in head["moments"]:
        m["bones"] = {k: np.array(v).reshape(4, 4).T for k, v in m["bones"].items()}
    return head, points


def rest_bones(glb, names=("head", "neck_01", "spine_03", "upperarm_l", "upperarm_r")):
    """World matrices of bones in the rest pose, from an unoptimised GLB (glTF's axes)."""
    raw = open(glb, "rb").read()
    size = struct.unpack("<I", raw[12:16])[0]
    doc = json.loads(raw[20 : 20 + size])
    parent = {c: i for i, node in enumerate(doc["nodes"]) for c in node.get("children", [])}

    def local(node):
        if "matrix" in node:
            return np.array(node["matrix"]).reshape(4, 4).T
        x, y, z, w = node.get("rotation", [0, 0, 0, 1])
        M = np.eye(4)
        M[:3, :3] = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]) * np.array(node.get("scale", [1, 1, 1]))
        M[:3, 3] = node.get("translation", [0, 0, 0])
        return M

    out = {}
    for i, node in enumerate(doc["nodes"]):
        if node.get("name") in names:
            M, k = local(node), i
            while k in parent:
                k = parent[k]
                M = local(doc["nodes"][k]) @ M
            out[node["name"]] = M
    return out


def box(item):
    """A room box's eight corners (world, glTF's axes)."""
    from math import cos, sin
    turn, pitch = float(item.get("turn", 0.0)), float(item.get("pitch", 0.0))
    ry = np.array([[cos(turn), 0, sin(turn)], [0, 1, 0], [-sin(turn), 0, cos(turn)]])
    rx = np.array([[1, 0, 0], [0, cos(pitch), -sin(pitch)], [0, sin(pitch), cos(pitch)]])
    h = np.array(item["half"])
    return np.array([[sx, sy, sz] for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]) * h @ (ry @ rx).T + np.array(item["centre"])


def blender(p):
    p = np.asarray(p)
    return np.stack([p[..., 0], -p[..., 2], p[..., 1]], axis=-1)


def into(M, p):
    return p @ M[:3, :3].T + M[:3, 3]
