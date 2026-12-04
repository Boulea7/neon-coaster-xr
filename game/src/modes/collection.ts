import { MemoryStorage, resolveSafeStorage, type StorageLike } from './leaderboard.ts';

/**
 * Persistent collection state owned by partition E (modes/social-collection data).
 *
 * The ride engine reports per-run postmark hits through `EngineUiSnapshot.postmarks`
 * (in-memory, reset every lap). This store keeps the *lifetime* collection that the
 * postcard export (features/collect/postcardExport.ts) and the C-zone spatial panel
 * data contract (modes/panelData.ts) read. Wiring the engine events into
 * `recordPostmark` is a C-zone seam (see docs/iterate/contracts/E-T23.md).
 */

export const COLLECTION_KEY = 'neon_coaster_xr_collection_v1';

/**
 * Stable stamp ids of the three Tidepost Run postmark boards.
 * Mirrors `TIDEPOST_STAMPS` in game/src/worlds/tidepostRoute.ts (partition D);
 * the ids are the persistence contract and must not be renamed casually.
 */
export const TIDEPOST_POSTMARK_IDS = ['harbor', 'strait', 'grotto'] as const;
export type TidepostPostmarkId = (typeof TIDEPOST_POSTMARK_IDS)[number];

export const TIDEPOST_TRACK_ID = 'tidepost';
export const TIDEPOST_TOTAL_POSTMARKS = TIDEPOST_POSTMARK_IDS.length;

const MAX_DELIVERY_RECORDS = 20;

export interface CollectedPostmark {
  /** Track id slug, e.g. `tidepost` (or the T04 canonical `rainlineCity` for city stamps). */
  readonly trackId: string;
  /** Stable stamp/section id, e.g. `harbor` | `strait` | `grotto`. */
  readonly stampId: string;
  /** Epoch milliseconds when the stamp was first collected. */
  readonly collectedAt: number;
}

export interface DeliveryRecord {
  readonly trackId: string;
  readonly postmarks: number;
  readonly totalPostmarks: number;
  /** Lap elapsed seconds at the dock hand-off. */
  readonly seconds: number;
  readonly handedOff: boolean;
  readonly achievedAt: number;
}

export interface CollectionSnapshot {
  readonly postmarks: ReadonlyArray<CollectedPostmark>;
  readonly deliveries: ReadonlyArray<DeliveryRecord>;
  readonly postcardExports: number;
  readonly photoExports: number;
}

interface PersistedCollection {
  readonly version: 1;
  readonly postmarks: CollectedPostmark[];
  readonly deliveries: DeliveryRecord[];
  readonly postcardExports: number;
  readonly photoExports: number;
}

function sanitizeCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.floor(value));
}

function sanitizeTimestamp(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}

function parsePostmark(raw: unknown): CollectedPostmark | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.trackId !== 'string' ||
    obj.trackId.trim().length === 0 ||
    typeof obj.stampId !== 'string' ||
    obj.stampId.trim().length === 0
  ) {
    return null;
  }
  return {
    trackId: obj.trackId.trim(),
    stampId: obj.stampId.trim(),
    collectedAt: sanitizeTimestamp(obj.collectedAt),
  };
}

function parseDelivery(raw: unknown): DeliveryRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.trackId !== 'string' || obj.trackId.trim().length === 0) return null;
  return {
    trackId: obj.trackId.trim(),
    postmarks: sanitizeCount(obj.postmarks),
    totalPostmarks: sanitizeCount(obj.totalPostmarks) || TIDEPOST_TOTAL_POSTMARKS,
    seconds:
      typeof obj.seconds === 'number' && Number.isFinite(obj.seconds) && obj.seconds >= 0
        ? Math.round(obj.seconds * 100) / 100
        : 0,
    handedOff: obj.handedOff === true,
    achievedAt: sanitizeTimestamp(obj.achievedAt),
  };
}

/**
 * Lifetime collection registry with the same storage/corruption resilience as
 * `LeaderboardStore`: safe storage resolution, JSON parse guards, and silent
 * in-memory fallback when localStorage is unavailable.
 */
export class CollectionStore {
  private readonly storage: StorageLike;
  private readonly nowFn: () => number;
  private postmarks: CollectedPostmark[] = [];
  private deliveries: DeliveryRecord[] = [];
  private postcardExports = 0;
  private photoExports = 0;

  constructor(storage?: StorageLike, nowFn: () => number = () => Date.now()) {
    this.storage = resolveSafeStorage(storage);
    this.nowFn = nowFn;
    this.load();
  }

  /**
   * Records a postmark collection. Idempotent: collecting the same
   * track/stamp pair again keeps the original `collectedAt` and reports
   * `isNew: false`.
   */
  recordPostmark(trackId: string, stampId: string, now?: number): {
    readonly postmark: CollectedPostmark;
    readonly isNew: boolean;
  } {
    const cleanTrack = trackId.trim();
    const cleanStamp = stampId.trim();
    const existing = this.postmarks.find(
      (p) => p.trackId === cleanTrack && p.stampId === cleanStamp,
    );
    if (existing) {
      return { postmark: existing, isNew: false };
    }
    const postmark: CollectedPostmark = {
      trackId: cleanTrack,
      stampId: cleanStamp,
      collectedAt: typeof now === 'number' ? Math.floor(now) : this.nowFn(),
    };
    this.postmarks.push(postmark);
    this.persist();
    return { postmark, isNew: true };
  }

  hasPostmark(trackId: string, stampId: string): boolean {
    return this.postmarks.some(
      (p) => p.trackId === trackId.trim() && p.stampId === stampId.trim(),
    );
  }

  getPostmarks(trackId?: string): ReadonlyArray<CollectedPostmark> {
    const wanted = trackId?.trim();
    const list = wanted ? this.postmarks.filter((p) => p.trackId === wanted) : this.postmarks;
    return [...list].sort((a, b) => a.collectedAt - b.collectedAt);
  }

  /** Tidepost three-stamp progress in stable board order. */
  getTidepostProgress(): {
    readonly trackId: string;
    readonly total: number;
    readonly collected: number;
    readonly ids: ReadonlyArray<TidepostPostmarkId>;
    readonly collectedIds: ReadonlyArray<TidepostPostmarkId>;
  } {
    const collectedIds = TIDEPOST_POSTMARK_IDS.filter((id) =>
      this.hasPostmark(TIDEPOST_TRACK_ID, id),
    );
    return {
      trackId: TIDEPOST_TRACK_ID,
      total: TIDEPOST_TOTAL_POSTMARKS,
      collected: collectedIds.length,
      ids: TIDEPOST_POSTMARK_IDS,
      collectedIds,
    };
  }

  recordDelivery(record: Omit<DeliveryRecord, 'achievedAt'>, now?: number): DeliveryRecord {
    const delivery: DeliveryRecord = {
      ...record,
      trackId: record.trackId.trim(),
      achievedAt: typeof now === 'number' ? Math.floor(now) : this.nowFn(),
    };
    this.deliveries.push(delivery);
    if (this.deliveries.length > MAX_DELIVERY_RECORDS) {
      this.deliveries = this.deliveries.slice(-MAX_DELIVERY_RECORDS);
    }
    this.persist();
    return delivery;
  }

  getDeliveries(): ReadonlyArray<DeliveryRecord> {
    return [...this.deliveries].sort((a, b) => b.achievedAt - a.achievedAt);
  }

  recordPostcardExport(): void {
    this.postcardExports += 1;
    this.persist();
  }

  recordPhotoExport(): void {
    this.photoExports += 1;
    this.persist();
  }

  getExportCounts(): { readonly postcards: number; readonly photos: number } {
    return { postcards: this.postcardExports, photos: this.photoExports };
  }

  snapshot(): CollectionSnapshot {
    return {
      postmarks: this.getPostmarks(),
      deliveries: this.getDeliveries(),
      postcardExports: this.postcardExports,
      photoExports: this.photoExports,
    };
  }

  clear(): void {
    this.postmarks = [];
    this.deliveries = [];
    this.postcardExports = 0;
    this.photoExports = 0;
    this.persist();
  }

  private load(): void {
    let parsed: unknown;
    try {
      const raw = this.storage.getItem(COLLECTION_KEY);
      if (!raw) return;
      parsed = JSON.parse(raw);
    } catch {
      this.resetState();
      return;
    }
    if (!parsed || typeof parsed !== 'object') {
      this.resetState();
      return;
    }
    const obj = parsed as Partial<PersistedCollection>;
    if (Array.isArray(obj.postmarks)) {
      this.postmarks = obj.postmarks
        .map(parsePostmark)
        .filter((p): p is CollectedPostmark => p !== null);
    }
    if (Array.isArray(obj.deliveries)) {
      this.deliveries = obj.deliveries
        .map(parseDelivery)
        .filter((d): d is DeliveryRecord => d !== null)
        .slice(-MAX_DELIVERY_RECORDS);
    }
    this.postcardExports = sanitizeCount(obj.postcardExports);
    this.photoExports = sanitizeCount(obj.photoExports);
  }

  private resetState(): void {
    this.postmarks = [];
    this.deliveries = [];
    this.postcardExports = 0;
    this.photoExports = 0;
  }

  private persist(): void {
    const payload: PersistedCollection = {
      version: 1,
      postmarks: this.postmarks,
      deliveries: this.deliveries,
      postcardExports: this.postcardExports,
      photoExports: this.photoExports,
    };
    try {
      this.storage.setItem(COLLECTION_KEY, JSON.stringify(payload));
    } catch {
      // Gracefully ignore QuotaExceededError / SecurityError in restricted environments.
    }
  }
}

/** Convenience factory mirroring the modes manager style. */
export function createCollectionStore(
  storage?: StorageLike,
  nowFn?: () => number,
): CollectionStore {
  return new CollectionStore(storage ?? new MemoryStorage(), nowFn);
}
