import * as THREE from 'three';
import type { WorkAppId } from '../../../../shared/constants.ts';
import { APP_NAMES, APPS, appIcons, forgetIcons } from './apps.ts';
import { KEPT } from '../canvas.ts';
import { SIT, lettering } from '../font.ts';
import { night, phoneTime } from '../night.ts';

/** What a phone's screen shows. */
export type PhoneView =
  /** the lock screen every phone at the table has */
  | { kind: 'idle' }
  /** the seven apps: one of the unopened ones is to be opened. `left` seconds of `total` remain (null: no timer shown) */
  | { kind: 'choose'; checked: readonly WorkAppId[]; hover: WorkAppId | null; left: number | null; total: number; keys: boolean; drag?: number }
  | { kind: 'opening'; app: WorkAppId }
  /** an ordinary message */
  | { kind: 'safe'; app: WorkAppId; text: string }
  /** the overtime notice */
  | { kind: 'hit'; app: WorkAppId; text: string }
  /** the boss is calling; `step` counts on while it rings */
  | { kind: 'call'; step: number }
  /** the apps and their red dots, large enough for the whole table; `going`: this one goes out now */
  | { kind: 'dots'; checked: readonly WorkAppId[]; going: WorkAppId | null }
  /** the choice of apps torn to pieces by a jammer (`step` counts on), then no service, then nothing */
  | { kind: 'noise'; checked: readonly WorkAppId[]; step: number }
  | { kind: 'none' }
  | { kind: 'dark' };

const W = 512;
const H = 1056;
/**
 * The apps as tiles: three in the top row, then two rows of two on the left. The right of the screen lower down is
 * where the thumb of the hand that holds the phone lies.
 */
const COLUMNS = [102, 256, 410];
const ROWS = [356, 584, 808];
const ICON = 128;
const TILE = { halfWidth: 76, above: 78, below: 112 };
const tileAt = (index: number): { x: number; y: number } => (index < 3 ? { x: COLUMNS[index], y: ROWS[0] } : { x: COLUMNS[(index - 3) % 2], y: ROWS[1 + Math.floor((index - 3) / 2)] });

/** the light a screen throws, by what it shows (an app that opens: a cold white; nothing in it: a little cold green) */
const GLOW: Record<PhoneView['kind'], number> = { idle: 0x000000, choose: 0xb9cdfd, opening: 0xe4ecff, safe: 0xb4e6cc, hit: 0xff5442, call: 0xd9e4ff, dots: 0xffa99c, noise: 0xaebad0, none: 0x59606c, dark: 0x000000 };

type Ctx = CanvasRenderingContext2D;

function box(c: Ctx, x: number, y: number, width: number, height: number, radius: number): void {
  c.beginPath();
  c.roundRect(x, y, width, height, radius);
}

function text(c: Ctx, value: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'center', weight = '600'): void {
  c.font = lettering(size, weight);
  c.fillStyle = color;
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.fillText(value, x, y + size * SIT.middle);
}

/** Break a line of mixed Chinese and Latin text to a width: Latin words are kept whole. */
function wrap(c: Ctx, value: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const part of value.match(/[A-Za-z0-9@.,:;!?'"’\-]+\s*|\s+|[^\sA-Za-z0-9]/g) ?? []) {
    // (a closing mark never starts a line)
    if (line && c.measureText(line + part).width > width && !/^[，。、！？：；」』）,.!?:;)]/.test(part)) {
      lines.push(line.trimEnd());
      line = part.trimStart();
    } else {
      line += part;
    }
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines;
}

/**
 * The lit screen of one phone at the table, drawn on a canvas of its own: the apps to choose from, the app being
 * opened, and what was in it. Until something is shown the phone keeps the lock screen it was made with.
 */
export class PhoneScreen {
  /** the screen itself: what a pointer has to hit */
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** the colour of the light it throws now (black: none) */
  readonly glow = new THREE.Color(0);
  private readonly lock: THREE.Texture | null;
  private readonly canvas = document.createElement('canvas');
  private readonly texture: THREE.CanvasTexture;
  private readonly icons: ReturnType<typeof appIcons>;
  private view: PhoneView = { kind: 'idle' };
  private drawn = '';
  private readonly redraw = (): void => {
    this.drawn = '';
    this.show(this.view);
  };

  constructor(
    phone: THREE.Object3D,
    private readonly lang: 'zh' | 'en' = 'zh',
    /** the wall clock (seconds since 23:52), for the time in the corner */
    private readonly wall: () => number = () => night.wall,
  ) {
    this.mesh = phone.getObjectByName('screen') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    // (its own material: the phones share one until now)
    this.mesh.material = this.mesh.material.clone();
    this.lock = this.mesh.material.map;
    this.canvas.width = W;
    this.canvas.height = H;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.icons = appIcons(this.redraw);
  }

  get kind(): PhoneView['kind'] {
    return this.view.kind;
  }

  /** Put this on the screen. Drawn again only when what is shown has changed (the time left: by the quarter second). */
  show(view: PhoneView): void {
    this.view = view;
    const key = JSON.stringify(view.kind === 'choose' && view.left !== null ? { ...view, left: Math.ceil(view.left * 4) } : view);
    if (key === this.drawn) return;
    this.drawn = key;
    this.glow.setHex(GLOW[view.kind]);
    const material = this.mesh.material;
    if (view.kind === 'idle') {
      material.map = this.lock;
      material.color.setScalar(0.92);
      return;
    }
    const c = this.canvas.getContext('2d', KEPT)!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    if (view.kind === 'choose') this.drawChoose(c, view);
    else if (view.kind === 'opening') this.drawOpening(c, view.app);
    else if (view.kind === 'call') this.drawCall(c, view.step);
    else if (view.kind === 'dots') this.drawDots(c, view.checked, view.going);
    else if (view.kind === 'noise') this.drawNoise(c, view.checked, view.step);
    else if (view.kind === 'none' || view.kind === 'dark') this.drawNothing(c, view.kind === 'none');
    else this.drawMessage(c, view.app, view.text, view.kind === 'hit');
    this.texture.needsUpdate = true;
    material.map = this.texture;
    material.color.setScalar(1);
  }

  /** The app whose tile is at this place on the screen (`uv` as the pointer's ray gives it), while there is a choice. */
  appAt(uv: THREE.Vector2): WorkAppId | null {
    if (this.view.kind !== 'choose') return null;
    const x = uv.x * W;
    const y = (1 - uv.y) * H;
    for (let i = 0; i < APPS.length; i += 1) {
      const at = tileAt(i);
      if (Math.abs(x - at.x) <= TILE.halfWidth && y >= at.y - TILE.above && y <= at.y + TILE.below) return this.view.checked.includes(APPS[i]) ? null : APPS[i];
    }
    return null;
  }

  /** Where an app's tile is (world space, the middle of its icon): for checks that click it. */
  pointOf(app: WorkAppId): THREE.Vector3 {
    const at = tileAt(APPS.indexOf(app));
    const geometry = this.mesh.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox!;
    return this.mesh.localToWorld(new THREE.Vector3(min.x + (at.x / W) * (max.x - min.x), min.y + (1 - at.y / H) * (max.y - min.y), 0));
  }

  dispose(): void {
    forgetIcons(this.redraw);
    this.mesh.material.map = this.lock;
    this.texture.dispose();
  }

  private name(app: WorkAppId): string {
    return APP_NAMES[app][this.lang];
  }

  private icon(c: Ctx, app: WorkAppId, x: number, y: number, size: number): void {
    const image = this.icons[app];
    if (image.complete && image.naturalWidth > 0) {
      c.drawImage(image, x - size / 2, y - size / 2, size, size);
    } else {
      c.fillStyle = '#2a3140';
      box(c, x - size / 2, y - size / 2, size, size, size * 0.22);
      c.fill();
    }
  }

  private status(c: Ctx, color: string): void {
    text(c, phoneTime(this.wall()), 34, 42, 26, color, 'left', '700');
    text(c, this.lang === 'zh' ? '电量 3%' : '3%', W - 34, 42, 22, '#ff6b5e', 'right');
  }

  private homeBar(c: Ctx): void {
    c.fillStyle = 'rgba(255,255,255,0.55)';
    box(c, W / 2 - 80, H - 34, 160, 8, 4);
    c.fill();
  }

  private drawChoose(c: Ctx, view: Extract<PhoneView, { kind: 'choose' }>): void {
    const zh = this.lang === 'zh';
    const paper = c.createLinearGradient(0, 0, 0, H);
    paper.addColorStop(0, '#0f131d');
    paper.addColorStop(1, '#1b1626');
    c.fillStyle = paper;
    c.fillRect(0, 0, W, H);
    this.status(c, '#ffffff');
    const unread = APPS.length - view.checked.length;
    text(c, zh ? '点开一条未读' : 'Open one unread', W / 2, 112, 42, '#ffffff', 'center', '800');
    text(c, zh ? `${unread} 条未读里有 1 条加班通知` : `1 of these ${unread} is the overtime notice`, W / 2, 162, 23, 'rgba(255,255,255,0.68)');
    if (view.left !== null) {
      // the rule's timer: a bar that runs out, and the seconds
      const share = Math.max(0, Math.min(1, view.left / view.total));
      const low = view.left < 7;
      c.fillStyle = 'rgba(255,255,255,0.14)';
      box(c, 36, 204, W - 72, 12, 6);
      c.fill();
      c.fillStyle = low ? '#ff5442' : '#f2b441';
      box(c, 36, 204, Math.max(12, (W - 72) * share), 12, 6);
      c.fill();
      const seconds = Math.ceil(view.left);
      text(c, zh ? `剩 ${seconds} 秒` : `${seconds} s left`, W / 2, 246, 24, low ? '#ff7a6c' : 'rgba(255,255,255,0.8)', 'center', '700');
    }
    APPS.forEach((app, i) => {
      const at = tileAt(i);
      // (a thumb that pulls the list down a little)
      at.y += view.drag ?? 0;
      const read = view.checked.includes(app);
      const over = view.hover === app && !read;
      const size = over ? ICON + 10 : ICON;
      c.globalAlpha = read ? 0.26 : 1;
      this.icon(c, app, at.x, at.y, size);
      c.globalAlpha = 1;
      if (over) {
        c.strokeStyle = '#ffffff';
        c.lineWidth = 5;
        box(c, at.x - size / 2 - 5, at.y - size / 2 - 5, size + 10, size + 10, size * 0.26);
        c.stroke();
      }
      text(c, this.name(app), at.x, at.y + 90, 23, read ? 'rgba(255,255,255,0.35)' : '#ffffff', 'center', over ? '800' : '600');
      if (read) {
        text(c, zh ? '已读' : 'read', at.x, at.y, 26, 'rgba(255,255,255,0.6)', 'center', '700');
        return;
      }
      // the red dot nobody wants to open
      c.fillStyle = '#ee3b2f';
      c.beginPath();
      c.arc(at.x + size / 2 - 8, at.y - size / 2 + 8, 19, 0, Math.PI * 2);
      c.fill();
      text(c, '1', at.x + size / 2 - 8, at.y - size / 2 + 9, 24, '#ffffff', 'center', '800');
      if (view.keys) {
        // its key, as the caps on the action bar
        c.fillStyle = 'rgba(10,12,18,0.86)';
        box(c, at.x - size / 2 - 10, at.y - size / 2 - 10, 38, 38, 9);
        c.fill();
        c.strokeStyle = 'rgba(255,255,255,0.55)';
        c.lineWidth = 2;
        c.stroke();
        text(c, String(i + 1), at.x - size / 2 + 9, at.y - size / 2 + 10, 23, '#ffffff', 'center', '700');
      }
    });
    this.homeBar(c);
  }

  /** Who it is, as large as it goes: it has to be read from the other side of the table. */
  private drawCall(c: Ctx, step: number): void {
    const zh = this.lang === 'zh';
    const paper = c.createLinearGradient(0, 0, 0, H);
    paper.addColorStop(0, '#2a323f');
    paper.addColorStop(1, '#0c0f15');
    c.fillStyle = paper;
    c.fillRect(0, 0, W, H);
    this.status(c, '#ffffff');
    // (no picture: the grey head that every phone has)
    const [x, y, r] = [W / 2, 268, 118];
    c.strokeStyle = `rgba(255,255,255,${step % 2 ? 0.34 : 0.1})`;
    c.lineWidth = 14;
    c.beginPath();
    c.arc(x, y, r + 24, 0, Math.PI * 2);
    c.stroke();
    c.save();
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.clip();
    c.fillStyle = '#8b94a3';
    c.fillRect(x - r, y - r, r * 2, r * 2);
    c.fillStyle = '#e4e8ee';
    c.beginPath();
    c.arc(x, y - 26, 46, 0, Math.PI * 2);
    c.ellipse(x, y + 112, 92, 84, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();
    text(c, zh ? '老板' : 'BOSS', W / 2, 520, zh ? 196 : 150, '#ffffff', 'center', '900');
    text(c, zh ? '来电' : 'calling', W / 2, 668, 60, 'rgba(255,255,255,0.72)');
    // take it, or do not
    for (const [at, color, turn] of [[132, '#e5392d', 2.36], [380, '#2fb45a', 0]] as const) {
      c.fillStyle = color;
      c.beginPath();
      c.arc(at, 868, 74, 0, Math.PI * 2);
      c.fill();
      c.save();
      c.translate(at, 868);
      c.rotate(turn - 0.78);
      c.strokeStyle = '#ffffff';
      c.lineCap = 'round';
      c.lineWidth = 19;
      c.beginPath();
      c.arc(0, -34, 46, 0.5, Math.PI - 0.5);
      c.stroke();
      c.lineWidth = 27;
      for (const side of [-1, 1]) {
        c.beginPath();
        c.moveTo(side * 39, -12);
        c.lineTo(side * 34, 2);
        c.stroke();
      }
      c.restore();
    }
    this.homeBar(c);
  }

  /** All seven with their red dots, nothing else: three rows, as large as the screen takes them. */
  private drawDots(c: Ctx, checked: readonly WorkAppId[], going: WorkAppId | null): void {
    c.fillStyle = '#0f131d';
    c.fillRect(0, 0, W, H);
    this.status(c, '#ffffff');
    APPS.forEach((app, i) => {
      const at = i < 3 ? { x: 96 + i * 160, y: 250 } : { x: 136 + ((i - 3) % 2) * 240, y: 520 + Math.floor((i - 3) / 2) * 270 };
      const size = i < 3 ? 138 : 176;
      const read = checked.includes(app) && app !== going;
      c.globalAlpha = read ? 0.24 : 1;
      this.icon(c, app, at.x, at.y, size);
      c.globalAlpha = 1;
      const [x, y] = [at.x + size / 2 - 12, at.y - size / 2 + 12];
      if (app === going) {
        // (going out: a white ring round the last of it)
        c.strokeStyle = '#ffffff';
        c.lineWidth = 9;
        c.beginPath();
        c.arc(x, y, 52, 0, Math.PI * 2);
        c.stroke();
        c.fillStyle = '#ffffff';
        c.beginPath();
        c.arc(x, y, 24, 0, Math.PI * 2);
        c.fill();
      } else if (!read) {
        c.fillStyle = '#ff3b2d';
        c.beginPath();
        c.arc(x, y, i < 3 ? 36 : 44, 0, Math.PI * 2);
        c.fill();
        text(c, '1', x, y, i < 3 ? 42 : 52, '#ffffff', 'center', '800');
      }
    });
    this.homeBar(c);
  }

  /** The picture comes apart: in bands that slide, then in snow. */
  private drawNoise(c: Ctx, checked: readonly WorkAppId[], step: number): void {
    this.drawChoose(c, { kind: 'choose', checked, hover: null, left: null, total: 1, keys: false });
    let state = 31 + step * 7919;
    const random = (): number => (state = (state * 16807) % 2147483647) / 2147483647;
    const worse = Math.min(1, step / 5);
    for (let y = 0; y < H; ) {
      const h = 16 + Math.floor(random() * 90);
      const over = (random() - 0.5) * W * (0.25 + worse * 0.9);
      if (random() < 0.5 + worse * 0.5) c.drawImage(this.canvas, 0, y, W, Math.min(h, H - y), over, y, W, Math.min(h, H - y));
      if (random() < 0.3 + worse * 0.3) {
        c.fillStyle = ['rgba(255,70,60,0.35)', 'rgba(70,220,255,0.32)', 'rgba(0,0,0,0.8)', 'rgba(255,255,255,0.4)'][Math.floor(random() * 4)];
        c.fillRect(0, y + random() * h, W, 4 + random() * 22);
      }
      y += h;
    }
    const grain = 16;
    for (let y = 0; y < H; y += grain) {
      for (let x = 0; x < W; x += grain) {
        if (random() > 0.15 + worse * 0.75) continue;
        const light = Math.floor(random() * 235);
        c.fillStyle = `rgb(${light},${light},${light + 14})`;
        c.fillRect(x, y, grain, grain / 2 + random() * grain);
      }
    }
  }

  /** No service: the bars struck out, and the two words. Or the screen has gone dark. */
  private drawNothing(c: Ctx, on: boolean): void {
    c.fillStyle = on ? '#090a0d' : '#030304';
    c.fillRect(0, 0, W, H);
    if (!on) return;
    const [x, y] = [W / 2, 262];
    c.fillStyle = '#7d8592';
    for (let i = 0; i < 4; i += 1) {
      const tall = 54 + i * 46;
      box(c, x - 128 + i * 68, y + 96 - tall, 46, tall, 9);
      c.fill();
    }
    c.lineCap = 'round';
    for (const [color, wide] of [['#090a0d', 46], ['#ff4a3c', 22]] as const) {
      c.strokeStyle = color;
      c.lineWidth = wide;
      c.beginPath();
      c.moveTo(x - 146, y - 116);
      c.lineTo(x + 150, y + 118);
      c.stroke();
    }
    const zh = this.lang === 'zh';
    text(c, zh ? '无服务' : 'No service', W / 2, 522, zh ? 148 : 84, '#ffffff', 'center', '900');
  }

  private drawOpening(c: Ctx, app: WorkAppId): void {
    const zh = this.lang === 'zh';
    c.fillStyle = '#0f131d';
    c.fillRect(0, 0, W, H);
    this.status(c, '#ffffff');
    this.icon(c, app, W / 2, 430, 216);
    text(c, this.name(app), W / 2, 594, 42, '#ffffff', 'center', '800');
    text(c, zh ? '正在点开…' : 'Opening…', W / 2, 652, 28, 'rgba(255,255,255,0.7)');
    this.homeBar(c);
  }

  private drawMessage(c: Ctx, app: WorkAppId, words: string, hit: boolean): void {
    const zh = this.lang === 'zh';
    if (hit) {
      const paper = c.createLinearGradient(0, 0, 0, H);
      paper.addColorStop(0, '#4a0c10');
      paper.addColorStop(1, '#16070a');
      c.fillStyle = paper;
    } else {
      c.fillStyle = '#11151c';
    }
    c.fillRect(0, 0, W, H);
    this.status(c, '#ffffff');
    let y = 112;
    if (hit) {
      text(c, zh ? '加班通知' : 'OVERTIME', W / 2, 138, 64, '#ff5f4e', 'center', '900');
      y = 226;
    }
    // who it is from
    this.icon(c, app, 66, y, 60);
    text(c, this.name(app), 110, y - 12, 28, '#ffffff', 'left', '700');
    text(c, zh ? '刚刚' : 'now', 110, y + 20, 21, 'rgba(255,255,255,0.55)', 'left');
    // what it says
    c.font = lettering(31, 600);
    const lines = wrap(c, words.replace(/^[「"]\s?|[」"]$/g, ''), W - 72 - 48);
    const top = y + 62;
    const height = lines.length * 46 + 44;
    c.fillStyle = hit ? 'rgba(255,84,66,0.16)' : '#222935';
    box(c, 36, top, W - 72, height, 22);
    c.fill();
    if (hit) {
      c.strokeStyle = 'rgba(255,95,78,0.8)';
      c.lineWidth = 3;
      c.stroke();
    }
    lines.forEach((line, i) => text(c, line, 60, top + 45 + i * 46, 31, hit ? '#ffe9e5' : '#f1f3f6', 'left'));
    if (hit) {
      // stamped: tonight
      c.save();
      c.translate(W / 2, Math.min(H - 150, top + height + 150));
      c.rotate(-0.1);
      c.strokeStyle = '#ff5f4e';
      c.lineWidth = 6;
      box(c, -158, -52, 316, 104, 14);
      c.stroke();
      text(c, zh ? '今晚加班' : 'STAY TONIGHT', 0, 2, zh ? 62 : 40, '#ff5f4e', 'center', '900');
      c.restore();
    } else {
      text(c, zh ? '已读' : 'read', W - 44, top + height + 26, 21, 'rgba(255,255,255,0.45)', 'right');
    }
    this.homeBar(c);
  }
}
