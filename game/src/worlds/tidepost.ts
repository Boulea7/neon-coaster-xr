import * as THREE from 'three';
import type { WorldMountContext, WorldTrackPlugin } from '../core/worldTypes.ts';
import { buildRollerCoasterTrack } from './shared/trackGeometry.ts';
import { mountTidepostCoast } from './tidepostCoast.ts';
import { mountCoasterGeology } from './coasterGeology.ts';
import { mountTidepostHarbor } from './tidepostHarbor.ts';
import { mountTidepostMail } from './tidepostMail.ts';
import { mountTidepostDispatch } from './tidepostDispatch.ts';
import { tidepostPhysics, tidepostWaypoints } from './tidepostRoute.ts';

export const tidepostWorld: WorldTrackPlugin = {
  id: 'tidepost', theme: 'maritime',
  name: { zh: '潮汐邮路', en: 'Tidepost Run' },
  subtitle: { zh: '归帆港、砂岩海峡与蓝潮洞', en: 'Harbour Light, Sandstone Strait and the Blue Grotto' },
  accentColor: 0xe6ae67, secondaryColor: 0x497f88, targetLapSeconds: 39,
  waypoints: tidepostWaypoints, physics: tidepostPhysics,
  mount(ctx: WorldMountContext) {
    const worldRoot = new THREE.Group();
    worldRoot.name = 'Tidepost';
    const skylight = new THREE.HemisphereLight(0xd8f0f4, 0xc39775, 1.45);
    const sun = new THREE.DirectionalLight(0xffdaab, 2.15);
    sun.position.set(-.58, .4, -.7);
    const waterBounce = new THREE.DirectionalLight(0x90e1e8, .4);
    waterBounce.position.set(.65, .12, .47);
    worldRoot.add(skylight, sun, waterBounce);
    const coast = mountTidepostCoast(worldRoot, ctx);
    const geology = mountCoasterGeology(worldRoot, ctx);
    const harbor = mountTidepostHarbor(worldRoot, ctx);
    const mail = mountTidepostMail(worldRoot, harbor.cockpitRoot, ctx);
    const dispatch = mountTidepostDispatch(worldRoot, harbor.cockpitRoot, ctx, harbor.materials, mail.stampFaces);
    const targets = [...mail.targets, dispatch.target];
    const steel = new THREE.MeshStandardMaterial({ color: 0xd0c5ad, metalness: .42, roughness: .4 });
    const girder = new THREE.MeshStandardMaterial({ color: 0x28646b, roughness: .56, metalness: .25 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x76503b, roughness: .83 });
    const pier = new THREE.MeshStandardMaterial({ color: 0x6f7774, roughness: .86 });
    const rails = buildRollerCoasterTrack(ctx, {
      segments: 420, gauge: 1.25, railRadius: .071, spineRadius: .115, spineDrop: .44,
      tieSpacing: 1.6, pylonSpacing: 14, groundY: -.5,
      railMaterial: steel, spineMaterial: girder, tieMaterial: wood, pylonMaterial: pier,
    });
    worldRoot.add(rails.trackGroup, rails.supportsGroup);
    coast.bakeForeshore();
    const motion = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : null;
    function setMrMode(enabled: boolean): void {
      coast.setMrMode(enabled);
      geology.setMrMode(enabled);
      harbor.setMrMode(enabled);
      rails.supportsGroup.visible = !enabled;
    }
    setMrMode(ctx.mrMode);
    return {
      worldRoot, cockpitRoot: harbor.cockpitRoot, hudAnchor: harbor.hudAnchor, muzzleAnchors: harbor.muzzleAnchors,
      environment: { backgroundColor: 0xd0dce0, fogColor: 0xbfcbcb, fogDensity: .0036 },
      getTargets: () => targets,
      update(dt, _elapsed, ride) {
        const reduced = motion?.matches ?? false;
        coast.update(dt, ride.u, reduced);
        geology.update(dt, ride.u, reduced);
        harbor.update(dt, ride.u, reduced);
        mail.update(dt, ride.u, reduced, ride.targetsEnabled !== false);
        dispatch.update(dt, ride.u, reduced, ride.targetsEnabled !== false);
        const inside = THREE.MathUtils.smoothstep(ride.u, .66, .70) * (1 - THREE.MathUtils.smoothstep(ride.u, .855, .885));
        skylight.intensity = 1.45 - .60 * inside;
        sun.intensity = 2.15 - 1.76 * inside;
        waterBounce.intensity = .4 + .38 * inside;
      },
      onTargetHit(id) {
        if (id === dispatch.target.id) {
          const handoff = dispatch.handOff();
          if (handoff) mail.printReceipt();
          return handoff;
        }
        const outcome = mail.hit(id);
        if (outcome) dispatch.setStamps(mail.targets);
        return outcome;
      },
      spawnShotEffect() { /* The engine draws the mail scanner beam from the carriage. */ },
      setMrMode,
      resetForLap() { mail.reset(); dispatch.reset(); },
      dispose() {
        dispatch.dispose(); mail.dispose(); coast.dispose(); geology.dispose(); harbor.dispose();
        rails.trackGroup.traverse((obj) => { if (obj instanceof THREE.InstancedMesh) obj.dispose(); });
        rails.supportsGroup.traverse((obj) => { if (obj instanceof THREE.InstancedMesh) obj.dispose(); });
        for (const resource of [...rails.disposables, steel, girder, wood, pier, sun, waterBounce, skylight]) resource.dispose();
        worldRoot.clear();
      },
    };
  },
};
