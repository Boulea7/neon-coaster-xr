import * as THREE from 'three';
import type { ComfortMode, WorldTheme } from './worldTypes.ts';

const VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform float uIntensity;
uniform float uBoostGlow;
uniform vec3 uRimColor;
varying vec2 vUv;

void main() {
  vec2 centered = (vUv - 0.5) * 2.0;
  float dist = length(centered);

  // Inner clear aperture narrows dynamically as uIntensity rises during high-G drops & rolls.
  float innerRadius = mix(0.86, 0.36, uIntensity);
  float outerRadius = mix(1.22, 0.88, uIntensity);
  float mask = smoothstep(innerRadius, outerRadius, dist);

  // Soft dark peripheral shield + subtle cyber/arcane optical edge tint.
  float rimBand = smoothstep(innerRadius - 0.04, innerRadius + 0.05, dist)
                * (1.0 - smoothstep(innerRadius + 0.05, innerRadius + 0.16, dist));

  float boostRim = smoothstep(0.68, 1.15, dist) * uBoostGlow;
  vec3 col = mix(vec3(0.01, 0.015, 0.03), uRimColor, clamp(rimBand * 0.45 + boostRim * 0.8, 0.0, 1.0));
  float alpha = clamp(mask * (0.94 * uIntensity) + boostRim * 0.28, 0.0, 0.95);

  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

/**
 * Camera-mounted stereo-safe dynamic peripheral vignette shader that gently narrows
 * peripheral motion cues during steep plunges, sharp banks, and corkscrew rolls.
 */
export class ComfortVignetteOverlay {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly uniforms: {
    uIntensity: { value: number };
    uBoostGlow: { value: number };
    uRimColor: { value: THREE.Color };
  };
  private currentIntensity = 0;
  private currentBoostGlow = 0;

  constructor() {
    this.uniforms = {
      uIntensity: { value: 0 },
      uBoostGlow: { value: 0 },
      uRimColor: { value: new THREE.Color(0x00e5ff) },
    };

    const geometry = new THREE.PlaneGeometry(0.95, 0.95);
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms: this.uniforms,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.FrontSide,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.position.set(0, 0, -0.18);
    this.mesh.renderOrder = 999;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  setTheme(theme: WorldTheme): void {
    this.uniforms.uRimColor.value.setHex(theme === 'cyberpunk' ? 0x00e5ff : theme === 'maritime' ? 0x79999d : 0xffd166);
  }

  update(
    dt: number,
    mode: ComfortMode,
    speedKmh: number,
    gForce: number,
    curvature: number,
    boostActive: boolean,
  ): void {
    let targetIntensity = 0;
    if (mode === 'comfort_vignette') {
      const speedFactor = THREE.MathUtils.clamp((speedKmh - 45) / 145, 0, 1);
      const gDelta = THREE.MathUtils.clamp(Math.abs(gForce - 1.0) / 2.2, 0, 1);
      const turnFactor = THREE.MathUtils.clamp(curvature * 14, 0, 1);
      // Keep a gentle baseline frame in comfort mode and narrow smoothly during thrilling maneuvers.
      targetIntensity = THREE.MathUtils.clamp(
        0.16 + speedFactor * 0.42 + gDelta * 0.34 + turnFactor * 0.28,
        0.14,
        0.92,
      );
    }

    const targetBoost = mode === 'mr_passthrough' ? 0 : boostActive ? 0.85 : 0;
    const rate = Math.min(1, dt * 6.5);
    this.currentIntensity += (targetIntensity - this.currentIntensity) * rate;
    this.currentBoostGlow += (targetBoost - this.currentBoostGlow) * Math.min(1, dt * 9);

    this.uniforms.uIntensity.value = this.currentIntensity;
    this.uniforms.uBoostGlow.value = this.currentBoostGlow;
    this.mesh.visible = this.currentIntensity > 0.01 || this.currentBoostGlow > 0.01;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
