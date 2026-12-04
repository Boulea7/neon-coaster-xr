import { getDictionary } from '../core/i18n.ts';
import { TRACK_IDS, type Locale, type TrackId } from '../core/worldTypes.ts';
import { TITLE_DEFINITIONS } from './challengeModes.ts';
import type { CollectionStore } from './collection.ts';
import type { LeaderboardStore } from './leaderboard.ts';

/**
 * Read-only spatial-panel data contract owned by partition E (T22 seam).
 *
 * The C-zone `game/src/core/spatialPanels.ts` renders the leaderboard, title wall
 * and route map panels from `SpatialPanelData` produced by `buildSpatialPanelData`.
 * E owns all persistence (leaderboard.ts / collection.ts); C must not mutate stores
 * directly from panels. The shape is a plain serializable snapshot so it can also
 * be mirrored into a 3D CanvasTexture or tested without Three.js.
 */

export interface PanelLeaderboardRow {
  readonly rank: number;
  readonly trackId: TrackId;
  readonly modeId: string;
  readonly score: number;
  readonly lapTimeSec: number;
  readonly titleZh: string;
  readonly titleEn: string;
  readonly achievedAt: number;
}

export interface PanelTitleRow {
  readonly id: string;
  readonly zh: string;
  readonly en: string;
  readonly tier: number;
  readonly unlocked: boolean;
}

export interface PanelTrackSummary {
  readonly id: TrackId;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly bestScore: number;
  /** Best valid lap time in seconds across all modes, or null when no lap exists. */
  readonly bestLapTimeSec: number | null;
  readonly postmarksCollected: number;
  readonly postmarksTotal: number;
}

export interface SpatialPanelData {
  readonly locale: Locale;
  readonly generatedAt: number;
  /** Top leaderboard rows across all tracks, rank 1-based. */
  readonly leaderboard: ReadonlyArray<PanelLeaderboardRow>;
  /** All nine title definitions with the current unlock flag. */
  readonly titles: ReadonlyArray<PanelTitleRow>;
  /** One summary per route for the route-map panel. */
  readonly tracks: ReadonlyArray<PanelTrackSummary>;
  readonly tidepost: {
    readonly collected: number;
    readonly total: number;
    readonly collectedIds: ReadonlyArray<string>;
  };
}

/**
 * Minimal structural source the builder needs. `createChallengeModeManager()`
 * satisfies this shape directly (it exposes getLeaderboard/getBestScore/
 * getUnlockedTitles), so C can pass the existing mode manager without changes.
 */
export interface PanelLeaderboardSource {
  getLeaderboard(trackId?: TrackId, limit?: number): ReadonlyArray<{
    readonly trackId: TrackId;
    readonly modeId: string;
    readonly score: number;
    readonly lapTimeSec: number;
    readonly titleZh: string;
    readonly titleEn: string;
    readonly achievedAt: number;
  }>;
  getBestScore(trackId: TrackId, modeId?: string): number;
  getUnlockedTitles(): ReadonlyArray<{ readonly id: string }>;
}

export interface PanelDataSources {
  readonly leaderboard: PanelLeaderboardSource | LeaderboardStore;
  readonly collection: CollectionStore;
}

function bestLapFromRows(
  rows: ReadonlyArray<{ readonly trackId: TrackId; readonly lapTimeSec: number }>,
  trackId: TrackId,
): number | null {
  let best = Infinity;
  for (const row of rows) {
    if (row.trackId === trackId && row.lapTimeSec > 0 && row.lapTimeSec < best) {
      best = row.lapTimeSec;
    }
  }
  return Number.isFinite(best) ? Math.round(best * 100) / 100 : null;
}

/**
 * Assembles the immutable snapshot consumed by the three spatial panels.
 * Pure with respect to the stores (only reads); `now` is injectable for tests.
 */
export function buildSpatialPanelData(
  locale: Locale,
  sources: PanelDataSources,
  now: number = Date.now(),
): SpatialPanelData {
  const { leaderboard: leaderboardSource, collection } = sources;

  const allRows = leaderboardSource.getLeaderboard(undefined, 50);
  const leaderboard: PanelLeaderboardRow[] = allRows.map((entry, index) => ({
    rank: index + 1,
    trackId: entry.trackId,
    modeId: entry.modeId,
    score: entry.score,
    lapTimeSec: entry.lapTimeSec,
    titleZh: entry.titleZh,
    titleEn: entry.titleEn,
    achievedAt: entry.achievedAt,
  }));

  const unlockedIds = new Set(
    leaderboardSource.getUnlockedTitles().map((title) => title.id),
  );
  const titles: PanelTitleRow[] = TITLE_DEFINITIONS.map((def) => ({
    id: def.id,
    zh: def.zh,
    en: def.en,
    tier: def.tier,
    unlocked: unlockedIds.has(def.id),
  }));

  const tidepostProgress = collection.getTidepostProgress();
  const tracks: PanelTrackSummary[] = TRACK_IDS.map((id) => ({
    id,
    // Both localized names are kept so a panel can switch language without rebuild.
    nameZh: getDictionary('zh-CN').trackNames[id],
    nameEn: getDictionary('en-US').trackNames[id],
    bestScore: leaderboardSource.getBestScore(id),
    bestLapTimeSec: bestLapFromRows(allRows, id),
    postmarksCollected: id === tidepostProgress.trackId ? tidepostProgress.collected : 0,
    postmarksTotal: id === tidepostProgress.trackId ? tidepostProgress.total : 0,
  }));

  return {
    locale,
    generatedAt: now,
    leaderboard,
    titles,
    tracks,
    tidepost: {
      collected: tidepostProgress.collected,
      total: tidepostProgress.total,
      collectedIds: [...tidepostProgress.collectedIds],
    },
  };
}
