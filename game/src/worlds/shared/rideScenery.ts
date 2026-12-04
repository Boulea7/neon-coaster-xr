import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { frameToMatrix4 } from './trackGeometry.ts';
import type { TrackId, WorldInstance, WorldMountContext } from '../../core/worldTypes.ts';

const ROOT = './assets/ride/';
const STATIONS = {
  rainlineCity: ['RAINLINE', '雨线城', '#83ecdb'],
  arcaneCastle: ['ARCANE CASTLE', '魔导城堡', '#ffd684'],
  tidepost: ['TIDEPOST', '潮汐邮路', '#b9ecdb'],
} as const;

function platformSign(track: TrackId, length: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 768; canvas.height = 144;
  const ctx = canvas.getContext('2d')!;
  const [en, zh, accent] = STATIONS[track];
  ctx.fillStyle = '#10292f'; ctx.fillRect(0, 0, 768, 144);
  ctx.fillStyle = accent; ctx.fillRect(0, 0, 10, 144);
  ctx.font = 'bold 56px system-ui'; ctx.fillText(en, 30, 70);
  ctx.font = '24px system-ui'; ctx.fillStyle = '#f0eee4'; ctx.fillText(zh, 32, 115);
  ctx.textAlign = 'right'; ctx.font = 'bold 25px system-ui'; ctx.fillText('↑', 736, 55);
  ctx.font = '22px monospace'; ctx.fillStyle = accent;
  ctx.fillText((length / 1000).toFixed(2) + ' km', 736, 114);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A mounted route owns its textures, instances and in-flight loads. */
export function mountRideScenery(track: TrackId, world: WorldInstance, ctx: WorldMountContext,
  scene: THREE.Scene, invalidate: () => void) {
  const resources = new Set<{ dispose(): void }>();
  function own<T extends { dispose(): void }>(item: T): T { resources.add(item); return item; }
  const scenery = new THREE.Group();
  scenery.name = 'Boarding platform';
  world.worldRoot.add(scenery);
  const station = new THREE.Group();
  station.matrix.copy(frameToMatrix4(ctx.sampleFrame(0), new THREE.Matrix4()));
  station.matrixAutoUpdate = false;
  scenery.add(station);
  const moving = new THREE.Group();
  world.cockpitRoot.add(moving);
  const permanentTrack = new THREE.Group();
  world.worldRoot.add(permanentTrack);
  const loader = new GLTFLoader();
  let alive = true;
  let mr = ctx.mrMode;
  let sky: THREE.DataTexture | null = null;
  const palettes = new Map<string, THREE.Texture>();

  function model(kit: string, name: string, mount: (mesh: THREE.Mesh) => void): void {
    void loader.loadAsync(ROOT + kit + '/' + name + '.glb').then(({ scene: modelRoot }) => {
      modelRoot.updateMatrixWorld(true);
      modelRoot.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return;
        const loaded = new Set<{dispose(): void}>([node.geometry]);
        for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
          loaded.add(mat);
          for (const item of Object.values(mat)) if (item instanceof THREE.Texture) loaded.add(item);
        }
        for (const item of loaded) { if (alive) resources.add(item); else item.dispose(); }
        if (alive) {
          const material = node.material as THREE.MeshStandardMaterial;
          if (material.map) {
            const atlas = palettes.get(kit);
            if (atlas) material.map = atlas;
            else palettes.set(kit, material.map);
          }
          // Use the original atlas to distinguish glass, concrete and painted steel.
          // Night lighting on the buildings comes from selected glazed floors.
          material.color.setHex(kit === 'city-kit-commercial' ? 0x40525e : 0x7c9299);
          material.roughness = kit === 'city-kit-commercial' ? .52 : .38;
          material.metalness = kit === 'city-kit-commercial' ? .38 : .6;
          material.side = THREE.FrontSide;
          if (kit === 'city-kit-commercial') {
            material.onBeforeCompile = shader => {
              shader.vertexShader = 'varying vec3 vFacade;\n' + shader.vertexShader.replace(
                '#include <begin_vertex>', '#include <begin_vertex>\nvFacade = position;');
              shader.fragmentShader = 'varying vec3 vFacade;\n' + shader.fragmentShader.replace(
                '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
                float pane = smoothstep(.08,.15,sampledDiffuseColor.b-sampledDiffuseColor.r);
                float floorId = floor(vFacade.y*7.5);
                float bay = floor((vFacade.x+vFacade.z)*8.);
                float light = step(.52, fract(sin(floorId*13.7+bay*53.1)*4375.));
                totalEmissiveRadiance += pane * (.09 + .65*light) * mix(vec3(.16,.62,.67),vec3(.98,.53,.21),step(.45,fract(floorId*.37)));
                `);
            };
          }
          mount(node);
        }
      });
      if (alive) invalidate();
    }).catch(() => { /* The spline rails and original cockpit remain rideable offline. */ });
  }

  const transform = new THREE.Object3D();
  function batch(mesh: THREE.Mesh, parent: THREE.Object3D, count: number,
    place: (i: number, matrix: THREE.Matrix4) => void): void {
    const inst = own(new THREE.InstancedMesh(mesh.geometry, mesh.material, count));
    inst.name = mesh.name;
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < count; i++) {
      place(i, matrix);
      inst.setMatrixAt(i, matrix.multiply(mesh.matrixWorld));
    }
    inst.computeBoundingSphere();
    parent.add(inst);
  }

  function surface(name: string, repeats: [number, number], metallic: number, color: number) {
    const textures = new THREE.TextureLoader();
    const map = (kind: string) => {
      const t = own(textures.load(ROOT + 'materials/' + name + '-' + kind + '.webp', invalidate));
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(...repeats); t.anisotropy = 2;
      return t;
    };
    const albedo = map('color'); albedo.colorSpace = THREE.SRGBColorSpace;
    return own(new THREE.MeshStandardMaterial({ color, map: albedo, normalMap: map('normalgl'),
      roughnessMap: map('roughness'), metalness: metallic, roughness: 0.72, envMapIntensity: 0.85 }));
  }

  const plate = surface('plate', [3, 12], 0.58, 0x91a8a9);
  const deck = own(new THREE.BoxGeometry(2.85, 0.12, 18));
  const edge = own(new THREE.BoxGeometry(0.075, 0.07, 18));
  const lamp = own(new THREE.MeshBasicMaterial({color: STATIONS[track][2]}));
  const post = own(new THREE.BoxGeometry(0.14, 4.3, 0.18));
  const steel = own(new THREE.MeshStandardMaterial({color: 0x41646c, metalness: .65, roughness: .38}));
  for (const side of [-1, 1]) {
    const floor = new THREE.Mesh(deck, plate);
    floor.position.set(side * 2.53, .24, -3); station.add(floor);
    const strip = new THREE.Mesh(edge, lamp);
    strip.position.set(side * 1.12, .33, -3); station.add(strip);
    const column = new THREE.Mesh(post, steel);
    column.position.set(side * 3.3, 2, -10); station.add(column);
  }
  const sign = new THREE.Mesh(own(new THREE.BoxGeometry(6.8, 1.26, .12)),
    own(new THREE.MeshBasicMaterial({ map: own(platformSign(track, ctx.trackLength)), toneMapped: false })));
  sign.position.set(0, 3.95, -10); station.add(sign);

  model('coaster-kit', 'station-fence', mesh => batch(mesh, station, 5, (i, m) => {
    transform.position.set(-2.57, -.36, 4 - 3.5*i);
    transform.scale.set(1.95, 2, 3.5); transform.updateMatrix(); m.copy(transform.matrix);
  }));
  model('coaster-kit', 'station', mesh => batch(mesh, station, 5, (i, m) => {
    transform.position.set(2.55, -.36, 4 - 3.5*i);
    transform.scale.set(1.95, 2, 3.5); transform.updateMatrix(); m.copy(transform.matrix);
  }));

  const fallbackTies = world.worldRoot.getObjectByName('Spline sleepers') as THREE.InstancedMesh | undefined;
  if (fallbackTies) model('coaster-kit', 'coaster-steel-segment', mesh => {
    const scale = new THREE.Matrix4().makeScale(2.1, 1.65, 1.45).setPosition(0, -.55, 0);
    batch(mesh, permanentTrack, fallbackTies.count, (i, m) => {
      fallbackTies.getMatrixAt(i, m); m.multiply(scale);
    });
    fallbackTies.visible = false;
  });

  model('coaster-kit', 'coaster-train-front', mesh => {
    const car = new THREE.Mesh(mesh.geometry, mesh.material);
    const city = track === 'rainlineCity';
    car.position.set(0, -.16, city ? .43 : 2.9);
    car.scale.set(2.1, 1.5, 2.05); moving.add(car);
    if (city) for (const node of world.cockpitRoot.children) {
      if (node.userData.carBody) node.visible = false;
    }
  });

  function setMr(enabled: boolean): void {
    mr = enabled; scenery.visible = !mr;
    if (sky) {
      scene.environment = mr ? null : sky;
      scene.environmentIntensity = .38;
      scene.backgroundIntensity = .46;
      if (!mr) scene.background = sky;
    }
  }
  if (track === 'rainlineCity') {
    const ground = world.worldRoot.getObjectByName('Rainline pavement') as THREE.Mesh;
    if (ground) ground.material = surface('asphalt', [220, 220], .32, 0x647583);
    for (const [index, name] of ['building-skyscraper-b', 'building-e'].entries()) {
      model('city-kit-commercial', name, mesh => batch(mesh, scenery, index === 0 ? 9 : 12, (i, m) => {
        const side = i % 2 ? -1 : 1;
        transform.position.set(side * (27 + index * 23 + (i%3)*6), 0, 15 - Math.floor(i/2)*39 + index*12);
        transform.scale.setScalar(index === 0 ? 8 + i%3*2 : 14);
        transform.rotation.y = side * Math.PI / 2; transform.updateMatrix(); m.copy(transform.matrix);
        transform.rotation.y = 0;
      }));
    }
    void new RGBELoader().loadAsync(ROOT + 'materials/shanghai-bund.hdr').then(texture => {
      if (!alive) { texture.dispose(); return; }
      sky = own(texture); sky.mapping = THREE.EquirectangularReflectionMapping;
      const dome = world.worldRoot.getObjectByName('Rainline sky');
      if (dome) dome.visible = false;
      setMr(mr); invalidate();
    }).catch(() => { /* The twilight dome covers devices that cannot decode RGBE. */ });
  }
  setMr(mr);
  return {
    setMr,
    dispose() {
      alive = false;
      if (sky) { scene.environmentIntensity = 1; scene.backgroundIntensity = 1; }
      if (sky && scene.environment === sky) scene.environment = null;
      if (sky && scene.background === sky) scene.background = null;
      for (const group of [scenery, permanentTrack, moving]) group.removeFromParent();
      for (const resource of resources) resource.dispose();
      resources.clear();
      palettes.clear();
    },
  };
}
