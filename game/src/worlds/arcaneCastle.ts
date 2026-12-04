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
  createArcaneAuroraSkyMaterial,
  createCandleFlameMaterial,
  createDragonCrystalMaterial,
  createFloatingCandleWaxMaterial,
  createGothicStoneMaterial,
  createPortalFieldMaterial,
  createStarlitLakeMaterial,
  createStarlightMoteMaterial,
} from './shared/shaders.ts';
import {
  buildRollerCoasterTrack,
  createSeededRandom,
  frameToMatrix4,
  mergeSimpleGeometries,
  minDistanceToTrackXZ,
  sampleTrackLoop,
} from './shared/trackGeometry.ts';
import { mountArcaneLanternPosts } from './tracksideLights.ts';

const BG_COLOR = 0x050819;
const FOG_COLOR = 0x252d40;
const FOG_DENSITY = 0.0021;
const MOON_DIRECTION = new THREE.Vector3(-0.42, 0.49, -0.76).normalize();

/**
 * ~1060m closed-loop Grand Arcane Castle magical roller coaster spline:
 * Moonlit stone station launch -> soaring gothic castle viaduct archways (22m -> 92m) ->
 * dive through grand floating-candle hall (92m -> 32m) ->
 * spiral climb around the astronomy spire (32m -> 106m) ->
 * twilight Forbidden Forest treetop skim (106m -> 19m) ->
 * glowing crystal-cavern dragon-fire tunnel ->
 * starlit lake reflection swoop (11m over glassy water!) back to station!
 */
const ARCANE_CASTLE_WAYPOINTS: ReadonlyArray<TrackWaypoint> = [
  // 0-1: Moonlit stone station launch (heading -Z)
  { pos: [0, 22, 28], zone: 'station', bankOverride: 0 },
  { pos: [0, 22, -16], zone: 'station', bankOverride: 0 },
  // 2-5: Soaring Gothic Castle Viaduct Archways (22m -> 92m enchanted climb)
  { pos: [4, 34, -58], zone: 'lift' },
  { pos: [18, 56, -104], zone: 'lift' },
  { pos: [46, 80, -142], zone: 'lift' },
  { pos: [84, 92, -160], zone: 'scenic' },
  // 6-9: Dive through the Grand Floating-Candle Hall (92m -> 32m!)
  { pos: [126, 82, -154], zone: 'drop' },
  { pos: [164, 54, -132], zone: 'drop' },
  { pos: [192, 32, -96], zone: 'boost' },
  { pos: [208, 36, -50], zone: 'scenic' },
  // 10-13: Spiral Climb Around the Astronomy Spire (36m -> 106m!)
  { pos: [216, 54, 4], zone: 'boost' },
  { pos: [204, 78, 58], zone: 'boost' },
  { pos: [172, 98, 102], zone: 'boost' },
  { pos: [128, 106, 130], zone: 'scenic' },
  // 14-17: Twilight Forbidden Forest Treetop Skim (106m -> 19m banked dive!)
  { pos: [84, 86, 160], zone: 'drop' },
  { pos: [44, 44, 188], zone: 'drop' },
  { pos: [4, 19, 198], zone: 'boost' },
  { pos: [-34, 22, 180], zone: 'scenic' },
  // 18-20: Glowing Crystal-Cavern Dragon-Fire Tunnel
  { pos: [-54, 28, 146], zone: 'tunnel' },
  { pos: [-56, 32, 108], zone: 'tunnel' },
  { pos: [-44, 24, 76], zone: 'tunnel' },
  // 21-23: Starlit Lake Reflection Swoop (low glass-water skim back to station!)
  { pos: [-28, 11, 56], zone: 'boost' },
  { pos: [-12, 12, 44], zone: 'scenic' },
  { pos: [-3, 18, 36], zone: 'scenic' },
];

interface ShadowWraithEntity {
  target: InteractiveTarget;
  basePos: THREE.Vector3;
  rightAxis: THREE.Vector3;
  upAxis: THREE.Vector3;
  bodyMesh: THREE.Object3D;
  wispRing: THREE.Object3D;
  phase: number;
}

interface StarlightRingEntity {
  target: InteractiveTarget;
  outerRing: THREE.Mesh;
  innerRing: THREE.Mesh;
  phase: number;
}

interface ArcaneBarrierEntity {
  target: InteractiveTarget;
  hexMesh: THREE.Object3D;
  phase: number;
}

const _tmpVecA = new THREE.Vector3();
const _tmpVecB = new THREE.Vector3();
const _tmpMat4 = new THREE.Matrix4();
const _tmpQuat = new THREE.Quaternion();
const _tmpScale = new THREE.Vector3();
const _tmpColor = new THREE.Color();
const _solarisGold = new THREE.Color(0xffdf70);
const _arcaneViolet = new THREE.Color(0xb26dff);
const _starlightWhite = new THREE.Color(0xfff6d6);
const _dragonFlame = new THREE.Color(0xff7b22);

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

export const arcaneCastleWorld: WorldTrackPlugin = {
  id: 'arcaneCastle',
  theme: 'arcane',
  name: {
    zh: '魔导城堡星夜快线',
    en: 'Arcane Castle Starlight Express',
  },
  subtitle: {
    zh: '浮烛大礼堂 · 天文尖塔 · 龙焰水晶洞 · 星光咒驱散暗影',
    en: 'Floating-Candle Hall · Astronomy Spire · Dragon Cavern · Solaris Spellcasting',
  },
  accentColor: 0xffd86b,
  secondaryColor: 0x9b5cff,
  targetLapSeconds: 80,
  waypoints: ARCANE_CASTLE_WAYPOINTS,
  physics: {
    minSpeed: 8.4,
    maxSpeed: 33.5,
    liftSpeed: 8.2,
    gravity: 9.81,
    drag: 0.0044,
  },

  mount(ctx: WorldMountContext): WorldInstance {
    const disposables: Array<{ dispose(): void }> = [];
    const rand = createSeededRandom(19970731);

    const worldRoot = new THREE.Group();
    worldRoot.name = 'ArcaneCastle_World';

    const mrHiddenGroup = new THREE.Group();
    mrHiddenGroup.name = 'ArcaneCastle_MrHidden';
    worldRoot.add(mrHiddenGroup);

    // ------------------------------------------------------------------------
    // 1. MOONLIT & CANDLELIT ATMOSPHERIC LIGHTING
    // ------------------------------------------------------------------------
    const hemiLight = new THREE.HemisphereLight(0xb9cbe2, 0x5c4b3d, 1.05);
    worldRoot.add(hemiLight);

    const moonLight = new THREE.DirectionalLight(0xd3e4ff, 2.15);
    moonLight.position.copy(MOON_DIRECTION);
    worldRoot.add(moonLight);

    const candleBounce = new THREE.DirectionalLight(0xffc593, 0.5);
    candleBounce.position.set(96, 38, 104);
    worldRoot.add(candleBounce);

    // ------------------------------------------------------------------------
    // 2. AURORA & STARFIELD SKY DOME + STARLIT REFLECTIVE LAKE (Hidden in MR)
    // ------------------------------------------------------------------------
    const skyGeo = new THREE.SphereGeometry(780, 30, 22);
    const skyMat = createArcaneAuroraSkyMaterial(MOON_DIRECTION);
    disposables.push(skyGeo, skyMat);
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    skyDome.position.set(85, 30, 20);
    skyDome.frustumCulled = false;
    mrHiddenGroup.add(skyDome);

    const lakeGeo = new THREE.PlaneGeometry(1450, 1450);
    lakeGeo.rotateX(-Math.PI / 2);
    const lakeMat = createStarlitLakeMaterial(FOG_COLOR, FOG_DENSITY, MOON_DIRECTION);
    disposables.push(lakeGeo, lakeMat);
    const lakeMesh = new THREE.Mesh(lakeGeo, lakeMat);
    lakeMesh.position.set(85, 0, 20);
    mrHiddenGroup.add(lakeMesh);

    // ------------------------------------------------------------------------
    // 3. ENCHANTED GOLD-RUNE TWIN RAILS, OAK/BRASS TIES & STONE VIADUCT PIERS
    // ------------------------------------------------------------------------
    const railMat = createAnimatedRailMaterial({
      keyDirection: MOON_DIRECTION,
      baseColor: 0x3b2c1a,
      pulseColor: 0xffd86b,
      secondaryColor: 0x9b5cff,
      pulseSpeed: 0.24,
      pulseRepeat: 44.0,
    });
    const spineMat = new THREE.MeshStandardMaterial({
      color: 0x2d2438,
      metalness: 0.55,
      roughness: 0.48,
      emissive: 0x221536,
      emissiveIntensity: 0.4,
    });
    const tieMat = new THREE.MeshStandardMaterial({
      color: 0x422918,
      metalness: 0.28,
      roughness: 0.68,
    });
    const brassTieAccentMat = new THREE.MeshStandardMaterial({
      color: 0xd9a74a,
      metalness: 0.82,
      roughness: 0.25,
      emissive: 0x5c3c08,
      emissiveIntensity: 0.5,
    });
    const stonePierMat = createGothicStoneMaterial(FOG_COLOR, FOG_DENSITY, MOON_DIRECTION);
    disposables.push(railMat, spineMat, tieMat, brassTieAccentMat, stonePierMat);

    const builtTrack = buildRollerCoasterTrack(ctx, {
      segments: 560,
      gauge: 1.4,
      railRadius: 0.068,
      spineRadius: 0.12,
      spineDrop: 0.45,
      tieSpacing: 1.85,
      pylonSpacing: 20,
      groundY: 0,
      railMaterial: railMat,
      spineMaterial: spineMat,
      tieMaterial: tieMat,
      tieAccentMaterial: brassTieAccentMat,
      pylonMaterial: stonePierMat,
    });
    disposables.push(...builtTrack.disposables);
    worldRoot.add(builtTrack.trackGroup);
    mrHiddenGroup.add(builtTrack.supportsGroup);

    const trackFrames = sampleTrackLoop(ctx, 280);

    // ------------------------------------------------------------------------
    // 4. GOTHIC VIADUCT ARCHWAYS & GRAND FLOATING-CANDLE HALL VAULT ARCHES
    // ------------------------------------------------------------------------
    const pointedArchGeo = createGothicPointedArchGeometry(5.6, 8.2, 0.48);
    const hallArchMat = new THREE.MeshStandardMaterial({
      color: 0x5a6472,
      metalness: 0.12,
      roughness: 0.83,
      emissive: 0x252d3d,
      emissiveIntensity: 0.32,
    });
    disposables.push(pointedArchGeo, hallArchMat);

    const [liftStart, liftEnd] = findZoneSpan(trackFrames, 'lift', [0.08, 0.22]);
    const hallStart = 0.245;
    const hallEnd = 0.385;

    const archUs: number[] = [];
    for (let i = 0; i < 4; i++) archUs.push((0.985 + i * 0.018) % 1);
    for (let i = 0; i < 8; i++) archUs.push(liftStart + (i / 7) * (liftEnd - liftStart));
    for (let i = 0; i < 16; i++) archUs.push(hallStart + (i / 15) * (hallEnd - hallStart));

    const archInst = new THREE.InstancedMesh(pointedArchGeo, hallArchMat, archUs.length);
    archInst.frustumCulled = false;
    for (let i = 0; i < archUs.length; i++) {
      const f = ctx.sampleFrame(archUs[i]);
      frameToMatrix4(f, _tmpMat4);
      archInst.setMatrixAt(i, _tmpMat4);
    }
    archInst.instanceMatrix.needsUpdate = true;
    worldRoot.add(archInst);

    // ------------------------------------------------------------------------
    // 5. INSTANCED GOTHIC CASTLE TOWERS, SPIRES & ASTRONOMY TOWER RUNE RINGS
    // ------------------------------------------------------------------------
    const towerShaftGeo = new THREE.CylinderGeometry(1, 1.12, 1, 10, 1);
    const roofConeGeo = new THREE.ConeGeometry(1.24, 1, 10, 1);
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0x16203a,
      metalness: 0.32,
      roughness: 0.65,
      emissive: 0x0c1430,
      emissiveIntensity: 0.35,
    });
    disposables.push(towerShaftGeo, roofConeGeo, roofMat);

    interface CastleTowerSpec {
      x: number;
      z: number;
      radius: number;
      height: number;
      roofHeight: number;
      windowTint: number;
    }
    const towers: CastleTowerSpec[] = [
      { x: 146, z: 32, radius: 13.5, height: 158, roofHeight: 46, windowTint: 0xffd670 },
      { x: 94, z: -96, radius: 16.0, height: 144, roofHeight: 42, windowTint: 0xffc252 },
      { x: 122, z: -78, radius: 10.5, height: 124, roofHeight: 34, windowTint: 0xffd670 },
      { x: 64, z: -84, radius: 11.0, height: 116, roofHeight: 32, windowTint: 0xffe08a },
      { x: 112, z: -118, radius: 9.5, height: 118, roofHeight: 30, windowTint: 0xffb347 },
      { x: -38, z: -18, radius: 9.5, height: 96, roofHeight: 28, windowTint: 0xffd670 },
      { x: 46, z: -18, radius: 11.5, height: 108, roofHeight: 32, windowTint: 0xffe08a },
    ];

    const windowTints = [0xffd670, 0xffb84d, 0xffe6a3, 0xd8a8ff];
    let towerAttempts = 0;
    while (towers.length < 72 && towerAttempts < 900) {
      towerAttempts++;
      const angle = rand() * Math.PI * 2;
      const dist = 26 + Math.pow(rand(), 0.78) * 260;
      const x = 100 + Math.cos(angle) * dist;
      const z = -22 + Math.sin(angle) * dist;
      if (z > 125 && x < 110) continue;
      if (x < -10 && z > 20 && z < 80) continue;

      const radius = 5.5 + rand() * 8.5;
      if (minDistanceToTrackXZ(x, z, trackFrames) < radius + 14) continue;

      const height = 42 + Math.pow(rand(), 1.2) * 102;
      towers.push({
        x,
        z,
        radius,
        height,
        roofHeight: 16 + rand() * 24,
        windowTint: windowTints[Math.floor(rand() * windowTints.length)],
      });
    }

    const towerShaftInst = new THREE.InstancedMesh(towerShaftGeo, stonePierMat, towers.length);
    const towerRoofInst = new THREE.InstancedMesh(roofConeGeo, roofMat, towers.length);
    towerShaftInst.frustumCulled = false;
    towerRoofInst.frustumCulled = false;

    for (let i = 0; i < towers.length; i++) {
      const t = towers[i];
      _tmpVecA.set(t.x, t.height * 0.5, t.z);
      _tmpQuat.identity();
      _tmpScale.set(t.radius, t.height, t.radius);
      _tmpMat4.compose(_tmpVecA, _tmpQuat, _tmpScale);
      towerShaftInst.setMatrixAt(i, _tmpMat4);
      _tmpColor.setHex(t.windowTint);
      towerShaftInst.setColorAt(i, _tmpColor);

      _tmpVecA.set(t.x, t.height + t.roofHeight * 0.5, t.z);
      _tmpScale.set(t.radius, t.roofHeight, t.radius);
      _tmpMat4.compose(_tmpVecA, _tmpQuat, _tmpScale);
      towerRoofInst.setMatrixAt(i, _tmpMat4);
    }
    towerShaftInst.instanceMatrix.needsUpdate = true;
    if (towerShaftInst.instanceColor) towerShaftInst.instanceColor.needsUpdate = true;
    towerRoofInst.instanceMatrix.needsUpdate = true;
    mrHiddenGroup.add(towerShaftInst, towerRoofInst);

    // Giant Floating Magical Rune Rings orbiting the Astronomy Spire
    const runeRingGeo = new THREE.TorusGeometry(26, 0.42, 8, 48);
    const runeRingMat = new THREE.MeshBasicMaterial({
      color: 0xffd86b,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const runeRingVioletMat = new THREE.MeshBasicMaterial({
      color: 0xa86cff,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    disposables.push(runeRingGeo, runeRingMat, runeRingVioletMat);

    const astronomyRings: Array<{ mesh: THREE.Mesh; speedX: number; speedY: number }> = [];
    const astroSpecs: Array<[number, number, number, number, boolean]> = [
      [146, 92, 32, 1.0, false],
      [146, 114, 32, 0.82, true],
      [146, 136, 32, 0.68, false],
      [94, 128, -96, 0.9, true],
    ];
    for (let i = 0; i < astroSpecs.length; i++) {
      const [rx, ry, rz, sc, violet] = astroSpecs[i];
      const mesh = new THREE.Mesh(runeRingGeo, violet ? runeRingVioletMat : runeRingMat);
      mesh.position.set(rx, ry, rz);
      mesh.scale.setScalar(sc);
      mesh.rotation.x = Math.PI * 0.42 + i * 0.25;
      mrHiddenGroup.add(mesh);
      astronomyRings.push({
        mesh,
        speedX: i % 2 === 0 ? 0.16 : -0.14,
        speedY: i % 2 === 0 ? 0.28 : -0.34,
      });
    }

    // ------------------------------------------------------------------------
    // 6. HUNDREDS OF FLOATING GOLDEN CANDLES (340 CANDLES IN 4 INSTANCED DRAW CALLS!)
    // ------------------------------------------------------------------------
    const candleWaxGeo = new THREE.CylinderGeometry(0.095, 0.11, 0.95, 7);
    const candleFlameGeo = new THREE.ConeGeometry(0.11, 0.44, 7, 1, true);
    candleFlameGeo.translate(0, 0.22, 0);

    const candleWaxMat = createFloatingCandleWaxMaterial();
    const candleFlameMat = createCandleFlameMaterial();
    disposables.push(candleWaxGeo, candleFlameGeo, candleWaxMat, candleFlameMat);

    interface CandlePlacement {
      x: number;
      y: number;
      z: number;
      scale: number;
      phase: number;
    }

    const nearCandles: CandlePlacement[] = [];
    const farCandles: CandlePlacement[] = [];

    // 220 dense floating golden candles filling the Grand Floating-Candle Hall!
    for (let i = 0; i < 220; i++) {
      const u = hallStart + rand() * (hallEnd - hallStart);
      const f = ctx.sampleFrame(u);
      const side = (rand() - 0.5) * 2;
      const lateral = Math.sign(side || 1) * (2.6 + rand() * 6.8);
      const height = 2.8 + rand() * 9.5;
      _tmpVecA
        .copy(f.position)
        .addScaledVector(f.binormal, lateral)
        .addScaledVector(THREE.Object3D.DEFAULT_UP, height);
      const c: CandlePlacement = {
        x: _tmpVecA.x,
        y: _tmpVecA.y,
        z: _tmpVecA.z,
        scale: 0.78 + rand() * 0.62,
        phase: rand() * Math.PI * 2,
      };
      if (i < 105) nearCandles.push(c);
      else farCandles.push(c);
    }

    // 120 floating golden candles along the Station, Viaduct & Starlit Lake Swoop!
    for (let i = 0; i < 120; i++) {
      const u = (0.93 + rand() * 0.25) % 1;
      const f = ctx.sampleFrame(u);
      const side = i % 2 === 0 ? 1 : -1;
      const lateral = side * (3.2 + rand() * 6.5);
      const height = 1.8 + rand() * 7.2;
      _tmpVecA
        .copy(f.position)
        .addScaledVector(f.binormal, lateral)
        .addScaledVector(THREE.Object3D.DEFAULT_UP, height);
      const c: CandlePlacement = {
        x: _tmpVecA.x,
        y: _tmpVecA.y,
        z: _tmpVecA.z,
        scale: 0.8 + rand() * 0.55,
        phase: rand() * Math.PI * 2,
      };
      if (i < 45) nearCandles.push(c);
      else farCandles.push(c);
    }

    const buildCandleBatch = (list: CandlePlacement[], targetGroup: THREE.Group): void => {
      const waxCloneGeo = candleWaxGeo.clone();
      const flameCloneGeo = candleFlameGeo.clone();
      const phases = new Float32Array(list.length);
      const waxInst = new THREE.InstancedMesh(waxCloneGeo, candleWaxMat, list.length);
      const flameInst = new THREE.InstancedMesh(flameCloneGeo, candleFlameMat, list.length);
      waxInst.frustumCulled = false;
      flameInst.frustumCulled = false;

      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        phases[i] = c.phase;
        _tmpQuat.identity();

        _tmpVecA.set(c.x, c.y, c.z);
        _tmpScale.setScalar(c.scale);
        _tmpMat4.compose(_tmpVecA, _tmpQuat, _tmpScale);
        waxInst.setMatrixAt(i, _tmpMat4);

        _tmpVecA.set(c.x, c.y + 0.48 * c.scale, c.z);
        _tmpScale.setScalar(c.scale * 1.15);
        _tmpMat4.compose(_tmpVecA, _tmpQuat, _tmpScale);
        flameInst.setMatrixAt(i, _tmpMat4);
      }

      waxCloneGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
      flameCloneGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
      waxInst.instanceMatrix.needsUpdate = true;
      flameInst.instanceMatrix.needsUpdate = true;
      disposables.push(waxCloneGeo, flameCloneGeo);
      targetGroup.add(waxInst, flameInst);
    };

    buildCandleBatch(nearCandles, worldRoot);
    buildCandleBatch(farCandles, mrHiddenGroup);

    // ------------------------------------------------------------------------
    // 7. TWILIGHT FORBIDDEN FOREST TREETOP SKIM (220 INSTANCED PINES)
    // ------------------------------------------------------------------------
    const trunkGeo = new THREE.CylinderGeometry(0.35, 0.62, 1, 6);
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x1e1614,
      roughness: 0.9,
      metalness: 0.05,
    });
    const pineGeo = new THREE.ConeGeometry(1, 1, 7);
    const pineMat = new THREE.MeshStandardMaterial({
      color: 0x0f2726,
      roughness: 0.82,
      metalness: 0.1,
      emissive: 0x071a20,
      emissiveIntensity: 0.4,
    });
    disposables.push(trunkGeo, trunkMat, pineGeo, pineMat);

    const trees: Array<{ x: number; z: number; h: number; r: number }> = [];
    let treeAttempts = 0;
    while (trees.length < 220 && treeAttempts < 1400) {
      treeAttempts++;
      const x = -75 + rand() * 230;
      const z = 112 + rand() * 145;
      const h = 11 + rand() * 15;
      const r = 3.2 + rand() * 3.6;
      const distXZ = minDistanceToTrackXZ(x, z, trackFrames);
      if (distXZ < 4.5 && h > 13.5) continue;
      trees.push({ x, z, h, r });
    }

    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
    const pineInst = new THREE.InstancedMesh(pineGeo, pineMat, trees.length);
    trunkInst.frustumCulled = false;
    pineInst.frustumCulled = false;
    for (let i = 0; i < trees.length; i++) {
      const tr = trees[i];
      _tmpQuat.identity();
      const trunkH = tr.h * 0.32;
      _tmpVecA.set(tr.x, trunkH * 0.5, tr.z);
      _tmpScale.set(1, trunkH, 1);
      _tmpMat4.compose(_tmpVecA, _tmpQuat, _tmpScale);
      trunkInst.setMatrixAt(i, _tmpMat4);

      const foliageH = tr.h * 0.78;
      _tmpVecA.set(tr.x, trunkH + foliageH * 0.42, tr.z);
      _tmpScale.set(tr.r, foliageH, tr.r);
      _tmpMat4.compose(_tmpVecA, _tmpQuat, _tmpScale);
      pineInst.setMatrixAt(i, _tmpMat4);
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    pineInst.instanceMatrix.needsUpdate = true;
    mrHiddenGroup.add(trunkInst, pineInst);

    // ------------------------------------------------------------------------
    // 8. GLOWING CRYSTAL-CAVERN DRAGON-FIRE TUNNEL (Auto-aligned to exact 'tunnel' zone!)
    // ------------------------------------------------------------------------
    const [cavernStart, cavernEnd] = findZoneSpan(trackFrames, 'tunnel', [0.85, 0.955]);

    const cavernRibGeo = new THREE.TorusGeometry(5.5, 0.85, 6, 9);
    const cavernRibMat = new THREE.MeshStandardMaterial({
      color: 0x181526,
      roughness: 0.88,
      metalness: 0.18,
      emissive: 0x381208,
      emissiveIntensity: 0.55,
    });
    const crystalGeo = new THREE.OctahedronGeometry(1.0, 0);
    const crystalMat = createDragonCrystalMaterial();
    disposables.push(cavernRibGeo, cavernRibMat, crystalGeo, crystalMat);

    const cavernRibCount = 22;
    const cavernRibInst = new THREE.InstancedMesh(cavernRibGeo, cavernRibMat, cavernRibCount);
    const crystalCount = 132;
    const crystalInst = new THREE.InstancedMesh(crystalGeo, crystalMat, crystalCount);
    cavernRibInst.frustumCulled = false;
    crystalInst.frustumCulled = false;

    const crystalPalette = [0xa855f7, 0x38bdf8, 0xff9f1c, 0xff5a1f, 0xc084fc];
    let cIdx = 0;

    for (let i = 0; i < cavernRibCount; i++) {
      const u = cavernStart + (i / (cavernRibCount - 1)) * (cavernEnd - cavernStart);
      const f = ctx.sampleFrame(u);
      frameToMatrix4(f, _tmpMat4);
      _tmpVecA.copy(f.position).addScaledVector(f.normal, 1.5);
      _tmpMat4.setPosition(_tmpVecA);
      cavernRibInst.setMatrixAt(i, _tmpMat4);

      for (let k = 0; k < 6 && cIdx < crystalCount; k++) {
        const ang = (k / 6) * Math.PI * 2 + (i % 2) * 0.45;
        const rad = 4.45 + rand() * 0.7;
        _tmpVecB
          .copy(_tmpVecA)
          .addScaledVector(f.binormal, Math.cos(ang) * rad)
          .addScaledVector(f.normal, Math.sin(ang) * rad);

        _tmpMat4.lookAt(_tmpVecB, _tmpVecA, THREE.Object3D.DEFAULT_UP);
        _tmpScale.set(0.45 + rand() * 0.45, 0.45 + rand() * 0.45, 1.5 + rand() * 1.9);
        _tmpMat4.scale(_tmpScale);
        _tmpMat4.setPosition(_tmpVecB);
        crystalInst.setMatrixAt(cIdx, _tmpMat4);
        _tmpColor.setHex(crystalPalette[(i + k) % crystalPalette.length]);
        crystalInst.setColorAt(cIdx, _tmpColor);
        cIdx++;
      }
    }
    cavernRibInst.instanceMatrix.needsUpdate = true;
    crystalInst.instanceMatrix.needsUpdate = true;
    if (crystalInst.instanceColor) crystalInst.instanceColor.needsUpdate = true;
    worldRoot.add(cavernRibInst, crystalInst);

    // ------------------------------------------------------------------------
    // 9. AMBIENT STARLIGHT & FIREFLY MOTES (SOFT GLOWING ORB SHADER — 1 DRAW CALL!)
    // ------------------------------------------------------------------------
    const moteCount = 650;
    const motePos = new Float32Array(moteCount * 3);
    const moteColors = new Float32Array(moteCount * 3);
    const motePhases = new Float32Array(moteCount);
    for (let i = 0; i < moteCount; i++) {
      const f = ctx.sampleFrame(rand());
      const lat = (rand() - 0.5) * 34;
      const vert = (rand() - 0.3) * 24;
      motePos[i * 3] = f.position.x + f.binormal.x * lat;
      motePos[i * 3 + 1] = Math.max(2, f.position.y + vert);
      motePos[i * 3 + 2] = f.position.z + f.binormal.z * lat;
      const c = i % 3 === 0 ? _arcaneViolet : i % 5 === 0 ? _dragonFlame : _solarisGold;
      moteColors[i * 3] = c.r;
      moteColors[i * 3 + 1] = c.g;
      moteColors[i * 3 + 2] = c.b;
      motePhases[i] = rand() * Math.PI * 2;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    moteGeo.setAttribute('aColor', new THREE.BufferAttribute(moteColors, 3));
    moteGeo.setAttribute('aPhase', new THREE.BufferAttribute(motePhases, 1));
    const moteMat = createStarlightMoteMaterial();
    disposables.push(moteGeo, moteMat);
    const motes = new THREE.Points(moteGeo, moteMat);
    motes.frustumCulled = false;
    mrHiddenGroup.add(motes);

    // T17: instanced warm lantern posts rhythm along the whole viaduct loop (3 draw calls).
    const lanternPosts = mountArcaneLanternPosts(ctx);
    worldRoot.add(lanternPosts.group);

    // ------------------------------------------------------------------------
    // 10. ORNATE WOODEN & BRASS ENCHANTED COASTER CAR + WAND FOCUS CRYSTAL
    // ------------------------------------------------------------------------
    const { cockpitRoot, hudAnchor, muzzleAnchors, updateWand, cockpitDisposables } =
      buildArcaneCockpit();
    disposables.push(...cockpitDisposables);

    // ------------------------------------------------------------------------
    // 11. INTERACTIVE ENTITIES (Draw-call optimized merged sub-parts!)
    // ------------------------------------------------------------------------
    const fxPool = new WorldFxPool('arcane');
    worldRoot.add(fxPool.group);

    const targets: InteractiveTarget[] = [];
    const targetById = new Map<string, InteractiveTarget>();
    const wraiths: ShadowWraithEntity[] = [];
    const boostRings: StarlightRingEntity[] = [];
    const barriers: ArcaneBarrierEntity[] = [];

    // Merged Shadow Wraith silhouette (cloak + hood = 1 geometry) + merged glowing eyes = 1 geometry!
    const cloakPart = new THREE.ConeGeometry(0.95, 2.5, 9, 1, true);
    cloakPart.translate(0, -0.35, 0);
    const hoodPart = new THREE.SphereGeometry(0.55, 10, 8);
    hoodPart.translate(0, 0.72, 0);
    const wraithBodyGeo = mergeSimpleGeometries([cloakPart, hoodPart]);
    cloakPart.dispose();
    hoodPart.dispose();

    const eyeLPart = new THREE.SphereGeometry(0.11, 6, 6);
    eyeLPart.translate(-0.2, 0.74, 0.46);
    const eyeRPart = new THREE.SphereGeometry(0.11, 6, 6);
    eyeRPart.translate(0.2, 0.74, 0.46);
    const wraithEyesGeo = mergeSimpleGeometries([eyeLPart, eyeRPart]);
    eyeLPart.dispose();
    eyeRPart.dispose();

    const cloakMat = new THREE.MeshStandardMaterial({
      color: 0x110b22,
      metalness: 0.25,
      roughness: 0.72,
      emissive: 0x3b126b,
      emissiveIntensity: 0.9,
      side: THREE.DoubleSide,
    });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xe0aaff });
    const wispRingGeo = new THREE.TorusGeometry(1.38, 0.05, 6, 20);
    const wispRingMat = new THREE.MeshBasicMaterial({
      color: 0xa855f7,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
    });
    disposables.push(wraithBodyGeo, wraithEyesGeo, cloakMat, eyeMat, wispRingGeo, wispRingMat);

    const wraithUs = [
      0.11, 0.17, 0.27, 0.34, 0.42, 0.49, 0.56, 0.63, 0.70, 0.76, 0.82, 0.88, 0.93, 0.965,
    ];
    for (let i = 0; i < wraithUs.length; i++) {
      const u = wraithUs[i];
      const f = ctx.sampleFrame(u);
      const side = i % 2 === 0 ? 1 : -1;
      const basePos = f.position
        .clone()
        .addScaledVector(f.binormal, side * (3.1 + (i % 3) * 1.0))
        .addScaledVector(f.normal, 2.5 + (i % 2) * 1.1);

      const group = new THREE.Group();
      group.position.copy(basePos);
      const id = `arcane_wraith_${i}`;
      group.userData.targetId = id;

      const bodyMesh = new THREE.Mesh(wraithBodyGeo, cloakMat);
      const eyesMesh = new THREE.Mesh(wraithEyesGeo, eyeMat);
      const wispRing = new THREE.Mesh(wispRingGeo, wispRingMat);
      wispRing.rotation.x = Math.PI * 0.35;

      group.add(bodyMesh, eyesMesh, wispRing);
      worldRoot.add(group);

      const target: InteractiveTarget = {
        id,
        kind: 'wraith',
        u,
        mesh: group,
        hitRadius: 2.4,
        points: 200,
        breachCharge: 0.18,
        alive: true,
        getWorldPosition(out: THREE.Vector3): THREE.Vector3 {
          return group.getWorldPosition(out);
        },
      };
      targets.push(target);
      targetById.set(id, target);
      wraiths.push({
        target,
        basePos,
        rightAxis: f.binormal.clone(),
        upAxis: f.normal.clone(),
        bodyMesh,
        wispRing,
        phase: i * 1.41,
      });
    }

    // 6 Enchanted Starlight Boost Rings spanning the track
    const outerRingGeo = new THREE.TorusGeometry(3.5, 0.16, 8, 32);
    const outerRingMat = new THREE.MeshStandardMaterial({
      color: 0xd9a74a,
      metalness: 0.85,
      roughness: 0.2,
      emissive: 0xffc845,
      emissiveIntensity: 1.35,
    });
    const innerRingGeo = new THREE.TorusGeometry(2.95, 0.08, 6, 24);
    const innerRingMat = new THREE.MeshBasicMaterial({
      color: 0xb26dff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
    });
    const portalFieldGeo = new THREE.CircleGeometry(3.2, 24);
    const portalFieldMat = createPortalFieldMaterial({
      primaryColor: 0xffd86b,
      secondaryColor: 0x9b5cff,
      cyberMode: false,
    });
    disposables.push(
      outerRingGeo,
      outerRingMat,
      innerRingGeo,
      innerRingMat,
      portalFieldGeo,
      portalFieldMat,
    );

    const ringUs = [0.22, 0.37, 0.52, 0.72, 0.87, 0.96];
    for (let i = 0; i < ringUs.length; i++) {
      const u = ringUs[i];
      const f = ctx.sampleFrame(u);
      const group = new THREE.Group();
      const id = `arcane_boost_ring_${i}`;
      group.userData.targetId = id;

      frameToMatrix4(f, _tmpMat4);
      _tmpVecA.copy(f.position).addScaledVector(f.normal, 1.95);
      group.position.copy(_tmpVecA);
      group.quaternion.setFromRotationMatrix(_tmpMat4);

      const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
      const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
      const field = new THREE.Mesh(portalFieldGeo, portalFieldMat);
      group.add(outerRing, innerRing, field);
      worldRoot.add(group);

      const target: InteractiveTarget = {
        id,
        kind: 'boost_gate',
        u,
        mesh: group,
        hitRadius: 3.45,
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
      boostRings.push({ target, outerRing, innerRing, phase: i * 1.1 });
    }

    // 3 Dark Arcane Barriers (merged outer + inner hex ward into 1 draw call each!)
    const wardOuterPart = new THREE.TorusGeometry(2.6, 0.14, 6, 6);
    const wardInnerPart = new THREE.TorusGeometry(1.5, 0.12, 6, 6);
    wardInnerPart.rotateZ(Math.PI / 6);
    const wardGeo = mergeSimpleGeometries([wardOuterPart, wardInnerPart]);
    wardOuterPart.dispose();
    wardInnerPart.dispose();

    const wardMat = new THREE.MeshBasicMaterial({
      color: 0x9b30ff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
    });
    disposables.push(wardGeo, wardMat);

    const barrierUs = [0.46, 0.75, 0.91];
    for (let i = 0; i < barrierUs.length; i++) {
      const u = barrierUs[i];
      const f = ctx.sampleFrame(u);
      const group = new THREE.Group();
      const id = `arcane_barrier_${i}`;
      group.userData.targetId = id;

      frameToMatrix4(f, _tmpMat4);
      _tmpVecA.copy(f.position).addScaledVector(f.normal, 1.85);
      group.position.copy(_tmpVecA);
      group.quaternion.setFromRotationMatrix(_tmpMat4);

      const hexMesh = new THREE.Mesh(wardGeo, wardMat);
      group.add(hexMesh);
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
      barriers.push({ target, hexMesh, phase: i * 1.5 });
    }

    const setMrMode = (enabled: boolean): void => {
      mrHiddenGroup.visible = !enabled;
    };
    setMrMode(ctx.mrMode);

    const lastViewerPos = new THREE.Vector3();
    let wandFlash = 0;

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
        candleWaxMat.uniforms.uTime.value = elapsed;
        candleFlameMat.uniforms.uTime.value = elapsed;
        crystalMat.uniforms.uTime.value = elapsed;
        portalFieldMat.uniforms.uTime.value = elapsed;

        if (!ride.mrMode) {
          skyMat.uniforms.uTime.value = elapsed;
          lakeMat.uniforms.uTime.value = elapsed;
          stonePierMat.uniforms.uTime.value = elapsed;
          moteMat.uniforms.uTime.value = elapsed;

          for (let i = 0; i < astronomyRings.length; i++) {
            const ar = astronomyRings[i];
            ar.mesh.rotation.y += dt * ar.speedY;
            ar.mesh.rotation.x += dt * ar.speedX * 0.25;
          }
        }

        for (let i = 0; i < wraiths.length; i++) {
          const w = wraiths[i];
          if (!w.target.alive) continue;
          const sway = Math.sin(elapsed * 1.85 + w.phase) * 1.75;
          const hover = Math.cos(elapsed * 2.5 + w.phase) * 0.9;
          w.target.mesh.position
            .copy(w.basePos)
            .addScaledVector(w.rightAxis, sway)
            .addScaledVector(w.upAxis, hover);
          w.target.mesh.lookAt(ride.carPosition);
          w.bodyMesh.rotation.z = Math.sin(elapsed * 3.4 + w.phase) * 0.12;
          w.wispRing.rotation.z = elapsed * 2.2 + w.phase;
        }

        for (let i = 0; i < boostRings.length; i++) {
          const r = boostRings[i];
          if (!r.target.alive) continue;
          r.outerRing.rotation.z = elapsed * 0.85 + r.phase;
          r.innerRing.rotation.z = -elapsed * 1.55 - r.phase;
        }
        for (let i = 0; i < barriers.length; i++) {
          const b = barriers[i];
          if (!b.target.alive) continue;
          b.hexMesh.rotation.z = elapsed * 1.9 + b.phase;
        }

        wandFlash = ride.paused ? 0 : Math.max(0, wandFlash - dt * 4.5);
        updateWand(elapsed, wandFlash);

        fxPool.update(dt, elapsed, ride.carPosition);
      },

      onTargetHit(id: string, hitPoint: THREE.Vector3): HitOutcome | null {
        const target = targetById.get(id);
        if (!target || !target.alive) return null;

        target.alive = false;
        target.mesh.visible = false;

        if (target.kind === 'boost_gate') {
          fxPool.spawnBurst(
            hitPoint,
            {
              count: 76,
              primaryColor: _solarisGold,
              secondaryColor: _arcaneViolet,
              speedMin: 5,
              speedMax: 22,
              sizeMin: 0.34,
              sizeMax: 0.82,
              lifetimeMin: 0.5,
              lifetimeMax: 1.05,
              gravity: 1.4,
              ringScale: 9.8,
              hexRing: false,
            },
            lastViewerPos,
          );
        } else if (target.kind === 'barrier') {
          fxPool.spawnBurst(
            hitPoint,
            {
              count: 66,
              primaryColor: _arcaneViolet,
              secondaryColor: _solarisGold,
              speedMin: 6,
              speedMax: 20,
              sizeMin: 0.3,
              sizeMax: 0.74,
              lifetimeMin: 0.48,
              lifetimeMax: 0.98,
              gravity: 0.6,
              ringScale: 8.6,
              hexRing: false,
            },
            lastViewerPos,
          );
        } else {
          fxPool.spawnBurst(
            hitPoint,
            {
              count: 68,
              primaryColor: _solarisGold,
              secondaryColor: _starlightWhite,
              speedMin: 4,
              speedMax: 17,
              sizeMin: 0.28,
              sizeMax: 0.72,
              lifetimeMin: 0.55,
              lifetimeMax: 1.15,
              gravity: 2.2,
              ringScale: 7.4,
              hexRing: false,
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
        wandFlash = 1.0;
        fxPool.spawnShot(origin, targetPoint);
      },

      setMrMode,

      resetForLap(): void {
        for (const t of targets) {
          t.alive = true;
          t.mesh.visible = true;
        }
      },

      dispose(): void {
        lanternPosts.dispose();
        fxPool.dispose();
        for (const d of disposables) {
          d.dispose();
        }
      },
    };
  },
};

function createGothicPointedArchGeometry(
  halfSpan: number,
  height: number,
  thickness: number,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const outerW = halfSpan + thickness;
  const innerW = halfSpan;
  const springY = height * 0.56;

  shape.moveTo(-outerW, -0.4);
  shape.lineTo(-outerW, springY);
  shape.quadraticCurveTo(-outerW * 0.82, height * 0.95, 0, height + thickness * 0.9);
  shape.quadraticCurveTo(outerW * 0.82, height * 0.95, outerW, springY);
  shape.lineTo(outerW, -0.4);

  shape.lineTo(innerW, -0.4);
  shape.lineTo(innerW, springY);
  shape.quadraticCurveTo(innerW * 0.75, height * 0.88, 0, height);
  shape.quadraticCurveTo(-innerW * 0.75, height * 0.88, -innerW, springY);
  shape.lineTo(-innerW, -0.4);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.75,
    bevelEnabled: false,
    curveSegments: 10,
  });
  geo.translate(0, 0, -0.375);
  return geo;
}

function buildArcaneCockpit(): {
  cockpitRoot: THREE.Group;
  hudAnchor: THREE.Object3D;
  muzzleAnchors: THREE.Object3D[];
  updateWand(elapsed: number, flash: number): void;
  cockpitDisposables: Array<{ dispose(): void }>;
} {
  const disposables: Array<{ dispose(): void }> = [];
  const cockpitRoot = new THREE.Group();
  cockpitRoot.name = 'Arcane_Cockpit';
  const fallbackProw = new THREE.Group();
  cockpitRoot.add(fallbackProw);

  const mahoganyMat = new THREE.MeshStandardMaterial({
    color: 0x3b1f14,
    metalness: 0.18,
    roughness: 0.62,
  });
  const velvetMat = new THREE.MeshStandardMaterial({
    color: 0x4c1020,
    metalness: 0.08,
    roughness: 0.82,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd9a74a,
    metalness: 0.86,
    roughness: 0.24,
    emissive: 0x382205,
    emissiveIntensity: 0.35,
  });
  const goldGlowMat = new THREE.MeshBasicMaterial({ color: 0xffe082 });
  const crystalMat = new THREE.MeshBasicMaterial({ color: 0xfff2b2 });
  disposables.push(mahoganyMat, velvetMat, brassMat, goldGlowMat, crystalMat);

  const floorGeo = new THREE.BoxGeometry(1.36, 0.14, 2.25);
  const floorMesh = new THREE.Mesh(floorGeo, mahoganyMat);
  floorMesh.position.set(0, 0.12, -0.32);
  cockpitRoot.add(floorMesh);

  const prowGeo = new THREE.BoxGeometry(1.16, 0.36, 0.82);
  const prowMesh = new THREE.Mesh(prowGeo, mahoganyMat);
  prowMesh.position.set(0, 0.42, -1.2);
  prowMesh.rotation.x = 0.14;
  fallbackProw.add(prowMesh);

  const dashBarGeo = new THREE.CylinderGeometry(0.036, 0.036, 1.28, 10);
  dashBarGeo.rotateZ(Math.PI / 2);
  const dashBar = new THREE.Mesh(dashBarGeo, brassMat);
  dashBar.position.set(0, 0.64, -1.16);
  fallbackProw.add(dashBar);

  const sidePanelGeo = new THREE.BoxGeometry(0.14, 0.44, 1.86);
  const brassRailGeo = new THREE.CylinderGeometry(0.026, 0.026, 1.82, 8);
  brassRailGeo.rotateX(Math.PI / 2);
  const lanternCapGeo = new THREE.CylinderGeometry(0.06, 0.08, 0.06, 8);
  const lanternGlassGeo = new THREE.OctahedronGeometry(0.068, 0);

  disposables.push(
    floorGeo,
    prowGeo,
    dashBarGeo,
    sidePanelGeo,
    brassRailGeo,
    lanternCapGeo,
    lanternGlassGeo,
  );

  const muzzleAnchors: THREE.Object3D[] = [];

  for (const side of [-1, 1] as const) {
    const panel = new THREE.Mesh(sidePanelGeo, mahoganyMat);
    panel.position.set(side * 0.64, 0.42, -0.34);
    cockpitRoot.add(panel);

    const bolster = new THREE.Mesh(sidePanelGeo, velvetMat);
    bolster.scale.set(0.55, 0.72, 0.88);
    bolster.position.set(side * 0.56, 0.44, -0.32);
    cockpitRoot.add(bolster);

    const handrail = new THREE.Mesh(brassRailGeo, brassMat);
    handrail.position.set(side * 0.64, 0.67, -0.36);
    cockpitRoot.add(handrail);

    const cap = new THREE.Mesh(lanternCapGeo, brassMat);
    cap.position.set(side * 0.62, 0.77, -1.2);
    const glass = new THREE.Mesh(lanternGlassGeo, goldGlowMat);
    glass.position.set(side * 0.62, 0.71, -1.2);
    fallbackProw.add(cap, glass);

    const sideMuzzle = new THREE.Object3D();
    sideMuzzle.name = side < 0 ? 'ArcaneSconceLeft' : 'ArcaneSconceRight';
    sideMuzzle.position.set(side * 0.62, 0.71, -1.32);
    cockpitRoot.add(sideMuzzle);
    muzzleAnchors.push(sideMuzzle);
  }

  const forkGeo = new THREE.TorusGeometry(0.11, 0.018, 6, 16, Math.PI * 1.25);
  forkGeo.rotateZ(Math.PI * 0.88);
  const fork = new THREE.Mesh(forkGeo, brassMat);
  fork.position.set(0, 0.66, -1.44);
  fallbackProw.add(fork);

  const wandCrystalGeo = new THREE.OctahedronGeometry(0.085, 0);
  wandCrystalGeo.scale(0.68, 1.45, 0.68);
  const wandCrystal = new THREE.Mesh(wandCrystalGeo, crystalMat);
  wandCrystal.position.set(0, 0.74, -1.44);
  fallbackProw.add(wandCrystal);

  const wandHaloGeo = new THREE.TorusGeometry(0.14, 0.012, 6, 20);
  const wandHalo = new THREE.Mesh(wandHaloGeo, goldGlowMat);
  wandHalo.position.set(0, 0.74, -1.44);
  fallbackProw.add(wandHalo);
  disposables.push(forkGeo, wandCrystalGeo, wandHaloGeo);

  const wandMuzzle = new THREE.Object3D();
  wandMuzzle.name = 'ArcaneWandFocusTip';
  wandMuzzle.position.set(0, 0.74, -1.52);
  cockpitRoot.add(wandMuzzle);
  muzzleAnchors.unshift(wandMuzzle);

  const lanternLight = new THREE.PointLight(0xffd8b0, 0.48, 4);
  lanternLight.position.set(0.52, 0.79, -1.24);
  cockpitRoot.add(lanternLight);

  const hudAnchor = new THREE.Object3D();
  hudAnchor.name = 'ArcaneCockpitHudAnchor';
  hudAnchor.position.set(0, 0.87, -1.16);
  hudAnchor.rotation.x = -0.26;
  cockpitRoot.add(hudAnchor);

  let lens: THREE.MeshStandardMaterial | undefined;
  let restingIntensity = 1;
  const reducedMotion = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : undefined;
  if (typeof window !== 'undefined') {
    disposables.push(loadCastleProw(cockpitRoot, fallbackProw, (material) => {
      lens = material;
      restingIntensity = material.emissiveIntensity;
    }));
  }
  function updateWand(elapsed: number, flash: number): void {
    const amount = reducedMotion?.matches ? 0 : flash;
    if (lens) lens.emissiveIntensity = restingIntensity * (1 + 1.25 * amount);
    if (fallbackProw.visible) {
      wandCrystal.rotation.y = elapsed * 2.6;
      wandCrystal.position.y = 0.74 + Math.sin(elapsed * 3.2) * 0.025;
      wandCrystal.scale.setScalar(1 + amount * 0.45);
    }
  }
  return { cockpitRoot, hudAnchor, muzzleAnchors, updateWand, cockpitDisposables: disposables };
}

function loadCastleProw(cockpit: THREE.Group, fallback: THREE.Group, onLens: (material: THREE.MeshStandardMaterial) => void): { dispose(): void } {
  let disposed = false;
  const resources = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture>();
  function release(): void {
    for (const resource of resources) {
      if (resource instanceof THREE.Texture && typeof ImageBitmap !== 'undefined' && resource.image instanceof ImageBitmap) {
        resource.image.close();
      }
      resource.dispose();
    }
    resources.clear();
  }
  // The procedural prow remains usable while the model loads or if the rider changes routes.
  void import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    if (disposed) return;
    const url = new URL('models/castle-cowling.glb', document.baseURI);
    const { scene } = await new GLTFLoader().loadAsync(url.href);
    scene.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      resources.add(part.geometry);
      for (const material of Array.isArray(part.material) ? part.material : [part.material]) {
        resources.add(material);
        if (!disposed && material instanceof THREE.MeshStandardMaterial && material.name.endsWith('Warm opaline lantern glass')) {
          onLens(material);
        }
        for (const value of Object.values(material)) {
          if (value instanceof THREE.Texture) resources.add(value);
        }
      }
    });
    if (disposed) {
      release();
      return;
    }
    cockpit.add(scene);
    fallback.visible = false;
  }).catch(() => { /* The procedural model is already in place. */ });

  return {
    dispose() {
      disposed = true;
      release();
    },
  };
}
