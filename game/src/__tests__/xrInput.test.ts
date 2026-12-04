import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  IMPLEMENTED_XR_INPUT_CAPABILITIES,
  XrInputController,
} from '../core/xrInput.ts';

function createControllerHarness(session: { inputSources: unknown[] } | null = null) {
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  const controllers = [new THREE.Group(), new THREE.Group()];
  const callbacks = {
    onFireRay: vi.fn(),
    onSqueezeBreach: vi.fn(),
    onHudAction: vi.fn(),
  };
  const renderer = {
    xr: {
      isPresenting: false,
      getController: (i: number) => controllers[i],
      getSession: () => session,
    },
    domElement: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
  } as unknown as THREE.WebGLRenderer;

  const input = new XrInputController(
    renderer,
    new THREE.PerspectiveCamera(),
    new THREE.Group(),
    callbacks,
  );
  return { input, controllers, callbacks, renderer };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** THREE's EventDispatcher mutates event.target, so dispatch plain event objects. */
function emit(target: THREE.Object3D, type: string): void {
  target.dispatchEvent({ type } as never);
}

describe('T21 XR input capability honesty contract', () => {
  it('declares exactly the implemented input surface and never claims hand/eye consumption', () => {
    expect(IMPLEMENTED_XR_INPUT_CAPABILITIES).toMatchObject({
      motionControllerRay: true,
      controllerSelect: true,
      controllerSqueeze: true,
      controllerHaptics: true,
      centerGazeFallback: true,
      desktopPointerAim: true,
      handTrackingPinch: false,
      eyeTrackingAim: false,
    });
  });

  it('starts in explicit center-gaze fallback state before any controller connects', () => {
    const { input } = createControllerHarness();
    const state = input.getInputState();

    expect(state).toMatchObject({
      presenting: false,
      controllerSlots: 2,
      connectedControllers: 0,
      activeAimSource: 'gaze',
      gazeFallback: true,
      handPinchConsumed: false,
      eyeGazeConsumed: false,
    });
    expect(input.getActiveAimSource()).toBe('gaze');

    const ray = input.getActiveAimRay();
    expect(ray.source).toBe('gaze');
    expect(ray.direction.z).toBeCloseTo(-1, 5);
    input.dispose();
  });

  it('tracks controller connect/disconnect and switches the active aim source explicitly', () => {
    const { input, controllers, renderer } = createControllerHarness();
    (renderer.xr as unknown as { isPresenting: boolean }).isPresenting = true;

    emit(controllers[0]!, 'connected');
    expect(input.getInputState().connectedControllers).toBe(1);
    expect(input.getActiveAimRay().source).toBe('controller-0');
    expect(input.getInputState().activeAimSource).toBe('controller-0');
    expect(input.getInputState().gazeFallback).toBe(false);

    emit(controllers[1]!, 'connected');
    expect(input.getActiveAimRay().source).toBe('controller-1');
    expect(input.getInputState().connectedControllers).toBe(2);

    // Disconnecting the active controller falls back to the remaining one.
    emit(controllers[1]!, 'disconnected');
    expect(input.getInputState().connectedControllers).toBe(1);
    expect(input.getActiveAimRay().source).toBe('controller-0');

    // Disconnecting the last controller returns to the HMD gaze fallback.
    emit(controllers[0]!, 'disconnected');
    expect(input.getInputState().connectedControllers).toBe(0);
    expect(input.getActiveAimRay().source).toBe('gaze');
    expect(input.getInputState().gazeFallback).toBe(true);

    input.dispose();
  });

  it('routes select and squeeze controller events through the callbacks with controller rays', () => {
    const { input, controllers, callbacks, renderer } = createControllerHarness();
    (renderer.xr as unknown as { isPresenting: boolean }).isPresenting = true;
    emit(controllers[0]!, 'connected');

    emit(controllers[0]!, 'selectstart');
    expect(callbacks.onFireRay).toHaveBeenCalledOnce();
    const ray = callbacks.onFireRay.mock.calls[0]![0];
    expect(ray.source).toBe('controller-0');

    emit(controllers[0]!, 'squeezestart');
    expect(callbacks.onSqueezeBreach).toHaveBeenCalledOnce();

    input.dispose();
  });

  it('reports hand/eye API availability from the session but keeps consumed flags false', () => {
    const session = {
      inputSources: [
        { hand: {}, eyeGaze: { transform: {} } },
        { gamepad: { hapticActuators: [] } },
      ],
    };
    const { input } = createControllerHarness(session as unknown as { inputSources: unknown[] });
    const state = input.getInputState();

    expect(state.xrHandApiAvailable).toBe(true);
    expect(state.xrEyeApiAvailable).toBe(true);
    // The game does not read these sources yet (T31).
    expect(state.handPinchConsumed).toBe(false);
    expect(state.eyeGazeConsumed).toBe(false);
    expect(state.hapticsAvailable).toBe(false);
    input.dispose();
  });

  it('reports haptics availability when an XR source gamepad exposes a pulse actuator', () => {
    const pulse = vi.fn();
    const session = {
      inputSources: [{ gamepad: { hapticActuators: [{ pulse }] } }],
    };
    const { input } = createControllerHarness(session as unknown as { inputSources: unknown[] });

    expect(input.getInputState().hapticsAvailable).toBe(true);
    expect(input.pulseHaptic('shot_hit')).toBe(1);
    expect(pulse).toHaveBeenCalledWith(
      expect.any(Number),
      expect.any(Number),
    );
    input.dispose();
  });
});
