import * as THREE from 'three';
import {
  CAMERA_BASE_HEIGHT,
  CAMERA_BASE_Z_OFFSET,
  CAMERA_FOV_LANDSCAPE,
  CAMERA_FOV_PORTRAIT,
  CAMERA_PORTRAIT_LOOK_Z_BIAS,
  PORTRAIT_ASPECT_THRESHOLD,
} from '../config';

export type CameraMode = 'title' | 'play' | 'boss_intro' | 'victory';

export interface SceneManagerOptions {
  container: HTMLElement;
  /** Optional override for quality tier: 'high' | 'mid' | 'low' */
  quality?: 'high' | 'mid' | 'low';
}

/**
 * Manages the Three.js WebGL2 renderer, scene, nocturnal Haunted Midway lighting,
 * procedural PMREM environment bounce, portrait-aware camera framing, camera modes,
 * screen shake, and clean teardown.
 */
export class SceneManager {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;

  private readonly container: HTMLElement;
  private readonly dirLight: THREE.DirectionalLight;
  private readonly heroPoolLight: THREE.SpotLight;
  private readonly sodiumRimLight: THREE.DirectionalLight;
  private readonly cyanRimLight: THREE.DirectionalLight;
  private readonly pmremGenerator: THREE.PMREMGenerator;
  private readonly envRT: THREE.WebGLRenderTarget;

  private aspect = 1;
  private isPortrait = false;
  private mode: CameraMode = 'title';
  private shakeIntensity = 0;
  private shakeDecay = 8.5;
  private time = 0;

  // Reusable scratch vectors (zero per-frame allocations)
  private readonly desiredPos = new THREE.Vector3(0, CAMERA_BASE_HEIGHT * 0.55, CAMERA_BASE_Z_OFFSET * 0.62);
  private readonly desiredLook = new THREE.Vector3(0, 1.0, 0);
  private readonly currentLook = new THREE.Vector3(0, 1.0, 0);
  private readonly shakeOffset = new THREE.Vector3();

  private readonly onResizeBound: () => void;
  private disposed = false;

  constructor(options: SceneManagerOptions) {
    this.container = options.container;

    // Scene & nocturnal haunted midway fog (balanced so perimeter & silhouettes stay crisp)
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0a0f1c);
    this.scene.fog = new THREE.FogExp2(0x0c1222, 0.0112);

    // Camera
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.aspect = width / height;
    this.isPortrait = this.aspect < PORTRAIT_ASPECT_THRESHOLD;

    this.camera = new THREE.PerspectiveCamera(
      this.computeFov(this.aspect),
      this.aspect,
      0.5,
      140,
    );
    this.camera.position.set(0, CAMERA_BASE_HEIGHT * 0.55, CAMERA_BASE_Z_OFFSET * 0.62);
    this.camera.lookAt(0, 1.0, 0);

    // WebGL2 Renderer with ACESFilmic & PCFSoftShadowMap
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.24;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setPixelRatio(this.computeDpr(options.quality));
    this.renderer.setSize(width, height, false);

    const canvas = this.renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    this.container.appendChild(canvas);

    // Procedural PMREM environment for realistic wet-asphalt & metallic gear specular bounce
    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.pmremGenerator.compileEquirectangularShader();
    this.envRT = this.buildProceduralEnvironment();
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.86;

    // 1. Hemisphere sky-to-asphalt nocturnal bounce (moody night sky, keeps black clothes rich dark)
    const hemiLight = new THREE.HemisphereLight(0x7090c4, 0x222836, 1.05);
    this.scene.add(hemiLight);

    // 2. Player-tracking 1024x1024 soft shadow key light (warm moon/midway overhead)
    this.dirLight = new THREE.DirectionalLight(0xfff0dc, 2.1);
    this.dirLight.position.set(11, 24, 10);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(1024, 1024);
    this.dirLight.shadow.camera.near = 4;
    this.dirLight.shadow.camera.far = 56;
    const shadowExtent = 16;
    this.dirLight.shadow.camera.left = -shadowExtent;
    this.dirLight.shadow.camera.right = shadowExtent;
    this.dirLight.shadow.camera.top = shadowExtent;
    this.dirLight.shadow.camera.bottom = -shadowExtent;
    this.dirLight.shadow.bias = -0.0008;
    this.dirLight.shadow.normalBias = 0.03;
    this.scene.add(this.dirLight);
    this.scene.add(this.dirLight.target);

    // 2b. Player-tracking overhead streetlamp pool (subtle moody wet-asphalt separation halo)
    this.heroPoolLight = new THREE.SpotLight(0xcbd8ec, 3.6, 16, Math.PI * 0.25, 0.88, 1.45);
    this.heroPoolLight.position.set(-1.4, 7.2, -1.8);
    this.heroPoolLight.castShadow = false;
    this.scene.add(this.heroPoolLight);
    this.scene.add(this.heroPoolLight.target);

    // 3. Warm sodium-vapor & crimson carnival rim light (northwest)
    this.sodiumRimLight = new THREE.DirectionalLight(0xff9244, 1.15);
    this.sodiumRimLight.position.set(-16, 9, -14);
    this.scene.add(this.sodiumRimLight);

    // 4. Cool silver-moonlight counter rim light (northeast)
    this.cyanRimLight = new THREE.DirectionalLight(0x9bb8d8, 0.88);
    this.cyanRimLight.position.set(18, 8, -12);
    this.scene.add(this.cyanRimLight);

    this.onResizeBound = () => this.resize();
    window.addEventListener('resize', this.onResizeBound);
  }

  private computeDpr(quality?: 'high' | 'mid' | 'low'): number {
    const raw = window.devicePixelRatio || 1;
    if (quality === 'low') return Math.min(raw, 1.0);
    if (quality === 'mid') return Math.min(raw, 1.5);
    if (quality === 'high') return Math.min(raw, 2.0);
    // Auto-detect mobile vs desktop
    const isCoarse =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;
    const isSmallScreen = Math.min(window.innerWidth, window.innerHeight) <= 500;
    if (isCoarse || isSmallScreen) {
      const cores = navigator.hardwareConcurrency || 4;
      return cores <= 4 ? Math.min(raw, 1.25) : Math.min(raw, 1.5);
    }
    return Math.min(raw, 2.0);
  }

  private computeFov(aspect: number): number {
    if (aspect >= PORTRAIT_ASPECT_THRESHOLD) {
      return CAMERA_FOV_LANDSCAPE;
    }
    // Smoothly widen FOV between 60° and 68° as aspect narrows toward 9:16 (0.46)
    const t = THREE.MathUtils.clamp((PORTRAIT_ASPECT_THRESHOLD - aspect) / 0.4, 0, 1);
    return THREE.MathUtils.lerp(60, Math.min(68, CAMERA_FOV_PORTRAIT + 2), t);
  }

  private buildProceduralEnvironment(): THREE.WebGLRenderTarget {
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x090c14);

    // Glowing overhead midway light panels for crisp specular reflections on wet asphalt & titanium
    const panelGeo = new THREE.PlaneGeometry(14, 4);
    const warmMat = new THREE.MeshBasicMaterial({
      color: 0xff9342,
      side: THREE.DoubleSide,
    });
    const cyanMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      side: THREE.DoubleSide,
    });
    const crimsonMat = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      side: THREE.DoubleSide,
    });
    const skyMat = new THREE.MeshBasicMaterial({
      color: 0x334c78,
      side: THREE.DoubleSide,
    });

    const p1 = new THREE.Mesh(panelGeo, warmMat);
    p1.position.set(-14, 12, -10);
    p1.lookAt(0, 0, 0);
    envScene.add(p1);

    const p2 = new THREE.Mesh(panelGeo, cyanMat);
    p2.position.set(14, 11, -12);
    p2.lookAt(0, 0, 0);
    envScene.add(p2);

    const p3 = new THREE.Mesh(panelGeo, crimsonMat);
    p3.position.set(0, 10, 16);
    p3.lookAt(0, 0, 0);
    envScene.add(p3);

    const sky = new THREE.Mesh(new THREE.PlaneGeometry(36, 36), skyMat);
    sky.position.set(0, 22, 0);
    sky.rotation.x = Math.PI / 2;
    envScene.add(sky);

    const rt = this.pmremGenerator.fromScene(envScene, 0.04);

    // Clean up temporary environment scene resources
    panelGeo.dispose();
    warmMat.dispose();
    cyanMat.dispose();
    crimsonMat.dispose();
    skyMat.dispose();
    sky.geometry.dispose();

    return rt;
  }

  public resize(): void {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.aspect = width / height;
    this.isPortrait = this.aspect < PORTRAIT_ASPECT_THRESHOLD;
    this.camera.aspect = this.aspect;
    this.camera.fov = this.computeFov(this.aspect);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  public setCameraMode(mode: CameraMode): void {
    this.mode = mode;
  }

  public getCameraMode(): CameraMode {
    return this.mode;
  }

  public addShake(intensity: number): void {
    this.shakeIntensity = Math.min(1.4, Math.max(this.shakeIntensity, intensity));
  }

  /**
   * Updates camera framing, shadow-light tracking, and subtle rim-light pulse.
   * @param dt Clamped delta time in seconds
   * @param targetX Player (or focus) world X
   * @param targetZ Player (or focus) world Z
   * @param bossX Optional boss X for boss_intro zoom
   * @param bossZ Optional boss Z for boss_intro zoom
   */
  public updateCamera(
    dt: number,
    targetX: number,
    targetZ: number,
    bossX = 0,
    bossZ = -6,
  ): void {
    this.time += dt;

    // Portrait scale balances mobile framing while pulling chase cam ~22% closer with a lower, dramatic 3/4 pitch
    const portraitScale = this.isPortrait ? 1.24 : 1.0;
    const playHeightZoom = this.isPortrait ? 0.55 : 0.50;
    const playZZoom = this.isPortrait ? 0.62 : 0.61;
    const portraitLookBiasZ = this.isPortrait ? CAMERA_PORTRAIT_LOOK_Z_BIAS * 0.72 : 0;

    if (this.mode === 'title') {
      const orbitAngle = this.time * 0.24;
      const orbitR = 13.4 * portraitScale;
      this.desiredPos.set(
        Math.sin(orbitAngle) * orbitR,
        (9.6 + Math.sin(this.time * 0.5) * 0.55) * portraitScale,
        Math.cos(orbitAngle) * orbitR,
      );
      this.desiredLook.set(0, 1.15, 0);
    } else if (this.mode === 'boss_intro') {
      this.desiredPos.set(
        bossX * 0.62,
        8.2 * portraitScale,
        bossZ + 9.4 * portraitScale,
      );
      this.desiredLook.set(bossX, 1.8, bossZ);
    } else if (this.mode === 'victory') {
      const orbitAngle = this.time * 0.55;
      const orbitR = 8.4 * portraitScale;
      this.desiredPos.set(
        targetX + Math.sin(orbitAngle) * orbitR,
        6.4 * portraitScale,
        targetZ + Math.cos(orbitAngle) * orbitR,
      );
      this.desiredLook.set(targetX, 1.2, targetZ);
    } else {
      // Active chase cam ('play') — pulled ~22% closer with dramatic 3/4 pitch for hero detail + cheering crowd
      const followFactor = this.isPortrait ? 0.74 : 0.82;
      const lookFactor = this.isPortrait ? 0.86 : 0.9;
      this.desiredPos.set(
        targetX * followFactor,
        CAMERA_BASE_HEIGHT * portraitScale * playHeightZoom,
        targetZ * followFactor + CAMERA_BASE_Z_OFFSET * portraitScale * playZZoom,
      );
      this.desiredLook.set(
        targetX * lookFactor,
        1.25,
        targetZ * lookFactor + portraitLookBiasZ,
      );
    }

    const lerpAlpha = 1 - Math.exp(-6.5 * dt);
    this.camera.position.lerp(this.desiredPos, lerpAlpha);
    this.currentLook.lerp(this.desiredLook, lerpAlpha);

    // Camera shake
    if (this.shakeIntensity > 0.002) {
      this.shakeOffset.set(
        (Math.random() - 0.5) * 2 * this.shakeIntensity,
        (Math.random() - 0.5) * 1.4 * this.shakeIntensity,
        (Math.random() - 0.5) * 2 * this.shakeIntensity,
      );
      this.camera.position.add(this.shakeOffset);
      this.shakeIntensity = Math.max(0, this.shakeIntensity - this.shakeDecay * dt);
    }

    this.camera.lookAt(this.currentLook);

    // Player-tracking directional shadow light keeps 1024x1024 shadow texels tight & crisp
    const shadowTrackX = THREE.MathUtils.clamp(targetX * 0.6, -10, 10);
    const shadowTrackZ = THREE.MathUtils.clamp(targetZ * 0.6, -10, 10);
    this.dirLight.target.position.set(shadowTrackX, 0, shadowTrackZ);
    this.dirLight.position.set(shadowTrackX + 11, 24, shadowTrackZ + 10);

    // Player-tracking overhead streetlamp pool (slightly above & behind hero for wet-asphalt contrast halo)
    this.heroPoolLight.target.position.set(targetX, 0.2, targetZ);
    this.heroPoolLight.position.set(targetX - 1.35, 7.2, targetZ - 1.75);

    // Subtle haunted sodium flicker
    this.sodiumRimLight.intensity = 1.12 + Math.sin(this.time * 7.3) * 0.07 + Math.sin(this.time * 19.1) * 0.03;
  }

  public render(): void {
    if (this.disposed) return;
    this.renderer.render(this.scene, this.camera);
  }

  public getDrawCalls(): number {
    return this.renderer.info.render.calls;
  }

  public getTriangles(): number {
    return this.renderer.info.render.triangles;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener('resize', this.onResizeBound);
    this.envRT.dispose();
    this.pmremGenerator.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
