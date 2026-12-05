import * as THREE from 'three';
import { MAX_PARTICLES } from '../config';

interface ParticleSlot {
  active: boolean;
  isSkid: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  gravity: number;
  yaw: number;
  r: number;
  g: number;
  b: number;
}

interface ShockwaveSlot {
  active: boolean;
  x: number;
  z: number;
  age: number;
  duration: number;
  maxRadius: number;
  r: number;
  g: number;
  b: number;
}

export interface ShockPuddleVisual {
  x: number;
  z: number;
  radius: number;
  lifeRatio: number;
}

export interface ProjectileVisual {
  x: number;
  y: number;
  z: number;
  radius: number;
  color: number;
}

const MAX_SHOCKWAVES = 20;
const MAX_PUDDLES = 12;
const MAX_PROJECTILES = 24;

/**
 * Zero-GC pooled & instanced VFX system (<= 4 draw calls total).
 * Handles ferrocerium/titanium/magnesium spark showers, hit bursts, asphalt skid streaks,
 * expanding Clack/Stomp/Electric shockwave rings, R4+ shock puddles, and pyro ember projectiles.
 */
export class ParticleSystem {
  private readonly sparkInst: THREE.InstancedMesh;
  private readonly ringInst: THREE.InstancedMesh;
  private readonly puddleInst: THREE.InstancedMesh;
  private readonly projInst: THREE.InstancedMesh;

  private readonly particles: ParticleSlot[] = [];
  private readonly shockwaves: ShockwaveSlot[] = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  // Reusable zero-GC scratch objects
  private readonly dummy = new THREE.Object3D();
  private readonly zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly scratchColor = new THREE.Color();

  private nextParticleCursor = 0;
  private nextRingCursor = 0;
  private activeParticleCount = 0;
  private time = 0;

  constructor(scene: THREE.Scene) {
    // 1. Sparks, embers, hit-bursts & skid streaks (1 draw call)
    const sparkGeo = this.trackGeo(new THREE.BoxGeometry(0.11, 0.08, 0.42));
    const sparkMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_PARTICLES);
    this.sparkInst.frustumCulled = false;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        isSkid: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.5,
        size: 1,
        gravity: 16,
        yaw: 0,
        r: 1,
        g: 0.5,
        b: 0.1,
      });
      this.sparkInst.setMatrixAt(i, this.zeroMatrix);
      this.sparkInst.setColorAt(i, this.scratchColor.setHex(0xff7a1a));
    }
    this.sparkInst.instanceMatrix.needsUpdate = true;

    // 2. Expanding Shockwave Rings (thin, translucent additive ring so player & sparks remain focal point)
    const ringGeo = this.trackGeo(new THREE.RingGeometry(0.91, 1.0, 36));
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.52,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.ringInst = new THREE.InstancedMesh(ringGeo, ringMat, MAX_SHOCKWAVES);
    this.ringInst.frustumCulled = false;
    this.ringInst.visible = false;

    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      this.shockwaves.push({
        active: false,
        x: 0,
        z: 0,
        age: 0,
        duration: 0.4,
        maxRadius: 3.5,
        r: 1,
        g: 0.6,
        b: 0.2,
      });
      this.ringInst.setMatrixAt(i, this.zeroMatrix);
      this.ringInst.setColorAt(i, this.scratchColor.setHex(0xfacc15));
    }
    this.ringInst.instanceMatrix.needsUpdate = true;

    // 3. R4+ Electric Shock Puddles (1 draw call, hidden when empty)
    const puddleGeo = this.trackGeo(new THREE.CircleGeometry(1, 20));
    puddleGeo.rotateX(-Math.PI / 2);
    const puddleMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.puddleInst = new THREE.InstancedMesh(puddleGeo, puddleMat, MAX_PUDDLES);
    this.puddleInst.frustumCulled = false;
    this.puddleInst.visible = false;
    for (let i = 0; i < MAX_PUDDLES; i++) {
      this.puddleInst.setMatrixAt(i, this.zeroMatrix);
    }

    // 4. Pyro Ember / Boss Projectiles (1 draw call, hidden when empty)
    const projGeo = this.trackGeo(new THREE.OctahedronGeometry(1, 1));
    const projMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
      }),
    );
    this.projInst = new THREE.InstancedMesh(projGeo, projMat, MAX_PROJECTILES);
    this.projInst.frustumCulled = false;
    this.projInst.visible = false;
    for (let i = 0; i < MAX_PROJECTILES; i++) {
      this.projInst.setMatrixAt(i, this.zeroMatrix);
      this.projInst.setColorAt(i, this.scratchColor.setHex(0xff6a1a));
    }

    scene.add(this.sparkInst, this.ringInst, this.puddleInst, this.projInst);
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  private allocParticle(): ParticleSlot {
    const slot = this.particles[this.nextParticleCursor];
    this.nextParticleCursor = (this.nextParticleCursor + 1) % MAX_PARTICLES;
    return slot;
  }

  /**
   * Emits a directional knee-slide / glove / steel-toe spark shower.
   */
  public emitSparks(
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    count: number,
    colorHex: number,
    speedScale = 1,
  ): void {
    this.scratchColor.setHex(colorHex);
    const cr = this.scratchColor.r;
    const cg = this.scratchColor.g;
    const cb = this.scratchColor.b;

    for (let i = 0; i < count; i++) {
      const p = this.allocParticle();
      const spread = (Math.random() - 0.5) * 1.15;
      const cosS = Math.cos(spread);
      const sinS = Math.sin(spread);
      const bx = dirX * cosS - dirZ * sinS;
      const bz = dirX * sinS + dirZ * cosS;
      const spd = (4.5 + Math.random() * 7.5) * speedScale;

      p.active = true;
      p.isSkid = false;
      p.x = x + (Math.random() - 0.5) * 0.4;
      p.y = Math.max(0.08, y + Math.random() * 0.16);
      p.z = z + (Math.random() - 0.5) * 0.4;
      p.vx = bx * spd;
      p.vy = 2.4 + Math.random() * 4.4;
      p.vz = bz * spd;
      p.age = 0;
      p.life = 0.22 + Math.random() * 0.28;
      p.size = 0.75 + Math.random() * 0.7;
      p.gravity = 16;
      p.yaw = Math.atan2(p.vx, p.vz);
      p.r = cr;
      p.g = cg;
      p.b = cb;
    }
  }

  /**
   * Emits a radial hit / takedown spark burst.
   */
  public emitHitBurst(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    count = 14,
  ): void {
    this.scratchColor.setHex(colorHex);
    const cr = this.scratchColor.r;
    const cg = this.scratchColor.g;
    const cb = this.scratchColor.b;

    for (let i = 0; i < count; i++) {
      const p = this.allocParticle();
      const a = Math.random() * Math.PI * 2;
      const spd = 3.5 + Math.random() * 8.5;

      p.active = true;
      p.isSkid = false;
      p.x = x;
      p.y = Math.max(0.15, y);
      p.z = z;
      p.vx = Math.cos(a) * spd;
      p.vy = 3.2 + Math.random() * 5.2;
      p.vz = Math.sin(a) * spd;
      p.age = 0;
      p.life = 0.25 + Math.random() * 0.3;
      p.size = 0.9 + Math.random() * 0.85;
      p.gravity = 18;
      p.yaw = Math.atan2(p.vx, p.vz);
      p.r = cr;
      p.g = cg;
      p.b = cb;
    }
  }

  /**
   * Leaves a hot fading asphalt skid streak on the arena floor during a knee-slide.
   */
  public emitSkidStreak(
    x: number,
    z: number,
    facingAngle: number,
    colorHex = 0xff6a1a,
  ): void {
    this.scratchColor.setHex(colorHex);
    const p = this.allocParticle();
    p.active = true;
    p.isSkid = true;
    p.x = x;
    p.y = 0.035;
    p.z = z;
    p.vx = 0;
    p.vy = 0;
    p.vz = 0;
    p.age = 0;
    p.life = 0.55;
    p.size = 1.8;
    p.gravity = 0;
    p.yaw = facingAngle;
    p.r = this.scratchColor.r * 0.55;
    p.g = this.scratchColor.g * 0.45;
    p.b = this.scratchColor.b * 0.35;
  }

  /**
   * Spawns an expanding ground shockwave ring (Clack Shockwave, Boss Stomp, Electric Pulse).
   */
  public spawnShockwave(
    x: number,
    z: number,
    maxRadius: number,
    colorHex: number,
    durationSec = 0.38,
  ): void {
    const slot = this.shockwaves[this.nextRingCursor];
    this.nextRingCursor = (this.nextRingCursor + 1) % MAX_SHOCKWAVES;
    this.scratchColor.setHex(colorHex);

    slot.active = true;
    slot.x = x;
    slot.z = z;
    slot.age = 0;
    slot.duration = Math.max(0.08, durationSec);
    slot.maxRadius = maxRadius;
    slot.r = this.scratchColor.r;
    slot.g = this.scratchColor.g;
    slot.b = this.scratchColor.b;
  }

  /**
   * Syncs R4+ electric shock puddles on the wet asphalt.
   */
  public syncShockPuddles(puddles: readonly ShockPuddleVisual[]): void {
    const count = Math.min(MAX_PUDDLES, puddles.length);
    this.puddleInst.visible = count > 0;
    if (count === 0) return;

    for (let i = 0; i < MAX_PUDDLES; i++) {
      if (i >= count) {
        this.puddleInst.setMatrixAt(i, this.zeroMatrix);
        continue;
      }
      const pd = puddles[i];
      const pulse = 0.94 + Math.sin(this.time * 18 + i * 2) * 0.08;
      const r = pd.radius * pulse * Math.min(1, pd.lifeRatio * 3);
      this.dummy.position.set(pd.x, 0.045, pd.z);
      this.dummy.rotation.set(0, this.time * 2 + i, 0);
      this.dummy.scale.set(r, 1, r);
      this.dummy.updateMatrix();
      this.puddleInst.setMatrixAt(i, this.dummy.matrix);
    }
    this.puddleInst.instanceMatrix.needsUpdate = true;
  }

  /**
   * Syncs active pyro ember flares / boss radial projectiles.
   */
  public syncProjectiles(projectiles: readonly ProjectileVisual[]): void {
    const count = Math.min(MAX_PROJECTILES, projectiles.length);
    this.projInst.visible = count > 0;
    if (count === 0) return;

    for (let i = 0; i < MAX_PROJECTILES; i++) {
      if (i >= count) {
        this.projInst.setMatrixAt(i, this.zeroMatrix);
        continue;
      }
      const pr = projectiles[i];
      this.dummy.position.set(pr.x, pr.y, pr.z);
      this.dummy.rotation.set(this.time * 7 + i, this.time * 9, 0);
      this.dummy.scale.setScalar(pr.radius);
      this.dummy.updateMatrix();
      this.projInst.setMatrixAt(i, this.dummy.matrix);
      this.scratchColor.setHex(pr.color);
      this.projInst.setColorAt(i, this.scratchColor);
    }
    this.projInst.instanceMatrix.needsUpdate = true;
    if (this.projInst.instanceColor) this.projInst.instanceColor.needsUpdate = true;
  }

  /**
   * Advances all pooled particles and expanding shockwave rings with zero allocations.
   */
  public update(dt: number): void {
    this.time += dt;
    let activeCount = 0;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) {
        this.sparkInst.setMatrixAt(i, this.zeroMatrix);
        continue;
      }

      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this.sparkInst.setMatrixAt(i, this.zeroMatrix);
        continue;
      }

      activeCount++;
      const t = p.age / p.life;
      const fade = 1 - t;

      if (!p.isSkid) {
        p.vy -= p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.y < 0.05) {
          p.y = 0.05;
          p.vy = Math.abs(p.vy) * 0.35;
          p.vx *= 0.72;
          p.vz *= 0.72;
        }
        this.dummy.position.set(p.x, p.y, p.z);
        this.dummy.rotation.set(0, p.yaw, 0);
        const s = p.size * fade;
        this.dummy.scale.set(s, s, s * 1.9);
      } else {
        this.dummy.position.set(p.x, p.y, p.z);
        this.dummy.rotation.set(0, p.yaw, 0);
        this.dummy.scale.set(p.size * 1.1, 0.15, p.size * 2.2 * fade);
      }

      this.dummy.updateMatrix();
      this.sparkInst.setMatrixAt(i, this.dummy.matrix);
      this.scratchColor.setRGB(p.r * fade, p.g * fade, p.b * fade);
      this.sparkInst.setColorAt(i, this.scratchColor);
    }

    this.activeParticleCount = activeCount;
    this.sparkInst.visible = activeCount > 0;
    if (activeCount > 0) {
      this.sparkInst.instanceMatrix.needsUpdate = true;
      if (this.sparkInst.instanceColor) this.sparkInst.instanceColor.needsUpdate = true;
    }

    // Update Shockwave Rings (skip draw call when none active)
    let activeRings = 0;
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const sw = this.shockwaves[i];
      if (!sw.active) {
        this.ringInst.setMatrixAt(i, this.zeroMatrix);
        continue;
      }

      sw.age += dt;
      if (sw.age >= sw.duration) {
        sw.active = false;
        this.ringInst.setMatrixAt(i, this.zeroMatrix);
        continue;
      }

      activeRings++;
      const t = sw.age / sw.duration;
      const easeOut = 1 - (1 - t) * (1 - t);
      const radius = 0.45 + sw.maxRadius * easeOut;
      const fade = (1 - t) * (1 - t);

      this.dummy.position.set(sw.x, 0.06, sw.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(radius, 1, radius);
      this.dummy.updateMatrix();
      this.ringInst.setMatrixAt(i, this.dummy.matrix);
      this.scratchColor.setRGB(sw.r * fade, sw.g * fade, sw.b * fade);
      this.ringInst.setColorAt(i, this.scratchColor);
    }

    this.ringInst.visible = activeRings > 0;
    if (activeRings > 0) {
      this.ringInst.instanceMatrix.needsUpdate = true;
      if (this.ringInst.instanceColor) this.ringInst.instanceColor.needsUpdate = true;
    }
  }

  public getActiveParticleCount(): number {
    return this.activeParticleCount;
  }

  public clear(): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles[i].active = false;
      this.sparkInst.setMatrixAt(i, this.zeroMatrix);
    }
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      this.shockwaves[i].active = false;
      this.ringInst.setMatrixAt(i, this.zeroMatrix);
    }
    this.sparkInst.instanceMatrix.needsUpdate = true;
    this.ringInst.instanceMatrix.needsUpdate = true;
    this.puddleInst.visible = false;
    this.projInst.visible = false;
    this.activeParticleCount = 0;
  }

  public dispose(): void {
    for (const geo of this.geometries) geo.dispose();
    for (const mat of this.materials) mat.dispose();
    this.sparkInst.removeFromParent();
    this.ringInst.removeFromParent();
    this.puddleInst.removeFromParent();
    this.projInst.removeFromParent();
  }
}
