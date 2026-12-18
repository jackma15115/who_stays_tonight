#!/usr/bin/env python3
"""
Overtime Liars (凌晨甩锅局) — Stylized-Realistic 3D Character, Outfit & Prop Sculptor
Rebuilds all 50 binary glTF 2.0 (.glb) models from scratch with true 3D anatomical
relief, separate 3D eyeballs/eyelids/brows/ears, multi-strand 3D Bezier hairstyles,
tailored 3D garments, articulated seated arms with 5-finger sculpted human hands,
and PBR baseColor + tangent-space normal + metallicRoughness textures:
  - 8 Character Heads : client/public/models/chars/{m1,f1,m2,m3,m4,f2,f3,f4}_base.glb
  - 40 Seated Outfits : client/public/models/outfits/{m1..f4}_{1..5}.glb
  - 2 Overtime Props  : client/public/models/props/{laptop,phone}.glb
"""

from __future__ import annotations

import dataclasses
import io
import json
import math
import pathlib
import struct
import time
from typing import Any

import numpy as np
from PIL import Image, ImageDraw, ImageFont

PROJECT_ROOT = pathlib.Path(__file__).resolve().parent.parent
MODELS_DIR = PROJECT_ROOT / "client" / "public" / "models"

GLB_MAGIC = 0x46546C67
CHUNK_JSON = 0x4E4F534A
CHUNK_BIN = 0x004E4942


# ===========================================================================
# 1. Catalog & Character Persona Definitions (100% synced with shared/catalog.ts)
# ===========================================================================

CHAR_ORDER: list[str] = ["m1", "f1", "m2", "m3", "m4", "f2", "f3", "f4"]

CHAR_PERSONAS: dict[str, dict[str, Any]] = {
    "m1": {
        "gender": "male",
        "skin": "#e2b89b",
        "hair": "#1f1c1a",
        "style": "messy",
        "iris": (78, 46, 28),
        "jaw_width": 0.94,
        "chin_width": 0.90,
        "chin_jut": 1.00,
        "cheek_hollow": 1.18,
        "cheek_bone": 1.04,
        "brow_ridge": 1.08,
        "nose_len": 1.02,
        "nose_width": 0.98,
        "nose_bridge": 1.02,
        "lip_full": 0.95,
        "mouth_curve": 0.0018,
        "mouth_asym": 0.0015,
        "lid_droop": 0.24,
        "brow_tilt": 0.22,
        "brow_arch": 0.004,
        "asym_brow": 0.0,
        "bag_alpha": 152,
        "furrow": 3,
        "stubble": 0.46,
        "blush": 54,
    },
    "f1": {
        "gender": "female",
        "skin": "#ebcab2",
        "hair": "#29201c",
        "style": "ponytail",
        "iris": (98, 64, 38),
        "lip_hex": "#c96a74",
        "jaw_width": 0.81,
        "chin_width": 0.72,
        "chin_jut": 0.92,
        "cheek_hollow": 0.20,
        "cheek_bone": 0.96,
        "brow_ridge": 0.48,
        "nose_len": 0.90,
        "nose_width": 0.84,
        "nose_bridge": 0.88,
        "lip_full": 1.12,
        "mouth_curve": 0.0022,
        "mouth_asym": 0.0,
        "lid_droop": 0.06,
        "brow_tilt": -0.10,
        "brow_arch": 0.0065,
        "asym_brow": 0.0,
        "bag_alpha": 106,
        "furrow": 1,
        "stubble": 0.0,
        "blush": 94,
    },
    "m2": {
        "gender": "male",
        "skin": "#d7a98c",
        "hair": "#2c2623",
        "style": "parted",
        "iris": (64, 42, 28),
        "jaw_width": 1.14,
        "chin_width": 1.12,
        "chin_jut": 1.08,
        "cheek_hollow": -0.22,
        "cheek_bone": 1.02,
        "brow_ridge": 1.12,
        "nose_len": 1.04,
        "nose_width": 1.10,
        "nose_bridge": 1.05,
        "lip_full": 1.02,
        "mouth_curve": 0.0024,
        "mouth_asym": 0.0022,
        "lid_droop": 0.14,
        "brow_tilt": -0.16,
        "brow_arch": 0.0055,
        "asym_brow": 0.0055,
        "bag_alpha": 96,
        "furrow": 2,
        "stubble": 0.28,
        "goatee": True,
        "blush": 50,
    },
    "m3": {
        "gender": "male",
        "skin": "#dfb294",
        "hair": "#3a3532",
        "style": "receding",
        "iris": (54, 38, 30),
        "jaw_width": 0.92,
        "chin_width": 0.92,
        "chin_jut": 1.04,
        "cheek_hollow": 1.42,
        "cheek_bone": 1.22,
        "brow_ridge": 1.24,
        "nose_len": 1.10,
        "nose_width": 1.02,
        "nose_bridge": 1.18,
        "lip_full": 0.86,
        "mouth_curve": -0.0022,
        "mouth_asym": 0.0,
        "lid_droop": 0.26,
        "brow_tilt": 0.34,
        "brow_arch": 0.0035,
        "asym_brow": 0.0,
        "bag_alpha": 168,
        "furrow": 4,
        "stubble": 0.60,
        "glasses": "half_rim",
        "blush": 44,
    },
    "m4": {
        "gender": "male",
        "skin": "#e8c1a6",
        "hair": "#3d2c20",
        "style": "short",
        "iris": (104, 68, 40),
        "jaw_width": 1.02,
        "chin_width": 0.96,
        "chin_jut": 1.05,
        "cheek_hollow": 0.65,
        "cheek_bone": 1.12,
        "brow_ridge": 0.96,
        "nose_len": 1.00,
        "nose_width": 0.92,
        "nose_bridge": 1.06,
        "lip_full": 1.04,
        "mouth_curve": 0.0008,
        "mouth_asym": 0.0010,
        "lid_droop": 0.44,
        "brow_tilt": -0.02,
        "brow_arch": 0.0035,
        "asym_brow": 0.0015,
        "bag_alpha": 86,
        "furrow": 0,
        "stubble": 0.12,
        "mole": True,
        "ear_cuff": True,
        "blush": 62,
    },
    "f2": {
        "gender": "female",
        "skin": "#efd0ba",
        "hair": "#231815",
        "style": "bob",
        "iris": (86, 50, 32),
        "lip_hex": "#b82e46",
        "jaw_width": 0.83,
        "chin_width": 0.74,
        "chin_jut": 0.96,
        "cheek_hollow": 0.55,
        "cheek_bone": 1.14,
        "brow_ridge": 0.52,
        "nose_len": 0.94,
        "nose_width": 0.82,
        "nose_bridge": 0.98,
        "lip_full": 1.22,
        "mouth_curve": 0.0018,
        "mouth_asym": 0.0018,
        "lid_droop": 0.14,
        "brow_tilt": 0.18,
        "brow_arch": 0.0078,
        "asym_brow": 0.002,
        "bag_alpha": 98,
        "furrow": 2,
        "stubble": 0.0,
        "earrings": "gold_hoop",
        "blush": 88,
    },
    "f3": {
        "gender": "female",
        "skin": "#e5bfa5",
        "hair": "#1a1718",
        "style": "bun",
        "iris": (48, 34, 30),
        "lip_hex": "#a85462",
        "jaw_width": 0.85,
        "chin_width": 0.78,
        "chin_jut": 0.98,
        "cheek_hollow": 0.82,
        "cheek_bone": 1.16,
        "brow_ridge": 0.58,
        "nose_len": 0.96,
        "nose_width": 0.84,
        "nose_bridge": 1.04,
        "lip_full": 1.02,
        "mouth_curve": -0.0016,
        "mouth_asym": 0.0,
        "lid_droop": 0.08,
        "brow_tilt": 0.36,
        "brow_arch": 0.0055,
        "asym_brow": 0.0,
        "bag_alpha": 134,
        "furrow": 4,
        "stubble": 0.0,
        "glasses": "gold_wire",
        "blush": 68,
    },
    "f4": {
        "gender": "female",
        "skin": "#f1d4be",
        "hair": "#4a3126",
        "style": "twintail",
        "iris": (118, 74, 44),
        "lip_hex": "#d97582",
        "jaw_width": 0.79,
        "chin_width": 0.70,
        "chin_jut": 0.88,
        "cheek_hollow": -0.32,
        "cheek_bone": 0.92,
        "brow_ridge": 0.42,
        "nose_len": 0.86,
        "nose_width": 0.82,
        "nose_bridge": 0.82,
        "lip_full": 1.14,
        "mouth_curve": 0.0006,
        "mouth_asym": 0.0,
        "lid_droop": 0.02,
        "brow_tilt": -0.08,
        "brow_arch": 0.006,
        "asym_brow": 0.0,
        "bag_alpha": 88,
        "furrow": 1,
        "stubble": 0.0,
        "freckles": True,
        "hair_clips": True,
        "blush": 110,
    },
}

OUTFIT_COLORS: dict[int, dict[str, tuple[str, str, str]]] = {
    1: {
        "m1": ("#385170", "#9fd3c7", "#222831"),
        "f1": ("#cfd8dc", "#455a64", "#263238"),
        "m2": ("#2e4057", "#d4a373", "#1b2430"),
        "m3": ("#3e424b", "#7c8496", "#1f2229"),
        "m4": ("#4a5d4e", "#c9b79c", "#252926"),
        "f2": ("#2c2c34", "#b56576", "#1e1e24"),
        "f3": ("#3b4d61", "#e0a458", "#202a36"),
        "f4": ("#6b705c", "#ddbea9", "#2b2d26"),
    },
    2: {
        "m1": ("#2b2d42", "#ef233c", "#1a1b26"),
        "f1": ("#6d597a", "#eaac8b", "#25202b"),
        "m2": ("#432818", "#bb9457", "#241811"),
        "m3": ("#1d3557", "#a8dadc", "#141e2e"),
        "m4": ("#5f506b", "#b8a9c9", "#26212c"),
        "f2": ("#7f5539", "#ddb892", "#2c221b"),
        "f3": ("#2f3e46", "#84a98c", "#1b2429"),
        "f4": ("#3d5a80", "#ee6c4d", "#1e2b3d"),
    },
    3: {
        "m1": ("#4a4e69", "#f2e9e4", "#22223b"),
        "f1": ("#52796f", "#cad2c5", "#22332f"),
        "m2": ("#bc4749", "#f2e8cf", "#2a2424"),
        "m3": ("#343a40", "#00f5d4", "#1c1f22"),
        "m4": ("#3d405b", "#f2cc8f", "#1f2130"),
        "f2": ("#9c6644", "#ede0d4", "#2e221a"),
        "f3": ("#495057", "#ff9f1c", "#212529"),
        "f4": ("#5e548e", "#e0b1cb", "#231942"),
    },
    4: {
        "m1": ("#1b263b", "#e0e1dd", "#0d1b2a"),
        "f1": ("#3c096c", "#ff9e00", "#1d0833"),
        "m2": ("#242423", "#f5cb5c", "#141414"),
        "m3": ("#161a1d", "#b1a7a6", "#0b090a"),
        "m4": ("#2b2d42", "#8d99ae", "#161722"),
        "f2": ("#590d22", "#ffb3c1", "#2b0711"),
        "f3": ("#14213d", "#fca311", "#0a1120"),
        "f4": ("#283618", "#dda15e", "#18210f"),
    },
    5: {
        "m1": ("#9b2226", "#ee9b00", "#261415"),
        "f1": ("#6c584c", "#f0ead2", "#2b231f"),
        "m2": ("#b08900", "#fff3b0", "#2b2200"),
        "m3": ("#ca6702", "#e9d8a6", "#2b1b0a"),
        "m4": ("#005f73", "#94d2bd", "#0a252b"),
        "f2": ("#7209b7", "#4cc9f0", "#210636"),
        "f3": ("#003566", "#ffd60a", "#001d3d"),
        "f4": ("#52b788", "#d8f3dc", "#1b4332"),
    },
}

ROLE_CODES: dict[str, str] = {
    "m1": "ENG-FS",
    "f1": "PROD-OPS",
    "m2": "TEAM-LD",
    "m3": "ARCH-P0",
    "m4": "UX-NAP",
    "f2": "KEY-ACCT",
    "f3": "PM-AGILE",
    "f4": "INTERN",
}


# ===========================================================================
# 2. Color, Font & PNG Caching Utilities
# ===========================================================================

FONT_CANDIDATES: dict[str, list[str]] = {
    "sans_bold": [
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/remy-style-packs/PlusJakartaSans-Bold.ttf",
    ],
    "sans": [
        "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
        "/usr/share/fonts/truetype/remy-style-packs/SpaceGrotesk-Regular.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ],
    "mono_bold": [
        "/usr/share/fonts/truetype/liberation2/LiberationMono-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ],
    "mono": [
        "/usr/share/fonts/truetype/remy-style-packs/RobotoMono-Regular.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf",
        "/usr/share/fonts/truetype/noto/NotoSansMono-Regular.ttf",
    ],
}

_FONT_CACHE: dict[tuple[str, int], ImageFont.FreeTypeFont | ImageFont.ImageFont] = {}
_PNG_CACHE: dict[str, bytes] = {}


def get_font(kind: str, size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    key = (kind, size)
    if key in _FONT_CACHE:
        return _FONT_CACHE[key]
    for candidate in FONT_CANDIDATES.get(kind, []):
        p = pathlib.Path(candidate)
        if p.is_file():
            font = ImageFont.truetype(str(p), size=size)
            _FONT_CACHE[key] = font
            return font
    try:
        font = ImageFont.load_default(size=size)
    except TypeError:
        font = ImageFont.load_default()
    _FONT_CACHE[key] = font
    return font


def hex_rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def hex_rgba_f(h: str, alpha: float = 1.0) -> tuple[float, float, float, float]:
    r, g, b = hex_rgb(h)
    return (r / 255.0, g / 255.0, b / 255.0, alpha)


def clamp_rgb(r: float, g: float, b: float) -> tuple[int, int, int]:
    return (
        int(max(0, min(255, round(r)))),
        int(max(0, min(255, round(g)))),
        int(max(0, min(255, round(b)))),
    )


def mix_rgb(c1: tuple[int, int, int], c2: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    return clamp_rgb(
        c1[0] * (1.0 - t) + c2[0] * t,
        c1[1] * (1.0 - t) + c2[1] * t,
        c1[2] * (1.0 - t) + c2[2] * t,
    )


def encode_png(img: Image.Image, compress_level: int = 5) -> bytes:
    bio = io.BytesIO()
    img.convert("RGB").save(bio, format="PNG", compress_level=compress_level)
    return bio.getvalue()


def height_to_normal_png(height_map: np.ndarray, strength: float = 2.2) -> bytes:
    """Converts a 2D float32 height field into a tangent-space RGB normal map PNG."""
    h = np.asarray(height_map, dtype=np.float32)
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5 * strength
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5 * strength
    nx = -dx
    ny = -dy
    nz = np.ones_like(h, dtype=np.float32)
    inv_len = 1.0 / np.sqrt(np.maximum(1e-8, nx * nx + ny * ny + nz * nz))
    rgb = np.stack(
        [
            np.clip((nx * inv_len * 0.5 + 0.5) * 255.0, 0, 255),
            np.clip((ny * inv_len * 0.5 + 0.5) * 255.0, 0, 255),
            np.clip((nz * inv_len * 0.5 + 0.5) * 255.0, 128, 255),
        ],
        axis=-1,
    ).astype(np.uint8)
    return encode_png(Image.fromarray(rgb, mode="RGB"), compress_level=5)


def pack_mr_png(
    roughness: np.ndarray | float,
    metallic: np.ndarray | float,
    ao: np.ndarray | float = 1.0,
    size: tuple[int, int] = (256, 256),
) -> bytes:
    """Packs glTF 2.0 ORM texture: R = Ambient Occlusion, G = Roughness, B = Metallic."""
    w, h = size
    r_arr = np.broadcast_to(np.asarray(ao, dtype=np.float32), (h, w))
    g_arr = np.broadcast_to(np.asarray(roughness, dtype=np.float32), (h, w))
    b_arr = np.broadcast_to(np.asarray(metallic, dtype=np.float32), (h, w))
    rgb = np.stack(
        [
            np.clip(r_arr * 255.0, 0, 255),
            np.clip(g_arr * 255.0, 0, 255),
            np.clip(b_arr * 255.0, 0, 255),
        ],
        axis=-1,
    ).astype(np.uint8)
    return encode_png(Image.fromarray(rgb, mode="RGB"), compress_level=5)


# ===========================================================================
# 3. Vectorized 3D Mesh Primitives, Parallel-Transport Lofts & Normal Welding
# ===========================================================================

@dataclasses.dataclass
class SubMesh:
    pos: np.ndarray   # (N, 3) float32
    norm: np.ndarray  # (N, 3) float32
    uv: np.ndarray    # (N, 2) float32
    idx: np.ndarray   # (M, 3) uint32


def normalize_vecs(v: np.ndarray, fallback: tuple[float, float, float] = (0.0, 0.0, 1.0)) -> np.ndarray:
    arr = np.asarray(v, dtype=np.float32)
    lens = np.linalg.norm(arr, axis=-1, keepdims=True)
    valid = lens > 1e-8
    safe_lens = np.where(valid, lens, 1.0)
    out = arr / safe_lens
    fb = np.asarray(fallback, dtype=np.float32)
    out = np.where(valid, out, fb)
    return out.astype(np.float32)


def compute_smooth_normals(
    pos: np.ndarray,
    tris: np.ndarray,
    weld_pairs: tuple[np.ndarray, np.ndarray] | None = None,
) -> np.ndarray:
    """Computes area-weighted smooth vertex normals with optional seam-pair welding."""
    p = np.asarray(pos, dtype=np.float32)
    t = np.asarray(tris, dtype=np.int64)
    acc = np.zeros_like(p, dtype=np.float32)
    if len(t) > 0:
        v0 = p[t[:, 0]]
        v1 = p[t[:, 1]]
        v2 = p[t[:, 2]]
        fn = np.cross(v1 - v0, v2 - v0)
        np.add.at(acc, t[:, 0], fn)
        np.add.at(acc, t[:, 1], fn)
        np.add.at(acc, t[:, 2], fn)
    if weld_pairs is not None:
        ia, ib = weld_pairs
        combined = acc[ia] + acc[ib]
        acc[ia] = combined
        acc[ib] = combined
    return normalize_vecs(acc, fallback=(0.0, 1.0, 0.0))


def merge_submeshes(parts: list[SubMesh]) -> SubMesh:
    valid = [p for p in parts if len(p.pos) > 0 and len(p.idx) > 0]
    if not valid:
        raise ValueError("merge_submeshes received empty parts list")
    if len(valid) == 1:
        return valid[0]
    pos_list: list[np.ndarray] = []
    norm_list: list[np.ndarray] = []
    uv_list: list[np.ndarray] = []
    idx_list: list[np.ndarray] = []
    v_offset = 0
    for part in valid:
        pos_list.append(part.pos)
        norm_list.append(part.norm)
        uv_list.append(part.uv)
        idx_list.append(part.idx.astype(np.uint32) + v_offset)
        v_offset += len(part.pos)
    return SubMesh(
        pos=np.concatenate(pos_list, axis=0).astype(np.float32),
        norm=np.concatenate(norm_list, axis=0).astype(np.float32),
        uv=np.concatenate(uv_list, axis=0).astype(np.float32),
        idx=np.concatenate(idx_list, axis=0).astype(np.uint32),
    )


def transform_submesh(
    mesh: SubMesh,
    translate: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot_xyz: tuple[float, float, float] = (0.0, 0.0, 0.0),
    scale: tuple[float, float, float] | float = 1.0,
) -> SubMesh:
    if isinstance(scale, (int, float)):
        sx = sy = sz = float(scale)
    else:
        sx, sy, sz = float(scale[0]), float(scale[1]), float(scale[2])
    rx, ry, rz = rot_xyz
    cx, sx_r = math.cos(rx), math.sin(rx)
    cy, sy_r = math.cos(ry), math.sin(ry)
    cz, sz_r = math.cos(rz), math.sin(rz)

    rot_x = np.array([[1, 0, 0], [0, cx, -sx_r], [0, sx_r, cx]], dtype=np.float32)
    rot_y = np.array([[cy, 0, sy_r], [0, 1, 0], [-sy_r, 0, cy]], dtype=np.float32)
    rot_z = np.array([[cz, -sz_r, 0], [sz_r, cz, 0], [0, 0, 1]], dtype=np.float32)
    rot = rot_z @ rot_y @ rot_x

    s_vec = np.array([sx, sy, sz], dtype=np.float32)
    inv_s = np.array([1.0 / sx, 1.0 / sy, 1.0 / sz], dtype=np.float32)

    p = (mesh.pos * s_vec) @ rot.T + np.asarray(translate, dtype=np.float32)
    n = normalize_vecs((mesh.norm * inv_s) @ rot.T)
    idx = mesh.idx[:, [0, 2, 1]].copy() if (sx * sy * sz) < 0 else mesh.idx.copy()
    return SubMesh(pos=p.astype(np.float32), norm=n, uv=mesh.uv.copy(), idx=idx)


def mirror_x_submesh(mesh: SubMesh) -> SubMesh:
    """Mirrors a SubMesh across X=0 and flips triangle winding to preserve outward CCW normals."""
    p = mesh.pos.copy()
    p[:, 0] = -p[:, 0]
    n = mesh.norm.copy()
    n[:, 0] = -n[:, 0]
    idx = mesh.idx[:, [0, 2, 1]].copy()
    return SubMesh(pos=p, norm=n, uv=mesh.uv.copy(), idx=idx)


def loft_rings_grid(
    rings: np.ndarray,
    *,
    closed_u: bool = True,
    cap_start: bool = False,
    cap_end: bool = False,
    u_range: tuple[float, float] = (0.0, 1.0),
    v_range: tuple[float, float] = (1.0, 0.0),
    flip_winding: bool = False,
) -> SubMesh:
    """
    Builds a smooth UV-mapped surface from `rings` of shape (NR, NU, 3).
    When `closed_u` is True and `rings[:, 0]` coincides with `rings[:, -1]`,
    welds seam normals across col 0 and col NU-1 for seamless shading.
    """
    nr, nu, _ = rings.shape
    pos_parts: list[np.ndarray] = [rings.reshape(-1, 3).astype(np.float32)]

    u_lin = np.linspace(u_range[0], u_range[1], nu, dtype=np.float32)[None, :]
    v_lin = np.linspace(v_range[0], v_range[1], nr, dtype=np.float32)[:, None]
    uv_grid = np.stack([np.broadcast_to(u_lin, (nr, nu)), np.broadcast_to(v_lin, (nr, nu))], axis=-1)
    uv_parts: list[np.ndarray] = [uv_grid.reshape(-1, 2)]

    ii = np.arange(nr - 1, dtype=np.uint32)[:, None]
    jj = np.arange(nu - 1, dtype=np.uint32)[None, :]
    p00 = ii * nu + jj
    p01 = ii * nu + (jj + 1)
    p10 = (ii + 1) * nu + jj
    p11 = (ii + 1) * nu + (jj + 1)

    t1 = np.stack([p00, p01, p11], axis=-1).reshape(-1, 3)
    t2 = np.stack([p00, p11, p10], axis=-1).reshape(-1, 3)
    tris_list: list[np.ndarray] = [t1, t2]

    next_v = nr * nu
    if cap_start:
        c0 = rings[0, :-1 if closed_u else nu].mean(axis=0, keepdims=True).astype(np.float32)
        pos_parts.append(c0)
        uv_parts.append(np.array([[0.5 * (u_range[0] + u_range[1]), v_range[0]]], dtype=np.float32))
        c_idx = np.uint32(next_v)
        next_v += 1
        j_cap = np.arange(nu - 1, dtype=np.uint32)
        cap_tris = np.stack([np.full_like(j_cap, c_idx), j_cap + 1, j_cap], axis=-1)
        tris_list.append(cap_tris)

    if cap_end:
        c1 = rings[-1, :-1 if closed_u else nu].mean(axis=0, keepdims=True).astype(np.float32)
        pos_parts.append(c1)
        uv_parts.append(np.array([[0.5 * (u_range[0] + u_range[1]), v_range[1]]], dtype=np.float32))
        c_idx = np.uint32(next_v)
        next_v += 1
        base_row = np.uint32((nr - 1) * nu)
        j_cap = np.arange(nu - 1, dtype=np.uint32)
        cap_tris = np.stack([np.full_like(j_cap, c_idx), base_row + j_cap, base_row + j_cap + 1], axis=-1)
        tris_list.append(cap_tris)

    all_pos = np.concatenate(pos_parts, axis=0)
    all_uv = np.concatenate(uv_parts, axis=0)
    all_tris = np.concatenate(tris_list, axis=0).astype(np.uint32)
    if flip_winding:
        all_tris = all_tris[:, [0, 2, 1]].copy()

    weld: tuple[np.ndarray, np.ndarray] | None = None
    if closed_u:
        rows = np.arange(nr, dtype=np.int64)
        weld = (rows * nu, rows * nu + (nu - 1))

    norms = compute_smooth_normals(all_pos, all_tris, weld_pairs=weld)
    return SubMesh(pos=all_pos, norm=norms, uv=all_uv, idx=all_tris)


def eval_catmull_spline(ctrl_pts: np.ndarray | list[tuple[float, float, float]], n_steps: int) -> np.ndarray:
    """Evaluates a smooth Catmull-Rom curve through `ctrl_pts` with `n_steps` samples."""
    pts = np.asarray(ctrl_pts, dtype=np.float32)
    k = len(pts)
    if k == 2:
        t = np.linspace(0.0, 1.0, n_steps, dtype=np.float32)[:, None]
        return (1.0 - t) * pts[0] + t * pts[1]
    padded = np.vstack([2.0 * pts[0] - pts[1], pts, 2.0 * pts[-1] - pts[-2]])
    u_total = np.linspace(0.0, float(k - 1), n_steps, dtype=np.float32)
    seg = np.minimum(u_total.astype(np.int32), k - 2)
    t = (u_total - seg)[:, None]
    p0 = padded[seg]
    p1 = padded[seg + 1]
    p2 = padded[seg + 2]
    p3 = padded[seg + 3]
    t2 = t * t
    t3 = t2 * t
    out = 0.5 * (
        (2.0 * p1)
        + (-p0 + p2) * t
        + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
        + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
    )
    return out.astype(np.float32)


def loft_bezier_lock(
    ctrl_pts: list[tuple[float, float, float]] | np.ndarray,
    radii: list[float] | np.ndarray,
    *,
    aspect: float = 0.58,
    groove: float = 0.12,
    twist: float = 0.0,
    n_steps: int = 14,
    n_sides: int = 8,
    out_hint: tuple[float, float, float] | None = None,
    head_center: tuple[float, float, float] = (0.0, 0.145, -0.012),
    cap_ends: bool = True,
    u_range: tuple[float, float] = (0.0, 1.0),
    v_range: tuple[float, float] = (0.0, 1.0),
) -> SubMesh:
    """
    Lofts a tapered 3D sculpted tube/ribbon (hair lock, eyebrow, sleeve, finger,
    collar wing, headphone band, lapel, or cord) along `ctrl_pts` using a
    rotation-minimizing frame whose normal aligns outward from `head_center` / `out_hint`.
    """
    curve = eval_catmull_spline(ctrl_pts, n_steps)
    r_ctrl = np.asarray(radii, dtype=np.float32)
    r_prof = np.interp(
        np.linspace(0.0, 1.0, n_steps, dtype=np.float32),
        np.linspace(0.0, 1.0, len(r_ctrl), dtype=np.float32),
        r_ctrl,
    ).astype(np.float32)

    tangents = np.zeros_like(curve)
    tangents[0] = curve[1] - curve[0]
    tangents[-1] = curve[-1] - curve[-2]
    if n_steps > 2:
        tangents[1:-1] = curve[2:] - curve[:-2]
    tangents = normalize_vecs(tangents, fallback=(0.0, -1.0, 0.0))

    if out_hint is not None:
        ref0 = np.asarray(out_hint, dtype=np.float32)
    else:
        ref0 = curve[0] - np.asarray(head_center, dtype=np.float32)
        if float(np.linalg.norm(ref0)) < 1e-5:
            ref0 = np.array([0.0, 0.0, 1.0], dtype=np.float32)

    t0 = tangents[0]
    n0 = ref0 - np.dot(ref0, t0) * t0
    if float(np.linalg.norm(n0)) < 1e-5:
        alt = np.array([1.0, 0.0, 0.0], dtype=np.float32) if abs(float(t0[0])) < 0.85 else np.array([0.0, 1.0, 0.0], dtype=np.float32)
        n0 = alt - np.dot(alt, t0) * t0
    n0 = n0 / max(1e-8, float(np.linalg.norm(n0)))

    normals = np.zeros_like(curve)
    binormals = np.zeros_like(curve)
    normals[0] = n0
    binormals[0] = np.cross(t0, n0)

    for k in range(1, n_steps):
        tk_prev = tangents[k - 1]
        tk = tangents[k]
        nk_prev = normals[k - 1]
        axis = np.cross(tk_prev, tk)
        sin_a = float(np.linalg.norm(axis))
        cos_a = float(np.clip(np.dot(tk_prev, tk), -1.0, 1.0))
        if sin_a > 1e-6:
            ax = axis / sin_a
            nk = nk_prev * cos_a + np.cross(ax, nk_prev) * sin_a + ax * np.dot(ax, nk_prev) * (1.0 - cos_a)
        else:
            nk = nk_prev.copy()
        nk = nk - np.dot(nk, tk) * tk
        nk = nk / max(1e-8, float(np.linalg.norm(nk)))
        normals[k] = nk
        binormals[k] = np.cross(tk, nk)

    phi = np.linspace(0.0, 2.0 * math.pi, n_sides + 1, dtype=np.float32)[None, :]
    t_param = np.linspace(0.0, 1.0, n_steps, dtype=np.float32)[:, None]
    ang = phi + t_param * twist

    ridge = 1.0 + groove * np.cos(3.0 * phi) * (1.0 - 0.5 * t_param)
    rn = (r_prof[:, None] * aspect) * ridge
    rb = r_prof[:, None] * ridge

    rings = (
        curve[:, None, :]
        + (rn * np.cos(ang))[:, :, None] * normals[:, None, :]
        + (rb * np.sin(ang))[:, :, None] * binormals[:, None, :]
    )
    return loft_rings_grid(
        rings,
        closed_u=True,
        cap_start=cap_ends,
        cap_end=cap_ends,
        u_range=u_range,
        v_range=v_range,
        flip_winding=False,
    )


def build_uv_sphere(
    center: tuple[float, float, float],
    radius: float | tuple[float, float, float],
    n_lat: int = 16,
    n_lon: int = 24,
    front_pole_z: bool = False,
) -> SubMesh:
    """
    Builds a smooth UV sphere. When `front_pole_z` is True (used for 3D eyeballs),
    the anterior pole faces directly +Z so radial iris/pupil UVs map cleanly.
    """
    if isinstance(radius, (int, float)):
        rx = ry = rz = float(radius)
    else:
        rx, ry, rz = float(radius[0]), float(radius[1]), float(radius[2])

    cx, cy, cz = center
    if front_pole_z:
        alpha = np.linspace(math.pi, 0.0, n_lat, dtype=np.float32)[:, None]
        phi = np.linspace(0.0, 2.0 * math.pi, n_lon + 1, dtype=np.float32)[None, :]
        sin_a = np.sin(alpha)
        x = cx + rx * sin_a * np.cos(phi)
        y = cy + ry * sin_a * np.sin(phi)
        z = cz + rz * np.cos(alpha) * np.ones_like(phi)
        rings = np.stack([x, y, z], axis=-1)
        mesh = loft_rings_grid(rings, closed_u=True, v_range=(1.0, 0.0))
        rel_x = (mesh.pos[:, 0] - cx) / max(1e-6, rx)
        rel_y = (mesh.pos[:, 1] - cy) / max(1e-6, ry)
        rel_z = (mesh.pos[:, 2] - cz) / max(1e-6, rz)
        scale_f = np.where(rel_z >= 0.0, 0.48, 0.48 * (1.0 + (0.04 / np.maximum(0.15, np.hypot(rel_x, rel_y)))))
        u = np.clip(0.5 + rel_x * scale_f, 0.01, 0.99)
        v = np.clip(0.5 - rel_y * scale_f, 0.01, 0.99)
        mesh.uv = np.stack([u, v], axis=-1).astype(np.float32)
        return mesh

    lat = np.linspace(-0.5 * math.pi, 0.5 * math.pi, n_lat, dtype=np.float32)[:, None]
    theta = np.linspace(-math.pi, math.pi, n_lon + 1, dtype=np.float32)[None, :]
    cos_l = np.cos(lat)
    x = cx + rx * cos_l * np.sin(theta)
    y = cy + ry * np.sin(lat) * np.ones_like(theta)
    z = cz + rz * cos_l * np.cos(theta)
    rings = np.stack([x, y, z], axis=-1)
    return loft_rings_grid(rings, closed_u=True, v_range=(1.0, 0.0))


def build_face_box(
    size: tuple[float, float, float],
    center: tuple[float, float, float] = (0.0, 0.0, 0.0),
    face_uvs: dict[int, tuple[float, float, float, float]] | None = None,
    default_uv: tuple[float, float, float, float] = (0.02, 0.02, 0.98, 0.98),
) -> SubMesh:
    """
    Builds a crisp 24-vertex 6-face box with exact per-face UV rectangles:
      0: +Z (front), 1: -Z (back), 2: +Y (top), 3: -Y (bottom), 4: +X (right), 5: -X (left).
    """
    hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
    cx, cy, cz = center
    faces_v = [
        [(-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)],
        [(hx, -hy, -hz), (-hx, -hy, -hz), (-hx, hy, -hz), (hx, hy, -hz)],
        [(-hx, hy, hz), (hx, hy, hz), (hx, hy, -hz), (-hx, hy, -hz)],
        [(-hx, -hy, -hz), (hx, -hy, -hz), (hx, -hy, hz), (-hx, -hy, hz)],
        [(hx, -hy, hz), (hx, -hy, -hz), (hx, hy, -hz), (hx, hy, hz)],
        [(-hx, -hy, -hz), (-hx, -hy, hz), (-hx, hy, hz), (-hx, hy, -hz)],
    ]
    faces_n = [
        (0.0, 0.0, 1.0),
        (0.0, 0.0, -1.0),
        (0.0, 1.0, 0.0),
        (0.0, -1.0, 0.0),
        (1.0, 0.0, 0.0),
        (-1.0, 0.0, 0.0),
    ]
    pos = np.zeros((24, 3), dtype=np.float32)
    norm = np.zeros((24, 3), dtype=np.float32)
    uv = np.zeros((24, 2), dtype=np.float32)
    tris: list[tuple[int, int, int]] = []
    uv_map = face_uvs or {}

    for fi in range(6):
        base = fi * 4
        for vi in range(4):
            vx, vy, vz = faces_v[fi][vi]
            pos[base + vi] = (cx + vx, cy + vy, cz + vz)
            norm[base + vi] = faces_n[fi]
        u0, v0, u1, v1 = uv_map.get(fi, default_uv)
        uv[base + 0] = (u0, v1)
        uv[base + 1] = (u1, v1)
        uv[base + 2] = (u1, v0)
        uv[base + 3] = (u0, v0)
        tris.append((base + 0, base + 1, base + 2))
        tris.append((base + 0, base + 2, base + 3))

    return SubMesh(pos=pos, norm=norm, uv=uv, idx=np.asarray(tris, dtype=np.uint32))


def build_rounded_slab(
    width: float,
    height: float,
    depth: float,
    radius: float,
    center: tuple[float, float, float] = (0.0, 0.0, 0.0),
    n_corner: int = 4,
) -> SubMesh:
    """Builds a smooth chamfered/rounded-corner 3D slab extruded along Y with exact CCW outward normals."""
    r_eff = min(radius, width * 0.48, depth * 0.48)
    hw = max(1e-4, width * 0.5 - r_eff)
    hd = max(1e-4, depth * 0.5 - r_eff)
    hh = height * 0.5
    cx, cy, cz = center

    # Counter-clockwise around +Y: (-X,-Z) -> (-X,+Z) -> (+X,+Z) -> (+X,-Z)
    corners = [
        (-hw, -hd, -math.pi, -0.5 * math.pi),
        (-hw, hd, -0.5 * math.pi, 0.0),
        (hw, hd, 0.0, 0.5 * math.pi),
        (hw, -hd, 0.5 * math.pi, math.pi),
    ]
    prof_xz: list[tuple[float, float]] = []
    for ox, oz, a0, a1 in corners:
        for s in range(n_corner):
            ang = a0 + (a1 - a0) * (s / n_corner)
            prof_xz.append((ox + r_eff * math.sin(ang), oz + r_eff * math.cos(ang)))
    prof_xz.append(prof_xz[0])
    xz = np.asarray(prof_xz, dtype=np.float32)

    bevel = min(r_eff * 0.45, hh * 0.38)
    sh = max(0.76, 1.0 - bevel / max(1e-4, max(width, depth)) * 0.5)
    levels = [
        (-hh, sh),
        (-hh + bevel, 1.0),
        (hh - bevel, 1.0),
        (hh, sh),
    ]
    rings = np.zeros((len(levels), len(xz), 3), dtype=np.float32)
    for li, (ly, sc) in enumerate(levels):
        rings[li, :, 0] = cx + xz[:, 0] * sc
        rings[li, :, 1] = cy + ly
        rings[li, :, 2] = cz + xz[:, 1] * sc
    return loft_rings_grid(rings, closed_u=True, cap_start=True, cap_end=True)


# ===========================================================================
# 4. Spec-Compliant Binary glTF 2.0 (.glb) Builder With Normal + MR Maps
# ===========================================================================

class GlbSceneBuilder:
    """Clean binary glTF 2.0 builder with POSITION, NORMAL, TEXCOORD_0,
    baseColorTexture, normalTexture, metallicRoughnessTexture, occlusionTexture,
    emissiveTexture, and hierarchical rig nodes."""

    def __init__(self) -> None:
        self.buffer_views: list[dict[str, Any]] = []
        self.bv_blobs: list[bytes] = []
        self.accessors: list[dict[str, Any]] = []
        self.images: list[dict[str, Any]] = []
        self.textures: list[dict[str, Any]] = []
        self.samplers: list[dict[str, Any]] = [
            {"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}
        ]
        self.materials: list[dict[str, Any]] = []
        self.meshes: list[dict[str, Any]] = []
        self.nodes: list[dict[str, Any]] = []
        self.root_nodes: list[int] = []
        self._png_tex_dedup: dict[int, int] = {}

    def _add_buffer_view(self, raw: bytes, target: int | None = None) -> int:
        idx = len(self.buffer_views)
        bv: dict[str, Any] = {"buffer": 0, "byteOffset": 0, "byteLength": len(raw)}
        if target is not None:
            bv["target"] = target
        self.buffer_views.append(bv)
        self.bv_blobs.append(raw)
        return idx

    def add_png_texture(self, png_bytes: bytes) -> int:
        sig = hash(png_bytes)
        if sig in self._png_tex_dedup:
            return self._png_tex_dedup[sig]
        bv_idx = self._add_buffer_view(png_bytes, target=None)
        img_idx = len(self.images)
        self.images.append({"bufferView": bv_idx, "mimeType": "image/png"})
        tex_idx = len(self.textures)
        self.textures.append({"sampler": 0, "source": img_idx})
        self._png_tex_dedup[sig] = tex_idx
        return tex_idx

    def add_material(
        self,
        name: str,
        *,
        base_color: tuple[float, float, float, float] = (1.0, 1.0, 1.0, 1.0),
        base_tex: int | None = None,
        normal_tex: int | None = None,
        normal_scale: float = 1.0,
        mr_tex: int | None = None,
        ao_tex: int | None = None,
        ao_strength: float = 0.75,
        emissive_tex: int | None = None,
        emissive_factor: tuple[float, float, float] | None = None,
        roughness: float = 0.55,
        metallic: float = 0.04,
        alpha_mode: str = "OPAQUE",
        double_sided: bool = False,
    ) -> int:
        pbr: dict[str, Any] = {
            "baseColorFactor": [float(c) for c in base_color],
            "roughnessFactor": 1.0 if mr_tex is not None else float(roughness),
            "metallicFactor": 1.0 if mr_tex is not None else float(metallic),
        }
        if base_tex is not None:
            pbr["baseColorTexture"] = {"index": int(base_tex)}
        if mr_tex is not None:
            pbr["metallicRoughnessTexture"] = {"index": int(mr_tex)}

        mat: dict[str, Any] = {"name": name, "pbrMetallicRoughness": pbr}
        if normal_tex is not None:
            mat["normalTexture"] = {"index": int(normal_tex), "scale": float(normal_scale)}
        if ao_tex is not None:
            mat["occlusionTexture"] = {"index": int(ao_tex), "strength": float(ao_strength)}
        if emissive_tex is not None:
            mat["emissiveTexture"] = {"index": int(emissive_tex)}
        if emissive_factor is not None:
            mat["emissiveFactor"] = [float(x) for x in emissive_factor]
        if alpha_mode != "OPAQUE":
            mat["alphaMode"] = alpha_mode
        if double_sided:
            mat["doubleSided"] = True

        idx = len(self.materials)
        self.materials.append(mat)
        return idx

    def _add_primitive(self, sub: SubMesh, material_idx: int) -> dict[str, Any]:
        pos = np.ascontiguousarray(sub.pos, dtype=np.float32)
        norm = np.ascontiguousarray(normalize_vecs(sub.norm), dtype=np.float32)
        uv = np.ascontiguousarray(sub.uv, dtype=np.float32)

        pos_bv = self._add_buffer_view(pos.tobytes(), target=34962)
        pos_acc = len(self.accessors)
        self.accessors.append(
            {
                "bufferView": pos_bv,
                "componentType": 5126,
                "count": int(len(pos)),
                "type": "VEC3",
                "min": [float(x) for x in pos.min(axis=0)],
                "max": [float(x) for x in pos.max(axis=0)],
            }
        )

        norm_bv = self._add_buffer_view(norm.tobytes(), target=34962)
        norm_acc = len(self.accessors)
        self.accessors.append(
            {
                "bufferView": norm_bv,
                "componentType": 5126,
                "count": int(len(norm)),
                "type": "VEC3",
            }
        )

        uv_bv = self._add_buffer_view(uv.tobytes(), target=34962)
        uv_acc = len(self.accessors)
        self.accessors.append(
            {
                "bufferView": uv_bv,
                "componentType": 5126,
                "count": int(len(uv)),
                "type": "VEC2",
            }
        )

        flat_idx = sub.idx.reshape(-1)
        if len(pos) <= 65535:
            idx_arr = np.ascontiguousarray(flat_idx, dtype=np.uint16)
            comp_type = 5123
        else:
            idx_arr = np.ascontiguousarray(flat_idx, dtype=np.uint32)
            comp_type = 5125

        idx_bv = self._add_buffer_view(idx_arr.tobytes(), target=34963)
        idx_acc = len(self.accessors)
        self.accessors.append(
            {
                "bufferView": idx_bv,
                "componentType": comp_type,
                "count": int(len(idx_arr)),
                "type": "SCALAR",
            }
        )

        return {
            "attributes": {
                "POSITION": pos_acc,
                "NORMAL": norm_acc,
                "TEXCOORD_0": uv_acc,
            },
            "indices": idx_acc,
            "material": int(material_idx),
        }

    def add_mesh(self, name: str, primitives: list[tuple[SubMesh, int]]) -> int:
        prims = [self._add_primitive(sub, mat_idx) for sub, mat_idx in primitives]
        mesh_idx = len(self.meshes)
        self.meshes.append({"name": name, "primitives": prims})
        return mesh_idx

    def add_node(
        self,
        name: str,
        *,
        mesh_idx: int | None = None,
        translation: tuple[float, float, float] | None = None,
        rotation_quat: tuple[float, float, float, float] | None = None,
        scale: tuple[float, float, float] | None = None,
        children: list[int] | None = None,
        is_root: bool = True,
    ) -> int:
        node: dict[str, Any] = {"name": name}
        if mesh_idx is not None:
            node["mesh"] = int(mesh_idx)
        if translation is not None:
            node["translation"] = [float(x) for x in translation]
        if rotation_quat is not None:
            node["rotation"] = [float(x) for x in rotation_quat]
        if scale is not None:
            node["scale"] = [float(x) for x in scale]
        if children:
            node["children"] = [int(c) for c in children]

        idx = len(self.nodes)
        self.nodes.append(node)
        if is_root:
            self.root_nodes.append(idx)
        return idx

    def save(self, path: pathlib.Path) -> int:
        path.parent.mkdir(parents=True, exist_ok=True)
        bin_buf = bytearray()
        for idx, blob in enumerate(self.bv_blobs):
            rem = len(bin_buf) % 4
            if rem:
                bin_buf.extend(b"\x00" * (4 - rem))
            self.buffer_views[idx]["byteOffset"] = len(bin_buf)
            self.buffer_views[idx]["byteLength"] = len(blob)
            bin_buf.extend(blob)
        rem = len(bin_buf) % 4
        if rem:
            bin_buf.extend(b"\x00" * (4 - rem))

        gltf: dict[str, Any] = {
            "asset": {
                "version": "2.0",
                "generator": "overtime-liars-stylized-realistic-sculptor-v3",
            },
            "scene": 0,
            "scenes": [{"name": "Scene", "nodes": self.root_nodes}],
            "nodes": self.nodes,
            "meshes": self.meshes,
            "materials": self.materials,
            "accessors": self.accessors,
            "bufferViews": self.buffer_views,
            "buffers": [{"byteLength": len(bin_buf)}],
        }
        if self.textures:
            gltf["samplers"] = self.samplers
            gltf["images"] = self.images
            gltf["textures"] = self.textures

        json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
        jpad = (4 - (len(json_bytes) % 4)) % 4
        if jpad:
            json_bytes += b" " * jpad

        total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_buf)
        with open(path, "wb") as f:
            f.write(struct.pack("<III", GLB_MAGIC, 2, total_len))
            f.write(struct.pack("<II", len(json_bytes), CHUNK_JSON))
            f.write(json_bytes)
            f.write(struct.pack("<II", len(bin_buf), CHUNK_BIN))
            f.write(bin_buf)
        return total_len


# ===========================================================================
# 5. High-Craft PBR Texture + Normal + MetallicRoughness Generators
# ===========================================================================

def get_eyeball_png(iris_rgb: tuple[int, int, int]) -> bytes:
    """Generates a crisp 256x256 3D eyeball texture (sclera veins, limbal ring, fibrous iris, pupil)."""
    key = f"eye_{iris_rgb[0]}_{iris_rgb[1]}_{iris_rgb[2]}"
    if key in _PNG_CACHE:
        return _PNG_CACHE[key]

    W = H = 256
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    dx = (xx - 127.5) / 127.5
    dy = (yy - 127.5) / 127.5
    r = np.hypot(dx, dy)
    ang = np.arctan2(dy, dx)

    vein_wave = np.abs(np.sin(ang * 13.0 + r * 9.0) * np.cos(ang * 7.0 - r * 6.0))
    outer_tint = np.clip((r - 0.36) / 0.55, 0.0, 1.0)
    vein = (vein_wave > 0.84).astype(np.float32) * outer_tint * 0.45

    sr = 246.0 - outer_tint * 14.0 + vein * 6.0
    sg = 243.0 - outer_tint * 24.0 - vein * 22.0
    sb = 240.0 - outer_tint * 22.0 - vein * 20.0

    ir, ig, ib = iris_rgb
    iris_r = 0.365
    pupil_r = 0.135

    fibers = (
        np.sin(ang * 28.0 + np.sin(r * 24.0) * 0.6) * 0.45
        + np.cos(ang * 47.0) * 0.30
        + np.sin(ang * 13.0 + 1.2) * 0.25
    )
    collarette = np.exp(-(((r - 0.215) / 0.032) ** 2))
    caustic = np.clip(dy / max(1e-4, iris_r), 0.0, 1.0) ** 1.4
    limbal = np.exp(-(((r - iris_r) / 0.026) ** 2))
    upper_ao = np.clip(-dy * 1.4, 0.0, 0.42)

    i_r = ir * (0.86 + fibers * 0.22 + collarette * 0.35 + caustic * 0.55 - upper_ao) * (1.0 - limbal * 0.68)
    i_g = ig * (0.86 + fibers * 0.20 + collarette * 0.30 + caustic * 0.48 - upper_ao) * (1.0 - limbal * 0.70)
    i_b = ib * (0.86 + fibers * 0.18 + collarette * 0.22 + caustic * 0.35 - upper_ao) * (1.0 - limbal * 0.72)

    iris_mask = np.clip((iris_r + 0.015 - r) / 0.022, 0.0, 1.0)
    pupil_mask = np.clip((pupil_r + 0.012 - r) / 0.018, 0.0, 1.0)

    cr = sr * (1.0 - iris_mask) + i_r * iris_mask
    cg = sg * (1.0 - iris_mask) + i_g * iris_mask
    cb = sb * (1.0 - iris_mask) + i_b * iris_mask

    cr = cr * (1.0 - pupil_mask) + 9.0 * pupil_mask
    cg = cg * (1.0 - pupil_mask) + 9.0 * pupil_mask
    cb = cb * (1.0 - pupil_mask) + 13.0 * pupil_mask

    arr = np.stack([np.clip(cr, 0, 255), np.clip(cg, 0, 255), np.clip(cb, 0, 255)], axis=-1).astype(np.uint8)
    img = Image.fromarray(arr, mode="RGB")
    draw = ImageDraw.Draw(img, "RGBA")
    draw.ellipse([105, 101, 117, 113], fill=(255, 255, 255, 245))
    draw.ellipse([137, 138, 144, 145], fill=(255, 246, 232, 185))

    png = encode_png(img, compress_level=6)
    _PNG_CACHE[key] = png
    return png


def build_skin_pbr_maps(cid: str, p: dict[str, Any], theta_eye: float) -> tuple[bytes, bytes, bytes]:
    """
    Generates synchronized 512x512 subsurface skin baseColor, 512x512 micro-pore & lip-crease
    normalTexture, and 256x256 metallicRoughness+AO map aligned 1:1 to `sculpt_head_cranium_grid`
    where u = 0.5 + theta / (2*pi) and v = 1.0 - s!
    NOTE: Real 3D eyeballs & 3D brows are separate sub-meshes, so NO duplicate 2D flat eyes are
    painted over skin; instead deep lash-line orbital AO & overtime tear-troughs frame the sockets!
    """
    W = H = 512
    sr, sg, sb = hex_rgb(p["skin"])
    gender = p["gender"]

    u = (np.arange(W, dtype=np.float32)[None, :] + 0.5) / W
    v = (np.arange(H, dtype=np.float32)[:, None] + 0.5) / H
    theta = (u - 0.5) * (2.0 * math.pi)
    s = 1.0 - v

    rng = np.random.default_rng(sum(ord(c) for c in cid) * 911 + 37)
    coarse_pore = rng.normal(0.0, 1.0, size=(172, 172)).astype(np.float32)
    pore_field = np.asarray(
        Image.fromarray(np.clip(coarse_pore * 36.0 + 128.0, 0, 255).astype(np.uint8)).resize(
            (W, H), Image.Resampling.BILINEAR
        ),
        dtype=np.float32,
    )
    pore_field = (pore_field - 128.0) / 36.0

    s_eye = 0.640
    d_le2 = ((theta - theta_eye) / 0.145) ** 2 + ((s - s_eye) / 0.046) ** 2
    d_re2 = ((theta + theta_eye) / 0.145) ** 2 + ((s - s_eye) / 0.046) ** 2
    socket_ao = np.exp(-d_le2) + np.exp(-d_re2)

    bag_str = float(p["bag_alpha"]) / 165.0
    tear_l = np.exp(-(((theta - theta_eye * 0.96) / 0.165) ** 2 + ((s - 0.596) / 0.032) ** 2))
    tear_r = np.exp(-(((theta + theta_eye * 0.96) / 0.165) ** 2 + ((s - 0.596) / 0.032) ** 2))
    bags = (tear_l + tear_r) * bag_str

    blush_k = float(p["blush"]) / 95.0
    cheeks = (
        np.exp(-(((theta - 0.54) / 0.24) ** 2 + ((s - 0.525) / 0.068) ** 2))
        + np.exp(-(((theta + 0.54) / 0.24) ** 2 + ((s - 0.525) / 0.068) ** 2))
    )
    nose_tip_warm = np.exp(-((theta / 0.13) ** 2 + ((s - 0.515) / 0.042) ** 2))
    nostril_ao = (
        np.exp(-(((theta - 0.095 * p["nose_width"]) / 0.038) ** 2 + ((s - 0.494) / 0.015) ** 2))
        + np.exp(-(((theta + 0.095 * p["nose_width"]) / 0.038) ** 2 + ((s - 0.494) / 0.015) ** 2))
    )
    forehead_cool = np.exp(-((theta / 0.65) ** 2 + ((s - 0.78) / 0.09) ** 2))
    neck_ao = np.clip((0.24 - s) / 0.20, 0.0, 1.0)
    submental_ao = np.exp(-((theta / 0.42) ** 2 + ((s - 0.235) / 0.028) ** 2))

    nl_l = np.exp(-(((theta - (0.14 + (0.50 - s) * 0.95)) / 0.032) ** 2)) * np.exp(-(((s - 0.445) / 0.055) ** 2))
    nl_r = np.exp(-(((theta + (0.14 + (0.50 - s) * 0.95)) / 0.032) ** 2)) * np.exp(-(((s - 0.445) / 0.055) ** 2))
    nl_str = 0.65 if gender == "male" else 0.30
    furrow_k = float(p["furrow"]) * 0.22
    glabella = (
        np.exp(-(((theta - 0.045) / 0.018) ** 2 + ((s - 0.685) / 0.032) ** 2))
        + np.exp(-(((theta + 0.045) / 0.018) ** 2 + ((s - 0.685) / 0.032) ** 2))
    ) * furrow_k

    m_curve = float(p["mouth_curve"]) * 3.8 * ((theta / 0.25) ** 2) + float(p["mouth_asym"]) * 2.5 * (theta / 0.25)
    s_m = s - m_curve
    mouth_w = 0.245
    in_mouth_x = np.exp(-((theta / mouth_w) ** 4))
    cupid_dip = 0.007 * np.exp(-((theta / 0.045) ** 2))
    upper_lip_mask = in_mouth_x * np.exp(-(((s_m - (0.414 - cupid_dip)) / (0.014 * p["lip_full"])) ** 2))
    lower_lip_mask = np.exp(-((theta / (mouth_w * 0.90)) ** 4)) * np.exp(
        -(((s_m - 0.382) / (0.017 * p["lip_full"])) ** 2)
    )
    lip_seam_mask = np.exp(-((theta / (mouth_w * 1.03)) ** 6)) * np.exp(-(((s_m - 0.400) / 0.0045) ** 2))
    lip_total = np.clip(upper_lip_mask + lower_lip_mask, 0.0, 1.0)

    r = (
        sr
        + cheeks * (19.0 * blush_k)
        + nose_tip_warm * 13.0
        + forehead_cool * 4.0
        - bags * 22.0
        - socket_ao * 34.0
        - nostril_ao * 68.0
        - (nl_l + nl_r) * (18.0 * nl_str)
        - glabella * 18.0
        - submental_ao * 24.0
        - neck_ao * 15.0
        + pore_field * 2.2
    )
    g = (
        sg
        - cheeks * (5.5 * blush_k)
        - nose_tip_warm * 4.5
        + forehead_cool * 5.0
        - bags * 34.0
        - socket_ao * 42.0
        - nostril_ao * 72.0
        - (nl_l + nl_r) * (20.0 * nl_str)
        - glabella * 21.0
        - submental_ao * 25.0
        - neck_ao * 16.0
        + pore_field * 2.0
    )
    b = (
        sb
        - cheeks * (5.0 * blush_k)
        - nose_tip_warm * 4.0
        + forehead_cool * 7.5
        - bags * 16.0
        - socket_ao * 34.0
        - nostril_ao * 66.0
        - (nl_l + nl_r) * (17.0 * nl_str)
        - glabella * 18.0
        - submental_ao * 22.0
        - neck_ao * 14.0
        + pore_field * 1.9
    )

    stubble = float(p.get("stubble", 0.0))
    stubble_bump = np.zeros((H, W), dtype=np.float32)
    if stubble > 0.0:
        jaw_beard = (
            np.exp(-((theta / 0.88) ** 4))
            * np.clip((s - 0.24) / 0.05, 0.0, 1.0)
            * np.clip((0.47 - s) / 0.06, 0.0, 1.0)
            * (1.0 - 0.85 * lip_total)
        )
        mustache = np.exp(-((theta / 0.25) ** 2) - (((s - 0.442) / 0.020) ** 2))
        if p.get("goatee"):
            goatee_zone = np.exp(-((theta / 0.23) ** 4)) * np.clip((s - 0.25) / 0.03, 0.0, 1.0) * np.clip(
                (0.455 - s) / 0.03, 0.0, 1.0
            ) * (1.0 - 0.9 * lip_total)
            beard_mask = np.clip(jaw_beard * 0.45 + mustache * 1.15 + goatee_zone * 1.35, 0.0, 1.35)
        else:
            beard_mask = np.clip(jaw_beard + mustache * 0.85, 0.0, 1.1)

        foll = (np.sin(theta * 210.0 + s * 95.0) * np.cos(theta * 145.0 - s * 190.0) > 0.25).astype(np.float32)
        shade = beard_mask * stubble * (10.0 + foll * 16.0)
        stubble_bump = beard_mask * stubble * foll * 0.35
        r -= shade * 0.96
        g -= shade * 0.86
        b -= shade * 0.72

    lip_rgb = hex_rgb(p["lip_hex"]) if "lip_hex" in p else mix_rgb((sr, sg, sb), (156, 74, 78), 0.50)
    up_lip_rgb = mix_rgb(lip_rgb, (48, 18, 24), 0.18)
    lip_strength = 0.84 if gender == "female" else 0.58

    r = r * (1.0 - upper_lip_mask * lip_strength) + up_lip_rgb[0] * (upper_lip_mask * lip_strength)
    g = g * (1.0 - upper_lip_mask * lip_strength) + up_lip_rgb[1] * (upper_lip_mask * lip_strength)
    b = b * (1.0 - upper_lip_mask * lip_strength) + up_lip_rgb[2] * (upper_lip_mask * lip_strength)

    r = r * (1.0 - lower_lip_mask * lip_strength) + lip_rgb[0] * (lower_lip_mask * lip_strength)
    g = g * (1.0 - lower_lip_mask * lip_strength) + lip_rgb[1] * (lower_lip_mask * lip_strength)
    b = b * (1.0 - lower_lip_mask * lip_strength) + lip_rgb[2] * (lower_lip_mask * lip_strength)

    r = r * (1.0 - lip_seam_mask * 0.82) + 46.0 * (lip_seam_mask * 0.82)
    g = g * (1.0 - lip_seam_mask * 0.82) + 18.0 * (lip_seam_mask * 0.82)
    b = b * (1.0 - lip_seam_mask * 0.82) + 22.0 * (lip_seam_mask * 0.82)

    img = Image.fromarray(
        np.stack([np.clip(r, 0, 255), np.clip(g, 0, 255), np.clip(b, 0, 255)], axis=-1).astype(np.uint8),
        mode="RGB",
    )
    draw = ImageDraw.Draw(img, "RGBA")
    if p.get("freckles"):
        for fx_th, fy_s in (
            (-0.42, 0.55), (-0.34, 0.53), (-0.27, 0.56), (-0.48, 0.52),
            (0.28, 0.55), (0.36, 0.53), (0.44, 0.56), (0.40, 0.51),
        ):
            px = int((0.5 + fx_th / (2.0 * math.pi)) * W)
            py = int((1.0 - fy_s) * H)
            draw.ellipse([px - 1, py - 1, px + 2, py + 2], fill=(156, 96, 72, 145))
    if p.get("mole"):
        px = int((0.5 + 0.34 / (2.0 * math.pi)) * W)
        py = int((1.0 - 0.485) * H)
        draw.ellipse([px - 2, py - 2, px + 2, py + 2], fill=(58, 36, 28, 225))

    lip_creases = np.sin(theta * 320.0) * 0.14 * lip_total
    furrow_groove = -(glabella * 0.35 + (nl_l + nl_r) * 0.22 + lip_seam_mask * 0.45)
    pore_zone = np.exp(-((theta / 1.15) ** 2)) * np.clip((s - 0.28) / 0.12, 0.0, 1.0)
    skin_height = pore_field * 0.11 * pore_zone + lip_creases + stubble_bump + furrow_groove

    rough_512 = (
        0.52
        - nose_tip_warm * 0.14
        - forehead_cool * 0.06
        - lip_total * (0.24 if gender == "female" else 0.14)
        + bags * 0.07
        + (stubble_bump > 0.02).astype(np.float32) * 0.16
    )
    ao_512 = np.clip(
        1.0 - socket_ao * 0.38 - nostril_ao * 0.55 - submental_ao * 0.25 - neck_ao * 0.18 - lip_seam_mask * 0.35,
        0.25,
        1.0,
    )
    rough_256 = rough_512[::2, ::2]
    ao_256 = ao_512[::2, ::2]
    metal_256 = np.full_like(rough_256, 0.015)

    return (
        encode_png(img, compress_level=6),
        height_to_normal_png(skin_height, strength=1.85),
        pack_mr_png(rough_256, metal_256, ao_256, size=(256, 256)),
    )


def build_hair_pbr_maps(hair_hex: str, cid: str) -> tuple[bytes, bytes, bytes]:
    """Generates a 512x512 anisotropic multi-strand hair albedo + 256x256 strand normal + MR map."""
    W = H = 512
    hr, hg, hb = hex_rgb(hair_hex)

    xx = np.linspace(0.0, 2.0 * math.pi * 22.0, W, dtype=np.float32)[None, :]
    yy = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]

    strands = (
        np.sin(xx + np.sin(yy * 6.0) * 0.8) * 0.46
        + np.sin(xx * 2.6 + 0.9) * 0.32
        + np.cos(xx * 5.1 - yy * 3.0) * 0.22
    )
    halo1 = np.exp(-(((yy - 0.38) / 0.14) ** 2)) * (0.5 + 0.5 * np.maximum(0.0, strands))
    halo2 = np.exp(-(((yy - 0.66) / 0.11) ** 2)) * 0.32 * np.maximum(0.0, -strands)
    root_tip_ao = 1.0 - 0.32 * np.exp(-((yy / 0.13) ** 2)) - 0.24 * np.exp(-(((1.0 - yy) / 0.14) ** 2))

    delta = strands * 16.0 + halo1 * 36.0 + halo2 * 22.0
    if cid == "m3":
        silver = (np.sin(xx * 3.4 + 0.4) > 0.83).astype(np.float32) * 38.0
        delta = delta + silver

    r = hr * root_tip_ao + delta * 1.08
    g = hg * root_tip_ao + delta * 0.96
    b = hb * root_tip_ao + delta * 0.88
    albedo_png = encode_png(
        Image.fromarray(
            np.stack([np.clip(r, 0, 255), np.clip(g, 0, 255), np.clip(b, 0, 255)], axis=-1).astype(np.uint8),
            mode="RGB",
        ),
        compress_level=5,
    )

    norm_key = "hair_strand_norm_v3"
    if norm_key not in _PNG_CACHE:
        h_256 = strands[::2, ::2] * 0.45
        _PNG_CACHE[norm_key] = height_to_normal_png(h_256, strength=2.4)
    mr_key = "hair_strand_mr_v3"
    if mr_key not in _PNG_CACHE:
        ao_256 = np.broadcast_to(root_tip_ao[::2, :], (256, 256))
        rough_256 = np.clip(0.44 - halo1[::2, ::2] * 0.12, 0.24, 0.62)
        _PNG_CACHE[mr_key] = pack_mr_png(rough_256, 0.06, ao_256, size=(256, 256))

    return albedo_png, _PNG_CACHE[norm_key], _PNG_CACHE[mr_key]


def get_fabric_normal_and_mr(oidx: int) -> tuple[bytes, bytes]:
    """Returns cached 256x256 tactile cloth weave normalTexture + metallicRoughnessTexture per outfit tier."""
    n_key = f"fab_norm_{oidx}"
    m_key = f"fab_mr_{oidx}"
    if n_key in _PNG_CACHE and m_key in _PNG_CACHE:
        return _PNG_CACHE[n_key], _PNG_CACHE[m_key]

    S = 256
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    u = xx / S
    v = yy / S

    folds = np.sin(u * 2.0 * math.pi * 6.0 + np.sin(v * 8.0) * 0.4) * 0.22 + np.cos(v * 2.0 * math.pi * 4.0) * 0.14
    if oidx == 1:
        weave = np.sin(xx * 1.57) * np.sin(yy * 1.57) * 0.22
        base_rough, base_metal = 0.76, 0.02
    elif oidx == 2:
        weave = np.sin(xx * 2.1) * 0.16 + np.sin(v * 2.0 * math.pi * 9.0) * 0.34
        base_rough, base_metal = 0.68, 0.05
    elif oidx == 3:
        rx = np.exp(-(((xx % 10.0) - 5.0) ** 2) / 1.2)
        ry = np.exp(-(((yy % 10.0) - 5.0) ** 2) / 1.2)
        weave = np.maximum(rx, ry) * 0.26
        base_rough, base_metal = 0.54, 0.10
    elif oidx == 4:
        weave = np.sin((xx + yy) * 1.8) * 0.16
        base_rough, base_metal = 0.48, 0.08
    else:
        diamond = np.abs(np.sin((xx + yy) * 0.28)) + np.abs(np.sin((xx - yy) * 0.28))
        weave = diamond * 0.24 + np.sin(xx * 2.4) * np.cos(yy * 2.4) * 0.12
        base_rough, base_metal = 0.44, 0.18

    seam_indent = -(
        np.exp(-((xx - 2.0) ** 2) / 4.0)
        + np.exp(-((xx - 128.0) ** 2) / 5.0)
        + np.exp(-((xx - 253.0) ** 2) / 4.0)
    ) * 0.45
    h_field = folds + weave + seam_indent
    _PNG_CACHE[n_key] = height_to_normal_png(h_field, strength=2.1)

    ao = np.clip(1.0 + seam_indent * 0.55 - np.maximum(0.0, -folds) * 0.28, 0.45, 1.0)
    rough = np.clip(base_rough - weave * 0.08, 0.22, 0.92)
    _PNG_CACHE[m_key] = pack_mr_png(rough, base_metal, ao, size=(S, S))
    return _PNG_CACHE[n_key], _PNG_CACHE[m_key]


def paint_garment_albedo_512(cid: str, oidx: int, top_hex: str, acc_hex: str) -> bytes:
    """
    Paints a crisp 512x512 woven fabric baseColorTexture aligned to `sculpt_seated_torso`
    where u=0.5 (x=256) is the FRONT chest centerline, u=0.0/1.0 is the BACK spine,
    and v=0.0 (y=0) is the collar/shoulder while v=1.0 (y=511) is the waist hem.
    """
    W = H = 512
    tr, tg, tb = hex_rgb(top_hex)
    ar, ag, ab = hex_rgb(acc_hex)
    cx = 256

    yy = np.arange(H, dtype=np.float32)[:, None]
    xx = np.arange(W, dtype=np.float32)[None, :]

    if oidx in (1, 4):
        weave = np.sin((xx + yy) * 1.4) * 4.5 + np.cos((xx - yy) * 1.4) * 3.5
    elif oidx == 2:
        weave = np.sin(xx * 1.9) * 4.2 + np.sin(yy * 0.14) * 7.0
    else:
        weave = (((np.arange(W)[None, :] % 10 == 0) | (np.arange(H)[:, None] % 10 == 0)).astype(np.float32) - 0.2) * 7.5

    drape = np.sin(xx / W * 2.0 * math.pi * 6.0) * 5.0
    side_seam_ao = (
        np.exp(-((xx - 128.0) ** 2) / 48.0)
        + np.exp(-((xx - 384.0) ** 2) / 48.0)
        + np.exp(-(xx ** 2) / 40.0)
        + np.exp(-((xx - 511.0) ** 2) / 40.0)
    ) * 18.0

    r = tr + weave + drape - side_seam_ao
    g = tg + weave + drape - side_seam_ao
    b = tb + weave + drape - side_seam_ao
    img = Image.fromarray(
        np.stack([np.clip(r, 0, 255), np.clip(g, 0, 255), np.clip(b, 0, 255)], axis=-1).astype(np.uint8),
        mode="RGB",
    )
    draw = ImageDraw.Draw(img, "RGBA")

    dark_seam = mix_rgb((tr, tg, tb), (0, 0, 0), 0.46)
    light_seam = mix_rgb((tr, tg, tb), (255, 255, 255), 0.24)

    for sx in (128, 384):
        draw.line([(sx, 0), (sx, H)], fill=(*dark_seam, 190), width=2)
    draw.rectangle([0, H - 26, W, H], fill=(*mix_rgb((tr, tg, tb), (0, 0, 0), 0.20), 230))
    draw.line([(0, H - 27), (W, H - 27)], fill=(*light_seam, 155), width=2)

    if oidx == 1:
        for gx in range(20, W, 44):
            draw.rectangle([gx, 0, gx + 5, H - 26], fill=(ar, ag, ab, 44))
            draw.line([(gx + 22, 0), (gx + 22, H - 26)], fill=(255, 255, 255, 32), width=1)
        for gy in range(24, H - 26, 44):
            draw.rectangle([0, gy, W, gy + 5], fill=(ar, ag, ab, 42))
        draw.rounded_rectangle([cx + 28, 150, cx + 74, 214], radius=6, fill=(*mix_rgb((tr, tg, tb), (0, 0, 0), 0.14), 225), outline=(*light_seam, 195), width=2)
        draw.rectangle([cx + 38, 138, cx + 44, 162], fill=(230, 236, 244, 255))

    elif oidx == 2:
        for qy in range(64, H - 36, 62):
            draw.line([(0, qy), (W, qy)], fill=(0, 0, 0, 82), width=3)
            draw.line([(0, qy + 3), (W, qy + 3)], fill=(255, 255, 255, 34), width=1)
        draw.rectangle([cx - 5, 0, cx + 5, H], fill=(28, 32, 40, 250))
        for zy in range(10, H - 10, 7):
            zx = cx - 3 if (zy // 7) % 2 == 0 else cx + 1
            draw.rectangle([zx, zy, zx + 2, zy + 3], fill=(210, 218, 230, 240))

    elif oidx == 3:
        draw.rectangle([0, 174, W, 206], fill=(ar, ag, ab, 195))
        draw.rectangle([0, 212, W, 222], fill=(255, 255, 255, 130))
        draw.rounded_rectangle([cx + 34, 122, cx + 78, 146], radius=4, fill=(16, 20, 28, 245), outline=(ar, ag, ab, 245), width=2)

    elif oidx == 4:
        for px in range(10, W, 18):
            draw.line([(px, 0), (px, H)], fill=(255, 255, 255, 32), width=1)
        draw.line([(cx - 52, 130), (cx - 42, H - 28)], fill=(*dark_seam, 180), width=2)
        draw.line([(cx + 52, 130), (cx + 42, H - 28)], fill=(*dark_seam, 180), width=2)
        draw.rectangle([cx + 34, 152, cx + 82, 162], fill=(*dark_seam, 240))

    else:
        for hy in (110, 270, 410):
            draw.rectangle([0, hy, W, hy + 22], fill=(ar, ag, ab, 195))
            draw.line([(0, hy + 11), (W, hy + 11)], fill=(255, 255, 255, 195), width=3)

    return encode_png(img, compress_level=5)


def get_pants_pbr_maps(pants_hex: str, cid: str, oidx: int) -> tuple[bytes, bytes]:
    """Generates a 256x256 diagonal twill trousers texture + cached twill normal map."""
    W = H = 256
    pr, pg, pb = hex_rgb(pants_hex)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    twill = np.sin((xx + yy) * 1.7) * 4.5 + np.cos((xx - yy) * 0.4) * 2.0
    crease = np.exp(-(((xx - 128.0) / 10.0) ** 2)) * 8.0
    arr = np.stack(
        [
            np.clip(pr + twill + crease, 0, 255),
            np.clip(pg + twill + crease, 0, 255),
            np.clip(pb + twill + crease, 0, 255),
        ],
        axis=-1,
    ).astype(np.uint8)
    img = Image.fromarray(arr, mode="RGB")
    draw = ImageDraw.Draw(img, "RGBA")
    seam = mix_rgb((pr, pg, pb), (255, 255, 255), 0.16)
    draw.line([(10, 0), (10, H)], fill=(*seam, 155), width=2)
    draw.line([(W - 10, 0), (W - 10, H)], fill=(*seam, 155), width=2)
    albedo = encode_png(img, compress_level=5)

    n_key = "pants_twill_norm_v3"
    if n_key not in _PNG_CACHE:
        h_map = np.sin((xx + yy) * 1.7) * 0.22 + np.exp(-(((xx - 128.0) / 5.0) ** 2)) * 0.30
        _PNG_CACHE[n_key] = height_to_normal_png(h_map, strength=1.8)
    return albedo, _PNG_CACHE[n_key]


def paint_id_badge_png(cid: str, oidx: int, acc_hex: str) -> bytes:
    """Paints a razor-sharp 512x512 PVC employee ID badge ('STAFF / P0 SURVIVOR')."""
    CW, CH = 384, 564
    ar, ag, ab = hex_rgb(acc_hex)
    p = CHAR_PERSONAS[cid]
    sr, sg, sb = hex_rgb(p["skin"])
    hr, hg, hb = hex_rgb(p["hair"])

    img = Image.new("RGB", (CW, CH), (242, 246, 251))
    draw = ImageDraw.Draw(img, "RGBA")

    draw.rounded_rectangle([6, 6, CW - 7, CH - 7], radius=24, fill=(244, 247, 252, 255), outline=(176, 190, 208, 255), width=6)
    draw.rounded_rectangle([142, 22, 242, 42], radius=10, fill=(45, 55, 72, 255))
    draw.rectangle([168, 0, 216, 28], fill=(196, 205, 218, 255))

    hdr_col = mix_rgb((ar, ag, ab), (18, 28, 48), 0.55)
    draw.rectangle([12, 54, CW - 13, 134], fill=(*hdr_col, 255))
    draw.rectangle([12, 126, CW - 13, 136], fill=(ar, ag, ab, 255))
    draw.text((28, 70), "STAFF", fill=(255, 255, 255, 255), font=get_font("sans_bold", 48))
    draw.rounded_rectangle([CW - 118, 74, CW - 26, 114], radius=8, fill=(220, 38, 38, 255))
    draw.text((CW - 106, 82), f"TIER {oidx}", fill=(255, 255, 255, 255), font=get_font("sans_bold", 21))

    draw.rounded_rectangle([26, 156, 154, 306], radius=12, fill=(214, 224, 238, 255), outline=(148, 163, 184, 255), width=3)
    draw.chord([44, 244, 136, 320], start=180, end=360, fill=(*hdr_col, 255))
    draw.ellipse([60, 182, 120, 248], fill=(sr, sg, sb, 255))
    draw.chord([58, 174, 122, 226], start=180, end=360, fill=(hr, hg, hb, 255))

    draw.rounded_rectangle([304, 156, 356, 194], radius=7, fill=(234, 192, 82, 255), outline=(168, 126, 34, 255), width=2)
    draw.line([(321, 156), (321, 194)], fill=(168, 126, 34, 200), width=2)
    draw.line([(339, 156), (339, 194)], fill=(168, 126, 34, 200), width=2)

    f_meta = get_font("mono_bold", 22)
    draw.text((168, 160), "DEPT // ROLE", fill=(100, 116, 139, 255), font=get_font("sans_bold", 17))
    draw.text((168, 186), ROLE_CODES[cid], fill=(15, 23, 42, 255), font=get_font("sans_bold", 29))
    draw.text((168, 232), f"ID: OT-{cid.upper()}0{oidx}", fill=(51, 65, 85, 255), font=f_meta)
    draw.text((168, 266), "ON-CALL 24/7", fill=(185, 28, 28, 255), font=f_meta)

    draw.rounded_rectangle([24, 330, CW - 24, 412], radius=12, fill=(185, 24, 30, 255), outline=(255, 210, 120, 255), width=3)
    draw.text((38, 350), "P0 SURVIVOR", fill=(255, 248, 245, 255), font=get_font("sans_bold", 39))

    rng = np.random.default_rng(ord(cid[0]) * 100 + int(cid[1]) * 10 + oidx)
    bx = 34
    while bx < CW - 38:
        bw = int(rng.choice([3, 5, 8]))
        draw.rectangle([bx, 434, bx + bw, 506], fill=(15, 23, 42, 255))
        bx += bw + int(rng.choice([3, 4, 6]))
    draw.text((88, 514), " STAFF / P0 SURVIVOR ", fill=(71, 85, 105, 255), font=get_font("mono_bold", 16))

    return encode_png(img.resize((512, 512), Image.Resampling.LANCZOS), compress_level=6)


# ===========================================================================
# 6. Section 1 — Anatomically Sculpted 3D Character Heads (8 Unique Personas)
# ===========================================================================

def sculpt_head_cranium_grid(
    cid: str,
    p: dict[str, Any],
) -> tuple[SubMesh, np.ndarray, tuple[float, float, float, float, float]]:
    """
    Sculpts a 56x73 true 3D anatomical head & neck surface in `HeadMount` coordinates
    (origin [0, 0, 0] at neck-collar attachment):
      - Tapered anatomical neck (`y = -0.072..+0.020`) with sternocleidomastoid & throat contour
      - Submental shelf, sculpted chin, jawline & gonial angle (`f1..f4` V-taper vs `m1..m4` male jaw)
      - Recessed 3D orbital eye sockets with mathematically guaranteed clearance for 3D eyeballs
      - Pronounced 3D supraorbital brow ridge & glabella
      - 3D nasal bridge, dorsum, nose tip, alar wings & recessed nostrils
      - 3D zygomatic cheekbones, buccal hollows, nasolabial folds, philtrum & 3D upper/lower lips!
    Returns `(head_submesh, grid_rings[56, 73, 3], (x_eye, y_eye, z_eye_center, r_eyeball, theta_eye))`.
    """
    NV, NU = 56, 73
    is_male = p["gender"] == "male"

    s = np.linspace(0.0, 1.0, NV, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, NU, dtype=np.float32)[None, :]
    theta = (u - 0.5) * (2.0 * math.pi)
    sin_t = np.sin(theta)
    cos_t = np.cos(theta)
    front_w = np.maximum(0.0, cos_t)
    back_w = np.maximum(0.0, -cos_t)

    cranium_rx = 0.084 if is_male else 0.078
    cranium_rz_f = 0.091 if is_male else 0.085
    cranium_rz_b = 0.097 if is_male else 0.092
    neck_rx = 0.055 if is_male else 0.044
    neck_rz = 0.057 if is_male else 0.046

    s_knot = np.array([0.00, 0.19, 0.25, 0.30, 0.40, 0.52, 0.64, 0.72, 0.86, 1.00], dtype=np.float32)
    y_knot = np.array([-0.072, 0.014, 0.022, 0.032, 0.069, 0.104, 0.140, 0.165, 0.214, 0.258], dtype=np.float32)
    if not is_male:
        y_knot = y_knot * 0.965
    y_base = np.interp(s[:, 0], s_knot, y_knot).astype(np.float32)[:, None]

    s_jaw_start = 0.205 + 0.115 * back_w + 0.045 * (sin_t ** 2)
    skull_blend = np.clip((s - s_jaw_start) / 0.085, 0.0, 1.0)
    skull_blend = skull_blend * skull_blend * (3.0 - 2.0 * skull_blend)

    t_dome = np.clip((s - 0.72) / 0.28, 0.0, 1.0)
    crown_cap = np.sqrt(np.maximum(0.0004, 1.0 - (t_dome ** 1.85) * 0.9996))

    jaw_taper = (
        0.54 * p["chin_width"] * np.exp(-(((s - 0.27) / 0.065) ** 2)) * (front_w ** 1.4)
        + 0.86 * p["jaw_width"] * np.exp(-(((s - 0.38) / 0.11) ** 2))
    )
    upper_w = np.clip((s - 0.36) / 0.22, 0.0, 1.0)
    temple_indent = 0.055 * np.exp(-(((s - 0.67) / 0.075) ** 2)) * (np.abs(sin_t) ** 1.6)
    rx_skull = cranium_rx * (0.50 + 0.50 * upper_w + 0.14 * jaw_taper - temple_indent) * crown_cap

    chin_fwd = 0.14 * p["chin_jut"] * np.exp(-(((s - 0.29) / 0.055) ** 2))
    forehead_slope = -0.06 * np.clip((s - 0.70) / 0.25, 0.0, 1.0)
    rz_front_skull = cranium_rz_f * (0.94 + chin_fwd + forehead_slope) * crown_cap
    occiput_swell = 1.0 + 0.11 * np.exp(-(((s - 0.60) / 0.16) ** 2))
    rz_back_skull = cranium_rz_b * occiput_swell * crown_cap

    jaw_boxiness = 0.09 * p["jaw_width"] * np.exp(-(((s - 0.36) / 0.08) ** 2)) * ((sin_t * cos_t) ** 2) * 4.0

    neck_taper = 1.0 - 0.07 * np.clip(s / 0.24, 0.0, 1.0)
    scm_muscle = 0.0032 * np.exp(-(((np.abs(theta) - (0.32 + s * 3.8)) / 0.24) ** 2)) * np.clip(1.0 - s / 0.26, 0.0, 1.0)
    larynx = (0.0034 if is_male else 0.0010) * np.exp(-((theta / 0.28) ** 2 + ((s - 0.13) / 0.045) ** 2))
    x_neck = (neck_rx * neck_taper + scm_muscle) * sin_t
    z_neck = -0.022 + (neck_rz * neck_taper + scm_muscle + larynx) * cos_t

    rz_dir = np.where(cos_t >= 0.0, rz_front_skull, rz_back_skull) + jaw_boxiness * cranium_rz_f
    x_skull = rx_skull * sin_t
    z_skull = -0.010 * crown_cap + rz_dir * cos_t

    x = (1.0 - skull_blend) * x_neck + skull_blend * x_skull
    z = (1.0 - skull_blend) * z_neck + skull_blend * z_skull
    y = y_base - 0.004 * front_w * np.exp(-(((s - 0.27) / 0.05) ** 2))

    # 1. Recessed 3D orbital eye sockets
    eye_x_target = 0.0320 if is_male else 0.0298
    s_eye = 0.640
    row_eye = int(round(s_eye * (NV - 1)))
    rx_at_eye = float(np.max(np.abs(x[row_eye])))
    theta_eye = float(math.asin(np.clip(eye_x_target / max(0.05, rx_at_eye), 0.28, 0.56)))

    orb_l = np.exp(-(((theta - theta_eye) / 0.175) ** 2 + ((s - s_eye) / 0.052) ** 2))
    orb_r = np.exp(-(((theta + theta_eye) / 0.175) ** 2 + ((s - s_eye) / 0.052) ** 2))
    orbital_recess = -0.0155 * (orb_l + orb_r)

    # 2. Pronounced 3D Supraorbital Brow Ridge & Glabella
    brow_arch_s = 0.706 + 0.012 * np.sin((np.abs(theta) - 0.15) * 3.2)
    brow_band = (
        np.exp(-(((theta - theta_eye * 0.96) / 0.22) ** 2 + ((s - brow_arch_s) / 0.028) ** 2))
        + np.exp(-(((theta + theta_eye * 0.96) / 0.22) ** 2 + ((s - brow_arch_s) / 0.028) ** 2))
        + 0.65 * np.exp(-((theta / 0.12) ** 2 + ((s - 0.692) / 0.026) ** 2))
    )
    glabella_crease = -0.0022 * (float(p["furrow"]) / 4.0) * (
        np.exp(-(((theta - 0.042) / 0.018) ** 2 + ((s - 0.690) / 0.026) ** 2))
        + np.exp(-(((theta + 0.042) / 0.018) ** 2 + ((s - 0.690) / 0.026) ** 2))
    )
    brow_z = (0.0078 * p["brow_ridge"]) * brow_band + glabella_crease

    # 3. 3D Nasal Bridge, Dorsum, Nose Tip, Alar Wings & Recessed Nostrils
    nose_bridge = (
        0.0145
        * p["nose_bridge"]
        * np.exp(-((theta / (0.088 * p["nose_width"])) ** 2))
        * np.exp(-(((s - 0.585) / 0.068) ** 2))
    )
    nose_tip = (
        0.0235
        * p["nose_len"]
        * np.exp(-((theta / (0.095 * p["nose_width"])) ** 2 + ((s - 0.516) / 0.034) ** 2))
    )
    alar_wings = 0.0092 * (
        np.exp(-(((theta - 0.125 * p["nose_width"]) / 0.055) ** 2 + ((s - 0.506) / 0.022) ** 2))
        + np.exp(-(((theta + 0.125 * p["nose_width"]) / 0.055) ** 2 + ((s - 0.506) / 0.022) ** 2))
    )
    nostril_cavities = -0.0055 * (
        np.exp(-(((theta - 0.088 * p["nose_width"]) / 0.032) ** 2 + ((s - 0.492) / 0.012) ** 2))
        + np.exp(-(((theta + 0.088 * p["nose_width"]) / 0.032) ** 2 + ((s - 0.492) / 0.012) ** 2))
    )
    nose_droop_y = -0.0028 * p["nose_len"] * np.exp(-((theta / 0.09) ** 2 + ((s - 0.512) / 0.028) ** 2))

    # 4. 3D Zygomatic Cheekbones, Buccal Hollows & Gonial Jaw Angle
    zygoma = (0.0072 * p["cheek_bone"]) * (
        np.exp(-(((theta - 0.72) / 0.25) ** 2 + ((s - 0.565) / 0.055) ** 2))
        + np.exp(-(((theta + 0.72) / 0.25) ** 2 + ((s - 0.565) / 0.055) ** 2))
    )
    buccal = (-0.0052 * p["cheek_hollow"]) * (
        np.exp(-(((theta - 0.62) / 0.22) ** 2 + ((s - 0.435) / 0.068) ** 2))
        + np.exp(-(((theta + 0.62) / 0.22) ** 2 + ((s - 0.435) / 0.068) ** 2))
    )
    gonial = (0.0055 * p["jaw_width"]) * (
        np.exp(-(((theta - 0.98) / 0.20) ** 2 + ((s - 0.375) / 0.045) ** 2))
        + np.exp(-(((theta + 0.98) / 0.20) ** 2 + ((s - 0.375) / 0.045) ** 2))
    )

    # 5. Nasolabial Folds, Philtrum, 3D Protruding Upper/Lower Lips, Labiomental Fold & Chin
    nl_fold = -0.0024 * (
        np.exp(-(((theta - (0.145 + (0.50 - s) * 0.95)) / 0.032) ** 2)) * np.exp(-(((s - 0.445) / 0.052) ** 2))
        + np.exp(-(((theta + (0.145 + (0.50 - s) * 0.95)) / 0.032) ** 2)) * np.exp(-(((s - 0.445) / 0.052) ** 2))
    )
    philtrum = -0.0022 * np.exp(-((theta / 0.035) ** 2 + ((s - 0.452) / 0.022) ** 2))
    muzzle_mound = 0.0058 * np.exp(-((theta / 0.29) ** 2 + ((s - 0.402) / 0.048) ** 2))

    m_curve_s = float(p["mouth_curve"]) * 3.8 * ((theta / 0.25) ** 2) + float(p["mouth_asym"]) * 2.5 * (theta / 0.25)
    s_m = s - m_curve_s
    cupid = 0.007 * np.exp(-((theta / 0.045) ** 2))
    upper_lip_3d = (
        0.0076
        * p["lip_full"]
        * np.exp(-((theta / 0.235) ** 4))
        * np.exp(-(((s_m - (0.415 - cupid)) / 0.013) ** 2))
    )
    lower_lip_3d = (
        0.0072
        * p["lip_full"]
        * np.exp(-((theta / 0.210) ** 4))
        * np.exp(-(((s_m - 0.381) / 0.015) ** 2))
    )
    oral_seam_3d = -0.0062 * np.exp(-((theta / 0.245) ** 6)) * np.exp(-(((s_m - 0.400) / 0.0055) ** 2))
    labiomental = -0.0042 * np.exp(-((theta / 0.22) ** 2 + ((s - 0.346) / 0.016) ** 2))
    chin_boss = 0.0074 * p["chin_jut"] * np.exp(-((theta / (0.21 * p["chin_width"])) ** 2 + ((s - 0.295) / 0.032) ** 2))

    z += (
        orbital_recess
        + brow_z
        + nose_bridge
        + nose_tip
        + alar_wings
        + nostril_cavities
        + zygoma * 0.55
        + buccal * 0.40
        + nl_fold
        + philtrum
        + muzzle_mound
        + upper_lip_3d
        + lower_lip_3d
        + oral_seam_3d
        + labiomental
        + chin_boss
    )
    x += np.sign(sin_t) * (zygoma * 0.72 + buccal * 0.78 + gonial * 0.85 + alar_wings * 0.34)
    y += nose_droop_y + brow_z * 0.14

    col_le = int(round((0.5 + theta_eye / (2.0 * math.pi)) * (NU - 1)))
    x_eye = float(abs(x[row_eye, col_le]))
    y_eye = float(y[row_eye, col_le])

    row_cheek_rim = int(round(0.595 * (NV - 1)))
    z_lower_rim = float(z[row_cheek_rim, col_le])
    r_eyeball = 0.0126 if is_male else 0.0122
    z_eye_center = z_lower_rim - r_eyeball * 0.42

    almond_l = ((theta - theta_eye) / 0.150) ** 2 + ((s - s_eye) / 0.036) ** 2
    almond_r = ((theta + theta_eye) / 0.150) ** 2 + ((s - s_eye) / 0.036) ** 2
    in_socket = np.minimum(almond_l, almond_r)
    cup_mask = np.clip(1.25 - in_socket, 0.0, 1.0)
    z_max_allowed = z_eye_center - 0.0015 + (1.0 - cup_mask) * 0.045
    z = np.where(in_socket < 1.25, np.minimum(z, z_max_allowed), z)

    x[:, -1] = x[:, 0]
    y[:, -1] = y[:, 0]
    z[:, -1] = z[:, 0]

    rings = np.stack([x, y, z], axis=-1).astype(np.float32)
    head_mesh = loft_rings_grid(rings, closed_u=True, cap_start=False, cap_end=True, v_range=(1.0, 0.0))
    return head_mesh, rings, (x_eye, y_eye, z_eye_center, r_eyeball, theta_eye)


def sample_head_point(rings: np.ndarray, s_val: float, theta_val: float) -> tuple[np.ndarray, np.ndarray]:
    """Bilinearly samples 3D position and outward normal directly on `sculpt_head_cranium_grid`."""
    nv, nu, _ = rings.shape
    u_val = (0.5 + theta_val / (2.0 * math.pi)) % 1.0
    fi = float(np.clip(s_val, 0.0, 1.0)) * (nv - 1)
    fj = u_val * (nu - 1)

    i0 = min(nv - 2, int(fi))
    j0 = min(nu - 2, int(fj))
    ti = fi - i0
    tj = fj - j0

    p00, p01 = rings[i0, j0], rings[i0, j0 + 1]
    p10, p11 = rings[i0 + 1, j0], rings[i0 + 1, j0 + 1]
    pos = (1.0 - ti) * ((1.0 - tj) * p00 + tj * p01) + ti * ((1.0 - tj) * p10 + tj * p11)

    du_vec = (1.0 - ti) * (p01 - p00) + ti * (p11 - p10)
    ds_vec = (1.0 - tj) * (p10 - p00) + tj * (p11 - p01)
    nrm = np.cross(du_vec, ds_vec)
    n_len = float(np.linalg.norm(nrm))
    if n_len > 1e-8:
        nrm = nrm / n_len
    else:
        nrm = np.array([math.sin(theta_val), 0.2, math.cos(theta_val)], dtype=np.float32)
        nrm /= float(np.linalg.norm(nrm))
    return pos.astype(np.float32), nrm.astype(np.float32)


def build_eyelids_and_lashes(
    eye_info: tuple[float, float, float, float, float],
    p: dict[str, Any],
) -> tuple[SubMesh, SubMesh]:
    """
    Builds real 3D Upper & Lower Eyelid Hoods wrapping snugly over `LeftEyeball` & `RightEyeball`,
    plus 3D dark lash-line strips (with winged outer flare on female personas).
    """
    x_eye, y_eye, z_eye, r_eye, _ = eye_info
    droop = float(p["lid_droop"])
    is_female = p["gender"] == "female"

    r_lid = r_eye + 0.0011
    r_outer = r_eye + 0.0029

    n_u = 15
    u_ang = np.linspace(-0.98, 1.02, n_u, dtype=np.float32)
    arch_shape = np.cos(u_ang * 1.48)

    pitch_margin = (0.52 - droop * 0.85) * arch_shape + 0.04 * u_ang
    pitch_top = np.full_like(u_ang, 1.32)

    def make_lid_shell(p_start: np.ndarray, p_end: np.ndarray, is_upper: bool) -> SubMesh:
        t_vals = [0.0, 0.08, 0.52, 1.0]
        r_vals = [r_eye * 0.98, r_outer, r_outer + 0.0006, r_lid - 0.0008]
        rings = np.zeros((4, n_u, 3), dtype=np.float32)
        for ri, (tv, rv) in enumerate(zip(t_vals, r_vals)):
            pit = p_start * (1.0 - tv) + p_end * tv
            lx = x_eye + rv * np.sin(u_ang) * 1.12
            ly = y_eye + rv * np.sin(pit) * np.cos(u_ang * 0.42)
            lz = z_eye + rv * np.cos(pit) * np.cos(u_ang * 0.76)
            rings[ri] = np.stack([lx, ly, lz], axis=-1)
        return loft_rings_grid(
            rings,
            closed_u=False,
            u_range=(0.54, 0.60),
            v_range=(0.35, 0.33) if is_upper else (0.39, 0.41),
            flip_winding=not is_upper,
        )

    left_upper = make_lid_shell(pitch_margin, pitch_top, is_upper=True)
    pitch_low_margin = (-0.48 + droop * 0.14) * arch_shape + 0.03 * u_ang
    pitch_low_bot = np.full_like(u_ang, -1.18)
    left_lower = make_lid_shell(pitch_low_margin, pitch_low_bot, is_upper=False)

    right_upper = mirror_x_submesh(left_upper)
    right_lower = mirror_x_submesh(left_lower)

    lash_pts_l: list[tuple[float, float, float]] = []
    lash_rad: list[float] = []
    for idx_u in range(1, n_u):
        ua = float(u_ang[idx_u])
        pit = float(pitch_margin[idx_u]) - 0.02
        rv = r_outer + 0.0004
        lx = x_eye + rv * math.sin(ua) * 1.13
        ly = y_eye + rv * math.sin(pit) * math.cos(ua * 0.42)
        lz = z_eye + rv * np.cos(pit) * np.cos(ua * 0.76)
        lash_pts_l.append((lx, ly, lz))
        lash_rad.append(0.0011 if is_female else 0.00075)
    if is_female:
        last_x, last_y, last_z = lash_pts_l[-1]
        lash_pts_l.append((last_x + 0.0038, last_y + 0.0022, last_z - 0.0012))
        lash_rad.append(0.0003)
    lash_rad[0] *= 0.45

    left_lash = loft_bezier_lock(lash_pts_l, lash_rad, aspect=0.65, groove=0.0, n_steps=12, n_sides=6)
    right_lash = mirror_x_submesh(left_lash)

    return (
        merge_submeshes([left_upper, left_lower, right_upper, right_lower]),
        merge_submeshes([left_lash, right_lash]),
    )


def build_sculpted_eyebrows(
    head_rings: np.ndarray,
    theta_eye: float,
    p: dict[str, Any],
) -> SubMesh:
    """Builds 3D sculpted LeftBrow & RightBrow strips anchored directly on the 3D brow ridge."""
    is_male = p["gender"] == "male"
    tilt = float(p["brow_tilt"]) * 0.024
    arch = float(p["brow_arch"]) * 3.0
    asym = float(p.get("asym_brow", 0.0)) * 3.2

    thick = 0.0038 if is_male else 0.0025
    brows: list[SubMesh] = []
    for side in (1.0, -1.0):
        extra_lift = asym if side < 0 else 0.0
        thetas = [
            side * (theta_eye * 0.36),
            side * (theta_eye * 0.85),
            side * (theta_eye * 1.34),
            side * (theta_eye * 1.72),
        ]
        s_vals = [
            0.700 - tilt + extra_lift * 0.5,
            0.708 + arch * 0.55 - tilt * 0.3 + extra_lift,
            0.710 + arch + extra_lift * 0.9,
            0.692 + tilt * 0.25 + extra_lift * 0.3,
        ]
        pts: list[tuple[float, float, float]] = []
        for sv, tv in zip(s_vals, thetas):
            pos, nrm = sample_head_point(head_rings, sv, tv)
            p_out = pos + nrm * 0.0021
            pts.append((float(p_out[0]), float(p_out[1]), float(p_out[2])))
        radii = [thick * 0.72, thick * 1.05, thick * 0.88, thick * 0.24]
        brows.append(
            loft_bezier_lock(
                pts,
                radii,
                aspect=0.52,
                groove=0.14,
                n_steps=11,
                n_sides=7,
                out_hint=(side * 0.25, 0.15, 0.95),
            )
        )
    return merge_submeshes(brows)


def build_sculpted_ears(head_rings: np.ndarray, is_male: bool) -> SubMesh:
    """Sculpts 3D anatomical LeftEar & RightEar (concha bowl + C-shaped outer helix + earlobe + tragus)."""
    anchor_pos, _ = sample_head_point(head_rings, 0.585, 1.50)
    ax, ay, az = float(anchor_pos[0]) - 0.003, float(anchor_pos[1]), float(anchor_pos[2]) - 0.004
    sc = 1.04 if is_male else 0.92

    helix_pts = [
        (ax + 0.003 * sc, ay + 0.011 * sc, az + 0.009 * sc),
        (ax + 0.010 * sc, ay + 0.026 * sc, az + 0.003 * sc),
        (ax + 0.015 * sc, ay + 0.022 * sc, az - 0.012 * sc),
        (ax + 0.014 * sc, ay + 0.002 * sc, az - 0.016 * sc),
        (ax + 0.010 * sc, ay - 0.017 * sc, az - 0.010 * sc),
        (ax + 0.005 * sc, ay - 0.025 * sc, az + 0.001 * sc),
        (ax + 0.001 * sc, ay - 0.021 * sc, az + 0.008 * sc),
    ]
    helix_r = [0.0038 * sc, 0.0048 * sc, 0.0052 * sc, 0.0048 * sc, 0.0054 * sc, 0.0064 * sc, 0.0042 * sc]
    helix = loft_bezier_lock(
        helix_pts,
        helix_r,
        aspect=0.72,
        groove=0.05,
        n_steps=16,
        n_sides=8,
        out_hint=(1.0, 0.0, -0.25),
        u_range=(0.72, 0.78),
        v_range=(0.36, 0.44),
    )

    plate = build_uv_sphere(
        center=(ax + 0.006 * sc, ay + 0.001 * sc, az - 0.004 * sc),
        radius=(0.0052 * sc, 0.021 * sc, 0.0115 * sc),
        n_lat=10,
        n_lon=12,
    )
    plate.uv[:] = (0.74, 0.40)

    tragus = build_uv_sphere(
        center=(ax + 0.004 * sc, ay - 0.004 * sc, az + 0.007 * sc),
        radius=(0.0035 * sc, 0.0052 * sc, 0.0042 * sc),
        n_lat=8,
        n_lon=10,
    )
    tragus.uv[:] = (0.74, 0.40)

    left_ear = merge_submeshes([helix, plate, tragus])
    right_ear = mirror_x_submesh(left_ear)
    return merge_submeshes([left_ear, right_ear])


def build_scalp_underlayer(
    head_rings: np.ndarray,
    style: str,
) -> SubMesh:
    """
    Builds a close-fitting 3D anatomical scalp base conforming to the upper & posterior
    cranium ONLY where hair roots grow (leaving M-shaped receding temples completely bare on `m3`).
    """
    nv, nu, _ = head_rings.shape
    u_grid = np.linspace(0.0, 1.0, nu, dtype=np.float32)[None, :]
    theta = (u_grid - 0.5) * (2.0 * math.pi)

    abs_t = np.abs(theta)
    back_blend = np.clip((abs_t - 1.22) / 0.58, 0.0, 1.0)
    if style == "receding":
        m_recess = 0.082 * np.exp(-(((abs_t - 0.56) / 0.24) ** 2)) - 0.025 * np.exp(-((abs_t / 0.18) ** 2))
        front_s = 0.855 + m_recess
    elif style == "bun":
        front_s = 0.815 + 0.025 * (abs_t ** 2)
    else:
        front_s = 0.795 + 0.020 * (abs_t ** 2)

    nape_s = 0.36 if style in ("bun", "parted", "receding") else 0.32
    s_hairline = (1.0 - back_blend) * front_s + back_blend * nape_s

    n_rows = 20
    t_rows = np.linspace(0.0, 1.0, n_rows, dtype=np.float32)[:, None]
    s_target = s_hairline + t_rows * (1.0 - s_hairline)

    scalp_rings = np.zeros((n_rows, nu, 3), dtype=np.float32)
    head_c = np.array([0.0, 0.145, -0.012], dtype=np.float32)
    for j in range(nu):
        fi = np.clip(s_target[:, j], 0.0, 1.0) * (nv - 1)
        i0 = np.minimum(nv - 2, fi.astype(np.int32))
        ti = (fi - i0)[:, None]
        p_interp = (1.0 - ti) * head_rings[i0, j] + ti * head_rings[i0 + 1, j]
        rad_dir = normalize_vecs(p_interp - head_c)
        lift = (0.0006 + 0.0046 * np.sin(np.minimum(1.0, t_rows[:, 0] * 1.6) * (0.5 * math.pi)))[:, None]
        scalp_rings[:, j, :] = p_interp + rad_dir * lift

    scalp_rings[:, -1, :] = scalp_rings[:, 0, :]
    return loft_rings_grid(scalp_rings, closed_u=True, cap_end=True, v_range=(0.95, 0.05))


def _lock_on_skull(
    head_rings: np.ndarray,
    st_lifts: list[tuple[float, float, float]],
    radii: list[float],
    *,
    aspect: float = 0.54,
    groove: float = 0.15,
    twist: float = 0.18,
    n_steps: int = 14,
    n_sides: int = 8,
    extra_pts: list[tuple[float, float, float]] | None = None,
) -> SubMesh:
    """Anchors control points `(s, theta, normal_lift)` directly onto `head_rings`."""
    pts: list[tuple[float, float, float]] = []
    for sv, tv, lift in st_lifts:
        pos, nrm = sample_head_point(head_rings, sv, tv)
        p3 = pos + nrm * lift
        pts.append((float(p3[0]), float(p3[1]), float(p3[2])))
    if extra_pts:
        pts.extend(extra_pts)
    return loft_bezier_lock(pts, radii, aspect=aspect, groove=groove, twist=twist, n_steps=n_steps, n_sides=n_sides)


def build_hairstyle_3d(
    cid: str,
    p: dict[str, Any],
    head_rings: np.ndarray,
) -> tuple[SubMesh, list[tuple[SubMesh, str]]]:
    """
    Sculpts 8 unmistakably distinct, volumetric multi-strand 3D hairstyles (20-32 Bezier hair locks
    + fitted anatomical scalp base) plus optional hair accessories (`scrunchie`, `clips`, `hairpin`).
    """
    style = p["style"]
    locks: list[SubMesh] = [build_scalp_underlayer(head_rings, style)]
    extras: list[tuple[SubMesh, str]] = []

    if cid == "m1":
        bang_specs = [
            ([(0.94, -0.15, 0.008), (0.87, -0.58, 0.014), (0.77, -0.72, 0.011), (0.69, -0.68, 0.006)], [0.014, 0.019, 0.013, 0.002]),
            ([(0.95, -0.05, 0.009), (0.86, -0.34, 0.016), (0.76, -0.40, 0.014), (0.68, -0.33, 0.008)], [0.015, 0.020, 0.014, 0.002]),
            ([(0.95, 0.04, 0.010), (0.85, -0.10, 0.017), (0.75, -0.16, 0.015), (0.66, -0.08, 0.010)], [0.015, 0.021, 0.014, 0.002]),
            ([(0.95, 0.12, 0.010), (0.85, 0.14, 0.018), (0.74, 0.07, 0.016), (0.65, 0.02, 0.010)], [0.014, 0.019, 0.013, 0.002]),
            ([(0.94, 0.22, 0.009), (0.86, 0.36, 0.016), (0.77, 0.43, 0.014), (0.69, 0.39, 0.008)], [0.015, 0.020, 0.014, 0.002]),
            ([(0.94, 0.30, 0.008), (0.86, 0.62, 0.015), (0.76, 0.74, 0.012), (0.67, 0.72, 0.007)], [0.014, 0.019, 0.013, 0.002]),
        ]
        for st, rad in bang_specs:
            locks.append(_lock_on_skull(head_rings, st, rad, aspect=0.52, twist=0.25))

        for k_idx, th in enumerate(np.linspace(-2.95, 2.95, 16)):
            if abs(th) < 0.78:
                continue
            flare = 0.015 + 0.005 * ((k_idx % 3) - 1)
            end_s = 0.44 if abs(th) < 1.65 else 0.33
            twist_dir = 0.30 if th > 0 else -0.30
            locks.append(
                _lock_on_skull(
                    head_rings,
                    [
                        (0.96, th * 0.45, 0.008),
                        (0.82, th * 0.88, 0.016),
                        (0.62, th + 0.08 * math.sin(k_idx), flare),
                        (end_s, th + 0.14 * math.cos(k_idx), flare + 0.005),
                    ],
                    [0.016, 0.023, 0.019, 0.003],
                    aspect=0.55,
                    twist=twist_dir,
                )
            )

        c_pos, _ = sample_head_point(head_rings, 0.96, 0.0)
        cx, cy, cz = float(c_pos[0]), float(c_pos[1]), float(c_pos[2])
        for dx, dz, tx, tz in ((-0.012, -0.010, -0.036, -0.028), (0.010, -0.018, 0.034, -0.044), (0.004, 0.005, 0.022, 0.028)):
            locks.append(
                loft_bezier_lock(
                    [(cx + dx * 0.4, cy - 0.004, cz + dz * 0.4), (cx + dx, cy + 0.018, cz + dz), (cx + tx, cy + 0.036, cz + tz)],
                    [0.011, 0.012, 0.002],
                    aspect=0.60,
                    n_steps=10,
                    n_sides=7,
                )
            )

    elif cid == "f1":
        part_th = 0.22
        curtain_specs = [
            ([(0.89, part_th, 0.007), (0.84, 0.48, 0.013), (0.74, 0.72, 0.012), (0.61, 0.92, 0.008)], [0.012, 0.018, 0.014, 0.002]),
            ([(0.89, part_th + 0.06, 0.007), (0.82, 0.78, 0.013), (0.68, 1.08, 0.011), (0.50, 1.24, 0.009)], [0.012, 0.017, 0.012, 0.002]),
            ([(0.89, part_th - 0.04, 0.007), (0.84, -0.14, 0.014), (0.75, -0.46, 0.013), (0.64, -0.74, 0.008)], [0.013, 0.019, 0.015, 0.002]),
            ([(0.89, part_th - 0.08, 0.007), (0.83, -0.52, 0.014), (0.70, -0.92, 0.012), (0.52, -1.18, 0.008)], [0.013, 0.018, 0.013, 0.002]),
        ]
        for st, rad in curtain_specs:
            locks.append(_lock_on_skull(head_rings, st, rad, aspect=0.48, twist=0.15))

        for th in np.linspace(-2.75, 2.75, 12):
            if abs(th) < 0.85:
                continue
            locks.append(
                _lock_on_skull(
                    head_rings,
                    [(0.88, th * 0.55, 0.007), (0.78, th * 0.92, 0.011), (0.75, math.copysign(2.85, th), 0.010)],
                    [0.015, 0.020, 0.013],
                    aspect=0.46,
                )
            )

        knot_pos, _ = sample_head_point(head_rings, 0.77, math.pi)
        kx, ky, kz = float(knot_pos[0]), float(knot_pos[1]), float(knot_pos[2]) - 0.008
        tie_pts = [
            (kx + 0.018 * math.cos(a), ky + 0.018 * math.sin(a), kz - 0.003 * math.cos(2.0 * a))
            for a in np.linspace(0.0, 2.0 * math.pi, 13)
        ]
        extras.append((loft_bezier_lock(tie_pts, [0.0065] * 13, aspect=0.85, cap_ends=False, n_steps=18, n_sides=8), "scrunchie"))

        pony_offsets = [
            (0.0, 0.008, 0.021),
            (-0.016, 0.003, 0.017),
            (0.016, 0.003, 0.017),
            (-0.024, -0.006, 0.015),
            (0.024, -0.006, 0.015),
            (-0.011, -0.010, 0.016),
            (0.011, -0.010, 0.016),
        ]
        for idx_p, (ox, oy, r_mid) in enumerate(pony_offsets):
            sway = (idx_p % 2 * 2 - 1) * 0.008
            p_pts = [
                (kx + ox * 0.4, ky + oy * 0.4, kz - 0.004),
                (kx + ox * 1.1, ky + 0.018 + oy, kz - 0.042),
                (kx + ox * 1.45 + sway, ky - 0.038 + oy * 0.6, kz - 0.072),
                (kx + ox * 1.25 - sway * 0.5, ky - 0.110, kz - 0.064),
                (kx + ox * 0.85 + sway, ky - 0.172, kz - 0.082),
            ]
            locks.append(
                loft_bezier_lock(
                    p_pts,
                    [r_mid * 0.72, r_mid * 1.08, r_mid * 1.0, r_mid * 0.68, 0.0025],
                    aspect=0.62,
                    groove=0.18,
                    twist=0.35 * (1 if ox >= 0 else -1),
                    n_steps=16,
                    n_sides=8,
                    out_hint=(0.0, 0.4, -1.0),
                )
            )

    elif cid == "m2":
        for wi in range(8):
            t_w = wi / 7.0
            s_root = 0.82 + t_w * 0.13
            locks.append(
                _lock_on_skull(
                    head_rings,
                    [
                        (s_root, 0.52 - t_w * 0.12, 0.005),
                        (s_root + 0.04, 0.16 - t_w * 0.10, 0.022 - t_w * 0.005),
                        (s_root + 0.02, -0.34 - t_w * 0.14, 0.020 - t_w * 0.004),
                        (s_root - 0.05, -0.86 - t_w * 0.18, 0.011),
                    ],
                    [0.013, 0.022, 0.020, 0.004],
                    aspect=0.48,
                    twist=-0.22,
                )
            )
        for th in np.linspace(-2.90, 2.90, 14):
            if abs(th) < 0.88:
                continue
            locks.append(
                _lock_on_skull(
                    head_rings,
                    [(0.86, th * 0.80, 0.008), (0.68, th * 0.96, 0.010), (0.44, th * 1.03, 0.006)],
                    [0.016, 0.019, 0.004],
                    aspect=0.45,
                )
            )
        for side in (-1.0, 1.0):
            locks.append(
                _lock_on_skull(
                    head_rings,
                    [(0.76, side * 1.18, 0.005), (0.63, side * 1.28, 0.004), (0.50, side * 1.32, 0.002)],
                    [0.009, 0.007, 0.002],
                    aspect=0.42,
                    n_steps=9,
                )
            )

    elif cid == "m3":
        for off in (-0.10, 0.0, 0.10):
            locks.append(
                _lock_on_skull(
                    head_rings,
                    [(0.96, off * 0.5, 0.007), (0.90, off, 0.010), (0.84, off * 1.2, 0.005)],
                    [0.011, 0.013, 0.0025],
                    aspect=0.46,
                    n_steps=10,
                )
            )
        for k_i, th in enumerate(np.linspace(-2.98, 2.98, 16)):
            if abs(th) < 1.02:
                continue
            locks.append(
                _lock_on_skull(
                    head_rings,
                    [
                        (0.84, th * 0.92, 0.006),
                        (0.68, th, 0.013 + (k_i % 2) * 0.003),
                        (0.50, th * 1.02, 0.014),
                        (0.36, th * 1.04, 0.008),
                    ],
                    [0.014, 0.021, 0.018, 0.004],
                    aspect=0.55,
                    twist=0.18 if th > 0 else -0.18,
                )
            )

    elif cid == "m4":
        for side in (-1.0, 1.0):
            locks.append(
                _lock_on_skull(
                    head_rings,
                    [(0.91, side * 0.05, 0.009), (0.83, side * 0.34, 0.017), (0.71, side * 0.62, 0.015), (0.56, side * 0.82, 0.012)],
                    [0.014, 0.020, 0.016, 0.0025],
                    aspect=0.50,
                    twist=side * 0.28,
                )
            )
            locks.append(
                _lock_on_skull(
                    head_rings,
                    [(0.92, side * 0.14, 0.009), (0.81, side * 0.68, 0.017), (0.65, side * 1.02, 0.016), (0.46, side * 1.16, 0.014)],
                    [0.015, 0.021, 0.016, 0.003],
                    aspect=0.50,
                    twist=side * 0.24,
                )
            )
        for k_i, th in enumerate(np.linspace(-2.96, 2.96, 18)):
            if abs(th) < 0.88:
                continue
            is_nape = abs(th) > 1.75
            end_s = 0.16 if is_nape else 0.36
            kick = 0.022 if is_nape else 0.015
            locks.append(
                _lock_on_skull(
                    head_rings,
                    [
                        (0.95, th * 0.50, 0.009),
                        (0.76, th * 0.94, 0.017),
                        (0.48, th, 0.015),
                        (end_s, th + (0.08 if k_i % 2 == 0 else -0.08), kick),
                    ],
                    [0.016, 0.023, 0.018, 0.003],
                    aspect=0.54,
                    twist=0.26 if th > 0 else -0.26,
                )
            )

    elif cid == "f2":
        part_th = 0.42
        locks.append(
            _lock_on_skull(
                head_rings,
                [(0.88, part_th, 0.008), (0.83, 0.04, 0.017), (0.73, -0.48, 0.016), (0.56, -0.88, 0.015), (0.32, -1.04, 0.011)],
                [0.015, 0.022, 0.020, 0.016, 0.003],
                aspect=0.45,
                twist=-0.18,
            )
        )
        locks.append(
            _lock_on_skull(
                head_rings,
                [(0.89, part_th + 0.05, 0.008), (0.76, 0.84, 0.016), (0.54, 1.08, 0.017), (0.28, 1.02, 0.010)],
                [0.015, 0.022, 0.019, 0.003],
                aspect=0.45,
                twist=0.16,
            )
        )
        for idx_b, th in enumerate(np.linspace(-3.00, 3.00, 20)):
            if -0.82 < th < 0.82:
                continue
            back_f = min(1.0, max(0.0, (abs(th) - 1.1) / 1.8))
            tip_s = 0.24 + back_f * 0.10 + (0.03 if th > 0 else -0.01)
            locks.append(
                _lock_on_skull(
                    head_rings,
                    [
                        (0.93, part_th * 0.3 + th * 0.45, 0.009),
                        (0.76, th * 0.96, 0.017),
                        (0.50, th, 0.019),
                        (tip_s, th * 0.97, 0.008),
                    ],
                    [0.016, 0.024, 0.023, 0.004],
                    aspect=0.44,
                    groove=0.10,
                    twist=0.06 if idx_b % 2 == 0 else -0.06,
                )
            )

    elif cid == "f3":
        for th in np.linspace(-2.90, 2.90, 16):
            if abs(th) < 0.55:
                locks.append(
                    _lock_on_skull(
                        head_rings,
                        [(0.83, th, 0.004), (0.95, th * 0.7, 0.007), (0.76, math.copysign(2.95, th + 0.01), 0.007)],
                        [0.014, 0.019, 0.013],
                        aspect=0.38,
                    )
                )
            else:
                locks.append(
                    _lock_on_skull(
                        head_rings,
                        [(0.82, th * 0.82, 0.005), (0.70, th * 0.98, 0.008), (0.64, math.copysign(2.95, th), 0.008)],
                        [0.015, 0.019, 0.012],
                        aspect=0.40,
                    )
                )
        for side in (-1.0, 1.0):
            locks.append(
                _lock_on_skull(
                    head_rings,
                    [(0.78, side * 1.08, 0.005), (0.62, side * 1.22, 0.006), (0.44, side * 1.18, 0.004)],
                    [0.007, 0.005, 0.0012],
                    aspect=0.45,
                    n_steps=10,
                )
            )
        bun_pos, _ = sample_head_point(head_rings, 0.64, math.pi)
        bx, by, bz = float(bun_pos[0]), float(bun_pos[1]), float(bun_pos[2]) - 0.014
        coil_pts: list[tuple[float, float, float]] = []
        coil_r: list[float] = []
        for step in range(22):
            ang = step * 0.56
            rad_c = 0.036 - (step / 21.0) * 0.022
            z_off = -0.004 - (step / 21.0) * 0.024
            coil_pts.append((bx + rad_c * math.cos(ang), by + rad_c * math.sin(ang), bz + z_off))
            coil_r.append(0.016 - (step / 21.0) * 0.007)
        locks.append(loft_bezier_lock(coil_pts, coil_r, aspect=0.78, groove=0.16, n_steps=32, n_sides=8, out_hint=(0, 0, -1)))

        pin_mesh = loft_bezier_lock(
            [(bx - 0.048, by + 0.018, bz - 0.012), (bx, by, bz - 0.014), (bx + 0.048, by - 0.018, bz - 0.012)],
            [0.0028, 0.0024, 0.0012],
            aspect=0.95,
            groove=0.0,
            n_steps=8,
            n_sides=6,
        )
        extras.append((pin_mesh, "gold_metal"))

    else:  # cid == "f4"
        for b_th in (-0.52, -0.26, -0.04, 0.18, 0.44):
            locks.append(
                _lock_on_skull(
                    head_rings,
                    [(0.91, b_th * 0.5, 0.008), (0.83, b_th, 0.015), (0.72, b_th * 1.04, 0.012)],
                    [0.013, 0.017, 0.0025],
                    aspect=0.46,
                    n_steps=11,
                )
            )
        for side in (-1.0, 1.0):
            locks.append(
                _lock_on_skull(
                    head_rings,
                    [(0.86, side * 0.76, 0.009), (0.68, side * 1.02, 0.014), (0.46, side * 1.04, 0.013), (0.28, side * 0.96, 0.009)],
                    [0.013, 0.017, 0.015, 0.003],
                    aspect=0.45,
                )
            )
        for th in np.linspace(-2.90, 2.90, 12):
            if abs(th) < 0.95:
                continue
            locks.append(
                _lock_on_skull(
                    head_rings,
                    [(0.93, th * 0.55, 0.008), (0.76, th, 0.012), (0.50, th, 0.009)],
                    [0.015, 0.020, 0.008],
                    aspect=0.48,
                )
            )
        for side in (-1.0, 1.0):
            root_pos, _ = sample_head_point(head_rings, 0.74, side * 1.88)
            rx_t, ry_t, rz_t = float(root_pos[0]) + side * 0.008, float(root_pos[1]), float(root_pos[2]) - 0.004
            extras.append((build_uv_sphere((rx_t, ry_t, rz_t), 0.011, n_lat=8, n_lon=10), "clip_accent"))
            for strand_i, (dz_s, r_s) in enumerate(((-0.008, 0.017), (0.009, 0.016), (0.0, 0.018), (-0.014, 0.014))):
                wave_x = (0.014 if strand_i % 2 == 0 else 0.004) * side
                t_pts = [
                    (rx_t, ry_t, rz_t + dz_s * 0.4),
                    (rx_t + side * 0.032, ry_t + 0.010, rz_t + dz_s - 0.010),
                    (rx_t + side * 0.048 + wave_x, ry_t - 0.048, rz_t + dz_s * 1.4 - 0.004),
                    (rx_t + side * 0.038 - wave_x * 0.5, ry_t - 0.115, rz_t + dz_s * 1.2 + 0.010),
                    (rx_t + side * 0.052 + wave_x, ry_t - 0.178, rz_t + dz_s - 0.006),
                ]
                locks.append(
                    loft_bezier_lock(
                        t_pts,
                        [r_s * 0.68, r_s * 1.06, r_s * 0.96, r_s * 0.66, 0.0025],
                        aspect=0.64,
                        groove=0.16,
                        twist=side * 0.36,
                        n_steps=16,
                        n_sides=8,
                        out_hint=(side, 0.2, 0.0),
                    )
                )
        for ci, s_clip in enumerate((0.77, 0.73)):
            cp, cn = sample_head_point(head_rings, s_clip, 0.74)
            c_center = cp + cn * 0.015
            clip_bar = transform_submesh(
                build_rounded_slab(0.022, 0.0035, 0.006, 0.0015),
                translate=(float(c_center[0]), float(c_center[1]), float(c_center[2])),
                rot_xyz=(0.15, -0.68, -0.25 + ci * 0.14),
            )
            extras.append((clip_bar, "clip_accent" if ci == 0 else "gold_metal"))

    return merge_submeshes(locks), extras


def build_glasses_3d(
    eye_info: tuple[float, float, float, float, float],
    head_rings: np.ndarray,
    kind: str,
) -> tuple[SubMesh, SubMesh]:
    """
    Sculpts 3D eyewear (`half_rim` titanium for `m3`, `gold_wire` octagonal/round PM frame for `f3`)
    with nose bridge, nose pads, temple arms hooking neatly over ears, and tinted semi-transparent 3D lenses.
    """
    x_eye, y_eye, z_eye, r_eye, _ = eye_info
    z_frame = z_eye + r_eye + 0.0105
    ear_pos, _ = sample_head_point(head_rings, 0.64, 1.50)
    ex_ear, ey_ear, ez_ear = float(ear_pos[0]) + 0.005, float(ear_pos[1]) + 0.010, float(ear_pos[2])

    frame_parts: list[SubMesh] = []
    lens_parts: list[SubMesh] = []
    lw = 0.0225 if kind == "half_rim" else 0.0215
    lh = 0.0145 if kind == "half_rim" else 0.0165

    for side in (-1.0, 1.0):
        cx = side * x_eye
        if kind == "half_rim":
            brow_pts = [
                (cx - side * lw * 0.92, y_eye + lh * 0.55, z_frame - 0.001),
                (cx - side * lw * 0.45, y_eye + lh * 0.88, z_frame + 0.001),
                (cx + side * lw * 0.45, y_eye + lh * 0.86, z_frame + 0.001),
                (cx + side * lw * 0.98, y_eye + lh * 0.48, z_frame - 0.002),
            ]
            frame_parts.append(
                loft_bezier_lock(brow_pts, [0.0018, 0.0024, 0.0024, 0.0019], aspect=0.85, groove=0.0, n_steps=10, n_sides=6)
            )
        else:
            rim_pts = [
                (cx + lw * math.cos(a), y_eye + lh * math.sin(a), z_frame - 0.0015 * (math.cos(a) ** 2))
                for a in np.linspace(0.0, 2.0 * math.pi, 15)
            ]
            frame_parts.append(
                loft_bezier_lock(rim_pts, [0.0013] * 15, aspect=0.95, groove=0.0, cap_ends=False, n_steps=18, n_sides=6)
            )

        frame_parts.append(
            loft_bezier_lock(
                [(cx - side * lw * 0.86, y_eye + 0.002, z_frame - 0.002), (side * 0.010, y_eye - 0.005, z_frame - 0.011)],
                [0.0011, 0.0018],
                aspect=0.8,
                groove=0.0,
                n_steps=5,
                n_sides=5,
            )
        )

        temple_pts = [
            (cx + side * lw * 0.98, y_eye + lh * 0.35, z_frame - 0.002),
            (side * (ex_ear + 0.002), ey_ear + 0.003, (z_frame + ez_ear) * 0.5),
            (side * ex_ear, ey_ear + 0.002, ez_ear - 0.006),
            (side * (ex_ear - 0.003), ey_ear - 0.016, ez_ear - 0.022),
        ]
        frame_parts.append(
            loft_bezier_lock(temple_pts, [0.0018, 0.0016, 0.0015, 0.0013], aspect=0.75, groove=0.0, n_steps=11, n_sides=6)
        )

        lens = build_rounded_slab(lw * 1.86, 0.0014, lh * 1.78, radius=0.0045, n_corner=3)
        lens = transform_submesh(lens, translate=(cx, y_eye, z_frame - 0.0005), rot_xyz=(0.5 * math.pi, 0.0, 0.0))
        lens_parts.append(lens)

    bridge_pts = [
        (-x_eye + lw * 0.88, y_eye + lh * 0.45, z_frame - 0.001),
        (0.0, y_eye + lh * 0.62, z_frame + 0.0025),
        (x_eye - lw * 0.88, y_eye + lh * 0.45, z_frame - 0.001),
    ]
    frame_parts.append(loft_bezier_lock(bridge_pts, [0.0016, 0.0018, 0.0016], aspect=0.9, groove=0.0, n_steps=7, n_sides=6))

    return merge_submeshes(frame_parts), merge_submeshes(lens_parts)


def build_ear_jewelry_3d(head_rings: np.ndarray, cid: str) -> SubMesh | None:
    """Builds 3D gold hoop/drop earrings for `f2` or brushed-silver left helix ear cuff for `m4`."""
    anchor_pos, _ = sample_head_point(head_rings, 0.585, 1.50)
    ax, ay, az = float(anchor_pos[0]) - 0.003, float(anchor_pos[1]), float(anchor_pos[2]) - 0.004

    if cid == "f2":
        sc = 0.92
        lx, ly, lz = ax + 0.005 * sc, ay - 0.025 * sc, az + 0.001 * sc
        hoop_r = 0.0115
        hoop_pts = [
            (lx + 0.002 * math.sin(a), ly - hoop_r + hoop_r * math.cos(a), lz + hoop_r * math.sin(a))
            for a in np.linspace(0.0, 2.0 * math.pi, 15)
        ]
        left_hoop = loft_bezier_lock(hoop_pts, [0.0017] * 15, aspect=0.95, groove=0.0, cap_ends=False, n_steps=18, n_sides=6)
        return merge_submeshes([left_hoop, mirror_x_submesh(left_hoop)])

    if cid == "m4":
        sc = 1.04
        cx, cy, cz = ax + 0.014 * sc, ay + 0.008 * sc, az - 0.014 * sc
        cuff_pts = [
            (cx - 0.004 + 0.0055 * math.cos(a), cy + 0.001 * math.sin(a), cz + 0.0055 * math.sin(a))
            for a in np.linspace(-2.2, 2.2, 10)
        ]
        return loft_bezier_lock(cuff_pts, [0.0018] * 10, aspect=0.85, groove=0.0, n_steps=12, n_sides=6)

    return None


def build_character_head_glb(cid: str) -> int:
    """Builds and saves `client/public/models/chars/{cid}_base.glb`."""
    p = CHAR_PERSONAS[cid]
    is_male = p["gender"] == "male"

    head_mesh, head_rings, eye_info = sculpt_head_cranium_grid(cid, p)
    x_eye, y_eye, z_eye, r_eye, theta_eye = eye_info

    left_eyeball = build_uv_sphere((x_eye, y_eye, z_eye), r_eye, n_lat=18, n_lon=24, front_pole_z=True)
    right_eyeball = build_uv_sphere((-x_eye, y_eye, z_eye), r_eye, n_lat=18, n_lon=24, front_pole_z=True)
    lids_mesh, lashes_mesh = build_eyelids_and_lashes(eye_info, p)
    brows_mesh = build_sculpted_eyebrows(head_rings, theta_eye, p)
    ears_mesh = build_sculpted_ears(head_rings, is_male)
    hair_mesh, hair_extras = build_hairstyle_3d(cid, p, head_rings)

    builder = GlbSceneBuilder()
    skin_alb_png, skin_nrm_png, skin_mr_png = build_skin_pbr_maps(cid, p, theta_eye)
    hair_alb_png, hair_nrm_png, hair_mr_png = build_hair_pbr_maps(p["hair"], cid)
    eye_png = get_eyeball_png(p["iris"])

    t_skin_alb = builder.add_png_texture(skin_alb_png)
    t_skin_nrm = builder.add_png_texture(skin_nrm_png)
    t_skin_mr = builder.add_png_texture(skin_mr_png)

    t_hair_alb = builder.add_png_texture(hair_alb_png)
    t_hair_nrm = builder.add_png_texture(hair_nrm_png)
    t_hair_mr = builder.add_png_texture(hair_mr_png)
    t_eye = builder.add_png_texture(eye_png)

    mat_skin = builder.add_material(
        "SkinFace",
        base_tex=t_skin_alb,
        normal_tex=t_skin_nrm,
        normal_scale=0.85,
        mr_tex=t_skin_mr,
        ao_tex=t_skin_mr,
        ao_strength=0.65,
    )
    mat_hair = builder.add_material(
        "Hair",
        base_tex=t_hair_alb,
        normal_tex=t_hair_nrm,
        normal_scale=0.95,
        mr_tex=t_hair_mr,
        ao_tex=t_hair_mr,
        ao_strength=0.60,
    )
    mat_eye = builder.add_material(
        "EyeballGloss",
        base_tex=t_eye,
        roughness=0.05,
        metallic=0.0,
    )
    mat_lash = builder.add_material(
        "EyelashDark",
        base_color=(0.07, 0.05, 0.05, 1.0),
        roughness=0.55,
        metallic=0.02,
    )

    skin_combined = merge_submeshes([head_mesh, lids_mesh])
    m_head = builder.add_mesh("HeadCranium", [(skin_combined, mat_skin), (lashes_mesh, mat_lash)])
    m_le = builder.add_mesh("LeftEyeballMesh", [(left_eyeball, mat_eye)])
    m_re = builder.add_mesh("RightEyeballMesh", [(right_eyeball, mat_eye)])
    m_brows = builder.add_mesh("EyebrowsMesh", [(brows_mesh, mat_hair)])
    m_ears = builder.add_mesh("EarsMesh", [(ears_mesh, mat_skin)])
    m_hair = builder.add_mesh("HairSculptMesh", [(hair_mesh, mat_hair)])

    children: list[int] = [
        builder.add_node("HeadMesh", mesh_idx=m_head, is_root=False),
        builder.add_node("LeftEyeball", mesh_idx=m_le, is_root=False),
        builder.add_node("RightEyeball", mesh_idx=m_re, is_root=False),
        builder.add_node("LeftRightBrows", mesh_idx=m_brows, is_root=False),
        builder.add_node("SculptedEars", mesh_idx=m_ears, is_root=False),
        builder.add_node("HairSculpt", mesh_idx=m_hair, is_root=False),
    ]

    if hair_extras:
        mat_acc_map: dict[str, int] = {}
        extra_prims: list[tuple[SubMesh, int]] = []
        for sub_e, kind_e in hair_extras:
            if kind_e not in mat_acc_map:
                if kind_e == "gold_metal":
                    mat_acc_map[kind_e] = builder.add_material("HairGold", base_color=(0.92, 0.74, 0.34, 1.0), roughness=0.20, metallic=0.92)
                elif kind_e == "scrunchie":
                    mat_acc_map[kind_e] = builder.add_material("Scrunchie", base_color=(0.28, 0.36, 0.44, 1.0), roughness=0.72, metallic=0.04)
                else:
                    mat_acc_map[kind_e] = builder.add_material("HairClip", base_color=(0.94, 0.45, 0.52, 1.0), roughness=0.28, metallic=0.18)
            extra_prims.append((sub_e, mat_acc_map[kind_e]))
        m_hex = builder.add_mesh("HairAccessoriesMesh", extra_prims)
        children.append(builder.add_node("HairAccessories", mesh_idx=m_hex, is_root=False))

    if "glasses" in p:
        g_kind = p["glasses"]
        g_frame, g_lens = build_glasses_3d(eye_info, head_rings, g_kind)
        f_col = (0.72, 0.76, 0.82, 1.0) if g_kind == "half_rim" else (0.92, 0.76, 0.38, 1.0)
        mat_gf = builder.add_material("GlassesFrame", base_color=f_col, roughness=0.18, metallic=0.92)
        mat_gl = builder.add_material(
            "GlassesLens",
            base_color=(0.76, 0.88, 0.96, 0.24),
            roughness=0.08,
            metallic=0.05,
            alpha_mode="BLEND",
            double_sided=True,
        )
        m_glasses = builder.add_mesh("GlassesMesh", [(g_frame, mat_gf), (g_lens, mat_gl)])
        children.append(builder.add_node("Glasses3D", mesh_idx=m_glasses, is_root=False))

    jewelry = build_ear_jewelry_3d(head_rings, cid)
    if jewelry is not None:
        j_col = (0.94, 0.76, 0.34, 1.0) if cid == "f2" else (0.82, 0.85, 0.90, 1.0)
        mat_j = builder.add_material("EarJewelry", base_color=j_col, roughness=0.18, metallic=0.94)
        m_j = builder.add_mesh("EarJewelryMesh", [(jewelry, mat_j)])
        children.append(builder.add_node("EarJewelry3D", mesh_idx=m_j, is_root=False))

    builder.add_node(f"CharacterHead_{cid}", children=children, is_root=True)
    return builder.save(MODELS_DIR / "chars" / f"{cid}_base.glb")


# ===========================================================================
# 7. Section 2 — 40 Tailored Seated Outfits With Sculpted 5-Finger Human Hands
# ===========================================================================

_HAND_TEMPLATE_CACHE: dict[str, tuple[SubMesh, SubMesh]] = {}


def get_sculpted_5finger_hands(gender: str) -> tuple[SubMesh, SubMesh]:
    """
    Builds anatomical 3D Left (+X arm) and Right (-X arm) human hands in wrist-local coordinates
    (wrist origin `[0, 0, 0]`, palm extending along `+Z`, palm facing inward/downward naturally):
      - Flattened metacarpal palm block with palmar arch & dorsal contour (`6` lofted rings)
      - Thenar muscle mound + angled opposable 2-joint thumb
      - 4 distinct tapered multi-joint slightly-curled fingers (`Index`, `Middle`, `Ring`, `Pinky`)
        with visible inter-digital spacing.
    """
    if gender in _HAND_TEMPLATE_CACHE:
        return _HAND_TEMPLATE_CACHE[gender]

    sc = 1.00 if gender == "male" else 0.88
    nu = 21
    phi = np.linspace(-math.pi, math.pi, nu, dtype=np.float32)
    sin_p = np.sin(phi)
    cos_p = np.cos(phi)

    palm_stations = [
        (0.000 * sc, 0.026 * sc, 0.019 * sc, 0.000 * sc, 0.000 * sc, 0.08),
        (0.018 * sc, 0.032 * sc, 0.017 * sc, -0.002 * sc, 0.000 * sc, 0.14),
        (0.040 * sc, 0.038 * sc, 0.015 * sc, -0.002 * sc, -0.001 * sc, 0.20),
        (0.062 * sc, 0.039 * sc, 0.013 * sc, 0.000 * sc, -0.002 * sc, 0.24),
        (0.075 * sc, 0.038 * sc, 0.011 * sc, 0.001 * sc, -0.003 * sc, 0.24),
        (0.081 * sc, 0.034 * sc, 0.008 * sc, 0.001 * sc, -0.004 * sc, 0.20),
    ]
    palm_rings = np.zeros((len(palm_stations), nu, 3), dtype=np.float32)
    for ri, (zv, hw, hh, xo, yo, bk) in enumerate(palm_stations):
        flat = 1.0 + bk * ((sin_p * cos_p) ** 2) * 4.0
        px = xo + hw * sin_p * flat
        palmar_cup = 0.0025 * sc * np.exp(-((sin_p / 0.55) ** 2)) * np.maximum(0.0, -cos_p) * (1.0 if 1 <= ri <= 4 else 0.0)
        py = yo + hh * cos_p * flat + palmar_cup
        arch_y = -0.0035 * sc * (sin_p ** 2) * (ri / 5.0)
        palm_rings[ri] = np.stack([px, py + arch_y, np.full_like(px, zv)], axis=-1)
    palm_rings[:, -1, :] = palm_rings[:, 0, :]
    palm_mesh = loft_rings_grid(palm_rings, closed_u=True, cap_start=True, cap_end=True)

    thumb_pts = [
        (-0.022 * sc, -0.006 * sc, 0.020 * sc),
        (-0.039 * sc, -0.012 * sc, 0.040 * sc),
        (-0.046 * sc, -0.017 * sc, 0.062 * sc),
        (-0.041 * sc, -0.021 * sc, 0.081 * sc),
    ]
    thumb_r = [0.0135 * sc, 0.0102 * sc, 0.0086 * sc, 0.0058 * sc]
    thumb_mesh = loft_bezier_lock(
        thumb_pts,
        thumb_r,
        aspect=0.84,
        groove=0.03,
        n_steps=10,
        n_sides=8,
        out_hint=(-0.7, 0.6, 0.2),
    )

    finger_specs = [
        ("index", -0.0255 * sc, 0.077 * sc, 0.068 * sc, 0.0074 * sc, 0.42, -0.0025 * sc),
        ("middle", -0.0082 * sc, 0.080 * sc, 0.075 * sc, 0.0077 * sc, 0.48, -0.0005 * sc),
        ("ring", 0.0092 * sc, 0.078 * sc, 0.070 * sc, 0.0072 * sc, 0.55, 0.0012 * sc),
        ("pinky", 0.0255 * sc, 0.073 * sc, 0.056 * sc, 0.0061 * sc, 0.64, 0.0032 * sc),
    ]
    finger_meshes: list[SubMesh] = []
    for _, xb, zk, flen, br, curl, spx in finger_specs:
        y0 = -0.0035 * sc - 0.002 * sc * ((xb / (0.026 * sc)) ** 2)
        l1, l2, l3 = flen * 0.44, flen * 0.31, flen * 0.25
        a1, a2, a3 = curl * 0.36, curl * 0.88, curl * 1.32
        p0 = (xb, y0, zk - 0.004 * sc)
        p1 = (xb + spx * 0.4, y0 - l1 * math.sin(a1), zk + l1 * math.cos(a1))
        p2 = (p1[0] + spx * 0.35, p1[1] - l2 * math.sin(a2), p1[2] + l2 * math.cos(a2))
        p3 = (p2[0] + spx * 0.25, p2[1] - l3 * math.sin(a3), p2[2] + l3 * math.cos(a3))
        finger_meshes.append(
            loft_bezier_lock(
                [p0, p1, p2, p3],
                [br * 1.04, br * 0.94, br * 0.82, br * 0.58],
                aspect=0.88,
                groove=0.03,
                n_steps=10,
                n_sides=7,
                out_hint=(0.0, 1.0, 0.2),
            )
        )

    left_hand_raw = merge_submeshes([palm_mesh, thumb_mesh, *finger_meshes])
    left_hand = transform_submesh(left_hand_raw, rot_xyz=(0.10, -0.10, 0.24))
    left_hand.uv[:] = (0.50, 0.55)
    right_hand = mirror_x_submesh(left_hand)

    _HAND_TEMPLATE_CACHE[gender] = (left_hand, right_hand)
    return left_hand, right_hand


def build_articulated_arms(
    gender: str,
    oidx: int,
) -> tuple[dict[str, SubMesh], dict[str, SubMesh]]:
    """
    Sculpts articulated seated LeftArm (+X shoulder pivot) and RightArm (-X shoulder pivot):
      - Deltoid shoulder cap -> upper arm -> natural seated elbow bend -> tapered forearm
        extending forward/inward toward wrist `(±0.022, -0.230, +0.212)` so hands rest at
        `z ≈ +0.27..0.34` (matching `OfficeScene.ts` `phoneRoot` at `(-0.04, -0.22, 0.28)`).
      - `oidx == 1`: 3D rolled fabric cuff at mid-forearm + bare sculpted forearm.
      - Left wrist: 3D metallic wristwatch (strap + bezel case).
    """
    is_male = gender == "male"
    sc = 1.00 if is_male else 0.87

    arm_pts = [
        (-0.008 * sc, 0.012 * sc, -0.004 * sc),
        (0.014 * sc, -0.105 * sc, 0.010 * sc),
        (0.022 * sc, -0.218 * sc, 0.032 * sc),
        (0.002 * sc, -0.230 * sc, 0.125 * sc),
        (-0.022 * sc, -0.230 * sc, 0.212 * sc),
    ]

    coat_bulk = {1: 1.00, 2: 1.14, 3: 1.08, 4: 1.05, 5: 1.12}[oidx]
    r_sh = 0.058 * sc * coat_bulk
    r_el = 0.047 * sc * coat_bulk
    r_wr = 0.034 * sc * (1.0 if oidx == 1 else coat_bulk * 0.96)

    left_parts: dict[str, list[SubMesh]] = {"fabric": [], "skin": [], "white": [], "metal": [], "dark": []}

    if oidx == 1:
        sleeve_pts = arm_pts[:4]
        left_parts["fabric"].append(
            loft_bezier_lock(
                sleeve_pts,
                [r_sh, r_sh * 0.90, r_el, r_el * 0.90],
                aspect=0.92,
                groove=0.06,
                n_steps=13,
                n_sides=12,
                out_hint=(1.0, 0.2, 0.0),
                u_range=(0.60, 0.95),
                v_range=(0.15, 0.75),
            )
        )
        cuff_pts = [
            (0.006 * sc, -0.228 * sc, 0.108 * sc),
            (0.000 * sc, -0.230 * sc, 0.136 * sc),
        ]
        left_parts["fabric"].append(
            loft_bezier_lock(
                cuff_pts,
                [r_el * 1.02, r_el * 0.98],
                aspect=0.94,
                groove=0.04,
                n_steps=5,
                n_sides=12,
                out_hint=(1.0, 0.2, 0.0),
                u_range=(0.65, 0.90),
                v_range=(0.75, 0.88),
            )
        )
        forearm_pts = [
            (0.002 * sc, -0.230 * sc, 0.130 * sc),
            (-0.011 * sc, -0.230 * sc, 0.174 * sc),
            (-0.022 * sc, -0.230 * sc, 0.214 * sc),
        ]
        forearm = loft_bezier_lock(
            forearm_pts,
            [0.036 * sc, 0.032 * sc, 0.026 * sc],
            aspect=0.86,
            groove=0.02,
            n_steps=8,
            n_sides=10,
            out_hint=(0.8, 0.6, 0.0),
        )
        forearm.uv[:] = (0.50, 0.55)
        left_parts["skin"].append(forearm)
    else:
        left_parts["fabric"].append(
            loft_bezier_lock(
                arm_pts,
                [r_sh, r_sh * 0.90, r_el, r_el * 0.86, r_wr],
                aspect=0.92,
                groove=0.07,
                n_steps=16,
                n_sides=12,
                out_hint=(1.0, 0.2, 0.0),
                u_range=(0.60, 0.95),
                v_range=(0.10, 0.95),
            )
        )
        if oidx == 4:
            shirt_cuff = loft_bezier_lock(
                [(-0.019 * sc, -0.230 * sc, 0.204 * sc), (-0.023 * sc, -0.230 * sc, 0.218 * sc)],
                [r_wr * 0.88, r_wr * 0.86],
                aspect=0.90,
                groove=0.0,
                n_steps=4,
                n_sides=10,
                out_hint=(0.0, 1.0, 0.0),
            )
            left_parts["white"].append(shirt_cuff)

    lh_base, _ = get_sculpted_5finger_hands(gender)
    lh_placed = transform_submesh(
        lh_base,
        translate=(-0.022 * sc, -0.230 * sc, 0.208 * sc),
        rot_xyz=(0.04, -0.18, 0.0),
    )
    left_parts["skin"].append(lh_placed)

    right_out: dict[str, SubMesh] = {}
    for k, lst in left_parts.items():
        if lst:
            right_out[k] = mirror_x_submesh(merge_submeshes(lst))

    wx, wy, wz = -0.019 * sc, -0.230 * sc, 0.198 * sc
    strap = loft_bezier_lock(
        [(wx + 0.002, wy, wz - 0.007), (wx - 0.001, wy, wz + 0.007)],
        [0.030 * sc, 0.030 * sc],
        aspect=0.86,
        groove=0.0,
        n_steps=4,
        n_sides=12,
        out_hint=(0.0, 1.0, 0.0),
    )
    watch_case = transform_submesh(
        build_rounded_slab(0.026 * sc, 0.007 * sc, 0.024 * sc, radius=0.006 * sc, n_corner=3),
        translate=(wx + 0.006 * sc, wy + 0.024 * sc, wz),
        rot_xyz=(0.0, -0.18, -0.22),
    )
    left_parts["dark"].append(strap)
    left_parts["metal"].append(watch_case)

    left_out: dict[str, SubMesh] = {k: merge_submeshes(v) for k, v in left_parts.items() if v}
    return left_out, right_out


def sculpt_seated_torso_and_legs(
    gender: str,
    oidx: int,
) -> tuple[SubMesh, SubMesh, SubMesh, SubMesh]:
    """
    Sculpts the seated anatomical body in outfit coordinates aligned to both
    `OfficeScene.ts` (`TABLE_SURFACE_Y = 0.822`) and `AvatarPreview3D.tsx`
    (`seatCushion` top `y = 0.550`, `backrest` front `z = -0.126`, `topPlate` `y = 0.088`).
    """
    is_male = gender == "male"
    y_collar = 1.375 if is_male else 1.345
    nu = 37
    theta = np.linspace(-math.pi, math.pi, nu, dtype=np.float32)
    sin_t = np.sin(theta)
    cos_t = np.cos(theta)

    coat_bulk = {1: 1.00, 2: 1.08, 3: 1.05, 4: 1.04, 5: 1.06}[oidx]

    if is_male:
        stations = [
            (0.620, 0.168, 0.112, 0.118, 0.028),
            (0.680, 0.164, 0.110, 0.118, 0.026),
            (0.760, 0.158, 0.106, 0.116, 0.024),
            (0.850, 0.166, 0.112, 0.120, 0.022),
            (0.960, 0.180, 0.122, 0.124, 0.020),
            (1.070, 0.196, 0.132, 0.126, 0.019),
            (1.170, 0.212, 0.130, 0.124, 0.018),
            (1.255, 0.222, 0.116, 0.114, 0.018),
            (1.305, 0.175, 0.092, 0.094, 0.020),
            (1.345, 0.098, 0.072, 0.074, 0.023),
            (y_collar, 0.066, 0.062, 0.064, 0.025),
        ]
    else:
        stations = [
            (0.620, 0.168, 0.108, 0.116, 0.028),
            (0.685, 0.158, 0.102, 0.112, 0.026),
            (0.775, 0.134, 0.094, 0.104, 0.024),
            (0.865, 0.142, 0.104, 0.108, 0.022),
            (0.965, 0.158, 0.126, 0.112, 0.021),
            (1.055, 0.168, 0.142, 0.114, 0.020),
            (1.145, 0.176, 0.122, 0.112, 0.019),
            (1.230, 0.190, 0.102, 0.102, 0.019),
            (1.280, 0.146, 0.082, 0.084, 0.021),
            (1.318, 0.084, 0.062, 0.064, 0.023),
            (y_collar, 0.054, 0.052, 0.054, 0.025),
        ]

    st_arr = np.asarray(stations, dtype=np.float32)
    nr = 22
    y_lin = np.linspace(float(st_arr[0, 0]), float(st_arr[-1, 0]), nr, dtype=np.float32)
    hw_lin = np.interp(y_lin, st_arr[:, 0], st_arr[:, 1]) * coat_bulk
    df_lin = np.interp(y_lin, st_arr[:, 0], st_arr[:, 2]) * coat_bulk
    db_lin = np.interp(y_lin, st_arr[:, 0], st_arr[:, 3]) * coat_bulk
    zc_lin = np.interp(y_lin, st_arr[:, 0], st_arr[:, 4])

    torso_rings = np.zeros((nr, nu, 3), dtype=np.float32)
    for ri in range(nr):
        yv = float(y_lin[ri])
        t_norm = ri / (nr - 1.0)
        box_f = 1.0 + 0.10 * ((sin_t * cos_t) ** 2) * 4.0 * (1.0 - t_norm * 0.6)
        wrinkle = 0.0032 * math.sin(t_norm * math.pi * 7.0) * (1.0 - t_norm) * (0.5 + 0.5 * np.cos(theta * 3.0))
        spine_furrow = -0.005 * np.exp(-(((np.abs(theta) - math.pi) / 0.28) ** 2)) * (1.0 - abs(t_norm - 0.5))

        if not is_male:
            bust_y = math.exp(-(((yv - 1.05) / 0.085) ** 2))
            bust_lobes = 0.011 * bust_y * (
                np.exp(-(((theta - 0.40) / 0.28) ** 2)) + np.exp(-(((theta + 0.40) / 0.28) ** 2))
            )
        else:
            pec_y = math.exp(-(((yv - 1.13) / 0.085) ** 2))
            bust_lobes = 0.006 * pec_y * (
                np.exp(-(((theta - 0.44) / 0.34) ** 2)) + np.exp(-(((theta + 0.44) / 0.34) ** 2))
            )

        rz = np.where(cos_t >= 0.0, df_lin[ri], db_lin[ri]) * box_f + wrinkle + bust_lobes + spine_furrow
        rx = hw_lin[ri] * box_f + wrinkle * 0.6
        px = rx * sin_t
        pz = zc_lin[ri] + rz * cos_t
        if 0.72 <= yv <= 1.16:
            pz = np.maximum(pz, -0.121)
        torso_rings[ri] = np.stack([px, np.full_like(px, yv), pz], axis=-1)

    torso_rings[:, -1, :] = torso_rings[:, 0, :]
    torso_mesh = loft_rings_grid(torso_rings, closed_u=True, cap_start=True, cap_end=True, v_range=(1.0, 0.0))

    belt_rings = torso_rings[0:2].copy()
    belt_rings[0, :, 1] = 0.612
    belt_rings[1, :, 1] = 0.646
    belt_rings[:, :, 0] *= 1.025
    belt_rings[:, :, 2] = 0.028 + (belt_rings[:, :, 2] - 0.028) * 1.03
    belt_mesh = loft_rings_grid(belt_rings, closed_u=True, cap_start=False, cap_end=False)

    pelvis_levels = [
        (0.548, 0.148 if is_male else 0.152, 0.105, 0.045),
        (0.580, 0.164 if is_male else 0.168, 0.114, 0.036),
        (0.625, 0.166 if is_male else 0.166, 0.112, 0.028),
    ]
    p_rings = np.zeros((3, nu, 3), dtype=np.float32)
    for li, (py_l, pw_l, pd_l, pz_c) in enumerate(pelvis_levels):
        p_rings[li, :, 0] = pw_l * sin_t
        p_rings[li, :, 1] = py_l
        p_rings[li, :, 2] = pz_c + pd_l * cos_t
    p_rings[:, -1, :] = p_rings[:, 0, :]
    pelvis_mesh = loft_rings_grid(p_rings, closed_u=True, cap_start=True, cap_end=True)

    hip_x = 0.092 if is_male else 0.086
    knee_x = 0.104 if is_male else 0.094
    ankle_x = 0.098 if is_male else 0.088
    leg_pts_l = [
        (hip_x, 0.588, 0.055),
        (hip_x + 0.006, 0.576, 0.195),
        (knee_x, 0.556, 0.335),
        (knee_x, 0.435, 0.362),
        (ankle_x, 0.285, 0.368),
        (ankle_x, 0.155, 0.365),
    ]
    r_leg = [0.076, 0.068, 0.058, 0.053, 0.047, 0.042] if is_male else [0.074, 0.064, 0.052, 0.047, 0.041, 0.036]
    left_leg = loft_bezier_lock(
        leg_pts_l,
        r_leg,
        aspect=0.92,
        groove=0.05,
        n_steps=18,
        n_sides=12,
        out_hint=(0.0, 1.0, 0.2),
    )
    right_leg = mirror_x_submesh(left_leg)
    trousers_mesh = merge_submeshes([pelvis_mesh, left_leg, right_leg])

    shoe_w = 0.046 if is_male else 0.040
    shoe_stations = [
        (0.088, shoe_w * 0.96, 0.320, 0.486),
        (0.104, shoe_w * 1.02, 0.316, 0.492),
        (0.126, shoe_w * 0.96, 0.318, 0.482),
        (0.148, shoe_w * 0.84, 0.324, 0.422),
        (0.164, shoe_w * 0.78, 0.330, 0.398),
    ]
    n_su = 25
    phi_s = np.linspace(-math.pi, math.pi, n_su, dtype=np.float32)
    sin_s, cos_s = np.sin(phi_s), np.cos(phi_s)
    shoe_rings = np.zeros((len(shoe_stations), n_su, 3), dtype=np.float32)
    for si, (sy, sw, zb, zf) in enumerate(shoe_stations):
        zc_s = 0.5 * (zb + zf)
        zr_s = 0.5 * (zf - zb)
        taper_toe = 1.0 - 0.22 * np.maximum(0.0, cos_s) ** 2
        shoe_rings[si, :, 0] = ankle_x + sw * sin_s * taper_toe
        shoe_rings[si, :, 1] = sy
        shoe_rings[si, :, 2] = zc_s + zr_s * cos_s
    shoe_rings[:, -1, :] = shoe_rings[:, 0, :]
    left_shoe = loft_rings_grid(shoe_rings, closed_u=True, cap_start=True, cap_end=True)
    shoes_mesh = merge_submeshes([left_shoe, mirror_x_submesh(left_shoe)])

    return torso_mesh, trousers_mesh, belt_mesh, shoes_mesh


def build_garment_details_3d(
    cid: str,
    gender: str,
    oidx: int,
) -> dict[str, list[SubMesh]]:
    """
    Sculpts 5 genuinely distinct 3D garment collar, lapel, hood, cape & iconic accessory geometries:
      - `idx 1` (`lanyard`)   : 3D folded spread collar wings + raised button placket + 3D neck lanyard ribbon + tilted ID badge!
      - `idx 2` (`eyemask`)   : Thick 3D draped hoodie hood behind collar + drawstrings + kangaroo pocket + 3D sleep eyemask on collar!
      - `idx 3` (`headphones`): Open-front jacket zipper hems + inner tee bib + 3D over-ear ANC headphones around neck!
      - `idx 4` (`tie`)       : 3D notched suit blazer lapels + crisp white shirt collar + 3D sculpted silk tie + pocket square!
      - `idx 5` (`blanket`)   : Legendary 3D draped survival blanket cape with billowing fold waves + storm collar + clasp + ID badge!
    """
    is_male = gender == "male"
    yc = 1.375 if is_male else 1.345
    nr_x = 0.068 if is_male else 0.056
    chest_z = 0.148 if is_male else 0.152

    parts: dict[str, list[SubMesh]] = {
        "fabric": [],
        "accent": [],
        "white": [],
        "metal": [],
        "dark": [],
        "badge": [],
    }

    def add_badge_card(center: tuple[float, float, float], tilt_xyz: tuple[float, float, float]) -> None:
        card = build_face_box(
            size=(0.074, 0.108, 0.0045),
            face_uvs={0: (0.0, 0.0, 1.0, 1.0), 1: (0.0, 0.0, 1.0, 1.0)},
            default_uv=(0.02, 0.30, 0.05, 0.70),
        )
        parts["badge"].append(transform_submesh(card, translate=center, rot_xyz=tilt_xyz))
        clip = transform_submesh(
            build_rounded_slab(0.018, 0.016, 0.008, radius=0.002),
            translate=(center[0], center[1] + 0.058, center[2] + 0.002),
            rot_xyz=tilt_xyz,
        )
        parts["metal"].append(clip)

    if oidx == 1:
        for side in (-1.0, 1.0):
            c_pts = [
                (0.0, yc + 0.012, -0.042),
                (side * (nr_x + 0.014), yc + 0.010, 0.015),
                (side * (nr_x + 0.006), yc - 0.014, 0.076),
                (side * 0.024, yc - 0.042, 0.102),
            ]
            parts["fabric"].append(
                loft_bezier_lock(
                    c_pts,
                    [0.014, 0.016, 0.017, 0.007],
                    aspect=0.34,
                    groove=0.04,
                    n_steps=10,
                    n_sides=7,
                    out_hint=(side * 0.6, 0.3, 0.7),
                    u_range=(0.45, 0.55),
                    v_range=(0.02, 0.15),
                )
            )
        placket = loft_bezier_lock(
            [(0.0, yc - 0.032, 0.096), (0.0, 1.08, chest_z + 0.004), (0.0, 0.66, 0.140)],
            [0.013, 0.014, 0.013],
            aspect=0.28,
            groove=0.0,
            n_steps=10,
            n_sides=6,
            out_hint=(0.0, 0.0, 1.0),
            u_range=(0.48, 0.52),
            v_range=(0.08, 0.92),
        )
        parts["fabric"].append(placket)
        for by, bz in ((1.22, chest_z - 0.004), (1.10, chest_z + 0.006), (0.96, chest_z + 0.001), (0.82, 0.142)):
            parts["white"].append(build_uv_sphere((0.0, by, bz + 0.004), (0.0055, 0.0055, 0.0028), n_lat=6, n_lon=8))

        lanyard_pts = [
            (-0.012, 1.045, chest_z + 0.016),
            (-nr_x - 0.014, yc - 0.012, 0.042),
            (0.0, yc + 0.004, -0.048),
            (nr_x + 0.014, yc - 0.012, 0.042),
            (-0.012, 1.045, chest_z + 0.016),
        ]
        parts["accent"].append(
            loft_bezier_lock(
                lanyard_pts,
                [0.0075, 0.0085, 0.0085, 0.0085, 0.0075],
                aspect=0.30,
                groove=0.0,
                n_steps=20,
                n_sides=6,
                out_hint=(0.0, 0.4, 0.9),
            )
        )
        add_badge_card(center=(-0.014, 0.972, chest_z + 0.022), tilt_xyz=(-0.09, 0.10, -0.07))

    elif oidx == 2:
        hood_rim_pts = [
            (-0.042, yc - 0.036, 0.102),
            (-(nr_x + 0.056), yc + 0.014, 0.022),
            (-(nr_x + 0.048), yc + 0.032, -0.088),
            (0.0, yc + 0.018, -0.132),
            (nr_x + 0.048, yc + 0.032, -0.088),
            (nr_x + 0.056, yc + 0.014, 0.022),
            (0.042, yc - 0.036, 0.102),
        ]
        parts["fabric"].append(
            loft_bezier_lock(
                hood_rim_pts,
                [0.020, 0.032, 0.038, 0.042, 0.038, 0.032, 0.020],
                aspect=0.76,
                groove=0.14,
                n_steps=22,
                n_sides=10,
                out_hint=(0.0, 0.7, -0.7),
                u_range=(0.15, 0.85),
                v_range=(0.04, 0.22),
            )
        )
        hood_bag = loft_bezier_lock(
            [(0.0, yc + 0.012, -0.108), (0.0, yc - 0.068, -0.138), (0.0, yc - 0.145, -0.118)],
            [0.082, 0.068, 0.026],
            aspect=0.44,
            groove=0.16,
            n_steps=10,
            n_sides=10,
            out_hint=(0.0, 0.0, -1.0),
            u_range=(0.05, 0.30),
            v_range=(0.08, 0.30),
        )
        parts["fabric"].append(hood_bag)

        for side in (-1.0, 1.0):
            sx = side * 0.034
            parts["accent"].append(
                loft_bezier_lock(
                    [(sx, yc - 0.035, 0.104), (sx * 1.12, 1.21, chest_z + 0.014), (sx * 1.04, 1.11, chest_z + 0.018)],
                    [0.0036, 0.0036, 0.0034],
                    aspect=0.95,
                    groove=0.0,
                    n_steps=9,
                    n_sides=6,
                )
            )
            parts["metal"].append(
                loft_bezier_lock(
                    [(sx * 1.04, 1.115, chest_z + 0.018), (sx * 1.02, 1.094, chest_z + 0.018)],
                    [0.0044, 0.0040],
                    aspect=0.95,
                    groove=0.0,
                    n_steps=4,
                    n_sides=6,
                )
            )

        pouch = transform_submesh(
            build_rounded_slab(0.205 if is_male else 0.175, 0.115, 0.026, radius=0.012, n_corner=3),
            translate=(0.0, 0.785, 0.132 if is_male else 0.122),
            rot_xyz=(0.08, 0.0, 0.0),
        )
        parts["fabric"].append(pouch)

        mask_pts = [
            (-0.062, yc - 0.012, 0.058),
            (-0.032, yc - 0.022, 0.098),
            (0.0, yc - 0.016, 0.102),
            (0.032, yc - 0.022, 0.098),
            (0.062, yc - 0.012, 0.058),
        ]
        parts["accent"].append(
            loft_bezier_lock(
                mask_pts,
                [0.014, 0.023, 0.016, 0.023, 0.014],
                aspect=0.40,
                groove=0.08,
                n_steps=15,
                n_sides=8,
                out_hint=(0.0, 0.2, 1.0),
            )
        )
        strap_pts = [
            (-0.060, yc - 0.010, 0.056),
            (-(nr_x + 0.010), yc + 0.002, -0.005),
            (0.0, yc + 0.006, -0.052),
            (nr_x + 0.010, yc + 0.002, -0.005),
            (0.060, yc - 0.010, 0.056),
        ]
        parts["dark"].append(
            loft_bezier_lock(strap_pts, [0.005] * 5, aspect=0.45, groove=0.0, n_steps=14, n_sides=6)
        )

    elif oidx == 3:
        bib = transform_submesh(
            build_rounded_slab(0.096, 0.28, 0.016, radius=0.008, n_corner=3),
            translate=(0.0, yc - 0.16, chest_z - 0.016),
            rot_xyz=(-0.12, 0.0, 0.0),
        )
        parts["dark"].append(bib)
        for side in (-1.0, 1.0):
            hem_pts = [
                (side * (nr_x + 0.010), yc + 0.014, 0.025),
                (side * 0.044, yc - 0.085, chest_z - 0.002),
                (side * 0.038, 0.94, chest_z + 0.006),
                (side * 0.034, 0.65, 0.136),
            ]
            parts["fabric"].append(
                loft_bezier_lock(
                    hem_pts,
                    [0.016, 0.018, 0.017, 0.014],
                    aspect=0.42,
                    groove=0.04,
                    n_steps=12,
                    n_sides=7,
                    out_hint=(0.0, 0.1, 1.0),
                    u_range=(0.44, 0.56),
                    v_range=(0.05, 0.95),
                )
            )

        band_pts = [
            (-0.082, yc - 0.045, 0.074),
            (-(nr_x + 0.034), yc - 0.018, 0.008),
            (0.0, yc - 0.006, -0.068),
            (nr_x + 0.034, yc - 0.018, 0.008),
            (0.082, yc - 0.045, 0.074),
        ]
        parts["metal"].append(
            loft_bezier_lock(
                band_pts,
                [0.007, 0.011, 0.012, 0.011, 0.007],
                aspect=0.52,
                groove=0.0,
                n_steps=18,
                n_sides=8,
                out_hint=(0.0, 0.5, -0.85),
            )
        )
        for side in (-1.0, 1.0):
            cx_hp, cy_hp, cz_hp = side * 0.074, yc - 0.068, 0.098
            rot_hp = (0.38, side * 0.42, -side * 0.28)
            outer_shell = transform_submesh(
                build_uv_sphere((0.0, 0.0, 0.0), (0.032, 0.042, 0.022), n_lat=12, n_lon=16),
                translate=(cx_hp, cy_hp, cz_hp),
                rot_xyz=rot_hp,
            )
            parts["accent"].append(outer_shell)
            pad_ring_pts = [
                (0.028 * math.cos(a), 0.038 * math.sin(a), -0.012)
                for a in np.linspace(0.0, 2.0 * math.pi, 15)
            ]
            pad_torus = transform_submesh(
                loft_bezier_lock(pad_ring_pts, [0.0085] * 15, aspect=0.90, groove=0.0, cap_ends=False, n_steps=18, n_sides=7),
                translate=(cx_hp, cy_hp, cz_hp),
                rot_xyz=rot_hp,
            )
            parts["dark"].append(pad_torus)

    elif oidx == 4:
        shirt_bib = transform_submesh(
            build_rounded_slab(0.104, 0.25, 0.018, radius=0.008, n_corner=3),
            translate=(0.0, yc - 0.125, chest_z - 0.026),
            rot_xyz=(-0.18, 0.0, 0.0),
        )
        parts["white"].append(shirt_bib)

        collar_bucket = "dark" if cid == "m3" else "white"
        for side in (-1.0, 1.0):
            sc_pts = [
                (0.0, yc + 0.012, -0.038),
                (side * (nr_x + 0.004), yc + 0.008, 0.020),
                (side * 0.022, yc - 0.028, 0.094),
            ]
            parts[collar_bucket].append(
                loft_bezier_lock(sc_pts, [0.011, 0.013, 0.006], aspect=0.35, groove=0.0, n_steps=8, n_sides=6)
            )

        for side in (-1.0, 1.0):
            upper_lapel = [
                (0.0, yc + 0.014, -0.048),
                (side * (nr_x + 0.016), yc + 0.008, 0.018),
                (side * (nr_x + 0.028), yc - 0.048, 0.088),
            ]
            lower_lapel = [
                (side * (nr_x + 0.036), yc - 0.056, 0.092),
                (side * 0.058, yc - 0.145, chest_z + 0.004),
                (side * 0.012, yc - 0.255, chest_z + 0.010),
            ]
            parts["fabric"].append(
                loft_bezier_lock(
                    upper_lapel,
                    [0.014, 0.018, 0.019],
                    aspect=0.30,
                    groove=0.02,
                    n_steps=8,
                    n_sides=6,
                    out_hint=(side * 0.4, 0.2, 0.9),
                    u_range=(0.42, 0.58),
                    v_range=(0.04, 0.25),
                )
            )
            parts["fabric"].append(
                loft_bezier_lock(
                    lower_lapel,
                    [0.024, 0.022, 0.010],
                    aspect=0.28,
                    groove=0.02,
                    n_steps=9,
                    n_sides=6,
                    out_hint=(side * 0.2, 0.1, 0.98),
                    u_range=(0.42, 0.58),
                    v_range=(0.25, 0.55),
                )
            )

        knot = build_rounded_slab(0.026, 0.024, 0.018, radius=0.005, center=(0.0, yc - 0.034, 0.098), n_corner=3)
        parts["accent"].append(knot)
        tie_blade = loft_bezier_lock(
            [
                (0.0, yc - 0.045, 0.100),
                (0.0, yc - 0.145, chest_z + 0.006),
                (0.0, yc - 0.245, chest_z + 0.012),
                (0.0, yc - 0.280, chest_z + 0.008),
            ],
            [0.013, 0.021, 0.024, 0.003],
            aspect=0.24,
            groove=0.04,
            n_steps=11,
            n_sides=6,
            out_hint=(0.0, 0.0, 1.0),
        )
        parts["accent"].append(tie_blade)

        ps_x = 0.068 if is_male else 0.058
        pocket_sq = transform_submesh(
            build_rounded_slab(0.036, 0.024, 0.008, radius=0.003, n_corner=3),
            translate=(ps_x, yc - 0.155, chest_z - 0.004),
            rot_xyz=(0.08, -0.22, -0.18),
        )
        parts["accent"].append(pocket_sq)

    else:  # oidx == 5
        nu_c = 37
        ang_c = np.linspace(0.32, 2.0 * math.pi - 0.32, nu_c, dtype=np.float32)
        sin_c = np.sin(ang_c)
        cos_c = np.cos(ang_c)

        nr_c = 14
        t_cape = np.linspace(0.0, 1.0, nr_c, dtype=np.float32)
        cape_rings = np.zeros((nr_c, nu_c, 3), dtype=np.float32)
        sh_w = 0.258 if is_male else 0.224
        for ri, tc in enumerate(t_cape):
            hem_wave = 0.024 * np.cos(ang_c * 5.0) * ((1.0 - tc) ** 1.4)
            yv = (0.89 + tc * (yc + 0.026 - 0.89)) + hem_wave

            shoulder_bell = math.sin(min(1.0, tc * 1.18) * math.pi * 0.78)
            fold_ripple = 0.014 * np.cos(ang_c * 7.0) * (1.0 - tc * 0.75)
            rx = (nr_x + 0.024) * (tc ** 1.6) + (sh_w + 0.048) * (1.0 - tc ** 1.6) * (0.78 + 0.26 * shoulder_bell) + fold_ripple
            rz_f = (0.082 * (tc ** 1.5) + (chest_z + 0.030) * (1.0 - tc ** 1.5)) + fold_ripple * 0.7
            rz_b = (0.078 * (tc ** 1.5) + 0.142 * (1.0 - tc ** 1.5)) + fold_ripple * 0.7
            rz = np.where(cos_c >= 0.0, rz_f, rz_b)

            px = rx * sin_c
            pz = 0.022 + rz * cos_c
            pz = np.where((yv >= 0.73) & (yv <= 1.16), np.maximum(pz, -0.120), pz)
            cape_rings[ri] = np.stack([px, yv, pz], axis=-1)

        cape_mesh = loft_rings_grid(
            cape_rings,
            closed_u=False,
            u_range=(0.05, 0.95),
            v_range=(0.95, 0.05),
            flip_winding=False,
        )
        inner_rings = cape_rings.copy()
        inner_rings[:, :, 0] *= 0.968
        inner_rings[:, :, 2] = 0.022 + (inner_rings[:, :, 2] - 0.022) * 0.965
        inner_mesh = loft_rings_grid(
            inner_rings,
            closed_u=False,
            u_range=(0.05, 0.95),
            v_range=(0.95, 0.05),
            flip_winding=True,
        )
        parts["fabric"].extend([cape_mesh, inner_mesh])

        left_edge_pts = [tuple(float(v) for v in cape_rings[ri, 0]) for ri in range(0, nr_c, 2)]
        top_collar_pts = [tuple(float(v) for v in cape_rings[-1, j]) for j in range(0, nu_c, 3)]
        right_edge_pts = [tuple(float(v) for v in cape_rings[ri, -1]) for ri in range(nr_c - 1, -1, -2)]
        trim_path = left_edge_pts + top_collar_pts[1:-1] + right_edge_pts
        parts["accent"].append(
            loft_bezier_lock(trim_path, [0.0085] * len(trim_path), aspect=0.85, groove=0.0, n_steps=32, n_sides=7)
        )

        for sx in (-0.044, 0.044):
            parts["metal"].append(
                build_rounded_slab(0.024, 0.024, 0.012, radius=0.006, center=(sx, yc - 0.082, chest_z + 0.018), n_corner=3)
            )
        chain = loft_bezier_lock(
            [(-0.042, yc - 0.082, chest_z + 0.022), (0.0, yc - 0.104, chest_z + 0.028), (0.042, yc - 0.082, chest_z + 0.022)],
            [0.0045, 0.0052, 0.0045],
            aspect=0.90,
            groove=0.15,
            n_steps=11,
            n_sides=6,
        )
        parts["metal"].append(chain)
        add_badge_card(center=(0.058, 0.965, chest_z + 0.026), tilt_xyz=(-0.08, -0.18, 0.08))

    return parts


def build_outfit_glb(cid: str, oidx: int) -> int:
    """
    Builds and saves `client/public/models/outfits/{cid}_{oidx}.glb` with required rig nodes:
      - `HeadMount` at `[0.0, 1.385 (M) / 1.355 (F), 0.025]`
      - `LeftArm`   at `[+0.215 (M) / +0.188 (F), 1.275 (M) / 1.255 (F), 0.015]`
      - `RightArm`  at `[-0.215 (M) / -0.188 (F), 1.275 (M) / 1.255 (F), 0.015]`
    """
    p = CHAR_PERSONAS[cid]
    gender = p["gender"]
    is_male = gender == "male"
    top_hex, acc_hex, pants_hex = OUTFIT_COLORS[oidx][cid]

    torso_mesh, trousers_mesh, belt_mesh, shoes_mesh = sculpt_seated_torso_and_legs(gender, oidx)
    details = build_garment_details_3d(cid, gender, oidx)
    left_arm_parts, right_arm_parts = build_articulated_arms(gender, oidx)

    builder = GlbSceneBuilder()

    fab_alb_png = paint_garment_albedo_512(cid, oidx, top_hex, acc_hex)
    fab_nrm_png, fab_mr_png = get_fabric_normal_and_mr(oidx)
    pants_alb_png, pants_nrm_png = get_pants_pbr_maps(pants_hex, cid, oidx)

    t_fab_alb = builder.add_png_texture(fab_alb_png)
    t_fab_nrm = builder.add_png_texture(fab_nrm_png)
    t_fab_mr = builder.add_png_texture(fab_mr_png)
    t_pants_alb = builder.add_png_texture(pants_alb_png)
    t_pants_nrm = builder.add_png_texture(pants_nrm_png)

    mat_fab = builder.add_material(
        "FabricTop",
        base_tex=t_fab_alb,
        normal_tex=t_fab_nrm,
        normal_scale=0.95,
        mr_tex=t_fab_mr,
        ao_tex=t_fab_mr,
        ao_strength=0.65,
        double_sided=(oidx == 5),
    )
    mat_pants = builder.add_material(
        "Pants",
        base_tex=t_pants_alb,
        normal_tex=t_pants_nrm,
        normal_scale=0.75,
        roughness=0.74,
        metallic=0.03,
    )
    acc_rough, acc_metal = {
        1: (0.42, 0.16),
        2: (0.64, 0.05),
        3: (0.24, 0.72),
        4: (0.34, 0.14),
        5: (0.36, 0.38),
    }[oidx]
    mat_acc = builder.add_material(
        "Accessory",
        base_color=hex_rgba_f(acc_hex),
        normal_tex=t_fab_nrm,
        normal_scale=0.35,
        roughness=acc_rough,
        metallic=acc_metal,
    )
    mat_skin = builder.add_material(
        "HandsSkin",
        base_color=hex_rgba_f(p["skin"]),
        roughness=0.50,
        metallic=0.02,
    )
    mat_leather = builder.add_material(
        "LeatherDark",
        base_color=(0.11, 0.12, 0.15, 1.0),
        roughness=0.40,
        metallic=0.14,
    )
    mat_metal = builder.add_material(
        "MetalTrim",
        base_color=(0.84, 0.86, 0.90, 1.0),
        roughness=0.22,
        metallic=0.88,
    )
    mat_white = builder.add_material(
        "CrispShirtWhite",
        base_color=(0.95, 0.96, 0.98, 1.0),
        normal_tex=t_fab_nrm,
        normal_scale=0.30,
        roughness=0.62,
        metallic=0.02,
    )

    body_prims: list[tuple[SubMesh, int]] = [
        (merge_submeshes([torso_mesh, *details["fabric"]]), mat_fab),
        (trousers_mesh, mat_pants),
        (merge_submeshes([belt_mesh, shoes_mesh, *details["dark"]]), mat_leather),
    ]
    if details["accent"]:
        body_prims.append((merge_submeshes(details["accent"]), mat_acc))
    if details["white"]:
        body_prims.append((merge_submeshes(details["white"]), mat_white))
    if details["metal"]:
        body_prims.append((merge_submeshes(details["metal"]), mat_metal))
    if details["badge"]:
        t_badge = builder.add_png_texture(paint_id_badge_png(cid, oidx, acc_hex))
        mat_badge = builder.add_material("IDBadge", base_tex=t_badge, roughness=0.22, metallic=0.12)
        body_prims.append((merge_submeshes(details["badge"]), mat_badge))

    m_body = builder.add_mesh("SeatedBodyMesh", body_prims)

    def pack_arm_prims(arm_dict: dict[str, SubMesh]) -> list[tuple[SubMesh, int]]:
        out_p: list[tuple[SubMesh, int]] = []
        if "fabric" in arm_dict:
            out_p.append((arm_dict["fabric"], mat_fab))
        if "skin" in arm_dict:
            out_p.append((arm_dict["skin"], mat_skin))
        if "white" in arm_dict:
            out_p.append((arm_dict["white"], mat_white))
        if "metal" in arm_dict:
            out_p.append((arm_dict["metal"], mat_metal))
        if "dark" in arm_dict:
            out_p.append((arm_dict["dark"], mat_leather))
        return out_p

    m_left_arm = builder.add_mesh("LeftArmMesh", pack_arm_prims(left_arm_parts))
    m_right_arm = builder.add_mesh("RightArmMesh", pack_arm_prims(right_arm_parts))

    sh_x = 0.215 if is_male else 0.188
    sh_y = 1.275 if is_male else 1.255
    hm_y = 1.385 if is_male else 1.355

    n_body = builder.add_node("TorsoRig", mesh_idx=m_body, is_root=False)
    n_head_mount = builder.add_node("HeadMount", translation=(0.0, hm_y, 0.025), is_root=False)
    n_left_arm = builder.add_node("LeftArm", mesh_idx=m_left_arm, translation=(sh_x, sh_y, 0.015), is_root=False)
    n_right_arm = builder.add_node("RightArm", mesh_idx=m_right_arm, translation=(-sh_x, sh_y, 0.015), is_root=False)

    builder.add_node(
        f"OutfitRoot_{cid}_{oidx}",
        children=[n_body, n_head_mount, n_left_arm, n_right_arm],
        is_root=True,
    )
    return builder.save(MODELS_DIR / "outfits" / f"{cid}_{oidx}.glb")


# ===========================================================================
# 8. Section 3 — Upgraded Overtime Props (`laptop.glb` & `phone.glb`)
# ===========================================================================

def paint_laptop_p0_screen_png() -> bytes:
    """Paints an 816x512 aspect-accurate P0 KERNEL PANIC incident screen and downsamples to 512x512."""
    CW, CH = 816, 512
    yy = np.linspace(0, 1, CH, dtype=np.float32)[:, None]
    xx = np.linspace(0, 1, CW, dtype=np.float32)[None, :]
    rad = np.sqrt((xx - 0.5) ** 2 + (yy - 0.5) ** 2)
    glow = np.clip(1.0 - rad * 1.15, 0.0, 1.0)
    scan = (np.arange(CH)[:, None] % 4 == 0).astype(np.float32) * 5.0

    r = 16 + glow * 26 - scan * 0.5
    g = 6 + glow * 4
    b = 10 + glow * 7
    img = Image.fromarray(
        np.stack([np.clip(r, 0, 255), np.clip(g, 0, 255), np.clip(b, 0, 255)], axis=-1).astype(np.uint8),
        mode="RGB",
    )
    draw = ImageDraw.Draw(img, "RGBA")

    draw.rectangle([0, 0, CW - 1, CH - 1], outline=(10, 8, 12, 255), width=10)
    draw.rectangle([10, 10, CW - 11, CH - 11], outline=(239, 68, 68, 215), width=3)
    draw.rectangle([14, 14, CW - 15, 86], fill=(198, 24, 28, 255))
    for sx in range(-60, CW + 60, 28):
        draw.polygon([(sx, 14), (sx + 12, 14), (sx - 6, 24), (sx - 18, 24)], fill=(255, 190, 60, 95))

    f_title = get_font("mono_bold", 33)
    f_sub = get_font("mono_bold", 21)
    f_foot = get_font("mono_bold", 19)
    f_code = get_font("mono_bold", 16)
    f_small = get_font("mono_bold", 14)

    draw.text((28, 30), "KERNEL PANIC: P0_PROD_DB_DROP", fill=(255, 248, 248, 255), font=f_title)
    draw.rounded_rectangle([CW - 156, 30, CW - 26, 70], radius=8, fill=(69, 10, 10, 245), outline=(254, 202, 202, 255), width=2)
    draw.text((CW - 144, 39), "SEV-0 LIVE", fill=(255, 95, 95, 255), font=f_code)

    draw.rectangle([14, 88, CW - 15, 128], fill=(58, 10, 16, 255))
    draw.line([(14, 128), (CW - 15, 128)], fill=(239, 68, 68, 190), width=2)
    draw.text((28, 97), "KERNEL PANIC: P0_PROD_DB_DROP // 02:47 AM // ON-CALL: YOU", fill=(255, 214, 102, 255), font=f_sub)

    lx0, ly0, lx1, ly1 = 22, 142, 430, 434
    draw.rounded_rectangle([lx0, ly0, lx1, ly1], radius=8, fill=(14, 6, 10, 235), outline=(185, 28, 28, 210), width=2)
    draw.rectangle([lx0 + 2, ly0 + 2, lx1 - 2, ly0 + 30], fill=(76, 13, 20, 255))
    draw.ellipse([lx0 + 14, ly0 + 10, lx0 + 26, ly0 + 22], fill=(239, 68, 68, 255))
    draw.ellipse([lx0 + 32, ly0 + 10, lx0 + 44, ly0 + 22], fill=(245, 158, 11, 255))
    draw.ellipse([lx0 + 50, ly0 + 10, lx0 + 62, ly0 + 22], fill=(100, 116, 139, 255))
    draw.text((lx0 + 76, ly0 + 8), "root@prod-db-01:~ [DEAD]", fill=(254, 202, 202, 255), font=f_small)

    logs = [
        ("> DROP TABLE users CASCADE;", (255, 110, 110, 255)),
        ("FATAL: 14,820,911 rows deleted!", (255, 72, 72, 255)),
        ("ERR_RAFT_LOST: shards 00..07 DOWN", (252, 165, 165, 255)),
        ("BACKUP SNAPSHOT: CORRUPTED (0B)", (253, 186, 116, 255)),
        ("HTTP 500 RATE: 99.98% (98.4k/s)", (255, 90, 90, 255)),
        ("git blame -> commit 8f91a (YOU)", (255, 230, 130, 255)),
        ("PAGERDUTY -> CTO, VP_ENG, LEGAL", (248, 113, 113, 255)),
        ("root@prod:~# rollback --force", (226, 232, 240, 255)),
        ("ERROR: WAL LOG TRUNCATED [PANIC]", (255, 64, 64, 255)),
    ]
    ty = ly0 + 40
    for line_txt, col in logs:
        draw.text((lx0 + 14, ty), line_txt, fill=col, font=f_code)
        ty += 27

    gx0, gy0, gx1, gy1 = 446, 142, CW - 22, 434
    draw.rounded_rectangle([gx0, gy0, gx1, gy1], radius=8, fill=(18, 6, 10, 240), outline=(220, 38, 38, 225), width=2)
    draw.rectangle([gx0 + 2, gy0 + 2, gx1 - 2, gy0 + 32], fill=(88, 14, 22, 255))
    draw.text((gx0 + 12, gy0 + 8), "CPU / DB LOAD", fill=(254, 226, 226, 255), font=f_code)
    draw.text((gx1 - 118, gy0 + 8), "100% CRIT!", fill=(255, 82, 82, 255), font=f_code)

    px0, py0, px1, py1 = gx0 + 18, gy0 + 48, gx1 - 18, gy1 - 56
    draw.rectangle([px0, py0, px1, py1], fill=(10, 4, 7, 255), outline=(127, 29, 29, 200), width=1)
    for gi in range(1, 5):
        gy = py0 + int((py1 - py0) * gi / 5)
        draw.line([(px0, gy), (px1, gy)], fill=(90, 22, 28, 130), width=1)
    for gi in range(1, 6):
        gx = px0 + int((px1 - px0) * gi / 6)
        draw.line([(gx, py0), (gx, py1)], fill=(90, 22, 28, 130), width=1)

    samples = [0.14, 0.16, 0.15, 0.18, 0.16, 0.19, 0.17, 0.22, 0.38, 0.96, 1.00, 0.98, 1.00, 0.99, 1.00, 1.00, 0.99, 1.00]
    pts = [
        (px0 + int((px1 - px0) * i / (len(samples) - 1)), py1 - int((py1 - py0 - 10) * val) - 4)
        for i, val in enumerate(samples)
    ]
    draw.polygon([(px0, py1), *pts, (px1, py1)], fill=(220, 38, 38, 135))
    draw.line(pts, fill=(239, 68, 68, 180), width=8)
    draw.line(pts, fill=(255, 195, 195, 255), width=3)
    spk_x, spk_y = pts[10]
    draw.ellipse([spk_x - 10, spk_y - 10, spk_x + 10, spk_y + 10], fill=(255, 60, 60, 160))
    draw.ellipse([spk_x - 5, spk_y - 5, spk_x + 5, spk_y + 5], fill=(255, 255, 255, 255))

    draw.rounded_rectangle([px0, py1 + 10, px0 + 148, gy1 - 10], radius=6, fill=(127, 29, 29, 230))
    draw.text((px0 + 10, py1 + 17), "IOPS: 0 (DEAD)", fill=(255, 228, 230, 255), font=f_small)
    draw.rounded_rectangle([px1 - 154, py1 + 10, px1, gy1 - 10], radius=6, fill=(153, 27, 27, 230))
    draw.text((px1 - 144, py1 + 17), "-$42,000 / MIN", fill=(254, 240, 138, 255), font=f_small)

    draw.rounded_rectangle([22, 446, CW - 22, CH - 18], radius=7, fill=(165, 20, 26, 255), outline=(255, 160, 160, 255), width=2)
    draw.text((36, 458), "[!] INCIDENT #4049 // AUTO-RESTART FAILED // DO NOT CLOSE LID!", fill=(255, 245, 245, 255), font=f_foot)

    return encode_png(img.resize((512, 512), Image.Resampling.LANCZOS), compress_level=6)


def paint_laptop_keyboard_and_deck_pngs() -> tuple[bytes, bytes, bytes]:
    """Generates 512x512 backlit chiclet keyboard PNG, brushed space-gray CNC aluminum PNG, and brushed metal normal map."""
    CW, CH = 1024, 434
    img = Image.new("RGB", (CW, CH), (20, 23, 30))
    draw = ImageDraw.Draw(img, "RGBA")
    draw.rounded_rectangle([8, 8, CW - 9, CH - 9], radius=18, fill=(13, 15, 21, 255), outline=(48, 54, 68, 255), width=4)

    f_key = get_font("sans_bold", 18)
    f_fn = get_font("sans_bold", 14)
    rows: list[tuple[int, list[tuple[str, float, tuple[int, int, int] | None]]]] = [
        (46, [("ESC", 1.15, (205, 36, 42)), ("F1", 1, None), ("F2", 1, None), ("F3", 1, None), ("F4", 1, None),
              ("F5", 1, None), ("F6", 1, None), ("F7", 1, None), ("F8", 1, None), ("F9", 1, None),
              ("F10", 1, None), ("F11", 1, None), ("F12", 1, None), ("PWR", 1.05, (38, 44, 58))]),
        (64, [("`", 1, None), ("1", 1, None), ("2", 1, None), ("3", 1, None), ("4", 1, None),
              ("5", 1, None), ("6", 1, None), ("7", 1, None), ("8", 1, None), ("9", 1, None),
              ("0", 1, None), ("-", 1, None), ("=", 1, None), ("DEL", 1.55, None)]),
        (64, [("TAB", 1.5, None), ("Q", 1, None), ("W", 1, None), ("E", 1, None), ("R", 1, None),
              ("T", 1, None), ("Y", 1, None), ("U", 1, None), ("I", 1, None), ("O", 1, None),
              ("P", 1, None), ("[", 1, None), ("]", 1, None), ("\\", 1.05, None)]),
        (64, [("CAPS", 1.8, None), ("A", 1, None), ("S", 1, None), ("D", 1, None), ("F", 1, None),
              ("G", 1, None), ("H", 1, None), ("J", 1, None), ("K", 1, None), ("L", 1, None),
              (";", 1, None), ("'", 1, None), ("RETURN", 1.85, (42, 52, 74))]),
        (64, [("SHIFT", 2.3, None), ("Z", 1, (48, 36, 56)), ("X", 1, None), ("C", 1, (34, 54, 68)), ("V", 1, (34, 54, 68)),
              ("B", 1, None), ("N", 1, None), ("M", 1, None), (",", 1, None), (".", 1, None),
              ("/", 1, None), ("SHIFT", 2.35, None)]),
        (68, [("FN", 1.0, None), ("CTRL", 1.2, (48, 36, 56)), ("OPT", 1.15, None), ("CMD", 1.35, None),
              ("", 5.4, None), ("CMD", 1.35, None), ("OPT", 1.1, None), ("<", 0.95, None), ("^/v", 0.95, None), (">", 0.95, None)]),
    ]
    pad_x = 22
    usable_w = CW - pad_x * 2
    cur_y = 20
    gap = 7
    for row_idx, (row_h, keys) in enumerate(rows):
        total_units = sum(u for _, u, _ in keys)
        cur_x = float(pad_x)
        for label, units, custom_col in keys:
            kw = usable_w * units / total_units
            x0, y0 = int(round(cur_x + gap * 0.5)), int(round(cur_y))
            x1, y1 = int(round(cur_x + kw - gap * 0.5)), int(round(cur_y + row_h - gap))
            halo_col = (255, 80, 80, 125) if label == "ESC" else (120, 200, 255, 70)
            draw.rounded_rectangle([x0 - 2, y0 - 2, x1 + 2, y1 + 2], radius=9, outline=halo_col, width=2)
            base_col = custom_col if custom_col is not None else (29, 34, 44)
            top_edge = mix_rgb(base_col, (255, 255, 255), 0.16)
            draw.rounded_rectangle([x0, y0, x1, y1], radius=8, fill=(*base_col, 255), outline=(*top_edge, 220), width=2)
            if label == "PWR":
                cx_p, cy_p = (x0 + x1) // 2, (y0 + y1) // 2
                draw.ellipse([cx_p - 11, cy_p - 11, cx_p + 11, cy_p + 11], outline=(148, 163, 184, 210), width=2)
            elif label:
                font = f_fn if (row_idx == 0 or len(label) > 1) else f_key
                txt_col = (255, 245, 245, 255) if label == "ESC" else (226, 236, 248, 240)
                draw.text((x0 + 9, y0 + (8 if row_idx == 0 else 13)), label, fill=txt_col, font=font)
            if label in ("F", "J"):
                mx = (x0 + x1) // 2
                draw.line([(mx - 7, y1 - 8), (mx + 7, y1 - 8)], fill=(180, 205, 235, 215), width=2)
            cur_x += kw
        cur_y += row_h
    kbd_png = encode_png(img.resize((512, 512), Image.Resampling.LANCZOS), compress_level=6)

    AW, AH = 748, 512
    yy = np.linspace(0, 1, AH, dtype=np.float32)[:, None]
    xx = np.linspace(0, 1, AW, dtype=np.float32)[None, :]
    brush = np.sin(yy * 780.0) * 3.5 + np.cos(yy * 310.0) * 2.5
    sheen = np.cos((xx - 0.48) * 2.4) * 14.0 + (1.0 - np.abs(yy - 0.35)) * 8.0
    alu_img = Image.fromarray(
        np.stack(
            [
                np.clip(146 + sheen + brush, 0, 255),
                np.clip(153 + sheen + brush, 0, 255),
                np.clip(166 + sheen + brush, 0, 255),
            ],
            axis=-1,
        ).astype(np.uint8),
        mode="RGB",
    )
    adraw = ImageDraw.Draw(alu_img, "RGBA")
    for side_x0 in (24, AW - 54):
        for py in range(88, 336, 8):
            for px in range(side_x0, side_x0 + 28, 6):
                adraw.ellipse([px, py, px + 3, py + 3], fill=(42, 47, 58, 185))
    kx0, ky0, kx1, ky1 = int(AW * 0.064), int(AH * 0.148), int(AW * 0.936), int(AH * 0.695)
    adraw.rounded_rectangle([kx0, ky0, kx1, ky1], radius=12, fill=(32, 36, 46, 220), outline=(215, 222, 232, 180), width=2)
    tx0, ty0, tx1, ty1 = int(AW * 0.325), int(AH * 0.725), int(AW * 0.675), int(AH * 0.955)
    adraw.rounded_rectangle([tx0 - 3, ty0 - 3, tx1 + 3, ty1 + 3], radius=13, fill=(214, 220, 232, 230))
    adraw.rounded_rectangle([tx0, ty0, tx1, ty1], radius=11, fill=(130, 138, 152, 255), outline=(82, 90, 104, 240), width=2)
    alu_png = encode_png(alu_img.resize((512, 512), Image.Resampling.LANCZOS), compress_level=6)

    yy_n, xx_n = np.mgrid[0:256, 0:256].astype(np.float32)
    alu_norm = height_to_normal_png(np.sin(yy_n * 2.8) * 0.18 + np.cos(xx_n * 0.2) * 0.05, strength=1.5)
    return kbd_png, alu_png, alu_norm


def build_laptop_glb() -> int:
    """Builds `client/public/models/props/laptop.glb` with CNC aluminum shell, hinge, chiclet keyboard & glowing P0 screen."""
    builder = GlbSceneBuilder()
    scr_png = paint_laptop_p0_screen_png()
    kbd_png, alu_png, alu_nrm = paint_laptop_keyboard_and_deck_pngs()

    t_scr = builder.add_png_texture(scr_png)
    t_kbd = builder.add_png_texture(kbd_png)
    t_alu = builder.add_png_texture(alu_png)
    t_nrm = builder.add_png_texture(alu_nrm)

    mat_alu = builder.add_material("Aluminum", base_tex=t_alu, normal_tex=t_nrm, normal_scale=0.6, roughness=0.25, metallic=0.86)
    mat_kbd = builder.add_material("Keyboard", base_tex=t_kbd, roughness=0.44, metallic=0.14)
    mat_scr = builder.add_material(
        "P0Screen",
        base_tex=t_scr,
        emissive_tex=t_scr,
        emissive_factor=(0.96, 0.96, 0.96),
        roughness=0.14,
        metallic=0.04,
    )
    mat_dark = builder.add_material("HingeRubber", base_color=(0.08, 0.09, 0.12, 1.0), roughness=0.65, metallic=0.20)

    base_box = build_face_box(
        size=(0.340, 0.013, 0.236),
        center=(0.0, 0.0075, 0.0),
        face_uvs={2: (0.0, 0.0, 1.0, 1.0)},
        default_uv=(0.12, 0.02, 0.88, 0.12),
    )
    keys_box = build_face_box(
        size=(0.296, 0.0025, 0.128),
        center=(0.0, 0.0145, -0.020),
        face_uvs={2: (0.0, 0.0, 1.0, 1.0)},
        default_uv=(0.01, 0.01, 0.03, 0.03),
    )
    hinge = loft_bezier_lock(
        [(-0.125, 0.013, -0.114), (0.125, 0.013, -0.114)],
        [0.0065, 0.0065],
        aspect=1.0,
        groove=0.0,
        n_steps=6,
        n_sides=10,
    )
    feet = merge_submeshes(
        [
            build_uv_sphere((fx, 0.001, fz), (0.012, 0.0025, 0.012), n_lat=6, n_lon=8)
            for fx in (-0.135, 0.135)
            for fz in (-0.088, 0.088)
        ]
    )

    tilt_rad = -0.27
    lid_center = (0.0, 0.124, -0.144)
    lid_box = transform_submesh(
        build_face_box(
            size=(0.340, 0.224, 0.0075),
            face_uvs={0: (0.10, 0.02, 0.90, 0.12), 1: (0.10, 0.02, 0.90, 0.12)},
            default_uv=(0.12, 0.02, 0.88, 0.10),
        ),
        translate=lid_center,
        rot_xyz=(tilt_rad, 0.0, 0.0),
    )
    scr_box = transform_submesh(
        build_face_box(
            size=(0.324, 0.206, 0.0020),
            face_uvs={0: (0.0, 0.0, 1.0, 1.0)},
            default_uv=(0.004, 0.004, 0.012, 0.012),
        ),
        translate=(0.0, 0.125, -0.140),
        rot_xyz=(tilt_rad, 0.0, 0.0),
    )

    m_base = builder.add_mesh("Base", [(base_box, mat_alu), (merge_submeshes([hinge, feet]), mat_dark)])
    m_keys = builder.add_mesh("Keys", [(keys_box, mat_kbd)])
    m_lid = builder.add_mesh("Lid", [(lid_box, mat_alu)])
    m_scr = builder.add_mesh("Screen", [(scr_box, mat_scr)])

    children = [
        builder.add_node("LaptopBase", mesh_idx=m_base, is_root=False),
        builder.add_node("LaptopKeys", mesh_idx=m_keys, is_root=False),
        builder.add_node("LaptopLid", mesh_idx=m_lid, is_root=False),
        builder.add_node("LaptopScreen", mesh_idx=m_scr, is_root=False),
    ]
    builder.add_node("OvertimeLaptop", children=children, is_root=True)
    return builder.save(MODELS_DIR / "props" / "laptop.glb")


def _draw_work_app_glyph(draw: ImageDraw.ImageDraw, app_name: str, x0: int, y0: int, size: int) -> None:
    cx, cy = x0 + size // 2, y0 + size // 2
    r = 24
    if app_name == "Slack":
        draw.rounded_rectangle([x0, y0, x0 + size, y0 + size], radius=r, fill=(74, 21, 75, 255))
        draw.rounded_rectangle([cx - 28, cy - 12, cx - 4, cy - 2], radius=5, fill=(54, 197, 240, 255))
        draw.ellipse([cx - 14, cy - 28, cx - 3, cy - 17], fill=(54, 197, 240, 255))
        draw.rounded_rectangle([cx + 3, cy - 28, cx + 13, cy - 4], radius=5, fill=(46, 182, 125, 255))
        draw.ellipse([cx + 17, cy - 14, cx + 28, cy - 3], fill=(46, 182, 125, 255))
        draw.rounded_rectangle([cx + 4, cy + 3, cx + 28, cy + 13], radius=5, fill=(236, 178, 46, 255))
        draw.ellipse([cx + 3, cy + 17, cx + 14, cy + 28], fill=(236, 178, 46, 255))
        draw.rounded_rectangle([cx - 13, cy + 4, cx - 3, cy + 28], radius=5, fill=(224, 30, 90, 255))
        draw.ellipse([cx - 28, cy + 3, cx - 17, cy + 14], fill=(224, 30, 90, 255))
    elif app_name == "Teams":
        draw.rounded_rectangle([x0, y0, x0 + size, y0 + size], radius=r, fill=(70, 78, 184, 255))
        draw.ellipse([cx + 8, cy - 22, cx + 26, cy - 4], fill=(123, 131, 235, 255))
        draw.rounded_rectangle([cx + 3, cy - 1, cx + 31, cy + 25], radius=8, fill=(100, 109, 220, 255))
        draw.rounded_rectangle([cx - 32, cy - 22, cx + 12, cy + 22], radius=9, fill=(98, 108, 232, 255), outline=(210, 216, 255, 190), width=2)
        draw.text((cx - 21, cy - 19), "T", fill=(255, 255, 255, 255), font=get_font("sans_bold", 34))
    elif app_name == "GChat":
        draw.rounded_rectangle([x0, y0, x0 + size, y0 + size], radius=r, fill=(242, 248, 244, 255))
        draw.rounded_rectangle([cx - 28, cy - 24, cx + 12, cy + 8], radius=10, fill=(52, 168, 83, 255))
        draw.polygon([(cx - 20, cy + 8), (cx - 8, cy + 8), (cx - 22, cy + 20)], fill=(52, 168, 83, 255))
        draw.rounded_rectangle([cx - 8, cy - 10, cx + 28, cy + 20], radius=10, fill=(0, 137, 62, 235))
        draw.line([(cx - 20, cy - 12), (cx + 2, cy - 12)], fill=(255, 255, 255, 240), width=4)
        draw.line([(cx - 20, cy - 3), (cx - 4, cy - 3)], fill=(255, 255, 255, 240), width=4)
    elif app_name == "Lark":
        draw.rounded_rectangle([x0, y0, x0 + size, y0 + size], radius=r, fill=(38, 98, 255, 255))
        draw.polygon([(cx - 26, cy - 18), (cx + 6, cy - 4), (cx + 28, cy - 22), (cx + 10, cy + 16), (cx - 18, cy + 22)], fill=(0, 214, 185, 245))
        draw.polygon([(cx - 26, cy - 22), (cx + 14, cy - 2), (cx - 6, cy + 24), (cx - 22, cy + 6)], fill=(255, 255, 255, 255))
    elif app_name == "Gmail":
        draw.rounded_rectangle([x0, y0, x0 + size, y0 + size], radius=r, fill=(248, 250, 252, 255))
        draw.rounded_rectangle([cx - 30, cy - 22, cx - 18, cy + 22], radius=4, fill=(66, 133, 244, 255))
        draw.rounded_rectangle([cx + 18, cy - 22, cx + 30, cy + 22], radius=4, fill=(52, 168, 83, 255))
        draw.polygon([(cx - 22, cy - 22), (cx, cy - 2), (cx + 22, cy - 22), (cx + 22, cy - 10), (cx, cy + 10), (cx - 22, cy - 10)], fill=(234, 67, 53, 255))
    elif app_name == "WhatsApp":
        draw.rounded_rectangle([x0, y0, x0 + size, y0 + size], radius=r, fill=(37, 211, 102, 255))
        draw.ellipse([cx - 26, cy - 26, cx + 26, cy + 26], outline=(255, 255, 255, 255), width=6)
        draw.polygon([(cx - 24, cy + 16), (cx - 12, cy + 23), (cx - 28, cy + 29)], fill=(255, 255, 255, 255))
        draw.arc([cx - 14, cy - 14, cx + 14, cy + 14], start=35, end=235, fill=(255, 255, 255, 255), width=7)
    elif app_name == "WeChat":
        draw.rounded_rectangle([x0, y0, x0 + size, y0 + size], radius=r, fill=(7, 193, 96, 255))
        draw.ellipse([cx - 30, cy - 24, cx + 12, cy + 12], fill=(255, 255, 255, 255))
        draw.ellipse([cx - 19, cy - 12, cx - 13, cy - 6], fill=(7, 193, 96, 255))
        draw.ellipse([cx - 5, cy - 12, cx + 1, cy - 6], fill=(7, 193, 96, 255))
        draw.ellipse([cx - 4, cy - 6, cx + 31, cy + 24], fill=(214, 255, 228, 255), outline=(7, 193, 96, 255), width=2)
        draw.ellipse([cx + 6, cy + 5, cx + 11, cy + 10], fill=(7, 193, 96, 255))
        draw.ellipse([cx + 17, cy + 5, cx + 22, cy + 10], fill=(7, 193, 96, 255))


def paint_phone_textures_512() -> tuple[bytes, bytes, bytes]:
    """Generates 512x512 02:47 AM 3% battery 7-app roulette OLED screen, midnight titanium chassis PNG, and normal map."""
    CW, CH = 512, 1024
    yy = np.linspace(0, 1, CH, dtype=np.float32)[:, None]
    xx = np.linspace(0, 1, CW, dtype=np.float32)[None, :]
    aurora = np.exp(-((xx - 0.5) ** 2 / 0.22 + (yy - 0.24) ** 2 / 0.08))
    img = Image.fromarray(
        np.stack(
            [
                np.clip(9 + aurora * 26 + yy * 10, 0, 255),
                np.clip(14 + aurora * 34 + (1.0 - yy) * 10, 0, 255),
                np.clip(28 + aurora * 68 + yy * 18, 0, 255),
            ],
            axis=-1,
        ).astype(np.uint8),
        mode="RGB",
    )
    draw = ImageDraw.Draw(img, "RGBA")
    draw.rectangle([0, 0, CW - 1, CH - 1], outline=(8, 10, 16, 255), width=12)
    draw.rounded_rectangle([10, 10, CW - 11, CH - 11], radius=42, outline=(56, 189, 248, 95), width=3)

    draw.rounded_rectangle([186, 26, 326, 62], radius=18, fill=(5, 6, 10, 255), outline=(38, 46, 62, 200), width=2)
    draw.ellipse([292, 35, 310, 53], fill=(18, 28, 48, 255), outline=(56, 189, 248, 140), width=2)

    for bi in range(4):
        bh = 8 + bi * 5
        draw.rounded_rectangle([36 + bi * 10, 54 - bh, 42 + bi * 10, 54], radius=2, fill=(226, 232, 240, 245))
    draw.text((84, 30), "5G", fill=(226, 232, 240, 245), font=get_font("sans_bold", 24))

    draw.text((356, 30), "3%", fill=(255, 77, 77, 255), font=get_font("sans_bold", 26))
    bx0, by0, bx1, by1 = 408, 30, 468, 56
    draw.rounded_rectangle([bx0, by0, bx1, by1], radius=6, fill=(45, 10, 14, 240), outline=(248, 113, 113, 255), width=3)
    draw.rounded_rectangle([bx1 + 2, by0 + 7, bx1 + 7, by1 - 7], radius=2, fill=(248, 113, 113, 255))
    draw.rounded_rectangle([bx0 + 4, by0 + 4, bx0 + 12, by1 - 4], radius=2, fill=(255, 48, 48, 255))

    draw.text((54, 96), "02:47", fill=(248, 250, 255, 255), font=get_font("sans_bold", 84))
    draw.text((356, 134), "AM", fill=(251, 113, 133, 255), font=get_font("sans_bold", 34))

    draw.rounded_rectangle([46, 198, CW - 46, 248], radius=22, fill=(153, 27, 27, 195), outline=(252, 165, 165, 220), width=2)
    draw.text((74, 211), "ON-CALL ALERT · 693 UNREAD PINGS", fill=(255, 236, 236, 255), font=get_font("sans_bold", 20))

    apps = ["Slack", "Teams", "GChat", "Lark", "Gmail", "WhatsApp", "WeChat"]
    icon_sz = 104
    col_xs = [52, 204, 356]
    row_ys = [292, 476, 660]
    f_label = get_font("sans_bold", 21)
    f_badge = get_font("sans_bold", 20)

    for idx, app_name in enumerate(apps):
        ix = col_xs[idx % 3] if idx < 6 else col_xs[1]
        iy = row_ys[idx // 3] if idx < 6 else row_ys[2]
        draw.rounded_rectangle([ix + 3, iy + 6, ix + icon_sz + 3, iy + icon_sz + 6], radius=24, fill=(0, 0, 0, 135))
        _draw_work_app_glyph(draw, app_name, ix, iy, icon_sz)
        bd_x0, bd_y0, bd_x1, bd_y1 = ix + icon_sz - 44, iy - 14, ix + icon_sz + 18, iy + 22
        draw.rounded_rectangle([bd_x0, bd_y0, bd_x1, bd_y1], radius=17, fill=(235, 28, 36, 255), outline=(255, 255, 255, 245), width=3)
        draw.text((bd_x0 + 10, bd_y0 + 5), "99+", fill=(255, 255, 255, 255), font=f_badge)
        tw = int(draw.textlength(app_name, font=f_label))
        draw.text((ix + (icon_sz - tw) // 2, iy + icon_sz + 12), app_name, fill=(232, 240, 252, 248), font=f_label)

    draw.rounded_rectangle([34, 846, CW - 34, 964], radius=24, fill=(22, 27, 42, 240), outline=(239, 68, 68, 235), width=3)
    draw.rounded_rectangle([48, 864, 132, 892], radius=8, fill=(220, 38, 38, 255))
    draw.text((57, 869), "URGENT", fill=(255, 255, 255, 255), font=get_font("sans_bold", 15))
    draw.text((144, 866), "VP_BOSS (@channel) · NOW", fill=(254, 202, 202, 255), font=get_font("sans_bold", 19))
    draw.text((50, 906), "\"Quick 5-min sync? Who pushed to prod?!\"", fill=(241, 245, 249, 255), font=get_font("sans_bold", 19))
    draw.rounded_rectangle([176, 988, 336, 998], radius=5, fill=(226, 232, 240, 215))
    scr_png = encode_png(img.resize((512, 512), Image.Resampling.LANCZOS), compress_level=6)

    brush_t = (np.sin(yy * 640.0) * 3.0).astype(np.float32)
    base_t = np.stack(
        [
            np.clip(34 + brush_t + xx * 4.0, 0, 255),
            np.clip(39 + brush_t + xx * 5.0, 0, 255),
            np.clip(51 + brush_t + xx * 6.0, 0, 255),
        ],
        axis=-1,
    ).astype(np.uint8)
    c_img = Image.fromarray(base_t, mode="RGB")
    cdraw = ImageDraw.Draw(c_img, "RGBA")
    cdraw.rounded_rectangle([18, 18, CW - 19, CH - 19], radius=46, outline=(76, 86, 110, 220), width=6)
    cdraw.rounded_rectangle([46, 52, 246, 262], radius=36, fill=(22, 26, 35, 255), outline=(92, 102, 126, 235), width=4)
    for lx, ly in ((98, 106), (98, 206), (188, 156)):
        cdraw.ellipse([lx - 36, ly - 36, lx + 36, ly + 36], fill=(10, 14, 22, 255), outline=(144, 156, 180, 240), width=5)
        cdraw.ellipse([lx - 18, ly - 18, lx + 18, ly + 18], fill=(18, 36, 68, 255))
        cdraw.ellipse([lx - 9, ly - 11, lx - 2, ly - 4], fill=(186, 230, 253, 210))
    cdraw.ellipse([176, 76, 204, 104], fill=(254, 243, 199, 235), outline=(148, 163, 184, 200), width=2)
    chassis_png = encode_png(c_img.resize((512, 512), Image.Resampling.LANCZOS), compress_level=6)

    yy_n, _ = np.mgrid[0:256, 0:256].astype(np.float32)
    ti_norm = height_to_normal_png(np.sin(yy_n * 3.1) * 0.16, strength=1.4)
    return scr_png, chassis_png, ti_norm


def build_phone_glb() -> int:
    """Builds `client/public/models/props/phone.glb` with 3D triple-camera bump, side buttons & glowing 02:47 AM OLED screen."""
    builder = GlbSceneBuilder()
    scr_png, body_png, ti_nrm = paint_phone_textures_512()

    t_scr = builder.add_png_texture(scr_png)
    t_body = builder.add_png_texture(body_png)
    t_nrm = builder.add_png_texture(ti_nrm)

    mat_body = builder.add_material("PhoneChassis", base_tex=t_body, normal_tex=t_nrm, normal_scale=0.55, roughness=0.22, metallic=0.84)
    mat_scr = builder.add_material(
        "PhoneScreen",
        base_tex=t_scr,
        emissive_tex=t_scr,
        emissive_factor=(0.95, 0.95, 0.95),
        roughness=0.12,
        metallic=0.02,
    )
    mat_lens = builder.add_material("CameraLensGlass", base_color=(0.06, 0.10, 0.18, 1.0), roughness=0.06, metallic=0.35)

    body_box = build_face_box(
        size=(0.072, 0.146, 0.0088),
        center=(0.0, 0.0, 0.0),
        face_uvs={1: (0.0, 0.0, 1.0, 1.0)},
        default_uv=(0.65, 0.55, 0.90, 0.85),
    )
    cam_bump = transform_submesh(
        build_rounded_slab(0.028, 0.0022, 0.030, radius=0.005, n_corner=3),
        translate=(0.015, 0.048, -0.0050),
        rot_xyz=(0.5 * math.pi, 0.0, 0.0),
    )
    side_btns = merge_submeshes(
        [
            build_rounded_slab(0.0020, 0.016, 0.0032, radius=0.0008, center=(0.0365, 0.024, 0.0), n_corner=2),
            build_rounded_slab(0.0020, 0.016, 0.0032, radius=0.0008, center=(0.0365, 0.002, 0.0), n_corner=2),
            build_rounded_slab(0.0020, 0.022, 0.0032, radius=0.0008, center=(-0.0365, 0.014, 0.0), n_corner=2),
        ]
    )
    lenses = merge_submeshes(
        [
            build_uv_sphere((lx, ly, -0.0062), (0.0048, 0.0048, 0.0018), n_lat=8, n_lon=12)
            for lx, ly in ((0.021, 0.056), (0.021, 0.041), (0.009, 0.0485))
        ]
    )
    scr_box = build_face_box(
        size=(0.068, 0.141, 0.0012),
        center=(0.0, 0.0, 0.0045),
        face_uvs={0: (0.0, 0.0, 1.0, 1.0)},
        default_uv=(0.005, 0.005, 0.015, 0.015),
    )

    m_body = builder.add_mesh("PhoneBody", [(merge_submeshes([body_box, cam_bump, side_btns]), mat_body), (lenses, mat_lens)])
    m_scr = builder.add_mesh("PhoneScreen", [(scr_box, mat_scr)])

    children = [
        builder.add_node("PhoneChassisNode", mesh_idx=m_body, is_root=False),
        builder.add_node("PhoneScreenNode", mesh_idx=m_scr, is_root=False),
    ]
    builder.add_node("OvertimeSmartphone", children=children, is_root=True)
    return builder.save(MODELS_DIR / "props" / "phone.glb")


# ===========================================================================
# 9. Main Entrypoint — Generates All 50 Stylized-Realistic .glb Assets
# ===========================================================================

def main() -> None:
    t0 = time.perf_counter()

    laptop_bytes = build_laptop_glb()
    phone_bytes = build_phone_glb()

    head_bytes = 0
    outfit_bytes = 0
    for cid in CHAR_ORDER:
        head_bytes += build_character_head_glb(cid)
        for oidx in range(1, 6):
            outfit_bytes += build_outfit_glb(cid, oidx)

    elapsed = time.perf_counter() - t0
    total_bytes = laptop_bytes + phone_bytes + head_bytes + outfit_bytes
    print(f"Rebuilt all 50 stylized-realistic binary .glb models in {elapsed:.2f}s ({total_bytes / (1024 * 1024):.2f} MB total):")
    print(f"  - props/laptop.glb   : {laptop_bytes:,} bytes")
    print(f"  - props/phone.glb    : {phone_bytes:,} bytes")
    print(f"  - chars/*_base.glb(8): {head_bytes:,} bytes (avg {head_bytes // 8:,} B)")
    print(f"  - outfits/*.glb (40) : {outfit_bytes:,} bytes (avg {outfit_bytes // 40:,} B)")


if __name__ == "__main__":
    main()
