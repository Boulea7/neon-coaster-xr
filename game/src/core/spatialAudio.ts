import * as THREE from 'three';

/**
 * Spatial audio foundation for T20.
 *
 * The game previously placed one-shot cues through `StereoPannerNode` using a
 * screen-space pan scalar. This module adds real 3D point sources
 * (`PannerNode` with HRTF binaural rendering and inverse-distance attenuation)
 * whose `AudioListener` is driven every frame from the Three.js camera world
 * pose, so azimuth and distance of cues change as the coaster car and rider
 * move. On runtimes without `createPanner` (older WebKit / minimal mock
 * contexts) it transparently falls back to `StereoPannerNode`; if even that
 * is missing the caller connects voices directly.
 *
 * Coordinate convention: all positions are Three.js world coordinates and the
 * Web Audio listener uses the same space. A Three camera looks down its local
 * -Z with +Y up, which matches the AudioListener default forward (0,0,-1)
 * and up (0,1,0).
 */

export interface SpatialPannerHandle {
  /** Node that source voices should connect into. */
  readonly node: AudioNode;
  /** Which panning implementation backs the handle. */
  readonly kind: 'panner' | 'stereo' | 'passthrough';
  /** Move the point source to a new world position. */
  setPosition(x: number, y: number, z: number): void;
}

export interface CreateWorldPannerOptions {
  /** Distance at which gain starts dropping (metres). */
  refDistance?: number;
  /** Maximum distance for the inverse distance model (metres). */
  maxDistance?: number;
  /** Distance rolloff factor. */
  rolloffFactor?: number;
  /** Request HRTF binaural panning (default true); false forces equal-power. */
  hrtf?: boolean;
}

interface ListenerAudioParams {
  positionX?: AudioParam;
  positionY?: AudioParam;
  positionZ?: AudioParam;
  forwardX?: AudioParam;
  forwardY?: AudioParam;
  forwardZ?: AudioParam;
  upX?: AudioParam;
  upY?: AudioParam;
  upZ?: AudioParam;
  setPosition?: (x: number, y: number, z: number) => void;
  setOrientation?: (
    fx: number, fy: number, fz: number,
    ux: number, uy: number, uz: number,
  ) => void;
}

interface PannerPositionable {
  positionX?: AudioParam;
  positionY?: AudioParam;
  positionZ?: AudioParam;
  setPosition?: (x: number, y: number, z: number) => void;
}

const listenerPos = new THREE.Vector3();
const listenerQuat = new THREE.Quaternion();
const listenerForward = new THREE.Vector3();
const listenerUp = new THREE.Vector3();

function setListenerPosition(listener: AudioListener, x: number, y: number, z: number): void {
  const l = listener as AudioListener & ListenerAudioParams;
  if (l.positionX && l.positionY && l.positionZ) {
    l.positionX.value = x;
    l.positionY.value = y;
    l.positionZ.value = z;
  } else if (typeof l.setPosition === 'function') {
    l.setPosition(x, y, z);
  }
}

function setListenerOrientation(
  listener: AudioListener,
  fx: number, fy: number, fz: number,
  ux: number, uy: number, uz: number,
): void {
  const l = listener as AudioListener & ListenerAudioParams;
  if (l.forwardX && l.forwardY && l.forwardZ && l.upX && l.upY && l.upZ) {
    l.forwardX.value = fx;
    l.forwardY.value = fy;
    l.forwardZ.value = fz;
    l.upX.value = ux;
    l.upY.value = uy;
    l.upZ.value = uz;
  } else if (typeof l.setOrientation === 'function') {
    l.setOrientation(fx, fy, fz, ux, uy, uz);
  }
}

/**
 * Push the current Three.js camera world pose into the Web Audio listener.
 * Call once per rendered frame before audio cues are scheduled.
 */
export function updateAudioListener(ctx: BaseAudioContext, camera: THREE.Camera): void {
  camera.getWorldPosition(listenerPos);
  camera.getWorldQuaternion(listenerQuat);
  listenerForward.set(0, 0, -1).applyQuaternion(listenerQuat).normalize();
  listenerUp.set(0, 1, 0).applyQuaternion(listenerQuat).normalize();

  setListenerPosition(ctx.listener, listenerPos.x, listenerPos.y, listenerPos.z);
  setListenerOrientation(
    ctx.listener,
    listenerForward.x, listenerForward.y, listenerForward.z,
    listenerUp.x, listenerUp.y, listenerUp.z,
  );
}

function setPannerPosition(panner: PannerNode, x: number, y: number, z: number): void {
  const p = panner as PannerNode & PannerPositionable;
  if (p.positionX && p.positionY && p.positionZ) {
    p.positionX.value = x;
    p.positionY.value = y;
    p.positionZ.value = z;
  } else if (typeof p.setPosition === 'function') {
    p.setPosition(x, y, z);
  }
}

/**
 * Create a world-space point panner connected to `destination`.
 * Returns `null` only when the context exposes neither Panner nor StereoPanner
 * nor Gain (extremely minimal mock); callers then connect voices directly.
 */
export function createWorldPanner(
  ctx: BaseAudioContext,
  destination: AudioNode,
  position: { readonly x: number; readonly y: number; readonly z: number },
  options: CreateWorldPannerOptions = {},
): SpatialPannerHandle | null {
  if (typeof ctx.createPanner === 'function') {
    const panner = ctx.createPanner();
    try {
      panner.panningModel = options.hrtf === false ? 'equalpower' : 'HRTF';
    } catch {
      // Some mock/partial implementations reject the enum assignment; the
      // node still works with its default panning model.
    }
    panner.distanceModel = 'inverse';
    panner.refDistance = options.refDistance ?? 5;
    panner.maxDistance = options.maxDistance ?? 220;
    panner.rolloffFactor = options.rolloffFactor ?? 1;
    setPannerPosition(panner, position.x, position.y, position.z);
    panner.connect(destination);
    return {
      node: panner,
      kind: 'panner',
      setPosition(x, y, z) {
        setPannerPosition(panner, x, y, z);
      },
    };
  }

  if (typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.value = 0;
    panner.connect(destination);
    return {
      node: panner,
      kind: 'stereo',
      // Stereo fallback pan is set by the caller from the camera-relative
      // geometry at cue time (see ProceduralAudioEngine.createEventPanner).
      setPosition() {},
    };
  }

  if (typeof ctx.createGain === 'function') {
    const gain = ctx.createGain();
    gain.connect(destination);
    return { node: gain, kind: 'passthrough', setPosition() {} };
  }

  return null;
}

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Signed azimuth in degrees of a source relative to a listener pose.
 * `0` = straight ahead, positive = listener's right, +/-180 = behind.
 * Pure function used by the spatial regression tests and the stereo fallback.
 */
export function azimuthDegrees(
  source: Vec3Like,
  listenerPosition: Vec3Like,
  listenerForward: Vec3Like,
  listenerUp: Vec3Like = { x: 0, y: 1, z: 0 },
): number {
  const dx = source.x - listenerPosition.x;
  const dy = source.y - listenerPosition.y;
  const dz = source.z - listenerPosition.z;
  // Right axis = forward × up (Three.js camera convention).
  const rx = listenerForward.y * listenerUp.z - listenerForward.z * listenerUp.y;
  const ry = listenerForward.z * listenerUp.x - listenerForward.x * listenerUp.z;
  const rz = listenerForward.x * listenerUp.y - listenerForward.y * listenerUp.x;
  const forwardDot = dx * listenerForward.x + dy * listenerForward.y + dz * listenerForward.z;
  const rightDot = dx * rx + dy * ry + dz * rz;
  return (Math.atan2(rightDot, forwardDot) * 180) / Math.PI;
}

/** Snapshot of a camera pose as plain vectors (for tests and fallback math). */
export function cameraPose(camera: THREE.Camera): {
  position: THREE.Vector3;
  forward: THREE.Vector3;
  up: THREE.Vector3;
  right: THREE.Vector3;
} {
  const position = camera.getWorldPosition(new THREE.Vector3());
  const quat = camera.getWorldQuaternion(new THREE.Quaternion());
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(quat).normalize();
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat).normalize();
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(quat).normalize();
  return { position, forward, up, right };
}
