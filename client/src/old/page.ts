/** The old game's own tab picture, name and web fonts. (index.html carries the new game's.) */
const ICON =
  "%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 48 48'%3E%3Cpolygon points='14,2 34,2 46,14 46,34 34,46 14,46 2,34 2,14' fill='%23090807' stroke='%23f0a830' stroke-width='2.5'/%3E%3Crect x='16' y='13' width='15' height='21' transform='rotate(-11 23.5 23.5)' fill='%23181411' stroke='%23c8963e' stroke-width='1.6'/%3E%3Cline x1='24' y1='24' x2='32' y2='18' stroke='%23f7efe0' stroke-width='2.5'/%3E%3Cline x1='24' y1='24' x2='14' y2='28' stroke='%23c92a2a' stroke-width='2.4'/%3E%3Ccircle cx='24' cy='24' r='3' fill='%23c92a2a'/%3E%3C/svg%3E";
const FONTS =
  'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=JetBrains+Mono:wght@500;700;800&family=Noto+Sans+SC:wght@500;700;900&family=Oswald:wght@600;700&display=swap';

document.title = '下班别走 · WHO STAYS TONIGHT';
const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
if (icon) icon.href = `data:image/svg+xml,${ICON}`;

if (navigator.webdriver) {
  // (a page that a test drives goes without what comes from outside, and without the slow openings)
  const still = document.createElement('style');
  still.textContent =
    '.ol-film-grain { display: none !important; } ' +
    '.modal-backdrop, .modal-card, .center-banner, .phone-overlay, .phone-device { animation: none !important; opacity: 1 !important; transform: none !important; }';
  document.head.appendChild(still);
} else {
  const fonts = document.createElement('link');
  fonts.rel = 'stylesheet';
  fonts.href = FONTS;
  document.head.appendChild(fonts);
}
