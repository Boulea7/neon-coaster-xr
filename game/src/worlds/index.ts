import type { TrackId, WorldTrackPlugin } from '../core/worldTypes.ts';
import { arcaneCastleWorld } from './arcaneCastle.ts';
import { nightCity2077World } from './nightCity2077.ts';
import { tidepostWorld } from './tidepost.ts';

export { arcaneCastleWorld, nightCity2077World, tidepostWorld };

export const WORLDS: ReadonlyArray<WorldTrackPlugin> = [
  nightCity2077World,
  arcaneCastleWorld,
  tidepostWorld,
];

export function getWorldById(id: TrackId): WorldTrackPlugin {
  return WORLDS.find((world) => world.id === id) ?? nightCity2077World;
}
