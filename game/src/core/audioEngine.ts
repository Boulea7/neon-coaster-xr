import type {
  ChallengeModeId,
  MusicComposerHandle,
  TargetKind,
  WorldTheme,
} from './worldTypes.ts';

export type MusicComposerFactory = (
  ctx: AudioContext,
  destination: AudioNode,
) => MusicComposerHandle;

// D minor cyberpunk synthwave bass sequence (Hz)
const CYBER_BASS_NOTES = [73.42, 73.42, 87.31, 98.0, 110.0, 98.0, 87.31, 65.41];
// D Lydian magical celesta/harp arpeggio sequence (Hz)
const ARCANE_HARP_NOTES = [293.66, 369.99, 440.0, 554.37, 587.33, 659.25, 554.37, 440.0];

/**
 * 100% procedural WebAudio synthesizer generating velocity-reactive wind rush,
 * rhythmic chain-lift clack, adaptive 2077 synthwave vs. arcane celesta score,
 * and stereo-panned weapon/spell/boost SFX with zero external audio asset fetches.
 */
export class ProceduralAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private composerFactory: MusicComposerFactory | null = null;
  private composer: MusicComposerHandle | null = null;

  private muted = false;
  private theme: WorldTheme = 'cyberpunk';
  private stepAccum = 0;
  private clackAccum = 0;
  private musicStep = 0;

  setMusicComposerFactory(factory: MusicComposerFactory): void {
    this.composerFactory = factory;
    if (this.ctx && this.musicGain) {
      this.composer?.dispose();
      this.composer = factory(this.ctx, this.musicGain);
      this.composer.setTheme(this.theme);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.65, this.ctx.currentTime, 0.04);
    }
  }

  setTheme(theme: WorldTheme): void {
    this.theme = theme;
    this.musicStep = 0;
    this.composer?.setTheme(theme);
  }

  /** Must be triggered from a user interaction gesture (click, touch, trigger, XR start). */
  unlock(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.setupContinuousNodes(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private setupContinuousNodes(ctx: AudioContext): void {
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.65;
    master.connect(ctx.destination);
    this.masterGain = master;

    const musicBus = ctx.createGain();
    musicBus.gain.value = 0.28;
    musicBus.connect(master);
    this.musicGain = musicBus;

    if (this.composerFactory) {
      this.composer = this.composerFactory(ctx, musicBus);
      this.composer.setTheme(this.theme);
    }

    // Synthesize looping pink-ish wind noise buffer once.
    const bufferSize = ctx.sampleRate * 2;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.08) * 1.4;
    }

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuffer;
    noiseSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 320;
    windFilter.Q.value = 0.9;

    const windGain = ctx.createGain();
    windGain.gain.value = 0.0;

    noiseSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);
    noiseSrc.start();

    this.windFilter = windFilter;
    this.windGain = windGain;
  }

  update(
    dt: number,
    speedKmh: number,
    inLift: boolean,
    boostActive: boolean,
    breachActive: boolean,
    paused: boolean,
    combo = 0,
    modeId: ChallengeModeId = 'arcade',
  ): void {
    if (!this.ctx || !this.windFilter || !this.windGain || !this.musicGain) return;
    if (this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    if (paused || this.muted) {
      this.windGain.gain.setTargetAtTime(0, now, 0.08);
      this.composer?.update(dt, {
        speedKmh,
        inLift,
        boostActive,
        breachActive,
        combo,
        paused: true,
        modeId,
      });
      return;
    }

    // Wind rush reacts smoothly to coaster velocity + overdrive boost.
    const speedNorm = Math.min(1.3, Math.max(0, (speedKmh - 25) / 160));
    const targetWindGain = 0.02 + speedNorm * 0.16 + (boostActive ? 0.07 : 0);
    const targetWindFreq =
      (260 + speedNorm * 1150 + (boostActive ? 450 : 0)) * (breachActive ? 0.45 : 1.0);
    this.windGain.gain.setTargetAtTime(targetWindGain, now, 0.08);
    this.windFilter.frequency.setTargetAtTime(targetWindFreq, now, 0.08);

    // Chain-lift mechanical ratchet clacks proportional to climbing speed.
    if (inLift) {
      const clackRate = Math.max(2.2, speedKmh / 14);
      this.clackAccum += dt * clackRate;
      if (this.clackAccum >= 1) {
        this.clackAccum -= 1;
        this.playChainClack();
      }
    } else {
      this.clackAccum = 0;
    }

    // Delegate adaptive soundtrack to external composer when attached, else use built-in pulse.
    if (this.composer) {
      this.composer.update(dt, {
        speedKmh,
        inLift,
        boostActive,
        breachActive,
        combo,
        paused: false,
        modeId,
      });
      return;
    }

    const baseBpm = this.theme === 'cyberpunk' ? 124 : 96;
    const speedBpmBoost = Math.min(26, speedNorm * 22);
    const effectiveBpm = (baseBpm + speedBpmBoost) * (breachActive ? 0.55 : 1.0);
    const stepInterval = 60 / effectiveBpm / 2;

    this.stepAccum += dt;
    if (this.stepAccum >= stepInterval) {
      this.stepAccum -= stepInterval;
      this.triggerMusicStep(breachActive);
    }
  }

  private playChainClack(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.055);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  private triggerMusicStep(breachActive: boolean): void {
    if (!this.ctx || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const step = this.musicStep++ % 16;

    if (this.theme === 'cyberpunk') {
      const freq = CYBER_BASS_NOTES[step % CYBER_BASS_NOTES.length] * (breachActive ? 0.75 : 1.0);
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);

      filter.type = 'lowpass';
      filter.Q.value = 5.5;
      filter.frequency.setValueAtTime(breachActive ? 320 : 920, now);
      filter.frequency.exponentialRampToValueAtTime(160, now + 0.22);

      gain.gain.setValueAtTime(0.32, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.musicGain);
      osc.start(now);
      osc.stop(now + 0.25);

      // Subtle shimmer synth stab every 4 steps.
      if (step % 4 === 0) {
        const pad = this.ctx.createOscillator();
        const padGain = this.ctx.createGain();
        pad.type = 'triangle';
        pad.frequency.setValueAtTime(freq * 4, now);
        padGain.gain.setValueAtTime(0.1, now);
        padGain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
        pad.connect(padGain);
        padGain.connect(this.musicGain);
        pad.start(now);
        pad.stop(now + 0.48);
      }
    } else {
      // Magical celesta + harp arpeggio for Arcane Castle Express.
      const freq = ARCANE_HARP_NOTES[step % ARCANE_HARP_NOTES.length] * (breachActive ? 0.8 : 1.0);
      const osc = this.ctx.createOscillator();
      const overtone = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      overtone.type = 'triangle';
      overtone.frequency.setValueAtTime(freq * 2, now);

      const overGain = this.ctx.createGain();
      overGain.gain.value = 0.22;

      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);

      osc.connect(gain);
      overtone.connect(overGain);
      overGain.connect(gain);
      gain.connect(this.musicGain);

      osc.start(now);
      overtone.start(now);
      osc.stop(now + 0.58);
      overtone.stop(now + 0.58);
    }
  }

  playShot(theme: WorldTheme, pan = 0): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const panner = this.createPanner(pan);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    if (theme === 'cyberpunk') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(1240, now);
      osc.frequency.exponentialRampToValueAtTime(210, now + 0.12);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(1760, now + 0.08);
      osc.frequency.exponentialRampToValueAtTime(620, now + 0.22);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    }

    osc.connect(gain);
    gain.connect(panner);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  playHit(kind: TargetKind, combo: number, pan = 0): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const panner = this.createPanner(pan);
    const pitchScale = 1 + Math.min(combo, 12) * 0.06;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    if (kind === 'boost_gate') {
      this.playBoost();
      return;
    }

    if (kind === 'drone' || kind === 'barrier') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(420 * pitchScale, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.18);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(660 * pitchScale, now);
      osc.frequency.exponentialRampToValueAtTime(1320 * pitchScale, now + 0.2);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    }

    osc.connect(gain);
    gain.connect(panner);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  playBoost(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = this.theme === 'cyberpunk' ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.36);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.45);
  }

  playBreachActivate(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.48);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.55);
  }

  playUiClick(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(780, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.045);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  private createPanner(pan: number): AudioNode {
    if (!this.ctx || !this.masterGain) {
      throw new Error('AudioContext not initialized');
    }
    if (typeof this.ctx.createStereoPanner === 'function') {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      p.connect(this.masterGain);
      return p;
    }
    return this.masterGain;
  }

  dispose(): void {
    this.composer?.dispose();
    this.composer = null;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
