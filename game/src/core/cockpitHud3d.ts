import * as THREE from 'three';
import { getDictionary } from './i18n.ts';
import type { ComfortMode, Locale, RideTelemetry, TrackId, TrackZone, WorldTheme } from './worldTypes.ts';

export type CockpitHudAction =
  | 'toggle_track'
  | 'cycle_comfort'
  | 'cycle_challenge'
  | 'trigger_breach'
  | 'toggle_pause'
  | 'restart'
  | 'toggle_audio'
  | 'toggle_lang';

interface HudButtonRect {
  readonly action: CockpitHudAction;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly label: string;
  readonly active?: boolean;
}

export interface CockpitHudRenderState {
  readonly trackId: TrackId;
  readonly theme: WorldTheme;
  readonly locale: Locale;
  readonly comfortMode: ComfortMode;
  readonly challengeModeLabel: string;
  readonly zone: TrackZone;
  readonly telemetry: RideTelemetry;
  readonly breachCharge: number;
  readonly muted: boolean;
  readonly hoveredAction: CockpitHudAction | null;
}

const CANVAS_W = 1024;
const CANVAS_H = 420;

/**
 * Floating 3D cockpit dash mounted directly on `world.hudAnchor` inside the coaster car.
 * Renders crisp live telemetry (km/h, G-force, score, combo, breach meter) and interactive
 * raycastable buttons so PICO Space Pro users can switch tracks, comfort modes, MR passthrough,
 * language, and slow-mo without leaving immersive VR/MR.
 */
export class CockpitHud3D {
  readonly root: THREE.Group;
  readonly hitMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly texture: THREE.CanvasTexture;
  private readonly frameMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private buttons: HudButtonRect[] = [];
  private readonly hoverLevels: Partial<Record<CockpitHudAction, number>> = {};
  private panelHoverLift = 0;
  private lastUpdateTime = -1;
  private lastDrawTime = -1;
  private lastSignature = '';

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'CockpitHud3D';

    this.canvas = document.createElement('canvas');
    this.canvas.width = CANVAS_W;
    this.canvas.height = CANVAS_H;
    this.ctx = this.canvas.getContext('2d');

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;

    // Subtle glowing backing bezel behind the glass HUD.
    const frameGeo = new THREE.PlaneGeometry(0.88, 0.37);
    const frameMat = new THREE.MeshBasicMaterial({
      color: 0x00e5ff,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    });
    this.frameMesh = new THREE.Mesh(frameGeo, frameMat);
    this.frameMesh.position.z = -0.004;
    this.root.add(this.frameMesh);

    const screenGeo = new THREE.PlaneGeometry(0.85, 0.35);
    const screenMat = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });
    this.hitMesh = new THREE.Mesh(screenGeo, screenMat);
    this.hitMesh.name = 'CockpitHudHitPlane';
    this.root.add(this.hitMesh);
  }

  /** Maps a Three.js Raycaster UV hit on `hitMesh` to a cockpit button action. */
  hitTestUv(uv: THREE.Vector2): CockpitHudAction | null {
    const px = uv.x * CANVAS_W;
    const py = (1 - uv.y) * CANVAS_H;
    for (const btn of this.buttons) {
      if (px >= btn.x && px <= btn.x + btn.w && py >= btn.y && py <= btn.y + btn.h) {
        return btn.action;
      }
    }
    return null;
  }

  update(nowSec: number, state: CockpitHudRenderState): void {
    const dt =
      this.lastUpdateTime >= 0 ? Math.min(0.05, Math.max(0.001, nowSec - this.lastUpdateTime)) : 0.016;
    this.lastUpdateTime = nowSec;

    // Smoothly damp 3D bezel glow & subtle Z-elevation toward rider on gaze/controller hover.
    const targetLift = state.hoveredAction !== null ? 1 : 0;
    const damp = 1 - Math.exp(-dt * 14);
    this.panelHoverLift += (targetLift - this.panelHoverLift) * damp;
    this.hitMesh.position.z = this.panelHoverLift * 0.012;
    this.frameMesh.material.opacity = 0.16 + this.panelHoverLift * 0.22;

    let hoverAnimating = false;
    const allActions: ReadonlyArray<CockpitHudAction> = [
      'toggle_track',
      'cycle_comfort',
      'cycle_challenge',
      'trigger_breach',
      'toggle_pause',
      'restart',
      'toggle_audio',
      'toggle_lang',
    ];
    for (const action of allActions) {
      const target = state.hoveredAction === action ? 1 : 0;
      const cur = this.hoverLevels[action] ?? 0;
      const next = cur + (target - cur) * damp;
      const snapped = Math.abs(target - next) < 0.01 ? target : next;
      if (Math.abs(snapped - cur) > 0.004) {
        hoverAnimating = true;
      }
      this.hoverLevels[action] = snapped;
    }

    const sig = [
      state.trackId,
      state.locale,
      state.comfortMode,
      state.challengeModeLabel,
      state.zone,
      Math.round(state.telemetry.speedKmh),
      state.telemetry.gForce.toFixed(1),
      state.telemetry.score,
      state.telemetry.combo,
      state.telemetry.lap,
      Math.round(state.breachCharge * 20),
      state.telemetry.breachActive ? 1 : 0,
      state.telemetry.paused ? 1 : 0,
      state.muted ? 1 : 0,
      state.hoveredAction ?? '',
    ].join('|');

    // Redraw at ~30Hz while hover transitions animate, or ~15Hz on telemetry changes.
    const minInterval = hoverAnimating ? 0.032 : 0.065;
    if (!hoverAnimating && (sig === this.lastSignature || nowSec - this.lastDrawTime < minInterval)) {
      return;
    }
    if (hoverAnimating && nowSec - this.lastDrawTime < minInterval) {
      return;
    }
    this.lastSignature = sig;
    this.lastDrawTime = nowSec;
    this.redraw(state);
  }

  private redraw(state: CockpitHudRenderState): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const dict = getDictionary(state.locale);
    const isArcane = state.theme === 'arcane';
    const primary = isArcane ? '#ffd875' : '#4df2ff';
    const secondary = isArcane ? '#b784ff' : '#ff3fa4';
    const bgFill = isArcane ? 'rgba(18, 12, 34, 0.88)' : 'rgba(6, 13, 28, 0.88)';
    this.frameMesh.material.color.setHex(isArcane ? 0xffd166 : 0x00e5ff);

    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    // Outer rounded chamfered cockpit glass panel.
    drawRoundedRect(ctx, 8, 8, CANVAS_W - 16, CANVAS_H - 16, 26);
    ctx.fillStyle = bgFill;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = primary;
    ctx.stroke();

    // Header strip: active track name + zone badge + lap count.
    ctx.font = '800 30px -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(dict.trackNames[state.trackId], 36, 48);

    const zoneText = resolveZoneLabel(state.zone, dict, state.telemetry.mrMode);
    ctx.font = '700 20px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillStyle = primary;
    ctx.textAlign = 'right';
    ctx.fillText(
      `${zoneText}  ·  ${dict.lapLabel} ${state.telemetry.lap}`,
      CANVAS_W - 36,
      48,
    );

    // Divider line
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(32, 82);
    ctx.lineTo(CANVAS_W - 32, 82);
    ctx.stroke();

    // Telemetry row: Speedometer, G-Force Bar, Score, Combo, Breach Meter.
    const speedStr = `${Math.round(state.telemetry.speedKmh)}`;
    drawMetricCard(ctx, 32, 98, 210, 132, dict.speedLabel, speedStr, 'km/h', primary);

    const gVal = state.telemetry.gForce;
    drawMetricCard(ctx, 256, 98, 195, 132, dict.gForceLabel, `${gVal.toFixed(1)}G`, '', primary);
    // G-Force visual bar inside card
    const gNorm = THREE.MathUtils.clamp((gVal + 0.5) / 4.5, 0.05, 1);
    drawRoundedRect(ctx, 274, 200, 158, 14, 7);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fill();
    drawRoundedRect(ctx, 274, 200, Math.max(14, 158 * gNorm), 14, 7);
    ctx.fillStyle = gVal > 2.8 ? secondary : primary;
    ctx.fill();

    drawMetricCard(
      ctx,
      465,
      98,
      215,
      132,
      dict.scoreLabel,
      `${state.telemetry.score.toLocaleString()}`,
      '',
      '#ffffff',
    );

    const comboColor = state.telemetry.combo >= 3 ? secondary : primary;
    drawMetricCard(
      ctx,
      694,
      98,
      128,
      132,
      dict.comboLabel,
      `x${Math.max(1, state.telemetry.combo)}`,
      '',
      comboColor,
    );

    // Breach / Chrono energy meter
    drawRoundedRect(ctx, 836, 98, 156, 132, 16);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fill();
    ctx.font = '700 18px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillStyle = 'rgba(210,235,255,0.82)';
    ctx.textAlign = 'left';
    ctx.fillText(dict.breachLabel, 850, 126);

    const pct = Math.round(THREE.MathUtils.clamp(state.breachCharge, 0, 1) * 100);
    ctx.font = '800 32px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillStyle = state.telemetry.breachActive || pct >= 50 ? secondary : primary;
    const breachVal = state.telemetry.breachActive
      ? state.locale === 'zh-CN'
        ? '时缓'
        : 'SLOW'
      : `${pct}%`;
    ctx.fillText(breachVal, 850, 168);

    drawRoundedRect(ctx, 850, 200, 128, 14, 7);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fill();
    drawRoundedRect(ctx, 850, 200, Math.max(10, (128 * pct) / 100), 14, 7);
    ctx.fillStyle = secondary;
    ctx.fill();

    // Interactive 3D button rows at bottom of cockpit bar.
    const nextTrackLabel =
      state.trackId === 'nightCity2077'
        ? `→ ${dict.trackShort.arcaneCastle}`
        : `→ ${dict.trackShort.nightCity2077}`;

    this.buttons = [
      {
        action: 'toggle_track',
        x: 32,
        y: 254,
        w: 224,
        h: 62,
        label: nextTrackLabel,
      },
      {
        action: 'cycle_comfort',
        x: 270,
        y: 254,
        w: 244,
        h: 62,
        label: dict.comfortLabels[state.comfortMode],
        active: state.comfortMode !== 'full_vr',
      },
      {
        action: 'trigger_breach',
        x: 528,
        y: 254,
        w: 236,
        h: 62,
        label: state.telemetry.breachActive ? dict.breachActive : dict.breachLabel,
        active: state.telemetry.breachActive || state.breachCharge >= 0.5,
      },
      {
        action: 'toggle_lang',
        x: 778,
        y: 254,
        w: 214,
        h: 62,
        label: dict.langToggle,
      },
      {
        action: 'toggle_pause',
        x: 32,
        y: 330,
        w: 224,
        h: 60,
        label: state.telemetry.paused ? dict.resume : dict.pause,
        active: state.telemetry.paused,
      },
      {
        action: 'cycle_challenge',
        x: 270,
        y: 330,
        w: 244,
        h: 60,
        label: state.challengeModeLabel,
      },
      {
        action: 'restart',
        x: 528,
        y: 330,
        w: 236,
        h: 60,
        label: dict.restart,
      },
      {
        action: 'toggle_audio',
        x: 778,
        y: 330,
        w: 214,
        h: 60,
        label: state.muted ? dict.soundOff : dict.soundOn,
        active: !state.muted,
      },
    ];

    for (const btn of this.buttons) {
      const hoverT = this.hoverLevels[btn.action] ?? 0;
      const expand = hoverT * 2.2;
      drawRoundedRect(
        ctx,
        btn.x - expand,
        btn.y - expand * 0.6,
        btn.w + expand * 2,
        btn.h + expand * 1.2,
        14,
      );
      if (hoverT > 0.02) {
        const baseAlpha = btn.active ? 0.26 : 0.08;
        const fillAlpha = (baseAlpha + hoverT * 0.3).toFixed(3);
        ctx.fillStyle = isArcane
          ? `rgba(255, 214, 112, ${fillAlpha})`
          : `rgba(77, 242, 255, ${fillAlpha})`;
      } else if (btn.active) {
        ctx.fillStyle = isArcane ? 'rgba(183, 132, 255, 0.28)' : 'rgba(255, 63, 164, 0.25)';
      } else {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      }
      ctx.fill();
      ctx.lineWidth = 2 + hoverT * 1.4;
      ctx.strokeStyle = hoverT > 0.5 ? '#ffffff' : btn.active ? secondary : primary;
      ctx.stroke();

      ctx.font = '700 22px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(btn.label, btn.x + btn.w / 2, btn.y + btn.h / 2 + 1);
    }

    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
    this.hitMesh.geometry.dispose();
    this.hitMesh.material.dispose();
    this.frameMesh.geometry.dispose();
    this.frameMesh.material.dispose();
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawMetricCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string,
  unit: string,
  accent: string,
): void {
  drawRoundedRect(ctx, x, y, w, h, 16);
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.fill();

  ctx.font = '700 18px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillStyle = 'rgba(210, 235, 255, 0.76)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 16, y + 28);

  ctx.font = '900 44px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillStyle = accent;
  ctx.fillText(value, x + 16, y + 76);

  if (unit) {
    ctx.font = '700 18px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillStyle = 'rgba(220, 238, 255, 0.72)';
    ctx.fillText(unit, x + 16, y + 110);
  }
}

function resolveZoneLabel(
  zone: TrackZone,
  dict: ReturnType<typeof getDictionary>,
  mrMode: boolean,
): string {
  if (mrMode) {
    return dict.statusMrActive;
  }
  switch (zone) {
    case 'lift':
      return dict.zoneLift;
    case 'drop':
      return dict.zoneDrop;
    case 'corkscrew':
      return dict.zoneCorkscrew;
    case 'boost':
      return dict.zoneBoost;
    case 'station':
      return dict.zoneStation;
    default:
      return dict.zoneBoost;
  }
}
