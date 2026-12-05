import { SoundFX } from './audio/soundFx';
import {
  GameEngine,
  type AudioAdapter,
  type HudAdapter,
  type WorldAdapter,
  type WorldSyncPayload,
} from './game/gameEngine';
import { startAutoUpdateCheck } from './sdk/mxlvl';
import {
  ArenaBuilder,
  BrigadeAllyRenderer,
  EnemyRenderer,
  ParticleSystem,
  SceneManager,
  SliderCharacter,
  type CameraMode,
  type ProjectileVisual,
  type ShockPuddleVisual,
} from './three';
import type { AudioEvent, GamePhase, HudNotice, HudSnapshot, RoundUpgradeId } from './types';
import { GameHUD } from './ui/hud';

function mapPhaseToCameraMode(phase: GamePhase): CameraMode {
  if (phase === 'title') return 'title';
  if (phase === 'boss_intro') return 'boss_intro';
  if (phase === 'victory') return 'victory';
  return 'play';
}

function bootstrap(): void {
  const appEl = document.getElementById('app');
  if (!appEl) {
    throw new Error('Missing #app mount element');
  }

  const params = new URLSearchParams(window.location.search);
  const isDemoMode = params.get('demo') === '1' || params.get('demo') === 'true';

  // Dedicated 3D canvas container underneath HUD
  const canvasHost = document.createElement('div');
  canvasHost.style.position = 'absolute';
  canvasHost.style.inset = '0';
  canvasHost.style.width = '100%';
  canvasHost.style.height = '100%';
  canvasHost.style.overflow = 'hidden';
  canvasHost.style.touchAction = 'none';
  appEl.appendChild(canvasHost);

  // Three.js World
  const sceneManager = new SceneManager({ container: canvasHost });
  const arenaBuilder = new ArenaBuilder(sceneManager.scene);
  const sliderCharacter = new SliderCharacter(sceneManager.scene);
  const allyRenderer = new BrigadeAllyRenderer(sceneManager.scene);
  const enemyRenderer = new EnemyRenderer(sceneManager.scene);
  const particleSystem = new ParticleSystem(sceneManager.scene);

  // Pre-compile Mini-Boss & Round Boss PBR + Fresnel shaders at boot to eliminate first-spawn hitch on iOS
  enemyRenderer.prewarmShaders(sceneManager.renderer, sceneManager.scene, sceneManager.camera);

  // Reusable scratch buffers for zero-GC world sync
  const projVisualBuf: ProjectileVisual[] = [];
  const puddleVisualBuf: ShockPuddleVisual[] = [];
  let lastCameraMode: CameraMode = 'title';
  let lastShakeLevel = 0;

  const worldAdapter: WorldAdapter = {
    sync(payload: WorldSyncPayload): void {
      const nextCamMode = mapPhaseToCameraMode(payload.phase);
      if (nextCamMode !== lastCameraMode) {
        lastCameraMode = nextCamMode;
        sceneManager.setCameraMode(nextCamMode);
      }

      if (payload.cameraShake > lastShakeLevel + 0.02) {
        sceneManager.addShake(payload.cameraShake - lastShakeLevel);
      }
      lastShakeLevel = payload.cameraShake;

      arenaBuilder.update(payload.dt);
      sliderCharacter.update(payload.player, payload.dt);
      allyRenderer.sync(payload.allies, payload.dt);
      enemyRenderer.syncEnemies(payload.enemies, payload.dt);
      enemyRenderer.syncMiniBoss(payload.miniBoss, payload.dt);
      enemyRenderer.syncBoss(payload.boss, payload.dt);

      // Sync projectiles without per-frame object allocations
      projVisualBuf.length = payload.projectiles.length;
      for (let i = 0; i < payload.projectiles.length; i++) {
        const src = payload.projectiles[i];
        let dst = projVisualBuf[i];
        if (!dst) {
          dst = { x: 0, y: 0.72, z: 0, radius: 0.42, color: 0xff6a1a };
          projVisualBuf[i] = dst;
        }
        dst.x = src.x;
        dst.y = 0.72;
        dst.z = src.z;
        dst.radius = src.radius;
        dst.color = src.kind === 'shock' ? 0x22d3ee : 0xff6a1a;
      }
      particleSystem.syncProjectiles(projVisualBuf);

      // Sync R4+ shock puddles without per-frame object allocations
      puddleVisualBuf.length = payload.puddles.length;
      for (let i = 0; i < payload.puddles.length; i++) {
        const src = payload.puddles[i];
        let dst = puddleVisualBuf[i];
        if (!dst) {
          dst = { x: 0, z: 0, radius: 2.3, lifeRatio: 1 };
          puddleVisualBuf[i] = dst;
        }
        dst.x = src.x;
        dst.z = src.z;
        dst.radius = src.radius;
        dst.lifeRatio = src.lifeRatio;
      }
      particleSystem.syncShockPuddles(puddleVisualBuf);
      particleSystem.update(payload.dt);

      sceneManager.updateCamera(
        payload.dt,
        payload.player.x,
        payload.player.z,
        payload.boss.active ? payload.boss.x : undefined,
        payload.boss.active ? payload.boss.z : undefined,
      );
      sceneManager.render();
    },

    spawnSparks(
      x: number,
      y: number,
      z: number,
      count: number,
      colorHex: number,
      dirX = 0,
      dirZ = 1,
    ): void {
      particleSystem.emitSparks(x, y, z, dirX, dirZ, count, colorHex);
    },

    spawnShockwave(x: number, z: number, maxRadius: number, colorHex: number): void {
      particleSystem.spawnShockwave(x, z, maxRadius, colorHex);
    },

    spawnHitBurst(x: number, y: number, z: number, colorHex: number, count = 14): void {
      particleSystem.emitHitBurst(x, y, z, colorHex, count);
    },

    spawnSkidMark(x: number, z: number, angle: number, hot: boolean): void {
      particleSystem.emitSkidStreak(x, z, angle, hot ? 0xff6a1a : 0x334155);
    },

    getPerfStats(): { drawCalls: number; triangles: number; particles: number } {
      return {
        drawCalls: sceneManager.getDrawCalls(),
        triangles: sceneManager.getTriangles(),
        particles: particleSystem.getActiveParticleCount(),
      };
    },

    dispose(): void {
      particleSystem.dispose();
      enemyRenderer.dispose();
      allyRenderer.dispose();
      sliderCharacter.dispose();
      arenaBuilder.dispose();
      sceneManager.dispose();
    },
  };

  // Procedural Web Audio
  const soundFx = new SoundFX();
  const audioAdapter: AudioAdapter = {
    unlock: () => soundFx.unlock(),
    play: (event: AudioEvent) => soundFx.play(event),
    setMuted: (muted: boolean) => soundFx.setMuted(muted),
    isMuted: () => soundFx.isMuted(),
    setPlayingAmbient: (active: boolean) => soundFx.setAmbientActive(active),
    dispose: () => soundFx.dispose(),
  };

  // Forward-declared engine ref for HUD callbacks
  let engine: GameEngine | null = null;

  const hud = new GameHUD(appEl, {
    onPlay: () => engine?.startRun(),
    onRestart: () => engine?.startRun(),
    onResume: () => engine?.setPaused(false),
    onTogglePause: () => {
      if (!engine) return;
      const snap = engine.getSnapshot();
      engine.setPaused(!snap.paused);
    },
    onToggleMute: () => engine?.toggleMute(),
    onPickUpgrade: (upgradeId: RoundUpgradeId) => engine?.selectUpgrade(upgradeId),
  });

  const hudAdapter: HudAdapter = {
    update: (snapshot: HudSnapshot) => hud.update(snapshot),
    updateJoystick: (state) => hud.updateJoystick(state),
    pushNotice: (notice: HudNotice) => hud.showNotice(notice),
    getSlideButtonElement: () => hud.getSlideButtonElement(),
    dispose: () => hud.dispose(),
  };

  // Instantiate & boot GameEngine
  engine = new GameEngine(appEl, worldAdapter, hudAdapter, audioAdapter, isDemoMode);
  engine.startLoop();

  // Auto-update version check (only reloads when not mid-run)
  startAutoUpdateCheck(() => !(engine?.isMidRun() ?? false));

  // Responsive resize
  const handleResize = (): void => {
    sceneManager.resize();
  };
  window.addEventListener('resize', handleResize);

  // Clean teardown on pagehide / beforeunload
  let cleanedUp = false;
  const cleanup = (): void => {
    if (cleanedUp) return;
    cleanedUp = true;
    window.removeEventListener('resize', handleResize);
    engine?.dispose();
    engine = null;
  };
  window.addEventListener('pagehide', cleanup);
  window.addEventListener('beforeunload', cleanup);
}

bootstrap();
