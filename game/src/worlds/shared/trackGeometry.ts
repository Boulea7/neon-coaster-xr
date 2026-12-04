import * as THREE from 'three';
import type { TrackFrame, WorldMountContext } from '../../core/worldTypes.ts';

export interface SweptTubeSpec {
  readonly offsetRight: number;
  readonly offsetUp: number;
  readonly radius: number;
  readonly radialSegments: number;
}

export interface TrackBuildOptions {
  readonly segments?: number;
  readonly gauge?: number;
  readonly railRadius?: number;
  readonly spineRadius?: number;
  readonly spineDrop?: number;
  readonly tieSpacing?: number;
  readonly pylonSpacing?: number;
  readonly groundY?: number;
  readonly railMaterial: THREE.Material;
  readonly spineMaterial: THREE.Material;
  readonly tieMaterial: THREE.Material;
  readonly pylonMaterial: THREE.Material;
  readonly tieAccentMaterial?: THREE.Material;
  readonly skipPylonZones?: ReadonlySet<string>;
}

export interface BuiltTrackMeshes {
  readonly trackGroup: THREE.Group;
  readonly supportsGroup: THREE.Group;
  readonly disposables: Array<{ dispose(): void }>;
}

/**
 * Builds a single closed-loop multi-tube BufferGeometry swept along exact TrackFrames.
 * Using the engine's exact parallel-transport + banked frames guarantees zero rail/car drift
 * even through vertical 140m plunges and 360-degree corkscrews.
 */
export function buildSweptTubesGeometry(
  frames: ReadonlyArray<TrackFrame>,
  tubes: ReadonlyArray<SweptTubeSpec>,
): THREE.BufferGeometry {
  const n = frames.length;
  let totalVerts = 0;
  let totalIndices = 0;

  for (const tube of tubes) {
    totalVerts += (n + 1) * (tube.radialSegments + 1);
    totalIndices += n * tube.radialSegments * 6;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  const center = new THREE.Vector3();
  const radialDir = new THREE.Vector3();
  const pt = new THREE.Vector3();

  for (const tube of tubes) {
    const rSeg = tube.radialSegments;
    const baseVertex = vOffset;

    for (let i = 0; i <= n; i++) {
      const f = frames[i % n];
      const uCoord = i / n;

      center
        .copy(f.position)
        .addScaledVector(f.binormal, tube.offsetRight)
        .addScaledVector(f.normal, tube.offsetUp);

      for (let j = 0; j <= rSeg; j++) {
        const theta = (j / rSeg) * Math.PI * 2;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);

        radialDir
          .set(0, 0, 0)
          .addScaledVector(f.binormal, cosT)
          .addScaledVector(f.normal, sinT)
          .normalize();

        pt.copy(center).addScaledVector(radialDir, tube.radius);

        const pIdx = vOffset * 3;
        positions[pIdx] = pt.x;
        positions[pIdx + 1] = pt.y;
        positions[pIdx + 2] = pt.z;

        normals[pIdx] = radialDir.x;
        normals[pIdx + 1] = radialDir.y;
        normals[pIdx + 2] = radialDir.z;

        const uvIdx = vOffset * 2;
        uvs[uvIdx] = uCoord;
        uvs[uvIdx + 1] = j / rSeg;

        vOffset++;
      }
    }

    const ringStride = rSeg + 1;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < rSeg; j++) {
        const a = baseVertex + i * ringStride + j;
        const b = baseVertex + (i + 1) * ringStride + j;
        const c = baseVertex + (i + 1) * ringStride + (j + 1);
        const d = baseVertex + i * ringStride + (j + 1);

        indices[iOffset++] = a;
        indices[iOffset++] = b;
        indices[iOffset++] = d;
        indices[iOffset++] = b;
        indices[iOffset++] = c;
        indices[iOffset++] = d;
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Computes a right-handed basis matrix matching TrackFrame:
 * +X = binormal (right), +Y = normal (up), -Z = tangent (forward).
 */
export function frameToMatrix4(frame: TrackFrame, out: THREE.Matrix4): THREE.Matrix4 {
  const zAxis = _tmpZ.crossVectors(frame.binormal, frame.normal).normalize();
  return out.makeBasis(frame.binormal, frame.normal, zAxis).setPosition(frame.position);
}

const _tmpZ = new THREE.Vector3();

/**
 * Samples N evenly spaced frames along [0, 1) using the engine's canonical track sampler.
 */
export function sampleTrackLoop(ctx: WorldMountContext, count: number): TrackFrame[] {
  const frames: TrackFrame[] = new Array(count);
  for (let i = 0; i < count; i++) {
    frames[i] = ctx.sampleFrame(i / count);
  }
  return frames;
}

/**
 * Builds twin tubular rails, central structural spine, instanced cross-ties,
 * optional emissive tie chevrons, and instanced ground support pylons.
 */
export function buildRollerCoasterTrack(
  ctx: WorldMountContext,
  options: TrackBuildOptions,
): BuiltTrackMeshes {
  const segments = options.segments ?? 520;
  const gauge = options.gauge ?? 1.38;
  const halfGauge = gauge * 0.5;
  const railRadius = options.railRadius ?? 0.068;
  const spineRadius = options.spineRadius ?? 0.115;
  const spineDrop = options.spineDrop ?? 0.44;
  const tieSpacing = options.tieSpacing ?? 1.9;
  const pylonSpacing = options.pylonSpacing ?? 22;
  const groundY = options.groundY ?? 0;

  const trackGroup = new THREE.Group();
  trackGroup.name = 'coaster_track';

  const supportsGroup = new THREE.Group();
  supportsGroup.name = 'coaster_supports';

  const disposables: Array<{ dispose(): void }> = [];
  const frames = sampleTrackLoop(ctx, segments);

  // 1. Twin tubular running rails (merged into 1 draw call)
  const railsGeo = buildSweptTubesGeometry(frames, [
    { offsetRight: -halfGauge, offsetUp: -0.09, radius: railRadius, radialSegments: 8 },
    { offsetRight: halfGauge, offsetUp: -0.09, radius: railRadius, radialSegments: 8 },
  ]);
  disposables.push(railsGeo);
  const railsMesh = new THREE.Mesh(railsGeo, options.railMaterial);
  railsMesh.frustumCulled = false;
  trackGroup.add(railsMesh);

  // 2. Central structural spine beam (1 draw call)
  const spineGeo = buildSweptTubesGeometry(frames, [
    { offsetRight: 0, offsetUp: -spineDrop, radius: spineRadius, radialSegments: 8 },
  ]);
  disposables.push(spineGeo);
  const spineMesh = new THREE.Mesh(spineGeo, options.spineMaterial);
  spineMesh.frustumCulled = false;
  trackGroup.add(spineMesh);

  // 3. Instanced cross-ties connecting left/right rails to spine (1 draw call)
  const tieCount = Math.max(80, Math.floor(ctx.trackLength / tieSpacing));
  const tieGeo = createCrossTieGeometry(gauge, spineDrop);
  disposables.push(tieGeo);
  const tieInst = new THREE.InstancedMesh(tieGeo, options.tieMaterial, tieCount);
  tieInst.name = 'Spline sleepers';
  tieInst.frustumCulled = false;

  let accentInst: THREE.InstancedMesh | null = null;
  if (options.tieAccentMaterial) {
    const accentGeo = new THREE.BoxGeometry(gauge * 0.86, 0.045, 0.09);
    disposables.push(accentGeo);
    accentInst = new THREE.InstancedMesh(accentGeo, options.tieAccentMaterial, tieCount);
    accentInst.frustumCulled = false;
  }

  const mat = new THREE.Matrix4();
  const accentOffset = new THREE.Matrix4().makeTranslation(0, -0.15, 0);
  const accentMat = new THREE.Matrix4();

  for (let i = 0; i < tieCount; i++) {
    const u = i / tieCount;
    const frame = ctx.sampleFrame(u);
    frameToMatrix4(frame, mat);
    tieInst.setMatrixAt(i, mat);
    if (accentInst) {
      accentMat.multiplyMatrices(mat, accentOffset);
      accentInst.setMatrixAt(i, accentMat);
    }
  }
  tieInst.instanceMatrix.needsUpdate = true;
  trackGroup.add(tieInst);
  if (accentInst) {
    accentInst.instanceMatrix.needsUpdate = true;
    trackGroup.add(accentInst);
  }

  // 4. Support pylons / piers dropping down to groundY (1 draw call, hidden in MR mode)
  const pylonCandidates: Array<{ x: number; yTop: number; z: number; height: number }> = [];
  const pylonCountMax = Math.max(12, Math.floor(ctx.trackLength / pylonSpacing));
  const skipZones = options.skipPylonZones ?? new Set(['corkscrew', 'tunnel']);

  for (let i = 0; i < pylonCountMax; i++) {
    const u = i / pylonCountMax;
    const frame = ctx.sampleFrame(u);
    if (skipZones.has(frame.zone)) continue;
    if (frame.normal.y < 0.35) continue;

    const topX = frame.position.x - frame.normal.x * (spineDrop + 0.05);
    const topY = frame.position.y - frame.normal.y * (spineDrop + 0.05);
    const topZ = frame.position.z - frame.normal.z * (spineDrop + 0.05);
    const height = topY - groundY;
    if (height < 3.5) continue;

    pylonCandidates.push({ x: topX, yTop: topY, z: topZ, height });
  }

  if (pylonCandidates.length > 0) {
    const pylonGeo = new THREE.CylinderGeometry(0.28, 0.44, 1, 8, 1);
    disposables.push(pylonGeo);
    const pylonInst = new THREE.InstancedMesh(pylonGeo, options.pylonMaterial, pylonCandidates.length);
    pylonInst.frustumCulled = false;

    const pScale = new THREE.Vector3();
    const pPos = new THREE.Vector3();
    const pQuat = new THREE.Quaternion();

    for (let i = 0; i < pylonCandidates.length; i++) {
      const p = pylonCandidates[i];
      pPos.set(p.x, groundY + p.height * 0.5, p.z);
      pScale.set(1, p.height, 1);
      mat.compose(pPos, pQuat, pScale);
      pylonInst.setMatrixAt(i, mat);
    }
    pylonInst.instanceMatrix.needsUpdate = true;
    supportsGroup.add(pylonInst);
  }

  return { trackGroup, supportsGroup, disposables };
}

/**
 * Builds a single crisp U-truss cross-tie BufferGeometry joining left rail, right rail, and spine.
 */
function createCrossTieGeometry(gauge: number, spineDrop: number): THREE.BufferGeometry {
  const half = gauge * 0.5;
  const parts: THREE.BufferGeometry[] = [];

  // Top horizontal tie bar
  const topBar = new THREE.BoxGeometry(gauge + 0.14, 0.085, 0.16);
  topBar.translate(0, -0.17, 0);
  parts.push(topBar);

  // Left angled strut down to spine
  const strutLen = Math.hypot(half * 0.88, spineDrop - 0.17);
  const strutAngle = Math.atan2(half * 0.88, spineDrop - 0.17);

  const leftStrut = new THREE.BoxGeometry(0.085, strutLen, 0.12);
  leftStrut.rotateZ(strutAngle);
  leftStrut.translate(-half * 0.44, -(spineDrop + 0.17) * 0.5, 0);
  parts.push(leftStrut);

  const rightStrut = new THREE.BoxGeometry(0.085, strutLen, 0.12);
  rightStrut.rotateZ(-strutAngle);
  rightStrut.translate(half * 0.44, -(spineDrop + 0.17) * 0.5, 0);
  parts.push(rightStrut);

  const merged = mergeSimpleGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

/**
 * Lightweight zero-dependency indexed BufferGeometry merger for procedural structural pieces.
 */
export function mergeSimpleGeometries(geoms: ReadonlyArray<THREE.BufferGeometry>): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;

  for (const g of geoms) {
    const pos = g.getAttribute('position');
    totalVerts += pos.count;
    totalIndices += g.index ? g.index.count : pos.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint32Array(totalIndices);

  let vCursor = 0;
  let iCursor = 0;

  for (const g of geoms) {
    const pos = g.getAttribute('position');
    const norm = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const base = vCursor;

    for (let i = 0; i < pos.count; i++) {
      positions[vCursor * 3] = pos.getX(i);
      positions[vCursor * 3 + 1] = pos.getY(i);
      positions[vCursor * 3 + 2] = pos.getZ(i);

      if (norm) {
        normals[vCursor * 3] = norm.getX(i);
        normals[vCursor * 3 + 1] = norm.getY(i);
        normals[vCursor * 3 + 2] = norm.getZ(i);
      } else {
        normals[vCursor * 3 + 1] = 1;
      }

      if (uv) {
        uvs[vCursor * 2] = uv.getX(i);
        uvs[vCursor * 2 + 1] = uv.getY(i);
      }
      vCursor++;
    }

    if (g.index) {
      for (let i = 0; i < g.index.count; i++) {
        indices[iCursor++] = base + g.index.getX(i);
      }
    } else {
      for (let i = 0; i < pos.count; i++) {
        indices[iCursor++] = base + i;
      }
    }
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  out.setIndex(new THREE.BufferAttribute(indices, 1));
  out.computeBoundingSphere();
  return out;
}

/**
 * Deterministic PRNG (Mulberry32) so both worlds render reproducibly across sessions and tests.
 */
export function createSeededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Computes minimum horizontal or 3D distance from point (x, y, z) to sampled track points.
 * Used to keep procedural buildings, arches, and trees cleanly clear of the coaster envelope.
 */
export function minDistanceToTrackXZ(
  x: number,
  z: number,
  trackFrames: ReadonlyArray<TrackFrame>,
): number {
  let minSq = Infinity;
  for (let i = 0; i < trackFrames.length; i += 2) {
    const p = trackFrames[i].position;
    const dx = x - p.x;
    const dz = z - p.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < minSq) minSq = dSq;
  }
  return Math.sqrt(minSq);
}

export function minDistanceToTrack3D(
  x: number,
  y: number,
  z: number,
  trackFrames: ReadonlyArray<TrackFrame>,
): number {
  let minSq = Infinity;
  for (let i = 0; i < trackFrames.length; i++) {
    const p = trackFrames[i].position;
    const dx = x - p.x;
    const dy = y - p.y;
    const dz = z - p.z;
    const dSq = dx * dx + dy * dy + dz * dz;
    if (dSq < minSq) minSq = dSq;
  }
  return Math.sqrt(minSq);
}
