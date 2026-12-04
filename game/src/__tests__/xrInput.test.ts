import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { XrInputController } from '../core/xrInput.ts';
import { HandGestures, sampleHand } from '../core/handGestures.ts';

const space = {} as XRReferenceSpace;
function source(mode: XRTargetRayMode, hand?: XRHand) {
  return { targetRayMode: mode, handedness: hand ? 'right' : 'none', targetRaySpace: {}, hand } as XRInputSource;
}
function pose(x = 0, y = 0) {
  return {transform: {position: {x, y, z: 0}, matrix: new THREE.Matrix4().makeTranslation(x,y,0).toArray()}} as unknown as XRPose;
}

function setup() {
  vi.stubGlobal('window', new EventTarget());
  const rays = [new THREE.Group(), new THREE.Group()];
  const session = Object.assign(new EventTarget(), { inputSources: [] as XRInputSource[], visibilityState: 'visible' });
  const xr = Object.assign(new THREE.EventDispatcher(), {
    isPresenting: true, getController: (i: number) => rays[i], getSession: () => session, getReferenceSpace: () => space,
  });
  const rig = new THREE.Group();
  rig.position.set(10,0,0); rig.rotation.y = Math.PI / 2;
  const callbacks = {onFireRay: vi.fn(), onSqueezeBreach: vi.fn(), onPalmPause: vi.fn()};
  const input = new XrInputController({xr, domElement: new EventTarget()} as unknown as THREE.WebGLRenderer,
    new THREE.PerspectiveCamera(), rig, callbacks);
  xr.dispatchEvent({type: 'sessionstart'} as never);
  const frame = {getPose: vi.fn(() => pose(0,.4)), getViewerPose: () => pose(0,1.2)} as unknown as XRFrame;
  const select = (s: XRInputSource) => session.dispatchEvent(Object.assign(new Event('selectstart'), {inputSource: s, frame}));
  return {input, session, xr, frame, select, callbacks, rays};
}
afterEach(() => vi.unstubAllGlobals());

describe('WebXR intent in the moving tracking origin', () => {
  it('consumes a transient event pose even when the source was never seen in an animation frame', () => {
    const {input, callbacks, session, select, frame} = setup();
    select(source('transient-pointer'));
    expect(session.inputSources).toHaveLength(0);
    const ray = callbacks.onFireRay.mock.calls[0]![0];
    expect(ray.source).toBe('transient-pointer');
    expect(ray.origin.toArray()).toEqual([10,.4,0]);
    expect(ray.direction.x).toBeCloseTo(-1);
    expect(input.getInputState()).toMatchObject({handPinchConsumed:true, eyeGazeConsumed:true, connectedControllers:0});
    expect(frame.getPose).toHaveBeenCalledOnce();
    input.dispose(); select(source('transient-pointer'));
    expect(callbacks.onFireRay).toHaveBeenCalledOnce();
  });

  it('uses the runtime gaze ray for a hand and the viewer pose if that source disappears', () => {
    const {session, frame, select, input, callbacks} = setup();
    session.inputSources.push(source('gaze'));
    input.updateFrame(frame);
    const hand = source('tracked-pointer',new Map() as unknown as XRHand);
    select(hand);
    expect(callbacks.onFireRay.mock.calls[0]![0].source).toBe('xr-gaze');
    session.inputSources.length = 0;
    input.updateFrame(frame); select(hand);
    expect(callbacks.onFireRay.mock.calls[1]![0].source).toBe('gaze');
    expect(callbacks.onFireRay.mock.calls[1]![0].origin.y).toBeCloseTo(1.2);
  });

  it('routes controller selects and grips, clears disconnected slots and ignores obscured sessions', () => {
    const {input, session, rays, select, callbacks} = setup();
    const controller = source('tracked-pointer');
    rays[1].dispatchEvent({type:'connected',data:controller} as never);
    select(controller); session.dispatchEvent(new Event('squeezestart'));
    expect(input.getActiveAimRay().source).toBe('controller-1');
    expect(callbacks.onFireRay.mock.calls[0]![0].source).toBe('controller-1');
    expect(callbacks.onSqueezeBreach).toHaveBeenCalledOnce();
    session.visibilityState = 'visible-blurred';
    session.dispatchEvent(new Event('visibilitychange')); select(controller);
    expect(callbacks.onFireRay).toHaveBeenCalledOnce();
    rays[1].dispatchEvent({type:'disconnected',data:controller} as never);
    expect(input.getInputState().connectedControllers).toBe(0);
    expect(input.getActiveAimRay().source).toBe('gaze');
  });

  it('does not fire a transient selection whose pose is unavailable', () => {
    const {frame, select, callbacks} = setup();
    vi.mocked(frame.getPose).mockReturnValue(undefined);
    select(source('transient-pointer'));
    expect(callbacks.onFireRay).not.toHaveBeenCalled();
  });
});

describe('joint-only input', () => {
  it('recognizes short pinches, applies release hysteresis and deduplicates the first native select', () => {
    const gesture = new HandGestures();
    expect(gesture.sample(.016,false,0)).toBeUndefined();
    expect(gesture.sample(.028,false,30)).toBeUndefined();
    expect(gesture.sample(.041,false,65)).toBe('pinch');
    expect(gesture.nativePinch(80)).toBe(false);
    gesture.sample(.012,false,160);
    expect(gesture.sample(.015,false,300)).toBeUndefined();
    expect(gesture.nativePinch(310)).toBe(true);
  });

  it('requires a continuously raised, extended hand and debounces the palm until lowered', () => {
    const gesture = new HandGestures();
    const points = new Map<string, {x: number;y: number;z: number}>();
    const hand = {get:(key:string)=>key} as unknown as XRHand;
    function setHand(y:number, open:boolean) {
      points.set('wrist',{x:0,y,z:0}); points.set('thumb-tip',{x:-.065,y:y+.05,z:0});
      for (const finger of ['index','middle','ring','pinky']) {
        points.set(finger+'-finger-phalanx-proximal',{x:0,y:y+.07,z:0});
        points.set(finger+'-finger-tip',{x:.012,y:y+(open?.17:.08),z:0});
      }
    }
    const frame = {getJointPose:(joint:string)=>points.has(joint) ? {transform:{position:points.get(joint)}} : null} as unknown as XRFrame;
    const sample = (t:number)=>sampleHand(frame,hand,space,1.6,gesture,t);
    setHand(.7,true); sample(0); expect(sample(600)).toBeUndefined();
    setHand(1.4,true); sample(700); points.delete('wrist'); sample(1100);
    setHand(1.4,true); sample(1200); expect(sample(1500)).toBeUndefined();
    expect(sample(1750)).toBe('palm'); expect(sample(2450)).toBeUndefined();
    setHand(1.4,false); sample(2500); setHand(1.4,true); sample(2600);
    expect(sample(3100)).toBe('palm');
  });
});
