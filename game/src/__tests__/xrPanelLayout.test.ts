import { describe, expect, it } from 'vitest';
import {
  angularHeightDeg,
  buildCockpitLayout,
  hitTestLayout,
  meetsAngularTarget,
  navigateCockpitPage,
  COCKPIT_CANVAS_H,
  COCKPIT_CANVAS_W,
  PRIMARY_MIN_ANGULAR_DEG,
  SECONDARY_MIN_ANGULAR_DEG,
  type CockpitLayoutHit,
} from '../core/xrPanelLayout.ts';

const allEnabled = (hits: ReadonlyArray<CockpitLayoutHit>) => hits.map((h) => ({ ...h, enabled: true }));

describe('T14 cockpit panel layout contract', () => {
  it('paused main page exposes exactly three large primary actions plus settings and spatial entries', () => {
    const hits = buildCockpitLayout({ page: 'main', paused: true, targetsEnabled: true, mrMode: false });
    const primary = hits.filter((h) => h.kind === 'primary');
    expect(primary.map((h) => h.action).sort()).toEqual(['restart', 'return_station', 'toggle_pause']);
    const nav = hits.filter((h) => h.kind === 'nav').map((h) => h.action).sort();
    expect(nav).toEqual(['open_settings', 'open_spatial']);
    // The five secondary controls must NOT be on the main pause page.
    for (const action of ['cycle_comfort', 'cycle_challenge', 'toggle_track', 'toggle_audio', 'toggle_lang', 'close_settings']) {
      expect(hits.some((h) => h.action === action)).toBe(false);
    }
  });

  it('settings page holds the seven secondary controls and the back navigation', () => {
    const hits = buildCockpitLayout({ page: 'settings', paused: true, targetsEnabled: true, mrMode: false });
    expect(hits.map((h) => h.action).sort()).toEqual([
      'cycle_limit', 'toggle_horizon', 'close_settings', 'cycle_challenge', 'cycle_comfort', 'toggle_audio', 'toggle_lang', 'toggle_track',
    ].sort());
    expect(hits.filter((h) => h.kind === 'secondary')).toHaveLength(7);
    expect(hits.find((h) => h.action === 'close_settings')?.kind).toBe('nav');
  });

  it('disables the comfort row in MR passthrough mode', () => {
    const hits = buildCockpitLayout({ page: 'settings', paused: true, targetsEnabled: true, mrMode: true });
    expect(hits.find((h) => h.action === 'cycle_comfort')?.enabled).toBe(false);
    expect(hits.find((h) => h.action === 'cycle_challenge')?.enabled).toBe(true);
  });

  it('riding page has pause and breach only when targets are enabled', () => {
    const arcade = buildCockpitLayout({ page: 'main', paused: false, targetsEnabled: true, mrMode: false });
    expect(arcade.map((h) => h.action).sort()).toEqual(['accelerate', 'brake', 'toggle_pause', 'trigger_breach']);
    const scenic = buildCockpitLayout({ page: 'main', paused: false, targetsEnabled: false, mrMode: false });
    expect(scenic.map((h) => h.action)).toEqual(['brake', 'accelerate', 'toggle_pause']);
  });

  it('keeps every hit rect inside the 1024x420 canvas', () => {
    const pages = [
      buildCockpitLayout({ page: 'main', paused: true, targetsEnabled: true, mrMode: false }),
      buildCockpitLayout({ page: 'main', paused: false, targetsEnabled: true, mrMode: false }),
      buildCockpitLayout({ page: 'settings', paused: true, targetsEnabled: true, mrMode: false }),
    ];
    for (const hits of pages) {
      for (const h of hits) {
        expect(h.x).toBeGreaterThanOrEqual(0);
        expect(h.y).toBeGreaterThanOrEqual(0);
        expect(h.x + h.w).toBeLessThanOrEqual(COCKPIT_CANVAS_W);
        expect(h.y + h.h).toBeLessThanOrEqual(COCKPIT_CANVAS_H);
      }
    }
  });

  it('guarantees minimum angular hit sizes by kind at the design eye distance', () => {
    const pages = [
      buildCockpitLayout({ page: 'main', paused: true, targetsEnabled: true, mrMode: false }),
      buildCockpitLayout({ page: 'main', paused: false, targetsEnabled: true, mrMode: false }),
      buildCockpitLayout({ page: 'settings', paused: true, targetsEnabled: true, mrMode: false }),
    ];
    for (const hits of pages) {
      for (const h of hits) {
        expect(meetsAngularTarget(h)).toBe(true);
        const minimum = h.kind === 'primary' ? PRIMARY_MIN_ANGULAR_DEG : SECONDARY_MIN_ANGULAR_DEG;
        expect(angularHeightDeg(h.h)).toBeGreaterThanOrEqual(minimum - 0.01);
      }
    }
    // The three pause primaries are the high-speed targeting surface and
    // must be substantially larger than the 4-degree floor.
    const pausePrimaries = buildCockpitLayout({ page: 'main', paused: true, targetsEnabled: true, mrMode: false })
      .filter((h) => h.kind === 'primary');
    for (const h of pausePrimaries) expect(angularHeightDeg(h.h)).toBeGreaterThan(5);
  });

  it('hit-tests rect centers and ignores disabled areas', () => {
    const hits = allEnabled(buildCockpitLayout({ page: 'main', paused: true, targetsEnabled: true, mrMode: false }));
    for (const h of hits) {
      const cx = h.x + h.w / 2;
      const cy = h.y + h.h / 2;
      expect(hitTestLayout(hits, cx, cy)).toBe(h.action);
    }
    expect(hitTestLayout(hits, 2, 2)).toBeNull();
    const withDisabled = hits.map((h) => (h.action === 'restart' ? { ...h, enabled: false } : h));
    const restart = hits.find((h) => h.action === 'restart')!;
    expect(hitTestLayout(withDisabled, restart.x + restart.w / 2, restart.y + restart.h / 2)).not.toBe('restart');
  });

  it('transitions pages only for the navigation actions', () => {
    expect(navigateCockpitPage('main', 'open_settings')).toBe('settings');
    expect(navigateCockpitPage('settings', 'close_settings')).toBe('main');
    expect(navigateCockpitPage('main', 'toggle_pause')).toBeNull();
    expect(navigateCockpitPage('settings', 'cycle_audio' as never)).toBeNull();
  });
});
