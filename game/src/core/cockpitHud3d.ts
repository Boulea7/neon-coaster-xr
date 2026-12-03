import * as THREE from 'three';
import { getDictionary, type UiDictionary } from './i18n.ts';
import { nextTrack } from './worldTypes.ts';
import type { TidepostSection } from '../worlds/tidepostRoute.ts';
import type { ComfortMode, Locale, RideTelemetry, TrackId, TrackZone } from './worldTypes.ts';

export type CockpitHudAction =
  | 'toggle_track' | 'cycle_comfort' | 'cycle_challenge' | 'trigger_breach'
  | 'toggle_pause' | 'restart' | 'return_station' | 'toggle_audio' | 'toggle_lang';

interface HudButton {
  action: CockpitHudAction;
  label: string;
  enabled?: boolean;
}

interface HitArea extends HudButton {
  x: number;
  y: number;
  w: number;
  h: number;
}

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
  hoveredAction: CockpitHudAction | null;
}

const WIDTH = 1024;
const HEIGHT = 420;
const FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", Roboto, sans-serif';

export class CockpitHud3D {
  readonly root = new THREE.Group();
  readonly hitMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly texture: THREE.CanvasTexture;
  private readonly panelFill?: CanvasGradient;
  private readonly panelReflection?: CanvasGradient;
  private hitAreas: HitArea[] = [];
  private lastDrawTime = -1;
  private lastSignature = '';

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    this.ctx = canvas.getContext('2d');
    if (this.ctx) {
      this.panelFill = this.ctx.createLinearGradient(10, 0, WIDTH - 10, HEIGHT);
      this.panelFill.addColorStop(0, 'rgba(255,255,255,.91)');
      this.panelFill.addColorStop(.66, 'rgba(241,246,250,.72)');
      this.panelFill.addColorStop(1, 'rgba(247,251,254,.82)');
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
  }

  hitTestUv(uv: THREE.Vector2): CockpitHudAction | null {
    const x = uv.x * WIDTH;
    const y = (1 - uv.y) * HEIGHT;
    const hit = this.hitAreas.find((b) => b.enabled !== false && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
    return hit?.action ?? null;
  }

  update(now: number, state: CockpitHudRenderState): void {
    const t = state.telemetry;
    const signature = [state.trackId, state.locale, state.comfortMode, state.challengeModeLabel, state.targetsEnabled,
      state.zone, state.section, state.postmarks, Math.round(t.speedKmh), t.gForce.toFixed(1), t.lap, t.score, t.combo,
      Math.round(state.breachCharge * 100), t.breachActive, t.paused, t.mrMode, state.muted, state.hoveredAction].join('|');
    if (this.lastSignature === signature || now - this.lastDrawTime < .06) return;
    this.lastSignature = signature;
    this.lastDrawTime = now;

    const ctx = this.ctx;
    if (!ctx || !this.panelFill || !this.panelReflection) return;
    const dict = getDictionary(state.locale);
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    const top = t.paused ? 10 : 94;
    fillRect(ctx, 10, top, WIDTH - 20, HEIGHT - top - 10, 28, this.panelFill);
    ctx.lineWidth = 2;
    ctx.strokeStyle = this.panelReflection;
    ctx.stroke();
    this.write(dict.trackNames[state.trackId], 44, top + 42, 34, 640);
    this.write(t.paused ? dict.paused : state.section ? dict.tidepostSections[state.section] : zoneLabel(state.zone, dict), WIDTH - 44, top + 42, 27, 500, 'right');

    const metrics = [
      [dict.speedLabel, Math.round(t.speedKmh) + ' km/h'],
      [dict.scoreLabel, t.score.toLocaleString(state.locale)],
      [dict.gForceLabel, t.gForce.toFixed(1) + ' G'],
      state.section && state.targetsEnabled ? [dict.postmarks, state.postmarks + '/3'] : [dict.lapLabel, String(t.lap)],
    ];
    metrics.forEach(([label, value], i) => {
      const x = 46 + i * 244;
      this.write(label, x, top + 100, 23, 450, 'left', '#494d53');
      this.write(value, x, top + 146, 38, 630);
    });

    this.hitAreas = [];
    const pause: HudButton = { action: 'toggle_pause', label: t.paused ? dict.resume : dict.pause };
    if (t.paused) {
      this.row([pause, { action: 'restart', label: dict.restart }, { action: 'return_station', label: dict.returnStation },
        { action: 'toggle_track', label: dict.trackShort[nextTrack(state.trackId)] }], 196, state.hoveredAction);
      this.row([
        { action: 'cycle_comfort', label: t.mrMode ? dict.statusMrActive : dict.comfortLabels[state.comfortMode], enabled: !t.mrMode },
        { action: 'cycle_challenge', label: state.challengeModeLabel },
        { action: 'toggle_audio', label: state.muted ? dict.soundOff : dict.soundOn },
        { action: 'toggle_lang', label: dict.langToggle },
      ], 303, state.hoveredAction);
    } else {
      const charge = Math.round(state.breachCharge * 100);
      const buttons = [pause];
      if (state.targetsEnabled) buttons.push({
        action: 'trigger_breach',
        label: t.breachActive ? dict.breachActive : charge >= 50 ? dict.breachReady : dict.breachLabel + ' ' + charge + '%',
        enabled: state.breachCharge >= .5 && !t.breachActive,
      });
      this.row(buttons, 299, state.hoveredAction);
    }
    this.texture.needsUpdate = true;
  }

  private row(items: HudButton[], y: number, hover: CockpitHudAction | null): void {
    if (!this.ctx) return;
    const gap = 12;
    const w = (WIDTH - 72 - gap * (items.length - 1)) / items.length;
    const h = 84;
    for (const [i, item] of items.entries()) {
      const x = 36 + i * (w + gap);
      this.hitAreas.push({ ...item, x, y, w, h });
      const active = hover === item.action;
      const primary = item.action === 'toggle_pause';
      const fill = active ? '#3c526b' : primary ? '#24262a' : '#dfe1e4';
      fillRect(this.ctx, x, y, w, h, 17, fill);
      const ink = primary || active ? '#ffffff' : item.enabled === false ? '#555a60' : '#22252b';
      this.write(item.label, x + w / 2, y + h / 2, 27, 580, 'center', ink, w - 22);
    }
  }

  private write(text: string, x: number, y: number, size: number, weight: number,
    align: CanvasTextAlign = 'left', color = '#22252b', maxWidth?: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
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
  }
}

function fillRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, color: string | CanvasGradient): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = color;
  ctx.fill();
}

function zoneLabel(zone: TrackZone, dict: UiDictionary): string {
  return { lift: dict.zoneLift, drop: dict.zoneDrop, corkscrew: dict.zoneCorkscrew, boost: dict.zoneBoost,
    station: dict.zoneStation, tunnel: dict.zoneTunnel, scenic: dict.zoneScenic }[zone];
}
