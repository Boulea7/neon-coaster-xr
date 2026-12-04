import * as THREE from 'three';
import type { WorldMountContext } from '../core/worldTypes.ts';

/**
 * T17 art-density pass for the two legacy routes.
 *
 * Both layers are fully instanced (one draw call per part regardless of count)
 * so they add rhythmic track-side light detail without threatening the
 * <260 draw-call stereo budget asserted in worlds.test.ts. They are original
 * procedural geometry with no external assets.
 */

export interface TracksideLightsHandle {
  readonly group: THREE.Group;
  dispose(): void;
}

/**
 * Rainline City: alternating cyan/magenta neon pylon lamps along the whole
 * loop, mounted just outside the track gauge on the parallel-transport frames.
 */
export function mountRainlineNeonPylons(ctx: WorldMountContext, count = 44): TracksideLightsHandle {
  const group = new THREE.Group();
  group.name = 'Rainline trackside neon pylons';
  const disposables: Array<{ dispose(): void }> = [];

  const postGeo = new THREE.CylinderGeometry(0.08, 0.15, 5.4, 6);
  postGeo.translate(0, 2.7, 0);
  const postMat = new THREE.MeshStandardMaterial({
    color: 0x182033,
    metalness: 0.82,
    roughness: 0.34,
    emissive: 0x0a1428,
    emissiveIntensity: 0.5,
  });
  const lampGeo = new THREE.SphereGeometry(0.3, 10, 8);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  disposables.push(postGeo, postMat, lampGeo, lampMat);

  const posts = new THREE.InstancedMesh(postGeo, postMat, count);
  const lamps = new THREE.InstancedMesh(lampGeo, lampMat, count);
  posts.frustumCulled = false;
  lamps.frustumCulled = false;

  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3(1, 1, 1);
  const pos = new THREE.Vector3();
  const color = new THREE.Color();
  const cyan = new THREE.Color(0x00f5ff);
  const magenta = new THREE.Color(0xff2a85);
  const amber = new THREE.Color(0xffb703);

  for (let i = 0; i < count; i++) {
    const u = (i / count + 0.006) % 1;
    const frame = ctx.sampleFrame(u);
    const side = i % 2 === 0 ? 1 : -1;
    pos.copy(frame.position).addScaledVector(frame.binormal, side * 5.1);
    quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, 0);
    matrix.compose(pos, quat, scale);
    posts.setMatrixAt(i, matrix);

    const lampPos = pos.clone();
    lampPos.y += 5.5;
    matrix.compose(lampPos, quat, scale);
    lamps.setMatrixAt(i, matrix);
    color.copy(i % 3 === 0 ? amber : i % 2 === 0 ? cyan : magenta);
    lamps.setColorAt(i, color);
  }
  posts.instanceMatrix.needsUpdate = true;
  lamps.instanceMatrix.needsUpdate = true;
  if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true;

  group.add(posts, lamps);
  return {
    group,
    dispose() {
      posts.dispose();
      lamps.dispose();
      for (const resource of disposables) resource.dispose();
      group.removeFromParent();
    },
  };
}

/**
 * Arcane Castle: warm golden lantern posts with a small cone roof along the
 * loop, giving the viaduct and station a candle-lit rhythm.
 */
export function mountArcaneLanternPosts(ctx: WorldMountContext, count = 36): TracksideLightsHandle {
  const group = new THREE.Group();
  group.name = 'Arcane trackside lantern posts';
  const disposables: Array<{ dispose(): void }> = [];

  const postGeo = new THREE.CylinderGeometry(0.07, 0.12, 4.2, 7);
  postGeo.translate(0, 2.1, 0);
  const postMat = new THREE.MeshStandardMaterial({
    color: 0x2c2a38,
    metalness: 0.55,
    roughness: 0.5,
    emissive: 0x1a1206,
    emissiveIntensity: 0.4,
  });
  const lanternGeo = new THREE.BoxGeometry(0.42, 0.56, 0.42);
  const lanternMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const roofGeo = new THREE.ConeGeometry(0.42, 0.4, 4);
  roofGeo.translate(0, 0.2, 0);
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x241d33, metalness: 0.4, roughness: 0.55 });
  disposables.push(postGeo, postMat, lanternGeo, lanternMat, roofGeo, roofMat);

  const posts = new THREE.InstancedMesh(postGeo, postMat, count);
  const lanterns = new THREE.InstancedMesh(lanternGeo, lanternMat, count);
  const roofs = new THREE.InstancedMesh(roofGeo, roofMat, count);
  for (const inst of [posts, lanterns, roofs]) inst.frustumCulled = false;

  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3(1, 1, 1);
  const pos = new THREE.Vector3();
  const color = new THREE.Color();
  const gold = new THREE.Color(0xffd670);
  const warm = new THREE.Color(0xffb347);
  const violet = new THREE.Color(0xd8a8ff);

  for (let i = 0; i < count; i++) {
    const u = (i / count + 0.01) % 1;
    const frame = ctx.sampleFrame(u);
    const side = i % 2 === 0 ? 1 : -1;
    pos.copy(frame.position).addScaledVector(frame.binormal, side * 4.6);
    quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, 0);
    matrix.compose(pos, quat, scale);
    posts.setMatrixAt(i, matrix);

    const lanternPos = pos.clone();
    lanternPos.y += 4.4;
    matrix.compose(lanternPos, quat, scale);
    lanterns.setMatrixAt(i, matrix);
    color.copy(i % 7 === 0 ? violet : i % 2 === 0 ? gold : warm);
    lanterns.setColorAt(i, color);

    const roofPos = lanternPos.clone();
    roofPos.y += 0.46;
    matrix.compose(roofPos, quat, scale);
    roofs.setMatrixAt(i, matrix);
  }
  for (const inst of [posts, lanterns, roofs]) inst.instanceMatrix.needsUpdate = true;
  if (lanterns.instanceColor) lanterns.instanceColor.needsUpdate = true;

  group.add(posts, lanterns, roofs);
  return {
    group,
    dispose() {
      posts.dispose();
      lanterns.dispose();
      roofs.dispose();
      for (const resource of disposables) resource.dispose();
      group.removeFromParent();
    },
  };
}
