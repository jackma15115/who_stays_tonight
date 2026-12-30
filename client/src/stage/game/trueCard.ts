import * as THREE from 'three';
import type { TargetCardType } from '../../../../shared/constants.ts';
import { CARD_HEIGHT, CARD_WIDTH } from '../Cards.ts';
import { lettering, SIT } from '../font.ts';
import { drawTrueCardFace } from '../props/tableProps.ts';

/**
 * Where the true card hangs and how it moves. Metres, seconds, radians.
 *
 * It hangs over the middle of the table, in the air, leaning back over it, with a faint warm pool of its light on the glass
 * under it: that pool, and the lean, put it over the table and not before whoever sits across. Seen from the player's eye
 * (degrees under the eye's level, in the middle of the picture) the face across comes down to about 8, the cards in the hands
 * across are at 13 to 18 (and off to the side), the phone across lies at about 22 to 25, the piles further down, and from about
 * 29 down are the line over the action bar and the bar itself. The card's foot is kept on the line from the eye over the far end
 * of the phone across, a little above it (`clear`), whatever the player's height: so it is always just above that phone, its
 * words at about 14, clear of the face, the cards, every pile and the interface at the bottom. The eye is followed slowly, so
 * that the card does not move with the head.
 *
 * Between the hands of whoever sits across there is more room across than up and down, so the card hangs on its side, and its
 * name is printed large across it (`drawTrueCardFace`): at 1366 by 768 the Chinese name stands about 24 pixels high, English
 * capitals 13 to 15, as large as the interface's letters or larger; the corners of a card in play could not be read from here.
 */
export const TRUE_CARD = {
  /** how far from the middle of the table towards the seat across it hangs */
  depth: 0.15,
  /** and how far to the player's left of the middle: whoever sits across holds their cards on the player's right */
  aside: 0.01,
  /** what its foot stays above, as the eye sees it: a point this high over the glass, this far towards the seat across (the far end of that seat's phone) */
  clear: { height: 0.022, depth: 0.47 },
  /** size against a card on the table (on its side: its long side across) */
  scale: 1.24,
  /** leaning back from upright, over the table (radians) */
  lean: 0.6,
  /** it floats up and down so far, so slowly, and turns from side to side so far, so slowly */
  bob: 0.0035,
  bobPeriod: 4.6,
  sway: 0.09,
  swayPeriod: 7.3,
  /** what it glows with on its own beside the lamp's light: seen in the dark, not a light */
  glow: 0.24,
  /** the pool of its light on the glass: across (metres) */
  pool: 0.2,
  /** coming (fast) and going (slow, rising out of the way) */
  inTime: 0.15,
  outTime: 0.5,
  rise: 0.07,
  /** the turn when the card is changed (需求变更单) */
  flipTime: 0.38,
};

// the picture: the words over the card, and under them the pool on the glass, on one canvas, so that the whole thing is drawn at once
/** the card, on its side */
const CARD_PX = 512;
const CARD_PX_H = Math.round((CARD_PX * CARD_WIDTH) / CARD_HEIGHT);
/** room at its sides for its glow */
const SIDE = 24;
const W = CARD_PX + SIDE * 2;
const WORDS = 96;
const GAP = 10;
const FOOT = 18;
const H = WORDS + GAP + CARD_PX_H + FOOT;
const POOL = 128;
const ALL = H + POOL;
/** corner of the card, as the real one has it (3 mm on 64) */
const CORNER = Math.round((CARD_PX_H * 3) / 64);
/** pixels to metres on the card */
const METRE = (CARD_HEIGHT * TRUE_CARD.scale) / CARD_PX;

/**
 * The round's true card, hanging over the middle of the table (computers): the card on its side, in the frame and colours of
 * the cards in play, its name large across it, with 「本轮真牌」 over it. It floats slowly and glows a little, onto the glass under it; it goes up and out of the way when the
 * cards are turned over, a phone is checked or the match is over, and comes back after. One mesh (the card and its pool), one
 * picture, one draw; no light of its own.
 */
export class TrueCard {
  readonly mesh: THREE.Mesh;
  private readonly canvas = document.createElement('canvas');
  private readonly texture: THREE.CanvasTexture;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly positions: THREE.BufferAttribute;
  /** the corners of the words' top and the card's foot, leaned, in the mesh's own space (for checks) */
  private readonly corners: THREE.Vector3[];
  /** what is drawn on it: the card and the language */
  private drawn = '';
  /** where the card's name is on the picture (pixels), for checks */
  private name = { left: 0, top: 0, right: 0, bottom: 0 };
  private card: TargetCardType | null = null;
  /** how far it is there (0 to 1), and whether it is on its way in (it rises into place) or out (it rises away) */
  private shown = 0;
  private coming = true;
  private flip: { time: number; card: TargetCardType; en: boolean } | null = null;
  private time = 0;
  private eyeHeight = 0;
  private readonly spot = new THREE.Vector3();
  private readonly toEye = new THREE.Vector3();

  constructor(parent: THREE.Object3D) {
    this.canvas.width = W;
    this.canvas.height = ALL;
    this.drawPool();
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.material = new THREE.MeshStandardMaterial({
      map: this.texture,
      emissiveMap: this.texture,
      emissive: 0xffffff,
      emissiveIntensity: TRUE_CARD.glow,
      roughness: 0.42,
      metalness: 0,
      transparent: true,
      depthWrite: false,
    });
    // the card (its middle at the origin, leaned back: its top away from the eye, which is on +Z) and the pool, flat, under it
    const lean = new THREE.Matrix4().makeRotationX(-TRUE_CARD.lean);
    const [l, r] = [-W / 2, W / 2].map((x) => x * METRE);
    const [up, down] = [WORDS + GAP + CARD_PX_H / 2, CARD_PX_H / 2 + FOOT].map((y) => y * METRE);
    const card = [new THREE.Vector3(l, up, 0), new THREE.Vector3(r, up, 0), new THREE.Vector3(l, -down, 0), new THREE.Vector3(r, -down, 0)].map((v) => v.applyMatrix4(lean));
    const p = TRUE_CARD.pool / 2;
    const pool = [new THREE.Vector3(-p, 0, -p), new THREE.Vector3(p, 0, -p), new THREE.Vector3(-p, 0, p), new THREE.Vector3(p, 0, p)];
    const normal = new THREE.Vector3(0, 0, 1).applyMatrix4(lean);
    const geometry = new THREE.BufferGeometry();
    this.positions = new THREE.Float32BufferAttribute([...card, ...pool].flatMap((v) => [v.x, v.y, v.z]), 3);
    geometry.setAttribute('position', this.positions);
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute([...card.flatMap(() => [normal.x, normal.y, normal.z]), ...pool.flatMap(() => [0, 1, 0])], 3));
    const top = 1 - H / ALL;
    const floor = POOL / ALL;
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 0, top, 1, top, 0, 0, 1, 0, 0, floor, 1, floor], 2));
    geometry.setIndex([0, 2, 1, 1, 2, 3, 4, 6, 5, 5, 6, 7]);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
    // (for checks: the words' top and the card's foot, as wide as the words may be)
    const inset = SIDE * METRE;
    this.corners = [new THREE.Vector3(l + inset, up, 0), new THREE.Vector3(r - inset, up, 0), new THREE.Vector3(l + inset, -CARD_PX_H / 2 * METRE, 0), new THREE.Vector3(r - inset, -CARD_PX_H / 2 * METRE, 0)].map((v) => v.applyMatrix4(lean));
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = 'true card';
    this.mesh.visible = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    // (after the glass and whatever else is see-through: it is in front of all of that, and the glass must not come over it)
    this.mesh.renderOrder = 10;
    parent.add(this.mesh);
  }

  /** For checks: whether it is up, and the card it shows. */
  get state(): { shown: number; card: TargetCardType | null } {
    return { shown: Math.round(this.shown * 100) / 100, card: this.mesh.visible ? this.card : null };
  }

  /** The pool of light on the glass: a soft warm round, faint, at the bottom of the picture. */
  private drawPool(): void {
    const c = this.canvas.getContext('2d')!;
    const x = W / 2;
    const y = H + POOL / 2;
    const glow = c.createRadialGradient(x, y, 0, x, y, POOL / 2);
    glow.addColorStop(0, 'rgba(255, 218, 168, 0.46)');
    glow.addColorStop(0.45, 'rgba(255, 210, 160, 0.18)');
    glow.addColorStop(1, 'rgba(255, 205, 150, 0)');
    // (the quad on the glass is square, its part of the picture three times as wide: the round is drawn as wide)
    c.setTransform(W / POOL, 0, 0, 1, x - (x * W) / POOL, 0);
    c.fillStyle = glow;
    c.fillRect(0, H, W, POOL);
    c.setTransform(1, 0, 0, 1, 0, 0);
  }

  private draw(card: TargetCardType, en: boolean): void {
    const key = `${card}|${en}`;
    if (key === this.drawn) return;
    this.drawn = key;
    this.card = card;
    const c = this.canvas.getContext('2d')!;
    c.clearRect(0, 0, W, H);
    const left = SIDE;
    const top = WORDS + GAP;
    // a faint warm glow round the card, as if it gave off a little of the lamp's light
    c.save();
    c.shadowColor = 'rgba(255, 228, 184, 0.42)';
    c.shadowBlur = 16;
    c.fillStyle = '#d3cec5';
    c.beginPath();
    c.roundRect(left, top, CARD_PX, CARD_PX_H, CORNER);
    c.fill();
    c.restore();
    // its face: the card's frame and colours, its name large across it, in the player's language
    c.save();
    c.beginPath();
    c.roundRect(left, top, CARD_PX, CARD_PX_H, CORNER);
    c.clip();
    this.name = drawTrueCardFace(c, card.toLowerCase() as 'prd' | 'ddl' | 'report', en ? 'en' : 'zh', left, top, CARD_PX, CARD_PX_H);
    c.restore();
    // and the words over it
    const words = en ? 'TRUE CARD' : '本轮真牌';
    const spacing = en ? 6 : 10;
    let size = en ? 54 : 62;
    c.font = lettering(size, 600);
    c.letterSpacing = `${spacing}px`;
    const wide = c.measureText(words).width - spacing;
    if (wide > CARD_PX * 0.8) size = (size * CARD_PX * 0.8) / wide;
    c.font = lettering(size, 600);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.shadowColor = 'rgba(0, 0, 0, 0.7)';
    c.shadowBlur = 6;
    c.fillStyle = 'rgba(236, 228, 212, 0.94)';
    c.fillText(words, W / 2 + spacing / 2, WORDS / 2 + size * SIT.middle);
    c.letterSpacing = '0px';
    c.shadowBlur = 0;
    c.shadowColor = 'transparent';
    this.texture.needsUpdate = true;
  }

  /**
   * Every frame, before the picture is drawn. `card`: the true card as the scene has shown it (null: none, before the deal or in
   * the dice game); `wanted`: whether it should be up now; `top`: the glass; `eye`: the player's eye, which it turns to.
   */
  update(dt: number, card: TargetCardType | null, en: boolean, wanted: boolean, top: number, eye: THREE.Vector3): void {
    this.time += dt;
    const want = wanted && card !== null;
    if (card) {
      // (a new card while it is up turns it over; otherwise it is simply the new one when it comes)
      const key = `${card}|${en}`;
      if (key !== this.drawn && !this.flip) {
        if (this.shown > 0.5 && want && card !== this.card) this.flip = { time: 0, card, en };
        else this.draw(card, en);
      }
    }
    const was = this.shown;
    this.shown = want ? Math.min(1, this.shown + dt / TRUE_CARD.inTime) : Math.max(0, this.shown - dt / TRUE_CARD.outTime);
    if (was === 0 && this.shown > 0) this.coming = true;
    if (!want) this.coming = false;
    this.mesh.visible = this.shown > 0.001;
    if (!this.mesh.visible) {
      if (this.flip) this.draw(this.flip.card, this.flip.en);
      this.flip = null;
      return;
    }

    // where it hangs: rising into place on the way in, up and away on the way out
    const t = this.time;
    const eased = this.shown * this.shown * (3 - 2 * this.shown);
    let lift = this.coming ? -(1 - eased) * 0.012 : (1 - eased) * TRUE_CARD.rise;
    let turn = 0;
    if (this.flip) {
      this.flip.time += dt / TRUE_CARD.flipTime;
      const p = Math.min(1, this.flip.time);
      // (edge on half way: the new face is put on there, and it comes round the rest of the way)
      if (p >= 0.5) this.draw(this.flip.card, this.flip.en);
      turn = p < 0.5 ? p * Math.PI : (p - 1) * Math.PI;
      lift += Math.sin(p * Math.PI) * 0.012;
      if (p >= 1) this.flip = null;
    }
    lift += Math.sin((t / TRUE_CARD.bobPeriod) * Math.PI * 2) * TRUE_CARD.bob;
    // (the eye's height, slowly: a head that moves does not take the card with it)
    this.eyeHeight = this.eyeHeight === 0 ? eye.y : this.eyeHeight + (eye.y - this.eyeHeight) * (1 - Math.exp(-dt / 1.5));
    // its foot on the line from the eye over the far end of the phone across (the foot comes towards the eye as it leans)
    const half = (CARD_WIDTH * TRUE_CARD.scale) / 2;
    const slope = (this.eyeHeight - top - TRUE_CARD.clear.height) / Math.max(0.2, TRUE_CARD.clear.depth - eye.z);
    const footZ = TRUE_CARD.depth - half * Math.sin(TRUE_CARD.lean);
    const middle = this.eyeHeight - slope * (footZ - eye.z) + half * Math.cos(TRUE_CARD.lean);
    const [dx, dz] = [eye.x, eye.z - TRUE_CARD.depth];
    const away = Math.hypot(dx, dz) || 1;
    this.spot.set((-dz / away) * TRUE_CARD.aside, Math.max(top + 0.08, middle) + lift, TRUE_CARD.depth + (dx / away) * TRUE_CARD.aside);
    this.mesh.position.copy(this.spot);
    // it turns to the player round the upright (it is leaned in its own shape), and sways
    this.toEye.subVectors(eye, this.spot);
    const yaw = Math.atan2(this.toEye.x, this.toEye.z);
    const sway = Math.sin((t / TRUE_CARD.swayPeriod) * Math.PI * 2) * TRUE_CARD.sway;
    this.mesh.rotation.set(0, yaw + sway + turn, 0);
    // (the pool stays on the glass, a hair over it, however the card floats)
    const floor = top + 0.0015 - this.spot.y;
    for (let i = 4; i < 8; i += 1) this.positions.setY(i, floor);
    this.positions.needsUpdate = true;
    this.material.opacity = eased;
  }

  /** For checks: the corners of the card on the screen (CSS pixels), the words included; null when it is not up. */
  box(camera: THREE.Camera, screen: DOMRect): { left: number; top: number; right: number; bottom: number } | null {
    return this.mesh.visible ? this.onScreen(this.corners, camera, screen) : null;
  }

  /** For checks: the letters of the card's name on the screen (CSS pixels); null when it is not up. */
  nameBox(camera: THREE.Camera, screen: DOMRect): { left: number; top: number; right: number; bottom: number } | null {
    if (!this.mesh.visible) return null;
    const lean = new THREE.Matrix4().makeRotationX(-TRUE_CARD.lean);
    const middle = WORDS + GAP + CARD_PX_H / 2;
    const { left, top, right, bottom } = this.name;
    const corners = [[left, top], [right, top], [left, bottom], [right, bottom]].map(([x, y]) => new THREE.Vector3((x - W / 2) * METRE, (middle - y) * METRE, 0).applyMatrix4(lean));
    return this.onScreen(corners, camera, screen);
  }

  private onScreen(corners: THREE.Vector3[], camera: THREE.Camera, screen: DOMRect): { left: number; top: number; right: number; bottom: number } {
    this.mesh.updateWorldMatrix(true, false);
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const corner of corners) {
      const at = corner.clone().applyMatrix4(this.mesh.matrixWorld).project(camera);
      const sx = screen.left + (at.x * 0.5 + 0.5) * screen.width;
      const sy = screen.top + (-at.y * 0.5 + 0.5) * screen.height;
      [left, top, right, bottom] = [Math.min(left, sx), Math.min(top, sy), Math.max(right, sx), Math.max(bottom, sy)];
    }
    return { left, top, right, bottom };
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}
