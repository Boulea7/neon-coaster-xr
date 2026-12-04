import { describe, expect, it, vi } from 'vitest';
import {
  PHOTO_HEIGHT,
  PHOTO_WIDTH,
  captureAndExportPhoto,
  composePhotoCanvas,
  initialPhotoModeState,
  reducePhotoMode,
  type PhotoCanvas,
  type PhotoFrameSource,
  type PhotoMeta,
} from '../features/collect/photoMode.ts';
import type {
  CanvasExportSurface,
  ExportCanvasOptions,
  ExportOutcome,
} from '../features/collect/canvasExport.ts';

function createMockPhotoCanvas(): {
  canvas: PhotoCanvas;
  ctx: Record<string, ReturnType<typeof vi.fn>> & {
    createLinearGradient: ReturnType<typeof vi.fn>;
  };
  drawImage: ReturnType<typeof vi.fn>;
} {
  const drawImage = vi.fn();
  const fillText = vi.fn();
  const fillRect = vi.fn();
  const fill = vi.fn();
  const beginPath = vi.fn();
  const moveTo = vi.fn();
  const lineTo = vi.fn();
  const arcTo = vi.fn();
  const closePath = vi.fn();
  const save = vi.fn();
  const restore = vi.fn();
  const createLinearGradient = vi.fn(() => ({ addColorStop: vi.fn() }));
  const ctx = {
    drawImage,
    fillText,
    fillRect,
    fill,
    beginPath,
    moveTo,
    lineTo,
    arcTo,
    closePath,
    save,
    restore,
    createLinearGradient,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: '',
    shadowBlur: 0,
  } as unknown as Record<string, ReturnType<typeof vi.fn>> & {
    createLinearGradient: ReturnType<typeof vi.fn>;
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
    toBlob: vi.fn((cb: (b: Blob | null) => void) => cb(new Blob(['photo'], { type: 'image/png' }))),
    toDataURL: vi.fn(() => 'data:image/png;base64,AAAA'),
  } as unknown as PhotoCanvas;
  return { canvas, ctx, drawImage };
}

const meta: PhotoMeta = {
  locale: 'zh-CN',
  routeId: 'tidepost',
  routeNameZh: '潮汐邮路',
  routeNameEn: 'Tidepost Run',
  routeAccent: '#1f6c79',
  capturedAt: new Date(2026, 11, 4, 21, 5),
  caption: '街机连击',
};

describe('photoMode — state reducer', () => {
  it('enters with HUD hidden and exits back to idle', () => {
    const entered = reducePhotoMode(initialPhotoModeState, { type: 'enter' });
    expect(entered).toEqual({ active: true, hudHidden: true });
    const toggled = reducePhotoMode(entered, { type: 'toggle-hud' });
    expect(toggled).toEqual({ active: true, hudHidden: false });
    const exited = reducePhotoMode(toggled, { type: 'exit' });
    expect(exited).toEqual(initialPhotoModeState);
  });

  it('supports explicit hud-hidden sets', () => {
    const next = reducePhotoMode(initialPhotoModeState, {
      type: 'set-hud-hidden',
      hidden: true,
    });
    expect(next.hudHidden).toBe(true);
    expect(next.active).toBe(false);
  });
});

describe('photoMode — frame composition', () => {
  it('composes a 1920x1080 framed photo with the frame and bilingual caption', () => {
    const bundle = createMockPhotoCanvas();
    const frame = { width: 1280, height: 720 } as unknown as CanvasImageSource;
    const canvas = composePhotoCanvas(frame, meta, bundle.canvas);

    expect(canvas.width).toBe(PHOTO_WIDTH);
    expect(canvas.height).toBe(PHOTO_HEIGHT);
    expect(bundle.drawImage).toHaveBeenCalledWith(
      frame,
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
    );
    const fillTextCalls = (bundle.ctx.fillText as ReturnType<typeof vi.fn>).mock.calls.map(
      (args) => String(args[0]),
    );
    expect(fillTextCalls).toContain('潮汐邮路');
    expect(fillTextCalls.some((text) => text.includes('2026-12-04'))).toBe(true);
    expect(fillTextCalls.some((text) => text.includes('街机连击'))).toBe(true);
    // Accent rule.
    expect(bundle.ctx.fillRect).toHaveBeenCalled();
  });

  it('renders English caption for en-US locale', () => {
    const bundle = createMockPhotoCanvas();
    const frame = { width: 1920, height: 1080 } as unknown as CanvasImageSource;
    composePhotoCanvas(frame, { ...meta, locale: 'en-US' }, bundle.canvas);
    const fillTextCalls = (bundle.ctx.fillText as ReturnType<typeof vi.fn>).mock.calls.map(
      (args) => String(args[0]),
    );
    expect(fillTextCalls).toContain('Tidepost Run');
    expect(fillTextCalls.some((text) => text.includes('Dec 4, 2026'))).toBe(true);
  });
});

describe('photoMode — capture and export', () => {
  it('returns no-frame when the engine seam has no frame', async () => {
    const frameSource: PhotoFrameSource = { captureFrame: () => null };
    const exportPng = vi.fn();
    const result = await captureAndExportPhoto({
      frameSource,
      meta,
      exportPng,
    });
    expect(result).toEqual({ ok: false, reason: 'no-frame' });
    expect(exportPng).not.toHaveBeenCalled();
  });

  it('captures, composes and exports via the shared pipeline with a photo filename', async () => {
    const bundle = createMockPhotoCanvas();
    const frame = { width: 1920, height: 1080 } as unknown as CanvasImageSource;
    const frameSource: PhotoFrameSource = { captureFrame: vi.fn(() => frame) };
    const exported: ExportOutcome = {
      via: 'download',
      filename: 'neon-coaster-photo-tidepost-20261204-2105.png',
      blob: new Blob(['x'], { type: 'image/png' }),
    };
    const exportPng = vi.fn(
      async (_canvas: CanvasExportSurface, _options: ExportCanvasOptions) => exported,
    );
    const onExported = vi.fn();

    const result = await captureAndExportPhoto({
      frameSource,
      meta,
      canvas: bundle.canvas,
      hostShare: null,
      shareNavigator: null,
      download: vi.fn(),
      exportPng,
      onExported,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.outcome.filename).toContain('photo-tidepost-');
    }
    expect(frameSource.captureFrame).toHaveBeenCalledTimes(1);
    expect(exportPng).toHaveBeenCalledTimes(1);
    const [canvasArg, options] = exportPng.mock.calls[0];
    expect(canvasArg.width).toBe(PHOTO_WIDTH);
    expect(canvasArg.height).toBe(PHOTO_HEIGHT);
    expect(options.filename).toBe('neon-coaster-photo-tidepost-20261204-2105.png');
    expect(onExported).toHaveBeenCalledWith(exported);
  });
});
