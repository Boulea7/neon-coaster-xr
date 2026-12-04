import { describe, expect, it } from 'vitest';
import { getWorldById } from '../worlds/index.ts';
import {
  ARCANE_CASTLE_TRACK_ID,
  CANONICAL_TRACK_IDS,
  LEGACY_RAINLINE_CITY_TRACK_ID,
  LEGACY_TRACK_ID_ALIASES,
  RAINLINE_CITY_TRACK_ID,
  TIDEPOST_TRACK_ID,
  isCanonicalTrackId,
  isTrackIdInput,
  migrateStoredTrackId,
  normalizeTrackIdKey,
  parseTrackParam,
  resolveTrackId,
} from '../core/trackIds.ts';

describe('T04 track id canonical contract', () => {
  it('defines exactly three canonical routes with rainlineCity first', () => {
    expect([...CANONICAL_TRACK_IDS]).toEqual([
      'rainlineCity',
      'arcaneCastle',
      'tidepost',
    ]);
    expect(RAINLINE_CITY_TRACK_ID).toBe('rainlineCity');
    expect(ARCANE_CASTLE_TRACK_ID).toBe('arcaneCastle');
    expect(TIDEPOST_TRACK_ID).toBe('tidepost');
  });

  it('resolves the retired nightCity2077 id to rainlineCity through the alias table', () => {
    expect(LEGACY_RAINLINE_CITY_TRACK_ID).toBe('nightCity2077');
    expect(LEGACY_TRACK_ID_ALIASES[LEGACY_RAINLINE_CITY_TRACK_ID]).toBe(
      RAINLINE_CITY_TRACK_ID,
    );
    expect(resolveTrackId('nightCity2077')).toBe('rainlineCity');
  });

  it('accepts every canonical id unchanged', () => {
    for (const id of CANONICAL_TRACK_IDS) {
      expect(resolveTrackId(id)).toBe(id);
    }
  });

  it('tolerates case and separator variants of the legacy id', () => {
    const variants = [
      'NightCity2077',
      'NIGHTCITY2077',
      'night-city-2077',
      'night_city_2077',
      'nightcity2077',
      '  nightCity2077  ',
    ];
    for (const variant of variants) {
      expect(resolveTrackId(variant), variant).toBe(RAINLINE_CITY_TRACK_ID);
    }
  });

  it('returns null for unknown, empty and non-string inputs', () => {
    expect(resolveTrackId('')).toBeNull();
    expect(resolveTrackId('   ')).toBeNull();
    // A partial brand spelling is intentionally not an alias.
    expect(resolveTrackId('nightCity')).toBeNull();
    expect(resolveTrackId('cyberpunk')).toBeNull();
    expect(resolveTrackId('rainline')).toBeNull();
    expect(resolveTrackId(null)).toBeNull();
    expect(resolveTrackId(undefined)).toBeNull();
    expect(resolveTrackId(42)).toBeNull();
    expect(resolveTrackId({ track: 'nightCity2077' })).toBeNull();
    expect(resolveTrackId(['nightCity2077'])).toBeNull();
  });

  it('parses the track parameter from location search, raw query and URLSearchParams', () => {
    expect(parseTrackParam('?track=nightCity2077&lang=en-US')).toBe(
      RAINLINE_CITY_TRACK_ID,
    );
    expect(parseTrackParam('?track=rainlineCity')).toBe(RAINLINE_CITY_TRACK_ID);
    expect(parseTrackParam('track=arcaneCastle')).toBe(ARCANE_CASTLE_TRACK_ID);
    expect(parseTrackParam(new URLSearchParams('track=tidepost'))).toBe(
      TIDEPOST_TRACK_ID,
    );
    expect(parseTrackParam('?lang=zh-CN')).toBeNull();
    expect(parseTrackParam('')).toBeNull();
    expect(parseTrackParam(null)).toBeNull();
    expect(parseTrackParam(undefined)).toBeNull();
  });

  it('distinguishes canonical guards from the full accepted-input guard', () => {
    expect(isCanonicalTrackId('rainlineCity')).toBe(true);
    expect(isCanonicalTrackId('arcaneCastle')).toBe(true);
    expect(isCanonicalTrackId('nightCity2077')).toBe(false);
    expect(isCanonicalTrackId(null)).toBe(false);

    expect(isTrackIdInput('nightCity2077')).toBe(true);
    expect(isTrackIdInput('rainlineCity')).toBe(true);
    expect(isTrackIdInput('arcaneCastle')).toBe(true);
    expect(isTrackIdInput('not-a-track')).toBe(false);
  });

  it('migrates persisted ids to canonical form and rejects unknown stored rows', () => {
    expect(migrateStoredTrackId('nightCity2077')).toBe(RAINLINE_CITY_TRACK_ID);
    expect(migrateStoredTrackId('arcaneCastle')).toBe(ARCANE_CASTLE_TRACK_ID);
    expect(migrateStoredTrackId('tidepost')).toBe(TIDEPOST_TRACK_ID);
    expect(migrateStoredTrackId('legacyUnknown')).toBeNull();
    expect(migrateStoredTrackId(null)).toBeNull();
  });

  it('normalizes keys deterministically for tolerant matching', () => {
    expect(normalizeTrackIdKey('Night-City_2077')).toBe('nightcity2077');
    expect(normalizeTrackIdKey('  Rainline City ')).toBe('rainlinecity');
  });

  it('maps both old and new city ids to the Rainline City world plugin', () => {
    // In the staged B branch the D-zone rename has not merged yet, so the
    // worlds index still types its argument as the legacy id union and the
    // canonical id resolves through its fallback. After the D seam the
    // argument type becomes CanonicalTrackId and the cast stays valid.
    const worldFor = (id: string) =>
      getWorldById(id as Parameters<typeof getWorldById>[0]);
    const legacyWorld = worldFor(resolveTrackId('nightCity2077')!);
    const canonicalWorld = worldFor(resolveTrackId('rainlineCity')!);

    expect(legacyWorld.name).toEqual({ zh: '雨线城', en: 'Rainline City' });
    expect(canonicalWorld.name).toEqual({ zh: '雨线城', en: 'Rainline City' });
    expect(legacyWorld.theme).toBe('cyberpunk');
    expect(canonicalWorld.theme).toBe('cyberpunk');
  });
});
