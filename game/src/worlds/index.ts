import type { WorldTrackPlugin } from '../core/worldTypes.ts';
import { resolveTrackId } from '../core/trackIds.ts';
import { arcaneCastleWorld } from './arcaneCastle.ts';
import { rainlineCityWorld } from './rainlineCity.ts';
import { tidepostWorld } from './tidepost.ts';

export { arcaneCastleWorld, rainlineCityWorld, tidepostWorld };

export const WORLDS: ReadonlyArray<WorldTrackPlugin> = [
  rainlineCityWorld,
  arcaneCastleWorld,
  tidepostWorld,
];

/**
 * Resolve a raw track id (deep link, intent extra, saved run or UI selection)
 * to the registered world plugin.
 *
 * T04 integration closure (docs/iterate/contracts/B-T04.md, D-T04.md): the
 * single alias table lives in `game/src/core/trackIds.ts`
 * (`LEGACY_TRACK_ID_ALIASES` + tolerant normalization); this registry no
 * longer keeps a second synonym table. Unknown / empty ids fall back to
 * Rainline City, preserving the Android shell's historical default.
 */
export function getWorldById(id: string): WorldTrackPlugin {
  const canonical = resolveTrackId(id) ?? 'rainlineCity';
  return WORLDS.find((world) => world.id === canonical) ?? rainlineCityWorld;
}

/** Type guard for ids the registry can resolve (canonical ids + permanent legacy aliases). */
export function isKnownWorldId(value: unknown): boolean {
  return resolveTrackId(value) !== null;
}
