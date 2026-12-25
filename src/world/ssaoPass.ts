import * as THREE from 'three';

/**
 * Custom r188-compatible 16-tap golden-angle bilateral depth-difference SSAO shader
 * tuned for strong crevice & architectural corner contact occlusion without haloing.
 */
export const VerdantSSAOShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uCameraNear: { value: 0.2 },
    uCameraFar: { value: 650.0 },
    uRadius: { value: 0.02 },
    uIntensity: { value: 0.74 },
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
    uniform sampler2D tDepth;
    uniform vec2 uResolution;
    uniform float uCameraNear;
    uniform float uCameraFar;
    uniform float uRadius;
    uniform float uIntensity;
    varying vec2 vUv;

    float linearizeDepth(float d) {
      float z = d * 2.0 - 1.0;
      return (2.0 * uCameraNear * uCameraFar) / (uCameraFar + uCameraNear - z * (uCameraFar - uCameraNear));
    }

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      float rawD = texture2D(tDepth, vUv).r;
      if (rawD >= 0.9999) {
        gl_FragColor = base;
        return;
      }

      float centerZ = linearizeDepth(rawD);
      float distFade = 1.0 - smoothstep(46.0, 165.0, centerZ);
      if (distFade <= 0.01) {
        gl_FragColor = base;
        return;
      }

      float aspect = uResolution.x / max(1.0, uResolution.y);
      float scale = uRadius / max(2.2, centerZ * 0.2);

      // Estimate local surface tilt to suppress flat-slope self-occlusion
      vec2 texel = 1.0 / max(vec2(1.0), uResolution);
      float zR = linearizeDepth(texture2D(tDepth, vUv + vec2(texel.x, 0.0)).r);
      float zU = linearizeDepth(texture2D(tDepth, vUv + vec2(0.0, texel.y)).r);
      float edgeBias = clamp(0.04 + (abs(zR - centerZ) + abs(zU - centerZ)) * 0.35, 0.04, 0.22);

      float occ = 0.0;
      const float GOLDEN = 2.39996323;
      float jitter = fract(sin(dot(vUv * uResolution, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831;
      for (int i = 0; i < 16; i++) {
        float fi = float(i) + 0.5;
        float r = sqrt(fi / 16.0) * scale;
        float ang = fi * GOLDEN + jitter;
        vec2 offset = vec2(cos(ang) / aspect, sin(ang)) * r;
        float sampleZ = linearizeDepth(texture2D(tDepth, clamp(vUv + offset, 0.001, 0.999)).r);
        float dz = centerZ - sampleZ;
        // Weight tight corner crevices stronger than far silhouettes
        float rangeCheck = smoothstep(2.8, 0.1, abs(dz));
        float nearBoost = mix(1.0, 1.35, 1.0 - smoothstep(0.0, 0.65, dz));
        occ += step(edgeBias, dz) * rangeCheck * nearBoost;
      }

      float ao = 1.0 - (occ / 16.0) * uIntensity * distFade;
      gl_FragColor = vec4(base.rgb * clamp(ao, 0.38, 1.0), base.a);
    }
  `,
};
