import * as THREE from 'three';
import { type MusicComposerFactory, ProceduralAudioEngine } from './audioEngine.ts';
import { CockpitHud3D, type CockpitHudAction } from './cockpitHud3d.ts';
import { ComfortVignetteOverlay } from './comfortVignette.ts';
import { getDictionary, resolveInitialLocale } from './i18n.ts';
import { CoasterSplinePhysics, createEmptyTrackFrame } from './splinePhysics.ts';
import type { SpatialPanelData } from './spatialPanels.ts';
import { type AimRay, XrInputController } from './xrInput.ts';
import type {
  ChallengeModeId,
  ChallengeModeManager,
  ComfortMode,
  InteractiveTarget,
  LeaderboardEntry,
  Locale,
  RideTelemetry,
  TrackFrame,
  TrackId,
  TrackZone,
  UnlockedTitle,
  WorldInstance,
  WorldTrackPlugin,
  WorldTheme,
} from './worldTypes.ts';
import { mountRideScenery } from '../worlds/shared/rideScenery.ts';
import { getWorldById } from '../worlds/index.ts';
import { nextTrack } from './worldTypes.ts';
import {
  RAINLINE_CITY_TRACK_ID,
  parseTrackParam,
} from './trackIds.ts';
import { tidepostSection, type TidepostSection } from '../worlds/tidepostRoute.ts';

export interface EngineUiSnapshot {
  readonly trackId: TrackId;
  readonly theme: WorldTheme;
  /** World plugin accent as a 0xRRGGBB number (T24 photo caption rule). */
  readonly accentColor: number;
  readonly locale: Locale;
  readonly comfortMode: ComfortMode;
  readonly horizonAnchor: boolean;
  readonly speedLimit: number;
  readonly drive: number;
  readonly result: { score: number; seconds: number } | null;
  readonly challengeModeId: ChallengeModeId;
  readonly challengeModeLabel: string;
  readonly bestScore: number;
  readonly zone: TrackZone;
  readonly section: TidepostSection | null;
  readonly postmarks: number;
  /**
   * T23 E-T23: stamp ids (`harbor`/`strait`/`grotto`) stamped this lap,
   * deduped. main.ts feeds new ids into the lifetime CollectionStore so the
   * postcard export and spatial route panel can distinguish the three stamps.
   */
  readonly postmarkStampIds: readonly string[];
  readonly keyboardStampReady: boolean;
  readonly lastDelivery: { readonly postmarks: number; readonly seconds: number; readonly handedOff: boolean } | null;
  readonly telemetry: RideTelemetry;
  readonly breachCharge: number;
  readonly muted: boolean;
  readonly xrSessionMode: 'none' | 'immersive-vr' | 'immersive-ar';
  readonly xrSupportKnown: boolean;
  readonly atStation: boolean;
  readonly vrSupported: boolean;
  readonly arSupported: boolean;
  readonly toastMessage: string | null;
}

interface CoreBeamFx {
  mesh: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  age: number;
  maxAge: number;
}

const SEAT_EYE_HEIGHT = 1.25;
const SEAT_Z_OFFSET = 0.15;
const COMBO_WINDOW_SEC = 4.6;
const BREACH_DURATION_SEC = 4.5;
const BREACH_TIME_SCALE = 0.38;
/** Minimum spacing between dive-entry haptic pulses across repeated drop zones. */
const DIVE_HAPTIC_COOLDOWN_SEC = 2.5;

/**
 * Main 90fps WebXR VR/MR roller coaster orchestrator managing physics, world plugins,
 * interactive shooting/spellcasting, 3D cockpit HUD, dynamic comfort vignette, and audio.
 */
export class NeonCoasterEngine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly coasterRig: THREE.Group;
  readonly cameraRig: THREE.Group;

  private readonly audio = new ProceduralAudioEngine();
  private readonly hud3d = new CockpitHud3D();
  private readonly vignette = new ComfortVignetteOverlay();
  private readonly input: XrInputController;
  private readonly uiListeners = new Set<(snap: EngineUiSnapshot) => void>();

  private activePlugin!: WorldTrackPlugin;
  private activeWorld: WorldInstance | null = null;
  private scenery?: ReturnType<typeof mountRideScenery>;
  private physics!: CoasterSplinePhysics;

  private trackId: TrackId = RAINLINE_CITY_TRACK_ID;
  private locale: Locale = resolveInitialLocale(
    typeof window !== 'undefined' ? window.location.search : undefined,
  );
  private comfortPreference: ComfortMode = 'comfort_vignette';
  private horizonAnchor = false;
  private speedLimit = 0;
  private drive = 0;
  private result: EngineUiSnapshot['result'] = null;
  private readonly levelOrientation = new THREE.Quaternion();
  private readonly levelRight = new THREE.Vector3();
  private readonly levelUp = new THREE.Vector3();
  private challengeManager: ChallengeModeManager | null = null;
  private challengeModeId: ChallengeModeId = 'arcade';
  private atStation = true;
  private prepareStationFrame = true;
  private paused = true;

  // Gameplay state
  private score = 0;
  private postmarks = 0;
  private readonly postmarkStampIds = new Set<string>();
  private deliveryStartScore = 0;
  private lastDelivery: EngineUiSnapshot['lastDelivery'] = null;
  private combo = 0;
  private maxCombo = 0;
  private comboTimer = 0;
  private lapElapsed = 0;
  private breachCharge = 0.35;
  private breachRemaining = 0;
  private muzzleToggle = 0;
  private lastShotHitAt = -10;
  private lastHapticZone: TrackZone | undefined;
  private lastDiveHapticAt = -10;
  private toastMessage: string | null = null;
  private toastRemaining = 0;
  private readonly tmpTargetPos = new THREE.Vector3();
  private readonly stampEye = new THREE.Vector3();
  private readonly stampView = new THREE.Vector3();
  private readonly stampDirection = new THREE.Vector3();

  // WebXR session state
  private xrSession: XRSession | null = null;
  private stationReturnSession: XRSession | null = null;
  private xrSessionMode: 'none' | 'immersive-vr' | 'immersive-ar' = 'none';
  private xrSupportKnown = false;
  private vrSupported = false;
  private arSupported = false;

  // Core beam tracer pool so firing always renders crisp feedback in addition to world FX.
  private readonly beams: CoreBeamFx[] = [];
  private readonly beamGeo = new THREE.CylinderGeometry(0.028, 0.055, 1, 6, 1, true);
  private readonly tmpFrame: TrackFrame = createEmptyTrackFrame();
  private readonly tmpBasis = new THREE.Matrix4();
  private readonly tmpNegTangent = new THREE.Vector3();
  private readonly tmpOrigin = new THREE.Vector3();
  private readonly tmpMid = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpCarPos = new THREE.Vector3();
  private readonly tmpCarFwd = new THREE.Vector3();
  private readonly tmpCamRight = new THREE.Vector3();

  private elapsed = 0;
  private lastTimestamp = 0;
  private lastUiEmit = 0;
  private disposed = false;
  private readonly resizeHandler: () => void;
  private readonly motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType('local');
    this.renderer.xr.setFramebufferScaleFactor(.9);
    if (typeof this.renderer.xr.setFoveation === 'function') {
      this.renderer.xr.setFoveation(0.5);
    }

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(
      76,
      window.innerWidth / Math.max(window.innerHeight, 1),
      0.05,
      1400,
    );
    this.camera.add(this.vignette.mesh);

    this.coasterRig = new THREE.Group();
    this.coasterRig.name = 'CoasterRig';
    this.scene.add(this.coasterRig);

    this.cameraRig = new THREE.Group();
    this.cameraRig.name = 'SeatedCameraRig';
    this.cameraRig.position.set(0, SEAT_EYE_HEIGHT, SEAT_Z_OFFSET);
    this.cameraRig.add(this.camera);
    this.coasterRig.add(this.cameraRig);

    this.input = new XrInputController(this.renderer, this.camera, this.cameraRig, {
      onFireRay: (ray) => this.handleAimFire(ray),
      onSqueezeBreach: () => this.triggerBreachSlowMo(),
      onPalmPause: () => { if (!this.paused && !this.xrInputObscured) this.setPaused(true); },
    });
    this.scene.add(this.input.lockReticle);

    // Parse optional deep-link launch query params (?track=rainlineCity or the
    // permanent legacy nightCity2077 alias; mode/muted are read below).
    const params = new URLSearchParams(window.location.search);
    this.audio.setMuted(params.get('muted') === '1');
    const resolvedParamTrack = parseTrackParam(window.location.search);
    if (resolvedParamTrack) {
      // T04 integration closure: the engine runtime id domain is the canonical
      // contract union; resolveTrackId already maps every legacy/variant value.
      this.trackId = resolvedParamTrack;
    }
    try {
      const saved = JSON.parse(localStorage.getItem('coasterComfort') ?? '{}');
      this.horizonAnchor = saved.horizon === true;
      this.speedLimit = [45, 75].includes(saved.limit) ? saved.limit : 0;
      if (saved.vignette === false) this.comfortPreference = 'full_vr';
    } catch { /* Window storage is optional in embedded runtimes. */ }
    if (params.has('horizon')) this.horizonAnchor = params.get('horizon') === '1';
    if (params.has('limit')) {
      const limit = Number(params.get('limit'));
      this.speedLimit = [45, 75].includes(limit) ? limit : 0;
    }
    const paramMode = params.get('mode');
    if (
      paramMode === 'full_vr' ||
      paramMode === 'comfort_vignette' ||
      paramMode === 'mr_passthrough'
    ) {
      this.comfortPreference = paramMode;
    }

    this.mountTrack(this.trackId);
    void this.detectXrSupport();

    this.resizeHandler = () => {
      if (this.renderer.xr.isPresenting) return;
      this.camera.aspect = window.innerWidth / Math.max(window.innerHeight, 1);
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', this.resizeHandler);
  }

  start(): void {
    this.lastTimestamp = performance.now();
    this.renderer.setAnimationLoop((timestamp: number, frame?: XRFrame) => {
      if (this.disposed) return;
      const rawDt = Math.min(0.05, Math.max(0.001, (timestamp - this.lastTimestamp) / 1000));
      this.lastTimestamp = timestamp;
      // Warm each track once behind the artwork to avoid shader compilation on departure.
      if (this.atStation && !this.renderer.xr.isPresenting) {
        if (!this.prepareStationFrame) return;
        this.prepareStationFrame = false;
      }
      if (frame) this.input.updateFrame(frame);
      this.tick(rawDt);
      this.renderer.render(this.scene, this.camera);
      if (this.frameCaptureEnabled) this.copyFrameToBuffer();
    });
    this.emitUiSnapshot(true);
  }

  onUiChange(listener: (snap: EngineUiSnapshot) => void): () => void {
    this.uiListeners.add(listener);
    listener(this.getUiSnapshot());
    return () => {
      this.uiListeners.delete(listener);
    };
  }

  private get rideComfortMode(): ComfortMode {
    // MR deep links request a display. Window and VR rides still need a comfort setting.
    if (this.xrSessionMode === 'immersive-ar') return 'mr_passthrough';
    return this.comfortPreference === 'mr_passthrough' ? 'comfort_vignette' : this.comfortPreference;
  }

  getUiSnapshot(): EngineUiSnapshot {
    const modeDesc = this.challengeManager?.getMode(this.challengeModeId);
    const challengeModeLabel = modeDesc
      ? this.locale === 'zh-CN'
        ? modeDesc.name.zh
        : modeDesc.name.en
      : this.locale === 'zh-CN'
        ? '街机连击'
        : 'Arcade';
    return {
      trackId: this.trackId,
      theme: this.activePlugin.theme,
      accentColor: this.activePlugin.accentColor,
      locale: this.locale,
      comfortMode: this.rideComfortMode,
      horizonAnchor: this.horizonAnchor,
      speedLimit: this.speedLimit,
      drive: this.drive,
      result: this.result,
      challengeModeId: this.challengeModeId,
      challengeModeLabel,
      bestScore: this.challengeManager?.getBestScore(this.trackId, this.challengeModeId) ?? 0,
      zone: this.tmpFrame.zone,
      section: this.trackId === 'tidepost' ? tidepostSection(this.physics.u) : null,
      postmarks: this.postmarks,
      postmarkStampIds: [...this.postmarkStampIds],
      keyboardStampReady: Boolean(this.keyboardPostmark()),
      lastDelivery: this.lastDelivery,
      telemetry: this.buildTelemetry(),
      breachCharge: this.breachCharge,
      muted: this.audio.isMuted(),
      xrSessionMode: this.xrSessionMode,
      xrSupportKnown: this.xrSupportKnown,
      atStation: this.atStation,
      vrSupported: this.vrSupported,
      arSupported: this.arSupported,
      toastMessage: this.toastRemaining > 0 ? this.toastMessage : null,
    };
  }

  getDiagnostics() {
    const {calls, triangles} = this.renderer.info.render;
    return { input: this.input.getInputState(), audioLayers: this.audio.loadedLayers, calls, triangles, frameRate: this.xrSession?.frameRate ?? null };
  }

  attachChallengeModeManager(manager: ChallengeModeManager): void {
    this.challengeManager = manager;
    this.challengeModeId = manager.getMode().id;
    this.emitUiSnapshot(true);
  }

  attachMusicComposerFactory(factory: MusicComposerFactory): void {
    this.audio.setMusicComposerFactory(factory);
  }

  /**
   * T22 C-T22 / E-T22: feed the read-only E panel snapshot
   * (`buildSpatialPanelData`) into the three XR spatial panels. The deck renders
   * its own empty-state fixture until data arrives; main.ts owns the stores and
   * refresh cadence.
   */
  setSpatialPanelData(data: SpatialPanelData | null): void {
    this.hud3d.spatialDeck.setData(data);
  }

  // T24 E-T24: persistent 2D copy of the WebGL frame so the photo feature can
  // read a non-blank CanvasImageSource outside the render call (the renderer
  // keeps preserveDrawingBuffer:false). The per-frame blit runs only while
  // photo mode is active to avoid a steady-state cost.
  private readonly frameCopyCanvas: HTMLCanvasElement = document.createElement('canvas');
  private frameCopyCtx: CanvasRenderingContext2D | null = null;
  private frameCaptureEnabled = false;

  /** Enable/disable the per-frame frame copy used by the photo mode. */
  setFrameCaptureEnabled(enabled: boolean): void {
    this.frameCaptureEnabled = enabled;
    if (enabled && !this.frameCopyCtx) {
      this.frameCopyCtx = this.frameCopyCanvas.getContext('2d');
    }
  }

  /**
   * Returns the latest copied ride frame (a canvas with width/height), or
   * null when capture is disabled or no frame has been copied yet. The E photo
   * state machine maps null to its `no-frame` result.
   */
  captureFrame(): CanvasImageSource | null {
    if (!this.frameCaptureEnabled || !this.frameCopyCtx) return null;
    if (this.frameCopyCanvas.width === 0 || this.frameCopyCanvas.height === 0) {
      return null;
    }
    return this.frameCopyCanvas;
  }

  private copyFrameToBuffer(): void {
    const ctx = this.frameCopyCtx;
    if (!ctx) return;
    const source = this.renderer.domElement;
    const width = source.width;
    const height = source.height;
    if (!width || !height) return;
    if (this.frameCopyCanvas.width !== width) this.frameCopyCanvas.width = width;
    if (this.frameCopyCanvas.height !== height) this.frameCopyCanvas.height = height;
    ctx.drawImage(source, 0, 0, width, height);
  }

  setChallengeMode(modeId: ChallengeModeId): void {
    this.audio.unlock();
    this.audio.playUiClick();
    this.challengeModeId = modeId;
    this.challengeManager?.setMode(modeId);
    this.emitUiSnapshot(true);
  }

  cycleChallengeMode(): void {
    if (this.challengeManager) {
      const next = this.challengeManager.cycleMode();
      this.setChallengeMode(next.id);
      return;
    }
    const order: ChallengeModeId[] = ['arcade', 'time_trial', 'scenic', 'mr_cockpit'];
    const next = order[(order.indexOf(this.challengeModeId) + 1) % order.length];
    this.setChallengeMode(next);
  }

  getLeaderboard(limit = 5): ReadonlyArray<LeaderboardEntry> {
    return this.challengeManager?.getLeaderboard(this.trackId, limit) ?? [];
  }

  getUnlockedTitles(): ReadonlyArray<UnlockedTitle> {
    return this.challengeManager?.getUnlockedTitles() ?? [];
  }

  wasRecentHit(): boolean {
    return this.elapsed - this.lastShotHitAt < 0.16;
  }

  async detectXrSupport(): Promise<void> {
    const xr = navigator.xr;
    if (!xr || typeof xr.isSessionSupported !== 'function') {
      this.vrSupported = false;
      this.arSupported = false;
      this.xrSupportKnown = true;
      this.emitUiSnapshot(true);
      return;
    }
    try {
      const [vr, ar] = await Promise.all([
        xr.isSessionSupported('immersive-vr').catch(() => false),
        xr.isSessionSupported('immersive-ar').catch(() => false),
      ]);
      this.vrSupported = vr;
      this.arSupported = ar;
    } catch {
      this.vrSupported = false;
      this.arSupported = false;
    }
    this.xrSupportKnown = true;
    this.emitUiSnapshot(true);
  }

  private get xrInputObscured(): boolean {
    const state = this.xrSession?.visibilityState;
    return state === 'hidden' || state === 'visible-blurred';
  }

  async startXrSession(mode: 'immersive-vr' | 'immersive-ar'): Promise<boolean> {
    const xr = navigator.xr;
    if (!xr) return false;

    if (this.xrSession) return this.xrSessionMode === mode;
    this.audio.setInterrupted(false);
    this.audio.unlock();

    let session: XRSession | undefined;
    try {
      session = await xr.requestSession(mode, {
        optionalFeatures: ['local', 'local-floor', 'hand-tracking', 'bounded-floor'],
      });
      const acquired = session;
      this.xrSession = acquired;
      let interruptedDuringBoarding = false;
      const checkVisibility = () => {
        if (this.xrSession !== acquired || !this.xrInputObscured) return;
        interruptedDuringBoarding = true;
        this.pauseForSystem();
      };
      acquired.addEventListener('visibilitychange', checkVisibility);
      acquired.addEventListener('end', () => {
        acquired.removeEventListener('visibilitychange', checkVisibility);
        if (this.xrSession !== acquired) return;
        // A session can report hidden while completing the rider's return to the station.
        const returnedToStation = this.stationReturnSession === acquired && this.atStation;
        this.stationReturnSession = null;
        this.xrSession = null;
        this.xrSessionMode = 'none';
        this.paused = true;
        this.audio.setInterrupted(!returnedToStation);
        this.applyEnvironmentState();
        this.emitUiSnapshot(true);
      }, { once: true });

      checkVisibility();
      await this.renderer.xr.setSession(acquired);
      if (this.xrSession !== acquired) return false;
      if (acquired.frameRate && acquired.frameRate < 72 && acquired.supportedFrameRates?.includes(72)) {
        void acquired.updateTargetFrameRate(72).catch(() => {});
      }
      this.xrSessionMode = mode;
      this.atStation = false;
      this.paused = interruptedDuringBoarding;
      this.applyEnvironmentState();
      this.emitUiSnapshot(true);
      return true;
    } catch {
      if (session) {
        await session.end().catch(() => {});
        if (this.xrSession === session) {
          this.stationReturnSession = null;
          this.xrSession = null;
          this.xrSessionMode = 'none';
        }
      }
      this.applyEnvironmentState();
      this.emitUiSnapshot(true);
      return false;
    }
  }

  async exitXrSession(): Promise<void> {
    if (this.xrSession) {
      await this.xrSession.end().catch(() => {});
    }
  }

  switchTrack(id: TrackId): void {
    this.audio.unlock();
    this.audio.playUiClick();
    if (id === this.trackId && this.activeWorld) return;
    this.trackId = id;
    this.mountTrack(id);
    this.emitUiSnapshot(true);
  }

  setComfortMode(mode: ComfortMode): void {
    this.audio.unlock();
    this.audio.playUiClick();
    this.comfortPreference = mode;
    this.saveComfort();
    this.emitUiSnapshot(true);
  }

  private saveComfort(): void {
    try {
      localStorage.setItem('coasterComfort', JSON.stringify({
        horizon: this.horizonAnchor, limit: this.speedLimit, vignette: this.comfortPreference !== 'full_vr',
      }));
    } catch { /* Preferences still apply for this session. */ }
  }

  setHorizonAnchor(enabled: boolean): void {
    this.horizonAnchor = enabled;
    this.saveComfort();
    this.syncRigToSpline();
    this.emitUiSnapshot(true);
  }

  setSpeedLimit(kmh: number): void {
    this.speedLimit = [45, 75].includes(kmh) ? kmh : 0;
    this.saveComfort();
    this.emitUiSnapshot(true);
  }

  changeDrive(direction: -1 | 1): void {
    if (this.paused || this.xrInputObscured) return;
    this.drive = THREE.MathUtils.clamp(this.drive + direction, -3, 3);
    this.audio.playUiClick();
    this.emitUiSnapshot(true);
  }

  cycleComfortMode(): void {
    if (this.xrSessionMode === 'immersive-ar') return;
    this.setComfortMode(this.rideComfortMode === 'comfort_vignette' ? 'full_vr' : 'comfort_vignette');
  }

  setLocale(locale: Locale): void {
    this.audio.unlock();
    this.audio.playUiClick();
    this.locale = locale;
    this.emitUiSnapshot(true);
  }

  toggleLocale(): void {
    this.setLocale(this.locale === 'zh-CN' ? 'en-US' : 'zh-CN');
  }

  pauseForSystem(): void {
    this.audio.setInterrupted(true);
    if (this.paused) return;
    this.paused = true;
    this.emitUiSnapshot(true);
  }

  setPaused(paused: boolean): void {
    if (!paused && this.xrInputObscured) return;
    if (!paused) {
      this.audio.setInterrupted(false);
      this.result = null;
      if (this.paused) this.lastTimestamp = performance.now();
    }
    this.audio.unlock();
    this.audio.playUiClick();
    this.paused = paused;
    if (!paused) this.atStation = false;
    this.emitUiSnapshot(true);
  }

  togglePaused(): void {
    this.setPaused(!this.paused);
  }

  returnToStation(): void {
    this.stationReturnSession = this.xrInputObscured ? null : this.xrSession;
    this.resetRide(true);
    void this.exitXrSession();
  }

  restartRide(): void {
    this.resetRide(false);
  }

  private resetRide(atStation: boolean): void {
    if (!atStation && this.xrInputObscured) return;
    if (!this.xrInputObscured) this.audio.setInterrupted(false);
    this.audio.unlock();
    this.audio.playUiClick();
    this.physics.reset();
    this.audio.resetRide();
    this.result = null;
    this.drive = 0;
    this.score = 0;
    this.postmarks = 0;
    this.postmarkStampIds.clear();
    this.deliveryStartScore = 0;
    this.lastDelivery = null;
    this.combo = 0;
    this.maxCombo = 0;
    this.comboTimer = 0;
    this.lapElapsed = 0;
    this.breachCharge = 0.35;
    this.breachRemaining = 0;
    this.atStation = atStation;
    this.paused = atStation;
    this.toastMessage = null;
    this.toastRemaining = 0;
    this.input.resetLook();
    this.activeWorld?.resetForLap();
    this.syncRigToSpline();
    this.emitUiSnapshot(true);
  }

  toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.isMuted());
    if (!this.audio.isMuted()) {
      this.audio.playUiClick();
    }
    this.emitUiSnapshot(true);
  }

  triggerBreachSlowMo(): boolean {
    if (this.xrInputObscured) return false;
    this.audio.unlock();
    if (this.paused || this.breachRemaining > 0 || this.breachCharge < 0.5) {
      return false;
    }
    this.breachCharge = Math.max(0, this.breachCharge - 0.5);
    this.breachRemaining = BREACH_DURATION_SEC;
    this.audio.playBreachActivate();
    this.input.pulseHaptic('breach_activate');
    const dict = getDictionary(this.locale);
    this.showToast(
      this.activePlugin.theme === 'cyberpunk' ? dict.toastBreachCyber : dict.toastBreachArcane,
      2.1,
    );
    this.emitUiSnapshot(true);
    return true;
  }

  fireCenterShot(): void {
    const ray = this.input.getCenterGazeRay();
    const stamp = this.keyboardPostmark();
    if (stamp) stamp.getWorldPosition(ray.direction).sub(ray.origin).normalize();
    this.handleAimFire(ray);
  }

  private keyboardPostmark(): InteractiveTarget | undefined {
    if (this.trackId !== 'tidepost' || this.paused || this.xrSessionMode !== 'none') return;
    this.camera.getWorldPosition(this.stampEye);
    this.camera.getWorldDirection(this.stampView);
    for (const stamp of this.activeWorld?.getTargets() ?? []) {
      if (!stamp.alive || !stamp.inRange) continue;
      const delta = stamp.getWorldPosition(this.stampDirection).sub(this.stampEye);
      if (delta.lengthSq() < 30 * 30 && delta.normalize().dot(this.stampView) > .9) return stamp;
    }
  }

  private handleHudAction(action: CockpitHudAction): void {
    if (this.xrInputObscured) return;
    this.input.pulseHaptic('hud_confirm');
    switch (action) {
      case 'accelerate': this.changeDrive(1); break;
      case 'brake': this.changeDrive(-1); break;
      case 'toggle_horizon': this.setHorizonAnchor(!this.horizonAnchor); break;
      case 'cycle_limit': this.setSpeedLimit(this.speedLimit === 0 ? 45 : this.speedLimit === 45 ? 75 : 0); break;
      case 'toggle_track':
        this.switchTrack(nextTrack(this.trackId));
        break;
      case 'cycle_comfort':
        this.cycleComfortMode();
        break;
      case 'cycle_challenge':
        this.cycleChallengeMode();
        break;
      case 'trigger_breach':
        this.triggerBreachSlowMo();
        break;
      case 'toggle_pause':
        this.togglePaused();
        break;
      case 'return_station':
        this.returnToStation();
        break;
      case 'restart':
        this.restartRide();
        break;
      case 'toggle_audio':
        this.toggleMute();
        break;
      case 'toggle_lang':
        this.toggleLocale();
        break;
    }
  }

  private mountTrack(id: TrackId): void {
    this.prepareStationFrame = true;
    if (this.activeWorld) {
      this.scenery?.dispose();
      this.scene.remove(this.activeWorld.worldRoot);
      this.coasterRig.remove(this.activeWorld.cockpitRoot);
      this.hud3d.root.removeFromParent();
      this.activeWorld.dispose();
      this.activeWorld = null;
    }

    const plugin = getWorldById(id);
    this.activePlugin = plugin;
    this.physics = new CoasterSplinePhysics(plugin.waypoints, plugin.physics);

    const isMr = this.xrSessionMode === 'immersive-ar';
    const context: Parameters<typeof plugin.mount>[0] = {
      sampleFrame: (u, out) => this.physics.sampleFrame(u, out),
      trackLength: this.physics.totalLength,
      mrMode: isMr,
      renderer: this.renderer,
    };
    const world = plugin.mount(context);
    this.activeWorld = world;
    this.scenery = mountRideScenery(id, world, context, this.scene, () => { this.prepareStationFrame = true; });

    this.scene.add(world.worldRoot);
    this.coasterRig.add(world.cockpitRoot);

    // Mount floating 3D cockpit dash cleanly onto the coaster car's HUD anchor.
    world.hudAnchor.add(this.hud3d.root);
    this.hud3d.root.position.set(0, 0, 0);
    this.hud3d.root.rotation.set(0, 0, 0);

    this.audio.setTrack(id);
    this.audio.setTheme(plugin.theme);
    this.vignette.setTheme(plugin.theme);
    this.input.setTheme(plugin.theme);

    this.result = null;
    this.drive = 0;
    this.score = 0;
    this.postmarks = 0;
    this.postmarkStampIds.clear();
    this.deliveryStartScore = 0;
    this.lastDelivery = null;
    this.combo = 0;
    this.maxCombo = 0;
    this.comboTimer = 0;
    this.lapElapsed = 0;
    this.breachCharge = 0.45;
    this.breachRemaining = 0;
    this.applyEnvironmentState();
    this.syncRigToSpline();
  }

  private applyEnvironmentState(): void {
    if (!this.activeWorld) return;
    const isMr = this.xrSessionMode === 'immersive-ar';
    this.activeWorld.setMrMode(isMr);

    if (isMr) {
      // Transparent background enables real-room VST passthrough on PICO Space Pro WebXR.
      this.scene.background = null;
      this.scene.fog = null;
      this.renderer.setClearColor(0x000000, 0);
    } else {
      const env = this.activeWorld.environment;
      this.scene.background = new THREE.Color(env.backgroundColor);
      this.scene.fog = new THREE.FogExp2(env.fogColor, env.fogDensity);
      this.renderer.setClearColor(env.backgroundColor, 1);
    }
    this.scenery?.setMr(isMr);
  }

  private handleAimFire(ray: AimRay): void {
    if (this.xrInputObscured) return;
    this.audio.unlock();
    if (!this.activeWorld) return;

    // T22 C-T22: while a spatial panel deck is open its tabs/close own the
    // ray. A pick on panel blank space returns null and falls through to the
    // cockpit HUD and target shooting paths.
    if (this.hud3d.root.visible && this.hud3d.spatialDeck.activeId) {
      const deckPick = this.hud3d.spatialDeck.pick(ray);
      if (deckPick) {
        this.hud3d.spatialDeck.notePress(deckPick.control);
        this.hud3d.spatialDeck.activate(deckPick.control);
        this.input.pulseHaptic('hud_confirm');
        this.audio.playUiClick();
      }
      return;
    }

    // 1. Prioritize interactive 3D Cockpit HUD buttons so cockpit taps never waste a shot.
    const hudAction = this.input.testCockpitHudHit(ray, this.hud3d);
    if (hudAction) {
      // T14 C-T14: the two-level cockpit panel consumes its own page
      // navigation actions (settings level, spatial deck entry) and records
      // press feedback for every hit. Gameplay actions still go through the
      // engine switch, which owns haptics and state changes.
      if (this.hud3d.handleSelection(hudAction)) {
        this.input.pulseHaptic('hud_confirm');
        this.audio.playUiClick();
      } else {
        this.handleHudAction(hudAction);
      }
      return;
    }

    if (this.paused || this.challengeManager?.getMode().targetsEnabled === false) return;

    // 2. Choose shot muzzle origin (alternating cyber dual-emitters / arcane wand crystal / controller tip).
    const muzzleOrigin = this.resolveMuzzleOrigin(ray);
    const targets = this.activeWorld.getTargets();
    const hit = this.input.findBestTargetHit(ray, targets);

    const endPoint = hit
      ? hit.hitPoint
      : ray.origin.clone().addScaledVector(ray.direction, 95);

    const pan = this.computeStereoPan(endPoint);
    this.audio.playShot(this.activePlugin.theme, pan, hit ? hit.hitPoint : null);
    this.activeWorld.spawnShotEffect(muzzleOrigin, endPoint);
    if (hit?.target.kind !== 'mail_catcher') this.spawnCoreBeam(muzzleOrigin, endPoint);

    if (hit) {
      this.resolveTargetOutcome(hit.target.id, hit.hitPoint, pan);
    }
  }

  private resolveTargetOutcome(targetId: string, hitPoint: THREE.Vector3, pan: number): void {
    if (!this.activeWorld) return;
    const outcome = this.activeWorld.onTargetHit(targetId, hitPoint);
    if (!outcome) return;

    const dict = getDictionary(this.locale);
    this.lastShotHitAt = this.elapsed;
    if (outcome.kind === 'mail_catcher') {
      this.score += outcome.points;
      this.audio.playUiClick();
      this.input.pulseHaptic('mail_delivered');
      this.showToast(dict.mailDelivered + ' · +' + outcome.points, 2);
      this.emitUiSnapshot(true);
      return;
    }

    const modeDesc = this.challengeManager?.getMode(this.challengeModeId);
    const comboWindow = modeDesc?.comboWindowSec ?? COMBO_WINDOW_SEC;
    this.combo += 1;
    if (this.combo > this.maxCombo) {
      this.maxCombo = this.combo;
    }
    this.comboTimer = comboWindow;
    const multiplier = Math.min(8, 1 + Math.floor(this.combo / 2));
    this.score += outcome.points * multiplier;
    this.breachCharge = Math.min(1, this.breachCharge + (outcome.breachCharge || 0.14));

    if (outcome.kind === 'postmark') {
      this.postmarks += 1;
      // Tidepost targets are named `postmark-<stampId>` (tidepostMail.ts);
      // keep the bare stable stamp id for the E collection store.
      const stampId = targetId.startsWith('postmark-')
        ? targetId.slice('postmark-'.length)
        : targetId;
      this.postmarkStampIds.add(stampId);
      this.audio.playPostmark(this.postmarks, hitPoint, pan);
      this.input.pulseHaptic('postmark_stamp');
      if (this.postmarks === 3) this.score += 600;
      this.showToast(this.postmarks === 3 ? dict.mailSetComplete : dict.postmarks + ' ' + this.postmarks + '/3', 2);
    } else if (outcome.kind === 'frog') {
      // D-T18 optional contract: dedicated Milk Frog discovery feedback on top
      // of the standard score/combo/breach pipeline.
      this.audio.playHit('frog', this.combo, pan, hitPoint);
      this.input.pulseHaptic('shot_hit');
      this.showToast(dict.frogFound + ' · +' + outcome.points, 2.6);
    } else {
      this.audio.playHit(outcome.kind, this.combo, pan, hitPoint);
      // Boost gates own their stronger rumble in the block below.
      if (outcome.kind !== 'boost_gate') this.input.pulseHaptic('shot_hit');
    }
    if (outcome.isBoostGate || outcome.boostImpulse > 0) {
      const impulse = outcome.boostImpulse > 0 ? outcome.boostImpulse : 14;
      this.physics.applyBoost(impulse, 3.0);
      this.audio.playBoost();
      this.input.pulseHaptic('boost_gate');
      this.showToast(
        this.activePlugin.theme === 'cyberpunk'
          ? dict.toastBoostCyber
          : dict.toastBoostArcane,
        1.7,
      );
    } else if (this.combo > 0 && this.combo % 5 === 0) {
      this.showToast(`${dict.toastComboMilestone} ×${this.combo}!`, 1.4);
    }
    this.emitUiSnapshot(true);
  }

  private checkBoostGateProximity(): void {
    if (!this.activeWorld) return;
    const targets = this.activeWorld.getTargets();
    for (const t of targets) {
      if (!t.alive || t.kind !== 'boost_gate') continue;
      t.getWorldPosition(this.tmpTargetPos);
      if (this.tmpTargetPos.distanceToSquared(this.coasterRig.position) <= 30.25) {
        this.resolveTargetOutcome(t.id, this.tmpTargetPos.clone(), 0);
      }
    }
  }

  /**
   * T19 tactile zone cues: a pulse when the car enters a plunge (drop) zone.
   * Edge-triggered on zone transitions with a cooldown so a long drop or a
   * paused frame cannot spam actuators.
   */
  private updateRideHaptics(zone: TrackZone): void {
    if (
      zone === 'drop' &&
      this.lastHapticZone !== 'drop' &&
      this.elapsed - this.lastDiveHapticAt >= DIVE_HAPTIC_COOLDOWN_SEC
    ) {
      this.lastDiveHapticAt = this.elapsed;
      this.input.pulseHaptic('dive');
    }
    this.lastHapticZone = zone;
  }

  private resolveMuzzleOrigin(ray: AimRay): THREE.Vector3 {
    if (ray.source === 'controller-0' || ray.source === 'controller-1') {
      return ray.origin.clone();
    }
    const anchors = this.activeWorld?.muzzleAnchors ?? [];
    if (anchors.length > 0) {
      const anchor = anchors[this.muzzleToggle++ % anchors.length];
      anchor.getWorldPosition(this.tmpOrigin);
      return this.tmpOrigin.clone();
    }
    return ray.origin.clone().addScaledVector(this.tmpUp, -0.35);
  }

  private computeStereoPan(worldPoint: THREE.Vector3): number {
    this.camera.getWorldPosition(this.tmpOrigin);
    this.tmpDir.subVectors(worldPoint, this.tmpOrigin).normalize();
    this.tmpCamRight.set(1, 0, 0).applyQuaternion(this.camera.getWorldQuaternion(new THREE.Quaternion()));
    return THREE.MathUtils.clamp(this.tmpDir.dot(this.tmpCamRight), -0.9, 0.9);
  }

  private spawnCoreBeam(origin: THREE.Vector3, end: THREE.Vector3): void {
    const mailScanner = this.trackId === 'tidepost';
    if (mailScanner && this.motionPreference.matches) return;
    const dist = Math.max(0.5, origin.distanceTo(end));
    const mat = new THREE.MeshBasicMaterial({
      color: mailScanner ? 0xffd1a0 : this.activePlugin.theme === 'cyberpunk' ? 0x56f3ff : 0xffe082,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.beamGeo, mat);
    this.tmpMid.addVectors(origin, end).multiplyScalar(0.5);
    mesh.position.copy(this.tmpMid);
    mesh.scale.set(1, dist, 1);
    this.tmpDir.subVectors(end, origin).normalize();
    mesh.quaternion.setFromUnitVectors(this.tmpUp, this.tmpDir);
    this.scene.add(mesh);
    this.beams.push({ mesh, age: 0, maxAge: mailScanner ? .09 : .16 });
  }

  private updateCoreBeams(dt: number): void {
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const beam = this.beams[i];
      beam.age += dt;
      if (beam.age >= beam.maxAge) {
        this.scene.remove(beam.mesh);
        beam.mesh.material.dispose();
        this.beams.splice(i, 1);
      } else {
        const t = 1 - beam.age / beam.maxAge;
        beam.mesh.material.opacity = t * 0.9;
        beam.mesh.scale.x = 0.5 + t * 0.9;
        beam.mesh.scale.z = 0.5 + t * 0.9;
      }
    }
  }

  /** Show a transient HUD toast through the existing snapshot/toast pipeline. */
  showToast(msg: string, durationSec: number): void {
    this.toastMessage = msg;
    this.toastRemaining = durationSec;
    this.emitUiSnapshot(true);
  }

  private syncRigToSpline(): void {
    const frame = this.physics.sampleFrame(this.physics.u, this.tmpFrame);
    this.coasterRig.position.copy(frame.position);
    this.tmpNegTangent.copy(frame.tangent).negate();
    this.tmpBasis.makeBasis(frame.binormal, frame.normal, this.tmpNegTangent);
    this.coasterRig.quaternion.setFromRotationMatrix(this.tmpBasis);
    // Counter the car's bank and pitch in the tracking origin. The user's own
    // headset rotation and the rail-aligned car keep their original transforms.
    if (this.horizonAnchor) {
      this.levelRight.crossVectors(this.tmpUp, this.tmpNegTangent);
      if (this.levelRight.lengthSq() > 0.0001) {
        this.levelRight.normalize();
        this.levelUp.crossVectors(this.levelRight, this.tmpUp);
        this.tmpBasis.makeBasis(this.levelRight, this.tmpUp, this.levelUp);
        this.levelOrientation.setFromRotationMatrix(this.tmpBasis);
      }
      this.cameraRig.quaternion.copy(this.coasterRig.quaternion).invert().multiply(this.levelOrientation);
    } else {
      this.cameraRig.quaternion.identity();
    }
    if (this.activeWorld) {
      const parent = this.horizonAnchor ? this.cameraRig : this.activeWorld.hudAnchor;
      if (this.hud3d.root.parent !== parent) {
        parent.add(this.hud3d.root);
        this.hud3d.root.position.set(0, this.horizonAnchor ? -.38 : 0, this.horizonAnchor ? -1.31 : 0);
        this.hud3d.root.rotation.x = this.horizonAnchor ? -.26 : 0;
      }
    }
    this.coasterRig.updateMatrixWorld(true);
  }

  private buildTelemetry(): RideTelemetry {
    this.coasterRig.getWorldPosition(this.tmpCarPos);
    this.tmpCarFwd.copy(this.tmpFrame.tangent);
    const mrMode = this.xrSessionMode === 'immersive-ar';
    return {
      u: this.physics.u,
      targetsEnabled: this.challengeManager?.getMode(this.challengeModeId).targetsEnabled ?? true,
      speedMps: this.paused ? 0 : this.physics.speedMps,
      speedKmh: this.paused ? 0 : this.physics.speedMps * 3.6,
      gForce: this.physics.gForce,
      lateralG: this.physics.lateralG,
      lap: this.physics.lap,
      inLift: this.physics.inLift,
      mrMode,
      breachActive: this.breachRemaining > 0,
      boostActive: this.physics.boostTimer > 0,
      paused: this.paused,
      score: this.score,
      combo: this.combo,
      carPosition: this.tmpCarPos,
      carForward: this.tmpCarFwd,
    };
  }

  private tick(rawDt: number): void {
    this.elapsed += rawDt;

    if (this.toastRemaining > 0) {
      this.toastRemaining = Math.max(0, this.toastRemaining - rawDt);
    }

    if (this.breachRemaining > 0 && !this.paused) {
      this.breachRemaining = Math.max(0, this.breachRemaining - rawDt);
    }

    if (this.comboTimer > 0 && !this.paused) {
      this.comboTimer = Math.max(0, this.comboTimer - rawDt);
      if (this.comboTimer === 0) {
        this.combo = 0;
      }
    }

    const modeDesc = this.challengeManager?.getMode(this.challengeModeId);
    const modeSpeedMul = modeDesc?.speedMultiplier ?? 1.0;
    const timeScale = (this.breachRemaining > 0 ? BREACH_TIME_SCALE : 1.0) * modeSpeedMul;
    const simDt = this.paused ? 0 : rawDt * timeScale;

    if (!this.paused) {
      this.lapElapsed += rawDt;
      const completedLap = this.physics.step(simDt, this.drive, this.speedLimit ? this.speedLimit / 3.6 / Math.max(1, timeScale) : Infinity);
      this.syncRigToSpline();
      if (modeDesc?.targetsEnabled !== false) this.checkBoostGateProximity();
      if (completedLap && this.activeWorld) {
        const handedOff = this.trackId === 'tidepost' && this.activeWorld.getTargets().some(target => target.kind === 'mail_catcher' && !target.alive);
        this.activeWorld.resetForLap();
        this.score += 500;
        const dict = getDictionary(this.locale);
        let lapBanner = dict.toastLapComplete;
        if (this.challengeManager) {
          const result = this.challengeManager.recordRun({
            trackId: this.trackId,
            modeId: this.challengeModeId,
            score: this.score - this.deliveryStartScore,
            maxCombo: Math.max(1, this.maxCombo),
            lapTimeSec: Math.max(1, this.lapElapsed),
          });
          const titleText =
            this.locale === 'zh-CN' ? result.unlockedTitle.zh : result.unlockedTitle.en;
          const recordTag = this.locale === 'zh-CN' ? '新纪录' : 'NEW RECORD';
          lapBanner = result.isNewRecord
            ? `${dict.toastLapComplete} · ${recordTag} · ${titleText}`
            : `${dict.toastLapComplete} · ${titleText}`;
        }
        if (this.trackId === 'tidepost' && modeDesc?.targetsEnabled !== false) {
          this.lastDelivery = { postmarks: this.postmarks, seconds: this.lapElapsed, handedOff };
          lapBanner = (handedOff ? dict.mailDelivered : dict.mailNotDelivered) + ' · ' + dict.postmarks + ' ' + this.postmarks + '/3 · ' + this.lapElapsed.toFixed(1) + ' s';
        }
        this.result = { score: this.score - this.deliveryStartScore, seconds: this.lapElapsed };
        this.deliveryStartScore = this.score;
        this.maxCombo = 0;
        this.paused = true;
        this.drive = 0;
        this.postmarks = 0;
        this.postmarkStampIds.clear();
        this.lapElapsed = 0;
        this.showToast(lapBanner, this.trackId === 'tidepost' ? 4 : 2.5);
      }
    }

    const telemetry = this.buildTelemetry();

    this.updateRideHaptics(this.tmpFrame.zone);

    // Dynamic FOV punch on 2D screen only (WebXR uses calibrated HMD stereo projection matrices).
    if (!this.renderer.xr.isPresenting) {
      const steadyView = this.trackId === 'tidepost' && (this.rideComfortMode === 'comfort_vignette' || this.motionPreference.matches);
      const targetFov = steadyView ? 74 : 74 + THREE.MathUtils.clamp((telemetry.speedKmh - 50) / 140, 0, 1) * 14
        + (telemetry.boostActive ? 5 : 0)
        - (telemetry.breachActive ? 6 : 0);
      if (Math.abs(this.camera.fov - targetFov) > 0.05) {
        this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, rawDt * 6);
        this.camera.updateProjectionMatrix();
      }
    }

    if (this.activeWorld) {
      this.activeWorld.update(simDt, this.elapsed, telemetry);
      const immersive = this.renderer.xr.isPresenting;
      this.hud3d.root.visible = immersive;
      const targets = this.paused || modeDesc?.targetsEnabled === false ? [] : this.activeWorld.getTargets();
      this.input.update(rawDt, this.hud3d, targets);

      // T22 C-T22: drive spatial panel hover from the active aim ray; clear the
      // hover highlight whenever the deck is closed or the HUD is hidden.
      if (this.hud3d.root.visible && this.hud3d.spatialDeck.activeId) {
        const deckPick = this.hud3d.spatialDeck.pick(this.input.getActiveAimRay());
        this.hud3d.spatialDeck.setHover(deckPick?.control ?? null);
      } else {
        this.hud3d.spatialDeck.setHover(null);
      }
    }

    this.vignette.update(
      rawDt,
      this.rideComfortMode,
      telemetry.speedKmh,
      telemetry.gForce,
      this.tmpFrame.curvature,
      telemetry.boostActive,
    );

    // T20: keep the Web Audio listener aligned with the rider camera before
    // scheduling this frame's spatial cues.
    this.audio.updateListener(this.camera, this.coasterRig);

    this.audio.update(
      rawDt,
      telemetry.speedKmh,
      telemetry.inLift,
      telemetry.boostActive,
      telemetry.breachActive,
      this.paused,
      telemetry.combo,
      this.challengeModeId,
      this.tmpFrame.zone, telemetry.lateralG, this.tmpFrame.tangent.y, telemetry.u,
    );

    const modeLabel = this.challengeManager
      ? this.locale === 'zh-CN'
        ? this.challengeManager.getMode(this.challengeModeId).name.zh
        : this.challengeManager.getMode(this.challengeModeId).name.en
      : this.locale === 'zh-CN'
        ? '街机连击'
        : 'Arcade';

    if (this.hud3d.root.visible) this.hud3d.update(this.elapsed, {
      trackId: this.trackId,
      targetsEnabled: modeDesc?.targetsEnabled ?? true,
      locale: this.locale,
      comfortMode: this.rideComfortMode,
      horizonAnchor: this.horizonAnchor,
      speedLimit: this.speedLimit,
      drive: this.drive,
      result: this.result,
      challengeModeLabel: modeLabel,
      zone: this.tmpFrame.zone,
      section: this.trackId === 'tidepost' ? tidepostSection(telemetry.u) : null,
      postmarks: this.postmarks,
      telemetry,
      breachCharge: this.breachCharge,
      muted: this.audio.isMuted(),
      hoveredAction: this.input.getHoveredHudAction(),
    });

    this.updateCoreBeams(rawDt);

    if (this.elapsed - this.lastUiEmit >= 0.08) {
      this.emitUiSnapshot(false);
    }
  }

  private emitUiSnapshot(force: boolean): void {
    if (!force && this.uiListeners.size === 0) return;
    this.lastUiEmit = this.elapsed;
    const snap = this.getUiSnapshot();
    for (const listener of this.uiListeners) {
      listener(snap);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.stationReturnSession = null;
    const session = this.xrSession;
    this.xrSession = null;
    void session?.end().catch(() => {});
    this.renderer.setAnimationLoop(null);
    window.removeEventListener('resize', this.resizeHandler);
    this.input.dispose();
    this.hud3d.dispose();
    this.vignette.dispose();
    this.audio.dispose();
    this.scenery?.dispose();
    this.activeWorld?.dispose();
    this.beamGeo.dispose();
    for (const b of this.beams) {
      b.mesh.material.dispose();
    }
    this.renderer.dispose();
  }
}
