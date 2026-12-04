/**
 * Canonical track identifiers and permanent legacy-id compatibility.
 *
 * T04 (brand / IP 收口): the first route shipped under the internal id
 * `nightCity2077`; its public name is now Rainline City / 雨线城 and its
 * canonical id is `rainlineCity`. The retired literal stays resolvable
 * forever so old deep links (`neoncoaster://ride?track=nightCity2077`),
 * Android intent extras, the PICO browser handoff URL and v1 localStorage
 * leaderboard rows keep opening the same route.
 *
 * This module is the single source of truth for track ids shared by the web
 * game, the Android shell bridge and persisted saves. Other zones consume it
 * through `resolveTrackId` instead of comparing raw literals.
 */

/** Canonical id of the Rainline City route (formerly internal `nightCity2077`). */
export const RAINLINE_CITY_TRACK_ID = 'rainlineCity' as const;
/** Canonical id of the Arcane Castle Express route (unchanged). */
export const ARCANE_CASTLE_TRACK_ID = 'arcaneCastle' as const;
/** Canonical id of the Tidepost Run route (unchanged). */
export const TIDEPOST_TRACK_ID = 'tidepost' as const;

/** Canonical ids in station selection / keyboard order. */
export const CANONICAL_TRACK_IDS = [
  RAINLINE_CITY_TRACK_ID,
  ARCANE_CASTLE_TRACK_ID,
  TIDEPOST_TRACK_ID,
] as const;

export type CanonicalTrackId = (typeof CANONICAL_TRACK_IDS)[number];

/**
 * Retired internal id of the Rainline City route.
 *
 * This string literal is allowed to appear in version-controlled source ONLY
 * inside this compatibility table (and its dedicated tests). Every other
 * site must reference this constant or go through `resolveTrackId`.
 */
export const LEGACY_RAINLINE_CITY_TRACK_ID = 'nightCity2077' as const;

/** Permanent alias table: legacy id -> canonical id. Never remove an entry. */
export const LEGACY_TRACK_ID_ALIASES: Readonly<Record<string, CanonicalTrackId>> = {
  [LEGACY_RAINLINE_CITY_TRACK_ID]: RAINLINE_CITY_TRACK_ID,
};

export type LegacyTrackId = keyof typeof LEGACY_TRACK_ID_ALIASES;

/** Any id literal accepted at an input / persistence boundary. */
export type TrackIdInput = CanonicalTrackId | LegacyTrackId;

/**
 * Tolerant normalization for hand-built or platform-generated links:
 * trims and lower-cases, then strips every non-alphanumeric character, so
 * `NightCity-2077`, `night_city_2077` and `nightcity2077` all resolve.
 */
export function normalizeTrackIdKey(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
}

const NORMALIZED_CANONICAL = new Map<string, CanonicalTrackId>(
  CANONICAL_TRACK_IDS.map((id) => [normalizeTrackIdKey(id), id]),
);

const NORMALIZED_LEGACY = new Map<string, CanonicalTrackId>(
  Object.entries(LEGACY_TRACK_ID_ALIASES).map(([alias, canonical]) => [
    normalizeTrackIdKey(alias),
    canonical,
  ]),
);

/**
 * Resolve an arbitrary track id value (query parameter, intent extra, stored
 * leaderboard row, JS bridge argument) to the canonical id.
 *
 * Returns `null` for unknown / empty / non-string values so callers can fall
 * back to the default route instead of throwing or mounting `undefined`.
 */
export function resolveTrackId(input: unknown): CanonicalTrackId | null {
  if (typeof input !== 'string') return null;
  const raw = input.trim();
  if (raw.length === 0) return null;

  // Exact canonical match (camelCase ids are case-sensitive).
  if ((CANONICAL_TRACK_IDS as readonly string[]).includes(raw)) {
    return raw as CanonicalTrackId;
  }

  // Exact legacy alias match.
  const exactAlias = LEGACY_TRACK_ID_ALIASES[raw];
  if (exactAlias) return exactAlias;

  // Tolerant normalized match for variant spellings in old links.
  const key = normalizeTrackIdKey(raw);
  return NORMALIZED_CANONICAL.get(key) ?? NORMALIZED_LEGACY.get(key) ?? null;
}

/** Type guard for canonical ids only. */
export function isCanonicalTrackId(value: unknown): value is CanonicalTrackId {
  return (
    typeof value === 'string' &&
    (CANONICAL_TRACK_IDS as readonly string[]).includes(value)
  );
}

/** Type guard accepting canonical ids and permanent legacy aliases. */
export function isTrackIdInput(value: unknown): value is TrackIdInput {
  return resolveTrackId(value) !== null;
}

/**
 * Parse the `track` query parameter from a `window.location.search` string,
 * a raw query string (`track=...` or `?track=...`) or a `URLSearchParams`.
 */
export function parseTrackParam(
  search: string | URLSearchParams | null | undefined,
): CanonicalTrackId | null {
  if (!search) return null;
  const params =
    typeof search === 'string'
      ? new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
      : search;
  return resolveTrackId(params.get('track'));
}

/**
 * Migrate a persisted leaderboard row's track id to canonical form.
 * Known legacy aliases are rewritten; unknown ids yield `null` so the caller
 * can drop or quarantine the row instead of breaking the whole leaderboard.
 */
export function migrateStoredTrackId(input: unknown): CanonicalTrackId | null {
  return resolveTrackId(input);
}
