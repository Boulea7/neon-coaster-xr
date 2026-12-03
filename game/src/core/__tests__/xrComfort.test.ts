import { afterEach, describe, expect, it, vi } from 'vitest';
import { NeonCoasterEngine } from '../gameEngine.ts';

// Session events drive the real engine methods. A renderer stub keeps the test independent of a headset.
function createSessionHarness() {
  const session = new EventTarget();
  const end = async () => { session.dispatchEvent(new Event('end')); };
  const setSession = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { xr: { requestSession: async () => Object.assign(session, { end }) } });

  const engine: NeonCoasterEngine = Object.assign(Object.create(NeonCoasterEngine.prototype), {
    audio: { unlock: vi.fn(), playUiClick: vi.fn(), isMuted: () => false },
    renderer: { xr: { setSession } },
    activePlugin: { theme: 'cyberpunk' },
    tmpFrame: { zone: 'station' },
    buildTelemetry: () => ({}),
    uiListeners: new Set(),
    atStation: true,
    xrSessionMode: 'none',
  });
  return { engine, setSession };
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
    const { engine, setSession } = createSessionHarness();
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
  });
});
