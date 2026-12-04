import { isChallengeModeId } from '../modes/challengeModes.ts';
import type { ChallengeModeId, ComfortMode, Locale, TrackId } from './worldTypes.ts';

/**
 * T15 deep-link / handoff launch parameters.
 *
 * The Android shell (partition A, commit a0d1414 / NeonDeepLink) builds the
 * PICO-browser handoff URL with `track`, `mode` (comfort mode), `lang`,
 * `display` (`immersive-vr` | `immersive-ar`), `challenge` and `muted`.
 * The embedded WebView launch intent forwards the same parameters. Parsing is
 * kept pure and unit-tested so the auto-enter flow can be verified without a
 * WebXR device.
 *
 * Track ids here are normalized against the runtime union of this branch
 * (`nightCity2077` is still the runtime id until the T04 cross-zone merge).
 * The tolerant key rule mirrors B's `game/src/core/trackIds.ts` contract
 * (commit d1dded0): trim, lower-case, strip non-alphanumerics, so
 * `NightCity-2077` and `night_city_2077` resolve too. After the T04 merge
 * this alias table is replaced by `resolveTrackId` from `./trackIds.ts`
 * (see docs/iterate/contracts/C-T15.md).
 */

export type LaunchDisplayMode = 'immersive-vr' | 'immersive-ar';
export type LaunchDisplayPreference = 'screen' | LaunchDisplayMode;

export interface LaunchParams {
  /** Runtime track id, or null when the parameter is absent/unknown. */
  readonly track: TrackId | null;
  /** Comfort mode carried by `mode` (full_vr / comfort_vignette / mr_passthrough). */
  readonly comfortMode: ComfortMode | null;
  readonly locale: Locale | null;
  /** Resolved display preference; defaults to `screen` without an immersive intent. */
  readonly display: LaunchDisplayPreference;
  readonly challenge: ChallengeModeId | null;
  readonly muted: boolean;
  /**
   * Immersive intent that should open the one-tap confirmation card on load:
   * an explicit `display=immersive-*`, or `mode=mr_passthrough`.
   */
  readonly immersiveIntent: LaunchDisplayMode | null;
}

/**
 * Runtime alias table for launch boundaries. `rainlineCity` is the T04
 * canonical id emitted by the A shell; on this branch the runtime route is
 * still `nightCity2077`, so both resolve to the same world.
 */
const LAUNCH_TRACK_KEYS: Readonly<Record<string, TrackId>> = {
  nightcity2077: 'nightCity2077',
  rainlinecity: 'nightCity2077',
  arcanecastle: 'arcaneCastle',
  tidepost: 'tidepost',
};

export function normalizeLaunchTrack(raw: string | null | undefined): TrackId | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
  return LAUNCH_TRACK_KEYS[key] ?? null;
}

export function parseLaunchLocale(raw: string | null | undefined): Locale | null {
  if (!raw) return null;
  const value = raw.trim().toLowerCase();
  if (value === 'en' || value.startsWith('en-')) return 'en-US';
  if (value === 'zh' || value.startsWith('zh-')) return 'zh-CN';
  return null;
}

export function parseLaunchMuted(raw: string | null | undefined): boolean {
  if (raw === null || raw === undefined) return false;
  const value = raw.trim().toLowerCase();
  return value === '1' || value === 'true' || value === 'yes';
}

export function parseLaunchComfortMode(raw: string | null | undefined): ComfortMode | null {
  return raw === 'full_vr' || raw === 'comfort_vignette' || raw === 'mr_passthrough' ? raw : null;
}

export function parseLaunchDisplay(raw: string | null | undefined): LaunchDisplayMode | null {
  return raw === 'immersive-vr' || raw === 'immersive-ar' ? raw : null;
}

/** Parse the launch query string (the part after `?`). */
export function parseLaunchParams(search: string): LaunchParams {
  const params = new URLSearchParams(search);
  const displayParam = parseLaunchDisplay(params.get('display'));
  const comfortMode = parseLaunchComfortMode(params.get('mode'));
  const immersiveIntent: LaunchDisplayMode | null =
    displayParam ?? (comfortMode === 'mr_passthrough' ? 'immersive-ar' : null);
  const challengeRaw = params.get('challenge');
  return {
    track: normalizeLaunchTrack(params.get('track')),
    comfortMode,
    locale: parseLaunchLocale(params.get('lang')),
    display: immersiveIntent ?? 'screen',
    challenge: challengeRaw && isChallengeModeId(challengeRaw) ? challengeRaw : null,
    muted: parseLaunchMuted(params.get('muted')),
    immersiveIntent,
  };
}
