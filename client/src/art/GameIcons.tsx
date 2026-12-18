import React from 'react';
import type { GameMode } from '@shared/protocol.ts';

export interface GameIconProps {
  size?: number;
  color?: string;
  accentColor?: string;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Industrial Smoked-Brass & Dried-Crimson `02:47` Clock + Devil Card Crest Emblem
 * Replaces cheap `🌙` web emoji on Title Screen and Main Menu Header.
 */
export const GameCrestLogo: React.FC<GameIconProps> = ({
  size = 42,
  color = '#f0a830',
  accentColor = '#c92a2a',
  className,
  style,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    style={{ flexShrink: 0, ...style }}
    aria-hidden="true"
  >
    {/* Octagonal Anodized Brass Outer Plate */}
    <polygon
      points="14,2 34,2 46,14 46,34 34,46 14,46 2,34 2,14"
      fill="#0d0b09"
      stroke={color}
      strokeWidth="2"
    />
    <polygon
      points="15.5,5.5 32.5,5.5 42.5,15.5 42.5,32.5 32.5,42.5 15.5,42.5 5.5,32.5 5.5,15.5"
      fill="none"
      stroke={accentColor}
      strokeWidth="1"
      strokeDasharray="3 2"
    />
    {/* 12 / 3 / 6 / 9 Clock Ticks */}
    <line x1="24" y1="7" x2="24" y2="11" stroke={color} strokeWidth="2" />
    <line x1="41" y1="24" x2="37" y2="24" stroke={color} strokeWidth="2" />
    <line x1="24" y1="41" x2="24" y2="37" stroke={color} strokeWidth="2" />
    <line x1="7" y1="24" x2="11" y2="24" stroke={color} strokeWidth="2" />
    {/* Tilted Classified Dossier Card Behind Clock Hands */}
    <rect
      x="16"
      y="13"
      width="15"
      height="21"
      transform="rotate(-11 23.5 23.5)"
      fill="#1a1512"
      stroke={color}
      strokeWidth="1.4"
    />
    {/* Devil Horns Crown Mark */}
    <path
      d="M17 16 L14.5 10.5 L20.5 14 M31 16 L33.5 10.5 L27.5 14"
      stroke={accentColor}
      strokeWidth="1.9"
      strokeLinecap="square"
    />
    {/* 02:47 Clock Hands + Crimson Pivot */}
    <line x1="24" y1="24" x2="31.5" y2="18.5" stroke="#f7efe0" strokeWidth="2.2" strokeLinecap="square" />
    <line x1="24" y1="24" x2="14.5" y2="27.5" stroke={accentColor} strokeWidth="2" strokeLinecap="square" />
    <circle cx="24" cy="24" r="2.6" fill={accentColor} stroke="#f7efe0" strokeWidth="1" />
  </svg>
);

/**
 * Embossed Octagonal Brass Overtime Token (Replaces `💰`)
 */
export const IconCoinChip: React.FC<GameIconProps> = ({
  size = 15,
  color = '#f0a830',
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    <polygon
      points="7.5,2 16.5,2 22,7.5 22,16.5 16.5,22 7.5,22 2,16.5 2,7.5"
      fill="rgba(240, 168, 48, 0.2)"
      stroke={color}
      strokeWidth="1.9"
    />
    <circle cx="12" cy="12" r="5.5" stroke={color} strokeWidth="1.3" strokeDasharray="2.2 1.6" />
    <path d="M12 8.2V15.8M9.6 10.3H14.4M9.6 13.7H14.4" stroke={color} strokeWidth="1.7" strokeLinecap="square" />
  </svg>
);

/**
 * Corporate Chevron & Shield Rank Insignia
 */
export const IconRankCrest: React.FC<GameIconProps> = ({
  size = 15,
  color = '#f0a830',
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    <path
      d="M4 4H20V13.5L12 21L4 13.5V4Z"
      fill="rgba(200, 150, 62, 0.16)"
      stroke={color}
      strokeWidth="1.9"
      strokeLinejoin="miter"
    />
    <path d="M8 10.5L12 7.5L16 10.5" stroke={color} strokeWidth="1.8" strokeLinecap="square" />
    <path d="M8 14.5L12 11.5L16 14.5" stroke={color} strokeWidth="1.8" strokeLinecap="square" />
  </svg>
);

/**
 * Mode 01: Classic Fanned Dossier Cards (Replaces `🃏`)
 */
export const IconModeClassic: React.FC<GameIconProps> = ({
  size = 20,
  color = '#f0a830',
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    <rect x="3.5" y="4.5" width="11" height="15" transform="rotate(-10 9 12)" fill="#12100e" stroke={color} strokeWidth="1.6" />
    <rect x="8.5" y="4" width="11.5" height="15.5" transform="rotate(6 14.2 11.7)" fill="#181512" stroke={color} strokeWidth="1.8" />
    <path d="M14.2 8.8L16.4 11.7L14.2 14.6L12 11.7L14.2 8.8Z" fill={color} />
  </svg>
);

/**
 * Mode 02: Devil Boss Contract Horns & P0 Stamp (Replaces `😈`)
 */
export const IconModeDevil: React.FC<GameIconProps> = ({
  size = 20,
  color = '#e03131',
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    <path
      d="M4.5 10L2.5 3.5L9 7.5H15L21.5 3.5L19.5 10L20.5 15.5L12 21L3.5 15.5L4.5 10Z"
      fill="rgba(201, 42, 42, 0.22)"
      stroke={color}
      strokeWidth="1.8"
      strokeLinejoin="miter"
    />
    <path d="M8 12.2L10.6 13.6M16 12.2L13.4 13.6" stroke="#ffd275" strokeWidth="1.8" strokeLinecap="square" />
    <path d="M9.5 17H14.5" stroke={color} strokeWidth="1.8" strokeLinecap="square" />
  </svg>
);

/**
 * Mode 03: Office Chaos Shredder Vortex Crosshair (Replaces `🌀`)
 */
export const IconModeChaos: React.FC<GameIconProps> = ({
  size = 20,
  color = '#e67e22',
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    <circle cx="12" cy="12" r="8.5" stroke={color} strokeWidth="1.6" strokeDasharray="4 2.2" />
    <path
      d="M12 3.5L15 9.5L12 12ZM20.5 12L14.5 15L12 12ZM12 20.5L9 14.5L12 12ZM3.5 12L9.5 9L12 12Z"
      fill={color}
      stroke={color}
      strokeWidth="1.1"
    />
    <circle cx="12" cy="12" r="2.1" fill="#090807" stroke="#ffd275" strokeWidth="1.4" />
  </svg>
);

/**
 * Mode 04: Isometric Midnight Die Cube (Replaces `🎲`)
 */
export const IconModeDice: React.FC<GameIconProps> = ({
  size = 20,
  color = '#8ab89a',
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    <polygon
      points="12,2.5 20.5,7.2 20.5,16.8 12,21.5 3.5,16.8 3.5,7.2"
      fill="rgba(127, 166, 142, 0.16)"
      stroke={color}
      strokeWidth="1.8"
    />
    <path d="M3.5 7.2L12 12L20.5 7.2M12 12V21.5" stroke={color} strokeWidth="1.5" />
    <circle cx="12" cy="7.2" r="1.35" fill="#ffd275" />
    <circle cx="7.6" cy="13.8" r="1.15" fill={color} />
    <circle cx="9.2" cy="16.6" r="1.15" fill={color} />
    <circle cx="16.2" cy="13.5" r="1.15" fill={color} />
    <circle cx="14.8" cy="16.8" r="1.15" fill={color} />
  </svg>
);

export const ModeCartridgeIcon: React.FC<{ mode: GameMode; size?: number; color?: string }> = ({
  mode,
  size = 20,
  color,
}) => {
  switch (mode) {
    case 'classic':
      return <IconModeClassic size={size} color={color} />;
    case 'devil':
      return <IconModeDevil size={size} color={color} />;
    case 'chaos':
      return <IconModeChaos size={size} color={color} />;
    case 'dice':
      return <IconModeDice size={size} color={color} />;
  }
};

/**
 * Noir Tailored Coat / Wardrobe Hanger (Replaces `🛍️` / `👔`)
 */
export const IconWardrobe: React.FC<GameIconProps> = ({
  size = 14,
  color = 'currentColor',
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    <path
      d="M12 3.5C13.4 3.5 14.4 4.5 14.4 5.7C14.4 6.8 13.5 7.5 12 8.2L3 13.5V16H21V13.5L12 8.2"
      stroke={color}
      strokeWidth="1.9"
      strokeLinecap="square"
    />
    <path d="M7 16V20.5H17V16" stroke={color} strokeWidth="1.7" />
  </svg>
);

/**
 * Brutalist Stepped Championship Cup (Replaces `🏆`)
 */
export const IconTrophy: React.FC<GameIconProps> = ({
  size = 14,
  color = 'currentColor',
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    <path d="M6.5 3.5H17.5V10.5C17.5 13.6 15 15.8 12 15.8C9 15.8 6.5 13.6 6.5 10.5V3.5Z" stroke={color} strokeWidth="1.9" />
    <path d="M6.5 5.5H3.5V8.8C3.5 10.5 4.8 11.5 6.5 11.5M17.5 5.5H20.5V8.8C20.5 10.5 19.2 11.5 17.5 11.5" stroke={color} strokeWidth="1.7" />
    <path d="M12 15.8V20M8 20.5H16" stroke={color} strokeWidth="1.9" strokeLinecap="square" />
  </svg>
);

/**
 * Classified Personnel Dossier / ID Badge (Replaces `📊` / `🪪`)
 */
export const IconDossier: React.FC<GameIconProps> = ({
  size = 14,
  color = 'currentColor',
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    <path d="M3.5 5H10L12 7.2H20.5V19.5H3.5V5Z" stroke={color} strokeWidth="1.8" />
    <line x1="7.5" y1="15.8" x2="7.5" y2="12.5" stroke={color} strokeWidth="2" />
    <line x1="12" y1="15.8" x2="12" y2="10.2" stroke={color} strokeWidth="2" />
    <line x1="16.5" y1="15.8" x2="16.5" y2="11.4" stroke={color} strokeWidth="2" />
  </svg>
);

/**
 * Dual Tactical Suspects / Squad Icon (Replaces `👥`)
 */
export const IconSquad: React.FC<GameIconProps> = ({
  size = 14,
  color = 'currentColor',
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    <circle cx="9" cy="8" r="3.2" stroke={color} strokeWidth="1.8" />
    <path d="M3.2 19.5V17.2L5.6 14.5H12.4L14.8 17.2V19.5" stroke={color} strokeWidth="1.8" />
    <circle cx="16.5" cy="8.8" r="2.5" stroke={color} strokeWidth="1.6" />
    <path d="M16 14.5H19.2L21 16.8V19.2" stroke={color} strokeWidth="1.6" />
  </svg>
);

/**
 * 4-Panel Noir Comic Strip / Storyboard Icon (Replaces `📖`)
 */
export const IconComic: React.FC<GameIconProps> = ({
  size = 14,
  color = 'currentColor',
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    <rect x="3" y="4" width="18" height="16" stroke={color} strokeWidth="1.8" />
    <line x1="13" y1="4" x2="10.5" y2="20" stroke={color} strokeWidth="1.6" />
    <line x1="3" y1="12" x2="21" y2="12" stroke={color} strokeWidth="1.6" />
  </svg>
);

/**
 * Audio Speaker Active (Replaces `🔊`)
 */
export const IconAudioOn: React.FC<GameIconProps> = ({
  size = 14,
  color = 'currentColor',
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    <polygon points="3,9 7.5,9 13,4.5 13,19.5 7.5,15 3,15" stroke={color} strokeWidth="1.8" fill="none" />
    <path d="M16.5 8.8C17.8 10.2 17.8 13.8 16.5 15.2" stroke={color} strokeWidth="1.8" strokeLinecap="square" />
    <path d="M19.5 6.2C21.8 9 21.8 15 19.5 17.8" stroke={color} strokeWidth="1.8" strokeLinecap="square" />
  </svg>
);

/**
 * Audio Speaker Muted (Replaces `🔇`)
 */
export const IconAudioMute: React.FC<GameIconProps> = ({
  size = 14,
  color = '#e03131',
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    <polygon points="3,9 7.5,9 13,4.5 13,19.5 7.5,15 3,15" stroke={color} strokeWidth="1.8" fill="none" />
    <path d="M16.5 9.2L21.5 14.8M21.5 9.2L16.5 14.8" stroke={color} strokeWidth="2" strokeLinecap="square" />
  </svg>
);

/**
 * Tactical Crosshair Play / Table Launch Emblem (Replaces `🎯` / `🌐` / `⚡`)
 */
export const IconCrosshairPlay: React.FC<GameIconProps> = ({
  size = 17,
  color = 'currentColor',
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    <circle cx="12" cy="12" r="8" stroke={color} strokeWidth="1.8" />
    <line x1="12" y1="1.8" x2="12" y2="5.5" stroke={color} strokeWidth="1.8" />
    <line x1="12" y1="18.5" x2="12" y2="22.2" stroke={color} strokeWidth="1.8" />
    <line x1="1.8" y1="12" x2="5.5" y2="12" stroke={color} strokeWidth="1.8" />
    <line x1="18.5" y1="12" x2="22.2" y2="12" stroke={color} strokeWidth="1.8" />
    <polygon points="10.2,8.8 15.8,12 10.2,15.2" fill={color} />
  </svg>
);

/**
 * Silicon AI Bot Processor Die (Replaces `🤖`)
 */
export const IconAiChip: React.FC<GameIconProps> = ({
  size = 15,
  color = 'currentColor',
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    <rect x="6" y="6" width="12" height="12" stroke={color} strokeWidth="1.8" />
    <rect x="9.5" y="9.5" width="5" height="5" fill={color} />
    <path
      d="M9 2.5V6M15 2.5V6M9 18V21.5M15 18V21.5M2.5 9H6M2.5 15H6M18 9H21.5M18 15H21.5"
      stroke={color}
      strokeWidth="1.7"
    />
  </svg>
);

/**
 * Punched Security Keycard / Private Room Access (Replaces `🔑`)
 */
export const IconKeycard: React.FC<GameIconProps> = ({
  size = 15,
  color = 'currentColor',
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    <polygon points="3,5 19,5 21,7 21,19 3,19" stroke={color} strokeWidth="1.8" fill="none" />
    <line x1="3" y1="9.5" x2="21" y2="9.5" stroke={color} strokeWidth="2" />
    <circle cx="7.5" cy="14.5" r="1.6" stroke={color} strokeWidth="1.6" />
    <path d="M12.5 14.5H17.5M15.5 14.5V16.8" stroke={color} strokeWidth="1.6" />
  </svg>
);

/**
 * Industrial P0 Emergency Beacon Siren (Replaces `🚨`)
 */
export const IconAlertSiren: React.FC<GameIconProps> = ({
  size = 30,
  color = '#e03131',
  accentColor = '#ffd275',
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 32 32" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    <path d="M16 2V6M5.5 6.5L8.5 9.5M26.5 6.5L23.5 9.5M2 16H6M26 16H30" stroke={accentColor} strokeWidth="2.2" strokeLinecap="square" />
    <path d="M9 24L10.8 12.5C11.1 10.4 13 9 16 9C19 9 20.9 10.4 21.2 12.5L23 24H9Z" fill="rgba(224, 49, 49, 0.28)" stroke={color} strokeWidth="2.2" />
    <rect x="6" y="24" width="20" height="4.5" fill="#181210" stroke={color} strokeWidth="2" />
    <line x1="14" y1="14" x2="14" y2="20" stroke={accentColor} strokeWidth="2" />
  </svg>
);

/**
 * Distributed Server Node Telemetry Blade (Replaces `⚡/☁️/🖥️`)
 */
export const IconServerNode: React.FC<GameIconProps> = ({
  size = 12,
  color = 'currentColor',
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    <rect x="3" y="4" width="18" height="6.5" stroke={color} strokeWidth="1.8" />
    <rect x="3" y="13.5" width="18" height="6.5" stroke={color} strokeWidth="1.8" />
    <circle cx="7" cy="7.2" r="1.3" fill={color} />
    <circle cx="7" cy="16.8" r="1.3" fill={color} />
    <line x1="11.5" y1="7.2" x2="17.5" y2="7.2" stroke={color} strokeWidth="1.6" />
    <line x1="11.5" y1="16.8" x2="17.5" y2="16.8" stroke={color} strokeWidth="1.6" />
  </svg>
);

/**
 * Suspect Bust Silhouette (Replaces `👤`)
 */
export const IconSuspectUser: React.FC<GameIconProps> = ({
  size = 13,
  color = 'currentColor',
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    <circle cx="12" cy="7.8" r="3.6" stroke={color} strokeWidth="1.8" />
    <path d="M4.5 20V16.8L7.5 13.8H16.5L19.5 16.8V20" stroke={color} strokeWidth="1.8" />
  </svg>
);

/**
 * Urgent Inter-Office Dispatch Seal (Replaces `📨`)
 */
export const IconDispatchMail: React.FC<GameIconProps> = ({
  size = 18,
  color = '#f0a830',
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    <rect x="2.5" y="5" width="19" height="14" stroke={color} strokeWidth="1.8" fill="rgba(240, 168, 48, 0.12)" />
    <path d="M3 6L12 13L21 6" stroke={color} strokeWidth="1.8" />
  </svg>
);


/**
 * Diegetic Widescreen Fullscreen Toggle Icon ([⛶])
 */
export const IconFullscreen: React.FC<GameIconProps & { active?: boolean }> = ({
  size = 14,
  color = 'currentColor',
  active = false,
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    {active ? (
      <path
        d="M9 4V9H4M15 4V9H20M9 20V15H4M15 20V15H20"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="square"
      />
    ) : (
      <path
        d="M4 9V4H9M20 9V4H15M4 15V20H9M20 15V20H15"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="square"
      />
    )}
  </svg>
);

/**
 * Rotating Smartphone Landscape Gate Emblem
 */
export const IconRotateLandscape: React.FC<GameIconProps> = ({
  size = 56,
  color = '#ffd275',
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 64 64" fill="none" style={{ flexShrink: 0, ...style }} aria-hidden="true">
    <rect x="19" y="8" width="26" height="48" rx="4" stroke={color} strokeWidth="2.5" fill="rgba(240, 168, 48, 0.08)" />
    <line x1="28" y1="13" x2="36" y2="13" stroke={color} strokeWidth="2" strokeLinecap="round" />
    <circle cx="32" cy="50" r="2" fill={color} />
    <path d="M51 20C55.5 24.5 57 31 54.5 37" stroke="#f0a830" strokeWidth="2.2" strokeLinecap="round" />
    <path d="M51 37L55 38L57 34" stroke="#f0a830" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
