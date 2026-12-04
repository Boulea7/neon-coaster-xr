/**
 * T22 headless inspection harness for SpatialPanelDeck.
 *
 * Renders the real C-owned spatial panel deck (leaderboard / title wall /
 * route map) in a Three.js scene with an inspection camera framing the
 * 0.62x0.775 m panels. Interaction checks build a real world-space aim ray
 * from the camera through a design-space point on the active texture and call
 * the same `deck.pick(ray)` / `deck.activate(control)` seam the B engine patch
 * routes controller rays into (see docs/iterate/contracts/C-T22.md).
 *
 * The fixture is shaped exactly like E-T22 `buildSpatialPanelData` output
 * (game/src/modes/panelData.ts); integration swaps the fixture for the real
 * snapshot with no adapter because the C interfaces are structural mirrors.
 *
 * Exposed on window.__SPATIAL_HARNESS__ for the CDP baseline script.
 */
import * as THREE from 'three';
import {
  SpatialPanelDeck,
  SPATIAL_PANEL_H,
  SPATIAL_PANEL_W,
  SPATIAL_PLANE_H_M,
  SPATIAL_PLANE_W_M,
  type SpatialControlId,
  type SpatialDeckActivation,
  type SpatialDeckPick,
  type SpatialPanelData,
  type SpatialSlot,
} from '../../../src/core/spatialPanels.ts';

const canvas = document.getElementById('harness-canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(1);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.05, 50);
// Frame the 768x960 (0.62x0.775 m) panel with a small margin at 900x1200.
camera.position.set(0, 0, 1.16);
camera.lookAt(0, 0, 0);

const deck = new SpatialPanelDeck();
deck.root.position.set(0, 0, 0);
scene.add(deck.root);

const ZH_DATA: SpatialPanelData = {
  locale: 'zh-CN',
  generatedAt: 1_733_000_000_000,
  leaderboard: [
    { rank: 1, trackId: 'tidepost', modeId: 'arcade', score: 52300, lapTimeSec: 58.42, titleZh: '海邮大师', titleEn: 'Harbour Master', achievedAt: 1_732_900_000_000 },
    { rank: 2, trackId: 'arcaneCastle', modeId: 'time_trial', score: 41200, lapTimeSec: 57.1, titleZh: '城堡法师', titleEn: 'Castle Mage', achievedAt: 1_732_800_000_000 },
    { rank: 3, trackId: 'nightCity2077', modeId: 'arcade', score: 38950, lapTimeSec: 59.9, titleZh: '雨线疾行者', titleEn: 'Rainline Runner', achievedAt: 1_732_700_000_000 },
    { rank: 4, trackId: 'tidepost', modeId: 'challenge', score: 31200, lapTimeSec: 56.8, titleZh: '潮汐信使', titleEn: 'Tide Courier', achievedAt: 1_732_600_000_000 },
    { rank: 5, trackId: 'arcaneCastle', modeId: 'arcade', score: 27400, lapTimeSec: 58.7, titleZh: '星湖骑手', titleEn: 'Starlake Rider', achievedAt: 1_732_500_000_000 },
    { rank: 6, trackId: 'nightCity2077', modeId: 'time_trial', score: 24100, lapTimeSec: 60.4, titleZh: '霓虹夜客', titleEn: 'Neon Night Owl', achievedAt: 1_732_400_000_000 },
  ],
  titles: [
    { id: 'first_ride', zh: '初次乘坐', en: 'First Ride', tier: 1, unlocked: true },
    { id: 'rainline_900', zh: '雨线九百', en: 'Rainline 900', tier: 2, unlocked: true },
    { id: 'castle_corkscrew', zh: '城堡螺旋', en: 'Castle Corkscrew', tier: 2, unlocked: true },
    { id: 'postmaster', zh: '海邮局长', en: 'Harbour Postmaster', tier: 3, unlocked: true },
    { id: 'scenic_dreamer', zh: '观景梦想家', en: 'Scenic Dreamer', tier: 2, unlocked: false },
    { id: 'speed_demon', zh: '极速恶魔', en: 'Speed Demon', tier: 3, unlocked: false },
    { id: 'combo_master', zh: '连击大师', en: 'Combo Master', tier: 3, unlocked: false },
    { id: 'mr_explorer', zh: 'MR 探索者', en: 'MR Explorer', tier: 2, unlocked: false },
    { id: 'full_collection', zh: '邮戳全收', en: 'Stamp Collector', tier: 3, unlocked: false },
  ],
  tracks: [
    { id: 'nightCity2077', nameZh: '雨线城', nameEn: 'Rainline City', bestScore: 38950, bestLapTimeSec: 59.9, postmarksCollected: 0, postmarksTotal: 0 },
    { id: 'arcaneCastle', nameZh: '魔导城堡', nameEn: 'Arcane Castle', bestScore: 41200, bestLapTimeSec: 57.1, postmarksCollected: 0, postmarksTotal: 0 },
    { id: 'tidepost', nameZh: '潮汐邮路', nameEn: 'Tidepost Run', bestScore: 52300, bestLapTimeSec: 55.2, postmarksCollected: 3, postmarksTotal: 3 },
  ],
  tidepost: { collected: 3, total: 3, collectedIds: ['harbor', 'strait', 'grotto'] },
};

const EN_DATA: SpatialPanelData = {
  ...ZH_DATA,
  locale: 'en-US',
  leaderboard: ZH_DATA.leaderboard.map((row) => ({ ...row })),
  titles: ZH_DATA.titles.map((title) => ({ ...title })),
  tracks: ZH_DATA.tracks.map((track) => ({ ...track })),
  tidepost: { ...ZH_DATA.tidepost, collectedIds: [...ZH_DATA.tidepost.collectedIds] },
};

function renderFrame(): void {
  deck.update(performance.now() / 1000);
  renderer.render(scene, camera);
}

function applyScenario(name: string): void {
  switch (name) {
    case 'leaderboard-zh':
      deck.setData(ZH_DATA);
      deck.open('leaderboard');
      break;
    case 'titles-zh':
      deck.setData(ZH_DATA);
      deck.open('titles');
      break;
    case 'routes-zh':
      deck.setData(ZH_DATA);
      deck.open('routes');
      break;
    case 'leaderboard-en':
      deck.setData(EN_DATA);
      deck.open('leaderboard');
      break;
    case 'empty-zh':
      deck.setData(null);
      deck.open('leaderboard');
      break;
    case 'routes-zh-hover-tab':
      deck.setData(ZH_DATA);
      deck.open('routes');
      deck.setHover('tab-titles');
      break;
    default:
      throw new Error('Unknown spatial scenario: ' + name);
  }
  renderFrame();
}

/**
 * Build the world-space aim ray that passes through the design-space point on
 * the active panel texture. This is the harness equivalent of a controller ray
 * aimed at that control; `deck.pick` performs the real Raycaster/UV hit.
 */
function rayThroughDesign(dx: number, dy: number): { origin: THREE.Vector3; direction: THREE.Vector3 } | null {
  const panel = deck.getActivePanel();
  if (!panel) return null;
  scene.updateMatrixWorld(true);
  const localX = (dx / SPATIAL_PANEL_W - 0.5) * SPATIAL_PLANE_W_M;
  const localY = (0.5 - dy / SPATIAL_PANEL_H) * SPATIAL_PLANE_H_M;
  const worldPoint = panel.mesh.localToWorld(new THREE.Vector3(localX, localY, 0));
  const origin = camera.position.clone();
  const direction = worldPoint.sub(origin).normalize();
  return { origin, direction };
}

function pickDesign(dx: number, dy: number): SpatialDeckPick | null {
  const ray = rayThroughDesign(dx, dy);
  if (!ray) return null;
  return deck.pick(ray);
}

export interface SpatialClickResult {
  readonly pick: SpatialDeckPick | null;
  readonly activation: SpatialDeckActivation | null;
}

export interface SpatialHarnessApi {
  ready: boolean;
  scenario: (name: string) => void;
  state: () => ReturnType<SpatialPanelDeck['getState']>;
  pickDesign: (dx: number, dy: number) => SpatialDeckPick | null;
  hoverDesign: (dx: number, dy: number) => SpatialControlId | null;
  clickDesign: (dx: number, dy: number) => SpatialClickResult;
  setSlot: (slot: SpatialSlot) => void;
  syncPaused: (paused: boolean) => void;
  drawCalls: () => number;
  render: () => void;
}

const api: SpatialHarnessApi = {
  ready: true,
  scenario: applyScenario,
  state: () => deck.getState(),
  pickDesign,
  hoverDesign(dx, dy) {
    const pick = pickDesign(dx, dy);
    deck.setHover(pick?.control ?? null);
    renderFrame();
    return pick?.control ?? null;
  },
  clickDesign(dx, dy) {
    const pick = pickDesign(dx, dy);
    if (!pick) return { pick: null, activation: null };
    deck.notePress(pick.control);
    const activation = deck.activate(pick.control);
    renderFrame();
    return { pick, activation };
  },
  setSlot(slot) {
    deck.setSlot(slot);
    renderFrame();
  },
  syncPaused(paused) {
    deck.syncRideState(paused);
    renderFrame();
  },
  drawCalls() {
    renderFrame();
    return renderer.info.render.calls;
  },
  render: renderFrame,
};

declare global {
  interface Window {
    __SPATIAL_HARNESS__?: SpatialHarnessApi;
  }
}
window.__SPATIAL_HARNESS__ = api;

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderFrame();
});

applyScenario('leaderboard-zh');
