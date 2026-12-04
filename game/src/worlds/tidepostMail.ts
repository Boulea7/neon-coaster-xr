import * as THREE from 'three';
import type { HitOutcome, InteractiveTarget, WorldMountContext } from '../core/worldTypes.ts';
import { TIDEPOST_STAMPS, type TidepostSection } from './tidepostRoute.ts';

function makeStampFace(section: TidepostSection, ink: string, number: number): THREE.CanvasTexture | undefined {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const pen = canvas.getContext('2d');
  if (!pen) return undefined;
  pen.fillStyle = '#fff1c8';
  pen.fillRect(0, 0, 256, 256);
  pen.strokeStyle = ink;
  pen.fillStyle = ink;
  pen.lineJoin = pen.lineCap = 'round';
  pen.lineWidth = 3;
  pen.strokeRect(15, 15, 226, 226);
  pen.lineWidth = 1.5;
  pen.strokeRect(20, 20, 216, 216);
  pen.fillRect(30, 46, 196, 2);
  pen.font = 'bold 13px sans-serif';
  pen.fillText('TIDE POST', 31, 38);
  pen.textAlign = 'right';
  pen.fillText('0' + number, 224, 38);
  pen.textAlign = 'center';
  pen.lineWidth = 5;
  pen.beginPath();
  if (section === 'harbor') {
    pen.moveTo(91, 174); pen.lineTo(106, 103); pen.lineTo(143, 103); pen.lineTo(158, 174); pen.closePath();
    pen.moveTo(99, 103); pen.lineTo(150, 103); pen.moveTo(106, 97); pen.lineTo(106, 82); pen.lineTo(143, 82); pen.lineTo(143, 97);
    pen.moveTo(99, 82); pen.lineTo(124, 63); pen.lineTo(149, 82);
    pen.moveTo(108, 130); pen.lineTo(142, 115); pen.moveTo(105, 149); pen.lineTo(149, 130);
    pen.moveTo(75, 174); pen.lineTo(175, 174);
  } else if (section === 'strait') {
    pen.moveTo(46, 163); pen.bezierCurveTo(81, 151, 66, 108, 101, 91); pen.bezierCurveTo(131, 73, 163, 87, 178, 106);
    pen.bezierCurveTo(158, 95, 138, 103, 140, 121); pen.bezierCurveTo(143, 146, 180, 149, 203, 137);
    pen.moveTo(54, 173); pen.bezierCurveTo(83, 170, 104, 150, 107, 130);
    pen.moveTo(144, 163); pen.bezierCurveTo(165, 173, 187, 167, 206, 157);
  } else {
    pen.moveTo(115, 168); pen.bezierCurveTo(99, 149, 50, 122, 62, 99);
    pen.bezierCurveTo(66, 89, 76, 88, 80, 90); pen.bezierCurveTo(82, 72, 101, 68, 111, 76);
    pen.bezierCurveTo(120, 61, 137, 61, 145, 76); pen.bezierCurveTo(155, 68, 174, 72, 176, 90);
    pen.bezierCurveTo(194, 86, 201, 103, 194, 117); pen.quadraticCurveTo(172, 144, 140, 168); pen.closePath();
    for (const [x,y] of [[80,99],[104,83],[128,76],[151,83],[176,99]]) { pen.moveTo(128,161); pen.lineTo(x,y); }
    pen.moveTo(112,174); pen.lineTo(143,174);
  }
  pen.stroke();
  pen.fillRect(42, 190, 172, 2);
  pen.font = 'bold 12px sans-serif';
  pen.fillText(({harbor:'HARBOUR LIGHT',strait:'SANDSTONE STRAIT',grotto:'BLUE GROTTO'})[section],128,216);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Three fixed semaphore stands. Their envelope-shaped flags fold down when the rider stamps the mail.
export function mountTidepostMail(parent: THREE.Group, cockpit: THREE.Group, ctx: WorldMountContext) {
  const brass = new THREE.MeshStandardMaterial({ color: 0xd3a05d, roughness: .4, metalness: .42 });
  const enamel = new THREE.MeshStandardMaterial({ color: 0x263d41, roughness: .57, metalness: .19 });
  const flagInk = new THREE.MeshStandardMaterial({ color: 0xc45132, roughness: .56 });
  const frameShape = new THREE.BoxGeometry(2.25, 2.58, .16);
  const mastShape = new THREE.CylinderGeometry(.07, .12, 3.25, 8);
  const faceShape = new THREE.PlaneGeometry(2.08, 2.38);
  const flagShape = new THREE.BoxGeometry(.69, .3, .06);
  flagShape.translate(.31, .05, 0);
  const textures: THREE.Texture[] = [];
  const paint: THREE.MeshStandardMaterial[] = [];

  const stands = TIDEPOST_STAMPS.map((stamp, index) => {
    const frame = ctx.sampleFrame(stamp.u);
    const stand = new THREE.Group();
    stand.name = 'Postmark-' + stamp.id;
    stand.position.copy(frame.position).addScaledVector(frame.binormal, stamp.side * 2.85);
    stand.position.y += 2.7;
    const approach = ctx.sampleFrame(stamp.u - .035).position;
    stand.lookAt(approach.x, stand.position.y, approach.z);
    const body = new THREE.Mesh(frameShape, brass);
    stand.add(body);
    const faces = makeStampFace(stamp.id, stamp.ink, index + 1);
    if (faces) textures.push(faces);
    const paper = new THREE.MeshStandardMaterial({ color: faces ? 0xffffff : 0xffe6a5, map: faces ?? null,
      roughness: .84, emissive: 0xffd59c, emissiveIntensity: .15, side: THREE.FrontSide });
    paint.push(paper);
    const face = new THREE.Mesh(faceShape, paper);
    face.position.z = .084;
    body.add(face);
    const mast = new THREE.Mesh(mastShape, enamel);
    mast.position.set(0, -2.83, -.12);
    stand.add(mast);
    const flag = new THREE.Mesh(flagShape, flagInk);
    flag.position.set(1.03, .82, -.03);
    flag.rotation.z = .97;
    stand.add(flag);
    parent.add(stand);
    const target: InteractiveTarget = {
      id: 'postmark-' + stamp.id, kind: 'postmark', mesh: stand, u: stamp.u,
      hitRadius: 1.9, points: 240, alive: true, inRange: false,
      getWorldPosition(out) { return stand.getWorldPosition(out); },
    };
    return { target, stand, body, flag, paper, flip: 0 };
  });
  const targets = stands.map(({ target }) => target);
  const postcard = makePostcard(cockpit, textures);
  postcard?.print(targets);
  let enabled = true;

  return {
    targets,
    stampFaces: textures,
    printReceipt() { postcard?.print(targets, true); },
    update(dt: number, u: number, reducedMotion: boolean, showTargets: boolean) {
      enabled = showTargets;
      if (postcard) postcard.mesh.visible = showTargets;
      for (const site of stands) {
        const distance = site.target.u - u;
        site.target.inRange = showTargets && distance >= -.014 && distance < .113;
        // Only the next stand needs drawing on the moving train. Keep the completed seal readable as it passes.
        site.stand.visible = showTargets && distance > -.08 && distance < .23;
        const goal = site.target.alive ? 0 : 1;
        site.flip = reducedMotion ? goal : THREE.MathUtils.damp(site.flip, goal, 13, dt);
        site.flag.rotation.z = .97 - 1.73 * site.flip;
        site.body.rotation.x = site.flip * -.13;
      }
    },
    hit(id: string): HitOutcome | null {
      const site = stands.find(({target}) => target.id === id);
      if (!enabled || !site?.target.alive || !site.target.inRange) return null;
      site.target.alive = false;
      site.paper.color.setHex(0x8fcfc0);
      postcard?.print(targets);
      return { id, kind: 'postmark', points: site.target.points, boostImpulse: 0, breachCharge: .2, isBoostGate: false };
    },
    reset() {
      for (const site of stands) {
        site.target.alive = true;
        site.target.inRange = false;
        site.flip = 0;
        site.paper.color.setHex(0xffffff);
      }
      postcard?.print(targets);
    },
    dispose() {
      for (const site of stands) site.stand.removeFromParent();
      postcard?.dispose();
      for (const resource of [brass,enamel,flagInk,frameShape,mastShape,faceShape,flagShape,...textures,...paint]) resource.dispose();
    },
  };
}

function makePostcard(cockpit: THREE.Group, stamps: THREE.Texture[]) {
  if (stamps.length !== TIDEPOST_STAMPS.length) return;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 260;
  const pen = canvas.getContext('2d');
  if (!pen) return;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const geometry = new THREE.PlaneGeometry(.34, .18);
  const material = new THREE.MeshStandardMaterial({ map: texture, roughness: .91, metalness: 0 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Sea mail | printed postmarks';
  mesh.position.set(0, .548, -1.19);
  mesh.rotation.x = -Math.PI / 2 - .125;
  cockpit.add(mesh);
  return {
    mesh,
    // The counter stays off the paintwork. Each impression is redrawn only when a set changes.
    print(targets: InteractiveTarget[], delivered = false) {
      pen.fillStyle = '#efddad';
      pen.fillRect(0, 0, canvas.width, canvas.height);
      pen.strokeStyle = '#a58565';
      pen.lineWidth = 3;
      pen.strokeRect(8, 8, 496, 244);
      pen.fillStyle = '#26474b';
      pen.font = 'bold 23px sans-serif';
      pen.fillText('潮汐邮路', 26, 40);
      pen.font = 'bold 18px sans-serif';
      pen.fillText('TIDE POST', 378, 39);
      // Keep the dock receipt in the carriage when a rider catches the hoop late on the bend.
      if (delivered) {
        pen.fillStyle = '#28585b';
        pen.fillRect(282, 13, 205, 35);
        pen.strokeStyle = pen.fillStyle = '#fff2cf';
        pen.lineWidth = 5;
        pen.beginPath(); pen.moveTo(294,29); pen.lineTo(303,38); pen.lineTo(321,20); pen.stroke();
        pen.font = 'bold 21px sans-serif';
        pen.fillText('POSTED', 344, 38);
        pen.fillStyle = '#26474b';
      }
      pen.fillRect(25, 52, 461, 3);
      targets.forEach((target, i) => {
        const x = 93 + i * 162, y = 150;
        pen.strokeStyle = target.alive ? '#c1a77e' : TIDEPOST_STAMPS[i].ink;
        pen.lineWidth = target.alive ? 2 : 6;
        pen.setLineDash(target.alive ? [8, 5] : []);
        pen.beginPath(); pen.arc(x, y, 66, 0, 2 * Math.PI); pen.stroke();
        pen.setLineDash([]);
        if (target.alive) {
          pen.fillStyle = '#a29275'; pen.textAlign = 'center'; pen.font = '19px sans-serif';
          pen.fillText('0' + (i + 1), x, y + 6); pen.textAlign = 'start';
        } else {
          pen.save();
          pen.globalCompositeOperation = 'multiply';
          pen.drawImage(stamps[i].image as HTMLCanvasElement, 38, 57, 182, 131, x - 49, y - 37, 98, 73);
          pen.restore();
        }
      });
      texture.needsUpdate = true;
    },
    dispose() { mesh.removeFromParent(); texture.dispose(); material.dispose(); geometry.dispose(); },
  };
}
