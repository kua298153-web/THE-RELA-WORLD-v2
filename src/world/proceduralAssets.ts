import * as THREE from 'three';

export interface ProceduralTextureBundle {
  grassDetailMap: THREE.CanvasTexture;
  terrainNormalMap: THREE.CanvasTexture;
  strataRockMap: THREE.CanvasTexture;
  strataRockNormalMap: THREE.CanvasTexture;
  rockNormalMap: THREE.CanvasTexture;
  rockDisplacementMap: THREE.CanvasTexture;
  woodPlankMap: THREE.CanvasTexture;
  woodNormalMap: THREE.CanvasTexture;
  stoneBlockMap: THREE.CanvasTexture;
  stoneBlockNormalMap: THREE.CanvasTexture;
  marbleMap: THREE.CanvasTexture;
  marbleNormalMap: THREE.CanvasTexture;
  marbleRoughnessMap: THREE.CanvasTexture;
  waterfallFlowMap: THREE.CanvasTexture;
  barkMap: THREE.CanvasTexture;
  barkNormalMap: THREE.CanvasTexture;
  pineNeedlesMap: THREE.CanvasTexture;
  broadLeafMap: THREE.CanvasTexture;
  vineLeafMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  softParticleMap: THREE.CanvasTexture;
  dispose: () => void;
}

function hash2D(x: number, y: number, seed: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  return [c, ctx];
}

function makeScaledCanvas(logicalW: number, logicalH: number, scale = 4): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = logicalW * scale;
  c.height = logicalH * scale;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.scale(scale, scale);
  return [c, ctx];
}

export function normalMapFromHeight(
  height: THREE.CanvasTexture,
  strength: number,
  maxAniso: number
): THREE.CanvasTexture {
  const src = height.image as HTMLCanvasElement;
  const w = src.width;
  const h = src.height;
  const data = src.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const octx = canvas.getContext('2d')!;
  const img = octx.createImageData(w, h);
  const out = img.data;
  // Red channel of the height map, wrapped so tiles stay seamless
  const heightAt = (x: number, y: number) =>
    data[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (heightAt(x + 1, y) - heightAt(x - 1, y)) * strength;
      const dy = (heightAt(x, y + 1) - heightAt(x, y - 1)) * strength;
      const inv = 1 / Math.hypot(-dx, dy, 1);
      const i = (y * w + x) * 4;
      out[i] = (-dx * inv * 0.5 + 0.5) * 255;
      out[i + 1] = (dy * inv * 0.5 + 0.5) * 255;
      out[i + 2] = (inv * 0.5 + 0.5) * 255;
      out[i + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.copy(height.repeat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = Math.min(8, maxAniso);
  tex.needsUpdate = true;
  return tex;
}

function normalMapFromCanvas(heightCanvas: HTMLCanvasElement, strength: number, maxAniso: number, repeat = 1): THREE.CanvasTexture {
  const temp = new THREE.CanvasTexture(heightCanvas);
  temp.repeat.set(repeat, repeat);
  const tex = normalMapFromHeight(temp, strength, maxAniso);
  temp.dispose();
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureBundle {
  const all: THREE.Texture[] = [];
  const register = (tex: THREE.CanvasTexture, srgb = true, repeat = 1) => {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = Math.min(8, maxAnisotropy);
    tex.needsUpdate = true;
    all.push(tex);
    return tex;
  };

  // 1. Grass micro-detail overlay (1024x1024 scaled canvas + height -> terrainNormalMap)
  const [grassC, gCtx] = makeScaledCanvas(256, 256, 4);
  const [grassH, ghCtx] = makeCanvas(512, 512);
  gCtx.fillStyle = '#9aa88a';
  gCtx.fillRect(0, 0, 256, 256);
  ghCtx.fillStyle = 'rgb(112,112,112)';
  ghCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 6400; i++) {
    const x = hash2D(i, 1, 3) * 256;
    const y = hash2D(i, 2, 7) * 256;
    const shade = 112 + Math.floor(hash2D(i, 3, 11) * 90);
    const dx = (hash2D(i, 4, 13) - 0.5) * 5;
    const dy = -4 - hash2D(i, 5, 17) * 6;
    gCtx.strokeStyle = `rgb(${Math.floor(shade * 0.84)},${Math.floor(shade * 1.04)},${Math.floor(shade * 0.68)})`;
    gCtx.lineWidth = 1.25;
    gCtx.beginPath();
    gCtx.moveTo(x, y);
    gCtx.lineTo(x + dx, y + dy);
    gCtx.stroke();

    const hVal = Math.max(40, Math.min(245, shade + 24));
    ghCtx.strokeStyle = `rgb(${hVal},${hVal},${hVal})`;
    ghCtx.lineWidth = 2.0;
    ghCtx.beginPath();
    ghCtx.moveTo(x * 2, y * 2);
    ghCtx.lineTo((x + dx) * 2, (y + dy) * 2);
    ghCtx.stroke();
  }
  const grassDetailMap = register(new THREE.CanvasTexture(grassC), true, 12);
  const terrainNormalMap = normalMapFromCanvas(grassH, 2.8, maxAnisotropy, 12);
  all.push(terrainNormalMap);

  // 2. Organic Weathered Granite / Basalt Cliff Rock (512x512 multi-frequency warped strata, zero zebra stripes)
  const rockRes = 512;
  const [rockC, rCtx] = makeCanvas(rockRes, rockRes);
  const [rockH, rhCtx] = makeCanvas(rockRes, rockRes);
  const rockImg = rCtx.createImageData(rockRes, rockRes);
  const rockHImg = rhCtx.createImageData(rockRes, rockRes);
  for (let y = 0; y < rockRes; y++) {
    for (let x = 0; x < rockRes; x++) {
      // Seamless periodic trig warp for natural fractured rock
      const u = (x / rockRes) * Math.PI * 2;
      const v = (y / rockRes) * Math.PI * 2;
      const warp = Math.sin(u * 2 + Math.cos(v * 3)) * 1.1 + Math.cos(u * 5 - v * 2) * 0.45;
      const macro = Math.sin(u + warp * 0.6) * Math.cos(v * 2 - warp * 0.4) * 24;
      const strata = Math.sin(v * 3 + warp * 1.8) * 11 + Math.sin(v * 7 + warp * 3.1) * 5;
      const grain = (hash2D(x * 0.25, y * 0.25, 29) - 0.5) * 26;
      const fine = (hash2D(x * 0.9, y * 0.9, 61) - 0.5) * 18;
      const crevice = Math.abs(Math.sin(u * 3 + v * 2 + warp * 1.4)) < 0.065 ? -30 : 0;
      const lum = Math.max(34, Math.min(182, 98 + macro + strata + grain + fine + crevice));
      const moss = macro > 10 && strata > 2 ? 0.14 : 0;
      const idx = (y * rockRes + x) * 4;
      rockImg.data[idx] = Math.round(lum * (1.02 - moss * 0.35));
      rockImg.data[idx + 1] = Math.round(lum * (0.98 + moss * 0.25));
      rockImg.data[idx + 2] = Math.round(lum * (0.92 - moss * 0.28));
      rockImg.data[idx + 3] = 255;
      rockHImg.data[idx] = rockHImg.data[idx + 1] = rockHImg.data[idx + 2] = Math.round(lum);
      rockHImg.data[idx + 3] = 255;
    }
  }
  rCtx.putImageData(rockImg, 0, 0);
  rhCtx.putImageData(rockHImg, 0, 0);
  const strataRockMap = register(new THREE.CanvasTexture(rockC), true, 2);
  const strataRockNormalMap = normalMapFromCanvas(rockH, 3.6, maxAnisotropy, 2);
  const rockNormalMap = normalMapFromCanvas(rockH, 5.2, maxAnisotropy, 2);
  const rockDisplacementMap = register(new THREE.CanvasTexture(rockH), false, 2);
  all.push(strataRockNormalMap, rockNormalMap);

  // 3. Weathered Wood Planks + Normal (1024x1024 scaled canvas)
  const [woodC, wCtx] = makeScaledCanvas(256, 256, 4);
  const [woodH, whCtx] = makeScaledCanvas(256, 256, 2);
  const plankCount = 6;
  const plankH = 256 / plankCount;
  for (let p = 0; p < plankCount; p++) {
    const base = 90 + Math.floor(hash2D(p, 1, 41) * 32);
    wCtx.fillStyle = `rgb(${base + 24},${base + 2},${base - 22})`;
    wCtx.fillRect(0, p * plankH, 256, plankH);
    whCtx.fillStyle = `rgb(148,148,148)`;
    whCtx.fillRect(0, p * plankH, 256, plankH);
    for (let s = 0; s < 90; s++) {
      const y = p * plankH + hash2D(p, s, 43) * plankH;
      const delta = (hash2D(s, p, 47) - 0.5) * 30;
      const cy1 = y + (hash2D(s, 1, 53) - 0.5) * 6;
      const cy2 = y + (hash2D(s, 2, 59) - 0.5) * 6;
      wCtx.strokeStyle = `rgba(${base + delta + 18},${base + delta - 4},${base + delta - 22},0.45)`;
      wCtx.beginPath();
      wCtx.moveTo(0, y);
      wCtx.bezierCurveTo(85, cy1, 170, cy2, 256, y);
      wCtx.stroke();
      const hg = Math.round(148 + delta * 1.4);
      whCtx.strokeStyle = `rgb(${hg},${hg},${hg})`;
      whCtx.beginPath();
      whCtx.moveTo(0, y);
      whCtx.bezierCurveTo(85, cy1, 170, cy2, 256, y);
      whCtx.stroke();
    }
    wCtx.fillStyle = 'rgba(24,16,10,0.8)';
    wCtx.fillRect(0, p * plankH, 256, 2.4);
    whCtx.fillStyle = 'rgb(28,28,28)';
    whCtx.fillRect(0, p * plankH, 256, 2.6);
  }
  const woodPlankMap = register(new THREE.CanvasTexture(woodC), true, 1);
  const woodNormalMap = normalMapFromCanvas(woodH, 2.6, maxAnisotropy, 1);
  all.push(woodNormalMap);

  // 4. Weathered Warm Sandstone / Limestone Ashlar Blocks + Normal (1024x1024 scaled canvas)
  const [stoneC, sCtx] = makeScaledCanvas(256, 256, 4);
  const [stoneH, shCtx] = makeScaledCanvas(256, 256, 2);
  sCtx.fillStyle = '#3f3d35';
  sCtx.fillRect(0, 0, 256, 256);
  shCtx.fillStyle = '#1e1e1e';
  shCtx.fillRect(0, 0, 256, 256);
  const rows = 4;
  const cols = 3;
  const rh = 256 / rows;
  const cw = 256 / cols;
  for (let row = 0; row < rows; row++) {
    const off = (row % 2) * (cw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const bx = col * cw + off + 3;
      const by = row * rh + 3;
      const tone = 122 + Math.floor(hash2D(col + 5, row, 71) * 34);
      sCtx.fillStyle = `rgb(${tone + 10},${tone + 4},${tone - 8})`;
      sCtx.fillRect(bx, by, cw - 6, rh - 6);
      shCtx.fillStyle = `rgb(${tone},${tone},${tone})`;
      shCtx.fillRect(bx, by, cw - 6, rh - 6);
      for (let m = 0; m < 32; m++) {
        const mx = bx + hash2D(m, col + row * 7, 79) * (cw - 8);
        const my = by + hash2D(m + 3, row + col * 5, 83) * (rh - 8);
        sCtx.fillStyle = m % 3 === 0 ? 'rgba(64,84,48,0.22)' : 'rgba(38,34,28,0.18)';
        sCtx.fillRect(mx, my, 4, 4);
      }
    }
  }
  const stoneBlockMap = register(new THREE.CanvasTexture(stoneC), true, 2);
  const stoneBlockNormalMap = normalMapFromCanvas(stoneH, 3.0, maxAnisotropy, 2);
  all.push(stoneBlockNormalMap);

  // 4b. Veined Carrara / Alpine Classical Marble (512x512 albedo + normal + roughness)
  const marbRes = 512;
  const [marbC, mCtx] = makeCanvas(marbRes, marbRes);
  const [marbH, mhCtx] = makeCanvas(marbRes, marbRes);
  const [marbR, mrCtx] = makeCanvas(marbRes, marbRes);
  const marbImg = mCtx.createImageData(marbRes, marbRes);
  const marbHImg = mhCtx.createImageData(marbRes, marbRes);
  const marbRImg = mrCtx.createImageData(marbRes, marbRes);
  for (let y = 0; y < marbRes; y++) {
    for (let x = 0; x < marbRes; x++) {
      const u = (x / marbRes) * Math.PI * 2;
      const v = (y / marbRes) * Math.PI * 2;
      const turb =
        Math.sin(u * 2 + Math.cos(v * 3)) * 0.8 +
        Math.cos(u * 4 - v * 2) * 0.38 +
        Math.sin(u * 7 + v * 5) * 0.16;
      const vein1 = Math.pow(1 - Math.abs(Math.sin(u * 1.5 + v * 1.2 + turb * 1.7)), 10);
      const vein2 = Math.pow(1 - Math.abs(Math.sin(u * 3 - v * 2 + turb * 2.2)), 14) * 0.55;
      const grain = (hash2D(x * 0.5, y * 0.5, 313) - 0.5) * 10;
      const base = 224 - vein1 * 68 - vein2 * 44 + grain;
      const warm = 6 * (1 - vein1 * 0.6);
      const idx = (y * marbRes + x) * 4;
      marbImg.data[idx] = Math.max(92, Math.min(246, Math.round(base + warm)));
      marbImg.data[idx + 1] = Math.max(90, Math.min(243, Math.round(base + warm * 0.45)));
      marbImg.data[idx + 2] = Math.max(88, Math.min(238, Math.round(base - warm * 0.35)));
      marbImg.data[idx + 3] = 255;
      const hVal = Math.max(80, Math.min(240, Math.round(200 - vein1 * 55 - vein2 * 30)));
      marbHImg.data[idx] = marbHImg.data[idx + 1] = marbHImg.data[idx + 2] = hVal;
      marbHImg.data[idx + 3] = 255;
      // Polished marble is smooth (~0.24), mineral veins slightly rougher (~0.52)
      const rVal = Math.round(Math.max(48, Math.min(165, 62 + vein1 * 68 + vein2 * 36 + grain * 0.5)));
      marbRImg.data[idx] = marbRImg.data[idx + 1] = marbRImg.data[idx + 2] = rVal;
      marbRImg.data[idx + 3] = 255;
    }
  }
  mCtx.putImageData(marbImg, 0, 0);
  mhCtx.putImageData(marbHImg, 0, 0);
  mrCtx.putImageData(marbRImg, 0, 0);
  const marbleMap = register(new THREE.CanvasTexture(marbC), true, 2);
  const marbleNormalMap = normalMapFromCanvas(marbH, 1.8, maxAnisotropy, 2);
  const marbleRoughnessMap = register(new THREE.CanvasTexture(marbR), false, 2);
  all.push(marbleNormalMap);

  // 4c. Seamless RG Flow Map for Flowing Waterfalls (256x256 linear vector field)
  // Encodes downward sheet velocity (G < 0.5) plus divergence around rock shelves (R != 0.5)
  const flowRes = 256;
  const [flowC, fCtx] = makeCanvas(flowRes, flowRes);
  const flowImg = fCtx.createImageData(flowRes, flowRes);
  for (let y = 0; y < flowRes; y++) {
    const v = y / flowRes;
    for (let x = 0; x < flowRes; x++) {
      const u = x / flowRes;
      // Two submerged rock ribs deflecting falling water laterally into ribbons
      const rib1 = Math.exp(-Math.pow((u - 0.34) * 7.5, 2) - Math.pow((v - 0.38) * 5.0, 2));
      const rib2 = Math.exp(-Math.pow((u - 0.67) * 7.0, 2) - Math.pow((v - 0.62) * 5.0, 2));
      const sway = Math.sin(u * Math.PI * 6 + Math.cos(v * Math.PI * 4) * 1.4) * 0.16;
      const spreadBottom = (u - 0.5) * Math.pow(1 - v, 1.8) * 0.34;
      const vx = sway + (u - 0.34) * rib1 * 2.4 + (u - 0.67) * rib2 * 2.2 + spreadBottom;
      const vy = -0.85 - Math.cos(u * Math.PI * 4 + v * Math.PI * 2) * 0.18 + (rib1 + rib2) * 0.25;
      const idx = (y * flowRes + x) * 4;
      flowImg.data[idx] = Math.max(0, Math.min(255, Math.round((vx * 0.5 + 0.5) * 255)));
      flowImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round((vy * 0.5 + 0.5) * 255)));
      flowImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round((0.5 + (rib1 + rib2) * 0.45) * 255)));
      flowImg.data[idx + 3] = 255;
    }
  }
  fCtx.putImageData(flowImg, 0, 0);
  const waterfallFlowMap = register(new THREE.CanvasTexture(flowC), false, 1);

  // 5. Pine Bark + Deep Furrowed Normal Map (512x1024 scaled canvas)
  const [barkC, bCtx] = makeScaledCanvas(128, 256, 4);
  const [barkH, bhCtx] = makeScaledCanvas(128, 256, 4);
  bCtx.fillStyle = '#473628';
  bCtx.fillRect(0, 0, 128, 256);
  bhCtx.fillStyle = 'rgb(70,70,70)';
  bhCtx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 680; i++) {
    const x = hash2D(i, 1, 97) * 128;
    const y = hash2D(i, 2, 101) * 256;
    const h = 14 + hash2D(i, 3, 103) * 38;
    const w = 2.5 + hash2D(i, 5, 109) * 5.2;
    const c = 42 + Math.floor(hash2D(i, 4, 107) * 48);
    bCtx.fillStyle = `rgb(${c + 18},${c + 4},${c - 8})`;
    bCtx.fillRect(x, y, w, h);
    const hv = Math.min(245, 50 + Math.floor(hash2D(i, 4, 107) * 185));
    bhCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    bhCtx.fillRect(x, y, w, h);
  }
  // Fine vertical bark ridges for close-up crispness
  for (let i = 0; i < 900; i++) {
    const x = hash2D(i, 9, 211) * 128;
    const y = hash2D(i, 10, 223) * 256;
    const h = 8 + hash2D(i, 11, 227) * 20;
    const dark = i % 2 === 0;
    bCtx.strokeStyle = dark ? 'rgba(28,18,12,0.42)' : 'rgba(116,92,68,0.28)';
    bCtx.lineWidth = 0.9;
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    bCtx.lineTo(x + (hash2D(i, 12, 229) - 0.5) * 1.6, y + h);
    bCtx.stroke();
    bhCtx.strokeStyle = dark ? 'rgb(28,28,28)' : 'rgb(212,212,212)';
    bhCtx.lineWidth = 0.9;
    bhCtx.beginPath();
    bhCtx.moveTo(x, y);
    bhCtx.lineTo(x + (hash2D(i, 12, 229) - 0.5) * 1.6, y + h);
    bhCtx.stroke();
  }
  const barkMap = register(new THREE.CanvasTexture(barkC), true, 2);
  const barkNormalMap = normalMapFromCanvas(barkH, 6, maxAnisotropy, 2);
  all.push(barkNormalMap);

  // 6. Pine Needles Alpha Card (1024x1024 scaled canvas)
  const [pineC, pCtx] = makeScaledCanvas(256, 256, 4);
  pCtx.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 240; i++) {
    const ang = hash2D(i, 1, 131) * Math.PI * 2;
    const rad = Math.pow(hash2D(i, 2, 137), 0.72) * 102;
    const x = 128 + Math.cos(ang) * rad;
    const y = 128 + Math.sin(ang) * rad;
    const g = 74 + Math.floor(hash2D(i, 3, 139) * 54);
    pCtx.strokeStyle = `rgb(${Math.floor(g * 0.44)},${g},${Math.floor(g * 0.36)})`;
    pCtx.lineWidth = 3.6;
    pCtx.beginPath();
    pCtx.moveTo(x, y);
    pCtx.lineTo(x + Math.cos(ang + (hash2D(i, 4, 149) - 0.5) * 0.8) * 24, y + Math.sin(ang) * 24);
    pCtx.stroke();
  }
  const pineNeedlesMap = register(new THREE.CanvasTexture(pineC), true, 1);
  pineNeedlesMap.wrapS = pineNeedlesMap.wrapT = THREE.ClampToEdgeWrapping;

  // 7. Broadleaf Cluster Alpha Card (1024x1024 scaled canvas)
  const [leafC, lCtx] = makeScaledCanvas(256, 256, 4);
  lCtx.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 88; i++) {
    const ang = hash2D(i, 1, 151) * Math.PI * 2;
    const rad = Math.pow(hash2D(i, 2, 157), 0.65) * 92;
    const x = 128 + Math.cos(ang) * rad;
    const y = 128 + Math.sin(ang) * rad;
    lCtx.save();
    lCtx.translate(x, y);
    lCtx.rotate(ang);
    const g = 96 + Math.floor(hash2D(i, 3, 163) * 60);
    lCtx.fillStyle = `rgb(${Math.floor(g * 0.54)},${g},${Math.floor(g * 0.34)})`;
    lCtx.beginPath();
    lCtx.ellipse(0, 0, 22, 12, 0, 0, Math.PI * 2);
    lCtx.fill();
    lCtx.restore();
  }
  const broadLeafMap = register(new THREE.CanvasTexture(leafC), true, 1);
  broadLeafMap.wrapS = broadLeafMap.wrapT = THREE.ClampToEdgeWrapping;

  // 8. Hanging Vine Strip Alpha Card (512x1024 scaled canvas)
  const [vineC, vCtx] = makeScaledCanvas(128, 256, 4);
  vCtx.clearRect(0, 0, 128, 256);
  vCtx.strokeStyle = '#334d28';
  vCtx.lineWidth = 4;
  vCtx.beginPath();
  vCtx.moveTo(64, 0);
  vCtx.bezierCurveTo(44, 80, 84, 170, 62, 252);
  vCtx.stroke();
  for (let i = 0; i < 24; i++) {
    const y = i * 10 + 10;
    const side = i % 2 === 0 ? -1 : 1;
    const x = 64 + Math.sin(y * 0.03) * 14 + side * 12;
    vCtx.fillStyle = i % 3 === 0 ? '#4d7a36' : '#3a622a';
    vCtx.beginPath();
    vCtx.ellipse(x, y, 12, 7, side * 0.5, 0, Math.PI * 2);
    vCtx.fill();
  }
  const vineLeafMap = register(new THREE.CanvasTexture(vineC), true, 1);
  vineLeafMap.wrapS = vineLeafMap.wrapT = THREE.ClampToEdgeWrapping;

  // 9. Soft radial contact shadow disc
  const [csC, csCtx] = makeCanvas(128, 128);
  const csGrad = csCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
  csGrad.addColorStop(0, 'rgba(6, 10, 8, 0.72)');
  csGrad.addColorStop(0.55, 'rgba(6, 10, 8, 0.34)');
  csGrad.addColorStop(1, 'rgba(6, 10, 8, 0.0)');
  csCtx.fillStyle = csGrad;
  csCtx.fillRect(0, 0, 128, 128);
  const contactShadowMap = register(new THREE.CanvasTexture(csC), true, 1);
  contactShadowMap.wrapS = contactShadowMap.wrapT = THREE.ClampToEdgeWrapping;

  // 10. Soft radial particle disc (zero hard billboard edges!)
  const [spC, spCtx] = makeCanvas(128, 128);
  const spGrad = spCtx.createRadialGradient(64, 64, 2, 64, 64, 62);
  spGrad.addColorStop(0, 'rgba(255,255,255,0.95)');
  spGrad.addColorStop(0.45, 'rgba(255,255,255,0.42)');
  spGrad.addColorStop(1, 'rgba(255,255,255,0.0)');
  spCtx.fillStyle = spGrad;
  spCtx.fillRect(0, 0, 128, 128);
  const softParticleMap = register(new THREE.CanvasTexture(spC), true, 1);
  softParticleMap.wrapS = softParticleMap.wrapT = THREE.ClampToEdgeWrapping;

  return {
    grassDetailMap,
    terrainNormalMap,
    strataRockMap,
    strataRockNormalMap,
    rockNormalMap,
    rockDisplacementMap,
    woodPlankMap,
    woodNormalMap,
    stoneBlockMap,
    stoneBlockNormalMap,
    marbleMap,
    marbleNormalMap,
    marbleRoughnessMap,
    waterfallFlowMap,
    barkMap,
    barkNormalMap,
    pineNeedlesMap,
    broadLeafMap,
    vineLeafMap,
    contactShadowMap,
    softParticleMap,
    dispose: () => {
      all.forEach((t) => t.dispose());
    },
  };
}
