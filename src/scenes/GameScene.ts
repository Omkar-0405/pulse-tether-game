import Phaser from 'phaser';
import { drawNeonHand } from '../systems/HandRenderer';
import {
  createSeededRng,
  DailyChallengeConfig,
  GameMode,
  GhostRunData,
  GhostSample,
  PortalSDK,
  SkinTheme
} from '../systems/PortalSDK';
import {
  exportReplayClip,
  renderReplayFrame2D,
  ReplayClipMeta,
  ReplayFrame
} from '../systems/ReplayExporter';
import { SoundFX } from '../systems/SoundFX';

type EnemyKind =
  | 'drifter'
  | 'splitter'
  | 'miniorb'
  | 'dasher'
  | 'pulsebomb'
  | 'twin'
  | 'thief'
  | 'showoff'
  | 'hypeman'
  | 'chonk'
  | 'mine';
type GamePhase = 'playing' | 'gameover_offer' | 'gameover_final';
type ArenaModifierKind = 'none' | 'mirror' | 'spotlight' | 'portals';
type UpgradeId =
  | 'overcharged_wire'
  | 'static_arc'
  | 'emp_siphon'
  | 'core_sawblades'
  | 'hyper_coils'
  | 'shield_cap';

interface UpgradeDef {
  id: UpgradeId;
  title: string;
  desc: string;
  color: number;
  hex: string;
}

const UPGRADE_POOL: readonly UpgradeDef[] = [
  {
    id: 'overcharged_wire',
    title: 'OVERCHARGED WIRE',
    desc: '+25% max tether stretch\nand faster snap fling',
    color: 0x00f5d4,
    hex: '#00f5d4'
  },
  {
    id: 'static_arc',
    title: 'STATIC ARC',
    desc: 'Every slice zaps 1 nearby\nenemy within short range',
    color: 0x38bdf8,
    hex: '#38bdf8'
  },
  {
    id: 'emp_siphon',
    title: 'EMP SIPHON',
    desc: 'EMP recharges 30% faster\non every multi-kill snap',
    color: 0xffd166,
    hex: '#ffd166'
  },
  {
    id: 'core_sawblades',
    title: 'CORE SAWBLADES',
    desc: 'Cores shatter foes on contact\nwhile Fever or slicing active',
    color: 0xff006e,
    hex: '#ff006e'
  },
  {
    id: 'hyper_coils',
    title: 'HYPER COILS',
    desc: '+35% faster tether charge\nand orbital spin speed',
    color: 0xc77dff,
    hex: '#c77dff'
  },
  {
    id: 'shield_cap',
    title: 'SHIELD CAPACITOR',
    desc: 'Restore +1 Shield immediately\nand +15% all score gained',
    color: 0x38ef7d,
    hex: '#38ef7d'
  }
];

interface EnemyEntity {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  sprite: Phaser.GameObjects.Image;
  rotSpeed: number;
  splitGrace: number;
  weavePhase: number;
  dashState?: 'approach' | 'aim' | 'dash';
  dashTimer?: number;
  dashTargetAngle?: number;
  partnerId?: number;
  linkBroken?: boolean;
  stunTimer?: number;
  panicked?: boolean;
  panicLookX?: number;
  panicLookY?: number;
  sweatTimer?: number;
  stolenOrb?: boolean;
  thiefAge?: number;
  shielded?: boolean;
  flexTimer?: number;
  cowardTimer?: number;
  inflateProgress?: number;
  wasPanickedNearSlice?: boolean;
  bouncesLeft?: number;
  hp?: number;
  jiggleTimer?: number;
  isPractice?: boolean;
}

interface KoFaceEffect {
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
}

interface SweatDrop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: number;
  life: number;
  maxLife: number;
}

interface GravityWell {
  x: number;
  y: number;
  age: number;
  warnDuration: number;
  activeDuration: number;
  fadeDuration: number;
  pullRadius: number;
  strength: number;
  warnPlayed: boolean;
}

interface SlicedHalf {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  vAngle: number;
  radius: number;
  sides: number;
  color: number;
  life: number;
  maxLife: number;
  bowling?: boolean;
  pinball?: boolean;
}

interface ShockwaveEffect {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: number;
  lineWidth: number;
  life: number;
  maxLife: number;
}

interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: number;
  life: number;
  maxLife: number;
}

interface FloatingPopup {
  text: Phaser.GameObjects.Text;
  vy: number;
  life: number;
  maxLife: number;
}

interface LightningArc {
  points: Array<{ x: number; y: number }>;
  color: number;
  life: number;
  maxLife: number;
}

interface FireworkSpark {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  color: number;
  size: number;
  life: number;
  maxLife: number;
  gravity: number;
}

interface HealBolt {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  ctrlX: number;
  ctrlY: number;
  color: number;
  life: number;
  maxLife: number;
}

interface CoreTrailSample {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  cx?: number;
  cy?: number;
}

const EMP_RECHARGE_SCORE = 20000;

const COM_PAD_X = 90;
const COM_PAD_TOP = 104;
const COM_PAD_BOTTOM = 84;
const CORE_PAD = 20;

const REST_RADIUS = 82;
const MIN_RADIUS = 24;
const MAX_RADIUS = 295;
const BASE_OMEGA = 2.55;
const MAX_OMEGA = 9.4;

const FEVER_SLICE_TARGET = 8;
const FEVER_WINDOW_MS = 3000;
const FEVER_DURATION = 8.0;

export class GameScene extends Phaser.Scene {
  private theme!: SkinTheme;
  private phase: GamePhase = 'playing';

  // Graphics layers
  private bgGraphics!: Phaser.GameObjects.Graphics;
  private wellGraphics!: Phaser.GameObjects.Graphics;
  private faceGraphics!: Phaser.GameObjects.Graphics;
  private tetherGraphics!: Phaser.GameObjects.Graphics;
  private fxGraphics!: Phaser.GameObjects.Graphics;
  private hudGraphics!: Phaser.GameObjects.Graphics;

  // Player dual/tri-core entity
  private coreASprite!: Phaser.GameObjects.Image;
  private coreBSprite!: Phaser.GameObjects.Image;
  private coreCSprite!: Phaser.GameObjects.Image;
  private coreAGlow!: Phaser.GameObjects.Image;
  private coreBGlow!: Phaser.GameObjects.Image;
  private coreCGlow!: Phaser.GameObjects.Image;

  private comX = 640;
  private comY = 360;
  private comEscapeVx = 0;
  private comEscapeVy = 0;
  private targetX = 640;
  private targetY = 360;

  private angle = 0;
  private omega = BASE_OMEGA;
  private radius = REST_RADIUS;
  private radialVel = 0;
  private charge = 0;
  private isHolding = false;
  private sliceTimer = 0;
  private triMorph = 0;

  private coreAX = 0;
  private coreAY = 0;
  private coreBX = 0;
  private coreBY = 0;
  private coreCX = 0;
  private coreCY = 0;
  private prevCoreAX = 0;
  private prevCoreAY = 0;
  private prevCoreBX = 0;
  private prevCoreBY = 0;
  private prevCoreCX = 0;
  private prevCoreCY = 0;
  private pullOffsetAX = 0;
  private pullOffsetAY = 0;
  private pullOffsetBX = 0;
  private pullOffsetBY = 0;
  private pullOffsetCX = 0;
  private pullOffsetCY = 0;

  // Combat & progression state
  private shields = 5;
  private readonly maxShields = 5;
  private invulnTimer = 0;
  private hitStopTimer = 0;

  private score = 0;
  private savedBestScore = 0;
  private beatBestThisRun = false;
  private comboCount = 0;
  private maxCombo = 0;
  private comboTimer = 0;
  private repairMinMultiplier = 1;

  private recentSliceTimes: number[] = [];
  private overdriveTimer = 0;
  private elapsedRunSec = 0;
  private spawnTimer = 0.7;
  private gravitySpawnTimer = 4.0;
  private pulseBombTimer = 18.0;
  private twinSpawnTimer = 8.0;
  private thiefSpawnTimer = 11.0;
  private showoffSpawnTimer = 15.0;
  private hypemanSpawnTimer = 13.0;
  private chonkSpawnTimer = 22.0;
  private nextEnemyId = 1;
  private lastReleaseCharge = 0;
  private snapSliceCount = 0;
  private empRechargeBaseScore = 0;
  private celebrationFireworkTimer = 0;
  private quipCooldown = 0;
  private foleyCooldown = 0;

  // Roguelite Draft Upgrades (triggered every 3 waves)
  private nextDraftWave = 4;
  private wireStretchMult = 1;
  private staticArcRanks = 0;
  private empSiphonRanks = 0;
  private coreSawbladeUnlocked = false;
  private coilSpeedMult = 1;
  private scoreBonusMult = 1;

  // Monetization per-run flags
  private empUsed = false;
  private repairUsed = false;

  // Active pools
  private enemies: EnemyEntity[] = [];
  private wells: GravityWell[] = [];
  private slicedHalves: SlicedHalf[] = [];
  private shockwaves: ShockwaveEffect[] = [];
  private sparks: SparkParticle[] = [];
  private lightningArcs: LightningArc[] = [];
  private fireworkSparks: FireworkSpark[] = [];
  private healBolts: HealBolt[] = [];
  private koFaces: KoFaceEffect[] = [];
  private sweatDrops: SweatDrop[] = [];
  private coreTrail: CoreTrailSample[] = [];
  private popups: FloatingPopup[] = [];

  // Visual helpers
  private gridPulse = 0;
  private gridScroll = 0;
  private flashAlpha = 0;
  private flashColor = 0xffffff;

  // Ghost Rival, Playstyle Badge Telemetry & Best-Moment Replay
  private ghostRun: GhostRunData | null = null;
  private ghostCursor = 0;
  private ghostSampleTimer = 0;
  private recordedGhostSamples: GhostSample[] = [];

  private runTotalSlices = 0;
  private runMidpointSlices = 0;
  private runThievesSliced = 0;
  private runEmpActivations = 0;
  private runBeatSlices = 0;
  private runBowlingStrikes = 0;
  private runChonksPopped = 0;
  private runFeverActivations = 0;
  private runShieldsLost = 0;
  private runOneHpSec = 0;
  private runHoldSec = 0;
  private runPanicHoldCount = 0;
  private runHoldingAtMaxReported = false;

  private replaySampleTimer = 0;
  private liveReplayBuffer: ReplayFrame[] = [];
  private bestReplayScore = -1;
  private bestReplayLabel = 'PEAK MOMENT';
  private bestReplayFrames: ReplayFrame[] = [];
  private pendingReplay: {
    score: number;
    label: string;
    remainingSec: number;
    frames: ReplayFrame[];
  } | null = null;
  private replayCanvasTex: Phaser.Textures.CanvasTexture | null = null;
  private replayPlaybackTimer = 0;
  private replayLastDrawnIdx = -1;
  private replayClipMeta: ReplayClipMeta | null = null;
  private shareExportBusy = false;

  // Game modes: Endless Classic, Zen Flow, Daily Seeded Challenge & Pacifist Waves
  private pendingInitMode?: GameMode;
  private gameMode: GameMode = 'classic';
  private rng: () => number = () => Math.random();
  private dailyConfig: DailyChallengeConfig = PortalSDK.getDailyConfig();
  private dailyRemainingSec = 90.0;
  private dailyBestScore = 0;
  private dailyCompleted = false;
  private iceArenaMode = false;
  private pacifistTimer = 0;
  private mineSpawnTimer = 1.5;
  private nextPacifistWave = 5;

  // Dynamic Arena Modifiers (Reflective Mirror Walls, Spotlight Zone, Warp Portals)
  private arenaModKind: ArenaModifierKind = 'none';
  private arenaModDuration = 0;
  private arenaModCooldown = 11.0;
  private arenaModCycleIdx = 0;
  private spotlightX = 640;
  private spotlightY = 360;
  private spotlightVx = 118;
  private spotlightVy = 86;
  private readonly spotlightRadius = 112;
  private portalAX = 90;
  private portalAY = 360;
  private portalBX = 1190;
  private portalBY = 360;
  private warpedCore: 'A' | 'B' | null = null;
  private warpOffsetAX = 0;
  private warpOffsetAY = 0;
  private warpOffsetBX = 0;
  private warpOffsetBY = 0;
  private warpDuration = 0;
  private warpCooldown = 0;
  private mirrorBounceCooldown = 0;

  // HUD objects
  private scoreText!: Phaser.GameObjects.Text;
  private bestText!: Phaser.GameObjects.Text;
  private multText!: Phaser.GameObjects.Text;
  private waveText!: Phaser.GameObjects.Text;
  private feverLabel!: Phaser.GameObjects.Text;
  private shieldIcons: Phaser.GameObjects.Image[] = [];
  private muteText!: Phaser.GameObjects.Text;
  private muteZone!: Phaser.GameObjects.Zone;
  private empIcon!: Phaser.GameObjects.Image;
  private empBtnText!: Phaser.GameObjects.Text;
  private empSubText!: Phaser.GameObjects.Text;
  private empZone!: Phaser.GameObjects.Zone;
  private tutorialCoachGraphics!: Phaser.GameObjects.Graphics;
  private tutorialBannerText!: Phaser.GameObjects.Text;
  private tutorialHandLabel!: Phaser.GameObjects.Text;
  private tutorialSkipText!: Phaser.GameObjects.Text;
  private tutorialSkipZone!: Phaser.GameObjects.Zone;
  private tutorialPhase: 'move' | 'hold' | 'release' | 'complete' | 'off' = 'off';
  private tutorialTimer = 0;
  private tutorialAnimTime = 0;
  private tutorialMoveDist = 0;
  private tutorialLastPtrX = 0;
  private tutorialLastPtrY = 0;
  private practiceZoneX = 0;
  private practiceZoneY = 0;
  private pendingForceTutorial = false;

  private get viewZoom(): number {
    const vw = this.scale.width;
    const vh = this.scale.height;
    if (vw > 1440) {
      return Math.max(1, Math.min(vw / 1400, vh / 780));
    }
    if (vw < 640) {
      return Phaser.Math.Clamp(vw / 640, 0.52, 1);
    }
    return 1;
  }

  private get hudScale(): number {
    return this.viewZoom < 1 ? 1 / this.viewZoom : 1;
  }

  private get arenaW(): number {
    return this.scale.width / this.viewZoom;
  }

  private get arenaH(): number {
    return this.scale.height / this.viewZoom;
  }

  private get maxRadius(): number {
    return Math.min(MAX_RADIUS * this.wireStretchMult, Math.min(this.arenaW, this.arenaH) * 0.42);
  }

  private get currentWave(): number {
    if (this.elapsedRunSec < 12) return 1;
    if (this.elapsedRunSec < 24) return 2;
    if (this.elapsedRunSec < 36) return 3;
    return 4 + Math.floor((this.elapsedRunSec - 36) / 14);
  }

  private get comPadX(): number {
    return Math.min(COM_PAD_X, Math.round(this.arenaW * 0.14));
  }

  private get comMinX(): number {
    return this.comPadX;
  }

  private get comMaxX(): number {
    return Math.max(this.comPadX + 40, this.arenaW - this.comPadX);
  }

  private get comMinY(): number {
    const s = this.hudScale;
    const cssW = this.arenaW / s;
    return Math.round((cssW < 560 ? 148 : COM_PAD_TOP) * s);
  }

  private get comMaxY(): number {
    const s = this.hudScale;
    return Math.max(this.comMinY + 40, this.arenaH - Math.round(COM_PAD_BOTTOM * s));
  }

  // Overlays
  private overlayGroup: Phaser.GameObjects.GameObject[] = [];
  private overlayBackdrop: Phaser.GameObjects.Graphics | null = null;
  private overlayCard: Phaser.GameObjects.Container | null = null;
  private overlayCardBaseW = 560;
  private overlayCardBaseH = 400;
  private repairCountdown = 5.0;
  private repairPaused = false;
  private repairArcGraphics: Phaser.GameObjects.Graphics | null = null;
  private repairCountdownText: Phaser.GameObjects.Text | null = null;
  private lastRepairWholeSec = 5;

  private windowBlurHandler?: () => void;

  constructor() {
    super({ key: 'GameScene' });
  }

  public init(data?: { mode?: GameMode; forceTutorial?: boolean }): void {
    this.pendingInitMode = data?.mode ?? PortalSDK.getSelectedMode();
    this.pendingForceTutorial = Boolean(data?.forceTutorial);
  }

  public create(): void {
    this.resetRunState();

    this.bgGraphics = this.add.graphics().setDepth(0);
    this.wellGraphics = this.add.graphics().setDepth(2);
    this.faceGraphics = this.add.graphics().setDepth(4.5);
    this.tetherGraphics = this.add.graphics().setDepth(5);
    this.fxGraphics = this.add.graphics().setDepth(8);

    this.createCores();
    this.createHUD();
    this.bindInputs();

    const applyCamera = (): void => {
      this.cameras.main.setZoom(this.viewZoom);
      this.cameras.main.centerOn(this.arenaW * 0.5, this.arenaH * 0.5);
    };
    applyCamera();
    this.layoutHUD();
    if (this.tutorialPhase === 'move') {
      this.spawnPracticeCluster();
    }

    const onResize = (): void => {
      applyCamera();
      this.layoutHUD();
      this.layoutOverlay();
      this.comX = Phaser.Math.Clamp(this.comX, this.comMinX, this.comMaxX);
      this.comY = Phaser.Math.Clamp(this.comY, this.comMinY, this.comMaxY);
      this.targetX = Phaser.Math.Clamp(this.targetX, this.comMinX, this.comMaxX);
      this.targetY = Phaser.Math.Clamp(this.targetY, this.comMinY, this.comMaxY);
    };
    this.scale.on('resize', onResize);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off('resize', onResize);
      SoundFX.stopCharge();
      PortalSDK.gameplayStop();
      this.replayCanvasTex = null;
      if (this.textures.exists('tex_replay_preview')) {
        this.textures.remove('tex_replay_preview');
      }
      if (this.windowBlurHandler) {
        window.removeEventListener('blur', this.windowBlurHandler);
        this.windowBlurHandler = undefined;
      }
    });

    SoundFX.startMusic(this.gameMode === 'zen' ? 'zen' : 'game');
    PortalSDK.gameplayStart();

    if (this.gameMode === 'daily') {
      this.spawnFloatingPopup(
        this.arenaW * 0.5,
        this.arenaH * 0.28,
        `DAILY MUTATOR: ${this.dailyConfig.mutatorTitle}`,
        this.dailyConfig.mutatorHex,
        19
      );
    } else if (this.gameMode === 'zen') {
      this.spawnFloatingPopup(this.arenaW * 0.5, this.arenaH * 0.28, 'ZEN FLOW • RELAX & SLICE', '#38ef7d', 20);
    }
  }

  private resetRunState(): void {
    this.theme = PortalSDK.getActiveTheme();
    this.gameMode = this.pendingInitMode ?? PortalSDK.getSelectedMode();
    PortalSDK.setSelectedMode(this.gameMode);
    this.dailyConfig = PortalSDK.getDailyConfig();
    this.rng = this.gameMode === 'daily' ? createSeededRng(this.dailyConfig.seed) : () => Math.random();
    this.dailyRemainingSec = 90.0;
    this.dailyBestScore = this.gameMode === 'daily' ? PortalSDK.getDailyBest(this.dailyConfig.dateKey) : 0;
    this.dailyCompleted = false;
    this.iceArenaMode = this.gameMode === 'daily' && this.dailyConfig.mutatorId === 'zero_friction';
    this.pacifistTimer = 0;
    this.mineSpawnTimer = 1.5;
    this.nextPacifistWave = 5;

    this.arenaModKind = 'none';
    this.arenaModDuration = 0;
    this.arenaModCooldown = 11.0;
    this.arenaModCycleIdx = 0;
    this.spotlightX = this.arenaW * 0.5;
    this.spotlightY = this.arenaH * 0.5;
    this.spotlightVx = 118;
    this.spotlightVy = 86;
    this.portalAX = 62;
    this.portalAY = this.arenaH * 0.5;
    this.portalBX = Math.max(120, this.arenaW - 62);
    this.portalBY = this.arenaH * 0.5;
    this.warpedCore = null;
    this.warpOffsetAX = 0;
    this.warpOffsetAY = 0;
    this.warpOffsetBX = 0;
    this.warpOffsetBY = 0;
    this.warpDuration = 0;
    this.warpCooldown = 0;
    this.mirrorBounceCooldown = 0;

    this.phase = 'playing';

    this.comX = this.arenaW * 0.5;
    this.comY = this.arenaH * 0.5;
    this.comEscapeVx = 0;
    this.comEscapeVy = 0;
    this.targetX = this.arenaW * 0.5;
    this.targetY = this.arenaH * 0.5;

    this.angle = 0;
    this.omega = BASE_OMEGA;
    this.radius = REST_RADIUS;
    this.radialVel = 0;
    this.charge = 0;
    this.isHolding = false;
    this.sliceTimer = 0;
    this.triMorph = 0;

    this.pullOffsetAX = 0;
    this.pullOffsetAY = 0;
    this.pullOffsetBX = 0;
    this.pullOffsetBY = 0;
    this.pullOffsetCX = 0;
    this.pullOffsetCY = 0;
    this.syncCoreCoordinates();
    this.prevCoreAX = this.coreAX;
    this.prevCoreAY = this.coreAY;
    this.prevCoreBX = this.coreBX;
    this.prevCoreBY = this.coreBY;
    this.prevCoreCX = this.coreCX;
    this.prevCoreCY = this.coreCY;

    this.shields = this.maxShields;
    this.invulnTimer = 0.8;
    this.hitStopTimer = 0;

    this.score = 0;
    this.savedBestScore = PortalSDK.getHighScore();
    this.beatBestThisRun = false;
    this.comboCount = 0;
    this.maxCombo = 0;
    this.comboTimer = 0;
    this.repairMinMultiplier = 1;

    this.recentSliceTimes = [];
    this.overdriveTimer = 0;
    this.elapsedRunSec = 0;
    this.spawnTimer = 0.65;
    this.gravitySpawnTimer = 4.0;
    this.pulseBombTimer = 16.0;
    this.twinSpawnTimer = 6.0;
    this.thiefSpawnTimer = 10.0;
    this.showoffSpawnTimer = 14.0;
    this.hypemanSpawnTimer = 12.0;
    this.chonkSpawnTimer = 20.0;
    this.nextEnemyId = 1;
    this.lastReleaseCharge = 0;
    this.snapSliceCount = 0;
    this.empRechargeBaseScore = 0;
    this.celebrationFireworkTimer = 0;
    this.quipCooldown = 1.2;
    this.foleyCooldown = 0;

    this.nextDraftWave = 4;
    this.wireStretchMult =
      this.gameMode === 'daily' && this.dailyConfig.mutatorId === 'hyper_tether' ? 2.0 : 1;
    this.staticArcRanks = 0;
    this.empSiphonRanks = 0;
    this.coreSawbladeUnlocked = false;
    this.coilSpeedMult =
      this.gameMode === 'daily' && this.dailyConfig.mutatorId === 'hyper_tether' ? 1.45 : 1;
    this.scoreBonusMult = 1;

    this.empUsed = this.gameMode === 'zen';
    this.repairUsed = this.gameMode !== 'classic';

    const shouldStartCoach = this.pendingForceTutorial || !PortalSDK.hasCompletedTutorial();
    this.pendingForceTutorial = false;
    this.tutorialPhase =
      shouldStartCoach && (this.gameMode === 'classic' || this.gameMode === 'zen' || this.gameMode === 'daily')
        ? 'move'
        : 'off';
    this.tutorialTimer = 0;
    this.tutorialAnimTime = 0;
    this.tutorialMoveDist = 0;
    this.tutorialLastPtrX = this.arenaW * 0.5;
    this.tutorialLastPtrY = this.arenaH * 0.5;
    this.practiceZoneX = Math.min(this.arenaW - 95, this.arenaW * 0.5 + Math.min(185, this.arenaW * 0.22));
    this.practiceZoneY = Phaser.Math.Clamp(
      this.arenaH * 0.5,
      this.comMinY + 78,
      Math.max(this.comMinY + 84, this.arenaH - 108)
    );

    this.enemies = [];
    this.wells = [];
    this.slicedHalves = [];
    this.shockwaves = [];
    this.sparks = [];
    this.lightningArcs = [];
    this.fireworkSparks = [];
    this.healBolts = [];
    this.koFaces = [];
    this.sweatDrops = [];
    this.coreTrail = [];
    this.popups = [];
    this.overlayGroup = [];
    this.shieldIcons = [];

    this.gridPulse = 0;
    this.gridScroll = 0;
    this.flashAlpha = 0;
    this.repairArcGraphics = null;
    this.repairCountdownText = null;

    this.ghostRun = PortalSDK.getGhostRun();
    this.ghostCursor = 0;
    this.ghostSampleTimer = 0;
    this.recordedGhostSamples = [];

    this.runTotalSlices = 0;
    this.runMidpointSlices = 0;
    this.runThievesSliced = 0;
    this.runEmpActivations = 0;
    this.runBeatSlices = 0;
    this.runBowlingStrikes = 0;
    this.runChonksPopped = 0;
    this.runFeverActivations = 0;
    this.runShieldsLost = 0;
    this.runOneHpSec = 0;
    this.runHoldSec = 0;
    this.runPanicHoldCount = 0;
    this.runHoldingAtMaxReported = false;

    this.replaySampleTimer = 0;
    this.liveReplayBuffer = [];
    this.bestReplayScore = -1;
    this.bestReplayLabel = 'PEAK MOMENT';
    this.bestReplayFrames = [];
    this.pendingReplay = null;
    this.replayCanvasTex = null;
    this.replayPlaybackTimer = 0;
    this.replayLastDrawnIdx = -1;
    this.replayClipMeta = null;
    this.shareExportBusy = false;
  }

  private createCores(): void {
    this.coreAGlow = this.add
      .image(this.coreAX, this.coreAY, 'tex_glow_soft')
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(this.theme.primaryNum)
      .setScale(0.75)
      .setDepth(6);

    this.coreBGlow = this.add
      .image(this.coreBX, this.coreBY, 'tex_glow_soft')
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(this.theme.primaryNum)
      .setScale(0.75)
      .setDepth(6);

    this.coreCGlow = this.add
      .image(this.coreCX, this.coreCY, 'tex_glow_soft')
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(0xffd166)
      .setScale(0.75)
      .setVisible(false)
      .setDepth(6);

    this.coreASprite = this.add
      .image(this.coreAX, this.coreAY, this.theme.coreTexture)
      .setScale(0.66)
      .setDepth(7);

    this.coreBSprite = this.add
      .image(this.coreBX, this.coreBY, this.theme.coreTexture)
      .setScale(0.66)
      .setDepth(7);

    this.coreCSprite = this.add
      .image(this.coreCX, this.coreCY, 'tex_core_gold')
      .setScale(0.66)
      .setVisible(false)
      .setDepth(7);
  }

  private createHUD(): void {
    this.hudGraphics = this.add.graphics().setDepth(20);

    this.scoreText = this.add
      .text(26, 18, '0', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '34px',
        fontStyle: '900',
        color: '#ffffff'
      })
      .setDepth(21);

    this.bestText = this.add
      .text(28, 58, `BEST ${this.savedBestScore.toLocaleString()}`, {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#94a3b8'
      })
      .setDepth(21);

    this.multText = this.add
      .text(28, 78, 'x1', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '20px',
        fontStyle: '900',
        color: this.theme.primaryHex
      })
      .setDepth(21);

    this.waveText = this.add
      .text(640, 22, 'WAVE 1  •  DRIFTER NODES', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#cbd5e1',
        letterSpacing: 2
      })
      .setOrigin(0.5)
      .setDepth(21);

    this.feverLabel = this.add
      .text(640, 62, 'FEVER 0 / 8', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#94a3b8',
        letterSpacing: 1.5
      })
      .setOrigin(0.5)
      .setDepth(21);

    // 5 Shield hex icons top-right
    for (let i = 0; i < this.maxShields; i++) {
      const icon = this.add
        .image(994 + i * 32, 34, 'tex_shield')
        .setTint(this.theme.primaryNum)
        .setDepth(21);
      this.shieldIcons.push(icon);
    }

    // Mute toggle top-right
    this.muteText = this.add
      .text(1212, 34, '', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#00f5d4'
      })
      .setOrigin(0.5)
      .setDepth(21);

    this.muteZone = this.add
      .zone(1212, 34, 96, 36)
      .setDepth(22)
      .setInteractive({ useHandCursor: true });

    this.muteZone.on(
      'pointerdown',
      (
        _pointer: Phaser.Input.Pointer,
        _lx: number,
        _ly: number,
        event: Phaser.Types.Input.EventData
      ) => {
        event.stopPropagation();
        SoundFX.toggleMute();
        this.refreshMuteLabel();
      }
    );
    this.refreshMuteLabel();

    // EMP Overload button bottom-right
    this.empIcon = this.add.image(1124, 668, 'tex_emp_icon').setDepth(21);

    this.empBtnText = this.add
      .text(1196, 661, 'EMP BLAST', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '14px',
        fontStyle: '900',
        color: '#ffd166'
      })
      .setOrigin(0.5)
      .setDepth(21);

    this.empSubText = this.add
      .text(1196, 678, '[SPACE] READY', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#94a3b8'
      })
      .setOrigin(0.5)
      .setDepth(21);

    this.empZone = this.add
      .zone(1176, 668, 168, 52)
      .setDepth(22)
      .setInteractive({ useHandCursor: true });

    this.tutorialCoachGraphics = this.add.graphics().setDepth(19);
    this.tutorialBannerText = this.add
      .text(640, 88, '', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#f8fafc',
        letterSpacing: 1.1
      })
      .setOrigin(0.5)
      .setDepth(21)
      .setVisible(false);

    this.tutorialHandLabel = this.add
      .text(640, 320, '', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '13px',
        fontStyle: '900',
        color: '#00f5d4',
        letterSpacing: 1.2
      })
      .setOrigin(0.5)
      .setShadow(0, 2, '#050711', 6, true, true)
      .setDepth(20)
      .setVisible(false);

    this.tutorialSkipText = this.add
      .text(640, 88, 'SKIP >>', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#94a3b8'
      })
      .setOrigin(0.5)
      .setDepth(21)
      .setVisible(false);

    this.tutorialSkipZone = this.add
      .zone(640, 88, 66, 26)
      .setDepth(22);

    if (this.tutorialPhase !== 'off') {
      this.tutorialSkipZone.setInteractive({ useHandCursor: true });
    }
    this.tutorialSkipZone.on(
      'pointerdown',
      (
        _pointer: Phaser.Input.Pointer,
        _lx: number,
        _ly: number,
        event: Phaser.Types.Input.EventData
      ) => {
        event.stopPropagation();
        if (this.tutorialPhase !== 'off' && this.tutorialPhase !== 'complete') {
          SoundFX.playUI('click');
          this.completePractice(true);
        }
      }
    );

    this.empZone.on(
      'pointerdown',
      (
        _pointer: Phaser.Input.Pointer,
        _lx: number,
        _ly: number,
        event: Phaser.Types.Input.EventData
      ) => {
        event.stopPropagation();
        this.triggerEMP();
      }
    );

    this.layoutHUD();
  }

  private layoutHUD(): void {
    const w = this.arenaW;
    const h = this.arenaH;
    const s = this.hudScale;
    const cssW = w / s;
    const compact = cssW < 920;
    const stackedCenter = cssW < 560;
    const pad = (cssW < 520 ? 14 : 24) * s;

    this.scoreText.setPosition(pad, 16 * s).setScale(s);
    this.bestText.setPosition(pad + 2 * s, 56 * s).setScale(s);
    this.multText.setPosition(pad + 2 * s, 76 * s).setScale(s);

    const centerY = stackedCenter ? 104 * s : 22 * s;
    this.waveText.setPosition(w * 0.5, centerY).setScale(s);
    this.feverLabel.setPosition(w * 0.5, centerY + 40 * s).setScale(s);

    const muteW = 96 * s;
    const muteH = 36 * s;
    const muteX = w - pad - muteW * 0.5;
    const muteY = 34 * s;
    this.muteText.setPosition(muteX, muteY).setScale(s);
    this.muteZone.setPosition(muteX, muteY).setSize(muteW, muteH);

    if (compact) {
      for (let i = 0; i < this.shieldIcons.length; i++) {
        this.shieldIcons[i]
          .setPosition(w - pad - (this.shieldIcons.length - 1 - i) * 26 * s - 12 * s, 72 * s)
          .setScale(s * 0.88);
      }
    } else {
      for (let i = 0; i < this.shieldIcons.length; i++) {
        this.shieldIcons[i]
          .setPosition(w - pad - muteW - 26 * s - (this.shieldIcons.length - 1 - i) * 32 * s - 12 * s, 34 * s)
          .setScale(s);
      }
    }

    const empW = 168 * s;
    const empH = 52 * s;
    const empX = w - pad - empW * 0.5;
    const empY = h - (cssW < 520 ? 38 : 52) * s;

    const empOffset = this.gameMode === 'zen' ? 0 : 20 * s;
    this.empIcon.setPosition(empX - 52 * s, empY).setScale(s);
    this.empBtnText.setPosition(empX + empOffset, empY - 7 * s).setScale(s);
    this.empSubText.setPosition(empX + empOffset, empY + 10 * s).setScale(s);
    this.empZone.setPosition(empX, empY).setSize(empW, empH);
    this.tutorialBannerText.setPosition(w * 0.5, (stackedCenter ? 166 : 88) * s).setScale(s);
    this.practiceZoneX = Phaser.Math.Clamp(this.practiceZoneX, this.comMinX + 40, Math.max(this.comMinX + 50, w - 95));
    this.practiceZoneY = Phaser.Math.Clamp(
      this.practiceZoneY,
      this.comMinY + 78,
      Math.max(this.comMinY + 84, h - 108)
    );
  }

  private refreshMuteLabel(): void {
    const muted = SoundFX.isMuted();
    this.muteText.setText(muted ? 'MUTED' : 'SFX ON');
    this.muteText.setColor(muted ? '#ff8fa3' : '#00f5d4');
  }

  private bindInputs(): void {
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (this.phase !== 'playing') return;
      const wx = Phaser.Math.Clamp(pointer.worldX, this.comMinX, this.comMaxX);
      const wy = Phaser.Math.Clamp(pointer.worldY, this.comMinY, this.comMaxY);
      if (this.tutorialPhase === 'move') {
        this.tutorialMoveDist += Math.hypot(wx - this.tutorialLastPtrX, wy - this.tutorialLastPtrY);
      }
      this.tutorialLastPtrX = wx;
      this.tutorialLastPtrY = wy;
      this.targetX = wx;
      this.targetY = wy;
    });

    this.input.on(
      'pointerdown',
      (pointer: Phaser.Input.Pointer, currentlyOver: Phaser.GameObjects.GameObject[]) => {
        SoundFX.unlock();
        if (this.phase !== 'playing' || PortalSDK.isAdInProgress()) return;
        if (currentlyOver && currentlyOver.length > 0) return;

        this.targetX = Phaser.Math.Clamp(pointer.worldX, this.comMinX, this.comMaxX);
        this.targetY = Phaser.Math.Clamp(pointer.worldY, this.comMinY, this.comMaxY);
        if (this.pacifistTimer > 0) return;
        this.isHolding = true;
        SoundFX.startCharge();
      }
    );

    const handleRelease = (): void => {
      if (!this.isHolding) return;
      if (this.phase === 'playing') {
        this.releaseSlingshot();
      } else {
        this.isHolding = false;
        this.charge = 0;
        SoundFX.stopCharge();
      }
    };

    this.input.on('pointerup', handleRelease);
    this.input.on('pointerupoutside', handleRelease);
    this.input.on('gameout', handleRelease);

    this.input.keyboard?.on('keydown-SPACE', (event: KeyboardEvent) => {
      event.preventDefault();
      if (event.repeat) return;
      if (this.phase === 'playing' && !PortalSDK.isAdInProgress()) {
        if (this.tutorialPhase !== 'off' && this.tutorialPhase !== 'complete') return;
        this.triggerEMP();
      }
    });

    this.input.keyboard?.on('keydown-ESC', () => {
      if (this.phase === 'playing' && this.gameMode === 'zen' && !PortalSDK.isAdInProgress()) {
        SoundFX.playUI('click');
        PortalSDK.gameplayStop();
        this.showFinalGameOverOverlay();
      }
    });

    this.windowBlurHandler = (): void => {
      if (this.isHolding) {
        this.isHolding = false;
        this.charge = 0;
        SoundFX.stopCharge();
      }
    };
    window.addEventListener('blur', this.windowBlurHandler);
  }

  private releaseSlingshot(): void {
    this.isHolding = false;
    const effectiveCharge = Math.max(0.22, this.charge);
    this.charge = 0;
    this.lastReleaseCharge = effectiveCharge;
    this.snapSliceCount = 0;

    // Fling cores outward along radial + orbital tangent vectors
    this.radialVel = (520 + effectiveCharge * 1060) * (0.85 + 0.15 * this.wireStretchMult);
    this.omega = Math.max(this.omega, (4.4 + effectiveCharge * 4.6) * this.coilSpeedMult);
    this.sliceTimer = 0.25 + effectiveCharge * 0.34;
    this.gridPulse = Math.max(this.gridPulse, 0.35 + effectiveCharge * 0.65);

    // Escape recoil away from any pulling Gravity Well
    for (const well of this.wells) {
      if (!this.isWellActive(well)) continue;
      const dx = this.comX - well.x;
      const dy = this.comY - well.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 1 && dist < well.pullRadius * 1.05) {
        const kick = (160 + effectiveCharge * 260) * (1 - dist / (well.pullRadius * 1.15));
        this.comEscapeVx += (dx / dist) * kick;
        this.comEscapeVy += (dy / dist) * kick;
      }
    }
    this.pullOffsetAX *= 0.25;
    this.pullOffsetAY *= 0.25;
    this.pullOffsetBX *= 0.25;
    this.pullOffsetBY *= 0.25;
    this.pullOffsetCX *= 0.25;
    this.pullOffsetCY *= 0.25;

    this.spawnShockwave(this.comX, this.comY, 40 + effectiveCharge * 110, this.getActiveTetherColor(), 3);
    SoundFX.playSnap(effectiveCharge);

    if (this.tutorialPhase !== 'off' && this.tutorialPhase !== 'complete') {
      this.completePractice(false);
    }
  }

  private spawnPracticeCluster(): void {
    const offsets = [
      { dx: -28, dy: -22 },
      { dx: 30, dy: 18 },
      { dx: 22, dy: -26 }
    ];
    for (const off of offsets) {
      const x = this.practiceZoneX + off.dx;
      const y = this.practiceZoneY + off.dy;
      const sprite = this.add.image(x, y, 'tex_drifter').setDepth(4);
      this.enemies.push({
        id: this.nextEnemyId++,
        kind: 'drifter',
        x,
        y,
        vx: 0,
        vy: 0,
        radius: 20,
        sprite,
        rotSpeed: 1.4,
        splitGrace: 0,
        weavePhase: 0,
        isPractice: true
      });
    }
  }

  private clearPracticeTargets(withSparks: boolean): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (!e.isPractice) continue;
      if (withSparks) {
        this.spawnSpark(e.x, e.y, this.theme.primaryNum, 110);
      }
      e.sprite.destroy();
      this.enemies.splice(i, 1);
    }
  }

  private completePractice(skipped: boolean): void {
    PortalSDK.markTutorialCompleted();
    this.tutorialSkipZone.disableInteractive();
    this.tutorialSkipText.setVisible(false);
    this.tutorialHandLabel.setVisible(false);

    if (skipped) {
      this.tutorialPhase = 'off';
      this.clearPracticeTargets(true);
      this.spawnFloatingPopup(this.arenaW * 0.5, this.arenaH * 0.34, 'LET\'S PLAY!', '#00f5d4', 18);
      return;
    }

    this.tutorialPhase = 'complete';
    this.tutorialTimer = 0;
    SoundFX.playUpgradePick();
    this.spawnFloatingPopup(this.comX, Math.max(96, this.comY - 46), 'FOLLOWED LIKE A PRO!', '#38ef7d', 20);
  }

  public update(time: number, delta: number): void {
    const dt = Math.min(0.05, delta / 1000);
    this.gridScroll = (this.gridScroll + dt * (this.overdriveTimer > 0 ? 75 : 32)) % 64;
    this.gridPulse = Math.max(0, this.gridPulse - dt * 2.4);
    this.flashAlpha = Math.max(0, this.flashAlpha - dt * 3.2);
    this.quipCooldown = Math.max(0, this.quipCooldown - dt);
    this.foleyCooldown = Math.max(0, this.foleyCooldown - dt);

    this.updateFX(dt);

    if (this.phase === 'gameover_offer') {
      this.updateRepairCountdown(dt);
    } else if (this.phase === 'gameover_final') {
      this.updateReplayPreviewPlayback(dt);
      if (this.beatBestThisRun || this.score >= 5000) {
        this.celebrationFireworkTimer -= dt;
        if (this.celebrationFireworkTimer <= 0) {
          this.celebrationFireworkTimer = 1.2 + Math.random() * 0.7;
          const fx = Phaser.Math.Between(Math.round(this.arenaW * 0.14), Math.round(this.arenaW * 0.86));
          const fy = Phaser.Math.Between(Math.round(this.arenaH * 0.14), Math.round(this.arenaH * 0.45));
          this.spawnFirework(fx, fy, 26);
        }
      }
    }

    if (this.phase === 'playing') {
      if (this.hitStopTimer > 0) {
        this.hitStopTimer = Math.max(0, this.hitStopTimer - dt);
      } else {
        this.stepSimulation(dt, time);
      }
    }

    this.renderArena();
    this.renderHUD();
  }

  private stepSimulation(dt: number, nowMs: number): void {
    this.tutorialAnimTime += dt;
    const inPractice = this.tutorialPhase !== 'off' && this.tutorialPhase !== 'complete';

    if (this.tutorialPhase !== 'off') {
      this.tutorialTimer += dt;
      const distToZone = Math.hypot(this.comX - this.practiceZoneX, this.comY - this.practiceZoneY);
      if (
        this.tutorialPhase === 'move' &&
        (distToZone <= 98 || (this.isHolding && distToZone <= 165) || (this.tutorialMoveDist >= 95 && distToZone <= 150))
      ) {
        this.tutorialPhase = 'hold';
        this.tutorialTimer = 0;
        SoundFX.playUI('tick');
        this.spawnShockwave(this.practiceZoneX, this.practiceZoneY, 84, 0x38ef7d, 3);
      } else if (this.tutorialPhase === 'hold' && this.isHolding && this.charge >= 0.24) {
        this.tutorialPhase = 'release';
        this.tutorialTimer = 0;
        SoundFX.playUI('tick');
      } else if (this.tutorialPhase === 'complete') {
        if (this.tutorialTimer >= 0.45) {
          this.clearPracticeTargets(true);
        }
        if (this.tutorialTimer >= 2.2) {
          this.tutorialPhase = 'off';
        }
      }
    }

    if (inPractice) {
      this.invulnTimer = Math.max(this.invulnTimer, 0.25);
    } else {
      this.elapsedRunSec += dt;
    }

    if (this.gameMode === 'zen') {
      SoundFX.setZenCombo(this.comboCount);
    }

    if (this.gameMode === 'daily' && !inPractice) {
      this.dailyRemainingSec = Math.max(0, this.dailyRemainingSec - dt);
      if (this.dailyRemainingSec <= 0) {
        this.completeDailyChallenge();
        return;
      }
    }

    if (this.pacifistTimer > 0) {
      this.isHolding = false;
      this.charge = 0;
      SoundFX.stopCharge();
      this.pacifistTimer = Math.max(0, this.pacifistTimer - dt);
      if (this.pacifistTimer <= 0) {
        this.completePacifistWave(nowMs);
      }
    }

    if (this.invulnTimer > 0) {
      this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    }

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.comboCount = 0;
        this.repairMinMultiplier = 1;
      }
    }

    if (this.overdriveTimer > 0 && this.pacifistTimer <= 0) {
      const prevFever = this.overdriveTimer;
      this.overdriveTimer = Math.max(0, this.overdriveTimer - dt);
      const targetMorph = this.overdriveTimer > 0.25 ? 1 : this.overdriveTimer / 0.25;
      this.triMorph = Phaser.Math.Linear(this.triMorph, targetMorph, 1 - Math.exp(-16 * dt));
      if (Math.random() < 0.6) {
        this.spawnSpark(this.coreAX, this.coreAY, 0xffd166, 95);
        this.spawnSpark(this.coreBX, this.coreBY, 0xffd166, 95);
        this.spawnSpark(this.coreCX, this.coreCY, 0x00f5d4, 95);
      }
      if (prevFever > 0 && this.overdriveTimer <= 0) {
        this.spawnShockwave(this.coreCX, this.coreCY, 90, 0x00f5d4, 3);
        for (let k = 0; k < 14; k++) {
          this.spawnSpark(this.coreCX, this.coreCY, 0x00f5d4, 170);
        }
        this.triMorph = 0;
      }
    } else if (this.overdriveTimer <= 0) {
      this.triMorph = 0;
    }

    // Prune rolling 3s Fever window
    while (this.recentSliceTimes.length > 0 && nowMs - this.recentSliceTimes[0] > FEVER_WINDOW_MS) {
      this.recentSliceTimes.shift();
    }

    // Center-of-mass gentle pointer tracking + escape impulse (silky momentum on Ice Arena mutator)
    const trackRate = 1 - Math.exp(-(this.iceArenaMode ? 2.1 : 5.4) * dt);
    this.comX += (this.targetX - this.comX) * trackRate + this.comEscapeVx * dt;
    this.comY += (this.targetY - this.comY) * trackRate + this.comEscapeVy * dt;
    this.comEscapeVx *= Math.exp(-(this.iceArenaMode ? 2.8 : 6.5) * dt);
    this.comEscapeVy *= Math.exp(-(this.iceArenaMode ? 2.8 : 6.5) * dt);

    // Tether spring & spin kinematics
    if (this.isHolding) {
      this.charge = Math.min(1, this.charge + dt * 1.25 * this.coilSpeedMult);
      SoundFX.updateCharge(this.charge);

      const targetOmega = (BASE_OMEGA + this.charge * (MAX_OMEGA - BASE_OMEGA)) * this.coilSpeedMult;
      this.omega = Phaser.Math.Linear(this.omega, targetOmega, 1 - Math.exp(-8.5 * dt));

      const targetHoldRadius = Phaser.Math.Linear(REST_RADIUS, MIN_RADIUS, this.charge);
      const springPull = (targetHoldRadius - this.radius) * 44;
      this.radialVel = (this.radialVel + springPull * dt) * Math.exp(-9.0 * dt);
      this.radius = Phaser.Math.Clamp(this.radius + this.radialVel * dt, MIN_RADIUS, this.maxRadius);
      this.sliceTimer = 0;
    } else {
      const springForce = (REST_RADIUS - this.radius) * 38;
      const dampingForce = -this.radialVel * 4.8;
      this.radialVel += (springForce + dampingForce) * dt;
      this.radius = Phaser.Math.Clamp(this.radius + this.radialVel * dt, MIN_RADIUS, this.maxRadius);

      this.omega = Phaser.Math.Linear(this.omega, BASE_OMEGA * this.coilSpeedMult, 1 - Math.exp(-2.8 * dt));
      if (this.sliceTimer > 0) {
        this.sliceTimer = Math.max(0, this.sliceTimer - dt);
      }
    }

    this.angle += this.omega * dt;

    // Save previous core endpoints for swept-segment slice detection
    this.prevCoreAX = this.coreAX;
    this.prevCoreAY = this.coreAY;
    this.prevCoreBX = this.coreBX;
    this.prevCoreBY = this.coreBY;
    this.prevCoreCX = this.coreCX;
    this.prevCoreCY = this.coreCY;

    // Update Gravity Wells & Dynamic Arena Modifiers (Mirror / Spotlight / Warp Portals)
    this.updateGravityWells(dt);
    this.mirrorBounceCooldown = Math.max(0, this.mirrorBounceCooldown - dt);
    this.updateArenaModifiers(dt);

    this.comX = Phaser.Math.Clamp(this.comX, this.comMinX, this.comMaxX);
    this.comY = Phaser.Math.Clamp(this.comY, this.comMinY, this.comMaxY);
    this.syncCoreCoordinates();

    // Record crescent orbit ribbon trail
    const isFever = this.overdriveTimer > 0;
    this.coreTrail.push({
      ax: this.coreAX,
      ay: this.coreAY,
      bx: this.coreBX,
      by: this.coreBY,
      cx: isFever ? this.coreCX : undefined,
      cy: isFever ? this.coreCY : undefined
    });
    if (this.coreTrail.length > 12) {
      this.coreTrail.shift();
    }

    // Skin-unique ambient sparks while spinning fast or slicing
    if (!isFever && (this.sliceTimer > 0 || this.charge > 0.55) && Math.random() < 0.45) {
      const skinColor = this.theme.id === 'solar_flare' ? 0xff9f1c : this.theme.id === 'void_sawblade' ? 0xc77dff : 0x00f5d4;
      this.spawnSpark(this.coreAX, this.coreAY, skinColor, 75);
      this.spawnSpark(this.coreBX, this.coreBY, skinColor, 75);
    }

    // Update core visuals
    const coreTex = isFever ? 'tex_core_gold' : this.theme.coreTexture;
    if (this.coreASprite.texture.key !== coreTex) {
      this.coreASprite.setTexture(coreTex);
      this.coreBSprite.setTexture(coreTex);
    }

    const beat = SoundFX.getBeatState();
    const coreGlowScale = 1 + beat.beatPulse * 0.22 + beat.dropPulse * 0.14;
    const glowColor = isFever ? 0xffd166 : this.getActiveTetherColor();
    this.coreAGlow.setTint(glowColor).setPosition(this.coreAX, this.coreAY).setScale(coreGlowScale);
    this.coreBGlow.setTint(glowColor).setPosition(this.coreBX, this.coreBY).setScale(coreGlowScale);

    const flashAlpha =
      !isFever && this.invulnTimer > 0 ? (Math.sin(this.elapsedRunSec * 40) > 0 ? 0.35 : 1) : 1;
    const angleBOffset = Phaser.Math.Linear(Math.PI, (2 * Math.PI) / 3, this.triMorph);
    this.coreASprite
      .setPosition(this.coreAX, this.coreAY)
      .setRotation(this.angle)
      .setAlpha(flashAlpha);
    this.coreBSprite
      .setPosition(this.coreBX, this.coreBY)
      .setRotation(this.angle + angleBOffset)
      .setAlpha(flashAlpha);

    // 3rd Phantom Core (active during 8s Tri-Core Fever)
    this.coreCGlow.setVisible(isFever);
    this.coreCSprite.setVisible(isFever);
    if (isFever) {
      const phantomAlpha = Math.min(1, this.triMorph * 0.9 + 0.1) * (0.76 + 0.16 * Math.sin(this.elapsedRunSec * 16));
      this.coreCGlow
        .setPosition(this.coreCX, this.coreCY)
        .setTint(0x00f5d4)
        .setAlpha(phantomAlpha)
        .setScale(coreGlowScale);
      this.coreCSprite
        .setPosition(this.coreCX, this.coreCY)
        .setRotation(this.angle + (4 * Math.PI) / 3)
        .setTint(0x9bf6ff)
        .setAlpha(phantomAlpha);
    }

    // Spawn & move enemies
    if (this.tutorialPhase === 'off' || this.tutorialPhase === 'complete') {
      this.updateSpawning(dt);
    }
    this.updateEnemies(dt, nowMs);
    this.updateBowlingHalves(nowMs);

    // Track telemetry, Ghost Rival samples & 3s Best-Moment replay ring
    if (this.shields === 1) {
      this.runOneHpSec += dt;
      if (
        this.enemies.length >= 4 &&
        this.enemies.some((e) => Math.hypot(e.x - this.comX, e.y - this.comY) <= 155)
      ) {
        this.considerReplayHighlight(95 + this.enemies.length * 5, 'CLUTCH 1-HP SURVIVAL!');
      }
    }
    if (this.isHolding) {
      this.runHoldSec += dt;
      if (this.charge >= 0.94 && !this.runHoldingAtMaxReported) {
        this.runHoldingAtMaxReported = true;
        this.runPanicHoldCount += 1;
      }
    } else {
      this.runHoldingAtMaxReported = false;
    }

    if (!inPractice) {
      this.recordGhostSample(dt);
      this.recordReplayFrame(dt);
    }

    // Auto-applied Wave Upgrades every 3 waves (no mid-run selection pause!) & Pacifist Waves
    if (
      this.phase === 'playing' &&
      this.gameMode === 'classic' &&
      this.pacifistTimer <= 0 &&
      this.currentWave >= this.nextDraftWave
    ) {
      this.nextDraftWave += 3;
      this.applyAutoWaveUpgrade();
    } else if (
      this.phase === 'playing' &&
      this.gameMode === 'classic' &&
      this.pacifistTimer <= 0 &&
      this.currentWave >= this.nextPacifistWave
    ) {
      this.nextPacifistWave += 4;
      if (this.nextPacifistWave === this.nextDraftWave) {
        this.nextPacifistWave += 1;
      }
      this.startPacifistWave();
    }
  }

  private syncCoreCoordinates(): void {
    const angleA = this.angle;
    const angleB = this.angle + Phaser.Math.Linear(Math.PI, (2 * Math.PI) / 3, this.triMorph);
    const angleC = this.angle + (4 * Math.PI) / 3;

    this.coreAX = Phaser.Math.Clamp(
      this.comX + Math.cos(angleA) * this.radius + this.pullOffsetAX + this.warpOffsetAX,
      CORE_PAD,
      this.arenaW - CORE_PAD
    );
    this.coreAY = Phaser.Math.Clamp(
      this.comY + Math.sin(angleA) * this.radius + this.pullOffsetAY + this.warpOffsetAY,
      CORE_PAD,
      this.arenaH - CORE_PAD
    );
    this.coreBX = Phaser.Math.Clamp(
      this.comX + Math.cos(angleB) * this.radius + this.pullOffsetBX + this.warpOffsetBX,
      CORE_PAD,
      this.arenaW - CORE_PAD
    );
    this.coreBY = Phaser.Math.Clamp(
      this.comY + Math.sin(angleB) * this.radius + this.pullOffsetBY + this.warpOffsetBY,
      CORE_PAD,
      this.arenaH - CORE_PAD
    );
    this.coreCX = Phaser.Math.Clamp(
      this.comX + Math.cos(angleC) * this.radius + this.pullOffsetCX,
      CORE_PAD,
      this.arenaW - CORE_PAD
    );
    this.coreCY = Phaser.Math.Clamp(
      this.comY + Math.sin(angleC) * this.radius + this.pullOffsetCY,
      CORE_PAD,
      this.arenaH - CORE_PAD
    );
  }

  private isWellActive(well: GravityWell): boolean {
    return well.age >= well.warnDuration && well.age < well.warnDuration + well.activeDuration;
  }

  private updateGravityWells(dt: number): void {
    // Decay residual pull offsets smoothly
    const decay = Math.exp(-5.0 * dt);
    this.pullOffsetAX *= decay;
    this.pullOffsetAY *= decay;
    this.pullOffsetBX *= decay;
    this.pullOffsetBY *= decay;
    this.pullOffsetCX *= decay;
    this.pullOffsetCY *= decay;

    const angleB = this.angle + Phaser.Math.Linear(Math.PI, (2 * Math.PI) / 3, this.triMorph);
    const rawAX = this.comX + Math.cos(this.angle) * this.radius;
    const rawAY = this.comY + Math.sin(this.angle) * this.radius;
    const rawBX = this.comX + Math.cos(angleB) * this.radius;
    const rawBY = this.comY + Math.sin(angleB) * this.radius;

    for (let i = this.wells.length - 1; i >= 0; i--) {
      const well = this.wells[i];
      well.age += dt;

      if (!well.warnPlayed) {
        well.warnPlayed = true;
        SoundFX.playGravityWarn();
      }

      const totalLife = well.warnDuration + well.activeDuration + well.fadeDuration;
      if (well.age >= totalLife) {
        this.wells.splice(i, 1);
        continue;
      }

      if (!this.isWellActive(well)) continue;

      const distA = Math.hypot(well.x - rawAX, well.y - rawAY);
      const distB = Math.hypot(well.x - rawBX, well.y - rawBY);
      const pullA = distA <= distB;
      const closestDist = pullA ? distA : distB;

      if (closestDist < well.pullRadius && closestDist > 4) {
        const factor = 1 - closestDist / well.pullRadius;
        const targetX = pullA ? rawAX : rawBX;
        const targetY = pullA ? rawAY : rawBY;
        const nx = (well.x - targetX) / closestDist;
        const ny = (well.y - targetY) / closestDist;

        // Reduce pull while actively flinging out so slingshot breaks free cleanly
        const escapeResistance = this.sliceTimer > 0 ? 0.25 : 1.0;
        const comPull = well.strength * (0.35 + 0.65 * factor) * escapeResistance;
        this.comX += nx * comPull * dt;
        this.comY += ny * comPull * dt;

        const offsetAdd = factor * 240 * escapeResistance * dt;
        if (pullA) {
          this.pullOffsetAX = Phaser.Math.Clamp(this.pullOffsetAX + nx * offsetAdd, -48, 48);
          this.pullOffsetAY = Phaser.Math.Clamp(this.pullOffsetAY + ny * offsetAdd, -48, 48);
        } else {
          this.pullOffsetBX = Phaser.Math.Clamp(this.pullOffsetBX + nx * offsetAdd, -48, 48);
          this.pullOffsetBY = Phaser.Math.Clamp(this.pullOffsetBY + ny * offsetAdd, -48, 48);
        }
      }
    }
  }

  private updateSpawning(dt: number): void {
    const r = this.rng;
    const isZen = this.gameMode === 'zen';
    const mutator = this.gameMode === 'daily' ? this.dailyConfig.mutatorId : null;

    // Pacifist "Dodge & Herd" Wave: spawn only glowing mine hazards
    if (this.pacifistTimer > 0) {
      this.mineSpawnTimer -= dt;
      if (this.mineSpawnTimer <= 0) {
        this.mineSpawnTimer = 1.45;
        const activeMines = this.enemies.filter((e) => e.kind === 'mine').length;
        if (activeMines < 18) {
          this.spawnPerimeterEnemy('mine', r() * Math.PI * 2);
        }
      }
      return;
    }

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      const difficulty = isZen ? Math.min(0.45, this.elapsedRunSec / 120) : Math.min(1, this.elapsedRunSec / 75);
      let baseInterval = Phaser.Math.Linear(isZen ? 1.55 : 1.38, isZen ? 0.95 : 0.56, difficulty);
      if (mutator === 'twin_protocol' || mutator === 'hyper_tether') {
        baseInterval *= 0.84;
      }
      this.spawnTimer = baseInterval * (0.85 + r() * 0.3);

      // Spawn 1 to 3 enemies per wave pulse for satisfying multi-slice Fever opportunities
      const clusterRoll = r();
      const count = clusterRoll < 0.22 + difficulty * 0.32 ? 2 : clusterRoll > 0.9 - difficulty * 0.14 ? 3 : 1;

      const baseAngle = r() * Math.PI * 2;
      for (let i = 0; i < count; i++) {
        const angleOffset = (i - (count - 1) * 0.5) * 0.24;
        const allowSplitter = this.elapsedRunSec >= 12 || mutator === 'all_splitters';
        const allowDasher = !isZen && mutator !== 'all_splitters' && this.elapsedRunSec >= 50;
        let kind: EnemyKind = 'drifter';
        const roll = r();
        if (mutator === 'all_splitters') {
          kind = 'splitter';
        } else if (allowDasher && roll < 0.22) {
          kind = 'dasher';
        } else if (allowSplitter && roll < (this.elapsedRunSec >= 36 ? 0.54 : 0.38)) {
          kind = 'splitter';
        }
        this.spawnPerimeterEnemy(kind, baseAngle + angleOffset);
      }
    }

    // Wave 3 (24s+): Linked Twins tactical pairs (skipped in Zen)
    if (!isZen && (this.elapsedRunSec >= 24 || mutator === 'twin_protocol')) {
      this.twinSpawnTimer -= dt;
      if (this.twinSpawnTimer <= 0) {
        this.twinSpawnTimer = (mutator === 'twin_protocol' ? 6.5 : 11.5) + r() * 4.0;
        const activeTwins = this.enemies.filter((e) => e.kind === 'twin').length;
        const cap = mutator === 'twin_protocol' ? 6 : 4;
        if (activeTwins < cap) {
          this.spawnLinkedTwins();
        }
      }
    }

    // Wave 4 (36s+): Gravity Wells (skipped in Zen)
    if (!isZen && this.elapsedRunSec >= 36) {
      this.gravitySpawnTimer -= dt;
      if (this.gravitySpawnTimer <= 0) {
        this.gravitySpawnTimer = 9.5 + r() * 4.0;
        if (this.wells.length < 2) {
          this.spawnGravityWell();
        }
      }
    }

    // Risk/Reward Pulse Bombs (38s+)
    if (this.elapsedRunSec >= 38) {
      this.pulseBombTimer -= dt;
      if (this.pulseBombTimer <= 0) {
        this.pulseBombTimer = 18.0 + r() * 7.0;
        const hasBomb = this.enemies.some((e) => e.kind === 'pulsebomb');
        if (!hasBomb) {
          this.spawnPerimeterEnemy('pulsebomb', r() * Math.PI * 2);
        }
      }
    }

    // Thief Fever Gremlin (14s+, boosted in Gremlin Carnival mutator, skipped in Zen)
    if (!isZen && (this.elapsedRunSec >= 14 || mutator === 'gremlin_chaos')) {
      this.thiefSpawnTimer -= dt;
      if (this.thiefSpawnTimer <= 0) {
        this.thiefSpawnTimer = (mutator === 'gremlin_chaos' ? 7.0 : 16.0) + r() * 5.0;
        const activeThieves = this.enemies.filter((e) => e.kind === 'thief').length;
        if (activeThieves < (mutator === 'gremlin_chaos' ? 2 : 1)) {
          this.spawnPerimeterEnemy('thief', r() * Math.PI * 2);
        }
      }
    }

    // Show-Off Bully (18s+, skipped in Zen)
    if (!isZen && this.elapsedRunSec >= 18 && mutator !== 'all_splitters') {
      this.showoffSpawnTimer -= dt;
      if (this.showoffSpawnTimer <= 0) {
        this.showoffSpawnTimer = 13.5 + r() * 5.0;
        const activeShowoffs = this.enemies.filter((e) => e.kind === 'showoff').length;
        if (activeShowoffs < 2) {
          this.spawnPerimeterEnemy('showoff', r() * Math.PI * 2);
        }
      }
    }

    // Hype-Man Balloon (15s+)
    if (this.elapsedRunSec >= 15) {
      this.hypemanSpawnTimer -= dt;
      if (this.hypemanSpawnTimer <= 0) {
        this.hypemanSpawnTimer = 12.5 + r() * 5.0;
        const activeHype = this.enemies.filter((e) => e.kind === 'hypeman').length;
        if (activeHype < 2) {
          this.spawnPerimeterEnemy('hypeman', r() * Math.PI * 2);
        }
      }
    }

    // Gold "Chonk" Piñata (22s+, boosted in Gremlin Carnival mutator)
    this.chonkSpawnTimer -= dt;
    if ((this.elapsedRunSec >= 22 || mutator === 'gremlin_chaos') && this.chonkSpawnTimer <= 0) {
      this.chonkSpawnTimer = (mutator === 'gremlin_chaos' ? 14.0 : 24.0) + r() * 7.0;
      const activeChonk = this.enemies.filter((e) => e.kind === 'chonk').length;
      if (activeChonk < 1) {
        this.spawnPerimeterEnemy('chonk', r() * Math.PI * 2);
      }
    }
  }

  private spawnLinkedTwins(): void {
    const r = this.rng;
    const w = this.arenaW;
    const h = this.arenaH;
    const baseAngle = r() * Math.PI * 2;
    const halfDiag = Math.hypot(w, h) * 0.48;
    const cx = Phaser.Math.Clamp(w * 0.5 + Math.cos(baseAngle) * halfDiag, -20, w + 20);
    const cy = Phaser.Math.Clamp(h * 0.5 + Math.sin(baseAngle) * halfDiag * 0.65, -20, h + 20);

    const perp = baseAngle + Math.PI * 0.5;
    const sep = Math.min(95, Math.min(w, h) * 0.16);
    const idA = this.nextEnemyId++;
    const idB = this.nextEnemyId++;

    const toCenterAng = Math.atan2(h * 0.5 - cy, w * 0.5 - cx);
    const speed = 78 * (1 + Math.min(0.4, this.elapsedRunSec / 120));

    const offsets = [
      { id: idA, partnerId: idB, sign: -1 },
      { id: idB, partnerId: idA, sign: 1 }
    ];

    for (const o of offsets) {
      const x = cx + Math.cos(perp) * sep * o.sign;
      const y = cy + Math.sin(perp) * sep * o.sign;
      const sprite = this.add.image(x, y, 'tex_twin').setDepth(4);
      this.enemies.push({
        id: o.id,
        kind: 'twin',
        x,
        y,
        vx: Math.cos(toCenterAng) * speed,
        vy: Math.sin(toCenterAng) * speed,
        radius: 17,
        sprite,
        rotSpeed: 1.8 * o.sign,
        splitGrace: 0.25,
        weavePhase: Math.random() * Math.PI * 2,
        partnerId: o.partnerId,
        linkBroken: false,
        stunTimer: 0
      });
    }
  }

  private spawnPerimeterEnemy(kind: EnemyKind, spawnAngle: number): void {
    const r = this.rng;
    const w = this.arenaW;
    const h = this.arenaH;
    const halfDiag = Math.hypot(w, h) * 0.52;
    const x = w * 0.5 + Math.cos(spawnAngle) * halfDiag;
    const y = h * 0.5 + Math.sin(spawnAngle) * (halfDiag * 0.62);

    const clampedX = Phaser.Math.Clamp(x, -36, w + 36);
    const clampedY = Phaser.Math.Clamp(y, -36, h + 36);

    // Aim toward arena center region with organic spread
    const aimX = w * 0.5 + (r() - 0.5) * 260;
    const aimY = h * 0.5 + (r() - 0.5) * 160;
    const dx = aimX - clampedX;
    const dy = aimY - clampedY;
    const dist = Math.max(1, Math.hypot(dx, dy));

    const speedScale =
      (1 + Math.min(0.45, this.elapsedRunSec / 120)) *
      (this.iceArenaMode ? 1.18 : 1);
    const baseSpeed =
      kind === 'thief'
        ? 155
        : kind === 'dasher'
          ? 140
          : kind === 'splitter'
            ? 112
            : kind === 'mine'
              ? 108
              : kind === 'showoff'
                ? 76
                : kind === 'hypeman' || kind === 'pulsebomb'
                  ? 68
                  : kind === 'chonk'
                    ? 52
                    : 84;
    const speed = baseSpeed * speedScale * (0.9 + r() * 0.2);

    const texMap: Record<EnemyKind, string> = {
      drifter: 'tex_drifter',
      splitter: 'tex_splitter',
      miniorb: 'tex_miniorb',
      dasher: 'tex_dasher',
      pulsebomb: 'tex_pulsebomb',
      twin: 'tex_twin',
      thief: 'tex_thief',
      showoff: 'tex_showoff',
      hypeman: 'tex_hypeman',
      chonk: 'tex_chonk',
      mine: 'tex_mine'
    };
    const sprite = this.add.image(clampedX, clampedY, texMap[kind]).setDepth(4);

    this.enemies.push({
      id: this.nextEnemyId++,
      kind,
      x: clampedX,
      y: clampedY,
      vx: (dx / dist) * speed,
      vy: (dy / dist) * speed,
      radius:
        kind === 'chonk'
          ? 34
          : kind === 'showoff'
            ? 23
            : kind === 'thief'
              ? 15
              : kind === 'mine'
                ? 17
                : kind === 'pulsebomb'
                  ? 21
                  : 20,
      sprite,
      rotSpeed:
        kind === 'dasher'
          ? 0
          : kind === 'thief'
            ? 3.8
            : kind === 'mine'
              ? 2.4
              : kind === 'pulsebomb' || kind === 'hypeman'
                ? 1.5
                : kind === 'chonk'
                  ? 0.4
                  : (r() < 0.5 ? -1 : 1) * (0.8 + r() * 1.4),
      splitGrace: kind === 'mine' ? 0.5 : 0,
      weavePhase: r() * Math.PI * 2,
      dashState: kind === 'dasher' ? 'approach' : undefined,
      dashTimer: kind === 'dasher' ? 0.65 : undefined,
      stolenOrb: kind === 'thief' ? false : undefined,
      thiefAge: kind === 'thief' ? 0 : undefined,
      shielded: kind === 'showoff' ? true : undefined,
      flexTimer: kind === 'showoff' ? 2.5 : undefined,
      inflateProgress: kind === 'hypeman' ? 0 : undefined,
      hp: kind === 'chonk' ? 4 : undefined,
      jiggleTimer: kind === 'chonk' ? 0 : undefined,
      bouncesLeft:
        kind === 'mine'
          ? 99
          : this.arenaModKind === 'mirror' || this.iceArenaMode
            ? 3
            : kind === 'drifter' || kind === 'showoff' || kind === 'hypeman' || kind === 'chonk'
              ? 1
              : 0
    });

    if (kind !== 'pulsebomb' && kind !== 'mine' && r() < 0.28) {
      this.maybeShowQuip(
        Phaser.Math.Clamp(clampedX, 70, w - 70),
        Phaser.Math.Clamp(clampedY, 85, h - 50),
        ['Easy.', 'Catch me!', 'Boring.'],
        '#cbd5e1'
      );
    }
  }

  private spawnMiniOrb(
    x: number,
    y: number,
    vx: number,
    vy: number,
    scream?: string
  ): void {
    const sprite = this.add.image(x, y, 'tex_miniorb').setDepth(4);
    this.enemies.push({
      id: this.nextEnemyId++,
      kind: 'miniorb',
      x,
      y,
      vx,
      vy,
      radius: 11,
      sprite,
      rotSpeed: 4.5,
      splitGrace: 0.22,
      weavePhase: 0,
      cowardTimer: scream ? 1.15 : 0
    });
    if (scream) {
      this.spawnFloatingPopup(x, y - 14, scream, '#9ef01a', 13);
    }
  }

  private spawnGravityWell(): void {
    const r = this.rng;
    const w = this.arenaW;
    const h = this.arenaH;
    let wx = w * 0.5;
    let wy = h * 0.5;

    for (let attempt = 0; attempt < 8; attempt++) {
      const cx = Math.floor(210 + r() * Math.max(10, w - 420));
      const cy = Math.floor(160 + r() * Math.max(10, h - 320));
      if (Math.hypot(cx - this.comX, cy - this.comY) > 155) {
        wx = cx;
        wy = cy;
        break;
      }
    }

    this.wells.push({
      x: wx,
      y: wy,
      age: 0,
      warnDuration: 0.9,
      activeDuration: 5.4,
      fadeDuration: 0.5,
      pullRadius: 340,
      strength: 165,
      warnPlayed: false
    });
  }

  private getMirrorBounds(): { minX: number; maxX: number; minY: number; maxY: number } {
    return {
      minX: 18,
      maxX: Math.max(60, this.arenaW - 18),
      minY: Math.round(74 * this.hudScale),
      maxY: Math.max(120, this.arenaH - 18)
    };
  }

  private updateArenaModifiers(dt: number): void {
    // Decay any residual dimensional warp offset smoothly once link releases
    if (this.warpedCore === null) {
      const decay = Math.exp(-15 * dt);
      this.warpOffsetAX = Math.abs(this.warpOffsetAX) < 0.5 ? 0 : this.warpOffsetAX * decay;
      this.warpOffsetAY = Math.abs(this.warpOffsetAY) < 0.5 ? 0 : this.warpOffsetAY * decay;
      this.warpOffsetBX = Math.abs(this.warpOffsetBX) < 0.5 ? 0 : this.warpOffsetBX * decay;
      this.warpOffsetBY = Math.abs(this.warpOffsetBY) < 0.5 ? 0 : this.warpOffsetBY * decay;
    }

    if (this.pacifistTimer > 0) {
      this.arenaModKind = 'none';
      this.arenaModDuration = 0;
      this.warpedCore = null;
      return;
    }

    if (this.arenaModKind !== 'none') {
      this.arenaModDuration -= dt;
      if (this.arenaModKind === 'spotlight') {
        const b = this.getMirrorBounds();
        const padX = Math.min(125, (b.maxX - b.minX) * 0.25);
        const padY = Math.min(115, (b.maxY - b.minY) * 0.25);
        this.spotlightX += this.spotlightVx * dt;
        this.spotlightY += this.spotlightVy * dt;
        if (this.spotlightX < b.minX + padX && this.spotlightVx < 0) {
          this.spotlightX = b.minX + padX;
          this.spotlightVx = -this.spotlightVx;
        } else if (this.spotlightX > b.maxX - padX && this.spotlightVx > 0) {
          this.spotlightX = b.maxX - padX;
          this.spotlightVx = -this.spotlightVx;
        }
        if (this.spotlightY < b.minY + padY && this.spotlightVy < 0) {
          this.spotlightY = b.minY + padY;
          this.spotlightVy = -this.spotlightVy;
        } else if (this.spotlightY > b.maxY - padY && this.spotlightVy > 0) {
          this.spotlightY = b.maxY - padY;
          this.spotlightVy = -this.spotlightVy;
        }
      } else if (this.arenaModKind === 'portals') {
        this.updateWarpPortals(dt);
      }

      if (this.arenaModDuration <= 0) {
        this.arenaModKind = 'none';
        this.arenaModDuration = 0;
        this.warpedCore = null;
        this.arenaModCooldown = 6.5;
      }
      return;
    }

    this.arenaModCooldown -= dt;
    if (this.arenaModCooldown <= 0) {
      const cycle: ArenaModifierKind[] = ['mirror', 'spotlight', 'portals'];
      const next = cycle[this.arenaModCycleIdx % cycle.length];
      this.arenaModCycleIdx += 1;
      this.arenaModKind = next;
      this.arenaModDuration = next === 'portals' ? 16.0 : 15.0;

      if (next === 'mirror') {
        for (const e of this.enemies) {
          e.bouncesLeft = Math.max(e.bouncesLeft ?? 0, 3);
        }
        this.spawnFloatingPopup(this.arenaW * 0.5, this.arenaH * 0.25, 'MIRROR WALLS! • PINBALLS ON!', '#38bdf8', 20);
        this.spawnShockwave(this.comX, this.comY, 260, 0x38bdf8, 4);
      } else if (next === 'spotlight') {
        const b = this.getMirrorBounds();
        this.spotlightX = Phaser.Math.Clamp(
          this.arenaW * (this.rng() < 0.5 ? 0.34 : 0.66),
          b.minX + 100,
          b.maxX - 100
        );
        this.spotlightY = Phaser.Math.Clamp(this.arenaH * 0.5, b.minY + 95, b.maxY - 95);
        this.spotlightVx = (this.rng() < 0.5 ? 1 : -1) * 124;
        this.spotlightVy = (this.rng() < 0.5 ? 1 : -1) * 92;
        this.spawnFloatingPopup(this.arenaW * 0.5, this.arenaH * 0.25, '3x SPOTLIGHT ZONE! • HERD & SLICE!', '#ffd166', 20);
        this.spawnShockwave(this.spotlightX, this.spotlightY, 170, 0xffd166, 4);
      } else {
        this.warpedCore = null;
        this.warpCooldown = 0.2;
        this.updateWarpPortals(dt);
        this.spawnFloatingPopup(this.arenaW * 0.5, this.arenaH * 0.25, 'WARP PORTALS OPEN! • SEND 1 CORE!', '#c77dff', 20);
        this.spawnShockwave(this.portalAX, this.portalAY, 90, 0x00f5d4, 3.5);
        this.spawnShockwave(this.portalBX, this.portalBY, 90, 0xff006e, 3.5);
      }
    }
  }

  private updateWarpPortals(dt: number): void {
    const b = this.getMirrorBounds();
    const edgePad = Math.round(Phaser.Math.Clamp(this.arenaW * 0.085, 42, 108));
    const midY = (b.minY + b.maxY) * 0.5;
    const sway = Math.sin(this.elapsedRunSec * 1.15) * Math.min(82, (b.maxY - b.minY) * 0.22);
    this.portalAX = Math.max(b.minX + 24, edgePad);
    this.portalBX = Math.min(b.maxX - 24, this.arenaW - edgePad);
    this.portalAY = Phaser.Math.Clamp(midY - sway, b.minY + 42, b.maxY - 42);
    this.portalBY = Phaser.Math.Clamp(midY + sway, b.minY + 42, b.maxY - 42);

    if (this.warpCooldown > 0) {
      this.warpCooldown = Math.max(0, this.warpCooldown - dt);
    }

    if (this.warpedCore !== null) {
      this.warpDuration -= dt;
      const curAx = Phaser.Math.Clamp(
        this.comX + Math.cos(this.angle) * this.radius + this.warpOffsetAX,
        CORE_PAD,
        this.arenaW - CORE_PAD
      );
      const curAy = Phaser.Math.Clamp(
        this.comY + Math.sin(this.angle) * this.radius + this.warpOffsetAY,
        CORE_PAD,
        this.arenaH - CORE_PAD
      );
      const angleB = this.angle + Phaser.Math.Linear(Math.PI, (2 * Math.PI) / 3, this.triMorph);
      const curBx = Phaser.Math.Clamp(
        this.comX + Math.cos(angleB) * this.radius + this.warpOffsetBX,
        CORE_PAD,
        this.arenaW - CORE_PAD
      );
      const curBy = Phaser.Math.Clamp(
        this.comY + Math.sin(angleB) * this.radius + this.warpOffsetBY,
        CORE_PAD,
        this.arenaH - CORE_PAD
      );
      const wx = this.warpedCore === 'A' ? curAx : curBx;
      const wy = this.warpedCore === 'A' ? curAy : curBy;
      const hitReturn =
        this.warpCooldown <= 0 &&
        (Math.hypot(wx - this.portalAX, wy - this.portalAY) <= 32 ||
          Math.hypot(wx - this.portalBX, wy - this.portalBY) <= 32);

      if (this.warpDuration <= 0 || hitReturn) {
        this.warpedCore = null;
        this.warpCooldown = 0.5;
        SoundFX.playWarpPortal();
        this.spawnShockwave(wx, wy, 75, 0xc77dff, 3);
      }
      return;
    }

    if (this.warpCooldown > 0) return;

    // Candidate un-warped core coordinates
    const angleB = this.angle + Phaser.Math.Linear(Math.PI, (2 * Math.PI) / 3, this.triMorph);
    const rawAx = this.comX + Math.cos(this.angle) * this.radius + this.pullOffsetAX;
    const rawAy = this.comY + Math.sin(this.angle) * this.radius + this.pullOffsetAY;
    const rawBx = this.comX + Math.cos(angleB) * this.radius + this.pullOffsetBX;
    const rawBy = this.comY + Math.sin(angleB) * this.radius + this.pullOffsetBY;

    const triggerWarp = (core: 'A' | 'B', inX: number, inY: number, outX: number, outY: number): void => {
      this.warpedCore = core;
      this.warpDuration = 3.8;
      this.warpCooldown = 0.45;
      const dx = outX - inX;
      const dy = outY - inY;
      if (core === 'A') {
        this.warpOffsetAX = dx;
        this.warpOffsetAY = dy;
        this.prevCoreAX = Phaser.Math.Clamp(rawAx + dx, CORE_PAD, this.arenaW - CORE_PAD);
        this.prevCoreAY = Phaser.Math.Clamp(rawAy + dy, CORE_PAD, this.arenaH - CORE_PAD);
      } else {
        this.warpOffsetBX = dx;
        this.warpOffsetBY = dy;
        this.prevCoreBX = Phaser.Math.Clamp(rawBx + dx, CORE_PAD, this.arenaW - CORE_PAD);
        this.prevCoreBY = Phaser.Math.Clamp(rawBy + dy, CORE_PAD, this.arenaH - CORE_PAD);
      }
      SoundFX.playWarpPortal();
      this.spawnShockwave(inX, inY, 95, 0x00f5d4, 4);
      this.spawnShockwave(outX, outY, 115, 0xff006e, 4);
      this.spawnFloatingPopup(outX, outY - 28, 'DIMENSIONAL TETHER!', '#c77dff', 19);
    };

    const aAtP1 = Math.hypot(rawAx - this.portalAX, rawAy - this.portalAY) <= 38;
    const aAtP2 = Math.hypot(rawAx - this.portalBX, rawAy - this.portalBY) <= 38;
    const bAtP1 = Math.hypot(rawBx - this.portalAX, rawBy - this.portalAY) <= 38;
    const bAtP2 = Math.hypot(rawBx - this.portalBX, rawBy - this.portalBY) <= 38;

    // Require the opposite core to stay outside the portals so only 1 core enters dimensional space
    if (aAtP1 && !bAtP1 && !bAtP2) {
      triggerWarp('A', this.portalAX, this.portalAY, this.portalBX, this.portalBY);
    } else if (aAtP2 && !bAtP1 && !bAtP2) {
      triggerWarp('A', this.portalBX, this.portalBY, this.portalAX, this.portalAY);
    } else if (bAtP1 && !aAtP1 && !aAtP2) {
      triggerWarp('B', this.portalAX, this.portalAY, this.portalBX, this.portalBY);
    } else if (bAtP2 && !aAtP1 && !aAtP2) {
      triggerWarp('B', this.portalBX, this.portalBY, this.portalAX, this.portalAY);
    }
  }

  private getActiveBeams(): Array<{
    ax: number;
    ay: number;
    bx: number;
    by: number;
    prevAx: number;
    prevAy: number;
    prevBx: number;
    prevBy: number;
    isReflected?: boolean;
  }> {
    const ab = {
      ax: this.coreAX,
      ay: this.coreAY,
      bx: this.coreBX,
      by: this.coreBY,
      prevAx: this.prevCoreAX,
      prevAy: this.prevCoreAY,
      prevBx: this.prevCoreBX,
      prevBy: this.prevCoreBY
    };
    const beams: Array<{
      ax: number;
      ay: number;
      bx: number;
      by: number;
      prevAx: number;
      prevAy: number;
      prevBx: number;
      prevBy: number;
      isReflected?: boolean;
    }> =
      this.overdriveTimer <= 0
        ? [ab]
        : [
            ab,
            {
              ax: this.coreBX,
              ay: this.coreBY,
              bx: this.coreCX,
              by: this.coreCY,
              prevAx: this.prevCoreBX,
              prevAy: this.prevCoreBY,
              prevBx: this.prevCoreCX,
              prevBy: this.prevCoreCY
            },
            {
              ax: this.coreCX,
              ay: this.coreCY,
              bx: this.coreAX,
              by: this.coreAY,
              prevAx: this.prevCoreCX,
              prevAy: this.prevCoreCY,
              prevBx: this.prevCoreAX,
              prevBy: this.prevCoreAY
            }
          ];

    // Optical Mirror Wall laser bounces when Mirror modifier is active
    if (
      this.arenaModKind === 'mirror' &&
      this.pacifistTimer <= 0 &&
      (this.isHolding || this.sliceTimer > 0 || this.overdriveTimer > 0 || this.radialVel < -85)
    ) {
      const dirX = this.coreBX - this.coreAX;
      const dirY = this.coreBY - this.coreAY;
      const len = Math.hypot(dirX, dirY);
      const pDirX = this.prevCoreBX - this.prevCoreAX;
      const pDirY = this.prevCoreBY - this.prevCoreAY;
      const pLen = Math.hypot(pDirX, pDirY);
      if (len > 8 && pLen > 8) {
        const b1 = this.castMirrorBounce(
          this.coreBX,
          this.coreBY,
          dirX / len,
          dirY / len,
          this.prevCoreBX,
          this.prevCoreBY,
          pDirX / pLen,
          pDirY / pLen
        );
        if (b1) beams.push(b1);

        const b2 = this.castMirrorBounce(
          this.coreAX,
          this.coreAY,
          -dirX / len,
          -dirY / len,
          this.prevCoreAX,
          this.prevCoreAY,
          -pDirX / pLen,
          -pDirY / pLen
        );
        if (b2) beams.push(b2);
      }
    }

    return beams;
  }

  private castMirrorBounce(
    ox: number,
    oy: number,
    dx: number,
    dy: number,
    prevOx: number,
    prevOy: number,
    prevDx: number,
    prevDy: number
  ): {
    ax: number;
    ay: number;
    bx: number;
    by: number;
    prevAx: number;
    prevAy: number;
    prevBx: number;
    prevBy: number;
    isReflected: boolean;
  } | null {
    const b = this.getMirrorBounds();
    const solveRay = (rx0: number, ry0: number, rdx: number, rdy: number) => {
      let bestT = 320;
      let hitVertical = false;
      let hitAny = false;

      if (Math.abs(rdx) > 1e-4) {
        const wallX = rdx > 0 ? b.maxX : b.minX;
        const tX = (wallX - rx0) / rdx;
        if (tX > 0 && tX < bestT) {
          const yAt = ry0 + rdy * tX;
          if (yAt >= b.minY - 4 && yAt <= b.maxY + 4) {
            bestT = tX;
            hitVertical = true;
            hitAny = true;
          }
        }
      }
      if (Math.abs(rdy) > 1e-4) {
        const wallY = rdy > 0 ? b.maxY : b.minY;
        const tY = (wallY - ry0) / rdy;
        if (tY > 0 && tY < bestT) {
          const xAt = rx0 + rdx * tY;
          if (xAt >= b.minX - 4 && xAt <= b.maxX + 4) {
            bestT = tY;
            hitVertical = false;
            hitAny = true;
          }
        }
      }
      if (!hitAny) return null;
      const hx = rx0 + rdx * bestT;
      const hy = ry0 + rdy * bestT;
      const reflX = hitVertical ? -rdx : rdx;
      const reflY = hitVertical ? rdy : -rdy;
      return { ax: hx, ay: hy, bx: hx + reflX * 260, by: hy + reflY * 260 };
    };

    const curr = solveRay(ox, oy, dx, dy);
    if (!curr) return null;
    const prev = solveRay(prevOx, prevOy, prevDx, prevDy) ?? curr;
    return {
      ax: curr.ax,
      ay: curr.ay,
      bx: curr.bx,
      by: curr.by,
      prevAx: prev.ax,
      prevAy: prev.ay,
      prevBx: prev.bx,
      prevBy: prev.by,
      isReflected: true
    };
  }

  private isTwinProtected(enemy: EnemyEntity): boolean {
    if (enemy.kind !== 'twin' || enemy.linkBroken || enemy.partnerId === undefined) return false;
    return this.enemies.some((e) => e.id === enemy.partnerId);
  }

  private segmentsIntersect(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    cx: number,
    cy: number,
    dx: number,
    dy: number
  ): { hit: boolean; ix: number; iy: number } {
    const rX = bx - ax;
    const rY = by - ay;
    const sX = dx - cx;
    const sY = dy - cy;
    const denom = rX * sY - rY * sX;
    if (Math.abs(denom) < 1e-6) return { hit: false, ix: 0, iy: 0 };

    const uNum = (cx - ax) * rY - (cy - ay) * rX;
    const tNum = (cx - ax) * sY - (cy - ay) * sX;
    const t = tNum / denom;
    const u = uNum / denom;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
      return { hit: true, ix: ax + t * rX, iy: ay + t * rY };
    }
    return { hit: false, ix: 0, iy: 0 };
  }

  private checkTwinBeamCuts(beams: ReturnType<GameScene['getActiveBeams']>): void {
    for (const twinA of this.enemies) {
      if (twinA.kind !== 'twin' || twinA.linkBroken || twinA.partnerId === undefined) continue;
      if (twinA.id > twinA.partnerId) continue;
      const twinB = this.enemies.find((e) => e.id === twinA.partnerId);
      if (!twinB || twinB.linkBroken) continue;

      let severedAt: { ix: number; iy: number } | null = null;
      for (const beam of beams) {
        const res = this.segmentsIntersect(
          beam.ax,
          beam.ay,
          beam.bx,
          beam.by,
          twinA.x,
          twinA.y,
          twinB.x,
          twinB.y
        );
        if (res.hit) {
          severedAt = res;
          break;
        }
      }

      if (severedAt) {
        twinA.linkBroken = true;
        twinB.linkBroken = true;
        twinA.stunTimer = 2.0;
        twinB.stunTimer = 2.0;
        twinA.splitGrace = 0.14;
        twinB.splitGrace = 0.14;
        this.spawnShockwave(severedAt.ix, severedAt.iy, 64, 0xff0054, 3.5);
        for (let s = 0; s < 14; s++) {
          this.spawnSpark(severedAt.ix, severedAt.iy, 0xff8fa3, 210);
        }
        this.spawnFloatingPopup(severedAt.ix, severedAt.iy - 14, 'LINK SEVERED!', '#ff8fa3', 18);
        this.hitStopTimer = Math.max(this.hitStopTimer, 0.045);
        SoundFX.playLinkSever();
      }
    }
  }

  private updateEnemies(dt: number, nowMs: number): void {
    const isPacifist = this.pacifistTimer > 0;
    const isFever = this.overdriveTimer > 0;
    const isSlicing = !isPacifist && (this.sliceTimer > 0 || (!this.isHolding && this.radialVel < -85) || isFever);
    const beamHitPadding = 9;
    const coreHitRadius = this.coreSawbladeUnlocked ? 19 : 13;
    const beams = this.getActiveBeams();

    if (isSlicing) {
      this.checkTwinBeamCuts(beams);
    }

    const beat = SoundFX.getBeatState();
    const beatScale = 1 + beat.beatPulse * 0.11 + beat.dropPulse * 0.06;

    const snapshot = [...this.enemies];
    for (const enemy of snapshot) {
      if (!this.enemies.includes(enemy)) continue;

      if (enemy.splitGrace > 0) {
        enemy.splitGrace = Math.max(0, enemy.splitGrace - dt);
      }

      enemy.sprite.setScale(1);

      // Enemy movement behaviors
      if (enemy.isPractice) {
        enemy.vx = 0;
        enemy.vy = 0;
      } else if (enemy.kind === 'twin') {
        if ((enemy.stunTimer ?? 0) > 0) {
          enemy.stunTimer = Math.max(0, (enemy.stunTimer ?? 0) - dt);
          enemy.sprite.setTint(Math.sin(this.elapsedRunSec * 36) > 0 ? 0xffffff : 0x38bdf8);
          enemy.sprite.setAlpha(0.78);
          if ((enemy.stunTimer ?? 0) <= 0) {
            const partnerAlive =
              enemy.partnerId !== undefined && this.enemies.some((e) => e.id === enemy.partnerId);
            if (partnerAlive) {
              enemy.linkBroken = false;
            }
            enemy.sprite.clearTint().setAlpha(1);
          }
          // Skip translation while stunned
          enemy.sprite.rotation += enemy.rotSpeed * 0.25 * dt;
          continue;
        }
        enemy.sprite.clearTint().setAlpha(1);
        const curSpeed = Math.hypot(enemy.vx, enemy.vy);
        const curAngle = Math.atan2(enemy.vy, enemy.vx);
        const toPlayer = Math.atan2(this.comY - enemy.y, this.comX - enemy.x);
        const steered = Phaser.Math.Angle.RotateTo(curAngle, toPlayer, 0.48 * dt);
        enemy.vx = Math.cos(steered) * curSpeed;
        enemy.vy = Math.sin(steered) * curSpeed;
      } else if (enemy.kind === 'dasher') {
        if (enemy.dashState === 'approach') {
          enemy.dashTimer = (enemy.dashTimer ?? 0.65) - dt;
          enemy.sprite.rotation = Math.atan2(enemy.vy, enemy.vx);
          if ((enemy.dashTimer ?? 0) <= 0) {
            enemy.dashState = 'aim';
            enemy.dashTimer = 1.05;
            enemy.dashTargetAngle = Math.atan2(this.comY - enemy.y, this.comX - enemy.x);
            enemy.vx = 0;
            enemy.vy = 0;
            SoundFX.playDashWarn();
          }
        } else if (enemy.dashState === 'aim') {
          enemy.dashTimer = (enemy.dashTimer ?? 0) - dt;
          if ((enemy.dashTimer ?? 0) > 0.25) {
            const desired = Math.atan2(this.comY - enemy.y, this.comX - enemy.x);
            enemy.dashTargetAngle = Phaser.Math.Angle.RotateTo(
              enemy.dashTargetAngle ?? desired,
              desired,
              3.2 * dt
            );
          }
          enemy.sprite.rotation = enemy.dashTargetAngle ?? 0;
          if ((enemy.dashTimer ?? 0) <= 0) {
            const launchAng = enemy.dashTargetAngle ?? Math.atan2(this.comY - enemy.y, this.comX - enemy.x);
            const dashSpeed = 540;
            enemy.dashState = 'dash';
            enemy.vx = Math.cos(launchAng) * dashSpeed;
            enemy.vy = Math.sin(launchAng) * dashSpeed;
            SoundFX.playDashLaunch();
            this.spawnSpark(enemy.x, enemy.y, 0xff5400, 160);
          }
        } else {
          // Dashing at high speed
          enemy.sprite.rotation = Math.atan2(enemy.vy, enemy.vx);
          if (Math.random() < 0.55) {
            this.spawnSpark(enemy.x, enemy.y, 0xffbd00, 85);
          }
        }
      } else if (enemy.kind === 'thief') {
        enemy.thiefAge = (enemy.thiefAge ?? 0) + dt;
        enemy.weavePhase += dt * 9.5;
        const sHud = this.hudScale;
        const stackedCenter = this.arenaW / sHud < 560;
        const feverX = this.arenaW * 0.5;
        const feverY = (stackedCenter ? 126 : 44) * sHud;

        if (!enemy.stolenOrb) {
          const toBarAng = Math.atan2(feverY - enemy.y, feverX - enemy.x);
          const spd = 168;
          enemy.vx = Math.cos(toBarAng + Math.sin(enemy.weavePhase * 0.5) * 0.25) * spd;
          enemy.vy = Math.sin(toBarAng + Math.sin(enemy.weavePhase * 0.5) * 0.25) * spd;

          const distBar = Math.hypot(enemy.x - feverX, enemy.y - feverY);
          if (distBar < 62 * sHud || (enemy.thiefAge ?? 0) > 3.6) {
            enemy.stolenOrb = true;
            if (this.recentSliceTimes.length > 0) {
              this.recentSliceTimes.pop();
            } else {
              this.score = Math.max(0, this.score - 120);
            }
            this.spawnFloatingPopup(enemy.x, enemy.y - 18, 'hehe!', '#bef264', 15);
            SoundFX.playThiefLaugh();
          }
        } else {
          // Run away in a cheeky zig-zag toward the nearest edge!
          const fleeAng = Math.atan2(enemy.y - this.comY, enemy.x - this.comX);
          const zig = Math.sin(enemy.weavePhase) * 0.85;
          const spd = 152;
          enemy.vx = Math.cos(fleeAng + zig) * spd;
          enemy.vy = Math.sin(fleeAng + zig) * spd;
        }
      } else if (enemy.kind === 'showoff') {
        enemy.flexTimer = (enemy.flexTimer ?? 2.0) - dt;
        if ((enemy.flexTimer ?? 0) <= 0) {
          enemy.shielded = !enemy.shielded;
          enemy.flexTimer = enemy.shielded ? 2.6 : 2.0;
          if (!enemy.shielded) {
            this.spawnFloatingPopup(enemy.x, enemy.y - 22, 'WHEW...', '#c77dff', 13);
          }
        }
        enemy.weavePhase += dt * 6;
        const flexScale = enemy.shielded ? 1.1 + Math.sin(enemy.weavePhase) * 0.06 : 0.92;
        enemy.sprite.setScale(flexScale);

        const speed = Math.hypot(enemy.vx, enemy.vy);
        const curAngle = Math.atan2(enemy.vy, enemy.vx);
        const toPlayer = Math.atan2(this.comY - enemy.y, this.comX - enemy.x);
        const steered = Phaser.Math.Angle.RotateTo(curAngle, toPlayer, 0.45 * dt);
        enemy.vx = Math.cos(steered) * speed;
        enemy.vy = Math.sin(steered) * speed;
      } else if (enemy.kind === 'hypeman') {
        enemy.weavePhase += dt * 7.5;
        enemy.inflateProgress = Math.min(1, (enemy.inflateProgress ?? 0) + dt / 5.5);
        const baseScale = 0.85 + (enemy.inflateProgress ?? 0) * 0.78;
        const wobble = Math.sin(enemy.weavePhase) * 0.09;
        enemy.sprite.setScale(baseScale * (1 + wobble), baseScale * (1 - wobble));
        enemy.radius = Math.round(18 * baseScale);

        const speed = Math.hypot(enemy.vx, enemy.vy);
        const curAngle = Math.atan2(enemy.vy, enemy.vx);
        const toPlayer = Math.atan2(this.comY - enemy.y, this.comX - enemy.x);
        const steered = Phaser.Math.Angle.RotateTo(curAngle, toPlayer, 0.55 * dt);
        enemy.vx = Math.cos(steered) * speed;
        enemy.vy = Math.sin(steered) * speed;

        if ((enemy.inflateProgress ?? 0) >= 1) {
          // Burp out a harmless smoke ring pushing cores apart!
          this.spawnShockwave(enemy.x, enemy.y, 210, 0x94a3b8, 7);
          this.spawnShockwave(enemy.x, enemy.y, 130, 0xc77dff, 4);
          for (let s = 0; s < 14; s++) {
            this.spawnSpark(enemy.x, enemy.y, 0x94a3b8, 175);
          }
          this.spawnFloatingPopup(enemy.x, enemy.y - 22, 'BURP!', '#cbd5e1', 20);
          SoundFX.playBalloonBurp();

          const pushAng = Math.atan2(this.comY - enemy.y, this.comX - enemy.x);
          this.comEscapeVx += Math.cos(pushAng) * 320;
          this.comEscapeVy += Math.sin(pushAng) * 320;
          this.radialVel = Math.max(this.radialVel, 380);

          const idx = this.enemies.indexOf(enemy);
          if (idx !== -1) this.enemies.splice(idx, 1);
          enemy.sprite.destroy();
          continue;
        }
      } else if (enemy.kind === 'mine') {
        enemy.weavePhase += dt * 5.2;
        enemy.sprite.setScale(1 + Math.sin(enemy.weavePhase) * 0.1);
      } else if (enemy.kind === 'pulsebomb') {
        enemy.weavePhase += dt * 4.5;
        enemy.sprite.setScale(1 + Math.sin(enemy.weavePhase) * 0.12);
      } else if (enemy.kind === 'chonk') {
        enemy.weavePhase += dt * 3.4;
        if ((enemy.jiggleTimer ?? 0) > 0) {
          enemy.jiggleTimer = Math.max(0, (enemy.jiggleTimer ?? 0) - dt);
        }
        const ambientSquash = Math.sin(enemy.weavePhase) * 0.055;
        const jiggle =
          (enemy.jiggleTimer ?? 0) > 0
            ? Math.sin((enemy.jiggleTimer ?? 0) * 38) * ((enemy.jiggleTimer ?? 0) / 0.48) * 0.28
            : 0;
        enemy.sprite.setScale(1 + ambientSquash + jiggle, 1 - ambientSquash - jiggle);
      } else if (enemy.kind === 'drifter') {
        const toCenterAngle = Math.atan2(
          (this.arenaH * 0.5 + this.comY) * 0.5 - enemy.y,
          (this.arenaW * 0.5 + this.comX) * 0.5 - enemy.x
        );
        const curSpeed = Math.hypot(enemy.vx, enemy.vy);
        const curAngle = Math.atan2(enemy.vy, enemy.vx);
        const steered = Phaser.Math.Angle.RotateTo(curAngle, toCenterAngle, 0.36 * dt);
        enemy.vx = Math.cos(steered) * curSpeed;
        enemy.vy = Math.sin(steered) * curSpeed;
      } else if (enemy.kind === 'splitter') {
        enemy.weavePhase += dt * 3.2;
        const speed = Math.hypot(enemy.vx, enemy.vy);
        const curAngle = Math.atan2(enemy.vy, enemy.vx);
        const toPlayer = Math.atan2(this.comY - enemy.y, this.comX - enemy.x);
        const desired = toPlayer + Math.sin(enemy.weavePhase) * 0.45;
        const steered = Phaser.Math.Angle.RotateTo(curAngle, desired, 0.75 * dt);
        enemy.vx = Math.cos(steered) * speed;
        enemy.vy = Math.sin(steered) * speed;
      } else {
        // Coward mini-orb: scatters scared briefly before homing back
        const speed = Math.hypot(enemy.vx, enemy.vy);
        if ((enemy.cowardTimer ?? 0) > 0) {
          enemy.cowardTimer = Math.max(0, (enemy.cowardTimer ?? 0) - dt);
        } else {
          const curAngle = Math.atan2(enemy.vy, enemy.vx);
          const toPlayer = Math.atan2(this.comY - enemy.y, this.comX - enemy.x);
          const steered = Phaser.Math.Angle.RotateTo(curAngle, toPlayer, 1.35 * dt);
          enemy.vx = Math.cos(steered) * speed;
          enemy.vy = Math.sin(steered) * speed;
        }
      }

      enemy.sprite.setScale(enemy.sprite.scaleX * beatScale, enemy.sprite.scaleY * beatScale);

      // Evaluate proximity to nearest active tether beam for Panic Mode (O_O)
      let nearestDistSq = Infinity;
      let nearX = this.comX;
      let nearY = this.comY;
      for (const beam of beams) {
        const abx = beam.bx - beam.ax;
        const aby = beam.by - beam.ay;
        const lenSq = abx * abx + aby * aby;
        if (lenSq < 1) continue;
        const t = Phaser.Math.Clamp(((enemy.x - beam.ax) * abx + (enemy.y - beam.ay) * aby) / lenSq, 0, 1);
        const px = beam.ax + abx * t;
        const py = beam.ay + aby * t;
        const dSq = (enemy.x - px) * (enemy.x - px) + (enemy.y - py) * (enemy.y - py);
        if (dSq < nearestDistSq) {
          nearestDistSq = dSq;
          nearX = px;
          nearY = py;
        }
      }
      const panicDist = this.isHolding || isSlicing ? 180 : 128;
      enemy.panicked =
        enemy.kind !== 'pulsebomb' &&
        !(enemy.kind === 'showoff' && enemy.shielded) &&
        ((enemy.cowardTimer ?? 0) > 0 ||
          enemy.kind === 'hypeman' ||
          nearestDistSq <= panicDist * panicDist);
      enemy.panicLookX = nearX;
      enemy.panicLookY = nearY;

      if (enemy.panicked) {
        // Gentle waddle / flee bias when panicked near stretched tether
        if (!enemy.isPractice && (enemy.kind === 'drifter' || enemy.kind === 'splitter' || enemy.kind === 'miniorb')) {
          const awayAng = Math.atan2(enemy.y - nearY, enemy.x - nearX);
          const waddle = Math.sin(this.elapsedRunSec * 22 + enemy.id) * 0.6;
          enemy.x += Math.cos(awayAng + waddle) * 28 * dt;
          enemy.y += Math.sin(awayAng + waddle) * 28 * dt;
        }

        // Tiny neon sweat droplets popping off brow
        enemy.sweatTimer = (enemy.sweatTimer ?? 0) - dt;
        if (enemy.sweatTimer <= 0) {
          enemy.sweatTimer = 0.22 + Math.random() * 0.16;
          const side = Math.random() < 0.5 ? -1 : 1;
          this.sweatDrops.push({
            x: enemy.x + side * enemy.radius * 0.72,
            y: enemy.y - enemy.radius * 0.52,
            vx: side * (28 + Math.random() * 24),
            vy: -42 - Math.random() * 24,
            color: 0x38bdf8,
            life: 0.38,
            maxLife: 0.38
          });
        }
      }

      enemy.x += enemy.vx * dt;
      enemy.y += enemy.vy * dt;

      // Wall bounce with cartoon boing
      if ((enemy.bouncesLeft ?? 0) > 0) {
        const padX = enemy.radius + 14;
        const padTop = enemy.radius + 78 * this.hudScale;
        const padBot = enemy.radius + 22;
        let bounced = false;
        if (enemy.x < padX && enemy.vx < 0) {
          enemy.x = padX;
          enemy.vx = -enemy.vx;
          bounced = true;
        } else if (enemy.x > this.arenaW - padX && enemy.vx > 0) {
          enemy.x = this.arenaW - padX;
          enemy.vx = -enemy.vx;
          bounced = true;
        }
        if (enemy.y < padTop && enemy.vy < 0) {
          enemy.y = padTop;
          enemy.vy = -enemy.vy;
          bounced = true;
        } else if (enemy.y > this.arenaH - padBot && enemy.vy > 0) {
          enemy.y = this.arenaH - padBot;
          enemy.vy = -enemy.vy;
          bounced = true;
        }
        if (bounced) {
          enemy.bouncesLeft = (enemy.bouncesLeft ?? 1) - 1;
          if (enemy.kind !== 'mine' && this.foleyCooldown <= 0) {
            this.foleyCooldown = 0.45;
            SoundFX.playCartoonBoing();
          }
        }
      }

      // Near-miss taunt + slide-whistle when a threatened enemy survives a slice sweep
      if (isSlicing && nearestDistSq < 110 * 110) {
        enemy.wasPanickedNearSlice = true;
      } else if (!isSlicing && enemy.wasPanickedNearSlice) {
        enemy.wasPanickedNearSlice = false;
        if (enemy.kind === 'dasher' || enemy.kind === 'thief') {
          if (this.foleyCooldown <= 0) {
            this.foleyCooldown = 0.5;
            SoundFX.playSlideWhistle();
          }
        }
        this.maybeShowQuip(enemy.x, enemy.y - 18, ['Missed!', 'Too slow!', 'Haha!'], '#fbbf24');
      }

      const shakeX = enemy.panicked ? (Math.random() - 0.5) * 3.2 : 0;
      const shakeY = enemy.panicked ? (Math.random() - 0.5) * 3.2 : 0;
      enemy.sprite.setPosition(enemy.x + shakeX, enemy.y + shakeY);
      if (enemy.kind !== 'dasher') {
        enemy.sprite.rotation += enemy.rotSpeed * dt;
      }

      if (enemy.kind !== 'twin') {
        if (
          this.arenaModKind === 'spotlight' &&
          Math.hypot(enemy.x - this.spotlightX, enemy.y - this.spotlightY) <=
            this.spotlightRadius + enemy.radius * 0.5
        ) {
          enemy.sprite.setTint(0xffe066);
        } else {
          enemy.sprite.clearTint();
        }
      }

      // Cull far out-of-bounds stragglers
      if (
        enemy.x < -140 ||
        enemy.x > this.arenaW + 140 ||
        enemy.y < -140 ||
        enemy.y > this.arenaH + 140
      ) {
        const idx = this.enemies.indexOf(enemy);
        if (idx !== -1) this.enemies.splice(idx, 1);
        enemy.sprite.destroy();
        continue;
      }

      // Pacifist Hazard Mine check: touching with EITHER tether or cores hurts player
      if (enemy.kind === 'mine') {
        if (enemy.splitGrace <= 0 && this.invulnTimer <= 0) {
          let touchedMine =
            Math.hypot(enemy.x - this.coreAX, enemy.y - this.coreAY) <= enemy.radius + 13 ||
            Math.hypot(enemy.x - this.coreBX, enemy.y - this.coreBY) <= enemy.radius + 13 ||
            (isFever && Math.hypot(enemy.x - this.coreCX, enemy.y - this.coreCY) <= enemy.radius + 13);

          if (!touchedMine) {
            for (const beam of beams) {
              if (this.checkSweptSegmentHit(enemy.x, enemy.y, enemy.radius + 3, beam).hit) {
                touchedMine = true;
                break;
              }
            }
          }

          if (touchedMine) {
            const idx = this.enemies.indexOf(enemy);
            if (idx !== -1) this.enemies.splice(idx, 1);
            enemy.sprite.destroy();
            this.spawnFloatingPopup(enemy.x, enemy.y - 20, 'TOUCHED MINE!', '#ffbe0b', 16);
            this.handleCoreDamaged(enemy.x, enemy.y);
            if (this.phase !== 'playing') return;
          }
        }
        continue;
      }

      // 1. Check Snap Slice intersection across all active beams (1x normally, 3x during Tri-Core Fever, plus mirror bounces)
      if (isSlicing && enemy.splitGrace <= 0) {
        let hitRes: { hit: boolean; t: number; angle: number; isReflected: boolean } = {
          hit: false,
          t: 0.5,
          angle: 0,
          isReflected: false
        };
        for (const beam of beams) {
          const check = this.checkSweptSegmentHit(
            enemy.x,
            enemy.y,
            enemy.radius + beamHitPadding,
            beam
          );
          if (check.hit) {
            hitRes = {
              hit: true,
              t: check.t,
              angle: Math.atan2(beam.by - beam.ay, beam.bx - beam.ax),
              isReflected: Boolean(beam.isReflected)
            };
            break;
          }
        }

        if (hitRes.hit) {
          if (this.isTwinProtected(enemy)) {
            enemy.splitGrace = 0.22;
            this.spawnSpark(enemy.x, enemy.y, 0xff8fa3, 120);
            this.spawnFloatingPopup(enemy.x, enemy.y - 16, 'CUT RED BEAM!', '#ff8fa3', 13);
            SoundFX.playUI('tick');
            continue;
          }
          if (enemy.kind === 'showoff' && enemy.shielded && !hitRes.isReflected) {
            enemy.splitGrace = 0.25;
            this.spawnShockwave(enemy.x, enemy.y, 48, 0xf72585, 3);
            const taunts = ['NICE TRY!', 'TOO SLOW!', 'FLEX!'];
            const taunt = taunts[Math.floor(Math.random() * taunts.length)];
            this.spawnFloatingPopup(enemy.x, enemy.y - 24, taunt, '#f72585', 15);
            SoundFX.playShowoffFlex();
            continue;
          }
          if (hitRes.isReflected) {
            this.spawnFloatingPopup(enemy.x, enemy.y - 34, 'BANK SHOT!', '#38bdf8', 15);
          }
          if (this.hitChonkPinata(enemy)) {
            continue;
          }
          this.handleEnemySliced(enemy, hitRes.t, hitRes.angle, nowMs);
          continue;
        }
      }

      // 2. Check Direct Collision with Core A, Core B (and Core C during Fever)
      const hitCoreA = Math.hypot(enemy.x - this.coreAX, enemy.y - this.coreAY) <= enemy.radius + coreHitRadius;
      const hitCoreB = Math.hypot(enemy.x - this.coreBX, enemy.y - this.coreBY) <= enemy.radius + coreHitRadius;
      const hitCoreC =
        isFever && Math.hypot(enemy.x - this.coreCX, enemy.y - this.coreCY) <= enemy.radius + coreHitRadius;

      if (hitCoreA || hitCoreB || hitCoreC) {
        if (enemy.isPractice) {
          continue;
        }
        if (this.gameMode === 'zen') {
          const hitX = hitCoreA ? this.coreAX : hitCoreB ? this.coreBX : this.coreCX;
          const hitY = hitCoreA ? this.coreAY : hitCoreB ? this.coreBY : this.coreCY;
          const pushAng = Math.atan2(enemy.y - hitY, enemy.x - hitX);
          const spd = Math.max(120, Math.hypot(enemy.vx, enemy.vy));
          enemy.vx = Math.cos(pushAng) * spd;
          enemy.vy = Math.sin(pushAng) * spd;
          enemy.x += Math.cos(pushAng) * 14;
          enemy.y += Math.sin(pushAng) * 14;
          enemy.splitGrace = 0.25;
          this.spawnSpark(enemy.x, enemy.y, 0x38ef7d, 110);
          continue;
        }

        const canContactShatter =
          !isPacifist && (isFever || (this.coreSawbladeUnlocked && isSlicing));
        if (canContactShatter) {
          if (this.isTwinProtected(enemy) || (enemy.kind === 'showoff' && enemy.shielded)) {
            enemy.splitGrace = 0.22;
            this.spawnSpark(enemy.x, enemy.y, 0xf72585, 120);
            if (enemy.kind === 'showoff' && enemy.shielded) {
              SoundFX.playShowoffFlex();
            }
            continue;
          }
          if (this.hitChonkPinata(enemy)) {
            continue;
          }
          const baseAngle = Math.atan2(this.coreBY - this.coreAY, this.coreBX - this.coreAX);
          this.handleEnemySliced(enemy, hitCoreA ? 0.1 : 0.9, baseAngle, nowMs);
          continue;
        }

        if (this.invulnTimer <= 0) {
          const hitX = hitCoreA ? this.coreAX : hitCoreB ? this.coreBX : this.coreCX;
          const hitY = hitCoreA ? this.coreAY : hitCoreB ? this.coreBY : this.coreCY;
          const idx = this.enemies.indexOf(enemy);
          if (idx !== -1) this.enemies.splice(idx, 1);
          enemy.sprite.destroy();
          this.handleCoreDamaged(hitX, hitY);
          if (this.phase !== 'playing') return;
        }
      }
    }
  }

  private checkSweptSegmentHit(
    ex: number,
    ey: number,
    hitRadius: number,
    beam: {
      ax: number;
      ay: number;
      bx: number;
      by: number;
      prevAx: number;
      prevAy: number;
      prevBx: number;
      prevBy: number;
    }
  ): { hit: boolean; t: number } {
    const rSq = hitRadius * hitRadius;
    const subSteps = [0.33, 0.66, 1.0];

    for (const s of subSteps) {
      const ax = Phaser.Math.Linear(beam.prevAx, beam.ax, s);
      const ay = Phaser.Math.Linear(beam.prevAy, beam.ay, s);
      const bx = Phaser.Math.Linear(beam.prevBx, beam.bx, s);
      const by = Phaser.Math.Linear(beam.prevBy, beam.by, s);

      const abx = bx - ax;
      const aby = by - ay;
      const lenSq = abx * abx + aby * aby;
      if (lenSq < 1) continue;

      const t = Phaser.Math.Clamp(((ex - ax) * abx + (ey - ay) * aby) / lenSq, 0, 1);
      const cx = ax + abx * t;
      const cy = ay + aby * t;
      const dx = ex - cx;
      const dy = ey - cy;
      if (dx * dx + dy * dy <= rSq) {
        return { hit: true, t };
      }
    }

    return { hit: false, t: 0.5 };
  }

  private handleEnemySliced(
    enemy: EnemyEntity,
    tAlongTether: number,
    tetherAngle: number,
    nowMs: number,
    chainDepth = 0
  ): void {
    const idx = this.enemies.indexOf(enemy);
    if (idx === -1) return;

    const ex = enemy.x;
    const ey = enemy.y;
    const kind = enemy.kind;
    const isCounterDash = kind === 'dasher' && enemy.dashState === 'dash';

    enemy.sprite.destroy();
    this.enemies.splice(idx, 1);

    const isMidpointVaporize = kind === 'splitter' && tAlongTether >= 0.25 && tAlongTether <= 0.75;
    const isEdgeSplit = kind === 'splitter' && !isMidpointVaporize;
    const isPulseBomb = kind === 'pulsebomb';
    const isThiefJackpot = kind === 'thief' && Boolean(enemy.stolenOrb);
    const isHypeman = kind === 'hypeman';
    const isChonk = kind === 'chonk';

    if (isEdgeSplit && chainDepth === 0) {
      const perpAngle = tetherAngle + Math.PI * 0.5;
      const splitSpeed = 235;
      SoundFX.playBabySqueak();
      this.spawnMiniOrb(
        ex + Math.cos(perpAngle) * 14,
        ey + Math.sin(perpAngle) * 14,
        Math.cos(perpAngle) * splitSpeed,
        Math.sin(perpAngle) * splitSpeed,
        'NOPE!'
      );
      this.spawnMiniOrb(
        ex - Math.cos(perpAngle) * 14,
        ey - Math.sin(perpAngle) * 14,
        -Math.cos(perpAngle) * splitSpeed,
        -Math.sin(perpAngle) * splitSpeed,
        'RUN!'
      );
    }

    // Combo & Multiplier
    this.comboCount += 1;
    this.maxCombo = Math.max(this.maxCombo, this.comboCount);
    this.comboTimer = 2.4;

    const baseMult = Math.max(
      this.repairMinMultiplier,
      Math.min(5, 1 + Math.floor(this.comboCount / 3))
    );
    const activeMult = baseMult;

    const basePoints = isChonk
      ? 600
      : isThiefJackpot
        ? 350
        : isPulseBomb
          ? 300
          : isMidpointVaporize
            ? 250
            : kind === 'showoff'
              ? 240
              : isCounterDash
                ? 220
                : kind === 'twin'
                  ? 180
                  : isHypeman
                    ? 160
                    : kind === 'thief'
                      ? 160
                      : kind === 'miniorb'
                        ? 75
                        : 100;
    const isSpotlightKill =
      this.arenaModKind === 'spotlight' &&
      Math.hypot(ex - this.spotlightX, ey - this.spotlightY) <=
        this.spotlightRadius + enemy.radius * 0.5;
    const points = Math.round(basePoints * activeMult * this.scoreBonusMult * (isSpotlightKill ? 3 : 1));
    this.addScore(points);

    if (isSpotlightKill) {
      if (this.overdriveTimer <= 0) {
        this.recentSliceTimes.push(nowMs, nowMs);
      }
      const feverTargetX = this.arenaW * 0.5;
      const feverTargetY = (this.arenaW / this.hudScale < 560 ? 126 : 44) * this.hudScale;
      for (let i = 0; i < 2; i++) {
        this.healBolts.push({
          startX: ex,
          startY: ey,
          endX: feverTargetX,
          endY: feverTargetY,
          ctrlX: (ex + feverTargetX) * 0.5 + (i === 0 ? -90 : 90),
          ctrlY: Math.min(ey, feverTargetY) - 65,
          color: 0xffd166,
          life: 0.52,
          maxLife: 0.52
        });
      }
      this.spawnShockwave(ex, ey, 95, 0xffd166, 3.5);
      this.spawnFloatingPopup(ex, ey - 46, '3x SPOTLIGHT! +FEVER', '#ffd166', 17);
      SoundFX.playBeatBonus();
    }

    // Visual slice halves + sparks + hit-stop
    const sliceColor =
      isChonk || this.overdriveTimer > 0
        ? 0xffd166
        : isPulseBomb
          ? 0x00f5d4
          : isThiefJackpot || kind === 'thief'
            ? 0xbef264
            : kind === 'showoff'
              ? 0xf72585
              : isHypeman
                ? 0xff70a6
                : kind === 'twin'
                  ? 0xff0054
                  : kind === 'dasher'
                    ? 0xff5400
                    : kind === 'splitter' || kind === 'miniorb'
                      ? 0x38ef7d
                      : 0xff4d6d;

    const isHighTensionBowling =
      chainDepth === 0 && (this.lastReleaseCharge >= 0.62 || this.overdriveTimer > 0);
    const isMirrorPinball = chainDepth === 0 && this.arenaModKind === 'mirror';

    this.spawnSlicedHalves(
      ex,
      ey,
      tetherAngle,
      enemy.radius,
      kind === 'drifter' || kind === 'twin' || kind === 'showoff' ? 6 : kind === 'thief' ? 3 : 8,
      sliceColor,
      isHighTensionBowling,
      isMirrorPinball
    );
    this.koFaces.push({
      x: ex,
      y: ey,
      radius: enemy.radius,
      life: 0.18,
      maxLife: 0.18
    });
    if (isChonk) {
      const chonkColors = [0xffd166, 0xfff3b0, 0xff9f1c, 0x00f5d4, 0xff006e];
      for (let s = 0; s < 34; s++) {
        this.spawnSpark(ex, ey, chonkColors[s % chonkColors.length], 340);
      }
      this.spawnFirework(ex, ey, 28);
      SoundFX.playBalloonPop();
      SoundFX.playPulseBomb();
    } else if (isHypeman) {
      const confetti = [0x00f5d4, 0xff006e, 0xffd166, 0x38ef7d, 0x70d6ff];
      for (let s = 0; s < 26; s++) {
        this.spawnSpark(ex, ey, confetti[s % confetti.length], 290);
      }
      SoundFX.playBalloonPop();
    } else {
      const sparkCount = isMidpointVaporize || isPulseBomb || isThiefJackpot ? 22 : 12;
      for (let s = 0; s < sparkCount; s++) {
        this.spawnSpark(
          ex,
          ey,
          isMidpointVaporize ? 0xffd166 : sliceColor,
          isMidpointVaporize || isPulseBomb ? 280 : 195
        );
      }
    }
    this.spawnShockwave(
      ex,
      ey,
      isPulseBomb ? 260 : isChonk ? 180 : isMidpointVaporize || isHypeman ? 88 : 44,
      isMidpointVaporize || isChonk ? 0xffd166 : sliceColor,
      isPulseBomb || isChonk ? 5 : 2.5
    );

    const hitStop =
      isPulseBomb || isChonk ? 0.065 : isMidpointVaporize || isCounterDash || isThiefJackpot ? 0.055 : 0.032;
    this.hitStopTimer = Math.max(this.hitStopTimer, hitStop);
    this.cameras.main.shake(
      isPulseBomb || isChonk ? 160 : isMidpointVaporize ? 120 : 85,
      isPulseBomb || isChonk ? 0.011 : isMidpointVaporize ? 0.008 : 0.005
    );

    const popupLabel = isChonk
      ? `+${points} CHONK BURST! +3 FEVER`
      : isThiefJackpot
        ? `+${points} GOTCHA! +2 FEVER`
        : isHypeman
          ? `+${points} POP! PARTY!`
          : kind === 'showoff'
            ? `+${points} GOT HIM!`
            : isPulseBomb
              ? `+${points} PULSE BOOM!`
              : isMidpointVaporize
                ? `+${points} VAPORIZE!`
                : isCounterDash
                  ? `+${points} COUNTER!`
                  : chainDepth > 0
                    ? `+${points} CHAIN!`
                    : isEdgeSplit
                      ? `+${points} SPLIT`
                      : this.comboCount >= 2
                        ? `+${points} x${activeMult}`
                        : `+${points}`;
    const popupColor = isChonk
      ? '#ffd166'
      : isThiefJackpot
        ? '#bef264'
        : isHypeman
          ? '#ff70a6'
          : isPulseBomb || chainDepth > 0
            ? '#00f5d4'
            : isMidpointVaporize || isCounterDash || this.overdriveTimer > 0
              ? '#ffd166'
              : '#00f5d4';
    this.spawnFloatingPopup(
      ex,
      ey - 10,
      popupLabel,
      popupColor,
      isMidpointVaporize || isPulseBomb || isThiefJackpot || isChonk ? 19 : 16
    );

    if (!isHypeman && !isChonk) {
      if (kind === 'miniorb') {
        SoundFX.playRubberDuck();
      } else {
        SoundFX.playSlice(this.comboCount, isMidpointVaporize || isCounterDash || isThiefJackpot);
      }
    }

    this.runTotalSlices += 1;
    if (isMidpointVaporize) this.runMidpointSlices += 1;
    if (kind === 'thief') this.runThievesSliced += 1;
    if (isChonk) {
      this.runChonksPopped += 1;
      this.considerReplayHighlight(165, 'CHONK PINATA BURST!');
    }

    const beat = SoundFX.getBeatState();
    if (chainDepth === 0 && beat.isBeatWindow) {
      this.runBeatSlices += 1;
      const beatBonus = Math.round(75 * activeMult * this.scoreBonusMult);
      this.addScore(beatBonus);
      this.gridPulse = Math.max(this.gridPulse, 0.55);
      this.spawnShockwave(ex, ey, 68, 0xff70a6, 3);
      for (let s = 0; s < 8; s++) {
        this.spawnSpark(ex, ey, s % 2 === 0 ? 0xff70a6 : 0x00f5d4, 240);
      }
      this.spawnFloatingPopup(
        ex,
        ey - (isPulseBomb ? 56 : 32),
        `BEAT SLICE! +${beatBonus}`,
        '#ff70a6',
        15
      );
      SoundFX.playBeatBonus();
    }

    if (chainDepth === 0 && !isPulseBomb && !isThiefJackpot && !isHypeman && !isChonk && Math.random() < 0.34) {
      this.maybeShowQuip(ex, ey + 18, ['Rude.', 'Wait—!', 'Oof.', 'Not fair!'], '#f8fafc');
    }

    if (isThiefJackpot && this.overdriveTimer <= 0) {
      this.recentSliceTimes.push(nowMs);
    }

    if (isChonk) {
      if (this.overdriveTimer <= 0) {
        this.recentSliceTimes.push(nowMs, nowMs);
      }
      const feverTargetX = this.arenaW * 0.5;
      const feverTargetY = (this.arenaW / this.hudScale < 560 ? 126 : 44) * this.hudScale;
      for (let i = 0; i < 3; i++) {
        this.healBolts.push({
          startX: ex,
          startY: ey,
          endX: feverTargetX,
          endY: feverTargetY,
          ctrlX: (ex + feverTargetX) * 0.5 + (i - 1) * 110,
          ctrlY: Math.min(ey, feverTargetY) - 70 - i * 25,
          color: 0xffd166,
          life: 0.62,
          maxLife: 0.62
        });
      }
    }

    // Pulse Bomb friendly detonation: clears nearby enemies & restores +1 shield
    if (isPulseBomb && chainDepth === 0) {
      SoundFX.playPulseBomb();
      this.gridPulse = 1;
      if (this.shields < this.maxShields) {
        this.shields = Math.min(this.maxShields, this.shields + 1);
        this.spawnHealBolts(ex, ey);
        this.spawnFloatingPopup(ex, ey - 38, '+1 SHIELD RESTORED!', '#38ef7d', 18);
      }
      const blastTargets = this.enemies.filter(
        (e) => e.kind !== 'pulsebomb' && !this.isTwinProtected(e) && Math.hypot(e.x - ex, e.y - ey) <= 280
      );
      for (const target of blastTargets) {
        this.spawnLightningArc(ex, ey, target.x, target.y, 0x00f5d4);
        this.handleEnemySliced(target, 0.5, tetherAngle, nowMs, 2);
      }
    }

    // Multi-slice snap banner & Hit-Stop on single release
    if (chainDepth === 0) {
      this.snapSliceCount += 1;
      if (this.snapSliceCount >= 2 && this.empUsed && this.empSiphonRanks > 0) {
        this.empRechargeBaseScore -= Math.round(EMP_RECHARGE_SCORE * 0.3 * this.empSiphonRanks);
        this.checkEmpRecharge();
      }
      if (this.snapSliceCount === 2) {
        this.spawnFloatingPopup(this.comX, this.comY - 46, 'DOUBLE SNAP!', '#00f5d4', 18);
      } else if (this.snapSliceCount === 3) {
        this.spawnFloatingPopup(this.comX, this.comY - 52, 'TRIPLE SNAP!', '#ffd166', 21);
        this.hitStopTimer = Math.max(this.hitStopTimer, 0.045);
        this.cameras.main.shake(110, 0.008);
      } else if (this.snapSliceCount >= 4) {
        this.spawnFloatingPopup(this.comX, this.comY - 56, `MEGA SNAP x${this.snapSliceCount}!`, '#ff006e', 23);
        this.hitStopTimer = Math.max(this.hitStopTimer, 0.055);
        this.cameras.main.shake(140, 0.01);
      }
      if (this.snapSliceCount >= 2) {
        const snapLabel =
          this.snapSliceCount >= 4
            ? `MEGA SNAP x${this.snapSliceCount}!`
            : this.snapSliceCount === 3
              ? 'TRIPLE SNAP!'
              : 'DOUBLE SNAP!';
        this.considerReplayHighlight(
          115 + this.snapSliceCount * 45 + (this.shields === 1 ? 35 : 0),
          snapLabel
        );
      }
    }

    // Overdrive Fever tracker: 8+ slices within 3s
    if (this.overdriveTimer <= 0) {
      this.recentSliceTimes.push(nowMs);
      if (this.recentSliceTimes.length >= FEVER_SLICE_TARGET) {
        this.activateOverdriveFever();
      }
    }

    // Chain Lightning on high-charge snaps (>= 70%), Static Arc draft, or Tri-Core Fever
    const maxChainHops =
      (this.lastReleaseCharge >= 0.7 || this.overdriveTimer > 0 ? 2 : 0) + this.staticArcRanks;
    if (chainDepth < maxChainHops) {
      this.triggerChainLightning(ex, ey, chainDepth + 1, tetherAngle, nowMs);
    }
  }

  private triggerChainLightning(
    originX: number,
    originY: number,
    nextDepth: number,
    tetherAngle: number,
    nowMs: number
  ): void {
    let bestTarget: EnemyEntity | null = null;
    let bestDist = this.staticArcRanks > 0 && this.lastReleaseCharge < 0.7 ? 195 : 235;

    for (const candidate of this.enemies) {
      if (
        candidate.splitGrace > 0 ||
        candidate.kind === 'pulsebomb' ||
        candidate.kind === 'mine' ||
        this.isTwinProtected(candidate) ||
        (candidate.kind === 'showoff' && candidate.shielded)
      ) {
        continue;
      }
      const d = Math.hypot(candidate.x - originX, candidate.y - originY);
      if (d < bestDist) {
        bestDist = d;
        bestTarget = candidate;
      }
    }

    if (!bestTarget) return;

    const boltColor = this.overdriveTimer > 0 ? 0xffd166 : this.theme.primaryNum;
    this.spawnLightningArc(originX, originY, bestTarget.x, bestTarget.y, boltColor);
    SoundFX.playChainLightning(nextDepth);
    this.handleEnemySliced(bestTarget, 0.5, tetherAngle, nowMs, nextDepth);
  }

  private spawnLightningArc(x1: number, y1: number, x2: number, y2: number, color: number): void {
    const segs = 6;
    const points: Array<{ x: number; y: number }> = [{ x: x1, y: y1 }];
    for (let i = 1; i < segs; i++) {
      const t = i / segs;
      points.push({
        x: Phaser.Math.Linear(x1, x2, t) + (Math.random() - 0.5) * 28,
        y: Phaser.Math.Linear(y1, y2, t) + (Math.random() - 0.5) * 28
      });
    }
    points.push({ x: x2, y: y2 });
    this.lightningArcs.push({ points, color, life: 0.22, maxLife: 0.22 });
  }

  private spawnFirework(cx: number, cy: number, count = 32): void {
    const palette = [0x00f5d4, 0xff006e, 0xffd166, 0x38ef7d, 0xc77dff];
    const mainColor = palette[Math.floor(Math.random() * palette.length)];
    this.spawnShockwave(cx, cy, 130, mainColor, 3.5);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.16;
      const spd = 140 + Math.random() * 240;
      const c = i % 3 === 0 ? 0xffffff : i % 2 === 0 ? mainColor : palette[(i + 2) % palette.length];
      const maxLife = 0.65 + Math.random() * 0.45;
      this.fireworkSparks.push({
        x: cx,
        y: cy,
        prevX: cx,
        prevY: cy,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        color: c,
        size: 2.2 + Math.random() * 1.8,
        life: maxLife,
        maxLife,
        gravity: 130
      });
    }
    SoundFX.playFirework();
  }

  private spawnHealBolts(fromX: number, fromY: number): void {
    for (let i = 0; i < Math.min(this.shields, this.shieldIcons.length); i++) {
      const icon = this.shieldIcons[i];
      this.healBolts.push({
        startX: fromX,
        startY: fromY,
        endX: icon.x,
        endY: icon.y,
        ctrlX: (fromX + icon.x) * 0.5 + (i % 2 === 0 ? -90 : 90),
        ctrlY: Math.min(fromY, icon.y) - 80,
        color: 0x38ef7d,
        life: 0.55,
        maxLife: 0.55
      });
    }
  }

  private activateOverdriveFever(): void {
    this.recentSliceTimes = [];
    this.overdriveTimer = FEVER_DURATION;
    this.runFeverActivations += 1;
    this.considerReplayHighlight(135, 'TRI-CORE FEVER!');
    this.gridPulse = 1;
    this.flashColor = 0xffd166;
    this.flashAlpha = 0.25;

    this.spawnShockwave(this.comX, this.comY, 340, 0xffd166, 5);
    this.spawnShockwave(this.comX, this.comY, 220, 0x00f5d4, 3.5);
    this.spawnFloatingPopup(this.comX, this.comY - 40, 'TRI-CORE FEVER! 8s', '#ffd166', 24);

    SoundFX.playOverdrive();
    PortalSDK.happytime();
  }

  private checkEmpRecharge(): void {
    if (this.empUsed && this.score - this.empRechargeBaseScore >= EMP_RECHARGE_SCORE) {
      this.empUsed = false;
      this.gridPulse = 0.85;
      this.spawnShockwave(this.comX, this.comY, 150, 0xffd166, 3.5);
      this.spawnFloatingPopup(this.comX, this.comY - 44, 'EMP RECHARGED!', '#ffd166', 21);
      SoundFX.playPulseBomb();
    }
  }

  private addScore(points: number): void {
    this.score += Math.round(points);
    if (this.gameMode === 'daily') {
      if (this.score > this.dailyBestScore) {
        if (this.dailyBestScore > 0 && !this.beatBestThisRun) {
          this.beatBestThisRun = true;
          this.spawnFloatingPopup(this.arenaW * 0.5, 130, 'NEW DAILY CROWN!', '#ffd166', 24);
          this.spawnFirework(this.arenaW * 0.28, this.arenaH * 0.28, 28);
          this.spawnFirework(this.arenaW * 0.72, this.arenaH * 0.28, 28);
          PortalSDK.happytime();
        }
        this.dailyBestScore = PortalSDK.saveDailyBest(this.score, this.dailyConfig.dateKey);
      }
      this.checkEmpRecharge();
      return;
    }

    if (this.gameMode === 'zen') {
      return;
    }

    if (this.score > this.savedBestScore) {
      if (this.savedBestScore > 0 && !this.beatBestThisRun) {
        this.beatBestThisRun = true;
        this.spawnFloatingPopup(this.arenaW * 0.5, 130, 'NEW HIGH SCORE!', '#ffd166', 24);
        this.spawnFirework(this.arenaW * 0.28, this.arenaH * 0.28, 30);
        this.spawnFirework(this.arenaW * 0.72, this.arenaH * 0.28, 30);
        PortalSDK.happytime();
      }
      this.savedBestScore = PortalSDK.saveHighScore(this.score);
    }

    this.checkEmpRecharge();
  }

  private handleCoreDamaged(hitX: number, hitY: number): void {
    this.shields = Math.max(0, this.shields - 1);
    this.runShieldsLost += 1;
    this.invulnTimer = 1.65;
    this.isHolding = false;
    this.charge = 0;
    SoundFX.playShieldBreak();

    this.flashColor = 0xff006e;
    this.flashAlpha = 0.34;
    this.cameras.main.shake(220, 0.015);
    this.spawnShockwave(hitX, hitY, 240, 0xff006e, 4.5);

    // Knock back nearby enemies safely
    for (const enemy of this.enemies) {
      const dx = enemy.x - hitX;
      const dy = enemy.y - hitY;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.1 && dist < 260) {
        const push = 390 * (1 - dist / 260) + 120;
        enemy.vx = (dx / dist) * push;
        enemy.vy = (dy / dist) * push;
      }
    }

    if (this.shields <= 0) {
      this.triggerGameOver();
    }
  }

  private triggerEMP(): void {
    if (this.phase !== 'playing' || PortalSDK.isAdInProgress()) return;

    if (this.gameMode === 'zen') {
      SoundFX.unlock();
      SoundFX.playUI('click');
      PortalSDK.gameplayStop();
      this.showFinalGameOverOverlay();
      return;
    }

    if (this.empUsed || this.pacifistTimer > 0) return;

    SoundFX.unlock();
    this.empUsed = true;
    this.runEmpActivations += 1;
    this.considerReplayHighlight(150, 'EMP SHOCKWAVE!');
    this.empRechargeBaseScore = Number.MAX_SAFE_INTEGER;
    this.gridPulse = 1;
    this.flashColor = 0x00f5d4;
    this.flashAlpha = 0.42;
    this.hitStopTimer = Math.max(this.hitStopTimer, 0.085);
    this.cameras.main.shake(280, 0.016);
    this.spawnShockwave(this.comX, this.comY, 920, 0x00f5d4, 7);
    this.spawnShockwave(this.comX, this.comY, 680, 0xffd166, 4);
    SoundFX.playEMP();

    const nowMs = this.time.now;
    const targets = [...this.enemies];
    const count = targets.length;
    for (const enemy of targets) {
      this.handleEnemySliced(enemy, 0.5, 0, nowMs, 2);
    }
    this.empRechargeBaseScore = this.score;
    this.wells = [];

    if (count === 0) {
      this.spawnFloatingPopup(this.comX, this.comY - 30, 'EMP DETONATED!', '#00f5d4', 22);
    }
  }

  private completeDailyChallenge(): void {
    this.dailyCompleted = true;
    this.isHolding = false;
    this.charge = 0;
    SoundFX.stopCharge();
    SoundFX.playOverdrive();
    this.spawnFirework(this.arenaW * 0.28, this.arenaH * 0.3, 30);
    this.spawnFirework(this.arenaW * 0.72, this.arenaH * 0.3, 30);
    PortalSDK.happytime();
    PortalSDK.gameplayStop();
    this.showFinalGameOverOverlay();
  }

  private startPacifistWave(): void {
    this.pacifistTimer = 15.0;
    this.mineSpawnTimer = 1.45;
    this.isHolding = false;
    this.charge = 0;
    this.sliceTimer = 0;
    SoundFX.stopCharge();
    SoundFX.playPacifistStart();

    // Clear non-mine targets safely so the screen becomes a pure dodge & weave puzzle
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.kind !== 'mine') {
        this.spawnSpark(e.x, e.y, 0x00f5d4, 150);
        e.sprite.destroy();
        this.enemies.splice(i, 1);
      }
    }
    this.wells = [];

    this.flashColor = 0xffbe0b;
    this.flashAlpha = 0.2;
    this.spawnShockwave(this.comX, this.comY, 260, 0xffbe0b, 4);
    this.spawnFloatingPopup(this.arenaW * 0.5, this.arenaH * 0.28, 'PACIFIST WAVE! THREAD MINES 15s!', '#ffbe0b', 20);

    // Initial perimeter ring of mines with clean safe margin away from cores
    const initCount = 11;
    for (let i = 0; i < initCount; i++) {
      this.spawnPerimeterEnemy('mine', (i / initCount) * Math.PI * 2 + this.rng() * 0.2);
    }
  }

  private completePacifistWave(nowMs: number): void {
    this.pacifistTimer = 0;
    SoundFX.playPacifistClear();
    this.flashColor = 0xffd166;
    this.flashAlpha = 0.36;
    this.gridPulse = 1;
    this.cameras.main.shake(220, 0.012);

    const mines = this.enemies.filter((e) => e.kind === 'mine');
    const clearBonus = 500 + mines.length * 150;
    this.addScore(clearBonus);

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const m = this.enemies[i];
      if (m.kind === 'mine') {
        this.spawnShockwave(m.x, m.y, 130, 0xffbe0b, 3.5);
        for (let s = 0; s < 14; s++) {
          this.spawnSpark(m.x, m.y, s % 2 === 0 ? 0xffd166 : 0xff0054, 270);
        }
        m.sprite.destroy();
        this.enemies.splice(i, 1);
      }
    }

    this.spawnFirework(this.arenaW * 0.32, this.arenaH * 0.36, 26);
    this.spawnFirework(this.arenaW * 0.68, this.arenaH * 0.36, 26);
    this.spawnFloatingPopup(this.comX, this.comY - 34, `PACIFIST CLEAR! +${clearBonus}`, '#ffd166', 23);
    this.considerReplayHighlight(185, 'PACIFIST SCREEN CLEAR!');
    if (this.overdriveTimer <= 0) {
      this.recentSliceTimes.push(nowMs, nowMs);
    }
  }

  private triggerGameOver(): void {
    this.isHolding = false;
    this.charge = 0;
    SoundFX.stopCharge();
    PortalSDK.gameplayStop();
    if (this.gameMode === 'daily') {
      this.dailyBestScore = PortalSDK.saveDailyBest(this.score, this.dailyConfig.dateKey);
    } else if (this.gameMode === 'classic') {
      this.savedBestScore = PortalSDK.saveHighScore(this.score);
    }

    if (this.gameMode === 'classic' && !this.repairUsed) {
      this.showRepairOfferOverlay();
    } else {
      this.showFinalGameOverOverlay();
    }
  }

  private clearOverlay(): void {
    for (const obj of this.overlayGroup) {
      obj.destroy();
    }
    this.overlayGroup = [];
    this.overlayBackdrop = null;
    this.overlayCard = null;
    this.repairArcGraphics = null;
    this.repairCountdownText = null;
    this.replayCanvasTex = null;
    this.replayClipMeta = null;
  }

  private applyAutoWaveUpgrade(): void {
    const pool = this.coreSawbladeUnlocked
      ? UPGRADE_POOL.filter((u) => u.id !== 'core_sawblades')
      : UPGRADE_POOL;
    const picked = pool[Math.floor(this.rng() * pool.length)];
    this.grantUpgradeEffect(picked);
  }

  private grantUpgradeEffect(def: UpgradeDef): void {
    switch (def.id) {
      case 'overcharged_wire':
        this.wireStretchMult *= 1.25;
        break;
      case 'static_arc':
        this.staticArcRanks += 1;
        break;
      case 'emp_siphon':
        this.empSiphonRanks += 1;
        if (this.empUsed) {
          this.empRechargeBaseScore -= Math.round(EMP_RECHARGE_SCORE * 0.25);
          this.checkEmpRecharge();
        }
        break;
      case 'core_sawblades':
        this.coreSawbladeUnlocked = true;
        break;
      case 'hyper_coils':
        this.coilSpeedMult *= 1.35;
        break;
      case 'shield_cap':
        this.scoreBonusMult *= 1.15;
        if (this.shields < this.maxShields) {
          this.shields = Math.min(this.maxShields, this.shields + 1);
          this.spawnHealBolts(this.comX, this.comY);
        }
        break;
    }

    SoundFX.playUpgradePick();
    this.gridPulse = 1;
    this.spawnShockwave(this.comX, this.comY, 220, def.color, 4);
    this.spawnFloatingPopup(this.comX, this.comY - 38, `AUTO BOOST: ${def.title}!`, def.hex, 20);
  }

  private layoutOverlay(): void {
    if (!this.overlayBackdrop && !this.overlayCard) return;
    const w = this.arenaW;
    const h = this.arenaH;

    if (this.overlayBackdrop) {
      this.overlayBackdrop.clear();
      this.overlayBackdrop.fillStyle(0x050711, this.phase === 'gameover_final' ? 0.82 : 0.78);
      this.overlayBackdrop.fillRect(0, 0, w, h);
    }

    if (this.overlayCard) {
      const s = this.hudScale;
      const fitScale = Math.min(
        s,
        (w - 28 * s) / this.overlayCardBaseW,
        (h - 28 * s) / this.overlayCardBaseH
      );
      this.overlayCard.setPosition(w * 0.5, h * 0.5).setScale(Math.max(0.45, fitScale));
    }
  }

  private showRepairOfferOverlay(): void {
    this.clearOverlay();
    this.phase = 'gameover_offer';
    this.repairCountdown = 5.0;
    this.repairPaused = false;
    this.lastRepairWholeSec = 5;
    this.overlayCardBaseW = 580;
    this.overlayCardBaseH = 380;

    this.overlayBackdrop = this.add.graphics().setDepth(30);
    this.overlayGroup.push(this.overlayBackdrop);

    const card = this.add.container(0, 0).setDepth(31);
    this.overlayCard = card;
    this.overlayGroup.push(card);

    const cardBg = this.add.graphics();
    cardBg.fillStyle(0x0c142a, 0.96);
    cardBg.lineStyle(2.5, 0x00f5d4, 0.9);
    cardBg.fillRoundedRect(-290, -190, 580, 380, 22);
    cardBg.strokeRoundedRect(-290, -190, 580, 380, 22);
    card.add(cardBg);

    const heading = this.add
      .text(0, -142, 'TETHER CRITICAL', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '32px',
        fontStyle: '900',
        color: '#ff4d6d'
      })
      .setOrigin(0.5);
    card.add(heading);

    const keepMult = Math.max(2, this.repairMinMultiplier, Math.min(5, 1 + Math.floor(this.comboCount / 3)));
    const sub = this.add
      .text(0, -102, `SCORE: ${this.score.toLocaleString()}   •   RESTORE 2 SHIELDS`, {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#cbd5e1'
      })
      .setOrigin(0.5);
    card.add(sub);

    // 5-second radial countdown arc
    this.repairArcGraphics = this.add.graphics();
    card.add(this.repairArcGraphics);

    this.repairCountdownText = this.add
      .text(0, -24, '5', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '34px',
        fontStyle: '900',
        color: '#00f5d4'
      })
      .setOrigin(0.5);
    card.add(this.repairCountdownText);

    // Rewarded Ad Button
    const btnY = 72;
    const btnW = 460;
    const btnH = 58;

    const btnBg = this.add.graphics();
    btnBg.fillStyle(0x00f5d4, 0.2);
    btnBg.lineStyle(2.5, 0x00f5d4, 1);
    btnBg.fillRoundedRect(-btnW * 0.5, btnY - btnH * 0.5, btnW, btnH, 14);
    btnBg.strokeRoundedRect(-btnW * 0.5, btnY - btnH * 0.5, btnW, btnH, 14);
    card.add(btnBg);

    const btnLabel = this.add
      .text(0, btnY, `Watch Ad to Repair & Keep Multiplier (${keepMult}x)`, {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '17px',
        fontStyle: '800',
        color: '#ffffff'
      })
      .setOrigin(0.5);
    card.add(btnLabel);

    const repairZone = this.add
      .zone(0, btnY, btnW, btnH)
      .setInteractive({ useHandCursor: true });
    repairZone.on('pointerdown', () => {
      void this.handleRepairClick(keepMult);
    });
    card.add(repairZone);

    // Skip button
    const skipLabel = this.add
      .text(0, 144, 'NO THANKS  •  END RUN', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#94a3b8'
      })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true });

    skipLabel.on('pointerdown', () => {
      if (this.repairPaused) return;
      SoundFX.playUI('click');
      this.showFinalGameOverOverlay();
    });
    card.add(skipLabel);

    this.layoutOverlay();
    this.drawRepairCountdownArc();
  }

  private updateRepairCountdown(dt: number): void {
    if (this.repairPaused) return;

    this.repairCountdown = Math.max(0, this.repairCountdown - dt);
    const whole = Math.ceil(this.repairCountdown);
    if (whole !== this.lastRepairWholeSec && whole > 0) {
      this.lastRepairWholeSec = whole;
      SoundFX.playUI('tick');
    }

    if (this.repairCountdownText) {
      this.repairCountdownText.setText(String(Math.max(0, whole)));
    }
    this.drawRepairCountdownArc();

    if (this.repairCountdown <= 0) {
      this.showFinalGameOverOverlay();
    }
  }

  private drawRepairCountdownArc(): void {
    if (!this.repairArcGraphics) return;
    const g = this.repairArcGraphics;
    g.clear();

    const cx = 0;
    const cy = -24;
    const r = 42;
    const pct = Phaser.Math.Clamp(this.repairCountdown / 5.0, 0, 1);

    g.lineStyle(6, 0x1e293b, 0.9);
    g.strokeCircle(cx, cy, r);

    g.lineStyle(6, pct > 0.35 ? 0x00f5d4 : 0xff4d6d, 1);
    g.beginPath();
    g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct, false);
    g.strokePath();
  }

  private async handleRepairClick(keepMult: number): Promise<void> {
    if (this.repairPaused || PortalSDK.isAdInProgress()) return;
    this.repairPaused = true;
    SoundFX.playUI('click');

    const granted = await PortalSDK.showRewardedAd(
      'tether_repair',
      `TETHER REPAIR (+2 SHIELDS & ${keepMult}x)`
    );

    if (!this.scene.isActive()) return;

    if (!granted) {
      this.repairPaused = false;
      return;
    }

    this.repairUsed = true;
    this.shields = 2;
    this.invulnTimer = 2.2;
    this.repairMinMultiplier = Math.max(2, keepMult);
    this.comboTimer = 3.6;

    // Clear nearby enemies around player cores with repair shockwave
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (Math.hypot(e.x - this.comX, e.y - this.comY) < 390) {
        this.spawnSpark(e.x, e.y, 0x00f5d4, 210);
        e.sprite.destroy();
        this.enemies.splice(i, 1);
      }
    }

    this.clearOverlay();
    this.phase = 'playing';
    this.flashColor = 0x00f5d4;
    this.flashAlpha = 0.28;
    this.spawnShockwave(this.comX, this.comY, 390, 0x00f5d4, 5);
    this.spawnHealBolts(this.comX, this.comY);
    this.spawnFloatingPopup(this.comX, this.comY - 36, `REPAIRED! ${this.repairMinMultiplier}x ACTIVE`, '#00f5d4', 22);

    SoundFX.playRepair();
    SoundFX.startMusic(this.gameMode === 'zen' ? 'zen' : 'game');
    PortalSDK.gameplayStart();
  }

  private showFinalGameOverOverlay(): void {
    this.clearOverlay();
    this.phase = 'gameover_final';
    if (this.gameMode === 'daily') {
      this.dailyBestScore = PortalSDK.saveDailyBest(this.score, this.dailyConfig.dateKey);
    } else if (this.gameMode === 'classic') {
      this.savedBestScore = PortalSDK.saveHighScore(this.score);
      PortalSDK.saveGhostRun(
        this.score,
        this.recordedGhostSamples,
        this.beatBestThisRun || !this.ghostRun
      );
    }

    const badge = this.computePlaystyleBadge();
    const clipFrames = this.finalizeBestReplayClip();
    const clipMeta: ReplayClipMeta = {
      clipLabel: this.bestReplayLabel,
      score: this.score,
      badgeTitle: badge.title,
      badgeHex: badge.hex,
      primaryHex: this.theme.primaryHex,
      chargeHex: this.theme.chargeHex,
      primaryNum: this.theme.primaryNum,
      chargeNum: this.theme.chargeNum,
      accentNum: this.theme.accentNum
    };
    this.replayClipMeta = clipMeta;
    this.bestReplayFrames = clipFrames;
    this.replayPlaybackTimer = 0;
    this.replayLastDrawnIdx = -1;

    this.overlayCardBaseW = 560;
    this.overlayCardBaseH = 590;
    if (this.beatBestThisRun || this.score >= 5000) {
      this.celebrationFireworkTimer = 0.15;
    }

    this.overlayBackdrop = this.add.graphics().setDepth(30);
    this.overlayGroup.push(this.overlayBackdrop);

    const card = this.add.container(0, 0).setDepth(31);
    this.overlayCard = card;
    this.overlayGroup.push(card);

    const cardBg = this.add.graphics();
    cardBg.fillStyle(0x0c142a, 0.96);
    cardBg.lineStyle(2.5, this.theme.primaryNum, 0.9);
    cardBg.fillRoundedRect(-280, -295, 560, 590, 22);
    cardBg.strokeRoundedRect(-280, -295, 560, 590, 22);
    card.add(cardBg);

    const runTitleText =
      this.gameMode === 'zen'
        ? 'ZEN FLOW COMPLETE'
        : this.gameMode === 'daily'
          ? this.dailyCompleted
            ? 'DAILY CHALLENGE CLEAR!'
            : 'DAILY RUN ENDED'
          : 'RUN COMPLETE';

    const title = this.add
      .text(0, -254, runTitleText, {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: this.gameMode === 'daily' ? '24px' : '28px',
        fontStyle: '900',
        color: this.gameMode === 'zen' ? '#38ef7d' : this.gameMode === 'daily' ? '#ffd166' : '#ffffff',
        letterSpacing: 3
      })
      .setOrigin(0.5);
    card.add(title);

    const scoreVal = this.add
      .text(0, -204, this.score.toLocaleString(), {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '46px',
        fontStyle: '900',
        color: this.theme.primaryHex
      })
      .setOrigin(0.5);
    card.add(scoreVal);

    const bestLine =
      this.gameMode === 'zen'
        ? `RELAXED FLOW  •  SLICED: ${this.runTotalSlices}`
        : this.gameMode === 'daily'
          ? this.score >= this.dailyBestScore && this.score > 0
            ? `NEW DAILY CROWN!  ${this.dailyBestScore.toLocaleString()}`
            : `DAILY BEST: ${this.dailyBestScore.toLocaleString()}`
          : this.beatBestThisRun
            ? `NEW BEST!  ${this.savedBestScore.toLocaleString()}`
            : `BEST: ${this.savedBestScore.toLocaleString()}`;
    const bestLabel = this.add
      .text(0, -166, bestLine, {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#ffd166'
      })
      .setOrigin(0.5);
    card.add(bestLabel);

    const statsLabel = this.add
      .text(0, -143, `MAX COMBO: ${this.maxCombo}   •   TIME: ${Math.floor(this.elapsedRunSec)}s`, {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#94a3b8'
      })
      .setOrigin(0.5);
    card.add(statsLabel);

    // Custom Dynamic Title / Badge Pill
    const badgeBg = this.add.graphics();
    badgeBg.fillStyle(0x091024, 0.95);
    badgeBg.lineStyle(1.8, badge.num, 0.9);
    badgeBg.fillRoundedRect(-230, -124, 460, 48, 12);
    badgeBg.strokeRoundedRect(-230, -124, 460, 48, 12);
    card.add(badgeBg);

    const badgeTitleText = this.add
      .text(0, -108, `★  TITLE EARNED: ${badge.title.toUpperCase()}`, {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '14px',
        fontStyle: '900',
        color: badge.hex,
        letterSpacing: 1
      })
      .setOrigin(0.5);
    card.add(badgeTitleText);

    const badgeSubText = this.add
      .text(0, -89, badge.subtitle, {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#cbd5e1'
      })
      .setOrigin(0.5);
    card.add(badgeSubText);

    // Auto-Playing 3-Second Best-Moment Replay Preview
    const previewW = 460;
    const previewH = 208;
    const previewY = 40;
    const previewFrame = this.add.graphics();
    previewFrame.lineStyle(2, this.theme.primaryNum, 0.72);
    previewFrame.strokeRoundedRect(-previewW * 0.5 - 2, previewY - previewH * 0.5 - 2, previewW + 4, previewH + 4, 10);
    card.add(previewFrame);

    if (this.textures.exists('tex_replay_preview')) {
      this.textures.remove('tex_replay_preview');
    }
    const replayTex = this.textures.createCanvas('tex_replay_preview', previewW, previewH);
    if (replayTex) {
      this.replayCanvasTex = replayTex;
      const ctx = replayTex.getContext();
      renderReplayFrame2D(ctx, clipFrames[0], previewW, previewH, clipMeta);
      replayTex.refresh();
      const previewImg = this.add.image(0, previewY, 'tex_replay_preview');
      card.add(previewImg);
    }

    // Bottom Row: One-Click Share / Save Clip + Play Again
    const shareBg = this.add.graphics();
    shareBg.fillStyle(0x38ef7d, 0.2);
    shareBg.lineStyle(2, 0x38ef7d, 0.95);
    shareBg.fillRoundedRect(-230, 162, 220, 50, 12);
    shareBg.strokeRoundedRect(-230, 162, 220, 50, 12);
    card.add(shareBg);

    const shareLabel = this.add
      .text(-120, 187, 'SHARE / SAVE CLIP', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '15px',
        fontStyle: '900',
        color: '#ffffff',
        letterSpacing: 1
      })
      .setOrigin(0.5);
    card.add(shareLabel);

    const shareZone = this.add
      .zone(-120, 187, 220, 50)
      .setInteractive({ useHandCursor: true });
    shareZone.on('pointerdown', () => {
      if (this.shareExportBusy) return;
      this.shareExportBusy = true;
      SoundFX.playUI('click');
      shareLabel.setText('SAVING CLIP...').setColor('#ffd166');
      void exportReplayClip(this.bestReplayFrames, clipMeta).then((result) => {
        if (!this.scene.isActive()) return;
        this.shareExportBusy = false;
        if (result === 'shared') {
          SoundFX.playUI('unlock');
          shareLabel.setText('CLIP SHARED!').setColor('#38ef7d');
        } else if (result === 'downloaded') {
          SoundFX.playUI('unlock');
          shareLabel.setText('CLIP SAVED!').setColor('#38ef7d');
        } else {
          shareLabel.setText('SHARE / SAVE CLIP').setColor('#ffffff');
        }
        this.time.delayedCall(2600, () => {
          if (this.scene.isActive() && shareLabel.active) {
            shareLabel.setText('SHARE / SAVE CLIP').setColor('#ffffff');
          }
        });
      });
    });
    card.add(shareZone);

    const playBg = this.add.graphics();
    playBg.fillStyle(this.theme.primaryNum, 0.26);
    playBg.lineStyle(2.5, this.theme.primaryNum, 1);
    playBg.fillRoundedRect(10, 162, 220, 50, 12);
    playBg.strokeRoundedRect(10, 162, 220, 50, 12);
    card.add(playBg);

    const playLabel = this.add
      .text(120, 187, 'PLAY AGAIN', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '18px',
        fontStyle: '900',
        color: '#ffffff',
        letterSpacing: 2
      })
      .setOrigin(0.5);
    card.add(playLabel);

    const playZone = this.add
      .zone(120, 187, 220, 50)
      .setInteractive({ useHandCursor: true });
    playZone.on('pointerdown', () => {
      SoundFX.playUI('click');
      this.scene.restart();
    });
    card.add(playZone);

    // Menu / Skins Button
    const menuLabel = this.add
      .text(0, 248, 'MAIN MENU & SKINS', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#cbd5e1',
        letterSpacing: 2
      })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true });

    menuLabel.on('pointerdown', () => {
      SoundFX.playUI('click');
      this.scene.start('MenuScene');
    });
    card.add(menuLabel);

    this.layoutOverlay();
  }

  private computePlaystyleBadge(): { title: string; subtitle: string; hex: string; num: number } {
    const slices = Math.max(1, this.runTotalSlices);
    const holdRatio = this.runHoldSec / Math.max(1, this.elapsedRunSec);

    if (this.runThievesSliced >= 2 && this.runThievesSliced * 4 >= this.runBeatSlices) {
      return {
        title: 'Gremlin Hunter',
        subtitle: `Busted ${this.runThievesSliced} greedy Fever thieves`,
        hex: '#bef264',
        num: 0xbef264
      };
    }
    if (this.runEmpActivations >= 2) {
      return {
        title: 'EMP Addict',
        subtitle: `Slammed [SPACE] ${this.runEmpActivations}x without hesitation`,
        hex: '#38bdf8',
        num: 0x38bdf8
      };
    }
    if (
      (this.runMidpointSlices >= 3 && this.runMidpointSlices / slices >= 0.14) ||
      (this.maxCombo >= 18 && this.runShieldsLost <= 1)
    ) {
      return {
        title: 'Surgical Precision',
        subtitle: 'Laser midpoint cuts & ultra-clean control',
        hex: '#00f5d4',
        num: 0x00f5d4
      };
    }
    if (this.runPanicHoldCount >= 4 || holdRatio >= 0.44) {
      return {
        title: 'Panic Stretcher',
        subtitle: 'White-knuckled at maximum tether tension',
        hex: '#ff006e',
        num: 0xff006e
      };
    }
    if (this.runBowlingStrikes >= 3) {
      return {
        title: 'Alley Shark',
        subtitle: `Bowled ${this.runBowlingStrikes} strikes with flying halves`,
        hex: '#ffd166',
        num: 0xffd166
      };
    }
    if (this.runBeatSlices >= 4) {
      return {
        title: 'Rhythm Demon',
        subtitle: `Landed ${this.runBeatSlices} slices right on the beat drop`,
        hex: '#ff70a6',
        num: 0xff70a6
      };
    }
    if (this.runOneHpSec >= 10) {
      return {
        title: 'One-HP Legend',
        subtitle: `Survived ${Math.floor(this.runOneHpSec)}s hanging on 1 shield`,
        hex: '#ff4d6d',
        num: 0xff4d6d
      };
    }
    if (this.runFeverActivations >= 2) {
      return {
        title: 'Triangle Overlord',
        subtitle: 'Turned the arena into a permanent golden prism',
        hex: '#ffd166',
        num: 0xffd166
      };
    }
    if (this.runChonksPopped >= 1) {
      return {
        title: 'Pinata Menace',
        subtitle: 'Shook every ounce of gold from Chonk nodes',
        hex: '#ffd166',
        num: 0xffd166
      };
    }
    if (this.maxCombo >= 12) {
      return {
        title: 'Momentum Junkie',
        subtitle: `Chained a ${this.maxCombo}x unstoppable streak`,
        hex: '#00f5d4',
        num: 0x00f5d4
      };
    }
    if (this.elapsedRunSec < 18) {
      return {
        title: 'Speedrun Casualty',
        subtitle: 'Here for a good time, not a long time',
        hex: '#ff8fa3',
        num: 0xff8fa3
      };
    }
    return {
      title: 'Neon Tether Agent',
      subtitle: 'Spinning fast, slicing clean',
      hex: '#c77dff',
      num: 0xc77dff
    };
  }

  private recordGhostSample(dt: number): void {
    this.ghostSampleTimer -= dt;
    if (this.ghostSampleTimer > 0 || this.recordedGhostSamples.length >= 1800) return;
    this.ghostSampleTimer = 0.1;

    const w = Math.max(1, this.arenaW);
    const h = Math.max(1, this.arenaH);
    const q1 = (v: number): number => Math.round(v * 10) / 10;
    const q3 = (v: number): number => Math.round(v * 1000) / 1000;
    const isSlicing =
      this.sliceTimer > 0 || (!this.isHolding && this.radialVel < -85) || this.overdriveTimer > 0;

    this.recordedGhostSamples.push({
      t: q1(this.elapsedRunSec),
      ax: q3(Phaser.Math.Clamp(this.coreAX / w, 0, 1)),
      ay: q3(Phaser.Math.Clamp(this.coreAY / h, 0, 1)),
      bx: q3(Phaser.Math.Clamp(this.coreBX / w, 0, 1)),
      by: q3(Phaser.Math.Clamp(this.coreBY / h, 0, 1)),
      s: isSlicing ? 1 : 0
    });
  }

  private createReplaySnapshot(): ReplayFrame {
    const isFever = this.overdriveTimer > 0;
    const isSlicing = this.sliceTimer > 0 || (!this.isHolding && this.radialVel < -85) || isFever;
    return {
      t: this.elapsedRunSec,
      arenaW: this.arenaW,
      arenaH: this.arenaH,
      isFever,
      isSlicing,
      charge: this.charge,
      gridPulse: this.gridPulse,
      ax: this.coreAX,
      ay: this.coreAY,
      bx: this.coreBX,
      by: this.coreBY,
      cx: isFever ? this.coreCX : undefined,
      cy: isFever ? this.coreCY : undefined,
      enemies: this.enemies.slice(0, 26).map((e) => ({
        kind: e.kind,
        x: e.x,
        y: e.y,
        r: e.radius,
        rot: e.sprite.rotation,
        shielded: e.shielded,
        stunned: (e.stunTimer ?? 0) > 0
      })),
      halves: this.slicedHalves.slice(0, 20).map((h) => ({
        x: h.x,
        y: h.y,
        angle: h.angle,
        r: h.radius,
        sides: h.sides,
        col: h.color,
        a: Math.max(0, h.life / h.maxLife),
        bowling: h.bowling
      })),
      shockwaves: this.shockwaves.slice(0, 10).map((sw) => ({
        x: sw.x,
        y: sw.y,
        r: sw.radius,
        lw: sw.lineWidth,
        col: sw.color,
        a: Math.max(0, sw.life / sw.maxLife)
      })),
      sparks: this.sparks.slice(0, 28).map((sp) => ({
        x: sp.x,
        y: sp.y,
        col: sp.color,
        a: Math.max(0, sp.life / sp.maxLife),
        sz: sp.size
      })),
      popups: this.popups.slice(0, 8).map((p) => ({
        x: p.text.x,
        y: p.text.y,
        text: p.text.text,
        col: p.text.style.color as string,
        a: p.text.alpha,
        size: 16
      }))
    };
  }

  private recordReplayFrame(dt: number): void {
    this.replaySampleTimer -= dt;
    if (this.replaySampleTimer > 0) return;
    this.replaySampleTimer = 0.042;

    const snap = this.createReplaySnapshot();
    this.liveReplayBuffer.push(snap);
    while (
      this.liveReplayBuffer.length > 2 &&
      snap.t - this.liveReplayBuffer[0].t > 2.1
    ) {
      this.liveReplayBuffer.shift();
    }

    if (this.pendingReplay) {
      this.pendingReplay.frames.push(snap);
      this.pendingReplay.remainingSec -= 0.042;
      if (this.pendingReplay.remainingSec <= 0) {
        this.bestReplayFrames = this.pendingReplay.frames;
        this.pendingReplay = null;
      }
    }
  }

  private considerReplayHighlight(priority: number, label: string): void {
    const activeBest = this.pendingReplay
      ? Math.max(this.bestReplayScore, this.pendingReplay.score)
      : this.bestReplayScore;
    if (priority <= activeBest) return;

    this.bestReplayScore = priority;
    this.bestReplayLabel = label;
    this.pendingReplay = {
      score: priority,
      label,
      remainingSec: 1.05,
      frames: [...this.liveReplayBuffer, this.createReplaySnapshot()]
    };
  }

  private finalizeBestReplayClip(): ReplayFrame[] {
    if (this.pendingReplay && this.pendingReplay.frames.length > 0) {
      this.bestReplayFrames = this.pendingReplay.frames;
      this.pendingReplay = null;
    }
    if (this.bestReplayFrames.length > 0) {
      return this.bestReplayFrames;
    }
    if (this.liveReplayBuffer.length > 0) {
      this.bestReplayLabel = this.shields <= 1 ? 'FINAL STAND' : 'RUN HIGHLIGHT';
      return [...this.liveReplayBuffer];
    }
    this.bestReplayLabel = 'RUN HIGHLIGHT';
    return [this.createReplaySnapshot()];
  }

  private updateReplayPreviewPlayback(dt: number): void {
    if (!this.replayCanvasTex || !this.replayClipMeta || this.bestReplayFrames.length === 0) return;

    this.replayPlaybackTimer += dt;
    const fps = 24;
    const total = this.bestReplayFrames.length;
    const pauseTail = Math.min(12, Math.floor(total * 0.2));
    const idx = Math.min(total - 1, Math.floor(this.replayPlaybackTimer * fps) % (total + pauseTail));
    if (idx === this.replayLastDrawnIdx) return;

    this.replayLastDrawnIdx = idx;
    const ctx = this.replayCanvasTex.getContext();
    renderReplayFrame2D(ctx, this.bestReplayFrames[idx], 460, 208, this.replayClipMeta);
    this.replayCanvasTex.refresh();
  }

  private drawGhostRivalSilhouette(bg: Phaser.GameObjects.Graphics): void {
    if (!this.ghostRun || this.ghostRun.samples.length < 2) return;
    const samples = this.ghostRun.samples;
    const lastTime = samples[samples.length - 1].t;
    const t = this.elapsedRunSec;
    if (t > lastTime + 2.0) return;

    const fade = t > lastTime ? Math.max(0, 1 - (t - lastTime) / 2.0) : 1;

    while (this.ghostCursor < samples.length - 2 && samples[this.ghostCursor + 1].t <= t) {
      this.ghostCursor++;
    }
    while (this.ghostCursor > 0 && samples[this.ghostCursor].t > t) {
      this.ghostCursor--;
    }

    const s0 = samples[this.ghostCursor];
    const s1 = samples[Math.min(samples.length - 1, this.ghostCursor + 1)];
    const span = Math.max(0.001, s1.t - s0.t);
    const frac = Phaser.Math.Clamp((t - s0.t) / span, 0, 1);

    const gAx = Phaser.Math.Linear(s0.ax, s1.ax, frac) * this.arenaW;
    const gAy = Phaser.Math.Linear(s0.ay, s1.ay, frac) * this.arenaH;
    const gBx = Phaser.Math.Linear(s0.bx, s1.bx, frac) * this.arenaW;
    const gBy = Phaser.Math.Linear(s0.by, s1.by, frac) * this.arenaH;
    const ghostSlicing = Boolean(s0.s);

    const ghostColor = ghostSlicing ? 0xa5f3fc : 0x70d6ff;
    const lineAlpha = (ghostSlicing ? 0.42 : 0.28) * fade;
    const dx = gBx - gAx;
    const dy = gBy - gAy;
    const len = Math.hypot(dx, dy);

    // Dotted ghost tether beam
    if (len > 4) {
      bg.lineStyle(ghostSlicing ? 3 : 2, ghostColor, lineAlpha);
      const step = 16;
      const dashLen = 8;
      for (let d = 0; d < len; d += step) {
        const t0 = d / len;
        const t1 = Math.min(1, (d + dashLen) / len);
        bg.beginPath();
        bg.moveTo(gAx + dx * t0, gAy + dy * t0);
        bg.lineTo(gAx + dx * t1, gAy + dy * t1);
        bg.strokePath();
      }
    }

    // Translucent dotted ghost core silhouettes
    for (const [gx, gy] of [
      [gAx, gAy],
      [gBx, gBy]
    ] as const) {
      bg.fillStyle(ghostColor, 0.1 * fade);
      bg.fillCircle(gx, gy, 12);
      bg.lineStyle(1.6, ghostColor, 0.34 * fade);
      bg.strokeCircle(gx, gy, 12);
      bg.fillStyle(0xffffff, 0.26 * fade);
      bg.fillCircle(gx, gy, 3.5);
    }
  }

  private getActiveTetherColor(): number {
    if (this.overdriveTimer > 0) return 0xffd166;
    const c1 = Phaser.Display.Color.ValueToColor(this.theme.primaryNum);
    const c2 = Phaser.Display.Color.ValueToColor(this.theme.chargeNum);
    const mix = Phaser.Display.Color.Interpolate.ColorWithColor(
      c1,
      c2,
      100,
      Math.round(this.charge * 100)
    );
    return Phaser.Display.Color.GetColor(mix.r, mix.g, mix.b);
  }

  private hitChonkPinata(enemy: EnemyEntity): boolean {
    if (enemy.kind !== 'chonk') return false;
    const hpLeft = (enemy.hp ?? 1) - 1;
    if (hpLeft <= 0) {
      return false;
    }
    enemy.hp = hpLeft;
    enemy.jiggleTimer = 0.48;
    enemy.splitGrace = 0.22;
    const bonusPts = Math.round(150 * this.scoreBonusMult);
    this.addScore(bonusPts);
    SoundFX.playChonkSqueak(hpLeft);
    this.spawnShockwave(enemy.x, enemy.y, 58, 0xffd166, 3);
    for (let s = 0; s < 10; s++) {
      this.spawnSpark(enemy.x, enemy.y, s % 2 === 0 ? 0xffd166 : 0xfff3b0, 210);
    }
    this.spawnFloatingPopup(enemy.x, enemy.y - 28, `+${bonusPts} PINATA!`, '#ffd166', 16);
    return true;
  }

  private spawnSlicedHalves(
    x: number,
    y: number,
    tetherAngle: number,
    radius: number,
    sides: number,
    color: number,
    bowling = false,
    pinball = false
  ): void {
    const perp = tetherAngle + Math.PI * 0.5;
    for (const dir of [-1, 1]) {
      const speed = bowling
        ? 390 + Math.random() * 80
        : pinball
          ? 345 + Math.random() * 90
          : 110 + Math.random() * 55;
      const life = pinball ? 0.88 : bowling ? 0.62 : 0.36;
      this.slicedHalves.push({
        x,
        y,
        vx: Math.cos(perp) * speed * dir,
        vy: Math.sin(perp) * speed * dir,
        angle: tetherAngle + (dir < 0 ? Math.PI : 0),
        vAngle: dir * (bowling || pinball ? 7.5 + Math.random() * 3.5 : 3.5 + Math.random() * 2.5),
        radius: radius * 0.85,
        sides,
        color,
        life,
        maxLife: life,
        bowling,
        pinball
      });
    }
  }

  private updateBowlingHalves(nowMs: number): void {
    for (const h of this.slicedHalves) {
      if (!h.bowling && !h.pinball) continue;
      for (const e of [...this.enemies]) {
        if (e.splitGrace > 0 || this.enemies.indexOf(e) === -1) continue;
        if (
          this.isTwinProtected(e) ||
          (e.kind === 'showoff' && e.shielded) ||
          e.kind === 'chonk' ||
          e.kind === 'pulsebomb' ||
          e.kind === 'mine'
        ) {
          continue;
        }
        if (Math.hypot(e.x - h.x, e.y - h.y) <= e.radius + h.radius * 0.95) {
          const strikeAngle = Math.atan2(h.vy, h.vx);
          this.runBowlingStrikes += 1;
          this.spawnFloatingPopup(
            e.x,
            e.y - 36,
            h.pinball ? 'PINBALL!' : 'STRIKE!',
            h.pinball ? '#38bdf8' : '#ffd166',
            20
          );
          SoundFX.playBowlingStrike();
          this.handleEnemySliced(e, 0.5, strikeAngle, nowMs, 1);
        }
      }
    }
  }

  private spawnShockwave(
    x: number,
    y: number,
    maxRadius: number,
    color: number,
    lineWidth: number
  ): void {
    this.shockwaves.push({
      x,
      y,
      radius: 10,
      maxRadius,
      color,
      lineWidth,
      life: 0.36,
      maxLife: 0.36
    });
  }

  private spawnSpark(x: number, y: number, color: number, maxSpeed: number): void {
    const a = Math.random() * Math.PI * 2;
    const spd = 40 + Math.random() * maxSpeed;
    const maxLife = 0.25 + Math.random() * 0.25;
    this.sparks.push({
      x,
      y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      size: 2 + Math.random() * 2.5,
      color,
      life: maxLife,
      maxLife
    });
  }

  private maybeShowQuip(x: number, y: number, lines: readonly string[], color: string): void {
    if (this.quipCooldown > 0) return;
    this.quipCooldown = 1.35;
    const text = lines[Math.floor(Math.random() * lines.length)];
    this.spawnFloatingPopup(x, y, text, color, 12);
  }

  private spawnFloatingPopup(
    x: number,
    y: number,
    label: string,
    color: string,
    fontSize: number
  ): void {
    const s = this.hudScale;
    const txt = this.add
      .text(
        Phaser.Math.Clamp(x, 80 * s, this.arenaW - 80 * s),
        Phaser.Math.Clamp(y, 95 * s, this.arenaH - 40 * s),
        label,
        {
          fontFamily: 'system-ui, -apple-system, sans-serif',
          fontSize: `${fontSize}px`,
          fontStyle: '900',
          color
        }
      )
      .setOrigin(0.5)
      .setDepth(15)
      .setScale(0.5 * s)
      .setShadow(0, 2, '#050711', 6, true, true);

    this.tweens.add({
      targets: txt,
      scaleX: s,
      scaleY: s,
      duration: 180,
      ease: 'Back.easeOut'
    });

    this.popups.push({
      text: txt,
      vy: -56 * s,
      life: 0.78,
      maxLife: 0.78
    });
  }

  private updateFX(dt: number): void {
    const mirrorActive = this.arenaModKind === 'mirror';
    const mb = mirrorActive ? this.getMirrorBounds() : null;
    for (let i = this.slicedHalves.length - 1; i >= 0; i--) {
      const h = this.slicedHalves[i];
      h.x += h.vx * dt;
      h.y += h.vy * dt;
      h.angle += h.vAngle * dt;
      if (mb && (h.bowling || h.pinball)) {
        let hitWall = false;
        if (h.x < mb.minX && h.vx < 0) {
          h.x = mb.minX;
          h.vx = -h.vx;
          hitWall = true;
        } else if (h.x > mb.maxX && h.vx > 0) {
          h.x = mb.maxX;
          h.vx = -h.vx;
          hitWall = true;
        }
        if (h.y < mb.minY && h.vy < 0) {
          h.y = mb.minY;
          h.vy = -h.vy;
          hitWall = true;
        } else if (h.y > mb.maxY && h.vy > 0) {
          h.y = mb.maxY;
          h.vy = -h.vy;
          hitWall = true;
        }
        if (hitWall) {
          this.spawnSpark(h.x, h.y, 0x38bdf8, 170);
          if (this.mirrorBounceCooldown <= 0) {
            this.mirrorBounceCooldown = 0.08;
            SoundFX.playMirrorBounce();
          }
        }
      }
      h.life -= dt;
      if (h.life <= 0) {
        this.slicedHalves.splice(i, 1);
      }
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life -= dt;
      const p = 1 - Math.max(0, sw.life / sw.maxLife);
      sw.radius = Phaser.Math.Linear(12, sw.maxRadius, 1 - Math.pow(1 - p, 2.2));
      if (sw.life <= 0) {
        this.shockwaves.splice(i, 1);
      }
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vx *= Math.exp(-3.5 * dt);
      sp.vy *= Math.exp(-3.5 * dt);
      sp.life -= dt;
      if (sp.life <= 0) {
        this.sparks.splice(i, 1);
      }
    }

    for (let i = this.lightningArcs.length - 1; i >= 0; i--) {
      this.lightningArcs[i].life -= dt;
      if (this.lightningArcs[i].life <= 0) {
        this.lightningArcs.splice(i, 1);
      }
    }

    for (let i = this.fireworkSparks.length - 1; i >= 0; i--) {
      const fw = this.fireworkSparks[i];
      fw.prevX = fw.x;
      fw.prevY = fw.y;
      fw.vy += fw.gravity * dt;
      fw.vx *= Math.exp(-1.9 * dt);
      fw.vy *= Math.exp(-1.6 * dt);
      fw.x += fw.vx * dt;
      fw.y += fw.vy * dt;
      fw.life -= dt;
      if (fw.life <= 0) {
        this.fireworkSparks.splice(i, 1);
      }
    }

    for (let i = this.healBolts.length - 1; i >= 0; i--) {
      this.healBolts[i].life -= dt;
      if (this.healBolts[i].life <= 0) {
        this.healBolts.splice(i, 1);
      }
    }

    for (let i = this.koFaces.length - 1; i >= 0; i--) {
      this.koFaces[i].life -= dt;
      if (this.koFaces[i].life <= 0) {
        this.koFaces.splice(i, 1);
      }
    }

    for (let i = this.sweatDrops.length - 1; i >= 0; i--) {
      const sd = this.sweatDrops[i];
      sd.vy += 170 * dt;
      sd.x += sd.vx * dt;
      sd.y += sd.vy * dt;
      sd.life -= dt;
      if (sd.life <= 0) {
        this.sweatDrops.splice(i, 1);
      }
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.life -= dt;
      pop.text.y += pop.vy * dt;
      pop.text.setAlpha(Math.max(0, pop.life / pop.maxLife));
      if (pop.life <= 0) {
        pop.text.destroy();
        this.popups.splice(i, 1);
      }
    }
  }

  private renderArena(): void {
    const w = this.arenaW;
    const h = this.arenaH;
    const beat = SoundFX.getBeatState();

    // 1. Cyber perspective floor grid (throbbing to 128 BPM soundtrack)
    const bg = this.bgGraphics;
    bg.clear();
    bg.fillStyle(0x050711, 1);
    bg.fillRect(0, 0, w, h);

    const gridColor = this.overdriveTimer > 0 ? 0xffd166 : this.theme.accentNum;
    const gridBeat = beat.beatPulse * 0.08 + beat.dropPulse * 0.06;
    const gridAlpha = 0.08 + this.gridPulse * 0.16 + gridBeat + (this.overdriveTimer > 0 ? 0.09 : 0);
    bg.lineStyle(1, gridColor, gridAlpha);

    // Subtle converging perspective rays from upper-center horizon
    const vpX = w * 0.5;
    const rayCount = 12;
    for (let i = -rayCount; i <= rayCount; i++) {
      const bottomX = w * 0.5 + i * Math.max(85, w / 10);
      bg.beginPath();
      bg.moveTo(vpX + i * 24, 0);
      bg.lineTo(bottomX, h);
      bg.strokePath();
    }
    for (let y = -64 + this.gridScroll; y <= h; y += 64) {
      bg.beginPath();
      bg.moveTo(0, y);
      bg.lineTo(w, y);
      bg.strokePath();
    }

    // Center subtle arena ring + subtle snare/bass-drop visual cue ring
    const ringRadius = 160 + beat.beatPulse * 11 + beat.dropPulse * 6;
    bg.lineStyle(1.5 + beat.beatPulse * 1.1, gridColor, 0.15 + this.gridPulse * 0.18 + beat.beatPulse * 0.14);
    bg.strokeCircle(w * 0.5, h * 0.5, ringRadius);
    if (beat.dropPulse > 0.12) {
      bg.lineStyle(2, 0xff70a6, beat.dropPulse * 0.25);
      bg.strokeCircle(w * 0.5, h * 0.5, 160 + (1 - beat.dropPulse) * 28);
    }

    // Translucent dotted personal-best Ghost Rival silhouette (Classic Endless)
    if (this.phase === 'playing' && this.gameMode === 'classic') {
      this.drawGhostRivalSilhouette(bg);
    }

    // Dynamic Modifier 1 Visual: Reflective Neon Mirror Walls border
    if (this.arenaModKind === 'mirror') {
      const mb = this.getMirrorBounds();
      const shimmer = 0.65 + 0.35 * Math.sin(this.elapsedRunSec * 9);
      bg.lineStyle(8, 0x38bdf8, 0.22 * shimmer);
      bg.strokeRect(mb.minX, mb.minY, mb.maxX - mb.minX, mb.maxY - mb.minY);
      bg.lineStyle(2.5, 0xffffff, 0.85 * shimmer);
      bg.strokeRect(mb.minX, mb.minY, mb.maxX - mb.minX, mb.maxY - mb.minY);
    }

    // Dasher laser telegraph beams
    for (const enemy of this.enemies) {
      if (enemy.kind === 'dasher' && enemy.dashState === 'aim') {
        const ang = enemy.dashTargetAngle ?? 0;
        const blink = 0.45 + 0.5 * Math.sin(this.elapsedRunSec * 28);
        bg.lineStyle(3.5, 0xff5400, 0.25 * blink);
        bg.beginPath();
        bg.moveTo(enemy.x, enemy.y);
        bg.lineTo(enemy.x + Math.cos(ang) * 900, enemy.y + Math.sin(ang) * 900);
        bg.strokePath();

        bg.lineStyle(1.5, 0xffbd00, 0.85 * blink);
        bg.beginPath();
        bg.moveTo(enemy.x, enemy.y);
        bg.lineTo(enemy.x + Math.cos(ang) * 900, enemy.y + Math.sin(ang) * 900);
        bg.strokePath();
      }
    }

    // 2. Dynamic Modifiers (Spotlight Zone & Warp Portals) + Gravity Wells
    const wg = this.wellGraphics;
    wg.clear();

    if (this.arenaModKind === 'spotlight') {
      const spPulse = 0.92 + 0.08 * Math.sin(this.elapsedRunSec * 8);
      const r = this.spotlightRadius * spPulse;
      wg.fillStyle(0xffd166, 0.09 + beat.beatPulse * 0.04);
      wg.fillCircle(this.spotlightX, this.spotlightY, r);
      wg.lineStyle(3, 0xffd166, 0.72);
      wg.strokeCircle(this.spotlightX, this.spotlightY, r);

      for (let arc = 0; arc < 4; arc++) {
        const a0 = this.elapsedRunSec * 2.2 + (arc * Math.PI) / 2;
        wg.lineStyle(2.5, 0x00f5d4, 0.8);
        wg.beginPath();
        wg.arc(this.spotlightX, this.spotlightY, r + 8, a0, a0 + 0.65, false);
        wg.strokePath();
      }

      // Laser grid crosshair inside Spotlight Zone
      wg.lineStyle(1.4, 0xffd166, 0.36);
      wg.beginPath();
      wg.moveTo(this.spotlightX - r * 0.85, this.spotlightY);
      wg.lineTo(this.spotlightX + r * 0.85, this.spotlightY);
      wg.moveTo(this.spotlightX, this.spotlightY - r * 0.85);
      wg.lineTo(this.spotlightX, this.spotlightY + r * 0.85);
      wg.strokePath();
    } else if (this.arenaModKind === 'portals') {
      const portals: Array<{ x: number; y: number; col: number; spin: number }> = [
        { x: this.portalAX, y: this.portalAY, col: 0x00f5d4, spin: 1 },
        { x: this.portalBX, y: this.portalBY, col: 0xff006e, spin: -1 }
      ];
      for (const p of portals) {
        wg.fillStyle(p.col, 0.14);
        wg.fillCircle(p.x, p.y, 34);
        wg.lineStyle(3, p.col, 0.92);
        wg.strokeCircle(p.x, p.y, 28 + Math.sin(this.elapsedRunSec * 7) * 2);
        for (let arm = 0; arm < 3; arm++) {
          const base = this.elapsedRunSec * 4.5 * p.spin + (arm * Math.PI * 2) / 3;
          wg.lineStyle(2.5, 0xffffff, 0.8);
          wg.beginPath();
          wg.arc(p.x, p.y, 18, base, base + 1.15, false);
          wg.strokePath();
        }
      }
      // Subtle subspace link line between edge portals
      wg.lineStyle(1.4, 0xc77dff, this.warpedCore ? 0.35 : 0.14);
      wg.beginPath();
      wg.moveTo(this.portalAX, this.portalAY);
      wg.lineTo(this.portalBX, this.portalBY);
      wg.strokePath();
    }

    for (const well of this.wells) {
      if (well.age < well.warnDuration) {
        const p = well.age / well.warnDuration;
        wg.lineStyle(2.5, 0x9d4edd, 0.35 + 0.6 * p);
        wg.strokeCircle(well.x, well.y, 44 * (1.5 - p * 0.7));
        wg.lineStyle(1.5, 0xc77dff, 0.4 * p);
        wg.strokeCircle(well.x, well.y, well.pullRadius * p * 0.35);
      } else {
        const activeAge = well.age - well.warnDuration;
        const fadeFactor =
          activeAge > well.activeDuration
            ? Math.max(0, 1 - (activeAge - well.activeDuration) / well.fadeDuration)
            : 1;

        const pulse = 0.88 + Math.sin(well.age * 9) * 0.12;
        wg.fillStyle(0x3c096c, 0.36 * fadeFactor);
        wg.fillCircle(well.x, well.y, 42 * pulse);

        wg.lineStyle(2, 0x9d4edd, 0.28 * fadeFactor);
        wg.strokeCircle(well.x, well.y, well.pullRadius * 0.55);
        wg.lineStyle(3, 0xc77dff, 0.85 * fadeFactor);
        wg.strokeCircle(well.x, well.y, 34 * pulse);

        // Rotating spiral vortex arcs
        for (let arm = 0; arm < 3; arm++) {
          const base = well.age * 4.5 + (arm * Math.PI * 2) / 3;
          wg.lineStyle(2.5, 0xe0aaff, 0.8 * fadeFactor);
          wg.beginPath();
          wg.arc(well.x, well.y, 20 + arm * 8, base, base + 1.4, false);
          wg.strokePath();
        }

        // Visual tractor tether to whichever core is closer
        if (this.isWellActive(well)) {
          const dA = Math.hypot(well.x - this.coreAX, well.y - this.coreAY);
          const dB = Math.hypot(well.x - this.coreBX, well.y - this.coreBY);
          const pullTargetX = dA <= dB ? this.coreAX : this.coreBX;
          const pullTargetY = dA <= dB ? this.coreAY : this.coreBY;
          const pullDist = Math.min(dA, dB);
          if (pullDist < well.pullRadius) {
            const pullStrength = (1 - pullDist / well.pullRadius) * fadeFactor;
            wg.lineStyle(2 + pullStrength * 2.5, 0xc77dff, 0.25 + pullStrength * 0.5);
            wg.beginPath();
            wg.moveTo(well.x, well.y);
            wg.lineTo(pullTargetX, pullTargetY);
            wg.strokePath();
          }
        }
      }
    }

    // Linked Twins connecting crimson laser beams
    for (const twinA of this.enemies) {
      if (twinA.kind !== 'twin' || twinA.linkBroken || twinA.partnerId === undefined) continue;
      if (twinA.id > twinA.partnerId) continue;
      const twinB = this.enemies.find((e) => e.id === twinA.partnerId);
      if (!twinB || twinB.linkBroken) continue;

      const beamPulse = 0.72 + 0.28 * Math.sin(this.elapsedRunSec * 18);
      wg.lineStyle(9, 0xff0054, 0.22 * beamPulse);
      wg.beginPath();
      wg.moveTo(twinA.x, twinA.y);
      wg.lineTo(twinB.x, twinB.y);
      wg.strokePath();

      wg.lineStyle(3.2, 0xff4d6d, 0.92 * beamPulse);
      wg.beginPath();
      wg.moveTo(twinA.x, twinA.y);
      wg.lineTo(twinB.x, twinB.y);
      wg.strokePath();

      wg.lineStyle(1.4, 0xffffff, 0.75 * beamPulse);
      wg.beginPath();
      wg.moveTo(twinA.x, twinA.y);
      wg.lineTo(twinB.x, twinB.y);
      wg.strokePath();
    }

    // Show-Off flexing temporary shield barrier
    for (const enemy of this.enemies) {
      if (enemy.kind !== 'showoff' || !enemy.shielded) continue;
      const pulse = 0.8 + 0.2 * Math.sin(this.elapsedRunSec * 14);
      wg.lineStyle(3.5, 0xf72585, 0.88 * pulse);
      wg.fillStyle(0xf72585, 0.12 * pulse);
      wg.beginPath();
      for (let i = 0; i <= 6; i++) {
        const a = enemy.sprite.rotation + (i / 6) * Math.PI * 2;
        const px = enemy.x + Math.cos(a) * 32;
        const py = enemy.y + Math.sin(a) * 32;
        if (i === 0) wg.moveTo(px, py);
        else wg.lineTo(px, py);
      }
      wg.closePath();
      wg.fillPath();
      wg.strokePath();
    }

    // 3. Laser Tether(s), Crescent Orbit Ribbons + Charge Ring (BPM-reactive glow)
    const tg = this.tetherGraphics;
    tg.clear();
    const isPacifist = this.pacifistTimer > 0;
    const isFever = this.overdriveTimer > 0;
    const isSlicing =
      !isPacifist && (this.sliceTimer > 0 || (!this.isHolding && this.radialVel < -85) || isFever);
    const tetherColor = isPacifist ? 0xffbe0b : this.getActiveTetherColor();
    const beamBeat = beat.beatPulse * 0.14 + beat.dropPulse * 0.1;
    const beamWidth = (isPacifist ? 2.6 : isSlicing ? 7.5 : 3 + this.charge * 5.5) + beat.beatPulse * 1.4;

    // Sweeping crescent orbit motion ribbons behind Core A, Core B (and Core C during Fever)
    if (this.coreTrail.length > 1) {
      const n = this.coreTrail.length;
      for (let i = 1; i < n; i++) {
        const prev = this.coreTrail[i - 1];
        const curr = this.coreTrail[i];
        const frac = i / (n - 1);
        const alpha = frac * (isSlicing ? 0.52 : 0.28 + this.charge * 0.22);
        const width = frac * (isSlicing ? 11 : 7.5);
        tg.lineStyle(width, isFever ? 0xffd166 : tetherColor, alpha);
        tg.beginPath();
        tg.moveTo(prev.ax, prev.ay);
        tg.lineTo(curr.ax, curr.ay);
        tg.strokePath();

        tg.beginPath();
        tg.moveTo(prev.bx, prev.by);
        tg.lineTo(curr.bx, curr.by);
        tg.strokePath();

        if (prev.cx !== undefined && prev.cy !== undefined && curr.cx !== undefined && curr.cy !== undefined) {
          tg.lineStyle(width, 0x00f5d4, alpha * 0.9);
          tg.beginPath();
          tg.moveTo(prev.cx, prev.cy);
          tg.lineTo(curr.cx, curr.cy);
          tg.strokePath();
        }
      }
    }

    // Subtle glowing plasma triangle fill during 8s Tri-Core Fever
    if (isFever) {
      tg.fillStyle(0xffd166, 0.08 + 0.04 * Math.sin(this.elapsedRunSec * 12));
      tg.fillTriangle(
        this.coreAX,
        this.coreAY,
        this.coreBX,
        this.coreBY,
        this.coreCX,
        this.coreCY
      );
    }

    const beams = this.getActiveBeams();
    for (let bIdx = 0; bIdx < beams.length; bIdx++) {
      const beam = beams[bIdx];
      const beamCol = beam.isReflected
        ? 0x38bdf8
        : this.warpedCore !== null
          ? 0xc77dff
          : isFever && bIdx > 0
            ? 0x00f5d4
            : tetherColor;

      // Outer glow beam
      tg.lineStyle(
        beamWidth * (beam.isReflected ? 2.1 : 2.5 + beat.beatPulse * 0.65),
        beamCol,
        (isSlicing ? 0.34 : 0.22) + beamBeat
      );
      tg.beginPath();
      tg.moveTo(beam.ax, beam.ay);
      tg.lineTo(beam.bx, beam.by);
      tg.strokePath();

      // Inner razor laser core
      tg.lineStyle(beamWidth, isSlicing ? 0xffffff : beamCol, 0.96);
      tg.beginPath();
      tg.moveTo(beam.ax, beam.ay);
      tg.lineTo(beam.bx, beam.by);
      tg.strokePath();

      // High-tension electric jitter while holding or slicing
      if (this.charge > 0.25 || isSlicing) {
        const jitterAmp = isSlicing ? 7.5 : this.charge * 7;
        tg.lineStyle(1.8, 0xffffff, 0.72);
        tg.beginPath();
        tg.moveTo(beam.ax, beam.ay);
        const segs = 5;
        for (let s = 1; s < segs; s++) {
          const frac = s / segs;
          const jx = Phaser.Math.Linear(beam.ax, beam.bx, frac) + (Math.random() - 0.5) * jitterAmp * 2;
          const jy = Phaser.Math.Linear(beam.ay, beam.by, frac) + (Math.random() - 0.5) * jitterAmp * 2;
          tg.lineTo(jx, jy);
        }
        tg.lineTo(beam.bx, beam.by);
        tg.strokePath();
      }

      // Sweet-spot midpoint reticle on each active beam
      const midX = (beam.ax + beam.bx) * 0.5;
      const midY = (beam.ay + beam.by) * 0.5;
      tg.fillStyle(0xffffff, isSlicing ? 0.95 : 0.55 + beat.beatPulse * 0.25);
      tg.fillCircle(midX, midY, (isSlicing ? 5.5 : 4) + beat.beatPulse * 1.6);
    }

    // Charge ring around center of mass while holding
    if (this.isHolding && this.charge > 0.03) {
      tg.lineStyle(3.5, tetherColor, 0.85);
      tg.beginPath();
      tg.arc(
        this.comX,
        this.comY,
        this.radius + 16,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * this.charge,
        false
      );
      tg.strokePath();
    }

    // 4. FX Layer: sliced halves, shockwaves, sparks, screen flash
    const fg = this.fxGraphics;
    fg.clear();

    for (const h of this.slicedHalves) {
      const alpha = Math.max(0, h.life / h.maxLife);
      const isSpecialHalf = Boolean(h.bowling || h.pinball);
      fg.lineStyle(
        isSpecialHalf ? 3.5 : 2.5,
        h.bowling ? 0xffd166 : h.pinball ? 0x38bdf8 : h.color,
        alpha
      );
      fg.fillStyle(h.color, alpha * (isSpecialHalf ? 0.48 : 0.3));
      fg.beginPath();
      const halfSteps = Math.max(3, Math.floor(h.sides / 2));
      for (let k = 0; k <= halfSteps; k++) {
        const a = h.angle + (k / halfSteps) * Math.PI;
        const px = h.x + Math.cos(a) * h.radius;
        const py = h.y + Math.sin(a) * h.radius;
        if (k === 0) fg.moveTo(px, py);
        else fg.lineTo(px, py);
      }
      fg.closePath();
      fg.fillPath();
      fg.strokePath();
    }

    for (const sw of this.shockwaves) {
      const alpha = Math.max(0, sw.life / sw.maxLife);
      fg.lineStyle(sw.lineWidth, sw.color, alpha * 0.9);
      fg.strokeCircle(sw.x, sw.y, sw.radius);
    }

    for (const sp of this.sparks) {
      const alpha = Math.max(0, sp.life / sp.maxLife);
      fg.fillStyle(sp.color, alpha);
      fg.fillCircle(sp.x, sp.y, sp.size);
    }

    for (const arc of this.lightningArcs) {
      const alpha = Math.max(0, arc.life / arc.maxLife);
      fg.lineStyle(5, arc.color, alpha * 0.45);
      fg.beginPath();
      arc.points.forEach((pt, idx) => (idx === 0 ? fg.moveTo(pt.x, pt.y) : fg.lineTo(pt.x, pt.y)));
      fg.strokePath();

      fg.lineStyle(2, 0xffffff, alpha);
      fg.beginPath();
      arc.points.forEach((pt, idx) => (idx === 0 ? fg.moveTo(pt.x, pt.y) : fg.lineTo(pt.x, pt.y)));
      fg.strokePath();
    }

    for (const fw of this.fireworkSparks) {
      const alpha = Math.max(0, fw.life / fw.maxLife);
      fg.lineStyle(fw.size, fw.color, alpha);
      fg.beginPath();
      fg.moveTo(fw.prevX, fw.prevY);
      fg.lineTo(fw.x, fw.y);
      fg.strokePath();

      fg.fillStyle(0xffffff, alpha * 0.9);
      fg.fillCircle(fw.x, fw.y, fw.size * 0.55);
    }

    for (const hb of this.healBolts) {
      const t = 1 - Math.max(0, hb.life / hb.maxLife);
      const inv = 1 - t;
      const hx = inv * inv * hb.startX + 2 * inv * t * hb.ctrlX + t * t * hb.endX;
      const hy = inv * inv * hb.startY + 2 * inv * t * hb.ctrlY + t * t * hb.endY;
      fg.fillStyle(hb.color, 0.35);
      fg.fillCircle(hx, hy, 12);
      fg.fillStyle(0xffffff, 0.95);
      fg.fillCircle(hx, hy, 5);
    }

    if (this.flashAlpha > 0.01) {
      fg.fillStyle(this.flashColor, this.flashAlpha);
      fg.fillRect(0, 0, this.arenaW, this.arenaH);
    }

    this.drawEnemyFaces();
  }

  private drawEnemyFaces(): void {
    const fc = this.faceGraphics;
    fc.clear();

    // Draw expressive upright geometric faces on active enemies
    for (const enemy of this.enemies) {
      const s = Math.max(0.62, enemy.radius / 20);
      const isStunned = enemy.kind === 'twin' && (enemy.stunTimer ?? 0) > 0;
      const isAimingDash = enemy.kind === 'dasher' && enemy.dashState === 'aim';
      const jx = enemy.panicked && !isStunned ? (Math.random() - 0.5) * 2.6 : 0;
      const jy = enemy.panicked && !isStunned ? (Math.random() - 0.5) * 2.6 : 0;
      const cx = enemy.x + jx;
      const cy = enemy.y + jy;

      if (isStunned) {
        this.drawKoEyes(fc, cx, cy, s, 1);
      } else if (enemy.kind === 'showoff' && !enemy.shielded) {
        this.drawNervousEyes(fc, cx, cy, s);
      } else if (enemy.panicked) {
        this.drawPanicEyes(fc, cx, cy, s, enemy.panicLookX ?? this.comX, enemy.panicLookY ?? this.comY);
      } else if (isAimingDash) {
        this.drawSmugEyes(fc, cx, cy, s, true);
      } else {
        this.drawSmugEyes(fc, cx, cy, s, false);
      }

      // Draw stolen glowing Fever orb bobbing above Thief's head!
      if (enemy.kind === 'thief' && enemy.stolenOrb) {
        const orbY = cy - 20 * s + Math.sin(this.elapsedRunSec * 14) * 2.5;
        fc.fillStyle(0x00f5d4, 0.35);
        fc.fillCircle(cx, orbY, 9);
        fc.fillStyle(0xffd166, 0.95);
        fc.fillCircle(cx, orbY, 5);
        fc.fillStyle(0xffffff, 1);
        fc.fillCircle(cx - 1.2, orbY - 1.2, 2);
      }
    }

    // Brief dizzy X_X flash on just-sliced enemies before popping away
    for (const ko of this.koFaces) {
      const s = Math.max(0.65, ko.radius / 20);
      const alpha = Math.max(0, ko.life / ko.maxLife);
      this.drawKoEyes(fc, ko.x, ko.y, s * (1 + (1 - alpha) * 0.25), alpha);
    }

    // Tiny neon sweat droplets on panicked enemies
    for (const sd of this.sweatDrops) {
      const alpha = Math.max(0, sd.life / sd.maxLife);
      fc.fillStyle(sd.color, alpha * 0.95);
      fc.fillCircle(sd.x, sd.y, 2.3);
      fc.fillStyle(0xffffff, alpha * 0.85);
      fc.fillCircle(sd.x - 0.5, sd.y - 0.6, 0.9);
    }
  }

  private drawSmugEyes(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    s: number,
    angry: boolean
  ): void {
    const eyeSep = 5.4 * s;
    const eyeY = cy - 1.5 * s;
    const eyeW = 4.6 * s;

    for (const dir of [-1, 1]) {
      const ex = cx + dir * eyeSep;
      // Half-lidded eye backing
      g.fillStyle(0xffffff, 0.94);
      g.fillRoundedRect(ex - eyeW * 0.5, eyeY - 1.2 * s, eyeW, 3.2 * s, 1.4 * s);

      // Cocky dark pupil glancing slightly sideways
      g.fillStyle(0x050711, 1);
      g.fillCircle(ex + (angry ? 0 : 0.7 * s), eyeY + 0.5 * s, 1.3 * s);

      // Half-lid / smug or angry brow line across top
      g.lineStyle(1.8 * s, 0x050711, 1);
      const tilt = angry ? -dir * 1.4 * s : dir * 0.5 * s;
      g.beginPath();
      g.moveTo(ex - eyeW * 0.6, eyeY - 1.3 * s - tilt);
      g.lineTo(ex + eyeW * 0.6, eyeY - 1.3 * s + tilt);
      g.strokePath();
    }

    // Tiny cocky smirk
    g.lineStyle(1.4 * s, 0xffffff, 0.85);
    g.beginPath();
    if (angry) {
      g.moveTo(cx - 3.2 * s, cy + 5.2 * s);
      g.lineTo(cx, cy + 4.1 * s);
      g.lineTo(cx + 3.2 * s, cy + 5.2 * s);
    } else {
      g.moveTo(cx - 2.8 * s, cy + 4.5 * s);
      g.lineTo(cx + 1.2 * s, cy + 4.5 * s);
      g.lineTo(cx + 3.2 * s, cy + 3.4 * s);
    }
    g.strokePath();
  }

  private drawPanicEyes(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    s: number,
    lookX: number,
    lookY: number
  ): void {
    const eyeSep = 5.6 * s;
    const eyeY = cy - 1.8 * s;
    const eyeR = 4.1 * s;
    const ang = Math.atan2(lookY - cy, lookX - cx);
    const pxOff = Math.cos(ang) * 1.4 * s;
    const pyOff = Math.sin(ang) * 1.4 * s;

    for (const dir of [-1, 1]) {
      const ex = cx + dir * eyeSep;
      g.fillStyle(0xffffff, 0.98);
      g.fillCircle(ex, eyeY, eyeR);
      g.lineStyle(1.3 * s, 0x050711, 0.95);
      g.strokeCircle(ex, eyeY, eyeR);

      // Tiny terrified pupil looking at tether
      g.fillStyle(0x050711, 1);
      g.fillCircle(ex + pxOff, eyeY + pyOff, 1.55 * s);
    }

    // Open 'o' panic mouth
    g.fillStyle(0x050711, 0.95);
    g.fillCircle(cx, cy + 4.8 * s, 2.3 * s);
    g.lineStyle(1.1 * s, 0xffffff, 0.9);
    g.strokeCircle(cx, cy + 4.8 * s, 2.3 * s);
  }

  private drawKoEyes(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    s: number,
    alpha: number
  ): void {
    const eyeSep = 5.5 * s;
    const eyeY = cy - 1.2 * s;
    const arm = 2.8 * s;

    g.lineStyle(2.2 * s, 0xffffff, alpha);
    for (const dir of [-1, 1]) {
      const ex = cx + dir * eyeSep;
      g.beginPath();
      g.moveTo(ex - arm, eyeY - arm);
      g.lineTo(ex + arm, eyeY + arm);
      g.moveTo(ex + arm, eyeY - arm);
      g.lineTo(ex - arm, eyeY + arm);
      g.strokePath();
    }

    // Dizzy squiggly mouth
    g.lineStyle(1.4 * s, 0xffffff, alpha * 0.9);
    g.beginPath();
    g.moveTo(cx - 3.6 * s, cy + 4.8 * s);
    g.lineTo(cx - 1.2 * s, cy + 3.6 * s);
    g.lineTo(cx + 1.2 * s, cy + 5.6 * s);
    g.lineTo(cx + 3.6 * s, cy + 4.4 * s);
    g.strokePath();
  }

  private drawNervousEyes(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    s: number
  ): void {
    const eyeSep = 5.6 * s;
    const eyeY = cy - 1.2 * s;
    for (const dir of [-1, 1]) {
      const ex = cx + dir * eyeSep;
      g.fillStyle(0xffffff, 0.96);
      g.fillCircle(ex, eyeY, 2.2 * s);
      g.fillStyle(0x050711, 1);
      g.fillCircle(ex, eyeY, 1.0 * s);
    }
    // Flat worried line mouth (•_•)
    g.lineStyle(1.6 * s, 0xffffff, 0.9);
    g.beginPath();
    g.moveTo(cx - 3.2 * s, cy + 4.6 * s);
    g.lineTo(cx + 3.2 * s, cy + 4.6 * s);
    g.strokePath();
  }

  private renderHUD(): void {
    const hg = this.hudGraphics;
    hg.clear();

    // Score & multiplier
    this.scoreText.setText(this.score.toLocaleString());
    if (this.gameMode === 'zen') {
      this.bestText.setText(`ZEN SLICED  ${this.runTotalSlices}`).setColor('#38ef7d');
    } else if (this.gameMode === 'daily') {
      this.bestText.setText(`DAILY BEST  ${this.dailyBestScore.toLocaleString()}`).setColor('#ffd166');
    } else {
      this.bestText.setText(`BEST ${this.savedBestScore.toLocaleString()}`).setColor('#94a3b8');
    }

    const baseMult = Math.max(
      this.repairMinMultiplier,
      Math.min(5, 1 + Math.floor(this.comboCount / 3))
    );
    this.multText.setText(
      this.pacifistTimer > 0
        ? 'DODGE ONLY'
        : this.overdriveTimer > 0
          ? `TRI-CORE x${baseMult}`
          : `x${baseMult}`
    );
    this.multText.setColor(
      this.pacifistTimer > 0 ? '#ffbe0b' : this.overdriveTimer > 0 ? '#ffd166' : this.theme.primaryHex
    );

    // Wave / Mode indicator
    const wave = this.currentWave;
    const modTag =
      this.arenaModKind === 'mirror'
        ? `MIRROR ${Math.ceil(this.arenaModDuration)}s`
        : this.arenaModKind === 'spotlight'
          ? `3x SPOTLIGHT ${Math.ceil(this.arenaModDuration)}s`
          : this.arenaModKind === 'portals'
            ? this.warpedCore !== null
              ? `DIMENSIONAL ${this.warpDuration.toFixed(1)}s`
              : `PORTALS ${Math.ceil(this.arenaModDuration)}s`
            : '';

    if (this.pacifistTimer > 0) {
      this.waveText.setText(`PACIFIST DODGE  •  THREAD MINES: ${this.pacifistTimer.toFixed(1)}s`);
      this.waveText.setColor('#ffbe0b');
    } else if (this.gameMode === 'zen') {
      const layer =
        this.comboCount >= 12 ? 4 : this.comboCount >= 7 ? 3 : this.comboCount >= 3 ? 2 : 1;
      const baseZen = `ZEN FLOW  •  SYNTH LAYER ${layer}/4`;
      this.waveText.setText(modTag ? `${baseZen}  •  ${modTag}` : baseZen);
      this.waveText.setColor('#38ef7d');
    } else if (this.gameMode === 'daily') {
      this.waveText.setText(
        `DAILY ${this.dailyRemainingSec.toFixed(1)}s  •  ${modTag || this.dailyConfig.mutatorTitle}`
      );
      this.waveText.setColor(this.dailyConfig.mutatorHex);
    } else if (modTag) {
      this.waveText.setText(`WAVE ${wave}  •  ${modTag}`);
      this.waveText.setColor(
        this.arenaModKind === 'mirror'
          ? '#38bdf8'
          : this.arenaModKind === 'spotlight'
            ? '#ffd166'
            : '#c77dff'
      );
    } else if (wave >= 6) {
      this.waveText.setText(`WAVE ${wave}  •  HYPERDRIVE SWARM`);
      this.waveText.setColor('#ff006e');
    } else if (wave === 5) {
      this.waveText.setText('WAVE 5  •  APEX DASHERS');
      this.waveText.setColor('#ff6b35');
    } else if (wave === 4) {
      this.waveText.setText('WAVE 4  •  GRAVITY WELLS');
      this.waveText.setColor('#c77dff');
    } else if (wave === 3) {
      this.waveText.setText('WAVE 3  •  LINKED TWINS');
      this.waveText.setColor('#ff4d6d');
    } else if (wave === 2) {
      this.waveText.setText('WAVE 2  •  SPLITTER ORBS');
      this.waveText.setColor('#38ef7d');
    } else {
      this.waveText.setText('WAVE 1  •  DRIFTER NODES');
      this.waveText.setColor('#cbd5e1');
    }

    // Fever meter bar top-center
    const w = this.arenaW;
    const h = this.arenaH;
    const s = this.hudScale;
    const cssW = w / s;
    const stackedCenter = cssW < 560;
    const pad = (cssW < 520 ? 14 : 24) * s;

    const barW = Math.min(280 * s, Math.round(w * (stackedCenter ? 0.56 : 0.32)));
    const barH = 12 * s;
    const barX = w * 0.5 - barW * 0.5;
    const barY = (stackedCenter ? 120 : 38) * s;

    hg.fillStyle(0x0f172a, 0.9);
    hg.lineStyle(1.5 * s, this.overdriveTimer > 0 ? 0xffd166 : 0x334155, 1);
    hg.fillRoundedRect(barX, barY, barW, barH, 6 * s);
    hg.strokeRoundedRect(barX, barY, barW, barH, 6 * s);

    const feverPct =
      this.overdriveTimer > 0
        ? this.overdriveTimer / FEVER_DURATION
        : Math.min(1, this.recentSliceTimes.length / FEVER_SLICE_TARGET);

    if (feverPct > 0.01) {
      hg.fillStyle(this.overdriveTimer > 0 ? 0xffd166 : this.theme.primaryNum, 1);
      hg.fillRoundedRect(barX + 2 * s, barY + 2 * s, (barW - 4 * s) * feverPct, barH - 4 * s, 4 * s);
    }

    if (this.overdriveTimer > 0) {
      this.feverLabel.setText(`TRI-CORE  ${this.overdriveTimer.toFixed(1)}s`);
      this.feverLabel.setColor('#ffd166');
    } else {
      this.feverLabel.setText(`FEVER  ${this.recentSliceTimes.length} / ${FEVER_SLICE_TARGET}`);
      this.feverLabel.setColor('#94a3b8');
    }

    // Shields (hidden in Zen Flow mode)
    const showShields = this.gameMode !== 'zen';
    for (let i = 0; i < this.shieldIcons.length; i++) {
      const active = i < this.shields;
      this.shieldIcons[i]
        .setVisible(showShields)
        .setTint(this.overdriveTimer > 0 ? 0xffd166 : active ? this.theme.primaryNum : 0x334155)
        .setAlpha(active ? 1 : 0.35);
    }

    // Mute box
    const muteW = 96 * s;
    const muteH = 36 * s;
    const muteX = w - pad - muteW;
    const muteY = 16 * s;
    hg.fillStyle(0x0d152b, 0.88);
    hg.lineStyle(1.5 * s, SoundFX.isMuted() ? 0xff4d6d : 0x00f5d4, 0.85);
    hg.fillRoundedRect(muteX, muteY, muteW, muteH, 9 * s);
    hg.strokeRoundedRect(muteX, muteY, muteW, muteH, 9 * s);

    // Bottom-right button: FINISH ZEN in Zen mode, EMP BLAST otherwise
    const empW = 168 * s;
    const empH = 52 * s;
    const empX = w - pad - empW;
    const empY = h - (cssW < 520 ? 38 : 52) * s - empH * 0.5;
    if (this.gameMode === 'zen') {
      hg.fillStyle(0x0d2620, 0.9);
      hg.lineStyle(2 * s, 0x38ef7d, 0.9);
      hg.fillRoundedRect(empX, empY, empW, empH, 12 * s);
      hg.strokeRoundedRect(empX, empY, empW, empH, 12 * s);
      this.empIcon.setVisible(false);
      this.empBtnText.setText('FINISH ZEN').setColor('#38ef7d');
      this.empSubText.setText('[SPACE / ESC]').setColor('#94a3b8');
    } else {
      const empBlocked = this.empUsed || this.pacifistTimer > 0;
      hg.fillStyle(empBlocked ? 0x0b1020 : 0x101d3b, 0.9);
      hg.lineStyle(2 * s, empBlocked ? 0x334155 : 0xffd166, empBlocked ? 0.5 : 0.95);
      hg.fillRoundedRect(empX, empY, empW, empH, 12 * s);
      hg.strokeRoundedRect(empX, empY, empW, empH, 12 * s);
      this.empIcon.setVisible(true);

      const empProgress = Math.max(
        0,
        Math.min(99, Math.floor(((this.score - this.empRechargeBaseScore) / EMP_RECHARGE_SCORE) * 100))
      );
      this.empBtnText.setText('EMP BLAST').setColor(empBlocked ? '#475569' : '#ffd166');
      this.empSubText.setText(
        this.pacifistTimer > 0 ? 'DODGE 15s' : this.empUsed ? `RECHARGE ${empProgress}%` : '[SPACE] READY'
      );
      this.empSubText.setColor(empBlocked ? '#64748b' : '#cbd5e1');
    }

    this.renderTutorialCoach(hg, s);
  }

  private renderTutorialCoach(hg: Phaser.GameObjects.Graphics, s: number): void {
    const cg = this.tutorialCoachGraphics;
    cg.clear();

    if (this.phase !== 'playing' || this.tutorialPhase === 'off' || this.pacifistTimer > 0) {
      this.tutorialBannerText.setVisible(false);
      this.tutorialHandLabel.setVisible(false);
      this.tutorialSkipText.setVisible(false);
      return;
    }

    let prompt = '';
    let borderCol = this.theme.primaryNum;
    let textCol = this.theme.primaryHex;

    if (this.tutorialPhase === 'move') {
      prompt = '1/3 FOLLOW THE HAND: MOVE INTO THE GREEN CIRCLE';
      borderCol = this.theme.primaryNum;
      textCol = '#e2e8f0';
    } else if (this.tutorialPhase === 'hold') {
      prompt = '2/3 HOLD LIKE ME: PRESS & HOLD TO CHARGE';
      borderCol = this.theme.chargeNum;
      textCol = this.theme.chargeHex;
    } else if (this.tutorialPhase === 'release') {
      prompt = '3/3 RELEASE NOW TO SNAP-SLICE!';
      borderCol = 0xffffff;
      textCol = '#ffffff';
    } else {
      prompt = 'NICE! SLICE WITH THE BEAM  •  [SPACE] EMP';
      borderCol = 0x38ef7d;
      textCol = '#38ef7d';
    }

    const fade =
      this.tutorialPhase === 'complete' && this.tutorialTimer > 1.5
        ? Math.max(0, (2.2 - this.tutorialTimer) / 0.7)
        : 1;
    this.tutorialBannerText.setText(prompt).setColor(textCol).setAlpha(fade).setVisible(true);

    const pillW = Math.max(220 * s, this.tutorialBannerText.width * s + 34 * s);
    const pillH = 26 * s;
    const bx = this.tutorialBannerText.x - pillW * 0.5;
    const by = this.tutorialBannerText.y - pillH * 0.5;
    hg.fillStyle(0x071022, 0.92 * fade);
    hg.fillRoundedRect(bx, by, pillW, pillH, 9 * s);
    hg.lineStyle(1.6 * s, borderCol, 0.88 * fade);
    hg.strokeRoundedRect(bx, by, pillW, pillH, 9 * s);

    if (this.tutorialPhase === 'complete') {
      this.tutorialHandLabel.setVisible(false);
      this.tutorialSkipText.setVisible(false);
      return;
    }

    // Position slim clickable SKIP >> button next to banner
    const skipW = 60 * s;
    const skipX = Math.min(this.arenaW - skipW * 0.5 - 12 * s, bx + pillW + skipW * 0.5 + 8 * s);
    const skipY = this.tutorialBannerText.y;
    hg.fillStyle(0x0b1428, 0.88);
    hg.fillRoundedRect(skipX - skipW * 0.5, skipY - pillH * 0.5, skipW, pillH, 7 * s);
    hg.lineStyle(1 * s, 0x475569, 0.8);
    hg.strokeRoundedRect(skipX - skipW * 0.5, skipY - pillH * 0.5, skipW, pillH, 7 * s);
    this.tutorialSkipText.setPosition(skipX, skipY).setScale(s).setVisible(true);
    this.tutorialSkipZone.setPosition(skipX, skipY).setSize(skipW + 8 * s, pillH + 6 * s);

    // Practice target landing ring
    const tzPulse = Math.sin(this.tutorialAnimTime * 5) * 4;
    const targetRingCol = this.tutorialPhase === 'move' ? 0x38ef7d : this.tutorialPhase === 'hold' ? this.theme.chargeNum : 0xffffff;
    cg.fillStyle(targetRingCol, 0.06);
    cg.fillCircle(this.practiceZoneX, this.practiceZoneY, 68 + tzPulse);
    cg.lineStyle(2, targetRingCol, 0.55);
    cg.strokeCircle(this.practiceZoneX, this.practiceZoneY, 68 + tzPulse);

    const pulse = (this.tutorialAnimTime * 0.95) % 1;
    let handX = this.practiceZoneX;
    let handY = this.practiceZoneY;
    let handPress = 0;
    let handRim = this.theme.primaryNum;
    let handTag = 'FOLLOW ME!';
    let tagHex = '#00f5d4';

    if (this.tutorialPhase === 'move') {
      const startX = this.arenaW * 0.5;
      const startY = this.arenaH * 0.5;
      // Illuminated path from player's cores to Target Zone
      cg.fillStyle(0x38ef7d, 0.45);
      for (let i = 1; i <= 7; i++) {
        const f = i / 8;
        cg.fillCircle(Phaser.Math.Linear(this.comX, this.practiceZoneX, f), Phaser.Math.Linear(this.comY, this.practiceZoneY, f), 2.8);
      }

      const glide = pulse < 0.78 ? pulse / 0.78 : 1;
      const ease = glide * glide * (3 - 2 * glide);
      const waveArc = Math.sin(ease * Math.PI) * -28;
      handX = Phaser.Math.Linear(startX, this.practiceZoneX, ease);
      handY = Phaser.Math.Linear(startY, this.practiceZoneY, ease) + waveArc;

      // Ghost tether preview gliding with the Hand to show "move like me"
      const gAng = this.tutorialAnimTime * 2.4;
      const gr = 32;
      const gax = handX + Math.cos(gAng) * gr;
      const gay = handY + Math.sin(gAng) * gr;
      const gbx = handX - Math.cos(gAng) * gr;
      const gby = handY - Math.sin(gAng) * gr;
      cg.lineStyle(2.2, 0x38ef7d, 0.45);
      cg.beginPath();
      cg.moveTo(gax, gay);
      cg.lineTo(gbx, gby);
      cg.strokePath();
      cg.fillStyle(0x38ef7d, 0.48);
      cg.fillCircle(gax, gay, 5.5);
      cg.fillCircle(gbx, gby, 5.5);

      handRim = 0x38ef7d;
      handTag = 'FOLLOW MY HAND!';
      tagHex = '#38ef7d';
    } else if (this.tutorialPhase === 'hold') {
      handX = Phaser.Math.Clamp(this.practiceZoneX + 18, 42, this.arenaW - 42);
      handY = Phaser.Math.Clamp(this.practiceZoneY + 24, this.comMinY + 24, this.arenaH - 42);
      const pressCycle = (this.tutorialAnimTime * 0.9) % 1;
      handPress = pressCycle < 0.72 ? Math.min(1, pressCycle / 0.25) : 1 - (pressCycle - 0.72) / 0.28;

      const coilR = Phaser.Math.Linear(48, 16, handPress);
      cg.lineStyle(2.2, this.theme.chargeNum, 0.85 * (1 - pressCycle * 0.35));
      cg.strokeCircle(this.practiceZoneX, this.practiceZoneY, coilR);
      cg.lineStyle(3.2, this.theme.chargeNum, 0.92);
      cg.beginPath();
      cg.arc(handX, handY, 26, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pressCycle, false);
      cg.strokePath();

      handRim = this.theme.chargeNum;
      handTag = 'HOLD LIKE ME!';
      tagHex = this.theme.chargeHex;
    } else {
      const snapCycle = (this.tutorialAnimTime * 1.25) % 1;
      const lift = Math.sin(Math.min(1, snapCycle * 1.4) * Math.PI) * 18;
      handX = Phaser.Math.Clamp(this.practiceZoneX + 18, 42, this.arenaW - 42);
      handY = Phaser.Math.Clamp(this.practiceZoneY + 24 - lift, this.comMinY + 24, this.arenaH - 42);
      handPress = 0;

      cg.lineStyle(2.5, 0xffffff, 0.92 * (1 - snapCycle));
      cg.strokeCircle(this.practiceZoneX, this.practiceZoneY, 22 + snapCycle * 86);

      handRim = 0xffffff;
      handTag = 'NOW RELEASE!';
      tagHex = '#ffffff';
    }

    drawNeonHand(cg, handX, handY, {
      scale: 1.24,
      alpha: 0.96,
      press: handPress,
      rimColor: handRim,
      tilt: this.tutorialPhase === 'move' ? 0.1 : 0
    });

    this.tutorialHandLabel
      .setPosition(handX + 8, Math.max(this.comMinY + 24, handY - 24))
      .setText(handTag)
      .setColor(tagHex)
      .setScale(s)
      .setVisible(true);
  }
}
