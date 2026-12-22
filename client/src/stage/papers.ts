import * as THREE from 'three';
import { KEPT } from './canvas.ts';
import { SIT, lettering } from './font.ts';

/** The item mode's papers: a change request that is slapped on the table, and the red slips that are pushed onto a spike. */

/** Their measures (metres). `pinch`: where the thumb is on them, from the middle; they are printed on the side the fingers are on. */
export const SHEET = { width: 0.21, height: 0.148, pinch: [0, -0.064] as [number, number], old: 0.047, now: -0.052, lift: 0.0022 };
/** how high ink lies on it */
const INK = 0.0004;
export const SLIP = { width: 0.056, height: 0.108, pinch: [0, -0.046] as [number, number], hole: 0.028 };

/** Dry places in the ink, and a side that was pressed less. The canvas's middle is its origin. */
export function dryInk(c: CanvasRenderingContext2D, wide: number, high: number, seed = 7): void {
  c.globalCompositeOperation = 'destination-out';
  let state = seed;
  const random = (): number => (state = (state * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 900; i += 1) {
    c.globalAlpha = 0.1 + random() * 0.45;
    c.beginPath();
    c.arc((random() - 0.5) * wide, (random() - 0.5) * high, 0.6 + random() * 1.9, 0, Math.PI * 2);
    c.fill();
  }
  const light = c.createLinearGradient(-wide * 0.36, high * 0.28, wide * 0.24, -high * 0.2);
  light.addColorStop(0, 'rgba(0,0,0,0.4)');
  light.addColorStop(0.55, 'rgba(0,0,0,0)');
  c.globalAlpha = 1;
  c.fillStyle = light;
  c.fillRect(-wide / 2, -high / 2, wide, high);
  c.globalCompositeOperation = 'source-over';
}

function board(width: number, height: number): { c: CanvasRenderingContext2D; texture: THREE.CanvasTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return { c: canvas.getContext('2d', KEPT)!, texture };
}

/** Words on a line, set to fit into `room`. */
function words(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, weight: string, room = Infinity, align: CanvasTextAlign = 'left'): void {
  c.font = lettering(size, weight);
  const fit = Math.min(1, room / Math.max(1, c.measureText(text).width));
  if (fit < 1) c.font = lettering(size * fit, weight);
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.fillText(text, x, y + size * fit * SIT.middle);
}

/** how far a paper of that size stands up there, whose corners stand up by `lift` */
const bent = (x: number, y: number, width: number, height: number, lift: number): number => {
  const [u, v] = [Math.abs(x) / (width / 2), Math.abs(y) / (height / 2)];
  return lift * (u ** 3 * v + 0.4 * v ** 4);
};

/** Paper of that size, a little bent: its corners stand up by `lift`. Printed on the side away from +z. */
function paper(width: number, height: number, lift: number, print: THREE.Texture, back: number): { object: THREE.Group; front: THREE.Mesh } {
  const geometry = new THREE.PlaneGeometry(width, height, 10, 8);
  const at = geometry.getAttribute('position');
  for (let i = 0; i < at.count; i += 1) {
    at.setZ(i, bent(at.getX(i), at.getY(i), width, height, lift));
  }
  geometry.computeVertexNormals();
  const object = new THREE.Group();
  const front = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map: print, roughness: 0.86, metalness: 0 }));
  front.rotation.y = Math.PI;
  const under = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: back, roughness: 0.9, metalness: 0, side: THREE.BackSide }));
  under.rotation.y = Math.PI;
  front.castShadow = front.receiveShadow = under.receiveShadow = true;
  object.add(front, under);
  object.userData.half = new THREE.Vector3(width / 2, height / 2, 0.0003);
  return { object, front };
}

function throwAway(object: THREE.Object3D): void {
  object.removeFromParent();
  object.traverse((node) => {
    const mesh = node as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    mesh.material.map?.dispose();
    mesh.material.dispose();
  });
}

/** What a change request says: the round's card as it was and as it is from now on. */
export interface Change {
  was: string;
  now: string;
  en: boolean;
}

/** The form: the old card in print, a line struck through it by hand, the new one stamped in red beside it. */
export class ChangeSheet {
  readonly object: THREE.Group;
  /** the line through the old name, and how much of it is drawn (from the reader's left) */
  private readonly line: THREE.Mesh<THREE.BufferGeometry>;
  private readonly stamp: THREE.Mesh;
  private drawn = 0;

  constructor(change: Change) {
    const { c, texture } = board(768, 541);
    const { en } = change;
    c.fillStyle = '#d3cec0';
    c.fillRect(0, 0, 768, 541);
    c.fillStyle = c.strokeStyle = '#26282c';
    words(c, en ? 'CHANGE REQUEST' : '需求变更单', 34, 54, en ? 52 : 60, '900');
    words(c, en ? 'v3_final_final' : '第 3 版 · 最终版', 734, 58, 30, 'bold', 300, 'right');
    c.lineWidth = 5;
    c.strokeRect(24, 100, 720, 262);
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(384, 100);
    c.lineTo(384, 362);
    c.stroke();
    words(c, en ? 'Was' : '原来', 40, 126, 30, 'bold');
    words(c, en ? 'Now' : '改成', 400, 126, 30, 'bold');
    words(c, change.was, 204, 244, 138, '900', 330, 'center');
    c.fillStyle = '#4b4d50';
    words(c, en ? 'Reason: the client slept on it' : '变更原因：客户睡了一觉', 34, 404, 34, 'bold', 700);
    words(c, en ? 'Affects: nobody (everybody)' : '影响范围：无（全体）', 34, 456, 34, 'bold', 470);
    words(c, en ? 'Approved: read' : '审批：已阅', 34, 508, 34, 'bold', 470);
    // (a signature nobody can read)
    c.strokeStyle = '#2b3f78';
    c.lineWidth = 5;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(560, 500);
    c.bezierCurveTo(590, 400, 610, 540, 632, 470);
    c.bezierCurveTo(650, 420, 660, 520, 684, 478);
    c.bezierCurveTo(700, 450, 712, 500, 740, 462);
    c.stroke();
    this.object = paper(SHEET.width, SHEET.height, SHEET.lift, texture, 0xb9b4a6).object;

    // the marker's line: thick where it was put down, thin where it left the paper
    const steps = 22;
    const [from, to] = [SHEET.old + 0.043, SHEET.old - 0.043];
    const place: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const x = from + (to - from) * t;
      const y = 0.0045 + 0.007 * t + 0.0014 * Math.sin(t * 9);
      const half = (0.0031 - 0.0013 * t) * (1 + 0.16 * Math.sin(i * 2.3)) * Math.min(1, 0.5 + t * 8);
      place.push(x, y - half, 0, x, y + half, 0);
      if (i < steps) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    }
    const strip = new THREE.BufferGeometry();
    strip.setAttribute('position', new THREE.Float32BufferAttribute(place, 3));
    strip.setAttribute('normal', new THREE.Float32BufferAttribute(place.map((_, i) => (i % 3 === 2 ? -1 : 0)), 3));
    strip.setIndex(index);
    strip.setDrawRange(0, 0);
    this.line = new THREE.Mesh(strip, new THREE.MeshStandardMaterial({ color: 0xb31710, emissive: 0x2a0503, roughness: 0.6, metalness: 0, side: THREE.DoubleSide }));
    this.onPaper(strip);

    // the stamp: the new name in a frame
    const ink = board(512, 256);
    ink.c.translate(256, 128);
    ink.c.strokeStyle = ink.c.fillStyle = '#e3221a';
    ink.c.lineWidth = 13;
    ink.c.strokeRect(-244, -116, 488, 232);
    words(ink.c, change.now, 0, 2, 188, '900', 440, 'center');
    dryInk(ink.c, 512, 256, 11);
    const print = new THREE.PlaneGeometry(0.082, 0.041, 10, 5);
    print.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, Math.PI, 0.07, 'YXZ')).setPosition(SHEET.now, 0.0065, 0));
    this.onPaper(print);
    this.stamp = new THREE.Mesh(
      print,
      new THREE.MeshStandardMaterial({ map: ink.texture, transparent: true, emissive: 0x2a0503, roughness: 0.75, metalness: 0, depthWrite: false }),
    );
    this.stamp.visible = false;
    this.object.add(this.line, this.stamp);
  }

  /** Ink lies on the bent paper, a hair above it: less than the next sheet that comes on top (`TableItems.publish`). */
  private onPaper(ink: THREE.BufferGeometry): void {
    const at = ink.getAttribute('position');
    for (let i = 0; i < at.count; i += 1) at.setZ(i, -INK - bent(at.getX(i), at.getY(i), SHEET.width, SHEET.height, SHEET.lift));
  }

  /** The pen's tip is at `x` on the sheet (metres from its middle, the reader's left is +): the line reaches to there. */
  strike(x: number): void {
    const share = THREE.MathUtils.clamp((SHEET.old + 0.043 - x) / 0.086, 0, 1);
    this.drawn = Math.max(this.drawn, share);
    this.line.geometry.setDrawRange(0, Math.round(this.drawn * 22) * 6);
  }

  /** The stamp has come down: the new name is there. */
  print(): void {
    this.strike(-1);
    this.stamp.visible = true;
  }

  dispose(): void {
    throwAway(this.object);
  }
}

/** A red slip that says how many times this has been chased by now. */
export function makeSlip(count: number, en: boolean): THREE.Group {
  const { c, texture } = board(256, 494);
  c.fillStyle = '#b3211a';
  c.fillRect(0, 0, 256, 494);
  c.fillStyle = '#efe6d3';
  c.fillRect(0, 26, 256, 8);
  words(c, en ? 'URGENT' : '催办', 128, 104, en ? 60 : 104, '900', 228, 'center');
  words(c, `+${count}`, 128, 366, 170, '900', 220, 'center');
  c.fillRect(0, 458, 256, 8);
  return paper(SLIP.width, SLIP.height, 0.006, texture, 0x7d1a14).object;
}

export const dropPaper = throwAway;
