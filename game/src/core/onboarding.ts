import { resolveSafeStorage, type StorageLike } from '../modes/index.ts';
import type { TextKey } from './i18n.ts';
import type { ChallengeModeId } from './worldTypes.ts';

/**
 * First-run three-step station tutorial (look -> pinch -> open palm) and
 * the mode-aware controls hint selection used by the station/ride hint line.
 *
 * The state machine is framework-free so the persistence and step transitions
 * can be unit-tested in the Node Vitest environment; main.ts only renders it.
 */

export const ONBOARDING_STORAGE_KEY = 'neon_coaster_xr_eyehand_guide_v1';
export const ONBOARDING_DONE_VALUE = 'done';

export type OnboardingStepId = 'look' | 'pinch' | 'open';

export const ONBOARDING_STEPS: readonly OnboardingStepId[] = ['look', 'pinch', 'open'];

export type HintDisplayMode = 'screen' | 'immersive-vr' | 'immersive-ar';

export interface ControlsHintInput {
  readonly displayMode: HintDisplayMode;
  readonly challengeModeId: ChallengeModeId;
}

/**
 * Picks the i18n key for the persistent controls hint. Scenic mode has no
 * targets, so its hint must describe looking around/pausing instead of the
 * desktop shooting tutorial.
 */
export function pickControlsHintKey(input: ControlsHintInput): TextKey {
  if (input.challengeModeId === 'scenic') {
    return input.displayMode === 'screen' ? 'controlsHintScenicDesktop' : 'controlsHintScenicXr';
  }
  return input.displayMode === 'screen' ? 'controlsHintDesktop' : 'controlsHintXr';
}

export class OnboardingState {
  private readonly storage: StorageLike;
  private completed: boolean;
  active = false;
  stepIndex = 0;

  constructor(storage?: StorageLike) {
    this.storage = resolveSafeStorage(storage);
    this.completed = this.readCompleted();
  }

  private readCompleted(): boolean {
    try {
      return this.storage.getItem(ONBOARDING_STORAGE_KEY) === ONBOARDING_DONE_VALUE;
    } catch {
      return false;
    }
  }

  private persistCompleted(): void {
    try {
      this.storage.setItem(ONBOARDING_STORAGE_KEY, ONBOARDING_DONE_VALUE);
    } catch {
      // Storage may be blocked; the tour still works for this session.
    }
  }

  /** True only for a brand-new visitor who has never finished/skipped. */
  get shouldShowOnFirstRun(): boolean {
    return !this.completed;
  }

  get stepCount(): number {
    return ONBOARDING_STEPS.length;
  }

  get step(): OnboardingStepId {
    return ONBOARDING_STEPS[Math.min(this.stepIndex, ONBOARDING_STEPS.length - 1)];
  }

  get isLastStep(): boolean {
    return this.stepIndex >= ONBOARDING_STEPS.length - 1;
  }

  /** Opens the tour at step one (also used by the settings replay entry). */
  start(): void {
    this.active = true;
    this.stepIndex = 0;
  }

  /** Advances one step; on the final step finishes and persists. */
  next(): void {
    if (!this.active) return;
    if (this.isLastStep) {
      this.finish();
      return;
    }
    this.stepIndex += 1;
  }

  prev(): void {
    if (!this.active) return;
    this.stepIndex = Math.max(0, this.stepIndex - 1);
  }

  /** Skip dismisses the tour and remembers the choice. */
  skip(): void {
    this.finish();
  }

  finish(): void {
    this.active = false;
    this.stepIndex = 0;
    this.completed = true;
    this.persistCompleted();
  }

  /** Clears the remembered completion (used by tests / future reset UI). */
  reset(): void {
    this.active = false;
    this.stepIndex = 0;
    this.completed = false;
    try {
      this.storage.removeItem?.(ONBOARDING_STORAGE_KEY);
    } catch {
      // ignore storage failures
    }
  }
}
