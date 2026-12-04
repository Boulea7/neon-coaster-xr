import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CoasterSplinePhysics } from '../core/splinePhysics.ts';
import { rainlineCityWorld } from './rainlineCity.ts';
import {
  MILK_FROG_COPY,
  MILK_FROG_TARGET_ID,
  MILK_FROG_U,
  milkFrogCopy,
  mountMilkFrog,
} from './rainlineFrog.ts';

function createFrogHandle() {
  const physics = new CoasterSplinePhysics(rainlineCityWorld.waypoints, rainlineCityWorld.physics);
  const ctx = {
    sampleFrame: (u: number) => physics.sampleFrame(u),
    trackLength: physics.totalLength,
    mrMode: false,
  };
  return { physics, handle: mountMilkFrog(ctx) };
}

function countMeshes(root: THREE.Object3D): number {
  let count = 0;
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) count += 1;
  });
  return count;
}

describe('T18 original Milk Frog (奶蛙) easter egg', () => {
  it('ships complete bilingual original copy', () => {
    expect(MILK_FROG_COPY['zh-CN'].name).toBe('奶蛙');
    expect(MILK_FROG_COPY['en-US'].name).toBe('Milk Frog');
    for (const locale of ['zh-CN', 'en-US'] as const) {
      const copy = milkFrogCopy(locale);
      expect(copy.name.length).toBeGreaterThan(0);
      expect(copy.stall.length).toBeGreaterThan(0);
      expect(copy.greeting).toContain('500');
    }
    // Unknown locales fall back to Chinese (the project's primary locale).
    expect(milkFrogCopy('fr-FR').name).toBe('奶蛙');
  });

  it('builds an original multi-part mascot as a lean trackside target', () => {
    const { handle } = createFrogHandle();
    try {
      expect(handle.group.name).toContain('Milk Frog');
      expect(countMeshes(handle.group)).toBeGreaterThanOrEqual(15);
      // The frog stall stays cheap enough for the 90fps stereo draw-call budget.
      expect(countMeshes(handle.group)).toBeLessThan(45);

      const target = handle.target;
      expect(target.id).toBe(MILK_FROG_TARGET_ID);
      expect(target.u).toBe(MILK_FROG_U);
      expect(target.kind).toBe('drone');
      expect(target.hitRadius).toBeGreaterThanOrEqual(2);
      expect(target.points).toBe(500);
      expect(target.alive).toBe(true);

      const worldPos = target.getWorldPosition(new THREE.Vector3());
      expect(Number.isFinite(worldPos.x)).toBe(true);
      expect(Number.isFinite(worldPos.y)).toBe(true);
      expect(Number.isFinite(worldPos.z)).toBe(true);
    } finally {
      handle.dispose();
    }
  });

  it('awards exactly one hit, keeps the mascot visible for its hop, and resets per lap', () => {
    const { handle } = createFrogHandle();
    const parent = new THREE.Group();
    parent.add(handle.group);
    try {
      const outcome = handle.hit();
      expect(outcome).toMatchObject({
        id: MILK_FROG_TARGET_ID,
        kind: 'drone',
        points: 500,
        boostImpulse: 0,
        isBoostGate: false,
      });
      expect(handle.target.alive).toBe(false);
      expect(handle.discovered).toBe(true);
      // A second shot on the same frog in the same lap scores nothing.
      expect(handle.hit()).toBeNull();
      // Unlike destructible targets the frog mascot remains on its stall.
      expect(handle.group.visible).toBe(true);

      // Drive the full hop celebration; no NaN or exceptions.
      for (let i = 0; i < 90; i++) {
        expect(() => handle.update(1 / 60, i / 60)).not.toThrow();
      }
      const pos = handle.target.getWorldPosition(new THREE.Vector3());
      expect([pos.x, pos.y, pos.z].every(Number.isFinite)).toBe(true);

      handle.reset();
      expect(handle.target.alive).toBe(true);
      expect(handle.discovered).toBe(false);
      expect(handle.group.visible).toBe(true);
      expect(handle.hit()).not.toBeNull();
    } finally {
      handle.dispose();
      expect(handle.group.parent).toBeNull();
    }
  });
});
