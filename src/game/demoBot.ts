import { getArenaWallInfo } from '../config';
import type { BossAttackState, GamePhase, InputState, MiniBossState } from '../types';

export interface DemoBotTarget {
  x: number;
  z: number;
  radius: number;
  priority: number;
  dangerous: boolean;
}

export interface DemoBotHazard {
  x: number;
  z: number;
  radius: number;
}

export interface DemoBotWorldView {
  phase: GamePhase;
  playerX: number;
  playerZ: number;
  playerFacing: number;
  isSliding: boolean;
  slideReady: boolean;
  bossActive: boolean;
  bossX: number;
  bossZ: number;
  bossState: BossAttackState;
  miniBossActive: boolean;
  miniBossX: number;
  miniBossZ: number;
  miniBossState: MiniBossState;
  targets: readonly DemoBotTarget[];
  hazards: readonly DemoBotHazard[];
}

export class DemoBot {
  private enabled: boolean;
  private strafeSign = 1;
  private strafeSwitchTimer = 0;
  private phaseTimer = 0;
  private lastPhase: GamePhase = 'title';
  private slideThrottle = 0;

  constructor(initialEnabled = false) {
    this.enabled = initialEnabled;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.phaseTimer = 0;
  }

  public shouldAutoStart(phase: GamePhase, dt: number): boolean {
    if (!this.enabled) return false;
    if (phase !== this.lastPhase) {
      this.lastPhase = phase;
      this.phaseTimer = 0;
    }
    this.phaseTimer += dt;
    if (phase === 'title' && this.phaseTimer >= 0.25) {
      this.phaseTimer = 0;
      return true;
    }
    if (phase === 'gameover' && this.phaseTimer >= 1.2) {
      this.phaseTimer = 0;
      return true;
    }
    return false;
  }

  public shouldAutoPickUpgrade(phase: GamePhase, dt: number, choicesCount: number): number | null {
    if (!this.enabled || phase !== 'victory' || choicesCount <= 0) return null;
    if (phase !== this.lastPhase) {
      this.lastPhase = phase;
      this.phaseTimer = 0;
    }
    this.phaseTimer += dt;
    if (this.phaseTimer >= 0.75) {
      this.phaseTimer = 0;
      return Math.floor(Math.random() * choicesCount);
    }
    return null;
  }

  public computeInput(view: DemoBotWorldView, dt: number): InputState {
    if (!this.enabled || (view.phase !== 'playing' && view.phase !== 'boss')) {
      return { moveX: 0, moveZ: 0, slidePressed: false, slideHeld: false };
    }

    this.strafeSwitchTimer -= dt;
    if (this.strafeSwitchTimer <= 0) {
      this.strafeSign = -this.strafeSign;
      this.strafeSwitchTimer = 1.6 + Math.random() * 1.4;
    }

    this.slideThrottle = Math.max(0, this.slideThrottle - dt);

    let desiredX = 0;
    let desiredZ = 0;
    let wantsSlide = false;

    // 1. Repulsion from active hazards (projectiles, shock puddles, boss telegraphs)
    let evadeUrgent = false;
    for (let i = 0; i < view.hazards.length; i++) {
      const h = view.hazards[i];
      const dx = view.playerX - h.x;
      const dz = view.playerZ - h.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      const safeDist = h.radius + 2.4;
      if (dist < safeDist) {
        const weight = ((safeDist - dist) / safeDist) * 3.2;
        desiredX += (dx / dist) * weight;
        desiredZ += (dz / dist) * weight;
        if (dist < h.radius + 1.1) {
          evadeUrgent = true;
        }
      }
    }

    // 2. Choose primary combat target
    let targetX = 0;
    let targetZ = 0;
    let hasTarget = false;
    let targetDist = 999;
    let targetIsHighValue = false;

    if (view.bossActive) {
      const bdx = view.bossX - view.playerX;
      const bdz = view.bossZ - view.playerZ;
      const bDist = Math.hypot(bdx, bdz) || 0.001;

      if (view.bossState === 'dizzy') {
        targetX = view.bossX;
        targetZ = view.bossZ;
        hasTarget = true;
        targetDist = bDist;
        targetIsHighValue = true;
      } else if (
        view.bossState === 'stomp_telegraph' ||
        view.bossState === 'charge_telegraph' ||
        view.bossState === 'charging'
      ) {
        // Sidestep perpendicular to boss
        const perpX = (-bdz / bDist) * this.strafeSign;
        const perpZ = (bdx / bDist) * this.strafeSign;
        desiredX += perpX * 2.0;
        desiredZ += perpZ * 2.0;
        if (bDist < 5.2 && view.slideReady && this.slideThrottle <= 0) {
          wantsSlide = true;
        }
      } else {
        targetX = view.bossX;
        targetZ = view.bossZ;
        hasTarget = true;
        targetDist = bDist;
      }
    }

    if (!targetIsHighValue && view.miniBossActive) {
      const mdx = view.miniBossX - view.playerX;
      const mdz = view.miniBossZ - view.playerZ;
      const mDist = Math.hypot(mdx, mdz) || 0.001;
      if (view.miniBossState === 'dizzy' || !hasTarget || mDist < targetDist * 0.85) {
        targetX = view.miniBossX;
        targetZ = view.miniBossZ;
        hasTarget = true;
        targetDist = mDist;
        if (view.miniBossState === 'dizzy') {
          targetIsHighValue = true;
        }
      }
    }

    if (!targetIsHighValue && view.targets.length > 0) {
      let bestScore = -Infinity;
      for (let i = 0; i < view.targets.length; i++) {
        const t = view.targets[i];
        const dist = Math.hypot(t.x - view.playerX, t.z - view.playerZ);
        // Prefer mid-close targets so slides chain smoothly
        const score = t.priority * 4 - dist * 0.7 - (t.dangerous && dist < 2.2 ? 3 : 0);
        if (score > bestScore) {
          bestScore = score;
          targetX = t.x;
          targetZ = t.z;
          targetDist = dist;
          hasTarget = true;
        }
      }
    }

    if (hasTarget) {
      const dx = targetX - view.playerX;
      const dz = targetZ - view.playerZ;
      const dist = Math.hypot(dx, dz) || 0.001;
      const nx = dx / dist;
      const nz = dz / dist;

      if (view.isSliding) {
        // Carve slightly toward the target during slide
        desiredX += nx * 1.6;
        desiredZ += nz * 1.6;
      } else {
        // Approach with slight stylish carve arc
        const strafeAmt = dist > 5.5 ? 0.25 : 0.45;
        desiredX += nx * 1.35 + -nz * this.strafeSign * strafeAmt;
        desiredZ += nz * 1.35 + nx * this.strafeSign * strafeAmt;

        // Trigger knee-slide when lined up at sweet-spot distance
        if (view.slideReady && this.slideThrottle <= 0 && dist >= 1.6 && dist <= 7.8) {
          wantsSlide = true;
        }
      }
    } else {
      // Patrol energetically around center-midway within non-circular plaza
      const centerDist = Math.hypot(view.playerX, view.playerZ) || 0.001;
      const orbitX = -view.playerZ / centerDist;
      const orbitZ = view.playerX / centerDist;
      const wall = getArenaWallInfo(view.playerX, view.playerZ);
      const radialFrac = Math.min(1, wall.distFromCenter / Math.max(1, wall.boundaryRadius));
      desiredX += orbitX * this.strafeSign + wall.normalX * radialFrac * 0.85;
      desiredZ += orbitZ * this.strafeSign + wall.normalZ * radialFrac * 0.85;
    }

    // 3. Soft wall avoidance along true non-circular plaza normal so bot stays in dramatic camera center
    const wallInfo = getArenaWallInfo(view.playerX, view.playerZ);
    const safeWallMargin = 3.4;
    if (wallInfo.distToWall < safeWallMargin) {
      const pull = ((safeWallMargin - wallInfo.distToWall) / safeWallMargin) * 2.6;
      desiredX += wallInfo.normalX * pull;
      desiredZ += wallInfo.normalZ * pull;
    }

    if (evadeUrgent && view.slideReady && this.slideThrottle <= 0) {
      wantsSlide = true;
    }

    if (wantsSlide) {
      this.slideThrottle = 0.16;
    }

    const mag = Math.hypot(desiredX, desiredZ);
    const moveX = mag > 0.01 ? desiredX / mag : 0;
    const moveZ = mag > 0.01 ? desiredZ / mag : 0;

    return {
      moveX,
      moveZ,
      slidePressed: wantsSlide,
      slideHeld: false,
    };
  }
}
