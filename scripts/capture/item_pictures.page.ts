// Served by the dev server to item_pictures.mjs: the ten things of the item mode, each by itself, in the light box of the handbook's
// other pictures (captures/wip/menu/things.ts).
import * as THREE from 'three';
import { I18N } from '../../shared/i18n.ts';
import { CARD_HEIGHT, createCard } from '../../client/src/stage/Cards.ts';
import { SHREDDER, Strips } from '../../client/src/stage/gadgets.ts';
import { PhoneScreen } from '../../client/src/stage/game/phoneScreen.ts';
import { loadItems } from '../../client/src/stage/Items.ts';
import { ChangeSheet, makeSlip } from '../../client/src/stage/papers.ts';
import { createPhone, PHONE_STYLES } from '../../client/src/stage/props/tableProps.ts';
import { PHONE } from '../../client/src/stage/Table.ts';

type Lang = 'zh' | 'en';
const SIZE = 768;
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(SIZE, SIZE, false);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.35;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const box = new THREE.Scene();
box.background = new THREE.Color(0x8a8f98);
const lamp = (x: number, y: number, z: number, w: number, h: number, v: number): void => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(v), side: THREE.DoubleSide }));
  m.position.set(x, y, z);
  m.lookAt(0, 0, 0);
  box.add(m);
};
lamp(0, 5, 0, 5, 5, 6);
lamp(-5, 2, 3, 3, 4, 3);
lamp(5, 1, 2, 2, 4, 1.4);
const env = new THREE.PMREMGenerator(renderer).fromScene(box, 0.03).texture;

const models = await loadItems();
const whole = (...parts: THREE.Object3D[]): THREE.Group => new THREE.Group().add(...parts.map((part) => part.clone()));

/** What is to be seen, how it is turned, and from how high it is looked at (1: as much from above as from the front). */
interface Picture {
  thing: (lang: Lang) => THREE.Object3D;
  turn?: number;
  high?: number;
  words?: boolean;
  /** stands upright by itself: nothing under it */
  free?: boolean;
}
const PICTURES: Record<string, Picture> = {
  fruit: { thing: () => { const g = whole(models.fruit, models.fruit_piece); g.rotation.z = -0.5; return new THREE.Group().add(g); }, turn: 0.5, high: 0.35 },
  pot: { thing: () => whole(models.wok), turn: 0.5, high: 0.62 },
  stamp: { thing: () => { const g = whole(models.seal); const m = models.mark.clone(); m.rotation.x = -Math.PI / 2; m.position.set(0.052, 0.0012, 0.03); m.rotation.z = -0.2; g.add(m); return g; }, turn: 0.1, high: 0.62 },
  jammer: { thing: () => whole(models.jammer), turn: 0.55, high: 0.3 },
  shredder: {
    thing: () => {
      const g = whole(models.shredder, models.drawer);
      const strips = new Strips(3);
      strips.lay(CARD_HEIGHT);
      const card = createCard('report');
      card.position.set(0, SHREDDER.high - 0.03 + CARD_HEIGHT / 2, 0);
      g.add(strips.mesh, card);
      return g;
    },
    turn: 0.42,
    high: 0.42,
  },
  change: {
    thing: (lang) => {
      const sheet = new ChangeSheet({ was: I18N[lang].cards.PRD, now: I18N[lang].cards.DDL, en: lang === 'en' });
      sheet.print();
      sheet.object.rotation.set(0, Math.PI, 0.09);
      const pen = new THREE.Group().add(models.pen.clone());
      pen.rotation.set(0.5, 0, -0.75);
      pen.position.set(0.07, -0.085, 0.02);
      return new THREE.Group().add(sheet.object, pen);
    },
    words: true,
    free: true,
    high: 0.05,
  },
  urge: {
    thing: (lang) => {
      const g = whole(models.urge);
      const slip = makeSlip(2, lang === 'en');
      // (this light would bleach it)
      slip.traverse((node) => { const mesh = node as THREE.Mesh; if (mesh.isMesh) (mesh.material as THREE.MeshStandardMaterial).color.setScalar(0.55); });
      slip.rotation.set(Math.PI / 2 - 0.35, Math.PI + 0.3, 0, 'YXZ');
      slip.position.set(0.035, 0.034, 0).sub(new THREE.Vector3(0, 0.028, 0).applyEuler(slip.rotation));
      g.add(slip);
      return g;
    },
    words: true,
    turn: -0.25,
    high: 0.6,
  },
  chair: {
    thing: () => {
      let scene: THREE.Object3D = (window as unknown as { __stage: { table: { performers: { puppet: { character: { root: THREE.Object3D } } }[] } } }).__stage.table.performers[0].puppet.character.root;
      const seat = scene.parent!;
      while (scene.parent) scene = scene.parent;
      // (the chairs are part of the room: everything of it that stands where the first seat's chair is)
      const into = seat.matrixWorld.clone().invert();
      const copy = new THREE.Group();
      const room: THREE.Mesh[] = [];
      scene.traverse((node) => { const mesh = node as THREE.Mesh; if (mesh.isMesh && !(mesh as THREE.SkinnedMesh).isSkinnedMesh && mesh.geometry.index && !Array.isArray(mesh.material) && ['MeshLambertMaterial', 'MeshStandardMaterial'].includes(mesh.material.type)) room.push(mesh); });
      const p = new THREE.Vector3();
      for (const mesh of room) {
        const at = mesh.geometry.getAttribute('position');
        const index = mesh.geometry.index!;
        const inside = (i: number): boolean => { p.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld).applyMatrix4(into); return p.y > 0.004 && p.y < 1.2 && Math.abs(p.x) < 0.345 && p.z > -0.46 && p.z < (p.y < 0.2 ? 0.32 : 0.235); };
        const kept: number[] = [];
        const { start, count } = { start: 0, count: index.count };
        for (let i = start; i < start + count; i += 3) if ([0, 1, 2].every((k) => inside(index.getX(i + k)))) kept.push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
        if (kept.length < 60) continue;
        let top: THREE.Object3D | null = mesh;
        while (top && top !== seat && !/^(can|phone|order|items)/.test(top.name)) top = top.parent;
        if (top) continue;
        const geometry = mesh.geometry.clone();
        geometry.setIndex(kept);
        const { map, normalMap, roughnessMap, color } = mesh.material as THREE.MeshStandardMaterial;
        const part = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap, color, roughness: 0.55, metalness: 0 }));
        part.matrixAutoUpdate = false;
        part.matrix.multiplyMatrices(into, mesh.matrixWorld);
        copy.add(part);
      }
      return copy;
    },
    turn: 2.5,
    high: 0.3,
  },
  boss_call: {
    thing: (lang) => {
      const phone = createPhone(PHONE, PHONE_STYLES.lao_zhou);
      new PhoneScreen(phone, lang).show({ kind: 'call', step: 0 });
      phone.rotation.set(0, -0.32, 0.06);
      return new THREE.Group().add(phone);
    },
    words: true,
    free: true,
    high: 0,
  },
  tissue: { thing: () => whole(models.roll, models.sign), turn: 0.25, high: 0.45 },
};
export const names = Object.keys(PICTURES).flatMap((name) => (PICTURES[name].words ? [name, `${name}_en`] : [name]));

export async function take(name: string): Promise<string> {
  const picture = PICTURES[name.replace(/_en$/, '')];
  const make = (): string => {
    const scene = new THREE.Scene();
    scene.environment = env;
    scene.environmentIntensity = 1.5;
    const thing = picture.thing(name.endsWith('_en') ? 'en' : 'zh');
    const turned = new THREE.Group().add(thing);
    turned.rotation.y = picture.turn ?? 0;
    scene.add(turned);
    scene.updateMatrixWorld(true);
    const bounds = new THREE.Box3();
    const point = new THREE.Vector3();
    const points: THREE.Vector3[] = [];
    turned.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible) return;
      const at = mesh.geometry.getAttribute('position');
      const index = mesh.geometry.index;
      const { start, count } = mesh.geometry.drawRange;
      const end = Math.min(start + count, index ? index.count : at.count);
      for (let i = start; i < end; i += 1) {
        point.fromBufferAttribute(at, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
        points.push(point.clone());
        bounds.expandByPoint(point);
      }
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
    });
    const middle = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3()).length();
    const key = new THREE.DirectionalLight(0xffffff, 1.5);
    key.position.set(-0.3, 0.8, 0.45).multiplyScalar(size * 2).add(middle);
    key.target.position.copy(middle);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.radius = 6;
    key.shadow.bias = -0.0002;
    Object.assign(key.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: 0.01, far: size * 6 });
    scene.add(key, key.target);
    // (most of them are dark things: a light from behind draws their edge)
    const rim = new THREE.DirectionalLight(0xdfe8ff, 2.2);
    rim.position.set(0.9, 0.55, -0.7).multiplyScalar(size * 2).add(middle);
    rim.target.position.copy(middle);
    scene.add(rim, rim.target);
    const camera = new THREE.PerspectiveCamera(16, 1, 0.01, 20);
    camera.position.set(0, picture.high ?? 0.4, 1).normalize().multiplyScalar(size * 3.8).add(middle);
    camera.lookAt(middle);
    camera.updateMatrixWorld(true);
    // (as large as it goes, its middle in the middle)
    const seen = new THREE.Box2();
    for (const p of points) { p.project(camera); seen.expandByPoint(new THREE.Vector2(p.x, p.y)); }
    const c = seen.getCenter(new THREE.Vector2());
    const half = Math.max(seen.max.x - seen.min.x, seen.max.y - seen.min.y) / 2 * 1.06;
    camera.setViewOffset(SIZE, SIZE, (c.x - half + 1) / 2 * SIZE, (1 - (c.y + half)) / 2 * SIZE, half * SIZE, half * SIZE);
    if (!picture.free) {
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(size * 8, size * 8).rotateX(-Math.PI / 2).translate(middle.x, bounds.min.y, middle.z), new THREE.ShadowMaterial({ opacity: 0.34 }));
      ground.receiveShadow = true;
      // (the shadow is gone before the picture ends)
      ground.material.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(/#include <tonemapping_fragment>/, `vec2 off = abs( gl_FragCoord.xy / ${SIZE}.0 - 0.5 );\n\tgl_FragColor.a *= 1.0 - smoothstep( 0.34, 0.49, max( off.x, off.y ) );\n\t#include <tonemapping_fragment>`);
      };
      scene.add(ground);
    }
    renderer.setClearColor(0, 0);
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/png');
  };
  make();
  await new Promise((done) => setTimeout(done, 500));
  return make();
}
