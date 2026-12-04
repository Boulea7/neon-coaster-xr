// Exercise the production page, Three.js cockpit picking and lap settlement with
// zero controller slots connected. The browser supplies the event frame in XR.
// This fixture supplies equivalent reference-space poses and a hand skeleton.
import { createServer } from 'vite';
import { launchChromeAndConnect } from './lib/visual.mjs';

async function ride() {
  const { NeonCoasterEngine } = await import('/src/core/gameEngine.ts');
  const spatial = await import('/src/core/spatialPanels.ts');
  const layout = await import('/src/core/xrPanelLayout.ts');
  const verify = (ok, step) => { if (!ok) throw Error(step); };
  const click = id => document.getElementById(id).click();
  const snap = () => window.__NEON_COASTER__.getSnapshot();
  for (const title of ['Look', 'Pinch', 'Open your hand']) {
    verify(document.getElementById('onboarding-step-title').textContent.includes(title), title);
    click('onboarding-next');
  }
  click('track-castle'); verify(snap().trackId === 'arcaneCastle', 'station route selection');
  click('track-city'); click('btn-settings'); click('btn-ranking');
  verify(!document.getElementById('ranking-controls').hidden, 'station leaderboard');
  click('btn-back'); click('btn-back'); click('btn-board');
  verify(!snap().telemetry.paused, 'board');

  let engine;
  const original = NeonCoasterEngine.prototype.getUiSnapshot;
  NeonCoasterEngine.prototype.getUiSnapshot = function() { engine = this; return original.call(this); };
  try { snap(); } finally { NeonCoasterEngine.prototype.getUiSnapshot = original; }
  engine.renderer.setAnimationLoop(null);
  const session = Object.assign(new EventTarget(), {inputSources: [], visibilityState: 'visible', end: async()=>{}});
  const vector = (x=0, y=0, z=0) => engine.camera.position.clone().set(x,y,z);
  const identity = () => engine.cameraRig.matrix.clone().identity();
  const ref = {};
  Object.assign(engine.renderer.xr, {getSession: () => session, getReferenceSpace: () => ref, isPresenting: true});
  engine.xrSession = session;
  engine.xrSessionMode = 'immersive-vr';
  engine.renderer.xr.dispatchEvent({type:'sessionstart'});
  const update = () => {
    // Let the cockpit texture and its hit regions reach their normal refresh interval.
    for (let i = 0; i < 6; i++) engine.tick(1/72);
    engine.scene.updateMatrixWorld(true);
  };
  const pinchRect = (mesh, hit, canvasWidth, canvasHeight) => {
    const {width, height} = mesh.geometry.parameters;
    const target = vector(((hit.x+hit.w/2)/canvasWidth-.5)*width,
      (.5-(hit.y+hit.h/2)/canvasHeight)*height, 0);
    mesh.localToWorld(target);
    const eye = engine.camera.getWorldPosition(vector());
    engine.cameraRig.worldToLocal(eye);
    engine.cameraRig.worldToLocal(target);
    const matrix = identity().lookAt(eye,target,vector(0,1,0)).setPosition(eye);
    session.dispatchEvent(Object.assign(new Event('selectstart'), {
      inputSource: {targetRayMode:'transient-pointer', handedness:'right', targetRaySpace:{}},
      frame: {getPose:()=>({transform:{matrix:matrix.elements}})},
    }));
  };
  const select = action => {
    update();
    const hud = engine.hud3d;
    const hit = hud.getLayoutSnapshot().hits.find(item => item.action === action && item.enabled);
    verify(hit, 'reachable control ' + action);
    pinchRect(hud.hitMesh,hit,layout.COCKPIT_CANVAS_W,layout.COCKPIT_CANVAS_H);
  };
  select('accelerate'); verify(snap().drive === 1, 'pinch throttle');
  select('brake'); verify(snap().drive === 0, 'pinch brake');
  const joints = new Map();
  joints.set('wrist', {x:0,y:1.3,z:0}); joints.set('thumb-tip',{x:-.08,y:1.36,z:0});
  for (const finger of ['index','middle','ring','pinky']) {
    joints.set(finger+'-finger-phalanx-proximal',{x:0,y:1.37,z:0});
    joints.set(finger+'-finger-tip',{x:0,y:1.49,z:0});
  }
  const hand = {handedness:'right', targetRayMode:'tracked-pointer', hand:{get:key=>key}};
  session.inputSources.push(hand);
  const frame = {getViewerPose:()=>({transform:{position:{y:1.6},matrix:identity().elements}}),
    getJointPose:key=>joints.has(key) ? {transform:{position:joints.get(key)}} : null};
  engine.input.updateFrame(frame);
  await new Promise(resolve=>setTimeout(resolve,510));
  engine.input.updateFrame(frame);
  verify(snap().telemetry.paused, 'open palm pauses');
  select('open_settings'); select('toggle_horizon'); verify(snap().horizonAnchor, 'horizon');
  select('cycle_limit'); verify(snap().speedLimit === 45, 'speed limit');
  select('cycle_comfort'); select('toggle_audio'); select('toggle_lang');
  select('toggle_track'); verify(snap().trackId === 'arcaneCastle', 'cockpit route selection');
  select('close_settings'); select('toggle_pause'); verify(!snap().telemetry.paused, 'resume');
  // Start immediately before the timing beam so a test does not take a whole real-time lap.
  engine.physics.u = .999999; update();
  verify(snap().telemetry.paused && snap().result.score > 0, 'finish and settle');
  verify(engine.getLeaderboard().some(row=>row.score===snap().result.score), 'score saved on finish');
  select('open_spatial'); verify(engine.hud3d.spatialDeck.activeId === 'leaderboard', 'results leaderboard');
  update();
  const deck = engine.hud3d.spatialDeck;
  const panel = deck.getActivePanel();
  pinchRect(panel.mesh, spatial.buildSpatialLayout().close, spatial.SPATIAL_PANEL_W, spatial.SPATIAL_PANEL_H);
  verify(!deck.activeId, 'close leaderboard');
  const input = engine.getDiagnostics().input;
  select('restart'); verify(!snap().telemetry.paused && !snap().result, 'restart');
  select('toggle_pause'); select('return_station'); verify(snap().atStation, 'return to station');
  verify(input.connectedControllers === 0 && input.handPinchConsumed, 'zero controllers');
  return 'guide → routes → station rankings → board → throttle/brake → open palm → settings → resume → results → rankings → restart → station';
}

const server = await createServer({logLevel:'error', server:{host:'127.0.0.1',port:0}});
let browser;
try {
  await server.listen();
  const {port} = server.httpServer.address();
  browser = await launchChromeAndConnect({width:900,height:524,url:'http://127.0.0.1:'+port+'/?lang=en&display=screen'});
  console.log(await browser.session.evaluate('('+ride.toString()+')()'));
} finally {
  await browser?.close();
  await server.close();
}
