export type TileColorId = 'purple' | 'blue' | 'green' | 'yellow' | 'pink';

export type SensoryPatternId = 'spikes' | 'pebbles' | 'ridges' | 'pods' | 'waves';

export type CameraPreset = 'iso' | 'top' | 'front' | 'side' | 'bottom';

export type AppMode = 'showcase' | 'assembly';

export type InteractionTool = 'orbit' | 'move';

export interface PaletteColor {
  id: TileColorId;
  name: string;
  hex: string;
  accentHex: string;
  defaultPattern: SensoryPatternId;
  layerIndex: number;
}

export const PALETTE_COLORS: PaletteColor[] = [
  {
    id: 'purple',
    name: 'Violet Purple',
    hex: '#7D3CE8',
    accentHex: '#6326C9',
    defaultPattern: 'spikes',
    layerIndex: 4,
  },
  {
    id: 'blue',
    name: 'Cobalt Blue',
    hex: '#2695FA',
    accentHex: '#1377D6',
    defaultPattern: 'pebbles',
    layerIndex: 3,
  },
  {
    id: 'green',
    name: 'Meadow Green',
    hex: '#5AD438',
    accentHex: '#42B323',
    defaultPattern: 'ridges',
    layerIndex: 2,
  },
  {
    id: 'yellow',
    name: 'Amber Gold',
    hex: '#FFB614',
    accentHex: '#E09600',
    defaultPattern: 'pods',
    layerIndex: 1,
  },
  {
    id: 'pink',
    name: 'Coral Pink',
    hex: '#F55595',
    accentHex: '#D83878',
    defaultPattern: 'waves',
    layerIndex: 0,
  },
];

export const COLOR_MAP: Record<TileColorId, PaletteColor> = {
  purple: PALETTE_COLORS[0],
  blue: PALETTE_COLORS[1],
  green: PALETTE_COLORS[2],
  yellow: PALETTE_COLORS[3],
  pink: PALETTE_COLORS[4],
};

export const SENSORY_PATTERN_LABELS: Record<SensoryPatternId, string> = {
  spikes: 'Conical Spikes',
  pebbles: 'Smooth Pebbles',
  ridges: 'Tactile Ridges',
  pods: 'Massage Pods',
  waves: 'Acupressure Rings',
};

// Geometric constants shared between 3D mesh builders and snapping physics
export const TILE_PITCH = 2.0; // Nominal center-to-center spacing of connected tiles
export const TILE_HEIGHT = 0.30; // Thickness of the tile base slab
export const TAB_DEPTH = 0.125; // How far male interlocking tabs protrude
export const NOTCH_DEPTH = 0.13; // How deep female notches recess (0.005 clearance)
export const SNAP_DISTANCE = 0.56; // Snap capture threshold in XZ
export const BREAKAWAY_DISTANCE = 0.36; // Pull distance needed to detach a connected tile

export interface TileData {
  id: string;
  layerIndex: number; // 0 (bottom pink) to 4 (top purple)
  gridX: number | null; // Integer slot when snapped
  gridZ: number | null;
  posX: number; // Continuous XZ position
  posZ: number;
  colorId: TileColorId;
  patternId: SensoryPatternId;
  connected: boolean;
}

export function gridToWorldXZ(gridX: number, gridZ: number): { posX: number; posZ: number } {
  return {
    posX: gridX * TILE_PITCH + TILE_PITCH * 0.5,
    posZ: gridZ * TILE_PITCH + TILE_PITCH * 0.5,
  };
}

export function worldXZToNearestGrid(posX: number, posZ: number): { gridX: number; gridZ: number } {
  return {
    gridX: Math.round(posX / TILE_PITCH - 0.5),
    gridZ: Math.round(posZ / TILE_PITCH - 0.5),
  };
}

/**
 * Generates the initial 5-layer exploded stacked arrangement matching the reference image:
 * Top to bottom: Purple (4), Blue (3), Green (2), Yellow (1), Pink (0).
 * Each layer is a 2x2 grid of 4 interlocking square tiles (8x8 sensory elements per layer).
 */
export function createInitialShowcaseTiles(): TileData[] {
  const layerDefs: Array<{ layerIndex: number; colorId: TileColorId; patternId: SensoryPatternId }> = [
    { layerIndex: 0, colorId: 'pink', patternId: 'waves' },
    { layerIndex: 1, colorId: 'yellow', patternId: 'pods' },
    { layerIndex: 2, colorId: 'green', patternId: 'ridges' },
    { layerIndex: 3, colorId: 'blue', patternId: 'pebbles' },
    { layerIndex: 4, colorId: 'purple', patternId: 'spikes' },
  ];

  const tiles: TileData[] = [];
  let seq = 1;

  for (const layer of layerDefs) {
    for (let gz = -1; gz <= 0; gz++) {
      for (let gx = -1; gx <= 0; gx++) {
        const { posX, posZ } = gridToWorldXZ(gx, gz);
        tiles.push({
          id: `tile-${seq++}`,
          layerIndex: layer.layerIndex,
          gridX: gx,
          gridZ: gz,
          posX,
          posZ,
          colorId: layer.colorId,
          patternId: layer.patternId,
          connected: true,
        });
      }
    }
  }

  return tiles;
}

/**
 * Generates a single-layer Assembly Mode preset with 4 connected/separated starter tiles
 * so users can practice snapping tiles together into a complete interlocking mat.
 */
export function createAssemblyStarterTiles(): TileData[] {
  return [
    {
      id: 'asm-1',
      layerIndex: 0,
      gridX: -1,
      gridZ: -1,
      ...gridToWorldXZ(-1, -1),
      colorId: 'purple',
      patternId: 'spikes',
      connected: true,
    },
    {
      id: 'asm-2',
      layerIndex: 0,
      gridX: 0,
      gridZ: -1,
      ...gridToWorldXZ(0, -1),
      colorId: 'blue',
      patternId: 'pebbles',
      connected: true,
    },
    {
      id: 'asm-3',
      layerIndex: 0,
      gridX: null,
      gridZ: null,
      posX: -2.2,
      posZ: 1.9,
      colorId: 'green',
      patternId: 'ridges',
      connected: false,
    },
    {
      id: 'asm-4',
      layerIndex: 0,
      gridX: null,
      gridZ: null,
      posX: 2.3,
      posZ: 1.85,
      colorId: 'yellow',
      patternId: 'pods',
      connected: false,
    },
    {
      id: 'asm-5',
      layerIndex: 0,
      gridX: null,
      gridZ: null,
      posX: 0.0,
      posZ: 3.1,
      colorId: 'pink',
      patternId: 'waves',
      connected: false,
    },
  ];
}
