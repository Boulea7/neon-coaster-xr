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

describe('B-T21 XR input capability claims match the implemented path', () => {
  it('does not describe pinch/hand tracking as an implemented control in XR hints', () => {
    for (const locale of ['zh-CN', 'en-US'] as const) {
      const dict = getDictionary(locale);
      for (const key of ['controlsHintXr', 'controlsHintScenicXr'] as const) {
        const copy = dict[key];
        expect(copy.toLowerCase()).not.toContain('pinch');
        expect(copy).not.toContain('捏合');
      }
    }
  });

  it('points XR users at the shipped controller ray/trigger or center-gaze fallback', () => {
    const zh = getDictionary('zh-CN');
    const en = getDictionary('en-US');
    expect(zh.controlsHintXr).toContain('手柄');
    expect(zh.controlsHintXr).toContain('凝视');
    expect(en.controlsHintXr).toMatch(/controller ray/i);
    expect(en.controlsHintXr).toMatch(/gaze/i);
  });
});
