import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NeonCoasterEngine } from '../core/gameEngine.ts';
import {
  GamepadHapticBus,
  HAPTIC_PATTERNS,
  XrInputController,
  type HapticEventName,
  type WebXrHapticActuator,
} from '../core/xrInput.ts';

function makePulseActuator(): WebXrHapticActuator & { pulse: ReturnType<typeof vi.fn> } {
  return { pulse: vi.fn((_intensity: number, _durationMs: number) => true) };
}

function makeGamepad(
  actuators: ReadonlyArray<WebXrHapticActuator | null> = [],
  extra: Record<string, unknown> = {},
) {
  return { connected: true, hapticActuators: actuators, ...extra };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('T19 GamepadHapticBus capability detection and patterns', () => {
  it('fires the tuned pattern on every pulse-capable actuator with strength and duration', () => {
    const left = makePulseActuator();
    const right = makePulseActuator();
    const bus = new GamepadHapticBus(() => [makeGamepad([left]), makeGamepad([right])]);

    expect(bus.isSupported()).toBe(true);
    const fired = bus.trigger('shot_hit');

    expect(fired).toBe(2);
    expect(left.pulse).toHaveBeenCalledOnce();
    expect(right.pulse).toHaveBeenCalledOnce();
    const pattern = HAPTIC_PATTERNS.shot_hit;
    expect(left.pulse).toHaveBeenCalledWith(pattern.intensity, pattern.durationMs);
    expect(pattern.intensity).toBeGreaterThan(0);
    expect(pattern.intensity).toBeLessThanOrEqual(1);
    expect(pattern.durationMs).toBeGreaterThan(0);
  });

  it('maps every required gameplay event to its own actuator pattern', () => {
    const actuator = makePulseActuator();
    const bus = new GamepadHapticBus(() => [makeGamepad([actuator])]);

    const events: HapticEventName[] = ['shot_hit', 'postmark_stamp', 'boost_gate', 'dive'];
    for (const event of events) {
      actuator.pulse.mockClear();
      bus.trigger(event);
      const pattern = HAPTIC_PATTERNS[event];
      expect(actuator.pulse, event).toHaveBeenCalledWith(pattern.intensity, pattern.durationMs);
    }

    // The four T19 headline events have distinct, sensible tactile profiles.
    expect(HAPTIC_PATTERNS.boost_gate.durationMs).toBeGreaterThan(HAPTIC_PATTERNS.shot_hit.durationMs);
    expect(HAPTIC_PATTERNS.boost_gate.intensity).toBeGreaterThan(HAPTIC_PATTERNS.shot_hit.intensity);
    expect(HAPTIC_PATTERNS.postmark_stamp.repeats).toBe(1);
    expect(HAPTIC_PATTERNS.dive.durationMs).toBeGreaterThan(HAPTIC_PATTERNS.shot_hit.durationMs);
  });

  it('degrades silently when no gamepad or actuator is available', () => {
    const empty = new GamepadHapticBus(() => []);
    expect(empty.isSupported()).toBe(false);
    expect(empty.trigger('boost_gate')).toBe(0);

    const noActuators = new GamepadHapticBus(() => [makeGamepad([]), null, undefined]);
    expect(noActuators.isSupported()).toBe(false);
    expect(noActuators.playPattern(HAPTIC_PATTERNS.dive)).toBe(0);

    // Provider throwing must not propagate into gameplay.
    const throwing = new GamepadHapticBus(() => {
      throw new Error('gamepad enumeration blocked');
    });
    expect(() => throwing.trigger('dive')).not.toThrow();
    expect(throwing.isSupported()).toBe(false);
  });

  it('skips null actuator slots and falls back to the standard playEffect API', () => {
    const pulseActuator = makePulseActuator();
    const standardActuator = {
      playEffect: vi.fn(() => Promise.resolve('complete' as const)),
    };
    const bus = new GamepadHapticBus(() => [
      makeGamepad([null, pulseActuator]),
      makeGamepad([], { vibrationActuator: standardActuator }),
    ]);

    expect(bus.getActuators().length).toBe(2);
    bus.trigger('hud_confirm');

    expect(pulseActuator.pulse).toHaveBeenCalledWith(
      HAPTIC_PATTERNS.hud_confirm.intensity,
      HAPTIC_PATTERNS.hud_confirm.durationMs,
    );
    expect(standardActuator.playEffect).toHaveBeenCalledWith(
      'dual-rumble',
      expect.objectContaining({ duration: HAPTIC_PATTERNS.hud_confirm.durationMs }),
    );
  });

  it('isolates a throwing actuator so the others still receive the pulse', () => {
    const broken = {
      pulse: vi.fn(() => {
        throw new Error('actuator gone');
      }),
    };
    const healthy = makePulseActuator();
    const bus = new GamepadHapticBus(() => [makeGamepad([broken]), makeGamepad([healthy])]);

    expect(() => bus.trigger('shot_hit')).not.toThrow();
    expect(healthy.pulse).toHaveBeenCalledOnce();
  });

  it('schedules repeat pulses and cancels pending repeats on dispose', () => {
    vi.useFakeTimers();
    const actuator = makePulseActuator();
    const bus = new GamepadHapticBus(() => [makeGamepad([actuator])]);

    bus.trigger('mail_delivered'); // immediate + repeats at 120ms and 240ms
    expect(actuator.pulse).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(120);
    expect(actuator.pulse).toHaveBeenCalledTimes(2);

    bus.dispose();
    vi.advanceTimersByTime(500);
    expect(actuator.pulse).toHaveBeenCalledTimes(2);
  });

  it('clamps out-of-range pattern values and rounds duration', () => {
    const actuator = makePulseActuator();
    const bus = new GamepadHapticBus(() => [makeGamepad([actuator])]);
    bus.playPattern({ intensity: 4, durationMs: -20 });
    expect(actuator.pulse).toHaveBeenCalledWith(1, 1);
  });
});

describe('T19 XrInputController haptic integration', () => {
  it('discovers XR session gamepad actuators and routes pulseHaptic to them', () => {
    vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
    const actuator = makePulseActuator();
    const xrGamepad = makeGamepad([actuator]);
    const session = { inputSources: [{ gamepad: xrGamepad }] };
    const controllerTargets = [new THREE.Group(), new THREE.Group()];
    const renderer = {
      xr: {
        addEventListener: vi.fn(), removeEventListener: vi.fn(),
        isPresenting: false,
        getController: (i: number) => controllerTargets[i],
        getSession: () => session,
      },
      domElement: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
    } as unknown as THREE.WebGLRenderer;

    const input = new XrInputController(
      renderer,
      new THREE.PerspectiveCamera(),
      new THREE.Group(),
      { onFireRay: vi.fn(), onSqueezeBreach: vi.fn(), onPalmPause: vi.fn() },
    );

    expect(input.hasHaptics()).toBe(true);
    expect(input.pulseHaptic('boost_gate')).toBe(1);
    expect(actuator.pulse).toHaveBeenCalledWith(
      HAPTIC_PATTERNS.boost_gate.intensity,
      HAPTIC_PATTERNS.boost_gate.durationMs,
    );

    input.dispose();
  });

  it('returns zero pulses when the XR session has no gamepad haptics', () => {
    vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
    const renderer = {
      xr: {
        addEventListener: vi.fn(), removeEventListener: vi.fn(),
        isPresenting: false,
        getController: () => new THREE.Group(),
        getSession: () => ({ inputSources: [{ gamepad: { connected: true } }] }),
      },
      domElement: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
    } as unknown as THREE.WebGLRenderer;

    const input = new XrInputController(
      renderer,
      new THREE.PerspectiveCamera(),
      new THREE.Group(),
      { onFireRay: vi.fn(), onSqueezeBreach: vi.fn(), onPalmPause: vi.fn() },
    );
    expect(input.hasHaptics()).toBe(false);
    expect(input.pulseHaptic('shot_hit')).toBe(0);
    input.dispose();
  });
});

describe('T19 engine event wiring', () => {
  interface EngineHarness {
    engine: Record<string, any>;
    input: { pulseHaptic: ReturnType<typeof vi.fn> };
    world: { onTargetHit: ReturnType<typeof vi.fn> };
    audio: Record<string, ReturnType<typeof vi.fn>>;
  }

  function createEngineHarness(outcome: Record<string, unknown>): EngineHarness {
    const pulseHaptic = vi.fn((_event: HapticEventName) => 1);
    const input = { pulseHaptic };
    const world = { onTargetHit: vi.fn(() => outcome) };
    const audio = {
      unlock: vi.fn(),
      playUiClick: vi.fn(),
      playShot: vi.fn(),
      playHit: vi.fn(),
      playPostmark: vi.fn(),
      playBoost: vi.fn(),
      playBreachActivate: vi.fn(),
    };
    const engine = Object.create(NeonCoasterEngine.prototype) as Record<string, any>;
    Object.assign(engine, {
      input,
      audio,
      activeWorld: world,
      activePlugin: { theme: 'cyberpunk' },
      challengeModeId: 'arcade',
      challengeManager: { getMode: () => ({ comboWindowSec: 4.6 }) },
      physics: { applyBoost: vi.fn() },
      locale: 'zh-CN',
      elapsed: 10,
      score: 0,
      postmarks: 0,
      postmarkStampIds: new Set<string>(),
      combo: 0,
      maxCombo: 0,
      comboTimer: 0,
      breachCharge: 0.8,
      breachRemaining: 0,
      paused: false,
      lastShotHitAt: -10,
      toastMessage: null,
      toastRemaining: 0,
      uiListeners: new Set(),
      emitUiSnapshot: vi.fn(),
      showToast: vi.fn(),
      lastHapticZone: 'scenic',
      lastDiveHapticAt: -10,
    });
    return { engine, input: { pulseHaptic }, world, audio };
  }

  it('pulses shot_hit for ordinary target hits with the hit point pan', () => {
    const harness = createEngineHarness({
      id: 'drone-1', kind: 'drone', points: 150, boostImpulse: 0, breachCharge: 0.14, isBoostGate: false,
    });
    harness.engine.resolveTargetOutcome('drone-1', new THREE.Vector3(1, 2, -5), 0.3);

    expect(harness.audio.playHit).toHaveBeenCalledWith(
      'drone', 1, 0.3, expect.any(THREE.Vector3),
    );
    expect(harness.input.pulseHaptic).toHaveBeenCalledWith('shot_hit');
  });

  it('pulses postmark_stamp when a postmark board is collected', () => {
    const harness = createEngineHarness({
      id: 'postmark-1', kind: 'postmark', points: 100, boostImpulse: 0, breachCharge: 0.14, isBoostGate: false,
    });
    harness.engine.resolveTargetOutcome('postmark-1', new THREE.Vector3(0, 1, -8), 0);

    expect(harness.audio.playPostmark).toHaveBeenCalledWith(
      1, expect.any(THREE.Vector3), 0,
    );
    expect(harness.input.pulseHaptic).toHaveBeenCalledWith('postmark_stamp');
    // T23 seam: the bare stamp id (after the `postmark-` target prefix) is
    // tracked for the lifetime CollectionStore feed.
    expect(harness.engine.postmarkStampIds.has('1')).toBe(true);
  });

  it('pulses boost_gate (not shot_hit) and applies the boost impulse', () => {
    const harness = createEngineHarness({
      id: 'gate-1', kind: 'boost_gate', points: 120, boostImpulse: 14, breachCharge: 0.2, isBoostGate: true,
    });
    harness.engine.resolveTargetOutcome('gate-1', new THREE.Vector3(0, 3, -12), 0);

    expect(harness.engine.physics.applyBoost).toHaveBeenCalledWith(14, 3);
    expect(harness.audio.playBoost).toHaveBeenCalledOnce();
    expect(harness.input.pulseHaptic).toHaveBeenCalledWith('boost_gate');
    expect(harness.input.pulseHaptic).not.toHaveBeenCalledWith('shot_hit');
  });

  it('pulses mail_delivered for the dock catcher hand-off', () => {
    const harness = createEngineHarness({
      id: 'catcher-1', kind: 'mail_catcher', points: 300, boostImpulse: 0, breachCharge: 0, isBoostGate: false,
    });
    harness.engine.resolveTargetOutcome('catcher-1', new THREE.Vector3(0, 1, 0), 0);

    expect(harness.audio.playUiClick).toHaveBeenCalled();
    expect(harness.input.pulseHaptic).toHaveBeenCalledWith('mail_delivered');
  });

  it('edge-triggers the dive pulse on drop-zone entry with a cooldown', () => {
    const harness = createEngineHarness({});
    const { engine, input } = harness;

    engine.updateRideHaptics('drop');
    expect(input.pulseHaptic).toHaveBeenCalledTimes(1);
    expect(input.pulseHaptic).toHaveBeenLastCalledWith('dive');

    // Still inside the same drop zone: no repeat.
    engine.updateRideHaptics('drop');
    expect(input.pulseHaptic).toHaveBeenCalledTimes(1);

    // Leave and re-enter immediately: cooldown blocks.
    engine.updateRideHaptics('scenic');
    engine.updateRideHaptics('drop');
    expect(input.pulseHaptic).toHaveBeenCalledTimes(1);

    // After the cooldown elapses, a new drop entry fires again.
    engine.elapsed = 13;
    engine.updateRideHaptics('scenic');
    engine.updateRideHaptics('drop');
    expect(input.pulseHaptic).toHaveBeenCalledTimes(2);
  });

  it('pulses breach_activate only when slow-mo actually triggers', () => {
    const ok = createEngineHarness({});
    expect(ok.engine.triggerBreachSlowMo()).toBe(true);
    expect(ok.input.pulseHaptic).toHaveBeenCalledWith('breach_activate');
    expect(ok.audio.playBreachActivate).toHaveBeenCalledOnce();

    const blocked = createEngineHarness({});
    blocked.engine.breachCharge = 0.1;
    expect(blocked.engine.triggerBreachSlowMo()).toBe(false);
    expect(blocked.input.pulseHaptic).not.toHaveBeenCalled();
  });
});
