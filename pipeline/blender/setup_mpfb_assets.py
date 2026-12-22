"""Install MakeHuman asset packs into the portable Blender's MPFB data folder.

Run once after downloading packs, and again whenever a pack is added:

    .tools/blender-4.5.18-windows-x64/blender.exe -b --python pipeline/blender/setup_mpfb_assets.py -- .tools/dl

Every *.zip in the folder is treated as an asset pack, except the MPFB add-on itself.
"""

import glob
import os
import sys
import zipfile

from bl_ext.user_default.mpfb.services.assetservice import AssetService
from bl_ext.user_default.mpfb.services.locationservice import LocationService


def script_args() -> list[str]:
    return sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []


def extract_pack(zip_path: str, data_dir: str) -> int:
    """Extract one pack, refusing any member that would land outside data_dir."""
    root = os.path.realpath(data_dir)
    count = 0
    with zipfile.ZipFile(zip_path) as zf:
        for member in zf.infolist():
            target = os.path.realpath(os.path.join(root, member.filename))
            if target != root and not target.startswith(root + os.sep):
                raise RuntimeError(f"{os.path.basename(zip_path)}: member escapes data dir: {member.filename}")
        zf.extractall(root)
        count = len(zf.infolist())
    return count


def main() -> None:
    args = script_args()
    if not args:
        raise SystemExit("usage: ... -- <folder with pack zips>")
    dl_dir = os.path.abspath(args[0])
    data_dir = LocationService.get_user_data()
    os.makedirs(data_dir, exist_ok=True)
    print(f"[setup] MPFB user data: {data_dir}")

    for zip_path in sorted(glob.glob(os.path.join(dl_dir, "*.zip"))):
        name = os.path.basename(zip_path)
        if name.startswith("mpfb-"):
            continue
        entries = extract_pack(zip_path, data_dir)
        print(f"[setup] {name}: {entries} entries")

    AssetService.update_all_asset_lists()
    AssetService.rescan_pack_metadata()
    print(f"[setup] packs: {', '.join(sorted(AssetService.get_pack_names()))}")
    for subdir, kind in (
        ("skins", "mhmat"),
        ("eyes", "mhclo"),
        ("eyebrows", "mhclo"),
        ("eyelashes", "mhclo"),
        ("teeth", "mhclo"),
        ("tongue", "mhclo"),
        ("hair", "mhclo"),
        ("clothes", "mhclo"),
    ):
        found = AssetService.list_mhmat_assets(subdir) if kind == "mhmat" else AssetService.list_mhclo_assets(subdir)
        print(f"[setup] {subdir}: {len(found)}")


main()
