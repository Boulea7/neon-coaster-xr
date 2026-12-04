import type { Locale } from '../../core/worldTypes.ts';
import {
  buildExportFilename,
  drawCoverImage,
  exportCanvasPng,
  roundRectPath,
  type CanvasExportSurface,
  type ExportDeliveryDeps,
  type ExportOutcome,
} from './canvasExport.ts';
import type { TidepostPostmarkId } from '../../modes/collection.ts';

/** Fixed postcard canvas size (16:10, print-friendly 1600×1000 PNG). */
export const POSTCARD_WIDTH = 1600;
export const POSTCARD_HEIGHT = 1000;

const FONT_STACK =
  '"PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", system-ui, -apple-system, "Segoe UI", sans-serif';

export interface PostcardStampView {
  readonly id: string;
  readonly labelZh: string;
  readonly labelEn: string;
  /** Stamp ink color (matches the in-world stamp board ink). */
  readonly ink: string;
  readonly collected: boolean;
  readonly collectedAt?: number;
}

export interface PostcardData {
  readonly locale: Locale;
  /** Stable track id slug, e.g. `tidepost`. */
  readonly routeId: string;
  readonly routeNameZh: string;
  readonly routeNameEn: string;
  /** Hex accent used for the painted scene gradient. */
  readonly routeAccent: string;
  readonly stamps: ReadonlyArray<PostcardStampView>;
  readonly generatedAt: Date;
  /** Optional captured ride frame placed in the scene area (T24 photo pipeline). */
  readonly photo?: CanvasImageSource | null;
}

/**
 * E-zone self-contained bilingual copy for the exported artwork. The C-zone
 * i18n dictionary owns the in-app strings; the wiring contract
 * (docs/iterate/contracts/E-T23.md) asks C to pass `getDictionary(locale)`
 * values where available. These defaults keep the export standalone and tested.
 */
export const POSTCARD_COPY = {
  'zh-CN': {
    brand: '霓虹过山车 XR · 海邮明信片',
    stampsHeading: '沿途三枚邮戳',
    dateLabel: '寄出日期',
    collectedCaption: '已集齐',
    missingCaption: '尚未集齐',
    footer: 'Neon Coaster XR · 雨线城 / 魔导城堡 / 潮汐邮路',
    sceneFallbackTitle: '潮汐邮路',
  },
  'en-US': {
    brand: 'Neon Coaster XR · Sea-Mail Postcard',
    stampsHeading: 'Three postmarks along the route',
    dateLabel: 'Postmarked',
    collectedCaption: 'Collected',
    missingCaption: 'Not yet collected',
    footer: 'Neon Coaster XR · Rainline City / Arcane Castle / Tidepost Run',
    sceneFallbackTitle: 'Tidepost Run',
  },
} as const;

/** Bilingual Tidepost stamp metadata mirroring `TIDEPOST_STAMPS` (D zone). */
export const TIDEPOST_STAMP_COPY: Readonly<
  Record<Locale, ReadonlyArray<{ readonly id: TidepostPostmarkId; readonly label: string; readonly ink: string }>>
> = {
  'zh-CN': [
    { id: 'harbor', label: '归帆港', ink: '#a64b28' },
    { id: 'strait', label: '砂岩海峡', ink: '#845036' },
    { id: 'grotto', label: '蓝潮洞', ink: '#1f6c79' },
  ],
  'en-US': [
    { id: 'harbor', label: 'Harbour Light', ink: '#a64b28' },
    { id: 'strait', label: 'Sandstone Strait', ink: '#845036' },
    { id: 'grotto', label: 'Blue Grotto', ink: '#1f6c79' },
  ],
};

export interface BuildTidepostPostcardArgs {
  readonly locale: Locale;
  /** Collected stamp ids from CollectionStore.getTidepostProgress().collectedIds. */
  readonly collectedIds: ReadonlyArray<string>;
  readonly generatedAt?: Date;
  readonly photo?: CanvasImageSource | null;
  /** Override route display names (C wiring passes i18n trackNames). */
  readonly routeNameZh?: string;
  readonly routeNameEn?: string;
}

/** Builds the postcard model from E's Tidepost collection state. */
export function buildTidepostPostcardData(args: BuildTidepostPostcardArgs): PostcardData {
  const collected = new Set(args.collectedIds);
  const zhStamps = TIDEPOST_STAMP_COPY['zh-CN'];
  const enStamps = TIDEPOST_STAMP_COPY['en-US'];
  const stamps: PostcardStampView[] = zhStamps.map((zh) => {
    const en = enStamps.find((s) => s.id === zh.id) ?? zh;
    return {
      id: zh.id,
      labelZh: zh.label,
      labelEn: en.label,
      ink: zh.ink,
      collected: collected.has(zh.id),
    };
  });
  return {
    locale: args.locale,
    routeId: 'tidepost',
    routeNameZh: args.routeNameZh ?? POSTCARD_COPY['zh-CN'].sceneFallbackTitle,
    routeNameEn: args.routeNameEn ?? POSTCARD_COPY['en-US'].sceneFallbackTitle,
    routeAccent: '#1f6c79',
    stamps,
    generatedAt: args.generatedAt ?? new Date(),
    photo: args.photo ?? null,
  };
}

export interface PostcardCanvas extends CanvasExportSurface {
  getContext(contextId: '2d'): CanvasRenderingContext2D | null;
}

export function createPostcardCanvas(): PostcardCanvas {
  const canvas = document.createElement('canvas');
  canvas.width = POSTCARD_WIDTH;
  canvas.height = POSTCARD_HEIGHT;
  return canvas as unknown as PostcardCanvas;
}

function formatDate(date: Date, locale: Locale): string {
  try {
    return date.toLocaleDateString(locale === 'zh-CN' ? 'zh-CN' : 'en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/** Paints the stylized route scene used when no captured photo is supplied. */
function drawFallbackScene(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  accent: string,
): void {
  const sky = ctx.createLinearGradient(x, y, x, y + height);
  sky.addColorStop(0, '#08131f');
  sky.addColorStop(0.55, accent);
  sky.addColorStop(1, '#0b2a33');
  ctx.fillStyle = sky;
  ctx.fillRect(x, y, width, height);

  // Glowing moon / lamp.
  ctx.save();
  ctx.shadowColor = 'rgba(255, 236, 190, 0.9)';
  ctx.shadowBlur = 60;
  ctx.fillStyle = '#ffe9bd';
  ctx.beginPath();
  ctx.arc(x + width * 0.82, y + height * 0.24, 52, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Layered sea waves.
  for (let layer = 0; layer < 3; layer += 1) {
    const baseY = y + height * (0.62 + layer * 0.12);
    ctx.beginPath();
    ctx.moveTo(x, baseY);
    for (let px = 0; px <= width; px += 40) {
      const wave = Math.sin(px / 90 + layer * 1.7) * (10 + layer * 6);
      ctx.lineTo(x + px, baseY + wave);
    }
    ctx.lineTo(x + width, y + height);
    ctx.lineTo(x, y + height);
    ctx.closePath();
    ctx.fillStyle = `rgba(6, 22, 30, ${0.35 + layer * 0.2})`;
    ctx.fill();
  }

  // Stylized coaster track sweeping across the scene.
  ctx.save();
  ctx.strokeStyle = 'rgba(125, 232, 255, 0.9)';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.shadowColor = 'rgba(64, 200, 255, 0.8)';
  ctx.shadowBlur = 18;
  ctx.beginPath();
  ctx.moveTo(x + 60, y + height * 0.82);
  ctx.bezierCurveTo(
    x + width * 0.28,
    y + height * 0.42,
    x + width * 0.55,
    y + height * 0.95,
    x + width - 80,
    y + height * 0.55,
  );
  ctx.stroke();
  ctx.restore();
}

function drawStamp(
  ctx: CanvasRenderingContext2D,
  stamp: PostcardStampView,
  centerX: number,
  centerY: number,
  radius: number,
  locale: Locale,
  copy: (typeof POSTCARD_COPY)[Locale],
): void {
  const label = locale === 'zh-CN' ? stamp.labelZh : stamp.labelEn;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (stamp.collected) {
    ctx.fillStyle = stamp.ink;
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius - 12, 0, Math.PI * 2);
    ctx.stroke();

    // Check mark inside the stamp.
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(centerX - radius * 0.34, centerY + radius * 0.02);
    ctx.lineTo(centerX - radius * 0.08, centerY + radius * 0.28);
    ctx.lineTo(centerX + radius * 0.38, centerY - radius * 0.26);
    ctx.stroke();
  } else {
    ctx.strokeStyle = '#b3a584';
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 9]);
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(120, 106, 78, 0.55)';
    ctx.font = `600 ${Math.round(radius * 0.7)}px ${FONT_STACK}`;
    ctx.fillText('?', centerX, centerY + 2);
  }

  // Section label under the stamp.
  ctx.fillStyle = stamp.collected ? '#332c20' : '#9c8f72';
  ctx.font = `600 23px ${FONT_STACK}`;
  ctx.fillText(label, centerX, centerY + radius + 34);

  ctx.fillStyle = stamp.collected ? stamp.ink : '#a99c80';
  ctx.font = `500 18px ${FONT_STACK}`;
  ctx.fillText(stamp.collected ? copy.collectedCaption : copy.missingCaption, centerX, centerY + radius + 62);
  ctx.restore();
}

/**
 * Paints the complete 1600×1000 postcard. Pure drawing: no storage, no delivery.
 * The caller supplies a 2D context (real canvas or test mock).
 */
export function drawPostcard(ctx: CanvasRenderingContext2D, data: PostcardData): void {
  const copy = POSTCARD_COPY[data.locale];
  const routeName = data.locale === 'zh-CN' ? data.routeNameZh : data.routeNameEn;

  // Outer backdrop.
  const backdrop = ctx.createLinearGradient(0, 0, POSTCARD_WIDTH, POSTCARD_HEIGHT);
  backdrop.addColorStop(0, '#071019');
  backdrop.addColorStop(1, '#102a38');
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, POSTCARD_WIDTH, POSTCARD_HEIGHT);

  // Cream postcard card.
  const cardX = 56;
  const cardY = 56;
  const cardW = POSTCARD_WIDTH - 112;
  const cardH = POSTCARD_HEIGHT - 112;
  roundRectPath(ctx, cardX, cardY, cardW, cardH, 28);
  ctx.fillStyle = '#f7f1e2';
  ctx.fill();
  ctx.strokeStyle = '#d9cba9';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Scene area (clipped to rounded corners).
  const sceneX = 96;
  const sceneY = 96;
  const sceneW = cardW - 80;
  const sceneH = 500;
  ctx.save();
  roundRectPath(ctx, sceneX, sceneY, sceneW, sceneH, 18);
  ctx.clip();
  if (data.photo) {
    drawCoverImage(ctx, data.photo, sceneX, sceneY, sceneW, sceneH);
    // Scrim so the title stays readable over any frame.
    const scrim = ctx.createLinearGradient(0, sceneY + sceneH * 0.45, 0, sceneY + sceneH);
    scrim.addColorStop(0, 'rgba(4, 12, 20, 0)');
    scrim.addColorStop(1, 'rgba(4, 12, 20, 0.72)');
    ctx.fillStyle = scrim;
    ctx.fillRect(sceneX, sceneY, sceneW, sceneH);
  } else {
    drawFallbackScene(ctx, sceneX, sceneY, sceneW, sceneH, data.routeAccent);
  }
  ctx.restore();

  // Brand + route title over the scene.
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 16;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.font = `600 26px ${FONT_STACK}`;
  ctx.fillText(copy.brand, sceneX + 40, sceneY + 56);
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 76px ${FONT_STACK}`;
  ctx.fillText(routeName, sceneX + 36, sceneY + sceneH - 44);
  ctx.restore();

  // Bottom-left: date + footer.
  const bottomY = sceneY + sceneH + 44;
  ctx.save();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#8a7a5c';
  ctx.font = `600 22px ${FONT_STACK}`;
  ctx.fillText(copy.dateLabel, 112, bottomY + 18);
  ctx.fillStyle = '#2b2620';
  ctx.font = `700 36px ${FONT_STACK}`;
  ctx.fillText(formatDate(data.generatedAt, data.locale), 112, bottomY + 66);

  ctx.strokeStyle = '#ddd0b4';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(112, bottomY + 96);
  ctx.lineTo(940, bottomY + 96);
  ctx.stroke();

  ctx.fillStyle = '#8a7a5c';
  ctx.font = `500 20px ${FONT_STACK}`;
  ctx.fillText(copy.footer, 112, cardY + cardH - 40);
  ctx.restore();

  // Bottom-right: three postmark stamps.
  const stampRowCenterX = 1232;
  const stampGap = 176;
  const stampCenterY = bottomY + 118;
  const stampRadius = 62;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#6b5d44';
  ctx.font = `700 24px ${FONT_STACK}`;
  ctx.fillText(copy.stampsHeading, stampRowCenterX, bottomY + 26);
  ctx.restore();

  data.stamps.slice(0, 3).forEach((stamp, index) => {
    drawStamp(
      ctx,
      stamp,
      stampRowCenterX + (index - 1) * stampGap,
      stampCenterY,
      stampRadius,
      data.locale,
      copy,
    );
  });
}

/** Creates the default browser canvas at postcard size. */
export function createPostcardSurface(): PostcardCanvas {
  return createPostcardCanvas();
}

export interface RenderPostcardOptions {
  readonly data: PostcardData;
  /** Inject a canvas (tests). Defaults to a real document canvas. */
  readonly canvas?: PostcardCanvas;
}

/** Sizes the canvas, obtains the 2D context and paints the postcard. */
export function renderPostcard(options: RenderPostcardOptions): PostcardCanvas {
  const canvas = options.canvas ?? createPostcardCanvas();
  canvas.width = POSTCARD_WIDTH;
  canvas.height = POSTCARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Postcard export requires a 2D canvas context');
  }
  drawPostcard(ctx, options.data);
  return canvas;
}

export interface ExportPostcardOptions extends ExportDeliveryDeps {
  readonly data: PostcardData;
  /** Inject a canvas (tests). Defaults to a real document canvas. */
  readonly canvas?: PostcardCanvas;
  /** Override the delivery pipeline (tests / future adapters). */
  readonly exportPng?: typeof exportCanvasPng;
}

export interface PostcardExportResult extends ExportOutcome {
  readonly data: PostcardData;
}

/**
 * Composes the 1600×1000 postcard PNG and delivers it via the shared pipeline
 * (Android share bridge → Web Share → download).
 */
export async function exportPostcard(
  options: ExportPostcardOptions,
): Promise<PostcardExportResult> {
  const canvas = renderPostcard({ data: options.data, canvas: options.canvas });
  const copy = POSTCARD_COPY[options.data.locale];
  const routeName =
    options.data.locale === 'zh-CN' ? options.data.routeNameZh : options.data.routeNameEn;
  const exportPng = options.exportPng ?? exportCanvasPng;
  const outcome = await exportPng(canvas, {
    filename: buildExportFilename('postcard', options.data.routeId, options.data.generatedAt),
    shareTitle: copy.brand,
    shareText: `${routeName} · ${copy.stampsHeading}`,
    hostShare: options.hostShare,
    shareNavigator: options.shareNavigator,
    download: options.download,
  });
  return { ...outcome, data: options.data };
}
