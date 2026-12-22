// Which characters the game writes, and whether our cut of the font has them all.
//   node pipeline/fonts/characters.mjs            the check: exit 1 when a source uses a character that the cut has not
//   node pipeline/fonts/characters.mjs --list     the characters as JSON (cut.py reads this); --small: those of the two small fonts
// Every character of every source counts, comments too: a few more glyphs cost less than a parser that overlooks one.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { dirname, extname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const LIST = join(ROOT, 'pipeline', 'fonts', 'characters.json');

/** Where the game's words are: the page, what both servers send, and the names and lines in the models' notes. */
const PLACES = ['client/index.html', 'client/public/manifest.json', 'client/src', 'client/public/models', 'shared', 'worker', 'go-server/internal', 'go-server/cmd'];
const KINDS = new Set(['.ts', '.tsx', '.css', '.html', '.json', '.go', '.sql']);
/** Only the old look (`?old`) uses these, and it has its own fonts. */
const OLD = [/^client\/src\/(old|scene)\//, /^client\/src\/styles\.css$/, /^client\/src\/art\/ArtBible\.ts$/, /^client\/src\/components\/(AvatarPreview3D|CareerModal|ComicIntroModal|FriendsModal|LeaderboardModal|PhoneCheckModal|ShopModal)\.tsx$/];
const NOT = [/_test\.go$/, /\/trial_[^/]*\//];

/** Always there, whether a source has it today or not: what can come out of a number, a name or a server's sentence. */
const ALWAYS = (() => {
  const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => String.fromCodePoint(from + i)).join('');
  return `${range(0x20, 0x7e)}${range(0xa0, 0xff)}‐–—―‘’“”„†‡•…‰′″‹›€™←↑→↓−×÷≈≠≤≥、。〈〉《》「」『』【】〔〕・，．：；！？（）％＋－／＝～０１２３４５６７８９`;
})();

function* files(place) {
  const path = join(ROOT, place);
  if (!existsSync(path)) return;
  if (statSync(path).isFile()) {
    yield path;
    return;
  }
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const name = `${place}/${entry.name}`;
    if (entry.isDirectory()) yield* files(name);
    else if (KINDS.has(extname(entry.name))) yield join(ROOT, name);
  }
}

/** character -> the first file that has it */
export function collect() {
  const seen = new Map();
  for (const place of PLACES) {
    for (const path of files(place)) {
      const name = relative(ROOT, path).replaceAll('\\', '/');
      if (OLD.some((x) => x.test(name)) || NOT.some((x) => x.test(name))) continue;
      const text = readFileSync(path, 'utf8')
        .replace(/\\u\{([0-9a-f]+)\}/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
        .replace(/\\u([0-9a-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
      for (const character of text) if (!seen.has(character)) seen.set(character, name);
    }
  }
  for (const character of ALWAYS) if (!seen.has(character)) seen.set(character, '(always)');
  // (control characters, halves of pairs, selectors, private use)
  for (const character of [...seen.keys()]) {
    const code = character.codePointAt(0);
    if (code < 0x20 || (code >= 0x7f && code < 0xa0) || (code >= 0xd800 && code < 0xf900) || (code >= 0xfe00 && code <= 0xfe0f) || code === 0xfeff || code === 0xfffd || code === 0x200b || code === 0x200d) seen.delete(character);
  }
  return seen;
}

/** What a source uses and the cut has not, with the file; `without` are signs that the original font has not either. */
export function missing() {
  const { characters, without } = JSON.parse(readFileSync(LIST, 'utf8'));
  const known = new Set([...characters, ...without]);
  return [...collect()].filter(([character]) => !known.has(character));
}

/** What the two small fonts are for: code and numbers, and the hand on the whiteboard. */
function small() {
  const board = /function drawWhiteboard[\s\S]*?\n}\n/.exec(readFileSync(join(ROOT, 'client/src/stage/room/content.ts'), 'utf8').replaceAll('\r', ''))[0];
  return { mono: `${Array.from({ length: 0x7e - 0x20 + 1 }, (_, i) => String.fromCodePoint(0x20 + i)).join('')}·×↑↓→▲▼●✖✓⚠—…`, hand: [...new Set([...board.matchAll(/'([^'\n]*)'/g)].flatMap((m) => [...m[1]]))].join('') };
}
/** (what the marker's original has not either is written in the first font: such a sign is no reason to fail) */
function missingHand() {
  const { hand = '' } = JSON.parse(readFileSync(LIST, 'utf8'));
  return [...small().hand].filter((c) => /\p{Script=Han}|[A-Za-z0-9]/u.test(c) && !hand.includes(c)).map((c) => [c, 'the whiteboard in client/src/stage/room/content.ts']);
}

/** The neon slogan is drawn from outlines of its own. */
function missingNeon() {
  const words = /NEON_WORDS = '([^']+)'/.exec(readFileSync(join(ROOT, 'client/src/stage/room/content.ts'), 'utf8'))[1];
  const drawn = readFileSync(join(ROOT, 'client/src/stage/room/neon.ts'), 'utf8');
  return [...new Set(words)].filter((c) => c !== ' ' && !drawn.includes(`  ${c}: '`)).map((c) => [c, 'the neon slogan in client/src/stage/room/content.ts']);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--list')) {
    process.stdout.write(JSON.stringify(Object.fromEntries(collect())));
  } else if (process.argv.includes('--small')) {
    process.stdout.write(JSON.stringify(small()));
  } else {
    const list = [...missing(), ...missingNeon(), ...missingHand()];
    for (const [character, file] of list) console.log(`${character}  U+${character.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}  ${file}`);
    console.log(list.length ? `${list.length} characters are not in client/public/fonts. Run: .tools/fonts-venv/Scripts/python pipeline/fonts/cut.py` : 'The font has every character that the sources use.');
    process.exitCode = list.length ? 1 : 0;
  }
}
