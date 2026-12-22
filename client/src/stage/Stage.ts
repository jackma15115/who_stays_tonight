/// <reference types="vite/client" />
import * as THREE from 'three';
import { Character } from './Character.ts';
import { Chairs } from './chairs.ts';
import { GRAINS, quality } from './quality.ts';
import { Room } from './room/Room.ts';
import { Warmer } from './warm.ts';
import { advance, night } from './night.ts';
import { lockTime } from './props/tableProps.ts';

/** Metres. A small table so four people sit close enough to read each other's faces. */
export const LAYOUT = {
  tableRadius: 0.56,
  tableHeight: 0.74,
  seatRadius: 0.82,
  seatHeight: 0.455,
};

/** You, the player to your left, across, to your right. The side seats sit a little past the middle so they stay in view. */
const SEAT_ANGLES = [0, 1.83, Math.PI, -1.83];

/**
 * The room, the table, the light and the camera. Characters are added by the caller.
 *
 * Kept deliberately cheap: the office and almost all of its light are baked
 * (see room/Room.ts), the lamp over the table is the one real light with the one
 * shadow, and the frame is drawn straight to the screen with no post-processing.
 */
export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.03, 40);
  readonly renderer: THREE.WebGLRenderer;
  /** Where the player wants to look: yaw to the left, pitch downwards (radians). */
  readonly lookGoal = { yaw: 0, pitch: 0.2 };
  readonly look = { yaw: 0, pitch: 0.2 };
  readonly seats: THREE.Group[] = [];
  /**
   * Everyone at the table and everything of the match on it (the seats, and the cards, phones, cans, cups and plate that
   * `createTable` puts there): out of sight in one step with `visible`. It has no light in it, so hiding it is cheap.
   */
  readonly tableSet = new THREE.Group();
  /** The office around the table: its model, baked light, lamp and drawn content. */
  readonly room: Room;

  /** The room can be seen. Until then nothing is drawn and its clock stands. */
  open = false;
  /** Its light probe is taken: people are lit by the room, and polished things mirror it. */
  probed = false;
  /** Who and what first came to the table can be seen too. */
  peopled = false;
  private arriving = false;
  private readonly warmer: Warmer;

  private time = 0;
  private wall = night.wall;
  /** whether the lamp's shadows are drawn this picture, on a machine slow in its processor (see render) */
  private shadowTurn = false;
  /**
   * Seconds since the wall clock said 23:52 (`night.ts`): from 23:52 when the page opens, only ever forward, slowing towards dawn. In a
   * match it is the match's clock (`began`), the same on every page of it, unless this page's own is still ahead (its report not yet in).
   */
  get clock(): number {
    return this.wall;
  }
  /** the wall clock in a match (seconds since 23:52), null while none is on or the match does not say */
  began: (() => number | null) | null = null;
  private shakeAmount = 0;
  private zoomFov: number | null = null;
  /** the lens as it was when the view left (0: the view is where it belongs) */
  private wide = 0;
  /** the chairs at the table, for whoever turns one */
  readonly chairs: Chairs;
  /** the view leaves the head for a moment: from where, at what, and how far it has gone over to that */
  flight: { eye: THREE.Vector3; at: THREE.Vector3; share: number; fov: number } | null = null;
  /** how far the player has turned with their chair (radians): the view goes round with them */
  spin = 0;
  private normalFov = 62;

  constructor(private readonly container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    // (asking after every shader's faults holds the page three times for each; while building the game they are asked for)
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    // the soft filter blends between the shadow map's texels: an edge on a hand held close to the eye is a line, not stairs
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;cursor:grab';

    this.scene.background = new THREE.Color(0x05070c);
    // a little haze, so the far desks sit behind the near ones
    this.scene.fog = new THREE.FogExp2(0x161a24, 0.045);
    this.room = new Room(this.scene, LAYOUT.tableHeight, this.renderer);
    // the chairs are part of the room; a seat is only the place a character is put
    this.tableSet.name = 'table set';
    this.scene.add(this.tableSet);
    for (let k = 0; k < 4; k += 1) {
      const angle = SEAT_ANGLES[k];
      const seat = new THREE.Group();
      seat.position.set(Math.sin(angle) * LAYOUT.seatRadius, 0, -Math.cos(angle) * LAYOUT.seatRadius);
      seat.rotation.y = -angle;
      this.tableSet.add(seat);
      this.seats.push(seat);
    }

    this.chairs = new Chairs(this.room.group, this.seats);

    // A phone takes the graphics away from a page in the background, a busy machine from any. What was loaded comes back
    // by itself; the light probe was drawn here and has to be taken again, or the room stays dark for the rest of the match.
    // (and every shader has to be made again: nothing is drawn until they are there)
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.open = false;
      void this.show();
    });

    this.warmer = new Warmer(this.renderer, this.scene);
    // whoever is loaded is handed over when they can be drawn at once
    Character.warm = (character) => this.prepare(character.root);
    // (on a slow line everything at once means nothing for a long time: the room first)
    Character.after = this.room.fetched;
    void this.room.ready.then(() => this.show());

    this.bindLook();
    this.grain();
    quality.subscribe(() => this.grain());
    window.addEventListener('resize', () => this.grain());
  }

  /** How finely the picture is drawn (quality.ts). Nothing here needs another shader, so a change is seen at once. */
  private grain(): void {
    const { ratio, shadow, stride } = GRAINS[quality.step];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, ratio));
    const lamp = this.room.key.shadow;
    if (lamp.mapSize.x !== shadow) {
      lamp.mapSize.set(shadow, shadow);
      lamp.map?.dispose();
      lamp.map = null;
    }
    // (three's soft filter is replaced by one that takes this for its stride: room/softShadow.ts)
    lamp.radius = stride;
    this.resize();
  }

  /** Have the shaders of these things made, as the screen and the lamp's shadow need them. Resolves when they can be drawn. */
  async prepare(things: THREE.Object3D): Promise<void> {
    this.warmer.rehearse(() => {
      this.renderer.compile(things, this.camera, this.scene);
      this.renderer.shadowMap.render([this.room.key], things as THREE.Scene, this.camera);
    });
    await this.warmer.ready();
  }

  /** The room is loaded: it is shown when it can be drawn, and gets its light probe when that can be. */
  private async show(): Promise<void> {
    const seen = this.prepare(this.scene);
    this.warmer.rehearse(() => this.room.takeProbe());
    const probe = this.warmer.ready();
    await seen;
    this.open = true;
    await probe;
    this.room.takeProbe();
    this.probed = true;
  }

  private bindLook(): void {
    const element = this.renderer.domElement;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    element.addEventListener('pointerdown', (event) => {
      dragging = true;
      lastX = event.clientX;
      lastY = event.clientY;
      element.setPointerCapture(event.pointerId);
      element.style.cursor = 'grabbing';
    });
    element.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      const scale = 0.0042;
      this.lookGoal.yaw = THREE.MathUtils.clamp(this.lookGoal.yaw + (event.clientX - lastX) * scale, -1.5, 1.5);
      this.lookGoal.pitch = THREE.MathUtils.clamp(this.lookGoal.pitch - (event.clientY - lastY) * scale, -0.6, 1.2);
      lastX = event.clientX;
      lastY = event.clientY;
    });
    const stop = () => {
      dragging = false;
      element.style.cursor = 'grab';
    };
    element.addEventListener('pointerup', stop);
    element.addEventListener('pointercancel', stop);
  }

  /** Narrow the lens for a close look (degrees), or pass null for the normal view. */
  zoom(fov: number | null): void {
    this.zoomFov = fov;
    this.resize();
  }

  /** The normal view's height (degrees): a little wider where more of the table has to be in it. */
  widen(fov: number): void {
    if (fov === this.normalFov) return;
    this.normalFov = fov;
    this.resize();
  }

  /** A short jolt, for a hand hitting the table. */
  shake(amount: number): void {
    this.shakeAmount = Math.max(this.shakeAmount, amount);
  }

  resize(): void {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    // keep the horizontal view on narrow screens
    this.camera.fov = this.zoomFov ?? (width / height < 1.2 ? 74 : this.normalFov);
    this.camera.updateProjectionMatrix();
  }

  /** Aim the camera from `eye` along the eased look direction, then draw. */
  render(dt: number, eye: THREE.Vector3, forwardYaw: number): void {
    const k = 1 - Math.exp(-12 * dt);
    this.look.yaw += (this.lookGoal.yaw - this.look.yaw) * k;
    this.look.pitch += (this.lookGoal.pitch - this.look.pitch) * k;
    const yaw = forwardYaw + this.look.yaw + this.spin;
    const cos = Math.cos(this.look.pitch);
    const direction = new THREE.Vector3(Math.sin(yaw) * cos, -Math.sin(this.look.pitch), Math.cos(yaw) * cos);
    this.camera.position.copy(eye);
    if (this.shakeAmount > 0.0005) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeAmount;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeAmount;
      this.shakeAmount *= Math.exp(-9 * dt);
    }
    const { flight } = this;
    if (flight || this.wide) {
      // (the lens goes with it, and is given back as it was)
      this.wide = this.wide || this.camera.fov;
      const there = flight ? Math.min(this.wide, this.camera.aspect < 1.5 ? flight.fov * (1.5 / this.camera.aspect) : flight.fov) : this.wide;
      this.camera.fov = THREE.MathUtils.lerp(this.wide, there, flight?.share ?? 0);
      this.camera.updateProjectionMatrix();
      if (!flight) this.wide = 0;
    }
    if (flight && flight.share > 0) {
      // (the place and the way it looks go over together)
      const over = flight.at.clone().sub(flight.eye).normalize();
      this.camera.position.lerp(flight.eye, flight.share);
      direction.lerp(over, flight.share).normalize();
    }
    this.camera.lookAt(direction.add(this.camera.position));
    if (!this.open) return;
    this.time += dt;
    this.wall = Math.max(advance(this.wall, dt), this.began?.() ?? 0);
    night.wall = this.wall;
    this.room.update(this.time, this.wall);
    lockTime(this.wall);
    // the first people at the table, with what lies on it, are left out until they can be drawn without a wait
    if (!this.peopled && !this.arriving && this.seats.some((seat) => seat.children.length > 0)) {
      this.arriving = true;
      void this.prepare(this.tableSet).then(() => {
        this.peopled = true;
      });
    }
    const { visible } = this.tableSet;
    if (!this.peopled) this.tableSet.visible = false;
    // (a machine slow in its processor, not in its drawing (quality.ts): the lamp's shadows are drawn every second picture, which
    // takes a tenth off each; nowhere else, so a machine that keeps up sees what it saw)
    const { shadowMap } = this.renderer;
    shadowMap.autoUpdate = !quality.cpuBound;
    if (quality.cpuBound) shadowMap.needsUpdate = this.shadowTurn = !this.shadowTurn;
    this.renderer.render(this.scene, this.camera);
    this.tableSet.visible = visible;
  }
}
