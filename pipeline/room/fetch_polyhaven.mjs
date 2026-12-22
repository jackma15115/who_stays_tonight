// Downloads CC0 models from Poly Haven (glTF, 1k textures) into .tools/dl/room/<id>/.
// Usage: node pipeline/room/fetch_polyhaven.mjs <id> [<id> ...]
import fs from 'node:fs';
import path from 'node:path';

const OUT = '.tools/dl/room';
const HEADERS = { 'User-Agent': 'asset-fetch/1.0' };

async function fetchTo(url, file) {
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return;
  const response = await fetch(url, { headers: HEADERS });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()));
}

for (const id of process.argv.slice(2)) {
  try {
    const dir = path.join(OUT, id);
    const response = await fetch(`https://api.polyhaven.com/files/${id}`, { headers: HEADERS });
    if (!response.ok) throw new Error(`${response.status} files/${id}`);
    const files = await response.json();
    const entry = files.gltf?.['1k']?.gltf;
    if (!entry) throw new Error(`no 1k gltf for ${id}`);
    await fetchTo(entry.url, path.join(dir, `${id}.gltf`));
    for (const [relative, info] of Object.entries(entry.include ?? {})) {
      const target = path.normalize(path.join(dir, relative));
      if (!target.startsWith(path.normalize(dir))) throw new Error(`bad include path ${relative}`);
      await fetchTo(info.url, target);
    }
    console.log('ok', id, Object.keys(entry.include ?? {}).length, 'files');
  } catch (error) {
    console.log('FAIL', id, String(error.message ?? error));
  }
}
