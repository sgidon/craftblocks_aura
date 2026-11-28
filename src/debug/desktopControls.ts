import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { BlockWorld } from '../world/blockWorld';
import { solveDeleteTarget, solvePlacement } from '../world/placementSolver';
import type { BlockPalette3D } from '../xr/blockPalette3D';

export interface DesktopControlsCallbacks {
  onPaletteToggle?: (isOpen: boolean) => void;
}

/**
 * Fallback mouse & keyboard controller for testing CraftBlocks AURA on desktop browsers
 * without a WebXR headset:
 * - Mouse hover: aims placement wireframe (or delete highlight when holding Shift)
 * - Left click: place block (when not dragging)
 * - Right click: delete highlighted block
 * - Drag: orbit camera
 * - P key: open/close 4x4 3D palette (Arrow keys to move, Enter to confirm, Esc to cancel)
 */
export class DesktopControls {
  private readonly orbit: OrbitControls;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2(0, 0);
  private readonly floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly floorHit = new THREE.Vector3();
  private readonly floorNormal = new THREE.Vector3(0, 1, 0);

  private enabled = false;
  private pointerDownPos = { x: 0, y: 0 };
  private pointerInside = false;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly domElement: HTMLElement,
    private readonly world: BlockWorld,
    private readonly palette: BlockPalette3D,
    private readonly callbacks: DesktopControlsCallbacks = {},
  ) {
    this.orbit = new OrbitControls(camera, domElement);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.target.set(0, 0.1, 0);
    this.orbit.enabled = false;
  }

  enable(): void {
    if (this.enabled) return;
    this.enabled = true;
    this.orbit.enabled = true;
    this.camera.position.set(0.65, 0.55, 0.85);
    this.orbit.update();

    this.domElement.addEventListener('pointermove', this.onPointerMove);
    this.domElement.addEventListener('pointerdown', this.onPointerDown);
    this.domElement.addEventListener('pointerup', this.onPointerUp);
    this.domElement.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onKeyDown);
  }

  disable(): void {
    if (!this.enabled) return;
    this.enabled = false;
    this.orbit.enabled = false;

    this.domElement.removeEventListener('pointermove', this.onPointerMove);
    this.domElement.removeEventListener('pointerdown', this.onPointerDown);
    this.domElement.removeEventListener('pointerup', this.onPointerUp);
    this.domElement.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('keydown', this.onKeyDown);
  }

  update(): void {
    if (!this.enabled) return;
    this.orbit.update();

    if (this.palette.getIsOpen()) {
      this.world.setPlacementPreview(null);
      this.world.setDeleteTarget(null);
      return;
    }

    if (!this.pointerInside) return;

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);

    // Check delete target highlight
    const deleteHit = solveDeleteTarget(this.raycaster, this.world);
    this.world.setDeleteTarget(deleteHit?.mesh ?? null);

    // Solve placement using existing block face -> virtual ground plane -> mid-air
    const hitsFloor = this.raycaster.ray.intersectPlane(this.floorPlane, this.floorHit);
    const surface = hitsFloor
      ? { position: this.floorHit, normal: this.floorNormal }
      : null;

    const placement = solvePlacement(this.raycaster, this.world, surface);
    this.world.setPlacementPreview(placement?.coord ?? null);
  }

  private readonly onPointerMove = (e: PointerEvent): void => {
    const rect = this.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.pointerInside = true;
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (dist > 6) return; // Was a camera drag, not a click

    if (this.palette.getIsOpen()) {
      if (e.button === 0) {
        this.palette.confirmSelection();
        this.callbacks.onPaletteToggle?.(false);
      }
      return;
    }

    if (e.button === 0) {
      const coord = this.world.getPlacementPreviewCoord();
      if (coord) {
        this.world.placeBlock(coord);
      }
    } else if (e.button === 2) {
      this.world.deleteBlock();
    }
  };

  private readonly onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'p' || e.key === 'P') {
      if (this.palette.getIsOpen()) {
        this.palette.close();
        this.callbacks.onPaletteToggle?.(false);
      } else {
        this.palette.openInFrontOfCamera(this.camera);
        this.callbacks.onPaletteToggle?.(true);
      }
      return;
    }

    if (!this.palette.getIsOpen()) return;

    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        this.palette.moveCursor(-1, 0);
        break;
      case 'ArrowRight':
        e.preventDefault();
        this.palette.moveCursor(1, 0);
        break;
      case 'ArrowUp':
        e.preventDefault();
        this.palette.moveCursor(0, -1);
        break;
      case 'ArrowDown':
        e.preventDefault();
        this.palette.moveCursor(0, 1);
        break;
      case 'Enter':
        e.preventDefault();
        this.palette.confirmSelection();
        this.callbacks.onPaletteToggle?.(false);
        break;
      case 'Escape':
        e.preventDefault();
        this.palette.close();
        this.callbacks.onPaletteToggle?.(false);
        break;
    }
  };

  dispose(): void {
    this.disable();
    this.orbit.dispose();
  }
}
