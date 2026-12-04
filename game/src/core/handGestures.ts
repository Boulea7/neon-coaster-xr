/** Edges are latched per physical hand. Tracking loss must never count as a release click. */
export class HandGestures {
  private pinchAt: number | null = null;
  private emitted = false;
  private openAt: number | null = null;
  private palmLatched = false;
  private nativeSelect = false;
  private lastFallback = -Infinity;

  nativePinch(now: number): boolean {
    const duplicate = !this.nativeSelect && (this.emitted || now - this.lastFallback < 180);
    this.nativeSelect = true;
    return !duplicate;
  }

  resetPose(): void {
    this.pinchAt = this.openAt = null;
    this.emitted = this.palmLatched = false;
  }

  sample(gap: number, raisedPalm: boolean, now: number): 'pinch' | 'palm' | undefined {
    if (gap < 0.022 && this.pinchAt === null) this.pinchAt = now;
    // A native select gets first use of its event-time eye ray. Joint-only runtimes
    // commit a short tap on release or a sustained pinch after a brief grace period.
    const release = gap > 0.032;
    const pinch = !this.nativeSelect && !this.emitted && this.pinchAt !== null &&
      (now - this.pinchAt >= 95 || (release && now - this.pinchAt >= 20));
    if (pinch) {
      this.emitted = true;
      this.lastFallback = now;
    }
    if (release) { this.pinchAt = null; this.emitted = false; }
    if (!raisedPalm || !release) {
      this.openAt = null;
      this.palmLatched = false;
    } else {
      this.openAt ??= now;
      if (!this.palmLatched && now - this.openAt >= 480) {
        this.palmLatched = true;
        return 'palm';
      }
    }
    return pinch ? 'pinch' : undefined;
  }
}

type Point = Pick<DOMPointReadOnly, 'x' | 'y' | 'z'>;
function distance(a: Point, b: Point): number { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }
const extendedFingers = [
  ['index-finger-phalanx-proximal', 'index-finger-tip'],
  ['middle-finger-phalanx-proximal', 'middle-finger-tip'],
  ['ring-finger-phalanx-proximal', 'ring-finger-tip'],
  ['pinky-finger-phalanx-proximal', 'pinky-finger-tip'],
] as const;

export function sampleHand(frame: XRFrame, hand: XRHand, ref: XRReferenceSpace, eyeY: number,
  gesture: HandGestures, now: number): 'pinch' | 'palm' | undefined {
  const point = (name: XRHandJoint) => {
    const joint = hand.get(name);
    return joint && frame.getJointPose?.(joint, ref)?.transform.position;
  };
  const thumb = point('thumb-tip'), index = point('index-finger-tip'), wrist = point('wrist');
  if (!thumb || !index || !wrist) { gesture.resetPose(); return; }
  const gap = distance(thumb, index);
  // A relaxed hand in the rider's lap should never pause the ride.
  const palm = gap > 0.045 && wrist.y > eyeY - 0.42 && index.y > wrist.y + 0.065 &&
    extendedFingers.every(([base, tip]) => {
      const knuckle = point(base), end = tip === 'index-finger-tip' ? index : point(tip);
      return knuckle && end && distance(wrist, end) > distance(wrist, knuckle) * 1.48;
    });
  return gesture.sample(gap, palm, now);
}
