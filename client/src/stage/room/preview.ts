import * as THREE from 'three';
import { PHONE_STYLES, cardTexture, createPhone, type CardName } from '../props/tableProps.ts';
import { SCREEN_ASPECT, SCREEN_KINDS, createRoomContent } from './content.ts';

/**
 * Everything drawn for the room on one page, running. Opened with `?content`,
 * or `?content=screens|signs|skyline|props` for one group at a larger size.
 */
export function startContentPreview(container: HTMLElement): void {
  const only = new URLSearchParams(location.search).get('content') ?? '';
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  container.appendChild(renderer.domElement);
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100vh';

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x15171c);
  const content = createRoomContent();
  const show = (group: string): boolean => !only || only === group;

  // lay things out in rows, in metres, top down
  let y = 0;
  let widest = 0;
  const row = (items: { object: THREE.Object3D; width: number; height: number }[], gap = 0.12): void => {
    const height = Math.max(...items.map((item) => item.height));
    let x = 0;
    for (const item of items) {
      item.object.position.set(x + item.width / 2, y - height / 2, 0);
      scene.add(item.object);
      x += item.width + gap;
    }
    widest = Math.max(widest, x - gap);
    y -= height + gap;
  };

  if (show('screens')) {
    const size = 1.3;
    for (let start = 0; start < SCREEN_KINDS.length; start += 5) {
      row(
        SCREEN_KINDS.slice(start, start + 5).map((kind) => ({
          object: new THREE.Mesh(new THREE.PlaneGeometry(size, size / SCREEN_ASPECT), content.screen(kind)),
          width: size,
          height: size / SCREEN_ASPECT,
        })),
      );
    }
  }
  if (show('skyline')) {
    const width = 6.98;
    const material = new THREE.MeshBasicMaterial({ map: content.skyline, toneMapped: false });
    row([{ object: new THREE.Mesh(new THREE.PlaneGeometry(width, width / content.skylineAspect), material), width, height: width / content.skylineAspect }]);
  }
  if (show('signs')) {
    row(content.banners.slice(0, 2).map((object) => ({ object, width: 3.3, height: 0.46 })));
    row(content.banners.slice(2).map((object) => ({ object, width: 2.4, height: 0.4 })));
    row([
      ...content.posters.map((object) => ({ object, width: 0.6, height: 0.8 })),
      { object: content.whiteboard, width: 2.4, height: 1.2 },
      { object: content.clock, width: 0.78, height: 0.22 },
      { object: content.television, width: 1.6, height: 0.9 },
    ]);
  }

  if (show('props')) {
    // the cards, then every character's phone from the front and from the back
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2);
    sun.position.set(-1, 2, 3);
    scene.add(sun);
    const scale = 9;
    const names: CardName[] = ['prd', 'ddl', 'report', 'joker', 'devil', 'master', 'chaos', 'back'];
    row(
      names.map((name) => ({
        object: new THREE.Mesh(new THREE.PlaneGeometry(0.064 * scale, 0.092 * scale), new THREE.MeshBasicMaterial({ map: cardTexture(name) })),
        width: 0.064 * scale,
        height: 0.092 * scale,
      })),
    );
    const size = { width: 0.072, height: 0.148, depth: 0.008 };
    const phones = Object.values(PHONE_STYLES).flatMap((style) =>
      [0.35, Math.PI - 0.35].map((turn) => {
        const phone = createPhone(size, style);
        phone.scale.setScalar(scale * 0.55);
        phone.rotation.set(-0.2, turn, 0);
        return { object: phone, width: size.width * scale * 0.55, height: size.height * scale * 0.55 };
      }),
    );
    row(phones, 0.06);
  }

  const camera = new THREE.OrthographicCamera();
  const resize = (): void => {
    const width = container.clientWidth || window.innerWidth;
    const height = window.innerHeight;
    renderer.setSize(width, height, false);
    const margin = 0.15;
    const scale = Math.max((widest + margin * 2) / width, (-y + margin * 2) / height);
    camera.left = -margin;
    camera.right = -margin + width * scale;
    camera.top = margin;
    camera.bottom = margin - height * scale;
    camera.near = -5;
    camera.far = 5;
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener('resize', resize);

  let frames = 0;
  const clock = new THREE.Clock();
  const frame = (): void => {
    content.update(clock.getElapsedTime());
    renderer.render(scene, camera);
    frames += 1;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  Object.assign(window, { __content: { frames: () => frames } });
}
