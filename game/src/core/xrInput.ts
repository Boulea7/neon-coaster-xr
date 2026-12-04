import * as THREE from 'three';
import type { CockpitHud3D, CockpitHudAction } from './cockpitHud3d.ts';
import type { InteractiveTarget, WorldTheme } from './worldTypes.ts';

export interface AimRay {
  origin: THREE.Vector3;
  direction: THREE.Vector3;
  source: 'controller-0' | 'controller-1' | 'gaze' | 'pointer';
}

export interface TargetRaycastResult {
  target: InteractiveTarget;
  hitPoint: THREE.Vector3;
  distance: number;
}

export interface XrInputCallbacks {
  onFireRay(ray: AimRay): void;
  onSqueezeBreach(): void;
  onHudAction(action: CockpitHudAction): void;
}

/**
 * Structural shape of the Chromium/WebXR gamepad haptic actuator exposed as
 * `Gamepad.hapticActuators[i].pulse(intensity, durationMs)`. The project's
 * DOM lib typings only model the newer standard `vibrationActuator.playEffect`,
 * so the WebXR pulse surface is described structurally and reached via casts.
 */
export interface WebXrHapticActuator {
  pulse?: (intensity: number, durationMs: number) => unknown;
  playEffect?: (type: string, params?: Record<string, number>) => unknown;
}

/** Minimal gamepad shape used by the haptic bus (standard Gamepad or XR source gamepad). */
export interface HapticGamepadLike {
  connected?: boolean;
  hapticActuators?: ReadonlyArray<WebXrHapticActuator | null | undefined>;
  vibrationActuator?: WebXrHapticActuator | null;
}

/** Named gameplay feedback events mapped to tactile patterns (T19). */
export type HapticEventName =
  | 'shot_hit'
  | 'postmark_stamp'
  | 'boost_gate'
  | 'dive'
  | 'mail_delivered'
  | 'breach_activate'
  | 'hud_confirm';

export interface HapticPattern {
  /** Vibration strength in [0, 1]. */
  readonly intensity: number;
  /** Pulse length in milliseconds. */
  readonly durationMs: number;
  /** Number of extra pulses after the first (for double/triple taps). */
  readonly repeats?: number;
  /** Gap between pulses in milliseconds. */
  readonly gapMs?: number;
}

/**
 * Tuned tactile language for the ride: crisp shot ticks, a two-tap stamp,
 * a long boost-gate rumble, a short dive thump and celebratory delivery taps.
 * Real-device feel is validated in the T07 headset acceptance campaign.
 */
export const HAPTIC_PATTERNS: Readonly<Record<HapticEventName, HapticPattern>> = {
  shot_hit: { intensity: 0.32, durationMs: 55 },
  postmark_stamp: { intensity: 0.62, durationMs: 80, repeats: 1, gapMs: 110 },
  boost_gate: { intensity: 0.85, durationMs: 240 },
  dive: { intensity: 0.5, durationMs: 170 },
  mail_delivered: { intensity: 0.7, durationMs: 110, repeats: 2, gapMs: 120 },
  breach_activate: { intensity: 0.45, durationMs: 160 },
  hud_confirm: { intensity: 0.22, durationMs: 35 },
};

export type HapticGamepadProvider = () => ReadonlyArray<HapticGamepadLike | null | undefined>;

function defaultHapticGamepadProvider(): ReadonlyArray<HapticGamepadLike | null | undefined> {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return [];
  }
  try {
    return Array.from(navigator.getGamepads() as ReadonlyArray<Gamepad | null>) as unknown as
      ReadonlyArray<HapticGamepadLike | null>;
  } catch {
    return [];
  }
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/**
 * Best-effort gamepad haptic player with capability detection and silent
 * degradation. Every pulse is wrapped so a missing/unsupported/failing
 * actuator can never interrupt the render loop or gameplay.
 */
export class GamepadHapticBus {
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private disposed = false;

  constructor(private readonly provider: HapticGamepadProvider = defaultHapticGamepadProvider) {}

  /** All currently reachable actuators that can fire a vibration effect. */
  getActuators(): WebXrHapticActuator[] {
    const actuators: WebXrHapticActuator[] = [];
    let gamepads: ReadonlyArray<HapticGamepadLike | null | undefined>;
    try {
      gamepads = this.provider();
    } catch {
      return actuators;
    }
    for (const gamepad of gamepads) {
      if (!gamepad) continue;
      for (const actuator of gamepad.hapticActuators ?? []) {
        if (actuator && typeof actuator.pulse === 'function') {
          actuators.push(actuator);
        }
      }
      // Standard Gamepad Haptics API fallback (e.g. desktop Chrome).
      const standard = gamepad.vibrationActuator;
      if (standard && typeof standard.playEffect === 'function' && typeof standard.pulse !== 'function') {
        actuators.push(standard);
      }
    }
    return actuators;
  }

  /** True when at least one pulse-capable actuator is reachable right now. */
  isSupported(): boolean {
    return this.getActuators().length > 0;
  }

  /**
   * Play a pattern on every reachable actuator. Returns the number of
   * actuators that received the immediate pulse (0 = no haptic hardware).
   * Repeat pulses are scheduled with timers and cancelled on dispose.
   */
  playPattern(pattern: HapticPattern): number {
    if (this.disposed) return 0;
    const actuators = this.getActuators();
    const intensity = clampUnit(pattern.intensity);
    const durationMs = Math.max(1, Math.round(pattern.durationMs));
    for (const actuator of actuators) {
      this.fire(actuator, intensity, durationMs);
    }

    const repeats = Math.max(0, Math.floor(pattern.repeats ?? 0));
    const gapMs = Math.max(0, Math.round(pattern.gapMs ?? durationMs));
    for (let repeat = 1; repeat <= repeats; repeat += 1) {
      const timer = setTimeout(() => {
        this.timers.delete(timer);
        if (this.disposed) return;
        for (const actuator of this.getActuators()) {
          this.fire(actuator, intensity, durationMs);
        }
      }, repeat * gapMs);
      this.timers.add(timer);
    }
    return actuators.length;
  }

  /** Play the tuned pattern for a named gameplay event. */
  trigger(event: HapticEventName): number {
    return this.playPattern(HAPTIC_PATTERNS[event]);
  }

  private fire(actuator: WebXrHapticActuator, intensity: number, durationMs: number): void {
    try {
      if (typeof actuator.pulse === 'function') {
        actuator.pulse(intensity, durationMs);
        return;
      }
      if (typeof actuator.playEffect === 'function') {
        void actuator.playEffect('dual-rumble', {
          duration: durationMs,
          weakMagnitude: intensity * 0.6,
          strongMagnitude: intensity,
        });
      }
    } catch {
      // Haptics are purely additive feedback; swallow hardware/runtime errors.
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const timer of this.timers) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }
}

/**
 * The exact XR input surface this build consumes (T21 honesty contract).
 * Code, the Android Manifest permissions and store/README claims must stay
 * aligned with this table: hand pinch and eye tracking are requested as an
 * optional WebXR feature / declared as PICO permissions but are NOT read by
 * the game yet (experimental T31, device-gated).
 */
export const IMPLEMENTED_XR_INPUT_CAPABILITIES = {
  /** Up to two PICO 6DoF motion controllers with target rays. */
  motionControllerRay: true,
  /** `selectstart` fires the aim ray (trigger). */
  controllerSelect: true,
  /** `squeezestart` triggers Breach Slow-Mo (grip). */
  controllerSqueeze: true,
  /** Gamepad hapticActuators / vibrationActuator feedback (T19, runtime-detected). */
  controllerHaptics: true,
  /** HMD center-gaze ray fallback when no controller is active. */
  centerGazeFallback: true,
  /** Desktop pointer drag-look and tap-to-shoot. */
  desktopPointerAim: true,
  /** Hand-tracking pinch rays are not consumed in this build (T31). */
  handTrackingPinch: false,
  /** Eye-gaze aiming/dwell is not consumed in this build (T31). */
  eyeTrackingAim: false,
} as const;

/** Live, testable snapshot of the input controller state (T21). */
export interface XrInputState {
  /** Whether a WebXR session is currently presenting. */
  readonly presenting: boolean;
  /** Number of XR target-ray controller slots created (always 2). */
  readonly controllerSlots: number;
  /** Number of controller slots that have fired a `connected` event. */
  readonly connectedControllers: number;
  /** The aim source used by the latest `getActiveAimRay()` call. */
  readonly activeAimSource: AimRay['source'];
  /** True when the active aim is the HMD center-gaze fallback. */
  readonly gazeFallback: boolean;
  /** Whether a pulse-capable gamepad actuator is reachable right now. */
  readonly hapticsAvailable: boolean;
  /** A live XR input source exposes a hand skeleton (API availability only). */
  readonly xrHandApiAvailable: boolean;
  /** A live XR input source exposes eye-gaze pose (API availability only). */
  readonly xrEyeApiAvailable: boolean;
  /** This build actually consumes hand pinch input (always false until T31). */
  readonly handPinchConsumed: boolean;
  /** This build actually consumes eye-gaze input (always false until T31). */
  readonly eyeGazeConsumed: boolean;
}

/**
 * Unified input controller handling:
 * 1. PICO Space Pro WebXR motion controllers: target-ray `selectstart` fires
 *    the aim ray, `squeezestart` triggers Breach Slow-Mo, and gamepad
 *    hapticActuators deliver the T19 tactile event language.
 * 2. Seated HMD center-gaze reticle fallback when no XR controller is connected
 *    (no dwell/auto-fire; firing still comes from select / Space / tap).
 * 3. Desktop/WebView mouse & touch look-around + tap-to-shoot aiming.
 *
 * NOTE: hand-tracking pinch rays and eye-gaze input are NOT consumed yet; the
 * session only requests the `hand-tracking` optional feature. Experimental
 * eye/hand adaptation is tracked separately as T31 (P2, device-gated).
 */
export class XrInputController {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly cameraRig: THREE.Group;
  private readonly callbacks: XrInputCallbacks;

  private readonly controllers: THREE.XRTargetRaySpace[] = [];
  private readonly controllerLines: THREE.Line[] = [];
  private readonly controllerConnected: [boolean, boolean] = [false, false];

  // Floating 3D gaze / lock-on reticle in world space for XR feedback.
  readonly lockReticle: THREE.Group;
  private readonly reticleRingMat: THREE.MeshBasicMaterial;
  private readonly raycaster = new THREE.Raycaster();

  // Desktop look-around & pointer state
  private pointerDown = false;
  private pointerDragging = false;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private pointerLastX = 0;
  private pointerLastY = 0;
  private lookYaw = 0;
  private lookPitch = 0;

  private readonly tmpOrigin = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpTargetPos = new THREE.Vector3();
  private readonly tmpToTarget = new THREE.Vector3();
  private readonly tmpHitPoint = new THREE.Vector3();
  private readonly tmpPointerNdc = new THREE.Vector2();

  private activeControllerIndex = -1;
  /** Explicitly tracked current aim source so the gaze fallback is observable (T21). */
  private activeAimSource: AimRay['source'] = 'gaze';
  private hoveredHudAction: CockpitHudAction | null = null;
  private readonly boundHandlers: Array<() => void> = [];

  /** Tactile feedback bus (T19); no-op when no pulse-capable gamepad exists. */
  readonly haptics: GamepadHapticBus;

  constructor(
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    cameraRig: THREE.Group,
    callbacks: XrInputCallbacks,
  ) {
    this.renderer = renderer;
    this.camera = camera;
    this.cameraRig = cameraRig;
    this.callbacks = callbacks;
    this.haptics = new GamepadHapticBus(() => this.collectHapticGamepads());

    this.lockReticle = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(0.11, 0.145, 24);
    this.reticleRingMat = new THREE.MeshBasicMaterial({
      color: 0x56f3ff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(ringGeo, this.reticleRingMat);
    ringMesh.renderOrder = 950;
    this.lockReticle.add(ringMesh);
    this.lockReticle.visible = false;

    this.setupXrControllers();
    this.setupPointerListeners();
  }

  private setupXrControllers(): void {
    for (let i = 0; i < 2; i++) {
      const controller = this.renderer.xr.getController(i);
      const lineGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 0, -45),
      ]);
      const lineMat = new THREE.LineBasicMaterial({
        color: 0x56f3ff,
        transparent: true,
        opacity: 0.72,
      });
      const line = new THREE.Line(lineGeo, lineMat);
      line.visible = false;
      controller.add(line);

      controller.addEventListener('connected', () => {
        this.controllerConnected[i] = true;
        this.activeControllerIndex = i;
        line.visible = true;
      });
      controller.addEventListener('disconnected', () => {
        this.controllerConnected[i] = false;
        line.visible = false;
        if (this.activeControllerIndex === i) {
          this.activeControllerIndex = this.controllerConnected[1 - i] ? 1 - i : -1;
        }
      });
      controller.addEventListener('selectstart', () => {
        this.activeControllerIndex = i;
        const ray = this.getControllerRay(i);
        this.callbacks.onFireRay(ray);
      });
      controller.addEventListener('squeezestart', () => {
        this.callbacks.onSqueezeBreach();
      });

      this.cameraRig.add(controller);
      this.controllers.push(controller);
      this.controllerLines.push(line);
    }
  }

  private setupPointerListeners(): void {
    const dom = this.renderer.domElement;

    const onPointerDown = (e: PointerEvent) => {
      if (this.renderer.xr.isPresenting) return;
      this.pointerDown = true;
      this.pointerDragging = false;
      this.pointerDownX = e.clientX;
      this.pointerDownY = e.clientY;
      this.pointerLastX = e.clientX;
      this.pointerLastY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (this.renderer.xr.isPresenting) return;
      if (!this.pointerDown) return;
      const dx = e.clientX - this.pointerLastX;
      const dy = e.clientY - this.pointerLastY;
      this.pointerLastX = e.clientX;
      this.pointerLastY = e.clientY;

      const totalMove = Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY);
      if (totalMove > 7) {
        this.pointerDragging = true;
      }

      if (this.pointerDragging) {
        this.lookYaw = THREE.MathUtils.clamp(this.lookYaw - dx * 0.0035, -0.95, 0.95);
        this.lookPitch = THREE.MathUtils.clamp(this.lookPitch - dy * 0.003, -0.45, 0.58);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (this.renderer.xr.isPresenting || !this.pointerDown) return;
      const wasDrag = this.pointerDragging;
      this.pointerDown = false;
      this.pointerDragging = false;
      if (!wasDrag) {
        const rect = dom.getBoundingClientRect();
        this.tmpPointerNdc.set(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1,
        );
        this.raycaster.setFromCamera(this.tmpPointerNdc, this.camera);
        this.callbacks.onFireRay({
          origin: this.raycaster.ray.origin.clone(),
          direction: this.raycaster.ray.direction.clone().normalize(),
          source: 'pointer',
        });
      }
    };

    const onPointerCancel = () => { this.pointerDown = false; };
    dom.addEventListener('pointercancel', onPointerCancel);
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    this.boundHandlers.push(() => {
      dom.removeEventListener('pointercancel', onPointerCancel);
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    });
  }

  setTheme(theme: WorldTheme): void {
    const hex = theme === 'cyberpunk' ? 0x56f3ff : theme === 'maritime' ? 0xc2e8dc : 0xffd875;
    this.reticleRingMat.color.setHex(hex);
    for (const line of this.controllerLines) {
      (line.material as THREE.LineBasicMaterial).color.setHex(hex);
    }
  }

  getHoveredHudAction(): CockpitHudAction | null {
    return this.hoveredHudAction;
  }

  /**
   * Gather haptic-capable gamepads from both the standard Gamepad API and the
   * active WebXR session's input sources (Chromium exposes XR controller
   * haptics on `XRInputSource.gamepad.hapticActuators`).
   */
  private collectHapticGamepads(): HapticGamepadLike[] {
    const gamepads: HapticGamepadLike[] = [];
    if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
      try {
        for (const gamepad of navigator.getGamepads()) {
          if (gamepad) {
            gamepads.push(gamepad as unknown as HapticGamepadLike);
          }
        }
      } catch {
        // Gamepad enumeration can throw in restricted WebViews; XR sources below still work.
      }
    }
    const session = this.renderer.xr.getSession?.();
    if (session) {
      for (const source of session.inputSources) {
        const gamepad = (source as XRInputSource).gamepad;
        if (gamepad) {
          gamepads.push(gamepad as unknown as HapticGamepadLike);
        }
      }
    }
    return gamepads;
  }

  /** Fire a named tactile event on connected controllers; silently degrades without haptics. */
  pulseHaptic(event: HapticEventName): number {
    return this.haptics.trigger(event);
  }

  /** Whether at least one pulse-capable actuator is currently reachable. */
  hasHaptics(): boolean {
    return this.haptics.isSupported();
  }

  getCenterGazeRay(): AimRay {
    const origin = new THREE.Vector3();
    const direction = new THREE.Vector3(0, 0, -1);
    this.camera.getWorldPosition(origin);
    this.camera.getWorldQuaternion(this.tmpQuat);
    direction.applyQuaternion(this.tmpQuat).normalize();
    return { origin, direction, source: 'gaze' };
  }

  private getControllerRay(index: number): AimRay {
    const ctrl = this.controllers[index];
    const origin = new THREE.Vector3();
    const direction = new THREE.Vector3(0, 0, -1);
    ctrl.getWorldPosition(origin);
    ctrl.getWorldQuaternion(this.tmpQuat);
    direction.applyQuaternion(this.tmpQuat).normalize();
    return {
      origin,
      direction,
      source: index === 0 ? 'controller-0' : 'controller-1',
    };
  }

  /** Gets the current active aim ray (preferred active XR controller, else HMD/camera gaze). */
  getActiveAimRay(): AimRay {
    if (this.renderer.xr.isPresenting && this.activeControllerIndex >= 0) {
      this.activeAimSource = this.activeControllerIndex === 0 ? 'controller-0' : 'controller-1';
      return this.getControllerRay(this.activeControllerIndex);
    }
    this.activeAimSource = 'gaze';
    return this.getCenterGazeRay();
  }

  /** Current aim source without recomputing the ray. */
  getActiveAimSource(): AimRay['source'] {
    return this.activeAimSource;
  }

  /**
   * Snapshot of live input capabilities and fallback state (T21). The
   * `*Consumed` flags deliberately mirror IMPLEMENTED_XR_INPUT_CAPABILITIES
   * so callers/tests can prove the game never claims hand/eye input it does
   * not read.
   */
  getInputState(): XrInputState {
    let xrHandApiAvailable = false;
    let xrEyeApiAvailable = false;
    const session = this.renderer.xr.getSession?.() ?? null;
    if (session) {
      for (const source of session.inputSources) {
        const xrSource = source as XRInputSource & {
          hand?: unknown;
          eyeGaze?: unknown;
        };
        if (xrSource.hand) xrHandApiAvailable = true;
        if (xrSource.eyeGaze) xrEyeApiAvailable = true;
      }
    }
    return {
      presenting: Boolean(this.renderer.xr.isPresenting),
      controllerSlots: this.controllers.length,
      connectedControllers: this.controllerConnected.filter(Boolean).length,
      activeAimSource: this.activeAimSource,
      gazeFallback: this.activeAimSource === 'gaze',
      hapticsAvailable: this.haptics.isSupported(),
      xrHandApiAvailable,
      xrEyeApiAvailable,
      handPinchConsumed: IMPLEMENTED_XR_INPUT_CAPABILITIES.handTrackingPinch,
      eyeGazeConsumed: IMPLEMENTED_XR_INPUT_CAPABILITIES.eyeTrackingAim,
    };
  }

  /** Tests whether an aim ray intersects the 3D cockpit HUD panel and returns its action if so. */
  testCockpitHudHit(ray: AimRay, hud: CockpitHud3D): CockpitHudAction | null {
    if (!hud.root.visible) return null;
    this.raycaster.set(ray.origin, ray.direction);
    this.raycaster.far = 4.5;
    const hits = this.raycaster.intersectObject(hud.hitMesh, false);
    if (hits.length > 0 && hits[0].uv) {
      return hud.hitTestUv(hits[0].uv);
    }
    return null;
  }

  /**
   * Forgiving ray-vs-sphere target test with gentle angular magnetism so high-speed
   * 90fps VR rail shooting & spellcasting feels snappy and gratifying.
   */
  findBestTargetHit(
    ray: AimRay,
    targets: ReadonlyArray<InteractiveTarget>,
    maxDistance = 170,
  ): TargetRaycastResult | null {
    let best: TargetRaycastResult | null = null;
    let bestScore = Infinity;

    for (const target of targets) {
      if (!target.alive || target.inRange === false) continue;
      target.getWorldPosition(this.tmpTargetPos);
      this.tmpToTarget.subVectors(this.tmpTargetPos, ray.origin);
      const along = this.tmpToTarget.dot(ray.direction);
      if (along < 1.2 || along > maxDistance) continue;

      // Closest point along aim ray to target center.
      this.tmpHitPoint.copy(ray.origin).addScaledVector(ray.direction, along);
      const perpDistSq = this.tmpHitPoint.distanceToSquared(this.tmpTargetPos);

      // Gentle distance-scaled magnetism radius makes fast moving shots feel heroic without auto-aiming off-screen.
      const effectiveRadius = target.hitRadius + Math.min(2.6, along * 0.032);
      if (perpDistSq <= effectiveRadius * effectiveRadius) {
        const score = Math.sqrt(perpDistSq) * 3.0 + along * 0.12;
        if (score < bestScore) {
          bestScore = score;
          best = {
            target,
            hitPoint: this.tmpTargetPos.clone(),
            distance: along,
          };
        }
      }
    }

    return best;
  }

  update(
    dt: number,
    hud: CockpitHud3D,
    targets: ReadonlyArray<InteractiveTarget>,
  ): void {
    // Apply smooth desktop look-around only when not inside a 6DoF WebXR session.
    if (!this.renderer.xr.isPresenting) {
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.y += (this.lookYaw - this.camera.rotation.y) * Math.min(1, dt * 14);
      this.camera.rotation.x += (this.lookPitch - this.camera.rotation.x) * Math.min(1, dt * 14);
      this.camera.rotation.z = 0;
    }

    const activeRay = this.getActiveAimRay();
    this.hoveredHudAction = this.testCockpitHudHit(activeRay, hud);

    // Position the 3D reticle on the locked target (or subtle gaze marker in XR).
    const lock = this.findBestTargetHit(activeRay, targets);
    if (lock) {
      this.lockReticle.visible = true;
      this.lockReticle.position.copy(lock.hitPoint);
      this.camera.getWorldPosition(this.tmpOrigin);
      this.lockReticle.lookAt(this.tmpOrigin);
      const scale = THREE.MathUtils.clamp(lock.distance * 0.085, 0.7, 4.8);
      this.lockReticle.scale.setScalar(scale);
      this.lockReticle.rotation.z += dt * 3.2;
      this.reticleRingMat.opacity = 0.95;
    } else if (this.renderer.xr.isPresenting) {
      this.lockReticle.visible = true;
      this.tmpDir.copy(activeRay.direction).multiplyScalar(14);
      this.lockReticle.position.copy(activeRay.origin).add(this.tmpDir);
      this.camera.getWorldPosition(this.tmpOrigin);
      this.lockReticle.lookAt(this.tmpOrigin);
      this.lockReticle.scale.setScalar(0.55);
      this.reticleRingMat.opacity = 0.45;
    } else {
      this.lockReticle.visible = false;
    }
  }

  resetLook(): void {
    this.lookYaw = 0;
    this.lookPitch = 0;
  }

  dispose(): void {
    for (const cleanup of this.boundHandlers) {
      cleanup();
    }
    this.boundHandlers.length = 0;
    this.haptics.dispose();
    for (const line of this.controllerLines) {
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    }
    this.reticleRingMat.dispose();
  }
}
