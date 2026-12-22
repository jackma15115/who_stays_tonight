import React, { useState } from 'react';
import {
  RANK_DELTA,
  RANK_TIERS,
  WORK_APPS,
  WORK_APP_META,
  type GameMode,
  type Lang,
} from '@shared/constants.ts';
import { t } from '@shared/i18n.ts';

export interface ComicIntroModalProps {
  open: boolean;
  lang: Lang;
  onClose: () => void;
}

const INTRO_SEEN_KEY = 'ol_comic_intro_seen';
const MODE_ORDER: readonly GameMode[] = ['classic', 'devil', 'chaos', 'dice'];

interface GraphicNovelPanelSpec {
  num: string;
  img: string;
  altZh: string;
  altEn: string;
  balloon: {
    x: number;
    y: number;
    w: number;
    h: number;
    tailPoints: string;
    isShout?: boolean;
    linesZh: string[];
    linesEn: string[];
  };
}

const GRAPHIC_NOVEL_PANELS: readonly GraphicNovelPanelSpec[] = [
  {
    num: '01',
    img: '/textures/comic/panel_1.jpg',
    altZh: '第一格：深夜出了大篓子',
    altEn: 'Panel 1: Midnight Disaster',
    balloon: {
      x: 244,
      y: 12,
      w: 382,
      h: 56,
      tailPoints: '278,68 242,84 298,68',
      linesZh: ['“账目出了大篓子，今晚走不了……', '留一个人把烂摊子收完！”'],
      linesEn: ['"THE BOOKS BLEW UP TONIGHT...', 'ONE OF US STAYS TIL DAWN."'],
    },
  },
  {
    num: '02',
    img: '/textures/comic/panel_2.jpg',
    altZh: '第二格：四人同桌扣牌吹牛',
    altEn: 'Panel 2: Bluffing Around the Table',
    balloon: {
      x: 14,
      y: 11,
      w: 374,
      h: 56,
      tailPoints: '214,67 232,86 238,67',
      linesZh: ['“本轮真牌是【合同】——', '我扣两张真牌，你敢掀吗？”'],
      linesEn: ['"TRUE CARD IS [CONTRACT] —', 'TWO CLEAN CARDS. DARE TO CALL?"'],
    },
  },
  {
    num: '03',
    img: '/textures/comic/panel_3.jpg',
    altZh: '第三格：拍桌掀牌当面拆穿',
    altEn: 'Panel 3: Calling the Bluff!',
    balloon: {
      x: 14,
      y: 11,
      w: 372,
      h: 58,
      tailPoints: '216,69 246,94 242,69',
      isShout: true,
      linesZh: ['“少在这装镇定——', '不信，直接开牌！”'],
      linesEn: ['"DROP THE ACT —', 'FLIP THEM OVER!"'],
    },
  },
  {
    num: '04',
    img: '/textures/comic/panel_4.jpg',
    altZh: '第四格：硬着头皮点开未读红点',
    altEn: 'Panel 4: Opening an Unread Alert',
    balloon: {
      x: 356,
      y: 12,
      w: 270,
      h: 64,
      tailPoints: '382,76 364,100 404,76',
      linesZh: ['“七条未读藏着一条加班通知…', '点中它就走不了了！”'],
      linesEn: ['"7 UNREAD ALERTS, 1 FATAL ORDER...', 'TAP WRONG AND YOU STAY!"'],
    },
  },
];

const GraphicNovelPanelSvg: React.FC<{ panel: GraphicNovelPanelSpec; lang: Lang }> = ({
  panel,
  lang,
}) => {
  const { balloon } = panel;
  const lines = lang === 'zh' ? balloon.linesZh : balloon.linesEn;
  const cx = balloon.x + balloon.w / 2;
  const isShout = Boolean(balloon.isShout);

  return (
    <svg
      viewBox="0 0 640 360"
      width="100%"
      height="100%"
      role="img"
      aria-label={lang === 'zh' ? panel.altZh : panel.altEn}
      style={{ display: 'block', width: '100%', height: '100%' }}
    >
      <defs>
        <pattern
          id={`halftone_${panel.num}`}
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(20)"
        >
          <circle cx="2" cy="2" r="0.85" fill="#090807" opacity="0.16" />
        </pattern>
        <linearGradient id={`vignette_${panel.num}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#050506" stopOpacity="0.34" />
          <stop offset="28%" stopColor="#050506" stopOpacity="0" />
          <stop offset="82%" stopColor="#050506" stopOpacity="0" />
          <stop offset="100%" stopColor="#050506" stopOpacity="0.42" />
        </linearGradient>
      </defs>

      {/* Genuine Seinen-Noir Inked Illustration */}
      <image
        href={panel.img}
        x="0"
        y="0"
        width="640"
        height="360"
        preserveAspectRatio="xMidYMid slice"
      />

      {/* Subtle Print Halftone Grain & Edge Ink Vignette */}
      <rect width="640" height="360" fill={`url(#halftone_${panel.num})`} />
      <rect width="640" height="360" fill={`url(#vignette_${panel.num})`} />

      {/* Crisp Stylized Comic Speech Balloon in Negative Space */}
      <g>
        {/* Hard Noir Ink Drop Shadow */}
        <rect
          x={balloon.x + 4}
          y={balloon.y + 4}
          width={balloon.w}
          height={balloon.h}
          rx={isShout ? 2 : 8}
          fill="#070606"
          opacity="0.9"
        />
        {/* Pointer Tail */}
        <polygon
          points={balloon.tailPoints}
          fill={isShout ? '#fff5eb' : '#f6efe0'}
          stroke="#090807"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        {/* Balloon Body */}
        <rect
          x={balloon.x}
          y={balloon.y}
          width={balloon.w}
          height={balloon.h}
          rx={isShout ? 2 : 8}
          fill={isShout ? '#fff5eb' : '#f6efe0'}
          stroke={isShout ? '#c92a2a' : '#090807'}
          strokeWidth={isShout ? '3.5' : '3'}
        />
        {/* Cover seam where tail joins balloon */}
        <rect
          x={balloon.x + 3}
          y={balloon.y + balloon.h - 4}
          width={balloon.w - 6}
          height="5"
          fill={isShout ? '#fff5eb' : '#f6efe0'}
        />
        {isShout && (
          <rect
            x={balloon.x}
            y={balloon.y}
            width="6"
            height={balloon.h}
            fill="#c92a2a"
          />
        )}

        {/* Concise 2-Line Graphic Novel Dialogue */}
        {lines.map((line, idx) => (
          <text
            key={idx}
            x={cx}
            y={balloon.y + (lines.length === 1 ? balloon.h * 0.62 : 24 + idx * 21)}
            textAnchor="middle"
            fill={isShout && idx === 1 ? '#b91c1c' : '#0b0908'}
            fontFamily="'Noto Sans SC', 'PingFang SC', 'Oswald', sans-serif"
            fontWeight="900"
            fontSize={lang === 'zh' ? '15.5' : '13.6'}
            letterSpacing={lang === 'zh' ? '0.4' : '0.5'}
          >
            {line}
          </text>
        ))}
      </g>

      {/* Diegetic Issue Panel Stamp */}
      <g transform="translate(588, 326)">
        <rect
          x="0"
          y="0"
          width="40"
          height="22"
          fill="#090807"
          stroke="#e8dcc4"
          strokeWidth="1.8"
        />
        <text
          x="20"
          y="15.5"
          textAnchor="middle"
          fill="#f0a830"
          fontFamily="'JetBrains Mono', monospace"
          fontWeight="900"
          fontSize="12"
          letterSpacing="1"
        >
          {panel.num}
        </text>
      </g>
    </svg>
  );
};

export const ComicIntroModal: React.FC<ComicIntroModalProps> = ({ open, lang, onClose }) => {
  const L = t(lang);
  const [activeTab, setActiveTab] = useState<'comic' | 'rules'>('comic');

  if (!open) return null;

  const finishAndClose = () => {
    try {
      localStorage.setItem(INTRO_SEEN_KEY, '1');
    } catch {
      /* ignore */
    }
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      onClick={finishAndClose}
      style={{
        background: 'rgba(4, 4, 6, 0.92)',
        padding: 'clamp(8px, 1.8vw, 20px)',
      }}
    >
      <div
        className="modal-card comic-graphic-novel-sheet"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 980,
          maxHeight: '94vh',
          display: 'flex',
          flexDirection: 'column',
          background: '#12100e',
          color: '#eae0cc',
          border: '2.5px solid #e8dcc4',
          borderRadius: 0,
          boxShadow: '10px 12px 0 #9e1b1e, 0 32px 84px rgba(0, 0, 0, 0.95)',
          overflow: 'hidden',
          position: 'relative',
        }}
      >
        {/* Graphic Novel Issue Masthead */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '8px 14px',
            background: '#080706',
            color: '#f5eedc',
            borderBottom: '2px solid #e8dcc4',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              style={{
                background: '#c92a2a',
                color: '#fff',
                fontWeight: 900,
                fontSize: 10.5,
                padding: '2px 8px',
                letterSpacing: 1.5,
                fontFamily: "'JetBrains Mono', monospace",
              }}
            >
              NOIR #00
            </span>
            <span
              style={{
                fontWeight: 900,
                fontSize: 'clamp(15px, 2vw, 19px)',
                letterSpacing: 0.9,
              }}
            >
              {lang === 'zh' ? '下班别走 · 牌局序章' : 'WHO STAYS TONIGHT · Prologue'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div
              className="tab-row"
              style={{
                margin: 0,
                display: 'inline-flex',
                gap: 4,
                background: 'transparent',
                padding: 0,
              }}
            >
              <button
                type="button"
                className={activeTab === 'comic' ? 'active' : ''}
                onClick={() => setActiveTab('comic')}
                style={{
                  borderRadius: 0,
                  padding: '4px 11px',
                  fontSize: 11.5,
                  fontWeight: 900,
                  letterSpacing: 0.8,
                  background: activeTab === 'comic' ? '#e8dcc4' : '#171412',
                  color: activeTab === 'comic' ? '#080706' : '#bfb5a2',
                  border: '1.5px solid #e8dcc4',
                }}
              >
                {lang === 'zh' ? '四格漫画' : '4-PANEL'}
              </button>
              <button
                type="button"
                className={activeTab === 'rules' ? 'active' : ''}
                onClick={() => setActiveTab('rules')}
                style={{
                  borderRadius: 0,
                  padding: '4px 11px',
                  fontSize: 11.5,
                  fontWeight: 900,
                  letterSpacing: 0.8,
                  background: activeTab === 'rules' ? '#e8dcc4' : '#171412',
                  color: activeTab === 'rules' ? '#080706' : '#bfb5a2',
                  border: '1.5px solid #574e42',
                }}
              >
                {lang === 'zh' ? '玩法速查' : 'RULES'}
              </button>
            </div>

            <button
              type="button"
              onClick={finishAndClose}
              aria-label="Close"
              style={{
                background: 'transparent',
                border: '1.5px solid #574e42',
                borderRadius: 0,
                color: '#f5eedc',
                fontWeight: 900,
                fontSize: 13,
                padding: '3px 9px',
                cursor: 'pointer',
              }}
            >
              ✕
            </button>
          </div>
        </div>

        {/* 2x2 Inked Graphic-Novel Page with Angled Ink Gutters */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: 'clamp(8px, 1.3vw, 13px)',
            background:
              'radial-gradient(circle at 50% 50%, #1c1814 0%, #0d0b09 100%)',
          }}
        >
          {activeTab === 'comic' ? (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 380px), 1fr))',
                gap: 'clamp(8px, 1.1vw, 12px)',
              }}
            >
              {GRAPHIC_NOVEL_PANELS.map((panel, idx) => (
                <div
                  key={panel.num}
                  style={{
                    position: 'relative',
                    aspectRatio: '16 / 9',
                    background: '#070606',
                    border: '2.5px solid #e8dcc4',
                    boxShadow: '4px 5px 0 #050404',
                    overflow: 'hidden',
                    transform: idx % 2 === 0 ? 'skewX(-0.4deg)' : 'skewX(0.4deg)',
                  }}
                >
                  <GraphicNovelPanelSvg panel={panel} lang={lang} />
                </div>
              ))}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, color: '#eae0cc' }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                  gap: 8,
                }}
              >
                {MODE_ORDER.map((mode, idx) => (
                  <div
                    key={mode}
                    style={{
                      background: '#171411',
                      border: '2px solid #e8dcc4',
                      padding: '10px 12px',
                      boxShadow: '3px 3px 0 #050404',
                    }}
                  >
                    <div
                      style={{
                        fontWeight: 900,
                        fontSize: 14,
                        color: '#f0a830',
                        marginBottom: 4,
                      }}
                    >
                      0{idx + 1} // {L.modes[mode].name}
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        color: '#dfd4be',
                        lineHeight: 1.45,
                        fontWeight: 600,
                      }}
                    >
                      {L.modes[mode].desc}
                    </div>
                  </div>
                ))}
              </div>

              <div
                style={{
                  background: '#090807',
                  color: '#f5eedc',
                  border: '2px solid #c92a2a',
                  padding: '10px 12px',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <strong style={{ color: '#ff6b6b', fontSize: 13 }}>
                  {lang === 'zh'
                    ? '7 个未读红点：6 条无关消息 · 1 条加班通知'
                    : '1/7 PHONE ROULETTE: 6 SAFE · 1 FATAL P0'}
                </strong>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {WORK_APPS.map((appId) => (
                    <span
                      key={appId}
                      style={{
                        padding: '2px 8px',
                        fontSize: 11,
                        fontWeight: 800,
                        background: '#191614',
                        border: '1px solid #574e42',
                        color: '#eae0cc',
                      }}
                    >
                      {WORK_APP_META[appId].label}
                    </span>
                  ))}
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 6,
                  justifyContent: 'space-between',
                  fontSize: 11,
                  fontWeight: 800,
                }}
              >
                {RANK_TIERS.map((tier) => (
                  <span
                    key={tier.id}
                    style={{
                      background: '#171411',
                      border: '1.5px solid #574e42',
                      color: tier.color,
                      padding: '4px 8px',
                    }}
                  >
                    {tier.name[lang]} ({tier.minRp}+)
                  </span>
                ))}
                <span style={{ alignSelf: 'center', color: '#f0a830' }}>
                  RP +{RANK_DELTA.onlineWin} / {RANK_DELTA.onlineLoss}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Sharp Graphic-Novel Action Footer */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '8px 14px',
            background: '#080706',
            borderTop: '2px solid #e8dcc4',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <span
            style={{
              fontSize: 11,
              fontWeight: 800,
              color: '#b8ad99',
              fontFamily: "'JetBrains Mono', monospace",
              letterSpacing: 0.5,
            }}
          >
            {lang === 'zh'
              ? '[SPACE] 出牌 · [Q] 不信开牌 · 晃动鼠标点头/摇头'
              : '[SPACE] PLAY CARDS · [Q] CALL LIAR · WIGGLE MOUSE TO NOD/SHAKE'}
          </span>
          <button
            type="button"
            onClick={finishAndClose}
            aria-label={lang === 'zh' ? '坐上牌桌 · 进入办公室' : 'Take Your Seat · Enter Office'}
            style={{
              background: '#c92a2a',
              color: '#fff8eb',
              border: '2px solid #e8dcc4',
              borderRadius: 0,
              padding: '8px 22px',
              fontWeight: 900,
              fontSize: 14,
              letterSpacing: 0.9,
              cursor: 'pointer',
              boxShadow: '3px 3px 0 #f0a830',
            }}
          >
            {lang === 'zh' ? '入座开局 →' : 'TAKE SEAT · Enter Office →'}
          </button>
        </div>
      </div>
    </div>
  );
};
