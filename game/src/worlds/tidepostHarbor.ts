import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { WorldMountContext } from '../core/worldTypes.ts';
import { mergeSimpleGeometries } from './shared/trackGeometry.ts';

type Point = [number, number, number];
type Finish = 'paint' | 'metal' | 'lamp' | 'shingle' | 'timber';
export type HarborMaterials = Record<Finish, THREE.Material>;

const CREAM = 0xf2e2b9;
const OCHRE = 0xecc768;
const TEAL = 0x285c60;
const DEEP_TEAL = 0x25484c;
const IRON = 0x465961;
const COPPER = 0xcb945c;
const BRICK = 0xbb6246;
const WOOD = 0x96735b;
const SEA_STONE = 0x84877c;
const HALF_PI = Math.PI / 2;
const VERTICAL = new THREE.Vector3(0, 1, 0);

/** Bake local transforms and paint into a single indexed mesh per finish and culling group. */
export class HarborParts {
  readonly frame = new THREE.Matrix4();
  private readonly pieces = new Map<Finish, { geometry: THREE.BufferGeometry; color: number }[]>();

  put(finish: Finish, color: number, geometry: THREE.BufferGeometry, at: Point = [0, 0, 0], rotate?: Point): void {
    if (rotate) geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotate)));
    geometry.translate(...at);
    geometry.applyMatrix4(this.frame);
    let group = this.pieces.get(finish);
    if (!group) {
      group = [];
      this.pieces.set(finish, group);
    }
    group.push({ geometry, color });
  }

  box(color: number, at: Point, size: Point, finish: Finish = 'paint', rotate?: Point): void {
    this.put(finish, color, new THREE.BoxGeometry(...size), at, rotate);
  }

  cylinder(color: number, at: Point, top: number, bottom: number, height: number, sides = 12, finish: Finish = 'paint', rotate?: Point): void {
    this.put(finish, color, new THREE.CylinderGeometry(top, bottom, height, sides), at, rotate);
  }

  rod(color: number, a: Point, b: Point, radius: number, finish: Finish = 'metal', sides = 6): void {
    const start = new THREE.Vector3(...a);
    const delta = new THREE.Vector3(...b).sub(start);
    const geo = new THREE.CylinderGeometry(radius, radius, delta.length(), sides);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(VERTICAL, delta.normalize()));
    this.put(finish, color, geo, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]);
  }

  finish(root: THREE.Group, materials: Record<Finish, THREE.Material>): void {
    for (const [finish, pieces] of this.pieces) {
      const geometry = mergeSimpleGeometries(pieces.map(p => p.geometry));
      const colors = new Uint8Array(3 * geometry.getAttribute('position').count);
      let index = 0;
      for (const piece of pieces) {
        const pigment = new THREE.Color(piece.color);
        const pos = piece.geometry.getAttribute('position');
        for (let i = 0; i < pos.count; i++) {
          // Broad, coherent variation keeps painted walls and timber from reading as flat swatches.
          const value = .96 + .04 * Math.sin(pos.getX(i) * .63 + pos.getY(i) * .91 + pos.getZ(i) * .23);
          colors[index++] = Math.round(255 * pigment.r * value);
          colors[index++] = Math.round(255 * pigment.g * value);
          colors[index++] = Math.round(255 * pigment.b * value);
        }
        piece.geometry.dispose();
      }
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3, true));
      const mesh = new THREE.Mesh(geometry, materials[finish]);
      mesh.name = root.name + '_' + finish;
      root.add(mesh);
    }
    this.pieces.clear();
  }
}

/** Parallel cross sections and fair, continuous highlights for the carriage and the fishing boats. */
function hull(sections: readonly [number, number, number, number][]): THREE.BufferGeometry {
  const contour = [[-.83, 0], [.83, 0], [1, .25], [.98, .64], [.82, .88], [.46, .98], [0, 1], [-.46, .98], [-.82, .88], [-.98, .64], [-1, .25]];
  const vertices: number[] = [];
  const indices: number[] = [];
  const uvs: number[] = [];
  const length = sections[0][0] - sections[sections.length - 1][0];
  for (let i = 0; i < sections.length; i++) {
    const [z, width, base, crown] = sections[i];
    for (let j = 0; j < contour.length; j++) {
      const [x, y] = contour[j];
      vertices.push(x * width, base + y * (crown - base), z);
      uvs.push((sections[0][0] - z) / length, j / contour.length);
      const a = i * contour.length + j;
      const b = i * contour.length + (j + 1) % contour.length;
      if (i < sections.length - 1) indices.push(a, a + contour.length, b, b, a + contour.length, b + contour.length);
    }
  }
  const end = (sections.length - 1) * contour.length;
  for (let j = 1; j < contour.length - 1; j++) indices.push(0, j, j + 1, end, end + j + 1, end + j);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Small repeating roughness tile for enamel and brushed fittings near the rider's eye. */
function carriageGrain(): THREE.DataTexture {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  let state = 8063;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const grain = (state / 4294967296 - .5) * 23;
      const brush = Math.sin(2 * Math.PI * (y * 13 / size + .14 * Math.sin(x * 2 * Math.PI / size)));
      const value = Math.round(212 + 19 * brush + grain);
      const i = (y * size + x) * 4;
      pixels[i] = pixels[i + 1] = pixels[i + 2] = value;
      pixels[i + 3] = 255;
    }
  }
  const grain = new THREE.DataTexture(pixels, size, size);
  grain.name = 'Tidepost_CarriageRoughness';
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.repeat.set(3, 3);
  grain.magFilter = THREE.LinearFilter;
  grain.minFilter = THREE.LinearMipmapLinearFilter;
  grain.generateMipmaps = true;
  grain.needsUpdate = true;
  return grain;
}

/** Broad sand ripples and fine aggregate are sampled in world metres along the shoreline. */
function beachShingle(): THREE.DataTexture {
  const size = 128;
  const pixels = new Uint8Array(size * size * 4);
  let state = 341;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const noise = state / 4294967296;
      const phase = 2 * Math.PI / size;
      const ripple = Math.sin(phase * (y * 7 + 5 * Math.sin(phase * x * 2)));
      const mica = noise > .947 ? 23 : noise < .17 ? -28 : 0;
      const shade = Math.round(198 + 14 * ripple + 10 * Math.sin(phase * (x * 3 - y)) + 27 * (noise - .5) + mica);
      const index = (y * size + x) * 4;
      pixels[index] = shade;
      pixels[index + 1] = shade - 2;
      pixels[index + 2] = shade - 5;
      pixels[index + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.name = 'Tidepost_BeachAggregate';
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function wharfTimber(): THREE.DataTexture {
  const width = 128, height = 32;
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / width, v = y / height;
      const knot = (Math.cos(2 * Math.PI * (u - .31)) + .99) ** 4;
      const curve = v + .015 * Math.sin(u * 2 * Math.PI) + .035 * knot * Math.sin((v - .42) * 2 * Math.PI);
      const rings = .55 * Math.sin(curve * 2 * Math.PI * 7) + .26 * Math.sin(curve * 2 * Math.PI * 16) + .19 * Math.cos(curve * 2 * Math.PI * 23);
      const shade = Math.round(213 + 23 * rings + 5 * Math.sin((u * 3 + v) * 2 * Math.PI));
      const index = (y * width + x) * 4;
      pixels[index] = shade; pixels[index + 1] = shade - 3; pixels[index + 2] = shade - 11; pixels[index + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(pixels, width, height);
  map.name = 'Tidepost_SaltwashedPine';
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

function buildCarriage(parts: HarborParts): void {
  const body: [number, number, number, number][] = [
    [-.72, .45, .27, .41], [-.77, .54, .25, .48], [-.87, .585, .235, .52],
    [-1.05, .565, .235, .55], [-1.25, .5, .25, .525], [-1.44, .38, .27, .48],
    [-1.56, .22, .3, .435], [-1.61, .074, .33, .4],
  ];
  parts.put('paint', OCHRE, hull(body));
  // Each seam follows the camber of the stamped hood. Leave the centre free for the rider's stamp card.
  const hoodBand = (side: number, inner: number, outer: number): THREE.BufferGeometry => {
    const vertices: number[] = [], indices: number[] = [];
    for (const [z, halfWidth, base, crown] of body.slice(1, -1)) {
      for (const fraction of [inner, outer]) {
        const height = THREE.MathUtils.mapLinear(fraction, .46, .82, .98, .88);
        vertices.push(side * halfWidth * fraction, base + (crown - base) * height + .0035, z);
      }
      const i = vertices.length / 3 - 2;
      if (i > 0) {
        if (side > 0) indices.push(i - 2, i - 1, i, i, i - 1, i + 1);
        else indices.push(i - 2, i, i - 1, i, i + 1, i - 1);
      }
    }
    const band = new THREE.BufferGeometry();
    band.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    band.setIndex(indices);
    band.computeVertexNormals();
    return band;
  };
  // The underside forms a dark chine with a thin metal rubbing strip on each shoulder.
  parts.put('paint', DEEP_TEAL, hull(body.map(([z, w, b, t]) => [z, w * 1.014, b - .025, b + (t - b) * .48])));
  for (const side of [-1, 1]) {
    const rub = body.map(([z, w, b, t]): Point => [side * w * .972, b + (t - b) * .67, z]);
    for (let i = 1; i < rub.length; i++) parts.rod(COPPER, rub[i - 1], rub[i], .009);
    const rail: Point[] = [[side * .49, .51, -.8], [side * .54, .601, -.86], [side * .535, .632, -1.015],
    [side * .495, .625, -1.18], [side * .445, .578, -1.27], [side * .419, .516, -1.29]];
    const bend = new THREE.CatmullRomCurve3(rail.map(p => new THREE.Vector3(...p)));
    parts.put('metal', DEEP_TEAL, new THREE.TubeGeometry(bend, 20, .0165, 8, false));
    parts.put('paint', DEEP_TEAL, hoodBand(side, .60, .71));
    parts.put('paint', CREAM, hoodBand(side, .73, .761));
    for (const [z, halfWidth, base, crown] of body.slice(2, -2)) {
      const x = side * halfWidth * .55;
      const y = base + (crown - base) * .955 + .004;
      parts.cylinder(COPPER, [x, y, z], .007, .009, .005, 8, 'metal');
    }
    for (const index of [0, rail.length - 1]) {
      const [x, y, z] = rail[index];
      parts.cylinder(COPPER, [x, y, z], .036, .041, .023, 12, 'metal');
      parts.cylinder(0xa97a50, [x, y - .019, z], .047, .05, .015, 12, 'metal');
    }
    // Twin opal position lamps sit in brass cups under the grab rails.
    const lampX = side * .348;
    parts.cylinder(TEAL, [lampX, .505, -1.39], .068, .078, .04, 16);
    parts.cylinder(COPPER, [lampX, .528, -1.39], .058, .074, .015, 16, 'metal');
    parts.put('lamp', 0xffdf9c, new THREE.SphereGeometry(.048, 12, 6).scale(1, .62, 1), [lampX, .536, -1.39]);
  }

  // A cream tide gauge set into the inward-facing seat rim, complete with a needle and bezel.
  parts.put('paint', TEAL, new RoundedBoxGeometry(.49, .071, .185, 2, .025), [0, .532, -.882]);
  parts.cylinder(COPPER, [-.11, .58, -.883], .076, .08, .018, 24, 'metal');
  parts.cylinder(CREAM, [-.11, .592, -.883], .064, .066, .009, 24);
  for (let i = 0; i < 9; i++) {
    const a = (i / 8 * 1.5 - .75) * Math.PI;
    parts.rod(IRON, [-.11 + Math.sin(a) * .049, .598, -.883 - Math.cos(a) * .049],
      [-.11 + Math.sin(a) * .06, .598, -.883 - Math.cos(a) * .06], .0021, 'paint', 4);
  }
  parts.rod(BRICK, [-.115, .602, -.878], [-.08, .603, -.918], .003, 'paint', 5);
  // The little brass envelope is modeled, so the badge remains crisp at either eye resolution.
  parts.put('metal', COPPER, new RoundedBoxGeometry(.105, .009, .062, 1, .004), [.105, .573, -.879]);
  for (const x of [.059, .151]) parts.rod(DEEP_TEAL, [x, .58, -.899], [.105, .581, -.872], .0026, 'paint', 4);
  for (const x of [-.016, .224]) parts.cylinder(COPPER, [x, .571, -.877], .009, .009, .01, 10, 'metal');
}

function lighthouse(parts: HarborParts, height: number): void {
  const h = height;
  parts.cylinder(SEA_STONE, [0, 1.15, 0], 5.2, 6.25, 2.3, 12);
  parts.cylinder(0xc6b598, [0, 2.55, 0], 4.55, 5.05, .8, 16);
  const low = 2.95;
  const towerTop = h - 6.4;
  const radAt = (y: number) => 3.48 - (y - low) / (towerTop - low) * 1.43;
  const bands: [number, number][] = [[low, CREAM], [low + (towerTop - low) * .39, BRICK],
  [low + (towerTop - low) * .59, CREAM], [towerTop, CREAM]];
  for (let n = 1; n < bands.length; n++) {
    const a = bands[n - 1][0], b = bands[n][0];
    parts.cylinder(bands[n - 1][1], [0, (a + b) / 2, 0], radAt(b), radAt(a), b - a, 24);
  }
  for (const y of [low + .3, towerTop - .47, towerTop]) {
    parts.cylinder(0xe2d0a7, [0, y, 0], radAt(y) + .23, radAt(y) + .12, .28, 24);
  }
  for (const [a, y] of [[1.05, low + 4], [2.4, low + (towerTop - low) * .46], [3.8, towerTop - 3], [.30, towerTop - 5]]) {
    const r = radAt(y);
    const x = Math.sin(a), z = Math.cos(a);
    parts.box(CREAM, [x * (r + .04), y, z * (r + .04)], [1.03, 1.82, .22], 'paint', [0, a, 0]);
    parts.box(DEEP_TEAL, [x * (r + .18), y, z * (r + .18)], [.65, 1.45, .085], 'paint', [0, a, 0]);
    parts.box(0xa6c2bd, [x * (r + .225), y, z * (r + .225)], [.63, .09, .035], 'metal', [0, a, 0]);
  }
  parts.cylinder(IRON, [0, towerTop + .28, 0], 3.1, 2.33, .56, 24, 'metal');
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2;
    const x = 2.91 * Math.sin(a), z = 2.91 * Math.cos(a);
    parts.rod(IRON, [x, towerTop + .5, z], [x, towerTop + 1.54, z], .053);
  }
  for (const y of [towerTop + 1.03, towerTop + 1.53]) {
    parts.put('metal', IRON, new THREE.TorusGeometry(2.91, .058, 5, 24), [0, y, 0], [HALF_PI, 0, 0]);
  }
  const lantern = towerTop + 2.25;
  parts.cylinder(TEAL, [0, towerTop + .83, 0], 1.92, 2.02, .56, 16, 'metal');
  parts.put('lamp', 0xffcc81, new THREE.SphereGeometry(1, 16, 8).scale(.87, 1.18, .87), [0, lantern, 0]);
  for (const dy of [-.65, -.34, 0, .34, .65]) {
    parts.put('metal', COPPER, new THREE.TorusGeometry(.96 - Math.abs(dy) * .25, .043, 5, 16), [0, lantern + dy, 0], [HALF_PI, 0, 0]);
  }
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2, x = 1.75 * Math.sin(a), z = 1.75 * Math.cos(a);
    parts.rod(DEEP_TEAL, [x, towerTop + 1.1, z], [x, towerTop + 3.65, z], .1);
  }
  parts.cylinder(DEEP_TEAL, [0, towerTop + 3.72, 0], 2.0, 2.19, .28, 16, 'metal');
  parts.cylinder(0x547b76, [0, towerTop + 4.45, 0], .48, 2.16, 1.28, 16, 'metal');
  parts.cylinder(COPPER, [0, towerTop + 5.25, 0], .16, .43, .46, 12, 'metal');
  parts.rod(COPPER, [0, towerTop + 5.38, 0], [0, h, 0], .068);
}

/** Corrugated barrel roof. Both faces have the same paint, and the rider can see its open eaves. */
function shedRoof(): THREE.BufferGeometry {
  const vertices: number[] = [], indices: number[] = [];
  const steps = 96;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, x = (t - .5) * 7.4;
    const y = 4.55 + 1.85 * (1 - (2 * t - 1) ** 2) + .085 * Math.cos(i * Math.PI / 2);
    vertices.push(x, y, 8.5, x, y, -8.5, x, y - .12, -8.5, x, y - .12, 8.5);
    if (i === steps) continue;
    const k = i * 4;
    for (let j = 0; j < 4; j++) {
      const a = k + j, b = k + (j + 1) % 4;
      indices.push(a, a + 4, b, b, a + 4, b + 4);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  out.setIndex(indices);
  out.computeVertexNormals();
  return out;
}

function depot(parts: HarborParts, deck: number): void {
  parts.box(SEA_STONE, [0, deck - .85, 0], [10, 1.65, 23]);
  for (let i = 0; i < 64; i++) {
    parts.box(i % 3 === 0 ? 0xbda382 : 0xc9b495, [0, deck + .04, -11.33 + i * .36], [9.92, .14, .353], 'timber');
  }
  for (const x of [-4.15, 4.15]) for (const z of [-9, -3, 3, 9]) {
    parts.cylinder(0x686758, [x, deck * .48, z], .36, .46, deck, 7);
    parts.cylinder(0x657375, [x, deck - .91, z], .384, .384, .27, 8, 'metal');
  }
  for (const z of [-7.4, -2.5, 2.5, 7.4]) {
    for (const side of [-1, 1]) {
      const x = side * 3.38;
      parts.box(TEAL, [x, deck + 2.45, z], [.23, 4.8, .23], 'metal');
      parts.rod(TEAL, [x, deck + 3.65, z], [x - side * 1.03, deck + 5.17, z], .102);
    }
    parts.rod(IRON, [-3.5, deck + 4.65, z], [3.5, deck + 4.65, z], .079);
  }
  parts.put('metal', 0x7b9b92, shedRoof(), [0, deck, 0]);
  for (const z of [-5.5, 5.8]) {
    parts.box(0x9d6850, [.75, deck + .94, z], [2.3, 1.72, 1.8]);
    for (const x of [-.16, 1.65]) parts.box(COPPER, [x, deck + .95, z], [.095, 1.78, 1.84], 'metal');
  }
  for (const z of [-9, -3, 3, 9]) {
    parts.cylinder(IRON, [4.41, deck + .29, z], .18, .26, .47, 10, 'metal');
    parts.cylinder(COPPER, [4.41, deck + .55, z], .28, .25, .11, 10, 'metal');
  }
}

function wharfLamp(parts: HarborParts, deck: number): void {
  parts.cylinder(0x746759, [0, (deck - .45) / 2, 0], .195, .24, deck + .55, 9);
  parts.cylinder(0x6c7566, [0, .31, 0], .241, .25, .7, 9);
  parts.cylinder(IRON, [0, deck + .13, 0], .215, .3, .25, 12, 'metal');
  parts.cylinder(TEAL, [0, deck + 2.05, 0], .082, .126, 4.2, 10, 'metal');
  parts.rod(TEAL, [0, deck + 4.08, 0], [.44, deck + 4.47, 0], .1);
  parts.rod(TEAL, [.44, deck + 4.47, 0], [1, deck + 4.47, 0], .085);
  parts.rod(TEAL, [1, deck + 4.47, 0], [1.1, deck + 4.21, 0], .075);
  parts.cylinder(0xc39a62, [1.1, deck + 4.17, 0], .15, .43, .2, 12, 'metal');
  parts.put('lamp', 0xffdeb0, new THREE.SphereGeometry(.26, 12, 6).scale(.9, 1.16, .9), [1.1, deck + 3.96, 0]);
}

function fishingBoat(parts: HarborParts, length: number): void {
  const s = length / 7;
  const pieces: [number, number, number, number][] = [[3, 1.05, -.25, .54], [2.15, 1.26, -.35, .6], [.5, 1.29, -.39, .59],
  [-1.3, 1.12, -.28, .69], [-2.74, .55, -.14, .85], [-3.62, .05, .12, 1.05]];
  parts.put('paint', TEAL, hull(pieces).scale(s, s, s));
  parts.put('paint', CREAM, hull(pieces.map(([z, w, base, top]) => [z, w * 1.008, top - (top - base) * .22, top + .065])).scale(s, s, s));
  parts.box(CREAM, [0, 1.09 * s, .53 * s], [1.44 * s, 1.02 * s, 2.1 * s]);
  parts.box(BRICK, [0, 1.65 * s, .53 * s], [1.76 * s, .15 * s, 2.38 * s]);
  for (const x of [-.72, .72]) parts.box(DEEP_TEAL, [x * s, 1.27 * s, .22 * s], [.05 * s, .34 * s, 1.08 * s]);
  parts.box(DEEP_TEAL, [0, 1.27 * s, -.54 * s], [1.05 * s, .34 * s, .07 * s]);
  parts.rod(WOOD, [0, .5 * s, -1.42 * s], [0, 3.75 * s, -1.42 * s], .079 * s, 'paint');
  parts.rod(IRON, [0, 3.5 * s, -1.42 * s], [0, 1.71 * s, 1.51 * s], .022 * s);
}

function hoistedSail(parts: HarborParts): void {
  const vertices = [0, 2.4, -1.9, .36, 2.56, 1.14, .07, 2.73, 3.47, 0, 7.51, -1.9, .30, 6.74, -.25, .08, 5.9, 1.49];
  const cloth = new THREE.BufferGeometry();
  cloth.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  const facing = [0, 1, 3, 3, 1, 4, 1, 2, 4, 4, 2, 5];
  cloth.setIndex([...facing, ...facing.slice().reverse()]);
  const flat = cloth.toNonIndexed();
  cloth.dispose();
  flat.computeVertexNormals();
  parts.put('paint', 0xe6c999, flat);
  parts.rod(WOOD, [0, .9, -1.91], [0, 7.75, -1.91], .12, 'paint');
  parts.rod(WOOD, [0, 7.53, -1.9], [.08, 5.95, 1.52], .06, 'paint');
  parts.rod(0xa99a7c, [0, 7.65, -1.9], [0, 1.12, -4.5], .024, 'paint');
}

type HarborSite = (u: number, offset: number, clearance: number, extraYaw?: number) => THREE.Matrix4;

/** Tidal rubble, a salt-stained waterline, and a low grassy headland behind the boathouses. */
function buildBreakwater(parts: HarborParts, site: HarborSite) {
  const rows: Point[][] = [];
  const placements: THREE.Matrix4[] = [];
  const waterfront = site(0, -29, 14);
  const sections = 36;
  for (let i = 0; i <= sections; i++) {
    const t = i / sections;
    const spit = 6 * Math.exp(-((t - .76) ** 2) / .018);
    const shore = 2 + 6 * Math.sin(Math.PI * t) + spit + 2 * Math.sin(t * Math.PI * 3);
    const placement = waterfront.clone().multiply(new THREE.Matrix4().makeTranslation(shore, 0, 41 - 145 * t));
    placements.push(placement);
    const crest = 1.1 + .40 * Math.sin(t * Math.PI * 5);
    const taper = THREE.MathUtils.smoothstep(t, 0, .11) * (1 - THREE.MathUtils.smoothstep(t, .86, 1));
    const heightAt = (y: number) => -1.1 + (y + 1.1) * taper;
    const row: Point[] = [];
    for (const [x, y] of [[2.8, -.83], [1.2, .25], [0, .56], [-2, crest], [-6, crest + 1.2], [-28, crest + 2.7], [-59, crest + 2.2], [-75, .8], [-85, -1.1]]) {
      const point = new THREE.Vector3(x, heightAt(y), 0).applyMatrix4(placement);
      row.push([point.x, point.y, point.z]);
    }
    rows.push(row);
    if (i % 2 === 0) {
      parts.frame.copy(placement);
      const armor = new THREE.DodecahedronGeometry(1, 0);
      armor.scale(1.39 + .5 * Math.sin(i), .72 + .19 * Math.cos(i * 1.9), 1.75 + .39 * Math.sin(i * 2.3));
      parts.put('paint', i % 4 === 0 ? 0x98978c : 0xaaa798, armor, [.3, heightAt(crest * .55), 0], [.1 * i, .9 * i, .16 * i]);
    }
    parts.frame.copy(placement);
    if (taper < .4) continue;
    for (let patch = 0; patch < 3; patch++) {
      const x = -6 - patch * 3.2 - 1.3 * Math.sin(i * 3.17 + patch);
      const y = heightAt(crest + 1.18 + patch * .19);
      for (let blade = 0; blade < 4; blade++) {
        const geo = new THREE.ConeGeometry(.14 + .2 * patch, .47 + .21 * ((i + blade) % 3), 3);
        parts.put('paint', blade % 2 === 0 ? 0x77825f : 0xa0a273, geo,
          [x + .24 * blade, y + .18, .24 * blade - patch * .4], [.12 * blade, .84 * i, .23 * (blade - 1)]);
      }
    }
  }
  parts.frame.identity();
  const colors = [0x717e75, 0x929688, 0xb5ac94, 0xb8b59a, 0x98a782, 0xa5b090, 0xaaa78f, 0x96988b];
  for (let j = 0; j < colors.length; j++) {
    const vertices: number[] = [], indices: number[] = [], uvs: number[] = [];
    for (let i = 0; i < rows.length; i++) {
      vertices.push(...rows[i][j], ...rows[i][j + 1]);
      for (const [x, y, z] of [rows[i][j], rows[i][j + 1]]) uvs.push(x * .27 + y * .055, z * .27);
      const a = i * 2;
      if (i > 0) indices.push(a - 2, a, a - 1, a - 1, a, a + 1);
    }
    const strip = new THREE.BufferGeometry();
    strip.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    strip.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    strip.setIndex(indices);
    strip.computeVertexNormals();
    parts.put('shingle', colors[j], strip);
  }
  // The buildings sit on the same surveyed surface; their foundations continue beneath its slope.
  return (t: number, inland: number, yaw = 0): THREE.Matrix4 => {
    const i = Math.round(t * sections);
    const near = new THREE.Vector3(...rows[i][4]);
    const far = new THREE.Vector3(...rows[i][5]);
    const pos = near.lerp(far, (inland - 6) / 22);
    return placements[i].clone().multiply(new THREE.Matrix4().makeRotationY(yaw)).setPosition(pos);
  };
}

function boathouseRoof(width: number): THREE.BufferGeometry {
  const half = width * .55;
  const ridge = width * .245;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -half, 0, 6.35, half, 0, 6.35, 0, ridge, 6.35, -half, 0, -6.35, half, 0, -6.35, 0, ridge, -6.35,
  ], 3));
  geometry.setIndex([0, 1, 2, 3, 5, 4, 0, 2, 3, 3, 2, 5, 2, 1, 5, 5, 1, 4, 1, 0, 4, 4, 0, 3]);
  const flat = geometry.toNonIndexed();
  geometry.dispose();
  flat.computeVertexNormals();
  return flat;
}

function pilotHouse(parts: HarborParts): void {
  const width = 7.4, top = 9.1;
  parts.box(SEA_STONE, [0, 2.13, 0], [8.35, 4.28, 10.55]);
  parts.box(0xe6d2ad, [0, 6.37, 0], [width, 5.46, 9.55]);
  parts.box(TEAL, [0, 8.98, 0], [7.7, .25, 9.81], 'metal');
  parts.put('paint', 0xae694d, boathouseRoof(width).scale(1, 1, .81), [0, top, 0]);
  parts.box(IRON, [1.83, 11.03, -1.9], [.71, 2.9, .81]);
  parts.box(0x977d65, [1.83, 12.39, -1.9], [.9, .23, 1.0]);
  for (const side of [-1, 1]) {
    for (const z of [-3.0, -.88, 1.29, 3.26]) {
      parts.box(TEAL, [side * 3.73, 7.4, z], [.12, 1.52, 1.37]);
      parts.box(0xb0c4bf, [side * 3.81, 7.4, z], [.075, 1.23, 1.09]);
      parts.box(CREAM, [side * 3.86, 7.4, z], [.08, 1.3, .09]);
    }
  }
  for (const x of [-2.33, 0, 2.33]) {
    parts.box(TEAL, [x, 7.25, 4.81], [1.5, 1.66, .13]);
    parts.box(0xb5cac4, [x, 7.25, 4.9], [1.16, 1.31, .08]);
  }
  parts.box(0x9a795e, [0, 4.22, 5.29], [7.65, .29, 1.39]);
  parts.box(BRICK, [0, 6.08, 5.43], [7.73, .2, 1.62], 'paint', [.13, 0, 0]);
  for (const x of [-3.38, 0, 3.38]) parts.rod(TEAL, [x, 4.32, 5.87], [x, 6.0, 5.87], .079);
  parts.rod(WOOD, [-5.92, 3.2, .2], [-5.92, 12.2, .2], .11, 'paint');
  parts.rod(IRON, [-6.91, 11.14, .2], [-4.93, 11.14, .2], .062);
  parts.rod(0x9e927a, [-5.92, 11.81, .2], [-3.45, 3.87, 2.89], .029, 'paint');
}

function buildCrane(parts: HarborParts, wheel: HarborParts, deck: number): void {
  for (let i = 0; i < 26; i++) {
    parts.box(i % 4 === 0 ? 0xb39776 : 0xc6ad86, [0, deck - .13, -3.82 + i * .305], [5.57, .25, .297], 'timber');
  }
  for (const side of [-1, 1]) {
    parts.box(0x86684e, [side * 2.47, deck - .47, 0], [.4, .52, 7.89]);
    parts.box(0x9c8269, [side * 2.73, deck - .85, 0], [.24, .16, 7.78]);
    for (const z of [-3.25, 0, 3.25]) {
      const x = side * 2.35;
      parts.cylinder(0x756958, [x, deck * .47, z], .27, .35, deck + .55, 9);
      parts.cylinder(0x6b7867, [x, .28, z], .351, .358, .64, 9);
      parts.cylinder(IRON, [x, deck - .88, z], .305, .305, .105, 9, 'metal');
    }
    for (const z of [-1.6, 1.6]) {
      parts.rod(0x8b7057, [side * 2.35, 1.05, z - 1.48], [side * 2.35, deck - .66, z + 1.48], .14, 'paint');
      const faceX = side * 2.91;
      parts.put('paint', 0x414443, new THREE.TorusGeometry(.495, .165, 8, 20), [faceX, deck - 1.03, z], [0, HALF_PI, 0]);
      for (const end of [-1, 1]) parts.rod(0xa59978, [faceX, deck - .64, z + end * .22], [faceX - side * .15, deck + .06, z + end * .31], .026, 'paint');
    }
  }
  for (const z of [-3.49, 0, 3.49]) parts.box(0x9b8062, [0, deck - .36, z], [5.82, .36, .36]);
  for (const x of [-.41, .41]) parts.rod(IRON, [x, .35, -3.98], [x, deck + .47, -3.98], .061);
  for (let y = .6; y < deck + .31; y += .48)parts.rod(IRON, [-.41, y, -4.02], [.41, y, -4.02], .044);
  for (const z of [-1.1, 1.1]) {
    parts.rod(TEAL, [-1.35, deck + .1, z], [0, deck + 6.4, z], .18);
    parts.rod(TEAL, [1.35, deck + .1, z], [0, deck + 6.4, z], .18);
    parts.rod(COPPER, [0, deck + 5.65, z], [5.4, deck + 8.65, z], .12);
    parts.rod(COPPER, [0, deck + 6.65, z], [5.4, deck + 8.65, z], .12);
    for (let i = 0; i < 4; i++) {
      const t = (i + .55) / 4;
      parts.rod(TEAL, [5.4 * t, deck + 5.65 + 3 * t, z], [5.4 * (t - .11), deck + 6.65 + 2 * (t - .11), z], .055);
    }
  }
  parts.rod(IRON, [5.42, deck + 8.62, -1.1], [5.42, deck + 8.62, 1.1], .16);
  parts.rod(IRON, [5.42, deck + 8.58, 0], [5.42, deck + 3.68, 0], .033);
  parts.put('metal', COPPER, new THREE.TorusGeometry(.3, .065, 6, 14, Math.PI * 1.55), [5.45, deck + 3.47, 0]);
  wheel.put('metal', TEAL, new THREE.TorusGeometry(.95, .12, 8, 24));
  wheel.cylinder(COPPER, [0, 0, 0], .24, .24, .46, 12, 'metal', [HALF_PI, 0, 0]);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    wheel.rod(i === 0 ? CREAM : COPPER, [0, 0, 0], [.91 * Math.cos(a), .91 * Math.sin(a), 0], .053);
  }
}

export function mountTidepostHarbor(parent: THREE.Group, ctx: WorldMountContext) {
  const aggregate = beachShingle();
  const pine = wharfTimber();
  const materials: Record<Finish, THREE.Material> = {
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .7, metalness: .09 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .36, metalness: .53 }),
    lamp: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .35, emissive: 0xffcb81, emissiveIntensity: .37 }),
    shingle: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92, map: aggregate }),
    timber: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .79, map: pine }),
  };
  const scenery = new THREE.Group();
  scenery.name = 'Tidepost_Harbor';
  const dockside = new THREE.Group();
  dockside.name = 'Tidepost_QuayLamps';
  const wheelFrame = new THREE.Group();
  wheelFrame.name = 'Tidepost_Winch';
  parent.add(scenery, dockside);
  const landmarks = new HarborParts(), dock = new HarborParts(), cranes = new HarborParts(), wheel = new HarborParts();

  // Site large props clear of *all* track sections, including the return leg behind the depot.
  const track = Array.from({ length: 192 }, (_, i) => ctx.sampleFrame(i / 192).position.clone());
  function site(u: number, offset: number, clearance: number, extraYaw = 0): THREE.Matrix4 {
    const frame = ctx.sampleFrame(u);
    const forward = new THREE.Vector3(frame.tangent.x, 0, frame.tangent.z).normalize();
    const right = new THREE.Vector3(-forward.z, 0, forward.x);
    const pos = frame.position.clone();
    for (let i = 0; i < 14; i++) {
      pos.copy(frame.position).addScaledVector(right, offset + Math.sign(offset) * i * 4);
      if (track.every(p => (pos.x - p.x) ** 2 + (pos.z - p.z) ** 2 > clearance ** 2)) break;
    }
    pos.y = 0;
    return new THREE.Matrix4().makeRotationY(Math.atan2(-forward.x, -forward.z) + extraYaw).setPosition(pos);
  }

  const groundSite = buildBreakwater(landmarks, site);
  landmarks.frame.copy(groundSite(.64, 13, -.16)).multiply(new THREE.Matrix4().makeTranslation(0, -2.7, 0));
  pilotHouse(landmarks);
  const towerBase = ctx.sampleFrame(.14).position.y;
  landmarks.frame.copy(site(.14, -18, 13));
  lighthouse(landmarks, Math.max(31, towerBase + 15));
  landmarks.frame.copy(site(.009, -9.5, 8));
  depot(landmarks, Math.max(3, ctx.sampleFrame(.009).position.y - 1.1));
  const quayLevel = Math.max(2.4, ctx.sampleFrame(0).position.y - .98);
  const quaySpan = .12;
  const planks = Math.round(quaySpan * ctx.trackLength / .36);
  const plankDepth = quaySpan * ctx.trackLength / planks;
  for (let i = 0; i < planks; i++) {
    const u = (1 - .024 + quaySpan * i / planks) % 1;
    landmarks.frame.copy(site(u, -5.55, 4.5));
    landmarks.box(i % 7 === 0 ? 0xa79176 : 0xc1a889, [0, quayLevel, 0], [2.64, .18, plankDepth * .977], 'timber');
    if (i % 15 === 0) {
      landmarks.box(WOOD, [0, quayLevel - .23, 0], [2.78, .28, .39]);
      for (const x of [-.98, .98]) {
        landmarks.cylinder(0x766e5e, [x, quayLevel / 2, 0], .22, .29, quayLevel, 7);
      }
    }
  }
  landmarks.frame.copy(site(.043, -4.72, 4.1));
  landmarks.box(TEAL, [0, quayLevel + .79, 0], [.12, 1.55, .17]);
  const ringAt: Point = [.15, quayLevel + .91, 0];
  landmarks.put('paint', BRICK, new THREE.TorusGeometry(.46, .117, 8, 32), ringAt, [0, HALF_PI, 0]);
  for (let i = 0; i < 4; i++) {
    const binding = new THREE.TorusGeometry(.461, .12, 8, 5, .24).rotateZ(i * HALF_PI + .22);
    landmarks.put('paint', CREAM, binding, ringAt, [0, HALF_PI, 0]);
  }
  const craneSite = site(.068, 15, 10, Math.PI);
  const craneDeck = Math.max(2.6, ctx.sampleFrame(.068).position.y - 4);
  cranes.frame.copy(craneSite);
  buildCrane(cranes, wheel, craneDeck);
  wheelFrame.applyMatrix4(craneSite.clone().multiply(new THREE.Matrix4().makeTranslation(0, craneDeck + 5.42, 1.24)));
  const flywheel = new THREE.Group();
  flywheel.name = 'Tidepost_WinchFlywheel';
  wheel.finish(flywheel, materials);
  wheelFrame.add(flywheel);
  scenery.add(wheelFrame);
  for (const u of [.982, .008, .046, .091]) {
    dock.frame.copy(site(u, -4.55, 3.7));
    wharfLamp(dock, quayLevel);
  }
  for (const [u, side, len, yaw] of [[.962, -18, 8, .38], [.044, 26, 10, -.55], [.135, 42, 13, .51], [.233, -58, 12, 1.71]]) {
    landmarks.frame.copy(site(u, side, 8, yaw));
    fishingBoat(landmarks, len);
  }
  landmarks.frame.copy(site(.092, -13, 8, 1.1));
  fishingBoat(landmarks, 9.6);
  hoistedSail(landmarks);
  // A few low boathouses and simple gables give the skyline a second focal distance.
  for (const [siteFraction, inland, width] of [[.21, 16, 8], [.40, 22, 10], [.48, 10, 7], [.8, 19, 12]]) {
    landmarks.frame.copy(groundSite(siteFraction, inland, .06 * Math.cos(siteFraction * 8)));
    const h = width * .46;
    landmarks.box(SEA_STONE, [0, -.15, 0], [width + .8, 2.1, 12.8]);
    landmarks.box(siteFraction < .25 ? CREAM : 0xb99678, [0, h / 2 + .9, 0], [width, h, 12]);
    landmarks.put('paint', siteFraction < .5 ? 0x8c5d4c : 0x738685, boathouseRoof(width), [0, h + .9, 0]);
    for (const x of [-.27, .27]) landmarks.box(TEAL, [x * width, 2.1, -6.02], [width * .21, 2.55, .13]);
  }
  const quaysideCrane = new THREE.Group();
  quaysideCrane.name = 'Tidepost_QuaysideCrane';
  scenery.add(quaysideCrane);
  landmarks.finish(scenery, materials);
  cranes.finish(quaysideCrane, materials);
  dock.finish(dockside, materials);

  const cockpitRoot = new THREE.Group();
  cockpitRoot.name = 'Tidepost_MailLaunch';
  const grain = carriageGrain();
  const carriageMaterials = {
    ...materials,
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .52, metalness: .22, roughnessMap: grain }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .42, metalness: .56, roughnessMap: grain }),
    lamp: materials.lamp,
  };
  const ownedMaterials = new Set([...Object.values(materials), ...Object.values(carriageMaterials)]);
  const carriage = new HarborParts();
  buildCarriage(carriage);
  carriage.finish(cockpitRoot, carriageMaterials);
  const muzzleAnchors = [-1, 1].map(side => {
    const anchor = new THREE.Object3D();
    anchor.name = side < 0 ? 'Tidepost_PortLamp' : 'Tidepost_StarboardLamp';
    anchor.position.set(side * .348, .54, -1.44);
    cockpitRoot.add(anchor);
    return anchor;
  });
  const hudAnchor = new THREE.Object3D();
  hudAnchor.name = 'Tidepost_HudMount';
  hudAnchor.position.set(0, .88, -1.17);
  hudAnchor.rotation.x = -.23;
  cockpitRoot.add(hudAnchor);
  scenery.visible = !ctx.mrMode;
  return {
    cockpitRoot, hudAnchor, muzzleAnchors, materials,
    update(dt: number, u: number, reducedMotion: boolean): void {
      if (!reducedMotion && scenery.visible && (u < .26 || u > .92)) {
        flywheel.rotation.z = (flywheel.rotation.z + dt * .86) % (Math.PI * 2);
      }
    },
    setMrMode(enabled: boolean): void {
      scenery.visible = !enabled;
    },
    dispose(): void {
      for (const group of [scenery, dockside, cockpitRoot]) {
        group.traverse(object => {
          if (object instanceof THREE.Mesh && ownedMaterials.has(object.material)) object.geometry.dispose();
        });
        group.removeFromParent();
      }
      for (const material of ownedMaterials) material.dispose();
      grain.dispose();
      aggregate.dispose();
      pine.dispose();
    },
  };
}
