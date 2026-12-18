import type { GameMode, PublicGameState, PublicSeat } from '@shared/protocol.ts';

/**
 * OVERTIME LIARS / 凌晨甩锅局 — Official Art Bible & Multi-Level Menu Architecture
 * Universe: 28F · 02:47 AM Midnight Sprint · P0 Incident · Bluff & 1/7 Work-Group Roulette
 * Color Script: Warm Tungsten Filament, Smoked Brass, Dried P0 Crimson & Aged Manila
 */

export const ART_PALETTE = {
  voidBlack: '#060608',
  obsidianTar: '#090807',
  obsidianSurface: 'rgba(12, 11, 10, 0.86)',
  obsidianDeep: 'rgba(8, 7, 6, 0.94)',
  recessedTerminal: '#050504',

  agedBrass: '#c8963e',
  agedBrassBorder: 'rgba(200, 150, 62, 0.42)',
  agedBrassHairline: 'rgba(200, 150, 62, 0.22)',
  agedBrassSoft: 'rgba(200, 150, 62, 0.11)',
  tungstenGold: '#f0a830',
  tungstenBright: '#ffd275',
  tungstenGlow: 'rgba(240, 168, 48, 0.34)',

  crimsonStamp: '#c92a2a',
  crimsonBright: '#e03131',
  crimsonDeep: '#7d1616',
  crimsonSoft: 'rgba(201, 42, 42, 0.2)',
  crimsonBorder: 'rgba(201, 42, 42, 0.55)',

  crtPhosphorSage: '#7fa68e',
  crtPhosphorSoft: 'rgba(127, 166, 142, 0.16)',
  copperAlert: '#d97328',
  manilaInk: '#eae0cc',
  manilaBright: '#f7efe0',
  manilaMuted: '#a69a84',
  manilaDim: '#6e6454',
} as const;

export const ART_GEOMETRY = {
  plateChamfer:
    'polygon(0 0, calc(100% - 18px) 0, 100% 18px, 100% 100%, 18px 100%, 0 calc(100% - 18px))',
  dockChamfer:
    'polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 14px 100%, 0 calc(100% - 14px))',
  cartridgeChamfer:
    'polygon(0 0, calc(100% - 10px) 0, 100% 10px, 100% 100%, 8px 100%, 0 calc(100% - 8px))',
  launchBladeChamfer:
    'polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px)',
  angledTabChamfer:
    'polygon(6px 0, 100% 0, calc(100% - 6px) 100%, 0 100%)',
} as const;

export interface ModeCartridgeSpec {
  id: GameMode;
  serial: string;
  accent: string;
  tintBg: string;
  borderActive: string;
  titleZh: string;
  titleEn: string;
  tagZh: string;
  tagEn: string;
  oneLineZh: string;
  oneLineEn: string;
}

export const ART_MODE_CARTRIDGES: readonly ModeCartridgeSpec[] = [
  {
    id: 'classic',
    serial: '标准',
    accent: '#f0a830',
    tintBg: 'linear-gradient(90deg, rgba(240, 168, 48, 0.24) 0%, rgba(14, 12, 9, 0.84) 100%)',
    borderActive: '#f0a830',
    titleZh: '经典牌局',
    titleEn: 'Classic Bluff',
    tagZh: '20 张牌 · 每次出 1–3 张',
    tagEn: '20 CARDS · 1–3 PER TURN',
    oneLineZh: '轮流扣牌报真假，被抓到就当场点开一条未读消息',
    oneLineEn: 'Slide 1–3 cards face-down · Caught lying? Tap an unread alert',
  },
  {
    id: 'devil',
    serial: '狠局',
    accent: '#e03131',
    tintBg: 'linear-gradient(90deg, rgba(201, 42, 42, 0.28) 0%, rgba(16, 10, 10, 0.86) 100%)',
    borderActive: '#e03131',
    titleZh: '单张急件',
    titleEn: 'Trap Card',
    tagZh: '单牌设套 · 掀错全员陪葬',
    tagEn: 'SOLO TRAP · ALL OTHERS TAP',
    oneLineZh: '牌堆混入 1 张【急件】，单独打出被掀时其余三人一起受罚',
    oneLineEn: '1 lone Trap card · If someone flips it, everyone else pays',
  },
  {
    id: 'chaos',
    serial: '快局',
    accent: '#e67e22',
    tintBg: 'linear-gradient(90deg, rgba(230, 126, 34, 0.25) 0%, rgba(16, 12, 9, 0.85) 100%)',
    borderActive: '#e67e22',
    titleZh: '短局乱斗',
    titleEn: 'Quick Brawl',
    tagZh: '12 张短局 · 每次限出 1 张',
    tagEn: '12-CARD BLITZ · 1 CARD',
    oneLineZh: '节奏极快，内含【直接点名】与【全场连坐】两张特殊牌',
    oneLineEn: 'Fast 1-card turns with Pick-One & All-In punishment cards',
  },
  {
    id: 'dice',
    serial: '骰盅',
    accent: '#8ab89a',
    tintBg: 'linear-gradient(90deg, rgba(127, 166, 142, 0.25) 0%, rgba(10, 14, 12, 0.85) 100%)',
    borderActive: '#8ab89a',
    titleZh: '吹牛骰子',
    titleEn: 'Bluff Dice',
    tagZh: '每人 5 颗骰 · 1 点百搭',
    tagEn: '5 DICE · 1S WILD',
    oneLineZh: '轮流往上叫点或直接开盅，输满两杯直接出局',
    oneLineEn: 'Bid higher or open the cups · 2 penalty drinks and you are out',
  },
] as const;

export function createAmbientMenuDioramaState(
  leadCharId = 'char_m1',
  leadOutfitId = 'outfit_m1_1',
  gameMode: GameMode = 'classic',
): PublicGameState {
  const seats: PublicSeat[] = [
    {
      seat: 0,
      userId: 'diorama-local',
      name: 'YOU',
      bot: false,
      difficulty: 2,
      charId: leadCharId || 'char_m1',
      outfitId: leadOutfitId || 'outfit_m1_1',
      alive: true,
      connected: true,
      handCount: 5,
      checkedApps: [],
      overtimeApp: null,
      energyDrinks: 0,
    },
    {
      seat: 1,
      userId: null,
      name: '林早八',
      bot: true,
      difficulty: 2,
      charId: 'char_f1',
      outfitId: 'outfit_f1_1',
      alive: true,
      connected: true,
      handCount: 5,
      checkedApps: [],
      overtimeApp: null,
      energyDrinks: 0,
    },
    {
      seat: 2,
      userId: null,
      name: '陈大饼',
      bot: true,
      difficulty: 3,
      charId: 'char_m2',
      outfitId: 'outfit_m2_4',
      alive: true,
      connected: true,
      handCount: 5,
      checkedApps: [],
      overtimeApp: null,
      energyDrinks: 1,
    },
    {
      seat: 3,
      userId: null,
      name: '张秃然',
      bot: true,
      difficulty: 3,
      charId: 'char_m3',
      outfitId: 'outfit_m3_1',
      alive: true,
      connected: true,
      handCount: 5,
      checkedApps: [],
      overtimeApp: null,
      energyDrinks: 0,
    },
  ];

  return {
    roomId: 'ambient-menu-diorama',
    isPrivate: false,
    gameMode,
    hostSeat: 0,
    phase: 'lobby',
    round: 1,
    targetCard: 'PRD',
    turnSeat: 2,
    deadlineMs: 0,
    pileCount: 3,
    lastPlay: null,
    reveal: null,
    chooserSeat: null,
    punishedSeat: null,
    punishQueue: [],
    phoneResult: null,
    currentBid: null,
    diceReveal: null,
    winnerSeat: null,
    rewardCoins: 120,
    rankDeltaWin: 28,
    rankDeltaLoss: -16,
    seats,
  };
}

/**
 * Scoped AAA Multi-Level Game Title Screen, Play Lobby & Landscape Fullscreen Gate CSS.
 * Level 1: Cinematic Main Title Screen (Frameless Vertical Menu Blades over Live 3D Diorama)
 * Level 2: Dedicated 2-Step Play & Mode Selection Lobby (4 Mode Cards + 3-Tab Entry Selector)
 * Level 3: Dedicated Matchmaking Radar Waiting Overlay
 */
export const GAME_MENU_SCOPED_CSS = `
  :root {
    --ol-font-cond: 'Oswald', 'Bebas Neue', 'Impact', 'Arial Narrow', 'PingFang SC', 'Noto Sans SC', 'Microsoft YaHei', sans-serif;
    --ol-font-body: 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', -apple-system, sans-serif;
    --ol-font-crt: 'JetBrains Mono', 'SF Mono', 'Cascadia Code', Consolas, monospace;
  }

  @keyframes olPulseDot {
    0%, 100% { transform: scale(1); opacity: 1; }
    50% { transform: scale(1.25); opacity: 0.55; }
  }

  @keyframes olRecBlink {
    0%, 49% { opacity: 1; }
    50%, 100% { opacity: 0.22; }
  }

  @keyframes olBladeSweep {
    0% { transform: translateX(-130%) skewX(-22deg); }
    100% { transform: translateX(240%) skewX(-22deg); }
  }

  @keyframes olSirenPulse {
    0%, 100% { box-shadow: 0 0 0 1px rgba(201, 42, 42, 0.55), 0 24px 68px rgba(0, 0, 0, 0.92), 0 0 38px rgba(201, 42, 42, 0.26); }
    50% { box-shadow: 0 0 0 1px rgba(240, 168, 48, 0.72), 0 24px 68px rgba(0, 0, 0, 0.92), 0 0 52px rgba(201, 42, 42, 0.48); }
  }

  @keyframes olRotatePhoneToLandscape {
    0%, 18% { transform: rotate(0deg) scale(0.96); }
    52%, 82% { transform: rotate(-90deg) scale(1.04); }
    100% { transform: rotate(0deg) scale(0.96); }
  }

  /* ==================== LANDSCAPE ORIENTATION GATE OVERLAY ==================== */
  .landscape-lock-overlay {
    position: fixed;
    inset: 0;
    z-index: 9999;
    pointer-events: auto;
    display: none;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background:
      radial-gradient(circle at 50% 38%, rgba(44, 28, 12, 0.94) 0%, rgba(8, 8, 11, 0.98) 65%, #040406 100%);
    text-align: center;
  }

  .landscape-lock-overlay.is-active {
    display: flex;
  }

  @media (orientation: portrait) and (max-width: 959px) {
    .landscape-lock-overlay {
      display: flex !important;
    }
  }

  .landscape-lock-card {
    width: min(360px, 100%);
    padding: 28px 22px 24px;
    background: rgba(11, 10, 9, 0.94);
    border: 1.5px solid rgba(240, 168, 48, 0.55);
    border-left: 4px solid #f0a830;
    box-shadow: 0 26px 70px rgba(0, 0, 0, 0.92);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
  }

  .landscape-lock-eyebrow {
    font-family: var(--ol-font-crt);
    font-size: 10.5px;
    font-weight: 800;
    letter-spacing: 2px;
    color: #f0a830;
    text-transform: uppercase;
  }

  .landscape-phone-glyph {
    width: 74px;
    height: 74px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #ffd275;
    animation: olRotatePhoneToLandscape 2.8s cubic-bezier(0.22, 1, 0.36, 1) infinite;
  }

  .landscape-lock-title {
    margin: 0;
    font-family: var(--ol-font-cond);
    font-size: 21px;
    font-weight: 900;
    letter-spacing: 0.8px;
    line-height: 1.25;
    color: #faf3e3;
  }

  .landscape-lock-sub {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.5;
    color: #bfb39c;
  }

  .landscape-lock-btn {
    margin-top: 4px;
    width: 100%;
    justify-content: center !important;
  }

  /* ==================== DIEGETIC FULLSCREEN TOGGLE BUTTON ==================== */
  .fullscreen-toggle-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    cursor: pointer;
  }

  .fullscreen-toggle-btn.is-fullscreen {
    border-color: rgba(240, 168, 48, 0.72) !important;
    color: #ffd275 !important;
    background: rgba(240, 168, 48, 0.16) !important;
  }

  /* ==================== DIEGETIC ATMOSPHERIC VIGNETTE & TELEMETRY ==================== */
  .ol-cinema-frame {
    position: fixed;
    inset: 0;
    z-index: 3;
    pointer-events: none;
    background:
      linear-gradient(90deg, rgba(4, 4, 6, 0.9) 0%, rgba(7, 6, 6, 0.52) 28%, rgba(7, 6, 6, 0.03) 56%, rgba(5, 5, 7, 0.42) 100%),
      radial-gradient(circle at 60% 46%, transparent 48%, rgba(4, 4, 6, 0.6) 100%);
  }

  .ol-cinema-frame--play-lobby {
    background:
      linear-gradient(180deg, rgba(5, 5, 7, 0.82) 0%, rgba(6, 6, 8, 0.46) 18%, rgba(6, 6, 8, 0.56) 85%, rgba(5, 5, 7, 0.86) 100%),
      radial-gradient(circle at 50% 48%, rgba(8, 7, 7, 0.36) 0%, rgba(4, 4, 6, 0.78) 100%);
  }

  .ol-film-grain {
    position: fixed;
    inset: 0;
    z-index: 4;
    pointer-events: none;
    opacity: 0.04;
    mix-blend-mode: overlay;
    background-image:
      repeating-linear-gradient(0deg, rgba(234, 224, 204, 0.14) 0px, rgba(234, 224, 204, 0.14) 1px, transparent 1px, transparent 3px),
      radial-gradient(rgba(240, 168, 48, 0.22) 1px, transparent 0);
    background-size: 100% 3px, 4px 4px;
  }

  .ol-cctv-telemetry {
    position: fixed;
    bottom: max(9px, env(safe-area-inset-bottom, 0px));
    left: clamp(18px, 2.6vw, 36px);
    right: clamp(18px, 2.6vw, 36px);
    z-index: 5;
    pointer-events: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-family: var(--ol-font-crt);
    font-size: 10px;
    letter-spacing: 1.4px;
    color: rgba(182, 169, 146, 0.54);
    text-transform: uppercase;
  }

  .ol-cctv-rec {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    color: rgba(234, 224, 204, 0.72);
  }

  .ol-cctv-dot {
    width: 6px;
    height: 6px;
    background: #c92a2a;
    box-shadow: 0 0 8px #e03131;
    animation: olRecBlink 1.35s steps(1) infinite;
  }

  /* ==================== AUTH SCREEN (screen === 'auth') ==================== */
  .ol-auth-stage {
    position: fixed;
    inset: 0;
    z-index: 12;
    pointer-events: none;
    display: flex;
    align-items: center;
    justify-content: flex-start;
    padding:
      max(48px, calc(env(safe-area-inset-top, 0px) + 40px))
      clamp(16px, 4vw, 64px)
      max(28px, calc(env(safe-area-inset-bottom, 0px) + 22px))
      clamp(22px, 5vw, 72px);
    overflow-y: auto;
    overflow-x: hidden;
  }

  .ol-auth-dock {
    pointer-events: auto;
    width: min(400px, 100%);
    max-width: 100%;
    display: flex;
    flex-direction: column;
    gap: 13px;
    margin: auto 0;
  }

  .ol-auth-top-controls {
    position: fixed;
    top: max(12px, env(safe-area-inset-top, 0px));
    right: max(16px, env(safe-area-inset-right, 0px));
    z-index: 40;
    display: flex;
    align-items: center;
    gap: 7px;
  }

  .ol-diegetic-icon-btn {
    height: 30px;
    padding: 0 10px;
    border-radius: 0 !important;
    clip-path: polygon(6px 0, 100% 0, calc(100% - 6px) 100%, 0 100%);
    background: rgba(10, 9, 8, 0.86) !important;
    border: 1px solid rgba(200, 150, 62, 0.36) !important;
    color: #eae0cc !important;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    font-family: var(--ol-font-crt);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.6px;
  }

  .ol-diegetic-icon-btn:hover:not(:disabled) {
    background: rgba(200, 150, 62, 0.22) !important;
    border-color: #f0a830 !important;
    color: #ffd275 !important;
  }

  .ol-auth-top-controls .lang-toggle {
    position: static !important;
    border-radius: 0 !important;
    clip-path: polygon(6px 0, 100% 0, calc(100% - 6px) 100%, 0 100%);
    background: rgba(10, 9, 8, 0.88) !important;
    border: 1px solid rgba(200, 150, 62, 0.36) !important;
    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.65) !important;
  }

  .ol-auth-top-controls .lang-toggle button {
    font-family: var(--ol-font-crt);
    font-size: 11px;
    letter-spacing: 0.6px;
    padding: 5px 11px;
    color: #a69a84;
  }

  .ol-auth-top-controls .lang-toggle button.active {
    background: linear-gradient(135deg, #f0a830, #b87e24) !important;
    color: #090807 !important;
  }

  .ol-title-lockup {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .ol-p0-stamp-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .ol-p0-stamp {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 2px 9px;
    background: rgba(201, 42, 42, 0.22);
    border-left: 3px solid #e03131;
    color: #ff9e9e;
    font-family: var(--ol-font-crt);
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 1.5px;
    text-transform: uppercase;
  }

  .ol-node-tag {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 2px 8px;
    background: rgba(10, 9, 8, 0.72);
    border-left: 2px solid rgba(127, 166, 142, 0.65);
    color: #9ec4ad;
    font-family: var(--ol-font-crt);
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.6px;
    white-space: nowrap;
  }

  .ol-brand-hero {
    display: flex;
    align-items: center;
    gap: 13px;
  }

  .ol-game-title-main {
    margin: 0 !important;
    font-family: var(--ol-font-cond);
    font-size: clamp(32px, 3.8vw, 46px) !important;
    font-weight: 900;
    line-height: 1.02 !important;
    letter-spacing: 1.6px;
    color: #f7efe0 !important;
    text-shadow:
      0 2px 0 #090807,
      0 6px 26px rgba(240, 168, 48, 0.3);
  }

  .ol-game-title-sub {
    font-family: var(--ol-font-crt);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 2.6px;
    color: #c8963e;
    text-transform: uppercase;
    margin-top: 3px;
  }

  .ol-brass-rule {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 2px 0;
  }

  .ol-brass-rule-line {
    flex: 1;
    height: 1px;
    background: linear-gradient(90deg, #c8963e 0%, rgba(200, 150, 62, 0.3) 65%, transparent 100%);
  }

  .ol-brass-diamond {
    width: 6px;
    height: 6px;
    background: #f0a830;
    transform: rotate(45deg);
    flex-shrink: 0;
  }

  .ol-noir-tagline {
    margin: 0;
    font-size: 12.5px;
    color: #c7bba4;
    letter-spacing: 0.4px;
    line-height: 1.45;
  }

  .ol-terminal-plate {
    position: relative;
    background: linear-gradient(95deg, rgba(12, 10, 9, 0.88) 0%, rgba(8, 7, 6, 0.74) 100%);
    border: none;
    border-left: 2.5px solid #c8963e;
    box-shadow: 0 20px 54px rgba(0, 0, 0, 0.72);
    padding: 15px 18px;
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
  }

  .ol-terminal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 8px;
    margin-bottom: 11px;
    border-bottom: 1px solid rgba(200, 150, 62, 0.18);
    font-family: var(--ol-font-crt);
    font-size: 10px;
    letter-spacing: 1.3px;
    color: #a69a84;
    text-transform: uppercase;
  }

  .ol-terminal-plate .tab-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin-bottom: 12px;
  }

  .ol-terminal-plate .tab-row button {
    border-radius: 0 !important;
    clip-path: polygon(7px 0, 100% 0, calc(100% - 7px) 100%, 0 100%);
    padding: 7px 12px;
    background: rgba(255, 248, 232, 0.03) !important;
    border: 1px solid rgba(200, 150, 62, 0.2) !important;
    color: #a69a84 !important;
    font-family: var(--ol-font-cond);
    font-size: 14px;
    font-weight: 800;
    letter-spacing: 1px;
  }

  .ol-terminal-plate .tab-row button.active {
    background: linear-gradient(90deg, rgba(240, 168, 48, 0.26), rgba(201, 42, 42, 0.14)) !important;
    border-color: #f0a830 !important;
    color: #f7efe0 !important;
    box-shadow: inset 2px 0 0 #f0a830 !important;
  }

  .ol-terminal-plate .auth-form {
    display: flex;
    flex-direction: column;
    gap: 9px;
  }

  .ol-terminal-plate .auth-form label {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-family: var(--ol-font-crt);
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.7px;
    color: #c8b99e;
  }

  .ol-terminal-plate .auth-form input,
  .ol-terminal-plate .auth-form select {
    border-radius: 0 !important;
    background: rgba(5, 5, 4, 0.84) !important;
    border: none !important;
    border-bottom: 1px solid rgba(200, 150, 62, 0.34) !important;
    border-left: 2.5px solid rgba(200, 150, 62, 0.6) !important;
    padding: 8px 11px !important;
    color: #f7efe0 !important;
    font-family: var(--ol-font-body);
    font-size: 13.5px !important;
  }

  .ol-terminal-plate .auth-form input:focus,
  .ol-terminal-plate .auth-form select:focus {
    outline: none !important;
    border-bottom-color: #f0a830 !important;
    border-left-color: #ffd275 !important;
    background: rgba(12, 10, 8, 0.94) !important;
  }

  /* Diegetic Game Launch Blade */
  .ol-launch-blade {
    position: relative;
    overflow: hidden;
    width: 100%;
    border-radius: 0 !important;
    clip-path: polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px);
    background: linear-gradient(135deg, #f5b338 0%, #dc8a18 58%, #b34e16 100%) !important;
    border: 1px solid rgba(255, 224, 150, 0.85) !important;
    color: #0b0804 !important;
    padding: 11px 16px !important;
    font-family: var(--ol-font-cond);
    font-size: 16.5px !important;
    font-weight: 900 !important;
    letter-spacing: 1.1px !important;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    box-shadow:
      0 10px 28px rgba(0, 0, 0, 0.65),
      inset 0 1px 0 rgba(255, 248, 225, 0.65) !important;
  }

  .ol-launch-blade::after {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    width: 42%;
    background: linear-gradient(90deg, transparent, rgba(255, 252, 240, 0.35), transparent);
    transform: translateX(-140%) skewX(-22deg);
    pointer-events: none;
  }

  .ol-launch-blade:hover:not(:disabled)::after {
    animation: olBladeSweep 0.75s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .ol-launch-blade-sub {
    font-family: var(--ol-font-crt);
    font-size: 9.5px;
    font-weight: 800;
    letter-spacing: 1px;
    padding: 2px 7px;
    background: rgba(9, 8, 7, 0.88);
    color: #ffd275;
    white-space: nowrap;
  }

  .ol-manila-strip-btn {
    width: 100%;
    margin-top: 9px;
    border-radius: 0 !important;
    background: transparent !important;
    border: none !important;
    border-top: 1px solid rgba(200, 150, 62, 0.22) !important;
    color: #dfd3bd !important;
    padding: 8px 8px 2px !important;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-size: 12px !important;
    font-weight: 800 !important;
    letter-spacing: 0.5px;
  }

  .ol-manila-strip-btn:hover:not(:disabled) {
    color: #ffd275 !important;
  }

  /* ==================== MULTI-LEVEL MENU SHELL (screen === 'lobby') ==================== */
  .ol-lobby-shell {
    position: fixed;
    inset: 0;
    z-index: 12;
    width: 100%;
    max-width: 100vw;
    height: 100dvh;
    overflow: hidden;
    pointer-events: none;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    box-sizing: border-box;
  }

  /* Compact Frameless Top Header Row (Back Trigger on Left in Level 2 + Minimal Utility Strip on Right) */
  .ol-menu-topbar {
    pointer-events: none;
    width: 100%;
    padding:
      max(12px, env(safe-area-inset-top, 0px))
      clamp(18px, 2.8vw, 38px)
      0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-shrink: 0;
    z-index: 25;
  }

  .ol-menu-topbar-left {
    pointer-events: auto;
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .ol-top-utility-strip {
    pointer-events: auto;
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    justify-content: flex-end;
  }

  .ol-identity-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 32px;
    padding: 0 12px;
    border-radius: 0 !important;
    clip-path: polygon(7px 0, 100% 0, calc(100% - 7px) 100%, 0 100%);
    background: rgba(9, 8, 7, 0.86) !important;
    border: 1px solid rgba(200, 150, 62, 0.4) !important;
    color: #f5ecdc !important;
    font-size: 12px;
    font-weight: 800;
    white-space: nowrap;
    box-shadow: 0 8px 22px rgba(0, 0, 0, 0.65);
  }

  .ol-identity-pill:hover:not(:disabled) {
    border-color: #f0a830 !important;
    background: rgba(22, 18, 13, 0.92) !important;
  }

  .ol-identity-divider {
    width: 1px;
    height: 13px;
    background: rgba(200, 150, 62, 0.3);
  }

  .ol-identity-coins {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-family: var(--ol-font-crt);
    color: #ffd275;
    font-weight: 800;
  }

  .ol-util-pill-btn {
    height: 32px;
    padding: 0 10px !important;
    border-radius: 0 !important;
    clip-path: polygon(6px 0, 100% 0, calc(100% - 6px) 100%, 0 100%);
    background: rgba(9, 8, 7, 0.84) !important;
    border: 1px solid rgba(200, 150, 62, 0.32) !important;
    color: #dfd4be !important;
    font-family: var(--ol-font-crt);
    font-size: 11px !important;
    font-weight: 800 !important;
    letter-spacing: 0.5px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    white-space: nowrap;
    box-shadow: 0 8px 20px rgba(0, 0, 0, 0.6);
  }

  .ol-util-pill-btn:hover:not(:disabled) {
    background: rgba(240, 168, 48, 0.18) !important;
    border-color: #f0a830 !important;
    color: #ffd275 !important;
  }

  /* ==================== LEVEL 1: CINEMATIC MAIN TITLE SCREEN ==================== */
  .ol-level1-stage {
    flex: 1;
    min-height: 0;
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: flex-start;
    padding:
      8px
      clamp(22px, 4.2vw, 68px)
      max(30px, calc(env(safe-area-inset-bottom, 0px) + 26px));
    pointer-events: none;
    box-sizing: border-box;
  }

  .ol-title-menu-rail {
    pointer-events: auto;
    width: min(410px, 100%);
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .ol-title-brand-block {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .ol-title-eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    width: fit-content;
    padding: 2px 10px;
    background: rgba(201, 42, 42, 0.24);
    border-left: 3px solid #e03131;
    font-family: var(--ol-font-crt);
    font-size: 10.5px;
    font-weight: 800;
    letter-spacing: 1.8px;
    color: #ffb3b3;
    text-transform: uppercase;
  }

  .ol-title-hero-row {
    display: flex;
    align-items: center;
    gap: 14px;
  }

  .ol-title-hero-h1 {
    margin: 0 !important;
    font-family: var(--ol-font-cond);
    font-size: clamp(36px, 4.4vw, 54px) !important;
    font-weight: 900;
    line-height: 1.02 !important;
    letter-spacing: 2px;
    color: #faf3e4 !important;
    text-shadow:
      0 3px 0 #070606,
      0 8px 32px rgba(0, 0, 0, 0.95),
      0 0 28px rgba(240, 168, 48, 0.28);
  }

  .ol-title-hero-sub {
    margin: 0;
    font-family: var(--ol-font-crt);
    font-size: 11.5px;
    font-weight: 800;
    letter-spacing: 2.2px;
    color: #d9a443;
    text-transform: uppercase;
    text-shadow: 0 2px 10px rgba(0, 0, 0, 0.95);
  }

  /* Frameless AAA Vertical Menu Blades (Hitman / Cyberpunk / Persona Style) */
  .ol-blade-stack {
    display: flex;
    flex-direction: column;
    gap: 7px;
    width: min(350px, 100%);
  }

  .ol-menu-blade {
    position: relative;
    overflow: hidden;
    width: 100%;
    border-radius: 0 !important;
    clip-path: polygon(0 0, calc(100% - 12px) 0, 100% 12px, 100% 100%, 0 100%);
    padding: 10px 16px 10px 15px !important;
    background: linear-gradient(90deg, rgba(10, 9, 8, 0.82) 0%, rgba(12, 10, 9, 0.42) 78%, transparent 100%) !important;
    border: none !important;
    border-left: 3px solid rgba(200, 150, 62, 0.36) !important;
    color: #eee4d0 !important;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    text-align: left;
    transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.18s ease, background 0.18s ease;
  }

  .ol-menu-blade:hover:not(:disabled) {
    transform: translateX(7px);
    border-left-color: #ffd275 !important;
    background: linear-gradient(90deg, rgba(240, 168, 48, 0.26) 0%, rgba(20, 16, 11, 0.68) 80%, transparent 100%) !important;
    color: #ffffff !important;
  }

  .ol-menu-blade-main {
    display: inline-flex;
    align-items: center;
    gap: 11px;
    min-width: 0;
  }

  .ol-menu-blade-title {
    font-family: var(--ol-font-cond);
    font-size: 18px;
    font-weight: 900;
    letter-spacing: 1.4px;
    text-transform: uppercase;
    text-shadow: 0 2px 10px rgba(0, 0, 0, 0.92);
  }

  .ol-menu-blade-meta {
    font-family: var(--ol-font-crt);
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.8px;
    color: #b7a88e;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }

  /* Hero Blade 1: 开始入局 / PLAY */
  .ol-menu-blade.is-hero {
    padding: 13px 18px 13px 16px !important;
    clip-path: polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 0 100%);
    background: linear-gradient(100deg, #f5b338 0%, #df8d1a 62%, #b54f16 100%) !important;
    border-left: 4px solid #fff3cf !important;
    color: #0b0804 !important;
    box-shadow:
      0 14px 34px rgba(0, 0, 0, 0.78),
      0 0 24px rgba(240, 168, 48, 0.28) !important;
  }

  .ol-menu-blade.is-hero .ol-menu-blade-title {
    font-size: 22px;
    letter-spacing: 1.8px;
    color: #0b0804;
    text-shadow: none;
  }

  .ol-menu-blade.is-hero .ol-menu-blade-meta {
    padding: 3px 8px;
    background: rgba(9, 8, 7, 0.88);
    color: #ffd275;
  }

  .ol-menu-blade.is-hero:hover:not(:disabled) {
    transform: translateX(9px) scale(1.01);
    background: linear-gradient(100deg, #ffd066 0%, #f09c22 62%, #c95a19 100%) !important;
  }

  .ol-nav-badge {
    padding: 1px 6px;
    background: #c92a2a;
    color: #fff;
    font-family: var(--ol-font-crt);
    font-size: 10px;
    font-weight: 900;
    animation: olPulseDot 1.6s ease-in-out infinite;
  }

  /* ==================== LEVEL 2: DEDICATED PLAY & MODE SELECTION LOBBY ==================== */
  .ol-back-menu-btn {
    height: 34px;
    padding: 0 14px !important;
    border-radius: 0 !important;
    clip-path: polygon(0 0, calc(100% - 8px) 0, 100% 8px, 100% 100%, 8px 100%, 0 calc(100% - 8px));
    background: rgba(11, 10, 9, 0.9) !important;
    border: 1px solid rgba(240, 168, 48, 0.48) !important;
    border-left: 3px solid #f0a830 !important;
    color: #faf2e1 !important;
    font-family: var(--ol-font-cond);
    font-size: 14px !important;
    font-weight: 800 !important;
    letter-spacing: 1px;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.72);
  }

  .ol-back-menu-btn:hover:not(:disabled) {
    background: rgba(240, 168, 48, 0.22) !important;
    border-color: #ffd275 !important;
    color: #ffffff !important;
  }

  .ol-back-kbd {
    padding: 1px 5px;
    background: rgba(255, 255, 255, 0.08);
    border: 1px solid rgba(214, 199, 173, 0.28);
    font-family: var(--ol-font-crt);
    font-size: 9.5px;
    color: #c8b99e;
  }

  .ol-level2-stage {
    flex: 1;
    min-height: 0;
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    padding:
      10px
      clamp(18px, 3.2vw, 48px)
      max(28px, calc(env(safe-area-inset-bottom, 0px) + 22px));
    pointer-events: none;
    box-sizing: border-box;
  }

  .ol-play-lobby-grid {
    pointer-events: auto;
    width: min(980px, 100%);
    max-height: 100%;
    display: grid;
    grid-template-columns: minmax(0, 1.18fr) minmax(0, 0.95fr);
    gap: clamp(14px, 2.2vw, 28px);
    align-items: stretch;
  }

  .ol-play-zone-pane {
    background: linear-gradient(165deg, rgba(10, 9, 8, 0.88) 0%, rgba(7, 6, 6, 0.82) 100%);
    border-left: 3px solid rgba(200, 150, 62, 0.62);
    border-top: 1px solid rgba(200, 150, 62, 0.22);
    border-right: 1px solid rgba(200, 150, 62, 0.14);
    border-bottom: 1px solid rgba(200, 150, 62, 0.22);
    padding: clamp(12px, 1.8vw, 20px);
    box-shadow: 0 22px 54px rgba(0, 0, 0, 0.78);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 12px;
    min-width: 0;
  }

  .ol-zone-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-bottom: 8px;
    border-bottom: 1px solid rgba(200, 150, 62, 0.22);
  }

  .ol-zone-step-title {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-family: var(--ol-font-cond);
    font-size: 16px;
    font-weight: 900;
    letter-spacing: 1.2px;
    color: #faf2e2;
    text-transform: uppercase;
  }

  .ol-zone-step-tag {
    font-family: var(--ol-font-crt);
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 1.1px;
    color: #c8963e;
  }

  /* 2x2 Visual Mode Cards — Bold Emblem, Title & Crisp Single-Line Tagline */
  .ol-mode-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    flex: 1;
  }

  .ol-lobby-shell .ol-mode-grid > button.ol-mode-cartridge,
  .ol-mode-cartridge {
    position: relative;
    border-radius: 0 !important;
    clip-path: polygon(0 0, calc(100% - 11px) 0, 100% 11px, 100% 100%, 0 100%);
    padding: 12px 12px 12px 13px !important;
    text-align: left;
    background: rgba(16, 14, 12, 0.72);
    border: 1px solid rgba(200, 150, 62, 0.18) !important;
    border-left: 3px solid rgba(200, 150, 62, 0.34) !important;
    color: #eae0cc;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 6px;
    min-width: 0;
    box-shadow: none !important;
    transition: transform 0.16s ease, border-color 0.16s ease, background 0.16s ease;
  }

  .ol-lobby-shell .ol-mode-grid > button.ol-mode-cartridge:hover:not(:disabled),
  .ol-mode-cartridge:hover:not(:disabled) {
    transform: translateY(-2px);
    background: rgba(28, 23, 17, 0.88);
    border-left-color: var(--mc-accent, #f0a830) !important;
  }

  .ol-lobby-shell .ol-mode-grid > button.ol-mode-cartridge.is-active,
  .ol-mode-cartridge.is-active {
    border-color: var(--mc-accent, #f0a830) !important;
    border-left: 4px solid var(--mc-accent, #f0a830) !important;
    box-shadow: 0 10px 26px rgba(0, 0, 0, 0.62) !important;
  }

  .ol-cartridge-tagline {
    font-size: 11.5px;
    color: #cfc3ad;
    line-height: 1.35;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  /* 3-Tab Progressive Entry Selector (Ranked | Solo | Private) */
  .ol-entry-tabs {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }

  .ol-entry-tab-btn {
    border-radius: 0 !important;
    clip-path: polygon(6px 0, 100% 0, calc(100% - 6px) 100%, 0 100%);
    padding: 8px 8px !important;
    background: rgba(255, 248, 232, 0.04) !important;
    border: 1px solid rgba(200, 150, 62, 0.22) !important;
    color: #b5a790 !important;
    font-family: var(--ol-font-cond);
    font-size: 13.5px !important;
    font-weight: 800 !important;
    letter-spacing: 0.7px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ol-entry-tab-btn:hover:not(:disabled) {
    border-color: rgba(240, 168, 48, 0.52) !important;
    color: #f7efe0 !important;
  }

  .ol-entry-tab-btn.is-active {
    background: linear-gradient(90deg, rgba(240, 168, 48, 0.28), rgba(201, 42, 42, 0.14)) !important;
    border-color: #f0a830 !important;
    color: #fff8ea !important;
    box-shadow: inset 0 -2px 0 #f0a830 !important;
  }

  .ol-entry-body {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 14px;
    padding-top: 4px;
  }

  .ol-ranked-summary-box {
    padding: 12px 14px;
    background: rgba(255, 248, 232, 0.03);
    border-left: 2.5px solid #f0a830;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .ol-diff-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 7px;
  }

  .ol-play-zone-pane .diff-btn,
  .ol-queue-radar .diff-btn {
    border-radius: 0 !important;
    clip-path: polygon(5px 0, 100% 0, calc(100% - 5px) 100%, 0 100%);
    background: rgba(16, 14, 12, 0.78) !important;
    border: 1px solid rgba(200, 150, 62, 0.24) !important;
    color: #bfb29b !important;
    font-size: 12px !important;
    font-weight: 800 !important;
    padding: 8px 10px !important;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ol-play-zone-pane .diff-btn.active,
  .ol-queue-radar .diff-btn.active {
    background: linear-gradient(90deg, rgba(240, 168, 48, 0.3), rgba(201, 42, 42, 0.15)) !important;
    border-color: #f0a830 !important;
    color: #fff7e6 !important;
    box-shadow: inset 2.5px 0 0 #f0a830 !important;
  }

  .ol-private-divider {
    display: flex;
    align-items: center;
    gap: 10px;
    font-family: var(--ol-font-crt);
    font-size: 10px;
    letter-spacing: 1.4px;
    color: #8f826d;
  }

  .ol-private-divider::before,
  .ol-private-divider::after {
    content: '';
    flex: 1;
    height: 1px;
    background: rgba(200, 150, 62, 0.2);
  }

  .ol-chamfer-secondary {
    border-radius: 0 !important;
    clip-path: polygon(6px 0, 100% 0, 100% calc(100% - 6px), calc(100% - 6px) 100%, 0 100%, 0 6px);
    background: rgba(22, 18, 14, 0.86) !important;
    border: 1px solid rgba(200, 150, 62, 0.42) !important;
    color: #f2e8d5 !important;
    font-weight: 800 !important;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
  }

  .ol-chamfer-secondary:hover:not(:disabled) {
    background: rgba(200, 150, 62, 0.24) !important;
    border-color: #ffd275 !important;
    color: #ffffff !important;
  }

  .ol-code-slot-input {
    border-radius: 0 !important;
    background: rgba(5, 5, 4, 0.88) !important;
    border: 1px solid rgba(200, 150, 62, 0.36) !important;
    border-left: 3px solid #f0a830 !important;
    color: #ffd275 !important;
    font-family: var(--ol-font-crt) !important;
    font-size: 14px !important;
    font-weight: 800 !important;
    letter-spacing: 3px !important;
    text-align: center;
    text-transform: uppercase;
    padding: 9px 10px !important;
  }

  /* ==================== LEVEL 3: DEDICATED MATCHMAKING WAITING STAGE ==================== */
  .ol-level3-stage {
    flex: 1;
    min-height: 0;
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px 24px max(30px, env(safe-area-inset-bottom, 0px));
    pointer-events: none;
  }

  .ol-queue-radar {
    pointer-events: auto;
    width: min(460px, 100%);
    background:
      radial-gradient(circle at 50% 0%, rgba(240, 168, 48, 0.18), transparent 70%),
      rgba(9, 8, 7, 0.92);
    border: 1px solid rgba(240, 168, 48, 0.42);
    border-left: 4px solid #f0a830;
    box-shadow: 0 26px 64px rgba(0, 0, 0, 0.86);
    padding: 20px 22px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    text-align: center;
  }

  .ol-floating-alerts {
    pointer-events: auto;
    width: min(640px, calc(100% - 28px));
    margin: 6px auto 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex-shrink: 0;
    z-index: 30;
  }

  .ol-dispatch-invite {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding: 9px 14px;
    background: linear-gradient(90deg, rgba(28, 18, 10, 0.95), rgba(18, 10, 10, 0.95));
    border: 1px solid rgba(240, 168, 48, 0.6);
    border-left: 4px solid #e03131;
    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.82);
  }

  .ol-p0-summons-plate {
    width: min(440px, calc(100vw - 28px));
    background: linear-gradient(170deg, rgba(19, 12, 11, 0.97) 0%, rgba(9, 7, 7, 0.98) 100%);
    border: 1px solid #e03131;
    clip-path: polygon(0 0, calc(100% - 18px) 0, 100% 18px, 100% 100%, 18px 100%, 0 calc(100% - 18px));
    padding: 20px 22px;
    text-align: center;
    animation: olSirenPulse 1.8s ease-in-out infinite;
  }

  .ol-hazard-bar {
    height: 6px;
    width: 100%;
    margin-bottom: 14px;
    background: repeating-linear-gradient(
      -45deg,
      #c92a2a,
      #c92a2a 8px,
      #090807 8px,
      #090807 16px
    );
  }

  /* ==================== SHORT MOBILE LANDSCAPE (844x390 & 932x430) ==================== */
  @media (max-height: 520px) {
    .ol-cctv-telemetry {
      display: none;
    }

    /* Compact 2-Column Auth Stage on Short Landscape so Zero Vertical Scroll Is Needed */
    .ol-auth-stage {
      padding:
        max(10px, env(safe-area-inset-top, 0px))
        clamp(14px, 3vw, 32px)
        max(10px, env(safe-area-inset-bottom, 0px));
    }

    .ol-auth-dock {
      width: min(760px, 100%);
      display: grid;
      grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr);
      gap: 16px;
      align-items: center;
    }

    .ol-game-title-main {
      font-size: 28px !important;
    }

    .ol-terminal-plate {
      padding: 10px 13px;
    }

    .ol-terminal-header {
      margin-bottom: 6px;
      padding-bottom: 5px;
    }

    .ol-terminal-plate .tab-row {
      margin-bottom: 7px;
    }

    .ol-terminal-plate .tab-row button {
      padding: 4px 8px;
      font-size: 12px;
    }

    .ol-terminal-plate .auth-form {
      gap: 6px;
    }

    .ol-terminal-plate .auth-form input,
    .ol-terminal-plate .auth-form select {
      padding: 5px 8px !important;
      font-size: 12px !important;
    }

    .ol-launch-blade {
      padding: 8px 12px !important;
      font-size: 14px !important;
    }

    .ol-manila-strip-btn {
      margin-top: 5px;
      padding: 5px 6px 0 !important;
      font-size: 11px !important;
    }

    /* Level 1 Compact Short-Landscape Title Screen */
    .ol-menu-topbar {
      padding:
        max(6px, env(safe-area-inset-top, 0px))
        clamp(12px, 2.2vw, 24px)
        0;
    }

    .ol-identity-pill,
    .ol-util-pill-btn,
    .ol-back-menu-btn {
      height: 27px;
      font-size: 10.5px !important;
      padding: 0 9px !important;
    }

    .ol-level1-stage {
      padding: 4px clamp(16px, 3vw, 36px) 10px;
    }

    .ol-title-menu-rail {
      gap: 9px;
      width: min(360px, 100%);
    }

    .ol-title-eyebrow {
      font-size: 9px;
      padding: 1px 7px;
    }

    .ol-title-hero-h1 {
      font-size: 28px !important;
    }

    .ol-title-hero-sub {
      font-size: 9.5px;
      letter-spacing: 1.5px;
    }

    .ol-blade-stack {
      gap: 4px;
      width: min(310px, 100%);
    }

    .ol-menu-blade {
      padding: 5px 12px !important;
    }

    .ol-menu-blade-title {
      font-size: 14px;
    }

    .ol-menu-blade.is-hero {
      padding: 7px 14px !important;
    }

    .ol-menu-blade.is-hero .ol-menu-blade-title {
      font-size: 16.5px;
    }

    /* Level 2 Compact Side-by-Side Play Lobby on 844x390 & 932x430 */
    .ol-level2-stage {
      padding: 4px clamp(12px, 2.2vw, 24px) 8px;
    }

    .ol-play-lobby-grid {
      gap: 10px;
      grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.95fr);
    }

    .ol-play-zone-pane {
      padding: 8px 10px;
      gap: 7px;
    }

    .ol-zone-header {
      padding-bottom: 4px;
    }

    .ol-zone-step-title {
      font-size: 13px;
    }

    .ol-mode-grid {
      gap: 6px;
    }

    .ol-lobby-shell .ol-mode-grid > button.ol-mode-cartridge,
    .ol-mode-cartridge {
      padding: 6px 8px !important;
      gap: 2px;
    }

    .ol-cartridge-tagline {
      font-size: 10px;
      -webkit-line-clamp: 1;
    }

    .ol-entry-tab-btn {
      padding: 5px 6px !important;
      font-size: 11.5px !important;
    }

    .ol-entry-body {
      gap: 7px;
    }

    .ol-ranked-summary-box {
      padding: 7px 10px;
      gap: 4px;
    }

    .ol-play-zone-pane .diff-btn {
      padding: 5px 7px !important;
      font-size: 10.5px !important;
    }

    .ol-code-slot-input {
      padding: 5px 8px !important;
      font-size: 12px !important;
    }

    /* Level 3 Compact Matchmaking Stage */
    .ol-level3-stage {
      padding: 6px 16px 10px;
    }

    .ol-queue-radar {
      padding: 12px 16px;
      gap: 7px;
    }
  }
`;
