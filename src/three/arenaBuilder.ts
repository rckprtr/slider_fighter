import * as THREE from 'three';
import {
  ARENA_CURB_WIDTH,
  ARENA_LAMP_POSTS,
  buildArenaProps,
  getArenaOutlinePoints,
  getArenaRadiusAtAngle,
} from '../config';

interface SpectatorData {
  x: number;
  z: number;
  yaw: number;
  angle: number;
  baseElev: number;
  rowIdx: number;
  heightScale: number;
  phase: number;
  speed: number;
  bounceAmp: number;
  leanAmp: number;
}

interface CrowdArmData {
  spectatorIdx: number;
  side: -1 | 1; // -1 left, +1 right
  phaseOffset: number;
  waveSpeed: number;
  waveAmp: number;
}

interface CrowdPhoneData {
  spectatorIdx: number;
  side: -1 | 1;
  flashPeriod: number;
  flashOffset: number;
}

const FLOOR_UV_SPAN = 50; // Uniform 1:1 world-to-UV span (covers +/-25m around plaza)

/**
 * Builds the non-circular Ghost Town Haunted Midway Plaza using procedural CanvasTextures
 * and InstancedMesh batching, plus an animated cheering crowd behind the barricades
 * (<= 4 draw calls for the entire crowd). Zero opaque foreground props block the south (+Z)
 * portrait camera wedge.
 */
export class ArenaBuilder {
  public readonly group = new THREE.Group();

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private lampBulbInstanced: THREE.InstancedMesh | null = null;
  private lampConeInstanced: THREE.InstancedMesh | null = null;
  private neonSignMat: THREE.MeshStandardMaterial | null = null;
  private midwayGlowMat: THREE.MeshBasicMaterial | null = null;

  // Animated cheering crowd (4 InstancedMesh draw calls total)
  private crowdTorsoInst: THREE.InstancedMesh | null = null;
  private crowdHeadInst: THREE.InstancedMesh | null = null;
  private crowdArmInst: THREE.InstancedMesh | null = null;
  private crowdPhoneInst: THREE.InstancedMesh | null = null;
  private readonly spectators: SpectatorData[] = [];
  private readonly crowdArms: CrowdArmData[] = [];
  private readonly crowdPhones: CrowdPhoneData[] = [];
  private readonly crowdDummy = new THREE.Object3D();

  private readonly lampBaseColors: THREE.Color[] = [];
  private readonly scratchColor = new THREE.Color();
  private time = 0;

  constructor(scene: THREE.Scene) {
    this.group.name = 'GhostTownMidwayArena';
    this.buildAsphaltFloor();
    this.buildRimCurb();
    this.buildPropsAndFencing();
    this.buildStreetLamps();
    this.buildCheeringCrowd();
    scene.add(this.group);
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

  private createAsphaltTextures(): {
    map: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
  } {
    const size = 1024;
    const colorCanvas = document.createElement('canvas');
    colorCanvas.width = size;
    colorCanvas.height = size;
    const cctx = colorCanvas.getContext('2d')!;

    const roughCanvas = document.createElement('canvas');
    roughCanvas.width = size;
    roughCanvas.height = size;
    const rctx = roughCanvas.getContext('2d')!;

    const worldToCanvasX = (wx: number) => (0.5 + wx / FLOOR_UV_SPAN) * size;
    const worldToCanvasY = (wz: number) => (0.5 + wz / FLOOR_UV_SPAN) * size;

    // Base moonlit wet slate-asphalt (#283347–#334155 sheen, zero muddy black blotches)
    cctx.fillStyle = '#283347';
    cctx.fillRect(0, 0, size, size);

    // Base roughness (damp satin asphalt ~0.72 -> 184)
    rctx.fillStyle = 'rgb(184, 184, 184)';
    rctx.fillRect(0, 0, size, size);

    // Deterministic pseudo-random helper
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // Asphalt aggregate grain in cool slate tones
    for (let i = 0; i < 9500; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const v = 38 + Math.floor(rand() * 24);
      const sz = 1 + rand() * 2.2;
      cctx.fillStyle = `rgb(${v},${v + 8},${v + 20})`;
      cctx.fillRect(x, y, sz, sz);
    }

    // Moonlit wet sheen patches (reflective low-roughness puddles without muddy black blotches)
    for (let i = 0; i < 18; i++) {
      const px = (0.12 + rand() * 0.76) * size;
      const py = (0.18 + rand() * 0.64) * size;
      const rx = 34 + rand() * 76;
      const ry = 22 + rand() * 52;
      const rot = rand() * Math.PI;

      cctx.save();
      cctx.translate(px, py);
      cctx.rotate(rot);
      const cg = cctx.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx);
      cg.addColorStop(0, 'rgba(66, 88, 122, 0.34)');
      cg.addColorStop(0.65, 'rgba(51, 65, 85, 0.18)');
      cg.addColorStop(1, 'rgba(51, 65, 85, 0)');
      cctx.fillStyle = cg;
      cctx.scale(1, ry / rx);
      cctx.beginPath();
      cctx.arc(0, 0, rx, 0, Math.PI * 2);
      cctx.fill();
      cctx.restore();

      rctx.save();
      rctx.translate(px, py);
      rctx.rotate(rot);
      const rg = rctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
      rg.addColorStop(0, 'rgba(24, 24, 24, 0.92)');
      rg.addColorStop(0.68, 'rgba(54, 54, 54, 0.72)');
      rg.addColorStop(1, 'rgba(184, 184, 184, 0)');
      rctx.fillStyle = rg;
      rctx.scale(1, ry / rx);
      rctx.beginPath();
      rctx.arc(0, 0, rx, 0, Math.PI * 2);
      rctx.fill();
      rctx.restore();
    }

    // Soft sodium-vapor & neon-cyan perimeter light pools baked onto wet asphalt
    for (let i = 0; i < ARENA_LAMP_POSTS.length; i++) {
      const lamp = ARENA_LAMP_POSTS[i];
      const lx = worldToCanvasX(lamp.x * 0.92);
      const ly = worldToCanvasY(lamp.z * 0.92);
      const poolR = size * 0.16;
      const isWarm = i % 2 === 0;
      const lg = cctx.createRadialGradient(lx, ly, poolR * 0.08, lx, ly, poolR);
      if (isWarm) {
        lg.addColorStop(0, 'rgba(255, 162, 76, 0.25)');
        lg.addColorStop(0.55, 'rgba(255, 132, 48, 0.09)');
        lg.addColorStop(1, 'rgba(255, 132, 48, 0)');
      } else {
        lg.addColorStop(0, 'rgba(56, 224, 255, 0.20)');
        lg.addColorStop(0.55, 'rgba(56, 189, 248, 0.08)');
        lg.addColorStop(1, 'rgba(56, 189, 248, 0)');
      }
      cctx.fillStyle = lg;
      cctx.beginPath();
      cctx.arc(lx, ly, poolR, 0, Math.PI * 2);
      cctx.fill();
    }

    // Subtle spooky "MIDWAY" purple/magenta + warm amber bounce glow on the far north wet asphalt
    {
      const nx = worldToCanvasX(0);
      const ny = worldToCanvasY(-15.2);
      const glowR = size * 0.24;
      const mg = cctx.createRadialGradient(nx, ny, glowR * 0.06, nx, ny, glowR);
      mg.addColorStop(0, 'rgba(217, 70, 239, 0.22)');
      mg.addColorStop(0.38, 'rgba(168, 85, 247, 0.14)');
      mg.addColorStop(0.72, 'rgba(255, 118, 42, 0.07)');
      mg.addColorStop(1, 'rgba(168, 85, 247, 0)');
      cctx.fillStyle = mg;
      cctx.beginPath();
      cctx.arc(nx, ny, glowR, 0, Math.PI * 2);
      cctx.fill();
    }

    // Authentic Haunted Midway street markings (NO giant circle in the middle!)
    cctx.save();

    // 1. Weathered east-west midway boulevard double-dashed amber centerline
    cctx.strokeStyle = 'rgba(235, 158, 56, 0.24)';
    cctx.lineWidth = 4;
    cctx.setLineDash([24, 22]);
    for (const zOff of [-0.35, 0.35]) {
      cctx.beginPath();
      cctx.moveTo(worldToCanvasX(-15.5), worldToCanvasY(zOff));
      cctx.lineTo(worldToCanvasX(15.5), worldToCanvasY(zOff));
      cctx.stroke();
    }

    // 2. Subtle north-south cross-alley dashed lane lines
    cctx.strokeStyle = 'rgba(210, 222, 240, 0.14)';
    cctx.lineWidth = 3.5;
    cctx.setLineDash([18, 26]);
    cctx.beginPath();
    cctx.moveTo(worldToCanvasX(0), worldToCanvasY(-11.5));
    cctx.lineTo(worldToCanvasX(0), worldToCanvasY(11.5));
    cctx.stroke();

    // 3. Weathered crosswalk zebra stripes at east & west midway plaza entries
    cctx.setLineDash([]);
    cctx.fillStyle = 'rgba(218, 226, 238, 0.16)';
    for (const xBase of [-14.2, 11.4]) {
      for (let s = -4; s <= 4; s++) {
        const sx = worldToCanvasX(xBase);
        const sy = worldToCanvasY(s * 1.45 - 0.32);
        const sw = (2.8 / FLOOR_UV_SPAN) * size;
        const sh = (0.64 / FLOOR_UV_SPAN) * size;
        cctx.fillRect(sx, sy, sw, sh);
      }
    }

    // 4. Faded crosswalk stripes at north midway entrance
    for (let s = -3; s <= 3; s++) {
      const sx = worldToCanvasX(s * 1.55 - 0.32);
      const sy = worldToCanvasY(-11.2);
      const sw = (0.64 / FLOOR_UV_SPAN) * size;
      const sh = (2.4 / FLOOR_UV_SPAN) * size;
      cctx.fillRect(sx, sy, sw, sh);
    }

    // 5. Non-circular dashed amber hazard lane hugging the real plaza contour
    const innerLinePts = getArenaOutlinePoints(96, 1.05);
    cctx.strokeStyle = 'rgba(255, 134, 52, 0.30)';
    cctx.lineWidth = 6;
    cctx.setLineDash([22, 16]);
    cctx.beginPath();
    innerLinePts.forEach((pt, idx) => {
      const cx = worldToCanvasX(pt.x);
      const cy = worldToCanvasY(pt.z);
      if (idx === 0) cctx.moveTo(cx, cy);
      else cctx.lineTo(cx, cy);
    });
    cctx.closePath();
    cctx.stroke();
    cctx.setLineDash([]);
    cctx.restore();

    // Asphalt cracks radiating & branching across the street plaza
    cctx.strokeStyle = 'rgba(12, 17, 26, 0.62)';
    cctx.lineWidth = 1.8;
    for (let i = 0; i < 28; i++) {
      let cx = (0.1 + rand() * 0.8) * size;
      let cy = (0.15 + rand() * 0.7) * size;
      let ang = rand() * Math.PI * 2;
      cctx.beginPath();
      cctx.moveTo(cx, cy);
      const segs = 5 + Math.floor(rand() * 7);
      for (let s = 0; s < segs; s++) {
        ang += (rand() - 0.5) * 0.85;
        const len = 14 + rand() * 28;
        cx += Math.cos(ang) * len;
        cy += Math.sin(ang) * len;
        cctx.lineTo(cx, cy);
      }
      cctx.stroke();
    }

    // Subtle curved knee-slide / tire skid streaks
    cctx.strokeStyle = 'rgba(15, 21, 32, 0.36)';
    cctx.lineWidth = 4.5;
    for (let i = 0; i < 16; i++) {
      const sx = (0.18 + rand() * 0.64) * size;
      const sy = (0.22 + rand() * 0.56) * size;
      const r = 55 + rand() * 130;
      const a0 = rand() * Math.PI * 2;
      cctx.beginPath();
      cctx.arc(sx, sy, r, a0, a0 + 0.45 + rand() * 0.5);
      cctx.stroke();
    }

    const map = this.trackTex(new THREE.CanvasTexture(colorCanvas));
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;

    const roughnessMap = this.trackTex(new THREE.CanvasTexture(roughCanvas));
    roughnessMap.anisotropy = 4;

    return { map, roughnessMap };
  }

  private createHazardTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#242730';
    ctx.fillRect(0, 0, 256, 64);

    // Caution diagonal stripes along top band
    ctx.fillStyle = '#e59a1a';
    for (let x = -64; x < 320; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 20, 0);
      ctx.lineTo(x + 6, 26);
      ctx.lineTo(x - 14, 26);
      ctx.closePath();
      ctx.fill();
    }

    // Grime streaks
    ctx.fillStyle = 'rgba(8, 10, 14, 0.38)';
    for (let i = 0; i < 24; i++) {
      ctx.fillRect(i * 11, 24, 5, 40);
    }

    const tex = this.trackTex(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  private createChainLinkTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 128, 128);

    ctx.strokeStyle = 'rgba(138, 118, 104, 0.72)';
    ctx.lineWidth = 3;
    const step = 16;
    for (let i = -128; i < 256; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 128, 128);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(i + 128, 0);
      ctx.lineTo(i, 128);
      ctx.stroke();
    }

    const tex = this.trackTex(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 1.5);
    return tex;
  }

  private createMidwaySignTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;

    // Deep haunted violet-black backing with subtle magenta-amber center wash
    const bg = ctx.createRadialGradient(256, 64, 16, 256, 64, 260);
    bg.addColorStop(0, '#2a1036');
    bg.addColorStop(0.65, '#170a22');
    bg.addColorStop(1, '#0b0712');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 128);

    // Outer spooky purple-magenta neon tube border + inner crimson trim
    ctx.save();
    ctx.shadowColor = '#d946ef';
    ctx.shadowBlur = 16;
    ctx.strokeStyle = '#c026d3';
    ctx.lineWidth = 7;
    ctx.strokeRect(7, 7, 498, 114);
    ctx.shadowColor = '#f43f5e';
    ctx.shadowBlur = 10;
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(14, 14, 484, 100);
    ctx.restore();

    // Glowing MIDWAY text (warm amber core + magenta-orange haunt aura)
    ctx.font = '900 72px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = '#d946ef';
    ctx.shadowBlur = 24;
    ctx.fillStyle = '#ff9d52';
    ctx.fillText('MIDWAY', 256, 68);
    ctx.shadowColor = '#ff6a1a';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#ffd099';
    ctx.fillText('MIDWAY', 256, 68);

    const tex = this.trackTex(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createMidwayBackdropGlowTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 128);

    // Soft spooky purple/magenta atmospheric halo with warm amber-crimson core
    ctx.save();
    ctx.translate(128, 68);
    ctx.scale(1.65, 0.88);
    const grad = ctx.createRadialGradient(0, 0, 6, 0, 0, 74);
    grad.addColorStop(0, 'rgba(255, 136, 56, 0.55)');
    grad.addColorStop(0.28, 'rgba(217, 70, 239, 0.52)');
    grad.addColorStop(0.62, 'rgba(139, 92, 246, 0.24)');
    grad.addColorStop(1, 'rgba(109, 40, 217, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, 74, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const tex = this.trackTex(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildAsphaltFloor(): void {
    const { map, roughnessMap } = this.createAsphaltTextures();

    // Non-circular Haunted Midway Plaza ShapeGeometry matching getArenaOutlinePoints()
    const outline = getArenaOutlinePoints(96, -ARENA_CURB_WIDTH);
    const shape = new THREE.Shape();
    for (let i = 0; i < outline.length; i++) {
      const pt = outline[i];
      // Negate Z because rotateX(-PI/2) maps (x, y, 0) -> (x, 0, -y)
      if (i === 0) shape.moveTo(pt.x, -pt.z);
      else shape.lineTo(pt.x, -pt.z);
    }
    shape.closePath();

    const floorGeo = this.trackGeo(new THREE.ShapeGeometry(shape, 1));
    floorGeo.rotateX(-Math.PI / 2);

    // Normalize UVs cleanly into [0, 1] matching worldToCanvasX/Y (flipY=true -> v = 0.5 - z/span)
    const posAttr = floorGeo.attributes.position;
    const uvAttr = floorGeo.attributes.uv;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);
      uvAttr.setXY(i, 0.5 + vx / FLOOR_UV_SPAN, 0.5 - vz / FLOOR_UV_SPAN);
    }
    uvAttr.needsUpdate = true;
    floorGeo.computeVertexNormals();

    const floorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map,
        roughnessMap,
        roughness: 0.92,
        metalness: 0.22,
      }),
    );
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.receiveShadow = true;
    floorMesh.position.y = 0;
    this.group.add(floorMesh);

    // Seamless outer dark ground apron (square plane under the non-circular plaza, fades into night fog)
    const apronGeo = this.trackGeo(new THREE.PlaneGeometry(140, 140));
    apronGeo.rotateX(-Math.PI / 2);
    const apronMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0b0e16,
        roughness: 0.94,
        metalness: 0.05,
      }),
    );
    const apronMesh = new THREE.Mesh(apronGeo, apronMat);
    apronMesh.position.y = -0.04;
    apronMesh.receiveShadow = true;
    this.group.add(apronMesh);
  }

  private buildRimCurb(): void {
    // Low beveled non-circular concrete/hazard curb hugging the exact plaza contour
    const curbOutline = getArenaOutlinePoints(96, -0.35);
    const curvePts = curbOutline.map((pt) => new THREE.Vector3(pt.x, 0.08, pt.z));
    const curve = new THREE.CatmullRomCurve3(curvePts, true, 'catmullrom', 0.25);

    const curbGeo = this.trackGeo(new THREE.TubeGeometry(curve, 128, 0.24, 8, true));
    curbGeo.scale(1, 0.55, 1);

    const curbMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x313643,
        emissive: 0xff5a1f,
        emissiveIntensity: 0.22,
        roughness: 0.68,
        metalness: 0.3,
      }),
    );
    const curb = new THREE.Mesh(curbGeo, curbMat);
    curb.receiveShadow = true;
    this.group.add(curb);
  }

  private buildPropsAndFencing(): void {
    const props = buildArenaProps();
    const dummy = new THREE.Object3D();

    const barriers = props.filter((p) => p.kind === 'barrier');
    const hayBales = props.filter((p) => p.kind === 'hay_bale');
    const oilDrums = props.filter((p) => p.kind === 'oil_drum');
    const booths = props.filter((p) => p.kind === 'booth');

    // 1. Caution-striped Jersey Barriers along non-circular perimeter (InstancedMesh: 1 draw call)
    if (barriers.length > 0) {
      const hazardTex = this.createHazardTexture();
      const barrierGeo = this.trackGeo(new THREE.BoxGeometry(2.8, 0.95, 0.55));
      const barrierMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          map: hazardTex,
          roughness: 0.8,
          metalness: 0.12,
        }),
      );
      const barrierInst = new THREE.InstancedMesh(barrierGeo, barrierMat, barriers.length);
      barrierInst.receiveShadow = true;
      barriers.forEach((p, idx) => {
        dummy.position.set(p.x, 0.475, p.z);
        dummy.rotation.set(0, p.rotationY, 0);
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        barrierInst.setMatrixAt(idx, dummy.matrix);
      });
      barrierInst.instanceMatrix.needsUpdate = true;
      this.group.add(barrierInst);
    }

    // 2. Rusted Chain-Link Fence Posts & Panels along non-circular north/east/west contour (2 draw calls)
    const southClipZ = getArenaRadiusAtAngle(Math.PI / 2) * 0.78;
    const fenceOutline = getArenaOutlinePoints(26, -(ARENA_CURB_WIDTH + 1.55));
    const fencePositions = fenceOutline.filter((pt) => pt.z <= southClipZ);

    if (fencePositions.length > 0) {
      const postGeo = this.trackGeo(new THREE.CylinderGeometry(0.07, 0.08, 2.5, 6));
      const postMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x4b423c,
          roughness: 0.78,
          metalness: 0.6,
        }),
      );
      const postInst = new THREE.InstancedMesh(postGeo, postMat, fencePositions.length);
      fencePositions.forEach((fp, idx) => {
        dummy.position.set(fp.x, 1.25, fp.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        postInst.setMatrixAt(idx, dummy.matrix);
      });
      postInst.instanceMatrix.needsUpdate = true;
      this.group.add(postInst);

      const chainTex = this.createChainLinkTexture();
      const panelGeo = this.trackGeo(new THREE.PlaneGeometry(4.4, 2.2));
      const panelMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          map: chainTex,
          transparent: true,
          alphaTest: 0.2,
          side: THREE.DoubleSide,
          roughness: 0.7,
          metalness: 0.5,
        }),
      );
      const panelInst = new THREE.InstancedMesh(panelGeo, panelMat, fencePositions.length);
      fencePositions.forEach((fp, idx) => {
        dummy.position.set(fp.x, 1.15, fp.z);
        dummy.rotation.set(0, Math.atan2(fp.nx, fp.nz), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        panelInst.setMatrixAt(idx, dummy.matrix);
      });
      panelInst.instanceMatrix.needsUpdate = true;
      this.group.add(panelInst);
    }

    // 3. Hay Bales (InstancedMesh: 1 draw call)
    if (hayBales.length > 0) {
      const hayGeo = this.trackGeo(new THREE.BoxGeometry(1.5, 0.85, 0.95));
      const hayMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x8b6e3c,
          roughness: 0.95,
          metalness: 0.02,
        }),
      );
      const hayInst = new THREE.InstancedMesh(hayGeo, hayMat, hayBales.length);
      hayInst.receiveShadow = true;
      hayBales.forEach((p, idx) => {
        dummy.position.set(p.x, 0.425 * p.scale, p.z);
        dummy.rotation.set(0, p.rotationY, 0);
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        hayInst.setMatrixAt(idx, dummy.matrix);
      });
      hayInst.instanceMatrix.needsUpdate = true;
      this.group.add(hayInst);
    }

    // 4. Rusted Oil Drums (InstancedMesh: 1 draw call)
    if (oilDrums.length > 0) {
      const drumGeo = this.trackGeo(new THREE.CylinderGeometry(0.42, 0.42, 1.15, 10));
      const drumMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x5c3426,
          roughness: 0.65,
          metalness: 0.55,
        }),
      );
      const drumInst = new THREE.InstancedMesh(drumGeo, drumMat, oilDrums.length);
      drumInst.receiveShadow = true;
      oilDrums.forEach((p, idx) => {
        dummy.position.set(p.x, 0.575 * p.scale, p.z);
        dummy.rotation.set(0, p.rotationY, 0);
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        drumInst.setMatrixAt(idx, dummy.matrix);
      });
      drumInst.instanceMatrix.needsUpdate = true;
      this.group.add(drumInst);
    }

    // 5. Haunted Ghost Town / Carnival Booth Silhouettes (4 draw calls: bodies, roofs, neon sign, backdrop glow)
    if (booths.length > 0) {
      const bodyGeo = this.trackGeo(new THREE.BoxGeometry(5.6, 4.2, 3.2));
      const bodyMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x2a223a,
          emissive: 0x260c3c,
          emissiveIntensity: 0.55,
          roughness: 0.84,
          metalness: 0.1,
        }),
      );
      const bodyInst = new THREE.InstancedMesh(bodyGeo, bodyMat, booths.length);

      const roofGeo = this.trackGeo(new THREE.ConeGeometry(4.2, 2.0, 4));
      roofGeo.rotateY(Math.PI / 4);
      const roofMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x42182d,
          emissive: 0x3b0c28,
          emissiveIntensity: 0.72,
          roughness: 0.82,
          metalness: 0.1,
        }),
      );
      const roofInst = new THREE.InstancedMesh(roofGeo, roofMat, booths.length);

      booths.forEach((b, idx) => {
        dummy.position.set(b.x, 2.1, b.z);
        dummy.rotation.set(0, b.rotationY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        bodyInst.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(b.x, 5.15, b.z);
        dummy.rotation.set(0, b.rotationY, 0);
        dummy.updateMatrix();
        roofInst.setMatrixAt(idx, dummy.matrix);
      });

      bodyInst.instanceMatrix.needsUpdate = true;
      roofInst.instanceMatrix.needsUpdate = true;
      this.group.add(bodyInst);
      this.group.add(roofInst);

      // Neon "MIDWAY" marquee sign mounted flush on the center north booth
      const centerBooth = booths[1] ?? booths[0];
      const signTex = this.createMidwaySignTexture();
      const signGeo = this.trackGeo(new THREE.PlaneGeometry(5.4, 1.35));
      this.neonSignMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          map: signTex,
          emissiveMap: signTex,
          emissive: new THREE.Color(0xe879f9),
          emissiveIntensity: 1.5,
          roughness: 0.38,
        }),
      );
      const signMesh = new THREE.Mesh(signGeo, this.neonSignMat);
      const fx = Math.sin(centerBooth.rotationY);
      const fz = Math.cos(centerBooth.rotationY);
      signMesh.position.set(centerBooth.x + fx * 1.72, 3.65, centerBooth.z + fz * 1.72);
      signMesh.rotation.y = centerBooth.rotationY;
      this.group.add(signMesh);

      // Subtle spooky purple/magenta + warm amber atmospheric backdrop halo behind north crowd
      const glowTex = this.createMidwayBackdropGlowTexture();
      const glowGeo = this.trackGeo(new THREE.PlaneGeometry(24, 9.5));
      this.midwayGlowMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          map: glowTex,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        }),
      );
      const glowMesh = new THREE.Mesh(glowGeo, this.midwayGlowMat);
      glowMesh.position.set(centerBooth.x + fx * 1.5, 4.1, centerBooth.z + fz * 1.5);
      glowMesh.rotation.y = centerBooth.rotationY;
      this.group.add(glowMesh);
    }
  }

  private buildStreetLamps(): void {
    const lamps = ARENA_LAMP_POSTS;
    const dummy = new THREE.Object3D();

    // Slim dark metal poles (1 draw call)
    const poleGeo = this.trackGeo(new THREE.CylinderGeometry(0.08, 0.13, 5.8, 7));
    const poleMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x262933,
        roughness: 0.55,
        metalness: 0.72,
      }),
    );
    const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, lamps.length);

    // Glowing sodium-vapor & neon cyan lamp heads (1 draw call)
    const bulbGeo = this.trackGeo(new THREE.BoxGeometry(0.65, 0.24, 0.42));
    const bulbMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
      }),
    );
    this.lampBulbInstanced = new THREE.InstancedMesh(bulbGeo, bulbMat, lamps.length);

    // Soft translucent volumetric light cones (1 draw call)
    const coneGeo = this.trackGeo(new THREE.ConeGeometry(2.8, 5.4, 12, 1, true));
    const coneMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffa04a,
        transparent: true,
        opacity: 0.055,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    this.lampConeInstanced = new THREE.InstancedMesh(coneGeo, coneMat, lamps.length);

    lamps.forEach((lamp, idx) => {
      const inwardX = -Math.cos(lamp.angle) * 0.65;
      const inwardZ = -Math.sin(lamp.angle) * 0.65;

      // Pole
      dummy.position.set(lamp.x, 2.9, lamp.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleInst.setMatrixAt(idx, dummy.matrix);

      // Bulb overhanging slightly toward arena
      dummy.position.set(lamp.x + inwardX, 5.75, lamp.z + inwardZ);
      dummy.rotation.set(0, -lamp.angle, 0);
      dummy.updateMatrix();
      this.lampBulbInstanced!.setMatrixAt(idx, dummy.matrix);

      const baseColor = new THREE.Color(lamp.color);
      this.lampBaseColors.push(baseColor);
      this.lampBulbInstanced!.setColorAt(idx, baseColor);

      // Soft light cone
      dummy.position.set(lamp.x + inwardX, 3.0, lamp.z + inwardZ);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      this.lampConeInstanced!.setMatrixAt(idx, dummy.matrix);
      this.lampConeInstanced!.setColorAt(idx, baseColor);
    });

    poleInst.instanceMatrix.needsUpdate = true;
    this.lampBulbInstanced.instanceMatrix.needsUpdate = true;
    if (this.lampBulbInstanced.instanceColor) {
      this.lampBulbInstanced.instanceColor.needsUpdate = true;
    }
    this.lampConeInstanced.instanceMatrix.needsUpdate = true;
    if (this.lampConeInstanced.instanceColor) {
      this.lampConeInstanced.instanceColor.needsUpdate = true;
    }

    this.group.add(poleInst);
    this.group.add(this.lampBulbInstanced);
    this.group.add(this.lampConeInstanced);
  }

  /**
   * Builds ~275–295 animated haunt-guest spectators packed in 4 staggered/tiered rows
   * behind the jersey barriers & fences around the non-circular Haunted Midway Plaza
   * using the exact same 4 InstancedMesh batches (0 extra draw calls):
   * 1) Torsos/jackets (per-instance varied autumn/haunt-night streetwear colors)
   * 2) Heads/hair/beanies
   * 3) Raised cheering arms
   * 4) Glowing smartphone screens & frequent camera-flash twinkles
   */
  private buildCheeringCrowd(): void {
    let seed = 4209;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const southRadius = getArenaRadiusAtAngle(Math.PI / 2);

    // 4 staggered & tiered rows (front row leaning against barriers; rows 2–4 elevated like sidewalks & bleachers)
    const rows = [
      {
        segments: 124,
        inset: -(ARENA_CURB_WIDTH + 0.92),
        skipProb: 0.06,
        baseElev: 0.0,
        heightBoost: 0.0,
        southClipZ: southRadius * 0.72,
      },
      {
        segments: 128,
        inset: -(ARENA_CURB_WIDTH + 1.84),
        skipProb: 0.07,
        baseElev: 0.22,
        heightBoost: 0.04,
        southClipZ: southRadius * 0.69,
      },
      {
        segments: 128,
        inset: -(ARENA_CURB_WIDTH + 2.8),
        skipProb: 0.1,
        baseElev: 0.48,
        heightBoost: 0.07,
        southClipZ: southRadius * 0.62,
      },
      {
        segments: 120,
        inset: -(ARENA_CURB_WIDTH + 3.76),
        skipProb: 0.15,
        baseElev: 0.78,
        heightBoost: 0.1,
        southClipZ: southRadius * 0.56,
      },
    ];

    const jacketPalette = [
      0x39445a, // faded denim
      0x7c243a, // burgundy haunt hoodie
      0x2f4d43, // dark pine jacket
      0x5e4330, // leather brown
      0x343846, // charcoal bomber
      0x9a4c22, // autumn burnt orange
      0x5a346e, // nocturnal plum
      0x2c4e64, // slate teal
      0x7b6532, // weathered ochre
      0x464c5c, // graphite
      0x8b2848, // crimson flannel
      0x3f2d59, // haunted violet
      0x4f3d33, // espresso work jacket
      0x6d3b2c, // rust corduroy
    ];

    const headPalette = [
      0xc9a38b,
      0xa87e65,
      0xdfc0aa,
      0x865d48,
      0xb99178,
      0x4f4352, // dark beanie
      0x3b4452, // navy cap
      0x6e2a38, // burgundy beanie
      0x543866, // purple haunt beanie
      0x8c4d24, // autumn knit cap
    ];

    const torsoColors: number[] = [];
    const headColors: number[] = [];
    const armColors: number[] = [];

    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
      const row = rows[rIdx];
      const outline = getArenaOutlinePoints(row.segments, row.inset);

      for (let i = 0; i < outline.length; i++) {
        const pt = outline[i];
        // Keep the south-center foreground low/clear so 390x844 mobile portrait never has heads obstructing play
        if (pt.z > row.southClipZ) continue;
        // Slight organic gaps between friend groups
        if (rand() < row.skipProb) continue;

        // Alternate half-step tangent stagger across rows so back-row fans peek between front-row shoulders
        const staggerTangent = (rIdx % 2 === 1 ? 0.34 : -0.12) + (rand() - 0.5) * 0.44;
        const jitterNormal = (rand() - 0.5) * 0.34;
        // Tangent vector perpendicular to inward normal
        const tx = -pt.nz;
        const tz = pt.nx;

        const sx = pt.x + tx * staggerTangent + pt.nx * jitterNormal;
        const sz = pt.z + tz * staggerTangent + pt.nz * jitterNormal;
        const yaw = Math.atan2(pt.nx, pt.nz) + (rand() - 0.5) * 0.42;
        const heightScale = 0.86 + rand() * 0.25 + row.heightBoost;

        const specIdx = this.spectators.length;
        this.spectators.push({
          x: sx,
          z: sz,
          yaw,
          angle: pt.angle,
          baseElev: row.baseElev,
          rowIdx: rIdx,
          heightScale,
          phase: rand() * Math.PI * 2,
          speed: 5.4 + rand() * 4.2,
          bounceAmp: 0.09 + rand() * 0.13,
          leanAmp: 0.08 + rand() * 0.09,
        });

        const jacketHex = jacketPalette[Math.floor(rand() * jacketPalette.length)];
        const headHex = headPalette[Math.floor(rand() * headPalette.length)];
        torsoColors.push(jacketHex);
        headColors.push(headHex);

        // Give each spectator 1 or 2 raised cheering arms (~88% raise at least one, many both!)
        const armRoll = rand();
        const hasLeft = armRoll < 0.82;
        const hasRight = armRoll > 0.18;
        if (hasLeft) {
          this.crowdArms.push({
            spectatorIdx: specIdx,
            side: -1,
            phaseOffset: rand() * Math.PI * 2,
            waveSpeed: 6.8 + rand() * 4.4,
            waveAmp: 0.34 + rand() * 0.28,
          });
          armColors.push(jacketHex);
        }
        if (hasRight) {
          this.crowdArms.push({
            spectatorIdx: specIdx,
            side: 1,
            phaseOffset: rand() * Math.PI * 2,
            waveSpeed: 6.8 + rand() * 4.4,
            waveAmp: 0.34 + rand() * 0.28,
          });
          armColors.push(jacketHex);
        }

        // ~30% of spectators hold up glowing smartphones filming & snapping flashes of the slides
        if (rand() < 0.3) {
          this.crowdPhones.push({
            spectatorIdx: specIdx,
            side: rand() < 0.5 ? -1 : 1,
            flashPeriod: 1.8 + rand() * 3.8,
            flashOffset: rand() * 5.0,
          });
        }
      }
    }

    if (this.spectators.length === 0) return;

    // 1. Crowd Torsos / Jackets (1 draw call)
    const torsoGeo = this.trackGeo(new THREE.CylinderGeometry(0.23, 0.28, 1.02, 7));
    const torsoMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.86,
        metalness: 0.06,
      }),
    );
    this.crowdTorsoInst = new THREE.InstancedMesh(torsoGeo, torsoMat, this.spectators.length);
    for (let i = 0; i < this.spectators.length; i++) {
      this.scratchColor.setHex(torsoColors[i]);
      this.crowdTorsoInst.setColorAt(i, this.scratchColor);
    }
    if (this.crowdTorsoInst.instanceColor) {
      this.crowdTorsoInst.instanceColor.needsUpdate = true;
    }
    this.group.add(this.crowdTorsoInst);

    // 2. Crowd Heads / Hair (1 draw call)
    const headGeo = this.trackGeo(new THREE.SphereGeometry(0.19, 7, 6));
    const headMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.78,
        metalness: 0.04,
      }),
    );
    this.crowdHeadInst = new THREE.InstancedMesh(headGeo, headMat, this.spectators.length);
    for (let i = 0; i < this.spectators.length; i++) {
      this.scratchColor.setHex(headColors[i]);
      this.crowdHeadInst.setColorAt(i, this.scratchColor);
    }
    if (this.crowdHeadInst.instanceColor) {
      this.crowdHeadInst.instanceColor.needsUpdate = true;
    }
    this.group.add(this.crowdHeadInst);

    // 3. Raised Cheering Arms (1 draw call)
    if (this.crowdArms.length > 0) {
      const armGeo = this.trackGeo(new THREE.CylinderGeometry(0.052, 0.064, 0.62, 5));
      armGeo.translate(0, 0.31, 0); // Pivot at shoulder so rotation waves naturally
      const armMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.86,
          metalness: 0.06,
        }),
      );
      this.crowdArmInst = new THREE.InstancedMesh(armGeo, armMat, this.crowdArms.length);
      for (let i = 0; i < this.crowdArms.length; i++) {
        this.scratchColor.setHex(armColors[i]);
        this.crowdArmInst.setColorAt(i, this.scratchColor);
      }
      if (this.crowdArmInst.instanceColor) {
        this.crowdArmInst.instanceColor.needsUpdate = true;
      }
      this.group.add(this.crowdArmInst);
    }

    // 4. Glowing Smartphone Screens & Occasional Camera Flashbulbs (1 draw call)
    if (this.crowdPhones.length > 0) {
      const phoneGeo = this.trackGeo(new THREE.PlaneGeometry(0.15, 0.24));
      const phoneMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          side: THREE.DoubleSide,
        }),
      );
      this.crowdPhoneInst = new THREE.InstancedMesh(phoneGeo, phoneMat, this.crowdPhones.length);
      this.group.add(this.crowdPhoneInst);
    }

    // Populate initial transforms
    this.updateCheeringCrowd();
  }

  public getSpectatorCount(): number {
    return this.spectators.length;
  }

  private updateCheeringCrowd(): void {
    if (!this.crowdTorsoInst || !this.crowdHeadInst) return;

    const d = this.crowdDummy;
    const t = this.time;

    // Update torsos & heads
    for (let i = 0; i < this.spectators.length; i++) {
      const s = this.spectators[i];
      const hypeWave = 0.85 + 0.35 * Math.sin(t * 1.45 + s.angle * 2.5);
      const bounce = Math.abs(Math.sin(t * s.speed + s.phase)) * s.bounceAmp * hypeWave;
      const lean = Math.sin(t * (s.speed * 0.55) + s.phase) * s.leanAmp;
      const forwardLean = (s.rowIdx === 0 ? 0.18 : 0.11) + lean * 0.72;

      // Torso (tiered elevation per row so back rows peek cleanly over front rows)
      d.position.set(s.x, s.baseElev + 0.88 * s.heightScale + bounce, s.z);
      d.rotation.set(forwardLean, s.yaw, lean);
      d.scale.set(1, s.heightScale, 1);
      d.updateMatrix();
      this.crowdTorsoInst.setMatrixAt(i, d.matrix);

      // Head
      d.position.set(s.x, s.baseElev + 1.56 * s.heightScale + bounce * 1.12, s.z);
      d.rotation.set(forwardLean * 0.65, s.yaw, lean * 0.85);
      d.scale.setScalar(s.heightScale);
      d.updateMatrix();
      this.crowdHeadInst.setMatrixAt(i, d.matrix);
    }
    this.crowdTorsoInst.instanceMatrix.needsUpdate = true;
    this.crowdHeadInst.instanceMatrix.needsUpdate = true;

    // Update raised cheering arms
    if (this.crowdArmInst) {
      for (let i = 0; i < this.crowdArms.length; i++) {
        const a = this.crowdArms[i];
        const s = this.spectators[a.spectatorIdx];
        const hypeWave = 0.85 + 0.35 * Math.sin(t * 1.45 + s.angle * 2.5);
        const bounce = Math.abs(Math.sin(t * s.speed + s.phase)) * s.bounceAmp * hypeWave;
        const wave = Math.sin(t * a.waveSpeed + a.phaseOffset) * a.waveAmp * hypeWave;

        const shoulderSide = a.side * 0.28;
        const cosY = Math.cos(s.yaw);
        const sinY = Math.sin(s.yaw);
        const ax = s.x + cosY * shoulderSide;
        const az = s.z - sinY * shoulderSide;

        d.position.set(ax, s.baseElev + 1.32 * s.heightScale + bounce * 1.18, az);
        d.rotation.set(0.32 + Math.abs(wave) * 0.42, s.yaw, -a.side * (0.26 + wave));
        d.scale.setScalar(s.heightScale);
        d.updateMatrix();
        this.crowdArmInst.setMatrixAt(i, d.matrix);
      }
      this.crowdArmInst.instanceMatrix.needsUpdate = true;
    }

    // Update glowing smartphones & frequent camera-flash twinkles
    if (this.crowdPhoneInst) {
      for (let i = 0; i < this.crowdPhones.length; i++) {
        const p = this.crowdPhones[i];
        const s = this.spectators[p.spectatorIdx];
        const hypeWave = 0.85 + 0.35 * Math.sin(t * 1.45 + s.angle * 2.5);
        const bounce = Math.abs(Math.sin(t * s.speed + s.phase)) * s.bounceAmp * hypeWave;

        const cosY = Math.cos(s.yaw);
        const sinY = Math.sin(s.yaw);
        const sideOff = p.side * 0.32;
        const fwdOff = 0.22;

        const px = s.x + cosY * sideOff + sinY * fwdOff;
        const pz = s.z - sinY * sideOff + cosY * fwdOff;

        // Crisp bright white flashbulb twinkle (~100ms burst rippling across the crowd)
        const cycle = (t + p.flashOffset) % p.flashPeriod;
        const isFlashing = cycle < 0.1;
        const scale = isFlashing ? 2.35 : 1.05;

        d.position.set(px, s.baseElev + 1.88 * s.heightScale + bounce * 1.18, pz);
        d.rotation.set(-0.14, s.yaw, Math.sin(t * 2.6 + p.flashOffset) * 0.1);
        d.scale.setScalar(scale);
        d.updateMatrix();
        this.crowdPhoneInst.setMatrixAt(i, d.matrix);

        if (isFlashing) {
          this.scratchColor.setHex(0xffffff);
        } else if (i % 5 === 0) {
          // Warm amber phone screen glow
          this.scratchColor.setRGB(0.96, 0.72, 0.48);
        } else if (i % 7 === 0) {
          // Soft haunted magenta phone screen glow
          this.scratchColor.setRGB(0.86, 0.56, 0.96);
        } else {
          // Cool-cyan / ice-blue phone screen glow
          this.scratchColor.setRGB(0.45, 0.8, 0.98);
        }
        this.crowdPhoneInst.setColorAt(i, this.scratchColor);
      }
      this.crowdPhoneInst.instanceMatrix.needsUpdate = true;
      if (this.crowdPhoneInst.instanceColor) {
        this.crowdPhoneInst.instanceColor.needsUpdate = true;
      }
    }
  }

  /**
   * Animates subtle sodium-vapor lamp & neon MIDWAY sign flicker and cheering crowd motion.
   */
  public update(dt: number): void {
    this.time += dt;

    if (this.neonSignMat) {
      const flicker =
        Math.sin(this.time * 13.7) > 0.94 ? 0.62 : 1.45 + Math.sin(this.time * 3.2) * 0.18;
      this.neonSignMat.emissiveIntensity = flicker;
    }

    if (this.midwayGlowMat) {
      this.midwayGlowMat.opacity = 0.38 + Math.sin(this.time * 2.1) * 0.06;
    }

    if (this.lampBulbInstanced && this.lampBaseColors.length > 0) {
      for (let i = 0; i < this.lampBaseColors.length; i++) {
        const pulse =
          0.86 +
          0.14 * Math.sin(this.time * (3.1 + i * 0.7) + i * 1.9) *
            (Math.sin(this.time * 23 + i * 5) > 0.96 ? 0.45 : 1.0);
        this.scratchColor.copy(this.lampBaseColors[i]).multiplyScalar(pulse);
        this.lampBulbInstanced.setColorAt(i, this.scratchColor);
      }
      if (this.lampBulbInstanced.instanceColor) {
        this.lampBulbInstanced.instanceColor.needsUpdate = true;
      }
    }

    this.updateCheeringCrowd();
  }

  public dispose(): void {
    for (const geo of this.geometries) geo.dispose();
    for (const mat of this.materials) mat.dispose();
    for (const tex of this.textures) tex.dispose();
    this.group.removeFromParent();
  }
}
