/**
 * The interface's small icons: 24 px grid, 1.5 px line, square ends, drawn in the text colour.
 * Kept as strings so plain DOM and React (`dangerouslySetInnerHTML`, or a copy as JSX) can both use them.
 */
const PATHS = {
  /** cards held up in a fan */
  cardsUp:
    '<rect x="4.2" y="6" width="8.6" height="12.4" rx="0.8" transform="rotate(-13 8.5 12.2)"/>' +
    '<rect x="10.6" y="5.6" width="8.6" height="12.4" rx="0.8" transform="rotate(11 14.9 11.8)"/>',
  /** the cards in a row along the bottom of the screen (the flat hand) */
  handFlat: '<path d="M8.5 17H4V8h4.5M12.5 17h-4V6.5h4"/><rect x="12.5" y="5" width="7" height="12" rx="0.8"/><path d="M3.5 20.5h17"/>',
  /** cards put face down on the table */
  cardsDown: '<path d="M3.5 15.5 9 10.5h11.5L15 15.5z"/><path d="M3.5 18.5H15l5.5-5"/><path d="M12 3v4.5M9.8 5.6 12 7.8l2.2-2.2"/>',
  /** one card leaving the hand */
  play: '<rect x="4.4" y="8.2" width="8.6" height="12.4" rx="0.8" transform="rotate(-10 8.7 14.4)"/><path d="M14 10 20 4M15.4 4H20v4.6"/>',
  /** calling a play into question: the flat of the hand coming down on the table */
  challenge: '<path d="M3 20.5h18"/><path d="M20.5 9.5 14 14.5H5.2a1.5 1.5 0 0 0 0 3H15.5l5.5-4.2"/><path d="M6.5 8v3M10 5.5v5.5"/>',
  /** the phone on the table */
  phone: '<rect x="7" y="3.5" width="10" height="17" rx="1.2"/><path d="M10.5 17.5h3"/>',
  /** drag to look: a point and the four ways it can go */
  look:
    '<path d="M6.2 9.4 3.6 12l2.6 2.6M17.8 9.4l2.6 2.6-2.6 2.6M9.4 6.2 12 3.6l2.6 2.6M9.4 17.8l2.6 2.6 2.6-2.6"/>' +
    '<rect class="xb-icon-dot" x="10" y="10" width="4" height="4" fill="currentColor" stroke="none"/>',
  /** a mouse with its left button held */
  mouse:
    '<rect x="6.5" y="3.5" width="11" height="17" rx="5.5"/><path d="M12 3.5v6.5M6.5 10h11"/>' +
    '<path d="M12 4.2A4.8 4.8 0 0 0 7.2 9v.3H12z" fill="currentColor" stroke="none"/>',
  /** one of the people at the table */
  person: '<circle cx="12" cy="8" r="3.6"/><path d="M4.8 20.2v-1.4a5 5 0 0 1 5-5h4.4a5 5 0 0 1 5 5v1.4"/>',
  /** a cup tipped back over its dice, and put down on them */
  cupUp: '<path d="M8.2 4.2 17.8 7.6 13.4 16.4 3.4 12.6z"/><rect x="10.4" y="17" width="3.8" height="3.8" rx="0.6"/><path d="M16.8 20.8h4M3 20.8h4.6"/>',
  cupDown: '<path d="M8 5h8l1.8 12.5H6.2z"/><path d="M3 20.5h18"/>',
  /** saying a higher number: a die, and up */
  bid: '<rect x="3.8" y="9" width="11" height="11" rx="1.6"/><path d="M7 12.2h.01M11.6 16.8h.01M9.3 14.5h.01" stroke-width="2.4"/><path d="M18.4 15V4.5M15.4 7.4l3-3 3 3"/>',
  /** every cup up */
  open: '<path d="M5.5 11.5 7 4h10l1.5 7.5z"/><rect x="5" y="16.2" width="4" height="4" rx="0.6"/><rect x="15" y="16.2" width="4" height="4" rx="0.6"/><path d="M12 14v2.2M12 19.4v.8"/>',
  /** exactly that many */
  exact: '<circle cx="12" cy="12" r="7.6"/><circle cx="12" cy="12" r="2.4"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  /** what lies or is held by someone, as numbers beside it */
  can: '<path d="M8.2 4.5h7.6l1.2 2v11l-1.2 2H8.2l-1.2-2v-11z"/><path d="M7 7.5h10M7 16.5h10"/>',
  cards: '<rect x="4.6" y="6.6" width="9" height="13" rx="0.8"/><path d="M8.4 6.4V4h11v13h-5.6"/>',
  pile: '<path d="M4 13.2 12 9l8 4.2-8 4.2z"/><path d="M4 16.6 12 20.8l8-4.2"/><path d="M12 3v3.4"/>',
  /** the corner's panel */
  menu: '<path d="M4.5 7h15M4.5 12h15M4.5 17h15"/>',
  soundOn: '<path d="M4 9.5h3.6L12 5.5v13l-4.4-4H4z"/><path d="M15.4 9.2a4 4 0 0 1 0 5.6M17.8 6.6a7.6 7.6 0 0 1 0 10.8"/>',
  soundOff: '<path d="M4 9.5h3.6L12 5.5v13l-4.4-4H4z"/><path d="M15.6 9.6l4.8 4.8M20.4 9.6l-4.8 4.8"/>',
  // (how loud they speak, to be read from the picture alone: a small screen has no room for the word)
  voice0: '<circle cx="8" cy="8.4" r="3.4"/><path d="M2 20v-1.2a4.6 4.6 0 0 1 4.6-4.6h2.8a4.6 4.6 0 0 1 4.6 4.6V20"/><path d="M16 6.4l4.4 4.4M20.4 6.4L16 10.8"/>',
  voice1: '<circle cx="8" cy="8.4" r="3.4"/><path d="M2 20v-1.2a4.6 4.6 0 0 1 4.6-4.6h2.8a4.6 4.6 0 0 1 4.6 4.6V20"/><path d="M14.6 6.6a3.2 3.2 0 0 1 0 3.8"/>',
  voice2: '<circle cx="8" cy="8.4" r="3.4"/><path d="M2 20v-1.2a4.6 4.6 0 0 1 4.6-4.6h2.8a4.6 4.6 0 0 1 4.6 4.6V20"/><path d="M14.6 6.6a3.2 3.2 0 0 1 0 3.8M17.2 4.7a6.2 6.2 0 0 1 0 7.6"/>',
  voice3: '<circle cx="8" cy="8.4" r="3.4"/><path d="M2 20v-1.2a4.6 4.6 0 0 1 4.6-4.6h2.8a4.6 4.6 0 0 1 4.6 4.6V20"/><path d="M14.6 6.6a3.2 3.2 0 0 1 0 3.8M17.2 4.7a6.2 6.2 0 0 1 0 7.6M19.8 2.8a9.4 9.4 0 0 1 0 11.4"/>',
  picture: '<rect x="3.6" y="4.5" width="16.8" height="11.6" rx="0.8"/><path d="M12 16.2v3.3M8.4 19.5h7.2"/><path d="M6.8 13h2.6v-2.4H12V8.2h2.6"/>',
  screenFull: '<path d="M9 4.5H4.5V9M15 4.5h4.5V9M9 19.5H4.5V15M15 19.5h4.5V15"/>',
  screenSmall: '<path d="M4.5 9H9V4.5M19.5 9H15V4.5M4.5 15H9v4.5M19.5 15H15v4.5"/>',
  leave: '<path d="M13.5 4H5v16h8.5"/><path d="M10.5 12h9.5M16.8 8.4 20.4 12l-3.6 3.6"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="0.8"/><path d="M15.5 8.3V4.5h-11v11h3.8"/>',
  done: '<path d="M5 12.6l4.6 4.6L19.4 7.4"/>',
  invite: '<circle cx="9.5" cy="8.4" r="3.4"/><path d="M3 20v-1.2a4.6 4.6 0 0 1 4.6-4.6h3.8a4.6 4.6 0 0 1 4.6 4.6V20"/><path d="M18.6 6.4v6M15.6 9.4h6"/>',
  signal: '<path d="M4.5 19v-2.6M9.5 19v-6M14.5 19V9M19.5 19V5"/>',
  again: '<path d="M19 12a7 7 0 1 1-2.2-5.1"/><path d="M19.4 3.4v4h-4"/>',
  people: '<circle cx="8.6" cy="8.6" r="3"/><circle cx="16.4" cy="9.4" r="2.4"/><path d="M3 19.4v-1a4.2 4.2 0 0 1 4.2-4.2H10a4.2 4.2 0 0 1 4.2 4.2v1"/><path d="M16.4 14.4h.8a3.8 3.8 0 0 1 3.8 3.8v1.2"/>',
  /** saying something */
  chat: '<path d="M4 5h16v11.5h-9L6.8 20v-3.5H4z"/>',
  send: '<path d="M4 12h15M13.4 6.4 19 12l-5.6 5.6"/>',
  /** what can be answered without words (the wire has a small set of characters for them, see game/reactions.ts) */
  sweat: '<circle cx="10.6" cy="13.2" r="7.2"/><path d="M8 12.2h.01M13 12.2h.01" stroke-width="2.4"/><path d="M8 16.6h5"/><path d="M19.2 3c1.4 1.8 1.9 2.8 1.9 3.7a1.9 1.9 0 0 1-3.8 0c0-.9.5-1.9 1.9-3.7z"/>',
  mask: '<path d="M4.5 5c5 1.6 10 1.6 15 0v6.8c0 4.5-3.2 7.6-7.5 8.7-4.3-1.1-7.5-4.2-7.5-8.7z"/><path d="M7.8 10.6c.9-.9 2.1-.9 3 0M13.2 10.6c.9-.9 2.1-.9 3 0M8.4 14.2c2 2.4 5.2 2.4 7.2 0"/>',
  skull: '<path d="M12 3.6c-4.6 0-7.8 3.1-7.8 7.4 0 2.5 1.1 4.3 2.9 5.4v3.8h9.8v-3.8c1.8-1.1 2.9-2.9 2.9-5.4 0-4.3-3.2-7.4-7.8-7.4z"/><circle cx="8.8" cy="11.2" r="1.7"/><circle cx="15.2" cy="11.2" r="1.7"/><path d="M12 14.4v1.2M10.2 20v-2.2M13.8 20v-2.2"/>',
  flame: '<path d="M12.4 3.2c.4 3.6 5.6 5.4 5.6 10.9a6 6 0 0 1-12 0c0-2.4 1.1-4 2.5-5.3.2 1.7.9 2.6 1.9 3 .6-3.2.1-5.8 2-8.6z"/><path d="M12 20c-1.5 0-2.5-1.1-2.5-2.5 0-1.5 1.2-2.2 2.5-3.8 1.3 1.6 2.5 2.3 2.5 3.8 0 1.4-1 2.5-2.5 2.5z"/>',
  eyes: '<ellipse cx="7.4" cy="12" rx="3.8" ry="5.6"/><ellipse cx="16.6" cy="12" rx="3.8" ry="5.6"/><path d="M8.6 13h.01M17.8 13h.01" stroke-width="3"/>',
  laptop: '<rect x="5.4" y="5" width="13.2" height="9.6" rx="0.8"/><path d="M5 14.8h14l2 4H3z"/>',
  coffee: '<path d="M6.6 8.6h10.8l-1.2 11.9H7.8z"/><path d="M5.4 8.6V6h13.2v2.6M7.1 13h9.8"/>',
  plead: '<path d="M12 4.6V19M12 4.6c-1.3 0-1.9.9-2.1 2L8.7 13l-3.6 3.8 3.4 3.4L12 17.4M12 4.6c1.3 0 1.9.9 2.1 2l1.2 6.4 3.6 3.8-3.4 3.4L12 17.4"/>',
  nod: '<circle cx="9.4" cy="8.6" r="3.8"/><path d="M3 20v-1a4.4 4.4 0 0 1 4.4-4.4h4a4.4 4.4 0 0 1 4.4 4.4v1"/><path d="M19 4.4v8M16.8 10.4 19 12.6l2.2-2.2"/>',
  shake: '<circle cx="12" cy="8.6" r="3.8"/><path d="M5 20v-1a4.4 4.4 0 0 1 4.4-4.4h5.2A4.4 4.4 0 0 1 19 19v1"/><path d="M5.2 6.2 2.9 8.6l2.3 2.4M18.8 6.2l2.3 2.4-2.3 2.4"/>',
  stare: '<path d="M3 12c2.4-4 5.4-6 9-6s6.6 2 9 6c-2.4 4-5.4 6-9 6s-6.6-2-9-6z"/><circle cx="12" cy="12" r="2.8"/>',
  /** a word of help: a note stuck to the screen */
  tips: '<path d="M4.5 4.5h15v10l-5 5h-10z"/><path d="M14.5 19.5v-5h5"/><path d="M8 9h8M8 12.4h4.6"/>',
  shrug: '<circle cx="12" cy="6.8" r="3.2"/><path d="M8.6 20v-6.6h6.8V20"/><path d="M8.6 14.4H4.6v-4M15.4 14.4h4v-4M2.8 10.2h3.6M17.6 10.2h3.6"/>',
  /** the item mode (道具赛): something held, and the ten things it can be */
  item: '<path d="M4 9.5h16V20H4z"/><path d="M6 9.5 7.8 5h8.4L18 9.5M10 13.5h4"/>',
  fruit: '<path d="M12 8.2c-1.8-1.5-7-1.5-7 3.9 0 4.6 3.4 8.2 7 8.2s7-3.6 7-8.2c0-5.4-5.2-5.4-7-3.9z"/><path d="M12 8.2V5c0-1.2.8-2 2.4-2"/><path d="M8.6 14c0-1.3 1.1-2 2-1.6s.8 1.7-.2 1.9M13.6 16.6c0-1.3 1.1-2 2-1.6s.8 1.7-.2 1.9"/>',
  tissue: '<ellipse cx="9.6" cy="8" rx="5.6" ry="3.6"/><path d="M4 8v8c0 2 2.5 3.6 5.6 3.6s5.6-1.6 5.6-3.6V8"/><path d="M15.2 11.5H20v9l-1.6-1.2-1.6 1.2-1.6-1.2"/><ellipse cx="9.6" cy="8" rx="1.6" ry="1"/>',
  pot: '<path d="M3 11h18"/><path d="M4.6 11c0 5 3.2 8.6 7.4 8.6s7.4-3.6 7.4-8.6"/><path d="M8.4 7.8V5.4M12 7.8V4M15.6 7.8V5.4"/>',
  jammer: '<path d="M5 19.5h14"/><path d="M12 19.5V11"/><path d="M8.4 14a5 5 0 0 1 0-6.8M15.6 14a5 5 0 0 0 0-6.8M5.8 16.4a8.4 8.4 0 0 1 0-11.6M18.2 16.4a8.4 8.4 0 0 0 0-11.6"/><path d="M4 21 20 3"/>',
  stamp: '<path d="M9.4 13.4c0-2.4-1.4-3.4-1.4-5.6a4 4 0 0 1 8 0c0 2.2-1.4 3.2-1.4 5.6"/><path d="M5.4 13.4h13.2v3.8H5.4z"/><path d="M5.4 20.4h13.2"/>',
  change: '<path d="M5.5 3.5h9l4 4v13h-13z"/><path d="M14.5 3.5v4h4"/><path d="M8.6 12.2h6.6M13.2 10.2l2 2-2 2M15.4 16.6H8.8M10.8 14.6l-2 2 2 2"/>',
  shredder: '<path d="M7.5 10V3.5h9V10"/><path d="M3.5 10h17v3.6h-17z"/><path d="M6.6 16.4v4M10.2 16.4v3M13.8 16.4v4.4M17.4 16.4v3"/>',
  bossCall: '<path d="M6 4h3.6l1.4 4-2 1.6a10 10 0 0 0 5.4 5.4l1.6-2 4 1.4V18c0 1.2-.9 2-2 2A14.6 14.6 0 0 1 4 6c0-1.1.8-2 2-2z"/><path d="M14.4 7.6a3.2 3.2 0 0 1 2 2M15.4 4a7 7 0 0 1 4.6 4.6"/>',
  chair: '<path d="M8 3.5h8v8H8zM6 14.5h12M12 14.5v3.6M7.4 20.6 12 18.1l4.6 2.5"/>',
  urge: '<path d="M12 4a5.4 5.4 0 0 1 5.4 5.4v4.8l1.8 2.6H4.8l1.8-2.6V9.4A5.4 5.4 0 0 1 12 4z"/><path d="M10 19.6h4M12 7.6v3.8M12 13.8h.01"/>',
} as const;

export type IconName = keyof typeof PATHS;

/** The SVG markup of an icon. */
export function iconSvg(name: IconName): string {
  return `<svg class="xb-icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" focusable="false">${PATHS[name]}</svg>`;
}
