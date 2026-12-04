import { describe, expect, it } from 'vitest';
import {
  normalizeLaunchTrack,
  parseLaunchComfortMode,
  parseLaunchDisplay,
  parseLaunchLocale,
  parseLaunchMuted,
  parseLaunchParams,
} from '../core/launchParams.ts';

describe('T15 launch parameter parsing', () => {
  it('parses the full A-shell PICO-browser handoff URL (canonical rainline track)', () => {
    const launch = parseLaunchParams(
      '?track=rainlineCity&mode=comfort_vignette&lang=en-US&display=immersive-vr&challenge=arcade&muted=1',
    );
    // T04/C-T15 closure: launch track normalization is the canonical contract,
    // so the A-shell canonical id stays `rainlineCity` end to end.
    expect(launch.track).toBe('rainlineCity');
    expect(launch.comfortMode).toBe('comfort_vignette');
    expect(launch.locale).toBe('en-US');
    expect(launch.display).toBe('immersive-vr');
    expect(launch.immersiveIntent).toBe('immersive-vr');
    expect(launch.challenge).toBe('arcade');
    expect(launch.muted).toBe(true);
  });

  it('keeps the permanent legacy nightCity2077 deep link on the same route', () => {
    expect(normalizeLaunchTrack('nightCity2077')).toBe('rainlineCity');
    const launch = parseLaunchParams('?track=nightCity2077&display=immersive-vr&muted=0');
    expect(launch.track).toBe('rainlineCity');
    expect(launch.muted).toBe(false);
  });

  it('tolerates case and separator variants of the renamed track id', () => {
    expect(normalizeLaunchTrack('NightCity-2077')).toBe('rainlineCity');
    expect(normalizeLaunchTrack('night_city_2077')).toBe('rainlineCity');
    expect(normalizeLaunchTrack('nightcity2077')).toBe('rainlineCity');
    expect(normalizeLaunchTrack('  Rainline City ')).toBe('rainlineCity');
    expect(normalizeLaunchTrack('arcaneCastle')).toBe('arcaneCastle');
    expect(normalizeLaunchTrack('tidepost')).toBe('tidepost');
  });

  it('resolves the MR handoff from display or mr_passthrough mode', () => {
    const byDisplay = parseLaunchParams('?display=immersive-ar&track=tidepost');
    expect(byDisplay.display).toBe('immersive-ar');
    expect(byDisplay.immersiveIntent).toBe('immersive-ar');
    const byMode = parseLaunchParams('?mode=mr_passthrough');
    expect(byMode.comfortMode).toBe('mr_passthrough');
    expect(byMode.display).toBe('immersive-ar');
    expect(byMode.immersiveIntent).toBe('immersive-ar');
  });

  it('treats full_vr / comfort_vignette mode without display as no card intent', () => {
    const launch = parseLaunchParams('?mode=full_vr&track=arcaneCastle');
    expect(launch.comfortMode).toBe('full_vr');
    expect(launch.display).toBe('screen');
    expect(launch.immersiveIntent).toBeNull();
  });

  it('returns safe defaults for an empty query (original station flow)', () => {
    const launch = parseLaunchParams('');
    expect(launch.track).toBeNull();
    expect(launch.comfortMode).toBeNull();
    expect(launch.locale).toBeNull();
    expect(launch.display).toBe('screen');
    expect(launch.immersiveIntent).toBeNull();
    expect(launch.challenge).toBeNull();
    expect(launch.muted).toBe(false);
  });

  it('drops unknown or malformed values instead of guessing', () => {
    const launch = parseLaunchParams('?track=someOtherGame&challenge=speedrun&lang=fr&mode=turbo&display=vr&muted=maybe');
    expect(launch.track).toBeNull();
    expect(launch.challenge).toBeNull();
    expect(launch.locale).toBeNull();
    expect(launch.comfortMode).toBeNull();
    expect(launch.display).toBe('screen');
    expect(launch.immersiveIntent).toBeNull();
    expect(launch.muted).toBe(false);
  });

  it('parses muted truthy spellings and locale aliases', () => {
    expect(parseLaunchMuted('1')).toBe(true);
    expect(parseLaunchMuted('true')).toBe(true);
    expect(parseLaunchMuted('YES')).toBe(true);
    expect(parseLaunchMuted('0')).toBe(false);
    expect(parseLaunchMuted('false')).toBe(false);
    expect(parseLaunchMuted(null)).toBe(false);
    expect(parseLaunchLocale('en')).toBe('en-US');
    expect(parseLaunchLocale('en-us')).toBe('en-US');
    expect(parseLaunchLocale('zh-CN')).toBe('zh-CN');
    expect(parseLaunchLocale('zh')).toBe('zh-CN');
    expect(parseLaunchLocale('de')).toBeNull();
    expect(parseLaunchDisplay('immersive-vr')).toBe('immersive-vr');
    expect(parseLaunchDisplay('immersive-ar')).toBe('immersive-ar');
    expect(parseLaunchDisplay('screen')).toBeNull();
    expect(parseLaunchComfortMode('comfort_vignette')).toBe('comfort_vignette');
    expect(parseLaunchComfortMode('nope')).toBeNull();
  });

  it('accepts every challenge mode id forwarded by the Android shell', () => {
    for (const challenge of ['arcade', 'time_trial', 'scenic', 'mr_cockpit']) {
      expect(parseLaunchParams(`?challenge=${challenge}`).challenge).toBe(challenge);
    }
  });
});
