import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type {
  BossVisualState,
  EnemyKind,
  EnemyVisualState,
  MiniBossVisualState,
} from '../types';
import { applyFresnelRim } from './rimShader';

export type SpookyFaceVariant = 'midway' | 'headliner' | 'brigade';

interface EnemyStyle {
  bodyColor: number;
  headTint: number;
  padColor: number;
  headgearColor: number;
  accentColor: number;
  bodyScale: [number, number, number];
  headScale: number;
  padScale: [number, number, number];
  headgearKind: 'hood' | 'lapel' | 'beret' | 'bandana' | 'collar' | 'cap';
  hunch: number;
  runFreq: number;
}

const ENEMY_STYLES: Record<EnemyKind, EnemyStyle> = {
  // Rookie Midway Slider: matte charcoal hoodie, stark white skull-stripe face, crouched stalking run
  crawler: {
    bodyColor: 0x323946,
    headTint: 0xf1f5f9,
    padColor: 0x94a3b8,
    headgearColor: 0x222731,
    accentColor: 0xa3e635,
    bodyScale: [0.64, 0.72, 0.44],
    headScale: 0.44,
    padScale: [0.9, 0.9, 0.85],
    headgearKind: 'hood',
    hunch: 0.38,
    runFreq: 9.5,
  },
  // Midway Jester Slider: dark plum/crimson-lapel gothic blazer, white diamond-eye jester makeup, lean fast sprint
  sprinter: {
    bodyColor: 0x5c1d38,
    headTint: 0xfff1f2,
    padColor: 0xcbd5e1,
    headgearColor: 0xe11d48,
    accentColor: 0xff3b6b,
    bodyScale: [0.56, 0.78, 0.38],
    headScale: 0.42,
    padScale: [0.85, 0.85, 0.8],
    headgearKind: 'lapel',
    hunch: 0.42,
    runFreq: 16,
  },
  // Heavy Enforcer Slider: broad dark tactical coat + dark beret, bold bone-jaw face paint, heavy boots & pads
  brute: {
    bodyColor: 0x353b47,
    headTint: 0xe7e5e4,
    padColor: 0x64748b,
    headgearColor: 0x181b22,
    accentColor: 0xffb703,
    bodyScale: [1.02, 1.06, 0.7],
    headScale: 0.54,
    padScale: [1.45, 1.35, 1.25],
    headgearKind: 'beret',
    hunch: 0.16,
    runFreq: 7,
  },
  // DB Rival Slider: black tee/vest, white corpsepaint, dark tousled hair, oversized pale knee pads, low slide crouch
  rival_slider: {
    bodyColor: 0x242834,
    headTint: 0xf8fafc,
    padColor: 0xf1f5f9,
    headgearColor: 0x3b1f5e,
    accentColor: 0xc084fc,
    bodyScale: [0.68, 0.76, 0.46],
    headScale: 0.46,
    padScale: [1.42, 1.32, 1.2],
    headgearKind: 'bandana',
    hunch: 0.26,
    runFreq: 13,
  },
  // Pyro Showman Slider: dark violet/black spooky showman jacket, white harlequin makeup, glowing ember hands
  pyro_jester: {
    bodyColor: 0x451e63,
    headTint: 0xfef9c3,
    padColor: 0x475569,
    headgearColor: 0x7c2d12,
    accentColor: 0xff6a1a,
    bodyScale: [0.66, 0.8, 0.44],
    headScale: 0.47,
    padScale: [1.05, 1.0, 0.95],
    headgearKind: 'collar',
    hunch: 0.14,
    runFreq: 11,
  },
  // Shock-Rock Warden Slider: dark leather coat, cracked white mask makeup, glowing cyan spark gauntlets
  taser_warden: {
    bodyColor: 0x22364d,
    headTint: 0xe2e8f0,
    padColor: 0x475569,
    headgearColor: 0x111827,
    accentColor: 0x22d3ee,
    bodyScale: [0.88, 0.96, 0.58],
    headScale: 0.5,
    padScale: [1.28, 1.22, 1.15],
    headgearKind: 'cap',
    hunch: 0.12,
    runFreq: 8.5,
  },
};

/**
 * Safely merges multiple BufferGeometries into one single-draw-call BufferGeometry,
 * normalizing index state and disposing intermediate parts.
 */
function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = parts.map((raw) => {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    if (!g.getAttribute('normal')) {
      g.computeVertexNormals();
    }
    if (!g.getAttribute('uv')) {
      const count = g.getAttribute('position').count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    raw.dispose();
    return g;
  });

  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  if (!merged) {
    throw new Error('Failed to merge spooky slider geometry parts');
  }
  return merged;
}

/**
 * Remaps all UVs of a geometry into a rectangular sub-region of a texture
 * (used so merged spiky hair tufts sample the dark hair corner of the face texture).
 */
function remapUvRegion(
  geo: THREE.BufferGeometry,
  uMin: number,
  uMax: number,
  vMin: number,
  vMax: number,
): THREE.BufferGeometry {
  const uv = geo.getAttribute('uv');
  if (uv) {
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i);
      const v = uv.getY(i);
      uv.setXY(i, uMin + u * (uMax - uMin), vMin + v * (vMax - vMin));
    }
    uv.needsUpdate = true;
  }
  return geo;
}

/**
 * Creates a crisp high-contrast procedural CanvasTexture for spooky Haunt Slider faces:
 * stark chalk-white corpsepaint base, bold black diamond jester eyes, sunken unblinking
 * sockets, gothic mouth/chin markings, and textured dark messy hair across scalp & nape.
 * Designed for SphereGeometry rotated by -PI/2 around Y so u=0.5, v=0.5 faces +Z.
 */
export function createSpookySliderFaceTexture(
  variant: SpookyFaceVariant = 'midway',
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Jet-black / charcoal messy rock hair covering back, sides, and crown
  ctx.fillStyle = '#11131a';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle dark slate hair-strand streaks for organic rock hair texture
  ctx.strokeStyle = '#1e2330';
  ctx.lineWidth = 3;
  for (let x = 6; x < 256; x += 11) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + ((x % 22) - 11) * 0.45, 256);
    ctx.stroke();
  }

  // Stark chalk-white spooky slider face oval centered at (128, 134)
  const faceGrad = ctx.createRadialGradient(128, 126, 14, 128, 134, 72);
  faceGrad.addColorStop(0, '#ffffff');
  faceGrad.addColorStop(0.68, '#eef2f6');
  faceGrad.addColorStop(0.92, '#cbd5e1');
  faceGrad.addColorStop(1, '#1a1d26');
  ctx.fillStyle = faceGrad;
  ctx.beginPath();
  ctx.ellipse(128, 136, 56, 68, 0, 0, Math.PI * 2);
  ctx.fill();

  // Jagged widow's-peak rock hairline dipping onto forehead
  ctx.fillStyle = '#11131a';
  ctx.beginPath();
  ctx.moveTo(68, 72);
  ctx.lineTo(94, 88);
  ctx.lineTo(108, 74);
  ctx.lineTo(128, 96);
  ctx.lineTo(148, 74);
  ctx.lineTo(162, 88);
  ctx.lineTo(188, 72);
  ctx.lineTo(188, 52);
  ctx.lineTo(68, 52);
  ctx.closePath();
  ctx.fill();

  if (variant === 'headliner') {
    // Dramatic demonic/jester bat-wing black eye flares sweeping to temples
    ctx.fillStyle = '#07080c';
    for (const side of [-1, 1]) {
      const cx = 128 + side * 24;
      ctx.beginPath();
      ctx.moveTo(cx - side * 14, 118);
      ctx.lineTo(cx, 90);
      ctx.lineTo(cx + side * 24, 108);
      ctx.lineTo(cx + side * 16, 128);
      ctx.lineTo(cx + side * 2, 156);
      ctx.lineTo(cx - side * 12, 132);
      ctx.closePath();
      ctx.fill();

      // Creepy piercing pale pinpoint iris inside dark void socket
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(cx, 120, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#07080c';
    }

    // Hollow skeletal nose cavity
    ctx.fillStyle = '#07080c';
    ctx.beginPath();
    ctx.moveTo(128, 132);
    ctx.lineTo(121, 152);
    ctx.lineTo(128, 148);
    ctx.lineTo(135, 152);
    ctx.closePath();
    ctx.fill();

    // Sinister cheek-to-cheek stitched gothic grin + bold chin spike
    ctx.strokeStyle = '#07080c';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(92, 162);
    ctx.quadraticCurveTo(128, 184, 164, 162);
    ctx.stroke();

    ctx.lineWidth = 3;
    for (let sx = 98; sx <= 158; sx += 10) {
      ctx.beginPath();
      ctx.moveTo(sx, 162);
      ctx.lineTo(sx, 179);
      ctx.stroke();
    }

    // Dark gothic chin wedge
    ctx.fillStyle = '#07080c';
    ctx.beginPath();
    ctx.moveTo(118, 184);
    ctx.lineTo(138, 184);
    ctx.lineTo(128, 206);
    ctx.closePath();
    ctx.fill();
  } else if (variant === 'brigade') {
    // Crisp Decayed Brigade slider makeup: bold black mask-band eyes + cyan war-paint cheek slash
    ctx.fillStyle = '#090a0f';
    for (const side of [-1, 1]) {
      const cx = 128 + side * 23;
      ctx.beginPath();
      ctx.moveTo(cx - side * 12, 120);
      ctx.lineTo(cx, 101);
      ctx.lineTo(cx + side * 15, 118);
      ctx.lineTo(cx, 144);
      ctx.closePath();
      ctx.fill();

      // Bright cyan eye gleam so allies read unmistakably friendly
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath();
      ctx.arc(cx, 120, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#090a0f';
    }

    // Signature cyan Brigade war-paint slashes across cheeks
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(86, 148);
    ctx.lineTo(110, 156);
    ctx.moveTo(170, 148);
    ctx.lineTo(146, 156);
    ctx.stroke();

    // Dark gothic nose + resolute stitched mouth
    ctx.fillStyle = '#090a0f';
    ctx.beginPath();
    ctx.moveTo(128, 134);
    ctx.lineTo(123, 148);
    ctx.lineTo(133, 148);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#090a0f';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(106, 168);
    ctx.lineTo(150, 168);
    ctx.stroke();
  } else {
    // 'midway' variant: Midway of Misery / KISS diamond jester eyes + gothic mouth/chin lines
    ctx.fillStyle = '#07080c';
    for (const side of [-1, 1]) {
      const cx = 128 + side * 23;
      // Tall sharp black diamond jester eye
      ctx.beginPath();
      ctx.moveTo(cx, 95);
      ctx.lineTo(cx + 15, 121);
      ctx.lineTo(cx, 150);
      ctx.lineTo(cx - 15, 121);
      ctx.closePath();
      ctx.fill();

      // Sunken unblinking hollow eye center with eerie glint
      ctx.fillStyle = '#dbeafe';
      ctx.beginPath();
      ctx.arc(cx, 121, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#07080c';
    }

    // Dark gothic nose shadow
    ctx.fillStyle = '#090a0f';
    ctx.beginPath();
    ctx.moveTo(128, 134);
    ctx.lineTo(122, 150);
    ctx.lineTo(134, 150);
    ctx.closePath();
    ctx.fill();

    // Creepy gothic smirk with vertical lip/chin lines
    ctx.strokeStyle = '#07080c';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(98, 166);
    ctx.quadraticCurveTo(128, 179, 158, 166);
    ctx.stroke();

    // Vertical chin / mouth lines
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(128, 170);
    ctx.lineTo(128, 198);
    ctx.moveTo(114, 166);
    ctx.lineTo(114, 178);
    ctx.moveTo(142, 166);
    ctx.lineTo(142, 178);
    ctx.stroke();
  }

  // Pure dark hair swatch in bottom-left UV corner (u: 0..0.12, v: 0..0.12) for merged hair tufts
  ctx.fillStyle = '#12151e';
  ctx.fillRect(0, 224, 32, 32);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Creates a procedural gothic blazer / distressed tactical slider jacket texture.
 * - 'regular' uses a neutral light-slate fabric base so InstancedMesh instanceColor tints each archetype cleanly.
 * - 'headliner' uses a deep tailored obsidian trenchcoat with crimson-silver lapels and silver clasps.
 */
function createGothicOutfitTexture(variant: 'regular' | 'headliner'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  if (variant === 'headliner') {
    // Deep tailored obsidian trenchcoat
    ctx.fillStyle = '#171922';
    ctx.fillRect(0, 0, 256, 256);

    // Subtle vertical pinstripe weave
    ctx.fillStyle = '#222634';
    for (let x = 0; x < 256; x += 12) {
      ctx.fillRect(x, 0, 2, 256);
    }

    // Center dark gothic vest & shirt opening
    ctx.fillStyle = '#0c0d12';
    ctx.beginPath();
    ctx.moveTo(92, 0);
    ctx.lineTo(164, 0);
    ctx.lineTo(146, 178);
    ctx.lineTo(110, 178);
    ctx.closePath();
    ctx.fill();

    // Sharp crimson-piped gothic lapels
    ctx.fillStyle = '#252938';
    ctx.strokeStyle = '#be123c';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(92, 0);
    ctx.lineTo(66, 36);
    ctx.lineTo(110, 162);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(164, 0);
    ctx.lineTo(190, 36);
    ctx.lineTo(146, 162);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Silver rockstar rib-clasp buttons & distressed belt
    ctx.fillStyle = '#cbd5e1';
    for (let y = 42; y <= 142; y += 26) {
      ctx.fillRect(118, y, 20, 6);
    }
    ctx.fillStyle = '#0b0c10';
    ctx.fillRect(0, 178, 256, 22);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(112, 181, 32, 16);
  } else {
    // Neutral light-mid fabric base (multiplied cleanly by per-archetype instanceColor)
    ctx.fillStyle = '#c4cbd6';
    ctx.fillRect(0, 0, 256, 256);

    // Distressed grunge jacket seams
    ctx.fillStyle = '#9aa4b4';
    ctx.fillRect(0, 0, 256, 28);
    ctx.fillRect(0, 198, 256, 58);

    // Dark V-neck gothic blazer / tactical vest front panel
    ctx.fillStyle = '#2d3340';
    ctx.beginPath();
    ctx.moveTo(96, 14);
    ctx.lineTo(160, 14);
    ctx.lineTo(144, 176);
    ctx.lineTo(112, 176);
    ctx.closePath();
    ctx.fill();

    // Crisp blazer lapels / collar lines
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(92, 14);
    ctx.lineTo(114, 168);
    ctx.moveTo(164, 14);
    ctx.lineTo(142, 168);
    ctx.stroke();

    // Tactical chest straps / silver zipper accents
    ctx.fillStyle = '#d8dee9';
    for (let y = 52; y <= 144; y += 30) {
      ctx.fillRect(116, y, 24, 6);
    }

    // Dark belt & silver buckle
    ctx.fillStyle = '#1b1f29';
    ctx.fillRect(0, 184, 256, 18);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(116, 187, 24, 12);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a sculpted rounded human head (oval cranium, rotated so u=0.5 faces +Z)
 * merged with spiky/messy dark rock hair tufts mapped to the dark hair UV swatch.
 * Renders in 1 single draw call.
 */
export function createSpookyHeadGeometry(hairScale = 1.0): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Oval human head (not a cube!)
  const cranium = new THREE.SphereGeometry(0.5, 14, 12);
  cranium.rotateY(-Math.PI / 2); // u=0.5 faces +Z
  cranium.scale(0.86, 1.04, 0.92);
  parts.push(cranium);

  // Messy/spiky dark rock hair tufts swept across crown, temples, and nape
  const tuftSpecs: Array<{
    pos: [number, number, number];
    rot: [number, number, number];
    r: number;
    h: number;
  }> = [
    { pos: [0, 0.48, -0.04], rot: [-0.35, 0, 0], r: 0.24, h: 0.44 },
    { pos: [-0.22, 0.42, 0.02], rot: [-0.2, 0, 0.55], r: 0.19, h: 0.38 },
    { pos: [0.22, 0.42, 0.02], rot: [-0.2, 0, -0.55], r: 0.19, h: 0.38 },
    { pos: [-0.34, 0.24, -0.1], rot: [-0.45, 0, 0.92], r: 0.17, h: 0.36 },
    { pos: [0.34, 0.24, -0.1], rot: [-0.45, 0, -0.92], r: 0.17, h: 0.36 },
    { pos: [0, 0.28, -0.34], rot: [-1.15, 0, 0], r: 0.25, h: 0.46 },
    { pos: [-0.18, 0.14, -0.36], rot: [-1.25, -0.3, 0.4], r: 0.18, h: 0.36 },
    { pos: [0.18, 0.14, -0.36], rot: [-1.25, 0.3, -0.4], r: 0.18, h: 0.36 },
  ];

  for (const t of tuftSpecs) {
    const tuft = new THREE.ConeGeometry(t.r * hairScale, t.h * hairScale, 5);
    remapUvRegion(tuft, 0.01, 0.1, 0.01, 0.1);
    tuft.rotateX(t.rot[0]);
    tuft.rotateY(t.rot[1]);
    tuft.rotateZ(t.rot[2]);
    tuft.translate(t.pos[0], t.pos[1], t.pos[2]);
    parts.push(tuft);
  }

  return mergeParts(parts);
}

/**
 * Builds a tapered athletic slider torso (broad shoulders tapering to narrow waist,
 * rounded shoulder caps, and upturned gothic blazer/hoodie collar). 1 draw call.
 */
export function createSculptedTorsoGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Tapered athletic torso cylinder (broad chest -> trim waist)
  const chest = new THREE.CylinderGeometry(0.46, 0.33, 0.94, 10, 1);
  chest.rotateY(Math.PI); // align seam to -Z back, front of texture to +Z
  chest.scale(1.06, 1.0, 0.68);
  parts.push(chest);

  // Rounded left & right shoulder caps so silhouette is organic
  const shoulderL = new THREE.SphereGeometry(0.24, 8, 6);
  shoulderL.scale(0.95, 0.85, 0.92);
  shoulderL.translate(-0.44, 0.34, 0);
  parts.push(shoulderL);

  const shoulderR = new THREE.SphereGeometry(0.24, 8, 6);
  shoulderR.scale(0.95, 0.85, 0.92);
  shoulderR.translate(0.44, 0.34, 0);
  parts.push(shoulderR);

  // Upturned gothic jacket/hoodie collar around neck
  const collar = new THREE.CylinderGeometry(0.28, 0.34, 0.16, 10, 1);
  collar.scale(1.02, 1.0, 0.88);
  collar.translate(0, 0.48, -0.02);
  parts.push(collar);

  return mergeParts(parts);
}

/**
 * Smooth rounded athletic limb (CapsuleGeometry — zero flat boxy edges).
 */
export function createSculptedLimbGeometry(radius = 0.095, length = 0.46): THREE.BufferGeometry {
  return new THREE.CapsuleGeometry(radius, length, 4, 8);
}

/**
 * Builds a tailored gothic trenchcoat / showman blazer torso for Mini-Boss & Round Boss
 * (broad athletic shoulders, flared coat-tails, upturned Dracula collar). 1 draw call.
 */
function createHeadlinerCoatGeometry(scale = 1.0): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Broad upper chest tapering to athletic waist
  const upper = new THREE.CylinderGeometry(0.56 * scale, 0.38 * scale, 0.96 * scale, 12, 1);
  upper.rotateY(Math.PI);
  upper.scale(1.12, 1.0, 0.7);
  upper.translate(0, 0.24 * scale, 0);
  parts.push(upper);

  // Flared gothic trenchcoat skirt / coat-tails
  const coatTail = new THREE.CylinderGeometry(0.39 * scale, 0.62 * scale, 0.66 * scale, 12, 1);
  coatTail.rotateY(Math.PI);
  coatTail.scale(1.08, 1.0, 0.74);
  coatTail.translate(0, -0.48 * scale, -0.02 * scale);
  parts.push(coatTail);

  // Sculpted broad coat shoulders
  const shL = new THREE.SphereGeometry(0.28 * scale, 8, 6);
  shL.scale(1.05, 0.82, 0.95);
  shL.translate(-0.58 * scale, 0.56 * scale, 0);
  parts.push(shL);

  const shR = new THREE.SphereGeometry(0.28 * scale, 8, 6);
  shR.scale(1.05, 0.82, 0.95);
  shR.translate(0.58 * scale, 0.56 * scale, 0);
  parts.push(shR);

  // High upturned gothic collar framing the painted face
  const collar = new THREE.CylinderGeometry(0.42 * scale, 0.32 * scale, 0.28 * scale, 12, 1, true);
  collar.scale(1.04, 1.0, 0.92);
  collar.translate(0, 0.78 * scale, -0.06 * scale);
  parts.push(collar);

  return mergeParts(parts);
}

/**
 * Builds an articulated leg with a chunky sculpted UHMW / Titanium slider knee pad
 * merged directly onto the front of the knee. 1 draw call per leg.
 */
function createSliderLegWithKneePadGeometry(
  legRadius: number,
  legLength: number,
  padScale: number,
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const leg = new THREE.CapsuleGeometry(legRadius, legLength, 5, 8);
  leg.translate(0, -legLength * 0.5, 0);
  parts.push(leg);

  // Oversized rounded slider knee pad mounted at mid-leg front (+Z)
  const kneePad = new THREE.SphereGeometry(legRadius * 1.45 * padScale, 8, 6);
  kneePad.scale(1.1, 1.25, 0.78);
  kneePad.translate(0, -legLength * 0.45, legRadius * 0.95);
  parts.push(kneePad);

  // Heavy slider boot toe
  const boot = new THREE.CapsuleGeometry(legRadius * 1.05, legRadius * 1.1, 4, 8);
  boot.rotateX(Math.PI / 2);
  boot.translate(0, -legLength - legRadius * 0.4, legRadius * 0.55);
  parts.push(boot);

  return mergeParts(parts);
}

/**
 * Builds an articulated arm with a chunky gloved clacker gauntlet at the wrist. 1 draw call.
 */
function createSliderArmWithGauntletGeometry(
  armRadius: number,
  armLength: number,
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const arm = new THREE.CapsuleGeometry(armRadius, armLength, 5, 8);
  arm.translate(0, -armLength * 0.5, 0);
  parts.push(arm);

  // Chunky gloved clacker cuff + hand guard
  const gauntlet = new THREE.CylinderGeometry(armRadius * 1.28, armRadius * 1.12, armLength * 0.34, 8);
  gauntlet.translate(0, -armLength * 0.88, 0);
  parts.push(gauntlet);

  return mergeParts(parts);
}

/**
 * Builds a sleek Haunt Slider Spark-Rake / Hooked Clacker-Scythe weapon for the Round Boss.
 * 1 draw call.
 */
function createBossSparkScytheGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Long dark iron shaft
  const shaft = new THREE.CylinderGeometry(0.06, 0.075, 2.25, 8);
  shaft.translate(0, 0, 0.2);
  parts.push(shaft);

  // Curved scythe/hook blade segments
  const blade1 = new THREE.CylinderGeometry(0.04, 0.09, 0.95, 6);
  blade1.scale(0.45, 1.0, 1.8);
  blade1.rotateX(1.15);
  blade1.translate(0, -1.05, 0.65);
  parts.push(blade1);

  const bladeTip = new THREE.ConeGeometry(0.11, 0.72, 5);
  bladeTip.scale(0.42, 1.0, 1.6);
  bladeTip.rotateX(1.75);
  bladeTip.translate(0, -1.18, 1.24);
  parts.push(bladeTip);

  // Secondary spark-claw tine
  const tine = new THREE.ConeGeometry(0.07, 0.48, 5);
  tine.rotateX(1.25);
  tine.translate(0, -0.78, 0.72);
  parts.push(tine);

  return mergeParts(parts);
}

const MAX_ENEMY_INSTANCES = 18;

/**
 * Renders all 6 regular spooky Haunt Slider enemy archetypes via shared InstancedMeshes
 * (6 draw calls total for up to 18 enemies), plus bespoke articulated Spooky Headliner
 * rigs for the Rival Crew Captain Mini-Boss and Round Bosses.
 */
export class EnemyRenderer {
  // Instanced regular enemy pools (6 draw calls total for up to 18 enemies)
  private readonly bodyInst: THREE.InstancedMesh;
  private readonly headInst: THREE.InstancedMesh;
  private readonly limbInst: THREE.InstancedMesh;
  private readonly gearInst: THREE.InstancedMesh;
  private readonly accentInst: THREE.InstancedMesh;
  private readonly telegraphInst: THREE.InstancedMesh;

  // Bespoke Mini-Boss rig (Spooky Headliner Rival Captain)
  private readonly miniBossRoot = new THREE.Group();
  private readonly miniBossRig = new THREE.Group();
  private readonly miniBossBodyMat: THREE.MeshStandardMaterial;
  private readonly miniBossArmL: THREE.Group;
  private readonly miniBossArmR: THREE.Group;
  private readonly miniBossLegL: THREE.Mesh;
  private readonly miniBossLegR: THREE.Mesh;
  private readonly miniBossDizzyHalo: THREE.Group;
  private readonly miniBossTelegraph: THREE.Mesh;

  // Bespoke Round Boss rig (Towering Spooky Headliner Slider)
  private readonly bossRoot = new THREE.Group();
  private readonly bossRig = new THREE.Group();
  private readonly bossBodyMat: THREE.MeshStandardMaterial;
  private readonly bossAccentMat: THREE.MeshStandardMaterial;
  private readonly bossArmL: THREE.Group;
  private readonly bossArmR: THREE.Group;
  private readonly bossLegL: THREE.Mesh;
  private readonly bossLegR: THREE.Mesh;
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
    // --- 1. INSTANCED REGULAR SPOOKY SLIDER ENEMIES ---
    const outfitTex = this.trackTex(createGothicOutfitTexture('regular'));
    const midwayFaceTex = this.trackTex(createSpookySliderFaceTexture('midway'));

    const torsoGeo = this.trackGeo(createSculptedTorsoGeometry());
    const headGeo = this.trackGeo(createSpookyHeadGeometry(1.0));
    const limbGeo = this.trackGeo(createSculptedLimbGeometry(0.095, 0.46));
    const gearGeo = this.trackGeo(new THREE.SphereGeometry(0.16, 8, 6));
    gearGeo.scale(1.12, 0.92, 0.78);
    const accentGeo = this.trackGeo(new THREE.SphereGeometry(0.135, 8, 6));
    const teleGeo = this.trackGeo(new THREE.RingGeometry(0.62, 1.0, 24));
    teleGeo.rotateX(-Math.PI / 2);

    const bodyMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: outfitTex,
        color: 0xffffff,
        roughness: 0.72,
        metalness: 0.18,
      }),
    );
    applyFresnelRim(bodyMat, { color: 0xa5b4fc, strength: 0.48, power: 2.7 });

    const headMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: midwayFaceTex,
        emissiveMap: midwayFaceTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.24,
        color: 0xffffff,
        roughness: 0.52,
        metalness: 0.06,
      }),
    );
    applyFresnelRim(headMat, { color: 0xcbd5e1, strength: 0.34, power: 3.0 });

    const limbMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1a1e28,
        roughness: 0.82,
        metalness: 0.1,
      }),
    );
    applyFresnelRim(limbMat, { color: 0x94a3b8, strength: 0.32, power: 3.0 });

    const gearMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.36,
        metalness: 0.28,
      }),
    );
    applyFresnelRim(gearMat, { color: 0xe2e8f0, strength: 0.28, power: 2.8 });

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

    this.bodyInst = new THREE.InstancedMesh(torsoGeo, bodyMat, MAX_ENEMY_INSTANCES);
    this.bodyInst.castShadow = true;
    this.bodyInst.frustumCulled = false;

    this.headInst = new THREE.InstancedMesh(headGeo, headMat, MAX_ENEMY_INSTANCES);
    this.headInst.frustumCulled = false;

    this.limbInst = new THREE.InstancedMesh(limbGeo, limbMat, MAX_ENEMY_INSTANCES * 4);
    this.limbInst.frustumCulled = false;

    // 3 gear pieces per enemy: 2 chunky slider knee pads + 1 archetype headwear/collar
    this.gearInst = new THREE.InstancedMesh(gearGeo, gearMat, MAX_ENEMY_INSTANCES * 3);
    this.gearInst.frustumCulled = false;

    // 2 glowing hand/gauntlet/ember clacker accents per enemy
    this.accentInst = new THREE.InstancedMesh(accentGeo, accentMat, MAX_ENEMY_INSTANCES * 2);
    this.accentInst.frustumCulled = false;

    this.telegraphInst = new THREE.InstancedMesh(teleGeo, teleMat, MAX_ENEMY_INSTANCES);
    this.telegraphInst.frustumCulled = false;

    this.hideAllEnemies();
    scene.add(
      this.bodyInst,
      this.headInst,
      this.limbInst,
      this.gearInst,
      this.accentInst,
      this.telegraphInst,
    );

    // --- 2. MINI-BOSS (SPOOKY HEADLINER RIVAL CAPTAIN) ---
    const headlinerCoatTex = this.trackTex(createGothicOutfitTexture('headliner'));
    const headlinerFaceTex = this.trackTex(createSpookySliderFaceTexture('headliner'));

    this.miniBossBodyMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: headlinerCoatTex,
        color: 0xdbe2f0,
        emissive: 0x3b0819,
        emissiveIntensity: 0.32,
        roughness: 0.56,
        metalness: 0.24,
      }),
    );
    applyFresnelRim(this.miniBossBodyMat, { color: 0xfb7185, strength: 0.65, power: 2.5 });

    const headlinerFaceMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: headlinerFaceTex,
        emissiveMap: headlinerFaceTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.28,
        roughness: 0.48,
        metalness: 0.05,
      }),
    );
    applyFresnelRim(headlinerFaceMat, { color: 0xf1f5f9, strength: 0.35, power: 2.9 });

    const mbLimbMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x161922,
        roughness: 0.72,
        metalness: 0.22,
      }),
    );
    applyFresnelRim(mbLimbMat, { color: 0xfda4af, strength: 0.45, power: 2.6 });

    const mbSparkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf43f5e,
        emissive: 0xf43f5e,
        emissiveIntensity: 1.15,
        roughness: 0.28,
        metalness: 0.65,
      }),
    );

    const mbTorso = new THREE.Mesh(
      this.trackGeo(createHeadlinerCoatGeometry(0.95)),
      this.miniBossBodyMat,
    );
    mbTorso.position.y = 1.38;
    mbTorso.castShadow = true;
    this.miniBossRig.add(mbTorso);

    const mbHead = new THREE.Mesh(
      this.trackGeo(createSpookyHeadGeometry(1.18)),
      headlinerFaceMat,
    );
    mbHead.scale.setScalar(0.72);
    mbHead.position.set(0, 2.38, 0.04);
    this.miniBossRig.add(mbHead);

    const mbLegGeo = this.trackGeo(createSliderLegWithKneePadGeometry(0.15, 0.78, 1.18));
    this.miniBossLegL = new THREE.Mesh(mbLegGeo, mbLimbMat);
    this.miniBossLegL.position.set(-0.26, 0.96, 0);
    this.miniBossRig.add(this.miniBossLegL);

    this.miniBossLegR = new THREE.Mesh(mbLegGeo, mbLimbMat);
    this.miniBossLegR.position.set(0.26, 0.96, 0);
    this.miniBossRig.add(this.miniBossLegR);

    const mbArmGeo = this.trackGeo(createSliderArmWithGauntletGeometry(0.13, 0.82));
    const mbClackerGeo = this.trackGeo(new THREE.SphereGeometry(0.18, 8, 6));

    this.miniBossArmL = new THREE.Group();
    this.miniBossArmL.position.set(-0.68, 1.88, 0);
    this.miniBossArmL.add(new THREE.Mesh(mbArmGeo, mbLimbMat));
    const mbClackL = new THREE.Mesh(mbClackerGeo, mbSparkMat);
    mbClackL.position.set(0, -0.84, 0.06);
    this.miniBossArmL.add(mbClackL);
    this.miniBossRig.add(this.miniBossArmL);

    this.miniBossArmR = new THREE.Group();
    this.miniBossArmR.position.set(0.68, 1.88, 0);
    this.miniBossArmR.add(new THREE.Mesh(mbArmGeo, mbLimbMat));
    const mbClackR = new THREE.Mesh(mbClackerGeo, mbSparkMat);
    mbClackR.position.set(0, -0.84, 0.06);
    this.miniBossArmR.add(mbClackR);
    this.miniBossRig.add(this.miniBossArmR);

    this.miniBossDizzyHalo = this.createDizzyHalo(0.85);
    this.miniBossDizzyHalo.position.y = 3.05;
    this.miniBossDizzyHalo.visible = false;
    this.miniBossRig.add(this.miniBossDizzyHalo);

    this.miniBossTelegraph = new THREE.Mesh(teleGeo, teleMat);
    this.miniBossTelegraph.position.y = 0.06;
    this.miniBossTelegraph.visible = false;
    this.miniBossRoot.add(this.miniBossTelegraph);
    this.miniBossRoot.add(this.miniBossRig);
    this.miniBossRoot.visible = false;
    scene.add(this.miniBossRoot);

    // --- 3. ROUND BOSS (TOWERING SPOOKY HEADLINER SLIDER) ---
    this.bossBodyMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: headlinerCoatTex,
        color: 0xe2e8f0,
        emissive: 0x2a0f18,
        emissiveIntensity: 0.34,
        roughness: 0.5,
        metalness: 0.28,
      }),
    );
    applyFresnelRim(this.bossBodyMat, { color: 0xfdba74, strength: 0.66, power: 2.4 });

    const bossGearMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x262c3a,
        roughness: 0.42,
        metalness: 0.58,
      }),
    );
    applyFresnelRim(bossGearMat, { color: 0x93c5fd, strength: 0.52, power: 2.5 });

    this.bossAccentMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xff5a1f,
        emissive: 0xff4500,
        emissiveIntensity: 1.25,
        roughness: 0.24,
        metalness: 0.55,
      }),
    );

    const scytheMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xdbe4ef,
        emissive: 0x451a03,
        emissiveIntensity: 0.28,
        roughness: 0.22,
        metalness: 0.9,
      }),
    );

    const bossTorso = new THREE.Mesh(
      this.trackGeo(createHeadlinerCoatGeometry(1.58)),
      this.bossBodyMat,
    );
    bossTorso.position.y = 2.15;
    bossTorso.castShadow = true;
    this.bossRig.add(bossTorso);

    // Sculpted towering Spooky Headliner painted head + wild spiky rock hair
    const bossHead = new THREE.Mesh(
      this.trackGeo(createSpookyHeadGeometry(1.32)),
      headlinerFaceMat,
    );
    bossHead.scale.setScalar(1.06);
    bossHead.position.set(0, 3.68, 0.08);
    this.bossRig.add(bossHead);

    // Articulated legs with huge titanium knee pads
    const bossLegGeo = this.trackGeo(createSliderLegWithKneePadGeometry(0.24, 1.18, 1.32));
    this.bossLegL = new THREE.Mesh(bossLegGeo, bossGearMat);
    this.bossLegL.position.set(-0.44, 1.44, 0);
    this.bossRig.add(this.bossLegL);

    this.bossLegR = new THREE.Mesh(bossLegGeo, bossGearMat);
    this.bossLegR.position.set(0.44, 1.44, 0);
    this.bossRig.add(this.bossLegR);

    // Articulated arms with menacing glowing spark-gauntlets & hooked spark-scythe
    const bossArmGeo = this.trackGeo(createSliderArmWithGauntletGeometry(0.21, 1.34));
    const bossGauntletGlowGeo = this.trackGeo(new THREE.SphereGeometry(0.28, 10, 8));

    this.bossArmL = new THREE.Group();
    this.bossArmL.position.set(-1.12, 2.94, 0);
    this.bossArmL.add(new THREE.Mesh(bossArmGeo, bossGearMat));
    const bossGlowL = new THREE.Mesh(bossGauntletGlowGeo, this.bossAccentMat);
    bossGlowL.position.set(0, -1.36, 0.08);
    this.bossArmL.add(bossGlowL);
    this.bossRig.add(this.bossArmL);

    this.bossArmR = new THREE.Group();
    this.bossArmR.position.set(1.12, 2.94, 0);
    this.bossArmR.add(new THREE.Mesh(bossArmGeo, bossGearMat));
    const bossGlowR = new THREE.Mesh(bossGauntletGlowGeo, this.bossAccentMat);
    bossGlowR.position.set(0, -1.36, 0.08);
    this.bossArmR.add(bossGlowR);

    const sparkScythe = new THREE.Mesh(
      this.trackGeo(createBossSparkScytheGeometry()),
      scytheMat,
    );
    sparkScythe.position.set(0, -1.25, 0.25);
    sparkScythe.rotation.x = 0.28;
    this.bossArmR.add(sparkScythe);
    this.bossRig.add(this.bossArmR);

    this.bossDizzyHalo = this.createDizzyHalo(1.3);
    this.bossDizzyHalo.position.y = 4.6;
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

  private trackTex<T extends THREE.Texture>(tex: T): T {
    this.textures.push(tex);
    return tex;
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
      for (let g = 0; g < 3; g++) {
        this.gearInst.setMatrixAt(i * 3 + g, this.zeroMatrix);
      }
      for (let a = 0; a < 2; a++) {
        this.accentInst.setMatrixAt(i * 2 + a, this.zeroMatrix);
      }
    }
    this.bodyInst.instanceMatrix.needsUpdate = true;
    this.headInst.instanceMatrix.needsUpdate = true;
    this.limbInst.instanceMatrix.needsUpdate = true;
    this.gearInst.instanceMatrix.needsUpdate = true;
    this.accentInst.instanceMatrix.needsUpdate = true;
    this.telegraphInst.instanceMatrix.needsUpdate = true;
  }

  /**
   * Syncs all active regular spooky Haunt Slider enemies into the shared InstancedMesh pools.
   */
  public syncEnemies(enemies: readonly EnemyVisualState[], dt: number): void {
    this.time += dt;
    const count = Math.min(MAX_ENEMY_INSTANCES, enemies.length);
    const hasAny = count > 0;
    this.bodyInst.visible = hasAny;
    this.headInst.visible = hasAny;
    this.limbInst.visible = hasAny;
    this.gearInst.visible = hasAny;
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
        for (let g = 0; g < 3; g++) {
          this.gearInst.setMatrixAt(i * 3 + g, this.zeroMatrix);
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
      const slideDrop = e.isSliding ? 0.45 : 0;
      const bob = e.isSliding ? 0 : Math.abs(Math.cos(phase)) * 0.08;
      const cosA = Math.cos(e.facingAngle);
      const sinA = Math.sin(e.facingAngle);
      const [bx, by, bz] = st.bodyScale;
      const hitMix = Math.min(1, Math.max(0, e.hitFlash));

      // 1. Sculpted Tapered Torso (gothic blazer / hoodie / tactical coat)
      const torsoY = 0.72 + by * 0.48 - slideDrop + bob;
      this.dummy.position.set(e.x, torsoY, e.z);
      this.dummy.rotation.set(e.isSliding ? -0.22 : st.hunch, e.facingAngle, 0);
      this.dummy.scale.set(bx, by, bz);
      this.dummy.updateMatrix();
      this.bodyInst.setMatrixAt(i, this.dummy.matrix);
      this.scratchColor.setHex(st.bodyColor).lerp(this.whiteColor, hitMix);
      this.bodyInst.setColorAt(i, this.scratchColor);

      // 2. Sculpted Rounded Spooky Painted Head + Spiky Dark Rock Hair
      const headY = torsoY + by * 0.54 + st.headScale * 0.46;
      const headForward = e.isSliding ? -0.06 : st.hunch * 0.22;
      this.dummy.position.set(
        e.x + headForward * sinA,
        headY,
        e.z + headForward * cosA,
      );
      this.dummy.rotation.set(e.isSliding ? -0.1 : 0.05, e.facingAngle, 0);
      this.dummy.scale.setScalar(st.headScale);
      this.dummy.updateMatrix();
      this.headInst.setMatrixAt(i, this.dummy.matrix);
      this.scratchColor.setHex(st.headTint).lerp(this.whiteColor, hitMix);
      this.headInst.setColorAt(i, this.scratchColor);

      // 3. 4 Smooth Articulated Capsule Limbs (arms + legs)
      const armSpread = bx * 0.56;
      const legSpread = bx * 0.27;
      const limbScaleY = Math.max(0.88, by * 1.08);
      const limbSpecs: Array<[number, number, number, number]> = [
        [-armSpread, torsoY + 0.06, e.isSliding ? 0.58 : -stride * 0.85, e.isSliding ? 0.48 : 0.08],
        [armSpread, torsoY + 0.06, e.isSliding ? 0.58 : stride * 0.85, e.isSliding ? -0.48 : -0.08],
        [-legSpread, 0.44 - slideDrop * 0.62, e.isSliding ? 1.32 : stride * 0.8, 0],
        [legSpread, 0.44 - slideDrop * 0.62, e.isSliding ? 1.22 : -stride * 0.8, 0],
      ];
      for (let l = 0; l < 4; l++) {
        const [ox, oy, rx, rz] = limbSpecs[l];
        this.dummy.position.set(e.x + ox * cosA, oy, e.z - ox * sinA);
        this.dummy.rotation.set(rx, e.facingAngle, rz);
        this.dummy.scale.set(bx > 0.8 ? 1.28 : 1.0, limbScaleY, bx > 0.8 ? 1.28 : 1.0);
        this.dummy.updateMatrix();
        this.limbInst.setMatrixAt(i * 4 + l, this.dummy.matrix);
      }

      // 4. Chunky Slider Knee Pads (slots 0 & 1) + Archetype Headgear/Collar (slot 2)
      const [px, py, pz] = st.padScale;
      const kneeY = e.isSliding ? 0.16 : 0.44 + bob * 0.3;
      const kneeFwd = e.isSliding ? 0.28 : 0.16;
      for (let k = 0; k < 2; k++) {
        const side = k === 0 ? -1 : 1;
        const kStride = e.isSliding ? 0.06 : (k === 0 ? stride : -stride) * 0.16;
        const ox = side * legSpread;
        const oz = kneeFwd + kStride;
        this.dummy.position.set(
          e.x + ox * cosA + oz * sinA,
          kneeY,
          e.z - ox * sinA + oz * cosA,
        );
        this.dummy.rotation.set(e.isSliding ? 0.4 : 0, e.facingAngle, 0);
        this.dummy.scale.set(px, py, pz);
        this.dummy.updateMatrix();
        this.gearInst.setMatrixAt(i * 3 + k, this.dummy.matrix);
        this.scratchColor.setHex(st.padColor).lerp(this.whiteColor, hitMix * 0.5);
        this.gearInst.setColorAt(i * 3 + k, this.scratchColor);
      }

      // Slot 2: Archetype headwear / collar signature (Brute beret, Crawler hood, Sprinter lapel, etc.)
      if (st.headgearKind === 'beret') {
        this.dummy.position.set(
          e.x + headForward * sinA + 0.04 * cosA,
          headY + st.headScale * 0.48,
          e.z + headForward * cosA - 0.04 * sinA,
        );
        this.dummy.rotation.set(-0.14, e.facingAngle, -0.22);
        this.dummy.scale.set(st.headScale * 3.8, st.headScale * 1.15, st.headScale * 4.0);
      } else if (st.headgearKind === 'hood') {
        this.dummy.position.set(
          e.x + (headForward - 0.08) * sinA,
          headY + st.headScale * 0.22,
          e.z + (headForward - 0.08) * cosA,
        );
        this.dummy.rotation.set(0.2, e.facingAngle, 0);
        this.dummy.scale.set(st.headScale * 3.5, st.headScale * 3.2, st.headScale * 3.4);
      } else if (st.headgearKind === 'cap') {
        this.dummy.position.set(
          e.x + (headForward + 0.06) * sinA,
          headY + st.headScale * 0.44,
          e.z + (headForward + 0.06) * cosA,
        );
        this.dummy.rotation.set(0.06, e.facingAngle, 0);
        this.dummy.scale.set(st.headScale * 3.2, st.headScale * 1.05, st.headScale * 3.8);
      } else if (st.headgearKind === 'lapel' || st.headgearKind === 'collar') {
        this.dummy.position.set(
          e.x + 0.16 * sinA,
          torsoY + by * 0.34,
          e.z + 0.16 * cosA,
        );
        this.dummy.rotation.set(0.15, e.facingAngle, 0);
        this.dummy.scale.set(bx * 2.2, 0.85, bz * 1.4);
      } else {
        // Rival slider dark bandana / tousled hair crest
        this.dummy.position.set(
          e.x + headForward * sinA,
          headY + st.headScale * 0.36,
          e.z + headForward * cosA,
        );
        this.dummy.rotation.set(-0.18, e.facingAngle, 0);
        this.dummy.scale.set(st.headScale * 3.0, st.headScale * 0.9, st.headScale * 3.2);
      }
      this.dummy.updateMatrix();
      this.gearInst.setMatrixAt(i * 3 + 2, this.dummy.matrix);
      this.scratchColor.setHex(st.headgearColor).lerp(this.whiteColor, hitMix * 0.4);
      this.gearInst.setColorAt(i * 3 + 2, this.scratchColor);

      // 5. 2 Signature Gloved Clacker / Ember / Cyan Spark Hands at arm tips
      const handGlowScale =
        e.kind === 'pyro_jester' || e.kind === 'taser_warden'
          ? 1.28 + Math.sin(this.time * 16 + e.id) * 0.14
          : e.kind === 'brute'
            ? 1.25
            : 0.78;
      for (let a = 0; a < 2; a++) {
        const side = a === 0 ? -1 : 1;
        const armSwing = e.isSliding ? 0.58 : (a === 0 ? -stride : stride) * 0.85;
        const ox = side * (armSpread + (e.isSliding ? 0.14 : 0.03));
        const handY = torsoY - 0.24 - Math.cos(armSwing) * 0.14;
        const oz = Math.sin(armSwing) * 0.36 + (e.isSliding ? 0.18 : 0.06);
        this.dummy.position.set(
          e.x + ox * cosA + oz * sinA,
          Math.max(0.14, handY),
          e.z - ox * sinA + oz * cosA,
        );
        this.dummy.rotation.set(0, e.facingAngle, 0);
        this.dummy.scale.setScalar(handGlowScale);
        this.dummy.updateMatrix();
        this.accentInst.setMatrixAt(i * 2 + a, this.dummy.matrix);
        this.scratchColor.setHex(st.accentColor);
        this.accentInst.setColorAt(i * 2 + a, this.scratchColor);
      }

      // 6. Ground Telegraph Ring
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
    this.gearInst.instanceMatrix.needsUpdate = true;
    this.accentInst.instanceMatrix.needsUpdate = true;
    this.telegraphInst.visible = activeTelegraphs > 0;
    if (activeTelegraphs > 0) {
      this.telegraphInst.instanceMatrix.needsUpdate = true;
    }
    if (this.bodyInst.instanceColor) this.bodyInst.instanceColor.needsUpdate = true;
    if (this.headInst.instanceColor) this.headInst.instanceColor.needsUpdate = true;
    if (this.gearInst.instanceColor) this.gearInst.instanceColor.needsUpdate = true;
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

    this.miniBossRig.position.y = isSliding ? -0.52 : Math.abs(Math.sin(this.time * 10)) * 0.1;
    this.miniBossRig.rotation.x = isSliding ? -0.22 : isTele ? 0.28 : 0.12;
    this.miniBossRig.rotation.z = isDizzy ? Math.sin(this.time * 9) * 0.22 : 0;

    const swing = Math.sin(this.time * 11) * 0.72;
    this.miniBossArmL.rotation.x = isSliding ? 0.65 : isTele ? -1.4 : swing;
    this.miniBossArmR.rotation.x = isSliding ? 0.65 : isTele ? -1.4 : -swing;
    this.miniBossArmL.rotation.z = isSliding ? 0.48 : 0.08;
    this.miniBossArmR.rotation.z = isSliding ? -0.48 : -0.08;

    this.miniBossLegL.rotation.x = isSliding ? 1.32 : -swing * 0.8;
    this.miniBossLegR.rotation.x = isSliding ? 1.22 : swing * 0.8;

    // Hit-flash
    if (state.hitFlash > 0.05) {
      this.miniBossBodyMat.emissive.setHex(0xffffff);
      this.miniBossBodyMat.emissiveIntensity = 1.2 * state.hitFlash;
    } else {
      this.miniBossBodyMat.emissive.setHex(0x3b0819);
      this.miniBossBodyMat.emissiveIntensity = isTele ? 0.8 : 0.32;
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
      this.bossArmL.rotation.x = -2.1;
      this.bossArmR.rotation.x = -2.1;
      this.bossLegL.rotation.x = -0.35;
      this.bossLegR.rotation.x = 0.25;
    } else if (isStompImpact) {
      this.bossRig.position.y = -0.24;
      this.bossArmL.rotation.x = 0.85;
      this.bossArmR.rotation.x = 0.85;
      this.bossLegL.rotation.x = 0.35;
      this.bossLegR.rotation.x = -0.25;
    } else if (isCharging) {
      this.bossRig.position.y = -0.72;
      this.bossArmL.rotation.x = 0.65;
      this.bossArmR.rotation.x = 0.65;
      this.bossArmL.rotation.z = 0.5;
      this.bossArmR.rotation.z = -0.5;
      this.bossLegL.rotation.x = 1.34;
      this.bossLegR.rotation.x = 1.22;
    } else if (isSummon) {
      this.bossRig.position.y = 0.25 + Math.sin(this.time * 12) * 0.1;
      this.bossArmL.rotation.x = -2.4;
      this.bossArmR.rotation.x = -2.4;
      this.bossLegL.rotation.x = 0;
      this.bossLegR.rotation.x = 0;
    } else {
      const swing = Math.sin(this.time * 7) * 0.58;
      this.bossRig.position.y = Math.abs(Math.cos(this.time * 7)) * 0.12;
      this.bossArmL.rotation.x = swing;
      this.bossArmR.rotation.x = -swing;
      this.bossArmL.rotation.z = 0.1;
      this.bossArmR.rotation.z = -0.1;
      this.bossLegL.rotation.x = -swing * 0.75;
      this.bossLegR.rotation.x = swing * 0.75;
    }

    this.bossRig.rotation.x = isCharging ? -0.22 : isChargeTele ? 0.3 : 0.08;
    this.bossRig.rotation.z = isDizzy ? Math.sin(this.time * 8.5) * 0.24 : 0;

    // Hit-flash
    if (state.hitFlash > 0.05) {
      this.bossBodyMat.emissive.setHex(0xffffff);
      this.bossBodyMat.emissiveIntensity = 1.4 * state.hitFlash;
    } else {
      this.bossBodyMat.emissive.setHex(0x2a0f18);
      this.bossBodyMat.emissiveIntensity = isStompWindup || isChargeTele ? 0.85 : 0.34;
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

  /**
   * Temporarily makes Mini-Boss & Round Boss rigs visible while compiling their
   * WebGL PBR + Fresnel rim shaders upfront so iOS/mobile never stalls on first spawn.
   */
  public prewarmShaders(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
  ): void {
    const prevMini = this.miniBossRoot.visible;
    const prevBoss = this.bossRoot.visible;
    const prevMiniHalo = this.miniBossDizzyHalo.visible;
    const prevBossHalo = this.bossDizzyHalo.visible;
    const prevMiniTele = this.miniBossTelegraph.visible;
    const prevBossTele = this.bossTelegraph.visible;

    this.miniBossRoot.visible = true;
    this.bossRoot.visible = true;
    this.miniBossDizzyHalo.visible = true;
    this.bossDizzyHalo.visible = true;
    this.miniBossTelegraph.visible = true;
    this.bossTelegraph.visible = true;

    try {
      renderer.compile(scene, camera);
    } catch {
      // Ignore compile errors on constrained contexts
    }

    this.miniBossRoot.visible = prevMini;
    this.bossRoot.visible = prevBoss;
    this.miniBossDizzyHalo.visible = prevMiniHalo;
    this.bossDizzyHalo.visible = prevBossHalo;
    this.miniBossTelegraph.visible = prevMiniTele;
    this.bossTelegraph.visible = prevBossTele;
  }

  public dispose(): void {
    for (const geo of this.geometries) geo.dispose();
    for (const mat of this.materials) mat.dispose();
    for (const tex of this.textures) tex.dispose();
    this.bodyInst.removeFromParent();
    this.headInst.removeFromParent();
    this.limbInst.removeFromParent();
    this.gearInst.removeFromParent();
    this.accentInst.removeFromParent();
    this.telegraphInst.removeFromParent();
    this.miniBossRoot.removeFromParent();
    this.bossRoot.removeFromParent();
  }
}
