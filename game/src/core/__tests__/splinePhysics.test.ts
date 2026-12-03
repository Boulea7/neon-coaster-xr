import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getDictionary, resolveInitialLocale } from '../i18n.ts';
import { CoasterSplinePhysics } from '../splinePhysics.ts';
import type { TrackPhysicsConfig, TrackWaypoint } from '../worldTypes.ts';

const SAMPLE_WAYPOINTS: TrackWaypoint[] = [
  { pos: [0, 8, 0], zone: 'station' },
  { pos: [0, 32, -80], zone: 'lift' },
  { pos: [0, 72, -160], zone: 'lift' },
  { pos: [20, 68, -220], zone: 'drop' },
  { pos: [40, 12, -280], zone: 'drop' },
  { pos: [110, 16, -260], zone: 'boost' },
  { pos: [130, 34, -140], zone: 'corkscrew' },
  { pos: [70, 20, -40], zone: 'scenic' },
];

const SAMPLE_PHYSICS: TrackPhysicsConfig = {
  minSpeed: 10,
  maxSpeed: 56,
  liftSpeed: 13,
  gravity: 9.81,
  drag: 0.0012,
  corkscrews: [{ uStart: 0.65, uEnd: 0.78, turns: 1 }],
};

describe('CoasterSplinePhysics', () => {
  it('samples orthonormal right-handed frames smoothly across the entire closed loop', () => {
    const physics = new CoasterSplinePhysics(SAMPLE_WAYPOINTS, SAMPLE_PHYSICS);
    expect(physics.totalLength).toBeGreaterThan(400);

    const basis = new THREE.Matrix4();
    const negT = new THREE.Vector3();

    for (let i = 0; i < 120; i++) {
      const f = physics.sampleFrame(i / 120);
      expect(Number.isFinite(f.position.x)).toBe(true);
      expect(Number.isFinite(f.position.y)).toBe(true);
      expect(Number.isFinite(f.position.z)).toBe(true);
      expect(f.tangent.length()).toBeCloseTo(1, 4);
      expect(f.normal.length()).toBeCloseTo(1, 4);
      expect(f.binormal.length()).toBeCloseTo(1, 4);
      expect(Math.abs(f.tangent.dot(f.normal))).toBeLessThan(1e-4);
      expect(Math.abs(f.tangent.dot(f.binormal))).toBeLessThan(1e-4);
      expect(Math.abs(f.normal.dot(f.binormal))).toBeLessThan(1e-4);

      negT.copy(f.tangent).negate();
      basis.makeBasis(f.binormal, f.normal, negT);
      expect(basis.determinant()).toBeCloseTo(1, 4);
    }

    // Closed-loop continuity between u=0 and u=1
    const start = physics.sampleFrame(0);
    const wrap = physics.sampleFrame(1);
    expect(start.position.distanceTo(wrap.position)).toBeLessThan(1e-4);
  });

  it('accelerates down steep drops via gravity energy conservation and responds to boost impulses', () => {
    const physics = new CoasterSplinePhysics(SAMPLE_WAYPOINTS, SAMPLE_PHYSICS);
    let maxValleySpeed = 0;
    let sawLift = false;

    for (let step = 0; step < 3000; step++) {
      physics.step(1 / 60);
      if (physics.inLift) {
        sawLift = true;
      }
      if (physics.speedMps > maxValleySpeed) {
        maxValleySpeed = physics.speedMps;
      }
    }

    expect(sawLift).toBe(true);
    expect(maxValleySpeed).toBeGreaterThan(SAMPLE_PHYSICS.liftSpeed + 12);

    const beforeBoost = physics.speedMps;
    physics.applyBoost(16, 2.5);
    for (let i = 0; i < 30; i++) {
      physics.step(1 / 60);
    }
    expect(physics.boostTimer).toBeGreaterThan(0);
    expect(physics.speedMps).toBeGreaterThanOrEqual(beforeBoost);
  });

  it('applies full 360-degree corkscrew roll progression cleanly', () => {
    const physics = new CoasterSplinePhysics(SAMPLE_WAYPOINTS, SAMPLE_PHYSICS);
    const entry = physics.sampleFrame(0.64);
    const mid = physics.sampleFrame(0.715);
    const exit = physics.sampleFrame(0.79);

    expect(mid.zone).toBe('corkscrew');
    // Halfway through a 1-turn corkscrew the car is inverted relative to entry.
    expect(mid.normal.dot(entry.normal)).toBeLessThan(-0.3);
    // Exiting the 360-degree roll returns upright orientation smoothly.
    expect(exit.normal.y).toBeGreaterThan(0.35);
  });

  it('completes laps and wraps u back to [0, 1)', () => {
    const physics = new CoasterSplinePhysics(SAMPLE_WAYPOINTS, SAMPLE_PHYSICS);
    let completed = false;
    for (let i = 0; i < 6000; i++) {
      if (physics.step(1 / 60)) {
        completed = true;
        break;
      }
    }
    expect(completed).toBe(true);
    expect(physics.lap).toBe(2);
    expect(physics.u).toBeGreaterThanOrEqual(0);
    expect(physics.u).toBeLessThan(1);
  });
});

describe('i18n', () => {
  it('defaults to Simplified Chinese and switches cleanly to English', () => {
    expect(resolveInitialLocale('')).toBe('zh-CN');
    expect(resolveInitialLocale('?lang=en')).toBe('en-US');
    expect(resolveInitialLocale('?lang=zh-CN')).toBe('zh-CN');

    const zh = getDictionary('zh-CN');
    const en = getDictionary('en-US');
    expect(zh.trackNames.nightCity2077).toBe('雨线城');
    expect(zh.trackShort.nightCity2077).toBe('雨线城');
    expect(zh.trackNames.arcaneCastle).toContain('魔导');
    expect(en.trackNames.nightCity2077).toBe('Rainline City');
    expect(en.trackShort.nightCity2077).toBe('Rainline City');
    expect(en.trackNames.arcaneCastle).toContain('Arcane');
  });
});
