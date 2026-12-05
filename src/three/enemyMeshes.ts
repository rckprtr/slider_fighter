import * as THREE from 'three';
import type {
  BossVisualState,
  EnemyKind,
  EnemyVisualState,
  MiniBossVisualState,
} from '../types';
import { applyFresnelRim } from './rimShader';

interface EnemyStyle {
  bodyColor: number;
  headColor: number;
  accentColor: number;
  bodyScale: [number, number, number];
  headScale: number;
  hunch: number;
  runFreq: number;
}

const ENEMY_STYLES: Record<EnemyKind, EnemyStyle> = {
  crawler: {
    bodyColor: 0x56697d,
    headColor: 0xcbd5e1,
    accentColor: 0xa3e635,
    bodyScale: [0.58, 0.7, 0.36],
    headScale: 0.38,
    hunch: 0.36,
    runFreq: 9,
  },
  sprinter: {
    bodyColor: 0xdc2626,
    headColor: 0xf1f5f9,
    accentColor: 0xff4d6d,
    bodyScale: [0.48, 0.78, 0.3],
    headScale: 0.34,
    hunch: 0.44,
    runFreq: 16,
  },
  brute: {
    bodyColor: 0x7c4836,
    headColor: 0xa8a29e,
    accentColor: 0xffb703,
    bodyScale: [0.98, 1.05, 0.64],
    headScale: 0.48,
    hunch: 0.18,
    runFreq: 7,
  },
  rival_slider: {
    bodyColor: 0x582c83,
    headColor: 0xe9d5ff,
    accentColor: 0xc084fc,
    bodyScale: [0.62, 0.72, 0.38],
    headScale: 0.4,
    hunch: 0.28,
    runFreq: 13,
  },
  pyro_jester: {
    bodyColor: 0xb91c1c,
    headColor: 0xfef3c7,
    accentColor: 0xfb923c,
    bodyScale: [0.6, 0.76, 0.36],
    headScale: 0.42,
    hunch: 0.14,
    runFreq: 11,
  },
  taser_warden: {
    bodyColor: 0x25578f,
    headColor: 0xcbd5e1,
    accentColor: 0x22d3ee,
    bodyScale: [0.84, 0.94, 0.54],
    headScale: 0.44,
    hunch: 0.12,
    runFreq: 8.5,
  },
};

function createBossArmorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Heavy brushed gunmetal armor base
  ctx.fillStyle = '#3b4254';
  ctx.fillRect(0, 0, 256, 256);

  // Distressed leather butcher apron center panel
  ctx.fillStyle = '#523438';
  ctx.fillRect(42, 24, 172, 212);

  // Riveted steel ribcage plates
  ctx.fillStyle = '#64748b';
  for (let y = 44; y <= 164; y += 34) {
    ctx.fillRect(54, y, 148, 18);
  }

  // Glowing furnace-core chest slash
  ctx.fillStyle = '#ff6a1a';
  ctx.fillRect(88, 66, 80, 12);
  ctx.fillRect(102, 100, 52, 10);

  // Heavy shoulder straps & border seams
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 6;
  ctx.strokeRect(42, 24, 172, 212);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const MAX_ENEMY_INSTANCES = 18;

/**
 * Renders all 6 regular enemy types via shared InstancedMeshes (5 draw calls total),
 * plus bespoke articulated rigs for the Rival Crew Captain Mini-Boss and Round Bosses
 * with telegraph indicators, dizzy star halos, and damage hit-flash.
 */
export class EnemyRenderer {
  // Instanced regular enemy pools (5 draw calls total for up to 18 enemies)
  private readonly bodyInst: THREE.InstancedMesh;
  private readonly headInst: THREE.InstancedMesh;
  private readonly limbInst: THREE.InstancedMesh;
  private readonly accentInst: THREE.InstancedMesh;
  private readonly telegraphInst: THREE.InstancedMesh;

  // Bespoke Mini-Boss rig
  private readonly miniBossRoot = new THREE.Group();
  private readonly miniBossRig = new THREE.Group();
  private readonly miniBossBodyMat: THREE.MeshStandardMaterial;
  private readonly miniBossArmL: THREE.Mesh;
  private readonly miniBossArmR: THREE.Mesh;
  private readonly miniBossDizzyHalo: THREE.Group;
  private readonly miniBossTelegraph: THREE.Mesh;

  // Bespoke Round Boss rig
  private readonly bossRoot = new THREE.Group();
  private readonly bossRig = new THREE.Group();
  private readonly bossBodyMat: THREE.MeshStandardMaterial;
  private readonly bossAccentMat: THREE.MeshStandardMaterial;
  private readonly bossArmL: THREE.Mesh;
  private readonly bossArmR: THREE.Mesh;
  private readonly bossDizzyHalo: THREE.Group;
  private readonly bossTelegraph: THREE.Mesh;
  private bossCurrentRound = -1;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  // Reusable zero-GC scratch objects
  private readonly dummy = new THREE.Object3D();
  private readonly zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly scratchColor = new THREE.Color();
  private readonly whiteColor = new THREE.Color(0xffffff);
  private time = 0;

  constructor(scene: THREE.Scene) {
    // --- 1. INSTANCED REGULAR ENEMIES ---
    const unitBox = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const headGeo = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const limbGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 0.66, 0.2));
    const accentGeo = this.trackGeo(new THREE.OctahedronGeometry(0.2, 0));
    const teleGeo = this.trackGeo(new THREE.RingGeometry(0.62, 1.0, 24));
    teleGeo.rotateX(-Math.PI / 2);

    const bodyMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.68,
        metalness: 0.24,
      }),
    );
    applyFresnelRim(bodyMat, { color: 0xa5b4fc, strength: 0.52, power: 2.5 });
    const headMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.54,
        metalness: 0.16,
      }),
    );
    applyFresnelRim(headMat, { color: 0xcbd5e1, strength: 0.42, power: 2.6 });
    const limbMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x333a4a,
        roughness: 0.78,
      }),
    );
    const accentMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
      }),
    );
    const teleMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff4d2e,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );

    this.bodyInst = new THREE.InstancedMesh(unitBox, bodyMat, MAX_ENEMY_INSTANCES);
    this.bodyInst.castShadow = true;
    this.bodyInst.frustumCulled = false;

    this.headInst = new THREE.InstancedMesh(headGeo, headMat, MAX_ENEMY_INSTANCES);
    this.headInst.frustumCulled = false;

    this.limbInst = new THREE.InstancedMesh(limbGeo, limbMat, MAX_ENEMY_INSTANCES * 4);
    this.limbInst.frustumCulled = false;

    this.accentInst = new THREE.InstancedMesh(accentGeo, accentMat, MAX_ENEMY_INSTANCES * 2);
    this.accentInst.frustumCulled = false;

    this.telegraphInst = new THREE.InstancedMesh(teleGeo, teleMat, MAX_ENEMY_INSTANCES);
    this.telegraphInst.frustumCulled = false;

    this.hideAllEnemies();
    scene.add(
      this.bodyInst,
      this.headInst,
      this.limbInst,
      this.accentInst,
      this.telegraphInst,
    );

    // --- 2. MINI-BOSS (RIVAL CREW CAPTAIN) ---
    this.miniBossBodyMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x6b2140,
        emissive: 0x5c0a24,
        emissiveIntensity: 0.42,
        roughness: 0.48,
        metalness: 0.42,
      }),
    );
    applyFresnelRim(this.miniBossBodyMat, { color: 0xfb7185, strength: 0.72, power: 2.35 });
    const mbAccentMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf43f5e,
        emissive: 0xf43f5e,
        emissiveIntensity: 1.0,
        roughness: 0.3,
      }),
    );
    const mbTorso = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.15, 1.25, 0.72)),
      this.miniBossBodyMat,
    );
    mbTorso.position.y = 1.25;
    mbTorso.castShadow = true;
    this.miniBossRig.add(mbTorso);

    const mbHead = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.68, 0.68, 0.68)),
      mbAccentMat,
    );
    mbHead.position.y = 2.25;
    this.miniBossRig.add(mbHead);

    const mbArmGeo = this.trackGeo(new THREE.BoxGeometry(0.36, 1.05, 0.36));
    this.miniBossArmL = new THREE.Mesh(mbArmGeo, this.miniBossBodyMat);
    this.miniBossArmL.position.set(-0.82, 1.32, 0);
    this.miniBossRig.add(this.miniBossArmL);

    this.miniBossArmR = new THREE.Mesh(mbArmGeo, this.miniBossBodyMat);
    this.miniBossArmR.position.set(0.82, 1.32, 0);
    this.miniBossRig.add(this.miniBossArmR);

    this.miniBossDizzyHalo = this.createDizzyHalo(0.85);
    this.miniBossDizzyHalo.position.y = 2.85;
    this.miniBossDizzyHalo.visible = false;
    this.miniBossRig.add(this.miniBossDizzyHalo);

    this.miniBossTelegraph = new THREE.Mesh(teleGeo, teleMat);
    this.miniBossTelegraph.position.y = 0.06;
    this.miniBossTelegraph.visible = false;
    this.miniBossRoot.add(this.miniBossTelegraph);
    this.miniBossRoot.add(this.miniBossRig);
    this.miniBossRoot.visible = false;
    scene.add(this.miniBossRoot);

    // --- 3. ROUND BOSS (THE BUTCHER / SPARK-KING / IRON-JAW / OVERLORD) ---
    const bossArmorTex = createBossArmorTexture();
    this.textures.push(bossArmorTex);

    this.bossBodyMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: bossArmorTex,
        color: 0xdbe2ef,
        emissive: 0x3b161e,
        emissiveIntensity: 0.45,
        roughness: 0.46,
        metalness: 0.48,
      }),
    );
    applyFresnelRim(this.bossBodyMat, { color: 0xfdba74, strength: 0.68, power: 2.3 });
    const bossIronMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x525c70,
        roughness: 0.36,
        metalness: 0.72,
      }),
    );
    applyFresnelRim(bossIronMat, { color: 0x93c5fd, strength: 0.58, power: 2.4 });
    this.bossAccentMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xff5a1f,
        emissive: 0xff4500,
        emissiveIntensity: 1.15,
        roughness: 0.25,
        metalness: 0.55,
      }),
    );
    const cleaverMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        emissive: 0x451a03,
        emissiveIntensity: 0.25,
        roughness: 0.2,
        metalness: 0.92,
      }),
    );

    const bossTorso = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.95, 2.05, 1.25)),
      this.bossBodyMat,
    );
    bossTorso.position.y = 1.95;
    bossTorso.castShadow = true;
    this.bossRig.add(bossTorso);

    // Armored iron skull helmet + glowing predator visor (replaces flat pink top block)
    const bossHead = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.92, 0.92, 0.92)),
      bossIronMat,
    );
    bossHead.position.y = 3.42;
    this.bossRig.add(bossHead);

    const bossVisor = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.84, 0.22, 0.98)),
      this.bossAccentMat,
    );
    bossVisor.position.set(0, 3.48, 0.04);
    this.bossRig.add(bossVisor);

    const bossPauldrons = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(2.55, 0.46, 1.32)),
      bossIronMat,
    );
    bossPauldrons.position.y = 2.86;
    this.bossRig.add(bossPauldrons);

    const bossArmGeo = this.trackGeo(new THREE.BoxGeometry(0.58, 1.65, 0.58));
    this.bossArmL = new THREE.Mesh(bossArmGeo, bossIronMat);
    this.bossArmL.position.set(-1.38, 2.05, 0);
    this.bossRig.add(this.bossArmL);

    this.bossArmR = new THREE.Mesh(bossArmGeo, bossIronMat);
    this.bossArmR.position.set(1.38, 2.05, 0);
    // Massive Butcher Cleaver held in right hand for unmistakable boss silhouette
    const cleaverBlade = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.14, 1.65, 0.62)),
      cleaverMat,
    );
    cleaverBlade.position.set(0, -1.15, 0.55);
    cleaverBlade.rotation.x = 0.35;
    this.bossArmR.add(cleaverBlade);
    this.bossRig.add(this.bossArmR);

    this.bossDizzyHalo = this.createDizzyHalo(1.3);
    this.bossDizzyHalo.position.y = 4.25;
    this.bossDizzyHalo.visible = false;
    this.bossRig.add(this.bossDizzyHalo);

    this.bossTelegraph = new THREE.Mesh(teleGeo, teleMat);
    this.bossTelegraph.position.y = 0.08;
    this.bossTelegraph.visible = false;
    this.bossRoot.add(this.bossTelegraph);
    this.bossRoot.add(this.bossRig);
    this.bossRoot.visible = false;
    scene.add(this.bossRoot);
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  private createDizzyHalo(radius: number): THREE.Group {
    const halo = new THREE.Group();
    const starGeo = this.trackGeo(new THREE.OctahedronGeometry(0.22, 0));
    const starMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
      }),
    );
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const star = new THREE.Mesh(starGeo, starMat);
      star.position.set(Math.cos(a) * radius, 0, Math.sin(a) * radius);
      halo.add(star);
    }
    return halo;
  }

  private hideAllEnemies(): void {
    for (let i = 0; i < MAX_ENEMY_INSTANCES; i++) {
      this.bodyInst.setMatrixAt(i, this.zeroMatrix);
      this.headInst.setMatrixAt(i, this.zeroMatrix);
      this.telegraphInst.setMatrixAt(i, this.zeroMatrix);
      for (let l = 0; l < 4; l++) {
        this.limbInst.setMatrixAt(i * 4 + l, this.zeroMatrix);
      }
      for (let a = 0; a < 2; a++) {
        this.accentInst.setMatrixAt(i * 2 + a, this.zeroMatrix);
      }
    }
    this.bodyInst.instanceMatrix.needsUpdate = true;
    this.headInst.instanceMatrix.needsUpdate = true;
    this.limbInst.instanceMatrix.needsUpdate = true;
    this.accentInst.instanceMatrix.needsUpdate = true;
    this.telegraphInst.instanceMatrix.needsUpdate = true;
  }

  /**
   * Syncs all active regular enemies into the shared InstancedMesh pools.
   */
  public syncEnemies(enemies: readonly EnemyVisualState[], dt: number): void {
    this.time += dt;
    const count = Math.min(MAX_ENEMY_INSTANCES, enemies.length);
    const hasAny = count > 0;
    this.bodyInst.visible = hasAny;
    this.headInst.visible = hasAny;
    this.limbInst.visible = hasAny;
    this.accentInst.visible = hasAny;
    if (!hasAny) {
      this.telegraphInst.visible = false;
      return;
    }

    let activeTelegraphs = 0;

    for (let i = 0; i < MAX_ENEMY_INSTANCES; i++) {
      if (i >= count) {
        this.bodyInst.setMatrixAt(i, this.zeroMatrix);
        this.headInst.setMatrixAt(i, this.zeroMatrix);
        this.telegraphInst.setMatrixAt(i, this.zeroMatrix);
        for (let l = 0; l < 4; l++) {
          this.limbInst.setMatrixAt(i * 4 + l, this.zeroMatrix);
        }
        for (let a = 0; a < 2; a++) {
          this.accentInst.setMatrixAt(i * 2 + a, this.zeroMatrix);
        }
        continue;
      }

      const e = enemies[i];
      const st = ENEMY_STYLES[e.kind];
      const phase = this.time * st.runFreq + e.id * 1.7;
      const stride = Math.sin(phase);
      const slideDrop = e.isSliding ? 0.42 : 0;
      const bob = e.isSliding ? 0 : Math.abs(Math.cos(phase)) * 0.08;
      const cosA = Math.cos(e.facingAngle);
      const sinA = Math.sin(e.facingAngle);
      const [bx, by, bz] = st.bodyScale;
      const hitMix = Math.min(1, Math.max(0, e.hitFlash));

      // Torso
      const torsoY = 0.72 + by * 0.48 - slideDrop + bob;
      this.dummy.position.set(e.x, torsoY, e.z);
      this.dummy.rotation.set(e.isSliding ? -0.22 : st.hunch, e.facingAngle, 0);
      this.dummy.scale.set(bx, by, bz);
      this.dummy.updateMatrix();
      this.bodyInst.setMatrixAt(i, this.dummy.matrix);
      this.scratchColor.setHex(st.bodyColor).lerp(this.whiteColor, hitMix);
      this.bodyInst.setColorAt(i, this.scratchColor);

      // Head
      const headY = torsoY + by * 0.5 + st.headScale * 0.55;
      this.dummy.position.set(e.x, headY, e.z);
      this.dummy.rotation.set(0, e.facingAngle, 0);
      this.dummy.scale.setScalar(st.headScale);
      this.dummy.updateMatrix();
      this.headInst.setMatrixAt(i, this.dummy.matrix);
      this.scratchColor.setHex(st.headColor).lerp(this.whiteColor, hitMix);
      this.headInst.setColorAt(i, this.scratchColor);

      // 4 Articulated limbs
      const armSpread = bx * 0.58;
      const legSpread = bx * 0.28;
      const limbSpecs: Array<[number, number, number, number]> = [
        [-armSpread, torsoY + 0.08, e.isSliding ? 0.55 : -stride * 0.85, e.isSliding ? 0.5 : 0],
        [armSpread, torsoY + 0.08, e.isSliding ? 0.55 : stride * 0.85, e.isSliding ? -0.5 : 0],
        [-legSpread, 0.42 - slideDrop * 0.6, e.isSliding ? 1.3 : stride * 0.8, 0],
        [legSpread, 0.42 - slideDrop * 0.6, e.isSliding ? 1.2 : -stride * 0.8, 0],
      ];
      for (let l = 0; l < 4; l++) {
        const [ox, oy, rx, rz] = limbSpecs[l];
        this.dummy.position.set(e.x + ox * cosA, oy, e.z - ox * sinA);
        this.dummy.rotation.set(rx, e.facingAngle, rz);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        this.limbInst.setMatrixAt(i * 4 + l, this.dummy.matrix);
      }

      // 2 Signature glowing accents (eyes / lantern / jester horns / Tesla coils / slider pads)
      const accSpread = e.kind === 'brute' ? 0.58 : e.kind === 'taser_warden' ? 0.52 : 0.24;
      const accY =
        e.kind === 'brute'
          ? torsoY - 0.05
          : e.kind === 'pyro_jester' || e.kind === 'taser_warden'
            ? headY + 0.26
            : headY;
      const accScale = e.kind === 'brute' ? 1.35 : e.kind === 'taser_warden' ? 1.15 : 0.72;

      for (let a = 0; a < 2; a++) {
        const side = a === 0 ? -1 : 1;
        const ox = side * accSpread;
        const oz = e.kind === 'brute' ? 0.48 : 0.16;
        this.dummy.position.set(
          e.x + ox * cosA + oz * sinA,
          accY,
          e.z - ox * sinA + oz * cosA,
        );
        this.dummy.rotation.set(0, this.time * 4 + a, 0);
        this.dummy.scale.setScalar(accScale);
        this.dummy.updateMatrix();
        this.accentInst.setMatrixAt(i * 2 + a, this.dummy.matrix);
        this.scratchColor.setHex(st.accentColor);
        this.accentInst.setColorAt(i * 2 + a, this.scratchColor);
      }

      // Ground Telegraph Ring
      if (e.telegraphRatio > 0.01) {
        activeTelegraphs++;
        const pulse = 1 + Math.sin(this.time * 24) * 0.08;
        const r = e.radius * (1.2 + e.telegraphRatio * 1.1) * pulse;
        this.dummy.position.set(e.x, 0.06, e.z);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(r, 1, r);
        this.dummy.updateMatrix();
        this.telegraphInst.setMatrixAt(i, this.dummy.matrix);
      } else {
        this.telegraphInst.setMatrixAt(i, this.zeroMatrix);
      }
    }

    this.bodyInst.instanceMatrix.needsUpdate = true;
    this.headInst.instanceMatrix.needsUpdate = true;
    this.limbInst.instanceMatrix.needsUpdate = true;
    this.accentInst.instanceMatrix.needsUpdate = true;
    this.telegraphInst.visible = activeTelegraphs > 0;
    if (activeTelegraphs > 0) {
      this.telegraphInst.instanceMatrix.needsUpdate = true;
    }
    if (this.bodyInst.instanceColor) this.bodyInst.instanceColor.needsUpdate = true;
    if (this.headInst.instanceColor) this.headInst.instanceColor.needsUpdate = true;
    if (this.accentInst.instanceColor) this.accentInst.instanceColor.needsUpdate = true;
  }

  /**
   * Syncs the Rival Crew Captain Mini-Boss rig.
   */
  public syncMiniBoss(state: MiniBossVisualState, dt: number): void {
    this.miniBossRoot.visible = state.active;
    if (!state.active) return;

    this.miniBossRoot.position.set(state.x, 0, state.z);
    this.miniBossRig.rotation.y = state.facingAngle;

    const isSliding = state.state === 'slide_charge';
    const isDizzy = state.state === 'dizzy';
    const isTele = state.state === 'telegraph';

    this.miniBossRig.position.y = isSliding ? -0.45 : Math.abs(Math.sin(this.time * 10)) * 0.1;
    this.miniBossRig.rotation.x = isSliding ? -0.25 : isTele ? 0.3 : 0.14;
    this.miniBossRig.rotation.z = isDizzy ? Math.sin(this.time * 9) * 0.22 : 0;

    const swing = Math.sin(this.time * 11) * 0.7;
    this.miniBossArmL.rotation.x = isSliding ? 0.65 : isTele ? -1.4 : swing;
    this.miniBossArmR.rotation.x = isSliding ? 0.65 : isTele ? -1.4 : -swing;

    // Hit-flash
    if (state.hitFlash > 0.05) {
      this.miniBossBodyMat.emissive.setHex(0xffffff);
      this.miniBossBodyMat.emissiveIntensity = 1.2 * state.hitFlash;
    } else {
      this.miniBossBodyMat.emissive.setHex(0x4c0519);
      this.miniBossBodyMat.emissiveIntensity = isTele ? 0.85 : 0.35;
    }

    // Dizzy halo
    this.miniBossDizzyHalo.visible = isDizzy;
    if (isDizzy) {
      this.miniBossDizzyHalo.rotation.y += dt * 4.5;
    }

    // Telegraph ring
    this.miniBossTelegraph.visible = state.telegraphRatio > 0.01;
    if (this.miniBossTelegraph.visible) {
      const s = state.radius * (1.25 + state.telegraphRatio * 1.4);
      this.miniBossTelegraph.scale.set(s, 1, s);
    }
  }

  /**
   * Syncs the Round Boss rig with round-specific theme colors, stomp/charge/dizzy animations,
   * and ground telegraph rings.
   */
  public syncBoss(state: BossVisualState, dt: number): void {
    this.bossRoot.visible = state.active;
    if (!state.active) return;

    if (this.bossCurrentRound !== state.round) {
      this.bossCurrentRound = state.round;
      const accentHex =
        state.round === 1
          ? 0xf43f5e // R1: Butcher Crimson
          : state.round === 2
            ? 0xff6a1a // R2: Spark-King Vex Orange
            : state.round === 3
              ? 0x22d3ee // R3: Iron-Jaw Warden Cyan
              : 0xc084fc; // R4+: Decayed Overlord Violet
      this.bossAccentMat.color.setHex(accentHex);
      this.bossAccentMat.emissive.setHex(accentHex);
    }

    this.bossRoot.position.set(state.x, 0, state.z);
    this.bossRig.rotation.y = state.facingAngle;

    const isStompWindup = state.state === 'stomp_telegraph';
    const isStompImpact = state.state === 'stomp_impact';
    const isChargeTele = state.state === 'charge_telegraph';
    const isCharging = state.state === 'charging';
    const isDizzy = state.state === 'dizzy';
    const isSummon = state.state === 'summon';

    // Vertical & posture animation
    if (isStompWindup) {
      this.bossRig.position.y = 0.55 * state.telegraphRatio;
      this.bossArmL.rotation.x = -2.2;
      this.bossArmR.rotation.x = -2.2;
    } else if (isStompImpact) {
      this.bossRig.position.y = -0.22;
      this.bossArmL.rotation.x = 0.9;
      this.bossArmR.rotation.x = 0.9;
    } else if (isCharging) {
      this.bossRig.position.y = -0.5;
      this.bossArmL.rotation.x = 0.7;
      this.bossArmR.rotation.x = 0.7;
    } else if (isSummon) {
      this.bossRig.position.y = 0.25 + Math.sin(this.time * 12) * 0.1;
      this.bossArmL.rotation.x = -2.5;
      this.bossArmR.rotation.x = -2.5;
    } else {
      const swing = Math.sin(this.time * 7) * 0.55;
      this.bossRig.position.y = Math.abs(Math.cos(this.time * 7)) * 0.12;
      this.bossArmL.rotation.x = swing;
      this.bossArmR.rotation.x = -swing;
    }

    this.bossRig.rotation.x = isCharging ? -0.24 : isChargeTele ? 0.32 : 0.08;
    this.bossRig.rotation.z = isDizzy ? Math.sin(this.time * 8.5) * 0.24 : 0;

    // Hit-flash
    if (state.hitFlash > 0.05) {
      this.bossBodyMat.emissive.setHex(0xffffff);
      this.bossBodyMat.emissiveIntensity = 1.4 * state.hitFlash;
    } else {
      this.bossBodyMat.emissive.setHex(0x3f0a18);
      this.bossBodyMat.emissiveIntensity = isStompWindup || isChargeTele ? 0.9 : 0.4;
    }

    // Dizzy halo
    this.bossDizzyHalo.visible = isDizzy;
    if (isDizzy) {
      this.bossDizzyHalo.rotation.y += dt * 4.8;
    }

    // Telegraph ring
    this.bossTelegraph.visible = state.telegraphRatio > 0.01;
    if (this.bossTelegraph.visible) {
      const mult = isStompWindup ? 2.6 : 1.7;
      const s = state.radius * (1.0 + state.telegraphRatio * mult);
      this.bossTelegraph.scale.set(s, 1, s);
    }
  }

  public dispose(): void {
    for (const geo of this.geometries) geo.dispose();
    for (const mat of this.materials) mat.dispose();
    for (const tex of this.textures) tex.dispose();
    this.bodyInst.removeFromParent();
    this.headInst.removeFromParent();
    this.limbInst.removeFromParent();
    this.accentInst.removeFromParent();
    this.telegraphInst.removeFromParent();
    this.miniBossRoot.removeFromParent();
    this.bossRoot.removeFromParent();
  }
}
