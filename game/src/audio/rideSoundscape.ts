import type { TrackZone } from '../core/worldTypes.ts';

const SAMPLE_RATE = 24000;
const TAU = Math.PI * 2;
const limit = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));

/** Early WebKit versions can still play the stereo buffers without a panner node. */
export function stereoPosition(ctx: BaseAudioContext, pan = 0): StereoPannerNode | GainNode {
  if (typeof ctx.createStereoPanner !== 'function') return ctx.createGain();
  const panner = ctx.createStereoPanner();
  panner.pan.value = pan;
  return panner;
}

/** Original stereo excitation for the wheels, slipstream and brake fins. Crossfade the loop seam. */
function makeNoise(ctx: BaseAudioContext): AudioBuffer {
  const frames = SAMPLE_RATE * 2;
  const overlap = 960;
  const buffer = ctx.createBuffer(2, frames, SAMPLE_RATE);
  for (let channel = 0; channel < 2; channel++) {
    const raw = new Float32Array(frames + overlap);
    let seed = channel === 0 ? 0x923ba381 : 0x79c8037f;
    let slow = 0;
    let fast = 0;
    for (let i = 0; i < raw.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = seed / 0x80000000 - 1;
      slow += 0.017 * (white - slow);
      fast += 0.16 * (white - fast);
      raw[i] = slow * 1.9 + fast * 0.78 + white * 0.15;
    }
    const data = buffer.getChannelData(channel);
    data.set(raw.subarray(0, frames));
    for (let i = 0; i < overlap; i++) {
      const blend = i / overlap;
      data[i] = raw[frames + i] * (1 - blend) + raw[i] * blend;
    }
  }
  return buffer;
}

/** Two bogies cross each rail joint. On the lift, the pawl snaps shut and bounces once. */
function makeImpacts(ctx: BaseAudioContext, lift: boolean): AudioBuffer {
  const buffer = ctx.createBuffer(2, Math.round(SAMPLE_RATE * (lift ? 0.31 : 1.0)), SAMPLE_RATE);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    const impacts = lift ? [[0.008, 0.67], [0.038, 0.21]] : [[0.011, 0.84], [0.186, 0.61]];
    for (const [offset, strength] of impacts) {
      const start = Math.round((offset + channel * 0.0027) * SAMPLE_RATE);
      const duration = Math.min(data.length - start, Math.round(SAMPLE_RATE * (lift ? 0.09 : 0.135)));
      for (let i = 0; i < duration; i++) {
        const t = i / SAMPLE_RATE;
        const body = Math.sin(TAU * (lift ? 425 : 96) * t) * Math.exp(-t * (lift ? 78 : 46));
        const ring = Math.sin(TAU * (lift ? 1133 : 303) * t) * Math.exp(-t * 57);
        const edge = Math.sin(TAU * (lift ? 2243 : 1076) * t) * Math.exp(-t * 250);
        const envelope = (1 - Math.exp(-t * 1050)) * Math.min(1, (duration - i) / 40);
        data[start + i] += strength * envelope * (body * 0.53 + ring * 0.27 + edge * 0.20);
      }
    }
  }
  return buffer;
}

interface Layer {
  source: AudioBufferSourceNode;
  level: GainNode;
}

/** A fixed-size graph; motion only changes AudioParams, even on very long rides. */
export class RideSoundscape {
  private readonly output: GainNode;
  private readonly room: GainNode;
  private readonly nodes: AudioNode[] = [];
  private readonly layers: Layer[] = [];
  private readonly targets = new WeakMap<AudioParam, number>();
  private readonly air: Layer;
  private readonly wheels: Layer;
  private readonly brakes: Layer;
  private readonly joints: Layer;
  private readonly pawl: Layer;
  private readonly airFilter: BiquadFilterNode;
  private readonly wheelFilter: BiquadFilterNode;
  private readonly brakeFilter: BiquadFilterNode;
  private readonly brakePan: StereoPannerNode | GainNode;
  private lastTime = -Infinity;
  private lastSpeed = 0;
  private lastZone: TrackZone | undefined;
  private paused = true;
  private disposed = false;

  constructor(private readonly ctx: BaseAudioContext, destination: AudioNode) {
    const dry = ctx.createGain();
    this.output = ctx.createGain();
    this.output.gain.value = 0;
    dry.connect(this.output);
    this.output.connect(destination);
    this.room = ctx.createGain();
    this.room.gain.value = 0;
    const roomFilter = this.filter('lowpass', 1750, 0.65);
    dry.connect(roomFilter).connect(this.room);
    this.nodes.push(dry, this.output, this.room);
    for (const [seconds, stereo, level] of [[0.047, -0.71, 0.65], [0.092, 0.67, 0.46], [0.153, 0.18, 0.22]]) {
      const delay = ctx.createDelay(0.2);
      const pan = stereoPosition(ctx, stereo);
      const gain = ctx.createGain();
      delay.delayTime.value = seconds;
      gain.gain.value = level;
      this.room.connect(delay).connect(pan).connect(gain).connect(this.output);
      this.nodes.push(delay, pan, gain);
    }
    const noise = makeNoise(ctx);
    this.airFilter = this.filter('lowpass', 800, 0.60);
    this.wheelFilter = this.filter('bandpass', 110, 0.78);
    this.brakeFilter = this.filter('bandpass', 1800, 1.45);
    this.brakePan = stereoPosition(ctx);
    this.nodes.push(this.brakePan);
    this.airFilter.connect(dry);
    this.wheelFilter.connect(dry);
    this.brakeFilter.connect(this.brakePan).connect(dry);
    this.air = this.loop(noise, this.airFilter, 0);
    this.wheels = this.loop(noise, this.wheelFilter, 0.77);
    this.brakes = this.loop(noise, this.brakeFilter, 1.43);
    this.joints = this.loop(makeImpacts(ctx, false), dry, 0);
    this.pawl = this.loop(makeImpacts(ctx, true), dry, 0.05);
  }

  private filter(type: BiquadFilterType, frequency: number, q: number): BiquadFilterNode {
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    this.nodes.push(filter);
    return filter;
  }

  private loop(buffer: AudioBuffer, destination: AudioNode, offset: number): Layer {
    const source = this.ctx.createBufferSource();
    const level = this.ctx.createGain();
    source.buffer = buffer;
    source.loop = true;
    level.gain.value = 0;
    source.connect(level).connect(destination);
    source.start(this.ctx.currentTime, offset);
    const layer = { source, level };
    this.layers.push(layer);
    this.nodes.push(source, level);
    return layer;
  }

  private approach(param: AudioParam, target: number, time: number, smoothing: number): void {
    const previous = this.targets.get(param);
    // Keep a steady section off the browser's audio command queue. Sub-percent changes are inaudible.
    if (previous !== undefined && Math.abs(target - previous) < Math.max(0.0001, Math.abs(target) * 0.004)) return;
    this.targets.set(param, target);
    param.setTargetAtTime(target, time, smoothing);
  }

  setPaused(paused: boolean, time = this.ctx.currentTime): void {
    if (this.disposed || this.paused === paused) return;
    this.paused = paused;
    this.output.gain.setTargetAtTime(paused ? 0 : 1, time, paused ? 0.014 : 0.055);
    this.lastTime = -Infinity;
  }

  update(
    speedKmh: number,
    zone: TrackZone,
    lateralG: number,
    grade: number,
    boost: boolean,
    breach: boolean,
    paused: boolean,
    time = this.ctx.currentTime,
  ): void {
    if (this.disposed) return;
    this.setPaused(paused, time);
    if (paused || (time - this.lastTime < 1 / 32 && this.lastZone === zone)) return;
    const speed = Number.isFinite(speedKmh) ? limit(speedKmh, 0, 325) : 0;
    const elapsed = time - this.lastTime;
    const deceleration = elapsed > 0 && elapsed < 0.4 ? (this.lastSpeed - speed) / elapsed / 3.6 : 0;
    this.lastSpeed = speed;
    this.lastTime = time;
    this.lastZone = zone;
    const motion = limit(speed / 22);
    const velocity = limit(speed / 150, 0, 1.35);
    const bend = Number.isFinite(lateralG) ? limit(lateralG, -3, 3) : 0;
    const slope = Number.isFinite(grade) ? limit(grade, -1, 1) : 0;
    const stationBrake = zone === 'station' ? limit(speed / 42) : 0;
    const brake = Math.max(stationBrake, Math.abs(slope) < 0.23 ? limit((deceleration - 1.8) / 6) : 0);
    const flange = limit((Math.abs(bend) - 0.4) / 2.6) * velocity;
    this.approach(this.air.level.gain, motion * (0.058 + velocity ** 1.6 * 0.38 + (boost ? 0.075 : 0)), time, 0.16);
    this.approach(this.airFilter.frequency, (440 + 4450 * velocity + Math.max(0, -slope) * 530) * (breach ? 0.42 : 1), time, 0.16);
    this.approach(this.wheels.level.gain, motion * (0.27 + velocity * 0.40), time, 0.08);
    this.approach(this.wheelFilter.frequency, 64 + velocity * 151, time, 0.08);
    this.approach(this.brakes.level.gain, motion * (brake * 0.53 + flange * 0.32), time, 0.09);
    this.approach(this.brakeFilter.frequency, 850 + velocity * 1150 + flange * 1200, time, 0.09);
    if ('pan' in this.brakePan) {
      this.approach(this.brakePan.pan, limit(bend * 0.25, -0.64, 0.64), time, 0.12);
    }
    // A ten-metre rail panel and 1.75 m bogie spacing are encoded in the one-second joint loop.
    this.approach(this.joints.source.playbackRate, limit(speed / 36, 0.15, 6), time, 0.09);
    this.approach(this.joints.level.gain, motion * (0.082 + 0.085 * velocity), time, 0.07);
    this.approach(this.pawl.source.playbackRate, limit(speed / 19, 0.35, 2.2), time, 0.075);
    this.approach(this.pawl.level.gain, zone === 'lift' ? motion * 0.32 : 0, time, 0.035);
    this.approach(this.room.gain, zone === 'tunnel' ? 0.60 : 0, time, zone === 'tunnel' ? 0.24 : 0.22);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const { source } of this.layers) source.stop();
    for (const node of this.nodes) node.disconnect();
  }
}
