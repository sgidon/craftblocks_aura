import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  BlockCatalog,
  ColorHistoryManager,
  PALETTE_SIZE,
} from '../catalog/blockCatalog';
import { trackEvent } from '../analytics/gtm';
import { detectLocale } from '../i18n/messages';
import {
  BLOCK_SIZE,
  BlockWorld,
  gridToWorld,
  worldToGrid,
} from '../world/blockWorld';
import {
  computeAdjacentGridCoord,
  solveDeleteTarget,
  solvePlacement,
} from '../world/placementSolver';

describe('i18n locale detection', () => {
  it('returns ja for Japanese browser locales and en otherwise', () => {
    expect(detectLocale('ja')).toBe('ja');
    expect(detectLocale('ja-JP')).toBe('ja');
    expect(detectLocale('en-US')).toBe('en');
    expect(detectLocale('fr-FR')).toBe('en');
  });
});

describe('BlockCatalog & ColorHistoryManager', () => {
  it('always provides 16 slots (4x4)', () => {
    const catalog = new BlockCatalog();
    expect(catalog.getSlots()).toHaveLength(PALETTE_SIZE);
  });

  it('evicts least recently used colors when pushing new colors', () => {
    const history = new ColorHistoryManager(['#111111', '#222222', '#333333'], 3);
    history.recordUse('#444444');
    expect(history.getColors()).toEqual(['#444444', '#111111', '#222222']);

    // Re-using an existing color moves it to the front without eviction
    history.recordUse('#222222');
    expect(history.getColors()).toEqual(['#222222', '#444444', '#111111']);
  });
});

describe('BlockWorld & grid math', () => {
  it('round-trips grid and world coordinates accurately', () => {
    const coord = { x: 3, y: -2, z: 5 };
    const worldPos = gridToWorld(coord);
    expect(worldPos.x).toBeCloseTo(0.3);
    expect(worldPos.y).toBeCloseTo(-0.2);
    expect(worldPos.z).toBeCloseTo(0.5);
    expect(worldToGrid(worldPos)).toEqual(coord);
  });

  it('prevents duplicate block placement and handles null deletion safely', () => {
    const catalog = new BlockCatalog();
    const world = new BlockWorld(catalog);

    // Deleting when nothing is targeted must not throw
    expect(world.deleteBlock()).toBe(false);
    expect(world.deleteBlock(null)).toBe(false);

    const first = world.placeBlock({ x: 0, y: 0, z: 0 });
    expect(first).not.toBeNull();
    expect(world.getBlockCount()).toBe(1);

    // Duplicate at same cell is rejected
    const duplicate = world.placeBlock({ x: 0, y: 0, z: 0 });
    expect(duplicate).toBeNull();
    expect(world.getBlockCount()).toBe(1);

    // Highlight and delete safely
    world.setDeleteTarget(first);
    expect(world.getDeleteTarget()).toBe(first);
    expect(world.deleteBlock()).toBe(true);
    expect(world.getDeleteTarget()).toBeNull();
    expect(world.getBlockCount()).toBe(0);
  });
});

describe('Hybrid PlacementSolver', () => {
  it('computes adjacent cell from hit face normal', () => {
    expect(computeAdjacentGridCoord({ x: 1, y: 2, z: 3 }, new THREE.Vector3(0, 1, 0))).toEqual({
      x: 1,
      y: 3,
      z: 3,
    });
    expect(computeAdjacentGridCoord({ x: 1, y: 2, z: 3 }, new THREE.Vector3(-1, 0, 0))).toEqual({
      x: 0,
      y: 2,
      z: 3,
    });
  });

  it('prioritizes existing block face over hit-test and air fallback', () => {
    const catalog = new BlockCatalog();
    const world = new BlockWorld(catalog);
    const mesh = world.placeBlock({ x: 0, y: 0, z: 0 })!;
    mesh.updateMatrixWorld(true);

    // Ray pointing from +Z toward the +Z face of block (0,0,0)
    const raycaster = new THREE.Raycaster(
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(0, 0, -1),
    );

    const result = solvePlacement(raycaster, world, {
      position: new THREE.Vector3(0, -1, 0),
      normal: new THREE.Vector3(0, 1, 0),
    });

    expect(result?.source).toBe('block-face');
    expect(result?.coord).toEqual({ x: 0, y: 0, z: 1 });

    // Delete target solver finds the same block
    const deleteHit = solveDeleteTarget(raycaster, world);
    expect(deleteHit?.mesh).toBe(mesh);
  });

  it('falls back to hit-test surface and then mid-air when no block is hit', () => {
    const catalog = new BlockCatalog();
    const world = new BlockWorld(catalog);
    const raycaster = new THREE.Raycaster(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, -1),
    );

    // With hit-test surface at y = -0.05 (floor), block center sits at y = 0
    const hitResult = solvePlacement(raycaster, world, {
      position: new THREE.Vector3(0.2, -BLOCK_SIZE / 2, -0.5),
      normal: new THREE.Vector3(0, 1, 0),
    });
    expect(hitResult?.source).toBe('hit-test');
    expect(hitResult?.coord).toEqual({ x: 2, y: 0, z: -5 });

    // With hit-test floor at y = -0.01, block must be placed above the floor (y = 1, bottom at +0.05)
    const floorResult = solvePlacement(raycaster, world, {
      position: new THREE.Vector3(0.2, -0.01, -0.5),
      normal: new THREE.Vector3(0, 1, 0),
    });
    expect(floorResult?.source).toBe('hit-test');
    expect(floorResult?.coord).toEqual({ x: 2, y: 1, z: -5 });

    // Without hit-test surface, falls back to mid-air distance (0.8m -> z = -8)
    const airResult = solvePlacement(raycaster, world, null, 0.8);
    expect(airResult?.source).toBe('air');
    expect(airResult?.coord).toEqual({ x: 0, y: 0, z: -8 });
  });
});

describe('GTM analytics helper', () => {
  it('safely no-ops when window is undefined and pushes to dataLayer when defined', () => {
    expect(() => trackEvent('ar_start_click', { locale: 'ja' })).not.toThrow();

    const dataLayer: Array<Record<string, unknown>> = [];
    (globalThis as unknown as { window?: { dataLayer?: Array<Record<string, unknown>> } }).window = {
      dataLayer,
    };
    try {
      trackEvent('ar_start_click', { locale: 'ja' });
      expect(dataLayer).toEqual([{ event: 'ar_start_click', locale: 'ja' }]);
    } finally {
      delete (globalThis as unknown as { window?: unknown }).window;
    }
  });
});
