import * as THREE from 'three';
import { BlockCatalog } from '../catalog/blockCatalog';
import { DesktopControls } from '../debug/desktopControls';
import { BlockWorld } from '../world/blockWorld';
import { HitTestSurface, solveDeleteTarget, solvePlacement } from '../world/placementSolver';
import { BlockPalette3D } from './blockPalette3D';
import { HandBackPreview } from './handBackPreview';
import { HandInputManager, HandSide } from './handInputManager';

export interface XRAppCallbacks {
  onSessionStart?: (mode: 'ar' | 'desktop') => void;
  onSessionEnd?: () => void;
  onPaletteToggle?: (isOpen: boolean) => void;
}

const LOCAL_UP = new THREE.Vector3(0, 1, 0);

/**
 * Main Three.js + WebXR application controller.
 * Supports both XREAL AURA WebXR immersive-ar (hand tracking + hit-test)
 * and a Desktop Preview fallback mode.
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
  private readonly desktopControls: DesktopControls;
  private readonly desktopGridHelper: THREE.GridHelper;

  private readonly rightRaycaster = new THREE.Raycaster();
  private readonly leftRaycaster = new THREE.Raycaster();

  private mode: 'idle' | 'ar' | 'desktop' = 'idle';
  private activeSession: XRSession | null = null;
  private hitTestSource: XRHitTestSource | null = null;
  private hitTestRequested = false;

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

    // Floor reference grid shown only in Desktop Preview mode
    this.desktopGridHelper = new THREE.GridHelper(2.4, 24, 0x38bdf8, 0x334155);
    this.desktopGridHelper.position.y = -0.05;
    this.desktopGridHelper.visible = false;
    this.scene.add(this.desktopGridHelper);

    this.desktopControls = new DesktopControls(
      this.camera,
      this.renderer.domElement,
      this.world,
      this.palette,
      { onPaletteToggle: callbacks.onPaletteToggle },
    );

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
    this.hitTestRequested = false;
    this.desktopGridHelper.visible = false;
    this.scene.background = null;
    this.desktopControls.disable();

    session.addEventListener('end', this.handleSessionEnd);
    this.handInput.attachSession(session);

    await this.renderer.xr.setSession(session);
    this.renderer.setAnimationLoop(this.renderLoop);
    this.callbacks.onSessionStart?.('ar');
  }

  startDesktopPreview(): void {
    this.mode = 'desktop';
    this.scene.background = new THREE.Color(0x0f172a);
    this.desktopGridHelper.visible = true;
    this.desktopControls.enable();

    // Seed a starter block if empty so users can immediately test adjacent placement & deletion
    if (this.world.getBlockCount() === 0) {
      this.world.placeBlock({ x: 0, y: 0, z: 0 });
    }

    this.renderer.setAnimationLoop(this.renderLoop);
    this.callbacks.onSessionStart?.('desktop');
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
    this.hitTestRequested = false;
    this.handInput.detachSession();
    this.desktopControls.disable();
    this.palette.close();
    this.world.setPlacementPreview(null);
    this.world.setDeleteTarget(null);
    this.handBackPreview.mesh.visible = false;
    this.mode = 'idle';
    this.callbacks.onSessionEnd?.();
  }

  private handlePinch(side: HandSide): void {
    if (this.mode !== 'ar') return;

    if (side === 'right') {
      if (this.palette.getIsOpen()) {
        this.palette.confirmSelection();
        return;
      }
      if (this.palette.isInCooldown()) {
        return;
      }
      const coord = this.world.getPlacementPreviewCoord();
      if (coord) {
        this.world.placeBlock(coord);
      }
      return;
    }

    if (side === 'left') {
      if (this.palette.getIsOpen()) return;
      this.world.deleteBlock();
    }
  }

  private readonly renderLoop = (_time: number, frame?: XRFrame): void => {
    if (this.mode === 'ar' && frame) {
      this.updateArFrame(frame);
    } else if (this.mode === 'desktop') {
      this.desktopControls.update();
    }

    this.renderer.render(this.scene, this.camera);
  };

  private updateArFrame(frame: XRFrame): void {
    const refSpace = this.renderer.xr.getReferenceSpace();
    if (!refSpace) return;

    // Request viewer hit-test source lazily once session starts
    if (!this.hitTestRequested && this.activeSession) {
      this.hitTestRequested = true;
      void this.initHitTestSource(this.activeSession);
    }

    const paletteOpen = this.palette.getIsOpen();

    // Update hand tracking states
    this.handInput.update(frame, refSpace, this.camera, {
      showRightRay: !paletteOpen,
      showLeftRay: !paletteOpen,
    });

    // Update 4x4 spatial palette state from right palm
    this.palette.updateFromHand(this.handInput.right, this.camera);

    // Update mini block on the back of the right hand
    this.handBackPreview.update(this.handInput.right, !this.palette.getIsOpen());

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

  private async initHitTestSource(session: XRSession): Promise<void> {
    try {
      if (!session.requestHitTestSource) return;
      const viewerSpace = await session.requestReferenceSpace('viewer');
      this.hitTestSource = (await session.requestHitTestSource({ space: viewerSpace })) ?? null;
    } catch {
      // Hit-test not supported on this device/browser; mid-air fallback handles placement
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
    this.desktopControls.dispose();
    this.renderer.dispose();
  }
}
