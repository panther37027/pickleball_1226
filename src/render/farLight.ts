/**
 * Light for scenery that no shadow reaches: hills, trees, houses. Worked out at the corners of each
 * triangle, tone curve and all, rather than again at every pixel, which on a laptop's graphics chip
 * is a good part of the cost of a pixel. On flat faces of one colour it comes to exactly the same;
 * on hills it's too close to see.
 */
import * as THREE from 'three';

/** Only for a plain Lambert material with its colours on the points and no picture. */
export function lightAtCorners(m: THREE.MeshLambertMaterial): THREE.MeshLambertMaterial {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        #include <lights_pars_begin>
        #include <tonemapping_pars_fragment>
        #include <colorspace_pars_fragment>
        uniform vec3 diffuse;
        varying vec3 vFront;
        #ifdef DOUBLE_SIDED
          varying vec3 vBack;
        #endif
        vec3 finished( const in vec3 n, const in vec3 color ) {
          vec3 light = getAmbientLightIrradiance( ambientLightColor );
          #if NUM_HEMI_LIGHTS > 0
            for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) light += getHemisphereLightIrradiance( hemisphereLights[ i ], n );
          #endif
          #if NUM_DIR_LIGHTS > 0
            for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) light += saturate( dot( n, directionalLights[ i ].direction ) ) * directionalLights[ i ].color;
          #endif
          return sRGBTransferOETF( vec4( ACESFilmicToneMapping( light * RECIPROCAL_PI * color ), 1.0 ) ).rgb;
        }`,
      )
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>
        vec3 facing = normalize( transformedNormal );
        vFront = finished( facing, diffuse * vColor.rgb );
        #ifdef DOUBLE_SIDED
          vBack = finished( - facing, diffuse * vColor.rgb );
        #endif`,
      );
    sh.fragmentShader = `
      varying vec3 vFront;
      #ifdef DOUBLE_SIDED
        varying vec3 vBack;
      #endif
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        #ifdef DOUBLE_SIDED
          gl_FragColor = vec4( gl_FrontFacing ? vFront : vBack, 1.0 );
        #else
          gl_FragColor = vec4( vFront, 1.0 );
        #endif
        #include <fog_fragment>
      }`;
  };
  m.customProgramCacheKey = () => 'light-at-corners';
  return m;
}
