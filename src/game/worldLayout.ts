import type { ColliderBox, PondZone, StoneEntity } from './types';

export const WORLD_PLAY_RADIUS = 26;
export const STONE_SIZE = 0.96;

export const PLAYER_SPAWN = {
  x: 0,
  y: 0,
  z: 8.5,
  yaw: 0, // Facing -Z (toward central pond, viaduct arches, and waterfall)
};

export const WATERFALL_SOURCE = {
  x: -11.5,
  y: 11.5,
  z: -8.5,
};

/**
 * Shallow reflecting ponds & waterfall plunge pool matching reference images 1, 5, 6.
 */
export const POND_ZONES: PondZone[] = [
  // Central lily reflecting pool
  {
    id: 'central-pond',
    minX: -5.2,
    maxX: 4.4,
    minZ: -6.2,
    maxZ: 1.6,
    waterSurfaceY: 0.015,
    floorY: -0.22,
  },
  // Western waterfall plunge pool
  {
    id: 'waterfall-pool',
    minX: -14.2,
    maxX: -5.0,
    minZ: -11.5,
    maxZ: -2.8,
    waterSurfaceY: 0.015,
    floorY: -0.26,
  },
];

/**
 * Walkable terraces, weathered staircases, ruin piers, and cliff barriers.
 */
export const WORLD_COLLIDERS: ColliderBox[] = [
  // Eastern stone staircase (6 steps rising from x=8.5 to x=12.7, y=0 -> y=1.8)
  { id: 'stair-1', minX: 8.4, maxX: 9.2, minZ: -2.6, maxZ: 3.2, minY: -0.2, maxY: 0.30, kind: 'step', walkableTop: true },
  { id: 'stair-2', minX: 9.1, maxX: 9.9, minZ: -2.6, maxZ: 3.2, minY: -0.2, maxY: 0.60, kind: 'step', walkableTop: true },
  { id: 'stair-3', minX: 9.8, maxX: 10.6, minZ: -2.6, maxZ: 3.2, minY: -0.2, maxY: 0.90, kind: 'step', walkableTop: true },
  { id: 'stair-4', minX: 10.5, maxX: 11.3, minZ: -2.6, maxZ: 3.2, minY: -0.2, maxY: 1.20, kind: 'step', walkableTop: true },
  { id: 'stair-5', minX: 11.2, maxX: 12.0, minZ: -2.6, maxZ: 3.2, minY: -0.2, maxY: 1.50, kind: 'step', walkableTop: true },
  { id: 'east-terrace', minX: 11.9, maxX: 19.2, minZ: -5.8, maxZ: 5.2, minY: -0.2, maxY: 1.80, kind: 'terrace', walkableTop: true },

  // Northern overlook plinth (low mossy platform facing the viaduct)
  { id: 'north-plinth', minX: -2.8, maxX: 3.2, minZ: -11.8, maxZ: -7.8, minY: -0.2, maxY: 0.32, kind: 'terrace', walkableTop: true },

  // Waterfall cliff mass (West-Northwest)
  { id: 'waterfall-cliff', minX: -24.0, maxX: -13.6, minZ: -15.5, maxZ: -3.6, minY: -0.5, maxY: 12.5, kind: 'cliff' },
  { id: 'waterfall-rock-l', minX: -14.8, maxX: -12.6, minZ: -4.2, maxZ: -2.1, minY: -0.5, maxY: 1.4, kind: 'cliff' },

  // Ruin Archway Piers (Western colonnade)
  { id: 'west-pier-1', minX: -14.2, maxX: -12.4, minZ: 1.8, maxZ: 3.6, minY: -0.2, maxY: 7.0, kind: 'pillar' },
  { id: 'west-pier-2', minX: -14.2, maxX: -12.4, minZ: 7.4, maxZ: 9.2, minY: -0.2, maxY: 7.0, kind: 'pillar' },
  { id: 'west-pier-3', minX: -14.2, maxX: -12.4, minZ: 13.0, maxZ: 14.8, minY: -0.2, maxY: 7.0, kind: 'pillar' },

  // Ruin Archway Piers (Eastern terrace back)
  { id: 'east-pier-1', minX: 17.6, maxX: 19.4, minZ: -5.6, maxZ: -3.8, minY: -0.2, maxY: 9.0, kind: 'pillar' },
  { id: 'east-pier-2', minX: 17.6, maxX: 19.4, minZ: 3.2, maxZ: 5.0, minY: -0.2, maxY: 9.0, kind: 'pillar' },

  // Broken mossy column in courtyard (match Image 1 foreground pillar)
  { id: 'courtyard-pillar-w', minX: -7.8, maxX: -6.4, minZ: 3.2, maxZ: 4.6, minY: -0.2, maxY: 3.6, kind: 'pillar' },

  // Northern Viaduct Piers (imposing background bridge arches)
  { id: 'viaduct-pier-1', minX: -10.5, maxX: -8.3, minZ: -19.2, maxZ: -16.8, minY: -0.5, maxY: 13.5, kind: 'wall' },
  { id: 'viaduct-pier-2', minX: -1.1, maxX: 1.1, minZ: -19.2, maxZ: -16.8, minY: -0.5, maxY: 13.5, kind: 'wall' },
  { id: 'viaduct-pier-3', minX: 8.3, maxX: 10.5, minZ: -19.2, maxZ: -16.8, minY: -0.5, maxY: 13.5, kind: 'wall' },

  // Southern garden colonnade piers
  { id: 'south-pier-1', minX: -6.6, maxX: -4.9, minZ: 16.4, maxZ: 18.1, minY: -0.2, maxY: 6.5, kind: 'pillar' },
  { id: 'south-pier-2', minX: 4.9, maxX: 6.6, minZ: 16.4, maxZ: 18.1, minY: -0.2, maxY: 6.5, kind: 'pillar' },

  // Tree trunks (solid trunks so boy walks around gnarled trees)
  { id: 'tree-trunk-se', minX: 7.4, maxX: 8.6, minZ: 11.4, maxZ: 12.6, minY: -0.2, maxY: 4.0, kind: 'pillar' },
  { id: 'tree-trunk-sw', minX: -9.8, maxX: -8.6, minZ: 12.8, maxZ: 14.0, minY: -0.2, maxY: 4.0, kind: 'pillar' },
  { id: 'tree-trunk-ne', minX: 11.4, maxX: 12.5, minZ: -10.6, maxZ: -9.5, minY: -0.2, maxY: 4.0, kind: 'pillar' },

  // Sitting Syrian Oud musician mossy boulder beside northeastern pond rim
  { id: 'oud-boulder', minX: 5.55, maxX: 7.15, minZ: -5.05, maxZ: -3.45, minY: -0.2, maxY: 1.55, kind: 'pillar' },
];

export const OUD_MUSICIAN_SPOT = {
  x: 6.35,
  y: 0,
  z: -4.25,
  yaw: -0.78, // Facing southwest toward the central reflecting pond and player
};

export function createInitialStones(): StoneEntity[] {
  const specs: Array<{ id: string; x: number; y: number; z: number; yaw: number }> = [
    // Two immediately visible in the sunlit starting courtyard
    { id: 'stone-1', x: 1.6, y: 0, z: 6.2, yaw: 0.12 },
    { id: 'stone-2', x: -1.8, y: 0, z: 5.8, yaw: -0.18 },
    // One by the pond rim & stairs
    { id: 'stone-3', x: 5.8, y: 0, z: 1.6, yaw: 0.35 },
    // One by the mossy waterfall boulder
    { id: 'stone-4', x: -6.1, y: 0, z: -0.6, yaw: -0.25 },
    // One atop the sunlit eastern stone terrace
    { id: 'stone-5', x: 14.4, y: 1.8, z: -1.0, yaw: 0.08 },
    // One on the northern viaduct overlook plinth
    { id: 'stone-6', x: 0.4, y: 0.32, z: -9.6, yaw: 0.22 },
    // One tucked under the western colonnade arches
    { id: 'stone-7', x: -11.4, y: 0, z: 6.4, yaw: -0.1 },
    // One near the southern garden tree & wildflowers
    { id: 'stone-8', x: 5.4, y: 0, z: 12.1, yaw: 0.42 },
  ];

  return specs.map((s) => ({
    ...s,
    discovered: false,
    initialX: s.x,
    initialY: s.y,
    initialZ: s.z,
  }));
}
