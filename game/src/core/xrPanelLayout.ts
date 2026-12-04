/**
 * T14 pure layout and hit-test core for the XR cockpit panel.
 *
 * The CockpitHud3D canvas renderer draws these rects and stores them as hit
 * areas; the same descriptors drive the unit tests (button counts, minimum
 * hit sizes, angular-size guarantees) and the headless harness. Keeping the
 * geometry here makes the high-speed targeting contract testable without a
 * WebGL/Canvas runtime.
 *
 * Angular sizing model: the 1024x420 canvas is mapped onto the 0.85 x 0.35 m
 * hit plane mounted at the coaster HUD anchor. The anchor sits roughly
 * 1.36 m from the seated eye (world deltas (0, -0.38, -1.31)); 1.40 m is
 * used as a conservative design distance that also covers the tilted mount
 * and the slightly farther Tidepost anchor.
 */

export const COCKPIT_CANVAS_W = 1024;
export const COCKPIT_CANVAS_H = 420;
export const COCKPIT_PLANE_W_M = 0.85;
export const COCKPIT_PLANE_H_M = 0.35;
export const COCKPIT_DESIGN_DISTANCE_M = 1.4;

/** Big pause-page actions must stay easy to hit under high-speed sway. */
export const PRIMARY_MIN_ANGULAR_DEG = 4;
/** Secondary settings rows / navigation targets are used while paused. */
export const SECONDARY_MIN_ANGULAR_DEG = 2;

export type CockpitPage = 'main' | 'settings';

/**
 * Action vocabulary shared by the canvas HUD, the XR ray input and the engine
 * dispatch. `open_settings` / `close_settings` are C-owned panel navigation
 * actions consumed inside CockpitHud3D (the T14 B seam routes every cockpit
 * hit through `CockpitHud3D.handleSelection`; see C-T14 contract).
 */
export type CockpitHudAction =
  | 'accelerate' | 'brake' | 'toggle_horizon' | 'cycle_limit'
  | 'toggle_track'
  | 'cycle_comfort'
  | 'cycle_challenge'
  | 'trigger_breach'
  | 'toggle_pause'
  | 'restart'
  | 'return_station'
  | 'toggle_audio'
  | 'toggle_lang'
  | 'open_settings'
  | 'close_settings'
  | 'open_spatial';

export type CockpitHitKind = 'primary' | 'secondary' | 'nav';

export interface CockpitLayoutHit {
  readonly action: CockpitHudAction;
  /** Canvas design-space rect (y-down), matching the 1024x420 texture. */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly kind: CockpitHitKind;
  readonly enabled: boolean;
}

export interface CockpitLayoutInput {
  readonly page: CockpitPage;
  /** Ride telemetry paused state (main page switches between pause menu and ride HUD). */
  readonly paused: boolean;
  /** Arcade/time-trial modes have the slow-motion breach button; scenic/MR do not. */
  readonly targetsEnabled: boolean;
  /** MR passthrough forces the comfort row disabled. */
  readonly mrMode: boolean;
}

/** Angular height (degrees) of a design-pixel-tall rect at the design distance. */
export function angularHeightDeg(pxHeight: number, distanceM = COCKPIT_DESIGN_DISTANCE_M): number {
  const worldHeight = (pxHeight / COCKPIT_CANVAS_H) * COCKPIT_PLANE_H_M;
  return (2 * Math.atan(worldHeight / 2 / distanceM) * 180) / Math.PI;
}

/** Angular width (degrees) of a design-pixel-wide rect at the design distance. */
export function angularWidthDeg(pxWidth: number, distanceM = COCKPIT_DESIGN_DISTANCE_M): number {
  const worldWidth = (pxWidth / COCKPIT_CANVAS_W) * COCKPIT_PLANE_W_M;
  return (2 * Math.atan(worldWidth / 2 / distanceM) * 180) / Math.PI;
}

export function rectContains(rect: { x: number; y: number; w: number; h: number }, x: number, y: number): boolean {
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
}

/** First enabled hit under a design-space point (top-most in array order). */
export function hitTestLayout(hits: ReadonlyArray<CockpitLayoutHit>, x: number, y: number): CockpitHudAction | null {
  const hit = hits.find((candidate) => candidate.enabled && rectContains(candidate, x, y));
  return hit?.action ?? null;
}

/** Pure page-transition reducer for the two-level cockpit panel. */
export function navigateCockpitPage(page: CockpitPage, action: CockpitHudAction): CockpitPage | null {
  if (page === 'main' && action === 'open_settings') return 'settings';
  if (page === 'settings' && action === 'close_settings') return 'main';
  return null;
}

const MARGIN = 36;

function hit(
  action: CockpitHudAction,
  x: number, y: number, w: number, h: number,
  kind: CockpitHitKind,
  enabled = true,
): CockpitLayoutHit {
  return { action, x, y, w, h, kind, enabled };
}

/**
 * Builds the hit rects for the current panel page/state. Coordinates are
 * integers and every rect stays inside the 1024x420 canvas.
 */
export function buildCockpitLayout(input: CockpitLayoutInput): CockpitLayoutHit[] {
  if (input.page === 'settings') {
    // Secondary settings list: back nav + five setting rows (track, comfort,
    // challenge, audio, language). Rows are used while the ride is paused.
    const rows: Array<{ action: CockpitHudAction; disabled?: boolean }> = [
      { action: 'cycle_comfort', disabled: input.mrMode },
      { action: 'toggle_horizon' },
      { action: 'cycle_limit' },
      { action: 'cycle_challenge' },
      { action: 'toggle_track' },
      { action: 'toggle_audio' },
      { action: 'toggle_lang' },
    ];
    const rowH = 60;
    const rowGap = 6;
    const startY = 88;
    const hits: CockpitLayoutHit[] = [
      hit('close_settings', MARGIN, 12, 168, 62, 'nav'),
    ];
    rows.forEach((row, index) => {
      hits.push(hit(
        row.action,
        MARGIN + (index % 2) * 484,
        startY + Math.floor(index / 2) * (rowH + rowGap + 14),
        468,
        rowH,
        'secondary',
        !row.disabled,
      ));
    });
    return hits;
  }

  if (input.paused) {
    // Pause main page: exactly three large primary actions
    // (Resume / Restart / Return to station) plus two compact navigation
    // entries: the secondary settings page and the T22 spatial panel deck.
    const primaryH = 168;
    const primaryY = 108;
    const primaryW = 304;
    const gap = 20;
    const xs = [MARGIN, MARGIN + primaryW + gap, MARGIN + 2 * (primaryW + gap)];
    const navW = 300;
    const navH = 84;
    const navGap = 24;
    const navX0 = (COCKPIT_CANVAS_W - navW * 2 - navGap) / 2;
    return [
      hit('toggle_pause', xs[0], primaryY, primaryW, primaryH, 'primary'),
      hit('restart', xs[1], primaryY, primaryW, primaryH, 'primary'),
      hit('return_station', xs[2], primaryY, primaryW, primaryH, 'primary'),
      hit('open_settings', navX0, 296, navW, navH, 'nav'),
      hit('open_spatial', navX0 + navW + navGap, 296, navW, navH, 'nav'),
    ];
  }

  // Riding main page: compact telemetry header (drawn separately) and two
  // large controls: Pause and Slow-motion Breach (mode-gated).
  const rideH = 118;
  const rideY = 284;
  const rideW = input.targetsEnabled ? 229 : 306;
  const pitch = rideW + 12;
  const hits: CockpitLayoutHit[] = [
    hit('brake', MARGIN, rideY, rideW, rideH, 'primary'),
    hit('accelerate', MARGIN + pitch, rideY, rideW, rideH, 'primary'),
    hit('toggle_pause', MARGIN + 2 * pitch, rideY, rideW, rideH, 'primary'),
  ];
  if (input.targetsEnabled) {
    hits.push(hit('trigger_breach', MARGIN + 3 * pitch, rideY, rideW, rideH, 'primary'));
  }
  return hits;
}

/** Assertion helper used by tests: minimum angular height per hit kind. */
export function meetsAngularTarget(candidate: CockpitLayoutHit): boolean {
  const minimum = candidate.kind === 'primary' ? PRIMARY_MIN_ANGULAR_DEG : SECONDARY_MIN_ANGULAR_DEG;
  return angularHeightDeg(candidate.h) >= minimum;
}
