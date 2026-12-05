import * as THREE from 'three';

export interface FresnelRimUniforms {
  uRimColor: { value: THREE.Color };
  uRimSlideColor: { value: THREE.Color };
  uRimStrength: { value: number };
  uRimPower: { value: number };
  uRimSlideMix: { value: number };
}

export interface FresnelRimOptions {
  /** Base moonlight rim color (default cool silver-white moonlight #c8d8eb) */
  color?: number;
  /** Secondary edge tint when sliding / surging (default subtle spark-gold #ffa84c) */
  slideColor?: number;
  /** Rim light intensity multiplier */
  strength?: number;
  /** Fresnel exponent (higher = tighter edge silhouette) */
  power?: number;
  /** Optional shared uniforms object so multiple materials update in lockstep */
  sharedUniforms?: FresnelRimUniforms;
}

/**
 * Creates a reusable Fresnel rim uniform block that can be shared across
 * multiple MeshStandardMaterials (e.g. every dark suit material on the hero GLB).
 */
export function createFresnelRimUniforms(options: FresnelRimOptions = {}): FresnelRimUniforms {
  return {
    uRimColor: { value: new THREE.Color(options.color ?? 0xc8d8eb) },
    uRimSlideColor: { value: new THREE.Color(options.slideColor ?? 0xffa84c) },
    uRimStrength: { value: options.strength ?? 0.38 },
    uRimPower: { value: options.power ?? 3.8 },
    uRimSlideMix: { value: 0 },
  };
}

/**
 * Injects a crisp view-dependent Fresnel rim-light into a Three.js MeshStandardMaterial
 * via `onBeforeCompile`. Works seamlessly with regular Meshes, SkinnedMeshes (GLB rigs),
 * and InstancedMeshes without adding extra draw calls.
 */
export function applyFresnelRim(
  material: THREE.MeshStandardMaterial,
  options: FresnelRimOptions = {},
): FresnelRimUniforms {
  const uniforms = options.sharedUniforms ?? createFresnelRimUniforms(options);

  const prevCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) {
      prevCompile.call(material, shader, renderer);
    }

    shader.uniforms.uRimColor = uniforms.uRimColor;
    shader.uniforms.uRimSlideColor = uniforms.uRimSlideColor;
    shader.uniforms.uRimStrength = uniforms.uRimStrength;
    shader.uniforms.uRimPower = uniforms.uRimPower;
    shader.uniforms.uRimSlideMix = uniforms.uRimSlideMix;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uRimColor;
uniform vec3 uRimSlideColor;
uniform float uRimStrength;
uniform float uRimPower;
uniform float uRimSlideMix;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `vec3 rimViewDir = normalize( vViewPosition );
float rimNdotV = clamp( dot( normalize( normal ), rimViewDir ), 0.0, 1.0 );
float rimFactor = pow( max( 1.0 - rimNdotV, 0.0001 ), uRimPower );
// Gentle upward grazing lift so top/shoulder silhouettes catch overhead moonlight without flooding torso
float rimUpLift = mix( 0.65, 1.12, clamp( normal.y * 0.5 + 0.5, 0.0, 1.0 ) );
vec3 rimCol = mix( uRimColor, uRimSlideColor, uRimSlideMix );
outgoingLight += rimCol * ( rimFactor * uRimStrength * rimUpLift );
#include <opaque_fragment>`,
      );
  };

  material.customProgramCacheKey = () => 'slider-fresnel-rim-v1';
  material.needsUpdate = true;

  return uniforms;
}
