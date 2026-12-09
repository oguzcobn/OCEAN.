import * as THREE from 'three';

/**
 * Ada/bitki malzemelerine okyanus shader'ındaki atmosferik perspektifle aynı biçimde
 * (1 - exp(-d·yoğunluk), 8,5–23,5 km arası ufka tam karışım) mesafe pusu ekler.
 * Okyanus shader'ına dokunmaz; yalnızca dünya katmanının kendi malzemelerini genişletir.
 */
export interface HazeUniforms {
  uHazeColor: { value: THREE.Color };
  uHazeDensity: { value: number };
}

export function createHazeUniforms(): HazeUniforms {
  return {
    uHazeColor: { value: new THREE.Color(0.8, 0.7, 0.6) },
    uHazeDensity: { value: 0.00013 },
  };
}

export function applyHaze<T extends THREE.Material>(material: T, haze: HazeUniforms, key: string): T {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uHazeColor = haze.uHazeColor;
    shader.uniforms.uHazeDensity = haze.uHazeDensity;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHazeWorldPos;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 hazeP = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          hazeP = instanceMatrix * hazeP;
        #endif
        vHazeWorldPos = (modelMatrix * hazeP).xyz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vHazeWorldPos;\nuniform vec3 uHazeColor;\nuniform float uHazeDensity;'
      )
      .replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
        {
          float hazeDist = length(vHazeWorldPos - cameraPosition);
          float hazeF = 1.0 - exp(-hazeDist * uHazeDensity);
          hazeF = clamp(max(hazeF, smoothstep(8500.0, 23500.0, hazeDist)), 0.0, 1.0);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uHazeColor, hazeF);
        }`
      );
  };
  material.customProgramCacheKey = () => `ocean-world-haze-${key}`;
  return material;
}
