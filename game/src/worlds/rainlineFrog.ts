import * as THREE from 'three';
import type { HitOutcome, InteractiveTarget, WorldMountContext } from '../core/worldTypes.ts';

/**
 * Rainline City original easter-egg character: the Milk Frog (奶蛙 / Milk Frog).
 *
 * Design note (T18, C2): this is an original procedural mascot built entirely
 * from Three.js primitives plus an original canvas-drawn sign — a plump
 * milk-cream frog with a mint-green cap, rosy cheeks and a milk-bottle stall.
 * It deliberately does not reproduce any existing internet-meme or commercial
 * character's distinctive silhouette, colours or artwork. No external assets are
 * used, so there is no third-party licence surface.
 *
 * The frog is a trackside bonus target on the opening station straight
 * (u ≈ 0.022). Shooting it triggers a happy hop and a milk/mint particle burst
 * through the world FX pool; it stays on its stall as a landmark and resets
 * with the lap. The target reuses the existing `drone` hit kind so the engine's
 * scoring/combo/audio pipeline needs no cross-zone change; a dedicated
 * `frog` kind + DOM toast is proposed to C/B in docs/iterate/contracts/D-T18.md.
 */

export const MILK_FROG_TARGET_ID = 'rainline_milk_frog';
export const MILK_FROG_U = 0.022;
export const MILK_FROG_POINTS = 500;
export const MILK_FROG_BREACH = 0.3;
const HOP_DURATION = 1.15;

/** Bilingual copy used by the in-world sign and available for C's i18n merge. */
export const MILK_FROG_COPY = {
  'zh-CN': {
    name: '奶蛙',
    stall: '奶蛙补给站',
    signSub: '奶香补给 · 打中有礼',
    greeting: '呱！奶蛙补给 +500',
  },
  'en-US': {
    name: 'Milk Frog',
    stall: 'Milk Frog Stop',
    signSub: 'MILK BONUS · HIT FOR A TREAT',
    greeting: 'Ribbit! Milk Frog bonus +500',
  },
} as const;

export type MilkFrogLocale = keyof typeof MILK_FROG_COPY;

export function milkFrogCopy(locale: string): (typeof MILK_FROG_COPY)[MilkFrogLocale] {
  return locale === 'en-US' ? MILK_FROG_COPY['en-US'] : MILK_FROG_COPY['zh-CN'];
}

function createFrogSignTexture(): THREE.CanvasTexture | undefined {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return undefined;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const pen = canvas.getContext('2d');
  if (!pen) return undefined;

  // Neon-edged milk-stall sign board.
  const grad = pen.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#0b2b33');
  grad.addColorStop(1, '#10202e');
  pen.fillStyle = grad;
  pen.fillRect(0, 0, 512, 256);
  pen.strokeStyle = '#7ff0c4';
  pen.lineWidth = 10;
  pen.strokeRect(10, 10, 492, 236);
  pen.strokeStyle = '#00f5ff';
  pen.lineWidth = 3;
  pen.strokeRect(26, 26, 460, 204);

  // Original vector frog-face emblem (two eye bumps + smile).
  pen.fillStyle = '#8fd6a8';
  pen.beginPath();
  pen.arc(78, 92, 34, 0, Math.PI * 2);
  pen.arc(132, 92, 34, 0, Math.PI * 2);
  pen.fill();
  pen.fillStyle = '#f7f3e3';
  pen.beginPath();
  pen.arc(78, 86, 17, 0, Math.PI * 2);
  pen.arc(132, 86, 17, 0, Math.PI * 2);
  pen.fill();
  pen.fillStyle = '#10202e';
  pen.beginPath();
  pen.arc(80, 88, 8, 0, Math.PI * 2);
  pen.arc(130, 88, 8, 0, Math.PI * 2);
  pen.fill();
  pen.strokeStyle = '#f7f3e3';
  pen.lineWidth = 6;
  pen.lineCap = 'round';
  pen.beginPath();
  pen.arc(105, 128, 26, 0.15 * Math.PI, 0.85 * Math.PI);
  pen.stroke();
  pen.fillStyle = '#ff9eb5';
  pen.beginPath();
  pen.arc(58, 122, 8, 0, Math.PI * 2);
  pen.arc(152, 122, 8, 0, Math.PI * 2);
  pen.fill();

  // Bilingual name + tagline (both languages baked into the world texture,
  // matching the project's in-world canvas signage convention).
  pen.textAlign = 'left';
  pen.shadowColor = '#7ff0c4';
  pen.shadowBlur = 18;
  pen.fillStyle = '#ffffff';
  pen.font = 'bold 84px "PingFang SC", "Hiragino Sans", "Noto Sans CJK SC", sans-serif';
  pen.fillText('奶蛙', 196, 118);
  pen.shadowBlur = 8;
  pen.fillStyle = '#7ff0c4';
  pen.font = 'bold 40px monospace';
  pen.fillText('MILK FROG', 198, 168);
  pen.shadowBlur = 0;
  pen.fillStyle = '#cfeee6';
  pen.font = 'bold 24px "PingFang SC", "Hiragino Sans", sans-serif';
  pen.fillText('奶蛙补给站', 200, 214);
  pen.fillStyle = '#00f5ff';
  pen.font = 'bold 20px monospace';
  pen.fillText('MILK FROG STOP', 360, 214);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export interface MilkFrogHandle {
  readonly target: InteractiveTarget;
  readonly group: THREE.Group;
  /** True after the rider has hit the frog at least once this lap. */
  readonly discovered: boolean;
  hit(): HitOutcome | null;
  update(dt: number, elapsed: number): void;
  reset(): void;
  dispose(): void;
}

/**
 * Builds the Milk Frog stall beside the Rainline City track. The returned
 * target is pushed into the world's target list; the world's onTargetHit
 * special-cases `MILK_FROG_TARGET_ID` and forwards to `hit()`.
 */
export function mountMilkFrog(ctx: WorldMountContext, options?: { u?: number; side?: 1 | -1 }): MilkFrogHandle {
  const u = options?.u ?? MILK_FROG_U;
  const side: 1 | -1 = options?.side ?? 1;
  const disposables: Array<{ dispose(): void }> = [];

  const motionQuery = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : null;

  const group = new THREE.Group();
  group.name = 'Rainline Milk Frog | original Naiwa easter egg';

  const frame = ctx.sampleFrame(u);
  group.position
    .copy(frame.position)
    .addScaledVector(frame.binormal, side * 6.6);
  // Face the oncoming train (the approach a few hundredths of a u earlier).
  const approach = ctx.sampleFrame(Math.max(0, u - 0.02)).position;
  group.lookAt(approach.x, group.position.y + 0.6, approach.z);

  // ---- Materials (shared where possible to keep draw calls lean) ----------
  const milkMat = new THREE.MeshStandardMaterial({ color: 0xf7f3e3, roughness: 0.62, metalness: 0.02 });
  const milkShadeMat = new THREE.MeshStandardMaterial({ color: 0xe9e2cc, roughness: 0.7, metalness: 0.02 });
  const mintMat = new THREE.MeshStandardMaterial({ color: 0x8fd6a8, roughness: 0.55, metalness: 0.03 });
  const mintDarkMat = new THREE.MeshStandardMaterial({ color: 0x57b585, roughness: 0.6 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x10202e, roughness: 0.4, metalness: 0.2 });
  const cheekMat = new THREE.MeshStandardMaterial({ color: 0xff9eb5, roughness: 0.7 });
  const crateMat = new THREE.MeshStandardMaterial({ color: 0xdff1ea, roughness: 0.66, metalness: 0.05 });
  const crateTrimMat = new THREE.MeshStandardMaterial({ color: 0x2b6f74, roughness: 0.5, metalness: 0.35 });
  const padMat = new THREE.MeshStandardMaterial({ color: 0x16222e, roughness: 0.42, metalness: 0.7 });
  const neonMat = new THREE.MeshBasicMaterial({ color: 0x7ff0c4 });
  const cyanNeonMat = new THREE.MeshBasicMaterial({ color: 0x00f5ff });
  const bottleMat = new THREE.MeshStandardMaterial({ color: 0xfdfaf0, roughness: 0.35, metalness: 0.02 });
  const capMat = new THREE.MeshStandardMaterial({ color: 0x2f7fd0, roughness: 0.4, metalness: 0.2 });
  disposables.push(
    milkMat, milkShadeMat, mintMat, mintDarkMat, darkMat, cheekMat,
    crateMat, crateTrimMat, padMat, neonMat, cyanNeonMat, bottleMat, capMat,
  );

  const addMesh = (geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D = group): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    parent.add(mesh);
    disposables.push(geometry);
    return mesh;
  };

  // ---- Floating neon pad ---------------------------------------------------
  const pad = addMesh(new THREE.CylinderGeometry(2.7, 2.95, 0.26, 28), padMat);
  pad.position.y = -0.13;
  const padRing = addMesh(new THREE.TorusGeometry(2.72, 0.07, 8, 48), neonMat);
  padRing.rotation.x = Math.PI / 2;
  padRing.position.y = 0.02;
  const padRingInner = addMesh(new THREE.TorusGeometry(2.1, 0.035, 6, 40), cyanNeonMat);
  padRingInner.rotation.x = Math.PI / 2;
  padRingInner.position.y = 0.03;

  // ---- Stacked milk crates (the stall counter) ----------------------------
  const crateGeo = new THREE.BoxGeometry(1.62, 0.72, 1.18);
  const crate1 = addMesh(crateGeo, crateMat);
  crate1.position.set(0, 0.36, 0);
  const crate2 = addMesh(crateGeo, crateMat);
  crate2.position.set(0.06, 1.08, -0.04);
  crate2.rotation.y = 0.08;
  // Crate trim bands (shared geometry, two meshes).
  const trimGeo = new THREE.BoxGeometry(1.66, 0.1, 1.22);
  const trim1 = addMesh(trimGeo, crateTrimMat);
  trim1.position.set(0, 0.62, 0);
  const trim2 = addMesh(trimGeo, crateTrimMat);
  trim2.position.set(0.06, 1.34, -0.04);
  trim2.rotation.y = 0.08;

  // ---- Sign post + bilingual canvas board ---------------------------------
  const post = addMesh(new THREE.CylinderGeometry(0.07, 0.1, 2.5, 8), crateTrimMat);
  post.position.set(-1.55, 1.25, -0.35);
  const board = addMesh(new THREE.BoxGeometry(2.5, 1.25, 0.12), crateTrimMat);
  board.position.set(-1.55, 2.55, -0.35);
  const signTexture = createFrogSignTexture();
  const signFaceMat = new THREE.MeshStandardMaterial({
    color: signTexture ? 0xffffff : 0x0b2b33,
    map: signTexture ?? null,
    roughness: 0.82,
    emissive: 0x123c3a,
    emissiveIntensity: 0.35,
  });
  disposables.push(signFaceMat);
  if (signTexture) disposables.push(signTexture);
  const signFace = addMesh(new THREE.PlaneGeometry(2.34, 1.12), signFaceMat);
  signFace.position.set(-1.55, 2.55, -0.285);

  // ---- Giant milk bottle prop on the crate stack --------------------------
  const bottleBody = addMesh(new THREE.CylinderGeometry(0.2, 0.24, 0.62, 14), bottleMat);
  bottleBody.position.set(0.62, 1.78, 0.18);
  const bottleNeck = addMesh(new THREE.CylinderGeometry(0.09, 0.12, 0.26, 12), bottleMat);
  bottleNeck.position.set(0.62, 2.2, 0.18);
  const bottleCap = addMesh(new THREE.CylinderGeometry(0.11, 0.11, 0.12, 12), capMat);
  bottleCap.position.set(0.62, 2.39, 0.18);
  const bottleLabel = addMesh(new THREE.CylinderGeometry(0.245, 0.245, 0.22, 14, 1, true), mintMat);
  bottleLabel.position.set(0.62, 1.78, 0.18);

  // ---- The Milk Frog mascot (rig origin sits on the top crate) -----------
  const frogRig = new THREE.Group();
  frogRig.name = 'Rainline Milk Frog | mascot rig';
  frogRig.position.set(-0.18, 1.44, 0.12);
  group.add(frogRig);

  const body = addMesh(new THREE.SphereGeometry(0.62, 22, 16), milkMat, frogRig);
  body.position.set(0, 0.52, 0);
  body.scale.set(1.06, 0.94, 0.98);

  const belly = addMesh(new THREE.SphereGeometry(0.44, 18, 14), milkShadeMat, frogRig);
  belly.position.set(0, 0.42, 0.34);
  belly.scale.set(1.02, 0.92, 0.52);

  const head = addMesh(new THREE.SphereGeometry(0.54, 22, 16), mintMat, frogRig);
  head.position.set(0, 0.92, 0.06);
  head.scale.set(1.12, 0.86, 1.02);

  // Eye groups (for blink scaling).
  const eyeGroups: THREE.Group[] = [];
  const pupilMeshes: THREE.Mesh[] = [];
  for (const eyeSide of [-1, 1] as const) {
    const eye = new THREE.Group();
    eye.position.set(eyeSide * 0.3, 1.28, 0.2);
    frogRig.add(eye);
    const bump = addMesh(new THREE.SphereGeometry(0.2, 14, 12), milkMat, eye);
    bump.scale.set(1, 1.05, 0.9);
    const pupil = addMesh(new THREE.SphereGeometry(0.095, 12, 10), darkMat, eye);
    pupil.position.set(0, 0.01, 0.15);
    pupilMeshes.push(pupil);
    const glint = addMesh(new THREE.SphereGeometry(0.032, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), eye);
    glint.position.set(eyeSide * 0.03, 0.05, 0.22);
    disposables.push(glint.material as THREE.Material);
    eyeGroups.push(eye);
  }

  // Wide happy smile (half torus facing +Z).
  const smile = addMesh(new THREE.TorusGeometry(0.21, 0.032, 6, 18, Math.PI), darkMat, frogRig);
  smile.position.set(0, 0.86, 0.55);
  smile.rotation.z = Math.PI;

  // Rosy cheeks.
  for (const cheekSide of [-1, 1] as const) {
    const cheek = addMesh(new THREE.SphereGeometry(0.09, 12, 10), cheekMat, frogRig);
    cheek.position.set(cheekSide * 0.36, 0.8, 0.5);
    cheek.scale.set(1, 0.72, 0.5);
  }

  // Mint back spots.
  const spotPlacements: Array<[number, number, number, number]> = [
    [-0.18, 1.32, -0.28, 0.11],
    [0.16, 1.36, -0.24, 0.09],
    [0.02, 1.24, -0.42, 0.08],
  ];
  for (const [sx, sy, sz, sr] of spotPlacements) {
    const spot = addMesh(new THREE.SphereGeometry(sr, 10, 8), mintDarkMat, frogRig);
    spot.position.set(sx, sy, sz);
    spot.scale.set(1, 0.55, 1);
  }

  // Webbed feet and little arms.
  for (const footSide of [-1, 1] as const) {
    const foot = addMesh(new THREE.SphereGeometry(0.22, 14, 10), milkMat, frogRig);
    foot.position.set(footSide * 0.34, 0.06, 0.3);
    foot.scale.set(1.25, 0.48, 1.5);
    const arm = addMesh(new THREE.CapsuleGeometry(0.085, 0.2, 4, 10), milkMat, frogRig);
    arm.position.set(footSide * 0.56, 0.5, 0.24);
    arm.rotation.z = footSide * 0.5;
    arm.rotation.x = 0.35;
  }

  // Hit center follows the rig so the forgiving sphere stays on the mascot.
  const hitAnchor = new THREE.Object3D();
  hitAnchor.name = 'Rainline Milk Frog | hit anchor';
  hitAnchor.position.set(0, 0.82, 0.12);
  frogRig.add(hitAnchor);

  const target: InteractiveTarget = {
    id: MILK_FROG_TARGET_ID,
    // D-T18 integration contract: the original Milk Frog is its own target
    // kind so the engine can play a dedicated ribbit cue and discovery toast;
    // scoring/combo/breach reuse the standard hit pipeline.
    kind: 'frog',
    u,
    mesh: group,
    hitRadius: 2.9,
    points: MILK_FROG_POINTS,
    breachCharge: MILK_FROG_BREACH,
    alive: true,
    getWorldPosition(out: THREE.Vector3): THREE.Vector3 {
      return hitAnchor.getWorldPosition(out);
    },
  };

  let celebrateRemaining = 0;
  let discovered = false;

  const handle: MilkFrogHandle = {
    target,
    group,
    get discovered() {
      return discovered;
    },

    hit(): HitOutcome | null {
      if (!target.alive) return null;
      target.alive = false;
      discovered = true;
      celebrateRemaining = HOP_DURATION;
      return {
        id: target.id,
        kind: target.kind,
        points: target.points,
        boostImpulse: 0,
        breachCharge: target.breachCharge ?? MILK_FROG_BREACH,
        isBoostGate: false,
      };
    },

    update(dt: number, elapsed: number): void {
      const safeDt = Math.min(dt, 0.05);
      const reducedMotion = motionQuery?.matches ?? false;

      // Idle breathing + blink (ambient, very subtle).
      const breathe = 1 + Math.sin(elapsed * 2.1) * 0.022;
      body.scale.set(1.06 * (2 - breathe), 0.94 * breathe, 0.98);
      const blinkPhase = (elapsed + 1.3) % 3.6;
      const blink = blinkPhase < 0.16 ? Math.max(0.12, Math.abs(blinkPhase - 0.08) / 0.08) : 1;
      for (const eye of eyeGroups) eye.scale.y = blink;

      // Sign neon pulse.
      signFaceMat.emissiveIntensity = 0.32 + 0.12 * (0.5 + 0.5 * Math.sin(elapsed * 3.1));
      padRing.rotation.z = elapsed * 0.25;

      if (celebrateRemaining > 0) {
        celebrateRemaining = Math.max(0, celebrateRemaining - safeDt);
        const p = 1 - celebrateRemaining / HOP_DURATION; // 0 -> 1
        const hopAmp = reducedMotion ? 0.18 : 1.05;
        const hopY = Math.sin(Math.min(1, p) * Math.PI) * hopAmp;
        frogRig.position.y = 1.44 + hopY;
        // Squash & stretch: launch stretch, landing squash around p≈0.85.
        const landing = Math.exp(-Math.pow((p - 0.86) * 9, 2));
        const launch = Math.exp(-Math.pow((p - 0.12) * 9, 2));
        const squashY = 1 + launch * 0.16 - landing * 0.22;
        const squashXZ = 1 - launch * 0.08 + landing * 0.16;
        frogRig.scale.set(squashXZ, squashY, squashXZ);
        // Happy eye squeeze during the hop.
        for (const pupil of pupilMeshes) pupil.scale.setScalar(1 + landing * 0.25);
      } else {
        frogRig.position.y = 1.44 + Math.sin(elapsed * 2.1) * 0.03;
        frogRig.scale.set(1, 1, 1);
        for (const pupil of pupilMeshes) pupil.scale.setScalar(1);
      }
    },

    reset(): void {
      target.alive = true;
      discovered = false;
      celebrateRemaining = 0;
      group.visible = true;
      frogRig.position.set(-0.18, 1.44, 0.12);
      frogRig.scale.set(1, 1, 1);
      for (const eye of eyeGroups) eye.scale.y = 1;
      for (const pupil of pupilMeshes) pupil.scale.setScalar(1);
    },

    dispose(): void {
      for (const resource of disposables) resource.dispose();
      group.removeFromParent();
    },
  };

  return handle;
}
