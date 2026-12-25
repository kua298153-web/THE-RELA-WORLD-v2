/**
 * Cinematic finishing pass: gentle filmic S-curve contrast, warm-highlight /
 * cool-teal-shadow split toning, subtle chromatic edge fringe, organic film grain,
 * and soft lens vignette.
 */
export const ColorGradingShader = {
  uniforms: {
    tDiffuse: { value: null },
    uContrast: { value: 1.08 },
    uSaturation: { value: 1.1 },
    uVignette: { value: 0.32 },
    uWarmth: { value: 0.042 },
    uGrain: { value: 0.011 },
    uChroma: { value: 0.0007 },
    uTime: { value: 0.0 },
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
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVignette;
    uniform float uWarmth;
    uniform float uGrain;
    uniform float uChroma;
    uniform float uTime;
    varying vec2 vUv;

    float filmHash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    void main() {
      vec2 d = vUv - 0.5;
      float r2 = dot(d, d);
      // Ultra-subtle optical chromatic edge dispersion
      vec2 caOffset = d * uChroma * (0.5 + r2 * 3.0);
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + caOffset).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - caOffset).b;

      // Filmic split-tone (cool pine-teal shadows, warm golden sunlit highlights)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col += mix(
        vec3(-0.016, -0.004, 0.026),
        vec3(uWarmth, uWarmth * 0.48, -uWarmth * 0.62),
        smoothstep(0.14, 0.84, luma)
      );

      // Gentle cinematic S-curve + contrast pivot
      col = (col - 0.5) * uContrast + 0.5;
      col = mix(col, col * col * (3.0 - 2.0 * clamp(col, 0.0, 1.0)), 0.14);

      luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);

      // Subtle organic celluloid grain
      float grain = (filmHash(vUv * 920.0 + fract(uTime * 1.7)) - 0.5) * uGrain;
      col += grain;

      // Soft cinema edge vignette
      float vig = 1.0 - r2 * uVignette * 2.15;
      col *= clamp(vig, 0.62, 1.0);

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};
