import { describe, expect, it } from 'vitest';
import { getDictionary } from '../core/i18n.ts';
import {
  BREACH_READY_THRESHOLD,
  breachButtonLabel,
  describeBreachButton,
} from '../core/breachButton.ts';

describe('describeBreachButton charge state', () => {
  it('starts charging and disabled below the ready threshold (engine default 0.35)', () => {
    const view = describeBreachButton({ breachActive: false, breachCharge: 0.35 });
    expect(view.hidden).toBe(false);
    expect(view.disabled).toBe(true);
    expect(view.state).toBe('charging');
    expect(view.labelKey).toBe('breachLabel');
    expect(view.percent).toBe(35);
    expect(view.fillPercent).toBe(35);
  });

  it('becomes ready and enabled exactly at the 0.5 threshold', () => {
    const view = describeBreachButton({ breachActive: false, breachCharge: BREACH_READY_THRESHOLD });
    expect(view.state).toBe('ready');
    expect(view.disabled).toBe(false);
    expect(view.hidden).toBe(false);
    expect(view.labelKey).toBe('breachReady');
    expect(view.percent).toBe(50);
    expect(view.fillPercent).toBe(50);
  });

  it('stays ready at full charge with a full bar', () => {
    const view = describeBreachButton({ breachActive: false, breachCharge: 1 });
    expect(view.state).toBe('ready');
    expect(view.disabled).toBe(false);
    expect(view.fillPercent).toBe(100);
    expect(view.percent).toBe(100);
  });

  it('shows the active state as disabled with a full bar while slow-mo runs', () => {
    const view = describeBreachButton({ breachActive: true, breachCharge: 0.2 });
    expect(view.state).toBe('active');
    expect(view.disabled).toBe(true);
    expect(view.labelKey).toBe('breachActive');
    expect(view.fillPercent).toBe(100);
  });

  it('hides the control in scenic mode regardless of charge', () => {
    const view = describeBreachButton({ breachActive: false, breachCharge: 0.9, scenic: true });
    expect(view.hidden).toBe(true);
    expect(view.disabled).toBe(true);
  });

  it('clamps out-of-range and non-finite charge values', () => {
    expect(describeBreachButton({ breachActive: false, breachCharge: 1.7 }).fillPercent).toBe(100);
    expect(describeBreachButton({ breachActive: false, breachCharge: -0.4 }).fillPercent).toBe(0);
    expect(describeBreachButton({ breachActive: false, breachCharge: Number.NaN }).percent).toBe(0);
  });
});

describe('breachButtonLabel bilingual text', () => {
  for (const locale of ['zh-CN', 'en-US'] as const) {
    const dict = getDictionary(locale);
    it(`${locale}: charging label keeps the percentage suffix`, () => {
      const view = describeBreachButton({ breachActive: false, breachCharge: 0.35 });
      expect(breachButtonLabel(dict, view)).toBe(`${dict.breachLabel} 35%`);
    });
    it(`${locale}: ready and active labels use dictionary strings`, () => {
      const ready = describeBreachButton({ breachActive: false, breachCharge: 0.75 });
      expect(breachButtonLabel(dict, ready)).toBe(dict.breachReady);
      const active = describeBreachButton({ breachActive: true, breachCharge: 0.75 });
      expect(breachButtonLabel(dict, active)).toBe(dict.breachActive);
    });
  }
});
