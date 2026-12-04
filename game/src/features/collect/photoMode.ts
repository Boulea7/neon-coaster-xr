import type { Locale } from '../../core/worldTypes.ts';
import {
  buildExportFilename,
  drawCoverImage,
  exportCanvasPng,
  type CanvasExportSurface,
  type ExportDeliveryDeps,
  type ExportOutcome,
} from './canvasExport.ts';

/** Photo export size (16:9 full-HD frame). */
export const PHOTO_WIDTH = 1920;
export const PHOTO_HEIGHT = 1080;

const FONT_STACK =
  '"PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", system-ui, -apple-system, "Segoe UI", sans-serif';

/**
 * B-zone engine seam (see docs/iterate/contracts/E-T24.md): the engine must expose
 * `captureFrame()` that returns the current rendered frame — either the WebGL
 * canvas itself (captured in the same animation frame, or with
 * `preserveDrawingBuffer: true`) or an `ImageBitmap`/canvas copy. Returns null when
 * no frame is available (e.g. context lost).
 */
export interface PhotoFrameSource {
  captureFrame(): CanvasImageSource | null;
}

export interface PhotoModeState {
  /** Whether photo mode is active (HUD chrome hidden / framing overlay shown). */
  readonly active: boolean;
  /** Whether the in-ride HUD is hidden while framing. */
  readonly hudHidden: boolean;
}

export type PhotoModeAction =
  | { readonly type: 'enter' }
  | { readonly type: 'exit' }
  | { readonly type: 'toggle-hud' }
  | { readonly type: 'set-hud-hidden'; readonly hidden: boolean };

export const initialPhotoModeState: PhotoModeState = { active: false, hudHidden: false };

/** Pure state transition for the photo-mode UI (C zone wires buttons to it). */
export function reducePhotoMode(
  state: PhotoModeState,
  action: PhotoModeAction,
): PhotoModeState {
  switch (action.type) {
    case 'enter':
      return { active: true, hudHidden: true };
    case 'exit':
      return { active: false, hudHidden: false };
    case 'toggle-hud':
      return { ...state, hudHidden: !state.hudHidden };
    case 'set-hud-hidden':
      return { ...state, hudHidden: action.hidden };
  }
}

export interface PhotoMeta {
  readonly locale: Locale;
  readonly routeId: string;
  readonly routeNameZh: string;
  readonly routeNameEn: string;
  readonly routeAccent: string;
  readonly capturedAt: Date;
  /** Optional extra caption line (e.g. mode name). */
  readonly caption?: string;
}

export interface PhotoCanvas extends CanvasExportSurface {
  getContext(contextId: '2d'): CanvasRenderingContext2D | null;
}

export function createPhotoCanvas(): PhotoCanvas {
  const canvas = document.createElement('canvas');
  canvas.width = PHOTO_WIDTH;
  canvas.height = PHOTO_HEIGHT;
  return canvas as unknown as PhotoCanvas;
}

/** Paints the captured frame with a bottom caption scrim onto a 1920×1080 canvas. */
export function drawPhotoFrame(
  ctx: CanvasRenderingContext2D,
  frame: CanvasImageSource,
  meta: PhotoMeta,
): void {
  // Full-bleed cover frame.
  drawCoverImage(ctx, frame, 0, 0, PHOTO_WIDTH, PHOTO_HEIGHT);

  // Bottom scrim for caption legibility.
  const scrim = ctx.createLinearGradient(0, PHOTO_HEIGHT - 320, 0, PHOTO_HEIGHT);
  scrim.addColorStop(0, 'rgba(4, 12, 20, 0)');
  scrim.addColorStop(1, 'rgba(4, 12, 20, 0.78)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, PHOTO_HEIGHT - 320, PHOTO_WIDTH, 320);

  const routeName = meta.locale === 'zh-CN' ? meta.routeNameZh : meta.routeNameEn;
  const dateText = formatPhotoDate(meta.capturedAt, meta.locale);

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
  ctx.shadowBlur = 12;
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 64px ${FONT_STACK}`;
  ctx.fillText(routeName, 80, PHOTO_HEIGHT - 118);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.font = `500 30px ${FONT_STACK}`;
  const captionParts = [dateText, meta.caption, 'Neon Coaster XR'].filter(
    (part): part is string => Boolean(part && part.trim().length > 0),
  );
  ctx.fillText(captionParts.join('  ·  '), 82, PHOTO_HEIGHT - 62);
  ctx.restore();

  // Thin accent rule under the caption.
  ctx.fillStyle = meta.routeAccent;
  ctx.fillRect(80, PHOTO_HEIGHT - 44, 220, 6);
}

function formatPhotoDate(date: Date, locale: Locale): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  const ymd = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  if (locale === 'zh-CN') {
    return ymd;
  }
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

/** Composes the photo canvas from a captured frame. */
export function composePhotoCanvas(
  frame: CanvasImageSource,
  meta: PhotoMeta,
  canvas?: PhotoCanvas,
): PhotoCanvas {
  const surface = canvas ?? createPhotoCanvas();
  surface.width = PHOTO_WIDTH;
  surface.height = PHOTO_HEIGHT;
  const ctx = surface.getContext('2d');
  if (!ctx) {
    throw new Error('Photo export requires a 2D canvas context');
  }
  drawPhotoFrame(ctx, frame, meta);
  return surface;
}

export type CapturePhotoResult =
  | { readonly ok: true; readonly outcome: ExportOutcome }
  | { readonly ok: false; readonly reason: 'no-frame' | 'no-context' };

export interface CapturePhotoOptions extends ExportDeliveryDeps {
  readonly frameSource: PhotoFrameSource;
  readonly meta: PhotoMeta;
  /** Inject a canvas (tests). Defaults to a real document canvas. */
  readonly canvas?: PhotoCanvas;
  /** Override the delivery pipeline (tests). */
  readonly exportPng?: typeof exportCanvasPng;
  /** Called after a successful delivery attempt (e.g. CollectionStore.recordPhotoExport). */
  readonly onExported?: (outcome: ExportOutcome) => void;
}

/**
 * Captures the current ride frame through the B-zone seam, composes the framed
 * 1920×1080 PNG and delivers it through the shared export pipeline.
 */
export async function captureAndExportPhoto(
  options: CapturePhotoOptions,
): Promise<CapturePhotoResult> {
  const frame = options.frameSource.captureFrame();
  if (!frame) {
    return { ok: false, reason: 'no-frame' };
  }
  let canvas: PhotoCanvas;
  try {
    canvas = composePhotoCanvas(frame, options.meta, options.canvas);
  } catch {
    return { ok: false, reason: 'no-context' };
  }
  const exportPng = options.exportPng ?? exportCanvasPng;
  const outcome = await exportPng(canvas, {
    filename: buildExportFilename('photo', options.meta.routeId, options.meta.capturedAt),
    shareTitle:
      options.meta.locale === 'zh-CN' ? '霓虹过山车照片' : 'Neon Coaster photo',
    shareText:
      options.meta.locale === 'zh-CN'
        ? options.meta.routeNameZh
        : options.meta.routeNameEn,
    hostShare: options.hostShare,
    shareNavigator: options.shareNavigator,
    download: options.download,
  });
  options.onExported?.(outcome);
  return { ok: true, outcome };
}
