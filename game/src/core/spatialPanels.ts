import * as THREE from 'three';
import { getDictionary, type UiDictionary } from './i18n.ts';
import type { Locale } from './worldTypes.ts';

/**
 * T22 XR spatial panels: leaderboard / title wall / route map.
 *
 * The data shapes below are structurally identical to the E-zone read-only
 * contract `game/src/modes/panelData.ts` (`buildSpatialPanelData`, commit
 * 4ed1a62, contract E-T22.md). C owns all Three/Canvas rendering; E owns
 * persistence and the snapshot producer. At integration main.ts/engine feed
 * `SpatialPanelData` into `SpatialPanelDeck.setData(...)`; until then the
 * headless harness and tests feed the same shape as fixtures.
 *
 * Interaction model: a `SpatialPanelDeck` owns three CanvasTexture panels
 * (one per kind). Only the active panel is visible; its tab bar switches
 * kinds and its close button dismisses the deck. The deck is registered as a
 * child of CockpitHud3D.root so it inherits the cockpit anchor and XR
 * visibility. Ray picking against the active panel mesh is exposed via
 * `pick(ray)` / `activate(control)` for the B engine seam (C-T22 contract).
 */

// ---- E-T22 data contract (structural mirror; do not add writes here) ----

export interface PanelLeaderboardRow {
  readonly rank: number;
  readonly trackId: string;
  readonly modeId: string;
  readonly score: number;
  readonly lapTimeSec: number;
  readonly titleZh: string;
  readonly titleEn: string;
  readonly achievedAt: number;
}

export interface PanelTitleRow {
  readonly id: string;
  readonly zh: string;
  readonly en: string;
  readonly tier: number;
  readonly unlocked: boolean;
}

export interface PanelTrackSummary {
  readonly id: string;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly bestScore: number;
  readonly bestLapTimeSec: number | null;
  readonly postmarksCollected: number;
  readonly postmarksTotal: number;
}

export interface SpatialPanelData {
  readonly locale: Locale;
  readonly generatedAt: number;
  readonly leaderboard: ReadonlyArray<PanelLeaderboardRow>;
  readonly titles: ReadonlyArray<PanelTitleRow>;
  readonly tracks: ReadonlyArray<PanelTrackSummary>;
  readonly tidepost: {
    readonly collected: number;
    readonly total: number;
    readonly collectedIds: ReadonlyArray<string>;
  };
}

export type SpatialPanelId = 'leaderboard' | 'titles' | 'routes';
export type SpatialControlId = 'close' | 'tab-leaderboard' | 'tab-titles' | 'tab-routes';
export type SpatialSlot = 'left' | 'center' | 'right';

export const SPATIAL_PANEL_W = 768;
export const SPATIAL_PANEL_H = 960;
export const SPATIAL_PLANE_W_M = 0.62;
export const SPATIAL_PLANE_H_M = 0.775;

export interface SpatialRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface SpatialLayout {
  readonly width: number;
  readonly height: number;
  readonly close: SpatialRect;
  readonly tabs: Record<SpatialPanelId, SpatialRect>;
  readonly content: SpatialRect;
}

const MARGIN = 36;
const TAB_Y = 128;
const TAB_H = 84;

/** Pure control layout for the 768x960 panel texture. */
export function buildSpatialLayout(): SpatialLayout {
  const tabGap = 12;
  const tabW = (SPATIAL_PANEL_W - MARGIN * 2 - tabGap * 2) / 3;
  const tabX = (index: number): number => MARGIN + index * (tabW + tabGap);
  return {
    width: SPATIAL_PANEL_W,
    height: SPATIAL_PANEL_H,
    close: { x: SPATIAL_PANEL_W - 108, y: 28, w: 72, h: 72 },
    tabs: {
      leaderboard: { x: tabX(0), y: TAB_Y, w: tabW, h: TAB_H },
      titles: { x: tabX(1), y: TAB_Y, w: tabW, h: TAB_H },
      routes: { x: tabX(2), y: TAB_Y, w: tabW, h: TAB_H },
    },
    content: { x: MARGIN, y: 244, w: SPATIAL_PANEL_W - MARGIN * 2, h: SPATIAL_PANEL_H - 244 - 32 },
  };
}

function rectContains(rect: SpatialRect, x: number, y: number): boolean {
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
}

/** Map a design-space point to a panel control, or null. */
export function hitSpatialControl(layout: SpatialLayout, x: number, y: number): SpatialControlId | null {
  if (rectContains(layout.close, x, y)) return 'close';
  for (const id of ['leaderboard', 'titles', 'routes'] as const) {
    if (rectContains(layout.tabs[id], x, y)) return `tab-${id}`;
  }
  return null;
}

export function formatLapTime(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return '–';
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  return `${minutes}:${rest.toFixed(1).padStart(4, '0')}`;
}

const TRACK_ACCENT: Record<string, string> = {
  nightCity2077: '#2f7fd1',
  rainlineCity: '#2f7fd1',
  arcaneCastle: '#d9a441',
  tidepost: '#0e7490',
};

export interface SpatialDrawView {
  readonly locale: Locale;
  readonly hoverControl?: SpatialControlId | null;
  readonly pressedControl?: SpatialControlId | null;
}

/**
 * Pure canvas renderer for one spatial panel. Takes a 2D context so the
 * drawing contract is unit-testable with a mock context in Vitest and runs
 * for real in the browser harness / XR texture.
 */
export function drawSpatialPanel(
  ctx: CanvasRenderingContext2D,
  kind: SpatialPanelId,
  data: SpatialPanelData | null,
  view: SpatialDrawView,
): void {
  const dict = getDictionary(view.locale);
  const layout = buildSpatialLayout();
  ctx.clearRect(0, 0, SPATIAL_PANEL_W, SPATIAL_PANEL_H);

  // Panel glass body with a soft outer shadow.
  ctx.save();
  ctx.shadowColor = 'rgba(7,17,31,.35)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 12;
  const body = ctx.createLinearGradient(0, 10, 0, SPATIAL_PANEL_H - 10);
  body.addColorStop(0, 'rgba(255,255,255,.97)');
  body.addColorStop(1, 'rgba(237,244,250,.93)');
  roundRectPath(ctx, 10, 10, SPATIAL_PANEL_W - 20, SPATIAL_PANEL_H - 20, 36);
  ctx.fillStyle = body;
  ctx.fill();
  ctx.restore();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,.95)';
  roundRectPath(ctx, 11, 11, SPATIAL_PANEL_W - 22, SPATIAL_PANEL_H - 22, 35);
  ctx.stroke();

  // Header title + close.
  const titleKey = kind === 'leaderboard' ? 'spatialTabLeaderboard'
    : kind === 'titles' ? 'spatialTabTitles' : 'spatialTabRoutes';
  writeText(ctx, dict[titleKey], 48, 66, 42, 700, 'left', '#1b1e24');
  drawCloseButton(ctx, layout.close, view);

  // Tab bar.
  const tabDefs: Array<{ id: SpatialPanelId; key: 'spatialTabLeaderboard' | 'spatialTabTitles' | 'spatialTabRoutes' }> = [
    { id: 'leaderboard', key: 'spatialTabLeaderboard' },
    { id: 'titles', key: 'spatialTabTitles' },
    { id: 'routes', key: 'spatialTabRoutes' },
  ];
  for (const tab of tabDefs) {
    const rect = layout.tabs[tab.id];
    const control: SpatialControlId = `tab-${tab.id}`;
    const active = tab.id === kind;
    drawTab(ctx, rect, dict[tab.key], active,
      view.hoverControl === control, view.pressedControl === control);
  }

  if (!data) {
    writeText(ctx, dict.spatialEmptyBoard, SPATIAL_PANEL_W / 2, 560, 30, 500, 'center', '#555c67', 620);
    return;
  }
  if (kind === 'leaderboard') drawLeaderboard(ctx, data, dict, view);
  else if (kind === 'titles') drawTitleWall(ctx, data, dict);
  else drawRouteMap(ctx, data, dict);
}

function drawCloseButton(
  ctx: CanvasRenderingContext2D,
  rect: SpatialRect,
  view: SpatialDrawView,
): void {
  const hover = view.hoverControl === 'close';
  const pressed = view.pressedControl === 'close';
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  ctx.save();
  if (hover) {
    ctx.shadowColor = 'rgba(47,127,209,.4)';
    ctx.shadowBlur = 16;
  }
  ctx.beginPath();
  ctx.arc(cx, cy, rect.w / 2, 0, Math.PI * 2);
  ctx.fillStyle = pressed ? '#c3ccd6' : hover ? '#d2dce8' : '#e3e7ec';
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = '#22252b';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  const d = 16;
  ctx.beginPath();
  ctx.moveTo(cx - d / 2, cy - d / 2);
  ctx.lineTo(cx + d / 2, cy + d / 2);
  ctx.moveTo(cx + d / 2, cy - d / 2);
  ctx.lineTo(cx - d / 2, cy + d / 2);
  ctx.stroke();
}

function drawTab(
  ctx: CanvasRenderingContext2D,
  rect: SpatialRect,
  label: string,
  active: boolean,
  hover: boolean,
  pressed: boolean,
): void {
  const scale = hover && !active ? 1.02 : pressed ? 0.97 : 1;
  const w = rect.w * scale;
  const h = rect.h * scale;
  const x = rect.x + (rect.w - w) / 2;
  const y = rect.y + (rect.h - h) / 2;
  if (active) {
    fillRound(ctx, x, y, w, h, 20, pressed ? '#14161a' : '#24262a');
    writeText(ctx, label, x + w / 2, y + h / 2 + 1, 26, 650, 'center', '#ffffff', w - 20);
  } else {
    fillRound(ctx, x, y, w, h, 20, pressed ? '#c6cfd9' : hover ? '#d3deea' : 'rgba(223,225,228,.92)');
    if (hover) {
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(47,127,209,.65)';
      roundRectPath(ctx, x + 1.25, y + 1.25, w - 2.5, h - 2.5, 19);
      ctx.stroke();
    }
    writeText(ctx, label, x + w / 2, y + h / 2 + 1, 26, 620, 'center', '#22252b', w - 20);
  }
}

function drawLeaderboard(
  ctx: CanvasRenderingContext2D,
  data: SpatialPanelData,
  dict: UiDictionary,
  _view: SpatialDrawView,
): void {
  if (data.leaderboard.length === 0) {
    writeText(ctx, dict.spatialEmptyBoard, SPATIAL_PANEL_W / 2, 560, 30, 500, 'center', '#555c67', 620);
    return;
  }
  const rowH = 104;
  const gap = 10;
  const y0 = 252;
  const visible = data.leaderboard.slice(0, 6);
  visible.forEach((row, i) => {
    const y = y0 + i * (rowH + gap);
    const x = MARGIN;
    const w = SPATIAL_PANEL_W - MARGIN * 2;
    fillRound(ctx, x, y, w, rowH, 18, 'rgba(255,255,255,.78)');
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(36,39,44,.08)';
    roundRectPath(ctx, x + .75, y + .75, w - 1.5, rowH - 1.5, 17);
    ctx.stroke();

    const cy = y + rowH / 2;
    const rankColors = ['#d9a441', '#9aa7b4', '#b07a4f'];
    ctx.beginPath();
    ctx.arc(x + 52, cy, 30, 0, Math.PI * 2);
    ctx.fillStyle = rankColors[row.rank - 1] ?? '#e3e7ec';
    ctx.fill();
    writeText(ctx, String(row.rank), x + 52, cy + 1, 28, 700, 'center', row.rank <= 3 ? '#ffffff' : '#40464f');

    const title = data.locale === 'en-US' ? row.titleEn : row.titleZh;
    writeText(ctx, title, x + 104, cy - 15, 28, 650, 'left', '#1b1e24', 360);
    writeText(ctx, `${dict.spatialLapTime} ${formatLapTime(row.lapTimeSec)}`, x + 104, cy + 24, 21, 500, 'left', '#555c67');

    writeText(ctx, row.score.toLocaleString(data.locale), x + w - 28, cy - 12, 34, 700, 'right', '#1b1e24');
    writeText(ctx, dict.scoreLabel, x + w - 28, cy + 26, 20, 600, 'right', '#555c67');
  });
}

function drawTitleWall(ctx: CanvasRenderingContext2D, data: SpatialPanelData, dict: UiDictionary): void {
  const rowH = 66;
  const gap = 5;
  const y0 = 250;
  data.titles.slice(0, 9).forEach((title, i) => {
    const y = y0 + i * (rowH + gap);
    const x = MARGIN;
    const w = SPATIAL_PANEL_W - MARGIN * 2;
    fillRound(ctx, x, y, w, rowH, 14, 'rgba(255,255,255,.72)');
    const cy = y + rowH / 2;
    // Status marker.
    ctx.beginPath();
    ctx.arc(x + 40, cy, 20, 0, Math.PI * 2);
    ctx.fillStyle = title.unlocked ? '#1f6fc4' : '#d7dbe0';
    ctx.fill();
    if (title.unlocked) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(x + 31, cy);
      ctx.lineTo(x + 38, cy + 7);
      ctx.lineTo(x + 50, cy - 7);
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#8a8f98';
      ctx.lineWidth = 2.6;
      roundRectPath(ctx, x + 33, cy - 2, 14, 12, 3);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + 40, cy - 3, 5, Math.PI, 0);
      ctx.stroke();
    }
    writeText(ctx, data.locale === 'en-US' ? title.en : title.zh, x + 80, cy + 1, 26, 600, 'left',
      title.unlocked ? '#1b1e24' : '#8a8f98', 420);
    // Tier pips fill left-to-right (tier 1 = first gold pip).
    for (let p = 0; p < 3; p++) {
      ctx.beginPath();
      ctx.arc(x + w - 96 + p * 26, cy, 7, 0, Math.PI * 2);
      ctx.fillStyle = title.unlocked && p < title.tier ? '#d9a441' : 'rgba(36,39,44,.14)';
      ctx.fill();
    }
  });
  void dict;
}

function drawRouteMap(ctx: CanvasRenderingContext2D, data: SpatialPanelData, dict: UiDictionary): void {
  const cardH = 196;
  const gap = 18;
  const y0 = 250;
  data.tracks.slice(0, 3).forEach((track, i) => {
    const y = y0 + i * (cardH + gap);
    const x = MARGIN;
    const w = SPATIAL_PANEL_W - MARGIN * 2;
    fillRound(ctx, x, y, w, cardH, 22, 'rgba(255,255,255,.8)');
    const accent = TRACK_ACCENT[track.id] ?? '#2f7fd1';
    fillRound(ctx, x, y + 18, 8, cardH - 36, 4, accent);

    const name = data.locale === 'en-US' ? track.nameEn : track.nameZh;
    writeText(ctx, name, x + 34, y + 46, 34, 700, 'left', '#1b1e24', 420);

    const metrics: Array<[string, string]> = [
      [dict.spatialBestScore, track.bestScore.toLocaleString(data.locale)],
      [dict.spatialBestLap, formatLapTime(track.bestLapTimeSec)],
      [dict.spatialPostmarks, track.postmarksTotal > 0 ? `${track.postmarksCollected}/${track.postmarksTotal}` : '–'],
    ];
    metrics.forEach(([label, value], m) => {
      const mx = x + 34 + m * 220;
      writeText(ctx, label, mx, y + 104, 20, 600, 'left', '#555c67');
      writeText(ctx, value, mx, y + 140, 30, 700, 'left', '#1b1e24');
    });

    if (track.postmarksTotal > 0) {
      const barX = x + 34;
      const barW = w - 68;
      const barY = y + cardH - 26;
      fillRound(ctx, barX, barY, barW, 10, 5, 'rgba(32,34,38,.12)');
      const ratio = Math.min(1, track.postmarksCollected / track.postmarksTotal);
      if (ratio > 0) fillRound(ctx, barX, barY, Math.max(10, barW * ratio), 10, 5, accent);
    }
  });
}

function roundRectPath(
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
}

function fillRound(
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number,
  color: string | CanvasGradient,
): void {
  roundRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = color;
  ctx.fill();
}

function writeText(
  ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, weight: number,
  align: CanvasTextAlign, color: string, maxWidth?: number,
): void {
  ctx.font = `${weight} ${size}px -apple-system, BlinkMacSystemFont, "PingFang SC", Roboto, sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (maxWidth) ctx.fillText(text, x, y, maxWidth);
  else ctx.fillText(text, x, y);
}

// ---- Three.js panel + deck ----

interface SpatialRay {
  readonly origin: THREE.Vector3;
  readonly direction: THREE.Vector3;
}

export class SpatialPanel {
  readonly kind: SpatialPanelId;
  readonly root = new THREE.Group();
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly texture: THREE.CanvasTexture;
  private lastKey = '';
  private lastDrawAt = -1;

  constructor(kind: SpatialPanelId) {
    this.kind = kind;
    const canvas = document.createElement('canvas');
    canvas.width = SPATIAL_PANEL_W;
    canvas.height = SPATIAL_PANEL_H;
    this.ctx = canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(SPATIAL_PLANE_W_M, SPATIAL_PLANE_H_M),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthWrite: false, toneMapped: false }),
    );
    this.root.name = `SpatialPanel-${kind}`;
    this.root.add(this.mesh);
    this.root.visible = false;
  }

  /** Design-space control under a UV hit on the panel mesh. */
  controlAtUv(uv: THREE.Vector2): SpatialControlId | null {
    const layout = buildSpatialLayout();
    const x = uv.x * SPATIAL_PANEL_W;
    const y = (1 - uv.y) * SPATIAL_PANEL_H;
    return hitSpatialControl(layout, x, y);
  }

  redraw(
    now: number,
    data: SpatialPanelData | null,
    locale: Locale,
    hoverControl: SpatialControlId | null,
    pressedControl: SpatialControlId | null,
    force = false,
  ): void {
    const key = [locale, hoverControl, pressedControl, data?.generatedAt ?? 0,
      data?.leaderboard.length ?? -1, data?.titles.length ?? -1, data?.tracks.length ?? -1].join('|');
    if (!force && (key === this.lastKey || now - this.lastDrawAt < 0.05)) return;
    this.lastKey = key;
    this.lastDrawAt = now;
    if (!this.ctx) return;
    drawSpatialPanel(this.ctx, this.kind, data, { locale, hoverControl, pressedControl });
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

export interface SpatialDeckPick {
  readonly panelId: SpatialPanelId;
  readonly control: SpatialControlId;
}

export type SpatialDeckActivation =
  | { readonly type: 'close' }
  | { readonly type: 'tab'; readonly panel: SpatialPanelId };

export const SLOT_POSITIONS: Record<SpatialSlot, THREE.Vector3> = {
  left: new THREE.Vector3(-0.62, 0, 0),
  center: new THREE.Vector3(0, 0, 0),
  right: new THREE.Vector3(0.62, 0, 0),
};

/**
 * Owns the three spatial panels and the open/switch/close/placement state.
 * The deck root is mounted by CockpitHud3D; the engine seam calls `pick`
 * with the active XR aim ray and `activate` for select events.
 */
export class SpatialPanelDeck {
  readonly root = new THREE.Group();
  private readonly panels: Record<SpatialPanelId, SpatialPanel>;
  private readonly raycaster = new THREE.Raycaster();
  private data: SpatialPanelData | null = null;
  private locale: Locale = 'zh-CN';
  private hoverControl: SpatialControlId | null = null;
  private pressedControl: SpatialControlId | null = null;
  activeId: SpatialPanelId | null = null;
  slot: SpatialSlot = 'center';

  constructor() {
    this.root.name = 'SpatialPanelDeck';
    this.panels = {
      leaderboard: new SpatialPanel('leaderboard'),
      titles: new SpatialPanel('titles'),
      routes: new SpatialPanel('routes'),
    };
    for (const panel of Object.values(this.panels)) this.root.add(panel.root);
  }

  setData(data: SpatialPanelData | null): void {
    this.data = data;
    if (data) this.locale = data.locale;
    this.redrawActive(0, true);
  }

  setLocale(locale: Locale): void {
    if (this.locale === locale) return;
    this.locale = locale;
    this.redrawActive(performance.now() / 1000, true);
  }

  setHover(control: SpatialControlId | null): void {
    if (this.hoverControl === control) return;
    this.hoverControl = control;
    this.redrawActive(performance.now() / 1000, true);
  }

  notePress(control: SpatialControlId): void {
    this.pressedControl = control;
    this.redrawActive(performance.now() / 1000, true);
    window.setTimeout(() => {
      if (this.pressedControl === control) {
        this.pressedControl = null;
        this.redrawActive(performance.now() / 1000, true);
      }
    }, 220);
  }

  open(id: SpatialPanelId): void {
    this.activeId = id;
    this.hoverControl = null;
    this.applyVisibility();
    this.redrawActive(performance.now() / 1000, true);
  }

  close(): void {
    this.activeId = null;
    this.hoverControl = null;
    this.pressedControl = null;
    this.applyVisibility();
  }

  switchTab(id: SpatialPanelId): void {
    this.open(id);
  }

  setSlot(slot: SpatialSlot): void {
    this.slot = slot;
    this.positionActive();
  }

  /** Panels are a pause/menu surface: resuming the ride dismisses them. */
  syncRideState(paused: boolean): void {
    if (!paused && this.activeId) this.close();
  }

  getActivePanel(): SpatialPanel | null {
    return this.activeId ? this.panels[this.activeId] : null;
  }

  /** Inspectable interaction state for harnesses and the engine seam. */
  getState(): {
    readonly activeId: SpatialPanelId | null;
    readonly slot: SpatialSlot;
    readonly hoverControl: SpatialControlId | null;
    readonly pressedControl: SpatialControlId | null;
    readonly meshCount: number;
    readonly visiblePanels: ReadonlyArray<SpatialPanelId>;
    readonly activePosition: { readonly x: number; readonly y: number; readonly z: number } | null;
  } {
    const active = this.getActivePanel();
    return {
      activeId: this.activeId,
      slot: this.slot,
      hoverControl: this.hoverControl,
      pressedControl: this.pressedControl,
      meshCount: this.meshCount,
      visiblePanels: (Object.keys(this.panels) as SpatialPanelId[])
        .filter((id) => this.panels[id].root.visible),
      activePosition: active
        ? { x: active.root.position.x, y: active.root.position.y, z: active.root.position.z }
        : null,
    };
  }

  /** Ray pick against the visible active panel; mirrors XrInputController. */
  pick(ray: SpatialRay): SpatialDeckPick | null {
    const panel = this.getActivePanel();
    if (!panel || !panel.root.visible) return null;
    this.raycaster.set(ray.origin, ray.direction);
    this.raycaster.far = 4.5;
    const hits = this.raycaster.intersectObject(panel.mesh, false);
    if (hits.length > 0 && hits[0].uv) {
      const control = panel.controlAtUv(hits[0].uv);
      return control ? { panelId: panel.kind, control } : null;
    }
    return null;
  }

  /** Apply a select activation; tab switches and close are consumed here. */
  activate(control: SpatialControlId): SpatialDeckActivation | null {
    if (control === 'close') {
      this.close();
      return { type: 'close' };
    }
    if (control.startsWith('tab-')) {
      const panel = control.slice(4) as SpatialPanelId;
      this.open(panel);
      return { type: 'tab', panel };
    }
    return null;
  }

  update(now: number): void {
    this.redrawActive(now, false);
  }

  /** Number of panel meshes owned (draw-call budget evidence). */
  get meshCount(): number {
    return Object.values(this.panels).length;
  }

  dispose(): void {
    for (const panel of Object.values(this.panels)) panel.dispose();
  }

  private applyVisibility(): void {
    for (const panel of Object.values(this.panels)) {
      panel.root.visible = panel.kind === this.activeId;
    }
    this.positionActive();
  }

  private positionActive(): void {
    const panel = this.getActivePanel();
    if (panel) panel.root.position.copy(SLOT_POSITIONS[this.slot]);
  }

  private redrawActive(now: number, force: boolean): void {
    const panel = this.getActivePanel();
    if (!panel) return;
    panel.redraw(now, this.data, this.locale, this.hoverControl, this.pressedControl, force);
  }
}
