import * as THREE from 'three';
import { RecordedRide } from '../audio/recordedRide.ts';
import { RideSoundscape } from '../audio/rideSoundscape.ts';
import { createTidepostAudio } from '../audio/tidepostAudio.ts';
import { RAINLINE_CITY_TRACK_ID } from './trackIds.ts';
import { createWorldPanner, updateAudioListener } from './spatialAudio.ts';
import type {
  ChallengeModeId,
  MusicComposerHandle,
  TargetKind,
  TrackId,
  TrackZone,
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

/** Routes ride mechanics, the track's score and interaction cues through one muteable output. */
export class ProceduralAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ride: RideSoundscape | null = null;
  private recordings: RecordedRide | null = null;
  private tidepost: ReturnType<typeof createTidepostAudio> | null = null;
  private trackId: TrackId = RAINLINE_CITY_TRACK_ID;
  private musicGain: GainNode | null = null;
  private composerFactory: MusicComposerFactory | null = null;
  private composer: MusicComposerHandle | null = null;

  private muted = false;
  private interrupted = false;
  private theme: WorldTheme = 'cyberpunk';
  private stepAccum = 0;
  private musicStep = 0;

  setMusicComposerFactory(factory: MusicComposerFactory): void {
    this.composerFactory = factory;
    if (this.ctx && this.musicGain && !this.tidepost) {
      this.composer?.dispose();
      this.composer = factory(this.ctx, this.musicGain);
      this.composer.setTheme(this.theme);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  /**
   * T20: track the rider camera pose on the Web Audio listener so HRTF point
   * sources (shots, hits, postmarks) move azimuth/distance with the car.
   * Safe before the AudioContext exists; `unlock()` creates the context and
   * the next frame's call populates the listener.
   */
  updateListener(camera: THREE.Camera, car?: THREE.Object3D): void {
    if (car) this.recordings?.positionEmitters(car);
    if (this.ctx) updateAudioListener(this.ctx, camera);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyOutputLevel();
  }

  /** System overlays may stop the render loop while the Web Audio clock keeps running. */
  setInterrupted(interrupted: boolean): void {
    if (this.interrupted === interrupted) return;
    this.interrupted = interrupted;
    this.applyOutputLevel();
    if (interrupted) this.update(0, 0, false, false, false, true);
  }

  private applyOutputLevel(): void {
    if (!this.masterGain || !this.ctx) return;
    const gain = this.masterGain.gain;
    const now = this.ctx.currentTime;
    gain.cancelScheduledValues(now);
    if (this.interrupted) gain.setValueAtTime(0, now);
    else gain.setTargetAtTime(this.muted ? 0 : 0.65, now, 0.04);
  }

  setTheme(theme: WorldTheme): void {
    this.theme = theme;
    this.musicStep = 0;
    this.composer?.setTheme(theme);
  }

  get loadedLayers(): readonly string[] { return this.recordings?.loadedLayers ?? []; }

  setTrack(trackId: TrackId): void {
    if (this.trackId === trackId) return;
    this.recordings?.mix(this.trackId, 0, false, true);
    this.trackId = trackId;
    this.ride?.setPaused(true);
    this.selectScore();
  }

  resetRide(): void {
    this.recordings?.mix(this.trackId, 0, false, true);
    this.ride?.setPaused(true);
    this.tidepost?.reset();
    this.stepAccum = 0;
    this.musicStep = 0;
  }

  playPostmark(count: number, worldPosition?: THREE.Vector3 | null, pan = 0): void {
    if (!this.muted && this.ctx?.state === 'running') {
      this.tidepost?.stamp(count, this.ctx.currentTime, worldPosition ?? undefined, pan);
    }
  }

  private selectScore(): void {
    this.composer?.dispose();
    this.tidepost?.dispose();
    this.composer = null;
    this.tidepost = null;
    if (!this.ctx || !this.musicGain) return;
    this.stepAccum = 0;
    this.musicStep = 0;
    if (this.trackId === 'tidepost') {
      this.tidepost = createTidepostAudio(this.ctx, this.musicGain);
    } else if (this.composerFactory) {
      this.composer = this.composerFactory(this.ctx, this.musicGain);
      this.composer.setTheme(this.theme);
    }
  }

  /** Must be triggered from a user interaction gesture (click, touch, trigger, XR start). */
  unlock(): void {
    if (this.interrupted || typeof window === 'undefined') return;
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
    master.gain.value = this.muted || this.interrupted ? 0 : 0.65;
    master.connect(ctx.destination);
    this.masterGain = master;

    const musicBus = ctx.createGain();
    musicBus.gain.value = 0.28;
    musicBus.connect(master);
    this.musicGain = musicBus;

    this.ride = new RideSoundscape(ctx, master);
    this.recordings = new RecordedRide(ctx, master);
    this.selectScore();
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
    zone: TrackZone = inLift ? 'lift' : 'scenic',
    lateralG = 0,
    grade = 0,
    u = 0,
  ): void {
    if (!this.ctx || this.ctx.state !== 'running' || !this.musicGain) return;
    const silent = paused || this.muted || this.interrupted;
    this.recordings?.mix(this.trackId, speedKmh, inLift, silent);
    this.ride?.update(speedKmh, zone, lateralG, grade, boostActive, breachActive, silent);
    if (this.tidepost) {
      this.tidepost.update(dt, u, speedKmh, silent);
      return;
    }
    if (this.composer) {
      this.composer.update(dt, {
        speedKmh, inLift, boostActive, breachActive, combo, paused: silent || (this.trackId === RAINLINE_CITY_TRACK_ID && Boolean(this.recordings?.hasScore)), modeId,
      });
      return;
    }
    if (silent) return;

    const speedNorm = Math.min(1.3, Math.max(0, (speedKmh - 25) / 160));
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

  playShot(theme: WorldTheme, pan = 0, worldPosition?: THREE.Vector3 | null): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    if (this.tidepost) {
      this.tidepost.press(pan, this.ctx.currentTime, worldPosition ?? undefined);
      return;
    }
    const now = this.ctx.currentTime;
    const panner = this.createEventPanner(pan, worldPosition);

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

  playHit(
    kind: TargetKind,
    combo: number,
    pan = 0,
    worldPosition?: THREE.Vector3 | null,
  ): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const panner = this.createEventPanner(pan, worldPosition);
    const pitchScale = 1 + Math.min(combo, 12) * 0.06;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    if (kind === 'boost_gate') {
      this.playBoost();
      return;
    }

    if (kind === 'frog') {
      // D-T18 optional contract: an original two-blip Milk Frog ribbit,
      // spatialized at the stall like the other world hit cues.
      const ribbit = (start: number, fromHz: number, toHz: number, duration: number): void => {
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(fromHz * pitchScale, start);
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, toHz * pitchScale), start + duration);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.22, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
        osc.connect(gain);
        gain.connect(panner);
        osc.start(start);
        osc.stop(start + duration + 0.02);
      };
      ribbit(now, 190, 120, 0.11);
      ribbit(now + 0.13, 165, 95, 0.14);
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

  /**
   * Route a one-shot cue through a real 3D point panner when a world position
   * is known (T20 HRTF path), otherwise through the legacy stereo pan. The
   * spatial handle's PannerNode is connected to the master bus by
   * `createWorldPanner`; the returned node is what the voice gain connects to.
   */
  private createEventPanner(pan: number, worldPosition?: THREE.Vector3 | null): AudioNode {
    if (!this.ctx || !this.masterGain) {
      throw new Error('AudioContext not initialized');
    }
    if (worldPosition) {
      const handle = createWorldPanner(this.ctx, this.masterGain, worldPosition);
      if (handle) {
        if (handle.kind === 'stereo' && 'pan' in handle.node) {
          (handle.node as StereoPannerNode).pan.value = Math.max(-1, Math.min(1, pan));
        }
        return handle.node;
      }
    }
    return this.createStereoPanner(pan);
  }

  private createStereoPanner(pan: number): AudioNode {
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
    this.recordings?.dispose();
    this.recordings = null;
    this.ride?.dispose();
    this.ride = null;
    this.tidepost?.dispose();
    this.tidepost = null;
    this.composer?.dispose();
    this.composer = null;
    this.musicGain = null;
    this.masterGain = null;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
