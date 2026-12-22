"""What the AI players say, spoken: records the lines for everybody in voices.json. "words" there says which: "common" (botLines in
shared/i18n.ts, the same for all) or "own" (everybody's own, client/src/talk/words.json; the game shows them once they are recorded).

    .tools/voices-venv/Scripts/python pipeline/voices/record.py                      what is new or changed, then the files
    .tools/voices-venv/Scripts/python pipeline/voices/record.py --pick "老周 B, 小唐 A"   the choice made on captures/review/lines.html first
    .tools/voices-venv/Scripts/python pipeline/voices/record.py --check              nothing recorded or written; ends with 1 when
                                                                                     the files are not what table and lines ask for
    .tools/voices-venv/Scripts/python pipeline/voices/record.py --odd                nothing recorded or written: the recordings that
                                                                                     are longer, shorter or emptier than their text
Writes client/public/voices/<language>/<person>.bin and client/src/audio/voiceFiles.ts. A line that could not be had is left
out: the game is silent then. The recordings themselves stay in .tools/voices (by what was asked for), so nothing is asked
twice. edge-tts is Microsoft's speech service: only the line itself and the voice's settings go out.
A .bin is: the length of the head (4 bytes, little endian), the head in JSON {line: [from, bytes, start ms, length ms, gain]},
and the mp3 of one line after the other, without its silence.
The environment: uv venv .tools/voices-venv; uv pip install --python .tools/voices-venv/Scripts/python edge-tts av numpy
"""
import asyncio
import hashlib
import io
import json
import re
import struct
import subprocess
import sys
from pathlib import Path

import av
import edge_tts
import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
KEEP = ROOT / '.tools' / 'voices'
OUT = ROOT / 'client' / 'public' / 'voices'
CODE = ROOT / 'client' / 'src' / 'audio' / 'voiceFiles.ts'
TABLE = HERE / 'voices.json'
NAMES = {'老周': 'lao_zhou', '薇薇安': 'vivian', '阿杰': 'a_jie', '王姐': 'wang_jie', '小唐': 'xiao_tang', '托尼': 'tony', '强哥': 'qiang_ge', '可可': 'keke'}
FRAME_MS = 24  # one mp3 frame at 24 kHz; it has 3 bytes for each kbit/s
RATE = 24000
LOUD = -23.0  # every line is brought to this loudness (LUFS)


def lines(words: str, people: list) -> dict:
    """{language: {person: {what the recording is called: the line}}}; the names are those of client/src/talk/tableTalk.ts."""
    if words == 'own':
        table = json.loads((ROOT / 'client' / 'src' / 'talk' / 'words.json').read_text(encoding='utf-8'))
        return {lang: {who: {**{f'{key}#{n + 1}': say[i] for key, all_ in table['own'][who].items() for n, say in enumerate(all_)}, **{f"to_{a['to']}#{n + 1}": say[i] for a in table['answers'] if a['from'] == who for n, say in enumerate(a['say'])}, **{f'mutter_{kind}#{n + 1}': say[i] for kind, all_ in table.get('mutters', {}).get(who, {}).items() for n, say in enumerate(all_)}} for who in people} for i, lang in enumerate(('zh', 'en'))}
    code = "import('./shared/i18n.ts').then(({ I18N }) => process.stdout.write(JSON.stringify({ zh: I18N.zh.botLines, en: I18N.en.botLines })))"
    run = subprocess.run(['node', '--experimental-strip-types', '--no-warnings', '-e', code], cwd=ROOT, capture_output=True, check=True)
    return {lang: {who: common for who in people} for lang, common in json.loads(run.stdout.decode('utf-8')).items()}


def pick(answer: str) -> None:
    """`老周 B, 小唐 A` (or the whole answer of captures/review/lines.html): the candidates of pilot.json into the table."""
    pilot = {p['id']: p for p in json.loads((HERE / 'pilot.json').read_text(encoding='utf-8'))['people']}
    table = json.loads(TABLE.read_text(encoding='utf-8'))
    chosen = re.findall(rf"({'|'.join([*NAMES, *NAMES.values()])})\s*[:：]?\s*([AB])(?![A-Za-z])", answer)
    if not chosen:
        raise SystemExit(f'nothing chosen in: {answer}')
    for name, side in chosen:
        who = NAMES.get(name, name)
        table['people'][who]['zh'] = {key: pilot[who][side.lower()][key] for key in ('voice', 'rate', 'pitch')}
        print(name, side, table['people'][who]['zh'])
    text = json.dumps(table, ensure_ascii=False, indent=2)
    # (a voice on one line, as it was)
    text = re.sub(r'\{\s*"voice": (".*?"),\s*"rate": (".*?"),\s*"pitch": (".*?")\s*\}', r'{ "voice": \1, "rate": \2, "pitch": \3 }', text)
    TABLE.write_text(text + '\n', encoding='utf-8', newline='\n')


MUTTER = 'mutter_'


def voiced(how: dict, key: str, table: dict) -> dict:
    """The voice for this line: under the breath (`mutter` in voices.json) a little slower and lower than the person's own."""
    if not key.startswith(MUTTER):
        return how
    m = table['mutter']
    rate = int(how['rate'].rstrip('%')) + m['rate']
    pitch = int(how['pitch'].removesuffix('Hz')) + m['pitch']
    return {**how, 'rate': f'{rate:+d}%', 'pitch': f'{pitch:+d}Hz'}


def quieter(key: str, gain: float, table: dict) -> float:
    """Under the breath is quieter than what is said aloud: by `mutter.db` in voices.json."""
    return round(gain * 10 ** (table['mutter']['db'] / 20), 3) if key.startswith(MUTTER) else gain


def spoken(text: str) -> str:
    return text.replace('’', "'")


def key_of(text: str, how: dict) -> str:
    return hashlib.sha256(json.dumps([spoken(text), how['voice'], how['rate'], how['pitch']]).encode()).hexdigest()[:16]


async def record(text: str, how: dict) -> bytes | None:
    file = KEEP / f"{how['voice']}_{key_of(text, how)}.mp3"
    if file.exists():
        return file.read_bytes()
    for wait in (4, 15, 60, 0):
        sound = b''
        try:
            async for piece in edge_tts.Communicate(spoken(text), how['voice'], rate=how['rate'], pitch=how['pitch']).stream():
                if piece['type'] == 'audio':
                    sound += piece['data']
            file.write_bytes(sound)
            await asyncio.sleep(0.6)
            return sound
        except Exception as error:  # the service drops a connection now and then
            print(f"   {how['voice']} {type(error).__name__}: {f'again in {wait} s' if wait else 'given up'}", flush=True)
            await asyncio.sleep(wait)
    return None


def heard(sound: bytes) -> np.ndarray:
    box = av.open(io.BytesIO(sound), format='mp3')
    to = av.AudioResampler('flt', 'mono', RATE)
    return np.concatenate([g.to_ndarray()[0] for f in box.decode(audio=0) for g in to.resample(f)])


def loudness(x: np.ndarray, rate: int = RATE) -> float:
    """How loud it is for an ear (ITU-R BS.1770: weighted by frequency, the silence left out), in LUFS."""
    n = len(x)
    f = np.fft.rfftfreq(n, 1 / rate)
    z = np.exp(-2j * np.pi * f / rate)

    def biquad(b, a):
        return (b[0] + b[1] * z + b[2] * z**2) / (a[0] + a[1] * z + a[2] * z**2)

    # (the two filters of the standard, worked out for this rate)
    k = np.tan(np.pi * 1681.974450955533 / rate)
    vh, q = 10 ** (3.999843853973347 / 20), 0.7071752369554196
    vb = vh ** 0.4996667741545416
    a0 = 1 + k / q + k * k
    shelf = biquad([(vh + vb * k / q + k * k) / a0, 2 * (k * k - vh) / a0, (vh - vb * k / q + k * k) / a0], [1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0])
    k, q = np.tan(np.pi * 38.13547087602444 / rate), 0.5003270373238773
    a0 = 1 + k / q + k * k
    high = biquad([1, -2, 1], [1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0])
    y = np.fft.irfft(np.fft.rfft(x) * shelf * high, n)
    size, hop = int(0.4 * rate), int(0.1 * rate)
    power = np.array([np.mean(y[i:i + size] ** 2) for i in range(0, max(1, n - size + 1), hop)])
    level = -0.691 + 10 * np.log10(power + 1e-12)
    loud = power[level > -70]
    if not len(loud):
        return -120.0
    gate = -0.691 + 10 * np.log10(loud.mean()) - 10
    return float(-0.691 + 10 * np.log10(power[level > max(gate, -70)].mean()))


def shorter(x: np.ndarray, stop: float) -> np.ndarray:
    """The same with no silence in it longer than `stop` seconds: the service leaves about a second between two sentences."""
    hop, left = RATE // 100, int(stop * RATE) // 2
    quiet = np.array([np.abs(x[i:i + hop]).max() < 0.012 for i in range(0, len(x), hop)])
    loud = np.where(~quiet)[0]
    out, since, i = [], 0, loud[0]
    while i < loud[-1]:
        k = i
        while quiet[k]:
            k += 1
        if (k - i) * hop > 2 * left + hop * 4:
            out.append(x[since:i * hop + left])
            since = k * hop - left
        i = max(k, i + 1)
    return np.concatenate([*out, x[since:]])


def encoded(x: np.ndarray, kbit: int) -> bytes:
    out = io.BytesIO()
    with av.open(out, 'w', format='mp3', options={'write_xing': '0', 'id3v2_version': '0'}) as box:
        to = box.add_stream('libmp3lame', rate=RATE, layout='mono')
        to.codec_context.bit_rate = kbit * 1000
        frame = av.AudioFrame.from_ndarray(x[None, :].astype(np.float32), format='fltp', layout='mono')
        frame.sample_rate = RATE
        box.mux(to.encode(frame))
        box.mux(to.encode(None))
    return out.getvalue()


def pause(text: str, how: dict) -> float:
    """How long somebody stops between two sentences (`stop` in voices.json); where the line trails off, longer."""
    return how.get('stop', 0.36) * (1.6 if re.search(r'…|\.\.\.', text) else 1)


def trimmed(sound: bytes, kbit: int, stop: float) -> tuple[bytes, int, int, float]:
    """The recording without its silence, cut between frames: its bytes, where the speech starts in it and how long it is (ms), its gain."""
    sound = encoded(shorter(heard(sound), stop), kbit)
    FRAME = 3 * kbit
    first = next(i for i in range(len(sound) - 1) if sound[i] == 0xFF and sound[i + 1] & 0xE0 == 0xE0)
    sound = sound[first:]
    x = heard(sound)
    loud = np.where(np.abs(x) > 0.01)[0]
    start, end = loud[0] / RATE * 1000, loud[-1] / RATE * 1000
    # (a frame may lean on what the ones before it left over: four stay in front)
    a = max(0, int(start // FRAME_MS) - 4)
    b = min(len(sound) // FRAME, int(end // FRAME_MS) + 5)
    piece = sound[a * FRAME:b * FRAME]
    y = heard(piece)
    loud = np.where(np.abs(y) > 0.01)[0]
    start, end = max(0, loud[0] / RATE * 1000 - 25), min(len(y) / RATE * 1000, loud[-1] / RATE * 1000 + 70)
    speech = y[int(start * RATE / 1000):int(end * RATE / 1000)]
    # (a short word has no 0.4 s to be measured over: silence round it would make it seem quieter)
    gain = 10 ** ((LOUD - loudness(speech)) / 20)
    gain = min(gain, 0.89 / float(np.abs(speech).max()))
    return piece, round(start), round(end - start), round(gain, 3)


def said_in(text: str) -> list:
    """What takes time in a line: Chinese characters, syllables of English words, short stops, long ones."""
    words = re.findall(r"[A-Za-z']+", text)
    syllables = sum(len(w) if w.isupper() and len(w) < 5 else max(1, len(re.findall(r'[aeiouy]+', re.sub(r'e$', '', w.lower())))) for w in words)
    inside = re.sub(r'[。？！.?!…]+$', '', text.replace('...', '…'))
    return [1, len(re.findall(r'[\u4e00-\u9fff]', text)), syllables, len(re.findall(r'[，,？?！!。.；;]', inside)), len(re.findall(r'…+', inside))]


def odd(said: dict, people: dict, kbit: int, table: dict) -> None:
    """Nobody can listen here: the length of each recording beside what its text takes with this voice, and the silences in it."""
    for lang in said:
        for who, how in people.items():
            rows = []
            for key, text in said[lang][who].items():
                file = KEEP / f"{how[lang]['voice']}_{key_of(text, voiced(how[lang], key, table))}.mp3"
                if not file.exists():
                    print(f'{lang}/{who}/{key}: no recording')
                    continue
                piece, start, length, _ = trimmed(file.read_bytes(), kbit, pause(text, how))
                x = heard(piece)[start * RATE // 1000:(start + length) * RATE // 1000]
                quiet = np.array([np.abs(x[i:i + 240]).max() < 0.012 for i in range(0, len(x), 240)])
                longest, run = 0, 0
                for q in quiet[5:-8]:  # (10 ms each; its two ends are not a pause)
                    run = run + 1 if q else 0
                    longest = max(longest, run)
                rows.append((key, text, length / 1000, longest / 100, said_in(text)))
            if not rows:
                continue
            a, b = np.array([r[4] for r in rows], float), np.array([r[2] for r in rows])
            fit, keep = None, np.ones(len(rows), bool)
            for _ in range(3):  # (what is far off does not count for what is usual)
                fit = np.linalg.lstsq(np.vstack([a[keep], np.eye(5) * 0.3]), np.concatenate([b[keep], np.array([0.25, 0.2, 0.2, 0.25, 0.4]) * 0.3]), rcond=None)[0]
                keep = np.abs(b - a @ fit) < 0.45
            print(f"{lang}/{who}: {b.sum():.0f} s; {fit[1] if lang == 'zh' else fit[2]:.2f} s a {'character' if lang == 'zh' else 'syllable'}, usual difference {np.median(np.abs(b - a @ fit)):.2f} s")
            for (key, text, length, gap, parts), should in zip(rows, a @ fit):
                stops = parts[3] + parts[4]
                why = [w for w, is_ in (('long', length > should * 1.3 and length - should > 0.4), ('short', length < should * 0.72 and should - length > 0.3), (f'silent for {gap:.2f} s', gap > (0.95 if parts[4] else 0.65 if stops else 0.3))) if is_]
                if why:
                    print(f"   {key:22} {length:.2f} s, should be {should:.2f}: {', '.join(why)}   {text}")


async def main() -> None:
    args = sys.argv[1:]
    if '--pick' in args:
        pick(args[args.index('--pick') + 1])
    check = '--check' in args
    KEEP.mkdir(parents=True, exist_ok=True)
    table = json.loads(TABLE.read_text(encoding='utf-8'))
    people, words_of = table['people'], table['words']
    said = lines(words_of, list(people))
    wanted = {lang: {who: hashlib.sha256(json.dumps([table['kbit'], how.get('stop'), table.get('mutter'), *[[key, key_of(text, voiced(how[lang], key, table))] for key, text in said[lang][who].items()]]).encode()).hexdigest()[:10] for who, how in people.items()} for lang in said}
    if '--odd' in args:
        odd(said, people, table['kbit'], table)
        raise SystemExit(0)
    if check:
        made = CODE.read_text(encoding='utf-8') if CODE.exists() else ''
        old = [f'{lang}/{who}' for lang in wanted for who, mark in wanted[lang].items() if f"{who}: '{mark}'" not in made or f"RECORDED: 'common' | 'own' = '{words_of}'" not in made or not (OUT / lang / f'{who}.bin').exists()]
        print(f'not as table and lines ask for: {", ".join(old)}. Run pipeline/voices/record.py' if old else 'The voices are what table and lines ask for.')
        raise SystemExit(1 if old else 0)
    todo = sum(not (KEEP / f"{how[lang]['voice']}_{key_of(text, voiced(how[lang], key, table))}.mp3").exists() for who, how in people.items() for lang in said for key, text in said[lang][who].items())
    print(f'{sum(len(his) for all_ in said.values() for his in all_.values())} recordings, {todo} to be made', flush=True)
    whole, seconds, missing = 0, 0.0, []
    marks: dict = {lang: {} for lang in said}
    for lang in said:
        (OUT / lang).mkdir(parents=True, exist_ok=True)
        for who, how in people.items():
            head, body = {}, b''
            for key, text in said[lang][who].items():
                sound = await record(text, voiced(how[lang], key, table))
                if not sound:
                    missing.append(f'{lang}/{who}/{key}')
                    continue
                piece, start, length, gain = trimmed(sound, table['kbit'], pause(text, how))
                gain = quieter(key, gain, table)
                head[key] = [len(body), len(piece), start, length, gain]
                body += piece
                seconds += length / 1000
            if not head:
                continue
            words = json.dumps(head, separators=(',', ':')).encode()
            (OUT / lang / f'{who}.bin').write_bytes(struct.pack('<I', len(words)) + words + body)
            marks[lang][who] = wanted[lang][who]
            whole += 4 + len(words) + len(body)
            print(f'{lang}/{who}: {len(head)} lines, {sum(v[3] for v in head.values()) / 1000:.0f} s, {(4 + len(words) + len(body)) / 1000:.0f} kB, gain {min(v[4] for v in head.values())} to {max(v[4] for v in head.values())}', flush=True)
    text = ["/** Made by pipeline/voices/record.py. Which words were recorded: the common lines (shared/i18n.ts) or everybody's own (talk/words.json). */", f"export const RECORDED: 'common' | 'own' = '{words_of}';", '', '/** Who has been recorded in which language, and a mark that changes with the recording. */', 'export const VOICE_FILES: Readonly<Record<string, Readonly<Record<string, string>>>> = {']
    for lang, all_ in marks.items():
        text += [f'  {lang}: {{', *[f"    {who}: '{mark}'," for who, mark in all_.items()], '  },']
    CODE.write_text('\n'.join([*text, '};', '']), encoding='utf-8', newline='\n')
    print(f'{seconds / 60:.1f} minutes, {whole / 1e6:.2f} MB in all' + (f'; missing: {", ".join(missing)}' if missing else ''))
    raise SystemExit(1 if missing else 0)


if __name__ == '__main__':
    asyncio.run(main())
