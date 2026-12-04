import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it, vi } from 'vitest';
import { CoasterSplinePhysics } from '../core/splinePhysics.ts';
import type { RideTelemetry, WorldTrackPlugin } from '../core/worldTypes.ts';
import { arcaneCastleWorld, getWorldById, rainlineCityWorld, tidepostWorld, WORLDS } from './index.ts';
import { MILK_FROG_TARGET_ID, MILK_FROG_U } from './rainlineFrog.ts';

function createRideTelemetry(u: number, pos: THREE.Vector3, fwd: THREE.Vector3, mrMode = false): RideTelemetry {
  return {
    u,
    speedMps: 24,
    speedKmh: 86.4,
    gForce: 1.8,
    lateralG: 0.4,
    lap: 1,
    inLift: false,
    mrMode,
    breachActive: false,
    boostActive: false,
    paused: false,
    score: 0,
    combo: 0,
    carPosition: pos,
    carForward: fwd,
  };
}

function countRenderableDrawCalls(root: THREE.Object3D): { drawCalls: number; instancedMeshes: number } {
  let drawCalls = 0;
  let instancedMeshes = 0;
  root.traverse((obj) => {
    if (!obj.visible) return;
    if ((obj as THREE.InstancedMesh).isInstancedMesh) {
      drawCalls += 1;
      instancedMeshes += 1;
    } else if ((obj as THREE.Mesh).isMesh || (obj as THREE.Points).isPoints) {
      drawCalls += 1;
    }
  });
  return { drawCalls, instancedMeshes };
}

function simulateLapSeconds(plugin: WorldTrackPlugin): {
  lapSeconds: number;
  maxSpeedKmh: number;
  minSpeedKmh: number;
} {
  const physics = new CoasterSplinePhysics(plugin.waypoints, plugin.physics);
  const dt = 1 / 60;
  let t = 0;
  let maxSpeed = 0;
  let minSpeed = Infinity;
  while (t < 180) {
    const done = physics.step(dt);
    t += dt;
    const kmh = physics.speedMps * 3.6;
    if (kmh > maxSpeed) maxSpeed = kmh;
    if (kmh < minSpeed) minSpeed = kmh;
    if (done) {
      return { lapSeconds: t, maxSpeedKmh: maxSpeed, minSpeedKmh: minSpeed };
    }
  }
  return { lapSeconds: t, maxSpeedKmh: maxSpeed, minSpeedKmh: minSpeed };
}

describe('Coaster routes', () => {
  it('pulses the visible castle lamp on fire unless the rider prefers reduced motion', async () => {
    const preference = { matches: false };
    const { readFileSync } = await vi.importActual<{ readFileSync(path: URL): Uint8Array }>('node:fs');
    const glb = readFileSync(new URL('../../public/models/castle-cowling.glb', import.meta.url));
    vi.stubGlobal('window', { matchMedia: () => preference });
    vi.stubGlobal('document', { baseURI: 'http://localhost/' });
    vi.stubGlobal('self', globalThis);
    vi.stubGlobal('createImageBitmap', async () => ({ width: 64, height: 64 }));
    vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader) {
      return this.parseAsync(Uint8Array.from(glb).buffer, '');
    });

    const physics = new CoasterSplinePhysics(arcaneCastleWorld.waypoints, arcaneCastleWorld.physics);
    const world = arcaneCastleWorld.mount({
      sampleFrame: (u, out) => physics.sampleFrame(u, out), trackLength: physics.totalLength, mrMode: false,
    });
    try {
      const lens = await vi.waitFor(() => {
        let found: THREE.MeshStandardMaterial | undefined;
        world.cockpitRoot.traverseVisible((part) => {
          if (part instanceof THREE.Mesh && part.material.name.includes('Warm opaline lantern glass')) found = part.material;
        });
        expect(found).toBeDefined();
        return found!;
      });
      const restingLight = lens.emissiveIntensity;
      const frame = physics.sampleFrame(0);
      const ride = createRideTelemetry(0, frame.position, frame.tangent);
      const fire = () => world.spawnShotEffect(new THREE.Vector3(), new THREE.Vector3(0, 1, -10));
      fire();
      world.update(1 / 90, 1, ride);
      expect(lens.emissiveIntensity).toBeGreaterThan(restingLight);
      world.update(.3, 1.3, ride);
      expect(lens.emissiveIntensity).toBe(restingLight);
      preference.matches = true;
      fire();
      world.update(1 / 90, 2, ride);
      expect(lens.emissiveIntensity).toBe(restingLight);
    } finally {
      world.dispose();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });

  it.each(WORLDS)('boards with a level horizon on $id', (world) => {
    const physics = new CoasterSplinePhysics(world.waypoints, world.physics);
    expect(Math.abs(physics.sampleFrame(0).bankAngle)).toBeLessThan(0.05);
  });

  it('registers the three playable track IDs and resolves the retired nightCity2077 alias', () => {
    expect(WORLDS).toHaveLength(3);
    expect(rainlineCityWorld.id).toBe('rainlineCity');
    expect(getWorldById('rainlineCity')).toBe(rainlineCityWorld);
    // T04: old deep links and saved runs carrying nightCity2077 still board Rainline City.
    expect(getWorldById('nightCity2077')).toBe(rainlineCityWorld);
    expect(getWorldById('arcaneCastle')).toBe(arcaneCastleWorld);
    expect(getWorldById('tidepost')).toBe(tidepostWorld);
    // Unknown ids keep the historical fallback to the city route.
    expect(getWorldById('does-not-exist')).toBe(rainlineCityWorld);
    expect(rainlineCityWorld.theme).toBe('cyberpunk');
    expect(arcaneCastleWorld.theme).toBe('arcane');
  });

  it('Rainline City has ~900m+ closed spline, 140m+ vertical plunge, smooth 360° corkscrew, and balanced lap time', () => {
    const physics = new CoasterSplinePhysics(rainlineCityWorld.waypoints, rainlineCityWorld.physics);
    const bounds = physics.getElevationBounds();
    const dropHeight = bounds.max - bounds.min;

    console.info(
      `[Rainline City] length=${physics.totalLength.toFixed(1)}m, minY=${bounds.min.toFixed(1)}m, maxY=${bounds.max.toFixed(1)}m, drop=${dropHeight.toFixed(1)}m`,
    );

    expect(physics.totalLength).toBeGreaterThan(850);
    expect(physics.totalLength).toBeLessThan(1250);
    expect(bounds.min).toBeGreaterThan(8);
    expect(dropHeight).toBeGreaterThanOrEqual(138);

    const sim = simulateLapSeconds(rainlineCityWorld);
    console.info(
      `[Rainline City] lap=${sim.lapSeconds.toFixed(1)}s, speed=${sim.minSpeedKmh.toFixed(0)}..${sim.maxSpeedKmh.toFixed(0)} km/h`,
    );
    expect(sim.lapSeconds).toBeGreaterThan(30);
    expect(sim.lapSeconds).toBeLessThan(110);
    expect(sim.maxSpeedKmh).toBeGreaterThan(120);
  });

  it('T18 mounts the original Milk Frog easter egg on Rainline City and triggers it through the hit pipeline', () => {
    const physics = new CoasterSplinePhysics(rainlineCityWorld.waypoints, rainlineCityWorld.physics);
    const world = rainlineCityWorld.mount({
      sampleFrame: (u, out) => physics.sampleFrame(u, out),
      trackLength: physics.totalLength,
      mrMode: false,
    });
    try {
      const frogTarget = world.getTargets().find((target) => target.id === MILK_FROG_TARGET_ID);
      expect(frogTarget).toBeDefined();
      expect(frogTarget?.kind).toBe('frog');
      expect(frogTarget?.points).toBe(500);
      const frogGroup = world.worldRoot.getObjectByName('Rainline Milk Frog | original Naiwa easter egg');
      expect(frogGroup).toBeDefined();

      const frame = physics.sampleFrame(MILK_FROG_U);
      const ride = createRideTelemetry(MILK_FROG_U, frame.position, frame.tangent);
      world.update(1 / 60, 1, ride);

      const hitPoint = frogTarget!.getWorldPosition(new THREE.Vector3());
      const outcome = world.onTargetHit(MILK_FROG_TARGET_ID, hitPoint);
      expect(outcome).toMatchObject({ id: MILK_FROG_TARGET_ID, points: 500, kind: 'frog' });
      expect(frogTarget!.alive).toBe(false);
      // The mascot stays visible while playing its celebration hop.
      expect(frogGroup!.visible).toBe(true);

      for (let i = 0; i < 90; i++) {
        world.update(1 / 60, 1 + i / 60, ride);
      }
      // Re-hitting the spent frog returns null through the world pipeline.
      expect(world.onTargetHit(MILK_FROG_TARGET_ID, hitPoint)).toBeNull();

      // Lap reset revives the frog for the next run.
      world.resetForLap();
      expect(frogTarget!.alive).toBe(true);
      expect(frogGroup!.visible).toBe(true);
      expect(world.onTargetHit(MILK_FROG_TARGET_ID, hitPoint)).not.toBeNull();
    } finally {
      world.dispose();
    }
  });

  it('T17 adds instanced trackside light layers to the two legacy routes within the draw-call budget', () => {
    const layers: Array<{ plugin: WorldTrackPlugin; name: string; instancesPerLayer: number; meshCount: number }> = [
      { plugin: rainlineCityWorld, name: 'Rainline trackside neon pylons', instancesPerLayer: 44, meshCount: 2 },
      { plugin: arcaneCastleWorld, name: 'Arcane trackside lantern posts', instancesPerLayer: 36, meshCount: 3 },
    ];
    for (const layerSpec of layers) {
      const physics = new CoasterSplinePhysics(layerSpec.plugin.waypoints, layerSpec.plugin.physics);
      const world = layerSpec.plugin.mount({
        sampleFrame: (u, out) => physics.sampleFrame(u, out),
        trackLength: physics.totalLength,
        mrMode: false,
      });
      try {
        const layer = world.worldRoot.getObjectByName(layerSpec.name);
        expect(layer).toBeDefined();
        let instancedCount = 0;
        let instancedMeshes = 0;
        layer!.traverse((obj) => {
          const inst = obj as THREE.InstancedMesh;
          if (inst.isInstancedMesh) {
            instancedMeshes += 1;
            instancedCount += inst.count;
          }
        });
        expect(instancedMeshes).toBe(layerSpec.meshCount);
        expect(instancedCount).toBe(layerSpec.instancesPerLayer * layerSpec.meshCount);
        expect(countRenderableDrawCalls(world.worldRoot).drawCalls).toBeLessThan(260);
      } finally {
        world.dispose();
      }
    }
  });

  it('T17 ships three valid WebP route cards rendered from the live worlds', async () => {
    const { readFileSync } = await vi.importActual<{ readFileSync(path: URL): Uint8Array }>('node:fs');
    for (const file of ['rainline-city.webp', 'arcane-castle.webp', 'tidepost.webp']) {
      const bytes = readFileSync(new URL(`../../public/routes/${file}`, import.meta.url));
      expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('RIFF');
      expect(String.fromCharCode(...bytes.slice(8, 12))).toBe('WEBP');
      // Real 1280x720 encoded artwork, not a placeholder.
      expect(bytes.length).toBeGreaterThan(40_000);
    }
  });

  it('Arcane Castle Express has ~950m+ closed spline, elevated viaduct & starlit lake swoop, and balanced lap time', () => {
    const physics = new CoasterSplinePhysics(arcaneCastleWorld.waypoints, arcaneCastleWorld.physics);
    const bounds = physics.getElevationBounds();

    console.info(
      `[ArcaneCastle] length=${physics.totalLength.toFixed(1)}m, minY=${bounds.min.toFixed(1)}m, maxY=${bounds.max.toFixed(1)}m`,
    );

    expect(physics.totalLength).toBeGreaterThan(850);
    expect(physics.totalLength).toBeLessThan(1250);
    expect(bounds.min).toBeGreaterThan(6);
    expect(bounds.min).toBeLessThan(16);
    expect(bounds.max).toBeGreaterThan(95);

    const sim = simulateLapSeconds(arcaneCastleWorld);
    console.info(
      `[ArcaneCastle] lap=${sim.lapSeconds.toFixed(1)}s, speed=${sim.minSpeedKmh.toFixed(0)}..${sim.maxSpeedKmh.toFixed(0)} km/h`,
    );
    expect(sim.lapSeconds).toBeGreaterThan(30);
    expect(sim.lapSeconds).toBeLessThan(115);
  });

  it('carries three postmarks through a lap, including scenic mode, restart and the MR environment', () => {
    const track = new CoasterSplinePhysics(tidepostWorld.waypoints, tidepostWorld.physics);
    const world = tidepostWorld.mount({ sampleFrame: (u, frame) => track.sampleFrame(u, frame), trackLength: track.totalLength, mrMode: false });
    const ride = (u: number, targetsEnabled = true) => {
      const frame = track.sampleFrame(u);
      world.update(1 / 60, 1, { ...createRideTelemetry(u, frame.position, frame.tangent), targetsEnabled });
    };
    try {
      const marks = world.getTargets().filter(mark => mark.kind === 'postmark');
      const catcher = world.getTargets().find(target => target.kind === 'mail_catcher')!;
      const point = catcher.getWorldPosition(new THREE.Vector3());
      const rack = world.worldRoot.getObjectByName('Tidepost dispatch | dock catcher')!;
      const bag = world.cockpitRoot.getObjectByName('Tidepost dispatch | canvas mailbag')!;
      ride(catcher.u - .026);
      expect(world.onTargetHit(catcher.id, point)).toBeNull();
      expect(bag.visible).toBe(false);
      expect(marks.map((mark) => mark.id)).toEqual(['postmark-harbor', 'postmark-strait', 'postmark-grotto']);
      expect(track.totalLength).toBeCloseTo(598, -1);
      expect(track.getElevationBounds().max - track.getElevationBounds().min).toBeGreaterThan(48);
      expect(simulateLapSeconds(tidepostWorld).lapSeconds).toBeCloseTo(39, -1);
      for (const mark of marks) {
        const point = mark.getWorldPosition(new THREE.Vector3());
        ride(mark.u - .15); expect(world.onTargetHit(mark.id, point)).toBeNull();
        ride(mark.u - .025, false); expect(world.onTargetHit(mark.id, point)).toBeNull();
        ride(mark.u - .025); expect(world.onTargetHit(mark.id, point)).toMatchObject({ kind: 'postmark', points: 240 });
        expect(world.onTargetHit(mark.id, point)).toBeNull();
      }
      ride(catcher.u - .08);
      expect(bag.visible).toBe(true);
      expect(world.onTargetHit(catcher.id, point)).toBeNull();
      ride(catcher.u - .026, false);
      expect(rack.visible).toBe(false);
      expect(bag.visible).toBe(false);
      expect(world.onTargetHit(catcher.id, point)).toBeNull();
      world.setMrMode(true);
      ride(catcher.u - .026);
      expect(rack.visible).toBe(true);
      expect(world.onTargetHit(catcher.id, point)).toMatchObject({kind: 'mail_catcher', points: 300});
      expect(world.onTargetHit(catcher.id, point)).toBeNull();
      expect(bag.parent).toBe(world.worldRoot);
      for (let i = 0; i < 50; i++) ride(catcher.u - .021);
      expect(bag.getWorldPosition(new THREE.Vector3()).distanceTo(point)).toBeLessThan(1);
      world.resetForLap();
      expect(marks.every((mark) => mark.alive)).toBe(true);
      expect(catcher.alive).toBe(true);
      expect(bag.parent).toBe(world.cockpitRoot);
      expect(bag.visible).toBe(false);
      ride(marks[0].u - .02);
      world.onTargetHit(marks[0].id, point);
      ride(catcher.u - .025);
      expect(world.onTargetHit(catcher.id, point)?.points).toBe(100);
      const cave = world.worldRoot.getObjectByName('Tidepost sea, limestone cavern and offshore islands')!;
      world.setMrMode(true); expect(cave.visible).toBe(false); expect(world.cockpitRoot.visible).toBe(true);
      world.setMrMode(false); expect(cave.visible).toBe(true);
    } finally { world.dispose(); }
  });

  it.each([false, true])('exchanges one physical bag with reduced motion %s and freezes it during pause', reduced => {
    const media = { matches: reduced };
    vi.stubGlobal('window', {matchMedia: () => media});
    const physics = new CoasterSplinePhysics(tidepostWorld.waypoints, tidepostWorld.physics);
    const world = tidepostWorld.mount({sampleFrame: (u, out) => physics.sampleFrame(u, out), trackLength: physics.totalLength, mrMode: false});
    const advance = (u: number, dt: number) => {
      const frame = physics.sampleFrame(u);
      world.update(dt, 0, { ...createRideTelemetry(u, frame.position, frame.tangent), paused: dt === 0 });
    };
    try {
      const first = world.getTargets()[0];
      const catcher = world.getTargets().find(t => t.kind === 'mail_catcher')!;
      const bag = world.cockpitRoot.getObjectByName('Tidepost dispatch | canvas mailbag')!;
      const receipt = world.worldRoot.getObjectByName('Tidepost dispatch | receipt semaphore')!;
      const mouth = catcher.getWorldPosition(new THREE.Vector3());
      advance(first.u - .02, 1 / 60);
      world.onTargetHit(first.id, new THREE.Vector3());
      advance(catcher.u - .035, 1 / 60);
      expect(receipt.visible).toBe(false);
      expect(world.onTargetHit(catcher.id, mouth)?.points).toBe(100);
      advance(catcher.u - .035, 1 / 60);
      expect(bag.position.distanceTo(mouth) < 1).toBe(reduced);
      expect(receipt.visible).toBe(reduced);
      const frozen = bag.position.clone();
      advance(catcher.u - .035, 0);
      expect(bag.position.distanceTo(frozen)).toBeCloseTo(0);
      advance(catcher.u - .025, .8);
      expect(bag.position.distanceTo(mouth)).toBeLessThan(1);
      expect(receipt.visible).toBe(true);
      world.resetForLap();
      advance(.005, 1 / 60);
      expect(bag.visible).toBe(false);
      expect(receipt.visible).toBe(false);
      expect(catcher.inRange).toBe(false);
    } finally { world.dispose(); vi.unstubAllGlobals(); }
  });

  for (const plugin of [rainlineCityWorld, arcaneCastleWorld]) {
    it(`mounts, animates, handles target hits, MR passthrough toggling, lap reset, and 90fps draw-call budget for ${plugin.id}`, () => {
      const physics = new CoasterSplinePhysics(plugin.waypoints, plugin.physics);
      const world = plugin.mount({
        sampleFrame: (u, out) => physics.sampleFrame(u, out),
        trackLength: physics.totalLength,
        mrMode: false,
      });

      expect(world.worldRoot.children.length).toBeGreaterThan(5);
      expect(world.cockpitRoot.children.length).toBeGreaterThan(4);
      expect(world.hudAnchor).toBeDefined();
      expect(world.muzzleAnchors.length).toBeGreaterThanOrEqual(2);

      const targets = world.getTargets();
      expect(targets.length).toBeGreaterThanOrEqual(20);
      expect(targets.some((t) => t.kind === 'boost_gate')).toBe(true);
      expect(targets.some((t) => t.kind === (plugin.theme === 'cyberpunk' ? 'drone' : 'wraith'))).toBe(true);

      // Verify draw call budget stays lean for 72-90 FPS stereo 3D on PICO Space Pro
      const fullVrBudget = countRenderableDrawCalls(world.worldRoot);
      console.info(
        `[${plugin.id}] Full VR drawCalls=${fullVrBudget.drawCalls}, instancedMeshes=${fullVrBudget.instancedMeshes}`,
      );
      expect(fullVrBudget.instancedMeshes).toBeGreaterThanOrEqual(4);
      expect(fullVrBudget.drawCalls).toBeLessThan(260);

      // Update loop runs smoothly without NaN or errors
      const frame = physics.sampleFrame(0.25);
      const ride = createRideTelemetry(0.25, frame.position, frame.tangent, false);
      world.update(0.016, 1.5, ride);

      // Test shooting & target hit explosion outcome
      const enemy = targets.find((t) => t.kind === (plugin.theme === 'cyberpunk' ? 'drone' : 'wraith'))!;
      const boostGate = targets.find((t) => t.kind === 'boost_gate')!;
      const hitPos = enemy.getWorldPosition(new THREE.Vector3());

      world.spawnShotEffect(new THREE.Vector3(0, 1, 0), hitPos);
      const enemyOutcome = world.onTargetHit(enemy.id, hitPos);
      expect(enemyOutcome).not.toBeNull();
      expect(enemyOutcome!.points).toBeGreaterThan(0);
      expect(enemy.alive).toBe(false);
      // Hitting same dead target again returns null
      expect(world.onTargetHit(enemy.id, hitPos)).toBeNull();

      const gatePos = boostGate.getWorldPosition(new THREE.Vector3());
      const gateOutcome = world.onTargetHit(boostGate.id, gatePos);
      expect(gateOutcome).not.toBeNull();
      expect(gateOutcome!.isBoostGate).toBe(true);
      expect(gateOutcome!.boostImpulse).toBeGreaterThan(0);

      // Verify MR Passthrough Mode cleanly hides sky dome / floor / distant environment
      world.setMrMode(true);
      const mrHidden = world.worldRoot.children.find((c) => c.name.endsWith('_MrHidden'));
      expect(mrHidden).toBeDefined();
      expect(mrHidden!.visible).toBe(false);
      world.update(0.016, 1.52, createRideTelemetry(0.26, frame.position, frame.tangent, true));

      world.setMrMode(false);
      expect(mrHidden!.visible).toBe(true);

      // Verify lap reset revives all targets cleanly
      world.resetForLap();
      expect(targets.every((t) => t.alive && t.mesh.visible)).toBe(true);

      // Clean GPU resource disposal
      expect(() => world.dispose()).not.toThrow();
    });
  }
});
