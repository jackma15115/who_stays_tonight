import * as THREE from 'three';
import {
  applyNoirOfficeIBL,
  createNoirPostPipeline,
  createRainyWindowShaderMaterial,
  createVolumetricLampConeMesh,
  isSoftwareWebGLRenderer,
  optimizeTreeForSoftwareWebGL,
  type NoirPostPipeline,
  type RainyWindowShaderHandle,
} from './OfficeShaders.ts';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { getCharacter, getOutfit } from '@shared/catalog.ts';
import { soundEngine } from '../audio/SoundEngine.ts';
import {
  applyOutfitSeriesFinish,
  cloneGltfSceneSafe,
  createSignaturePropMesh,
  resolveAvatarBones,
} from './AvatarCustomization.ts';
import type { CardType, PublicGameState, PublicSeat, TargetCardType } from '@shared/protocol.ts';

export type PublicTableState = PublicGameState;
export type ImpactType = 'liar' | 'p0' | 'safe' | 'throw' | 'dice';
export type PoseGesture = 'none' | 'nod' | 'shake' | 'stare' | 'shrug' | 'taunt';
export type LookControlMode = 'look' | 'orbit';

export interface LocalPoseOut {
  yaw: number;          // [-1.35, +1.35] rad
  pitch: number;        // [-0.65, +0.55] rad
  lean: number;         // [-0.25, +0.45]
  gesture: PoseGesture;
  lookAtSeat: number | null;
}

export interface RemotePoseIn extends LocalPoseOut {
  seat: number;
  ts: number;
}

export interface SeatScreenPosition {
  seatIndex: number;
  x: number;
  y: number;
  visible: boolean;
}

interface SeatWithOptionalPoison extends PublicSeat {
  poisonCount?: number;
}

interface SparkParticle {
  mesh: THREE.Mesh;
  velY: number;
  phase: number;
  radius: number;
  angle: number;
}

interface AvatarRig {
  root: THREE.Group;
  body: THREE.Object3D;
  head: THREE.Object3D;
  headBaseY: number;
  headCrownOffset: number;
  leftArm: THREE.Object3D;
  rightArm: THREE.Object3D;
  phoneRoot: THREE.Object3D;
  phoneLight: THREE.PointLight;
  laptopRoot: THREE.Object3D;
  laptopScreenLight: THREE.PointLight;
  alarmLight: THREE.PointLight;
  sparkGroup: THREE.Group;
  sparks: SparkParticle[];
  stareRingMesh: THREE.Mesh;
  stareRingMat: THREE.MeshBasicMaterial;
  charKey: string;
  basePos: THREE.Vector3;
  baseRotY: number;
  actionKind: 'throw' | 'bid' | null;
  actionProgress: number;
}

interface RemotePoseTrack {
  targetYaw: number;
  targetPitch: number;
  targetLean: number;
  lookAtSeat: number | null;
  currentYaw: number;
  currentPitch: number;
  currentLean: number;
  activeGesture: PoseGesture;
  gestureElapsed: number;
  gestureDuration: number;
  lastReceivedAt: number;
}

interface MotionSample {
  t: number;
  dx: number;
  dy: number;
}

interface AnimatedCard {
  mesh: THREE.Mesh;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startRotX: number;
  endRotX: number;
  startRotY: number;
  endRotY: number;
  startRotZ: number;
  endRotZ: number;
  progress: number;
  duration: number;
  isCrimson: boolean;
}

interface DiceCupVisual {
  group: THREE.Group;
  basePos: THREE.Vector3;
  shakeTimer: number;
  lifted: boolean;
}

interface ServerLed {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  speed: number;
  offset: number;
  baseColor: number;
}

type MonitorScreenKind =
  | 'CODE_STREAM'
  | 'IM_FLOOD'
  | 'P0_ALERT'
  | 'TERMINAL_PANIC'
  | 'OKR_SHEET'
  | 'CRASH_DUMP';

interface LiveMonitorScreen {
  kind: MonitorScreenKind;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
}

interface CardVisualSpec {
  badge: string;
  titleZh: string;
  subEn: string;
  accent: string;
  glow: string;
  bgDark: string;
  badgeTextCol: string;
  artUrl: string;
  suitGlyph: string;
}

const CARD_VISUAL_SPECS: Record<CardType, CardVisualSpec> = {
  PRD: {
    badge: '合同',
    titleZh: '签字合同',
    subEn: 'CONTRACT',
    accent: '#dc2626',
    glow: '#f87171',
    bgDark: '#1c0b0e',
    badgeTextCol: '#ffffff',
    artUrl: '/textures/cards/card_prd.jpg',
    suitGlyph: '◆',
  },
  DDL: {
    badge: '账单',
    titleZh: '催款账单',
    subEn: 'INVOICE',
    accent: '#f59e0b',
    glow: '#fcd34d',
    bgDark: '#1c1307',
    badgeTextCol: '#111827',
    artUrl: '/textures/cards/card_ddl.jpg',
    suitGlyph: '▲',
  },
  REPORT: {
    badge: '档案',
    titleZh: '机密档案',
    subEn: 'DOSSIER',
    accent: '#0ea5e9',
    glow: '#7dd3fc',
    bgDark: '#081827',
    badgeTextCol: '#ffffff',
    artUrl: '/textures/cards/card_report.jpg',
    suitGlyph: '●',
  },
  JOKER: {
    badge: '百搭',
    titleZh: '百搭替牌',
    subEn: 'WILD CARD',
    accent: '#fbbf24',
    glow: '#fef08a',
    bgDark: '#1f1706',
    badgeTextCol: '#111827',
    artUrl: '/textures/cards/card_joker.jpg',
    suitGlyph: '★',
  },
  DEVIL: {
    badge: '急件',
    titleZh: '单张急件',
    subEn: 'TRAP CARD',
    accent: '#e11d48',
    glow: '#fda4af',
    bgDark: '#240710',
    badgeTextCol: '#ffffff',
    artUrl: '/textures/cards/card_devil.jpg',
    suitGlyph: '✖',
  },
  MASTER: {
    badge: '点名',
    titleZh: '直接点名',
    subEn: 'PICK ONE',
    accent: '#9333ea',
    glow: '#d8b4fe',
    bgDark: '#170a29',
    badgeTextCol: '#ffffff',
    artUrl: '/textures/cards/card_master.jpg',
    suitGlyph: '♛',
  },
  CHAOS: {
    badge: '连坐',
    titleZh: '全场连坐',
    subEn: 'ALL IN',
    accent: '#db2777',
    glow: '#f9a8d4',
    bgDark: '#24071c',
    badgeTextCol: '#ffffff',
    artUrl: '/textures/cards/card_chaos.jpg',
    suitGlyph: '⚡',
  },
};

const ALL_CARD_TYPES: CardType[] = ['PRD', 'DDL', 'REPORT', 'JOKER', 'DEVIL', 'MASTER', 'CHAOS'];

const TABLE_SURFACE_Y = 0.822;
const CEILING_Y = 3.40;

const REL_SEAT_LAYOUT: Record<
  number,
  { pos: [number, number, number]; rotY: number; tableAnchor: [number, number, number] }
> = {
  0: { pos: [0, 0, 1.20], rotY: Math.PI, tableAnchor: [0, TABLE_SURFACE_Y, 0.56] },
  1: { pos: [-1.20, 0, 0], rotY: Math.PI / 2, tableAnchor: [-0.56, TABLE_SURFACE_Y, 0] },
  2: { pos: [0, 0, -1.20], rotY: 0, tableAnchor: [0, TABLE_SURFACE_Y, -0.56] },
  3: { pos: [1.20, 0, 0], rotY: -Math.PI / 2, tableAnchor: [0.56, TABLE_SURFACE_Y, 0] },
};

const POSE_EMIT_INTERVAL_MS = 85;
const POSE_DELTA_THRESHOLD = 0.035;
const GESTURE_WINDOW_MS = 550;
const GESTURE_COOLDOWN_MS = 900;
const REMOTE_POSE_IDLE_SEC = 3.5;

const CODE_SNIPPETS: Array<{ indent: number; text: string; color: string }> = [
  { indent: 0, text: 'export async function handleP0Fallback(ctx: Context) {', color: '#c084fc' },
  { indent: 1, text: 'const blameTarget = await selectScapeGoat(ctx.team);', color: '#38bdf8' },
  { indent: 1, text: 'if (!blameTarget || ctx.clock >= "02:47") {', color: '#facc15' },
  { indent: 2, text: 'logger.error("[CRITICAL] DDL breached, rolling back");', color: '#f87171' },
  { indent: 2, text: 'throw new OvertimePanicError("HOTFIX_FAILED_502");', color: '#fb7185' },
  { indent: 1, text: '}', color: '#94a3b8' },
  { indent: 1, text: '// TODO(urgent): remove sleep(0) before 03:00 release', color: '#4ade80' },
  { indent: 1, text: 'for (let retry = 0; retry < 99; retry++) {', color: '#c084fc' },
  { indent: 2, text: 'const res = await rpc.dispatch(blameTarget.id);', color: '#38bdf8' },
  { indent: 2, text: 'if (res.status === 200) return res.payload;', color: '#34d399' },
  { indent: 1, text: '}', color: '#94a3b8' },
  { indent: 0, text: '}', color: '#c084fc' },
  { indent: 0, text: 'func monitorPodHealth(ch chan<- Alert) {', color: '#60a5fa' },
  { indent: 1, text: 'if memUsage > 0.98 { ch <- Alert{Level: "P0"} }', color: '#f87171' },
  { indent: 0, text: '}', color: '#60a5fa' },
];

const IM_MESSAGES: Array<{ sender: string; text: string; urgent?: boolean }> = [
  { sender: '总监 · 王总', text: '@全体成员 线上502谁发的版？！立刻回滚！', urgent: true },
  { sender: 'PM · 小林', text: '客户明早8点演示，今晚必须修好上线 🙏', urgent: false },
  { sender: 'SRE · 报警机器人', text: '[P0] prod-api-gw 错误率 48.7% 持续飙升', urgent: true },
  { sender: '后端 · 阿强', text: '不是我的锅，我只改了一行配置...', urgent: false },
  { sender: 'QA · 婷姐', text: '预发环境也挂了，压测全红！！', urgent: true },
  { sender: '前端 · 凯哥', text: '接口返回 null 我怎么渲染啊？？？', urgent: false },
  { sender: '老板', text: '@全体成员 解决完在群里发复盘报告。', urgent: true },
];

const TERMINAL_LOGS: Array<{ tag: string; msg: string; color: string }> = [
  { tag: '[FATAL]', msg: 'OOMKilled pod/order-api-7f9d8b-x2k9 (exit 137)', color: '#ef4444' },
  { tag: '[ERROR]', msg: 'pq: deadlock detected on table "settlements"', color: '#f87171' },
  { tag: '[WARN] ', msg: 'upstream p99 latency 5480ms > threshold 500ms', color: '#facc15' },
  { tag: '[ALERT]', msg: 'circuit breaker OPEN: payment-rpc-cluster', color: '#fb923c' },
  { tag: '[INFO] ', msg: 'restarting container (BackOff 14s)...', color: '#94a3b8' },
  { tag: '[FATAL]', msg: 'panic: runtime error: invalid memory address', color: '#ef4444' },
  { tag: '[ERROR]', msg: 'redis cluster MOVED 14921 10.24.8.19:6379 timeout', color: '#f87171' },
  { tag: '[WARN] ', msg: 'CPU throttling 99.4% on node-prod-cn-04', color: '#facc15' },
];

function getDrinkCount(seat: PublicSeat): number {
  const s = seat as SeatWithOptionalPoison;
  return Math.max(s.energyDrinks ?? 0, s.poisonCount ?? 0);
}

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * 2:47 AM Dark-Comedy Corporate Noir 3D Scene (Three.js PBR + GLTFLoader)
 * Teal-and-Amber Noir Color Script ("No black shadows, ever"):
 * - Architectural coffered acoustic ceiling (y = 3.65m), Venetian blinds & moody rainy city bokeh
 * - Delit PBR walnut tabletop & stitched calfskin leather mat framed in brushed brass
 * - High-craft 512x768 illustrated 3D cards + physical brushed-brass "本轮主牌 / TARGET" stand
 * - Realistic 1:7.5 seated first-person framing (~1.26m eye height)
 */
export class OfficeScene {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private loader = new GLTFLoader();
  private textureLoader = new THREE.TextureLoader();
  private glbCache = new Map<string, Promise<GLTF>>();

  // Environment & live screen references
  private lampPivot: THREE.Group;
  private lampSpot!: THREE.SpotLight;
  private lampTubeMat!: THREE.MeshStandardMaterial;
  private lampBulbHaloMat!: THREE.SpriteMaterial;
  private dustPoints: THREE.Points | null = null;
  private dustPositions: Float32Array | null = null;
  private dustSeeds: Float32Array | null = null;
  private rainyWindowHandles: RainyWindowShaderHandle[] = [];
  private rainTexture: THREE.CanvasTexture | null = null;
  private chairMeshTex!: THREE.CanvasTexture;
  private serverLeds: ServerLed[] = [];
  private roofBeacons: THREE.MeshBasicMaterial[] = [];
  private monitorScreens: LiveMonitorScreen[] = [];
  private monitorAccum = 0;
  private monitorTick = 0;
  private clockCanvas: HTMLCanvasElement | null = null;
  private clockCtx: CanvasRenderingContext2D | null = null;
  private clockTex: THREE.CanvasTexture | null = null;
  private lastClockColonOn: boolean | null = null;

  // Mode-aware centerpiece groups
  private cardModeGroup = new THREE.Group();
  private deckGroup = new THREE.Group();
  private pileGroup = new THREE.Group();
  private lobbyShowcaseShown = false;

  // Diegetic Brushed-Brass "本轮主牌 / TARGET" Stand
  private targetStandGroup = new THREE.Group();
  private targetStandCradle = new THREE.Group();
  private targetStandCardMesh!: THREE.Mesh;
  private targetStandFaceMat!: THREE.MeshStandardMaterial;
  private targetStandAccentMat!: THREE.MeshStandardMaterial;
  private targetStandLight!: THREE.PointLight;
  private targetPlaqueCanvas: HTMLCanvasElement | null = null;
  private targetPlaqueCtx: CanvasRenderingContext2D | null = null;
  private targetPlaqueTex: THREE.CanvasTexture | null = null;
  private currentTargetCard: TargetCardType = 'PRD';
  private targetStandPulse = 0;

  // Dramatic Reveal & Devil/Chaos Lights
  private revealSpotLight!: THREE.PointLight;
  private revealLightTarget = 0;
  private revealLightCurrent = 0;
  private crimsonGlowLight!: THREE.PointLight;
  private crimsonRingMat!: THREE.MeshBasicMaterial;
  private animatedCards: AnimatedCard[] = [];

  private diceModeGroup = new THREE.Group();
  private diceCups = new Map<number, DiceCupVisual>();
  private diceRevealGroup = new THREE.Group();
  private energyDrinkGroup = new THREE.Group();

  // Turn spotlight ring
  private turnRingMesh!: THREE.Mesh;
  private turnRingMat!: THREE.MeshBasicMaterial;
  private turnRingTargetPos = new THREE.Vector3(0, TABLE_SURFACE_Y + 0.004, 0);

  // Avatars & state tracking
  private avatars = new Map<number, AvatarRig>();
  private loadingKeys = new Map<number, string>();
  private state: PublicGameState | null = null;
  private mySeat = 0;
  private prevPileCount = 0;
  private prevLastPlayKey = '';
  private prevBidKey = '';
  private prevRound = -1;
  private prevPhase = '';
  private prevTargetCard = '';
  private prevRevealKey = '';
  private prevDiceRevealKey = '';
  private prevDrinksKey = '';

  // Cached procedural & illustrated card assets for clean disposal
  private cardBackTex!: THREE.CanvasTexture;
  private cardFaceTextures = new Map<CardType, THREE.CanvasTexture>();
  private diceFaceTextures: THREE.CanvasTexture[] = [];
  private diceMaterials: THREE.MeshStandardMaterial[] = [];
  private sharedCardGeo = new THREE.BoxGeometry(0.205, 0.0035, 0.295);
  private sharedDiceGeo = new THREE.BoxGeometry(0.064, 0.064, 0.064);
  private sharedCardBackMat!: THREE.MeshStandardMaterial;
  private sharedCardEdgeMat = new THREE.MeshStandardMaterial({
    color: '#dfd5c3',
    roughness: 0.48,
    metalness: 0.08,
  });
  private latestCardEdgeMat = new THREE.MeshStandardMaterial({
    color: '#fde68a',
    emissive: '#f59e0b',
    emissiveIntensity: 0.42,
    roughness: 0.36,
    metalness: 0.22,
  });
  private sharedSparkGeo = new THREE.BoxGeometry(0.022, 0.022, 0.022);
  private sharedStareRingGeo = new THREE.RingGeometry(0.18, 0.27, 36);
  private ownedTextures: THREE.Texture[] = [];
  private iblTexture: THREE.Texture | null = null;
  private postPipeline: NoirPostPipeline | null = null;
  private volumetricCone: ReturnType<typeof createVolumetricLampConeMesh> | null = null;

  // Seated first-person 1:7.5 Liar's Bar orbit camera (~1.26m eye height at z ≈ +1.37m)
  private targetYaw = 0;
  private currentYaw = 0;
  private targetPitch = 0.21;
  private currentPitch = 0.21;
  private targetRadius = 1.46;
  private currentRadius = 1.46;
  private portraitRadiusOffset = 0;
  private lookTarget = new THREE.Vector3(0, 0.96, -0.06);
  private currentLookTarget = new THREE.Vector3(0, 0.96, -0.06);

  private activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist: number | null = null;
  private lastUserInteractAt = 0;

  // Liar's Bar Head-Look Aiming, Gesture Recognizer & Remote Pose Kinematics
  private lookControlMode: LookControlMode = 'orbit';
  private poseCallback: ((pose: LocalPoseOut) => void) | null = null;
  private localTargetYaw = 0;
  private localTargetPitch = 0;
  private localTargetLean = 0;
  private localSmoothYaw = 0;
  private localSmoothPitch = 0;
  private localSmoothLean = 0;
  private localLookAtSeat: number | null = null;
  private localActiveGesture: PoseGesture = 'none';
  private localGestureElapsed = 0;
  private localGestureDuration = 0;

  private lastHoverClientX: number | null = null;
  private lastHoverClientY: number | null = null;
  private lastPointerMovePerf = 0;
  private motionSamples: MotionSample[] = [];
  private lastAutoGestureAt = -9999;

  private lastPoseSentAt = 0;
  private lastSentYaw = 0;
  private lastSentPitch = 0;
  private lastSentLookAtSeat: number | null = null;
  private poseDirty = false;

  private remotePoses = new Map<number, RemotePoseTrack>();
  private readonly scratchStareColorA = new THREE.Color('#f59e0b');
  private readonly scratchStareColorB = new THREE.Color('#ef4444');

  private shakeIntensity = 0;
  private shakeDecay = 4.2;
  private readonly baseLampColor = new THREE.Color('#ffb86c');
  private readonly scratchLampColor = new THREE.Color('#ffb86c');
  private lampFlashColor = new THREE.Color('#ffb86c');
  private lampFlashStrength = 0;
  private crimsonPulseTarget = 0;
  private crimsonPulseCurrent = 0;
  private phoneZoomSmooth = 0;
  private dealingGroup = new THREE.Group();
  private dealingCards: Array<{
    mesh: THREE.Mesh;
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
    startRotY: number;
    endRotY: number;
    delay: number;
    elapsed: number;
    duration: number;
    soundPlayed: boolean;
  }> = [];

  private rafId = 0;
  private softTimerId: number | null = null;
  private isSoftWebGL = false;
  private clock = new THREE.Clock();
  private disposed = false;
  private projVec = new THREE.Vector3();

  constructor(container: HTMLElement) {
    this.container = container;
    this.scene = new THREE.Scene();
    // Pillar B ("No black shadows, ever"): midnight-slate atmosphere instead of pitch-black #000000
    this.scene.background = new THREE.Color('#0c1424');
    this.scene.fog = new THREE.FogExp2('#0e1728', 0.034);

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(54, w / h, 0.08, 45);
    this.applyResponsiveCameraFraming(w, h);
    this.camera.position.set(0, 1.26, 1.37);
    this.camera.lookAt(this.lookTarget);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !/swiftshader|llvmpipe|software/i.test(navigator.userAgent) && window.devicePixelRatio < 2,
      powerPreference: 'high-performance',
    });
    this.isSoftWebGL = isSoftwareWebGLRenderer(this.renderer);
    this.renderer.setPixelRatio(this.isSoftWebGL ? 1 : Math.min(window.devicePixelRatio, 1.75));
    this.renderer.setSize(w, h);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = !this.isSoftWebGL;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    container.appendChild(this.renderer.domElement);
    this.iblTexture = applyNoirOfficeIBL(this.renderer, this.scene, 0.52);
    this.postPipeline = createNoirPostPipeline(this.renderer, this.scene, this.camera);

    this.lampPivot = new THREE.Group();

    this.initSharedTextures();
    this.initLiveMonitorScreens();
    this.buildEnvironment();
    this.buildCenterpieces();
    this.bindEvents();
    this.animate();
  }

  // =========================================================================
  // Public API
  // =========================================================================

  public setPoseCallback(cb: ((pose: LocalPoseOut) => void) | null): void {
    this.poseCallback = cb;
  }

  public setLookControlMode(mode: LookControlMode): void {
    this.lookControlMode = mode === 'look' ? 'look' : 'orbit';
    this.motionSamples = [];
  }

  public getLookControlMode(): LookControlMode {
    return this.lookControlMode;
  }

  public triggerLocalGesture(gesture: PoseGesture, targetSeat?: number | null): void {
    if (this.disposed) return;

    if (targetSeat !== undefined) {
      this.localLookAtSeat = targetSeat;
      if (targetSeat !== null && targetSeat !== this.mySeat) {
        this.localTargetYaw = this.computeSeatToSeatRelYaw(this.mySeat, targetSeat);
        if (this.localTargetPitch < -0.35) {
          this.localTargetPitch = 0.04;
        }
      }
    } else if (gesture === 'stare' && this.localLookAtSeat === null) {
      const fallbackTarget = this.pickDefaultOpponentSeat();
      if (fallbackTarget !== null) {
        this.localLookAtSeat = fallbackTarget;
        this.localTargetYaw = this.computeSeatToSeatRelYaw(this.mySeat, fallbackTarget);
        if (this.localTargetPitch < -0.35) {
          this.localTargetPitch = 0.04;
        }
      }
    }

    this.localActiveGesture = gesture;
    this.localGestureElapsed = 0;

    if (gesture === 'none') {
      this.localGestureDuration = 0;
      this.localTargetLean = 0;
    } else if (gesture === 'stare') {
      this.localGestureDuration = 2.4;
      this.localTargetLean = 0.38;
    } else {
      this.localGestureDuration = 1.35;
      this.localTargetLean = 0.12;
    }

    this.emitLocalPose(true, gesture);
  }

  public applyRemotePose(pose: RemotePoseIn): void {
    if (this.disposed || typeof pose.seat !== 'number') return;

    const clampedYaw = THREE.MathUtils.clamp(Number(pose.yaw) || 0, -1.35, 1.35);
    const clampedPitch = THREE.MathUtils.clamp(Number(pose.pitch) || 0, -0.65, 0.55);
    let clampedLean = THREE.MathUtils.clamp(Number(pose.lean) || 0, -0.25, 0.45);
    const lookAtSeat = typeof pose.lookAtSeat === 'number' ? pose.lookAtSeat : null;
    const gesture: PoseGesture = pose.gesture ?? 'none';

    if (gesture === 'stare') {
      clampedLean = Math.max(clampedLean, 0.38);
    }

    const nowPerf = performance.now();
    let track = this.remotePoses.get(pose.seat);
    if (!track) {
      track = {
        targetYaw: clampedYaw,
        targetPitch: clampedPitch,
        targetLean: clampedLean,
        lookAtSeat,
        currentYaw: clampedYaw,
        currentPitch: clampedPitch,
        currentLean: clampedLean,
        activeGesture: 'none',
        gestureElapsed: 0,
        gestureDuration: 0,
        lastReceivedAt: nowPerf,
      };
      this.remotePoses.set(pose.seat, track);
    } else {
      track.targetYaw = clampedYaw;
      track.targetPitch = clampedPitch;
      track.targetLean = clampedLean;
      track.lookAtSeat = lookAtSeat;
      track.lastReceivedAt = nowPerf;
    }

    if (gesture !== 'none') {
      track.activeGesture = gesture;
      track.gestureElapsed = 0;
      track.gestureDuration = gesture === 'stare' ? 2.4 : 1.35;
    }
  }

  public syncState(state: PublicGameState | null, mySeat: number): void {
    if (this.disposed) return;
    this.state = state;
    this.mySeat = mySeat;
    if (!state) { this.targetStandGroup.visible = false; return; }

    const isDiceMode = state.gameMode === 'dice';
    this.cardModeGroup.visible = !isDiceMode;
    this.targetStandGroup.visible = !isDiceMode;
    this.diceModeGroup.visible = isDiceMode;

    // 1. Sync Avatars (seats rel = 1, 2, 3)
    const activeSeats = new Set<number>();
    for (const s of state.seats) {
      const rel = (s.seat - mySeat + 4) % 4;
      if (rel === 0) continue;
      activeSeats.add(s.seat);

      const expectedKey = `${s.charId}:${s.outfitId}`;
      const existing = this.avatars.get(s.seat);
      if (existing && existing.charKey === expectedKey) {
        this.applyRigTransform(existing, s, rel);
      } else if (this.loadingKeys.get(s.seat) !== expectedKey) {
        this.loadingKeys.set(s.seat, expectedKey);
        void this.loadAvatarRig(s)
          .then((rig) => {
            if (this.disposed || this.loadingKeys.get(s.seat) !== expectedKey) {
              this.disposeObjectTree(rig.root, false);
              return;
            }
            const prev = this.avatars.get(s.seat);
            if (prev) {
              this.scene.remove(prev.root);
              this.disposeObjectTree(prev.root, false);
            }
            this.avatars.set(s.seat, rig);
            this.scene.add(rig.root);
            const latest = this.state?.seats[s.seat] ?? s;
            this.applyRigTransform(rig, latest, (latest.seat - this.mySeat + 4) % 4);
          })
          .catch((err) => console.error('Failed to load .glb model', expectedKey, err));
      }
    }

    for (const [seatIdx, rig] of this.avatars.entries()) {
      if (!activeSeats.has(seatIdx)) {
        this.scene.remove(rig.root);
        this.disposeObjectTree(rig.root, false);
        this.avatars.delete(seatIdx);
        this.loadingKeys.delete(seatIdx);
        this.remotePoses.delete(seatIdx);
      }
    }

    // Re-validate localLookAtSeat if that coworker was eliminated
    if (this.localLookAtSeat !== null) {
      const targetSeatObj = state.seats.find((s) => s.seat === this.localLookAtSeat);
      if (!targetSeatObj || !targetSeatObj.alive) {
        this.localLookAtSeat = null;
        this.poseDirty = true;
      }
    }

    // 2. Detect State Transitions for Gestures, Target Stand & Mode Centerpiece
    const newRound = state.round !== this.prevRound;
    const targetCardChanged = state.targetCard !== this.prevTargetCard || newRound;
    const lastPlayKey = state.lastPlay
      ? `${state.round}:${state.pileCount}:${state.lastPlay.seat}:${state.lastPlay.count}`
      : '';
    const bidKey = state.currentBid
      ? `${state.round}:${state.currentBid.seat}:${state.currentBid.quantity}:${state.currentBid.face}`
      : '';
    const revealKey = state.reveal
      ? `${state.round}:${state.reveal.accuserSeat}:${state.reveal.cards.join(',')}`
      : '';
    const diceRevealKey = state.diceReveal
      ? `${state.round}:${state.diceReveal.callerSeat}:${state.diceReveal.actualCount}`
      : '';

    if (!isDiceMode) {
      if (targetCardChanged && state.targetCard) {
        this.updateTargetStandCard(state.targetCard, true);
      }
      if (newRound && state.phase === 'playing') {
        this.triggerRoundDealFlight(state);
      }
      this.syncCardCenterpiece(
        state,
        lastPlayKey !== this.prevLastPlayKey,
        revealKey !== this.prevRevealKey,
      );
    } else {
      this.revealLightTarget = 0;
      this.syncDiceCenterpiece(
        state,
        newRound,
        bidKey !== this.prevBidKey,
        diceRevealKey !== this.prevDiceRevealKey,
      );
    }

    // Trigger arm gesture on card throw or dice bid
    if (!isDiceMode && lastPlayKey && lastPlayKey !== this.prevLastPlayKey && state.lastPlay) {
      const thrower = this.avatars.get(state.lastPlay.seat);
      if (thrower) {
        thrower.actionKind = 'throw';
        thrower.actionProgress = 0;
      }
    }
    if (isDiceMode && bidKey && bidKey !== this.prevBidKey && state.currentBid) {
      const bidder = this.avatars.get(state.currentBid.seat);
      if (bidder) {
        bidder.actionKind = 'bid';
        bidder.actionProgress = 0;
      }
    }

    // Subtle auto-impact on dramatic phase transitions
    if (state.phase !== this.prevPhase) {
      if (state.phase === 'reveal' || state.phase === 'dice_reveal') {
        this.triggerImpact('liar');
      } else if (state.phase === 'phone_result' && state.phoneResult) {
        this.triggerImpact(state.phoneResult.hitBomb ? 'p0' : 'safe');
      }
    }

    // Update turn spotlight target
    this.updateTurnSpotlight(state);

    this.prevRound = state.round;
    this.prevPhase = state.phase;
    this.prevTargetCard = state.targetCard;
    this.prevPileCount = state.pileCount;
    this.prevLastPlayKey = lastPlayKey;
    this.prevBidKey = bidKey;
    this.prevRevealKey = revealKey;
    this.prevDiceRevealKey = diceRevealKey;
  }

  public updateState(state: PublicTableState | null, mySeatIndex: number): void {
    this.syncState(state, mySeatIndex);
  }

  public triggerImpact(type: ImpactType): void {
    if (this.disposed) return;
    switch (type) {
      case 'p0':
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.13);
        this.shakeDecay = 2.8;
        this.lampFlashColor.set('#ef4444');
        this.lampFlashStrength = 1.0;
        this.crimsonPulseTarget = Math.max(this.crimsonPulseTarget, 1.0);
        break;
      case 'liar':
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.085);
        this.shakeDecay = 3.8;
        this.lampFlashColor.set('#f97316');
        this.lampFlashStrength = 0.78;
        break;
      case 'safe':
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.02);
        this.shakeDecay = 5.0;
        this.lampFlashColor.set('#34d399');
        this.lampFlashStrength = 0.55;
        break;
      case 'throw':
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.024);
        this.shakeDecay = 6.5;
        if (this.state && (this.state.gameMode === 'devil' || this.state.gameMode === 'chaos')) {
          this.crimsonPulseTarget = Math.max(this.crimsonPulseTarget, 0.75);
        }
        break;
      case 'dice':
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.036);
        this.shakeDecay = 5.5;
        for (const cup of this.diceCups.values()) {
          cup.shakeTimer = Math.max(cup.shakeTimer, 0.55);
        }
        break;
    }
  }

  public getSeatScreenPositions(): SeatScreenPosition[] {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    if (!this.state || w <= 0 || h <= 0) return [];

    this.camera.updateMatrixWorld();
    const results: SeatScreenPosition[] = [];

    for (const s of this.state.seats) {
      const rel = (s.seat - this.mySeat + 4) % 4;
      if (rel === 0) {
        results.push({
          seatIndex: s.seat,
          x: Math.round(w * 0.5),
          y: Math.round(h * 0.84),
          visible: true,
        });
        continue;
      }

      const rig = this.avatars.get(s.seat);
      if (rig) {
        rig.head.getWorldPosition(this.projVec);
        this.projVec.y += rig.headCrownOffset;
      } else {
        const layout = REL_SEAT_LAYOUT[rel];
        // Realistic 1:7.5 seated adult crown + 5cm clearance (~1.43m)
        this.projVec.set(layout.pos[0], 1.43, layout.pos[2]);
      }

      this.projVec.project(this.camera);
      const inFront = this.projVec.z >= -1 && this.projVec.z <= 1;
      const rawSx = (this.projVec.x * 0.5 + 0.5) * w;
      const rawSy = (-this.projVec.y * 0.5 + 0.5) * h;
      const inBounds = rawSx >= -90 && rawSx <= w + 90 && rawSy >= -60 && rawSy <= h + 90;

      // Clamp safely inside screen margins so nameplates sit cleanly above hair without clipping
      const clampedX = THREE.MathUtils.clamp(rawSx, 76, Math.max(76, w - 76));
      const clampedY = THREE.MathUtils.clamp(rawSy, 54, Math.max(54, h * 0.62));

      results.push({
        seatIndex: s.seat,
        x: Math.round(clampedX),
        y: Math.round(clampedY),
        visible: inFront && inBounds,
      });
    }

    return results;
  }

  private applyResponsiveCameraFraming(w: number, h: number): void {
    const aspect = w / Math.max(1, h);
    this.camera.aspect = aspect;
    if (aspect < 0.85) {
      // Mobile portrait: widen FOV & pull back slightly so tabletop cards + across coworker both read clearly
      this.camera.fov = 64;
      this.portraitRadiusOffset = 0.24;
    } else {
      // Guarantee ~98°+ horizontal FOV across 16:9 / 16:10 / 4:3 so Left, Across, Right coworkers + Tabletop fill frame
      const minVerticalFov = THREE.MathUtils.radToDeg(2 * Math.atan(1.16 / aspect));
      this.camera.fov = THREE.MathUtils.clamp(Math.max(54, minVerticalFov), 54, 65);
      this.portraitRadiusOffset = 0;
    }
    this.camera.updateProjectionMatrix();
  }

  public resize(): void {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;
    this.applyResponsiveCameraFraming(w, h);
    this.renderer.setPixelRatio(this.isSoftWebGL ? 1 : Math.min(window.devicePixelRatio, 1.75));
    this.renderer.setSize(w, h);
    this.postPipeline?.setSize(w, h);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    if (this.softTimerId !== null) {
      window.clearTimeout(this.softTimerId);
      this.softTimerId = null;
    }

    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.onPointerDown);
    el.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('mousemove', this.onMouseMoveFallback);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    window.removeEventListener('resize', this.onResize);

    this.poseCallback = null;
    this.activePointers.clear();
    this.remotePoses.clear();
    this.motionSamples = [];
    this.disposeObjectTree(this.scene, true);

    for (const rw of this.rainyWindowHandles) {
      rw.dispose();
    }
    this.rainyWindowHandles = [];

    if (this.dustPoints) {
      this.dustPoints.geometry.dispose();
      (this.dustPoints.material as THREE.Material).dispose();
      this.dustPoints = null;
    }
    if (this.lampBulbHaloMat) {
      this.lampBulbHaloMat.dispose();
    }

    for (const tex of this.ownedTextures) {
      tex.dispose();
    }
    this.ownedTextures = [];
    this.monitorScreens = [];
    this.clockCanvas = null;
    this.clockCtx = null;
    this.clockTex = null;
    this.targetPlaqueCanvas = null;
    this.targetPlaqueCtx = null;
    this.targetPlaqueTex = null;
    this.rainTexture = null;
    this.cardFaceTextures.clear();
    this.diceFaceTextures = [];
    for (const mat of this.diceMaterials) {
      mat.dispose();
    }
    this.diceMaterials = [];
    this.sharedCardGeo.dispose();
    this.sharedDiceGeo.dispose();
    this.sharedCardBackMat.dispose();
    this.sharedCardEdgeMat.dispose();
    this.latestCardEdgeMat.dispose();
    this.sharedSparkGeo.dispose();
    this.sharedStareRingGeo.dispose();

    this.avatars.clear();
    this.loadingKeys.clear();
    this.glbCache.clear();
    this.animatedCards = [];
    this.diceCups.clear();
    this.serverLeds = [];
    this.roofBeacons = [];

    this.volumetricCone?.dispose();
    this.volumetricCone = null;
    this.postPipeline?.dispose();
    this.postPipeline = null;
    this.iblTexture?.dispose();
    this.iblTexture = null;
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // =========================================================================
  // Head-Look Aiming, Nod/Shake Recognizer & Gaze-Lock Helpers
  // =========================================================================

  private getSeatWorldCoords(seatIdx: number): [number, number] {
    const rel = (seatIdx - this.mySeat + 4) % 4;
    if (rel === 0) {
      return [0, 1.20];
    }
    const rig = this.avatars.get(seatIdx);
    if (rig) {
      return [rig.basePos.x, rig.basePos.z];
    }
    const layout = REL_SEAT_LAYOUT[rel];
    return layout ? [layout.pos[0], layout.pos[2]] : [0, 0];
  }

  private computeSeatToSeatRelYaw(fromSeat: number, toSeat: number): number {
    if (fromSeat === toSeat) return 0;
    const [x1, z1] = this.getSeatWorldCoords(fromSeat);
    const [x2, z2] = this.getSeatWorldCoords(toSeat);
    const fromRel = (fromSeat - this.mySeat + 4) % 4;
    const rig = this.avatars.get(fromSeat);
    const baseRotY = rig ? rig.baseRotY : (REL_SEAT_LAYOUT[fromRel]?.rotY ?? Math.PI);
    const worldAngle = Math.atan2(x2 - x1, z2 - z1);
    return THREE.MathUtils.clamp(normalizeAngle(worldAngle - baseRotY), -1.35, 1.35);
  }

  private pickDefaultOpponentSeat(): number | null {
    if (!this.state) return null;
    if (this.state.turnSeat !== this.mySeat) {
      const turnS = this.state.seats.find((s) => s.seat === this.state?.turnSeat && s.alive);
      if (turnS) return turnS.seat;
    }
    for (const rel of [2, 1, 3]) {
      const cand = this.state.seats.find((s) => (s.seat - this.mySeat + 4) % 4 === rel && s.alive);
      if (cand) return cand.seat;
    }
    return null;
  }

  private resolveLookAtSeatFromPointer(nx: number, ny: number): number | null {
    if (!this.state || ny <= -0.55) {
      return null;
    }
    const targetRel = nx < -0.22 ? 1 : nx > 0.22 ? 3 : 2;
    const seatObj = this.state.seats.find((s) => (s.seat - this.mySeat + 4) % 4 === targetRel);
    if (!seatObj || !seatObj.alive) {
      return null;
    }
    return seatObj.seat;
  }

  private updateLocalAimFromClientPoint(clientX: number, clientY: number, dx: number, dy: number): void {
    const rect = this.container.getBoundingClientRect();
    const w = rect.width || window.innerWidth || 1;
    const h = rect.height || window.innerHeight || 1;
    const left = rect.width > 0 ? rect.left : 0;
    const top = rect.height > 0 ? rect.top : 0;

    const nx = THREE.MathUtils.clamp(((clientX - left) / w) * 2 - 1, -1, 1);
    const ny = THREE.MathUtils.clamp(-(((clientY - top) / h) * 2 - 1), -1, 1);

    this.localTargetYaw = THREE.MathUtils.clamp(-nx * 1.25, -1.35, 1.35);
    this.localTargetPitch = THREE.MathUtils.clamp(ny >= 0 ? ny * 0.55 : ny * 0.65, -0.65, 0.55);
    this.localLookAtSeat = this.resolveLookAtSeatFromPointer(nx, ny);

    this.recordMotionForGestureRecognizer(dx, dy);
    this.emitLocalPose(false, 'none');
  }

  private recordMotionForGestureRecognizer(dx: number, dy: number): void {
    if (dx === 0 && dy === 0) return;
    const nowMs = performance.now();
    this.motionSamples.push({ t: nowMs, dx, dy });

    const cutoff = nowMs - GESTURE_WINDOW_MS;
    while (this.motionSamples.length > 0 && this.motionSamples[0].t < cutoff) {
      this.motionSamples.shift();
    }

    if (nowMs - this.lastAutoGestureAt < GESTURE_COOLDOWN_MS || this.motionSamples.length < 3) {
      return;
    }

    let sumAbsDx = 0;
    let sumAbsDy = 0;
    let flipsX = 0;
    let flipsY = 0;
    let signX = 0;
    let signY = 0;
    let pendingX = 0;
    let pendingY = 0;

    for (const s of this.motionSamples) {
      sumAbsDx += Math.abs(s.dx);
      sumAbsDy += Math.abs(s.dy);

      if (signX === 0) {
        pendingX += s.dx;
        if (Math.abs(pendingX) >= 4) {
          signX = pendingX > 0 ? 1 : -1;
          pendingX = 0;
        }
      } else if (s.dx * signX > 0) {
        pendingX = 0;
      } else if (s.dx * signX < 0) {
        pendingX += s.dx;
        if (Math.abs(pendingX) >= 5) {
          flipsX++;
          signX = -signX;
          pendingX = 0;
        }
      }

      if (signY === 0) {
        pendingY += s.dy;
        if (Math.abs(pendingY) >= 4) {
          signY = pendingY > 0 ? 1 : -1;
          pendingY = 0;
        }
      } else if (s.dy * signY > 0) {
        pendingY = 0;
      } else if (s.dy * signY < 0) {
        pendingY += s.dy;
        if (Math.abs(pendingY) >= 5) {
          flipsY++;
          signY = -signY;
          pendingY = 0;
        }
      }
    }

    if (flipsY >= 3 && sumAbsDy >= 75 && sumAbsDy > sumAbsDx * 1.35) {
      this.lastAutoGestureAt = nowMs;
      this.motionSamples = [];
      this.triggerLocalGesture('nod', this.localLookAtSeat);
    } else if (flipsX >= 3 && sumAbsDx >= 85 && sumAbsDx > sumAbsDy * 1.35) {
      this.lastAutoGestureAt = nowMs;
      this.motionSamples = [];
      this.triggerLocalGesture('shake', this.localLookAtSeat);
    }
  }

  private emitLocalPose(forceImmediate: boolean, gesture: PoseGesture): void {
    if (!this.poseCallback) return;
    const nowMs = performance.now();

    const yaw = Number(THREE.MathUtils.clamp(this.localTargetYaw, -1.35, 1.35).toFixed(4));
    const pitch = Number(THREE.MathUtils.clamp(this.localTargetPitch, -0.65, 0.55).toFixed(4));
    const lean = Number(THREE.MathUtils.clamp(this.localTargetLean, -0.25, 0.45).toFixed(4));
    const lookAtSeat = this.localLookAtSeat;

    if (!forceImmediate && gesture === 'none') {
      const changed =
        Math.abs(yaw - this.lastSentYaw) > POSE_DELTA_THRESHOLD ||
        Math.abs(pitch - this.lastSentPitch) > POSE_DELTA_THRESHOLD ||
        lookAtSeat !== this.lastSentLookAtSeat;
      if (!changed) {
        return;
      }
      if (nowMs - this.lastPoseSentAt < POSE_EMIT_INTERVAL_MS) {
        this.poseDirty = true;
        return;
      }
    }

    this.poseDirty = false;
    this.lastPoseSentAt = nowMs;
    this.lastSentYaw = yaw;
    this.lastSentPitch = pitch;
    this.lastSentLookAtSeat = lookAtSeat;

    this.poseCallback({
      yaw,
      pitch,
      lean,
      gesture,
      lookAtSeat,
    });
  }

  // =========================================================================
  // PBR Texture Loading (`THREE.NoColorSpace` Law) & High-Craft 512x768 Cards
  // =========================================================================

  private registerTexture<T extends THREE.Texture>(tex: T): T {
    this.ownedTextures.push(tex);
    return tex;
  }

  /**
   * Loads a PBR texture safely with strict EvoLink colorSpace enforcement:
   * - Albedo / BaseColor -> `THREE.SRGBColorSpace`
   * - Normal / Roughness -> `THREE.NoColorSpace` (linear data!)
   * Degrades gracefully on rapid mount/unmount without throwing.
   */
  private loadPbrTexture(
    url: string,
    isSRGB: boolean,
    repeatX: number,
    repeatY: number,
    onApplied?: (tex: THREE.Texture) => void,
  ): void {
    try {
      const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 1);
      this.textureLoader.load(
        url,
        (tex) => {
          if (this.disposed) {
            tex.dispose();
            return;
          }
          this.registerTexture(tex);
          tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          tex.repeat.set(repeatX, repeatY);
          tex.anisotropy = maxAniso;
          if (this.isSoftWebGL) {
            tex.generateMipmaps = false;
            tex.minFilter = THREE.LinearFilter;
          }
          tex.needsUpdate = true;
          onApplied?.(tex);
        },
        undefined,
        () => {
          // Graceful fallback to procedural texture if network asset is unavailable
        },
      );
    } catch {
      // Ignore synchronous loader errors in headless/disposed environments
    }
  }

  private initSharedTextures(): void {
    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 1);

    // 1. Luxury Gilded Noir Card Back (512x768) + Async `/textures/cards/card_back.jpg` Composite
    const backCanvas = document.createElement('canvas');
    backCanvas.width = 512;
    backCanvas.height = 768;
    this.drawCardBackCanvas(backCanvas, null);

    this.cardBackTex = this.registerTexture(new THREE.CanvasTexture(backCanvas));
    this.cardBackTex.colorSpace = THREE.SRGBColorSpace;
    this.cardBackTex.anisotropy = maxAniso;
    if (this.isSoftWebGL) {
      this.cardBackTex.generateMipmaps = false;
      this.cardBackTex.minFilter = THREE.LinearFilter;
    }

    this.sharedCardBackMat = new THREE.MeshStandardMaterial({
      map: this.cardBackTex,
      color: '#e5d7bf',
      roughness: 0.82,
      metalness: 0.02,
    });

    this.preloadImage('/textures/cards/card_back.jpg', (img) => {
      if (this.disposed) return;
      this.drawCardBackCanvas(backCanvas, img);
      this.cardBackTex.needsUpdate = true;
    });

    // 2. Preload all 7 High-Craft Illustrated 512x768 3D Card Face Textures
    for (const cardType of ALL_CARD_TYPES) {
      this.getCardFaceTexture(cardType);
    }

    // 3. Crisp 1..6 dice pip textures
    const pipLayouts: Record<number, Array<[number, number]>> = {
      1: [[0.5, 0.5]],
      2: [[0.27, 0.27], [0.73, 0.73]],
      3: [[0.26, 0.26], [0.5, 0.5], [0.74, 0.74]],
      4: [[0.27, 0.27], [0.73, 0.27], [0.27, 0.73], [0.73, 0.73]],
      5: [[0.26, 0.26], [0.74, 0.26], [0.5, 0.5], [0.26, 0.74], [0.74, 0.74]],
      6: [[0.27, 0.23], [0.73, 0.23], [0.27, 0.5], [0.73, 0.5], [0.27, 0.77], [0.73, 0.77]],
    };

    for (let face = 1; face <= 6; face++) {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#f4f1ea';
        ctx.fillRect(0, 0, 128, 128);
        ctx.strokeStyle = '#d6cfc2';
        ctx.lineWidth = 8;
        ctx.strokeRect(4, 4, 120, 120);

        const isAce = face === 1;
        ctx.fillStyle = isAce ? '#dc2626' : '#111827';
        const r = isAce ? 18 : 11.5;
        for (const [px, py] of pipLayouts[face]) {
          ctx.beginPath();
          ctx.arc(px * 128, py * 128, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      const tex = this.registerTexture(new THREE.CanvasTexture(c));
      tex.colorSpace = THREE.SRGBColorSpace;
      this.diceFaceTextures.push(tex);
    }

    const boxFaceOrder = [3, 4, 1, 6, 2, 5];
    this.diceMaterials = boxFaceOrder.map(
      (faceNum) =>
        new THREE.MeshStandardMaterial({
          map: this.diceFaceTextures[faceNum - 1],
          roughness: 0.28,
          metalness: 0.05,
        }),
    );

    // 4. Shared breathable dark woven mesh texture for ergonomic office chairs
    const meshCanvas = document.createElement('canvas');
    meshCanvas.width = 64;
    meshCanvas.height = 64;
    const mctx = meshCanvas.getContext('2d');
    if (mctx) {
      mctx.fillStyle = '#181e2b';
      mctx.fillRect(0, 0, 64, 64);
      mctx.fillStyle = '#0f141f';
      for (let y = 0; y < 64; y += 8) {
        for (let x = 0; x < 64; x += 8) {
          mctx.fillRect(x + ((y / 8) % 2) * 3, y, 4, 4);
        }
      }
    }
    this.chairMeshTex = this.registerTexture(new THREE.CanvasTexture(meshCanvas));
    this.chairMeshTex.wrapS = THREE.RepeatWrapping;
    this.chairMeshTex.wrapT = THREE.RepeatWrapping;
    this.chairMeshTex.repeat.set(7, 9);
    this.chairMeshTex.colorSpace = THREE.SRGBColorSpace;
  }

  private preloadImage(url: string, onReady: (img: HTMLImageElement) => void): void {
    if (typeof Image === 'undefined') return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!this.disposed && img.naturalWidth > 0) {
        onReady(img);
      }
    };
    img.onerror = () => {
      // Keep crisp procedural fallback if asset fails to load
    };
    img.src = url;
  }

  private drawCardBackCanvas(canvas: HTMLCanvasElement, artImg: HTMLImageElement | null): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = 512;
    const H = 768;

    ctx.fillStyle = '#0c1018';
    ctx.fillRect(0, 0, W, H);

    if (artImg) {
      ctx.drawImage(artImg, 14, 14, W - 28, H - 28);
    } else {
      // Procedural gilded art-deco hourglass fallback while image streams in
      const bgGrad = ctx.createRadialGradient(W * 0.5, H * 0.5, 40, W * 0.5, H * 0.5, 420);
      bgGrad.addColorStop(0, '#1e2638');
      bgGrad.addColorStop(1, '#0b0f18');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(14, 14, W - 28, H - 28);

      ctx.strokeStyle = 'rgba(212, 163, 89, 0.32)';
      ctx.lineWidth = 2;
      for (let r = 60; r <= 240; r += 36) {
        ctx.beginPath();
        ctx.arc(W * 0.5, H * 0.5, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = '#e5c17b';
      ctx.font = '900 64px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('02:47', W * 0.5, H * 0.5);
    }

    // Luxury double gilded brass foil border so face-down cards read crisply on dark leather
    ctx.strokeStyle = '#d4a359';
    ctx.lineWidth = 10;
    drawRoundedRectPath(ctx, 12, 12, W - 24, H - 24, 24);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(254, 240, 188, 0.65)';
    ctx.lineWidth = 2.5;
    drawRoundedRectPath(ctx, 24, 24, W - 48, H - 48, 16);
    ctx.stroke();
  }

  private drawCardFaceCanvas(
    canvas: HTMLCanvasElement,
    card: CardType,
    artImg: HTMLImageElement | null,
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const spec = CARD_VISUAL_SPECS[card] ?? CARD_VISUAL_SPECS.PRD;
    const W = 512;
    const H = 768;

    // 1. Base obsidian card stock & color-coded outer glow border
    ctx.fillStyle = '#090c14';
    ctx.fillRect(0, 0, W, H);

    // 2. Central Illustration Window (full-bleed noir artwork or crisp vector emblem fallback)
    ctx.save();
    drawRoundedRectPath(ctx, 18, 18, W - 36, H - 36, 24);
    ctx.clip();

    if (artImg) {
      ctx.drawImage(artImg, 16, 16, W - 32, H - 32);
      // Subtle top & bottom gradient vignette so poker corner badges & title band pop at 100% contrast
      const topGrad = ctx.createLinearGradient(0, 0, 0, 175);
      topGrad.addColorStop(0, 'rgba(6, 9, 15, 0.72)');
      topGrad.addColorStop(1, 'rgba(6, 9, 15, 0.0)');
      ctx.fillStyle = topGrad;
      ctx.fillRect(0, 0, W, 175);

      const botGrad = ctx.createLinearGradient(0, H - 250, 0, H);
      botGrad.addColorStop(0, 'rgba(6, 9, 15, 0.0)');
      botGrad.addColorStop(0.45, 'rgba(6, 9, 15, 0.78)');
      botGrad.addColorStop(1, 'rgba(6, 9, 15, 0.92)');
      ctx.fillStyle = botGrad;
      ctx.fillRect(0, H - 250, W, 250);
    } else {
      const grad = ctx.createRadialGradient(W * 0.5, H * 0.44, 30, W * 0.5, H * 0.44, 360);
      grad.addColorStop(0, spec.accent);
      grad.addColorStop(0.45, spec.bgDark);
      grad.addColorStop(1, '#080b12');
      ctx.fillStyle = grad;
      ctx.fillRect(18, 18, W - 36, H - 36);

      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.font = '900 180px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(spec.suitGlyph, W * 0.5, H * 0.42);
    }
    ctx.restore();

    // 3. Unmistakable Glowing Color-Coded Outer Frame
    ctx.save();
    ctx.shadowColor = spec.accent;
    ctx.shadowBlur = 16;
    ctx.strokeStyle = spec.accent;
    ctx.lineWidth = 13;
    drawRoundedRectPath(ctx, 14, 14, W - 28, H - 28, 26);
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = spec.glow;
    ctx.lineWidth = 3;
    drawRoundedRectPath(ctx, 23, 23, W - 46, H - 46, 20);
    ctx.stroke();

    // 4. Top-Left High-Contrast Poker Index Pill (readable even when fanned!)
    const pillW = spec.badge.length >= 5 ? 188 : spec.badge.length === 4 ? 164 : 144;
    const pillH = 84;
    ctx.save();
    ctx.fillStyle = spec.accent;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
    ctx.shadowBlur = 10;
    drawRoundedRectPath(ctx, 32, 32, pillW, pillH, 16);
    ctx.fill();
    ctx.strokeStyle = spec.glow;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = spec.badgeTextCol;
    ctx.font = '900 46px "Inter", "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(spec.badge, 32 + pillW * 0.5, 32 + pillH * 0.53);

    // Top-Right Suit Medallion
    ctx.save();
    ctx.fillStyle = 'rgba(10, 14, 23, 0.85)';
    ctx.beginPath();
    ctx.arc(W - 68, 72, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = spec.glow;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = spec.glow;
    ctx.font = '900 36px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(spec.suitGlyph, W - 68, 74);
    ctx.restore();

    // 5. Bold High-Contrast Title Band across Lower Third (`需求文档` / `排期死线` / `深夜周报` / etc.)
    const bandY = 548;
    const bandH = 114;
    ctx.save();
    ctx.fillStyle = 'rgba(8, 11, 19, 0.88)';
    drawRoundedRectPath(ctx, 34, bandY, W - 68, bandH, 16);
    ctx.fill();
    ctx.strokeStyle = spec.accent;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#fffbeb';
    ctx.font = '900 56px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(spec.titleZh, W * 0.5, bandY + 46);

    ctx.fillStyle = spec.glow;
    ctx.font = '800 22px monospace';
    ctx.fillText(`${spec.suitGlyph} ${spec.badge} · ${spec.subEn} ${spec.suitGlyph}`, W * 0.5, bandY + 91);

    // 6. Bottom-Right Mirrored Corner Index Pill
    const botPillW = spec.badge.length >= 5 ? 148 : 118;
    const botPillH = 54;
    ctx.save();
    ctx.fillStyle = spec.accent;
    drawRoundedRectPath(ctx, W - 34 - botPillW, H - 32 - botPillH, botPillW, botPillH, 12);
    ctx.fill();
    ctx.fillStyle = spec.badgeTextCol;
    ctx.font = '900 30px "Inter", "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(spec.badge, W - 34 - botPillW * 0.5, H - 32 - botPillH * 0.48);
    ctx.restore();
  }

  private getCardFaceTexture(card: CardType): THREE.CanvasTexture {
    const existing = this.cardFaceTextures.get(card);
    if (existing) return existing;

    const spec = CARD_VISUAL_SPECS[card] ?? CARD_VISUAL_SPECS.PRD;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 768;
    this.drawCardFaceCanvas(canvas, card, null);

    const tex = this.registerTexture(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 1);
    if (this.isSoftWebGL) {
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
    }
    this.cardFaceTextures.set(card, tex);

    this.preloadImage(spec.artUrl, (img) => {
      if (this.disposed) return;
      this.drawCardFaceCanvas(canvas, card, img);
      tex.needsUpdate = true;
    });

    return tex;
  }

  private initLiveMonitorScreens(): void {
    const kinds: MonitorScreenKind[] = [
      'CODE_STREAM',
      'IM_FLOOD',
      'P0_ALERT',
      'TERMINAL_PANIC',
      'OKR_SHEET',
      'CRASH_DUMP',
    ];
    for (const kind of kinds) {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 160;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      const tex = this.registerTexture(new THREE.CanvasTexture(canvas));
      tex.colorSpace = THREE.SRGBColorSpace;
      const entry: LiveMonitorScreen = { kind, canvas, ctx, tex };
      this.monitorScreens.push(entry);
      this.drawMonitorScreen(entry, 0);
    }
  }

  private drawMonitorScreen(screen: LiveMonitorScreen, tick: number): void {
    const { ctx, kind } = screen;
    const w = 256;
    const h = 160;

    if (kind === 'CODE_STREAM') {
      ctx.fillStyle = '#0b1019';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#131b2b';
      ctx.fillRect(0, 0, 34, h);
      ctx.fillRect(34, 0, w - 34, 16);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(34, 0, 68, 2);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '9px monospace';
      ctx.fillText('hotfix_p0.ts', 40, 11);

      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = i === tick % 8 ? '#38bdf8' : '#334155';
        ctx.fillRect(6, 22 + i * 15, 20 - (i % 3) * 4, 4);
      }

      const activeRow = (tick * 2) % 9;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.11)';
      ctx.fillRect(34, 20 + activeRow * 14, w - 54, 13);

      ctx.font = '9.5px monospace';
      for (let row = 0; row < 9; row++) {
        const item = CODE_SNIPPETS[(row + tick) % CODE_SNIPPETS.length];
        const y = 30 + row * 14;
        ctx.fillStyle = '#475569';
        ctx.fillText(String(((row + tick) % 99) + 120), 37, y);
        ctx.fillStyle = item.color;
        ctx.fillText(item.text.slice(0, 28), 58 + item.indent * 8, y);
      }

      if (tick % 2 === 0) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(195, 21 + activeRow * 14, 5, 10);
      }

      ctx.fillStyle = '#0f1624';
      ctx.fillRect(w - 18, 18, 16, h - 20);
      for (let m = 0; m < 22; m++) {
        ctx.fillStyle = (m + tick) % 5 === 0 ? '#c084fc' : '#334155';
        ctx.fillRect(w - 16, 22 + m * 6, 6 + ((m * 7) % 8), 3);
      }
      return;
    }

    if (kind === 'IM_FLOOD') {
      ctx.fillStyle = '#101521';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#182032';
      ctx.fillRect(0, 0, 66, h);

      const pulseRed = tick % 2 === 0;
      for (let c = 0; c < 5; c++) {
        const cy = 18 + c * 28;
        ctx.fillStyle = c === 0 ? '#23304a' : '#1b2438';
        ctx.fillRect(4, cy, 58, 22);
        ctx.fillStyle = '#cbd5e1';
        ctx.font = 'bold 8px sans-serif';
        ctx.fillText(c === 0 ? 'P0事故应急' : c === 1 ? '通宵发版群' : `研发${c}组`, 7, cy + 14);
        if (c < 3) {
          ctx.fillStyle = pulseRed && c === 0 ? '#ff2a2a' : '#dc2626';
          ctx.fillRect(43, cy + 4, 17, 12);
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 7px monospace';
          ctx.fillText('99+', 45, cy + 13);
        }
      }

      ctx.fillStyle = pulseRed ? '#b91c1c' : '#7f1d1d';
      ctx.fillRect(66, 0, w - 66, 20);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 10px sans-serif';
      ctx.fillText('@ALL 99+ 未读 · 线上紧急故障群', 72, 14);

      for (let i = 0; i < 4; i++) {
        const msg = IM_MESSAGES[(i + tick) % IM_MESSAGES.length];
        const by = 26 + i * 32;
        ctx.fillStyle = msg.urgent ? 'rgba(220, 38, 38, 0.25)' : '#1e293b';
        ctx.fillRect(72, by, w - 80, 27);
        if (msg.urgent) {
          ctx.fillStyle = '#ef4444';
          ctx.fillRect(72, by, 3, 27);
        }
        ctx.fillStyle = msg.urgent ? '#fca5a5' : '#38bdf8';
        ctx.font = 'bold 8.5px sans-serif';
        ctx.fillText(msg.sender, 79, by + 10);
        ctx.fillStyle = '#f1f5f9';
        ctx.font = '8.5px sans-serif';
        ctx.fillText(msg.text.slice(0, 20), 79, by + 22);
      }
      return;
    }

    if (kind === 'P0_ALERT') {
      ctx.fillStyle = '#11090d';
      ctx.fillRect(0, 0, w, h);

      const flash = tick % 2 === 0;
      ctx.fillStyle = flash ? '#dc2626' : '#7f1d1d';
      ctx.fillRect(0, 0, w, 24);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px monospace';
      ctx.fillText('! CRITICAL P0 ALERT · HTTP 502 !', 10, 16);

      ctx.fillStyle = '#1f1016';
      ctx.fillRect(8, 30, 116, 30);
      ctx.fillRect(132, 30, 116, 30);
      ctx.fillStyle = '#f87171';
      ctx.font = 'bold 14px monospace';
      ctx.fillText(`CPU ${96 + (tick % 4)}%`, 14, 50);
      ctx.fillStyle = '#fb923c';
      ctx.fillText(`502 ${12 + (tick % 7)}.4k`, 138, 50);

      ctx.fillStyle = '#160c11';
      ctx.fillRect(8, 66, w - 16, 86);
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.18)';
      ctx.lineWidth = 1;
      for (let gy = 80; gy < 148; gy += 18) {
        ctx.beginPath();
        ctx.moveTo(8, gy);
        ctx.lineTo(w - 8, gy);
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.moveTo(10, 146);
      for (let i = 0; i <= 22; i++) {
        const px = 10 + (i / 22) * (w - 20);
        const spike = ((i + tick) * 37) % 100;
        const high = i > 11 ? 52 + (spike % 34) : 16 + (spike % 24);
        const py = 148 - high;
        ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2.4;
      ctx.stroke();

      ctx.lineTo(w - 10, 148);
      ctx.lineTo(10, 148);
      ctx.closePath();
      ctx.fillStyle = 'rgba(239, 68, 68, 0.26)';
      ctx.fill();
      return;
    }

    if (kind === 'TERMINAL_PANIC') {
      ctx.fillStyle = '#06090e';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, 0, w, 15);
      ctx.fillStyle = '#ef4444';
      ctx.fillText('●', 6, 11);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = 'bold 8.5px monospace';
      ctx.fillText('kubectl logs -f deploy/prod-api --tail=200', 18, 11);

      ctx.font = '8.5px monospace';
      for (let r = 0; r < 9; r++) {
        const entry = TERMINAL_LOGS[(r + tick) % TERMINAL_LOGS.length];
        const y = 28 + r * 14;
        ctx.fillStyle = entry.color;
        ctx.fillText(`${entry.tag} ${entry.msg.slice(0, 31)}`, 6, y);
      }
      if (tick % 2 === 0) {
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(6, 148, 56, 7);
      }
      return;
    }

    if (kind === 'OKR_SHEET') {
      ctx.fillStyle = '#081310';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#065f46';
      ctx.fillRect(0, 0, w, 18);
      ctx.fillStyle = '#ecfdf5';
      ctx.font = 'bold 9.5px sans-serif';
      ctx.fillText('Q4 核心 OKR 冲刺进度表 (凌晨督办)', 8, 13);

      const activeR = tick % 6;
      const activeC = (tick * 2) % 3;
      for (let r = 0; r < 6; r++) {
        const ry = 23 + r * 22;
        ctx.strokeStyle = '#134e4a';
        ctx.strokeRect(6, ry, w - 12, 19);

        if (r === activeR) {
          ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
          ctx.fillRect(8 + activeC * 60, ry + 1, 58, 17);
        }

        ctx.fillStyle = '#a7f3d0';
        ctx.font = '8.5px monospace';
        ctx.fillText(`KR-${r + 1}`, 12, ry + 13);

        ctx.fillStyle = '#0f2922';
        ctx.fillRect(52, ry + 5, 112, 9);
        const pct = ((r * 19 + tick * 7) % 65) + 12;
        ctx.fillStyle = pct < 40 ? '#f59e0b' : '#10b981';
        ctx.fillRect(52, ry + 5, (112 * pct) / 100, 9);

        const overdue = (r + tick) % 2 === 0;
        ctx.fillStyle = overdue ? '#dc2626' : '#d97706';
        ctx.fillRect(174, ry + 3, 70, 13);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 8px monospace';
        ctx.fillText(overdue ? 'OVERDUE!' : 'AT RISK', 182, ry + 12);
      }
      return;
    }

    // CRASH_DUMP
    const isRedFlicker = tick % 3 === 0;
    ctx.fillStyle = isRedFlicker ? '#450a0a' : '#0b245b';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px monospace';
    ctx.fillText(':(', 16, 36);
    ctx.font = 'bold 10px monospace';
    ctx.fillText('KERNEL_PANIC_AT_02_47_DDL', 16, 56);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '8px monospace';
    for (let i = 0; i < 5; i++) {
      const addr = (0x8042a000 + ((i * 4096 + tick * 257) % 0xffff)).toString(16).toUpperCase();
      ctx.fillText(`0x${addr}: DEADBEEF 00000502 FAULT_P0`, 16, 76 + i * 14);
    }
    const barY = (tick * 29) % (h - 10);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.fillRect(0, barY, w, 6);
  }

  private createTableWoodFallbackTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d');
    if (ctx) {
      const plankTones = ['#3d2619', '#352015', '#442b1c', '#331f14', '#3f281a', '#382216'];
      const plankH = 512 / plankTones.length;
      plankTones.forEach((tone, idx) => {
        ctx.fillStyle = tone;
        ctx.fillRect(0, idx * plankH, 512, plankH + 1);
        ctx.fillStyle = 'rgba(12, 7, 4, 0.55)';
        ctx.fillRect(0, idx * plankH, 512, 2);
      });

      for (let i = 0; i < 120; i++) {
        const y = (i / 120) * 512;
        ctx.strokeStyle = i % 3 === 0 ? 'rgba(18, 10, 6, 0.30)' : 'rgba(225, 180, 135, 0.055)';
        ctx.lineWidth = 1.2 + (i % 3) * 0.7;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(
          160,
          y + Math.sin(i * 0.8) * 10,
          350,
          y - Math.cos(i * 0.6) * 10,
          512,
          y + Math.sin(i) * 4,
        );
        ctx.stroke();
      }
    }
    const tex = this.registerTexture(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createLeatherMatOverlayTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 512, 512);

      // Gold saddle-stitch dashed perimeter thread over the PBR calfskin leather
      ctx.save();
      ctx.strokeStyle = 'rgba(232, 184, 102, 0.72)';
      ctx.lineWidth = 3;
      ctx.setLineDash([11, 7]);
      ctx.strokeRect(18, 18, 476, 476);
      ctx.restore();

      // Crisp brushed-gold corner L-brackets
      ctx.strokeStyle = 'rgba(245, 196, 108, 0.88)';
      ctx.lineWidth = 4.5;
      const b = 38;
      const len = 44;
      const corners: Array<[number, number, number, number]> = [
        [b, b, 1, 1],
        [512 - b, b, -1, 1],
        [b, 512 - b, 1, -1],
        [512 - b, 512 - b, -1, -1],
      ];
      for (const [cx, cy, dx, dy] of corners) {
        ctx.beginPath();
        ctx.moveTo(cx + dx * len, cy);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx, cy + dy * len);
        ctx.stroke();
      }

      // Center playfield zone ring & subtle gold-foil table emblem
      ctx.strokeStyle = 'rgba(217, 168, 84, 0.24)';
      ctx.lineWidth = 2;
      drawRoundedRectPath(ctx, 136, 136, 240, 240, 18);
      ctx.stroke();

      ctx.fillStyle = 'rgba(232, 184, 102, 0.17)';
      ctx.font = '800 20px "Noto Sans SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('今晚谁留 · ROOM 03', 256, 444);
    }
    const tex = this.registerTexture(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createLeatherFallbackTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#181e2a';
      ctx.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 600; i++) {
        const x = (i * 73) % 256;
        const y = (i * 137) % 256;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.08)';
        ctx.fillRect(x, y, 3, 3);
      }
    }
    const tex = this.registerTexture(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createCarpetTileTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (ctx) {
      const tiles = [
        ['#121928', '#162032'],
        ['#162032', '#101725'],
      ];
      for (let r = 0; r < 2; r++) {
        for (let col = 0; col < 2; col++) {
          ctx.fillStyle = tiles[r][col];
          ctx.fillRect(col * 128, r * 128, 128, 128);
          ctx.strokeStyle = 'rgba(148, 182, 230, 0.035)';
          ctx.lineWidth = 1;
          for (let k = 0; k < 128; k += 8) {
            ctx.beginPath();
            if ((r + col) % 2 === 0) {
              ctx.moveTo(col * 128, r * 128 + k);
              ctx.lineTo(col * 128 + 128, r * 128 + k);
            } else {
              ctx.moveTo(col * 128 + k, r * 128);
              ctx.lineTo(col * 128 + k, r * 128 + 128);
            }
            ctx.stroke();
          }
          ctx.strokeStyle = 'rgba(7, 11, 19, 0.85)';
          ctx.lineWidth = 2;
          ctx.strokeRect(col * 128, r * 128, 128, 128);
        }
      }
    }
    const tex = this.registerTexture(new THREE.CanvasTexture(c));
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(14, 14);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createAcousticCeilingTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#1d2a40';
      ctx.fillRect(0, 0, 256, 256);

      // Subtle mineral-fiber acoustic pinhole stipple
      for (let i = 0; i < 420; i++) {
        const x = (i * 59) % 256;
        const y = (i * 103) % 256;
        ctx.fillStyle = i % 3 === 0 ? 'rgba(10, 16, 28, 0.35)' : 'rgba(180, 208, 245, 0.05)';
        ctx.fillRect(x, y, 2, 2);
      }

      // Suspended T-bar metallic grid lines (2x2 tiles per 256px)
      ctx.strokeStyle = '#0f1726';
      ctx.lineWidth = 5;
      ctx.strokeRect(0, 0, 128, 128);
      ctx.strokeRect(128, 0, 128, 128);
      ctx.strokeRect(0, 128, 128, 128);
      ctx.strokeRect(128, 128, 128, 128);

      ctx.strokeStyle = 'rgba(120, 155, 200, 0.16)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(3, 3, 122, 122);
      ctx.strokeRect(131, 3, 122, 122);
      ctx.strokeRect(3, 131, 122, 122);
      ctx.strokeRect(131, 131, 122, 122);
    }
    const tex = this.registerTexture(new THREE.CanvasTexture(c));
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(12, 12);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createSoftRadialGlowTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
      grad.addColorStop(0, 'rgba(255, 224, 172, 0.95)');
      grad.addColorStop(0.28, 'rgba(255, 188, 108, 0.42)');
      grad.addColorStop(0.65, 'rgba(255, 168, 76, 0.09)');
      grad.addColorStop(1, 'rgba(255, 155, 60, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
    }
    const tex = this.registerTexture(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /**
   * Moody, desaturated cool cyan-slate & warm amber distant nocturnal city bokeh
   * (Replaces the old primary-color Atari rainbow rectangles!)
   */
  private createNocturnalCityBokehTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 512;
    const ctx = c.getContext('2d');
    if (ctx) {
      // Deep rainy midnight-slate to misty horizon sky gradient (never #000000!)
      const skyGrad = ctx.createLinearGradient(0, 0, 0, 512);
      skyGrad.addColorStop(0, '#0d1626');
      skyGrad.addColorStop(0.45, '#14233b');
      skyGrad.addColorStop(0.78, '#1d3252');
      skyGrad.addColorStop(1, '#16253d');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, 1024, 512);

      // Soft misty distant skyscraper silhouettes (soft atmospheric contrast)
      const silhouettes = [
        { x: 20, w: 88, h: 310, col: 'rgba(12, 21, 36, 0.85)' },
        { x: 118, w: 110, h: 375, col: 'rgba(14, 24, 40, 0.88)' },
        { x: 242, w: 78, h: 280, col: 'rgba(15, 26, 44, 0.82)' },
        { x: 335, w: 124, h: 345, col: 'rgba(11, 20, 34, 0.90)' },
        { x: 482, w: 96, h: 295, col: 'rgba(14, 24, 41, 0.84)' },
        { x: 598, w: 118, h: 390, col: 'rgba(12, 21, 35, 0.90)' },
        { x: 732, w: 86, h: 325, col: 'rgba(15, 25, 43, 0.85)' },
        { x: 830, w: 108, h: 360, col: 'rgba(12, 22, 37, 0.88)' },
        { x: 946, w: 72, h: 290, col: 'rgba(14, 24, 40, 0.82)' },
      ];
      for (const s of silhouettes) {
        ctx.fillStyle = s.col;
        ctx.fillRect(s.x, 512 - s.h, s.w, s.h);
      }

      // Out-of-focus soft radial bokeh orbs in desaturated cool cyan-slate & warm tungsten amber
      const bokehColors = [
        [120, 176, 218], // cool cyan-slate
        [146, 190, 224], // pale misty ice
        [92, 152, 202],  // deep slate teal
        [232, 172, 98],  // warm tungsten amber
        [218, 152, 82],  // muted gold-amber
      ];

      for (let i = 0; i < 135; i++) {
        const bx = ((i * 173 + 41) % 1000) + 12;
        const by = 145 + ((i * 97 + 29) % 330);
        const radius = 10 + ((i * 31) % 34);
        const rgb = bokehColors[(i * 7) % bokehColors.length];
        const alpha = 0.08 + ((i * 13) % 14) * 0.011;

        const g = ctx.createRadialGradient(bx, by, radius * 0.1, bx, by, radius);
        g.addColorStop(0, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(alpha * 1.35).toFixed(3)})`);
        g.addColorStop(0.62, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(alpha * 0.82).toFixed(3)})`);
        g.addColorStop(1, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Horizon atmospheric mist band tying bokeh together smoothly
      const mist = ctx.createLinearGradient(0, 220, 0, 512);
      mist.addColorStop(0, 'rgba(22, 38, 64, 0)');
      mist.addColorStop(0.6, 'rgba(26, 44, 72, 0.24)');
      mist.addColorStop(1, 'rgba(18, 30, 50, 0.48)');
      ctx.fillStyle = mist;
      ctx.fillRect(0, 220, 1024, 292);
    }
    const tex = this.registerTexture(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createPropagandaBannerTexture(zhText: string, enSub: string): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 1024, 256);
      grad.addColorStop(0, '#5e1114');
      grad.addColorStop(0.5, '#82181c');
      grad.addColorStop(1, '#590f12');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1024, 256);

      for (let x = 0; x < 1024; x += 64) {
        ctx.fillStyle = x % 128 === 0 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.03)';
        ctx.fillRect(x, 0, 32, 256);
      }

      ctx.strokeStyle = '#d4a359';
      ctx.lineWidth = 7;
      ctx.strokeRect(16, 16, 992, 224);
      ctx.strokeStyle = 'rgba(254, 243, 199, 0.4)';
      ctx.lineWidth = 2;
      ctx.strokeRect(28, 28, 968, 200);

      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.font = '900 58px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(zhText, 516, 112);

      ctx.fillStyle = '#fffbeb';
      ctx.fillText(zhText, 512, 108);

      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 25px monospace';
      ctx.fillText(enSub, 512, 186);
    }
    const tex = this.registerTexture(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createPillarPosterTexture(
    titleZh: string,
    linesZh: string[],
    footerEn: string,
    isHonorRoll: boolean,
  ): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 384;
    c.height = 512;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = isHonorRoll ? '#381014' : '#141e30';
      ctx.fillRect(0, 0, 384, 512);

      ctx.strokeStyle = isHonorRoll ? '#d4a359' : '#e11d48';
      ctx.lineWidth = 10;
      ctx.strokeRect(14, 14, 356, 484);

      ctx.fillStyle = isHonorRoll ? '#991b1b' : '#881337';
      ctx.fillRect(24, 24, 336, 96);
      ctx.fillStyle = '#fef3c7';
      ctx.font = '900 34px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(titleZh, 192, 72);

      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 25px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
      linesZh.forEach((ln, idx) => {
        ctx.fillText(ln, 192, 185 + idx * 66);
      });

      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 18px monospace';
      ctx.fillText(footerEn, 192, 452);
    }
    const tex = this.registerTexture(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private drawLedWallClock(colonOn: boolean): void {
    if (!this.clockCtx || !this.clockTex) return;
    const ctx = this.clockCtx;
    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#28354a';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, 504, 120);

    ctx.fillStyle = 'rgba(127, 29, 29, 0.22)';
    ctx.font = 'bold 62px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('88:88', 24, 66);

    ctx.shadowColor = '#ef4444';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#ff3b3b';
    ctx.font = 'bold 62px monospace';
    ctx.fillText(colonOn ? '02:47' : '02 47', 24, 66);

    ctx.font = 'bold 28px monospace';
    ctx.fillStyle = '#fda4af';
    ctx.fillText('· ROOM 03', 230, 68);
    ctx.shadowBlur = 0;

    this.clockTex.needsUpdate = true;
  }

  private createExitSignTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 96;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#063322';
      ctx.fillRect(0, 0, 256, 96);
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 6;
      ctx.strokeRect(6, 6, 244, 84);
      ctx.fillStyle = '#10b981';
      ctx.fillRect(14, 14, 228, 68);
      ctx.fillStyle = '#ecfdf5';
      ctx.font = '900 28px "Noto Sans SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('← 安全出口 EXIT', 128, 49);
    }
    const tex = this.registerTexture(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createStickyWarningTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#eab308';
      ctx.fillRect(0, 0, 256, 256);
      ctx.fillStyle = 'rgba(161, 98, 7, 0.25)';
      ctx.fillRect(0, 0, 256, 26);
      ctx.strokeStyle = 'rgba(120, 53, 15, 0.35)';
      ctx.lineWidth = 3;
      ctx.strokeRect(6, 6, 244, 244);

      ctx.fillStyle = '#1c1917';
      ctx.font = '900 34px "Noto Sans SC", "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('别信对面的话', 128, 104);

      ctx.fillStyle = '#991b1b';
      ctx.font = 'bold 26px monospace';
      ctx.fillText('TRUST NO ONE', 128, 166);
    }
    const tex = this.registerTexture(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createBadgeTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 192;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(0, 0, 128, 192);
      ctx.fillStyle = '#1d4ed8';
      ctx.fillRect(0, 0, 128, 42);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('STAFF PASS', 64, 27);
      ctx.fillStyle = '#334155';
      ctx.fillRect(34, 58, 60, 64);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 15px monospace';
      ctx.fillText('OT-0247', 64, 148);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(20, 162, 88, 14);
    }
    const tex = this.registerTexture(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createPrdSheetTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 320;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(0, 0, 256, 320);
      ctx.fillStyle = '#991b1b';
      ctx.font = 'bold 22px sans-serif';
      ctx.fillText('PRD v9_终版', 20, 42);
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 3;
      ctx.strokeRect(140, 18, 92, 34);
      ctx.font = 'bold 16px monospace';
      ctx.fillText('URGENT', 152, 40);
      ctx.fillStyle = '#334155';
      for (let i = 0; i < 14; i++) {
        ctx.fillRect(20, 68 + i * 16, 160 + ((i * 29) % 65), 6);
      }
    }
    const tex = this.registerTexture(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createRainGlassTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 256, 256);
      for (let i = 0; i < 75; i++) {
        const x = (i * 37) % 256;
        const y = (i * 71) % 256;
        const len = 14 + (i % 5) * 8;
        const g = ctx.createLinearGradient(x, y, x - 3, y + len);
        g.addColorStop(0, 'rgba(148, 197, 255, 0)');
        g.addColorStop(0.6, 'rgba(148, 197, 255, 0.16)');
        g.addColorStop(1, 'rgba(219, 234, 254, 0.30)');
        ctx.strokeStyle = g;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - 3, y + len);
        ctx.stroke();
      }
    }
    const tex = this.registerTexture(new THREE.CanvasTexture(c));
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 2);
    return tex;
  }

  // =========================================================================
  // 1. 2:47 AM Corporate Noir Architectural Environment (Teal & Amber GI)
  // =========================================================================

  private buildEnvironment(): void {
    // 1. Cool midnight-slate ambient sky bounce + warm umber floor bounce ("No black shadows, ever")
    this.scene.add(new THREE.HemisphereLight('#243b5e', '#1a130e', 0.68));

    // Cool nocturnal window rim & side Venetian-blind moonlight fills sculpting coworkers' silhouettes
    const windowMoonRim = new THREE.DirectionalLight('#4376b8', 0.72);
    windowMoonRim.position.set(0, 2.85, -6.2);
    this.scene.add(windowMoonRim);

    const leftSlateFill = new THREE.DirectionalLight('#2d5284', 0.38);
    leftSlateFill.position.set(-5.8, 2.35, -1.5);
    this.scene.add(leftSlateFill);

    const rightSlateFill = new THREE.DirectionalLight('#2d5284', 0.38);
    rightSlateFill.position.set(5.8, 2.35, -1.5);
    this.scene.add(rightSlateFill);

    // Warm walnut tabletop upward bounce light at (0, 0.92, 0) + subtle upper warm face fill
    const tableUpwardBounce = new THREE.PointLight('#ffae52', 3.4, 4.8, 1.45);
    tableUpwardBounce.position.set(0, 0.92, 0);
    this.scene.add(tableUpwardBounce);

    const faceWarmFill = new THREE.PointLight('#ffc478', 1.65, 4.0, 1.5);
    faceWarmFill.position.set(0, 1.28, 0.10);
    if (!this.isSoftWebGL) { this.scene.add(faceWarmFill); }

    // 2. Low-Hanging 2700K Tungsten Industrial Pendant Lamp (ceiling anchor at y = CEILING_Y = 3.65m)
    this.lampPivot.position.set(0, 3.65, 0);

    const canopyMat = new THREE.MeshStandardMaterial({
      color: '#161e2c',
      metalness: 0.72,
      roughness: 0.38,
    });
    const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.05, 16), canopyMat);
    canopy.position.y = -0.275;
    this.lampPivot.add(canopy);

    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.013, 0.013, 1.36, 10),
      new THREE.MeshStandardMaterial({ color: '#141923', roughness: 0.82, metalness: 0.3 }),
    );
    cord.position.y = -0.70;
    this.lampPivot.add(cord);

    // Industrial dark dome shade at world y ≈ 2.15m (local y = -1.44..-1.55)
    const brassSocket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048, 0.058, 0.09, 16),
      new THREE.MeshStandardMaterial({ color: '#9c7340', metalness: 0.85, roughness: 0.28 }),
    );
    brassSocket.position.y = -1.33;
    this.lampPivot.add(brassSocket);

    const outerShade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.36, 0.21, 32, 1, true),
      new THREE.MeshStandardMaterial({
        color: '#171f2e',
        metalness: 0.78,
        roughness: 0.34,
        side: THREE.FrontSide,
      }),
    );
    outerShade.position.y = -1.45;
    this.lampPivot.add(outerShade);

    const innerReflector = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.355, 0.206, 32, 1, true),
      new THREE.MeshStandardMaterial({
        color: '#a36830',
        emissive: '#ff9f43',
        emissiveIntensity: 0.55,
        metalness: 0.62,
        roughness: 0.32,
        side: THREE.BackSide,
      }),
    );
    innerReflector.position.y = -1.45;
    this.lampPivot.add(innerReflector);

    const shadeRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.011, 10, 32),
      new THREE.MeshStandardMaterial({ color: '#8a6638', metalness: 0.85, roughness: 0.28 }),
    );
    shadeRim.rotation.x = Math.PI / 2;
    shadeRim.position.y = -1.555;
    this.lampPivot.add(shadeRim);

    // Glowing 2700K warm amber filament bulb at local y = -1.51 (world y = 2.14m)
    this.lampTubeMat = new THREE.MeshStandardMaterial({
      color: '#ffd6a0',
      emissive: '#ffb86c',
      emissiveIntensity: 3.0,
      roughness: 0.15,
    });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.065, 16, 14), this.lampTubeMat);
    bulb.scale.set(0.88, 1.22, 0.88);
    bulb.position.y = -1.51;
    this.lampPivot.add(bulb);

    // Soft Gaussian Radial Bulb Halo Sprite (ZERO geometric edges on all GPUs & SwiftShader!)
    const softGlowTex = this.createSoftRadialGlowTexture();
    this.lampBulbHaloMat = new THREE.SpriteMaterial({
      map: softGlowTex,
      color: '#ffb86c',
      transparent: true,
      opacity: 0.38,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const bulbHaloSprite = new THREE.Sprite(this.lampBulbHaloMat);
    bulbHaloSprite.scale.set(1.15, 0.85, 1);
    bulbHaloSprite.position.set(0, -1.58, 0);
    this.lampPivot.add(bulbHaloSprite);

    this.lampSpot = new THREE.SpotLight('#ffb86c', 28, 12, Math.PI / 2.05, 0.76, 1.32);
    this.lampSpot.position.set(0, -1.51, 0);
    this.lampSpot.target.position.set(0, 0.72, 0);
    this.lampSpot.castShadow = !this.isSoftWebGL;
    this.lampSpot.shadow.mapSize.set(1024, 1024);
    this.lampSpot.shadow.bias = -0.0005;
    this.lampSpot.shadow.normalBias = 0.015;
    this.lampPivot.add(this.lampSpot);
    this.lampPivot.add(this.lampSpot.target);

    // Subtle Fresnel^2.8 volumetric haze on Hardware GPU only (disabled on SwiftShader so it NEVER draws a flat triangle)
    if (!this.isSoftWebGL) {
      this.volumetricCone = createVolumetricLampConeMesh({
        initialColor: '#ffb86c',
        baseOpacity: 0.016,
      });
      this.volumetricCone.mesh.position.set(0, -2.38, 0);
      this.lampPivot.add(this.volumetricCone.mesh);
    }

    this.scene.add(this.lampPivot);

    // Floating 3D warm golden dust motes drifting inside the pendant light pool (works cleanly on both GPU & SwiftShader)
    this.buildFloatingDustMotes(softGlowTex);

    // 3. Open-plan corporate carpet-tile floor (18m x 18m)
    const carpetTex = this.createCarpetTileTexture();
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 18),
      new THREE.MeshStandardMaterial({
        map: carpetTex,
        color: '#c4d0e3',
        roughness: 0.88,
        metalness: 0.05,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Dark bordered breakout zone rug under the square table
    const zoneRug = new THREE.Mesh(
      new THREE.PlaneGeometry(3.32, 3.32),
      new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.92 }),
    );
    zoneRug.rotation.x = -Math.PI / 2;
    zoneRug.position.y = 0.003;
    zoneRug.receiveShadow = true;
    this.scene.add(zoneRug);

    // 4. Architectural Coffered Acoustic Ceiling at y = 3.65m
    this.buildCofferedOfficeCeiling();

    // 5. Perimeter walls, Venetian-blind windows, moody nocturnal city bokeh, pillars & propaganda slogans
    this.buildWallsPillarsAndSlogans();

    // 6. Blinking server racks in deep corners
    this.buildServerRack(-5.85, -5.85, 0.42);
    this.buildServerRack(5.85, -5.85, -0.42);

    // 7. 16 Dense surrounding open-plan cubicle workstations with live animated screens
    this.buildCubicleSea();

    // 8. Photorealistic PBR Walnut Table & Stitched Calfskin Leather Mat + local chair base
    this.buildSquareTable();
    const localSeatChairBase = this.createErgonomicChair(false);
    localSeatChairBase.position.set(0, 0, 1.20);
    localSeatChairBase.rotation.y = Math.PI;
    this.scene.add(localSeatChairBase);

    // 9. Authentic late-night overtime corner clutter + local player seat tabletop props
    this.buildTableClutterAndLocalProps();
  }

  private buildFloatingDustMotes(spriteTex: THREE.CanvasTexture): void {
    const count = this.isSoftWebGL ? 28 : 56;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const ang = ((i * 137.5) % 360) * (Math.PI / 180);
      const rad = 0.14 + ((i * 43) % 100) * 0.0115;
      const y = TABLE_SURFACE_Y + 0.12 + ((i * 61) % 100) * 0.0115;
      positions[i * 3] = Math.cos(ang) * rad;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(ang) * rad;

      seeds[i * 3] = positions[i * 3];
      seeds[i * 3 + 1] = y;
      seeds[i * 3 + 2] = positions[i * 3 + 2];
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const mat = new THREE.PointsMaterial({
      map: spriteTex,
      color: '#ffd599',
      size: this.isSoftWebGL ? 0.036 : 0.032,
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });

    this.dustPoints = new THREE.Points(geo, mat);
    this.dustPositions = positions;
    this.dustSeeds = seeds;
    this.scene.add(this.dustPoints);
  }

  private buildCofferedOfficeCeiling(): void {
    const ceilingTex = this.createAcousticCeilingTexture();
    const ceilingPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 18),
      new THREE.MeshStandardMaterial({
        map: ceilingTex,
        emissive: '#223854',
        emissiveIntensity: 1.05,
        color: '#cdddf3',
        roughness: 0.80,
        metalness: 0.06,
      }),
    );
    ceilingPlane.rotation.x = Math.PI / 2;
    ceilingPlane.position.y = CEILING_Y;
    this.scene.add(ceilingPlane);

    // Architectural concrete structural beams forming 3D spatial ceiling coffers
    const concreteBeamMat = new THREE.MeshStandardMaterial({
      color: '#344b6e',
      emissive: '#192b44',
      emissiveIntensity: 0.85,
      roughness: 0.68,
      metalness: 0.18,
    });
    const beamSoffitTrimMat = new THREE.MeshStandardMaterial({
      color: '#233652',
      emissive: '#111e30',
      emissiveIntensity: 0.68,
      roughness: 0.50,
      metalness: 0.45,
    });

    const zBeams = [-5.2, -2.6, 0, 2.6, 5.2];
    const xBeams = [-4.8, -2.4, 2.4, 4.8];

    for (const z of zBeams) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(14.0, 0.22, 0.24), concreteBeamMat);
      beam.position.set(0, CEILING_Y - 0.11, z);
      this.scene.add(beam);

      const trim = new THREE.Mesh(new THREE.BoxGeometry(14.0, 0.025, 0.26), beamSoffitTrimMat);
      trim.position.set(0, CEILING_Y - 0.22, z);
      this.scene.add(trim);
    }

    for (const x of xBeams) {
      const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.20, 14.0), concreteBeamMat);
      crossBeam.position.set(x, CEILING_Y - 0.10, 0);
      this.scene.add(crossBeam);
    }

    // Recessed dark metallic linear light troughs inside coffers (powered down to faint 2:47 AM standby cool glow)
    const troughHousingMat = new THREE.MeshStandardMaterial({
      color: '#131b29',
      metalness: 0.72,
      roughness: 0.36,
    });
    const standbyDiffuserMat = new THREE.MeshStandardMaterial({
      color: '#355982',
      emissive: '#4d86bd',
      emissiveIntensity: 1.05,
      roughness: 0.32,
    });

    const troughCoords: Array<[number, number]> = [
      [-3.6, -3.9], [0, -3.9], [3.6, -3.9],
      [-3.6, -1.3], [3.6, -1.3],
      [-3.6, 1.3], [3.6, 1.3],
    ];
    for (const [tx, tz] of troughCoords) {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.06, 0.26), troughHousingMat);
      housing.position.set(tx, CEILING_Y - 0.03, tz);
      this.scene.add(housing);

      const diffuser = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 0.15), standbyDiffuserMat);
      diffuser.rotation.x = Math.PI / 2;
      diffuser.position.set(tx, CEILING_Y - 0.062, tz);
      this.scene.add(diffuser);
    }

    // Subtle cool sky/standby ceiling fill lights so coffered beams read in true 3D perspective
    const ceilingBounceBack = new THREE.PointLight('#2d507d', 2.2, 10.5, 1.35);
    ceilingBounceBack.position.set(0, 3.16, -2.8);
    if (!this.isSoftWebGL) { this.scene.add(ceilingBounceBack); }

    const ceilingBounceMid = new THREE.PointLight('#28466e', 1.5, 9.0, 1.4);
    ceilingBounceMid.position.set(0, 3.18, 1.2);
    if (!this.isSoftWebGL) { this.scene.add(ceilingBounceMid); }

    // Metallic HVAC rectangular air ducts
    const ductMat = new THREE.MeshStandardMaterial({
      color: '#28384f',
      emissive: '#121d2d',
      emissiveIntensity: 0.42,
      metalness: 0.76,
      roughness: 0.36,
    });
    for (const dx of [-3.15, 3.15]) {
      const duct = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.24, 12.6), ductMat);
      duct.position.set(dx, CEILING_Y - 0.32, -0.4);
      this.scene.add(duct);
    }

    // Glowing emerald-green 安全出口 EXIT signs
    const exitTex = this.createExitSignTexture();
    const exitFaceMat = new THREE.MeshBasicMaterial({ map: exitTex, fog: false });
    const exitBoxMat = new THREE.MeshStandardMaterial({
      color: '#101824',
      metalness: 0.6,
      roughness: 0.4,
    });
    const exitPlacements: Array<{ x: number; y: number; z: number; rotY: number }> = [
      { x: -4.95, y: 3.04, z: -6.58, rotY: 0 },
      { x: 4.95, y: 3.04, z: -6.58, rotY: 0 },
      { x: -6.58, y: 2.98, z: 1.85, rotY: Math.PI / 2 },
      { x: 6.58, y: 2.98, z: 1.85, rotY: -Math.PI / 2 },
    ];
    for (const ep of exitPlacements) {
      const g = new THREE.Group();
      g.position.set(ep.x, ep.y, ep.z);
      g.rotation.y = ep.rotY;
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.21, 0.05), exitBoxMat);
      g.add(housing);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(0.51, 0.19), exitFaceMat);
      face.position.z = 0.028;
      g.add(face);
      this.scene.add(g);
    }
  }

  private buildVenetianBlindBay(
    x: number,
    y: number,
    z: number,
    rotY: number,
    width: number,
    height: number,
    slatMat: THREE.MeshStandardMaterial,
    cordMat: THREE.MeshStandardMaterial,
  ): void {
    const blindGroup = new THREE.Group();
    blindGroup.position.set(x, y, z);
    blindGroup.rotation.y = rotY;

    // Top valence header box
    const header = new THREE.Mesh(new THREE.BoxGeometry(width - 0.04, 0.065, 0.065), slatMat);
    header.position.set(0, height * 0.5 - 0.035, 0.04);
    blindGroup.add(header);

    // Semi-lowered horizontal Venetian blind slats (~72% lowered, angled to catch cool moonlight & warm amber)
    const loweredSpan = height * 0.72;
    const slatCount = 16;
    const topStart = height * 0.5 - 0.10;
    const step = loweredSpan / slatCount;

    for (let i = 0; i < slatCount; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(width - 0.08, 0.007, 0.044), slatMat);
      slat.position.set(0, topStart - i * step, 0.04);
      slat.rotation.x = 0.44;
      blindGroup.add(slat);
    }

    // Weighted bottom rail
    const bottomRail = new THREE.Mesh(new THREE.BoxGeometry(width - 0.08, 0.022, 0.036), slatMat);
    bottomRail.position.set(0, topStart - slatCount * step, 0.04);
    blindGroup.add(bottomRail);

    // Vertical ladder cords
    const cordOffsets = [-width * 0.34, 0, width * 0.34];
    for (const cx of cordOffsets) {
      const ladder = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0025, 0.0025, loweredSpan + 0.04, 6),
        cordMat,
      );
      ladder.position.set(cx, topStart - loweredSpan * 0.5, 0.042);
      blindGroup.add(ladder);
    }

    this.scene.add(blindGroup);
  }

  private buildWallsPillarsAndSlogans(): void {
    const wallMat = new THREE.MeshStandardMaterial({
      color: '#182438',
      emissive: '#0d1626',
      emissiveIntensity: 0.72,
      roughness: 0.82,
    });
    const wainscotMat = new THREE.MeshStandardMaterial({
      color: '#1c2a40',
      emissive: '#0b1320',
      emissiveIntensity: 0.55,
      roughness: 0.76,
    });
    const pillarMat = new THREE.MeshStandardMaterial({
      color: '#1f2d45',
      emissive: '#0e1828',
      emissiveIntensity: 0.65,
      roughness: 0.76,
      metalness: 0.08,
    });
    const hazardMat = new THREE.MeshStandardMaterial({ color: '#8a4b14', roughness: 0.58 });
    const mullionMat = new THREE.MeshStandardMaterial({
      color: '#202d42',
      metalness: 0.68,
      roughness: 0.34,
    });
    const blindSlatMat = new THREE.MeshStandardMaterial({
      color: '#344763',
      metalness: 0.52,
      roughness: 0.38,
    });
    const blindCordMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.8 });

    // 1. Structural Concrete Columns at (±3.8, y, ±3.8)
    const pillarPositions: Array<[number, number]> = [
      [-3.8, -3.8],
      [3.8, -3.8],
      [-3.8, 3.8],
      [3.8, 3.8],
    ];
    for (const [px, pz] of pillarPositions) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.54, CEILING_Y, 0.54), pillarMat);
      col.position.set(px, CEILING_Y * 0.5, pz);
      col.castShadow = true;
      col.receiveShadow = true;
      this.scene.add(col);

      const baseSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.14, 0.58), hazardMat);
      baseSkirt.position.set(px, 0.07, pz);
      this.scene.add(baseSkirt);
    }

    // 2. Back Perimeter Wall (z = -6.8) with wide panoramic rainy night-city glass & Venetian blinds
    const backLowerSill = new THREE.Mesh(new THREE.BoxGeometry(13.8, 1.24, 0.22), wainscotMat);
    backLowerSill.position.set(0, 0.62, -6.8);
    this.scene.add(backLowerSill);

    const backUpperHeader = new THREE.Mesh(new THREE.BoxGeometry(13.8, 0.45, 0.22), wallMat);
    backUpperHeader.position.set(0, CEILING_Y - 0.225, -6.8);
    this.scene.add(backUpperHeader);

    // Central propaganda spandrel panel (narrower 4.9m so wider Venetian-blind windows flank the Across player!)
    const backCenterWall = new THREE.Mesh(new THREE.BoxGeometry(4.9, 2.02, 0.24), wallMat);
    backCenterWall.position.set(0, 2.24, -6.8);
    this.scene.add(backCenterWall);

    for (const s of [-1, 1]) {
      const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.55, 2.02, 0.24), wallMat);
      jamb.position.set(s * 6.55, 2.24, -6.8);
      this.scene.add(jamb);
    }

    // Moody desaturated cyan-slate & warm amber nocturnal city bokeh backdrop (zero Atari rainbow rectangles!)
    const bokehTex = this.createNocturnalCityBokehTexture();
    const bokehBackdropMat = new THREE.MeshBasicMaterial({ map: bokehTex, fog: false });

    const backBokehPlane = new THREE.Mesh(new THREE.PlaneGeometry(22, 7.5), bokehBackdropMat);
    backBokehPlane.position.set(0, 2.8, -10.8);
    this.scene.add(backBokehPlane);

    // Subtle distant dark silhouette monoliths with slow red aviation beacons
    const silhouetteMat = new THREE.MeshBasicMaterial({ color: '#0d1626', fog: false });
    const distantTowers: Array<{ x: number; z: number; w: number; h: number }> = [
      { x: -5.4, z: -9.4, w: 1.35, h: 5.2 },
      { x: -3.7, z: -9.9, w: 1.45, h: 6.1 },
      { x: 3.7, z: -9.9, w: 1.45, h: 6.0 },
      { x: 5.4, z: -9.4, w: 1.35, h: 5.3 },
    ];
    for (const dt of distantTowers) {
      const sil = new THREE.Mesh(new THREE.BoxGeometry(dt.w, dt.h, 0.9), silhouetteMat);
      sil.position.set(dt.x, dt.h * 0.5 - 0.3, dt.z);
      this.scene.add(sil);

      const beaconMat = new THREE.MeshBasicMaterial({ color: '#e11d48', fog: false });
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), beaconMat);
      beacon.position.set(dt.x, dt.h - 0.25, dt.z + 0.45);
      this.scene.add(beacon);
      this.roofBeacons.push(beaconMat);
    }

    // Rainy window glass material (GLSL rainy bokeh shader on GPU, scrolling rain-streaked glass on software WebGL)
    this.rainTexture = this.createRainGlassTexture();
    let windowPaneMat: THREE.Material;
    if (!this.isSoftWebGL) {
      const rw = createRainyWindowShaderMaterial({ aspect: 3.82 / 1.96, opacity: 0.72 });
      this.rainyWindowHandles.push(rw);
      windowPaneMat = rw.material;
    } else {
      windowPaneMat = new THREE.MeshBasicMaterial({
        map: this.rainTexture,
        color: '#8ab4d8',
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
      });
    }

    for (const side of [-1, 1]) {
      const wx = side * 4.36;
      const paneW = 3.82;
      const paneH = 1.96;

      const pane = new THREE.Mesh(new THREE.PlaneGeometry(paneW, paneH), windowPaneMat);
      pane.position.set(wx, 2.23, -6.76);
      this.scene.add(pane);

      for (const mx of [wx - 1.26, wx, wx + 1.26]) {
        const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.06, paneH + 0.04, 0.14), mullionMat);
        mullion.position.set(mx, 2.23, -6.74);
        this.scene.add(mullion);
      }

      // Semi-lowered horizontal Venetian blinds across each back window bay!
      this.buildVenetianBlindBay(wx, 2.23, -6.71, 0, paneW, paneH, blindSlatMat, blindCordMat);
    }

    // 3. Side & Front Perimeter Walls (x = ±6.8, z = +6.8) with Side Venetian-Blind Clerestory Windows
    for (const side of [-1, 1]) {
      const sx = side * 6.8;
      const sideLower = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.32, 13.8), wainscotMat);
      sideLower.position.set(sx, 0.66, 0);
      this.scene.add(sideLower);

      const sideHeader = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.45, 13.8), wallMat);
      sideHeader.position.set(sx, CEILING_Y - 0.225, 0);
      this.scene.add(sideHeader);

      // Solid middle wall behind side banner (z in [-2.95, +1.65]), flanked by Venetian-blind window bays at z = -4.75
      const sideCenter = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.96, 9.6), wallMat);
      sideCenter.position.set(sx, 2.24, 1.9);
      this.scene.add(sideCenter);

      // Side back-corner window bay (z = -4.75, width = 3.6m) with nocturnal bokeh backdrop & Venetian blinds
      const sideBokeh = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 3.2), bokehBackdropMat);
      sideBokeh.position.set(side * 8.4, 2.35, -4.75);
      sideBokeh.rotation.y = -side * (Math.PI / 2);
      this.scene.add(sideBokeh);

      const sidePane = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 1.92), windowPaneMat);
      sidePane.position.set(side * 6.75, 2.24, -4.75);
      sidePane.rotation.y = -side * (Math.PI / 2);
      this.scene.add(sidePane);

      this.buildVenetianBlindBay(
        side * 6.70,
        2.24,
        -4.75,
        -side * (Math.PI / 2),
        3.56,
        1.92,
        blindSlatMat,
        blindCordMat,
      );
    }

    const frontWall = new THREE.Mesh(new THREE.BoxGeometry(13.8, CEILING_Y, 0.24), wallMat);
    frontWall.position.set(0, CEILING_Y * 0.5, 6.8);
    this.scene.add(frontWall);

    // 4. Calm Architectural Conference Room Plaques on Back & Side Walls
    this.mountWallBanner(
      '三号会议室 · 夜间留守桌',
      'CONFERENCE ROOM 03 · LATE HOURS',
      0,
      2.28,
      -6.66,
      0,
      4.15,
      0.92,
    );

    this.mountWallBanner(
      '西侧档案室 · 闲人免进',
      'WEST ARCHIVE · AUTHORIZED ONLY',
      -6.66,
      2.28,
      0.25,
      Math.PI / 2,
      4.05,
      0.90,
    );

    this.mountWallBanner(
      '夜间静默区 · 保持安静',
      'QUIET FLOOR · AFTER MIDNIGHT',
      6.66,
      2.28,
      0.25,
      -Math.PI / 2,
      4.05,
      0.90,
    );

    // 5. Glowing Red 7-Segment Digital LED Wall Clock: 02:47 · SPRINT DDL
    this.clockCanvas = document.createElement('canvas');
    this.clockCanvas.width = 512;
    this.clockCanvas.height = 128;
    this.clockCtx = this.clockCanvas.getContext('2d');
    this.clockTex = this.registerTexture(new THREE.CanvasTexture(this.clockCanvas));
    this.clockTex.colorSpace = THREE.SRGBColorSpace;
    this.drawLedWallClock(true);
    this.lastClockColonOn = true;

    const clockHousing = new THREE.Mesh(
      new THREE.BoxGeometry(1.68, 0.40, 0.07),
      new THREE.MeshStandardMaterial({ color: '#111826', metalness: 0.7, roughness: 0.35 }),
    );
    clockHousing.position.set(0, 3.09, -6.65);
    this.scene.add(clockHousing);

    const clockFace = new THREE.Mesh(
      new THREE.PlaneGeometry(1.60, 0.36),
      new THREE.MeshBasicMaterial({ map: this.clockTex, fog: false }),
    );
    clockFace.position.set(0, 3.09, -6.61);
    this.scene.add(clockFace);

    // 6. Concrete Pillar Framed Building Notices
    const posterTexA = this.createPillarPosterTexture(
      '会议室须知',
      ['离场请锁好门窗', '机密档案勿外带', '夜间仅东梯运行'],
      'ROOM NOTICE',
      false,
    );
    const posterTexB = this.createPillarPosterTexture(
      '楼层疏散图',
      ['当前位置：三号室', '安全通道：走廊尽头', '值班内线：8032'],
      'FLOOR PLAN',
      true,
    );

    this.mountPillarPoster(posterTexA, -3.8, 1.98, -3.51, 0);
    this.mountPillarPoster(posterTexB, 3.8, 1.98, -3.51, 0);
    this.mountPillarPoster(posterTexB, -3.51, 1.98, -3.8, Math.PI / 2);
    this.mountPillarPoster(posterTexA, 3.51, 1.98, -3.8, -Math.PI / 2);
  }

  private mountWallBanner(
    zhText: string,
    enSub: string,
    x: number,
    y: number,
    z: number,
    rotY: number,
    width: number,
    height: number,
  ): void {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.rotation.y = rotY;

    const tex = this.createPropagandaBannerTexture(zhText, enSub);
    const bannerMat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: '#ffffff',
      emissiveIntensity: 0.46,
      roughness: 0.72,
    });

    const board = new THREE.Mesh(new THREE.PlaneGeometry(width, height), bannerMat);
    board.position.z = 0.015;
    group.add(board);

    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.72, 0.035, 0.07),
      new THREE.MeshStandardMaterial({ color: '#1f293b', metalness: 0.75, roughness: 0.35 }),
    );
    bar.position.set(0, height * 0.5 + 0.05, 0.04);
    group.add(bar);

    const ledStrip = new THREE.Mesh(
      new THREE.PlaneGeometry(width * 0.68, 0.025),
      new THREE.MeshBasicMaterial({ color: '#ffd8a8' }),
    );
    ledStrip.rotation.x = Math.PI / 2;
    ledStrip.position.set(0, height * 0.5 + 0.03, 0.05);
    group.add(ledStrip);

    this.scene.add(group);
  }

  private mountPillarPoster(
    tex: THREE.CanvasTexture,
    x: number,
    y: number,
    z: number,
    rotY: number,
  ): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = rotY;

    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.62, 0.025),
      new THREE.MeshStandardMaterial({ color: '#243044', metalness: 0.6, roughness: 0.4 }),
    );
    g.add(frame);

    const poster = new THREE.Mesh(
      new THREE.PlaneGeometry(0.42, 0.57),
      new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: '#ffffff',
        emissiveIntensity: 0.45,
        roughness: 0.55,
      }),
    );
    poster.position.z = 0.015;
    g.add(poster);

    this.scene.add(g);
  }

  private buildCubicleSea(): void {
    const deskTopMat = new THREE.MeshStandardMaterial({
      color: '#1f293c',
      emissive: '#0c1524',
      emissiveIntensity: 0.55,
      roughness: 0.62,
      metalness: 0.12,
    });
    const legMat = new THREE.MeshStandardMaterial({
      color: '#172030',
      emissive: '#09101c',
      emissiveIntensity: 0.45,
      metalness: 0.65,
      roughness: 0.42,
    });
    const partitionMat = new THREE.MeshStandardMaterial({
      color: '#28364d',
      emissive: '#0e182a',
      emissiveIntensity: 0.60,
      roughness: 0.82,
    });
    const frostedStripMat = new THREE.MeshStandardMaterial({
      color: '#64748b',
      transparent: true,
      opacity: 0.36,
      roughness: 0.25,
    });
    const bezelMat = new THREE.MeshStandardMaterial({
      color: '#101520',
      roughness: 0.4,
      metalness: 0.5,
    });
    const peripheralMat = new THREE.MeshStandardMaterial({ color: '#0e131c', roughness: 0.55 });
    const chairSimpleMat = new THREE.MeshStandardMaterial({ color: '#192130', roughness: 0.72 });

    const islands: Array<{ cx: number; cz: number; rotY: number; glowColor: string; seed: number }> = [
      { cx: -2.15, cz: -4.35, rotY: 0.08, glowColor: '#38bdf8', seed: 0 },
      { cx: 2.15, cz: -4.35, rotY: -0.08, glowColor: '#ef4444', seed: 4 },
      { cx: -4.45, cz: -0.65, rotY: Math.PI / 2, glowColor: '#22c55e', seed: 8 },
      { cx: 4.45, cz: -0.65, rotY: -Math.PI / 2, glowColor: '#38bdf8', seed: 12 },
    ];

    const stickyColors = ['#fde047', '#fb7185', '#38bdf8', '#4ade80'];

    for (const isl of islands) {
      const islandGroup = new THREE.Group();
      islandGroup.position.set(isl.cx, 0, isl.cz);
      islandGroup.rotation.y = isl.rotY;

      const spineLong = new THREE.Mesh(new THREE.BoxGeometry(2.36, 0.96, 0.045), partitionMat);
      spineLong.position.y = 0.48;
      spineLong.castShadow = true;
      spineLong.receiveShadow = true;
      islandGroup.add(spineLong);

      const glassLong = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.20, 0.022), frostedStripMat);
      glassLong.position.y = 1.06;
      islandGroup.add(glassLong);

      const spineCross = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.96, 1.38), partitionMat);
      spineCross.position.y = 0.48;
      islandGroup.add(spineCross);

      const glassCross = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.20, 1.36), frostedStripMat);
      glassCross.position.y = 1.06;
      islandGroup.add(glassCross);

      const clusterLight = new THREE.PointLight(isl.glowColor, 0.95, 3.4, 1.5);
      clusterLight.position.set(0, 1.35, 0.25);
      if (!this.isSoftWebGL) { islandGroup.add(clusterLight); }

      const deskSlots: Array<{ sx: number; sz: number; faceSign: number; idx: number }> = [
        { sx: -0.59, sz: 0.36, faceSign: 1, idx: 0 },
        { sx: 0.59, sz: 0.36, faceSign: 1, idx: 1 },
        { sx: -0.59, sz: -0.36, faceSign: -1, idx: 2 },
        { sx: 0.59, sz: -0.36, faceSign: -1, idx: 3 },
      ];

      for (const slot of deskSlots) {
        const wsIdx = isl.seed + slot.idx;
        const desk = new THREE.Group();
        desk.position.set(slot.sx, 0, slot.sz);
        if (slot.faceSign < 0) {
          desk.rotation.y = Math.PI;
        }

        const surface = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.036, 0.66), deskTopMat);
        surface.position.y = 0.74;
        surface.castShadow = true;
        surface.receiveShadow = true;
        desk.add(surface);

        for (const lx of [-0.54, 0.54]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.73, 0.62), legMat);
          leg.position.set(lx, 0.365, 0);
          desk.add(leg);
        }

        for (let n = 0; n < 3; n++) {
          const note = new THREE.Mesh(
            new THREE.PlaneGeometry(0.065, 0.065),
            new THREE.MeshStandardMaterial({
              color: stickyColors[(wsIdx + n) % stickyColors.length],
              roughness: 0.75,
            }),
          );
          note.position.set(-0.36 + n * 0.11, 0.90 + (n % 2) * 0.05, -0.304);
          note.rotation.z = (n - 1) * 0.09;
          desk.add(note);
        }

        const dualMonitor = wsIdx % 3 !== 2;
        const monConfigs = dualMonitor
          ? [
              { mx: -0.23, mz: -0.15, ry: 0.24, screenIdx: wsIdx % this.monitorScreens.length },
              { mx: 0.23, mz: -0.15, ry: -0.26, screenIdx: (wsIdx + 2) % this.monitorScreens.length },
            ]
          : [{ mx: 0, mz: -0.16, ry: 0.05, screenIdx: (wsIdx + 1) % this.monitorScreens.length }];

        for (const mc of monConfigs) {
          const monGroup = new THREE.Group();
          monGroup.position.set(mc.mx, 0.758, mc.mz);
          monGroup.rotation.y = mc.ry;

          const standBase = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.012, 0.11), bezelMat);
          standBase.position.y = 0.006;
          monGroup.add(standBase);

          const standNeck = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.15, 0.026), bezelMat);
          standNeck.position.set(0, 0.08, -0.02);
          monGroup.add(standNeck);

          const panel = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.285, 0.022), bezelMat);
          panel.position.set(0, 0.23, 0);
          panel.rotation.x = -0.07;
          panel.castShadow = true;
          monGroup.add(panel);

          const screenEntry = this.monitorScreens[mc.screenIdx];
          if (screenEntry) {
            const lcd = new THREE.Mesh(
              new THREE.PlaneGeometry(0.432, 0.258),
              new THREE.MeshBasicMaterial({ map: screenEntry.tex }),
            );
            lcd.position.set(0, 0.23, 0.013);
            lcd.rotation.x = -0.07;
            monGroup.add(lcd);
          }

          desk.add(monGroup);
        }

        const keyboard = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.014, 0.115), peripheralMat);
        keyboard.position.set(-0.04, 0.765, 0.11);
        desk.add(keyboard);

        const mousePad = new THREE.Mesh(
          new THREE.BoxGeometry(0.16, 0.005, 0.15),
          new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.85 }),
        );
        mousePad.position.set(0.24, 0.76, 0.11);
        desk.add(mousePad);

        const mouse = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.022, 0.085), peripheralMat);
        mouse.position.set(0.24, 0.772, 0.11);
        desk.add(mouse);

        const binder = new THREE.Mesh(
          new THREE.BoxGeometry(0.07, 0.24, 0.19),
          new THREE.MeshStandardMaterial({
            color: wsIdx % 2 === 0 ? '#1e3a8a' : '#7f1d1d',
            roughness: 0.65,
          }),
        );
        binder.position.set(-0.47, 0.878, -0.16);
        desk.add(binder);

        const chair = new THREE.Group();
        const chairSkew = (((wsIdx * 37) % 11) - 5) * 0.09;
        const chairPullOut = 0.36 + (wsIdx % 3) * 0.09;
        chair.position.set(((wsIdx % 3) - 1) * 0.06, 0, chairPullOut);
        chair.rotation.y = Math.PI + chairSkew;

        const cSeat = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.06, 0.42), chairSimpleMat);
        cSeat.position.y = 0.45;
        chair.add(cSeat);

        const cBack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.48, 0.05), chairSimpleMat);
        cBack.position.set(0, 0.74, -0.19);
        cBack.castShadow = true;
        chair.add(cBack);

        const cStem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.38, 8), legMat);
        cStem.position.y = 0.24;
        chair.add(cStem);

        const cBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.035, 5), legMat);
        cBase.position.y = 0.04;
        chair.add(cBase);

        if (wsIdx === 1 || wsIdx === 10) {
          const sleepingBag = new THREE.Mesh(
            new THREE.CylinderGeometry(0.11, 0.11, 0.46, 14),
            new THREE.MeshStandardMaterial({
              color: wsIdx === 1 ? '#0e7490' : '#9a3412',
              roughness: 0.78,
            }),
          );
          sleepingBag.rotation.z = Math.PI / 2;
          sleepingBag.position.set(0.32, 0.11, 0.42);
          desk.add(sleepingBag);

          const neckPillow = new THREE.Mesh(
            new THREE.TorusGeometry(0.095, 0.036, 10, 18, Math.PI * 1.45),
            new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.8 }),
          );
          neckPillow.rotation.x = Math.PI / 2;
          neckPillow.position.set(0, 1.0, -0.19);
          chair.add(neckPillow);
        }

        desk.add(chair);
        islandGroup.add(desk);
      }

      this.scene.add(islandGroup);
    }
  }

  private buildServerRack(x: number, z: number, rotY: number): void {
    const rack = new THREE.Group();
    rack.position.set(x, 0, z);
    rack.rotation.y = rotY;

    const cabinet = new THREE.Mesh(
      new THREE.BoxGeometry(0.76, 2.25, 0.68),
      new THREE.MeshStandardMaterial({ color: '#121826', metalness: 0.65, roughness: 0.45 }),
    );
    cabinet.position.y = 1.125;
    cabinet.castShadow = true;
    cabinet.receiveShadow = true;
    rack.add(cabinet);

    const bladeMat = new THREE.MeshStandardMaterial({
      color: '#1b2436',
      metalness: 0.72,
      roughness: 0.35,
    });
    for (let i = 0; i < 8; i++) {
      const y = 0.4 + i * 0.22;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.16, 0.03), bladeMat);
      blade.position.set(0, y, 0.34);
      rack.add(blade);

      for (let j = 0; j < 3; j++) {
        const isRed = (i + j) % 3 === 0;
        const baseColor = isRed ? 0xef4444 : j === 2 ? 0xf59e0b : 0x22c55e;
        const ledMat = new THREE.MeshBasicMaterial({ color: baseColor });
        const led = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.018, 0.015), ledMat);
        led.position.set(-0.24 + j * 0.055, y, 0.36);
        rack.add(led);
        this.serverLeds.push({
          mesh: led,
          mat: ledMat,
          speed: 2.2 + ((i * 7 + j * 13) % 9) * 0.65,
          offset: i * 1.1 + j * 2.3,
          baseColor,
        });
      }
    }

    this.scene.add(rack);
  }

  // =========================================================================
  // Photorealistic PBR Walnut Tabletop & Stitched Calfskin Leather Poker Mat
  // =========================================================================

  private buildSquareTable(): void {
    const tableGroup = new THREE.Group();

    const woodFallbackTex = this.createTableWoodFallbackTexture();
    const walnutMat = new THREE.MeshPhysicalMaterial({
      map: woodFallbackTex,
      color: '#e8d5c2',
      roughness: 0.42,
      metalness: 0.05,
      normalScale: new THREE.Vector2(1.15, 1.15),
      clearcoat: 0.20,
      clearcoatRoughness: 0.34,
    });

    const moldingMat = new THREE.MeshStandardMaterial({
      map: woodFallbackTex,
      color: '#b8987e',
      roughness: 0.44,
      metalness: 0.08,
      normalScale: new THREE.Vector2(1.0, 1.0),
    });

    // EvoLink PBR Law: Albedo = SRGBColorSpace, Normal & Roughness = NoColorSpace!
    this.loadPbrTexture('/textures/pbr/walnut_albedo.jpg', true, 1.8, 1.8, (tex) => {
      walnutMat.map = tex;
      walnutMat.needsUpdate = true;
      moldingMat.map = tex;
      moldingMat.needsUpdate = true;
    });
    this.loadPbrTexture('/textures/pbr/walnut_normal.png', false, 1.8, 1.8, (tex) => {
      walnutMat.normalMap = tex;
      walnutMat.needsUpdate = true;
      moldingMat.normalMap = tex;
      moldingMat.needsUpdate = true;
    });
    this.loadPbrTexture('/textures/pbr/walnut_roughness.jpg', false, 1.8, 1.8, (tex) => {
      walnutMat.roughnessMap = tex;
      walnutMat.needsUpdate = true;
      moldingMat.roughnessMap = tex;
      moldingMat.needsUpdate = true;
    });

    const gunmetalMat = new THREE.MeshStandardMaterial({
      color: '#1b2230',
      metalness: 0.84,
      roughness: 0.30,
    });

    const inlaidBrassMat = new THREE.MeshStandardMaterial({
      color: '#d4a359',
      emissive: '#4d2c08',
      emissiveIntensity: 0.16,
      metalness: 0.88,
      roughness: 0.25,
    });

    // Main square dark-walnut core slab (1.58m x 1.58m, top at TABLE_SURFACE_Y = 0.822)
    const coreSlab = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.068, 1.58), walnutMat);
    coreSlab.position.y = TABLE_SURFACE_Y - 0.034;
    coreSlab.castShadow = true;
    coreSlab.receiveShadow = true;
    tableGroup.add(coreSlab);

    // 4 Bevel-edged walnut outer moldings bringing total outer footprint to 1.66m x 1.66m
    const railThickness = 0.042;
    const railHeight = 0.076;
    const railY = TABLE_SURFACE_Y - railHeight * 0.5 + 0.002;
    for (const sz of [-1, 1]) {
      const fbRail = new THREE.Mesh(
        new THREE.BoxGeometry(1.66, railHeight, railThickness),
        moldingMat,
      );
      fbRail.position.set(0, railY, sz * (0.83 - railThickness * 0.5));
      fbRail.castShadow = true;
      fbRail.receiveShadow = true;
      tableGroup.add(fbRail);
    }
    for (const sx of [-1, 1]) {
      const lrRail = new THREE.Mesh(
        new THREE.BoxGeometry(railThickness, railHeight, 1.576),
        moldingMat,
      );
      lrRail.position.set(sx * (0.83 - railThickness * 0.5), railY, 0);
      lrRail.castShadow = true;
      lrRail.receiveShadow = true;
      tableGroup.add(lrRail);
    }

    // 4 Heavy gunmetal corner brackets + brass accent corner caps
    for (const cx of [-1, 1]) {
      for (const cz of [-1, 1]) {
        const armA = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.082, 0.014), gunmetalMat);
        armA.position.set(cx * 0.755, railY, cz * 0.834);
        tableGroup.add(armA);

        const armB = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.082, 0.16), gunmetalMat);
        armB.position.set(cx * 0.834, railY, cz * 0.755);
        tableGroup.add(armB);

        const topCap = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.006, 0.085), inlaidBrassMat);
        topCap.position.set(cx * 0.792, TABLE_SURFACE_Y + 0.003, cz * 0.792);
        tableGroup.add(topCap);
      }
    }

    // Under-table steel apron frame & 4 sturdy square metal legs at (±0.74, 0.39, ±0.74)
    const apronA = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.06, 0.04), gunmetalMat);
    apronA.position.set(0, 0.73, 0.73);
    tableGroup.add(apronA);
    const apronB = apronA.clone();
    apronB.position.z = -0.73;
    tableGroup.add(apronB);

    const apronC = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 1.42), gunmetalMat);
    apronC.position.set(0.73, 0.73, 0);
    tableGroup.add(apronC);
    const apronD = apronC.clone();
    apronD.position.x = -0.73;
    tableGroup.add(apronD);

    for (const lx of [-0.74, 0.74]) {
      for (const lz of [-0.74, 0.74]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.78, 0.084), gunmetalMat);
        leg.position.set(lx, 0.39, lz);
        leg.castShadow = true;
        leg.receiveShadow = true;
        tableGroup.add(leg);

        const foot = new THREE.Mesh(
          new THREE.CylinderGeometry(0.052, 0.058, 0.022, 12),
          inlaidBrassMat,
        );
        foot.position.set(lx, 0.011, lz);
        tableGroup.add(foot);
      }
    }

    // Recessed Calfskin Leather Playing Mat (1.02m x 1.02m) framed by Inlaid Brushed-Brass Inner Trim!
    const matSize = 1.02;
    const brassTrimW = 0.014;
    const brassHalfSpan = matSize * 0.5 + brassTrimW * 0.5;
    for (const sz of [-1, 1]) {
      const trimFB = new THREE.Mesh(
        new THREE.BoxGeometry(matSize + brassTrimW * 2, 0.005, brassTrimW),
        inlaidBrassMat,
      );
      trimFB.position.set(0, TABLE_SURFACE_Y + 0.0022, sz * brassHalfSpan);
      tableGroup.add(trimFB);
    }
    for (const sx of [-1, 1]) {
      const trimLR = new THREE.Mesh(
        new THREE.BoxGeometry(brassTrimW, 0.005, matSize),
        inlaidBrassMat,
      );
      trimLR.position.set(sx * brassHalfSpan, TABLE_SURFACE_Y + 0.0022, 0);
      tableGroup.add(trimLR);
    }

    const leatherFallback = this.createLeatherFallbackTexture();
    const leatherMat = new THREE.MeshStandardMaterial({
      map: leatherFallback,
      color: '#cfd8e8',
      roughness: 0.68,
      metalness: 0.06,
      normalScale: new THREE.Vector2(1.25, 1.25),
    });

    this.loadPbrTexture('/textures/pbr/leather_albedo.jpg', true, 2.4, 2.4, (tex) => {
      leatherMat.map = tex;
      leatherMat.needsUpdate = true;
    });
    this.loadPbrTexture('/textures/pbr/leather_normal.png', false, 2.4, 2.4, (tex) => {
      leatherMat.normalMap = tex;
      leatherMat.needsUpdate = true;
    });
    this.loadPbrTexture('/textures/pbr/leather_roughness.jpg', false, 2.4, 2.4, (tex) => {
      leatherMat.roughnessMap = tex;
      leatherMat.needsUpdate = true;
    });

    const playingMat = new THREE.Mesh(new THREE.PlaneGeometry(matSize, matSize), leatherMat);
    playingMat.rotation.x = -Math.PI / 2;
    playingMat.position.y = TABLE_SURFACE_Y + 0.0018;
    playingMat.receiveShadow = true;
    tableGroup.add(playingMat);

    // Crisp saddle-stitched gold thread & corner alignment overlay right above calfskin leather
    const stitchOverlayTex = this.createLeatherMatOverlayTexture();
    const stitchOverlay = new THREE.Mesh(
      new THREE.PlaneGeometry(matSize - 0.01, matSize - 0.01),
      new THREE.MeshBasicMaterial({
        map: stitchOverlayTex,
        transparent: true,
        depthWrite: false,
      }),
    );
    stitchOverlay.rotation.x = -Math.PI / 2;
    stitchOverlay.position.y = TABLE_SURFACE_Y + 0.0026;
    tableGroup.add(stitchOverlay);

    this.scene.add(tableGroup);
  }

  private createErgonomicChair(includeUpperBack: boolean): THREE.Group {
    const chair = new THREE.Group();

    const frameMat = new THREE.MeshStandardMaterial({
      color: '#192130',
      roughness: 0.52,
      metalness: 0.34,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: '#94a3b8',
      roughness: 0.24,
      metalness: 0.88,
    });
    const cushionMat = new THREE.MeshStandardMaterial({
      color: '#1e2636',
      roughness: 0.74,
      metalness: 0.06,
    });
    const meshBackMat = new THREE.MeshStandardMaterial({
      map: this.chairMeshTex,
      color: '#cad4e4',
      roughness: 0.66,
      metalness: 0.12,
    });

    // 1. 5-star caster base + wheels
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.068, 0.055, 14), frameMat);
    hub.position.y = 0.085;
    chair.add(hub);

    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2;
      const legGroup = new THREE.Group();
      legGroup.rotation.y = ang;

      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.028, 0.31), frameMat);
      spoke.position.set(0, 0.072, 0.155);
      spoke.rotation.x = 0.09;
      spoke.castShadow = true;
      legGroup.add(spoke);

      const caster = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.032, 10), frameMat);
      caster.rotation.z = Math.PI / 2;
      caster.position.set(0, 0.026, 0.30);
      legGroup.add(caster);

      chair.add(legGroup);
    }

    // 2. Chrome gas-lift cylinder & tilt mechanism housing
    const gasLift = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.33, 14), chromeMat);
    gasLift.position.y = 0.265;
    gasLift.castShadow = true;
    chair.add(gasLift);

    const tiltBox = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.052, 0.24), frameMat);
    tiltBox.position.set(0, 0.42, -0.02);
    chair.add(tiltBox);

    // 3. Contoured seat cushion
    const seatCushion = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.068, 0.45), cushionMat);
    seatCushion.position.set(0, 0.465, 0.01);
    seatCushion.castShadow = true;
    seatCushion.receiveShadow = true;
    chair.add(seatCushion);

    const waterfallEdge = new THREE.Mesh(
      new THREE.CylinderGeometry(0.034, 0.034, 0.48, 12),
      cushionMat,
    );
    waterfallEdge.rotation.z = Math.PI / 2;
    waterfallEdge.position.set(0, 0.465, 0.235);
    chair.add(waterfallEdge);

    // 4. Dual L-shaped ergonomic armrests
    for (const side of [-1, 1]) {
      const stalkVert = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.20, 0.044), frameMat);
      stalkVert.position.set(side * 0.265, 0.545, -0.02);
      stalkVert.castShadow = true;
      chair.add(stalkVert);

      const stalkHoriz = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.028, 0.06), frameMat);
      stalkHoriz.position.set(side * 0.245, 0.455, -0.02);
      chair.add(stalkHoriz);

      const armPad = new THREE.Mesh(new THREE.BoxGeometry(0.070, 0.025, 0.24), cushionMat);
      armPad.position.set(side * 0.265, 0.65, 0.02);
      armPad.castShadow = true;
      chair.add(armPad);
    }

    if (!includeUpperBack) {
      return chair;
    }

    // 5. Backrest & headrest scaled to realistic 1:7.5 seated human shoulders (~1.04m) & neck (~1.14m)
    const spinePost = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.60, 0.04), frameMat);
    spinePost.position.set(0, 0.77, -0.255);
    spinePost.rotation.x = -0.05;
    spinePost.castShadow = true;
    chair.add(spinePost);

    const backFrameOuter = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.50, 0.036), frameMat);
    backFrameOuter.position.set(0, 0.80, -0.235);
    backFrameOuter.rotation.x = -0.05;
    backFrameOuter.castShadow = true;
    chair.add(backFrameOuter);

    const meshInsert = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.44, 0.042), meshBackMat);
    meshInsert.position.set(0, 0.80, -0.234);
    meshInsert.rotation.x = -0.05;
    chair.add(meshInsert);

    const lumbarBar = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.06, 0.05), cushionMat);
    lumbarBar.position.set(0, 0.68, -0.228);
    chair.add(lumbarBar);

    const neckStem = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.10, 0.03), frameMat);
    neckStem.position.set(0, 1.07, -0.25);
    chair.add(neckStem);

    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.125, 0.054), cushionMat);
    headrest.position.set(0, 1.145, -0.234);
    headrest.rotation.x = 0.10;
    headrest.castShadow = true;
    chair.add(headrest);

    return chair;
  }

  private buildTableClutterAndLocalProps(): void {
    const coffeeMat = new THREE.MeshStandardMaterial({ color: '#1f100a', roughness: 0.22 });
    const plasticCupMat = new THREE.MeshStandardMaterial({
      color: '#dce7e3',
      transparent: true,
      opacity: 0.64,
      roughness: 0.14,
    });
    const cableMat = new THREE.MeshStandardMaterial({ color: '#14171f', roughness: 0.55 });

    // 1. Half-drunk iced Americano with ice cubes & straw
    const myCoffee = new THREE.Group();
    myCoffee.position.set(0.36, TABLE_SURFACE_Y, 0.72);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.033, 0.128, 16), plasticCupMat);
    cup.position.y = 0.064;
    cup.castShadow = true;
    myCoffee.add(cup);
    const lidRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.045, 0.0035, 8, 16),
      new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.3 }),
    );
    lidRim.rotation.x = Math.PI / 2;
    lidRim.position.y = 0.128;
    myCoffee.add(lidRim);
    const halfEspresso = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038, 0.031, 0.062, 14),
      coffeeMat,
    );
    halfEspresso.position.y = 0.033;
    myCoffee.add(halfEspresso);
    for (let ic = 0; ic < 3; ic++) {
      const ice = new THREE.Mesh(
        new THREE.BoxGeometry(0.018, 0.018, 0.018),
        new THREE.MeshStandardMaterial({
          color: '#e0f2fe',
          transparent: true,
          opacity: 0.72,
          roughness: 0.1,
        }),
      );
      ice.position.set((ic - 1) * 0.012, 0.056 + (ic % 2) * 0.006, ((ic + 1) % 2) * 0.01 - 0.005);
      ice.rotation.set(ic * 0.4, ic * 0.7, 0.2);
      myCoffee.add(ice);
    }
    const straw = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0038, 0.0038, 0.175, 8),
      new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.38 }),
    );
    straw.position.set(-0.01, 0.098, 0.012);
    straw.rotation.z = 0.16;
    straw.rotation.x = 0.12;
    myCoffee.add(straw);
    this.scene.add(myCoffee);

    // 2. Crumpled yellow sticky note: "别信对面的话 / TRUST NO ONE"
    const stickyTex = this.createStickyWarningTexture();
    const stickyGroup = new THREE.Group();
    stickyGroup.position.set(0.19, TABLE_SURFACE_Y + 0.003, 0.73);
    stickyGroup.rotation.y = -0.16;
    const stickyBase = new THREE.Mesh(
      new THREE.PlaneGeometry(0.115, 0.115, 4, 4),
      new THREE.MeshStandardMaterial({
        map: stickyTex,
        roughness: 0.78,
        side: THREE.DoubleSide,
      }),
    );
    const posAttr = stickyBase.geometry.attributes.position;
    for (let vi = 0; vi < posAttr.count; vi++) {
      const vx = posAttr.getX(vi);
      const vy = posAttr.getY(vi);
      const curl = (vx > 0.02 && vy < -0.02 ? 0.011 : 0) + Math.sin(vx * 35 + vy * 28) * 0.0022;
      posAttr.setZ(vi, curl);
    }
    stickyBase.geometry.computeVertexNormals();
    stickyBase.rotation.x = -Math.PI / 2;
    stickyBase.castShadow = true;
    stickyGroup.add(stickyBase);
    this.scene.add(stickyGroup);

    // 3. Work ID badge on blue lanyard + face-down work smartphone
    const badgeTex = this.createBadgeTexture();
    const badgeGroup = new THREE.Group();
    badgeGroup.position.set(0.52, TABLE_SURFACE_Y, 0.72);
    badgeGroup.rotation.y = 0.24;

    const idCard = new THREE.Mesh(
      new THREE.BoxGeometry(0.068, 0.004, 0.098),
      new THREE.MeshStandardMaterial({ map: badgeTex, roughness: 0.35 }),
    );
    idCard.position.set(-0.03, 0.002, 0.02);
    idCard.castShadow = true;
    badgeGroup.add(idCard);

    const lanyardCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.03, 0.004, 0.072),
      new THREE.Vector3(-0.07, 0.005, 0.105),
      new THREE.Vector3(-0.01, 0.004, 0.115),
    ]);
    const lanyard = new THREE.Mesh(
      new THREE.TubeGeometry(lanyardCurve, 12, 0.004, 6, false),
      new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.65 }),
    );
    badgeGroup.add(lanyard);

    const faceDownPhone = new THREE.Mesh(
      new THREE.BoxGeometry(0.076, 0.009, 0.152),
      new THREE.MeshStandardMaterial({ color: '#11151e', metalness: 0.72, roughness: 0.26 }),
    );
    faceDownPhone.position.set(0.055, 0.0045, -0.01);
    faceDownPhone.rotation.y = -0.18;
    faceDownPhone.castShadow = true;
    badgeGroup.add(faceDownPhone);

    const camBump = new THREE.Mesh(
      new THREE.BoxGeometry(0.026, 0.003, 0.028),
      new THREE.MeshStandardMaterial({ color: '#07090e', metalness: 0.85, roughness: 0.18 }),
    );
    camBump.position.set(0.042, 0.010, -0.055);
    camBump.rotation.y = -0.18;
    badgeGroup.add(camBump);
    this.scene.add(badgeGroup);

    // Corner 1: Back-Left (-0.64, -0.68) — Extension power strip
    const stripGroup = new THREE.Group();
    stripGroup.position.set(-0.64, TABLE_SURFACE_Y, -0.68);
    stripGroup.rotation.y = 0.34;

    const stripBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.23, 0.028, 0.068),
      new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.38 }),
    );
    stripBody.position.y = 0.014;
    stripBody.castShadow = true;
    stripGroup.add(stripBody);

    const redRocker = new THREE.Mesh(
      new THREE.BoxGeometry(0.022, 0.008, 0.016),
      new THREE.MeshBasicMaterial({ color: '#ff2a2a' }),
    );
    redRocker.position.set(-0.085, 0.03, 0);
    stripGroup.add(redRocker);

    const adapterA = new THREE.Mesh(
      new THREE.BoxGeometry(0.042, 0.046, 0.038),
      new THREE.MeshStandardMaterial({ color: '#181b22', roughness: 0.4 }),
    );
    adapterA.position.set(-0.02, 0.045, 0);
    adapterA.castShadow = true;
    stripGroup.add(adapterA);

    const adapterB = new THREE.Mesh(
      new THREE.BoxGeometry(0.048, 0.038, 0.042),
      new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.32 }),
    );
    adapterB.position.set(0.055, 0.042, 0);
    adapterB.castShadow = true;
    stripGroup.add(adapterB);
    this.scene.add(stripGroup);

    const cordCurveA = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.65, TABLE_SURFACE_Y + 0.048, -0.67),
      new THREE.Vector3(-0.56, TABLE_SURFACE_Y + 0.008, -0.60),
      new THREE.Vector3(-0.50, TABLE_SURFACE_Y + 0.006, -0.72),
      new THREE.Vector3(-0.59, TABLE_SURFACE_Y + 0.006, -0.79),
    ]);
    const cordMeshA = new THREE.Mesh(
      new THREE.TubeGeometry(cordCurveA, 22, 0.0048, 6, false),
      cableMat,
    );
    cordMeshA.castShadow = true;
    this.scene.add(cordMeshA);

    const cordCurveB = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.73, TABLE_SURFACE_Y + 0.014, -0.70),
      new THREE.Vector3(-0.79, TABLE_SURFACE_Y + 0.010, -0.74),
      new THREE.Vector3(-0.835, TABLE_SURFACE_Y - 0.04, -0.76),
      new THREE.Vector3(-0.84, 0.42, -0.76),
    ]);
    this.scene.add(new THREE.Mesh(new THREE.TubeGeometry(cordCurveB, 18, 0.006, 6, false), cableMat));

    // Corner 2: Back-Right (+0.65, -0.66) — Late-night takeout container with wooden chopsticks & mug
    const takeout = new THREE.Group();
    takeout.position.set(0.65, TABLE_SURFACE_Y, -0.66);
    takeout.rotation.y = -0.42;

    const bentoBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.175, 0.044, 0.135),
      new THREE.MeshStandardMaterial({ color: '#1c1f26', roughness: 0.48 }),
    );
    bentoBox.position.y = 0.022;
    bentoBox.castShadow = true;
    takeout.add(bentoBox);

    const bentoLid = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.01, 0.14),
      new THREE.MeshStandardMaterial({
        color: '#e2e8f0',
        transparent: true,
        opacity: 0.52,
        roughness: 0.2,
      }),
    );
    bentoLid.position.set(0.015, 0.049, -0.01);
    bentoLid.rotation.y = 0.18;
    bentoLid.rotation.z = 0.06;
    takeout.add(bentoLid);

    const chopstickMat = new THREE.MeshStandardMaterial({ color: '#d6b384', roughness: 0.65 });
    for (let cs = 0; cs < 2; cs++) {
      const stick = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0032, 0.0022, 0.21, 6),
        chopstickMat,
      );
      stick.rotation.z = Math.PI / 2;
      stick.rotation.y = 0.12 + cs * 0.09;
      stick.position.set(0.01, 0.056, 0.02 + cs * 0.016);
      stick.castShadow = true;
      takeout.add(stick);
    }
    this.scene.add(takeout);

    this.addCeramicMug(0.74, -0.52, 1.8, '#334155', coffeeMat);

    // Corner 3: Front-Left (-0.66, +0.65) — Crumpled PRD spec sheets & crushed energy drink cans
    const prdTex = this.createPrdSheetTexture();
    for (let sh = 0; sh < 2; sh++) {
      const sheet = new THREE.Mesh(
        new THREE.PlaneGeometry(0.18, 0.23, 3, 3),
        new THREE.MeshStandardMaterial({ map: prdTex, roughness: 0.82 }),
      );
      const sp = sheet.geometry.attributes.position;
      for (let k = 0; k < sp.count; k++) {
        sp.setZ(k, Math.sin(k * 1.9 + sh) * 0.004);
      }
      sheet.geometry.computeVertexNormals();
      sheet.rotation.x = -Math.PI / 2;
      sheet.rotation.z = -0.28 + sh * 0.42;
      sheet.position.set(
        -0.65 + sh * 0.03,
        TABLE_SURFACE_Y + 0.003 + sh * 0.004,
        0.65 - sh * 0.02,
      );
      sheet.castShadow = true;
      this.scene.add(sheet);
    }

    const crushedCanMat = new THREE.MeshStandardMaterial({
      color: '#1e3a8a',
      metalness: 0.78,
      roughness: 0.32,
    });
    const canSide = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, 0.105, 12),
      crushedCanMat,
    );
    canSide.scale.set(1.12, 0.88, 0.74);
    canSide.rotation.z = Math.PI / 2;
    canSide.rotation.y = 0.55;
    canSide.position.set(-0.74, TABLE_SURFACE_Y + 0.021, 0.50);
    canSide.castShadow = true;
    this.scene.add(canSide);

    const canStanding = new THREE.Mesh(
      new THREE.CylinderGeometry(0.029, 0.029, 0.112, 14),
      new THREE.MeshStandardMaterial({ color: '#14532d', metalness: 0.75, roughness: 0.3 }),
    );
    canStanding.position.set(-0.75, TABLE_SURFACE_Y + 0.056, 0.73);
    canStanding.castShadow = true;
    this.scene.add(canStanding);

    // Corner 4: Front-Right (+0.72, +0.63) — Ceramic overtime coffee mug & sticky pad stack
    this.addCeramicMug(0.72, 0.63, -0.7, '#cbd5e1', coffeeMat);
    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(0.082, 0.015, 0.082),
      new THREE.MeshStandardMaterial({ color: '#fb7185', roughness: 0.75 }),
    );
    pad.position.set(0.74, TABLE_SURFACE_Y + 0.0075, 0.50);
    pad.rotation.y = 0.36;
    pad.castShadow = true;
    this.scene.add(pad);
  }

  private addCeramicMug(
    x: number,
    z: number,
    rotY: number,
    color: string,
    coffeeMat: THREE.MeshStandardMaterial,
  ): void {
    const mug = new THREE.Group();
    mug.position.set(x, TABLE_SURFACE_Y, z);
    mug.rotation.y = rotY;
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.34 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.04, 0.095, 16), mat);
    body.position.y = 0.0475;
    body.castShadow = true;
    mug.add(body);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0065, 8, 16, Math.PI), mat);
    handle.position.set(0.041, 0.05, 0);
    handle.rotation.z = -Math.PI / 2;
    mug.add(handle);
    const fill = new THREE.Mesh(new THREE.CircleGeometry(0.038, 14), coffeeMat);
    fill.rotation.x = -Math.PI / 2;
    fill.position.y = 0.086;
    mug.add(fill);
    this.scene.add(mug);
  }

  // =========================================================================
  // 2. Mode-Aware Table Centerpiece + Diegetic Brushed-Brass Target Stand
  // =========================================================================

  private buildCenterpieces(): void {
    // --- Card Mode Group ---
    this.cardModeGroup.position.set(0, TABLE_SURFACE_Y + 0.003, 0);
    this.scene.add(this.cardModeGroup);

    // 1. Gilded 3D Draw Deck Stack (back-left of leather mat so Target Stand sits cleanly in front-left!)
    this.deckGroup.position.set(-0.35, 0, -0.25);
    for (let i = 0; i < 9; i++) {
      const card = new THREE.Mesh(this.sharedCardGeo, [
        this.sharedCardEdgeMat,
        this.sharedCardEdgeMat,
        this.sharedCardBackMat,
        this.sharedCardBackMat,
        this.sharedCardEdgeMat,
        this.sharedCardEdgeMat,
      ]);
      card.position.set((i % 2) * 0.0018, 0.002 + i * 0.0044, ((i + 1) % 2) * 0.0018);
      card.rotation.y = 0.16 + (i - 4) * 0.01;
      card.castShadow = true;
      card.receiveShadow = true;
      this.deckGroup.add(card);
    }
    this.cardModeGroup.add(this.deckGroup);

    // 2. Physical Illuminated Brushed-Brass "本轮主牌 / TARGET" Dossier Stand (`targetStandGroup`)
    this.buildTargetCardStand();
    this.cardModeGroup.add(this.targetStandGroup);

    // 3. Center Active Played Pile & Dramatic Reveal Spotlight
    this.cardModeGroup.add(this.pileGroup);
    this.dealingGroup.position.y = TABLE_SURFACE_Y;
    this.cardModeGroup.add(this.dealingGroup);

    this.revealSpotLight = new THREE.PointLight('#ffe2a8', 0, 1.9, 1.35);
    this.revealSpotLight.visible = !this.isSoftWebGL;
    this.revealSpotLight.position.set(0.06, 0.44, 0.36);
    this.cardModeGroup.add(this.revealSpotLight);

    this.crimsonGlowLight = new THREE.PointLight('#ef4444', 0, 2.4);
    this.crimsonGlowLight.visible = !this.isSoftWebGL;
    this.crimsonGlowLight.position.set(0.06, 0.36, 0.08);
    this.cardModeGroup.add(this.crimsonGlowLight);

    this.crimsonRingMat = new THREE.MeshBasicMaterial({
      color: '#ef4444',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const crimsonRing = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.44, 40),
      this.crimsonRingMat,
    );
    crimsonRing.rotation.x = -Math.PI / 2;
    crimsonRing.position.set(0.05, 0.003, 0.08);
    this.cardModeGroup.add(crimsonRing);

    // Populate initial Lobby 3-card showcase fan so the table immediately showcases bespoke cards!
    this.populateLobbyShowcaseFan();

    // --- Dice Mode Group ---
    this.diceModeGroup.visible = false;
    this.scene.add(this.diceModeGroup);
    this.diceModeGroup.add(this.diceRevealGroup);
    this.diceModeGroup.add(this.energyDrinkGroup);

    const leatherMat = new THREE.MeshStandardMaterial({
      color: '#1b1412',
      roughness: 0.58,
      metalness: 0.1,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: '#d4a359',
      metalness: 0.85,
      roughness: 0.28,
    });

    for (let rel = 0; rel < 4; rel++) {
      const anchor = REL_SEAT_LAYOUT[rel].tableAnchor;
      const cupGroup = new THREE.Group();
      cupGroup.position.set(anchor[0], anchor[1] + 0.002, anchor[2]);

      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.062, 0.08, 0.17, 24),
        leatherMat,
      );
      body.position.y = 0.085;
      body.castShadow = true;
      body.receiveShadow = true;
      cupGroup.add(body);

      const topBand = new THREE.Mesh(new THREE.TorusGeometry(0.063, 0.005, 8, 24), trimMat);
      topBand.rotation.x = Math.PI / 2;
      topBand.position.y = 0.165;
      cupGroup.add(topBand);

      const bottomBand = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.005, 8, 24), trimMat);
      bottomBand.rotation.x = Math.PI / 2;
      bottomBand.position.y = 0.008;
      cupGroup.add(bottomBand);

      this.diceModeGroup.add(cupGroup);
      this.diceCups.set(rel, {
        group: cupGroup,
        basePos: new THREE.Vector3(anchor[0], anchor[1] + 0.002, anchor[2]),
        shakeTimer: 0,
        lifted: false,
      });
    }

    // --- Active Turn Feathered Warm Spotlight Pool Decal (Zero flat CAD cyan circle!) ---
    const turnSpotCanvas = document.createElement('canvas');
    turnSpotCanvas.width = 256;
    turnSpotCanvas.height = 256;
    const tctx = turnSpotCanvas.getContext('2d');
    if (tctx) {
      const grad = tctx.createRadialGradient(128, 128, 8, 128, 128, 122);
      grad.addColorStop(0.0, 'rgba(255, 232, 178, 0.42)');
      grad.addColorStop(0.45, 'rgba(255, 198, 105, 0.24)');
      grad.addColorStop(0.78, 'rgba(245, 158, 11, 0.07)');
      grad.addColorStop(1.0, 'rgba(245, 158, 11, 0.0)');
      tctx.fillStyle = grad;
      tctx.fillRect(0, 0, 256, 256);
      tctx.strokeStyle = 'rgba(255, 226, 162, 0.28)';
      tctx.lineWidth = 1.6;
      tctx.setLineDash([12, 18]);
      tctx.beginPath();
      tctx.arc(128, 128, 86, 0, Math.PI * 2);
      tctx.stroke();
    }
    const turnSpotTex = this.registerTexture(new THREE.CanvasTexture(turnSpotCanvas));
    this.turnRingMat = new THREE.MeshBasicMaterial({
      map: turnSpotTex,
      color: '#f59e0b',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.turnRingMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.48, 0.48),
      this.turnRingMat,
    );
    this.turnRingMesh.rotation.x = -Math.PI / 2;
    this.turnRingMesh.position.set(0, TABLE_SURFACE_Y + 0.0042, 0);
    this.scene.add(this.turnRingMesh);
  }

  private buildTargetCardStand(): void {
    // Positioned front-left on leather mat, angled rotY = +0.34 toward seated player camera at +Z
    this.targetStandGroup.position.set(-0.37, 0, -0.06);
    this.targetStandGroup.rotation.y = 0.32;
    this.targetStandGroup.scale.setScalar(0.66);
    this.targetStandGroup.visible = false;

    const brushedBrassMat = new THREE.MeshStandardMaterial({
      color: '#d8a95c',
      emissive: '#4d2b06',
      emissiveIntensity: 0.20,
      metalness: 0.88,
      roughness: 0.24,
    });
    const obsidianBaseMat = new THREE.MeshStandardMaterial({
      color: '#101624',
      metalness: 0.65,
      roughness: 0.34,
    });
    this.targetStandAccentMat = new THREE.MeshStandardMaterial({
      color: '#dc2626',
      emissive: '#dc2626',
      emissiveIntensity: 1.25,
      roughness: 0.25,
      metalness: 0.4,
    });

    // Stepped weighted brass & obsidian dossier plinth
    const lowerPlinth = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.014, 0.145),
      obsidianBaseMat,
    );
    lowerPlinth.position.set(0, 0.007, 0.01);
    lowerPlinth.castShadow = true;
    lowerPlinth.receiveShadow = true;
    this.targetStandGroup.add(lowerPlinth);

    const brassDeck = new THREE.Mesh(
      new THREE.BoxGeometry(0.264, 0.012, 0.128),
      brushedBrassMat,
    );
    brassDeck.position.set(0, 0.019, 0.008);
    brassDeck.castShadow = true;
    this.targetStandGroup.add(brassDeck);

    // Glowing color-coded accent bar along front base
    const accentLedBar = new THREE.Mesh(
      new THREE.BoxGeometry(0.258, 0.006, 0.010),
      this.targetStandAccentMat,
    );
    accentLedBar.position.set(0, 0.014, 0.074);
    this.targetStandGroup.add(accentLedBar);

    // Angled front brass nameplate (`TARGET · PRD` / `DDL` / `RPT` + `本轮主牌`)
    this.targetPlaqueCanvas = document.createElement('canvas');
    this.targetPlaqueCanvas.width = 512;
    this.targetPlaqueCanvas.height = 128;
    this.targetPlaqueCtx = this.targetPlaqueCanvas.getContext('2d');
    this.targetPlaqueTex = this.registerTexture(new THREE.CanvasTexture(this.targetPlaqueCanvas));
    this.targetPlaqueTex.colorSpace = THREE.SRGBColorSpace;
    this.targetPlaqueTex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 1);

    const plaqueBacking = new THREE.Mesh(
      new THREE.BoxGeometry(0.246, 0.056, 0.012),
      brushedBrassMat,
    );
    plaqueBacking.position.set(0, 0.036, 0.058);
    plaqueBacking.rotation.x = -0.62;
    this.targetStandGroup.add(plaqueBacking);

    const plaqueFace = new THREE.Mesh(
      new THREE.PlaneGeometry(0.236, 0.048),
      new THREE.MeshBasicMaterial({ map: this.targetPlaqueTex }),
    );
    plaqueFace.position.set(0, 0.039, 0.0645);
    plaqueFace.rotation.x = -0.62;
    this.targetStandGroup.add(plaqueFace);

    // Brushed-brass easel cradle holding 1.18x upright-tilted (~58° toward player) 3D Target Card
    this.targetStandCradle.position.set(0, 0.026, -0.006);
    this.targetStandGroup.add(this.targetStandCradle);

    // Front brass lip channel
    const lipChannel = new THREE.Mesh(
      new THREE.BoxGeometry(0.255, 0.016, 0.022),
      brushedBrassMat,
    );
    lipChannel.position.set(0, 0.010, 0.022);
    this.targetStandCradle.add(lipChannel);

    // Dual brass rear easel struts + top brass finial bar behind the tilted card
    for (const sx of [-0.092, 0.092]) {
      const strut = new THREE.Mesh(
        new THREE.BoxGeometry(0.014, 0.28, 0.010),
        brushedBrassMat,
      );
      strut.position.set(sx, 0.135, -0.055);
      strut.rotation.x = -0.56;
      strut.castShadow = true;
      this.targetStandCradle.add(strut);

      const backLeg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.005, 0.005, 0.16, 8),
        brushedBrassMat,
      );
      backLeg.position.set(sx, 0.072, -0.072);
      backLeg.rotation.x = 0.35;
      this.targetStandCradle.add(backLeg);
    }

    const brassFrameBack = new THREE.Mesh(
      new THREE.BoxGeometry(0.254, 0.006, 0.356),
      brushedBrassMat,
    );
    // rotation.x = +1.01 rad (~58°) tilts the +Y face cleanly upright toward the +Z seated player!
    brassFrameBack.rotation.x = 1.01;
    brassFrameBack.position.set(0, 0.155, -0.066);
    brassFrameBack.castShadow = true;
    this.targetStandCradle.add(brassFrameBack);

    this.targetStandFaceMat = new THREE.MeshStandardMaterial({
      map: this.getCardFaceTexture('PRD'),
      roughness: 0.30,
      metalness: 0.06,
      emissive: '#ffffff',
      emissiveMap: this.getCardFaceTexture('PRD'),
      emissiveIntensity: 0.22,
    });

    this.targetStandCardMesh = new THREE.Mesh(this.sharedCardGeo, [
      this.latestCardEdgeMat,
      this.latestCardEdgeMat,
      this.targetStandFaceMat,
      this.sharedCardBackMat,
      this.latestCardEdgeMat,
      this.latestCardEdgeMat,
    ]);
    this.targetStandCardMesh.scale.set(1.18, 1.18, 1.18);
    this.targetStandCardMesh.rotation.x = 1.01;
    this.targetStandCardMesh.position.set(0, 0.158, -0.060);
    this.targetStandCardMesh.castShadow = true;
    this.targetStandCradle.add(this.targetStandCardMesh);

    // Dedicated warm-gold key pin-light illuminating the upright Target Card face & brass stand
    this.targetStandLight = new THREE.PointLight('#ffd48c', 2.0, 1.35, 1.5);
    this.targetStandLight.visible = !this.isSoftWebGL;
    this.targetStandLight.position.set(0.05, 0.28, 0.24);
    this.targetStandGroup.add(this.targetStandLight);

    this.updateTargetStandCard('PRD', false);
  }

  private updateTargetStandCard(targetCard: TargetCardType, animatePulse: boolean): void {
    this.currentTargetCard = targetCard;
    const spec = CARD_VISUAL_SPECS[targetCard] ?? CARD_VISUAL_SPECS.PRD;
    const faceTex = this.getCardFaceTexture(targetCard);

    this.targetStandFaceMat.map = faceTex;
    this.targetStandFaceMat.emissiveMap = faceTex;
    this.targetStandFaceMat.needsUpdate = true;

    this.targetStandAccentMat.color.set(spec.accent);
    this.targetStandAccentMat.emissive.set(spec.accent);

    if (this.targetPlaqueCtx && this.targetPlaqueTex) {
      const ctx = this.targetPlaqueCtx;
      ctx.fillStyle = '#0a0e17';
      ctx.fillRect(0, 0, 512, 128);

      ctx.strokeStyle = spec.accent;
      ctx.lineWidth = 8;
      ctx.strokeRect(6, 6, 500, 116);

      ctx.fillStyle = spec.accent;
      ctx.fillRect(14, 14, 152, 100);

      ctx.fillStyle = spec.badgeTextCol;
      ctx.font = '900 48px "Inter", "Arial Black", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(spec.badge, 90, 66);

      ctx.fillStyle = '#fde68a';
      ctx.font = '800 22px "Noto Sans SC", monospace';
      ctx.textAlign = 'left';
      ctx.fillText('本局真牌 · TRUE CARD', 184, 42);

      ctx.fillStyle = '#ffffff';
      ctx.font = '900 42px "Noto Sans SC", "PingFang SC", sans-serif';
      ctx.fillText(spec.titleZh, 184, 88);

      this.targetPlaqueTex.needsUpdate = true;
    }

    if (animatePulse) {
      this.targetStandPulse = 1.0;
    }
  }

  private populateLobbyShowcaseFan(): void {
    this.clearPileCards();
    this.lobbyShowcaseShown = true;
    this.targetStandGroup.visible = false;

    const demoCards: Array<{ type: CardType; faceUp: boolean; x: number; z: number; rotY: number }> = [
      { type: 'DDL', faceUp: false, x: -0.04, z: 0.04, rotY: 0.22 },
      { type: 'PRD', faceUp: true, x: 0.09, z: 0.08, rotY: -0.06 },
      { type: 'REPORT', faceUp: true, x: 0.23, z: 0.11, rotY: -0.28 },
    ];

    demoCards.forEach((dc, idx) => {
      const topMat = dc.faceUp
        ? new THREE.MeshStandardMaterial({
            map: this.getCardFaceTexture(dc.type),
            roughness: 0.34,
            metalness: 0.06,
          })
        : this.sharedCardBackMat;
      const mesh = new THREE.Mesh(this.sharedCardGeo, [
        this.latestCardEdgeMat,
        this.latestCardEdgeMat,
        topMat,
        this.sharedCardBackMat,
        this.latestCardEdgeMat,
        this.latestCardEdgeMat,
      ]);
      mesh.position.set(dc.x, 0.004 + idx * 0.0048, dc.z);
      mesh.rotation.y = dc.rotY;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.pileGroup.add(mesh);
    });
  }

  private syncCardCenterpiece(
    state: PublicGameState,
    lastPlayChanged: boolean,
    revealChanged: boolean,
  ): void {
    if (state.phase === 'lobby') {
      this.revealLightTarget = 0;
      if (!this.lobbyShowcaseShown) {
        this.populateLobbyShowcaseFan();
      }
      return;
    }

    if (this.lobbyShowcaseShown) {
      this.clearPileCards();
      this.lobbyShowcaseShown = false;
    }

    const isReveal = state.phase === 'reveal' && state.reveal && state.reveal.cards.length > 0;

    if (isReveal && state.reveal) {
      this.revealLightTarget = 1.0;
      if (revealChanged || this.prevPhase !== 'reveal') {
        this.clearPileCards();
        const cards = state.reveal.cards;
        const hasCrimson =
          state.reveal.specialTrigger === 'DEVIL' ||
          state.reveal.specialTrigger === 'CHAOS' ||
          cards.includes('DEVIL') ||
          cards.includes('CHAOS');

        if (hasCrimson) {
          this.crimsonPulseTarget = 1.0;
        }

        // Dramatic Elevated & Tilted Reveal Fan (`z = +0.20, y = +0.092, ~28°` toward player camera!)
        const total = cards.length;
        const spacing = total <= 2 ? 0.245 : 0.228;
        const centerX = 0.08;

        cards.forEach((cardType, i) => {
          const faceTex = this.getCardFaceTexture(cardType);
          const isSpecial = cardType === 'DEVIL' || cardType === 'CHAOS' || cardType === 'MASTER';
          const faceMat = new THREE.MeshStandardMaterial({
            map: faceTex,
            emissiveMap: faceTex,
            emissive: isSpecial ? '#fca5a5' : '#fff7ed',
            emissiveIntensity: isSpecial ? 0.36 : 0.20,
            roughness: 0.30,
            metalness: 0.05,
          });
          const mesh = new THREE.Mesh(this.sharedCardGeo, [
            this.latestCardEdgeMat,
            this.latestCardEdgeMat,
            faceMat,
            this.sharedCardBackMat,
            this.latestCardEdgeMat,
            this.latestCardEdgeMat,
          ]);

          const offsetIdx = i - (total - 1) / 2;
          const endPos = new THREE.Vector3(
            centerX + offsetIdx * spacing,
            0.092 + Math.abs(offsetIdx) * -0.004,
            0.20 + Math.abs(offsetIdx) * 0.014,
          );
          const endRotX = 0.49; // ~28° upright tilt directly facing local player camera at +Z!
          const endRotY = -offsetIdx * 0.11;
          const endRotZ = -offsetIdx * 0.07;

          const startPos = new THREE.Vector3(centerX + offsetIdx * 0.08, 0.02, 0.08);
          mesh.position.copy(startPos);
          mesh.rotation.set(0.05, endRotY, 0);
          mesh.castShadow = true;

          this.animatedCards.push({
            mesh,
            startPos,
            endPos,
            startRotX: 0.05,
            endRotX,
            startRotY: endRotY,
            endRotY,
            startRotZ: 0,
            endRotZ,
            progress: 0,
            duration: 0.28 + i * 0.06,
            isCrimson: hasCrimson,
          });

          this.pileGroup.add(mesh);
        });
      }
      return;
    }

    this.revealLightTarget = 0;

    if (
      state.pileCount === 0 ||
      state.pileCount < this.prevPileCount ||
      this.prevPhase === 'reveal'
    ) {
      this.clearPileCards();
      this.crimsonPulseTarget = 0;
    }

    const desiredCount = Math.min(18, state.pileCount);
    const latestPlayCount = Math.max(0, Math.min(3, state.lastPlay?.count ?? 0));

    // Rebuild or append pile so older cards form a neat base stack while the latest 1..3 played cards
    // fan clearly forward at z = +0.10 with warm gilded rims so you can count 1, 2, or 3 at a glance!
    if (lastPlayChanged || desiredCount !== this.pileGroup.children.length) {
      const prevExistingCount = lastPlayChanged
        ? Math.max(0, desiredCount - latestPlayCount)
        : desiredCount;
      this.clearPileCards();

      const fromSeat = state.lastPlay?.seat ?? state.turnSeat;
      const rel = (fromSeat - this.mySeat + 4) % 4;
      const anchor = REL_SEAT_LAYOUT[rel]?.tableAnchor ?? [0, TABLE_SURFACE_Y, 0.68];
      const isDevilOrChaos = state.gameMode === 'devil' || state.gameMode === 'chaos';

      const olderCount = Math.max(0, desiredCount - latestPlayCount);

      // 1. Older played pile underneath (compact neat stack at x = +0.06, z = +0.03)
      for (let i = 0; i < olderCount; i++) {
        const mesh = new THREE.Mesh(this.sharedCardGeo, [
          this.sharedCardEdgeMat,
          this.sharedCardEdgeMat,
          this.sharedCardBackMat,
          this.sharedCardBackMat,
          this.sharedCardEdgeMat,
          this.sharedCardEdgeMat,
        ]);
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        const jitterX = (((i * 37) % 9) - 4) * 0.005;
        const jitterZ = (((i * 53) % 9) - 4) * 0.005;
        mesh.position.set(0.06 + jitterX, 0.003 + i * 0.004, 0.03 + jitterZ);
        mesh.rotation.y = (((i * 29) % 11) - 5) * 0.055;
        this.pileGroup.add(mesh);
      }

      // 2. Latest 1, 2, or 3 slammed cards — styled with thrower's equipped Cosmetic Series rim/trail!
      const throwerSeatObj = state.seats[fromSeat];
      const throwerOutfit = throwerSeatObj ? getOutfit(throwerSeatObj.outfitId) : null;
      const customEdgeMat =
        throwerOutfit && throwerOutfit.seriesKey !== 'classic'
          ? new THREE.MeshStandardMaterial({
              color: throwerOutfit.trailColor,
              emissive: throwerOutfit.trailColor,
              emissiveIntensity: 0.75,
              roughness: 0.25,
            })
          : this.latestCardEdgeMat;
      if (lastPlayChanged && throwerOutfit?.seriesKey === 'crimson') {
        this.crimsonPulseTarget = Math.max(this.crimsonPulseTarget, 0.85);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.036);
        this.shakeDecay = 4.2;
      }

      const baseTopY = 0.004 + olderCount * 0.004 + (olderCount > 0 ? 0.006 : 0);
      for (let k = 0; k < desiredCount - olderCount; k++) {
        const globalIdx = olderCount + k;
        const fanCount = desiredCount - olderCount;
        const fanOffset = k - (fanCount - 1) / 2;

        const mesh = new THREE.Mesh(this.sharedCardGeo, [
          customEdgeMat,
          customEdgeMat,
          this.sharedCardBackMat,
          this.sharedCardBackMat,
          customEdgeMat,
          customEdgeMat,
        ]);
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        const endPos = new THREE.Vector3(
          0.08 + fanOffset * 0.122,
          baseTopY + k * 0.0048,
          0.10 + Math.abs(fanOffset) * 0.012,
        );
        const endRotY = -fanOffset * 0.14;

        if (lastPlayChanged && globalIdx >= prevExistingCount) {
          const startPos = new THREE.Vector3(anchor[0] * 0.92, 0.022, anchor[2] * 0.92);
          mesh.position.copy(startPos);
          mesh.rotation.y = endRotY - 0.55;
          this.animatedCards.push({
            mesh,
            startPos,
            endPos,
            startRotX: -0.04,
            endRotX: 0,
            startRotY: endRotY - 0.9,
            endRotY,
            startRotZ: 0,
            endRotZ: 0,
            progress: 0,
            duration: 0.30 + k * 0.065,
            isCrimson: isDevilOrChaos,
          });
        } else {
          mesh.position.copy(endPos);
          mesh.rotation.y = endRotY;
        }
        this.pileGroup.add(mesh);
      }

      if (lastPlayChanged && isDevilOrChaos) {
        this.crimsonPulseTarget = Math.max(this.crimsonPulseTarget, 0.72);
      }
    }
  }

  private clearDealingCards(): void {
    while (this.dealingGroup.children.length > 0) {
      this.dealingGroup.remove(this.dealingGroup.children[0]);
    }
    this.dealingCards = [];
  }

  /**
   * Physical 20-card round-start staggered dealing animation from the center deck to all alive seats!
   * Starts at +1.25s right after the centerpiece True Card flip lands into the brass stand.
   */
  private triggerRoundDealFlight(state: PublicGameState): void {
    this.clearDealingCards();
    const alive = state.seats.filter((s) => s.alive);
    if (alive.length === 0) return;

    const cardsPerSeat = state.gameMode === 'chaos' ? 3 : 5;
    const deckOrigin = new THREE.Vector3(-0.19, 0.036, -0.17);
    let orderIdx = 0;

    for (let c = 0; c < cardsPerSeat; c++) {
      for (let sIdx = 0; sIdx < alive.length; sIdx++) {
        const seatObj = alive[(sIdx + state.turnSeat) % alive.length];
        const rel = (seatObj.seat - this.mySeat + 4) % 4;
        const anchor = REL_SEAT_LAYOUT[rel]?.tableAnchor ?? [0, TABLE_SURFACE_Y, 0.56];
        const spread = (c - (cardsPerSeat - 1) / 2) * 0.045;
        const endPos = new THREE.Vector3(
          anchor[0] * 0.94 + (rel === 0 || rel === 2 ? spread : 0),
          0.012,
          anchor[2] * 0.94 + (rel === 1 || rel === 3 ? spread : 0),
        );

        const mesh = new THREE.Mesh(this.sharedCardGeo, [
          this.latestCardEdgeMat,
          this.latestCardEdgeMat,
          this.sharedCardBackMat,
          this.sharedCardBackMat,
          this.latestCardEdgeMat,
          this.latestCardEdgeMat,
        ]);
        mesh.position.copy(deckOrigin);
        mesh.visible = false;
        this.dealingGroup.add(mesh);

        this.dealingCards.push({
          mesh,
          startPos: deckOrigin.clone(),
          endPos,
          startRotY: 0.05,
          endRotY: rel * (Math.PI / 2) + Math.PI,
          delay: 1.82 + orderIdx * 0.064,
          elapsed: 0,
          duration: 0.27,
          soundPlayed: false,
        });
        orderIdx++;
      }
    }
  }

  private clearPileCards(): void {
    while (this.pileGroup.children.length > 0) {
      const child = this.pileGroup.children[0] as THREE.Mesh;
      this.pileGroup.remove(child);
      if (Array.isArray(child.material)) {
        for (const m of child.material) {
          if (
            m !== this.sharedCardBackMat &&
            m !== this.sharedCardEdgeMat &&
            m !== this.latestCardEdgeMat
          ) {
            m.dispose();
          }
        }
      }
    }
    this.animatedCards = [];
  }

  private syncDiceCenterpiece(
    state: PublicGameState,
    newRound: boolean,
    bidChanged: boolean,
    diceRevealChanged: boolean,
  ): void {
    const isDiceReveal = state.phase === 'dice_reveal' && !!state.diceReveal;

    for (const s of state.seats) {
      const rel = (s.seat - this.mySeat + 4) % 4;
      const cup = this.diceCups.get(rel);
      if (!cup) continue;
      cup.group.visible = s.alive;
      cup.lifted = isDiceReveal && s.alive;

      if (newRound && s.alive) {
        cup.shakeTimer = 0.72;
      } else if (bidChanged && state.currentBid?.seat === s.seat && s.alive) {
        cup.shakeTimer = 0.55;
      }
    }

    if (isDiceReveal && state.diceReveal) {
      if (diceRevealChanged || this.prevPhase !== 'dice_reveal') {
        this.clearGroupMeshes(this.diceRevealGroup, false);
        const allDice = state.diceReveal.allDice;

        for (const s of state.seats) {
          const diceVals = allDice[s.seat];
          if (!diceVals || diceVals.length === 0) continue;
          const rel = (s.seat - this.mySeat + 4) % 4;
          const anchor = REL_SEAT_LAYOUT[rel]?.tableAnchor ?? [0, TABLE_SURFACE_Y, 0.68];
          const rotY = REL_SEAT_LAYOUT[rel]?.rotY ?? 0;

          const tx = Math.cos(rotY);
          const tz = -Math.sin(rotY);
          const inX = -anchor[0] * 0.28;
          const inZ = -anchor[2] * 0.28;

          diceVals.forEach((val, idx) => {
            const die = new THREE.Mesh(this.sharedDiceGeo, this.diceMaterials);
            const offset = (idx - (diceVals.length - 1) / 2) * 0.088;
            die.position.set(
              anchor[0] + inX + tx * offset,
              TABLE_SURFACE_Y + 0.034,
              anchor[2] + inZ + tz * offset,
            );
            this.orientDieFaceUp(die, val, (s.seat * 1.3 + idx * 0.7) % (Math.PI * 2));
            die.castShadow = true;
            die.receiveShadow = true;
            this.diceRevealGroup.add(die);
          });
        }
      }
    } else if (this.diceRevealGroup.children.length > 0) {
      this.clearGroupMeshes(this.diceRevealGroup, false);
    }

    const drinksKey = state.seats.map((s) => `${s.seat}:${getDrinkCount(s)}`).join('|');
    if (drinksKey !== this.prevDrinksKey) {
      this.prevDrinksKey = drinksKey;
      this.clearGroupMeshes(this.energyDrinkGroup, true);

      for (const s of state.seats) {
        const count = getDrinkCount(s);
        if (count <= 0) continue;
        const rel = (s.seat - this.mySeat + 4) % 4;
        const anchor = REL_SEAT_LAYOUT[rel]?.tableAnchor;
        if (!anchor) continue;
        const rotY = REL_SEAT_LAYOUT[rel].rotY;
        const rightX = Math.cos(rotY);
        const rightZ = -Math.sin(rotY);

        for (let c = 0; c < Math.min(3, count); c++) {
          const can = this.createEnergyDrinkCan();
          const sideDist = 0.21 + c * 0.082;
          can.position.set(
            anchor[0] + rightX * sideDist,
            TABLE_SURFACE_Y + 0.002,
            anchor[2] + rightZ * sideDist,
          );
          this.energyDrinkGroup.add(can);
        }
      }
    }
  }

  private orientDieFaceUp(die: THREE.Mesh, face: number, spinY: number): void {
    die.rotation.order = 'YXZ';
    switch (face) {
      case 1:
        die.rotation.set(0, spinY, 0);
        break;
      case 6:
        die.rotation.set(Math.PI, spinY, 0);
        break;
      case 2:
        die.rotation.set(-Math.PI / 2, spinY, 0);
        break;
      case 5:
        die.rotation.set(Math.PI / 2, spinY, 0);
        break;
      case 3:
        die.rotation.set(0, spinY, Math.PI / 2);
        break;
      case 4:
        die.rotation.set(0, spinY, -Math.PI / 2);
        break;
      default:
        die.rotation.set(0, spinY, 0);
    }
  }

  private createEnergyDrinkCan(): THREE.Group {
    const g = new THREE.Group();
    const canBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 0.118, 16),
      new THREE.MeshStandardMaterial({
        color: '#14532d',
        emissive: '#39ff14',
        emissiveIntensity: 0.55,
        metalness: 0.65,
        roughness: 0.28,
      }),
    );
    canBody.position.y = 0.059;
    canBody.castShadow = true;
    g.add(canBody);

    const glowBand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0332, 0.0332, 0.038, 16),
      new THREE.MeshStandardMaterial({
        color: '#86efac',
        emissive: '#39ff14',
        emissiveIntensity: 1.7,
        roughness: 0.2,
      }),
    );
    glowBand.position.y = 0.062;
    g.add(glowBand);

    const lid = new THREE.Mesh(
      new THREE.CylinderGeometry(0.029, 0.031, 0.008, 16),
      new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.9, roughness: 0.2 }),
    );
    lid.position.y = 0.12;
    g.add(lid);

    const halo = new THREE.Mesh(
      new THREE.RingGeometry(0.035, 0.068, 20),
      new THREE.MeshBasicMaterial({
        color: '#39ff14',
        transparent: true,
        opacity: 0.35,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.003;
    g.add(halo);

    return g;
  }

  private updateTurnSpotlight(state: PublicGameState): void {
    const isPhonePhase = state.phase === 'phone_check' || state.phase === 'phone_result';
    const activeSeat = isPhonePhase ? (state.punishedSeat ?? state.turnSeat) : state.turnSeat;
    const seatObj = state.seats[activeSeat];
    if (!seatObj || !seatObj.alive || state.phase === 'lobby' || state.phase === 'ended') {
      this.turnRingMat.opacity = 0;
      return;
    }

    const rel = (activeSeat - this.mySeat + 4) % 4;
    const anchor = REL_SEAT_LAYOUT[rel]?.tableAnchor;
    if (!anchor) return;
    this.turnRingTargetPos.set(anchor[0], TABLE_SURFACE_Y + 0.005, anchor[2]);

    if (isPhonePhase) {
      this.turnRingMat.color.set('#ef4444');
    } else if (state.gameMode === 'dice') {
      this.turnRingMat.color.set('#f59e0b');
    } else if (state.gameMode === 'devil' || state.gameMode === 'chaos') {
      this.turnRingMat.color.set('#fb7185');
    } else {
      this.turnRingMat.color.set('#f59e0b');
    }
  }

  // =========================================================================
  // 3. Realistic 1:7.5 Character Loading, Prop Anchoring & Animations
  // =========================================================================

  private loadGlb(path: string): Promise<GLTF> {
    const url = path.startsWith('/') ? path : `/${path}`;
    let p = this.glbCache.get(url);
    if (!p) {
      p = this.loader.loadAsync(url);
      this.glbCache.set(url, p);
    }
    return p;
  }

  private prepareGlbClone(obj: THREE.Object3D, preserveNormals = true): void {
    optimizeTreeForSoftwareWebGL(obj, this.isSoftWebGL, preserveNormals);
    obj.traverse((child) => {
      child.userData.isGlbAsset = true;
      if ((child as THREE.Mesh).isMesh) {
        child.castShadow = !this.isSoftWebGL;
        child.receiveShadow = !this.isSoftWebGL;
      }
    });
  }

  private computeRightHandLocalAnchor(rightArm: THREE.Object3D): THREE.Vector3 {
    const fallback = new THREE.Vector3(0.02, -0.25, 0.34);
    try {
      rightArm.updateMatrixWorld(true);
      const invArm = rightArm.matrixWorld.clone().invert();
      const box = new THREE.Box3();
      const scratch = new THREE.Vector3();
      let hasPoints = false;

      rightArm.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return;
        const pos = mesh.geometry.attributes.position;
        const step = Math.max(1, Math.floor(pos.count / 96));
        for (let i = 0; i < pos.count; i += step) {
          scratch.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).applyMatrix4(invArm);
          box.expandByPoint(scratch);
          hasPoints = true;
        }
      });

      if (!hasPoints || box.isEmpty()) return fallback;
      const cx = THREE.MathUtils.clamp((box.min.x + box.max.x) * 0.5, -0.08, 0.08);
      const cy = THREE.MathUtils.clamp(box.min.y + 0.04, -0.35, -0.15);
      const cz = THREE.MathUtils.clamp(box.max.z - 0.03, 0.22, 0.44);
      return new THREE.Vector3(cx, cy, cz);
    } catch {
      return fallback;
    }
  }

  private computeHeadCrownOffset(headMount: THREE.Object3D): number {
    try {
      headMount.updateMatrixWorld(true);
      const mountWorldPos = new THREE.Vector3();
      headMount.getWorldPosition(mountWorldPos);
      const box = new THREE.Box3().setFromObject(headMount);
      if (box.isEmpty()) return 0.29;
      const crownAboveMount = box.max.y - mountWorldPos.y + 0.055;
      return THREE.MathUtils.clamp(crownAboveMount, 0.26, 0.35);
    } catch {
      return 0.29;
    }
  }

  private async loadAvatarRig(seat: PublicSeat): Promise<AvatarRig> {
    const ch = getCharacter(seat.charId);
    const out = getOutfit(seat.outfitId);
    const [headGltf, bodyGltf, laptopGltf, phoneGltf] = await Promise.all([
      this.loadGlb(ch.assetKey),
      this.loadGlb(out.assetKey),
      this.loadGlb('models/props/laptop.glb'),
      this.loadGlb('models/props/phone.glb'),
    ]);

    const root = new THREE.Group();

    // Multi-part sculpted dark-mesh executive office chair (1:7.5 realistic proportions)
    const executiveChair = this.createErgonomicChair(true);
    root.add(executiveChair);

    const body = cloneGltfSceneSafe(bodyGltf.scene);
    this.prepareGlbClone(body, true);
    applyOutfitSeriesFinish(body, out);
    root.add(body);

    const bones = resolveAvatarBones(body);
    const headMount = bones.headNode ?? new THREE.Group();
    if (!headMount.parent) {
      headMount.position.set(0, 1.14, 0.01);
      root.add(headMount);
    }
    const headBaseY = headMount.position.y;
    if (!bones.hasBuiltInHead) {
      const head = cloneGltfSceneSafe(headGltf.scene);
      this.prepareGlbClone(head, true);
      headMount.add(head);
    }

    // Spawn character's unique 3D signature personal prop on the walnut table beside their right hand!
    const sigProp = createSignaturePropMesh(ch.signatureProp);
    sigProp.position.set(-0.26, TABLE_SURFACE_Y + 0.002, 0.54);
    root.add(sigProp);

    if (out.seriesKey === 'crimson') {
      const dealerAura = new THREE.Mesh(
        this.sharedStareRingGeo,
        new THREE.MeshBasicMaterial({
          color: '#ef4444',
          transparent: true,
          opacity: 0.28,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      dealerAura.rotation.x = -Math.PI / 2;
      dealerAura.position.set(0, TABLE_SURFACE_Y + 0.004, 0.50);
      root.add(dealerAura);
    }

    const headCrownOffset = this.computeHeadCrownOffset(headMount);

    const leftArm = bones.leftArmNode ?? new THREE.Group();
    const rightArm = bones.rightArmNode ?? new THREE.Group();

    // Smartphone prop anchored dynamically to RightArm's hand tip bounding box (or (0.02, -0.25, 0.34))
    const handAnchor = this.computeRightHandLocalAnchor(rightArm);
    const phoneRoot = phoneGltf.scene.clone(true);
    this.prepareGlbClone(phoneRoot, false);
    phoneRoot.position.copy(handAnchor);
    phoneRoot.rotation.set(-0.25, 0, 0);
    phoneRoot.visible = false;
    rightArm.add(phoneRoot);

    const phoneLight = new THREE.PointLight('#38bdf8', 0, 1.45);
    phoneLight.visible = !this.isSoftWebGL;
    phoneLight.position.set(handAnchor.x, handAnchor.y + 0.08, handAnchor.z - 0.03);
    rightArm.add(phoneLight);

    // Comedic Overtime Laptop hoisted onto 1:7.5 shoulder (~1.14m) on elimination
    const laptopRoot = laptopGltf.scene.clone(true);
    this.prepareGlbClone(laptopRoot, false);
    laptopRoot.position.set(0.21, 1.14, 0.13);
    laptopRoot.rotation.set(0.22, -0.28, -0.18);
    laptopRoot.visible = false;
    root.add(laptopRoot);

    const laptopScreenLight = new THREE.PointLight('#ef4444', 0, 1.8);
    laptopScreenLight.visible = !this.isSoftWebGL;
    laptopScreenLight.position.set(0.16, 1.22, 0.25);
    root.add(laptopScreenLight);

    const alarmLight = new THREE.PointLight('#ef4444', 0, 2.6);
    alarmLight.visible = !this.isSoftWebGL;
    alarmLight.position.set(0, 1.62, 0.10);
    root.add(alarmLight);

    // Intimidation stare spotlight ring on table edge in front of this seat
    const stareRingMat = new THREE.MeshBasicMaterial({
      color: '#f59e0b',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const stareRingMesh = new THREE.Mesh(this.sharedStareRingGeo, stareRingMat);
    stareRingMesh.rotation.x = -Math.PI / 2;
    stareRingMesh.position.set(0, TABLE_SURFACE_Y + 0.006, 0.58);
    stareRingMesh.visible = false;
    root.add(stareRingMesh);

    // Floating red P0 warning sparks around eliminated coworker
    const sparkGroup = new THREE.Group();
    sparkGroup.visible = false;
    const sparks: SparkParticle[] = [];
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? '#ef4444' : '#f97316',
        transparent: true,
        opacity: 0.85,
      });
      const sparkMesh = new THREE.Mesh(this.sharedSparkGeo, mat);
      sparkGroup.add(sparkMesh);
      sparks.push({
        mesh: sparkMesh,
        velY: 0.55 + (i % 4) * 0.16,
        phase: i * 0.78,
        radius: 0.2 + (i % 3) * 0.08,
        angle: (i / 8) * Math.PI * 2,
      });
    }
    root.add(sparkGroup);

    return {
      root,
      body,
      head: headMount,
      headBaseY,
      headCrownOffset,
      leftArm,
      rightArm,
      phoneRoot,
      phoneLight,
      laptopRoot,
      laptopScreenLight,
      alarmLight,
      sparkGroup,
      sparks,
      stareRingMesh,
      stareRingMat,
      charKey: `${seat.charId}:${seat.outfitId}`,
      basePos: new THREE.Vector3(),
      baseRotY: 0,
      actionKind: null,
      actionProgress: 1,
    };
  }

  private applyRigTransform(rig: AvatarRig, s: PublicSeat, rel: number): void {
    const layout = REL_SEAT_LAYOUT[rel];
    if (!layout) return;

    const slideBack = s.alive ? 0 : 0.30;
    const dx = Math.sin(layout.rotY) * -slideBack;
    const dz = Math.cos(layout.rotY) * -slideBack;
    rig.basePos.set(layout.pos[0] + dx, layout.pos[1], layout.pos[2] + dz);
    rig.baseRotY = layout.rotY;
    rig.root.position.copy(rig.basePos);
    rig.root.rotation.y = rig.baseRotY;

    const checkingPhone =
      (this.state?.phase === 'phone_check' || this.state?.phase === 'phone_result') &&
      this.state.punishedSeat === s.seat;
    const phoneOn = checkingPhone && s.alive;
    rig.phoneRoot.visible = phoneOn;
    rig.phoneLight.visible = !this.isSoftWebGL;
    rig.phoneLight.intensity = phoneOn ? 2.6 : 0;

    const deadOn = !s.alive;
    rig.laptopRoot.visible = deadOn;
    rig.sparkGroup.visible = deadOn;
    rig.laptopScreenLight.visible = !this.isSoftWebGL;
    rig.alarmLight.visible = !this.isSoftWebGL;
    rig.laptopScreenLight.intensity = deadOn ? 2.4 : 0;
    rig.alarmLight.intensity = deadOn ? 3.2 : 0;
    if (!s.alive) {
      rig.stareRingMesh.visible = false;
      rig.stareRingMat.opacity = 0;
    }
  }

  // =========================================================================
  // 4. First-Person Seated Liar's Bar Camera, Head-Look & Touch Ergonomics
  // =========================================================================

  private bindEvents(): void {
    const el = this.renderer.domElement;
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('mousemove', this.onMouseMoveFallback);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    window.addEventListener('resize', this.onResize);
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.lastUserInteractAt = performance.now();
    if (this.activePointers.size === 2) {
      this.lastPinchDist = this.computePinchDistance();
    } else if (
      this.activePointers.size === 1 &&
      e.pointerType !== 'mouse' &&
      this.lookControlMode === 'look'
    ) {
      this.updateLocalAimFromClientPoint(e.clientX, e.clientY, 0, 0);
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    this.lastPointerMovePerf = performance.now();

    if (this.activePointers.size === 0) {
      if (e.pointerType === 'mouse' || !e.pointerType) {
        const dx = this.lastHoverClientX !== null ? e.clientX - this.lastHoverClientX : 0;
        const dy = this.lastHoverClientY !== null ? e.clientY - this.lastHoverClientY : 0;
        this.lastHoverClientX = e.clientX;
        this.lastHoverClientY = e.clientY;
        this.updateLocalAimFromClientPoint(e.clientX, e.clientY, dx, dy);
      }
      return;
    }

    const prev = this.activePointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    prev.x = e.clientX;
    prev.y = e.clientY;
    this.lastUserInteractAt = this.lastPointerMovePerf;

    if (this.activePointers.size === 1) {
      if (e.pointerType !== 'mouse' && this.lookControlMode === 'look') {
        this.updateLocalAimFromClientPoint(e.clientX, e.clientY, dx, dy);
      } else {
        this.targetYaw = THREE.MathUtils.clamp(this.targetYaw - dx * 0.0044, -0.95, 0.95);
        this.targetPitch = THREE.MathUtils.clamp(this.targetPitch + dy * 0.0034, 0.10, 0.48);
      }
    } else if (this.activePointers.size === 2) {
      const dist = this.computePinchDistance();
      if (this.lastPinchDist !== null && dist > 0) {
        const delta = this.lastPinchDist - dist;
        this.targetRadius = THREE.MathUtils.clamp(this.targetRadius + delta * 0.0042, 1.18, 2.25);
      }
      this.lastPinchDist = dist;
    }
  };

  private onMouseMoveFallback = (e: MouseEvent): void => {
    const nowPerf = performance.now();
    if (this.activePointers.size > 0 || nowPerf - this.lastPointerMovePerf < 6) {
      return;
    }
    const dx = this.lastHoverClientX !== null ? e.clientX - this.lastHoverClientX : 0;
    const dy = this.lastHoverClientY !== null ? e.clientY - this.lastHoverClientY : 0;
    this.lastHoverClientX = e.clientX;
    this.lastHoverClientY = e.clientY;
    this.updateLocalAimFromClientPoint(e.clientX, e.clientY, dx, dy);
  };

  private onPointerUp = (e: PointerEvent): void => {
    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size < 2) {
      this.lastPinchDist = null;
    }
    if (this.activePointers.size === 0) {
      this.lastHoverClientX = e.clientX;
      this.lastHoverClientY = e.clientY;
    }
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.lastUserInteractAt = performance.now();
    this.targetRadius = THREE.MathUtils.clamp(this.targetRadius + e.deltaY * 0.001, 1.18, 2.25);
  };

  private computePinchDistance(): number {
    const pts = Array.from(this.activePointers.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  private onResize = (): void => {
    this.resize();
  };

  // =========================================================================
  // Animation Loop
  // =========================================================================

  private animate = (): void => {
    if (this.disposed) return;
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.getElapsedTime();
    const nowPerf = performance.now();

    if (this.poseDirty && nowPerf - this.lastPoseSentAt >= POSE_EMIT_INTERVAL_MS) {
      this.emitLocalPose(false, 'none');
    }

    // 1. Live Dynamic Animated Cubicle Monitor Screens (~8 Hz)
    this.monitorAccum += dt;
    if (this.monitorAccum >= 0.125) {
      this.monitorAccum = 0;
      this.monitorTick++;
      for (const screen of this.monitorScreens) {
        this.drawMonitorScreen(screen, this.monitorTick);
        screen.tex.needsUpdate = true;
      }
    }

    const colonOn = Math.floor(t * 2) % 2 === 0;
    if (colonOn !== this.lastClockColonOn) {
      this.lastClockColonOn = colonOn;
      this.drawLedWallClock(colonOn);
    }

    // 2. Low-hanging 2700K tungsten pendant lamp sway, subtle midnight dip & impact flash
    this.lampPivot.rotation.z = Math.sin(t * 0.82) * 0.020;
    this.lampPivot.rotation.x = Math.cos(t * 0.62) * 0.012;

    const flickerWave = Math.sin(t * 33) * Math.sin(t * 10.7) * Math.sin(t * 2.5);
    const flickerDip = flickerWave > 0.89 ? 0.72 : 1.0;
    this.lampFlashStrength = Math.max(0, this.lampFlashStrength - dt * 2.4);
    this.scratchLampColor
      .copy(this.baseLampColor)
      .lerp(this.lampFlashColor, this.lampFlashStrength * 0.76);
    this.lampSpot.color.copy(this.scratchLampColor);
    const isPhoneSuspense =
      this.state?.phase === 'phone_check' || this.state?.phase === 'phone_result';
    const punishedObj =
      isPhoneSuspense && this.state && this.state.punishedSeat !== null
        ? this.state.seats[this.state.punishedSeat]
        : null;
    const phoneCheckedRatio = punishedObj ? Math.min(1, punishedObj.checkedApps.length / 5) : 0;
    const phoneDimFactor = isPhoneSuspense ? 0.52 - phoneCheckedRatio * 0.14 : 1.0;
    if (isPhoneSuspense) {
      this.crimsonPulseTarget = Math.max(
        this.crimsonPulseTarget,
        0.38 + phoneCheckedRatio * 0.48,
      );
    }

    this.lampSpot.intensity = (28 + this.lampFlashStrength * 8.0) * flickerDip * phoneDimFactor;
    this.lampTubeMat.emissive.copy(this.scratchLampColor);
    this.lampTubeMat.emissiveIntensity = 3.0 * flickerDip * phoneDimFactor;
    this.lampBulbHaloMat.color.copy(this.scratchLampColor);
    this.lampBulbHaloMat.opacity = 0.36 * flickerDip * phoneDimFactor;

    // Gentle floating 3D dust motes inside the warm light pool
    if (this.dustPoints && this.dustPositions && this.dustSeeds) {
      const count = this.dustPositions.length / 3;
      for (let i = 0; i < count; i++) {
        const sx = this.dustSeeds[i * 3];
        const sy = this.dustSeeds[i * 3 + 1];
        const sz = this.dustSeeds[i * 3 + 2];
        this.dustPositions[i * 3] = sx + Math.sin(t * 0.38 + i * 1.1) * 0.07;
        this.dustPositions[i * 3 + 1] =
          TABLE_SURFACE_Y + 0.08 + ((sy - TABLE_SURFACE_Y + t * 0.025 + i * 0.07) % 1.22);
        this.dustPositions[i * 3 + 2] = sz + Math.cos(t * 0.34 + i * 0.9) * 0.07;
      }
      this.dustPoints.geometry.attributes.position.needsUpdate = true;
    }

    // Rainy window shader & fallback scroll
    const dangerLevel = Math.max(this.crimsonPulseCurrent, this.lampFlashStrength * 0.6);
    for (const rw of this.rainyWindowHandles) {
      rw.update(t, dangerLevel);
    }
    if (this.rainTexture) {
      this.rainTexture.offset.y = (t * 0.22) % 1;
    }

    // Server rack blinking LEDs & distant skyscraper aviation beacons
    for (const led of this.serverLeds) {
      const on = Math.sin(t * led.speed + led.offset) > -0.15;
      led.mat.color.setHex(on ? led.baseColor : 0x101724);
    }
    const beaconPulse = Math.sin(t * 2.4) > 0.25;
    for (const bMat of this.roofBeacons) {
      bMat.color.setHex(beaconPulse ? 0xe11d48 : 0x3b0f18);
    }

    // 3. Diegetic Target Card Stand Pulse & Dramatic Reveal Spotlight
    if (this.targetStandGroup.visible) {
      this.targetStandPulse = Math.max(0, this.targetStandPulse - dt * 1.45);
      const pop = Math.sin(this.targetStandPulse * Math.PI);
      const cardScale = 1.18 + pop * 0.14;
      this.targetStandCardMesh.scale.set(cardScale, cardScale, cardScale);
      this.targetStandCradle.position.y = 0.026 + pop * 0.022;
      this.targetStandLight.intensity = 2.0 + pop * 2.6 + Math.sin(t * 2.8) * 0.18;
      this.targetStandAccentMat.emissiveIntensity = 1.2 + pop * 1.5 + Math.sin(t * 3.4) * 0.25;
    }

    this.revealLightCurrent +=
      (this.revealLightTarget - this.revealLightCurrent) * Math.min(1, dt * 8);
    this.revealSpotLight.intensity = this.revealLightCurrent * 3.8;

    // Crimson Devil/Chaos table glow
    this.crimsonPulseTarget = Math.max(0, this.crimsonPulseTarget - dt * 0.28);
    this.crimsonPulseCurrent +=
      (this.crimsonPulseTarget - this.crimsonPulseCurrent) * Math.min(1, dt * 6);
    const crimsonWave = 0.75 + 0.25 * Math.sin(t * 7.5);
    this.crimsonGlowLight.intensity = this.crimsonPulseCurrent * 3.8 * crimsonWave;
    this.crimsonGlowLight.visible = !this.isSoftWebGL;
    this.crimsonRingMat.opacity = this.crimsonPulseCurrent * 0.52 * crimsonWave;

    // 4. Thrown & Revealed Card 3D Animations
    for (let i = this.animatedCards.length - 1; i >= 0; i--) {
      const ac = this.animatedCards[i];
      ac.progress = Math.min(1, ac.progress + dt / ac.duration);
      const ease = 1 - Math.pow(1 - ac.progress, 3);
      ac.mesh.position.lerpVectors(ac.startPos, ac.endPos, ease);
      ac.mesh.position.y += Math.sin(ease * Math.PI) * 0.028;
      ac.mesh.rotation.x = THREE.MathUtils.lerp(ac.startRotX, ac.endRotX, ease);
      ac.mesh.rotation.y = THREE.MathUtils.lerp(ac.startRotY, ac.endRotY, ease);
      ac.mesh.rotation.z = THREE.MathUtils.lerp(ac.startRotZ, ac.endRotZ, ease);
      if (ac.progress >= 1) {
        this.animatedCards.splice(i, 1);
      }
    }

    // 4b. Round-Start 20-Card Staggered Dealing Flight
    for (let i = this.dealingCards.length - 1; i >= 0; i--) {
      const dc = this.dealingCards[i];
      dc.elapsed += dt;
      if (dc.elapsed < dc.delay) continue;
      if (!dc.soundPlayed) {
        dc.soundPlayed = true;
        dc.mesh.visible = true;
        soundEngine.playCardDealTick(i);
      }
      const u = Math.min(1, (dc.elapsed - dc.delay) / dc.duration);
      const ease = 1 - Math.pow(1 - u, 3);
      dc.mesh.position.lerpVectors(dc.startPos, dc.endPos, ease);
      dc.mesh.position.y += Math.sin(ease * Math.PI) * 0.055;
      dc.mesh.rotation.y = THREE.MathUtils.lerp(dc.startRotY, dc.endRotY, ease) + (1 - ease) * 1.4;
      if (u >= 1) {
        this.dealingGroup.remove(dc.mesh);
        this.dealingCards.splice(i, 1);
      }
    }

    // 5. Dice cup shake & reveal lift
    for (const cup of this.diceCups.values()) {
      if (!cup.group.visible) continue;
      const targetY = cup.basePos.y + (cup.lifted ? 0.16 : 0);
      cup.group.position.y += (targetY - cup.group.position.y) * Math.min(1, dt * 9);
      const targetTilt = cup.lifted ? -0.45 : 0;
      cup.group.rotation.x += (targetTilt - cup.group.rotation.x) * Math.min(1, dt * 8);

      if (cup.shakeTimer > 0) {
        cup.shakeTimer = Math.max(0, cup.shakeTimer - dt);
        const amp = cup.shakeTimer * 0.052;
        cup.group.position.x = cup.basePos.x + Math.sin(t * 48) * amp;
        cup.group.position.z = cup.basePos.z + Math.cos(t * 42) * amp;
        cup.group.rotation.z = Math.sin(t * 44) * cup.shakeTimer * 0.32;
      } else {
        cup.group.position.x += (cup.basePos.x - cup.group.position.x) * Math.min(1, dt * 10);
        cup.group.position.z += (cup.basePos.z - cup.group.position.z) * Math.min(1, dt * 10);
        cup.group.rotation.z *= Math.max(0, 1 - dt * 10);
      }
    }

    // 6. Active turn spotlight ring pulse
    this.turnRingMesh.position.lerp(this.turnRingTargetPos, Math.min(1, dt * 8));
    if (this.state && this.state.phase !== 'lobby' && this.state.phase !== 'ended') {
      const pulse = 0.30 + Math.sin(t * 3.6) * 0.10;
      this.turnRingMat.opacity = pulse;
      const s = 1 + Math.sin(t * 4.5) * 0.06;
      this.turnRingMesh.scale.set(s, s, 1);
    }

    // 7. Seated First-Person 1:7.5 Liar's Bar Camera (~1.26m eye height)
    const headSpring = 1 - Math.exp(-dt * 11);
    this.localSmoothYaw += (this.localTargetYaw - this.localSmoothYaw) * headSpring;
    this.localSmoothPitch += (this.localTargetPitch - this.localSmoothPitch) * headSpring;
    this.localSmoothLean += (this.localTargetLean - this.localSmoothLean) * headSpring;

    let localCamGestureYaw = 0;
    let localCamGesturePitch = 0;
    if (this.localActiveGesture !== 'none' && this.localGestureDuration > 0) {
      this.localGestureElapsed += dt;
      if (this.localGestureElapsed >= this.localGestureDuration) {
        this.localActiveGesture = 'none';
        this.localTargetLean = 0;
      } else {
        const u = THREE.MathUtils.clamp(
          this.localGestureElapsed / this.localGestureDuration,
          0,
          1,
        );
        const env = Math.sin(u * Math.PI) * (1 - u * 0.35);
        if (this.localActiveGesture === 'nod') {
          localCamGesturePitch = -0.045 * Math.sin(this.localGestureElapsed * 17) * env;
        } else if (this.localActiveGesture === 'shake') {
          localCamGestureYaw = 0.055 * Math.sin(this.localGestureElapsed * 19) * env;
        } else if (this.localActiveGesture === 'taunt') {
          localCamGesturePitch = 0.03 * Math.sin(this.localGestureElapsed * 8) * env;
        }
      }
    }

    const userIdleMs = nowPerf - this.lastUserInteractAt;
    const inPhoneFocus =
      this.state?.phase === 'phone_check' || this.state?.phase === 'phone_result';
    this.phoneZoomSmooth += ((inPhoneFocus ? 0.34 : 0) - this.phoneZoomSmooth) * Math.min(1, dt * 3.8);

    if (this.activePointers.size === 0 && (inPhoneFocus || userIdleMs > 1800) && this.state) {
      const focusSeat = inPhoneFocus
        ? (this.state.punishedSeat ?? this.state.turnSeat)
        : this.state.turnSeat;
      const rel = (focusSeat - this.mySeat + 4) % 4;
      const yawSpan = inPhoneFocus ? 0.34 : 0.16;
      const lookSpan = inPhoneFocus ? 0.44 : 0.18;
      const desiredYaw = rel === 1 ? yawSpan : rel === 3 ? -yawSpan : 0;
      const desiredLookX = rel === 1 ? -lookSpan : rel === 3 ? lookSpan : 0;
      const speed = inPhoneFocus ? 3.4 : 1.6;
      this.targetYaw += (desiredYaw - this.targetYaw) * Math.min(1, dt * speed);
      this.lookTarget.x += (desiredLookX - this.lookTarget.x) * Math.min(1, dt * (speed + 0.6));
    }

    const damp = Math.min(1, dt * 7.5);
    this.currentYaw += (this.targetYaw - this.currentYaw) * damp;
    this.currentPitch += (this.targetPitch - this.currentPitch) * damp;
    this.currentRadius += (this.targetRadius - this.currentRadius) * damp;
    this.currentLookTarget.lerp(this.lookTarget, damp);

    const parallaxX = -(this.localSmoothYaw + localCamGestureYaw) * 0.12;
    const parallaxY = (this.localSmoothPitch + localCamGesturePitch) * 0.09;
    const effectiveRadius = Math.max(
      0.92,
      this.currentRadius + this.portraitRadiusOffset - this.localSmoothLean * 0.16 - this.phoneZoomSmooth,
    );

    const cosP = Math.cos(this.currentPitch);
    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeIntensity > 0.001) {
      shakeX = (Math.sin(t * 62) + Math.cos(t * 47)) * 0.5 * this.shakeIntensity;
      shakeY = Math.sin(t * 55) * this.shakeIntensity;
      this.shakeIntensity = Math.max(
        0,
        this.shakeIntensity - dt * this.shakeDecay * this.shakeIntensity - dt * 0.04,
      );
    }

    this.camera.position.set(
      this.currentLookTarget.x + Math.sin(this.currentYaw) * cosP * effectiveRadius + shakeX,
      this.currentLookTarget.y + Math.sin(this.currentPitch) * effectiveRadius + shakeY,
      this.currentLookTarget.z + Math.cos(this.currentYaw) * cosP * effectiveRadius,
    );
    this.camera.lookAt(
      this.currentLookTarget.x + parallaxX + shakeX * 0.4,
      this.currentLookTarget.y + parallaxY + shakeY * 0.4,
      this.currentLookTarget.z,
    );

    // 8. Expressive Character Animations & 60fps Gaze-Lock Pose Kinematics
    this.updateAvatarAnimations(t, dt, nowPerf);

    this.volumetricCone?.update(t, this.scratchLampColor, flickerDip);
    if (this.postPipeline) {
      this.postPipeline.render(t, dangerLevel);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    if (this.isSoftWebGL) {
      this.softTimerId = window.setTimeout(() => {
        this.softTimerId = null;
        if (!this.disposed) this.rafId = requestAnimationFrame(this.animate);
      }, 110);
    } else {
      this.rafId = requestAnimationFrame(this.animate);
    }
  };

  private updateAvatarAnimations(t: number, dt: number, nowPerf: number): void {
    const poseSpring = 1 - Math.exp(-dt * 11);

    for (const [seatIdx, rig] of this.avatars.entries()) {
      const s = this.state?.seats[seatIdx];
      if (!s) continue;

      const isPhoneCheck =
        (this.state?.phase === 'phone_check' || this.state?.phase === 'phone_result') &&
        this.state.punishedSeat === seatIdx;
      const isTurn =
        this.state?.phase === 'playing' && this.state.turnSeat === seatIdx && s.alive;

      const track = this.remotePoses.get(seatIdx);
      let poseWeight = 0;
      let activeGesture: PoseGesture = 'none';
      let gestureEnv = 0;
      let stareEnv = 0;

      if (track && s.alive) {
        const ageSec = (nowPerf - track.lastReceivedAt) / 1000;
        poseWeight =
          ageSec <= REMOTE_POSE_IDLE_SEC
            ? 1
            : Math.max(0, 1 - (ageSec - REMOTE_POSE_IDLE_SEC) / 1.5);

        let desiredYaw = track.targetYaw;
        if (track.lookAtSeat !== null && track.lookAtSeat !== seatIdx) {
          desiredYaw = this.computeSeatToSeatRelYaw(seatIdx, track.lookAtSeat);
        }

        track.currentYaw += (desiredYaw - track.currentYaw) * poseSpring;
        track.currentPitch += (track.targetPitch - track.currentPitch) * poseSpring;
        track.currentLean += (track.targetLean - track.currentLean) * poseSpring;

        if (track.activeGesture !== 'none' && track.gestureDuration > 0) {
          track.gestureElapsed += dt;
          if (track.gestureElapsed >= track.gestureDuration) {
            track.activeGesture = 'none';
            if (track.targetLean > 0.15) {
              track.targetLean = 0;
            }
          } else {
            activeGesture = track.activeGesture;
            const u = THREE.MathUtils.clamp(
              track.gestureElapsed / track.gestureDuration,
              0,
              1,
            );
            gestureEnv = Math.sin(u * Math.PI) * (1 - u * 0.35);
            if (activeGesture === 'stare') {
              const fadeIn = Math.sin(
                Math.min(1, track.gestureElapsed / 0.22) * (Math.PI / 2),
              );
              const fadeOut = Math.min(
                1,
                (track.gestureDuration - track.gestureElapsed) / 0.35,
              );
              stareEnv = fadeIn * fadeOut;
            }
          }
        }
      }

      if (s.alive && stareEnv > 0.01) {
        rig.stareRingMesh.visible = true;
        const pulse01 = 0.5 + 0.5 * Math.sin(t * 9.5 + seatIdx);
        rig.stareRingMat.color
          .copy(this.scratchStareColorA)
          .lerp(this.scratchStareColorB, pulse01);
        rig.stareRingMat.opacity = stareEnv * (0.42 + pulse01 * 0.28);
        const rs = 1 + pulse01 * 0.09;
        rig.stareRingMesh.scale.set(rs, rs, 1);
      } else {
        rig.stareRingMesh.visible = false;
        rig.stareRingMat.opacity = 0;
      }

      const poseLeanSlide = track ? track.currentLean * 0.18 * poseWeight + stareEnv * 0.07 : 0;
      const leanDist = (isTurn ? 0.036 : 0) + poseLeanSlide * 0.55;
      const targetX = rig.basePos.x + Math.sin(rig.baseRotY) * leanDist;
      const targetZ = rig.basePos.z + Math.cos(rig.baseRotY) * leanDist;
      rig.root.position.x += (targetX - rig.root.position.x) * Math.min(1, dt * 7);
      rig.root.position.z += (targetZ - rig.root.position.z) * Math.min(1, dt * 7);

      if (!s.alive) {
        rig.body.rotation.x += (0.20 - rig.body.rotation.x) * Math.min(1, dt * 6);
        rig.head.position.y = rig.headBaseY - 0.035;
        rig.head.rotation.x = 0.26 + Math.sin(t * 3.5 + seatIdx) * 0.06;
        rig.head.rotation.z = Math.sin(t * 8.5 + seatIdx) * 0.12;
        rig.head.rotation.y = Math.sin(t * 2.2 + seatIdx) * 0.16;

        rig.leftArm.rotation.x = -0.06 + Math.sin(t * 10 + seatIdx) * 0.03;
        rig.leftArm.rotation.z *= Math.max(0, 1 - dt * 8);
        rig.rightArm.rotation.x = -0.52 + Math.cos(t * 10 + seatIdx) * 0.05;
        rig.rightArm.rotation.z *= Math.max(0, 1 - dt * 8);
        // Realistic 1:7.5 shoulder height (~1.14m)
        rig.laptopRoot.position.y = 1.14 + Math.sin(t * 6 + seatIdx) * 0.014;

        const alarmPulse = 2.0 + Math.sin(t * 8.5 + seatIdx) * 1.5;
        rig.alarmLight.intensity = alarmPulse;
        rig.laptopScreenLight.intensity = 1.9 + Math.sin(t * 11) * 0.8;

        for (const sp of rig.sparks) {
          const cycle = (t * sp.velY + sp.phase) % 1;
          const ang = sp.angle + t * 1.4;
          sp.mesh.position.set(
            Math.cos(ang) * sp.radius + 0.06,
            1.18 + cycle * 0.56,
            Math.sin(ang) * sp.radius + 0.05,
          );
          sp.mesh.rotation.set(t * 3, t * 2, 0);
          const scale = Math.sin(cycle * Math.PI) * 1.05;
          sp.mesh.scale.setScalar(Math.max(0.01, scale));
        }
        continue;
      }

      const baseBodyLean = isTurn ? 0.09 : isPhoneCheck ? 0.11 : 0.025;
      const extraBodyLean =
        (track ? track.currentLean * 0.28 * poseWeight : 0) +
        stareEnv * 0.16 +
        (activeGesture === 'taunt' ? gestureEnv * 0.12 : 0);
      const targetBodyLean = THREE.MathUtils.clamp(baseBodyLean + extraBodyLean, -0.14, 0.34);
      rig.body.rotation.x += (targetBodyLean - rig.body.rotation.x) * Math.min(1, dt * 8);

      if (isPhoneCheck) {
        rig.head.position.y = rig.headBaseY - 0.012;
        rig.head.rotation.x = 0.24;
        rig.head.rotation.z = Math.sin(t * 18 + seatIdx) * 0.042;
        rig.head.rotation.y = Math.sin(t * 6) * 0.05;

        const tremble = Math.sin(t * 32) * 0.024;
        rig.rightArm.rotation.x = -0.44 + tremble;
        rig.rightArm.rotation.z = Math.cos(t * 28) * 0.018;
        rig.leftArm.rotation.x = -0.02;
        rig.leftArm.rotation.z *= Math.max(0, 1 - dt * 8);

        const isResult = this.state?.phase === 'phone_result' && this.state.phoneResult;
        if (isResult && this.state?.phoneResult?.hitBomb) {
          rig.phoneLight.color.set('#ef4444');
          rig.phoneLight.intensity = 3.2 + Math.sin(t * 22) * 1.2;
        } else if (isResult) {
          rig.phoneLight.color.set('#34d399');
          rig.phoneLight.intensity = 2.5;
        } else {
          rig.phoneLight.color.set('#38bdf8');
          rig.phoneLight.intensity = 2.4 + Math.sin(t * 15) * 0.35;
        }
      } else {
        const breath = Math.sin(t * 1.7 + seatIdx * 1.3);
        const wearyNod = Math.max(0, Math.sin(t * 0.55 + seatIdx * 2.1)) * 0.08;
        const microBlinkDip =
          Math.pow(Math.max(0, Math.sin(t * 0.95 + seatIdx * 1.9)), 24) * 0.026;

        const idlePitch = (isTurn ? -0.04 : 0.04 + wearyNod) + microBlinkDip;
        const idleYaw = Math.sin(t * 0.72 + seatIdx * 2.0) * (isTurn ? 0.08 : 0.16);
        const idleRoll = Math.sin(t * 0.65 + seatIdx) * 0.032;

        const poseYaw = track ? track.currentYaw : 0;
        const posePitchRotX = track ? -track.currentPitch : 0;

        let headYaw = THREE.MathUtils.lerp(idleYaw, poseYaw, poseWeight);
        let headPitch = THREE.MathUtils.lerp(
          idlePitch,
          posePitchRotX + breath * 0.014,
          poseWeight,
        );
        let headRoll = idleRoll * (1 - poseWeight * 0.5);
        let headY = rig.headBaseY + breath * 0.011;

        const gTime = track ? track.gestureElapsed : t;
        if (activeGesture === 'nod') {
          headPitch += 0.25 * Math.sin(gTime * 17) * gestureEnv;
        } else if (activeGesture === 'shake') {
          headYaw += 0.30 * Math.sin(gTime * 19) * gestureEnv;
        } else if (activeGesture === 'stare') {
          headPitch += 0.10 * stareEnv;
        } else if (activeGesture === 'shrug') {
          headRoll += 0.15 * gestureEnv;
          headY -= 0.014 * gestureEnv;
        } else if (activeGesture === 'taunt') {
          headPitch -= 0.13 * Math.sin(gTime * 8) * gestureEnv;
          headRoll -= 0.11 * gestureEnv;
        }

        rig.head.position.y = headY;
        rig.head.rotation.x = THREE.MathUtils.clamp(headPitch, -0.65, 0.75);
        rig.head.rotation.y = THREE.MathUtils.clamp(headYaw, -1.42, 1.42);
        rig.head.rotation.z = headRoll;

        let desiredLeftArmX = isTurn ? -0.018 : 0;
        let desiredLeftArmZ = 0;
        let desiredRightArmX = isTurn ? -0.032 : 0;
        let desiredRightArmZ = 0;

        if (activeGesture === 'shrug') {
          desiredLeftArmX -= 0.14 * gestureEnv;
          desiredLeftArmZ += 0.12 * gestureEnv;
          desiredRightArmX -= 0.14 * gestureEnv;
          desiredRightArmZ -= 0.12 * gestureEnv;
        } else if (activeGesture === 'taunt') {
          desiredRightArmX -= 0.16 * gestureEnv;
          desiredRightArmZ -= 0.08 * gestureEnv;
        }

        if (rig.actionKind && rig.actionProgress < 1) {
          rig.actionProgress = Math.min(1, rig.actionProgress + dt * 2.6);
          const swing = Math.sin(rig.actionProgress * Math.PI);
          if (rig.actionKind === 'throw') {
            rig.rightArm.rotation.x = -swing * 0.16;
            rig.rightArm.rotation.z = swing * 0.10;
          } else {
            rig.rightArm.rotation.x = -swing * 0.14 + Math.sin(t * 32) * swing * 0.05;
            rig.rightArm.rotation.z = 0;
          }
          if (rig.actionProgress >= 1) {
            rig.actionKind = null;
          }
        } else {
          rig.rightArm.rotation.x +=
            (desiredRightArmX - rig.rightArm.rotation.x) * Math.min(1, dt * 9);
          rig.rightArm.rotation.z +=
            (desiredRightArmZ - rig.rightArm.rotation.z) * Math.min(1, dt * 9);
        }

        rig.leftArm.rotation.x +=
          (desiredLeftArmX - rig.leftArm.rotation.x) * Math.min(1, dt * 9);
        rig.leftArm.rotation.z +=
          (desiredLeftArmZ - rig.leftArm.rotation.z) * Math.min(1, dt * 9);
      }
    }
  }

  // =========================================================================
  // Cleanup Helpers
  // =========================================================================

  private clearGroupMeshes(group: THREE.Group, disposeResources: boolean): void {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      if (disposeResources) {
        this.disposeObjectTree(child, false);
      }
    }
  }

  private disposeObjectTree(root: THREE.Object3D, includeShared: boolean): void {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;

      if (!includeShared && mesh.userData.isGlbAsset) {
        return;
      }

      if (
        mesh.geometry &&
        (includeShared ||
          (mesh.geometry !== this.sharedCardGeo &&
            mesh.geometry !== this.sharedDiceGeo &&
            mesh.geometry !== this.sharedSparkGeo &&
            mesh.geometry !== this.sharedStareRingGeo))
      ) {
        mesh.geometry.dispose();
      }

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (!mat) continue;
        if (
          !includeShared &&
          (mat === this.sharedCardBackMat ||
            mat === this.sharedCardEdgeMat ||
            mat === this.latestCardEdgeMat ||
            mat === this.targetStandFaceMat ||
            this.diceMaterials.includes(mat as THREE.MeshStandardMaterial))
        ) {
          continue;
        }
        const std = mat as THREE.MeshStandardMaterial;
        if (std.map && !this.ownedTextures.includes(std.map)) std.map.dispose();
        if (std.emissiveMap && !this.ownedTextures.includes(std.emissiveMap)) {
          std.emissiveMap.dispose();
        }
        if (std.roughnessMap && !this.ownedTextures.includes(std.roughnessMap)) {
          std.roughnessMap.dispose();
        }
        if (std.normalMap && !this.ownedTextures.includes(std.normalMap)) {
          std.normalMap.dispose();
        }
        mat.dispose();
      }
    });
  }
}
