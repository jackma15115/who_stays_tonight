#!/usr/bin/env python3
"""
Overtime Liars (凌晨甩锅局) — Blender 3.4 Photorealistic Human Character, Tailored Outfit
& Prop Sculpting Pipeline (Round 3 Chief Art Director Anatomical & Tabletop Overhaul).

Generates all 50 binary glTF 2.0 (.glb) assets with 100% embedded `image/png` PBR maps:
  - 8 character heads (`client/public/models/chars/{m1..f4}_base.glb`)
    * True slender human neck (~59% head width) & deep ~5.8cm horizontal submental chin-to-neck undercut
    * Prominent 5.8cm 3D human ears (helix rim, antihelix, recessed concha bowl, tragus & lobe)
    * Zero scalp poke-through 360° volumetric hair + sleek layered flat-ribbon bangs on `f4`
  - 40 tailored seated outfits (`client/public/models/outfits/{m1..f4}_{1..5}.glb`)
    * Articulated `HeadMount`, `LeftArm`, and `RightArm` nodes
    * Sharp jointed 96° elbows with cubital fabric folds & planar 5-finger hands resting flush on `y=0.822m` walnut table rim
    * Forehead-pushed 3D quilted sleep mask parented to `HeadMount` (`_2`), sleek flat-swiveled graphite studio ANC headphones (`_3`),
      folded dress-shirt collar & notched suit lapels (`_4`), and soft deltoid-draped fleece overtime throw blanket (`_5`)
  - 2 office overtime props (`client/public/models/props/{laptop,phone}.glb`)
"""

from __future__ import annotations

import io
import json
import math
import pathlib
import struct
import subprocess
import sys
from typing import Any

PROJECT_ROOT = pathlib.Path(__file__).resolve().parent.parent
MODELS_DIR = PROJECT_ROOT / "client" / "public" / "models"
TEX_FACES_DIR = PROJECT_ROOT / "client" / "public" / "textures" / "faces"
TEX_PBR_DIR = PROJECT_ROOT / "client" / "public" / "textures" / "pbr"
CACHE_DIR = pathlib.Path("/tmp/blender_tex_cache")

CHARACTERS: list[dict[str, Any]] = [
    {"id": "char_m1", "short": "m1", "gender": "male",   "skinTone": "#e2b89b", "hairColor": "#1f1c1a", "hairStyle": "messy"},
    {"id": "char_f1", "short": "f1", "gender": "female", "skinTone": "#ebcab2", "hairColor": "#29201c", "hairStyle": "ponytail"},
    {"id": "char_m2", "short": "m2", "gender": "male",   "skinTone": "#d7a98c", "hairColor": "#2c2623", "hairStyle": "parted"},
    {"id": "char_m3", "short": "m3", "gender": "male",   "skinTone": "#dfb294", "hairColor": "#3a3532", "hairStyle": "receding"},
    {"id": "char_m4", "short": "m4", "gender": "male",   "skinTone": "#e8c1a6", "hairColor": "#3d2c20", "hairStyle": "short"},
    {"id": "char_f2", "short": "f2", "gender": "female", "skinTone": "#efd0ba", "hairColor": "#231815", "hairStyle": "bob"},
    {"id": "char_f3", "short": "f3", "gender": "female", "skinTone": "#e5bfa5", "hairColor": "#1a1718", "hairStyle": "bun"},
    {"id": "char_f4", "short": "f4", "gender": "female", "skinTone": "#f1d4be", "hairColor": "#4a3126", "hairStyle": "twintail"},
]

OUTFIT_PALETTES: dict[int, dict[str, Any]] = {
    1: {
        "accessory": "lanyard",
        "chars": {
            "m1": {"top": "#385170", "acc": "#9fd3c7", "pants": "#222831", "fabric": "plaid",  "rolled": True},
            "f1": {"top": "#cfd8dc", "acc": "#455a64", "pants": "#263238", "fabric": "oxford", "rolled": True},
            "m2": {"top": "#2e4057", "acc": "#d4a373", "pants": "#1b2430", "fabric": "oxford", "rolled": True},
            "m3": {"top": "#3e424b", "acc": "#7c8496", "pants": "#1f2229", "fabric": "knit",   "rolled": False},
            "m4": {"top": "#4a5d4e", "acc": "#c9b79c", "pants": "#252926", "fabric": "oxford", "rolled": True},
            "f2": {"top": "#2c2c34", "acc": "#b56576", "pants": "#1e1e24", "fabric": "wool",   "rolled": False},
            "f3": {"top": "#3b4d61", "acc": "#e0a458", "pants": "#202a36", "fabric": "wool",   "rolled": False},
            "f4": {"top": "#6b705c", "acc": "#ddbea9", "pants": "#2b2d26", "fabric": "knit",   "rolled": True},
        },
    },
    2: {
        "accessory": "eyemask",
        "chars": {
            "m1": {"top": "#2b2d42", "acc": "#ef233c", "pants": "#1a1b26", "fabric": "knit",   "rolled": False},
            "f1": {"top": "#6d597a", "acc": "#eaac8b", "pants": "#25202b", "fabric": "knit",   "rolled": False},
            "m2": {"top": "#432818", "acc": "#bb9457", "pants": "#241811", "fabric": "wool",   "rolled": True},
            "m3": {"top": "#1d3557", "acc": "#a8dadc", "pants": "#141e2e", "fabric": "oxford", "rolled": False},
            "m4": {"top": "#5f506b", "acc": "#b8a9c9", "pants": "#26212c", "fabric": "knit",   "rolled": False},
            "f2": {"top": "#7f5539", "acc": "#ddb892", "pants": "#2c221b", "fabric": "oxford", "rolled": False},
            "f3": {"top": "#2f3e46", "acc": "#84a98c", "pants": "#1b2429", "fabric": "wool",   "rolled": False},
            "f4": {"top": "#3d5a80", "acc": "#ee6c4d", "pants": "#1e2b3d", "fabric": "oxford", "rolled": False},
        },
    },
    3: {
        "accessory": "headphones",
        "chars": {
            "m1": {"top": "#4a4e69", "acc": "#f2e9e4", "pants": "#22223b", "fabric": "knit",   "rolled": False},
            "f1": {"top": "#52796f", "acc": "#cad2c5", "pants": "#22332f", "fabric": "knit",   "rolled": False},
            "m2": {"top": "#bc4749", "acc": "#f2e8cf", "pants": "#2a2424", "fabric": "oxford", "rolled": False},
            "m3": {"top": "#343a40", "acc": "#00f5d4", "pants": "#1c1f22", "fabric": "knit",   "rolled": True},
            "m4": {"top": "#3d405b", "acc": "#f2cc8f", "pants": "#1f2130", "fabric": "wool",   "rolled": False},
            "f2": {"top": "#9c6644", "acc": "#ede0d4", "pants": "#2e221a", "fabric": "knit",   "rolled": True},
            "f3": {"top": "#495057", "acc": "#ff9f1c", "pants": "#212529", "fabric": "knit",   "rolled": False},
            "f4": {"top": "#5e548e", "acc": "#e0b1cb", "pants": "#231942", "fabric": "knit",   "rolled": False},
        },
    },
    4: {
        "accessory": "tie",
        "chars": {
            "m1": {"top": "#1b263b", "acc": "#e0e1dd", "pants": "#0d1b2a", "fabric": "wool",   "rolled": False},
            "f1": {"top": "#3c096c", "acc": "#ff9e00", "pants": "#1d0833", "fabric": "wool",   "rolled": False},
            "m2": {"top": "#242423", "acc": "#f5cb5c", "pants": "#141414", "fabric": "wool",   "rolled": False},
            "m3": {"top": "#161a1d", "acc": "#b1a7a6", "pants": "#0b090a", "fabric": "knit",   "rolled": False},
            "m4": {"top": "#2b2d42", "acc": "#8d99ae", "pants": "#161722", "fabric": "wool",   "rolled": False},
            "f2": {"top": "#590d22", "acc": "#ffb3c1", "pants": "#2b0711", "fabric": "wool",   "rolled": False},
            "f3": {"top": "#14213d", "acc": "#fca311", "pants": "#0a1120", "fabric": "wool",   "rolled": False},
            "f4": {"top": "#283618", "acc": "#dda15e", "pants": "#18210f", "fabric": "wool",   "rolled": False},
        },
    },
    5: {
        "accessory": "blanket",
        "chars": {
            "m1": {"top": "#9b2226", "acc": "#ee9b00", "pants": "#261415", "fabric": "wool",   "rolled": False},
            "f1": {"top": "#6c584c", "acc": "#f0ead2", "pants": "#2b231f", "fabric": "wool",   "rolled": False},
            "m2": {"top": "#b08900", "acc": "#fff3b0", "pants": "#2b2200", "fabric": "wool",   "rolled": False},
            "m3": {"top": "#ca6702", "acc": "#e9d8a6", "pants": "#2b1b0a", "fabric": "oxford", "rolled": False},
            "m4": {"top": "#005f73", "acc": "#94d2bd", "pants": "#0a252b", "fabric": "plaid",  "rolled": True},
            "f2": {"top": "#7209b7", "acc": "#4cc9f0", "pants": "#210636", "fabric": "wool",   "rolled": False},
            "f3": {"top": "#003566", "acc": "#ffd60a", "pants": "#001d3d", "fabric": "oxford", "rolled": False},
            "f4": {"top": "#52b788", "acc": "#d8f3dc", "pants": "#1b4332", "fabric": "oxford", "rolled": False},
        },
    },
}


def hex_to_rgb(h: str) -> tuple[float, float, float]:
    s = h.lstrip("#")
    return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))


# ===========================================================================
# PHASE 1: Host Python Texture Atlas Pre-Baking (512px Faces, 256px Fabrics)
# ===========================================================================

def prepare_all_png_textures() -> None:
    import numpy as np
    from PIL import Image, ImageDraw, ImageFilter

    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    landmarks = json.loads((TEX_FACES_DIR / "landmarks_meta.json").read_text(encoding="utf-8"))

    def load_np(path: pathlib.Path, size: tuple[int, int] | None = None) -> np.ndarray:
        im = Image.open(path).convert("RGB")
        if size is not None and im.size != size:
            im = im.resize(size, Image.Resampling.LANCZOS)
        return np.array(im, dtype=np.float32)

    def load_gray_np(path: pathlib.Path, size: tuple[int, int]) -> np.ndarray:
        im = Image.open(path).convert("L")
        if im.size != size:
            im = im.resize(size, Image.Resampling.LANCZOS)
        return np.array(im, dtype=np.float32)

    def tint_weave(weave_rgb: np.ndarray, target_rgb: tuple[float, float, float], contrast: float = 1.0, floor_val: float = 18.0) -> np.ndarray:
        luma = 0.299 * weave_rgb[:, :, 0] + 0.587 * weave_rgb[:, :, 1] + 0.114 * weave_rgb[:, :, 2]
        mean_l = max(8.0, float(np.mean(luma)))
        ratio = 1.0 + ((luma / mean_l) - 1.0) * contrast
        ratio = np.clip(ratio, 0.54, 1.48)[:, :, None]
        tgt = np.array(target_rgb, dtype=np.float32)[None, None, :]
        tgt = np.maximum(tgt, floor_val)
        return np.clip(tgt * ratio, 0, 255).astype(np.uint8)

    # 1. Character Face (512x512) & Hair (256x256) PNG sets
    hair_alb_src = load_np(TEX_PBR_DIR / "hair_strands_albedo.jpg", (256, 256))
    hair_nrm_src = load_np(TEX_PBR_DIR / "hair_strands_normal.png", (128, 128)).astype(np.uint8)
    hair_rgh_src = load_gray_np(TEX_PBR_DIR / "hair_strands_roughness.jpg", (128, 128)).astype(np.uint8)
    Image.fromarray(hair_nrm_src).save(CACHE_DIR / "hair_normal.png", format="PNG", optimize=True, compress_level=9)
    Image.fromarray(hair_rgh_src).save(CACHE_DIR / "hair_roughness.png", format="PNG", optimize=True, compress_level=9)

    skin_tile_512 = load_np(TEX_PBR_DIR / "skin_pores_albedo.jpg", (512, 512))
    skin_nrm_256 = load_np(TEX_PBR_DIR / "skin_pores_normal.png", (256, 256))

    for ch in CHARACTERS:
        cid = ch["short"]
        skin_rgb = tuple(landmarks[cid]["base_skin_rgb"])
        falb = load_np(TEX_FACES_DIR / f"{cid}_face_albedo.png", (512, 512))
        sub_patch = Image.fromarray(falb.astype(np.uint8))
        blurred = np.array(sub_patch.filter(ImageFilter.GaussianBlur(radius=5)), dtype=np.float32)
        yy, xx = np.mgrid[0:512, 0:512].astype(np.float32)
        band_m = np.exp(-((yy - 392.0) / 8.5) ** 2) * np.exp(-((xx - 256.0) / 56.0) ** 2)
        falb_clean = falb * (1.0 - 0.82 * band_m[:, :, None]) + blurred * (0.82 * band_m[:, :, None])

        # Clean delit pore-skin neck blend below chin (yy >= 404 -> v <= 0.21) so zero portrait collar/chin line appears on neck!
        clean_neck_skin = tint_weave(skin_tile_512, skin_rgb, contrast=0.55).astype(np.float32)
        neck_blend = np.clip((yy - 402.0) / 26.0, 0.0, 1.0)[:, :, None]
        falb_clean = falb_clean * (1.0 - 0.88 * neck_blend) + clean_neck_skin * (0.88 * neck_blend)

        # Dedicated shaded inner-ear concha swatch at top-left [0:32, 0:32] (u=0.0..0.06, v=0.94..1.0)
        concha_rgb = (max(24.0, skin_rgb[0] * 0.62), max(18.0, skin_rgb[1] * 0.54), max(16.0, skin_rgb[2] * 0.52))
        falb_clean[0:32, 0:32] = tint_weave(skin_tile_512[0:32, 0:32], concha_rgb, contrast=0.45).astype(np.float32)

        Image.fromarray(np.clip(falb_clean, 0, 255).astype(np.uint8)).save(
            CACHE_DIR / f"{cid}_face_albedo.png", format="PNG", optimize=True, compress_level=9
        )

        fnrm = load_np(TEX_FACES_DIR / f"{cid}_face_normal.png", (256, 256))
        yy_n, _ = np.mgrid[0:256, 0:256].astype(np.float32)
        n_blend = np.clip((yy_n - 198.0) / 16.0, 0.0, 1.0)[:, :, None]
        gentle_pore_nrm = np.clip(128.0 + (skin_nrm_256 - 128.0) * 0.35, 0, 255)
        gentle_pore_nrm[:, :, 2] = 250.0
        fnrm_clean = np.clip(fnrm * (1.0 - n_blend) + gentle_pore_nrm * n_blend, 0, 255).astype(np.uint8)
        Image.fromarray(fnrm_clean).save(CACHE_DIR / f"{cid}_face_normal.png", format="PNG", optimize=True, compress_level=9)

        frgh = load_gray_np(TEX_FACES_DIR / f"{cid}_face_roughness.png", (256, 256)).astype(np.uint8)
        Image.fromarray(frgh).save(CACHE_DIR / f"{cid}_face_roughness.png", format="PNG", optimize=True, compress_level=9)

        hrgb = hex_to_rgb(ch["hairColor"])
        hrgb_lifted = (min(255, hrgb[0] * 1.18 + 8), min(255, hrgb[1] * 1.18 + 7), min(255, hrgb[2] * 1.18 + 7))
        halb = tint_weave(hair_alb_src, hrgb_lifted, contrast=1.32)
        # Top-right 48x48 swatch -> sleek dark gunmetal titanium for glasses / hairpins / hair-ties
        halb[0:48, 208:256] = np.array([56, 62, 74], dtype=np.uint8)
        Image.fromarray(halb).save(CACHE_DIR / f"{cid}_hair_albedo.png", format="PNG", optimize=True, compress_level=9)

    # 2. Preload Fabric Weaves + Quilted Sleep Mask Satin + Inner Dark Knit for 40 Outfit 256x256 Atlases
    weaves_alb: dict[str, np.ndarray] = {}
    weaves_nrm: dict[str, np.ndarray] = {}
    weaves_rgh: dict[str, np.ndarray] = {}
    for wname in ("wool", "oxford", "knit", "plaid"):
        weaves_alb[wname] = load_np(TEX_PBR_DIR / f"fabric_{wname}_albedo.jpg", (128, 128))
        weaves_nrm[wname] = load_np(TEX_PBR_DIR / f"fabric_{wname}_normal.png", (128, 128))
        weaves_rgh[wname] = load_gray_np(TEX_PBR_DIR / f"fabric_{wname}_roughness.jpg", (64, 64))

    skin_alb_128 = load_np(TEX_PBR_DIR / "skin_pores_albedo.jpg", (96, 64))
    skin_nrm_128 = load_np(TEX_PBR_DIR / "skin_pores_normal.png", (96, 64))
    skin_rgh_64 = load_gray_np(TEX_PBR_DIR / "skin_pores_roughness.jpg", (48, 32))

    leather_alb_128 = load_np(TEX_PBR_DIR / "dark_leather_albedo.jpg", (64, 128))
    leather_nrm_128 = load_np(TEX_PBR_DIR / "dark_leather_normal.png", (64, 128))
    leather_rgh_64 = load_gray_np(TEX_PBR_DIR / "dark_leather_roughness.jpg", (32, 64))

    metal_alb_128 = load_np(TEX_PBR_DIR / "brushed_metal_albedo.jpg", (128, 128))
    metal_nrm_128 = load_np(TEX_PBR_DIR / "brushed_metal_normal.png", (128, 128))
    metal_rgh_64 = load_gray_np(TEX_PBR_DIR / "brushed_metal_roughness.jpg", (64, 64))

    # Procedural ID Badge (64x64)
    badge_im = Image.new("RGB", (64, 64), (238, 243, 249))
    bdr = ImageDraw.Draw(badge_im)
    bdr.rectangle([0, 0, 63, 14], fill=(24, 52, 86))
    bdr.rectangle([7, 20, 27, 43], fill=(182, 196, 212))
    bdr.ellipse([12, 23, 22, 33], fill=(95, 112, 132))
    bdr.pieslice([8, 32, 26, 48], 180, 360, fill=(75, 92, 112))
    bdr.rectangle([31, 22, 57, 26], fill=(38, 52, 72))
    bdr.rectangle([31, 29, 52, 32], fill=(110, 126, 145))
    bdr.rectangle([31, 35, 48, 38], fill=(220, 58, 58))
    for bx in range(8, 56, 3):
        bdr.rectangle([bx, 49, bx + 1, 58], fill=(28, 34, 44))
    badge_np = np.array(badge_im, dtype=np.uint8)
    flat_nrm_64 = np.full((64, 64, 3), [128, 128, 255], dtype=np.uint8)

    # Procedural Quilted Midnight-Indigo Sleep Mask Satin Tile (64x64)
    qy, qx = np.mgrid[0:64, 0:64].astype(np.float32)
    u_d1 = (qx + qy) * (math.pi / 10.0)
    u_d2 = (qx - qy) * (math.pi / 10.0)
    puff = np.abs(np.sin(u_d1)) * np.abs(np.sin(u_d2))
    stitch = np.exp(-((np.sin(u_d1) ** 2) / 0.035)) + np.exp(-((np.sin(u_d2) ** 2) / 0.035))
    stitch = np.clip(stitch, 0.0, 1.0)
    quilt_alb = np.zeros((64, 64, 3), dtype=np.uint8)
    quilt_alb[:, :, 0] = np.clip(22.0 + 18.0 * puff - 9.0 * stitch, 10, 56).astype(np.uint8)
    quilt_alb[:, :, 1] = np.clip(32.0 + 24.0 * puff - 11.0 * stitch, 14, 74).astype(np.uint8)
    quilt_alb[:, :, 2] = np.clip(58.0 + 34.0 * puff - 15.0 * stitch, 26, 112).astype(np.uint8)

    gx_q = np.cos(u_d1) * np.sign(np.sin(u_d1) + 1e-5) * np.abs(np.sin(u_d2)) + np.cos(u_d2) * np.sign(np.sin(u_d2) + 1e-5) * np.abs(np.sin(u_d1))
    gy_q = np.cos(u_d1) * np.sign(np.sin(u_d1) + 1e-5) * np.abs(np.sin(u_d2)) - np.cos(u_d2) * np.sign(np.sin(u_d2) + 1e-5) * np.abs(np.sin(u_d1))
    quilt_nrm = np.zeros((64, 64, 3), dtype=np.uint8)
    quilt_nrm[:, :, 0] = np.clip(128.0 - 38.0 * gx_q, 40, 216).astype(np.uint8)
    quilt_nrm[:, :, 1] = np.clip(128.0 + 38.0 * gy_q, 40, 216).astype(np.uint8)
    quilt_nrm[:, :, 2] = 238
    quilt_rgh_32 = np.clip(82.0 + 55.0 * stitch[::2, ::2], 70, 160).astype(np.uint8)

    for ch in CHARACTERS:
        cid = ch["short"]
        skin_rgb = tuple(landmarks[cid]["base_skin_rgb"])
        skin_tinted = tint_weave(skin_alb_128, skin_rgb, contrast=0.68)

        for idx in range(1, 6):
            p = OUTFIT_PALETTES[idx]["chars"][cid]
            fname = p["fabric"]
            top_rgb = hex_to_rgb(p["top"])
            acc_rgb = hex_to_rgb(p["acc"])
            pants_rgb = hex_to_rgb(p["pants"])

            alb_atlas = np.zeros((256, 256, 3), dtype=np.uint8)
            nrm_atlas = np.full((256, 256, 3), [128, 128, 255], dtype=np.uint8)
            rgh_atlas = np.full((128, 128), 175, dtype=np.uint8)

            # [0:128, 0:128] -> UV_TOP (v=0.5..1.0, u=0.0..0.5)
            top_ctr = 1.24 if fname == "plaid" else 1.06
            alb_atlas[0:128, 0:128] = tint_weave(weaves_alb[fname], top_rgb, contrast=top_ctr)
            nrm_atlas[0:128, 0:128] = weaves_nrm[fname].astype(np.uint8)
            rgh_atlas[0:64, 0:64] = np.clip(weaves_rgh[fname] * 1.04, 92, 238).astype(np.uint8)

            # [0:128, 128:192] -> UV_ACCENT (v=0.5..1.0, u=0.5..0.75)
            acc_weave = "oxford" if idx in (1, 4) else "knit"
            alb_atlas[0:128, 128:192] = tint_weave(weaves_alb[acc_weave][:, :64], acc_rgb, contrast=0.95)
            nrm_atlas[0:128, 128:192] = weaves_nrm[acc_weave][:, :64].astype(np.uint8)
            rgh_atlas[0:64, 64:96] = np.clip(weaves_rgh[acc_weave][:, :32] * 0.92, 68, 220).astype(np.uint8)

            # [0:64, 192:256] -> UV_BADGE (v=0.75..1.0, u=0.75..1.0)
            alb_atlas[0:64, 192:256] = badge_np
            nrm_atlas[0:64, 192:256] = flat_nrm_64
            rgh_atlas[0:32, 96:128] = 68

            # [64:128, 192:256] -> UV_SHIRT_W (v=0.5..0.75, u=0.75..1.0)
            alb_atlas[64:128, 192:256] = tint_weave(weaves_alb["oxford"][:64, :64], (234, 238, 244), contrast=0.75)
            nrm_atlas[64:128, 192:256] = weaves_nrm["oxford"][:64, :64].astype(np.uint8)
            rgh_atlas[32:64, 96:128] = 168

            # [128:256, 0:64] -> UV_PANTS (v=0.0..0.5, u=0.0..0.25)
            alb_atlas[128:256, 0:64] = tint_weave(weaves_alb["wool"][:, :64], pants_rgb, contrast=1.05)
            nrm_atlas[128:256, 0:64] = weaves_nrm["wool"][:, :64].astype(np.uint8)
            rgh_atlas[64:128, 0:32] = np.clip(weaves_rgh["wool"][:, :32] * 1.02, 110, 235).astype(np.uint8)

            # [128:256, 64:128] -> UV_LEATHER (v=0.0..0.5, u=0.25..0.5) -> sleek dark graphite leather/anodized ANC cups
            alb_atlas[128:256, 64:128] = tint_weave(leather_alb_128, (36, 38, 45), contrast=0.90, floor_val=14.0)
            nrm_atlas[128:256, 64:128] = leather_nrm_128.astype(np.uint8)
            rgh_atlas[64:128, 32:64] = np.clip(leather_rgh_64 * 0.76, 62, 150).astype(np.uint8)

            # [128:192, 128:224] -> UV_SKIN (v=0.25..0.5, u=0.5..0.875)
            alb_atlas[128:192, 128:224] = skin_tinted
            nrm_atlas[128:192, 128:224] = skin_nrm_128.astype(np.uint8)
            rgh_atlas[64:96, 64:112] = np.clip(skin_rgh_64, 108, 175).astype(np.uint8)

            # [128:192, 224:256] -> UV_METAL (v=0.25..0.5, u=0.875..1.0)
            alb_atlas[128:192, 224:256] = tint_weave(metal_alb_128[:64, :32], (182, 190, 204), contrast=0.9)
            nrm_atlas[128:192, 224:256] = metal_nrm_128[:64, :32].astype(np.uint8)
            rgh_atlas[64:96, 112:128] = 56

            # [192:256, 128:192] -> UV_SLEEP_MASK (v=0.0..0.25, u=0.5..0.75)
            alb_atlas[192:256, 128:192] = quilt_alb
            nrm_atlas[192:256, 128:192] = quilt_nrm
            rgh_atlas[96:128, 64:96] = quilt_rgh_32

            # [192:256, 192:256] -> UV_INNER_DARK (v=0.0..0.25, u=0.75..1.0)
            if idx == 5:
                inner_rgb = (
                    max(22.0, min(62.0, top_rgb[0] * 0.30 + 15.0)),
                    max(24.0, min(66.0, top_rgb[1] * 0.30 + 17.0)),
                    max(28.0, min(74.0, top_rgb[2] * 0.30 + 21.0)),
                )
            else:
                inner_rgb = (
                    max(12.0, top_rgb[0] * 0.25),
                    max(12.0, top_rgb[1] * 0.25),
                    max(15.0, top_rgb[2] * 0.27),
                )
            alb_atlas[192:256, 192:256] = tint_weave(weaves_alb["knit"][:64, :64], inner_rgb, contrast=0.95, floor_val=10.0)
            nrm_atlas[192:256, 192:256] = weaves_nrm["knit"][:64, :64].astype(np.uint8)
            rgh_atlas[96:128, 96:128] = 212

            Image.fromarray(alb_atlas).save(
                CACHE_DIR / f"outfit_{cid}_{idx}_albedo.png", format="PNG", optimize=True, compress_level=9
            )
            Image.fromarray(nrm_atlas).resize((192, 192), Image.Resampling.BILINEAR).save(
                CACHE_DIR / f"outfit_{cid}_{idx}_normal.png", format="PNG", optimize=True, compress_level=9
            )
            Image.fromarray(rgh_atlas).save(
                CACHE_DIR / f"outfit_{cid}_{idx}_roughness.png", format="PNG", optimize=True, compress_level=9
            )

    _prepare_prop_textures(metal_alb_128, metal_nrm_128, metal_rgh_64, tint_weave)


def _prepare_prop_textures(metal_alb: Any, metal_nrm: Any, metal_rgh: Any, tint_weave: Any) -> None:
    import numpy as np
    from PIL import Image, ImageDraw

    lap_im = Image.new("RGB", (512, 512), (18, 22, 30))
    dr = ImageDraw.Draw(lap_im)
    dr.rectangle([0, 0, 511, 255], fill=(14, 17, 26))
    dr.rectangle([16, 14, 496, 62], fill=(185, 28, 28))
    dr.rectangle([24, 22, 92, 54], fill=(254, 242, 242))
    dr.text((34, 32), "P0 ALERT", fill=(153, 27, 27))
    dr.text((108, 25), "502 BAD GATEWAY // PROD-API-GW", fill=(255, 245, 245))
    dr.text((108, 42), "02:47:19 UTC+8  ERR_RATE: 48.7%  PODS: 0/12", fill=(254, 202, 202))
    dr.rectangle([16, 72, 310, 242], fill=(20, 25, 36), outline=(56, 68, 90))
    trace_cols = [(248, 113, 113), (251, 191, 36), (56, 189, 248), (192, 132, 252), (248, 113, 113), (74, 222, 128)]
    for li in range(8):
        yy = 84 + li * 18
        col = trace_cols[li % len(trace_cols)]
        w_line = 150 + ((li * 53) % 115)
        dr.rectangle([28, yy, 28 + w_line, yy + 7], fill=col)
    dr.rectangle([322, 72, 496, 242], fill=(24, 18, 26), outline=(153, 27, 27))
    pts = [(334, 215), (356, 210), (378, 204), (400, 185), (422, 130), (444, 98), (466, 92), (484, 88)]
    dr.line(pts, fill=(239, 68, 68), width=4)

    dr.rectangle([256, 256, 511, 511], fill=(28, 31, 38))
    for row in range(6):
        ky = 272 + row * 36
        kh = 28
        if row < 5:
            kw = 13
            for col_i in range(14):
                kx = 268 + col_i * 16
                dr.rectangle([kx, ky, kx + kw, ky + kh], fill=(18, 20, 26), outline=(145, 175, 215))
        else:
            cur_x = 268
            for w_key in (22, 22, 24, 86, 24, 22, 22):
                dr.rectangle([cur_x, ky, cur_x + w_key - 3, ky + kh], fill=(18, 20, 26), outline=(145, 175, 215))
                cur_x += w_key

    metal_256 = np.array(Image.fromarray(metal_alb.astype(np.uint8)).resize((256, 256), Image.Resampling.BILINEAR), dtype=np.float32)
    metal_nrm_256 = np.array(Image.fromarray(metal_nrm.astype(np.uint8)).resize((256, 256), Image.Resampling.BILINEAR), dtype=np.uint8)
    metal_rgh_128 = np.array(Image.fromarray(metal_rgh.astype(np.uint8)).resize((128, 128), Image.Resampling.BILINEAR), dtype=np.float32)

    lap_np = np.array(lap_im, dtype=np.uint8)
    lap_np[256:512, 0:256] = tint_weave(metal_256, (96, 102, 114), contrast=0.85)
    lap_nrm = np.full((512, 512, 3), [128, 128, 255], dtype=np.uint8)
    lap_nrm[256:512, 0:256] = metal_nrm_256
    lap_rgh = np.full((256, 256), 36, dtype=np.uint8)
    lap_rgh[128:256, 0:128] = np.clip(metal_rgh_128 * 0.9, 55, 115).astype(np.uint8)
    lap_rgh[128:256, 128:256] = 135
    lap_emi = np.zeros((512, 512, 3), dtype=np.uint8)
    lap_emi[0:256, 0:512] = lap_np[0:256, 0:512]

    Image.fromarray(lap_np).resize((384, 384), Image.Resampling.LANCZOS).save(CACHE_DIR / "prop_laptop_albedo.png", format="PNG", optimize=True, compress_level=9)
    Image.fromarray(lap_nrm).resize((256, 256), Image.Resampling.BILINEAR).save(CACHE_DIR / "prop_laptop_normal.png", format="PNG", optimize=True, compress_level=9)
    Image.fromarray(lap_rgh).resize((128, 128), Image.Resampling.BILINEAR).save(CACHE_DIR / "prop_laptop_roughness.png", format="PNG", optimize=True, compress_level=9)
    Image.fromarray(lap_emi).resize((384, 384), Image.Resampling.LANCZOS).save(CACHE_DIR / "prop_laptop_emissive.png", format="PNG", optimize=True, compress_level=9)

    ph_im = Image.new("RGB", (512, 512), (16, 24, 42))
    pdr = ImageDraw.Draw(ph_im)
    pdr.rectangle([0, 0, 255, 511], fill=(12, 19, 36))
    pdr.rounded_rectangle([88, 14, 168, 30], radius=8, fill=(4, 6, 10))
    pdr.text((86, 48), "02 : 47", fill=(241, 245, 249))
    pdr.text((76, 70), "URGENT // 7 UNREAD", fill=(248, 113, 113))
    card_colors = [
        ((153, 27, 27), (254, 226, 226)),
        ((30, 58, 138), (219, 234, 254)),
        ((153, 27, 27), (254, 226, 226)),
        ((30, 41, 59),  (226, 232, 240)),
        ((124, 45, 18), (255, 237, 213)),
        ((30, 41, 59),  (226, 232, 240)),
        ((153, 27, 27), (254, 226, 226)),
    ]
    for ci, (bg_c, fg_c) in enumerate(card_colors):
        cy = 96 + ci * 54
        pdr.rounded_rectangle([14, cy, 242, cy + 44], radius=9, fill=bg_c)
        pdr.ellipse([22, cy + 10, 44, cy + 32], fill=fg_c)
        pdr.rectangle([52, cy + 11, 178, cy + 18], fill=fg_c)
        pdr.rectangle([52, cy + 25, 224, cy + 31], fill=(203, 213, 225))

    ph_np = np.array(ph_im, dtype=np.uint8)
    ph_np[0:256, 256:512] = tint_weave(metal_256, (62, 68, 78), contrast=0.85)
    ph_np[256:512, 256:512] = tint_weave(metal_256, (34, 38, 46), contrast=0.85)
    ph_nrm = np.full((512, 512, 3), [128, 128, 255], dtype=np.uint8)
    ph_nrm[0:256, 256:512] = metal_nrm_256
    ph_rgh = np.full((256, 256), 28, dtype=np.uint8)
    ph_rgh[:, 128:256] = 68
    ph_emi = np.zeros((512, 512, 3), dtype=np.uint8)
    ph_emi[:, 0:256] = ph_np[:, 0:256]

    Image.fromarray(ph_np).resize((384, 384), Image.Resampling.LANCZOS).save(CACHE_DIR / "prop_phone_albedo.png", format="PNG", optimize=True, compress_level=9)
    Image.fromarray(ph_nrm).resize((256, 256), Image.Resampling.BILINEAR).save(CACHE_DIR / "prop_phone_normal.png", format="PNG", optimize=True, compress_level=9)
    Image.fromarray(ph_rgh).resize((128, 128), Image.Resampling.BILINEAR).save(CACHE_DIR / "prop_phone_roughness.png", format="PNG", optimize=True, compress_level=9)
    Image.fromarray(ph_emi).resize((384, 384), Image.Resampling.LANCZOS).save(CACHE_DIR / "prop_phone_emissive.png", format="PNG", optimize=True, compress_level=9)


def optimize_glb_embedded_pngs(glb_path: pathlib.Path, quantize_albedo: bool = True) -> None:
    from PIL import Image

    data = glb_path.read_bytes()
    magic, version, total_len = struct.unpack_from("<III", data, 0)
    if magic != 0x46546C67 or version != 2:
        return

    j_len, j_type = struct.unpack_from("<II", data, 12)
    json_obj = json.loads(data[20 : 20 + j_len].decode("utf-8"))
    b_off = 20 + j_len
    b_len, b_type = struct.unpack_from("<II", data, b_off)
    bin_data = data[b_off + 8 : b_off + 8 + b_len]

    textures = json_obj.get("textures", [])
    images = json_obj.get("images", [])
    bvs = json_obj.get("bufferViews", [])
    if not images or not bvs:
        return

    normal_img_indices: set[int] = set()
    face_albedo_indices: set[int] = set()
    for mat in json_obj.get("materials", []):
        nt = mat.get("normalTexture")
        if isinstance(nt, dict) and "index" in nt:
            ti = nt["index"]
            if 0 <= ti < len(textures) and "source" in textures[ti]:
                normal_img_indices.add(textures[ti]["source"])
        if not quantize_albedo and "SkinFace" in mat.get("name", ""):
            pbr = mat.get("pbrMetallicRoughness", {})
            bct = pbr.get("baseColorTexture")
            if isinstance(bct, dict) and "index" in bct:
                ti = bct["index"]
                if 0 <= ti < len(textures) and "source" in textures[ti]:
                    face_albedo_indices.add(textures[ti]["source"])

    img_bv_map = {im["bufferView"]: idx for idx, im in enumerate(images) if "bufferView" in im and im.get("mimeType") == "image/png"}
    if not img_bv_map:
        return

    new_bin = bytearray()
    for bv_i, bv in enumerate(bvs):
        old_off = bv.get("byteOffset", 0)
        old_len = bv.get("byteLength", 0)
        raw_slice = bin_data[old_off : old_off + old_len]

        if bv_i in img_bv_map:
            im_idx = img_bv_map[bv_i]
            try:
                pil_im = Image.open(io.BytesIO(raw_slice)).convert("RGB")
                buf = io.BytesIO()
                if im_idx in normal_img_indices or im_idx in face_albedo_indices:
                    pil_im.save(buf, format="PNG", optimize=True, compress_level=9)
                else:
                    q_im = pil_im.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)
                    q_im.save(buf, format="PNG", optimize=True, compress_level=9)
                cand = buf.getvalue()
                if len(cand) < len(raw_slice) and cand.startswith(b"\x89PNG\r\n\x1a\n"):
                    raw_slice = cand
            except Exception:
                pass

        while len(new_bin) % 4 != 0:
            new_bin.append(0)
        bv["byteOffset"] = len(new_bin)
        bv["byteLength"] = len(raw_slice)
        new_bin.extend(raw_slice)

    while len(new_bin) % 4 != 0:
        new_bin.append(0)

    if json_obj.get("buffers"):
        json_obj["buffers"][0]["byteLength"] = len(new_bin)

    new_json_bytes = json.dumps(json_obj, separators=(",", ":")).encode("utf-8")
    while len(new_json_bytes) % 4 != 0:
        new_json_bytes += b" "

    new_total = 12 + 8 + len(new_json_bytes) + 8 + len(new_bin)
    out = bytearray()
    out.extend(struct.pack("<III", 0x46546C67, 2, new_total))
    out.extend(struct.pack("<II", len(new_json_bytes), 0x4E4F534A))
    out.extend(new_json_bytes)
    out.extend(struct.pack("<II", len(new_bin), 0x004E4942))
    out.extend(new_bin)
    glb_path.write_bytes(bytes(out))


# ===========================================================================
# PHASE 2: Blender 3.4 Anatomical Human, Garment & Prop Sculptor
# ===========================================================================

def run_inside_blender(sample_only: bool = False, render_qa: bool = False) -> None:
    import bpy
    import bmesh
    from mathutils import Vector, Matrix

    for sub in ("chars", "outfits", "props"):
        (MODELS_DIR / sub).mkdir(parents=True, exist_ok=True)

    def g2b(gx: float, gy: float, gz: float) -> tuple[float, float, float]:
        return (float(gx), float(-gz), float(gy))

    def b2g(co: Vector) -> tuple[float, float, float]:
        return (float(co.x), float(co.z), float(-co.y))

    def smoothstep(e0: float, e1: float, x: float) -> float:
        if e1 == e0:
            return 0.0
        t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
        return t * t * (3.0 - 2.0 * t)

    def gauss(x: float, mu: float, sig: float) -> float:
        d = (x - mu) / sig
        return math.exp(-0.5 * d * d)

    def gauss2(x: float, y: float, mx: float, my: float, sx: float, sy: float) -> float:
        dx = (x - mx) / sx
        dy = (y - my) / sy
        return math.exp(-0.5 * (dx * dx + dy * dy))

    def piecewise_lerp(val: float, pts: list[tuple[float, float]]) -> float:
        if val <= pts[0][0]:
            return pts[0][1]
        if val >= pts[-1][0]:
            return pts[-1][1]
        for i in range(len(pts) - 1):
            x0, y0 = pts[i]
            x1, y1 = pts[i + 1]
            if x0 <= val <= x1:
                t = (val - x0) / max(1e-8, x1 - x0)
                t_s = t * t * (3.0 - 2.0 * t)
                return y0 + t_s * (y1 - y0)
        return pts[-1][1]

    def piecewise_linear(val: float, pts: list[tuple[float, float]]) -> float:
        if val <= pts[0][0]:
            return pts[0][1]
        if val >= pts[-1][0]:
            return pts[-1][1]
        for i in range(len(pts) - 1):
            x0, y0 = pts[i]
            x1, y1 = pts[i + 1]
            if x0 <= val <= x1:
                t = (val - x0) / max(1e-8, x1 - x0)
                return y0 + t * (y1 - y0)
        return pts[-1][1]

    def reset_scene() -> None:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        for block_coll in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
            for b in list(block_coll):
                block_coll.remove(b)

    def make_pbr_material(
        name: str,
        albedo_png: pathlib.Path,
        normal_png: pathlib.Path,
        rough_png: pathlib.Path,
        metallic: float = 0.0,
        normal_strength: float = 0.85,
        emissive_png: pathlib.Path | None = None,
        emissive_strength: float = 1.0,
    ) -> Any:
        mat = bpy.data.materials.new(name=name)
        mat.use_nodes = True
        mat.use_backface_culling = False
        nt = mat.node_tree
        nt.nodes.clear()

        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Metallic"].default_value = metallic
        if "Specular" in bsdf.inputs:
            bsdf.inputs["Specular"].default_value = 0.36
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

        tex_alb = nt.nodes.new("ShaderNodeTexImage")
        tex_alb.image = bpy.data.images.load(str(albedo_png))
        nt.links.new(tex_alb.outputs["Color"], bsdf.inputs["Base Color"])

        tex_rgh = nt.nodes.new("ShaderNodeTexImage")
        tex_rgh.image = bpy.data.images.load(str(rough_png))
        tex_rgh.image.colorspace_settings.name = "Non-Color"
        nt.links.new(tex_rgh.outputs["Color"], bsdf.inputs["Roughness"])

        tex_nrm = nt.nodes.new("ShaderNodeTexImage")
        tex_nrm.image = bpy.data.images.load(str(normal_png))
        tex_nrm.image.colorspace_settings.name = "Non-Color"
        nrm_map = nt.nodes.new("ShaderNodeNormalMap")
        nrm_map.inputs["Strength"].default_value = normal_strength
        nt.links.new(tex_nrm.outputs["Color"], nrm_map.inputs["Color"])
        nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])

        if emissive_png is not None:
            tex_emi = nt.nodes.new("ShaderNodeTexImage")
            tex_emi.image = bpy.data.images.load(str(emissive_png))
            nt.links.new(tex_emi.outputs["Color"], bsdf.inputs["Emission"])
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emissive_strength

        return mat

    def shade_smooth_and_subsurf(obj: Any, levels: int = 1) -> None:
        for poly in obj.data.polygons:
            poly.use_smooth = True
        if levels > 0:
            mod = obj.modifiers.new(name="Subsurf", type="SUBSURF")
            mod.levels = levels
            mod.render_levels = levels
            mod.uv_smooth = "PRESERVE_BOUNDARIES"
            bpy.context.view_layer.objects.active = obj
            bpy.ops.object.modifier_apply(modifier=mod.name)
            for poly in obj.data.polygons:
                poly.use_smooth = True

    def export_glb(filepath: pathlib.Path, quantize_albedo: bool = True) -> None:
        bpy.ops.export_scene.gltf(
            filepath=str(filepath),
            export_format="GLB",
            export_yup=True,
            export_apply=True,
            export_image_format="AUTO",
            export_texcoords=True,
            export_normals=True,
            export_materials="EXPORT",
        )
        optimize_glb_embedded_pngs(filepath, quantize_albedo=quantize_albedo)

    # -----------------------------------------------------------------------
    # 1. ANATOMICAL 3D HUMAN HEAD (DEEP SUBMENTAL JAW SHELF + 5.8CM 3D EARS)
    # -----------------------------------------------------------------------

    HEAD_V_TABLE = [
        (-0.052, 0.025),
        (-0.030, 0.075),
        ( 0.018, 0.175),
        ( 0.041, 0.2402),  # Chin tip
        ( 0.076, 0.3590),  # Mouth center
        ( 0.104, 0.4550),  # Nose tip / subnasale
        ( 0.135, 0.5605),  # Pupil / eye line
        ( 0.156, 0.6300),  # Eyebrow ridge
        ( 0.200, 0.7800),  # Upper forehead
        ( 0.244, 0.9620),  # Skull crown
    ]

    def compute_head_uv(gx: float, gy: float, gz: float, rx_ref: float = 0.0735, rz_ref: float = 0.092) -> tuple[float, float]:
        # Offset z slightly forward on the slender neck so neck UVs sample clean anterior skin smoothly
        z_eff = gz + 0.012 * smoothstep(0.036, 0.005, gy)
        phi = math.atan2(gx / rx_ref, z_eff / rz_ref)
        half_pi = 0.5 * math.pi
        if abs(phi) <= half_pi:
            u = 0.5 + 0.1985 * math.sin(phi)
        else:
            sgn = 1.0 if phi >= 0.0 else -1.0
            frac = (abs(phi) - half_pi) / half_pi
            u = 0.5 + sgn * (0.1985 + (0.5 - 0.1985) * frac)
        v = piecewise_linear(gy, HEAD_V_TABLE)
        return (max(0.002, min(0.998, u)), max(0.003, min(0.997, v)))

    def eval_head_surface(cid: str, gender: str, gy: float, theta: float) -> tuple[float, float, float]:
        """
        True Anatomical Human Craniofacial & Submental Neck Envelope:
          - Slender human neck (~8.8cm wide M / ~7.4cm wide F, set back at z_c = -0.012m)
          - Sharp ~5.8cm horizontal submental chin-to-throat undercut (`gz` steps from +0.094m chin back to +0.032m throat!)
          - Crisp mandibular jaw ramus & gonion angle below the ear
          - Full rounded occipital cranium (`depth ~ -0.106m`)
        """
        is_male = gender == "male"
        st = math.sin(theta)
        ct = math.cos(theta)

        jaw_w = 1.0
        cheek_hol = 0.0
        chin_proj = 1.0
        if cid == "m2":
            jaw_w = 1.06
        elif cid == "m3":
            jaw_w = 0.97
            cheek_hol = 0.0034
            chin_proj = 1.03
        elif cid == "m4":
            jaw_w = 0.97
        elif cid in ("f1", "f4"):
            jaw_w = 0.93
        elif cid == "f2":
            jaw_w = 0.91

        # Sharp mandibular border curve: chin at gy=0.037 (ct=1) rising along jaw ramus to gonion at gy=0.062 (ct=0)
        if ct >= -0.15:
            ct_clamped = max(0.0, ct)
            jaw_border_y = 0.0365 + 0.0245 * ((1.0 - ct_clamped) ** 1.15)
            # Tight 1.5cm vertical transition produces a genuine horizontal under-chin shelf!
            head_t = smoothstep(jaw_border_y - 0.0080, jaw_border_y + 0.0075, gy)
        else:
            back_w = smoothstep(-0.15, -0.85, ct)
            jaw_border_y = 0.061 * (1.0 - back_w) + 0.056 * back_w
            span_lo = 0.0080 * (1.0 - back_w) + 0.028 * back_w
            span_hi = 0.0075 * (1.0 - back_w) + 0.028 * back_w
            head_t = smoothstep(jaw_border_y - span_lo, jaw_border_y + span_hi, gy)

        # Slender anatomical neck column (sits posteriorly at z_c = -0.012m, flaring only at clavicular base gy < -0.030)
        base_flare = 1.0 + 0.13 * smoothstep(-0.026, -0.052, gy)
        neck_rx = (0.0438 if is_male else 0.0368) * base_flare
        neck_rz_f = (0.0435 if is_male else 0.0368) * base_flare
        neck_rz_b = (0.0495 if is_male else 0.0428) * base_flare
        neck_rz = neck_rz_f if ct >= 0.0 else (neck_rz_f * (1.0 + ct) + neck_rz_b * (-ct))
        # Neck center tilts slightly forward as it rises toward skull base, staying well behind the chin!
        neck_zc = -0.013 + 0.003 * smoothstep(-0.050, 0.030, gy)

        # Full Mesocephalic Human Cranium
        gy_top = 0.243 if is_male else 0.236
        cran_rx_max = 0.0745 if is_male else 0.0704
        cran_rz_front = 0.0910 if is_male else 0.0870
        cran_rz_back = 0.1085 if is_male else 0.1035

        if gy >= 0.142:
            u_top = min(0.9995, max(0.0, (gy - 0.142) / (gy_top - 0.142)))
            dome_x = (math.sqrt(max(1e-5, 1.0 - u_top * u_top))) ** 0.85
            exp_z = 0.80 if ct < 0.0 else 0.86
            dome_z = (math.sqrt(max(1e-5, 1.0 - u_top * u_top))) ** exp_z
        else:
            front_lat_w = smoothstep(-0.48, -0.04, ct)
            occ_lat_w = 1.0 - front_lat_w

            u_jaw = min(1.0, max(0.0, (0.142 - gy) / 0.105))
            side_jaw_narrow = 0.185 if is_male else 0.235
            front_v_narrow = (0.255 if is_male else 0.345) * (max(0.0, ct) ** 1.30)
            dome_x_front = max(0.42, 1.0 - (side_jaw_narrow + front_v_narrow) * (u_jaw ** 1.22)) * jaw_w

            u_occ_x = min(1.0, max(0.0, (0.118 - gy) / 0.076))
            dome_x_occ = max(0.48, 1.0 - (0.36 if is_male else 0.40) * (u_occ_x ** 1.35))
            dome_x = dome_x_front * front_lat_w + dome_x_occ * occ_lat_w

            if ct >= 0.0:
                # Preserve strong anterior jaw projection all the way down to chin tip (gy=0.038)!
                dome_z = max(0.74, 1.0 - 0.11 * (u_jaw ** 1.65))
            else:
                u_occ = min(1.0, max(0.0, (0.118 - gy) / 0.074))
                dome_z = max(0.54, 1.0 - 0.38 * (u_occ ** 1.48))

        cran_rx = cran_rx_max * dome_x
        if ct > -0.05:
            cran_rx *= (1.0 - 0.026 * smoothstep(-0.05, 0.45, ct) * gauss(gy, 0.160, 0.022))

        cran_rz = (cran_rz_front if ct >= 0.0 else cran_rz_back) * dome_z
        if ct < 0.0:
            cran_rz += 0.0045 * ((-ct) ** 1.15) * gauss(gy, 0.148, 0.038)

        rx = neck_rx * (1.0 - head_t) + cran_rx * head_t
        rz = neck_rz * (1.0 - head_t) + cran_rz * head_t
        zc = neck_zc * (1.0 - head_t) + (0.004 * head_t)

        gx = rx * st
        gz = zc + rz * ct

        # Sharp bony mandibular gonion corner & jawline ridge in 3/4 and profile views
        if ct > -0.22:
            jaw_arc_y = 0.038 + 0.025 * (1.0 - max(0.0, ct))
            jaw_ridge = gauss(gy, jaw_arc_y + 0.005, 0.0085) * smoothstep(-0.22, 0.12, ct)
            gx += math.copysign((0.0042 if is_male else 0.0026) * jaw_w * jaw_ridge * abs(st), gx)
            gz += (0.0038 if is_male else 0.0028) * jaw_ridge * max(0.15, ct)

        # Sternocleidomastoid (SCM) subtle muscle definition & suprasternal hollow on lower neck
        if gy < 0.026 and ct > 0.10:
            neck_w = smoothstep(0.026, 0.006, gy)
            scm_x = 0.012 + 0.015 * smoothstep(-0.045, 0.020, gy)
            scm = gauss(abs(gx), scm_x, 0.0075) * neck_w * smoothstep(0.10, 0.55, ct)
            gz += (0.0022 if is_male else 0.0014) * scm
            jugular_hollow = gauss2(gx, gy, 0.0, -0.036, 0.008, 0.012) * smoothstep(0.4, 0.9, ct)
            gz -= 0.0024 * jugular_hollow

        # Front Facial Anatomical Sculpture
        if ct > 0.02:
            fw = smoothstep(0.02, 0.35, ct)
            gz -= 0.0038 * fw * (ct ** 2) * smoothstep(0.048, 0.085, gy) * smoothstep(0.225, 0.185, gy)

            # Proud bony mental protuberance (chin) + deep submental tuck underneath chin
            chin_b = gauss2(gx, gy, 0.0, 0.043, 0.021 if is_male else 0.017, 0.011)
            gz += (0.0115 if is_male else 0.0096) * chin_proj * chin_b * fw
            submental_tuck = gauss2(gx, gy, 0.0, 0.024, 0.036, 0.0085)
            gz -= 0.0085 * submental_tuck * fw

            cheek = gauss2(abs(gx), gy, 0.047, 0.116, 0.017, 0.014)
            gz += (0.0052 if is_male else 0.0058) * cheek * fw
            gx += math.copysign(0.0024 * cheek * fw, gx)
            buccal_tuck = gauss2(abs(gx), gy, 0.052, 0.082, 0.018, 0.018)
            gx -= math.copysign((0.0025 if is_male else 0.0030) * buccal_tuck * fw, gx)
            if cheek_hol > 0.0:
                hollow = gauss2(abs(gx), gy, 0.046, 0.088, 0.016, 0.016)
                gz -= cheek_hol * hollow * fw

            brow = gauss2(abs(gx), gy, 0.031, 0.156, 0.019, 0.0085)
            gz += (0.0054 if is_male else 0.0028) * brow * fw
            gz -= 0.0016 * gauss2(gx, gy, 0.0, 0.146, 0.009, 0.008) * fw

            orbit_rec = gauss2(abs(gx), gy, 0.0320, 0.1355, 0.0175, 0.0125)
            eyeball_mound = gauss2(abs(gx), gy, 0.0320, 0.1350, 0.0108, 0.0068)
            upper_lid_fold = gauss2(abs(gx), gy, 0.0320, 0.1415, 0.0120, 0.0032)
            gz += (-0.0062 * orbit_rec + 0.0060 * eyeball_mound + 0.0016 * upper_lid_fold) * fw

            if 0.093 <= gy <= 0.148:
                ny_t = smoothstep(0.144, 0.107, gy) * smoothstep(0.094, 0.105, gy)
                bridge_w = 0.0072 + 0.0032 * smoothstep(0.128, 0.105, gy)
                bridge = math.exp(-0.5 * (gx / bridge_w) ** 2) * ny_t
                gz += (0.0138 if is_male else 0.0122) * bridge * fw
            gz += (0.0052 if is_male else 0.0046) * gauss2(gx, gy, 0.0, 0.1055, 0.0082, 0.0072) * fw
            gz += 0.0046 * gauss2(abs(gx), gy, 0.0148, 0.1030, 0.0058, 0.0058) * fw
            gz -= 0.0022 * gauss2(gx, gy, 0.0, 0.0955, 0.013, 0.0042) * fw

            cupid_dip = 1.0 - 0.22 * gauss(gx, 0.0, 0.0038)
            upper_lip = gauss2(gx, gy, 0.0, 0.0805, 0.0165, 0.0042) * cupid_dip
            lower_lip = gauss2(gx, gy, 0.0, 0.0710, 0.0150, 0.0046)
            lip_seam = gauss2(gx, gy, 0.0, 0.0760, 0.0195, 0.0018)
            corners = gauss2(abs(gx), gy, 0.0215, 0.0760, 0.0045, 0.0038)
            mentolabial = gauss2(gx, gy, 0.0, 0.0600, 0.016, 0.0048)
            gz += (0.0050 * upper_lip + 0.0048 * lower_lip - 0.0022 * lip_seam - 0.0026 * corners - 0.0026 * mentolabial) * fw

        return (gx, gy, gz)

    def build_ear_mesh(bm: Any, side: float, is_male: bool) -> set[Any]:
        """
        Sculpts a true 5.8cm 3D anatomical human ear (`gy = 0.088 .. 0.146m`):
          - Attaches cleanly inside temporal skull (`x = +-0.066m, z = -0.003m`)
          - Flares outward + backward (~28° auriculocephalic angle) to `x = +-0.089m` M / `+-0.084m` F
          - Distinct C-shaped rolled outer helix rim, inner antihelix ridge, recessed concha bowl cavity,
            anterior tragus tab, and soft rounded earlobe at bottom!
        """
        root_x = side * (0.0665 if is_male else 0.0628)
        y_bot = 0.088 if is_male else 0.090
        y_top = 0.146 if is_male else 0.143
        z_attach = -0.003
        max_lat = 0.0225 if is_male else 0.0205   # tips reach +-0.089m (M) / +-0.0833m (F)!
        max_back = 0.027 if is_male else 0.025

        n_v = 11  # bottom lobe (0) -> top helix arch (1)
        n_u = 10  # closed cross-section around ear thickness (front face -> outer helix -> back face -> root)
        rings_v: list[list[Any]] = []
        concha_faces: set[Any] = set()

        for iv in range(n_v):
            tv = iv / (n_v - 1)
            gy_base = y_bot + (y_top - y_bot) * tv
            # Ear width profile: rounded lobe at bottom, widest across middle-upper helix, arched dome at top
            arch_profile = math.sin(tv * math.pi) ** 0.58
            upper_bias = 0.78 + 0.30 * smoothstep(0.18, 0.72, tv) * (1.0 - 0.35 * smoothstep(0.82, 1.0, tv))
            span_w = max_lat * arch_profile * upper_bias
            span_b = max_back * arch_profile * upper_bias

            ring = []
            for ju in range(n_u):
                phi = (ju / n_u) * 2.0 * math.pi
                # s_out in [0..1]: 0 at skull root, 1 at outer helix rim
                s_out = 0.5 - 0.5 * math.cos(phi)
                is_front = math.sin(phi) >= 0.0
                fb = math.sin(phi)  # +1 on anterior face, -1 on posterior face

                # Rolled outer helix rim thickening near s_out ~ 0.85..1.0, plus antihelix ridge at s_out ~ 0.58
                helix_roll = 0.0046 * gauss(s_out, 0.88, 0.16) * smoothstep(0.16, 0.35, tv)
                antihelix = 0.0024 * gauss(s_out, 0.56, 0.13) * gauss(tv, 0.56, 0.24) if is_front else 0.0
                # Deepened concha bowl hollow in front-inner ear (s_out ~ 0.22..0.48, tv ~ 0.34..0.66)
                concha_pit = -0.0058 * gauss(s_out, 0.32, 0.14) * gauss(tv, 0.48, 0.18) if is_front else 0.0
                # Fleshy earlobe plumpness at bottom (tv < 0.24)
                lobe_puff = 0.0028 * smoothstep(0.28, 0.06, tv) * math.sin(s_out * math.pi)
                # Tragus bump near anterior root at mid-lower ear
                tragus = 0.0032 * gauss(s_out, 0.12, 0.08) * gauss(tv, 0.38, 0.09) if is_front else 0.0

                base_half_thick = 0.0042 * (0.45 + 0.55 * math.sin(s_out * math.pi))
                normal_off = fb * (base_half_thick + helix_roll + lobe_puff) + antihelix + concha_pit + tragus

                # ~29° flare plane outward (+side * X) and backward (-Z), with normal perpendicular forward/outward
                flare_x = span_w * (s_out ** 0.88)
                flare_z = -span_b * (s_out ** 0.96) - 0.005 * smoothstep(0.5, 1.0, tv)

                gx = root_x + side * (flare_x - 0.38 * normal_off)
                gz = z_attach + flare_z + 0.92 * normal_off
                gy = gy_base + 0.0035 * math.sin((tv - 0.5) * math.pi) * s_out
                ring.append(bm.verts.new(g2b(gx, gy, gz)))
            rings_v.append(ring)

        for iv in range(n_v - 1):
            tv_mid = (iv + 0.5) / (n_v - 1)
            for ju in range(n_u):
                jn = (ju + 1) % n_u
                v00, v01, v11, v10 = rings_v[iv][ju], rings_v[iv][jn], rings_v[iv + 1][jn], rings_v[iv + 1][ju]
                f = bm.faces.new((v00, v01, v11, v10) if side > 0 else (v00, v10, v11, v01))
                f.smooth = True
                phi_mid = ((ju + 0.5) / n_u) * 2.0 * math.pi
                s_mid = 0.5 - 0.5 * math.cos(phi_mid)
                if math.sin(phi_mid) > 0.15 and 0.16 <= s_mid <= 0.48 and 0.30 <= tv_mid <= 0.68:
                    concha_faces.add(f)

        for cap_ring, rev in ((rings_v[0], side > 0), (rings_v[-1], side < 0)):
            cx = sum(v.co.x for v in cap_ring) / n_u
            cy = sum(v.co.y for v in cap_ring) / n_u
            cz = sum(v.co.z for v in cap_ring) / n_u
            vc = bm.verts.new((cx, cy, cz))
            for ju in range(n_u):
                jn = (ju + 1) % n_u
                f = bm.faces.new((cap_ring[jn], cap_ring[ju], vc) if rev else (cap_ring[ju], cap_ring[jn], vc))
                f.smooth = True

        return concha_faces

    def add_tapered_tube(
        bm: Any,
        spine_pts: list[tuple[tuple[float, float, float], float, float]],
        n_seg: int = 6,
        uv_rect: tuple[float, float, float, float] = (0.05, 0.05, 0.78, 0.90),
        flatten_normal: tuple[float, float, float] | None = None,
        cap_ends: bool = True,
    ) -> list[Any]:
        uv_layer = bm.loops.layers.uv.verify()
        u0, v0, u1, v1 = uv_rect
        pts_b = [Vector(g2b(*p[0])) for p in spine_pts]
        n_rings = len(pts_b)
        rings: list[list[Any]] = []

        prev_nrm = Vector((0.0, -1.0, 0.0)) if flatten_normal is None else Vector(g2b(*flatten_normal)).normalized()
        for i in range(n_rings):
            if i == 0:
                tan = (pts_b[1] - pts_b[0]).normalized()
            elif i == n_rings - 1:
                tan = (pts_b[-1] - pts_b[-2]).normalized()
            else:
                tan = (pts_b[i + 1] - pts_b[i - 1]).normalized()
            if tan.length < 1e-6:
                tan = Vector((0.0, 0.0, 1.0))

            nrm = prev_nrm - tan * prev_nrm.dot(tan)
            if nrm.length < 1e-4:
                alt = Vector((1.0, 0.0, 0.0)) if abs(tan.x) < 0.8 else Vector((0.0, 1.0, 0.0))
                nrm = alt - tan * alt.dot(tan)
            nrm.normalize()
            prev_nrm = nrm
            binrm = tan.cross(nrm).normalized()

            rw, rt = spine_pts[i][1], spine_pts[i][2]
            ring = []
            for j in range(n_seg):
                ang = (j / n_seg) * 2.0 * math.pi
                co = pts_b[i] + binrm * (rw * math.cos(ang)) + nrm * (rt * math.sin(ang))
                ring.append(bm.verts.new(co))
            rings.append(ring)

        created_faces = []
        for i in range(n_rings - 1):
            vt0 = v0 + (v1 - v0) * (i / max(1, n_rings - 1))
            vt1 = v0 + (v1 - v0) * ((i + 1) / max(1, n_rings - 1))
            for j in range(n_seg):
                jn = (j + 1) % n_seg
                ut0 = u0 + (u1 - u0) * (j / n_seg)
                ut1 = u0 + (u1 - u0) * ((j + 1) / n_seg)
                f = bm.faces.new((rings[i][j], rings[i][jn], rings[i + 1][jn], rings[i + 1][j]))
                f.smooth = True
                f.loops[0][uv_layer].uv = (ut0, vt0)
                f.loops[1][uv_layer].uv = (ut1, vt0)
                f.loops[2][uv_layer].uv = (ut1, vt1)
                f.loops[3][uv_layer].uv = (ut0, vt1)
                created_faces.append(f)

        if cap_ends and n_rings >= 2:
            for ring_idx, vt, rev in ((0, v0, True), (n_rings - 1, v1, False)):
                ring = rings[ring_idx]
                c = sum((v.co for v in ring), Vector((0.0, 0.0, 0.0))) / n_seg
                vc = bm.verts.new(c)
                um = 0.5 * (u0 + u1)
                for j in range(n_seg):
                    jn = (j + 1) % n_seg
                    f = bm.faces.new((ring[jn], ring[j], vc) if rev else (ring[j], ring[jn], vc))
                    f.smooth = True
                    f.loops[0][uv_layer].uv = (um, vt)
                    f.loops[1][uv_layer].uv = (um, vt)
                    f.loops[2][uv_layer].uv = (um, vt)
                    created_faces.append(f)
        return created_faces

    def eval_hairline_gy(theta: float, style: str, is_male: bool) -> float:
        """
        Anatomical 360° Supra-Auricular Human Hairline:
          - Wraps temples cleanly (`a ~ 0.90..1.20`),
          - Forms neat pre-auricular sideburn strictly IN FRONT of the ear (`a ~ 1.28`),
          - Arches cleanly ABOVE the 5.8cm ear (`gy_rim = 0.152m` across `a = 1.44..1.84`) so 3D ears are 100% uncovered!
          - Plunges down the mastoid & occipital nape (`gy = 0.022m` at `a >= 2.30`).
        """
        a = abs(theta)
        sb_low = 0.114 if is_male else 0.118

        if style == "bob":
            # Sleek tucked-behind-ear bob: arches around upper ear helix so lower ear & sculpted jawline stay visible!
            pts = [
                (0.00, 0.184),
                (0.45, 0.180),
                (0.78, 0.156),
                (1.12, 0.122),
                (1.42, 0.146),  # Tucked cleanly over/behind ear root!
                (1.68, 0.148),
                (1.90, 0.072),
                (2.25, 0.034),
                (math.pi, 0.028),
            ]
            return piecewise_lerp(a, pts)

        if style == "receding":
            pts = [
                (0.00, 0.188),
                (0.24, 0.194),
                (0.54, 0.205),
                (0.78, 0.176),
                (1.00, 0.146),
                (1.26, 0.115),  # Pre-auricular sideburn in front of ear
                (1.44, 0.151),  # Clean supra-auricular arch ABOVE ear!
                (1.66, 0.154),
                (1.84, 0.144),
                (2.02, 0.076),  # Plunges behind ear
                (2.30, 0.032),
                (2.68, 0.024),
                (math.pi, 0.022),
            ]
            return piecewise_lerp(a, pts)

        front_y = 0.182 if style == "parted" else 0.179
        pts = [
            (0.00, front_y),
            (0.44, front_y - 0.003),
            (0.72, 0.163),
            (0.96, 0.142),
            (1.26, sb_low),  # Pre-auricular sideburn in front of ear
            (1.44, 0.150),   # Clean supra-auricular arch ABOVE ear!
            (1.66, 0.153),
            (1.84, 0.142),
            (2.02, 0.074),
            (2.30, 0.032),
            (2.68, 0.024),
            (math.pi, 0.022),
        ]
        return piecewise_lerp(a, pts)

    def build_volumetric_hair_object(cid: str, gender: str, style: str, hair_mat: Any) -> Any:
        is_male = gender == "male"
        bm = bmesh.new()
        uv_layer = bm.loops.layers.uv.verify()

        n_rad = 11
        n_az = 28
        cap_rings: list[list[Any]] = []
        skull_top = 0.243 if is_male else 0.236
        # Generous +2.1cm crown clearance guarantees ZERO pale scalp vertices poking through after Subsurf!
        gy_top = skull_top + 0.021

        v_pole = bm.verts.new(g2b(0.0, gy_top, -0.006))

        for i in range(1, n_rad + 2):
            is_seal = (i == n_rad + 1)
            s = 1.0 if is_seal else (i / n_rad)
            ring = []
            for j in range(n_az):
                theta = -math.pi + (j / n_az) * 2.0 * math.pi
                ct = math.cos(theta)
                front_w = max(0.0, ct) ** 1.4

                gy_rim = eval_hairline_gy(theta, style, is_male)
                if is_seal:
                    gy_base = gy_rim - 0.0015
                else:
                    gy_base = gy_top - (gy_top - gy_rim) * (s ** 1.08)

                sx, _, sz = eval_head_surface(cid, gender, min(gy_base, skull_top - 0.002), theta)

                if is_seal:
                    vol = -0.0028
                else:
                    edge_taper = 1.0 - 0.54 * smoothstep(0.85, 1.0, s)
                    base_thick = 0.0145 if style == "receding" else 0.0175
                    back_boost = 1.0 + 0.24 * smoothstep(0.15, -0.75, ct) * smoothstep(0.10, 0.68, s) * (1.0 - 0.42 * smoothstep(0.82, 1.0, s))
                    vol = base_thick * back_boost * edge_taper

                    if style == "bob":
                        vol += 0.014 * smoothstep(0.26, 0.90, s) * (1.0 - front_w * 0.85)
                    elif style == "parted":
                        vol -= 0.0032 * gauss(theta, -0.48, 0.11) * smoothstep(0.2, 0.85, s)
                        vol += 0.0090 * gauss(theta, 0.28, 0.50) * smoothstep(0.15, 0.88, s)
                    elif style == "messy":
                        vol += 0.0032 * math.sin(theta * 6.0 + s * 4.2) * smoothstep(0.18, 0.88, s)

                    vol += 0.0011 * math.sin(theta * 14.0) * smoothstep(0.18, 0.90, s)
                    if s < 0.80:
                        vol = max(vol, 0.0135)

                rad_len = math.hypot(sx, sz)
                if rad_len < 1e-4:
                    gx, gz = sx, sz
                else:
                    if is_seal:
                        scale_out = max(0.75, (rad_len + vol) / rad_len)
                    else:
                        scale_out = (rad_len + vol * math.sin(s * math.pi * 0.54 + 0.42)) / rad_len
                    gx = sx * scale_out
                    gz = sz * scale_out
                gy = gy_base + (0.0 if is_seal else vol * 0.54 * (1.0 - s * 0.85))
                ring.append(bm.verts.new(g2b(gx, gy, gz)))
            cap_rings.append(ring)

        for j in range(n_az):
            jn = (j + 1) % n_az
            f = bm.faces.new((v_pole, cap_rings[0][jn], cap_rings[0][j]))
            f.smooth = True
            u_a = 0.04 + 0.72 * (j / n_az)
            u_b = 0.04 + 0.72 * ((j + 1) / n_az)
            f.loops[0][uv_layer].uv = (0.5 * (u_a + u_b), 0.95)
            f.loops[1][uv_layer].uv = (u_b, 0.90)
            f.loops[2][uv_layer].uv = (u_a, 0.90)

        for i in range(len(cap_rings) - 1):
            v_hi = 0.90 - 0.82 * (i / max(1, len(cap_rings) - 1))
            v_lo = 0.90 - 0.82 * ((i + 1) / max(1, len(cap_rings) - 1))
            for j in range(n_az):
                jn = (j + 1) % n_az
                f = bm.faces.new((cap_rings[i][j], cap_rings[i][jn], cap_rings[i + 1][jn], cap_rings[i + 1][j]))
                f.smooth = True
                u_a = 0.04 + 0.72 * (j / n_az)
                u_b = 0.04 + 0.72 * ((j + 1) / n_az)
                f.loops[0][uv_layer].uv = (u_a, v_hi)
                f.loops[1][uv_layer].uv = (u_b, v_hi)
                f.loops[2][uv_layer].uv = (u_b, v_lo)
                f.loops[3][uv_layer].uv = (u_a, v_lo)

        # Neat pre-auricular sideburns strictly IN FRONT of the ear (`z >= +0.016m`) so ears stay proud & visible!
        if style != "bob":
            sb_x = 0.0725 if is_male else 0.0685
            sb_tip_y = 0.114 if is_male else 0.118
            top_temple_y = 0.194 if style == "receding" else 0.204
            top_temple_z = 0.052 if style == "receding" else 0.064
            for sgn in (-1.0, 1.0):
                add_tapered_tube(bm, [
                    ((sgn * (sb_x * 0.72), top_temple_y, top_temple_z), 0.012, 0.0045),
                    ((sgn * (sb_x * 0.94), 0.164,        0.048),        0.012, 0.0045),
                    ((sgn * (sb_x * 0.99), 0.138,        0.030),        0.0085, 0.0038),
                    ((sgn * (sb_x * 0.98), sb_tip_y,     0.018),        0.0040, 0.0025),
                ], n_seg=6, flatten_normal=(sgn, 0.0, 0.35))

        if style == "messy":
            lock_specs = [
                (-0.056, 0.169, -0.005, 0.016),
                (-0.036, 0.171, +0.009, 0.018),
                (-0.016, 0.170, +0.012, 0.019),
                (+0.004, 0.172, +0.011, 0.019),
                (+0.024, 0.169, +0.010, 0.018),
                (+0.043, 0.172, +0.005, 0.017),
                (+0.056, 0.168, -0.005, 0.015),
            ]
            for lx, tip_y, sweep_x, rw in lock_specs:
                add_tapered_tube(bm, [
                    ((lx * 0.45, 0.252, 0.008), rw * 0.85, 0.006),
                    ((lx * 0.80, 0.222, 0.068), rw,        0.007),
                    ((lx + sweep_x * 0.5, 0.194, 0.089), rw * 0.84, 0.0055),
                    ((lx + sweep_x, tip_y, 0.092 - 0.17 * abs(lx)), rw * 0.34, 0.0028),
                ], n_seg=6, flatten_normal=(0.0, 0.25, 1.0))
            # Smooth overlapping crown locks covering top center completely
            for cx, dx, dz in ((-0.024, 0.034, 0.018), (0.000, 0.012, 0.026), (0.022, -0.030, -0.018)):
                add_tapered_tube(bm, [
                    ((cx, 0.256, -0.038), 0.020, 0.007),
                    ((cx + dx * 0.6, 0.264, -0.008 + dz), 0.018, 0.0065),
                    ((cx + dx, 0.254, 0.024 + dz), 0.008, 0.0035),
                ], n_seg=6, flatten_normal=(0.0, 1.0, 0.1))

        elif style == "parted":
            for k in range(7):
                frac = k / 6.0
                x0 = -0.038 + frac * 0.080
                z_off = 0.092 - 0.034 * (frac ** 1.5)
                add_tapered_tube(bm, [
                    ((x0 - 0.008, 0.242, 0.036 - frac * 0.02), 0.016, 0.006),
                    ((x0 + 0.010, 0.236 - frac * 0.008, z_off * 0.88), 0.019, 0.0075),
                    ((x0 + 0.025, 0.205 - frac * 0.010, z_off), 0.015, 0.0055),
                    ((x0 + 0.038, 0.178 - frac * 0.010, z_off - 0.013), 0.005, 0.0028),
                ], n_seg=6, flatten_normal=(0.0, 0.3, 1.0))

        elif style == "short":
            for k in range(8):
                lx = -0.054 + k * 0.0154
                tip_y = 0.174 + (k % 2) * 0.003 + 0.003 * (abs(lx) / 0.054)
                z_tip = 0.092 - 0.16 * abs(lx)
                add_tapered_tube(bm, [
                    ((lx * 0.55, 0.246, 0.020), 0.015, 0.0055),
                    ((lx * 0.88, 0.210, z_tip * 0.89), 0.016, 0.0062),
                    ((lx + 0.003, tip_y, z_tip), 0.005, 0.0026),
                ], n_seg=6, flatten_normal=(0.0, 0.3, 1.0))

        elif style == "receding":
            for lx in (-0.026, -0.009, +0.009, +0.026):
                add_tapered_tube(bm, [
                    ((lx, 0.194 + 0.005 * (abs(lx) / 0.026), 0.081), 0.014, 0.0050),
                    ((lx * 1.12, 0.238, 0.044), 0.016, 0.0060),
                    ((lx * 1.22, 0.255, -0.020), 0.013, 0.0050),
                ], n_seg=6, flatten_normal=(0.0, 0.8, 0.5))

            # Titanium half-rim architect glasses resting cleanly onto the ear roots
            gm_uv = (0.84, 0.84, 0.97, 0.97)
            add_tapered_tube(bm, [
                ((-0.012, 0.139, 0.101), 0.0018, 0.0016),
                (( 0.000, 0.141, 0.104), 0.0020, 0.0018),
                ((+0.012, 0.139, 0.101), 0.0018, 0.0016),
            ], n_seg=6, uv_rect=gm_uv)
            for sgn in (-1.0, 1.0):
                add_tapered_tube(bm, [
                    ((sgn * 0.012, 0.138, 0.101), 0.0018, 0.0016),
                    ((sgn * 0.022, 0.145, 0.102), 0.0024, 0.0020),
                    ((sgn * 0.034, 0.146, 0.100), 0.0025, 0.0020),
                    ((sgn * 0.048, 0.144, 0.095), 0.0024, 0.0020),
                    ((sgn * 0.056, 0.138, 0.088), 0.0020, 0.0018),
                ], n_seg=6, uv_rect=gm_uv)
                add_tapered_tube(bm, [
                    ((sgn * 0.012, 0.138, 0.101), 0.0009, 0.0009),
                    ((sgn * 0.014, 0.125, 0.099), 0.0009, 0.0009),
                    ((sgn * 0.033, 0.122, 0.098), 0.0009, 0.0009),
                    ((sgn * 0.051, 0.126, 0.092), 0.0009, 0.0009),
                    ((sgn * 0.056, 0.138, 0.088), 0.0011, 0.0011),
                ], n_seg=6, uv_rect=gm_uv)
                add_tapered_tube(bm, [
                    ((sgn * 0.056, 0.139, 0.088), 0.0018, 0.0020),
                    ((sgn * 0.068, 0.142, 0.038), 0.0016, 0.0020),
                    ((sgn * 0.071, 0.144, -0.006), 0.0015, 0.0018),
                    ((sgn * 0.069, 0.132, -0.024), 0.0014, 0.0016),
                ], n_seg=6, uv_rect=gm_uv)

        elif style == "ponytail":
            # Soft side-swept flat curtain locks framing upper temples while keeping ears & jaw visible
            for sgn in (-1.0, 1.0):
                add_tapered_tube(bm, [
                    ((sgn * 0.006, 0.228, 0.066), 0.019, 0.0045),
                    ((sgn * 0.036, 0.194, 0.083), 0.019, 0.0048),
                    ((sgn * 0.058, 0.162, 0.058), 0.013, 0.0040),
                    ((sgn * 0.066, 0.124, 0.028), 0.0045, 0.0025),
                ], n_seg=6, flatten_normal=(sgn * 0.4, 0.2, 0.9))
            gm_uv = (0.84, 0.84, 0.97, 0.97)
            tie_pts = []
            for k in range(11):
                a = (k / 10.0) * 2.0 * math.pi
                tie_pts.append(((0.020 * math.cos(a), 0.165 + 0.020 * math.sin(a), -0.106), 0.0065, 0.0065))
            add_tapered_tube(bm, tie_pts, n_seg=6, uv_rect=gm_uv, cap_ends=False)
            for off_x, off_y, rw in ((0.0, 0.004, 0.025), (-0.015, -0.004, 0.017), (0.015, -0.004, 0.017)):
                add_tapered_tube(bm, [
                    ((off_x * 0.4, 0.166 + off_y, -0.106), rw * 0.78, rw * 0.68),
                    ((off_x * 0.8, 0.174 + off_y, -0.136), rw,        rw * 0.85),
                    ((off_x * 1.1, 0.132 + off_y, -0.158), rw * 0.92, rw * 0.78),
                    ((off_x * 1.2, 0.072 + off_y, -0.162), rw * 0.65, rw * 0.55),
                    ((off_x * 0.7, 0.018 + off_y, -0.148), rw * 0.22, rw * 0.20),
                ], n_seg=8)

        elif style == "bob":
            # Chic asymmetric bob: left side tucked neatly behind ear (showing 3D ear & jaw!), right side sleek flat cheek lock
            add_tapered_tube(bm, [
                ((+0.014, 0.232, 0.062), 0.018, 0.0048),
                ((+0.048, 0.194, 0.076), 0.019, 0.0052),
                ((+0.068, 0.150, 0.044), 0.014, 0.0045),
                ((+0.070, 0.146, -0.018), 0.012, 0.0042),
                ((+0.064, 0.068, -0.042), 0.015, 0.0060),
            ], n_seg=8, flatten_normal=(1.0, 0.0, 0.3))
            add_tapered_tube(bm, [
                ((-0.012, 0.232, 0.064), 0.019, 0.0050),
                ((-0.046, 0.194, 0.078), 0.021, 0.0058),
                ((-0.065, 0.142, 0.056), 0.019, 0.0058),
                ((-0.062, 0.088, 0.052), 0.015, 0.0050),
                ((-0.048, 0.052, 0.054), 0.006, 0.0030),
            ], n_seg=8, flatten_normal=(-0.85, 0.0, 0.5))
            # Back bob curtain Behind ears
            for bx_s in (-0.044, 0.0, +0.044):
                add_tapered_tube(bm, [
                    ((bx_s, 0.150, -0.096), 0.026, 0.009),
                    ((bx_s * 1.05, 0.095, -0.098), 0.024, 0.009),
                    ((bx_s * 0.92, 0.046, -0.082), 0.014, 0.005),
                ], n_seg=8, flatten_normal=(0.0, 0.0, -1.0))
            add_tapered_tube(bm, [
                ((+0.024, 0.228, 0.068), 0.016, 0.0042),
                ((-0.012, 0.198, 0.088), 0.017, 0.0045),
                ((-0.046, 0.175, 0.076), 0.008, 0.0028),
            ], n_seg=6, flatten_normal=(0.0, 0.2, 1.0))

        elif style == "bun":
            for r_coil, y_c, z_c, rw in ((0.033, 0.220, -0.084, 0.019), (0.019, 0.234, -0.096, 0.016)):
                coil_pts = []
                for k in range(13):
                    a = (k / 12.0) * 2.1 * math.pi
                    coil_pts.append(((r_coil * math.cos(a), y_c + r_coil * 0.85 * math.sin(a), z_c - 0.006 * math.sin(a * 2)), rw, rw * 0.85))
                add_tapered_tube(bm, coil_pts, n_seg=8)
            gm_uv = (0.84, 0.84, 0.97, 0.97)
            add_tapered_tube(bm, [
                ((-0.056, 0.214, -0.088), 0.0022, 0.0022),
                (( 0.000, 0.228, -0.092), 0.0026, 0.0026),
                ((+0.058, 0.242, -0.096), 0.0014, 0.0014),
            ], n_seg=6, uv_rect=gm_uv)
            for sgn in (-1.0, 1.0):
                add_tapered_tube(bm, [
                    ((sgn * 0.008, 0.226, 0.066), 0.017, 0.0044),
                    ((sgn * 0.044, 0.192, 0.077), 0.015, 0.0042),
                    ((sgn * 0.064, 0.156, 0.048), 0.009, 0.0034),
                    ((sgn * 0.066, 0.122, 0.024), 0.004, 0.0024),
                ], n_seg=6, flatten_normal=(sgn * 0.5, 0.2, 0.85))

        elif style == "twintail":
            # Sleek 9-strand overlapping flat-ribbon curtain bangs (ZERO spaced sausage metaballs!)
            fringe_xs = [-0.048, -0.036, -0.025, -0.015, -0.002, +0.010, +0.022, +0.035, +0.047]
            for idx_f, lx in enumerate(fringe_xs):
                sweep = -0.004 if lx < -0.008 else +0.005
                tip_y = 0.168 + 0.004 * abs(lx + 0.008) / 0.05 + (0.002 if idx_f == 4 else 0.0)
                z_f = 0.0885 - 0.165 * (lx * lx) / 0.05
                add_tapered_tube(bm, [
                    ((lx * 0.52, 0.238, 0.046),        0.0125, 0.0030),
                    ((lx * 0.84, 0.204, z_f * 0.94),   0.0135, 0.0032),
                    ((lx + sweep * 0.6, 0.184, z_f),   0.0110, 0.0028),
                    ((lx + sweep, tip_y, z_f - 0.002), 0.0042, 0.0018),
                ], n_seg=6, flatten_normal=(lx * 3.0, 0.22, 1.0))

            # Delicate temple framing wisps in front of ears
            for sgn in (-1.0, 1.0):
                add_tapered_tube(bm, [
                    ((sgn * 0.050, 0.202, 0.066), 0.010, 0.0032),
                    ((sgn * 0.064, 0.162, 0.046), 0.0085, 0.0030),
                    ((sgn * 0.065, 0.118, 0.030), 0.0035, 0.0020),
                ], n_seg=6, flatten_normal=(sgn, 0.0, 0.45))

            gm_uv = (0.84, 0.84, 0.97, 0.97)
            for sgn in (-1.0, 1.0):
                cuff_pts = []
                for k in range(9):
                    a = (k / 8.0) * 2.0 * math.pi
                    cuff_pts.append(((sgn * 0.074 + 0.004 * math.cos(a), 0.158 + 0.014 * math.sin(a), -0.052 + 0.014 * math.cos(a)), 0.0048, 0.0048))
                add_tapered_tube(bm, cuff_pts, n_seg=6, uv_rect=gm_uv, cap_ends=False)
                for dz_off, rw in ((0.0, 0.020), (-0.013, 0.014)):
                    add_tapered_tube(bm, [
                        ((sgn * 0.075, 0.158, -0.052 + dz_off), rw * 0.76, rw * 0.68),
                        ((sgn * 0.102, 0.152, -0.058 + dz_off), rw,        rw * 0.82),
                        ((sgn * 0.114, 0.106, -0.048 + dz_off), rw * 0.86, rw * 0.74),
                        ((sgn * 0.108, 0.048, -0.032 + dz_off), rw * 0.56, rw * 0.48),
                        ((sgn * 0.096, 0.006, -0.018 + dz_off), rw * 0.20, rw * 0.18),
                    ], n_seg=8)

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        mesh = bpy.data.meshes.new(f"{cid}_HairMesh")
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(f"{cid}_Hair", mesh)
        bpy.context.collection.objects.link(obj)
        obj.data.materials.append(hair_mat)
        shade_smooth_and_subsurf(obj, levels=1)
        return obj

    def build_character_head_glb(ch: dict[str, Any]) -> pathlib.Path:
        reset_scene()
        cid = ch["short"]
        gender = ch["gender"]
        is_male = gender == "male"

        face_mat = make_pbr_material(
            f"{cid}_SkinFaceMat",
            CACHE_DIR / f"{cid}_face_albedo.png",
            CACHE_DIR / f"{cid}_face_normal.png",
            CACHE_DIR / f"{cid}_face_roughness.png",
            metallic=0.0,
            normal_strength=0.68,
        )
        hair_mat = make_pbr_material(
            f"{cid}_HairMat",
            CACHE_DIR / f"{cid}_hair_albedo.png",
            CACHE_DIR / "hair_normal.png",
            CACHE_DIR / "hair_roughness.png",
            metallic=0.04,
            normal_strength=0.90,
        )

        # Explicitly clustered gy_samples around submental jaw shelf (0.020..0.068m) so Subsurf Lv.1 keeps crisp jaw undercut!
        bm = bmesh.new()
        n_u = 30
        gy_max = 0.2425 if is_male else 0.2355
        gy_samples = [
            -0.050, -0.034, -0.016, 0.002, 0.016, 0.025, 0.032, 0.038,
            0.044, 0.051, 0.059, 0.068, 0.077, 0.088, 0.100, 0.112,
            0.124, 0.135, 0.146, 0.158, 0.172, 0.188, 0.205, 0.222,
            gy_max - 0.006, gy_max,
        ]

        rings: list[list[Any]] = []
        for gy in gy_samples[:-1]:
            ring = []
            for j in range(n_u):
                theta = -math.pi + (j / n_u) * 2.0 * math.pi
                gx, gy_p, gz = eval_head_surface(cid, gender, gy, theta)
                ring.append(bm.verts.new(g2b(gx, gy_p, gz)))
            rings.append(ring)

        for i in range(len(rings) - 1):
            for j in range(n_u):
                jn = (j + 1) % n_u
                f = bm.faces.new((rings[i][j], rings[i][jn], rings[i + 1][jn], rings[i + 1][j]))
                f.smooth = True

        v_crown = bm.verts.new(g2b(0.0, gy_max, -0.008))
        top_ring = rings[-1]
        for j in range(n_u):
            jn = (j + 1) % n_u
            f = bm.faces.new((top_ring[j], top_ring[jn], v_crown))
            f.smooth = True

        v_neck_bot = bm.verts.new(g2b(0.0, gy_samples[0], -0.012))
        bot_ring = rings[0]
        for j in range(n_u):
            jn = (j + 1) % n_u
            f = bm.faces.new((bot_ring[jn], bot_ring[j], v_neck_bot))
            f.smooth = True

        build_ear_mesh(bm, +1.0, is_male)
        build_ear_mesh(bm, -1.0, is_male)

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        head_mesh = bpy.data.meshes.new(f"{cid}_HeadMesh")
        bm.to_mesh(head_mesh)
        bm.free()

        head_obj = bpy.data.objects.new(f"{cid}_Head", head_mesh)
        bpy.context.collection.objects.link(head_obj)
        head_obj.data.materials.append(face_mat)

        shade_smooth_and_subsurf(head_obj, levels=1)

        bm_uv = bmesh.new()
        bm_uv.from_mesh(head_obj.data)
        uv_layer = bm_uv.loops.layers.uv.verify()
        rx_ref = 0.0735 if is_male else 0.0700
        rz_ref = 0.0910 if is_male else 0.0870

        for face in bm_uv.faces:
            raw_uvs = []
            g_coords = [b2g(lp.vert.co) for lp in face.loops]
            avg_gx = sum(c[0] for c in g_coords) / len(g_coords)
            avg_gy = sum(c[1] for c in g_coords) / len(g_coords)
            avg_gz = sum(c[2] for c in g_coords) / len(g_coords)

            # Deep inner-ear concha hollow gets warm-shaded inner-ear swatch [u=0.01..0.05, v=0.95..0.99]
            is_ear_zone = abs(avg_gx) > rx_ref * 0.94 and 0.084 <= avg_gy <= 0.150 and avg_gz < 0.018
            is_concha = (
                is_ear_zone
                and rx_ref * 0.96 <= abs(avg_gx) <= rx_ref * 1.11
                and 0.102 <= avg_gy <= 0.134
                and face.normal.y < -0.15
            )
            if is_concha:
                for loop in face.loops:
                    loop[uv_layer].uv = (0.03, 0.97)
                continue

            for gx, gy, gz in g_coords:
                if abs(gx) > rx_ref * 0.96 and 0.084 <= gy <= 0.150 and gz < 0.018:
                    # Clean lateral skin UV for outer 3D ear helix & lobe
                    u_ear = 0.72 + 0.03 * min(1.5, (abs(gx) - rx_ref * 0.96) / 0.022) if gx > 0 else 0.28 - 0.03 * min(1.5, (abs(gx) - rx_ref * 0.96) / 0.022)
                    v_ear = max(0.38, min(0.58, piecewise_linear(gy, HEAD_V_TABLE)))
                    raw_uvs.append([u_ear, v_ear])
                else:
                    u_val, v_val = compute_head_uv(gx, gy, gz, rx_ref=rx_ref, rz_ref=rz_ref)
                    raw_uvs.append([u_val, v_val])

            us = [uv[0] for uv in raw_uvs]
            if max(us) - min(us) > 0.55:
                for uv in raw_uvs:
                    if avg_gx >= 0.0 and uv[0] < 0.25:
                        uv[0] += 1.0
                    elif avg_gx < 0.0 and uv[0] > 0.75:
                        uv[0] -= 1.0

            for loop, uv in zip(face.loops, raw_uvs):
                loop[uv_layer].uv = (uv[0], uv[1])

        bm_uv.to_mesh(head_obj.data)
        bm_uv.free()

        build_volumetric_hair_object(cid, gender, ch["hairStyle"], hair_mat)

        out_path = MODELS_DIR / "chars" / f"{cid}_base.glb"
        export_glb(out_path, quantize_albedo=False)
        return out_path

    # -----------------------------------------------------------------------
    # 2. TAILORED SEATED GARMENTS, TABLE-RESTING HANDS & RECOGNIZABLE ACCESSORIES
    # -----------------------------------------------------------------------

    UV_TOP        = (0.03, 0.53, 0.47, 0.97)
    UV_ACCENT     = (0.53, 0.53, 0.72, 0.97)
    UV_BADGE      = (0.77, 0.77, 0.98, 0.98)
    UV_SHIRT_W    = (0.77, 0.53, 0.97, 0.72)
    UV_PANTS      = (0.03, 0.03, 0.22, 0.47)
    UV_LEATHER    = (0.28, 0.03, 0.47, 0.47)
    UV_SKIN       = (0.53, 0.28, 0.85, 0.47)
    UV_METAL      = (0.89, 0.28, 0.98, 0.47)
    UV_SLEEP_MASK = (0.53, 0.03, 0.72, 0.22)
    UV_INNER_DARK = (0.78, 0.03, 0.97, 0.22)

    def assign_quad_uv(
        face: Any,
        uv_layer: Any,
        uv_rect: tuple[float, float, float, float],
        ua: float,
        ub: float,
        va: float,
        vb: float,
    ) -> None:
        u0, v0, u1, v1 = uv_rect
        du, dv = u1 - u0, v1 - v0
        u_0 = u0 + du * max(0.0, min(1.0, ua))
        u_1 = u0 + du * max(0.0, min(1.0, ub))
        v_0 = v0 + dv * max(0.0, min(1.0, va))
        v_1 = v0 + dv * max(0.0, min(1.0, vb))
        lps = face.loops
        lps[0][uv_layer].uv = (u_0, v_0)
        lps[1][uv_layer].uv = (u_1, v_0)
        lps[2][uv_layer].uv = (u_1, v_1)
        if len(lps) == 4:
            lps[3][uv_layer].uv = (u_0, v_1)

    def assign_cap_uv(face: Any, uv_layer: Any, uv_rect: tuple[float, float, float, float]) -> None:
        um = 0.5 * (uv_rect[0] + uv_rect[2])
        vm = 0.5 * (uv_rect[1] + uv_rect[3])
        for lp in face.loops:
            lp[uv_layer].uv = (um, vm)

    def assign_face_box_uv(face: Any, uv_layer: Any, uv_rect: tuple[float, float, float, float], scale: float = 2.4) -> None:
        u0, v0, u1, v1 = uv_rect
        du, dv = (u1 - u0), (v1 - v0)
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            gx, gy, gz = b2g(loop.vert.co)
            if ay >= ax and ay >= az:
                su, sv = gx * scale, gy * scale
            elif ax >= ay and ax >= az:
                su, sv = gz * scale, gy * scale
            else:
                su, sv = gx * scale, gz * scale
            fu = (su - math.floor(su))
            fv = (sv - math.floor(sv))
            loop[uv_layer].uv = (u0 + 0.08 * du + 0.84 * du * fu, v0 + 0.08 * dv + 0.84 * dv * fv)

    def build_arm_with_5finger_hand(
        side: float,
        is_male: bool,
        rolled_sleeve: bool,
        is_blanket: bool,
        outfit_mat: Any,
    ) -> Any:
        """
        Articulated Seated Clothed Arm + Planar Table-Resting 5-Finger Human Hand:
          - Calibrated to `REL_SEAT_LAYOUT` seat distance = 1.20m & `TABLE_SURFACE_Y` = 0.822m
            (walnut outer edge at `z_avatar = +0.370m`, brass mat trim at `z_avatar = +0.680m`)
          - Sharp jointed ~95° elbow with bony outer olecranon & 3 inner cubital sleeve folds (ZERO rubber-hose look!)
          - Forearm & wrist rest directly onto the walnut tabletop (`y_bottom ~ 0.822m`, `z_avatar ~ +0.38..+0.55m`)
          - Flat dorsal metacarpal plane, angular MCP knuckle bridge, horizontal table-resting fingers & opposable thumb!
        """
        bm = bmesh.new()
        uv_layer = bm.loops.layers.uv.verify()
        s = side
        is_left = side > 0.0
        sc = 1.0 if is_male else 0.89
        n_seg = 12
        sleeve_uv = UV_INNER_DARK if is_blanket else UV_TOP

        # Shoulder pivot in world space: (+-0.186, 1.036, 0.015) M / (+-0.164, 1.000, 0.015) F
        # Target tabletop Y = 0.822m -> local y relative to shoulder = -0.214m (M) / -0.178m (F)
        table_local_y = -0.214 if is_male else -0.178

        elb_x = s * (0.044 if is_male else 0.038)
        elb_y = table_local_y + (0.022 if is_left else 0.026)
        elb_z = 0.148 if is_left else 0.156

        if is_male:
            wri_x = -0.052 if is_left else +0.040
            wri_y = table_local_y + (0.020 if is_left else 0.022)  # wrist center ~2.0cm above table -> bottom touches y=0.822m!
            wri_z = +0.386 if is_left else +0.402                  # z_world = 0.799..0.783m (right on the walnut rail!)
        else:
            wri_x = -0.042 if is_left else +0.032
            wri_y = table_local_y + (0.018 if is_left else 0.020)
            wri_z = +0.382 if is_left else +0.398

        def lerp_forearm(t: float) -> tuple[float, float, float]:
            return (
                elb_x + (wri_x - elb_x) * t,
                elb_y + (wri_y - elb_y) * t,
                elb_z + (wri_z - elb_z) * t,
            )

        if rolled_sleeve:
            cuff_stations = [
                (*lerp_forearm(0.18), 0.043 * sc, 0.039 * sc, False, False, 0.0),
                (*lerp_forearm(0.34), 0.046 * sc, 0.042 * sc, False, True,  0.0),
                (*lerp_forearm(0.44), 0.045 * sc, 0.041 * sc, False, True,  0.0),
                (*lerp_forearm(0.45), 0.034 * sc, 0.030 * sc, True,  False, 0.0),
                (*lerp_forearm(0.75), 0.030 * sc, 0.025 * sc, True,  False, 0.0),
            ]
        else:
            cuff_stations = [
                (*lerp_forearm(0.22), 0.043 * sc, 0.039 * sc, False, False, 0.0),
                (*lerp_forearm(0.55), 0.040 * sc, 0.036 * sc, False, False, 0.0),
                (*lerp_forearm(0.78), 0.038 * sc, 0.033 * sc, False, False, 0.0),
                (*lerp_forearm(0.90), 0.038 * sc, 0.033 * sc, False, True,  0.0),
                (*lerp_forearm(0.91), 0.027 * sc, 0.020 * sc, True,  False, 0.0),
            ]

        # Sharp articulated elbow bend with 3 inner cubital sleeve folds (`fold_amt > 0`) & crisp olecranon corner!
        arm_stations = [
            (-s * 0.044, +0.012, -0.004, 0.024 * sc, 0.022 * sc, False, False, 0.0),
            (-s * 0.020, +0.008, -0.002, 0.044 * sc, 0.042 * sc, False, False, 0.0),
            ( 0.000,     -0.002,  0.000, 0.049 * sc, 0.046 * sc, False, False, 0.0),
            ( elb_x * 0.35, elb_y * 0.34, elb_z * 0.28, 0.046 * sc, 0.045 * sc, False, False, 0.0),
            ( elb_x * 0.72, elb_y * 0.70, elb_z * 0.62, 0.043 * sc, 0.043 * sc, False, False, 0.5),
            ( elb_x * 0.93, elb_y * 0.92, elb_z * 0.86, 0.044 * sc, 0.043 * sc, False, False, 1.0),
            # True bony outer olecranon corner at the elbow pivot:
            ( elb_x * 1.03, elb_y - 0.004, elb_z * 0.96, 0.043 * sc, 0.043 * sc, False, False, -0.8),
            (*lerp_forearm(0.08), 0.044 * sc, 0.041 * sc, False, False, 0.9),
            *cuff_stations,
            ( wri_x,        wri_y,         wri_z,        0.027 * sc, 0.018 * sc, True,  False, 0.0),
        ]

        pts_b = [Vector(g2b(st[0], st[1], st[2])) for st in arm_stations]
        rings: list[list[Any]] = []
        n_st = len(arm_stations)

        for i in range(n_st):
            if i == 0:
                tan = (pts_b[1] - pts_b[0]).normalized()
            elif i == n_st - 1:
                tan = (pts_b[-1] - pts_b[-2]).normalized()
            else:
                tan = (pts_b[i + 1] - pts_b[i - 1]).normalized()
            if tan.length < 1e-5:
                tan = Vector(g2b(0.0, 0.0, 1.0))

            wrist_blend = smoothstep(5.0, float(n_st - 1), float(i))
            # ~10 deg natural pronation at the wrist so dorsal plane faces cleanly UP (+Y) on the tabletop
            up_g = Vector((
                s * (0.82 * (1.0 - wrist_blend) + 0.17 * wrist_blend),
                0.28 * (1.0 - wrist_blend) + 0.98 * wrist_blend,
                0.04 * wrist_blend,
            )).normalized()
            dorsal_b = Vector(g2b(up_g.x, up_g.y, up_g.z))
            dorsal_b = (dorsal_b - tan * dorsal_b.dot(tan)).normalized()
            lat_b = tan.cross(dorsal_b).normalized()

            rx, ry = arm_stations[i][3], arm_stations[i][4]
            fold_amt = arm_stations[i][7]
            ring = []
            for j in range(n_seg):
                ang = (j / n_seg) * 2.0 * math.pi
                ca, sa = math.cos(ang), math.sin(ang)
                # Flatten palmar underside on wrist/forearm & sculpt cubital fabric crease ridges at inner elbow!
                r_lat = rx * ca
                r_dor = ry * (sa * 0.86 if (wrist_blend > 0.6 and sa < 0) else sa)
                if abs(fold_amt) > 0.01:
                    if fold_amt > 0:
                        # Inner-top cubital fabric bunching ridge
                        r_dor += 0.0038 * sc * fold_amt * max(0.0, sa)
                        r_lat += 0.0022 * sc * fold_amt * ca * max(0.0, sa)
                    else:
                        # Sharp outer-bottom olecranon elbow bone point
                        r_dor -= 0.0050 * sc * abs(fold_amt) * max(0.0, -sa)
                co = pts_b[i] + lat_b * r_lat + dorsal_b * r_dor
                ring.append(bm.verts.new(co))
            rings.append(ring)

        v_cap = bm.verts.new(pts_b[0] - (pts_b[1] - pts_b[0]).normalized() * 0.010)
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            f = bm.faces.new((rings[0][jn], rings[0][j], v_cap))
            f.smooth = True
            assign_cap_uv(f, uv_layer, sleeve_uv)

        for i in range(n_st - 1):
            is_skin_seg = arm_stations[i][5] and arm_stations[i + 1][5]
            is_cuff_seg = arm_stations[i + 1][6] and not is_skin_seg
            uv_r = UV_SKIN if is_skin_seg else (UV_ACCENT if is_cuff_seg else sleeve_uv)
            va = i / max(1, n_st - 1)
            vb = (i + 1) / max(1, n_st - 1)
            for j in range(n_seg):
                jn = (j + 1) % n_seg
                f = bm.faces.new((rings[i][j], rings[i][jn], rings[i + 1][jn], rings[i + 1][j]))
                f.smooth = True
                assign_quad_uv(f, uv_layer, uv_r, abs(1.0 - 2.0 * (j / n_seg)), abs(1.0 - 2.0 * ((j + 1) / n_seg)), va, vb)

        # -------------------------------------------------------------------
        # Planar Anatomical Tabletop Human Hand (Resting Horizontally on Walnut Rim!)
        # -------------------------------------------------------------------
        wrist_c = Vector((wri_x, wri_y, wri_z))
        forearm_dir = (wrist_c - Vector((elb_x, elb_y, elb_z))).normalized()
        # Hand lies horizontally along the tabletop (`fwd_g.y = -0.025`, zero downward claw droop!)
        fwd_g = Vector((
            forearm_dir.x * 0.85 - s * 0.03,
            -0.025,
            max(0.88, forearm_dir.z),
        )).normalized()
        dorsal_g = Vector((s * 0.16, 0.985, 0.03)).normalized()
        dorsal_g = (dorsal_g - fwd_g * dorsal_g.dot(fwd_g)).normalized()
        radial_g = Vector((-s, -0.14, 0.0))
        radial_g = (radial_g - fwd_g * radial_g.dot(fwd_g) - dorsal_g * radial_g.dot(dorsal_g)).normalized()

        v_j0 = Vector(b2g(rings[-1][0].co)) - wrist_c
        v_j3 = Vector(b2g(rings[-1][n_seg // 4].co)) - wrist_c
        lat_dir_g = (v_j0 - fwd_g * v_j0.dot(fwd_g)).normalized()
        dor_dir_g = (v_j3 - fwd_g * v_j3.dot(fwd_g) - lat_dir_g * v_j3.dot(lat_dir_g)).normalized()
        thumb_sign = 1.0 if lat_dir_g.dot(radial_g) >= 0.0 else -1.0

        # Planar trapezoidal dorsal metacarpal cross-section (flat top dorsal plane + angular knuckle ridge!)
        perim_12 = [
            ( 1.00,  0.05), ( 0.88,  0.72), ( 0.48,  0.86), ( 0.00,  0.88),
            (-0.48,  0.86), (-0.88,  0.70), (-1.00,  0.05), (-0.84, -0.78),
            (-0.46, -0.94), ( 0.00, -0.96), ( 0.46, -0.94), ( 0.86, -0.74),
        ]

        palm_specs = [
            # (fwd_dist, half_width, half_thick, dorsal_offset, is_knuckle_bridge)
            (0.026, 0.035, 0.0135, -0.0010, False),
            (0.056, 0.041, 0.0118, -0.0020, False),
            (0.082, 0.042, 0.0105, -0.0025, True),
        ]

        prev_ring = rings[-1]
        palm_rings: list[list[Any]] = []
        for pi_idx, (pfwd, pw, pt, pdrop, is_knuckle) in enumerate(palm_specs):
            pring = []
            c_g = wrist_c + fwd_g * (pfwd * sc) + dorsal_g * (pdrop * sc)
            for k_p, (ul, vd) in enumerate(perim_12):
                # Subtle concave palmar arch underneath, crisp MCP knuckle domes along dorsal bridge (`vd > 0.5`)
                palmar_arch = 0.0024 * (1.0 - ul * ul) if vd < -0.3 else 0.0
                knuckle_bump = (0.0026 if is_knuckle and vd > 0.55 and k_p in (1, 2, 3, 4, 5) else 0.0)
                tendon_ridge = (0.0009 * math.cos(ul * 4.0 * math.pi) if (not is_knuckle and vd > 0.6) else 0.0)
                thenar = 0.0046 * max(0.0, ul * thumb_sign) * max(0.0, -vd) * (1.0 - pfwd / 0.092)
                p_g = (
                    c_g
                    + lat_dir_g * ((ul * pw + thumb_sign * thenar) * sc)
                    + dor_dir_g * ((vd * pt + palmar_arch + knuckle_bump + tendon_ridge) * sc)
                )
                pring.append(bm.verts.new(g2b(p_g.x, p_g.y, p_g.z)))
            for j in range(n_seg):
                jn = (j + 1) % n_seg
                f = bm.faces.new((prev_ring[j], prev_ring[jn], pring[jn], pring[j]))
                f.smooth = True
                assign_quad_uv(f, uv_layer, UV_SKIN, abs(1.0 - 2.0 * (j / n_seg)), abs(1.0 - 2.0 * ((j + 1) / n_seg)), 0.2 + pi_idx * 0.2, 0.4 + pi_idx * 0.2)
            prev_ring = pring
            palm_rings.append(pring)

        knuckle_ring = palm_rings[-1]
        for tri_idx in ((11, 0, 1), (5, 6, 7)):
            f = bm.faces.new(tuple(knuckle_ring[k] for k in tri_idx))
            f.smooth = True
            assign_cap_uv(f, uv_layer, UV_SKIN)

        # 4 Tabletop-Resting Anatomical Fingers (gently arched from MCP knuckle down onto the walnut surface,
        # then relaxing almost horizontally along the tabletop — ZERO limp downward sausage curl!)
        finger_sockets = [(1, 2, 10, 11), (2, 3, 9, 10), (3, 4, 8, 9), (4, 5, 7, 8)]
        idx_relax = 0.82 if not is_left else 1.0
        anat_fingers = [
            # (total_len, (prox_pitch_rad, mid_pitch_rad, dist_pitch_rad), base_half_w)
            (0.056, (0.19 * idx_relax, 0.11 * idx_relax, 0.04), 0.0080),  # Index (poised on tabletop)
            (0.061, (0.21,             0.13,             0.05), 0.0083),  # Middle
            (0.056, (0.23,             0.15,             0.06), 0.0078),  # Ring
            (0.045, (0.26,             0.17,             0.07), 0.0068),  # Pinky
        ]

        for col_i, sock in enumerate(finger_sockets):
            anat_idx = col_i if thumb_sign > 0.0 else (3 - col_i)
            flen, (a_mcp, a_pip, a_dip), frad = anat_fingers[anat_idx]
            base_verts = [knuckle_ring[k] for k in sock]
            c0_b = sum((v.co for v in base_verts), Vector((0.0, 0.0, 0.0))) * 0.25
            c0_g = Vector(b2g(c0_b))
            # Natural fan splay across the walnut table
            splay_lat = (1.5 - col_i) * 0.048
            f_dir_g = (fwd_g + lat_dir_g * splay_lat).normalized()

            prev_fv = base_verts
            cur_cg = c0_g
            for si_f, (seg_len, pitch_down, taper, joint_swell) in enumerate((
                (0.45 * flen, a_mcp, 0.90, 1.04),
                (0.31 * flen, a_pip, 0.80, 0.98),
                (0.24 * flen, a_dip, 0.68, 0.90),
            )):
                step_dir = (f_dir_g * math.cos(pitch_down) - dor_dir_g * math.sin(pitch_down)).normalized()
                cur_cg = cur_cg + step_dir * (seg_len * sc)
                perp_dor = (dor_dir_g * math.cos(pitch_down) + f_dir_g * math.sin(pitch_down)).normalized()
                rw = frad * taper * joint_swell * sc
                # Flattened planar dorsal finger back & fingernail pad (`rt < rw`)
                rt = frad * 0.72 * taper * sc
                new_fv = []
                for ox, oy in ((+rw, +rt), (-rw, +rt), (-rw * 0.90, -rt * 0.88), (+rw * 0.90, -rt * 0.88)):
                    pg = cur_cg + lat_dir_g * ox + perp_dor * oy
                    new_fv.append(bm.verts.new(g2b(pg.x, pg.y, pg.z)))
                for k in range(4):
                    kn = (k + 1) % 4
                    f = bm.faces.new((prev_fv[k], prev_fv[kn], new_fv[kn], new_fv[k]))
                    f.smooth = True
                    assign_quad_uv(f, uv_layer, UV_SKIN, k / 4.0, (k + 1) / 4.0, 0.2 + si_f * 0.2, 0.4 + si_f * 0.2)
                prev_fv = new_fv

            f_cap = bm.faces.new((prev_fv[0], prev_fv[1], prev_fv[2], prev_fv[3]))
            f_cap.smooth = True
            assign_cap_uv(f_cap, uv_layer, UV_SKIN)

        # Opposable Thumb Resting Flat & Natural on the Walnut Tabletop Beside the Index Finger
        thumb_edge_j = 11 if thumb_sign > 0.0 else 6
        thumb_edge_jn = (thumb_edge_j + 1) % n_seg
        target_set = {palm_rings[0][thumb_edge_j], palm_rings[0][thumb_edge_jn], palm_rings[1][thumb_edge_jn], palm_rings[1][thumb_edge_j]}
        thumb_base_face = next((f for f in bm.faces if set(f.verts) == target_set), None)

        if thumb_base_face is not None:
            base_loop_verts = [loop.vert for loop in thumb_base_face.loops]
            c_th_b = sum((v.co for v in base_loop_verts), Vector((0.0, 0.0, 0.0))) * 0.25
            c_th_g = Vector(b2g(c_th_b))
            bm.faces.remove(thumb_base_face)

            th_fwd_g = (fwd_g * 0.82 + radial_g * 0.52 - dor_dir_g * 0.16).normalized()
            th_up_g = (dor_dir_g - th_fwd_g * dor_dir_g.dot(th_fwd_g)).normalized()
            th_side_g = th_fwd_g.cross(th_up_g).normalized()

            prev_tv = base_loop_verts
            cur_tg = c_th_g
            for si_t, (t_len, t_inward, t_rad) in enumerate(((0.024, 0.10, 0.0092), (0.020, 0.34, 0.0080), (0.016, 0.52, 0.0068))):
                s_dir = (th_fwd_g * math.cos(t_inward) - radial_g * (0.62 * math.sin(t_inward)) - th_up_g * (0.06 * math.sin(t_inward))).normalized()
                cur_tg = cur_tg + s_dir * (t_len * sc)
                new_tv = []
                for v_ref in prev_tv:
                    rel_g = Vector(b2g(v_ref.co)) - (cur_tg - s_dir * (t_len * sc))
                    u_s = 1.0 if rel_g.dot(th_side_g) >= 0 else -1.0
                    u_u = 1.0 if rel_g.dot(th_up_g) >= 0 else -1.0
                    pg = cur_tg + th_side_g * (u_s * t_rad * sc) + th_up_g * (u_u * t_rad * 0.72 * sc)
                    new_tv.append(bm.verts.new(g2b(pg.x, pg.y, pg.z)))
                for k in range(4):
                    kn = (k + 1) % 4
                    f = bm.faces.new((prev_tv[k], prev_tv[kn], new_tv[kn], new_tv[k]))
                    f.smooth = True
                    assign_quad_uv(f, uv_layer, UV_SKIN, k / 4.0, (k + 1) / 4.0, 0.2 + si_t * 0.2, 0.4 + si_t * 0.2)
                prev_tv = new_tv

            f_tcap = bm.faces.new(tuple(prev_tv))
            f_tcap.smooth = True
            assign_cap_uv(f_tcap, uv_layer, UV_SKIN)

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

        side_lbl = "Left" if side > 0 else "Right"
        mesh = bpy.data.meshes.new(f"{side_lbl}ArmMeshData")
        bm.to_mesh(mesh)
        bm.free()

        arm_mesh_obj = bpy.data.objects.new(f"{side_lbl}ArmMesh", mesh)
        bpy.context.collection.objects.link(arm_mesh_obj)
        arm_mesh_obj.data.materials.append(outfit_mat)
        shade_smooth_and_subsurf(arm_mesh_obj, levels=1)
        return arm_mesh_obj

    def build_forehead_sleep_mask_object(cid: str, is_male: bool, outfit_mat: Any) -> Any:
        """
        Sculpts a 100% unmistakable 3D quilted midnight-indigo overtime sleep mask (`UV_SLEEP_MASK`)
        pushed casually up onto the character's forehead/brow (`parented directly to HeadMount`!),
        with twin contoured eye-cups, deep central nose-bridge arch, contrast satin piping (`UV_ACCENT`),
        and snug dark elastic headband wrapping cleanly around the head!
        """
        bm = bmesh.new()
        uv_layer = bm.loops.layers.uv.verify()

        n_u = 17
        n_v = 7
        front_grid: list[list[Any]] = []
        back_grid: list[list[Any]] = []

        # Local coordinates relative to HeadMount (brow is at gy=0.156, forehead is gy=0.165..0.205)
        y_center = 0.178 if is_male else 0.174
        z_front_apex = 0.094 if is_male else 0.090
        span_x = 0.054 if is_male else 0.051

        def eval_forehead_mask_pt(u: float, v: float, is_front: bool) -> tuple[float, float, float]:
            # Wrap snugly around the curved forehead & temples (`phi` up to +-56 deg)
            phi = u * 0.96
            gx = span_x * math.sin(phi) / math.sin(0.96)
            cup_profile = gauss(u, -0.46, 0.28) + gauss(u, +0.46, 0.28)
            half_h = 0.0092 + 0.0148 * min(1.08, cup_profile)
            # Signature sleep-mask central nose-bridge cutout arching UPWARD at bottom center!
            nose_arch = 0.0142 * gauss(u, 0.0, 0.18) * max(0.0, -v)
            top_dip = -0.0030 * gauss(u, 0.0, 0.22) * max(0.0, v)
            # Subtle 5° casual asymmetrical tilt pushed up on brow
            jaunty_tilt = 0.0034 * u

            gy_local = v * half_h + nose_arch + top_dip + jaunty_tilt
            edge_falloff = max(0.0, 1.0 - v * v) * max(0.0, 1.0 - (u ** 4))
            cup_pillow = gauss2(u, v, -0.47, 0.04, 0.25, 0.56) + gauss2(u, v, +0.47, 0.04, 0.25, 0.56)
            center_seam = gauss(u, 0.0, 0.08)

            z_forehead_arc = z_front_apex * math.cos(phi * 1.14) - 0.015 * (u * u) - 0.005 * v
            if is_front:
                thick = 0.0055 * (edge_falloff ** 0.55) + 0.0080 * cup_pillow - 0.0024 * center_seam
                gz = z_forehead_arc + thick
            else:
                gz = z_forehead_arc - 0.0025
            gy = y_center + gy_local
            return (gx, gy, gz)

        for iv in range(n_v):
            v = -1.0 + 2.0 * (iv / (n_v - 1))
            frow, brow = [], []
            for iu in range(n_u):
                u = -1.0 + 2.0 * (iu / (n_u - 1))
                frow.append(bm.verts.new(g2b(*eval_forehead_mask_pt(u, v, True))))
                brow.append(bm.verts.new(g2b(*eval_forehead_mask_pt(u, v, False))))
            front_grid.append(frow)
            back_grid.append(brow)

        for iv in range(n_v - 1):
            va, vb = iv / (n_v - 1), (iv + 1) / (n_v - 1)
            for iu in range(n_u - 1):
                ua, ub = iu / (n_u - 1), (iu + 1) / (n_u - 1)
                ff = bm.faces.new((front_grid[iv][iu], front_grid[iv][iu + 1], front_grid[iv + 1][iu + 1], front_grid[iv + 1][iu]))
                ff.smooth = True
                assign_quad_uv(ff, uv_layer, UV_SLEEP_MASK, ua, ub, va, vb)

                fb = bm.faces.new((back_grid[iv][iu], back_grid[iv + 1][iu], back_grid[iv + 1][iu + 1], back_grid[iv][iu + 1]))
                fb.smooth = True
                assign_quad_uv(fb, uv_layer, UV_SLEEP_MASK, ua, ub, va, vb)

        for iu in range(n_u - 1):
            f_bot = bm.faces.new((front_grid[0][iu], back_grid[0][iu], back_grid[0][iu + 1], front_grid[0][iu + 1]))
            f_bot.smooth = True
            assign_quad_uv(f_bot, uv_layer, UV_ACCENT, iu / (n_u - 1), (iu + 1) / (n_u - 1), 0.1, 0.9)

            f_top = bm.faces.new((front_grid[-1][iu], front_grid[-1][iu + 1], back_grid[-1][iu + 1], back_grid[-1][iu]))
            f_top.smooth = True
            assign_quad_uv(f_top, uv_layer, UV_ACCENT, iu / (n_u - 1), (iu + 1) / (n_u - 1), 0.1, 0.9)

        for iv in range(n_v - 1):
            f_l = bm.faces.new((front_grid[iv][0], front_grid[iv + 1][0], back_grid[iv + 1][0], back_grid[iv][0]))
            f_l.smooth = True
            assign_quad_uv(f_l, uv_layer, UV_ACCENT, 0.1, 0.9, iv / (n_v - 1), (iv + 1) / (n_v - 1))

            f_r = bm.faces.new((front_grid[iv][-1], back_grid[iv][-1], back_grid[iv + 1][-1], front_grid[iv + 1][-1]))
            f_r.smooth = True
            assign_quad_uv(f_r, uv_layer, UV_ACCENT, 0.1, 0.9, iv / (n_v - 1), (iv + 1) / (n_v - 1))

        # Contrast satin piping trim around the twin eye-cups & nose-bridge cutout
        perim_pts = []
        for iu in range(n_u):
            u = -1.0 + 2.0 * (iu / (n_u - 1))
            px, py, pz = eval_forehead_mask_pt(u, 1.0, True)
            perim_pts.append(((px, py, pz + 0.0010), 0.0026, 0.0026))
        for iu in range(n_u - 1, -1, -1):
            u = -1.0 + 2.0 * (iu / (n_u - 1))
            px, py, pz = eval_forehead_mask_pt(u, -1.0, True)
            perim_pts.append(((px, py, pz + 0.0010), 0.0026, 0.0026))
        perim_pts.append(perim_pts[0])
        add_tapered_tube(bm, perim_pts, n_seg=6, uv_rect=UV_ACCENT, cap_ends=False)

        # Elastic side strap wrapping snugly around temples above ears into the hair
        rx_strap = 0.081 if is_male else 0.077
        rz_strap = 0.114 if is_male else 0.109
        strap_pts = []
        for k in range(13):
            ang = 0.88 + (k / 12.0) * (2.0 * math.pi - 1.76)
            sx = rx_strap * math.sin(ang)
            sz = rz_strap * math.cos(ang) - 0.008
            sy = y_center - 0.012 * (1.0 - math.cos(ang)) * 0.5
            strap_pts.append(((sx, sy, sz), 0.0065, 0.0022))
        add_tapered_tube(bm, strap_pts, n_seg=6, uv_rect=UV_LEATHER, flatten_normal=(0.0, 1.0, 0.0))

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        mesh = bpy.data.meshes.new(f"SleepMask_{cid}_Mesh")
        bm.to_mesh(mesh)
        bm.free()

        mask_obj = bpy.data.objects.new(f"ForeheadSleepMask_{cid}", mesh)
        bpy.context.collection.objects.link(mask_obj)
        mask_obj.data.materials.append(outfit_mat)
        shade_smooth_and_subsurf(mask_obj, levels=1)
        return mask_obj

    def build_sleek_studio_headphones(bm: Any, uv_layer: Any, hm_y: float, hm_z: float, chest_z: float) -> None:
        """
        Sculpts realistic sleek matte-graphite over-ear studio ANC headphones (Sony WH-1000XM5 / Bose QC Ultra style)
        resting around the neck:
          - Flat padded graphite headband (`UV_LEATHER`) wrapping back of collar
          - Brushed-aluminum yokes & swivel hinges (`UV_METAL`)
          - Slim flat-profile oval earcup shells (`4.6cm x 3.5cm x 1.4cm`, rotated flat ~66° against upper clavicles!)
            in matte dark graphite (`UV_LEATHER`) with recessed dark acoustic cushions & thin 2mm accent trim ring (`UV_ACCENT`)!
          - ZERO white/pink spheres!
        """
        band_pts = [
            ((-0.076, hm_y - 0.026, hm_z + 0.044), 0.0095, 0.0042),
            ((-0.088, hm_y - 0.008, hm_z - 0.018), 0.0115, 0.0048),
            ((-0.056, hm_y + 0.000, hm_z - 0.082), 0.0125, 0.0052),
            (( 0.000, hm_y + 0.002, hm_z - 0.095), 0.0130, 0.0052),
            ((+0.056, hm_y + 0.000, hm_z - 0.082), 0.0125, 0.0052),
            ((+0.088, hm_y - 0.008, hm_z - 0.018), 0.0115, 0.0048),
            ((+0.076, hm_y - 0.026, hm_z + 0.044), 0.0095, 0.0042),
        ]
        add_tapered_tube(bm, band_pts, n_seg=8, uv_rect=UV_LEATHER, flatten_normal=(0.0, 1.0, 0.0))

        for sgn in (-1.0, 1.0):
            # Earcup center laid flat against upper clavicle / collar front
            cx = sgn * 0.058
            cy = hm_y - 0.064
            cz = max(hm_z + 0.078, chest_z - 0.006)

            # Brushed aluminum slider & C-yoke fork (`UV_METAL`)
            add_tapered_tube(bm, [
                ((sgn * 0.076, hm_y - 0.026, hm_z + 0.044), 0.0038, 0.0032),
                ((sgn * 0.069, cy + 0.024,   cz - 0.010),   0.0036, 0.0030),
                ((cx + sgn * 0.004, cy + 0.012, cz + 0.005), 0.0032, 0.0028),
            ], n_seg=6, uv_rect=UV_METAL)

            # Slim flat-swiveled oval earcup oriented flat against the chest slope!
            # Local frame: normal `n_cup` points forward-upward-outward; major axis `u_cup` (2.5cm half-len) tilts along collarbone
            n_cup = Vector((sgn * 0.22, 0.36, 0.91)).normalized()
            u_cup = Vector((-sgn * 0.42, 0.86, -0.24)).normalized()
            u_cup = (u_cup - n_cup * u_cup.dot(n_cup)).normalized()
            v_cup = n_cup.cross(u_cup).normalized()
            c_vec = Vector((cx, cy, cz))

            # 4-station slim oval profile: inner foam cushion -> accent trim ring -> sleek flat matte-graphite outer shell
            cup_layers = [
                (-0.0085, 0.0235, 0.0175, UV_INNER_DARK),  # Soft memory-foam cushion touching chest
                (-0.0020, 0.0255, 0.0190, UV_LEATHER),     # Cushion rim
                (+0.0005, 0.0252, 0.0188, UV_ACCENT),      # Thin 2.5mm anodized accent ring!
                (+0.0065, 0.0235, 0.0175, UV_LEATHER),     # Sleek matte-graphite outer shell wall
                (+0.0085, 0.0195, 0.0145, UV_LEATHER),     # Flat beveled outer touchpad face!
            ]
            n_cseg = 14
            cup_rings: list[list[Any]] = []
            for h_off, ru, rv, _ in cup_layers:
                cring = []
                for j in range(n_cseg):
                    ang = (j / n_cseg) * 2.0 * math.pi
                    pt_g = c_vec + n_cup * h_off + u_cup * (ru * math.cos(ang)) + v_cup * (rv * math.sin(ang))
                    cring.append(bm.verts.new(g2b(pt_g.x, pt_g.y, pt_g.z)))
                cup_rings.append(cring)

            for li in range(len(cup_rings) - 1):
                uv_r = cup_layers[li + 1][3]
                for j in range(n_cseg):
                    jn = (j + 1) % n_cseg
                    f = bm.faces.new((cup_rings[li][j], cup_rings[li][jn], cup_rings[li + 1][jn], cup_rings[li + 1][j]))
                    f.smooth = True
                    assign_quad_uv(f, uv_layer, uv_r, j / n_cseg, (j + 1) / n_cseg, 0.2, 0.8)

            # Cap back & flat outer touchpad face with dark matte graphite (`UV_LEATHER`)
            for cap_ring, rev, uv_cap in ((cup_rings[0], True, UV_INNER_DARK), (cup_rings[-1], False, UV_LEATHER)):
                c_b = sum((v.co for v in cap_ring), Vector((0.0, 0.0, 0.0))) / n_cseg
                vc = bm.verts.new(c_b)
                for j in range(n_cseg):
                    jn = (j + 1) % n_cseg
                    f = bm.faces.new((cap_ring[jn], cap_ring[j], vc) if rev else (cap_ring[j], cap_ring[jn], vc))
                    f.smooth = True
                    assign_cap_uv(f, uv_layer, uv_cap)

    def build_seated_torso_legs_and_garment(
        cid: str,
        gender: str,
        idx: int,
        accessory: str,
        outfit_mat: Any,
    ) -> Any:
        is_male = gender == "male"
        bm = bmesh.new()
        uv_layer = bm.loops.layers.uv.verify()

        hm_y = 1.132 if is_male else 1.090
        hm_z = 0.030
        sh_x = 0.186 if is_male else 0.164
        sh_y = 1.036 if is_male else 1.000

        n_seg = 22
        sc_w = 1.0 if is_male else 0.87
        is_blanket = (idx == 5)
        is_turtleneck = (idx == 4 and cid == "m3")
        drape = 1.05 if idx == 2 else (0.98 if is_blanket else (1.02 if idx == 3 else 1.0))
        base_top_uv = UV_INNER_DARK if is_blanket else UV_TOP

        # Open anatomical collar radius (`0.068m` outer -> `0.056m` inner, strictly wider than slender `0.044m` neck so collar_in NEVER pokes through neck!)
        col_rad_Scale = 0.96 if is_turtleneck else 1.10
        torso_stations = [
            (0.514, -0.042, 0.146 * sc_w,          0.106, 0.106, "pants"),
            (0.555, -0.046, 0.171 * sc_w,          0.123, 0.127, "pants"),
            (0.592, -0.042, 0.167 * sc_w,          0.119, 0.123, "pants"),
            # Subtle waist belt / hem overhang step:
            (0.588, -0.040, 0.178 * sc_w * drape,  0.127 * drape, 0.128 * drape, "hem"),
            (0.614, -0.036, 0.174 * sc_w * drape,  0.124 * drape, 0.125 * drape, "top"),
            (0.675, -0.028, 0.155 * sc_w * drape,  0.113 * drape, 0.116 * drape, "top"),
            (0.760, -0.014, 0.152 * sc_w * drape,  0.112 * drape, 0.114 * drape, "top"),
            (0.860, +0.000, 0.168 * sc_w * drape,  0.123 * drape, 0.117 * drape, "top"),
            (0.955, +0.012, (0.187 if is_male else 0.163) * drape, (0.131 if is_male else 0.137) * drape, 0.118 * drape, "top"),
            (sh_y + 0.002, +0.015, sh_x + 0.036,   0.114 * drape, 0.110 * drape, "top"),
            (sh_y + 0.038, +0.020, sh_x + 0.006,   0.098, 0.096, "top"),
            (hm_y - 0.032, +0.024, sh_x * 0.58,    0.080, 0.080, "top"),
            (hm_y - 0.010, hm_z - 0.005, 0.068 * sc_w * col_rad_Scale, 0.066 * col_rad_Scale, 0.068 * col_rad_Scale, "collar"),
            (hm_y + 0.008, hm_z - 0.004, 0.064 * sc_w * col_rad_Scale, 0.062 * col_rad_Scale, 0.065 * col_rad_Scale, "collar"),
            (hm_y - 0.028, hm_z - 0.006, 0.056 * sc_w, 0.055, 0.056, "collar_in"),
            (hm_y - 0.062, hm_z - 0.010, 0.036 * sc_w, 0.036, 0.036, "collar_in"),
        ]

        t_rings: list[list[Any]] = []
        for si, (gy, zc, rx, rzf, rzb, zone) in enumerate(torso_stations):
            ring = []
            for j in range(n_seg):
                theta = (j / n_seg) * 2.0 * math.pi
                st = math.sin(theta)
                ct = math.cos(theta)
                rz = rzf if ct >= 0.0 else rzb

                sx = math.copysign(abs(st) ** 0.88, st) if zone in ("top", "hem", "pants") else st
                sz = math.copysign(abs(ct) ** 0.90, ct) if zone in ("top", "hem", "pants") else ct
                gx = rx * sx
                gz = zc + rz * sz

                if si in (7, 8, 9) and ct > 0.15:
                    if not is_male and si == 8:
                        bust = gauss(abs(gx), 0.065, 0.038) * (ct ** 1.4)
                        gz += 0.023 * bust
                        gy_adj = -0.005 * bust
                    else:
                        pec = gauss(abs(gx), 0.074, 0.046) * (ct ** 1.4)
                        gz += 0.010 * pec
                        gy_adj = 0.0
                else:
                    gy_adj = 0.0

                # Natural seated abdominal fabric folds
                if zone == "top" and si in (5, 6, 7):
                    gz += 0.0038 * math.sin(theta * 6.0 + si * 1.5) * (0.45 + 0.55 * max(0.0, ct))

                if si in (12, 13, 14) and ct > 0.35 and not is_turtleneck:
                    v_dip = 0.024 if idx in (1, 4) else (0.020 if idx == 5 else 0.016)
                    dip_scale = 1.0 if si == 13 else 0.55
                    gy_adj -= v_dip * dip_scale * ((ct - 0.35) / 0.65) ** 1.4

                ring.append(bm.verts.new(g2b(gx, gy + gy_adj, gz)))
            t_rings.append(ring)

        for cap_ring, rev, uv_r in ((t_rings[0], True, UV_PANTS), (t_rings[-1], False, UV_INNER_DARK)):
            c = sum((v.co for v in cap_ring), Vector((0.0, 0.0, 0.0))) / n_seg
            vc = bm.verts.new(c)
            for j in range(n_seg):
                jn = (j + 1) % n_seg
                f = bm.faces.new((cap_ring[jn], cap_ring[j], vc) if rev else (cap_ring[j], cap_ring[jn], vc))
                f.smooth = True
                assign_cap_uv(f, uv_layer, uv_r)

        n_t_rings = len(t_rings)
        for si in range(n_t_rings - 1):
            z_next = torso_stations[si + 1][5]
            va = min(0.98, max(0.02, (torso_stations[si][0] - 0.51) / 0.65))
            vb = min(0.98, max(0.02, (torso_stations[si + 1][0] - 0.51) / 0.65))
            for j in range(n_seg):
                jn = (j + 1) % n_seg
                if z_next == "pants":
                    uv_r = UV_PANTS
                elif z_next == "collar_in":
                    uv_r = UV_TOP if is_turtleneck else UV_INNER_DARK
                elif z_next == "hem" and idx in (2, 3):
                    uv_r = UV_ACCENT if idx == 3 else UV_TOP
                else:
                    uv_r = base_top_uv

                f = bm.faces.new((t_rings[si][j], t_rings[si][jn], t_rings[si + 1][jn], t_rings[si + 1][j]))
                f.smooth = True
                ua = abs(1.0 - 2.0 * (j / n_seg))
                ub = abs(1.0 - 2.0 * ((j + 1) / n_seg))
                assign_quad_uv(f, uv_layer, uv_r, ua, ub, va, vb)

        # Seated Tailored Trousers (with front ironed crease + cuff) & Structured Shoes (sole welt + heel block)
        for side in (-1.0, 1.0):
            hx = side * (0.092 if is_male else 0.082)
            kx = side * (0.104 if is_male else 0.091)
            ax = side * (0.098 if is_male else 0.086)
            th_s = 1.0 if is_male else 0.90

            leg_stations = [
                (hx,        0.576, -0.025, 0.082 * th_s, 0.062 * th_s, "pants"),
                (hx * 1.02, 0.574, +0.105, 0.077 * th_s, 0.058 * th_s, "pants"),
                (kx * 0.98, 0.568, +0.242, 0.069 * th_s, 0.056 * th_s, "pants"),
                (kx,        0.548, +0.348, 0.061 * th_s, 0.058 * th_s, "pants"),
                (kx,        0.485, +0.366, 0.057 * th_s, 0.059 * th_s, "pants"),
                (ax * 1.01, 0.365, +0.352, 0.055 * th_s, 0.058 * th_s, "pants"),
                (ax,        0.215, +0.338, 0.047 * th_s, 0.049 * th_s, "pants"),
                (ax,        0.132, +0.332, 0.048 * th_s, 0.050 * th_s, "pants"),
                (ax,        0.118, +0.332, 0.049 * th_s, 0.051 * th_s, "pants"),
                (ax,        0.116, +0.332, 0.037 * th_s, 0.039 * th_s, "sock"),
                (ax,        0.082, +0.334, 0.039 * th_s, 0.043 * th_s, "sock"),
            ]

            n_lseg = 12
            l_pts_b = [Vector(g2b(st[0], st[1], st[2])) for st in leg_stations]
            l_rings: list[list[Any]] = []
            prev_n = Vector(g2b(1.0, 0.0, 0.0))
            for li in range(len(leg_stations)):
                if li == 0:
                    tan = (l_pts_b[1] - l_pts_b[0]).normalized()
                elif li == len(leg_stations) - 1:
                    tan = (l_pts_b[-1] - l_pts_b[-2]).normalized()
                else:
                    tan = (l_pts_b[li + 1] - l_pts_b[li - 1]).normalized()
                lat_n = (prev_n - tan * prev_n.dot(tan)).normalized()
                prev_n = lat_n
                bin_n = tan.cross(lat_n).normalized()

                rx, ry = leg_stations[li][3], leg_stations[li][4]
                is_pants_zone = leg_stations[li][5] == "pants"
                lring = []
                for j in range(n_lseg):
                    ang = (j / n_lseg) * 2.0 * math.pi
                    ca, sa = math.cos(ang), math.sin(ang)
                    # Subtle tailored trouser front/back press crease
                    crease = 1.04 if (is_pants_zone and abs(ca) < 0.28) else 1.0
                    co = l_pts_b[li] + lat_n * (rx * ca) + bin_n * (ry * sa * crease)
                    lring.append(bm.verts.new(co))
                l_rings.append(lring)

            vc_hip = bm.verts.new(l_pts_b[0])
            for j in range(n_lseg):
                jn = (j + 1) % n_lseg
                f = bm.faces.new((l_rings[0][jn], l_rings[0][j], vc_hip))
                f.smooth = True
                assign_cap_uv(f, uv_layer, UV_PANTS)

            for li in range(len(l_rings) - 1):
                uv_r = UV_INNER_DARK if leg_stations[li + 1][5] == "sock" else UV_PANTS
                va = li / (len(l_rings) - 1)
                vb = (li + 1) / (len(l_rings) - 1)
                for j in range(n_lseg):
                    jn = (j + 1) % n_lseg
                    f = bm.faces.new((l_rings[li][j], l_rings[li][jn], l_rings[li + 1][jn], l_rings[li + 1][j]))
                    f.smooth = True
                    assign_quad_uv(f, uv_layer, uv_r, abs(1.0 - 2.0 * (j / n_lseg)), abs(1.0 - 2.0 * ((j + 1) / n_lseg)), va, vb)

            # Structured 3D Shoe Upper + Distinct Flat Outsole Welt Platform
            shoe_w = 0.047 * th_s
            is_sneaker = idx in (2, 3) or cid in ("m1", "m4", "f4")
            sole_uv = UV_SHIRT_W if is_sneaker else UV_INNER_DARK
            shoe_stations = [
                (0.280, 0.016, 0.080, shoe_w * 0.74),
                (0.318, 0.016, 0.092, shoe_w * 0.94),
                (0.368, 0.015, 0.076, shoe_w * 0.96),
                (0.425, 0.015, 0.050, shoe_w * 0.98),
                (0.474, 0.016, 0.036, shoe_w * 0.80),
                (0.496, 0.019, 0.027, shoe_w * 0.44),
            ]
            s_rings: list[list[Any]] = []
            n_sseg = 10
            for gz_s, yb, yt, hw in shoe_stations:
                yc = 0.5 * (yb + yt)
                hy = 0.5 * (yt - yb)
                sring = []
                for j in range(n_sseg):
                    ang = (j / n_sseg) * 2.0 * math.pi
                    ca, sa = math.cos(ang), math.sin(ang)
                    gy_p = yc + (hy * (sa ** 0.78) if sa >= 0 else -hy * (abs(sa) ** 0.25))
                    gx_p = ax + hw * ca
                    sring.append(bm.verts.new(g2b(gx_p, max(0.014, gy_p), gz_s)))
                s_rings.append(sring)

            for si_s in range(len(s_rings) - 1):
                va = si_s / (len(s_rings) - 1)
                vb = (si_s + 1) / (len(s_rings) - 1)
                for j in range(n_sseg):
                    jn = (j + 1) % n_sseg
                    f = bm.faces.new((s_rings[si_s][j], s_rings[si_s][jn], s_rings[si_s + 1][jn], s_rings[si_s + 1][j]))
                    f.smooth = True
                    assign_quad_uv(f, uv_layer, UV_LEATHER, abs(1.0 - 2.0 * (j / n_sseg)), abs(1.0 - 2.0 * ((j + 1) / n_sseg)), va, vb)

            for cap_ring, rev in ((s_rings[0], True), (s_rings[-1], False)):
                c = sum((v.co for v in cap_ring), Vector((0.0, 0.0, 0.0))) / n_sseg
                vc = bm.verts.new(c)
                for j in range(n_sseg):
                    jn = (j + 1) % n_sseg
                    f = bm.faces.new((cap_ring[jn], cap_ring[j], vc) if rev else (cap_ring[j], cap_ring[jn], vc))
                    f.smooth = True
                    assign_cap_uv(f, uv_layer, UV_LEATHER)

            # Crisp outsole platform & dress heel block underneath (`y = 0.002 .. 0.017m`)
            sole_pts = [
                ((ax, 0.010, 0.278), shoe_w * 0.78, 0.008),
                ((ax, 0.009, 0.325), shoe_w * 0.98, 0.008),
                ((ax, 0.009, 0.425), shoe_w * 1.03, 0.0075),
                ((ax, 0.010, 0.478), shoe_w * 0.84, 0.007),
                ((ax, 0.013, 0.499), shoe_w * 0.46, 0.006),
            ]
            add_tapered_tube(bm, sole_pts, n_seg=8, uv_rect=sole_uv, flatten_normal=(0.0, 1.0, 0.0))

        # Tier-Specific Tailored Garment Collars, Plackets, Lapels & Signature 3D Accessories (`1..5`)
        chest_z = (0.131 if is_male else 0.137) * drape + 0.012

        if accessory == "lanyard":
            # Crisp proud 3D folded Oxford shirt collar wings + front button placket
            for sgn in (-1.0, 1.0):
                add_tapered_tube(bm, [
                    ((0.000, hm_y + 0.006, hm_z - 0.074), 0.016, 0.0042),
                    ((sgn * 0.072, hm_y + 0.008, hm_z + 0.004), 0.020, 0.0045),
                    ((sgn * 0.056, hm_y - 0.020, hm_z + 0.066), 0.021, 0.0045),
                    ((sgn * 0.024, hm_y - 0.048, hm_z + 0.079), 0.012, 0.0036),
                ], n_seg=6, uv_rect=UV_TOP, flatten_normal=(sgn * 0.55, 0.2, 0.8))
            add_tapered_tube(bm, [
                ((0.0, hm_y - 0.048, hm_z + 0.074), 0.012, 0.0026),
                ((0.0, hm_y - 0.180, chest_z + 0.008), 0.012, 0.0026),
                ((0.0, 0.600,        chest_z - 0.006), 0.012, 0.0026),
            ], n_seg=6, uv_rect=UV_TOP, flatten_normal=(0.0, 0.0, 1.0))

            lanyard_pts = [
                (( 0.000, hm_y + 0.004, hm_z - 0.076), 0.0068, 0.0022),
                ((+0.074, hm_y - 0.008, hm_z + 0.010), 0.0068, 0.0022),
                ((+0.046, hm_y - 0.092, chest_z + 0.004), 0.0068, 0.0022),
                (( 0.000, hm_y - 0.192, chest_z + 0.012), 0.0068, 0.0022),
                ((-0.046, hm_y - 0.092, chest_z + 0.004), 0.0068, 0.0022),
                ((-0.074, hm_y - 0.008, hm_z + 0.010), 0.0068, 0.0022),
                (( 0.000, hm_y + 0.004, hm_z - 0.076), 0.0068, 0.0022),
            ]
            add_tapered_tube(bm, lanyard_pts, n_seg=6, uv_rect=UV_ACCENT, cap_ends=False)
            add_tapered_tube(bm, [
                ((0.0, hm_y - 0.188, chest_z + 0.012), 0.006, 0.0038),
                ((0.0, hm_y - 0.208, chest_z + 0.013), 0.005, 0.0034),
            ], n_seg=6, uv_rect=UV_METAL)
            bw, bh, bt = 0.032, 0.044, 0.0026
            by_c = hm_y - 0.254
            bz_c = chest_z + 0.013
            b_box = bmesh.ops.create_cube(bm, size=1.0)
            b_verts = b_box["verts"]
            for v in b_verts:
                gx_l = v.co.x * (2.0 * bw)
                gy_l = by_c + v.co.z * (2.0 * bh)
                gz_l = bz_c - v.co.y * (2.0 * bt) - (0.04 * (gy_l - by_c))
                v.co = Vector(g2b(gx_l, gy_l, gz_l))
            for f in bm.faces:
                if all(v in b_verts for v in f.verts):
                    f.smooth = False
                    if f.normal.y < -0.5:
                        u0, v0, u1, v1 = UV_BADGE
                        for loop in f.loops:
                            gx_v, gy_v, _ = b2g(loop.vert.co)
                            uu = u0 + (u1 - u0) * max(0.0, min(1.0, (gx_v + bw) / (2.0 * bw)))
                            vv = v0 + (v1 - v0) * max(0.0, min(1.0, (gy_v - (by_c - bh)) / (2.0 * bh)))
                            loop[uv_layer].uv = (uu, vv)
                    else:
                        assign_face_box_uv(f, uv_layer, UV_METAL)

        elif accessory == "eyemask":
            # Draped hoodie hood around back/shoulders + drawstring cords + front kangaroo hoodie pocket
            # (Note: the 3D quilted sleep mask itself is built onto `HeadMount` on the forehead!)
            hood_pts = [
                ((-0.064, hm_y - 0.016, hm_z + 0.052), 0.017, 0.010),
                ((-0.096, hm_y + 0.006, hm_z - 0.026), 0.028, 0.017),
                ((-0.060, hm_y - 0.008, hm_z - 0.100), 0.036, 0.023),
                (( 0.000, hm_y - 0.026, hm_z - 0.120), 0.040, 0.025),
                ((+0.060, hm_y - 0.008, hm_z - 0.100), 0.036, 0.023),
                ((+0.096, hm_y + 0.006, hm_z - 0.026), 0.028, 0.017),
                ((+0.064, hm_y - 0.016, hm_z + 0.052), 0.017, 0.010),
            ]
            add_tapered_tube(bm, hood_pts, n_seg=8, uv_rect=UV_TOP)

            for sgn in (-1.0, 1.0):
                add_tapered_tube(bm, [
                    ((sgn * 0.036, hm_y - 0.036, hm_z + 0.066), 0.0034, 0.0034),
                    ((sgn * 0.038, hm_y - 0.130, chest_z + 0.012), 0.0034, 0.0034),
                    ((sgn * 0.037, hm_y - 0.164, chest_z + 0.013), 0.0034, 0.0034),
                ], n_seg=6, uv_rect=UV_ACCENT)
                add_tapered_tube(bm, [
                    ((sgn * 0.037, hm_y - 0.164, chest_z + 0.013), 0.0040, 0.0040),
                    ((sgn * 0.037, hm_y - 0.178, chest_z + 0.013), 0.0036, 0.0036),
                ], n_seg=6, uv_rect=UV_METAL)

            # Sleek flat-sewn trapezoidal kangaroo patch pocket seam
            add_tapered_tube(bm, [
                ((0.0, 0.618, chest_z - 0.012), 0.098 * sc_w, 0.0035),
                ((0.0, 0.682, chest_z - 0.006), 0.092 * sc_w, 0.0040),
                ((0.0, 0.728, chest_z - 0.004), 0.064 * sc_w, 0.0035),
            ], n_seg=8, uv_rect=UV_TOP, flatten_normal=(0.0, 0.0, 1.0))

        elif accessory == "headphones":
            # Zip-up track/cardigan center metal zipper + stand collar + sleek flat-swiveled graphite studio ANC headphones
            add_tapered_tube(bm, [
                ((0.0, hm_y - 0.030, hm_z + 0.064), 0.0038, 0.0024),
                ((0.0, hm_y - 0.180, chest_z + 0.010), 0.0038, 0.0024),
                ((0.0, 0.605,        chest_z - 0.010), 0.0038, 0.0024),
            ], n_seg=6, uv_rect=UV_METAL, flatten_normal=(0.0, 0.0, 1.0))
            build_sleek_studio_headphones(bm, uv_layer, hm_y, hm_z, chest_z)

        elif accessory == "tie":
            bust_clear = chest_z + (0.016 if not is_male else 0.010)
            if cid == "m3":
                # Architect's sleek ribbed turtleneck + tailored dark blazer lapels
                tn_pts = []
                for k in range(15):
                    a = (k / 14.0) * 2.0 * math.pi
                    tn_pts.append(((0.052 * math.sin(a), hm_y + 0.006, hm_z - 0.004 + 0.052 * math.cos(a)), 0.020, 0.010))
                add_tapered_tube(bm, tn_pts, n_seg=8, uv_rect=UV_INNER_DARK, cap_ends=False)
                for sgn in (-1.0, 1.0):
                    add_tapered_tube(bm, [
                        ((0.000, hm_y + 0.004, hm_z - 0.072), 0.015, 0.0045),
                        ((sgn * 0.072, hm_y - 0.008, hm_z + 0.016), 0.020, 0.0055),
                        ((sgn * 0.056, hm_y - 0.110, bust_clear - 0.001), 0.024, 0.0055),
                        ((sgn * 0.014, hm_y - 0.245, bust_clear + 0.002), 0.011, 0.0038),
                    ], n_seg=6, uv_rect=UV_TOP, flatten_normal=(sgn * 0.35, 0.0, 0.94))
            else:
                # Smooth crisp white dress-shirt front plastron bib (replaces jagged stair-stepped cylinder faces!)
                add_tapered_tube(bm, [
                    ((0.0, hm_y - 0.018, hm_z + 0.058),       0.044, 0.0045),
                    ((0.0, hm_y - 0.095, bust_clear - 0.005), 0.046, 0.0050),
                    ((0.0, hm_y - 0.185, bust_clear - 0.004), 0.028, 0.0045),
                    ((0.0, hm_y - 0.255, bust_clear - 0.005), 0.009, 0.0035),
                ], n_seg=8, uv_rect=UV_SHIRT_W, flatten_normal=(0.0, 0.0, 1.0))

                # Crisp 3D folded white dress-shirt collar wings (`UV_SHIRT_W`)
                for sgn in (-1.0, 1.0):
                    add_tapered_tube(bm, [
                        ((0.000, hm_y + 0.006, hm_z - 0.062), 0.014, 0.0032),
                        ((sgn * 0.056, hm_y + 0.008, hm_z + 0.004), 0.016, 0.0036),
                        ((sgn * 0.044, hm_y - 0.016, hm_z + 0.056), 0.017, 0.0036),
                        ((sgn * 0.020, hm_y - 0.040, hm_z + 0.066), 0.010, 0.0028),
                    ], n_seg=6, uv_rect=UV_SHIRT_W, flatten_normal=(sgn * 0.5, 0.2, 0.85))

                # Tailored notched suit blazer lapels (`UV_TOP` / `UV_ACCENT`) framing the shirt bib cleanly
                for sgn in (-1.0, 1.0):
                    lapel_uv = UV_ACCENT if cid == "f2" else UV_TOP
                    add_tapered_tube(bm, [
                        ((0.000, hm_y + 0.006, hm_z - 0.072), 0.015, 0.0045),
                        ((sgn * 0.072, hm_y - 0.008, hm_z + 0.016), 0.020, 0.0052),
                        ((sgn * 0.056, hm_y - 0.105, bust_clear + 0.001), 0.024, 0.0055),
                        ((sgn * 0.014, hm_y - 0.248, bust_clear + 0.003), 0.011, 0.0038),
                    ], n_seg=6, uv_rect=lapel_uv, flatten_normal=(sgn * 0.3, 0.0, 0.95))

                if cid == "f2":
                    pend_pts = [
                        ((-0.044, hm_y - 0.018, hm_z + 0.058), 0.0026, 0.0026),
                        (( 0.000, hm_y - 0.086, bust_clear + 0.004), 0.0048, 0.0048),
                        ((+0.044, hm_y - 0.018, hm_z + 0.058), 0.0026, 0.0026),
                    ]
                    add_tapered_tube(bm, pend_pts, n_seg=6, uv_rect=UV_METAL)
                else:
                    # Crisp Windsor tie knot + flat silk tie blade
                    add_tapered_tube(bm, [
                        ((0.0, hm_y - 0.024, hm_z + 0.066),       0.014, 0.0065),
                        ((0.0, hm_y - 0.046, hm_z + 0.073),       0.010, 0.0050),
                        ((0.0, hm_y - 0.145, bust_clear + 0.006), 0.019, 0.0035),
                        ((0.0, hm_y - 0.242, bust_clear + 0.004), 0.022, 0.0032),
                        ((0.0, hm_y - 0.280, bust_clear + 0.000), 0.004, 0.0022),
                    ], n_seg=6, uv_rect=UV_ACCENT, flatten_normal=(0.0, 0.0, 1.0))

        elif accessory == "blanket":
            # Soft Natural Deltoid-Draped Fleece Overtime Throw Blanket:
            # Wraps organically over upper shoulders & upper arms (`sh_x + 0.068`), soft undulating gravity folds,
            # thin subtle 7mm contrast whip-stitch edge (NOT thick stiff life-vest stripes!).
            bust_z_extra = 0.018 if not is_male else 0.005
            shawl_profile = [
                (hm_y + 0.006, 0.082 * sc_w, 0.080,                0.084,  0.25, 1.75),
                (hm_y - 0.012, 0.118 * sc_w, 0.098,                0.102,  0.20, 1.80),
                (sh_y + 0.032, sh_x + 0.036, 0.128,                0.130,  0.12, 1.88),
                (sh_y - 0.020, sh_x + 0.082, 0.150 + bust_z_extra, 0.146,  0.04, 1.98),
                (sh_y - 0.105, sh_x + 0.080, 0.156 + bust_z_extra, 0.154, -0.04, 2.07),
                (sh_y - 0.190, sh_x + 0.062, 0.156 + bust_z_extra, 0.158, -0.08, 2.12),
                (sh_y - 0.212, sh_x + 0.052, 0.154 + bust_z_extra, 0.156, -0.09, 2.13),
            ]
            w_samples = [0.0, 0.018] + [0.018 + (0.964 * k / 15.0) for k in range(1, 15)] + [0.982, 1.0]
            n_sr = len(shawl_profile)
            n_sw = len(w_samples)
            fleece_thick = 0.011
            outer_g: list[list[Any]] = []
            inner_g: list[list[Any]] = []

            for sri, (gy_s, rx_s, rzf_s, rzb_s, th0, th1) in enumerate(shawl_profile):
                v_frac = sri / (n_sr - 1)
                oring, iring = [], []
                for w in w_samples:
                    theta = (th0 + (th1 - th0) * w) * math.pi
                    st, ct = math.sin(theta), math.cos(theta)
                    rz_base = rzf_s if ct >= 0.0 else rzb_s

                    overlap_lift = 0.019 * smoothstep(0.66, 1.0, w) * smoothstep(0.12, 0.82, v_frac)
                    back_drop = -0.036 * max(0.0, -ct) * v_frac
                    front_v_drop = -0.048 * (smoothstep(0.24, 0.0, w) + 1.22 * smoothstep(0.72, 1.0, w)) * (v_frac ** 1.1)
                    hem_wave = 0.011 * math.sin(w * 9.0 * math.pi + 0.6) * (v_frac ** 1.6)
                    fold = (0.0085 * math.sin(w * 7.0 * math.pi + 0.4) + 0.0045 * math.cos(w * 13.0 * math.pi)) * (v_frac ** 0.85)

                    sx = math.copysign(abs(st) ** 0.92, st)
                    sz = math.copysign(abs(ct) ** 0.92, ct)

                    rx_o = rx_s + fold + overlap_lift * 0.35
                    rz_o = rz_base + fold + overlap_lift
                    gx_o = rx_o * sx
                    gz_o = 0.015 + rz_o * sz

                    rx_i = max(0.04, rx_o - fleece_thick)
                    rz_i = max(0.04, rz_o - fleece_thick)
                    gx_i = rx_i * sx
                    gz_i = 0.015 + rz_i * sz

                    gy_pt = gy_s + back_drop + front_v_drop + hem_wave
                    oring.append(bm.verts.new(g2b(gx_o, gy_pt, gz_o)))
                    iring.append(bm.verts.new(g2b(gx_i, gy_pt, gz_i)))
                outer_g.append(oring)
                inner_g.append(iring)

            for sri in range(n_sr - 1):
                is_bot_trim = (sri == n_sr - 2)
                va = sri / (n_sr - 1)
                vb = (sri + 1) / (n_sr - 1)
                for j in range(n_sw - 1):
                    is_edge_piping = (j == 0) or (j == n_sw - 2)
                    uv_r = UV_ACCENT if (is_bot_trim or is_edge_piping) else UV_TOP
                    ua = abs(1.0 - 2.0 * w_samples[j])
                    ub = abs(1.0 - 2.0 * w_samples[j + 1])

                    fo = bm.faces.new((outer_g[sri][j], outer_g[sri + 1][j], outer_g[sri + 1][j + 1], outer_g[sri][j + 1]))
                    fo.smooth = True
                    assign_quad_uv(fo, uv_layer, uv_r, ua, ub, va, vb)

                    fi = bm.faces.new((inner_g[sri][j], inner_g[sri][j + 1], inner_g[sri + 1][j + 1], inner_g[sri + 1][j]))
                    fi.smooth = True
                    assign_quad_uv(fi, uv_layer, UV_INNER_DARK, ua, ub, va, vb)

            for j in range(n_sw - 1):
                ua, ub = w_samples[j], w_samples[j + 1]
                ft = bm.faces.new((outer_g[0][j], outer_g[0][j + 1], inner_g[0][j + 1], inner_g[0][j]))
                ft.smooth = True
                assign_quad_uv(ft, uv_layer, UV_TOP, ua, ub, 0.2, 0.8)

                fb = bm.faces.new((outer_g[-1][j], inner_g[-1][j], inner_g[-1][j + 1], outer_g[-1][j + 1]))
                fb.smooth = True
                assign_quad_uv(fb, uv_layer, UV_ACCENT, ua, ub, 0.2, 0.8)

            for sri in range(n_sr - 1):
                va, vb = sri / (n_sr - 1), (sri + 1) / (n_sr - 1)
                fl = bm.faces.new((outer_g[sri][0], inner_g[sri][0], inner_g[sri + 1][0], outer_g[sri + 1][0]))
                fl.smooth = True
                assign_quad_uv(fl, uv_layer, UV_ACCENT, 0.2, 0.8, va, vb)

                fr = bm.faces.new((outer_g[sri][-1], outer_g[sri + 1][-1], inner_g[sri + 1][-1], inner_g[sri][-1]))
                fr.smooth = True
                assign_quad_uv(fr, uv_layer, UV_ACCENT, 0.2, 0.8, va, vb)

            btn_co = b2g(outer_g[4][n_sw - 3].co)
            add_tapered_tube(bm, [
                ((btn_co[0], btn_co[1], btn_co[2] - 0.002), 0.0085, 0.0085),
                ((btn_co[0], btn_co[1], btn_co[2] + 0.004), 0.0085, 0.0085),
            ], n_seg=8, uv_rect=UV_METAL)

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

        body_mesh = bpy.data.meshes.new(f"Outfit_{cid}_{idx}_BodyMesh")
        bm.to_mesh(body_mesh)
        bm.free()

        body_obj = bpy.data.objects.new(f"Outfit_{cid}_{idx}_Body", body_mesh)
        bpy.context.collection.objects.link(body_obj)
        body_obj.data.materials.append(outfit_mat)
        shade_smooth_and_subsurf(body_obj, levels=1)
        return body_obj

    def build_outfit_glb(ch: dict[str, Any], idx: int) -> pathlib.Path:
        reset_scene()
        cid = ch["short"]
        gender = ch["gender"]
        is_male = gender == "male"
        tpl = OUTFIT_PALETTES[idx]
        pal = tpl["chars"][cid]

        outfit_mat = make_pbr_material(
            f"Outfit_{cid}_{idx}_Mat",
            CACHE_DIR / f"outfit_{cid}_{idx}_albedo.png",
            CACHE_DIR / f"outfit_{cid}_{idx}_normal.png",
            CACHE_DIR / f"outfit_{cid}_{idx}_roughness.png",
            metallic=0.03,
            normal_strength=0.88,
        )

        build_seated_torso_legs_and_garment(cid, gender, idx, tpl["accessory"], outfit_mat)

        hm_pos = (0.0, 1.132, 0.030) if is_male else (0.0, 1.090, 0.030)
        la_pos = (+0.186, 1.036, 0.015) if is_male else (+0.164, 1.000, 0.015)
        ra_pos = (-0.186, 1.036, 0.015) if is_male else (-0.164, 1.000, 0.015)

        head_mount = bpy.data.objects.new("HeadMount", None)
        head_mount.location = g2b(*hm_pos)
        bpy.context.collection.objects.link(head_mount)

        # Attach outfit_2 forehead-pushed 3D sleep mask directly to `HeadMount` so it turns with the head!
        if tpl["accessory"] == "eyemask":
            mask_obj = build_forehead_sleep_mask_object(cid, is_male, outfit_mat)
            mask_obj.parent = head_mount
            mask_obj.matrix_parent_inverse = Matrix.Identity(4)
            mask_obj.location = (0.0, 0.0, 0.0)

        left_arm = bpy.data.objects.new("LeftArm", None)
        left_arm.location = g2b(*la_pos)
        bpy.context.collection.objects.link(left_arm)

        right_arm = bpy.data.objects.new("RightArm", None)
        right_arm.location = g2b(*ra_pos)
        bpy.context.collection.objects.link(right_arm)

        is_blanket = (idx == 5)
        la_mesh_obj = build_arm_with_5finger_hand(+1.0, is_male, pal["rolled"], is_blanket, outfit_mat)
        la_mesh_obj.parent = left_arm
        la_mesh_obj.matrix_parent_inverse = Matrix.Identity(4)
        la_mesh_obj.location = (0.0, 0.0, 0.0)

        ra_mesh_obj = build_arm_with_5finger_hand(-1.0, is_male, pal["rolled"], is_blanket, outfit_mat)
        ra_mesh_obj.parent = right_arm
        ra_mesh_obj.matrix_parent_inverse = Matrix.Identity(4)
        ra_mesh_obj.location = (0.0, 0.0, 0.0)

        out_path = MODELS_DIR / "outfits" / f"{cid}_{idx}.glb"
        export_glb(out_path, quantize_albedo=True)
        return out_path

    # -----------------------------------------------------------------------
    # 3. REALISTIC ANODIZED ALUMINUM LAPTOP & TITANIUM SMARTPHONE PROPS
    # -----------------------------------------------------------------------

    def add_beveled_box_to_bmesh(
        bm: Any,
        uv_layer: Any,
        center_g: tuple[float, float, float],
        size_g: tuple[float, float, float],
        rot_x_deg: float,
        pivot_g: tuple[float, float, float],
        bevel_width: float,
        uv_body: tuple[float, float, float, float],
        front_uv: tuple[float, float, float, float] | None = None,
        front_axis: str = "+Z",
    ) -> None:
        before_verts = set(bm.verts)
        res = bmesh.ops.create_cube(bm, size=1.0)
        verts = res["verts"]
        sx, sy, sz = size_g
        cx, cy, cz = center_g
        px, py, pz = pivot_g
        rad = math.radians(rot_x_deg)
        ca, sa = math.cos(rad), math.sin(rad)

        init_set = set(verts)
        edges = [e for e in bm.edges if e.verts[0] in init_set and e.verts[1] in init_set]
        for v in verts:
            v.co.x *= sx
            v.co.y *= sz
            v.co.z *= sy

        if bevel_width > 0:
            bmesh.ops.bevel(bm, geom=edges, offset=bevel_width, segments=2, affect="EDGES")
        vert_set = set(bm.verts) - before_verts

        for v in vert_set:
            lx = cx + v.co.x - px
            ly = cy + v.co.z - py
            lz = cz - v.co.y - pz
            ry = ly * ca - lz * sa + py
            rz = ly * sa + lz * ca + pz
            rx = lx + px
            v.co = Vector(g2b(rx, ry, rz))

        for f in bm.faces:
            if all(v in vert_set for v in f.verts):
                f.smooth = True
                is_target = False
                if front_uv is not None:
                    if front_axis == "+Y" and f.normal.z > 0.85:
                        is_target = True
                    elif front_axis == "+Z" and f.normal.y < -0.70:
                        is_target = True
                if is_target and front_uv is not None:
                    u0, v0, u1, v1 = front_uv
                    g_pts = [b2g(lp.vert.co) for lp in f.loops]
                    xs = [p[0] for p in g_pts]
                    ys = [p[1] if front_axis == "+Z" else -p[2] for p in g_pts]
                    xmin, xmax = min(xs), max(xs)
                    ymin, ymax = min(ys), max(ys)
                    for lp, p in zip(f.loops, g_pts):
                        yv = p[1] if front_axis == "+Z" else -p[2]
                        uu = u0 + (u1 - u0) * ((p[0] - xmin) / max(1e-5, xmax - xmin))
                        vv = v0 + (v1 - v0) * ((yv - ymin) / max(1e-5, ymax - ymin))
                        lp[uv_layer].uv = (uu, vv)
                else:
                    assign_face_box_uv(f, uv_layer, uv_body, scale=4.0)

    def build_props_glbs() -> list[pathlib.Path]:
        reset_scene()
        lap_mat = make_pbr_material(
            "OvertimeLaptopMat",
            CACHE_DIR / "prop_laptop_albedo.png",
            CACHE_DIR / "prop_laptop_normal.png",
            CACHE_DIR / "prop_laptop_roughness.png",
            metallic=0.72,
            normal_strength=0.65,
            emissive_png=CACHE_DIR / "prop_laptop_emissive.png",
            emissive_strength=1.15,
        )
        bm = bmesh.new()
        uv_l = bm.loops.layers.uv.verify()
        uv_alum = (0.03, 0.03, 0.47, 0.47)
        uv_keys = (0.52, 0.03, 0.98, 0.47)
        uv_scr  = (0.02, 0.52, 0.98, 0.98)

        add_beveled_box_to_bmesh(bm, uv_l, (0.0, 0.007, 0.0), (0.340, 0.013, 0.236), 0.0, (0, 0, 0), 0.0025, uv_alum)
        add_beveled_box_to_bmesh(bm, uv_l, (0.0, 0.0132, -0.020), (0.292, 0.002, 0.122), 0.0, (0, 0, 0), 0.0005, uv_alum, front_uv=uv_keys, front_axis="+Y")
        add_beveled_box_to_bmesh(bm, uv_l, (0.0, 0.0136, +0.076), (0.118, 0.001, 0.062), 0.0, (0, 0, 0), 0.0004, uv_alum)
        add_beveled_box_to_bmesh(bm, uv_l, (0.0, 0.013, -0.112), (0.260, 0.009, 0.012), 0.0, (0, 0, 0), 0.003, uv_alum)
        add_beveled_box_to_bmesh(bm, uv_l, (0.0, 0.124, -0.115), (0.340, 0.222, 0.007), -16.0, (0.0, 0.014, -0.114), 0.0022, uv_alum)
        add_beveled_box_to_bmesh(bm, uv_l, (0.0, 0.125, -0.111), (0.324, 0.204, 0.0015), -16.0, (0.0, 0.014, -0.114), 0.0, uv_alum, front_uv=uv_scr, front_axis="+Z")

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        lmesh = bpy.data.meshes.new("OvertimeLaptopMesh")
        bm.to_mesh(lmesh)
        bm.free()
        lobj = bpy.data.objects.new("OvertimeLaptop", lmesh)
        bpy.context.collection.objects.link(lobj)
        lobj.data.materials.append(lap_mat)
        lap_path = MODELS_DIR / "props" / "laptop.glb"
        export_glb(lap_path, quantize_albedo=True)

        reset_scene()
        ph_mat = make_pbr_material(
            "OvertimePhoneMat",
            CACHE_DIR / "prop_phone_albedo.png",
            CACHE_DIR / "prop_phone_normal.png",
            CACHE_DIR / "prop_phone_roughness.png",
            metallic=0.78,
            normal_strength=0.55,
            emissive_png=CACHE_DIR / "prop_phone_emissive.png",
            emissive_strength=1.20,
        )
        bm = bmesh.new()
        uv_p = bm.loops.layers.uv.verify()
        uv_ti   = (0.54, 0.54, 0.96, 0.96)
        uv_lens = (0.54, 0.04, 0.96, 0.46)
        uv_lock = (0.02, 0.02, 0.48, 0.98)

        add_beveled_box_to_bmesh(bm, uv_p, (0.0, 0.0, 0.0), (0.075, 0.146, 0.0086), 0.0, (0, 0, 0), 0.0022, uv_ti)
        add_beveled_box_to_bmesh(bm, uv_p, (0.016, 0.048, -0.0052), (0.028, 0.030, 0.0022), 0.0, (0, 0, 0), 0.0008, uv_lens)
        for lx, ly in ((0.009, 0.055), (0.009, 0.041), (0.022, 0.048)):
            add_beveled_box_to_bmesh(bm, uv_p, (lx, ly, -0.0066), (0.009, 0.009, 0.0016), 0.0, (0, 0, 0), 0.002, uv_lens)
        add_beveled_box_to_bmesh(bm, uv_p, (0.0, 0.0, +0.0045), (0.069, 0.140, 0.0008), 0.0, (0, 0, 0), 0.0, uv_ti, front_uv=uv_lock, front_axis="+Z")

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        pmesh = bpy.data.meshes.new("OvertimePhoneMesh")
        bm.to_mesh(pmesh)
        bm.free()
        pobj = bpy.data.objects.new("OvertimeSmartphone", pmesh)
        bpy.context.collection.objects.link(pobj)
        pobj.data.materials.append(ph_mat)
        ph_path = MODELS_DIR / "props" / "phone.glb"
        export_glb(ph_path, quantize_albedo=True)

        return [lap_path, ph_path]

    # -----------------------------------------------------------------------
    # Execute Asset Generation
    # -----------------------------------------------------------------------
    print("[Blender] Building 8 photorealistic 360°-sculpted character heads (jaw undercut + 5.8cm 3D ears)...")
    for ch in CHARACTERS:
        p = build_character_head_glb(ch)
        print(f"  -> {p.relative_to(PROJECT_ROOT)} ({p.stat().st_size // 1024} KB)")

    if sample_only:
        print("[Blender] Sample mode: building 8 representative outfits (tiers 1..5 across all 8 chars)...")
        for i, ch in enumerate(CHARACTERS):
            idx = (i % 5) + 1
            p = build_outfit_glb(ch, idx)
            print(f"  -> {p.relative_to(PROJECT_ROOT)} ({p.stat().st_size // 1024} KB)")
    else:
        print("[Blender] Full production mode: building all 40 tailored outfits...")
        for ch in CHARACTERS:
            for idx in range(1, 6):
                build_outfit_glb(ch, idx)
            print(f"  -> Completed outfits 1..5 for {ch['short']}")

    print("[Blender] Building anodized laptop & smartphone props...")
    for p in build_props_glbs():
        print(f"  -> {p.relative_to(PROJECT_ROOT)} ({p.stat().st_size // 1024} KB)")

    if render_qa:
        render_qa_contact_sheets(sample_only=sample_only)


# ===========================================================================
# PHASE 3: Cycles Path-Traced Beauty Verification Contact Sheets
# ===========================================================================

def render_qa_contact_sheets(sample_only: bool = False) -> None:
    import bpy
    from mathutils import Vector
    from PIL import Image, ImageDraw

    def setup_studio_scene(res_x: int, res_y: int, samples: int = 28) -> Any:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        scn = bpy.context.scene
        scn.render.engine = "CYCLES"
        scn.cycles.device = "CPU"
        scn.cycles.samples = samples
        scn.cycles.use_denoising = False
        scn.render.resolution_x = res_x
        scn.render.resolution_y = res_y
        scn.view_settings.view_transform = "Filmic"
        scn.view_settings.look = "Medium High Contrast"

        world = bpy.data.worlds.new("QAWorld")
        world.use_nodes = True
        bg = world.node_tree.nodes.get("Background")
        if bg:
            bg.inputs[0].default_value = (0.055, 0.068, 0.092, 1.0)
            bg.inputs[1].default_value = 0.85
        scn.world = world

        lights = [
            ("KeyLight",  ( 2.2, -3.2, 2.3), 240.0, (1.0, 0.95, 0.89), 2.4),
            ("FillLight", (-2.6, -2.8, 1.6), 135.0, (0.84, 0.91, 1.0), 2.5),
            ("RimLight",  ( 0.0,  2.6, 2.2), 165.0, (0.95, 0.96, 1.0), 2.0),
        ]
        for lname, loc, energy, col, sz in lights:
            ld = bpy.data.lights.new(lname, type="AREA")
            ld.energy = energy
            ld.color = col
            ld.size = sz
            lo = bpy.data.objects.new(lname, ld)
            lo.location = loc
            lo.rotation_euler = (Vector((0.0, 0.0, 1.05)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
            bpy.context.collection.objects.link(lo)
        return scn

    def import_assembled_avatar(cid: str, outfit_idx: int, x_offset: float, yaw_deg: float) -> Any:
        out_glb = MODELS_DIR / "outfits" / f"{cid}_{outfit_idx}.glb"
        head_glb = MODELS_DIR / "chars" / f"{cid}_base.glb"

        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(out_glb))
        outfit_objs = list(set(bpy.data.objects) - before)

        rig_root = bpy.data.objects.new(f"AvatarRoot_{cid}_{yaw_deg}", None)
        bpy.context.collection.objects.link(rig_root)

        head_mount = None
        for o in outfit_objs:
            if o.parent is None:
                o.parent = rig_root
            if o.name.startswith("HeadMount"):
                head_mount = o

        before_h = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(head_glb))
        head_objs = list(set(bpy.data.objects) - before_h)
        for ho in head_objs:
            if ho.parent is None and head_mount is not None:
                ho.parent = head_mount

        rig_root.location = (x_offset, 0.0, 0.0)
        rig_root.rotation_euler = (0.0, 0.0, math.radians(yaw_deg))
        return rig_root

    def point_camera(scn: Any, loc: tuple[float, float, float], target: tuple[float, float, float], ortho_scale: float) -> None:
        cd = bpy.data.cameras.new("QACam")
        cd.type = "ORTHO"
        cd.ortho_scale = ortho_scale
        co = bpy.data.objects.new("QACam", cd)
        co.location = loc
        co.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        bpy.context.collection.objects.link(co)
        scn.camera = co

    print("[QA Render] Rendering close-up portrait sheet -> /tmp/qa_blender_heads.png ...")
    row_imgs = []
    for row_idx, subset in enumerate((CHARACTERS[:4], CHARACTERS[4:])):
        scn = setup_studio_scene(1800, 520, samples=28)
        for rx_l in (-1.2, 1.2):
            ld = bpy.data.lights.new(f"BFront_{rx_l}", type="AREA")
            ld.energy = 82.0
            ld.size = 2.2
            lo = bpy.data.objects.new(f"BFront_{rx_l}", ld)
            lo.location = (rx_l, -2.4, 1.30)
            lo.rotation_euler = (Vector((rx_l, 0.0, 1.22)) - Vector(lo.location)).to_track_quat("-Z", "Y").to_euler()
            bpy.context.collection.objects.link(lo)

        for col_i, ch in enumerate(subset):
            cid = ch["short"]
            global_i = row_idx * 4 + col_i
            out_i = (global_i % 5) + 1
            bx = -1.38 + col_i * 0.92
            import_assembled_avatar(cid, out_i, bx - 0.195, 0.0)
            import_assembled_avatar(cid, out_i, bx + 0.195, -36.0)

        target_z = 1.18 if row_idx == 0 else 1.14
        point_camera(scn, (0.0, -2.5, target_z), (0.0, 0.0, target_z), ortho_scale=3.70)
        part_path = f"/tmp/qa_heads_row_{row_idx}.png"
        scn.render.filepath = part_path
        bpy.ops.render.render(write_still=True)
        im_r = Image.open(part_path).convert("RGB")
        dr_r = ImageDraw.Draw(im_r)
        for col_i, ch in enumerate(subset):
            global_i = row_idx * 4 + col_i
            out_i = (global_i % 5) + 1
            dr_r.text((30 + col_i * 450, 14), f"{ch['short']} ({ch['hairStyle']}) + outfit_{out_i} [Front / 3-4]", fill=(235, 242, 255))
        row_imgs.append(im_r)

    heads_sheet = Image.new("RGB", (1800, 1040), (16, 20, 28))
    heads_sheet.paste(row_imgs[0], (0, 0))
    heads_sheet.paste(row_imgs[1], (0, 520))
    heads_sheet.save("/tmp/qa_blender_heads.png")

    print("[QA Render] Rendering seated full-body + walnut table-rim contact sheet -> /tmp/qa_blender_fullbody.png ...")
    fb_pairs = (
        [
            [("m1", 1, 0.0), ("m1", 1, -46.0), ("f1", 2, -32.0), ("m2", 3, -32.0), ("m3", 4, -32.0)],
            [("m4", 5, -32.0), ("f2", 1, -32.0), ("f3", 2, -32.0), ("f4", 3, -38.0)],
        ]
        if sample_only
        else [
            [("m1", 1, 0.0), ("m1", 1, -46.0), ("f1", 2, -32.0), ("m2", 3, -32.0), ("m3", 4, -32.0)],
            [("f2", 4, -32.0), ("f3", 5, -32.0), ("f4", 1, -32.0), ("m4", 5, -36.0)],
        ]
    )

    fb_rows = []
    for r_i, specs in enumerate(fb_pairs):
        scn = setup_studio_scene(1800, 620, samples=26)
        dark_mat = bpy.data.materials.new("DarkChairRef")
        dark_mat.use_nodes = True
        dark_mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.04, 0.05, 0.07, 1.0)

        walnut_ref_mat = bpy.data.materials.new("WalnutTableRimRef")
        walnut_ref_mat.use_nodes = True
        walnut_ref_mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.16, 0.09, 0.05, 1.0)
        walnut_ref_mat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.42

        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.0, 0.002))
        floor = bpy.context.active_object
        floor.scale = (6.0, 2.5, 0.004)
        floor.data.materials.append(dark_mat)

        n_it = len(specs)
        for k, (cid, oidx, yaw) in enumerate(specs):
            bx = -(n_it - 1) * 0.44 + k * 0.88
            rig = import_assembled_avatar(cid, oidx, bx, yaw)

            bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.0, 0.48))
            pad = bpy.context.active_object
            pad.scale = (0.45, 0.42, 0.068)
            pad.parent = rig
            pad.data.materials.append(dark_mat)

            # True walnut table rim strip at z_avatar = +0.37..+0.63m, top surface at y_world = 0.822m!
            bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -0.50, 0.804))
            tbl_strip = bpy.context.active_object
            tbl_strip.scale = (0.58, 0.26, 0.036)
            tbl_strip.parent = rig
            tbl_strip.data.materials.append(walnut_ref_mat)

        if r_i == 1:
            bpy.ops.import_scene.gltf(filepath=str(MODELS_DIR / "props" / "laptop.glb"))
            for o in bpy.context.selected_objects:
                if o.parent is None:
                    o.location = (1.72, -0.15, 0.82)
                    o.rotation_euler = (0.0, 0.0, math.radians(-18.0))
            bpy.ops.import_scene.gltf(filepath=str(MODELS_DIR / "props" / "phone.glb"))
            for o in bpy.context.selected_objects:
                if o.parent is None:
                    o.location = (1.98, -0.22, 0.94)
                    o.rotation_euler = (math.radians(-12.0), 0.0, math.radians(-15.0))

        point_camera(scn, (0.0, -3.6, 0.74), (0.12 if r_i == 1 else 0.0, 0.0, 0.72), ortho_scale=4.65)
        part_p = f"/tmp/qa_fb_row_{r_i}.png"
        scn.render.filepath = part_p
        bpy.ops.render.render(write_still=True)
        im_fb = Image.open(part_p).convert("RGB")
        dr_fb = ImageDraw.Draw(im_fb)
        lbl = "  |  ".join(f"{c}_{oi} ({int(yw)}°)" for c, oi, yw in specs)
        if r_i == 1:
            lbl += "  |  props: laptop.glb + phone.glb"
        dr_fb.text((24, 14), lbl, fill=(235, 242, 255))
        fb_rows.append(im_fb)

    fb_sheet = Image.new("RGB", (1800, 1240), (16, 20, 28))
    fb_sheet.paste(fb_rows[0], (0, 0))
    fb_sheet.paste(fb_rows[1], (0, 620))
    fb_sheet.save("/tmp/qa_blender_fullbody.png")


def main() -> None:
    args = sys.argv[1:]
    if "--inside-blender" in args:
        idx = args.index("--inside-blender")
        sub_args = args[idx + 1 :]
        run_inside_blender(
            sample_only="--sample" in sub_args,
            render_qa="--render-qa" in sub_args,
        )
        return

    print("[1/2] Caching calibrated 100%-PNG PBR facial, hair, garment & prop atlases...")
    prepare_all_png_textures()

    blender_cmd = [
        "/usr/bin/blender",
        "--background",
        "--python",
        str(pathlib.Path(__file__).resolve()),
        "--",
        "--inside-blender",
        *args,
    ]
    print("[2/2] Launching headless Blender 3.4 sculpting & GLB export pipeline...")
    subprocess.run(blender_cmd, check=True)


if __name__ == "__main__":
    main()
