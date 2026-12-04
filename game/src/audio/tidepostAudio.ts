import { stereoPosition } from './rideSoundscape.ts';
import { createWorldPanner } from '../core/spatialAudio.ts';

const RATE = 22050;
const TAU = Math.PI * 2;
const REFERENCE_MIDI = 62;
const REFERENCE_HZ = 293.664768;

/** World-space cue position shared with the Three.js scene (T20). */
export interface TidepostSpatialPosition {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

type Voice = 'buoy' | 'string' | 'water' | 'stamp';

// Ratios and decays describe the individual vibrating modes of each original instrument.
const INSTRUMENTS: Record<Voice, { attack: number; length: number; modes: number[][] }> = {
  buoy: { attack: 0.007, length: 1.7, modes: [[1, 0.53, 2.8], [2.71, 0.24, 5.1], [4.16, 0.15, 7.4], [6.23, 0.08, 12]] },
  string: { attack: 0.019, length: 1.9, modes: [[1, 0.58, 2.1], [2.003, 0.23, 3.1], [3, 0.12, 4.8], [4.009, 0.07, 7]] },
  water: { attack: 0.004, length: 0.94, modes: [[1, 0.71, 5.8], [1.504, 0.18, 7.8], [3.075, 0.11, 12]] },
  stamp: { attack: 0.004, length: 0.7, modes: [[1, 0.51, 7.9], [2, 0.27, 8.4], [3.008, 0.16, 12], [6.1, 0.06, 24]] },
};

const PHRASES = [
  [50, 0, 57, 0, 54, 0, 59, 57],
  [57, 0, 0, 64, 0, 62, 0, 0],
  [74, 0, 69, 0, 0, 76, 0, 73],
  [62, 0, 57, 0, 54, 0, 50, 0],
];
const SECTION_VOICES: Voice[] = ['buoy', 'string', 'water', 'buoy'];
const SECTION_GAIN = [0.27, 0.20, 0.27, 0.24];

function makeInstrument(ctx: BaseAudioContext, voice: Voice): AudioBuffer {
  const spec = INSTRUMENTS[voice];
  const buffer = ctx.createBuffer(1, Math.ceil(spec.length * RATE), RATE);
  const data = buffer.getChannelData(0);
  for (const [ratio, strength, decay] of spec.modes) {
    for (let i = 0; i < data.length; i++) {
      const t = i / RATE;
      data[i] += strength * Math.sin(TAU * REFERENCE_HZ * ratio * t) * Math.exp(-decay * t);
    }
  }
  for (let i = 0; i < data.length; i++) {
    data[i] *= (1 - Math.exp(-i / (spec.attack * RATE))) * Math.min(1, (data.length - i) / (RATE * 0.045));
  }
  return buffer;
}

/** A felt pad hitting paper, followed by the lighter click of the spring return. */
function makePress(ctx: BaseAudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, Math.ceil(RATE * 0.078), RATE);
  const data = buffer.getChannelData(0);
  let seed = 0x5d632d1b;
  for (let i = 0; i < data.length; i++) {
    const t = i / RATE;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const grit = seed / 0x80000000 - 1;
    const pad = 0.67 * Math.sin(TAU * 174 * t) + 0.20 * Math.sin(TAU * 437 * t) + 0.13 * grit;
    const impact = pad * (1 - Math.exp(-t * 1250)) * Math.exp(-t * 123);
    const rebound = Math.max(0, t - 0.039);
    const spring = (0.34 * Math.sin(TAU * 797 * rebound) + 0.07 * grit)
      * (1 - Math.exp(-rebound * 1450)) * Math.exp(-rebound * 190);
    data[i] = (impact + spring) * Math.min(1, (data.length - i - 1) / 72);
  }
  return buffer;
}

function makeSurf(ctx: BaseAudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(2, RATE * 6, RATE);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let seed = channel ? 0x85fcd12a : 0xb053d2f9;
    let swell = 0;
    let foam = 0;
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = seed / 0x80000000 - 1;
      swell += 0.024 * (white - swell);
      foam += 0.25 * (white - foam);
      const phase = i / data.length;
      const crest = Math.sin(Math.PI * phase) ** 2;
      const spray = 0.58 + 0.42 * Math.sin(TAU * (phase * 2 + channel * 0.067));
      data[i] = crest * (1.38 * swell + spray * (foam - swell) * 0.8);
    }
  }
  return buffer;
}

type TideBank = { voices: Record<Voice, AudioBuffer>; surf: AudioBuffer; press: AudioBuffer };
const banks = new WeakMap<BaseAudioContext, TideBank>();

function bankFor(ctx: BaseAudioContext): TideBank {
  let bank = banks.get(ctx);
  if (!bank) {
    bank = {
      voices: { buoy: makeInstrument(ctx, 'buoy'), string: makeInstrument(ctx, 'string'), water: makeInstrument(ctx, 'water'), stamp: makeInstrument(ctx, 'stamp') },
      surf: makeSurf(ctx),
      press: makePress(ctx),
    };
    banks.set(ctx, bank);
  }
  return bank;
}

/** Original four-phrase score. The return to the harbour restates its departure bell an octave up. */
export function createTidepostAudio(ctx: BaseAudioContext, destination: AudioNode) {
  const bank = bankFor(ctx);
  const output = ctx.createGain();
  const surfLevel = ctx.createGain();
  const surf = ctx.createBufferSource();
  const echoes = ctx.createGain();
  output.gain.value = 0;
  surfLevel.gain.value = 0;
  echoes.gain.value = 0;
  output.connect(destination);
  surf.buffer = bank.surf;
  surf.loop = true;
  surf.connect(surfLevel).connect(output);
  surf.start();
  const nodes: AudioNode[] = [output, surf, surfLevel, echoes];
  // Close hand sounds stay dry, including inside the grotto.
  const pressPositions = [-0.32, 0, 0.32].map((pan) => {
    const panner = stereoPosition(ctx, pan);
    panner.connect(output);
    nodes.push(panner);
    return panner;
  });
  const positions = [-0.53, 0, 0.51].map((pan) => {
    const panner = stereoPosition(ctx, pan);
    panner.connect(output);
    panner.connect(echoes);
    nodes.push(panner);
    return panner;
  });
  for (const [seconds, side, level] of [[0.114, -0.62, 0.49], [0.247, 0.72, 0.26]]) {
    const delay = ctx.createDelay(0.3);
    const wall = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    const pan = stereoPosition(ctx, side);
    delay.delayTime.value = seconds;
    wall.type = 'lowpass';
    wall.frequency.value = 2200;
    gain.gain.value = level;
    echoes.connect(delay).connect(wall).connect(pan).connect(gain).connect(output);
    nodes.push(delay, wall, pan, gain);
  }
  const playing = new Set<AudioBufferSourceNode>();
  let previousSection = -1;
  let paused = true;
  let disposed = false;
  let elapsed = 0;
  let step = 0;

  function play(
    buffer: AudioBuffer,
    rate: number,
    time: number,
    level: number,
    destination: AudioNode,
    onEnded?: () => void,
  ): void {
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    gain.gain.value = level;
    source.connect(gain).connect(destination);
    playing.add(source);
    source.onended = () => {
      playing.delete(source);
      source.disconnect();
      gain.disconnect();
      onEnded?.();
    };
    source.start(time);
  }

  function note(
    voice: Voice,
    midi: number,
    time: number,
    level: number,
    position: number,
    destination?: AudioNode,
    onEnded?: () => void,
  ): void {
    play(
      bank.voices[voice],
      2 ** ((midi - REFERENCE_MIDI) / 12),
      time,
      level,
      destination ?? positions[position],
      onEnded,
    );
  }

  /**
   * Play a one-shot through a world-space HRTF point panner (T20). The panner
   * is disconnected when the source finishes so repeated stamps/presses do
   * not leave nodes in the graph. Falls back to the dry output when the
   * context has no panning node.
   */
  function playSpatial(
    buffer: AudioBuffer,
    rate: number,
    time: number,
    level: number,
    world: TidepostSpatialPosition,
  ): void {
    const handle = createWorldPanner(ctx, output, world);
    if (!handle) {
      play(buffer, rate, time, level, output);
      return;
    }
    play(buffer, rate, time, level, handle.node, () => {
      try {
        handle.node.disconnect();
      } catch {
        // Node already disconnected by context teardown.
      }
    });
  }

  function quiet(time: number): void {
    output.gain.setTargetAtTime(0, time, 0.014);
    for (const voice of playing) voice.stop(time + 0.1);
  }

  return {
    update(dt: number, u: number, speedKmh: number, stopped: boolean, time = ctx.currentTime): void {
      if (disposed) return;
      if (stopped !== paused) {
        paused = stopped;
        if (paused) quiet(time);
        else output.gain.setTargetAtTime(1, time, 0.06);
      }
      if (paused) return;
      const section = u < 0.32 ? 0 : u < 0.65 ? 1 : u < 0.90 ? 2 : 3;
      const beat = (section === 2 ? 0.49 : 0.72) - Math.min(0.09, Math.max(0, speedKmh) / 1800);
      if (section !== previousSection) {
        previousSection = section;
        elapsed = beat;
        step = 0;
        surfLevel.gain.setTargetAtTime([0.20, 0.58, 0.15, 0.25][section], time, 0.6);
        echoes.gain.setTargetAtTime(section === 2 ? 0.85 : 0.12, time, 0.18);
      }
      elapsed += Math.min(0.10, Math.max(0, dt));
      if (elapsed < beat) return;
      elapsed %= beat;
      const pitch = PHRASES[section][step % 8];
      if (pitch) note(SECTION_VOICES[section], pitch, time, SECTION_GAIN[section], step % 3);
      // Leave the cliff open for wind and the wheel bed. Low fifths anchor the harbour and cavern.
      if (step % 8 === 0 && section !== 1) note('string', section === 2 ? 45 : 50, time, 0.16, 1);
      step++;
    },
    reset(time = ctx.currentTime): void {
      if (disposed) return;
      quiet(time);
      paused = true;
      previousSection = -1;
      elapsed = 0;
      step = 0;
    },
    press(pan: number, time = ctx.currentTime, world?: TidepostSpatialPosition | null): void {
      if (disposed || paused) return;
      if (world) {
        playSpatial(bank.press, 1, time, 0.86, world);
        return;
      }
      const position = pan < -0.16 ? 0 : pan > 0.16 ? 2 : 1;
      play(bank.press, 1, time, 0.86, pressPositions[position]);
    },
    stamp(
      count: number,
      time = ctx.currentTime,
      world?: TidepostSpatialPosition | null,
      _pan = 0,
    ): void {
      if (disposed || paused || count < 1 || count > 3) return;
      const pitches = count === 1 ? [74] : count === 2 ? [74, 78] : [74, 78, 81, 86];
      if (!world) {
        pitches.forEach((pitch, i) => note('stamp', pitch, time + i * 0.098, 0.51, 1));
        return;
      }
      // All stamp notes of one collection share a single point panner at the
      // postmark board's world position; disconnect after the final note tail.
      const handle = createWorldPanner(ctx, output, world);
      if (!handle) {
        pitches.forEach((pitch, i) => note('stamp', pitch, time + i * 0.098, 0.51, 1));
        return;
      }
      pitches.forEach((pitch, i) => {
        const isLast = i === pitches.length - 1;
        note(
          'stamp',
          pitch,
          time + i * 0.098,
          0.51,
          1,
          handle.node,
          isLast
            ? () => {
                try {
                  handle.node.disconnect();
                } catch {
                  // Context teardown may already have disconnected the node.
                }
              }
            : undefined,
        );
      });
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      const now = ctx.currentTime;
      quiet(now);
      const disconnect = () => {
        for (const node of nodes) node.disconnect();
      };
      if (ctx.state === 'running') surf.onended = disconnect;
      else disconnect();
      surf.stop(now + 0.1);
    },
  };
}
