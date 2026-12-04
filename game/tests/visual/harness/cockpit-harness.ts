/**
 * T14 headless inspection harness for CockpitHud3D.
 *
 * Renders the real C-owned cockpit panel class in a Three.js scene with an
 * inspection camera that frames the 0.85x0.35 m panel large enough for
 * screenshot baselines. Interaction checks go through the same public
 * methods the engine seam will call (hitTestUv + handleSelection), using
 * design-space coordinates derived from the 1024x420 texture layout.
 *
 * Exposed on window.__COCKPIT_HARNESS__ for the CDP baseline script.
 */
import * as THREE from 'three';
import { CockpitHud3D, type CockpitHudAction, type CockpitHudRenderState } from '../../../src/core/cockpitHud3d.ts';
import type { RideTelemetry } from '../../../src/core/worldTypes.ts';

const canvas = document.getElementById('harness-canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(1);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.05, 50);
// Inspection framing: panel at origin with a slight mount tilt, camera close
// enough that the 1024x420 texture is legible in 1280x720 captures.
camera.position.set(0, 0.04, 1.02);
camera.lookAt(0, 0, 0);

const hud = new CockpitHud3D();
hud.root.position.set(0, 0, 0);
hud.root.rotation.x = -0.12;
hud.root.visible = true;
scene.add(hud.root);

function telemetry(over: Partial<RideTelemetry> = {}): RideTelemetry {
  return {
    u: 0.42,
    speedMps: 24,
    speedKmh: 86,
    gForce: 1.4,
    lateralG: 0.3,
    lap: 1,
    inLift: false,
    mrMode: false,
    breachActive: false,
    boostActive: false,
    paused: true,
    score: 12400,
    combo: 3,
    carPosition: new THREE.Vector3(),
    carForward: new THREE.Vector3(0, 0, -1),
    ...over,
  };
}

function state(over: Partial<CockpitHudRenderState> = {}): CockpitHudRenderState {
  return {
    // T04 closure: the harness mirrors the real engine snapshot, which now
    // carries the canonical id so dictionary lookups resolve track names.
    trackId: 'rainlineCity',
    locale: 'zh-CN',
    comfortMode: 'comfort_vignette',
    challengeModeLabel: '街机连击',
    targetsEnabled: true,
    zone: 'boost',
    section: null,
    postmarks: 0,
    breachCharge: 0.8,
    muted: false,
    hoveredAction: null,
    ...over,
    // Always normalize telemetry through the full RideTelemetry factory so
    // scenario overrides can pass partial fields.
    telemetry: over.telemetry ? telemetry(over.telemetry) : telemetry(),
  };
}

let current: CockpitHudRenderState = state();
let clock = 10;

function renderFrame(): void {
  hud.update(clock, current);
  renderer.render(scene, camera);
}

function applyScenario(name: string): void {
  switch (name) {
    case 'paused-zh':
      current = state();
      break;
    case 'paused-en-hover-resume':
      current = state({ locale: 'en-US', hoveredAction: 'toggle_pause' });
      break;
    case 'settings-zh':
      current = state();
      hud.handleSelection('open_settings');
      break;
    case 'settings-en':
      current = state({ locale: 'en-US', challengeModeLabel: 'Arcade Combo' });
      hud.handleSelection('open_settings');
      break;
    case 'riding-zh':
      current = state({ telemetry: telemetry({ paused: false, speedKmh: 132, gForce: 2.6, score: 48200, combo: 7 }), breachCharge: 0.8 });
      break;
    case 'riding-en-breach-charging':
      current = state({
        locale: 'en-US',
        telemetry: telemetry({ paused: false, speedKmh: 96, gForce: 1.8, score: 21300, combo: 2 }),
        breachCharge: 0.2,
      });
      break;
    default:
      throw new Error('Unknown cockpit scenario: ' + name);
  }
  clock += 0.1;
  renderFrame();
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderFrame();
});

renderFrame();

export interface CockpitHarnessApi {
  ready: boolean;
  scenario: (name: string) => void;
  hover: (action: CockpitHudAction | null) => void;
  press: (action: CockpitHudAction) => void;
  navigate: (action: 'open_settings' | 'close_settings') => boolean;
  pickDesign: (dx: number, dy: number) => CockpitHudAction | null;
  activateDesign: (dx: number, dy: number) => CockpitHudAction | null;
  layout: () => ReturnType<CockpitHud3D['getLayoutSnapshot']>;
  spatialState: () => ReturnType<CockpitHud3D['spatialDeck']['getState']>;
  spatialClose: () => void;
  render: () => void;
}

const api: CockpitHarnessApi = {
  ready: true,
  scenario: applyScenario,
  hover(action) {
    current = { ...current, hoveredAction: action };
    clock += 0.1;
    renderFrame();
  },
  press(action) {
    hud.notePress(action);
    clock += 0.02;
    renderFrame();
  },
  navigate(action) {
    const consumed = hud.handleSelection(action);
    clock += 0.1;
    renderFrame();
    return consumed;
  },
  pickDesign(dx, dy) {
    const uv = new THREE.Vector2(dx / 1024, 1 - dy / 420);
    return hud.hitTestUv(uv);
  },
  activateDesign(dx, dy) {
    const action = api.pickDesign(dx, dy);
    if (action) hud.handleSelection(action);
    clock += 0.1;
    renderFrame();
    return action;
  },
  layout() {
    return hud.getLayoutSnapshot();
  },
  spatialState() {
    return hud.spatialDeck.getState();
  },
  spatialClose() {
    hud.spatialDeck.close();
    renderFrame();
  },
  render() {
    renderFrame();
  },
};

declare global {
  interface Window {
    __COCKPIT_HARNESS__?: CockpitHarnessApi;
  }
}
window.__COCKPIT_HARNESS__ = api;
