import { afterEach, describe, expect, it, vi } from 'vitest';
import { NeonCoasterEngine } from '../gameEngine.ts';
import { ProceduralAudioEngine } from '../audioEngine.ts';

// Session events drive the real engine methods. A renderer stub keeps the test independent of a headset.
function createSessionHarness() {
  function newSession() {
    const events = new EventTarget();
    return Object.assign(events, {
      visibilityState: 'visible' as XRVisibilityState,
      async end() { events.dispatchEvent(new Event('end')); },
    });
  }
  const sessions: ReturnType<typeof newSession>[] = [];
  const setSession = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { xr: { requestSession: async () => {
    const session = newSession();
    sessions.push(session);
    return session;
  } } });
  const audio = { unlock: vi.fn(), playUiClick: vi.fn(), setInterrupted: vi.fn(), isMuted: () => false };

  const engine: NeonCoasterEngine = Object.assign(Object.create(NeonCoasterEngine.prototype), {
    audio,
    renderer: { xr: { setSession } },
    activePlugin: { theme: 'cyberpunk' },
    tmpFrame: { zone: 'station' },
    buildTelemetry(this: { paused: boolean }) { return { paused: this.paused }; },
    paused: true,
    uiListeners: new Set(),
    atStation: true,
    xrSessionMode: 'none',
    postmarkStampIds: new Set<string>(),
  });
  function visibility(state: XRVisibilityState, session = sessions.at(-1)!) {
    session.visibilityState = state;
    session.dispatchEvent(new Event('visibilitychange'));
  }
  return { engine, setSession, sessions, visibility, audio };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('XR comfort during display changes', () => {
  it('restores the vignette when an MR launch switches to VR, and allows the rider to turn it off', async () => {
    const { engine } = createSessionHarness();
    engine.setComfortMode('mr_passthrough');
    expect(await engine.startXrSession('immersive-vr')).toBe(true);
    expect(engine.getUiSnapshot().comfortMode).toBe('comfort_vignette');
    engine.cycleComfortMode();
    expect(engine.getUiSnapshot().comfortMode).toBe('full_vr');
  });

  it('uses passthrough only for an active AR session and restores an explicit full-view choice', async () => {
    const { engine } = createSessionHarness();
    engine.setComfortMode('full_vr');
    expect(await engine.startXrSession('immersive-ar')).toBe(true);
    expect(engine.getUiSnapshot().comfortMode).toBe('mr_passthrough');
    await engine.exitXrSession();
    expect(engine.getUiSnapshot().comfortMode).toBe('full_vr');
    expect(await engine.startXrSession('immersive-vr')).toBe(true);
    expect(engine.getUiSnapshot().comfortMode).toBe('full_vr');
  });

  it('keeps window comfort and the station when the renderer cannot enter the requested session', async () => {
    const { engine, setSession } = createSessionHarness();
    engine.setComfortMode('mr_passthrough');
    setSession.mockRejectedValueOnce(new Error('Cannot present'));
    expect(await engine.startXrSession('immersive-vr')).toBe(false);
    expect(engine.getUiSnapshot()).toMatchObject({
      xrSessionMode: 'none', comfortMode: 'comfort_vignette', atStation: true,
    });
  });

  it('keeps the window visible when AR ends before the renderer attaches', async () => {
    const { engine, setSession, audio } = createSessionHarness();
    engine.setComfortMode('comfort_vignette');
    let finishAttaching!: () => void;
    setSession.mockImplementationOnce(() => new Promise<void>((resolve) => { finishAttaching = resolve; }));

    const launch = engine.startXrSession('immersive-ar');
    await vi.waitFor(() => expect(setSession).toHaveBeenCalledOnce());
    expect(engine.getUiSnapshot()).toMatchObject({
      xrSessionMode: 'none', comfortMode: 'comfort_vignette', atStation: true,
    });

    await engine.exitXrSession();
    finishAttaching();
    expect(await launch).toBe(false);
    expect(engine.getUiSnapshot().atStation).toBe(true);
    expect(audio.setInterrupted).toHaveBeenLastCalledWith(true);
  });
});

describe('headset system menu', () => {
  for (const mode of ['immersive-vr', 'immersive-ar'] as const) {
    it(`pauses ${mode} as soon as focus is lost and waits for a deliberate resume`, async () => {
      const { engine, sessions, visibility, audio } = createSessionHarness();
      expect(await engine.startXrSession(mode)).toBe(true);
      const original = sessions[0]!;
      const blockedRay = vi.fn();
      Object.assign(engine, { activeWorld: {}, input: { getCenterGazeRay: () => ({}), testCockpitHudHit: blockedRay } });
      expect(engine.getUiSnapshot().telemetry.paused).toBe(false);
      audio.setInterrupted.mockClear();
      audio.playUiClick.mockClear();
      visibility('visible-blurred');
      expect(engine.getUiSnapshot().telemetry.paused).toBe(true);
      expect(audio.setInterrupted).toHaveBeenCalledWith(true);
      expect(audio.playUiClick).not.toHaveBeenCalled();
      visibility('hidden');
      engine.setPaused(false);
      engine.fireCenterShot();
      engine.restartRide();
      expect(blockedRay).not.toHaveBeenCalled();
      expect(engine.getUiSnapshot().telemetry.paused).toBe(true);
      visibility('visible');
      expect(engine.getUiSnapshot().telemetry.paused).toBe(true);
      expect(audio.setInterrupted).not.toHaveBeenCalledWith(false);
      engine.togglePaused();
      expect(engine.getUiSnapshot().telemetry.paused).toBe(false);
      expect(audio.setInterrupted).toHaveBeenCalledWith(false);
      visibility('hidden');
      expect(engine.getUiSnapshot().telemetry.paused).toBe(true);
      visibility('visible');
      expect(engine.getUiSnapshot().telemetry.paused).toBe(true);

      // The original session can no longer interrupt a new one.
      Object.assign(engine, { activeWorld: null });
      await engine.exitXrSession();
      expect(await engine.startXrSession(mode)).toBe(true);
      visibility('hidden', original);
      expect(engine.getUiSnapshot().telemetry.paused).toBe(false);
    });
  }

  it('keeps an interruption that occurs while the renderer is attaching', async () => {
    const { engine, setSession, visibility } = createSessionHarness();
    let attached!: () => void;
    setSession.mockImplementationOnce(() => new Promise<void>((resolve) => { attached = resolve; }));
    const launch = engine.startXrSession('immersive-vr');
    await vi.waitFor(() => expect(setSession).toHaveBeenCalledOnce());
    visibility('hidden');
    visibility('visible');
    attached();
    expect(await launch).toBe(true);
    expect(engine.getUiSnapshot().telemetry.paused).toBe(true);
    engine.setPaused(false);
    expect(engine.getUiSnapshot().telemetry.paused).toBe(false);
  });

  it('keeps station feedback after a delayed requested exit and mutes an unexpected XR end', async () => {
    const { engine, sessions, visibility, audio } = createSessionHarness();
    let interrupted = false;
    const audibleClick = vi.fn();
    audio.setInterrupted.mockImplementation((next: boolean) => { interrupted = next; });
    audio.playUiClick.mockImplementation(() => { if (!interrupted) audibleClick(); });
    Object.assign(audio, { resetRide: vi.fn() });
    Object.assign(engine, { physics: { reset: vi.fn() }, input: { resetLook: vi.fn() }, syncRigToSpline: vi.fn() });

    expect(await engine.startXrSession('immersive-vr')).toBe(true);
    const requested = sessions[0]!;
    let finishExit!: () => void;
    requested.end = () => new Promise<void>((resolve) => {
      finishExit = () => { requested.dispatchEvent(new Event('end')); resolve(); };
    });
    engine.returnToStation();
    expect(engine.getUiSnapshot()).toMatchObject({ atStation: true, xrSessionMode: 'immersive-vr' });
    // The runtime can hide the ending session before the ordinary window is back.
    visibility('hidden', requested);
    finishExit();
    audibleClick.mockClear();
    engine.setLocale('en-US');
    expect(engine.getUiSnapshot()).toMatchObject({ atStation: true, xrSessionMode: 'none', locale: 'en-US' });
    expect(audibleClick).toHaveBeenCalledOnce();

    expect(await engine.startXrSession('immersive-ar')).toBe(true);
    sessions[1]!.dispatchEvent(new Event('end'));
    audibleClick.mockClear();
    engine.setLocale('zh-CN');
    expect(engine.getUiSnapshot()).toMatchObject({ atStation: false, xrSessionMode: 'none', telemetry: { paused: true } });
    expect(audibleClick).not.toHaveBeenCalled();
  });

  it('cuts the audio output without a render frame and preserves the rider’s mute setting', () => {
    const audio = new ProceduralAudioEngine();
    const gain = { setValueAtTime: vi.fn(), cancelScheduledValues: vi.fn(), setTargetAtTime: vi.fn() };
    Object.assign(audio, { ctx: { currentTime: 4, state: 'running' }, masterGain: { gain } });
    audio.setInterrupted(true);
    expect(gain.cancelScheduledValues).toHaveBeenCalledWith(4);
    expect(gain.setValueAtTime).toHaveBeenCalledWith(0, 4);
    expect(audio.isMuted()).toBe(false);
    audio.setMuted(true);
    audio.setMuted(false);
    expect(gain.setTargetAtTime).not.toHaveBeenCalledWith(0.65, 4, 0.04);
    audio.setInterrupted(false);
    expect(gain.setTargetAtTime).toHaveBeenCalledWith(0.65, 4, 0.04);
    audio.setMuted(true);
    audio.setInterrupted(true);
    gain.setTargetAtTime.mockClear();
    audio.setInterrupted(false);
    expect(audio.isMuted()).toBe(true);
    expect(gain.setTargetAtTime).not.toHaveBeenCalledWith(0.65, 4, 0.04);
  });
});
