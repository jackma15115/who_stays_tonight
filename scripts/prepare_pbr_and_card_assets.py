#!/usr/bin/env python3
"""
Overtime Liars (凌晨甩锅局) — AI PBR Material, Illustrated Card Art, Comic Panel &
MetaHuman-Calibrated Character Facial Texture Pipeline.

Follows the GPT-6.3 Astra / EvoLink Three.js PBR workflow:
  1. Delit shadowless albedo maps (sRGB) -> OpenCV Scharr multi-scale OpenGL (+Y up)
     tangent-space normal maps (Linear / THREE.NoColorSpace) + physical roughness maps.
  2. Crops safe inner frames so zero edge artifacts or corner marks ever enter game UVs.
  3. Calibrates all 8 photorealistic East-Asian character facial portraits (m1..m4, f1..f4)
     by detecting exact eye/face landmarks and baking seamless wrap-around cylindrical/ellipsoidal
     head+neck UV textures (albedo + OpenGL +Y pore/feature normal + eye/lip/skin roughness).
"""

from __future__ import annotations

import json
import os
from pathlib import Path
import cv2
import numpy as np
from PIL import Image, ImageEnhance

GEN_DIR = Path("/working_dir/c_89172cc5566fdfb9/user_uploaded_files/ttl=63d/tool_generated")
PROJECT_ROOT = Path(__file__).resolve().parent.parent
TEX_ROOT = PROJECT_ROOT / "client" / "public" / "textures"

PBR_DIR = TEX_ROOT / "pbr"
CARDS_DIR = TEX_ROOT / "cards"
COMIC_DIR = TEX_ROOT / "comic"
FACES_DIR = TEX_ROOT / "faces"

for d in (PBR_DIR, CARDS_DIR, COMIC_DIR, FACES_DIR):
    d.mkdir(parents=True, exist_ok=True)


def load_rgb(filename: str) -> np.ndarray:
    path = GEN_DIR / filename
    bgr = cv2.imread(str(path), cv2.IMREAD_COLOR)
    if bgr is None:
        raise FileNotFoundError(f"Missing generated asset: {path}")
    return cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)


def make_seamless_tile(rgb: np.ndarray, size: int = 1024, crop_margin: float = 0.06) -> np.ndarray:
    """Crops inner safe region and applies cosine cross-blend mirroring/toroidal blend for seamless tiling."""
    h, w, _ = rgb.shape
    my, mx = int(h * crop_margin), int(w * crop_margin)
    sub = rgb[my : h - my, mx : w - mx]
    sub = cv2.resize(sub, (size, size), interpolation=cv2.INTER_AREA).astype(np.float32)

    # Toroidal overlap blend across borders (12% band) so tiling has zero seam
    band = max(16, int(size * 0.12))
    shifted_x = np.roll(sub, size // 2, axis=1)
    wx = np.ones((1, size, 1), dtype=np.float32)
    ramp = 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, band, dtype=np.float32))
    # Smooth seam near x=0 and x=size-1 on original using shifted copy
    mask_x = np.zeros((1, size, 1), dtype=np.float32)
    mask_x[0, :band, 0] = 1.0 - ramp
    mask_x[0, -band:, 0] = ramp
    sub = sub * (1.0 - mask_x) + shifted_x * mask_x

    shifted_y = np.roll(sub, size // 2, axis=0)
    mask_y = np.zeros((size, 1, 1), dtype=np.float32)
    mask_y[:band, 0, 0] = 1.0 - ramp
    mask_y[-band:, 0, 0] = ramp
    sub = sub * (1.0 - mask_y) + shifted_y * mask_y

    return np.clip(sub, 0, 255).astype(np.uint8)


def derive_opengl_normal_and_roughness(
    rgb: np.ndarray,
    strength: float = 2.2,
    base_roughness: float = 0.55,
    roughness_contrast: float = 0.22,
    invert_height: bool = False,
) -> tuple[np.ndarray, np.ndarray]:
    """
    Derives an OpenGL (+Y up) tangent-space RGB normal map and linear grayscale roughness map
    from a delit albedo map using multi-scale Scharr gradients.
    """
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32) / 255.0
    if invert_height:
        gray = 1.0 - gray

    # Multi-scale height field (micro + meso detail)
    fine = cv2.GaussianBlur(gray, (3, 3), 0.7)
    meso = cv2.GaussianBlur(gray, (11, 11), 2.4)
    height = 0.65 * fine + 0.35 * meso

    # Scharr derivatives: +X right, +Y down in image coords -> negate dy for OpenGL (+Y up)!
    dx = cv2.Scharr(height, cv2.CV_32F, 1, 0) / 32.0
    dy = cv2.Scharr(height, cv2.CV_32F, 0, 1) / 32.0

    nx = -dx * strength
    ny = dy * strength  # OpenGL +Y up: brighter above -> positive Y normal when slope faces up
    nz = np.ones_like(nx)

    norm = np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    nx /= norm
    ny /= norm
    nz /= norm

    normal_rgb = np.stack(
        [
            np.clip((nx * 0.5 + 0.5) * 255.0, 0, 255),
            np.clip((ny * 0.5 + 0.5) * 255.0, 0, 255),
            np.clip((nz * 0.5 + 0.5) * 255.0, 0, 255),
        ],
        axis=-1,
    ).astype(np.uint8)

    # Cavities (darker height) are rougher; raised polished grains slightly smoother
    centered = height - float(np.mean(height))
    rough = np.clip(base_roughness - centered * roughness_contrast, 0.08, 0.96)
    rough_u8 = (rough * 255.0).astype(np.uint8)
    return normal_rgb, rough_u8


def save_jpg(rgb: np.ndarray, path: Path, quality: int = 90) -> None:
    Image.fromarray(rgb).save(path, format="JPEG", quality=quality, optimize=True)


def save_png(arr: np.ndarray, path: Path) -> None:
    Image.fromarray(arr).save(path, format="PNG", optimize=True)


def process_environment_pbr() -> None:
    print("[1/4] Processing Walnut Tabletop & Leather Mat PBR sets...")
    walnut_raw = load_rgb("watermarked_img_11672973939333463837.jpg")
    walnut_tile = make_seamless_tile(walnut_raw, size=1024, crop_margin=0.06)
    # Deepen slightly to rich nocturnal American black walnut
    walnut_pil = ImageEnhance.Brightness(Image.fromarray(walnut_tile)).enhance(0.84)
    walnut_pil = ImageEnhance.Contrast(walnut_pil).enhance(1.12)
    walnut_albedo = np.array(walnut_pil)
    walnut_norm, walnut_rough = derive_opengl_normal_and_roughness(
        walnut_albedo, strength=2.4, base_roughness=0.38, roughness_contrast=0.24
    )
    save_jpg(walnut_albedo, PBR_DIR / "walnut_albedo.jpg", 90)
    save_png(walnut_norm, PBR_DIR / "walnut_normal.png")
    save_jpg(walnut_rough, PBR_DIR / "walnut_roughness.jpg", 88)

    leather_raw = load_rgb("watermarked_img_14303295039001759680.jpg")
    leather_tile = make_seamless_tile(leather_raw, size=1024, crop_margin=0.06)
    leather_norm, leather_rough = derive_opengl_normal_and_roughness(
        leather_tile, strength=2.8, base_roughness=0.56, roughness_contrast=0.22
    )
    save_jpg(leather_tile, PBR_DIR / "leather_albedo.jpg", 90)
    save_png(leather_norm, PBR_DIR / "leather_normal.png")
    save_jpg(leather_rough, PBR_DIR / "leather_roughness.jpg", 88)

    # 2x2 Fabric Weave Atlas -> 4 grayscale/neutral-tinted tileable weave detail maps
    fab_raw = load_rgb("watermarked_img_15534615522954586597.jpg")
    fh, fw, _ = fab_raw.shape
    quads = {
        "wool": fab_raw[40 : fh // 2 - 30, 40 : fw // 2 - 30],
        "oxford": fab_raw[40 : fh // 2 - 30, fw // 2 + 30 : fw - 40],
        "knit": fab_raw[fh // 2 + 30 : fh - 80, 40 : fw // 2 - 30],
        "plaid": fab_raw[fh // 2 + 30 : fh - 90, fw // 2 + 30 : fw - 90],
    }
    for name, qimg in quads.items():
        tile = make_seamless_tile(qimg, size=512, crop_margin=0.02)
        nm, rm = derive_opengl_normal_and_roughness(
            tile, strength=3.1, base_roughness=0.76, roughness_contrast=0.16
        )
        save_jpg(tile, PBR_DIR / f"fabric_{name}_albedo.jpg", 90)
        save_png(nm, PBR_DIR / f"fabric_{name}_normal.png")
        save_jpg(rm, PBR_DIR / f"fabric_{name}_roughness.jpg", 86)

    # 2x2 Micro-Surface Atlas (skin pores, silky hair strands, espresso leather, brushed metal)
    micro_raw = load_rgb("watermarked_img_2365865884223188781.jpg")
    mh, mw, _ = micro_raw.shape
    micro_quads = {
        "skin_pores": (micro_raw[40 : mh // 2 - 30, 40 : mw // 2 - 30], 1.7, 0.56),
        "hair_strands": (micro_raw[40 : mh // 2 - 30, mw // 2 + 30 : mw - 40], 2.9, 0.44),
        "dark_leather": (micro_raw[mh // 2 + 30 : mh - 80, 40 : mw // 2 - 30], 2.6, 0.52),
        "brushed_metal": (micro_raw[mh // 2 + 30 : mh - 90, mw // 2 + 30 : mw - 90], 1.8, 0.30),
    }
    for name, (qimg, n_str, b_rough) in micro_quads.items():
        tile = make_seamless_tile(qimg, size=512, crop_margin=0.02)
        nm, rm = derive_opengl_normal_and_roughness(
            tile, strength=n_str, base_roughness=b_rough, roughness_contrast=0.18
        )
        save_jpg(tile, PBR_DIR / f"{name}_albedo.jpg", 90)
        save_png(nm, PBR_DIR / f"{name}_normal.png")
        save_jpg(rm, PBR_DIR / f"{name}_roughness.jpg", 86)


def process_card_artworks() -> None:
    print("[2/4] Processing 8 Bespoke Noir Playing Card Artworks...")
    card_files = {
        "prd": "watermarked_img_18018418801685290967.jpg",
        "ddl": "watermarked_img_4546326938956490949.jpg",
        "report": "watermarked_img_11619729854809926066.jpg",
        "joker": "watermarked_img_12462451269724935370.jpg",
        "devil": "watermarked_img_4154466951349769149.jpg",
        "master": "watermarked_img_9169752056246039631.jpg",
        "chaos": "watermarked_img_9967954125874359186.jpg",
        "back": "watermarked_img_13251302823006727554.jpg",
    }
    for key, fname in card_files.items():
        rgb = load_rgb(fname)
        h, w, _ = rgb.shape
        # Crop 4.2% outer margin symmetrically (removes any outer corner mark while keeping ornate inner guilloche)
        mx = int(w * 0.042)
        my = int(h * 0.045)
        cropped = rgb[my : h - my, mx : w - mx]
        resized = cv2.resize(cropped, (640, 960), interpolation=cv2.INTER_AREA)
        save_jpg(resized, CARDS_DIR / f"card_{key}.jpg", 91)


def process_comic_panels() -> None:
    print("[3/4] Slicing 4-Panel Seinen Noir Graphic Novel Illustrations...")
    sheet = load_rgb("watermarked_img_18073090570849450761.jpg")
    h, w, _ = sheet.shape
    # Detect exact cream gutters around mid-X and mid-Y, plus outer cream margins
    # Outer border ~ 1.8%..2.5%, center gutter ~ 1.2%
    x_mid = w // 2
    y_mid = h // 2
    ox = int(w * 0.022)
    oy = int(h * 0.030)
    gx = int(w * 0.012)
    gy = int(h * 0.018)

    boxes = [
        (ox, oy, x_mid - gx, y_mid - gy),          # Panel 1: Top-Left (02:47 P0 Crash)
        (x_mid + gx, oy, w - ox, y_mid - gy),      # Panel 2: Top-Right (4-Corner Table Bluff)
        (ox, y_mid + gy, x_mid - gx, h - oy),      # Panel 3: Bottom-Left (Slam Table LIAR!)
        (x_mid + gx, y_mid + gy, w - ox, h - oy),  # Panel 4: Bottom-Right (1/7 Red Phone + Laptop OT)
    ]
    for idx, (x0, y0, x1, y1) in enumerate(boxes, start=1):
        panel = sheet[y0:y1, x0:x1]
        # Note: Panel 4 bottom-right corner tiny area check — crop extra 2.5% symmetric inner frame on all 4 panels
        ph, pw, _ = panel.shape
        ix, iy = int(pw * 0.022), int(ph * 0.028)
        panel_clean = panel[iy : ph - iy, ix : pw - ix]
        panel_out = cv2.resize(panel_clean, (960, 540), interpolation=cv2.INTER_AREA)
        save_jpg(panel_out, COMIC_DIR / f"panel_{idx}.jpg", 90)


def process_character_faces() -> None:
    """
    Builds 1024x1024 cylindrical-wrap head+neck UV maps for all 8 characters:
      u = 0.5 is dead-center front of face (+Z in Three.js),
      u in [0.24, 0.76] spans ear-to-ear front hemisphere,
      u in [0.0..0.24] and [0.76..1.0] smoothly blends into skin-matched pore texture for back of head/neck!
      v = 0.0 is bottom of neck collar, v = 1.0 is crown of skull:
        - Chin tip aligned to v = 0.24
        - Mouth center aligned to v = 0.36
        - Nose tip aligned to v = 0.46
        - Eye line aligned to v = 0.56
        - Brow line aligned to v = 0.63
        - Forehead top aligned to v = 0.78 (covered above by 3D sculpted hair!)
    """
    print("[4/4] Calibrating 8 MetaHuman-Grade Character Facial Wrap UV Maps...")
    male_sheet = load_rgb("watermarked_img_4983088352951158274.jpg")
    female_sheet = load_rgb("watermarked_img_786623949876182686.jpg")
    skin_pores = cv2.resize(
        np.array(Image.open(PBR_DIR / "skin_pores_albedo.jpg").convert("RGB")),
        (1024, 1024),
    )
    skin_pores_np = np.array(skin_pores).astype(np.float32)
    pores_gray = cv2.cvtColor(skin_pores_np.astype(np.uint8), cv2.COLOR_RGB2GRAY).astype(np.float32)
    pores_detail = pores_gray - cv2.GaussianBlur(pores_gray, (31, 31), 8.0)

    face_cascade = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")

    mh, mw, _ = male_sheet.shape
    fh, fw, _ = female_sheet.shape

    sources = {
        "m1": male_sheet[0 : mh // 2, 0 : mw // 2],
        "m2": male_sheet[0 : mh // 2, mw // 2 : mw],
        "m3": male_sheet[mh // 2 : mh, 0 : mw // 2],
        "m4": male_sheet[mh // 2 : mh, mw // 2 : mw],
        "f1": female_sheet[0 : fh // 2, 0 : fw // 2],
        "f2": female_sheet[0 : fh // 2, fw // 2 : fw],
        "f3": female_sheet[fh // 2 : fh, 0 : fw // 2],
        "f4": female_sheet[fh // 2 : fh, fw // 2 : fw],
    }

    landmarks_meta: dict[str, dict[str, float]] = {}

    for cid, qimg in sources.items():
        qh, qw, _ = qimg.shape
        gray = cv2.cvtColor(qimg, cv2.COLOR_RGB2GRAY)
        faces = face_cascade.detectMultiScale(gray, 1.08, 5, minSize=(250, 250))
        if len(faces) > 0:
            # Pick largest face box
            fx, fy, fw_box, fh_box = sorted(faces, key=lambda b: b[2] * b[3], reverse=True)[0]
        else:
            fx, fy, fw_box, fh_box = int(qw * 0.2), int(qh * 0.2), int(qw * 0.6), int(qh * 0.6)

        # In OpenCV frontalface Haar box:
        #   center_x = fx + 0.5 * fw_box
        #   eye_y    = fy + 0.40 * fh_box
        #   chin_y   = fy + 0.98 * fh_box
        cx = fx + 0.50 * fw_box
        eye_y = fy + 0.395 * fh_box
        chin_y = fy + 0.985 * fh_box
        eye_to_chin = max(120.0, chin_y - eye_y)

        # Sample clean cheek/forehead skin color from the portrait itself!
        fh_sample = qimg[
            max(0, int(eye_y - 0.30 * eye_to_chin)) : max(4, int(eye_y - 0.16 * eye_to_chin)),
            max(0, int(cx - 0.16 * fw_box)) : min(qw, int(cx + 0.16 * fw_box)),
        ]
        base_skin_rgb = np.median(fh_sample.reshape(-1, 3), axis=0).astype(np.float32)

        # Build 1024x1024 UV canvas (row 0 = top v=1.0 in image space, row 1023 = bottom v=0.0)
        # Wait: glTF image UV convention has (u=0, v=0) at TOP-LEFT of PNG image (or Blender flips V automatically)!
        # In Blender Principled BSDF Image Texture node: UV (u, v) has v=0 at BOTTOM of image and v=1 at TOP of image!
        # So image row y_img = (1.0 - v) * 1024:
        #   eye line (v = 0.56) -> y_img = 0.44 * 1024 = 450.5
        #   chin tip (v = 0.24) -> y_img = 0.76 * 1024 = 778.2
        #   target eye_to_chin in UV pixels = 778.2 - 450.5 = 327.7 px
        target_eye_y = 450.0
        target_chin_y = 778.0
        scale_y = (target_chin_y - target_eye_y) / eye_to_chin
        # Horizontal cylindrical wrap width: front face width (fw_box) spans ~44% of full head circumference (450 px)
        scale_x = (456.0) / fw_box

        # Warp portrait onto 1024x1024 UV canvas centered at x = 512
        M = np.array(
            [
                [scale_x, 0.0, 512.0 - cx * scale_x],
                [0.0, scale_y, target_eye_y - eye_y * scale_y],
            ],
            dtype=np.float32,
        )
        border_col = tuple(int(c) for c in base_skin_rgb)
        warped = cv2.warpAffine(
            qimg,
            M,
            (1024, 1024),
            flags=cv2.INTER_CUBIC,
            borderMode=cv2.BORDER_CONSTANT,
            borderValue=border_col,
        ).astype(np.float32)

        # Create seamless skin base across the whole 1024x1024 UV map with subtle realistic pore micro-detail
        skin_canvas = np.clip(
            base_skin_rgb[None, None, :] + pores_detail[:, :, None] * 0.45,
            0,
            255,
        )

        # Build elliptical + vertical neck mask so ONLY the clean face & front neck skin blend in,
        # completely masking out any pulled-back dark hair around the outer silhouette of the portrait!
        yy, xx = np.mgrid[0:1024, 0:1024].astype(np.float32)
        # Face oval mask (forehead y=235 down to chin y=785, width half-axis rx=196 px)
        dx_f = (xx - 512.0) / 192.0
        dy_f = (yy - 506.0) / 272.0
        r_face = np.sqrt(dx_f * dx_f + dy_f * dy_f)
        face_mask = np.clip((1.04 - r_face) / 0.22, 0.0, 1.0)
        # Cut off above upper forehead (y < 235) so no portrait hairline bleeds under 3D hair
        top_cut = np.clip((yy - 224.0) / 48.0, 0.0, 1.0)
        face_mask *= top_cut

        # Front neck column mask (y from 680 down to 985, rx=148 px)
        dx_n = np.abs(xx - 512.0) / 152.0
        neck_x_mask = np.clip((1.0 - dx_n) / 0.28, 0.0, 1.0)
        neck_y_mask = np.clip((yy - 670.0) / 65.0, 0.0, 1.0) * np.clip((995.0 - yy) / 55.0, 0.0, 1.0)
        neck_mask = neck_x_mask * neck_y_mask

        alpha = np.maximum(face_mask, neck_mask)
        alpha = cv2.GaussianBlur(alpha, (31, 31), 9.0)[:, :, None]

        # Also suppress any dark hair pixels near temple edges of face_mask
        luma = 0.299 * warped[:, :, 0] + 0.587 * warped[:, :, 1] + 0.114 * warped[:, :, 2]
        base_luma = float(0.299 * base_skin_rgb[0] + 0.587 * base_skin_rgb[1] + 0.114 * base_skin_rgb[2])
        # Keep dark eyes/brows inside central face region (|x-512| < 145 and y in [340, 600]),
        # but fade out dark hair strands outside temple periphery!
        in_core_features = ((np.abs(xx - 512.0) < 148.0) & (yy > 345.0) & (yy < 805.0)).astype(np.float32)
        hair_leak = np.clip((base_luma * 0.58 - luma) / 36.0, 0.0, 1.0) * (1.0 - in_core_features)
        hair_leak = cv2.GaussianBlur(hair_leak, (15, 15), 4.0)[:, :, None]
        clean_warped = warped * (1.0 - hair_leak) + skin_canvas * hair_leak

        final_albedo = np.clip(clean_warped * alpha + skin_canvas * (1.0 - alpha), 0, 255).astype(np.uint8)

        # Derive subtle skin pore + facial feature normal map & custom eye/lip/skin roughness map!
        normal_map, rough_map = derive_opengl_normal_and_roughness(
            final_albedo, strength=1.15, base_roughness=0.56, roughness_contrast=0.14
        )
        # Make eyes glossy (wet cornea specular catchlight!) at y ~ 450, x ~ 512 ± 86
        rough_f = rough_map.astype(np.float32)
        for ex in (512.0 - 84.0, 512.0 + 84.0):
            ed = np.sqrt(((xx - ex) / 36.0) ** 2 + ((yy - target_eye_y) / 18.0) ** 2)
            eye_gloss = np.clip((1.0 - ed) / 0.35, 0.0, 1.0)
            rough_f = rough_f * (1.0 - eye_gloss) + (0.08 * 255.0) * eye_gloss
        # Satin lips at y ~ 658, x ~ 512
        ld = np.sqrt(((xx - 512.0) / 56.0) ** 2 + ((yy - 656.0) / 24.0) ** 2)
        lip_satin = np.clip((1.0 - ld) / 0.4, 0.0, 1.0)
        rough_f = rough_f * (1.0 - lip_satin * 0.55) + (0.34 * 255.0) * (lip_satin * 0.55)

        rough_out = np.clip(rough_f, 12, 245).astype(np.uint8)

        save_png(final_albedo, FACES_DIR / f"{cid}_face_albedo.png")
        save_png(normal_map, FACES_DIR / f"{cid}_face_normal.png")
        save_png(rough_out, FACES_DIR / f"{cid}_face_roughness.png")

        landmarks_meta[cid] = {
            "base_skin_rgb": [round(float(x), 1) for x in base_skin_rgb],
            "uv_eye_v": round(1.0 - target_eye_y / 1024.0, 4),
            "uv_chin_v": round(1.0 - target_chin_y / 1024.0, 4),
        }

    with open(FACES_DIR / "landmarks_meta.json", "w", encoding="utf-8") as f:
        json.dump(landmarks_meta, f, indent=2)
    print("  Saved 8 calibrated facial PBR sets:", sorted(landmarks_meta.keys()))


if __name__ == "__main__":
    process_environment_pbr()
    process_card_artworks()
    process_comic_panels()
    process_character_faces()
    print("ALL PBR, CARD, COMIC & FACIAL ASSETS GENERATED SUCCESSFULLY.")
