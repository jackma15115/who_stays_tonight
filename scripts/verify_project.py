#!/usr/bin/env python3
"""
Overtime Liars (凌晨甩锅局) Automated QA Verification Suite
Checks:
  1. All 50 .glb 3D models (header, JSON/BIN chunks, geometry, embedded PNG, rig nodes)
  2. D1 SQL migration (migrations/0001_init.sql) in sqlite3 + seed & schema verification
  3. i18n parity between zh and en dictionaries in shared/i18n.ts
  4. Static cross-checks across shared/ and migrations/
"""

from __future__ import annotations

import json
import pathlib
import re
import sqlite3
import struct
import sys
from typing import Any

PROJECT_ROOT = pathlib.Path(__file__).resolve().parent.parent
MODELS_ROOT = PROJECT_ROOT / "client" / "public"
SHARED_DIR = PROJECT_ROOT / "shared"
MIGRATION_SQL = PROJECT_ROOT / "migrations" / "0001_init.sql"

GLB_MAGIC = 0x46546C67  # 'glTF'
CHUNK_JSON = 0x4E4F534A  # 'JSON'
CHUNK_BIN = 0x004E4942   # 'BIN\0'
PNG_SIG = b"\x89PNG\r\n\x1a\n"
REQUIRED_OUTFIT_NODES = ("HeadMount", "LeftArm", "RightArm")


# ---------------------------------------------------------------------------
# Helpers for parsing shared/catalog.ts
# ---------------------------------------------------------------------------

def parse_catalog_ts(path: pathlib.Path) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    text = path.read_text(encoding="utf-8")

    # Parse CHARACTERS array
    char_block_m = re.search(
        r"export const CHARACTERS\s*:\s*readonly CharacterDef\[\]\s*=\s*\[(.*?)\];",
        text,
        re.DOTALL,
    )
    if not char_block_m:
        raise ValueError("Could not locate CHARACTERS array in shared/catalog.ts")

    characters: list[dict[str, Any]] = []
    char_re = re.compile(
        r"\{\s*id:\s*'([^']+)',\s*gender:\s*'([^']+)',\s*isDefault:\s*(true|false),\s*price:\s*(\d+),\s*"
        r"name:\s*\{\s*zh:\s*'([^']+)',\s*en:\s*'([^']+)'\s*\},\s*"
        r"role:\s*\{\s*zh:\s*'([^']+)',\s*en:\s*'([^']+)'\s*\},.*?"
        r"assetKey:\s*'([^']+)',?\s*\}",
        re.DOTALL,
    )
    for m in char_re.finditer(char_block_m.group(1)):
        characters.append(
            {
                "id": m.group(1),
                "gender": m.group(2),
                "isDefault": m.group(3) == "true",
                "price": int(m.group(4)),
                "name_zh": m.group(5),
                "name_en": m.group(6),
                "role_zh": m.group(7),
                "role_en": m.group(8),
                "assetKey": m.group(9),
            }
        )

    # Parse OUTFIT_TEMPLATES array
    tpl_block_m = re.search(
        r"const OUTFIT_TEMPLATES\s*:.*?=\s*\[(.*?)\n\];",
        text,
        re.DOTALL,
    )
    if not tpl_block_m:
        raise ValueError("Could not locate OUTFIT_TEMPLATES array in shared/catalog.ts")

    tpl_re = re.compile(
        r"idx:\s*(\d+),\s*tier:\s*(\d+),\s*price:\s*(\d+),.*?accessory:\s*'([^']+)',\s*palettes:\s*\{(.*?)\n\s*\},",
        re.DOTALL,
    )
    pal_re = re.compile(
        r"(char_[mf]\d+):\s*\{\s*zh:\s*'([^']+)',\s*en:\s*'([^']+)',\s*top:\s*'([^']+)',\s*acc:\s*'([^']+)',\s*pants:\s*'([^']+)'\s*\}"
    )

    templates: list[dict[str, Any]] = []
    for tm in tpl_re.finditer(tpl_block_m.group(1)):
        palettes: dict[str, dict[str, str]] = {}
        for pm in pal_re.finditer(tm.group(5)):
            palettes[pm.group(1)] = {
                "zh": pm.group(2),
                "en": pm.group(3),
                "top": pm.group(4),
                "acc": pm.group(5),
                "pants": pm.group(6),
            }
        templates.append(
            {
                "idx": int(tm.group(1)),
                "tier": int(tm.group(2)),
                "price": int(tm.group(3)),
                "accessory": tm.group(4),
                "palettes": palettes,
            }
        )

    outfits: list[dict[str, Any]] = []
    for c in characters:
        short_id = c["id"].replace("char_", "")
        for tpl in templates:
            p = tpl["palettes"].get(c["id"])
            if not p:
                raise ValueError(f"Missing palette for {c['id']} in template idx={tpl['idx']}")
            outfits.append(
                {
                    "id": f"outfit_{short_id}_{tpl['idx']}",
                    "charId": c["id"],
                    "gender": c["gender"],
                    "tier": tpl["tier"],
                    "price": tpl["price"],
                    "isDefault": c["isDefault"] and tpl["idx"] == 1,
                    "name_zh": p["zh"],
                    "name_en": p["en"],
                    "assetKey": f"models/outfits/{short_id}_{tpl['idx']}.glb",
                }
            )

    return characters, outfits


# ---------------------------------------------------------------------------
# 1. GLB 3D Model Verification
# ---------------------------------------------------------------------------

def verify_glb(asset_key: str, is_outfit: bool) -> tuple[bool, list[str], dict[str, Any]]:
    errors: list[str] = []
    stats: dict[str, Any] = {"assetKey": asset_key}
    full_path = MODELS_ROOT / asset_key

    if not full_path.is_file():
        return False, [f"File not found: {full_path}"], stats

    data = full_path.read_bytes()
    actual_size = len(data)
    stats["size"] = actual_size
    if actual_size < 20:
        return False, [f"File too small ({actual_size} bytes)"], stats

    magic, version, declared_len = struct.unpack_from("<III", data, 0)
    if magic != GLB_MAGIC:
        errors.append(f"Invalid GLB magic: 0x{magic:08X} (expected 0x{GLB_MAGIC:08X})")
    if version != 2:
        errors.append(f"Unsupported glTF version: {version} (expected 2)")
    if declared_len != actual_size:
        errors.append(f"Header length mismatch: declared={declared_len}, actual={actual_size}")

    # Parse chunks
    offset = 12
    json_chunk: dict[str, Any] | None = None
    bin_chunk: bytes | None = None

    while offset + 8 <= actual_size:
        chunk_len, chunk_type = struct.unpack_from("<II", data, offset)
        chunk_start = offset + 8
        chunk_end = chunk_start + chunk_len
        if chunk_end > actual_size:
            errors.append(f"Chunk at offset {offset} overruns EOF ({chunk_end} > {actual_size})")
            break
        payload = data[chunk_start:chunk_end]
        if chunk_type == CHUNK_JSON:
            try:
                json_chunk = json.loads(payload.decode("utf-8"))
            except Exception as exc:
                errors.append(f"Failed to parse JSON chunk: {exc}")
        elif chunk_type == CHUNK_BIN:
            bin_chunk = payload
        offset = chunk_end

    if json_chunk is None:
        return False, errors + ["Missing JSON chunk"], stats
    if bin_chunk is None:
        errors.append("Missing BIN chunk")

    # Verify non-empty required sections
    for field in ("meshes", "materials", "accessors", "bufferViews"):
        items = json_chunk.get(field)
        if not isinstance(items, list) or len(items) == 0:
            errors.append(f"Empty or missing '{field}'")
        stats[field] = len(items) if isinstance(items, list) else 0

    # Verify embedded PNG textures
    images = json_chunk.get("images", [])
    buffer_views = json_chunk.get("bufferViews", [])
    png_count = 0
    if not isinstance(images, list) or len(images) == 0:
        errors.append("No embedded images found")
    else:
        for idx, img in enumerate(images):
            mime = img.get("mimeType")
            bv_idx = img.get("bufferView")
            if mime != "image/png":
                errors.append(f"Image[{idx}] mimeType={mime!r} (expected 'image/png')")
                continue
            if bv_idx is None or not (0 <= bv_idx < len(buffer_views)):
                errors.append(f"Image[{idx}] has invalid bufferView={bv_idx!r}")
                continue
            if bin_chunk is not None:
                bv = buffer_views[bv_idx]
                bo = bv.get("byteOffset", 0)
                bl = bv.get("byteLength", 0)
                img_bytes = bin_chunk[bo : bo + bl]
                if not img_bytes.startswith(PNG_SIG):
                    errors.append(f"Image[{idx}] bufferView {bv_idx} does not start with PNG signature")
                else:
                    png_count += 1
    stats["png_images"] = png_count

    # Verify articulated nodes on outfits
    node_names = {n.get("name") for n in json_chunk.get("nodes", []) if isinstance(n, dict) and n.get("name")}
    stats["nodes"] = len(node_names)
    if is_outfit:
        missing_nodes = [n for n in REQUIRED_OUTFIT_NODES if n not in node_names]
        if missing_nodes:
            errors.append(f"Missing articulated outfit nodes: {missing_nodes}")

    return len(errors) == 0, errors, stats


def audit_glb_models(characters: list[dict[str, Any]], outfits: list[dict[str, Any]]) -> tuple[bool, dict[str, Any]]:
    expected_assets: list[tuple[str, bool]] = []
    for c in characters:
        expected_assets.append((c["assetKey"], False))
    for o in outfits:
        expected_assets.append((o["assetKey"], True))
    expected_assets.append(("models/props/laptop.glb", False))
    expected_assets.append(("models/props/phone.glb", False))

    failures: list[tuple[str, list[str]]] = []
    total_bytes = 0
    total_meshes = 0
    total_pngs = 0

    for asset_key, is_outfit in expected_assets:
        ok, errs, stats = verify_glb(asset_key, is_outfit)
        total_bytes += stats.get("size", 0)
        total_meshes += stats.get("meshes", 0)
        total_pngs += stats.get("png_images", 0)
        if not ok:
            failures.append((asset_key, errs))

    # Check for unexpected/extra .glb files on disk
    disk_files = sorted(
        p.relative_to(MODELS_ROOT).as_posix()
        for p in (MODELS_ROOT / "models").rglob("*.glb")
    )
    expected_set = {k for k, _ in expected_assets}
    extra_files = sorted(set(disk_files) - expected_set)

    summary = {
        "expected_count": len(expected_assets),
        "disk_count": len(disk_files),
        "passed_count": len(expected_assets) - len(failures),
        "failed_count": len(failures),
        "extra_files": extra_files,
        "total_bytes": total_bytes,
        "total_meshes": total_meshes,
        "total_pngs": total_pngs,
        "failures": failures,
    }
    return len(failures) == 0 and len(expected_assets) == 50, summary


# ---------------------------------------------------------------------------
# 2. D1 SQL Migration Verification
# ---------------------------------------------------------------------------

def audit_sql_migration(
    characters: list[dict[str, Any]], outfits: list[dict[str, Any]]
) -> tuple[bool, dict[str, Any]]:
    sql = MIGRATION_SQL.read_text(encoding="utf-8")
    conn = sqlite3.connect(":memory:")
    conn.execute("PRAGMA foreign_keys = ON;")

    issues: list[str] = []
    warnings: list[str] = []

    try:
        conn.executescript(sql)
    except Exception as exc:
        return False, {"error": f"SQL execution failed: {exc}", "issues": [str(exc)], "warnings": []}

    tables = {
        row[0]
        for row in conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
        ).fetchall()
    }

    table_columns: dict[str, list[str]] = {}
    for t in sorted(tables):
        cols = [r[1] for r in conn.execute(f"PRAGMA table_info({t})").fetchall()]
        table_columns[t] = cols

    expected_core_tables = {
        "users": [
            "id", "username", "password_hash", "password_salt", "coins",
            "rank_points", "region", "wins", "games_played",
            "equipped_char_id", "equipped_outfit_id", "preferred_lang", "created_at",
        ],
        "catalog_items": [
            "id", "item_type", "char_id", "gender", "tier", "price",
            "is_default", "name_zh", "name_en", "asset_key",
        ],
        "user_inventory": ["user_id", "item_id", "unlocked_at"],
        "match_logs": [
            "room_id", "winner_user_id", "mode", "game_mode",
            "human_count", "reward_coins", "ended_at",
        ],
        "friendships": ["user_id", "friend_id", "status", "created_at"],
        "room_invites": [
            "id", "from_user_id", "to_user_id", "room_id", "room_code",
            "game_mode", "created_at", "expires_at",
        ],
    }

    split_tables = {"characters", "outfits", "user_characters", "user_outfits"}
    if not split_tables.issubset(tables) and {"catalog_items", "user_inventory"}.issubset(tables):
        warnings.append(
            "Schema uses unified tables ('catalog_items' + 'user_inventory') instead of separate "
            "'characters', 'outfits', 'user_characters', 'user_outfits' tables."
        )

    for tbl, req_cols in expected_core_tables.items():
        if tbl not in tables:
            issues.append(f"Missing table: {tbl}")
            continue
        missing_cols = [c for c in req_cols if c not in table_columns[tbl]]
        if missing_cols:
            issues.append(f"Table '{tbl}' missing columns: {missing_cols}")

    seed_stats: dict[str, Any] = {}
    if "catalog_items" in tables:
        char_rows = conn.execute(
            "SELECT id, gender, price, is_default, name_zh, name_en, asset_key "
            "FROM catalog_items WHERE item_type = 'character'"
        ).fetchall()
        outfit_rows = conn.execute(
            "SELECT id, char_id, gender, tier, price, is_default, name_zh, name_en, asset_key "
            "FROM catalog_items WHERE item_type = 'outfit'"
        ).fetchall()

        male_chars = [r for r in char_rows if r[1] == "male"]
        female_chars = [r for r in char_rows if r[1] == "female"]
        default_free_chars = [r for r in char_rows if r[3] == 1 and r[2] == 0]

        outfits_per_char: dict[str, int] = {}
        for r in outfit_rows:
            outfits_per_char[r[1]] = outfits_per_char.get(r[1], 0) + 1

        seed_stats = {
            "characters_total": len(char_rows),
            "characters_male": len(male_chars),
            "characters_female": len(female_chars),
            "characters_default_free": len(default_free_chars),
            "outfits_total": len(outfit_rows),
            "outfits_per_char": outfits_per_char,
        }

        if len(char_rows) != 8:
            issues.append(f"Expected 8 seeded characters, got {len(char_rows)}")
        if len(male_chars) != 4 or len(female_chars) != 4:
            issues.append(f"Expected 4M/4F characters, got {len(male_chars)}M/{len(female_chars)}F")
        if len(default_free_chars) != 2:
            issues.append(f"Expected 2 default-free characters, got {len(default_free_chars)}")
        if len(outfit_rows) != 40:
            issues.append(f"Expected 40 seeded outfits, got {len(outfit_rows)}")
        bad_counts = {cid: cnt for cid, cnt in outfits_per_char.items() if cnt != 5}
        if bad_counts or len(outfits_per_char) != 8:
            issues.append(f"Expected 5 outfits for each of 8 characters, got {outfits_per_char}")

        sql_chars = {r[0]: r for r in char_rows}
        for c in characters:
            row = sql_chars.get(c["id"])
            if not row:
                issues.append(f"Catalog character {c['id']} missing in SQL seed")
                continue
            _, gender, price, is_def, n_zh, n_en, akey = row
            if (gender, price, bool(is_def), n_zh, n_en, akey) != (
                c["gender"], c["price"], c["isDefault"], c["name_zh"], c["name_en"], c["assetKey"]
            ):
                issues.append(f"Mismatch between catalog.ts and SQL for character {c['id']}")

        sql_outfits = {r[0]: r for r in outfit_rows}
        for o in outfits:
            row = sql_outfits.get(o["id"])
            if not row:
                issues.append(f"Catalog outfit {o['id']} missing in SQL seed")
                continue
            _, cid, gender, tier, price, is_def, n_zh, n_en, akey = row
            if (cid, gender, tier, price, bool(is_def), n_zh, n_en, akey) != (
                o["charId"], o["gender"], o["tier"], o["price"], o["isDefault"], o["name_zh"], o["name_en"], o["assetKey"]
            ):
                issues.append(f"Mismatch between catalog.ts and SQL for outfit {o['id']}")

    indexes = [
        r[0]
        for r in conn.execute(
            "SELECT name FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%'"
        ).fetchall()
    ]
    conn.close()

    return len(issues) == 0, {
        "tables": sorted(tables),
        "table_columns": table_columns,
        "indexes": sorted(indexes),
        "seed_stats": seed_stats,
        "issues": issues,
        "warnings": warnings,
    }


# ---------------------------------------------------------------------------
# 3. i18n Parity Verification (shared/i18n.ts)
# ---------------------------------------------------------------------------

def _strip_ts_comments_and_casts(src: str) -> str:
    """Remove // line comments (outside strings) and TypeScript `as Record<...>` / `as const` casts."""
    out: list[str] = []
    i = 0
    n = len(src)
    in_str: str | None = None
    while i < n:
        ch = src[i]
        if in_str:
            out.append(ch)
            if ch == "\\" and i + 1 < n:
                out.append(src[i + 1])
                i += 2
                continue
            if ch == in_str:
                in_str = None
            i += 1
        else:
            if ch in ("'", '"', "`"):
                in_str = ch
                out.append(ch)
                i += 1
            elif ch == "/" and i + 1 < n and src[i + 1] == "/":
                while i < n and src[i] != "\n":
                    i += 1
            elif src.startswith("as Record<", i) and (i == 0 or not src[i - 1].isalnum()):
                # Skip balanced <...>
                j = i + len("as Record")
                depth = 0
                while j < n:
                    if src[j] == "<":
                        depth += 1
                    elif src[j] == ">":
                        depth -= 1
                        if depth == 0:
                            j += 1
                            break
                    j += 1
                i = j
            elif src.startswith("as const", i) and (i == 0 or not src[i - 1].isalnum()):
                i += len("as const")
            else:
                out.append(ch)
                i += 1
    return "".join(out)


class _TsLiteralParser:
    """Minimal recursive-descent parser for JS/TS object/array/string literals."""

    def __init__(self, text: str, pos: int = 0):
        self.text = text
        self.pos = pos
        self.n = len(text)

    def _skip_ws(self) -> None:
        while self.pos < self.n and self.text[self.pos] in " \t\r\n":
            self.pos += 1

    def parse_value(self) -> Any:
        self._skip_ws()
        ch = self.text[self.pos]
        if ch == "{":
            return self._parse_object()
        if ch == "[":
            return self._parse_array()
        if ch in ("'", '"'):
            return self._parse_string()
        raise ValueError(f"Unexpected char {ch!r} at pos {self.pos}: {self.text[self.pos:self.pos+40]!r}")

    def _parse_string(self) -> str:
        quote = self.text[self.pos]
        self.pos += 1
        chars: list[str] = []
        while self.pos < self.n:
            ch = self.text[self.pos]
            self.pos += 1
            if ch == "\\" and self.pos < self.n:
                chars.append(self.text[self.pos])
                self.pos += 1
            elif ch == quote:
                return "".join(chars)
            else:
                chars.append(ch)
        raise ValueError("Unterminated string literal")

    def _parse_key(self) -> str:
        self._skip_ws()
        if self.text[self.pos] in ("'", '"'):
            return self._parse_string()
        start = self.pos
        while self.pos < self.n and (self.text[self.pos].isalnum() or self.text[self.pos] == "_"):
            self.pos += 1
        return self.text[start : self.pos]

    def _parse_object(self) -> dict[str, Any]:
        assert self.text[self.pos] == "{"
        self.pos += 1
        obj: dict[str, Any] = {}
        while True:
            self._skip_ws()
            if self.text[self.pos] == "}":
                self.pos += 1
                return obj
            key = self._parse_key()
            self._skip_ws()
            if self.text[self.pos] != ":":
                raise ValueError(f"Expected ':' after key {key!r} at pos {self.pos}")
            self.pos += 1
            val = self.parse_value()
            obj[key] = val
            self._skip_ws()
            if self.text[self.pos] == ",":
                self.pos += 1

    def _parse_array(self) -> list[Any]:
        assert self.text[self.pos] == "["
        self.pos += 1
        arr: list[Any] = []
        while True:
            self._skip_ws()
            if self.text[self.pos] == "]":
                self.pos += 1
                return arr
            arr.append(self.parse_value())
            self._skip_ws()
            if self.text[self.pos] == ",":
                self.pos += 1


def _flatten_keys(obj: Any, prefix: str = "") -> set[str]:
    keys: set[str] = set()
    if isinstance(obj, dict):
        for k, v in obj.items():
            full = f"{prefix}.{k}" if prefix else k
            if isinstance(v, (dict, list)):
                keys.update(_flatten_keys(v, full))
            else:
                keys.add(full)
    elif isinstance(obj, list):
        for idx, v in enumerate(obj):
            full = f"{prefix}[{idx}]"
            if isinstance(v, (dict, list)):
                keys.update(_flatten_keys(v, full))
            else:
                keys.add(full)
    return keys


def _get_by_path(obj: Any, path: str) -> Any:
    cur = obj
    for part in re.findall(r"[^.\[\]]+|\[\d+\]", path):
        if part.startswith("["):
            cur = cur[int(part[1:-1])]
        else:
            cur = cur[part]
    return cur


def audit_i18n() -> tuple[bool, dict[str, Any]]:
    raw = (SHARED_DIR / "i18n.ts").read_text(encoding="utf-8")
    cleaned = _strip_ts_comments_and_casts(raw)
    m = re.search(r"export const I18N\s*=\s*\{", cleaned)
    if not m:
        return False, {"error": "Could not locate `export const I18N = {` in shared/i18n.ts"}

    parser = _TsLiteralParser(cleaned, m.end() - 1)
    i18n_obj = parser.parse_value()
    zh = i18n_obj.get("zh", {})
    en = i18n_obj.get("en", {})

    zh_keys = _flatten_keys(zh)
    en_keys = _flatten_keys(en)

    missing_in_en = sorted(zh_keys - en_keys)
    missing_in_zh = sorted(en_keys - zh_keys)

    empty_zh = [k for k in sorted(zh_keys) if _get_by_path(zh, k) == ""]
    empty_en = [k for k in sorted(en_keys) if _get_by_path(en, k) == ""]

    ok = not missing_in_en and not missing_in_zh and not empty_zh and not empty_en
    return ok, {
        "zh_top_keys": len(zh),
        "en_top_keys": len(en),
        "zh_leaf_keys": len(zh_keys),
        "en_leaf_keys": len(en_keys),
        "missing_in_en": missing_in_en,
        "missing_in_zh": missing_in_zh,
        "empty_zh": empty_zh,
        "empty_en": empty_en,
    }


# ---------------------------------------------------------------------------
# 4. Static Cross-Check (shared/ and migrations/)
# ---------------------------------------------------------------------------

def audit_static_crosscheck() -> tuple[bool, dict[str, Any]]:
    issues: list[str] = []
    notes: list[str] = []

    ts_files = sorted(SHARED_DIR.glob("*.ts"))
    exports_by_file: dict[str, set[str]] = {}
    for f in ts_files:
        txt = f.read_text(encoding="utf-8")
        syms = set(
            re.findall(
                r"export\s+(?:declare\s+)?(?:const|let|var|function|class|interface|type|enum)\s+([A-Za-z0-9_]+)",
                txt,
            )
        )
        exports_by_file[f.name] = syms

    import_re = re.compile(
        r"import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+['\"](\.[^'\"]+)['\"]",
        re.DOTALL,
    )
    checked_imports = 0
    for f in ts_files:
        txt = f.read_text(encoding="utf-8")
        for m in import_re.finditer(txt):
            raw_syms, rel_path = m.group(1), m.group(2)
            target = (f.parent / rel_path).resolve()
            if not target.is_file():
                issues.append(f"{f.name}: broken import path '{rel_path}'")
                continue
            target_exports = exports_by_file.get(target.name, set())
            for token in raw_syms.split(","):
                tok = token.strip()
                if not tok:
                    continue
                tok = re.sub(r"^type\s+", "", tok)
                orig_name = tok.split(" as ")[0].strip()
                checked_imports += 1
                if orig_name not in target_exports:
                    issues.append(f"{f.name}: symbol '{orig_name}' not exported by '{rel_path}'")

    # Check all .glb paths referenced in shared/ and migrations/
    glb_ref_re = re.compile(r"models/[a-zA-Z0-9_/\-]+\.glb")
    checked_glb_refs = 0
    for path in list(ts_files) + [MIGRATION_SQL]:
        txt = path.read_text(encoding="utf-8")
        for ref in glb_ref_re.findall(txt):
            checked_glb_refs += 1
            if not (MODELS_ROOT / ref).is_file():
                issues.append(f"{path.relative_to(PROJECT_ROOT)}: broken .glb path '{ref}'")

    # Check i18n.ts array-as-Record cast observation
    i18n_txt = (SHARED_DIR / "i18n.ts").read_text(encoding="utf-8")
    if "as Record<AiDifficulty, string>" in i18n_txt:
        notes.append(
            "shared/i18n.ts: `aiNames` casts string[] `as Record<AiDifficulty, string>` "
            "(valid at runtime for indices 0..3; verify under strict tsc if needed)."
        )

    # Check worker/db.ts usage against migrations/0001_init.sql columns (read-only cross-check)
    worker_db = PROJECT_ROOT / "worker" / "db.ts"
    if worker_db.is_file():
        wtxt = worker_db.read_text(encoding="utf-8")
        if "rank_points" not in wtxt and "game_mode" not in wtxt:
            notes.append(
                "worker/db.ts (read-only observation): INSERT statements into `users` and `match_logs` "
                "omit `rank_points`, `region`, and `game_mode` (relying on SQLite DEFAULT values)."
            )

    return len(issues) == 0, {
        "shared_files": [f.name for f in ts_files],
        "checked_imports": checked_imports,
        "checked_glb_refs": checked_glb_refs,
        "issues": issues,
        "notes": notes,
    }


# ---------------------------------------------------------------------------
# Main Runner
# ---------------------------------------------------------------------------

def main() -> int:
    print("=" * 72)
    print("Overtime Liars (凌晨甩锅局) — Automated QA Verification")
    print("=" * 72)

    characters, outfits = parse_catalog_ts(SHARED_DIR / "catalog.ts")

    # 1. GLB Models
    glb_ok, glb_res = audit_glb_models(characters, outfits)
    print(f"\n[1] 3D GLB Models: {'PASS' if glb_ok else 'FAIL'}")
    print(
        f"    Expected: {glb_res['expected_count']} | On disk: {glb_res['disk_count']} | "
        f"Passed: {glb_res['passed_count']} | Failed: {glb_res['failed_count']}"
    )
    print(
        f"    Total size: {glb_res['total_bytes']:,} bytes | "
        f"Total meshes: {glb_res['total_meshes']} | Embedded PNGs: {glb_res['total_pngs']}"
    )
    if glb_res["extra_files"]:
        print(f"    Extra unreferenced .glb files: {glb_res['extra_files']}")
    for asset, errs in glb_res["failures"]:
        print(f"    FAIL {asset}: {'; '.join(errs)}")

    # 2. D1 SQL Migration
    sql_ok, sql_res = audit_sql_migration(characters, outfits)
    print(f"\n[2] D1 SQL Migration (migrations/0001_init.sql): {'PASS' if sql_ok else 'FAIL'}")
    print(f"    Tables ({len(sql_res.get('tables', []))}): {', '.join(sql_res.get('tables', []))}")
    print(f"    Indexes ({len(sql_res.get('indexes', []))}): {', '.join(sql_res.get('indexes', []))}")
    ss = sql_res.get("seed_stats", {})
    if ss:
        print(
            f"    Seeded Characters: {ss['characters_total']} "
            f"({ss['characters_male']}M / {ss['characters_female']}F, "
            f"{ss['characters_default_free']} default-free)"
        )
        print(
            f"    Seeded Outfits: {ss['outfits_total']} "
            f"(per char: {ss['outfits_per_char']})"
        )
    for w in sql_res.get("warnings", []):
        print(f"    NOTE: {w}")
    for iss in sql_res.get("issues", []):
        print(f"    FAIL: {iss}")

    # 3. i18n Parity
    i18n_ok, i18n_res = audit_i18n()
    print(f"\n[3] i18n Parity (shared/i18n.ts): {'PASS' if i18n_ok else 'FAIL'}")
    if "error" in i18n_res:
        print(f"    FAIL: {i18n_res['error']}")
    else:
        print(
            f"    zh: {i18n_res['zh_top_keys']} top-level / {i18n_res['zh_leaf_keys']} leaf keys | "
            f"en: {i18n_res['en_top_keys']} top-level / {i18n_res['en_leaf_keys']} leaf keys"
        )
        if i18n_res["missing_in_en"]:
            print(f"    Missing in en: {i18n_res['missing_in_en']}")
        if i18n_res["missing_in_zh"]:
            print(f"    Missing in zh: {i18n_res['missing_in_zh']}")
        if i18n_res["empty_zh"] or i18n_res["empty_en"]:
            print(f"    Empty values -> zh: {i18n_res['empty_zh']}, en: {i18n_res['empty_en']}")

    # 4. Static Cross-Check
    static_ok, static_res = audit_static_crosscheck()
    print(f"\n[4] Static Cross-Check (shared/ & migrations/): {'PASS' if static_ok else 'FAIL'}")
    print(
        f"    Files checked: {', '.join(static_res['shared_files'])} | "
        f"Imports verified: {static_res['checked_imports']} | "
        f".glb refs verified: {static_res['checked_glb_refs']}"
    )
    for n in static_res["notes"]:
        print(f"    NOTE: {n}")
    for iss in static_res["issues"]:
        print(f"    FAIL: {iss}")

    all_ok = glb_ok and sql_ok and i18n_ok and static_ok
    print("\n" + "=" * 72)
    print(f"OVERALL VERDICT: {'ALL CHECKS PASSED' if all_ok else 'ISSUES FOUND'}")
    print("=" * 72)
    return 0 if all_ok else 1


if __name__ == "__main__":
    sys.exit(main())
