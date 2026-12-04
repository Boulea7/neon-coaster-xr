import * as THREE from 'three';
import type { HitOutcome, InteractiveTarget, WorldMountContext } from '../core/worldTypes.ts';
import { HarborParts, type HarborMaterials } from './tidepostHarbor.ts';

const CATCHER_U = .987;
const TEAL = 0x28585b, CREAM = 0xf3e4ba, IRON = 0x424c4b, BRASS = 0xc89c60;
const RED = 0xaa4636, CANVAS = 0xc6a882, LEATHER = 0x755038;

function makeCatcher(materials: HarborMaterials) {
  const rack = new THREE.Group();
  rack.name = 'Tidepost dispatch | dock catcher';
  const steel = new HarborParts();
  steel.box(IRON, [-.44, .11, 0], [.82, .19, .86], 'metal');
  steel.box(TEAL, [-.44, 1.76, 0], [.27, 3.38, .32]);
  steel.box(CREAM, [-.44, 2.86, 0], [.285, .48, .335]);
  steel.box(TEAL, [.28, 3.30, 0], [1.76, .17, .23]);
  steel.rod(BRASS, [-.43, 2.53, 0], [.62, 3.27, 0], .061);
  steel.box(TEAL, [.69, 3.33, .14], [.97, .57, .075]);
  steel.box(CREAM, [.69, 3.33, .188], [.64, .34, .018]);
  steel.rod(TEAL, [.38,3.48,.207], [.69,3.28,.207], .027, 'paint');
  steel.rod(TEAL, [.69,3.28,.207], [1.00,3.48,.207], .027, 'paint');
  const mouth = new THREE.Object3D();
  mouth.name = 'Tidepost dispatch | aiming hoop';
  mouth.position.set(1.16, 2.28, 0);
  rack.add(mouth);
  const ringRadius = .87;
  steel.put('paint', RED, new THREE.TorusGeometry(ringRadius, .083, 8, 48), [1.16, 2.28, 0]);
  for (let i = 0; i < 4; i++) {
    const stripe = new THREE.TorusGeometry(ringRadius, .085, 8, 5, .29).rotateZ(i * Math.PI / 2 - .145);
    steel.put('paint', CREAM, stripe, [1.16, 2.28, 0]);
  }
  // An open, tapered canvas-and-rope pocket keeps the incoming bag visible.
  for (let i = 0; i < 14; i++) {
    const a = i * Math.PI * 2 / 14;
    const x = 1.16 + Math.cos(a) * .83, y = 2.28 + Math.sin(a) * .83;
    steel.rod(CANVAS, [x, y, -.04], [1.16 + (x - 1.16) * .47, 1.88 + (y - 2.28) * .48, -.86], .022, 'paint', 5);
  }
  steel.put('paint', LEATHER, new THREE.TorusGeometry(.41, .036, 6, 32), [1.16, 1.88, -.86]);
  steel.finish(rack, materials);
  const arm = new THREE.Group();
  arm.name = 'Tidepost dispatch | receipt semaphore';
  arm.position.set(-.43, 3.42, .19);
  const signal = new HarborParts();
  signal.box(TEAL, [.62, .34, 0], [1.32, .82, .082]);
  signal.box(CREAM, [.63, .34, .053], [1.16, .68, .026]);
  signal.rod(TEAL, [.29,.35,.083], [.53,.16,.083], .060, 'paint');
  signal.rod(TEAL, [.53,.16,.083], [.96,.55,.083], .060, 'paint');
  signal.cylinder(BRASS, [0, 0, .07], .135, .135, .08, 12, 'metal', [Math.PI / 2, 0, 0]);
  signal.finish(arm, materials);
  rack.add(arm);
  return { rack, mouth, arm };
}

function makeMailbag(materials: HarborMaterials) {
  const bag = new THREE.Group();
  bag.name = 'Tidepost dispatch | canvas mailbag';
  const fabric = new HarborParts();
  // Each ring undulates slightly where the cloth is gathered at the neck.
  const rings = [[0,.15],[.035,.195],[.12,.22],[.26,.207],[.34,.156],[.39,.081],[.424,.08],[.454,.113]];
  const points = rings.map(([y, radius]) => new THREE.Vector2(radius, y));
  const shell = new THREE.LatheGeometry(points, 20);
  const pos = shell.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const gather = 1 + (.025 + .12 * y / .454) * Math.cos(6 * Math.atan2(x, z));
    pos.setXYZ(i, x * gather - .041 * y, y, z * gather * .68);
  }
  shell.computeVertexNormals();
  fabric.put('paint', CANVAS, shell);
  fabric.put('paint', CANVAS, new THREE.CylinderGeometry(.10,.07,.04,14).scale(1,1,.68), [-.02,.442,0]);
  fabric.put('paint', LEATHER, new THREE.CylinderGeometry(.084,.088,.035,16).scale(1,1,.72), [-.016,.397,0]);
  fabric.rod(LEATHER, [.052,.397,.014], [.135,.326,.060], .012, 'paint');
  for (const side of [-1,1]) {
    fabric.rod(LEATHER, [side*.163,.051,.052], [side*.199,.28,.045], .011, 'paint');
    fabric.rod(LEATHER, [side*.199,.28,.045], [side*.067,.389,.013], .010, 'paint');
  }
  const handle = new THREE.TorusGeometry(.058,.012,6,16,Math.PI);
  fabric.put('paint', LEATHER, handle, [-.017,.441,0], [0,-.28,0]);
  fabric.finish(bag, materials);
  return bag;
}

function makeWaybill(bag: THREE.Group, faces: readonly THREE.Texture[]) {
  if (faces.length !== 3 || typeof document === 'undefined') return;
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 206;
  const pen = canvas.getContext('2d');
  if (!pen) return;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshStandardMaterial({ map: texture, roughness: .91 });
  const geometry = new THREE.PlaneGeometry(.35, .19, 12, 1);
  const pos = geometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const a = pos.getX(i) / .175;
    pos.setXYZ(i, .208 * Math.sin(a), .205 + pos.getY(i), .156 * Math.cos(a) + .012);
  }
  geometry.computeVertexNormals();
  const label = new THREE.Mesh(geometry, material);
  label.name = 'Tidepost dispatch | parcel waybill';
  bag.add(label);
  return {
    print(marks: readonly InteractiveTarget[]) {
      pen.fillStyle = '#f8e5b7'; pen.fillRect(0, 0, 384, 206);
      for (let x = -24; x < 408; x += 38) {
        pen.fillStyle = (x + 24) % 76 === 0 ? '#a33a2d' : '#24575a';
        pen.beginPath(); pen.moveTo(x, 0); pen.lineTo(x + 18, 0); pen.lineTo(x + 3, 18); pen.lineTo(x - 15, 18); pen.fill();
      }
      pen.fillStyle = '#26494a'; pen.font = 'bold 40px sans-serif';
      pen.fillText('TIDE POST', 31, 69);
      pen.fillRect(26, 84, 332, 3);
      marks.forEach((mark, i) => {
        const x = 75 + 115 * i;
        pen.strokeStyle = mark.alive ? '#ad9675' : '#77543c';
        pen.lineWidth = mark.alive ? 3 : 6;
        pen.beginPath(); pen.arc(x, 144, 47, 0, Math.PI * 2); pen.stroke();
        if (!mark.alive) {
          pen.save(); pen.globalCompositeOperation = 'multiply';
          pen.drawImage(faces[i].image as HTMLCanvasElement, 37, 57, 175, 128, x - 35, 116, 70, 53);
          pen.restore();
        }
      });
      texture.needsUpdate = true;
    },
    dispose() { texture.dispose(); material.dispose(); },
  };
}

export function mountTidepostDispatch(parent: THREE.Group, cockpit: THREE.Group, ctx: WorldMountContext, materials: HarborMaterials, stampFaces: readonly THREE.Texture[]) {
  const { rack, mouth, arm } = makeCatcher(materials);
  const frame = ctx.sampleFrame(CATCHER_U);
  const shoreward = new THREE.Vector3(frame.tangent.z, 0, -frame.tangent.x).normalize();
  rack.position.copy(frame.position).addScaledVector(shoreward, 5.38);
  rack.position.y = ctx.sampleFrame(0).position.y - .87;
  rack.rotation.y = Math.atan2(-frame.tangent.x, -frame.tangent.z);
  parent.add(rack);

  const bag = makeMailbag(materials);
  const waybill = makeWaybill(bag, stampFaces);
  const bagSeat = new THREE.Vector3(-.31, .517, -1.27);
  const start = new THREE.Vector3(), end = new THREE.Vector3();
  const startRotation = new THREE.Quaternion(), endRotation = new THREE.Quaternion();
  const target: InteractiveTarget = {
    id: 'tidepost-mail-catcher', kind: 'mail_catcher', u: CATCHER_U,
    mesh: mouth, hitRadius: 2.12, points: 100, alive: true, inRange: false,
    getWorldPosition: out => mouth.getWorldPosition(out),
  };
  let stamps = 0, progress = 1, flightSeconds = .4, reduced = false;

  function reset() {
    target.alive = true;
    target.inRange = false;
    progress = 1;
    stamps = 0;
    cockpit.add(bag);
    bag.position.copy(bagSeat);
    bag.scale.setScalar(.91);
    bag.rotation.set(.12, .19, -.12);
    bag.visible = rack.visible = false;
    arm.visible = false;
    arm.rotation.y = -Math.PI / 2;
  }
  reset();
  return {
    target, reset,
    setStamps(marks: readonly InteractiveTarget[]) {
      stamps = marks.filter(mark => !mark.alive).length;
      waybill?.print(marks);
    },
    update(dt: number, u: number, reducedMotion: boolean, showTargets: boolean) {
      reduced = reducedMotion;
      rack.visible = showTargets && u > .85;
      target.inRange = showTargets && stamps > 0 && target.alive && u > .926 && u < CATCHER_U + .004;
      bag.visible = showTargets && stamps > 0;
      if (target.alive || (progress === 1 && arm.visible)) return;
      progress = reduced ? 1 : Math.min(1, progress + dt / flightSeconds);
      const blend = THREE.MathUtils.smoothstep(progress, 0, 1);
      // The bag leaves a moving carriage. Carry its forward motion into the throw
      // so the approaching rider can follow it all the way to the dock.
      if (progress < 1) parent.worldToLocal(cockpit.localToWorld(start.copy(bagSeat)));
      bag.position.lerpVectors(start, end, blend);
      bag.position.y += Math.sin(Math.PI * progress) * .71;
      bag.quaternion.slerpQuaternions(startRotation, endRotation, blend);
      // Outside riders can see the back of a folded signal around this bend.
      // Reveal the receipt only as the incoming bag reaches the net.
      arm.visible = progress >= .55;
      arm.rotation.y = THREE.MathUtils.lerp(-Math.PI / 2, 0, THREE.MathUtils.smoothstep(progress, .55, 1));
    },
    handOff(): HitOutcome | null {
      if (!target.alive || !target.inRange || !stamps) return null;
      target.alive = target.inRange = false;
      // Keep one physical bag from the hood to the fixed dock, even while the train moves.
      parent.attach(bag);
      start.copy(bag.position);
      startRotation.copy(bag.quaternion);
      end.set(0, -.30, -.13);
      parent.worldToLocal(mouth.localToWorld(end));
      endRotation.copy(rack.quaternion);
      flightSeconds = THREE.MathUtils.clamp(start.distanceTo(end) / 62, .17, .51);
      progress = reduced ? 1 : 0;
      return { id: target.id, kind: target.kind, points: target.points * stamps, boostImpulse: 0, breachCharge: 0, isBoostGate: false };
    },
    dispose() {
      waybill?.dispose();
      for (const root of [rack, bag]) {
        root.traverse(object => { if (object instanceof THREE.Mesh) object.geometry.dispose(); });
        root.removeFromParent();
      }
    },
  };
}
