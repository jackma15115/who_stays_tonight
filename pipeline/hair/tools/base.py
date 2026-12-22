"""The official character build, unchanged, with the finished scene saved at its end as <out>/character.blend, so that
pipeline/hair/try_hair.py can grow one hair style after another on it without building the character again.

    blender.exe -b --python pipeline/hair/tools/base.py -- --spec pipeline/characters/<id>.json --out captures/wip/hair/base/<id>
"""

import os
import runpy
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
args = sys.argv[sys.argv.index("--") + 1 :]
runpy.run_path(os.path.join(HERE, "..", "..", "blender", "build_character.py"), run_name="__main__")
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(os.path.abspath(args[args.index("--out") + 1]), "character.blend"))
