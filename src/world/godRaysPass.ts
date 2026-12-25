import * as THREE from 'three';

/**
 * r188-compatible radial screen-space Volumetric Light & God Rays pass.
 * Marches from each pixel toward the projected sun position, accumulating bright sky
 * samples with exponential decay and a soft luminance gate so foliage/architecture
 * silhouettes carve dramatic golden crepuscular shafts.
 */
export const GodRaysShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uSunScreenPos: { value: new THREE.Vector2(0.5, 0.72) },
    uSunColor: { value: new THREE.Color(0xffe1a8) },
    uExposure: { value: 0.28 },
    uDecay: { value: 0.94 },
    uDensity: { value: 0.72 },
    uWeight: { value: 0.42 },
    uStrength: { value: 0.85 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uSunScreenPos;
    uniform vec3 uSunColor;
    uniform float uExposure;
    uniform float uDecay;
    uniform float uDensity;
    uniform float uWeight;
    uniform float uStrength;
    varying vec2 vUv;

    const int SAMPLES = 28;

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      if (uStrength <= 0.005) {
        gl_FragColor = base;
        return;
      }

      vec2 delta = (vUv - uSunScreenPos) * (uDensity / float(SAMPLES));
      vec2 coord = vUv;
      float illumDecay = 1.0;
      vec3 shaftAccum = vec3(0.0);

      for (int i = 0; i < SAMPLES; i++) {
        coord -= delta;
        vec2 c = clamp(coord, 0.002, 0.998);
        vec3 s = texture2D(tDiffuse, c).rgb;
        float luma = dot(s, vec3(0.2126, 0.7152, 0.0722));
        // Only scatter bright sky & sun-kissed highlights, never dark ground silhouettes
        float skyGate = smoothstep(0.62, 1.15, luma);
        shaftAccum += s * skyGate * illumDecay * uWeight;
        illumDecay *= uDecay;
      }

      float radial = 1.0 - smoothstep(0.15, 1.25, length(vUv - uSunScreenPos));
      vec3 rays = shaftAccum * uExposure * uStrength * (0.42 + radial * 0.78) * uSunColor;
      gl_FragColor = vec4(base.rgb + rays, base.a);
    }
  `,
};
