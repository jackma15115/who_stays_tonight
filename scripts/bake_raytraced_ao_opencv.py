#!/usr/bin/env python3
"""
Offline Raytraced Ambient Occlusion (Flat-BVH + KD-Tree Hemisphere Raycaster)
& OpenCV Multi-Scale Scharr/Sobel Normal + Micro-Roughness Baker
for "Overtime Liars / 凌晨甩锅局" (all 50 .glb assets in client/public/models/**/*.glb).

Pipeline per .glb asset:
  1. Reconstructs combined world-space triangle soup across the glTF 2.0 scene hierarchy.
  2. Builds a balanced Flat AABB BVH + scipy.spatial.cKDTree acceleration structure and shoots
     24 cosine-weighted Fibonacci-hemisphere Möller-Trumbore rays per vertex (plus multi-scale
     umbrella concavity) to capture eye sockets, nostrils, under-chin/collar crevices, hair
     lock undersides, blazer lapels, armpits, and finger gaps.
  3. Bakes UV-space raytraced AO + indirect warm-top / cool-bottom studio bounce into:
       - glTF 2.0 `material.occlusionTexture` (R-channel linear AO, G-channel micro-roughness, B=255)
       - Soft 0.35 cavity AO + indirect bounce multiplied into `baseColorTexture` in linear RGB
       - Per-vertex linear `COLOR_0` residual fallback whenever palette-swatch UVs collapse area
  4. Computes bilateral-filtered 3-octave Scharr/Sobel tangent-space normal maps via OpenCV (`cv2`,
     with automatic `scipy.ndimage` + `PIL`/zlib fallback) and embeds 4-byte-aligned PNG bufferViews
     while preserving 100% of rig nodes (`HeadMount`, `LeftArm`, `RightArm`) and QA invariants.
"""

from __future__ import annotations

import argparse
import io
import json
import math
import pathlib
import struct
import time
import zlib
from typing import Any

import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import cKDTree

try:
    import cv2  # type: ignore

    HAS_CV2 = True
except Exception:
    cv2 = None  # type: ignore
    HAS_CV2 = False

try:
    from PIL import Image  # type: ignore

    HAS_PIL = True
except Exception:
    Image = None  # type: ignore
    HAS_PIL = False


PROJECT_ROOT = pathlib.Path(__file__).resolve().parent.parent
DEFAULT_MODELS_DIR = PROJECT_ROOT / "client" / "public" / "models"

GLB_MAGIC = 0x46546C67  # 'glTF'
CHUNK_JSON = 0x4E4F534A  # 'JSON'
CHUNK_BIN = 0x004E4942   # 'BIN\0'
PNG_SIG = b"\x89PNG\r\n\x1a\n"
BAKE_STAMP_KEY = "overtimeRaytracedAoOpenCvV1"

COMPONENT_DTYPE: dict[int, Any] = {
    5120: np.int8,
    5121: np.uint8,
    5122: np.int16,
    5123: np.uint16,
    5125: np.uint32,
    5126: np.float32,
}

TYPE_NUM_COMPONENTS: dict[str, int] = {
    "SCALAR": 1,
    "VEC2": 2,
    "VEC3": 3,
    "VEC4": 4,
    "MAT2": 4,
    "MAT3": 9,
    "MAT4": 16,
}


# ============================================================================
# PNG Decode / Encode & OpenCV / SciPy Image Filtering Helpers
# ============================================================================

def _pure_python_encode_png(img: np.ndarray) -> bytes:
    """Zero-dependency RFC-2083 PNG encoder fallback (RGB or RGBA uint8)."""
    arr = np.ascontiguousarray(img, dtype=np.uint8)
    h, w, c = arr.shape
    color_type = 6 if c == 4 else 2

    def make_chunk(chunk_type: bytes, payload: bytes) -> bytes:
        crc = zlib.crc32(chunk_type)
        crc = zlib.crc32(payload, crc) & 0xFFFFFFFF
        return struct.pack(">I", len(payload)) + chunk_type + payload + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, color_type, 0, 0, 0)
    filter_col = np.zeros((h, 1), dtype=np.uint8)
    scanlines = np.hstack([filter_col, arr.reshape(h, w * c)]).tobytes()
    idat = zlib.compress(scanlines, level=6)
    return PNG_SIG + make_chunk(b"IHDR", ihdr) + make_chunk(b"IDAT", idat) + make_chunk(b"IEND", b"")


def _pure_python_decode_png_rgba(png_bytes: bytes) -> np.ndarray:
    """Minimal pure-Python 8-bit PNG decoder fallback."""
    if not png_bytes.startswith(PNG_SIG):
        raise ValueError("Invalid PNG signature")
    pos = 8
    w = h = bit_depth = color_type = 0
    idat_parts: list[bytes] = []
    plte: np.ndarray | None = None

    while pos + 8 <= len(png_bytes):
        length = struct.unpack_from(">I", png_bytes, pos)[0]
        ctype = png_bytes[pos + 4 : pos + 8]
        chunk_data = png_bytes[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if ctype == b"IHDR":
            w, h, bit_depth, color_type, _, _, _ = struct.unpack(">IIBBBBB", chunk_data)
        elif ctype == b"PLTE":
            plte = np.frombuffer(chunk_data, dtype=np.uint8).reshape(-1, 3)
        elif ctype == b"IDAT":
            idat_parts.append(chunk_data)
        elif ctype == b"IEND":
            break

    if bit_depth != 8:
        raise ValueError(f"Unsupported PNG bit depth in pure fallback: {bit_depth}")

    channels_map = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}
    bpp = channels_map[color_type]
    stride = w * bpp
    raw = zlib.decompress(b"".join(idat_parts))

    out = np.zeros((h, stride), dtype=np.uint8)
    idx = 0
    for r in range(h):
        ftype = raw[idx]
        idx += 1
        row = np.frombuffer(raw[idx : idx + stride], dtype=np.uint8).astype(np.int32).copy()
        idx += stride
        if ftype == 1:  # Sub
            for x in range(bpp, stride):
                row[x] = (row[x] + row[x - bpp]) & 0xFF
        elif ftype == 2 and r > 0:  # Up
            row = (row + out[r - 1].astype(np.int32)) & 0xFF
        elif ftype == 3:  # Average
            prev_row = out[r - 1].astype(np.int32) if r > 0 else np.zeros(stride, dtype=np.int32)
            for x in range(stride):
                left = row[x - bpp] if x >= bpp else 0
                row[x] = (row[x] + ((left + prev_row[x]) >> 1)) & 0xFF
        elif ftype == 4:  # Paeth
            prev_row = out[r - 1].astype(np.int32) if r > 0 else np.zeros(stride, dtype=np.int32)
            for x in range(stride):
                a = row[x - bpp] if x >= bpp else 0
                b = prev_row[x]
                c = prev_row[x - bpp] if (x >= bpp and r > 0) else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                row[x] = (row[x] + pr) & 0xFF
        out[r] = row.astype(np.uint8)

    img = out.reshape(h, w, bpp)
    if color_type == 6:
        return img
    if color_type == 2:
        alpha = np.full((h, w, 1), 255, dtype=np.uint8)
        return np.concatenate([img, alpha], axis=2)
    if color_type == 0:
        alpha = np.full((h, w, 1), 255, dtype=np.uint8)
        return np.concatenate([img, img, img, alpha], axis=2)
    if color_type == 4:
        return np.concatenate([img[:, :, :1], img[:, :, :1], img[:, :, :1], img[:, :, 1:2]], axis=2)
    if color_type == 3 and plte is not None:
        rgb = plte[img[:, :, 0]]
        alpha = np.full((h, w, 1), 255, dtype=np.uint8)
        return np.concatenate([rgb, alpha], axis=2)
    raise ValueError(f"Unsupported PNG color_type={color_type}")


def decode_png_rgba(png_bytes: bytes) -> np.ndarray:
    """Decode PNG bytes into an (H, W, 4) RGBA uint8 array."""
    if HAS_CV2:
        buf = np.frombuffer(png_bytes, dtype=np.uint8)
        arr = cv2.imdecode(buf, cv2.IMREAD_UNCHANGED)
        if arr is not None:
            if arr.dtype == np.uint16:
                arr = (arr >> 8).astype(np.uint8)
            if arr.ndim == 2:
                return cv2.cvtColor(arr, cv2.COLOR_GRAY2RGBA)
            if arr.shape[2] == 3:
                return cv2.cvtColor(arr, cv2.COLOR_BGR2RGBA)
            if arr.shape[2] == 4:
                return cv2.cvtColor(arr, cv2.COLOR_BGRA2RGBA)

    if HAS_PIL:
        with Image.open(io.BytesIO(png_bytes)) as im:
            return np.asarray(im.convert("RGBA"), dtype=np.uint8).copy()

    return _pure_python_decode_png_rgba(png_bytes)


def encode_png(img_rgb_or_rgba: np.ndarray) -> bytes:
    """Encode an (H, W, 3) RGB or (H, W, 4) RGBA uint8 array into valid PNG bytes."""
    arr = np.ascontiguousarray(img_rgb_or_rgba, dtype=np.uint8)
    if HAS_CV2:
        if arr.shape[2] == 4:
            bgr = cv2.cvtColor(arr, cv2.COLOR_RGBA2BGRA)
        else:
            bgr = cv2.cvtColor(arr, cv2.COLOR_RGB2BGR)
        ok, enc = cv2.imencode(".png", bgr, [cv2.IMWRITE_PNG_COMPRESSION, 6])
        if ok:
            out = enc.tobytes()
            if out.startswith(PNG_SIG):
                return out

    if HAS_PIL:
        mode = "RGBA" if arr.shape[2] == 4 else "RGB"
        bio = io.BytesIO()
        Image.fromarray(arr, mode=mode).save(bio, format="PNG", compress_level=6)
        out = bio.getvalue()
        if out.startswith(PNG_SIG):
            return out

    return _pure_python_encode_png(arr)


def resize_rgba(img_rgba: np.ndarray, target_w: int, target_h: int, nearest: bool = False) -> np.ndarray:
    h, w = img_rgba.shape[:2]
    if w == target_w and h == target_h:
        return img_rgba
    if HAS_CV2:
        interp = cv2.INTER_NEAREST if nearest else cv2.INTER_CUBIC
        return cv2.resize(img_rgba, (target_w, target_h), interpolation=interp)
    if HAS_PIL:
        resample = Image.Resampling.NEAREST if nearest else Image.Resampling.BICUBIC
        return np.asarray(
            Image.fromarray(img_rgba, mode="RGBA").resize((target_w, target_h), resample=resample),
            dtype=np.uint8,
        )
    yi = (np.linspace(0, h - 1, target_h)).astype(np.int32)
    xi = (np.linspace(0, w - 1, target_w)).astype(np.int32)
    return img_rgba[yi[:, None], xi[None, :]]


def srgb_to_linear(x: np.ndarray) -> np.ndarray:
    x = np.clip(x, 0.0, 1.0)
    return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)


def linear_to_srgb(x: np.ndarray) -> np.ndarray:
    x = np.clip(x, 0.0, 1.0)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * (np.maximum(x, 0.0) ** (1.0 / 2.4)) - 0.055)


# ============================================================================
# glTF 2.0 Binary Accessor, Hierarchy & Packing Utilities
# ============================================================================

def read_glb(path: pathlib.Path) -> tuple[dict[str, Any], bytearray]:
    raw = path.read_bytes()
    if len(raw) < 20:
        raise ValueError(f"{path}: GLB file too small ({len(raw)} bytes)")
    magic, version, declared_len = struct.unpack_from("<III", raw, 0)
    if magic != GLB_MAGIC or version != 2:
        raise ValueError(f"{path}: Invalid GLB header magic=0x{magic:08X} version={version}")
    if declared_len != len(raw):
        raise ValueError(f"{path}: Declared length {declared_len} != actual {len(raw)}")

    offset = 12
    gltf: dict[str, Any] | None = None
    bin_chunk = b""
    while offset + 8 <= len(raw):
        chunk_len, chunk_type = struct.unpack_from("<II", raw, offset)
        start = offset + 8
        end = start + chunk_len
        payload = raw[start:end]
        if chunk_type == CHUNK_JSON:
            gltf = json.loads(payload.decode("utf-8"))
        elif chunk_type == CHUNK_BIN:
            bin_chunk = payload
        offset = end

    if gltf is None:
        raise ValueError(f"{path}: Missing JSON chunk")

    bin_buf = bytearray(bin_chunk)
    while len(bin_buf) % 4 != 0:
        bin_buf.append(0)
    return gltf, bin_buf


def pack_glb(gltf: dict[str, Any], bin_buf: bytearray) -> bytes:
    """Compact & 4-byte-align all referenced bufferViews and serialize a spec-valid glTF 2.0 .glb."""
    buffer_views = gltf.get("bufferViews", [])

    compacted_bin = bytearray()
    for bv in buffer_views:
        old_off = int(bv.get("byteOffset", 0))
        old_len = int(bv.get("byteLength", 0))
        slice_bytes = bytes(bin_buf[old_off : old_off + old_len])

        while len(compacted_bin) % 8 != 0:
            compacted_bin.append(0)
        bv["byteOffset"] = len(compacted_bin)
        bv["byteLength"] = len(slice_bytes)
        compacted_bin.extend(slice_bytes)

    while len(compacted_bin) % 4 != 0:
        compacted_bin.append(0)

    if "buffers" not in gltf or not gltf["buffers"]:
        gltf["buffers"] = [{"byteLength": len(compacted_bin)}]
    else:
        gltf["buffers"][0]["byteLength"] = len(compacted_bin)

    json_raw = json.dumps(gltf, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    json_pad = (4 - (len(json_raw) % 4)) % 4
    json_padded = json_raw + (b" " * json_pad)

    total_len = 12 + 8 + len(json_padded) + 8 + len(compacted_bin)
    header = struct.pack("<III", GLB_MAGIC, 2, total_len)
    chunk0 = struct.pack("<II", len(json_padded), CHUNK_JSON) + json_padded
    chunk1 = struct.pack("<II", len(compacted_bin), CHUNK_BIN) + bytes(compacted_bin)
    return header + chunk0 + chunk1


def append_buffer_view(
    gltf: dict[str, Any],
    bin_buf: bytearray,
    payload: bytes,
    target: int | None = None,
) -> int:
    while len(bin_buf) % 4 != 0:
        bin_buf.append(0)
    bo = len(bin_buf)
    bl = len(payload)
    bin_buf.extend(payload)
    while len(bin_buf) % 4 != 0:
        bin_buf.append(0)

    bv: dict[str, Any] = {
        "buffer": 0,
        "byteOffset": bo,
        "byteLength": bl,
    }
    if target is not None:
        bv["target"] = target
    gltf.setdefault("bufferViews", []).append(bv)
    return len(gltf["bufferViews"]) - 1


def append_float_accessor(
    gltf: dict[str, Any],
    bin_buf: bytearray,
    arr: np.ndarray,
    acc_type: str,
) -> int:
    arr_f32 = np.ascontiguousarray(arr, dtype="<f4")
    bv_idx = append_buffer_view(gltf, bin_buf, arr_f32.tobytes(), target=34962)
    flat = arr_f32.reshape(len(arr_f32), -1)
    acc: dict[str, Any] = {
        "bufferView": bv_idx,
        "byteOffset": 0,
        "componentType": 5126,
        "count": int(arr_f32.shape[0]),
        "type": acc_type,
        "min": [float(v) for v in flat.min(axis=0)],
        "max": [float(v) for v in flat.max(axis=0)],
    }
    gltf.setdefault("accessors", []).append(acc)
    return len(gltf["accessors"]) - 1


def ensure_default_sampler(gltf: dict[str, Any]) -> int:
    samplers = gltf.setdefault("samplers", [])
    if not samplers:
        samplers.append(
            {
                "magFilter": 9729,  # LINEAR
                "minFilter": 9987,  # LINEAR_MIPMAP_LINEAR
                "wrapS": 10497,     # REPEAT
                "wrapT": 10497,     # REPEAT
            }
        )
    return 0


def append_png_texture(
    gltf: dict[str, Any],
    bin_buf: bytearray,
    png_bytes: bytes,
    name: str,
) -> int:
    if not png_bytes.startswith(PNG_SIG):
        raise ValueError(f"Generated texture {name} is not a valid PNG")
    sampler_idx = ensure_default_sampler(gltf)
    bv_idx = append_buffer_view(gltf, bin_buf, png_bytes, target=None)
    img_entry = {
        "bufferView": bv_idx,
        "mimeType": "image/png",
        "name": name,
    }
    gltf.setdefault("images", []).append(img_entry)
    img_idx = len(gltf["images"]) - 1

    tex_entry = {
        "sampler": sampler_idx,
        "source": img_idx,
        "name": name,
    }
    gltf.setdefault("textures", []).append(tex_entry)
    return len(gltf["textures"]) - 1


def read_accessor(gltf: dict[str, Any], bin_buf: bytearray, acc_idx: int) -> np.ndarray:
    acc = gltf["accessors"][acc_idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    comp_type = int(acc["componentType"])
    dtype = np.dtype(COMPONENT_DTYPE[comp_type]).newbyteorder("<")
    n_comp = TYPE_NUM_COMPONENTS[acc["type"]]
    count = int(acc["count"])
    if count <= 0:
        return np.zeros((0, n_comp), dtype=dtype)

    base_offset = int(bv.get("byteOffset", 0)) + int(acc.get("byteOffset", 0))
    item_bytes = dtype.itemsize * n_comp
    stride = int(bv.get("byteStride", 0)) or item_bytes

    if stride == item_bytes:
        out = np.frombuffer(bin_buf, dtype=dtype, count=count * n_comp, offset=base_offset)
        arr = out.reshape(count, n_comp).copy()
    else:
        span_bytes = stride * (count - 1) + item_bytes
        raw_span = memoryview(bin_buf)[base_offset : base_offset + span_bytes]
        strided = np.ndarray(
            shape=(count, n_comp),
            dtype=dtype,
            buffer=raw_span,
            strides=(stride, dtype.itemsize),
        )
        arr = strided.copy()

    if acc.get("normalized", False) and comp_type != 5126:
        arr_f = arr.astype(np.float32)
        if comp_type == 5121:
            arr_f /= 255.0
        elif comp_type == 5123:
            arr_f /= 65535.0
        elif comp_type == 5120:
            arr_f = np.maximum(arr_f / 127.0, -1.0)
        elif comp_type == 5122:
            arr_f = np.maximum(arr_f / 32767.0, -1.0)
        return arr_f

    return arr


def node_local_matrix(node: dict[str, Any]) -> np.ndarray:
    if "matrix" in node:
        return np.array(node["matrix"], dtype=np.float64).reshape((4, 4), order="F")

    t = np.array(node.get("translation", [0.0, 0.0, 0.0]), dtype=np.float64)
    q = np.array(node.get("rotation", [0.0, 0.0, 0.0, 1.0]), dtype=np.float64)
    s = np.array(node.get("scale", [1.0, 1.0, 1.0]), dtype=np.float64)

    qn = float(np.linalg.norm(q))
    if qn > 1e-12:
        q /= qn
    x, y, z, w = q

    rot = np.array(
        [
            [1.0 - 2.0 * (y * y + z * z), 2.0 * (x * y - z * w), 2.0 * (x * z + y * w)],
            [2.0 * (x * y + z * w), 1.0 - 2.0 * (x * x + z * z), 2.0 * (y * z - x * w)],
            [2.0 * (x * z - y * w), 2.0 * (y * z + x * w), 1.0 - 2.0 * (x * x + y * y)],
        ],
        dtype=np.float64,
    )

    mat = np.eye(4, dtype=np.float64)
    mat[:3, :3] = rot * s[None, :]
    mat[:3, 3] = t
    return mat


def collect_mesh_instances(gltf: dict[str, Any]) -> list[tuple[int, np.ndarray]]:
    nodes = gltf.get("nodes", [])
    if not nodes:
        return [(m_idx, np.eye(4, dtype=np.float64)) for m_idx in range(len(gltf.get("meshes", [])))]

    child_set: set[int] = set()
    for n in nodes:
        for c in n.get("children", []):
            child_set.add(int(c))

    scenes = gltf.get("scenes", [])
    scene_idx = int(gltf.get("scene", 0))
    if scenes and 0 <= scene_idx < len(scenes):
        roots = [int(i) for i in scenes[scene_idx].get("nodes", [])]
    else:
        roots = [i for i in range(len(nodes)) if i not in child_set]

    for i in range(len(nodes)):
        if i not in child_set and i not in roots:
            roots.append(i)

    instances: list[tuple[int, np.ndarray]] = []
    visited: set[int] = set()

    def dfs(n_idx: int, parent_world: np.ndarray) -> None:
        if n_idx in visited or not (0 <= n_idx < len(nodes)):
            return
        visited.add(n_idx)
        node = nodes[n_idx]
        world = parent_world @ node_local_matrix(node)
        if "mesh" in node:
            instances.append((int(node["mesh"]), world))
        for c_idx in node.get("children", []):
            dfs(int(c_idx), world)

    ident = np.eye(4, dtype=np.float64)
    for r in roots:
        dfs(r, ident)

    seen_meshes = {m for m, _ in instances}
    for m_idx in range(len(gltf.get("meshes", []))):
        if m_idx not in seen_meshes:
            instances.append((m_idx, ident))

    return instances


def compute_smooth_normals(pos: np.ndarray, tris: np.ndarray) -> np.ndarray:
    nrm = np.zeros_like(pos, dtype=np.float32)
    if len(tris) > 0:
        v0 = pos[tris[:, 0]]
        v1 = pos[tris[:, 1]]
        v2 = pos[tris[:, 2]]
        fn = np.cross(v1 - v0, v2 - v0)
        np.add.at(nrm, tris[:, 0], fn)
        np.add.at(nrm, tris[:, 1], fn)
        np.add.at(nrm, tris[:, 2], fn)
    lengths = np.linalg.norm(nrm, axis=1, keepdims=True)
    nrm = np.where(lengths > 1e-8, nrm / np.maximum(lengths, 1e-8), np.array([0.0, 1.0, 0.0], dtype=np.float32))
    return nrm


def synthesize_box_uvs(pos: np.ndarray, nrm: np.ndarray) -> np.ndarray:
    bmin = pos.min(axis=0)
    span = np.maximum(pos.max(axis=0) - bmin, 1e-4)
    norm_p = (pos - bmin) / span
    an = np.abs(nrm)
    dom = np.argmax(an, axis=1)
    uv = np.zeros((len(pos), 2), dtype=np.float32)

    mx = dom == 0
    my = dom == 1
    mz = dom == 2
    uv[mx, 0] = norm_p[mx, 2]
    uv[mx, 1] = 1.0 - norm_p[mx, 1]
    uv[my, 0] = norm_p[my, 0]
    uv[my, 1] = norm_p[my, 2]
    uv[mz, 0] = norm_p[mz, 0]
    uv[mz, 1] = 1.0 - norm_p[mz, 1]
    return np.clip(uv * 0.92 + 0.04, 0.0, 1.0).astype(np.float32)


# ============================================================================
# Offline Flat-BVH + KD-Tree Hemisphere Raytraced Ambient Occlusion
# ============================================================================

class FlatTriangleBVH:
    """
    Balanced Median-Split Flat AABB BVH for vectorized NumPy ray-triangle occlusion.
    Evaluates thousands of rays simultaneously against compact fixed-arity leaf boxes
    using vectorized slab tests + exact Möller-Trumbore triangle intersections.
    """

    def __init__(self, tri_verts: np.ndarray) -> None:
        num_tris = int(len(tri_verts))
        self.empty = num_tris == 0
        if self.empty:
            return

        centroids = tri_verts.mean(axis=1)
        depth = max(0, min(8, int(math.floor(math.log2(max(1.0, num_tris / 32.0))))))

        leaves_indices: list[np.ndarray] = []

        def split_node(idxs: np.ndarray, lvl: int) -> None:
            if lvl >= depth or len(idxs) <= 16:
                leaves_indices.append(idxs)
                return
            pts = centroids[idxs]
            extents = pts.max(axis=0) - pts.min(axis=0)
            axis = int(np.argmax(extents))
            mid = len(idxs) // 2
            part = np.argpartition(pts[:, axis], mid)
            split_node(idxs[part[:mid]], lvl + 1)
            split_node(idxs[part[mid:]], lvl + 1)

        split_node(np.arange(num_tris, dtype=np.int32), 0)

        num_leaves = len(leaves_indices)
        max_k = max(len(x) for x in leaves_indices)

        padded = np.zeros((num_leaves, max_k), dtype=np.int32)
        for li, arr in enumerate(leaves_indices):
            padded[li, : len(arr)] = arr
            if len(arr) < max_k:
                padded[li, len(arr) :] = arr[0]

        leaf_tris = tri_verts[padded]  # (L, K, 3, 3)
        self.v0 = np.ascontiguousarray(leaf_tris[:, :, 0, :], dtype=np.float32)
        self.e1 = np.ascontiguousarray(leaf_tris[:, :, 1, :] - self.v0, dtype=np.float32)
        self.e2 = np.ascontiguousarray(leaf_tris[:, :, 2, :] - self.v0, dtype=np.float32)
        self.leaf_bmin = np.ascontiguousarray(leaf_tris.min(axis=(1, 2)) - 1e-5, dtype=np.float32)
        self.leaf_bmax = np.ascontiguousarray(leaf_tris.max(axis=(1, 2)) + 1e-5, dtype=np.float32)

    def trace_min_distance(
        self,
        ray_origins: np.ndarray,
        ray_dirs: np.ndarray,
        t_min: float,
        t_max: float,
        ray_batch_size: int = 3072,
        pair_batch_size: int = 8192,
    ) -> np.ndarray:
        num_rays = int(len(ray_origins))
        hit_dist = np.full(num_rays, t_max, dtype=np.float32)
        if self.empty or num_rays == 0:
            return hit_dist

        bmin = self.leaf_bmin[None, :, :]  # (1, L, 3)
        bmax = self.leaf_bmax[None, :, :]  # (1, L, 3)

        for r0 in range(0, num_rays, ray_batch_size):
            r1 = min(num_rays, r0 + ray_batch_size)
            orig_b = ray_origins[r0:r1]  # (B, 3)
            dir_b = ray_dirs[r0:r1]      # (B, 3)

            safe_dir = np.where(
                np.abs(dir_b) < 1e-7,
                np.where(dir_b >= 0.0, 1e-7, -1e-7),
                dir_b,
            ).astype(np.float32)
            inv_dir = 1.0 / safe_dir

            t1 = (bmin - orig_b[:, None, :]) * inv_dir[:, None, :]
            t2 = (bmax - orig_b[:, None, :]) * inv_dir[:, None, :]

            tmin_box = np.maximum(
                np.maximum(np.minimum(t1[:, :, 0], t2[:, :, 0]), np.minimum(t1[:, :, 1], t2[:, :, 1])),
                np.minimum(t1[:, :, 2], t2[:, :, 2]),
            )
            tmax_box = np.minimum(
                np.minimum(np.maximum(t1[:, :, 0], t2[:, :, 0]), np.maximum(t1[:, :, 1], t2[:, :, 1])),
                np.maximum(t1[:, :, 2], t2[:, :, 2]),
            )

            hit_mask = (tmax_box >= np.maximum(tmin_box, t_min)) & (tmin_box <= t_max)
            ray_idx_local, leaf_idx = np.nonzero(hit_mask)
            if len(ray_idx_local) == 0:
                continue

            batch_min = np.full(r1 - r0, t_max, dtype=np.float32)

            for p0 in range(0, len(ray_idx_local), pair_batch_size):
                p1 = min(len(ray_idx_local), p0 + pair_batch_size)
                ri = ray_idx_local[p0:p1]
                li = leaf_idx[p0:p1]

                o = orig_b[ri]       # (P, 3)
                d = dir_b[ri]        # (P, 3)
                v0 = self.v0[li]     # (P, K, 3)
                e1 = self.e1[li]     # (P, K, 3)
                e2 = self.e2[li]     # (P, K, 3)

                h = np.cross(d[:, None, :], e2)
                a = np.einsum("pki,pki->pk", e1, h)
                valid = np.abs(a) > 1e-8
                safe_a = np.where(valid, a, 1.0)
                inv_a = 1.0 / safe_a

                s = o[:, None, :] - v0
                u_bary = np.einsum("pki,pki->pk", s, h) * inv_a
                valid &= (u_bary >= 0.0) & (u_bary <= 1.0)

                q = np.cross(s, e1)
                v_bary = np.einsum("pi,pki->pk", d, q) * inv_a
                valid &= (v_bary >= 0.0) & ((u_bary + v_bary) <= 1.0)

                t_tri = np.einsum("pki,pki->pk", e2, q) * inv_a
                valid &= (t_tri > t_min) & (t_tri < t_max)

                pair_t = np.where(valid, t_tri, t_max).min(axis=1)
                np.minimum.at(batch_min, ri, pair_t)

            hit_dist[r0:r1] = batch_min

        return hit_dist


def build_cosine_fibonacci_hemisphere(num_rays: int = 24) -> np.ndarray:
    """
    Cosine-weighted Fibonacci hemisphere samples (Malley's disk projection)
    clamped slightly away from 90° grazing horizon to eliminate low-poly terminator facets.
    """
    idx = np.arange(num_rays, dtype=np.float32)
    golden_angle = math.pi * (3.0 - math.sqrt(5.0))
    phi = idx * golden_angle
    r = np.sqrt((idx + 0.5) / float(num_rays)) * 0.90
    x = r * np.cos(phi)
    y = r * np.sin(phi)
    z = np.sqrt(np.maximum(0.0, 1.0 - r * r))
    return np.stack([x, y, z], axis=1).astype(np.float32)


def compute_raytraced_vertex_ao(
    world_pos: np.ndarray,
    world_nrm: np.ndarray,
    world_tris: np.ndarray,
    num_rays: int = 24,
) -> tuple[np.ndarray, np.ndarray]:
    """
    Computes per-vertex offline raytraced ambient occlusion + world-space upward normal factor
    for the combined triangle soup of a .glb asset.
    """
    num_verts = int(len(world_pos))
    if num_verts == 0:
        return np.ones(0, dtype=np.float32), np.ones(0, dtype=np.float32)

    bmin = world_pos.min(axis=0)
    bmax = world_pos.max(axis=0)
    bbox_diag = float(max(np.linalg.norm(bmax - bmin), 1e-3))

    ao_radius = 0.28 * bbox_diag
    orig_eps = 2.0e-3 * bbox_diag
    t_min = 3.2e-3 * bbox_diag

    tri_verts = world_pos[world_tris] if len(world_tris) > 0 else np.zeros((0, 3, 3), dtype=np.float32)
    bvh = FlatTriangleBVH(tri_verts)

    n = world_nrm / np.maximum(np.linalg.norm(world_nrm, axis=1, keepdims=True), 1e-8)
    helper = np.where(
        np.abs(n[:, 1:2]) < 0.92,
        np.array([[0.0, 1.0, 0.0]], dtype=np.float32),
        np.array([[1.0, 0.0, 0.0]], dtype=np.float32),
    )
    tangent = np.cross(helper, n)
    tangent /= np.maximum(np.linalg.norm(tangent, axis=1, keepdims=True), 1e-8)
    bitangent = np.cross(n, tangent)

    hemi_local = build_cosine_fibonacci_hemisphere(num_rays)  # (R, 3)
    spin_hash = np.mod(
        world_pos[:, 0] * 12.9898 + world_pos[:, 1] * 78.233 + world_pos[:, 2] * 37.719,
        1.0,
    ) * (2.0 * math.pi)
    cs = np.cos(spin_hash).astype(np.float32)[:, None]
    sn = np.sin(spin_hash).astype(np.float32)[:, None]

    hx = hemi_local[None, :, 0]
    hy = hemi_local[None, :, 1]
    hz = hemi_local[None, :, 2]

    rx = cs * hx - sn * hy
    ry = sn * hx + cs * hy

    ray_dirs = (
        rx[:, :, None] * tangent[:, None, :]
        + ry[:, :, None] * bitangent[:, None, :]
        + hz[:, :, None] * n[:, None, :]
    ).astype(np.float32)
    ray_dirs /= np.maximum(np.linalg.norm(ray_dirs, axis=2, keepdims=True), 1e-8)

    ray_origs = np.broadcast_to(
        (world_pos + n * orig_eps)[:, None, :],
        (num_verts, num_rays, 3),
    ).reshape(-1, 3)

    hit_t = bvh.trace_min_distance(
        ray_origins=np.ascontiguousarray(ray_origs, dtype=np.float32),
        ray_dirs=np.ascontiguousarray(ray_dirs.reshape(-1, 3), dtype=np.float32),
        t_min=t_min,
        t_max=ao_radius,
    )

    occ = np.where(hit_t < ao_radius, (1.0 - hit_t / ao_radius) ** 1.30, 0.0)
    ao_ray = 1.0 - occ.reshape(num_verts, num_rays).mean(axis=1)

    concavity = np.zeros(num_verts, dtype=np.float32)
    if num_verts >= 8:
        k_nn = min(14, num_verts)
        tree = cKDTree(world_pos)
        dists, nn_idx = tree.query(world_pos, k=k_nn)
        if k_nn > 1:
            local_radius = 0.045 * bbox_diag
            nbr_pos = world_pos[nn_idx[:, 1:]]
            nbr_w = np.exp(-((dists[:, 1:] / max(local_radius, 1e-5)) ** 2)).astype(np.float32)
            w_sum = np.maximum(nbr_w.sum(axis=1, keepdims=True), 1e-6)
            nbr_mean = (nbr_pos * nbr_w[:, :, None]).sum(axis=1) / w_sum
            umbrella = nbr_mean - world_pos
            inward = np.einsum("vi,vi->v", umbrella, n)
            concavity = np.clip(inward / (0.024 * bbox_diag), 0.0, 1.0)

    ao_combined = np.clip(ao_ray * (1.0 - 0.28 * concavity), 0.14, 1.0).astype(np.float32)

    if len(world_tris) > 0:
        adj_sum = np.zeros(num_verts, dtype=np.float32)
        adj_cnt = np.zeros(num_verts, dtype=np.float32)
        for a_col, b_col in ((0, 1), (1, 2), (2, 0)):
            ia = world_tris[:, a_col]
            ib = world_tris[:, b_col]
            np.add.at(adj_sum, ia, ao_combined[ib])
            np.add.at(adj_cnt, ia, 1.0)
            np.add.at(adj_sum, ib, ao_combined[ia])
            np.add.at(adj_cnt, ib, 1.0)
        has_nbr = adj_cnt > 0
        nbr_avg = np.where(has_nbr, adj_sum / np.maximum(adj_cnt, 1.0), ao_combined)
        ao_combined = np.where(has_nbr, 0.76 * ao_combined + 0.24 * nbr_avg, ao_combined)

    y_span = max(float(bmax[1] - bmin[1]), 1e-4)
    y_norm = np.clip((world_pos[:, 1] - bmin[1]) / y_span, 0.0, 1.0)
    up_factor = np.clip(0.68 * (0.5 + 0.5 * n[:, 1]) + 0.32 * y_norm, 0.0, 1.0).astype(np.float32)

    return ao_combined, up_factor


# ============================================================================
# UV-Space Barycentric Rasterization, Gutter Dilation & OpenCV Normal Baking
# ============================================================================

def wrap_gltf_uv(uv: np.ndarray) -> np.ndarray:
    """Wrap glTF REPEAT UVs into [0, 1], keeping exact 1.0 borders on 1.0."""
    wrapped = np.mod(uv, 1.0)
    on_one = (uv > 0.9999) & (np.abs(wrapped) < 1e-5)
    return np.where(on_one, 1.0, wrapped).astype(np.float32)


def rasterize_uv_maps(
    uvs: np.ndarray,
    tris: np.ndarray,
    vert_ao: np.ndarray,
    vert_up: np.ndarray,
    width: int,
    height: int,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Rasterizes per-vertex (AO, UpFactor) onto a (height, width) glTF UV map
    (glTF convention: u=0..1 left-to-right, v=0..1 top-to-bottom), followed by
    7-pixel nearest-valid gutter dilation to eliminate UV seam bleeding.
    """
    ao_accum = np.zeros((height, width), dtype=np.float32)
    up_accum = np.zeros((height, width), dtype=np.float32)
    w_accum = np.zeros((height, width), dtype=np.float32)

    if len(tris) == 0 or len(uvs) == 0:
        return (
            np.ones((height, width), dtype=np.float32),
            np.full((height, width), 0.65, dtype=np.float32),
            np.zeros((height, width), dtype=bool),
        )

    uv_w = wrap_gltf_uv(uvs)
    px = uv_w[:, 0] * (width - 1)
    py = uv_w[:, 1] * (height - 1)

    t0, t1, t2 = tris[:, 0], tris[:, 1], tris[:, 2]
    x0, y0 = px[t0], py[t0]
    x1, y1 = px[t1], py[t1]
    x2, y2 = px[t2], py[t2]

    span_x = np.maximum(np.maximum(x0, x1), x2) - np.minimum(np.minimum(x0, x1), x2)
    span_y = np.maximum(np.maximum(y0, y1), y2) - np.minimum(np.minimum(y0, y1), y2)
    seam_jump = (span_x > 0.78 * width) | (span_y > 0.78 * height)

    # 1) Fast vectorized 7-point barycentric splat for all small/sub-3px triangles
    bary_samples = (
        (1.0, 0.0, 0.0),
        (0.0, 1.0, 0.0),
        (0.0, 0.0, 1.0),
        (0.5, 0.5, 0.0),
        (0.0, 0.5, 0.5),
        (0.5, 0.0, 0.5),
        (1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0),
    )
    small_mask = (~seam_jump) & (span_x <= 2.5) & (span_y <= 2.5)
    if np.any(small_mask):
        sm_t0, sm_t1, sm_t2 = t0[small_mask], t1[small_mask], t2[small_mask]
        sx0, sy0 = px[sm_t0], py[sm_t0]
        sx1, sy1 = px[sm_t1], py[sm_t1]
        sx2, sy2 = px[sm_t2], py[sm_t2]
        ao0, ao1, ao2 = vert_ao[sm_t0], vert_ao[sm_t1], vert_ao[sm_t2]
        up0, up1, up2 = vert_up[sm_t0], vert_up[sm_t1], vert_up[sm_t2]

        for b0, b1, b2 in bary_samples:
            ix = np.clip(np.rint(b0 * sx0 + b1 * sx1 + b2 * sx2).astype(np.int32), 0, width - 1)
            iy = np.clip(np.rint(b0 * sy0 + b1 * sy1 + b2 * sy2).astype(np.int32), 0, height - 1)
            s_ao = b0 * ao0 + b1 * ao1 + b2 * ao2
            s_up = b0 * up0 + b1 * up1 + b2 * up2
            np.add.at(ao_accum, (iy, ix), s_ao)
            np.add.at(up_accum, (iy, ix), s_up)
            np.add.at(w_accum, (iy, ix), 1.0)

    # 2) Exact 2D barycentric sub-box fill for all triangles spanning > 2.5 pixels
    large_idxs = np.nonzero((~seam_jump) & ((span_x > 2.5) | (span_y > 2.5)))[0]
    for ti in large_idxs:
        ax, ay = float(x0[ti]), float(y0[ti])
        bx, by = float(x1[ti]), float(y1[ti])
        cx, cy = float(x2[ti]), float(y2[ti])

        denom = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(denom) < 1e-5:
            # Collinear/zero-area UV triangle: splat its 3 vertices
            for vx_f, vy_f, vi in ((ax, ay, int(t0[ti])), (bx, by, int(t1[ti])), (cx, cy, int(t2[ti]))):
                ix_p = min(width - 1, max(0, int(round(vx_f))))
                iy_p = min(height - 1, max(0, int(round(vy_f))))
                ao_accum[iy_p, ix_p] += float(vert_ao[vi])
                up_accum[iy_p, ix_p] += float(vert_up[vi])
                w_accum[iy_p, ix_p] += 1.0
            continue

        ix_min = max(0, int(math.floor(min(ax, bx, cx))))
        ix_max = min(width - 1, int(math.ceil(max(ax, bx, cx))))
        iy_min = max(0, int(math.floor(min(ay, by, cy))))
        iy_max = min(height - 1, int(math.ceil(max(ay, by, cy))))
        if ix_min > ix_max or iy_min > iy_max:
            continue

        gx = np.arange(ix_min, ix_max + 1, dtype=np.float32)[None, :]
        gy = np.arange(iy_min, iy_max + 1, dtype=np.float32)[:, None]

        inv_d = 1.0 / denom
        w0 = ((by - cy) * (gx - cx) + (cx - bx) * (gy - cy)) * inv_d
        w1 = ((cy - ay) * (gx - cx) + (ax - cx) * (gy - cy)) * inv_d
        w2 = 1.0 - w0 - w1

        inside = (w0 >= -0.02) & (w1 >= -0.02) & (w2 >= -0.02)
        if not np.any(inside):
            continue

        cw0 = np.clip(w0, 0.0, 1.0)
        cw1 = np.clip(w1, 0.0, 1.0)
        cw2 = np.clip(w2, 0.0, 1.0)
        w_norm = np.maximum(cw0 + cw1 + cw2, 1e-6)
        cw0 /= w_norm
        cw1 /= w_norm
        cw2 /= w_norm

        i0, i1, i2 = int(t0[ti]), int(t1[ti]), int(t2[ti])
        interp_ao = cw0 * float(vert_ao[i0]) + cw1 * float(vert_ao[i1]) + cw2 * float(vert_ao[i2])
        interp_up = cw0 * float(vert_up[i0]) + cw1 * float(vert_up[i1]) + cw2 * float(vert_up[i2])

        sub_ao = ao_accum[iy_min : iy_max + 1, ix_min : ix_max + 1]
        sub_up = up_accum[iy_min : iy_max + 1, ix_min : ix_max + 1]
        sub_w = w_accum[iy_min : iy_max + 1, ix_min : ix_max + 1]

        sub_ao[inside] += interp_ao[inside]
        sub_up[inside] += interp_up[inside]
        sub_w[inside] += 1.0

    # Also splat vertices of wrap-around seam triangles so seam borders stay populated
    if np.any(seam_jump):
        sj_tris = tris[seam_jump].reshape(-1)
        ix_s = np.clip(np.rint(px[sj_tris]).astype(np.int32), 0, width - 1)
        iy_s = np.clip(np.rint(py[sj_tris]).astype(np.int32), 0, height - 1)
        np.add.at(ao_accum, (iy_s, ix_s), vert_ao[sj_tris])
        np.add.at(up_accum, (iy_s, ix_s), vert_up[sj_tris])
        np.add.at(w_accum, (iy_s, ix_s), 1.0)

    valid_mask = w_accum > 1e-5
    if not np.any(valid_mask):
        return (
            np.ones((height, width), dtype=np.float32),
            np.full((height, width), 0.65, dtype=np.float32),
            valid_mask,
        )

    ao_raw = np.where(valid_mask, ao_accum / np.maximum(w_accum, 1e-5), 1.0)
    up_raw = np.where(valid_mask, up_accum / np.maximum(w_accum, 1e-5), 0.65)

    dist_to_valid, nearest_idx = ndi.distance_transform_edt(
        ~valid_mask,
        return_distances=True,
        return_indices=True,
    )
    dilated_ao = ao_raw[nearest_idx[0], nearest_idx[1]]
    dilated_up = up_raw[nearest_idx[0], nearest_idx[1]]

    near_island = dist_to_valid <= 7.0
    ao_padded = np.where(near_island, dilated_ao, 1.0).astype(np.float32)
    up_padded = np.where(near_island, dilated_up, 0.65).astype(np.float32)

    if HAS_CV2:
        ao_smooth = cv2.GaussianBlur(ao_padded, (3, 3), 0.72)
        up_smooth = cv2.GaussianBlur(up_padded, (3, 3), 0.85)
    else:
        ao_smooth = ndi.gaussian_filter(ao_padded, sigma=0.72)
        up_smooth = ndi.gaussian_filter(up_padded, sigma=0.85)

    ao_final = np.clip(np.where(near_island, ao_smooth, 1.0), 0.14, 1.0).astype(np.float32)
    up_final = np.clip(np.where(near_island, up_smooth, 0.65), 0.0, 1.0).astype(np.float32)
    return ao_final, up_final, valid_mask


def apply_cavity_and_bounce_to_basecolor(
    rgba_u8: np.ndarray,
    ao_map: np.ndarray,
    up_map: np.ndarray,
    cavity_weight: float = 0.35,
) -> np.ndarray:
    """
    Softly multiplies `0.35` raytraced cavity AO + indirect warm-top / cool-bottom
    2:47 AM studio bounce into `baseColorTexture` in linear RGB space.
    """
    out = rgba_u8.copy()
    srgb = out[:, :, :3].astype(np.float32) / 255.0
    lin = srgb_to_linear(srgb)

    cavity_mul = 1.0 - cavity_weight * (1.0 - ao_map)

    warm_top = np.array([1.024, 1.006, 0.976], dtype=np.float32)
    cool_bot = np.array([0.972, 0.994, 1.036], dtype=np.float32)
    t_up = up_map[:, :, None]
    bounce_rgb = cool_bot[None, None, :] * (1.0 - t_up) + warm_top[None, None, :] * t_up

    shaded_lin = np.clip(lin * cavity_mul[:, :, None] * bounce_rgb, 0.0, 1.0)
    out[:, :, :3] = np.clip(np.rint(linear_to_srgb(shaded_lin) * 255.0), 0, 255).astype(np.uint8)
    return out


def bake_orm_occlusion_roughness_png(
    rgba_u8: np.ndarray,
    ao_map: np.ndarray,
    up_map: np.ndarray,
) -> bytes:
    """
    Builds a glTF 2.0 compliant packed ORM PNG:
      - R channel: linear raytraced AO + hemisphere bounce (`material.occlusionTexture`)
      - G channel: micro-roughness modulation (`1.0` in crevices for specular occlusion,
                   `~0.88` on exposed highlights)
      - B channel: `255` (`1.0` neutral multiplier for `metallicFactor`)
    """
    h, w = ao_map.shape
    ao_bounced = np.clip(ao_map * (0.90 + 0.14 * up_map), 0.14, 1.0)

    rgb_f = rgba_u8[:, :, :3].astype(np.float32) / 255.0
    lum = 0.2126 * rgb_f[:, :, 0] + 0.7152 * rgb_f[:, :, 1] + 0.0722 * rgb_f[:, :, 2]
    if HAS_CV2:
        lum_blur = cv2.GaussianBlur(lum, (5, 5), 1.1)
    else:
        lum_blur = ndi.gaussian_filter(lum, sigma=1.1)
    micro_var = np.clip((lum_blur - lum) * 0.45, -0.06, 0.06)

    rough_mod = np.clip(0.89 + 0.11 * (1.0 - ao_bounced) + micro_var, 0.80, 1.0)

    orm = np.empty((h, w, 3), dtype=np.uint8)
    orm[:, :, 0] = np.clip(np.rint(ao_bounced * 255.0), 0, 255).astype(np.uint8)
    orm[:, :, 1] = np.clip(np.rint(rough_mod * 255.0), 0, 255).astype(np.uint8)
    orm[:, :, 2] = 255
    return encode_png(orm)


def bake_opencv_multiscale_normal_png(
    rgba_u8: np.ndarray,
    ao_map: np.ndarray,
    roughness_factor: float = 0.7,
    seed: int = 1,
) -> bytes:
    """
    Computes a bilateral-filtered 3-octave Scharr + Sobel tangent-space normal map
    using OpenCV (`cv2.bilateralFilter`, `cv2.Scharr`, `cv2.Sobel`, with clean
    `scipy.ndimage` fallback), packed to `(nx*0.5+0.5, ny*0.5+0.5, nz*0.5+0.5)`.
    """
    h, w = ao_map.shape
    rgb_f = rgba_u8[:, :, :3].astype(np.float32) / 255.0
    lum = (0.2126 * rgb_f[:, :, 0] + 0.7152 * rgb_f[:, :, 1] + 0.0722 * rgb_f[:, :, 2]).astype(
        np.float32
    )

    if HAS_CV2:
        lum_bilat = cv2.bilateralFilter(lum, d=5, sigmaColor=0.075, sigmaSpace=2.4)
    else:
        lum_smooth = ndi.gaussian_filter(lum, sigma=1.1)
        edge_mag = np.hypot(ndi.sobel(lum, axis=1), ndi.sobel(lum, axis=0))
        keep_edge = np.clip(edge_mag * 3.0, 0.0, 1.0)
        lum_bilat = lum * keep_edge + lum_smooth * (1.0 - keep_edge)

    yy, xx = np.meshgrid(
        np.arange(h, dtype=np.float32),
        np.arange(w, dtype=np.float32),
        indexing="ij",
    )
    weave = (
        np.sin(xx * 1.5708 + seed * 0.7) * np.cos(yy * 1.5708 - seed * 1.1) * 0.5
        + np.sin((xx + yy) * 0.7854 + seed * 2.3) * 0.5
    ).astype(np.float32)
    grain_amp = 0.012 * float(np.clip((roughness_factor - 0.25) / 0.75, 0.0, 1.0))

    height_field = (0.62 * lum_bilat + 0.38 * ao_map + grain_amp * weave).astype(np.float32)

    if HAS_CV2:
        gx1 = cv2.Scharr(height_field, cv2.CV_32F, 1, 0) / 32.0
        gy1 = cv2.Scharr(height_field, cv2.CV_32F, 0, 1) / 32.0

        h_med = cv2.GaussianBlur(height_field, (5, 5), 1.15)
        gx2 = cv2.Sobel(h_med, cv2.CV_32F, 1, 0, ksize=3) / 8.0
        gy2 = cv2.Sobel(h_med, cv2.CV_32F, 0, 1, ksize=3) / 8.0

        h_broad = cv2.GaussianBlur(height_field, (9, 9), 2.4)
        gx3 = cv2.Sobel(h_broad, cv2.CV_32F, 1, 0, ksize=5) / 48.0
        gy3 = cv2.Sobel(h_broad, cv2.CV_32F, 0, 1, ksize=5) / 48.0
    else:
        gx1 = ndi.sobel(height_field, axis=1) / 8.0
        gy1 = ndi.sobel(height_field, axis=0) / 8.0

        h_med = ndi.gaussian_filter(height_field, sigma=1.15)
        gx2 = ndi.sobel(h_med, axis=1) / 8.0
        gy2 = ndi.sobel(h_med, axis=0) / 8.0

        h_broad = ndi.gaussian_filter(height_field, sigma=2.4)
        gx3 = ndi.sobel(h_broad, axis=1) / 8.0
        gy3 = ndi.sobel(h_broad, axis=0) / 8.0

    gx = 0.50 * gx1 + 0.32 * gx2 + 0.18 * gx3
    gy = 0.50 * gy1 + 0.32 * gy2 + 0.18 * gy3

    strength = 2.65
    nx = -gx * strength
    ny = gy * strength
    nz = np.ones_like(nx, dtype=np.float32)

    inv_len = 1.0 / np.maximum(np.sqrt(nx * nx + ny * ny + nz * nz), 1e-8)
    nx *= inv_len
    ny *= inv_len
    nz *= inv_len

    norm_u8 = np.empty((h, w, 3), dtype=np.uint8)
    norm_u8[:, :, 0] = np.clip(np.rint((nx * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    norm_u8[:, :, 1] = np.clip(np.rint((ny * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    norm_u8[:, :, 2] = np.clip(np.rint((nz * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    return encode_png(norm_u8)


# ============================================================================
# Per-GLB Offline Processing Pipeline
# ============================================================================

class PrimRecord:
    def __init__(
        self,
        mesh_idx: int,
        prim_idx: int,
        prim_dict: dict[str, Any],
        mat_idx: int | None,
        pos_local: np.ndarray,
        nrm_local: np.ndarray,
        uv: np.ndarray,
        tris: np.ndarray,
    ) -> None:
        self.mesh_idx = mesh_idx
        self.prim_idx = prim_idx
        self.prim_dict = prim_dict
        self.mat_idx = mat_idx
        self.pos_local = pos_local
        self.nrm_local = nrm_local
        self.uv = uv
        self.tris = tris
        self.ao_accum = np.zeros(len(pos_local), dtype=np.float64)
        self.up_accum = np.zeros(len(pos_local), dtype=np.float64)
        self.inst_count = 0


def process_glb_file(path: pathlib.Path, num_rays: int = 24, force: bool = False) -> dict[str, Any]:
    t0 = time.perf_counter()
    gltf, bin_buf = read_glb(path)

    asset_meta = gltf.setdefault("asset", {})
    asset_extras = asset_meta.setdefault("extras", {})
    already_baked = bool(asset_extras.get(BAKE_STAMP_KEY))
    if already_baked and not force:
        return {
            "path": path.name,
            "skipped": True,
            "verts": 0,
            "tris": 0,
            "ms": (time.perf_counter() - t0) * 1000.0,
        }

    meshes = gltf.get("meshes", [])
    materials = gltf.get("materials", [])
    textures = gltf.get("textures", [])
    images = gltf.get("images", [])

    # 1. Extract local primitive geometry and ensure every primitive has TEXCOORD_0
    prim_records: dict[tuple[int, int], PrimRecord] = {}
    for m_idx, mesh in enumerate(meshes):
        for p_idx, prim in enumerate(mesh.get("primitives", [])):
            mode = int(prim.get("mode", 4))
            if mode not in (4, 5, 6):
                continue
            attrs = prim.get("attributes", {})
            if "POSITION" not in attrs:
                continue

            pos_local = read_accessor(gltf, bin_buf, int(attrs["POSITION"])).astype(np.float32)
            if len(pos_local) == 0:
                continue

            if "indices" in prim:
                raw_idx = read_accessor(gltf, bin_buf, int(prim["indices"])).reshape(-1).astype(np.int32)
            else:
                raw_idx = np.arange(len(pos_local), dtype=np.int32)

            if mode == 4:
                tri_count = (len(raw_idx) // 3) * 3
                tris = raw_idx[:tri_count].reshape(-1, 3)
            elif mode == 5 and len(raw_idx) >= 3:
                tris_list = [
                    [raw_idx[i], raw_idx[i + 1], raw_idx[i + 2]]
                    if (i % 2 == 0)
                    else [raw_idx[i + 1], raw_idx[i], raw_idx[i + 2]]
                    for i in range(len(raw_idx) - 2)
                ]
                tris = np.array(tris_list, dtype=np.int32)
            elif mode == 6 and len(raw_idx) >= 3:
                tris_list = [[raw_idx[0], raw_idx[i], raw_idx[i + 1]] for i in range(1, len(raw_idx) - 1)]
                tris = np.array(tris_list, dtype=np.int32)
            else:
                tris = np.zeros((0, 3), dtype=np.int32)

            if "NORMAL" in attrs:
                nrm_local = read_accessor(gltf, bin_buf, int(attrs["NORMAL"])).astype(np.float32)[:, :3]
                n_len = np.linalg.norm(nrm_local, axis=1, keepdims=True)
                nrm_local = np.where(n_len > 1e-8, nrm_local / np.maximum(n_len, 1e-8), compute_smooth_normals(pos_local, tris))
            else:
                nrm_local = compute_smooth_normals(pos_local, tris)

            if "TEXCOORD_0" in attrs:
                uv = read_accessor(gltf, bin_buf, int(attrs["TEXCOORD_0"])).astype(np.float32)[:, :2]
            else:
                uv = synthesize_box_uvs(pos_local, nrm_local)
                uv_acc = append_float_accessor(gltf, bin_buf, uv, "VEC2")
                attrs["TEXCOORD_0"] = uv_acc

            mat_idx = int(prim["material"]) if "material" in prim else None
            prim_records[(m_idx, p_idx)] = PrimRecord(
                mesh_idx=m_idx,
                prim_idx=p_idx,
                prim_dict=prim,
                mat_idx=mat_idx,
                pos_local=pos_local,
                nrm_local=nrm_local,
                uv=uv,
                tris=tris,
            )

    # 2. Assemble combined world-space triangle soup across all scene node instances
    mesh_instances = collect_mesh_instances(gltf)
    world_pos_parts: list[np.ndarray] = []
    world_nrm_parts: list[np.ndarray] = []
    world_tri_parts: list[np.ndarray] = []
    instance_slices: list[tuple[PrimRecord, int, int]] = []

    v_cursor = 0
    for m_idx, world_mat in mesh_instances:
        mesh = meshes[m_idx]
        lin3 = world_mat[:3, :3]
        trans3 = world_mat[:3, 3]
        try:
            nrm_mat = np.linalg.inv(lin3).T
        except np.linalg.LinAlgError:
            nrm_mat = np.linalg.pinv(lin3).T
        flip_winding = float(np.linalg.det(lin3)) < 0.0

        for p_idx in range(len(mesh.get("primitives", []))):
            rec = prim_records.get((m_idx, p_idx))
            if rec is None:
                continue

            w_pos = (rec.pos_local.astype(np.float64) @ lin3.T + trans3).astype(np.float32)
            w_nrm = (rec.nrm_local.astype(np.float64) @ nrm_mat.T).astype(np.float32)
            w_nrm /= np.maximum(np.linalg.norm(w_nrm, axis=1, keepdims=True), 1e-8)

            local_tris = rec.tris[:, [0, 2, 1]] if (flip_winding and len(rec.tris) > 0) else rec.tris
            w_tris = local_tris + v_cursor

            v_start = v_cursor
            v_end = v_cursor + len(w_pos)
            v_cursor = v_end

            world_pos_parts.append(w_pos)
            world_nrm_parts.append(w_nrm)
            if len(w_tris) > 0:
                world_tri_parts.append(w_tris)
            instance_slices.append((rec, v_start, v_end))

    total_world_verts = v_cursor
    if total_world_verts == 0:
        return {"path": path.name, "skipped": True, "verts": 0, "tris": 0, "ms": 0.0}

    world_pos_all = np.vstack(world_pos_parts)
    world_nrm_all = np.vstack(world_nrm_parts)
    world_tris_all = (
        np.vstack(world_tri_parts) if world_tri_parts else np.zeros((0, 3), dtype=np.int32)
    )

    # 3. Run offline Flat-BVH + KD-Tree 24-ray hemisphere raytraced AO
    ao_world, up_world = compute_raytraced_vertex_ao(
        world_pos=world_pos_all,
        world_nrm=world_nrm_all,
        world_tris=world_tris_all,
        num_rays=num_rays,
    )

    for rec, v_start, v_end in instance_slices:
        rec.ao_accum += ao_world[v_start:v_end]
        rec.up_accum += up_world[v_start:v_end]
        rec.inst_count += 1

    prim_ao: dict[tuple[int, int], np.ndarray] = {}
    prim_up: dict[tuple[int, int], np.ndarray] = {}
    for key, rec in prim_records.items():
        denom = max(rec.inst_count, 1)
        prim_ao[key] = (rec.ao_accum / denom).astype(np.float32)
        prim_up[key] = (rec.up_accum / denom).astype(np.float32)

    # 4. Group materials by shared baseColor image index (or standalone material index)
    img_to_mats: dict[int, list[int]] = {}
    standalone_mats: list[int] = []

    for mat_idx, mat in enumerate(materials):
        pbr = mat.setdefault("pbrMetallicRoughness", {})
        base_tex_info = pbr.get("baseColorTexture")
        if isinstance(base_tex_info, dict) and "index" in base_tex_info:
            t_idx = int(base_tex_info["index"])
            if 0 <= t_idx < len(textures) and "source" in textures[t_idx]:
                s_img = int(textures[t_idx]["source"])
                if 0 <= s_img < len(images):
                    img_to_mats.setdefault(s_img, []).append(mat_idx)
                    continue
        standalone_mats.append(mat_idx)

    mat_to_prims: dict[int, list[PrimRecord]] = {}
    for rec in prim_records.values():
        if rec.mat_idx is not None:
            mat_to_prims.setdefault(rec.mat_idx, []).append(rec)

    bv_ref_counts: dict[int, int] = {}
    for im_entry in images:
        if "bufferView" in im_entry:
            bvi = int(im_entry["bufferView"])
            bv_ref_counts[bvi] = bv_ref_counts.get(bvi, 0) + 1

    prim_uv_sampled_ao: dict[tuple[int, int], np.ndarray] = {}

    def gather_group_uv_geometry(
        mat_indices: list[int],
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, list[tuple[PrimRecord, int, int]]]:
        uv_parts: list[np.ndarray] = []
        tri_parts: list[np.ndarray] = []
        ao_parts: list[np.ndarray] = []
        up_parts: list[np.ndarray] = []
        prim_spans: list[tuple[PrimRecord, int, int]] = []
        cursor = 0
        for mi in mat_indices:
            for rec in mat_to_prims.get(mi, []):
                key = (rec.mesh_idx, rec.prim_idx)
                s = cursor
                e = cursor + len(rec.uv)
                cursor = e
                uv_parts.append(rec.uv)
                if len(rec.tris) > 0:
                    tri_parts.append(rec.tris + s)
                ao_parts.append(prim_ao[key])
                up_parts.append(prim_up[key])
                prim_spans.append((rec, s, e))
        if cursor == 0:
            return (
                np.zeros((0, 2), dtype=np.float32),
                np.zeros((0, 3), dtype=np.int32),
                np.zeros(0, dtype=np.float32),
                np.zeros(0, dtype=np.float32),
                prim_spans,
            )
        return (
            np.vstack(uv_parts),
            np.vstack(tri_parts) if tri_parts else np.zeros((0, 3), dtype=np.int32),
            np.concatenate(ao_parts),
            np.concatenate(up_parts),
            prim_spans,
        )

    # 5A. Bake shared/individual baseColorTexture images + ORM occlusionTexture + OpenCV normalTexture
    for img_idx, mat_indices in img_to_mats.items():
        img_entry = images[img_idx]
        bv_idx = int(img_entry["bufferView"])
        bv = gltf["bufferViews"][bv_idx]
        bo = int(bv.get("byteOffset", 0))
        bl = int(bv.get("byteLength", 0))
        orig_png = bytes(bin_buf[bo : bo + bl])
        rgba = decode_png_rgba(orig_png)

        orig_h, orig_w = rgba.shape[:2]
        target_h = max(256, orig_h)
        target_w = max(256, orig_w)
        if target_h != orig_h or target_w != orig_w:
            is_small_palette = max(orig_h, orig_w) <= 32
            rgba = resize_rgba(rgba, target_w, target_h, nearest=is_small_palette)

        g_uv, g_tris, g_ao, g_up, spans = gather_group_uv_geometry(mat_indices)
        ao_map, up_map, _ = rasterize_uv_maps(g_uv, g_tris, g_ao, g_up, target_w, target_h)

        for rec, _, _ in spans:
            uv_w = wrap_gltf_uv(rec.uv)
            ix = np.clip(np.rint(uv_w[:, 0] * (target_w - 1)).astype(np.int32), 0, target_w - 1)
            iy = np.clip(np.rint(uv_w[:, 1] * (target_h - 1)).astype(np.int32), 0, target_h - 1)
            prim_uv_sampled_ao[(rec.mesh_idx, rec.prim_idx)] = ao_map[iy, ix]

        mat0_extras = materials[mat_indices[0]].setdefault("extras", {})
        if not mat0_extras.get("cavityAlbedoApplied"):
            baked_rgba = apply_cavity_and_bounce_to_basecolor(rgba, ao_map, up_map, cavity_weight=0.35)
        else:
            baked_rgba = rgba
        new_base_png = encode_png(baked_rgba)

        if bv_ref_counts.get(bv_idx, 1) == 1:
            append_buffer_view(gltf, bin_buf, new_base_png, target=None)
            new_bv = gltf["bufferViews"].pop()
            bv["byteOffset"] = new_bv["byteOffset"]
            bv["byteLength"] = new_bv["byteLength"]
            bv.pop("target", None)
        else:
            img_entry["bufferView"] = append_buffer_view(gltf, bin_buf, new_base_png, target=None)
        img_entry["mimeType"] = "image/png"

        orm_png = bake_orm_occlusion_roughness_png(baked_rgba, ao_map, up_map)
        orm_tex_idx = append_png_texture(gltf, bin_buf, orm_png, f"{path.stem}_orm_{img_idx}")

        avg_rough = float(
            np.mean(
                [
                    float(materials[mi].get("pbrMetallicRoughness", {}).get("roughnessFactor", 0.72))
                    for mi in mat_indices
                ]
            )
        )
        norm_png = bake_opencv_multiscale_normal_png(
            baked_rgba,
            ao_map,
            roughness_factor=avg_rough,
            seed=img_idx + 1 + sum(ord(ch) for ch in path.stem),
        )
        norm_tex_idx: int | None = None

        for mi in mat_indices:
            mat = materials[mi]
            pbr = mat.setdefault("pbrMetallicRoughness", {})
            m_extras = mat.setdefault("extras", {})
            m_extras["cavityAlbedoApplied"] = True

            mat["occlusionTexture"] = {
                "index": orm_tex_idx,
                "strength": 0.92,
            }

            orig_r = float(pbr.get("roughnessFactor", 0.75))
            if "metallicRoughnessTexture" not in pbr:
                pbr["metallicRoughnessTexture"] = {"index": orm_tex_idx}
                pbr["roughnessFactor"] = round(min(1.0, orig_r * 1.06), 4)
                if "metallicFactor" not in pbr:
                    pbr["metallicFactor"] = 0.0

            emissive = mat.get("emissiveFactor", [0.0, 0.0, 0.0])
            is_bright_emissive = max(float(c) for c in emissive) > 0.55
            is_mirror_gloss = orig_r < 0.17

            if "normalTexture" not in mat and not is_bright_emissive and not is_mirror_gloss:
                if norm_tex_idx is None:
                    norm_tex_idx = append_png_texture(
                        gltf, bin_buf, norm_png, f"{path.stem}_norm_{img_idx}"
                    )
                n_scale = 0.36 if orig_r < 0.45 else 0.58
                mat["normalTexture"] = {
                    "index": norm_tex_idx,
                    "scale": n_scale,
                }

    # 5B. Bake standalone factor-only materials (materials that originally had no baseColorTexture)
    for mi in standalone_mats:
        recs = mat_to_prims.get(mi, [])
        if not recs:
            continue
        mat = materials[mi]
        pbr = mat.setdefault("pbrMetallicRoughness", {})
        emissive = mat.get("emissiveFactor", [0.0, 0.0, 0.0])
        is_bright_emissive = max(float(c) for c in emissive) > 0.55

        g_uv, g_tris, g_ao, g_up, spans = gather_group_uv_geometry([mi])
        tex_res = 128
        ao_map, up_map, _ = rasterize_uv_maps(g_uv, g_tris, g_ao, g_up, tex_res, tex_res)

        for rec, _, _ in spans:
            uv_w = wrap_gltf_uv(rec.uv)
            ix = np.clip(np.rint(uv_w[:, 0] * (tex_res - 1)).astype(np.int32), 0, tex_res - 1)
            iy = np.clip(np.rint(uv_w[:, 1] * (tex_res - 1)).astype(np.int32), 0, tex_res - 1)
            prim_uv_sampled_ao[(rec.mesh_idx, rec.prim_idx)] = ao_map[iy, ix]

        white_rgba = np.full((tex_res, tex_res, 4), 255, dtype=np.uint8)
        if not is_bright_emissive:
            shaded_white = apply_cavity_and_bounce_to_basecolor(
                white_rgba, ao_map, up_map, cavity_weight=0.35
            )
            base_png = encode_png(shaded_white)
            base_tex_idx = append_png_texture(gltf, bin_buf, base_png, f"{path.stem}_mat{mi}_base")
            pbr["baseColorTexture"] = {"index": base_tex_idx}

        orm_png = bake_orm_occlusion_roughness_png(white_rgba, ao_map, up_map)
        orm_tex_idx = append_png_texture(gltf, bin_buf, orm_png, f"{path.stem}_mat{mi}_orm")
        mat["occlusionTexture"] = {
            "index": orm_tex_idx,
            "strength": 0.90,
        }

        orig_r = float(pbr.get("roughnessFactor", 0.72))
        if "metallicRoughnessTexture" not in pbr and not is_bright_emissive:
            pbr["metallicRoughnessTexture"] = {"index": orm_tex_idx}
            pbr["roughnessFactor"] = round(min(1.0, orig_r * 1.06), 4)
            if "metallicFactor" not in pbr:
                pbr["metallicFactor"] = 0.0

        if "normalTexture" not in mat and not is_bright_emissive and orig_r >= 0.17:
            norm_png = bake_opencv_multiscale_normal_png(
                white_rgba,
                ao_map,
                roughness_factor=orig_r,
                seed=mi + 101 + sum(ord(ch) for ch in path.stem),
            )
            norm_tex_idx = append_png_texture(gltf, bin_buf, norm_png, f"{path.stem}_mat{mi}_norm")
            mat["normalTexture"] = {
                "index": norm_tex_idx,
                "scale": 0.34 if orig_r < 0.45 else 0.50,
            }

        mat.setdefault("extras", {})["cavityAlbedoApplied"] = True

    # 6. Check if any primitive uses collapsed/zero-area palette UVs; if so, bake residual per-vertex
    # linear COLOR_0 across all primitives in the .glb so deep 3D crevices remain sharp everywhere.
    has_collapsed_uvs = False
    for rec in prim_records.values():
        if len(rec.tris) == 0:
            continue
        u0 = rec.uv[rec.tris[:, 0]]
        u1 = rec.uv[rec.tris[:, 1]]
        u2 = rec.uv[rec.tris[:, 2]]
        uv_area2 = np.abs((u1[:, 0] - u0[:, 0]) * (u2[:, 1] - u0[:, 1]) - (u2[:, 0] - u0[:, 0]) * (u1[:, 1] - u0[:, 1]))
        if float(np.median(uv_area2)) < 1e-6:
            has_collapsed_uvs = True
            break

    if has_collapsed_uvs:
        warm_top = np.array([1.02, 1.005, 0.98], dtype=np.float32)
        cool_bot = np.array([0.975, 0.995, 1.03], dtype=np.float32)

        for key, rec in prim_records.items():
            attrs = rec.prim_dict.setdefault("attributes", {})
            v_ao = prim_ao[key]
            v_up = prim_up[key]
            uv_ao = prim_uv_sampled_ao.get(key, np.ones_like(v_ao))

            residual_ao = np.clip(v_ao / np.maximum(uv_ao, 0.25), 0.20, 1.05)
            cavity_res = np.clip(1.0 - 0.38 * np.maximum(0.0, 1.0 - residual_ao), 0.62, 1.0)
            bounce = cool_bot[None, :] * (1.0 - v_up[:, None]) + warm_top[None, :] * v_up[:, None]
            v_rgb = np.clip(cavity_res[:, None] * bounce, 0.0, 1.0).astype(np.float32)

            if "COLOR_0" in attrs:
                existing_col = read_accessor(gltf, bin_buf, int(attrs["COLOR_0"])).astype(np.float32)
                if existing_col.shape[1] == 4:
                    existing_col[:, :3] = np.clip(existing_col[:, :3] * v_rgb, 0.0, 1.0)
                    attrs["COLOR_0"] = append_float_accessor(gltf, bin_buf, existing_col, "VEC4")
                else:
                    existing_col = np.clip(existing_col[:, :3] * v_rgb, 0.0, 1.0)
                    attrs["COLOR_0"] = append_float_accessor(gltf, bin_buf, existing_col, "VEC3")
            else:
                attrs["COLOR_0"] = append_float_accessor(gltf, bin_buf, v_rgb, "VEC3")

    asset_extras[BAKE_STAMP_KEY] = True
    asset_extras["aoRayCount"] = num_rays
    asset_extras["normalBackend"] = "opencv-scharr-bilateral" if HAS_CV2 else "scipy-sobel-guided"

    out_bytes = pack_glb(gltf, bin_buf)
    path.write_bytes(out_bytes)

    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    return {
        "path": path.relative_to(DEFAULT_MODELS_DIR.parent).as_posix()
        if DEFAULT_MODELS_DIR.parent in path.parents
        else path.name,
        "skipped": False,
        "verts": total_world_verts,
        "tris": int(len(world_tris_all)),
        "size_kb": len(out_bytes) / 1024.0,
        "collapsed_uv_fallback": has_collapsed_uvs,
        "ms": elapsed_ms,
    }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Bake offline BVH raytraced AO + OpenCV multi-scale normal/roughness maps into all .glb models."
    )
    parser.add_argument(
        "--models-dir",
        type=pathlib.Path,
        default=DEFAULT_MODELS_DIR,
        help="Root directory containing chars/, outfits/, and props/ .glb files.",
    )
    parser.add_argument(
        "--rays",
        type=int,
        default=24,
        help="Cosine-weighted Fibonacci hemisphere rays per vertex (default: 24).",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Re-bake assets even if already stamped with overtimeRaytracedAoOpenCvV1.",
    )
    args = parser.parse_args()

    models_dir: pathlib.Path = args.models_dir.resolve()
    if not models_dir.is_dir():
        raise SystemExit(f"Models directory not found: {models_dir}")

    glb_files = sorted(models_dir.rglob("*.glb"))
    if not glb_files:
        raise SystemExit(f"No .glb files found under {models_dir}")

    t_start = time.perf_counter()
    backend_label = "OpenCV (cv2)" if HAS_CV2 else ("SciPy + Pillow" if HAS_PIL else "SciPy + PurePNG")
    print("========================================================================")
    print("Overtime Liars Offline Raytraced AO & OpenCV PBR Normal/Roughness Baker")
    print(f"  Target Dir : {models_dir}")
    print(f"  GLB Assets : {len(glb_files)} files | Rays/Vertex: {args.rays} | Backend: {backend_label}")
    print("========================================================================")

    baked_count = 0
    skipped_count = 0
    total_verts = 0
    total_tris = 0
    total_kb = 0.0

    for idx, glb_path in enumerate(glb_files, start=1):
        stats = process_glb_file(glb_path, num_rays=args.rays, force=args.force)
        if stats["skipped"]:
            skipped_count += 1
            print(f"  [{idx:02d}/{len(glb_files):02d}] SKIP (already baked) {glb_path.name}")
        else:
            baked_count += 1
            total_verts += stats["verts"]
            total_tris += stats["tris"]
            total_kb += stats["size_kb"]
            print(
                f"  [{idx:02d}/{len(glb_files):02d}] BAKED {stats['path']:<30} "
                f"verts={stats['verts']:<5d} tris={stats['tris']:<5d} "
                f"size={stats['size_kb']:6.1f} KB ({stats['ms']:5.1f} ms)"
            )

    total_sec = time.perf_counter() - t_start
    print("========================================================================")
    print(
        f"Done in {total_sec:.2f}s | Baked: {baked_count} | Skipped: {skipped_count} | "
        f"Total Mesh Soup: {total_verts:,} verts, {total_tris:,} tris ({total_kb / 1024.0:.2f} MB)"
    )
    print("========================================================================")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
