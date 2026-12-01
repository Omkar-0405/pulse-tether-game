import { SoundFX } from './SoundFX';

export type SkinId = 'cyber_cyan' | 'solar_flare' | 'void_sawblade';
export type GameMode = 'classic' | 'zen' | 'daily';
export type DailyMutatorId =
  | 'all_splitters'
  | 'hyper_tether'
  | 'zero_friction'
  | 'gremlin_chaos'
  | 'twin_protocol';

export interface DailyChallengeConfig {
  dateKey: string;
  seed: number;
  mutatorId: DailyMutatorId;
  mutatorTitle: string;
  mutatorDesc: string;
  mutatorHex: string;
}

export type RewardedAdReason = 'tether_repair' | 'emp_overload' | 'unlock_skin';

export interface SkinTheme {
  id: SkinId;
  name: string;
  primaryHex: string;
  primaryNum: number;
  chargeHex: string;
  chargeNum: number;
  accentNum: number;
  coreTexture: string;
  unlockedByDefault: boolean;
}

export const SKIN_ORDER: readonly SkinId[] = ['cyber_cyan', 'solar_flare', 'void_sawblade'];

export const SKIN_THEMES: Record<SkinId, SkinTheme> = {
  cyber_cyan: {
    id: 'cyber_cyan',
    name: 'Cyber Cyan',
    primaryHex: '#00f5d4',
    primaryNum: 0x00f5d4,
    chargeHex: '#ff006e',
    chargeNum: 0xff006e,
    accentNum: 0x3a86ff,
    coreTexture: 'tex_core_cyber',
    unlockedByDefault: true
  },
  solar_flare: {
    id: 'solar_flare',
    name: 'Solar Flare',
    primaryHex: '#ff9f1c',
    primaryNum: 0xff9f1c,
    chargeHex: '#ff0054',
    chargeNum: 0xff0054,
    accentNum: 0xffd166,
    coreTexture: 'tex_core_solar',
    unlockedByDefault: false
  },
  void_sawblade: {
    id: 'void_sawblade',
    name: 'Void Sawblade',
    primaryHex: '#c77dff',
    primaryNum: 0xc77dff,
    chargeHex: '#f72585',
    chargeNum: 0xf72585,
    accentNum: 0x7209b7,
    coreTexture: 'tex_core_void',
    unlockedByDefault: false
  }
};

interface CrazyGamesSDK {
  init?: () => Promise<void>;
  data?: {
    getItem?: (key: string) => string | null;
    setItem?: (key: string, value: string) => void;
    removeItem?: (key: string) => void;
    clear?: () => void;
  };
  game?: {
    gameplayStart?: () => void;
    gameplayStop?: () => void;
    happytime?: () => void;
  };
  ad?: {
    requestAd?: (
      type: 'midgame' | 'rewarded',
      callbacks: {
        adStarted?: () => void;
        adFinished?: () => void;
        adError?: (error: unknown) => void;
      }
    ) => void;
  };
}

interface PokiSDK {
  init?: () => Promise<void>;
  gameplayStart?: () => void;
  gameplayStop?: () => void;
  happyTime?: (intensity?: number) => void;
  rewardedBreak?: (options?: { onStart?: () => void }) => Promise<boolean>;
}

declare global {
  interface Window {
    CrazyGames?: { SDK?: CrazyGamesSDK };
    PokiSDK?: PokiSDK;
  }
}

export interface GhostSample {
  t: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  s?: number;
}

export interface GhostRunData {
  score: number;
  samples: GhostSample[];
}

const STORAGE_KEYS = {
  highScore: 'pulse_tether_high_score',
  unlockedSkins: 'pulse_tether_unlocked_skins',
  selectedSkin: 'pulse_tether_selected_skin',
  ghostRun: 'pulse_tether_ghost_run',
  dailyBest: 'pulse_tether_daily_best',
  tutorialDone: 'pulse_tether_hand_guide_v2'
};

const DAILY_MUTATORS: readonly Omit<DailyChallengeConfig, 'dateKey' | 'seed'>[] = [
  {
    mutatorId: 'all_splitters',
    mutatorTitle: 'OOPS! ALL SPLITTERS',
    mutatorDesc: 'Endless splitter swarms — nail midpoints!',
    mutatorHex: '#38ef7d'
  },
  {
    mutatorId: 'hyper_tether',
    mutatorTitle: '2X WIRE + HYPER SPEED',
    mutatorDesc: 'Double tether reach & hyper spin velocity',
    mutatorHex: '#00f5d4'
  },
  {
    mutatorId: 'zero_friction',
    mutatorTitle: 'ZERO FRICTION ICE ARENA',
    mutatorDesc: 'Low-friction momentum drift + triple bounces',
    mutatorHex: '#70d6ff'
  },
  {
    mutatorId: 'gremlin_chaos',
    mutatorTitle: 'GREMLIN CARNIVAL',
    mutatorDesc: 'Extra Fever Thieves & Gold Chonk Piñatas!',
    mutatorHex: '#bef264'
  },
  {
    mutatorId: 'twin_protocol',
    mutatorTitle: 'TWIN PROTOCOL',
    mutatorDesc: 'Double Linked Twins + accelerated spawn cadence',
    mutatorHex: '#ff4d6d'
  }
];

export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const memoryFallback = new Map<string, string>();

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memoryFallback.get(key) ?? null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    memoryFallback.set(key, value);
  }
}

type PortalBackend = 'crazygames' | 'poki' | 'mock';

class PortalSDKController {
  private backend: PortalBackend = 'mock';
  private initPromise: Promise<void> | null = null;
  private sdkReady = false;
  private gameplayActive = false;
  private adInProgress = false;
  private dataCache = new Map<string, string | null>();
  private selectedMode: GameMode = 'classic';

  private async waitForAsyncSdkScript(scriptId: string, timeoutMs: number): Promise<void> {
    if (window.CrazyGames?.SDK || window.PokiSDK || typeof document === 'undefined') return;
    const tag = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (!tag) return;

    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        tag.removeEventListener('load', finish);
        tag.removeEventListener('error', finish);
        resolve();
      };
      const timer = window.setTimeout(finish, timeoutMs);
      tag.addEventListener('load', finish, { once: true });
      tag.addEventListener('error', finish, { once: true });
    });
  }

  private async runWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    let timer = 0;
    const timeout = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new Error('Portal SDK init timed out')), timeoutMs);
    });
    try {
      return await Promise.race([promise, timeout]);
    } finally {
      window.clearTimeout(timer);
    }
  }

  public init(): Promise<void> {
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        await this.waitForAsyncSdkScript('crazygames-sdk', 1500);

        if (window.CrazyGames?.SDK) {
          this.backend = 'crazygames';
          if (window.CrazyGames.SDK.init) {
            await this.runWithTimeout(window.CrazyGames.SDK.init(), 1500);
          }
          return;
        }

        if (window.PokiSDK) {
          this.backend = 'poki';
          if (window.PokiSDK.init) {
            await this.runWithTimeout(window.PokiSDK.init(), 1500);
          }
          return;
        }
      } catch {
        this.backend = 'mock';
      } finally {
        this.dataCache.clear();
        this.sdkReady = true;
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('portal_sdk_ready'));
        }
      }
    })();

    return this.initPromise;
  }

  private readData(key: string): string | null {
    if (this.sdkReady && this.dataCache.has(key)) {
      return this.dataCache.get(key) ?? null;
    }

    let value: string | null = null;
    if (this.backend === 'crazygames' && this.sdkReady && window.CrazyGames?.SDK?.data?.getItem) {
      try {
        value = window.CrazyGames.SDK.data.getItem(key);
      } catch {
        value = readStorage(key);
      }
    } else {
      value = readStorage(key);
    }

    if (this.sdkReady) {
      this.dataCache.set(key, value);
    }
    return value;
  }

  private writeData(key: string, value: string): void {
    if (this.sdkReady) {
      this.dataCache.set(key, value);
    }

    if (this.backend === 'crazygames' && this.sdkReady && window.CrazyGames?.SDK?.data?.setItem) {
      try {
        window.CrazyGames.SDK.data.setItem(key, value);
        return;
      } catch {
        // Fallback to localStorage below
      }
    }
    writeStorage(key, value);
  }

  public getBackend(): PortalBackend {
    return this.backend;
  }

  public isAdInProgress(): boolean {
    return this.adInProgress;
  }

  public gameplayStart(): void {
    if (this.gameplayActive) return;
    this.gameplayActive = true;

    try {
      if (this.backend === 'crazygames') {
        window.CrazyGames?.SDK?.game?.gameplayStart?.();
      } else if (this.backend === 'poki') {
        window.PokiSDK?.gameplayStart?.();
      }
    } catch {
      // Safe fallback
    }
  }

  public gameplayStop(): void {
    if (!this.gameplayActive) return;
    this.gameplayActive = false;

    try {
      if (this.backend === 'crazygames') {
        window.CrazyGames?.SDK?.game?.gameplayStop?.();
      } else if (this.backend === 'poki') {
        window.PokiSDK?.gameplayStop?.();
      }
    } catch {
      // Safe fallback
    }
  }

  public happytime(): void {
    try {
      if (this.backend === 'crazygames') {
        window.CrazyGames?.SDK?.game?.happytime?.();
      } else if (this.backend === 'poki') {
        window.PokiSDK?.happyTime?.(1);
      }
    } catch {
      // Safe fallback
    }
  }

  public async showRewardedAd(reason: RewardedAdReason, label?: string): Promise<boolean> {
    if (this.adInProgress) return false;
    this.adInProgress = true;
    SoundFX.setAdDuck(true);

    try {
      if (this.backend === 'crazygames' && window.CrazyGames?.SDK?.ad?.requestAd) {
        const granted = await new Promise<boolean>((resolve) => {
          window.CrazyGames?.SDK?.ad?.requestAd?.('rewarded', {
            adFinished: () => resolve(true),
            adError: () => resolve(false)
          });
        });
        return granted;
      }

      if (this.backend === 'poki' && window.PokiSDK?.rewardedBreak) {
        const granted = await window.PokiSDK.rewardedBreak();
        return Boolean(granted);
      }

      return await this.runSimulatedRewardedAd(reason, label);
    } catch {
      return false;
    } finally {
      SoundFX.setAdDuck(false);
      this.adInProgress = false;
    }
  }

  private runSimulatedRewardedAd(reason: RewardedAdReason, label?: string): Promise<boolean> {
    const titleMap: Record<RewardedAdReason, string> = {
      tether_repair: 'TETHER REPAIR',
      emp_overload: 'EMP OVERLOAD',
      unlock_skin: 'SKIN UNLOCK'
    };

    const subtitle = label ?? titleMap[reason];

    return new Promise<boolean>((resolve) => {
      if (typeof document === 'undefined') {
        resolve(true);
        return;
      }

      const overlay = document.createElement('div');
      overlay.style.position = 'fixed';
      overlay.style.inset = '0';
      overlay.style.zIndex = '9999';
      overlay.style.display = 'flex';
      overlay.style.alignItems = 'center';
      overlay.style.justifyContent = 'center';
      overlay.style.background = 'rgba(5, 7, 17, 0.86)';
      overlay.style.backdropFilter = 'blur(6px)';
      overlay.style.pointerEvents = 'auto';

      const card = document.createElement('div');
      card.style.width = 'min(360px, 88vw)';
      card.style.padding = '24px 22px';
      card.style.borderRadius = '14px';
      card.style.background = '#0d1326';
      card.style.border = '2px solid #00f5d4';
      card.style.boxShadow = '0 0 30px rgba(0, 245, 212, 0.25)';
      card.style.textAlign = 'center';
      card.style.color = '#f8fafc';

      const badge = document.createElement('div');
      badge.textContent = 'SIMULATED REWARDED AD';
      badge.style.fontSize = '11px';
      badge.style.fontWeight = '700';
      badge.style.letterSpacing = '1.8px';
      badge.style.color = '#ffd166';
      badge.style.marginBottom = '10px';

      const heading = document.createElement('div');
      heading.textContent = subtitle;
      heading.style.fontSize = '20px';
      heading.style.fontWeight = '800';
      heading.style.letterSpacing = '1px';
      heading.style.marginBottom = '16px';

      const track = document.createElement('div');
      track.style.width = '100%';
      track.style.height = '8px';
      track.style.borderRadius = '999px';
      track.style.background = '#1b2442';
      track.style.overflow = 'hidden';

      const fill = document.createElement('div');
      fill.style.width = '0%';
      fill.style.height = '100%';
      fill.style.background = 'linear-gradient(90deg, #00f5d4, #ff006e)';
      fill.style.transition = 'width 1.15s linear';
      track.appendChild(fill);

      const status = document.createElement('div');
      status.textContent = 'Granting reward...';
      status.style.fontSize = '12px';
      status.style.color = '#94a3b8';
      status.style.marginTop = '12px';

      card.appendChild(badge);
      card.appendChild(heading);
      card.appendChild(track);
      card.appendChild(status);
      overlay.appendChild(card);
      document.body.appendChild(overlay);

      window.requestAnimationFrame(() => {
        fill.style.width = '100%';
      });

      window.setTimeout(() => {
        overlay.remove();
        resolve(true);
      }, 1200);
    });
  }

  public getHighScore(): number {
    const raw = this.readData(STORAGE_KEYS.highScore);
    const parsed = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  public saveHighScore(score: number): number {
    const clean = Math.max(0, Math.floor(score));
    const current = this.getHighScore();
    const best = Math.max(current, clean);
    if (best > current) {
      this.writeData(STORAGE_KEYS.highScore, String(best));
    }
    return best;
  }

  public getGhostRun(): GhostRunData | null {
    const raw = this.readData(STORAGE_KEYS.ghostRun);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object') return null;
      const candidate = parsed as { score?: unknown; samples?: unknown };
      if (typeof candidate.score !== 'number' || !Array.isArray(candidate.samples)) return null;
      const samples: GhostSample[] = [];
      for (const item of candidate.samples) {
        if (!item || typeof item !== 'object') continue;
        const pt = item as Partial<GhostSample>;
        if (
          typeof pt.t === 'number' &&
          typeof pt.ax === 'number' &&
          typeof pt.ay === 'number' &&
          typeof pt.bx === 'number' &&
          typeof pt.by === 'number'
        ) {
          samples.push({
            t: pt.t,
            ax: pt.ax,
            ay: pt.ay,
            bx: pt.bx,
            by: pt.by,
            s: pt.s ? 1 : 0
          });
        }
      }
      if (samples.length < 2) return null;
      return { score: Math.max(0, Math.floor(candidate.score)), samples };
    } catch {
      return null;
    }
  }

  public saveGhostRun(score: number, samples: GhostSample[], force = false): void {
    if (samples.length < 2 || score <= 0) return;
    const existing = this.getGhostRun();
    if (!force && existing && score < existing.score) {
      return;
    }
    // Downsample cleanly above 500 samples so JSON fits comfortably in portal cloud quotas
    const maxSamples = 500;
    let compact: GhostSample[] = samples;
    if (samples.length > maxSamples) {
      compact = [];
      const step = (samples.length - 1) / (maxSamples - 1);
      for (let i = 0; i < maxSamples; i++) {
        compact.push(samples[Math.round(i * step)]);
      }
    }
    const payload: GhostRunData = {
      score: Math.floor(score),
      samples: compact
    };
    try {
      this.writeData(STORAGE_KEYS.ghostRun, JSON.stringify(payload));
    } catch {
      // Ignore storage quota failures
    }
  }

  public getUnlockedSkins(): SkinId[] {
    const raw = this.readData(STORAGE_KEYS.unlockedSkins);
    const valid = new Set<SkinId>(['cyber_cyan']);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item === 'cyber_cyan' || item === 'solar_flare' || item === 'void_sawblade') {
              valid.add(item);
            }
          }
        }
      } catch {
        // Ignore malformed storage
      }
    }
    return SKIN_ORDER.filter((id) => valid.has(id));
  }

  public isSkinUnlocked(skinId: SkinId): boolean {
    return this.getUnlockedSkins().includes(skinId);
  }

  public unlockSkin(skinId: SkinId): SkinId[] {
    const current = new Set<SkinId>(this.getUnlockedSkins());
    current.add(skinId);
    const ordered = SKIN_ORDER.filter((id) => current.has(id));
    this.writeData(STORAGE_KEYS.unlockedSkins, JSON.stringify(ordered));
    return ordered;
  }

  public getSelectedSkin(): SkinId {
    const raw = this.readData(STORAGE_KEYS.selectedSkin);
    if (raw === 'solar_flare' || raw === 'void_sawblade' || raw === 'cyber_cyan') {
      if (this.isSkinUnlocked(raw)) {
        return raw;
      }
    }
    return 'cyber_cyan';
  }

  public setSelectedSkin(skinId: SkinId): SkinId {
    const unlocked = this.isSkinUnlocked(skinId) ? skinId : 'cyber_cyan';
    this.writeData(STORAGE_KEYS.selectedSkin, unlocked);
    return unlocked;
  }

  public getActiveTheme(): SkinTheme {
    return SKIN_THEMES[this.getSelectedSkin()];
  }

  public getSelectedMode(): GameMode {
    return this.selectedMode;
  }

  public setSelectedMode(mode: GameMode): GameMode {
    this.selectedMode = mode;
    return mode;
  }

  public getDailyConfig(date = new Date()): DailyChallengeConfig {
    const dateKey = date.toISOString().slice(0, 10);
    // Deterministic FNV-1a 32-bit hash so every player shares the exact same daily seed & mutator
    let hash = 2166136261;
    for (let i = 0; i < dateKey.length; i++) {
      hash ^= dateKey.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const seed = hash >>> 0;
    const mutator = DAILY_MUTATORS[seed % DAILY_MUTATORS.length];
    return {
      dateKey,
      seed,
      ...mutator
    };
  }

  public getDailyBest(dateKey = this.getDailyConfig().dateKey): number {
    const raw = this.readData(STORAGE_KEYS.dailyBest);
    if (!raw) return 0;
    try {
      const parsed = JSON.parse(raw) as { dateKey?: unknown; score?: unknown };
      if (parsed.dateKey === dateKey && typeof parsed.score === 'number' && parsed.score > 0) {
        return Math.floor(parsed.score);
      }
    } catch {
      // Ignore malformed storage
    }
    return 0;
  }

  public saveDailyBest(score: number, dateKey = this.getDailyConfig().dateKey): number {
    const clean = Math.max(0, Math.floor(score));
    const current = this.getDailyBest(dateKey);
    const best = Math.max(current, clean);
    if (best > current) {
      this.writeData(STORAGE_KEYS.dailyBest, JSON.stringify({ dateKey, score: best }));
    }
    return best;
  }

  public hasCompletedTutorial(): boolean {
    return this.readData(STORAGE_KEYS.tutorialDone) === '1';
  }

  public markTutorialCompleted(): void {
    this.writeData(STORAGE_KEYS.tutorialDone, '1');
  }
}

export const PortalSDK = new PortalSDKController();

