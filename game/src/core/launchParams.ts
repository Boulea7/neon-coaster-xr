import { resolveTrackId, type CanonicalTrackId } from './trackIds.ts';
import type { ChallengeModeId, ComfortMode, Locale } from './worldTypes.ts';
import { isChallengeModeId } from '../modes/challengeModes.ts';

/**
 * T15 deep-link / handoff launch parameters.
 *
 * The Android shell (partition A, commits a0d1414 / 5c4a943 / NeonDeepLink)
 * builds the PICO-browser handoff URL with `track`, `mode` (comfort mode),
 * `lang`, `display` (`immersive-vr` | `immersive-ar`), `challenge` and
 * `muted`. The embedded WebView launch intent forwards the same parameters.
 * Parsing is kept pure and unit-tested so the auto-enter flow can be verified
 * without a WebXR device.
 *
 * T04/C-T15 integration closure (docs/iterate/contracts/C-T15.md): track
 * normalization now delegates to the single canonical contract in
 * `./trackIds.ts` (`resolveTrackId`), so canonical ids, the permanent
 * `nightCity2077` alias and tolerant `NightCity-2077` / `night_city_2077`
 * variants all resolve to `rainlineCity` exactly as the engine and Android
 * mirror do.
 */

export type LaunchDisplayMode = 'immersive-vr' | 'immersive-ar';
export type LaunchDisplayPreference = 'screen' | LaunchDisplayMode;

export interface LaunchParams {
  /** Canonical track id, or null when the parameter is absent/unknown. */
  readonly track: CanonicalTrackId | null;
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
 * Normalize a launch `track` value through the T04 contract. Kept as the
 * named boundary used by the launch tests; returns the canonical id or null.
 */
export function normalizeLaunchTrack(raw: string | null | undefined): CanonicalTrackId | null {
  return resolveTrackId(raw);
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
