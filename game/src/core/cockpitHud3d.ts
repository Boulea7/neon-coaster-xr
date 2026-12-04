import * as THREE from 'three';
import { getDictionary, type UiDictionary } from './i18n.ts';
import { nextTrack } from './worldTypes.ts';
import type { TidepostSection } from '../worlds/tidepostRoute.ts';
import type { ComfortMode, Locale, RideTelemetry, TrackId, TrackZone } from './worldTypes.ts';
import {
  buildCockpitLayout,
  hitTestLayout,
  navigateCockpitPage,
  COCKPIT_CANVAS_H as HEIGHT,
  COCKPIT_CANVAS_W as WIDTH,
  type CockpitHudAction,
  type CockpitLayoutHit,
  type CockpitPage,
} from './xrPanelLayout.ts';
import { SpatialPanelDeck } from './spatialPanels.ts';

export type { CockpitHudAction } from './xrPanelLayout.ts';

export interface CockpitHudRenderState {
  trackId: TrackId;
  locale: Locale;
  comfortMode: ComfortMode;
  challengeModeLabel: string;
  targetsEnabled: boolean;
  zone: TrackZone;
  section: TidepostSection | null;
  postmarks: number;
  telemetry: RideTelemetry;
  breachCharge: number;
  muted: boolean;
  horizonAnchor?: boolean;
  speedLimit?: number;
  drive?: number;
  result?: {score: number; seconds: number} | null;
  hoveredAction: CockpitHudAction | null;
}

const FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", Roboto, sans-serif';
const INK = '#22252b';
const INK_MUTED = '#494d53';
const THEME_BLUE = '#1f6fc4';

type IconName = 'play' | 'pause' | 'restart' | 'home' | 'settings' | 'chevron-left' | 'breach' | 'panels';
type ButtonTone = 'dark' | 'light' | 'blue' | 'teal';

/**
 * The ride face exposes speed and pause. Its paused face opens settings, rankings
 * and a return to the station. All input paths use the same panel hit regions.
 */
export class CockpitHud3D {
  readonly root = new THREE.Group();
  readonly hitMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly texture: THREE.CanvasTexture;
  private readonly panelFill?: CanvasGradient;
  private readonly panelReflection?: CanvasGradient;
  private hitAreas: CockpitLayoutHit[] = [];
  private page: CockpitPage = 'main';
  private pressedAction: CockpitHudAction | null = null;
  private pressedAtWall = 0;
  private lastDrawTime = -1;
  private lastSignature = '';
  /** T22 read-only spatial panels (leaderboard / title wall / route map). */
  readonly spatialDeck = new SpatialPanelDeck();

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    this.ctx = canvas.getContext('2d');
    if (this.ctx) {
      this.panelFill = this.ctx.createLinearGradient(10, 0, WIDTH - 10, HEIGHT);
      this.panelFill.addColorStop(0, 'rgba(255,255,255,.94)');
      this.panelFill.addColorStop(.66, 'rgba(241,246,250,.86)');
      this.panelFill.addColorStop(1, 'rgba(247,251,254,.92)');
      this.panelReflection = this.ctx.createLinearGradient(10, 0, WIDTH - 10, HEIGHT);
      this.panelReflection.addColorStop(0, 'rgba(255,255,255,.98)');
      this.panelReflection.addColorStop(.42, 'rgba(255,255,255,0)');
      this.panelReflection.addColorStop(.73, 'rgba(255,255,255,0)');
      this.panelReflection.addColorStop(1, 'rgba(220,239,255,.56)');
    }
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.hitMesh = new THREE.Mesh(new THREE.PlaneGeometry(.85, .35), new THREE.MeshBasicMaterial({
      map: this.texture, transparent: true, depthWrite: false, toneMapped: false,
    }));
    this.root.name = 'CockpitHud3D';
    this.root.visible = false;
    this.root.add(this.hitMesh);
    // T22 deck floats above the dash panel; scaled to keep the content panels
    // at a comfortable angular size from the seated eye (tunable in T07).
    this.spatialDeck.root.position.set(0, 0.66, -0.02);
    this.spatialDeck.root.scale.setScalar(0.82);
    this.root.add(this.spatialDeck.root);
  }

  hitTestUv(uv: THREE.Vector2): CockpitHudAction | null {
    const x = uv.x * WIDTH;
    const y = (1 - uv.y) * HEIGHT;
    return hitTestLayout(this.hitAreas, x, y);
  }

  /** Current page and hit descriptors (tests / headless harness). */
  getLayoutSnapshot(): { page: CockpitPage; hits: ReadonlyArray<CockpitLayoutHit> } {
    return { page: this.page, hits: this.hitAreas };
  }

  /**
   * Select (controller trigger / gaze-click / pointer) activation routed from
   * the engine seam. Returns true when the HUD consumed the action as internal
   * page navigation; the engine must then NOT dispatch it to the gameplay
   * action switch.
   */
  handleSelection(action: CockpitHudAction): boolean {
    this.notePress(action);
    if (action === 'open_spatial') {
      this.spatialDeck.open('leaderboard');
      return true;
    }
    const nextPage = navigateCockpitPage(this.page, action);
    if (nextPage) {
      this.page = nextPage;
      this.lastSignature = '';
      return true;
    }
    return false;
  }

  /** Visual press feedback for a cockpit hit (called by the select seam). */
  notePress(action: CockpitHudAction): void {
    this.pressedAction = action;
    this.pressedAtWall = performance.now();
  }

  update(now: number, state: CockpitHudRenderState): void {
    const t = state.telemetry;
    const pressTick = this.pressedAction && performance.now() - this.pressedAtWall < 260
      ? Math.round((performance.now() - this.pressedAtWall) / 50) : 0;
    const signature = [
      this.page, state.trackId, state.locale, state.comfortMode, state.challengeModeLabel, state.targetsEnabled,
      state.zone, state.section, state.postmarks, Math.round(t.speedKmh), t.gForce.toFixed(1), t.lap, t.score, t.combo,
      Math.round(state.breachCharge * 100), t.breachActive, t.paused, t.mrMode, state.muted,
      state.horizonAnchor, state.speedLimit, state.drive, state.result?.seconds, state.hoveredAction, this.pressedAction, pressTick,
    ].join('|');
    if (this.lastSignature === signature || now - this.lastDrawTime < .06) return;
    this.lastSignature = signature;
    this.lastDrawTime = now;

    const ctx = this.ctx;
    if (!ctx || !this.panelFill || !this.panelReflection) return;
    const dict = getDictionary(state.locale);

    const layout = buildCockpitLayout({
      page: this.page,
      paused: t.paused,
      targetsEnabled: state.targetsEnabled,
      mrMode: t.mrMode,
    });
    this.hitAreas = layout.map((hit) => {
      if (hit.action === 'trigger_breach') {
        return { ...hit, enabled: state.breachCharge >= .5 && !t.breachActive };
      }
      return hit;
    });

    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    this.drawPanelBackground(ctx);
    const pressAge = (performance.now() - this.pressedAtWall) / 1000;
    const isPressed = (action: CockpitHudAction) => this.pressedAction === action && pressAge < .22;

    if (this.page === 'settings') {
      this.drawSettingsPage(ctx, state, dict, isPressed);
    } else if (t.paused) {
      this.drawPauseMain(ctx, state, dict, isPressed);
    } else {
      this.drawRidingMain(ctx, state, dict, isPressed);
    }
    this.texture.needsUpdate = true;

    // T22 spatial deck follows locale and dismisses when the ride resumes.
    this.spatialDeck.setLocale(state.locale);
    this.spatialDeck.syncRideState(t.paused);
    this.spatialDeck.update(now);
  }

  private drawPanelBackground(ctx: CanvasRenderingContext2D): void {
    fillRound(ctx, 8, 8, WIDTH - 16, HEIGHT - 16, 28, this.panelFill!);
    ctx.lineWidth = 2;
    ctx.strokeStyle = this.panelReflection!;
    ctx.stroke();
    // Soft top specular line for the thick-glass read.
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(12, 10, WIDTH - 24, 120, 26);
    const sheen = ctx.createLinearGradient(0, 10, 0, 130);
    sheen.addColorStop(0, 'rgba(255,255,255,.55)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fill();
    ctx.restore();
  }

  private drawPauseMain(
    ctx: CanvasRenderingContext2D,
    state: CockpitHudRenderState,
    dict: UiDictionary,
    isPressed: (action: CockpitHudAction) => boolean,
  ): void {
    this.write(ctx, dict.trackNames[state.trackId], 44, 54, 36, 650, 'left', INK);
    this.write(ctx, state.result ? dict.results + ' · ' + state.result.score + ' / ' + state.result.seconds.toFixed(1) + ' s' : dict.paused, WIDTH - 44, 54, 24, 600, 'right', INK_MUTED);

    const byAction = new Map(this.hitAreas.map((h) => [h.action, h]));
    const resume = byAction.get('toggle_pause')!;
    this.drawCenteredButton(ctx, resume, {
      label: dict.resume, icon: 'play', tone: 'dark',
      hover: state.hoveredAction === 'toggle_pause', pressed: isPressed('toggle_pause'),
    });
    const restart = byAction.get('restart')!;
    this.drawCenteredButton(ctx, restart, {
      label: dict.restart, icon: 'restart', tone: 'light',
      hover: state.hoveredAction === 'restart', pressed: isPressed('restart'),
    });
    const station = byAction.get('return_station')!;
    this.drawCenteredButton(ctx, station, {
      label: dict.returnStation, icon: 'home', tone: 'light',
      hover: state.hoveredAction === 'return_station', pressed: isPressed('return_station'),
    });
    const settings = byAction.get('open_settings')!;
    this.drawCenteredButton(ctx, settings, {
      label: dict.settings, icon: 'settings', iconSize: 30, tone: 'light', fontSize: 28,
      hover: state.hoveredAction === 'open_settings', pressed: isPressed('open_settings'),
    });
    const spatial = byAction.get('open_spatial')!;
    this.drawCenteredButton(ctx, spatial, {
      label: dict.cockpitSpatialEntry, icon: 'panels', iconSize: 30, tone: 'light', fontSize: 26,
      hover: state.hoveredAction === 'open_spatial', pressed: isPressed('open_spatial'),
    });
  }

  private drawRidingMain(
    ctx: CanvasRenderingContext2D,
    state: CockpitHudRenderState,
    dict: UiDictionary,
    isPressed: (action: CockpitHudAction) => boolean,
  ): void {
    const t = state.telemetry;
    this.write(ctx, dict.trackShort[state.trackId], 44, 46, 30, 650, 'left', INK);
    const zoneText = state.section ? dict.tidepostSections[state.section] : zoneLabel(state.zone, dict);
    this.write(ctx, zoneText, WIDTH - 44, 46, 24, 600, 'right', INK_MUTED);

    const metrics: Array<[string, string]> = [
      [dict.speedLabel, Math.round(t.speedKmh) + ' km/h'],
      [dict.scoreLabel, t.score.toLocaleString(state.locale)],
      [dict.gForceLabel, t.gForce.toFixed(1) + ' G'],
      [state.section && state.targetsEnabled ? dict.postmarks : dict.lapLabel,
        state.section && state.targetsEnabled ? state.postmarks + '/3' : String(t.lap)],
    ];
    metrics.forEach(([label, value], i) => {
      const x = 46 + i * 244;
      this.write(ctx, label, x, 128, 20, 600, 'left', INK_MUTED);
      this.write(ctx, value, x, 168, 30, 650, 'left', INK);
    });

    const byAction = new Map(this.hitAreas.map((h) => [h.action, h]));
    const drive = state.drive ?? 0;
    this.write(ctx, dict.drive + '  ' + (drive > 0 ? '+' : '') + drive, 46, 230, 26, 650, 'left', INK);
    for (const action of ['brake', 'accelerate'] as const) {
      this.drawCenteredButton(ctx, byAction.get(action)!, {
        label: dict[action], tone: action === 'accelerate' ? 'blue' : 'light', fontSize: 29,
        hover: state.hoveredAction === action, pressed: isPressed(action),
      });
    }
    const pause = byAction.get('toggle_pause')!;
    this.drawCenteredButton(ctx, pause, {
      label: dict.pause, tone: 'dark', fontSize: 28,
      hover: state.hoveredAction === 'toggle_pause', pressed: isPressed('toggle_pause'),
    });
    const breach = byAction.get('trigger_breach');
    if (breach) {
      const charge = Math.round(state.breachCharge * 100);
      const active = t.breachActive;
      const ready = state.breachCharge >= .5 && !active;
      const tone: ButtonTone = active ? 'teal' : ready ? 'blue' : 'light';
      const label = active ? dict.breachActive : ready ? dict.breachReady : dict.breachLabel + ' ' + charge + '%';
      this.drawCenteredButton(ctx, breach, {
        label, tone, fontSize: 22,
        hover: state.hoveredAction === 'trigger_breach', pressed: isPressed('trigger_breach'),
        disabled: !breach.enabled,
        charge: state.breachCharge,
      });
    }
  }

  private drawSettingsPage(
    ctx: CanvasRenderingContext2D,
    state: CockpitHudRenderState,
    dict: UiDictionary,
    isPressed: (action: CockpitHudAction) => boolean,
  ): void {
    this.write(ctx, dict.settings, 224, 46, 32, 650, 'left', INK);
    const byAction = new Map(this.hitAreas.map((h) => [h.action, h]));
    const back = byAction.get('close_settings')!;
    this.drawCenteredButton(ctx, back, {
      label: dict.back, icon: 'chevron-left', iconSize: 28, fontSize: 24, tone: 'light',
      hover: state.hoveredAction === 'close_settings', pressed: isPressed('close_settings'),
    });

    const rows: Array<{ action: CockpitHudAction; label: string; value: string; disabled?: boolean }> = [
      {
        action: 'cycle_comfort',
        label: dict.comfort,
        value: t_mr(state) ? dict.statusMrActive : dict.comfortLabels[state.comfortMode],
        disabled: t_mr(state),
      },
      { action: 'toggle_horizon', label: dict.horizon, value: state.horizonAnchor ? dict.on : dict.off },
      { action: 'cycle_limit', label: dict.speedLimit, value: state.speedLimit ? state.speedLimit + ' km/h' : dict.off },
      { action: 'cycle_challenge', label: dict.playMode, value: state.challengeModeLabel },
      { action: 'toggle_track', label: dict.route, value: dict.trackShort[nextTrack(state.trackId)] },
      { action: 'toggle_audio', label: dict.sound, value: state.muted ? dict.soundOff : dict.soundOn },
      { action: 'toggle_lang', label: dict.language, value: dict.langToggle },
    ];
    for (const row of rows) {
      const hit = byAction.get(row.action);
      if (!hit) continue;
      this.drawSettingRow(ctx, hit, row.label, row.value, {
        hover: state.hoveredAction === row.action,
        pressed: isPressed(row.action),
        disabled: row.disabled,
      });
    }
  }

  private drawCenteredButton(
    ctx: CanvasRenderingContext2D,
    hit: CockpitLayoutHit,
    opts: {
      label: string; icon?: IconName; iconSize?: number; fontSize?: number; tone: ButtonTone;
      hover: boolean; pressed: boolean; disabled?: boolean; charge?: number;
    },
  ): void {
    const scale = (opts.hover && hit.enabled ? 1.045 : 1) * (opts.pressed ? .965 : 1);
    const w = hit.w * scale;
    const h = hit.h * scale;
    const x = hit.x + (hit.w - w) / 2;
    const y = hit.y + (hit.h - h) / 2;
    const disabled = opts.disabled === true;
    const { fill, ink, ring } = buttonPalette(opts.tone, opts.hover, opts.pressed, disabled);

    ctx.save();
    if (opts.hover && !disabled) {
      ctx.shadowColor = opts.tone === 'light' ? 'rgba(47,127,209,.45)' : 'rgba(0,0,0,.45)';
      ctx.shadowBlur = 22;
      ctx.shadowOffsetY = 6;
    }
    fillRound(ctx, x, y, w, h, Math.min(22, h / 4), fill);
    ctx.restore();
    if (opts.hover && !disabled) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = ring;
      ctx.beginPath();
      ctx.roundRect(x + 1.5, y + 1.5, w - 3, h - 3, Math.min(20, h / 4));
      ctx.stroke();
    }

    const fontSize = opts.fontSize ?? 27;
    const iconSize = opts.iconSize ?? 40;
    const hasIcon = Boolean(opts.icon);
    const labelWidth = measureText(ctx, opts.label, fontSize);
    const contentW = hasIcon ? iconSize + 10 + labelWidth : labelWidth;
    const centerX = x + w / 2;
    const contentCenterY = opts.charge !== undefined ? y + h * .40 : y + h / 2;
    let cursorX = centerX - contentW / 2;
    if (opts.icon) {
      drawIcon(ctx, opts.icon, cursorX + iconSize / 2, contentCenterY, iconSize, ink);
      cursorX += iconSize + 10;
    }
    this.write(ctx, opts.label, cursorX + labelWidth / 2, contentCenterY + 1, fontSize, 620, 'center', ink, w - 24);

    if (opts.charge !== undefined) {
      const barX = x + 26;
      const barW = w - 52;
      const barY = y + h - 24;
      fillRound(ctx, barX, barY, barW, 8, 4, opts.tone === 'light' ? 'rgba(32,34,38,.14)' : 'rgba(255,255,255,.28)');
      const fillW = Math.max(8, barW * THREE.MathUtils.clamp(opts.charge, 0, 1));
      const chargeGrad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
      chargeGrad.addColorStop(0, '#7dd3fc');
      chargeGrad.addColorStop(1, '#1f6fc4');
      fillRound(ctx, barX, barY, fillW, 8, 4, chargeGrad);
    }
  }

  private drawSettingRow(
    ctx: CanvasRenderingContext2D,
    hit: CockpitLayoutHit,
    label: string,
    value: string,
    opts: { hover: boolean; pressed: boolean; disabled?: boolean },
  ): void {
    const scale = (opts.hover && !opts.disabled ? 1.012 : 1) * (opts.pressed ? .985 : 1);
    const w = hit.w * scale;
    const h = hit.h * scale;
    const x = hit.x + (hit.w - w) / 2;
    const y = hit.y + (hit.h - h) / 2;
    const fill = opts.disabled ? '#e9ebed' : opts.pressed ? '#c6cfd9' : opts.hover ? '#d3deea' : '#eef1f4';
    ctx.save();
    if (opts.hover && !opts.disabled) {
      ctx.shadowColor = 'rgba(47,127,209,.35)';
      ctx.shadowBlur = 16;
      ctx.shadowOffsetY = 4;
    }
    fillRound(ctx, x, y, w, h, 16, fill);
    ctx.restore();
    if (opts.hover && !opts.disabled) {
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(47,127,209,.65)';
      ctx.beginPath();
      ctx.roundRect(x + 1.25, y + 1.25, w - 2.5, h - 2.5, 15);
      ctx.stroke();
    }
    const ink = opts.disabled ? '#9aa0a8' : INK;
    this.write(ctx, label, x + 28, y + h / 2 + 1, 24, 600, 'left', ink, w * .48);
    this.write(ctx, value, x + w - 28, y + h / 2 + 1, 25, 650, 'right', opts.disabled ? '#9aa0a8' : THEME_BLUE, w * .42);
  }

  private write(
    ctx: CanvasRenderingContext2D,
    text: string, x: number, y: number, size: number, weight: number,
    align: CanvasTextAlign = 'left', color = INK, maxWidth?: number,
  ): void {
    ctx.font = weight + ' ' + size + 'px ' + FONT;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    if (maxWidth) ctx.fillText(text, x, y, maxWidth);
    else ctx.fillText(text, x, y);
  }

  dispose(): void {
    this.texture.dispose();
    this.hitMesh.geometry.dispose();
    this.hitMesh.material.dispose();
    this.spatialDeck.dispose();
  }
}

function t_mr(state: CockpitHudRenderState): boolean {
  return state.telemetry.mrMode;
}

function buttonPalette(
  tone: ButtonTone, hover: boolean, pressed: boolean, disabled: boolean,
): { fill: string; ink: string; ring: string } {
  if (disabled) {
    return { fill: '#e7e9ec', ink: '#9aa0a8', ring: 'rgba(154,160,168,.5)' };
  }
  if (tone === 'light') {
    if (pressed) return { fill: '#c3ccd6', ink: INK, ring: 'rgba(47,127,209,.7)' };
    if (hover) return { fill: '#d2dce8', ink: INK, ring: 'rgba(47,127,209,.6)' };
    return { fill: '#dfe1e4', ink: INK, ring: 'rgba(47,127,209,.35)' };
  }
  if (tone === 'blue') {
    if (pressed) return { fill: '#125a9e', ink: '#ffffff', ring: 'rgba(125,211,252,.8)' };
    if (hover) return { fill: '#2a7fd6', ink: '#ffffff', ring: 'rgba(125,211,252,.8)' };
    return { fill: '#1f6fc4', ink: '#ffffff', ring: 'rgba(125,211,252,.55)' };
  }
  if (tone === 'teal') {
    if (pressed) return { fill: '#115e75', ink: '#ffffff', ring: 'rgba(103,232,249,.8)' };
    if (hover) return { fill: '#0e8aa8', ink: '#ffffff', ring: 'rgba(103,232,249,.8)' };
    return { fill: '#0e7490', ink: '#ffffff', ring: 'rgba(103,232,249,.55)' };
  }
  // dark primary
  if (pressed) return { fill: '#14161a', ink: '#ffffff', ring: 'rgba(255,255,255,.35)' };
  if (hover) return { fill: '#3c526b', ink: '#ffffff', ring: 'rgba(125,211,252,.7)' };
  return { fill: '#24262a', ink: '#ffffff', ring: 'rgba(255,255,255,.28)' };
}

function measureText(ctx: CanvasRenderingContext2D, text: string, size: number): number {
  ctx.font = '620 ' + size + 'px ' + FONT;
  return ctx.measureText(text).width;
}

function fillRound(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, r: number,
  color: string | CanvasGradient,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fillStyle = color;
  ctx.fill();
}

function drawIcon(
  ctx: CanvasRenderingContext2D,
  name: IconName,
  cx: number, cy: number, size: number, color: string,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Faithful Lucide geometry for the slider and breach (unfold-vertical)
  // glyphs, drawn in the original 24x24 viewBox coordinate space.
  if (name === 'settings') {
    ctx.translate(cx - size / 2, cy - size / 2);
    ctx.scale(size / 24, size / 24);
    ctx.beginPath();
    ctx.moveTo(20, 7); ctx.lineTo(11, 7);
    ctx.moveTo(14, 17); ctx.lineTo(5, 17);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(17, 7, 3, 0, Math.PI * 2);
    ctx.arc(7, 17, 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (name === 'breach') {
    ctx.translate(cx - size / 2, cy - size / 2);
    ctx.scale(size / 24, size / 24);
    ctx.stroke(new Path2D(
      'M5 22h14 M5 2h14 '
      + 'M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22 '
      + 'M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2',
    ));
    ctx.restore();
    return;
  }

  ctx.translate(cx, cy);
  ctx.scale(size / 24, size / 24);
  switch (name) {
    case 'play':
      ctx.beginPath();
      ctx.moveTo(-7, -9);
      ctx.lineTo(9, 0);
      ctx.lineTo(-7, 9);
      ctx.closePath();
      ctx.fill();
      break;
    case 'pause':
      fillRound(ctx, -8, -9, 5, 18, 1.5, color);
      fillRound(ctx, 3, -9, 5, 18, 1.5, color);
      break;
    case 'restart':
      ctx.beginPath();
      ctx.arc(0, 1, 8, -Math.PI * 0.35, Math.PI * 1.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-8.5, -7);
      ctx.lineTo(-8.5, -1.5);
      ctx.lineTo(-3, -1.5);
      ctx.stroke();
      break;
    case 'home':
      ctx.beginPath();
      ctx.moveTo(-9, -1);
      ctx.lineTo(0, -9);
      ctx.lineTo(9, -1);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-6.5, -2.5);
      ctx.lineTo(-6.5, 9);
      ctx.lineTo(6.5, 9);
      ctx.lineTo(6.5, -2.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-2, 9);
      ctx.lineTo(-2, 3.5);
      ctx.lineTo(2, 3.5);
      ctx.lineTo(2, 9);
      ctx.stroke();
      break;
    case 'chevron-left':
      ctx.beginPath();
      ctx.moveTo(4, -8);
      ctx.lineTo(-4, 0);
      ctx.lineTo(4, 8);
      ctx.stroke();
      break;
    case 'panels':
      // Dashboard / three-panel glyph.
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-9, -8, 18, 16, 2.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-9, -2.5);
      ctx.lineTo(9, -2.5);
      ctx.moveTo(-3, -2.5);
      ctx.lineTo(-3, 8);
      ctx.moveTo(3, -2.5);
      ctx.lineTo(3, 8);
      ctx.stroke();
      break;
  }
  ctx.restore();
}

function zoneLabel(zone: TrackZone, dict: UiDictionary): string {
  return {
    lift: dict.zoneLift, drop: dict.zoneDrop, corkscrew: dict.zoneCorkscrew, boost: dict.zoneBoost,
    station: dict.zoneStation, tunnel: dict.zoneTunnel, scenic: dict.zoneScenic,
  }[zone];
}
