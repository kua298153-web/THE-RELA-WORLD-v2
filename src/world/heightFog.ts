import * as THREE from 'three';

/**
 * Shared uniform bundle for exponential ground-hugging valley height fog.
 * Synchronized once per frame by OpenWorldEngine from WaterAndSkySystem.
 */
export interface HeightFogUniforms {
  uHeightFogColor: { value: THREE.Color };
  uHeightFogBaseY: { value: number };
  uHeightFogFalloff: { value: number };
  uHeightFogDensity: { value: number };
  uHeightFogMaxOpacity: { value: number };
}

export function createHeightFogUniforms(): HeightFogUniforms {
  return {
    uHeightFogColor: { value: new THREE.Color(0xc2d5e3) },
    uHeightFogBaseY: { value: 0.4 },
    uHeightFogFalloff: { value: 0.14 },
    uHeightFogDensity: { value: 0.011 },
    uHeightFogMaxOpacity: { value: 0.56 },
  };
}

/**
 * Injects vertical exponential height fog into a MeshStandardMaterial / MeshPhysicalMaterial
 * fragment shader after Three.js fog_fragment so low mist hugs Mirror Lake and valley floors.
 * Must be called inside material.onBeforeCompile after adding world position varying if needed.
 */
export function injectHeightFogIntoShader(
  shader: THREE.WebGLProgramParametersWithUniforms,
  uniforms: HeightFogUniforms,
  worldPosExpr: string,
  vertexNeedsWorldPos: boolean
): void {
  shader.uniforms.uHeightFogColor = uniforms.uHeightFogColor;
  shader.uniforms.uHeightFogBaseY = uniforms.uHeightFogBaseY;
  shader.uniforms.uHeightFogFalloff = uniforms.uHeightFogFalloff;
  shader.uniforms.uHeightFogDensity = uniforms.uHeightFogDensity;
  shader.uniforms.uHeightFogMaxOpacity = uniforms.uHeightFogMaxOpacity;

  if (vertexNeedsWorldPos) {
    shader.vertexShader = `varying vec3 vHfWorldPos;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      `
      #include <worldpos_vertex>
      vec4 hfWp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        hfWp = instanceMatrix * hfWp;
      #endif
      vHfWorldPos = (modelMatrix * hfWp).xyz;
      `
    );
  }

  shader.fragmentShader =
    `uniform vec3 uHeightFogColor;\nuniform float uHeightFogBaseY;\nuniform float uHeightFogFalloff;\nuniform float uHeightFogDensity;\nuniform float uHeightFogMaxOpacity;\n` +
    (vertexNeedsWorldPos ? `varying vec3 vHfWorldPos;\n` : ``) +
    shader.fragmentShader;

  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <fog_fragment>',
    `
    #include <fog_fragment>
    {
      vec3 hfPos = ${worldPosExpr};
      vec3 hfRay = hfPos - cameraPosition;
      float hfDist = length(hfRay);
      float hfAbove = max(0.0, hfPos.y - uHeightFogBaseY);
      float hfCamAbove = max(0.0, cameraPosition.y - uHeightFogBaseY);
      float hfVert = 0.5 * (exp(-hfAbove * uHeightFogFalloff) + exp(-hfCamAbove * uHeightFogFalloff));
      float hfFactor = clamp((1.0 - exp(-hfDist * uHeightFogDensity * hfVert)), 0.0, uHeightFogMaxOpacity);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, uHeightFogColor, hfFactor);
    }
    `
  );
}
