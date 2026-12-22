// Draws the small-detail atlas used by the modelled office props (keyboard tops, case fronts, grilles, signs).
// Output: pipeline/room/tex/decals.png (1024 x 1024) and decals.json (pixel rectangles, y down).
// Usage: node pipeline/room/make_decals.mjs
import fs from 'node:fs';
import sharp from 'sharp';

const SIZE = 1024;
const rects = {};
const parts = [];
const place = (name, x, y, w, h, body) => {
  rects[name] = [x, y, w, h];
  parts.push(`<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`);
};
const rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();

// keyboard, 440 x 140 mm at 1.6 px per mm
{
  const w = 704, h = 224; let body = `<rect width="${w}" height="${h}" fill="#1b1c1f"/>`;
  const key = (x, y, kw, kh = 34) => {
    body += `<rect x="${x}" y="${y}" width="${kw}" height="${kh}" rx="5" fill="#2b2d31"/><rect x="${x + 3}" y="${y + 2}" width="${kw - 6}" height="${kh - 8}" rx="4" fill="#34373c"/>`;
    if (kw < 50) body += `<rect x="${x + 9}" y="${y + 8}" width="${5 + rnd() * 7}" height="2.4" fill="#9aa0a8" opacity=".75"/>`;
  };
  const rows = [
    [[40, 1], [40, 12], [40, 1]],
  ];
  const pitch = 38;
  for (let r = 0; r < 5; r += 1) {
    const y = 14 + r * 40; let x = 12;
    const lead = [34, 54, 64, 82, 48][r];
    const tail = [70, 54, 82, 100, 48][r];
    key(x, y, lead); x += lead + 4;
    const end = 12 + 15 * pitch - 4 - tail - 4;
    if (r === 4) {
      key(x, y, 44); x += 48; key(x, y, 44); x += 48; key(x, y, 232); x += 236; key(x, y, 44); x += 48; key(x, y, 44); x += 48;
    } else {
      while (x + 34 <= end) { key(x, y, 34); x += pitch; }
    }
    key(12 + 15 * pitch - 4 - tail, y, tail);
  }
  for (let r = 0; r < 5; r += 1) for (let c = 0; c < 3; c += 1) key(590 + c * pitch, 14 + r * 40, 34);
  body += `<circle cx="640" cy="8" r="2.5" fill="#39d98a"/>`;
  void rows;
  place('keyboard', 0, 0, w, h, body);
}

// computer case front, 200 x 420 mm
{
  const w = 200, h = 420;
  let body = `<rect width="${w}" height="${h}" fill="#17181b"/><rect x="14" y="16" width="172" height="44" rx="3" fill="#202226"/><rect x="14" y="68" width="172" height="44" rx="3" fill="#1d1f23"/>`;
  body += `<rect x="24" y="34" width="110" height="5" fill="#0c0d0f"/><circle cx="164" cy="38" r="5" fill="#2c2f35"/>`;
  for (let i = 0; i < 22; i += 1) body += `<rect x="22" y="${150 + i * 10}" width="156" height="4" rx="2" fill="#0b0c0e"/>`;
  body += `<circle cx="100" cy="128" r="9" fill="#25282d"/><circle cx="100" cy="128" r="3.5" fill="#6fd6ff"/><circle cx="132" cy="128" r="2.5" fill="#ff8a3d"/>`;
  body += `<rect x="60" y="388" width="34" height="12" rx="2" fill="#0b0c0e"/><rect x="104" y="388" width="34" height="12" rx="2" fill="#0b0c0e"/>`;
  place('tower', 720, 0, w, h, body);
}

// convector grille under the windows (repeats sideways)
{
  const w = 704, h = 160; let body = `<rect width="${w}" height="${h}" fill="#8f9296"/>`;
  for (let i = 0; i < 44; i += 1) body += `<rect x="${i * 16 + 4}" y="14" width="8" height="${h - 28}" rx="3" fill="#2b2d30"/>`;
  body += `<rect width="${w}" height="6" fill="#a6a9ad"/><rect y="${h - 6}" width="${w}" height="6" fill="#77797d"/>`;
  place('grille', 0, 240, w, h, body);
}

// square ceiling air diffuser
{
  const w = 256; let body = `<rect width="${w}" height="${w}" fill="#b9b6ae"/>`;
  for (let i = 0; i < 5; i += 1) { const o = 14 + i * 22; body += `<rect x="${o}" y="${o}" width="${w - 2 * o}" height="${w - 2 * o}" fill="none" stroke="#4a4844" stroke-width="7"/><rect x="${o + 5}" y="${o + 5}" width="${w - 2 * o - 10}" height="${w - 2 * o - 10}" fill="none" stroke="#d6d3ca" stroke-width="3"/>`; }
  body += `<rect x="112" y="112" width="32" height="32" fill="#8d8a83"/>`;
  place('diffuser', 0, 416, w, w, body);
}

// emergency exit sign
{
  const w = 432, h = 144;
  let body = `<rect width="${w}" height="${h}" fill="#0d7a3e"/><rect x="6" y="6" width="${w - 12}" height="${h - 12}" fill="none" stroke="#d9ffe9" stroke-width="3"/>`;
  body += `<text x="150" y="80" font-family="Microsoft YaHei, SimHei, sans-serif" font-weight="700" font-size="62" fill="#eafff2">安全出口</text>`;
  body += `<text x="152" y="122" font-family="Arial, sans-serif" font-weight="700" font-size="30" letter-spacing="14" fill="#eafff2">EXIT</text>`;
  body += `<g fill="#eafff2"><circle cx="84" cy="34" r="11"/><path d="M58 60 L86 48 L104 62 L122 62 L122 72 L100 72 L88 64 L80 86 L98 100 L98 126 L88 126 L88 106 L66 92 L52 114 L28 114 L28 104 L46 104 L62 76 Z"/><path d="M20 70 L44 70 L44 60 L20 60 Z" opacity=".0"/></g>`;
  body += `<path d="M330 104 L392 104 L392 92 L416 112 L392 132 L392 120 L330 120 Z" fill="#eafff2"/>`;
  place('exit', 272, 416, w, h, body);
}

// copier control panel
{
  const w = 432, h = 96;
  let body = `<rect width="${w}" height="${h}" fill="#2a2c30"/><rect x="18" y="14" width="170" height="68" rx="4" fill="#0e2a3d"/><rect x="24" y="20" width="158" height="56" fill="#2f86c9"/>`;
  for (let i = 0; i < 4; i += 1) body += `<rect x="32" y="${27 + i * 12}" width="${60 + rnd() * 70}" height="5" fill="#dff1ff" opacity=".9"/>`;
  for (let r = 0; r < 4; r += 1) for (let c = 0; c < 3; c += 1) body += `<rect x="${214 + c * 26}" y="${12 + r * 19}" width="20" height="14" rx="3" fill="#565a61"/>`;
  body += `<circle cx="336" cy="48" r="24" fill="#2f9d57"/><circle cx="336" cy="48" r="17" fill="#3fc06e"/><circle cx="392" cy="30" r="12" fill="#c8453a"/><circle cx="392" cy="66" r="12" fill="#d9a531"/>`;
  place('panel', 272, 576, w, h, body);
}

// wall socket and switch
{
  const w = 120, h = 120;
  let body = `<rect width="${w}" height="${h}" rx="8" fill="#d8d5cc"/><rect x="5" y="5" width="110" height="110" rx="6" fill="#e6e3da"/>`;
  body += `<rect x="38" y="30" width="6" height="18" fill="#3a3a3a"/><rect x="76" y="30" width="6" height="18" fill="#3a3a3a"/><rect x="44" y="70" width="6" height="18" fill="#3a3a3a" transform="rotate(-30 47 79)"/><rect x="70" y="70" width="6" height="18" fill="#3a3a3a" transform="rotate(30 73 79)"/><rect x="57" y="62" width="6" height="16" fill="#3a3a3a"/>`;
  place('socket', 720, 436, w, h, body);
}

// sticky notes
{
  const w = 160, h = 160; const colours = ['#f1d653', '#ef8fb0', '#8fd08a', '#8ec5ee'];
  let body = '';
  colours.forEach((colour, i) => {
    const x = (i % 2) * 80, y = Math.floor(i / 2) * 80;
    body += `<rect x="${x}" y="${y}" width="80" height="80" fill="${colour}"/>`;
    for (let l = 0; l < 4; l += 1) body += `<path d="M${x + 10} ${y + 18 + l * 14} q ${10 + rnd() * 8} ${-4 + rnd() * 8} ${30 + rnd() * 26} 0" stroke="#2a2a33" stroke-width="2.6" fill="none" opacity=".8"/>`;
  });
  place('notes', 856, 436, w, h, body);
}

// back of a monitor
{
  const w = 296, h = 148;
  let body = `<rect width="${w}" height="${h}" fill="#1d1e21"/>`;
  for (let i = 0; i < 26; i += 1) body += `<rect x="${24 + i * 9.6}" y="14" width="5" height="22" rx="2" fill="#0b0c0d"/>`;
  body += `<rect x="108" y="52" width="80" height="80" rx="6" fill="#26282c"/><circle cx="120" cy="64" r="4" fill="#0b0c0d"/><circle cx="176" cy="64" r="4" fill="#0b0c0d"/><circle cx="120" cy="120" r="4" fill="#0b0c0d"/><circle cx="176" cy="120" r="4" fill="#0b0c0d"/>`;
  body += `<rect x="216" y="104" width="56" height="26" rx="2" fill="#d8d8d8"/><rect x="220" y="110" width="40" height="3" fill="#333"/><rect x="220" y="117" width="30" height="3" fill="#333"/>`;
  place('monitorBack', 720, 612, w, h, body);
}

// water dispenser front
{
  const w = 256, h = 328;
  let body = `<rect width="${w}" height="${h}" fill="#dcdcd6"/><rect x="28" y="24" width="200" height="150" rx="10" fill="#33363b"/><rect x="36" y="32" width="184" height="134" rx="8" fill="#1c1e21"/>`;
  body += `<rect x="70" y="52" width="36" height="46" rx="5" fill="#c9423a"/><rect x="150" y="52" width="36" height="46" rx="5" fill="#3a78c9"/><rect x="60" y="140" width="136" height="14" fill="#55585e"/>`;
  body += `<circle cx="88" cy="16" r="4" fill="#ff5a3d"/><circle cx="128" cy="16" r="4" fill="#39d98a"/>`;
  body += `<rect x="28" y="196" width="200" height="112" rx="6" fill="#cfcfc8"/><rect x="200" y="236" width="10" height="32" rx="3" fill="#8b8d90"/>`;
  place('dispenser', 0, 688, w, h, body);
}

// instant noodle cup wrap
{
  const w = 432, h = 112;
  let body = `<rect width="${w}" height="${h}" fill="#c8281e"/><rect y="0" width="${w}" height="14" fill="#f2d24a"/><rect y="${h - 12}" width="${w}" height="12" fill="#f2d24a"/>`;
  for (let i = 0; i < 2; i += 1) body += `<text x="${30 + i * 216}" y="78" font-family="Microsoft YaHei, SimHei, sans-serif" font-weight="900" font-size="52" fill="#fff6d6">加班面</text>`;
  place('noodles', 272, 688, w, h, body);
}

// printed page
{
  const w = 216, h = 200;
  let body = `<rect width="${w}" height="${h}" fill="#e9e7df"/><rect x="16" y="14" width="96" height="10" fill="#33363b"/>`;
  for (let l = 0; l < 13; l += 1) body += `<rect x="16" y="${36 + l * 12}" width="${120 + rnd() * 64}" height="4" fill="#6f727a" opacity=".8"/>`;
  body += `<circle cx="176" cy="30" r="14" fill="none" stroke="#c8453a" stroke-width="3"/>`;
  place('page', 272, 816, w, h, body);
}

// lid of the noodle cup and a coffee surface
{
  let body = `<rect width="96" height="96" fill="#c8281e"/><circle cx="48" cy="48" r="44" fill="#f2efe4"/><circle cx="48" cy="48" r="30" fill="#c8281e"/><circle cx="48" cy="48" r="20" fill="#f2d24a"/>`;
  place('lid', 504, 816, 96, 96, body);
  body = `<rect width="96" height="96" fill="#e8e6df"/><circle cx="48" cy="48" r="40" fill="#3a2416"/><circle cx="40" cy="42" r="14" fill="#4a3020"/>`;
  place('coffee', 608, 816, 96, 96, body);
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><rect width="${SIZE}" height="${SIZE}" fill="#202226"/>${parts.join('')}</svg>`;
await sharp(Buffer.from(svg)).png().toFile('pipeline/room/tex/decals.png');
fs.writeFileSync('pipeline/room/tex/decals.json', JSON.stringify({ size: SIZE, rects }, null, 1));
console.log('decals written', Object.keys(rects).join(' '));
