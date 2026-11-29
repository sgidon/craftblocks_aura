import * as THREE from 'three';
import { BlockCatalog } from '../catalog/blockCatalog';
import { BlockWorld } from '../world/blockWorld';
import { HitTestSurface, solveDeleteTarget, solvePlacement } from '../world/placementSolver';
import { BlockPalette3D } from './blockPalette3D';
import { HandBackPreview } from './handBackPreview';
import { HandInputManager, HandSide } from './handInputManager';

export interface XRAppCallbacks {
  onSessionStart?: () => void;
  onSessionEnd?: () => void;
}

const LOCAL_UP = new THREE.Vector3(0, 1, 0);

/**
 * Main Three.js + WebXR application controller.
 * Supports XREAL AURA WebXR immersive-ar (hand tracking + hit-test).
 */
export class XRApp {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly catalog: BlockCatalog;
  private readonly world: BlockWorld;
  private readonly handInput: HandInputManager;
  private readonly palette: BlockPalette3D;
  private readonly handBackPreview: HandBackPreview;

  private readonly rightRaycaster = new THREE.Raycaster();
  private readonly leftRaycaster = new THREE.Raycaster();

  private mode: 'idle' | 'ar' = 'idle';
  private activeSession: XRSession | null = null;
  private hitTestSource: XRHitTestSource | null = null;
  private hitTestInputSource: XRInputSource | null = null;
  private hitTestPendingFor: XRInputSource | null = null;

  private readonly tempHitPos = new THREE.Vector3();
  private readonly tempHitQuat = new THREE.Quaternion();
  private readonly tempHitNormal = new THREE.Vector3();

  constructor(
    container: HTMLElement,
    private readonly callbacks: XRAppCallbacks = {},
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.xr.enabled = true;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      70,
      window.innerWidth / window.innerHeight,
      0.01,
      30,
    );

    // Balanced lighting for optical see-through clarity
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x64748b, 1.15);
    this.scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.9);
    dirLight.position.set(2, 4, 3);
    this.scene.add(dirLight);

    this.catalog = new BlockCatalog();
    this.catalog.preloadTextures();
    this.world = new BlockWorld(this.catalog);
    this.scene.add(this.world.group);

    this.palette = new BlockPalette3D(this.catalog);
    this.scene.add(this.palette.group);

    this.handBackPreview = new HandBackPreview(this.catalog);
    this.scene.add(this.handBackPreview.mesh);

    this.handInput = new HandInputManager({
      onPinchStart: (side) => this.handlePinch(side),
    });
    this.scene.add(this.handInput.group);

    window.addEventListener('resize', this.handleResize);
  }

  async isImmersiveArSupported(): Promise<boolean> {
    if (!navigator.xr) return false;
    try {
      return await navigator.xr.isSessionSupported('immersive-ar');
    } catch {
      return false;
    }
  }

  async startArSession(): Promise<void> {
    if (!navigator.xr) {
      throw new Error('WebXR is not available');
    }

    const sessionInit: XRSessionInit = {
      optionalFeatures: ['hand-tracking', 'hit-test', 'local-floor', 'bounded-floor'],
    };

    const session = await navigator.xr.requestSession('immersive-ar', sessionInit);
    this.activeSession = session;
    this.mode = 'ar';
    this.hitTestSource = null;
    this.hitTestInputSource = null;
    this.hitTestPendingFor = null;
    this.scene.background = null;

    session.addEventListener('end', this.handleSessionEnd);
    this.handInput.attachSession(session);

    await this.renderer.xr.setSession(session);
    this.renderer.setAnimationLoop(this.renderLoop);
    this.callbacks.onSessionStart?.();
  }

  stop(): void {
    if (this.activeSession) {
      void this.activeSession.end();
      return;
    }
    this.cleanupSessionState();
  }

  private readonly handleSessionEnd = (): void => {
    this.cleanupSessionState();
  };

  private cleanupSessionState(): void {
    this.renderer.setAnimationLoop(null);
    if (this.activeSession) {
      this.activeSession.removeEventListener('end', this.handleSessionEnd);
      this.activeSession = null;
    }
    this.hitTestSource?.cancel();
    this.hitTestSource = null;
    this.hitTestInputSource = null;
    this.hitTestPendingFor = null;
    this.handInput.detachSession();
    this.palette.close();
    this.world.setPlacementPreview(null);
    this.world.setDeleteTarget(null);
    this.handBackPreview.mesh.visible = false;
    this.mode = 'idle';
    this.callbacks.onSessionEnd?.();
  }

  private handlePinch(side: HandSide): void {
    if (this.mode !== 'ar') return;

    if (side === 'left') {
      if (this.palette.getIsOpen()) {
        this.palette.confirmSelection();
        return;
      }
      if (this.palette.isInCooldown()) {
        return;
      }
      this.world.deleteBlock();
      return;
    }

    if (side === 'right') {
      if (this.palette.getIsOpen()) return;
      const coord = this.world.getPlacementPreviewCoord();
      if (coord) {
        this.world.placeBlock(coord);
      }
    }
  }

  private readonly renderLoop = (_time: number, frame?: XRFrame): void => {
    if (this.mode === 'ar' && frame) {
      this.updateArFrame(frame);
    }

    this.renderer.render(this.scene, this.camera);
  };

  private updateArFrame(frame: XRFrame): void {
    const refSpace = this.renderer.xr.getReferenceSpace();
    if (!refSpace) return;

    // Ensure hit-test source tracks the right hand's targetRaySpace (not viewer gaze)
    this.syncRightHandHitTestSource(frame);

    const paletteOpen = this.palette.getIsOpen();

    // Update hand tracking states
    this.handInput.update(frame, refSpace, this.camera, {
      showRightRay: !paletteOpen,
      showLeftRay: !paletteOpen,
    });

    // Update 4x4 spatial palette state from left palm (avoids OS right-hand system gesture)
    this.palette.updateFromHand(this.handInput.left, this.camera);

    // Update mini block on the back of the left hand
    this.handBackPreview.update(this.handInput.left, !this.palette.getIsOpen());

    if (this.palette.getIsOpen()) {
      this.world.setPlacementPreview(null);
      this.world.setDeleteTarget(null);
      return;
    }

    // Solve right-hand placement (hybrid: block face > hit-test > mid-air)
    if (this.handInput.right.tracked) {
      this.rightRaycaster.set(
        this.handInput.right.rayOrigin,
        this.handInput.right.rayDirection,
      );
      const hitSurface = this.sampleHitTestSurface(frame, refSpace);
      const placement = solvePlacement(this.rightRaycaster, this.world, hitSurface);
      this.world.setPlacementPreview(placement?.coord ?? null);
    } else {
      this.world.setPlacementPreview(null);
    }

    // Solve left-hand deletion target
    if (this.handInput.left.tracked) {
      this.leftRaycaster.set(
        this.handInput.left.rayOrigin,
        this.handInput.left.rayDirection,
      );
      const deleteHit = solveDeleteTarget(this.leftRaycaster, this.world);
      this.world.setDeleteTarget(deleteHit?.mesh ?? null);
    } else {
      this.world.setDeleteTarget(null);
    }
  }

  private syncRightHandHitTestSource(frame: XRFrame): void {
    const session = this.activeSession;
    if (!session || !session.requestHitTestSource) return;

    let rightSource: XRInputSource | null = null;
    for (const source of frame.session.inputSources) {
      if (source.handedness === 'right') {
        rightSource = source;
        break;
      }
    }

    if (!rightSource) {
      return;
    }

    if (this.hitTestInputSource === rightSource || this.hitTestPendingFor === rightSource) {
      return;
    }

    this.hitTestSource?.cancel();
    this.hitTestSource = null;
    this.hitTestInputSource = null;
    this.hitTestPendingFor = rightSource;

    void this.initRightHandHitTestSource(session, rightSource);
  }

  private async initRightHandHitTestSource(
    session: XRSession,
    rightSource: XRInputSource,
  ): Promise<void> {
    try {
      if (!session.requestHitTestSource) return;
      const source = await session.requestHitTestSource({ space: rightSource.targetRaySpace });
      if (this.activeSession !== session || this.hitTestPendingFor !== rightSource) {
        source?.cancel();
        return;
      }
      this.hitTestSource = source ?? null;
      this.hitTestInputSource = rightSource;
      this.hitTestPendingFor = null;
    } catch {
      // Hit-test for targetRaySpace not supported; mid-air fallback handles placement
      if (this.hitTestPendingFor === rightSource) {
        this.hitTestPendingFor = null;
      }
      this.hitTestSource = null;
    }
  }

  private sampleHitTestSurface(
    frame: XRFrame,
    refSpace: XRReferenceSpace,
  ): HitTestSurface | null {
    if (!this.hitTestSource) return null;

    const results = frame.getHitTestResults(this.hitTestSource);
    if (results.length === 0) return null;

    const pose = results[0].getPose(refSpace);
    if (!pose) return null;

    const p = pose.transform.position;
    const q = pose.transform.orientation;
    this.tempHitPos.set(p.x, p.y, p.z);
    this.tempHitQuat.set(q.x, q.y, q.z, q.w);
    this.tempHitNormal.copy(LOCAL_UP).applyQuaternion(this.tempHitQuat).normalize();

    return {
      position: this.tempHitPos,
      normal: this.tempHitNormal,
    };
  }

  private readonly handleResize = (): void => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };

  dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.stop();
    this.handInput.dispose();
    this.palette.dispose();
    this.handBackPreview.dispose();
    this.world.dispose();
    this.renderer.dispose();
  }
}
