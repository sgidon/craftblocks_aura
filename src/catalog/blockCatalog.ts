import * as THREE from 'three';

export interface BlockDefinition {
  id: string;
  labelJa: string;
  labelEn: string;
  kind: 'texture' | 'color';
  textureUrl?: string;
  color?: string;
}

export const PALETTE_COLS = 4;
export const PALETTE_ROWS = 4;
export const PALETTE_SIZE = PALETTE_COLS * PALETTE_ROWS; // 16 slots

/**
 * 11 fixed texture blocks migrated from craftblocks_webxr.
 */
export const FIXED_TEXTURE_BLOCKS: readonly BlockDefinition[] = [
  { id: 'grass', labelJa: '草', labelEn: 'Grass', kind: 'texture', textureUrl: './textures/grass.png' },
  { id: 'leaves', labelJa: '葉', labelEn: 'Leaves', kind: 'texture', textureUrl: './textures/leaves.png' },
  { id: 'wood-log', labelJa: '木', labelEn: 'Wood Log', kind: 'texture', textureUrl: './textures/wood-log.png' },
  { id: 'wood-panel', labelJa: '木板', labelEn: 'Wood Panel', kind: 'texture', textureUrl: './textures/wood-panel.png' },
  { id: 'stone', labelJa: '砂利', labelEn: 'Gravel', kind: 'texture', textureUrl: './textures/stone.png' },
  { id: 'stone2', labelJa: '石垣', labelEn: 'Stone Wall', kind: 'texture', textureUrl: './textures/stone2.png' },
  { id: 'stone3', labelJa: '石畳', labelEn: 'Cobble', kind: 'texture', textureUrl: './textures/stone3.png' },
  { id: 'sand', labelJa: '砂', labelEn: 'Sand', kind: 'texture', textureUrl: './textures/sand.png' },
  { id: 'water', labelJa: '水', labelEn: 'Water', kind: 'texture', textureUrl: './textures/water.png' },
  { id: 'tatami', labelJa: '畳', labelEn: 'Tatami', kind: 'texture', textureUrl: './textures/tatami.png' },
  { id: 'qrcode', labelJa: 'QRコード', labelEn: 'QR Code', kind: 'texture', textureUrl: './textures/qrcode.png' },
];

export const DEFAULT_HISTORY_COLORS: readonly string[] = [
  '#e74c3c', // Red
  '#3498db', // Blue
  '#f1c40f', // Yellow
  '#2ecc71', // Green
  '#ecf0f1', // White
];

/**
 * LRU color history manager designed for future color-picker integration.
 * Keeps up to `capacity` most recently used colors; least recently used colors
 * are evicted when a new color is pushed.
 */
export class ColorHistoryManager {
  private colors: string[];
  readonly capacity: number;

  constructor(initialColors: readonly string[] = DEFAULT_HISTORY_COLORS, capacity = 5) {
    this.capacity = capacity;
    this.colors = initialColors
      .slice(0, capacity)
      .map((c) => c.toLowerCase());
  }

  getColors(): readonly string[] {
    return this.colors;
  }

  /**
   * Record a color as most recently used. If it already exists, move it to the front;
   * otherwise prepend it and evict the least recently used color beyond capacity.
   */
  recordUse(hexColor: string): void {
    const normalized = hexColor.toLowerCase();
    const existingIndex = this.colors.indexOf(normalized);
    if (existingIndex !== -1) {
      this.colors.splice(existingIndex, 1);
    }
    this.colors.unshift(normalized);
    if (this.colors.length > this.capacity) {
      this.colors.length = this.capacity;
    }
  }
}

/**
 * Manages the 16-slot (4x4) block catalog and Three.js materials.
 * Slots 0..10: Fixed texture blocks
 * Slots 11..15: Dynamic color history slots (LRU)
 */
export class BlockCatalog {
  private readonly colorHistory: ColorHistoryManager;
  private readonly textureLoader = new THREE.TextureLoader();
  private readonly textureCache = new Map<string, THREE.Texture>();
  private selectedIndex = 0;
  private readonly listeners = new Set<(index: number, def: BlockDefinition) => void>();

  constructor(initialColors: readonly string[] = DEFAULT_HISTORY_COLORS) {
    const colorSlots = PALETTE_SIZE - FIXED_TEXTURE_BLOCKS.length;
    this.colorHistory = new ColorHistoryManager(initialColors, colorSlots);
  }

  /**
   * Preload all fixed block textures into the cache so there is no lag
   * when opening the 3D palette or placing blocks in AR.
   */
  preloadTextures(): void {
    for (const def of FIXED_TEXTURE_BLOCKS) {
      if (def.textureUrl) {
        this.loadTexture(def.textureUrl);
      }
    }
  }

  getSlots(): BlockDefinition[] {
    const colorDefs: BlockDefinition[] = this.colorHistory.getColors().map((hex, i) => ({
      id: `color-${i}-${hex}`,
      labelJa: `色 ${hex.toUpperCase()}`,
      labelEn: `Color ${hex.toUpperCase()}`,
      kind: 'color',
      color: hex,
    }));
    return [...FIXED_TEXTURE_BLOCKS, ...colorDefs];
  }

  getSelectedIndex(): number {
    return this.selectedIndex;
  }

  getSelectedBlock(): BlockDefinition {
    const slots = this.getSlots();
    return slots[this.selectedIndex] ?? slots[0];
  }

  selectByIndex(index: number): BlockDefinition {
    const slots = this.getSlots();
    const clamped = Math.max(0, Math.min(slots.length - 1, index));
    this.selectedIndex = clamped;
    const def = slots[clamped];
    this.notify(clamped, def);
    return def;
  }

  /**
   * Hook for future color picker: pushes a new color into the LRU history
   * and selects the first color slot.
   */
  selectCustomColor(hexColor: string): BlockDefinition {
    this.colorHistory.recordUse(hexColor);
    const firstColorSlot = FIXED_TEXTURE_BLOCKS.length;
    return this.selectByIndex(firstColorSlot);
  }

  onSelectionChange(listener: (index: number, def: BlockDefinition) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(index: number, def: BlockDefinition): void {
    for (const listener of this.listeners) {
      listener(index, def);
    }
  }

  /**
   * Creates a fresh MeshStandardMaterial for a block instance so individual blocks
   * can be highlighted independently without mutating shared materials.
   */
  createMaterial(def: BlockDefinition): THREE.MeshStandardMaterial {
    if (def.kind === 'texture' && def.textureUrl) {
      const texture = this.loadTexture(def.textureUrl);
      const isWater = def.id === 'water';
      return new THREE.MeshStandardMaterial({
        map: texture,
        roughness: isWater ? 0.25 : 0.75,
        metalness: 0.05,
        transparent: isWater,
        opacity: isWater ? 0.85 : 1.0,
      });
    }

    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(def.color ?? '#e74c3c'),
      roughness: 0.55,
      metalness: 0.05,
    });
  }

  private loadTexture(url: string): THREE.Texture {
    const cached = this.textureCache.get(url);
    if (cached) return cached;

    if (typeof document === 'undefined') {
      const placeholder = new THREE.Texture();
      this.textureCache.set(url, placeholder);
      return placeholder;
    }

    const tex = this.textureLoader.load(url);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    this.textureCache.set(url, tex);
    return tex;
  }
}
