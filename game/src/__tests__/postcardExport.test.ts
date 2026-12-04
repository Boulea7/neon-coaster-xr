import { describe, expect, it, vi } from 'vitest';
import {
  POSTCARD_HEIGHT,
  POSTCARD_WIDTH,
  buildTidepostPostcardData,
  drawPostcard,
  exportPostcard,
  renderPostcard,
  type PostcardCanvas,
  type PostcardData,
} from '../features/collect/postcardExport.ts';
import { buildExportFilename } from '../features/collect/canvasExport.ts';

interface MockGradient {
  addColorStop: ReturnType<typeof vi.fn>;
}

interface MockCtx {
  calls: Record<string, unknown[][]>;
  fillStyle: string | CanvasGradient;
  strokeStyle: string | CanvasGradient;
  lineWidth: number;
  globalAlpha: number;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  shadowColor: string;
  shadowBlur: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  lineDash: number[];
  createLinearGradient: ReturnType<typeof vi.fn>;
  setLineDash: ReturnType<typeof vi.fn>;
  measureText: ReturnType<typeof vi.fn>;
  save: ReturnType<typeof vi.fn>;
  restore: ReturnType<typeof vi.fn>;
  beginPath: ReturnType<typeof vi.fn>;
  closePath: ReturnType<typeof vi.fn>;
  moveTo: ReturnType<typeof vi.fn>;
  lineTo: ReturnType<typeof vi.fn>;
  arcTo: ReturnType<typeof vi.fn>;
  arc: ReturnType<typeof vi.fn>;
  bezierCurveTo: ReturnType<typeof vi.fn>;
  fill: ReturnType<typeof vi.fn>;
  stroke: ReturnType<typeof vi.fn>;
  clip: ReturnType<typeof vi.fn>;
  fillRect: ReturnType<typeof vi.fn>;
  fillText: ReturnType<typeof vi.fn>;
  drawImage: ReturnType<typeof vi.fn>;
}

function createMockCtx(): MockCtx {
  const calls: Record<string, unknown[][]> = {};
  const fn = (name: string) =>
    vi.fn((...args: unknown[]) => {
      (calls[name] ??= []).push(args);
    });
  const gradient: MockGradient = { addColorStop: vi.fn() };
  return {
    calls,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: '',
    shadowBlur: 0,
    lineCap: 'butt',
    lineJoin: 'miter',
    lineDash: [],
    createLinearGradient: vi.fn(() => gradient),
    setLineDash: fn('setLineDash'),
    measureText: vi.fn((text: string) => ({ width: text.length * 12 })),
    save: fn('save'),
    restore: fn('restore'),
    beginPath: fn('beginPath'),
    closePath: fn('closePath'),
    moveTo: fn('moveTo'),
    lineTo: fn('lineTo'),
    arcTo: fn('arcTo'),
    arc: fn('arc'),
    bezierCurveTo: fn('bezierCurveTo'),
    fill: fn('fill'),
    stroke: fn('stroke'),
    clip: fn('clip'),
    fillRect: fn('fillRect'),
    fillText: fn('fillText'),
    drawImage: fn('drawImage'),
  };
}

interface MockCanvasBundle {
  canvas: PostcardCanvas;
  ctx: MockCtx;
  toBlob: ReturnType<typeof vi.fn>;
  toDataURL: ReturnType<typeof vi.fn>;
}

function createMockCanvas(): MockCanvasBundle {
  const ctx = createMockCtx();
  const toBlob = vi.fn((callback: (blob: Blob | null) => void) => {
    callback(new Blob(['mock-png-bytes'], { type: 'image/png' }));
  });
  const toDataURL = vi.fn(() => 'data:image/png;base64,QUJDREVGRw==');
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx as unknown as CanvasRenderingContext2D),
    toBlob,
    toDataURL,
  } as unknown as PostcardCanvas;
  return { canvas, ctx, toBlob, toDataURL };
}

function allFillText(ctx: MockCtx): string[] {
  return (ctx.calls.fillText ?? []).map((args) => String(args[0]));
}

const fixedDate = new Date(2026, 11, 4, 20, 39); // 2026-12-04 20:39 local

describe('postcardExport — composition', () => {
  it('renders a 1600x1000 bilingual postcard with all collected Tidepost stamps', () => {
    const bundle = createMockCanvas();
    const data = buildTidepostPostcardData({
      locale: 'zh-CN',
      collectedIds: ['harbor', 'strait', 'grotto'],
      generatedAt: fixedDate,
    });
    const canvas = renderPostcard({ data, canvas: bundle.canvas });

    expect(canvas.width).toBe(POSTCARD_WIDTH);
    expect(canvas.height).toBe(POSTCARD_HEIGHT);
    const texts = allFillText(bundle.ctx);
    expect(texts).toContain('潮汐邮路');
    expect(texts).toContain('归帆港');
    expect(texts).toContain('砂岩海峡');
    expect(texts).toContain('蓝潮洞');
    expect(texts).toContain('沿途三枚邮戳'); // heading copy
    // Collected stamps use solid ink circles (arc + fill) and no dashed placeholders.
    expect(bundle.ctx.setLineDash).not.toHaveBeenCalled();
  });

  it('renders English labels and marks uncollected stamps with dashed circles', () => {
    const bundle = createMockCanvas();
    const data: PostcardData = buildTidepostPostcardData({
      locale: 'en-US',
      collectedIds: ['harbor'],
      generatedAt: fixedDate,
    });
    drawPostcard(bundle.ctx as unknown as CanvasRenderingContext2D, data);

    const texts = allFillText(bundle.ctx);
    expect(texts).toContain('Tidepost Run');
    expect(texts).toContain('Harbour Light');
    expect(texts).toContain('Sandstone Strait');
    expect(texts).toContain('Blue Grotto');
    expect(texts).toContain('Three postmarks along the route');
    expect(texts).toContain('Not yet collected');
    // Two uncollected stamps each set the dash pattern and reset it afterwards.
    const dashCalls = bundle.ctx.setLineDash.mock.calls.filter(
      (args) => Array.isArray(args[0]) && (args[0] as number[]).join(',') === '12,9',
    );
    expect(dashCalls).toHaveLength(2);
    expect(bundle.ctx.setLineDash).toHaveBeenCalledWith([]);
  });

  it('draws an optional photo frame with cover crop', () => {
    const bundle = createMockCanvas();
    const photo = { width: 1920, height: 1080 } as unknown as CanvasImageSource;
    const data = buildTidepostPostcardData({
      locale: 'zh-CN',
      collectedIds: ['harbor', 'strait', 'grotto'],
      generatedAt: fixedDate,
      photo,
    });
    renderPostcard({ data, canvas: bundle.canvas });
    expect(bundle.ctx.drawImage).toHaveBeenCalledWith(
      photo,
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
    );
  });

  it('builds ASCII-safe timestamped filenames', () => {
    expect(buildExportFilename('postcard', 'tidepost', fixedDate)).toBe(
      'neon-coaster-postcard-tidepost-20261204-2039.png',
    );
    expect(buildExportFilename('photo', 'Night City 2077!', fixedDate)).toBe(
      'neon-coaster-photo-night-city-2077-20261204-2039.png',
    );
    expect(buildExportFilename('postcard', '???', fixedDate)).toBe(
      'neon-coaster-postcard-ride-20261204-2039.png',
    );
  });
});

describe('postcardExport — delivery pipeline', () => {
  it('falls back to download with a PNG blob and the expected filename', async () => {
    const bundle = createMockCanvas();
    const download = vi.fn();
    const data = buildTidepostPostcardData({
      locale: 'zh-CN',
      collectedIds: ['harbor', 'strait', 'grotto'],
      generatedAt: fixedDate,
    });

    const result = await exportPostcard({
      data,
      canvas: bundle.canvas,
      hostShare: null,
      shareNavigator: null,
      download,
    });

    expect(result.via).toBe('download');
    expect(result.filename).toBe('neon-coaster-postcard-tidepost-20261204-2039.png');
    expect(result.blob.type).toBe('image/png');
    expect(bundle.toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/png');
    expect(download).toHaveBeenCalledTimes(1);
    const [blob, filename] = download.mock.calls[0] as [Blob, string];
    expect(blob).toBe(result.blob);
    expect(filename).toMatch(/^neon-coaster-postcard-[a-z0-9-]+-\d{8}-\d{4}\.png$/);
  });

  it('uses Web Share with a PNG File when available', async () => {
    const bundle = createMockCanvas();
    const download = vi.fn();
    const share = vi.fn(async (_data: ShareData) => undefined);
    const data = buildTidepostPostcardData({
      locale: 'en-US',
      collectedIds: ['harbor'],
      generatedAt: fixedDate,
    });

    const result = await exportPostcard({
      data,
      canvas: bundle.canvas,
      hostShare: null,
      shareNavigator: { share, canShare: () => true },
      download,
    });

    expect(result.via).toBe('web-share');
    expect(share).toHaveBeenCalledTimes(1);
    const shareData = share.mock.calls[0][0];
    expect(shareData.files).toHaveLength(1);
    const file = shareData.files?.[0] as File;
    expect(file.name).toBe('neon-coaster-postcard-tidepost-20261204-2039.png');
    expect(file.type).toBe('image/png');
    expect(download).not.toHaveBeenCalled();
  });

  it('treats share-sheet dismissal as cancelled without downloading', async () => {
    const bundle = createMockCanvas();
    const download = vi.fn();
    const share = vi.fn(async (_data: ShareData) => {
      throw new DOMException('cancelled', 'AbortError');
    });
    const data = buildTidepostPostcardData({
      locale: 'zh-CN',
      collectedIds: [],
      generatedAt: fixedDate,
    });

    const result = await exportPostcard({
      data,
      canvas: bundle.canvas,
      hostShare: null,
      shareNavigator: { share, canShare: () => true },
      download,
    });

    expect(result.via).toBe('share-cancelled');
    expect(download).not.toHaveBeenCalled();
  });

  it('prefers the Android share bridge with a data URL', async () => {
    const bundle = createMockCanvas();
    const download = vi.fn();
    const shareImagePng = vi.fn(
      (_filename: string, _dataUrl: string, _mimeType: string) => true,
    );
    const data = buildTidepostPostcardData({
      locale: 'zh-CN',
      collectedIds: ['harbor', 'strait', 'grotto'],
      generatedAt: fixedDate,
    });

    const result = await exportPostcard({
      data,
      canvas: bundle.canvas,
      hostShare: { shareImagePng },
      shareNavigator: null,
      download,
    });

    expect(result.via).toBe('android-bridge');
    expect(shareImagePng).toHaveBeenCalledTimes(1);
    const [filename, dataUrl, mimeType] = shareImagePng.mock.calls[0];
    expect(filename).toBe('neon-coaster-postcard-tidepost-20261204-2039.png');
    expect(dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(mimeType).toBe('image/png');
    expect(bundle.toDataURL).toHaveBeenCalledWith('image/png');
    expect(download).not.toHaveBeenCalled();
  });

  it('falls back to download when the Android bridge rejects', async () => {
    const bundle = createMockCanvas();
    const download = vi.fn();
    const shareImagePng = vi.fn(
      (_filename: string, _dataUrl: string, _mimeType: string) => false,
    );
    const data = buildTidepostPostcardData({
      locale: 'zh-CN',
      collectedIds: ['harbor'],
      generatedAt: fixedDate,
    });

    const result = await exportPostcard({
      data,
      canvas: bundle.canvas,
      hostShare: { shareImagePng },
      shareNavigator: null,
      download,
    });

    expect(result.via).toBe('download');
    expect(shareImagePng).toHaveBeenCalled();
    expect(download).toHaveBeenCalledTimes(1);
  });
});
