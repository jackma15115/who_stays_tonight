// One trial outfit in the game, from every seat that sees it and at the far points of every gesture.
//   node pipeline/outfits/views.mjs <out dir> <model folder id> [legs: apart|together|crossed|-] [poses.json]
// Opens the stage on the shared dev server (port 5173, never started or stopped here) with the same model in all four
// seats, and takes, for rest and for the far points of play, slam and phone (times from the poses file when given):
//   across      the player's view of the seat across the table
//   glass       the same seat's lap, legs and shoes through the glass table
//   left/right  the player's view of each neighbour (the model seen from both sides)
//   own         the player's own view at pitch 0
//   down        the player's own view looking fully down
// Writes <out dir>/<state>_<view>.png and one sheet, <out dir>/_views.png (rows: states, columns: views).
//
// Surface classes: the client draws every garment matte today. When the model folder has outfit.json (written by
// try_on.py) its `surfaces` are applied here, in the page, to the materials they name: roughness, metalness and
// reflection per class, and for `sheer` the skin-to-tint mix by viewing angle. That is a stand-in for the client change
// asked for in build_needs.md, and the sheet's file name says so (`_views_classes.png`); CLASSES=0 leaves it out.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { launchChrome } from '../../scripts/capture/chrome.mjs';

const [outDir, model, legs = '-', posesPath = ''] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const folder = path.join('client/public/models/v2', model);
const outfit = fs.existsSync(path.join(folder, 'outfit.json')) ? JSON.parse(fs.readFileSync(path.join(folder, 'outfit.json'), 'utf8')) : {};
const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8'));
const classes = process.env.CLASSES !== '0' && outfit.surfaces && Object.keys(outfit.surfaces).length ? outfit.surfaces : null;
const moves = posesPath && fs.existsSync(posesPath) ? JSON.parse(fs.readFileSync(posesPath, 'utf8')).seats['2'].moves : {};
const at = { play: moves.play?.at ?? 0.73, slam: moves.slam?.at ?? 0.23, phone: moves.phone?.upAt ?? 3.6 };

const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.on('pageerror', (e) => console.log('pageerror', String(e)));
await page.goto(`${process.env.STAGE_URL ?? 'http://localhost:5175'}/?stage&nohud&cast=${model},${model},${model},${model}${legs !== '-' ? `&legs=${legs}` : ''}`);
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });

const seen = await page.evaluate(({ classes, skin }) => {
  const s = window.__stage;
  const names = new Set();
  const PRESET = {
    cloth: { roughness: 0.86, metalness: 0, env: 0.4 },
    leather: { roughness: 0.35, metalness: 0, env: 0.9 },
    satin: { roughness: 0.3, metalness: 0, env: 0.8 },
    velvet: { roughness: 0.9, metalness: 0, env: 0.2, sheen: 0.5 },
    metal: { roughness: 0.25, metalness: 1, env: 1.4 },
    fur: { roughness: 1.0, metalness: 0, env: 0.15, sheen: 0.35 },
    sheer: { roughness: 0.5, metalness: 0, env: 0.5 },
  };
  for (const puppet of s.puppets) {
    const slotOf = new Map();
    for (const [slot, meshes] of puppet.character.partMeshes ?? []) for (const mesh of meshes) slotOf.set(mesh, slot);
    for (const mesh of puppet.character.meshes) {
      const material = mesh.material;
      if (!material || !material.name) continue;
      names.add(material.name);
      const found = classes && (classes[material.name] ?? classes[`slot:${slotOf.get(mesh)}`]);
      if (!found) continue;
      const preset = { ...PRESET[found.class], ...found };
      material.roughness = preset.roughness;
      material.metalness = preset.metalness;
      material.envMapIntensity = preset.env;
      const before = material.onBeforeCompile;
      const tint = material.color.clone().set(found.tint ?? '#000000');
      const under = material.color.clone().set(skin);
      material.onBeforeCompile = (shader, renderer) => {
        before?.(shader, renderer);
        if (found.class === 'sheer') {
          shader.uniforms.uSheerSkin = { value: under };
          shader.uniforms.uSheerTint = { value: tint };
          shader.uniforms.uSheerBase = { value: found.base ?? 0.35 };
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform vec3 uSheerSkin;\nuniform vec3 uSheerTint;\nuniform float uSheerBase;')
            .replace('#include <color_fragment>', '#include <color_fragment>\n{ float facing = clamp( dot( normalize( vNormal ), normalize( vViewPosition ) ), 0.0, 1.0 );\n float dense = uSheerBase + ( 1.0 - uSheerBase ) * pow( 1.0 - facing, 2.0 );\n diffuseColor.rgb = mix( uSheerSkin, uSheerTint, dense ); }');
        } else if (preset.sheen) {
          shader.uniforms.uRim = { value: preset.sheen };
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform float uRim;')
            .replace('#include <color_fragment>', '#include <color_fragment>\n{ float facing = clamp( dot( normalize( vNormal ), normalize( vViewPosition ) ), 0.0, 1.0 );\n diffuseColor.rgb *= 1.0 + uRim * pow( 1.0 - facing, 3.0 ) * 2.0; }');
        }
      };
      material.customProgramCacheKey = () => `outfit-${found.class}-${material.name}`;
      if (found.class === 'sheer') material.color.set('#ffffff');
      material.needsUpdate = true;
    }
  }
  s.pause(true);
  s.advance(3);
  return { names: [...names], legs: s.puppets[2].legState().pose, heel: s.puppets[2].legState().heel };
}, { classes, skin: manifest.look?.skin ?? '#e8c4a8' });
console.log('materials', seen.names.join(' '));
console.log('legs', seen.legs, 'heel', JSON.stringify(seen.heel));

const VIEWS = [
  ['across', (s) => { s.shot(null); s.look(0, 0.1); s.zoom(24); }],
  ['glass', (s) => { s.shot(null); s.look(0, 0.44); s.zoom(24); }],
  ['left', (s) => { s.shot(null); s.look(0.95, 0.3); s.zoom(40); }],
  ['right', (s) => { s.shot(null); s.look(-0.95, 0.3); s.zoom(40); }],
  ['own', (s) => { s.shot(null); s.look(0, 0); s.zoom(null); }],
  ['down', (s) => { s.shot(null); s.look(0, 1.2); s.zoom(null); }],
];
const STATES = ['rest', 'play', 'slam', 'phone'];
const files = [];
for (const state of STATES) {
  await page.evaluate(({ state, seconds }) => {
    const s = window.__stage;
    if (state !== 'rest') {
      for (let k = 0; k < 4; k += 1) s.act(k, state);
      s.advance(seconds);
    }
  }, { state, seconds: at[state] ?? 0 });
  for (const [name, set] of VIEWS) {
    await page.evaluate(`(${set.toString()})(window.__stage)`);
    await page.waitForTimeout(name === 'across' || name === 'own' ? 900 : 700);
    const file = path.join(outDir, `${state}_${name}.png`);
    await page.screenshot({ path: file });
    files.push(`${state} ${name}=${file}`);
  }
  await page.evaluate(() => {
    const s = window.__stage;
    for (let k = 0; k < 4; k += 1) s.act(k, 'rest');
    s.advance(3);
  });
}
await browser.close();
const sheet = path.join(outDir, classes ? '_views_classes.png' : '_views.png');
execFileSync('node', ['pipeline/outfits/sheet.mjs', sheet, '400', String(VIEWS.length), ...files], { env: { ...process.env, RATIO: '0.5625' }, stdio: 'inherit' });
console.log('sheet', sheet);
