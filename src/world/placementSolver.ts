import * as THREE from 'three';
import { BLOCK_SIZE, BlockWorld, GridCoord, worldToGrid } from './blockWorld';

export interface HitTestSurface {
  position: THREE.Vector3;
  normal: THREE.Vector3;
}

export interface PlacementResult {
  coord: GridCoord;
  source: 'block-face' | 'hit-test' | 'air';
  hitPoint: THREE.Vector3;
}

export const DEFAULT_AIR_PLACEMENT_DISTANCE = 0.85; // 85cm in front of hand ray

const tempNormalMatrix = new THREE.Matrix3();
const tempWorldNormal = new THREE.Vector3();
const tempOffsetPos = new THREE.Vector3();

/**
 * Computes the adjacent integer grid cell when a ray hits a face of an existing block.
 */
export function computeAdjacentGridCoord(
  blockCoord: GridCoord,
  worldNormal: THREE.Vector3,
): GridCoord {
  // Snap normal to the dominant axis to avoid floating-point drift on edges
  const ax = Math.abs(worldNormal.x);
  const ay = Math.abs(worldNormal.y);
  const az = Math.abs(worldNormal.z);

  if (ax >= ay && ax >= az) {
    return { x: blockCoord.x + Math.sign(worldNormal.x), y: blockCoord.y, z: blockCoord.z };
  }
  if (ay >= ax && ay >= az) {
    return { x: blockCoord.x, y: blockCoord.y + Math.sign(worldNormal.y), z: blockCoord.z };
  }
  return { x: blockCoord.x, y: blockCoord.y, z: blockCoord.z + Math.sign(worldNormal.z) };
}

/**
 * Hybrid placement solver:
 * 1. Existing block face (raycast + face normal -> adjacent grid cell)
 * 2. Real-world WebXR hit-test surface (offset by half block along normal -> grid)
 * 3. Mid-air fallback at a fixed distance along the ray -> grid
 */
export function solvePlacement(
  raycaster: THREE.Raycaster,
  world: BlockWorld,
  hitTestSurface: HitTestSurface | null = null,
  airDistance = DEFAULT_AIR_PLACEMENT_DISTANCE,
): PlacementResult | null {
  const meshes = world.getBlockMeshes();

  // 1. Check existing blocks first
  if (meshes.length > 0) {
    const intersections = raycaster.intersectObjects(meshes, false);
    if (intersections.length > 0) {
      const hit = intersections[0];
      const blockCoord = world.getBlockGridCoord(hit.object);
      if (blockCoord && hit.face) {
        tempNormalMatrix.getNormalMatrix(hit.object.matrixWorld);
        tempWorldNormal.copy(hit.face.normal).applyMatrix3(tempNormalMatrix).normalize();
        const adjacent = computeAdjacentGridCoord(blockCoord, tempWorldNormal);
        return {
          coord: adjacent,
          source: 'block-face',
          hitPoint: hit.point.clone(),
        };
      }
    }
  }

  // 2. Real-world hit-test surface (table, floor, wall)
  if (hitTestSurface) {
    tempOffsetPos
      .copy(hitTestSurface.position)
      .addScaledVector(hitTestSurface.normal, world.blockSize * 0.5);
    const coord = worldToGrid(tempOffsetPos, world.blockSize);
    // Ensure blocks on upward-facing surfaces (floor, table) never sink below the surface
    if (hitTestSurface.normal.y > 0.5) {
      coord.y = Math.ceil(tempOffsetPos.y / world.blockSize - 1e-6) || 0;
    }
    return {
      coord,
      source: 'hit-test',
      hitPoint: hitTestSurface.position.clone(),
    };
  }

  // 3. Mid-air fallback along ray
  const airPoint = raycaster.ray.origin
    .clone()
    .addScaledVector(raycaster.ray.direction, airDistance);
  return {
    coord: worldToGrid(airPoint, world.blockSize),
    source: 'air',
    hitPoint: airPoint,
  };
}

/**
 * Raycast against placed blocks to find the nearest block for deletion.
 */
export function solveDeleteTarget(
  raycaster: THREE.Raycaster,
  world: BlockWorld,
): { mesh: THREE.Mesh; point: THREE.Vector3 } | null {
  const meshes = world.getBlockMeshes();
  if (meshes.length === 0) return null;

  const intersections = raycaster.intersectObjects(meshes, false);
  if (intersections.length === 0) return null;

  const hit = intersections[0];
  return {
    mesh: hit.object as THREE.Mesh,
    point: hit.point.clone(),
  };
}

export { BLOCK_SIZE };
