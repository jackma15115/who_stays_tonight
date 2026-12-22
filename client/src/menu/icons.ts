import { iconSvg, type IconName } from '../stage/hud/icons.ts';

/** The menus' own icons, drawn like the kit's (client/src/stage/hud/icons.ts): 24 px grid, 1.5 px line, square ends. */
const OWN = {
  /** going in: a card on the reader by the door */
  clockIn: '<rect x="4" y="8.6" width="10.4" height="7.4" rx="0.8" transform="rotate(-12 9.2 12.3)"/><path d="M6.6 13.6l4-.9"/><path d="M17 7.6a6.4 6.4 0 0 1 0 8.8M19.6 5a10 10 0 0 1 0 14"/>',
  /** the locker room */
  hanger: '<path d="M12 9.4V8.2a2.2 2.2 0 1 0-2.2-2.2"/><path d="M12 9.4 21 16.8v1.7H3v-1.7z"/>',
  /** the ranking */
  ranks: '<path d="M3.5 20.5h17"/><path d="M4.6 20.5v-6h4.8M9.4 20.5V8.4h5.2v12.1M14.6 12h4.8v8.5"/><path d="M12 3v2.6"/>',
  /** the attendance record: a time card with its punches */
  timecard: '<rect x="5.5" y="3.5" width="13" height="17" rx="0.8"/><path d="M8.6 7.4h6.8M8.6 11.4h2.6M8.6 14.4h2.6M8.6 17.4h2.6M14.4 11.4h1M14.4 17.4h1"/>',
  /** the address book */
  contacts: '<rect x="6" y="3.5" width="13" height="17" rx="0.8"/><path d="M3.6 7.4H6M3.6 12H6M3.6 16.6H6"/><circle cx="12.5" cy="9.8" r="2.1"/><path d="M8.9 16.4v-.6a2.6 2.6 0 0 1 2.6-2.6h2a2.6 2.6 0 0 1 2.6 2.6v.6"/>',
  /** the handbook */
  handbook: '<path d="M5 5.2A2.2 2.2 0 0 1 7.2 3H19v14.4H7.2A2.2 2.2 0 0 0 5 19.6z"/><path d="M5 19.6A1.9 1.9 0 0 0 7 21h12v-3.6"/><path d="M9.4 7.4h5.8M9.4 10.6h5.8"/>',
  /** something that has to be paid for first */
  locked: '<rect x="5" y="10.5" width="14" height="9.5" rx="0.8"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14v2.6"/>',
  back: '<path d="M20 12H5M10.6 6.4 5 12l5.6 5.6"/>',
  ahead: '<path d="M4 12h15M13.4 6.4 19 12l-5.6 5.6"/>',
  language: '<circle cx="12" cy="12" r="8.4"/><path d="M3.6 12h16.8M12 3.6c2.6 2.4 3.8 5.2 3.8 8.4S14.6 18 12 20.4C9.4 18 8.2 15.2 8.2 12S9.4 6 12 3.6z"/>',
  /** the five modes: a hand of cards, the one urgent card, the short round, the dice, the box of things from the desk */
  classic:
    '<rect x="4.2" y="6" width="8.6" height="12.4" rx="0.8" transform="rotate(-13 8.5 12.2)"/><rect x="10.6" y="5.6" width="8.6" height="12.4" rx="0.8" transform="rotate(11 14.9 11.8)"/>',
  devil: '<rect x="6.6" y="3.5" width="10.8" height="17" rx="0.8"/><path d="M12 7.6v6M12 16.4v.4"/>',
  chaos: '<circle cx="12" cy="13.4" r="7"/><path d="M12 13.4V9.2M9.6 3h4.8M17.4 6.8l1.6-1.6"/>',
  dice: '<rect x="3.6" y="10.4" width="9.6" height="9.6" rx="1"/><path d="M12.4 7.4 15 4l5.6 4.3-5.4 7"/><path d="M6.6 13.4h.01M10.2 17h.01M16 8.6h.01" stroke-width="2.4"/>',
  perks: '<path d="M4 10.4h16v9.4H4z"/><path d="M4 10.4 2.6 6.6M20 10.4l1.4-3.8M9.6 13.8h4.8"/><path d="M7.4 10.4V5.6h3.8v4.8M13.4 10.4l1.2-6.2 3 .6-1 5.6"/>',
  /** past the rest of it */
  skip: '<path d="M5.6 6l6 6-6 6M12.6 6l6 6-6 6"/>',
  keyboard: '<rect x="3" y="6.5" width="18" height="11" rx="0.8"/><path d="M6.6 10.2h.01M10.2 10.2h.01M13.8 10.2h.01M17.4 10.2h.01M8.4 14h7.2" />',
  finger: '<path d="M9.4 13.6V5.4a1.6 1.6 0 0 1 3.2 0v5.8l4.6 1.1a2 2 0 0 1 1.5 2.2l-.8 6H9.6l-3.8-5.6a1.5 1.5 0 0 1 2.3-1.9z"/>',
  computer: '<rect x="4" y="4.5" width="16" height="11.5" rx="0.8"/><path d="M12 16v4M8.4 20h7.2M9 8.8v2.4M15 8.8v2.4"/>',
} as const;

export type MenuIcon = keyof typeof OWN | IconName;

const isOwn = (name: MenuIcon): name is keyof typeof OWN => name in OWN;

export function menuIconSvg(name: MenuIcon): string {
  if (!isOwn(name)) return iconSvg(name);
  return `<svg class="xb-icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" focusable="false">${OWN[name]}</svg>`;
}
