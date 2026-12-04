import type {
  MusicComposerHandle,
  MusicComposerParams,
  WorldTheme,
} from '../core/worldTypes.ts';

export interface BarHarmony {
  readonly bassRoot: number;
  readonly bassOctave: number;
  readonly padChord: ReadonlyArray<number>;
  readonly arpPattern: ReadonlyArray<number>;
  readonly leadPattern: ReadonlyArray<number | null>;
}

/**
 * Rainline City dark synthwave 4-bar D minor progression (Dm -> Bbmaj7 -> Cadd9 -> A7)
 * across 16 sixteenth-note steps per bar (64-step phrase).
 */
export const CYBER_PROGRESSION: ReadonlyArray<BarHarmony> = [
  {
    // Bar 0: D minor
    bassRoot: 73.42, // D2
    bassOctave: 146.83, // D3
    padChord: [146.83, 220.0, 261.63], // D3, A3, C4
    arpPattern: [293.66, 349.23, 440.0, 523.25, 587.33, 440.0, 349.23, 440.0],
    leadPattern: [587.33, null, null, 523.25, 440.0, null, 523.25, null],
  },
  {
    // Bar 1: Bb major 7
    bassRoot: 58.27, // Bb1
    bassOctave: 116.54, // Bb2
    padChord: [116.54, 174.61, 220.0], // Bb2, F3, A3
    arpPattern: [233.08, 293.66, 349.23, 440.0, 466.16, 349.23, 293.66, 349.23],
    leadPattern: [466.16, null, 523.25, null, 587.33, null, 440.0, null],
  },
  {
    // Bar 2: C add9
    bassRoot: 65.41, // C2
    bassOctave: 130.81, // C3
    padChord: [130.81, 196.0, 293.66], // C3, G3, D4
    arpPattern: [261.63, 329.63, 392.0, 493.88, 523.25, 392.0, 329.63, 392.0],
    leadPattern: [523.25, null, 587.33, null, 659.25, null, 587.33, 523.25],
  },
  {
    // Bar 3: A7 dark turnaround
    bassRoot: 55.0, // A1
    bassOctave: 110.0, // A2
    padChord: [110.0, 164.81, 220.0], // A2, E3, A3
    arpPattern: [220.0, 277.18, 329.63, 392.0, 440.0, 392.0, 329.63, 277.18],
    leadPattern: [440.0, null, 523.25, null, 554.37, null, 659.25, null],
  },
];

/**
 * Enchanted Arcane Castle 4-bar mystical 6/8 waltz progression
 * (Em9 -> Cmaj7#11 -> Am9 -> B7b9) across 12 eighth-triplet steps per bar (48-step phrase).
 */
export const ARCANE_PROGRESSION: ReadonlyArray<BarHarmony> = [
  {
    // Bar 0: Em9
    bassRoot: 82.41, // E2
    bassOctave: 164.81, // E3
    padChord: [164.81, 246.94, 369.99], // E3, B3, F#4
    arpPattern: [329.63, 392.0, 493.88, 739.99, 659.25, 493.88], // E4 G4 B4 F#5 E5 B4
    leadPattern: [493.88, null, 659.25, 783.99, 739.99, null, 659.25, null, 987.77, null, 880.0, 739.99],
  },
  {
    // Bar 1: Cmaj7#11 (Lydian shimmer)
    bassRoot: 65.41, // C2
    bassOctave: 130.81, // C3
    padChord: [130.81, 196.0, 329.63], // C3, G3, E4
    arpPattern: [261.63, 392.0, 493.88, 659.25, 739.99, 493.88], // C4 G4 B4 E5 F#5 B4
    leadPattern: [659.25, null, 783.99, 987.77, null, 1174.66, 987.77, null, 783.99, null, 739.99, null],
  },
  {
    // Bar 2: Am9
    bassRoot: 110.0, // A2
    bassOctave: 220.0, // A3
    padChord: [110.0, 246.94, 261.63], // A2, B3, C4
    arpPattern: [220.0, 329.63, 440.0, 523.25, 659.25, 440.0], // A3 E4 A4 C5 E5 A4
    leadPattern: [523.25, null, 659.25, 880.0, 987.77, null, 1046.5, null, 880.0, null, 659.25, null],
  },
  {
    // Bar 3: B7(b9) enchanted cadence
    bassRoot: 61.74, // B1
    bassOctave: 123.47, // B2
    padChord: [123.47, 185.0, 311.13], // B2, F#3, D#4
    arpPattern: [246.94, 311.13, 369.99, 493.88, 622.25, 369.99], // B3 D#4 F#4 B4 D#5 F#4
    leadPattern: [622.25, null, 739.99, 987.77, null, 880.0, 739.99, null, 622.25, null, 493.88, null],
  },
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Returns the canonical scale frequency palette for the requested world theme.
 */
export function getThemeScaleFrequencies(theme: WorldTheme): ReadonlyArray<number> {
  const prog = theme === 'cyberpunk' ? CYBER_PROGRESSION : ARCANE_PROGRESSION;
  const set = new Set<number>();
  for (const bar of prog) {
    set.add(bar.bassRoot);
    for (const f of bar.arpPattern) {
      set.add(f);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

/**
 * Computes normalized musical intensity in [0, 1] based on velocity, combo, boost, lift, and mode.
 */
export function computeIntensityLevel(params: MusicComposerParams): number {
  if (params.paused) {
    return 0;
  }
  const speedNorm = clamp((params.speedKmh - 35) / 145, 0, 1);
  const comboNorm = clamp(params.combo / 12, 0, 1);
  let intensity = speedNorm * 0.62 + comboNorm * 0.28 + (params.boostActive ? 0.25 : 0);
  if (params.inLift) {
    intensity *= 0.45;
  }
  if (params.modeId === 'scenic') {
    intensity = Math.min(0.42, intensity * 0.55 + 0.12);
  } else if (params.modeId === 'time_trial') {
    intensity = Math.min(1, intensity + 0.14);
  }
  return clamp(intensity, 0, 1);
}

/**
 * Computes adaptive BPM for the active world theme and live ride telemetry.
 */
export function computeEffectiveBpm(
  theme: WorldTheme,
  params: MusicComposerParams,
): number {
  const baseBpm = theme === 'cyberpunk' ? 122 : 98;
  const speedNorm = clamp((params.speedKmh - 30) / 155, 0, 1);
  const speedBoost = speedNorm * (theme === 'cyberpunk' ? 22 : 16);
  const modeScale =
    params.modeId === 'time_trial'
      ? 1.08
      : params.modeId === 'scenic'
        ? 0.88
        : 1.0;
  const boostMult = params.boostActive ? 1.06 : 1.0;
  const breachMult = params.breachActive ? 0.56 : 1.0;
  return clamp(
    (baseBpm + speedBoost) * modeScale * boostMult * breachMult,
    46,
    176,
  );
}

/**
 * Procedural multi-layer WebAudio soundtrack composer driving:
 * - Rainline City: dark detuned saw bass, sweeping 16th-note neon arpeggiator,
 *   warm analog pad swells, gated synthwave drums, and high-combo cyber lead.
 * - Arcane Castle: crystalline celesta waltz, plucked enchanted harp, dual-formant
 *   ethereal choir pad, and deep timpani/starlight bell accents.
 *
 * Layered cleanly into the caller's music bus (`destination`) so SFX, wind rush,
 * and chain-lift clacks always remain crisp and unclipped.
 */
export class ProceduralMusicComposer implements MusicComposerHandle {
  private readonly ctx: AudioContext;
  private readonly masterGain: GainNode;
  private readonly toneFilter: BiquadFilterNode;
  private readonly delayNode: DelayNode | null;
  private readonly delayFeedback: GainNode | null;
  private readonly delayFilter: BiquadFilterNode | null;
  private readonly delayWet: GainNode | null;
  private readonly noiseBuffer: AudioBuffer | null;

  private theme: WorldTheme = 'cyberpunk';
  private stepAccum = 0;
  private stepIndex = 0;
  private disposed = false;

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.ctx = ctx;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.82;

    this.toneFilter = ctx.createBiquadFilter();
    this.toneFilter.type = 'lowpass';
    this.toneFilter.frequency.value = 6800;
    this.toneFilter.Q.value = 0.8;

    this.masterGain.connect(this.toneFilter);
    this.toneFilter.connect(destination);

    // Optional filtered stereo shimmer delay bus for cinematic space without external IR assets.
    if (typeof ctx.createDelay === 'function') {
      const delay = ctx.createDelay(1.0);
      delay.delayTime.value = 0.27;

      const dFilter = ctx.createBiquadFilter();
      dFilter.type = 'lowpass';
      dFilter.frequency.value = 2600;

      const feedback = ctx.createGain();
      feedback.gain.value = 0.26;

      const wet = ctx.createGain();
      wet.gain.value = 0.22;

      delay.connect(dFilter);
      dFilter.connect(feedback);
      feedback.connect(delay);
      dFilter.connect(wet);
      wet.connect(this.masterGain);

      this.delayNode = delay;
      this.delayFilter = dFilter;
      this.delayFeedback = feedback;
      this.delayWet = wet;
    } else {
      this.delayNode = null;
      this.delayFilter = null;
      this.delayFeedback = null;
      this.delayWet = null;
    }

    this.noiseBuffer = this.buildSnareNoiseBuffer();
  }

  setTheme(theme: WorldTheme): void {
    if (this.theme !== theme) {
      this.theme = theme;
      this.stepIndex = 0;
      this.stepAccum = 0;
      if (this.delayNode && !this.disposed) {
        const targetDelay = theme === 'cyberpunk' ? 0.24 : 0.34;
        this.delayNode.delayTime.setTargetAtTime(targetDelay, this.ctx.currentTime, 0.12);
      }
    }
  }

  update(dt: number, params: MusicComposerParams): void {
    if (this.disposed || this.ctx.state !== 'running') {
      return;
    }

    const now = this.ctx.currentTime;
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);

    if (params.paused) {
      this.masterGain.gain.setTargetAtTime(0.0, now, 0.08);
      return;
    }

    const intensity = computeIntensityLevel(params);
    const targetGain =
      params.modeId === 'scenic'
        ? 0.68
        : params.breachActive
          ? 0.62
          : 0.78 + intensity * 0.16;
    this.masterGain.gain.setTargetAtTime(targetGain, now, 0.09);

    // Master lowpass filter breathes smoothly with Breach Slow-Mo, lift tension, and boost surges.
    let targetCutoff = this.theme === 'cyberpunk' ? 4200 + intensity * 5800 : 5200 + intensity * 5200;
    if (params.inLift) {
      targetCutoff *= 0.55;
    }
    if (params.boostActive) {
      targetCutoff = 12500;
    }
    if (params.breachActive) {
      targetCutoff = 460;
    }
    this.toneFilter.frequency.setTargetAtTime(targetCutoff, now, 0.08);

    const bpm = computeEffectiveBpm(this.theme, params);
    // Cyberpunk runs 16th-note resolution (4 steps/beat); Arcane runs 6/8 triplet flow (3 steps/beat).
    const stepsPerBeat = this.theme === 'cyberpunk' ? 4 : 3;
    const stepInterval = 60 / bpm / stepsPerBeat;

    this.stepAccum += safeDt;
    let guard = 0;
    while (this.stepAccum >= stepInterval && guard < 3) {
      this.stepAccum -= stepInterval;
      guard++;
      this.triggerStep(this.stepIndex++, params, intensity, stepInterval);
    }
    if (this.stepAccum >= stepInterval * 2) {
      this.stepAccum = 0;
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    try {
      this.masterGain.gain.setValueAtTime(0, this.ctx.currentTime);
    } catch {
      // Ignore if AudioContext is already closed.
    }
    try {
      this.masterGain.disconnect();
      this.toneFilter.disconnect();
      this.delayNode?.disconnect();
      this.delayFilter?.disconnect();
      this.delayFeedback?.disconnect();
      this.delayWet?.disconnect();
    } catch {
      // Ignore disconnect errors on already-torn-down graphs.
    }
  }

  private triggerStep(
    absStep: number,
    params: MusicComposerParams,
    intensity: number,
    stepInterval: number,
  ): void {
    const now = this.ctx.currentTime;
    const pitchMult = params.breachActive ? 0.78 : 1.0;

    if (this.theme === 'cyberpunk') {
      this.triggerCyberStep(absStep, now, params, intensity, stepInterval, pitchMult);
    } else {
      this.triggerArcaneStep(absStep, now, params, intensity, stepInterval, pitchMult);
    }
  }

  private triggerCyberStep(
    absStep: number,
    now: number,
    params: MusicComposerParams,
    intensity: number,
    stepInterval: number,
    pitchMult: number,
  ): void {
    const cycleStep = absStep % 64;
    const barIdx = Math.floor(cycleStep / 16);
    const stepInBar = cycleStep % 16;
    const harmony = CYBER_PROGRESSION[barIdx];

    // 1. Lush analog dark-synth pad chord on bar downbeats.
    if (stepInBar === 0) {
      const barDur = Math.min(3.6, stepInterval * 16.5);
      this.playCyberPad(harmony.padChord, now, barDur, pitchMult, params.modeId === 'scenic' ? 0.14 : 0.1);
    }

    // 2. Driving detuned dark-synthwave bassline on 8th notes (accented off-beat octaves).
    if (stepInBar % 2 === 0) {
      const isOffbeatJump = stepInBar === 6 || stepInBar === 14;
      const freq = (isOffbeatJump ? harmony.bassOctave : harmony.bassRoot) * pitchMult;
      const bassLevel = params.modeId === 'scenic' ? 0.13 : 0.24 + intensity * 0.08;
      this.playCyberBass(freq, now, stepInterval * 1.9, bassLevel, intensity, params.breachActive);
    }

    // 3. Sweeping 16th-note neon arpeggiator (active above cruise speed or combo >= 2).
    const arpActive =
      params.modeId === 'scenic'
        ? stepInBar % 4 === 0
        : !params.inLift && (intensity >= 0.22 || params.combo >= 2 || params.boostActive);
    if (arpActive) {
      const arpNote = harmony.arpPattern[stepInBar % harmony.arpPattern.length] * pitchMult;
      const pan = Math.sin((stepInBar / 16) * Math.PI * 2) * 0.55;
      const arpGain = params.modeId === 'scenic' ? 0.08 : 0.11 + intensity * 0.07;
      this.playCyberArp(arpNote, now, stepInterval * 1.35, arpGain, pan);
    }

    // 4. Procedural 80s synthwave drums (disabled in Scenic mode, softened on lift hill).
    if (params.modeId !== 'scenic' && !params.breachActive) {
      if (stepInBar % 4 === 0) {
        this.playSynthKick(now, params.inLift ? 0.14 : 0.28);
      }
      if (!params.inLift && (stepInBar === 4 || stepInBar === 12)) {
        this.playGatedSnare(now, 0.16 + intensity * 0.07);
      }
      if (!params.inLift && stepInBar % 2 === 1 && (intensity >= 0.45 || params.boostActive)) {
        this.playHiHat(now, 0.055);
      }
    }

    // 5. Soaring cyber lead hook during high combos or Overdrive Boost.
    if (
      params.modeId !== 'scenic' &&
      stepInBar % 2 === 0 &&
      (params.combo >= 5 || params.boostActive)
    ) {
      const leadNote = harmony.leadPattern[(stepInBar / 2) % harmony.leadPattern.length];
      if (leadNote !== null) {
        this.playCyberLead(leadNote * pitchMult, now, stepInterval * 2.4, 0.11);
      }
    }
  }

  private triggerArcaneStep(
    absStep: number,
    now: number,
    params: MusicComposerParams,
    intensity: number,
    stepInterval: number,
    pitchMult: number,
  ): void {
    const cycleStep = absStep % 48;
    const barIdx = Math.floor(cycleStep / 12);
    const stepInBar = cycleStep % 12;
    const harmony = ARCANE_PROGRESSION[barIdx];

    // 1. Ethereal enchanted-castle dual-formant Choir Pad on every bar downbeat.
    if (stepInBar === 0) {
      const barDur = Math.min(4.2, stepInterval * 12.8);
      this.playChoirPad(harmony.padChord, now, barDur, pitchMult, 0.15);

      // Deep orchestral timpani accent on bar start during thrilling segments.
      if (params.modeId !== 'scenic' && !params.inLift && intensity >= 0.3) {
        this.playArcaneTimpani(harmony.bassRoot * pitchMult, now, 0.22);
      }
    }

    // 2. Enchanted plucked harp weaving 6/8 accompaniment.
    if (stepInBar % 2 === 0) {
      const harpNote = harmony.arpPattern[(stepInBar / 2) % harmony.arpPattern.length] * pitchMult;
      const pan = ((stepInBar % 6) / 5 - 0.5) * 0.7;
      this.playEnchantedHarp(harpNote, now, stepInterval * 3.1, 0.13, pan);
    }

    // 3. Crystalline Celesta waltz melody twinkling across the stereo field.
    const celestaNote = harmony.leadPattern[stepInBar % harmony.leadPattern.length];
    if (celestaNote !== null) {
      const pan = Math.cos((stepInBar / 12) * Math.PI * 2) * 0.45;
      const celestaGain = 0.15 + intensity * 0.06;
      this.playCelestaBell(celestaNote * pitchMult, now, stepInterval * 3.6, celestaGain, pan);
    }

    // 4. High-combo / Starlight Surge harmonic sparkle bell (octave above celesta).
    if (
      celestaNote !== null &&
      (params.combo >= 4 || params.boostActive) &&
      stepInBar % 3 === 0
    ) {
      this.playCelestaBell(celestaNote * 2 * pitchMult, now + 0.02, stepInterval * 2.4, 0.065, -0.5);
    }
  }

  private playCyberBass(
    freq: number,
    now: number,
    dur: number,
    level: number,
    intensity: number,
    breachActive: boolean,
  ): void {
    const oscA = this.ctx.createOscillator();
    const oscB = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    oscA.type = 'sawtooth';
    oscB.type = 'sawtooth';
    oscA.frequency.setValueAtTime(freq, now);
    oscB.frequency.setValueAtTime(freq * 1.0035, now); // ~+6 cents Reese thicken

    filter.type = 'lowpass';
    filter.Q.value = 4.2;
    const peakCutoff = breachActive ? 340 : 620 + intensity * 980;
    filter.frequency.setValueAtTime(peakCutoff, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + dur);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(level, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    oscA.start(now);
    oscB.start(now);
    oscA.stop(now + dur + 0.02);
    oscB.stop(now + dur + 0.02);
  }

  private playCyberArp(
    freq: number,
    now: number,
    dur: number,
    level: number,
    pan: number,
  ): void {
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, now);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq * 2.2, now);
    filter.Q.value = 1.6;

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(level, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(filter);
    filter.connect(gain);
    this.routeVoice(gain, pan, true);

    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  private playCyberPad(
    chord: ReadonlyArray<number>,
    now: number,
    dur: number,
    pitchMult: number,
    level: number,
  ): void {
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(980, now);
    filter.frequency.linearRampToValueAtTime(1450, now + dur * 0.5);
    filter.frequency.linearRampToValueAtTime(720, now + dur);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(level, now + Math.min(0.42, dur * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    filter.connect(gain);
    gain.connect(this.masterGain);

    for (let i = 0; i < chord.length; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = i === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(chord[i] * pitchMult * (1 + (i - 1) * 0.002), now);
      osc.connect(filter);
      osc.start(now);
      osc.stop(now + dur + 0.04);
    }
  }

  private playCyberLead(
    freq: number,
    now: number,
    dur: number,
    level: number,
  ): void {
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, now);
    filter.frequency.exponentialRampToValueAtTime(860, now + dur);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(level, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(filter);
    filter.connect(gain);
    this.routeVoice(gain, 0.18, true);

    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  private playSynthKick(now: number, level: number): void {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(142, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.11);

    gain.gain.setValueAtTime(level, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  private playGatedSnare(now: number, level: number): void {
    // Tonal body
    const body = this.ctx.createOscillator();
    const bodyGain = this.ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(195, now);
    body.frequency.exponentialRampToValueAtTime(115, now + 0.08);
    bodyGain.gain.setValueAtTime(level * 0.65, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    body.connect(bodyGain);
    bodyGain.connect(this.masterGain);
    body.start(now);
    body.stop(now + 0.12);

    // Gated noise snap
    if (this.noiseBuffer && typeof this.ctx.createBufferSource === 'function') {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1200;

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(level * 0.72, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

      noise.connect(hp);
      hp.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.15);
    }
  }

  private playHiHat(now: number, level: number): void {
    if (!this.noiseBuffer || typeof this.ctx.createBufferSource !== 'function') {
      return;
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6400;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(level, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.042);

    noise.connect(hp);
    hp.connect(gain);
    gain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 0.048);
  }

  private playCelestaBell(
    freq: number,
    now: number,
    dur: number,
    level: number,
    pan: number,
  ): void {
    const fund = this.ctx.createOscillator();
    const overtone = this.ctx.createOscillator();
    const shimmer = this.ctx.createOscillator();

    const overGain = this.ctx.createGain();
    const shimmerGain = this.ctx.createGain();
    const env = this.ctx.createGain();

    fund.type = 'sine';
    fund.frequency.setValueAtTime(freq, now);

    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2, now);
    overGain.gain.value = 0.24;

    // Subtle 4× crystalline bell ping that decays quickly like a struck celesta plate.
    shimmer.type = 'sine';
    shimmer.frequency.setValueAtTime(freq * 3.99, now);
    shimmerGain.gain.setValueAtTime(0.14, now);
    shimmerGain.gain.exponentialRampToValueAtTime(0.001, now + Math.min(0.14, dur * 0.3));

    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(level, now + 0.005);
    env.gain.exponentialRampToValueAtTime(0.001, now + dur);

    fund.connect(env);
    overtone.connect(overGain);
    overGain.connect(env);
    shimmer.connect(shimmerGain);
    shimmerGain.connect(env);

    this.routeVoice(env, pan, true);

    fund.start(now);
    overtone.start(now);
    shimmer.start(now);
    fund.stop(now + dur + 0.03);
    overtone.stop(now + dur + 0.03);
    shimmer.stop(now + dur + 0.03);
  }

  private playEnchantedHarp(
    freq: number,
    now: number,
    dur: number,
    level: number,
    pan: number,
  ): void {
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(freq * 4.5, now);
    filter.frequency.exponentialRampToValueAtTime(freq * 1.4, now + dur);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(level, now + 0.007);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(filter);
    filter.connect(gain);
    this.routeVoice(gain, pan, true);

    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  private playChoirPad(
    chord: ReadonlyArray<number>,
    now: number,
    dur: number,
    pitchMult: number,
    level: number,
  ): void {
    // Dual vocal formant bandpass filters ("Oo" ~580 Hz + "Ah" ~1160 Hz) + warm lowpass base.
    const formantA = this.ctx.createBiquadFilter();
    formantA.type = 'bandpass';
    formantA.frequency.value = 580;
    formantA.Q.value = 2.6;

    const formantB = this.ctx.createBiquadFilter();
    formantB.type = 'bandpass';
    formantB.frequency.value = 1160;
    formantB.Q.value = 3.0;

    const warmBase = this.ctx.createBiquadFilter();
    warmBase.type = 'lowpass';
    warmBase.frequency.value = 680;

    const voiceBus = this.ctx.createGain();
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(level, now + Math.min(0.65, dur * 0.3));
    env.gain.exponentialRampToValueAtTime(0.001, now + dur);

    voiceBus.connect(formantA);
    voiceBus.connect(formantB);
    voiceBus.connect(warmBase);

    formantA.connect(env);
    formantB.connect(env);
    warmBase.connect(env);

    env.connect(this.masterGain);
    if (this.delayNode) {
      env.connect(this.delayNode);
    }

    for (let i = 0; i < chord.length; i++) {
      const baseFreq = chord[i] * pitchMult;
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(baseFreq * (1 + (i - 1) * 0.0025), now);
      osc.connect(voiceBus);
      osc.start(now);
      osc.stop(now + dur + 0.05);
    }
  }

  private playArcaneTimpani(freq: number, now: number, level: number): void {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 1.15, now);
    osc.frequency.exponentialRampToValueAtTime(freq, now + 0.07);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(level, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.5);
  }

  private routeVoice(source: AudioNode, pan: number, sendToDelay: boolean): void {
    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = clamp(pan, -0.85, 0.85);
      source.connect(panner);
      panner.connect(this.masterGain);
      if (sendToDelay && this.delayNode) {
        panner.connect(this.delayNode);
      }
      return;
    }
    source.connect(this.masterGain);
    if (sendToDelay && this.delayNode) {
      source.connect(this.delayNode);
    }
  }

  private buildSnareNoiseBuffer(): AudioBuffer | null {
    if (typeof this.ctx.createBuffer !== 'function') {
      return null;
    }
    const sampleRate = this.ctx.sampleRate || 44100;
    const length = Math.max(1024, Math.floor(sampleRate * 0.25));
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const channel = buffer.getChannelData(0);
    // Deterministic LCG noise so tests and runtime never rely on non-reproducible state.
    // Neutral Rainline-themed seed after the T04 brand-id收口 (former 0x20771997).
    let seed = 0x5241494e;
    for (let i = 0; i < length; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      channel[i] = (seed / 0xffffffff) * 2 - 1;
    }
    return buffer;
  }
}

/**
 * Factory creating a procedural multi-layer soundtrack composer attached to the given
 * WebAudio context and music bus destination.
 */
export function createMusicComposer(
  ctx: AudioContext,
  destination: AudioNode,
): MusicComposerHandle {
  return new ProceduralMusicComposer(ctx, destination);
}
