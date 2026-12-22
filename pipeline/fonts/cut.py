"""Cut our copies of three fonts down to the characters the game uses.

    .tools/fonts-venv/Scripts/python pipeline/fonts/cut.py

Reads the original from .tools/dl/noto-sans-sc (github.com/notofonts/noto-cjk, tag Sans2.004,
Sans/Variable/TTF/Subset/NotoSansSC-VF.ttf, and LICENSE beside it), writes
    client/public/fonts/office-sans.woff2    one file with every weight from 400 to 900
    client/public/fonts/OFL.txt              its licence, which has to go with it
    pipeline/fonts/characters.json           what is in it, for the check (characters.mjs)
    client/src/stage/room/neon.ts            the outlines of the neon slogan, each stroke merged with those it crosses
and, each from its own folder in .tools/dl with its licence beside it:
    client/public/fonts/office-mono.woff2    JetBrains Mono 2.304 (github.com/JetBrains/JetBrainsMono), for code, logs and numbers
    client/public/fonts/office-hand.woff2    LXGW Marker Gothic 1.016 (github.com/lxgw/LxgwMarkerGothic), for the whiteboard: only what
                                             drawWhiteboard in content.ts writes
The environment: uv venv .tools/fonts-venv; uv pip install --python .tools/fonts-venv/Scripts/python fonttools brotli skia-pathops
"""
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

from fontTools import subset
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.ttLib.removeOverlaps import removeOverlaps
from fontTools.varLib import instancer

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
SOURCE = ROOT / '.tools' / 'dl' / 'noto-sans-sc' / 'NotoSansSC-VF.ttf'
SHA256 = 'd68bafcb48a2707749396aa12bbbd833cb70401f3a9a689fd2902c7e0d295964'
OUT = ROOT / 'client' / 'public' / 'fonts'
WEIGHTS = (400, 900)
# (what a browser uses by itself for lines that run from left to right)
FEATURES = ['ccmp', 'locl', 'mark', 'kern', 'liga']


def neon() -> None:
    """In a font with weights the strokes of a character lie over each other; drawn as outlines every crossing would show."""
    words = re.search(r"NEON_WORDS = '([^']+)'", (ROOT / 'client/src/stage/room/content.ts').read_text(encoding='utf-8')).group(1)
    characters = sorted(set(words) - {' '})
    font = TTFont(SOURCE)
    options = subset.Options()
    options.layout_features = []
    cutter = subset.Subsetter(options)
    cutter.populate(unicodes=[ord(c) for c in characters])
    cutter.subset(font)
    font = instancer.instantiateVariableFont(font, {'wght': 420})
    removeOverlaps(font)
    glyphs = font.getGlyphSet()
    cmap = font.getBestCmap()
    lines = []
    for c in characters:
        glyph = glyphs[cmap[ord(c)]]
        pen = SVGPathPen(glyphs, ntos=lambda v: str(round(v)))
        glyph.draw(TransformPen(pen, (1, 0, 0, -1, -glyph.width / 2, 0)))
        lines.append(f"  {c}: '{pen.getCommands()}',")
    (ROOT / 'client/src/stage/room/neon.ts').write_text(
        '/** Written by pipeline/fonts/cut.py: outlines for a size of 1000, centred, the baseline at 0. */\n'
        'export const NEON: Record<string, string> = {\n' + '\n'.join(lines) + '\n};\n', encoding='utf-8', newline='\n')


def small(source: Path, sha256: str, name: str, characters: str, weights: tuple | None, title: str) -> str:
    """A second font for a few characters: cut, saved with its licence, and what it has of them."""
    if hashlib.sha256(source.read_bytes()).hexdigest() != sha256:
        sys.exit(f'{source} is not the file this was made from')
    licence = source.with_name('OFL.txt').read_text(encoding='utf-8')
    if 'SIL OPEN FONT LICENSE Version 1.1' not in licence:
        sys.exit(f'the licence beside {source} is not the OFL 1.1')
    font = TTFont(source)
    cmap = font.getBestCmap()
    have = ''.join(sorted(c for c in set(characters) if ord(c) in cmap))
    options = subset.Options()
    options.layout_features = []
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 7, 13, 14, 25]
    options.notdef_outline = True
    options.hinting = False
    options.drop_tables += ['vhea', 'vmtx', 'VVAR', 'BASE', 'DSIG', 'STAT', 'GPOS', 'GSUB', 'GDEF'] if not weights else ['GPOS', 'GSUB', 'GDEF']
    cutter = subset.Subsetter(options)
    cutter.populate(unicodes=[ord(c) for c in have])
    cutter.subset(font)
    if weights:
        font = instancer.instantiateVariableFont(font, {'wght': weights})
    font.flavor = 'woff2'
    target = OUT / f'{name}.woff2'
    font.save(target)
    (OUT / f'{name}-OFL.txt').write_text(f'{name}.woff2 is {title}, cut down to the characters this game uses.\n\n{licence}', encoding='utf-8', newline='\n')
    print(f'{target.relative_to(ROOT)}: {len(have)} characters, {target.stat().st_size / 1000:.1f} kB; not in the original: {"".join(sorted(set(characters) - set(have)))}')
    return have


def seconds() -> dict:
    """The two small ones."""
    lists = json.loads(subprocess.run(['node', str(HERE / 'characters.mjs'), '--small'], capture_output=True, check=True).stdout.decode('utf-8'))
    dl = ROOT / '.tools' / 'dl'
    mono = small(dl / 'jetbrains-mono' / 'JetBrainsMono[wght].ttf', '662a196d58f1183bf2d77428b6d5283fe3f45161ab021bea4036bc98e5cac016', 'office-mono', lists['mono'], (400, 700), 'JetBrains Mono 2.304 (github.com/JetBrains/JetBrainsMono)')
    hand = small(dl / 'lxgw-marker-gothic' / 'LXGWMarkerGothic-Regular.ttf', 'c433e6968defd3aaee7583183cf1f3a9056e1ca5381a1d520b40ed43a0cb509d', 'office-hand', lists['hand'], None, 'LXGW Marker Gothic 1.016 (github.com/lxgw/LxgwMarkerGothic)')
    return {'mono': mono, 'hand': hand}


def main() -> None:
    data = SOURCE.read_bytes()
    if hashlib.sha256(data).hexdigest() != SHA256:
        sys.exit(f'{SOURCE} is not the file this was made from')
    licence = SOURCE.with_name('LICENSE').read_text(encoding='utf-8')
    if 'SIL OPEN FONT LICENSE Version 1.1' not in licence:
        sys.exit('the licence beside the font is not the OFL 1.1')

    run = subprocess.run(['node', str(HERE / 'characters.mjs'), '--list'], capture_output=True, check=True)
    wanted = sorted(json.loads(run.stdout.decode('utf-8')))
    font = TTFont(SOURCE)
    cmap = font.getBestCmap()
    have = [c for c in wanted if ord(c) in cmap]
    without = [c for c in wanted if ord(c) not in cmap]
    copyright_line = font['name'].getDebugName(0)

    options = subset.Options()
    options.layout_features = FEATURES
    options.drop_tables += ['vhea', 'vmtx', 'VVAR', 'BASE', 'DSIG']
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 7, 13, 14, 25]
    options.notdef_outline = True
    options.hinting = False
    cutter = subset.Subsetter(options)
    cutter.populate(unicodes=[ord(c) for c in have])
    cutter.subset(font)
    font = instancer.instantiateVariableFont(font, {'wght': WEIGHTS})
    font.flavor = 'woff2'

    OUT.mkdir(parents=True, exist_ok=True)
    target = OUT / 'office-sans.woff2'
    font.save(target)
    (OUT / 'OFL.txt').write_text(
        'office-sans.woff2 is Noto Sans SC 2.004 (github.com/notofonts/noto-cjk), cut down to the characters this game uses.\n'
        f'{copyright_line}\n\n{licence}', encoding='utf-8', newline='\n')
    extra = seconds()
    (HERE / 'characters.json').write_text(
        json.dumps({'source': 'Noto Sans SC 2.004, NotoSansSC-VF.ttf', 'sha256': SHA256, 'weights': WEIGHTS, 'characters': ''.join(have), 'without': ''.join(without), **extra}, ensure_ascii=False, indent=1) + '\n',
        encoding='utf-8', newline='\n')
    neon()
    print(f'{target.relative_to(ROOT)}: {len(have)} characters, {target.stat().st_size / 1000:.0f} kB; not in the original: {"".join(without)}')


if __name__ == '__main__':
    main()
