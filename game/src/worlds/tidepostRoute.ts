import type { TrackPhysicsConfig, TrackWaypoint } from '../core/worldTypes.ts';

export type TidepostSection = 'harbor' | 'strait' | 'grotto';
export function tidepostSection(u: number): TidepostSection {
  if (u >= .65 && u < .90) return 'grotto';
  if (u >= .32 && u < .65) return 'strait';
  return 'harbor';
}

export const TIDEPOST_STAMPS = [
  { id: 'harbor', u: .105, side: 1, ink: '#a64b28' },
  { id: 'strait', u: .47, side: -1, ink: '#845036' },
  { id: 'grotto', u: .795, side: 1, ink: '#1f6c79' },
] as const;

// Rails leave and re-enter the dispatch shed level, facing due north.
export const tidepostWaypoints: readonly TrackWaypoint[] = [
  { pos: [0, 9, 30], zone: 'station', bankOverride: 0 },
  { pos: [0, 9, 2], zone: 'station', bankOverride: 0 },
  { pos: [2, 13, -30], zone: 'lift', bankOverride: .025 },
  { pos: [12, 27, -62], zone: 'lift', bankOverride: .08 },
  { pos: [35, 45, -84], zone: 'lift', bankOverride: .13 },
  { pos: [65, 53, -88], zone: 'scenic', bankOverride: .04 },
  { pos: [94, 48, -80], zone: 'drop', bankOverride: .09 },
  { pos: [119, 22, -64], zone: 'drop', bankOverride: .13 },
  { pos: [142, 7, -38], zone: 'boost', bankOverride: .19 },
  { pos: [150, 5.8, -4], zone: 'scenic', bankOverride: .18 },
  { pos: [136, 12, 30], zone: 'scenic', bankOverride: .20 },
  { pos: [108, 22, 46], zone: 'scenic', bankOverride: .14 },
  { pos: [79, 17, 48], zone: 'drop', bankOverride: -.08 },
  { pos: [52, 8, 67], zone: 'tunnel', bankOverride: -.16 },
  { pos: [28, 4.5, 88], zone: 'tunnel', bankOverride: .05 },
  { pos: [2, 6, 96], zone: 'tunnel', bankOverride: .19 },
  { pos: [-17, 11, 89], zone: 'tunnel', bankOverride: .20 },
  { pos: [-23, 13, 72], zone: 'scenic', bankOverride: .07 },
  { pos: [-14, 10, 55], zone: 'station', bankOverride: -.05 },
  { pos: [0, 9, 45], zone: 'station', bankOverride: 0 },
];

export const tidepostPhysics: TrackPhysicsConfig = {
  minSpeed: 6.7, maxSpeed: 26, liftSpeed: 8.6, gravity: 9.81, drag: .006,
};
