import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AiDifficulty, CardType, GameMode, Lang } from '@shared/constants.ts';
import type {
  ChatMessage,
  MatchSettlementEntry,
  PrivateItems,
  PublicGameState,
  RoomClientMsg,
  RoomInviteItem,
  RoomServerMsg,
  SeatActFrame,
  UserProfile,
} from '@shared/protocol.ts';
import { api, type MatchServerMsgWithRouting } from './api.ts';
import { soundEngine } from './audio/SoundEngine.ts';
import { foley } from './audio/foley.ts';
import { tableTalk } from './talk/tableTalk.ts';
import type {
  FloatingReaction,
  HudChatMessage,
  HudConnectionState,
  PoseGesture,
  SeatPoseFrame,
} from './components/GameTableHUD.tsx';
import { GameStage } from './stage/game/index.ts';
import { dropSeat, keepSeat, takeSeat } from './stage/game/seat.ts';
import { firstMatch } from './stage/game/firstMatch.ts';
import { night } from './stage/night.ts';
import { Part } from './menu/Part.tsx';
import { menuTable } from './menu/table.ts';

/** What lies over a match. */
const MatchHud = React.lazy(() => import('./stage/game/ui/MatchHud.tsx'));
/** The menus over the stage: sign-in, main menu, choosing a mode, the wait, characters and outfits. */
const Menu = React.lazy(() => import('./menu/Menu.tsx'));
const MenuContacts = React.lazy(() => import('./menu/Contacts.tsx'));
const TurnPhone = React.lazy(() => import('./menu/TurnPhone.tsx'));
const Entering = React.lazy(() => import('./menu/Entering.tsx'));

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

// 500ms+ High-Latency UX & Pose Frame-Sync timing constants
const PING_INTERVAL_MS = 4_000;
const ACTION_LOCK_SAFETY_MS = 2_500;
const OPTIMISTIC_ECHO_TTL_MS = 6_000;
const RECONNECT_DELAYS_MS = [350, 800, 1_500, 2_500, 4_000, 6_000] as const;
const STARE_HEARTBEAT_COOLDOWN_MS = 3_000;
const STARE_CYCLE_RESET_MS = 4_500;

export const App: React.FC = () => {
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
  // (whoever has not played a match yet gets a word of help at the table)
  useEffect(() => firstMatch.player(user?.id, user?.gamesPlayed ?? 0), [user]);
  const [screen, setScreen] = useState<Screen>('auth');
  const [isMuted, setIsMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem(MUTED_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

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
  const [paid, setPaid] = useState<{ coins: number; points: number } | null>(null);
  const [inGameError, setInGameError] = useState<string | null>(null);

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
  const [myItems, setMyItems] = useState<PrivateItems | null>(null);
  const [chatMessages, setChatMessages] = useState<HudChatMessage[]>([]);
  const [floatingReactions, setFloatingReactions] = useState<FloatingReaction[]>([]);

  // Real-Time Pose Frame-Sync, Gaze-Lock & Head-Gesture state
  const lastStareHeartbeatAtRef = useRef<number>(0);

  const localLookAtSeatRef = useRef<number | null>(null);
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
  const sceneRef = useRef<GameStage | null>(null);

  // Who sits at the table behind the menus
  const ambientDioramaState = useMemo(() => menuTable(user?.equippedCharId), [user?.equippedCharId]);
  const ambientDioramaRef = useRef<PublicGameState>(ambientDioramaState);
  ambientDioramaRef.current = ambientDioramaState;

  // Keep refs synchronized for zero-stale-closure callbacks
  useEffect(() => {
    mySeatRef.current = mySeat;
  }, [mySeat]);

  const resetPoseState = useCallback(() => {
    lastStareHeartbeatAtRef.current = 0;
    stareCycleSeatRef.current = null;
    stareCycleTsRef.current = 0;
    localLookAtSeatRef.current = null;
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
    foley.play('button');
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

  // Full screen at a tap on a button: phones and tablets only, where it also turns the picture sideways. A computer never goes
  // full screen by itself (the user's call): the settings row or F11 does it. (Skipped in headless WebDriver too.)
  useEffect(() => {
    const touchOnly = window.matchMedia?.('(hover: none) and (pointer: coarse)');
    const onInteractiveClick = (ev: MouseEvent) => {
      if (!touchOnly?.matches) return;
      const target = ev.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('.fullscreen-toggle-btn')) return;
      if (
        target.closest(
          'button, [role="button"], input[type="submit"]',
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
      if (showFriends || showComic) return;
      e.preventDefault();
      foley.play('button');
      setMenuScreen('title');
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [
    matchState.active,
    menuScreen,
    screen,
    showComic,
    showFriends,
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

  // The room is heard at the table and, from a little further off, in the menus
  useEffect(() => {
    if (!isMuted) foley.room(screen === 'game' ? 'table' : 'menus');
  }, [screen, isMuted]);

  const handleToggleMute = useCallback(() => {
    soundEngine.unlock();
    setIsMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      if (!next) {
        foley.play('button');
      }
      return next;
    });
  }, []);

  const handleChangeLang = useCallback(
    (nextLang: Lang) => {
      soundEngine.unlock();
      foley.play('button');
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

  // Detect the nearest region on mount
  useEffect(() => {
    void api
      .getRegion()
      .then((res) => {
        if (res.region) setDetectedRegion(res.region);
      })
      .catch(() => {});

  }, []);

  // Load authenticated user profile when token is present
  const refreshProfile = useCallback(
    async (tok?: string | null): Promise<UserProfile | null> => {
      const activeTok = tok ?? token;
      if (!activeTok) return null;
      try {
        const res = await api.profile(activeTok);
        setUser(res.user);
        return res.user;
      } catch {
        /* ignore transient network error */
        return null;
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
      .catch((reason: unknown) => {
        if (cancelled) return;
        // (only the server can say that a sign-in is over: a page loaded twice or a dropped line leaves it for the next try)
        if (reason instanceof Error && /^(unauthorized|HTTP 401)$/.test(reason.message)) {
          try {
            localStorage.removeItem('ol_token');
          } catch {
            /* ignore */
          }
        }
        setToken(null);
        setUser(null);
        setScreen('auth');
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  // Mount the stage (without WebGL the page goes on without a picture)
  useEffect(() => {
    if (!canvasWrapRef.current) return;
    let sc: GameStage | null = null;
    try {
      sc = new GameStage(canvasWrapRef.current);
      sceneRef.current = sc;
      sc.syncState(ambientDioramaRef.current, 0);
    } catch {
      sceneRef.current = null;
    }
    return () => {
      sc?.dispose();
      sceneRef.current = null;
    };
  }, []);

  // The card faces are printed in the player's language
  useEffect(() => {
    sceneRef.current?.setLang(lang);
  }, [lang]);

  // The stage shows the match, or the people behind the menus
  useEffect(() => {
    if (screen === 'game') {
      sceneRef.current?.syncState(gameState, mySeat);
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
      const cue = script[step % script.length];
      step += 1;
      sceneRef.current?.applyRemotePose({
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
      foley.play('button');

      const resolvedTarget =
        gesture === 'stare'
          ? resolveDeathStareTarget(explicitTarget)
          : explicitTarget !== undefined
            ? explicitTarget
            : localLookAtSeatRef.current;

      if (gesture === 'stare' && resolvedTarget !== null) {
        localLookAtSeatRef.current = resolvedTarget;
      }

      const ws = roomWsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        const pose: OutboundPoseMsg = {
          t: 'pose',
          yaw: 0,
          pitch: 0,
          lean: gesture === 'stare' ? 0.16 : 0,
          gesture,
          lookAtSeat: resolvedTarget ?? null,
        };
        ws.send(JSON.stringify(pose));
      }
    },
    [resolveDeathStareTarget],
  );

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

  // (the menus' contacts over a waiting table: put away when it begins, or is left)
  const roomWaits = screen === 'game' && gameState?.phase === 'lobby';
  useEffect(() => {
    if (!roomWaits) setShowFriends(false);
  }, [roomWaits]);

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
    tableTalk.leave();
    for (const tid of reactionTimersRef.current) window.clearTimeout(tid);
    reactionTimersRef.current = [];
    for (const tid of transitionTimersRef.current) window.clearTimeout(tid);
    transitionTimersRef.current = [];
  }, []);

  // Keep what is said or shown up over its seat for 3.5 s
  const spawnFloatingReaction = useCallback((seatIndex: number, text: string, isEmoji: boolean) => {
    const id = `fr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setFloatingReactions((prev) => [...prev.slice(-15), { id, seatIndex, text, isEmoji }]);
    const timerId = window.setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((item) => item.id !== id));
    }, 3_500);
    reactionTimersRef.current.push(timerId);
  }, []);

  // What an AI player says: over the head and into the list of what was said
  useEffect(() => {
    tableTalk.show = (cm, fresh) => {
      setChatMessages((prev) => (prev.some((x) => x.id === cm.id) ? prev : [...prev.slice(-59), cm]));
      if (fresh && cm.text) spawnFloatingReaction(cm.seat, cm.text, false);
    };
  }, [spawnFloatingReaction]);

  // What changed in the match, felt (it is heard when the picture shows it: stage/game/hearing.ts)
  const fireStateTransitionEffects = useCallback(
    (prev: PublicGameState | null, next: PublicGameState, seat: number) => {
      const scene = sceneRef.current;
      const isDice = next.gameMode === 'dice';

      if (!prev) {
        if (next.phase === 'playing' && isDice) {
          scene?.triggerImpact('dice');
        }
        return;
      }

      // 1. New round started
      // (item mode: the cards come some time after the round has begun)
      if (next.phase === 'playing' && (next.round !== prev.round || prev.phase === 'item_break' || prev.phase === 'item_discard')) {
        if (isDice) scene?.triggerImpact('dice');
      }

      // 2. Card thrown onto conference table
      if (!isDice && next.lastPlay) {
        const prevKey = prev.lastPlay
          ? `${prev.round}:${prev.pileCount}:${prev.lastPlay.seat}:${prev.lastPlay.count}`
          : '';
        const nextKey = `${next.round}:${next.pileCount}:${next.lastPlay.seat}:${next.lastPlay.count}`;
        if (nextKey !== prevKey) {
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
          scene?.triggerImpact('dice');
        }
      }

      // 4. Liar called (Card Reveal)
      if (prev.phase !== 'reveal' && next.phase === 'reveal') {
        scene?.triggerImpact('liar');
      }

      // 5. Dice call or spot on: the cups go up (what follows, the stage plays itself, when it shows it)
      if (prev.phase !== 'dice_reveal' && next.phase === 'dice_reveal') {
        scene?.triggerImpact('liar');
      }
    },
    [],
  );

  // Auth submit handler
  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    soundEngine.unlock();
    foley.play('button');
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
    foley.play('button');
    intentionalLeaveRef.current = true;
    connGenRef.current += 1;
    activeRoomConnRef.current = null;
    queuedActionRef.current = null;
    optimisticEchoesRef.current = [];
    stopRoomHeartbeatAndReconnectTimers();
    clearPendingAction();
    resetPoseState();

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
    ) => {
      if (pendingActionRef.current !== null) return;

      soundEngine.unlock();
      foley.play('button');

      const actionId = `act_${Date.now()}_${++actionSeqRef.current}`;
      const pendingObj: PendingActionState = { id: actionId };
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

  // The stage shows the player's own cards and takes their moves: it needs the hand and the way to send (and the way out, for whoever is out)
  const leaveRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    sceneRef.current?.setPlayer({
      inGame: screen === 'game',
      hand: myHand,
      dice: myDice,
      items: myItems,
      send: (msg) => dispatchGameplayAction(msg),
      look: (msg) => sendRoom(msg),
      offsetMs: serverOffsetMs,
      leave: () => leaveRef.current(),
    });
  }, [screen, myHand, myDice, myItems, dispatchGameplayAction, sendRoom, serverOffsetMs]);

  useEffect(() => {
    sceneRef.current?.setTalk(screen === 'game' ? floatingReactions : []);
  }, [screen, floatingReactions]);

  const handleShowPlates = useCallback((on: boolean) => {
    sceneRef.current?.showPlates(on);
  }, []);

  // 0ms Optimistic In-Game Chat & Quick Emoji Echoes with Authoritative Broadcast Deduplication
  const handleSendChatOptimistic = useCallback(
    (rawText: string) => {
      const text = rawText.trim().slice(0, 120);
      if (!text) return;
      soundEngine.unlock();
      foley.play('message');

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
      foley.play('reaction');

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

            // 1. The stage plays it
            sceneRef.current?.applyRemotePose(remoteFrame);

            // 2. Psychological intimidation heartbeat when an opponent locks a Death Stare onto us
            if (
              remoteFrame.seat !== mySeatRef.current &&
              remoteFrame.gesture === 'stare' &&
              remoteFrame.lookAtSeat === mySeatRef.current &&
              now - lastStareHeartbeatAtRef.current >= STARE_HEARTBEAT_COOLDOWN_MS
            ) {
              lastStareHeartbeatAtRef.current = now;
              foley.play('pulse');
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
            sceneRef.current?.applySeatAct(actFrame);
            window.dispatchEvent(new CustomEvent<SeatActFrame>('seat-act', { detail: actFrame }));
            return;
          }

          if (msg.t === 'mutter') {
            // (an AI seat may say a line under the breath now: the stage picks it, or not)
            sceneRef.current?.applyMutter(msg.seat);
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
            tableTalk.follow(msg.state);

            setGameState(msg.state);
            setMySeat(msg.mySeat);
            setMyHand(msg.myHand ?? []);
            setMyDice(msg.myDice ?? []);
            setMyItems(msg.myItems ?? null);

            if (msg.state.phase === 'ended' && prev?.phase !== 'ended') {
              void refreshProfile(token);
            }
          } else if (msg.t === 'chat') {
            const cm: ChatMessage = msg.msg;
            // (what an AI player says comes up when the table lets it, in their own words: talk/tableTalk.ts)
            if (cm.key) {
              tableTalk.hear(cm);
              return;
            }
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
              foley.play('message');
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

            foley.play('reaction');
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

          // Unexpected mid-session WebSocket drop: keep the stage and its interface up and reconnect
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
            // (with the wall clock: the match's is never behind it)
            ws.send(JSON.stringify({ t: 'ping', ts: Date.now(), night: night.wall }));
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
      resetPoseState();

      prevGameStateRef.current = null;
      setChatMessages([]);
      setFloatingReactions([]);
      setLobbyErr('');
      setInGameError(null);

      openRoomSocket(roomId, opts);
      // (whoever leaves the table comes back to the main menu, not to the form)
      setMenuScreen('title');
      setScreen('game');
    },
    [
      token,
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
    foley.play('button');
    intentionalLeaveRef.current = false;
    reconnectAttemptRef.current = 1;
    setReconnectAttempt(1);
    setConnectionState('reconnecting');
    setInGameError(null);
    openRoomSocket(active.roomId, active.opts);
  }, [openRoomSocket, token]);

  const leaveRoom = useCallback(() => {
    soundEngine.unlock();
    foley.play('button');
    // (gone before the end, out of it: the pay is written when the match is settled, and the menus show it then)
    if (prevGameStateRef.current && prevGameStateRef.current.phase !== 'ended') {
      const until = Date.now() + 360_000;
      void refreshProfile().then((was) => {
        const poll = (): void =>
          void window.setTimeout(async () => {
            const now = await refreshProfile();
            if (now && was && now.gamesPlayed !== was.gamesPlayed) {
              // (said in the menus, unless another match has begun meanwhile)
              if (!prevGameStateRef.current) setPaid({ coins: now.coins - was.coins, points: now.rankPoints - was.rankPoints });
              return;
            }
            if (Date.now() > until) return;
            poll();
          }, 5000);
        poll();
      });
    }
    intentionalLeaveRef.current = true;
    connGenRef.current += 1;
    activeRoomConnRef.current = null;
    queuedActionRef.current = null;
    optimisticEchoesRef.current = [];
    stopRoomHeartbeatAndReconnectTimers();
    clearPendingAction();
    resetPoseState();

    roomWsRef.current?.close();
    roomWsRef.current = null;
    clearInGameTimers();
    prevGameStateRef.current = null;
    setGameState(null);
    setMyHand([]);
    setMyDice([]);
    setMyItems(null);
    setChatMessages([]);
    setFloatingReactions([]);
    setPingMs(null);
    setConnectionState('connected');
    setReconnectAttempt(0);
    setLobbyErr('');
    setInGameError(null);
    sceneRef.current?.syncState(ambientDioramaRef.current, 0);
    setScreen('lobby');
    dropSeat();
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
  leaveRef.current = leaveRoom;

  // A page that is loaded again in the middle of a match leads back to the seat
  const matchPhase = gameState?.phase;
  const userId = user?.id;
  useEffect(() => {
    const active = activeRoomConnRef.current;
    if (!matchPhase || !active || !userId) return;
    if (matchPhase === 'ended') dropSeat();
    else keepSeat(active, userId);
  }, [matchPhase, userId]);
  // (what a match left early paid is not said over the next one)
  useEffect(() => {
    if (matchPhase) setPaid(null);
  }, [matchPhase]);
  const seatAskedRef = useRef(false);
  useEffect(() => {
    if (seatAskedRef.current || screen !== 'lobby' || !userId) return;
    seatAskedRef.current = true;
    const seat = takeSeat<RoomEntryOptions>(userId);
    if (!seat) return;
    enterRoom(seat.roomId, seat.opts);
    // (nobody answers for that room: the match is over and gone, and the menus come)
    const asked = Date.now();
    const timer = window.setInterval(() => {
      if (prevGameStateRef.current !== null || activeRoomConnRef.current?.roomId !== seat.roomId) window.clearInterval(timer);
      else if (reconnectAttemptRef.current >= 2 || Date.now() - asked > 20_000) {
        window.clearInterval(timer);
        leaveRoom();
      }
    }, 500);
  }, [screen, userId, enterRoom, leaveRoom]);

  // Lobby Play Actions
  const handleStartSolo = async () => {
    if (!token || lobbyBusy) return;
    soundEngine.unlock();
    foley.play('button');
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
    foley.play('button');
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
    foley.play('button');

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
    foley.play('button');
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
    foley.play('button');
    setRoomInvites((prev) => prev.filter((x) => x.id !== inv.id));
    void api.dismissInvite(inv.id, token).catch(() => {});
    await handleJoinByCode(inv.roomCode, inv.roomId);
  };

  const handleDismissInviteBanner = async (inviteId: string) => {
    soundEngine.unlock();
    foley.play('button');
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
    foley.play('button');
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
          foley.play('found');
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
          foley.play('seated');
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
    foley.play('button');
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
    foley.play('button');
    matchWsRef.current.send(
      JSON.stringify({ t: 'accept', proposalId: matchState.proposal.id }),
    );
    setMatchState((s) =>
      s.proposal ? { ...s, proposal: { ...s.proposal, hasAccepted: true } } : s,
    );
  };

  const declineMatchProposal = () => {
    soundEngine.unlock();
    foley.play('button');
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
    foley.play('button');
    matchWsRef.current.send(JSON.stringify({ t: 'pick_ai', difficulty: aiDifficulty }));
  };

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

  const isPortraitLocked = viewport.h > viewport.w && viewport.w < 960;

  return (
    <div className="app-shell">
      {isPortraitLocked && (
        <Part lang={lang}>
          <TurnPhone
            lang={lang}
            onTurn={() => {
              soundEngine.unlock();
              foley.play('button');
              requestLandscapeFullscreen(true);
            }}
          />
        </Part>
      )}
      {/* The stage's picture, under everything */}
      <div ref={canvasWrapRef} className="canvas-bg" />

      {/* A match, and the private room before it */}
      {screen === 'game' && gameState && (
        <React.Suspense fallback={null}>
          <MatchHud
            lang={lang}
            state={gameState}
            mySeat={mySeat}
            myRankPoints={user?.rankPoints ?? 1000}
            myPay={(user && settled?.[user.id]?.coinsDelta) ?? null}
            aiDifficulty={aiDifficulty}
            chat={chatMessages}
            muted={isMuted}
            full={isFullscreen}
            pingMs={pingMs}
            connection={connectionState}
            attempt={reconnectAttempt}
            attempts={RECONNECT_DELAYS_MS.length}
            waiting={Boolean(pendingAction)}
            error={inGameError}
            onDismissError={() => setInGameError(null)}
            onReconnect={handleManualReconnect}
            onSay={handleSendChatOptimistic}
            onReact={handleSendEmojiOptimistic}
            onGesture={handleTriggerGesture}
            onPlates={handleShowPlates}
            onStart={(diff) =>
              dispatchGameplayAction({ t: 'start_now', aiDifficulty: diff })
            }
            onRematch={() => dispatchGameplayAction({ t: 'rematch' })}
            onLeave={leaveRoom}
            onMute={handleToggleMute}
            onFull={handleToggleFullscreen}
            onInvite={
              gameState.isPrivate
                ? () => {
                    soundEngine.unlock();
                    foley.play('button');
                    setShowFriends(true);
                  }
                : undefined
            }
          />
        </React.Suspense>
      )}

      {/* On the way to a table */}
      {screen === 'game' && !gameState && (
        <Part lang={lang}>
          <Entering
            lang={lang}
            connection={connectionState}
            attempt={reconnectAttempt}
            attempts={RECONNECT_DELAYS_MS.length}
            error={inGameError}
            onRetry={handleManualReconnect}
            onLeave={leaveRoom}
          />
        </Part>
      )}
      {/* The menus */}
      {screen !== 'game' && (
        <Part lang={lang} wait>
          <Menu
            lang={lang}
            muted={isMuted}
            full={isFullscreen}
            onMute={handleToggleMute}
            onFull={handleToggleFullscreen}
            onLang={handleChangeLang}
            onClick={() => foley.play('button')}
            user={screen === 'lobby' ? user : null}
            restoring={Boolean(token) && !authBusy && screen === 'auth'}
            auth={{
              mode: authMode,
              username,
              password,
              region: authRegion,
              detected: detectedRegion,
              error: authErr,
              busy: authBusy,
              onMode: (mode) => {
                foley.play('button');
                setAuthErr('');
                setAuthMode(mode);
              },
              onUsername: setUsername,
              onPassword: setPassword,
              onRegion: setAuthRegion,
              onSubmit: (event) => void handleAuthSubmit(event),
            }}
            onSignOut={logout}
            mode={selectedMode}
            onMode={setSelectedMode}
            level={aiDifficulty}
            onLevel={setAiDifficulty}
            company={({ ranked: 'people', solo: 'computer', private: 'friends' } as const)[playEntryTab]}
            onCompany={(company) => setPlayEntryTab(({ people: 'ranked', computer: 'solo', friends: 'private' } as const)[company])}
            code={joinCode}
            onCode={setJoinCode}
            choosing={menuScreen === 'play_lobby'}
            onChoosing={(on) => {
              setLobbyErr('');
              setMenuScreen(on ? 'play_lobby' : 'title');
            }}
            busy={lobbyBusy}
            error={lobbyErr}
            onDismissError={() => setLobbyErr('')}
            paid={paid}
            onPaidSeen={() => setPaid(null)}
            onQueue={startOnlineMatchmaking}
            onSolo={() => void handleStartSolo()}
            onRoom={() => void handleCreatePrivate()}
            onJoin={() => void handleJoinByCode()}
            waiting={
              matchState.active
                ? {
                    seconds: elapsedQueueSec,
                    reach: effectiveStage,
                    canFill: showAiQueueOffer,
                    found: matchState.proposal && {
                      players: matchState.proposal.players,
                      seconds: Math.max(0, Math.ceil((matchState.proposal.deadlineAt - queueNowMs) / 1000)),
                      accepted: matchState.proposal.accepted,
                      total: matchState.proposal.total,
                      mine: matchState.proposal.hasAccepted,
                    },
                  }
                : null
            }
            onCancelQueue={cancelMatchmaking}
            onFill={pickAiInMatchmaking}
            onAccept={acceptMatchProposal}
            onDecline={declineMatchProposal}
            invites={roomInvites}
            requests={pendingFriendCount}
            onAcceptInvite={(invite) => void handleAcceptInviteBanner(invite)}
            onDismissInvite={(invite) => void handleDismissInviteBanner(invite.id)}
            onAskFriend={handleCreateAndInviteFriend}
            onContactsSeen={() => void refreshFriendsAndInvites()}
            prologue={showComic && !isPortraitLocked}
            onPrologue={() => setShowComic(true)}
            onPrologueEnd={() => setShowComic(false)}
            onBuy={async (itemId) => {
              soundEngine.unlock();
              const res = await api.buyItem(token ?? '', itemId);
              foley.play('print');
              setUser(res.user);
            }}
            onWear={async (charId, outfitId) => {
              soundEngine.unlock();
              const res = await api.equip(token ?? '', charId, outfitId);
              foley.play('wear');
              setUser(res.user);
            }}
          />
        </Part>
      )}

      {/* The contacts over a table that still waits for people */}
      {showFriends && roomWaits && (
        <Part lang={lang}>
          <MenuContacts
            lang={lang}
            room={currentPrivateRoomInfo}
            seated={gameState?.seats.map((seat: { userId: string | null }) => seat.userId)}
            mode={selectedMode}
            onMode={setSelectedMode}
            onAsk={handleCreateAndInviteFriend}
            onJoin={(invite) => void handleAcceptInviteBanner(invite)}
            onClick={() => foley.play('button')}
            onBack={() => {
              foley.play('button');
              setShowFriends(false);
            }}
          />
        </Part>
      )}
    </div>
  );
};
