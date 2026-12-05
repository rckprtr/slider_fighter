import {
  ALLY_RADIUS,
  BOSS_INTRO_SEC,
  BOSS_RADIUS,
  COMBO_WINDOW_SEC,
  ENEMY_RADII,
  GEAR_PARTS,
  HITSTOP_SEC,
  MAX_ALLIES,
  MAX_DT_SEC,
  MINIBOSS_RADIUS,
  PLAYER_BASE_MAX_HP,
  PLAYER_BASE_SLIDE_COOLDOWN,
  PLAYER_BASE_SLIDE_DURATION,
  PLAYER_BASE_SLIDE_HIT_RADIUS,
  PLAYER_BASE_SLIDE_SPEED,
  PLAYER_BASE_SPEED,
  PLAYER_HURT_INVULN,
  PLAYER_RADIUS,
  PLAYER_SLIDE_CARVE_RATE,
  PLAYER_SLIDE_POST_INVULN,
  PLAYER_STUN_DURATION,
  PLAYER_STUN_IMMUNITY_DURATION,
  ROUND_UPGRADES,
  SCORE_BOSS_BASE,
  SCORE_ENEMY_BASE,
  SCORE_MAX_COMBO_MULT,
  SCORE_MINIBOSS,
  clampToArena,
  createEmptyRoundUpgrades,
  getArenaRadiusAtAngle,
  getArenaWallInfo,
  getGearThresholds,
  getRoundConfig,
  type RoundConfig,
} from '../config';
import {
  getAppVersion,
  isEmbeddedInMxlvl,
  sdkDeath,
  sdkGetContext,
  sdkMilestone,
  sdkOnMute,
  sdkOnPause,
  sdkReady,
  sdkRunEnd,
  sdkRunStart,
  sdkScore,
} from '../sdk/mxlvl';
import type {
  AllyVisualState,
  AudioEvent,
  BossAttackState,
  BossVisualState,
  EnemyKind,
  EnemyVisualState,
  GamePhase,
  GearPartDef,
  GearPartId,
  HudNotice,
  HudSnapshot,
  IconId,
  InputState,
  MiniBossState,
  MiniBossVisualState,
  PlayerVisualState,
  RoundUpgradeDef,
  RoundUpgradeId,
} from '../types';
import { GameControls, type JoystickVisualState } from './controls';
import { DemoBot, type DemoBotHazard, type DemoBotTarget } from './demoBot';

// ============================================================================
// ADAPTER INTERFACES (Wired in src/main.ts to Three.js world, HUD & SoundFX)
// ============================================================================
export interface ProjectileVisualState {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  kind: 'ember' | 'shock';
}

export interface ShockPuddleVisualState {
  id: number;
  x: number;
  z: number;
  radius: number;
  lifeRatio: number;
}

export interface WorldSyncPayload {
  dt: number;
  phase: GamePhase;
  elapsedSec: number;
  bossIntroProgress: number;
  cameraShake: number;
  player: PlayerVisualState;
  enemies: readonly EnemyVisualState[];
  allies: readonly AllyVisualState[];
  miniBoss: MiniBossVisualState;
  boss: BossVisualState;
  projectiles: readonly ProjectileVisualState[];
  puddles: readonly ShockPuddleVisualState[];
}

export interface WorldAdapter {
  sync(payload: WorldSyncPayload): void;
  spawnSparks(x: number, y: number, z: number, count: number, colorHex: number, dirX?: number, dirZ?: number): void;
  spawnShockwave(x: number, z: number, maxRadius: number, colorHex: number): void;
  spawnHitBurst(x: number, y: number, z: number, colorHex: number, count?: number): void;
  spawnSkidMark?(x: number, z: number, angle: number, hot: boolean): void;
  getPerfStats(): { drawCalls: number; triangles: number; particles: number };
  dispose(): void;
}

export interface HudAdapter {
  update(snapshot: HudSnapshot): void;
  updateJoystick?(state: JoystickVisualState): void;
  pushNotice(notice: HudNotice): void;
  getSlideButtonElement(): HTMLElement | null;
  dispose(): void;
}

export interface AudioAdapter {
  unlock(): void;
  play(event: AudioEvent): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  setPlayingAmbient?(active: boolean): void;
  dispose(): void;
}

// ============================================================================
// INTERNAL SIMULATION ENTITIES
// ============================================================================
interface EnemyEntity {
  id: number;
  kind: EnemyKind;
  x: number;
  z: number;
  vx: number;
  vz: number;
  facingAngle: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  flankSign: number;
  orbitTimer: number;
  actionCooldown: number;
  telegraphTimer: number;
  telegraphDuration: number;
  isSliding: boolean;
  slideTimer: number;
  slideDirX: number;
  slideDirZ: number;
  hitFlash: number;
  dropsHeal: boolean;
  lastSlideHitId: number;
}

interface AllyEntity {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  facingAngle: number;
  isSliding: boolean;
  slideTimer: number;
  slideCooldown: number;
  slideDirX: number;
  slideDirZ: number;
  sparkAccum: number;
}

interface ProjectileEntity {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  life: number;
  kind: 'ember' | 'shock';
}

interface ShockPuddleEntity {
  id: number;
  x: number;
  z: number;
  radius: number;
  life: number;
  maxLife: number;
}

const BEST_SCORE_STORAGE_KEY = 'slider_fighter_best_score_v1';

function normalizeAngle(a: number): number {
  if (!Number.isFinite(a)) return 0;
  const twoPi = Math.PI * 2;
  return (((a + Math.PI) % twoPi) + twoPi) % twoPi - Math.PI;
}

export class GameEngine {
  private readonly world: WorldAdapter;
  private readonly hud: HudAdapter;
  private readonly audio: AudioAdapter;
  private readonly controls: GameControls;
  private readonly demoBot: DemoBot;

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private fpsSmoothed = 60;
  private disposed = false;

  // Game phase & run state
  private phase: GamePhase = 'title';
  private paused = false;
  private elapsedSec = 0;
  private runStartMs = 0;
  private hitstopTimer = 0;
  private cameraShake = 0;
  private bossIntroTimer = 0;

  private round = 1;
  private roundConfig: RoundConfig = getRoundConfig(1);
  private gearThresholds: GearPartDef[] = getGearThresholds(this.roundConfig.takedownsForBoss);
  private unlockedGear: GearPartId[] = [];
  private roundUpgrades: Record<RoundUpgradeId, number> = createEmptyRoundUpgrades();
  private upgradeChoices: RoundUpgradeDef[] = [];

  private hp = PLAYER_BASE_MAX_HP;
  private maxHp = PLAYER_BASE_MAX_HP;
  private score = 0;
  private bestScore = 0;
  private bestCombo = 0;
  private lastReportedScore = 0;
  private takedowns = 0;
  private combo = 0;
  private comboTimer = 0;

  // Player kinematics
  private playerX = 0;
  private playerZ = 4;
  private playerVx = 0;
  private playerVz = 0;
  private playerFacing = Math.PI; // Facing north (-Z) initially
  private playerSpeedRatio = 0;

  // Slide state
  private isSliding = false;
  private slideElapsed = 0;
  private slideDuration = PLAYER_BASE_SLIDE_DURATION;
  private slideCooldown = 0;
  private slideCooldownMax = PLAYER_BASE_SLIDE_COOLDOWN;
  private slideDirX = 0;
  private slideDirZ = -1;
  private slideInstanceId = 0;
  private slideSparkAccum = 0;
  private slideSkidAccum = 0;
  private postSlideInvulnTimer = 0;

  // Invuln & stun state
  private hurtInvulnTimer = 0;
  private stunTimer = 0;
  private stunImmunityTimer = 0;

  // Entities
  private nextEntityId = 1;
  private enemies: EnemyEntity[] = [];
  private allies: AllyEntity[] = [];
  private projectiles: ProjectileEntity[] = [];
  private puddles: ShockPuddleEntity[] = [];
  private spawnTimer = 0.6;
  private spawnedMiniBossCount = 0;

  // Mini-Boss state
  private miniBossActive = false;
  private miniBossX = 0;
  private miniBossZ = -12;
  private miniBossVx = 0;
  private miniBossVz = 0;
  private miniBossFacing = 0;
  private miniBossHp = 4;
  private miniBossMaxHp = 4;
  private miniBossState: MiniBossState = 'chase';
  private miniBossStateTimer = 1.6;
  private miniBossTelegraphDuration = 0.85;
  private miniBossChargeDirX = 0;
  private miniBossChargeDirZ = 1;
  private miniBossHitFlash = 0;
  private miniBossLastSlideHitId = -1;

  // Boss state
  private bossActive = false;
  private bossX = 0;
  private bossZ = -11;
  private bossVx = 0;
  private bossVz = 0;
  private bossFacing = 0;
  private bossHp = 12;
  private bossMaxHp = 12;
  private bossState: BossAttackState = 'idle';
  private bossStateTimer = 1.8;
  private bossTelegraphDuration = 0.9;
  private bossChargeDirX = 0;
  private bossChargeDirZ = 1;
  private bossHitFlash = 0;
  private bossLastSlideHitId = -1;
  private bossAttackIndex = 0;

  // Milestones dedup per run
  private readonly firedMilestones = new Set<string>();

  // Scratch visual arrays (reused to reduce GC)
  private readonly enemyVisuals: EnemyVisualState[] = [];
  private readonly allyVisuals: AllyVisualState[] = [];
  private readonly projectileVisuals: ProjectileVisualState[] = [];
  private readonly puddleVisuals: ShockPuddleVisualState[] = [];
  private readonly demoTargets: DemoBotTarget[] = [];
  private readonly demoHazards: DemoBotHazard[] = [];

  // SDK & lifecycle unsubs
  private unsubMute: () => void = () => {};
  private unsubPause: () => void = () => {};
  private readonly boundVisibilityChange: () => void;

  constructor(
    surface: HTMLElement,
    world: WorldAdapter,
    hud: HudAdapter,
    audio: AudioAdapter,
    initialDemo = false,
  ) {
    this.world = world;
    this.hud = hud;
    this.audio = audio;
    this.demoBot = new DemoBot(initialDemo);

    this.bestScore = this.loadBestScore();

    this.controls = new GameControls(surface, {
      onPauseToggle: () => {
        if (this.phase === 'playing' || this.phase === 'boss' || this.phase === 'boss_intro') {
          this.setPaused(!this.paused);
        }
      },
      onMuteToggle: () => {
        this.toggleMute();
      },
      onFirstInteraction: () => {
        this.audio.unlock();
      },
    });

    // Bind mobile slide button from HUD
    this.controls.bindSlideButton(this.hud.getSlideButtonElement());

    // Sync initial SDK mute/pause context
    const ctx = sdkGetContext();
    if (ctx.muted) {
      this.audio.setMuted(true);
    }

    this.unsubMute = sdkOnMute((muted) => {
      this.audio.setMuted(muted);
      this.pushHudSnapshot();
    });

    this.unsubPause = sdkOnPause((paused) => {
      if (this.phase === 'playing' || this.phase === 'boss' || this.phase === 'boss_intro') {
        this.setPaused(paused);
      }
    });

    this.boundVisibilityChange = () => {
      if (document.hidden && !this.demoBot.isEnabled()) {
        if (this.phase === 'playing' || this.phase === 'boss' || this.phase === 'boss_intro') {
          this.setPaused(true);
        }
      }
    };
    document.addEventListener('visibilitychange', this.boundVisibilityChange);

    this.installDebugBridge();
    this.pushHudSnapshot();

    sdkReady({ demo: initialDemo });
  }

  public startLoop(): void {
    if (this.rafId !== null || this.disposed) return;
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number) => {
      if (this.disposed) return;
      // Schedule next frame FIRST so no unexpected exception can ever freeze the RAF loop
      this.rafId = requestAnimationFrame(tick);

      const rawDt = Math.max(0, (nowMs - this.lastFrameMs) / 1000);
      this.lastFrameMs = nowMs;

      if (rawDt > 0.0001) {
        const instFps = Math.min(120, 1 / rawDt);
        this.fpsSmoothed = this.fpsSmoothed * 0.9 + instFps * 0.1;
      }

      const dt = Math.min(MAX_DT_SEC, rawDt);
      try {
        this.update(dt);
      } catch (err) {
        console.error('[SliderFighter] Frame update error:', err);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public startRun(): void {
    this.audio.unlock();
    this.audio.play({ type: 'ui_click' });

    this.phase = 'playing';
    this.paused = false;
    this.elapsedSec = 0;
    this.runStartMs = performance.now();
    this.hitstopTimer = 0;
    this.cameraShake = 0;
    this.bossIntroTimer = 0;

    this.round = 1;
    this.roundConfig = getRoundConfig(1);
    this.gearThresholds = getGearThresholds(this.roundConfig.takedownsForBoss);
    this.unlockedGear = [];
    this.roundUpgrades = createEmptyRoundUpgrades();
    this.upgradeChoices = [];

    this.maxHp = PLAYER_BASE_MAX_HP;
    this.hp = this.maxHp;
    this.score = 0;
    this.bestCombo = 0;
    this.lastReportedScore = 0;
    this.takedowns = 0;
    this.combo = 0;
    this.comboTimer = 0;

    this.playerX = 0;
    this.playerZ = 4.5;
    this.playerVx = 0;
    this.playerVz = 0;
    this.playerFacing = Math.PI;
    this.playerSpeedRatio = 0;
    this.isSliding = false;
    this.slideElapsed = 0;
    this.slideCooldown = 0;
    this.postSlideInvulnTimer = 0;
    this.hurtInvulnTimer = 0.5;
    this.stunTimer = 0;
    this.stunImmunityTimer = 0;

    this.enemies.length = 0;
    this.allies.length = 0;
    this.projectiles.length = 0;
    this.puddles.length = 0;
    this.miniBossActive = false;
    this.bossActive = false;
    this.spawnedMiniBossCount = 0;
    this.spawnTimer = 0.35;
    this.firedMilestones.clear();

    this.controls.reset();
    this.audio.setPlayingAmbient?.(true);

    // Seed initial enemies immediately so action starts within <1s
    this.spawnEnemy();
    this.spawnEnemy();
    this.spawnEnemy();

    this.hud.pushNotice({
      id: 'round-start-1',
      text: 'ROUND 1: DROP IN & SLIDE!',
      icon: 'slide_bolt',
      color: '#ff6a1a',
      priority: 2,
      durationSec: 2.2,
    });

    sdkRunStart({
      mode: this.demoBot.isEnabled() ? 'demo' : 'standard',
      round: 1,
    });

    this.pushHudSnapshot();
  }

  public selectUpgrade(upgradeId: RoundUpgradeId): void {
    if (this.phase !== 'victory') return;
    this.audio.unlock();
    this.audio.play({ type: 'gear_unlock', tier: 6 });

    this.roundUpgrades[upgradeId] = (this.roundUpgrades[upgradeId] ?? 0) + 1;

    if (upgradeId === 'riot_vest') {
      this.maxHp += 2;
      this.hp = this.maxHp;
    } else {
      this.hp = Math.min(this.maxHp, this.hp + 2);
    }

    this.startNextRound();
  }

  public setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    this.audio.setPlayingAmbient?.(!paused && (this.phase === 'playing' || this.phase === 'boss'));
    this.pushHudSnapshot();
  }

  public toggleMute(): void {
    this.audio.unlock();
    const next = !this.audio.isMuted();
    this.audio.setMuted(next);
    this.pushHudSnapshot();
  }

  public isMidRun(): boolean {
    return this.phase === 'playing' || this.phase === 'boss_intro' || this.phase === 'boss';
  }

  public getPhase(): GamePhase {
    return this.phase;
  }

  public getSnapshot(): HudSnapshot {
    const activeGear = this.getActiveGearDef();
    const nextGear = this.getNextGearDef();
    let nextGearProgress = 1;
    if (nextGear) {
      const prevReq =
        this.unlockedGear.length > 0
          ? (this.gearThresholds[this.unlockedGear.length - 1]?.takedownsRequired ?? 0)
          : 0;
      const span = Math.max(1, nextGear.takedownsRequired - prevReq);
      nextGearProgress = Math.max(0, Math.min(1, (this.takedowns - prevReq) / span));
    }

    return {
      phase: this.phase,
      paused: this.paused,
      hp: this.hp,
      maxHp: this.maxHp,
      score: this.score,
      bestScore: this.bestScore,
      takedowns: this.takedowns,
      takedownsForBoss: this.roundConfig.takedownsForBoss,
      unlockedGear: [...this.unlockedGear],
      activeGearIcon: activeGear ? activeGear.icon : 'slide_bolt',
      activeGearColor: activeGear ? activeGear.color : '#ff6a1a',
      nextGear,
      nextGearProgress,
      combo: this.combo,
      comboTimerRatio: this.combo > 0 ? Math.max(0, this.comboTimer / COMBO_WINDOW_SEC) : 0,
      slideCooldownRatio:
        this.slideCooldownMax > 0 ? Math.max(0, Math.min(1, this.slideCooldown / this.slideCooldownMax)) : 0,
      isSliding: this.isSliding,
      bossHp: this.bossActive ? this.bossHp : 0,
      bossMaxHp: this.bossMaxHp,
      bossName: this.roundConfig.bossName,
      bossDizzy: this.bossActive && this.bossState === 'dizzy',
      elapsedSec: this.elapsedSec,
      muted: this.audio.isMuted(),
      round: this.round,
      alliesCount: this.allies.length,
      miniBossActive: this.miniBossActive,
      miniBossHp: this.miniBossActive ? this.miniBossHp : 0,
      miniBossMaxHp: this.miniBossMaxHp,
      miniBossName: this.roundConfig.miniBossName,
      roundUpgrades: { ...this.roundUpgrades },
      upgradeChoices: this.upgradeChoices,
      stunned: this.stunTimer > 0,
      canStunRound: this.roundConfig.canStun,
      version: getAppVersion(),
      isEmbedded: isEmbeddedInMxlvl(),
    };
  }

  public triggerSlideAction(): void {
    this.controls.queueSlide();
  }

  public forceBossEncounter(): void {
    if (this.phase !== 'playing') {
      this.startRun();
    }
    this.takedowns = this.roundConfig.takedownsForBoss;
    this.checkGearUnlocks();
    this.beginBossIntro();
  }

  public grantNextGear(): void {
    if (this.phase === 'title' || this.phase === 'gameover') {
      this.startRun();
    }
    const next = this.getNextGearDef();
    if (!next) return;
    this.takedowns = Math.max(this.takedowns, next.takedownsRequired);
    this.checkGearUnlocks();
    this.pushHudSnapshot();
  }

  public triggerGameOver(cause = 'debug_trigger'): void {
    if (this.phase === 'gameover') return;
    this.hp = 0;
    this.handlePlayerDeath(cause);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    document.removeEventListener('visibilitychange', this.boundVisibilityChange);
    this.unsubMute();
    this.unsubPause();
    this.controls.dispose();
    this.world.dispose();
    this.hud.dispose();
    this.audio.dispose();
  }

  // ============================================================================
  // MAIN FRAME UPDATE
  // ============================================================================
  private update(dt: number): void {
    // DemoBot auto-transitions on title / victory / gameover
    if (this.demoBot.isEnabled()) {
      if (this.demoBot.shouldAutoStart(this.phase, dt)) {
        this.startRun();
      } else if (this.phase === 'victory') {
        const pickIdx = this.demoBot.shouldAutoPickUpgrade(this.phase, dt, this.upgradeChoices.length);
        if (pickIdx !== null && this.upgradeChoices[pickIdx]) {
          this.selectUpgrade(this.upgradeChoices[pickIdx].id);
        }
      }
    }

    if (!this.paused) {
      this.cameraShake = Math.max(0, this.cameraShake - dt * 2.8);

      if (this.phase === 'boss_intro') {
        this.elapsedSec += dt;
        this.bossIntroTimer -= dt;
        if (this.bossIntroTimer <= 0) {
          this.phase = 'boss';
          this.bossState = 'idle';
          this.bossStateTimer = 1.4;
          this.audio.setPlayingAmbient?.(true);
        }
      } else if (this.phase === 'playing' || this.phase === 'boss') {
        this.elapsedSec += dt;

        if (this.hitstopTimer > 0) {
          this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
        } else {
          this.stepSimulation(dt);
        }
      }
    }

    this.syncWorld(dt);
    this.hud.updateJoystick?.(this.controls.getJoystickVisual());
    this.pushHudSnapshot();
  }

  private stepSimulation(dt: number): void {
    // Timers
    this.slideCooldown = Math.max(0, this.slideCooldown - dt);
    this.postSlideInvulnTimer = Math.max(0, this.postSlideInvulnTimer - dt);
    this.hurtInvulnTimer = Math.max(0, this.hurtInvulnTimer - dt);
    this.stunTimer = Math.max(0, this.stunTimer - dt);
    this.stunImmunityTimer = Math.max(0, this.stunImmunityTimer - dt);

    if (this.combo > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.combo = 0;
        this.comboTimer = 0;
      }
    }

    // Gather input (DemoBot or Player)
    const input = this.demoBot.isEnabled() ? this.sampleDemoBot(dt) : this.controls.sample();

    // Update Player
    this.updatePlayer(input, dt);
    if (this.phase !== 'playing' && this.phase !== 'boss') return;

    // Update Allies
    this.updateAllies(dt);
    if (this.phase !== 'playing' && this.phase !== 'boss') return;

    // Spawn & Update Enemies
    if (this.phase === 'playing') {
      this.updateSpawning(dt);
    }
    this.updateEnemies(dt);

    // Update Mini-Boss
    if (this.miniBossActive) {
      this.updateMiniBoss(dt);
    }

    // Update Boss
    if (this.bossActive && this.phase === 'boss') {
      this.updateBoss(dt);
    }

    // Update Projectiles & Shock Puddles
    this.updateProjectiles(dt);
    this.updateShockPuddles(dt);
  }

  // ============================================================================
  // PLAYER MOVEMENT & KNEE-SLIDE PHYSICS
  // ============================================================================
  private hasGear(id: GearPartId): boolean {
    return this.unlockedGear.includes(id);
  }

  private getGearTier(): number {
    return this.unlockedGear.length;
  }

  private getSlideDamage(): number {
    return 1 + (this.roundUpgrades.heavy_impact ?? 0);
  }

  private updatePlayer(input: InputState, dt: number): void {
    const delrinStacks = this.roundUpgrades.delrin_glide ?? 0;
    const hasUhmw = this.hasGear('knees_uhmw');
    const hasClackers = this.hasGear('gloves_clackers');
    const hasSteelToes = this.hasGear('boots_steel');
    const hasFerro = this.hasGear('gloves_ferro');
    const hasTitanium = this.hasGear('knees_titanium');
    const hasMagnesium = this.hasGear('rig_magnesium');

    const moveMag = Math.hypot(input.moveX, input.moveZ);
    const hasMoveInput = moveMag > 0.08;
    const normMoveX = hasMoveInput ? input.moveX / moveMag : 0;
    const normMoveZ = hasMoveInput ? input.moveZ / moveMag : 0;

    // Trigger Knee-Slide
    if (
      this.stunTimer <= 0 &&
      !this.isSliding &&
      this.slideCooldown <= 0 &&
      (input.slidePressed || input.slideHeld)
    ) {
      this.startKneeSlide(hasMoveInput ? normMoveX : Math.sin(this.playerFacing), hasMoveInput ? normMoveZ : Math.cos(this.playerFacing));
    }

    if (this.isSliding) {
      this.slideElapsed += dt;
      const progress = Math.min(1, this.slideElapsed / this.slideDuration);

      // Carveable lateral steering during slide
      if (hasMoveInput) {
        const targetAngle = Math.atan2(normMoveX, normMoveZ);
        const curAngle = Math.atan2(this.slideDirX, this.slideDirZ);
        const diff = normalizeAngle(targetAngle - curAngle);
        const carveRate = PLAYER_SLIDE_CARVE_RATE * (hasUhmw ? 1.35 : 1.0);
        const maxStep = carveRate * dt;
        const nextAngle = curAngle + Math.max(-maxStep, Math.min(maxStep, diff));
        this.slideDirX = Math.sin(nextAngle);
        this.slideDirZ = Math.cos(nextAngle);
      }

      // Toe-drag brake in final 18% of slide
      const baseSlideSpd =
        PLAYER_BASE_SLIDE_SPEED *
        (hasUhmw ? 1.22 : 1.0) *
        (hasMagnesium ? 1.18 : 1.0) *
        (1 + 0.16 * delrinStacks);
      const speedCurve = progress < 0.82 ? 1.0 : Math.max(0.32, 1.0 - ((progress - 0.82) / 0.18) * 0.68);
      const speed = baseSlideSpd * speedCurve;

      this.playerVx = this.slideDirX * speed;
      this.playerVz = this.slideDirZ * speed;
      this.playerX += this.playerVx * dt;
      this.playerZ += this.playerVz * dt;
      this.playerFacing = Math.atan2(this.slideDirX, this.slideDirZ);
      this.playerSpeedRatio = 1;

      const clamped = clampToArena(this.playerX, this.playerZ, PLAYER_RADIUS);
      this.playerX = clamped.x;
      this.playerZ = clamped.z;
      if (clamped.hitWall) {
        // Deflect slide smoothly along the non-circular midway wall tangent
        const dot = this.slideDirX * clamped.normalX + this.slideDirZ * clamped.normalZ;
        if (dot < 0) {
          const tx = this.slideDirX - clamped.normalX * dot;
          const tz = this.slideDirZ - clamped.normalZ * dot;
          const tLen = Math.hypot(tx, tz);
          if (tLen > 0.15) {
            this.slideDirX = tx / tLen;
            this.slideDirZ = tz / tLen;
            this.playerFacing = Math.atan2(this.slideDirX, this.slideDirZ);
          }
        }
      }

      // Spark & skid VFX during slide
      this.slideSparkAccum += dt;
      const sparkInterval = hasFerro || hasTitanium || hasMagnesium ? 0.022 : 0.04;
      if (this.slideSparkAccum >= sparkInterval) {
        this.slideSparkAccum = 0;
        const sparkColor = hasMagnesium
          ? 0xffffff
          : hasTitanium
            ? 0xfef08a
            : hasFerro
              ? 0xff6a1a
              : hasSteelToes
                ? 0xfb923c
                : 0xffaa44;
        const sparkCount = hasMagnesium ? 6 : hasFerro ? 5 : 3;
        this.world.spawnSparks(
          this.playerX - this.slideDirX * 0.35,
          0.12,
          this.playerZ - this.slideDirZ * 0.35,
          sparkCount,
          sparkColor,
          -this.slideDirX,
          -this.slideDirZ,
        );
      }

      this.slideSkidAccum += dt;
      if (this.slideSkidAccum >= 0.045) {
        this.slideSkidAccum = 0;
        this.world.spawnSkidMark?.(this.playerX, this.playerZ, this.playerFacing, hasFerro || hasMagnesium);
      }

      // 360° Spark Vortex pull
      const vortexStacks = this.roundUpgrades.spark_vortex ?? 0;
      if (vortexStacks > 0) {
        const pullRadius = 4.8 + (vortexStacks - 1) * 0.8;
        const pullStrength = 8.5 + vortexStacks * 2.5;
        for (let i = 0; i < this.enemies.length; i++) {
          const e = this.enemies[i];
          const dx = this.playerX - e.x;
          const dz = this.playerZ - e.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.5 && dist < pullRadius) {
            const pull = (1 - dist / pullRadius) * pullStrength * dt;
            e.x += (dx / dist) * pull;
            e.z += (dz / dist) * pull;
          }
        }
      }

      // Slide hit detection
      const hitRadius = PLAYER_BASE_SLIDE_HIT_RADIUS * (hasClackers ? 1.35 : 1.0) + (hasMagnesium ? 0.35 : 0);
      this.checkSlideHits(hitRadius);

      if (this.slideElapsed >= this.slideDuration) {
        this.isSliding = false;
        this.postSlideInvulnTimer = PLAYER_SLIDE_POST_INVULN;
        if (hasSteelToes) {
          this.world.spawnSparks(this.playerX, 0.14, this.playerZ, 8, 0xfb923c, -this.slideDirX, -this.slideDirZ);
        }
      }
      return;
    }

    // Upright Sprint movement
    if (this.stunTimer > 0) {
      this.playerVx *= Math.max(0, 1 - dt * 10);
      this.playerVz *= Math.max(0, 1 - dt * 10);
      this.playerSpeedRatio = 0;
    } else if (hasMoveInput) {
      const sprintSpeed =
        PLAYER_BASE_SPEED * (hasUhmw ? 1.22 : 1.0) * (1 + 0.16 * delrinStacks);
      const targetVx = normMoveX * sprintSpeed * Math.min(1, moveMag);
      const targetVz = normMoveZ * sprintSpeed * Math.min(1, moveMag);
      const accel = Math.min(1, dt * 14);
      this.playerVx += (targetVx - this.playerVx) * accel;
      this.playerVz += (targetVz - this.playerVz) * accel;

      const targetFacing = Math.atan2(normMoveX, normMoveZ);
      const diff = normalizeAngle(targetFacing - this.playerFacing);
      this.playerFacing = normalizeAngle(this.playerFacing + diff * Math.min(1, dt * 16));
      this.playerSpeedRatio = Math.min(1, Math.hypot(this.playerVx, this.playerVz) / sprintSpeed);
    } else {
      const drag = Math.max(0, 1 - dt * 12);
      this.playerVx *= drag;
      this.playerVz *= drag;
      this.playerSpeedRatio = Math.max(0, this.playerSpeedRatio - dt * 6);
    }

    this.playerX += this.playerVx * dt;
    this.playerZ += this.playerVz * dt;
    const clamped = clampToArena(this.playerX, this.playerZ, PLAYER_RADIUS);
    this.playerX = clamped.x;
    this.playerZ = clamped.z;
  }

  private startKneeSlide(dirX: number, dirZ: number): void {
    const len = Math.hypot(dirX, dirZ) || 1;
    this.slideDirX = dirX / len;
    this.slideDirZ = dirZ / len;
    this.playerFacing = Math.atan2(this.slideDirX, this.slideDirZ);

    const hasSteelToes = this.hasGear('boots_steel');
    const hasFerro = this.hasGear('gloves_ferro');
    const hasClackers = this.hasGear('gloves_clackers');
    const delrinStacks = this.roundUpgrades.delrin_glide ?? 0;

    this.slideDuration = PLAYER_BASE_SLIDE_DURATION * (hasSteelToes ? 1.28 : 1.0);
    this.slideCooldownMax =
      PLAYER_BASE_SLIDE_COOLDOWN * (hasFerro ? 0.7 : 1.0) * Math.pow(0.88, delrinStacks);
    this.slideCooldown = this.slideCooldownMax;
    this.isSliding = true;
    this.slideElapsed = 0;
    this.slideInstanceId += 1;
    this.slideSparkAccum = 0;
    this.slideSkidAccum = 0;

    this.audio.play({
      type: 'slide_drop',
      tier: this.getGearTier(),
      clack: hasClackers,
    });

    // Initial knee-drop spark burst
    const burstColor = this.hasGear('rig_magnesium')
      ? 0xffffff
      : hasFerro
        ? 0xff6a1a
        : 0xffaa44;
    this.world.spawnSparks(this.playerX, 0.14, this.playerZ, 8, burstColor, -this.slideDirX, -this.slideDirZ);

    // Acoustic Clack Boom between-round upgrade
    const shockStacks = this.roundUpgrades.clack_shockwave ?? 0;
    if (shockStacks > 0) {
      const shockRadius = 2.6 + shockStacks * 0.9;
      this.triggerPlayerShockwave(this.playerX, this.playerZ, shockRadius, 0xfacc15, false);
    }
  }

  private checkSlideHits(hitRadius: number): void {
    const hasTitanium = this.hasGear('knees_titanium');
    const slideDmg = this.getSlideDamage();

    // 1. Enemies
    // Note: damageEnemy() can trigger beginBossIntro() (clearing this.enemies) and
    // triggerPlayerShockwave() can splice other enemies out of this.enemies mid-loop.
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (i >= this.enemies.length) {
        i = this.enemies.length;
        continue;
      }
      const e = this.enemies[i];
      if (!e || e.lastSlideHitId === this.slideInstanceId) continue;
      const dist = Math.hypot(e.x - this.playerX, e.z - this.playerZ);
      if (dist <= hitRadius + e.radius) {
        e.lastSlideHitId = this.slideInstanceId;
        const ex = e.x;
        const ez = e.z;
        const dmg = hasTitanium ? Math.max(2, slideDmg) : slideDmg;
        this.damageEnemy(i, dmg, true);
        if (this.phase !== 'playing' && this.phase !== 'boss') return;
        if (hasTitanium) {
          this.triggerPlayerShockwave(ex, ez, 3.4, 0xfef08a, true);
          if (this.phase !== 'playing' && this.phase !== 'boss') return;
        }
      }
    }

    // 2. Mini-Boss
    if (this.miniBossActive && this.miniBossLastSlideHitId !== this.slideInstanceId) {
      const dist = Math.hypot(this.miniBossX - this.playerX, this.miniBossZ - this.playerZ);
      if (dist <= hitRadius + MINIBOSS_RADIUS) {
        this.miniBossLastSlideHitId = this.slideInstanceId;
        const mult = this.miniBossState === 'dizzy' ? 2 : 1;
        this.damageMiniBoss(slideDmg * mult);
      }
    }

    // 3. Round Boss
    if (this.bossActive && this.phase === 'boss' && this.bossLastSlideHitId !== this.slideInstanceId) {
      const dist = Math.hypot(this.bossX - this.playerX, this.bossZ - this.playerZ);
      if (dist <= hitRadius + BOSS_RADIUS) {
        this.bossLastSlideHitId = this.slideInstanceId;
        const mult = this.bossState === 'dizzy' ? 2 : 1;
        this.damageBoss(slideDmg * mult, this.bossState === 'dizzy');
      }
    }
  }

  private triggerPlayerShockwave(
    x: number,
    z: number,
    radius: number,
    colorHex: number,
    big: boolean,
  ): void {
    this.world.spawnShockwave(x, z, radius, colorHex);
    this.audio.play({ type: 'shockwave', big });

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (i >= this.enemies.length) {
        i = this.enemies.length;
        continue;
      }
      const e = this.enemies[i];
      if (!e) continue;
      const dist = Math.hypot(e.x - x, e.z - z);
      if (dist <= radius + e.radius) {
        this.damageEnemy(i, 1, false);
        if (this.phase !== 'playing' && this.phase !== 'boss') return;
      }
    }
  }

  // ============================================================================
  // DAMAGE, SCORING, GEAR MILESTONES & PLAYER HURT
  // ============================================================================
  private damageEnemy(index: number, damage: number, fromDirectSlide: boolean): void {
    const e = this.enemies[index];
    if (!e) return;
    e.hp -= damage;
    e.hitFlash = 0.16;

    if (e.hp <= 0) {
      const ex = e.x;
      const ez = e.z;
      const dropsHeal = e.dropsHeal;
      this.enemies.splice(index, 1);

      this.combo += 1;
      this.comboTimer = COMBO_WINDOW_SEC;
      if (this.combo > this.bestCombo) {
        this.bestCombo = this.combo;
      }

      const mult = Math.min(SCORE_MAX_COMBO_MULT, 1 + Math.floor(this.combo / 3));
      this.addScore(SCORE_ENEMY_BASE * mult);

      if (this.phase === 'playing') {
        this.takedowns += 1;
      }

      if (dropsHeal && this.hp < this.maxHp) {
        this.hp = Math.min(this.maxHp, this.hp + 1);
        this.hud.pushNotice({
          id: `heal-${this.elapsedSec.toFixed(2)}`,
          text: '+1 HP RECOVERED!',
          icon: 'heart',
          color: '#22c55e',
          priority: 3,
          durationSec: 1.5,
        });
      }

      this.hitstopTimer = Math.max(this.hitstopTimer, HITSTOP_SEC);
      this.cameraShake = Math.min(0.65, this.cameraShake + (fromDirectSlide ? 0.28 : 0.16));

      this.world.spawnHitBurst(ex, 0.7, ez, this.hasGear('knees_titanium') ? 0xfef08a : 0xff6a1a, 14);
      this.audio.play({
        type: 'hit_enemy',
        combo: this.combo,
        titanium: this.hasGear('knees_titanium'),
      });

      this.fireMilestoneOnce('first_slide_takedown', { round: this.round });
      if (this.combo >= 10) {
        this.fireMilestoneOnce('combo_10x', { round: this.round, combo: this.combo });
      }

      if (this.phase === 'playing') {
        this.checkGearUnlocks();
        this.checkMiniBossSpawn();
        if (this.takedowns >= this.roundConfig.takedownsForBoss && !this.bossActive) {
          this.beginBossIntro();
        }
      }
    } else {
      // Knockback surviving heavy enemy slightly
      const dx = e.x - this.playerX;
      const dz = e.z - this.playerZ;
      const dist = Math.hypot(dx, dz) || 1;
      e.x += (dx / dist) * 1.1;
      e.z += (dz / dist) * 1.1;
      this.world.spawnSparks(e.x, 0.6, e.z, 8, 0xffaa44);
      this.audio.play({ type: 'hit_enemy', combo: this.combo, titanium: false });
    }
  }

  private damageMiniBoss(damage: number): void {
    if (!this.miniBossActive) return;
    this.miniBossHp -= damage;
    this.miniBossHitFlash = 0.18;
    this.hitstopTimer = Math.max(this.hitstopTimer, HITSTOP_SEC * 1.15);
    this.cameraShake = Math.min(0.8, this.cameraShake + 0.35);
    this.world.spawnHitBurst(this.miniBossX, 1.0, this.miniBossZ, 0x38bdf8, 16);
    this.audio.play({ type: 'hit_boss', dizzy: this.miniBossState === 'dizzy' });

    if (this.miniBossHp <= 0) {
      const mx = this.miniBossX;
      const mz = this.miniBossZ;
      this.miniBossActive = false;
      this.addScore(SCORE_MINIBOSS);
      this.world.spawnShockwave(mx, mz, 5.2, 0x22d3ee);
      this.world.spawnHitBurst(mx, 1.0, mz, 0x22d3ee, 24);
      this.recruitAlly(mx, mz);
    }
  }

  private damageBoss(damage: number, wasDizzy: boolean): void {
    if (!this.bossActive) return;
    this.bossHp -= damage;
    this.bossHitFlash = 0.2;
    this.hitstopTimer = Math.max(this.hitstopTimer, HITSTOP_SEC * 1.25);
    this.cameraShake = Math.min(0.95, this.cameraShake + (wasDizzy ? 0.55 : 0.32));

    this.combo += 1;
    this.comboTimer = COMBO_WINDOW_SEC;
    if (this.combo > this.bestCombo) this.bestCombo = this.combo;

    this.world.spawnHitBurst(this.bossX, 1.2, this.bossZ, wasDizzy ? 0xfacc15 : 0xff6a1a, 18);
    this.audio.play({ type: 'hit_boss', dizzy: wasDizzy });

    if (this.bossHp <= 0) {
      this.handleBossDefeated();
    }
  }

  private hurtPlayer(damage: number, applyStun: boolean, cause: string): void {
    if (this.isSliding || this.postSlideInvulnTimer > 0 || this.hurtInvulnTimer > 0) {
      return;
    }
    if (this.phase !== 'playing' && this.phase !== 'boss') return;

    this.hp = Math.max(0, this.hp - damage);
    this.hurtInvulnTimer = PLAYER_HURT_INVULN;
    this.combo = 0;
    this.comboTimer = 0;
    this.cameraShake = Math.min(1.0, this.cameraShake + 0.55);

    let stunnedNow = false;
    if (applyStun && this.roundConfig.canStun && this.stunImmunityTimer <= 0) {
      this.stunTimer = PLAYER_STUN_DURATION;
      this.stunImmunityTimer = PLAYER_STUN_IMMUNITY_DURATION;
      stunnedNow = true;
      this.hud.pushNotice({
        id: 'stun-warning',
        text: 'ZAPPED! STUNNED!',
        icon: 'shockwave',
        color: '#22d3ee',
        priority: 1,
        durationSec: 1.4,
      });
    }

    this.world.spawnHitBurst(this.playerX, 0.8, this.playerZ, stunnedNow ? 0x22d3ee : 0xf43f5e, 14);
    this.audio.play({ type: 'player_hurt', stunned: stunnedNow });

    if (this.hp <= 0) {
      this.handlePlayerDeath(cause);
    }
  }

  private handlePlayerDeath(cause: string): void {
    this.phase = 'gameover';
    this.isSliding = false;
    this.audio.setPlayingAmbient?.(false);
    this.audio.play({ type: 'gameover' });

    const isPb = this.score > this.bestScore;
    if (isPb) {
      this.bestScore = this.score;
      this.saveBestScore(this.bestScore);
    }

    const durationMs = Math.round(performance.now() - this.runStartMs);
    sdkScore(this.score, { round: this.round, best_combo: this.bestCombo });
    sdkDeath({ cause, round: this.round, score: this.score });
    sdkRunEnd({
      score: this.score,
      outcome: 'loss',
      cause,
      duration_ms: durationMs,
      durationSec: Math.round(durationMs / 1000),
      is_pb: isPb,
      round: this.round,
    });

    this.pushHudSnapshot();
  }

  private addScore(points: number): void {
    this.score += Math.floor(points);
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      this.saveBestScore(this.bestScore);
    }
    // Report score updates to MXLVL SDK on meaningful increments
    if (this.score - this.lastReportedScore >= 500) {
      this.lastReportedScore = this.score;
      sdkScore(this.score, { round: this.round });
    }
  }

  private checkGearUnlocks(): void {
    for (let i = 0; i < this.gearThresholds.length; i++) {
      const part = this.gearThresholds[i];
      if (this.takedowns >= part.takedownsRequired && !this.unlockedGear.includes(part.id)) {
        this.unlockedGear.push(part.id);
        this.hp = Math.min(this.maxHp, this.hp + 1);
        const tier = this.unlockedGear.length;

        this.world.spawnShockwave(this.playerX, this.playerZ, 4.2, parseInt(part.color.replace('#', ''), 16) || 0xff6a1a);
        this.world.spawnSparks(this.playerX, 0.5, this.playerZ, 18, parseInt(part.color.replace('#', ''), 16) || 0xff6a1a);
        this.audio.play({ type: 'gear_unlock', tier });

        this.hud.pushNotice({
          id: `gear-${part.id}-r${this.round}`,
          text: `${part.shortName.toUpperCase()}: ${part.boostText} (+1 HP)`,
          icon: part.icon,
          color: part.color,
          priority: 1,
          durationSec: 2.6,
        });

        if (tier === 3) {
          this.fireMilestoneOnce('gear_tier_3', { round: this.round });
        } else if (tier === 6) {
          this.fireMilestoneOnce('gear_tier_6_brigade_pro', { round: this.round });
        }
      }
    }
  }

  private getActiveGearDef(): GearPartDef | null {
    if (this.unlockedGear.length === 0) return null;
    const activeId = this.unlockedGear[this.unlockedGear.length - 1];
    return this.gearThresholds.find((g) => g.id === activeId) ?? GEAR_PARTS[this.unlockedGear.length - 1] ?? null;
  }

  private getNextGearDef(): GearPartDef | null {
    for (let i = 0; i < this.gearThresholds.length; i++) {
      if (!this.unlockedGear.includes(this.gearThresholds[i].id)) {
        return this.gearThresholds[i];
      }
    }
    return null;
  }

  private fireMilestoneOnce(id: string, props?: Record<string, string | number | boolean>): void {
    if (this.firedMilestones.has(id)) return;
    this.firedMilestones.add(id);
    sdkMilestone(id, props);
  }

  // ============================================================================
  // ENEMIES (6 TYPES, BOUNDARY HYSTERESIS, ANTI-ORBIT SPIN BREAKERS)
  // ============================================================================
  private updateSpawning(dt: number): void {
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.enemies.length < this.roundConfig.maxActiveEnemies) {
      this.spawnEnemy();
      const baseInterval = Math.max(0.55, 1.35 - (this.round - 1) * 0.14);
      this.spawnTimer = baseInterval * (0.75 + Math.random() * 0.5);
    }
  }

  private spawnEnemy(forcedKind?: EnemyKind, dropsHeal = false): void {
    const kinds = this.roundConfig.unlockedKinds;
    const kind = forcedKind ?? kinds[Math.floor(Math.random() * kinds.length)];
    const radius = ENEMY_RADII[kind];

    // Pick non-circular perimeter spawn point at least 8.5m away from player
    let angle = Math.random() * Math.PI * 2;
    let spawnX = 0;
    let spawnZ = 0;
    const spawnInset = Math.max(1.4, radius + 0.6);
    for (let attempt = 0; attempt < 6; attempt++) {
      const spawnR = Math.max(2, getArenaRadiusAtAngle(angle) - spawnInset);
      const candidateX = Math.cos(angle) * spawnR;
      const candidateZ = Math.sin(angle) * spawnR;
      spawnX = candidateX;
      spawnZ = candidateZ;
      if (Math.hypot(candidateX - this.playerX, candidateZ - this.playerZ) >= 8.5) {
        break;
      }
      angle += Math.PI / 3;
    }

    const clampedSpawn = clampToArena(spawnX, spawnZ, radius + 0.4);
    const x = clampedSpawn.x;
    const z = clampedSpawn.z;

    let baseSpeed = 3.5;
    let hp = 1;
    if (kind === 'sprinter') {
      baseSpeed = 5.2;
      hp = 1;
    } else if (kind === 'brute') {
      baseSpeed = 2.6;
      hp = 2;
    } else if (kind === 'rival_slider') {
      baseSpeed = 4.0;
      hp = 2;
    } else if (kind === 'pyro_jester') {
      baseSpeed = 3.7;
      hp = 1;
    } else if (kind === 'taser_warden') {
      baseSpeed = 3.1;
      hp = 2;
    }

    this.enemies.push({
      id: this.nextEntityId++,
      kind,
      x,
      z,
      vx: 0,
      vz: 0,
      facingAngle: Math.atan2(this.playerX - x, this.playerZ - z),
      radius,
      hp,
      maxHp: hp,
      speed: baseSpeed * this.roundConfig.enemySpeedMult,
      flankSign: Math.random() < 0.5 ? 1 : -1,
      orbitTimer: 1.5 + Math.random() * 2.0,
      actionCooldown: 1.4 + Math.random() * 1.6,
      telegraphTimer: 0,
      telegraphDuration: 0.8,
      isSliding: false,
      slideTimer: 0,
      slideDirX: 0,
      slideDirZ: 1,
      hitFlash: 0,
      dropsHeal,
      lastSlideHitId: -1,
    });
  }

  private updateEnemies(dt: number): void {
    const aggression = this.roundConfig.aiAggression;

    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      e.hitFlash = Math.max(0, e.hitFlash - dt);
      e.actionCooldown = Math.max(0, e.actionCooldown - dt);

      // Anti-orbit spin breaker: periodically flip flank direction or commit inward
      e.orbitTimer -= dt;
      if (e.orbitTimer <= 0) {
        e.flankSign = -e.flankSign;
        e.orbitTimer = 1.6 + Math.random() * 1.8;
      }

      const dx = this.playerX - e.x;
      const dz = this.playerZ - e.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      const nx = dx / dist;
      const nz = dz / dist;

      // Special enemy behaviors
      if (e.kind === 'rival_slider') {
        if (e.isSliding) {
          e.slideTimer -= dt;
          const slideSpd = 15.2 * this.roundConfig.enemySpeedMult;
          e.vx = e.slideDirX * slideSpd;
          e.vz = e.slideDirZ * slideSpd;
          e.x += e.vx * dt;
          e.z += e.vz * dt;
          if (Math.random() < 0.45) {
            this.world.spawnSparks(e.x, 0.12, e.z, 2, 0xf43f5e, -e.slideDirX, -e.slideDirZ);
          }
          if (e.slideTimer <= 0) {
            e.isSliding = false;
            e.actionCooldown = 2.4 - aggression * 0.6;
          }
        } else if (e.telegraphTimer > 0) {
          e.telegraphTimer -= dt;
          e.vx *= 0.85;
          e.vz *= 0.85;
          e.facingAngle = Math.atan2(e.slideDirX, e.slideDirZ);
          if (e.telegraphTimer <= 0) {
            e.isSliding = true;
            e.slideTimer = 0.36;
          }
        } else if (e.actionCooldown <= 0 && dist < 9.5 && dist > 2.5) {
          e.telegraphDuration = 0.72;
          e.telegraphTimer = e.telegraphDuration;
          e.slideDirX = nx;
          e.slideDirZ = nz;
        } else {
          this.steerEnemyTowardPlayer(e, nx, nz, dist, 0.25, dt);
        }
      } else if (e.kind === 'pyro_jester') {
        if (e.telegraphTimer > 0) {
          e.telegraphTimer -= dt;
          e.facingAngle = Math.atan2(nx, nz);
          if (e.telegraphTimer <= 0) {
            // Predictive ember flare
            const leadTime = Math.min(0.45, dist / this.roundConfig.projectileSpeed);
            const aimX = this.playerX + this.playerVx * leadTime * 0.5 - e.x;
            const aimZ = this.playerZ + this.playerVz * leadTime * 0.5 - e.z;
            const aimLen = Math.hypot(aimX, aimZ) || 1;
            this.spawnProjectile(
              e.x,
              e.z,
              (aimX / aimLen) * this.roundConfig.projectileSpeed,
              (aimZ / aimLen) * this.roundConfig.projectileSpeed,
              'ember',
            );
            e.actionCooldown = 2.6 - aggression * 0.6;
          }
        } else {
          // Maintain mid-range 7-10m
          const radialFactor = dist < 6.5 ? -0.6 : dist > 10.5 ? 1.0 : 0.15;
          const steerX = nx * radialFactor + -nz * e.flankSign * 0.7;
          const steerZ = nz * radialFactor + nx * e.flankSign * 0.7;
          const sm = Math.hypot(steerX, steerZ) || 1;
          e.vx += ((steerX / sm) * e.speed - e.vx) * Math.min(1, dt * 6);
          e.vz += ((steerZ / sm) * e.speed - e.vz) * Math.min(1, dt * 6);
          e.x += e.vx * dt;
          e.z += e.vz * dt;
          e.facingAngle = Math.atan2(nx, nz);

          if (e.actionCooldown <= 0 && dist < 13.5) {
            e.telegraphDuration = 0.68;
            e.telegraphTimer = e.telegraphDuration;
          }
        }
      } else if (e.kind === 'taser_warden') {
        if (e.telegraphTimer > 0) {
          e.telegraphTimer -= dt;
          e.vx *= 0.85;
          e.vz *= 0.85;
          if (e.telegraphTimer <= 0) {
            this.world.spawnShockwave(e.x, e.z, 3.6, 0x22d3ee);
            this.audio.play({ type: 'shockwave', big: false });
            this.spawnShockPuddle(e.x, e.z, 2.3, 3.4);
            if (dist <= 3.6 + PLAYER_RADIUS) {
              this.hurtPlayer(1, true, 'taser_warden_zap');
            }
            e.actionCooldown = 3.1 - aggression * 0.5;
          }
        } else if (e.actionCooldown <= 0 && dist < 4.5) {
          e.telegraphDuration = 0.92;
          e.telegraphTimer = e.telegraphDuration;
        } else {
          this.steerEnemyTowardPlayer(e, nx, nz, dist, 0.15, dt);
        }
      } else {
        // crawler, sprinter, brute
        const flankWeight = e.kind === 'sprinter' ? 0.42 : e.kind === 'crawler' ? 0.18 : 0.08;
        this.steerEnemyTowardPlayer(e, nx, nz, dist, flankWeight, dt);
      }

      // Soft separation between enemies
      for (let j = i + 1; j < this.enemies.length; j++) {
        const other = this.enemies[j];
        const sdx = e.x - other.x;
        const sdz = e.z - other.z;
        const minDist = e.radius + other.radius + 0.15;
        const dSq = sdx * sdx + sdz * sdz;
        if (dSq > 0.0001 && dSq < minDist * minDist) {
          const d = Math.sqrt(dSq);
          const push = (minDist - d) * 0.5;
          const px = (sdx / d) * push;
          const pz = (sdz / d) * push;
          e.x += px;
          e.z += pz;
          other.x -= px;
          other.z -= pz;
        }
      }

      // Boundary hysteresis along true non-circular plaza normal
      const clamped = clampToArena(e.x, e.z, e.radius);
      if (clamped.hitWall) {
        e.x = clamped.x;
        e.z = clamped.z;
        // Nudge velocity cleanly inward along the wall normal
        e.vx += clamped.normalX * 2.5;
        e.vz += clamped.normalZ * 2.5;
      }

      // Player contact damage
      const pDist = Math.hypot(this.playerX - e.x, this.playerZ - e.z);
      if (pDist < e.radius + PLAYER_RADIUS * 0.85) {
        this.hurtPlayer(1, false, `enemy_${e.kind}`);
      }
    }
  }

  private steerEnemyTowardPlayer(
    e: EnemyEntity,
    nx: number,
    nz: number,
    dist: number,
    flankWeight: number,
    dt: number,
  ): void {
    // Drop flank weight when close so enemies commit instead of orbiting
    const effectiveFlank = dist < 3.0 ? flankWeight * 0.15 : flankWeight;
    const steerX = nx + -nz * e.flankSign * effectiveFlank;
    const steerZ = nz + nx * e.flankSign * effectiveFlank;
    const sm = Math.hypot(steerX, steerZ) || 1;
    const targetVx = (steerX / sm) * e.speed;
    const targetVz = (steerZ / sm) * e.speed;
    const lerp = Math.min(1, dt * 6.5);
    e.vx += (targetVx - e.vx) * lerp;
    e.vz += (targetVz - e.vz) * lerp;
    e.x += e.vx * dt;
    e.z += e.vz * dt;
    if (Math.hypot(e.vx, e.vz) > 0.2) {
      e.facingAngle = Math.atan2(e.vx, e.vz);
    }
  }

  // ============================================================================
  // MINI-BOSS (RIVAL CREW CAPTAIN) & BRIGADE WINGMAN ALLIES
  // ============================================================================
  private checkMiniBossSpawn(): void {
    if (this.miniBossActive || this.bossActive) return;
    if (this.spawnedMiniBossCount >= this.roundConfig.miniBossMilestones.length) return;
    const threshold = this.roundConfig.miniBossMilestones[this.spawnedMiniBossCount];
    if (this.takedowns >= threshold) {
      this.spawnedMiniBossCount += 1;
      this.spawnMiniBoss();
    }
  }

  private spawnMiniBoss(): void {
    const angle = Math.atan2(this.playerZ, this.playerX) + Math.PI;
    const spawnR = Math.max(3, getArenaRadiusAtAngle(angle) - 3.0);
    const clampedSpawn = clampToArena(Math.cos(angle) * spawnR, Math.sin(angle) * spawnR, MINIBOSS_RADIUS + 0.8);
    this.miniBossActive = true;
    this.miniBossX = clampedSpawn.x;
    this.miniBossZ = clampedSpawn.z;
    this.miniBossVx = 0;
    this.miniBossVz = 0;
    this.miniBossMaxHp = this.roundConfig.miniBossHp;
    this.miniBossHp = this.miniBossMaxHp;
    this.miniBossState = 'chase';
    this.miniBossStateTimer = 1.6;
    this.miniBossHitFlash = 0;
    this.miniBossLastSlideHitId = -1;

    this.world.spawnShockwave(this.miniBossX, this.miniBossZ, 4.5, 0xf43f5e);
    this.audio.play({ type: 'boss_stomp' });

    this.hud.pushNotice({
      id: `miniboss-${this.round}-${this.spawnedMiniBossCount}`,
      text: `${this.roundConfig.miniBossName} DROPPED IN!`,
      icon: 'crew_skull',
      color: '#f43f5e',
      priority: 1,
      durationSec: 2.5,
    });
  }

  private updateMiniBoss(dt: number): void {
    this.miniBossHitFlash = Math.max(0, this.miniBossHitFlash - dt);
    this.miniBossStateTimer -= dt;

    const dx = this.playerX - this.miniBossX;
    const dz = this.playerZ - this.miniBossZ;
    const dist = Math.hypot(dx, dz) || 0.001;
    const nx = dx / dist;
    const nz = dz / dist;

    if (this.miniBossState === 'chase') {
      const spd = 4.6 * this.roundConfig.enemySpeedMult;
      this.miniBossVx += (nx * spd - this.miniBossVx) * Math.min(1, dt * 6);
      this.miniBossVz += (nz * spd - this.miniBossVz) * Math.min(1, dt * 6);
      this.miniBossX += this.miniBossVx * dt;
      this.miniBossZ += this.miniBossVz * dt;
      this.miniBossFacing = Math.atan2(nx, nz);

      if (this.miniBossStateTimer <= 0 && dist < 13) {
        this.miniBossState = 'telegraph';
        this.miniBossTelegraphDuration = 0.85;
        this.miniBossStateTimer = this.miniBossTelegraphDuration;
        this.miniBossChargeDirX = nx;
        this.miniBossChargeDirZ = nz;
      }
    } else if (this.miniBossState === 'telegraph') {
      this.miniBossVx *= 0.85;
      this.miniBossVz *= 0.85;
      this.miniBossFacing = Math.atan2(this.miniBossChargeDirX, this.miniBossChargeDirZ);
      if (this.miniBossStateTimer <= 0) {
        this.miniBossState = 'slide_charge';
        this.miniBossStateTimer = 0.72;
        this.audio.play({ type: 'slide_drop', tier: 4, clack: true });
      }
    } else if (this.miniBossState === 'slide_charge') {
      const chargeSpd = 18.8 * this.roundConfig.enemySpeedMult;
      this.miniBossVx = this.miniBossChargeDirX * chargeSpd;
      this.miniBossVz = this.miniBossChargeDirZ * chargeSpd;
      this.miniBossX += this.miniBossVx * dt;
      this.miniBossZ += this.miniBossVz * dt;

      if (Math.random() < 0.65) {
        this.world.spawnSparks(
          this.miniBossX,
          0.14,
          this.miniBossZ,
          3,
          0xff6a1a,
          -this.miniBossChargeDirX,
          -this.miniBossChargeDirZ,
        );
      }

      const clamped = clampToArena(this.miniBossX, this.miniBossZ, MINIBOSS_RADIUS);
      if (clamped.hitWall || this.miniBossStateTimer <= 0) {
        this.miniBossX = clamped.x;
        this.miniBossZ = clamped.z;
        this.miniBossState = 'dizzy';
        this.miniBossStateTimer = 2.1;
        this.audio.play({ type: 'boss_dizzy' });
        this.world.spawnSparks(this.miniBossX, 0.8, this.miniBossZ, 12, 0xfacc15);
      }
    } else if (this.miniBossState === 'dizzy') {
      this.miniBossVx *= 0.85;
      this.miniBossVz *= 0.85;
      if (this.miniBossStateTimer <= 0) {
        this.miniBossState = 'chase';
        this.miniBossStateTimer = 1.6;
      }
    }

    const clamped = clampToArena(this.miniBossX, this.miniBossZ, MINIBOSS_RADIUS);
    this.miniBossX = clamped.x;
    this.miniBossZ = clamped.z;

    if (this.miniBossState !== 'dizzy') {
      const pDist = Math.hypot(this.playerX - this.miniBossX, this.playerZ - this.miniBossZ);
      if (pDist < MINIBOSS_RADIUS + PLAYER_RADIUS * 0.85) {
        this.hurtPlayer(1, false, 'miniboss_hit');
      }
    }
  }

  private recruitAlly(x: number, z: number): void {
    this.audio.play({ type: 'ally_recruit' });
    this.fireMilestoneOnce('miniboss_recruited', { round: this.round });

    if (this.allies.length < MAX_ALLIES) {
      this.allies.push({
        id: this.nextEntityId++,
        x,
        z,
        vx: 0,
        vz: 0,
        facingAngle: 0,
        isSliding: false,
        slideTimer: 0,
        slideCooldown: 0.8,
        slideDirX: 0,
        slideDirZ: 1,
        sparkAccum: 0,
      });
      this.hud.pushNotice({
        id: `ally-recruited-${this.allies.length}`,
        text: `WINGMAN RECRUITED! (${this.allies.length}/${MAX_ALLIES} BRIGADE)`,
        icon: 'crew_skull',
        color: '#22d3ee',
        priority: 1,
        durationSec: 2.5,
      });
    } else {
      this.hp = Math.min(this.maxHp, this.hp + 1);
      this.hud.pushNotice({
        id: `ally-full-${this.elapsedSec.toFixed(1)}`,
        text: 'CREW FULL — +750 PTS & +1 HP!',
        icon: 'heart',
        color: '#22d3ee',
        priority: 2,
        durationSec: 2.0,
      });
    }
  }

  private updateAllies(dt: number): void {
    const crewStacks = this.roundUpgrades.brigade_crew ?? 0;
    const speedMult = 1 + crewStacks * 0.22;
    const allyDmg = 1 + crewStacks;

    for (let i = 0; i < this.allies.length; i++) {
      const a = this.allies[i];
      a.slideCooldown = Math.max(0, a.slideCooldown - dt);

      // Find nearest target (enemy, miniboss, or boss)
      let tx = this.playerX + Math.cos(this.elapsedSec + i * 2.1) * 3.2;
      let tz = this.playerZ + Math.sin(this.elapsedSec + i * 2.1) * 3.2;
      let hasCombatTarget = false;
      let bestDist = Infinity;

      for (let eIdx = 0; eIdx < this.enemies.length; eIdx++) {
        const e = this.enemies[eIdx];
        const d = Math.hypot(e.x - a.x, e.z - a.z);
        if (d < bestDist) {
          bestDist = d;
          tx = e.x;
          tz = e.z;
          hasCombatTarget = true;
        }
      }

      if (!hasCombatTarget && this.miniBossActive) {
        tx = this.miniBossX;
        tz = this.miniBossZ;
        bestDist = Math.hypot(tx - a.x, tz - a.z);
        hasCombatTarget = true;
      }

      if (!hasCombatTarget && this.bossActive && this.phase === 'boss') {
        tx = this.bossX;
        tz = this.bossZ;
        bestDist = Math.hypot(tx - a.x, tz - a.z);
        hasCombatTarget = true;
      }

      const dx = tx - a.x;
      const dz = tz - a.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      const nx = dx / dist;
      const nz = dz / dist;

      if (a.isSliding) {
        a.slideTimer -= dt;
        const slideSpd = 18.5 * speedMult;
        a.vx = a.slideDirX * slideSpd;
        a.vz = a.slideDirZ * slideSpd;
        a.x += a.vx * dt;
        a.z += a.vz * dt;
        a.facingAngle = Math.atan2(a.slideDirX, a.slideDirZ);

        a.sparkAccum += dt;
        if (a.sparkAccum >= 0.04) {
          a.sparkAccum = 0;
          this.world.spawnSparks(a.x, 0.12, a.z, 2, 0x22d3ee, -a.slideDirX, -a.slideDirZ);
        }

        // Check ally slide hits
        for (let eIdx = this.enemies.length - 1; eIdx >= 0; eIdx--) {
          if (eIdx >= this.enemies.length) {
            eIdx = this.enemies.length;
            continue;
          }
          const e = this.enemies[eIdx];
          if (!e) continue;
          if (Math.hypot(e.x - a.x, e.z - a.z) <= ALLY_RADIUS + e.radius + 0.55) {
            this.damageEnemy(eIdx, allyDmg, false);
            if (this.phase !== 'playing' && this.phase !== 'boss') return;
          }
        }
        if (this.miniBossActive && Math.hypot(this.miniBossX - a.x, this.miniBossZ - a.z) <= ALLY_RADIUS + MINIBOSS_RADIUS + 0.4) {
          this.damageMiniBoss(allyDmg);
          a.isSliding = false;
        }
        if (this.bossActive && this.phase === 'boss' && Math.hypot(this.bossX - a.x, this.bossZ - a.z) <= ALLY_RADIUS + BOSS_RADIUS + 0.4) {
          this.damageBoss(allyDmg, this.bossState === 'dizzy');
          a.isSliding = false;
          if (this.phase !== 'boss') return;
        }

        if (a.slideTimer <= 0) {
          a.isSliding = false;
          a.slideCooldown = Math.max(0.75, 1.35 - crewStacks * 0.15);
        }
      } else {
        const sprintSpd = 7.4 * speedMult;
        a.vx += (nx * sprintSpd - a.vx) * Math.min(1, dt * 8);
        a.vz += (nz * sprintSpd - a.vz) * Math.min(1, dt * 8);
        a.x += a.vx * dt;
        a.z += a.vz * dt;
        if (Math.hypot(a.vx, a.vz) > 0.2) {
          a.facingAngle = Math.atan2(a.vx, a.vz);
        }

        if (hasCombatTarget && a.slideCooldown <= 0 && dist < 6.8 && dist > 1.4) {
          a.isSliding = true;
          a.slideTimer = 0.26;
          a.slideDirX = nx;
          a.slideDirZ = nz;
        }
      }

      const clamped = clampToArena(a.x, a.z, ALLY_RADIUS);
      a.x = clamped.x;
      a.z = clamped.z;
    }
  }

  // ============================================================================
  // ROUND BOSS ENCOUNTER & VICTORY DRAFT
  // ============================================================================
  private beginBossIntro(): void {
    this.phase = 'boss_intro';
    this.bossIntroTimer = BOSS_INTRO_SEC;

    // Clear normal enemies for dramatic showdown
    this.enemies.length = 0;
    this.projectiles.length = 0;
    this.miniBossActive = false;

    this.bossActive = true;
    this.bossX = 0;
    this.bossZ = -10.5;
    this.bossVx = 0;
    this.bossVz = 0;
    this.bossFacing = 0;
    this.bossMaxHp = this.roundConfig.bossMaxHp;
    this.bossHp = this.bossMaxHp;
    this.bossState = 'idle';
    this.bossStateTimer = 1.6;
    this.bossHitFlash = 0;
    this.bossLastSlideHitId = -1;
    this.bossAttackIndex = 0;

    // Position player cleanly facing the boss
    this.playerX = 0;
    this.playerZ = 7.5;
    this.playerVx = 0;
    this.playerVz = 0;
    this.isSliding = false;
    this.playerFacing = Math.PI;

    this.cameraShake = 0.6;
    this.world.spawnShockwave(this.bossX, this.bossZ, 6.5, 0xf43f5e);
    this.audio.play({ type: 'boss_intro' });

    this.hud.pushNotice({
      id: `boss-intro-${this.round}`,
      text: `BOSS: ${this.roundConfig.bossName}`,
      icon: 'skull',
      color: '#f43f5e',
      priority: 1,
      durationSec: 2.8,
    });
  }

  private updateBoss(dt: number): void {
    this.bossHitFlash = Math.max(0, this.bossHitFlash - dt);
    this.bossStateTimer -= dt;

    const dx = this.playerX - this.bossX;
    const dz = this.playerZ - this.bossZ;
    const dist = Math.hypot(dx, dz) || 0.001;
    const nx = dx / dist;
    const nz = dz / dist;

    if (this.bossState === 'idle') {
      const spd = 3.5 * this.roundConfig.bossSpeedMult;
      this.bossVx += (nx * spd - this.bossVx) * Math.min(1, dt * 5);
      this.bossVz += (nz * spd - this.bossVz) * Math.min(1, dt * 5);
      this.bossX += this.bossVx * dt;
      this.bossZ += this.bossVz * dt;
      this.bossFacing = Math.atan2(nx, nz);

      if (this.bossStateTimer <= 0) {
        // Cycle: Charge -> Stomp -> Charge -> Summon
        const step = this.bossAttackIndex % 4;
        this.bossAttackIndex += 1;

        if (step === 0 || step === 2) {
          this.bossState = 'charge_telegraph';
          this.bossTelegraphDuration = Math.max(0.62, 0.88 - (this.round - 1) * 0.05);
          this.bossStateTimer = this.bossTelegraphDuration;
          // Velocity-leading aim
          const leadX = this.playerX + this.playerVx * 0.28 - this.bossX;
          const leadZ = this.playerZ + this.playerVz * 0.28 - this.bossZ;
          const lLen = Math.hypot(leadX, leadZ) || 1;
          this.bossChargeDirX = leadX / lLen;
          this.bossChargeDirZ = leadZ / lLen;
        } else if (step === 1) {
          this.bossState = 'stomp_telegraph';
          this.bossTelegraphDuration = Math.max(0.68, 0.95 - (this.round - 1) * 0.05);
          this.bossStateTimer = this.bossTelegraphDuration;
        } else {
          this.bossState = 'summon';
          this.bossStateTimer = 0.85;
          const count = Math.min(3, 2 + Math.floor(this.round / 3));
          for (let k = 0; k < count; k++) {
            this.spawnEnemy('crawler', true);
          }
          this.world.spawnShockwave(this.bossX, this.bossZ, 4.2, 0xa855f7);
          this.audio.play({ type: 'boss_stomp' });
        }
      }
    } else if (this.bossState === 'stomp_telegraph') {
      this.bossVx *= 0.84;
      this.bossVz *= 0.84;
      this.bossFacing = Math.atan2(nx, nz);
      if (this.bossStateTimer <= 0) {
        this.bossState = 'stomp_impact';
        this.bossStateTimer = 0.42;
        const stompRadius = 5.0;
        this.world.spawnShockwave(this.bossX, this.bossZ, stompRadius, 0xf43f5e);
        this.cameraShake = Math.min(1.0, this.cameraShake + 0.55);
        this.audio.play({ type: 'boss_stomp' });

        if (dist <= stompRadius + PLAYER_RADIUS) {
          this.hurtPlayer(1, this.round >= 4, 'boss_stomp');
        }

        // R4+ shock puddle
        if (this.round >= 4) {
          this.spawnShockPuddle(this.bossX, this.bossZ, 3.0, 4.0);
        }

        // R5+ radial ember burst
        if (this.round >= 5) {
          const bolts = 8;
          for (let b = 0; b < bolts; b++) {
            const a = (b / bolts) * Math.PI * 2;
            this.spawnProjectile(
              this.bossX,
              this.bossZ,
              Math.cos(a) * this.roundConfig.projectileSpeed,
              Math.sin(a) * this.roundConfig.projectileSpeed,
              'ember',
            );
          }
        }
      }
    } else if (this.bossState === 'stomp_impact') {
      if (this.bossStateTimer <= 0) {
        this.bossState = 'idle';
        this.bossStateTimer = Math.max(1.1, 1.75 - (this.round - 1) * 0.12);
      }
    } else if (this.bossState === 'charge_telegraph') {
      this.bossVx *= 0.82;
      this.bossVz *= 0.82;
      this.bossFacing = Math.atan2(this.bossChargeDirX, this.bossChargeDirZ);
      if (this.bossStateTimer <= 0) {
        this.bossState = 'charging';
        this.bossStateTimer = 1.25;
        this.audio.play({ type: 'slide_drop', tier: 6, clack: true });
      }
    } else if (this.bossState === 'charging') {
      const chargeSpd = 21.0 * this.roundConfig.bossSpeedMult;
      this.bossVx = this.bossChargeDirX * chargeSpd;
      this.bossVz = this.bossChargeDirZ * chargeSpd;
      this.bossX += this.bossVx * dt;
      this.bossZ += this.bossVz * dt;

      if (Math.random() < 0.75) {
        this.world.spawnSparks(
          this.bossX,
          0.18,
          this.bossZ,
          4,
          0xff6a1a,
          -this.bossChargeDirX,
          -this.bossChargeDirZ,
        );
      }

      const clamped = clampToArena(this.bossX, this.bossZ, BOSS_RADIUS);
      if (clamped.hitWall) {
        this.bossX = clamped.x;
        this.bossZ = clamped.z;
        this.bossState = 'dizzy';
        this.bossStateTimer = this.roundConfig.bossDizzyDuration;
        this.cameraShake = Math.min(1.0, this.cameraShake + 0.65);
        this.world.spawnShockwave(this.bossX, this.bossZ, 4.8, 0xfacc15);
        this.world.spawnSparks(this.bossX, 1.2, this.bossZ, 20, 0xfacc15);
        this.audio.play({ type: 'boss_dizzy' });

        this.hud.pushNotice({
          id: `boss-dizzy-${this.elapsedSec.toFixed(1)}`,
          text: 'BOSS DIZZY! SLIDE FOR 2X DAMAGE!',
          icon: 'strike_plate',
          color: '#facc15',
          priority: 1,
          durationSec: 2.0,
        });
      } else if (this.bossStateTimer <= 0) {
        this.bossState = 'idle';
        this.bossStateTimer = 1.4;
      }
    } else if (this.bossState === 'dizzy') {
      this.bossVx *= 0.85;
      this.bossVz *= 0.85;
      if (this.bossStateTimer <= 0) {
        this.bossState = 'idle';
        this.bossStateTimer = 1.4;
      }
    } else if (this.bossState === 'summon') {
      if (this.bossStateTimer <= 0) {
        this.bossState = 'idle';
        this.bossStateTimer = 1.5;
      }
    }

    const clamped = clampToArena(this.bossX, this.bossZ, BOSS_RADIUS);
    this.bossX = clamped.x;
    this.bossZ = clamped.z;

    if (this.bossState !== 'dizzy') {
      const pDist = Math.hypot(this.playerX - this.bossX, this.playerZ - this.bossZ);
      if (pDist < BOSS_RADIUS + PLAYER_RADIUS * 0.85) {
        this.hurtPlayer(1, false, 'boss_contact');
      }
    }
  }

  private handleBossDefeated(): void {
    const bx = this.bossX;
    const bz = this.bossZ;
    this.bossActive = false;
    this.enemies.length = 0;
    this.projectiles.length = 0;
    this.puddles.length = 0;

    this.addScore(SCORE_BOSS_BASE * this.round);
    sdkScore(this.score, { round: this.round, boss_defeated: true });

    if (this.round === 1) {
      this.fireMilestoneOnce('boss_defeated_r1', { score: this.score });
    } else if (this.round === 3) {
      this.fireMilestoneOnce('boss_defeated_r3', { score: this.score });
    }

    this.world.spawnShockwave(bx, bz, 8.5, 0xff6a1a);
    this.world.spawnHitBurst(bx, 1.4, bz, 0xfacc15, 32);
    this.audio.setPlayingAmbient?.(false);
    this.audio.play({ type: 'victory' });

    // Pick 3 distinct roguelite upgrades
    const pool = [...ROUND_UPGRADES];
    const choices: RoundUpgradeDef[] = [];
    while (choices.length < 3 && pool.length > 0) {
      const idx = Math.floor(Math.random() * pool.length);
      choices.push(pool.splice(idx, 1)[0]);
    }
    this.upgradeChoices = choices;
    this.phase = 'victory';
    this.pushHudSnapshot();
  }

  private startNextRound(): void {
    this.round += 1;
    this.roundConfig = getRoundConfig(this.round);
    this.gearThresholds = getGearThresholds(this.roundConfig.takedownsForBoss);
    this.unlockedGear = [];
    this.takedowns = 0;
    this.spawnedMiniBossCount = 0;
    this.upgradeChoices = [];
    this.enemies.length = 0;
    this.projectiles.length = 0;
    this.puddles.length = 0;
    this.miniBossActive = false;
    this.bossActive = false;
    this.phase = 'playing';
    this.spawnTimer = 0.4;
    this.hurtInvulnTimer = 0.8;
    this.audio.setPlayingAmbient?.(true);

    this.spawnEnemy();
    this.spawnEnemy();
    this.spawnEnemy();

    this.hud.pushNotice({
      id: `round-start-${this.round}`,
      text: `ROUND ${this.round}: ${this.roundConfig.bossName} AWAITS!`,
      icon: 'slide_bolt',
      color: '#ff6a1a',
      priority: 1,
      durationSec: 2.6,
    });

    this.pushHudSnapshot();
  }

  // ============================================================================
  // PROJECTILES & SHOCK PUDDLES
  // ============================================================================
  private spawnProjectile(x: number, z: number, vx: number, vz: number, kind: 'ember' | 'shock'): void {
    this.projectiles.push({
      id: this.nextEntityId++,
      x,
      z,
      vx,
      vz,
      radius: 0.42,
      life: 3.4,
      kind,
    });
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.life -= dt;

      const wallInfo = getArenaWallInfo(p.x, p.z);
      const outOfBounds = wallInfo.distToWall < -1.0;
      if (p.life <= 0 || outOfBounds) {
        this.projectiles.splice(i, 1);
        continue;
      }

      if (Math.hypot(this.playerX - p.x, this.playerZ - p.z) <= p.radius + PLAYER_RADIUS * 0.78) {
        this.projectiles.splice(i, 1);
        this.hurtPlayer(1, p.kind === 'shock', `projectile_${p.kind}`);
      }
    }
  }

  private spawnShockPuddle(x: number, z: number, radius: number, duration: number): void {
    const clamped = clampToArena(x, z, Math.min(radius * 0.5, 1.5));
    this.puddles.push({
      id: this.nextEntityId++,
      x: clamped.x,
      z: clamped.z,
      radius,
      life: duration,
      maxLife: duration,
    });
  }

  private updateShockPuddles(dt: number): void {
    for (let i = this.puddles.length - 1; i >= 0; i--) {
      const p = this.puddles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.puddles.splice(i, 1);
        continue;
      }
      if (Math.hypot(this.playerX - p.x, this.playerZ - p.z) <= p.radius + PLAYER_RADIUS * 0.5) {
        this.hurtPlayer(1, true, 'shock_puddle');
      }
    }
  }

  // ============================================================================
  // DEMO BOT VIEW BUILDER
  // ============================================================================
  private sampleDemoBot(dt: number): InputState {
    this.demoTargets.length = 0;
    this.demoHazards.length = 0;

    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      this.demoTargets.push({
        x: e.x,
        z: e.z,
        radius: e.radius,
        priority: e.dropsHeal ? 3 : e.kind === 'pyro_jester' || e.kind === 'taser_warden' ? 2 : 1,
        dangerous: e.telegraphTimer > 0 || e.isSliding,
      });
      if (e.telegraphTimer > 0 && e.kind === 'taser_warden') {
        this.demoHazards.push({ x: e.x, z: e.z, radius: 3.6 });
      }
    }

    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      this.demoHazards.push({ x: p.x, z: p.z, radius: p.radius + 0.8 });
    }

    for (let i = 0; i < this.puddles.length; i++) {
      const p = this.puddles[i];
      this.demoHazards.push({ x: p.x, z: p.z, radius: p.radius });
    }

    if (this.bossActive && (this.bossState === 'stomp_telegraph' || this.bossState === 'charging')) {
      this.demoHazards.push({ x: this.bossX, z: this.bossZ, radius: 5.2 });
    }

    return this.demoBot.computeInput(
      {
        phase: this.phase,
        playerX: this.playerX,
        playerZ: this.playerZ,
        playerFacing: this.playerFacing,
        isSliding: this.isSliding,
        slideReady: this.slideCooldown <= 0 && this.stunTimer <= 0,
        bossActive: this.bossActive,
        bossX: this.bossX,
        bossZ: this.bossZ,
        bossState: this.bossState,
        miniBossActive: this.miniBossActive,
        miniBossX: this.miniBossX,
        miniBossZ: this.miniBossZ,
        miniBossState: this.miniBossState,
        targets: this.demoTargets,
        hazards: this.demoHazards,
      },
      dt,
    );
  }

  // ============================================================================
  // WORLD SYNC & HUD SNAPSHOT
  // ============================================================================
  private syncWorld(dt: number): void {
    this.enemyVisuals.length = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      this.enemyVisuals.push({
        id: e.id,
        kind: e.kind,
        x: e.x,
        z: e.z,
        facingAngle: e.facingAngle,
        radius: e.radius,
        hp: e.hp,
        maxHp: e.maxHp,
        telegraphRatio:
          e.telegraphTimer > 0 && e.telegraphDuration > 0
            ? 1 - e.telegraphTimer / e.telegraphDuration
            : 0,
        isSliding: e.isSliding,
        hitFlash: e.hitFlash,
      });
    }

    this.allyVisuals.length = 0;
    for (let i = 0; i < this.allies.length; i++) {
      const a = this.allies[i];
      this.allyVisuals.push({
        id: a.id,
        x: a.x,
        z: a.z,
        facingAngle: a.facingAngle,
        isSliding: a.isSliding,
      });
    }

    this.projectileVisuals.length = 0;
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      this.projectileVisuals.push({
        id: p.id,
        x: p.x,
        z: p.z,
        vx: p.vx,
        vz: p.vz,
        radius: p.radius,
        kind: p.kind,
      });
    }

    this.puddleVisuals.length = 0;
    for (let i = 0; i < this.puddles.length; i++) {
      const p = this.puddles[i];
      this.puddleVisuals.push({
        id: p.id,
        x: p.x,
        z: p.z,
        radius: p.radius,
        lifeRatio: p.maxLife > 0 ? Math.max(0, p.life / p.maxLife) : 0,
      });
    }

    const slideProgress = this.isSliding ? Math.min(1, this.slideElapsed / this.slideDuration) : 0;

    const playerVisual: PlayerVisualState = {
      x: this.playerX,
      y: 0,
      z: this.playerZ,
      facingAngle: this.playerFacing,
      speedRatio: this.playerSpeedRatio,
      isSliding: this.isSliding,
      slideProgress,
      spinSlideActive: this.isSliding && this.hasGear('rig_magnesium'),
      invulnFlash: this.hurtInvulnTimer > 0 && Math.floor(this.hurtInvulnTimer * 18) % 2 === 0,
      stunned: this.stunTimer > 0,
      unlockedGear: this.unlockedGear,
    };

    const miniBossVisual: MiniBossVisualState = {
      active: this.miniBossActive,
      x: this.miniBossX,
      z: this.miniBossZ,
      facingAngle: this.miniBossFacing,
      radius: MINIBOSS_RADIUS,
      hp: this.miniBossHp,
      maxHp: this.miniBossMaxHp,
      state: this.miniBossState,
      telegraphRatio:
        this.miniBossState === 'telegraph' && this.miniBossTelegraphDuration > 0
          ? 1 - Math.max(0, this.miniBossStateTimer / this.miniBossTelegraphDuration)
          : 0,
      hitFlash: this.miniBossHitFlash,
    };

    const bossVisual: BossVisualState = {
      active: this.bossActive,
      x: this.bossX,
      z: this.bossZ,
      facingAngle: this.bossFacing,
      radius: BOSS_RADIUS,
      hp: this.bossHp,
      maxHp: this.bossMaxHp,
      state: this.bossState,
      telegraphRatio:
        (this.bossState === 'stomp_telegraph' || this.bossState === 'charge_telegraph') &&
        this.bossTelegraphDuration > 0
          ? 1 - Math.max(0, this.bossStateTimer / this.bossTelegraphDuration)
          : 0,
      hitFlash: this.bossHitFlash,
      round: this.round,
    };

    this.world.sync({
      dt,
      phase: this.phase,
      elapsedSec: this.elapsedSec,
      bossIntroProgress:
        this.phase === 'boss_intro' ? Math.max(0, Math.min(1, 1 - this.bossIntroTimer / BOSS_INTRO_SEC)) : 0,
      cameraShake: this.cameraShake,
      player: playerVisual,
      enemies: this.enemyVisuals,
      allies: this.allyVisuals,
      miniBoss: miniBossVisual,
      boss: bossVisual,
      projectiles: this.projectileVisuals,
      puddles: this.puddleVisuals,
    });
  }

  private pushHudSnapshot(): void {
    this.hud.update(this.getSnapshot());
  }

  // ============================================================================
  // DEBUG BRIDGE & STORAGE
  // ============================================================================
  private installDebugBridge(): void {
    const engine = this;
    const bridge = {
      get phase() {
        return engine.phase;
      },
      get round() {
        return engine.round;
      },
      get score() {
        return engine.score;
      },
      get hp() {
        return engine.hp;
      },
      get maxHp() {
        return engine.maxHp;
      },
      get gearTier() {
        return engine.unlockedGear.length;
      },
      get fps() {
        return Math.round(engine.fpsSmoothed);
      },
      get drawCalls() {
        return engine.world.getPerfStats().drawCalls;
      },
      get entitiesCount() {
        return (
          engine.enemies.length +
          engine.allies.length +
          (engine.miniBossActive ? 1 : 0) +
          (engine.bossActive ? 1 : 0)
        );
      },
      get isSliding() {
        return engine.isSliding;
      },
      getState: () => engine.getSnapshot(),
      forceStart: () => engine.startRun(),
      startRun: () => engine.startRun(),
      triggerSlide: () => engine.triggerSlideAction(),
      forceBoss: () => engine.forceBossEncounter(),
      grantNextGear: () => engine.grantNextGear(),
      triggerGameOver: () => engine.triggerGameOver('debug_trigger'),
      setDemoMode: (enabled: boolean) => engine.demoBot.setEnabled(enabled),
      getPerfStats: () => {
        const perf = engine.world.getPerfStats();
        return {
          fps: Math.round(engine.fpsSmoothed),
          drawCalls: perf.drawCalls,
          triangles: perf.triangles,
          particles: perf.particles,
        };
      },
    };

    window.__SLIDER_FIGHTER__ = bridge;
  }

  private loadBestScore(): number {
    try {
      const raw = localStorage.getItem(BEST_SCORE_STORAGE_KEY);
      const parsed = raw ? Number(raw) : 0;
      return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
    } catch {
      return 0;
    }
  }

  private saveBestScore(val: number): void {
    try {
      localStorage.setItem(BEST_SCORE_STORAGE_KEY, String(Math.floor(val)));
    } catch {
      // Ignore restricted storage
    }
  }
}
