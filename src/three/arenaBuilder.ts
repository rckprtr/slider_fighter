import * as THREE from 'three';
import {
  ARENA_LAMP_POSTS,
  ARENA_RADIUS,
  ARENA_VISUAL_RIM_RADIUS,
  buildArenaProps,
} from '../config';

/**
 * Builds the Ghost Town Haunted Midway circular arena using procedural CanvasTextures
 * and InstancedMesh batching so the entire environment costs ~13 draw calls.
 * Zero opaque foreground props block the south (+Z) portrait camera wedge.
 */
export class ArenaBuilder {
  public readonly group = new THREE.Group();

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private lampBulbInstanced: THREE.InstancedMesh | null = null;
  private lampConeInstanced: THREE.InstancedMesh | null = null;
  private neonSignMat: THREE.MeshStandardMaterial | null = null;

  private readonly lampBaseColors: THREE.Color[] = [];
  private readonly scratchColor = new THREE.Color();
  private time = 0;

  constructor(scene: THREE.Scene) {
    this.group.name = 'GhostTownMidwayArena';
    this.buildAsphaltFloor();
    this.buildRimCurb();
    this.buildPropsAndFencing();
    this.buildStreetLamps();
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
    for (let i = 0; i < 9000; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const v = 38 + Math.floor(rand() * 24);
      const sz = 1 + rand() * 2.2;
      cctx.fillStyle = `rgb(${v},${v + 8},${v + 20})`;
      cctx.fillRect(x, y, sz, sz);
    }

    // Moonlit wet sheen patches (reflective low-roughness #334155–#42546e without black blotches)
    for (let i = 0; i < 16; i++) {
      const px = (0.14 + rand() * 0.72) * size;
      const py = (0.14 + rand() * 0.72) * size;
      const rx = 36 + rand() * 78;
      const ry = 24 + rand() * 56;
      const rot = rand() * Math.PI;

      cctx.save();
      cctx.translate(px, py);
      cctx.rotate(rot);
      const cg = cctx.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx);
      cg.addColorStop(0, 'rgba(62, 82, 114, 0.34)');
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
      rg.addColorStop(0, 'rgba(26, 26, 26, 0.92)');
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
      const u = 0.5 + (lamp.x / (ARENA_VISUAL_RIM_RADIUS * 2.15));
      const v = 0.5 + (lamp.z / (ARENA_VISUAL_RIM_RADIUS * 2.15));
      const lx = u * size;
      const ly = v * size;
      const poolR = size * 0.17;
      const isWarm = i % 2 === 0;
      const lg = cctx.createRadialGradient(lx, ly, poolR * 0.08, lx, ly, poolR);
      if (isWarm) {
        lg.addColorStop(0, 'rgba(255, 162, 76, 0.24)');
        lg.addColorStop(0.55, 'rgba(255, 132, 48, 0.09)');
        lg.addColorStop(1, 'rgba(255, 132, 48, 0)');
      } else {
        lg.addColorStop(0, 'rgba(56, 224, 255, 0.2)');
        lg.addColorStop(0.55, 'rgba(56, 189, 248, 0.08)');
        lg.addColorStop(1, 'rgba(56, 189, 248, 0)');
      }
      cctx.fillStyle = lg;
      cctx.beginPath();
      cctx.arc(lx, ly, poolR, 0, Math.PI * 2);
      cctx.fill();
    }

    // Cracks radiating & branching across asphalt (subtle, no muddy black blotches)
    cctx.strokeStyle = 'rgba(12, 17, 26, 0.62)';
    cctx.lineWidth = 1.8;
    for (let i = 0; i < 24; i++) {
      let cx = (0.1 + rand() * 0.8) * size;
      let cy = (0.1 + rand() * 0.8) * size;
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
    cctx.lineWidth = 5;
    for (let i = 0; i < 14; i++) {
      const sx = (0.2 + rand() * 0.6) * size;
      const sy = (0.2 + rand() * 0.6) * size;
      const r = 60 + rand() * 140;
      const a0 = rand() * Math.PI * 2;
      cctx.beginPath();
      cctx.arc(sx, sy, r, a0, a0 + 0.45 + rand() * 0.5);
      cctx.stroke();
    }

    // Faded painted Haunted Midway arena markings
    const half = size * 0.5;
    cctx.save();
    cctx.translate(half, half);

    // Outer dashed orange/amber midway lane ring
    cctx.strokeStyle = 'rgba(255, 126, 46, 0.36)';
    cctx.lineWidth = 10;
    cctx.setLineDash([28, 18]);
    cctx.beginPath();
    cctx.arc(0, 0, size * 0.445, 0, Math.PI * 2);
    cctx.stroke();

    // Inner cyan-tinted weathered circle
    cctx.setLineDash([]);
    cctx.strokeStyle = 'rgba(56, 224, 255, 0.25)';
    cctx.lineWidth = 6;
    cctx.beginPath();
    cctx.arc(0, 0, size * 0.23, 0, Math.PI * 2);
    cctx.stroke();

    // Center crossed compass lines
    cctx.strokeStyle = 'rgba(226, 232, 240, 0.16)';
    cctx.lineWidth = 5;
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 4;
      cctx.beginPath();
      cctx.moveTo(Math.cos(a) * 56, Math.sin(a) * 56);
      cctx.lineTo(Math.cos(a) * 210, Math.sin(a) * 210);
      cctx.stroke();
    }

    // Gentle edge darkening near arena curb
    const edgeGrad = cctx.createRadialGradient(0, 0, size * 0.41, 0, 0, size * 0.5);
    edgeGrad.addColorStop(0, 'rgba(0,0,0,0)');
    edgeGrad.addColorStop(1, 'rgba(10,16,28,0.28)');
    cctx.fillStyle = edgeGrad;
    cctx.beginPath();
    cctx.arc(0, 0, size * 0.5, 0, Math.PI * 2);
    cctx.fill();
    cctx.restore();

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

    ctx.fillStyle = '#0e0a12';
    ctx.fillRect(0, 0, 512, 128);

    // Neon crimson border
    ctx.strokeStyle = '#f43f5e';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 496, 112);

    // Glowing MIDWAY text
    ctx.font = '900 72px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = '#ff6a1a';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#ffb36b';
    ctx.fillText('MIDWAY', 256, 68);

    const tex = this.trackTex(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildAsphaltFloor(): void {
    const { map, roughnessMap } = this.createAsphaltTextures();

    // Main circular playable wet-asphalt disc
    const floorGeo = this.trackGeo(new THREE.CircleGeometry(ARENA_VISUAL_RIM_RADIUS, 64));
    floorGeo.rotateX(-Math.PI / 2);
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

    // Seamless outer dark apron so perimeter fades into night fog
    const apronGeo = this.trackGeo(new THREE.RingGeometry(ARENA_VISUAL_RIM_RADIUS - 0.1, 64, 48));
    apronGeo.rotateX(-Math.PI / 2);
    const apronMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0b0d14,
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
    // Low glowing caution curb at ARENA_RADIUS..ARENA_VISUAL_RIM_RADIUS (never occludes south camera)
    const curbGeo = this.trackGeo(
      new THREE.TorusGeometry(ARENA_RADIUS + 0.35, 0.22, 10, 64),
    );
    curbGeo.rotateX(Math.PI / 2);
    const curbMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x2c303a,
        emissive: 0xff5a1f,
        emissiveIntensity: 0.24,
        roughness: 0.65,
        metalness: 0.35,
      }),
    );
    const curb = new THREE.Mesh(curbGeo, curbMat);
    curb.position.y = 0.06;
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

    // 1. Caution-striped Jersey Barriers (InstancedMesh: 1 draw call)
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

    // 2. Rusted Chain-Link Fence Posts & Panels around north/east/west arc (2 draw calls)
    const fenceSegments = 16;
    const fencePositions: Array<{ x: number; z: number; angle: number }> = [];
    for (let i = 0; i < fenceSegments; i++) {
      const angle = (i / fenceSegments) * Math.PI * 2;
      const r = ARENA_VISUAL_RIM_RADIUS + 1.55;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      // Keep south camera wedge completely clear
      if (z > 12.5) continue;
      fencePositions.push({ x, z, angle });
    }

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
      const panelGeo = this.trackGeo(new THREE.PlaneGeometry(4.2, 2.2));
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
        dummy.rotation.set(0, -fp.angle + Math.PI / 2, 0);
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

    // 5. Haunted Ghost Town / Carnival Booth Silhouettes (3 draw calls: bodies, roofs, neon sign)
    if (booths.length > 0) {
      const bodyGeo = this.trackGeo(new THREE.BoxGeometry(5.6, 4.2, 3.2));
      const bodyMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x2a2538,
          roughness: 0.84,
          metalness: 0.1,
        }),
      );
      const bodyInst = new THREE.InstancedMesh(bodyGeo, bodyMat, booths.length);

      const roofGeo = this.trackGeo(new THREE.ConeGeometry(4.2, 2.0, 4));
      roofGeo.rotateY(Math.PI / 4);
      const roofMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x3b1824,
          emissive: 0x260812,
          emissiveIntensity: 0.5,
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

      // Neon "MIDWAY" marquee sign mounted on the center north booth
      const centerBooth = booths[1] ?? booths[0];
      const signTex = this.createMidwaySignTexture();
      const signGeo = this.trackGeo(new THREE.PlaneGeometry(5.2, 1.3));
      this.neonSignMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          map: signTex,
          emissiveMap: signTex,
          emissive: new THREE.Color(0xff9b54),
          emissiveIntensity: 1.4,
          roughness: 0.4,
        }),
      );
      const signMesh = new THREE.Mesh(signGeo, this.neonSignMat);
      signMesh.position.set(centerBooth.x, 3.6, centerBooth.z + 1.72);
      signMesh.rotation.y = centerBooth.rotationY;
      this.group.add(signMesh);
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
   * Animates subtle sodium-vapor lamp & neon MIDWAY sign flicker.
   */
  public update(dt: number): void {
    this.time += dt;

    if (this.neonSignMat) {
      const flicker =
        Math.sin(this.time * 13.7) > 0.94 ? 0.55 : 1.35 + Math.sin(this.time * 3.2) * 0.15;
      this.neonSignMat.emissiveIntensity = flicker;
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
  }

  public dispose(): void {
    for (const geo of this.geometries) geo.dispose();
    for (const mat of this.materials) mat.dispose();
    for (const tex of this.textures) tex.dispose();
    this.group.removeFromParent();
  }
}
