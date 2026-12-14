import type { ColliderBox, DuckEntity, PondZone, StoneEntity } from './types.ts';

export const WORLD_PLAY_RADIUS = 26;
export const STONE_SIZE = 0.96;

export const PLAYER_SPAWN = {
  x: -1.1,
  y: 0,
  z: 8.5,
  yaw: 0, // Facing -Z (toward central pond, viaduct arches, and waterfall)
};

export const TEAMMATE_SPAWN = {
  x: 1.3,
  y: 0,
  z: 8.5,
  yaw: 0, // Side-by-side next to Player 1 in open courtyard
};

export const WATERFALL_SOURCE = {
  x: -11.5,
  y: 11.5,
  z: -8.5,
};

/**
 * Shallow reflecting ponds & waterfall plunge pool.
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
 * Builds accurate multi-tier colliders (walkable plinths, solid shafts, walkable pier caps,
 * and walkable overhead arch cornices) matching `buildCompositeArchway` in ruinsEnvironment.ts.
 */
function buildArchwayColliders(
  prefix: string,
  x: number,
  z: number,
  rotY: number,
  span: number,
  height: number,
  thickness: number,
  baseFloorY = 0,
): ColliderBox[] {
  const pierW = 1.72;
  const pierH = height * 0.48;
  const isRotated90 = Math.abs(Math.abs(rotY) - Math.PI * 0.5) < 1e-4;
  const boxes: ColliderBox[] = [];

  for (const side of [-1, 1] as const) {
    const tag = side < 0 ? 'a' : 'b';
    const offset = side * (span * 0.5 - pierW * 0.5);
    const px = isRotated90 ? x : x + offset;
    const pz = isRotated90 ? z - offset : z;
    const halfX = (isRotated90 ? thickness : pierW) * 0.5;
    const halfZ = (isRotated90 ? pierW : thickness) * 0.5;

    // Wide lower stone plinth (steps up 0.54m around the pier base)
    if (baseFloorY < 0.54) {
      boxes.push({
        id: `${prefix}-plinth-${tag}`,
        minX: px - halfX - 0.19,
        maxX: px + halfX + 0.19,
        minZ: pz - halfZ - 0.19,
        maxZ: pz + halfZ + 0.19,
        minY: -0.2,
        maxY: 0.54,
        kind: 'pillar',
        walkableTop: true,
      });
    }

    // Pier shaft rising from plinth up to capital springline
    boxes.push({
      id: `${prefix}-pier-${tag}`,
      minX: px - halfX,
      maxX: px + halfX,
      minZ: pz - halfZ,
      maxZ: pz + halfZ,
      minY: baseFloorY > 0.5 ? baseFloorY - 0.1 : 0.48,
      maxY: pierH - 0.17,
      kind: 'pillar',
      walkableTop: true,
    });

    // Projecting stone pier capital ledge
    boxes.push({
      id: `${prefix}-cap-${tag}`,
      minX: px - halfX - 0.18,
      maxX: px + halfX + 0.18,
      minZ: pz - halfZ - 0.18,
      maxZ: pz + halfZ + 0.18,
      minY: pierH - 0.17,
      maxY: pierH + 0.17,
      kind: 'pillar',
      walkableTop: true,
    });
  }

  // Overhead arch cornice roof (walkable from above, open underneath)
  const roofHalfX = (isRotated90 ? thickness + 0.34 : span + 0.42) * 0.5;
  const roofHalfZ = (isRotated90 ? span + 0.42 : thickness + 0.34) * 0.5;
  boxes.push({
    id: `${prefix}-cornice`,
    minX: x - roofHalfX,
    maxX: x + roofHalfX,
    minZ: z - roofHalfZ,
    maxZ: z + roofHalfZ,
    minY: height - 0.34,
    maxY: height + 0.17,
    kind: 'wall',
    walkableTop: true,
  });

  return boxes;
}

const STAIR_STEPS: ColliderBox[] = [
  { id: 'stair-1', minX: 8.4, maxX: 9.2, minZ: -2.6, maxZ: 3.2, minY: -0.2, maxY: 0.30, kind: 'step', walkableTop: true },
  { id: 'stair-2', minX: 9.1, maxX: 9.9, minZ: -2.6, maxZ: 3.2, minY: -0.2, maxY: 0.60, kind: 'step', walkableTop: true },
  { id: 'stair-3', minX: 9.8, maxX: 10.6, minZ: -2.6, maxZ: 3.2, minY: -0.2, maxY: 0.90, kind: 'step', walkableTop: true },
  { id: 'stair-4', minX: 10.5, maxX: 11.3, minZ: -2.6, maxZ: 3.2, minY: -0.2, maxY: 1.20, kind: 'step', walkableTop: true },
  { id: 'stair-5', minX: 11.2, maxX: 12.0, minZ: -2.6, maxZ: 3.2, minY: -0.2, maxY: 1.50, kind: 'step', walkableTop: true },
];

const STAIR_CURBS: ColliderBox[] = STAIR_STEPS.flatMap((step) => {
  const cx = (step.minX + step.maxX) * 0.5;
  const halfCurbW = (step.maxX - step.minX) * 0.48;
  return [
    {
      id: `${step.id}-curb-n`,
      minX: cx - halfCurbW,
      maxX: cx + halfCurbW,
      minZ: step.minZ - 0.01,
      maxZ: step.minZ + 0.33,
      minY: step.maxY - 0.03,
      maxY: step.maxY + 0.11,
      kind: 'stone' as const,
      walkableTop: true,
    },
    {
      id: `${step.id}-curb-s`,
      minX: cx - halfCurbW,
      maxX: cx + halfCurbW,
      minZ: step.maxZ - 0.33,
      maxZ: step.maxZ + 0.01,
      minY: step.maxY - 0.03,
      maxY: step.maxY + 0.11,
      kind: 'stone' as const,
      walkableTop: true,
    },
  ];
});

/**
 * Walkable terraces, weathered staircases, stone plinths, ruin piers, boulders, and cliff barriers.
 */
export const WORLD_COLLIDERS: ColliderBox[] = [
  // Eastern stone staircase (5 steps + raised cheek curbs rising from x=8.4 to x=12.0) + upper terrace
  ...STAIR_STEPS,
  ...STAIR_CURBS,
  { id: 'east-terrace', minX: 11.9, maxX: 19.2, minZ: -5.8, maxZ: 5.2, minY: -0.2, maxY: 1.80, kind: 'terrace', walkableTop: true },

  // Northern overlook plinth (low mossy platform facing the viaduct)
  { id: 'north-plinth', minX: -2.8, maxX: 3.2, minZ: -11.8, maxZ: -7.8, minY: -0.2, maxY: 0.32, kind: 'terrace', walkableTop: true },

  // Pond border stone coping rims (low 9.5cm sculpted curb blocks around pools)
  { id: 'coping-central-n', minX: -5.3, maxX: 4.8, minZ: -6.64, maxZ: -6.06, minY: -0.25, maxY: 0.095, kind: 'coping', walkableTop: true },
  { id: 'coping-central-e', minX: 4.26, maxX: 4.84, minZ: -6.3, maxZ: 1.8, minY: -0.25, maxY: 0.095, kind: 'coping', walkableTop: true },
  { id: 'coping-central-s', minX: -5.3, maxX: 4.8, minZ: 1.46, maxZ: 2.04, minY: -0.25, maxY: 0.095, kind: 'coping', walkableTop: true },
  { id: 'coping-central-w', minX: -5.64, maxX: -5.06, minZ: -2.8, maxZ: 1.75, minY: -0.25, maxY: 0.095, kind: 'coping', walkableTop: true },
  { id: 'coping-wf-n', minX: -14.1, maxX: -4.7, minZ: -11.94, maxZ: -11.36, minY: -0.28, maxY: 0.095, kind: 'coping', walkableTop: true },
  { id: 'coping-wf-e', minX: -5.24, maxX: -4.66, minZ: -11.6, maxZ: -6.2, minY: -0.28, maxY: 0.095, kind: 'coping', walkableTop: true },
  { id: 'coping-wf-s', minX: -13.9, maxX: -5.3, minZ: -2.94, maxZ: -2.36, minY: -0.28, maxY: 0.095, kind: 'coping', walkableTop: true },

  // Waterfall cliff core wall & buttresses (West-Northwest)
  { id: 'waterfall-cliff', minX: -24.5, maxX: -14.3, minZ: -15.5, maxZ: -3.6, minY: -0.5, maxY: 13.8, kind: 'cliff', walkableTop: true },
  { id: 'waterfall-buttress-l', minX: -16.6, maxX: -14.4, minZ: -6.1, maxZ: -3.7, minY: -0.2, maxY: 10.5, kind: 'wall', walkableTop: true },
  { id: 'waterfall-buttress-r', minX: -16.6, maxX: -14.4, minZ: -13.3, maxZ: -10.9, minY: -0.2, maxY: 10.5, kind: 'wall', walkableTop: true },

  // Climbable stream & cliff-base boulders matching `boulderSpots` in ruinsEnvironment.ts
  { id: 'boulder-sw-pool', minX: -14.75, maxX: -12.85, minZ: -4.25, maxZ: -2.55, minY: -0.3, maxY: 1.04, kind: 'stone', walkableTop: true },
  { id: 'boulder-nw-large', minX: -15.1, maxX: -12.9, minZ: -13.3, maxZ: -11.3, minY: -0.3, maxY: 1.46, kind: 'stone', walkableTop: true },
  { id: 'boulder-nw-outer', minX: -14.25, maxX: -12.55, minZ: -14.35, maxZ: -12.85, minY: -0.3, maxY: 0.91, kind: 'stone', walkableTop: true },
  { id: 'boulder-w-ledge', minX: -14.5, maxX: -12.9, minZ: -5.7, maxZ: -4.3, minY: -0.3, maxY: 0.99, kind: 'stone', walkableTop: true },
  { id: 'boulder-nw-pool', minX: -14.8, maxX: -13.0, minZ: -11.8, maxZ: -10.2, minY: -0.3, maxY: 1.11, kind: 'stone', walkableTop: true },
  { id: 'boulder-north-rim', minX: -6.85, maxX: -5.55, minZ: -12.3, maxZ: -11.1, minY: -0.2, maxY: 0.72, kind: 'stone', walkableTop: true },

  // Stepped mid-slope limestone shelves beside waterfall gorge
  { id: 'cliff-ledge-s', minX: -15.9, maxX: -13.7, minZ: -4.5, maxZ: -2.5, minY: 0.9, maxY: 3.65, kind: 'cliff', walkableTop: true },
  { id: 'cliff-ledge-n', minX: -15.9, maxX: -13.5, minZ: -14.3, maxZ: -12.1, minY: 1.2, maxY: 4.55, kind: 'cliff', walkableTop: true },

  // Monumental Ruined Archways (pier plinths, pier shafts, projecting caps, walkable arch roofs)
  ...buildArchwayColliders('viaduct-w', -4.7, -18.0, 0, 9.6, 11.2, 2.2),
  ...buildArchwayColliders('viaduct-e', 4.7, -18.0, 0, 9.6, 11.2, 2.2),
  ...buildArchwayColliders('west-arch-1', -13.3, 5.5, Math.PI * 0.5, 6.4, 6.8, 1.5),
  ...buildArchwayColliders('west-arch-2', -13.3, 11.1, Math.PI * 0.5, 6.4, 6.8, 1.5),
  ...buildArchwayColliders('east-arch', 18.5, -0.3, Math.PI * 0.5, 9.2, 8.6, 1.6, 1.80),
  ...buildArchwayColliders('south-arch', 0, 17.2, 0, 11.8, 7.4, 1.6),

  // Ruined Multi-Tiered Watchtower on East Viaduct End (12.2, 0, -17.8)
  { id: 'watchtower-plinth', minX: 9.75, maxX: 14.65, minZ: -20.25, maxZ: -15.35, minY: -0.2, maxY: 2.20, kind: 'wall', walkableTop: true },
  { id: 'watchtower-lower', minX: 10.05, maxX: 14.35, minZ: -19.95, maxZ: -15.65, minY: 2.1, maxY: 8.90, kind: 'wall' },
  { id: 'watchtower-band', minX: 9.9, maxX: 14.5, minZ: -20.1, maxZ: -15.5, minY: 8.79, maxY: 9.21, kind: 'wall', walkableTop: true },
  { id: 'watchtower-upper', minX: 10.275, maxX: 14.125, minZ: -19.725, maxZ: -15.875, minY: 9.1, maxY: 14.30, kind: 'wall', walkableTop: true },

  // Broken mossy column in courtyard (-7.1, 0, 3.9): tiered plinth, base molding, shaft, and crown
  { id: 'courtyard-pillar-plinth', minX: -7.89, maxX: -6.31, minZ: 3.11, maxZ: 4.69, minY: -0.2, maxY: 0.52, kind: 'pillar', walkableTop: true },
  { id: 'courtyard-pillar-molding', minX: -7.76, maxX: -6.44, minZ: 3.24, maxZ: 4.56, minY: 0.50, maxY: 0.74, kind: 'pillar', walkableTop: true },
  { id: 'courtyard-pillar-shaft', minX: -7.66, maxX: -6.54, minZ: 3.34, maxZ: 4.46, minY: 0.70, maxY: 3.26, kind: 'pillar', walkableTop: true },
  { id: 'courtyard-pillar-w', minX: -7.62, maxX: -6.50, minZ: 3.35, maxZ: 4.40, minY: 3.14, maxY: 3.50, kind: 'pillar', walkableTop: true },

  // Fallen weathered architectural stone blocks (oriented bounding boxes matching mesh yaw!)
  { id: 'fallen-block-1', minX: 6.6 - 0.625, maxX: 6.6 + 0.625, minZ: -4.6 - 0.34, maxZ: -4.6 + 0.34, minY: -0.1, maxY: 0.35, kind: 'stone', walkableTop: true, yaw: 0.45 },
  { id: 'fallen-block-2', minX: -6.2 - 0.625, maxX: -6.2 + 0.625, minZ: 5.2 - 0.34, maxZ: 5.2 + 0.34, minY: -0.1, maxY: 0.33, kind: 'stone', walkableTop: true, yaw: -0.35 },
  { id: 'fallen-block-3', minX: 8.2 - 0.625, maxX: 8.2 + 0.625, minZ: 5.4 - 0.34, maxZ: 5.4 + 0.34, minY: -0.1, maxY: 0.36, kind: 'stone', walkableTop: true, yaw: 0.72 },
  { id: 'fallen-block-4', minX: -11.2 - 0.625, maxX: -11.2 + 0.625, minZ: 1.1 - 0.34, maxZ: 1.1 + 0.34, minY: -0.1, maxY: 0.33, kind: 'stone', walkableTop: true, yaw: 0.20 },

  // Tree trunks (solid trunks so boy walks around gnarled trees)
  { id: 'tree-trunk-se', minX: 7.4, maxX: 8.6, minZ: 11.4, maxZ: 12.6, minY: -0.2, maxY: 4.0, kind: 'pillar' },
  { id: 'tree-trunk-sw', minX: -9.8, maxX: -8.6, minZ: 12.8, maxZ: 14.0, minY: -0.2, maxY: 4.0, kind: 'pillar' },
  { id: 'tree-trunk-ne', minX: 11.4, maxX: 12.5, minZ: -10.6, maxZ: -9.5, minY: -0.2, maxY: 4.0, kind: 'pillar' },

  // Sitting Syrian Oud musician mossy boulder seat + seated NPC upper body
  { id: 'oud-boulder', minX: 6.35 - 0.78, maxX: 6.35 + 0.78, minZ: -4.25 - 0.43, maxZ: -4.25 + 0.43, minY: -0.2, maxY: 0.44, kind: 'stone', walkableTop: true, yaw: -0.78 },
  { id: 'oud-musician-npc', minX: 6.02, maxX: 6.68, minZ: -4.58, maxZ: -3.92, minY: 0.40, maxY: 1.55, kind: 'pillar' },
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
    carriedBy: null,
    initialX: s.x,
    initialY: s.y,
    initialZ: s.z,
  }));
}

export function createInitialDucks(): DuckEntity[] {
  const waterY = POND_ZONES[0]?.waterSurfaceY ?? 0.015;
  return [
    // Central lily reflecting pond (5 ducks)
    { id: 'duck-1', x: -3.2, y: waterY, z: -4.2, yaw: 0.4, pondId: 'central-pond', active: true, respawnTimer: 0 },
    { id: 'duck-2', x: 1.8, y: waterY, z: -3.8, yaw: -1.1, pondId: 'central-pond', active: true, respawnTimer: 0 },
    { id: 'duck-3', x: -0.6, y: waterY, z: -2.0, yaw: 2.2, pondId: 'central-pond', active: true, respawnTimer: 0 },
    { id: 'duck-4', x: 2.7, y: waterY, z: 0.2, yaw: 0.85, pondId: 'central-pond', active: true, respawnTimer: 0 },
    { id: 'duck-5', x: -3.5, y: waterY, z: -0.3, yaw: -2.5, pondId: 'central-pond', active: true, respawnTimer: 0 },
    // Western waterfall plunge pool (3 ducks)
    { id: 'duck-6', x: -8.2, y: waterY, z: -8.8, yaw: 0.65, pondId: 'waterfall-pool', active: true, respawnTimer: 0 },
    { id: 'duck-7', x: -10.8, y: waterY, z: -6.4, yaw: -0.9, pondId: 'waterfall-pool', active: true, respawnTimer: 0 },
    { id: 'duck-8', x: -7.1, y: waterY, z: -5.1, yaw: 1.8, pondId: 'waterfall-pool', active: true, respawnTimer: 0 },
  ];
}

