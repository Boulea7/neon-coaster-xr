import { describe, expect, it } from 'vitest';
import { getDictionary, resolveDiagnosticNote } from '../core/i18n.ts';

describe('resolveDiagnosticNote scenario guidance (T13)', () => {
  const desktop = { xrSupportKnown: true, vrAvailable: false, arAvailable: false };

  it('prefers an explicit launch-flow note over capability guidance', () => {
    expect(resolveDiagnosticNote({
      ...desktop, launchNote: 'launchFailed', requestedUnavailable: true, showingSettings: true,
    })).toBe('launchFailed');
    expect(resolveDiagnosticNote({
      ...desktop, launchNote: 'browserLaunch', showingSettings: true,
    })).toBe('browserLaunch');
  });

  it('shows headset-browser guidance when settings are open on a desktop browser', () => {
    expect(resolveDiagnosticNote({ ...desktop, requestedUnavailable: false, showingSettings: true }))
      .toBe('xrHeadsetGuidance');
  });

  it('shows guidance when an immersive preference fell back to window mode', () => {
    expect(resolveDiagnosticNote({ ...desktop, requestedUnavailable: true, showingSettings: false }))
      .toBe('xrHeadsetGuidance');
  });

  it('stays silent at the station with no requested immersive mode', () => {
    expect(resolveDiagnosticNote({ ...desktop, requestedUnavailable: false, showingSettings: false }))
      .toBeUndefined();
  });

  it('stays silent before XR support detection completes', () => {
    expect(resolveDiagnosticNote({
      xrSupportKnown: false, vrAvailable: false, arAvailable: false,
      requestedUnavailable: false, showingSettings: true,
    })).toBeUndefined();
  });

  it('does not show guidance when an immersive mode or the Android browser bridge is available', () => {
    expect(resolveDiagnosticNote({
      xrSupportKnown: true, vrAvailable: true, arAvailable: false,
      requestedUnavailable: false, showingSettings: true,
    })).toBeUndefined();
    expect(resolveDiagnosticNote({
      xrSupportKnown: true, vrAvailable: false, arAvailable: true,
      requestedUnavailable: false, showingSettings: true,
    })).toBeUndefined();
  });
});

describe('T13 bilingual diagnostic copy', () => {
  it('provides the action guidance in both locales and retires the dead-end key', () => {
    const zh = getDictionary('zh-CN');
    const en = getDictionary('en-US');
    expect(zh.xrHeadsetGuidance).toContain('头显浏览器');
    expect(zh.xrHeadsetGuidance).toContain('VR');
    expect(en.xrHeadsetGuidance).toMatch(/headset browser/i);
    expect(en.xrHeadsetGuidance).toContain('VR');
    expect('xrUnsupported' in zh).toBe(false);
    expect('xrUnsupported' in en).toBe(false);
    // Key sets remain aligned after the rename.
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
  });
});

describe('eye-hand ride guidance', () => {
  it('teaches selection and pause for scored and scenic rides in both languages', () => {
    const zh = getDictionary('zh-CN');
    const en = getDictionary('en-US');
    for (const key of ['controlsHintXr', 'controlsHintScenicXr'] as const) {
      expect(zh[key]).toContain('捏合');
      expect(zh[key]).toContain('暂停');
      expect(en[key]).toMatch(/pinch/i);
      expect(en[key]).toMatch(/pause/i);
    }
    expect(zh.onboardingStepRouteText).toContain('准星');
    expect(en.onboardingStepRouteText).toMatch(/reticle/);
  });
});
