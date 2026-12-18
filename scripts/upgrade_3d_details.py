#!/usr/bin/env python3
"""
Overtime Liars (凌晨甩锅局) — 3D PBR Texture & Material Detail Upgrader
Upgrades all 50 binary glTF 2.0 (.glb) assets in-place while preserving 100% of
existing node hierarchies (HeadMount, LeftArm, RightArm), mesh indices, and paths:
  1. client/public/models/props/laptop.glb  (512x512 P0 kernel panic screen, chiclet keys, brushed aluminum + trackpad)
  2. client/public/models/props/phone.glb   (512x512 01:47 AM 3% battery screen + 7 work apps with 99+ badges + titanium back)
  3. client/public/models/chars/*.glb       (8 expressive 512x512 overtime faces + 512x512 anisotropic hair strand textures)
  4. client/public/models/outfits/*.glb     (40 crisp 512x512 woven fabric textures, lapels/zippers, lanyard & STAFF / P0 SURVIVOR ID badge)
"""

from __future__ import annotations

import io
import json
import math
import pathlib
import struct
from typing import Any

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

PROJECT_ROOT = pathlib.Path(__file__).resolve().parent.parent
MODELS_DIR = PROJECT_ROOT / "client" / "public" / "models"

GLB_MAGIC = 0x46546C67
CHUNK_JSON = 0x4E4F534A
CHUNK_BIN = 0x004E4942


# ---------------------------------------------------------------------------
# Font & Color Utilities
# ---------------------------------------------------------------------------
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


def encode_png(img: Image.Image) -> bytes:
    bio = io.BytesIO()
    img.convert("RGB").save(bio, format="PNG", compress_level=6)
    return bio.getvalue()


# ---------------------------------------------------------------------------
# Spec-Compliant Binary glTF 2.0 (.glb) In-Place Document Upgrader
# ---------------------------------------------------------------------------
class GlbDocument:
    """Loads an existing .glb file, preserves 100% of nodes/meshes/accessors,
    and allows in-place texture replacement, texture addition, UV refinement,
    and PBR material tuning before re-packing 4-byte aligned binary glTF 2.0."""

    def __init__(self, path: pathlib.Path):
        self.path = path
        raw = path.read_bytes()
        magic, version, _ = struct.unpack_from("<III", raw, 0)
        if magic != GLB_MAGIC or version != 2:
            raise ValueError(f"{path}: invalid GLB header (magic=0x{magic:08X}, version={version})")

        offset = 12
        json_dict: dict[str, Any] | None = None
        bin_bytes: bytes = b""
        while offset + 8 <= len(raw):
            clen, ctype = struct.unpack_from("<II", raw, offset)
            payload = raw[offset + 8 : offset + 8 + clen]
            if ctype == CHUNK_JSON:
                json_dict = json.loads(payload.decode("utf-8"))
            elif ctype == CHUNK_BIN:
                bin_bytes = payload
            offset += 8 + clen

        if json_dict is None:
            raise ValueError(f"{path}: missing JSON chunk")

        self.gltf: dict[str, Any] = json_dict
        self.gltf.setdefault("images", [])
        self.gltf.setdefault("textures", [])

        self.bv_blobs: list[bytes] = []
        for bv in self.gltf.get("bufferViews", []):
            bo = int(bv.get("byteOffset", 0))
            bl = int(bv.get("byteLength", 0))
            self.bv_blobs.append(bytes(bin_bytes[bo : bo + bl]))

    def find_material(self, name: str) -> tuple[int, dict[str, Any]]:
        for idx, mat in enumerate(self.gltf.get("materials", [])):
            if mat.get("name") == name:
                return idx, mat
        raise KeyError(f"{self.path.name}: material '{name}' not found")

    def find_mesh(self, name: str) -> tuple[int, dict[str, Any]]:
        for idx, mesh in enumerate(self.gltf.get("meshes", [])):
            if mesh.get("name") == name:
                return idx, mesh
        raise KeyError(f"{self.path.name}: mesh '{name}' not found")

    def set_material_texture(
        self,
        mat_name: str,
        img: Image.Image,
        *,
        also_emissive: bool = False,
        emissive_factor: tuple[float, float, float] | None = None,
        roughness: float | None = None,
        metallic: float | None = None,
        base_color: tuple[float, float, float, float] = (1.0, 1.0, 1.0, 1.0),
    ) -> int:
        """Idempotently assigns or updates baseColorTexture (and optional emissiveTexture)
        on the named material without duplicating bufferViews on re-runs."""
        _, mat = self.find_material(mat_name)
        pbr = mat.setdefault("pbrMetallicRoughness", {})
        png_bytes = encode_png(img)

        existing_tex_info = pbr.get("baseColorTexture")
        if existing_tex_info is not None and "index" in existing_tex_info:
            tex_idx = int(existing_tex_info["index"])
            img_idx = int(self.gltf["textures"][tex_idx]["source"])
            bv_idx = int(self.gltf["images"][img_idx]["bufferView"])
            self.bv_blobs[bv_idx] = png_bytes
            self.gltf["images"][img_idx]["mimeType"] = "image/png"
        else:
            bv_idx = len(self.bv_blobs)
            self.bv_blobs.append(png_bytes)
            self.gltf["bufferViews"].append(
                {"buffer": 0, "byteOffset": 0, "byteLength": len(png_bytes)}
            )
            img_idx = len(self.gltf["images"])
            self.gltf["images"].append({"bufferView": bv_idx, "mimeType": "image/png"})
            tex_idx = len(self.gltf["textures"])
            self.gltf["textures"].append({"source": img_idx})
            pbr["baseColorTexture"] = {"index": tex_idx}

        pbr["baseColorFactor"] = [float(x) for x in base_color]
        if roughness is not None:
            pbr["roughnessFactor"] = float(roughness)
        if metallic is not None:
            pbr["metallicFactor"] = float(metallic)

        if also_emissive:
            mat["emissiveTexture"] = {"index": tex_idx}
        if emissive_factor is not None:
            mat["emissiveFactor"] = [float(x) for x in emissive_factor]

        return tex_idx

    def tune_material(
        self,
        mat_name: str,
        *,
        roughness: float | None = None,
        metallic: float | None = None,
        base_color: tuple[float, float, float, float] | None = None,
    ) -> None:
        for mat in self.gltf.get("materials", []):
            if mat.get("name") == mat_name:
                pbr = mat.setdefault("pbrMetallicRoughness", {})
                if roughness is not None:
                    pbr["roughnessFactor"] = float(roughness)
                if metallic is not None:
                    pbr["metallicFactor"] = float(metallic)
                if base_color is not None:
                    pbr["baseColorFactor"] = [float(x) for x in base_color]
                return

    def write_mesh_uvs(self, mesh_name: str, uvs: np.ndarray) -> None:
        _, mesh = self.find_mesh(mesh_name)
        acc_idx = int(mesh["primitives"][0]["attributes"]["TEXCOORD_0"])
        acc = self.gltf["accessors"][acc_idx]
        bv_idx = int(acc["bufferView"])
        uv_f32 = np.ascontiguousarray(uvs, dtype=np.float32)
        if len(uv_f32) != int(acc["count"]):
            raise ValueError(f"{mesh_name}: UV count mismatch ({len(uv_f32)} vs {acc['count']})")
        self.bv_blobs[bv_idx] = uv_f32.tobytes()

    def set_box_face_uvs(
        self,
        mesh_name: str,
        face_rects: dict[int, tuple[float, float, float, float]],
        default_rect: tuple[float, float, float, float] = (0.01, 0.01, 0.03, 0.03),
    ) -> None:
        """Deterministically sets UVs per box face (0:+Z, 1:-Z, 2:+Y, 3:-Y, 4:+X, 5:-X)."""
        uvs = np.zeros((24, 2), dtype=np.float32)
        for fi in range(6):
            u0, v0, u1, v1 = face_rects.get(fi, default_rect)
            uvs[fi * 4 + 0] = (u0, v1)
            uvs[fi * 4 + 1] = (u1, v1)
            uvs[fi * 4 + 2] = (u1, v0)
            uvs[fi * 4 + 3] = (u0, v0)
        self.write_mesh_uvs(mesh_name, uvs)

    def save(self) -> None:
        new_bin = bytearray()
        for idx, blob in enumerate(self.bv_blobs):
            rem = len(new_bin) % 4
            if rem:
                new_bin.extend(b"\x00" * (4 - rem))
            offset = len(new_bin)
            new_bin.extend(blob)
            self.gltf["bufferViews"][idx]["byteOffset"] = offset
            self.gltf["bufferViews"][idx]["byteLength"] = len(blob)

        rem = len(new_bin) % 4
        if rem:
            new_bin.extend(b"\x00" * (4 - rem))

        self.gltf["buffers"] = [{"byteLength": len(new_bin)}]
        self.gltf.setdefault("asset", {"version": "2.0"})["generator"] = (
            "overtime-liars-3d-pbr-detail-sculptor-v2"
        )

        json_bytes = json.dumps(self.gltf, separators=(",", ":")).encode("utf-8")
        jpad = (4 - (len(json_bytes) % 4)) % 4
        json_bytes += b" " * jpad

        total_len = 12 + 8 + len(json_bytes) + 8 + len(new_bin)
        with open(self.path, "wb") as f:
            f.write(struct.pack("<III", GLB_MAGIC, 2, total_len))
            f.write(struct.pack("<II", len(json_bytes), CHUNK_JSON))
            f.write(json_bytes)
            f.write(struct.pack("<II", len(new_bin), CHUNK_BIN))
            f.write(new_bin)


# ---------------------------------------------------------------------------
# 1. Props Upgrader: Laptop (P0 Incident Screen, Chiclet Keys, Metallic Trackpad)
# ---------------------------------------------------------------------------
def paint_laptop_p0_screen_512() -> Image.Image:
    """Paints an 816x512 aspect-accurate P0 Production Incident screen and
    downsamples via LANCZOS to a razor-sharp 512x512 PNG."""
    CW, CH = 816, 512
    yy = np.linspace(0, 1, CH)[:, None]
    xx = np.linspace(0, 1, CW)[None, :]
    rad = np.sqrt((xx - 0.5) ** 2 + (yy - 0.5) ** 2)
    glow = np.clip(1.0 - rad * 1.15, 0.0, 1.0)
    scan = (np.arange(CH)[:, None] % 4 == 0).astype(np.float32) * 5.0

    r = 16 + glow * 26 - scan * 0.5
    g = 6 + glow * 4
    b = 10 + glow * 7
    bg = np.stack([np.clip(r, 0, 255), np.clip(g, 0, 255), np.clip(b, 0, 255)], axis=-1).astype(np.uint8)
    img = Image.fromarray(bg, mode="RGB")
    draw = ImageDraw.Draw(img, "RGBA")

    # Outer dark screen bezel (keeps non-front faces pitch-dark at (0.005, 0.005))
    draw.rectangle([0, 0, CW - 1, CH - 1], outline=(10, 8, 12, 255), width=10)
    draw.rectangle([10, 10, CW - 11, CH - 11], outline=(239, 68, 68, 210), width=3)

    # Top glowing crimson P0 banner
    draw.rectangle([14, 14, CW - 15, 86], fill=(198, 24, 28, 255))
    for sx in range(-60, CW + 60, 28):
        draw.polygon(
            [(sx, 14), (sx + 12, 14), (sx - 6, 24), (sx - 18, 24)],
            fill=(255, 190, 60, 95),
        )

    f_title = get_font("mono_bold", 33)
    f_sub = get_font("mono_bold", 21)
    f_foot = get_font("mono_bold", 19)
    f_code = get_font("mono_bold", 16)
    f_small = get_font("mono_bold", 14)

    draw.text((28, 30), "KERNEL PANIC: P0_PROD_DB_DROP", fill=(255, 248, 248, 255), font=f_title)
    draw.rounded_rectangle([CW - 156, 30, CW - 26, 70], radius=8, fill=(69, 10, 10, 245), outline=(254, 202, 202, 255), width=2)
    draw.text((CW - 144, 39), "SEV-0 LIVE", fill=(255, 95, 95, 255), font=f_code)

    # Exact required incident command-line banner
    draw.rectangle([14, 88, CW - 15, 128], fill=(58, 10, 16, 255))
    draw.line([(14, 128), (CW - 15, 128)], fill=(239, 68, 68, 190), width=2)
    draw.text(
        (28, 97),
        "KERNEL PANIC: P0_PROD_DB_DROP // 02:14 AM // ON-CALL: YOU",
        fill=(255, 214, 102, 255),
        font=f_sub,
    )

    # Left Panel: Fatal Production Terminal Log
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

    # Right Panel: Glowing Red CPU & Latency Spike Graph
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

    samples = [
        0.14, 0.16, 0.15, 0.18, 0.16, 0.19, 0.17, 0.22,
        0.38, 0.96, 1.00, 0.98, 1.00, 0.99, 1.00, 1.00, 0.99, 1.00,
    ]
    pts: list[tuple[int, int]] = []
    for idx, val in enumerate(samples):
        sx = px0 + int((px1 - px0) * idx / (len(samples) - 1))
        sy = py1 - int((py1 - py0 - 10) * val) - 4
        pts.append((sx, sy))

    poly = [(px0, py1), *pts, (px1, py1)]
    draw.polygon(poly, fill=(220, 38, 38, 135))
    draw.line(pts, fill=(239, 68, 68, 180), width=8)
    draw.line(pts, fill=(255, 195, 195, 255), width=3)
    spk_x, spk_y = pts[10]
    draw.ellipse([spk_x - 10, spk_y - 10, spk_x + 10, spk_y + 10], fill=(255, 60, 60, 160))
    draw.ellipse([spk_x - 5, spk_y - 5, spk_x + 5, spk_y + 5], fill=(255, 255, 255, 255))

    draw.rounded_rectangle([px0, py1 + 10, px0 + 148, gy1 - 10], radius=6, fill=(127, 29, 29, 230))
    draw.text((px0 + 10, py1 + 17), "IOPS: 0 (DEAD)", fill=(255, 228, 230, 255), font=f_small)
    draw.rounded_rectangle([px1 - 154, py1 + 10, px1, gy1 - 10], radius=6, fill=(153, 27, 27, 230))
    draw.text((px1 - 144, py1 + 17), "-$42,000 / MIN", fill=(254, 240, 138, 255), font=f_small)

    # Bottom flashing emergency footer (cleanly fitted inside border!)
    draw.rounded_rectangle([22, 446, CW - 22, CH - 18], radius=7, fill=(165, 20, 26, 255), outline=(255, 160, 160, 255), width=2)
    draw.text(
        (36, 458),
        "[!] INCIDENT #4049 // AUTO-RESTART FAILED // DO NOT CLOSE LID!",
        fill=(255, 245, 245, 255),
        font=f_foot,
    )

    return img.resize((512, 512), Image.Resampling.LANCZOS)


def paint_laptop_keyboard_512() -> Image.Image:
    """Paints a realistic 6-row chiclet backlit keyboard at 1024x434 (true 0.33x0.14
    keywell aspect ratio) and downsamples via LANCZOS to 512x512."""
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
            x0 = int(round(cur_x + gap * 0.5))
            y0 = int(round(cur_y))
            x1 = int(round(cur_x + kw - gap * 0.5))
            y1 = int(round(cur_y + row_h - gap))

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
            if units > 4.0:
                mx = (x0 + x1) // 2
                draw.ellipse([mx - 85, y0 + 10, mx + 85, y1 - 10], fill=(255, 255, 255, 18))

            cur_x += kw
        cur_y += row_h

    return img.resize((512, 512), Image.Resampling.LANCZOS)


def paint_laptop_aluminum_deck_512() -> Image.Image:
    """Paints brushed CNC space-silver aluminum (top strip = clean lid/chassis shell,
    full canvas = base deck with stereo speaker grilles & chamfered metallic glass trackpad)."""
    CW, CH = 748, 512
    rng = np.random.default_rng(20260214)
    streaks = rng.normal(0.0, 5.5, size=(CH, 96)).astype(np.float32)
    streaks_full = np.array(
        Image.fromarray(np.clip(streaks + 128, 0, 255).astype(np.uint8)).resize((CW, CH), Image.Resampling.BILINEAR),
        dtype=np.float32,
    ) - 128.0

    yy = np.linspace(0, 1, CH)[:, None]
    xx = np.linspace(0, 1, CW)[None, :]
    sheen = np.cos((xx - 0.48) * 2.4) * 14.0 + (1.0 - np.abs(yy - 0.35)) * 8.0

    r = 166 + sheen + streaks_full * 0.75
    g = 173 + sheen + streaks_full * 0.75
    b = 185 + sheen + streaks_full * 0.80
    arr = np.stack([np.clip(r, 0, 255), np.clip(g, 0, 255), np.clip(b, 0, 255)], axis=-1).astype(np.uint8)
    img = Image.fromarray(arr, mode="RGB")
    draw = ImageDraw.Draw(img, "RGBA")

    for side_x0 in (24, CW - 54):
        for py in range(88, 336, 8):
            for px in range(side_x0, side_x0 + 28, 6):
                draw.ellipse([px, py, px + 3, py + 3], fill=(42, 47, 58, 185))

    kx0, ky0, kx1, ky1 = int(CW * 0.064), int(CH * 0.148), int(CW * 0.936), int(CH * 0.695)
    draw.rounded_rectangle([kx0, ky0, kx1, ky1], radius=12, fill=(32, 36, 46, 220), outline=(215, 222, 232, 180), width=2)

    tx0, ty0, tx1, ty1 = int(CW * 0.325), int(CH * 0.725), int(CW * 0.675), int(CH * 0.955)
    draw.rounded_rectangle([tx0 - 3, ty0 - 3, tx1 + 3, ty1 + 3], radius=13, fill=(224, 230, 240, 230))
    draw.rounded_rectangle([tx0, ty0, tx1, ty1], radius=11, fill=(144, 152, 166, 255), outline=(92, 100, 114, 240), width=2)
    draw.polygon(
        [(tx0 + 8, ty0 + 4), (tx0 + 110, ty0 + 4), (tx0 + 45, ty1 - 4), (tx0 + 8, ty1 - 4)],
        fill=(255, 255, 255, 26),
    )

    nx0, nx1 = int(CW * 0.43), int(CW * 0.57)
    draw.rounded_rectangle([nx0, CH - 13, nx1, CH + 6], radius=8, fill=(96, 104, 118, 255), outline=(220, 226, 236, 180), width=2)

    return img.resize((512, 512), Image.Resampling.LANCZOS)


def upgrade_laptop_glb(path: pathlib.Path) -> None:
    doc = GlbDocument(path)
    scr_img = paint_laptop_p0_screen_512()
    kbd_img = paint_laptop_keyboard_512()
    alu_img = paint_laptop_aluminum_deck_512()

    doc.set_material_texture(
        "P0Screen",
        scr_img,
        also_emissive=True,
        emissive_factor=(0.96, 0.96, 0.96),
        roughness=0.14,
        metallic=0.04,
    )
    doc.set_material_texture("Keyboard", kbd_img, roughness=0.46, metallic=0.14)
    doc.set_material_texture("Aluminum", alu_img, roughness=0.25, metallic=0.86)

    doc.set_box_face_uvs("Screen", {0: (0.0, 0.0, 1.0, 1.0)}, default_rect=(0.004, 0.004, 0.012, 0.012))
    doc.set_box_face_uvs("Keys", {2: (0.0, 0.0, 1.0, 1.0)}, default_rect=(0.008, 0.008, 0.02, 0.02))
    doc.set_box_face_uvs("Base", {2: (0.0, 0.0, 1.0, 1.0)}, default_rect=(0.12, 0.02, 0.88, 0.12))
    doc.set_box_face_uvs(
        "Lid",
        {0: (0.10, 0.02, 0.90, 0.13), 1: (0.10, 0.02, 0.90, 0.13)},
        default_rect=(0.12, 0.02, 0.88, 0.10),
    )
    doc.save()


# ---------------------------------------------------------------------------
# 2. Props Upgrader: Smartphone (01:47 AM, 3% Red Battery, 7 Work Apps + 99+)
# ---------------------------------------------------------------------------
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
        draw.polygon(
            [(cx - 26, cy - 18), (cx + 6, cy - 4), (cx + 28, cy - 22), (cx + 10, cy + 16), (cx - 18, cy + 22)],
            fill=(0, 214, 185, 245),
        )
        draw.polygon(
            [(cx - 26, cy - 22), (cx + 14, cy - 2), (cx - 6, cy + 24), (cx - 22, cy + 6)],
            fill=(255, 255, 255, 255),
        )

    elif app_name == "Gmail":
        draw.rounded_rectangle([x0, y0, x0 + size, y0 + size], radius=r, fill=(248, 250, 252, 255))
        draw.rounded_rectangle([cx - 30, cy - 22, cx - 18, cy + 22], radius=4, fill=(66, 133, 244, 255))
        draw.rounded_rectangle([cx + 18, cy - 22, cx + 30, cy + 22], radius=4, fill=(52, 168, 83, 255))
        draw.polygon([(cx - 30, cy - 22), (cx - 16, cy - 22), (cx, cy - 3), (cx, cy + 11)], fill=(234, 67, 53, 255))
        draw.polygon([(cx + 30, cy - 22), (cx + 16, cy - 22), (cx, cy - 3), (cx, cy + 11)], fill=(251, 188, 4, 255))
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


def paint_phone_screen_512() -> Image.Image:
    """Paints a crisp 512x1024 midnight smartphone UI (for 0.068x0.136 1:2 mesh)
    and downsamples via LANCZOS to 512x512."""
    CW, CH = 512, 1024
    yy = np.linspace(0, 1, CH)[:, None]
    xx = np.linspace(0, 1, CW)[None, :]
    aurora = np.exp(-((xx - 0.5) ** 2 / 0.22 + (yy - 0.24) ** 2 / 0.08))
    r = 9 + aurora * 26 + yy * 10
    g = 14 + aurora * 34 + (1.0 - yy) * 10
    b = 28 + aurora * 68 + yy * 18
    arr = np.stack([np.clip(r, 0, 255), np.clip(g, 0, 255), np.clip(b, 0, 255)], axis=-1).astype(np.uint8)
    img = Image.fromarray(arr, mode="RGB")
    draw = ImageDraw.Draw(img, "RGBA")

    draw.rectangle([0, 0, CW - 1, CH - 1], outline=(8, 10, 16, 255), width=12)
    draw.rounded_rectangle([10, 10, CW - 11, CH - 11], radius=42, outline=(56, 189, 248, 95), width=3)

    # Dynamic Island pill
    draw.rounded_rectangle([186, 26, 326, 62], radius=18, fill=(5, 6, 10, 255), outline=(38, 46, 62, 200), width=2)
    draw.ellipse([292, 35, 310, 53], fill=(18, 28, 48, 255), outline=(56, 189, 248, 140), width=2)

    # Status Bar: 5G + Red 3% low-battery icon
    f_status = get_font("sans_bold", 24)
    for bi in range(4):
        bh = 8 + bi * 5
        draw.rounded_rectangle([36 + bi * 10, 54 - bh, 42 + bi * 10, 54], radius=2, fill=(226, 232, 240, 245))
    draw.text((84, 30), "5G", fill=(226, 232, 240, 245), font=f_status)

    draw.text((356, 30), "3%", fill=(255, 77, 77, 255), font=get_font("sans_bold", 26))
    bx0, by0, bx1, by1 = 408, 30, 468, 56
    draw.rounded_rectangle([bx0, by0, bx1, by1], radius=6, fill=(45, 10, 14, 240), outline=(248, 113, 113, 255), width=3)
    draw.rounded_rectangle([bx1 + 2, by0 + 7, bx1 + 7, by1 - 7], radius=2, fill=(248, 113, 113, 255))
    draw.rounded_rectangle([bx0 + 4, by0 + 4, bx0 + 12, by1 - 4], radius=2, fill=(255, 48, 48, 255))

    # Crisp Midnight Clock: 01:47 AM
    draw.text((54, 96), "01:47", fill=(248, 250, 255, 255), font=get_font("sans_bold", 84))
    draw.text((356, 134), "AM", fill=(251, 113, 133, 255), font=get_font("sans_bold", 34))

    draw.rounded_rectangle([46, 198, CW - 46, 248], radius=22, fill=(153, 27, 27, 195), outline=(252, 165, 165, 220), width=2)
    draw.text((74, 211), "ON-CALL ALERT · 693 UNREAD PINGS", fill=(255, 236, 236, 255), font=get_font("sans_bold", 20))

    # 7 Recognizable Colorful Work App Tiles + Red 99+ Badges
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

        bd_x0, bd_y0 = ix + icon_sz - 44, iy - 14
        bd_x1, bd_y1 = ix + icon_sz + 18, iy + 22
        draw.rounded_rectangle(
            [bd_x0, bd_y0, bd_x1, bd_y1],
            radius=17,
            fill=(235, 28, 36, 255),
            outline=(255, 255, 255, 245),
            width=3,
        )
        draw.text((bd_x0 + 10, bd_y0 + 5), "99+", fill=(255, 255, 255, 255), font=f_badge)

        tw = int(draw.textlength(app_name, font=f_label))
        draw.text((ix + (icon_sz - tw) // 2, iy + icon_sz + 12), app_name, fill=(232, 240, 252, 248), font=f_label)

    # Bottom Midnight Boss Push Notification Toast Card (clean pill spacing!)
    draw.rounded_rectangle(
        [34, 846, CW - 34, 964],
        radius=24,
        fill=(22, 27, 42, 240),
        outline=(239, 68, 68, 235),
        width=3,
    )
    draw.rounded_rectangle([48, 864, 132, 892], radius=8, fill=(220, 38, 38, 255))
    draw.text((57, 869), "URGENT", fill=(255, 255, 255, 255), font=get_font("sans_bold", 15))
    draw.text((144, 866), "VP_BOSS (@channel) · NOW", fill=(254, 202, 202, 255), font=get_font("sans_bold", 19))
    draw.text((50, 906), "\"Quick 5-min sync? Who pushed to prod?!\"", fill=(241, 245, 249, 255), font=get_font("sans_bold", 19))

    draw.rounded_rectangle([176, 988, 336, 998], radius=5, fill=(226, 232, 240, 215))
    return img.resize((512, 512), Image.Resampling.LANCZOS)


def paint_phone_chassis_512() -> Image.Image:
    """Paints brushed midnight-titanium back plate with triple-lens camera bump."""
    CW, CH = 512, 1024
    rng = np.random.default_rng(14703)
    grain = rng.integers(-6, 7, size=(CH, CW, 1), dtype=np.int16)
    base = np.full((CH, CW, 3), (32, 37, 48), dtype=np.int16) + grain
    img = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8), mode="RGB")
    draw = ImageDraw.Draw(img, "RGBA")

    draw.rounded_rectangle([18, 18, CW - 19, CH - 19], radius=46, outline=(72, 82, 104, 220), width=6)
    draw.rounded_rectangle([46, 52, 246, 262], radius=36, fill=(22, 26, 35, 255), outline=(88, 98, 120, 235), width=4)
    for lx, ly in ((98, 106), (98, 206), (188, 156)):
        draw.ellipse([lx - 36, ly - 36, lx + 36, ly + 36], fill=(10, 14, 22, 255), outline=(140, 152, 176, 240), width=5)
        draw.ellipse([lx - 18, ly - 18, lx + 18, ly + 18], fill=(18, 36, 68, 255))
        draw.ellipse([lx - 9, ly - 11, lx - 2, ly - 4], fill=(186, 230, 253, 210))
    draw.ellipse([176, 76, 204, 104], fill=(254, 243, 199, 235), outline=(148, 163, 184, 200), width=2)

    return img.resize((512, 512), Image.Resampling.LANCZOS)


def upgrade_phone_glb(path: pathlib.Path) -> None:
    doc = GlbDocument(path)
    scr_img = paint_phone_screen_512()
    body_img = paint_phone_chassis_512()

    doc.set_material_texture(
        "PhoneScreen",
        scr_img,
        also_emissive=True,
        emissive_factor=(0.95, 0.95, 0.95),
        roughness=0.12,
        metallic=0.02,
    )
    doc.set_material_texture("PhoneChassis", body_img, roughness=0.22, metallic=0.84)

    doc.set_box_face_uvs("PhoneScreen", {0: (0.0, 0.0, 1.0, 1.0)}, default_rect=(0.005, 0.005, 0.015, 0.015))
    doc.set_box_face_uvs("PhoneBody", {1: (0.0, 0.0, 1.0, 1.0)}, default_rect=(0.65, 0.55, 0.90, 0.85))
    doc.save()


# ---------------------------------------------------------------------------
# 3. Character Heads Upgrader (8 Expressive Overtime Faces + Hair Strands)
# ---------------------------------------------------------------------------
CHAR_PERSONAS: dict[str, dict[str, Any]] = {
    "m1": {
        "gender": "male", "skin": "#e2b89b", "hair": "#1f1c1a", "style": "messy",
        "iris": (78, 46, 28), "bag_alpha": 146, "furrow": 3, "brow_tilt": 2,
        "lid_droop": 2, "mouth": "smirk", "stubble": 0.48, "blush": 58,
    },
    "f1": {
        "gender": "female", "skin": "#ebcab2", "hair": "#29201c", "style": "ponytail",
        "iris": (96, 62, 38), "bag_alpha": 116, "furrow": 1, "brow_tilt": -2,
        "lid_droop": 0, "mouth": "polite_smile", "lip_hex": "#c96a74", "stubble": 0.0, "blush": 92,
    },
    "m2": {
        "gender": "male", "skin": "#d7a98c", "hair": "#2c2623", "style": "parted",
        "iris": (64, 42, 28), "bag_alpha": 98, "furrow": 2, "brow_tilt": -4, "asym_brow": True,
        "lid_droop": 1, "mouth": "confident_grin", "stubble": 0.18, "blush": 50,
    },
    "m3": {
        "gender": "male", "skin": "#dfb294", "hair": "#3a3532", "style": "receding",
        "iris": (54, 38, 30), "bag_alpha": 158, "furrow": 4, "brow_tilt": 4,
        "lid_droop": 2, "mouth": "stern", "stubble": 0.62, "blush": 48,
    },
    "m4": {
        "gender": "male", "skin": "#e8c1a6", "hair": "#3d2c20", "style": "short",
        "iris": (102, 68, 40), "bag_alpha": 88, "furrow": 0, "brow_tilt": 0,
        "lid_droop": 5, "mouth": "chill", "stubble": 0.10, "blush": 64, "mole": True,
    },
    "f2": {
        "gender": "female", "skin": "#efd0ba", "hair": "#231815", "style": "bob",
        "iris": (86, 50, 32), "bag_alpha": 104, "furrow": 2, "brow_tilt": 4,
        "lid_droop": 1, "mouth": "glam_smirk", "lip_hex": "#b82e46", "stubble": 0.0, "blush": 88,
    },
    "f3": {
        "gender": "female", "skin": "#e5bfa5", "hair": "#1a1718", "style": "bun",
        "iris": (48, 34, 30), "bag_alpha": 138, "furrow": 4, "brow_tilt": 5,
        "lid_droop": 0, "mouth": "strict", "lip_hex": "#a85462", "stubble": 0.0, "blush": 70,
    },
    "f4": {
        "gender": "female", "skin": "#f1d4be", "hair": "#4a3126", "style": "twintail",
        "iris": (118, 74, 44), "bag_alpha": 94, "furrow": 1, "brow_tilt": -1,
        "lid_droop": 1, "mouth": "deadpan_genz", "lip_hex": "#d97582", "stubble": 0.0, "blush": 108, "freckles": True,
    },
}


def paint_hair_strands_512(hair_hex: str, cid: str) -> Image.Image:
    """Paints a 512x512 anisotropic multi-strand hair texture for 3D HairCap/Ponytail/Bob/Bun."""
    W, H = 512, 512
    hr, hg, hb = hex_rgb(hair_hex)
    rng = np.random.default_rng(sum(ord(c) for c in cid) * 131 + 17)

    xx = np.linspace(0, 2 * math.pi * 18, W)[None, :]
    yy = np.linspace(0, 1, H)[:, None]

    strands = (
        np.sin(xx + np.sin(yy * 7.0) * 1.4) * 0.45
        + np.sin(xx * 2.7 + 1.1) * 0.32
        + np.cos(xx * 5.3 - yy * 4.0) * 0.23
    )
    fine_noise = rng.normal(0.0, 0.25, size=(H, W))
    halo = np.exp(-((yy - 0.44) ** 2) / 0.028) * (0.55 + 0.45 * np.maximum(0.0, strands))
    root_ao = 1.0 - 0.28 * np.exp(-(yy ** 2) / 0.02) - 0.22 * np.exp(-((1.0 - yy) ** 2) / 0.025)

    delta = strands * 15.0 + fine_noise * 6.0 + halo * 38.0
    if cid == "m3":
        silver_mask = (np.sin(xx * 3.9) > 0.86).astype(np.float32) * 34.0
        delta = delta + silver_mask

    r = (hr * root_ao) + delta * 1.08
    g = (hg * root_ao) + delta * 0.96
    b = (hb * root_ao) + delta * 0.88
    arr = np.stack([np.clip(r, 0, 255), np.clip(g, 0, 255), np.clip(b, 0, 255)], axis=-1).astype(np.uint8)
    return Image.fromarray(arr, mode="RGB")


def paint_character_face_512(cid: str, p: dict[str, Any]) -> Image.Image:
    """Paints an expressive, close-up 512x512 PBR facial texture aligned directly to
    sculpt_anatomical_head UVs (front face centered at cx = W * 0.25 = 128)."""
    W, H = 512, 512
    sr, sg, sb = hex_rgb(p["skin"])
    hr, hg, hb = hex_rgb(p["hair"])
    gender = p["gender"]
    style = p["style"]
    cx = 128

    rng = np.random.default_rng(sum(ord(c) for c in cid) * 977 + 42)

    yy = np.arange(H, dtype=np.float32)[:, None]
    xx = np.arange(W, dtype=np.float32)[None, :]

    cheek_mask = (
        np.exp(-(((xx - (cx - 41)) ** 2) / 380.0 + ((yy - 284) ** 2) / 420.0))
        + np.exp(-(((xx - (cx + 41)) ** 2) / 380.0 + ((yy - 284) ** 2) / 420.0))
    )
    nose_warm = np.exp(-(((xx - cx) ** 2) / 140.0 + ((yy - 294) ** 2) / 160.0))
    tzone_hi = np.exp(-(((xx - cx) ** 2) / 520.0 + ((yy - 186) ** 2) / 520.0)) + np.exp(
        -(((xx - cx) ** 2) / 45.0 + ((yy - 274) ** 2) / 420.0)
    )
    jaw_ao = np.clip((yy - 385.0) / 120.0, 0.0, 1.0) * 18.0
    socket_ao = (
        np.exp(-(((xx - (cx - 29)) ** 2) / 210.0 + ((yy - 246) ** 2) / 145.0))
        + np.exp(-(((xx - (cx + 29)) ** 2) / 210.0 + ((yy - 246) ** 2) / 145.0))
    )

    pore = rng.normal(0.0, 2.8, size=(H, W)).astype(np.float32)
    blush_k = float(p["blush"]) / 100.0

    r = sr + cheek_mask * (18.0 * blush_k) + nose_warm * 10.0 + tzone_hi * 9.0 - socket_ao * 14.0 - jaw_ao + pore
    g = sg - cheek_mask * (5.0 * blush_k) - nose_warm * 4.0 + tzone_hi * 7.5 - socket_ao * 18.0 - jaw_ao * 0.95 + pore * 0.9
    b = sb - cheek_mask * (6.0 * blush_k) - nose_warm * 4.0 + tzone_hi * 6.5 - socket_ao * 13.0 - jaw_ao * 0.9 + pore * 0.85

    stubble = float(p.get("stubble", 0.0))
    if stubble > 0:
        beard_zone = (
            np.exp(-(((xx - cx) ** 2) / 1650.0))
            * np.clip((yy - 314.0) / 28.0, 0.0, 1.0)
            * np.clip((435.0 - yy) / 40.0, 0.0, 1.0)
        )
        mouth_cut = 1.0 - 0.72 * np.exp(-(((xx - cx) ** 2) / 260.0 + ((yy - 344) ** 2) / 120.0))
        follicles = (rng.random((H, W)) > 0.56).astype(np.float32) * 26.0 + 14.0
        shade = beard_zone * mouth_cut * stubble * follicles
        r -= shade * 0.95
        g -= shade * 0.88
        b -= shade * 0.78

    arr = np.stack([np.clip(r, 0, 255), np.clip(g, 0, 255), np.clip(b, 0, 255)], axis=-1).astype(np.uint8)
    base_img = Image.fromarray(arr, mode="RGB")

    # Layer 1: Soft anatomical shadows (dark circles, brow furrows, nose contour)
    soft = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(soft, "RGBA")

    bag_alpha = int(p["bag_alpha"])
    for side, dx in ((-1, -29), (1, 29)):
        ex, ey = cx + dx, 247
        # Expressive tired lower-eyelid dark circles (加班黑眼圈) with organic tear-trough blend
        sdraw.ellipse([ex - 16, ey + 3, ex + 16, ey + 24], fill=(68, 32, 60, bag_alpha))
        sdraw.arc([ex - 15, ey + 2, ex + 15, ey + 21], start=18, end=162, fill=(48, 20, 44, min(225, bag_alpha + 32)), width=4)
        sdraw.arc(
            [ex - 13, ey + 8, ex + 13, ey + 24],
            start=25,
            end=155,
            fill=(min(255, sr + 16), min(255, sg + 10), min(255, sb + 8), 68),
            width=2,
        )
        outer_x = ex - 16 if side == -1 else ex + 16
        sdraw.line([(outer_x, ey + 1), (outer_x + side * 6, ey + 5)], fill=(86, 52, 56, bag_alpha // 2), width=2)

    sdraw.line([(cx - 7, 242), (cx - 9, 294)], fill=(max(0, sr - 46), max(0, sg - 44), max(0, sb - 40), 95), width=3)
    sdraw.line([(cx + 7, 242), (cx + 9, 294)], fill=(max(0, sr - 46), max(0, sg - 44), max(0, sb - 40), 95), width=3)
    sdraw.ellipse([cx - 11, 295, cx + 11, 310], fill=(max(0, sr - 55), max(0, sg - 52), max(0, sb - 48), 115))
    for side in (-1, 1):
        sdraw.arc(
            [cx + (6 if side == 1 else -28), 302, cx + (28 if side == 1 else -6), 352],
            start=295 if side == 1 else 195,
            end=350 if side == 1 else 245,
            fill=(max(0, sr - 48), max(0, sg - 45), max(0, sb - 42), 75 if gender == "male" else 45),
            width=2,
        )
    sdraw.ellipse([cx - 11, 355, cx + 11, 366], fill=(max(0, sr - 50), max(0, sg - 48), max(0, sb - 44), 95))

    furrow_lvl = int(p["furrow"])
    if furrow_lvl > 0:
        fa = min(175, 48 + furrow_lvl * 28)
        sdraw.line([(cx - 5, 206), (cx - 4, 227)], fill=(92, 54, 48, fa), width=2)
        sdraw.line([(cx + 5, 206), (cx + 4, 227)], fill=(92, 54, 48, fa), width=2)
        if furrow_lvl >= 3:
            for fy in (176, 188):
                sdraw.arc([cx - 26, fy - 4, cx + 26, fy + 6], start=195, end=345, fill=(102, 64, 56, fa // 2), width=2)

    soft = soft.filter(ImageFilter.GaussianBlur(radius=2.1))
    comp = Image.alpha_composite(base_img.convert("RGBA"), soft)

    # Layer 2: Organic Curved Hairline, Hairstyle Bangs/Locks & Multi-Strand Sheen
    hair_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    hdraw = ImageDraw.Draw(hair_layer, "RGBA")
    hair_hi = mix_rgb((hr, hg, hb), (255, 236, 212), 0.28)
    hair_sh = mix_rgb((hr, hg, hb), (0, 0, 0), 0.34)

    def hairline_y(x_pos: int) -> int:
        # Smooth organic arch from back-of-head nape (y=325) around temples (x=60, 196) onto forehead
        dist = abs(x_pos - cx)
        if dist >= 82:
            # Back of skull
            return 326
        if dist >= 64:
            # Smooth temple/sideburn transition curve around ears
            t = (dist - 64) / 18.0
            return int(162 + t * 164)
        # Forehead contour per hairstyle
        norm = (x_pos - cx) / 64.0  # -1 .. +1 across forehead
        arch = (norm ** 2) * 28.0
        if style == "receding":
            # M-shaped veteran architect widow's peak
            m_wave = -18.0 * math.exp(-(((abs(norm) - 0.52) ** 2) / 0.06)) + 12.0 * math.exp(-((norm ** 2) / 0.05))
            return int(102 + arch * 0.8 + m_wave)
        if style in ("parted", "bob"):
            # Stylish asymmetric side-part sweep
            sweep = 16.0 * math.sin((norm + 0.35) * 2.1)
            return int(134 + arch + sweep)
        if style == "twintail":
            # Cute parted curtain bangs framing forehead
            curtain = 24.0 * (abs(norm) ** 1.4)
            return int(128 + curtain)
        if style == "messy":
            jag = 11.0 * math.sin(x_pos * 0.33) + 6.0 * math.cos(x_pos * 0.71)
            return int(138 + arch * 0.6 + jag)
        return int(132 + arch)

    for sx in range(0, W, 2):
        hy = hairline_y(sx)
        base_c = hair_hi if (sx // 2) % 5 == 0 else (hair_sh if (sx // 2) % 3 == 0 else (hr, hg, hb))
        wave = int(3 * math.sin(sx * 0.28))
        hdraw.line([(sx, 0), (sx, hy)], fill=(*base_c, 250), width=2)
        # Tapered hair strand tips & baby hairs at hairline edge
        if (sx // 2) % 2 == 0:
            hdraw.line([(sx, hy - 4), (sx + wave, hy + 8)], fill=(*base_c, 165), width=1)

    # Anisotropic crown sheen across upper hair strands
    for sx in range(0, W, 6):
        hy = hairline_y(sx)
        if hy > 95:
            sy0 = min(hy - 18, 68 + int(8 * math.sin(sx * 0.09)))
            hdraw.line([(sx, max(12, sy0 - 16)), (sx + 1, sy0 + 14)], fill=(*hair_hi, 125), width=2)

    # Tapered temple sideburns framing cheekbones
    for side, sb_x in ((-1, 63), (1, 193)):
        hdraw.polygon(
            [(sb_x - 6, 155), (sb_x + 6, 155), (sb_x + side * 2, 256)],
            fill=(hr, hg, hb, 215),
        )

    comp = Image.alpha_composite(comp, hair_layer)

    # Layer 3: Razor-Sharp Eyes, Irises, Dual Catchlights, Eyebrows & Lips
    draw = ImageDraw.Draw(comp, "RGBA")

    draw.line([(cx, 252), (cx, 291)], fill=(255, 245, 238, 92), width=2)
    draw.ellipse([cx - 3, 289, cx + 3, 296], fill=(255, 246, 240, 110))
    draw.ellipse([cx - 8, 300, cx - 3, 305], fill=(56, 32, 28, 195))
    draw.ellipse([cx + 3, 300, cx + 8, 305], fill=(56, 32, 28, 195))

    if p.get("freckles"):
        for fx, fy in ((-38, 282), (-32, 289), (-25, 284), (-43, 291), (26, 285), (33, 290), (40, 283), (36, 279)):
            draw.ellipse([cx + fx - 1, fy - 1, cx + fx + 1, fy + 1], fill=(162, 102, 78, 135))
    if p.get("mole"):
        draw.ellipse([cx + 35, 296, cx + 38, 299], fill=(62, 40, 32, 215))

    ir, ig, ib = p["iris"]
    droop = int(p["lid_droop"])
    for side, dx in ((-1, -29), (1, 29)):
        ex, ey = cx + dx, 247
        draw.ellipse([ex - 14, ey - 10, ex + 14, ey + 9], fill=(244, 242, 240, 255))
        draw.chord([ex - 14, ey - 10, ex + 14, ey + 9], start=180, end=360, fill=(214, 208, 212, 150))
        inner_x = ex + (11 if side == -1 else -14)
        draw.ellipse([inner_x, ey - 2, inner_x + 3, ey + 3], fill=(212, 138, 142, 210))

        draw.ellipse([ex - 7, ey - 9, ex + 7, ey + 8], fill=(24, 18, 18, 255))
        draw.ellipse([ex - 6, ey - 8, ex + 6, ey + 7], fill=(ir, ig, ib, 255))
        low_iris = mix_rgb((ir, ig, ib), (255, 220, 175), 0.44)
        draw.chord([ex - 5, ey - 6, ex + 5, ey + 6], start=20, end=160, fill=(*low_iris, 220))
        for ang_deg in range(0, 360, 30):
            rad = math.radians(ang_deg)
            fx1 = ex + math.cos(rad) * 5.5
            fy1 = ey + math.sin(rad) * 7.2
            f_col = mix_rgb((ir, ig, ib), (255, 235, 200), 0.32 if ang_deg % 60 == 0 else 0.14)
            draw.line([(ex, ey), (fx1, fy1)], fill=(*f_col, 175), width=1)

        draw.ellipse([ex - 3, ey - 4, ex + 3, ey + 3], fill=(8, 8, 12, 255))

        if droop > 0:
            draw.chord(
                [ex - 15, ey - 12, ex + 15, ey - 2 + droop * 2],
                start=180,
                end=360,
                fill=(max(0, sr - 14), max(0, sg - 16), max(0, sb - 14), 255),
            )

        draw.ellipse([ex - 4, ey - 6 + droop // 2, ex - 1, ey - 2 + droop // 2], fill=(255, 255, 255, 252))
        draw.ellipse([ex + 2, ey + 2, ex + 4, ey + 4], fill=(255, 250, 240, 210))

        draw.arc([ex - 15, ey - 14, ex + 15, ey + 4], start=198, end=342, fill=(78, 48, 44, 155), width=1)
        lash_w = 3 if gender == "female" else 2
        draw.arc([ex - 15, ey - 10 + droop, ex + 15, ey + 8], start=192, end=348, fill=(22, 16, 16, 248), width=lash_w)
        if gender == "female":
            wx = ex - 15 if side == -1 else ex + 15
            draw.line([(wx, ey - 2), (wx + side * 4, ey - 5)], fill=(20, 14, 16, 240), width=2)

    tilt = int(p["brow_tilt"])
    asym = bool(p.get("asym_brow", False))
    brow_w = 5 if gender == "male" else 3
    for side, dx in ((-1, -29), (1, 29)):
        bx = cx + dx
        inner_y = 221 + tilt + (-3 if (asym and side == 1) else 0)
        arch_y = 216 - (2 if gender == "female" else 1) + (-4 if (asym and side == 1) else 0)
        outer_y = 221 - tilt // 2
        pts = (
            [(bx - 16, outer_y), (bx - 4, arch_y), (bx + 15, inner_y)]
            if side == -1
            else [(bx - 15, inner_y), (bx + 4, arch_y), (bx + 16, outer_y)]
        )
        draw.line(pts, fill=(hr, hg, hb, 242), width=brow_w, joint="curve")
        hi_brow = mix_rgb((hr, hg, hb), (255, 240, 225), 0.22)
        draw.line([(pts[0][0], pts[0][1] - 1), (pts[1][0], pts[1][1] - 1)], fill=(*hi_brow, 140), width=1)

    lip_rgb = hex_rgb(p["lip_hex"]) if "lip_hex" in p else mix_rgb((sr, sg, sb), (148, 72, 74), 0.46)
    upper_lip = mix_rgb(lip_rgb, (45, 18, 22), 0.16)
    draw.polygon(
        [(cx - 18, 344), (cx - 7, 337), (cx, 340), (cx + 7, 337), (cx + 18, 344), (cx, 346)],
        fill=(*upper_lip, 232 if gender == "female" else 185),
    )
    draw.chord(
        [cx - 17, 337, cx + 17, 353],
        start=0,
        end=180,
        fill=(*lip_rgb, 225 if gender == "female" else 175),
    )
    draw.line([(cx - 6, 349), (cx + 6, 349)], fill=(255, 240, 242, 145 if gender == "female" else 75), width=2)
    mouth_style = p["mouth"]
    c_left_y = 342 if mouth_style in ("smirk", "confident_grin", "glam_smirk", "polite_smile") else (346 if mouth_style == "stern" else 344)
    c_right_y = 341 if mouth_style in ("polite_smile", "confident_grin") else (346 if mouth_style == "stern" else 344)
    draw.line([(cx - 19, c_left_y), (cx - 6, 344), (cx + 6, 344), (cx + 19, c_right_y)], fill=(78, 32, 34, 215), width=2)

    return comp.convert("RGB")


def upgrade_character_head_glb(cid: str) -> None:
    path = MODELS_DIR / "chars" / f"{cid}_base.glb"
    p = CHAR_PERSONAS[cid]
    doc = GlbDocument(path)

    face_img = paint_character_face_512(cid, p)
    hair_img = paint_hair_strands_512(p["hair"], cid)

    doc.set_material_texture("SkinFace", face_img, roughness=0.50, metallic=0.02)
    doc.set_material_texture("Hair", hair_img, roughness=0.46, metallic=0.07)
    doc.tune_material("SkinPlain", roughness=0.52, metallic=0.02)
    doc.tune_material("GlassesFrame", roughness=0.18, metallic=0.92)
    doc.save()


# ---------------------------------------------------------------------------
# 4. Outfits Upgrader (40 Woven Fabrics, Lapels/Zippers, Lanyard & P0 ID Badge)
# ---------------------------------------------------------------------------
OUTFIT_COLORS: dict[int, dict[str, tuple[str, str, str]]] = {
    1: {
        "m1": ("#385170", "#9fd3c7", "#222831"), "f1": ("#cfd8dc", "#455a64", "#263238"),
        "m2": ("#2e4057", "#d4a373", "#1b2430"), "m3": ("#3e424b", "#7c8496", "#1f2229"),
        "m4": ("#4a5d4e", "#c9b79c", "#252926"), "f2": ("#2c2c34", "#b56576", "#1e1e24"),
        "f3": ("#3b4d61", "#e0a458", "#202a36"), "f4": ("#6b705c", "#ddbea9", "#2b2d26"),
    },
    2: {
        "m1": ("#2b2d42", "#ef233c", "#1a1b26"), "f1": ("#6d597a", "#eaac8b", "#25202b"),
        "m2": ("#432818", "#bb9457", "#241811"), "m3": ("#1d3557", "#a8dadc", "#141e2e"),
        "m4": ("#5f506b", "#b8a9c9", "#26212c"), "f2": ("#7f5539", "#ddb892", "#2c221b"),
        "f3": ("#2f3e46", "#84a98c", "#1b2429"), "f4": ("#3d5a80", "#ee6c4d", "#1e2b3d"),
    },
    3: {
        "m1": ("#4a4e69", "#f2e9e4", "#22223b"), "f1": ("#52796f", "#cad2c5", "#22332f"),
        "m2": ("#bc4749", "#f2e8cf", "#2a2424"), "m3": ("#343a40", "#00f5d4", "#1c1f22"),
        "m4": ("#3d405b", "#f2cc8f", "#1f2130"), "f2": ("#9c6644", "#ede0d4", "#2e221a"),
        "f3": ("#495057", "#ff9f1c", "#212529"), "f4": ("#5e548e", "#e0b1cb", "#231942"),
    },
    4: {
        "m1": ("#1b263b", "#e0e1dd", "#0d1b2a"), "f1": ("#3c096c", "#ff9e00", "#1d0833"),
        "m2": ("#242423", "#f5cb5c", "#141414"), "m3": ("#161a1d", "#b1a7a6", "#0b090a"),
        "m4": ("#2b2d42", "#8d99ae", "#161722"), "f2": ("#590d22", "#ffb3c1", "#2b0711"),
        "f3": ("#14213d", "#fca311", "#0a1120"), "f4": ("#283618", "#dda15e", "#18210f"),
    },
    5: {
        "m1": ("#9b2226", "#ee9b00", "#261415"), "f1": ("#6c584c", "#f0ead2", "#2b231f"),
        "m2": ("#b08900", "#fff3b0", "#2b2200"), "m3": ("#ca6702", "#e9d8a6", "#2b1b0a"),
        "m4": ("#005f73", "#94d2bd", "#0a252b"), "f2": ("#7209b7", "#4cc9f0", "#210636"),
        "f3": ("#003566", "#ffd60a", "#001d3d"), "f4": ("#52b788", "#d8f3dc", "#1b4332"),
    },
}

ROLE_CODES: dict[str, str] = {
    "m1": "ENG-FS", "f1": "PROD-OPS", "m2": "TEAM-LD", "m3": "ARCH-P0",
    "m4": "UX-NAP", "f2": "KEY-ACCT", "f3": "PM-AGILE", "f4": "INTERN",
}


def paint_id_badge_512(cid: str, oidx: int, acc_hex: str) -> Image.Image:
    """Paints a crisp corporate ID badge ('STAFF / P0 SURVIVOR') at 384x564
    (matching LanyardBadge 0.075x0.11 box) and downsamples to 512x512."""
    CW, CH = 384, 564
    ar, ag, ab = hex_rgb(acc_hex)
    p = CHAR_PERSONAS[cid]
    sr, sg, sb = hex_rgb(p["skin"])
    hr, hg, hb = hex_rgb(p["hair"])

    img = Image.new("RGB", (CW, CH), (242, 246, 251))
    draw = ImageDraw.Draw(img, "RGBA")

    draw.rounded_rectangle([6, 6, CW - 7, CH - 7], radius=24, fill=(244, 247, 252, 255), outline=(180, 192, 208, 255), width=6)
    draw.rounded_rectangle([142, 22, 242, 42], radius=10, fill=(45, 55, 72, 255))
    draw.rectangle([168, 0, 216, 28], fill=(196, 205, 218, 255))

    hdr_col = mix_rgb((ar, ag, ab), (18, 28, 48), 0.55)
    draw.rectangle([12, 54, CW - 13, 134], fill=(*hdr_col, 255))
    draw.rectangle([12, 126, CW - 13, 136], fill=(ar, ag, ab, 255))
    draw.text((28, 70), "STAFF", fill=(255, 255, 255, 255), font=get_font("sans_bold", 48))
    draw.rounded_rectangle([CW - 118, 74, CW - 26, 114], radius=8, fill=(220, 38, 38, 255))
    draw.text((CW - 106, 82), f"TIER {oidx}", fill=(255, 255, 255, 255), font=get_font("sans_bold", 21))

    # Employee headshot box + role metadata + non-overlapping gold smart-card RFID chip
    draw.rounded_rectangle([26, 156, 154, 306], radius=12, fill=(214, 224, 238, 255), outline=(148, 163, 184, 255), width=3)
    draw.chord([44, 244, 136, 320], start=180, end=360, fill=(*hdr_col, 255))
    draw.ellipse([60, 182, 120, 248], fill=(sr, sg, sb, 255))
    draw.chord([58, 174, 122, 226], start=180, end=360, fill=(hr, hg, hb, 255))

    # Gold RFID chip neatly placed at top-right of metadata block
    draw.rounded_rectangle([304, 156, 356, 194], radius=7, fill=(234, 192, 82, 255), outline=(168, 126, 34, 255), width=2)
    draw.line([(321, 156), (321, 194)], fill=(168, 126, 34, 200), width=2)
    draw.line([(339, 156), (339, 194)], fill=(168, 126, 34, 200), width=2)

    f_meta = get_font("mono_bold", 22)
    f_lbl = get_font("sans_bold", 17)
    draw.text((168, 160), "DEPT // ROLE", fill=(100, 116, 139, 255), font=f_lbl)
    draw.text((168, 186), ROLE_CODES[cid], fill=(15, 23, 42, 255), font=get_font("sans_bold", 29))
    draw.text((168, 232), f"ID: OT-{cid.upper()}0{oidx}", fill=(51, 65, 85, 255), font=f_meta)
    draw.text((168, 266), "ON-CALL 24/7", fill=(185, 28, 28, 255), font=f_meta)

    # High-contrast "P0 SURVIVOR" red badge stamp
    draw.rounded_rectangle(
        [24, 330, CW - 24, 412],
        radius=12,
        fill=(185, 24, 30, 255),
        outline=(255, 210, 120, 255),
        width=3,
    )
    draw.text((38, 350), "P0 SURVIVOR", fill=(255, 248, 245, 255), font=get_font("sans_bold", 39))

    rng = np.random.default_rng(ord(cid[0]) * 100 + int(cid[1]) * 10 + oidx)
    bx = 34
    while bx < CW - 38:
        bw = int(rng.choice([3, 5, 8]))
        draw.rectangle([bx, 434, bx + bw, 506], fill=(15, 23, 42, 255))
        bx += bw + int(rng.choice([3, 4, 6]))
    draw.text((88, 514), " STAFF / P0 SURVIVOR ", fill=(71, 85, 105, 255), font=get_font("mono_bold", 16))

    return img.resize((512, 512), Image.Resampling.LANCZOS)


def paint_outfit_fabric_512(cid: str, oidx: int, top_hex: str, acc_hex: str) -> Image.Image:
    """Paints a 512x512 crisp woven cloth PBR texture oriented to Torso loft UVs."""
    W, H = 512, 512
    tr, tg, tb = hex_rgb(top_hex)
    ar, ag, ab = hex_rgb(acc_hex)
    cx = 128

    rng = np.random.default_rng(sum(ord(c) for c in cid) * 73 + oidx * 199)
    yy = np.arange(H, dtype=np.float32)[:, None]
    xx = np.arange(W, dtype=np.float32)[None, :]

    if oidx in (1, 4):
        weave = np.sin((xx + yy) * 1.55) * 5.5 + np.cos((xx - yy) * 1.55) * 4.5
    elif oidx == 2:
        weave = np.sin(xx * 2.1) * 5.0 + np.sin(yy * 1.2) * 6.0
    else:
        weave = ((np.arange(W)[None, :] % 8 == 0) | (np.arange(H)[:, None] % 8 == 0)).astype(np.float32) * 8.0 - 3.5

    yarn_noise = rng.normal(0.0, 3.8, size=(H, W)).astype(np.float32)
    drape = np.sin(xx / W * 2 * math.pi * 6.0) * 5.5
    seam_ao = (
        np.exp(-(xx ** 2) / 36.0)
        + np.exp(-((xx - 511.0) ** 2) / 36.0)
        + np.exp(-((xx - 256.0) ** 2) / 42.0)
    ) * 22.0

    r = tr + weave + yarn_noise + drape - seam_ao
    g = tg + weave + yarn_noise + drape - seam_ao
    b = tb + weave + yarn_noise + drape - seam_ao
    img = Image.fromarray(
        np.stack([np.clip(r, 0, 255), np.clip(g, 0, 255), np.clip(b, 0, 255)], axis=-1).astype(np.uint8),
        mode="RGB",
    )
    draw = ImageDraw.Draw(img, "RGBA")

    dark_seam = mix_rgb((tr, tg, tb), (0, 0, 0), 0.48)
    light_seam = mix_rgb((tr, tg, tb), (255, 255, 255), 0.24)

    draw.rectangle([0, 0, W, 26], fill=(*mix_rgb((tr, tg, tb), (0, 0, 0), 0.22), 235))
    for rx in range(0, W, 6):
        draw.line([(rx, 0), (rx, 26)], fill=(*dark_seam, 140), width=2)
    draw.line([(0, 27), (W, 27)], fill=(*light_seam, 165), width=2)

    for sx in (3, 256, 508):
        draw.line([(sx, 0), (sx, H)], fill=(*dark_seam, 210), width=2)
    draw.line([(264, 412), (504, 412)], fill=(*dark_seam, 175), width=3)

    if oidx == 1:
        for gx in range(16, W, 40):
            draw.rectangle([gx, 28, gx + 5, H], fill=(ar, ag, ab, 48))
            draw.line([(gx + 20, 28), (gx + 20, H)], fill=(255, 255, 255, 34), width=1)
        for gy in range(44, H, 40):
            draw.rectangle([0, gy, W, gy + 5], fill=(ar, ag, ab, 48))

        draw.rectangle([cx - 10, 28, cx + 10, 474], fill=(*mix_rgb((tr, tg, tb), (255, 255, 255), 0.14), 245), outline=(*dark_seam, 200), width=2)
        for by in range(64, 445, 68):
            draw.ellipse([cx - 5, by - 5, cx + 5, by + 5], fill=(238, 242, 246, 255), outline=(90, 100, 115, 230), width=2)
            draw.point([(cx - 2, by - 2), (cx + 2, by - 2), (cx - 2, by + 2), (cx + 2, by + 2)], fill=(70, 80, 95, 255))
        draw.polygon([(cx, 446), (cx - 46, 511), (cx - 14, 511)], fill=(*mix_rgb((tr, tg, tb), (255, 255, 255), 0.22), 255), outline=(*dark_seam, 220))
        draw.polygon([(cx, 446), (cx + 46, 511), (cx + 14, 511)], fill=(*mix_rgb((tr, tg, tb), (255, 255, 255), 0.22), 255), outline=(*dark_seam, 220))
        draw.rounded_rectangle([154, 246, 192, 314], radius=5, fill=(*mix_rgb((tr, tg, tb), (0, 0, 0), 0.12), 225), outline=(*light_seam, 195), width=2)
        draw.rectangle([162, 296, 168, 326], fill=(226, 232, 240, 255))

    elif oidx == 2:
        for qy in range(68, H - 30, 56):
            draw.line([(0, qy), (W, qy)], fill=(0, 0, 0, 85), width=3)
            draw.line([(0, qy + 3), (W, qy + 3)], fill=(255, 255, 255, 35), width=1)
        draw.polygon([(cx - 66, 30), (cx - 46, 182), (cx + 46, 182), (cx + 66, 30)], outline=(*dark_seam, 220), width=3)
        draw.rectangle([cx - 6, 26, cx + 6, 511], fill=(30, 34, 42, 255))
        for zy in range(30, 510, 6):
            zx = cx - 4 if (zy // 6) % 2 == 0 else cx + 1
            draw.rectangle([zx, zy, zx + 3, zy + 3], fill=(212, 220, 232, 245))
        draw.rounded_rectangle([cx - 7, 368, cx + 7, 394], radius=3, fill=(ar, ag, ab, 255), outline=(240, 244, 248, 255), width=2)
        for dx_s in (-22, 22):
            draw.line([(cx + dx_s, 511), (cx + dx_s, 384)], fill=(ar, ag, ab, 245), width=4)
            draw.rectangle([cx + dx_s - 3, 372, cx + dx_s + 3, 386], fill=(226, 232, 240, 255))

    elif oidx == 3:
        draw.rectangle([0, 286, W, 326], fill=(ar, ag, ab, 215))
        draw.rectangle([0, 334, W, 348], fill=(255, 255, 255, 145))
        draw.rectangle([cx - 5, 26, cx + 5, 511], fill=(24, 28, 36, 245))
        draw.line([(cx, 26), (cx, 511)], fill=(ar, ag, ab, 230), width=2)
        draw.rounded_rectangle([154, 356, 196, 382], radius=4, fill=(18, 22, 30, 245), outline=(ar, ag, ab, 245), width=2)

    elif oidx == 4:
        for px in range(8, W, 16):
            draw.line([(px, 0), (px, H)], fill=(255, 255, 255, 36), width=1)
        draw.polygon([(cx - 46, 511), (cx + 46, 511), (cx, 246)], fill=(242, 245, 250, 255))
        draw.polygon([(cx - 9, 504), (cx + 9, 504), (cx + 12, 286), (cx, 252), (cx - 12, 286)], fill=(ar, ag, ab, 250))
        lapel_col = mix_rgb((tr, tg, tb), (255, 255, 255), 0.16)
        draw.polygon([(cx - 48, 511), (cx - 72, 434), (cx - 56, 424), (cx - 64, 398), (cx, 242), (cx - 4, 242)], fill=(*lapel_col, 255), outline=(*dark_seam, 235), width=2)
        draw.polygon([(cx + 48, 511), (cx + 72, 434), (cx + 56, 424), (cx + 64, 398), (cx, 242), (cx + 4, 242)], fill=(*lapel_col, 255), outline=(*dark_seam, 235), width=2)
        draw.ellipse([cx - 56, 408, cx - 48, 416], fill=(ar, ag, ab, 255))
        draw.polygon([(156, 336), (172, 358), (188, 340), (192, 336)], fill=(ar, ag, ab, 245))
        draw.rectangle([152, 328, 196, 338], fill=(*dark_seam, 245))
        for by in (212, 146):
            draw.ellipse([cx - 6, by - 6, cx + 6, by + 6], fill=(ar, ag, ab, 255), outline=(30, 30, 36, 240), width=2)

    else:
        for hy in range(56, H, 88):
            draw.polygon([(0, hy), (W, hy + 44), (W, hy + 68), (0, hy + 24)], fill=(ar, ag, ab, 185))
            draw.line([(0, hy + 12), (W, hy + 56)], fill=(255, 255, 255, 190), width=3)
        draw.rectangle([cx - 9, 26, cx + 9, 511], fill=(20, 24, 32, 245), outline=(ar, ag, ab, 235), width=2)
        draw.rounded_rectangle([cx - 18, 318, cx + 18, 348], radius=4, fill=(36, 42, 54, 255), outline=(245, 208, 96, 255), width=2)

    # Woven Corporate Lanyard Neck Straps converging from collar (y=511) to badge clasp (x=106, y=256)
    strap_col = mix_rgb((ar, ag, ab), (25, 35, 55), 0.25)
    strap_edge = mix_rgb(strap_col, (255, 255, 255), 0.35)
    draw.line([(71, 511), (106, 258)], fill=(*strap_edge, 235), width=11)
    draw.line([(71, 511), (106, 258)], fill=(*strap_col, 255), width=7)
    draw.line([(185, 511), (106, 258)], fill=(*strap_edge, 235), width=11)
    draw.line([(185, 511), (106, 258)], fill=(*strap_col, 255), width=7)
    draw.rounded_rectangle([99, 248, 113, 268], radius=4, fill=(214, 222, 234, 255), outline=(71, 85, 105, 245), width=2)

    return img


def paint_pants_twill_256(pants_hex: str, cid: str, oidx: int) -> Image.Image:
    """Paints a crisp 256x256 tailored slacks/denim diagonal twill weave with side seams."""
    W, H = 256, 256
    pr, pg, pb = hex_rgb(pants_hex)
    rng = np.random.default_rng(ord(cid[-1]) * 53 + oidx * 17)
    yy = np.arange(H, dtype=np.float32)[:, None]
    xx = np.arange(W, dtype=np.float32)[None, :]
    twill = np.sin((xx * 1.8 + yy * 1.8)) * 4.5 + rng.normal(0.0, 2.6, size=(H, W))
    arr = np.stack(
        [np.clip(pr + twill, 0, 255), np.clip(pg + twill, 0, 255), np.clip(pb + twill, 0, 255)],
        axis=-1,
    ).astype(np.uint8)
    img = Image.fromarray(arr, mode="RGB")
    draw = ImageDraw.Draw(img, "RGBA")
    seam = mix_rgb((pr, pg, pb), (255, 255, 255), 0.14)
    draw.line([(12, 0), (12, H)], fill=(*seam, 140), width=2)
    draw.rectangle([0, H - 18, W, H], fill=(0, 0, 0, 55))
    return img


def upgrade_outfit_glb(cid: str, oidx: int) -> None:
    path = MODELS_DIR / "outfits" / f"{cid}_{oidx}.glb"
    top_hex, acc_hex, pants_hex = OUTFIT_COLORS[oidx][cid]
    doc = GlbDocument(path)

    fab_img = paint_outfit_fabric_512(cid, oidx, top_hex, acc_hex)
    badge_img = paint_id_badge_512(cid, oidx, acc_hex)
    pants_img = paint_pants_twill_256(pants_hex, cid, oidx)

    top_pbr_by_idx = {
        1: (0.74, 0.03),
        2: (0.62, 0.08),
        3: (0.56, 0.10),
        4: (0.48, 0.12),
        5: (0.38, 0.28),
    }
    acc_pbr_by_idx = {
        1: (0.40, 0.22),
        2: (0.76, 0.03),
        3: (0.22, 0.80),
        4: (0.32, 0.18),
        5: (0.42, 0.26),
    }

    top_rough, top_metal = top_pbr_by_idx[oidx]
    acc_rough, acc_metal = acc_pbr_by_idx[oidx]

    doc.set_material_texture("FabricTop", fab_img, roughness=top_rough, metallic=top_metal)
    doc.set_material_texture("IDBadge", badge_img, roughness=0.22, metallic=0.14)
    doc.set_material_texture("Pants", pants_img, roughness=0.76, metallic=0.03)
    doc.tune_material("Accessory", roughness=acc_rough, metallic=acc_metal)
    doc.tune_material("HandsSkin", roughness=0.52, metallic=0.02)

    u_ring = np.linspace(0.56, 0.94, 18, dtype=np.float32)[None, :]
    v_ring = np.linspace(0.0, 1.0, 3, dtype=np.float32)[:, None]
    sleeve_uvs = np.stack(
        [np.broadcast_to(u_ring, (3, 18)), np.broadcast_to(v_ring, (3, 18))],
        axis=-1,
    ).reshape(-1, 2)
    doc.write_mesh_uvs("LeftArm_Sleeve", sleeve_uvs)
    doc.write_mesh_uvs("RightArm_Sleeve", sleeve_uvs)

    doc.set_box_face_uvs(
        "LanyardBadge",
        {0: (0.0, 0.0, 1.0, 1.0), 1: (0.0, 0.0, 1.0, 1.0)},
        default_rect=(0.02, 0.30, 0.05, 0.70),
    )

    doc.save()


# ---------------------------------------------------------------------------
# Entrypoint
# ---------------------------------------------------------------------------
def main() -> None:
    upgrade_laptop_glb(MODELS_DIR / "props" / "laptop.glb")
    upgrade_phone_glb(MODELS_DIR / "props" / "phone.glb")

    char_ids = ["m1", "f1", "m2", "m3", "m4", "f2", "f3", "f4"]
    for cid in char_ids:
        upgrade_character_head_glb(cid)
        for oidx in range(1, 6):
            upgrade_outfit_glb(cid, oidx)

    all_glbs = sorted(MODELS_DIR.rglob("*.glb"))
    total_kb = sum(p.stat().st_size for p in all_glbs) / 1024.0
    print(f"Upgraded {len(all_glbs)} binary .glb 3D assets ({total_kb:,.1f} KB total):")
    print(f"  - props/laptop.glb : {(MODELS_DIR / 'props' / 'laptop.glb').stat().st_size:,} bytes")
    print(f"  - props/phone.glb  : {(MODELS_DIR / 'props' / 'phone.glb').stat().st_size:,} bytes")
    print(f"  - chars/*.glb (8)  : {sum((MODELS_DIR / 'chars' / f'{c}_base.glb').stat().st_size for c in char_ids):,} bytes")
    print(f"  - outfits/*.glb(40): {sum(p.stat().st_size for p in (MODELS_DIR / 'outfits').glob('*.glb')):,} bytes")


if __name__ == "__main__":
    main()
