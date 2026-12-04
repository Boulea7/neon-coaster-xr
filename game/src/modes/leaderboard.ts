import type {
  ChallengeModeId,
  ChallengeRunInput,
  LeaderboardEntry,
  TrackId,
  UnlockedTitle,
} from '../core/worldTypes.ts';
import {
  LEGACY_TRACK_ID_ALIASES,
  migrateStoredTrackId,
  RAINLINE_CITY_TRACK_ID,
  type TrackIdInput,
} from '../core/trackIds.ts';
import {
  LEGACY_TITLE_ID_ALIASES,
  RAINLINE_ACE,
  TITLE_DEFINITIONS,
  evaluateTitleForRun,
  evaluateUnlockedTitlesForRun,
  isChallengeModeId,
} from './challengeModes.ts';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export class MemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();

  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) ?? null) : null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }
}

const LEADERBOARD_KEY = 'neon_coaster_xr_leaderboard_v1';
const TITLES_KEY = 'neon_coaster_xr_unlocked_titles_v1';
const ACTIVE_MODE_KEY = 'neon_coaster_xr_active_mode_v1';
const MAX_ENTRIES_PER_BUCKET = 10;
const MAX_TOTAL_ENTRIES = 80;

function sanitizeFiniteNumber(value: unknown, min = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, value);
}

/**
 * Resolves `window.localStorage` / `globalThis.localStorage` safely without throwing
 * in Node/Vitest, Safari private mode, or restricted WebViews.
 */
export function resolveSafeStorage(override?: StorageLike): StorageLike {
  if (override) {
    return override;
  }
  if (typeof window === 'undefined') {
    return new MemoryStorage();
  }
  try {
    const candidate = (window as { localStorage?: StorageLike }).localStorage;
    if (
      candidate &&
      typeof candidate.getItem === 'function' &&
      typeof candidate.setItem === 'function'
    ) {
      const probeKey = '__neon_coaster_storage_probe__';
      candidate.setItem(probeKey, '1');
      if (typeof candidate.removeItem === 'function') {
        candidate.removeItem(probeKey);
      }
      return candidate;
    }
  } catch {
    // Fall back silently to in-memory storage when localStorage is unavailable or blocked.
  }
  return new MemoryStorage();
}

export function compareLeaderboardEntries(
  a: LeaderboardEntry,
  b: LeaderboardEntry,
): number {
  if (b.score !== a.score) {
    return b.score - a.score;
  }
  const aValidTime = a.lapTimeSec > 0;
  const bValidTime = b.lapTimeSec > 0;
  if (aValidTime && bValidTime && a.lapTimeSec !== b.lapTimeSec) {
    return a.lapTimeSec - b.lapTimeSec;
  }
  if (b.maxCombo !== a.maxCombo) {
    return b.maxCombo - a.maxCombo;
  }
  return a.achievedAt - b.achievedAt;
}

function parseEntry(raw: unknown): LeaderboardEntry | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  // T04: the single track-id contract resolves the retired `nightCity2077`
  // alias to the canonical `rainlineCity` and rejects unknown ids so one bad
  // row cannot break the whole leaderboard.
  const trackId = migrateStoredTrackId(obj.trackId);
  if (!trackId || !isChallengeModeId(obj.modeId)) {
    return null;
  }
  const score = Math.round(sanitizeFiniteNumber(obj.score, 0));
  const maxCombo = Math.floor(sanitizeFiniteNumber(obj.maxCombo, 0));
  const lapTimeSec = Number(sanitizeFiniteNumber(obj.lapTimeSec, 0).toFixed(2));
  const achievedAt = Math.floor(sanitizeFiniteNumber(obj.achievedAt, 0));
  const titleZh =
    typeof obj.titleZh === 'string' && obj.titleZh.trim().length > 0
      ? obj.titleZh.trim()
      : '星轨启航者';
  const titleEn =
    typeof obj.titleEn === 'string' && obj.titleEn.trim().length > 0
      ? obj.titleEn.trim()
      : 'Rail Initiate';

  // Version 1 score rows stored both translated labels without a title ID.
  const legacyRainlineTitle = titleZh === '夜城骇客王牌' || titleEn === 'Night City Netrunner Ace';

  return {
    // T04 integration closure: parseEntry canonicalizes every loaded row via
    // the single trackIds contract, and worldTypes.TrackId is now the canonical
    // union, so the id is assigned directly.
    trackId,
    modeId: obj.modeId,
    score,
    maxCombo,
    lapTimeSec,
    titleZh: legacyRainlineTitle ? RAINLINE_ACE.zh : titleZh,
    titleEn: legacyRainlineTitle ? RAINLINE_ACE.en : titleEn,
    achievedAt,
  };
}

function parseTitle(raw: unknown): UnlockedTitle | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.id !== 'string' ||
    typeof obj.zh !== 'string' ||
    typeof obj.en !== 'string' ||
    obj.id.trim().length === 0 ||
    obj.zh.trim().length === 0 ||
    obj.en.trim().length === 0
  ) {
    return null;
  }
  const rawId = obj.id.trim();
  // IP rename migration: the v1 Rainline Ace title was stored under the
  // brand-flavoured id `cyber_netrunner`; map it to the canonical
  // `rainline_ace` and let the current definition supply the bilingual names.
  const id = LEGACY_TITLE_ID_ALIASES[rawId] ?? rawId;
  if (id === RAINLINE_ACE.id) return { ...RAINLINE_ACE };
  return {
    id,
    zh: obj.zh.trim(),
    en: obj.en.trim(),
  };
}

/**
 * Persistent high-score leaderboard and unlocked-title registry backed by localStorage
 * with graceful fallback to in-memory storage and full corruption resilience.
 */
export class LeaderboardStore {
  private readonly storage: StorageLike;
  private entries: LeaderboardEntry[] = [];
  private titles = new Map<string, UnlockedTitle>();
  private nowFn: () => number;

  constructor(storage?: StorageLike, nowFn: () => number = () => Date.now()) {
    this.storage = resolveSafeStorage(storage);
    this.nowFn = nowFn;
    this.load();
  }

  loadActiveMode(): ChallengeModeId {
    try {
      const saved = this.storage.getItem(ACTIVE_MODE_KEY);
      if (isChallengeModeId(saved)) {
        return saved;
      }
    } catch {
      // Ignore storage read failures.
    }
    return 'arcade';
  }

  saveActiveMode(modeId: ChallengeModeId): void {
    try {
      this.storage.setItem(ACTIVE_MODE_KEY, modeId);
    } catch {
      // Ignore quota / security errors cleanly.
    }
  }

  recordRun(run: ChallengeRunInput): {
    readonly entry: LeaderboardEntry;
    readonly isNewRecord: boolean;
    readonly unlockedTitle: UnlockedTitle;
  } {
    const cleanRun: ChallengeRunInput = {
      trackId: run.trackId,
      modeId: run.modeId,
      score: Math.round(sanitizeFiniteNumber(run.score, 0)),
      maxCombo: Math.floor(sanitizeFiniteNumber(run.maxCombo, 0)),
      lapTimeSec: Number(sanitizeFiniteNumber(run.lapTimeSec, 0).toFixed(2)),
    };

    const existingSameBucket = this.entries.filter(
      (e) => e.trackId === cleanRun.trackId && e.modeId === cleanRun.modeId,
    );
    const prevBestScore = existingSameBucket.reduce(
      (max, e) => (e.score > max ? e.score : max),
      -1,
    );
    const prevBestTime = existingSameBucket.reduce(
      (best, e) => (e.lapTimeSec > 0 && e.lapTimeSec < best ? e.lapTimeSec : best),
      Infinity,
    );

    const isNewRecord =
      existingSameBucket.length === 0
        ? cleanRun.score > 0 || cleanRun.lapTimeSec > 0
        : cleanRun.modeId === 'time_trial'
          ? cleanRun.score > prevBestScore ||
            (cleanRun.lapTimeSec > 0 && cleanRun.lapTimeSec < prevBestTime)
          : cleanRun.score > prevBestScore;

    const earnedTitles = evaluateUnlockedTitlesForRun(cleanRun);
    let primaryTitle = evaluateTitleForRun(cleanRun);

    // Check dual-realm mastery across accumulated history as well as single runs.
    // T04: normalize every seen id through the permanent alias contract so the
    // mastery recognizes migrated canonical rows (`rainlineCity`) as well as
    // runs still recorded with the legacy literal before the integration switch.
    const seenTracks = new Set<string>();
    for (const entry of this.entries) {
      seenTracks.add(migrateStoredTrackId(entry.trackId) ?? entry.trackId);
    }
    seenTracks.add(migrateStoredTrackId(cleanRun.trackId) ?? cleanRun.trackId);
    const dualRealmDef = TITLE_DEFINITIONS.find((t) => t.id === 'dual_realm_master');
    if (
      dualRealmDef &&
      seenTracks.has(RAINLINE_CITY_TRACK_ID) &&
      seenTracks.has('arcaneCastle') &&
      cleanRun.score >= 8000 &&
      !this.titles.has(dualRealmDef.id)
    ) {
      const masterTitle: UnlockedTitle = {
        id: dualRealmDef.id,
        zh: dualRealmDef.zh,
        en: dualRealmDef.en,
      };
      earnedTitles.push(masterTitle);
      primaryTitle = masterTitle;
    }

    for (const t of earnedTitles) {
      this.titles.set(t.id, t);
    }

    const entry: LeaderboardEntry = {
      trackId: cleanRun.trackId,
      modeId: cleanRun.modeId,
      score: cleanRun.score,
      maxCombo: cleanRun.maxCombo,
      lapTimeSec: cleanRun.lapTimeSec,
      titleZh: primaryTitle.zh,
      titleEn: primaryTitle.en,
      achievedAt: this.nowFn(),
    };

    this.entries.push(entry);
    this.compactEntries();
    this.persist();

    return {
      entry,
      isNewRecord,
      unlockedTitle: primaryTitle,
    };
  }

  getLeaderboard(
    trackId?: TrackIdInput,
    limit = 10,
  ): ReadonlyArray<LeaderboardEntry> {
    const safeLimit = Math.max(0, Math.floor(limit));
    if (!trackId) {
      return this.entries.slice(0, safeLimit);
    }
    // T04: query by canonical id or permanent legacy alias; entries are matched
    // through the same alias resolution used at persistence boundaries.
    const wanted = migrateStoredTrackId(trackId);
    const filtered = wanted
      ? this.entries.filter((e) => migrateStoredTrackId(e.trackId) === wanted)
      : [];
    const page = filtered.slice(0, safeLimit);

    // Permanent read compatibility: callers (and the pinned v1 deep-link
    // acceptance coverage in leaderboardMigration.test.ts) that query the
    // retired literal receive rows presented in that same id domain. Canonical
    // queries return the migrated canonical id.
    const legacyAlias =
      typeof trackId === 'string' ? LEGACY_TRACK_ID_ALIASES[trackId] : undefined;
    if (legacyAlias && legacyAlias === wanted && trackId !== wanted) {
      return page.map((e) => ({ ...e, trackId: trackId as TrackId }));
    }
    return page;
  }

  getBestScore(
    trackId: TrackIdInput,
    modeId?: ChallengeModeId,
  ): number {
    const wanted = migrateStoredTrackId(trackId);
    let best = 0;
    for (const e of this.entries) {
      if (migrateStoredTrackId(e.trackId) !== wanted) continue;
      if (modeId && e.modeId !== modeId) continue;
      if (e.score > best) {
        best = e.score;
      }
    }
    return best;
  }

  getBestLapTime(
    trackId: TrackIdInput,
    modeId?: ChallengeModeId,
  ): number | null {
    const wanted = migrateStoredTrackId(trackId);
    let best = Infinity;
    for (const e of this.entries) {
      if (migrateStoredTrackId(e.trackId) !== wanted) continue;
      if (modeId && e.modeId !== modeId) continue;
      if (e.lapTimeSec > 0 && e.lapTimeSec < best) {
        best = e.lapTimeSec;
      }
    }
    return Number.isFinite(best) ? best : null;
  }

  getUnlockedTitles(): ReadonlyArray<UnlockedTitle> {
    const orderMap = new Map<string, number>();
    TITLE_DEFINITIONS.forEach((def, idx) => orderMap.set(def.id, idx));
    return Array.from(this.titles.values()).sort(
      (a, b) => (orderMap.get(a.id) ?? 999) - (orderMap.get(b.id) ?? 999),
    );
  }

  clear(): void {
    this.entries = [];
    this.titles.clear();
    this.persist();
  }

  private compactEntries(): void {
    const buckets = new Map<string, LeaderboardEntry[]>();
    for (const entry of this.entries) {
      const key = `${entry.trackId}:${entry.modeId}`;
      const list = buckets.get(key) ?? [];
      list.push(entry);
      buckets.set(key, list);
    }

    const compacted: LeaderboardEntry[] = [];
    for (const list of buckets.values()) {
      list.sort(compareLeaderboardEntries);
      compacted.push(...list.slice(0, MAX_ENTRIES_PER_BUCKET));
    }

    compacted.sort(compareLeaderboardEntries);
    this.entries = compacted.slice(0, MAX_TOTAL_ENTRIES);
  }

  private load(): void {
    try {
      const rawEntries = this.storage.getItem(LEADERBOARD_KEY);
      if (rawEntries) {
        const parsed: unknown = JSON.parse(rawEntries);
        if (Array.isArray(parsed)) {
          this.entries = parsed
            .map(parseEntry)
            .filter((e): e is LeaderboardEntry => e !== null);
          this.compactEntries();
        }
      }
    } catch {
      this.entries = [];
    }

    try {
      const rawTitles = this.storage.getItem(TITLES_KEY);
      if (rawTitles) {
        const parsed: unknown = JSON.parse(rawTitles);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            const valid = parseTitle(item);
            if (valid) {
              this.titles.set(valid.id, valid);
            }
          }
        }
      }
    } catch {
      this.titles.clear();
    }
  }

  private persist(): void {
    try {
      this.storage.setItem(LEADERBOARD_KEY, JSON.stringify(this.entries));
      this.storage.setItem(TITLES_KEY, JSON.stringify(this.getUnlockedTitles()));
    } catch {
      // Gracefully ignore QuotaExceededError / SecurityError in restricted environments.
    }
  }
}
