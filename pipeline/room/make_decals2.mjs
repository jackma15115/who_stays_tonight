// The second sheet of drawn details: ceiling light fittings (lit and off), wall plates and notices,
// and the print on the midnight clutter (takeaway bag, cups, cans, parcels, a power strip, a staff badge).
// Output: pipeline/room/tex/decals2.png (1024 x 1024) and decals2.json (pixel rectangles, y down).
// Usage: node pipeline/room/make_decals2.mjs
import fs from 'node:fs';
import sharp from 'sharp';

const SIZE = 1024;
const FONT = 'Microsoft YaHei, PingFang SC, Noto Sans SC, sans-serif';
const rects = {};
const parts = [];
const place = (name, x, y, w, h, body) => {
  rects[name] = [x, y, w, h];
  parts.push(`<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`);
};
const text = (value, x, y, size, fill, anchor = 'middle', weight = 700) =>
  `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" dominant-baseline="central">${value}</text>`;
const rnd = (() => { let s = 91; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();

// a ceiling light panel: two tubes behind a prismatic sheet. Lit, the tubes burn through and fall off to the frame.
const panel = (lit) => {
  const w = 256;
  const ground = lit ? '#93a3b6' : '#5c5f63';
  const tube = lit ? '#ffffff' : '#74787d';
  const glow = lit ? '#dfeaf7' : '#666a6f';
  let body = `<defs><linearGradient id="t${lit}" x1="0" x2="1" y1="0" y2="0">`;
  body += `<stop offset="0" stop-color="${ground}"/><stop offset=".2" stop-color="${glow}"/><stop offset=".3" stop-color="${tube}"/><stop offset=".4" stop-color="${glow}"/>`;
  body += `<stop offset=".5" stop-color="${ground}"/><stop offset=".6" stop-color="${glow}"/><stop offset=".7" stop-color="${tube}"/><stop offset=".8" stop-color="${glow}"/><stop offset="1" stop-color="${ground}"/></linearGradient>`;
  body += `<linearGradient id="e${lit}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".5"/><stop offset=".12" stop-color="#000" stop-opacity="0"/><stop offset=".88" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></linearGradient></defs>`;
  body += `<rect width="${w}" height="${w}" fill="url(#t${lit})"/><rect width="${w}" height="${w}" fill="url(#e${lit})"/>`;
  for (let i = 1; i < 32; i += 1) body += `<rect x="${i * 8 - 0.5}" y="0" width="1" height="${w}" fill="#000" opacity="${lit ? 0.07 : 0.16}"/><rect x="0" y="${i * 8 - 0.5}" width="${w}" height="1" fill="#000" opacity="${lit ? 0.07 : 0.16}"/>`;
  body += `<rect x="1" y="1" width="${w - 2}" height="${w - 2}" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="3"/>`;
  return body;
};
place('trofferOn', 0, 0, 256, 256, panel(true));
place('trofferOff', 256, 0, 256, 256, panel(false));

// a two-gang light switch
{
  let body = `<rect width="120" height="120" rx="8" fill="#e9e6dd"/><rect x="3" y="3" width="114" height="114" rx="7" fill="none" stroke="#b9b5aa" stroke-width="2"/>`;
  for (const x of [16, 64]) body += `<rect x="${x}" y="22" width="40" height="76" rx="4" fill="#f6f4ee" stroke="#aaa69b" stroke-width="2"/><rect x="${x + 16}" y="${x === 16 ? 30 : 82}" width="8" height="8" rx="2" fill="${x === 16 ? '#e2574c' : '#c9c5ba'}"/>`;
  place('switch', 512, 0, 120, 120, body);
}
// the air-conditioning controller
{
  let body = `<rect width="120" height="160" rx="10" fill="#ecebe6"/><rect x="14" y="16" width="92" height="62" rx="4" fill="#9fb6a4"/>`;
  body += text('26', 52, 46, 40, '#22302a') + text('°C', 90, 36, 16, '#22302a') + text('制冷 自动', 60, 68, 12, '#22302a', 'middle', 400);
  for (let i = 0; i < 4; i += 1) body += `<rect x="${16 + i * 24}" y="96" width="18" height="18" rx="4" fill="#cfcdc5"/>`;
  body += `<circle cx="60" cy="136" r="10" fill="#d85a4a"/>`;
  place('acPanel', 640, 0, 120, 160, body);
}
// no smoking
{
  let body = `<rect width="160" height="160" rx="6" fill="#f4f2ec"/><circle cx="80" cy="66" r="46" fill="none" stroke="#d2302a" stroke-width="10"/>`;
  body += `<rect x="50" y="60" width="50" height="12" fill="#333"/><rect x="100" y="60" width="10" height="12" fill="#c9722e"/><line x1="48" y1="34" x2="112" y2="98" stroke="#d2302a" stroke-width="10"/>`;
  body += text('禁止吸烟', 80, 136, 24, '#d2302a');
  place('noSmoking', 768, 0, 160, 160, body);
}
// the fire evacuation plan
{
  const w = 320, h = 220;
  let body = `<rect width="${w}" height="${h}" fill="#f3f1ea"/><rect width="${w}" height="34" fill="#c8302a"/>` + text('消防疏散示意图', w / 2, 17, 20, '#fff');
  body += `<rect x="20" y="48" width="280" height="136" fill="none" stroke="#333" stroke-width="3"/>`;
  for (const [x, y, ww, hh] of [[20, 48, 70, 50], [90, 48, 60, 50], [230, 48, 70, 62], [20, 134, 90, 50], [200, 140, 100, 44]]) body += `<rect x="${x}" y="${y}" width="${ww}" height="${hh}" fill="none" stroke="#555" stroke-width="2"/>`;
  body += `<path d="M150 120 H60 V112" fill="none" stroke="#1f9a4a" stroke-width="5"/><path d="M60 100 l-9 14 h18 z" fill="#1f9a4a"/>`;
  body += `<path d="M170 120 H260 V150" fill="none" stroke="#1f9a4a" stroke-width="5"/><path d="M260 164 l-9 -14 h18 z" fill="#1f9a4a"/>`;
  body += `<circle cx="160" cy="120" r="8" fill="#d2302a"/>` + text('您在此处', 160, 100, 12, '#d2302a') + text('火警 119 · 请走楼梯，勿乘电梯', w / 2, 202, 13, '#333', 'middle', 400);
  place('evac', 0, 264, w, h, body);
}
// "last one out, lights off"
{
  let body = `<rect width="200" height="80" rx="6" fill="#2f9a5a"/><rect x="4" y="4" width="192" height="72" rx="4" fill="none" stroke="#fff" stroke-width="2"/>`;
  body += text('人走灯灭', 100, 28, 24, '#fff') + text('节约用电 · 最后走的关空调', 100, 58, 12, '#e6f5ea', 'middle', 400);
  place('lightsOff', 328, 264, 200, 80, body);
}
// a courier label
{
  const w = 200, h = 140;
  let body = `<rect width="${w}" height="${h}" fill="#f6f4ee"/><rect width="${w}" height="26" fill="#22252b"/>` + text('次日达', 40, 13, 15, '#fff') + text('易碎 · 轻放', 150, 13, 12, '#ffd34d');
  let x = 14;
  while (x < 186) { const bw = 1 + Math.floor(rnd() * 4); body += `<rect x="${x}" y="36" width="${bw}" height="40" fill="#111"/>`; x += bw + 1 + Math.floor(rnd() * 3); }
  body += text('收件：18 层 研发部', 14, 92, 12, '#222', 'start', 400) + text('内件：键盘 / 显示器支架', 14, 110, 11, '#555', 'start', 400) + text('签收后请勿堆放过道', 14, 127, 10, '#888', 'start', 400);
  place('parcel', 536, 264, w, h, body);
}
// packing tape (repeats sideways)
{
  let body = `<rect width="256" height="32" fill="#b98f55"/><rect y="0" width="256" height="3" fill="#a17a44"/><rect y="29" width="256" height="3" fill="#a17a44"/>`;
  for (let i = 0; i < 12; i += 1) body += `<rect x="${rnd() * 250}" y="${4 + rnd() * 22}" width="${10 + rnd() * 30}" height="1.5" fill="#cfa66a" opacity=".6"/>`;
  place('tape', 744, 264, 256, 32, body);
}
// a staff badge on its strap
{
  let body = `<rect width="120" height="180" rx="8" fill="#f3f1ea"/><rect width="120" height="38" rx="8" fill="#c8302a"/><rect y="20" width="120" height="18" fill="#c8302a"/>` + text('工 牌', 60, 20, 18, '#fff');
  body += `<rect x="30" y="50" width="60" height="70" fill="#c9d3dd"/><circle cx="60" cy="76" r="15" fill="#8d99a6"/><path d="M36 120 q24 -34 48 0 z" fill="#8d99a6"/>`;
  body += text('研发部', 60, 136, 14, '#222') + text('工号 0996', 60, 158, 13, '#666', 'middle', 400);
  place('badge', 744, 312, 120, 180, body);
}
// a desk calculator
{
  let body = `<rect width="130" height="180" rx="8" fill="#2b2d31"/><rect x="12" y="12" width="106" height="36" rx="3" fill="#a9b8a2"/>` + text('996.00', 112, 30, 22, '#1c2a1f', 'end');
  for (let r = 0; r < 5; r += 1) for (let c = 0; c < 4; c += 1) body += `<rect x="${12 + c * 27}" y="${58 + r * 23}" width="22" height="18" rx="3" fill="${c === 3 ? '#d9792e' : r === 0 ? '#6b6f76' : '#d8d6cf'}"/>`;
  place('calculator', 872, 312, 130, 180, body);
}
// the print on a takeaway bag
{
  let body = `<rect width="200" height="200" fill="#b98d5a"/><circle cx="100" cy="82" r="50" fill="#e2452f"/><circle cx="82" cy="72" r="7" fill="#fff"/><circle cx="118" cy="72" r="7" fill="#fff"/><path d="M74 94 q26 26 52 0" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round"/>`;
  body += text('加班饭', 100, 152, 30, '#3a2412') + text('趁热吃 · 吃完接着干', 100, 182, 13, '#5a3a1c', 'middle', 400);
  for (let i = 0; i < 14; i += 1) body += `<rect x="0" y="${rnd() * 200}" width="200" height="1" fill="#000" opacity=".05"/>`;
  place('bag', 0, 496, 200, 200, body);
}
// the wrap of a milk-tea cup (goes round the cup)
{
  const w = 256, h = 112;
  let body = `<rect width="${w}" height="${h}" fill="#efe6d4"/><rect y="${h - 34}" width="${w}" height="34" fill="#b9814e" opacity=".85"/><rect width="${w}" height="12" fill="#e8dcc6"/>`;
  body += `<rect x="24" y="22" width="110" height="50" fill="#fff" stroke="#ccc"/>` + text('珍珠奶茶', 79, 38, 17, '#222') + text('少冰 三分糖 #47', 79, 58, 10, '#555', 'middle', 400);
  for (let i = 0; i < 9; i += 1) body += `<circle cx="${150 + rnd() * 90}" cy="${h - 8 - rnd() * 16}" r="5" fill="#2a1a12"/>`;
  place('teaCup', 208, 496, w, h, body);
}
// the wrap of an energy drink can
{
  const w = 256, h = 128;
  let body = `<rect width="${w}" height="${h}" fill="#15171a"/><rect y="0" width="${w}" height="10" fill="#b9bdc2"/><rect y="${h - 8}" width="${w}" height="8" fill="#b9bdc2"/>`;
  body += `<path d="M28 100 L70 30 L62 62 L96 62 L48 112 L60 78 Z" fill="#c8f03c"/>` + text('续命', 150, 54, 44, '#c8f03c') + text('ENERGY · 250ml', 150, 96, 13, '#c8f03c', 'middle', 400);
  place('energyCan', 472, 496, w, h, body);
}
// a coffee cup's sleeve
{
  const w = 256, h = 96;
  let body = `<rect width="${w}" height="${h}" fill="#f1eee6"/><rect y="20" width="${w}" height="56" fill="#9a6c42"/>`;
  for (let i = 0; i < 40; i += 1) body += `<rect x="${i * 6.4}" y="20" width="1.4" height="56" fill="#000" opacity=".1"/>`;
  body += text('美式 · 加浓', 128, 48, 22, '#f6ead8');
  place('coffeeCup', 736, 500, w, h, body);
}
// a power strip seen from above
{
  const w = 400, h = 72;
  let body = `<rect width="${w}" height="${h}" rx="8" fill="#ebe9e2"/><rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="7" fill="none" stroke="#bdb9ae" stroke-width="2"/>`;
  for (let i = 0; i < 5; i += 1) {
    const x = 24 + i * 62;
    body += `<rect x="${x}" y="10" width="50" height="52" rx="5" fill="#f7f5ef" stroke="#c4c0b5"/><rect x="${x + 14}" y="20" width="4" height="12" fill="#333"/><rect x="${x + 32}" y="20" width="4" height="12" fill="#333"/><rect x="${x + 23}" y="42" width="4" height="12" fill="#333"/>`;
  }
  body += `<rect x="342" y="20" width="40" height="32" rx="4" fill="#d8402e"/><rect x="348" y="26" width="28" height="9" rx="2" fill="#ff8a6a"/>`;
  place('powerStrip', 0, 712, w, h, body);
}
// sticky notes
{
  let body = `<rect width="160" height="160" fill="#f2d24a"/><rect width="160" height="14" fill="#e3c23c"/>` + text('今晚上线!!', 80, 56, 24, '#333') + text('别走', 80, 100, 34, '#c8302a');
  body += `<path d="M30 126 h100" stroke="#333" stroke-width="2"/>`;
  place('stickies', 408, 712, 160, 160, body);
}
// a takeaway receipt
{
  const w = 100, h = 240;
  let body = `<rect width="${w}" height="${h}" fill="#f7f6f1"/>` + text('外卖小票', 50, 16, 14, '#222');
  const rows = ['黄焖鸡米饭 x2', '麻辣烫 x1', '可乐 x4', '加饭 x3', '', '备注：放前台', '不要香菜!!', '', '合计 ¥96.00'];
  rows.forEach((row, i) => { body += text(row, 8, 40 + i * 20, 10, '#333', 'start', 400); });
  body += `<path d="M6 30 h88 M6 206 h88" stroke="#999" stroke-dasharray="3 3"/>`;
  x: for (let i = 0; i < 26; i += 1) { body += `<rect x="${10 + i * 3.1}" y="214" width="${1 + (i % 3)}" height="18" fill="#222"/>`; if (i > 24) break x; }
  place('receipt', 576, 712, w, h, body);
}
// lids seen from above: a cup lid with its straw hole, a can top, a plastic bag knot is not needed
{
  let body = `<rect width="96" height="96" fill="#e9e6de"/><circle cx="48" cy="48" r="45" fill="#fbfaf6" stroke="#cfcbc0" stroke-width="2"/><circle cx="48" cy="48" r="34" fill="none" stroke="#dcd8cd" stroke-width="2"/><circle cx="62" cy="40" r="6" fill="#2a1a12"/>`;
  place('cupLid', 684, 712, 96, 96, body);
  body = `<rect width="96" height="96" fill="#b9bdc2"/><circle cx="48" cy="48" r="45" fill="#cfd3d8" stroke="#9aa0a6" stroke-width="3"/><ellipse cx="48" cy="60" rx="13" ry="17" fill="#22252a"/><rect x="42" y="22" width="12" height="26" rx="5" fill="#aeb3b9" stroke="#8d9399"/>`;
  place('canTop', 788, 712, 96, 96, body);
}

// the inside of the lamp's shade, seen from below: white enamel lit by its bulb, brightest round the socket
{
  const body = `<defs><radialGradient id="shade" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fffaf0"/><stop offset=".3" stop-color="#fbeed6"/><stop offset=".62" stop-color="#e9d2ac"/><stop offset=".9" stop-color="#b9976b"/><stop offset="1" stop-color="#8d6f4c"/></radialGradient></defs><rect width="192" height="192" fill="#8d6f4c"/><circle cx="96" cy="96" r="96" fill="url(#shade)"/>${[30, 52, 71, 86].map((r) => `<circle cx="96" cy="96" r="${r}" fill="none" stroke="#7a5a36" stroke-opacity=".16" stroke-width="1.2"/>`).join('')}<circle cx="96" cy="96" r="93.5" fill="none" stroke="#5c4329" stroke-opacity=".5" stroke-width="3"/>`;
  place('lampInner', 0, 808, 192, 192, body);
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><rect width="${SIZE}" height="${SIZE}" fill="#202226"/>${parts.join('')}</svg>`;
await sharp(Buffer.from(svg)).png().toFile('pipeline/room/tex/decals2.png');
fs.writeFileSync('pipeline/room/tex/decals2.json', JSON.stringify({ size: SIZE, rects }, null, 1));
console.log('decals2 written', Object.keys(rects).join(' '));
