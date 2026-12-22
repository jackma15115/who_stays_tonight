/**
 * The game as it looked before 「下班别走」 got its new stage: `?old` in the address, and nothing else, brings it up. Everything
 * of it is behind this file: scene, dialogs, HUD, styles, fonts and models. The game itself goes on in ../App.tsx.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getCharacter } from '@shared/catalog.ts';
import {
  getRankTier,
  RANK_TIERS,
  type AiDifficulty,
  type CardType,
  type GameMode,
  type Lang,
  type WorkAppId,
} from '@shared/constants.ts';
import { t } from '@shared/i18n.ts';
import type {
  ChatMessage,
  MatchSettlementEntry,
  PublicGameState,
  RoomClientMsg,
  RoomInviteItem,
  RoomServerMsg,
  SeatActFrame,
  UserProfile,
} from '@shared/protocol.ts';
import { api, type HealthResponse, type MatchServerMsgWithRouting } from '../api.ts';
import {
  ART_MODE_CARTRIDGES,
  ART_PALETTE,
  createAmbientMenuDioramaState,
  GAME_MENU_SCOPED_CSS,
} from '../art/ArtBible.ts';
import {
  GameCrestLogo,
  IconAiChip,
  IconAlertSiren,
  IconAudioMute,
  IconAudioOn,
  IconCoinChip,
  IconComic,
  IconCrosshairPlay,
  IconDispatchMail,
  IconDossier,
  IconFullscreen,
  IconRotateLandscape,
  IconKeycard,
  IconRankCrest,
  IconServerNode,
  IconSquad,
  IconSuspectUser,
  IconTrophy,
  IconWardrobe,
  ModeCartridgeIcon,
} from '../art/GameIcons.tsx';
import { soundEngine } from '../audio/SoundEngine.ts';
import { CareerModal } from '../components/CareerModal.tsx';
import { ComicIntroModal } from '../components/ComicIntroModal.tsx';
import { FriendsModal } from '../components/FriendsModal.tsx';
import {
  GameTableHUD,
  type FloatingReaction,
  type HudChatMessage,
  type HudConnectionState,
  type LookControlMode,
  type PoseGesture,
  type SeatPoseFrame,
} from '../components/GameTableHUD.tsx';
import { LeaderboardModal } from '../components/LeaderboardModal.tsx';
import { PhoneCheckModal } from '../components/PhoneCheckModal.tsx';
import { ShopModal } from '../components/ShopModal.tsx';
import { OfficeScene, type SeatScreenPosition } from '../scene/OfficeScene.ts';
import '../styles.css';
import './page.ts';

type Screen = 'auth' | 'lobby' | 'game';
type MenuScreen = 'title' | 'play_lobby';
type PlayEntryTab = 'ranked' | 'solo' | 'private';
type MatchStage = 'local' | 'nearby' | 'any';

interface OutboundPoseMsg {
  t: 'pose';
  yaw: number;
  pitch: number;
  lean?: number;
  gesture?: PoseGesture;
  lookAtSeat?: number | null;
}

interface InboundPoseMsg {
  t: 'pose';
  seat: number;
  yaw: number;
  pitch: number;
  lean: number;
  gesture: PoseGesture;
  lookAtSeat: number | null;
  ts: number;
}

type OutboundRoomMsg = (RoomClientMsg & { actionId?: string }) | OutboundPoseMsg;
type InboundRoomMsg = (RoomServerMsg & { serverTs?: number }) | InboundPoseMsg;

interface LocalPoseCallbackPayload {
  yaw: number;
  pitch: number;
  lean?: number;
  gesture?: PoseGesture;
  lookAtSeat?: number | null;
}

interface OfficeScenePoseBridge {
  setPoseCallback?: (cb: (pose: LocalPoseCallbackPayload) => void) => void;
  applyRemotePose?: (poseFrame: SeatPoseFrame) => void;
  triggerLocalGesture?: (gesture: PoseGesture, targetSeat?: number | null) => void;
  setLookControlMode?: (mode: LookControlMode) => void;
}

/** A scene that can play the named acts of the AI seats implements this; others just get the pose frames. */
interface SeatActBridge {
  applySeatAct?: (act: SeatActFrame) => void;
}

/** Lines spoken by AI seats arrive as a key plus the Chinese text: show them in the player's language. */
function localizeBotLine(cm: ChatMessage): ChatMessage {
  if (!cm.key) return cm;
  let lang: Lang = 'zh';
  try {
    lang = localStorage.getItem('ol_lang') === 'en' ? 'en' : 'zh';
  } catch {
    /* keep zh */
  }
  const line = t(lang).botLines[cm.key];
  return line ? { ...cm, text: line } : cm;
}

interface RoomEntryOptions {
  ticket?: string | null;
  code?: string | null;
  wsUrl?: string | null;
  unitUrl?: string | null;
}

interface ActiveRoomConnection {
  roomId: string;
  opts?: RoomEntryOptions;
}

interface PendingActionState {
  id: string;
  zh: string;
  en: string;
}

interface OptimisticEchoEntry {
  optMsgId: string;
  kind: 'chat' | 'emoji';
  seat: number;
  value: string;
  ts: number;
}

interface MatchProposalState {
  id: string;
  players: string[];
  readyMs: number;
  deadlineAt: number;
  accepted: number;
  total: number;
  hasAccepted: boolean;
}

interface MatchQueueState {
  active: boolean;
  region: string;
  stage: MatchStage;
  startedAt: number;
  waitMs: number;
  canAi: boolean;
  proposal: MatchProposalState | null;
}

const COMIC_SEEN_KEY = 'ol_comic_intro_seen';
const MUTED_STORAGE_KEY = 'ol_muted';
// GameTableHUD already renders PhoneCheckModal internally; keep guard true to prevent double-mounting.
const HUD_MOUNTS_PHONE_MODAL = true;

// 500ms+ High-Latency UX & Pose Frame-Sync timing constants
const PING_INTERVAL_MS = 4_000;
const ACTION_LOCK_SAFETY_MS = 2_500;
const OPTIMISTIC_ECHO_TTL_MS = 6_000;
const RECONNECT_DELAYS_MS = [350, 800, 1_500, 2_500, 4_000, 6_000] as const;
const POSE_UI_THROTTLE_MS = 400;
const STARE_HEARTBEAT_COOLDOWN_MS = 3_000;
const STARE_CYCLE_RESET_MS = 4_500;

const REGION_CHOICES: readonly { code: string; zh: string; en: string }[] = [
  { code: '',      zh: '自动就近分配 (Auto)', en: 'Auto-Detect Nearest' },
  { code: 'AS-SE', zh: '东南亚 (AS-SE)',      en: 'SE Asia (AS-SE)' },
  { code: 'AS-E',  zh: '东亚 (AS-E)',         en: 'East Asia (AS-E)' },
  { code: 'AS-S',  zh: '南亚 (AS-S)',         en: 'South Asia (AS-S)' },
  { code: 'OC',    zh: '大洋洲 (OC)',         en: 'Oceania (OC)' },
  { code: 'NA-E',  zh: '北美东 (NA-E)',       en: 'North America East (NA-E)' },
  { code: 'NA-W',  zh: '北美西 (NA-W)',       en: 'North America West (NA-W)' },
  { code: 'EU-W',  zh: '西欧 (EU-W)',         en: 'West Europe (EU-W)' },
  { code: 'EU-E',  zh: '东欧 (EU-E)',         en: 'East Europe (EU-E)' },
  { code: 'SA',    zh: '南美 (SA)',           en: 'South America (SA)' },
  { code: 'ME',    zh: '中东 (ME)',           en: 'Middle East (ME)' },
  { code: 'AF',    zh: '非洲 (AF)',           en: 'Africa (AF)' },
];

function computeTierProgress(rp: number) {
  const current = getRankTier(rp);
  const idx = RANK_TIERS.findIndex((tier) => tier.id === current.id);
  const next = idx >= 0 && idx < RANK_TIERS.length - 1 ? RANK_TIERS[idx + 1] : null;
  if (!next) {
    return { current, next: null, pct: 100, needed: 0 };
  }
  const span = Math.max(1, next.minRp - current.minRp);
  const pct = Math.max(0, Math.min(100, Math.round(((rp - current.minRp) / span) * 100)));
  return { current, next, pct, needed: Math.max(0, next.minRp - rp) };
}

export const OldApp: React.FC = () => {
  const [lang, setLang] = useState<Lang>(() => {
    try {
      return localStorage.getItem('ol_lang') === 'en' ? 'en' : 'zh';
    } catch {
      return 'zh';
    }
  });
  const [token, setToken] = useState<string | null>(() => {
    try {
      return localStorage.getItem('ol_token');
    } catch {
      return null;
    }
  });
  const [user, setUser] = useState<UserProfile | null>(null);
  const [screen, setScreen] = useState<Screen>('auth');
  const [isMuted, setIsMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem(MUTED_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  // Backend cluster health / architecture indicator (ALL_IN_ONE vs GAME_MASTER -> GAME_UNIT)
  const [healthInfo, setHealthInfo] = useState<HealthResponse | null>(null);

  // Auth form state
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [authRegion, setAuthRegion] = useState('');
  const [detectedRegion, setDetectedRegion] = useState('AS-SE');
  const [authErr, setAuthErr] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Lobby & modal controls
  const [selectedMode, setSelectedMode] = useState<GameMode>('classic');
  const [aiDifficulty, setAiDifficulty] = useState<AiDifficulty>(1);
  const [joinCode, setJoinCode] = useState('');
  const [lobbyBusy, setLobbyBusy] = useState(false);
  const [lobbyErr, setLobbyErr] = useState('');
  const [inGameError, setInGameError] = useState<string | null>(null);

  const [showShop, setShowShop] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [showCareer, setShowCareer] = useState(false);
  const [showFriends, setShowFriends] = useState(false);
  const [showComic, setShowComic] = useState(false);

  // Multi-Level AAA Main Menu Hierarchy (Level 1 Title -> Level 2 Play Lobby -> Level 3 Matchmaking/Table)
  const [menuScreen, setMenuScreen] = useState<MenuScreen>('title');
  const [playEntryTab, setPlayEntryTab] = useState<PlayEntryTab>('ranked');

  // Landscape-Only Gate & Click-Triggered Auto-Fullscreen state
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1440,
    h: typeof window !== 'undefined' ? window.innerHeight : 900,
  }));
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    const d = document as Document & { webkitFullscreenElement?: Element | null };
    return Boolean(d.fullscreenElement || d.webkitFullscreenElement);
  });

  // Diegetic CCTV clock seconds ticker on Title/Menu screens
  const [cctvSec, setCctvSec] = useState(19);

  // Social polling in Lobby (incoming friend requests + active room invites)
  const [pendingFriendCount, setPendingFriendCount] = useState(0);
  const [roomInvites, setRoomInvites] = useState<RoomInviteItem[]>([]);

  // Online matchmaking queue state
  const [matchState, setMatchState] = useState<MatchQueueState>({
    active: false,
    region: '',
    stage: 'local',
    startedAt: 0,
    waitMs: 0,
    canAi: false,
    proposal: null,
  });
  const [queueNowMs, setQueueNowMs] = useState(() => Date.now());
  const matchWsRef = useRef<WebSocket | null>(null);

  // In-game table state
  const [gameState, setGameState] = useState<PublicGameState | null>(null);
  // what the match that has just ended was worth, by account, once it is settled
  const [settled, setSettled] = useState<Record<string, MatchSettlementEntry> | null>(null);
  const [mySeat, setMySeat] = useState(0);
  const mySeatRef = useRef(0);
  const [myHand, setMyHand] = useState<CardType[]>([]);
  const [myDice, setMyDice] = useState<number[]>([]);
  const [chatMessages, setChatMessages] = useState<HudChatMessage[]>([]);
  const [floatingReactions, setFloatingReactions] = useState<FloatingReaction[]>([]);
  const [seatPositions, setSeatPositions] = useState<SeatScreenPosition[]>([]);

  // Real-Time Pose Frame-Sync, Gaze-Lock & Head-Gesture state
  const [seatPoses, setSeatPoses] = useState<Record<number, SeatPoseFrame>>({});
  const seatPosesRef = useRef<Record<number, SeatPoseFrame>>({});
  const lastPoseUiCommitRef = useRef<Record<number, number>>({});
  const lastStareHeartbeatAtRef = useRef<number>(0);

  const [localLookAtSeat, setLocalLookAtSeat] = useState<number | null>(null);
  const localLookAtSeatRef = useRef<number | null>(null);
  const [lookControlMode, setLookControlMode] = useState<LookControlMode>('orbit');
  const lookControlModeRef = useRef<LookControlMode>('orbit');
  const stareCycleSeatRef = useRef<number | null>(null);
  const stareCycleTsRef = useRef<number>(0);

  // High-latency (500ms+) RTT, NTP clock offset, optimistic lock & auto-reconnect state
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const hasPongOffsetRef = useRef<boolean>(false);

  const [connectionState, setConnectionState] = useState<HudConnectionState>('connected');
  const [reconnectAttempt, setReconnectAttempt] = useState<number>(0);
  const reconnectAttemptRef = useRef<number>(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingIntervalRef = useRef<number | null>(null);

  const [pendingAction, setPendingAction] = useState<PendingActionState | null>(null);
  const pendingActionRef = useRef<PendingActionState | null>(null);
  const pendingActionTimerRef = useRef<number | null>(null);
  const actionSeqRef = useRef<number>(0);

  const activeRoomConnRef = useRef<ActiveRoomConnection | null>(null);
  const intentionalLeaveRef = useRef<boolean>(false);
  const connGenRef = useRef<number>(0);
  const queuedActionRef = useRef<OutboundRoomMsg | null>(null);
  const optimisticEchoesRef = useRef<OptimisticEchoEntry[]>([]);
  const inGameErrorTimerRef = useRef<number | null>(null);

  const roomWsRef = useRef<WebSocket | null>(null);
  const prevGameStateRef = useRef<PublicGameState | null>(null);
  const reactionTimersRef = useRef<number[]>([]);
  const transitionTimersRef = useRef<number[]>([]);

  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<OfficeScene | null>(null);

  const L = t(lang);

  // Ambient 4-seat 3D table diorama state shown behind Auth & Lobby screens
  const ambientDioramaState = useMemo(
    () =>
      createAmbientMenuDioramaState(
            user?.equippedCharId,
            user?.equippedOutfitId,
            selectedMode,
          ),
    [user?.equippedCharId, user?.equippedOutfitId, selectedMode],
  );
  const ambientDioramaRef = useRef<PublicGameState>(ambientDioramaState);
  ambientDioramaRef.current = ambientDioramaState;

  // Keep refs synchronized for zero-stale-closure callbacks
  useEffect(() => {
    mySeatRef.current = mySeat;
  }, [mySeat]);

  useEffect(() => {
    lookControlModeRef.current = lookControlMode;
  }, [lookControlMode]);

  // Subtle CCTV timestamp second tick while on Auth / Lobby screens
  useEffect(() => {
    if (screen === 'game') return;
    const id = window.setInterval(() => {
      setCctvSec((prev) => (prev + 1) % 60);
    }, 1_000);
    return () => window.clearInterval(id);
  }, [screen]);

  // Wire OfficeScene real-time pose callback -> localLookAtSeat + live roomWs `{ t: 'pose' }` stream
  const bindScenePoseBridge = useCallback((sc: OfficeScene | null) => {
    if (!sc) return;
    const poseScene = sc as unknown as OfficeScenePoseBridge;
    poseScene.setPoseCallback?.((p) => {
      const lookAt = p.lookAtSeat ?? null;
      localLookAtSeatRef.current = lookAt;
      setLocalLookAtSeat((prev) => (prev === lookAt ? prev : lookAt));

      // Stream live pose frames ONLY when roomWs is OPEN; never queue stale pose frames across disconnects
      const ws = roomWsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        const poseMsg: OutboundPoseMsg = {
          t: 'pose',
          yaw: Number((p.yaw ?? 0).toFixed(3)),
          pitch: Number((p.pitch ?? 0).toFixed(3)),
          lean: Number((p.lean ?? 0).toFixed(3)),
          gesture: p.gesture ?? 'none',
          lookAtSeat: lookAt,
        };
        ws.send(JSON.stringify(poseMsg));
      }
    });
    poseScene.setLookControlMode?.(lookControlModeRef.current);
  }, []);

  const resetPoseState = useCallback((resetLookMode = false) => {
    seatPosesRef.current = {};
    lastPoseUiCommitRef.current = {};
    lastStareHeartbeatAtRef.current = 0;
    stareCycleSeatRef.current = null;
    stareCycleTsRef.current = 0;
    localLookAtSeatRef.current = null;
    setSeatPoses({});
    setLocalLookAtSeat(null);
    if (resetLookMode) {
      lookControlModeRef.current = 'orbit';
      setLookControlMode('orbit');
      const poseScene = sceneRef.current as unknown as OfficeScenePoseBridge | null;
      poseScene?.setLookControlMode?.('orbit');
    }
  }, []);

  // 1. Unlock procedural Web Audio on first user gesture
  useEffect(() => {
    const unlockAudio = () => {
      soundEngine.unlock();
    };
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('touchstart', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('touchstart', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, []);

  // 1B. Viewport tracking, Fullscreen sync, Click-Triggered Auto-Fullscreen & ESC Level-2 -> Level-1 return
  const requestLandscapeFullscreen = useCallback((forceInWebdriver = false) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const isWebdriver = typeof navigator !== 'undefined' && navigator.webdriver === true;
    if (isWebdriver && !forceInWebdriver) return;

    try {
      const d = document as Document & { webkitFullscreenElement?: Element | null };
      const el = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      if (!d.fullscreenElement && !d.webkitFullscreenElement) {
        if (typeof el.requestFullscreen === 'function') {
          const p = el.requestFullscreen({ navigationUI: 'hide' });
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } else if (typeof el.webkitRequestFullscreen === 'function') {
          const p = el.webkitRequestFullscreen();
          if (p && typeof (p as Promise<void>).catch === 'function') {
            (p as Promise<void>).catch(() => {});
          }
        }
      }
    } catch {
      /* ignore browser fullscreen restriction */
    }

    try {
      const ori = (
        window.screen as unknown as { orientation?: { lock?: (mode: string) => Promise<void> } }
      ).orientation;
      const lp = ori?.lock?.('landscape');
      if (lp && typeof lp.catch === 'function') lp.catch(() => {});
    } catch {
      /* ignore orientation lock restriction */
    }
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    soundEngine.unlock();
    soundEngine.playClick();
    if (typeof document === 'undefined') return;
    try {
      const d = document as Document & {
        webkitFullscreenElement?: Element | null;
        webkitExitFullscreen?: () => Promise<void> | void;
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
        requestLandscapeFullscreen(true);
      }
    } catch {
      /* ignore fullscreen toggle error */
    }
  }, [requestLandscapeFullscreen]);

  useEffect(() => {
    const syncViewport = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    const syncFs = () => {
      const d = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(d.fullscreenElement || d.webkitFullscreenElement));
    };
    const mql = window.matchMedia?.('(orientation: portrait)');
    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', syncViewport);
    window.visualViewport?.addEventListener('resize', syncViewport);
    mql?.addEventListener?.('change', syncViewport);
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs as EventListener);
    return () => {
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', syncViewport);
      window.visualViewport?.removeEventListener('resize', syncViewport);
      mql?.removeEventListener?.('change', syncViewport);
      document.removeEventListener('fullscreenchange', syncFs);
      document.removeEventListener('webkitfullscreenchange', syncFs as EventListener);
    };
  }, []);

  // Global first/interactive click auto-fullscreen (skipped in headless WebDriver unless .fullscreen-toggle-btn clicked)
  useEffect(() => {
    const onInteractiveClick = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('.fullscreen-toggle-btn')) return;
      if (
        target.closest(
          'button, [role="button"], input[type="submit"], .hand-card, .ol-menu-blade, .ol-mode-cartridge',
        )
      ) {
        requestLandscapeFullscreen(false);
      }
    };
    window.addEventListener('click', onInteractiveClick, { capture: true });
    return () => {
      window.removeEventListener('click', onInteractiveClick, { capture: true });
    };
  }, [requestLandscapeFullscreen]);

  // ESC returns from Level 2 Play Lobby -> Level 1 Main Title Screen when no modal is open
  useEffect(() => {
    if (screen !== 'lobby' || menuScreen !== 'play_lobby' || matchState.active) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showShop || showLeaderboard || showCareer || showFriends || showComic) return;
      if (document.querySelector('.modal-backdrop')) return;
      e.preventDefault();
      soundEngine.playClick();
      setMenuScreen('title');
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [
    matchState.active,
    menuScreen,
    screen,
    showCareer,
    showComic,
    showFriends,
    showLeaderboard,
    showShop,
  ]);

  // Sync mute state with SoundEngine
  useEffect(() => {
    soundEngine.setMuted(isMuted);
    try {
      localStorage.setItem(MUTED_STORAGE_KEY, isMuted ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [isMuted]);

  // Start / stop late-night office ambience when entering or leaving a game table
  useEffect(() => {
    if (screen === 'game') {
      soundEngine.startAmbience();
    } else {
      soundEngine.stopAmbience();
    }
    return () => {
      soundEngine.stopAmbience();
    };
  }, [screen]);

  const handleToggleMute = useCallback(() => {
    soundEngine.unlock();
    setIsMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      if (!next) {
        soundEngine.playClick();
      }
      return next;
    });
  }, []);

  const handleChangeLang = useCallback(
    (nextLang: Lang) => {
      soundEngine.unlock();
      soundEngine.playClick();
      setLang(nextLang);
      try {
        localStorage.setItem('ol_lang', nextLang);
      } catch {
        /* ignore */
      }
      if (token) {
        void api.setLang(token, nextLang).catch(() => {});
      }
    },
    [token],
  );

  // Detect nearest region & probe backend runtime / serverMode silently on mount
  useEffect(() => {
    void api
      .getRegion()
      .then((res) => {
        if (res.region) setDetectedRegion(res.region);
      })
      .catch(() => {});

    void api
      .getHealth()
      .then((res) => {
        if (res && (res.runtime || res.serverMode)) {
          setHealthInfo(res);
          if (res.region) {
            setDetectedRegion((prev) => prev || res.region!);
          }
        }
      })
      .catch(() => {
        /* ignore silently if older server does not expose /api/health */
      });
  }, []);

  // Load authenticated user profile when token is present
  const refreshProfile = useCallback(
    async (tok?: string | null) => {
      const activeTok = tok ?? token;
      if (!activeTok) return;
      try {
        const res = await api.profile(activeTok);
        setUser(res.user);
      } catch {
        /* ignore transient network error */
      }
    },
    [token],
  );

  useEffect(() => {
    if (!token) {
      setUser(null);
      setScreen('auth');
      return;
    }
    let cancelled = false;
    api
      .profile(token)
      .then((res) => {
        if (cancelled) return;
        setUser(res.user);
        if (res.user.preferredLang) {
          setLang(res.user.preferredLang);
          try {
            localStorage.setItem('ol_lang', res.user.preferredLang);
          } catch {
            /* ignore */
          }
        }
        setScreen((cur) => (cur === 'game' ? 'game' : 'lobby'));
      })
      .catch(() => {
        if (cancelled) return;
        try {
          localStorage.removeItem('ol_token');
        } catch {
          /* ignore */
        }
        setToken(null);
        setUser(null);
        setScreen('auth');
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  // Mount full-bleed 3D OfficeScene canvas (graceful fallback if WebGL unavailable)
  useEffect(() => {
    if (!canvasWrapRef.current) return;
    let sc: OfficeScene | null = null;
    try {
      sc = new OfficeScene(canvasWrapRef.current);
      sceneRef.current = sc;
      bindScenePoseBridge(sc);
      sc.syncState(ambientDioramaRef.current, 0);
    } catch {
      sceneRef.current = null;
    }
    return () => {
      sc?.dispose();
      sceneRef.current = null;
    };
  }, [bindScenePoseBridge]);

  // Sync 3D OfficeScene: real match state during 'game', or 4-coworker diorama during 'auth'/'lobby'
  useEffect(() => {
    if (screen === 'game') {
      sceneRef.current?.syncState(gameState, mySeat);
      if (gameState) {
        setSeatPositions(sceneRef.current?.getSeatScreenPositions() ?? []);
      }
    } else {
      sceneRef.current?.syncState(ambientDioramaState, 0);
    }
  }, [screen, gameState, mySeat, ambientDioramaState]);

  // Subtle ambient coworker glances across the dim walnut table while on Title Screen or Main Menu
  useEffect(() => {
    if (screen === 'game') return;
    let step = 0;
    const script: Array<{
      seat: number;
      lookAtSeat: number | null;
      yaw: number;
      pitch: number;
      lean: number;
      gesture: PoseGesture;
    }> = [
      { seat: 2, lookAtSeat: 0, yaw: 0, pitch: 0.04, lean: 0.08, gesture: 'none' },
      { seat: 1, lookAtSeat: 2, yaw: -0.35, pitch: 0.02, lean: 0.05, gesture: 'nod' },
      { seat: 3, lookAtSeat: 1, yaw: 0.25, pitch: -0.02, lean: 0.04, gesture: 'none' },
      { seat: 2, lookAtSeat: 3, yaw: -0.32, pitch: 0.03, lean: 0.06, gesture: 'shrug' },
      { seat: 1, lookAtSeat: 0, yaw: 0.38, pitch: 0.04, lean: 0.07, gesture: 'none' },
      { seat: 3, lookAtSeat: 0, yaw: -0.38, pitch: 0.03, lean: 0.07, gesture: 'nod' },
    ];
    const id = window.setInterval(() => {
      const poseScene = sceneRef.current as unknown as OfficeScenePoseBridge | null;
      if (!poseScene?.applyRemotePose) return;
      const cue = script[step % script.length];
      step += 1;
      poseScene.applyRemotePose({
        seat: cue.seat,
        yaw: cue.yaw,
        pitch: cue.pitch,
        lean: cue.lean,
        gesture: cue.gesture,
        lookAtSeat: cue.lookAtSeat,
        ts: Date.now(),
      });
    }, 2_800);
    return () => window.clearInterval(id);
  }, [screen]);

  // Smooth 100ms seat screen projection interval while floating reactions are active
  useEffect(() => {
    if (screen !== 'game' || floatingReactions.length === 0) return;
    const updatePositions = () => {
      if (sceneRef.current) {
        setSeatPositions(sceneRef.current.getSeatScreenPositions());
      }
    };
    updatePositions();
    const timerId = window.setInterval(updatePositions, 100);
    return () => window.clearInterval(timerId);
  }, [screen, floatingReactions.length]);

  // Smart target selection & cycling for Death Stare (`gesture === 'stare'`)
  const resolveDeathStareTarget = useCallback((explicitTarget?: number | null): number | null => {
    if (typeof explicitTarget === 'number') {
      stareCycleSeatRef.current = explicitTarget;
      stareCycleTsRef.current = Date.now();
      return explicitTarget;
    }

    const st = prevGameStateRef.current;
    const meSeat = mySeatRef.current;
    if (!st || !st.seats.length) {
      return localLookAtSeatRef.current;
    }

    const aliveOpponents = st.seats
      .filter((s) => s.alive && s.seat !== meSeat)
      .map((s) => s.seat);
    const candidates =
      aliveOpponents.length > 0
        ? aliveOpponents
        : st.seats.filter((s) => s.seat !== meSeat).map((s) => s.seat);

    if (candidates.length === 0) return null;

    const now = Date.now();
    const recentCycleSeat =
      now - stareCycleTsRef.current < STARE_CYCLE_RESET_MS ? stareCycleSeatRef.current : null;

    let nextTarget: number;
    if (recentCycleSeat !== null && candidates.includes(recentCycleSeat)) {
      const curIdx = candidates.indexOf(recentCycleSeat);
      nextTarget = candidates[(curIdx + 1) % candidates.length];
    } else {
      const preferred =
        localLookAtSeatRef.current ??
        st.lastPlay?.seat ??
        st.currentBid?.seat ??
        st.turnSeat;
      nextTarget =
        preferred !== null && preferred !== undefined && candidates.includes(preferred)
          ? preferred
          : candidates[0];
    }

    stareCycleSeatRef.current = nextTarget;
    stareCycleTsRef.current = now;
    return nextTarget;
  }, []);

  const handleTriggerGesture = useCallback(
    (gesture: PoseGesture, explicitTarget?: number | null) => {
      soundEngine.unlock();
      soundEngine.playClick();

      const resolvedTarget =
        gesture === 'stare'
          ? resolveDeathStareTarget(explicitTarget)
          : explicitTarget !== undefined
            ? explicitTarget
            : localLookAtSeatRef.current;

      if (gesture === 'stare' && resolvedTarget !== null) {
        localLookAtSeatRef.current = resolvedTarget;
        setLocalLookAtSeat(resolvedTarget);
      }

      const poseScene = sceneRef.current as unknown as OfficeScenePoseBridge | null;
      if (poseScene && typeof poseScene.triggerLocalGesture === 'function') {
        poseScene.triggerLocalGesture(gesture, resolvedTarget);
      } else {
        // Headless / non-WebGL fallback: still transmit pose gesture frame directly over roomWs
        const ws = roomWsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
          const fallbackPose: OutboundPoseMsg = {
            t: 'pose',
            yaw: 0,
            pitch: 0,
            lean: gesture === 'stare' ? 0.16 : 0,
            gesture,
            lookAtSeat: resolvedTarget ?? null,
          };
          ws.send(JSON.stringify(fallbackPose));
        }
      }
    },
    [resolveDeathStareTarget],
  );

  const handleToggleLookMode = useCallback(() => {
    soundEngine.unlock();
    soundEngine.playClick();
    setLookControlMode((prev) => {
      const next: LookControlMode = prev === 'orbit' ? 'look' : 'orbit';
      lookControlModeRef.current = next;
      const poseScene = sceneRef.current as unknown as OfficeScenePoseBridge | null;
      poseScene?.setLookControlMode?.(next);
      return next;
    });
  }, []);

  // In-game keyboard hotkeys 1..4 for head gestures (ignored when chat input or modal is active)
  useEffect(() => {
    if (screen !== 'game') return;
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
      if (showFriends || showComic || showShop || showLeaderboard || showCareer) return;

      if (e.key === '1') {
        handleTriggerGesture('nod');
      } else if (e.key === '2') {
        handleTriggerGesture('shake');
      } else if (e.key === '3') {
        handleTriggerGesture('stare');
      } else if (e.key === '4') {
        handleTriggerGesture('shrug');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleTriggerGesture,
    screen,
    showCareer,
    showComic,
    showFriends,
    showLeaderboard,
    showShop,
  ]);

  // Live matchmaking timer tick while queuing
  useEffect(() => {
    if (!matchState.active) return;
    setQueueNowMs(Date.now());
    const id = window.setInterval(() => setQueueNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [matchState.active]);

  // Poll api.getFriends() every 12s while in Lobby for live notifications & Room Invite banner
  const refreshFriendsAndInvites = useCallback(async () => {
    if (!token) return;
    try {
      const res = await api.getFriends(token);
      const now = Date.now();
      setPendingFriendCount(res.incomingRequests.length);
      setRoomInvites(res.invites.filter((inv) => !inv.expiresAt || inv.expiresAt > now));
    } catch {
      /* ignore polling error */
    }
  }, [token]);

  useEffect(() => {
    if (screen !== 'lobby' || !token) return;
    void refreshFriendsAndInvites();
    const id = window.setInterval(() => {
      void refreshFriendsAndInvites();
    }, 12_000);
    return () => window.clearInterval(id);
  }, [screen, token, refreshFriendsAndInvites]);

  const stopRoomHeartbeatAndReconnectTimers = useCallback(() => {
    if (pingIntervalRef.current !== null) {
      window.clearInterval(pingIntervalRef.current);
      pingIntervalRef.current = null;
    }
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (pendingActionTimerRef.current !== null) {
      window.clearTimeout(pendingActionTimerRef.current);
      pendingActionTimerRef.current = null;
    }
    if (inGameErrorTimerRef.current !== null) {
      window.clearTimeout(inGameErrorTimerRef.current);
      inGameErrorTimerRef.current = null;
    }
  }, []);

  const clearPendingAction = useCallback(() => {
    if (pendingActionTimerRef.current !== null) {
      window.clearTimeout(pendingActionTimerRef.current);
      pendingActionTimerRef.current = null;
    }
    pendingActionRef.current = null;
    setPendingAction(null);
  }, []);

  const showTransientInGameError = useCallback((msg: string) => {
    setInGameError(msg);
    if (inGameErrorTimerRef.current !== null) {
      window.clearTimeout(inGameErrorTimerRef.current);
    }
    inGameErrorTimerRef.current = window.setTimeout(() => {
      setInGameError(null);
      inGameErrorTimerRef.current = null;
    }, 3_800);
  }, []);

  // Cleanup sockets and timers on unmount
  useEffect(() => {
    return () => {
      intentionalLeaveRef.current = true;
      connGenRef.current += 1;
      stopRoomHeartbeatAndReconnectTimers();
      matchWsRef.current?.close();
      roomWsRef.current?.close();
      for (const tid of reactionTimersRef.current) window.clearTimeout(tid);
      for (const tid of transitionTimersRef.current) window.clearTimeout(tid);
    };
  }, [stopRoomHeartbeatAndReconnectTimers]);

  const clearInGameTimers = useCallback(() => {
    for (const tid of reactionTimersRef.current) window.clearTimeout(tid);
    reactionTimersRef.current = [];
    for (const tid of transitionTimersRef.current) window.clearTimeout(tid);
    transitionTimersRef.current = [];
  }, []);

  // Spawn 3.5-second floating reaction bubble over 3D seat
  const spawnFloatingReaction = useCallback((seatIndex: number, text: string, isEmoji: boolean) => {
    const id = `fr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setFloatingReactions((prev) => [...prev.slice(-15), { id, seatIndex, text, isEmoji }]);
    if (sceneRef.current) {
      setSeatPositions(sceneRef.current.getSeatScreenPositions());
    }
    const timerId = window.setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((item) => item.id !== id));
    }, 3_500);
    reactionTimersRef.current.push(timerId);
  }, []);

  // Detect game state transitions to fire procedural SFX + 3D camera/lighting impacts
  const fireStateTransitionEffects = useCallback(
    (prev: PublicGameState | null, next: PublicGameState, seat: number) => {
      const scene = sceneRef.current;
      const isDice = next.gameMode === 'dice';

      if (!prev) {
        if (next.phase === 'playing' && isDice) {
          soundEngine.playDiceRoll();
          scene?.triggerImpact('dice');
        } else if (next.phase === 'phone_check') {
          soundEngine.playPhoneRing();
          if (next.punishedSeat === seat) soundEngine.playHeartbeat();
        }
        return;
      }

      // 1. New round started
      // (item mode: the cards come some time after the round has begun)
      if (next.phase === 'playing' && (next.round !== prev.round || prev.phase === 'item_break' || prev.phase === 'item_discard')) {
        if (isDice) {
          soundEngine.playDiceRoll();
          scene?.triggerImpact('dice');
        } else if (next.round > 0) {
          soundEngine.playCardThrow(2);
        }
      }

      // 2. Card thrown onto conference table
      if (!isDice && next.lastPlay) {
        const prevKey = prev.lastPlay
          ? `${prev.round}:${prev.pileCount}:${prev.lastPlay.seat}:${prev.lastPlay.count}`
          : '';
        const nextKey = `${next.round}:${next.pileCount}:${next.lastPlay.seat}:${next.lastPlay.count}`;
        if (nextKey !== prevKey) {
          soundEngine.playCardThrow(next.lastPlay.count);
          scene?.triggerImpact('throw');
        }
      }

      // 3. Dice bid raised
      if (isDice && next.currentBid) {
        const prevBidKey = prev.currentBid
          ? `${prev.round}:${prev.currentBid.seat}:${prev.currentBid.quantity}:${prev.currentBid.face}`
          : '';
        const nextBidKey = `${next.round}:${next.currentBid.seat}:${next.currentBid.quantity}:${next.currentBid.face}`;
        if (nextBidKey !== prevBidKey) {
          soundEngine.playDiceBid();
          scene?.triggerImpact('dice');
        }
      }

      // 4. Liar called (Card Reveal)
      if (prev.phase !== 'reveal' && next.phase === 'reveal') {
        soundEngine.playLiarCall();
        scene?.triggerImpact('liar');
      }

      // 5. Dice Call / Spot On Reveal + Poison Energy Drink & Overtime Check
      if (prev.phase !== 'dice_reveal' && next.phase === 'dice_reveal') {
        soundEngine.playLiarCall();
        scene?.triggerImpact('liar');

        const someoneDrank =
          (next.diceReveal?.punishedSeats.length ?? 0) > 0 ||
          next.seats.some((s, idx) => s.energyDrinks > (prev.seats[idx]?.energyDrinks ?? 0));
        const someoneEliminated = next.seats.some(
          (s, idx) => !s.alive && Boolean(prev.seats[idx]?.alive),
        );

        if (someoneDrank) {
          const t1 = window.setTimeout(() => {
            soundEngine.playPoisonDrink();
          }, 260);
          transitionTimersRef.current.push(t1);
        }
        if (someoneEliminated) {
          const t2 = window.setTimeout(() => {
            soundEngine.playPhoneP0Hit();
            sceneRef.current?.triggerImpact('p0');
          }, 560);
          transitionTimersRef.current.push(t2);
        }
      }

      // 6. Phone Check started (or moved to next victim in Devil/Chaos queue)
      if (
        next.phase === 'phone_check' &&
        (prev.phase !== 'phone_check' || next.punishedSeat !== prev.punishedSeat)
      ) {
        soundEngine.playPhoneRing();
        if (next.punishedSeat === seat) {
          const tHb = window.setTimeout(() => {
            soundEngine.playHeartbeat();
          }, 320);
          transitionTimersRef.current.push(tHb);
        }
      }

      // 7. Phone Check result (Safe relief vs P0 emergency bomb hit)
      if (prev.phase !== 'phone_result' && next.phase === 'phone_result' && next.phoneResult) {
        if (next.phoneResult.hitBomb) {
          soundEngine.playPhoneP0Hit();
          scene?.triggerImpact('p0');
        } else {
          soundEngine.playPhoneSafe();
          scene?.triggerImpact('safe');
        }
      }

      // 8. Match ended (Clock-Out Victory vs All-Nighter Overtime Defeat)
      if (prev.phase !== 'ended' && next.phase === 'ended') {
        const tEnd = window.setTimeout(() => {
          if (next.winnerSeat === seat) {
            soundEngine.playVictory();
            sceneRef.current?.triggerImpact('safe');
          } else {
            soundEngine.playDefeat();
            sceneRef.current?.triggerImpact('p0');
          }
        }, 280);
        transitionTimersRef.current.push(tEnd);
      }
    },
    [],
  );

  // Auth submit handler
  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    soundEngine.unlock();
    soundEngine.playClick();
    setAuthErr('');
    setAuthBusy(true);
    try {
      const chosenRegion = authRegion || undefined;
      const res =
        authMode === 'register'
          ? await api.register(username.trim(), password, lang, chosenRegion)
          : await api.login(username.trim(), password, chosenRegion);
      try {
        localStorage.setItem('ol_token', res.token);
      } catch {
        /* ignore */
      }
      setToken(res.token);
      setUser(res.user);
      if (authMode === 'login' && res.user.preferredLang) {
        setLang(res.user.preferredLang);
      }
      setMenuScreen('title');
      setScreen('lobby');

      // Auto-show Comic Story & Rules modal once after first login/register
      let seen = false;
      try {
        seen = localStorage.getItem(COMIC_SEEN_KEY) === '1';
        if (!seen) localStorage.setItem(COMIC_SEEN_KEY, '1');
      } catch {
        /* ignore */
      }
      if (!seen) {
        setShowComic(true);
      }
    } catch (err) {
      setAuthErr(err instanceof Error ? err.message : String(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const logout = () => {
    soundEngine.unlock();
    soundEngine.playClick();
    intentionalLeaveRef.current = true;
    connGenRef.current += 1;
    activeRoomConnRef.current = null;
    queuedActionRef.current = null;
    optimisticEchoesRef.current = [];
    stopRoomHeartbeatAndReconnectTimers();
    clearPendingAction();
    resetPoseState(true);

    matchWsRef.current?.close();
    matchWsRef.current = null;
    roomWsRef.current?.close();
    roomWsRef.current = null;
    clearInGameTimers();
    prevGameStateRef.current = null;
    setGameState(null);
    setPingMs(null);
    setServerOffsetMs(0);
    hasPongOffsetRef.current = false;
    setConnectionState('connected');
    setReconnectAttempt(0);
    setInGameError(null);
    setMatchState({
      active: false,
      region: '',
      stage: 'local',
      startedAt: 0,
      waitMs: 0,
      canAi: false,
      proposal: null,
    });
    try {
      localStorage.removeItem('ol_token');
    } catch {
      /* ignore */
    }
    setMenuScreen('title');
    setToken(null);
    setUser(null);
    setScreen('auth');
  };

  // Raw WS send (supports optional actionId for server-side idempotency; pose frames are never queued)
  const sendRoom = useCallback((msg: OutboundRoomMsg, queueOnReconnect = false) => {
    const ws = roomWsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
      return true;
    }
    if (queueOnReconnect && msg.t !== 'pose') {
      // Queue at most the latest gameplay action during a transient reconnect window
      queuedActionRef.current = msg;
    }
    return false;
  }, []);

  // 0ms Optimistic Gameplay Action Dispatcher with anti-double-submit lock + 2500ms safety unlock
  const dispatchGameplayAction = useCallback(
    (
      msg: RoomClientMsg,
      labelZh: string,
      labelEn: string,
      sfx: 'click' | 'card' | 'heartbeat' = 'click',
    ) => {
      if (pendingActionRef.current !== null) return;

      soundEngine.unlock();
      if (sfx === 'card') {
        soundEngine.playCardSelect();
      } else if (sfx === 'heartbeat') {
        soundEngine.playHeartbeat();
      } else {
        soundEngine.playClick();
      }

      const actionId = `act_${Date.now()}_${++actionSeqRef.current}`;
      const pendingObj: PendingActionState = { id: actionId, zh: labelZh, en: labelEn };
      pendingActionRef.current = pendingObj;
      setPendingAction(pendingObj);

      if (pendingActionTimerRef.current !== null) {
        window.clearTimeout(pendingActionTimerRef.current);
      }
      pendingActionTimerRef.current = window.setTimeout(() => {
        if (pendingActionRef.current?.id === actionId) {
          pendingActionRef.current = null;
          setPendingAction(null);
        }
        pendingActionTimerRef.current = null;
      }, ACTION_LOCK_SAFETY_MS);

      sendRoom({ ...msg, actionId }, true);
    },
    [sendRoom],
  );

  // 0ms Optimistic In-Game Chat & Quick Emoji Echoes with Authoritative Broadcast Deduplication
  const handleSendChatOptimistic = useCallback(
    (rawText: string) => {
      const text = rawText.trim().slice(0, 120);
      if (!text) return;
      soundEngine.unlock();
      soundEngine.playChatMsg();

      const now = Date.now();
      const seat = mySeatRef.current;
      const senderName =
        prevGameStateRef.current?.seats[seat]?.name ??
        user?.username ??
        (lang === 'zh' ? '你' : 'You');
      const optMsgId = `opt_chat_${now}_${Math.random().toString(36).slice(2, 7)}`;

      spawnFloatingReaction(seat, text, false);
      setChatMessages((prev) => [
        ...prev.slice(-59),
        {
          id: optMsgId,
          seat,
          name: senderName,
          text,
          ts: now,
          optimistic: true,
        },
      ]);

      optimisticEchoesRef.current = [
        ...optimisticEchoesRef.current.filter((e) => now - e.ts < OPTIMISTIC_ECHO_TTL_MS),
        { optMsgId, kind: 'chat', seat, value: text, ts: now },
      ];

      sendRoom({ t: 'chat', text });
    },
    [lang, sendRoom, spawnFloatingReaction, user?.username],
  );

  const handleSendEmojiOptimistic = useCallback(
    (emoji: string) => {
      if (!emoji) return;
      soundEngine.unlock();
      soundEngine.playEmoji();

      const now = Date.now();
      const seat = mySeatRef.current;
      const senderName =
        prevGameStateRef.current?.seats[seat]?.name ??
        user?.username ??
        (lang === 'zh' ? '你' : 'You');
      const optMsgId = `opt_em_${now}_${Math.random().toString(36).slice(2, 7)}`;

      spawnFloatingReaction(seat, emoji, true);
      setChatMessages((prev) => [
        ...prev.slice(-59),
        {
          id: optMsgId,
          seat,
          name: senderName,
          emoji,
          ts: now,
          optimistic: true,
        },
      ]);

      optimisticEchoesRef.current = [
        ...optimisticEchoesRef.current.filter((e) => now - e.ts < OPTIMISTIC_ECHO_TTL_MS),
        { optMsgId, kind: 'emoji', seat, value: emoji, ts: now },
      ];

      sendRoom({ t: 'emoji', emoji });
    },
    [lang, sendRoom, spawnFloatingReaction, user?.username],
  );

  // Core room WebSocket opener with 4s RTT Ping/Pong, NTP clock offset sync, 60fps Pose Frame-Sync & 6-step reconnect
  const openRoomSocket = useCallback(
    (roomId: string, opts?: RoomEntryOptions) => {
      if (!token) return;

      const gen = ++connGenRef.current;
      if (pingIntervalRef.current !== null) {
        window.clearInterval(pingIntervalRef.current);
        pingIntervalRef.current = null;
      }
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }

      // Close any previous socket cleanly (stale callbacks are ignored via `gen`)
      if (roomWsRef.current) {
        try {
          roomWsRef.current.close();
        } catch {
          /* ignore */
        }
      }

      const ws = api.openRoomWs(
        roomId,
        token,
        opts?.ticket ?? null,
        (rawMsg: RoomServerMsg) => {
          if (gen !== connGenRef.current) return;
          const msg = rawMsg as InboundRoomMsg;

          if (msg.t === 'pose') {
            const now = Date.now();
            const remoteFrame: SeatPoseFrame = {
              seat: msg.seat,
              yaw: msg.yaw,
              pitch: msg.pitch,
              lean: msg.lean ?? 0,
              gesture: msg.gesture ?? 'none',
              lookAtSeat: msg.lookAtSeat ?? null,
              ts: msg.ts || now,
            };

            // 1. Forward immediately at 60fps to OfficeScene for smooth 3D head/spine interpolation
            const poseScene = sceneRef.current as unknown as OfficeScenePoseBridge | null;
            poseScene?.applyRemotePose?.(remoteFrame);

            // 2. Psychological intimidation heartbeat when an opponent locks a Death Stare onto us
            if (
              remoteFrame.seat !== mySeatRef.current &&
              remoteFrame.gesture === 'stare' &&
              remoteFrame.lookAtSeat === mySeatRef.current &&
              now - lastStareHeartbeatAtRef.current >= STARE_HEARTBEAT_COOLDOWN_MS
            ) {
              lastStareHeartbeatAtRef.current = now;
              soundEngine.playHeartbeat();
            }

            // 3. Smart React HUD state guard: re-render only on gesture/gaze transitions or 400ms active hold
            const prevPose = seatPosesRef.current[remoteFrame.seat];
            const lastCommit = lastPoseUiCommitRef.current[remoteFrame.seat] ?? 0;
            const gestureChanged = (prevPose?.gesture ?? 'none') !== remoteFrame.gesture;
            const gazeChanged = (prevPose?.lookAtSeat ?? null) !== remoteFrame.lookAtSeat;
            const hasActiveTell =
              remoteFrame.gesture !== 'none' || remoteFrame.lookAtSeat !== null;

            if (
              !prevPose ||
              gestureChanged ||
              gazeChanged ||
              (hasActiveTell && now - lastCommit >= POSE_UI_THROTTLE_MS)
            ) {
              const uiFrame: SeatPoseFrame = { ...remoteFrame, ts: now };
              seatPosesRef.current = { ...seatPosesRef.current, [remoteFrame.seat]: uiFrame };
              lastPoseUiCommitRef.current[remoteFrame.seat] = now;
              setSeatPoses(seatPosesRef.current);
            }
            return;
          }

          if (msg.t === 'act') {
            // A named act of an AI seat (glance, peek, fidget...). The table already shows it through the
            // pose frame the server sends along; a scene that can play acts picks it up here.
            const actFrame: SeatActFrame = {
              seat: msg.seat,
              act: msg.act,
              targetSeat: msg.targetSeat ?? null,
              durMs: msg.durMs,
              intensity: msg.intensity,
              ts: msg.ts || Date.now(),
            };
            (sceneRef.current as unknown as SeatActBridge | null)?.applySeatAct?.(actFrame);
            window.dispatchEvent(new CustomEvent<SeatActFrame>('seat-act', { detail: actFrame }));
            return;
          }

          if (msg.t === 'pong') {
            const now = Date.now();
            const rtt = Math.max(1, now - msg.ts);
            setPingMs((prev) => (prev === null ? rtt : Math.round(prev * 0.65 + rtt * 0.35)));
            if (typeof msg.serverTs === 'number' && Number.isFinite(msg.serverTs)) {
              const offsetSample = msg.serverTs - (msg.ts + rtt / 2);
              setServerOffsetMs((prev) =>
                !hasPongOffsetRef.current
                  ? Math.round(offsetSample)
                  : Math.round(prev * 0.6 + offsetSample * 0.4),
              );
              hasPongOffsetRef.current = true;
            }
            return;
          }

          if (msg.t === 'state') {
            // Fallback clock-offset initialization if server attaches serverTs before first pong
            if (
              typeof msg.serverTs === 'number' &&
              Number.isFinite(msg.serverTs) &&
              !hasPongOffsetRef.current
            ) {
              setServerOffsetMs(Math.round(msg.serverTs - Date.now()));
            }

            clearPendingAction();

            const prev = prevGameStateRef.current;
            prevGameStateRef.current = msg.state;
            mySeatRef.current = msg.mySeat;
            if (msg.state.phase !== 'ended') setSettled(null);
            fireStateTransitionEffects(prev, msg.state, msg.mySeat);

            setGameState(msg.state);
            setMySeat(msg.mySeat);
            setMyHand(msg.myHand ?? []);
            setMyDice(msg.myDice ?? []);

            if (msg.state.phase === 'ended' && prev?.phase !== 'ended') {
              void refreshProfile(token);
            }
          } else if (msg.t === 'chat') {
            const cm: ChatMessage = localizeBotLine(msg.msg);
            const now = Date.now();
            optimisticEchoesRef.current = optimisticEchoesRef.current.filter(
              (e) => now - e.ts < OPTIMISTIC_ECHO_TTL_MS,
            );

            // Check if this authoritative chat broadcast matches our own 0ms optimistic echo
            const echoKind: 'chat' | 'emoji' = cm.emoji ? 'emoji' : 'chat';
            const echoVal = cm.emoji ?? cm.text ?? '';
            const matchIdx = optimisticEchoesRef.current.findIndex(
              (e) => e.kind === echoKind && e.seat === cm.seat && e.value === echoVal,
            );

            if (matchIdx >= 0) {
              const matched = optimisticEchoesRef.current[matchIdx];
              optimisticEchoesRef.current.splice(matchIdx, 1);
              setChatMessages((prev) => {
                if (prev.some((x) => x.id === cm.id)) {
                  return prev.filter((x) => x.id !== matched.optMsgId);
                }
                const replaced = prev.map((x) =>
                  x.id === matched.optMsgId ? { ...cm, optimistic: false } : x,
                );
                return replaced.some((x) => x.id === cm.id)
                  ? replaced
                  : [...replaced.slice(-59), { ...cm, optimistic: false }];
              });
              return;
            }

            setChatMessages((prev) => {
              if (prev.some((x) => x.id === cm.id)) return prev;
              if (
                cm.emoji &&
                prev.some(
                  (x) =>
                    x.seat === cm.seat &&
                    x.emoji === cm.emoji &&
                    Math.abs(x.ts - cm.ts) < 2_000,
                )
              ) {
                return prev;
              }
              return [...prev.slice(-59), cm];
            });

            if (cm.text && !cm.emoji && now - cm.ts < 6_000) {
              soundEngine.playChatMsg();
              spawnFloatingReaction(cm.seat, cm.text, false);
            }
          } else if (msg.t === 'emoji') {
            const now = Date.now();
            optimisticEchoesRef.current = optimisticEchoesRef.current.filter(
              (e) => now - e.ts < OPTIMISTIC_ECHO_TTL_MS,
            );

            const matchIdx = optimisticEchoesRef.current.findIndex(
              (e) =>
                e.kind === 'emoji' && e.seat === msg.seatIndex && e.value === msg.emoji,
            );

            if (matchIdx >= 0) {
              const matched = optimisticEchoesRef.current[matchIdx];
              optimisticEchoesRef.current.splice(matchIdx, 1);
              const confirmedMsg: HudChatMessage = {
                id: `em_${msg.ts}_${msg.seatIndex}`,
                seat: msg.seatIndex,
                name: msg.username,
                emoji: msg.emoji,
                ts: msg.ts,
                optimistic: false,
              };
              setChatMessages((prev) =>
                prev.map((m) => (m.id === matched.optMsgId ? confirmedMsg : m)),
              );
              return;
            }

            soundEngine.playEmoji();
            spawnFloatingReaction(msg.seatIndex, msg.emoji, true);
            setChatMessages((prev) => {
              const duplicate = prev.some(
                (m) =>
                  m.seat === msg.seatIndex &&
                  m.emoji === msg.emoji &&
                  Math.abs(m.ts - msg.ts) < 2_000,
              );
              if (duplicate) return prev;
              return [
                ...prev.slice(-59),
                {
                  id: `em_${msg.ts}_${msg.seatIndex}`,
                  seat: msg.seatIndex,
                  name: msg.username,
                  emoji: msg.emoji,
                  ts: msg.ts,
                },
              ];
            });
          } else if (msg.t === 'match_result') {
            if (msg.settlements) {
              setSettled(msg.settlements);
              setUser((prevUser) => {
                if (!prevUser) return prevUser;
                const mine = msg.settlements?.[prevUser.id];
                if (!mine) return prevUser;
                return {
                  ...prevUser,
                  coins: Math.max(0, prevUser.coins + mine.coinsDelta),
                  rankPoints: mine.newRankPoints,
                };
              });
            }
            void refreshProfile(token);
          } else if (msg.t === 'error') {
            clearPendingAction();
            setLobbyErr(msg.msg);
            showTransientInGameError(msg.msg);
          }
        },
        () => {
          if (gen !== connGenRef.current) return;
          if (pingIntervalRef.current !== null) {
            window.clearInterval(pingIntervalRef.current);
            pingIntervalRef.current = null;
          }
          if (intentionalLeaveRef.current || !activeRoomConnRef.current) {
            return;
          }

          // Unexpected mid-session WebSocket drop: keep 3D OfficeScene + GameTableHUD mounted & auto-reconnect!
          const attemptIdx = reconnectAttemptRef.current;
          if (attemptIdx < RECONNECT_DELAYS_MS.length) {
            const nextAttempt = attemptIdx + 1;
            reconnectAttemptRef.current = nextAttempt;
            setReconnectAttempt(nextAttempt);
            setConnectionState('reconnecting');
            const delayMs = RECONNECT_DELAYS_MS[attemptIdx];
            reconnectTimerRef.current = window.setTimeout(() => {
              reconnectTimerRef.current = null;
              const active = activeRoomConnRef.current;
              if (!active || intentionalLeaveRef.current) return;
              openRoomSocket(active.roomId, active.opts);
            }, delayMs);
          } else {
            clearPendingAction();
            queuedActionRef.current = null;
            setConnectionState('offline');
          }
        },
        opts?.wsUrl ?? null,
        opts?.unitUrl ?? null,
      );

      const handleSocketOpen = () => {
        if (gen !== connGenRef.current) return;
        reconnectAttemptRef.current = 0;
        setReconnectAttempt(0);
        setConnectionState('connected');

        const sendPing = () => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ t: 'ping', ts: Date.now() }));
          }
        };
        sendPing();
        if (pingIntervalRef.current !== null) {
          window.clearInterval(pingIntervalRef.current);
        }
        pingIntervalRef.current = window.setInterval(sendPing, PING_INTERVAL_MS);

        if (queuedActionRef.current && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(queuedActionRef.current));
          queuedActionRef.current = null;
        }
      };

      ws.addEventListener('open', handleSocketOpen);
      if (ws.readyState === WebSocket.OPEN) {
        handleSocketOpen();
      }

      roomWsRef.current = ws;
    },
    [
      token,
      clearPendingAction,
      fireStateTransitionEffects,
      refreshProfile,
      showTransientInGameError,
      spawnFloatingReaction,
    ],
  );

  const enterRoom = useCallback(
    (roomId: string, opts?: RoomEntryOptions) => {
      if (!token) return;
      matchWsRef.current?.close();
      matchWsRef.current = null;
      setMatchState({
        active: false,
        region: '',
        stage: 'local',
        startedAt: 0,
        waitMs: 0,
        canAi: false,
        proposal: null,
      });

      intentionalLeaveRef.current = false;
      activeRoomConnRef.current = { roomId, opts };
      reconnectAttemptRef.current = 0;
      setReconnectAttempt(0);
      setConnectionState('connected');
      setPingMs(null);
      hasPongOffsetRef.current = false;
      queuedActionRef.current = null;
      optimisticEchoesRef.current = [];
      clearPendingAction();
      stopRoomHeartbeatAndReconnectTimers();
      clearInGameTimers();
      resetPoseState(false);
      bindScenePoseBridge(sceneRef.current);

      prevGameStateRef.current = null;
      setChatMessages([]);
      setFloatingReactions([]);
      setLobbyErr('');
      setInGameError(null);

      openRoomSocket(roomId, opts);
      setScreen('game');
    },
    [
      token,
      bindScenePoseBridge,
      clearInGameTimers,
      clearPendingAction,
      openRoomSocket,
      resetPoseState,
      stopRoomHeartbeatAndReconnectTimers,
    ],
  );

  const handleManualReconnect = useCallback(() => {
    const active = activeRoomConnRef.current;
    if (!active || !token) return;
    soundEngine.unlock();
    soundEngine.playClick();
    intentionalLeaveRef.current = false;
    reconnectAttemptRef.current = 1;
    setReconnectAttempt(1);
    setConnectionState('reconnecting');
    setInGameError(null);
    openRoomSocket(active.roomId, active.opts);
  }, [openRoomSocket, token]);

  const leaveRoom = useCallback(() => {
    soundEngine.unlock();
    soundEngine.playClick();
    intentionalLeaveRef.current = true;
    connGenRef.current += 1;
    activeRoomConnRef.current = null;
    queuedActionRef.current = null;
    optimisticEchoesRef.current = [];
    stopRoomHeartbeatAndReconnectTimers();
    clearPendingAction();
    resetPoseState(true);

    roomWsRef.current?.close();
    roomWsRef.current = null;
    clearInGameTimers();
    prevGameStateRef.current = null;
    setGameState(null);
    setMyHand([]);
    setMyDice([]);
    setChatMessages([]);
    setFloatingReactions([]);
    setPingMs(null);
    setConnectionState('connected');
    setReconnectAttempt(0);
    setLobbyErr('');
    setInGameError(null);
    sceneRef.current?.syncState(ambientDioramaRef.current, 0);
    setScreen('lobby');
    void refreshProfile();
    void refreshFriendsAndInvites();
  }, [
    clearInGameTimers,
    clearPendingAction,
    refreshFriendsAndInvites,
    refreshProfile,
    resetPoseState,
    stopRoomHeartbeatAndReconnectTimers,
  ]);

  // Lobby Play Actions
  const handleStartSolo = async () => {
    if (!token || lobbyBusy) return;
    soundEngine.unlock();
    soundEngine.playClick();
    setLobbyErr('');
    setLobbyBusy(true);
    try {
      const res = await api.startSolo(token, selectedMode, aiDifficulty);
      enterRoom(res.roomId, {
        ticket: res.ticket,
        wsUrl: res.wsUrl ?? null,
        unitUrl: res.unitUrl ?? null,
      });
    } catch (err) {
      setLobbyErr(err instanceof Error ? err.message : String(err));
    } finally {
      setLobbyBusy(false);
    }
  };

  const handleCreatePrivate = async () => {
    if (!token || lobbyBusy) return;
    soundEngine.unlock();
    soundEngine.playClick();
    setLobbyErr('');
    setLobbyBusy(true);
    try {
      const res = await api.createRoom(token, selectedMode, aiDifficulty);
      enterRoom(res.roomId, {
        ticket: res.ticket ?? null,
        code: res.roomCode ?? res.code,
        wsUrl: res.wsUrl ?? null,
        unitUrl: res.unitUrl ?? null,
      });
    } catch (err) {
      setLobbyErr(err instanceof Error ? err.message : String(err));
    } finally {
      setLobbyBusy(false);
    }
  };

  const handleJoinByCode = async (codeRaw?: string, fallbackRoomId?: string) => {
    if (!token) return;
    soundEngine.unlock();
    soundEngine.playClick();

    const inferredFromRoomId =
      fallbackRoomId && /^c-[a-zA-Z0-9]{6}$/i.test(fallbackRoomId.trim())
        ? fallbackRoomId.trim().slice(2)
        : '';
    const clean = (codeRaw ?? (inferredFromRoomId || joinCode))
      .trim()
      .toUpperCase()
      .replace(/^C-/, '');

    if (clean.length !== 6 && !fallbackRoomId) {
      setLobbyErr(
        lang === 'zh' ? '请输入正确的 6 位房间号' : 'Please enter a valid 6-character room code',
      );
      return;
    }

    setLobbyErr('');
    setLobbyBusy(true);
    try {
      if (clean.length > 0) {
        const res = await api.joinRoom(token, clean);
        setJoinCode('');
        enterRoom(res.roomId, {
          ticket: res.ticket ?? null,
          code: res.roomCode || res.code || clean,
          wsUrl: res.wsUrl ?? null,
          unitUrl: res.unitUrl ?? null,
        });
        return;
      }
      if (fallbackRoomId) {
        enterRoom(fallbackRoomId, {});
      }
    } catch (err) {
      if (fallbackRoomId && err instanceof Error && err.message === 'not found') {
        enterRoom(fallbackRoomId, {});
      } else {
        setLobbyErr(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setLobbyBusy(false);
    }
  };

  const handleCreateAndInviteFriend = async (friendId: string, _friendName: string) => {
    if (!token) return;
    soundEngine.unlock();
    soundEngine.playClick();
    if (screen === 'game' && gameState?.isPrivate && gameState.code) {
      await api.inviteFriend(friendId, gameState.roomId, gameState.code, gameState.gameMode, token);
      return;
    }
    const created = await api.createRoom(token, selectedMode, aiDifficulty);
    const code = created.roomCode || created.code;
    await api.inviteFriend(friendId, created.roomId, code, selectedMode, token);
    setShowFriends(false);
    enterRoom(created.roomId, {
      ticket: created.ticket ?? null,
      code,
      wsUrl: created.wsUrl ?? null,
      unitUrl: created.unitUrl ?? null,
    });
  };

  const handleAcceptInviteBanner = async (inv: RoomInviteItem) => {
    soundEngine.unlock();
    soundEngine.playClick();
    setRoomInvites((prev) => prev.filter((x) => x.id !== inv.id));
    void api.dismissInvite(inv.id, token).catch(() => {});
    await handleJoinByCode(inv.roomCode, inv.roomId);
  };

  const handleDismissInviteBanner = async (inviteId: string) => {
    soundEngine.unlock();
    soundEngine.playClick();
    setRoomInvites((prev) => prev.filter((x) => x.id !== inviteId));
    try {
      await api.dismissInvite(inviteId, token);
    } catch {
      /* ignore */
    }
  };

  // Online Ranked Matchmaking WS
  const startOnlineMatchmaking = () => {
    if (!token) return;
    soundEngine.unlock();
    soundEngine.playClick();
    setLobbyErr('');
    matchWsRef.current?.close();

    const now = Date.now();
    setMatchState({
      active: true,
      region: user?.region ?? detectedRegion,
      stage: 'local',
      startedAt: now,
      waitMs: 0,
      canAi: false,
      proposal: null,
    });

    const ws = api.openMatchWs(
      token,
      (m: MatchServerMsgWithRouting) => {
        if (m.t === 'queued') {
          setMatchState((s) => ({ ...s, region: m.region, stage: 'local' }));
        } else if (m.t === 'status') {
          setMatchState((s) => ({
            ...s,
            waitMs: m.waitMs,
            stage: m.stage,
            canAi: s.canAi || m.waitMs >= 10_000,
          }));
        } else if (m.t === 'can_ai') {
          setMatchState((s) => ({ ...s, canAi: true }));
        } else if (m.t === 'found') {
          soundEngine.playPhoneRing();
          setMatchState((s) => ({
            ...s,
            proposal: {
              id: m.proposalId,
              players: m.players,
              readyMs: m.readyMs || 10_000,
              deadlineAt: Date.now() + (m.readyMs || 10_000),
              accepted: 0,
              total: m.players.length || 4,
              hasAccepted: false,
            },
          }));
        } else if (m.t === 'ready') {
          setMatchState((s) =>
            s.proposal
              ? {
                  ...s,
                  proposal: {
                    ...s.proposal,
                    accepted: m.accepted,
                    total: m.total,
                  },
                }
              : s,
          );
        } else if (m.t === 'requeued') {
          setMatchState((s) => ({ ...s, proposal: null }));
        } else if (m.t === 'matched') {
          soundEngine.playPhoneSafe();
          setMatchState({
            active: false,
            region: '',
            stage: 'local',
            startedAt: 0,
            waitMs: 0,
            canAi: false,
            proposal: null,
          });
          ws.close();
          enterRoom(m.roomId, {
            ticket: m.ticket,
            wsUrl: m.wsUrl ?? null,
            unitUrl: m.unitUrl ?? null,
          });
        } else if (m.t === 'error') {
          if (m.msg && m.msg !== 'cancel' && m.msg !== 'declined' && m.msg !== 'closed') {
            setLobbyErr(m.msg);
          }
          setMatchState({
            active: false,
            region: '',
            stage: 'local',
            startedAt: 0,
            waitMs: 0,
            canAi: false,
            proposal: null,
          });
        }
      },
      () => {
        setMatchState((s) =>
          s.active
            ? {
                active: false,
                region: '',
                stage: 'local',
                startedAt: 0,
                waitMs: 0,
                canAi: false,
                proposal: null,
              }
            : s,
        );
      },
      selectedMode,
    );
    matchWsRef.current = ws;
  };

  const cancelMatchmaking = () => {
    soundEngine.unlock();
    soundEngine.playClick();
    if (matchWsRef.current?.readyState === WebSocket.OPEN) {
      matchWsRef.current.send(JSON.stringify({ t: 'cancel' }));
    }
    matchWsRef.current?.close();
    matchWsRef.current = null;
    setMatchState({
      active: false,
      region: '',
      stage: 'local',
      startedAt: 0,
      waitMs: 0,
      canAi: false,
      proposal: null,
    });
  };

  const acceptMatchProposal = () => {
    if (!matchState.proposal || matchWsRef.current?.readyState !== WebSocket.OPEN) return;
    soundEngine.unlock();
    soundEngine.playClick();
    matchWsRef.current.send(
      JSON.stringify({ t: 'accept', proposalId: matchState.proposal.id }),
    );
    setMatchState((s) =>
      s.proposal ? { ...s, proposal: { ...s.proposal, hasAccepted: true } } : s,
    );
  };

  const declineMatchProposal = () => {
    soundEngine.unlock();
    soundEngine.playClick();
    if (matchState.proposal && matchWsRef.current?.readyState === WebSocket.OPEN) {
      matchWsRef.current.send(
        JSON.stringify({ t: 'decline', proposalId: matchState.proposal.id }),
      );
    }
    matchWsRef.current?.close();
    matchWsRef.current = null;
    setMatchState({
      active: false,
      region: '',
      stage: 'local',
      startedAt: 0,
      waitMs: 0,
      canAi: false,
      proposal: null,
    });
  };

  const pickAiInMatchmaking = () => {
    if (matchWsRef.current?.readyState !== WebSocket.OPEN) return;
    soundEngine.unlock();
    soundEngine.playClick();
    matchWsRef.current.send(JSON.stringify({ t: 'pick_ai', difficulty: aiDifficulty }));
  };

  // Derived UI metrics
  const equippedChar = useMemo(
    () => (user ? getCharacter(user.equippedCharId) : null),
    [user?.equippedCharId],
  );
  const tierProgress = useMemo(
    () => (user ? computeTierProgress(user.rankPoints) : null),
    [user?.rankPoints],
  );

  const clusterBadge = useMemo(() => {
    if (!healthInfo || (!healthInfo.runtime && !healthInfo.serverMode)) return null;
    const isGo = healthInfo.runtime === 'golang';
    const isWorker = healthInfo.runtime === 'worker';
    const runtimeLabel = isGo ? 'GO' : isWorker ? 'EDGE' : (healthInfo.runtime ?? '').toUpperCase();
    const modeLabel = healthInfo.serverMode ?? '';
    const label =
      runtimeLabel && modeLabel
        ? `${runtimeLabel} // ${modeLabel}`
        : runtimeLabel || modeLabel;
    const isDistributed =
      healthInfo.serverMode === 'GAME_MASTER' || healthInfo.serverMode === 'GAME_UNIT';
    return {
      label,
      region: healthInfo.region,
      color: isDistributed ? '#8ab89a' : '#d99b38',
      border: isDistributed ? 'rgba(127, 166, 142, 0.46)' : 'rgba(200, 150, 62, 0.42)',
    };
  }, [healthInfo]);

  const socialBadgeCount = pendingFriendCount + roomInvites.length;
  const topInvite = roomInvites[0] ?? null;

  const elapsedQueueMs = matchState.active
    ? Math.max(matchState.waitMs, queueNowMs - matchState.startedAt)
    : 0;
  const elapsedQueueSec = Math.max(0, Math.floor(elapsedQueueMs / 1000));
  const effectiveStage: MatchStage =
    matchState.stage === 'any' || elapsedQueueSec >= 10
      ? 'any'
      : matchState.stage === 'nearby' || elapsedQueueSec >= 5
        ? 'nearby'
        : 'local';
  const showAiQueueOffer = matchState.canAi || elapsedQueueSec >= 10;

  const currentPrivateRoomInfo =
    screen === 'game' && gameState?.isPrivate && gameState.code
      ? {
          roomId: gameState.roomId,
          roomCode: gameState.code,
          gameMode: gameState.gameMode,
        }
      : null;

  const pendingActionLabel = pendingAction
    ? lang === 'zh'
      ? pendingAction.zh
      : pendingAction.en
    : null;

  const cctvTimeStr = `02:47:${String(cctvSec).padStart(2, '0')}`;
  const isPortraitLocked = viewport.h > viewport.w && viewport.w < 960;

  const selectedCartridge =
    ART_MODE_CARTRIDGES.find((c) => c.id === selectedMode) ?? ART_MODE_CARTRIDGES[0];
  const selectedModeDisplayName =
    lang === 'zh' ? selectedCartridge.titleZh : selectedCartridge.titleEn;

  const formatAiLevelLabel = (d: AiDifficulty): string => {

    return L.aiNames[d];
  };

  return (
    <div className="app-shell">
      <style>{GAME_MENU_SCOPED_CSS}</style>

      {/* Landscape-Only Orientation Gate Overlay (Active on Portrait Mobile Viewports < 960px Wide) */}
      <div
        className={`landscape-lock-overlay ${isPortraitLocked ? 'is-active' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-hidden={!isPortraitLocked}
      >
          <div className="landscape-lock-card">
            <span className="landscape-lock-eyebrow">横屏模式</span>
            <div className="landscape-phone-glyph" aria-hidden="true">
              <IconRotateLandscape size={60} color={ART_PALETTE.tungstenBright} />
            </div>
            <h2 className="landscape-lock-title">
              {lang === 'zh'
                ? '请把屏幕横过来，再上牌桌'
                : 'ROTATE TO LANDSCAPE · ENTER FLOOR 28'}
            </h2>
            <p className="landscape-lock-sub">
              {lang === 'zh'
                ? '这桌牌得横着看：横屏才能把四个人都看全。'
                : 'Built exclusively for widescreen 3D 4-player table play. Rotate your device to continue.'}
            </p>
            <button
              type="button"
              className="ol-launch-blade landscape-lock-btn fullscreen-toggle-btn"
              onClick={() => {
                soundEngine.unlock();
                soundEngine.playClick();
                requestLandscapeFullscreen(true);
              }}
            >
              <span>
                {lang === 'zh' ? '点击进入全屏横屏模式' : 'TAP FOR FULLSCREEN LANDSCAPE'}
              </span>
            </button>
          </div>
      </div>

      {/* Full-bleed 3D Midnight Office Scene Canvas (Live 4-Coworker Diorama in Menu + Table in Match) */}
      <div ref={canvasWrapRef} className="canvas-bg" />

      {/* Diegetic Film Grain, Chiaroscuro Vignette & CCTV Telemetry (Title & Menu) */}
      {screen !== 'game' && (
        <>
          <div
            className={`ol-cinema-frame ${
              screen === 'lobby' && (menuScreen === 'play_lobby' || matchState.active)
                ? 'ol-cinema-frame--play-lobby'
                : ''
            }`}
          />
          <div className="ol-film-grain" />
          <div className="ol-cctv-telemetry">
            <span className="ol-cctv-rec">
              <span className="ol-cctv-dot" />
              <span>深夜三号桌 · 实时 3D 牌局</span>
            </span>
            <span>
              {lang === 'zh'
                ? '按住画面拖动可环顾四人牌桌'
                : '[ DRAG SCENE TO INSPECT 4P TABLE // LIVE 3D DIORAMA ]'}
            </span>
            <span>{detectedRegion}</span>
          </div>
        </>
      )}

      {/* ==================== AUTH SCREEN (screen === 'auth') ==================== */}
      {screen === 'auth' && (
        <>
          <div className="ol-auth-top-controls">
            <button
              type="button"
              className={`ol-diegetic-icon-btn fullscreen-toggle-btn ${
                isFullscreen ? 'is-fullscreen' : ''
              }`}
              onClick={handleToggleFullscreen}
              title={
                isFullscreen
                  ? lang === 'zh'
                    ? '退出全屏'
                    : 'Exit Fullscreen'
                  : lang === 'zh'
                    ? '进入全屏横屏模式'
                    : 'Enter Fullscreen'
              }
              aria-label={
                isFullscreen
                  ? lang === 'zh'
                    ? '退出全屏'
                    : 'Exit Fullscreen'
                  : lang === 'zh'
                    ? '进入全屏横屏模式'
                    : 'Enter Fullscreen'
              }
            >
              <IconFullscreen size={14} color={ART_PALETTE.tungstenGold} active={isFullscreen} />
            </button>

            <button
              type="button"
              className="ol-diegetic-icon-btn"
              onClick={handleToggleMute}
              title={isMuted ? 'Unmute' : 'Mute'}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
            >
              {isMuted ? (
                <IconAudioMute size={14} color={ART_PALETTE.crimsonBright} />
              ) : (
                <IconAudioOn size={14} color={ART_PALETTE.tungstenGold} />
              )}
              <span>{isMuted ? 'MUTE' : 'SFX'}</span>
            </button>

            <div className="lang-toggle">
              <button
                type="button"
                className={lang === 'zh' ? 'active' : ''}
                onClick={() => handleChangeLang('zh')}
              >
                中文
              </button>
              <button
                type="button"
                className={lang === 'en' ? 'active' : ''}
                onClick={() => handleChangeLang('en')}
              >
                EN
              </button>
            </div>
          </div>

          <div className="ol-auth-stage">
            <div className="ol-auth-dock">
              <div className="ol-title-lockup">
                <div className="ol-p0-stamp-row">
                  <span className="ol-p0-stamp">四人实时吹牛局</span>
                  {clusterBadge && (
                    <span
                      className="ol-node-tag"
                      style={{
                        color: clusterBadge.color,
                        borderColor: clusterBadge.border,
                      }}
                    >
                      <IconServerNode size={11} color={clusterBadge.color} />
                      <span>{clusterBadge.label}</span>
                    </span>
                  )}
                </div>

                <div className="ol-brand-hero">
                  <GameCrestLogo size={50} />
                  <div>
                    <h1 className="ol-game-title-main">{L.appTitle}</h1>
                    <div className="ol-game-title-sub">
                      {lang === 'zh'
                        ? 'WHO STAYS TONIGHT · 深夜牌桌'
                        : 'WHO STAYS TONIGHT · MIDNIGHT BLUFF TABLE'}
                    </div>
                  </div>
                </div>

                <div className="ol-brass-rule">
                  <span className="ol-brass-diamond" />
                  <span className="ol-brass-rule-line" />
                </div>

                <p className="ol-noir-tagline">
                  {lang === 'zh'
                    ? '扣牌吹牛，真假难辨 · 被抓到就当场点开未读红点'
                    : '28F Midnight Sprint · Tactical Card Bluffing · 1/7 Work-App Roulette'}
                </p>
              </div>

              <div className="auth-panel ol-terminal-plate">
                <div className="ol-terminal-header">
                  <span>账号登录</span>
                  <span style={{ color: ART_PALETTE.tungstenGold }}>
                    {authMode === 'login' ? '欢迎回来' : '新玩家入座'}
                  </span>
                </div>

                <div className="tab-row">
                  <button
                    type="button"
                    className={authMode === 'login' ? 'active' : ''}
                    onClick={() => {
                      soundEngine.playClick();
                      setAuthErr('');
                      setAuthMode('login');
                    }}
                  >
                    {L.login}
                  </button>
                  <button
                    type="button"
                    className={authMode === 'register' ? 'active' : ''}
                    onClick={() => {
                      soundEngine.playClick();
                      setAuthErr('');
                      setAuthMode('register');
                    }}
                  >
                    {L.register}
                  </button>
                </div>

                <form onSubmit={handleAuthSubmit} className="auth-form">
                  <label>
                    <span>{L.username}</span>
                    <input
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder={L.usernameHint}
                      autoComplete="username"
                      required
                    />
                  </label>

                  <label>
                    <span>{L.password}</span>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={L.passwordHint}
                      autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                      required
                    />
                  </label>

                  <label>
                    <span>
                      {lang === 'zh'
                        ? `服务器分区（自动推荐 ${detectedRegion}）`
                        : `Server Region (Auto ${detectedRegion})`}
                    </span>
                    <select
                      value={authRegion}
                      onChange={(e) => setAuthRegion(e.target.value)}
                    >
                      {REGION_CHOICES.map((r) => (
                        <option
                          key={r.code || 'auto'}
                          value={r.code}
                          style={{ background: '#090807', color: '#f7efe0' }}
                        >
                          {r.code === ''
                            ? lang === 'zh'
                              ? `${r.zh} · ${detectedRegion}`
                              : `${r.en} (${detectedRegion})`
                            : r[lang]}
                        </option>
                      ))}
                    </select>
                  </label>

                  {authErr && <div className="err-banner">{authErr}</div>}

                  <button type="submit" className="ol-launch-blade" disabled={authBusy}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <IconCrosshairPlay size={17} color="#0b0804" />
                      <span>
                        {authBusy
                          ? lang === 'zh'
                            ? '正在进入...'
                            : 'CLOCKING IN...'
                          : authMode === 'login'
                            ? L.login
                            : L.register}
                      </span>
                    </span>
                    <span className="ol-launch-blade-sub">ENTER</span>
                  </button>
                </form>

                <button
                  type="button"
                  className="ol-manila-strip-btn"
                  onClick={() => {
                    soundEngine.unlock();
                    soundEngine.playClick();
                    setShowComic(true);
                  }}
                >
                  <IconComic size={15} color={ART_PALETTE.tungstenGold} />
                  <span>
                    {lang === 'zh' ? '序章四格漫画 & 规则速览' : 'Story Prologue & Rules'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ==================== MULTI-LEVEL MAIN MENU & PLAY LOBBY (screen === 'lobby') ==================== */}
      {screen === 'lobby' && user && tierProgress && (
        <div className="ol-lobby-shell" data-menu-level={matchState.active ? 'matchmaking' : menuScreen}>
          {/* Compact Top Row: Back Button (on Level 2) + Minimal Top-Right Utility Strip ONLY */}
          <header className="ol-menu-topbar">
            <div className="ol-menu-topbar-left">
              {!matchState.active && menuScreen === 'play_lobby' && (
                <button
                  type="button"
                  className="ol-back-menu-btn"
                  onClick={() => {
                    soundEngine.playClick();
                    setLobbyErr('');
                    setMenuScreen('title');
                  }}
                >
                  <span>{lang === 'zh' ? '← 返回主菜单' : '← MAIN MENU'}</span>
                  <kbd className="ol-back-kbd">ESC</kbd>
                </button>
              )}
            </div>

            <div className="ol-top-utility-strip">
              <button
                type="button"
                className="ol-identity-pill"
                onClick={() => {
                  soundEngine.playClick();
                  setShowCareer(true);
                }}
                title={lang === 'zh' ? '查看个人战绩' : 'Open Career Dossier'}
              >
                <span style={{ color: ART_PALETTE.manilaBright }}>{user.username}</span>
                <span className="ol-identity-divider" />
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    color: tierProgress.current.color,
                  }}
                >
                  <IconRankCrest size={13} color={tierProgress.current.color} />
                  <span>{tierProgress.current.name[lang]}</span>
                </span>
                <span className="ol-identity-divider" />
                <span className="ol-identity-coins" title={L.coins}>
                  <IconCoinChip size={13} />
                  <span>{user.coins}</span>
                </span>
              </button>

              {clusterBadge && (
                <span
                  className="ol-node-tag"
                  title={
                    clusterBadge.region
                      ? `Active Backend: ${clusterBadge.label} (${clusterBadge.region})`
                      : `Active Backend: ${clusterBadge.label}`
                  }
                  style={{
                    color: clusterBadge.color,
                    borderColor: clusterBadge.border,
                    height: 32,
                    display: 'inline-flex',
                    alignItems: 'center',
                  }}
                >
                  <IconServerNode size={11} color={clusterBadge.color} />
                  <span>{clusterBadge.label}</span>
                </span>
              )}

              <button
                type="button"
                className={`ol-util-pill-btn fullscreen-toggle-btn ${
                  isFullscreen ? 'is-fullscreen' : ''
                }`}
                onClick={handleToggleFullscreen}
                title={
                  isFullscreen
                    ? lang === 'zh'
                      ? '退出全屏'
                      : 'Exit Fullscreen'
                    : lang === 'zh'
                      ? '全屏横屏模式'
                      : 'Fullscreen'
                }
                aria-label={
                  isFullscreen
                    ? lang === 'zh'
                      ? '退出全屏'
                      : 'Exit Fullscreen'
                    : lang === 'zh'
                      ? '全屏横屏模式'
                      : 'Fullscreen'
                }
              >
                <IconFullscreen size={14} color={ART_PALETTE.tungstenGold} active={isFullscreen} />
              </button>

              <button
                type="button"
                className="ol-util-pill-btn"
                onClick={handleToggleMute}
                title={isMuted ? 'Unmute' : 'Mute'}
                aria-label={isMuted ? 'Unmute' : 'Mute'}
              >
                {isMuted ? (
                  <IconAudioMute size={13} color={ART_PALETTE.crimsonBright} />
                ) : (
                  <IconAudioOn size={13} color={ART_PALETTE.tungstenGold} />
                )}
              </button>

              <button
                type="button"
                className="ol-util-pill-btn"
                onClick={() => handleChangeLang(lang === 'zh' ? 'en' : 'zh')}
              >
                {lang === 'zh' ? '中/EN' : 'EN/中'}
              </button>

              <button
                type="button"
                className="ol-util-pill-btn"
                onClick={logout}
              >
                {L.logout}
              </button>
            </div>
          </header>

          {/* Floating Urgent Room Invite / Error Alerts */}
          {(topInvite || lobbyErr) && (
            <div className="ol-floating-alerts">
              {topInvite && (
                <div className="ol-dispatch-invite">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <IconDispatchMail size={20} color={ART_PALETTE.tungstenGold} />
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 800, color: ART_PALETTE.manilaBright }}>
                        <strong>{topInvite.fromUsername}</strong> {L.incomingInvite}
                        {roomInvites.length > 1 && (
                          <span style={{ marginLeft: 6, fontSize: 11, color: ART_PALETTE.tungstenBright }}>
                            (+{roomInvites.length - 1})
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 11, color: ART_PALETTE.manilaMuted, marginTop: 2 }}>
                        {L.modes[topInvite.gameMode]?.name ?? topInvite.gameMode} · {L.roomCode}:{' '}
                        <strong
                          style={{
                            fontFamily: 'var(--ol-font-crt)',
                            color: ART_PALETTE.tungstenBright,
                            letterSpacing: 1.4,
                          }}
                        >
                          {topInvite.roomCode}
                        </strong>
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      disabled={lobbyBusy}
                      onClick={() => void handleAcceptInviteBanner(topInvite)}
                      style={{
                        borderRadius: 0,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <IconCrosshairPlay size={13} color="#160c02" />
                      <span>{lang === 'zh' ? L.joinNow : 'Join Table'}</span>
                    </button>
                    <button
                      type="button"
                      className="ol-chamfer-secondary btn-sm"
                      onClick={() => void handleDismissInviteBanner(topInvite.id)}
                    >
                      {lang === 'zh' ? '忽略' : 'Dismiss'}
                    </button>
                  </div>
                </div>
              )}

              {lobbyErr && (
                <div
                  className="err-banner"
                  style={{
                    borderRadius: 0,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <span>{lobbyErr}</span>
                  <button
                    type="button"
                    onClick={() => setLobbyErr('')}
                    style={{ background: 'transparent', color: '#fecaca', padding: '0 6px' }}
                  >
                    ✕
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ==================== LEVEL 1: CINEMATIC MAIN TITLE SCREEN ==================== */}
          {!matchState.active && menuScreen === 'title' && (
            <main className="ol-level1-stage">
              <div className="ol-title-menu-rail">
                <div className="ol-title-brand-block">
                  <span className="ol-title-eyebrow">深夜三号桌 · 四人吹牛牌局</span>
                  <div className="ol-title-hero-row">
                    <GameCrestLogo size={52} />
                    <div>
                      <h1 className="ol-title-hero-h1">{L.appTitle}</h1>
                      <p className="ol-title-hero-sub">
                        {lang === 'zh'
                          ? '真假难辨 · 点中的人今晚加班'
                          : 'FOUR PLAYERS · ONE STAYS BEHIND'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Frameless AAA Vertical Menu Blades */}
                <nav className="ol-blade-stack" aria-label={lang === 'zh' ? '主菜单' : 'Main Menu'}>
                  {/* Primary Hero Blade 1: 开始入局 / PLAY */}
                  <button
                    type="button"
                    className="ol-menu-blade is-hero nav-play-btn"
                    onClick={() => {
                      soundEngine.unlock();
                      soundEngine.playClick();
                      setLobbyErr('');
                      setMenuScreen('play_lobby');
                    }}
                  >
                    <span className="ol-menu-blade-main">
                      <IconCrosshairPlay size={20} color="#0b0804" />
                      <span className="ol-menu-blade-title">
                        {lang === 'zh' ? '开始游戏' : 'PLAY'}
                      </span>
                    </span>
                    <span className="ol-menu-blade-meta">
                      {lang === 'zh' ? '选择玩法 →' : '4 MODES →'}
                    </span>
                  </button>

                  {/* Blade 2: 角色装扮 / WARDROBE */}
                  <button
                    type="button"
                    className="ol-menu-blade"
                    onClick={() => {
                      soundEngine.playClick();
                      setShowShop(true);
                    }}
                  >
                    <span className="ol-menu-blade-main">
                      <IconWardrobe size={16} color={ART_PALETTE.tungstenGold} />
                      <span className="ol-menu-blade-title">
                        {lang === 'zh' ? '角色与装扮' : 'WARDROBE'}
                      </span>
                    </span>
                    <span className="ol-menu-blade-meta">
                      {equippedChar?.name[lang] ?? L.shop}
                    </span>
                  </button>

                  {/* Blade 3: 段位榜 / RANKINGS */}
                  <button
                    type="button"
                    className="ol-menu-blade"
                    onClick={() => {
                      soundEngine.playClick();
                      setShowLeaderboard(true);
                    }}
                  >
                    <span className="ol-menu-blade-main">
                      <IconTrophy size={16} color={ART_PALETTE.tungstenGold} />
                      <span className="ol-menu-blade-title">
                        {lang === 'zh' ? '排行榜' : 'RANKINGS'}
                      </span>
                    </span>
                    <span className="ol-menu-blade-meta">{user.region}</span>
                  </button>

                  {/* Blade 4: 生涯档案 / CAREER */}
                  <button
                    type="button"
                    className="ol-menu-blade"
                    onClick={() => {
                      soundEngine.playClick();
                      setShowCareer(true);
                    }}
                  >
                    <span className="ol-menu-blade-main">
                      <IconDossier size={16} color={ART_PALETTE.tungstenGold} />
                      <span className="ol-menu-blade-title">
                        {lang === 'zh' ? '个人战绩' : 'CAREER'}
                      </span>
                    </span>
                    <span className="ol-menu-blade-meta">{user.rankPoints} RP</span>
                  </button>

                  {/* Blade 5: 好友开黑 / FRIENDS */}
                  <button
                    type="button"
                    className="ol-menu-blade"
                    onClick={() => {
                      soundEngine.playClick();
                      setShowFriends(true);
                    }}
                  >
                    <span className="ol-menu-blade-main">
                      <IconSquad size={16} color={ART_PALETTE.tungstenGold} />
                      <span className="ol-menu-blade-title">
                        {lang === 'zh' ? '好友同桌' : 'FRIENDS'}
                      </span>
                    </span>
                    <span className="ol-menu-blade-meta">
                      {socialBadgeCount > 0 ? (
                        <span className="ol-nav-badge">{socialBadgeCount}</span>
                      ) : (
                        <span>邀请好友</span>
                      )}
                    </span>
                  </button>

                  {/* Blade 6: 序章漫画 / STORY & GUIDE */}
                  <button
                    type="button"
                    className="ol-menu-blade"
                    onClick={() => {
                      soundEngine.playClick();
                      setShowComic(true);
                    }}
                  >
                    <span className="ol-menu-blade-main">
                      <IconComic size={16} color={ART_PALETTE.manilaInk} />
                      <span className="ol-menu-blade-title">
                        {lang === 'zh' ? '规则与序章' : 'STORY & GUIDE'}
                      </span>
                    </span>
                    <span className="ol-menu-blade-meta">
                      {lang === 'zh' ? '四格漫画' : 'PROLOGUE'}
                    </span>
                  </button>
                </nav>
              </div>
            </main>
          )}

          {/* ==================== LEVEL 2: DEDICATED PLAY & MODE SELECTION LOBBY ==================== */}
          {!matchState.active && menuScreen === 'play_lobby' && (
            <main className="ol-level2-stage">
              <div className="ol-play-lobby-grid">
                {/* Step 1: 4 Visual Mode Cards */}
                <section className="ol-play-zone-pane">
                  <div className="ol-zone-header">
                    <span className="ol-zone-step-title">
                      <IconCrosshairPlay size={15} color={ART_PALETTE.tungstenGold} />
                      <span>{lang === 'zh' ? '选择玩法' : '01 · SELECT TABLE MODE'}</span>
                    </span>
                    <span className="ol-zone-step-tag">四人局</span>
                  </div>

                  <div className="ol-mode-grid">
                    {ART_MODE_CARTRIDGES.map((mc) => {
                      const active = selectedMode === mc.id;
                      const modeName = lang === 'zh' ? mc.titleZh : mc.titleEn;
                      return (
                        <button
                          key={mc.id}
                          type="button"
                          className={`ol-mode-cartridge ${active ? 'is-active' : ''}`}
                          onClick={() => {
                            soundEngine.playClick();
                            setSelectedMode(mc.id);
                          }}
                          style={
                            {
                              '--mc-accent': mc.accent,
                              background: active ? mc.tintBg : undefined,
                              borderColor: active ? mc.borderActive : undefined,
                            } as React.CSSProperties
                          }
                        >
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 6,
                            }}
                          >
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 7,
                                minWidth: 0,
                              }}
                            >
                              <ModeCartridgeIcon mode={mc.id} size={20} color={mc.accent} />
                              <span
                                style={{
                                  fontSize: 14.5,
                                  fontWeight: 900,
                                  color: active ? '#ffffff' : ART_PALETTE.manilaBright,
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                {modeName}
                              </span>
                            </span>
                            <span
                              style={{
                                fontFamily: 'var(--ol-font-crt)',
                                fontSize: 9.5,
                                fontWeight: 800,
                                color: mc.accent,
                                flexShrink: 0,
                              }}
                            >
                              {mc.serial}
                            </span>
                          </div>

                          <div
                            style={{
                              fontFamily: 'var(--ol-font-crt)',
                              fontSize: 10,
                              fontWeight: 800,
                              color: mc.accent,
                              letterSpacing: 0.4,
                            }}
                          >
                            {lang === 'zh' ? mc.tagZh : mc.tagEn}
                          </div>

                          <div className="ol-cartridge-tagline">
                            {lang === 'zh' ? mc.oneLineZh : mc.oneLineEn}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Step 2: Clean 3-Tab Entry Selector (Ranked | Solo | Private) */}
                <section className="ol-play-zone-pane">
                  <div className="ol-zone-header">
                    <span className="ol-zone-step-title">
                      <IconKeycard size={15} color={ART_PALETTE.tungstenGold} />
                      <span>{lang === 'zh' ? '选择开局方式' : '02 · TABLE ENTRY'}</span>
                    </span>
                    <span className="ol-zone-step-tag" style={{ color: selectedCartridge.accent }}>
                      {selectedModeDisplayName}
                    </span>
                  </div>

                  <div className="ol-entry-tabs" role="tablist">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={playEntryTab === 'ranked'}
                      className={`ol-entry-tab-btn ${playEntryTab === 'ranked' ? 'is-active' : ''}`}
                      onClick={() => {
                        soundEngine.playClick();
                        setPlayEntryTab('ranked');
                      }}
                    >
                      {lang === 'zh' ? '四人匹配' : 'Ranked 4P'}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={playEntryTab === 'solo'}
                      className={`ol-entry-tab-btn ${playEntryTab === 'solo' ? 'is-active' : ''}`}
                      onClick={() => {
                        soundEngine.playClick();
                        setPlayEntryTab('solo');
                      }}
                    >
                      {lang === 'zh' ? '单人练手' : 'Solo vs AI'}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={playEntryTab === 'private'}
                      className={`ol-entry-tab-btn ${playEntryTab === 'private' ? 'is-active' : ''}`}
                      onClick={() => {
                        soundEngine.playClick();
                        setPlayEntryTab('private');
                      }}
                    >
                      {lang === 'zh' ? '好友房' : 'Private Room'}
                    </button>
                  </div>

                  {/* TAB 1: 4P RANKED MATCH */}
                  {playEntryTab === 'ranked' && (
                    <div className="ol-entry-body">
                      <div className="ol-ranked-summary-box">
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                          }}
                        >
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              fontWeight: 900,
                              fontSize: 14,
                              color: tierProgress.current.color,
                            }}
                          >
                            <IconRankCrest size={15} color={tierProgress.current.color} />
                            <span>{tierProgress.current.name[lang]}</span>
                          </span>
                          <span
                            style={{
                              fontFamily: 'var(--ol-font-crt)',
                              fontSize: 12,
                              fontWeight: 800,
                              color: ART_PALETTE.tungstenBright,
                            }}
                          >
                            {user.rankPoints} RP
                          </span>
                        </div>

                        <div
                          style={{
                            width: '100%',
                            height: 5,
                            background: 'rgba(200, 150, 62, 0.16)',
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            style={{
                              width: `${tierProgress.pct}%`,
                              height: '100%',
                              background: `linear-gradient(90deg, ${ART_PALETTE.agedBrass}, ${ART_PALETTE.tungstenBright})`,
                            }}
                          />
                        </div>

                        <div style={{ fontSize: 11.5, color: ART_PALETTE.manilaMuted }}>
                          {lang === 'zh'
                            ? `当前分区 ${user.region} · 活到最后，领加班费、涨积分`
                            : `Region ${user.region} · Win to climb corporate tiers & earn Overtime Pay`}
                        </div>
                      </div>

                      <button
                        type="button"
                        className="ol-launch-blade"
                        disabled={lobbyBusy}
                        onClick={startOnlineMatchmaking}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                          <IconCrosshairPlay size={19} color="#0b0804" />
                          <span>
                            {lang === 'zh'
                              ? `开始四人匹配 · ${selectedModeDisplayName}`
                              : `${L.quickMatch} · ${selectedModeDisplayName}`}
                          </span>
                        </span>
                        <span className="ol-launch-blade-sub">RANKED</span>
                      </button>
                    </div>
                  )}

                  {/* TAB 2: SOLO VS 3 AI */}
                  {playEntryTab === 'solo' && (
                    <div className="ol-entry-body">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            fontSize: 12,
                            fontWeight: 800,
                            color: ART_PALETTE.manilaInk,
                          }}
                        >
                          <IconAiChip size={14} color={ART_PALETTE.tungstenGold} />
                          <span>
                            {lang === 'zh' ? '选择 3 名 AI 对手的水平' : 'Select 3 AI Coworker Skill'}
                          </span>
                        </div>

                        <div className="ol-diff-grid">
                          {([0, 1, 2, 3] as AiDifficulty[]).map((d) => {
                            const active = aiDifficulty === d;
                            return (
                              <button
                                key={d}
                                type="button"
                                className={`diff-btn ${active ? 'active' : ''}`}
                                onClick={() => {
                                  soundEngine.playClick();
                                  setAiDifficulty(d);
                                }}
                              >
                                {formatAiLevelLabel(d)}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <button
                        type="button"
                        className="ol-launch-blade"
                        disabled={lobbyBusy}
                        onClick={() => void handleStartSolo()}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                          <IconCrosshairPlay size={19} color="#0b0804" />
                          <span>
                            {lang === 'zh'
                              ? '立即开局（单人 vs 3 名 AI）'
                              : `${L.playSolo} (vs 3 AI)`}
                          </span>
                        </span>
                        <span className="ol-launch-blade-sub">SOLO</span>
                      </button>
                    </div>
                  )}

                  {/* TAB 3: 4P PRIVATE ROOM */}
                  {playEntryTab === 'private' && (
                    <div className="ol-entry-body">
                      <button
                        type="button"
                        className="ol-launch-blade"
                        disabled={lobbyBusy}
                        onClick={() => void handleCreatePrivate()}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                          <IconKeycard size={18} color="#0b0804" />
                          <span>
                            {lang === 'zh'
                              ? `创建 4 人好友房 · ${selectedModeDisplayName}`
                              : `Create 4P ${L.createRoom}`}
                          </span>
                        </span>
                        <span className="ol-launch-blade-sub">HOST</span>
                      </button>

                      <div className="ol-private-divider">
                        <span>{lang === 'zh' ? '或输入 6 位房间号入座' : 'OR JOIN BY 6-CHAR CODE'}</span>
                      </div>

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleJoinByCode();
                        }}
                        style={{
                          display: 'flex',
                          gap: 8,
                          width: '100%',
                        }}
                      >
                        <input
                          className="ol-code-slot-input"
                          value={joinCode}
                          onChange={(e) =>
                            setJoinCode(
                              e.target.value
                                .toUpperCase()
                                .replace(/[^A-Z0-9]/g, '')
                                .slice(0, 6),
                            )
                          }
                          placeholder={L.roomCodePlaceholder}
                          maxLength={6}
                          style={{ flex: 1, minWidth: 0 }}
                        />
                        <button
                          type="submit"
                          className="ol-chamfer-secondary"
                          disabled={lobbyBusy || joinCode.trim().length < 6}
                          style={{ padding: '9px 18px', fontSize: 13 }}
                        >
                          {L.joinRoom}
                        </button>
                      </form>
                    </div>
                  )}
                </section>
              </div>
            </main>
          )}

          {/* ==================== LEVEL 3: DEDICATED MATCHMAKING WAITING STAGE ==================== */}
          {matchState.active && (
            <main className="ol-level3-stage">
              <div className="ol-queue-radar">
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 9,
                    fontSize: 17,
                    fontWeight: 900,
                    color: ART_PALETTE.tungstenBright,
                  }}
                >
                  <IconCrosshairPlay size={18} color={ART_PALETTE.tungstenGold} />
                  <span>{L.matching}</span>
                  <span
                    style={{
                      fontFamily: 'var(--ol-font-crt)',
                      color: '#ffffff',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    [{elapsedQueueSec}s]
                  </span>
                </div>

                <div
                  style={{
                    fontFamily: 'var(--ol-font-crt)',
                    fontSize: 11.5,
                    color: ART_PALETTE.manilaMuted,
                  }}
                >
                  {selectedModeDisplayName} //{' '}
                  {lang === 'zh' ? `NODE ${matchState.region}` : `ORIGIN ${matchState.region}`}
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    flexWrap: 'wrap',
                    justifyContent: 'center',
                  }}
                >
                  {(
                    [
                      { id: 'local', zh: '同分区 (LOCAL)', en: 'LOCAL' },
                      { id: 'nearby', zh: '邻近分区 (NEARBY)', en: 'NEARBY' },
                      { id: 'any', zh: '全球跨服 (GLOBAL)', en: 'GLOBAL' },
                    ] as const
                  ).map((st, idx) => {
                    const isCur = effectiveStage === st.id;
                    const isReached =
                      st.id === 'local' ||
                      (st.id === 'nearby' &&
                        (effectiveStage === 'nearby' || effectiveStage === 'any')) ||
                      (st.id === 'any' && effectiveStage === 'any');
                    return (
                      <React.Fragment key={st.id}>
                        {idx > 0 && (
                          <span style={{ color: ART_PALETTE.manilaDim, fontSize: 11 }}>
                            //
                          </span>
                        )}
                        <span
                          style={{
                            padding: '3px 9px',
                            fontFamily: 'var(--ol-font-crt)',
                            fontSize: 10.5,
                            fontWeight: 800,
                            background: isCur
                              ? 'rgba(240, 168, 48, 0.24)'
                              : isReached
                                ? 'rgba(200, 150, 62, 0.1)'
                                : 'rgba(255, 255, 255, 0.03)',
                            border: isCur
                              ? `1px solid ${ART_PALETTE.tungstenGold}`
                              : '1px solid rgba(200, 150, 62, 0.2)',
                            color: isCur
                              ? ART_PALETTE.tungstenBright
                              : isReached
                                ? ART_PALETTE.manilaInk
                                : ART_PALETTE.manilaDim,
                          }}
                        >
                          {st[lang]}
                        </span>
                      </React.Fragment>
                    );
                  })}
                </div>

                {showAiQueueOffer && (
                  <div
                    style={{
                      width: '100%',
                      marginTop: 4,
                      padding: '10px 12px',
                      background: 'rgba(201, 42, 42, 0.14)',
                      border: '1px solid rgba(240, 168, 48, 0.45)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div style={{ fontSize: 11.5, color: ART_PALETTE.tungstenBright, fontWeight: 700 }}>
                      {lang === 'zh'
                        ? '这个点人不多？选个 AI 水平，直接补位开局：'
                        : 'Late night floor quiet? Fill remaining seats with AI now:'}
                    </div>
                    <div className="ol-diff-grid">
                      {([0, 1, 2, 3] as AiDifficulty[]).map((d) => (
                        <button
                          key={d}
                          type="button"
                          className={`diff-btn ${aiDifficulty === d ? 'active' : ''}`}
                          onClick={() => {
                            soundEngine.playClick();
                            setAiDifficulty(d);
                          }}
                        >
                          {formatAiLevelLabel(d)}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="ol-launch-blade"
                      onClick={pickAiInMatchmaking}
                      style={{ justifyContent: 'center', fontSize: 14, padding: '10px 14px' }}
                    >
                      <IconAiChip size={15} color="#0b0804" />
                      <span>{L.fillWithAi}</span>
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  className="ol-chamfer-secondary btn-sm"
                  onClick={cancelMatchmaking}
                  style={{ padding: '7px 16px' }}
                >
                  ✕ {L.cancel}
                </button>
              </div>
            </main>
          )}
        </div>
      )}

      {/* ==================== P0 EMERGENCY SUMMONS READY-CHECK OVERLAY ==================== */}
      {matchState.active && matchState.proposal && (
        <div className="modal-backdrop" style={{ zIndex: 45 }}>
          <div className="ol-p0-summons-plate">
            <div className="ol-hazard-bar" />
            <div
              style={{
                fontFamily: 'var(--ol-font-crt)',
                fontSize: 10.5,
                fontWeight: 800,
                letterSpacing: 1.8,
                color: '#ff9e9e',
                marginBottom: 8,
              }}
            >
              牌桌人齐了 · 确认入座
            </div>

            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 6 }}>
              <IconAlertSiren size={34} />
            </div>

            <h2
              style={{
                margin: '0 0 6px',
                fontFamily: 'var(--ol-font-cond)',
                fontSize: 24,
                letterSpacing: 1,
                textTransform: 'uppercase',
                color: ART_PALETTE.manilaBright,
              }}
            >
              {L.matchFound}
            </h2>

            <div
              style={{
                fontFamily: 'var(--ol-font-crt)',
                fontSize: 12,
                color: ART_PALETTE.tungstenBright,
                fontWeight: 800,
                marginBottom: 14,
              }}
            >
              {selectedModeDisplayName} //{' '}
              {Math.max(0, Math.ceil((matchState.proposal.deadlineAt - queueNowMs) / 1000))}s
            </div>

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 6,
                justifyContent: 'center',
                marginBottom: 14,
              }}
            >
              {matchState.proposal.players.map((pName, idx) => (
                <span
                  key={`${pName}-${idx}`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '5px 10px',
                    background: 'rgba(200, 150, 62, 0.14)',
                    border: '1px solid rgba(240, 168, 48, 0.45)',
                    color: ART_PALETTE.manilaBright,
                    fontSize: 12,
                    fontWeight: 800,
                  }}
                >
                  <IconSuspectUser size={12} color={ART_PALETTE.tungstenGold} />
                  <span>{pName}</span>
                </span>
              ))}
            </div>

            <div
              style={{
                fontFamily: 'var(--ol-font-crt)',
                fontSize: 13,
                fontWeight: 800,
                color: ART_PALETTE.tungstenBright,
                marginBottom: 16,
              }}
            >
              {L.ready}: {matchState.proposal.accepted} / {matchState.proposal.total}
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
              <button
                type="button"
                className="ol-launch-blade"
                disabled={matchState.proposal.hasAccepted}
                onClick={acceptMatchProposal}
                style={{ flex: 1, justifyContent: 'center', padding: '11px 14px', fontSize: 15 }}
              >
                <IconCrosshairPlay size={16} color="#0b0804" />
                <span>
                  {matchState.proposal.hasAccepted ? `✓ ${L.ready}` : L.accept}
                </span>
              </button>
              <button
                type="button"
                className="btn-danger btn-lg"
                onClick={declineMatchProposal}
                style={{
                  borderRadius: 0,
                  clipPath:
                    'polygon(8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 8px)',
                }}
              >
                {L.decline}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== LEVEL 3B: IN-GAME TABLE & PRIVATE ROOM WAITING VIEW ==================== */}
      {screen === 'game' && gameState && (
        <>
          <GameTableHUD
            lang={lang}
            state={gameState}
            mySeat={mySeat}
            myHand={myHand}
            myDice={myDice}
            myRankPoints={user?.rankPoints ?? 1000}
            myPay={(user && settled?.[user.id]?.coinsDelta) ?? null}
            aiDifficulty={aiDifficulty}
            chatMessages={chatMessages}
            floatingReactions={floatingReactions}
            seatPositions={seatPositions}
            isMuted={isMuted}
            isFullscreen={isFullscreen}
            onToggleFullscreen={handleToggleFullscreen}
            pingMs={pingMs}
            serverOffsetMs={serverOffsetMs}
            connectionState={connectionState}
            reconnectAttempt={reconnectAttempt}
            maxReconnectAttempts={RECONNECT_DELAYS_MS.length}
            pendingActionLabel={pendingActionLabel}
            inGameError={inGameError}
            onDismissError={() => setInGameError(null)}
            onManualReconnect={handleManualReconnect}
            onCardSelectSound={() => {
              soundEngine.unlock();
              soundEngine.playCardSelect();
            }}
            seatPoses={seatPoses}
            localLookAtSeat={localLookAtSeat}
            lookControlMode={lookControlMode}
            onTriggerGesture={handleTriggerGesture}
            onToggleLookMode={handleToggleLookMode}
            onPlayCards={(cardIndices) => {
              dispatchGameplayAction(
                { t: 'play_cards', cardIndices },
                '正在出牌...',
                'Syncing play...',
                'card',
              );
            }}
            onCallLiar={() => {
              dispatchGameplayAction(
                { t: 'call_liar' },
                '正在开牌...',
                'Syncing challenge...',
                'click',
              );
            }}
            onPickTarget={(targetSeat) => {
              dispatchGameplayAction(
                { t: 'pick_target', targetSeat },
                '正在点名...',
                'Syncing target...',
                'click',
              );
            }}
            onDiceBid={(quantity, face) => {
              dispatchGameplayAction(
                { t: 'dice_bid', quantity, face },
                '正在叫点...',
                'Syncing bid...',
                'click',
              );
            }}
            onDiceCall={(callType) => {
              dispatchGameplayAction(
                { t: 'dice_call', callType },
                callType === 'spot_on' ? '正在猜刚好...' : '正在开盅...',
                callType === 'spot_on' ? 'Syncing Spot On...' : 'Syncing call...',
                'click',
              );
            }}
            onPhoneTap={(app: WorkAppId) => {
              dispatchGameplayAction(
                { t: 'check_phone', app },
                '正在拉取消息...',
                'Checking Server...',
                'heartbeat',
              );
            }}
            onSendChat={handleSendChatOptimistic}
            onSendEmoji={handleSendEmojiOptimistic}
            onStartNow={(diff) => {
              dispatchGameplayAction(
                { t: 'start_now', aiDifficulty: diff },
                '正在开局...',
                'Starting table...',
                'click',
              );
            }}
            onRematch={() => {
              dispatchGameplayAction(
                { t: 'rematch' },
                '正在重开...',
                'Syncing rematch...',
                'click',
              );
            }}
            onLeave={leaveRoom}
            onToggleMute={handleToggleMute}
            onOpenFriends={
              gameState.isPrivate
                ? () => {
                    soundEngine.unlock();
                    soundEngine.playClick();
                    setShowFriends(true);
                  }
                : undefined
            }
          />

          {!HUD_MOUNTS_PHONE_MODAL &&
            (gameState.phase === 'phone_check' || gameState.phase === 'phone_result') && (
              <PhoneCheckModal
                lang={lang}
                state={gameState}
                mySeat={mySeat}
                pendingSync={Boolean(pendingAction) && gameState.phase === 'phone_check'}
                onTapApp={(app: WorkAppId) => {
                  dispatchGameplayAction(
                    { t: 'check_phone', app },
                    '正在拉取消息...',
                    'Checking Server...',
                    'heartbeat',
                  );
                }}
              />
            )}
        </>
      )}

      

      {/* ==================== GLOBAL MODALS ==================== */}
      {showShop && user && token && (
        <ShopModal
          lang={lang}
          user={user}
          onBuy={async (itemId) => {
            soundEngine.unlock();
            const res = await api.buyItem(token, itemId);
            soundEngine.playShopBuy();
            setUser(res.user);
          }}
          onEquip={async (charId, outfitId) => {
            soundEngine.unlock();
            const res = await api.equip(token, charId, outfitId);
            soundEngine.playClick();
            setUser(res.user);
          }}
          onClose={() => {
            soundEngine.playClick();
            setShowShop(false);
          }}
        />
      )}

      <LeaderboardModal
        open={showLeaderboard}
        lang={lang}
        userRegion={user?.region ?? detectedRegion}
        onClose={() => {
          soundEngine.playClick();
          setShowLeaderboard(false);
        }}
      />

      {user && (
        <CareerModal
          open={showCareer}
          lang={lang}
          user={user}
          onClose={() => {
            soundEngine.playClick();
            setShowCareer(false);
          }}
        />
      )}

      <FriendsModal
        open={showFriends}
        lang={lang}
        currentRoom={currentPrivateRoomInfo}
        defaultGameMode={selectedMode}
        onClose={() => {
          soundEngine.playClick();
          setShowFriends(false);
          if (screen === 'lobby') {
            void refreshFriendsAndInvites();
          }
        }}
        onJoinRoom={(roomId, roomCode) => {
          void handleJoinByCode(roomCode, roomId);
        }}
        onCreateAndInvite={handleCreateAndInviteFriend}
      />

      <ComicIntroModal
        open={showComic}
        lang={lang}
        onClose={() => {
          soundEngine.playClick();
          setShowComic(false);
        }}
      />
    </div>
  );
};
