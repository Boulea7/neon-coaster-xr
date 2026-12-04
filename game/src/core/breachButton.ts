import type { TextKey } from './i18n.ts';

/**
 * Pure presentation model for the in-ride Breach (slow-motion) button.
 * Kept framework-free so the charge/disabled/label state mapping is unit
 * tested without a DOM or WebGL context; main.ts only applies the view.
 */

export const BREACH_READY_THRESHOLD = 0.5;

export type BreachButtonState = 'charging' | 'ready' | 'active';

export interface BreachButtonInput {
  /** Ride telemetry `breachActive` (slow-mo currently running). */
  readonly breachActive: boolean;
  /** Charge in [0, 1] accumulated from hits. */
  readonly breachCharge: number;
  /** Scenic mode hides the breach control entirely (no targets). */
  readonly scenic?: boolean;
}

export interface BreachButtonView {
  readonly hidden: boolean;
  readonly disabled: boolean;
  readonly state: BreachButtonState;
  /** i18n key for the label when not in the percentage-charging form. */
  readonly labelKey: TextKey;
  /** Rounded integer percentage for the charging label / aria value. */
  readonly percent: number;
  /** Fill width percentage for the charge bar, clamped to [0, 100]. */
  readonly fillPercent: number;
}

export function describeBreachButton(input: BreachButtonInput): BreachButtonView {
  const charge = Math.min(1, Math.max(0, Number.isFinite(input.breachCharge) ? input.breachCharge : 0));
  const percent = Math.round(charge * 100);

  if (input.scenic) {
    return { hidden: true, disabled: true, state: 'charging', labelKey: 'breachLabel', percent, fillPercent: percent };
  }
  if (input.breachActive) {
    return { hidden: false, disabled: true, state: 'active', labelKey: 'breachActive', percent, fillPercent: 100 };
  }
  if (charge >= BREACH_READY_THRESHOLD) {
    return { hidden: false, disabled: false, state: 'ready', labelKey: 'breachReady', percent, fillPercent: percent };
  }
  return { hidden: false, disabled: true, state: 'charging', labelKey: 'breachLabel', percent, fillPercent: percent };
}

/**
 * Resolves the visible label text. The charging state keeps the historical
 * `Slow motion 35%` form; ready/active use the dedicated dictionary strings.
 */
export function breachButtonLabel(
  dict: { readonly breachLabel: string; readonly breachReady: string; readonly breachActive: string },
  view: BreachButtonView,
): string {
  if (view.state === 'charging') {
    return `${dict.breachLabel} ${view.percent}%`;
  }
  return view.state === 'ready' ? dict.breachReady : dict.breachActive;
}
