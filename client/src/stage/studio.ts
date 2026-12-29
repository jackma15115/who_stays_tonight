import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Character } from './Character.ts';
import { expressionFor, FACES, FaceLife, GAZE_LIDS, lidsForGaze, type Face } from './faces.ts';

/**
 * Character line-up for judging faces away from the room.
 *
 *   ?studio&cast=id,id,...[&light=soft|table|pool][&face=<name>][&spacing=<metres>][&level=0]
 *
 * Eye lines are levelled so faces compare side by side (`level=0` keeps real heights).
 *
 * Three lights: `soft` is a neutral portrait light, `pool` a hard lamp straight overhead in a dark room (the hardest case for a face), `table` is what the game room gives
 * a face (a warm lamp from above and in front, dim cool ambient). Keys: L swaps the
 * light, 1-7 pick an expression, arrows orbit, 0 frames everyone.
 *
 * `window.__studio` drives it for screenshots: see `StudioHook`.
 */

type LightMode = 'soft' | 'table' | 'pool';
type Who = 'all' | number | string;

interface Framing {
  /** orbit around the head, degrees; 0 is straight on */
  yaw?: number;
  pitch?: number;
  /** camera distance in metres */
  distance?: number;
  /** vertical field of view, degrees */
  fov?: number;
  /** raise the aim point above the eye line, metres */
  lift?: number;
  /** with one sitter framed: look at this bone instead of the face (cuffs, hands, shoes) */
  bone?: string;
}

interface StudioHook {
  ready(): boolean;
  frames(): number;
  cast(): string[];
  light(mode: LightMode): void;
  /** expression by name (a key of FACES) for everyone, or for one sitter by index or id */
  face(name: string, who?: Who): void;
  /** one raw shape key on top of the expression, for trying things out */
  key(name: string, value: number, who?: Who): void;
  /** frame everyone or one sitter */
  frame(who?: Who, framing?: Framing): void;
  /** true: faces hold still (no blink, no easing) so screenshots repeat */
  still(on: boolean): void;
  /** where the eyes look: at the camera, or a fixed direction in degrees */
  gaze(target: 'camera' | { yaw: number; pitch: number }): void;
  /** turn one bone from its rest pose, degrees about its own axes (y runs along the bone: a twist) */
  pose(bone: string, degrees: [number, number, number], who?: Who): void;
  /** the characters themselves, for trying things out from a capture script */
  characters(who?: Who): Character[];
}

interface Sitter {
  id: string;
  character: Character;
  life: FaceLife;
  goal: Face;
  extra: Face;
  /** between the eyes, world space */
  eyeLine: THREE.Vector3;
  eyes: THREE.Bone[];
}

const DEFAULT_CAST = ['lao_zhou', 'vivian', 'a_jie', 'wang_jie'];

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _parent = new THREE.Quaternion();
const _turn = new THREE.Quaternion();
const _euler = new THREE.Euler();

/** Turn a bone by a world-space rotation on top of its rest pose. */
function turnFromRest(character: Character, bone: THREE.Bone, world: THREE.Quaternion): void {
  bone.parent!.getWorldQuaternion(_parent);
  bone.quaternion.copy(_parent).invert().multiply(world).multiply(_parent).multiply(character.restQuaternion(bone.name));
}

/** Arms hang by the sides instead of the bind pose, so the shoulders read as a person's. */
function relaxArms(character: Character): void {
  for (const side of ['l', 'r']) {
    const upper = character.bones.get(`upperarm_${side}`);
    const lower = character.bones.get(`lowerarm_${side}`);
    if (!upper || !lower) continue;
    character.root.updateMatrixWorld(true);
    const from = lower.getWorldPosition(_a).sub(upper.getWorldPosition(_b)).normalize();
    const out = side === 'l' ? 0.16 : -0.16;
    _turn.setFromUnitVectors(from, _b.set(out, -1, 0.05).normalize());
    turnFromRest(character, upper, _turn);
  }
  character.root.updateMatrixWorld(true);
}

export function startStudio(container: HTMLElement): void {
  const query = new URLSearchParams(window.location.search);
  const ids = (query.get('cast') ?? DEFAULT_CAST.join(',')).split(',').filter(Boolean);
  const spacing = Number(query.get('spacing')) || 0.6;
  const level = query.get('level') !== '0';

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.textContent = '';
  container.style.cssText = 'position:fixed;inset:0;margin:0;overflow:hidden;background:#000';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const camera = new THREE.PerspectiveCamera(22, 1, 0.05, 30);

  // ---- neutral portrait light
  const soft = new THREE.Group();
  const softSky = new THREE.HemisphereLight(0xffffff, 0x8f8a86, 1.15);
  const softKey = new THREE.DirectionalLight(0xfff4e8, 1.9);
  softKey.position.set(-1.2, 2.6, 2.4);
  const softFill = new THREE.DirectionalLight(0xdfe8ff, 0.5);
  softFill.position.set(2, 1.4, 1.5);
  soft.add(softSky, softKey, softFill, softKey.target, softFill.target);

  // ---- the game room: an amber lamp over the table, dim cool office around it
  const table = new THREE.Group();
  // as the room has it: a low amber lamp between the players, a weak warm fill from behind the viewer, a dim warm-grey room
  const tableSky = new THREE.HemisphereLight(0xa9a199, 0x2a2420, 0.3);
  const lamp = new THREE.SpotLight(0xffcf9a, 8.3, 7, 1.12, 0.55, 2);
  const screens = new THREE.DirectionalLight(0xffe6cf, 0.5);
  screens.position.set(0, 1.9, 3);
  table.add(tableSky, lamp, lamp.target, screens, screens.target);

  // ---- the hardest case: a narrow pool of light from straight above in a cold, dark room.
  // Eye sockets and the underside of the nose fall into shade; a face must still read, and stay a face.
  const pool = new THREE.Group();
  const poolSky = new THREE.HemisphereLight(0x7d8798, 0x14161b, 0.16);
  const poolLamp = new THREE.SpotLight(0xffe6c8, 9, 6, 0.5, 0.35, 2);
  pool.add(poolSky, poolLamp, poolLamp.target);
  poolLamp.shadow.camera.near = 0.3;
  poolLamp.shadow.camera.far = 6;

  for (const light of [softKey, lamp, poolLamp]) {
    light.castShadow = true;
    light.shadow.mapSize.set(2048, 2048);
    light.shadow.bias = -0.0006;
    light.shadow.normalBias = 0.02;
  }
  softKey.shadow.camera.left = -2;
  softKey.shadow.camera.right = 2;
  softKey.shadow.camera.top = 2.2;
  softKey.shadow.camera.bottom = -0.4;
  softKey.shadow.camera.near = 0.5;
  softKey.shadow.camera.far = 8;
  lamp.shadow.camera.near = 0.3;
  lamp.shadow.camera.far = 6;
  scene.add(soft, table, pool);

  let mode: LightMode = 'soft';
  function setLight(next: LightMode): void {
    mode = next;
    soft.visible = next === 'soft';
    table.visible = next === 'table';
    pool.visible = next === 'pool';
    scene.background = new THREE.Color(next === 'soft' ? 0x8b9097 : next === 'table' ? 0x0d0f15 : 0x07080b);
    scene.environmentIntensity = next === 'soft' ? 0.45 : next === 'table' ? 0.16 : 0.07;
  }

  const sitters: Sitter[] = [];
  let frames = 0;
  let still = false;
  let gaze: 'camera' | { yaw: number; pitch: number } = 'camera';
  let framed: Who = 'all';
  let framing: Framing = {};

  function pick(who: Who | undefined): Sitter[] {
    if (who === undefined || who === 'all') return sitters;
    const one = typeof who === 'number' ? sitters[who] : sitters.find((s) => s.id === who);
    return one ? [one] : [];
  }

  function applyFrame(): void {
    if (!sitters.length) return;
    const one = framed === 'all' ? null : pick(framed)[0];
    const aim = new THREE.Vector3();
    let distance: number;
    if (one) {
      const bone = framing.bone ? one.character.bones.get(framing.bone) : undefined;
      if (bone) {
        one.character.root.updateMatrixWorld(true);
        bone.getWorldPosition(aim);
      } else {
        aim.copy(one.eyeLine);
      }
      aim.y += framing.lift ?? (bone ? 0 : -0.02);
      distance = framing.distance ?? 1.15;
    } else {
      for (const s of sitters) aim.add(s.eyeLine);
      aim.divideScalar(sitters.length);
      aim.y += framing.lift ?? -0.06;
      const width = spacing * sitters.length + 0.06;
      const fov = THREE.MathUtils.degToRad(framing.fov ?? 22);
      distance = framing.distance ?? Math.max(width / camera.aspect, 0.44) / (2 * Math.tan(fov / 2));
    }
    // the lamp hangs in front of and above whoever is framed, as it does over the table
    lamp.position.set(aim.x, aim.y + 0.42, aim.z + 0.95);
    lamp.target.position.set(aim.x, aim.y - 0.2, aim.z);
    poolLamp.position.set(aim.x, aim.y + 0.95, aim.z + 0.55);
    poolLamp.target.position.set(aim.x, aim.y - 0.2, aim.z);
    softKey.position.set(aim.x - 1.2, aim.y + 1.3, aim.z + 2.4);
    softKey.target.position.copy(aim);
    softFill.position.set(aim.x + 2, aim.y + 0.4, aim.z + 1.5);
    softFill.target.position.copy(aim);
    camera.fov = framing.fov ?? 22;
    const yaw = THREE.MathUtils.degToRad(framing.yaw ?? 0);
    const pitch = THREE.MathUtils.degToRad(framing.pitch ?? 0);
    camera.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(distance).add(aim);
    camera.lookAt(aim);
    camera.updateProjectionMatrix();
  }

  function resize(): void {
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    renderer.setSize(width, height);
    camera.aspect = width / height;
    applyFrame();
  }
  window.addEventListener('resize', resize);

  function setFace(name: string, who?: Who): void {
    const face = FACES[name];
    if (!face) throw new Error(`no expression "${name}"; have ${Object.keys(FACES).join(', ')}`);
    for (const s of pick(who)) s.goal = expressionFor(name, s.id);
  }

  /** Points the eyes; returns how far they look down, as the table tells the face (Puppet.ts): the sine of the angle. */
  function lookEyes(s: Sitter): number {
    let yaw: number;
    let pitch: number;
    if (gaze === 'camera') {
      _a.copy(camera.position).sub(s.eyeLine);
      yaw = Math.atan2(_a.x, _a.z);
      pitch = -Math.atan2(_a.y, Math.hypot(_a.x, _a.z));
    } else {
      yaw = THREE.MathUtils.degToRad(gaze.yaw);
      pitch = THREE.MathUtils.degToRad(gaze.pitch);
    }
    const limit = THREE.MathUtils.degToRad(28);
    _q.setFromEuler(_euler.set(THREE.MathUtils.clamp(pitch, -limit, limit), THREE.MathUtils.clamp(yaw, -limit, limit), 0, 'YXZ'));
    for (const eye of s.eyes) turnFromRest(s.character, eye, _q);
    return Math.sin(THREE.MathUtils.clamp(pitch, -limit, limit));
  }

  const clock = new THREE.Clock();
  function tick(): void {
    const dt = Math.min(clock.getDelta(), 0.05);
    for (const s of sitters) {
      const goal = { ...s.goal, ...s.extra };
      const lookDown = lookEyes(s);
      if (still) {
        const lids = lidsForGaze(lookDown);
        for (const name of s.character.manifest.faceKeys) s.character.setFace(name, (goal[name] ?? 0) + (GAZE_LIDS[name] ? lids[GAZE_LIDS[name]] : 0));
      } else {
        s.life.update(dt, goal, 8, lookDown);
      }
    }
    renderer.render(scene, camera);
    frames += 1;
    requestAnimationFrame(tick);
  }

  const hook: StudioHook = {
    ready: () => sitters.length === ids.length,
    frames: () => frames,
    cast: () => sitters.map((s) => s.id),
    light: setLight,
    face: setFace,
    key(name, value, who) {
      for (const s of pick(who)) s.extra = { ...s.extra, [name]: value };
    },
    frame(who = 'all', next = {}) {
      framed = who;
      framing = next;
      applyFrame();
    },
    still(on) {
      still = on;
    },
    gaze(target) {
      gaze = target;
    },
    characters: (who) => pick(who).map((s) => s.character),
    pose(name, degrees, who) {
      for (const s of pick(who)) {
        const bone = s.character.bones.get(name);
        if (!bone) throw new Error(`no bone "${name}"`);
        _q.setFromEuler(_euler.set(THREE.MathUtils.degToRad(degrees[0]), THREE.MathUtils.degToRad(degrees[1]), THREE.MathUtils.degToRad(degrees[2]), 'XYZ'));
        bone.quaternion.copy(s.character.restQuaternion(name)).multiply(_q);
      }
      applyFrame();
    },
  };
  (window as unknown as { __studio: StudioHook }).__studio = hook;

  window.addEventListener('keydown', (event) => {
    const names = Object.keys(FACES);
    if (event.key === 'l') setLight(mode === 'soft' ? 'table' : mode === 'table' ? 'pool' : 'soft');
    else if (event.key === '0') hook.frame('all');
    else if (event.key >= '1' && event.key <= '9' && names[Number(event.key) - 1]) setFace(names[Number(event.key) - 1]);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      framing = { ...framing, yaw: (framing.yaw ?? 0) + (event.key === 'ArrowLeft' ? -15 : 15) };
      applyFrame();
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      const index = typeof framed === 'number' ? framed : -1;
      const next = event.key === 'ArrowUp' ? index + 1 : index - 1;
      hook.frame(next < 0 || next >= sitters.length ? 'all' : next, { yaw: framing.yaw });
    }
  });

  setLight(query.get('light') === 'table' ? 'table' : query.get('light') === 'pool' ? 'pool' : 'soft');
  resize();
  tick();

  void Promise.all(ids.map((id) => Character.load(`/models/v2/${id}`))).then((characters) => {
    characters.forEach((character, i) => {
      character.root.position.x = (i - (characters.length - 1) / 2) * spacing;
      scene.add(character.root);
      relaxArms(character);
      const eyes = ['eye_l', 'eye_r'].map((name) => character.bones.get(name)).filter((bone): bone is THREE.Bone => !!bone);
      const eyeLine = new THREE.Vector3();
      if (eyes.length) {
        for (const eye of eyes) eyeLine.add(eye.getWorldPosition(_a));
        eyeLine.divideScalar(eyes.length);
      } else {
        eyeLine.set(character.root.position.x, character.height * 0.93, 0);
      }
      sitters.push({ id: ids[i], character, life: new FaceLife(character), goal: FACES.neutral, extra: {}, eyeLine, eyes });
    });
    if (level) {
      const top = Math.max(...sitters.map((s) => s.eyeLine.y));
      for (const s of sitters) {
        s.character.root.position.y = top - s.eyeLine.y;
        s.eyeLine.y = top;
      }
    }
    const face = query.get('face');
    if (face && FACES[face]) setFace(face);
    applyFrame();
  });
}
