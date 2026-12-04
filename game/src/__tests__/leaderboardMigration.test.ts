import { describe, expect, it } from 'vitest';
import {
  LEGACY_RAINLINE_CITY_TRACK_ID,
  migrateStoredTrackId,
  RAINLINE_CITY_TRACK_ID,
} from '../core/trackIds.ts';
import type { TrackId } from '../core/worldTypes.ts';
import { LeaderboardStore, MemoryStorage } from '../modes/leaderboard.ts';

/**
 * T04 E-zone seam tests (see docs/iterate/contracts/E-T04.md and B-T04.md).
 *
 * The v1 leaderboard persisted the retired internal track id `nightCity2077`.
 * These tests pin the E-side archive migration: legacy rows are canonicalized
 * to `rainlineCity` on load, alias/canonical rows share one bucket, unknown
 * ids are quarantined, and the old bilingual title labels are remapped.
 *
 * The B-owned physicsAndModes.test.ts deep-link case keeps asserting the
 * permanent legacy-id read path; the store therefore accepts both id domains
 * at its query boundary (alias resolution via the single trackIds contract).
 */

const LEADERBOARD_KEY = 'neon_coaster_xr_leaderboard_v1';
const TITLES_KEY = 'neon_coaster_xr_unlocked_titles_v1';

interface V1RowOverrides {
  trackId?: unknown;
  modeId?: unknown;
  score?: unknown;
  maxCombo?: unknown;
  lapTimeSec?: unknown;
  achievedAt?: unknown;
  titleZh?: unknown;
  titleEn?: unknown;
}

function v1CityRow(overrides: V1RowOverrides = {}): Record<string, unknown> {
  return {
    trackId: 'nightCity2077',
    modeId: 'arcade',
    score: 8000,
    maxCombo: 12,
    lapTimeSec: 61.5,
    achievedAt: 1700000000000,
    titleZh: '夜城骇客王牌',
    titleEn: 'Night City Netrunner Ace',
    ...overrides,
  };
}

function storeWithRows(rows: readonly unknown[], now: () => number = () => 1700000000100) {
  const storage = new MemoryStorage();
  storage.setItem(LEADERBOARD_KEY, JSON.stringify(rows));
  return new LeaderboardStore(storage, now);
}

describe('T04 leaderboard legacy track-id migration', () => {
  it('canonicalizes v1 nightCity2077 rows on load and reads them via rainlineCity', () => {
    const store = storeWithRows([v1CityRow()]);

    const rows = store.getLeaderboard(RAINLINE_CITY_TRACK_ID, 10);
    expect(rows).toHaveLength(1);
    expect(rows[0].trackId).toBe('rainlineCity');
    expect(rows[0].modeId).toBe('arcade');
    expect(rows[0].score).toBe(8000);
    expect(rows[0].maxCombo).toBe(12);
    expect(rows[0].lapTimeSec).toBe(61.5);
    expect(rows[0].achievedAt).toBe(1700000000000);
    // Retired brand-flavoured title labels are remapped to the new name.
    expect(rows[0].titleZh).toBe('雨线王牌');
    expect(rows[0].titleEn).toBe('Rainline Ace');

    // The legacy id remains a valid query alias for permanent old-save/deep-link compatibility.
    const legacyRows = store.getLeaderboard('nightCity2077', 10);
    expect(legacyRows).toHaveLength(1);
    expect(legacyRows[0].score).toBe(8000);

    expect(store.getBestScore(RAINLINE_CITY_TRACK_ID, 'arcade')).toBe(8000);
    expect(store.getBestScore('nightCity2077', 'arcade')).toBe(8000);
    expect(store.getBestLapTime(RAINLINE_CITY_TRACK_ID, 'arcade')).toBe(61.5);
  });

  it('merges legacy alias and canonical rows into one bucket with sort order and the 10-row cap', () => {
    const rows = [
      v1CityRow({ score: 7000, achievedAt: 1000 }),
      v1CityRow({
        trackId: 'rainlineCity',
        score: 9000,
        achievedAt: 2000,
        titleZh: '雨线王牌',
        titleEn: 'Rainline Ace',
      }),
      ...Array.from({ length: 12 }, (_, i) =>
        v1CityRow({ score: 100 + i, achievedAt: 3000 + i }),
      ),
    ];
    const store = storeWithRows(rows);

    const bucket = store.getLeaderboard(RAINLINE_CITY_TRACK_ID, 50);
    // 14 city/arcade rows collapse to the per-bucket maximum of 10.
    expect(bucket).toHaveLength(10);
    expect(bucket.map((e) => e.score)).toEqual([
      9000, 7000, 111, 110, 109, 108, 107, 106, 105, 104,
    ]);
    // Every surviving row resolves to the canonical city id after migration.
    expect(
      bucket.every((e) => migrateStoredTrackId(e.trackId) === RAINLINE_CITY_TRACK_ID),
    ).toBe(true);

    // Other route buckets are untouched by the city alias merge.
    const withOtherRoutes = storeWithRows([
      v1CityRow({ score: 8000 }),
      v1CityRow({ trackId: 'arcaneCastle', score: 5000, titleZh: '星夜大魔导师', titleEn: 'Starlight Archmage' }),
      v1CityRow({ trackId: 'tidepost', modeId: 'scenic', score: 3000, titleZh: '星海漫游者', titleEn: 'Starlight Sightseer' }),
    ]);
    expect(withOtherRoutes.getLeaderboard(undefined, 50)).toHaveLength(3);
    expect(withOtherRoutes.getBestScore('arcaneCastle')).toBe(5000);
    expect(withOtherRoutes.getBestScore('tidepost', 'scenic')).toBe(3000);
  });

  it('drops rows with unknown track ids without affecting valid rows', () => {
    const store = storeWithRows([
      v1CityRow({ trackId: 'totallyUnknownRoute', score: 9999 }),
      v1CityRow({ trackId: null, score: 9998 }),
      v1CityRow({ trackId: 42, score: 9997 }),
      v1CityRow({ score: 8000 }),
      v1CityRow({ trackId: 'arcaneCastle', score: 5000 }),
    ]);

    const all = store.getLeaderboard(undefined, 50);
    expect(all).toHaveLength(2);
    expect(store.getLeaderboard(RAINLINE_CITY_TRACK_ID)).toHaveLength(1);
    expect(store.getLeaderboard('arcaneCastle')).toHaveLength(1);
    expect(store.getBestScore(RAINLINE_CITY_TRACK_ID)).toBe(8000);
  });

  it('rewrites migrated rows to canonical ids on the next persist and survives reload', () => {
    const storage = new MemoryStorage();
    storage.setItem(LEADERBOARD_KEY, JSON.stringify([v1CityRow({ score: 8000 })]));
    const store = new LeaderboardStore(storage, () => 12345);

    // Any recordRun triggers persist() of the compacted, migrated entries.
    store.recordRun({
      trackId: 'tidepost',
      modeId: 'scenic',
      score: 3000,
      maxCombo: 0,
      lapTimeSec: 90,
    });

    const persisted = JSON.parse(storage.getItem(LEADERBOARD_KEY) ?? '[]') as Array<{
      trackId: string;
      modeId: string;
      score: number;
    }>;
    const cityRow = persisted.find((e) => e.modeId === 'arcade' && e.score === 8000);
    expect(cityRow?.trackId).toBe('rainlineCity');

    const reloaded = new LeaderboardStore(storage, () => 12345);
    const city = reloaded.getLeaderboard(RAINLINE_CITY_TRACK_ID);
    expect(city).toHaveLength(1);
    expect(city[0].score).toBe(8000);
    expect(city[0].trackId).toBe('rainlineCity');
  });

  it('recognizes the dual-realm mastery across migrated city rows and arcane rows', () => {
    const store = storeWithRows([
      v1CityRow({ score: 8200, achievedAt: 1000 }),
      v1CityRow({
        trackId: 'arcaneCastle',
        score: 8100,
        achievedAt: 2000,
        titleZh: '星夜大魔导师',
        titleEn: 'Starlight Archmage',
      }),
    ]);

    const result = store.recordRun({
      trackId: 'tidepost',
      modeId: 'arcade',
      score: 9000,
      maxCombo: 0,
      lapTimeSec: 0,
    });

    expect(result.unlockedTitle.id).toBe('dual_realm_master');
    expect(store.getUnlockedTitles().map((t) => t.id)).toContain('dual_realm_master');
  });

  it('keeps the legacy Rainline Ace title rule working for runs still using the old literal', () => {
    const store = storeWithRows([]);
    // The runtime input domain is canonical after the T04 closure; the cast
    // simulates a pre-integration caller still emitting the retired literal.
    // challengeModes resolves it through the permanent alias contract.
    const result = store.recordRun({
      trackId: LEGACY_RAINLINE_CITY_TRACK_ID as unknown as TrackId,
      modeId: 'arcade',
      score: 6000,
      maxCombo: 4,
      lapTimeSec: 60,
    });
    expect(result.unlockedTitle.id).toBe('rainline_ace');
    expect(result.unlockedTitle.zh).toBe('雨线王牌');
    expect(result.unlockedTitle.en).toBe('Rainline Ace');

    // A sub-threshold city run does not earn the signature title.
    const low = store.recordRun({
      trackId: RAINLINE_CITY_TRACK_ID,
      modeId: 'arcade',
      score: 4999,
      maxCombo: 0,
      lapTimeSec: 70,
    });
    expect(low.unlockedTitle.id).toBe('first_ride');
  });

  it('migrates the retired cyber_netrunner title id to rainline_ace on load', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      TITLES_KEY,
      JSON.stringify([
        // v1 registry entry persisted under the old brand-flavoured id and names.
        { id: 'cyber_netrunner', zh: '夜城骇客王牌', en: 'Night City Netrunner Ace' },
        { id: 'first_ride', zh: '星轨启航者', en: 'Rail Initiate' },
      ]),
    );

    const store = new LeaderboardStore(storage);
    const titles = store.getUnlockedTitles();

    const rainlineAce = titles.find((t) => t.id === 'rainline_ace');
    expect(rainlineAce).toEqual({ id: 'rainline_ace', zh: '雨线王牌', en: 'Rainline Ace' });
    expect(titles.find((t) => t.id === 'cyber_netrunner')).toBeUndefined();
    // Unrelated title ids and their stored labels pass through untouched.
    expect(titles.find((t) => t.id === 'first_ride')).toEqual({
      id: 'first_ride',
      zh: '星轨启航者',
      en: 'Rail Initiate',
    });
  });

  it('rewrites the titles registry to the canonical rainline_ace id on the next persist and survives reload', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      TITLES_KEY,
      JSON.stringify([
        { id: 'cyber_netrunner', zh: '夜城骇客王牌', en: 'Night City Netrunner Ace' },
      ]),
    );
    const store = new LeaderboardStore(storage, () => 12345);

    // Any recordRun triggers persist() of the in-memory migrated title map.
    store.recordRun({
      trackId: 'tidepost',
      modeId: 'scenic',
      score: 3000,
      maxCombo: 0,
      lapTimeSec: 90,
    });

    const persistedTitles = JSON.parse(storage.getItem(TITLES_KEY) ?? '[]') as Array<{
      id: string;
      zh: string;
      en: string;
    }>;
    expect(persistedTitles.find((t) => t.id === 'rainline_ace')).toEqual({
      id: 'rainline_ace',
      zh: '雨线王牌',
      en: 'Rainline Ace',
    });
    expect(persistedTitles.some((t) => t.id === 'cyber_netrunner')).toBe(false);

    const reloaded = new LeaderboardStore(storage, () => 12345);
    expect(reloaded.getUnlockedTitles().map((t) => t.id)).toContain('rainline_ace');
    expect(reloaded.getUnlockedTitles().map((t) => t.id)).not.toContain('cyber_netrunner');
  });
});
