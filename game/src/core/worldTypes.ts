import type * as THREE from 'three';
import {
  CANONICAL_TRACK_IDS,
  isCanonicalTrackId,
  type CanonicalTrackId,
} from './trackIds.ts';

// T04 integration closure (docs/iterate/contracts/B-T04.md): after the D-zone
// world rename, C-zone dictionary/DOM seams and E-zone save migration merged,
// the runtime id domain is the canonical contract union. The retired
// `nightCity2077` literal survives only in trackIds.ts alias tables and in
// boundary migration / compatibility tests; callers resolve raw ids through
// resolveTrackId / parseTrackParam.
export const TRACK_IDS = CANONICAL_TRACK_IDS;
export type TrackId = CanonicalTrackId;
export function isTrackId(value: unknown): value is TrackId {
  return isCanonicalTrackId(value);
}
export function nextTrack(id: TrackId): TrackId {
  return TRACK_IDS[(TRACK_IDS.indexOf(id) + 1) % TRACK_IDS.length];
}
export type WorldTheme = 'cyberpunk' | 'arcane' | 'maritime';
export type Locale = 'zh-CN' | 'en-US';
export type ComfortMode = 'full_vr' | 'comfort_vignette' | 'mr_passthrough';
export type ChallengeModeId = 'arcade' | 'time_trial' | 'scenic' | 'mr_cockpit';

export interface ChallengeModeDescriptor {
  readonly id: ChallengeModeId;
  readonly name: { readonly zh: string; readonly en: string };
  readonly description: { readonly zh: string; readonly en: string };
  readonly speedMultiplier: number;
  readonly targetsEnabled: boolean;
  readonly forcesMrPassthrough: boolean;
  readonly comboWindowSec: number;
}

export interface LeaderboardEntry {
  readonly trackId: TrackId;
  readonly modeId: ChallengeModeId;
  readonly score: number;
  readonly maxCombo: number;
  readonly lapTimeSec: number;
  readonly titleZh: string;
  readonly titleEn: string;
  readonly achievedAt: number;
}

export interface UnlockedTitle {
  readonly id: string;
  readonly zh: string;
  readonly en: string;
}

export interface ChallengeRunInput {
  readonly trackId: TrackId;
  readonly modeId: ChallengeModeId;
  readonly score: number;
  readonly maxCombo: number;
  readonly lapTimeSec: number;
}

export interface ChallengeModeManager {
  getMode(id?: ChallengeModeId): ChallengeModeDescriptor;
  setMode(id: ChallengeModeId): ChallengeModeDescriptor;
  cycleMode(): ChallengeModeDescriptor;
  listModes(): ReadonlyArray<ChallengeModeDescriptor>;
  recordRun(run: ChallengeRunInput): {
    readonly entry: LeaderboardEntry;
    readonly isNewRecord: boolean;
    readonly unlockedTitle: UnlockedTitle;
  };
  getLeaderboard(trackId?: TrackId, limit?: number): ReadonlyArray<LeaderboardEntry>;
  getBestScore(trackId: TrackId, modeId?: ChallengeModeId): number;
  getUnlockedTitles(): ReadonlyArray<UnlockedTitle>;
}

export interface MusicComposerParams {
  readonly speedKmh: number;
  readonly inLift: boolean;
  readonly boostActive: boolean;
  readonly breachActive: boolean;
  readonly combo: number;
  readonly paused: boolean;
  readonly modeId: ChallengeModeId;
}

export interface MusicComposerHandle {
  setTheme(theme: WorldTheme): void;
  update(dt: number, params: MusicComposerParams): void;
  dispose(): void;
}

export type TrackZone =
  | 'station'
  | 'lift'
  | 'drop'
  | 'boost'
  | 'corkscrew'
  | 'tunnel'
  | 'scenic';

export type TargetKind =
  | 'drone'
  | 'wraith'
  | 'boost_gate'
  | 'barrier'
  | 'postmark'
  | 'mail_catcher'
  | 'frog';

export interface TrackWaypoint {
  readonly pos: readonly [number, number, number];
  /** Optional explicit banking roll angle in radians overriding automatic lateral-G banking. */
  readonly bankOverride?: number;
  readonly zone?: TrackZone;
}

export interface CorkscrewSegment {
  /** Normalized arc-length start position in [0, 1). */
  readonly uStart: number;
  /** Normalized arc-length end position in [0, 1]. */
  readonly uEnd: number;
  /** Number of full 360-degree barrel rolls across [uStart, uEnd] (positive or negative). */
  readonly turns: number;
}

export interface TrackPhysicsConfig {
  readonly minSpeed: number;
  readonly maxSpeed: number;
  readonly liftSpeed: number;
  readonly gravity: number;
  readonly drag: number;
  readonly corkscrews?: ReadonlyArray<CorkscrewSegment>;
}

/**
 * Right-handed coaster frame at normalized arc-length `u` in [0, 1).
 * Rig orientation maps:
 *   +X -> binormal (right)
 *   +Y -> normal (local up, including banking and corkscrew roll)
 *   -Z -> tangent (forward along the track)
 */
export interface TrackFrame {
  u: number;
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  normal: THREE.Vector3;
  binormal: THREE.Vector3;
  bankAngle: number;
  curvature: number;
  zone: TrackZone;
}

export interface WorldMountContext {
  /** Samples the exact parallel-transport + banked track frame at normalized arc-length u in [0, 1). */
  sampleFrame(u: number, out?: TrackFrame): TrackFrame;
  readonly trackLength: number;
  readonly mrMode: boolean;
  readonly renderer?: THREE.WebGLRenderer;
}

export interface InteractiveTarget {
  readonly id: string;
  readonly kind: TargetKind;
  /** Normalized spline position along the track loop. */
  readonly u: number;
  /** Renderable root object (engine supports both ray-sphere hit tests and Three.js raycast). */
  readonly mesh: THREE.Object3D;
  /** Some targets are available only within sight of their own section. */
  inRange?: boolean;
  /** Forgiving hit sphere radius in meters for smooth 90fps VR aiming. */
  readonly hitRadius: number;
  readonly points: number;
  /** Extra forward velocity impulse (m/s) when triggered (e.g., Signal Boost Gate / Starlight Ring). */
  readonly boostImpulse?: number;
  /** Breach Slow-Mo / Arcane Surge energy charge in [0, 1]. */
  readonly breachCharge?: number;
  alive: boolean;
  getWorldPosition(out: THREE.Vector3): THREE.Vector3;
}

export interface HitOutcome {
  readonly id: string;
  readonly kind: TargetKind;
  readonly points: number;
  readonly boostImpulse: number;
  readonly breachCharge: number;
  readonly isBoostGate: boolean;
}

export interface RideTelemetry {
  readonly targetsEnabled?: boolean;
  readonly u: number;
  readonly speedMps: number;
  readonly speedKmh: number;
  readonly gForce: number;
  readonly lateralG: number;
  readonly lap: number;
  readonly inLift: boolean;
  readonly mrMode: boolean;
  readonly breachActive: boolean;
  readonly boostActive: boolean;
  readonly paused: boolean;
  readonly score: number;
  readonly combo: number;
  readonly carPosition: THREE.Vector3;
  readonly carForward: THREE.Vector3;
}

export interface WorldEnvironment {
  readonly backgroundColor: number;
  readonly fogColor: number;
  readonly fogDensity: number;
}

export interface WorldInstance {
  /** Static + animated world root added directly to the Three.js scene. */
  readonly worldRoot: THREE.Group;
  /**
   * 3D coaster car cockpit attached to the engine's moving coaster rig.
   * Local coordinates: -Z forward, +Y up, +X right. Rider eye sits near (0, 1.25, 0.15).
   */
  readonly cockpitRoot: THREE.Group;
  /** Child anchor inside cockpitRoot where the engine mounts the floating 3D dash HUD. */
  readonly hudAnchor: THREE.Object3D;
  /** Child anchors inside cockpitRoot representing emitter / wand tips for shot origins. */
  readonly muzzleAnchors: ReadonlyArray<THREE.Object3D>;
  readonly environment: WorldEnvironment;
  getTargets(): ReadonlyArray<InteractiveTarget>;
  update(dt: number, elapsed: number, ride: RideTelemetry): void;
  onTargetHit(id: string, hitPoint: THREE.Vector3): HitOutcome | null;
  spawnShotEffect(origin: THREE.Vector3, target: THREE.Vector3): void;
  setMrMode(enabled: boolean): void;
  resetForLap(): void;
  dispose(): void;
}

export interface WorldTrackPlugin {
  readonly id: TrackId;
  readonly theme: WorldTheme;
  readonly name: { readonly zh: string; readonly en: string };
  readonly subtitle: { readonly zh: string; readonly en: string };
  readonly accentColor: number;
  readonly secondaryColor: number;
  readonly targetLapSeconds: number;
  readonly waypoints: ReadonlyArray<TrackWaypoint>;
  readonly physics: TrackPhysicsConfig;
  mount(ctx: WorldMountContext): WorldInstance;
}
