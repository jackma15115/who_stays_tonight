// What lies under a pixel of the player's view: the triangles hit, nearest first, with the atlas region each one shows.
//   node pipeline/outfits/under_pixel.mjs <cast> <seat> <atlas name> <x,y;x,y> [--wait s] [--act name] [--picture out.png] [--url http://localhost:5175]
import { chromium } from 'playwright-core';
import { launchChrome } from '../../scripts/capture/chrome.mjs';
import fs from 'node:fs';
import { confirmDressed, parseCast, seatDressed } from '../../scripts/capture/_worn.mjs';

const [asked, seat, atlasName, spots] = process.argv.slice(2);
const opt = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const { ids, outfits } = parseCast(asked);
const atlas = JSON.parse(fs.readFileSync(`pipeline/outfits/textures/atlas/${atlasName}.json`, 'utf8'));
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await seatDressed(page, outfits, ids);
await page.goto(`${opt('url', 'http://localhost:5175')}/?stage&nohud&cast=${ids}`);
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
await confirmDressed(page, outfits);
if (opt('act')) await page.evaluate(([s, a]) => window.__stage.act(s, a), [Number(seat), opt('act')]);
await page.waitForTimeout(1000 * Number(opt('wait', '2.5')));
const found = await page.evaluate(async ({ seat, spots }) => {
  const st = window.__stage;
  const { skinnedPositions, skinnedMeshes } = await import('/src/stage/clip.ts');
  const root = st.puppets[seat].character.root;
  root.updateMatrixWorld(true);
  // (the stage keeps its camera to itself: it is caught when it is next aimed)
  let proto = root; while (!Object.hasOwn(proto, 'lookAt')) proto = Object.getPrototypeOf(proto);
  const aim = proto.lookAt; let camera = null;
  proto.lookAt = function look(...where) { if (this.isPerspectiveCamera) camera ??= this; return aim.apply(this, where); };
  st.pause(true);
  while (!camera) await new Promise((done) => { requestAnimationFrame(done); });
  proto.lookAt = aim;
  camera.updateMatrixWorld(true);
  const V = camera.position.constructor;
  return spots.map(([x, y]) => {
    const px = (x / 1920) * 2 - 1; const py = 1 - (y / 1080) * 2; const hits = [];
    for (const mesh of skinnedMeshes(root)) {
      const pos = skinnedPositions(mesh); const uv = mesh.geometry.attributes.uv; const index = mesh.geometry.index.array;
      const flat = new Float32Array(pos.length); const v = new V();
      for (let i = 0; i < pos.length; i += 3) { v.set(pos[i], pos[i + 1], pos[i + 2]).project(camera); flat.set([v.x, v.y, v.z], i); }
      for (let t = 0; t < index.length; t += 3) {
        const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3];
        const d = (flat[b] - flat[a]) * (flat[c + 1] - flat[a + 1]) - (flat[c] - flat[a]) * (flat[b + 1] - flat[a + 1]);
        if (Math.abs(d) < 1e-12) continue;
        const s = ((px - flat[a]) * (flat[c + 1] - flat[a + 1]) - (flat[c] - flat[a]) * (py - flat[a + 1])) / d;
        const r = ((flat[b] - flat[a]) * (py - flat[a + 1]) - (px - flat[a]) * (flat[b + 1] - flat[a + 1])) / d;
        if (s < 0 || r < 0 || s + r > 1) continue;
        const mix = (g, o) => g[a + o] * (1 - s - r) + g[b + o] * s + g[c + o] * r;
        const at = new V(mix(pos, 0), mix(pos, 1), mix(pos, 2));
        const u = [0, 1].map((k) => { const at2 = (i) => (k ? uv.getY(i / 3) : uv.getX(i / 3)); return at2(a) * (1 - s - r) + at2(b) * s + at2(c) * r; });
        hits.push({ mesh: mesh.name, far: at.distanceTo(camera.getWorldPosition(new V())), uv: u });
      }
    }
    return hits.sort((p, q) => p.far - q.far).slice(0, 7);
  });
}, { seat: Number(seat), spots: spots.split(';').map((s) => s.split(',').map(Number)) });
if (opt('picture')) await page.screenshot({ path: opt('picture') });
found.forEach((hits, i) => {
  console.log(spots.split(';')[i]);
  for (const { mesh, far, uv } of hits) {
    const [x, y] = uv.map((k) => k * atlas.size);
    const region = Object.entries(atlas.regions).find(([, { rect }]) => x >= rect[0] && x <= rect[0] + rect[2] && y >= rect[1] && y <= rect[1] + rect[3]);
    console.log(`  ${(far * 1000).toFixed(1)} mm  ${mesh}  ${region?.[0] ?? '-'}  ${x.toFixed(0)},${y.toFixed(0)}`);
  }
});
await browser.close();
