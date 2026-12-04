import type { TrackId, WorldTrackPlugin } from '../core/worldTypes.ts';
import { arcaneCastleWorld } from './arcaneCastle.ts';
import { rainlineCityWorld } from './rainlineCity.ts';
import { tidepostWorld } from './tidepost.ts';

export { arcaneCastleWorld, rainlineCityWorld, tidepostWorld };
/**
 * T04 legacy import alias. Cross-zone callers and tests on the pre-T04
 * contract still import `nightCity2077World`; it is the same Rainline City
 * plugin. Remove once B/C/E have migrated their literals (contract D-T04).
 */
export const nightCity2077World = rainlineCityWorld;

export const WORLDS: ReadonlyArray<WorldTrackPlugin> = [
  rainlineCityWorld,
  arcaneCastleWorld,
  tidepostWorld,
];

/**
 * T04 track-id contract (D seam, see docs/iterate/contracts/D-T04.md):
 * the canonical Rainline City id is `rainlineCity`; the retired internal id
 * `nightCity2077` survives ONLY as a legacy alias so old deep links
 * (`neoncoaster://ride?track=nightCity2077`) and old saved runs still board
 * the same world. B owns the canonical resolver in `game/src/core/trackIds.ts`
 * (`resolveTrackId`); this table mirrors that mapping for the world registry
 * and must stay byte-for-byte in sync with it.
 */
export const LEGACY_TRACK_ID_ALIASES: Readonly<Record<string, string>> = {
  nightCity2077: 'rainlineCity',
};

/** Resolve a raw track id (deep link / save / UI) to the canonical world id. */
export function resolveWorldTrackId(raw: string): string {
  return LEGACY_TRACK_ID_ALIASES[raw] ?? raw;
}

export function getWorldById(id: string): WorldTrackPlugin {
  const canonical = resolveWorldTrackId(id);
  return WORLDS.find((world) => world.id === canonical) ?? rainlineCityWorld;
}

/** Type guard for the ids the registry currently serves (canonical + legacy). */
export function isKnownWorldId(value: unknown): value is TrackId | 'rainlineCity' {
  if (typeof value !== 'string') return false;
  return (
    value in LEGACY_TRACK_ID_ALIASES ||
    WORLDS.some((world) => world.id === value)
  );
}
