import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ARCANE_PROGRESSION,
  CYBER_PROGRESSION,
  computeEffectiveBpm,
  computeIntensityLevel,
  createMusicComposer,
  getThemeScaleFrequencies,
} from '../audio/musicComposer.ts';
import { getDictionary, resolveInitialLocale } from '../core/i18n.ts';
import { CoasterSplinePhysics } from '../core/splinePhysics.ts';
import type {
  ChallengeModeId,
  ComfortMode,
  MusicComposerParams,
  TrackId,
  TrackPhysicsConfig,
  TrackWaypoint,
} from '../core/worldTypes.ts';
import {
  CHALLENGE_MODES,
  CHALLENGE_MODE_ORDER,
  MemoryStorage,
  UNLOCKABLE_TITLES,
  computeComboMultiplier,
  computeHitScore,
  computeLapCompletionBonus,
  computeTimeTrialBonus,
  createChallengeModeManager,
  evaluateTitleForRun,
  type StorageLike,
} from '../modes/index.ts';
import {
  LEGACY_RAINLINE_CITY_TRACK_ID,
  RAINLINE_CITY_TRACK_ID,
  parseTrackParam,
} from '../core/trackIds.ts';
import { WORLDS, arcaneCastleWorld, getWorldById, rainlineCityWorld } from '../worlds/index.ts';

const CJK_REGEX = /[\u4e00-\u9fff]/;

function assertFiniteVector3(v: THREE.Vector3): void {
  expect(Number.isFinite(v.x)).toBe(true);
  expect(Number.isFinite(v.y)).toBe(true);
  expect(Number.isFinite(v.z)).toBe(true);
}

describe('passenger speed controls', () => {
  it('accelerates and brakes on the same spline and respects a 45 km/h cap over a full lap', () => {
    const newCar = () => new CoasterSplinePhysics(rainlineCityWorld.waypoints, rainlineCityWorld.physics);
    const fast = newCar(), slow = newCar(), capped = newCar();
    for (let frame = 0; frame < 180; frame++) { fast.step(1/72, 3); slow.step(1/72, -3); }
    expect(fast.u).toBeGreaterThan(slow.u);
    expect(fast.speedMps).toBeGreaterThan(slow.speedMps);
    let finished = false;
    for (let frame = 0; frame < 72 * 400 && !finished; frame++) {
      finished = capped.step(1/72, 3, 45/3.6);
      if (capped.speedMps * 3.6 > 45.001) throw Error('Exceeded passenger speed cap');
    }
    expect(finished).toBe(true);
  });
});

describe('Closed-spline continuity & zero-NaN parallel-transport frames (real worlds)', () => {
  for (const world of WORLDS) {
    it(`${world.id}: maintains C0/frame continuity across seam u=0..1 with zero NaNs`, () => {
      const physics = new CoasterSplinePhysics(world.waypoints, world.physics);
      expect(physics.totalLength).toBeGreaterThan(300);

      const samples = 360;
      const basis = new THREE.Matrix4();
      const negT = new THREE.Vector3();
      let prevFrame = physics.sampleFrame(0);

      for (let i = 0; i < samples; i++) {
        const u = i / samples;
        const f = physics.sampleFrame(u);

        assertFiniteVector3(f.position);
        assertFiniteVector3(f.tangent);
        assertFiniteVector3(f.normal);
        assertFiniteVector3(f.binormal);
        expect(Number.isFinite(f.bankAngle)).toBe(true);
        expect(Number.isFinite(f.curvature)).toBe(true);
        expect(f.curvature).toBeGreaterThanOrEqual(0);

        // Orthonormal right-handed basis (+X=binormal, +Y=normal, -Z=tangent)
        expect(f.tangent.length()).toBeCloseTo(1, 4);
        expect(f.normal.length()).toBeCloseTo(1, 4);
        expect(f.binormal.length()).toBeCloseTo(1, 4);
        expect(Math.abs(f.tangent.dot(f.normal))).toBeLessThan(1e-4);
        expect(Math.abs(f.tangent.dot(f.binormal))).toBeLessThan(1e-4);
        expect(Math.abs(f.normal.dot(f.binormal))).toBeLessThan(1e-4);

        negT.copy(f.tangent).negate();
        basis.makeBasis(f.binormal, f.normal, negT);
        expect(basis.determinant()).toBeCloseTo(1, 4);

        if (i > 0) {
          // Parallel transport prevents sudden 180-degree Frenet frame flips.
          expect(f.tangent.dot(prevFrame.tangent)).toBeGreaterThan(0.92);
          expect(f.normal.dot(prevFrame.normal)).toBeGreaterThan(0.8);
        }
        prevFrame = f;
      }

      // Exact seam closure between u=0 and u=1, plus wrapped negative/multi-lap u.
      const f0 = physics.sampleFrame(0);
      const f1 = physics.sampleFrame(1);
      const fNeg = physics.sampleFrame(-0.0005);
      const fPos = physics.sampleFrame(0.0005);
      const fWrapPos = physics.sampleFrame(2.35);
      const fRef = physics.sampleFrame(0.35);

      expect(f0.position.distanceTo(f1.position)).toBeLessThan(1e-4);
      expect(f0.tangent.dot(f1.tangent)).toBeGreaterThan(0.9999);
      expect(f0.normal.dot(f1.normal)).toBeGreaterThan(0.9999);
      expect(f0.binormal.dot(f1.binormal)).toBeGreaterThan(0.9999);

      expect(fNeg.position.distanceTo(fPos.position)).toBeLessThan(physics.totalLength * 0.003);
      expect(fNeg.normal.dot(fPos.normal)).toBeGreaterThan(0.97);
      expect(fWrapPos.position.distanceTo(fRef.position)).toBeLessThan(1e-4);
    });
  }

  it('handles steep near-vertical climb/drop spline without NaN frames', () => {
    const steepWaypoints: TrackWaypoint[] = [
      { pos: [0, 5, 0], zone: 'station' },
      { pos: [0, 80, -12], zone: 'lift' },
      { pos: [8, 120, -24], zone: 'scenic' },
      { pos: [16, 10, -32], zone: 'drop' },
      { pos: [60, 12, -20], zone: 'boost' },
      { pos: [40, 8, 25], zone: 'scenic' },
    ];
    const steepConfig: TrackPhysicsConfig = {
      minSpeed: 10,
      maxSpeed: 55,
      liftSpeed: 12,
      gravity: 9.81,
      drag: 0.0018,
    };
    const physics = new CoasterSplinePhysics(steepWaypoints, steepConfig);
    for (let i = 0; i < 200; i++) {
      const f = physics.sampleFrame(i / 200);
      assertFiniteVector3(f.position);
      assertFiniteVector3(f.tangent);
      assertFiniteVector3(f.normal);
      assertFiniteVector3(f.binormal);
      expect(f.normal.length()).toBeCloseTo(1, 4);
    }
  });

  it('executes a smooth 360-degree corkscrew barrel roll on Rainline City', () => {
    const physics = new CoasterSplinePhysics(
      rainlineCityWorld.waypoints,
      rainlineCityWorld.physics,
    );
    const seg = rainlineCityWorld.physics.corkscrews?.[0];
    expect(seg).toBeDefined();

    const entry = physics.sampleFrame(seg!.uStart - 0.01);
    const mid = physics.sampleFrame((seg!.uStart + seg!.uEnd) * 0.5);
    const exit = physics.sampleFrame(seg!.uEnd + 0.01);

    expect(mid.zone).toBe('corkscrew');
    expect(mid.normal.dot(entry.normal)).toBeLessThan(-0.4);
    expect(exit.normal.y).toBeGreaterThan(0.35);
  });
});

describe('Safe G-force bounds & mechanical energy conservation', () => {
  for (const world of WORLDS) {
    it(`${world.id}: keeps G-forces & velocities strictly finite and within safe VR bounds over 2 full laps`, () => {
      const physics = new CoasterSplinePhysics(world.waypoints, world.physics);
      const dt = 1 / 90; // PICO Space Pro 90fps step

      let lapsCompleted = 0;
      let simTime = 0;
      let minG = Infinity;
      let maxG = -Infinity;
      let maxAbsLatG = 0;
      let maxSpeed = 0;
      let minSpeed = Infinity;

      for (let tick = 0; tick < 20000 && lapsCompleted < 2; tick++) {
        // Inject a realistic boost mid-lap to stress-test peak G-force clamping too.
        if (tick === 2400 || tick === 6800) {
          physics.applyBoost(14, 2.5);
        }
        const wrapped = physics.step(dt);
        simTime += dt;
        if (wrapped) {
          lapsCompleted++;
        }

        expect(Number.isFinite(physics.speedMps)).toBe(true);
        expect(Number.isFinite(physics.gForce)).toBe(true);
        expect(Number.isFinite(physics.lateralG)).toBe(true);

        // Safe physical & VR comfort limits enforced by the engine
        expect(physics.gForce).toBeGreaterThanOrEqual(-1.51);
        expect(physics.gForce).toBeLessThanOrEqual(5.21);
        expect(Math.abs(physics.lateralG)).toBeLessThanOrEqual(2.51);
        expect(physics.speedMps).toBeGreaterThanOrEqual(world.physics.minSpeed - 0.5);
        expect(physics.speedMps).toBeLessThanOrEqual(world.physics.maxSpeed + 26.5);

        minG = Math.min(minG, physics.gForce);
        maxG = Math.max(maxG, physics.gForce);
        maxAbsLatG = Math.max(maxAbsLatG, Math.abs(physics.lateralG));
        maxSpeed = Math.max(maxSpeed, physics.speedMps);
        minSpeed = Math.min(minSpeed, physics.speedMps);
      }

      expect(lapsCompleted).toBe(2);
      // Average lap duration should sit in a thrilling, realistic range.
      const avgLapSec = simTime / lapsCompleted;
      expect(avgLapSec).toBeGreaterThan(15);
      expect(avgLapSec).toBeLessThan(150);
      expect(maxSpeed).toBeGreaterThan(world.physics.liftSpeed + 10);
      expect(minSpeed).toBeGreaterThan(0);
      expect(maxG).toBeGreaterThan(1.1);
      expect(minG).toBeGreaterThanOrEqual(-1.51);
      expect(maxAbsLatG).toBeLessThanOrEqual(2.51);
    });
  }

  it('conserves mechanical energy (v^2/2 + g*h) on a zero-drag coaster drop and decays monotonically with drag', () => {
    const hillWaypoints: TrackWaypoint[] = [
      { pos: [0, 60, 0], zone: 'scenic' },
      { pos: [0, 58, -50], zone: 'drop' },
      { pos: [0, 12, -140], zone: 'drop' },
      { pos: [60, 14, -190], zone: 'scenic' },
      { pos: [120, 48, -140], zone: 'scenic' },
      { pos: [90, 56, -40], zone: 'scenic' },
    ];
    const zeroDragConfig: TrackPhysicsConfig = {
      minSpeed: 8,
      maxSpeed: 70,
      liftSpeed: 15,
      gravity: 9.81,
      drag: 0,
    };
    const dragConfig: TrackPhysicsConfig = {
      ...zeroDragConfig,
      drag: 0.0035,
    };

    const lossless = new CoasterSplinePhysics(hillWaypoints, zeroDragConfig);
    const damped = new CoasterSplinePhysics(hillWaypoints, dragConfig);

    const startFrame = lossless.sampleFrame(0);
    const initialEnergy =
      0.5 * lossless.speedMps * lossless.speedMps + zeroDragConfig.gravity * startFrame.position.y;

    let maxLosslessSpeed = lossless.speedMps;
    let lowestY = startFrame.position.y;

    for (let i = 0; i < 900; i++) {
      lossless.step(1 / 90);
      damped.step(1 / 90);
      const f = lossless.sampleFrame(lossless.u);
      if (f.position.y < lowestY) lowestY = f.position.y;
      if (lossless.speedMps > maxLosslessSpeed) maxLosslessSpeed = lossless.speedMps;
    }

    // Confirm coaster actually traversed the 45m+ vertical plunge into the valley.
    expect(startFrame.position.y - lowestY).toBeGreaterThan(40);

    // At the bottom of the drop, theoretical frictionless speed approaches sqrt(v0^2 + 2*g*dh).
    const theoreticalValleySpeed = Math.sqrt(
      zeroDragConfig.liftSpeed ** 2 + 2 * zeroDragConfig.gravity * (startFrame.position.y - lowestY),
    );
    expect(maxLosslessSpeed).toBeGreaterThan(zeroDragConfig.liftSpeed + 14);
    expect(Math.abs(maxLosslessSpeed - theoreticalValleySpeed)).toBeLessThan(6.5);

    // Check total specific mechanical energy remains closely conserved without drag,
    // while aero drag clearly dissipates energy relative to the lossless run.
    const fEndLossless = lossless.sampleFrame(lossless.u);
    const fEndDamped = damped.sampleFrame(damped.u);
    const endEnergyLossless =
      0.5 * lossless.speedMps * lossless.speedMps +
      zeroDragConfig.gravity * fEndLossless.position.y;
    const endEnergyDamped =
      0.5 * damped.speedMps * damped.speedMps + dragConfig.gravity * fEndDamped.position.y;

    expect(Math.abs(endEnergyLossless - initialEnergy) / initialEnergy).toBeLessThan(0.12);
    expect(endEnergyDamped).toBeLessThan(endEnergyLossless);
  });

  it('handles non-positive and huge dt values safely without NaN', () => {
    const physics = new CoasterSplinePhysics(
      arcaneCastleWorld.waypoints,
      arcaneCastleWorld.physics,
    );
    expect(physics.step(0)).toBe(false);
    expect(physics.step(-0.5)).toBe(false);
    physics.step(5.0); // Clamped internally to 0.05s
    expect(Number.isFinite(physics.u)).toBe(true);
    expect(Number.isFinite(physics.speedMps)).toBe(true);
    expect(Number.isFinite(physics.gForce)).toBe(true);
    expect(physics.u).toBeGreaterThan(0);
    expect(physics.u).toBeLessThan(0.1);
  });
});

describe('i18n Simplified Chinese & English completeness', () => {
  it('defaults to zh-CN and switches accurately via query string', () => {
    expect(resolveInitialLocale()).toBe('zh-CN');
    expect(resolveInitialLocale('')).toBe('zh-CN');
    expect(resolveInitialLocale('?foo=bar')).toBe('zh-CN');
    expect(resolveInitialLocale('?lang=zh')).toBe('zh-CN');
    expect(resolveInitialLocale('?lang=zh-CN')).toBe('zh-CN');
    expect(resolveInitialLocale('?lang=en')).toBe('en-US');
    expect(resolveInitialLocale('?lang=EN-US')).toBe('en-US');
  });

  it('keeps 100% key parity and non-empty localized copy across zh-CN and en-US dictionaries', () => {
    const zh = getDictionary('zh-CN');
    const en = getDictionary('en-US');

    const zhKeys = Object.keys(zh).sort();
    const enKeys = Object.keys(en).sort();
    expect(zhKeys).toEqual(enKeys);

    const trackIds: TrackId[] = ['rainlineCity', 'arcaneCastle'];
    const comfortModes: ComfortMode[] = ['full_vr', 'comfort_vignette', 'mr_passthrough'];

    for (const id of trackIds) {
      expect(zh.trackNames[id].trim().length).toBeGreaterThan(0);
      expect(en.trackNames[id].trim().length).toBeGreaterThan(0);
      expect(CJK_REGEX.test(zh.trackNames[id])).toBe(true);
      expect(zh.trackShort[id].trim().length).toBeGreaterThan(0);
      expect(en.trackShort[id].trim().length).toBeGreaterThan(0);
    }

    for (const mode of comfortModes) {
      expect(zh.comfortLabels[mode].trim().length).toBeGreaterThan(0);
      expect(en.comfortLabels[mode].trim().length).toBeGreaterThan(0);
      expect(CJK_REGEX.test(zh.comfortLabels[mode])).toBe(true);
    }

    for (const key of zhKeys) {
      const zhVal = zh[key as keyof typeof zh];
      const enVal = en[key as keyof typeof en];
      if (typeof zhVal === 'string' && typeof enVal === 'string') {
        expect(zhVal.trim().length, `zh-CN.${key} empty`).toBeGreaterThan(0);
        expect(enVal.trim().length, `en-US.${key} empty`).toBeGreaterThan(0);
        expect(zhVal).not.toMatch(/TODO|FIXME|undefined|NaN/i);
        expect(enVal).not.toMatch(/TODO|FIXME|undefined|NaN/i);
        if (key !== 'langToggle') {
          expect(CJK_REGEX.test(zhVal), `zh-CN.${key} should contain Chinese copy`).toBe(true);
        }
      }
    }
  });

  it('has complete bilingual zh/en copy for all Worlds, Challenge Modes, and Unlockable Titles', () => {
    for (const world of WORLDS) {
      expect(CJK_REGEX.test(world.name.zh)).toBe(true);
      expect(world.name.en.trim().length).toBeGreaterThan(0);
      expect(CJK_REGEX.test(world.subtitle.zh)).toBe(true);
      expect(world.subtitle.en.trim().length).toBeGreaterThan(0);
    }

    for (const modeId of CHALLENGE_MODE_ORDER) {
      const mode = CHALLENGE_MODES[modeId];
      expect(CJK_REGEX.test(mode.name.zh)).toBe(true);
      expect(mode.name.zh.length).toBeLessThanOrEqual(8);
      expect(mode.name.zh).not.toMatch(/Arcade|Time Trial|Scenic|Passthrough/i);
      expect(mode.name.en.trim().length).toBeGreaterThan(0);
      expect(CJK_REGEX.test(mode.description.zh)).toBe(true);
      expect(mode.description.en.trim().length).toBeGreaterThan(0);
    }

    const titleIds = new Set<string>();
    for (const title of UNLOCKABLE_TITLES) {
      expect(titleIds.has(title.id)).toBe(false);
      titleIds.add(title.id);
      expect(CJK_REGEX.test(title.zh)).toBe(true);
      expect(title.en.trim().length).toBeGreaterThan(0);
    }
    expect(UNLOCKABLE_TITLES.length).toBeGreaterThanOrEqual(8);
  });
});

describe('Challenge Modes, Score/Combo Math, Leaderboard & Unlockable Titles', () => {
  it('defines distinct gameplay rules for Arcade, Time Trial, Scenic, and MR Cockpit modes', () => {
    expect(CHALLENGE_MODE_ORDER).toEqual(['arcade', 'time_trial', 'scenic', 'mr_cockpit']);

    expect(CHALLENGE_MODES.arcade.speedMultiplier).toBe(1.0);
    expect(CHALLENGE_MODES.arcade.targetsEnabled).toBe(true);
    expect(CHALLENGE_MODES.arcade.forcesMrPassthrough).toBe(false);

    expect(CHALLENGE_MODES.time_trial.speedMultiplier).toBeGreaterThan(1.1);
    expect(CHALLENGE_MODES.time_trial.targetsEnabled).toBe(true);

    expect(CHALLENGE_MODES.scenic.speedMultiplier).toBeLessThan(0.95);
    expect(CHALLENGE_MODES.scenic.targetsEnabled).toBe(false);
    expect(CHALLENGE_MODES.scenic.comboWindowSec).toBe(0);

    expect(CHALLENGE_MODES.mr_cockpit.targetsEnabled).toBe(true);
    expect(CHALLENGE_MODES.mr_cockpit.forcesMrPassthrough).toBe(true);
  });

  it('computes combo multipliers, hit scores, and lap bonuses accurately across edge cases', () => {
    expect(computeComboMultiplier(0, 'arcade')).toBe(1);
    expect(computeComboMultiplier(1, 'arcade')).toBe(1);
    expect(computeComboMultiplier(2, 'arcade')).toBe(2);
    expect(computeComboMultiplier(5, 'arcade')).toBe(3);
    expect(computeComboMultiplier(14, 'arcade')).toBe(8);
    expect(computeComboMultiplier(99, 'arcade')).toBe(8); // capped at x8
    expect(computeComboMultiplier(-5, 'arcade')).toBe(1);
    expect(computeComboMultiplier(Number.NaN, 'arcade')).toBe(1);

    expect(computeComboMultiplier(20, 'time_trial')).toBe(6); // capped at x6
    expect(computeComboMultiplier(20, 'scenic')).toBe(1); // fixed x1 in scenic

    // Hit score scales cleanly with combo and grants +25% Breach Slow-Mo precision bonus
    expect(computeHitScore(150, 4, 'arcade', false)).toBe(450); // 150 * 3
    expect(computeHitScore(150, 4, 'arcade', true)).toBe(563); // round(150 * 3 * 1.25)
    expect(computeHitScore(150, 4, 'scenic', false)).toBe(0); // targets disabled
    expect(computeHitScore(-100, 4, 'arcade', false)).toBe(0);
    expect(computeHitScore(100, 2, 'mr_cockpit', false)).toBe(210); // round(100 * 2 * 1.05)

    // Time trial bonus rewards faster lap times monotonically
    const fastBonus = computeTimeTrialBonus(58, 75);
    const parBonus = computeTimeTrialBonus(75, 75);
    const slowBonus = computeTimeTrialBonus(90, 75);
    expect(fastBonus).toBeGreaterThan(parBonus);
    expect(parBonus).toBeGreaterThan(slowBonus);
    expect(slowBonus).toBeGreaterThanOrEqual(250);
    expect(computeTimeTrialBonus(0, 75)).toBe(0);

    expect(computeLapCompletionBonus('arcade', 70, 75)).toBe(500);
    expect(computeLapCompletionBonus('scenic', 95, 75)).toBe(200);
    expect(computeLapCompletionBonus('mr_cockpit', 72, 75)).toBe(550);
    expect(computeLapCompletionBonus('time_trial', 60, 75)).toBe(fastBonus - 150);
  });

  it('cycles modes, persists leaderboard & titles safely, and recovers from corrupted storage', () => {
    // Works out of the box in Node/Vitest without throwing on missing window.localStorage
    const defaultMgr = createChallengeModeManager();
    expect(defaultMgr.getMode().id).toBe('arcade');
    expect(defaultMgr.listModes().map((m) => m.id)).toEqual(CHALLENGE_MODE_ORDER);

    const cycled: ChallengeModeId[] = [];
    for (let i = 0; i < 4; i++) {
      cycled.push(defaultMgr.cycleMode().id);
    }
    expect(cycled).toEqual(['time_trial', 'scenic', 'mr_cockpit', 'arcade']);

    // Persistent storage round-trip across manager instances
    const storage = new MemoryStorage();
    let clock = 1700000000000;
    const mgrA = createChallengeModeManager({ storage, nowFn: () => (clock += 1000) });
    mgrA.setMode('time_trial');

    const r1 = mgrA.recordRun({
      trackId: 'rainlineCity',
      modeId: 'arcade',
      score: 6200,
      maxCombo: 9,
      lapTimeSec: 73.4,
    });
    expect(r1.isNewRecord).toBe(true);
    expect(r1.unlockedTitle.id).toBe('rainline_ace');

    const r2 = mgrA.recordRun({
      trackId: 'rainlineCity',
      modeId: 'arcade',
      score: 4100,
      maxCombo: 5,
      lapTimeSec: 76.2,
    });
    expect(r2.isNewRecord).toBe(false);

    const r3 = mgrA.recordRun({
      trackId: 'arcaneCastle',
      modeId: 'time_trial',
      score: 8800,
      maxCombo: 11,
      lapTimeSec: 63.1,
    });
    expect(r3.isNewRecord).toBe(true);
    // Completing high-score runs across BOTH realms unlocks Dual-Realm Coaster Master!
    expect(r3.unlockedTitle.id).toBe('dual_realm_master');

    // Reload from same storage in a fresh manager instance
    const mgrB = createChallengeModeManager({ storage });
    expect(mgrB.getMode().id).toBe('time_trial');
    expect(mgrB.getBestScore('rainlineCity', 'arcade')).toBe(6200);
    expect(mgrB.getBestScore('arcaneCastle')).toBe(8800);
    expect(mgrB.getLeaderboard(undefined, 5).map((e) => e.score)).toEqual([8800, 6200, 4100]);
    expect(mgrB.getLeaderboard('rainlineCity', 5).length).toBe(2);

    const unlockedIds = mgrB.getUnlockedTitles().map((t) => t.id);
    expect(unlockedIds).toContain('first_ride');
    expect(unlockedIds).toContain('combo_striker');
    expect(unlockedIds).toContain('rainline_ace');
    expect(unlockedIds).toContain('arcane_archmage');
    expect(unlockedIds).toContain('warp_speedster');
    expect(unlockedIds).toContain('dual_realm_master');

    // Corrupted JSON and throwing storage never crash the manager
    const corrupted = new MemoryStorage();
    corrupted.setItem('neon_coaster_xr_leaderboard_v1', '{not valid json');
    corrupted.setItem('neon_coaster_xr_unlocked_titles_v1', '["broken"]');
    corrupted.setItem('neon_coaster_xr_active_mode_v1', 'invalid_mode');
    const recovered = createChallengeModeManager({ storage: corrupted });
    expect(recovered.getMode().id).toBe('arcade');
    expect(recovered.getLeaderboard()).toEqual([]);
    expect(recovered.getUnlockedTitles()).toEqual([]);

    const throwingStorage: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    const safeMgr = createChallengeModeManager({ storage: throwingStorage });
    const res = safeMgr.recordRun({
      trackId: 'arcaneCastle',
      modeId: 'mr_cockpit',
      score: 12500,
      maxCombo: 19,
      lapTimeSec: 79,
    });
    expect(res.unlockedTitle.id).toBe('overdrive_legend');
    expect(safeMgr.getBestScore('arcaneCastle', 'mr_cockpit')).toBe(12500);
  });

  it('opens the original city deep link and preserves version 1 scores and titles under the new names', () => {
    const deepLink = new URL('neoncoaster://ride?track=nightCity2077&mode=comfort_vignette&lang=en-US');
    // T04 integration closure (B-T04.md): the retired query literal resolves
    // through the single trackIds contract to the canonical route id.
    const route = parseTrackParam(deepLink.search);
    if (!route) throw new Error('Existing city route link is no longer supported');
    expect(route).toBe(RAINLINE_CITY_TRACK_ID);
    expect(getWorldById(route).name).toEqual({ zh: '雨线城', en: 'Rainline City' });

    const oldTitle = { id: 'cyber_netrunner', zh: '夜城骇客王牌', en: 'Night City Netrunner Ace' };
    // The retired title id migrates to the canonical rainline_ace id while the
    // v1 brand-flavoured display strings are remapped to 雨线王牌 / Rainline Ace.
    const newTitle = { id: 'rainline_ace', zh: '雨线王牌', en: 'Rainline Ace' };
    // The pinned v1 storage row still carries the retired literal; the store
    // migrates it to the canonical id on load (detailed in leaderboardMigration.test.ts).
    const saved = {
      trackId: LEGACY_RAINLINE_CITY_TRACK_ID, modeId: 'arcade', score: 6200, maxCombo: 9,
      lapTimeSec: 65.4, achievedAt: 1700000000000, titleZh: oldTitle.zh, titleEn: oldTitle.en,
    };
    const storage = new MemoryStorage();
    const leaderboardKey = 'neon_coaster_xr_leaderboard_v1';
    storage.setItem(leaderboardKey, JSON.stringify([saved]));
    storage.setItem('neon_coaster_xr_unlocked_titles_v1', JSON.stringify([oldTitle]));
    const manager = createChallengeModeManager({ storage });
    const expected = { ...saved, trackId: route, titleZh: newTitle.zh, titleEn: newTitle.en };

    expect(manager.getBestScore(route, 'arcade')).toBe(saved.score);
    expect(manager.getLeaderboard(route)).toEqual([expected]);
    expect(manager.getUnlockedTitles()).toEqual([newTitle]);
    expect(storage.getItem(leaderboardKey)).toBe(JSON.stringify([saved]));

    const next = manager.recordRun({ trackId: route, modeId: 'arcade', score: 6300, maxCombo: 9, lapTimeSec: 66 });
    expect(next.unlockedTitle).toEqual(newTitle);
    const reloaded = createChallengeModeManager({ storage });
    expect(reloaded.getLeaderboard(route)[1]).toEqual(expected);
    expect(reloaded.getUnlockedTitles().filter((t) => t.id === newTitle.id)).toEqual([newTitle]);
    // The legacy title id is never presented after migration.
    expect(reloaded.getUnlockedTitles().some((t) => t.id === oldTitle.id)).toBe(false);
  });

  it('evaluates mode-specific titles accurately', () => {
    expect(
      evaluateTitleForRun({
        trackId: 'arcaneCastle',
        modeId: 'scenic',
        score: 200,
        maxCombo: 0,
        lapTimeSec: 96,
      }).id,
    ).toBe('scenic_dreamer');

    expect(
      evaluateTitleForRun({
        trackId: 'rainlineCity',
        modeId: 'mr_cockpit',
        score: 1500,
        maxCombo: 4,
        lapTimeSec: 78,
      }).id,
    ).toBe('mr_pioneer');
  });
});

describe('Procedural MusicComposer (Rainline City dark synthwave & Arcane Celesta/Choir-Pad)', () => {
  it('computes adaptive BPM and musical intensity across themes, modes, and Breach Slow-Mo', () => {
    expect(CYBER_PROGRESSION.length).toBe(4);
    expect(ARCANE_PROGRESSION.length).toBe(4);
    expect(getThemeScaleFrequencies('cyberpunk').length).toBeGreaterThanOrEqual(8);
    expect(getThemeScaleFrequencies('arcane').length).toBeGreaterThanOrEqual(8);

    const cruise: MusicComposerParams = {
      speedKmh: 95,
      inLift: false,
      boostActive: false,
      breachActive: false,
      combo: 4,
      paused: false,
      modeId: 'arcade',
    };
    const boost: MusicComposerParams = { ...cruise, speedKmh: 175, boostActive: true, combo: 10 };
    const breach: MusicComposerParams = { ...cruise, breachActive: true };
    const scenic: MusicComposerParams = { ...cruise, modeId: 'scenic' };
    const paused: MusicComposerParams = { ...cruise, paused: true };
    const lift: MusicComposerParams = { ...cruise, inLift: true, speedKmh: 45 };

    expect(computeEffectiveBpm('cyberpunk', boost)).toBeGreaterThan(
      computeEffectiveBpm('cyberpunk', cruise),
    );
    expect(computeEffectiveBpm('cyberpunk', breach)).toBeLessThan(
      computeEffectiveBpm('cyberpunk', cruise) * 0.62,
    );
    expect(computeEffectiveBpm('arcane', scenic)).toBeLessThan(
      computeEffectiveBpm('arcane', cruise),
    );
    expect(computeIntensityLevel(paused)).toBe(0);
    expect(computeIntensityLevel(lift)).toBeLessThan(computeIntensityLevel(cruise));
    expect(computeIntensityLevel(boost)).toBeGreaterThan(computeIntensityLevel(cruise));
    expect(computeIntensityLevel(scenic)).toBeLessThanOrEqual(0.42);
  });

  it('drives multi-voice WebAudio graph cleanly for both themes without leaking or closing context', () => {
    let oscCount = 0;
    let filterCount = 0;
    let bufferSrcCount = 0;
    let disconnectedCount = 0;
    let closedCtx = false;

    const makeParam = (initial = 0) => ({
      value: initial,
      setValueAtTime() {},
      setTargetAtTime() {},
      linearRampToValueAtTime() {},
      exponentialRampToValueAtTime() {},
    });

    const makeNode = () => ({
      connect() {},
      disconnect() {
        disconnectedCount++;
      },
    });

    const mockCtx = {
      state: 'running',
      currentTime: 1.0,
      sampleRate: 44100,
      close() {
        closedCtx = true;
        return Promise.resolve();
      },
      createGain() {
        return { ...makeNode(), gain: makeParam(1) };
      },
      createBiquadFilter() {
        filterCount++;
        return {
          ...makeNode(),
          type: 'lowpass',
          frequency: makeParam(1000),
          Q: makeParam(1),
        };
      },
      createDelay() {
        return { ...makeNode(), delayTime: makeParam(0.25) };
      },
      createStereoPanner() {
        return { ...makeNode(), pan: makeParam(0) };
      },
      createBuffer(_channels: number, length: number, sampleRate: number) {
        const data = new Float32Array(length);
        return {
          length,
          sampleRate,
          getChannelData: () => data,
        };
      },
      createBufferSource() {
        bufferSrcCount++;
        return {
          ...makeNode(),
          buffer: null,
          start() {},
          stop() {},
        };
      },
      createOscillator() {
        oscCount++;
        return {
          ...makeNode(),
          type: 'sine',
          frequency: makeParam(440),
          start() {},
          stop() {},
        };
      },
    };

    const mockDest = makeNode();
    const composer = createMusicComposer(
      mockCtx as unknown as AudioContext,
      mockDest as unknown as AudioNode,
    );

    const hotCyber: MusicComposerParams = {
      speedKmh: 150,
      inLift: false,
      boostActive: true,
      breachActive: false,
      combo: 8,
      paused: false,
      modeId: 'arcade',
    };

    // Advance 2 seconds of Cyberpunk Dark-Synthwave
    for (let i = 0; i < 40; i++) {
      mockCtx.currentTime += 0.05;
      composer.update(0.05, hotCyber);
    }
    const cyberOscs = oscCount;
    expect(cyberOscs).toBeGreaterThan(20);
    expect(bufferSrcCount).toBeGreaterThan(0); // snare + hi-hat noise triggered

    // Switch to Arcane Castle Celesta + Choir-Pad and advance 2 seconds
    composer.setTheme('arcane');
    const beforeArcaneOscs = oscCount;
    const beforeArcaneFilters = filterCount;
    for (let i = 0; i < 40; i++) {
      mockCtx.currentTime += 0.05;
      composer.update(0.05, { ...hotCyber, modeId: 'arcade' });
    }
    expect(oscCount - beforeArcaneOscs).toBeGreaterThan(15);
    expect(filterCount - beforeArcaneFilters).toBeGreaterThan(5); // dual-formant choir + harp filters

    // Pausing stops scheduling new voices
    const beforePauseOscs = oscCount;
    for (let i = 0; i < 10; i++) {
      mockCtx.currentTime += 0.05;
      composer.update(0.05, { ...hotCyber, paused: true });
    }
    expect(oscCount).toBe(beforePauseOscs);

    // Dispose disconnects internal bus nodes and never closes the caller's AudioContext
    composer.dispose();
    expect(disconnectedCount).toBeGreaterThan(0);
    expect(closedCtx).toBe(false);

    // Updating after dispose is a safe no-op
    const afterDisposeOscs = oscCount;
    composer.update(0.05, hotCyber);
    expect(oscCount).toBe(afterDisposeOscs);
  });
});
