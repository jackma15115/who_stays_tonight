import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getCharacter, getOutfit } from '@shared/catalog.ts';
import { soundEngine } from '../audio/SoundEngine.ts';
import {
  DICE_COUNT,
  DICE_MAX_DRINKS,
  MAX_PLAY_CARDS,
  PHONE_CHECK_TIMEOUT_MS,
  QUICK_EMOJIS,
  TURN_TIMEOUT_MS,
  getRankTier,
  type AiDifficulty,
  type CardType,
  type GameMode,
  type Lang,
  type WorkAppId,
} from '@shared/constants.ts';
import { isBidHigher } from '@shared/gameEngine.ts';
import { t } from '@shared/i18n.ts';
import { IconFullscreen } from '../art/GameIcons.tsx';
import type { ChatMessage, PublicGameState } from '@shared/protocol.ts';
import { PhoneCheckModal } from './PhoneCheckModal.tsx';
import { useSettledPoints } from './useSettledPoints.ts';

export type PoseGesture = 'none' | 'nod' | 'shake' | 'stare' | 'shrug' | 'taunt';

export interface SeatPoseFrame {
  seat: number;
  yaw: number;
  pitch: number;
  lean: number;
  gesture: PoseGesture;
  lookAtSeat: number | null;
  ts: number;
}

export type LookControlMode = 'look' | 'orbit';

export interface FloatingReaction {
  id: string;
  seatIndex: number;
  text: string;
  isEmoji: boolean;
}

export interface SeatScreenPosition {
  seatIndex: number;
  x: number;
  y: number;
  visible: boolean;
}

export type HudConnectionState = 'connected' | 'reconnecting' | 'offline';

export type HudChatMessage = ChatMessage & {
  optimistic?: boolean;
};

export interface GameTableHUDProps {
  lang: Lang;
  state: PublicGameState;
  mySeat: number;
  myHand: CardType[];
  myDice?: number[];
  myRankPoints?: number;
  /** the player's own pay for this match, once it is settled */
  myPay?: number | null;
  aiDifficulty?: AiDifficulty;
  chatMessages?: HudChatMessage[];
  floatingReactions?: FloatingReaction[];
  seatPositions?: SeatScreenPosition[];
  isMuted?: boolean;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  // 500ms+ High-Latency UX props
  pingMs?: number | null;
  serverOffsetMs?: number;
  connectionState?: HudConnectionState;
  reconnectAttempt?: number;
  maxReconnectAttempts?: number;
  pendingActionLabel?: string | null;
  inGameError?: string | null;
  onDismissError?: () => void;
  onManualReconnect?: () => void;
  onCardSelectSound?: () => void;
  // Real-Time Pose Frame-Sync & Psychological Gaze UX props
  seatPoses?: Record<number, SeatPoseFrame>;
  localLookAtSeat?: number | null;
  lookControlMode?: LookControlMode;
  onTriggerGesture?: (gesture: PoseGesture, targetSeat?: number | null) => void;
  onToggleLookMode?: () => void;
  // Table gameplay callbacks
  onPlayCards: (cardIndices: number[]) => void;
  onCallLiar: () => void;
  onPickTarget: (targetSeat: number) => void;
  onDiceBid: (quantity: number, face: number) => void;
  onDiceCall: (callType: 'liar' | 'spot_on') => void;
  onPhoneTap: (app: WorkAppId) => void;
  onSendChat: (text: string) => void;
  onSendEmoji: (emoji: string) => void;
  onStartNow?: (difficulty: AiDifficulty) => void;
  onRematch?: () => void;
  onLeave: () => void;
  onToggleMute?: () => void;
  onOpenFriends?: () => void;
}

const MODE_STYLE: Record<GameMode, { icon: string; color: string }> = {
  classic: { icon: '🃏', color: '#fbbf24' },
  devil:   { icon: '😈', color: '#f87171' },
  chaos:   { icon: '🌀', color: '#e879f9' },
  dice:    { icon: '🎲', color: '#38bdf8' },
  items:   { icon: '◆', color: '#4ade80' },
};

interface CardVisualTheme {
  art: string;
  shortIndex: string;
  foilColor: string;
  foilBright: string;
  glowColor: string;
  isSpecialCard: boolean;
  cardTitle: { zh: string; en: string };
  plaqueTitle: { zh: string; en: string };
}

const CARD_VISUAL_META: Record<CardType, CardVisualTheme> = {
  PRD: {
    art: '/textures/cards/card_prd.jpg',
    shortIndex: '合同',
    foilColor: '#ef4444',
    foilBright: '#ff8585',
    glowColor: 'rgba(239, 68, 68, 0.46)',
    isSpecialCard: false,
    cardTitle: { zh: '签字合同', en: 'Contract' },
    plaqueTitle: { zh: '合同 · 签字正本', en: 'CONTRACT' },
  },
  DDL: {
    art: '/textures/cards/card_ddl.jpg',
    shortIndex: '账单',
    foilColor: '#f59e0b',
    foilBright: '#fcd34d',
    glowColor: 'rgba(245, 158, 11, 0.46)',
    isSpecialCard: false,
    cardTitle: { zh: '催款账单', en: 'Invoice' },
    plaqueTitle: { zh: '账单 · 催款通知', en: 'INVOICE' },
  },
  REPORT: {
    art: '/textures/cards/card_report.jpg',
    shortIndex: '档案',
    foilColor: '#38bdf8',
    foilBright: '#7dd3fc',
    glowColor: 'rgba(56, 189, 248, 0.46)',
    isSpecialCard: false,
    cardTitle: { zh: '机密档案', en: 'Dossier' },
    plaqueTitle: { zh: '档案 · 机密卷宗', en: 'DOSSIER' },
  },
  JOKER: {
    art: '/textures/cards/card_joker.jpg',
    shortIndex: '百搭',
    foilColor: '#fde047',
    foilBright: '#fef08a',
    glowColor: 'rgba(253, 224, 71, 0.5)',
    isSpecialCard: false,
    cardTitle: { zh: '百搭替牌', en: 'Wild Card' },
    plaqueTitle: { zh: '百搭 · 当真牌算', en: 'WILD CARD' },
  },
  DEVIL: {
    art: '/textures/cards/card_devil.jpg',
    shortIndex: '急件',
    foilColor: '#dc2626',
    foilBright: '#fca5a5',
    glowColor: 'rgba(220, 38, 38, 0.56)',
    isSpecialCard: true,
    cardTitle: { zh: '单张急件', en: 'Trap Card' },
    plaqueTitle: { zh: '急件 · 掀开连坐', en: 'TRAP SOLO' },
  },
  MASTER: {
    art: '/textures/cards/card_master.jpg',
    shortIndex: '点名',
    foilColor: '#c084fc',
    foilBright: '#e9d5ff',
    glowColor: 'rgba(192, 132, 252, 0.5)',
    isSpecialCard: true,
    cardTitle: { zh: '直接点名', en: 'Pick One' },
    plaqueTitle: { zh: '点名 · 指定受罚', en: 'PICK ONE' },
  },
  CHAOS: {
    art: '/textures/cards/card_chaos.jpg',
    shortIndex: '连坐',
    foilColor: '#f472b6',
    foilBright: '#fbcfe8',
    glowColor: 'rgba(244, 114, 182, 0.5)',
    isSpecialCard: true,
    cardTitle: { zh: '全场连坐', en: 'All-In' },
    plaqueTitle: { zh: '连坐 · 全员点红点', en: 'ALL-IN' },
  },
};

const PRIMARY_QUICK_EMOJIS = ['😅', '🤡', '🔥', '💀'] as const;
const EXTRA_QUICK_EMOJIS = QUICK_EMOJIS.filter(
  (e) => !(PRIMARY_QUICK_EMOJIS as readonly string[]).includes(e),
);

function cleanSeatDisplayName(rawName: string): string {
  const cleaned = rawName
    .replace(/^\[AI\]\s*/i, '')
    .replace(/\s*\(Lv\.\d+\)\s*$/i, '')
    .trim();
  return cleaned || rawName;
}

const GESTURE_LABELS: Record<
  Exclude<PoseGesture, 'none'>,
  { icon: string; zh: string; en: string }
> = {
  nod:   { icon: '🙂', zh: '点头', en: 'Nod' },
  shake: { icon: '🙅', zh: '摇头', en: 'Shake' },
  stare: { icon: '👁️', zh: '死盯', en: 'Stare' },
  shrug: { icon: '🤷', zh: '摊手', en: 'Shrug' },
  taunt: { icon: '😏', zh: '挑衅', en: 'Taunt' },
};

const POSE_TELL_WINDOW_MS = 2_500;
const STARE_PRESSURE_WINDOW_MS = 2_600;

const DIE_UNICODE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'] as const;

const PIP_POSITIONS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

const DiePipFace: React.FC<{
  value: number;
  size?: number;
  highlight?: boolean;
  dim?: boolean;
}> = ({ value, size = 44, highlight = false, dim = false }) => {
  const isWild = value === 1;
  const pips = PIP_POSITIONS[value] ?? [];
  const pipSize = Math.max(4, Math.round(size * 0.19));

  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.22),
        background: isWild
          ? 'linear-gradient(145deg, #451a03, #78350f)'
          : highlight
            ? 'linear-gradient(145deg, #422006, #1c1917)'
            : 'linear-gradient(145deg, #27272a, #09090b)',
        border: isWild
          ? '2px solid #fbbf24'
          : highlight
            ? '2px solid #f59e0b'
            : '1.5px solid rgba(212, 212, 216, 0.34)',
        boxShadow: isWild
          ? '0 0 14px rgba(251, 191, 36, 0.55), inset 0 1px 0 rgba(255,255,255,0.2)'
          : highlight
            ? '0 0 10px rgba(245, 158, 11, 0.45)'
            : '0 4px 10px rgba(0, 0, 0, 0.55)',
        display: 'grid',
        gridTemplateColumns: 'repeat(3, 1fr)',
        gridTemplateRows: 'repeat(3, 1fr)',
        padding: Math.max(4, Math.round(size * 0.14)),
        gap: 1,
        opacity: dim ? 0.35 : 1,
        position: 'relative',
        flexShrink: 0,
      }}
    >
      {Array.from({ length: 9 }).map((_, idx) => (
        <span
          key={idx}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {pips.includes(idx) && (
            <span
              style={{
                width: isWild ? pipSize + 2 : pipSize,
                height: isWild ? pipSize + 2 : pipSize,
                borderRadius: '50%',
                background: isWild ? '#fbbf24' : '#faf5e8',
                boxShadow: isWild ? '0 0 8px #fbbf24' : 'none',
              }}
            />
          )}
        </span>
      ))}
    </div>
  );
};

export const GameTableHUD: React.FC<GameTableHUDProps> = ({
  lang,
  state,
  mySeat,
  myHand,
  myDice = [],
  myRankPoints = 1000,
  myPay = null,
  aiDifficulty = 1,
  chatMessages = [],
  floatingReactions = [],
  seatPositions,
  isMuted = false,
  isFullscreen,
  onToggleFullscreen,
  pingMs = null,
  serverOffsetMs = 0,
  connectionState = 'connected',
  reconnectAttempt = 0,
  maxReconnectAttempts = 6,
  pendingActionLabel = null,
  inGameError = null,
  onDismissError,
  onManualReconnect,
  onCardSelectSound,
  seatPoses = {},
  localLookAtSeat = null,
  lookControlMode = 'orbit',
  onTriggerGesture,
  onToggleLookMode,
  onPlayCards,
  onCallLiar,
  onPickTarget,
  onDiceBid,
  onDiceCall,
  onPhoneTap,
  onSendChat,
  onSendEmoji,
  onStartNow,
  onRematch,
  onLeave,
  onToggleMute,
  onOpenFriends,
}) => {
  const L = t(lang);
  const [selected, setSelected] = useState<number[]>([]);
  const [ruleHint, setRuleHint] = useState('');
  const [copied, setCopied] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const touchStartY = useRef<number | null>(null);

  // Round-Start 2-Stage Ceremony ("定主牌翻转" -> "逐张发手牌") & Table Play Toast
  const [ceremonyStage, setCeremonyStage] = useState<'idle' | 'target_flip' | 'target_fly' | 'dealing'>('idle');
  const [dealtCardCount, setDealtCardCount] = useState<number>(99);
  const lastCeremonyRoundRef = useRef<number>(-1);
  const [playToast, setPlayToast] = useState<string | null>(null);
  const lastPlayToastKeyRef = useRef<string>('');

  useEffect(() => {
    if (state.phase !== 'playing' || state.round <= 0) {
      if (state.phase === 'lobby') lastCeremonyRoundRef.current = -1;
      return;
    }
    if (lastCeremonyRoundRef.current === state.round) return;
    lastCeremonyRoundRef.current = state.round;

    setCeremonyStage('target_flip');
    setDealtCardCount(0);
    soundEngine.playTargetReveal();

    const timers: number[] = [];
    timers.push(
      window.setTimeout(() => {
        setCeremonyStage('target_fly');
      }, 1_800),
    );
    timers.push(
      window.setTimeout(() => {
        setCeremonyStage('dealing');
        for (let k = 1; k <= 5; k++) {
          timers.push(
            window.setTimeout(() => {
              setDealtCardCount(k);
            }, (k - 1) * 165),
          );
        }
      }, 2_120),
    );
    timers.push(
      window.setTimeout(() => {
        setCeremonyStage('idle');
        setDealtCardCount(99);
      }, 3_150),
    );

    return () => {
      for (const id of timers) window.clearTimeout(id);
    };
  }, [state.phase, state.round]);

  useEffect(() => {
    if (state.phase !== 'playing' || !state.lastPlay) {
      setPlayToast(null);
      return;
    }
    const key = `${state.round}:${state.pileCount}:${state.lastPlay.seat}:${state.lastPlay.count}`;
    if (key === lastPlayToastKeyRef.current) return;
    lastPlayToastKeyRef.current = key;

    const actorName = cleanSeatDisplayName(state.seats[state.lastPlay.seat]?.name ?? '');
    const tCard = CARD_VISUAL_META[state.targetCard] ?? CARD_VISUAL_META.PRD;
    const msg =
      lang === 'zh'
        ? `${actorName} 扣下 ${state.lastPlay.count} 张，说全是【${tCard.cardTitle.zh}】`
        : `${actorName} slid ${state.lastPlay.count} card(s), claiming [${tCard.cardTitle.en}]`;
    setPlayToast(msg);
    const tid = window.setTimeout(() => {
      setPlayToast((cur) => (cur === msg ? null : cur));
    }, 2_450);
    return () => window.clearTimeout(tid);
  }, [lang, state.lastPlay, state.phase, state.pileCount, state.round, state.seats, state.targetCard]);

  const isActionPending = Boolean(pendingActionLabel);

  const [localFs, setLocalFs] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    const d = document as Document & { webkitFullscreenElement?: Element | null };
    return Boolean(d.fullscreenElement || d.webkitFullscreenElement);
  });

  useEffect(() => {
    const syncFs = () => {
      const d = document as Document & { webkitFullscreenElement?: Element | null };
      setLocalFs(Boolean(d.fullscreenElement || d.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs as EventListener);
    return () => {
      document.removeEventListener('fullscreenchange', syncFs);
      document.removeEventListener('webkitfullscreenchange', syncFs as EventListener);
    };
  }, []);

  const effectiveFullscreen = isFullscreen ?? localFs;
  const handleHudFullscreenToggle = useCallback(() => {
    if (onToggleFullscreen) {
      onToggleFullscreen();
      return;
    }
    try {
      const d = document as Document & {
        webkitFullscreenElement?: Element | null;
        webkitExitFullscreen?: () => Promise<void> | void;
      };
      const el = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      if (d.fullscreenElement || d.webkitFullscreenElement) {
        if (typeof d.exitFullscreen === 'function') {
          const p = d.exitFullscreen();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } else if (typeof d.webkitExitFullscreen === 'function') {
          const p = d.webkitExitFullscreen();
          if (p && typeof (p as Promise<void>).catch === 'function') {
            (p as Promise<void>).catch(() => {});
          }
        }
      } else {
        if (typeof el.requestFullscreen === 'function') {
          const p = el.requestFullscreen({ navigationUI: 'hide' });
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } else if (typeof el.webkitRequestFullscreen === 'function') {
          const p = el.webkitRequestFullscreen();
          if (p && typeof (p as Promise<void>).catch === 'function') {
            (p as Promise<void>).catch(() => {});
          }
        }
        try {
          const ori = (window.screen as unknown as { orientation?: { lock?: (m: string) => Promise<void> } }).orientation;
          const lp = ori?.lock?.('landscape');
          if (lp && typeof lp.catch === 'function') lp.catch(() => {});
        } catch {
          /* ignore */
        }
      }
    } catch {
      /* ignore */
    }
  }, [onToggleFullscreen]);

  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1440,
    h: typeof window !== 'undefined' ? window.innerHeight : 900,
  }));

  useEffect(() => {
    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    const mql = window.matchMedia?.('(orientation: portrait)');
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    mql?.addEventListener?.('change', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
      mql?.removeEventListener?.('change', onResize);
    };
  }, []);

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 100);
    return () => window.clearInterval(id);
  }, []);

  // Chat drawer state
  const [chatOpen, setChatOpen] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const prevChatLenRef = useRef(chatMessages.length);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const diff = chatMessages.length - prevChatLenRef.current;
    prevChatLenRef.current = chatMessages.length;
    if (diff > 0 && !chatOpen) {
      setUnreadCount((c) => c + diff);
    }
    if (chatOpen && chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages.length, chatOpen]);

  useEffect(() => {
    setSelected([]);
    setRuleHint('');
  }, [myHand.length, state.round, state.phase]);

  // Dice bid local controls
  const isDiceMode = state.gameMode === 'dice';
  const aliveCount = useMemo(() => state.seats.filter((s) => s.alive).length, [state.seats]);
  const totalTableDice = Math.max(DICE_COUNT, aliveCount * DICE_COUNT);

  const [bidQty, setBidQty] = useState(1);
  const [bidFace, setBidFace] = useState(2);

  useEffect(() => {
    if (!isDiceMode) return;
    const cur = state.currentBid;
    if (!cur) {
      setBidQty(Math.max(1, Math.min(totalTableDice, Math.ceil(totalTableDice / 5))));
      setBidFace(2);
    } else if (cur.face < 6) {
      setBidQty(cur.quantity);
      setBidFace(cur.face + 1);
    } else {
      setBidQty(Math.min(totalTableDice, cur.quantity + 1));
      setBidFace(2);
    }
  }, [isDiceMode, state.currentBid?.quantity, state.currentBid?.face, state.round, totalTableDice]);

  const me = state.seats[mySeat];
  const isMyTurn = state.phase === 'playing' && state.turnSeat === mySeat && Boolean(me?.alive);
  const isChoosingTarget = state.phase === 'choose_target' && state.chooserSeat === mySeat;
  const canCallLiarCard = !isDiceMode && isMyTurn && Boolean(state.lastPlay) && !isActionPending;
  const canCallLiarDice = isDiceMode && isMyTurn && Boolean(state.currentBid) && !isActionPending;

  // NTP-calibrated server countdown math
  const calibratedServerNowMs = nowMs + serverOffsetMs;
  const showCountdown =
    state.deadlineMs > 0 &&
    (state.phase === 'playing' || state.phase === 'choose_target' || state.phase === 'phone_check');
  const maxDuration =
    state.phase === 'phone_check' ? PHONE_CHECK_TIMEOUT_MS : TURN_TIMEOUT_MS;
  const remainingMs = Math.max(0, state.deadlineMs - calibratedServerNowMs);
  const remainingSec = Math.ceil(remainingMs / 1000);
  const countdownPct = Math.max(0, Math.min(100, (remainingMs / maxDuration) * 100));
  const countdownColor = remainingSec <= 10 ? '#ef4444' : '#f0a830';

  const ringRadius = 15;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - countdownPct / 100);

  // Opponents locking a Death Stare onto us
  const staringOpponents = useMemo(() => {
    const names: string[] = [];
    for (const s of state.seats) {
      if (s.seat === mySeat || !s.alive) continue;
      const p = seatPoses[s.seat];
      if (
        p &&
        p.gesture === 'stare' &&
        p.lookAtSeat === mySeat &&
        nowMs - p.ts < STARE_PRESSURE_WINDOW_MS
      ) {
        names.push(cleanSeatDisplayName(s.name));
      }
    }
    return names;
  }, [mySeat, nowMs, seatPoses, state.seats]);

  const localGazeTargetName = useMemo(() => {
    if (localLookAtSeat === null || localLookAtSeat === undefined || localLookAtSeat === mySeat) {
      return null;
    }
    const target = state.seats[localLookAtSeat];
    return target ? cleanSeatDisplayName(target.name) : null;
  }, [localLookAtSeat, mySeat, state.seats]);

  const pingBadge = useMemo(() => {
    if (connectionState === 'reconnecting') {
      return {
        cls: 'ping-reconnecting',
        dot: null,
        spinner: true,
        label: lang === 'zh' ? '重连中' : 'Syncing',
        tip:
          lang === 'zh'
            ? `网络重连中 (${Math.max(1, reconnectAttempt)}/${maxReconnectAttempts})`
            : `Reconnecting (${Math.max(1, reconnectAttempt)}/${maxReconnectAttempts})`,
      };
    }
    if (connectionState === 'offline') {
      return {
        cls: 'ping-offline',
        dot: '🔴',
        spinner: false,
        label: lang === 'zh' ? '已离线' : 'Offline',
        tip: lang === 'zh' ? '连接已断开' : 'Disconnected',
      };
    }
    if (pingMs === null) {
      return {
        cls: 'ping-good',
        dot: '🟢',
        spinner: false,
        label: '--ms',
        tip: lang === 'zh' ? '正在测量延迟...' : 'Measuring RTT...',
      };
    }
    const offsetStr = `${serverOffsetMs >= 0 ? '+' : ''}${Math.round(serverOffsetMs)}ms`;
    if (pingMs < 120) {
      return {
        cls: 'ping-good',
        dot: '🟢',
        spinner: false,
        label: `${pingMs}ms`,
        tip: `RTT ${pingMs}ms · Clock Δ ${offsetStr}`,
      };
    }
    if (pingMs <= 350) {
      return {
        cls: 'ping-warn',
        dot: '🟡',
        spinner: false,
        label: `${pingMs}ms`,
        tip: `RTT ${pingMs}ms · Clock Δ ${offsetStr}`,
      };
    }
    return {
      cls: 'ping-high',
      dot: '🟠',
      spinner: false,
      label: `${pingMs}ms`,
      tip: `RTT ${pingMs}ms · Δ ${offsetStr}`,
    };
  }, [connectionState, lang, maxReconnectAttempts, pingMs, reconnectAttempt, serverOffsetMs]);

  const toggleCard = (idx: number) => {
    if (!isMyTurn || isActionPending) return;
    const clickedCard = myHand[idx];
    if (!clickedCard) return;
    onCardSelectSound?.();
    setRuleHint('');

    setSelected((prev) => {
      if (prev.includes(idx)) {
        return prev.filter((i) => i !== idx);
      }
      if (state.gameMode === 'chaos') {
        setRuleHint(L.chaosOneCardHint);
        return [idx];
      }
      if (clickedCard === 'DEVIL') {
        setRuleHint(L.devilSoloHint);
        return [idx];
      }
      if (prev.some((i) => myHand[i] === 'DEVIL')) {
        setRuleHint(L.devilSoloHint);
        return [idx];
      }
      if (prev.length >= MAX_PLAY_CARDS) {
        setRuleHint(
          lang === 'zh'
            ? `每次最多出 ${MAX_PLAY_CARDS} 张牌`
            : `Max ${MAX_PLAY_CARDS} cards per play`,
        );
        return prev;
      }
      return [...prev, idx];
    });
  };

  const submitPlay = useCallback(() => {
    if (!isMyTurn || selected.length === 0 || isActionPending) return;
    const toPlay = selected;
    setSelected([]);
    setRuleHint('');
    onPlayCards(toPlay);
  }, [isActionPending, isMyTurn, onPlayCards, selected]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const activeEl = document.activeElement as HTMLElement | null;
      if (activeEl) {
        const tag = activeEl.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          activeEl.isContentEditable
        ) {
          return;
        }
      }
      if (document.querySelector('.modal-backdrop, .phone-overlay')) return;

      if (e.key === ' ' || e.key === 'Enter') {
        const isCardOrBody =
          !activeEl ||
          activeEl === document.body ||
          activeEl.classList.contains('hand-card');
        if (!isDiceMode && isCardOrBody && isMyTurn && selected.length > 0 && !isActionPending) {
          e.preventDefault();
          submitPlay();
        }
      } else if (e.key === 'q' || e.key === 'Q' || e.key === 'l' || e.key === 'L') {
        if (canCallLiarCard) {
          e.preventDefault();
          setSelected([]);
          onCallLiar();
        } else if (canCallLiarDice) {
          e.preventDefault();
          onDiceCall('liar');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    canCallLiarCard,
    canCallLiarDice,
    isActionPending,
    isDiceMode,
    isMyTurn,
    onCallLiar,
    onDiceCall,
    selected.length,
    submitPlay,
  ]);

  const copyCode = () => {
    if (!state.code) return;
    void navigator.clipboard?.writeText(state.code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const submitChat = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatDraft.trim().slice(0, 120);
    if (!trimmed) return;
    setChatDraft('');
    onSendChat(trimmed);
  };

  const modeInfo = MODE_STYLE[state.gameMode];
  const modeLabel = state.gameMode === 'dice' && lang === 'en' ? 'Midnight Dice' : L.modes[state.gameMode].name;
  const bidIsValid =
    isMyTurn &&
    !isActionPending &&
    bidQty >= 1 &&
    bidQty <= totalTableDice &&
    isBidHigher(bidQty, bidFace, state.currentBid);

  const seatPosMap = useMemo(() => {
    const map = new Map<number, SeatScreenPosition>();
    if (seatPositions) {
      for (const p of seatPositions) {
        map.set(p.seatIndex, p);
      }
    }
    return map;
  }, [seatPositions]);

  // Minimal 3D head cues ONLY for active gaze/gesture/turn (zero duplicate player list!)
  // Strictly clamped to safe middle band [y: 148 .. vh-328] with pairwise repulsion -> 0 px² overlap!
  const spatialMicroCues = useMemo(() => {
    if (viewport.w < 920 || viewport.h <= 560) return [];
    const items: Array<{
      seat: number;
      x: number;
      y: number;
      cls: string;
      label: string;
    }> = [];

    for (const s of state.seats) {
      if (s.seat === mySeat || !s.alive) continue;
      const pos = seatPosMap.get(s.seat);
      if (!pos || !pos.visible) continue;

      const isTurn =
        (state.phase === 'playing' && state.turnSeat === s.seat) ||
        (state.phase === 'choose_target' && state.chooserSeat === s.seat) ||
        (state.phase === 'phone_check' && state.punishedSeat === s.seat);

      const pose = seatPoses[s.seat];
      const poseFresh = Boolean(pose && nowMs - pose.ts < POSE_TELL_WINDOW_MS);
      const lookTarget =
        poseFresh && pose && pose.lookAtSeat !== null && pose.lookAtSeat !== s.seat
          ? pose.lookAtSeat
          : null;
      const isStaringAtMe = lookTarget === mySeat;
      const glancedTargetName =
        lookTarget !== null && lookTarget !== mySeat
          ? cleanSeatDisplayName(state.seats[lookTarget]?.name ?? `P${lookTarget + 1}`).slice(0, 6)
          : null;
      const activeGesture: Exclude<PoseGesture, 'none'> | null =
        poseFresh && pose && pose.gesture !== 'none' ? pose.gesture : null;
      const gestureInfo =
        activeGesture !== null && (activeGesture !== 'stare' || lookTarget === null)
          ? GESTURE_LABELS[activeGesture]
          : null;

      let label = '';
      let cls = 'micro-thinking';
      if (isStaringAtMe) {
        label = `👁️ ${lang === 'zh' ? '死盯你!' : 'STARING!'}`;
        cls = 'micro-stare';
      } else if (gestureInfo) {
        label = `${gestureInfo.icon} ${gestureInfo[lang]}`;
        cls = 'micro-gesture';
      } else if (glancedTargetName) {
        label = `👀 → ${glancedTargetName}`;
        cls = 'micro-glance';
      } else if (isTurn) {
        label = `⚡ ${lang === 'zh' ? '出牌中' : 'ACTING'}`;
        cls = 'micro-thinking';
      }

      if (!label) continue;

      const clampedX = Math.max(116, Math.min(viewport.w - 116, pos.x));
      const clampedY = Math.max(152, Math.min(viewport.h - 332, pos.y));
      items.push({ seat: s.seat, x: clampedX, y: clampedY, cls, label });
    }

    // Pairwise collision avoidance so two spatial cues never overlap
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          const dx = items[j].x - items[i].x;
          const dy = items[j].y - items[i].y;
          if (Math.abs(dx) < 124 && Math.abs(dy) < 32) {
            const push = (124 - Math.abs(dx)) / 2 + 4;
            const sign = dx >= 0 ? 1 : -1;
            items[i].x = Math.max(116, Math.min(viewport.w - 116, items[i].x - sign * push));
            items[j].x = Math.max(116, Math.min(viewport.w - 116, items[j].x + sign * push));
          }
        }
      }
    }

    return items;
  }, [
    lang,
    mySeat,
    nowMs,
    seatPosMap,
    seatPoses,
    state.chooserSeat,
    state.phase,
    state.punishedSeat,
    state.seats,
    state.turnSeat,
    viewport.h,
    viewport.w,
  ]);

  // Dynamic zero-clipping card fan math:
  // - 1..5 cards enjoy crisp positive spacing so corner indices (PRD/DDL/RPT) & titles are 100% unobstructed
  // - 6+ cards smoothly compress horizontal margin so the entire fan ALWAYS fits strictly inside 0..viewport.w
  const handFanMetrics = useMemo(() => {
    const count = Math.max(1, myHand.length);
    const isShortLandscape = viewport.h <= 520;
    const cardW = isShortLandscape ? 54 : viewport.w <= 430 ? 68 : viewport.w <= 768 ? 80 : 112;
    const sidePad = viewport.w <= 430 ? 22 : 40;
    const maxSafeWidth = Math.max(220, Math.min(720, viewport.w - sidePad));
    if (count <= 1) {
      return { marginX: 0, maxStepDeg: 0 };
    }
    const idealGap = isShortLandscape ? 6 : viewport.w <= 430 ? 3 : 7;
    const idealStep = cardW + idealGap;
    const fitStep = (maxSafeWidth - cardW) / (count - 1);
    const step = Math.min(idealStep, fitStep);
    const marginX = Math.floor((step - cardW) / 2);
    const maxStepDeg = isShortLandscape ? 1.1 : viewport.w <= 430 ? 1.6 : count > 5 ? 2.4 : 2.8;
    return { marginX, maxStepDeg };
  }, [myHand.length, viewport.h, viewport.w]);

  // Selected play classification (Real vs Bluff vs Special) for instant tactical button clarity
  const selectedPlaySummary = useMemo(() => {
    if (selected.length === 0) return null;
    const cards = selected.map((idx) => myHand[idx]).filter(Boolean);
    if (cards.some((c) => c === 'DEVIL')) {
      return {
        isBluff: false,
        zh: '单出【急件】设套',
        en: 'TRAP SOLO ×1',
      };
    }
    if (cards.some((c) => c === 'MASTER' || c === 'CHAOS')) {
      return {
        isBluff: false,
        zh: `${cards.length} 张（含特殊牌）`,
        en: `SPECIAL ×${cards.length}`,
      };
    }
    const allReal = cards.every((c) => c === state.targetCard || c === 'JOKER');
    return allReal
      ? {
          isBluff: false,
          zh: `${cards.length} 张真牌`,
          en: `REAL ×${cards.length}`,
        }
      : {
          isBluff: true,
          zh: `${cards.length} 张（掺假吹牛）`,
          en: `BLUFF ×${cards.length}`,
        };
  }, [myHand, selected, state.targetCard]);

  const isWinner = state.winnerSeat === mySeat;
  const rpDelta = isWinner ? state.rankDeltaWin : state.rankDeltaLoss;
  const settledPoints = useSettledPoints(state.phase, myRankPoints, rpDelta);
  const updatedRankTier = getRankTier(settledPoints);

  const lastPlayerName =
    state.lastPlay !== null
      ? cleanSeatDisplayName(state.seats[state.lastPlay.seat]?.name ?? '?')
      : '';

  const playDisabledTip = isActionPending
    ? pendingActionLabel ?? undefined
    : !isMyTurn
      ? L.waitingTurn
      : selected.length === 0
        ? lang === 'zh'
          ? '先选好要出的牌（快捷键 SPACE）'
          : 'Select 1-3 cards to deal (Shortcut: SPACE)'
        : undefined;

  const liarDisabledTip = isActionPending
    ? pendingActionLabel ?? undefined
    : !isMyTurn
      ? L.waitingTurn
      : !state.lastPlay
        ? lang === 'zh'
          ? '桌面还没有人出牌'
          : 'No cards on the table to challenge yet'
        : undefined;

  const targetMeta = CARD_VISUAL_META[state.targetCard] ?? CARD_VISUAL_META.PRD;

  return (
    <div className="hud-root">
      <style>{`
        @keyframes olFloatBubble {
          0% { opacity: 0; transform: translate(-50%, -60%) scale(0.75); }
          15% { opacity: 1; transform: translate(-50%, -105%) scale(1.04); }
          80% { opacity: 1; transform: translate(-50%, -135%) scale(1); }
          100% { opacity: 0; transform: translate(-50%, -165%) scale(0.92); }
        }
        @keyframes olChipFloat {
          0% { opacity: 0; transform: translateY(8px) scale(0.8); }
          20% { opacity: 1; transform: translateY(-4px) scale(1.03); }
          85% { opacity: 1; transform: translateY(-10px) scale(1); }
          100% { opacity: 0; transform: translateY(-18px) scale(0.95); }
        }
        @keyframes olCeremonyCardFlip {
          0% { opacity: 0; transform: perspective(900px) rotateY(155deg) scale(0.66) translateY(34px); }
          45% { opacity: 1; transform: perspective(900px) rotateY(-8deg) scale(1.05) translateY(0); }
          100% { opacity: 1; transform: perspective(900px) rotateY(0deg) scale(1) translateY(0); }
        }
      `}</style>

      {/* ROUND-START TARGET CARD FLIP & FLY CEREMONY (Non-blocking pointer-events:none) */}
      {(ceremonyStage === 'target_flip' || ceremonyStage === 'target_fly') && (
        <div
          className="round-ceremony-overlay"
          aria-hidden="true"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 35,
            pointerEvents: 'none',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            background:
              ceremonyStage === 'target_flip'
                ? 'radial-gradient(circle at 50% 46%, rgba(15, 18, 28, 0.72), rgba(4, 5, 9, 0.84))'
                : 'transparent',
            transition: 'background 0.35s ease',
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 12,
              transform:
                ceremonyStage === 'target_fly'
                  ? 'translate(-110px, -220px) scale(0.32)'
                  : 'translate(0, -14px) scale(1)',
              opacity: ceremonyStage === 'target_fly' ? 0.15 : 1,
              transition:
                ceremonyStage === 'target_fly'
                  ? 'transform 0.36s cubic-bezier(0.3, 0.05, 0.2, 1), opacity 0.34s ease'
                  : undefined,
              animation:
                ceremonyStage === 'target_flip'
                  ? 'olCeremonyCardFlip 0.52s cubic-bezier(0.2, 0.9, 0.25, 1) forwards'
                  : undefined,
            }}
          >
            <span
              style={{
                padding: '4px 14px',
                borderRadius: 999,
                background: 'rgba(15, 18, 26, 0.94)',
                border: '1px solid rgba(251, 191, 36, 0.55)',
                color: '#fde68a',
                fontSize: 13,
                fontWeight: 900,
                letterSpacing: 1.5,
              }}
            >
              {lang === 'zh' ? `第 ${state.round} 轮 · 亮真牌` : `ROUND ${state.round}`}
            </span>

            {!isDiceMode ? (
              <div
                style={{
                  position: 'relative',
                  width: 158,
                  height: 232,
                  borderRadius: 14,
                  overflow: 'hidden',
                  border: `3px solid ${targetMeta.foilBright}`,
                  boxShadow: `0 0 54px ${targetMeta.glowColor}, 0 22px 48px rgba(0,0,0,0.9)`,
                  background: '#090b10',
                }}
              >
                <img
                  src={targetMeta.art}
                  alt=""
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background:
                      'linear-gradient(180deg, rgba(6,7,11,0.75) 0%, transparent 32%, transparent 62%, rgba(6,7,11,0.92) 100%)',
                  }}
                />
                <span
                  style={{
                    position: 'absolute',
                    top: 10,
                    left: 12,
                    fontSize: 18,
                    fontWeight: 900,
                    color: targetMeta.foilBright,
                  }}
                >
                  {targetMeta.shortIndex}
                </span>
                <div
                  style={{
                    position: 'absolute',
                    bottom: 12,
                    left: 0,
                    right: 0,
                    textAlign: 'center',
                    color: '#ffffff',
                    fontSize: 20,
                    fontWeight: 900,
                  }}
                >
                  {targetMeta.cardTitle[lang]}
                </div>
              </div>
            ) : (
              <div
                style={{
                  padding: '22px 34px',
                  borderRadius: 18,
                  background: 'rgba(14, 16, 24, 0.96)',
                  border: '2.5px solid #fbbf24',
                  boxShadow: '0 0 44px rgba(251, 191, 36, 0.45)',
                  color: '#fef08a',
                  fontSize: 26,
                  fontWeight: 900,
                }}
              >
                🎲 {lang === 'zh' ? '摇盅落定 · 准备叫点' : 'CUPS SLAMMED · PLACE BIDS'}
              </div>
            )}

            {!isDiceMode && (
              <div
                style={{
                  padding: '7px 18px',
                  borderRadius: 10,
                  background: 'rgba(8, 10, 16, 0.94)',
                  border: `1.5px solid ${targetMeta.foilColor}`,
                  color: '#ffffff',
                  fontSize: 16,
                  fontWeight: 900,
                  boxShadow: '0 10px 28px rgba(0, 0, 0, 0.78)',
                }}
              >
                {lang === 'zh'
                  ? `本轮真牌：【${targetMeta.cardTitle.zh}】（百搭可替）`
                  : `TRUE CARD: [${targetMeta.cardTitle.en}] (Wilds Count)`}
              </div>
            )}
          </div>
        </div>
      )}

      {/* LIVE BOT / PLAYER TABLE PLAY CALLOUT PILL */}
      {playToast && state.phase === 'playing' && ceremonyStage === 'idle' && (
        <div
          aria-live="polite"
          style={{
            position: 'fixed',
            top: viewport.h <= 520 ? 104 : 114,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 18,
            pointerEvents: 'none',
            padding: '6px 16px',
            borderRadius: 999,
            background: 'rgba(10, 12, 18, 0.94)',
            border: '1.5px solid rgba(251, 191, 36, 0.65)',
            boxShadow: '0 10px 26px rgba(0, 0, 0, 0.78)',
            color: '#fef3c7',
            fontSize: 13,
            fontWeight: 800,
            whiteSpace: 'nowrap',
          }}
        >
          🂠 {playToast}
        </div>
      )}

      {staringOpponents.length > 0 && (
        <div className="stare-pressure-vignette" aria-hidden="true" />
      )}

      {(staringOpponents.length > 0 || localGazeTargetName !== null) && (
        <div className="pose-hud-float-stack" aria-live="polite">
          {staringOpponents.length > 0 && (
            <div className="stare-pressure-pill">
              <span>👁️</span>
              <span>
                {lang === 'zh'
                  ? `${staringOpponents.join('、')} 正死死盯着你的眼睛...`
                  : `${staringOpponents.join(', ')} ${
                      staringOpponents.length > 1 ? 'are' : 'is'
                    } staring into your soul!`}
              </span>
            </div>
          )}

          {localGazeTargetName !== null && (
            <div className="gaze-reticle-pill">
              <span>🎯</span>
              <span>
                {lang === 'zh'
                  ? `正盯着：${localGazeTargetName} · 晃动鼠标点头/摇头`
                  : `Gaze: ${localGazeTargetName} · Wiggle mouse to nod/shake`}
              </span>
            </div>
          )}
        </div>
      )}

      {/* MINIMAL 3D FLOATING GAZE/TURN WHISPERS (Zero duplicate player cards, strictly safe-clamped) */}
      {spatialMicroCues.length > 0 && (
        <div className="spatial-seat-tags" aria-hidden="true">
          {spatialMicroCues.map((cue) => (
            <div
              key={`spatial-${cue.seat}`}
              className="spatial-seat-tag"
              style={{ left: cue.x, top: cue.y }}
            >
              <span className={`spatial-micro-badge ${cue.cls}`}>{cue.label}</span>
            </div>
          ))}
        </div>
      )}

      {/* Floating Reactions over 3D seats */}
      {floatingReactions.map((r, rIdx) => {
        const pos = seatPosMap.get(r.seatIndex);
        if (!pos || !pos.visible) return null;
        const sameSeatAfter = floatingReactions
          .slice(rIdx + 1)
          .filter((x) => x.seatIndex === r.seatIndex).length;
        const vh = viewport.h || 900;
        const baseTop = r.seatIndex === mySeat ? Math.min(pos.y, vh - 230) : pos.y - 44;
        return (
          <div
            key={r.id}
            style={{
              position: 'fixed',
              left: Math.max(80, Math.min(viewport.w - 80, pos.x)),
              top: Math.max(92, baseTop - sameSeatAfter * 40),
              zIndex: 22,
              pointerEvents: 'none',
              animation: 'olFloatBubble 2.6s ease-out forwards',
              background: 'rgba(10, 11, 15, 0.95)',
              border: '1px solid rgba(240, 168, 48, 0.56)',
              borderRadius: r.isEmoji ? 999 : 12,
              padding: r.isEmoji ? '4px 10px' : '6px 12px',
              fontSize: r.isEmoji ? 25 : 13,
              fontWeight: 700,
              color: '#faf5e8',
              maxWidth: 210,
              wordBreak: 'break-word',
              boxShadow: '0 10px 24px rgba(0, 0, 0, 0.75)',
            }}
          >
            {r.text}
          </div>
        );
      })}

      {/* TOP REGION: Unified Whisper Seat Ribbon + Center-Top Diegetic Target Card Emblem + Top-Right Utility */}
      <div className="hud-top-region">
        <div className="hud-top">
          {/* Left Wing on Wide Desktop / Sub-bar on Compact Viewports: Single Unified 4-Seat Diegetic Whisper Strip */}
          <div className="seat-strip">
            {state.seats.map((s) => {
              const isTurn =
                (state.phase === 'playing' && state.turnSeat === s.seat) ||
                (state.phase === 'choose_target' && state.chooserSeat === s.seat) ||
                (state.phase === 'phone_check' && state.punishedSeat === s.seat);
              const isPunished =
                state.phase === 'phone_check' && state.punishedSeat === s.seat;

              const pose = s.alive ? seatPoses[s.seat] : undefined;
              const isOpponent = s.seat !== mySeat;
              const poseFresh = Boolean(pose && nowMs - pose.ts < POSE_TELL_WINDOW_MS);
              const lookTarget =
                isOpponent && poseFresh && pose && pose.lookAtSeat !== null && pose.lookAtSeat !== s.seat
                  ? pose.lookAtSeat
                  : null;
              const isStaringAtMe = lookTarget === mySeat;

              const fallbackReactions = floatingReactions.filter((r) => {
                if (r.seatIndex !== s.seat) return false;
                const pos = seatPosMap.get(s.seat);
                return !pos || !pos.visible;
              });

              const displayName = cleanSeatDisplayName(s.name);
              const seatOutfit = getOutfit(s.outfitId);
              const seriesBorder =
                !isTurn && s.alive && seatOutfit.seriesKey !== 'classic'
                  ? `${seatOutfit.trailColor}66`
                  : undefined;

              return (
                <div
                  key={s.seat}
                  className={`seat-chip ${isTurn ? 'turn' : ''} ${!s.alive ? 'overtime' : ''} ${
                    isStaringAtMe ? 'staring-at-me' : ''
                  } ${isPunished ? 'is-punished' : ''}`}
                  style={seriesBorder ? { borderColor: seriesBorder } : undefined}
                >
                  <div className="seat-name">
                    <span className="seat-name-text">{displayName}</span>
                    {s.seat === mySeat && (
                      <span className="seat-you-tag">
                        {lang === 'zh' ? '你' : 'YOU'}
                      </span>
                    )}
                    {s.bot && <span className="seat-ai-tag">AI</span>}
                  </div>

                  <div className="seat-meta">
                    {s.alive ? (
                      isDiceMode ? (
                        <>
                          <span>🎲{s.handCount || DICE_COUNT}</span>
                          <span
                            style={{
                              color: s.energyDrinks > 0 ? '#fca5a5' : undefined,
                            }}
                          >
                            🧪{s.energyDrinks}/{DICE_MAX_DRINKS}
                          </span>
                        </>
                      ) : (
                        <>
                          <span>🂠{s.handCount}</span>
                          <span
                            style={{
                              color: s.checkedApps.length >= 4 ? '#fca5a5' : undefined,
                            }}
                          >
                            📱{s.checkedApps.length}/7
                          </span>
                        </>
                      )
                    ) : (
                      <span className="overtime-tag">💻{L.overtimeStatus}</span>
                    )}
                  </div>

                  {fallbackReactions.length > 0 && (
                    <div
                      style={{
                        position: 'absolute',
                        right: 4,
                        bottom: -24,
                        zIndex: 20,
                        display: 'flex',
                        gap: 4,
                        pointerEvents: 'none',
                      }}
                    >
                      {fallbackReactions.slice(-1).map((r) => (
                        <span
                          key={r.id}
                          style={{
                            animation: 'olChipFloat 2.4s ease-out forwards',
                            background: 'rgba(10, 12, 18, 0.96)',
                            border: '1px solid rgba(251, 191, 36, 0.55)',
                            borderRadius: 999,
                            padding: r.isEmoji ? '2px 7px' : '3px 9px',
                            fontSize: r.isEmoji ? 17 : 11,
                            fontWeight: 700,
                            color: '#faf5e8',
                            whiteSpace: 'nowrap',
                            maxWidth: 150,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {r.text}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Center-Top: Unmistakable Diegetic "本轮主牌 / PLAY THIS CARD" Showcase */}
          <div className="hud-top-center">
            {!isDiceMode ? (
              <div
                className="target-pill target-plaque"
                style={
                  {
                    '--target-foil': targetMeta.foilColor,
                    '--target-bright': targetMeta.foilBright,
                    '--target-glow': targetMeta.glowColor,
                  } as React.CSSProperties
                }
              >
                {/* Miniature Illustrated Noir Target Card */}
                <div className="plaque-art-card" aria-hidden="true">
                  <img src={targetMeta.art} alt="" draggable={false} />
                  <span className="plaque-art-index">{targetMeta.shortIndex}</span>
                </div>

                <div className="plaque-copy">
                  <div className="plaque-eyebrow">
                    <span className="target-label">
                      第 {state.round} 轮 · {lang === 'zh' ? '本轮真牌' : 'TRUE CARD'}
                    </span>
                    <span className="pile-badge">
                      {lang === 'zh' ? `牌堆 ${state.pileCount} 张` : `PILE ${state.pileCount}`}
                    </span>
                  </div>

                  <div className="plaque-headline-row">
                    <strong
                      className="target-value"
                      style={{ color: targetMeta.foilBright }}
                    >
                      {targetMeta.plaqueTitle[lang]}
                    </strong>
                  </div>

                  <div className="plaque-claim-ribbon">
                    {state.lastPlay
                      ? lang === 'zh'
                        ? `桌面 ${state.pileCount} 张 · ${lastPlayerName} 刚扣了 ${state.lastPlay.count} 张「${targetMeta.cardTitle.zh}」`
                        : `Pile ${state.pileCount} · ${lastPlayerName} threw ${state.lastPlay.count} [${targetMeta.cardTitle.en}]`
                      : lang === 'zh'
                        ? `${modeInfo.icon} ${modeLabel} · 先手出牌：可出真牌，也可掺假吹牛`
                        : `${modeInfo.icon} ${modeLabel} · Opening play: real or bluff`}
                  </div>
                </div>

                {showCountdown && (
                  <div className="plaque-timer-ring" title={`${remainingSec}s`}>
                    <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
                      <circle
                        cx="20"
                        cy="20"
                        r={ringRadius}
                        fill="none"
                        stroke="rgba(234, 224, 204, 0.16)"
                        strokeWidth="3"
                      />
                      <circle
                        cx="20"
                        cy="20"
                        r={ringRadius}
                        fill="none"
                        stroke={countdownColor}
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeDasharray={ringCircumference}
                        strokeDashoffset={ringDashOffset}
                        transform="rotate(-90 20 20)"
                        style={{ transition: 'stroke-dashoffset 0.12s linear, stroke 0.2s ease' }}
                      />
                    </svg>
                    <span className="plaque-timer-sec" style={{ color: countdownColor }}>
                      {remainingSec}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div
                className="target-pill target-plaque is-dice-plaque"
                style={
                  {
                    '--target-foil': '#f59e0b',
                    '--target-bright': '#fcd34d',
                    '--target-glow': 'rgba(245, 158, 11, 0.42)',
                  } as React.CSSProperties
                }
              >
                <div className="plaque-art-card is-dice-emblem" aria-hidden="true">
                  <span>{state.currentBid ? DIE_UNICODE[state.currentBid.face] : '🎲'}</span>
                </div>

                <div className="plaque-copy">
                  <div className="plaque-eyebrow">
                    <span className="target-label">
                      R{state.round} · {modeLabel}
                    </span>
                    <span className="pile-badge">
                      {lang === 'zh' ? '1 点百搭' : '1s WILD'}
                    </span>
                  </div>

                  <div className="plaque-headline-row">
                    {state.currentBid ? (
                      <strong className="target-value" style={{ color: '#fcd34d' }}>
                        {lang === 'zh' ? '当前叫点：' : 'ACTIVE BID: '}
                        {state.currentBid.quantity} × {DIE_UNICODE[state.currentBid.face]}
                      </strong>
                    ) : (
                      <strong className="target-value" style={{ color: '#f3efe6', fontSize: 15 }}>
                        {lang === 'zh' ? '等第一位叫点' : 'AWAITING OPENING BID'}
                      </strong>
                    )}
                  </div>

                  <div className="plaque-claim-ribbon">
                    {state.currentBid
                      ? lang === 'zh'
                        ? `${cleanSeatDisplayName(state.seats[state.currentBid.seat]?.name ?? '')} 叫点 — 往上叫，或者开盅！`
                        : `${cleanSeatDisplayName(state.seats[state.currentBid.seat]?.name ?? '')} bid — Raise or Call LIAR!`
                      : lang === 'zh'
                        ? '1 点百搭 · 罚满 2 杯过期饮料，出局加班'
                        : '1s count as wild · 2 poison energy drinks = Overtime'}
                  </div>
                </div>

                {showCountdown && (
                  <div className="plaque-timer-ring" title={`${remainingSec}s`}>
                    <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
                      <circle
                        cx="20"
                        cy="20"
                        r={ringRadius}
                        fill="none"
                        stroke="rgba(234, 224, 204, 0.16)"
                        strokeWidth="3"
                      />
                      <circle
                        cx="20"
                        cy="20"
                        r={ringRadius}
                        fill="none"
                        stroke={countdownColor}
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeDasharray={ringCircumference}
                        strokeDashoffset={ringDashOffset}
                        transform="rotate(-90 20 20)"
                        style={{ transition: 'stroke-dashoffset 0.12s linear, stroke 0.2s ease' }}
                      />
                    </svg>
                    <span className="plaque-timer-sec" style={{ color: countdownColor }}>
                      {remainingSec}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Top-Right Compact Diegetic Utility Controls */}
          <div className="hud-top-right">
            <span className={`ping-pill ${pingBadge.cls}`} title={pingBadge.tip}>
              {pingBadge.spinner ? (
                <span className="inline-spinner" aria-hidden="true" />
              ) : (
                <span style={{ fontSize: 8 }}>{pingBadge.dot}</span>
              )}
              <span>{pingBadge.label}</span>
            </span>

            {state.code && (
              <button
                type="button"
                className="btn-secondary btn-sm hud-util-btn"
                onClick={copyCode}
                title={lang === 'zh' ? '点击复制房间号' : 'Click to copy room code'}
              >
                🔑 {state.code} · {copied ? `✓` : L.copyCode}
              </button>
            )}

            {state.isPrivate && onOpenFriends && (
              <button
                type="button"
                className="btn-secondary btn-sm hud-util-btn"
                onClick={onOpenFriends}
                title={L.inviteToRoom}
              >
                👥 {lang === 'zh' ? '拉人' : 'Invite'}
              </button>
            )}

            <button
              type="button"
              className={`btn-ghost btn-sm hud-util-btn fullscreen-toggle-btn ${
                effectiveFullscreen ? 'is-fullscreen' : ''
              }`}
              onClick={handleHudFullscreenToggle}
              aria-label={
                effectiveFullscreen
                  ? lang === 'zh'
                    ? '退出全屏'
                    : 'Exit Fullscreen'
                  : lang === 'zh'
                    ? '全屏横屏模式'
                    : 'Enter Fullscreen'
              }
              title={
                effectiveFullscreen
                  ? lang === 'zh'
                    ? '退出全屏'
                    : 'Exit Fullscreen'
                  : lang === 'zh'
                    ? '全屏横屏模式'
                    : 'Fullscreen'
              }
            >
              <IconFullscreen size={13} color={effectiveFullscreen ? '#fde68a' : '#eae0cc'} active={effectiveFullscreen} />
            </button>

            {onToggleMute && (
              <button
                type="button"
                className="btn-ghost btn-sm hud-util-btn"
                onClick={onToggleMute}
                aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
                title={isMuted ? 'Unmute' : 'Mute'}
                style={{
                  color: isMuted ? '#f87171' : '#eae0cc',
                  borderColor: isMuted ? 'rgba(239,68,68,0.45)' : undefined,
                }}
              >
                {isMuted ? '🔇' : '🔊'}
              </button>
            )}

            <button
              type="button"
              className="btn-ghost btn-sm hud-leave-btn hud-util-btn"
              onClick={onLeave}
            >
              ← {L.backToLobby}
            </button>
          </div>
        </div>

        {connectionState === 'reconnecting' && (
          <div className="reconnect-banner is-reconnecting" role="status" aria-live="polite">
            <span className="inline-spinner" aria-hidden="true" />
            <span>
              {lang === 'zh'
                ? `🔄 网络波动，正在自动重连牌桌 (${Math.max(1, reconnectAttempt)}/${maxReconnectAttempts})...`
                : `🔄 Auto-reconnecting to table (${Math.max(1, reconnectAttempt)}/${maxReconnectAttempts})...`}
            </span>
          </div>
        )}

        {connectionState === 'offline' && (
          <div className="reconnect-banner is-offline" role="alert">
            <span>
              {lang === 'zh'
                ? '⚠️ 牌桌连接已中断，点击重连恢复对局'
                : '⚠️ Connection interrupted. Retry to resume'}
            </span>
            {onManualReconnect && (
              <button
                type="button"
                className="btn-primary btn-sm"
                onClick={onManualReconnect}
                style={{ padding: '4px 10px' }}
              >
                🔄 {lang === 'zh' ? '立即重连' : 'Retry'}
              </button>
            )}
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={onLeave}
              style={{ padding: '4px 10px' }}
            >
              {L.backToLobby}
            </button>
          </div>
        )}

        {inGameError && (
          <div className="reconnect-banner is-offline" role="alert">
            <span>⚠️ {inGameError}</span>
            {onDismissError && (
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={onDismissError}
                style={{ padding: '2px 7px', color: '#fecaca' }}
              >
                ✕
              </button>
            )}
          </div>
        )}
      </div>

      {/* CENTER OVERLAYS: Private Room Lobby / Card Reveal / Scapegoat Picker / Dice Reveal / Match Over */}
      {state.phase === 'lobby' && (
        <div className="center-banner">
          <h3 style={{ margin: '0 0 6px' }}>
            {modeInfo.icon} {modeLabel} · {L.roomCode}: {state.code}
          </h3>
          <p style={{ margin: '0 0 12px', color: '#bfb5a2' }}>
            {state.seats.length} / 4 {lang === 'zh' ? '已入座' : 'seated'}
          </p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
            {mySeat === state.hostSeat && onStartNow && (
              <button
                type="button"
                className={`btn-primary ${isActionPending ? 'btn-in-flight' : ''}`}
                disabled={isActionPending}
                onClick={() => onStartNow(aiDifficulty)}
              >
                {isActionPending ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <span className="inline-spinner" aria-hidden="true" />
                    <span>{pendingActionLabel}</span>
                  </span>
                ) : (
                  `▶ ${L.startNow}`
                )}
              </button>
            )}
            {state.isPrivate && onOpenFriends && (
              <button type="button" className="btn-secondary" onClick={onOpenFriends}>
                👥 {L.inviteToRoom}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Card Mode Dramatic Illustrated Reveal Banner */}
      {state.phase === 'reveal' && state.reveal && (
        <div className="center-banner reveal-banner" style={{ maxWidth: 480 }}>
          {state.reveal.specialTrigger && (
            <div
              style={{
                display: 'inline-block',
                marginBottom: 10,
                padding: '3px 12px',
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 900,
                background: 'rgba(220, 38, 38, 0.28)',
                color: '#fef08a',
                border: '1px solid rgba(254, 240, 138, 0.5)',
              }}
            >
              ⚡ {L.cards[state.reveal.specialTrigger]}
            </div>
          )}

          <div className="reveal-cards">
            {state.reveal.cards.map((c, i) => {
              const isTruth = c === state.targetCard || c === 'JOKER';
              const meta = CARD_VISUAL_META[c] ?? CARD_VISUAL_META.PRD;
              return (
                <div
                  key={i}
                  className={`reveal-art-card ${isTruth ? 'is-truth' : 'is-lie'}`}
                  style={{ '--card-foil': meta.foilColor } as React.CSSProperties}
                >
                  <img src={meta.art} alt="" draggable={false} />
                  <div className="reveal-art-shade" />
                  <span className="reveal-art-code" style={{ color: meta.foilBright }}>
                    {meta.shortIndex}
                  </span>
                  <span className={`reveal-art-stamp ${isTruth ? 'truth' : 'lie'}`}>
                    {isTruth
                      ? lang === 'zh'
                        ? '真牌'
                        : 'REAL'
                      : lang === 'zh'
                        ? '假牌!'
                        : 'LIE!'}
                  </span>
                  <span className="reveal-art-name">{meta.cardTitle[lang]}</span>
                </div>
              );
            })}
          </div>

          <div className="reveal-verdict">
            {state.reveal.wasLie
              ? lang === 'zh'
                ? `🚨 ${cleanSeatDisplayName(state.seats[state.reveal.targetSeat]?.name ?? '')} 撒谎被抓！`
                : `🚨 ${cleanSeatDisplayName(state.seats[state.reveal.targetSeat]?.name ?? '')} CAUGHT LYING!`
              : lang === 'zh'
                ? `⚖️ ${cleanSeatDisplayName(state.seats[state.reveal.accuserSeat]?.name ?? '')} 质疑失败！`
                : `⚖️ ${cleanSeatDisplayName(state.seats[state.reveal.accuserSeat]?.name ?? '')} FALSE ACCUSATION!`}
          </div>
        </div>
      )}

      {/* Target Picker Modal (Chaos / Master card) */}
      {state.phase === 'choose_target' && (
        <div
          className="center-banner"
          style={{
            maxWidth: 460,
            borderColor: '#c084fc',
            boxShadow: '0 0 36px rgba(168, 85, 247, 0.42)',
          }}
        >
          {isChoosingTarget ? (
            <>
              <h3 style={{ margin: '0 0 6px', color: '#e9d5ff' }}>
                👑 {L.chooseTargetTitle}
              </h3>
              <p style={{ margin: '0 0 12px', fontSize: 13, color: '#dfd4be' }}>
                {L.chooseTargetDesc}
              </p>
              {isActionPending && (
                <div style={{ marginBottom: 10 }}>
                  <span className="pending-sync-pill">
                    <span className="inline-spinner" aria-hidden="true" />
                    <span>{pendingActionLabel}</span>
                  </span>
                </div>
              )}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
                  gap: 10,
                }}
              >
                {state.seats
                  .filter((s) => s.alive && s.seat !== mySeat)
                  .map((s) => {
                    const c = getCharacter(s.charId);
                    return (
                      <button
                        key={s.seat}
                        type="button"
                        className={isActionPending ? 'btn-in-flight' : undefined}
                        disabled={isActionPending}
                        onClick={() => onPickTarget(s.seat)}
                        style={{
                          background: 'rgba(168, 85, 247, 0.16)',
                          border: '1.5px solid rgba(192, 132, 252, 0.6)',
                          borderRadius: 12,
                          padding: '12px 10px',
                          color: '#faf5e8',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <div
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: '50%',
                            background: c.skinTone,
                            border: `3px solid ${c.hairColor}`,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#111',
                            fontWeight: 900,
                          }}
                        >
                          {c.gender === 'male' ? '♂' : '♀'}
                        </div>
                        <strong style={{ fontSize: 13 }}>{cleanSeatDisplayName(s.name)}</strong>
                        <span style={{ fontSize: 11, color: '#fca5a5' }}>
                          📱 {s.checkedApps.length}/7
                        </span>
                        <span style={{ fontSize: 11, fontWeight: 800, color: '#fde68a' }}>
                          {lang === 'zh' ? '点名查手机 →' : 'Force Check →'}
                        </span>
                      </button>
                    );
                  })}
              </div>
            </>
          ) : (
            <div style={{ fontSize: 14, fontWeight: 700, color: '#e9d5ff' }}>
              👑{' '}
              {lang === 'zh'
                ? `${cleanSeatDisplayName(state.seats[state.chooserSeat ?? 0]?.name ?? '')} 正在指定背锅对象...`
                : `${cleanSeatDisplayName(state.seats[state.chooserSeat ?? 0]?.name ?? '')} is picking a scapegoat...`}
            </div>
          )}
        </div>
      )}

      {/* Dice Mode Reveal Breakdown Overlay */}
      {state.phase === 'dice_reveal' && state.diceReveal && (
        <div
          className="center-banner"
          style={{
            maxWidth: 520,
            width: '100%',
            borderColor: '#f59e0b',
            boxShadow: '0 0 36px rgba(245, 158, 11, 0.35)',
          }}
        >
          <div style={{ fontSize: 14, fontWeight: 900, color: '#fbbf24', marginBottom: 6 }}>
            🎲{' '}
            {state.diceReveal.callType === 'spot_on'
              ? lang === 'zh'
                ? `${cleanSeatDisplayName(state.seats[state.diceReveal.callerSeat]?.name ?? '')} 猜刚好！`
                : `${cleanSeatDisplayName(state.seats[state.diceReveal.callerSeat]?.name ?? '')} called SPOT ON!`
              : lang === 'zh'
                ? `${cleanSeatDisplayName(state.seats[state.diceReveal.callerSeat]?.name ?? '')} 不信，开盅！`
                : `${cleanSeatDisplayName(state.seats[state.diceReveal.callerSeat]?.name ?? '')} called LIAR!`}
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              gap: 14,
              flexWrap: 'wrap',
              fontSize: 13,
              marginBottom: 12,
              color: '#f3efe6',
            }}
          >
            <span>
              {L.diceBidLabel}:{' '}
              <strong style={{ color: '#fbbf24' }}>
                {state.diceReveal.bid.quantity} × {DIE_UNICODE[state.diceReveal.bid.face]}
              </strong>
            </span>
            <span>
              {L.diceActual}:{' '}
              <strong style={{ color: '#38bdf8' }}>{state.diceReveal.actualCount}</strong>
              <span style={{ fontSize: 11, color: '#fde68a', marginLeft: 4 }}>
                ({lang === 'zh' ? '含百搭 1 点' : 'incl. 1s'})
              </span>
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
            {Object.entries(state.diceReveal.allDice).map(([seatKey, diceArr]) => {
              const sIdx = Number(seatKey);
              const seatObj = state.seats[sIdx];
              const isPunished = state.diceReveal!.punishedSeats.includes(sIdx);
              const targetFace = state.diceReveal!.bid.face;
              return (
                <div
                  key={seatKey}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '6px 10px',
                    borderRadius: 10,
                    background: isPunished
                      ? 'rgba(239, 68, 68, 0.2)'
                      : 'rgba(255, 255, 255, 0.04)',
                    border: isPunished
                      ? '1px solid rgba(239, 68, 68, 0.55)'
                      : '1px solid rgba(214, 199, 173, 0.16)',
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 700, textAlign: 'left', minWidth: 78 }}>
                    {cleanSeatDisplayName(seatObj?.name ?? `P${sIdx + 1}`)}
                    {isPunished && (
                      <div style={{ fontSize: 10, color: '#fca5a5' }}>
                        🧪 {lang === 'zh' ? '罚 1 杯过期饮料' : '+1 Poison Drink'}
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {diceArr.map((d, di) => {
                      const matches = d === targetFace || d === 1;
                      return (
                        <DiePipFace
                          key={di}
                          value={d}
                          size={30}
                          highlight={matches && d !== 1}
                          dim={!matches}
                        />
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 7-App Phone Check Modal */}
      <PhoneCheckModal
        lang={lang}
        state={state}
        mySeat={mySeat}
        pendingSync={isActionPending && state.phase === 'phone_check'}
        onTapApp={onPhoneTap}
        onPickApp={onPhoneTap}
      />

      {/* Match Over Overlay */}
      {state.phase === 'ended' && (
        <div
          className="center-banner end-banner"
          style={{
            maxWidth: 420,
            width: '100%',
            borderColor: isWinner ? '#22c55e' : '#ef4444',
            boxShadow: isWinner
              ? '0 0 40px rgba(34, 197, 94, 0.35)'
              : '0 0 40px rgba(239, 68, 68, 0.35)',
          }}
        >
          <div style={{ fontSize: 34, marginBottom: 4 }}>{isWinner ? '🎉' : '💻'}</div>
          <h2 style={{ margin: '0 0 6px' }}>
            {isWinner ? L.winnerBanner : L.loserBanner}
          </h2>
          {state.winnerSeat !== null && state.seats[state.winnerSeat] && (
            <p style={{ margin: '0 0 12px', fontSize: 13, color: '#dfd4be' }}>
              {lang === 'zh'
                ? `本局赢家：${cleanSeatDisplayName(state.seats[state.winnerSeat].name)}`
                : `Winner: ${cleanSeatDisplayName(state.seats[state.winnerSeat].name)}`}
            </p>
          )}

          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              gap: 10,
              flexWrap: 'wrap',
              marginBottom: 14,
            }}
          >
            {myPay !== null && myPay > 0 && (
              <span className="pill-coins">
                +💰 {myPay} {L.earnedCoins}
              </span>
            )}
            <span
              style={{
                padding: '4px 10px',
                borderRadius: 999,
                fontSize: 13,
                fontWeight: 800,
                background:
                  rpDelta >= 0 ? 'rgba(34, 197, 94, 0.18)' : 'rgba(239, 68, 68, 0.2)',
                border: `1px solid ${rpDelta >= 0 ? 'rgba(34,197,94,0.5)' : 'rgba(239,68,68,0.5)'}`,
                color: rpDelta >= 0 ? '#86efac' : '#fca5a5',
              }}
            >
              {rpDelta >= 0 ? `+${rpDelta}` : rpDelta} {L.rp}
            </span>
          </div>

          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '5px 12px',
              borderRadius: 10,
              background: 'rgba(255, 255, 255, 0.05)',
              border: `1px solid ${updatedRankTier.color}66`,
              fontSize: 12,
              fontWeight: 700,
              color: updatedRankTier.color,
              marginBottom: 14,
            }}
          >
            <span>{updatedRankTier.icon}</span>
            <span>{updatedRankTier.name[lang]}</span>
            <span style={{ color: '#bfb5a2' }}>
              ({settledPoints} RP)
            </span>
          </div>

          <div className="end-actions">
            {onRematch && (
              <button
                type="button"
                className={`btn-primary ${isActionPending ? 'btn-in-flight' : ''}`}
                disabled={isActionPending}
                onClick={onRematch}
              >
                {isActionPending ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <span className="inline-spinner" aria-hidden="true" />
                    <span>{pendingActionLabel}</span>
                  </span>
                ) : (
                  `🔄 ${L.playAgain}`
                )}
              </button>
            )}
            <button type="button" className="btn-secondary" onClick={onLeave}>
              {L.backToLobby}
            </button>
          </div>
        </div>
      )}

      {/* BOTTOM REGION: Illustrated Noir Playing Cards + Opaque Diegetic Triggers + Corner Micro-Dock */}
      <div className="hud-bottom-region">
        {/* CARD MODE CONTROLS */}
        {!isDiceMode && state.phase === 'playing' && me?.alive && (
          <div
            className="hand-dock"
            onTouchStart={(e) => {
              touchStartY.current = e.touches[0].clientY;
            }}
            onTouchEnd={(e) => {
              if (
                touchStartY.current !== null &&
                touchStartY.current - e.changedTouches[0].clientY > 55 &&
                selected.length > 0 &&
                !isActionPending
              ) {
                submitPlay();
              }
              touchStartY.current = null;
            }}
          >
            {(isActionPending || ruleHint || isMyTurn) ? (
              <div className={`turn-prompt ${isMyTurn ? 'is-my-turn' : ''}`}>
                {isActionPending ? (
                  <span className="pending-sync-pill" role="status" aria-live="polite">
                    <span className="inline-spinner" aria-hidden="true" />
                    <span>{pendingActionLabel}</span>
                  </span>
                ) : (
                  <>
                    <span className="turn-prompt-lead">⚡ {L.yourTurn}</span>
                    <span className="hint-sub">
                      ·{' '}
                      {ruleHint ||
                        (state.gameMode === 'chaos' ? L.chaosOneCardHint : L.selectHint)}
                    </span>
                  </>
                )}
              </div>
            ) : (
              <div className="turn-prompt">
                <span className="turn-prompt-lead">
                  {ceremonyStage !== 'idle'
                    ? lang === 'zh'
                      ? '正在洗牌发牌...'
                      : 'Dealing cards...'
                    : lang === 'zh'
                      ? `${cleanSeatDisplayName(state.seats[state.turnSeat]?.name ?? '')} 正在看牌思考...`
                      : `${cleanSeatDisplayName(state.seats[state.turnSeat]?.name ?? '')} is thinking...`}
                </span>
              </div>
            )}

            {/* Bespoke Illustrated Noir Playing Cards (2:3 Aspect Ratio, Zero Clipping!) */}
            <div className="hand-fan">
              {myHand.map((card, i) => {
                const isSel = selected.includes(i);
                const isRealCard = card === state.targetCard || card === 'JOKER';
                const meta = CARD_VISUAL_META[card] ?? CARD_VISUAL_META.PRD;
                const total = myHand.length;
                const mid = (total - 1) / 2;
                const offset = i - mid;
                const fanAngleDeg = total > 1 ? offset * handFanMetrics.maxStepDeg : 0;
                const fanLiftPx =
                  total > 1
                    ? Math.pow(Math.abs(offset), 1.45) * (viewport.h <= 520 ? 1.8 : 4.2)
                    : 0;

                const roleKind: 'real' | 'special' | 'bluff' = isRealCard
                  ? 'real'
                  : meta.isSpecialCard
                    ? 'special'
                    : 'bluff';

                const roleText =
                  roleKind === 'real'
                    ? lang === 'zh'
                      ? '真牌'
                      : 'REAL'
                    : roleKind === 'special'
                      ? lang === 'zh'
                        ? '特殊'
                        : 'SPEC'
                      : lang === 'zh'
                        ? '假牌'
                        : 'BLUFF';

                const isCardDealtYet = i < dealtCardCount;
                const cardVars = {
                  '--fan-angle': `${fanAngleDeg.toFixed(2)}deg`,
                  '--fan-y': `${(isCardDealtYet ? fanLiftPx : fanLiftPx + 74).toFixed(1)}px`,
                  '--card-foil': meta.foilColor,
                  '--card-bright': meta.foilBright,
                  '--card-glow': meta.glowColor,
                  marginLeft: `${handFanMetrics.marginX}px`,
                  marginRight: `${handFanMetrics.marginX}px`,
                  opacity: isCardDealtYet ? 1 : 0,
                  transition:
                    'transform 0.28s cubic-bezier(0.2, 0.9, 0.25, 1), opacity 0.22s ease, box-shadow 0.18s ease',
                  zIndex: isSel ? 28 : i + 2,
                } as React.CSSProperties;

                return (
                  <button
                    key={`${card}-${i}`}
                    type="button"
                    data-card={card}
                    className={`hand-card noir-art-card is-role-${roleKind} ${
                      isSel ? 'selected' : ''
                    } ${isRealCard ? 'truth-hint' : ''}`}
                    onClick={() => toggleCard(i)}
                    disabled={!isMyTurn || isActionPending}
                    style={cardVars}
                  >
                    {/* Full-bleed Bespoke Noir Artwork */}
                    <img
                      src={meta.art}
                      alt=""
                      className="noir-card-art-img"
                      draggable={false}
                    />

                    {/* Top & Bottom Dark Readability Vignette (>12:1 AAA Contrast) */}
                    <span className="noir-card-vignette" aria-hidden="true" />

                    {/* Selected Gold Stamp */}
                    {isSel && (
                      <span className="card-selected-seal">
                        {lang === 'zh' ? '✓ 出牌' : '✓ PLAY'}
                      </span>
                    )}

                    {/* Top Row: Bold Metallic Foil Corner Index + Instant Gameplay Clarity Tag */}
                    <span className="noir-card-top-row">
                      <span
                        className="card-code"
                        style={{ color: meta.foilBright }}
                      >
                        {meta.shortIndex}
                      </span>
                      <span className={`card-role-pill role-${roleKind}`}>
                        {roleText}
                      </span>
                    </span>

                    {/* Bottom Nameplate */}
                    <span className="card-footer-block">
                      <span className="card-title">{meta.cardTitle[lang]}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Solid Opaque Diegetic Action Triggers (Zero Sticky-Note Bleed-Through!) */}
            <div className="action-bar diegetic-action-bar">
              {state.lastPlay && (
                <button
                  type="button"
                  aria-label={L.callLiar}
                  className={`action-btn btn-liar-slam ${
                    canCallLiarCard ? 'is-ready-pulse' : 'is-dim-opaque'
                  } ${isActionPending ? 'btn-in-flight' : ''}`}
                  disabled={!canCallLiarCard}
                  title={liarDisabledTip}
                  onClick={() => {
                    if (isActionPending) return;
                    setSelected([]);
                    onCallLiar();
                  }}
                >
                  {isActionPending ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <span className="inline-spinner" aria-hidden="true" />
                      <span>{pendingActionLabel}</span>
                    </span>
                  ) : (
                    <span className="diegetic-btn-inner">
                      <span>
                        {lang === 'zh' ? '不信，开牌！' : 'CALL BLUFF!'}
                      </span>
                      <kbd className="action-kbd">Q</kbd>
                    </span>
                  )}
                </button>
              )}

              <button
                type="button"
                aria-label={L.playCards}
                className={`action-btn btn-play-seal ${
                  isMyTurn && selected.length > 0 && !isActionPending
                    ? 'is-armed'
                    : 'is-dim-opaque'
                } ${selectedPlaySummary?.isBluff ? 'is-bluff-armed' : ''} ${
                  isActionPending ? 'btn-in-flight' : ''
                }`}
                disabled={!isMyTurn || selected.length === 0 || isActionPending}
                title={playDisabledTip}
                onClick={submitPlay}
              >
                {isActionPending ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <span className="inline-spinner" aria-hidden="true" />
                    <span>{pendingActionLabel}</span>
                  </span>
                ) : (
                  <span className="diegetic-btn-inner">
                    <span>
                      {selectedPlaySummary
                        ? lang === 'zh'
                          ? `出牌 · ${selectedPlaySummary.zh}`
                          : `PLAY · ${selectedPlaySummary.en}`
                        : lang === 'zh'
                          ? '出牌（先选 1–3 张）'
                          : 'Play Selected'}
                    </span>
                    <kbd className="action-kbd">SPACE</kbd>
                  </span>
                )}
              </button>
            </div>
          </div>
        )}

        {/* DICE MODE CONTROLS */}
        {isDiceMode && state.phase === 'playing' && me?.alive && (
          <div className="hand-dock dice-hand-dock">
            <div className={`turn-prompt ${isMyTurn ? 'is-my-turn' : ''}`}>
              {isActionPending ? (
                <span className="pending-sync-pill" role="status" aria-live="polite">
                  <span className="inline-spinner" aria-hidden="true" />
                  <span>{pendingActionLabel}</span>
                </span>
              ) : (
                <>
                  <span className="turn-prompt-lead">
                    {isMyTurn
                      ? `⚡ ${L.yourTurn}`
                      : `${L.waitingTurn} (${cleanSeatDisplayName(state.seats[state.turnSeat]?.name ?? '')})`}
                  </span>
                  <span className="hint-sub">· {L.diceWildcardHint}</span>
                </>
              )}
            </div>

            <div className="dice-tray">
              {myDice.map((d, idx) => (
                <div
                  key={idx}
                  style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}
                >
                  <DiePipFace value={d} size={42} />
                  {d === 1 && (
                    <span style={{ fontSize: 9, fontWeight: 900, color: '#fbbf24' }}>
                      WILD
                    </span>
                  )}
                </div>
              ))}
            </div>

            <div className="bid-controls">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  disabled={!isMyTurn || isActionPending || bidQty <= 1}
                  onClick={() => {
                    onCardSelectSound?.();
                    setBidQty((q) => Math.max(1, q - 1));
                  }}
                  style={{ width: 32, height: 32, fontSize: 16, padding: 0 }}
                >
                  −
                </button>
                <span
                  style={{
                    minWidth: 28,
                    textAlign: 'center',
                    fontSize: 17,
                    fontWeight: 900,
                    color: '#fbbf24',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {bidQty}
                </span>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  disabled={!isMyTurn || isActionPending || bidQty >= totalTableDice}
                  onClick={() => {
                    onCardSelectSound?.();
                    setBidQty((q) => Math.min(totalTableDice, q + 1));
                  }}
                  style={{ width: 32, height: 32, fontSize: 16, padding: 0 }}
                >
                  +
                </button>
              </div>

              <span style={{ color: '#a69a84', fontWeight: 800 }}>×</span>

              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {[1, 2, 3, 4, 5, 6].map((face) => {
                  const selectedFace = bidFace === face;
                  const validCombo = isBidHigher(bidQty, face, state.currentBid);
                  return (
                    <button
                      key={face}
                      type="button"
                      className="dice-face-btn"
                      disabled={!isMyTurn || isActionPending}
                      onClick={() => {
                        onCardSelectSound?.();
                        setBidFace(face);
                      }}
                      title={`${bidQty} × ${face}`}
                      style={{
                        width: 34,
                        height: 34,
                        fontSize: 19,
                        padding: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderRadius: 8,
                        background: selectedFace
                          ? 'rgba(251, 191, 36, 0.28)'
                          : 'rgba(255, 255, 255, 0.06)',
                        border: selectedFace
                          ? '2px solid #fbbf24'
                          : validCombo
                            ? '1px solid rgba(214, 199, 173, 0.35)'
                            : '1px dashed rgba(214, 199, 173, 0.18)',
                        color: face === 1 ? '#fbbf24' : '#faf5e8',
                        opacity: validCombo || selectedFace ? 1 : 0.45,
                      }}
                    >
                      {DIE_UNICODE[face]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="action-bar diegetic-action-bar" style={{ maxWidth: 540 }}>
              <button
                type="button"
                aria-label={L.diceCallLiar}
                className={`action-btn btn-liar-slam ${
                  canCallLiarDice ? 'is-ready-pulse' : 'is-dim-opaque'
                } ${isActionPending ? 'btn-in-flight' : ''}`}
                disabled={!canCallLiarDice}
                onClick={() => onDiceCall('liar')}
              >
                <span className="diegetic-btn-inner">
                  <span>🚨 {L.diceCallLiar}</span>
                  <kbd className="action-kbd">Q</kbd>
                </span>
              </button>

              <button
                type="button"
                className={`action-btn btn-spot-on ${
                  canCallLiarDice ? '' : 'is-dim-opaque'
                } ${isActionPending ? 'btn-in-flight' : ''}`}
                disabled={!canCallLiarDice}
                onClick={() => onDiceCall('spot_on')}
              >
                🎯 {lang === 'zh' ? '猜刚好！' : 'Spot On!'}
              </button>

              <button
                type="button"
                aria-label={L.diceRaiseBid}
                className={`action-btn dice-bid-btn btn-play-seal ${
                  bidIsValid ? 'is-armed' : 'is-dim-opaque'
                } ${isActionPending ? 'btn-in-flight' : ''}`}
                disabled={!bidIsValid || isActionPending}
                onClick={() => onDiceBid(bidQty, bidFace)}
              >
                {isActionPending ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <span className="inline-spinner" aria-hidden="true" />
                    <span>{pendingActionLabel}</span>
                  </span>
                ) : (
                  `🎲 ${L.diceRaiseBid} (${bidQty}×${DIE_UNICODE[bidFace]})`
                )}
              </button>
            </div>
          </div>
        )}

        {/* Decluttered Compact Corner Social & Gesture Micro-Dock (Replaces 15-button Zoom Bar!) */}
        <div className="micro-dock-row">
          {/* Chat Drawer anchored cleanly above micro-dock */}
          {chatOpen && (
            <div className="chat-drawer hud-chat-drawer">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: 12,
                  fontWeight: 800,
                  color: '#fde68a',
                }}
              >
                <span>💬 {L.chatToggle}</span>
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => setChatOpen(false)}
                  style={{ padding: '2px 7px' }}
                >
                  ✕
                </button>
              </div>

              <div
                ref={chatScrollRef}
                style={{
                  maxHeight: 155,
                  minHeight: 68,
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 5,
                  fontSize: 12,
                  paddingRight: 2,
                }}
              >
                {chatMessages.length === 0 ? (
                  <div style={{ color: '#8a8275', textAlign: 'center', padding: '16px 0' }}>
                    {lang === 'zh' ? '还没有消息，先发一句甩锅吧...' : 'No messages yet. Start bluffing...'}
                  </div>
                ) : (
                  chatMessages.map((m) => (
                    <div
                      key={m.id}
                      className={m.optimistic ? 'chat-msg-optimistic' : undefined}
                      style={{
                        background:
                          m.seat === mySeat
                            ? 'rgba(245, 158, 11, 0.16)'
                            : 'rgba(255, 255, 255, 0.04)',
                        borderRadius: 8,
                        padding: '5px 8px',
                        lineHeight: 1.35,
                        display: 'flex',
                        alignItems: 'baseline',
                        justifyContent: 'space-between',
                        gap: 6,
                      }}
                    >
                      <div style={{ minWidth: 0, wordBreak: 'break-word' }}>
                        <strong
                          style={{
                            color: m.seat === mySeat ? '#fbbf24' : '#7dd3fc',
                            marginRight: 6,
                          }}
                        >
                          {cleanSeatDisplayName(m.name)}:
                        </strong>
                        <span style={{ color: '#faf5e8', fontSize: m.emoji ? 16 : 12 }}>
                          {m.emoji ?? m.text}
                        </span>
                      </div>
                      {m.optimistic && (
                        <span
                          style={{
                            fontSize: 10,
                            color: '#fbbf24',
                            flexShrink: 0,
                            fontWeight: 700,
                          }}
                        >
                          ···
                        </span>
                      )}
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={submitChat} style={{ display: 'flex', gap: 6 }}>
                <input
                  type="text"
                  value={chatDraft}
                  maxLength={120}
                  onChange={(e) => setChatDraft(e.target.value)}
                  placeholder={L.chatPlaceholder}
                  style={{ flex: 1, padding: '7px 10px', fontSize: 13 }}
                />
                <button
                  type="submit"
                  className="btn-primary btn-sm"
                  disabled={chatDraft.trim().length === 0}
                >
                  {L.send}
                </button>
              </form>
            </div>
          )}

          {/* Expandable Gestures & Extra Emojis Popover Tray */}
          {moreOpen && (
            <div className="micro-more-tray">
              <div className="micro-tray-emojis">
                {EXTRA_QUICK_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    className="quick-emoji-btn"
                    onClick={() => {
                      onSendEmoji(em);
                      setMoreOpen(false);
                    }}
                    title={em}
                  >
                    {em}
                  </button>
                ))}
              </div>

              {onTriggerGesture && (
                <div className="micro-tray-gestures">
                  <button
                    type="button"
                    className="gesture-pill-btn"
                    onClick={() => onTriggerGesture('nod')}
                    title={lang === 'zh' ? '点头 (1)' : 'Nod (1)'}
                  >
                    <span>🙂</span>
                    <span>{lang === 'zh' ? '点头' : 'Nod'}</span>
                    <kbd className="gesture-kbd">1</kbd>
                  </button>
                  <button
                    type="button"
                    className="gesture-pill-btn"
                    onClick={() => onTriggerGesture('shake')}
                    title={lang === 'zh' ? '摇头 (2)' : 'Shake (2)'}
                  >
                    <span>🙅</span>
                    <span>{lang === 'zh' ? '摇头' : 'Shake'}</span>
                    <kbd className="gesture-kbd">2</kbd>
                  </button>
                  <button
                    type="button"
                    className={`gesture-pill-btn ${
                      localLookAtSeat !== null && localLookAtSeat !== mySeat
                        ? 'is-stare-active'
                        : ''
                    }`}
                    onClick={() => onTriggerGesture('stare')}
                    title={lang === 'zh' ? '死盯 (3)' : 'Stare (3)'}
                  >
                    <span>👁️</span>
                    <span>{lang === 'zh' ? '死盯' : 'Stare'}</span>
                    <kbd className="gesture-kbd">3</kbd>
                  </button>
                  <button
                    type="button"
                    className="gesture-pill-btn"
                    onClick={() => onTriggerGesture('shrug')}
                    title={lang === 'zh' ? '摊手 (4)' : 'Shrug (4)'}
                  >
                    <span>🤷</span>
                    <span>{lang === 'zh' ? '摊手' : 'Shrug'}</span>
                    <kbd className="gesture-kbd">4</kbd>
                  </button>
                </div>
              )}

              {onToggleLookMode && (
                <button
                  type="button"
                  className={`look-mode-btn ${
                    lookControlMode === 'look' ? 'is-look-active' : ''
                  }`}
                  onClick={onToggleLookMode}
                  style={{ width: '100%', justifyContent: 'center' }}
                >
                  <span>{lookControlMode === 'look' ? '👀' : '🎥'}</span>
                  <span>
                    {lookControlMode === 'look'
                      ? lang === 'zh'
                        ? '当前：滑动转头盯人'
                        : 'Mode: Head-Look Gaze'
                      : lang === 'zh'
                        ? '当前：滑动环绕镜头'
                        : 'Mode: Camera Orbit'}
                  </span>
                </button>
              )}
            </div>
          )}

          {/* Ultra-Compact Corner Social Pill: Chat + 4 Expressive Quick Emojis + [+] */}
          <div className="emoji-chat-bar quick-emoji-bar">
            <button
              type="button"
              className="btn-sm chat-toggle-btn micro-chat-toggle"
              onClick={() => {
                setChatOpen((o) => !o);
                setMoreOpen(false);
                setUnreadCount(0);
              }}
              title={L.chatToggle}
            >
              <span>💬</span>
              <span className="micro-chat-label">{L.chatToggle}</span>
              {unreadCount > 0 && !chatOpen && (
                <span className="chat-unread-dot">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            <div className="bar-divider" />

            {PRIMARY_QUICK_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                className="quick-emoji-btn"
                onClick={() => onSendEmoji(em)}
                title={em}
              >
                {em}
              </button>
            ))}

            <button
              type="button"
              className={`micro-more-btn ${moreOpen ? 'is-open' : ''}`}
              onClick={() => {
                setMoreOpen((o) => !o);
                setChatOpen(false);
              }}
              aria-label={lang === 'zh' ? '更多表情与动作' : 'More reactions & gestures'}
              title={lang === 'zh' ? '肢体动作 & 更多表情 (1-4)' : 'Head Gestures & More Emojis (1-4)'}
            >
              {moreOpen ? '✕' : '+'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
