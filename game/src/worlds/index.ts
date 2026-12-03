import type { TrackId, WorldTrackPlugin } from '../core/worldTypes.ts';
import { arcaneCastleWorld } from './arcaneCastle.ts';
import { nightCity2077World } from './nightCity2077.ts';

export { arcaneCastleWorld, nightCity2077World };

export const WORLDS: ReadonlyArray<WorldTrackPlugin> = [
  nightCity2077World,
  arcaneCastleWorld,
];

export function getWorldById(id: TrackId): WorldTrackPlugin {
  return id === 'arcaneCastle' ? arcaneCastleWorld : nightCity2077World;
}
