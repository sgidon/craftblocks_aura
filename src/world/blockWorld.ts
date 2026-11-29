import * as THREE from 'three';
import type { BlockCatalog, BlockDefinition } from '../catalog/blockCatalog';

export const BLOCK_SIZE = 0.1; // 10cm cube

export interface GridCoord {
  x: number;
  y: number;
  z: number;
}

export function gridKey(coord: GridCoord): string {
  return `${coord.x},${coord.y},${coord.z}`;
}

export function worldToGrid(pos: THREE.Vector3, blockSize = BLOCK_SIZE): GridCoord {
  return {
    x: Math.round(pos.x / blockSize),
    y: Math.round(pos.y / blockSize),
    z: Math.round(pos.z / blockSize),
  };
}

export function gridToWorld(coord: GridCoord, target = new THREE.Vector3(), blockSize = BLOCK_SIZE): THREE.Vector3 {
  return target.set(coord.x * blockSize, coord.y * blockSize, coord.z * blockSize);
}

/**
 * Manages placed voxel blocks on an integer grid, preventing duplicates,
 * rendering the wireframe placement ghost, and safely highlighting delete targets.
 */
export class BlockWorld {
  readonly group = new THREE.Group();
  readonly blockSize: number;

  private readonly blocks = new Map<string, THREE.Mesh>();
  private readonly sharedGeometry: THREE.BoxGeometry;
  private readonly ghostMesh: THREE.LineSegments;
  private ghostCoord: GridCoord | null = null;

  private deleteTarget: THREE.Mesh | null = null;
  private deleteTargetSavedEmissive = new THREE.Color(0x000000);
  private deleteTargetSavedIntensity = 0;

  constructor(
    private readonly catalog: BlockCatalog,
    blockSize = BLOCK_SIZE,
  ) {
    this.blockSize = blockSize;
    this.group.name = 'BlockWorld';
    this.sharedGeometry = new THREE.BoxGeometry(blockSize, blockSize, blockSize);

    // Wireframe guide cube for placement preview
    const edges = new THREE.EdgesGeometry(this.sharedGeometry);
    const lineMaterial = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      depthTest: true,
    });
    this.ghostMesh = new THREE.LineSegments(edges, lineMaterial);
    this.ghostMesh.visible = false;
    this.ghostMesh.renderOrder = 10;
    this.group.add(this.ghostMesh);
  }

  hasBlock(coord: GridCoord): boolean {
    return this.blocks.has(gridKey(coord));
  }

  getBlockCount(): number {
    return this.blocks.size;
  }

  getBlockMeshes(): THREE.Mesh[] {
    return Array.from(this.blocks.values());
  }

  getBlockGridCoord(mesh: THREE.Object3D): GridCoord | null {
    const coord = mesh.userData.gridCoord as GridCoord | undefined;
    return coord ? { ...coord } : null;
  }

  /**
   * Update the wireframe placement preview position.
   * Automatically hides the preview if the target cell is occupied or null.
   */
  setPlacementPreview(coord: GridCoord | null): void {
    if (!coord || this.hasBlock(coord)) {
      this.ghostCoord = null;
      this.ghostMesh.visible = false;
      return;
    }
    this.ghostCoord = { ...coord };
    gridToWorld(coord, this.ghostMesh.position, this.blockSize);
    this.ghostMesh.visible = true;
  }

  getPlacementPreviewCoord(): GridCoord | null {
    return this.ghostCoord ? { ...this.ghostCoord } : null;
  }

  /**
   * Place a block at the given integer grid coordinate.
   * Returns the created Mesh, or null if the cell is already occupied.
   */
  placeBlock(coord: GridCoord, def: BlockDefinition = this.catalog.getSelectedBlock()): THREE.Mesh | null {
    const key = gridKey(coord);
    if (this.blocks.has(key)) {
      return null;
    }

    const material = this.catalog.createMaterial(def);
    const mesh = new THREE.Mesh(this.sharedGeometry, material);
    gridToWorld(coord, mesh.position, this.blockSize);
    mesh.userData.gridCoord = { ...coord };
    mesh.userData.blockId = def.id;

    this.blocks.set(key, mesh);
    this.group.add(mesh);

    // Hide ghost if it was pointing at the newly occupied cell
    if (this.ghostCoord && gridKey(this.ghostCoord) === key) {
      this.setPlacementPreview(null);
    }

    return mesh;
  }

  /**
   * Highlight a block targeted for deletion (slightly scaled up + red emissive tint).
   */
  setDeleteTarget(mesh: THREE.Mesh | null): void {
    if (this.deleteTarget === mesh) return;

    this.restoreDeleteTargetHighlight();

    if (!mesh) {
      return;
    }

    const mat = mesh.material as THREE.MeshStandardMaterial;
    this.deleteTarget = mesh;
    this.deleteTargetSavedEmissive.copy(mat.emissive);
    this.deleteTargetSavedIntensity = mat.emissiveIntensity;

    mesh.scale.setScalar(1.07);
    mat.emissive.setHex(0xff3b30);
    mat.emissiveIntensity = 0.55;
  }

  getDeleteTarget(): THREE.Mesh | null {
    return this.deleteTarget;
  }

  /**
   * Safely delete the given block (or the currently highlighted delete target).
   * Handles null targets gracefully and cleans up highlight state and GPU material.
   */
  deleteBlock(target: THREE.Mesh | null = this.deleteTarget): boolean {
    if (!target) return false;

    const coord = this.getBlockGridCoord(target);
    if (!coord) return false;

    const key = gridKey(coord);
    if (!this.blocks.has(key)) return false;

    if (this.deleteTarget === target) {
      this.restoreDeleteTargetHighlight();
    }

    this.blocks.delete(key);
    this.group.remove(target);

    if (Array.isArray(target.material)) {
      target.material.forEach((m) => m.dispose());
    } else {
      target.material.dispose();
    }

    return true;
  }

  private restoreDeleteTargetHighlight(): void {
    if (!this.deleteTarget) return;
    const mat = this.deleteTarget.material as THREE.MeshStandardMaterial;
    this.deleteTarget.scale.setScalar(1);
    mat.emissive.copy(this.deleteTargetSavedEmissive);
    mat.emissiveIntensity = this.deleteTargetSavedIntensity;
    this.deleteTarget = null;
  }

  dispose(): void {
    this.restoreDeleteTargetHighlight();
    for (const mesh of this.blocks.values()) {
      this.group.remove(mesh);
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => m.dispose());
      } else {
        mesh.material.dispose();
      }
    }
    this.blocks.clear();
    this.sharedGeometry.dispose();
    this.ghostMesh.geometry.dispose();
    (this.ghostMesh.material as THREE.Material).dispose();
  }
}
