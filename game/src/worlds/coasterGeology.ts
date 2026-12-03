import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import type { WorldMountContext } from '../core/worldTypes.ts';

const ASSETS = './assets/coaster-world/';
const UP = new THREE.Vector3(0, 1, 0);
const SAND = [0xc69f7b, 0xb4987c, 0xc09f7e, 0xc9ab89, 0xbe9c79, 0xb89979, 0xa88d72, 0xc5a788];
const paint = new THREE.Color();

function noise(x: number, seed = 0): number {
  return Math.sin(x * 2.13 + seed) * .42 + Math.sin(x * 5.1 + seed * 2.2) * .31 + Math.sin(x * 9.2 - seed * 4) * .15;
}

interface Quarry {
  vertices: number[];
  colors: number[];
  uv: number[];
}

function triangle(out: Quarry, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: number, tone: number) {
  const ab = new THREE.Vector3().subVectors(b, a), ac = new THREE.Vector3().subVectors(c, a);
  const normal = ab.cross(ac);
  const ax = Math.abs(normal.x), ay = Math.abs(normal.y), az = Math.abs(normal.z);
  paint.setHex(color).multiplyScalar(tone);
  for (const p of [a, b, c]) {
    out.vertices.push(p.x, p.y, p.z);
    out.colors.push(paint.r, paint.g, paint.b);
    if (ay > ax && ay > az) out.uv.push(p.x / 4, p.z / 4);
    else if (ax > az) out.uv.push(p.z / 4, p.y / 4);
    else out.uv.push(p.x / 4, p.y / 4);
  }
}

function substrate(out: Quarry) {
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.Float32BufferAttribute(out.vertices, 3));
  result.setAttribute('color', new THREE.Float32BufferAttribute(out.colors, 3));
  result.setAttribute('uv', new THREE.Float32BufferAttribute(out.uv, 2));
  toCreasedNormals(result, Math.PI / 3);
  result.computeBoundingSphere();
  return result;
}

function emptyQuarry(): Quarry { return { vertices: [], colors: [], uv: [] }; }

function horizontalAt(ctx: WorldMountContext, u: number) {
  const sample = ctx.sampleFrame(u);
  const forward = new THREE.Vector3(sample.tangent.x, 0, sample.tangent.z).normalize();
  const right = forward.clone().cross(UP);
  return { position: sample.position.clone(), right, forward, yaw: Math.atan2(-forward.x, -forward.z) };
}

// A broad eroded bridge with two tidal feet, a scalloped soffit and a pitched upper ledge.
// The hole is modelled all the way through the depth of the formation.
function seaArch(trackY: number) {
  const out = emptyQuarry();
  const slices = 48;
  const station: THREE.Vector3[][] = [];
  const points = [
    // radial distance from the opening, depth, undulation seed
    [0, -.90, .14], [.12, -1.08, .39], [.62, -1.11, .68], [1, -.72, .86], [1.04, -.22, .98],
    [1.01, .46, .72], [.86, 1, .63], [.59, 1.15, .53], [.24, 1.05, .35], [.02, .77, .20],
    [-.035, .25, .12], [0, -.29, .10],
  ];
  const floor = -trackY - 2.4;
  for (let i = 0; i <= slices; i++) {
    const t = i / slices * 1.54 - .27;
    const angle = THREE.MathUtils.clamp(t, 0, 1) * Math.PI;
    const leg = (t < 0 ? -t : t > 1 ? t - 1 : 0) / .27;
    const rimX = 10.4 + .54 * noise(angle, 3) + leg * 2.3;
    const rimY = 8.8 + .56 * noise(angle, 7);
    const taper = 1 + .33 * Math.cos(angle) - .20 * Math.sin(2 * angle);
    station.push(points.map(([radial, depth, offset]) => {
      const n = noise(angle * 1.4 + depth * .4, offset);
      const x = Math.cos(angle) * (rimX + radial * (8.5 + n * 2.8) * taper) + Math.sin(angle) * 1.55 + 1.4 * Math.sin(2.3 * angle) * (1 - leg);
      const y = Math.sin(angle) * (rimY + radial * (5.7 + n * 1.5)) + leg * floor + depth * .38 + n * .67 * (1 - leg) + 1.08 * Math.sin(2 * angle) - .66 * Math.sin(4 * angle + depth * .8) * Math.sin(angle);
      const z = depth * (3.8 + 1.2 * Math.cos(angle * 1.8) + .6 * noise(angle, offset)) + Math.sin(angle * 2) * 1.4;
      return new THREE.Vector3(x, y, z);
    }));
  }
  for (let i = 1; i <= slices; i++) {
    const left = station[i - 1], right = station[i];
    for (let j = 0; j < points.length; j++) {
      const k = (j + 1) % points.length;
      const a = left[j], b = right[j], c = right[k], d = left[k];
      const meanY = (a.y + b.y + c.y + d.y) / 4 + trackY;
      // Wet feet under oxidised sandstone, with lighter bands where the roof has weathered.
      const band = Math.floor(meanY * .65 + .3 * Math.sin((a.x + c.x) * .14));
      const color = meanY < 1.3 ? 0x697267 : j >= 9 || j === 0 ? 0xb49a7e : SAND[(band % 8 + 8) % 8];
      const tone = .94 + .075 * noise(i * .21, j * .08) + (j === 4 ? .05 : 0);
      triangle(out, a, b, c, color, tone);
      triangle(out, a, c, d, color, tone);
    }
  }
  return substrate(out);
}

interface Stratum {
  u: number;
  side: number;
  distance: number;
  width: number;
  depth: number;
  height: number;
  tilt: number;
}

const SHORES: Stratum[] = [
  { u: .325, side: -1, distance: 35, width: 15, depth: 24, height: 15, tilt: -.10 },
  { u: .36, side: 1, distance: 44, width: 18, depth: 35, height: 32, tilt: .12 },
  { u: .395, side: -1, distance: 52, width: 24, depth: 30, height: 24, tilt: .07 },
  { u: .432, side: 1, distance: 38, width: 14, depth: 30, height: 27, tilt: -.13 },
  { u: .462, side: -1, distance: 38, width: 13, depth: 22, height: 22, tilt: -.13 },
  { u: .502, side: 1, distance: 40, width: 16, depth: 39, height: 31, tilt: .08 },
  { u: .537, side: -1, distance: 60, width: 24, depth: 41, height: 33, tilt: .17 },
  { u: .573, side: 1, distance: 42, width: 14, depth: 26, height: 29, tilt: -.10 },
  { u: .602, side: -1, distance: 36, width: 12, depth: 32, height: 23, tilt: -.09 },
  { u: .625, side: 1, distance: 54, width: 21, depth: 37, height: 26, tilt: .11 },
];

// The local x/z values give half-width and half-length. Each step is a recognisable bedding plane.
function layeredHeadland(out: Quarry, matrix: THREE.Matrix4, width: number, depth: number, height: number, seed: number, tilt: number) {
  const spine = [
    [-.025, 1.34], [.047, 1.18], [.085, 1.05], [.15, .88], [.226, .84], [.262, .81], [.33, .80],
    [.393, .77], [.414, .78], [.50, .71], [.56, .695], [.64, .69], [.69, .66], [.76, .63], [.85, .61], [.95, .53], [1, .45],
  ];
  const sides = 28;
  const rings = spine.map(([h, baseRadius], band) => Array.from({ length: sides }, (_, i) => {
    const a = i / sides * Math.PI * 2;
    const promontory = .5 + .5 * Math.cos(a + seed * 1.35);
    const toe = Math.max(0, 1 - h * 7);
    const brokenFace = 1 + .13 * Math.cos(a * 3 + seed) + .09 * Math.sin(5 * a + seed * 1.7)
      + .048 * Math.sin(a * 9 - h * 3) - .095 * Math.cos(a * 2 - h * 2.1 + seed);
    // Windward cliffs shear away sharply. Sheltered sides spread into low rock platforms.
    const r = THREE.MathUtils.lerp(baseRadius, .91 + .065 * Math.cos(a * 5 + seed * 1.4), h * promontory ** 2 * .80)
      + Math.sin(a * 4 - h * 7 + seed * 2) * .052 + toe * promontory * .22;
    const x = Math.cos(a) * width * r * brokenFace + h * width * (tilt + .19 * Math.cos(seed));
    const z = Math.sin(a) * depth * r * brokenFace + h * depth * .12 * Math.sin(seed);
    const dip = Math.sin(a + seed) * height * .065 + .6 * Math.cos(a * 4 + band * .17);
    const scarp = height * THREE.MathUtils.smoothstep(h, .48, 1) * (.27 * promontory + .13 * Math.sin(3 * a + seed));
    const y = h * height + dip * THREE.MathUtils.smoothstep(h, 0, .25) + height * .05 * Math.sin(h * Math.PI) * Math.sin(h * 4 + seed) - scarp - 1.45;
    return new THREE.Vector3(x, y, z).applyMatrix4(matrix);
  }));
  for (let level = 1; level < spine.length; level++) {
    const low = rings[level - 1], high = rings[level];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides, tone = .91 + .10 * Math.sin(i * 1.7 + seed) + .03 * Math.sin(level + seed);
      const color = level === 1 ? 0x738073 : level === 2 ? 0x9b967e : SAND[(level + Math.floor(seed)) % 8];
      triangle(out, low[i], high[i], high[j], color, tone);
      triangle(out, low[i], high[j], low[j], color, tone);
    }
  }
  const top = rings[rings.length - 1], center = new THREE.Vector3();
  for (const v of top) center.add(v);
  center.divideScalar(top.length);
  center.y += height * .028;
  for (let i = 0; i < sides; i++) triangle(out, top[i], center, top[(i + 1) % sides], 0xb59c7c, 1);
}

// Intersect the actual sandstone triangles with mean sea level. A narrow, translucent
// strip on either side of that contour adds a contact shadow and broken backwash.
function tideLine(surfaces: THREE.Mesh[], time: { value: number }) {
  const vertices: number[] = [], distances: number[] = [];
  const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const hits = [new THREE.Vector3(), new THREE.Vector3()];
  for (const object of surfaces) {
    object.updateMatrixWorld(true);
    const positions = object.geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i += 3) {
      for (let j = 0; j < 3; j++) p[j].fromBufferAttribute(positions, i + j).applyMatrix4(object.matrixWorld);
      let found = 0;
      for (let j = 0; j < 3; j++) {
        const a = p[j], b = p[(j + 1) % 3];
        if ((a.y > 0) === (b.y > 0)) continue;
        hits[found++].lerpVectors(a, b, -a.y / (b.y - a.y));
      }
      if (found !== 2) continue;
      const [a, b] = hits, length = Math.hypot(b.x - a.x, b.z - a.z);
      if (length < .018) continue;
      const dx = (b.z - a.z) / length, dz = (a.x - b.x) / length;
      const rim = 2.25;
      for (const [end, offset] of [[a, -rim], [b, -rim], [b, rim], [a, -rim], [b, rim], [a, rim]] as const) {
        vertices.push(end.x + dx * offset, .039, end.z + dz * offset);
        distances.push(offset);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('coastOffset', new THREE.Float32BufferAttribute(distances, 1));
  geometry.computeBoundingSphere();
  const material = new THREE.ShaderMaterial({
    uniforms: { ebbTime: time }, side: THREE.DoubleSide, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    vertexShader: `attribute float coastOffset;
      varying float vOffset;
      varying vec2 vCoast;
      void main() {
        vOffset = coastOffset; vCoast = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `uniform float ebbTime;
      varying float vOffset;
      varying vec2 vCoast;
      void main() {
        float distanceFromFoot = abs(vOffset);
        float froth = .5 + .3 * sin(dot(vCoast, vec2(.62, .49))) + .2 * sin(dot(vCoast, vec2(1.29, -.75)));
        float pulse = .5 + .5 * sin(ebbTime * .66 + dot(vCoast, vec2(.14,.18)));
        float breaker = .28 + .36 * pulse + .15 * sin(dot(vCoast, vec2(1.7, 1.47)));
        float foam = exp(-abs(distanceFromFoot - breaker) * 9.5) * smoothstep(.37, .8, froth);
        float wash = (1. - smoothstep(.06, 1.65, distanceFromFoot)) * (.55 + .30 * froth);
        vec3 color = mix(vec3(.018, .115, .105), vec3(.74, .80, .69), foam);
        float alpha = wash * .52 + foam * .44;
        gl_FragColor = vec4(color, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  material.forceSinglePass = true;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Backwash along waterline';
  return mesh;
}

// Thin, uneven bedding cuts through the authored escarpments continuously across mesh faces.
// The physical crack relief and grain come from the accompanying photographed sandstone tile.
function shorelineMaterial() {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92, side: THREE.DoubleSide });
  material.normalScale.set(.61, .61);
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStratum;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStratum = (modelMatrix * vec4(transformed, 1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStratum;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 shore = vStratum.xz;
        float dip = .36 * sin(dot(shore, vec2(.097, .062))) + .57 * sin(dot(shore, vec2(.026, -.075)));
        float fold = vStratum.y + dip + .16 * sin(dot(shore, vec2(.29, .16)) + .12 * vStratum.y);
        float interruption = smoothstep(-.40, .48, sin(dot(shore, vec2(.105, -.057))) + .4 * sin(vStratum.y * .51));
        float parting = pow(.5 + .5 * sin(fold * 4.2 + .62 * sin(fold * 1.21)), 9.);
        float shellBed = pow(.5 + .5 * sin(fold * 1.53 + .21 * sin(shore.x * .24)), 4.);
        float wet = 1. - smoothstep(.25, 1.65, vStratum.y + .18 * sin(shore.x * .53) + .23 * cos(shore.y * .36));
        diffuseColor.rgb *= (1. + .085 * shellBed - .145 * parting * interruption);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.55, .65, .59), wet);
      `);
  };
  return material;
}

type Pose = { u: number; side: number; offset: number; width: number; height: number; depth: number; yaw: number };
type GeometryList = THREE.BufferGeometry[];

// Merges the pieces by paint into one vertex-coloured draw call, preserving a separate waving arm.
function painted(part: GeometryList, source: THREE.BufferGeometry, color: number, p: number[], size: number[], rot = [0, 0, 0]) {
  const geo = source.index ? source.toNonIndexed() : source;
  if (geo !== source) source.dispose();
  geo.deleteAttribute('uv');
  geo.clearGroups();
  geo.scale(size[0], size[1], size[2]);
  geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])));
  geo.translate(p[0], p[1], p[2]);
  paint.setHex(color);
  const count = geo.getAttribute('position').count, colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([paint.r, paint.g, paint.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  part.push(geo);
}

function combine(parts: GeometryList) {
  const combined = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return combined;
}

function courier() {
  const body: GeometryList = [], hand: GeometryList = [];
  const cream = 0xffe6b6, ink = 0x202f34, enamel = 0x256d73, cherry = 0xc65039, leather = 0x925432;
  const round = () => new THREE.SphereGeometry(1, 14, 9);
  const box = () => new THREE.BoxGeometry(1, 1, 1);
  painted(body, new THREE.CylinderGeometry(.94, .79, .18, 16), enamel, [0, .03, 0], [1, 1, .83]);
  painted(body, new THREE.CylinderGeometry(.92, .91, .035, 16), 0xbc8b60, [0, .135, 0], [1, 1, .83]);
  const profile = [[0, -.70], [.43, -.70], [.52, -.62], [.54, -.40], [.53, .22], [.50, .40], [.34, .55], [.28, .68], [.28, .81], [0, .81]];
  painted(body, new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 24), cream, [0, 1.04, 0], [1, 1, .92]);
  // Enamel band, soft peaked cap and metal postal badge.
  painted(body, new THREE.CylinderGeometry(.305, .305, .095, 20), cherry, [0, 1.78, 0], [1, 1, .93]);
  painted(body, round(), enamel, [-.025, 1.91, -.015], [.44, .17, .40], [0, 0, -.11]);
  painted(body, round(), ink, [.04, 1.82, .27], [.37, .044, .27]);
  painted(body, round(), 0xf5c273, [.035, 1.93, .345], [.095, .08, .026]);
  for (const side of [-1, 1]) {
    painted(body, round(), ink, [side * .174, 1.32, .467], [.045, .064, .029]);
    painted(body, round(), 0xe18e70, [side * .28, 1.19, .422], [.059, .029, .021]);
    painted(body, round(), ink, [side * .25, .26, .10], [.19, .14, .28]);
  }
  // Little crescent grin and a cross-body satchel that reads from across the rail.
  painted(body, new THREE.TorusGeometry(.071, .015, 5, 10, Math.PI), ink, [0, 1.19, .491], [1, .74, 1], [0, 0, Math.PI]);
  painted(body, box(), leather, [-.055, .83, .476], [.081, .98, .028], [0, 0, -.61]);
  painted(body, box(), cherry, [-.38, .63, .36], [.46, .36, .19], [0, .36, -.065]);
  painted(body, box(), 0xe9a36a, [-.365, .74, .447], [.45, .104, .035], [0, .36, -.065]);
  painted(body, round(), cream, [-.52, .91, .085], [.125, .19, .13], [0, 0, -.3]);
  painted(hand, round(), cream, [.13, .15, 0], [.126, .27, .13], [0, 0, -.55]);
  painted(hand, round(), cream, [.245, .34, 0], [.145, .125, .14]);
  return { body: combine(body), hand: combine(hand) };
}

// Enamel railway distance boards. The digits and m unit are geometry so they also work offline in XR.
function distanceBoard(metres: number) {
  const parts: GeometryList = [], cream = 0xf5dfa9, green = 0x285358;
  const box = (color: number, pos: number[], scale: number[]) => painted(parts, new THREE.BoxGeometry(1, 1, 1), color, pos, scale);
  box(green, [0, .5, 0], [.12, 1.75, .12]);
  box(green, [0, 1.57, 0], [1.47, .83, .13]);
  box(cream, [0, 1.57, .075], [1.365, .72, .032]);
  box(0xa94f38, [0, 1.90, .10], [1.31, .045, .03]);
  const paths = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
  const bars: [string, number, number, boolean][] = [
    ['a', 0, .185, true], ['g', 0, 0, true], ['d', 0, -.185, true],
    ['b', .096, .096, false], ['c', .096, -.096, false], ['f', -.096, .096, false], ['e', -.096, -.096, false],
  ];
  const digits = String(metres);
  for (let i = 0; i < digits.length; i++) {
    for (const [id, dx, dy, horizontal] of bars) {
      if (paths[Number(digits[i])].includes(id)) {
        box(green, [-.46 + .29 * i + dx, 1.56 + dy, .111], horizontal ? [.183, .045, .026] : [.045, .156, .026]);
      }
    }
  }
  // Lower-case m and two retaining rivets.
  for (const x of [.36, .44, .52]) box(green, [x, 1.45, .112], [.033, .14, .021]);
  box(green, [.44, 1.515, .112], [.174, .035, .021]);
  for (const x of [-.622, .622]) painted(parts, new THREE.SphereGeometry(1, 6, 4), 0xa47f50, [x, 1.57, .116], [.034, .034, .026]);
  return combine(parts);
}

// The anchors are placed against the whole rail loop. Headlands and scan instances
// also compare their footprint with other stretches which double back into this channel.
function clearShore(center: THREE.Vector3, radius: number, route: THREE.Vector3[]) {
  return route.every(p => (p.x - center.x) ** 2 + (p.z - center.z) ** 2 > radius ** 2);
}

function scannedPoses(): Pose[] {
  return Array.from({ length: 24 }, (_, i) => {
    const stack = i % 4 === 0;
    return {
      u: .326 + i * .0132, side: i % 2 ? -1 : 1, offset: stack ? 34 + 5 * Math.sin(i) : 20 + 4 * Math.cos(i),
      width: stack ? 13 + (i % 3) : 4.5 + (i % 5) * .8, height: stack ? 13 + (i % 5) : 2.5 + (i % 6) * .5,
      depth: stack ? 9.4 : 3.6 + (i % 4) * .8, yaw: i * 1.27,
    };
  });
}

/** The sediment shelf, see-through sea arch and milk-postmaster who waves alongside the station. */
export function mountCoasterGeology(parent: THREE.Group, ctx: WorldMountContext) {
  const group = new THREE.Group(), coast = new THREE.Group();
  group.name = 'Tidepost geology and harbour couriers';
  coast.name = 'Tidal shelves and scanned shore';
  group.add(coast);
  parent.add(group);
  const ownedGeometries = new Set<THREE.BufferGeometry>();
  const ownedMaterials = new Set<THREE.Material>();
  const ownedTextures = new Set<THREE.Texture>();
  const instances: THREE.InstancedMesh[] = [];
  let disposed = false;
  const rocks = shorelineMaterial();
  const enamel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .57, metalness: .07 });
  ownedMaterials.add(rocks);
  ownedMaterials.add(enamel);

  const portal = horizontalAt(ctx, .47);
  const arch = new THREE.Mesh(seaArch(portal.position.y), rocks);
  arch.name = 'Needle Eye | traversable sea arch';
  arch.position.copy(portal.position);
  arch.rotation.y = portal.yaw;
  coast.add(arch);
  ownedGeometries.add(arch.geometry);
  const route = Array.from({ length: 200 }, (_, i) => ctx.sampleFrame(i / 200).position.clone());
  const bank = emptyQuarry(), intertidal: THREE.Mesh[] = [arch];
  const ebb = { value: 0 };
  const helper = new THREE.Object3D();
  for (const [idx, shore] of SHORES.entries()) {
    const f = horizontalAt(ctx, shore.u);
    const center = f.position.clone().addScaledVector(f.right, shore.side * shore.distance);
    center.y = 0;
    const radius = Math.max(shore.width, shore.depth) * 1.18 + 5;
    // The clearance radius is conservative for flattened headlands on tight bends.
    for (let attempt = 0; attempt < 4 && !clearShore(center, radius, route); attempt++) {
      center.addScaledVector(f.right, shore.side * 8);
    }
    if (!clearShore(center, radius, route)) continue;
    helper.position.copy(center);
    helper.rotation.set(0, f.yaw + .11 * Math.sin(idx), 0);
    helper.updateMatrix();
    layeredHeadland(bank, helper.matrix, shore.width, shore.depth, shore.height, idx + .6, shore.tilt);
  }
  // Low tidal benches meet both feet of the arch, shaped away from the rail opening.
  for (const side of [-1, 1]) {
    helper.position.copy(portal.position).addScaledVector(portal.right, side * 17.4);
    helper.position.y = 0;
    helper.rotation.set(0, portal.yaw + side * .22, 0);
    helper.updateMatrix();
    layeredHeadland(bank, helper.matrix, 7.4, 9.1, side === 1 ? 4.1 : 3.5, side + 9.4, -.16);
  }
  if (bank.vertices.length) {
    const headlands = new THREE.Mesh(substrate(bank), rocks);
    headlands.name = 'Bedded sandstone headlands';
    coast.add(headlands);
    ownedGeometries.add(headlands.geometry);
    intertidal.push(headlands);
  }
  const ebbLine = tideLine(intertidal, ebb);
  coast.add(ebbLine);
  ownedGeometries.add(ebbLine.geometry);
  ownedMaterials.add(ebbLine.material);
  // A pair of true chainage marks gives riders a scale reference as the coast accelerates.
  for (const [position, side] of [[.334, 1], [.595, -1]]) {
    const metres = Math.round(ctx.trackLength * position / 10) * 10;
    const f = horizontalAt(ctx, metres / ctx.trackLength);
    const board = new THREE.Mesh(distanceBoard(metres), enamel);
    board.name = `Sandstone railway | ${metres} m`;
    board.position.copy(f.position).addScaledVector(f.right, side * 4.1);
    board.position.y -= .72;
    board.rotation.y = f.yaw - side * .18;
    ownedGeometries.add(board.geometry);
    group.add(board);
  }
  const model = courier();
  ownedGeometries.add(model.body);
  ownedGeometries.add(model.hand);
  const waving: { arm: THREE.Mesh; u: number; mirror: number }[] = [];
  for (const [u, side] of [[.025, 1], [.935, -1]]) {
    const f = horizontalAt(ctx, u), post = new THREE.Group();
    post.name = 'Milk-postmaster at the tramway';
    post.position.copy(f.position).addScaledVector(f.right, side * 5.1);
    post.position.y -= .8;
    const toward = f.forward.clone().multiplyScalar(-.72).addScaledVector(f.right, -.65 * side);
    post.rotation.y = Math.atan2(toward.x, toward.z);
    post.scale.setScalar(1.55);
    const figure = new THREE.Mesh(model.body, enamel), arm = new THREE.Mesh(model.hand, enamel);
    arm.position.set(.47, 1.19, .03);
    post.add(figure, arm);
    const pilingHeight = Math.max(1, post.position.y + .75);
    const pilingGeo = new THREE.CylinderGeometry(.38, .46, pilingHeight, 10);
    const piling = new THREE.Mesh(pilingGeo, new THREE.MeshStandardMaterial({ color: 0x836d59, roughness: .85 }));
    piling.position.set(post.position.x, post.position.y - pilingHeight / 2, post.position.z);
    coast.add(piling);
    ownedGeometries.add(pilingGeo);
    ownedMaterials.add(piling.material);
    group.add(post);
    waving.push({ arm, u, mirror: side });
  }

  if (typeof document !== 'undefined' && typeof document.createElementNS === 'function') {
    const base = new URL(ASSETS, document.baseURI).href;
    new THREE.TextureLoader().load(base + 'sandstone-grain.webp', texture => {
      if (disposed) { texture.dispose(); return; }
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(4, ctx.renderer?.capabilities.getMaxAnisotropy() ?? 1);
      ownedTextures.add(texture);
      rocks.map = texture;
      rocks.needsUpdate = true;
    }, undefined, () => { /* The geometry and bedding remain fully visible offline. */ });
    new THREE.TextureLoader().load(base + 'sandstone-normal.webp', texture => {
      if (disposed) { texture.dispose(); return; }
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.colorSpace = THREE.NoColorSpace;
      ownedTextures.add(texture);
      rocks.normalMap = texture;
      rocks.needsUpdate = true;
    }, undefined, () => { /* Transport and navigation are independent of the optional relief map. */ });
    const poses = scannedPoses();
    const loadScans = async () => {
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      if (disposed) return;
      const gltf = new GLTFLoader();
      await Promise.all(['tidal-ledge.glb', 'tidal-boulder.glb'].map(async (file, type) => {
        const loaded = await gltf.loadAsync(base + file);
        loaded.scene.updateMatrixWorld(true);
        loaded.scene.traverse(object => {
          if (!(object instanceof THREE.Mesh)) return;
          const material = object.material as THREE.MeshStandardMaterial;
          const texture = material.map;
          if (disposed) {
            object.geometry.dispose();
            texture?.dispose();
            material.dispose();
            return;
          }
          const geometry = object.geometry;
          geometry.applyMatrix4(object.matrixWorld);
          geometry.computeBoundingBox();
          const bounds = geometry.boundingBox!, dims = bounds.getSize(new THREE.Vector3()), center = bounds.getCenter(new THREE.Vector3());
          geometry.translate(-center.x, -bounds.min.y, -center.z);
          geometry.scale(1 / Math.max(.01, dims.x), 1 / Math.max(.01, dims.y), 1 / Math.max(.01, dims.z));
          ownedGeometries.add(geometry);
          ownedMaterials.add(material);
          if (texture) ownedTextures.add(texture);
          material.color.setHex(type ? 0xffe7c4 : 0xfad4b4);
          const requested = poses.filter((_, i) => type === 0 ? i % 4 === 0 : i % 4 !== 0);
          const matrices: THREE.Matrix4[] = [];
          for (const spec of requested) {
            const f = horizontalAt(ctx, spec.u);
            const point = f.position.clone().addScaledVector(f.right, spec.side * spec.offset);
            point.y = -.51;
            if (!clearShore(point, Math.hypot(spec.width, spec.depth) * .5 + 5.2, route)) continue;
            helper.position.copy(point);
            helper.rotation.set(0, f.yaw + spec.yaw, 0);
            helper.scale.set(spec.width, spec.height, spec.depth);
            helper.updateMatrix();
            matrices.push(helper.matrix.clone());
          }
          if (type === 1) {
            // Small storm-thrown stones on both wave-cut shelves. Keep the inner fan outside the opening.
            for (let i = 0; i < 16; i++) {
              const side = i % 2 ? 1 : -1, radius = 1.5 + (i % 4) * .5;
              helper.position.copy(portal.position).addScaledVector(portal.right, side * (13.7 + 4 * Math.sin(i * 2.24)));
              helper.position.addScaledVector(portal.forward, Math.sin(i * 1.7) * 8.4);
              helper.position.y = -.28 - .17 * (i % 3);
              helper.rotation.set(0, i * 2.6, 0);
              helper.scale.set(radius * 1.2, radius * (.32 + .07 * (i % 4)), radius);
              helper.updateMatrix();
              matrices.push(helper.matrix.clone());
            }
          }
          if (!matrices.length) return;
          const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
          mesh.name = type ? 'Tidal pool | scanned boulders' : 'Tidal ledge | scanned outcrops';
          matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
          mesh.computeBoundingSphere();
          coast.add(mesh);
          instances.push(mesh);
        });
      }));
    };
    void loadScans().catch(() => { /* The offline route can use the authored sandstone alone. */ });
  }
  coast.visible = !ctx.mrMode;
  let phase = 0;
  return {
    update(dt: number, u: number, reducedMotion: boolean) {
      phase = (phase + dt) % 360;
      if (!reducedMotion && coast.visible) ebb.value = (ebb.value + dt) % 8192;
      for (const { arm, u: stop, mirror } of waving) {
        const distance = Math.min(Math.abs(stop - u), 1 - Math.abs(stop - u));
        const near = THREE.MathUtils.clamp((.055 - distance) / .03, 0, 1);
        arm.rotation.z = reducedMotion ? -.12 : -.14 + near * (.22 + .26 * Math.sin(phase * 4.6 + mirror));
      }
    },
    setMrMode(enabled: boolean) { coast.visible = !enabled; },
    dispose() {
      disposed = true;
      parent.remove(group);
      for (const instance of instances) instance.dispose();
      for (const geometry of ownedGeometries) geometry.dispose();
      for (const material of ownedMaterials) material.dispose();
      for (const texture of ownedTextures) texture.dispose();
    },
  };
}
