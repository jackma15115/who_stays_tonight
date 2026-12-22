// Downloads CC0 surface textures from Poly Haven (1k colour, normal and occlusion-roughness-metal maps) into .tools/dl/room/tex_<id>/.
// Usage: node pipeline/room/fetch_textures.mjs <id> [<id> ...]
import fs from 'node:fs';
import path from 'node:path';

const OUT = '.tools/dl/room';
const HEADERS = { 'User-Agent': 'asset-fetch/1.0' };

for (const id of process.argv.slice(2)) {
  try {
    const response = await fetch(`https://api.polyhaven.com/files/${id}`, { headers: HEADERS });
    if (!response.ok) throw new Error(`${response.status} files/${id}`);
    const files = await response.json();
    const dir = path.join(OUT, `tex_${id}`);
    fs.mkdirSync(dir, { recursive: true });
    for (const [map, suffix] of [['Diffuse', 'diff'], ['nor_gl', 'nor'], ['arm', 'arm']]) {
      const url = files[map]?.['1k']?.jpg?.url;
      if (!url) { console.log('missing', id, map); continue; }
      const file = path.join(dir, `${id}_${suffix}.jpg`);
      if (fs.existsSync(file)) continue;
      const data = await fetch(url, { headers: HEADERS });
      if (!data.ok) throw new Error(`${data.status} ${url}`);
      fs.writeFileSync(file, Buffer.from(await data.arrayBuffer()));
    }
    console.log('ok', id);
  } catch (error) {
    console.log('FAIL', id, String(error.message ?? error));
  }
}
