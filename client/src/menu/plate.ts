import * as THREE from 'three';
import { KEPT } from '../stage/canvas.ts';
import { SANS as FONT } from '../stage/font.ts';

/** What the desk plate says: one large line, and a small one under it. */
export interface PlateWords {
  big: string;
  small: string;
}

/** Metres: length along x, depth along z at the foot, height. */
const SIZE = { width: 0.33, depth: 0.075, height: 0.096 };
const FACE = { width: 1320, height: 384 };

/**
 * The plate on the table, like the ones with a name on them in a meeting room: folded dark metal, the letters cut
 * through to bare metal. It carries the game's title, and in the locker room the name of whoever sits behind it.
 * New words are written on the side that faces away, then the plate turns round.
 */
export class DeskPlate {
  readonly object = new THREE.Group();
  private readonly turner = new THREE.Group();
  private readonly faces: { draw(words: PlateWords): void; material: THREE.MeshStandardMaterial }[];
  /** which face is towards the player, and how far round the plate is (half turns) */
  private front = 0;
  private turn = 0;
  private said = '';

  constructor() {
    const { width, depth, height } = SIZE;
    const foot = depth / 2;
    const crest = 0.0035;
    const outline = new THREE.Shape([
      new THREE.Vector2(-foot, 0),
      new THREE.Vector2(foot, 0),
      new THREE.Vector2(foot, 0.0022),
      new THREE.Vector2(crest, height),
      new THREE.Vector2(-crest, height),
      new THREE.Vector2(-foot, 0.0022),
    ]);
    const metal = new THREE.MeshStandardMaterial({ color: 0x15181d, roughness: 0.42, metalness: 0.55 });
    const body = new THREE.Mesh(new THREE.ExtrudeGeometry(outline, { depth: width, bevelEnabled: false }).translate(0, 0, -width / 2).rotateY(Math.PI / 2), metal);
    body.castShadow = true;
    body.receiveShadow = true;
    this.turner.add(body);

    const slant = Math.hypot(foot - crest, height - 0.0022);
    const lean = Math.atan2(foot - crest, height - 0.0022);
    const geometry = new THREE.PlaneGeometry(width - 0.004, slant - 0.004);
    this.faces = [-1, 1].map((side) => {
      const canvas = document.createElement('canvas');
      canvas.width = FACE.width;
      canvas.height = FACE.height;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 8;
      // (the letters keep a little light of their own, so that the plate can be read while the lamp is out)
      const material = new THREE.MeshStandardMaterial({ map: texture, emissiveMap: texture, emissive: new THREE.Color(0x9fb0c8), emissiveIntensity: 0.32, roughness: 0.6, metalness: 0.1 });
      const face = new THREE.Mesh(geometry, material);
      face.receiveShadow = true;
      face.rotation.set(-lean, side < 0 ? Math.PI : 0, 0, 'YXZ');
      face.position.set(0, (height + 0.0022) / 2, (side * (foot + crest)) / 2).add(new THREE.Vector3(0, Math.sin(lean), side * Math.cos(lean)).multiplyScalar(0.0005));
      this.turner.add(face);
      return { material, draw: (words: PlateWords) => draw(canvas, texture, words) };
    });
    this.object.name = 'desk plate';
    this.object.add(this.turner);
  }

  /** Say something else. `now` skips the turn (nobody can see it). */
  say(words: PlateWords, now = false): void {
    const key = `${words.big}\n${words.small}`;
    if (key === this.said) return;
    this.said = key;
    if (now) {
      this.faces[this.front].draw(words);
      return;
    }
    this.front = 1 - this.front;
    this.faces[this.front].draw(words);
    this.turn += 1;
  }

  step(dt: number, still: boolean): void {
    const { turner } = this;
    const goal = this.turn * Math.PI;
    if (still) turner.rotation.y = goal;
    else turner.rotation.y += (goal - turner.rotation.y) * (1 - Math.exp(-6.5 * dt));
  }

  dispose(): void {
    this.object.removeFromParent();
    this.object.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) mesh.geometry.dispose();
    });
    this.faces.forEach(({ material }) => {
      material.map?.dispose();
      material.dispose();
    });
  }
}

function draw(canvas: HTMLCanvasElement, texture: THREE.CanvasTexture, words: PlateWords): void {
  const c = canvas.getContext('2d', KEPT)!;
  const { width, height } = FACE;
  c.fillStyle = '#101318';
  c.fillRect(0, 0, width, height);
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  const latin = !/[\u3000-\u9fff]/.test(words.big);
  // (as large as fits: four characters, or a line of English)
  let size = latin ? 190 : 236;
  const spacing = latin ? 0.02 : 0.1;
  const fit = (px: number): number => {
    c.font = `700 ${px}px ${FONT}`;
    c.letterSpacing = `${px * spacing}px`;
    return c.measureText(words.big).width;
  };
  while (size > 60 && fit(size) > width - 110) size -= 4;
  c.fillStyle = '#dfe5ee';
  const middle = words.small ? 0.575 : 0.64;
  // (the letter spacing after the last letter is not part of the line)
  c.fillText(words.big, width / 2 + (size * spacing) / 2, height * middle + size * 0.12);
  if (words.small) {
    c.font = `500 58px ${FONT}`;
    c.letterSpacing = '5px';
    c.fillStyle = '#8e98a8';
    c.fillText(words.small, width / 2 + 2, height - 30);
  }
  c.letterSpacing = '0px';
  texture.needsUpdate = true;
}
