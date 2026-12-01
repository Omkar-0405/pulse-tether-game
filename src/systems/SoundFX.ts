const MUTE_STORAGE_KEY = 'pulse_tether_muted';

const BPM = 128;
const BEAT_SEC = 60 / BPM;
const STEP_SEC = BEAT_SEC / 4;
const BASS_PROGRESSION = [110.0, 110.0, 87.31, 98.0];
const ARP_SEMITONES = [0, 3, 7, 10, 12, 7, 3, 10];

export type MusicMode = 'menu' | 'game' | 'zen';

export interface BeatState {
  bpm: number;
  beatPhase: number;
  beatPulse: number;
  dropPulse: number;
  isBeatWindow: boolean;
  dropKind: 'BASS DROP' | 'SNARE' | null;
  stepInBar: number;
}

const PENTATONIC_HZ = [
  523.25, // C5
  587.33, // D5
  659.25, // E5
  783.99, // G5
  880.0,  // A5
  1046.5, // C6
  1174.66,// D6
  1318.51,// E6
  1567.98,// G6
  1760.0, // A6
  2093.0  // C7
];

function readMutedFlag(): boolean {
  try {
    return window.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeMutedFlag(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // Ignore storage failures in restricted contexts
  }
}

export class SoundFXEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private chargeOscMain: OscillatorNode | null = null;
  private chargeOscSub: OscillatorNode | null = null;
  private chargeFilter: BiquadFilterNode | null = null;
  private chargeGain: GainNode | null = null;

  private musicMode: MusicMode = 'menu';
  private zenCombo = 0;
  private musicPlaying = false;
  private musicSchedulerId: number | null = null;
  private musicOriginCtxTime: number | null = null;
  private fallbackOriginMs: number = typeof performance !== 'undefined' ? performance.now() : 0;
  private nextMusicStep = 0;

  private muted: boolean = readMutedFlag();
  private adDucked = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    writeMutedFlag(muted);
    if (muted) {
      this.stopCharge();
    } else if (this.musicPlaying) {
      this.musicOriginCtxTime = null;
      this.pumpMusicScheduler();
    }
    this.syncMasterGain();
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    if (!this.muted) {
      this.unlock();
      this.playUI('click');
    }
    return this.muted;
  }

  public setAdDuck(active: boolean): void {
    this.adDucked = active;
    if (active) {
      this.stopCharge();
    } else if (this.musicPlaying) {
      this.musicOriginCtxTime = null;
      this.pumpMusicScheduler();
    }
    this.syncMasterGain();
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => {
          if (this.musicPlaying) {
            this.pumpMusicScheduler();
          }
        })
        .catch(() => {
          // Ignore resume rejection if gesture is not recognized yet
        });
    } else if (this.musicPlaying) {
      this.pumpMusicScheduler();
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.effectiveVolume();
        this.masterGain.connect(this.ctx.destination);

        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = this.musicMode === 'game' ? 0.28 : 0.16;
        this.musicGain.connect(this.masterGain);

        this.noiseBuffer = this.createNoiseBuffer(this.ctx);
      } catch {
        this.ctx = null;
        this.masterGain = null;
        this.musicGain = null;
        return null;
      }
    }

    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private effectiveVolume(): number {
    return this.muted || this.adDucked ? 0 : 0.45;
  }

  private syncMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(this.effectiveVolume(), now, 0.02);
  }

  private canPlay(): boolean {
    if (this.muted || this.adDucked) return false;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return false;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {
        // Ignore
      });
    }
    return true;
  }

  public startCharge(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    if (this.chargeOscMain) return;

    const now = this.ctx.currentTime;
    const oscMain = this.ctx.createOscillator();
    const oscSub = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    oscMain.type = 'sawtooth';
    oscMain.frequency.setValueAtTime(110, now);

    oscSub.type = 'triangle';
    oscSub.frequency.setValueAtTime(55, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(280, now);
    filter.Q.setValueAtTime(4.5, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.06, now + 0.06);

    oscMain.connect(filter);
    oscSub.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    oscMain.start(now);
    oscSub.start(now);

    this.chargeOscMain = oscMain;
    this.chargeOscSub = oscSub;
    this.chargeFilter = filter;
    this.chargeGain = gain;
  }

  public updateCharge(charge: number): void {
    if (this.muted || this.adDucked) {
      this.stopCharge();
      return;
    }
    if (!this.ctx || !this.chargeOscMain || !this.chargeOscSub || !this.chargeFilter || !this.chargeGain) {
      return;
    }

    const c = Math.max(0, Math.min(1, charge));
    const now = this.ctx.currentTime;
    const baseFreq = 110 + c * 175;
    this.chargeOscMain.frequency.setTargetAtTime(baseFreq, now, 0.03);
    this.chargeOscSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.03);
    this.chargeFilter.frequency.setTargetAtTime(280 + c * 1450, now, 0.03);
    this.chargeGain.gain.setTargetAtTime(0.05 + c * 0.09, now, 0.03);
  }

  public stopCharge(): void {
    if (!this.ctx || !this.chargeGain || !this.chargeOscMain || !this.chargeOscSub) {
      this.chargeOscMain = null;
      this.chargeOscSub = null;
      this.chargeFilter = null;
      this.chargeGain = null;
      return;
    }

    const now = this.ctx.currentTime;
    const oscMain = this.chargeOscMain;
    const oscSub = this.chargeOscSub;
    const gain = this.chargeGain;

    this.chargeOscMain = null;
    this.chargeOscSub = null;
    this.chargeFilter = null;
    this.chargeGain = null;

    try {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
      oscMain.stop(now + 0.055);
      oscSub.stop(now + 0.055);
    } catch {
      // Ignore already-stopped oscillator
    }
  }

  public playSnap(charge: number): void {
    this.stopCharge();
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;

    const c = Math.max(0.1, Math.min(1, charge));
    const now = this.ctx.currentTime;

    // Deep sub-bass thud
    const thudOsc = this.ctx.createOscillator();
    const thudGain = this.ctx.createGain();
    thudOsc.type = 'sine';
    thudOsc.frequency.setValueAtTime(135 + c * 60, now);
    thudOsc.frequency.exponentialRampToValueAtTime(36, now + 0.18 + c * 0.06);

    thudGain.gain.setValueAtTime(0.28 + c * 0.2, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22 + c * 0.06);

    thudOsc.connect(thudGain);
    thudGain.connect(this.masterGain);
    thudOsc.start(now);
    thudOsc.stop(now + 0.3);

    // Laser tether snap whip
    const whipOsc = this.ctx.createOscillator();
    const whipGain = this.ctx.createGain();
    whipOsc.type = 'triangle';
    whipOsc.frequency.setValueAtTime(620 + c * 540, now);
    whipOsc.frequency.exponentialRampToValueAtTime(170, now + 0.12);

    whipGain.gain.setValueAtTime(0.14 + c * 0.12, now);
    whipGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

    whipOsc.connect(whipGain);
    whipGain.connect(this.masterGain);
    whipOsc.start(now);
    whipOsc.stop(now + 0.15);

    // High-pass transient burst
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1800 + c * 1200, now);
      filter.Q.value = 1.6;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.12 * c, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.08);
    }
  }

  public playSlice(combo: number, isVaporize: boolean): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;

    const now = this.ctx.currentTime;
    const idx = Math.min(Math.max(0, combo - 1), PENTATONIC_HZ.length - 1);
    const freq = PENTATONIC_HZ[idx];

    const osc = this.ctx.createOscillator();
    const shimmer = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.03, now + 0.09);

    shimmer.type = 'sine';
    shimmer.frequency.setValueAtTime(freq * (isVaporize ? 1.5 : 2), now);

    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isVaporize ? 0.24 : 0.16));

    osc.connect(gain);
    shimmer.connect(gain);
    gain.connect(this.masterGain);

    osc.start(now);
    shimmer.start(now);
    osc.stop(now + 0.26);
    shimmer.stop(now + 0.26);

    if (isVaporize) {
      const bonusOsc = this.ctx.createOscillator();
      const bonusGain = this.ctx.createGain();
      bonusOsc.type = 'sine';
      bonusOsc.frequency.setValueAtTime(freq * 2, now + 0.03);
      bonusGain.gain.setValueAtTime(0.14, now + 0.03);
      bonusGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      bonusOsc.connect(bonusGain);
      bonusGain.connect(this.masterGain);
      bonusOsc.start(now + 0.03);
      bonusOsc.stop(now + 0.3);
    }
  }

  public playShieldBreak(): void {
    this.stopCharge();
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;

    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(250, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.32);

    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.36);

    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(900, now);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.26, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.28);
    }
  }

  public playOverdrive(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;

    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98];

    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const start = now + i * 0.052;
      const osc = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(freq * 1.5, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.16, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);

      osc.connect(gain);
      osc2.connect(gain);
      gain.connect(this.masterGain);

      osc.start(start);
      osc2.start(start);
      osc.stop(start + 0.3);
      osc2.stop(start + 0.3);
    });
  }

  public playEMP(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;

    const now = this.ctx.currentTime;

    // Charge chirp
    const chirp = this.ctx.createOscillator();
    const chirpGain = this.ctx.createGain();
    chirp.type = 'sine';
    chirp.frequency.setValueAtTime(240, now);
    chirp.frequency.exponentialRampToValueAtTime(1100, now + 0.09);
    chirpGain.gain.setValueAtTime(0.22, now);
    chirpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    chirp.connect(chirpGain);
    chirpGain.connect(this.masterGain);
    chirp.start(now);
    chirp.stop(now + 0.12);

    // Massive sub-boom
    const boom = this.ctx.createOscillator();
    const boomGain = this.ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(170, now + 0.08);
    boom.frequency.exponentialRampToValueAtTime(26, now + 0.65);
    boomGain.gain.setValueAtTime(0.45, now + 0.08);
    boomGain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
    boom.connect(boomGain);
    boomGain.connect(this.masterGain);
    boom.start(now + 0.08);
    boom.stop(now + 0.7);

    // Shockwave sweep noise
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2600, now + 0.08);
      filter.frequency.exponentialRampToValueAtTime(110, now + 0.6);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.28, now + 0.08);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now + 0.08);
      noise.stop(now + 0.65);
    }
  }

  public playGravityWarn(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(98, now);
    osc.frequency.linearRampToValueAtTime(68, now + 0.25);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  public playRepair(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    [392.0, 523.25, 783.99].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const start = now + i * 0.06;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.16, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.2);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.22);
    });
  }

  public playChainLightning(hop: number): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const base = 980 + Math.min(4, hop) * 190;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.65, now + 0.04);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.11);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playDashWarn(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(740, now);
    osc.frequency.setValueAtTime(1040, now + 0.055);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playDashLaunch(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.16);
    gain.gain.setValueAtTime(0.13, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public playPulseBomb(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    [523.25, 783.99, 1046.5].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const start = now + i * 0.035;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.16, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.25);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.26);
    });
  }

  public playFirework(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2400, now);
      filter.Q.value = 1.1;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.13, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.24);
    }
    const chime = this.ctx.createOscillator();
    const cGain = this.ctx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(1318.51, now + 0.02);
    chime.frequency.exponentialRampToValueAtTime(1760, now + 0.16);
    cGain.gain.setValueAtTime(0.08, now + 0.02);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    chime.connect(cGain);
    cGain.connect(this.masterGain);
    chime.start(now + 0.02);
    chime.stop(now + 0.24);
  }

  public playLinkSever(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1240, now);
    osc.frequency.exponentialRampToValueAtTime(290, now + 0.16);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  public playUpgradePick(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const start = now + i * 0.045;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.15, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.24);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.25);
    });
  }

  public playThiefLaugh(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    [780, 960, 820].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const start = now + i * 0.065;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.24, start + 0.045);
      gain.gain.setValueAtTime(0.11, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.055);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.06);
    });
  }

  public playShowoffFlex(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(510, now + 0.07);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.14);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playBabySqueak(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(1920, now + 0.07);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playBalloonPop(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.07);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playBalloonBurp(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(62, now + 0.24);
    gain.gain.setValueAtTime(0.17, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  public playRubberDuck(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    [0, 0.065].forEach((offset, i) => {
      if (!this.ctx || !this.masterGain) return;
      const start = now + offset;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1400, start);
      filter.Q.value = 2.4;
      osc.frequency.setValueAtTime(i === 0 ? 780 : 920, start);
      osc.frequency.exponentialRampToValueAtTime(i === 0 ? 1240 : 680, start + 0.05);
      gain.gain.setValueAtTime(0.14, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.06);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.065);
    });
  }

  public playSlideWhistle(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(580, now);
    osc.frequency.exponentialRampToValueAtTime(1820, now + 0.11);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.24);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  public playCartoonBoing(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(175, now);
    osc.frequency.exponentialRampToValueAtTime(430, now + 0.06);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.13);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.2);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.23);
  }

  public playChonkSqueak(hitsRemaining: number): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const base = 460 + (4 - hitsRemaining) * 140;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.45, now + 0.08);
    osc.frequency.exponentialRampToValueAtTime(base * 0.9, now + 0.14);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playBowlingStrike(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    [640, 880, 1320].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const start = now + i * 0.032;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.14, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.14);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.15);
    });
  }

  public startMusic(mode: MusicMode): void {
    this.musicMode = mode;
    this.musicPlaying = true;
    if (this.ctx && this.musicGain) {
      const targetGain = mode === 'game' ? 0.28 : mode === 'zen' ? 0.22 : 0.16;
      this.musicGain.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.12);
    }
    if (this.musicSchedulerId === null && typeof window !== 'undefined') {
      this.musicSchedulerId = window.setInterval(() => {
        this.pumpMusicScheduler();
      }, 28);
    }
    this.pumpMusicScheduler();
  }

  public setZenCombo(combo: number): void {
    this.zenCombo = Math.max(0, combo);
  }

  public stopMusic(): void {
    this.musicPlaying = false;
    this.musicOriginCtxTime = null;
    if (this.musicSchedulerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.musicSchedulerId);
      this.musicSchedulerId = null;
    }
  }

  public getBeatState(): BeatState {
    const wallSec = Math.max(0, (performance.now() - this.fallbackOriginMs) / 1000);
    const elapsed =
      this.ctx && this.ctx.state === 'running' && this.musicPlaying && this.musicOriginCtxTime !== null
        ? Math.max(0, this.ctx.currentTime - this.musicOriginCtxTime)
        : wallSec;

    const beatFloat = elapsed / BEAT_SEC;
    const beatIndex = Math.floor(beatFloat);
    const beatPhase = beatFloat - beatIndex;
    const beatInBar = ((beatIndex % 4) + 4) % 4;
    const stepInBar = Math.min(15, Math.floor(beatPhase * 4) + beatInBar * 4);

    const beatPulse = Math.exp(-beatPhase * 6.5);
    const isDropBeat = (b: number): boolean => b === 0 || b === 1 || b === 3;
    const dropPulse = isDropBeat(beatInBar) ? Math.exp(-beatPhase * 5.2) : beatPulse * 0.35;

    const nextBeatInBar = (beatInBar + 1) % 4;
    const timeSinceBeat = beatPhase * BEAT_SEC;
    const timeToNextBeat = (1 - beatPhase) * BEAT_SEC;
    const hitWindow = 0.095;

    let dropKind: 'BASS DROP' | 'SNARE' | null = null;
    if (isDropBeat(beatInBar) && timeSinceBeat <= hitWindow) {
      dropKind = beatInBar === 0 ? 'BASS DROP' : 'SNARE';
    } else if (isDropBeat(nextBeatInBar) && timeToNextBeat <= hitWindow) {
      dropKind = nextBeatInBar === 0 ? 'BASS DROP' : 'SNARE';
    }

    return {
      bpm: BPM,
      beatPhase,
      beatPulse,
      dropPulse,
      isBeatWindow: dropKind !== null,
      dropKind,
      stepInBar
    };
  }

  public playBeatBonus(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    [1046.5, 1567.98].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const start = now + i * 0.03;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.14, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.17);
    });
  }

  private pumpMusicScheduler(): void {
    if (
      !this.musicPlaying ||
      this.muted ||
      this.adDucked ||
      !this.ctx ||
      !this.musicGain ||
      this.ctx.state !== 'running'
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    if (this.musicOriginCtxTime === null) {
      const wallElapsed = Math.max(0, (performance.now() - this.fallbackOriginMs) / 1000);
      this.musicOriginCtxTime = now - wallElapsed;
      this.nextMusicStep = Math.ceil((now - this.musicOriginCtxTime + 0.02) / STEP_SEC);
    }

    if (this.musicOriginCtxTime + this.nextMusicStep * STEP_SEC < now - 0.16) {
      this.nextMusicStep = Math.ceil((now - this.musicOriginCtxTime + 0.02) / STEP_SEC);
    }

    const horizon = now + 0.13;
    while (this.musicOriginCtxTime + this.nextMusicStep * STEP_SEC < horizon) {
      const when = this.musicOriginCtxTime + this.nextMusicStep * STEP_SEC;
      this.scheduleMusicStep(this.nextMusicStep, when);
      this.nextMusicStep++;
    }
  }

  private scheduleMusicStep(stepIdx: number, when: number): void {
    if (!this.ctx || !this.musicGain) return;
    const stepInBar = ((stepIdx % 16) + 16) % 16;
    const barIdx = Math.floor(stepIdx / 16) % BASS_PROGRESSION.length;
    const root = BASS_PROGRESSION[barIdx];

    if (this.musicMode === 'zen') {
      this.scheduleZenStep(stepIdx, stepInBar, root, when);
      return;
    }

    const isGame = this.musicMode === 'game';

    // Quarter-note kick & bar downbeat bass drop
    if (stepInBar % 4 === 0) {
      this.scheduleKick(when, stepInBar === 0, isGame);
    }

    // Crisp snare on beats 2 & 4 (steps 4 & 12)
    if (stepInBar === 4 || stepInBar === 12) {
      this.scheduleSnare(when, isGame ? 1.0 : 0.55);
    }

    // Offbeat & 16th hi-hats
    if (stepInBar % 2 === 1) {
      const openHat = stepInBar % 4 === 2;
      this.scheduleHat(when, (isGame ? 0.055 : 0.025) * (openHat ? 1.25 : 0.85));
    }

    // Driving synthwave bassline
    if (isGame || stepInBar % 2 === 0) {
      const octaveBoost = isGame && stepInBar % 4 === 2 ? 2 : 1;
      const bassLevel = stepInBar === 0 ? 0.2 : isGame ? 0.135 : 0.09;
      this.scheduleBassNote(when, root * octaveBoost, bassLevel, isGame);
    }

    // Shimmering cyber arp
    if ((isGame && stepInBar % 2 === 0) || (!isGame && stepInBar % 4 === 0)) {
      const semi = ARP_SEMITONES[(stepIdx >> 1) % ARP_SEMITONES.length];
      const arpFreq = root * 4 * Math.pow(2, semi / 12);
      this.scheduleArpPluck(when, arpFreq, isGame ? 0.055 : 0.04);
    }
  }

  private scheduleKick(when: number, isDownbeatDrop: boolean, energetic: boolean): void {
    if (!this.ctx || !this.musicGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isDownbeatDrop ? 148 : 122, when);
    osc.frequency.exponentialRampToValueAtTime(isDownbeatDrop ? 36 : 44, when + (isDownbeatDrop ? 0.16 : 0.11));

    const amp = (energetic ? 0.34 : 0.2) * (isDownbeatDrop ? 1.22 : 1);
    gain.gain.setValueAtTime(0.001, when);
    gain.gain.linearRampToValueAtTime(amp, when + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, when + (isDownbeatDrop ? 0.22 : 0.14));

    osc.connect(gain);
    gain.connect(this.musicGain);
    osc.start(when);
    osc.stop(when + 0.24);
  }

  private scheduleSnare(when: number, level: number): void {
    if (!this.ctx || !this.musicGain) return;

    // Snappy body thump
    const body = this.ctx.createOscillator();
    const bGain = this.ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(205, when);
    body.frequency.exponentialRampToValueAtTime(105, when + 0.08);
    bGain.gain.setValueAtTime(0.14 * level, when);
    bGain.gain.exponentialRampToValueAtTime(0.001, when + 0.09);
    body.connect(bGain);
    bGain.connect(this.musicGain);
    body.start(when);
    body.stop(when + 0.1);

    // Crisp noise crack
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2150, when);
      filter.Q.value = 1.0;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.16 * level, when);
      nGain.gain.exponentialRampToValueAtTime(0.001, when + 0.12);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.musicGain);
      noise.start(when);
      noise.stop(when + 0.13);
    }
  }

  private scheduleHat(when: number, level: number): void {
    if (!this.ctx || !this.musicGain || !this.noiseBuffer) return;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(6800, when);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(level, when);
    gain.gain.exponentialRampToValueAtTime(0.001, when + 0.045);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain);
    noise.start(when);
    noise.stop(when + 0.05);
  }

  private scheduleBassNote(when: number, freq: number, level: number, energetic: boolean): void {
    if (!this.ctx || !this.musicGain) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, when);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(energetic ? 680 : 340, when);
    filter.frequency.exponentialRampToValueAtTime(160, when + STEP_SEC * 0.9);
    filter.Q.value = 2.4;

    gain.gain.setValueAtTime(0.001, when);
    gain.gain.linearRampToValueAtTime(level, when + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, when + STEP_SEC * 0.95);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain);
    osc.start(when);
    osc.stop(when + STEP_SEC);
  }

  private scheduleArpPluck(when: number, freq: number, level: number): void {
    if (!this.ctx || !this.musicGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, when);
    gain.gain.setValueAtTime(0.001, when);
    gain.gain.linearRampToValueAtTime(level, when + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, when + 0.16);
    osc.connect(gain);
    gain.connect(this.musicGain);
    osc.start(when);
    osc.stop(when + 0.17);
  }

  private scheduleZenStep(stepIdx: number, stepInBar: number, root: number, when: number): void {
    if (!this.ctx || !this.musicGain) return;
    const combo = this.zenCombo;

    // Layer 0 (always): warm ambient pad swell on bar beats
    if (stepInBar % 8 === 0) {
      for (const mult of [1, 1.5]) {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(root * mult, when);
        gain.gain.setValueAtTime(0.001, when);
        gain.gain.linearRampToValueAtTime(mult === 1 ? 0.12 : 0.06, when + 0.18);
        gain.gain.exponentialRampToValueAtTime(0.001, when + STEP_SEC * 7.8);
        osc.connect(gain);
        gain.connect(this.musicGain);
        osc.start(when);
        osc.stop(when + STEP_SEC * 8);
      }
    }

    // Soft heartbeat kick
    if (stepInBar % 4 === 0) {
      this.scheduleKick(when, stepInBar === 0, false);
    }

    // Layer 1 (combo >= 3): crystalline pentatonic pluck shimmer
    if (combo >= 3 && stepInBar % 4 === 2) {
      const semi = ARP_SEMITONES[(stepIdx >> 2) % ARP_SEMITONES.length];
      this.scheduleArpPluck(when, root * 4 * Math.pow(2, semi / 12), 0.048);
    }

    // Layer 2 (combo >= 7): soft brushed hats & warm octave harmony
    if (combo >= 7) {
      if (stepInBar % 2 === 1) {
        this.scheduleHat(when, 0.022);
      }
      if (stepInBar % 4 === 0) {
        this.scheduleBassNote(when, root * 2, 0.06, false);
      }
    }

    // Layer 3 (combo >= 12): lush ethereal upper harmonic pad
    if (combo >= 12 && stepInBar % 2 === 0) {
      const semi = ARP_SEMITONES[stepIdx % ARP_SEMITONES.length];
      this.scheduleArpPluck(when, root * 8 * Math.pow(2, semi / 12), 0.032);
    }
  }

  public playPacifistStart(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    [523.25, 392.0, 293.66].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const start = now + i * 0.08;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.14, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  }

  public playPacifistClear(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const start = now + i * 0.045;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.17, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.32);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.34);
    });
  }

  public playWarpPortal(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.28);
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(480, now);
    osc2.frequency.exponentialRampToValueAtTime(1440, now + 0.18);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(gain);
    osc2.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc2.start(now);
    osc.stop(now + 0.32);
    osc2.stop(now + 0.32);
  }

  public playMirrorBounce(): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1420, now);
    osc.frequency.exponentialRampToValueAtTime(860, now + 0.08);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playUI(kind: 'click' | 'unlock' | 'tick'): void {
    if (!this.canPlay() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    if (kind === 'unlock') {
      [523.25, 659.25, 1046.5].forEach((freq, i) => {
        if (!this.ctx || !this.masterGain) return;
        const start = now + i * 0.055;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.15, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.22);
        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(start);
        osc.stop(start + 0.24);
      });
      return;
    }

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    if (kind === 'tick') {
      osc.frequency.setValueAtTime(880, now);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.045);
    } else {
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(980, now + 0.045);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.06);
    }
  }
}

export const SoundFX = new SoundFXEngine();

