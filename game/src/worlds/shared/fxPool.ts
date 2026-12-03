import * as THREE from 'three';

const MAX_PARTICLES = 1400;
const MAX_RINGS = 16;
const MAX_BEAMS = 18;

const PARTICLE_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;

  attribute vec3 aVelocity;
  attribute float aBirthTime;
  attribute float aLifetime;
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aGravity;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vTwinkle;

  void main() {
    float age = uTime - aBirthTime;
    if (age < 0.0 || age > aLifetime || aLifetime <= 0.001) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vAlpha = 0.0;
      vColor = aColor;
      vTwinkle = 1.0;
      return;
    }

    float t = age / aLifetime;
    // Slight air drag for juicy burst deceleration
    float dragFactor = (1.0 - exp(-age * 1.85)) / 1.85;
    vec3 pos = position + aVelocity * dragFactor;
    pos.y += 0.5 * aGravity * age * age;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float dist = max(1.2, -mvPosition.z);
    float sizeFade = sin(min(1.0, t * 5.0) * 1.570796) * (1.0 - t * 0.65);
    gl_PointSize = clamp((aSize * sizeFade * uPixelRatio * 240.0) / dist, 1.5, 84.0);

    vColor = aColor;
    vAlpha = pow(max(0.0, 1.0 - t), 1.45);
    vTwinkle = 0.72 + 0.28 * sin(uTime * 26.0 + aBirthTime * 91.0 + position.x * 3.7);
  }
`;

const PARTICLE_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vTwinkle;

  void main() {
    if (vAlpha <= 0.005) discard;
    vec2 uv = gl_PointCoord - vec2(0.5);
    float r = length(uv);
    if (r > 0.5) discard;

    float core = exp(-r * r * 26.0);
    float halo = pow(max(0.0, 1.0 - r * 2.0), 2.1);
    float intensity = (core * 1.45 + halo * 0.75) * vTwinkle;
    vec3 col = mix(vColor, vec3(1.0, 0.99, 0.95), core * 0.72);
    gl_FragColor = vec4(col * intensity, vAlpha * (halo + core * 0.5));
  }
`;

const RING_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RING_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uProgress;
  uniform float uHexMode;
  varying vec2 vUv;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float angle = atan(p.y, p.x);

    float ringRadius = mix(0.18, 0.96, uProgress);
    float width = mix(0.18, 0.045, uProgress);
    float band = smoothstep(width, 0.0, abs(r - ringRadius));

    float pattern = 1.0;
    if (uHexMode > 0.5) {
      // Cyberpunk hex pulse segments
      pattern = 0.65 + 0.35 * sin(angle * 6.0 + uProgress * 9.0);
    } else {
      // Arcane golden starlight rune ripples
      pattern = 0.65 + 0.35 * sin(angle * 12.0 - uProgress * 11.0);
    }

    float alpha = band * pattern * pow(max(0.0, 1.0 - uProgress), 1.35);
    if (alpha < 0.01) discard;
    vec3 col = mix(uColor, vec3(1.0, 0.98, 0.92), band * 0.48);
    gl_FragColor = vec4(col * 1.45, alpha);
  }
`;

interface ActiveRing {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  active: boolean;
  age: number;
  duration: number;
  maxScale: number;
}

interface ActiveBeam {
  group: THREE.Group;
  coreMesh: THREE.Mesh;
  glowMesh: THREE.Mesh;
  coreMat: THREE.MeshBasicMaterial;
  glowMat: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  duration: number;
}

export interface BurstPreset {
  readonly count: number;
  readonly primaryColor: THREE.Color;
  readonly secondaryColor: THREE.Color;
  readonly speedMin: number;
  readonly speedMax: number;
  readonly sizeMin: number;
  readonly sizeMax: number;
  readonly lifetimeMin: number;
  readonly lifetimeMax: number;
  readonly gravity: number;
  readonly ringScale?: number;
  readonly hexRing?: boolean;
}

const _tmpDir = new THREE.Vector3();
const _tmpMid = new THREE.Vector3();
const _tmpUp = new THREE.Vector3(0, 1, 0);
const _tmpQuat = new THREE.Quaternion();

/**
 * Pooled GPU particle explosion, expanding shockwave ring, and shot beam manager.
 * Zero per-frame allocations; keeps explosion + spell FX inside ~3-6 draw calls total.
 */
export class WorldFxPool {
  readonly group = new THREE.Group();

  private readonly posAttr: THREE.BufferAttribute;
  private readonly velAttr: THREE.BufferAttribute;
  private readonly birthAttr: THREE.BufferAttribute;
  private readonly lifeAttr: THREE.BufferAttribute;
  private readonly sizeAttr: THREE.BufferAttribute;
  private readonly colorAttr: THREE.BufferAttribute;
  private readonly gravAttr: THREE.BufferAttribute;
  private readonly particleGeo: THREE.BufferGeometry;
  private readonly particleMat: THREE.ShaderMaterial;
  private cursor = 0;
  private currentTime = 0;

  private readonly ringGeo: THREE.PlaneGeometry;
  private readonly rings: ActiveRing[] = [];

  private readonly beamCoreGeo: THREE.CylinderGeometry;
  private readonly beamGlowGeo: THREE.CylinderGeometry;
  private readonly beams: ActiveBeam[] = [];

  private readonly theme: 'cyberpunk' | 'arcane';

  constructor(theme: 'cyberpunk' | 'arcane') {
    this.theme = theme;
    this.group.name = `fx_pool_${theme}`;

    // 1. Pre-allocated GPU burst particle system (1 draw call)
    const positions = new Float32Array(MAX_PARTICLES * 3);
    const velocities = new Float32Array(MAX_PARTICLES * 3);
    const births = new Float32Array(MAX_PARTICLES);
    const lifetimes = new Float32Array(MAX_PARTICLES);
    const sizes = new Float32Array(MAX_PARTICLES);
    const colors = new Float32Array(MAX_PARTICLES * 3);
    const gravities = new Float32Array(MAX_PARTICLES);

    births.fill(-1000);

    this.posAttr = new THREE.BufferAttribute(positions, 3);
    this.velAttr = new THREE.BufferAttribute(velocities, 3);
    this.birthAttr = new THREE.BufferAttribute(births, 1);
    this.lifeAttr = new THREE.BufferAttribute(lifetimes, 1);
    this.sizeAttr = new THREE.BufferAttribute(sizes, 1);
    this.colorAttr = new THREE.BufferAttribute(colors, 3);
    this.gravAttr = new THREE.BufferAttribute(gravities, 1);

    this.particleGeo = new THREE.BufferGeometry();
    this.particleGeo.setAttribute('position', this.posAttr);
    this.particleGeo.setAttribute('aVelocity', this.velAttr);
    this.particleGeo.setAttribute('aBirthTime', this.birthAttr);
    this.particleGeo.setAttribute('aLifetime', this.lifeAttr);
    this.particleGeo.setAttribute('aSize', this.sizeAttr);
    this.particleGeo.setAttribute('aColor', this.colorAttr);
    this.particleGeo.setAttribute('aGravity', this.gravAttr);

    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    this.particleMat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: dpr },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(this.particleGeo, this.particleMat);
    points.frustumCulled = false;
    this.group.add(points);

    // 2. Pooled expanding shockwave rings
    this.ringGeo = new THREE.PlaneGeometry(2, 2);
    for (let i = 0; i < MAX_RINGS; i++) {
      const material = new THREE.ShaderMaterial({
        vertexShader: RING_VERT,
        fragmentShader: RING_FRAG,
        uniforms: {
          uColor: { value: new THREE.Color(theme === 'cyberpunk' ? 0x00f5ff : 0xffd86b) },
          uProgress: { value: 0 },
          uHexMode: { value: theme === 'cyberpunk' ? 1.0 : 0.0 },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this.ringGeo, material);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.rings.push({ mesh, material, active: false, age: 0, duration: 0.55, maxScale: 6 });
    }

    // 3. Pooled laser / arcane spell beams
    this.beamCoreGeo = new THREE.CylinderGeometry(0.032, 0.032, 1, 6, 1, true);
    this.beamGlowGeo = new THREE.CylinderGeometry(0.11, 0.14, 1, 6, 1, true);
    for (let i = 0; i < MAX_BEAMS; i++) {
      const coreMat = new THREE.MeshBasicMaterial({
        color: theme === 'cyberpunk' ? 0xe0ffff : 0xfff4c2,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const glowMat = new THREE.MeshBasicMaterial({
        color: theme === 'cyberpunk' ? 0x00f5ff : 0xffbe3b,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const coreMesh = new THREE.Mesh(this.beamCoreGeo, coreMat);
      const glowMesh = new THREE.Mesh(this.beamGlowGeo, glowMat);
      const group = new THREE.Group();
      group.add(coreMesh, glowMesh);
      group.visible = false;
      this.group.add(group);
      this.beams.push({
        group,
        coreMesh,
        glowMesh,
        coreMat,
        glowMat,
        active: false,
        age: 0,
        duration: 0.22,
      });
    }
  }

  spawnBurst(origin: THREE.Vector3, preset: BurstPreset, faceTowards?: THREE.Vector3): void {
    for (let i = 0; i < preset.count; i++) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;

      // Uniform random unit sphere direction
      const u = Math.random() * 2 - 1;
      const theta = Math.random() * Math.PI * 2;
      const rad = Math.sqrt(Math.max(0, 1 - u * u));
      const dx = rad * Math.cos(theta);
      const dy = u;
      const dz = rad * Math.sin(theta);

      const speed = preset.speedMin + Math.random() * (preset.speedMax - preset.speedMin);
      const life = preset.lifetimeMin + Math.random() * (preset.lifetimeMax - preset.lifetimeMin);
      const size = preset.sizeMin + Math.random() * (preset.sizeMax - preset.sizeMin);
      const mixRatio = Math.random();

      this.posAttr.setXYZ(
        idx,
        origin.x + dx * 0.25,
        origin.y + dy * 0.25,
        origin.z + dz * 0.25,
      );
      this.velAttr.setXYZ(idx, dx * speed, dy * speed + (preset.gravity > 0 ? 1.5 : 0.8), dz * speed);
      this.birthAttr.setX(idx, this.currentTime);
      this.lifeAttr.setX(idx, life);
      this.sizeAttr.setX(idx, size);
      this.gravAttr.setX(idx, preset.gravity);

      const r = preset.primaryColor.r + (preset.secondaryColor.r - preset.primaryColor.r) * mixRatio;
      const g = preset.primaryColor.g + (preset.secondaryColor.g - preset.primaryColor.g) * mixRatio;
      const b = preset.primaryColor.b + (preset.secondaryColor.b - preset.primaryColor.b) * mixRatio;
      this.colorAttr.setXYZ(idx, r, g, b);
    }

    this.posAttr.needsUpdate = true;
    this.velAttr.needsUpdate = true;
    this.birthAttr.needsUpdate = true;
    this.lifeAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.colorAttr.needsUpdate = true;
    this.gravAttr.needsUpdate = true;

    if (preset.ringScale && preset.ringScale > 0) {
      this.spawnShockwave(
        origin,
        preset.primaryColor,
        preset.ringScale,
        preset.hexRing ?? this.theme === 'cyberpunk',
        faceTowards,
      );
    }
  }

  spawnShockwave(
    origin: THREE.Vector3,
    color: THREE.Color,
    maxScale: number,
    hexMode: boolean,
    faceTowards?: THREE.Vector3,
  ): void {
    let slot = this.rings.find((r) => !r.active);
    if (!slot) {
      slot = this.rings[0];
    }
    slot.active = true;
    slot.age = 0;
    slot.duration = 0.58;
    slot.maxScale = maxScale;
    slot.material.uniforms.uColor.value.copy(color);
    slot.material.uniforms.uProgress.value = 0;
    slot.material.uniforms.uHexMode.value = hexMode ? 1.0 : 0.0;
    slot.mesh.position.copy(origin);
    slot.mesh.scale.setScalar(0.5);
    if (faceTowards) {
      slot.mesh.lookAt(faceTowards);
    }
    slot.mesh.visible = true;
  }

  spawnShot(origin: THREE.Vector3, target: THREE.Vector3): void {
    let slot = this.beams.find((b) => !b.active);
    if (!slot) {
      slot = this.beams[0];
    }
    _tmpDir.subVectors(target, origin);
    const len = _tmpDir.length();
    if (len < 0.05) return;

    _tmpMid.addVectors(origin, target).multiplyScalar(0.5);
    _tmpDir.divideScalar(len);
    _tmpQuat.setFromUnitVectors(_tmpUp, _tmpDir);

    slot.group.position.copy(_tmpMid);
    slot.group.quaternion.copy(_tmpQuat);
    slot.group.scale.set(1, len, 1);

    if (this.theme === 'cyberpunk') {
      const alt = Math.random() > 0.35;
      slot.coreMat.color.setHex(alt ? 0xeaffff : 0xfff0cc);
      slot.glowMat.color.setHex(alt ? 0x00f5ff : 0xff8c1a);
    } else {
      const alt = Math.random() > 0.3;
      slot.coreMat.color.setHex(0xfff8dc);
      slot.glowMat.color.setHex(alt ? 0xffcf48 : 0xb26dff);
    }

    slot.coreMat.opacity = 1;
    slot.glowMat.opacity = 0.85;
    slot.active = true;
    slot.age = 0;
    slot.duration = this.theme === 'cyberpunk' ? 0.19 : 0.25;
    slot.group.visible = true;

    // Small crisp impact spark puff at hit/endpoint
    this.spawnBurst(target, {
      count: this.theme === 'cyberpunk' ? 16 : 20,
      primaryColor: new THREE.Color(this.theme === 'cyberpunk' ? 0x00f5ff : 0xffd86b),
      secondaryColor: new THREE.Color(this.theme === 'cyberpunk' ? 0xff6b2b : 0xb37dff),
      speedMin: 3,
      speedMax: 11,
      sizeMin: 0.18,
      sizeMax: 0.42,
      lifetimeMin: 0.18,
      lifetimeMax: 0.42,
      gravity: this.theme === 'cyberpunk' ? -6.5 : 1.8,
    });
  }

  update(dt: number, elapsed: number, viewerPos?: THREE.Vector3): void {
    this.currentTime = elapsed;
    this.particleMat.uniforms.uTime.value = elapsed;

    for (let i = 0; i < this.rings.length; i++) {
      const ring = this.rings[i];
      if (!ring.active) continue;
      ring.age += dt;
      const p = ring.age / ring.duration;
      if (p >= 1) {
        ring.active = false;
        ring.mesh.visible = false;
        continue;
      }
      ring.material.uniforms.uProgress.value = p;
      const eased = 1 - Math.pow(1 - p, 2.5);
      ring.mesh.scale.setScalar(0.5 + eased * ring.maxScale);
      if (viewerPos) {
        ring.mesh.lookAt(viewerPos);
      }
    }

    for (let i = 0; i < this.beams.length; i++) {
      const beam = this.beams[i];
      if (!beam.active) continue;
      beam.age += dt;
      const p = beam.age / beam.duration;
      if (p >= 1) {
        beam.active = false;
        beam.group.visible = false;
        continue;
      }
      const fade = 1 - p;
      beam.coreMat.opacity = fade;
      beam.glowMat.opacity = fade * 0.8;
      const thickness = 0.55 + fade * 0.85;
      beam.coreMesh.scale.set(thickness, 1, thickness);
      beam.glowMesh.scale.set(thickness * 1.15, 1, thickness * 1.15);
    }
  }

  dispose(): void {
    this.particleGeo.dispose();
    this.particleMat.dispose();
    this.ringGeo.dispose();
    for (const r of this.rings) {
      r.material.dispose();
    }
    this.beamCoreGeo.dispose();
    this.beamGlowGeo.dispose();
    for (const b of this.beams) {
      b.coreMat.dispose();
      b.glowMat.dispose();
    }
  }
}
