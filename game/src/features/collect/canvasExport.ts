/**
 * Shared PNG canvas export pipeline for E-zone collect features (T23 postcards,
 * T24 photo mode). All browser globals are reached through injectable seams so the
 * composition and delivery logic is unit-testable under Vitest's Node environment
 * with mock canvases.
 *
 * Delivery order:
 *   1. Android WebView JS bridge `window.NeonCoasterHost.shareImagePng` (A-zone seam,
 *      see docs/iterate/contracts/E-T23.md) — fires the system share sheet.
 *   2. Web Share API with a PNG File (PICO browser / Chrome).
 *   3. Anchor download fallback (desktop / restricted WebView).
 */

export const PNG_MIME = 'image/png';

/** Structural canvas surface required by the export pipeline (HTMLCanvasElement satisfies it). */
export interface CanvasExportSurface {
  width: number;
  height: number;
  toBlob(
    callback: (blob: Blob | null) => void,
    type?: string,
    quality?: number,
  ): void;
  toDataURL(type?: string, quality?: number): string;
}

/** Minimal shape of the A-zone `NeonCoasterHost` share bridge. */
export interface AndroidShareHost {
  /**
   * Shares a PNG encoded as a data URL (`data:image/png;base64,...`).
   * Returns true when the native side accepted the request.
   */
  shareImagePng?(filename: string, dataUrl: string, mimeType: string): boolean;
}

/** Minimal Web Share navigator shape used by the pipeline. */
export interface WebShareNavigator {
  share?(data: ShareData): Promise<void>;
  canShare?(data: ShareData): boolean;
}

export type ExportDeliveryVia = 'android-bridge' | 'web-share' | 'download' | 'share-cancelled';

export interface ExportOutcome {
  readonly via: ExportDeliveryVia;
  readonly filename: string;
  readonly blob: Blob;
}

export interface ExportDeliveryDeps {
  /** Override the Android host lookup (tests / future adapters). `null` disables the bridge. */
  readonly hostShare?: AndroidShareHost | null;
  /** Override the share navigator. `null` disables Web Share. */
  readonly shareNavigator?: WebShareNavigator | null;
  /** Override the download trigger. */
  readonly download?: (blob: Blob, filename: string) => void;
}

export interface ExportCanvasOptions extends ExportDeliveryDeps {
  readonly filename: string;
  readonly shareTitle?: string;
  readonly shareText?: string;
  readonly mimeType?: string;
}

/** Compact local timestamp slug, e.g. `20261204-2039` (uses the injected Date). */
export function timestampSlug(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}`
  );
}

/**
 * Builds an ASCII-safe export filename. Route/stamp slugs are already stable ids;
 * any non `[a-z0-9]` run is collapsed to a dash so Android share intents and
 * download attributes never receive spaces or CJK characters.
 */
export function buildExportFilename(
  kind: 'postcard' | 'photo',
  slug: string,
  date: Date,
): string {
  const safeSlug =
    slug
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'ride';
  return `neon-coaster-${kind}-${safeSlug}-${timestampSlug(date)}.png`;
}

export function canvasToPngBlob(canvas: CanvasExportSurface): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve(blob);
          } else {
            reject(new Error('canvas.toBlob returned no image blob'));
          }
        },
        PNG_MIME,
      );
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/** Default browser download via a temporary object URL and anchor click. */
export function browserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    // Give the browser time to start the download before revoking.
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
}

export function getAndroidShareHost(): AndroidShareHost | null {
  const host = (globalThis as { NeonCoasterHost?: unknown }).NeonCoasterHost;
  if (host && typeof host === 'object') {
    const candidate = host as AndroidShareHost;
    if (typeof candidate.shareImagePng === 'function') {
      return candidate;
    }
  }
  return null;
}

export function getWebShareNavigator(): WebShareNavigator | null {
  const nav = (globalThis as { navigator?: WebShareNavigator }).navigator;
  return nav ?? null;
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

/**
 * Renders an already-drawn canvas to a PNG and delivers it through the best
 * available channel. Never throws for delivery failures: it falls back down the
 * chain and returns the outcome (the blob is always included for callers that
 * want to handle persistence themselves).
 */
export async function exportCanvasPng(
  canvas: CanvasExportSurface,
  options: ExportCanvasOptions,
): Promise<ExportOutcome> {
  const mimeType = options.mimeType ?? PNG_MIME;
  const blob = await canvasToPngBlob(canvas);
  const { filename } = options;

  // 1) Android bridge.
  const host =
    options.hostShare === undefined ? getAndroidShareHost() : options.hostShare;
  if (host?.shareImagePng) {
    try {
      const dataUrl = canvas.toDataURL(mimeType);
      const accepted = host.shareImagePng(filename, dataUrl, mimeType);
      if (accepted === true) {
        return { via: 'android-bridge', filename, blob };
      }
    } catch {
      // Bridge failed; continue to Web Share / download.
    }
  }

  // 2) Web Share API with a PNG file.
  const navigatorApi =
    options.shareNavigator === undefined
      ? getWebShareNavigator()
      : options.shareNavigator;
  if (navigatorApi?.share) {
    const file = new File([blob], filename, { type: mimeType });
    const shareData: ShareData = {
      files: [file],
      ...(options.shareTitle ? { title: options.shareTitle } : {}),
      ...(options.shareText ? { text: options.shareText } : {}),
    };
    const canShareFiles =
      typeof navigatorApi.canShare !== 'function' || navigatorApi.canShare(shareData);
    if (canShareFiles) {
      try {
        await navigatorApi.share(shareData);
        return { via: 'web-share', filename, blob };
      } catch (error) {
        if (isAbortError(error)) {
          // User dismissed the share sheet; do not also trigger a download.
          return { via: 'share-cancelled', filename, blob };
        }
        // Other share errors fall through to the download fallback.
      }
    }
  }

  // 3) Download fallback.
  const download = options.download ?? browserDownload;
  download(blob, filename);
  return { via: 'download', filename, blob };
}

/** Rounded-rectangle path without relying on the newer `ctx.roundRect` API. */
export function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

/**
 * Draws an image covering the target rect with center-crop (same semantics as
 * CSS `object-fit: cover`). Returns the source dimensions used.
 */
export function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const sourceSize = source as { width?: number; height?: number };
  const sourceWidth = sourceSize.width ?? width;
  const sourceHeight = sourceSize.height ?? height;
  if (sourceWidth <= 0 || sourceHeight <= 0) {
    return;
  }
  const scale = Math.max(width / sourceWidth, height / sourceHeight);
  const drawWidth = sourceWidth * scale;
  const drawHeight = sourceHeight * scale;
  const drawX = x + (width - drawWidth) / 2;
  const drawY = y + (height - drawHeight) / 2;
  ctx.drawImage(source, drawX, drawY, drawWidth, drawHeight);
}
