import Phaser from 'phaser';
import { drawNeonHand } from '../systems/HandRenderer';
import { GameMode, PortalSDK, SKIN_ORDER, SKIN_THEMES, SkinId } from '../systems/PortalSDK';
import { SoundFX } from '../systems/SoundFX';

interface SkinCardRef {
  id: SkinId;
  bg: Phaser.GameObjects.Graphics;
  coreSprite: Phaser.GameObjects.Image;
  nameText: Phaser.GameObjects.Text;
  statusText: Phaser.GameObjects.Text;
  cardX: number;
  cardY: number;
  cardW: number;
  cardH: number;
  swatchX: number;
  swatchY: number;
  floatOffsetY: number;
  punchScale: number;
  sliceCooldown: number;
}

interface TitleLetter {
  char: string;
  word: 'left' | 'right';
  text: Phaser.GameObjects.Text;
  baseX: number;
  baseY: number;
  halfW: number;
  halfH: number;
  phaseOffset: number;
  respawnTimer: number;
  popScale: number;
}

interface MenuShockwave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: number;
  life: number;
  maxLife: number;
}

interface DemoSliceHalf {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  vAngle: number;
  alpha: number;
  color?: number;
  size?: number;
}

interface DemoSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: number;
}

type MenuHitTarget =
  | { kind: 'play' }
  | { kind: 'mute' }
  | { kind: 'guide' }
  | { kind: 'skin'; skinId: SkinId }
  | { kind: 'mode'; mode: GameMode };

interface ModeTabRef {
  mode: GameMode;
  label: string;
  colorNum: number;
  colorHex: string;
  bg: Phaser.GameObjects.Graphics;
  text: Phaser.GameObjects.Text;
  x: number;
  y: number;
  w: number;
  h: number;
  sliceCooldown: number;
  punchScale: number;
}

export class MenuScene extends Phaser.Scene {
  private bgGraphics!: Phaser.GameObjects.Graphics;
  private demoPanelBg!: Phaser.GameObjects.Graphics;
  private demoGraphics!: Phaser.GameObjects.Graphics;
  private demoCoreA!: Phaser.GameObjects.Image;
  private demoCoreB!: Phaser.GameObjects.Image;
  private demoStepLabels: Phaser.GameObjects.Text[] = [];
  private demoActionLabel!: Phaser.GameObjects.Text;
  private demoCaptionLabel!: Phaser.GameObjects.Text;

  private badgeBg!: Phaser.GameObjects.Graphics;
  private bestText!: Phaser.GameObjects.Text;
  private titleLetters: TitleLetter[] = [];
  private subtitleText!: Phaser.GameObjects.Text;
  private dragHintText!: Phaser.GameObjects.Text;
  private flankHintText!: Phaser.GameObjects.Text;
  private dragHintAlpha = 0.85;

  private muteBtnBg!: Phaser.GameObjects.Graphics;
  private muteBtnText!: Phaser.GameObjects.Text;
  private muteRect = { x: 1170, y: 42, w: 156, h: 40 };
  private guideBtnBg!: Phaser.GameObjects.Graphics;
  private guideBtnText!: Phaser.GameObjects.Text;
  private guideRect = { x: 1068, y: 42, w: 34, h: 34 };
  private muteFloatY = 0;
  private mutePunchScale = 1;
  private muteSliceCooldown = 0;

  private playBtnBg!: Phaser.GameObjects.Graphics;
  private playBtnLabel!: Phaser.GameObjects.Text;
  private playRect = { x: 640, y: 634, w: 290, h: 68 };
  private playHovered = false;
  private playPressed = false;
  private playFloatY = 0;
  private playShattered = false;
  private launchingRun = false;

  private skinCards: SkinCardRef[] = [];
  private modeTabs: ModeTabRef[] = [];
  private modeDescBg!: Phaser.GameObjects.Graphics;
  private modeDescText!: Phaser.GameObjects.Text;
  private gridScroll = 0;
  private vfxPhase = 0;
  private menuFxGraphics!: Phaser.GameObjects.Graphics;
  private menuTetherGraphics!: Phaser.GameObjects.Graphics;
  private menuCoreA!: Phaser.GameObjects.Image;
  private menuCoreB!: Phaser.GameObjects.Image;

  // Interactive start-screen tethered cores
  private menuAx = 200;
  private menuAy = 500;
  private menuAvx = 0;
  private menuAvy = 0;
  private menuBx = 400;
  private menuBy = 500;
  private menuBvx = 0;
  private menuBvy = 0;
  private prevMenuAx = 200;
  private prevMenuAy = 500;
  private prevMenuBx = 400;
  private prevMenuBy = 500;
  private menuCoreTrail: Array<{ ax: number; ay: number; bx: number; by: number }> = [];
  private menuHalves: DemoSliceHalf[] = [];
  private menuSparks: DemoSpark[] = [];
  private menuShockwaves: MenuShockwave[] = [];
  private menuPopups: Array<{ text: Phaser.GameObjects.Text; vy: number; life: number; maxLife: number }> = [];

  private isPointerDown = false;
  private activePointerId = -1;
  private menuDragActive = false;
  private dragLead: 'A' | 'B' = 'A';
  private dragDistance = 0;
  private downTarget: MenuHitTarget | null = null;
  private pointerWorldX = 0;
  private pointerWorldY = 0;
  private menuSnapTimer = 0;
  private menuIdleReturnTimer = 0;
  private menuSummonProtected = false;
  private letterCombo = 0;
  private titleSpanLeft = 0;
  private titleSpanRight = 0;
  private titleCenterY = 96;

  // Animated 3-step tutorial demo state (stored in local 600x228 demo coords)
  private demoTimer = 0;
  private readonly demoDuration = 4.6;
  private demoHexAlive: [boolean, boolean, boolean] = [true, true, true];
  private demoLastPhase: 'steer' | 'hold' | 'slice' | 'reset' | '' = '';
  private demoHalves: DemoSliceHalf[] = [];
  private demoSparks: DemoSpark[] = [];

  private demoBox = { x: 340, y: 175, w: 600, h: 228 };

  constructor() {
    super({ key: 'MenuScene' });
  }

  private get viewZoom(): number {
    const vw = this.scale.width;
    const vh = this.scale.height;
    if (vw > 1440) {
      return Math.max(1, Math.min(vw / 1400, vh / 780));
    }
    if (vh < 580) {
      return Phaser.Math.Clamp(vh / 600, 0.58, 1);
    }
    return 1;
  }

  public create(): void {
    this.skinCards = [];
    this.modeTabs = [];
    this.titleLetters = [];
    this.demoStepLabels = [];
    this.demoTimer = 0;
    this.demoHexAlive = [true, true, true];
    this.demoLastPhase = '';
    this.demoHalves = [];
    this.demoSparks = [];
    this.menuCoreTrail = [];
    this.menuHalves = [];
    this.menuSparks = [];
    this.menuShockwaves = [];
    this.menuPopups = [];
    this.playHovered = false;
    this.playPressed = false;
    this.playShattered = false;
    this.launchingRun = false;
    this.isPointerDown = false;
    this.menuDragActive = false;
    this.downTarget = null;
    this.dragDistance = 0;
    this.menuSnapTimer = 0;
    this.menuIdleReturnTimer = 0;
    this.menuSummonProtected = false;
    this.muteSliceCooldown = 0;
    this.mutePunchScale = 1;
    this.letterCombo = 0;
    this.dragHintAlpha = 0.85;

    this.bgGraphics = this.add.graphics().setDepth(0);
    this.menuFxGraphics = this.add.graphics().setDepth(14);
    this.createHeader();
    this.createOnboardingDemo();
    this.createSkinSelector();
    this.createModeSelector();
    this.createPlayButton();
    this.createMuteButton();
    this.createInteractiveTether();

    this.layoutScene();
    this.placeMenuCoresAtIdle();
    this.refreshThemeVisuals();
    this.setupMenuPointerControls();

    SoundFX.startMusic('menu');

    this.input.keyboard?.on('keydown-SPACE', () => {
      if (!PortalSDK.isAdInProgress() && !this.launchingRun) {
        this.startRun();
      }
    });

    this.input.keyboard?.on('keydown-ENTER', () => {
      if (!PortalSDK.isAdInProgress() && !this.launchingRun) {
        this.startRun();
      }
    });

    const onSdkReady = (): void => {
      if (!this.scene.isActive()) return;
      this.bestText.setText(`BEST  ${PortalSDK.getHighScore().toLocaleString()}`);
      this.refreshThemeVisuals();
    };
    window.addEventListener('portal_sdk_ready', onSdkReady);

    const onResize = (): void => {
      this.layoutScene();
      if (!this.menuDragActive && this.menuIdleReturnTimer <= 0) {
        this.placeMenuCoresAtIdle();
      }
      this.refreshThemeVisuals();
    };
    this.scale.on('resize', onResize);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off('resize', onResize);
      window.removeEventListener('portal_sdk_ready', onSdkReady);
      this.input.setDefaultCursor('default');
    });
    document.getElementById('boot-loader')?.remove();
  }

  private createHeader(): void {
    const theme = PortalSDK.getActiveTheme();
    const best = PortalSDK.getHighScore();

    this.badgeBg = this.add.graphics().setDepth(4);
    this.bestText = this.add
      .text(0, 0, `BEST  ${best.toLocaleString()}`, {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#ffd166'
      })
      .setOrigin(0.5)
      .setDepth(5);

    const words: Array<{ text: string; word: 'left' | 'right'; color: string }> = [
      { text: 'PULSE', word: 'left', color: theme.primaryHex },
      { text: 'TETHER', word: 'right', color: theme.chargeHex }
    ];
    for (const entry of words) {
      for (let i = 0; i < entry.text.length; i++) {
        const ch = entry.text[i];
        const letterText = this.add
          .text(0, 0, ch, {
            fontFamily: 'system-ui, -apple-system, sans-serif',
            fontSize: '58px',
            fontStyle: '900',
            color: entry.color
          })
          .setOrigin(0.5)
          .setShadow(0, 0, entry.color, 10, true, true)
          .setDepth(10);

        this.titleLetters.push({
          char: ch,
          word: entry.word,
          text: letterText,
          baseX: 0,
          baseY: 0,
          halfW: 16,
          halfH: 24,
          phaseOffset: this.titleLetters.length * 0.48,
          respawnTimer: 0,
          popScale: 1
        });
      }
    }

    this.subtitleText = this.add
      .text(0, 0, 'DUAL-CORE MAGNETIC SLINGSHOT', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#cbd5e1',
        letterSpacing: 4
      })
      .setOrigin(0.5)
      .setDepth(5);

    this.dragHintText = this.add
      .text(0, 0, 'DRAG OR WIPE CORES TO SLICE TITLE & BUTTONS', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#94a3b8',
        letterSpacing: 1.5
      })
      .setOrigin(0.5)
      .setDepth(5);

    this.flankHintText = this.add
      .text(0, 0, 'DRAG CORES', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#94a3b8',
        letterSpacing: 1.5
      })
      .setOrigin(0.5)
      .setDepth(5)
      .setVisible(false);
  }

  private createOnboardingDemo(): void {
    this.demoPanelBg = this.add.graphics().setDepth(2);
    this.demoGraphics = this.add.graphics().setDepth(3);

    const activeTheme = PortalSDK.getActiveTheme();
    this.demoCoreA = this.add.image(0, 0, activeTheme.coreTexture).setScale(0.62).setDepth(4);
    this.demoCoreB = this.add.image(0, 0, activeTheme.coreTexture).setScale(0.62).setDepth(4);

    for (const title of ['1. STEER', '2. HOLD', '3. SLICE']) {
      const stepTxt = this.add
        .text(0, 0, title, {
          fontFamily: 'system-ui, -apple-system, sans-serif',
          fontSize: '10px',
          fontStyle: 'bold',
          color: '#94a3b8',
          letterSpacing: 1.2
        })
        .setOrigin(0.5)
        .setDepth(4);
      this.demoStepLabels.push(stepTxt);
    }

    this.demoActionLabel = this.add
      .text(0, 0, '', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '10px',
        fontStyle: '900',
        color: '#ffffff',
        letterSpacing: 1
      })
      .setOrigin(0.5)
      .setDepth(5)
      .setVisible(false);

    this.demoCaptionLabel = this.add
      .text(0, 0, 'MOVE CURSOR / FINGER TO STEER YOUR CORES', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#cbd5e1',
        letterSpacing: 1.2
      })
      .setOrigin(0.5)
      .setDepth(4);
  }

  private createSkinSelector(): void {
    SKIN_ORDER.forEach((skinId, idx) => {
      const theme = SKIN_THEMES[skinId];

      const bg = this.add.graphics().setDepth(5);
      const coreSprite = this.add.image(0, 0, theme.coreTexture).setScale(0.78).setDepth(6);

      const nameText = this.add
        .text(0, 0, theme.name.toUpperCase(), {
          fontFamily: 'system-ui, -apple-system, sans-serif',
          fontSize: '13px',
          fontStyle: 'bold',
          color: '#f8fafc'
        })
        .setOrigin(0.5, 0.5)
        .setDepth(6);

      const statusText = this.add
        .text(0, 0, '', {
          fontFamily: 'system-ui, -apple-system, sans-serif',
          fontSize: '11px',
          fontStyle: 'bold',
          color: '#00f5d4'
        })
        .setOrigin(0.5, 0.5)
        .setDepth(6);

      this.skinCards.push({
        id: skinId,
        bg,
        coreSprite,
        nameText,
        statusText,
        cardX: 0,
        cardY: 0,
        cardW: 216,
        cardH: 120,
        swatchX: 0,
        swatchY: 0,
        floatOffsetY: idx * 1.4,
        punchScale: 1,
        sliceCooldown: 0
      });
    });
  }

  private async handleSkinClick(skinId: SkinId): Promise<void> {
    if (PortalSDK.isAdInProgress()) return;

    if (PortalSDK.isSkinUnlocked(skinId)) {
      PortalSDK.setSelectedSkin(skinId);
      SoundFX.playUI('click');
      this.refreshThemeVisuals();
      return;
    }

    SoundFX.playUI('click');
    const theme = SKIN_THEMES[skinId];
    const granted = await PortalSDK.showRewardedAd('unlock_skin', `UNLOCK ${theme.name.toUpperCase()}`);
    if (!granted || !this.scene.isActive()) return;

    PortalSDK.unlockSkin(skinId);
    PortalSDK.setSelectedSkin(skinId);
    SoundFX.playUI('unlock');
    this.refreshThemeVisuals();
  }

  private createModeSelector(): void {
    const modeDefs: Array<{ mode: GameMode; label: string; colorNum: number; colorHex: string }> = [
      { mode: 'classic', label: 'ENDLESS', colorNum: 0x00f5d4, colorHex: '#00f5d4' },
      { mode: 'zen', label: 'ZEN FLOW', colorNum: 0x38ef7d, colorHex: '#38ef7d' },
      { mode: 'daily', label: 'DAILY 90s', colorNum: 0xffd166, colorHex: '#ffd166' }
    ];

    for (const def of modeDefs) {
      const bg = this.add.graphics().setDepth(5);
      const text = this.add
        .text(0, 0, def.label, {
          fontFamily: 'system-ui, -apple-system, sans-serif',
          fontSize: '13px',
          fontStyle: '900',
          color: '#e2e8f0',
          letterSpacing: 1
        })
        .setOrigin(0.5)
        .setDepth(6);

      this.modeTabs.push({
        mode: def.mode,
        label: def.label,
        colorNum: def.colorNum,
        colorHex: def.colorHex,
        bg,
        text,
        x: 0,
        y: 0,
        w: 120,
        h: 34,
        sliceCooldown: 0,
        punchScale: 1
      });
    }

    this.modeDescBg = this.add.graphics().setDepth(5);
    this.modeDescText = this.add
      .text(0, 0, '', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#94a3b8'
      })
      .setOrigin(0.5)
      .setDepth(6);
  }

  private drawModeTab(tab: ModeTabRef, activeMode: GameMode): void {
    const selected = tab.mode === activeMode;
    const sw = tab.w * tab.punchScale;
    const sh = tab.h * tab.punchScale;
    const col = tab.mode === 'classic' ? PortalSDK.getActiveTheme().primaryNum : tab.colorNum;
    const hex = tab.mode === 'classic' ? PortalSDK.getActiveTheme().primaryHex : tab.colorHex;
    const left = tab.x - sw * 0.5;
    const top = tab.y - sh * 0.5;

    tab.bg.clear();
    this.drawChamferPanel(
      tab.bg,
      left,
      top,
      sw,
      sh,
      7,
      selected ? 0x101c38 : 0x091124,
      selected ? 0.96 : 0.88,
      selected ? col : 0x2c3b59,
      selected ? 1 : 0.82,
      selected ? 1.9 : 1.1,
      selected ? 0.14 : 0.05,
      selected ? 0.25 : 0.06,
      selected ? 0.2 : 0
    );
    if (selected) {
      const barW = Math.max(16, sw * 0.42);
      tab.bg.fillStyle(col, 0.95);
      tab.bg.fillRect(tab.x - barW * 0.5, top + sh - 3.5, barW, 2);
    }
    tab.text
      .setPosition(tab.x, tab.y - (selected ? 0.5 : 0))
      .setScale(tab.punchScale)
      .setColor(selected ? hex : '#94a3b8');
  }

  private drawModeDescPill(): void {
    if (!this.modeDescBg || !this.modeDescText) return;
    this.modeDescBg.clear();
    const w = this.modeDescText.width;
    if (w <= 0) return;

    const mode = PortalSDK.getSelectedMode();
    const accent =
      mode === 'zen'
        ? 0x38ef7d
        : mode === 'daily'
          ? Phaser.Display.Color.HexStringToColor(PortalSDK.getDailyConfig().mutatorHex).color
          : PortalSDK.getActiveTheme().primaryNum;
    const pillW = w + 38;
    const pillH = 22;
    this.drawChamferPanel(
      this.modeDescBg,
      this.modeDescText.x - pillW * 0.5,
      this.modeDescText.y - pillH * 0.5,
      pillW,
      pillH,
      7,
      0x070d1e,
      0.88,
      accent,
      0.55,
      1,
      0.06,
      0,
      0.08
    );
  }

  private refreshModeVisuals(): void {
    const mode = PortalSDK.getSelectedMode();
    for (const tab of this.modeTabs) {
      this.drawModeTab(tab, mode);
    }

    if (mode === 'zen') {
      this.modeDescText
        .setText('NO DAMAGE  •  NO GAME OVER  •  LAYERED AMBIENT SYNTH')
        .setColor('#38ef7d');
      this.playBtnLabel.setText('ENTER ZEN');
    } else if (mode === 'daily') {
      const daily = PortalSDK.getDailyConfig();
      const dailyBest = PortalSDK.getDailyBest(daily.dateKey);
      this.modeDescText
        .setText(`DAILY SEED (${daily.dateKey}): ${daily.mutatorTitle}  •  BEST ${dailyBest.toLocaleString()}`)
        .setColor(daily.mutatorHex);
      this.playBtnLabel.setText('PLAY DAILY');
    } else {
      this.modeDescText
        .setText('ENDLESS WAVES  •  PACIFIST SWARMS  •  AUTO BOOSTS')
        .setColor('#cbd5e1');
      this.playBtnLabel.setText('PLAY');
    }

    this.drawModeDescPill();
  }

  private createPlayButton(): void {
    this.playBtnBg = this.add.graphics().setDepth(7);
    this.playBtnLabel = this.add
      .text(0, 0, 'PLAY', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '28px',
        fontStyle: '900',
        color: '#ffffff',
        letterSpacing: 6
      })
      .setOrigin(0.5)
      .setDepth(8);

    this.events.on('theme_changed', () => {
      this.drawPlayButton();
    });
  }

  private drawPlayButton(dy = this.playFloatY): void {
    if (this.playShattered) {
      this.playBtnBg.clear();
      return;
    }
    const theme = PortalSDK.getActiveTheme();
    const { x, y, w, h } = this.playRect;
    const drawY = y + dy;
    const left = x - w * 0.5;
    const top = drawY - h * 0.5;
    const fillAlpha = this.playPressed ? 0.4 : this.playHovered ? 0.3 : 0.2;

    this.playBtnBg.clear();
    this.drawChamferPanel(
      this.playBtnBg,
      left,
      top,
      w,
      h,
      11,
      0x071326,
      0.95,
      theme.primaryNum,
      0,
      1
    );
    this.drawChamferPanel(
      this.playBtnBg,
      left,
      top,
      w,
      h,
      11,
      theme.primaryNum,
      fillAlpha,
      theme.primaryNum,
      1,
      2.4,
      this.playHovered ? 0.28 : 0.16,
      0.42,
      this.playHovered ? 0.32 : 0.22
    );

    // Side anchor caps & interior chevrons pointing inward
    this.playBtnBg.fillStyle(theme.primaryNum, 0.9);
    this.playBtnBg.fillRect(left - 2, drawY - h * 0.24, 3, h * 0.48);
    this.playBtnBg.fillRect(left + w - 1, drawY - h * 0.24, 3, h * 0.48);
    this.drawChevrons(this.playBtnBg, x - w * 0.5 + 18, drawY, -1, 1, 6, 5, 0xffffff, this.playHovered ? 0.95 : 0.65);
    this.drawChevrons(this.playBtnBg, x + w * 0.5 - 18, drawY, 1, 1, 6, 5, 0xffffff, this.playHovered ? 0.95 : 0.65);

    this.playBtnLabel.setPosition(x, drawY);
  }

  private createMuteButton(): void {
    this.muteBtnBg = this.add.graphics().setDepth(7);
    this.muteBtnText = this.add
      .text(0, 0, '', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#e2e8f0'
      })
      .setOrigin(0.5)
      .setDepth(8);

    this.guideBtnBg = this.add.graphics().setDepth(7);
    this.guideBtnText = this.add
      .text(0, 0, '?', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '15px',
        fontStyle: '900',
        color: '#38bdf8'
      })
      .setOrigin(0.5)
      .setDepth(8);
  }

  private createInteractiveTether(): void {
    const activeTheme = PortalSDK.getActiveTheme();
    this.menuTetherGraphics = this.add.graphics().setDepth(19);
    this.menuCoreA = this.add.image(0, 0, activeTheme.coreTexture).setScale(0.76).setDepth(20);
    this.menuCoreB = this.add.image(0, 0, activeTheme.coreTexture).setScale(0.76).setDepth(20);
  }

  private placeMenuCoresAtIdle(): void {
    const idle = this.getIdleCorePositions();
    this.menuAx = idle.ax;
    this.menuAy = idle.ay;
    this.menuBx = idle.bx;
    this.menuBy = idle.by;
    this.prevMenuAx = idle.ax;
    this.prevMenuAy = idle.ay;
    this.prevMenuBx = idle.bx;
    this.prevMenuBy = idle.by;
    this.menuAvx = 0;
    this.menuAvy = 0;
    this.menuBvx = 0;
    this.menuBvy = 0;
    this.menuCoreTrail = [];
    this.menuCoreA.setPosition(idle.ax, idle.ay);
    this.menuCoreB.setPosition(idle.bx, idle.by);
  }

  private getFlankAnchor(): { show: boolean; x: number; y: number } {
    const w = this.scale.width / this.viewZoom;
    if (w >= 860 && this.demoBox.x >= 110) {
      return {
        show: true,
        x: Math.max(54, this.demoBox.x - Math.min(108, this.demoBox.x * 0.44)),
        y: this.demoBox.y + this.demoBox.h * 0.48
      };
    }
    return { show: false, x: 0, y: 0 };
  }

  private getIdleCorePositions(): { ax: number; ay: number; bx: number; by: number } {
    const flank = this.getFlankAnchor();
    if (flank.show) {
      return { ax: flank.x - 24, ay: flank.y - 28, bx: flank.x + 24, by: flank.y + 28 };
    }
    const { x: px, y: py, w: pw } = this.playRect;
    const leftX = Math.max(24, (px - pw * 0.5) * 0.5);
    return { ax: leftX, ay: py - 18, bx: leftX, by: py + 18 };
  }

  private setupMenuPointerControls(): void {
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      SoundFX.unlock();
      if (this.launchingRun || PortalSDK.isAdInProgress()) return;

      const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      this.pointerWorldX = world.x;
      this.pointerWorldY = world.y;
      this.activePointerId = pointer.id;
      this.isPointerDown = true;
      this.dragDistance = 0;
      this.downTarget = this.getHitTargetAt(world.x, world.y);
      this.menuDragActive = this.downTarget === null;

      const dA = Math.hypot(world.x - this.menuAx, world.y - this.menuAy);
      const dB = Math.hypot(world.x - this.menuBx, world.y - this.menuBy);
      this.dragLead = dA <= dB ? 'A' : 'B';
      this.menuSummonProtected = Math.min(dA, dB) > 120;

      if (this.downTarget?.kind === 'play') {
        this.playPressed = true;
        this.drawPlayButton();
      }
      if (this.menuDragActive) {
        this.menuIdleReturnTimer = 0;
        this.input.setDefaultCursor('grabbing');
      }
    });

    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      const hoveredTarget = this.getHitTargetAt(world.x, world.y);
      const wasHovered = this.playHovered;
      this.playHovered = hoveredTarget?.kind === 'play';
      if (wasHovered !== this.playHovered) {
        this.drawPlayButton();
        if (!this.playShattered) {
          this.playBtnLabel.setScale(this.playHovered ? 1.04 : 1);
        }
      }

      if (!this.isPointerDown || pointer.id !== this.activePointerId) {
        this.input.setDefaultCursor(hoveredTarget ? 'pointer' : 'grab');
        return;
      }

      this.dragDistance += Math.hypot(world.x - this.pointerWorldX, world.y - this.pointerWorldY);
      this.pointerWorldX = world.x;
      this.pointerWorldY = world.y;

      if (!this.menuDragActive && this.dragDistance >= 10) {
        this.menuDragActive = true;
        this.menuIdleReturnTimer = 0;
        if (this.playPressed) {
          this.playPressed = false;
          this.drawPlayButton();
        }
      }
      this.input.setDefaultCursor(this.menuDragActive ? 'grabbing' : hoveredTarget ? 'pointer' : 'grab');
    });

    const onPointerRelease = (pointer: Phaser.Input.Pointer): void => {
      if (!this.isPointerDown || pointer.id !== this.activePointerId) return;
      const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);

      const wasClick = !this.menuDragActive && this.dragDistance < 14;
      const targetAtUp = wasClick ? this.getHitTargetAt(world.x, world.y) : null;

      this.playPressed = false;
      this.drawPlayButton();

      if (wasClick && this.downTarget && targetAtUp && this.sameTarget(this.downTarget, targetAtUp)) {
        if (this.downTarget.kind === 'play') {
          this.triggerPlayAction(false);
        } else if (this.downTarget.kind === 'mute') {
          SoundFX.toggleMute();
          this.mutePunchScale = 1.15;
          this.drawMuteButton();
        } else if (this.downTarget.kind === 'guide') {
          this.startRun(true);
        } else if (this.downTarget.kind === 'skin') {
          void this.handleSkinClick(this.downTarget.skinId);
        } else if (this.downTarget.kind === 'mode') {
          PortalSDK.setSelectedMode(this.downTarget.mode);
          SoundFX.playUI('click');
          this.refreshModeVisuals();
        }
      } else if (this.menuDragActive) {
        // Magnetic whip snap upon releasing a menu drag
        this.menuSnapTimer = 0.28;
        this.menuIdleReturnTimer = 1.9;
        const speedLead = Math.hypot(this.menuAvx, this.menuAvy);
        if (speedLead > 60) {
          SoundFX.playSnap(0.45);
        }
      }

      this.isPointerDown = false;
      this.menuDragActive = false;
      this.downTarget = null;
      const hoverAfter = this.getHitTargetAt(world.x, world.y);
      this.input.setDefaultCursor(hoverAfter ? 'pointer' : 'grab');
    };

    this.input.on('pointerup', onPointerRelease);
    this.input.on('pointerupoutside', onPointerRelease);
  }

  private sameTarget(a: MenuHitTarget, b: MenuHitTarget): boolean {
    if (a.kind !== b.kind) return false;
    if (a.kind === 'skin' && b.kind === 'skin') return a.skinId === b.skinId;
    if (a.kind === 'mode' && b.kind === 'mode') return a.mode === b.mode;
    return true;
  }

  private getHitTargetAt(x: number, y: number): MenuHitTarget | null {
    if (!this.playShattered) {
      const py = this.playRect.y + this.playFloatY;
      if (
        Math.abs(x - this.playRect.x) <= this.playRect.w * 0.5 &&
        Math.abs(y - py) <= this.playRect.h * 0.5
      ) {
        return { kind: 'play' };
      }
    }

    const my = this.muteRect.y + this.muteFloatY;
    if (
      Math.abs(x - this.muteRect.x) <= this.muteRect.w * 0.5 &&
      Math.abs(y - my) <= this.muteRect.h * 0.5
    ) {
      return { kind: 'mute' };
    }

    if (
      Math.abs(x - this.guideRect.x) <= this.guideRect.w * 0.5 &&
      Math.abs(y - (this.guideRect.y + this.muteFloatY)) <= this.guideRect.h * 0.5
    ) {
      return { kind: 'guide' };
    }

    for (const tab of this.modeTabs) {
      if (
        Math.abs(x - tab.x) <= tab.w * 0.5 &&
        Math.abs(y - tab.y) <= tab.h * 0.5
      ) {
        return { kind: 'mode', mode: tab.mode };
      }
    }

    for (const card of this.skinCards) {
      const cy = card.cardY + card.floatOffsetY;
      if (x >= card.cardX && x <= card.cardX + card.cardW && y >= cy && y <= cy + card.cardH) {
        return { kind: 'skin', skinId: card.id };
      }
    }

    return null;
  }

  private getChamferPoints(x: number, y: number, w: number, h: number, c: number): Array<{ x: number; y: number }> {
    const cut = Math.max(2, Math.min(c, w * 0.35, h * 0.45));
    return [
      { x: x + cut, y },
      { x: x + w - cut, y },
      { x: x + w, y: y + cut },
      { x: x + w, y: y + h - cut },
      { x: x + w - cut, y: y + h },
      { x: x + cut, y: y + h },
      { x, y: y + h - cut },
      { x, y: y + cut }
    ];
  }

  private drawChamferPanel(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    w: number,
    h: number,
    cut: number,
    fillColor: number,
    fillAlpha: number,
    borderColor: number,
    borderAlpha: number,
    borderWidth: number,
    sheenAlpha = 0.08,
    innerBorderAlpha = 0,
    glowAlpha = 0
  ): void {
    const pts = this.getChamferPoints(x, y, w, h, cut);
    if (fillAlpha > 0) {
      g.fillStyle(fillColor, fillAlpha);
      g.fillPoints(pts, true);
    }
    if (glowAlpha > 0) {
      g.lineStyle(borderWidth + 5, borderColor, glowAlpha);
      g.strokePoints(pts, true, true);
    }
    if (sheenAlpha > 0 && w > cut * 2 + 8) {
      g.lineStyle(1, 0xffffff, sheenAlpha);
      g.beginPath();
      g.moveTo(x + cut + 4, y + 1.5);
      g.lineTo(x + w - cut - 4, y + 1.5);
      g.strokePath();
    }
    if (innerBorderAlpha > 0 && w > 14 && h > 14) {
      const inset = 3.5;
      const innerPts = this.getChamferPoints(
        x + inset,
        y + inset,
        w - inset * 2,
        h - inset * 2,
        Math.max(2, cut - 2)
      );
      g.lineStyle(1, borderColor, innerBorderAlpha);
      g.strokePoints(innerPts, true, true);
    }
    g.lineStyle(borderWidth, borderColor, borderAlpha);
    g.strokePoints(pts, true, true);
  }

  private drawChevrons(
    g: Phaser.GameObjects.Graphics,
    startX: number,
    cy: number,
    dir: -1 | 1,
    count: number,
    spacing: number,
    halfSize: number,
    color: number,
    baseAlpha: number,
    stepDir: -1 | 1 = dir
  ): void {
    for (let i = 0; i < count; i++) {
      const tipX = startX + stepDir * i * spacing;
      const wingX = tipX - dir * halfSize * 0.9;
      const alpha = baseAlpha * (1 - (i / Math.max(count, 1)) * 0.65);
      g.lineStyle(1.6, color, alpha);
      g.beginPath();
      g.moveTo(wingX, cy - halfSize);
      g.lineTo(tipX, cy);
      g.lineTo(wingX, cy + halfSize);
      g.strokePath();
    }
  }

  private drawMuteButton(dy = this.muteFloatY): void {
    const muted = SoundFX.isMuted();
    const { x, y, w, h } = this.muteRect;
    const sw = w * this.mutePunchScale;
    const sh = h * this.mutePunchScale;
    const drawY = y + dy;
    const left = x - sw * 0.5;
    const top = drawY - sh * 0.5;
    const dotCol = muted ? 0xff4d6d : 0x00f5d4;

    this.muteBtnBg.clear();
    this.drawChamferPanel(
      this.muteBtnBg,
      left,
      top,
      sw,
      sh,
      8,
      0x0a1124,
      0.92,
      dotCol,
      0.88,
      1.4,
      0.1,
      0.18,
      0.14
    );
    const dotX = left + 16 * this.mutePunchScale;
    this.muteBtnBg.fillStyle(dotCol, 0.25);
    this.muteBtnBg.fillCircle(dotX, drawY, 6 * this.mutePunchScale);
    this.muteBtnBg.fillStyle(dotCol, 1);
    this.muteBtnBg.fillCircle(dotX, drawY, 3 * this.mutePunchScale);

    this.muteBtnText.setPosition(x + 7 * this.mutePunchScale, drawY).setScale(this.mutePunchScale);
    this.muteBtnText.setText(muted ? 'AUDIO: OFF' : 'AUDIO: ON');
    this.muteBtnText.setColor(muted ? '#ff8fa3' : '#00f5d4');

    const { x: gx, y: gy, w: gw, h: gh } = this.guideRect;
    const theme = PortalSDK.getActiveTheme();
    this.guideBtnBg.clear();
    this.drawChamferPanel(
      this.guideBtnBg,
      gx - gw * 0.5,
      gy + dy - gh * 0.5,
      gw,
      gh,
      7,
      0x0a1124,
      0.92,
      theme.primaryNum,
      0.78,
      1.3,
      0.1,
      0.16,
      0.12
    );
    this.guideBtnText.setPosition(gx, gy + dy).setColor(theme.primaryHex);
  }

  private layoutScene(): void {
    const zoom = this.viewZoom;
    const w = this.scale.width / zoom;
    const h = this.scale.height / zoom;

    this.cameras.main.setZoom(zoom);
    this.cameras.main.centerOn(w * 0.5, h * 0.5);

    const cx = w * 0.5;
    const pad = Phaser.Math.Clamp(Math.round(w * 0.03), 14, 28);
    const topY = Phaser.Math.Clamp(Math.round(h * 0.022), 12, 20);
    const pillH = w < 560 ? 32 : 34;

    // Top-left BEST chamfered HUD badge
    const badgeW = Phaser.Math.Clamp(Math.round(w * 0.34), 132, 192);
    this.badgeBg.clear();
    this.drawChamferPanel(this.badgeBg, pad, topY, badgeW, pillH, 8, 0x091022, 0.94, 0xffd166, 0.85, 1.4, 0.14, 0.26, 0.16);
    // Top-left diagonal corner cap highlight
    this.badgeBg.lineStyle(2.5, 0xffe8a3, 0.9);
    this.badgeBg.beginPath();
    this.badgeBg.moveTo(pad, topY + 12);
    this.badgeBg.lineTo(pad, topY + 8);
    this.badgeBg.lineTo(pad + 8, topY);
    this.badgeBg.lineTo(pad + 22, topY);
    this.badgeBg.strokePath();

    const iconX = pad + 18;
    const iconY = topY + pillH * 0.5;
    this.badgeBg.fillStyle(0xffd166, 0.16);
    this.badgeBg.fillCircle(iconX, iconY, 8);
    this.badgeBg.lineStyle(1.1, 0xffd166, 0.72);
    this.badgeBg.strokeCircle(iconX, iconY, 8);
    this.badgeBg.fillStyle(0xffe8a3, 1);
    this.badgeBg.fillPoints(
      [
        { x: iconX, y: iconY - 4.5 },
        { x: iconX + 1.4, y: iconY - 1.4 },
        { x: iconX + 4.5, y: iconY },
        { x: iconX + 1.4, y: iconY + 1.4 },
        { x: iconX, y: iconY + 4.5 },
        { x: iconX - 1.4, y: iconY + 1.4 },
        { x: iconX - 4.5, y: iconY },
        { x: iconX - 1.4, y: iconY - 1.4 }
      ],
      true
    );

    this.bestText.setPosition(pad + badgeW * 0.5 + 8, iconY);
    this.bestText.setFontSize(w < 520 ? '12px' : w < 720 ? '14px' : '16px');

    // Top-right AUDIO + Practice Guide '?' chamfered toggles
    const muteW = Phaser.Math.Clamp(Math.round(w * 0.3), 114, 148);
    this.muteRect = { x: w - pad - muteW * 0.5, y: topY + pillH * 0.5, w: muteW, h: pillH };
    this.guideRect = {
      x: this.muteRect.x - muteW * 0.5 - 8 - pillH * 0.5,
      y: topY + pillH * 0.5,
      w: pillH,
      h: pillH
    };
    this.muteBtnText.setFontSize(w < 520 ? '11px' : '12.5px');
    this.guideBtnText.setFontSize(w < 520 ? '13px' : '15px');
    this.drawMuteButton();

    // Sliceable individual Title Letters + Subtitle + Drag Hint
    const titleSize = Math.round(Phaser.Math.Clamp(Math.min(w * 0.088, h * 0.082), 28, 52));
    const titleY = topY + pillH + (h < 680 ? 20 : 28);
    this.titleCenterY = titleY;

    const letterTrack = Math.max(1, Math.round(titleSize * 0.04));
    const wordGap = Math.max(14, Math.round(titleSize * 0.44));

    const leftLetters = this.titleLetters.filter((l) => l.word === 'left');
    const rightLetters = this.titleLetters.filter((l) => l.word === 'right');

    const measureWord = (arr: TitleLetter[]): number => {
      let sum = 0;
      arr.forEach((l, i) => {
        l.text.setFontSize(`${titleSize}px`);
        l.halfW = Math.max(10, l.text.width * 0.5);
        l.halfH = Math.max(14, l.text.height * 0.5);
        sum += l.text.width + (i < arr.length - 1 ? letterTrack : 0);
      });
      return sum;
    };

    const leftW = measureWord(leftLetters);
    const rightW = measureWord(rightLetters);
    const totalTitleW = leftW + wordGap + rightW;

    let cursorX = cx - totalTitleW * 0.5;
    this.titleSpanLeft = cursorX;
    for (const l of leftLetters) {
      l.baseX = cursorX + l.halfW;
      l.baseY = titleY;
      l.text.setPosition(l.baseX, l.baseY);
      cursorX += l.text.width + letterTrack;
    }
    cursorX = cx - totalTitleW * 0.5 + leftW + wordGap;
    for (const l of rightLetters) {
      l.baseX = cursorX + l.halfW;
      l.baseY = titleY;
      l.text.setPosition(l.baseX, l.baseY);
      cursorX += l.text.width + letterTrack;
    }
    this.titleSpanRight = cx + totalTitleW * 0.5;

    const subSize = Math.round(Phaser.Math.Clamp(w * 0.024, 10, 13));
    const subY = titleY + Math.round(titleSize * 0.66);
    this.subtitleText.setPosition(cx, subY).setFontSize(`${subSize}px`);
    this.subtitleText.setLetterSpacing(w < 520 ? 2 : 4);

    const hintSize = Math.round(Phaser.Math.Clamp(w * 0.02, 9, 11));
    const hintY = subY + Math.round(subSize * 1.4);
    this.dragHintText.setPosition(cx, hintY).setFontSize(`${hintSize}px`);

    // Bottom PLAY button + Mode Switcher Strip right above PLAY
    const bottomPad = Phaser.Math.Clamp(Math.round(h * 0.024), 14, 20);
    const playH = Math.round(Phaser.Math.Clamp(h * 0.072, 40, 46));
    const playW = Math.round(Phaser.Math.Clamp(w * 0.52, 200, 272));
    const playY = h - bottomPad - playH * 0.5;
    this.playRect = { x: cx, y: playY, w: playW, h: playH };
    this.playBtnLabel
      .setPosition(cx, playY)
      .setFontSize(`${Math.round(Phaser.Math.Clamp(playH * 0.42, 16, 21))}px`);
    this.drawPlayButton();

    const modeH = w < 560 ? 27 : 29;
    const modeGap = w < 520 ? 10 : 16;
    const modeW = Math.round(Phaser.Math.Clamp((Math.min(500, w - pad * 2) - modeGap * 2) / 3, 86, 136));
    const modeDescY = playY - playH * 0.5 - (h < 660 ? 34 : 38);
    const modeY = modeDescY - (h < 660 ? 38 : 42);
    const totalModesW = modeW * 3 + modeGap * 2;
    const modeStartX = cx - totalModesW * 0.5;

    this.modeTabs.forEach((tab, idx) => {
      tab.w = modeW;
      tab.h = modeH;
      tab.x = modeStartX + modeW * 0.5 + idx * (modeW + modeGap);
      tab.y = modeY;
      tab.text.setFontSize(w < 520 ? '10.5px' : '12px');
    });
    this.modeDescText
      .setPosition(cx, modeDescY)
      .setFontSize(w < 520 ? '9.5px' : '10.5px');
    this.drawModeDescPill();

    // Vertical budget between drag hint and Mode Switcher
    const contentTop = hintY + (h < 660 ? 16 : 20);
    const contentBottom = modeY - modeH * 0.5 - (h < 660 ? 16 : 20);
    const availH = Math.max(120, contentBottom - contentTop);

    const stacked = w < 680;
    let demoW: number;
    let demoH: number;
    let demoY: number;

    if (!stacked) {
      const cardGap = Math.round(Phaser.Math.Clamp(w * 0.02, 14, 20));
      const cardW = Math.min(188, Math.floor((w - pad * 2 - cardGap * 2) / 3));
      const cardH = Math.round(Phaser.Math.Clamp(availH * 0.27, 74, 86));
      const betweenGap = Math.round(Phaser.Math.Clamp(availH * 0.068, 16, 24));

      demoW = Math.min(560, w - pad * 2);
      demoH = Math.round(Phaser.Math.Clamp(availH - cardH - betweenGap, 102, 168));

      const totalBlockH = demoH + betweenGap + cardH;
      const blockTop = contentTop + Math.max(0, (availH - totalBlockH) * 0.48);
      demoY = blockTop;

      const totalRowW = cardW * 3 + cardGap * 2;
      const startX = (w - totalRowW) * 0.5;
      const cardY = demoY + demoH + betweenGap;
      const compactCard = cardW < 180;

      this.skinCards.forEach((card, idx) => {
        const cardX = startX + idx * (cardW + cardGap);
        card.cardX = cardX;
        card.cardY = cardY;
        card.cardW = cardW;
        card.cardH = cardH;

        const coreX = cardX + (compactCard ? 32 : 36);
        const rightZoneLeft = cardX + (compactCard ? 58 : 66);
        const contentCx = Math.round((rightZoneLeft + cardX + cardW - 10) * 0.5);
        card.coreSprite.setPosition(coreX, cardY + cardH * 0.5).setScale(compactCard ? 0.55 : 0.64);
        card.nameText
          .setPosition(contentCx, cardY + cardH * 0.26)
          .setFontSize(compactCard ? '11px' : '12.5px');
        card.swatchX = contentCx;
        card.swatchY = Math.round(cardY + cardH * 0.45);
        card.statusText
          .setPosition(contentCx, cardY + cardH * 0.72)
          .setFontSize(compactCard ? '10px' : '10.5px');
      });
    } else {
      const cardW = Math.min(440, w - pad * 2);
      const cardGap = Math.round(Phaser.Math.Clamp(availH * 0.02, 8, 12));
      const cardH = Math.round(Phaser.Math.Clamp((availH * 0.52 - cardGap * 2) / 3, 50, 74));
      const skinBlockH = cardH * 3 + cardGap * 2;
      const betweenGap = Math.round(Phaser.Math.Clamp(availH * 0.04, 10, 18));

      demoW = Math.min(520, w - pad * 2);
      demoH = Math.round(Phaser.Math.Clamp(availH - skinBlockH - betweenGap, 92, 168));

      const totalBlockH = demoH + betweenGap + skinBlockH;
      const blockTop = contentTop + Math.max(0, (availH - totalBlockH) * 0.45);
      demoY = blockTop;

      const cardX = cx - cardW * 0.5;
      const startY = demoY + demoH + betweenGap;

      this.skinCards.forEach((card, idx) => {
        const cardY = startY + idx * (cardH + cardGap);
        card.cardX = cardX;
        card.cardY = cardY;
        card.cardW = cardW;
        card.cardH = cardH;

        const coreScale = Phaser.Math.Clamp((cardH / 80) * 0.64, 0.46, 0.68);
        const coreX = cardX + Math.round(cardH * 0.52);
        const contentCx = Math.round((cardX + cardH + cardX + cardW - 12) * 0.5);

        card.coreSprite.setPosition(coreX, cardY + cardH * 0.5).setScale(coreScale);
        card.nameText
          .setPosition(contentCx, cardY + cardH * 0.27)
          .setFontSize(cardH < 60 ? '12px' : '13px');
        card.swatchX = contentCx;
        card.swatchY = Math.round(cardY + cardH * 0.46);
        card.statusText
          .setPosition(contentCx, cardY + cardH * 0.73)
          .setFontSize(cardH < 60 ? '10px' : '11px');
      });
    }

    this.demoBox = { x: cx - demoW * 0.5, y: demoY, w: demoW, h: demoH };
    const ds = Math.min(demoW / 600, demoH / 228);
    this.drawDemoPanel();

    const demoOx = this.demoBox.x + (demoW - 600 * ds) * 0.5;
    const demoOy = this.demoBox.y + (demoH - 228 * ds) * 0.5;
    const showDemoLabels = demoH >= 92;
    const labelFontSize = Math.max(8.5, Math.round(10 * ds));
    const stepXs = [120, 300, 480];
    this.demoStepLabels.forEach((stepTxt, idx) => {
      stepTxt
        .setPosition(demoOx + stepXs[idx] * ds, demoOy + 24 * ds)
        .setFontSize(`${Math.max(8, Math.round(9.5 * ds))}px`)
        .setVisible(showDemoLabels);
    });
    this.demoActionLabel.setFontSize(`${labelFontSize}px`);
    this.demoCaptionLabel
      .setPosition(demoOx + 300 * ds, demoOy + 203 * ds)
      .setFontSize(`${labelFontSize}px`)
      .setVisible(showDemoLabels);

    const flank = this.getFlankAnchor();
    if (flank.show) {
      this.flankHintText.setPosition(flank.x, flank.y + 62).setVisible(true);
    } else {
      this.flankHintText.setVisible(false);
    }
  }

  private drawDemoPanel(): void {
    const { x: dx0, y: dy0, w: demoW, h: demoH } = this.demoBox;
    const dx1 = dx0 + demoW;
    const dy1 = dy0 + demoH;
    const ds = Math.min(demoW / 600, demoH / 228);
    const demoTheme = PortalSDK.getActiveTheme();

    this.demoPanelBg.clear();
    this.drawChamferPanel(
      this.demoPanelBg,
      dx0,
      dy0,
      demoW,
      demoH,
      14,
      0x070e20,
      0.9,
      0x38bdf8,
      0.86,
      1.6,
      0.12,
      0.24,
      0.14
    );

    // Top-right corner wedge & L-bracket frame details on demo viewport
    this.demoPanelBg.fillStyle(demoTheme.primaryNum, 0.78);
    this.demoPanelBg.fillTriangle(dx1 - 12, dy0, dx1, dy0, dx1, dy0 + 12);
    this.demoPanelBg.lineStyle(1.6, 0x93c5fd, 0.7);
    this.demoPanelBg.beginPath();
    this.demoPanelBg.moveTo(dx0 - 2, dy0 + 18);
    this.demoPanelBg.lineTo(dx0 - 2, dy0 + 10);
    this.demoPanelBg.lineTo(dx0 + 10, dy0 - 2);
    this.demoPanelBg.lineTo(dx0 + 22, dy0 - 2);
    this.demoPanelBg.moveTo(dx0 - 2, dy1 - 18);
    this.demoPanelBg.lineTo(dx0 - 2, dy1 - 10);
    this.demoPanelBg.lineTo(dx0 + 10, dy1 + 2);
    this.demoPanelBg.lineTo(dx0 + 22, dy1 + 2);
    this.demoPanelBg.strokePath();

    // Subtle interior radar grid inset safely away from chamfered corners
    const gridStep = Math.max(18, 28 * ds);
    const gx0 = dx0 + 14;
    const gx1 = dx1 - 14;
    const gy0 = dy0 + 14;
    const gy1 = dy1 - 14;
    this.demoPanelBg.lineStyle(1, 0x1e3a5f, 0.3);
    for (let gx = gx0 + gridStep; gx < gx1; gx += gridStep) {
      this.demoPanelBg.beginPath();
      this.demoPanelBg.moveTo(gx, gy0);
      this.demoPanelBg.lineTo(gx, gy1);
      this.demoPanelBg.strokePath();
    }
    for (let gy = gy0 + gridStep; gy < gy1; gy += gridStep) {
      this.demoPanelBg.beginPath();
      this.demoPanelBg.moveTo(gx0, gy);
      this.demoPanelBg.lineTo(gx1, gy);
      this.demoPanelBg.strokePath();
    }

    // Subtle HUD micro-telemetry bars inside top-left and bottom-right of demo panel
    this.demoPanelBg.fillStyle(0x93c5fd, 0.28);
    for (let i = 0; i < 4; i++) {
      this.demoPanelBg.fillRect(dx0 + 18, dy0 + 16 + i * 5, 18 - i * 3, 2);
      this.demoPanelBg.fillRect(dx1 - 36 + i * 3, dy1 - 28 + i * 5, 18 - i * 3, 2);
    }
  }

  private drawSkinCard(card: SkinCardRef, activeId: SkinId): void {
    const theme = SKIN_THEMES[card.id];
    const unlocked = PortalSDK.isSkinUnlocked(card.id);
    const selected = card.id === activeId;
    const yOff = card.floatOffsetY;

    const w = card.cardW * card.punchScale;
    const h = card.cardH * card.punchScale;
    const x = card.cardX - (w - card.cardW) * 0.5;
    const y = card.cardY + yOff - (h - card.cardH) * 0.5;

    card.bg.clear();
    this.drawChamferPanel(
      card.bg,
      x,
      y,
      w,
      h,
      10,
      selected ? 0x0d1b36 : 0x081022,
      selected ? 0.96 : 0.9,
      selected ? theme.primaryNum : unlocked ? theme.primaryNum : 0x3b4863,
      selected ? 1 : unlocked ? 0.65 : 0.45,
      selected ? 2 : 1.3,
      selected ? 0.16 : 0.08,
      selected ? 0.24 : 0.08,
      selected ? 0.22 : 0.07
    );

    if (selected) {
      card.bg.fillStyle(theme.primaryNum, 0.26);
      card.bg.fillRect(x + 4, y + 10, 6, h - 20);
      card.bg.fillStyle(theme.primaryNum, 0.98);
      card.bg.fillRect(x + 5, y + 11, 3, h - 22);
    }

    const coreX = card.coreSprite.x;
    const coreY = card.cardY + card.cardH * 0.5 + yOff;
    const pedR = Phaser.Math.Clamp(h * 0.26, 14, 21);
    card.bg.fillStyle(theme.primaryNum, selected ? 0.16 : 0.08);
    card.bg.fillCircle(coreX, coreY, pedR);
    card.bg.lineStyle(1.2, theme.primaryNum, selected ? 0.55 : 0.24);
    card.bg.strokeCircle(coreX, coreY, pedR);
    card.bg.lineStyle(1, theme.primaryNum, selected ? 0.3 : 0.12);
    card.bg.strokeCircle(coreX, coreY, pedR * 0.7);

    const swatchW = card.cardW < 185 ? 28 : 34;
    const gap = 4;
    const totalSwatchW = swatchW * 2 + gap;
    const swLeft = card.swatchX - totalSwatchW * 0.5;
    card.bg.fillStyle(theme.primaryNum, 1);
    card.bg.fillRoundedRect(swLeft, card.swatchY + yOff - 2, swatchW, 4, 2);
    card.bg.fillStyle(theme.chargeNum, 1);
    card.bg.fillRoundedRect(swLeft + swatchW + gap, card.swatchY + yOff - 2, swatchW, 4, 2);

    const statusY = card.cardY + card.cardH * (card.cardW < 180 ? 0.72 : 0.72) + yOff;
    const pillW = Math.min(w * 0.52, card.cardW < 185 ? 72 : 84);
    const pillH = 17;
    if (selected) {
      // Micro corner brackets framing [ EQUIPPED ]
      const bx0 = card.swatchX - pillW * 0.5;
      const bx1 = card.swatchX + pillW * 0.5;
      const by0 = statusY - pillH * 0.5;
      const by1 = statusY + pillH * 0.5;
      const bl = 5;
      card.bg.lineStyle(1.3, theme.primaryNum, 0.85);
      card.bg.beginPath();
      card.bg.moveTo(bx0 + bl, by0);
      card.bg.lineTo(bx0, by0);
      card.bg.lineTo(bx0, by1);
      card.bg.lineTo(bx0 + bl, by1);
      card.bg.moveTo(bx1 - bl, by0);
      card.bg.lineTo(bx1, by0);
      card.bg.lineTo(bx1, by1);
      card.bg.lineTo(bx1 - bl, by1);
      card.bg.strokePath();
    } else {
      // Sleek mini chamfered [ SELECT ] pill button
      this.drawChamferPanel(
        card.bg,
        card.swatchX - pillW * 0.5,
        statusY - pillH * 0.5,
        pillW,
        pillH,
        4,
        0x0d182e,
        0.92,
        unlocked ? theme.primaryNum : 0xffd166,
        unlocked ? 0.55 : 0.65,
        1,
        0.12
      );
    }

    card.coreSprite.y = coreY;
    card.nameText.y = card.cardY + card.cardH * 0.26 + yOff;
    card.statusText.y = statusY;
  }

  private refreshThemeVisuals(): void {
    const activeId = PortalSDK.getSelectedSkin();
    const activeTheme = SKIN_THEMES[activeId];

    for (const letter of this.titleLetters) {
      const hex = letter.word === 'left' ? activeTheme.primaryHex : activeTheme.chargeHex;
      letter.text.setColor(hex);
      letter.text.setShadow(0, 0, hex, 10, true, true);
    }

    this.demoCoreA.setTexture(activeTheme.coreTexture);
    this.demoCoreB.setTexture(activeTheme.coreTexture);
    this.menuCoreA.setTexture(activeTheme.coreTexture);
    this.menuCoreB.setTexture(activeTheme.coreTexture);

    for (const card of this.skinCards) {
      const theme = SKIN_THEMES[card.id];
      const unlocked = PortalSDK.isSkinUnlocked(card.id);
      const selected = card.id === activeId;

      this.drawSkinCard(card, activeId);
      card.coreSprite.setAlpha(unlocked ? 1 : 0.45);

      if (selected) {
        card.statusText.setText('EQUIPPED');
        card.statusText.setColor(theme.primaryHex);
      } else if (unlocked) {
        card.statusText.setText('SELECT');
        card.statusText.setColor('#94a3b8');
      } else {
        card.statusText.setText('AD TO UNLOCK');
        card.statusText.setColor('#ffd166');
      }
    }

    this.demoLastPhase = '';
    this.playBtnLabel.setShadow(0, 0, activeTheme.primaryHex, 10, false, true);
    this.drawDemoPanel();
    this.refreshModeVisuals();
    this.events.emit('theme_changed');
  }

  private triggerPlayAction(sliced: boolean): void {
    if (this.launchingRun || PortalSDK.isAdInProgress()) return;
    this.launchingRun = true;
    SoundFX.unlock();

    if (!sliced) {
      this.startRun();
      return;
    }

    const theme = PortalSDK.getActiveTheme();
    const px = this.playRect.x;
    const py = this.playRect.y + this.playFloatY;
    this.playShattered = true;
    this.playBtnBg.clear();
    this.playBtnLabel.setVisible(false);
    SoundFX.playUpgradePick();

    this.menuShockwaves.push({
      x: px,
      y: py,
      radius: 28,
      maxRadius: 150,
      color: theme.primaryNum,
      life: 0.35,
      maxLife: 0.35
    });
    for (const dir of [-1, 1]) {
      this.menuHalves.push({
        x: px + dir * 24,
        y: py,
        vx: dir * 190,
        vy: dir * 85,
        angle: dir < 0 ? 0 : Math.PI,
        vAngle: dir * 5.2,
        alpha: 1,
        color: theme.primaryNum,
        size: 30
      });
    }
    this.spawnMenuBurst(px, py, theme.chargeNum, 28);
    this.spawnMenuPopup(px, py - 24, 'SLICE LAUNCH!', '#ffd166');

    this.time.delayedCall(220, () => {
      if (this.scene.isActive()) {
        this.startRun();
      }
    });
  }

  private startRun(forceTutorial = false): void {
    SoundFX.unlock();
    SoundFX.playUI('click');
    this.scene.start('GameScene', { mode: PortalSDK.getSelectedMode(), forceTutorial });
  }

  public update(_time: number, delta: number): void {
    const dt = Math.min(0.05, delta / 1000);
    const beat = SoundFX.getBeatState();
    this.gridScroll = (this.gridScroll + dt * 28) % 64;
    this.vfxPhase += dt;
    this.drawBackgroundGrid(beat.beatPulse, beat.dropPulse);

    if (this.muteSliceCooldown > 0) this.muteSliceCooldown = Math.max(0, this.muteSliceCooldown - dt);
    this.mutePunchScale = Phaser.Math.Linear(this.mutePunchScale, 1, 1 - Math.exp(-dt * 12));
    this.muteFloatY = Math.sin(this.vfxPhase * 2.5 + 0.9) * 2.6;
    this.playFloatY = Math.sin(this.vfxPhase * 2.2) * 3.4;

    if (!this.playShattered) {
      this.drawPlayButton();
    }
    this.drawMuteButton();

    const selectedSkin = PortalSDK.getSelectedSkin();
    this.skinCards.forEach((card, idx) => {
      card.coreSprite.rotation += dt * (card.id === selectedSkin ? 2.1 : 0.8);
      if (card.sliceCooldown > 0) card.sliceCooldown = Math.max(0, card.sliceCooldown - dt);
      card.punchScale = Phaser.Math.Linear(card.punchScale, 1, 1 - Math.exp(-dt * 12));
      card.floatOffsetY = Math.sin(this.vfxPhase * 2.1 + idx * 1.4) * 3.0;
      this.drawSkinCard(card, selectedSkin);
    });

    const activeMode = PortalSDK.getSelectedMode();
    for (const tab of this.modeTabs) {
      if (tab.sliceCooldown > 0) tab.sliceCooldown = Math.max(0, tab.sliceCooldown - dt);
      tab.punchScale = Phaser.Math.Linear(tab.punchScale, 1, 1 - Math.exp(-dt * 12));
      this.drawModeTab(tab, activeMode);
    }

    // Animate float & reform on sliceable title letters
    for (const letter of this.titleLetters) {
      if (letter.respawnTimer > 0) {
        letter.respawnTimer -= dt;
        if (letter.respawnTimer <= 0) {
          letter.respawnTimer = 0;
          letter.popScale = 0.25;
          letter.text.setVisible(true);
        }
      }
      if (letter.text.visible) {
        letter.popScale = Phaser.Math.Linear(letter.popScale, 1, 1 - Math.exp(-dt * 14));
        const bob = Math.sin(this.vfxPhase * 2.8 + letter.phaseOffset) * 2.5;
        const beatLift = beat.beatPulse * 1.4;
        letter.text
          .setPosition(letter.baseX, letter.baseY + bob - beatLift)
          .setScale(letter.popScale + beat.beatPulse * 0.035);
      }
    }

    this.dragHintText.setAlpha(this.dragHintAlpha * (0.72 + 0.28 * beat.beatPulse));

    this.drawMenuVFX(selectedSkin, beat.beatPulse);
    this.updateInteractiveTether(dt, beat.beatPulse);
    this.updateMenuEffects(dt);
    this.updateOnboardingDemo(dt);
  }

  private updateInteractiveTether(dt: number, beatPulse: number): void {
    const theme = PortalSDK.getActiveTheme();
    const zoom = this.viewZoom;
    const w = this.scale.width / zoom;
    const h = this.scale.height / zoom;

    this.prevMenuAx = this.menuAx;
    this.prevMenuAy = this.menuAy;
    this.prevMenuBx = this.menuBx;
    this.prevMenuBy = this.menuBy;

    const restSpan = Phaser.Math.Clamp(Math.min(w, h) * 0.2, 88, 155);

    if (this.menuDragActive && this.isPointerDown) {
      this.dragHintAlpha = Phaser.Math.Linear(this.dragHintAlpha, 0.35, dt * 2.5);
      const followRate = 1 - Math.exp(-dt * 24);
      const leadIsA = this.dragLead === 'A';
      const lx = leadIsA ? this.menuAx : this.menuBx;
      const ly = leadIsA ? this.menuAy : this.menuBy;
      const nextLx = Phaser.Math.Linear(lx, this.pointerWorldX, followRate);
      const nextLy = Phaser.Math.Linear(ly, this.pointerWorldY, followRate);
      const leadVx = (nextLx - lx) / Math.max(dt, 0.001);
      const leadVy = (nextLy - ly) / Math.max(dt, 0.001);

      let tx = leadIsA ? this.menuBx : this.menuAx;
      let ty = leadIsA ? this.menuBy : this.menuAy;
      let tvx = leadIsA ? this.menuBvx : this.menuAvx;
      let tvy = leadIsA ? this.menuBvy : this.menuAvy;

      const dx = tx - nextLx;
      const dy = ty - nextLy;
      const dist = Math.hypot(dx, dy) || 1;
      const springForce = (restSpan - dist) * 42;
      tvx += (dx / dist) * springForce * dt;
      tvy += (dy / dist) * springForce * dt;

      // Slight magnetic swirl perpendicular to tether so rapid drags sweep cleanly
      const perpX = -dy / dist;
      const perpY = dx / dist;
      tvx += perpX * 190 * dt;
      tvy += perpY * 190 * dt;

      const damp = Math.pow(0.9, dt * 60);
      tvx *= damp;
      tvy *= damp;
      tx += tvx * dt;
      ty += tvy * dt;

      // Clamp trailing core loosely inside viewport
      tx = Phaser.Math.Clamp(tx, 16, w - 16);
      ty = Phaser.Math.Clamp(ty, 16, h - 16);

      if (leadIsA) {
        this.menuAx = nextLx;
        this.menuAy = nextLy;
        this.menuAvx = leadVx;
        this.menuAvy = leadVy;
        this.menuBx = tx;
        this.menuBy = ty;
        this.menuBvx = tvx;
        this.menuBvy = tvy;
      } else {
        this.menuBx = nextLx;
        this.menuBy = nextLy;
        this.menuBvx = leadVx;
        this.menuBvy = leadVy;
        this.menuAx = tx;
        this.menuAy = ty;
        this.menuAvx = tvx;
        this.menuAvy = tvy;
      }
    } else if (this.menuSnapTimer > 0) {
      this.menuSnapTimer = Math.max(0, this.menuSnapTimer - dt);
      const damp = Math.pow(0.95, dt * 60);
      this.menuAvx *= damp;
      this.menuAvy *= damp;
      this.menuBvx *= damp;
      this.menuBvy *= damp;

      // Spin around shared midpoint for crisp snap slice arc
      const midX = (this.menuAx + this.menuBx) * 0.5;
      const midY = (this.menuAy + this.menuBy) * 0.5;
      const spinAngle = dt * 11.5;
      const cosA = Math.cos(spinAngle);
      const sinA = Math.sin(spinAngle);
      const rAx = this.menuAx - midX;
      const rAy = this.menuAy - midY;
      this.menuAx = Phaser.Math.Clamp(midX + rAx * cosA - rAy * sinA + this.menuAvx * dt * 0.35, 16, w - 16);
      this.menuAy = Phaser.Math.Clamp(midY + rAx * sinA + rAy * cosA + this.menuAvy * dt * 0.35, 16, h - 16);
      const rBx = this.menuBx - midX;
      const rBy = this.menuBy - midY;
      this.menuBx = Phaser.Math.Clamp(midX + rBx * cosA - rBy * sinA + this.menuBvx * dt * 0.35, 16, w - 16);
      this.menuBy = Phaser.Math.Clamp(midY + rBx * sinA + rBy * cosA + this.menuBvy * dt * 0.35, 16, h - 16);
    } else if (this.menuIdleReturnTimer > 0) {
      this.menuIdleReturnTimer = Math.max(0, this.menuIdleReturnTimer - dt);
      const damp = Math.pow(0.91, dt * 60);
      this.menuAvx *= damp;
      this.menuAvy *= damp;
      this.menuBvx *= damp;
      this.menuBvy *= damp;
      this.menuAx = Phaser.Math.Clamp(this.menuAx + this.menuAvx * dt, 16, w - 16);
      this.menuAy = Phaser.Math.Clamp(this.menuAy + this.menuAvy * dt, 16, h - 16);
      this.menuBx = Phaser.Math.Clamp(this.menuBx + this.menuBvx * dt, 16, w - 16);
      this.menuBy = Phaser.Math.Clamp(this.menuBy + this.menuBvy * dt, 16, h - 16);
    } else {
      const idle = this.getIdleCorePositions();
      const bobA = Math.sin(this.vfxPhase * 2.6) * 5;
      const bobB = Math.sin(this.vfxPhase * 2.6 + Math.PI) * 5;
      const glide = 1 - Math.exp(-dt * 5.5);
      this.menuAx = Phaser.Math.Linear(this.menuAx, idle.ax, glide);
      this.menuAy = Phaser.Math.Linear(this.menuAy, idle.ay + bobA, glide);
      this.menuBx = Phaser.Math.Linear(this.menuBx, idle.bx, glide);
      this.menuBy = Phaser.Math.Linear(this.menuBy, idle.by + bobB, glide);
    }

    const coreAngle = Math.atan2(this.menuBy - this.menuAy, this.menuBx - this.menuAx);
    const coreScale = 0.74 + beatPulse * 0.07;
    this.menuCoreA.setPosition(this.menuAx, this.menuAy).setRotation(coreAngle).setScale(coreScale);
    this.menuCoreB.setPosition(this.menuBx, this.menuBy).setRotation(coreAngle + Math.PI).setScale(coreScale);

    const activeSlice = this.menuDragActive || this.menuSnapTimer > 0;
    const sweepDist = Math.max(
      Math.hypot(this.menuAx - this.prevMenuAx, this.menuAy - this.prevMenuAy),
      Math.hypot(this.menuBx - this.prevMenuBx, this.menuBy - this.prevMenuBy)
    );

    if (activeSlice || sweepDist > 4) {
      this.menuCoreTrail.push({ ax: this.menuAx, ay: this.menuAy, bx: this.menuBx, by: this.menuBy });
      if (this.menuCoreTrail.length > 9) {
        this.menuCoreTrail.shift();
      }
    } else if (this.menuCoreTrail.length > 0) {
      this.menuCoreTrail.shift();
    }

    if (this.menuSummonProtected) {
      const leadX = this.dragLead === 'A' ? this.menuAx : this.menuBx;
      const leadY = this.dragLead === 'A' ? this.menuAy : this.menuBy;
      if (Math.hypot(leadX - this.pointerWorldX, leadY - this.pointerWorldY) <= 52 && this.dragDistance >= 14) {
        this.menuSummonProtected = false;
      }
    }

    if (activeSlice && sweepDist > 1.2) {
      this.checkMenuTetherSlices(coreAngle, theme);
    }

    // Draw interactive tether + orbit ribbons
    const tg = this.menuTetherGraphics;
    tg.clear();

    if (this.menuCoreTrail.length > 1) {
      const n = this.menuCoreTrail.length;
      for (let i = 1; i < n; i++) {
        const prev = this.menuCoreTrail[i - 1];
        const curr = this.menuCoreTrail[i];
        const frac = i / (n - 1);
        tg.lineStyle(frac * (activeSlice ? 8.5 : 5), theme.primaryNum, frac * 0.36);
        tg.beginPath();
        tg.moveTo(prev.ax, prev.ay);
        tg.lineTo(curr.ax, curr.ay);
        tg.strokePath();

        tg.beginPath();
        tg.moveTo(prev.bx, prev.by);
        tg.lineTo(curr.bx, curr.by);
        tg.strokePath();
      }
    }

    const beamAlpha = activeSlice ? 0.92 : 0.34 + beatPulse * 0.14;
    const beamGlow = activeSlice ? 9.5 + beatPulse * 2.5 : 5.5 + beatPulse * 1.5;
    tg.lineStyle(beamGlow, theme.chargeNum, beamAlpha * 0.32);
    tg.beginPath();
    tg.moveTo(this.menuAx, this.menuAy);
    tg.lineTo(this.menuBx, this.menuBy);
    tg.strokePath();

    tg.lineStyle(activeSlice ? 4.2 : 2.0, activeSlice ? 0xffffff : theme.primaryNum, beamAlpha);
    tg.beginPath();
    tg.moveTo(this.menuAx, this.menuAy);
    tg.lineTo(this.menuBx, this.menuBy);
    tg.strokePath();
  }

  private checkMenuTetherSlices(
    beamAngle: number,
    theme: ReturnType<typeof PortalSDK.getActiveTheme>
  ): void {
    const checkHit = (cx: number, cy: number, radius: number): boolean => {
      const rSq = radius * radius;
      for (const s of [0.33, 0.66, 1.0]) {
        const ax = Phaser.Math.Linear(this.prevMenuAx, this.menuAx, s);
        const ay = Phaser.Math.Linear(this.prevMenuAy, this.menuAy, s);
        const bx = Phaser.Math.Linear(this.prevMenuBx, this.menuBx, s);
        const by = Phaser.Math.Linear(this.prevMenuBy, this.menuBy, s);
        const abx = bx - ax;
        const aby = by - ay;
        const lenSq = abx * abx + aby * aby;
        if (lenSq < 1) continue;
        const t = Phaser.Math.Clamp(((cx - ax) * abx + (cy - ay) * aby) / lenSq, 0, 1);
        const dx = cx - (ax + abx * t);
        const dy = cy - (ay + aby * t);
        if (dx * dx + dy * dy <= rSq) return true;
      }
      return false;
    };

    // 1. Sliceable letters of "PULSE TETHER"
    for (const letter of this.titleLetters) {
      if (letter.respawnTimer > 0) continue;
      const hitRad = Math.max(14, Math.min(letter.halfW, letter.halfH) * 1.05);
      if (!checkHit(letter.baseX, letter.baseY, hitRad)) continue;

      letter.respawnTimer = 1.45;
      letter.text.setVisible(false);
      this.letterCombo = (this.letterCombo % 11) + 1;
      SoundFX.playSlice(this.letterCombo, false);

      const col = letter.word === 'left' ? theme.primaryNum : theme.chargeNum;
      const perp = beamAngle + Math.PI * 0.5;
      for (const dir of [-1, 1]) {
        this.menuHalves.push({
          x: letter.baseX,
          y: letter.baseY,
          vx: Math.cos(perp) * 135 * dir,
          vy: Math.sin(perp) * 135 * dir,
          angle: beamAngle + (dir < 0 ? Math.PI : 0),
          vAngle: dir * 6.5,
          alpha: 1,
          color: col,
          size: Math.max(12, letter.halfW * 0.9)
        });
      }
      this.spawnMenuBurst(letter.baseX, letter.baseY, col, 12);
      this.menuShockwaves.push({
        x: letter.baseX,
        y: letter.baseY,
        radius: 8,
        maxRadius: 48,
        color: col,
        life: 0.28,
        maxLife: 0.28
      });

      const allWordSliced = this.titleLetters
        .filter((l) => l.word === letter.word)
        .every((l) => l.respawnTimer > 0);
      if (allWordSliced) {
        const wordLabel = letter.word === 'left' ? 'PULSE!' : 'TETHER!';
        this.spawnMenuPopup(letter.baseX, letter.baseY + 26, wordLabel, '#ffd166');
      }
    }

    const canSliceButtons = !this.menuSummonProtected && (this.dragDistance >= 14 || this.menuSnapTimer > 0);

    // 2. Poppable AUDIO button
    if (canSliceButtons && this.muteSliceCooldown <= 0 && checkHit(this.muteRect.x, this.muteRect.y + this.muteFloatY, 44)) {
      this.muteSliceCooldown = 0.55;
      const muted = SoundFX.toggleMute();
      this.mutePunchScale = 1.24;
      this.drawMuteButton();
      const col = muted ? 0xff4d6d : 0x00f5d4;
      this.spawnMenuBurst(this.muteRect.x, this.muteRect.y, col, 14);
      this.menuShockwaves.push({
        x: this.muteRect.x,
        y: this.muteRect.y,
        radius: 14,
        maxRadius: 68,
        color: col,
        life: 0.3,
        maxLife: 0.3
      });
      this.spawnMenuPopup(this.muteRect.x, this.muteRect.y + 30, muted ? 'AUDIO OFF' : 'AUDIO ON', muted ? '#ff8fa3' : '#00f5d4');
    }

    // 3. Poppable Skin cards
    if (canSliceButtons) {
      for (const card of this.skinCards) {
        if (card.sliceCooldown > 0) continue;
        const cx = card.cardX + card.cardW * 0.5;
        const cy = card.cardY + card.floatOffsetY + card.cardH * 0.5;
        if (!checkHit(cx, cy, Math.min(card.cardW, card.cardH) * 0.45)) continue;

        card.sliceCooldown = 0.6;
        card.punchScale = 1.13;
        const cardTheme = SKIN_THEMES[card.id];
        this.spawnMenuBurst(cx, cy, cardTheme.primaryNum, 16);
        this.menuShockwaves.push({
          x: cx,
          y: cy,
          radius: 16,
          maxRadius: 84,
          color: cardTheme.primaryNum,
          life: 0.32,
          maxLife: 0.32
        });
        void this.handleSkinClick(card.id);
      }

      // 3b. Poppable Mode Selector tabs
      for (const tab of this.modeTabs) {
        if (tab.sliceCooldown > 0) continue;
        if (!checkHit(tab.x, tab.y, Math.min(tab.w, tab.h) * 0.55)) continue;

        tab.sliceCooldown = 0.55;
        tab.punchScale = 1.15;
        PortalSDK.setSelectedMode(tab.mode);
        SoundFX.playUI('click');
        const col = tab.mode === 'classic' ? theme.primaryNum : tab.colorNum;
        this.spawnMenuBurst(tab.x, tab.y, col, 14);
        this.menuShockwaves.push({
          x: tab.x,
          y: tab.y,
          radius: 12,
          maxRadius: 68,
          color: col,
          life: 0.28,
          maxLife: 0.28
        });
        this.refreshModeVisuals();
      }

      // 4. Poppable PLAY button
      if (!this.playShattered && !this.launchingRun && this.downTarget?.kind !== 'play') {
        const py = this.playRect.y + this.playFloatY;
        if (checkHit(this.playRect.x, py, this.playRect.h * 0.72)) {
          this.triggerPlayAction(true);
        }
      }
    }
  }

  private spawnMenuBurst(x: number, y: number, color: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 85 + Math.random() * 190;
      const maxLife = 0.35 + Math.random() * 0.25;
      this.menuSparks.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: maxLife,
        maxLife,
        color
      });
    }
  }

  private spawnMenuPopup(x: number, y: number, label: string, hexColor: string): void {
    const txt = this.add
      .text(x, y, label, {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '15px',
        fontStyle: '900',
        color: hexColor
      })
      .setOrigin(0.5)
      .setShadow(0, 0, hexColor, 10, true, true)
      .setDepth(21);
    this.menuPopups.push({ text: txt, vy: -46, life: 0.65, maxLife: 0.65 });
  }

  private updateMenuEffects(dt: number): void {
    const g = this.menuFxGraphics;

    for (let i = this.menuHalves.length - 1; i >= 0; i--) {
      const half = this.menuHalves[i];
      half.x += half.vx * dt;
      half.y += half.vy * dt;
      half.angle += half.vAngle * dt;
      half.alpha -= dt * 1.9;
      if (half.alpha <= 0) {
        this.menuHalves.splice(i, 1);
        continue;
      }
      const col = half.color ?? 0x00f5d4;
      const sz = half.size ?? 15;
      g.lineStyle(2.2, col, half.alpha);
      g.fillStyle(col, half.alpha * 0.28);
      g.beginPath();
      for (let k = 0; k <= 3; k++) {
        const a = half.angle + (k / 3) * Math.PI;
        const px = half.x + Math.cos(a) * sz;
        const py = half.y + Math.sin(a) * sz;
        if (k === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      g.fillPath();
      g.strokePath();
    }

    for (let i = this.menuShockwaves.length - 1; i >= 0; i--) {
      const sw = this.menuShockwaves[i];
      sw.life -= dt;
      if (sw.life <= 0) {
        this.menuShockwaves.splice(i, 1);
        continue;
      }
      const p = 1 - sw.life / sw.maxLife;
      const r = Phaser.Math.Linear(sw.radius, sw.maxRadius, 1 - Math.pow(1 - p, 2));
      g.lineStyle(2.5, sw.color, (sw.life / sw.maxLife) * 0.9);
      g.strokeCircle(sw.x, sw.y, r);
    }

    for (let i = this.menuSparks.length - 1; i >= 0; i--) {
      const sp = this.menuSparks[i];
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vx *= Math.pow(0.92, dt * 60);
      sp.vy *= Math.pow(0.92, dt * 60);
      sp.life -= dt;
      if (sp.life <= 0) {
        this.menuSparks.splice(i, 1);
        continue;
      }
      g.fillStyle(sp.color, sp.life / sp.maxLife);
      g.fillCircle(sp.x, sp.y, 2.8);
    }

    for (let i = this.menuPopups.length - 1; i >= 0; i--) {
      const pop = this.menuPopups[i];
      pop.life -= dt;
      pop.text.y += pop.vy * dt;
      pop.text.setAlpha(Math.max(0, pop.life / pop.maxLife));
      if (pop.life <= 0) {
        pop.text.destroy();
        this.menuPopups.splice(i, 1);
      }
    }
  }

  private drawMenuVFX(selectedSkin: SkinId, beatPulse: number): void {
    const g = this.menuFxGraphics;
    const theme = PortalSDK.getActiveTheme();
    g.clear();

    // 1. Flowing neon twin energy ribbons behind PULSE TETHER title
    const titleY = this.titleCenterY;
    const titleHalfSpan = Math.max(
      Math.min(this.cameras.main.worldView.width * 0.44, 340),
      (this.titleSpanRight - this.titleSpanLeft) * 0.56
    );
    const titleCx = this.cameras.main.worldView.x + this.cameras.main.worldView.width * 0.5;
    const ribbonSegs = 28;
    for (const [color, phaseOffset, amp] of [
      [theme.primaryNum, 0, 14 + beatPulse * 4],
      [theme.chargeNum, Math.PI, 14 + beatPulse * 4]
    ] as const) {
      g.lineStyle(4, color, 0.14 + beatPulse * 0.06);
      g.beginPath();
      for (let i = 0; i <= ribbonSegs; i++) {
        const frac = i / ribbonSegs;
        const rx = titleCx - titleHalfSpan + frac * titleHalfSpan * 2;
        const env = Math.sin(frac * Math.PI);
        const ry = titleY + Math.sin(frac * 5.2 - this.vfxPhase * 2.8 + phaseOffset) * amp * env;
        if (i === 0) g.moveTo(rx, ry);
        else g.lineTo(rx, ry);
      }
      g.strokePath();

      g.lineStyle(1.6, color, 0.42 + beatPulse * 0.14);
      g.beginPath();
      for (let i = 0; i <= ribbonSegs; i++) {
        const frac = i / ribbonSegs;
        const rx = titleCx - titleHalfSpan + frac * titleHalfSpan * 2;
        const env = Math.sin(frac * Math.PI);
        const ry = titleY + Math.sin(frac * 5.2 - this.vfxPhase * 2.8 + phaseOffset) * amp * env;
        if (i === 0) g.moveTo(rx, ry);
        else g.lineTo(rx, ry);
      }
      g.strokePath();
    }

    // Drifting ambient micro-sparks around PULSE TETHER title
    for (let i = 0; i < 6; i++) {
      const sideCol = i % 2 === 0 ? theme.primaryNum : theme.chargeNum;
      const frac = 0.15 + ((i * 0.17 + this.vfxPhase * 0.05) % 0.7);
      const sx = titleCx - titleHalfSpan + frac * titleHalfSpan * 2;
      const sy = titleY + Math.sin(this.vfxPhase * 2.1 + i * 1.9) * 18;
      const tw = 0.35 + 0.55 * Math.abs(Math.sin(this.vfxPhase * 3.8 + i * 2.3));
      g.fillStyle(sideCol, tw);
      g.fillCircle(sx, sy, 1.8);
    }

    // Flanking >>> <<< chevrons beside drag hint text
    const hintHalfW = this.dragHintText.width * 0.5 + 12;
    const hintY = this.dragHintText.y;
    const hintAlpha = (0.45 + 0.35 * beatPulse) * (this.menuDragActive ? 0.4 : 1);
    this.drawChevrons(g, titleCx - hintHalfW, hintY, 1, 3, 6, 4.5, theme.primaryNum, hintAlpha, -1);
    this.drawChevrons(g, titleCx + hintHalfW, hintY, -1, 3, 6, 4.5, theme.primaryNum, hintAlpha, 1);

    // 2. Animated glowing corner brackets around the selected skin card
    const pulse = 0.55 + 0.45 * Math.sin(this.vfxPhase * 4.2);
    for (const card of this.skinCards) {
      if (card.id !== selectedSkin) continue;
      const pad = 4 + pulse * 2.5 + beatPulse * 2;
      const len = Math.min(18, card.cardH * 0.24);
      const x0 = card.cardX - pad;
      const y0 = card.cardY + card.floatOffsetY - pad;
      const x1 = card.cardX + card.cardW + pad;
      const y1 = card.cardY + card.floatOffsetY + card.cardH + pad;
      const c = SKIN_THEMES[card.id].primaryNum;

      g.lineStyle(2.5, c, 0.68 + pulse * 0.32);
      const corners: Array<[number, number, number, number]> = [
        [x0, y0, 1, 1],
        [x1, y0, -1, 1],
        [x0, y1, 1, -1],
        [x1, y1, -1, -1]
      ];
      for (const [cx, cy, dx, dy] of corners) {
        g.beginPath();
        g.moveTo(cx + dx * len, cy);
        g.lineTo(cx, cy);
        g.lineTo(cx, cy + dy * len);
        g.strokePath();
      }
    }

    // 3. Flank 3-ring orbital dock (desktop only) & Chamfered aura halo around PLAY button
    const flank = this.getFlankAnchor();
    if (flank.show && this.flankHintText.visible) {
      const idleDockAlpha = this.menuDragActive ? 0.1 : 0.3 + pulse * 0.16 + beatPulse * 0.14;
      g.lineStyle(1, theme.primaryNum, idleDockAlpha * 0.55);
      g.strokeCircle(flank.x, flank.y, 50);
      g.lineStyle(1.8, theme.primaryNum, idleDockAlpha);
      g.strokeCircle(flank.x, flank.y, 38 + beatPulse * 2.5);
      g.lineStyle(1, theme.chargeNum, idleDockAlpha * 0.45);
      g.strokeCircle(flank.x, flank.y, 22);

      for (let i = 0; i < 3; i++) {
        const na = this.vfxPhase * 0.85 + (i / 3) * Math.PI * 2;
        const nx = flank.x + Math.cos(na) * 50;
        const ny = flank.y + Math.sin(na) * 50;
        g.fillStyle(theme.primaryNum, idleDockAlpha * 1.4);
        g.fillCircle(nx, ny, 2.5);
      }

      // Subtle balancing bottom-right calibration star reticle on widescreen
      const camView = this.cameras.main.worldView;
      const rx = camView.x + camView.width - 78;
      const ry = camView.y + camView.height - 74;
      const rs = 14 + beatPulse * 2;
      g.fillStyle(0x94a3b8, 0.14 + beatPulse * 0.06);
      g.fillPoints(
        [
          { x: rx, y: ry - rs },
          { x: rx + 3, y: ry - 3 },
          { x: rx + rs, y: ry },
          { x: rx + 3, y: ry + 3 },
          { x: rx, y: ry + rs },
          { x: rx - 3, y: ry + 3 },
          { x: rx - rs, y: ry },
          { x: rx - 3, y: ry - 3 }
        ],
        true
      );

      this.flankHintText.setAlpha(this.menuDragActive ? 0.15 : 0.72 + beatPulse * 0.22);
    }

    if (!this.playShattered) {
      const { x: px, y: py, w: pw, h: ph } = this.playRect;
      const expand = 5 + Math.sin(this.vfxPhase * 3.4) * 2.5 + beatPulse * 3;
      const hx = px - pw * 0.5 - expand;
      const hy = py + this.playFloatY - ph * 0.5 - expand;
      const hw = pw + expand * 2;
      const hh = ph + expand * 2;
      const haloPts = this.getChamferPoints(hx, hy, hw, hh, 13);
      g.lineStyle(2.4, theme.primaryNum, 0.2 + pulse * 0.16 + beatPulse * 0.1);
      g.strokePoints(haloPts, true, true);
    }
  }

  private drawBackgroundGrid(beatPulse = 0, dropPulse = 0): void {
    const g = this.bgGraphics;
    const theme = PortalSDK.getActiveTheme();
    const cam = this.cameras.main;
    const viewX = cam.worldView.x;
    const viewY = cam.worldView.y;
    const viewW = cam.worldView.width;
    const viewH = cam.worldView.height;

    g.clear();
    g.fillStyle(0x050711, 1);
    g.fillRect(viewX, viewY, viewW, viewH);

    g.lineStyle(1, theme.accentNum, 0.11 + beatPulse * 0.06 + dropPulse * 0.04);
    const startX = Math.floor(viewX / 64) * 64 - 64 + this.gridScroll;
    const endX = viewX + viewW + 64;
    const startY = Math.floor(viewY / 64) * 64 - 64 + this.gridScroll;
    const endY = viewY + viewH + 64;

    for (let x = startX; x <= endX; x += 64) {
      g.beginPath();
      g.moveTo(x, viewY);
      g.lineTo(x, viewY + viewH);
      g.strokePath();
    }
    for (let y = startY; y <= endY; y += 64) {
      g.beginPath();
      g.moveTo(viewX, y);
      g.lineTo(viewX + viewW, y);
      g.strokePath();
    }
  }

  private updateOnboardingDemo(dt: number): void {
    const prevTimer = this.demoTimer;
    this.demoTimer += dt;
    if (this.demoTimer >= this.demoDuration) {
      this.demoTimer %= this.demoDuration;
      this.demoHexAlive = [true, true, true];
      this.demoHalves = [];
    }

    const t = this.demoTimer;
    const theme = PortalSDK.getActiveTheme();
    const g = this.demoGraphics;
    g.clear();

    // Scale virtual 600x228 demo stage uniformly into the current demoBox
    const { x, y, w, h } = this.demoBox;
    const s = Math.min(w / 600, h / 228);
    const ox = x + (w - 600 * s) * 0.5;
    const oy = y + (h - 228 * s) * 0.5;
    const sx = (lx: number): number => ox + lx * s;
    const sy = (ly: number): number => oy + ly * s;

    const startX = 148;
    const startY = 122;
    const targetX = 414;
    const targetY = 112;
    const enemyTargets = [
      { x: 364, y: 82, hitTime: 2.66 },
      { x: 438, y: 136, hitTime: 2.79 },
      { x: 474, y: 92, hitTime: 2.94 }
    ];

    let curX = startX;
    let curY = startY;
    let comX = startX;
    let comY = startY;
    let charge = 0;
    let radius = 44;
    let angle = t * 2.2;
    let phase: 'steer' | 'hold' | 'slice' | 'reset' = 'steer';

    if (t < 1.25) {
      phase = 'steer';
      const p = t / 1.25;
      const easeCur = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      const comRaw = Phaser.Math.Clamp((p - 0.12) / 0.88, 0, 1);
      const easeCom = comRaw * comRaw * (3 - 2 * comRaw);
      curX = Phaser.Math.Linear(startX, targetX, easeCur);
      curY = Phaser.Math.Linear(startY, targetY, easeCur);
      comX = Phaser.Math.Linear(startX, targetX, easeCom);
      comY = Phaser.Math.Linear(startY, targetY, easeCom);
      radius = 44;
      angle = t * 2.2;
    } else if (t < 2.55) {
      phase = 'hold';
      const p = (t - 1.25) / 1.3;
      curX = targetX;
      curY = targetY;
      comX = targetX;
      comY = targetY;
      charge = Math.min(1, p * 1.12);
      radius = Phaser.Math.Linear(44, 16, Math.pow(p, 0.78));
      angle = 1.25 * 2.2 + (t - 1.25) * (2.6 + p * 6.4);
    } else if (t < 3.85) {
      phase = 'slice';
      const p = (t - 2.55) / 1.3;
      const lift = Math.sin(Math.min(1, p * 3.2) * Math.PI) * 6;
      curX = targetX;
      curY = targetY - lift;
      comX = targetX;
      comY = targetY;
      charge = Math.max(0, 1 - p * 1.6);
      const arc = Math.sin(Math.min(1, p * 1.12) * Math.PI);
      radius = 16 + arc * 62 + (1 - arc) * 28;
      angle = 1.25 * 2.2 + 1.3 * 9.0 + (t - 2.55) * 7.8;

      enemyTargets.forEach((enemy, idx) => {
        if (prevTimer <= enemy.hitTime && t > enemy.hitTime && this.demoHexAlive[idx]) {
          this.demoHexAlive[idx] = false;
          this.spawnDemoSlice(enemy.x, enemy.y, theme.chargeNum);
        }
      });
    } else {
      phase = 'reset';
      const p = (t - 3.85) / (this.demoDuration - 3.85);
      const ease = p * p * (3 - 2 * p);
      curX = Phaser.Math.Linear(targetX, startX, ease);
      curY = Phaser.Math.Linear(targetY, startY, ease);
      comX = curX;
      comY = curY;
      radius = Phaser.Math.Linear(44, 44, ease);
      angle = 1.25 * 2.2 + 1.3 * 9.0 + 1.3 * 7.8 + (t - 3.85) * 2.2;
    }

    // Update step pills, caption, and cursor action tag cleanly
    const activeStepIdx = phase === 'steer' ? 0 : phase === 'hold' ? 1 : phase === 'slice' ? 2 : -1;
    if (phase !== this.demoLastPhase) {
      this.demoLastPhase = phase;
      this.demoStepLabels.forEach((lbl, idx) => {
        const active = idx === activeStepIdx;
        lbl.setColor(active ? (idx === 1 ? theme.chargeHex : '#ffffff') : '#64748b');
      });
      if (phase === 'steer') {
        this.demoCaptionLabel.setText('STEP 1: MOVE CURSOR / FINGER TO STEER CORES').setColor('#cbd5e1');
      } else if (phase === 'hold') {
        this.demoCaptionLabel.setText('STEP 2: PRESS & HOLD TO COIL & CHARGE POWER').setColor(theme.chargeHex);
      } else if (phase === 'slice') {
        this.demoCaptionLabel.setText('STEP 3: RELEASE TO SNAP-SLICE ENEMIES!').setColor(theme.primaryHex);
      } else {
        this.demoCaptionLabel.setText('KEEP CORES SAFE  •  PRESS [SPACE] FOR EMP BLAST').setColor('#94a3b8');
      }
    }

    // Top 3-step guide strip pills & connectors
    const stepXs = [120, 300, 480];
    g.lineStyle(1.4 * s, 0x1e3a5f, 0.75);
    g.beginPath();
    g.moveTo(sx(176), sy(24));
    g.lineTo(sx(244), sy(24));
    g.moveTo(sx(356), sy(24));
    g.lineTo(sx(424), sy(24));
    g.strokePath();

    stepXs.forEach((lx, idx) => {
      const active = idx === activeStepIdx;
      const col = idx === 1 ? theme.chargeNum : theme.primaryNum;
      const pw = 104 * s;
      const ph = 18 * s;
      const px = sx(lx) - pw * 0.5;
      const py = sy(24) - ph * 0.5;
      g.fillStyle(active ? col : 0x091224, active ? 0.22 : 0.78);
      g.fillRoundedRect(px, py, pw, ph, 5 * s);
      g.lineStyle((active ? 1.5 : 1) * s, active ? col : 0x2c3b59, active ? 0.95 : 0.75);
      g.strokeRoundedRect(px, py, pw, ph, 5 * s);
    });

    // Subtle steering path & target ring in arena
    g.lineStyle(1 * s, theme.primaryNum, 0.1);
    g.strokeCircle(sx(targetX), sy(targetY), 76 * s);

    if (phase === 'steer') {
      const steps = 10;
      g.fillStyle(theme.primaryNum, 0.35);
      for (let i = 1; i < steps; i++) {
        const frac = i / steps;
        const dx = Phaser.Math.Linear(comX, curX, frac);
        const dy = Phaser.Math.Linear(comY, curY, frac);
        g.fillCircle(sx(dx), sy(dy), 1.6 * s);
      }
      g.lineStyle(1.4 * s, theme.primaryNum, 0.48);
      g.beginPath();
      g.moveTo(sx(comX), sy(comY));
      g.lineTo(sx(curX), sy(curY));
      g.strokePath();
    }

    const ax = sx(comX + Math.cos(angle) * radius);
    const ay = sy(comY + Math.sin(angle) * radius);
    const bx = sx(comX - Math.cos(angle) * radius);
    const by = sy(comY - Math.sin(angle) * radius);

    this.demoCoreA.setPosition(ax, ay).setScale(0.56 * s);
    this.demoCoreB.setPosition(bx, by).setScale(0.56 * s);
    this.demoCoreA.rotation = angle;
    this.demoCoreB.rotation = angle + Math.PI;

    const c1 = Phaser.Display.Color.ValueToColor(theme.primaryNum);
    const c2 = Phaser.Display.Color.ValueToColor(theme.chargeNum);
    const interp = Phaser.Display.Color.Interpolate.ColorWithColor(c1, c2, 100, Math.round(charge * 100));
    const tetherColor = Phaser.Display.Color.GetColor(interp.r, interp.g, interp.b);

    // Trailing crescent sweep arcs behind cores
    const isSlicing = phase === 'slice';
    const isHolding = phase === 'hold';
    const arcSpan = isSlicing ? 1.45 : isHolding ? 0.8 + charge * 0.5 : 0.45;
    for (const baseAng of [angle, angle + Math.PI]) {
      g.lineStyle(8.5 * s, tetherColor, isSlicing ? 0.24 : 0.11);
      g.beginPath();
      g.arc(sx(comX), sy(comY), radius * s, baseAng - arcSpan, baseAng, false);
      g.strokePath();

      g.lineStyle(2.8 * s, isSlicing ? 0xffffff : theme.primaryNum, isSlicing ? 0.72 : 0.4);
      g.beginPath();
      g.arc(sx(comX), sy(comY), radius * s, baseAng - arcSpan * 0.72, baseAng, false);
      g.strokePath();
    }

    const beamWidth = (isSlicing ? 6 : 2.8 + charge * 3.8) * s;
    g.lineStyle(beamWidth * 2.2, tetherColor, 0.26);
    g.beginPath();
    g.moveTo(ax, ay);
    g.lineTo(bx, by);
    g.strokePath();

    g.lineStyle(beamWidth, isSlicing ? 0xffffff : tetherColor, 0.96);
    g.beginPath();
    g.moveTo(ax, ay);
    g.lineTo(bx, by);
    g.strokePath();

    // Draw enemy target hexagons (panicking when coiling nearby; respawning preview in reset)
    const drawDemoHex = (lx: number, ly: number, alpha: number, panic: boolean): void => {
      const jitterX = panic ? Math.sin(this.vfxPhase * 34 + lx) * 1.4 : 0;
      const hx = sx(lx + jitterX);
      const hy = sy(ly);
      g.fillStyle(0x3b0a22, 0.84 * alpha);
      g.beginPath();
      for (let i = 0; i <= 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const px = hx + Math.cos(a) * 14 * s;
        const py = hy + Math.sin(a) * 14 * s;
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      g.fillPath();
      g.lineStyle(4.5 * s, 0xff2a6d, 0.24 * alpha);
      g.strokePath();
      g.lineStyle(1.9 * s, 0xff4d6d, 0.98 * alpha);
      g.strokePath();

      // Expressive miniature eyes inside demo hexagons
      const eyeY = hy - 1 * s;
      const eyeOff = 4.2 * s;
      g.fillStyle(0xffffff, 0.9 * alpha);
      g.fillCircle(hx - eyeOff, eyeY, (panic ? 2.2 : 1.5) * s);
      g.fillCircle(hx + eyeOff, eyeY, (panic ? 2.2 : 1.5) * s);
    };

    if (phase === 'reset') {
      const respawnAlpha = Math.max(0.15, (t - 3.85) / (this.demoDuration - 3.85)) * 0.55;
      enemyTargets.forEach((enemy) => drawDemoHex(enemy.x, enemy.y, respawnAlpha, false));
    } else {
      enemyTargets.forEach((enemy, idx) => {
        if (this.demoHexAlive[idx]) {
          drawDemoHex(enemy.x, enemy.y, 1, isHolding);
        }
      });
    }

    // Halves & sparks from demo slices
    for (let i = this.demoHalves.length - 1; i >= 0; i--) {
      const half = this.demoHalves[i];
      half.x += half.vx * dt;
      half.y += half.vy * dt;
      half.angle += half.vAngle * dt;
      half.alpha -= dt * 1.65;
      if (half.alpha <= 0) {
        this.demoHalves.splice(i, 1);
        continue;
      }
      const hx = sx(half.x);
      const hy = sy(half.y);
      g.lineStyle(2 * s, 0xff4d6d, half.alpha);
      g.beginPath();
      for (let k = 0; k <= 3; k++) {
        const a = half.angle + (k / 3) * Math.PI;
        const px = hx + Math.cos(a) * 14 * s;
        const py = hy + Math.sin(a) * 14 * s;
        if (k === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      g.strokePath();
    }

    for (let i = this.demoSparks.length - 1; i >= 0; i--) {
      const sp = this.demoSparks[i];
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.life -= dt;
      if (sp.life <= 0) {
        this.demoSparks.splice(i, 1);
        continue;
      }
      g.fillStyle(sp.color, sp.life / sp.maxLife);
      g.fillCircle(sx(sp.x), sy(sp.y), 2.4 * s);
    }

    // Hold gauge, release shockwave & animated holographic cursor pointer
    const cSx = sx(curX);
    const cSy = sy(curY);
    if (isHolding) {
      const pulse = ((t - 1.25) * 2.2) % 1;
      g.lineStyle(1.8 * s, theme.chargeNum, (1 - pulse) * 0.9);
      g.strokeCircle(cSx, cSy, (12 + pulse * 18) * s);
      g.lineStyle(3.2 * s, theme.chargeNum, 0.95);
      g.beginPath();
      g.arc(cSx, cSy, 27 * s, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * charge, false);
      g.strokePath();
    } else if (isSlicing && t < 3.1) {
      const relP = (t - 2.55) / 0.55;
      g.lineStyle(2.4 * s, 0xffffff, Math.max(0, 1 - relP));
      g.strokeCircle(cSx, cSy, (16 + relP * 44) * s);
    }

    // Stylized glowing pointing/pressing hand
    drawNeonHand(g, cSx, cSy, {
      scale: s * 0.92,
      alpha: 0.98,
      press: isHolding ? 1 : 0,
      rimColor: isHolding ? theme.chargeNum : theme.primaryNum,
      tilt: phase === 'steer' ? 0.08 : 0
    });

    // Floating micro action label beside cursor/slices
    const showAction = h >= 92 && (phase === 'hold' || (phase === 'slice' && t < 3.65));
    this.demoActionLabel.setVisible(showAction);
    if (showAction) {
      if (phase === 'hold') {
        this.demoActionLabel
          .setPosition(cSx, cSy - 34 * s)
          .setText(`HOLD ${Math.round(charge * 100)}%`)
          .setColor(theme.chargeHex);
      } else if (t < 2.95) {
        this.demoActionLabel
          .setPosition(cSx, cSy - 32 * s)
          .setText('RELEASE!')
          .setColor('#ffffff');
      } else {
        this.demoActionLabel
          .setPosition(cSx, cSy - 36 * s)
          .setText('SLICE! x3')
          .setColor('#ffd166');
      }
    }
  }

  private spawnDemoSlice(sx: number, sy: number, color: number): void {
    this.demoHalves.push(
      { x: sx, y: sy, vx: -55, vy: -70, angle: 0, vAngle: -4, alpha: 1 },
      { x: sx, y: sy, vx: 55, vy: 70, angle: Math.PI, vAngle: 4, alpha: 1 }
    );
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 70 + Math.random() * 120;
      this.demoSparks.push({
        x: sx,
        y: sy,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0.45,
        maxLife: 0.45,
        color
      });
    }
  }
}
