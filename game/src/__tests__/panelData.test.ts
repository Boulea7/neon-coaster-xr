import { describe, expect, it } from 'vitest';
import { buildSpatialPanelData } from '../modes/panelData.ts';
import { CollectionStore } from '../modes/collection.ts';
import { MemoryStorage } from '../modes/leaderboard.ts';
import { createChallengeModeManager } from '../modes/index.ts';

describe('buildSpatialPanelData — E read-only spatial panel contract (T22)', () => {
  it('assembles ranked leaderboard rows, title wall flags and per-track summaries in zh', () => {
    const storage = new MemoryStorage();
    const manager = createChallengeModeManager({ storage, nowFn: () => 1000 });
    const collection = new CollectionStore(storage, () => 2000);

    manager.recordRun({
      trackId: 'tidepost',
      modeId: 'arcade',
      score: 12000,
      maxCombo: 18,
      lapTimeSec: 58.4,
    });
    manager.recordRun({
      trackId: 'tidepost',
      modeId: 'time_trial',
      score: 9000,
      maxCombo: 10,
      lapTimeSec: 52.1,
    });
    manager.recordRun({
      trackId: 'arcaneCastle',
      modeId: 'arcade',
      score: 7000,
      maxCombo: 8,
      lapTimeSec: 60,
    });

    collection.recordPostmark('tidepost', 'harbor', 100);
    collection.recordPostmark('tidepost', 'grotto', 200);

    const data = buildSpatialPanelData('zh-CN', { leaderboard: manager, collection }, 3000);

    expect(data.locale).toBe('zh-CN');
    expect(data.generatedAt).toBe(3000);

    // Ranked by score desc (compareLeaderboardEntries).
    expect(data.leaderboard.map((row) => row.rank)).toEqual([1, 2, 3]);
    expect(data.leaderboard[0]).toMatchObject({
      trackId: 'tidepost',
      score: 12000,
      modeId: 'arcade',
    });
    expect(data.leaderboard[0].titleZh.length).toBeGreaterThan(0);

    // Title wall: all nine definitions present; first_ride unlocked by any run.
    expect(data.titles).toHaveLength(9);
    const firstRide = data.titles.find((t) => t.id === 'first_ride');
    expect(firstRide?.unlocked).toBe(true);
    expect(firstRide?.zh).toBe('星轨启航者');
    const rainlineAce = data.titles.find((t) => t.id === 'cyber_netrunner');
    // No nightCity2077 run in this fixture -> Rainline Ace locked.
    expect(rainlineAce?.unlocked).toBe(false);

    // Track map summaries carry both localized names and best stats.
    const tide = data.tracks.find((t) => t.id === 'tidepost');
    expect(tide?.nameZh).toBe('潮汐邮路');
    expect(tide?.nameEn).toBe('Tidepost Run');
    expect(tide?.bestScore).toBe(12000);
    expect(tide?.bestLapTimeSec).toBe(52.1);
    expect(tide?.postmarksCollected).toBe(2);
    expect(tide?.postmarksTotal).toBe(3);

    const castle = data.tracks.find((t) => t.id === 'arcaneCastle');
    expect(castle?.bestScore).toBe(7000);
    expect(castle?.bestLapTimeSec).toBe(60);
    expect(castle?.postmarksCollected).toBe(0);
    expect(castle?.postmarksTotal).toBe(0);

    const city = data.tracks.find((t) => t.id === 'nightCity2077');
    expect(city?.nameZh).toBe('雨线城');
    expect(city?.nameEn).toBe('Rainline City');
    expect(city?.bestScore).toBe(0);
    expect(city?.bestLapTimeSec).toBeNull();

    expect(data.tidepost).toEqual({
      collected: 2,
      total: 3,
      collectedIds: ['harbor', 'grotto'],
    });
  });

  it('localizes title names for en-US and marks Rainline Ace after a city run', () => {
    const storage = new MemoryStorage();
    const manager = createChallengeModeManager({ storage });
    const collection = new CollectionStore(storage);

    manager.recordRun({
      trackId: 'nightCity2077',
      modeId: 'arcade',
      score: 6000,
      maxCombo: 5,
      lapTimeSec: 61,
    });

    const data = buildSpatialPanelData('en-US', { leaderboard: manager, collection });
    const rainlineAce = data.titles.find((t) => t.id === 'cyber_netrunner');
    expect(rainlineAce?.unlocked).toBe(true);
    expect(rainlineAce?.en).toBe('Rainline Ace');
    expect(data.tracks.find((t) => t.id === 'nightCity2077')?.nameEn).toBe('Rainline City');
  });

  it('returns empty-but-valid snapshots for a fresh store', () => {
    const storage = new MemoryStorage();
    const manager = createChallengeModeManager({ storage });
    const collection = new CollectionStore(storage);
    const data = buildSpatialPanelData('zh-CN', { leaderboard: manager, collection });

    expect(data.leaderboard).toEqual([]);
    expect(data.titles).toHaveLength(9);
    expect(data.titles.every((t) => !t.unlocked)).toBe(true);
    expect(data.tracks).toHaveLength(3);
    expect(data.tidepost).toEqual({ collected: 0, total: 3, collectedIds: [] });
  });
});
