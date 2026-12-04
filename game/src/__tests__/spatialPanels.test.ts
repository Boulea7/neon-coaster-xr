import { describe, expect, it, vi } from 'vitest';
import {
  buildSpatialLayout,
  drawSpatialPanel,
  formatLapTime,
  hitSpatialControl,
  SPATIAL_PANEL_H,
  SPATIAL_PANEL_W,
  type SpatialPanelData,
} from '../core/spatialPanels.ts';

/** Minimal CanvasRenderingContext2D mock recording text calls. */
function mockCtx(): CanvasRenderingContext2D & { texts: string[] } {
  const texts: string[] = [];
  const gradient = { addColorStop: vi.fn() };
  const ctx = {
    texts,
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    roundRect: vi.fn(),
    rect: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    arc: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    fillText: vi.fn((text: string) => { texts.push(String(text)); }),
    createLinearGradient: vi.fn(() => gradient),
    measureText: vi.fn(() => ({ width: 100 })),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetY: 0,
  };
  return ctx as unknown as CanvasRenderingContext2D & { texts: string[] };
}

/** Fixture shaped exactly like E-T22 buildSpatialPanelData output. */
function fixtureData(locale: 'zh-CN' | 'en-US' = 'zh-CN'): SpatialPanelData {
  return {
    locale,
    generatedAt: 1_733_000_000_000,
    leaderboard: [
      { rank: 1, trackId: 'tidepost', modeId: 'arcade', score: 52300, lapTimeSec: 58.42, titleZh: '海邮大师', titleEn: 'Harbour Master', achievedAt: 1 },
      { rank: 2, trackId: 'arcaneCastle', modeId: 'time_trial', score: 41200, lapTimeSec: 57.1, titleZh: '城堡法师', titleEn: 'Castle Mage', achievedAt: 2 },
    ],
    titles: [
      { id: 'first_ride', zh: '初次乘坐', en: 'First Ride', tier: 1, unlocked: true },
      { id: 'scenic_dreamer', zh: '观景梦想家', en: 'Scenic Dreamer', tier: 2, unlocked: false },
    ],
    tracks: [
      { id: 'nightCity2077', nameZh: '雨线城', nameEn: 'Rainline City', bestScore: 30000, bestLapTimeSec: 59.9, postmarksCollected: 0, postmarksTotal: 0 },
      { id: 'arcaneCastle', nameZh: '魔导城堡', nameEn: 'Arcane Castle', bestScore: 21000, bestLapTimeSec: 58.7, postmarksCollected: 0, postmarksTotal: 0 },
      { id: 'tidepost', nameZh: '潮汐邮路', nameEn: 'Tidepost Run', bestScore: 18000, bestLapTimeSec: 55.2, postmarksCollected: 3, postmarksTotal: 3 },
    ],
    tidepost: { collected: 3, total: 3, collectedIds: ['harbor', 'strait', 'grotto'] },
  };
}

describe('T22 spatial panel layout and hit targets', () => {
  const layout = buildSpatialLayout();

  it('lays out a 768x960 panel with a close button and three equal tabs inside bounds', () => {
    expect(layout.width).toBe(SPATIAL_PANEL_W);
    expect(layout.height).toBe(SPATIAL_PANEL_H);
    for (const rect of [layout.close, ...Object.values(layout.tabs)]) {
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.w).toBeLessThanOrEqual(SPATIAL_PANEL_W);
      expect(rect.y + rect.h).toBeLessThanOrEqual(SPATIAL_PANEL_H);
      // Tab/close targets are at least 64 design px tall.
      expect(rect.h).toBeGreaterThanOrEqual(64);
    }
    const widths = Object.values(layout.tabs).map((t) => t.w);
    expect(widths[0]).toBe(widths[1]);
    expect(widths[1]).toBe(widths[2]);
  });

  it('maps control centers to control ids and misses empty space', () => {
    const center = (r: { x: number; y: number; w: number; h: number }) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
    expect(hitSpatialControl(layout, center(layout.close).x, center(layout.close).y)).toBe('close');
    expect(hitSpatialControl(layout, center(layout.tabs.leaderboard).x, center(layout.tabs.leaderboard).y)).toBe('tab-leaderboard');
    expect(hitSpatialControl(layout, center(layout.tabs.titles).x, center(layout.tabs.titles).y)).toBe('tab-titles');
    expect(hitSpatialControl(layout, center(layout.tabs.routes).x, center(layout.tabs.routes).y)).toBe('tab-routes');
    expect(hitSpatialControl(layout, 400, 600)).toBeNull();
  });

  it('formats lap times', () => {
    expect(formatLapTime(62.34)).toBe('1:02.3');
    expect(formatLapTime(59.9)).toBe('0:59.9');
    expect(formatLapTime(0)).toBe('–');
    expect(formatLapTime(null)).toBe('–');
    expect(formatLapTime(undefined)).toBe('–');
  });
});

describe('T22 spatial panel canvas rendering', () => {
  it('renders all three panel kinds in Chinese from the E-shaped snapshot', () => {
    const data = fixtureData('zh-CN');
    for (const kind of ['leaderboard', 'titles', 'routes'] as const) {
      const ctx = mockCtx();
      expect(() => drawSpatialPanel(ctx, kind, data, { locale: 'zh-CN' })).not.toThrow();
      expect(ctx.texts).toContain('排行榜');
      expect(ctx.texts).toContain('称号墙');
      expect(ctx.texts).toContain('路线地图');
    }
    const leaderboard = mockCtx();
    drawSpatialPanel(leaderboard, 'leaderboard', data, { locale: 'zh-CN' });
    expect(leaderboard.texts).toContain('海邮大师');
    expect(leaderboard.texts).toContain('52,300');
    const titles = mockCtx();
    drawSpatialPanel(titles, 'titles', data, { locale: 'zh-CN' });
    expect(titles.texts).toContain('初次乘坐');
    expect(titles.texts).toContain('观景梦想家');
    const routes = mockCtx();
    drawSpatialPanel(routes, 'routes', data, { locale: 'zh-CN' });
    expect(routes.texts).toContain('雨线城');
    expect(routes.texts).toContain('潮汐邮路');
    expect(routes.texts).toContain('3/3');
  });

  it('renders English content and localized chrome', () => {
    const data = fixtureData('en-US');
    const ctx = mockCtx();
    drawSpatialPanel(ctx, 'leaderboard', data, { locale: 'en-US' });
    expect(ctx.texts).toContain('Leaderboard');
    expect(ctx.texts).toContain('Harbour Master');
    expect(ctx.texts.some((t) => t.startsWith('Lap '))).toBe(true);
    const routes = mockCtx();
    drawSpatialPanel(routes, 'routes', data, { locale: 'en-US' });
    expect(routes.texts).toContain('Rainline City');
    expect(routes.texts).toContain('Tidepost Run');
    expect(routes.texts).toContain('Best lap');
  });

  it('renders the empty-board state when no snapshot data exists', () => {
    const zh = mockCtx();
    drawSpatialPanel(zh, 'leaderboard', null, { locale: 'zh-CN' });
    expect(zh.texts).toContain('还没有成绩，完成一圈后即可上榜。');
    const en = mockCtx();
    drawSpatialPanel(en, 'leaderboard', null, { locale: 'en-US' });
    expect(en.texts).toContain('No scores yet — finish a lap to reach the board.');
  });

  it('highlights hovered and pressed controls without throwing', () => {
    const ctx = mockCtx();
    expect(() => drawSpatialPanel(ctx, 'titles', fixtureData(), {
      locale: 'zh-CN', hoverControl: 'tab-routes', pressedControl: 'close',
    })).not.toThrow();
  });
});
