import type {
  ArenaLampPost,
  ArenaPropPlacement,
  EnemyKind,
  GearPartDef,
  RoundUpgradeDef,
  RoundUpgradeId,
} from './types';

// ============================================================================
// SINGLE SOURCE OF TRUTH — SPATIAL & ARENA CONSTANTS
// ============================================================================
export const ARENA_RADIUS = 18;
export const ARENA_VISUAL_RIM_RADIUS = 18.7;
export const PLAYER_RADIUS = 0.68;
export const ALLY_RADIUS = 0.58;
export const MINIBOSS_RADIUS = 1.25;
export const BOSS_RADIUS = 1.95;
export const MAX_ALLIES = 3;

export const ENEMY_RADII: Record<EnemyKind, number> = {
  crawler: 0.62,
  sprinter: 0.54,
  brute: 0.92,
  rival_slider: 0.68,
  pyro_jester: 0.64,
  taser_warden: 0.82,
};

// ============================================================================
// PLAYER MOVEMENT & KNEE-SLIDE PHYSICS CONSTANTS
// ============================================================================
export const PLAYER_BASE_MAX_HP = 6;
export const PLAYER_BASE_SPEED = 8.4;
export const PLAYER_BASE_SLIDE_SPEED = 23.5;
export const PLAYER_BASE_SLIDE_DURATION = 0.28;
export const PLAYER_BASE_SLIDE_COOLDOWN = 0.70;
export const PLAYER_BASE_SLIDE_HIT_RADIUS = 1.65;
export const PLAYER_SLIDE_CARVE_RATE = 2.6; // rad/s lateral steering while sliding
export const PLAYER_SLIDE_POST_INVULN = 0.14;
export const PLAYER_HURT_INVULN = 1.1;
export const PLAYER_STUN_DURATION = 0.85;
export const PLAYER_STUN_IMMUNITY_DURATION = 3.5; // Anti-chain-stun guarantee

export const COMBO_WINDOW_SEC = 3.2;
export const HITSTOP_SEC = 0.038;
export const BOSS_INTRO_SEC = 1.9;
export const MAX_DT_SEC = 0.05;

// ============================================================================
// CAMERA & MOBILE PORTRAIT FRAMING CONSTANTS
// ============================================================================
export const CAMERA_FOV_LANDSCAPE = 46;
export const CAMERA_FOV_PORTRAIT = 66;
export const CAMERA_BASE_HEIGHT = 17.2;
export const CAMERA_BASE_Z_OFFSET = 16.4;
export const CAMERA_PORTRAIT_LOOK_Z_BIAS = 1.8; // Shifts arena cleanly above thumb zone
export const PORTRAIT_ASPECT_THRESHOLD = 0.85;

// ============================================================================
// SCORING & PERFORMANCE CONSTANTS
// ============================================================================
export const SCORE_ENEMY_BASE = 100;
export const SCORE_MAX_COMBO_MULT = 5;
export const SCORE_MINIBOSS = 750;
export const SCORE_BOSS_BASE = 2500;
export const MAX_PARTICLES = 260;

export const TAKEDOWNS_FOR_BOSS_R1 = 22;

// ============================================================================
// AUTHENTIC HAUNT SLIDING IN-ROUND GEAR MILESTONES (6 TIERS)
// ============================================================================
export const GEAR_PARTS: GearPartDef[] = [
  {
    id: 'knees_uhmw',
    name: '187 Killer Pads + UHMW',
    shortName: 'UHMW Caps',
    slot: 'Knees',
    icon: 'knee_pad',
    takedownsRequired: 3,
    boostText: '+22% Speed & Carve!',
    color: '#e2e8f0',
  },
  {
    id: 'gloves_clackers',
    name: 'Conduit Clacker Gloves',
    shortName: 'Clackers',
    slot: 'Gloves',
    icon: 'clacker_glove',
    takedownsRequired: 6,
    boostText: '+35% Slide Reach!',
    color: '#38bdf8',
  },
  {
    id: 'boots_steel',
    name: 'External Steel-Toe Caps',
    shortName: 'Steel Toes',
    slot: 'Boots',
    icon: 'steel_boot',
    takedownsRequired: 10,
    boostText: '+28% Slide Distance!',
    color: '#fb923c',
  },
  {
    id: 'gloves_ferro',
    name: 'Ferrocerium Spark Pucks',
    shortName: 'Ferro Pucks',
    slot: 'Palms',
    icon: 'ferro_spark',
    takedownsRequired: 14,
    boostText: '-30% Slide Cooldown!',
    color: '#ff6a1a',
  },
  {
    id: 'knees_titanium',
    name: 'Titanium Skid Plates',
    shortName: 'Titanium',
    slot: 'Armor',
    icon: 'titanium_plate',
    takedownsRequired: 18,
    boostText: 'Clack & Spark Shockwave!',
    color: '#facc15',
  },
  {
    id: 'rig_magnesium',
    name: 'Magnesium Pyro Rig',
    shortName: 'Brigade Pro',
    slot: 'Full Kit',
    icon: 'magnesium_rig',
    takedownsRequired: 22,
    boostText: 'BOSS READY! 360° Pyro Slide!',
    color: '#f43f5e',
  },
];

// ============================================================================
// BETWEEN-ROUND STACKABLE ROGUELITE UPGRADES
// ============================================================================
export const ROUND_UPGRADES: RoundUpgradeDef[] = [
  {
    id: 'heavy_impact',
    name: 'Titanium Strike Plates',
    icon: 'strike_plate',
    description: '+1 Boss & Captain Slide Damage!',
    color: '#ff6a1a',
  },
  {
    id: 'delrin_glide',
    name: 'Delrin Slick Caps',
    icon: 'delrin_cap',
    description: '+16% Speed & -12% Slide Cooldown!',
    color: '#38bdf8',
  },
  {
    id: 'riot_vest',
    name: 'Kevlar Riot Rig',
    icon: 'riot_vest',
    description: '+2 Max HP & Full Heal!',
    color: '#f43f5e',
  },
  {
    id: 'clack_shockwave',
    name: 'Acoustic Clack Boom',
    icon: 'shockwave',
    description: 'Every Knee-Drop Emits a Clack Shockwave!',
    color: '#facc15',
  },
  {
    id: 'brigade_crew',
    name: 'Decayed Brigade Crew',
    icon: 'crew_skull',
    description: 'Wingman Sliders Move Faster & Hit Harder!',
    color: '#a855f7',
  },
  {
    id: 'spark_vortex',
    name: '360° Spark Vortex',
    icon: 'vortex',
    description: 'Sliding Pulls Nearby Targets Into Sparks!',
    color: '#22d3ee',
  },
];

export function createEmptyRoundUpgrades(): Record<RoundUpgradeId, number> {
  return {
    heavy_impact: 0,
    delrin_glide: 0,
    riot_vest: 0,
    clack_shockwave: 0,
    brigade_crew: 0,
    spark_vortex: 0,
  };
}

// ============================================================================
// ROUND PROGRESSION CONFIG
// ============================================================================
export interface RoundConfig {
  round: number;
  takedownsForBoss: number;
  miniBossMilestones: number[];
  miniBossHp: number;
  miniBossName: string;
  bossMaxHp: number;
  bossName: string;
  enemySpeedMult: number;
  bossSpeedMult: number;
  maxActiveEnemies: number;
  canStun: boolean;
  aiAggression: number;
  bossDizzyDuration: number;
  projectileSpeed: number;
  unlockedKinds: EnemyKind[];
}

export function getRoundConfig(round: number): RoundConfig {
  const r = Math.max(1, Math.floor(round));
  const takedownsForBoss = TAKEDOWNS_FOR_BOSS_R1 + (r - 1) * 6;
  const miniBossCount = Math.min(3, r);

  let miniBossMilestones: number[];
  if (miniBossCount === 1) {
    miniBossMilestones = [Math.round(takedownsForBoss * 0.5)];
  } else if (miniBossCount === 2) {
    miniBossMilestones = [
      Math.round(takedownsForBoss * 0.35),
      Math.round(takedownsForBoss * 0.7),
    ];
  } else {
    miniBossMilestones = [
      Math.round(takedownsForBoss * 0.25),
      Math.round(takedownsForBoss * 0.5),
      Math.round(takedownsForBoss * 0.75),
    ];
  }

  let bossName: string;
  if (r === 1) {
    bossName = 'THE BUTCHER OF GHOST TOWN';
  } else if (r === 2) {
    bossName = 'SPARK-KING VEX';
  } else if (r === 3) {
    bossName = 'IRON-JAW WARDEN';
  } else {
    bossName = `DECAYED OVERLORD MK.${r}`;
  }

  const miniBossName =
    r === 1
      ? 'RIVAL CREW CAPTAIN'
      : r === 2
        ? 'PYRO SLIDE CAPTAIN'
        : `BRIGADE ENFORCER MK.${r}`;

  let unlockedKinds: EnemyKind[];
  if (r === 1) {
    unlockedKinds = ['crawler', 'sprinter', 'brute'];
  } else if (r === 2) {
    unlockedKinds = ['crawler', 'sprinter', 'brute', 'rival_slider'];
  } else if (r === 3) {
    unlockedKinds = ['crawler', 'sprinter', 'brute', 'rival_slider', 'pyro_jester'];
  } else {
    unlockedKinds = [
      'crawler',
      'sprinter',
      'brute',
      'rival_slider',
      'pyro_jester',
      'taser_warden',
    ];
  }

  return {
    round: r,
    takedownsForBoss,
    miniBossMilestones,
    miniBossHp: 3 + r,
    miniBossName,
    bossMaxHp: 12 + (r - 1) * 5,
    bossName,
    enemySpeedMult: 1 + (r - 1) * 0.13,
    bossSpeedMult: 1 + (r - 1) * 0.14,
    maxActiveEnemies: Math.min(12, 7 + (r - 1)),
    canStun: r >= 4,
    aiAggression: Math.min(1, (r - 1) * 0.24),
    bossDizzyDuration: Math.max(1.4, 2.6 - (r - 1) * 0.26),
    projectileSpeed: 10.2 + (r - 1) * 1.3,
    unlockedKinds,
  };
}

export function getGearThresholds(takedownsForBoss: number): GearPartDef[] {
  if (takedownsForBoss === TAKEDOWNS_FOR_BOSS_R1) {
    return GEAR_PARTS.map((part) => ({ ...part }));
  }
  const scale = takedownsForBoss / TAKEDOWNS_FOR_BOSS_R1;
  let prev = 0;
  return GEAR_PARTS.map((part, idx) => {
    const isLast = idx === GEAR_PARTS.length - 1;
    const scaled = isLast
      ? takedownsForBoss
      : Math.max(
          prev + 1,
          Math.min(
            takedownsForBoss - (GEAR_PARTS.length - 1 - idx),
            Math.round(part.takedownsRequired * scale),
          ),
        );
    prev = scaled;
    return {
      ...part,
      takedownsRequired: scaled,
    };
  });
}

// ============================================================================
// DETERMINISTIC ARENA PERIMETER LAYOUT (OUTSIDE PLAYABLE ARENA_RADIUS = 18)
// Ensures zero foreground camera occlusion on bottom (south +Z) arc
// ============================================================================
export const ARENA_LAMP_POSTS: ArenaLampPost[] = Array.from({ length: 8 }, (_, i) => {
  const angle = (i / 8) * Math.PI * 2 + Math.PI / 8;
  const r = ARENA_VISUAL_RIM_RADIUS + 1.1;
  return {
    x: Math.cos(angle) * r,
    z: Math.sin(angle) * r,
    angle,
    color: i % 2 === 0 ? 0xff9b3d : 0x22d3ee,
  };
});

export function buildArenaProps(): ArenaPropPlacement[] {
  const props: ArenaPropPlacement[] = [];

  // Caution-striped jersey barriers around perimeter (leaving south-front low & clear)
  const barrierCount = 18;
  for (let i = 0; i < barrierCount; i++) {
    const angle = (i / barrierCount) * Math.PI * 2;
    const z = Math.sin(angle) * (ARENA_VISUAL_RIM_RADIUS + 0.45);
    const x = Math.cos(angle) * (ARENA_VISUAL_RIM_RADIUS + 0.45);
    // Skip tall props directly in front-bottom camera wedge (z > 14) to protect 9:16 visibility
    if (z > 14.5) continue;
    props.push({
      kind: 'barrier',
      x,
      z,
      rotationY: -angle + Math.PI / 2,
      scale: 1,
    });
  }

  // Hay bales & oil drums clustered outside barriers
  const clusterAngles = [-2.55, -1.9, -1.2, -0.55, 0.2, 2.85];
  for (let i = 0; i < clusterAngles.length; i++) {
    const a = clusterAngles[i];
    const r = ARENA_VISUAL_RIM_RADIUS + 2.1;
    props.push({
      kind: i % 2 === 0 ? 'hay_bale' : 'oil_drum',
      x: Math.cos(a) * r,
      z: Math.sin(a) * r,
      rotationY: a + 0.4,
      scale: 0.95 + (i % 3) * 0.08,
    });
  }

  // Haunted carnival / Ghost Town booth silhouettes on north/west/east backdrop
  const boothAngles = [-2.35, -1.57, -0.78];
  for (const a of boothAngles) {
    const r = ARENA_VISUAL_RIM_RADIUS + 5.6;
    props.push({
      kind: 'booth',
      x: Math.cos(a) * r,
      z: Math.sin(a) * r,
      rotationY: -a - Math.PI / 2,
      scale: 1,
    });
  }

  return props;
}
