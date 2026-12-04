import * as THREE from 'three';

/**
 * Helper to create a CanvasTexture in browser environments, gracefully falling back
 * to a lightweight DataTexture when running under headless Node/Vitest tests.
 */
function createProceduralTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.Texture {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      draw(ctx, width, height);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      tex.needsUpdate = true;
      return tex;
    }
  }

  // Headless Node/Vitest fallback: crisp 4x4 RGBA DataTexture
  const data = new Uint8Array(4 * 4 * 4);
  for (let i = 0; i < 16; i++) {
    data[i * 4] = 0;
    data[i * 4 + 1] = 235;
    data[i * 4 + 2] = 255;
    data[i * 4 + 3] = 255;
  }
  const fallback = new THREE.DataTexture(data, 4, 4, THREE.RGBAFormat);
  fallback.needsUpdate = true;
  return fallback;
}

// ============================================================================
// 1. ANIMATED TRACK ENERGY RAIL SHADER (Shared by both worlds)
// ============================================================================

export function createAnimatedRailMaterial(options: {
  keyDirection: THREE.Vector3;
  baseColor: number;
  pulseColor: number;
  secondaryColor: number;
  pulseSpeed?: number;
  pulseRepeat?: number;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uBaseColor: { value: new THREE.Color(options.baseColor) },
      uKeyDirection: { value: options.keyDirection },
      uPulseColor: { value: new THREE.Color(options.pulseColor) },
      uSecondaryColor: { value: new THREE.Color(options.secondaryColor) },
      uPulseSpeed: { value: options.pulseSpeed ?? 0.28 },
      uPulseRepeat: { value: options.pulseRepeat ?? 42.0 },
      uBoost: { value: 0.0 },
      uBreach: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalDir;
      varying vec3 vViewDir;

      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalDir = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uBaseColor;
      uniform vec3 uKeyDirection;
      uniform vec3 uPulseColor;
      uniform vec3 uSecondaryColor;
      uniform float uPulseSpeed;
      uniform float uPulseRepeat;
      uniform float uBoost;
      uniform float uBreach;

      varying vec2 vUv;
      varying vec3 vNormalDir;
      varying vec3 vViewDir;

      void main() {
        vec3 n = normalize(vNormalDir);
        vec3 viewDir = normalize(vViewDir);
        float fresnel = pow(1.0 - max(0.0, dot(n, viewDir)), 2.2);
        float skyLight = max(dot(n, uKeyDirection), 0.0);
        float specular = pow(max(dot(n, normalize(viewDir + uKeyDirection)), 0.0), 28.0);
        float speedMult = 1.0 + uBoost * 2.4;
        float wave = fract(vUv.x * uPulseRepeat - uTime * uPulseSpeed * speedMult);
        float pulse = 1.0 - smoothstep(0.0, 0.18, abs(wave - 0.5));
        float fineRipple = 0.5 + 0.5 * sin(vUv.x * uPulseRepeat * 6.28318 * 3.0 - uTime * 7.0);

        vec3 accent = mix(uPulseColor, uSecondaryColor, 0.35 + 0.35 * sin(vUv.x * 37.0 + uTime * 1.4));
        accent = mix(accent, vec3(1.0, 0.94, 0.65), uBoost * 0.55);
        accent = mix(accent, vec3(0.45, 0.95, 1.0), uBreach * 0.45);

        vec3 col = (uBaseColor + vec3(0.11, 0.12, 0.14)) * (0.45 + 0.7 * skyLight);
        col += vec3(0.85, 0.9, 0.96) * specular * (0.35 + 0.4 * fresnel);
        col += accent * (pulse * (0.92 + uBoost * 0.85) + fresnel * 0.44 + fineRipple * 0.09);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

// ============================================================================
// 2. RAINLINE CITY SHADERS & HOLOGRAPHIC BILLBOARD ATLAS
// ============================================================================

/**
 * Instanced Cyberpunk Skyscraper Window-Grid Shader.
 * Renders illuminated office grids, neon penthouse bands, vertical light edges,
 * and distance fog in a single instanced draw call.
 */
export function createCyberSkyscraperMaterial(fogColor: number, fogDensity: number, keyDirection: THREE.Vector3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uKeyDirection: { value: keyDirection },
      uTime: { value: 0 },
      uFogColor: { value: new THREE.Color(fogColor).convertLinearToSRGB() },
      uFogDensity: { value: fogDensity },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vLocalPos;
      varying vec3 vInstColor;
      varying float vDist;

      void main() {
        vLocalPos = position;
        vec4 localP = vec4(position, 1.0);
        vec3 n = normal;
        vec3 instCol = vec3(0.0, 0.95, 1.0);
        #ifdef USE_INSTANCING
          localP = instanceMatrix * localP;
          n = mat3(instanceMatrix) * n;
        #endif
        #ifdef USE_INSTANCING_COLOR
          instCol = instanceColor;
        #endif
        vec4 worldPos = modelMatrix * localP;
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * n);
        vInstColor = instCol;
        vec4 mvPos = viewMatrix * worldPos;
        vDist = length(mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vLocalPos;
      varying vec3 vInstColor;
      varying float vDist;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      uniform vec3 uKeyDirection;

      void main() {
        vec3 n = normalize(vWorldNormal);
        float isRoof = step(0.75, n.y);

        float skyLight = max(dot(n, uKeyDirection), 0.0);
        vec3 baseCol = vec3(0.044, 0.063, 0.09) + vec3(0.16, 0.125, 0.105) * skyLight;
        baseCol += vec3(0.025, 0.032, 0.045) * clamp(vWorldPos.y / 140.0, 0.0, 1.0);

        // World-space architectural window grid on vertical walls
        vec2 wallUv = abs(n.x) > 0.5 ? vWorldPos.zy : vWorldPos.xy;
        vec2 cellScale = vec2(0.32, 0.28);
        vec2 grid = wallUv * cellScale;
        vec2 cellId = floor(grid);
        vec2 cellUv = fract(grid);

        vec2 edge = clamp(fwidth(grid), vec2(0.012), vec2(0.12));
        vec2 window = smoothstep(vec2(0.18, 0.28) - edge, vec2(0.18, 0.28) + edge, cellUv)
                    * (1.0 - smoothstep(vec2(0.82, 0.76) - edge, vec2(0.82, 0.76) + edge, cellUv));
        float winMask = window.x * window.y;
        vec2 seedBias = floor(vInstColor.rg * 41.0 + 0.5);
        float rnd = hash21(cellId + seedBias);
        // T17: denser illuminated office grid for a richer night skyline.
        float lit = step(0.40, rnd);

        // Occasional animated cyber floor scan
        float floorPulse = smoothstep(0.95, 1.0, sin(vWorldPos.y * 0.14 - uTime * 1.8 + vInstColor.b * 6.28));
        vec3 warmWin = vec3(1.0, 0.77, 0.52);
        vec3 coolWin = mix(vec3(0.59, 0.73, 0.86), vInstColor, 0.16);
        vec3 winCol = mix(coolWin, warmWin, step(0.59, hash21(cellId * 1.7 + vec2(9.1, 4.3))));
        winCol *= 0.71 + 0.29 * cellUv.y;

        // Vertical corner neon strip accents on building edges
        float edgeX = smoothstep(0.455, 0.495, abs(vLocalPos.x));
        float edgeZ = smoothstep(0.455, 0.495, abs(vLocalPos.z));
        float cornerStrip = edgeX * edgeZ;
        float roofTrim = smoothstep(0.47, 0.498, vLocalPos.y);

        vec3 col = baseCol;
        if (isRoof < 0.5) {
          col += winCol * winMask * lit * (0.32 + 0.48 * rnd);
          col += vInstColor * (cornerStrip * 0.54 + floorPulse * winMask * 0.2);
          col += vInstColor * roofTrim * 0.65;
        } else {
          // Rooftop helipad / neon rim border
          float rim = max(edgeX, edgeZ);
          col += vInstColor * rim * 0.62;
        }

        // Exponential squared distance fog
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Generates a crisp 2x3 (6-tile) procedural 1024x1024 cyberpunk holographic billboard atlas
 * with 100% original Chinese/Japanese/Cyber typography and vector emblems.
 */
export function createHoloBillboardAtlas(): THREE.Texture {
  return createProceduralTexture(1024, 1024, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const cols = 2;
    const rows = 3;
    const cw = w / cols;
    const ch = h / rows;

    const signs: Array<{
      bgTop: string;
      bgBot: string;
      border: string;
      accent: string;
      title: string;
      sub: string;
      tag: string;
      motif: 'wave' | 'ring' | 'grid' | 'bowl' | 'hex' | 'arrow';
    }> = [
      {
        bgTop: 'rgba(0, 28, 48, 0.84)',
        bgBot: 'rgba(18, 4, 42, 0.88)',
        border: '#00f5ff',
        accent: '#ff2a85',
        title: '雨线城',
        sub: 'RAINLINE CITY',
        tag: 'ELEVATED LINE 09',
        motif: 'wave',
      },
      {
        bgTop: 'rgba(42, 6, 30, 0.86)',
        bgBot: 'rgba(12, 8, 32, 0.88)',
        border: '#ff2a85',
        accent: '#00f5ff',
        title: '電脳神経',
        sub: 'SYNAPSE LINK MK-IV',
        tag: 'NEURAL OVERDRIVE',
        motif: 'hex',
      },
      {
        bgTop: 'rgba(4, 24, 38, 0.86)',
        bgBot: 'rgba(4, 42, 52, 0.88)',
        border: '#38f6ff',
        accent: '#ffb703',
        title: '雲端快線',
        sub: 'ORBITAL COASTER',
        tag: 'EXPRESS >> 180 KM/H',
        motif: 'arrow',
      },
      {
        bgTop: 'rgba(45, 14, 8, 0.86)',
        bgBot: 'rgba(26, 6, 22, 0.88)',
        border: '#ff7b00',
        accent: '#ffe066',
        title: '深夜拉麵',
        sub: 'NEON RAMEN 24H',
        tag: '高空夜市 // OPEN',
        motif: 'bowl',
      },
      {
        bgTop: 'rgba(6, 34, 26, 0.86)',
        bgBot: 'rgba(4, 18, 32, 0.88)',
        border: '#00ffaa',
        accent: '#00e1ff',
        title: '信号增幅',
        sub: 'SIGNAL BOOST',
        tag: 'BREACH READY [OK]',
        motif: 'grid',
      },
      {
        bgTop: 'rgba(26, 8, 52, 0.86)',
        bgBot: 'rgba(6, 22, 46, 0.88)',
        border: '#b55cff',
        accent: '#00f5ff',
        title: '星港航空',
        sub: 'ORBITAL TRANSIT',
        tag: 'GATE A-77 // BOARDING',
        motif: 'ring',
      },
    ];

    signs.forEach((s, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = col * cw;
      const y = row * ch;
      const pad = 16;

      // Panel backdrop gradient
      const grad = ctx.createLinearGradient(x, y, x, y + ch);
      grad.addColorStop(0, s.bgTop);
      grad.addColorStop(1, s.bgBot);
      ctx.fillStyle = grad;
      ctx.fillRect(x + pad, y + pad, cw - pad * 2, ch - pad * 2);

      // Subtle horizontal scanlines baked into texture
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      for (let sy = y + pad; sy < y + ch - pad; sy += 8) {
        ctx.fillRect(x + pad, sy, cw - pad * 2, 2);
      }

      // Outer glowing cyber frame + corner brackets
      ctx.strokeStyle = s.border;
      ctx.lineWidth = 5;
      ctx.strokeRect(x + pad + 4, y + pad + 4, cw - pad * 2 - 8, ch - pad * 2 - 8);

      // Inner accent header bar
      ctx.fillStyle = s.accent;
      ctx.fillRect(x + pad + 18, y + pad + 20, cw - pad * 2 - 36, 7);

      // Vector emblem motif on right side
      ctx.save();
      ctx.strokeStyle = s.accent;
      ctx.fillStyle = s.border;
      ctx.lineWidth = 4;
      const mx = x + cw - 92;
      const my = y + ch * 0.54;
      if (s.motif === 'ring') {
        ctx.beginPath();
        ctx.arc(mx, my, 42, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(mx, my, 58, 18, -0.35, 0, Math.PI * 2);
        ctx.stroke();
      } else if (s.motif === 'hex') {
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 - Math.PI / 6;
          const px = mx + Math.cos(a) * 44;
          const py = my + Math.sin(a) * 44;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      } else if (s.motif === 'arrow') {
        for (let k = 0; k < 3; k++) {
          const ox = mx - 28 + k * 24;
          ctx.beginPath();
          ctx.moveTo(ox - 12, my - 30);
          ctx.lineTo(ox + 12, my);
          ctx.lineTo(ox - 12, my + 30);
          ctx.stroke();
        }
      } else if (s.motif === 'bowl') {
        ctx.beginPath();
        ctx.arc(mx, my + 6, 38, 0, Math.PI);
        ctx.closePath();
        ctx.stroke();
        for (let k = -1; k <= 1; k++) {
          ctx.beginPath();
          ctx.moveTo(mx + k * 14, my - 8);
          ctx.quadraticCurveTo(mx + k * 14 + 8, my - 24, mx + k * 14, my - 38);
          ctx.stroke();
        }
      } else if (s.motif === 'grid') {
        for (let gx = -2; gx <= 2; gx++) {
          for (let gy = -2; gy <= 2; gy++) {
            if ((gx + gy) % 2 === 0) {
              ctx.fillRect(mx + gx * 14 - 5, my + gy * 14 - 5, 10, 10);
            }
          }
        }
      } else {
        ctx.beginPath();
        for (let wx = -44; wx <= 44; wx += 4) {
          const wy = Math.sin(wx * 0.16) * 26;
          if (wx === -44) ctx.moveTo(mx + wx, my + wy);
          else ctx.lineTo(mx + wx, my + wy);
        }
        ctx.stroke();
      }
      ctx.restore();

      // Main kanji/Chinese title
      ctx.font = 'bold 64px "PingFang SC", "Hiragino Sans", "Noto Sans CJK SC", sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = s.border;
      ctx.shadowBlur = 18;
      ctx.fillText(s.title, x + pad + 26, y + 132);

      // Subtitle
      ctx.shadowBlur = 8;
      ctx.font = 'bold 28px monospace';
      ctx.fillStyle = s.border;
      ctx.fillText(s.sub, x + pad + 28, y + 188);

      // Footer telemetry badge
      ctx.shadowBlur = 0;
      ctx.fillStyle = s.accent;
      ctx.font = 'bold 22px monospace';
      ctx.fillText(s.tag, x + pad + 28, y + ch - pad - 34);
    });
  });
}

/**
 * Instanced holographic billboard material with per-instance atlas tile & animated scanline glitch.
 */
export function createHoloBillboardMaterial(atlas: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uAtlas: { value: atlas },
    },
    vertexShader: /* glsl */ `
      attribute vec2 aTileOffset;
      attribute float aPhase;

      varying vec2 vUv;
      varying vec2 vTileOffset;
      varying float vPhase;

      void main() {
        vUv = uv;
        vTileOffset = aTileOffset;
        vPhase = aPhase;

        vec4 localP = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          localP = instanceMatrix * localP;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * localP;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uAtlas;

      varying vec2 vUv;
      varying vec2 vTileOffset;
      varying float vPhase;

      void main() {
        // 2 columns x 3 rows atlas
        vec2 tileScale = vec2(0.5, 1.0 / 3.0);
        // Subtle periodic glitch shear
        float glitchWave = step(0.965, sin(uTime * 2.7 + vPhase * 9.0));
        float shear = glitchWave * sin(vUv.y * 40.0 + uTime * 50.0) * 0.015;
        vec2 sampleUv = vTileOffset + vec2(clamp(vUv.x + shear, 0.01, 0.99), vUv.y) * tileScale;

        vec4 tex = texture2D(uAtlas, sampleUv);
        // Scanline sweep
        float scan = 0.84 + 0.16 * sin(vUv.y * 120.0 - uTime * 9.0 + vPhase * 6.0);
        float sweep = smoothstep(0.14, 0.0, abs(fract(vUv.y - uTime * 0.25 + vPhase) - 0.5));
        float flicker = 0.9 + 0.1 * sin(uTime * 17.0 + vPhase * 13.0);

        vec3 col = tex.rgb * (1.28 * scan * flicker + sweep * 0.45);
        float alpha = tex.a * (0.86 + sweep * 0.14);
        if (alpha < 0.04) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

/**
 * Volumetric neon rain wrapped infinitely around the rider's car position (1 draw call).
 */
export function createNeonRainMaterial(): THREE.ShaderMaterial {
  const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCarPos: { value: new THREE.Vector3() },
      uBoxSize: { value: new THREE.Vector3(72, 48, 72) },
      uPixelRatio: { value: dpr },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uCarPos;
      uniform vec3 uBoxSize;
      uniform float uPixelRatio;

      attribute float aSpeed;
      attribute vec3 aTint;

      varying vec3 vTint;
      varying float vAlpha;
      varying float vMote;

      void main() {
        vec3 offset = position;
        vMote = 1.0 - step(3.0, aSpeed);
        offset.x += vMote * sin(uTime * 0.55 + position.z) * 1.8;
        offset.y -= uTime * aSpeed;
        // Wrap cleanly into a volume centered on the coaster car
        vec3 rel = mod(offset - uCarPos + uBoxSize * 0.5, uBoxSize) - uBoxSize * 0.5;
        vec3 worldPos = uCarPos + rel;

        vec4 mvPos = viewMatrix * vec4(worldPos, 1.0);
        gl_Position = projectionMatrix * mvPos;

        float dist = max(1.5, -mvPos.z);
        gl_PointSize = clamp((uPixelRatio * 48.0) / dist, 1.5, 16.0);

        float edgeFade = 1.0 - smoothstep(22.0, 36.0, length(rel.xz));
        vTint = aTint;
        vAlpha = edgeFade * 0.62;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vTint;
      varying float vAlpha;
      varying float vMote;

      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        // Elongated vertical raindrop streak
        float streak = (1.0-smoothstep(0.0,0.13,abs(uv.x))) * (1.0-smoothstep(0.08,0.5,abs(uv.y)));
        streak = mix(streak, 1.0-smoothstep(0.06,0.45,length(uv)), vMote);
        if (streak < 0.05) discard;
        gl_FragColor = vec4(vTint * 1.4, streak * vAlpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/**
 * Reflective wet cyber-grid asphalt floor below Rainline City (hidden in MR mode).
 */
export function createWetGridFloorMaterial(fogColor: number, fogDensity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFogColor: { value: new THREE.Color(fogColor).convertLinearToSRGB() },
      uFogDensity: { value: fogDensity },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vWorldPos;

      void main() {
        vec2 p = vWorldPos.xz;
        // Major city avenue grid (24m) & minor sub-grid (6m)
        vec2 majorCell = abs(fract(p / 24.0 - 0.5) - 0.5) / 0.018;
        float majorLine = 1.0 - min(min(majorCell.x, majorCell.y), 1.0);

        vec2 minorCell = abs(fract(p / 6.0 - 0.5) - 0.5) / 0.012;
        float minorLine = (1.0 - min(min(minorCell.x, minorCell.y), 1.0)) * 0.25;

        // Animated neon puddle shimmer reflections
        float shimmer = 0.5 + 0.5 * sin(p.x * 0.14 + uTime * 1.6) * cos(p.y * 0.14 - uTime * 1.3);
        float ripple = 0.5 + 0.5 * sin(length(p) * 0.18 - uTime * 3.0);

        vec3 base = vec3(0.014, 0.016, 0.036);
        vec3 cyan = vec3(0.0, 0.92, 1.0);
        vec3 magenta = vec3(1.0, 0.16, 0.54);
        vec3 reflection = mix(cyan, magenta, shimmer) * (0.08 + 0.08 * ripple);

        vec3 col = base + reflection * 0.6;
        col += cyan * majorLine * 0.4;
        col += magenta * minorLine * (0.25 + 0.2 * shimmer);

        // A single quad spans the whole ground plane, so fog uses the actual surface point.
        vec3 toEye = cameraPosition - vWorldPos;
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dot(toEye, toEye) * 0.85);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Cyberpunk smog-lit night sky dome with orbital ring & horizon neon glow (hidden in MR mode).
 */
export function createCyberSkyDomeMaterial(keyDirection: THREE.Vector3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uKeyDirection: { value: keyDirection },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uKeyDirection;
      uniform float uTime;
      varying vec3 vDir;

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);

        vec3 zenith = vec3(0.035, 0.055, 0.105);
        vec3 midSky = vec3(0.09, 0.14, 0.23);
        vec3 horizon = vec3(0.23, 0.245, 0.295);

        vec3 col = mix(horizon, midSky, smoothstep(0.0, 0.24, h));
        col = mix(col, zenith, smoothstep(0.22, 0.78, h));

        // Warm last light spreads through haze while the rest of the sky stays cool.
        float sunset = pow(max(dot(d, uKeyDirection), 0.0), 5.0);
        col += vec3(0.31, 0.17, 0.08) * sunset;

        float azim = atan(d.z, d.x);
        float cityGlow = (0.5 + 0.5 * sin(azim * 4.0 + uTime * 0.15)) * exp(-h * 7.5);
        col += mix(vec3(0.0, 0.52, 0.75), vec3(0.88, 0.12, 0.48), 0.5 + 0.5 * cos(azim * 2.0)) * cityGlow * 0.17;

        // Subtle high-altitude orbital ring band across the night sky
        float ringPlane = abs(d.y - 0.34 - d.x * 0.22);
        float orbitalBand = (1.0 - smoothstep(0.0, 0.012, ringPlane)) * smoothstep(0.08, 0.25, h);
        col += vec3(0.35, 0.85, 1.0) * orbitalBand * 0.17;

        // Soft drifting cyber smog clouds
        float cloud = sin(d.x * 9.0 + uTime * 0.09) * cos(d.z * 8.0 - uTime * 0.07);
        col += vec3(0.18, 0.06, 0.26) * max(0.0, cloud) * smoothstep(0.02, 0.35, h) * (1.0 - smoothstep(0.35, 0.8, h)) * 0.35;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
}

// ============================================================================
// 3. ARCANE CASTLE EXPRESS SHADERS
// ============================================================================

/**
 * Instanced Gothic Castle Ashlar Stone + Glowing Warm Pointed-Arch Windows Shader.
 */
export function createGothicStoneMaterial(fogColor: number, fogDensity: number, moonDirection: THREE.Vector3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMoonDirection: { value: moonDirection },
      uTime: { value: 0 },
      uFogColor: { value: new THREE.Color(fogColor).convertLinearToSRGB() },
      uFogDensity: { value: fogDensity },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vInstColor;
      varying float vDist;

      void main() {
        vec4 localP = vec4(position, 1.0);
        vec3 n = normal;
        vec3 instCol = vec3(1.0, 0.82, 0.48);
        #ifdef USE_INSTANCING
          localP = instanceMatrix * localP;
          // Towers scale to different radii and heights. Correct the wall normal before lighting.
          mat3 basis = mat3(instanceMatrix);
          n = basis * (n / vec3(dot(basis[0], basis[0]), dot(basis[1], basis[1]), dot(basis[2], basis[2])));
        #endif
        #ifdef USE_INSTANCING_COLOR
          instCol = instanceColor;
        #endif
        vec4 wp = modelMatrix * localP;
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * n);
        vInstColor = instCol;
        vec4 mv = viewMatrix * wp;
        vDist = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uMoonDirection;
      uniform float uTime;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vInstColor;
      varying float vDist;

      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      void main() {
        vec3 n = normalize(vWorldNormal);
        float moonDiff = max(0.0, dot(n, uMoonDirection));

        // Ashlar stone blocks texture procedurally
        float wallX = abs(n.x) > 0.5 ? vWorldPos.z : vWorldPos.x;
        float row = floor(vWorldPos.y * 0.7);
        float stoneX = fract((wallX * 0.45) + mod(row, 2.0) * 0.5);
        float stoneY = fract(vWorldPos.y * 0.7);
        float mortar = smoothstep(0.04, 0.09, stoneX) * smoothstep(0.05, 0.12, stoneY);

        vec3 stoneDark = vec3(0.10, 0.115, 0.15);
        vec3 stoneMoon = vec3(0.37, 0.42, 0.51);
        vec3 col = mix(stoneDark, stoneMoon, moonDiff) * (0.82 + 0.18 * mortar);

        // Glowing warm arched castle windows on vertical walls
        if (abs(n.y) < 0.45) {
          vec2 winGrid = vec2(wallX * 0.20, vWorldPos.y * 0.14);
          vec2 winId = floor(winGrid);
          vec2 wuv = fract(winGrid) - vec2(0.5);

          // Gothic pointed arch window silhouette
          float archTop = 0.29 - abs(wuv.x) * 1.3;
          float opening = min(0.16 - abs(wuv.x), min(wuv.y + 0.28, archTop - wuv.y));
          float aa = clamp(max(fwidth(winGrid.x), fwidth(winGrid.y)), 0.012, 0.055);
          float inArch = smoothstep(-aa, aa, opening);
          float mullion = smoothstep(0.003, 0.018 + aa, abs(wuv.x));
          float transom = smoothstep(0.005, 0.018 + aa, abs(wuv.y + 0.04));
          vec2 seedBias = floor(vInstColor.rb * 19.0 + 0.5);
          // T17: more warm lit Gothic arches for denser candle-lit facades.
          float litChance = smoothstep(0.30, 0.85, hash21(winId + seedBias));
          float candleFlicker = 0.94 + 0.06 * sin(uTime * 5.2 + winId.x * 7.3 + winId.y * 4.1);

          vec3 warmGlow = mix(vec3(1.0, 0.76, 0.34), vInstColor, 0.35);
          float lowerPane = 1.0 - smoothstep(-0.22, 0.27, wuv.y);
          col *= 1.0 - inArch * 0.45;
          col += warmGlow * inArch * litChance * candleFlicker * (0.45 + 0.45 * lowerPane)
               * (0.23 + 0.77 * mullion * transom);
          float sillGlow = 1.0 - smoothstep(0.0, 0.34, length((wuv + vec2(0.0, 0.20)) * vec2(1.25, 1.6)));
          col += warmGlow * sillGlow * litChance * (1.0 - inArch) * 0.32;
        }

        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Instanced Floating Golden Candle Flame Shader:
 * Gently bobs vertically and flickers with a realistic hot-core teardrop flame!
 */
export function createCandleFlameMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute float aPhase;

      varying vec2 vUv;
      varying float vFlicker;

      void main() {
        vUv = uv;
        float bob = sin(uTime * 1.55 + aPhase) * 0.34;
        float sway = sin(uTime * 6.4 + aPhase * 3.1) * 0.06 * uv.y;
        float flicker = 0.86 + 0.14 * sin(uTime * 11.5 + aPhase * 7.3);
        vFlicker = flicker;

        vec3 p = position;
        p.x += sway;
        p.y *= (0.9 + 0.2 * flicker);

        vec4 localP = vec4(p, 1.0);
        #ifdef USE_INSTANCING
          localP = instanceMatrix * localP;
        #endif
        localP.y += bob;

        gl_Position = projectionMatrix * modelViewMatrix * localP;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vFlicker;

      void main() {
        float h = clamp(vUv.y, 0.0, 1.0);
        vec3 baseBlue = vec3(0.55, 0.78, 1.0);
        vec3 coreWhite = vec3(1.0, 0.98, 0.84);
        vec3 gold = vec3(1.0, 0.72, 0.18);
        vec3 tipAmber = vec3(1.0, 0.38, 0.06);

        vec3 col = mix(baseBlue, coreWhite, smoothstep(0.0, 0.22, h));
        col = mix(col, gold, smoothstep(0.24, 0.68, h));
        col = mix(col, tipAmber, smoothstep(0.68, 1.0, h));

        float alpha = smoothstep(1.0, 0.72, h) * 0.95;
        gl_FragColor = vec4(col * (1.55 * vFlicker), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Instanced Floating Candle Wax Body Shader synced to exact same vertical bob phase as flames!
 */
export function createFloatingCandleWaxMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute float aPhase;

      varying float vHeight;
      varying float vFlicker;

      void main() {
        vHeight = clamp(position.y + 0.5, 0.0, 1.0);
        float bob = sin(uTime * 1.55 + aPhase) * 0.34;
        vFlicker = 0.88 + 0.12 * sin(uTime * 11.5 + aPhase * 7.3);

        vec4 localP = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          localP = instanceMatrix * localP;
        #endif
        localP.y += bob;
        gl_Position = projectionMatrix * modelViewMatrix * localP;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vHeight;
      varying float vFlicker;

      void main() {
        // Warm subsurface glow near top wick transitioning to antique ivory wax below
        vec3 lowerWax = vec3(0.45, 0.40, 0.34);
        vec3 upperGlow = vec3(1.0, 0.84, 0.48) * (1.15 * vFlicker);
        vec3 col = mix(lowerWax, upperGlow, smoothstep(0.35, 1.0, vHeight));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Shimmering Aurora Borealis, Twinkling Starfield & Full Moon Night Sky Dome (hidden in MR mode).
 */
export function createArcaneAuroraSkyMaterial(moonDirection: THREE.Vector3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMoonDirection: { value: moonDirection },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uMoonDirection;
      uniform float uTime;
      varying vec3 vDir;

      float hash31(vec3 p) {
        p = fract(p * vec3(443.897, 441.423, 437.195));
        p += dot(p, p.yzx + 19.19);
        return fract((p.x + p.y) * p.z);
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);

        vec3 zenith = vec3(0.015, 0.022, 0.075);
        vec3 mid = vec3(0.045, 0.045, 0.145);
        vec3 horizon = vec3(0.09, 0.08, 0.21);

        vec3 col = mix(horizon, mid, smoothstep(0.0, 0.28, h));
        col = mix(col, zenith, smoothstep(0.28, 0.85, h));

        // Rippling emerald-violet-gold aurora ribbons overhead
        float az = atan(d.z, d.x);
        float ribbon1 = sin(az * 3.0 + d.y * 6.5 + uTime * 0.35) * 0.5 + 0.5;
        float ribbon2 = cos(az * 5.0 - d.y * 9.0 + uTime * 0.24) * 0.5 + 0.5;
        float curtain = pow(ribbon1 * ribbon2, 2.2) * smoothstep(0.08, 0.32, h) * (1.0 - smoothstep(0.55, 0.92, h));

        vec3 auroraA = vec3(0.16, 0.92, 0.72);
        vec3 auroraB = vec3(0.58, 0.34, 1.0);
        vec3 auroraGold = vec3(1.0, 0.82, 0.42);
        vec3 auroraCol = mix(auroraA, auroraB, smoothstep(0.18, 0.58, h));
        auroraCol = mix(auroraCol, auroraGold, 0.22 * sin(az * 2.0 + uTime * 0.4) + 0.22);
        col += auroraCol * curtain * 0.53;

        // Luminous Full Moon + Silver Halo
        float mDot = max(0.0, dot(d, uMoonDirection));
        float moonDisc = smoothstep(0.99955, 0.99985, mDot);
        float moonHalo = pow(mDot, 48.0) * 0.3 + pow(mDot, 7.0) * 0.085;
        col += vec3(0.88, 0.92, 1.0) * moonHalo;
        col = mix(col, vec3(1.0, 0.98, 0.90), moonDisc);

        // Twinkling multi-layer starfield
        if (h > 0.02) {
          vec3 starCell = floor(d * 170.0);
          float sVal = hash31(starCell);
          if (sVal > 0.988) {
            float twinkle = 0.55 + 0.45 * sin(uTime * 3.5 + sVal * 240.0);
            float brightness = smoothstep(0.988, 0.999, sVal) * twinkle * smoothstep(0.02, 0.16, h);
            vec3 starCol = mix(vec3(0.82, 0.9, 1.0), vec3(1.0, 0.88, 0.65), fract(sVal * 37.0));
            col += starCol * brightness * 1.45;
          }
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
}

/**
 * Starlit Reflective Midnight Lake Surface Shader (hidden in MR mode).
 */
export function createStarlitLakeMaterial(fogColor: number, fogDensity: number, moonDirection: THREE.Vector3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMoonDirection: { value: moonDirection },
      uTime: { value: 0 },
      uFogColor: { value: new THREE.Color(fogColor).convertLinearToSRGB() },
      uFogDensity: { value: fogDensity },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uMoonDirection;
      uniform float uTime;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vWorldPos;

      void main() {
        vec2 p = vWorldPos.xz;
        float w1 = sin(p.x * 0.22 + uTime * 1.2) * cos(p.y * 0.19 - uTime * 0.9);
        float w2 = sin((p.x - p.y) * 0.38 + uTime * 1.9);
        float ripple = (w1 + w2 * 0.5) * 0.5 + 0.5;

        // Deep midnight water
        vec3 water = vec3(0.044, 0.065, 0.096);

        // Reflected aurora shimmer bands
        float auroraReflect = pow(0.5 + 0.5 * sin(p.x * 0.045 + ripple * 1.4 + uTime * 0.45), 3.0);
        water += mix(vec3(0.1, 0.58, 0.52), vec3(0.45, 0.26, 0.78), 0.5 + 0.5 * sin(p.y * 0.03)) * auroraReflect * 0.26;

        // The reflected moon follows the viewer and breaks up across the existing ripples.
        vec3 waveNormal = normalize(vec3(w1 * 0.08, 1.0, w2 * 0.075));
        vec3 halfDir = normalize(uMoonDirection + normalize(cameraPosition - vWorldPos));
        float facing = max(dot(waveNormal, halfDir), 0.0);
        float moonGlint = pow(facing, 116.0) + 0.13 * pow(facing, 14.0);
        water += vec3(0.76, 0.85, 1.0) * moonGlint;

        // A single quad spans the whole ground plane, so fog uses the actual surface point.
        vec3 toEye = cameraPosition - vWorldPos;
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dot(toEye, toEye) * 0.8);
        water = mix(water, uFogColor, clamp(fogFactor, 0.0, 1.0));
        gl_FragColor = vec4(water, 1.0);
      }
    `,
  });
}

// ============================================================================
// 4. BOOST PORTAL & ARCANE RUNE SHADERS
// ============================================================================

export function createPortalFieldMaterial(options: {
  primaryColor: number;
  secondaryColor: number;
  cyberMode: boolean;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPrimary: { value: new THREE.Color(options.primaryColor) },
      uSecondary: { value: new THREE.Color(options.secondaryColor) },
      uCyber: { value: options.cyberMode ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uPrimary;
      uniform vec3 uSecondary;
      uniform float uCyber;
      varying vec2 vUv;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float angle = atan(p.y, p.x);

        float outerRing = smoothstep(0.14, 0.0, abs(r - 0.86));
        float innerSwirl = 0.0;
        if (uCyber > 0.5) {
          // Pulsing digital chevron waves converging inward
          float chevron = fract(r * 4.0 + uTime * 2.1);
          float hex = 0.6 + 0.4 * cos(angle * 6.0);
          innerSwirl = smoothstep(0.22, 0.0, abs(chevron - 0.5)) * hex * (1.0 - r * 0.45);
        } else {
          // Rotating starlight arcane rune spiral
          float spiral = 0.5 + 0.5 * sin(angle * 8.0 + r * 10.0 - uTime * 4.2);
          float runes = smoothstep(0.06, 0.0, abs(r - 0.64)) * (0.5 + 0.5 * sin(angle * 16.0 + uTime * 2.5));
          innerSwirl = (spiral * 0.42 * (1.0 - r) + runes * 1.25);
        }

        vec3 col = mix(uPrimary, uSecondary, 0.5 + 0.5 * sin(angle * 3.0 + uTime * 2.0));
        float alpha = clamp(outerRing * 0.9 + innerSwirl * 0.72 + (1.0 - r) * 0.14, 0.0, 0.92);
        gl_FragColor = vec4(col * 1.45, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

/**
 * Dragon-fire glowing crystal & molten cavern ember material.
 */
export function createDragonCrystalMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalDir;
      varying vec3 vViewDir;
      varying vec3 vInstColor;
      varying vec3 vWorldPos;

      void main() {
        vec4 localP = vec4(position, 1.0);
        vec3 n = normal;
        vec3 instCol = vec3(0.68, 0.35, 1.0);
        #ifdef USE_INSTANCING
          localP = instanceMatrix * localP;
          n = mat3(instanceMatrix) * n;
        #endif
        #ifdef USE_INSTANCING_COLOR
          instCol = instanceColor;
        #endif
        vec4 wp = modelMatrix * localP;
        vWorldPos = wp.xyz;
        vNormalDir = normalize(mat3(modelMatrix) * n);
        vViewDir = normalize(cameraPosition - wp.xyz);
        vInstColor = instCol;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vNormalDir;
      varying vec3 vViewDir;
      varying vec3 vInstColor;
      varying vec3 vWorldPos;

      void main() {
        float fresnel = pow(1.0 - max(0.0, dot(normalize(vNormalDir), normalize(vViewDir))), 2.0);
        float pulse = 0.75 + 0.25 * sin(uTime * 3.2 + vWorldPos.x * 0.3 + vWorldPos.z * 0.3);
        vec3 core = vInstColor * (0.65 + 0.55 * pulse);
        vec3 rim = mix(vInstColor, vec3(1.0, 0.92, 0.72), 0.65) * fresnel * 1.5;
        gl_FragColor = vec4(core + rim, 1.0);
      }
    `,
  });
}

/**
 * Soft glowing radial orb particle shader for drifting forest fireflies & starlight motes.
 */
export function createStarlightMoteMaterial(): THREE.ShaderMaterial {
  const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: dpr },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uPixelRatio;
      attribute float aPhase;
      attribute vec3 aColor;

      varying vec3 vColor;
      varying float vTwinkle;

      void main() {
        vec3 p = position;
        p.y += sin(uTime * 1.2 + aPhase) * 0.65;
        p.x += cos(uTime * 0.9 + aPhase * 1.3) * 0.4;
        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPos;
        float dist = max(1.8, -mvPos.z);
        gl_PointSize = clamp((uPixelRatio * 96.0) / dist, 2.0, 22.0);
        vColor = aColor;
        vTwinkle = 0.55 + 0.45 * sin(uTime * 3.4 + aPhase * 2.7);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vTwinkle;

      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float r = length(uv);
        if (r > 0.5) discard;
        float core = exp(-r * r * 28.0);
        float halo = pow(max(0.0, 1.0 - r * 2.0), 2.4);
        vec3 col = mix(vColor, vec3(1.0, 0.98, 0.9), core * 0.65);
        gl_FragColor = vec4(col * (1.25 * vTwinkle), (core + halo * 0.7) * 0.9);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}
