import { describe, expect, it } from 'vitest';
import {
  CollectionStore,
  TIDEPOST_POSTMARK_IDS,
  TIDEPOST_TRACK_ID,
} from '../modes/collection.ts';
import { MemoryStorage, type StorageLike } from '../modes/leaderboard.ts';

function makeStorage(initial?: Record<string, string>): StorageLike {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem: (key) => (map.has(key) ? (map.get(key) ?? null) : null),
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe('CollectionStore — lifetime Tidepost postmark collection', () => {
  it('records postmarks idempotently and keeps the first collectedAt', () => {
    const store = new CollectionStore(new MemoryStorage(), () => 1000);
    const first = store.recordPostmark(TIDEPOST_TRACK_ID, 'harbor', 1000);
    expect(first.isNew).toBe(true);
    expect(first.postmark.collectedAt).toBe(1000);

    const second = store.recordPostmark(TIDEPOST_TRACK_ID, 'harbor', 5000);
    expect(second.isNew).toBe(false);
    expect(second.postmark.collectedAt).toBe(1000);

    expect(store.hasPostmark('tidepost', 'harbor')).toBe(true);
    expect(store.hasPostmark('tidepost', 'grotto')).toBe(false);
    expect(store.getPostmarks('tidepost')).toHaveLength(1);
  });

  it('reports Tidepost progress in stable board order', () => {
    const store = new CollectionStore(new MemoryStorage());
    expect(store.getTidepostProgress()).toMatchObject({
      trackId: 'tidepost',
      total: 3,
      collected: 0,
      ids: TIDEPOST_POSTMARK_IDS,
      collectedIds: [],
    });

    store.recordPostmark('tidepost', 'grotto', 10);
    store.recordPostmark('tidepost', 'harbor', 20);
    const progress = store.getTidepostProgress();
    expect(progress.collected).toBe(2);
    // Order follows TIDEPOST_STAMPS (harbor, strait, grotto), not collection time.
    expect(progress.collectedIds).toEqual(['harbor', 'grotto']);
  });

  it('persists state across store instances and counts exports', () => {
    const storage = new MemoryStorage();
    const first = new CollectionStore(storage, () => 1234);
    first.recordPostmark('tidepost', 'strait');
    first.recordPostcardExport();
    first.recordPostcardExport();
    first.recordPhotoExport();

    const second = new CollectionStore(storage, () => 9999);
    expect(second.hasPostmark('tidepost', 'strait')).toBe(true);
    expect(second.getTidepostProgress().collectedIds).toEqual(['strait']);
    expect(second.getExportCounts()).toEqual({ postcards: 2, photos: 1 });

    second.recordPostcardExport();
    const third = new CollectionStore(storage);
    expect(third.getExportCounts()).toEqual({ postcards: 3, photos: 1 });
  });

  it('records delivery runs newest-first and caps history at 20', () => {
    const store = new CollectionStore(new MemoryStorage(), () => 0);
    for (let i = 0; i < 25; i += 1) {
      store.recordDelivery(
        { trackId: 'tidepost', postmarks: i % 3, totalPostmarks: 3, seconds: 60 + i, handedOff: i % 2 === 0 },
        i * 1000,
      );
    }
    const deliveries = store.getDeliveries();
    expect(deliveries).toHaveLength(20);
    expect(deliveries[0].achievedAt).toBe(24_000);
    expect(deliveries[19].achievedAt).toBe(5_000);
  });

  it('survives corrupted JSON and malformed rows without throwing', () => {
    const badJson = makeStorage({ neon_coaster_xr_collection_v1: '{not json' });
    expect(() => new CollectionStore(badJson)).not.toThrow();
    const recovered = new CollectionStore(badJson);
    expect(recovered.getPostmarks()).toEqual([]);

    const malformed = makeStorage({
      neon_coaster_xr_collection_v1: JSON.stringify({
        version: 1,
        postmarks: [
          null,
          { trackId: '', stampId: 'harbor' },
          { trackId: 'tidepost', stampId: 'strait', collectedAt: 'nope' },
          { trackId: 'tidepost', stampId: 'grotto', collectedAt: 42 },
        ],
        deliveries: 'nope',
        postcardExports: -5,
        photoExports: 'x',
      }),
    });
    const store = new CollectionStore(malformed);
    // Rows with valid track/stamp ids survive; a bad timestamp sanitizes to 0.
    expect(store.getPostmarks()).toEqual([
      { trackId: 'tidepost', stampId: 'strait', collectedAt: 0 },
      { trackId: 'tidepost', stampId: 'grotto', collectedAt: 42 },
    ]);
    expect(store.getExportCounts()).toEqual({ postcards: 0, photos: 0 });
  });

  it('clear wipes collection and persists the empty state', () => {
    const storage = new MemoryStorage();
    const store = new CollectionStore(storage);
    store.recordPostmark('tidepost', 'harbor');
    store.recordPostcardExport();
    store.clear();
    expect(store.getPostmarks()).toEqual([]);
    expect(store.getExportCounts()).toEqual({ postcards: 0, photos: 0 });

    const reopened = new CollectionStore(storage);
    expect(reopened.getPostmarks()).toEqual([]);
    expect(reopened.getExportCounts()).toEqual({ postcards: 0, photos: 0 });
  });
});
