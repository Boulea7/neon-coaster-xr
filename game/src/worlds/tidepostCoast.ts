import * as THREE from 'three';
import type { WorldMountContext } from '../core/worldTypes.ts';
import { createSeededRandom } from './shared/trackGeometry.ts';

const MOUTH = 0.651;
const EXIT = 0.896;
const SUN = new THREE.Vector3(-0.58, 0.4, -0.7).normalize();
const HORIZON = new THREE.Color(0xb9d3cc);
const WARM_HORIZON = new THREE.Color(0xf8d6ad);
const SKY = new THREE.Color(0x4387a5);
const WORLD_VERTEX = `
  varying vec3 vWorld;
  void main() {
    vec4 p = modelMatrix * vec4(position, 1.);
    vWorld = p.xyz;
    gl_Position = projectionMatrix * viewMatrix * p;
  }
`;
const OUTPUT = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

interface CaveRing {
  center: THREE.Vector3;
  right: THREE.Vector3;
  halfWidth: number;
  crown: number;
  offset: number;
  t: number;
}

function skylight(t: number, angle: number): number {
  const first = ((t - 0.27) / 0.054) ** 2 + ((angle - 1.07) / 0.32) ** 2;
  const second = ((t - 0.69) / 0.085) ** 2 + ((angle - 1.93) / 0.35) ** 2;
  return Math.min(first, second) + 0.14 * Math.sin(73 * t + 4 * angle);
}

function sampleCave(ctx: WorldMountContext): CaveRing[] {
  const rings: CaveRing[] = [];
  const count = Math.round(THREE.MathUtils.clamp(ctx.trackLength * (EXIT - MOUTH) / 2.4, 60, 104));
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const frame = ctx.sampleFrame(THREE.MathUtils.lerp(MOUTH, EXIT, t));
    rings.push({
      center: frame.position.clone(),
      right: new THREE.Vector3(-frame.tangent.z, 0, frame.tangent.x).normalize(),
      halfWidth: 10.4 + 1.4 * Math.sin(13 * t) + 1.8 * Math.cos(31 * t),
      crown: frame.position.y + 10.9 + 2 * Math.cos(25 * t) + 1.2 * Math.sin(37 * t),
      offset: 1.3 * Math.sin(15 * t) - 0.55 * Math.cos(31 * t),
      t,
    });
  }
  return rings;
}

// A repeating relief tile supplies sea swells, pores in the limestone and broken cloud bands.
function reliefTile(): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const rand = createSeededRandom(90723);
  const fields = [4, 9, 24, 51].map((period) => ({
    period,
    noise: Float32Array.from({ length: period * period }, rand),
  }));
  function noise(field: typeof fields[number], x: number, y: number): number {
    const px = x * field.period / size, py = y * field.period / size;
    const ix = Math.floor(px), iy = Math.floor(py);
    const fx = px - ix, fy = py - iy;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const sample = (dx: number, dy: number) => field.noise[(iy + dy) % field.period * field.period + (ix + dx) % field.period];
    return THREE.MathUtils.lerp(THREE.MathUtils.lerp(sample(0, 0), sample(1, 0), sx),
      THREE.MathUtils.lerp(sample(0, 1), sample(1, 1), sx), sy);
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const offset = (y * size + x) * 4;
      data[offset] = 255 * (0.56 * noise(fields[0], x, y) + 0.3 * noise(fields[1], x, y) + 0.14 * noise(fields[2], x, y));
      data[offset + 1] = 255 * noise(fields[1], x, y);
      data[offset + 2] = 255 * (0.7 * noise(fields[2], x, y) + 0.3 * noise(fields[3], x, y));
      data[offset + 3] = 255;
    }
  }
  const tile = new THREE.DataTexture(data, size, size);
  tile.name = 'Tidal limestone and swell relief';
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  tile.magFilter = THREE.LinearFilter;
  tile.minFilter = THREE.LinearMipmapLinearFilter;
  tile.generateMipmaps = true;
  tile.needsUpdate = true;
  return tile;
}

function caveGeometry(rings: CaveRing[], length: number): THREE.BufferGeometry {
  const positions: number[] = [], colors: number[] = [], uvs: number[] = [], indices: number[] = [];
  const arcs = 29, stride = arcs + 1, skin = rings.length * stride;
  const boundary = new Float32Array(skin), cutPoints = new Map<number, number>();
  const innerRock = new THREE.Color(0x223d49), limestone = new THREE.Color(0xb0a089);
  const wetRock = new THREE.Color(0x204c54), dryRock = new THREE.Color(0x8c8a7c);
  const color = new THREE.Color();
  function archAngle(a: number): number { return a / arcs * Math.PI; }

  for (let layer = 0; layer < 2; layer++) {
    for (const ring of rings) {
      const { center, t } = ring;
      for (let a = 0; a <= arcs; a++) {
        const angle = archAngle(a), cosine = Math.cos(angle), sine = Math.sin(angle);
        const bed = Math.sin(23 * t + 3 * angle) + 0.48 * Math.sin(47 * t - 7 * angle);
        const texture = Math.cos(71 * t + 5 * angle) + 0.22 * Math.sin(113 * t - 19 * angle);
        const thickness = layer * (3.2 + 1.1 * Math.cos(t * 17 - angle));
        const lateral = ring.offset + cosine * (ring.halfWidth + bed + thickness);
        const y = -2.3 + Math.pow(sine, 0.87) * (ring.crown + 2.3 + 0.9 * bed + 0.36 * texture + thickness);
        positions.push(center.x + ring.right.x * lateral, y, center.z + ring.right.z * lateral);
        uvs.push(t * length, angle * 11);

        const mouthLight = Math.max(1 - THREE.MathUtils.smoothstep(t, 0, 0.17), THREE.MathUtils.smoothstep(t, 0.79, 1));
        const opening = skylight(t, angle);
        if (layer === 0) boundary[colors.length / 3] = opening - 1;
        const shaftLight = Math.exp(-0.59 * opening);
        const exposed = layer ? 0.65 + 0.24 * sine : 0.08 + 0.49 * mouthLight + 0.63 * shaftLight;
        color.copy(innerRock).lerp(limestone, exposed).lerp(wetRock, .67 * (1 - THREE.MathUtils.smoothstep(y, 1, 4.6)));
        if (layer) color.lerp(dryRock, 0.13 + 0.1 * texture);
        color.multiplyScalar(0.94 + 0.07 * bed);
        colors.push(color.r, color.g, color.b);
      }
    }
  }
  const exterior = (i: number) => i < skin ? i + skin : i + 1;
  function rim(v: number, w: number) { indices.push(v, w, exterior(w), v, exterior(w), exterior(v)); }
  function cutEdge(a: number, b: number): number {
    const key = Math.min(a, b) * skin + Math.max(a, b);
    const previous = cutPoints.get(key);
    if (previous !== undefined) return previous;
    const vertex = positions.length / 3, fraction = boundary[a] / (boundary[a] - boundary[b]);
    for (const side of [0, skin]) {
      for (const [data, size] of [[positions, 3], [colors, 3], [uvs, 2]] as const) {
        for (let d = 0; d < size; d++) data.push(THREE.MathUtils.lerp(data[(a + side) * size + d], data[(b + side) * size + d], fraction));
      }
    }
    cutPoints.set(key, vertex);
    return vertex;
  }
  function face(a: number, b: number, c: number) {
    indices.push(a, b, c, exterior(a), exterior(c), exterior(b));
  }
  // Intersect both rock skins at the same contour and join them. Simply dropping whole
  // grid cells leaves tooth-shaped steps visible from the seat when it passes below.
  function clippedFace(a: number, b: number, c: number) {
    if (boundary[a] >= 0 && boundary[b] >= 0 && boundary[c] >= 0) { face(a, b, c); return; }
    if (boundary[a] < 0 && boundary[b] < 0 && boundary[c] < 0) return;
    const polygon: number[] = [];
    let entry = 0, exit = 0;
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      if (boundary[u] >= 0) polygon.push(u);
      if ((boundary[u] >= 0) !== (boundary[v] >= 0)) {
        const vertex = cutEdge(u, v);
        polygon.push(vertex);
        if (boundary[v] >= 0) entry = vertex;
        else exit = vertex;
      }
    }
    for (let j = 1; j + 1 < polygon.length; j++) face(polygon[0], polygon[j], polygon[j + 1]);
    rim(entry, exit);
  }
  for (let i = 0; i < rings.length - 1; i++) {
    for (let a = 0; a < arcs; a++) {
      const p = i * stride + a, s = p + stride;
      clippedFace(p, p + 1, s);
      clippedFace(p + 1, s + 1, s);
      if (i === 0) rim(p + 1, p);
      if (i === rings.length - 2) rim(s, s + 1);
      if (a === 0) rim(p, s);
      if (a === arcs - 1) rim(s + 1, p + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

function caveMaterial(relief: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexColors: true, side: THREE.DoubleSide,
    uniforms: { relief: { value: relief }, sun: { value: SUN },
      scan: { value: relief }, scanNormal: { value: relief }, grainReady: { value: 0 }, normalsReady: { value: 0 } },
    vertexShader: `
      varying vec3 vWorld, vShade, vNormal;
      varying vec2 vMetres;
      void main() {
        vWorld = (modelMatrix * vec4(position, 1.)).xyz;
        vNormal = mat3(modelMatrix) * normal;
        vShade = color;
        vMetres = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      uniform sampler2D relief, scan, scanNormal;
      uniform float grainReady, normalsReady;
      uniform vec3 sun;
      varying vec3 vWorld, vShade, vNormal;
      varying vec2 vMetres;
      void main() {
        vec4 grain = texture2D(relief, vMetres * vec2(.027, .045));
        vec2 uv = vMetres * vec2(.27,.30) + vec2(.09*vMetres.y,.05*vMetres.x);
        float grit = (texture2D(scan, uv).r - mix(.5,.69,grainReady)) * mix(.65,1.75,grainReady);
        vec2 reliefSlope = (texture2D(scanNormal, uv).rg * 2. - 1.) * normalsReady;
        float tilt = vWorld.y + .13 * vMetres.x + 2.2 * grain.r + .71 * grain.b;
        float beds = sin(1.8 * tilt + 1.7 * grain.g) + .45 * sin(3.7 * tilt + grit * 3. + .7);
        float seam = smoothstep(.66, 1.02, beds) * smoothstep(.27, .71, grain.g);
        float pale = smoothstep(.42, .70, grain.r + .15 * grit) * smoothstep(.42,.83,grain.b);
        vec3 n = normalize(vNormal);
        vec3 across = normalize(cross(n, vec3(.04,.98,.16)) + vec3(.001));
        n = normalize(n + (.68 * reliefSlope.x) * across + (.68 * reliefSlope.y) * cross(n, across));
        vec3 rock = vShade * (.76 + .46 * grain.r + .32 * dot(n, sun) + grit * .83 - .27 * seam);
        rock += pale * (.024 + .035 * seam) * vec3(1.,.90,.71);
        float tide = 1. - smoothstep(1.3, 4.4, vWorld.y + 1.1 * grain.r + .45 * grit);
        float line = (1. - smoothstep(.08, .33, abs(vWorld.y + .56 * grain.b - 1.7))) * smoothstep(.3,.61,grain.g);
        float bounce = exp(-max(vWorld.y, 0.) * .108) * (1. - .57 * abs(n.y));
        rock = mix(rock, rock * vec3(.38, .70, .77), tide) + vec3(.004,.086,.105) * bounce;
        rock += vec3(.033,.046,.044) * line;
        float wetGlint = pow(max(dot(n, normalize(sun + normalize(cameraPosition - vWorld))), 0.), 35.);
        rock += wetGlint * tide * vec3(.16, .31, .32);
        float haze = smoothstep(100., 295., distance(vWorld, cameraPosition));
        gl_FragColor = vec4(mix(rock, vec3(.50, .59, .55), haze * .67), 1.);
        ${OUTPUT}
      }
    `,
  });
}

function distantIslands(center: THREE.Vector3): THREE.BufferGeometry {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const rand = createSeededRandom(33081);
  const ridge = new THREE.Color(0x8ba6a3), haze = new THREE.Color(0xc3cfbc), color = new THREE.Color();
  for (let island = 0; island < 12; island++) {
    const bearing = (island + 0.3 * rand()) / 12 * Math.PI * 2;
    const radius = 350 + rand() * 230, span = .13 + .24 * rand(), height = 7 + 28 * rand();
    const phase = rand() * 20, start = positions.length / 3;
    const divisions = 38;
    for (let i = 0; i <= divisions; i++) {
      const t = i / divisions, theta = bearing + (t - .5) * span;
      const envelope = Math.pow(Math.max(0, Math.sin(t * Math.PI)), .76);
      const profile = .58 + .24 * Math.sin(13 * t + phase) + .105 * Math.cos(27 * t) + .045 * Math.sin(61 * t);
      for (let row = 0; row < 3; row++) {
        const r = radius - row * 12;
        positions.push(center.x + Math.cos(theta) * r, row === 2 ? -.4 : height * envelope * profile * (row === 1 ? .42 : 1), center.z + Math.sin(theta) * r);
        color.copy(ridge).lerp(haze, 0.17 + 0.23 * row + 0.08 * Math.sin(t * 20 + phase));
        colors.push(color.r, color.g, color.b);
      }
      if (i < divisions) {
        const v = start + i * 3;
        indices.push(v, v + 1, v + 3, v + 3, v + 1, v + 4, v + 1, v + 2, v + 4, v + 4, v + 2, v + 5);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

function shoreMask(rings: CaveRing[], ctx: WorldMountContext) {
  const extent = new THREE.Box2();
  for (let j = 0; j < 40; j++) {
    const p = ctx.sampleFrame(j / 40).position;
    extent.expandByPoint(new THREE.Vector2(p.x, p.z));
  }
  extent.expandByScalar(65);
  const span = extent.getSize(new THREE.Vector2());
  const size = 160, data = new Uint8Array(size * size * 4);
  for (const ring of rings) {
    const radius = ring.halfWidth + 4;
    const x = (ring.center.x - extent.min.x) / span.x * size - .5;
    const y = (ring.center.z - extent.min.y) / span.y * size - .5;
    const dx = size * radius / span.x, dy = size * radius / span.y;
    const daylight = 0.48 * Math.exp(-(((ring.t - 0.27) / .07) ** 2)) + .58 * Math.exp(-(((ring.t - .69) / .09) ** 2));
    for (let j = Math.max(0, Math.floor(y - dy)); j <= Math.min(size - 1, Math.ceil(y + dy)); j++) {
      for (let i = Math.max(0, Math.floor(x - dx)); i <= Math.min(size - 1, Math.ceil(x + dx)); i++) {
        const q = ((i - x) / dx) ** 2 + ((j - y) / dy) ** 2;
        const cover = (1 - THREE.MathUtils.smoothstep(q, .26, 1)) * (1 - daylight);
        const idx = (j * size + i) * 4;
        data[idx] = Math.max(data[idx], Math.round(255 * cover));
      }
    }
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  function bake(objects: readonly THREE.Object3D[]) {
    // Project the actual rock/boat/pier waterline once. A small distance field then
    // gives both the contact shadow and the shallow-water fringe without shadow maps.
    const distance = new Float32Array(size * size).fill(size);
    const bounds = new THREE.Box3(), instance = new THREE.Matrix4(), transform = new THREE.Matrix4();
    const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const a = new THREE.Vector2(), b = new THREE.Vector2();
    function line() {
      const x = (a.x - extent.min.x) / span.x * size, y = (a.y - extent.min.y) / span.y * size;
      const dx = (b.x - a.x) / span.x * size, dy = (b.y - a.y) / span.y * size;
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
      for (let j = 0; j <= steps; j++) {
        const ix = Math.floor(x + dx * j / steps), iy = Math.floor(y + dy * j / steps);
        if (ix >= 0 && ix < size && iy >= 0 && iy < size) distance[iy * size + ix] = 0;
      }
    }
    for (const object of objects) {
      object.updateWorldMatrix(true, true);
      object.traverse(part => {
        if (!(part instanceof THREE.Mesh)) return;
        const geo = part.geometry, pos = geo.getAttribute('position');
        if (!pos) return;
        if (!geo.boundingBox) geo.computeBoundingBox();
        const instances = part instanceof THREE.InstancedMesh ? part.count : 1;
        for (let k = 0; k < instances; k++) {
          transform.copy(part.matrixWorld);
          if (part instanceof THREE.InstancedMesh) {
            part.getMatrixAt(k, instance);
            transform.multiply(instance);
          }
          bounds.copy(geo.boundingBox!).applyMatrix4(transform);
          if (bounds.min.y > 1.6 || bounds.max.y < -.8) continue;
          const elements = geo.index?.count ?? pos.count;
          const step = 3 * Math.max(1, Math.ceil(elements / (3 * 2600)));
          for (let i = 0; i + 2 < elements; i += step) {
            for (let v = 0; v < 3; v++) corners[v].fromBufferAttribute(pos, geo.index?.getX(i + v) ?? (i + v)).applyMatrix4(transform);
            let hits = 0;
            for (let e = 0; e < 3; e++) {
              const v = corners[e], w = corners[(e + 1) % 3];
              if ((v.y < .48) === (w.y < .48)) continue;
              const f = (.48 - v.y) / (w.y - v.y);
              (hits++ === 0 ? a : b).set(THREE.MathUtils.lerp(v.x, w.x, f), THREE.MathUtils.lerp(v.z, w.z, f));
            }
            if (hits === 2) line();
          }
        }
      });
    }
    for (const step of [1, -1]) {
      const start = step > 0 ? 1 : size - 2, stop = step > 0 ? size - 1 : 0;
      for (let y = start; y !== stop; y += step) for (let x = start; x !== stop; x += step) {
        const i = y * size + x, row = i - step * size;
        distance[i] = Math.min(distance[i], distance[i - step] + 1, distance[row] + 1,
          distance[row - step] + 1.414, distance[row + step] + 1.414);
      }
    }
    for (let p = 0; p < distance.length; p++) {
      const d = distance[p] * .5 * (span.x + span.y) / size;
      data[p * 4 + 1] = Math.round(255 * (1 - THREE.MathUtils.smoothstep(d, .1, 2.8)));
      data[p * 4 + 2] = Math.round(255 * (1 - THREE.MathUtils.smoothstep(d, 0, 13)));
    }
    texture.needsUpdate = true;
  }
  return { texture, mapping: new THREE.Vector4(extent.min.x, extent.min.y, 1 / span.x, 1 / span.y), bake };
}

function sunlight(uniforms: Record<string, THREE.IUniform>, fragment: string, inside = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...uniforms, horizon: { value: HORIZON }, warm: { value: WARM_HORIZON }, blue: { value: SKY }, sun: { value: SUN } },
    side: inside ? THREE.BackSide : THREE.FrontSide, depthWrite: !inside,
    vertexShader: WORLD_VERTEX,
    fragmentShader: `
      uniform vec3 horizon, warm, blue, sun;
      uniform sampler2D relief;
      varying vec3 vWorld;
      vec3 air(vec3 direction) {
        float height = max(0., direction.y);
        float facing = max(dot(normalize(direction.xz + vec2(.0001)), normalize(sun.xz)), 0.);
        return mix(mix(horizon, warm, facing * .74), blue, pow(clamp(height * 1.75, 0., 1.), .58));
      }
      ${fragment}
    `,
  });
}

export function mountTidepostCoast(parent: THREE.Group, ctx: WorldMountContext) {
  const visibleCoast = new THREE.Group(), guides = new THREE.Group();
  visibleCoast.name = 'Tidepost sea, limestone cavern and offshore islands';
  guides.name = 'Cove tide gauges';
  parent.add(visibleCoast, guides);
  const rings = sampleCave(ctx), relief = reliefTile(), shade = shoreMask(rings, ctx);
  const center = new THREE.Vector3();
  for (let i = 0; i < 16; i++) center.add(ctx.sampleFrame(i / 16).position);
  center.multiplyScalar(1 / 16);
  center.y = 0;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 24, 14), sunlight({ relief: { value: relief } }, `
    void main() {
      vec3 d = normalize(vWorld - cameraPosition);
      float toward = max(dot(d, sun), 0.);
      vec3 col = air(d) + vec3(.57, .28, .09) * pow(toward, 18.);
      vec2 uv = d.xz / max(.09, d.y + .16);
      vec2 sheet = uv * vec2(.16, .53) + vec2(.12*uv.y,0.);
      vec4 wisps = texture2D(relief, sheet);
      float fray = texture2D(relief, sheet * 2.63).b;
      float bank = smoothstep(.60, .79, .55 * wisps.r + .27 * wisps.g + .18 * fray);
      bank *= smoothstep(.012, .10, d.y) * (1. - smoothstep(.36, .72, d.y));
      col = mix(col, mix(vec3(.63, .72, .73), vec3(1.02, .85, .67), pow(toward, 7.)), bank * .46);
      col += vec3(2.1, 1.5, .75) * smoothstep(.99956, .99981, toward) + vec3(.5, .28, .09) * pow(toward, 250.);
      gl_FragColor = vec4(col, 1.);
      ${OUTPUT}
    }
  `, true));
  sky.position.copy(center);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  const time = { value: 0 };
  const water = new THREE.Mesh(new THREE.PlaneGeometry(2100, 2100), sunlight({
    relief: { value: relief }, time, roof: { value: shade.texture }, mapping: { value: shade.mapping },
  }, `
    uniform float time;
    uniform sampler2D roof;
    uniform vec4 mapping;
    void main() {
      vec2 p = vWorld.xz;
      float dist = distance(cameraPosition, vWorld);
      vec2 wind = vec2(.85,.527), transverse = vec2(-wind.y, wind.x);
      float along = dot(p,wind), across = dot(p,transverse);
      vec2 uv = vec2(along * .032, across * .017);
      vec4 swell = texture2D(relief, uv + vec2(time * .005,-time * .0018));
      vec4 ripple = texture2D(relief, vec2(along*.17,across*.048)+vec2(-time*.022,.43));
      float detail = 1. - smoothstep(32.,170.,dist);
      float longPhase = along * .72 + .075 * across + swell.g * 1.86;
      float shortPhase = along * 2.27 - across * .17 + 3.1*swell.r;
      float longWave = sin(longPhase + time * .68) * (1. - smoothstep(.44,2.3,fwidth(longPhase)));
      float shortWave = sin(shortPhase + time * 1.22) * (1. - smoothstep(.44,2.3,fwidth(shortPhase)));
      vec2 slopes = wind * (.052 * longWave + .029 * shortWave * detail + .082*(ripple.b-.5));
      slopes += transverse * ((swell.g-.5)*.032 + (ripple.r-.5)*.042);
      vec3 n = normalize(vec3(slopes.x, 1., slopes.y));
      vec3 eye = normalize(cameraPosition - vWorld);
      float fresnel = .04 + .64 * pow(1. - max(dot(n, eye), 0.), 3.4);
      vec3 reflection = reflect(-eye, n);
      vec3 shore = texture2D(roof, (p - mapping.xy) * mapping.zw).rgb;
      vec3 deep = vec3(.019,.095,.118) * (.89+.2*swell.r);
      vec3 bottom = mix(deep, vec3(.075,.228,.201), shore.b * (.72+.21*swell.g));
      vec3 col = mix(bottom, air(reflection), fresnel);
      float forward = max(dot(normalize(-eye.xz),normalize(sun.xz)),0.);
      float sunlane = pow(max(dot(reflection, sun), 0.), 270.) * pow(forward,34.);
      col += vec3(2.08,1.23,.55)*sunlane;
      col = mix(col, mix(vec3(.004,.041,.066),vec3(.020,.141,.150),swell.r), shore.r * .94);
      col *= 1. - .49 * shore.g;
      float froth = smoothstep(.67,.84,ripple.b*.60+swell.g*.4) * smoothstep(.60,.96,shore.b) * detail;
      col += froth * vec3(.24,.29,.27);
      gl_FragColor = vec4(mix(col, horizon, smoothstep(285., 840., dist) * .79), 1.);
      ${OUTPUT}
    }
  `));
  water.geometry.rotateX(-Math.PI / 2);
  water.position.copy(center);
  const islands = new THREE.Mesh(distantIslands(center), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false }));
  const cave = new THREE.Mesh(caveGeometry(rings, ctx.trackLength * (EXIT - MOUTH)), caveMaterial(relief));
  cave.name = 'Intertidal limestone with two roof windows';
  visibleCoast.add(sky, water, islands, cave);

  const scans: THREE.Texture[] = [];
  let disposed = false;
  if (typeof document !== 'undefined' && ctx.renderer) {
    const base = new URL('./assets/coaster-world/', document.baseURI);
    for (const [file, sampler, ready] of [['sandstone-grain.webp', 'scan', 'grainReady'], ['sandstone-normal.webp', 'scanNormal', 'normalsReady']]) {
      new THREE.TextureLoader().load(new URL(file, base).href, texture => {
        if (disposed) { texture.dispose(); return; }
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.colorSpace = sampler === 'scan' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        scans.push(texture);
        cave.material.uniforms[sampler].value = texture;
        cave.material.uniforms[ready].value = 1;
      }, undefined, () => { /* The relief tile also works when playing without the scans. */ });
    }
  }

  const rand = createSeededRandom(22193), stamp = new THREE.Object3D();
  const tideShells = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: .64, metalness: .13 }), 108);
  const shellColors = [0x505d58, 0x536e6d, 0x344f59, 0x76887a];
  for (let cluster = 0; cluster < 18; cluster++) {
    const ring = rings[Math.floor(rand() * rings.length)], side = rand() > .47 ? 1 : -1;
    for (let j = 0; j < 6; j++) {
      const y = 0.37 + rand() * 1.15;
      const arc = Math.asin(Math.pow((y + 2.3) / (ring.crown + 2.3), 1 / .87));
      const angle = side > 0 ? arc : Math.PI - arc;
      const bed = Math.sin(23 * ring.t + 3 * angle) + .48 * Math.sin(47 * ring.t - 7 * angle);
      const ledge = ring.offset + Math.cos(angle) * (ring.halfWidth + bed - .05);
      stamp.position.copy(ring.center).addScaledVector(ring.right, ledge);
      const along = (rand() - .5) * 1.3;
      stamp.position.x += ring.right.z * along;
      stamp.position.z -= ring.right.x * along;
      stamp.position.y = y;
      stamp.rotation.set(0, -Math.atan2(ring.right.z, ring.right.x), 0);
      stamp.scale.set(.085 + rand() * .11, .12 + rand() * .16, .12 + rand() * .16);
      stamp.updateMatrix();
      const i = 6 * cluster + j;
      tideShells.setMatrixAt(i, stamp.matrix);
      tideShells.setColorAt(i, new THREE.Color(shellColors[i % shellColors.length]));
    }
  }
  visibleCoast.add(tideShells);

  // Two small gauges stand clear of the car even when the environment is removed for passthrough.
  const gauges = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 10);
  for (let i = 0; i < 2; i++) {
    const f = ctx.sampleFrame(i === 0 ? MOUTH + .009 : EXIT - .012);
    const p = f.position.clone().addScaledVector(f.binormal, i === 0 ? 4.8 : -4.8);
    for (let band = 0; band < 5; band++) {
      stamp.position.copy(p);
      stamp.position.y += -.44 + band * .17;
      stamp.rotation.set(0, Math.atan2(f.binormal.z, -f.binormal.x), 0);
      stamp.scale.set(.13, .17, .13);
      stamp.updateMatrix();
      gauges.setMatrixAt(i * 5 + band, stamp.matrix);
      gauges.setColorAt(i * 5 + band, new THREE.Color(band % 2 ? 0xdf7442 : 0xf1dfbf));
    }
  }
  guides.add(gauges);
  visibleCoast.visible = !ctx.mrMode;
  return {
    bakeForeshore() { shade.bake(parent.children.filter(group => group !== visibleCoast && group !== guides)); },
    update(dt: number, _u: number, reducedMotion: boolean) {
      if (!reducedMotion && visibleCoast.visible) time.value += dt;
    },
    setMrMode(enabled: boolean) { visibleCoast.visible = !enabled; },
    dispose() {
      disposed = true;
      parent.remove(visibleCoast, guides);
      for (const mesh of [sky, water, islands, cave, tideShells, gauges]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      tideShells.dispose();
      gauges.dispose();
      relief.dispose();
      shade.texture.dispose();
      for (const texture of scans) texture.dispose();
    },
  };
}
