import * as THREE from 'three';
import type { CardType } from '../../../../shared/constants.ts';
import { I18N } from '../../../../shared/i18n.ts';
import { KEPT } from '../canvas.ts';
import { SIT, lettering } from '../font.ts';
import { phoneTime } from '../night.ts';

/**
 * The look of the things players handle at the table: the cards and the phones.
 * Only looks: sizes are given by whoever owns the hands, so grips stay valid.
 */

type Ctx = CanvasRenderingContext2D;

function canvasTexture(width: number, height: number, draw: (c: Ctx) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d', KEPT)!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** `spacing`: pixels between letters (the canvas counts one after the last letter too, which the alignment here leaves out). */
function label(c: Ctx, value: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'center', weight = 'bold', spacing = 0): void {
  c.font = lettering(size, weight);
  c.letterSpacing = `${spacing}px`;
  c.fillStyle = color;
  c.textAlign = align;
  c.textBaseline = 'middle';
  const shift = align === 'center' ? spacing / 2 : align === 'right' || align === 'end' ? spacing : 0;
  c.fillText(value, x + shift, y + size * SIT.middle);
  c.letterSpacing = '0px';
}

/** The size at which `value` is no wider than `width`, `size` at most: for English words, which run longer than the Chinese they replace. */
function fitted(c: Ctx, value: string, size: number, width: number, weight = 'bold', spacing = 0): number {
  c.font = lettering(size, weight);
  c.letterSpacing = `${spacing}px`;
  const measured = c.measureText(value).width - spacing;
  c.letterSpacing = '0px';
  return measured > width ? (size * width) / measured : size;
}

/** `label`, made smaller where the words would be wider than `width`. */
function fitLabel(c: Ctx, value: string, x: number, y: number, size: number, width: number, color: string, align: CanvasTextAlign = 'center', weight = 'bold', spacing = 0): void {
  label(c, value, x, y, fitted(c, value, size, width, weight, spacing), color, align, weight, spacing);
}

function roundRect(c: Ctx, x: number, y: number, width: number, height: number, radius: number): void {
  c.beginPath();
  c.roundRect(x, y, width, height, radius);
}

// ---------------------------------------------------------------- cards

/** Every card the game deals, by the name the card textures have always had. */
export type CardName = 'prd' | 'ddl' | 'report' | 'joker' | 'devil' | 'master' | 'chaos' | 'back';

/** Card pictures are drawn at this size (the card is 64 mm by 92 mm). */
const CARD_W = 512;
const CARD_H = 736;

/** The language the faces are printed in: the player's (see `setCardLanguage`). */
export type CardLanguage = 'zh' | 'en';

/** Chinese and English: `say(zh, en)` gives the one the faces are printed in (words, or a size or spacing that goes with them). */
type Say = <T>(zh: T, en: T) => T;

interface CardDesign {
  /** Colour of the frame, the corner marks and the title. */
  ink: string;
  /** Tint of the panel behind the picture. */
  wash: string;
  /** What the card says about itself, under the picture. */
  motto: { zh: string; en: string };
  /**
   * Draws the picture, centred on 0,0, within about 300 by 300. What is written in it comes in both languages; the English,
   * longer, is fitted to the room the Chinese had (`fitLabel`).
   */
  art: (c: Ctx, ink: string, say: Say) => void;
}

/** A sheet of paper with lines of writing on it. */
function sheet(c: Ctx, x: number, y: number, width: number, height: number, lines: number, lineColor = '#c5c9d2'): void {
  c.fillStyle = 'rgba(0, 0, 0, 0.16)';
  c.fillRect(x + 7, y + 9, width, height);
  c.fillStyle = '#ffffff';
  c.fillRect(x, y, width, height);
  c.strokeStyle = '#d5d8de';
  c.lineWidth = 2;
  c.strokeRect(x, y, width, height);
  c.fillStyle = lineColor;
  for (let i = 0; i < lines; i += 1) c.fillRect(x + 22, y + 74 + i * 24, (width - 44) * (i % 3 === 2 ? 0.62 : 1), 8);
}

/** A round red seal, the kind pressed on anything official. */
function seal(c: Ctx, x: number, y: number, radius: number, word = ''): void {
  c.save();
  c.translate(x, y);
  c.rotate(-0.2);
  c.strokeStyle = 'rgba(214, 32, 40, 0.88)';
  c.fillStyle = 'rgba(214, 32, 40, 0.88)';
  c.lineWidth = radius * 0.13;
  c.beginPath();
  c.arc(0, 0, radius, 0, Math.PI * 2);
  c.stroke();
  if (word) {
    fitLabel(c, word, 0, 2, radius * 0.78, radius * 1.5, 'rgba(214, 32, 40, 0.88)');
  } else {
    c.beginPath();
    for (let i = 0; i < 10; i += 1) {
      const reach = radius * (i % 2 ? 0.2 : 0.5);
      const angle = (i / 10) * Math.PI * 2 - Math.PI / 2;
      c.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach);
    }
    c.fill();
  }
  c.restore();
}

const CARDS: Record<Exclude<CardName, 'back'>, CardDesign> = {
  // the contract: signed and sealed
  prd: {
    ink: '#1f4e9c',
    wash: '#e3ecfb',
    motto: { zh: '白纸黑字', en: 'In black and white' },
    art(c, ink, say) {
      c.save();
      c.rotate(-0.06);
      sheet(c, -112, -150, 224, 290, 6);
      fitLabel(c, say('合 同', 'CONTRACT'), 0, -108, 38, 176, ink, 'center', 'bold', say(0, 3));
      // the signature and the line it sits on
      c.strokeStyle = '#1c1c1e';
      c.lineWidth = 4;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(-84, 92);
      c.bezierCurveTo(-60, 56, -44, 118, -22, 84);
      c.bezierCurveTo(-8, 62, 4, 108, 26, 82);
      c.stroke();
      c.fillStyle = '#9aa0ab';
      c.fillRect(-90, 108, 126, 3);
      seal(c, 62, 86, 40);
      c.restore();
      // the pen it was signed with
      c.save();
      c.translate(112, 96);
      c.rotate(0.62);
      c.fillStyle = ink;
      c.fillRect(-9, -118, 18, 104);
      c.fillStyle = '#d8b352';
      c.fillRect(-9, -22, 18, 12);
      c.fillStyle = '#1c1c1e';
      c.beginPath();
      c.moveTo(-9, -10);
      c.lineTo(9, -10);
      c.lineTo(0, 22);
      c.fill();
      c.restore();
    },
  },
  // the bill: somebody has to pay it
  ddl: {
    ink: '#b85a0a',
    wash: '#fdeeda',
    motto: { zh: '欠的总要还', en: 'Somebody pays' },
    art(c, ink, say) {
      c.save();
      c.rotate(0.05);
      // a till receipt with a torn lower edge
      const left = -96;
      const top = -156;
      const width = 192;
      const height = 300;
      c.fillStyle = 'rgba(0, 0, 0, 0.16)';
      c.fillRect(left + 7, top + 9, width, height - 8);
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.moveTo(left, top);
      c.lineTo(left + width, top);
      c.lineTo(left + width, top + height);
      for (let i = 0; i < 12; i += 1) c.lineTo(left + width - (i + 0.5) * (width / 12), top + height - (i % 2 ? 0 : 14));
      c.lineTo(left, top + height);
      c.closePath();
      c.fill();
      fitLabel(c, say('账 单', 'INVOICE'), 0, top + 38, 36, width - 40, ink, 'center', 'bold', say(0, 3));
      c.fillStyle = '#c5c9d2';
      for (let i = 0; i < 5; i += 1) {
        c.fillRect(left + 20, top + 80 + i * 26, 84, 8);
        c.fillRect(left + width - 62, top + 80 + i * 26, 42, 8);
      }
      c.fillStyle = '#1c1c1e';
      c.fillRect(left + 20, top + 214, width - 40, 3);
      fitLabel(c, say('合计', 'TOTAL'), left + 18, top + 246, 24, 58, '#1c1c1e', 'left');
      fitLabel(c, say('¥9,960', '$9,960'), left + width - 16, top + 246, 30, say(Infinity, 96), '#d62028', 'right');
      c.restore();
      // coins that will not cover it
      for (const [x, y, r] of [
        [112, 112, 30],
        [84, 136, 24],
      ]) {
        c.fillStyle = '#b88a1e';
        c.beginPath();
        c.arc(x, y + 4, r, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = '#f0c648';
        c.beginPath();
        c.arc(x, y, r, 0, Math.PI * 2);
        c.fill();
        label(c, say('¥', '$'), x, y + 1, r * 1.1, '#9a6d08');
      }
    },
  },
  // the file: what the company knows about you
  report: {
    ink: '#7a4a1c',
    wash: '#f4e7d2',
    motto: { zh: '记你一笔', en: 'On your record' },
    art(c, ink, say) {
      c.save();
      c.rotate(-0.04);
      // a paper sticking out of a manila folder
      c.fillStyle = '#ffffff';
      c.fillRect(-98, -150, 190, 80);
      c.fillStyle = '#c5c9d2';
      c.fillRect(-78, -128, 120, 8);
      c.fillRect(-78, -108, 150, 8);
      c.fillStyle = 'rgba(0, 0, 0, 0.18)';
      c.fillRect(-116, -100, 252, 250);
      c.fillStyle = '#d9a95f';
      c.beginPath();
      c.moveTo(-124, -110);
      c.lineTo(-30, -110);
      c.lineTo(-10, -84);
      c.lineTo(124, -84);
      c.lineTo(124, 142);
      c.lineTo(-124, 142);
      c.closePath();
      c.fill();
      c.fillStyle = '#e8bd78';
      c.fillRect(-124, -66, 248, 208);
      // the label and the string that ties it shut
      c.fillStyle = '#fff8ea';
      c.fillRect(-88, -40, 176, 64);
      c.strokeStyle = ink;
      c.lineWidth = 3;
      c.strokeRect(-88, -40, 176, 64);
      fitLabel(c, say('档 案', 'DOSSIER'), 0, -7, 40, 150, ink, 'center', 'bold', say(0, 3));
      c.fillStyle = '#8a5a2b';
      for (const y of [58, 108]) {
        c.beginPath();
        c.arc(0, y, 11, 0, Math.PI * 2);
        c.fill();
      }
      c.strokeStyle = '#8a5a2b';
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(-9, 58);
      c.lineTo(9, 108);
      c.moveTo(9, 58);
      c.lineTo(-9, 108);
      c.stroke();
      seal(c, 82, 96, 34, say('密', 'SECRET'));
      c.restore();
    },
  },
  // the wild card: counts as whatever you say it is
  joker: {
    ink: '#6a35b8',
    wash: '#efe6fc',
    motto: { zh: '说是什么就是什么', en: 'Whatever you say' },
    art(c, ink, say) {
      // a burst of rays behind a gold star
      c.save();
      for (let i = 0; i < 16; i += 1) {
        c.rotate(Math.PI / 8);
        c.fillStyle = i % 2 ? 'rgba(106, 53, 184, 0.2)' : 'rgba(240, 198, 72, 0.4)';
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(-24, -168);
        c.lineTo(24, -168);
        c.fill();
      }
      c.restore();
      c.fillStyle = '#b88a1e';
      const star = (dy: number): void => {
        c.beginPath();
        for (let i = 0; i < 10; i += 1) {
          const reach = i % 2 ? 62 : 132;
          const angle = (i / 10) * Math.PI * 2 - Math.PI / 2;
          c.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach + dy);
        }
        c.closePath();
        c.fill();
      };
      star(8);
      c.fillStyle = '#f6cd4e';
      star(0);
      fitLabel(c, say('百搭', 'WILD'), 0, 8, 58, say(Infinity, 124), ink);
    },
  },
  // the urgent one: can only be played alone
  devil: {
    ink: '#c8102e',
    wash: '#fde3e3',
    motto: { zh: '只能单出', en: 'Solo only' },
    art(c, ink, say) {
      c.save();
      c.rotate(-0.05);
      // an envelope with its flap, and "urgent" stamped across it
      c.fillStyle = 'rgba(0, 0, 0, 0.16)';
      c.fillRect(-122, -74, 258, 176);
      c.fillStyle = '#fff6e6';
      c.fillRect(-130, -84, 260, 176);
      c.strokeStyle = '#d9c7a6';
      c.lineWidth = 3;
      c.strokeRect(-130, -84, 260, 176);
      c.beginPath();
      c.moveTo(-130, -84);
      c.lineTo(0, 18);
      c.lineTo(130, -84);
      c.stroke();
      // the red and blue edging of express mail
      for (let i = 0; i < 13; i += 1) {
        c.fillStyle = i % 2 ? '#2456a6' : ink;
        c.fillRect(-130 + i * 20, 82, 12, 10);
      }
      c.restore();
      c.save();
      c.rotate(-0.24);
      c.strokeStyle = ink;
      c.lineWidth = 8;
      roundRect(c, -112, -52, 224, 104, 12);
      c.stroke();
      fitLabel(c, say('加 急', 'URGENT'), 0, 2, 70, 192, ink, 'center', 'bold', say(0, 2));
      c.restore();
      // a bolt for good measure
      c.fillStyle = '#f6cd4e';
      c.beginPath();
      c.moveTo(96, -168);
      c.lineTo(56, -92);
      c.lineTo(84, -92);
      c.lineTo(62, -30);
      c.lineTo(126, -116);
      c.lineTo(96, -116);
      c.lineTo(116, -168);
      c.fill();
    },
  },
  // the call-out: pick who takes the punishment
  master: {
    ink: '#0d7a80',
    wash: '#dcf3f3',
    motto: { zh: '就你了', en: 'You. Yes, you.' },
    art(c, ink) {
      // a megaphone and what comes out of it
      c.save();
      c.rotate(-0.2);
      c.fillStyle = ink;
      c.beginPath();
      c.moveTo(-110, -30);
      c.lineTo(-40, -30);
      c.lineTo(60, -96);
      c.lineTo(60, 96);
      c.lineTo(-40, 30);
      c.lineTo(-110, 30);
      c.closePath();
      c.fill();
      c.fillStyle = '#0a5c61';
      c.fillRect(-84, 30, 34, 70);
      c.fillStyle = '#f6cd4e';
      roundRect(c, 56, -104, 22, 208, 8);
      c.fill();
      c.strokeStyle = '#d62028';
      c.lineWidth = 10;
      c.lineCap = 'round';
      for (const reach of [112, 142, 172]) {
        c.beginPath();
        c.arc(40, 0, reach, -0.5, 0.5);
        c.stroke();
      }
      c.restore();
    },
  },
  // collective punishment: everybody opens one
  chaos: {
    ink: '#30343f',
    wash: '#e7e9ee',
    motto: { zh: '一个都别跑', en: 'Nobody gets away' },
    art(c, ink) {
      // three colleagues and the chain that joins them
      const people: [number, number][] = [
        [-104, 20],
        [0, -40],
        [104, 20],
      ];
      c.strokeStyle = '#8b93a3';
      c.lineWidth = 12;
      c.setLineDash([26, 14]);
      c.beginPath();
      c.moveTo(-104, 70);
      c.quadraticCurveTo(-52, 130, 0, 30);
      c.quadraticCurveTo(52, 130, 104, 70);
      c.stroke();
      c.setLineDash([]);
      for (const [x, y] of people) {
        c.fillStyle = ink;
        c.beginPath();
        c.arc(x, y - 44, 30, 0, Math.PI * 2);
        c.fill();
        c.beginPath();
        c.moveTo(x - 50, y + 70);
        c.quadraticCurveTo(x - 50, y - 6, x, y - 6);
        c.quadraticCurveTo(x + 50, y - 6, x + 50, y + 70);
        c.closePath();
        c.fill();
        // the tie
        c.fillStyle = '#d62028';
        c.beginPath();
        c.moveTo(x - 8, y - 2);
        c.lineTo(x + 8, y - 2);
        c.lineTo(x + 5, y + 44);
        c.lineTo(x, y + 54);
        c.lineTo(x - 5, y + 44);
        c.closePath();
        c.fill();
      }
    },
  },
};

function drawCardFace(c: Ctx, card: Exclude<CardName, 'back'>, language: CardLanguage): void {
  const design = CARDS[card];
  const { ink } = design;
  c.fillStyle = '#faf6ec';
  c.fillRect(0, 0, CARD_W, CARD_H);
  // frame
  c.strokeStyle = ink;
  c.lineWidth = 10;
  roundRect(c, 17, 17, CARD_W - 34, CARD_H - 34, 26);
  c.stroke();
  c.lineWidth = 2;
  roundRect(c, 32, 32, CARD_W - 64, CARD_H - 64, 16);
  c.stroke();
  // the panel the picture sits on
  c.fillStyle = design.wash;
  roundRect(c, 108, 150, CARD_W - 216, CARD_H - 300, 22);
  c.fill();
  const en = language === 'en';
  const say: Say = (zh, english) => (en ? english : zh);
  c.save();
  c.translate(CARD_W / 2, CARD_H / 2 - 8);
  design.art(c, ink, say);
  c.restore();
  // the name in two corners, readable when the cards are fanned: the name the interface gives the card (`I18N`)
  const name = I18N[language].cards[card.toUpperCase() as CardType];
  const corner = (): void => {
    c.fillStyle = '#faf6ec';
    if (!en) {
      c.fillRect(40, 40, 92, 176);
      [...name].forEach((character, i) => label(c, character, 84, 84 + i * 76, 72, ink));
      c.fillStyle = ink;
      c.fillRect(52, 200, 64, 6);
      return;
    }
    // English runs down the left edge, a book's spine, in the strip that the next card of a fan leaves free (no bar under it:
    // across the word it reads as one more letter)
    const word = name.toUpperCase();
    const size = fitted(c, word, CORNER_EN.size, CORNER_EN.length, 'bold', CORNER_EN.spacing);
    c.font = lettering(size, 'bold');
    c.letterSpacing = `${CORNER_EN.spacing}px`;
    const length = c.measureText(word).width - CORNER_EN.spacing;
    c.letterSpacing = '0px';
    c.fillRect(40, 40, 66, 16 + length + 16);
    c.save();
    c.translate(CORNER_EN.x, 56);
    c.rotate(Math.PI / 2);
    label(c, word, 0, 0, size, ink, 'left', 'bold', CORNER_EN.spacing);
    c.restore();
  };
  corner();
  c.save();
  c.translate(CARD_W, CARD_H);
  c.rotate(Math.PI);
  corner();
  c.restore();
  // what it says about itself
  fitLabel(c, design.motto[language], CARD_W / 2, CARD_H - 106, 30, say(Infinity, 280), ink, 'center', '');
}

/** The English name in the corner: size, the longest it may run, letter spacing, and the middle of its column. */
const CORNER_EN = { size: 64, length: 420, spacing: 3, x: 73 };

function drawCardBack(c: Ctx): void {
  c.fillStyle = '#f4efe2';
  c.fillRect(0, 0, CARD_W, CARD_H);
  c.fillStyle = '#16264a';
  roundRect(c, 20, 20, CARD_W - 40, CARD_H - 40, 24);
  c.fill();
  // a lattice of small diamonds, clipped to the panel
  c.save();
  roundRect(c, 36, 36, CARD_W - 72, CARD_H - 72, 16);
  c.clip();
  c.strokeStyle = 'rgba(214, 178, 94, 0.38)';
  c.lineWidth = 2;
  for (let i = -CARD_H; i < CARD_W + CARD_H; i += 34) {
    c.beginPath();
    c.moveTo(i, 0);
    c.lineTo(i + CARD_H, CARD_H);
    c.moveTo(i, CARD_H);
    c.lineTo(i + CARD_H, 0);
    c.stroke();
  }
  c.restore();
  c.strokeStyle = '#d6b25e';
  c.lineWidth = 4;
  roundRect(c, 36, 36, CARD_W - 72, CARD_H - 72, 16);
  c.stroke();
  // the emblem: a clock a few minutes short of midnight
  const x = CARD_W / 2;
  const y = CARD_H / 2;
  c.fillStyle = '#16264a';
  c.beginPath();
  c.arc(x, y, 132, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = '#d6b25e';
  c.lineWidth = 6;
  c.beginPath();
  c.arc(x, y, 122, 0, Math.PI * 2);
  c.stroke();
  c.lineWidth = 2;
  c.beginPath();
  c.arc(x, y, 108, 0, Math.PI * 2);
  c.stroke();
  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI * 2;
    c.lineWidth = i % 3 ? 3 : 7;
    c.beginPath();
    c.moveTo(x + Math.sin(angle) * 84, y - Math.cos(angle) * 84);
    c.lineTo(x + Math.sin(angle) * 100, y - Math.cos(angle) * 100);
    c.stroke();
  }
  c.lineCap = 'round';
  c.lineWidth = 9;
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x + Math.sin(-0.07) * 50, y - Math.cos(-0.07) * 50);
  c.stroke();
  c.lineWidth = 6;
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x + Math.sin(-0.84) * 78, y - Math.cos(-0.84) * 78);
  c.stroke();
  c.fillStyle = '#d6b25e';
  c.beginPath();
  c.arc(x, y, 9, 0, Math.PI * 2);
  c.fill();
  for (const [dy, flip] of [
    [-210, false],
    [210, true],
  ] as const) {
    c.save();
    c.translate(x, y + dy);
    if (flip) c.rotate(Math.PI);
    label(c, '下班别走', 0, 0, 44, '#d6b25e');
    c.restore();
  }
}

/** Tint multiplied over every card face: a warm grey, a third under white, so that a hand of cards under the lamp is not the brightest thing in the room. */
const FACE_STOCK = '#d3cec5';

/** The player's language, as the page keeps it, until the page says (`setCardLanguage`). */
let cardLanguage: CardLanguage = (() => {
  try {
    return localStorage.getItem('ol_lang') === 'en' ? 'en' : 'zh';
  } catch {
    return 'zh';
  }
})();

/**
 * Print the faces in this language from now on. The table's faces are drawn again where they are, so the cards on the table and in
 * the hands change at once; the flat hand's pictures are made anew when next asked for (`cardPicture`). The back has no words to change.
 */
export function setCardLanguage(language: CardLanguage): void {
  if (language === cardLanguage) return;
  cardLanguage = language;
  for (const [name, texture] of cardTextures) {
    if (name === 'back') continue;
    printFace((texture.image as HTMLCanvasElement).getContext('2d', KEPT)!, name);
    texture.needsUpdate = true;
  }
}

/** A face as the table has it. */
function printFace(c: Ctx, name: Exclude<CardName, 'back'>): void {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'source-over';
  drawCardFace(c, name, cardLanguage);
  // Pale card stock burns out under the table lamp and the fill light,
  // so the faces are printed a little under white.
  c.globalCompositeOperation = 'multiply';
  c.fillStyle = FACE_STOCK;
  c.fillRect(0, 0, CARD_W, CARD_H);
  c.globalCompositeOperation = 'source-over';
}

const cardTextures = new Map<CardName, THREE.Texture>();

/** The picture for one side of a card; drawn once and shared (the faces again on a change of language). */
export function cardTexture(name: CardName): THREE.Texture {
  let texture = cardTextures.get(name);
  if (!texture) {
    texture = canvasTexture(CARD_W, CARD_H, (c) => {
      if (name === 'back') drawCardBack(c);
      else printFace(c, name);
    });
    cardTextures.set(name, texture);
  }
  return texture;
}

/** by language and card ('back' for the back, the same in both) */
const cardPictures = new Map<string, string>();

/**
 * The same card as a picture for the page (the flat hand over the match): drawn as the table's, without the stock that is printed
 * under white for the lamp. Made once per card and language, at half the table's size.
 */
export function cardPicture(name: CardName): string {
  const key = name === 'back' ? name : `${cardLanguage}:${name}`;
  let url = cardPictures.get(key);
  if (!url) {
    const canvas = document.createElement('canvas');
    canvas.width = CARD_W / 2;
    canvas.height = CARD_H / 2;
    const c = canvas.getContext('2d')!;
    c.scale(0.5, 0.5);
    if (name === 'back') drawCardBack(c);
    else drawCardFace(c, name, cardLanguage);
    url = canvas.toDataURL('image/png');
    cardPictures.set(key, url);
  }
  return url;
}

/**
 * The round's true card as it hangs over the table on a computer (`trueCard.ts`), drawn into `c` at `x`, `y`, `width` by
 * `height`: the card turned on its side, in its own frame, paper and wash, with its name printed large across it in its ink. The
 * faces in play have the name only in their corners, which cannot be read from a seat across the table; on its side the card
 * has room for an English name as long as "Contract". Printed under white as the table's are. Gives where the name's letters
 * are (their ink, in `c`'s pixels), for checks.
 */
export function drawTrueCardFace(c: Ctx, card: 'prd' | 'ddl' | 'report', language: CardLanguage, x: number, y: number, width: number, height: number): { left: number; top: number; right: number; bottom: number } {
  const { ink, wash } = CARDS[card];
  const en = language === 'en';
  // (in parts of the short side, as the real card has them on its 512 pixels)
  const k = height / CARD_W;
  c.save();
  c.translate(x, y);
  c.fillStyle = '#faf6ec';
  c.fillRect(0, 0, width, height);
  c.strokeStyle = ink;
  c.lineWidth = 10 * k;
  roundRect(c, 17 * k, 17 * k, width - 34 * k, height - 34 * k, 26 * k);
  c.stroke();
  c.lineWidth = Math.max(1, 2 * k);
  roundRect(c, 32 * k, 32 * k, width - 64 * k, height - 64 * k, 16 * k);
  c.stroke();
  const inset = 44 * k;
  c.fillStyle = wash;
  roundRect(c, inset, inset, width - inset * 2, height - inset * 2, 14 * k);
  c.fill();
  // the name, as large as the panel takes it: Chinese, two characters, spaced; English in capitals, a little narrowed
  const name = I18N[language].cards[card.toUpperCase() as CardType];
  const word = en ? name.toUpperCase() : name;
  const spacing = en ? 1 : 0.16 * height;
  const narrow = en ? 0.84 : 1;
  const room = (width - inset * 2) * 0.94;
  let size = en ? height * 0.36 : height * 0.42;
  c.font = lettering(size, 'bold');
  c.letterSpacing = `${spacing}px`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const wide = (c.measureText(word).width - spacing) * narrow;
  if (wide > room) size = (size * room) / wide;
  c.font = lettering(size, 'bold');
  const measured = c.measureText(word);
  const across = (measured.width - spacing) * narrow;
  const middle = height / 2;
  c.save();
  c.translate(width / 2, middle);
  c.scale(narrow, 1);
  c.fillStyle = ink;
  c.fillText(word, spacing / 2, size * SIT.middle);
  c.restore();
  c.letterSpacing = '0px';
  // under white, as the faces on the table
  c.globalCompositeOperation = 'multiply';
  c.fillStyle = FACE_STOCK;
  c.fillRect(0, 0, width, height);
  c.globalCompositeOperation = 'source-over';
  c.restore();
  const line = middle + size * SIT.middle;
  return { left: x + width / 2 - across / 2, top: y + line - measured.actualBoundingBoxAscent, right: x + width / 2 + across / 2, bottom: y + line + measured.actualBoundingBoxDescent };
}

// ---------------------------------------------------------------- phones

export interface PhoneStyle {
  /** Colour of the case. */
  body: number;
  /** Colour of the rings around the lenses and of the buttons. */
  trim: number;
  /** A sticker on the back: a short word or sign and its colours. */
  sticker?: { text: string; ink: string; paper: string };
}

/** Each character's own phone; anybody else gets `default`. */
export const PHONE_STYLES: Record<string, PhoneStyle> = {
  default: { body: 0x1a1c21, trim: 0x8a8f99 },
  lao_zhou: { body: 0x1b1a1c, trim: 0xc9a24a },
  vivian: { body: 0xe6e0d6, trim: 0xd9a089 },
  a_jie: { body: 0x2b313c, trim: 0x6f7888, sticker: { text: '>_', ink: '#7dff9a', paper: '#10141a' } },
  wang_jie: { body: 0x9c1f2b, trim: 0xd6b25e, sticker: { text: '福', ink: '#ffd84a', paper: '#c8102e' } },
  xiao_tang: { body: 0xf0b5c4, trim: 0xffffff, sticker: { text: '♥', ink: '#ffffff', paper: '#ff6f91' } },
  tony: { body: 0xd4d8df, trim: 0x9aa1ad },
  qiang_ge: { body: 0x35383d, trim: 0xe0661a, sticker: { text: '修', ink: '#1c1c1e', paper: '#f2c230' } },
  keke: { body: 0xa596d4, trim: 0xf2eefc, sticker: { text: '★', ink: '#fff3b0', paper: '#5a4a9a' } },
};

function roundedShape(width: number, height: number, radius: number): THREE.Shape {
  const x = -width / 2;
  const y = -height / 2;
  const shape = new THREE.Shape();
  shape.moveTo(x + radius, y);
  shape.lineTo(x + width - radius, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + radius);
  shape.lineTo(x + width, y + height - radius);
  shape.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  shape.lineTo(x + radius, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - radius);
  shape.lineTo(x, y + radius);
  shape.quadraticCurveTo(x, y, x + radius, y);
  return shape;
}

/** A flat rounded sheet facing +Z with its picture mapped across the whole of it. */
function roundedSheet(width: number, height: number, radius: number): THREE.ShapeGeometry {
  const geometry = new THREE.ShapeGeometry(roundedShape(width, height, radius), 5);
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < position.count; i += 1) uv.setXY(i, position.getX(i) / width + 0.5, position.getY(i) / height + 0.5);
  return geometry;
}

let lockWall = 0;

/** The lock screen everybody dreads: late at night and a pile of unread messages. */
function drawLockScreen(c: Ctx, width: number, height: number): void {
  const paper = c.createLinearGradient(0, 0, width, height);
  paper.addColorStop(0, '#1b2a55');
  paper.addColorStop(0.55, '#3a2a62');
  paper.addColorStop(1, '#7a3350');
  c.fillStyle = paper;
  c.fillRect(0, 0, width, height);
  label(c, lockWall >= 8 * 60 ? '12月19日 星期六' : '12月18日 星期五', width / 2, 74, 20, 'rgba(255,255,255,0.85)', 'center', '');
  label(c, phoneTime(lockWall), width / 2, 134, 84, '#ffffff');
  const notes: [string, string, string][] = [
    ['#e5281f', '老板', '在吗？'],
    ['#2d6cdf', '项目群', '@所有人 今晚谁留一下'],
    ['#1f7a45', '日历', '明早 8:00 终稿评审'],
  ];
  notes.forEach(([color, from, words], i) => {
    const y = 210 + i * 78;
    c.fillStyle = 'rgba(255, 255, 255, 0.2)';
    roundRect(c, 14, y, width - 28, 66, 16);
    c.fill();
    c.fillStyle = color;
    roundRect(c, 26, y + 13, 40, 40, 10);
    c.fill();
    label(c, from, 78, y + 23, 18, '#ffffff', 'left');
    label(c, words, 78, y + 46, 15, 'rgba(255,255,255,0.85)', 'left', '');
  });
  // the count nobody wants to open
  c.fillStyle = '#e5281f';
  roundRect(c, width / 2 - 78, height - 104, 156, 40, 20);
  c.fill();
  label(c, '7 条未读', width / 2, height - 83, 22, '#ffffff');
  c.fillStyle = 'rgba(255,255,255,0.75)';
  roundRect(c, width / 2 - 50, height - 28, 100, 6, 3);
  c.fill();
}

let lockScreen: THREE.CanvasTexture | null = null;

/** The phones' lock screens follow the wall clock (`wall`: seconds since 23:52); drawn again when the minute changes. */
export function lockTime(wall: number): void {
  const was = phoneTime(lockWall);
  lockWall = wall;
  if (!lockScreen || phoneTime(wall) === was) return;
  const canvas = lockScreen.image as HTMLCanvasElement;
  drawLockScreen(canvas.getContext('2d', KEPT)!, canvas.width, canvas.height);
  lockScreen.needsUpdate = true;
}
const stickers = new Map<string, THREE.Texture>();

function stickerTexture(sticker: NonNullable<PhoneStyle['sticker']>): THREE.Texture {
  const key = `${sticker.text}|${sticker.ink}|${sticker.paper}`;
  let texture = stickers.get(key);
  if (!texture) {
    texture = canvasTexture(128, 128, (c) => {
      c.fillStyle = sticker.paper;
      c.beginPath();
      c.arc(64, 64, 62, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.7)';
      c.lineWidth = 5;
      c.beginPath();
      c.arc(64, 64, 54, 0, Math.PI * 2);
      c.stroke();
      label(c, sticker.text, 64, 68, sticker.text.length > 1 ? 54 : 70, sticker.ink);
    });
    stickers.set(key, texture);
  }
  return texture;
}

/**
 * A phone fitting exactly the box `size` (metres), centred on the origin, long side along Y,
 * screen on +Z and the back with its cameras on -Z: the same frame as the plain box it replaces.
 */
export function createPhone(size: { width: number; height: number; depth: number }, style: PhoneStyle = PHONE_STYLES.default): THREE.Group {
  const { width, height, depth } = size;
  const phone = new THREE.Group();
  const bevel = depth * 0.22;
  const corner = width * 0.13;

  const caseMaterial = new THREE.MeshStandardMaterial({ color: style.body, roughness: 0.48, metalness: 0.15 });
  const trimMaterial = new THREE.MeshStandardMaterial({ color: style.trim, roughness: 0.3, metalness: 0.75 });
  const glassMaterial = new THREE.MeshStandardMaterial({ color: 0x06070a, roughness: 0.12, metalness: 0.5 });

  const body = new THREE.Mesh(
    new THREE.ExtrudeGeometry(roundedShape(width - bevel * 2, height - bevel * 2, corner - bevel), {
      depth: depth - bevel * 2,
      bevelEnabled: true,
      bevelSize: bevel,
      bevelThickness: bevel,
      bevelSegments: 2,
      curveSegments: 5,
    }).translate(0, 0, -(depth - bevel * 2) / 2),
    caseMaterial,
  );
  body.castShadow = true;
  phone.add(body);

  // the front: black glass with the lit screen inside it
  const glass = new THREE.Mesh(roundedSheet(width - bevel * 1.2, height - bevel * 1.2, corner - bevel * 0.6), glassMaterial);
  glass.position.z = depth / 2 + 0.00012;
  lockScreen ??= canvasTexture(256, 528, (c) => drawLockScreen(c, 256, 528));
  const screen = new THREE.Mesh(
    roundedSheet(width - 0.0052, height - 0.0058, corner - 0.0026),
    new THREE.MeshBasicMaterial({ map: lockScreen, color: new THREE.Color().setScalar(0.92), toneMapped: false }),
  );
  screen.position.z = depth / 2 + 0.00024;
  screen.name = 'screen';
  phone.add(glass, screen);

  // the back: a camera island in the corner, seen when the phone lies face down
  const island = width * 0.4;
  const raised = Math.min(0.0006, depth * 0.08);
  const islandX = width / 2 - island / 2 - width * 0.07;
  const islandY = height / 2 - island / 2 - width * 0.07;
  const plate = new THREE.Mesh(
    new THREE.ExtrudeGeometry(roundedShape(island, island, island * 0.26), { depth: raised, bevelEnabled: false, curveSegments: 4 }).rotateY(Math.PI),
    caseMaterial,
  );
  plate.position.set(islandX, islandY, -depth / 2);
  phone.add(plate);
  const lens = new THREE.CylinderGeometry(island * 0.19, island * 0.19, 0.0005, 20).rotateX(Math.PI / 2);
  const ring = new THREE.CylinderGeometry(island * 0.235, island * 0.235, 0.0003, 20).rotateX(Math.PI / 2);
  for (const [dx, dy] of [
    [-0.24, 0.24],
    [0.24, 0.24],
    [-0.24, -0.24],
  ]) {
    const around = new THREE.Mesh(ring, trimMaterial);
    around.position.set(islandX + dx * island, islandY + dy * island, -depth / 2 - raised - 0.00015);
    const eye = new THREE.Mesh(lens, glassMaterial);
    eye.position.set(islandX + dx * island, islandY + dy * island, -depth / 2 - raised - 0.0003);
    phone.add(around, eye);
  }
  const flash = new THREE.Mesh(new THREE.CircleGeometry(island * 0.08, 12).rotateY(Math.PI), new THREE.MeshBasicMaterial({ color: 0xfff3c4 }));
  flash.position.set(islandX + 0.24 * island, islandY - 0.24 * island, -depth / 2 - raised - 0.0001);
  phone.add(flash);

  // buttons on the edge
  const button = new THREE.Mesh(new THREE.BoxGeometry(0.0008, height * 0.11, depth * 0.3), trimMaterial);
  button.position.set(-width / 2 - 0.0002, height * 0.16, 0);
  phone.add(button);

  if (style.sticker) {
    const patch = new THREE.Mesh(
      new THREE.CircleGeometry(width * 0.2, 24).rotateY(Math.PI),
      new THREE.MeshStandardMaterial({ map: stickerTexture(style.sticker), roughness: 0.6 }),
    );
    patch.position.set(-width * 0.08, -height * 0.16, -depth / 2 - 0.00012);
    patch.rotation.z = 0.18;
    phone.add(patch);
  }
  return phone;
}

// ---------------------------------------------------------------- the drink

/** The can everyone has by their right hand (metres): what the hand goes round. */
export const CAN = { radius: 0.0265, height: 0.135, grip: 0.064, slope: 0 };

/** The stripe on each character's can; anybody else gets `default`. */
const CAN_INKS: Record<string, string> = {
  default: '#5e9cff',
  lao_zhou: '#b8894a',
  vivian: '#9fb4d8',
  a_jie: '#5e9cff',
  wang_jie: '#a86a6a',
  xiao_tang: '#7fb7c9',
  tony: '#c3c9d4',
  qiang_ge: '#c98a3a',
  keke: '#8f86c8',
};
const canLabels = new Map<string, THREE.Texture>();

function canLabel(ink: string): THREE.Texture {
  let texture = canLabels.get(ink);
  if (!texture) {
    texture = canvasTexture(512, 384, (c) => {
      c.fillStyle = '#14171d';
      c.fillRect(0, 0, 512, 384);
      // twice round the can, so that one of them is always in sight
      for (const x of [0, 256]) {
        c.fillStyle = ink;
        c.fillRect(x + 28, 40, 10, 304);
        label(c, '续', x + 140, 112, 118, '#e6e9ee');
        label(c, '命', x + 140, 232, 118, '#e6e9ee');
        c.fillStyle = 'rgba(230, 233, 238, 0.5)';
        c.fillRect(x + 82, 306, 116, 3);
        label(c, '能量饮料 250 ml', x + 140, 328, 17, 'rgba(230, 233, 238, 0.75)', 'center', '');
        label(c, '一罐顶到天亮', x + 140, 352, 15, 'rgba(230, 233, 238, 0.5)', 'center', '');
      }
    });
    texture.wrapS = THREE.RepeatWrapping;
    canLabels.set(ink, texture);
  }
  return texture;
}

let canBody: THREE.BufferGeometry | null = null;
let canMetal: THREE.BufferGeometry | null = null;
const aluminium = new THREE.MeshStandardMaterial({ color: 0x9ba1aa, roughness: 0.34, metalness: 0.85 });

/** A slim can standing on its own origin, y up. */
export function createCan(character: string): THREE.Group {
  const { radius: r, height: h } = CAN;
  canBody ??= new THREE.CylinderGeometry(r, r, h - 0.022, 28, 1, true).translate(0, (h - 0.022) / 2 + 0.007, 0);
  // foot, shoulder, rim and the sunk lid with its ring; between foot and shoulder the metal runs half a millimetre inside the
  // label, out of sight: at the label's own radius the two fought over every pixel and the can flickered in stripes
  canMetal ??= new THREE.LatheGeometry(
    [
      [0, 0.003], [0.018, 0.003], [0.0205, 0], [0.0225, 0], [r, 0.007], [r, 0.0071], [r - 0.0005, 0.0072], [r - 0.0005, h - 0.0152], [r, h - 0.0151], [r, h - 0.015], [0.0242, h - 0.004], [0.0248, h - 0.001], [0.0242, h], [0.0232, h - 0.0008], [0.0222, h - 0.005], [0, h - 0.0045],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
    28,
  );
  const can = new THREE.Group();
  const body = new THREE.Mesh(canBody, new THREE.MeshStandardMaterial({ map: canLabel(CAN_INKS[character] ?? CAN_INKS.default), roughness: 0.42, metalness: 0.35 }));
  const metal = new THREE.Mesh(canMetal, aluminium);
  const tab = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.0012, 0.017), aluminium);
  tab.position.set(0, h - 0.0035, 0.004);
  body.castShadow = metal.castShadow = true;
  body.receiveShadow = true;
  can.add(body, metal, tab);
  can.name = 'can';
  return can;
}

// ---------------------------------------------------------------- dice

/** The dice cup, mouth down on its tray (metres): `mouth` and `crown` its outer radii at the mouth and at the top. */
export const CUP = { mouth: 0.05, crown: 0.0415, height: 0.092, wall: 0.0032, grip: 0.05, tray: 0.0555, floor: 0.0042 };
/** The edge of a die (metres), and where five of them lie on the tray (from its middle; each is turned a little by itself). */
export const DIE = 0.0172;
export const DICE_SPOTS: readonly [number, number, number][] = [
  [0.001, 0.0005, 0.3],
  [0.0205, 0.0165, 1.1],
  [-0.0185, 0.0185, -0.5],
  [-0.02, -0.0175, 0.75],
  [0.0175, -0.02, -0.25],
];

let cupParts: { body: THREE.BufferGeometry; ring: THREE.BufferGeometry; tag: THREE.BufferGeometry; tray: THREE.BufferGeometry; cloth: THREE.BufferGeometry } | null = null;
const cupMaterials = {
  body: new THREE.MeshStandardMaterial({ color: 0x23262c, roughness: 0.62, metalness: 0.05, side: THREE.DoubleSide }),
  ring: new THREE.MeshStandardMaterial({ color: 0x8b929d, roughness: 0.32, metalness: 0.8 }),
  cloth: new THREE.MeshStandardMaterial({ color: 0x2b333e, roughness: 0.95, metalness: 0 }),
};
let assetTag: THREE.Texture | null = null;

/**
 * A dice cup with its tray. The cup's origin is the middle of its mouth, y up through its crown; the tray's is the
 * middle of its underside. Nothing shows through either.
 */
export function createDiceCup(): { cup: THREE.Group; tray: THREE.Group } {
  const { mouth, crown, height, wall, tray, floor } = CUP;
  const at = (y: number): number => mouth + ((crown - mouth) * y) / height;
  if (!cupParts) {
    const outside: [number, number][] = [
      [mouth - wall, 0.0002], [mouth, 0.0002], [at(0.026), 0.026], [at(0.026) - 0.0009, 0.0268], [at(0.029) - 0.0009, 0.029], [at(0.03), 0.0298], [at(0.074), 0.074], [at(0.074) - 0.0009, 0.0748], [at(0.077) - 0.0009, 0.077], [at(0.078), 0.0778], [at(height - 0.005), height - 0.005], [crown - 0.0045, height], [0, height],
    ];
    const inside: [number, number][] = [
      [0, height - wall], [crown - wall - 0.004, height - wall], [crown - wall, height - wall - 0.004], [mouth - wall, 0.0002],
    ];
    const lathe = (points: [number, number][]) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), 40);
    cupParts = {
      body: lathe([...inside, ...outside]),
      ring: lathe([[mouth - wall, 0], [mouth + 0.0006, 0], [mouth + 0.0006, 0.0034], [mouth - 0.0002, 0.004]]),
      // the company's own tag, on the side that faces the player
      tag: new THREE.CylinderGeometry(at(0.062) + 0.0002, at(0.041) + 0.0002, 0.021, 12, 1, true, Math.PI - 0.36, 0.72).translate(0, 0.0515, 0),
      tray: lathe([[0, 0], [tray - 0.002, 0], [tray, 0.0016], [tray, floor + 0.0004], [tray - 0.0012, floor + 0.0012], [mouth + 0.0016, floor + 0.0012], [mouth + 0.0012, floor]]),
      cloth: new THREE.CircleGeometry(mouth + 0.0014, 36).rotateX(-Math.PI / 2).translate(0, floor, 0),
    };
  }
  assetTag ??= canvasTexture(256, 160, (c) => {
    c.fillStyle = '#c9ccd2';
    c.fillRect(0, 0, 256, 160);
    label(c, '固定资产', 128, 38, 38, '#1b1e24');
    c.fillStyle = '#1b1e24';
    for (let i = 0, x = 26; x < 230; i += 1) {
      const w = [3, 6, 2, 4, 8, 3, 5][i % 7];
      c.fillRect(x, 66, w, 48);
      x += w + [3, 5, 4, 2][i % 4];
    }
    label(c, '行政部 0417', 128, 136, 26, '#1b1e24', 'center', '');
  });
  const cup = new THREE.Group();
  const body = new THREE.Mesh(cupParts.body, cupMaterials.body);
  body.castShadow = body.receiveShadow = true;
  const ring = new THREE.Mesh(cupParts.ring, cupMaterials.ring);
  const tag = new THREE.Mesh(cupParts.tag, new THREE.MeshStandardMaterial({ map: assetTag, roughness: 0.6 }));
  cup.add(body, ring, tag);
  cup.name = 'dice cup';
  const dish = new THREE.Group();
  const base = new THREE.Mesh(cupParts.tray, cupMaterials.body);
  const cloth = new THREE.Mesh(cupParts.cloth, cupMaterials.cloth);
  base.castShadow = true;
  base.receiveShadow = cloth.receiveShadow = true;
  dish.add(base, cloth);
  dish.name = 'dice tray';
  return { cup, tray: dish };
}

/** Where the pips of each number are, on a 3 by 3 grid. */
const PIPS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};

/** Draw a die's face into a square of `size` at x, y (its middle): the interface and the plate use it as well. */
export function drawDie(c: Ctx, value: number, x: number, y: number, size: number, paper: string, ink: string, wild = ink): void {
  c.fillStyle = paper;
  roundRect(c, x - size / 2, y - size / 2, size, size, size * 0.18);
  c.fill();
  for (const [px, py] of PIPS[value] ?? []) {
    c.fillStyle = value === 1 ? wild : ink;
    c.beginPath();
    c.arc(x + px * size * 0.26, y + py * size * 0.26, size * (value === 1 ? 0.17 : 0.105), 0, Math.PI * 2);
    c.fill();
  }
}

/** Which number is on which side: +x, -x, +y, -y, +z, -z (opposite sides make seven). */
const SIDES = [2, 5, 1, 6, 3, 4];
let dieGeometry: THREE.BufferGeometry | null = null;
let dieMaterials: Record<'plain' | 'lit' | 'dim' | 'blank', THREE.MeshStandardMaterial> | null = null;

function dieParts(): { geometry: THREE.BufferGeometry; materials: NonNullable<typeof dieMaterials> } {
  if (!dieGeometry) {
    const steps = 6;
    const geometry = new THREE.BoxGeometry(DIE, DIE, DIE, steps, steps, steps);
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const uv = geometry.getAttribute('uv');
    const half = DIE / 2;
    const soft = DIE * 0.17;
    const point = new THREE.Vector3();
    const core = new THREE.Vector3();
    const perSide = (steps + 1) * (steps + 1);
    for (let i = 0; i < position.count; i += 1) {
      point.fromBufferAttribute(position, i);
      core.copy(point).clampScalar(-(half - soft), half - soft);
      point.sub(core);
      if (point.lengthSq() > 0) point.normalize();
      normal.setXYZ(i, point.x, point.y, point.z);
      point.multiplyScalar(soft).add(core);
      position.setXYZ(i, point.x, point.y, point.z);
      const side = Math.floor(i / perSide);
      uv.setXY(i, ((side % 3) + 0.02 + uv.getX(i) * 0.96) / 3, ((side < 3 ? 1 : 0) + 0.02 + uv.getY(i) * 0.96) / 2);
    }
    geometry.clearGroups();
    dieGeometry = geometry;
  }
  if (!dieMaterials) {
    const map = canvasTexture(768, 512, (c) => {
      c.fillStyle = '#cfc7b6';
      c.fillRect(0, 0, 768, 512);
      SIDES.forEach((value, side) => drawDie(c, value, (side % 3) * 256 + 128, (side < 3 ? 0 : 256) + 128, 250, '#cfc7b6', '#121317', '#7d1a1d'));
    });
    dieMaterials = {
      plain: new THREE.MeshStandardMaterial({ map, roughness: 0.38 }),
      // one that counts, and one that does not, when the cups are off
      lit: new THREE.MeshStandardMaterial({ map, roughness: 0.38, emissive: 0xdfe9ff, emissiveMap: map, emissiveIntensity: 0.42 }),
      dim: new THREE.MeshStandardMaterial({ map, roughness: 0.5, color: 0x50555f }),
      // under somebody else's cup: that there are dice can be seen, what they show cannot
      blank: new THREE.MeshStandardMaterial({ roughness: 0.5, color: 0x5f5a50 }),
    };
  }
  return { geometry: dieGeometry, materials: dieMaterials };
}

/** A die lying with `value` up, turned `yaw`; its origin is its middle. */
export function createDie(): THREE.Mesh {
  const { geometry, materials } = dieParts();
  const die = new THREE.Mesh(geometry, materials.plain);
  die.castShadow = die.receiveShadow = true;
  die.name = 'die';
  return die;
}

const _up = new THREE.Vector3(0, 1, 0);
const _side = new THREE.Vector3();
const _spin = new THREE.Quaternion();

export function turnDie(die: THREE.Object3D, value: number, yaw: number): void {
  const side = SIDES.indexOf(value);
  _side.set(side === 0 ? 1 : side === 1 ? -1 : 0, side === 2 ? 1 : side === 3 ? -1 : 0, side === 4 ? 1 : side === 5 ? -1 : 0);
  if (side === 3) die.quaternion.set(1, 0, 0, 0);
  else die.quaternion.setFromUnitVectors(_side, _up);
  die.quaternion.premultiply(_spin.setFromAxisAngle(_up, yaw));
  die.userData.value = value;
}

export function markDie(die: THREE.Mesh, mark: 'plain' | 'lit' | 'dim' | 'blank'): void {
  die.material = dieParts().materials[mark];
}

// ---------------------------------------------------------------- the bid plate

/** What the plate in the middle of the table says. */
export interface PlateText {
  /** the large line: a number, and the face it is about (0: none) */
  number: string;
  unit: string;
  face: number;
  /** the small line under it */
  note: string;
  tone?: 'plain' | 'quiet' | 'alert';
}

/** Metres: length along x, depth along z at the foot, height. */
export const PLATE = { width: 0.2, depth: 0.1, height: 0.062 };

/**
 * The bid plate: a low two-sided desk display, like the ones outside meeting rooms, in the middle of the table. Both
 * of its screens say the same, one to the player (-z) and one across.
 */
export function createBidPlate(): { object: THREE.Group; write(text: PlateText): void } {
  const { width, depth, height } = PLATE;
  const foot = depth / 2;
  const crest = 0.007;
  const outline = new THREE.Shape([
    new THREE.Vector2(-foot, 0), new THREE.Vector2(foot, 0), new THREE.Vector2(foot - 0.001, 0.004), new THREE.Vector2(crest, height), new THREE.Vector2(-crest, height), new THREE.Vector2(-foot + 0.001, 0.004),
  ]);
  const body = new THREE.Mesh(new THREE.ExtrudeGeometry(outline, { depth: width, bevelEnabled: false }).translate(0, 0, -width / 2).rotateY(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1a1d23, roughness: 0.5, metalness: 0.4 }));
  body.castShadow = body.receiveShadow = true;
  const object = new THREE.Group();
  object.name = 'bid plate';
  object.add(body);

  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 288;
  const c = canvas.getContext('2d', KEPT)!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const slant = Math.hypot(foot - 0.001 - crest, height - 0.004);
  const screenGeometry = new THREE.PlaneGeometry(width - 0.01, slant - 0.007);
  const screenMaterial = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, color: new THREE.Color().setScalar(0.86) });
  const lean = Math.atan2(foot - 0.001 - crest, height - 0.004);
  for (const side of [-1, 1]) {
    const screen = new THREE.Mesh(screenGeometry, screenMaterial);
    screen.rotation.set(-lean, side < 0 ? Math.PI : 0, 0, 'YXZ');
    const out = new THREE.Vector3(0, Math.sin(lean), side * Math.cos(lean)).multiplyScalar(0.0006);
    screen.position.set(0, (height + 0.004) / 2, (side * (foot - 0.001 + crest)) / 2).add(out);
    object.add(screen);
  }

  let told = '';
  const write = (text: PlateText): void => {
    const key = JSON.stringify(text);
    if (key === told) return;
    told = key;
    const ink = text.tone === 'alert' ? '#ff6a6f' : text.tone === 'quiet' ? '#6f7a8c' : '#e6ebf2';
    c.fillStyle = '#080b10';
    c.fillRect(0, 0, 768, 288);
    c.strokeStyle = 'rgba(214, 226, 244, 0.14)';
    c.lineWidth = 2;
    c.strokeRect(9, 9, 750, 270);
    // number, unit and die in one row about the middle
    c.font = lettering(176, 'bold');
    const numberWidth = text.number ? c.measureText(text.number).width : 0;
    c.font = lettering(64, 'bold');
    const unitWidth = text.unit ? c.measureText(text.unit).width + 18 : 0;
    const dieWidth = text.face ? 150 + 34 : 0;
    let x = 384 - (numberWidth + unitWidth + dieWidth) / 2;
    if (text.number) label(c, text.number, x, 112, 176, ink, 'left');
    x += numberWidth;
    if (text.unit) label(c, text.unit, x + 18, 140, 64, ink, 'left');
    x += unitWidth;
    if (text.face) drawDie(c, text.face, x + 34 + 75, 112, 150, '#d6dde8', '#0b0e13', '#b3262b');
    label(c, text.note, 384, 240, 46, text.tone === 'alert' ? '#ff8a8e' : '#98a3b5');
    texture.needsUpdate = true;
  };
  write({ number: '', unit: '等人开叫', face: 0, note: '', tone: 'quiet' });
  return { object, write };
}
