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
 * Unified input controller handling:
 * 1. PICO Space Pro WebXR motion controllers & hand-tracking pinch rays (`selectstart`, `squeezestart`)
 * 2. Seated gaze reticle fallback when no XR controller beam is connected
 * 3. Desktop/WebView mouse & touch look-around + tap-to-shoot aiming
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
  private hoveredHudAction: CockpitHudAction | null = null;
  private readonly boundHandlers: Array<() => void> = [];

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
      return this.getControllerRay(this.activeControllerIndex);
    }
    return this.getCenterGazeRay();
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
    for (const line of this.controllerLines) {
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    }
    this.reticleRingMat.dispose();
  }
}
