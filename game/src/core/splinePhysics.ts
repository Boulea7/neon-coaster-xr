import * as THREE from 'three';
import type {
  CorkscrewSegment,
  TrackFrame,
  TrackPhysicsConfig,
  TrackWaypoint,
  TrackZone,
} from './worldTypes.ts';

const LUT_SAMPLES = 720;
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const FALLBACK_UP = new THREE.Vector3(0, 0, 1);

function wrapUnit(u: number): number {
  const m = u % 1;
  return m < 0 ? m + 1 : m;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

interface FrameRecord {
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  normal: THREE.Vector3;
  binormal: THREE.Vector3;
  bankAngle: number;
  curvature: number;
  zone: TrackZone;
}

/**
 * Closed-loop 3D Catmull-Rom coaster spline with parallel-transport frames,
 * automatic lateral-G banking, smooth corkscrew barrel rolls, and energy-conserving
 * gravity + chain-lift + boost physics.
 */
export class CoasterSplinePhysics {
  readonly curve: THREE.CatmullRomCurve3;
  readonly totalLength: number;
  readonly config: TrackPhysicsConfig;
  private readonly frames: FrameRecord[];
  private readonly minElevation: number;
  private readonly maxElevation: number;

  // Dynamic ride state
  u = 0;
  lap = 1;
  speedMps: number;
  gForce = 1.0;
  lateralG = 0.0;
  inLift = false;
  boostBonusMps = 0;
  boostTimer = 0;
  private referenceEnergy: number;
  private prevVelocity = new THREE.Vector3();
  private hasPrevVelocity = false;

  // Reusable temporaries for zero-allocation physics steps
  private readonly tmpFrameA: TrackFrame = createEmptyTrackFrame();
  private readonly tmpVelocity = new THREE.Vector3();
  private readonly tmpAccel = new THREE.Vector3();

  constructor(waypoints: ReadonlyArray<TrackWaypoint>, config: TrackPhysicsConfig) {
    if (waypoints.length < 4) {
      throw new Error('Coaster spline requires at least 4 waypoints');
    }
    this.config = config;
    const points = waypoints.map((wp) => new THREE.Vector3(wp.pos[0], wp.pos[1], wp.pos[2]));
    this.curve = new THREE.CatmullRomCurve3(points, true, 'centripetal', 0.5);
    this.curve.arcLengthDivisions = LUT_SAMPLES * 2;
    this.totalLength = this.curve.getLength();

    this.frames = this.buildParallelTransportFrames(waypoints, config);

    let minY = Infinity;
    let maxY = -Infinity;
    for (const f of this.frames) {
      if (f.position.y < minY) minY = f.position.y;
      if (f.position.y > maxY) maxY = f.position.y;
    }
    this.minElevation = minY;
    this.maxElevation = maxY;

    this.speedMps = clamp(config.liftSpeed, config.minSpeed, config.maxSpeed);
    const startY = this.frames[0].position.y;
    this.referenceEnergy = 0.5 * this.speedMps * this.speedMps + config.gravity * startY;
  }

  private buildParallelTransportFrames(
    waypoints: ReadonlyArray<TrackWaypoint>,
    config: TrackPhysicsConfig,
  ): FrameRecord[] {
    const n = LUT_SAMPLES;
    const positions: THREE.Vector3[] = new Array(n);
    const tangents: THREE.Vector3[] = new Array(n);

    for (let i = 0; i < n; i++) {
      const u = i / n;
      positions[i] = this.curve.getPointAt(u);
      tangents[i] = this.curve.getTangentAt(u).normalize();
    }

    // Map each waypoint to its nearest normalized arc-length parameter so zones and bank overrides align tightly.
    const wpParams: Array<{ u: number; zone: TrackZone; bankOverride?: number }> = waypoints.map(
      (wp, idx) => {
        const approxU = idx / waypoints.length;
        const targetPos = new THREE.Vector3(wp.pos[0], wp.pos[1], wp.pos[2]);
        let bestIdx = Math.round(approxU * n) % n;
        let bestDistSq = Infinity;
        const searchWindow = Math.max(12, Math.floor(n / waypoints.length) * 2);
        for (let offset = -searchWindow; offset <= searchWindow; offset++) {
          const cand = (bestIdx + offset + n) % n;
          const dSq = positions[cand].distanceToSquared(targetPos);
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestIdx = cand;
          }
        }
        return {
          u: bestIdx / n,
          zone: wp.zone ?? 'scenic',
          bankOverride: wp.bankOverride,
        };
      },
    );

    // Ensure waypoint params are strictly monotonic in arc-length order.
    wpParams.sort((a, b) => a.u - b.u);

    const zones: TrackZone[] = new Array(n);
    const bankOverrides: Array<number | undefined> = new Array(n);
    for (let i = 0; i < n; i++) {
      const u = i / n;
      let wpIdx = wpParams.length - 1;
      for (let j = 0; j < wpParams.length; j++) {
        if (wpParams[j].u <= u) {
          wpIdx = j;
        } else {
          break;
        }
      }
      const nextIdx = (wpIdx + 1) % wpParams.length;
      const curWp = wpParams[wpIdx];
      const nextWp = wpParams[nextIdx];
      zones[i] = curWp.zone;

      if (curWp.bankOverride !== undefined || nextWp.bankOverride !== undefined) {
        const span =
          nextWp.u > curWp.u ? nextWp.u - curWp.u : 1 - curWp.u + nextWp.u;
        const localDelta = u >= curWp.u ? u - curWp.u : 1 - curWp.u + u;
        const frac = span > 1e-5 ? smoothstep(0, 1, localDelta / span) : 0;
        const a = curWp.bankOverride ?? 0;
        const b = nextWp.bankOverride ?? 0;
        bankOverrides[i] = a + (b - a) * frac;
      }
    }

    // Build initial twist-free Bishop (parallel-transport) normals around the closed curve.
    const baseNormals: THREE.Vector3[] = new Array(n);
    const t0 = tangents[0];
    const refUp = Math.abs(t0.dot(WORLD_UP)) > 0.94 ? FALLBACK_UP : WORLD_UP;
    const n0 = refUp.clone().addScaledVector(t0, -refUp.dot(t0)).normalize();
    baseNormals[0] = n0;

    const rotAxis = new THREE.Vector3();
    const rotQuat = new THREE.Quaternion();
    for (let i = 1; i < n; i++) {
      const prevT = tangents[i - 1];
      const curT = tangents[i];
      const dot = clamp(prevT.dot(curT), -1, 1);
      const nextN = baseNormals[i - 1].clone();
      if (dot < 0.999999) {
        rotAxis.crossVectors(prevT, curT);
        if (rotAxis.lengthSq() > 1e-12) {
          rotAxis.normalize();
          rotQuat.setFromAxisAngle(rotAxis, Math.acos(dot));
          nextN.applyQuaternion(rotQuat);
        }
      }
      nextN.addScaledVector(curT, -nextN.dot(curT)).normalize();
      baseNormals[i] = nextN;
    }

    // Close the loop smoothly by distributing any seam twist evenly around the spline.
    const lastT = tangents[n - 1];
    const closeN = baseNormals[n - 1].clone();
    const dotClose = clamp(lastT.dot(t0), -1, 1);
    if (dotClose < 0.999999) {
      rotAxis.crossVectors(lastT, t0);
      if (rotAxis.lengthSq() > 1e-12) {
        rotAxis.normalize();
        rotQuat.setFromAxisAngle(rotAxis, Math.acos(dotClose));
        closeN.applyQuaternion(rotQuat);
      }
    }
    closeN.addScaledVector(t0, -closeN.dot(t0)).normalize();
    const seamSin = new THREE.Vector3().crossVectors(closeN, baseNormals[0]).dot(t0);
    const seamCos = clamp(closeN.dot(baseNormals[0]), -1, 1);
    const seamAngle = Math.atan2(seamSin, seamCos);

    for (let i = 0; i < n; i++) {
      const twist = (seamAngle * i) / n;
      rotQuat.setFromAxisAngle(tangents[i], twist);
      baseNormals[i].applyQuaternion(rotQuat).normalize();
    }

    // Align upright gently toward world-up wherever the track is not near-vertical, so seats feel grounded.
    const uprightNormals: THREE.Vector3[] = new Array(n);
    for (let i = 0; i < n; i++) {
      const t = tangents[i];
      const projectedUp = WORLD_UP.clone().addScaledVector(t, -WORLD_UP.dot(t));
      const horizLen = projectedUp.length();
      if (horizLen > 0.25) {
        projectedUp.divideScalar(horizLen);
        const blend = smoothstep(0.25, 0.55, horizLen);
        const aligned = baseNormals[i]
          .clone()
          .lerp(projectedUp, blend)
          .addScaledVector(t, 0);
        aligned.addScaledVector(t, -aligned.dot(t)).normalize();
        uprightNormals[i] = aligned;
      } else {
        uprightNormals[i] = baseNormals[i].clone();
      }
    }

    // Compute signed lateral curvature and target banking roll angle = atan(v_ref^2 * k_lat / g).
    const ds = this.totalLength / n;
    const rawCurvatures = new Float64Array(n);
    const rawBank = new Float64Array(n);
    const refSpeed = (config.minSpeed + config.maxSpeed) * 0.52;

    for (let i = 0; i < n; i++) {
      const prevT = tangents[(i - 1 + n) % n];
      const nextT = tangents[(i + 1) % n];
      const dTds = nextT.clone().sub(prevT).divideScalar(2 * ds);
      const curvature = dTds.length();
      rawCurvatures[i] = curvature;

      const right = new THREE.Vector3().crossVectors(tangents[i], uprightNormals[i]).normalize();
      const lateralCurvature = dTds.dot(right);
      const autoBank = clamp(
        Math.atan((refSpeed * refSpeed * lateralCurvature) / Math.max(config.gravity, 1)),
        -0.92,
        0.92,
      );
      rawBank[i] = bankOverrides[i] !== undefined ? bankOverrides[i]! : autoBank;
    }

    // Circular Gaussian-like smoothing on bank angle so roll transitions feel buttery at 90fps.
    const smoothBank = new Float64Array(n);
    const kernelRadius = 9;
    for (let i = 0; i < n; i++) {
      let sum = 0;
      let weightSum = 0;
      for (let k = -kernelRadius; k <= kernelRadius; k++) {
        const w = Math.exp(-(k * k) / 18);
        sum += rawBank[(i + k + n) % n] * w;
        weightSum += w;
      }
      smoothBank[i] = sum / weightSum;
    }

    // Add explicit smoothstep corkscrew barrel rolls (e.g., Track 1's 360-degree neon corkscrew).
    const corkscrews = config.corkscrews ?? [];
    const frames: FrameRecord[] = new Array(n);

    for (let i = 0; i < n; i++) {
      const u = i / n;
      let totalRoll = smoothBank[i];
      let zone = zones[i];
      for (const seg of corkscrews) {
        totalRoll += evaluateCorkscrewRoll(seg, u);
        if (u >= seg.uStart && u <= seg.uEnd) {
          zone = 'corkscrew';
        }
      }

      // Positive roll banks right side down (turning right feels pressed into the seat).
      rotQuat.setFromAxisAngle(tangents[i], -totalRoll);
      const normal = uprightNormals[i].clone().applyQuaternion(rotQuat).normalize();
      const binormal = new THREE.Vector3().crossVectors(tangents[i], normal).normalize();

      frames[i] = {
        position: positions[i],
        tangent: tangents[i],
        normal,
        binormal,
        bankAngle: totalRoll,
        curvature: rawCurvatures[i],
        zone,
      };
    }

    return frames;
  }

  sampleFrame(u: number, out?: TrackFrame): TrackFrame {
    const target = out ?? createEmptyTrackFrame();
    const wrapped = wrapUnit(u);
    const scaled = wrapped * LUT_SAMPLES;
    const i0 = Math.floor(scaled) % LUT_SAMPLES;
    const i1 = (i0 + 1) % LUT_SAMPLES;
    const frac = scaled - Math.floor(scaled);

    const a = this.frames[i0];
    const b = this.frames[i1];

    target.u = wrapped;
    target.position.lerpVectors(a.position, b.position, frac);
    target.tangent.lerpVectors(a.tangent, b.tangent, frac).normalize();
    target.normal.lerpVectors(a.normal, b.normal, frac);
    // Keep normal strictly orthogonal to tangent after interpolation.
    target.normal.addScaledVector(target.tangent, -target.normal.dot(target.tangent)).normalize();
    target.binormal.crossVectors(target.tangent, target.normal).normalize();
    target.bankAngle = a.bankAngle + (b.bankAngle - a.bankAngle) * frac;
    target.curvature = a.curvature + (b.curvature - a.curvature) * frac;
    target.zone = frac < 0.5 ? a.zone : b.zone;
    return target;
  }

  applyBoost(impulseMps: number, durationSec = 2.8): void {
    this.boostBonusMps = Math.min(this.boostBonusMps + impulseMps, 26);
    this.boostTimer = Math.max(this.boostTimer, durationSec);
  }

  reset(): void {
    this.u = 0;
    this.lap = 1;
    this.speedMps = clamp(this.config.liftSpeed, this.config.minSpeed, this.config.maxSpeed);
    const startY = this.frames[0].position.y;
    this.referenceEnergy = 0.5 * this.speedMps * this.speedMps + this.config.gravity * startY;
    this.boostBonusMps = 0;
    this.boostTimer = 0;
    this.gForce = 1.0;
    this.lateralG = 0.0;
    this.inLift = this.frames[0].zone === 'lift';
    this.hasPrevVelocity = false;
  }

  /**
   * Advances the coaster car by `dt` seconds (after time scaling like Breach Slow-Mo).
   * Returns `true` when the car crosses the lap boundary (u wraps past 1.0).
   */
  step(dt: number, drive = 0, speedLimit = Infinity): boolean {
    const safeDt = clamp(dt, 0, 0.05);
    if (safeDt <= 0) {
      return false;
    }

    const frame = this.sampleFrame(this.u, this.tmpFrameA);
    const y = frame.position.y;
    const g = this.config.gravity;
    const slopeSin = frame.tangent.y;

    this.inLift = frame.zone === 'lift' || (frame.zone === 'station' && slopeSin > 0.08);

    if (this.boostTimer > 0) {
      this.boostTimer = Math.max(0, this.boostTimer - safeDt);
      if (this.boostTimer === 0) {
        this.boostBonusMps = Math.max(0, this.boostBonusMps - 14 * safeDt);
      }
    } else if (this.boostBonusMps > 0) {
      this.boostBonusMps = Math.max(0, this.boostBonusMps - 12 * safeDt);
    }

    if (this.inLift) {
      // Chain lift motor smoothly regulates climbing speed and replenishes potential energy at the crest.
      const liftTarget = Math.max(2, this.config.liftSpeed + this.boostBonusMps * 0.4 + drive * 3);
      this.speedMps += (liftTarget - this.speedMps) * Math.min(1, safeDt * 4.5);
      this.referenceEnergy = 0.5 * this.speedMps * this.speedMps + g * y;
    } else {
      // Conservation of mechanical energy: v = sqrt(max(v_min^2, 2 * (E - g*h))) with gentle aero drag.
      const dragLoss = this.config.drag * this.speedMps * this.speedMps * safeDt;
      this.referenceEnergy = Math.max(
        this.referenceEnergy - dragLoss,
        0.5 * this.config.minSpeed * this.config.minSpeed + g * y,
      );

      // Boost zone pads along the track inject subtle extra kinetic energy so laps stay thrilling.
      if (frame.zone === 'boost') {
        const targetEnergy = 0.5 * (this.config.maxSpeed * 0.88) ** 2 + g * y;
        this.referenceEnergy += Math.max(0, targetEnergy - this.referenceEnergy) * Math.min(1, safeDt * 1.8);
      }

      const energyKinetic = Math.max(
        0.5 * this.config.minSpeed * this.config.minSpeed,
        this.referenceEnergy - g * y,
      );
      const gravSpeed = Math.sqrt(2 * energyKinetic);
      const targetSpeed = clamp(
        gravSpeed + this.boostBonusMps + drive * 3,
        Math.max(2, this.config.minSpeed + Math.min(0, drive * 3)),
        this.config.maxSpeed + this.boostBonusMps * 0.5,
      );
      this.speedMps += (targetSpeed - this.speedMps) * Math.min(1, safeDt * 8.0);
    }

    this.speedMps = Math.min(this.speedMps, speedLimit);
    const du = (this.speedMps * safeDt) / Math.max(this.totalLength, 1);
    const nextU = this.u + du;
    const completedLap = nextU >= 1.0;
    this.u = wrapUnit(nextU);
    if (completedLap) {
      this.lap += 1;
    }

    // Update physical G-force telemetry from velocity derivative + gravity projection.
    const nextFrame = this.sampleFrame(this.u, this.tmpFrameA);
    this.tmpVelocity.copy(nextFrame.tangent).multiplyScalar(this.speedMps);
    if (this.hasPrevVelocity) {
      this.tmpAccel.subVectors(this.tmpVelocity, this.prevVelocity).divideScalar(safeDt);
      // Felt acceleration (specific force) = a_car - g_vec, where g_vec = (0, -g, 0).
      const feltNormal = (this.tmpAccel.dot(nextFrame.normal) + g * nextFrame.normal.y) / g;
      const feltLateral = (this.tmpAccel.dot(nextFrame.binormal) + g * nextFrame.binormal.y) / g;
      const smooth = Math.min(1, safeDt * 10);
      this.gForce += (clamp(feltNormal, -1.5, 5.2) - this.gForce) * smooth;
      this.lateralG += (clamp(feltLateral, -2.5, 2.5) - this.lateralG) * smooth;
    } else {
      this.gForce = 1.0;
      this.lateralG = 0.0;
      this.hasPrevVelocity = true;
    }
    this.prevVelocity.copy(this.tmpVelocity);

    return completedLap;
  }

  getElevationBounds(): { min: number; max: number } {
    return { min: this.minElevation, max: this.maxElevation };
  }
}

export function createEmptyTrackFrame(): TrackFrame {
  return {
    u: 0,
    position: new THREE.Vector3(),
    tangent: new THREE.Vector3(0, 0, -1),
    normal: new THREE.Vector3(0, 1, 0),
    binormal: new THREE.Vector3(1, 0, 0),
    bankAngle: 0,
    curvature: 0,
    zone: 'station',
  };
}

function evaluateCorkscrewRoll(seg: CorkscrewSegment, u: number): number {
  if (u <= seg.uStart) return 0;
  if (u >= seg.uEnd) return seg.turns * Math.PI * 2;
  const t = smoothstep(seg.uStart, seg.uEnd, u);
  return seg.turns * Math.PI * 2 * t;
}
