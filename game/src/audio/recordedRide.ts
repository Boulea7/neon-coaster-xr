import * as THREE from 'three';
import { createWorldPanner } from '../core/spatialAudio.ts';
import type { TrackId } from '../core/worldTypes.ts';

const offsets = {
  wheels: [0, -.25, -.8], wind: [-.7, 1.5, -2.2],
  rain: [3.5, 5, -.6], score: [.7, .9, 1.2],
} as const;
type Layer = keyof typeof offsets;
interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  panner: ReturnType<typeof createWorldPanner>;
  level: number;
}

export class RecordedRide {
  private readonly voices = new Map<Layer, Voice>();
  private readonly abort = new AbortController();
  private readonly position = new THREE.Vector3();
  private nextMix = 0;

  constructor(private readonly ctx: AudioContext, private readonly destination: AudioNode) {
    for (const name of Object.keys(offsets) as Layer[]) void this.load(name);
  }

  private async load(name: Layer): Promise<void> {
    try {
      const response = await fetch('./assets/ride/audio/' + name + '.ogg', { signal: this.abort.signal });
      if (!response.ok) return;
      const buffer = await this.ctx.decodeAudioData(await response.arrayBuffer());
      if (this.abort.signal.aborted) return;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      const panner = createWorldPanner(this.ctx, this.destination, this.position, {refDistance: 4});
      gain.connect(panner?.node ?? this.destination);
      const source = this.ctx.createBufferSource();
      source.buffer = buffer; source.loop = true;
      source.connect(gain); source.start();
      this.voices.set(name, { source, gain, panner, level: 0 });
    } catch { /* The procedural mix covers an unavailable recording or codec. */ }
  }

  get loadedLayers(): Layer[] { return Array.from(this.voices.keys()); }

  get hasScore(): boolean { return this.voices.has('score'); }

  positionEmitters(car: THREE.Object3D): void {
    if (this.ctx.currentTime < this.nextMix) return;
    for (const [name, voice] of this.voices) {
      this.position.fromArray(offsets[name]).applyMatrix4(car.matrixWorld);
      voice.panner?.setPosition(this.position.x, this.position.y, this.position.z);
    }
  }

  mix(track: TrackId, speed: number, lift: boolean, silent: boolean): void {
    const now = this.ctx.currentTime;
    if (!silent && now < this.nextMix) return;
    this.nextMix = now + .045;
    const intensity = Math.min(1, speed / 120);
    const levels = { wheels: .19 + intensity * .27 + (lift ? .1 : 0), wind: .035 + intensity * .51,
      rain: track === 'rainlineCity' ? .24 : 0, score: track === 'rainlineCity' ? .32 : 0 };
    for (const [name, voice] of this.voices) {
      const next = silent ? 0 : levels[name];
      if (Math.abs(next - voice.level) > .002 || (next === 0 && voice.level !== 0)) {
        voice.gain.gain.setTargetAtTime(next, now, .065);
        voice.level = next;
      }
      if (name === 'wheels' && !silent) voice.source.playbackRate.setTargetAtTime(.75 + intensity * .78, now, .12);
    }
  }

  dispose(): void {
    this.abort.abort();
    for (const voice of this.voices.values()) {
      voice.source.stop(); voice.source.disconnect(); voice.gain.disconnect(); voice.panner?.node.disconnect();
    }
    this.voices.clear();
  }
}
