import * as THREE from 'three';

export type HandSide = 'left' | 'right';

export interface HandPoseState {
  tracked: boolean;
  rayOrigin: THREE.Vector3;
  rayDirection: THREE.Vector3;
  palmPosition: THREE.Vector3;
  /** Unit vector pointing OUT of the palm (WebXR -Y local axis). */
  palmNormal: THREE.Vector3;
  /** Unit vector pointing OUT of the back of the hand (WebXR +Y local axis). */
  backNormal: THREE.Vector3;
  /** Orientation of the hand back (middle-finger-metacarpal or wrist). */
  handQuaternion: THREE.Quaternion;
  /** True when the palm is facing the camera (dot > threshold). */
  palmFacingDot: number;
  isPinching: boolean;
}

export interface HandInputCallbacks {
  onPinchStart?: (side: HandSide) => void;
}

const PINCH_START_DISTANCE = 0.022; // 2.2 cm
const PINCH_END_DISTANCE = 0.036;   // 3.6 cm
const PINCH_DEBOUNCE_MS = 180;
const DEFAULT_RAY_LENGTH = 0.22; // Short 22cm pointer ray to minimize visual parallax mismatch

const LOCAL_PALM_NORMAL = new THREE.Vector3(0, -1, 0);
const LOCAL_BACK_NORMAL = new THREE.Vector3(0, 1, 0);
const LOCAL_FORWARD = new THREE.Vector3(0, 0, -1);

function createEmptyHandState(): HandPoseState {
  return {
    tracked: false,
    rayOrigin: new THREE.Vector3(),
    rayDirection: new THREE.Vector3(0, 0, -1),
    palmPosition: new THREE.Vector3(),
    palmNormal: new THREE.Vector3(0, -1, 0),
    backNormal: new THREE.Vector3(0, 1, 0),
    handQuaternion: new THREE.Quaternion(),
    palmFacingDot: -1,
    isPinching: false,
  };
}

/**
 * Tracks left & right WebXR hands, visualizes laser rays, detects pinch clicks
 * (via both XRSession selectstart and joint-distance fallback), and computes
 * palm-facing orientation using WebXR standard joint axes.
 */
export class HandInputManager {
  readonly group = new THREE.Group();
  readonly left: HandPoseState = createEmptyHandState();
  readonly right: HandPoseState = createEmptyHandState();

  private readonly leftRayLine: THREE.Line;
  private readonly rightRayLine: THREE.Line;
  private readonly lastPinchTime: Record<HandSide, number> = { left: 0, right: 0 };
  private readonly jointPinchActive: Record<HandSide, boolean> = { left: false, right: false };

  private session: XRSession | null = null;
  private readonly tempVecA = new THREE.Vector3();
  private readonly tempVecB = new THREE.Vector3();
  private readonly tempCameraPos = new THREE.Vector3();
  private readonly tempToCamera = new THREE.Vector3();
  private readonly tempQuat = new THREE.Quaternion();

  constructor(private readonly callbacks: HandInputCallbacks = {}) {
    this.group.name = 'HandInputRays';
    this.rightRayLine = this.createRayLine(0x00e5ff); // Cyan for right (place)
    this.leftRayLine = this.createRayLine(0xff5252);  // Red-orange for left (delete)
    this.group.add(this.rightRayLine, this.leftRayLine);
  }

  private createRayLine(colorHex: number): THREE.Line {
    const geometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, -1),
    ]);
    const material = new THREE.LineBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.85,
    });
    const line = new THREE.Line(geometry, material);
    line.visible = false;
    line.frustumCulled = false;
    return line;
  }

  attachSession(session: XRSession): void {
    this.detachSession();
    this.session = session;
    session.addEventListener('selectstart', this.handleSelectStart);
  }

  detachSession(): void {
    if (this.session) {
      this.session.removeEventListener('selectstart', this.handleSelectStart);
      this.session = null;
    }
    this.left.tracked = false;
    this.right.tracked = false;
    this.leftRayLine.visible = false;
    this.rightRayLine.visible = false;
  }

  private readonly handleSelectStart = (event: XRInputSourceEvent): void => {
    const handedness = event.inputSource.handedness;
    if (handedness === 'left' || handedness === 'right') {
      this.emitPinch(handedness);
    }
  };

  private emitPinch(side: HandSide): void {
    const now = performance.now();
    if (now - this.lastPinchTime[side] < PINCH_DEBOUNCE_MS) {
      return;
    }
    this.lastPinchTime[side] = now;
    this.callbacks.onPinchStart?.(side);
  }

  /**
   * Update hand poses and ray visuals for the current WebXR frame.
   */
  update(
    frame: XRFrame,
    refSpace: XRReferenceSpace,
    camera: THREE.Camera,
    options: { showRightRay: boolean; showLeftRay: boolean; rightRayLength?: number; leftRayLength?: number },
  ): void {
    this.left.tracked = false;
    this.right.tracked = false;

    camera.getWorldPosition(this.tempCameraPos);

    for (const source of frame.session.inputSources) {
      if (source.handedness !== 'left' && source.handedness !== 'right') {
        continue;
      }
      const side: HandSide = source.handedness;
      const state = side === 'right' ? this.right : this.left;

      // 1. Ray pose from targetRaySpace
      const rayPose = frame.getPose(source.targetRaySpace, refSpace);
      if (rayPose) {
        state.tracked = true;
        const p = rayPose.transform.position;
        const q = rayPose.transform.orientation;
        state.rayOrigin.set(p.x, p.y, p.z);
        this.tempQuat.set(q.x, q.y, q.z, q.w);
        state.rayDirection.copy(LOCAL_FORWARD).applyQuaternion(this.tempQuat).normalize();
      }

      // 2. Hand joint poses (XRHand)
      if (source.hand && frame.getJointPose) {
        const metaJoint =
          source.hand.get('middle-finger-metacarpal') ?? source.hand.get('wrist');
        const metaPose = metaJoint ? frame.getJointPose(metaJoint, refSpace) : undefined;

        if (metaPose) {
          state.tracked = true;
          const mp = metaPose.transform.position;
          const mq = metaPose.transform.orientation;
          state.palmPosition.set(mp.x, mp.y, mp.z);
          state.handQuaternion.set(mq.x, mq.y, mq.z, mq.w);

          // WebXR Hand Tracking spec: -Y is palmar (palm), +Y is dorsal (back of hand)
          state.palmNormal.copy(LOCAL_PALM_NORMAL).applyQuaternion(state.handQuaternion).normalize();
          state.backNormal.copy(LOCAL_BACK_NORMAL).applyQuaternion(state.handQuaternion).normalize();

          this.tempToCamera.subVectors(this.tempCameraPos, state.palmPosition).normalize();
          state.palmFacingDot = state.palmNormal.dot(this.tempToCamera);
        } else {
          state.palmFacingDot = -1;
        }

        // Joint-distance pinch fallback (if selectstart wasn't fired)
        const thumbTip = source.hand.get('thumb-tip');
        const indexTip = source.hand.get('index-finger-tip');
        if (thumbTip && indexTip) {
          const thumbPose = frame.getJointPose(thumbTip, refSpace);
          const indexPose = frame.getJointPose(indexTip, refSpace);
          if (thumbPose && indexPose) {
            this.tempVecA.set(
              thumbPose.transform.position.x,
              thumbPose.transform.position.y,
              thumbPose.transform.position.z,
            );
            this.tempVecB.set(
              indexPose.transform.position.x,
              indexPose.transform.position.y,
              indexPose.transform.position.z,
            );
            const dist = this.tempVecA.distanceTo(this.tempVecB);

            if (!this.jointPinchActive[side] && dist < PINCH_START_DISTANCE) {
              this.jointPinchActive[side] = true;
              state.isPinching = true;
              this.emitPinch(side);
            } else if (this.jointPinchActive[side] && dist > PINCH_END_DISTANCE) {
              this.jointPinchActive[side] = false;
              state.isPinching = false;
            }
          }
        }
      } else {
        state.palmFacingDot = -1;
      }
    }

    this.updateRayVisual(
      this.rightRayLine,
      this.right,
      options.showRightRay,
      options.rightRayLength ?? DEFAULT_RAY_LENGTH,
    );
    this.updateRayVisual(
      this.leftRayLine,
      this.left,
      options.showLeftRay,
      options.leftRayLength ?? DEFAULT_RAY_LENGTH,
    );
  }

  private updateRayVisual(
    line: THREE.Line,
    state: HandPoseState,
    show: boolean,
    length: number,
  ): void {
    if (!show || !state.tracked) {
      line.visible = false;
      return;
    }
    line.visible = true;
    const posAttr = line.geometry.getAttribute('position') as THREE.BufferAttribute;
    posAttr.setXYZ(0, state.rayOrigin.x, state.rayOrigin.y, state.rayOrigin.z);
    posAttr.setXYZ(
      1,
      state.rayOrigin.x + state.rayDirection.x * length,
      state.rayOrigin.y + state.rayDirection.y * length,
      state.rayOrigin.z + state.rayDirection.z * length,
    );
    posAttr.needsUpdate = true;
  }

  dispose(): void {
    this.detachSession();
    this.leftRayLine.geometry.dispose();
    (this.leftRayLine.material as THREE.Material).dispose();
    this.rightRayLine.geometry.dispose();
    (this.rightRayLine.material as THREE.Material).dispose();
  }
}
