import * as THREE from 'three';
import { KEPT } from '../canvas.ts';
import { HAND, MONO, SANS as FONT, SIT, lettering, typed } from '../font.ts';
import { NEON } from './neon.ts';

/** What a monitor in the office can be showing. */
export const SCREEN_KINDS = ['alert', 'dashboard', 'code', 'stream', 'buildFailed', 'sheet', 'shop', 'video', 'stocks', 'chat', 'game', 'jobs', 'slides'] as const;
export type ScreenKind = (typeof SCREEN_KINDS)[number];

/** Width over height of every screen picture. */
export const SCREEN_ASPECT = 1.6;

/**
 * Everything in the room that is drawn rather than modelled. All of it is
 * self-lit (it reads the same in a dark room) and maps to UV 0..1.
 *
 * Screens, the skyline and the clock's digits are shown at full brightness, as
 * things that emit light. Lettering, posters and the whiteboard are held at the
 * level of a dark room; their materials are `MeshBasicMaterial`, so
 * `material.color` scales them.
 */
export interface RoomContent {
  /** Material for a monitor showing `kind`. One shared material per kind: put it on a quad with UV 0..1. */
  screen(kind: ScreenKind): THREE.Material;
  /** The CBD at night for the windows, and its width over height. Repeats horizontally. */
  skyline: THREE.Texture;
  skylineAspect: number;
  /**
   * The slogans, one each, as planes facing +z, centred, sized in metres: two of 3.3 by 0.46 as wall lettering (white
   * characters, a small English line, nothing behind: the wall shows through), then two of 2.4 by 0.4: the third on an
   * LED ticker that runs, the fourth as a neon sign.
   */
  banners: THREE.Mesh[];
  /** Framed posters, one big word and one small line each: planes facing +z, centred, 0.6 m by 0.8 m. */
  posters: THREE.Mesh[];
  /** The glass board's surface, with what is written on it: a plane facing +z, 2.4 m by 1.2 m. */
  whiteboard: THREE.Mesh;
  /** A digital wall clock facing +z, 0.78 m by 0.22 m, showing a few minutes to midnight with the seconds running. */
  clock: THREE.Object3D;
  /** The picture on a wall-mounted television (the overtime league table): a plane facing +z, 1.6 m by 0.9 m, lit like a screen. */
  television: THREE.Mesh;
  /**
   * The glass of the office (smoke, a frosted band, the name on the door), with alpha: the long wall on the left
   * half of the picture, an end wall on the right half, 2.8 m to each half and to its height.
   */
  officeGlass: THREE.Texture;
  /** Advance whatever moves: scrolling logs, blinking alerts, the clock. `time` in seconds. */
  update(time: number, wall?: number): void;
}

/** The slogan in tubes. Its outlines are in neon.ts: `pipeline/fonts/cut.py` has to run again when this changes. */
const NEON_WORDS = '奋斗在当下 调休在来年';
/** Screen pictures are drawn at this size. */
const W = 512;
const H = 320;
/** Brightness of things that are lit by the room rather than by themselves. */
const SIGN_LEVEL = 0.3;
/** The one accent colour of the office: a cold blue, used sparingly. */
const ACCENT = '#8fd0ff';
const CLOCK_LEVEL = 0.85;
/** How many times finer than the texture the skyline is drawn; higher puts the towers further away. */
const SKYLINE_DETAIL = 2;
/** The clock starts here: eight minutes to midnight. */
const START_SECONDS = 23 * 3600 + 52 * 60;

type Ctx = CanvasRenderingContext2D;
type Random = () => number;

/** Repeatable scatter, so the room looks the same every time. */
function seeded(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function canvasTexture(width: number, height: number, draw: (c: Ctx) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d', KEPT)!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function fill(c: Ctx, color: string, x: number, y: number, width: number, height: number): void {
  c.fillStyle = color;
  c.fillRect(x, y, width, height);
}

function text(c: Ctx, value: string, x: number, y: number, size: number, color: string, weight = '', family = FONT, align: CanvasTextAlign = 'left'): void {
  c.font = family === FONT ? lettering(size, weight) : family === MONO ? typed(size, weight) : `${weight} ${size}px ${family}`.trim();
  c.fillStyle = color;
  c.textAlign = align;
  c.textBaseline = 'alphabetic';
  c.fillText(value, x, family === FONT ? y + size * SIT.alphabetic : y);
}

function rounded(c: Ctx, color: string, x: number, y: number, width: number, height: number, radius: number): void {
  c.fillStyle = color;
  c.beginPath();
  c.roundRect(x, y, width, height, radius);
  c.fill();
}

/** A window title bar with its three buttons. */
function titleBar(c: Ctx, title: string, background: string, color: string): void {
  fill(c, background, 0, 0, W, 30);
  ['#ff5f57', '#febc2e', '#28c840'].forEach((dot, i) => {
    c.fillStyle = dot;
    c.beginPath();
    c.arc(16 + i * 18, 15, 5.5, 0, Math.PI * 2);
    c.fill();
  });
  text(c, title, 76, 21, 15, color);
}

// ---------------------------------------------------------------- screens

const SCREENS: Record<Exclude<ScreenKind, 'stream'>, (c: Ctx, random: Random) => void> = {
  // the pager nobody is answering
  alert(c) {
    fill(c, '#2a0406', 0, 0, W, H);
    fill(c, '#e5281f', 0, 0, W, 58);
    text(c, '⚠ P0 告警', 18, 41, 32, '#ffffff', 'bold');
    text(c, '23:52', W - 18, 40, 26, '#ffd9d5', 'bold', MONO, 'right');
    text(c, '线上故障', 18, 136, 66, '#ff5a4f', 'bold');
    text(c, '支付服务超时 · 已持续 47 分钟', 20, 178, 22, '#ffd2cd');
    [
      ['CPU', '99%'],
      ['错误率', '38%'],
      ['值班', '没人'],
    ].forEach(([label, value], i) => {
      const x = 18 + i * 162;
      fill(c, '#5b0d10', x, 204, 150, 92);
      c.strokeStyle = '#ff5a4f';
      c.lineWidth = 2;
      c.strokeRect(x, 204, 150, 92);
      text(c, label, x + 12, 232, 18, '#ffb3ad');
      text(c, value, x + 12, 280, 38, '#ffffff', 'bold');
    });
  },

  // four graphs, one of them going the wrong way
  dashboard(c, random) {
    fill(c, '#0d1320', 0, 0, W, H);
    titleBar(c, '监控大盘 · 生产环境', '#16203a', '#9fb4e0');
    const panels: [string, boolean][] = [
      ['QPS', false],
      ['延迟 P99', true],
      ['内存', false],
      ['队列堆积', true],
    ];
    panels.forEach(([label, bad], i) => {
      const x = 12 + (i % 2) * 250;
      const y = 42 + Math.floor(i / 2) * 138;
      fill(c, '#121a2e', x, y, 238, 126);
      c.strokeStyle = bad ? '#7a2a2a' : '#22304f';
      c.lineWidth = 1.5;
      c.strokeRect(x, y, 238, 126);
      text(c, label, x + 10, y + 22, 15, '#9fb4e0');
      if (bad) {
        rounded(c, '#e5281f', x + 168, y + 8, 60, 20, 4);
        text(c, '告警中', x + 198, y + 23, 13, '#ffffff', 'bold', FONT, 'center');
      }
      c.strokeStyle = '#1b2742';
      c.lineWidth = 1;
      for (let row = 1; row < 4; row += 1) {
        c.beginPath();
        c.moveTo(x + 8, y + 30 + row * 22);
        c.lineTo(x + 230, y + 30 + row * 22);
        c.stroke();
      }
      c.strokeStyle = bad ? '#ff5a4f' : '#3ddc97';
      c.lineWidth = 2.5;
      c.beginPath();
      let level = bad ? 100 : 70 + random() * 20;
      for (let step = 0; step <= 44; step += 1) {
        level += (random() - 0.5) * 12 - (bad ? 1.6 + step * 0.04 : 0);
        const py = y + 34 + Math.max(4, Math.min(84, level));
        if (step === 0) c.moveTo(x + 8, py);
        else c.lineTo(x + 8 + step * 5, py);
      }
      c.stroke();
    });
  },

  // still writing it
  code(c) {
    fill(c, '#1b1d2a', 0, 0, W, H);
    fill(c, '#14151f', 0, 0, 96, H);
    ['src', ' ship.ts', ' pray.ts', ' rollback.ts', 'test', ' (空)', 'README'].forEach((name, i) => {
      text(c, name, 10, 28 + i * 22, 13, i === 1 ? '#e6e9f5' : '#6b7190', '', MONO);
    });
    fill(c, '#232638', 96, 0, W - 96, 28);
    fill(c, '#1b1d2a', 96, 0, 104, 28);
    text(c, 'ship.ts ●', 108, 19, 13, '#e6e9f5', '', MONO);
    const lines = [
      'async function ship(tonight) {',
      '  // TODO: 明天再说',
      '  let bugs = await count();',
      '  while (bugs > 0) {',
      '    fix(bugs--);  // 越改越多',
      '    coffee.drink();',
      '  }',
      '  if (clock.isMidnight()) {',
      '    return stay("谁留？");',
      '  }',
      '  deploy("friday");  // 祈祷',
      '}',
    ];
    const colors: [RegExp, string][] = [
      [/^\/\/.*/, '#6b7190'],
      [/^"[^"]*"/, '#c3e88d'],
      [/^(?:async|function|let|await|while|if|return)\b/, '#c792ea'],
      [/^\d+/, '#f78c6c'],
      [/^[A-Za-z_]\w*(?=\()/, '#82aaff'],
      [/^[A-Za-z_][\w.]*/, '#e6e9f5'],
      [/^\s+/, ''],
      [/^./, '#89ddff'],
    ];
    c.font = typed(15);
    c.textAlign = 'left';
    lines.forEach((line, row) => {
      const y = 52 + row * 22;
      text(c, String(row + 37), 126, y, 13, '#4a4f6a', '', MONO, 'right');
      c.font = typed(15);
      c.textAlign = 'left';
      let x = 138;
      let rest = line;
      while (rest) {
        for (const [pattern, color] of colors) {
          const match = pattern.exec(rest);
          if (!match) continue;
          if (color) {
            c.fillStyle = color;
            c.fillText(match[0], x, y);
          }
          x += c.measureText(match[0]).width;
          rest = rest.slice(match[0].length);
          break;
        }
      }
    });
    fill(c, '#e6e9f5', 300, 148, 2, 18);
    fill(c, '#2d6cdf', 0, H - 20, W, 20);
    text(c, 'main ↑12  ⚠ 97  ✖ 1', 10, H - 6, 12, '#ffffff', '', MONO);
  },

  // the twelfth retry
  buildFailed(c) {
    fill(c, '#0b0b0d', 0, 0, W, H);
    const dim = '#7d8590';
    text(c, '> build #4127 · release/tonight', 14, 28, 15, dim, '', MONO);
    text(c, '  compiling 318 modules ...', 14, 50, 15, dim, '', MONO);
    text(c, '  linking ... done', 14, 72, 15, dim, '', MONO);
    text(c, 'BUILD FAILED', 14, 136, 54, '#ff4b42', 'bold', MONO);
    text(c, "  error: 'weekend' is not defined", 14, 172, 15, '#ff9a94', '', MONO);
    text(c, '    at deploy.prod (release.ts:404)', 14, 194, 15, dim, '', MONO);
    text(c, '    at tonight (overtime.ts:23)', 14, 216, 15, dim, '', MONO);
    text(c, '  1 error, 97 warnings', 14, 244, 15, '#f4d03f', '', MONO);
    fill(c, '#e5281f', 0, H - 44, W, 44);
    text(c, '第 12 次重试中 ...', 14, H - 15, 20, '#ffffff', 'bold');
  },

  // expenses
  sheet(c, random) {
    fill(c, '#ffffff', 0, 0, W, H);
    fill(c, '#1f7a45', 0, 0, W, 30);
    text(c, '报销明细_最终版_改3.xlsx', 12, 21, 15, '#ffffff');
    fill(c, '#f1f3f4', 0, 30, W, 22);
    const columns = [34, 150, 90, 90, 148];
    const heads = ['', '事由', '金额', '状态', '备注'];
    let x = 0;
    columns.forEach((width, i) => {
      text(c, heads[i], x + 8, 46, 13, '#5f6368', 'bold');
      x += width;
    });
    const reasons = ['打车（凌晨）', '夜宵', '咖啡 ×12', '打车（凌晨）', '颈椎按摩', '泡面一箱', '打车（凌晨）', '护肝片', '夜宵', '充电宝'];
    reasons.forEach((reason, row) => {
      const y = 52 + row * 24;
      if (row === 4) fill(c, '#fff3b0', 34, y, 150, 24);
      text(c, String(row + 1), 17, y + 17, 12, '#9aa0a6', '', FONT, 'center');
      text(c, reason, 42, y + 17, 14, '#202124');
      text(c, (20 + random() * 180).toFixed(2), 266, y + 17, 14, '#202124', '', MONO, 'right');
      const rejected = row % 3 === 1;
      text(c, rejected ? '驳回' : '审批中', 282, y + 17, 14, rejected ? '#d93025' : '#b06000');
      if (rejected) text(c, '发票抬头不对', 372, y + 17, 13, '#5f6368');
    });
    c.strokeStyle = '#e0e0e0';
    c.lineWidth = 1;
    for (let row = 0; row <= 11; row += 1) {
      c.beginPath();
      c.moveTo(0, 52 + row * 24 + 0.5);
      c.lineTo(W, 52 + row * 24 + 0.5);
      c.stroke();
    }
    x = 0;
    for (const width of columns) {
      x += width;
      c.beginPath();
      c.moveTo(x + 0.5, 30);
      c.lineTo(x + 0.5, H);
      c.stroke();
    }
    fill(c, '#fce8e6', 0, H - 26, W, 26);
    text(c, '合计  -3,280.00', 12, H - 8, 15, '#d93025', 'bold');
  },

  // shopping on company time
  shop(c, random) {
    fill(c, '#fff5ee', 0, 0, W, H);
    fill(c, '#ff5a1f', 0, 0, W, 52);
    text(c, '年终大促', 14, 36, 28, '#ffffff', 'bold');
    text(c, '满 300 减 40', 142, 35, 18, '#fff1c9', 'bold');
    rounded(c, '#ffffff', 300, 12, 140, 28, 14);
    text(c, '人体工学椅', 314, 32, 14, '#9a9a9a');
    rounded(c, '#ffe14d', 452, 12, 48, 28, 14);
    text(c, '搜', 476, 32, 15, '#7a3b00', 'bold', FONT, 'center');
    const names = ['护腰靠垫', '折叠床 午休', '生发液', '颈椎按摩仪', '速溶咖啡 100条', '防蓝光眼镜'];
    names.forEach((name, i) => {
      const x = 12 + (i % 3) * 166;
      const y = 62 + Math.floor(i / 3) * 128;
      rounded(c, '#ffffff', x, y, 156, 120, 8);
      c.fillStyle = `hsl(${Math.floor(random() * 360)}, 55%, 72%)`;
      c.fillRect(x + 8, y + 8, 140, 62);
      c.fillStyle = 'rgba(255,255,255,0.55)';
      c.beginPath();
      c.arc(x + 78, y + 39, 20, 0, Math.PI * 2);
      c.fill();
      text(c, name, x + 8, y + 90, 14, '#333333');
      text(c, `¥${Math.floor(29 + random() * 400)}`, x + 8, y + 112, 17, '#ff3b1f', 'bold');
      text(c, `${Math.floor(1 + random() * 9)}万+人付款`, x + 148, y + 111, 11, '#9a9a9a', '', FONT, 'right');
    });
  },

  // cat videos, with comments flying past
  video(c) {
    fill(c, '#0f0f10', 0, 0, W, H);
    const scene = c.createLinearGradient(0, 0, 0, 262);
    scene.addColorStop(0, '#f6c98a');
    scene.addColorStop(1, '#c97b4a');
    c.fillStyle = scene;
    c.fillRect(0, 0, W, 262);
    fill(c, '#7a4a35', 0, 196, W, 66);
    // the cat
    c.fillStyle = '#2b2622';
    c.beginPath();
    c.ellipse(262, 180, 96, 52, 0, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.arc(182, 140, 40, 0, Math.PI * 2);
    c.fill();
    for (const [x0, x1, x2] of [
      [150, 158, 178],
      [214, 206, 186],
    ]) {
      c.beginPath();
      c.moveTo(x0, 86);
      c.lineTo(x1, 124);
      c.lineTo(x2, 110);
      c.fill();
    }
    c.strokeStyle = '#2b2622';
    c.lineWidth = 14;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(352, 190);
    c.quadraticCurveTo(410, 170, 396, 116);
    c.stroke();
    c.fillStyle = '#d7f26a';
    for (const x of [168, 196]) {
      c.beginPath();
      c.ellipse(x, 138, 6, 8, 0, 0, Math.PI * 2);
      c.fill();
    }
    // comments
    const comments: [string, number, number, string][] = [
      ['哈哈哈哈哈哈', 290, 34, '#ffffff'],
      ['上班摸鱼打卡', 40, 62, '#ffe14d'],
      ['前方高能', 380, 84, '#ff7aa8'],
      ['老板在我身后', 250, 232, '#ffffff'],
      ['第 47 遍', 30, 244, '#9fe8ff'],
    ];
    for (const [words, x, y, color] of comments) {
      c.font = lettering(20, 'bold');
      c.lineWidth = 3;
      c.strokeStyle = 'rgba(0,0,0,0.7)';
      c.strokeText(words, x, y + 20 * SIT.alphabetic);
      text(c, words, x, y, 20, color, 'bold');
    }
    fill(c, '#3a3a3d', 12, 276, W - 24, 4);
    fill(c, '#fb7299', 12, 276, 196, 4);
    c.fillStyle = '#fb7299';
    c.beginPath();
    c.arc(208, 278, 7, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.moveTo(16, 292);
    c.lineTo(16, 312);
    c.lineTo(32, 302);
    c.fill();
    text(c, '12:07 / 47:30', 46, 308, 14, '#d0d0d0', '', MONO);
    text(c, '猫咪合集 第 47 集', W - 14, 308, 14, '#d0d0d0', '', FONT, 'right');
  },

  // the portfolio, on the way down (green is down here)
  stocks(c, random) {
    fill(c, '#0e1218', 0, 0, W, H);
    text(c, '大盘指数', 14, 30, 20, '#c9d1d9', 'bold');
    text(c, '2,931.07', 14, 78, 44, '#1fbf75', 'bold', MONO);
    text(c, '▼ -4.21%', 250, 76, 26, '#1fbf75', 'bold', MONO);
    text(c, '我的持仓  -38.6%', W - 14, 30, 16, '#1fbf75', '', FONT, 'right');
    c.strokeStyle = '#1b222c';
    c.lineWidth = 1;
    for (let row = 0; row < 5; row += 1) {
      c.beginPath();
      c.moveTo(12, 104 + row * 46);
      c.lineTo(W - 12, 104 + row * 46);
      c.stroke();
    }
    let level = 118;
    for (let i = 0; i < 38; i += 1) {
      const up = random() < 0.28;
      const move = (up ? -1 : 1) * (4 + random() * 12);
      const open = level;
      level = Math.max(108, Math.min(292, level + move + 1.2));
      const color = up ? '#ef4444' : '#1fbf75';
      const x = 18 + i * 12.6;
      fill(c, color, x + 3.5, Math.min(open, level) - 5, 1.5, Math.abs(level - open) + 10);
      fill(c, color, x, Math.min(open, level), 8.5, Math.max(2, Math.abs(level - open)));
    }
  },

  // the boss, at eleven at night
  chat(c) {
    fill(c, '#ededed', 0, 0, W, H);
    fill(c, '#f7f7f7', 0, 0, W, 40);
    fill(c, '#d9d9d9', 0, 40, W, 1);
    text(c, '老板', W / 2, 28, 19, '#111111', 'bold', FONT, 'center');
    text(c, '23:49', W / 2, 62, 12, '#9a9a9a', '', FONT, 'center');
    const bubble = (words: string, y: number, mine: boolean): void => {
      c.font = lettering(18);
      const width = c.measureText(words).width + 26;
      const x = mine ? W - 62 - width : 62;
      rounded(c, mine ? '#95ec69' : '#ffffff', x, y, width, 38, 7);
      text(c, words, x + 13, y + 26, 18, '#111111');
      rounded(c, mine ? '#7aa7e0' : '#c98a5a', mine ? W - 52 : 12, y, 40, 38, 6);
    };
    bubble('在吗？', 72, false);
    bubble('方案今晚能出吗', 118, false);
    bubble('辛苦一下，明早要用', 164, false);
    bubble('收到，马上', 216, true);
    fill(c, '#f7f7f7', 0, H - 44, W, 44);
    fill(c, '#d9d9d9', 0, H - 44, W, 1);
    rounded(c, '#ffffff', 12, H - 36, W - 110, 28, 5);
    text(c, '我想回家', 22, H - 16, 16, '#111111');
    fill(c, '#111111', 95, H - 32, 1.5, 20);
    rounded(c, '#07c160', W - 86, H - 36, 74, 28, 5);
    text(c, '发送', W - 49, H - 16, 15, '#ffffff', '', FONT, 'center');
  },

  // minesweeper
  game(c, random) {
    fill(c, '#c0c0c0', 0, 0, W, H);
    fill(c, '#000000', 14, 10, 74, 34);
    text(c, '047', 51, 38, 30, '#ff2a1f', 'bold', MONO, 'center');
    fill(c, '#000000', W - 88, 10, 74, 34);
    text(c, '352', W - 51, 38, 30, '#ff2a1f', 'bold', MONO, 'center');
    c.fillStyle = '#ffe14d';
    c.beginPath();
    c.arc(W / 2, 27, 16, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#222222';
    c.lineWidth = 2;
    c.stroke();
    fill(c, '#222222', W / 2 - 7, 21, 3, 4);
    fill(c, '#222222', W / 2 + 4, 21, 3, 4);
    c.beginPath();
    c.arc(W / 2, 28, 8, 0.2, Math.PI - 0.2);
    c.stroke();
    const size = 28;
    const columns = 17;
    const rows = 9;
    const left = (W - columns * size) / 2;
    const top = 56;
    const digits = ['', '#0000ff', '#008200', '#ff0000', '#000084', '#840000'];
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const x = left + column * size;
        const y = top + row * size;
        const open = random() < 0.56 && !(row < 3 && column > 11);
        if (open) {
          fill(c, '#bdbdbd', x, y, size, size);
          c.strokeStyle = '#8a8a8a';
          c.lineWidth = 1;
          c.strokeRect(x + 0.5, y + 0.5, size, size);
          const count = Math.floor(random() * 6);
          if (count) text(c, String(count), x + size / 2, y + 22, 20, digits[count], 'bold', MONO, 'center');
        } else {
          fill(c, '#ffffff', x, y, size, size);
          fill(c, '#7b7b7b', x + 3, y + 3, size - 3, size - 3);
          fill(c, '#c0c0c0', x + 3, y + 3, size - 6, size - 6);
          if (random() < 0.16) {
            fill(c, '#222222', x + 13, y + 7, 2, 15);
            c.fillStyle = '#ff2a1f';
            c.beginPath();
            c.moveTo(x + 14, y + 6);
            c.lineTo(x + 14, y + 16);
            c.lineTo(x + 5, y + 11);
            c.fill();
          }
        }
      }
    }
    // the one that went off
    const mx = left + 8 * size;
    const my = top + 4 * size;
    fill(c, '#ff2a1f', mx, my, size, size);
    c.fillStyle = '#111111';
    c.beginPath();
    c.arc(mx + size / 2, my + size / 2, 8, 0, Math.PI * 2);
    c.fill();
  },

  // looking for somewhere that lets you go home
  jobs(c) {
    fill(c, '#f4f6fa', 0, 0, W, H);
    fill(c, '#2d6cdf', 0, 0, W, 48);
    text(c, '找个不加班的', 14, 33, 22, '#ffffff', 'bold');
    rounded(c, '#ffffff', 190, 10, 240, 28, 14);
    text(c, '双休 准点下班 离家近', 204, 30, 14, '#8a94a6');
    text(c, '简历', W - 14, 31, 15, '#ffffff', '', FONT, 'right');
    const listings: [string, string, string[]][] = [
      ['后端工程师', '25-40K', ['双休', '不加班', '18:00 下班']],
      ['产品经理', '20-35K', ['弹性', '不用对齐', '有窗']],
      ['财务专员', '12-18K', ['双休', '报销秒批']],
    ];
    listings.forEach(([title, pay, tags], i) => {
      const y = 58 + i * 86;
      rounded(c, '#ffffff', 12, y, W - 24, 78, 8);
      text(c, title, 26, y + 30, 20, '#1f2329', 'bold');
      text(c, pay, 26 + 20 * title.length + 16, y + 30, 20, '#ff6a1f', 'bold');
      let x = 26;
      for (const tag of tags) {
        c.font = lettering(13);
        const width = c.measureText(tag).width + 16;
        rounded(c, '#eef2f8', x, y + 44, width, 22, 4);
        text(c, tag, x + 8, y + 60, 13, '#5c6b84');
        x += width + 8;
      }
      c.strokeStyle = '#2d6cdf';
      c.lineWidth = 1.5;
      c.beginPath();
      c.roundRect(W - 122, y + 24, 92, 32, 16);
      c.stroke();
      text(c, i === 0 ? '已投递' : '立即投递', W - 76, y + 45, 14, '#2d6cdf', 'bold', FONT, 'center');
    });
  },

  // the review deck, page 37 of 86
  slides(c) {
    fill(c, '#3b3f46', 0, 0, W, H);
    fill(c, '#2c2f35', 0, 0, W, 26);
    text(c, 'Q4 复盘_v17_final_真的final.pptx', 12, 18, 13, '#c9cdd4');
    for (let i = 0; i < 4; i += 1) {
      const y = 36 + i * 68;
      fill(c, '#ffffff', 12, y, 88, 56);
      if (i === 1) {
        c.strokeStyle = '#ff8a1f';
        c.lineWidth = 3;
        c.strokeRect(10.5, y - 1.5, 91, 59);
      }
      fill(c, '#c9cdd4', 20, y + 8, 44, 5);
      fill(c, '#e3e5e8', 20, y + 20, 70, 4);
      fill(c, '#e3e5e8', 20, y + 30, 58, 4);
    }
    const x = 116;
    const y = 40;
    const width = 384;
    const height = 240;
    fill(c, '#ffffff', x, y, width, height);
    fill(c, '#c8102e', x, y, 8, height);
    text(c, 'Q4 复盘', x + 28, y + 52, 36, '#1f2329', 'bold');
    ['目标：对齐了', '过程：拉通了', '结果：没上线'].forEach((line, i) => {
      fill(c, '#c8102e', x + 30, y + 80 + i * 30, 7, 7);
      text(c, line, x + 46, y + 90 + i * 30, 18, i === 2 ? '#c8102e' : '#3c4350', i === 2 ? 'bold' : '');
    });
    [70, 52, 38, 20].forEach((bar, i) => {
      fill(c, i === 3 ? '#c8102e' : '#9aa4b5', x + 232 + i * 34, y + 200 - bar * 1.6, 24, bar * 1.6);
    });
    fill(c, '#3c4350', x + 224, y + 200, 148, 2);
    c.strokeStyle = '#c8102e';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(x + 240, y + 70);
    c.lineTo(x + 352, y + 150);
    c.lineTo(x + 338, y + 150);
    c.moveTo(x + 352, y + 150);
    c.lineTo(x + 352, y + 136);
    c.stroke();
    text(c, '第 37 / 86 页', x + width - 12, y + height - 10, 12, '#9aa4b5', '', FONT, 'right');
    text(c, '点击此处添加备注', x, H - 12, 13, '#8c929c');
  },
};

/** A deploy log, taller than the screen, that scrolls for ever. */
function drawStream(c: Ctx, random: Random, height: number): void {
  fill(c, '#030a06', 0, 0, W, height);
  const lines: [string, string, string][] = [
    ['INFO ', '#58d68d', 'deploy step %d/9 ok'],
    ['INFO ', '#58d68d', 'healthcheck payment-gateway ok'],
    ['INFO ', '#58d68d', 'migrating table orders_%d'],
    ['WARN ', '#f4d03f', 'retry %d/5 payment-gateway'],
    ['WARN ', '#f4d03f', 'disk 9%d% on node-%d'],
    ['ERROR', '#ff5a4f', 'timeout after 30000ms'],
    ['INFO ', '#58d68d', 'rollback to build #41%d'],
    ['ERROR', '#ff5a4f', 'connection reset by peer'],
    ['INFO ', '#58d68d', 'waiting for on-call ... nobody'],
    ['INFO ', '#58d68d', 'cache warm %d%d%'],
  ];
  const rowHeight = 20;
  for (let row = 0; row < height / rowHeight; row += 1) {
    const [level, color, template] = lines[Math.floor(random() * lines.length)];
    const y = row * rowHeight + 15;
    const second = String(Math.floor(random() * 60)).padStart(2, '0');
    text(c, `23:5${Math.floor(random() * 10)}:${second}`, 10, y, 14, '#2f6b4a', '', MONO);
    text(c, level, 86, y, 14, color, 'bold', MONO);
    text(c, template.replace(/%d/g, () => String(Math.floor(random() * 10))), 140, y, 14, level === 'ERROR' ? '#ff9a94' : '#9fe0b8', '', MONO);
  }
}

// ---------------------------------------------------------------- skyline

interface Tower {
  x: number;
  width: number;
  height: number;
  seed: number;
  layer: number;
  /** Width of a narrower block stacked on the roof, as a share of the tower's width; 0 for a flat roof. */
  step: number;
  /** Colour of a light strip along the roof line. */
  strip?: string;
  sign?: [string, string];
}

/**
 * Other towers of the business district, seen from a high floor at midnight:
 * every floor of every one of them still lit.
 */
function drawSkyline(c: Ctx, pixelWidth: number, pixelHeight: number): void {
  const random = seeded(2352);
  // drawn on a sheet SKYLINE_DETAIL times as large and scaled down, so windows are small and the towers read as far away
  const width = pixelWidth * SKYLINE_DETAIL;
  const height = pixelHeight * SKYLINE_DETAIL;
  c.save();
  c.scale(1 / SKYLINE_DETAIL, 1 / SKYLINE_DETAIL);
  const sky = c.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, '#050817');
  sky.addColorStop(0.5, '#0e1836');
  sky.addColorStop(1, '#3a3158');
  c.fillStyle = sky;
  c.fillRect(0, 0, width, height);
  // low cloud, lit from below by the city
  for (let i = 0; i < 9; i += 1) {
    const x = random() * width;
    const y = height * (0.08 + random() * 0.3);
    const cloud = c.createRadialGradient(x, y, 0, x, y, 150 + random() * 170);
    cloud.addColorStop(0, 'rgba(96, 88, 150, 0.2)');
    cloud.addColorStop(1, 'rgba(96, 88, 150, 0)');
    c.fillStyle = cloud;
    c.save();
    c.translate(0, y * 0.62);
    c.scale(1, 0.38);
    c.fillRect(x - 330, y - 330, 660, 660);
    c.restore();
  }

  const strips = ['#6fe3ff', '#ff7ad1', '#ffd84a', '#8dffb0'];
  const towers: Tower[] = [];
  const scatter = (layer: number, count: number, minWidth: number, maxWidth: number, minHeight: number, maxHeight: number): void => {
    for (let i = 0; i < count; i += 1) {
      towers.push({
        x: ((i + random() * 0.7) / count) * width,
        width: minWidth + random() * (maxWidth - minWidth),
        height: (minHeight + random() * (maxHeight - minHeight)) * height,
        seed: Math.floor(random() * 1e9),
        layer,
        step: random() < 0.4 ? 0.45 + random() * 0.25 : 0,
        strip: layer === 1 && random() < 0.5 ? strips[Math.floor(random() * strips.length)] : undefined,
      });
    }
  };
  scatter(0, 40 * SKYLINE_DETAIL, 30, 62, 0.2, 0.5);
  scatter(1, 13 * SKYLINE_DETAIL, 72, 124, 0.36, 0.72);
  // the near ones: few, with sky between them, three of them carrying a roof sign
  const signs: [string, string][] = [
    ['不夜大厦', '#6fe3ff'],
    ['恒夜中心', '#ff7ad1'],
    ['加班银行', '#ffd84a'],
  ];
  const near: [number, number, number][] = [
    [0.03, 176, 0.74],
    [0.15, 200, 0.92],
    [0.29, 214, 1.1],
    [0.43, 168, 0.6],
    [0.55, 190, 0.8],
    [0.68, 220, 0.97],
    [0.8, 204, 0.68],
    [0.92, 150, 0.88],
  ];
  // which of the near towers carry the three roof signs
  const signed = new Map([[0, 0], [4, 1], [6, 2]]);
  near.forEach(([at, w, tall], i) => {
    towers.push({
      x: at * width + (random() - 0.5) * 40,
      width: w,
      height: tall * height,
      seed: Math.floor(random() * 1e9),
      layer: 2,
      step: 0,
      strip: signed.has(i) ? signs[signed.get(i)!][1] : tall < 1 && random() < 0.5 ? strips[Math.floor(random() * strips.length)] : undefined,
      sign: signed.has(i) ? signs[signed.get(i)!] : undefined,
    });
  });

  const body = ['#18213f', '#111a31', '#0a101f'];
  // window grid per layer: cell width, floor height, lit width, lit height, strength
  const grid: [number, number, number, number, number][] = [
    [4, 5, 2, 3, 0.5],
    [7, 9, 5, 6, 0.88],
    [10, 12, 8, 8, 1],
  ];
  const paint = (tower: Tower, shift: number): void => {
    const pick = seeded(tower.seed);
    const coolShare = pick() < 0.45 ? 0.75 : 0.18;
    const [cell, floor, litWidth, litHeight, strength] = grid[tower.layer];
    const x0 = Math.round(tower.x + shift);
    const top0 = Math.round(height - tower.height);
    const w0 = Math.round(tower.width);
    const blocks: [number, number, number, number][] = [[x0, top0, w0, tower.height + 2]];
    if (tower.step) {
      const stepWidth = Math.round((w0 * tower.step) / cell) * cell + 6;
      const stepHeight = Math.round((tower.height * 0.08 + 14) / floor) * floor;
      blocks.push([x0 + Math.round((w0 - stepWidth) / 2), top0 - stepHeight, stepWidth, stepHeight]);
    }
    for (const [x, top, w, h] of blocks) {
      c.fillStyle = body[tower.layer];
      c.fillRect(x, top, w, h);
      if (tower.layer === 2) {
        // the side that catches the glow of the street
        c.fillStyle = 'rgba(130, 150, 215, 0.13)';
        c.fillRect(x, top, 3, h);
      }
      const columns = Math.floor((w - 6) / cell);
      const left = x + Math.round((w - columns * cell + (cell - litWidth)) / 2);
      for (let y = top + 5; y < top + h - litHeight + 2 && y < height; y += floor) {
        for (let column = 0; column < columns; ) {
          // a stretch of rooms under the same lamps
          const span = 1 + Math.floor(pick() * (tower.layer === 0 ? 3 : 6));
          const cool = pick() < coolShare;
          const level = strength * (0.62 + pick() * 0.38);
          c.fillStyle = cool ? `rgba(192, 226, 255, ${level})` : `rgba(255, 216, 142, ${level})`;
          for (let n = 0; n < span && column < columns; n += 1, column += 1) {
            // a blind pulled down here and there, never a dark floor
            if (pick() < 0.05) continue;
            c.fillRect(left + column * cell, y, litWidth, litHeight);
          }
        }
      }
    }
    const [roofX, roofTop, roofWidth] = blocks[blocks.length - 1];
    if (tower.strip) {
      c.save();
      c.shadowColor = tower.strip;
      c.shadowBlur = 8;
      c.fillStyle = tower.strip;
      c.fillRect(roofX, roofTop - 1, roofWidth, tower.layer === 2 ? 3 : 2);
      c.restore();
    }
    if (tower.sign) {
      const [name, color] = tower.sign;
      const size = Math.min(46, roofWidth / 4.25);
      // the frame the letters stand on
      c.fillStyle = '#05070d';
      c.fillRect(roofX + roofWidth * 0.5 - size * 2.1, roofTop - 8, 3, 8);
      c.fillRect(roofX + roofWidth * 0.5 + size * 2.1 - 3, roofTop - 8, 3, 8);
      c.save();
      c.shadowColor = color;
      c.shadowBlur = 16;
      text(c, name, roofX + roofWidth / 2, roofTop - 12, size, color, 'bold', FONT, 'center');
      c.shadowBlur = 4;
      text(c, name, roofX + roofWidth / 2, roofTop - 12, size, '#ffffff', 'bold', FONT, 'center');
      c.restore();
    } else if (roofTop > 24) {
      // a mast and its warning light
      const mast = tower.layer === 0 ? 8 : 18;
      c.fillStyle = body[tower.layer];
      c.fillRect(roofX + roofWidth * 0.5 - 1, roofTop - mast, 2, mast);
      c.save();
      c.shadowColor = '#ff3b30';
      c.shadowBlur = tower.layer === 0 ? 3 : 7;
      c.fillStyle = '#ff4d42';
      c.beginPath();
      c.arc(roofX + roofWidth * 0.5, roofTop - mast - 1, tower.layer === 0 ? 1.5 : 2.6, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
  };
  const haze = (strength: number): void => {
    const veil = c.createLinearGradient(0, height * 0.25, 0, height);
    veil.addColorStop(0, 'rgba(46, 48, 92, 0)');
    veil.addColorStop(1, `rgba(74, 62, 110, ${strength})`);
    c.fillStyle = veil;
    c.fillRect(0, 0, width, height);
  };
  for (const layer of [0, 1, 2]) {
    for (const tower of towers) {
      if (tower.layer !== layer) continue;
      paint(tower, 0);
      // the picture repeats sideways: whatever crosses the right edge comes back in on the left
      if (tower.x + tower.width > width) paint(tower, -width);
    }
    // air between this row of towers and the next
    if (layer < 2) haze(layer === 0 ? 0.55 : 0.3);
  }
  // the glow of the streets far below
  const street = c.createLinearGradient(0, height * 0.82, 0, height);
  street.addColorStop(0, 'rgba(255, 176, 96, 0)');
  street.addColorStop(1, 'rgba(255, 176, 96, 0.2)');
  c.fillStyle = street;
  c.fillRect(0, 0, width, height);
  c.restore();

  // light spilling into the night air: the picture, blurred, added back on top of itself
  const small = document.createElement('canvas');
  small.width = Math.round(pixelWidth / 10);
  small.height = Math.round(pixelHeight / 10);
  const blur = small.getContext('2d', KEPT)!;
  blur.imageSmoothingEnabled = true;
  blur.drawImage(c.canvas, 0, 0, small.width, small.height);
  c.save();
  c.imageSmoothingEnabled = true;
  c.globalCompositeOperation = 'lighter';
  c.globalAlpha = 0.42;
  c.drawImage(small, 0, 0, pixelWidth, pixelHeight);
  c.restore();
}

// ---------------------------------------------------------------- signs

/** A red cloth banner with yellow characters, the kind strung along office walls. */
/** A slogan as wall lettering: clean characters, a rule in the accent colour, a small English line. Nothing behind it. */
function drawLettering(c: Ctx, width: number, height: number, words: string, english: string): void {
  // white at next to no opacity, so the edges of the characters do not darken where the picture is shrunk
  fill(c, 'rgba(255,255,255,0.004)', 0, 0, width, height);
  const characters = [...words];
  const pitch = (width * 0.96) / characters.length;
  const size = Math.min(height * 0.6, pitch * 0.86);
  const base = height * 0.6;
  // lit from a strip over it: brighter at the top of each character
  const shade = c.createLinearGradient(0, base - size, 0, base + size * 0.1);
  shade.addColorStop(0, '#ffffff');
  shade.addColorStop(1, '#b9c0c9');
  c.font = lettering(size, 'bold');
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  characters.forEach((character, i) => {
    if (character === ' ') return;
    c.fillStyle = shade;
    c.fillText(character, width * 0.02 + pitch * (i + 0.5), base + size * SIT.alphabetic);
  });
  const left = width * 0.02 + pitch * 0.5 - size * 0.46;
  fill(c, ACCENT, left, height * 0.75, size * 0.5, Math.max(2, height * 0.016));
  c.font = typed(height * 0.105, '600');
  c.textAlign = 'left';
  c.fillStyle = 'rgba(206, 214, 224, 0.62)';
  if ('letterSpacing' in c) (c as Ctx & { letterSpacing: string }).letterSpacing = `${height * 0.03}px`;
  c.fillText(english, left, height * 0.93);
  if ('letterSpacing' in c) (c as Ctx & { letterSpacing: string }).letterSpacing = '0px';
}

/** A slogan as a neon sign: the characters as thin cold tubes, lit, their glow round them. Nothing behind it. */
function drawNeon(c: Ctx, width: number, height: number, words: string, english: string): void {
  fill(c, 'rgba(143,208,255,0.004)', 0, 0, width, height);
  const characters = [...words];
  const pitch = (width * 0.96) / characters.length;
  const size = Math.min(height * 0.58, pitch * 0.84);
  const base = height * 0.6;
  c.lineJoin = 'round';
  const tubes = (blur: number, thick: number, color: string): void => {
    c.shadowColor = ACCENT;
    c.shadowBlur = blur;
    c.strokeStyle = color;
    characters.forEach((character, i) => {
      if (!NEON[character]) return;
      const scale = (size * 1.03) / 1000;
      c.save();
      c.translate(width * 0.02 + pitch * (i + 0.5), base + size * SIT.alphabetic);
      c.scale(scale, scale);
      c.lineWidth = thick / scale;
      c.stroke(new Path2D(NEON[character]));
      c.restore();
    });
  };
  tubes(size * 0.34, size * 0.075, 'rgba(143, 208, 255, 0.5)');
  tubes(size * 0.1, size * 0.034, '#f2fbff');
  c.shadowBlur = 0;
  c.shadowColor = 'transparent';
  const left = width * 0.02 + pitch * 0.5 - size * 0.46;
  c.font = typed(height * 0.105, '600');
  c.textAlign = 'left';
  c.fillStyle = 'rgba(143, 208, 255, 0.55)';
  if ('letterSpacing' in c) (c as Ctx & { letterSpacing: string }).letterSpacing = `${height * 0.03}px`;
  c.fillText(english, left, height * 0.93);
  if ('letterSpacing' in c) (c as Ctx & { letterSpacing: string }).letterSpacing = '0px';
}

/** A slogan on an LED ticker: lit dots on a dark panel, the Chinese and then the English, made to run round. */
function drawTicker(c: Ctx, width: number, height: number, words: string, english: string): void {
  const dot = 4;
  const columns = width / dot;
  const rows = height / dot;
  const small = document.createElement('canvas');
  small.width = columns;
  small.height = rows;
  const s = small.getContext('2d', KEPT)!;
  s.fillStyle = '#ffffff';
  s.textBaseline = 'middle';
  s.font = lettering(rows * 0.78, 'bold');
  let x = rows;
  s.fillText(words, x, rows * (0.52 + 0.78 * SIT.middle));
  x += s.measureText(words).width + rows * 2;
  s.font = typed(rows * 0.6, 'bold');
  s.fillText(english, x, rows * 0.54);
  const lit = s.getImageData(0, 0, columns, rows).data;
  fill(c, '#06080b', 0, 0, width, height);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      c.fillStyle = lit[(row * columns + column) * 4 + 3] > 110 ? '#c4e8ff' : '#10161d';
      c.fillRect(column * dot + 0.5, row * dot + 0.5, dot - 1, dot - 1);
    }
  }
}

interface PosterDesign {
  paper: string;
  ink: string;
  soft: string;
  title: string;
  line: string;
  english: string;
  number: string;
}

/** A framed company-values poster: one big word, one small line, a great deal of empty paper. */
function drawPoster(c: Ctx, width: number, height: number, design: PosterDesign): void {
  fill(c, '#08090b', 0, 0, width, height);
  fill(c, design.paper, 9, 9, width - 18, height - 18);
  const margin = 44;
  fill(c, ACCENT, margin, 50, 13, 13);
  text(c, `VALUES ${design.number}`, margin + 24, 62, 14, design.soft, '600', MONO);
  const characters = [...design.title];
  if (characters.length <= 2) {
    characters.forEach((character, i) => text(c, character, margin - 7, 230 + i * 146, 152, design.ink, 'bold'));
  } else {
    characters.forEach((character, i) => text(c, character, margin - 6 + (i % 2) * 142, 222 + Math.floor(i / 2) * 142, 134, design.ink, 'bold'));
  }
  fill(c, design.ink, margin, height - 104, 34, 3);
  text(c, design.line, margin, height - 70, 21, design.ink);
  text(c, design.english, margin, height - 44, 13, design.soft, '600', MONO);
}

/** The glass board: dark back-painted glass, what the marker left on it, a few pale notes. */
function drawWhiteboard(c: Ctx, width: number, height: number): void {
  fill(c, '#0b0e13', 0, 0, width, height);
  // the room in the glass: a cold sheen across it
  const sheen = c.createLinearGradient(0, 0, width, height);
  sheen.addColorStop(0, 'rgba(120, 150, 190, 0.16)');
  sheen.addColorStop(0.45, 'rgba(120, 150, 190, 0.03)');
  sheen.addColorStop(1, 'rgba(120, 150, 190, 0.1)');
  c.fillStyle = sheen;
  c.fillRect(0, 0, width, height);
  // what is left of earlier meetings: wiped, not gone
  c.strokeStyle = 'rgba(190, 210, 235, 0.06)';
  c.lineWidth = 26;
  c.lineCap = 'round';
  for (const [x0, y0, x1, y1] of [
    [80, 420, 420, 380],
    [560, 110, 900, 150],
    [620, 430, 940, 400],
  ]) {
    c.beginPath();
    c.moveTo(x0, y0);
    c.lineTo(x1, y1);
    c.stroke();
  }
  const ink = '#d2dbe4';
  const faint = '#8494a6';
  text(c, 'Q4 冲刺', 40, 86, 64, ink, 'bold', HAND);
  c.strokeStyle = ACCENT;
  c.lineWidth = 5;
  c.beginPath();
  c.moveTo(40, 102);
  c.lineTo(292, 96);
  c.stroke();
  [
    ['需求评审', '周一 ✓', faint],
    ['开发', '周二 — 周日', ink],
    ['上线', '周五 ???', ACCENT],
    ['周报', '今晚', ink],
  ].forEach(([what, day, color], i) => {
    text(c, what, 48, 168 + i * 58, 40, color, '', HAND);
    // (nobody's columns are quite straight)
    text(c, day, 236 + [3, -2, 1, -4][i], 168 + i * 58, 40, color, '', HAND);
  });
  // the tally of who stayed
  text(c, '今晚谁加班？', 560, 86, 52, ACCENT, 'bold', HAND);
  ['老周', '薇薇安', '阿杰', '王姐'].forEach((name, i) => {
    const y = 150 + i * 52;
    text(c, name, 566, y, 36, ink, '', HAND);
    c.strokeStyle = ink;
    c.lineWidth = 4;
    const count = [3, 1, 7, 2][i];
    for (let n = 0; n < count; n += 1) {
      const x = 720 + n * 16 + Math.floor(n / 5) * 14;
      c.beginPath();
      if (n % 5 === 4) {
        c.moveTo(x - 70, y - 4);
        c.lineTo(x - 2, y - 30);
      } else {
        c.moveTo(x, y - 32);
        c.lineTo(x + 2, y - 2);
      }
      c.stroke();
    }
  });
  // the burn-down that does not burn down
  c.strokeStyle = faint;
  c.lineWidth = 5;
  c.beginPath();
  c.moveTo(560, 470);
  c.lineTo(560, 372);
  c.moveTo(560, 470);
  c.lineTo(820, 470);
  c.stroke();
  c.strokeStyle = ACCENT;
  c.beginPath();
  c.moveTo(566, 392);
  c.lineTo(640, 398);
  c.lineTo(700, 386);
  c.lineTo(760, 380);
  c.lineTo(812, 372);
  c.stroke();
  text(c, '剩余需求 ↑', 834, 392, 30, ink, '', HAND);
  // notes stuck on, their colours gone grey in this light
  const notes: [string, string][] = [
    ['#b7c2cd', '别擦！'],
    ['#8fa3b5', '明早要'],
    ['#cfcab2', '对齐'],
    ['#9fb1c2', '再议'],
  ];
  notes.forEach(([color, words], i) => {
    c.save();
    c.translate(60 + i * 118, 416);
    c.rotate((i % 2 ? 1 : -1) * 0.05);
    fill(c, color, 0, 0, 96, 84);
    fill(c, 'rgba(0,0,0,0.12)', 0, 74, 96, 10);
    text(c, words, 48, 52, 28, '#1a1f26', '', HAND, 'center');
    c.restore();
  });
}

/** The league table nobody wants to lead, for the display on the wall: cold, and red for whoever is on top. */
function drawLeague(c: Ctx, width: number, height: number): void {
  const back = c.createLinearGradient(0, 0, 0, height);
  back.addColorStop(0, '#070a10');
  back.addColorStop(1, '#0a111c');
  c.fillStyle = back;
  c.fillRect(0, 0, width, height);
  fill(c, '#0e1622', 0, 0, width, 82);
  fill(c, ACCENT, 0, 80, width, 2);
  text(c, '本月加班时长榜', 28, 58, 46, '#e6edf4', 'bold');
  c.strokeStyle = '#51657a';
  c.lineWidth = 2;
  c.beginPath();
  c.roundRect(width - 150, 24, 122, 36, 18);
  c.stroke();
  c.fillStyle = ACCENT;
  c.beginPath();
  c.arc(width - 126, 42, 7, 0, Math.PI * 2);
  c.fill();
  text(c, '实时', width - 108, 52, 26, '#b9c8d6', 'bold');
  const rows: [string, string, number, string][] = [
    ['阿杰', '研发', 186, '本月之星'],
    ['老周', '销售', 172, ''],
    ['王姐', '财务', 160, ''],
    ['薇薇安', '人事', 151, ''],
    ['小唐', '实习', 143, '进步最快'],
    ['可可', '设计', 132, ''],
    ['托尼', '外聘', 98, '按小时计费'],
    ['强哥', '物业', 77, '路过'],
  ];
  const rowHeight = 50;
  rows.forEach(([name, team, hours, note], i) => {
    const y = 96 + i * rowHeight;
    const first = i === 0;
    if (first) fill(c, 'rgba(255, 59, 48, 0.13)', 0, y, width, rowHeight);
    else if (i % 2 === 0) fill(c, 'rgba(160, 190, 220, 0.04)', 0, y, width, rowHeight);
    if (i < 3) {
      c.fillStyle = first ? '#ff3b30' : '#33414f';
      c.beginPath();
      c.arc(52, y + rowHeight / 2, 17, 0, Math.PI * 2);
      c.fill();
    }
    text(c, String(i + 1), 52, y + 35, 26, first ? '#ffffff' : i < 3 ? '#d7e0e8' : '#6f8296', 'bold', FONT, 'center');
    text(c, name, 96, y + 36, 30, first ? '#ffffff' : '#d7e0e8', 'bold');
    text(c, team, 236, y + 35, 22, '#6f8296');
    const bar = (hours / 186) * 400;
    const tint = c.createLinearGradient(320, 0, 320 + bar, 0);
    tint.addColorStop(0, first ? '#8f1d18' : '#22364a');
    tint.addColorStop(1, first ? '#ff3b30' : '#6c93b8');
    c.fillStyle = tint;
    c.beginPath();
    c.roundRect(320, y + 13, bar, 24, 12);
    c.fill();
    text(c, `${hours} h`, 332 + bar, y + 35, 26, first ? '#ff6b61' : '#b9c8d6', 'bold', MONO);
    if (note) text(c, note, width - 28, y + 35, 22, first ? '#ff6b61' : '#6f8296', '', FONT, 'right');
  });
  fill(c, '#0e1622', 0, height - 62, width, 62);
  fill(c, '#22364a', 0, height - 62, width, 2);
  text(c, '今晚留下的同事 奖励泡面一桶', width / 2, height - 20, 32, '#9fb4c8', 'bold', FONT, 'center');
}

/**
 * The glass of the office, a picture twice as wide as high: the long wall on its left half, an end wall on its right
 * half, each half 2.8 m wide and 2.8 m high. Smoked glass with a band of frosted film at desk height; the name on the
 * door (the middle third of the long wall) is cut out of the film.
 */
function drawOfficeGlass(c: Ctx, width: number, height: number): void {
  c.clearRect(0, 0, width, height);
  fill(c, 'rgba(7, 11, 17, 0.45)', 0, 0, width, height);
  const metre = height / 2.8;
  const up = (h: number): number => height - h * metre;
  const film = (h0: number, h1: number): void => fill(c, 'rgba(170, 190, 212, 0.24)', 0, up(h1), width, (h1 - h0) * metre);
  film(0.86, 1.44);
  film(1.47, 1.485);
  film(0.815, 0.83);
  // (to the right of the door's pull, which is by its left edge)
  const door = (1.48 / 2.8) * (width / 2);
  c.globalCompositeOperation = 'destination-out';
  text(c, '总经理室', door, up(1.14), 0.15 * metre, '#000000', 'bold', FONT, 'center');
  text(c, 'GENERAL MANAGER', door, up(0.98), 0.05 * metre, '#000000', '600', MONO, 'center');
  c.globalCompositeOperation = 'source-over';
}

/** Which of the seven strokes (a top, b and c right, d bottom, e and f left, g middle) each figure lights. */
const STROKES: Record<string, string> = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };

/** One figure of an LED clock in a box `w` by `h` at (x, y): every stroke is there, the unlit ones barely. */
function drawFigure(c: Ctx, figure: string, x: number, y: number, w: number, h: number, on: string, off: string): void {
  const t = w * 0.19;
  const gap = t * 0.16;
  const stroke = (cx: number, cy: number, length: number, upright: boolean, lit: boolean): void => {
    const half = length / 2 - gap;
    c.fillStyle = lit ? on : off;
    c.beginPath();
    const points: [number, number][] = [[-half, 0], [-half + t / 2, -t / 2], [half - t / 2, -t / 2], [half, 0], [half - t / 2, t / 2], [-half + t / 2, t / 2]];
    points.forEach(([a, b], i) => {
      const px = cx + (upright ? b : a);
      const py = cy + (upright ? a : b);
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    });
    c.closePath();
    c.fill();
  };
  const lit = STROKES[figure] ?? '';
  const left = x + t / 2;
  const right = x + w - t / 2;
  const top = y + t / 2;
  const middle = y + h / 2;
  const bottom = y + h - t / 2;
  const across = right - left;
  const tall = middle - top;
  stroke(x + w / 2, top, across, false, lit.includes('a'));
  stroke(x + w / 2, middle, across, false, lit.includes('g'));
  stroke(x + w / 2, bottom, across, false, lit.includes('d'));
  stroke(left, (top + middle) / 2, tall, true, lit.includes('f'));
  stroke(right, (top + middle) / 2, tall, true, lit.includes('b'));
  stroke(left, (middle + bottom) / 2, tall, true, lit.includes('e'));
  stroke(right, (middle + bottom) / 2, tall, true, lit.includes('c'));
}

/** The LED clock's display: hours, minutes and seconds, the colons beating once a second. */
function drawClock(c: Ctx, width: number, height: number, seconds: number, beat: boolean): void {
  fill(c, '#020305', 0, 0, width, height);
  const on = '#d4ecff';
  const off = '#0d1218';
  const whole = Math.floor(seconds) % 86400;
  const pair = (value: number): string => String(value).padStart(2, '0');
  const figures = pair(Math.floor(whole / 3600)) + pair(Math.floor(whole / 60) % 60) + pair(whole % 60);
  const w = width * 0.118;
  const h = height * 0.7;
  const space = width * 0.018;
  const colon = width * 0.05;
  const total = 6 * w + 3 * space + 2 * colon;
  c.save();
  // the figures lean a little, as on every such clock
  c.transform(1, 0, -0.07, 1, height * 0.035, 0);
  let x = (width - total) / 2;
  const y = (height - h) / 2;
  c.shadowColor = 'rgba(150, 205, 255, 0.55)';
  for (let i = 0; i < 6; i += 1) {
    c.shadowBlur = 0;
    drawFigure(c, '', x, y, w, h, off, off);
    c.shadowBlur = height * 0.09;
    drawFigure(c, figures[i], x, y, w, h, on, 'rgba(0,0,0,0)');
    x += w;
    if (i % 2 === 0) x += space;
    else if (i < 5) {
      c.shadowBlur = beat ? height * 0.09 : 0;
      c.fillStyle = beat ? on : '#566676';
      for (const k of [-1, 1]) {
        c.beginPath();
        c.arc(x + colon / 2, height / 2 + k * h * 0.17, w * 0.085, 0, Math.PI * 2);
        c.fill();
      }
      x += colon;
    }
  }
  c.restore();
}

// ---------------------------------------------------------------- assembly

export function createRoomContent(): RoomContent {
  const random = seeded(20261218);

  const screens = new Map<ScreenKind, THREE.MeshBasicMaterial>();
  for (const kind of SCREEN_KINDS) {
    if (kind === 'stream') continue;
    const map = canvasTexture(W, H, (c) => SCREENS[kind](c, random));
    screens.set(kind, new THREE.MeshBasicMaterial({ map, toneMapped: false }));
  }
  const streamHeight = 1024;
  const stream = canvasTexture(W, streamHeight, (c) => drawStream(c, random, streamHeight));
  stream.wrapT = THREE.RepeatWrapping;
  stream.repeat.set(1, H / streamHeight);
  screens.set('stream', new THREE.MeshBasicMaterial({ map: stream, toneMapped: false }));
  const alert = screens.get('alert')!;

  const skylineSize = [2048, 512] as const;
  const skyline = canvasTexture(skylineSize[0], skylineSize[1], (c) => drawSkyline(c, skylineSize[0], skylineSize[1]));
  skyline.wrapS = THREE.RepeatWrapping;

  const sign = (map: THREE.Texture, width: number, height: number, level = SIGN_LEVEL): THREE.Mesh =>
    new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map, color: new THREE.Color().setScalar(level) }));

  let ticker: THREE.Texture | null = null;
  const banners = (
    [
      ['需求不过夜 人可以过夜', 'REQUIREMENTS NEVER STAY OVERNIGHT. PEOPLE DO.', 3.3, 0.46],
      ['以公司为家 所以别回家', 'THE COMPANY IS YOUR HOME. SO DO NOT GO HOME.', 3.3, 0.46],
      ['加班不积极 思想有问题', 'NOT KEEN ON OVERTIME? FIX YOUR ATTITUDE.', 2.4, 0.4],
      [NEON_WORDS, 'STRIVE TODAY. TIME OFF NEXT YEAR.', 2.4, 0.4],
    ] as const
  ).map(([words, english, width, height], i) => {
    const pixels = Math.round((1024 * height) / width);
    if (i === 2) {
      // an LED ticker: the picture is a long strip that runs round, the plane shows a window of it
      const strip = canvasTexture(4096, 128, (c) => drawTicker(c, 4096, 128, words, english));
      strip.wrapS = THREE.RepeatWrapping;
      strip.repeat.set(width / height / (4096 / 128), 1);
      ticker = strip;
      return sign(strip, width, height, 0.7);
    }
    const mesh = sign(canvasTexture(1024, pixels, (c) => (i === 3 ? drawNeon : drawLettering)(c, 1024, pixels, words, english)), width, height, i === 3 ? 1 : SIGN_LEVEL);
    const material = mesh.material as THREE.MeshBasicMaterial;
    material.transparent = true;
    material.depthWrite = false;
    return mesh;
  });

  const posters = (
    [
      { paper: '#e4e7ea', ink: '#0d0f12', soft: '#6b7480', title: '结果导向', line: '结果：今晚加班', english: 'RESULTS FIRST', number: '01' },
      { paper: '#0e1013', ink: '#e8ebee', soft: '#7f8894', title: '爱岗敬业', line: '人在工位在', english: 'LOVE YOUR DESK', number: '02' },
      { paper: '#e4e7ea', ink: '#0d0f12', soft: '#6b7480', title: '对齐', line: '拉通 · 闭环 · 颗粒度', english: 'ALIGN', number: '03' },
    ] satisfies PosterDesign[]
  ).map((design) => sign(canvasTexture(384, 512, (c) => drawPoster(c, 384, 512, design)), 0.6, 0.8));

  const whiteboard = sign(canvasTexture(1024, 512, (c) => drawWhiteboard(c, 1024, 512)), 2.4, 1.2, SIGN_LEVEL);
  const officeGlass = canvasTexture(2048, 1024, (c) => drawOfficeGlass(c, 2048, 1024));

  const television = new THREE.Mesh(
    new THREE.PlaneGeometry(1.6, 0.9),
    new THREE.MeshBasicMaterial({ map: canvasTexture(1024, 576, (c) => drawLeague(c, 1024, 576)), toneMapped: false }),
  );

  // the clock: a black case and an LED display that is drawn again every half second
  const clock = new THREE.Group();
  const display = document.createElement('canvas');
  display.width = 512;
  display.height = 128;
  const displayContext = display.getContext('2d', KEPT)!;
  const displayMap = new THREE.CanvasTexture(display);
  displayMap.colorSpace = THREE.SRGBColorSpace;
  displayMap.anisotropy = 4;
  const clockCase = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.22, 0.03).translate(0, 0, 0.015), new THREE.MeshBasicMaterial({ color: 0x0b0c0f }));
  const clockFace = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.18), new THREE.MeshBasicMaterial({ map: displayMap, color: new THREE.Color().setScalar(CLOCK_LEVEL), toneMapped: false }));
  clockFace.position.z = 0.0306;
  clock.add(clockCase, clockFace);
  let shown = -1;

  const update = (time: number, wall = time): void => {
    // the log scrolls up, the pager flashes
    stream.offset.y = -((time * 0.045) % 1);
    if (ticker) (ticker as THREE.Texture).offset.x = (time * 0.018) % 1;
    alert.color.setScalar(time % 1.1 < 0.62 ? 1 : 0.5);
    const seconds = START_SECONDS + wall;
    const half = Math.floor(seconds * 2);
    if (half !== shown) {
      shown = half;
      drawClock(displayContext, display.width, display.height, seconds, half % 2 === 0);
      displayMap.needsUpdate = true;
    }
  };
  update(0);

  return {
    screen: (kind) => screens.get(kind)!,
    skyline,
    skylineAspect: skylineSize[0] / skylineSize[1],
    officeGlass,
    banners,
    posters,
    whiteboard,
    clock,
    television,
    update,
  };
}
