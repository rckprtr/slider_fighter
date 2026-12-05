import * as THREE from 'three';
import { MAX_ALLIES } from '../config';
import type { AllyVisualState, GearPartId, PlayerVisualState } from '../types';

/**
 * Creates a procedural CanvasTexture for the Tactical Macabre face:
 * decayed skeletal airbrushing, black dual-filter respirator mask, and glowing predator eyes.
 */
function createSliderFaceTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Dark charcoal hood wrap background
  ctx.fillStyle = '#121318';
  ctx.fillRect(0, 0, 256, 256);

  // Pale decayed skeletal upper face airbrushing
  const faceGrad = ctx.createRadialGradient(128, 108, 12, 128, 114, 78);
  faceGrad.addColorStop(0, '#d8d4c8');
  faceGrad.addColorStop(0.65, '#8f8b84');
  faceGrad.addColorStop(1, '#1a1b22');
  ctx.fillStyle = faceGrad;
  ctx.beginPath();
  ctx.ellipse(128, 114, 62, 68, 0, 0, Math.PI * 2);
  ctx.fill();

  // Sunken dark eye sockets
  ctx.fillStyle = '#09090d';
  ctx.beginPath();
  ctx.ellipse(98, 102, 20, 14, -0.15, 0, Math.PI * 2);
  ctx.ellipse(158, 102, 20, 14, 0.15, 0, Math.PI * 2);
  ctx.fill();

  // Glowing predator amber-orange eyes
  ctx.fillStyle = '#ff7a1f';
  ctx.shadowColor = '#ff5500';
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.ellipse(98, 102, 8, 4.5, -0.1, 0, Math.PI * 2);
  ctx.ellipse(158, 102, 8, 4.5, 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

  // Skeletal nose bridge & brow cracks
  ctx.strokeStyle = '#252328';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(128, 92);
  ctx.lineTo(122, 122);
  ctx.lineTo(134, 122);
  ctx.closePath();
  ctx.stroke();

  // Black tactical half-face respirator mask
  ctx.fillStyle = '#16181f';
  ctx.beginPath();
  ctx.moveTo(76, 134);
  ctx.quadraticCurveTo(128, 118, 180, 134);
  ctx.lineTo(170, 184);
  ctx.quadraticCurveTo(128, 198, 86, 184);
  ctx.closePath();
  ctx.fill();

  // Respirator twin side cartridges + metallic vent grille
  ctx.fillStyle = '#2a2e38';
  ctx.beginPath();
  ctx.arc(92, 162, 16, 0, Math.PI * 2);
  ctx.arc(164, 162, 16, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#ff6a1a';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(92, 162, 11, 0, Math.PI * 2);
  ctx.arc(164, 162, 11, 0, Math.PI * 2);
  ctx.stroke();

  // Center respirator grate
  ctx.fillStyle = '#3b404e';
  for (let y = 148; y <= 172; y += 7) {
    ctx.fillRect(116, y, 24, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Creates a distressed tactical vest / charcoal hoodie texture for the torso.
 */
function createTacticalVestTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Distressed charcoal hoodie base (lifted for crisp figure-ground readability)
  ctx.fillStyle = '#252a38';
  ctx.fillRect(0, 0, 256, 256);

  // Tactical plate carrier vest panels
  ctx.fillStyle = '#394154';
  ctx.fillRect(26, 24, 204, 198);

  // Crisp edge trim
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 4;
  ctx.strokeRect(28, 26, 200, 194);

  // MOLLE webbing straps
  ctx.fillStyle = '#181c26';
  for (let y = 48; y <= 188; y += 26) {
    ctx.fillRect(36, y, 184, 10);
  }

  // High-contrast ferro-orange tactical chest stripe
  ctx.fillStyle = '#ff7a1f';
  ctx.fillRect(36, 96, 184, 10);

  // Buckles
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(62, 34, 24, 16);
  ctx.fillRect(170, 34, 24, 16);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Articulated 3D Tactical Macabre Slider character.
 * Smoothly animates between idle, upright full-speed sprint, low forceful knee-drop slide,
 * and 360° spin-slide (Tier 6), while dynamically showing all 6 authentic haunt sliding gear upgrades.
 */
export class SliderCharacter {
  public readonly root = new THREE.Group();

  private readonly rig = new THREE.Group();
  private readonly torsoPivot = new THREE.Group();
  private readonly headGroup = new THREE.Group();
  private readonly armLPivot = new THREE.Group();
  private readonly armRPivot = new THREE.Group();
  private readonly legLPivot = new THREE.Group();
  private readonly legRPivot = new THREE.Group();

  // Dynamic 6-tier visible gear meshes
  private readonly kneePadL: THREE.Mesh;
  private readonly kneePadR: THREE.Mesh;
  private readonly gloveTipL: THREE.Mesh;
  private readonly gloveTipR: THREE.Mesh;
  private readonly bootSteelL: THREE.Mesh;
  private readonly bootSteelR: THREE.Mesh;
  private readonly magnesiumRigMesh: THREE.Mesh;

  // Materials swapped/updated dynamically by gear tier
  private readonly kneePadMat: THREE.MeshStandardMaterial;
  private readonly gloveGearMat: THREE.MeshStandardMaterial;
  private readonly torsoMat: THREE.MeshStandardMaterial;
  private readonly limbMat: THREE.MeshStandardMaterial;

  // Dynamic warm spark ground light active during knee-slides
  private readonly sparkLight: THREE.PointLight;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private animPhase = 0;
  private slideBlend = 0;
  private currentFacing = 0;
  private gearSignature = '';

  constructor(scene: THREE.Scene) {
    this.root.name = 'SliderHero';
    this.root.add(this.rig);

    const faceTex = this.trackTex(createSliderFaceTexture());
    const vestTex = this.trackTex(createTacticalVestTexture());

    this.torsoMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: vestTex,
        roughness: 0.68,
        metalness: 0.24,
      }),
    );

    this.limbMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x2c3344,
        roughness: 0.76,
        metalness: 0.16,
      }),
    );

    // Single-material head (1 draw call instead of 6!) with luminous skeletal/respirator mask
    const faceMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: faceTex,
        emissiveMap: faceTex,
        emissive: new THREE.Color(0x9a6b48),
        emissiveIntensity: 0.72,
        roughness: 0.48,
        metalness: 0.15,
      }),
    );

    // Torso (sole shadow caster on hero rig -> 1 shadow draw call)
    const torsoGeo = this.trackGeo(new THREE.BoxGeometry(0.68, 0.78, 0.42));
    const torsoMesh = new THREE.Mesh(torsoGeo, this.torsoMat);
    torsoMesh.position.y = 0.39;
    torsoMesh.castShadow = true;
    this.torsoPivot.position.y = 0.84;
    this.torsoPivot.add(torsoMesh);
    this.rig.add(this.torsoPivot);

    // Head with skeletal face & respirator mask
    const headGeo = this.trackGeo(new THREE.BoxGeometry(0.46, 0.46, 0.46));
    const headMesh = new THREE.Mesh(headGeo, faceMat);
    this.headGroup.position.set(0, 0.98, 0.02);
    this.headGroup.add(headMesh);
    this.torsoPivot.add(this.headGroup);

    // Arms (attached to upper torso shoulders)
    const armGeo = this.trackGeo(new THREE.BoxGeometry(0.21, 0.68, 0.22));
    const armLMesh = new THREE.Mesh(armGeo, this.limbMat);
    armLMesh.position.y = -0.28;
    this.armLPivot.position.set(-0.45, 0.7, 0);
    this.armLPivot.add(armLMesh);
    this.torsoPivot.add(this.armLPivot);

    const armRMesh = new THREE.Mesh(armGeo, this.limbMat);
    armRMesh.position.y = -0.28;
    this.armRPivot.position.set(0.45, 0.7, 0);
    this.armRPivot.add(armRMesh);
    this.torsoPivot.add(this.armRPivot);

    // Legs (attached to pelvis)
    const legGeo = this.trackGeo(new THREE.BoxGeometry(0.25, 0.82, 0.26));
    const legLMesh = new THREE.Mesh(legGeo, this.limbMat);
    legLMesh.position.y = -0.41;
    this.legLPivot.position.set(-0.18, 0.84, 0);
    this.legLPivot.add(legLMesh);
    this.rig.add(this.legLPivot);

    const legRMesh = new THREE.Mesh(legGeo, this.limbMat);
    legRMesh.position.y = -0.41;
    this.legRPivot.position.set(0.18, 0.84, 0);
    this.legRPivot.add(legRMesh);
    this.rig.add(this.legRPivot);

    // --- 6 VISIBLE 3D GEAR ATTACHMENTS ---
    // Tier 1 (knees_uhmw) -> upgraded visually by Tier 5 (knees_titanium)
    const kneeGeo = this.trackGeo(new THREE.BoxGeometry(0.29, 0.28, 0.16));
    this.kneePadMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 0.28,
        metalness: 0.25,
      }),
    );
    this.kneePadL = new THREE.Mesh(kneeGeo, this.kneePadMat);
    this.kneePadL.position.set(0, -0.36, 0.15);
    this.kneePadL.visible = false;
    this.legLPivot.add(this.kneePadL);

    this.kneePadR = new THREE.Mesh(kneeGeo, this.kneePadMat);
    this.kneePadR.position.set(0, -0.36, 0.15);
    this.kneePadR.visible = false;
    this.legRPivot.add(this.kneePadR);

    // Tier 2 (gloves_clackers) -> upgraded visually by Tier 4 (gloves_ferro)
    const gloveGeo = this.trackGeo(new THREE.BoxGeometry(0.24, 0.22, 0.26));
    this.gloveGearMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.35,
        roughness: 0.25,
        metalness: 0.88,
      }),
    );
    this.gloveTipL = new THREE.Mesh(gloveGeo, this.gloveGearMat);
    this.gloveTipL.position.set(0, -0.62, 0.04);
    this.gloveTipL.visible = false;
    this.armLPivot.add(this.gloveTipL);

    this.gloveTipR = new THREE.Mesh(gloveGeo, this.gloveGearMat);
    this.gloveTipR.position.set(0, -0.62, 0.04);
    this.gloveTipR.visible = false;
    this.armRPivot.add(this.gloveTipR);

    // Tier 3 (boots_steel): Brushed steel external toe caps
    const bootGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 0.2, 0.34));
    const bootMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        emissive: 0x451a03,
        emissiveIntensity: 0.2,
        roughness: 0.24,
        metalness: 0.92,
      }),
    );
    this.bootSteelL = new THREE.Mesh(bootGeo, bootMat);
    this.bootSteelL.position.set(0, -0.76, 0.08);
    this.bootSteelL.visible = false;
    this.legLPivot.add(this.bootSteelL);

    this.bootSteelR = new THREE.Mesh(bootGeo, bootMat);
    this.bootSteelR.position.set(0, -0.76, 0.08);
    this.bootSteelR.visible = false;
    this.legRPivot.add(this.bootSteelR);

    // Tier 6 (rig_magnesium): Magnesium Pyro Shoulder/Back Flash Rig
    const magGeo = this.trackGeo(new THREE.BoxGeometry(0.84, 0.24, 0.48));
    const magMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfff7ed,
        emissive: 0xff5a1f,
        emissiveIntensity: 1.35,
        roughness: 0.2,
        metalness: 0.75,
      }),
    );
    this.magnesiumRigMesh = new THREE.Mesh(magGeo, magMat);
    this.magnesiumRigMesh.position.set(0, 0.74, -0.02);
    this.magnesiumRigMesh.visible = false;
    this.torsoPivot.add(this.magnesiumRigMesh);

    // Dynamic warm spark PointLight active during knee-slides
    this.sparkLight = new THREE.PointLight(0xff7b29, 0, 9.5, 1.8);
    this.sparkLight.position.set(0, 0.45, 0.2);
    this.root.add(this.sparkLight);

    scene.add(this.root);
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  private trackTex<T extends THREE.Texture>(tex: T): T {
    this.textures.push(tex);
    return tex;
  }

  private syncGearAttachments(unlocked: readonly GearPartId[]): void {
    const sig = unlocked.join(',');
    if (sig === this.gearSignature) return;
    this.gearSignature = sig;

    const hasUhmw = unlocked.includes('knees_uhmw');
    const hasClackers = unlocked.includes('gloves_clackers');
    const hasBoots = unlocked.includes('boots_steel');
    const hasFerro = unlocked.includes('gloves_ferro');
    const hasTitanium = unlocked.includes('knees_titanium');
    const hasMagnesium = unlocked.includes('rig_magnesium');

    // Knees: UHMW white caps -> Titanium metallic silver-gold skid plates
    const showKnees = hasUhmw || hasTitanium;
    this.kneePadL.visible = showKnees;
    this.kneePadR.visible = showKnees;
    if (hasTitanium) {
      this.kneePadMat.color.setHex(0xfef08a);
      this.kneePadMat.emissive.setHex(0xfacc15);
      this.kneePadMat.emissiveIntensity = 0.55;
      this.kneePadMat.metalness = 0.94;
      this.kneePadMat.roughness = 0.16;
      this.kneePadL.scale.set(1.16, 1.16, 1.25);
      this.kneePadR.scale.set(1.16, 1.16, 1.25);
    } else if (hasUhmw) {
      this.kneePadMat.color.setHex(0xf1f5f9);
      this.kneePadMat.emissive.setHex(0x000000);
      this.kneePadMat.emissiveIntensity = 0;
      this.kneePadMat.metalness = 0.22;
      this.kneePadMat.roughness = 0.3;
      this.kneePadL.scale.set(1, 1, 1);
      this.kneePadR.scale.set(1, 1, 1);
    }

    // Gloves: Conduit Clackers (steel cyan) -> Ferrocerium Spark Pucks (glowing amber-orange)
    const showGloves = hasClackers || hasFerro;
    this.gloveTipL.visible = showGloves;
    this.gloveTipR.visible = showGloves;
    if (hasFerro) {
      this.gloveGearMat.color.setHex(0xff8c2a);
      this.gloveGearMat.emissive.setHex(0xff5500);
      this.gloveGearMat.emissiveIntensity = 1.1;
      this.gloveGearMat.metalness = 0.65;
      this.gloveTipL.scale.set(1.15, 1.15, 1.15);
      this.gloveTipR.scale.set(1.15, 1.15, 1.15);
    } else if (hasClackers) {
      this.gloveGearMat.color.setHex(0x7dd3fc);
      this.gloveGearMat.emissive.setHex(0x0284c7);
      this.gloveGearMat.emissiveIntensity = 0.45;
      this.gloveGearMat.metalness = 0.9;
      this.gloveTipL.scale.set(1, 1, 1);
      this.gloveTipR.scale.set(1, 1, 1);
    }

    // Boots: External Steel-Toe Caps
    this.bootSteelL.visible = hasBoots;
    this.bootSteelR.visible = hasBoots;

    // Tier 6: Magnesium Pyro Rig
    this.magnesiumRigMesh.visible = hasMagnesium;
  }

  /**
   * Updates position, orientation, sprint/knee-slide posture, 360° spin-slide,
   * visible gear attachments, and dynamic slide spark lighting.
   */
  public update(state: PlayerVisualState, dt: number): void {
    this.syncGearAttachments(state.unlockedGear);

    // Position & smooth facing angle
    this.root.position.set(state.x, state.y, state.z);
    let angleDiff = state.facingAngle - this.currentFacing;
    while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
    while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
    this.currentFacing += angleDiff * Math.min(1, dt * 16);
    this.root.rotation.y = this.currentFacing;

    // Smooth blend into forceful knee-drop slide
    const targetSlide = state.isSliding ? 1 : 0;
    this.slideBlend += (targetSlide - this.slideBlend) * Math.min(1, dt * 18);

    // Advance run cycle
    const runFreq = 10 + state.speedRatio * 6;
    this.animPhase += dt * (state.speedRatio > 0.08 ? runFreq : 2.6);

    const stride = Math.sin(this.animPhase) * Math.min(1, state.speedRatio);
    const bounce = Math.abs(Math.cos(this.animPhase)) * 0.09 * state.speedRatio;

    // 360° spin-slide flourish at Tier 6
    if (state.isSliding && state.spinSlideActive) {
      this.rig.rotation.y = state.slideProgress * Math.PI * 2;
    } else {
      this.rig.rotation.y *= Math.max(0, 1 - dt * 14);
    }

    // Drop hips onto knee pads during slide
    const uprightY = bounce;
    const slideY = -0.44;
    this.rig.position.y = THREE.MathUtils.lerp(uprightY, slideY, this.slideBlend);

    // Torso: forward aggressive sprint lean -> deep carved knee-slide crouch
    const sprintPitch = 0.24 * state.speedRatio;
    const slidePitch = -0.22; // Leaning back slightly on knee pads with chest forward
    this.torsoPivot.rotation.x = THREE.MathUtils.lerp(sprintPitch, slidePitch, this.slideBlend);

    // Subtle stun wobble
    if (state.stunned) {
      this.torsoPivot.rotation.z = Math.sin(this.animPhase * 4.5) * 0.24;
    } else {
      this.torsoPivot.rotation.z = 0;
    }

    // Legs: sprint pumping -> knees planted forward, boots trailing behind on asphalt
    const legLSprint = stride * 0.85;
    const legRSprint = -stride * 0.85;
    const legLSlide = 1.38; // Knees tucked back so knee pads hit asphalt & steel toes drag behind
    const legRSlide = 1.24;
    this.legLPivot.rotation.x = THREE.MathUtils.lerp(legLSprint, legLSlide, this.slideBlend);
    this.legRPivot.rotation.x = THREE.MathUtils.lerp(legRSprint, legRSlide, this.slideBlend);

    // Arms: sprint pump -> wide sweeping sparker/clacker gloves skimming the asphalt
    const armLSprint = -stride * 0.9;
    const armRSprint = stride * 0.9;
    this.armLPivot.rotation.x = THREE.MathUtils.lerp(armLSprint, 0.58, this.slideBlend);
    this.armRPivot.rotation.x = THREE.MathUtils.lerp(armRSprint, 0.58, this.slideBlend);
    this.armLPivot.rotation.z = THREE.MathUtils.lerp(0.1, 0.62, this.slideBlend);
    this.armRPivot.rotation.z = THREE.MathUtils.lerp(-0.1, -0.62, this.slideBlend);

    // Invulnerability / stun visual feedback
    if (state.stunned) {
      this.torsoMat.emissive.setHex(0x22d3ee);
      this.torsoMat.emissiveIntensity = 0.45 + Math.sin(this.animPhase * 6) * 0.35;
    } else if (state.invulnFlash) {
      this.torsoMat.emissive.setHex(0xf43f5e);
      this.torsoMat.emissiveIntensity = 0.65;
    } else {
      this.torsoMat.emissive.setHex(0x000000);
      this.torsoMat.emissiveIntensity = 0;
    }

    // Dynamic warm spark PointLight under player during knee-slides
    if (this.slideBlend > 0.05) {
      const tierCount = state.unlockedGear.length;
      const isWhiteHot = tierCount >= 5;
      this.sparkLight.color.setHex(isWhiteHot ? 0xfff1cc : 0xff7a1f);
      const baseIntensity = 2.4 + tierCount * 0.65;
      const flicker = 0.82 + Math.random() * 0.36;
      this.sparkLight.intensity = baseIntensity * this.slideBlend * flicker;
    } else {
      this.sparkLight.intensity = 0;
    }
  }

  public dispose(): void {
    for (const geo of this.geometries) geo.dispose();
    for (const mat of this.materials) mat.dispose();
    for (const tex of this.textures) tex.dispose();
    this.root.removeFromParent();
  }
}

/**
 * Instanced articulated renderer for up to MAX_ALLIES (3) recruited Brigade Wingman Sliders.
 * Renders all allies with cyan/amber crew accents and full sprint/knee-slide limb motion
 * in only 4 draw calls total.
 */
export class BrigadeAllyRenderer {
  private readonly torsoInst: THREE.InstancedMesh;
  private readonly headInst: THREE.InstancedMesh;
  private readonly limbInst: THREE.InstancedMesh;
  private readonly stripeInst: THREE.InstancedMesh;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private readonly dummy = new THREE.Object3D();
  private readonly zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private time = 0;

  constructor(scene: THREE.Scene) {
    const cap = Math.max(3, MAX_ALLIES);

    const torsoGeo = this.trackGeo(new THREE.BoxGeometry(0.56, 0.68, 0.34));
    const torsoMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1a202c,
        roughness: 0.78,
        metalness: 0.2,
      }),
    );
    this.torsoInst = new THREE.InstancedMesh(torsoGeo, torsoMat, cap);
    this.torsoInst.castShadow = true;
    this.torsoInst.frustumCulled = false;

    const headGeo = this.trackGeo(new THREE.BoxGeometry(0.38, 0.38, 0.38));
    const headMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        emissive: 0x0e7490,
        emissiveIntensity: 0.4,
        roughness: 0.55,
      }),
    );
    this.headInst = new THREE.InstancedMesh(headGeo, headMat, cap);
    this.headInst.frustumCulled = false;

    const limbGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 0.64, 0.2));
    const limbMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x151821,
        roughness: 0.85,
      }),
    );
    this.limbInst = new THREE.InstancedMesh(limbGeo, limbMat, cap * 4);
    this.limbInst.frustumCulled = false;

    // Bright cyan/amber Brigade crew shoulder & knee stripe
    const stripeGeo = this.trackGeo(new THREE.BoxGeometry(0.66, 0.16, 0.4));
    const stripeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x22d3ee,
        emissive: 0x22d3ee,
        emissiveIntensity: 0.95,
        roughness: 0.3,
      }),
    );
    this.stripeInst = new THREE.InstancedMesh(stripeGeo, stripeMat, cap);
    this.stripeInst.frustumCulled = false;

    this.hideAll(cap);
    this.setVisible(false);
    scene.add(this.torsoInst, this.headInst, this.limbInst, this.stripeInst);
  }

  private setVisible(v: boolean): void {
    this.torsoInst.visible = v;
    this.headInst.visible = v;
    this.limbInst.visible = v;
    this.stripeInst.visible = v;
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  private hideAll(cap: number): void {
    for (let i = 0; i < cap; i++) {
      this.torsoInst.setMatrixAt(i, this.zeroMatrix);
      this.headInst.setMatrixAt(i, this.zeroMatrix);
      this.stripeInst.setMatrixAt(i, this.zeroMatrix);
      for (let l = 0; l < 4; l++) {
        this.limbInst.setMatrixAt(i * 4 + l, this.zeroMatrix);
      }
    }
    this.torsoInst.instanceMatrix.needsUpdate = true;
    this.headInst.instanceMatrix.needsUpdate = true;
    this.stripeInst.instanceMatrix.needsUpdate = true;
    this.limbInst.instanceMatrix.needsUpdate = true;
  }

  public sync(allies: readonly AllyVisualState[], dt: number): void {
    this.time += dt;
    const cap = this.torsoInst.count;
    const count = Math.min(cap, allies.length);
    this.setVisible(count > 0);
    if (count === 0) return;

    for (let i = 0; i < cap; i++) {
      if (i >= count) {
        this.torsoInst.setMatrixAt(i, this.zeroMatrix);
        this.headInst.setMatrixAt(i, this.zeroMatrix);
        this.stripeInst.setMatrixAt(i, this.zeroMatrix);
        for (let l = 0; l < 4; l++) {
          this.limbInst.setMatrixAt(i * 4 + l, this.zeroMatrix);
        }
        continue;
      }

      const a = allies[i];
      const slideDrop = a.isSliding ? 0.42 : 0;
      const stride = Math.sin(this.time * 13 + a.id * 2.1);
      const bob = a.isSliding ? 0 : Math.abs(Math.cos(this.time * 13 + a.id * 2.1)) * 0.08;
      const cosA = Math.cos(a.facingAngle);
      const sinA = Math.sin(a.facingAngle);

      // Torso
      this.dummy.position.set(a.x, 0.98 - slideDrop + bob, a.z);
      this.dummy.rotation.set(a.isSliding ? -0.2 : 0.22, a.facingAngle, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.torsoInst.setMatrixAt(i, this.dummy.matrix);

      // Brigade cyan crew stripe
      this.dummy.position.set(a.x, 1.18 - slideDrop + bob, a.z);
      this.dummy.rotation.set(a.isSliding ? -0.2 : 0.22, a.facingAngle, 0);
      this.dummy.updateMatrix();
      this.stripeInst.setMatrixAt(i, this.dummy.matrix);

      // Head
      this.dummy.position.set(a.x, 1.52 - slideDrop + bob, a.z);
      this.dummy.rotation.set(0, a.facingAngle, 0);
      this.dummy.updateMatrix();
      this.headInst.setMatrixAt(i, this.dummy.matrix);

      // 4 Limbs (left/right arms & legs)
      const offsets: Array<[number, number, number, number]> = [
        [-0.36, 0.96 - slideDrop, a.isSliding ? 0.55 : -stride * 0.8, a.isSliding ? 0.5 : 0],
        [0.36, 0.96 - slideDrop, a.isSliding ? 0.55 : stride * 0.8, a.isSliding ? -0.5 : 0],
        [-0.16, 0.46 - slideDrop * 0.65, a.isSliding ? 1.3 : stride * 0.75, 0],
        [0.16, 0.46 - slideDrop * 0.65, a.isSliding ? 1.2 : -stride * 0.75, 0],
      ];

      for (let l = 0; l < 4; l++) {
        const [ox, oy, rx, rz] = offsets[l];
        const wx = a.x + ox * cosA;
        const wz = a.z - ox * sinA;
        this.dummy.position.set(wx, oy, wz);
        this.dummy.rotation.set(rx, a.facingAngle, rz);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        this.limbInst.setMatrixAt(i * 4 + l, this.dummy.matrix);
      }
    }

    this.torsoInst.instanceMatrix.needsUpdate = true;
    this.headInst.instanceMatrix.needsUpdate = true;
    this.stripeInst.instanceMatrix.needsUpdate = true;
    this.limbInst.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    for (const geo of this.geometries) geo.dispose();
    for (const mat of this.materials) mat.dispose();
    this.torsoInst.removeFromParent();
    this.headInst.removeFromParent();
    this.limbInst.removeFromParent();
    this.stripeInst.removeFromParent();
  }
}
