import * as THREE from 'three';
import type {
  HitOutcome,
  InteractiveTarget,
  RideTelemetry,
  TrackFrame,
  TrackWaypoint,
  WorldInstance,
  WorldMountContext,
  WorldTrackPlugin,
} from '../core/worldTypes.ts';
import { WorldFxPool } from './shared/fxPool.ts';
import {
  createAnimatedRailMaterial,
  createCyberSkyDomeMaterial,
  createCyberSkyscraperMaterial,
  createHoloBillboardAtlas,
  createHoloBillboardMaterial,
  createNeonRainMaterial,
  createPortalFieldMaterial,
  createWetGridFloorMaterial,
} from './shared/shaders.ts';
import {
  buildRollerCoasterTrack,
  createSeededRandom,
  frameToMatrix4,
  mergeSimpleGeometries,
  minDistanceToTrackXZ,
  sampleTrackLoop,
} from './shared/trackGeometry.ts';
import { MILK_FROG_TARGET_ID, mountMilkFrog } from './rainlineFrog.ts';
import { mountRainlineNeonPylons } from './tracksideLights.ts';

const BG_COLOR = 0x050714;
const FOG_COLOR = 0x353646;
const FOG_DENSITY = 0.0024;
const TWILIGHT_DIRECTION = new THREE.Vector3(-0.52, 0.32, -0.79).normalize();

/**
 * ~1060m closed-loop cyberpunk roller coaster spline (clean clock-face loop, zero crossings):
 * Hovering sky-station -> steep cyber-spire chain lift (18m -> 158m) ->
 * towering 142m vertical neon plunge (158m -> 16m) -> banked megastructure canyon weave ->
 * orbital highway spiral climb (24m -> 96m) -> 360° glowing corkscrew tunnel ->
 * hovering neon cyber-bridge finish!
 */
const RAINLINE_CITY_WAYPOINTS: ReadonlyArray<TrackWaypoint> = [
  // 0-1: Hovering Sky-Station (heading -Z)
  { pos: [0, 18, 28], zone: 'station', bankOverride: 0 },
  { pos: [0, 18, -14], zone: 'station', bankOverride: 0 },
  // 2-5: Steep Cyber-Spire Chain Lift (18m -> 158m)
  { pos: [2, 34, -56], zone: 'lift' },
  { pos: [12, 78, -96], zone: 'lift' },
  { pos: [34, 126, -130], zone: 'lift' },
  { pos: [68, 155, -150], zone: 'lift' },
  // 6: Skyline Overlook Crest (158m)
  { pos: [108, 158, -154], zone: 'scenic' },
  // 7-10: Towering 142m Vertical Neon Plunge (158m -> 16m)
  { pos: [146, 138, -140], zone: 'drop' },
  { pos: [176, 82, -114], zone: 'drop' },
  { pos: [198, 28, -80], zone: 'drop' },
  { pos: [212, 16, -38], zone: 'boost' },
  // 11-15: Banked Megastructure Canyon Weave (high-speed S-curves!)
  { pos: [230, 28, 12], zone: 'scenic' },
  { pos: [198, 38, 62], zone: 'scenic' },
  { pos: [222, 20, 112], zone: 'boost' },
  { pos: [188, 34, 158], zone: 'scenic' },
  { pos: [138, 24, 186], zone: 'scenic' },
  // 16-18: Orbital Highway Spiral Climb (24m -> 96m)
  { pos: [84, 46, 198], zone: 'boost' },
  { pos: [34, 72, 190], zone: 'boost' },
  { pos: [-4, 94, 166], zone: 'scenic' },
  // 19-21: 360° Glowing Corkscrew Tunnel (diving 94m -> 44m along western skyline!)
  { pos: [-20, 82, 134], zone: 'corkscrew' },
  { pos: [-26, 62, 102], zone: 'corkscrew' },
  { pos: [-22, 44, 74], zone: 'corkscrew' },
  // 22-24: Hovering Cyber-Bridge Finish (sweeping neon cable-stayed sky-bridge back to station!)
  { pos: [-12, 32, 54], zone: 'boost' },
  { pos: [-4, 22, 40], zone: 'scenic' },
];

interface CyberDroneEntity {
  target: InteractiveTarget;
  basePos: THREE.Vector3;
  rightAxis: THREE.Vector3;
  upAxis: THREE.Vector3;
  rotorCluster: THREE.Object3D;
  lockRing: THREE.Object3D;
  phase: number;
  patrolAmp: number;
}

interface CyberGateEntity {
  target: InteractiveTarget;
  ringMesh: THREE.Mesh;
  phase: number;
}

interface CyberBarrierEntity {
  target: InteractiveTarget;
  barsMesh: THREE.Object3D;
  phase: number;
}

interface SpinnerVehicle {
  laneCenterX: number;
  laneCenterZ: number;
  laneRadius: number;
  altitude: number;
  angle: number;
  angularSpeed: number;
  direction: number;
  scale: number;
}

const _tmpVecA = new THREE.Vector3();
const _tmpVecB = new THREE.Vector3();
const _tmpMat4 = new THREE.Matrix4();
const _tmpQuat = new THREE.Quaternion();
const _tmpScale = new THREE.Vector3();
const _tmpColorCyan = new THREE.Color(0x00f5ff);
const _tmpColorOrange = new THREE.Color(0xff7b00);
const _tmpColorMagenta = new THREE.Color(0xff2a85);
const _tmpColorAmber = new THREE.Color(0xffc300);
const _tmpColorMint = new THREE.Color(0x8ff0c0);
const _tmpColorCream = new THREE.Color(0xfff3c4);

function findZoneSpan(frames: ReadonlyArray<TrackFrame>, zone: string, fallback: [number, number]): [number, number] {
  let start = -1;
  let end = -1;
  for (let i = 0; i < frames.length; i++) {
    if (frames[i].zone === zone) {
      if (start < 0) start = frames[i].u;
      end = frames[i].u;
    }
  }
  return start >= 0 && end > start ? [start, end] : fallback;
}

/**
 * Rainline City (canonical track id `rainlineCity`; legacy internal id
 * `nightCity2077` is resolved by the alias table in `./index.ts` and by the
 * cross-zone `core/trackIds.ts` contract — see docs/iterate/contracts/D-T04.md).
 */
export const rainlineCityWorld: WorldTrackPlugin = {
  id: 'rainlineCity',
  theme: 'cyberpunk',
  name: {
    zh: '雨线城',
    en: 'Rainline City',
  },
  subtitle: {
    zh: '140m 霓虹垂直俯冲 · 360° 光轨螺旋 · 无人机脉冲拦截',
    en: '140m Vertical Neon Plunge · 360° Corkscrew · Rogue Drone Intercept',
  },
  accentColor: 0x00f5ff,
  secondaryColor: 0xff2a85,
  targetLapSeconds: 75,
  waypoints: RAINLINE_CITY_WAYPOINTS,
  physics: {
    minSpeed: 9.0,
    maxSpeed: 38.0,
    liftSpeed: 8.6,
    gravity: 9.81,
    drag: 0.0044,
    // Exactly aligned with waypoints 19-21 (360° Glowing Corkscrew Tunnel)
    corkscrews: [{ uStart: 0.84, uEnd: 0.94, turns: 1 }],
  },

  mount(ctx: WorldMountContext): WorldInstance {
    const disposables: Array<{ dispose(): void }> = [];
    // T04: Rainline-themed deterministic seed (the old 20770901 seed carried the retired brand id).
    const rand = createSeededRandom(20261204);

    const worldRoot = new THREE.Group();
    worldRoot.name = 'RainlineCity_World';

    // Automatically hidden when mrMode === true so track + car + targets float in the real room!
    const mrHiddenGroup = new THREE.Group();
    mrHiddenGroup.name = 'RainlineCity_MrHidden';
    worldRoot.add(mrHiddenGroup);

    // ------------------------------------------------------------------------
    // 1. ATMOSPHERIC CYBERPUNK LIGHTING
    // ------------------------------------------------------------------------
    const hemiLight = new THREE.HemisphereLight(0xbacfeb, 0x484350, 0.92);
    worldRoot.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffe1be, 1.85);
    keyLight.position.copy(TWILIGHT_DIRECTION);
    worldRoot.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x8abfda, 0.55);
    rimLight.position.set(110, 45, 75);
    worldRoot.add(rimLight);

    // ------------------------------------------------------------------------
    // 2. SKY DOME & REFLECTIVE WET-GRID FLOOR (Hidden in MR Mode)
    // ------------------------------------------------------------------------
    const skyGeo = new THREE.SphereGeometry(760, 28, 20);
    const skyMat = createCyberSkyDomeMaterial(TWILIGHT_DIRECTION);
    disposables.push(skyGeo, skyMat);
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    skyDome.position.set(100, 30, 25);
    skyDome.name = 'Rainline sky';
    skyDome.frustumCulled = false;
    mrHiddenGroup.add(skyDome);

    const floorGeo = new THREE.PlaneGeometry(1400, 1400);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = createWetGridFloorMaterial(FOG_COLOR, FOG_DENSITY);
    disposables.push(floorGeo, floorMat);
    const wetFloor = new THREE.Mesh(floorGeo, floorMat);
    wetFloor.name = 'Rainline pavement';
    wetFloor.position.set(100, 0, 25);
    mrHiddenGroup.add(wetFloor);

    // ------------------------------------------------------------------------
    // 3. GLOWING TWIN-RAIL TRACK, CROSS-TIES & SUPPORT PYLONS
    // ------------------------------------------------------------------------
    const railMat = createAnimatedRailMaterial({
      keyDirection: TWILIGHT_DIRECTION,
      baseColor: 0x0b1a2e,
      pulseColor: 0x00f5ff,
      secondaryColor: 0xff2a85,
      pulseSpeed: 0.32,
      pulseRepeat: 48.0,
    });
    const spineMat = new THREE.MeshStandardMaterial({
      color: 0x161d2e,
      metalness: 0.78,
      roughness: 0.34,
      emissive: 0x061326,
      emissiveIntensity: 0.55,
    });
    const tieMat = new THREE.MeshStandardMaterial({
      color: 0x22293e,
      metalness: 0.72,
      roughness: 0.38,
    });
    const tieAccentMat = new THREE.MeshBasicMaterial({
      color: 0x00e5ff,
    });
    const pylonMat = new THREE.MeshStandardMaterial({
      color: 0x14182a,
      metalness: 0.65,
      roughness: 0.45,
      emissive: 0x0c1b36,
      emissiveIntensity: 0.35,
    });
    disposables.push(railMat, spineMat, tieMat, tieAccentMat, pylonMat);

    const builtTrack = buildRollerCoasterTrack(ctx, {
      segments: 560,
      gauge: 1.42,
      railRadius: 0.072,
      spineRadius: 0.125,
      spineDrop: 0.46,
      tieSpacing: 1.95,
      pylonSpacing: 26,
      groundY: 0,
      railMaterial: railMat,
      spineMaterial: spineMat,
      tieMaterial: tieMat,
      tieAccentMaterial: tieAccentMat,
      pylonMaterial: pylonMat,
    });
    disposables.push(...builtTrack.disposables);
    worldRoot.add(builtTrack.trackGroup);
    mrHiddenGroup.add(builtTrack.supportsGroup);

    const trackFrames = sampleTrackLoop(ctx, 280);

    // ------------------------------------------------------------------------
    // 4. SKY-STATION, 360° GLOWING CORKSCREW TUNNEL & HOVERING CYBER-BRIDGE
    // ------------------------------------------------------------------------
    const architectureGroup = new THREE.Group();
    architectureGroup.name = 'RainlineCity_TrackLandmarks';
    worldRoot.add(architectureGroup);

    // Auto-align corkscrew neon tunnel ribs to exact physics corkscrew span!
    const [corkStart, corkEnd] = findZoneSpan(trackFrames, 'corkscrew', [0.84, 0.94]);

    const tunnelArchGeo = new THREE.TorusGeometry(4.65, 0.22, 6, 6);
    const tunnelArchMat = new THREE.MeshStandardMaterial({
      color: 0x0d1226,
      metalness: 0.8,
      roughness: 0.25,
      emissive: 0xff2a85,
      emissiveIntensity: 1.35,
    });
    const tunnelInnerMat = new THREE.MeshBasicMaterial({
      color: 0x00f5ff,
      transparent: true,
      opacity: 0.72,
    });
    const tunnelInnerGeo = new THREE.TorusGeometry(4.3, 0.06, 5, 6);
    disposables.push(tunnelArchGeo, tunnelArchMat, tunnelInnerGeo, tunnelInnerMat);

    const tunnelRibCount = 26;
    const tunnelArchInst = new THREE.InstancedMesh(tunnelArchGeo, tunnelArchMat, tunnelRibCount);
    const tunnelInnerInst = new THREE.InstancedMesh(tunnelInnerGeo, tunnelInnerMat, tunnelRibCount);
    const tmpColor = new THREE.Color();
    for (let i = 0; i < tunnelRibCount; i++) {
      const u = corkStart + (i / (tunnelRibCount - 1)) * (corkEnd - corkStart);
      const frame = ctx.sampleFrame(u);
      frameToMatrix4(frame, _tmpMat4);
      _tmpVecA.copy(frame.position).addScaledVector(frame.normal, 1.45);
      _tmpMat4.setPosition(_tmpVecA);
      tunnelArchInst.setMatrixAt(i, _tmpMat4);
      tunnelInnerInst.setMatrixAt(i, _tmpMat4);
      tmpColor.setHex(i % 2 === 0 ? 0xff2a85 : 0x00f5ff);
      tunnelArchInst.setColorAt(i, tmpColor);
    }
    tunnelArchInst.instanceMatrix.needsUpdate = true;
    if (tunnelArchInst.instanceColor) tunnelArchInst.instanceColor.needsUpdate = true;
    tunnelInnerInst.instanceMatrix.needsUpdate = true;
    architectureGroup.add(tunnelArchInst, tunnelInnerInst);

    // Hovering Sky-Station & Cyber-Bridge Anchored Hex Gantries spanning [0.945..0.04]
    const stationArchGeo = createCyberGantryGeometry(5.0, 6.4);
    const stationArchMat = new THREE.MeshStandardMaterial({
      color: 0x161f38,
      metalness: 0.82,
      roughness: 0.22,
      emissive: 0x257581,
      emissiveIntensity: 0.48,
    });
    disposables.push(stationArchGeo, stationArchMat);
    const bridgeSamples = [0.945, 0.96, 0.975, 0.99, 0.015, 0.04];
    const bridgeInst = new THREE.InstancedMesh(stationArchGeo, stationArchMat, bridgeSamples.length);
    for (let i = 0; i < bridgeSamples.length; i++) {
      const f = ctx.sampleFrame(bridgeSamples[i]);
      frameToMatrix4(f, _tmpMat4);
      bridgeInst.setMatrixAt(i, _tmpMat4);
    }
    bridgeInst.instanceMatrix.needsUpdate = true;
    architectureGroup.add(bridgeInst);

    // ------------------------------------------------------------------------
    // 5. INSTANCED CYBERPUNK MEGACITY SKYLINE (240 SKYSCRAPERS IN 1 DRAW CALL!)
    // ------------------------------------------------------------------------
    const buildingGeo = new THREE.BoxGeometry(1, 1, 1);
    const buildingMat = createCyberSkyscraperMaterial(FOG_COLOR, FOG_DENSITY, TWILIGHT_DIRECTION);
    const spireGeo = new THREE.CylinderGeometry(0.08, 0.28, 1, 5);
    const spireMat = new THREE.MeshBasicMaterial({ color: 0xff2a85 });
    disposables.push(buildingGeo, buildingMat, spireGeo, spireMat);

    const neonPalette = [0x00f5ff, 0xff2a85, 0xff9f1c, 0xa855f7, 0x00ffaa, 0x38bdf8];
    interface BuildingSpec {
      x: number;
      z: number;
      w: number;
      h: number;
      d: number;
      rotY: number;
      colorHex: number;
      hasSpire: boolean;
    }
    const buildings: BuildingSpec[] = [];

    // Hero Megatower Cyber-Spire rising 225m right beside the chain lift & plunge!
    buildings.push({
      x: 56,
      z: -94,
      w: 28,
      h: 225,
      d: 28,
      rotY: 0.35,
      colorHex: 0x00f5ff,
      hasSpire: true,
    });
    // Hero Orbital Spire centered inside the spiral climb!
    buildings.push({
      x: 58,
      z: 120,
      w: 24,
      h: 195,
      d: 24,
      rotY: 0.75,
      colorHex: 0xff2a85,
      hasSpire: true,
    });

    let attempts = 0;
    while (buildings.length < 108 && attempts < 1800) {
      attempts++;
      const angle = rand() * Math.PI * 2;
      const radius = 26 + Math.pow(rand(), 0.72) * 340;
      const x = 100 + Math.cos(angle) * radius;
      const z = 25 + Math.sin(angle) * radius;
      const w = 11 + rand() * 22;
      const d = 11 + rand() * 22;
      const clearanceNeeded = Math.max(w, d) * 0.75 + 14;

      if (minDistanceToTrackXZ(x, z, trackFrames) < clearanceNeeded) continue;

      const distFromCore = Math.hypot(x - 100, z - 25);
      const heightBoost = Math.max(0.35, 1.35 - distFromCore / 320);
      const h = (38 + Math.pow(rand(), 1.3) * 175) * heightBoost;
      buildings.push({
        x,
        z,
        w,
        h,
        d,
        rotY: Math.floor(rand() * 4) * (Math.PI * 0.5) + (rand() - 0.5) * 0.14,
        colorHex: neonPalette[Math.floor(rand() * neonPalette.length)],
        hasSpire: h > 105 && rand() > 0.35,
      });
    }

    const buildingInst = new THREE.InstancedMesh(buildingGeo, buildingMat, buildings.length);
    buildingInst.frustumCulled = false;

    const spireSpecs = buildings.filter((b) => b.hasSpire);
    const spireInst = new THREE.InstancedMesh(spireGeo, spireMat, Math.max(1, spireSpecs.length));
    spireInst.frustumCulled = false;

    let spireIdx = 0;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      _tmpVecA.set(b.x, b.h * 0.5, b.z);
      _tmpQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, b.rotY);
      _tmpScale.set(b.w, b.h, b.d);
      _tmpMat4.compose(_tmpVecA, _tmpQuat, _tmpScale);
      buildingInst.setMatrixAt(i, _tmpMat4);
      tmpColor.setHex(b.colorHex);
      buildingInst.setColorAt(i, tmpColor);

      if (b.hasSpire) {
        const spireH = 18 + (i % 5) * 7;
        _tmpVecA.set(b.x, b.h + spireH * 0.5, b.z);
        _tmpScale.set(1, spireH, 1);
        _tmpMat4.compose(_tmpVecA, _tmpQuat, _tmpScale);
        spireInst.setMatrixAt(spireIdx, _tmpMat4);
        spireInst.setColorAt(spireIdx, tmpColor);
        spireIdx++;
      }
    }
    buildingInst.instanceMatrix.needsUpdate = true;
    if (buildingInst.instanceColor) buildingInst.instanceColor.needsUpdate = true;
    spireInst.instanceMatrix.needsUpdate = true;
    if (spireInst.instanceColor) spireInst.instanceColor.needsUpdate = true;
    mrHiddenGroup.add(buildingInst, spireInst);

    // Glowing holographic orbital rings around the two Hero Spires (instanced -> 1 draw call!)
    const spireRingGeo = new THREE.TorusGeometry(24, 0.55, 8, 40);
    spireRingGeo.rotateX(Math.PI / 2);
    const spireRingMat = new THREE.MeshBasicMaterial({
      color: 0x00f5ff,
      transparent: true,
      opacity: 0.85,
    });
    disposables.push(spireRingGeo, spireRingMat);
    const heroSpireRings: THREE.Mesh[] = [];
    const ringPlacements: Array<[number, number, number, number]> = [
      [56, 130, -94, 1.0],
      [56, 172, -94, 0.82],
      [58, 92, 120, 1.15],
      [58, 138, 120, 0.9],
    ];
    for (const [rx, ry, rz, sc] of ringPlacements) {
      const m = new THREE.Mesh(spireRingGeo, spireRingMat);
      m.position.set(rx, ry, rz);
      m.scale.setScalar(sc);
      mrHiddenGroup.add(m);
      heroSpireRings.push(m);
    }

    // ------------------------------------------------------------------------
    // 6. 34 GIANT ANIMATED KANJI HOLOGRAPHIC BILLBOARDS (1 SINGLE DRAW CALL!)
    // ------------------------------------------------------------------------
    const billboardAtlas = createHoloBillboardAtlas();
    const billboardMat = createHoloBillboardMaterial(billboardAtlas);
    const billboardGeo = new THREE.PlaneGeometry(24, 15);
    const billboardCount = 34;

    const tileOffsets = new Float32Array(billboardCount * 2);
    const phases = new Float32Array(billboardCount);
    const billboardInst = new THREE.InstancedMesh(billboardGeo, billboardMat, billboardCount);
    billboardInst.frustumCulled = false;

    for (let i = 0; i < billboardCount; i++) {
      const u = (0.04 + (i / billboardCount) * 0.94) % 1;
      const frame = ctx.sampleFrame(u);
      const side = i % 2 === 0 ? 1 : -1;
      const lateralOffset = 15.5 + (i % 3) * 5.2;
      const vertOffset = 4.5 + ((i * 7) % 12);

      _tmpVecA
        .copy(frame.position)
        .addScaledVector(frame.binormal, side * lateralOffset)
        .addScaledVector(THREE.Object3D.DEFAULT_UP, vertOffset);

      // Orient PlaneGeometry's +Z front face inward toward the oncoming track so kanji reads left-to-right!
      _tmpVecB.copy(frame.position).addScaledVector(frame.tangent, -14);
      _tmpMat4.lookAt(_tmpVecB, _tmpVecA, THREE.Object3D.DEFAULT_UP);
      const sc = 0.82 + (i % 4) * 0.22;
      _tmpScale.set(sc, sc, 1);
      _tmpMat4.scale(_tmpScale);
      _tmpMat4.setPosition(_tmpVecA);
      billboardInst.setMatrixAt(i, _tmpMat4);

      const tileIdx = i % 6;
      const col = tileIdx % 2;
      const row = Math.floor(tileIdx / 2);
      tileOffsets[i * 2] = col * 0.5;
      tileOffsets[i * 2 + 1] = (2 - row) / 3;
      phases[i] = rand() * Math.PI * 2;
    }
    billboardGeo.setAttribute('aTileOffset', new THREE.InstancedBufferAttribute(tileOffsets, 2));
    billboardGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
    billboardInst.instanceMatrix.needsUpdate = true;
    disposables.push(billboardAtlas, billboardMat, billboardGeo);
    mrHiddenGroup.add(billboardInst);

    // ------------------------------------------------------------------------
    // 7. ELEVATED SPINNER TRAFFIC STREAKS (90 FLYING CARS IN 2 DRAW CALLS!)
    // ------------------------------------------------------------------------
    const spinnerCount = 90;
    const spinnerBodyGeo = new THREE.BoxGeometry(1.4, 0.55, 3.8);
    const spinnerBodyMat = new THREE.MeshStandardMaterial({
      color: 0x1a2033,
      metalness: 0.85,
      roughness: 0.25,
    });
    const spinnerTrailGeo = new THREE.BoxGeometry(0.95, 0.22, 13.0);
    spinnerTrailGeo.translate(0, 0, 7.2);
    const spinnerTrailMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    disposables.push(spinnerBodyGeo, spinnerBodyMat, spinnerTrailGeo, spinnerTrailMat);

    const spinnerBodyInst = new THREE.InstancedMesh(spinnerBodyGeo, spinnerBodyMat, spinnerCount);
    const spinnerTrailInst = new THREE.InstancedMesh(spinnerTrailGeo, spinnerTrailMat, spinnerCount);
    spinnerBodyInst.frustumCulled = false;
    spinnerTrailInst.frustumCulled = false;

    const spinners: SpinnerVehicle[] = [];
    for (let i = 0; i < spinnerCount; i++) {
      const dir = i % 2 === 0 ? 1 : -1;
      spinners.push({
        laneCenterX: 100 + (rand() - 0.5) * 40,
        laneCenterZ: 25 + (rand() - 0.5) * 40,
        laneRadius: 55 + rand() * 190,
        altitude: 22 + rand() * 125,
        angle: rand() * Math.PI * 2,
        angularSpeed: (0.12 + rand() * 0.22) * dir,
        direction: dir,
        scale: 0.85 + rand() * 0.55,
      });
      tmpColor.setHex(dir > 0 ? 0x00f5ff : 0xff2a85);
      spinnerTrailInst.setColorAt(i, tmpColor);
    }
    if (spinnerTrailInst.instanceColor) spinnerTrailInst.instanceColor.needsUpdate = true;
    mrHiddenGroup.add(spinnerBodyInst, spinnerTrailInst);

    // ------------------------------------------------------------------------
    // 8. VOLUMETRIC NEON RAIN (1,400 GPU-WRAPPED STREAKS IN 1 DRAW CALL)
    // ------------------------------------------------------------------------
    const rainCount = 960;
    const rainPositions = new Float32Array(rainCount * 3);
    const rainSpeeds = new Float32Array(rainCount);
    const rainTints = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      rainPositions[i * 3] = (rand() - 0.5) * 72;
      rainPositions[i * 3 + 1] = rand() * 48;
      rainPositions[i * 3 + 2] = (rand() - 0.5) * 72;
      // Slow amber droplets catch the station lights among the cool rain streaks.
      rainSpeeds[i] = i % 9 === 0 ? 1.5 + rand() : 24 + rand() * 16;
      const c = i % 9 === 0 ? _tmpColorAmber : rand() > 0.35 ? _tmpColorCyan : _tmpColorMagenta;
      rainTints[i * 3] = c.r;
      rainTints[i * 3 + 1] = c.g;
      rainTints[i * 3 + 2] = c.b;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
    rainGeo.setAttribute('aSpeed', new THREE.BufferAttribute(rainSpeeds, 1));
    rainGeo.setAttribute('aTint', new THREE.BufferAttribute(rainTints, 3));
    const rainMat = createNeonRainMaterial();
    disposables.push(rainGeo, rainMat);
    const rainPoints = new THREE.Points(rainGeo, rainMat);
    rainPoints.frustumCulled = false;
    mrHiddenGroup.add(rainPoints);

    // ------------------------------------------------------------------------
    // 9. SLEEK CYBERPUNK COASTER CAR COCKPIT
    // ------------------------------------------------------------------------
    const { cockpitRoot, hudAnchor, muzzleAnchors, emitterTips, cockpitDisposables } =
      buildCyberpunkCockpit();
    disposables.push(...cockpitDisposables);

    // ------------------------------------------------------------------------
    // 10. INTERACTIVE GAMEPLAY ENTITIES (Draw-call optimized merged sub-parts!)
    // ------------------------------------------------------------------------
    const fxPool = new WorldFxPool('cyberpunk');
    worldRoot.add(fxPool.group);

    const targets: InteractiveTarget[] = [];
    const targetById = new Map<string, InteractiveTarget>();
    const drones: CyberDroneEntity[] = [];
    const gates: CyberGateEntity[] = [];
    const barriers: CyberBarrierEntity[] = [];

    // Merged drone rotor quad + chassis geometries (only 3 draw calls per drone instead of 7!)
    const droneCoreGeo = new THREE.OctahedronGeometry(0.78, 1);
    const droneCoreMat = new THREE.MeshStandardMaterial({
      color: 0x1a1f30,
      metalness: 0.85,
      roughness: 0.22,
      emissive: 0xff3d00,
      emissiveIntensity: 0.72,
    });
    const rotorParts: THREE.BufferGeometry[] = [];
    const rotorOffsets: Array<[number, number, number]> = [
      [-0.92, 0.34, -0.58],
      [0.92, 0.34, -0.58],
      [-0.92, 0.34, 0.58],
      [0.92, 0.34, 0.58],
    ];
    for (const [rx, ry, rz] of rotorOffsets) {
      const rGeo = new THREE.TorusGeometry(0.46, 0.055, 6, 14);
      rGeo.rotateX(Math.PI / 2);
      rGeo.translate(rx, ry, rz);
      rotorParts.push(rGeo);
    }
    const droneRotorsGeo = mergeSimpleGeometries(rotorParts);
    for (const p of rotorParts) p.dispose();

    const droneRotorMat = new THREE.MeshBasicMaterial({ color: 0x00f5ff });
    const droneLockRingGeo = new THREE.TorusGeometry(1.48, 0.05, 6, 20);
    const droneLockRingMat = new THREE.MeshBasicMaterial({
      color: 0xff8c1a,
      transparent: true,
      opacity: 0.85,
    });
    disposables.push(
      droneCoreGeo,
      droneCoreMat,
      droneRotorsGeo,
      droneRotorMat,
      droneLockRingGeo,
      droneLockRingMat,
    );

    const droneUs = [
      0.11, 0.18, 0.27, 0.34, 0.41, 0.47, 0.53, 0.59, 0.65, 0.71, 0.77, 0.86, 0.92, 0.96,
    ];
    for (let i = 0; i < droneUs.length; i++) {
      const u = droneUs[i];
      const f = ctx.sampleFrame(u);
      const side = i % 2 === 0 ? 1 : -1;
      const basePos = f.position
        .clone()
        .addScaledVector(f.binormal, side * (3.2 + (i % 3) * 1.0))
        .addScaledVector(f.normal, 2.5 + (i % 2) * 1.1);

      const group = new THREE.Group();
      group.position.copy(basePos);
      const id = `cyber_drone_${i}`;
      group.userData.targetId = id;

      const core = new THREE.Mesh(droneCoreGeo, droneCoreMat);
      const rotorCluster = new THREE.Mesh(droneRotorsGeo, droneRotorMat);
      const lockRing = new THREE.Mesh(droneLockRingGeo, droneLockRingMat);

      group.add(core, rotorCluster, lockRing);
      worldRoot.add(group);

      const target: InteractiveTarget = {
        id,
        kind: 'drone',
        u,
        mesh: group,
        hitRadius: 2.35,
        points: 200,
        breachCharge: 0.18,
        alive: true,
        getWorldPosition(out: THREE.Vector3): THREE.Vector3 {
          return group.getWorldPosition(out);
        },
      };
      targets.push(target);
      targetById.set(id, target);
      drones.push({
        target,
        basePos,
        rightAxis: f.binormal.clone(),
        upAxis: f.normal.clone(),
        rotorCluster,
        lockRing,
        phase: i * 1.37,
        patrolAmp: 1.65,
      });
    }

    // 6 signal boost gates spanning the track
    const gateFrameGeo = new THREE.TorusGeometry(3.45, 0.19, 6, 6);
    const gateFrameMat = new THREE.MeshStandardMaterial({
      color: 0x0e182e,
      metalness: 0.85,
      roughness: 0.2,
      emissive: 0x00f5ff,
      emissiveIntensity: 1.4,
    });
    const gateFieldGeo = new THREE.CircleGeometry(3.25, 24);
    const gateFieldMat = createPortalFieldMaterial({
      primaryColor: 0x00f5ff,
      secondaryColor: 0xffa600,
      cyberMode: true,
    });
    disposables.push(gateFrameGeo, gateFrameMat, gateFieldGeo, gateFieldMat);

    const gateUs = [0.24, 0.39, 0.56, 0.68, 0.81, 0.945];
    for (let i = 0; i < gateUs.length; i++) {
      const u = gateUs[i];
      const f = ctx.sampleFrame(u);
      const group = new THREE.Group();
      const id = `cyber_boost_gate_${i}`;
      group.userData.targetId = id;

      frameToMatrix4(f, _tmpMat4);
      _tmpVecA.copy(f.position).addScaledVector(f.normal, 1.9);
      group.position.copy(_tmpVecA);
      group.quaternion.setFromRotationMatrix(_tmpMat4);

      const ringMesh = new THREE.Mesh(gateFrameGeo, gateFrameMat);
      const portalMesh = new THREE.Mesh(gateFieldGeo, gateFieldMat);
      group.add(ringMesh, portalMesh);
      worldRoot.add(group);

      const target: InteractiveTarget = {
        id,
        kind: 'boost_gate',
        u,
        mesh: group,
        hitRadius: 3.4,
        points: 250,
        boostImpulse: 15,
        breachCharge: 0.22,
        alive: true,
        getWorldPosition(out: THREE.Vector3): THREE.Vector3 {
          return group.getWorldPosition(out);
        },
      };
      targets.push(target);
      targetById.set(id, target);
      gates.push({ target, ringMesh, phase: i * 0.9 });
    }

    // 3 Cyber Firewall Barriers (merged 5 laser bars into 1 geometry -> 1 draw call each!)
    const barParts: THREE.BufferGeometry[] = [];
    for (let b = -2; b <= 2; b++) {
      const bar = new THREE.BoxGeometry(5.6, 0.14, 0.14);
      bar.translate(0, b * 0.55, 0);
      barParts.push(bar);
    }
    const barrierGeo = mergeSimpleGeometries(barParts);
    for (const p of barParts) p.dispose();

    const barrierMat = new THREE.MeshBasicMaterial({
      color: 0xff2a85,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
    });
    disposables.push(barrierGeo, barrierMat);

    const barrierUs = [0.46, 0.62, 0.89];
    for (let i = 0; i < barrierUs.length; i++) {
      const u = barrierUs[i];
      const f = ctx.sampleFrame(u);
      const group = new THREE.Group();
      const id = `cyber_barrier_${i}`;
      group.userData.targetId = id;

      frameToMatrix4(f, _tmpMat4);
      _tmpVecA.copy(f.position).addScaledVector(f.normal, 1.85);
      group.position.copy(_tmpVecA);
      group.quaternion.setFromRotationMatrix(_tmpMat4);

      const barsMesh = new THREE.Mesh(barrierGeo, barrierMat);
      group.add(barsMesh);
      worldRoot.add(group);

      const target: InteractiveTarget = {
        id,
        kind: 'barrier',
        u,
        mesh: group,
        hitRadius: 3.1,
        points: 300,
        boostImpulse: 8,
        breachCharge: 0.25,
        alive: true,
        getWorldPosition(out: THREE.Vector3): THREE.Vector3 {
          return group.getWorldPosition(out);
        },
      };
      targets.push(target);
      targetById.set(id, target);
      barriers.push({ target, barsMesh, phase: i * 1.2 });
    }

    // T18: original Milk Frog (奶蛙) trackside easter-egg stall on the opening straight.
    const milkFrog = mountMilkFrog(ctx);
    worldRoot.add(milkFrog.group);
    targets.push(milkFrog.target);
    targetById.set(milkFrog.target.id, milkFrog.target);

    // T17: instanced neon pylon rhythm along the whole loop (2 draw calls).
    const streetLights = mountRainlineNeonPylons(ctx);
    worldRoot.add(streetLights.group);

    const setMrMode = (enabled: boolean): void => {
      mrHiddenGroup.visible = !enabled;
    };
    setMrMode(ctx.mrMode);

    const lastViewerPos = new THREE.Vector3();
    let muzzleRecoil = 0;

    return {
      worldRoot,
      cockpitRoot,
      hudAnchor,
      muzzleAnchors,
      environment: {
        backgroundColor: BG_COLOR,
        fogColor: FOG_COLOR,
        fogDensity: FOG_DENSITY,
      },

      getTargets(): ReadonlyArray<InteractiveTarget> {
        return targets;
      },

      update(dt: number, elapsed: number, ride: RideTelemetry): void {
        lastViewerPos.copy(ride.carPosition);

        railMat.uniforms.uTime.value = elapsed;
        railMat.uniforms.uBoost.value = ride.boostActive ? 1.0 : 0.0;
        railMat.uniforms.uBreach.value = ride.breachActive ? 1.0 : 0.0;
        gateFieldMat.uniforms.uTime.value = elapsed;

        if (!ride.mrMode) {
          skyMat.uniforms.uTime.value = elapsed;
          floorMat.uniforms.uTime.value = elapsed;
          buildingMat.uniforms.uTime.value = elapsed;
          billboardMat.uniforms.uTime.value = elapsed;
          rainMat.uniforms.uTime.value = elapsed;
          rainMat.uniforms.uCarPos.value.copy(ride.carPosition);

          for (let i = 0; i < heroSpireRings.length; i++) {
            heroSpireRings[i].rotation.y = elapsed * (i % 2 === 0 ? 0.35 : -0.45);
          }

          for (let i = 0; i < spinners.length; i++) {
            const s = spinners[i];
            const ang = s.angle + elapsed * s.angularSpeed;
            const px = s.laneCenterX + Math.cos(ang) * s.laneRadius;
            const pz = s.laneCenterZ + Math.sin(ang) * s.laneRadius;
            const tx = -Math.sin(ang) * s.direction;
            const tz = Math.cos(ang) * s.direction;
            const yaw = Math.atan2(tx, tz);

            _tmpVecA.set(px, s.altitude, pz);
            _tmpQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
            _tmpScale.setScalar(s.scale);
            _tmpMat4.compose(_tmpVecA, _tmpQuat, _tmpScale);
            spinnerBodyInst.setMatrixAt(i, _tmpMat4);
            spinnerTrailInst.setMatrixAt(i, _tmpMat4);
          }
          spinnerBodyInst.instanceMatrix.needsUpdate = true;
          spinnerTrailInst.instanceMatrix.needsUpdate = true;
        }

        for (let i = 0; i < drones.length; i++) {
          const d = drones[i];
          if (!d.target.alive) continue;
          const sway = Math.sin(elapsed * 2.1 + d.phase) * d.patrolAmp;
          const bob = Math.cos(elapsed * 2.8 + d.phase) * 0.75;
          d.target.mesh.position
            .copy(d.basePos)
            .addScaledVector(d.rightAxis, sway)
            .addScaledVector(d.upAxis, bob);
          d.target.mesh.lookAt(ride.carPosition);
          d.rotorCluster.rotation.y += dt * 14;
          d.lockRing.rotation.z = elapsed * 2.4 + d.phase;
        }

        for (let i = 0; i < gates.length; i++) {
          const g = gates[i];
          if (!g.target.alive) continue;
          g.ringMesh.rotation.z = elapsed * 1.15 + g.phase;
        }
        for (let i = 0; i < barriers.length; i++) {
          const b = barriers[i];
          if (!b.target.alive) continue;
          b.barsMesh.position.y = Math.sin(elapsed * 5.0 + b.phase) * 0.14;
        }

        milkFrog.update(dt, elapsed);

        if (muzzleRecoil > 0.001) {
          muzzleRecoil = Math.max(0, muzzleRecoil - dt * 6.0);
          for (const tip of emitterTips) {
            tip.position.z = -1.24 + muzzleRecoil * 0.12;
          }
        }

        fxPool.update(dt, elapsed, ride.carPosition);
      },

      onTargetHit(id: string, hitPoint: THREE.Vector3): HitOutcome | null {
        const target = targetById.get(id);
        if (!target || !target.alive) return null;

        // T18 Milk Frog: the mascot stays on its stall and plays its own hop;
        // the world emits a milk/mint burst instead of the generic target pop.
        if (id === MILK_FROG_TARGET_ID) {
          const frogOutcome = milkFrog.hit();
          if (frogOutcome) {
            fxPool.spawnBurst(
              hitPoint,
              {
                count: 96,
                primaryColor: _tmpColorMint,
                secondaryColor: _tmpColorCream,
                speedMin: 5,
                speedMax: 20,
                sizeMin: 0.28,
                sizeMax: 0.72,
                lifetimeMin: 0.45,
                lifetimeMax: 1.0,
                gravity: -4.2,
                ringScale: 8.5,
                hexRing: false,
              },
              lastViewerPos,
            );
          }
          return frogOutcome;
        }

        target.alive = false;
        target.mesh.visible = false;

        if (target.kind === 'boost_gate') {
          fxPool.spawnBurst(
            hitPoint,
            {
              count: 72,
              primaryColor: _tmpColorCyan,
              secondaryColor: _tmpColorAmber,
              speedMin: 6,
              speedMax: 24,
              sizeMin: 0.32,
              sizeMax: 0.78,
              lifetimeMin: 0.45,
              lifetimeMax: 0.95,
              gravity: -3.5,
              ringScale: 9.5,
              hexRing: true,
            },
            lastViewerPos,
          );
        } else if (target.kind === 'barrier') {
          fxPool.spawnBurst(
            hitPoint,
            {
              count: 64,
              primaryColor: _tmpColorMagenta,
              secondaryColor: _tmpColorCyan,
              speedMin: 7,
              speedMax: 22,
              sizeMin: 0.28,
              sizeMax: 0.7,
              lifetimeMin: 0.42,
              lifetimeMax: 0.9,
              gravity: -7.5,
              ringScale: 8.5,
              hexRing: true,
            },
            lastViewerPos,
          );
        } else {
          fxPool.spawnBurst(
            hitPoint,
            {
              count: 60,
              primaryColor: _tmpColorOrange,
              secondaryColor: _tmpColorCyan,
              speedMin: 6,
              speedMax: 20,
              sizeMin: 0.26,
              sizeMax: 0.65,
              lifetimeMin: 0.4,
              lifetimeMax: 0.88,
              gravity: -9.0,
              ringScale: 6.8,
              hexRing: true,
            },
            lastViewerPos,
          );
        }

        return {
          id: target.id,
          kind: target.kind,
          points: target.points,
          boostImpulse: target.boostImpulse ?? 0,
          breachCharge: target.breachCharge ?? 0.16,
          isBoostGate: target.kind === 'boost_gate',
        };
      },

      spawnShotEffect(origin: THREE.Vector3, targetPoint: THREE.Vector3): void {
        muzzleRecoil = 1.0;
        fxPool.spawnShot(origin, targetPoint);
      },

      setMrMode,

      resetForLap(): void {
        for (const t of targets) {
          t.alive = true;
          t.mesh.visible = true;
        }
        milkFrog.reset();
      },

      dispose(): void {
        milkFrog.dispose();
        streetLights.dispose();
        fxPool.dispose();
        for (const d of disposables) {
          d.dispose();
        }
      },
    };
  },
};

function buildCyberpunkCockpit(): {
  cockpitRoot: THREE.Group;
  hudAnchor: THREE.Object3D;
  muzzleAnchors: THREE.Object3D[];
  emitterTips: THREE.Object3D[];
  cockpitDisposables: Array<{ dispose(): void }>;
} {
  const disposables: Array<{ dispose(): void }> = [];
  const cockpitRoot = new THREE.Group();
  cockpitRoot.name = 'Cyberpunk_Cockpit';

  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: 0x35424f,
    metalness: 0.52,
    roughness: 0.38,
  });
  const trimDarkMat = new THREE.MeshStandardMaterial({
    color: 0x242d36,
    metalness: 0.42,
    roughness: 0.49,
  });
  const cyanGlowMat = new THREE.MeshBasicMaterial({ color: 0x6ba5ab });
  const amberGlowMat = new THREE.MeshBasicMaterial({ color: 0xc9985e });
  disposables.push(gunmetalMat, trimDarkMat, cyanGlowMat, amberGlowMat);

  const floorGeo = new THREE.BoxGeometry(1.36, 0.14, 2.25);
  const floorMesh = new THREE.Mesh(floorGeo, trimDarkMat);
  floorMesh.position.set(0, 0.12, -0.32);
  floorMesh.userData.carBody = true;
  cockpitRoot.add(floorMesh);

  const noseGeo = new THREE.BoxGeometry(1.18, 0.36, 0.85);
  const noseMesh = new THREE.Mesh(noseGeo, gunmetalMat);
  noseMesh.position.set(0, 0.42, -1.22);
  noseMesh.rotation.x = 0.16;
  noseMesh.userData.carBody = true;
  cockpitRoot.add(noseMesh);

  const dashBarGeo = new THREE.BoxGeometry(1.24, 0.065, 0.12);
  const dashBar = new THREE.Mesh(dashBarGeo, gunmetalMat);
  dashBar.position.set(0, 0.64, -1.16);
  const dashStripGeo = new THREE.BoxGeometry(1.16, 0.022, 0.03);
  const dashStrip = new THREE.Mesh(dashStripGeo, cyanGlowMat);
  dashStrip.position.set(0, 0.66, -1.10);
  cockpitRoot.add(dashBar, dashStrip);

  const bolsterGeo = new THREE.BoxGeometry(0.14, 0.44, 1.88);
  const railStripGeo = new THREE.BoxGeometry(0.038, 0.038, 1.82);
  const emitterBodyGeo = new THREE.CylinderGeometry(0.048, 0.065, 0.46, 8);
  emitterBodyGeo.rotateX(Math.PI / 2);
  const emitterTipGeo = new THREE.CylinderGeometry(0.036, 0.045, 0.12, 8);
  emitterTipGeo.rotateX(Math.PI / 2);

  disposables.push(
    floorGeo,
    noseGeo,
    dashBarGeo,
    dashStripGeo,
    bolsterGeo,
    railStripGeo,
    emitterBodyGeo,
    emitterTipGeo,
  );

  const muzzleAnchors: THREE.Object3D[] = [];
  const emitterTips: THREE.Object3D[] = [];

  for (const side of [-1, 1] as const) {
    const bolster = new THREE.Mesh(bolsterGeo, gunmetalMat);
    bolster.position.set(side * 0.64, 0.42, -0.34);
    bolster.userData.carBody = true;
    cockpitRoot.add(bolster);

    const topRail = new THREE.Mesh(railStripGeo, cyanGlowMat);
    topRail.position.set(side * 0.64, 0.66, -0.36);
    cockpitRoot.add(topRail);

    const lowerRail = new THREE.Mesh(railStripGeo, amberGlowMat);
    lowerRail.position.set(side * 0.72, 0.46, -0.36);
    cockpitRoot.add(lowerRail);

    const barrel = new THREE.Mesh(emitterBodyGeo, gunmetalMat);
    barrel.position.set(side * 0.62, 0.72, -1.04);
    cockpitRoot.add(barrel);

    const tip = new THREE.Mesh(emitterTipGeo, side < 0 ? cyanGlowMat : amberGlowMat);
    tip.position.set(side * 0.62, 0.72, -1.24);
    cockpitRoot.add(tip);
    emitterTips.push(tip);

    const muzzle = new THREE.Object3D();
    muzzle.name = side < 0 ? 'MuzzleLeft' : 'MuzzleRight';
    muzzle.position.set(side * 0.62, 0.72, -1.35);
    cockpitRoot.add(muzzle);
    muzzleAnchors.push(muzzle);
  }

  const dashLight = new THREE.PointLight(0xc0e8f1, 0.58, 4);
  dashLight.position.set(-0.49, 0.84, -1.07);
  cockpitRoot.add(dashLight);

  const hudAnchor = new THREE.Object3D();
  hudAnchor.name = 'CyberCockpitHudAnchor';
  hudAnchor.position.set(0, 0.87, -1.16);
  hudAnchor.rotation.x = -0.26;
  cockpitRoot.add(hudAnchor);

  return { cockpitRoot, hudAnchor, muzzleAnchors, emitterTips, cockpitDisposables: disposables };
}

/**
 * Sleek anchored hexagonal cyberpunk gantry arch with twin side stanchions
 * framing the hovering sky-station & cyber-bridge finish.
 */
function createCyberGantryGeometry(halfSpan: number, height: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const thickness = 0.26;
  const depth = 0.34;
  const kneeY = height * 0.62;
  const topSpan = halfSpan * 0.62;

  // Left & right vertical stanchions
  const leftPost = new THREE.BoxGeometry(thickness, kneeY + 0.6, depth);
  leftPost.translate(-halfSpan, (kneeY - 0.6) * 0.5, 0);
  parts.push(leftPost);

  const rightPost = new THREE.BoxGeometry(thickness, kneeY + 0.6, depth);
  rightPost.translate(halfSpan, (kneeY - 0.6) * 0.5, 0);
  parts.push(rightPost);

  // Angled shoulder beams
  const shoulderDx = halfSpan - topSpan;
  const shoulderDy = height - kneeY;
  const shoulderLen = Math.hypot(shoulderDx, shoulderDy) + 0.2;
  const shoulderAng = Math.atan2(shoulderDy, shoulderDx);

  const leftShoulder = new THREE.BoxGeometry(shoulderLen, thickness, depth);
  leftShoulder.rotateZ(shoulderAng);
  leftShoulder.translate(-(halfSpan + topSpan) * 0.5, (kneeY + height) * 0.5, 0);
  parts.push(leftShoulder);

  const rightShoulder = new THREE.BoxGeometry(shoulderLen, thickness, depth);
  rightShoulder.rotateZ(-shoulderAng);
  rightShoulder.translate((halfSpan + topSpan) * 0.5, (kneeY + height) * 0.5, 0);
  parts.push(rightShoulder);

  // Top crown lintel
  const crown = new THREE.BoxGeometry(topSpan * 2 + 0.22, thickness, depth);
  crown.translate(0, height, 0);
  parts.push(crown);

  const merged = mergeSimpleGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}
