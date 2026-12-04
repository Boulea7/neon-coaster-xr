import { describe, expect, it } from 'vitest';
import { getDictionary } from '../core/i18n.ts';
import {
  ONBOARDING_STORAGE_KEY,
  OnboardingState,
  pickControlsHintKey,
  type ControlsHintInput,
} from '../core/onboarding.ts';
import type { StorageLike } from '../modes/index.ts';

class FakeStorage implements StorageLike {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) ?? null) : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  keys(): string[] {
    return [...this.map.keys()];
  }
}

describe('OnboardingState first-run tour', () => {
  it('shows on first run when no completion is stored', () => {
    const storage = new FakeStorage();
    const tour = new OnboardingState(storage);
    expect(tour.shouldShowOnFirstRun).toBe(true);
    expect(tour.active).toBe(false);
    expect(tour.stepIndex).toBe(0);
  });

  it('walks look -> pinch -> open palm and persists completion on the final Next', () => {
    const storage = new FakeStorage();
    const tour = new OnboardingState(storage);
    tour.start();
    expect(tour.active).toBe(true);
    expect(tour.step).toBe('look');
    expect(tour.isLastStep).toBe(false);

    tour.next();
    expect(tour.step).toBe('pinch');
    tour.next();
    expect(tour.step).toBe('open');
    expect(tour.isLastStep).toBe(true);

    tour.next(); // final step finishes
    expect(tour.active).toBe(false);
    expect(tour.stepIndex).toBe(0);
    expect(storage.getItem(ONBOARDING_STORAGE_KEY)).toBe('done');
  });

  it('remembers completion across instances (localStorage memory)', () => {
    const storage = new FakeStorage();
    const first = new OnboardingState(storage);
    first.start();
    first.skip();
    expect(storage.getItem(ONBOARDING_STORAGE_KEY)).toBe('done');

    const second = new OnboardingState(storage);
    expect(second.shouldShowOnFirstRun).toBe(false);
  });

  it('skip from any step finishes and persists', () => {
    const storage = new FakeStorage();
    const tour = new OnboardingState(storage);
    tour.start();
    tour.next(); // step 2
    tour.skip();
    expect(tour.active).toBe(false);
    expect(storage.getItem(ONBOARDING_STORAGE_KEY)).toBe('done');
  });

  it('prev moves back and clamps at the first step', () => {
    const tour = new OnboardingState(new FakeStorage());
    tour.start();
    tour.prev();
    expect(tour.stepIndex).toBe(0);
    tour.next();
    tour.next();
    expect(tour.step).toBe('open');
    tour.prev();
    expect(tour.step).toBe('pinch');
    tour.prev();
    expect(tour.step).toBe('look');
  });

  it('reset clears the persisted flag so the tour can show again', () => {
    const storage = new FakeStorage();
    const tour = new OnboardingState(storage);
    tour.start();
    tour.finish();
    expect(new OnboardingState(storage).shouldShowOnFirstRun).toBe(false);
    tour.reset();
    expect(storage.keys()).not.toContain(ONBOARDING_STORAGE_KEY);
    expect(tour.shouldShowOnFirstRun).toBe(true);
  });

  it('tolerates storage that throws on read/write', () => {
    const broken: StorageLike = {
      getItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('blocked');
      },
      removeItem() {
        throw new Error('blocked');
      },
    };
    const tour = new OnboardingState(broken);
    expect(tour.shouldShowOnFirstRun).toBe(true);
    tour.start();
    expect(() => tour.skip()).not.toThrow();
  });
});

describe('pickControlsHintKey mode linkage', () => {
  const cases: Array<[ControlsHintInput, string]> = [
    [{ displayMode: 'screen', challengeModeId: 'arcade' }, 'controlsHintDesktop'],
    [{ displayMode: 'screen', challengeModeId: 'time_trial' }, 'controlsHintDesktop'],
    [{ displayMode: 'screen', challengeModeId: 'scenic' }, 'controlsHintScenicDesktop'],
    [{ displayMode: 'immersive-vr', challengeModeId: 'arcade' }, 'controlsHintXr'],
    [{ displayMode: 'immersive-ar', challengeModeId: 'mr_cockpit' }, 'controlsHintXr'],
    [{ displayMode: 'immersive-vr', challengeModeId: 'scenic' }, 'controlsHintScenicXr'],
    [{ displayMode: 'immersive-ar', challengeModeId: 'scenic' }, 'controlsHintScenicXr'],
  ];
  it.each(cases)('maps %j to %s', (input, expected) => {
    expect(pickControlsHintKey(input)).toBe(expected);
  });
});

describe('T10 i18n keys are complete in zh and en', () => {
  const zh = getDictionary('zh-CN');
  const en = getDictionary('en-US');
  const newKeys = [
    'controlsHintScenicDesktop',
    'controlsHintScenicXr',
    'onboardingTitle',
    'onboardingStepRouteTitle',
    'onboardingStepRouteText',
    'onboardingStepStartTitle',
    'onboardingStepStartText',
    'onboardingStepAimTitle',
    'onboardingStepAimText',
    'onboardingKeyDrag',
    'onboardingNext',
    'onboardingFinish',
    'onboardingPrev',
    'onboardingSkip',
    'replayGuide',
  ] as const;

  it.each(newKeys)('has non-empty %s in both locales', (key) => {
    expect(typeof zh[key]).toBe('string');
    expect(typeof en[key]).toBe('string');
    expect((zh[key] as string).trim().length).toBeGreaterThan(0);
    expect((en[key] as string).trim().length).toBeGreaterThan(0);
  });

  it('keeps the full zh/en key sets aligned', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
  });
});
