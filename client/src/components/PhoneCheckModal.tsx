import React, { useEffect, useMemo, useRef, useState } from 'react';
import { WORK_APP_META, WORK_APPS, type Lang, type WorkAppId } from '@shared/constants.ts';
import { t } from '@shared/i18n.ts';
import type { PhoneResultInfo, PublicGameState } from '@shared/protocol.ts';
import { soundEngine } from '../audio/SoundEngine.ts';

export interface PhoneCheckModalProps {
  lang: Lang;
  state?: PublicGameState;
  mySeat?: number;
  onPickApp?: (app: WorkAppId) => void;
  onSelectApp?: (app: WorkAppId) => void;
  isMyTurn?: boolean;
  victimName?: string;
  checkedApps?: WorkAppId[];
  lastResult?: PhoneResultInfo | null;
  onTapApp?: (app: WorkAppId) => void;
  phase?: 'phone_check' | 'phone_result';
  pendingSync?: boolean;
}

const APP_SUBTITLE: Record<WorkAppId, { zh: string; en: string }> = {
  slack:    { zh: '工作频道', en: 'Team Channel' },
  teams:    { zh: '语音来电', en: 'Missed Call' },
  gchat:    { zh: '项目群聊', en: 'Group Chat' },
  lark:     { zh: '私信通知', en: 'Direct Msg' },
  gmail:    { zh: '加急信件', en: 'Urgent Mail' },
  whatsapp: { zh: '外部联络', en: 'Client Line' },
  wechat:   { zh: '未听语音', en: '59s Voice' },
};

const APP_SQUIRCLE_GRADIENT: Record<WorkAppId, string> = {
  slack:    'linear-gradient(145deg, #611f69 0%, #330c38 100%)',
  teams:    'linear-gradient(145deg, #6264a7 0%, #393b78 100%)',
  gchat:    'linear-gradient(145deg, #00c250 0%, #007d34 100%)',
  lark:     'linear-gradient(145deg, #38bdf8 0%, #1e40af 100%)',
  gmail:    'linear-gradient(145deg, #ef4444 0%, #991b1b 100%)',
  whatsapp: 'linear-gradient(145deg, #25d366 0%, #0e8a40 100%)',
  wechat:   'linear-gradient(145deg, #07c160 0%, #04783a 100%)',
};

function renderAppVectorGlyph(appId: WorkAppId, size = 29): React.ReactNode {
  switch (appId) {
    case 'slack':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <rect x="6" y="13" width="8" height="3.4" rx="1.7" fill="#36C5F0" />
          <circle cx="12.3" cy="9.4" r="1.9" fill="#36C5F0" />
          <rect x="15.6" y="6" width="3.4" height="8" rx="1.7" fill="#2EB67D" />
          <circle cx="22.6" cy="12.3" r="1.9" fill="#2EB67D" />
          <rect x="18" y="15.6" width="8" height="3.4" rx="1.7" fill="#ECB22E" />
          <circle cx="19.7" cy="22.6" r="1.9" fill="#ECB22E" />
          <rect x="13" y="18" width="3.4" height="8" rx="1.7" fill="#E01E5A" />
          <circle cx="9.4" cy="19.7" r="1.9" fill="#E01E5A" />
        </svg>
      );
    case 'teams':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <circle cx="21.5" cy="10" r="2.8" fill="#c7d2fe" />
          <path
            d="M17.5 14.5h7a2.5 2.5 0 0 1 2.5 2.5v4.2a3.8 3.8 0 0 1-3.8 3.8h-2.4a3.3 3.3 0 0 1-3.3-3.3v-7.2Z"
            fill="#a5b4fc"
          />
          <rect x="5" y="9" width="14" height="14" rx="3.2" fill="#ffffff" />
          <path d="M8.8 13h6.4v1.8h-2.2V20h-2v-5.2H8.8V13Z" fill="#393b78" />
        </svg>
      );
    case 'gchat':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <path
            d="M10 7.5h13A3.5 3.5 0 0 1 26.5 11v7a3.5 3.5 0 0 1-3.5 3.5h-7.5l-4.5 3.8V21.5H10A3.5 3.5 0 0 1 6.5 18v-7A3.5 3.5 0 0 1 10 7.5Z"
            fill="#ffffff"
          />
          <rect x="10.5" y="12" width="11" height="2" rx="1" fill="#008a3a" />
          <rect x="10.5" y="15.8" width="7.2" height="2" rx="1" fill="#00ac47" />
        </svg>
      );
    case 'lark':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <path
            d="M6.5 11.2 16.4 7l3.2 7.4 6.2-3.2-3.4 11.4c-.6 2-2.5 3.3-4.6 3.3H11L6.5 11.2Z"
            fill="#bae6fd"
            fillOpacity="0.45"
          />
          <path
            d="M7 9.5 19.2 14l7.3-4.2-4.8 12.6a4.4 4.4 0 0 1-4.1 2.8H9.8L14 18 7 9.5Z"
            fill="#ffffff"
          />
        </svg>
      );
    case 'gmail':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <rect x="5" y="8" width="22" height="16" rx="3" fill="#ffffff" />
          <path
            d="M6.5 9.8 16 16.8l9.5-7"
            stroke="#dc2626"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M7.4 22V11.2M24.6 22V11.2" stroke="#b91c1c" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );
    case 'whatsapp':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <path
            d="M16 6.2a9.6 9.6 0 0 0-8.3 14.4L6.4 25.8l5.4-1.4A9.6 9.6 0 1 0 16 6.2Z"
            stroke="#ffffff"
            strokeWidth="2.3"
            fill="rgba(255,255,255,0.14)"
          />
          <path
            d="M12.7 12.1c.3-.6.8-.6 1.2-.5l1 2.1c.1.3 0 .6-.3.9l-.5.5c.7 1.2 1.7 2.1 2.9 2.7l.6-.6c.3-.3.6-.3.9-.2l2 .9c.2.4.1.9-.4 1.3-.8.7-2 1-3.2.5-2.6-1-4.8-3.1-5.8-5.6-.4-1-.1-1.6.6-2Z"
            fill="#ffffff"
          />
        </svg>
      );
    case 'wechat':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <ellipse cx="13.5" cy="13.5" rx="7.5" ry="6.2" fill="#ffffff" />
          <circle cx="11.1" cy="12.5" r="1" fill="#04783a" />
          <circle cx="15.8" cy="12.5" r="1" fill="#04783a" />
          <ellipse cx="20" cy="18.6" rx="6.2" ry="5.1" fill="#bbf7d0" stroke="#04783a" strokeWidth="1.1" />
          <circle cx="18.1" cy="18" r="0.85" fill="#04783a" />
          <circle cx="21.8" cy="18" r="0.85" fill="#04783a" />
        </svg>
      );
  }
}

const BREATH_HOLD_UNLOCK_MS = 1_080;
const SAFETY_UNLOCK_MS = 3_600;

export const PhoneCheckModal: React.FC<PhoneCheckModalProps> = ({
  lang,
  state,
  mySeat,
  onPickApp,
  onSelectApp,
  isMyTurn,
  victimName,
  checkedApps,
  lastResult,
  onTapApp,
  phase,
  pendingSync = false,
}) => {
  const L = t(lang);
  const [tappingApp, setTappingApp] = useState<WorkAppId | null>(null);
  const [botHoverApp, setBotHoverApp] = useState<WorkAppId | null>(null);
  const [botLocked, setBotLocked] = useState(false);
  const dispatchTimerRef = useRef<number | null>(null);

  const effectivePhase: 'phone_check' | 'phone_result' | null =
    phase ??
    (state && (state.phase === 'phone_check' || state.phase === 'phone_result')
      ? state.phase
      : null);

  const punishedSeatObj =
    state && state.punishedSeat !== null ? state.seats[state.punishedSeat] : undefined;

  const effectiveCheckedApps: WorkAppId[] = checkedApps ?? punishedSeatObj?.checkedApps ?? [];
  const effectiveResult: PhoneResultInfo | null = lastResult ?? state?.phoneResult ?? null;
  const effectiveVictimName: string =
    victimName ??
    (punishedSeatObj?.name
      ? punishedSeatObj.name.replace(/^\[AI\]\s*/i, '').replace(/\s*\(Lv\.\d+\)\s*$/i, '')
      : lang === 'zh'
        ? '对手'
        : 'Player');
  const effectiveIsMyTurn: boolean =
    isMyTurn ??
    (state !== undefined && mySeat !== undefined && state.punishedSeat === mySeat);

  const handleTap = onTapApp ?? onPickApp ?? onSelectApp;

  const availableApps = useMemo(
    () => WORK_APPS.filter((a) => !effectiveCheckedApps.includes(a)),
    [effectiveCheckedApps],
  );

  const checkedCount = effectiveCheckedApps.length;
  const remainingCount = Math.max(1, WORK_APPS.length - checkedCount);
  const dangerPct = Math.round((1 / remainingCount) * 100);
  const isHighTension = remainingCount <= 4;
  const isExtremeTension = remainingCount <= 2;
  const isBomb = effectivePhase === 'phone_result' && Boolean(effectiveResult?.hitBomb);
  const isSafe =
    effectivePhase === 'phone_result' && Boolean(effectiveResult && !effectiveResult.hitBomb);
  const isTapLocked = tappingApp !== null || pendingSync;
  const heartBpm = 88 + checkedCount * 14;

  // Reset per-phase state
  useEffect(() => {
    setTappingApp(null);
    setBotLocked(false);
    if (dispatchTimerRef.current !== null) {
      window.clearTimeout(dispatchTimerRef.current);
      dispatchTimerRef.current = null;
    }
  }, [
    effectivePhase,
    effectiveCheckedApps.length,
    effectiveResult?.app,
    effectiveResult?.hitBomb,
    state?.punishedSeat,
  ]);

  // Continuous accelerating heartbeat audio loop during phone_check!
  useEffect(() => {
    if (effectivePhase === 'phone_check' && !tappingApp && !botLocked) {
      soundEngine.startHeartbeatLoop(heartBpm);
    } else {
      soundEngine.stopHeartbeatLoop();
    }
    return () => {
      soundEngine.stopHeartbeatLoop();
    };
  }, [effectivePhase, heartBpm, tappingApp, botLocked]);

  // Bot trembling finger hesitation across red-dot apps (0..2.9s hover -> 2.9..4.4s breathless vibration lock!)
  useEffect(() => {
    if (effectivePhase !== 'phone_check' || effectiveIsMyTurn || availableApps.length === 0) {
      setBotHoverApp(null);
      setBotLocked(false);
      return;
    }
    let step = 0;
    setBotHoverApp(availableApps[0]);
    const hoverInterval = window.setInterval(() => {
      step += 1;
      const next = availableApps[(step * 2 + 1) % availableApps.length];
      setBotHoverApp(next);
    }, 560);

    const lockTimer = window.setTimeout(() => {
      window.clearInterval(hoverInterval);
      setBotLocked(true);
      soundEngine.playPhoneSuspenseBuzz();
    }, 2_850);

    return () => {
      window.clearInterval(hoverInterval);
      window.clearTimeout(lockTimer);
    };
  }, [effectivePhase, effectiveIsMyTurn, state?.punishedSeat, availableApps.length]);

  useEffect(() => {
    if (!tappingApp) return;
    const timerId = window.setTimeout(() => {
      setTappingApp(null);
    }, SAFETY_UNLOCK_MS);
    return () => window.clearTimeout(timerId);
  }, [tappingApp]);

  if (!effectivePhase) return null;
  if (state && state.punishedSeat === null && victimName === undefined) return null;

  const onAppClick = (appId: WorkAppId) => {
    if (!effectiveIsMyTurn || effectivePhase !== 'phone_check') return;
    if (effectiveCheckedApps.includes(appId) || isTapLocked) return;

    // 1.1s breathless smartphone vibration suspense hold before dispatching!
    setTappingApp(appId);
    soundEngine.playPhoneSuspenseBuzz();
    const isWebdriver = typeof navigator !== 'undefined' && Boolean(navigator.webdriver);
    const holdMs = isWebdriver ? 240 : BREATH_HOLD_UNLOCK_MS;
    dispatchTimerRef.current = window.setTimeout(() => {
      dispatchTimerRef.current = null;
      handleTap?.(appId);
    }, holdMs);
  };

  const resultApp: WorkAppId = effectiveResult?.app ?? 'wechat';
  const resultAppMeta = WORK_APP_META[resultApp];
  const resultMsgText = isBomb ? L.bombMsgs[resultApp] : L.safeMsgs[resultApp];
  const beatPeriodSec = (60 / heartBpm).toFixed(2);

  return (
    <div
      className="phone-overlay"
      style={{
        backdropFilter: 'blur(12px)',
        background: isBomb
          ? 'radial-gradient(circle at center, rgba(185, 20, 20, 0.78), rgba(4, 4, 6, 0.97))'
          : tappingApp || botLocked
            ? 'radial-gradient(circle at center, rgba(95, 18, 18, 0.58), rgba(3, 3, 5, 0.96))'
            : 'radial-gradient(circle at center, rgba(58, 14, 14, 0.42), rgba(4, 4, 7, 0.93))',
      }}
    >
      <style>{`
        @keyframes olHeartbeatScreen {
          0%, 100% { opacity: 0.24; transform: scale(1); }
          14% { opacity: 0.72; transform: scale(1.012); }
          28% { opacity: 0.30; transform: scale(1); }
          42% { opacity: 0.58; transform: scale(1.008); }
        }
        @keyframes olVibrateHold {
          0%, 100% { transform: translate3d(0, 0, 0) scale(1.025); }
          20% { transform: translate3d(-3px, 1.5px, 0) rotate(-0.6deg) scale(1.025); }
          40% { transform: translate3d(3px, -1.5px, 0) rotate(0.6deg) scale(1.025); }
          60% { transform: translate3d(-2.5px, -1px, 0) rotate(-0.4deg) scale(1.025); }
          80% { transform: translate3d(2.5px, 1.5px, 0) rotate(0.4deg) scale(1.025); }
        }
        @keyframes olBadgeTremble {
          0%, 100% { transform: translate(0, 0) rotate(0deg) scale(1); }
          25% { transform: translate(-1.4px, -1px) rotate(-6deg) scale(1.07); }
          50% { transform: translate(1.5px, 0.8px) rotate(6deg) scale(1.1); }
          75% { transform: translate(-1.2px, 0.9px) rotate(-4deg) scale(1.05); }
        }
        @keyframes olCrimsonStrobe {
          0% { opacity: 0.95; transform: translate3d(-6px, 3px, 0); }
          20% { opacity: 0.3; transform: translate3d(6px, -3px, 0); }
          40% { opacity: 0.88; transform: translate3d(-4px, 2px, 0); }
          100% { opacity: 0.38; transform: translate3d(0, 0, 0); }
        }
        @keyframes olScanBar {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(100%); }
        }
      `}</style>

      {/* Full-Screen Pulsing Heartbeat Crimson Vignette */}
      {effectivePhase === 'phone_check' && (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            inset: 0,
            pointerEvents: 'none',
            zIndex: 0,
            boxShadow:
              tappingApp || botLocked
                ? 'inset 0 0 180px rgba(220, 38, 38, 0.72)'
                : isExtremeTension
                  ? 'inset 0 0 160px rgba(220, 38, 38, 0.58)'
                  : 'inset 0 0 120px rgba(185, 28, 28, 0.38)',
            animation: `olHeartbeatScreen ${beatPeriodSec}s ease-in-out infinite`,
          }}
        />
      )}

      {isBomb && (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            inset: 0,
            pointerEvents: 'none',
            zIndex: 0,
            background:
              'radial-gradient(circle at 50% 45%, rgba(239, 68, 68, 0.45), rgba(127, 29, 29, 0.2) 65%, transparent)',
            animation: 'olCrimsonStrobe 0.55s ease-out forwards',
          }}
        />
      )}

      {/* High-Stakes Smartphone Stage */}
      <div
        className={`phone-device phone-modal ${isBomb ? 'bomb-shake' : ''}`}
        style={{
          position: 'relative',
          zIndex: 1,
          width: '92vw',
          maxWidth: 386,
          background:
            'radial-gradient(circle at 50% 10%, rgba(56, 24, 20, 0.52) 0%, rgba(11, 10, 12, 0.98) 62%, #050507 100%)',
          border: isBomb
            ? '3.5px solid #ef4444'
            : isSafe
              ? '3.5px solid #22c55e'
              : tappingApp || botLocked || isExtremeTension
                ? '3.5px solid #dc2626'
                : '3px solid rgba(217, 119, 6, 0.65)',
          borderRadius: 38,
          padding: '12px 18px 18px',
          boxShadow: isBomb
            ? '0 0 84px rgba(239, 68, 68, 0.92), inset 0 0 28px rgba(239, 68, 68, 0.38)'
            : tappingApp || botLocked
              ? '0 0 60px rgba(220, 38, 38, 0.65), 0 26px 70px rgba(0, 0, 0, 0.95)'
              : '0 28px 76px rgba(0, 0, 0, 0.94), 0 0 36px rgba(185, 28, 28, 0.28)',
          animation:
            effectivePhase === 'phone_check' && (tappingApp || botLocked)
              ? 'olVibrateHold 0.16s linear infinite'
              : undefined,
        }}
      >
        {/* Top Phone Speaker & 02:47 Bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: 11.5,
            fontWeight: 800,
            color: '#f5efe6',
            padding: '0 4px 10px',
          }}
        >
          <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 900 }}>02:47</span>
          <div
            style={{
              padding: '2px 12px',
              borderRadius: 999,
              background: '#030304',
              border: '1px solid rgba(239, 68, 68, 0.38)',
              color: '#fca5a5',
              fontSize: 10.5,
              fontWeight: 800,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: isSafe ? '#22c55e' : '#ef4444',
                boxShadow: isSafe ? '0 0 8px #22c55e' : '0 0 9px #ef4444',
              }}
            />
            <span>{heartBpm} BPM</span>
          </div>
          <span style={{ color: '#ef4444', fontWeight: 900, fontSize: 11 }}>电量 3%</span>
        </div>

        {/* 7-Chamber Revolver-Style Danger Gauge */}
        <div
          style={{
            marginBottom: 12,
            padding: '10px 12px',
            borderRadius: 14,
            background: isBomb
              ? 'rgba(153, 27, 27, 0.48)'
              : isSafe
                ? 'rgba(20, 83, 45, 0.36)'
                : 'rgba(24, 14, 16, 0.92)',
            border: `1.5px solid ${
              isBomb
                ? '#ef4444'
                : isSafe
                  ? '#22c55e'
                  : isExtremeTension
                    ? 'rgba(239, 68, 68, 0.85)'
                    : 'rgba(239, 68, 68, 0.42)'
            }`,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              marginBottom: 8,
            }}
          >
            <span style={{ fontSize: 13.5, fontWeight: 900, color: '#fff7ed' }}>
              {effectivePhase === 'phone_result'
                ? isBomb
                  ? lang === 'zh'
                    ? `${effectiveVictimName} · 当场中招！`
                    : `${effectiveVictimName} · TRAPPED!`
                  : lang === 'zh'
                    ? `${effectiveVictimName} · 逃过一劫`
                    : `${effectiveVictimName} · SAFE`
                : effectiveIsMyTurn
                  ? L.phoneTitle
                  : lang === 'zh'
                    ? `${effectiveVictimName} 正在点未读...`
                    : `${effectiveVictimName} is choosing...`}
            </span>

            <span
              style={{
                padding: '3px 9px',
                borderRadius: 999,
                fontSize: 11.5,
                fontWeight: 900,
                background: isSafe
                  ? 'rgba(34, 197, 94, 0.25)'
                  : 'rgba(220, 38, 38, 0.38)',
                color: isSafe ? '#86efac' : '#fecaca',
                border: `1px solid ${isSafe ? '#22c55e' : '#ef4444'}`,
                whiteSpace: 'nowrap',
              }}
            >
              {effectivePhase === 'phone_check'
                ? lang === 'zh'
                  ? `中招率 1/${remainingCount} (${dangerPct}%)`
                  : `ODDS 1/${remainingCount} (${dangerPct}%)`
                : isBomb
                  ? lang === 'zh'
                    ? '今晚留守'
                    : 'ELIMINATED'
                  : lang === 'zh'
                    ? '安全过关'
                    : 'SURVIVED'}
            </span>
          </div>

          {/* 7 Chamber Pips: Green = Cleared Safe, Pulsing Red = Live Danger Chambers */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 5 }}>
            {WORK_APPS.map((appId, idx) => {
              const cleared = effectiveCheckedApps.includes(appId);
              const hitHere = isBomb && effectiveResult?.app === appId;
              return (
                <div
                  key={appId}
                  style={{
                    height: 7,
                    borderRadius: 999,
                    background: hitHere
                      ? '#ef4444'
                      : cleared
                        ? 'rgba(34, 197, 94, 0.55)'
                        : 'linear-gradient(90deg, #dc2626, #f97316)',
                    boxShadow:
                      !cleared || hitHere ? '0 0 8px rgba(239, 68, 68, 0.7)' : 'none',
                    opacity: cleared && !hitHere ? 0.45 : 1,
                  }}
                  title={`#${idx + 1}`}
                />
              );
            })}
          </div>
        </div>

        {/* PHASE A: PHONE_CHECK (Choosing or Breathless 1.1s Vibration Hold) */}
        {effectivePhase === 'phone_check' && (
          <>
            {tappingApp || botLocked ? (
              <div
                style={{
                  margin: '4px 0 14px',
                  padding: '11px 14px',
                  borderRadius: 12,
                  background: 'rgba(153, 27, 27, 0.34)',
                  border: '1.5px solid rgba(248, 113, 113, 0.75)',
                  color: '#fef2f2',
                  position: 'relative',
                  overflow: 'hidden',
                }}
                role="status"
                aria-live="assertive"
              >
                <div
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background:
                      'linear-gradient(90deg, transparent, rgba(248, 113, 113, 0.28), transparent)',
                    animation: 'olScanBar 0.65s linear infinite',
                  }}
                />
                <div style={{ fontSize: 13, fontWeight: 900, textAlign: 'center' }}>
                  {tappingApp
                    ? lang === 'zh'
                      ? `嗡—— 正在点开「${WORK_APP_META[tappingApp].label}」未读消息...`
                      : `Opening ${WORK_APP_META[tappingApp].label} alert...`
                    : lang === 'zh'
                      ? `${effectiveVictimName} 咬牙点下去了！正在展开消息...`
                      : `${effectiveVictimName} tapped! Revealing message...`}
                </div>
              </div>
            ) : (
              <p
                style={{
                  margin: '2px 2px 12px',
                  fontSize: 12.5,
                  lineHeight: 1.45,
                  color: isExtremeTension ? '#fca5a5' : '#d6ccc2',
                  fontWeight: isHighTension ? 700 : 500,
                  textAlign: 'center',
                }}
              >
                {effectiveIsMyTurn
                  ? remainingCount <= 2
                    ? lang === 'zh'
                      ? '只剩最后两个红点，五五开赌命——选一个点开！'
                      : 'Down to two red badges — 50/50 survival. Tap one!'
                    : L.phoneSubtitle
                  : lang === 'zh'
                    ? `${effectiveVictimName} 手指悬在红点上直发抖...`
                    : `${effectiveVictimName}'s finger trembles over the red badges...`}
              </p>
            )}

            <div className="app-grid" style={{ gap: '14px 10px', padding: '4px 0 8px' }}>
              {WORK_APPS.map((appId) => {
                const meta = WORK_APP_META[appId];
                const checked = effectiveCheckedApps.includes(appId);
                const isTapping = tappingApp === appId;
                const isBotTarget = !effectiveIsMyTurn && !checked && botHoverApp === appId;
                const trembleDuration = isExtremeTension ? '0.38s' : isHighTension ? '0.65s' : '1.15s';

                return (
                  <button
                    key={appId}
                    type="button"
                    className={`app-icon-btn ${checked ? 'checked' : ''} ${isTapping ? 'is-tapping' : ''}`}
                    disabled={!effectiveIsMyTurn || checked || isTapLocked}
                    onClick={() => onAppClick(appId)}
                    style={{
                      opacity: checked ? 0.38 : isTapLocked && !isTapping ? 0.35 : 1,
                      transform: isTapping || isBotTarget ? 'scale(1.1)' : 'scale(1)',
                      transition: 'transform 0.16s ease, opacity 0.16s ease',
                      cursor:
                        effectiveIsMyTurn && !checked && !isTapLocked ? 'pointer' : 'default',
                    }}
                  >
                    <div
                      className="app-square"
                      style={{
                        position: 'relative',
                        width: 60,
                        height: 60,
                        borderRadius: 17,
                        background: checked
                          ? 'linear-gradient(145deg, #171618 0%, #0b0a0c 100%)'
                          : APP_SQUIRCLE_GRADIENT[appId],
                        border: isTapping
                          ? '2.5px solid #fde047'
                          : isBotTarget
                            ? '2.5px solid #f87171'
                            : checked
                              ? '1.5px solid rgba(34, 197, 94, 0.45)'
                              : '1px solid rgba(255, 255, 255, 0.25)',
                        boxShadow:
                          isTapping || isBotTarget
                            ? '0 0 22px rgba(239, 68, 68, 0.85)'
                            : checked
                              ? 'none'
                              : '0 8px 18px rgba(0, 0, 0, 0.6)',
                      }}
                    >
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          opacity: checked ? 0.25 : 1,
                          filter: checked ? 'grayscale(1)' : 'none',
                        }}
                      >
                        {renderAppVectorGlyph(appId, 30)}
                      </span>

                      {!checked ? (
                        <i
                          className="red-dot"
                          style={{
                            top: -6,
                            right: -7,
                            width: 'auto',
                            minWidth: 24,
                            height: 19,
                            padding: '0 5px',
                            borderRadius: 999,
                            fontSize: 10,
                            fontWeight: 900,
                            background: isTapping ? '#eab308' : '#ef4444',
                            color: isTapping ? '#111827' : '#ffffff',
                            border: '2px solid #090807',
                            boxShadow: '0 2px 10px rgba(239, 68, 68, 0.9)',
                            animation: !isTapLocked
                              ? `olBadgeTremble ${trembleDuration} ease-in-out infinite`
                              : undefined,
                          }}
                        >
                          {isTapping ? '!' : '1'}
                        </i>
                      ) : (
                        <i
                          aria-hidden="true"
                          style={{
                            position: 'absolute',
                            top: -5,
                            right: -5,
                            width: 19,
                            height: 19,
                            borderRadius: '50%',
                            background: '#22c55e',
                            color: '#052e16',
                            fontStyle: 'normal',
                            fontSize: 11,
                            fontWeight: 900,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            border: '2px solid #090807',
                          }}
                        >
                          ✓
                        </i>
                      )}
                    </div>

                    <span
                      className="app-label"
                      style={{
                        fontSize: 11.5,
                        fontWeight: 700,
                        color: isTapping || isBotTarget ? '#fef08a' : checked ? '#6b7280' : '#f3f4f6',
                      }}
                    >
                      {meta.label}
                    </span>
                    <span
                      style={{
                        fontSize: 9.5,
                        color: checked ? '#4b5563' : '#9ca3af',
                        marginTop: -2,
                      }}
                    >
                      {checked
                        ? lang === 'zh'
                          ? '已排除'
                          : 'Cleared'
                        : APP_SUBTITLE[appId][lang]}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {/* PHASE B: PHONE_RESULT — Dramatic Expanded Incoming Notification Card */}
        {effectivePhase === 'phone_result' && (
          <div
            style={{
              margin: '6px 0 6px',
              padding: '16px 15px',
              borderRadius: 18,
              background: isBomb
                ? 'linear-gradient(165deg, rgba(127, 29, 29, 0.92), rgba(40, 8, 8, 0.96))'
                : 'linear-gradient(165deg, rgba(20, 83, 45, 0.72), rgba(10, 28, 18, 0.95))',
              border: `2px solid ${isBomb ? '#f87171' : '#4ade80'}`,
              boxShadow: isBomb
                ? '0 12px 36px rgba(239, 68, 68, 0.45)'
                : '0 12px 32px rgba(34, 197, 94, 0.25)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                marginBottom: 12,
              }}
            >
              <div
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 12,
                  background: APP_SQUIRCLE_GRADIENT[resultApp],
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                {renderAppVectorGlyph(resultApp, 24)}
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 12, color: '#d1d5db', fontWeight: 700 }}>
                  {resultAppMeta.label} · {lang === 'zh' ? '刚刚' : 'Just now'}
                </div>
                <div
                  style={{
                    fontSize: 15,
                    fontWeight: 900,
                    color: isBomb ? '#fecaca' : '#bbf7d0',
                  }}
                >
                  {isBomb
                    ? lang === 'zh'
                      ? '今晚留守通知（中招出局！）'
                      : 'STAY-BEHIND ORDER (OUT!)'
                    : lang === 'zh'
                      ? '无关消息 · 虚惊一场'
                      : 'Harmless Alert · Safe!'}
                </div>
              </div>
            </div>

            <div
              style={{
                padding: '12px 13px',
                borderRadius: 12,
                background: 'rgba(0, 0, 0, 0.46)',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                color: '#ffffff',
                fontSize: 13.5,
                lineHeight: 1.55,
                fontWeight: 700,
                marginBottom: 12,
              }}
            >
              {resultMsgText}
            </div>

            <div
              style={{
                textAlign: 'center',
                fontSize: 12.5,
                fontWeight: 900,
                letterSpacing: 1,
                color: isBomb ? '#fca5a5' : '#86efac',
              }}
            >
              {isBomb ? L.bombBanner : L.safeBanner}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default PhoneCheckModal;
