import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MAX_ALLIES, PLAYER_BASE_SPEED } from '../config';
import type { AllyVisualState, GearPartId, PlayerVisualState } from '../types';
import {
  applyFresnelRim,
  createFresnelRimUniforms,
  type FresnelRimUniforms,
} from './rimShader';
import {
  createSculptedLimbGeometry,
  createSculptedTorsoGeometry,
  createSpookyHeadGeometry,
  createSpookySliderFaceTexture,
} from './enemyMeshes';

type HeroAnimKey = 'idle' | 'run' | 'slide' | 'spin';

interface GlbGearRefs {
  suitMats: THREE.MeshStandardMaterial[];
  trimMats: THREE.MeshStandardMaterial[];
  faceMats: THREE.MeshStandardMaterial[];
  kneeMats: THREE.MeshStandardMaterial[];
  clackerMats: THREE.MeshStandardMaterial[];
  sparkMats: THREE.MeshStandardMaterial[];
}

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
 * Creates a sleek, understated 1-draw-call Ground Halo Ring ShaderMaterial.
 * Thin silver-smoke ring while running, warm ember ring when sliding,
 * and subtle pulse on gear unlock — aids tracking without looking sci-fi.
 */
function createGroundHaloMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uSlideMix: { value: 0 },
      uHotTier: { value: 0 },
      uGearPulse: { value: 0 },
      uSprintColor: { value: new THREE.Color(0x9aa8bc) },
      uSlideColor: { value: new THREE.Color(0xff7a1f) },
      uWhiteHotColor: { value: new THREE.Color(0xffe4b5) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uSlideMix;
      uniform float uHotTier;
      uniform float uGearPulse;
      uniform vec3 uSprintColor;
      uniform vec3 uSlideColor;
      uniform vec3 uWhiteHotColor;
      varying vec2 vUv;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;

        // Sleek, thin ring (expands slightly when sliding)
        float ringRadius = mix(0.64, 0.74, uSlideMix);
        float ringWidth = mix(0.022, 0.038, uSlideMix);
        float mainRing = smoothstep(ringWidth, 0.0, abs(r - ringRadius));

        // Whisper-subtle inner ember pool only during active slides
        float innerGlow = exp(-r * r * 4.6) * mix(0.04, 0.22, uSlideMix);

        // Expanding gear-upgrade celebration pulse ring
        float pulseRadius = 0.28 + (1.0 - uGearPulse) * 0.68;
        float pulseRing = smoothstep(0.055, 0.0, abs(r - pulseRadius)) * uGearPulse * 1.1;

        // Color blend: understated silver-smoke running -> warm ember sliding
        vec3 slideCol = mix(uSlideColor, uWhiteHotColor, uHotTier * 0.55);
        vec3 baseCol = mix(uSprintColor, slideCol, uSlideMix);
        vec3 finalCol = mix(baseCol, uWhiteHotColor, clamp(pulseRing * 0.65, 0.0, 1.0));

        float alpha = clamp(mainRing * mix(0.28, 0.64, uSlideMix) + innerGlow + pulseRing, 0.0, 1.0);
        // Smooth edge feather
        alpha *= smoothstep(1.0, 0.86, r);
        gl_FragColor = vec4(finalCol, alpha * 0.68);
      }
    `,
  });
}

const TARGET_HERO_HEIGHT = 2.14;
// Calibrated 1:1 to real CMU 09_02 60fps optical mocap Run clip (45f = 0.750s):
// mocap_stride (2.5806m) * (TARGET_HERO_HEIGHT 2.14 / rest_height 1.887m) = 2.927 world units/cycle
const RUN_STRIDE_LENGTH = 2.927;
const SLIDE_TRANSITION_SEC = 0.09; // Razor-snappy knee-slide / spin-slide transition

/**
 * Epic-3D Law 2 / kinematics_3d.js dt-invariant semi-implicit 2nd-order damped harmonic spring.
 */
class DampedSpring1D {
  public pos: number;
  public vel = 0;
  private readonly omega: number;
  private readonly zeta: number;

  constructor(omega = 13.0, zeta = 0.78, initial = 0) {
    this.omega = omega;
    this.zeta = zeta;
    this.pos = initial;
  }

  public step(target: number, dt: number): number {
    const h = Math.min(dt, 1 / 20);
    const f = 1.0 + 2.0 * h * this.zeta * this.omega;
    const oo = this.omega * this.omega;
    const hoo = h * oo;
    const hhoo = h * hoo;
    const detInv = 1.0 / (f + hhoo);

    const delta = this.pos * f + this.vel * h + target * hhoo;
    this.vel = (this.vel - (delta - target) * hoo) * detInv;
    this.pos = delta * detInv;
    return this.pos;
  }
}

/**
 * Epic-3D Law 2 / kinematics_3d.js Newtonian centripetal turn banking:
 * phi_bank = clamp(atan(v^2 * kappa / g), -maxBankRad, +maxBankRad)
 */
function computeCentripetalBank(
  speed: number,
  curvature: number,
  gravity = 9.81,
  maxBankRad = 0.28,
): number {
  return THREE.MathUtils.clamp(
    Math.atan((speed * speed * curvature) / gravity),
    -maxBankRad,
    maxBankRad,
  );
}

/**
 * Articulated 3D Tactical Macabre Slider character.
 * Loads the rigged Blender `.glb` (`public/models/slider_hero.glb`) with smooth
 * AnimationMixer crossfades (Idle / Run / Slide / SpinSlide), Fresnel moonlight+spark
 * rim-lighting, a 1-draw-call Tactical Ground Halo Ring, and 6-tier visible gear upgrades.
 * Uses the procedural articulated rig as an instant fallback while loading.
 */
export class SliderCharacter {
  public readonly root = new THREE.Group();

  // Procedural fallback rig (visible immediately, hidden once .glb loads)
  private readonly rig = new THREE.Group();
  private readonly torsoPivot = new THREE.Group();
  private readonly headGroup = new THREE.Group();
  private readonly armLPivot = new THREE.Group();
  private readonly armRPivot = new THREE.Group();
  private readonly legLPivot = new THREE.Group();
  private readonly legRPivot = new THREE.Group();

  // Dynamic 6-tier visible gear meshes (procedural fallback)
  private readonly kneePadL: THREE.Mesh;
  private readonly kneePadR: THREE.Mesh;
  private readonly gloveTipL: THREE.Mesh;
  private readonly gloveTipR: THREE.Mesh;
  private readonly bootSteelL: THREE.Mesh;
  private readonly bootSteelR: THREE.Mesh;
  private readonly magnesiumRigMesh: THREE.Mesh;

  // Procedural materials
  private readonly kneePadMat: THREE.MeshStandardMaterial;
  private readonly gloveGearMat: THREE.MeshStandardMaterial;
  private readonly torsoMat: THREE.MeshStandardMaterial;
  private readonly limbMat: THREE.MeshStandardMaterial;

  // Shared Fresnel rim-light uniforms (driven live for both procedural + GLB dark suit materials)
  private readonly heroRimUniforms: FresnelRimUniforms;

  // 1-draw-call Tactical Ground Halo Ring (Y = 0.03)
  private readonly groundHalo: THREE.Mesh;
  private readonly groundHaloMat: THREE.ShaderMaterial;

  // Rigged GLB hero state
  private readonly glbPivot = new THREE.Group();
  private glbLoaded = false;
  private glbModel: THREE.Object3D | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private actions: Partial<Record<HeroAnimKey, THREE.AnimationAction>> = {};
  private activeSlideKey: 'slide' | 'spin' | null = null;
  private slideActionWeight = 0;
  private runBlend = 0;
  private prevPosX = 0;
  private prevPosZ = 0;
  private hasPrevPos = false;
  private smoothedGroundSpeed = 0;
  private prevSpeedRatio = 0;
  private smoothedAccel = 0;
  private smoothedYawRate = 0;
  private wasSliding = false;
  // Epic-3D Law 2/3 dt-invariant 2nd-order harmonic springs (banking, pitch, slide touchdown squash)
  private readonly bankSpring = new DampedSpring1D(13.0, 0.78, 0);
  private readonly pitchSpring = new DampedSpring1D(14.0, 0.76, 0);
  private readonly squashSpring = new DampedSpring1D(18.0, 0.58, 0);
  private glbGear: GlbGearRefs = {
    suitMats: [],
    trimMats: [],
    faceMats: [],
    kneeMats: [],
    clackerMats: [],
    sparkMats: [],
  };

  // Dynamic warm spark PointLight active during knee-slides
  private readonly sparkLight: THREE.PointLight;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private animPhase = 0;
  private elapsedTime = 0;
  private slideBlend = 0;
  private currentFacing = 0;
  private gearSignature = '';
  private prevGearCount = 0;
  private gearPulse = 0;
  private disposed = false;

  constructor(scene: THREE.Scene) {
    this.root.name = 'SliderHero';
    this.rig.scale.setScalar(1.12); // Bold hero presence (~2.1 units) on desktop & mobile portrait
    this.root.add(this.rig);
    this.root.add(this.glbPivot);

    // Shared Fresnel rim uniforms: tight, subtle cool silver-white moonlight (#c8d8eb) -> warm spark-gold (#ffa84c) on slide
    this.heroRimUniforms = createFresnelRimUniforms({
      color: 0xc8d8eb,
      slideColor: 0xffa84c,
      strength: 0.38,
      power: 3.8,
    });

    const faceTex = this.trackTex(createSliderFaceTexture());
    const vestTex = this.trackTex(createTacticalVestTexture());

    this.torsoMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: vestTex,
        color: 0x16181e,
        roughness: 0.82,
        metalness: 0.12,
      }),
    );
    applyFresnelRim(this.torsoMat, { sharedUniforms: this.heroRimUniforms });

    this.limbMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0d0e12,
        roughness: 0.86,
        metalness: 0.08,
      }),
    );
    applyFresnelRim(this.limbMat, { sharedUniforms: this.heroRimUniforms });

    // Single-material head (1 draw call) — crisp white/black face paint without rim wash
    const faceMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: faceTex,
        emissiveMap: faceTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.14,
        roughness: 0.55,
        metalness: 0.05,
      }),
    );

    // Torso (sole shadow caster on procedural hero rig -> 1 shadow draw call)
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

    // --- 6 VISIBLE 3D GEAR ATTACHMENTS (PROCEDURAL FALLBACK) ---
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

    // Sleek Ground Halo Ring (Y = 0.03, additive, 1 draw call)
    const haloGeo = this.trackGeo(new THREE.PlaneGeometry(2.35, 2.35));
    haloGeo.rotateX(-Math.PI / 2);
    this.groundHaloMat = this.trackMat(createGroundHaloMaterial());
    this.groundHalo = new THREE.Mesh(haloGeo, this.groundHaloMat);
    this.groundHalo.position.y = 0.03;
    this.groundHalo.renderOrder = 2;
    this.root.add(this.groundHalo);

    // Dynamic warm spark PointLight active during knee-slides
    this.sparkLight = new THREE.PointLight(0xff7b29, 0, 10.5, 1.75);
    this.sparkLight.position.set(0, 0.48, 0.22);
    this.root.add(this.sparkLight);

    scene.add(this.root);

    // Load rigged Blender GLB hero asynchronously (keeps procedural rig active until ready)
    this.loadHeroGlb();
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

  private loadHeroGlb(): void {
    const loader = new GLTFLoader();
    const baseUrl = import.meta.env.BASE_URL || './';
    const glbUrl = `${baseUrl.replace(/\/?$/, '/')}models/slider_hero.glb`;

    loader.load(
      glbUrl,
      (gltf: GLTF) => {
        if (this.disposed) return;
        this.mountHeroGlb(gltf);
      },
      undefined,
      () => {
        // Fallback procedural rig remains visible silently if GLB is unavailable
      },
    );
  }

  private mountHeroGlb(gltf: GLTF): void {
    const model = gltf.scene;
    model.updateMatrixWorld(true);

    // Programmatically measure bounding box & scale to bold TARGET_HERO_HEIGHT (~2.14 units)
    const rawBox = new THREE.Box3().setFromObject(model);
    const rawSize = new THREE.Vector3();
    rawBox.getSize(rawSize);
    const height = Math.max(0.01, rawSize.y);
    const scale = TARGET_HERO_HEIGHT / height;
    model.scale.setScalar(scale);
    model.updateMatrixWorld(true);

    // Ground cleanly at Y = 0 and center horizontally on X/Z
    const scaledBox = new THREE.Box3().setFromObject(model);
    const center = new THREE.Vector3();
    scaledBox.getCenter(center);
    model.position.set(-center.x, -scaledBox.min.y, -center.z);

    // Inspect meshes & materials: inject Fresnel rim-light + bind 6-tier gear hooks
    // Exact mesh/material names from slider_hero.glb:
    // Suit_Dark, Trim_Reflective, Skull_Face, Gear_Knees_UHMW, Gear_Clackers_Steel, Gear_Sparks_Emissive
    const processedMats = new Set<THREE.Material>();

    model.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const meshName = obj.name.toLowerCase();

      // Single shadow caster on main suit mesh keeps shadow pass at 1 draw call
      obj.castShadow = meshName.includes('suit');
      obj.receiveShadow = false;
      obj.frustumCulled = false;

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!(m instanceof THREE.MeshStandardMaterial) || processedMats.has(m)) continue;
        processedMats.add(m);
        const key = `${m.name} ${meshName}`.toLowerCase();

        if (key.includes('knee') || key.includes('uhmw')) {
          this.glbGear.kneeMats.push(m);
        } else if (key.includes('clacker') || key.includes('steel') || key.includes('boot')) {
          this.glbGear.clackerMats.push(m);
        } else if (key.includes('spark') || key.includes('emissive') || key.includes('pyro')) {
          this.glbGear.sparkMats.push(m);
        } else if (key.includes('trim') || key.includes('reflective')) {
          this.glbGear.trimMats.push(m);
        } else if (key.includes('skull') || key.includes('face') || key.includes('head')) {
          // Keep KISS-style stark white corpsepaint & black eye markings crisp and unwashed!
          if (m.map) {
            m.emissiveMap = m.map;
            m.emissive.setHex(0xffffff);
            m.emissiveIntensity = 0.16;
          }
          this.glbGear.faceMats.push(m);
        } else {
          // Simple dark black rock clothes: subtle tight silver-white moonlight rim only on silhouette
          applyFresnelRim(m, { sharedUniforms: this.heroRimUniforms });
          this.glbGear.suitMats.push(m);
        }
      }
    });

    this.glbPivot.add(model);
    this.glbModel = model;

    // Wire AnimationMixer clips (exact names: Idle, Run, Slide, SpinSlide)
    if (gltf.animations && gltf.animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(model);

      const findClip = (exact: string, fallbacks: string[]): THREE.AnimationClip | undefined =>
        gltf.animations.find((c) => c.name === exact) ??
        gltf.animations.find((c) => {
          const n = c.name.toLowerCase();
          return fallbacks.some((p) => n.includes(p));
        });

      const idleClip = findClip('Idle', ['idle', 'stand']) ?? gltf.animations[0];
      const runClip = findClip('Run', ['run', 'sprint', 'walk']);
      const slideClip = findClip('Slide', ['slide', 'carve']);
      const spinClip = findClip('SpinSlide', ['spinslide', 'spin', '360']);

      if (idleClip) {
        this.actions.idle = this.mixer.clipAction(idleClip);
        this.actions.idle.setLoop(THREE.LoopRepeat, Infinity);
      }
      if (runClip) {
        this.actions.run = this.mixer.clipAction(runClip);
        this.actions.run.setLoop(THREE.LoopRepeat, Infinity);
      }
      if (slideClip) {
        this.actions.slide = this.mixer.clipAction(slideClip);
        this.actions.slide.setLoop(THREE.LoopRepeat, Infinity);
      }
      if (spinClip && spinClip !== slideClip) {
        this.actions.spin = this.mixer.clipAction(spinClip);
        this.actions.spin.setLoop(THREE.LoopRepeat, Infinity);
      }

      if (this.actions.idle) {
        this.actions.idle.enabled = true;
        this.actions.idle.setEffectiveWeight(1);
        this.actions.idle.play();
      }
      if (this.actions.run) {
        this.actions.run.enabled = true;
        this.actions.run.setEffectiveWeight(0);
        this.actions.run.play();
      }
      if (this.actions.slide) {
        this.actions.slide.enabled = true;
        this.actions.slide.setEffectiveWeight(0);
      }
      if (this.actions.spin) {
        this.actions.spin.enabled = true;
        this.actions.spin.setEffectiveWeight(0);
      }
    }

    // Hide procedural fallback and force gear sync onto the newly loaded GLB
    this.rig.visible = false;
    this.glbLoaded = true;
    const savedSig = this.gearSignature;
    this.gearSignature = '__resync__';
    const unlocked = savedSig ? (savedSig.split(',').filter(Boolean) as GearPartId[]) : [];
    this.syncGearAttachments(unlocked);
  }

  private syncGearAttachments(unlocked: readonly GearPartId[]): void {
    const sig = unlocked.join(',');
    if (sig === this.gearSignature) return;
    this.gearSignature = sig;

    // Trigger ground halo pulse when unlocking a new gear tier
    if (unlocked.length > this.prevGearCount) {
      this.gearPulse = 1.0;
    }
    this.prevGearCount = unlocked.length;

    const hasUhmw = unlocked.includes('knees_uhmw');
    const hasClackers = unlocked.includes('gloves_clackers');
    const hasBoots = unlocked.includes('boots_steel');
    const hasFerro = unlocked.includes('gloves_ferro');
    const hasTitanium = unlocked.includes('knees_titanium');
    const hasMagnesium = unlocked.includes('rig_magnesium');

    // --- Procedural fallback gear ---
    const showKnees = hasUhmw || hasTitanium;
    this.kneePadL.visible = showKnees;
    this.kneePadR.visible = showKnees;
    if (hasTitanium) {
      this.kneePadMat.color.setHex(0xfef08a);
      this.kneePadMat.emissive.setHex(0xfacc15);
      this.kneePadMat.emissiveIntensity = 0.65;
      this.kneePadMat.metalness = 0.94;
      this.kneePadMat.roughness = 0.16;
      this.kneePadL.scale.set(1.16, 1.16, 1.25);
      this.kneePadR.scale.set(1.16, 1.16, 1.25);
    } else if (hasUhmw) {
      this.kneePadMat.color.setHex(0xf1f5f9);
      this.kneePadMat.emissive.setHex(0x38bdf8);
      this.kneePadMat.emissiveIntensity = 0.14;
      this.kneePadMat.metalness = 0.22;
      this.kneePadMat.roughness = 0.28;
      this.kneePadL.scale.set(1, 1, 1);
      this.kneePadR.scale.set(1, 1, 1);
    }

    const showGloves = hasClackers || hasFerro;
    this.gloveTipL.visible = showGloves;
    this.gloveTipR.visible = showGloves;
    if (hasFerro) {
      this.gloveGearMat.color.setHex(0xff8c2a);
      this.gloveGearMat.emissive.setHex(0xff5500);
      this.gloveGearMat.emissiveIntensity = 1.15;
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

    this.bootSteelL.visible = hasBoots;
    this.bootSteelR.visible = hasBoots;
    this.magnesiumRigMesh.visible = hasMagnesium;

    // --- Rigged GLB 6-tier material upgrades (exact named materials) ---
    if (this.glbLoaded) {
      // Tier 1 (knees_uhmw) -> Tier 5 (knees_titanium) on Gear_Knees_UHMW
      for (const m of this.glbGear.kneeMats) {
        if (hasTitanium) {
          m.color.setHex(0xfff5cc);
          m.emissive.setHex(0xd97706);
          m.emissiveIntensity = 0.35;
          m.metalness = 0.94;
          m.roughness = 0.16;
        } else if (hasUhmw) {
          m.color.setHex(0xf8fafc);
          m.emissive.setHex(0x000000);
          m.emissiveIntensity = 0;
          m.metalness = 0.16;
          m.roughness = 0.24;
        } else {
          // Crisp white matte UHMW knee caps from the start so they pop against dark black pants
          m.color.setHex(0xe8ecf2);
          m.emissive.setHex(0x000000);
          m.emissiveIntensity = 0;
          m.metalness = 0.1;
          m.roughness = 0.36;
        }
      }

      // Tier 2 (gloves_clackers) -> Tier 3 (boots_steel) on Gear_Clackers_Steel
      for (const m of this.glbGear.clackerMats) {
        if (hasBoots) {
          m.color.setHex(0xe2e8f0);
          m.emissive.setHex(0x7c2d12);
          m.emissiveIntensity = 0.22;
          m.metalness = 0.95;
          m.roughness = 0.16;
        } else if (hasClackers) {
          m.color.setHex(0xdbe4ef);
          m.emissive.setHex(0x000000);
          m.emissiveIntensity = 0;
          m.metalness = 0.92;
          m.roughness = 0.18;
        } else {
          // Brushed silver-steel conduit clackers from the start
          m.color.setHex(0xb8c2cf);
          m.emissive.setHex(0x000000);
          m.emissiveIntensity = 0;
          m.metalness = 0.86;
          m.roughness = 0.28;
        }
      }

      // Tier 4 (gloves_ferro) -> Tier 6 (rig_magnesium) on Gear_Sparks_Emissive
      // Dark flint when idle; blazing hot orange/white during active slides or Tier 4-6 upgrades
      for (const m of this.glbGear.sparkMats) {
        if (hasMagnesium) {
          m.color.setHex(0xfff7ed);
          m.emissive.setHex(0xff5a1f);
          m.emissiveIntensity = 1.6;
        } else if (hasFerro) {
          m.color.setHex(0xff9234);
          m.emissive.setHex(0xff5500);
          m.emissiveIntensity = 0.95;
        } else {
          m.color.setHex(0x262830);
          m.emissive.setHex(0x000000);
          m.emissiveIntensity = 0;
        }
      }

      // Trim_Reflective stays understated dark silver/gunmetal (0 emission normally, warm ember at Tier 6)
      for (const m of this.glbGear.trimMats) {
        if (hasMagnesium) {
          m.emissive.setHex(0xff6a1a);
          m.emissiveIntensity = 0.35;
        } else {
          m.emissive.setHex(0x000000);
          m.emissiveIntensity = 0;
        }
      }
    }
  }

  /**
   * Updates position, orientation, sprint/knee-slide posture, 360° spin-slide,
   * AnimationMixer crossfades, Fresnel rim-light, Tactical Ground Halo Ring,
   * visible gear attachments, and dynamic slide spark lighting.
   */
  public update(state: PlayerVisualState, dt: number): void {
    this.elapsedTime += dt;
    this.syncGearAttachments(state.unlockedGear);

    // Position & smooth facing angle
    const safeDt = Math.max(dt, 0.004);
    let rawGroundSpeed = PLAYER_BASE_SPEED * state.speedRatio;
    if (this.hasPrevPos) {
      const dx = state.x - this.prevPosX;
      const dz = state.z - this.prevPosZ;
      const dist = Math.hypot(dx, dz);
      // Guard against round-reset teleports (> 4 units in a single tick)
      if (dist < 4.0) {
        rawGroundSpeed = dist / safeDt;
      }
    }
    this.prevPosX = state.x;
    this.prevPosZ = state.z;
    this.hasPrevPos = true;
    const speedAlpha = 1 - Math.exp(-dt * 9.5);
    this.smoothedGroundSpeed += (rawGroundSpeed - this.smoothedGroundSpeed) * speedAlpha;

    this.root.position.set(state.x, state.y, state.z);
    let angleDiff = state.facingAngle - this.currentFacing;
    while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
    while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
    this.currentFacing += angleDiff * Math.min(1, dt * 16);
    this.root.rotation.y = this.currentFacing;

    // Smoothed angular turn rate (rad/s) & normalized speed acceleration for runtime lean/banking
    const rawYawRate = THREE.MathUtils.clamp(angleDiff / Math.max(dt, 0.008), -12, 12);
    this.smoothedYawRate += (rawYawRate - this.smoothedYawRate) * Math.min(1, dt * 10);

    const rawAccel = THREE.MathUtils.clamp(
      (state.speedRatio - this.prevSpeedRatio) / Math.max(dt, 0.008),
      -4,
      4,
    );
    this.prevSpeedRatio = state.speedRatio;
    this.smoothedAccel += (rawAccel - this.smoothedAccel) * Math.min(1, dt * 10);

    // Smooth blend into forceful knee-drop slide
    const targetSlide = state.isSliding ? 1 : 0;
    this.slideBlend += (targetSlide - this.slideBlend) * Math.min(1, dt * 18);

    // Advance procedural phase
    const runFreq = 10 + state.speedRatio * 6;
    this.animPhase += dt * (state.speedRatio > 0.08 ? runFreq : 2.6);

    const tierCount = state.unlockedGear.length;
    const isHotTier = tierCount >= 5 ? 1 : 0;

    // Update Fresnel rim-light uniforms (subtle silver-white moonlight -> warm spark-gold edge on slide)
    this.heroRimUniforms.uRimSlideMix.value = this.slideBlend;
    this.heroRimUniforms.uRimStrength.value =
      0.38 + this.slideBlend * 0.17 + (tierCount >= 6 ? 0.08 : 0);
    if (tierCount >= 6) {
      this.heroRimUniforms.uRimSlideColor.value.setHex(0xffd27d);
    } else {
      this.heroRimUniforms.uRimSlideColor.value.setHex(0xffa84c);
    }

    // Update Tactical Ground Halo Ring (1 draw call)
    if (this.gearPulse > 0) {
      this.gearPulse = Math.max(0, this.gearPulse - dt * 1.65);
    }
    this.groundHaloMat.uniforms.uTime.value = this.elapsedTime;
    this.groundHaloMat.uniforms.uSlideMix.value = this.slideBlend;
    this.groundHaloMat.uniforms.uHotTier.value = isHotTier;
    this.groundHaloMat.uniforms.uGearPulse.value = this.gearPulse;
    const haloScale = 1.0 + this.slideBlend * 0.24 + this.gearPulse * 0.35;
    this.groundHalo.scale.set(haloScale, 1, haloScale);

    if (this.glbLoaded) {
      this.updateGlbHero(state, dt, angleDiff);
    } else {
      this.updateProceduralHero(state, dt);
    }

    // Dynamic warm spark PointLight under player during knee-slides
    if (this.slideBlend > 0.05) {
      const isWhiteHot = tierCount >= 5;
      this.sparkLight.color.setHex(isWhiteHot ? 0xfff1cc : 0xff7a1f);
      const baseIntensity = 2.8 + tierCount * 0.7;
      const flicker = 0.84 + Math.random() * 0.32;
      this.sparkLight.intensity = baseIntensity * this.slideBlend * flicker;
    } else {
      this.sparkLight.intensity = 0;
    }
  }

  private updateGlbHero(state: PlayerVisualState, dt: number, angleDiff: number): void {
    // Smooth continuous Idle <-> Run speed-driven blending (frame-rate independent exponential damping)
    const targetRunBlend = THREE.MathUtils.smoothstep(state.speedRatio, 0.04, 0.45);
    this.runBlend += (targetRunBlend - this.runBlend) * (1 - Math.exp(-dt * 11));

    // Razor-snappy Slide / SpinSlide transitions (0.09s) layered cleanly over continuous locomotion
    const targetSlideKey: 'slide' | 'spin' | null = state.isSliding
      ? state.spinSlideActive && this.actions.spin
        ? 'spin'
        : this.actions.slide
          ? 'slide'
          : null
      : null;

    if (targetSlideKey !== null) {
      if (this.activeSlideKey !== targetSlideKey) {
        const prevSlide = this.activeSlideKey ? this.actions[this.activeSlideKey] : undefined;
        if (prevSlide) {
          prevSlide.setEffectiveWeight(0);
          prevSlide.stop();
        }
        const nextSlide = this.actions[targetSlideKey];
        if (nextSlide) {
          nextSlide.reset();
          nextSlide.enabled = true;
          nextSlide.play();
        }
        this.activeSlideKey = targetSlideKey;
      }
      this.slideActionWeight = Math.min(1, this.slideActionWeight + dt / SLIDE_TRANSITION_SEC);
    } else {
      this.slideActionWeight = Math.max(0, this.slideActionWeight - dt / SLIDE_TRANSITION_SEC);
      if (this.slideActionWeight <= 0.001 && this.activeSlideKey) {
        this.slideActionWeight = 0;
        const prevSlide = this.actions[this.activeSlideKey];
        if (prevSlide) {
          prevSlide.setEffectiveWeight(0);
          prevSlide.stop();
        }
        this.activeSlideKey = null;
      }
    }

    const locoWeight = 1 - this.slideActionWeight;
    if (this.actions.idle && this.actions.run) {
      this.actions.idle.enabled = true;
      this.actions.run.enabled = true;
      this.actions.idle.setEffectiveWeight(locoWeight * (1 - this.runBlend));
      this.actions.run.setEffectiveWeight(locoWeight * this.runBlend);
    } else if (this.actions.idle) {
      this.actions.idle.enabled = true;
      this.actions.idle.setEffectiveWeight(locoWeight);
    }

    if (this.actions.slide) {
      this.actions.slide.setEffectiveWeight(
        this.activeSlideKey === 'slide' ? this.slideActionWeight : 0,
      );
    }
    if (this.actions.spin) {
      this.actions.spin.setEffectiveWeight(
        this.activeSlideKey === 'spin' ? this.slideActionWeight : 0,
      );
    }

    // Velocity-matched stride cadence with smooth exponential timeScale damping (zero micro-jitter)
    if (this.actions.run) {
      const clipDuration = Math.max(0.1, this.actions.run.getClip().duration);
      const targetTimeScale = THREE.MathUtils.clamp(
        (this.smoothedGroundSpeed / RUN_STRIDE_LENGTH) * clipDuration,
        0.72,
        2.55,
      );
      const tsAlpha = 1 - Math.exp(-dt * 10);
      this.actions.run.timeScale += (targetTimeScale - this.actions.run.timeScale) * tsAlpha;
    }

    if (this.mixer) {
      this.mixer.update(dt);
    }

    // Dynamic 360° spin-slide flourish (if no dedicated spin clip, or layered cleanly)
    if (state.isSliding && state.spinSlideActive && !this.actions.spin) {
      this.glbPivot.rotation.y = state.slideProgress * Math.PI * 2;
    } else {
      this.glbPivot.rotation.y *= Math.max(0, 1 - dt * 14);
    }

    // Epic-3D Law 2 Newtonian centripetal turn banking + dynamic carve roll + 2nd-order spring filter
    const effSpeed = Math.max(this.smoothedGroundSpeed, 0.5);
    const curvature = -this.smoothedYawRate / effSpeed;
    const centripetalBank =
      computeCentripetalBank(this.smoothedGroundSpeed, curvature, 9.81, 0.26) *
      this.runBlend *
      (1 - this.slideBlend);
    const carveRoll = THREE.MathUtils.clamp(-angleDiff * 0.55, -0.35, 0.35) * this.slideBlend;
    const stunWobble = state.stunned ? Math.sin(this.animPhase * 4.5) * 0.22 : 0;
    this.glbPivot.rotation.z = this.bankSpring.step(centripetalBank + carveRoll + stunWobble, dt);

    // Subtle steady lean (Blender Run bakes ~23° predatory hunch) + spring-damped accel lean-in / braking recoil
    const accelPitch =
      THREE.MathUtils.clamp(this.smoothedAccel * 0.028, -0.08, 0.1) * (1 - this.slideBlend);
    const targetPitch = state.isSliding ? -0.06 : 0.03 * this.runBlend + accelPitch;
    this.glbPivot.rotation.x = this.pitchSpring.step(targetPitch, dt);

    // Epic-3D Law 2 underdamped harmonic touchdown squash impulse on slide entry/exit
    if (state.isSliding !== this.wasSliding) {
      this.squashSpring.vel += state.isSliding ? -1.45 : +0.95;
      this.wasSliding = state.isSliding;
    }
    const squash = THREE.MathUtils.clamp(this.squashSpring.step(0, dt), -0.075, 0.075);
    this.glbPivot.scale.set(1 - squash * 0.35, 1 + squash, 1 - squash * 0.35);

    // Dynamic spark-emissive surge on Gear_Sparks_Emissive: dark flint when idle, blazing hot orange/white when sliding or Tier 4-6
    const tierCount = state.unlockedGear.length;
    const baseSparkEmissive = tierCount >= 6 ? 1.6 : tierCount >= 4 ? 0.95 : 0;
    const isHotSpark = this.slideBlend > 0.05 || tierCount >= 4;
    for (const m of this.glbGear.sparkMats) {
      if (isHotSpark) {
        m.emissive.setHex(tierCount >= 5 ? 0xffd27d : 0xff6a1a);
        m.emissiveIntensity = baseSparkEmissive + this.slideBlend * (tierCount >= 5 ? 2.4 : 2.1);
      } else {
        m.emissive.setHex(0x000000);
        m.emissiveIntensity = 0;
      }
    }

    // Subtle invulnerability / stun feedback on GLB suit materials (never flood the dark black clothes bright red/cyan)
    for (const m of this.glbGear.suitMats) {
      if (state.stunned) {
        m.emissive.setHex(0x38bdf8);
        m.emissiveIntensity = 0.12 + Math.abs(Math.sin(this.animPhase * 6)) * 0.14;
      } else if (state.invulnFlash) {
        m.emissive.setHex(0x991b1b);
        m.emissiveIntensity = 0.14;
      } else {
        m.emissive.setHex(0x000000);
        m.emissiveIntensity = 0;
      }
    }
  }

  private updateProceduralHero(state: PlayerVisualState, dt: number): void {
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
    const slidePitch = -0.22;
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
    const legLSlide = 1.38;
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

    // Subtle invulnerability / stun visual feedback
    if (state.stunned) {
      this.torsoMat.emissive.setHex(0x38bdf8);
      this.torsoMat.emissiveIntensity = 0.12 + Math.abs(Math.sin(this.animPhase * 6)) * 0.14;
    } else if (state.invulnFlash) {
      this.torsoMat.emissive.setHex(0x991b1b);
      this.torsoMat.emissiveIntensity = 0.14;
    } else {
      this.torsoMat.emissive.setHex(0x000000);
      this.torsoMat.emissiveIntensity = 0;
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    if (this.glbModel) {
      this.glbModel.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) m?.dispose();
        }
      });
      this.glbModel.removeFromParent();
      this.glbModel = null;
    }
    for (const geo of this.geometries) geo.dispose();
    for (const mat of this.materials) mat.dispose();
    for (const tex of this.textures) tex.dispose();
    this.root.removeFromParent();
  }
}

/**
 * Instanced articulated renderer for up to MAX_ALLIES (3) recruited Brigade Wingman Sliders.
 * Renders rounded spooky painted-face slider silhouettes with dark outfits, spiky dark hair,
 * chunky knee pads, and a crisp cyan crew stripe in only 4 draw calls total.
 */
export class BrigadeAllyRenderer {
  private readonly torsoInst: THREE.InstancedMesh;
  private readonly headInst: THREE.InstancedMesh;
  private readonly limbInst: THREE.InstancedMesh;
  private readonly stripeInst: THREE.InstancedMesh;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private readonly dummy = new THREE.Object3D();
  private readonly zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private time = 0;

  constructor(scene: THREE.Scene) {
    const cap = Math.max(3, MAX_ALLIES);

    const torsoGeo = this.trackGeo(createSculptedTorsoGeometry());
    const torsoMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1a1f2b,
        roughness: 0.72,
        metalness: 0.2,
      }),
    );
    applyFresnelRim(torsoMat, { color: 0x38e0ff, strength: 0.62, power: 2.5 });
    this.torsoInst = new THREE.InstancedMesh(torsoGeo, torsoMat, cap);
    this.torsoInst.castShadow = true;
    this.torsoInst.frustumCulled = false;

    const brigadeFaceTex = this.trackTex(createSpookySliderFaceTexture('brigade'));
    const headGeo = this.trackGeo(createSpookyHeadGeometry(1.0));
    const headMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: brigadeFaceTex,
        emissiveMap: brigadeFaceTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.26,
        color: 0xffffff,
        roughness: 0.5,
        metalness: 0.06,
      }),
    );
    applyFresnelRim(headMat, { color: 0x67e8f9, strength: 0.36, power: 2.8 });
    this.headInst = new THREE.InstancedMesh(headGeo, headMat, cap);
    this.headInst.frustumCulled = false;

    const limbGeo = this.trackGeo(createSculptedLimbGeometry(0.095, 0.44));
    const limbMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x151923,
        roughness: 0.8,
        metalness: 0.12,
      }),
    );
    applyFresnelRim(limbMat, { color: 0x38e0ff, strength: 0.32, power: 2.9 });
    this.limbInst = new THREE.InstancedMesh(limbGeo, limbMat, cap * 4);
    this.limbInst.frustumCulled = false;

    // Crisp cyan Brigade crew chest band (slot 0) + chunky cyan-trimmed knee pads (slots 1 & 2)
    const accentGeo = this.trackGeo(new THREE.SphereGeometry(0.16, 8, 6));
    accentGeo.scale(1.15, 0.88, 0.85);
    const stripeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x22d3ee,
        emissive: 0x06b6d4,
        emissiveIntensity: 0.85,
        roughness: 0.3,
        metalness: 0.25,
      }),
    );
    this.stripeInst = new THREE.InstancedMesh(accentGeo, stripeMat, cap * 3);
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

  private trackTex<T extends THREE.Texture>(tex: T): T {
    this.textures.push(tex);
    return tex;
  }

  private hideAll(cap: number): void {
    for (let i = 0; i < cap; i++) {
      this.torsoInst.setMatrixAt(i, this.zeroMatrix);
      this.headInst.setMatrixAt(i, this.zeroMatrix);
      for (let s = 0; s < 3; s++) {
        this.stripeInst.setMatrixAt(i * 3 + s, this.zeroMatrix);
      }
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
        for (let s = 0; s < 3; s++) {
          this.stripeInst.setMatrixAt(i * 3 + s, this.zeroMatrix);
        }
        for (let l = 0; l < 4; l++) {
          this.limbInst.setMatrixAt(i * 4 + l, this.zeroMatrix);
        }
        continue;
      }

      const a = allies[i];
      const slideDrop = a.isSliding ? 0.44 : 0;
      const stride = Math.sin(this.time * 13 + a.id * 2.1);
      const bob = a.isSliding ? 0 : Math.abs(Math.cos(this.time * 13 + a.id * 2.1)) * 0.08;
      const cosA = Math.cos(a.facingAngle);
      const sinA = Math.sin(a.facingAngle);

      // Sculpted tapered dark slider torso
      const torsoY = 1.02 - slideDrop + bob;
      this.dummy.position.set(a.x, torsoY, a.z);
      this.dummy.rotation.set(a.isSliding ? -0.2 : 0.22, a.facingAngle, 0);
      this.dummy.scale.set(0.64, 0.76, 0.44);
      this.dummy.updateMatrix();
      this.torsoInst.setMatrixAt(i, this.dummy.matrix);

      // Crisp cyan Brigade crew chest/shoulder stripe (slot 0)
      this.dummy.position.set(a.x + 0.06 * sinA, torsoY + 0.16, a.z + 0.06 * cosA);
      this.dummy.rotation.set(a.isSliding ? -0.2 : 0.22, a.facingAngle, 0);
      this.dummy.scale.set(2.25, 0.42, 1.5);
      this.dummy.updateMatrix();
      this.stripeInst.setMatrixAt(i * 3, this.dummy.matrix);

      // Sculpted rounded spooky painted-face head + messy dark hair
      const headY = torsoY + 0.6;
      this.dummy.position.set(a.x + 0.04 * sinA, headY, a.z + 0.04 * cosA);
      this.dummy.rotation.set(a.isSliding ? -0.08 : 0.04, a.facingAngle, 0);
      this.dummy.scale.setScalar(0.45);
      this.dummy.updateMatrix();
      this.headInst.setMatrixAt(i, this.dummy.matrix);

      // 4 Smooth Capsule Limbs (left/right arms & legs)
      const offsets: Array<[number, number, number, number]> = [
        [-0.36, torsoY + 0.02, a.isSliding ? 0.56 : -stride * 0.8, a.isSliding ? 0.5 : 0.08],
        [0.36, torsoY + 0.02, a.isSliding ? 0.56 : stride * 0.8, a.isSliding ? -0.5 : -0.08],
        [-0.17, 0.45 - slideDrop * 0.64, a.isSliding ? 1.32 : stride * 0.75, 0],
        [0.17, 0.45 - slideDrop * 0.64, a.isSliding ? 1.22 : -stride * 0.75, 0],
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

      // Chunky cyan-accented slider knee pads (slots 1 & 2)
      const kneeY = a.isSliding ? 0.16 : 0.44 + bob * 0.3;
      const kneeFwd = a.isSliding ? 0.26 : 0.15;
      for (let k = 0; k < 2; k++) {
        const side = k === 0 ? -1 : 1;
        const kStride = a.isSliding ? 0.05 : (k === 0 ? stride : -stride) * 0.14;
        const ox = side * 0.17;
        const oz = kneeFwd + kStride;
        this.dummy.position.set(
          a.x + ox * cosA + oz * sinA,
          kneeY,
          a.z - ox * sinA + oz * cosA,
        );
        this.dummy.rotation.set(a.isSliding ? 0.38 : 0, a.facingAngle, 0);
        this.dummy.scale.set(1.05, 1.0, 0.95);
        this.dummy.updateMatrix();
        this.stripeInst.setMatrixAt(i * 3 + 1 + k, this.dummy.matrix);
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
    for (const tex of this.textures) tex.dispose();
    this.torsoInst.removeFromParent();
    this.headInst.removeFromParent();
    this.limbInst.removeFromParent();
    this.stripeInst.removeFromParent();
  }
}
