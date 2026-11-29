import * as THREE from 'three';
import type { BlockCatalog, BlockDefinition } from '../catalog/blockCatalog';
import type { HandPoseState } from './handInputManager';

const MINI_BLOCK_SIZE = 0.026; // 2.6 cm cube sitting cutely on the back of the right hand
const BACK_HAND_OFFSET = 0.028; // 2.8 cm above the dorsal surface

/**
 * Displays a miniature version of the currently selected block perched on the
 * back (dorsal side) of the user's right hand.
 */
export class HandBackPreview {
  readonly mesh: THREE.Mesh;
  private readonly unsubscribe: () => void;

  constructor(private readonly catalog: BlockCatalog) {
    const geometry = new THREE.BoxGeometry(MINI_BLOCK_SIZE, MINI_BLOCK_SIZE, MINI_BLOCK_SIZE);
    const material = this.catalog.createMaterial(this.catalog.getSelectedBlock());
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'HandBackPreview';
    this.mesh.visible = false;

    this.unsubscribe = this.catalog.onSelectionChange((_index, def) => {
      this.applyBlockDefinition(def);
    });
  }

  private applyBlockDefinition(def: BlockDefinition): void {
    const oldMat = this.mesh.material as THREE.Material;
    oldMat.dispose();
    this.mesh.material = this.catalog.createMaterial(def);
  }

  update(rightHand: HandPoseState, visible: boolean): void {
    if (!visible || !rightHand.tracked) {
      this.mesh.visible = false;
      return;
    }

    this.mesh.visible = true;
    this.mesh.position
      .copy(rightHand.palmPosition)
      .addScaledVector(rightHand.backNormal, BACK_HAND_OFFSET);
    this.mesh.quaternion.copy(rightHand.handQuaternion);
  }

  dispose(): void {
    this.unsubscribe();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
