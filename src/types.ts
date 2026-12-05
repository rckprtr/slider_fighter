export type GearPartId =
  | 'knees_uhmw'
  | 'gloves_clackers'
  | 'boots_steel'
  | 'gloves_ferro'
  | 'knees_titanium'
  | 'rig_magnesium';

export type RoundUpgradeId =
  | 'heavy_impact'
  | 'delrin_glide'
  | 'riot_vest'
  | 'clack_shockwave'
  | 'brigade_crew'
  | 'spark_vortex';

export type IconId =
  | 'knee_pad'
  | 'clacker_glove'
  | 'steel_boot'
  | 'ferro_spark'
  | 'titanium_plate'
  | 'magnesium_rig'
  | 'strike_plate'
  | 'delrin_cap'
  | 'riot_vest'
  | 'shockwave'
  | 'crew_skull'
  | 'vortex'
  | 'slide_bolt'
  | 'heart'
  | 'skull'
  | 'sound_on'
  | 'sound_off'
  | 'pause'
  | 'play';

export interface GearPartDef {
  id: GearPartId;
  name: string;
  shortName: string;
  slot: 'Knees' | 'Gloves' | 'Boots' | 'Palms' | 'Armor' | 'Full Kit';
  icon: IconId;
  takedownsRequired: number;
  boostText: string;
  color: string;
}

export interface RoundUpgradeDef {
  id: RoundUpgradeId;
  name: string;
  icon: IconId;
  description: string;
  color: string;
}

export type GamePhase =
  | 'title'
  | 'playing'
  | 'boss_intro'
  | 'boss'
  | 'victory'
  | 'gameover';

export type EnemyKind =
  | 'crawler'
  | 'sprinter'
  | 'brute'
  | 'rival_slider'
  | 'pyro_jester'
  | 'taser_warden';

export type MiniBossState = 'chase' | 'telegraph' | 'slide_charge' | 'dizzy';

export type BossAttackState =
  | 'idle'
  | 'stomp_telegraph'
  | 'stomp_impact'
  | 'charge_telegraph'
  | 'charging'
  | 'dizzy'
  | 'summon';

export interface InputState {
  moveX: number;
  moveZ: number;
  slidePressed: boolean;
  slideHeld: boolean;
}

export type NoticePriority = 1 | 2 | 3;

export interface HudNotice {
  id: string;
  text: string;
  icon?: IconId;
  color: string;
  priority: NoticePriority;
  durationSec: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  paused: boolean;
  hp: number;
  maxHp: number;
  score: number;
  bestScore: number;
  takedowns: number;
  takedownsForBoss: number;
  unlockedGear: GearPartId[];
  activeGearIcon: IconId;
  activeGearColor: string;
  nextGear: GearPartDef | null;
  nextGearProgress: number;
  combo: number;
  comboTimerRatio: number;
  slideCooldownRatio: number;
  isSliding: boolean;
  bossHp: number;
  bossMaxHp: number;
  bossName: string;
  bossDizzy: boolean;
  elapsedSec: number;
  muted: boolean;
  round: number;
  alliesCount: number;
  miniBossActive: boolean;
  miniBossHp: number;
  miniBossMaxHp: number;
  miniBossName: string;
  roundUpgrades: Record<RoundUpgradeId, number>;
  upgradeChoices: RoundUpgradeDef[];
  stunned: boolean;
  canStunRound: boolean;
  version: string;
  isEmbedded: boolean;
}

export interface PlayerVisualState {
  x: number;
  y: number;
  z: number;
  facingAngle: number;
  speedRatio: number;
  isSliding: boolean;
  slideProgress: number;
  spinSlideActive: boolean;
  invulnFlash: boolean;
  stunned: boolean;
  unlockedGear: readonly GearPartId[];
}

export interface EnemyVisualState {
  id: number;
  kind: EnemyKind;
  x: number;
  z: number;
  facingAngle: number;
  radius: number;
  hp: number;
  maxHp: number;
  telegraphRatio: number;
  isSliding: boolean;
  hitFlash: number;
}

export interface AllyVisualState {
  id: number;
  x: number;
  z: number;
  facingAngle: number;
  isSliding: boolean;
}

export interface MiniBossVisualState {
  active: boolean;
  x: number;
  z: number;
  facingAngle: number;
  radius: number;
  hp: number;
  maxHp: number;
  state: MiniBossState;
  telegraphRatio: number;
  hitFlash: number;
}

export interface BossVisualState {
  active: boolean;
  x: number;
  z: number;
  facingAngle: number;
  radius: number;
  hp: number;
  maxHp: number;
  state: BossAttackState;
  telegraphRatio: number;
  hitFlash: number;
  round: number;
}

export type AudioEvent =
  | { type: 'slide_drop'; tier: number; clack: boolean }
  | { type: 'spark_scrape'; intensity: number }
  | { type: 'hit_enemy'; combo: number; titanium: boolean }
  | { type: 'hit_boss'; dizzy: boolean }
  | { type: 'gear_unlock'; tier: number }
  | { type: 'player_hurt'; stunned: boolean }
  | { type: 'shockwave'; big: boolean }
  | { type: 'boss_intro' }
  | { type: 'boss_stomp' }
  | { type: 'boss_dizzy' }
  | { type: 'ally_recruit' }
  | { type: 'victory' }
  | { type: 'gameover' }
  | { type: 'ui_click' };

export interface ArenaLampPost {
  x: number;
  z: number;
  angle: number;
  color: number;
}

export interface ArenaPropPlacement {
  kind: 'barrier' | 'hay_bale' | 'booth' | 'fence_post' | 'oil_drum';
  x: number;
  z: number;
  rotationY: number;
  scale: number;
}

export interface DebugBridge {
  getState: () => HudSnapshot;
  forceStart: () => void;
  setDemoMode: (enabled: boolean) => void;
  getPerfStats: () => {
    fps: number;
    drawCalls: number;
    triangles: number;
    particles: number;
  };
}

declare global {
  interface Window {
    __SLIDER_FIGHTER__?: DebugBridge;
  }
}
