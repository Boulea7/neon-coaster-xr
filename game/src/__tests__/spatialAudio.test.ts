import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProceduralAudioEngine } from '../core/audioEngine.ts';
import { createTidepostAudio } from '../audio/tidepostAudio.ts';
import {
  azimuthDegrees,
  cameraPose,
  createWorldPanner,
  updateAudioListener,
} from '../core/spatialAudio.ts';

function makeParam(initial = 0) {
  return {
    value: initial,
    setValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  };
}

function makePannerNode() {
  return {
    connect: vi.fn((node: unknown) => node),
    disconnect: vi.fn(),
    panningModel: '',
    distanceModel: '',
    refDistance: 0,
    maxDistance: 0,
    rolloffFactor: 0,
    pan: makeParam(0),
    positionX: makeParam(0),
    positionY: makeParam(0),
    positionZ: makeParam(0),
  };
}

/** A mock AudioNode whose connect() returns the destination so chains work. */
function makeChainNode(extra: Record<string, unknown> = {}) {
  return { connect: vi.fn((node: unknown) => node), disconnect: vi.fn(), ...extra };
}

interface MockCtxBundle {
  ctx: any;
  panners: ReturnType<typeof makePannerNode>[];
  stereos: ReturnType<typeof makePannerNode>[];
  listeners: Record<string, ReturnType<typeof makeParam>>;
}

function makeMockCtx({ panner = true, stereo = true } = {}): MockCtxBundle {
  const panners: MockCtxBundle['panners'] = [];
  const stereos: MockCtxBundle['stereos'] = [];
  const listeners = {
    positionX: makeParam(0),
    positionY: makeParam(0),
    positionZ: makeParam(0),
    forwardX: makeParam(0),
    forwardY: makeParam(0),
    forwardZ: makeParam(-1),
    upX: makeParam(0),
    upY: makeParam(1),
    upZ: makeParam(0),
  };
  const ctx: any = {
    state: 'running',
    currentTime: 1,
    sampleRate: 44100,
    listener: listeners,
    destination: makeChainNode(),
    createGain: () => makeChainNode({ gain: makeParam(1) }),
    createBiquadFilter: () =>
      makeChainNode({ type: '', frequency: makeParam(1000), Q: makeParam(1) }),
    createDelay: () => makeChainNode({ delayTime: makeParam(0.1) }),
    createOscillator: () =>
      makeChainNode({ type: 'sine', frequency: makeParam(440), start: vi.fn(), stop: vi.fn() }),
    createBuffer: (_channels: number, length: number) => {
      const data = new Float32Array(length);
      return { length, sampleRate: 44100, getChannelData: () => data };
    },
    createBufferSource: () =>
      makeChainNode({
        buffer: null,
        playbackRate: makeParam(1),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      }),
  };
  if (panner) {
    ctx.createPanner = () => {
      const node = makePannerNode();
      panners.push(node);
      return node;
    };
  }
  if (stereo) {
    ctx.createStereoPanner = () => {
      const node = makePannerNode();
      stereos.push(node);
      return node;
    };
  }
  return { ctx, panners, stereos, listeners };
}

function engineWithMockCtx(bundle: MockCtxBundle): ProceduralAudioEngine {
  const audio = new ProceduralAudioEngine();
  const masterGain = { connect: vi.fn(), gain: makeParam(0.65) };
  const musicGain = { connect: vi.fn(), gain: makeParam(0.28) };
  Object.assign(audio, { ctx: bundle.ctx, masterGain, musicGain });
  return audio;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('T20 spatial listener tracking', () => {
  it('pushes the camera world position and -Z forward orientation to AudioListener params', () => {
    const { ctx, listeners } = makeMockCtx();
    const camera = new THREE.PerspectiveCamera(76, 1, 0.05, 1400);
    camera.position.set(0, 1.25, 0.15);
    camera.updateMatrixWorld(true);

    updateAudioListener(ctx as unknown as BaseAudioContext, camera);

    expect(listeners.positionX.value).toBeCloseTo(0, 6);
    expect(listeners.positionY.value).toBeCloseTo(1.25, 6);
    expect(listeners.positionZ.value).toBeCloseTo(0.15, 6);
    expect(listeners.forwardX.value).toBeCloseTo(0, 6);
    expect(listeners.forwardY.value).toBeCloseTo(0, 6);
    expect(listeners.forwardZ.value).toBeCloseTo(-1, 6);
    expect(listeners.upY.value).toBeCloseTo(1, 6);
  });

  it('updates the listener orientation when the rider turns the head', () => {
    const { ctx, listeners } = makeMockCtx();
    const camera = new THREE.PerspectiveCamera(76, 1, 0.05, 1400);
    camera.rotation.y = Math.PI / 2; // Three camera -Z rotates to world -X
    camera.updateMatrixWorld(true);

    updateAudioListener(ctx as unknown as BaseAudioContext, camera);

    expect(listeners.forwardX.value).toBeCloseTo(-1, 5);
    expect(listeners.forwardZ.value).toBeCloseTo(0, 5);
    expect(listeners.upY.value).toBeCloseTo(1, 5);

    const pose = cameraPose(camera);
    expect(pose.forward.x).toBeCloseTo(-1, 5);
    expect(pose.right.x).toBeCloseTo(0, 5);
    expect(pose.right.z).toBeCloseTo(-1, 5);
  });

  it('is a safe no-op on the audio engine before the context exists', () => {
    const audio = new ProceduralAudioEngine();
    expect(() => audio.updateListener(new THREE.PerspectiveCamera())).not.toThrow();
  });
});

describe('T20 world panner construction and azimuth math', () => {
  it('creates an HRTF inverse-distance PannerNode at the source world position', () => {
    const { ctx, panners } = makeMockCtx();
    const destination = { connect: vi.fn() };

    const handle = createWorldPanner(
      ctx as unknown as BaseAudioContext,
      destination as unknown as AudioNode,
      new THREE.Vector3(10, 2, -20),
    );

    expect(handle).not.toBeNull();
    expect(handle?.kind).toBe('panner');
    const panner = panners[0]!;
    expect(panner.panningModel).toBe('HRTF');
    expect(panner.distanceModel).toBe('inverse');
    expect(panner.refDistance).toBe(5);
    expect(panner.positionX.value).toBe(10);
    expect(panner.positionY.value).toBe(2);
    expect(panner.positionZ.value).toBe(-20);
    expect(panner.connect).toHaveBeenCalledWith(destination);

    handle?.setPosition(1, 2, 3);
    expect(panner.positionX.value).toBe(1);
    expect(panner.positionZ.value).toBe(3);
  });

  it('computes signed azimuth that changes as the car passes a fixed point source', () => {
    const ahead = { x: 0, y: 1, z: -10 };
    const facing = { x: 0, y: 0, z: -1 };

    // Source straight ahead of the rider.
    expect(azimuthDegrees(ahead, { x: 0, y: 1.25, z: 0 }, facing)).toBeCloseTo(0, 5);
    // Source on the rider's right (+X world).
    expect(
      azimuthDegrees({ x: 10, y: 1, z: 0 }, { x: 0, y: 1.25, z: 0 }, facing),
    ).toBeCloseTo(90, 5);
    // After the car passes the source, the same fixed source is behind.
    expect(
      azimuthDegrees(ahead, { x: 0, y: 1.25, z: -20 }, facing),
    ).toBeCloseTo(180, 5);
    // A head turn changes the apparent azimuth even without translation.
    expect(
      azimuthDegrees(ahead, { x: 0, y: 1.25, z: 0 }, { x: -1, y: 0, z: 0 }),
    ).toBeCloseTo(90, 5);
  });

  it('falls back to StereoPanner when PannerNode is unavailable', () => {
    const { ctx, panners, stereos } = makeMockCtx({ panner: false });
    const destination = { connect: vi.fn() };

    const handle = createWorldPanner(
      ctx as unknown as BaseAudioContext,
      destination as unknown as AudioNode,
      { x: 3, y: 1, z: -4 },
    );

    expect(handle?.kind).toBe('stereo');
    expect(panners).toHaveLength(0);
    expect(stereos).toHaveLength(1);
    expect(stereos[0]!.connect).toHaveBeenCalledWith(destination);
  });

  it('falls back to a passthrough gain when neither panner API exists', () => {
    const { ctx } = makeMockCtx({ panner: false, stereo: false });
    const destination = { connect: vi.fn() };
    const handle = createWorldPanner(
      ctx as unknown as BaseAudioContext,
      destination as unknown as AudioNode,
      { x: 1, y: 1, z: 1 },
    );
    expect(handle?.kind).toBe('passthrough');
    expect(() => handle?.node.connect(destination as unknown as AudioNode)).not.toThrow();
  });
});

describe('T20 engine and Tidepost spatial cue routing', () => {
  it('routes playHit through an HRTF panner at the hit world point and tracks the listener', () => {
    const bundle = makeMockCtx();
    const audio = engineWithMockCtx(bundle);
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 1.25, 0.15);
    camera.updateMatrixWorld(true);
    audio.updateListener(camera);

    audio.playHit('drone', 2, 0.1, new THREE.Vector3(4, 1.5, -12));

    expect(bundle.panners).toHaveLength(1);
    const panner = bundle.panners[0]!;
    expect(panner.panningModel).toBe('HRTF');
    expect(panner.positionX.value).toBe(4);
    expect(panner.positionY.value).toBe(1.5);
    expect(panner.positionZ.value).toBe(-12);
    expect(bundle.listeners.positionY.value).toBeCloseTo(1.25, 6);
  });

  it('uses the stereo fallback pan for world cues when createPanner is missing', () => {
    const bundle = makeMockCtx({ panner: false });
    const audio = engineWithMockCtx(bundle);

    audio.playShot('cyberpunk', -0.6, new THREE.Vector3(-5, 1, -8));

    expect(bundle.panners).toHaveLength(0);
    // The engine creates one event stereo panner (the mock context has no
    // other stereo users on the bare ProceduralAudioEngine graph).
    expect(bundle.stereos.length).toBeGreaterThanOrEqual(1);
    const eventPanner = bundle.stereos.at(-1)!;
    expect(eventPanner.pan.value).toBeCloseTo(-0.6, 6);
  });

  it('does not throw when the context has no panning nodes at all', () => {
    const bundle = makeMockCtx({ panner: false, stereo: false });
    const audio = engineWithMockCtx(bundle);
    expect(() => audio.playHit('wraith', 0, 0, new THREE.Vector3(1, 1, -1))).not.toThrow();
    expect(() => audio.playShot('arcane', 0, new THREE.Vector3(0, 1, -3))).not.toThrow();
  });

  it('routes Tidepost stamp and press cues through spatial panners at board positions', () => {
    const bundle = makeMockCtx();
    const tide = createTidepostAudio(
      bundle.ctx as unknown as BaseAudioContext,
      bundle.ctx.destination as unknown as AudioNode,
    );
    // The tide score starts paused; an update with stopped=false opens output.
    tide.update(0.016, 0.1, 30, false);

    tide.stamp(1, 2, { x: 8, y: 1.2, z: -6 });
    tide.press(-0.5, 2.1, { x: -3, y: 1.1, z: -4 });

    // Construction creates fixed StereoPanner slots; the two world cues add
    // exactly two PannerNodes at the supplied positions.
    expect(bundle.panners).toHaveLength(2);
    expect(bundle.panners[0]!.positionX.value).toBe(8);
    expect(bundle.panners[0]!.positionZ.value).toBe(-6);
    expect(bundle.panners[1]!.positionX.value).toBe(-3);
    expect(bundle.panners[1]!.positionZ.value).toBe(-4);
    expect(bundle.panners.every((p) => p.panningModel === 'HRTF')).toBe(true);

    expect(() => tide.dispose()).not.toThrow();
  });

  it('keeps the legacy fixed-slot stereo path for Tidepost cues without a world position', () => {
    const bundle = makeMockCtx();
    const tide = createTidepostAudio(
      bundle.ctx as unknown as BaseAudioContext,
      bundle.ctx.destination as unknown as AudioNode,
    );
    tide.update(0.016, 0.1, 30, false);
    const stereoBefore = bundle.stereos.length;

    tide.stamp(2, 2);
    tide.press(0.3, 2.2);

    // No new PannerNodes; the existing stereo slot graph is reused.
    expect(bundle.panners).toHaveLength(0);
    expect(bundle.stereos.length).toBe(stereoBefore);
    expect(() => tide.dispose()).not.toThrow();
  });
});
