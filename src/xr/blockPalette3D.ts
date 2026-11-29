import * as THREE from 'three';
import {
  BlockCatalog,
  PALETTE_COLS,
  PALETTE_ROWS,
  PALETTE_SIZE,
} from '../catalog/blockCatalog';
import type { HandPoseState } from './handInputManager';

const OPEN_DOT_THRESHOLD = 0.62;
const CLOSE_DOT_THRESHOLD = 0.35;
const OPEN_HOLD_MS = 160;
const CLOSE_HOLD_MS = 260;
const POST_CLOSE_COOLDOWN_MS = 350;

const CELL_SPACING = 0.068;     // 6.8 cm between slot centers
const CUBE_SIZE = 0.042;        // 4.2 cm preview cubes
const HAND_MOVE_RANGE = 0.14;   // +/- 14 cm hand movement spans the 4x4 grid

/**
 * 3D 4x4 spatial block palette:
 * - Opens fixed in world space when the right palm faces the user.
 * - Moving the right palm up/down/left/right shifts the highlighted slot.
 * - Right pinch confirms selection and closes the palette.
 * - Turning the palm away cancels and closes the palette.
 */
export class BlockPalette3D {
  readonly group = new THREE.Group();

  private isOpen = false;
  private highlightedCol = 0;
  private highlightedRow = 0;

  private readonly anchorHandPos = new THREE.Vector3();
  private readonly paletteRightAxis = new THREE.Vector3(1, 0, 0);
  private readonly paletteUpAxis = new THREE.Vector3(0, 1, 0);

  private readonly slotMeshes: THREE.Mesh[] = [];
  private readonly highlightFrame: THREE.LineSegments;
  private readonly panelMesh: THREE.Mesh;

  private openHoldSince: number | null = null;
  private closeHoldSince: number | null = null;
  private closedAt = 0;

  private readonly tempDelta = new THREE.Vector3();
  private readonly tempCamPos = new THREE.Vector3();
  private readonly tempCamDir = new THREE.Vector3();

  constructor(private readonly catalog: BlockCatalog) {
    this.group.name = 'BlockPalette3D';
    this.group.visible = false;

    const panelWidth = CELL_SPACING * PALETTE_COLS + 0.035;
    const panelHeight = CELL_SPACING * PALETTE_ROWS + 0.035;

    // Translucent backing plate for readability on optical see-through lenses
    const panelGeo = new THREE.PlaneGeometry(panelWidth, panelHeight);
    const panelMat = new THREE.MeshBasicMaterial({
      color: 0x0f172a,
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
    });
    this.panelMesh = new THREE.Mesh(panelGeo, panelMat);
    this.panelMesh.position.z = -0.025;
    this.group.add(this.panelMesh);

    // Subtle border around panel
    const borderEdges = new THREE.EdgesGeometry(panelGeo);
    const borderMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.7,
    });
    const border = new THREE.LineSegments(borderEdges, borderMat);
    border.position.z = -0.024;
    this.group.add(border);

    // 16 mini block slots
    const cubeGeo = new THREE.BoxGeometry(CUBE_SIZE, CUBE_SIZE, CUBE_SIZE);
    const slots = this.catalog.getSlots();

    for (let i = 0; i < PALETTE_SIZE; i++) {
      const col = i % PALETTE_COLS;
      const row = Math.floor(i / PALETTE_COLS);
      const def = slots[i];
      const mat = this.catalog.createMaterial(def);
      const mesh = new THREE.Mesh(cubeGeo, mat);
      const pos = this.slotLocalPosition(col, row);
      mesh.position.copy(pos);
      this.slotMeshes.push(mesh);
      this.group.add(mesh);
    }

    // Highlight frame around currently focused slot
    const frameGeo = new THREE.EdgesGeometry(
      new THREE.BoxGeometry(CUBE_SIZE * 1.32, CUBE_SIZE * 1.32, CUBE_SIZE * 1.32),
    );
    const frameMat = new THREE.LineBasicMaterial({
      color: 0x00f5ff,
      transparent: true,
      opacity: 1,
    });
    this.highlightFrame = new THREE.LineSegments(frameGeo, frameMat);
    this.group.add(this.highlightFrame);

    this.syncHighlightVisual();
  }

  private slotLocalPosition(col: number, row: number): THREE.Vector3 {
    const x = (col - (PALETTE_COLS - 1) / 2) * CELL_SPACING;
    const y = ((PALETTE_ROWS - 1) / 2 - row) * CELL_SPACING;
    return new THREE.Vector3(x, y, 0.008);
  }

  getIsOpen(): boolean {
    return this.isOpen;
  }

  /**
   * Returns true briefly after closing to avoid accidental block placement on confirm pinch.
   */
  isInCooldown(now = performance.now()): boolean {
    return now - this.closedAt < POST_CLOSE_COOLDOWN_MS;
  }

  /**
   * Update palette open/close state and cursor from the right hand pose (XR mode).
   */
  updateFromHand(rightHand: HandPoseState, camera: THREE.Camera, now = performance.now()): void {
    if (!rightHand.tracked) {
      this.openHoldSince = null;
      if (this.isOpen) {
        this.close(now);
      }
      return;
    }

    if (!this.isOpen) {
      if (now - this.closedAt < POST_CLOSE_COOLDOWN_MS) {
        this.openHoldSince = null;
        return;
      }

      if (rightHand.palmFacingDot >= OPEN_DOT_THRESHOLD) {
        if (this.openHoldSince === null) {
          this.openHoldSince = now;
        } else if (now - this.openHoldSince >= OPEN_HOLD_MS) {
          this.openAtHand(rightHand.palmPosition, camera);
          this.openHoldSince = null;
        }
      } else {
        this.openHoldSince = null;
      }
      return;
    }

    // Palette is open: check palm-away cancel
    if (rightHand.palmFacingDot < CLOSE_DOT_THRESHOLD) {
      if (this.closeHoldSince === null) {
        this.closeHoldSince = now;
      } else if (now - this.closeHoldSince >= CLOSE_HOLD_MS) {
        this.close(now);
        this.closeHoldSince = null;
        return;
      }
    } else {
      this.closeHoldSince = null;
    }

    // Map hand displacement relative to anchor onto 4x4 grid
    this.tempDelta.subVectors(rightHand.palmPosition, this.anchorHandPos);
    const dx = this.tempDelta.dot(this.paletteRightAxis);
    const dy = this.tempDelta.dot(this.paletteUpAxis);

    const baseIndex = this.catalog.getSelectedIndex();
    const baseCol = baseIndex % PALETTE_COLS;
    const baseRow = Math.floor(baseIndex / PALETTE_COLS);

    const stepX = (HAND_MOVE_RANGE * 2) / PALETTE_COLS;
    const stepY = (HAND_MOVE_RANGE * 2) / PALETTE_ROWS;

    const col = THREE.MathUtils.clamp(baseCol + Math.round(dx / stepX), 0, PALETTE_COLS - 1);
    const row = THREE.MathUtils.clamp(baseRow - Math.round(dy / stepY), 0, PALETTE_ROWS - 1);

    if (col !== this.highlightedCol || row !== this.highlightedRow) {
      this.highlightedCol = col;
      this.highlightedRow = row;
      this.syncHighlightVisual();
    }

    // Gentle idle spin on the highlighted cube for polish
    const idx = this.getHighlightedIndex();
    this.slotMeshes[idx].rotation.y += 0.03;
  }

  /**
   * Open the palette fixed in front of the camera near the right hand.
   */
  openAtHand(handPos: THREE.Vector3, camera: THREE.Camera): void {
    this.anchorHandPos.copy(handPos);
    camera.getWorldPosition(this.tempCamPos);
    camera.getWorldDirection(this.tempCamDir);

    // Place palette slightly in front of the hand toward the viewing plane
    const palettePos = handPos.clone().addScaledVector(this.tempCamDir, 0.14);
    this.group.position.copy(palettePos);
    this.group.lookAt(this.tempCamPos);
    this.group.updateMatrixWorld(true);

    // Extract palette local Right (+X) and Up (+Y) world vectors
    this.paletteRightAxis.set(1, 0, 0).applyQuaternion(this.group.quaternion).normalize();
    this.paletteUpAxis.set(0, 1, 0).applyQuaternion(this.group.quaternion).normalize();

    this.resetHighlightToSelected();
    this.refreshSlotMaterials();
    this.isOpen = true;
    this.group.visible = true;
  }

  /**
   * Open the palette in front of the camera (used by Desktop Preview mode).
   */
  openInFrontOfCamera(camera: THREE.Camera): void {
    camera.getWorldPosition(this.tempCamPos);
    camera.getWorldDirection(this.tempCamDir);

    this.group.position.copy(this.tempCamPos).addScaledVector(this.tempCamDir, 0.55);
    this.group.lookAt(this.tempCamPos);
    this.resetHighlightToSelected();
    this.refreshSlotMaterials();
    this.isOpen = true;
    this.group.visible = true;
  }

  /**
   * Move cursor discretely (for Desktop Preview keyboard controls).
   */
  moveCursor(dCol: number, dRow: number): void {
    if (!this.isOpen) return;
    this.highlightedCol = (this.highlightedCol + dCol + PALETTE_COLS) % PALETTE_COLS;
    this.highlightedRow = (this.highlightedRow + dRow + PALETTE_ROWS) % PALETTE_ROWS;
    this.syncHighlightVisual();
  }

  getHighlightedIndex(): number {
    return this.highlightedRow * PALETTE_COLS + this.highlightedCol;
  }

  /**
   * Confirm the highlighted block and close the palette.
   */
  confirmSelection(now = performance.now()): void {
    if (!this.isOpen) return;
    const index = this.getHighlightedIndex();
    this.catalog.selectByIndex(index);
    this.close(now);
  }

  close(now = performance.now()): void {
    this.isOpen = false;
    this.group.visible = false;
    this.closedAt = now;
    this.openHoldSince = null;
    this.closeHoldSince = null;
  }

  private resetHighlightToSelected(): void {
    const idx = this.catalog.getSelectedIndex();
    this.highlightedCol = idx % PALETTE_COLS;
    this.highlightedRow = Math.floor(idx / PALETTE_COLS);
    this.syncHighlightVisual();
  }

  private refreshSlotMaterials(): void {
    const slots = this.catalog.getSlots();
    for (let i = 0; i < this.slotMeshes.length; i++) {
      const mesh = this.slotMeshes[i];
      const oldMat = mesh.material as THREE.Material;
      oldMat.dispose();
      mesh.material = this.catalog.createMaterial(slots[i]);
    }
  }

  private syncHighlightVisual(): void {
    const activeIndex = this.getHighlightedIndex();
    for (let i = 0; i < this.slotMeshes.length; i++) {
      const mesh = this.slotMeshes[i];
      if (i === activeIndex) {
        mesh.scale.setScalar(1.22);
      } else {
        mesh.scale.setScalar(1.0);
        mesh.rotation.set(0.25, 0.35, 0);
      }
    }
    const targetPos = this.slotLocalPosition(this.highlightedCol, this.highlightedRow);
    this.highlightFrame.position.copy(targetPos);
  }

  dispose(): void {
    for (const mesh of this.slotMeshes) {
      (mesh.material as THREE.Material).dispose();
    }
    if (this.slotMeshes[0]) {
      this.slotMeshes[0].geometry.dispose();
    }
    this.panelMesh.geometry.dispose();
    (this.panelMesh.material as THREE.Material).dispose();
    this.highlightFrame.geometry.dispose();
    (this.highlightFrame.material as THREE.Material).dispose();
  }
}
