export interface Point {
  x: number; // Normalized 0..1
  y: number; // Normalized 0..1
}

export interface Quad {
  tl: Point;
  tr: Point;
  br: Point;
  bl: Point;
}

export type CropMode = 'auto' | 'page' | 'text';

export type ScanFilter =
  | 'original'
  | 'enhance'
  | 'magic'
  | 'notes'
  | 'grayscale'
  | 'bw';

export const SCAN_FILTERS: { id: ScanFilter; label: string; hint: string }[] = [
  { id: 'magic', label: 'Magic Doc', hint: 'Clean white + vivid ink' },
  { id: 'notes', label: 'Dark Notes', hint: 'Sharpest for handwriting' },
  { id: 'enhance', label: 'Auto Color', hint: 'Safe for IDs & photos' },
  { id: 'grayscale', label: 'Clean Gray', hint: 'Crisp photocopy look' },
  { id: 'bw', label: 'Crisp B&W', hint: 'Laser black & white' },
  { id: 'original', label: 'Original', hint: 'No filter' },
];

export function rotateCanvas90(source: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = source.height;
  out.height = source.width;
  const ctx = out.getContext('2d')!;
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
  return out;
}

/**
 * Detects either an A4/paper sheet on a surface ('page') or the tight printed/written
 * text region ('text'). 'auto' finds a clear paper sheet first; if the paper fills
 * the camera frame, it automatically crops cleanly around the text block.
 */
export function detectDocumentCorners(
  sourceCanvas: HTMLCanvasElement,
  mode: CropMode = 'auto'
): Quad {
  const pageQuad = detectPaperSheet(sourceCanvas);

  if (mode === 'page') {
    return pageQuad ?? fullMarginQuad(0.03);
  }

  if (mode === 'text') {
    const textQuad = detectTextBlock(sourceCanvas, pageQuad);
    return textQuad ?? pageQuad ?? fullMarginQuad(0.04);
  }

  if (pageQuad) {
    return pageQuad;
  }

  const textQuad = detectTextBlock(sourceCanvas, null);
  return textQuad ?? fullMarginQuad(0.03);
}

function fullMarginQuad(margin: number): Quad {
  return {
    tl: { x: margin, y: margin },
    tr: { x: 1 - margin, y: margin },
    br: { x: 1 - margin, y: 1 - margin },
    bl: { x: margin, y: 1 - margin },
  };
}

function detectPaperSheet(sourceCanvas: HTMLCanvasElement): Quad | null {
  const maxDim = 260;
  const scale = Math.min(1, maxDim / Math.max(sourceCanvas.width, sourceCanvas.height));
  const w = Math.max(48, Math.round(sourceCanvas.width * scale));
  const h = Math.max(48, Math.round(sourceCanvas.height * scale));

  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  const ctx = small.getContext('2d')!;
  ctx.drawImage(sourceCanvas, 0, 0, w, h);

  const rgba = ctx.getImageData(0, 0, w, h).data;
  const lum = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    lum[i] = Math.round(0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2]);
  }

  const borderRGB = estimateBorderMedianRGB(rgba, w, h);
  const borderLum = 0.299 * borderRGB[0] + 0.587 * borderRGB[1] + 0.114 * borderRGB[2];

  const r = Math.max(3, Math.round(Math.min(w, h) * 0.025));
  const closedLum = erodeGray(dilateGray(lum, w, h, r), w, h, r);

  const centerSamples: number[] = [];
  for (let y = Math.floor(h * 0.3); y < Math.floor(h * 0.7); y += 2) {
    for (let x = Math.floor(w * 0.3); x < Math.floor(w * 0.7); x += 2) {
      centerSamples.push(closedLum[y * w + x]);
    }
  }
  centerSamples.sort((a, b) => a - b);
  const centerLum = centerSamples[Math.floor(centerSamples.length / 2)] ?? 128;

  const masks: Uint8Array[] = [];

  if (centerLum - borderLum > 22) {
    const thresh = Math.round(borderLum + (centerLum - borderLum) * 0.45);
    const m = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) m[i] = closedLum[i] >= thresh ? 1 : 0;
    masks.push(m);
  }

  const distMap = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    const dr = rgba[idx] - borderRGB[0];
    const dg = rgba[idx + 1] - borderRGB[1];
    const db = rgba[idx + 2] - borderRGB[2];
    distMap[i] = Math.min(255, Math.round(Math.sqrt(dr * dr + dg * dg + db * db) * 0.75));
  }
  const closedDist = erodeGray(dilateGray(distMap, w, h, r), w, h, r);
  const distThresh = Math.max(24, computeOtsuThreshold(closedDist));
  const colorMask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) colorMask[i] = closedDist[i] >= distThresh ? 1 : 0;
  masks.push(colorMask);

  let best: { quad: Quad; score: number } | null = null;
  for (const mask of masks) {
    const cand = extractBestQuadFromMask(mask, w, h);
    if (cand && (!best || cand.score > best.score)) {
      best = cand;
    }
  }

  return best?.quad ?? null;
}

function detectTextBlock(
  sourceCanvas: HTMLCanvasElement,
  constrainQuad: Quad | null
): Quad | null {
  const maxDim = 480;
  const scale = Math.min(1, maxDim / Math.max(sourceCanvas.width, sourceCanvas.height));
  const w = Math.max(80, Math.round(sourceCanvas.width * scale));
  const h = Math.max(80, Math.round(sourceCanvas.height * scale));

  const work = document.createElement('canvas');
  work.width = w;
  work.height = h;
  const ctx = work.getContext('2d')!;
  ctx.drawImage(sourceCanvas, 0, 0, w, h);

  const src = ctx.getImageData(0, 0, w, h).data;
  const { data: bg } = buildIlluminationMap(work);

  const dropMap = new Uint8Array(w * h);
  const dropHist = new Int32Array(256);

  const padX = Math.max(4, Math.floor(w * 0.03));
  const padY = Math.max(4, Math.floor(h * 0.03));
  let validPixels = 0;

  for (let y = padY; y < h - padY; y++) {
    const ny = y / h;
    for (let x = padX; x < w - padX; x++) {
      const nx = x / w;
      if (constrainQuad && !isPointInQuad(nx, ny, constrainQuad)) continue;

      const idx = (y * w + x) * 4;
      const lum = 0.299 * src[idx] + 0.587 * src[idx + 1] + 0.114 * src[idx + 2];
      const bgLum = 0.299 * bg[idx] + 0.587 * bg[idx + 1] + 0.114 * bg[idx + 2];

      const drop = Math.max(0, Math.min(255, Math.round(bgLum - lum)));
      dropMap[y * w + x] = drop;
      dropHist[drop]++;
      validPixels++;
    }
  }

  if (validPixels < 100) return null;

  const targetRank = Math.floor(validPixels * 0.99);
  let acc = 0;
  let inkPeak = 40;
  for (let i = 0; i < 256; i++) {
    acc += dropHist[i];
    if (acc >= targetRank) {
      inkPeak = i;
      break;
    }
  }

  if (inkPeak < 18) return null;

  const dropThresh = Math.max(18, Math.min(52, Math.round(inkPeak * 0.34)));

  const cell = 8;
  const gw = Math.ceil(w / cell);
  const gh = Math.ceil(h / cell);
  const grid = new Uint8Array(gw * gh);

  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      let inkCount = 0;
      const yEnd = Math.min(h - padY, (gy + 1) * cell);
      const xEnd = Math.min(w - padX, (gx + 1) * cell);
      for (let y = Math.max(padY, gy * cell); y < yEnd; y++) {
        for (let x = Math.max(padX, gx * cell); x < xEnd; x++) {
          if (dropMap[y * w + x] >= dropThresh) inkCount++;
        }
      }
      if (inkCount >= 2) grid[gy * gw + gx] = 1;
    }
  }

  const clean = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      if (!grid[gy * gw + gx]) continue;
      let neighbors = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const ny = gy + dy;
        if (ny < 0 || ny >= gh) continue;
        for (let dx = -2; dx <= 2; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = gx + dx;
          if (nx < 0 || nx >= gw) continue;
          if (grid[ny * gw + nx]) neighbors++;
        }
      }
      if (neighbors >= 2) clean[gy * gw + gx] = 1;
    }
  }

  let minX = gw;
  let maxX = -1;
  let minY = gh;
  let maxY = -1;

  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      if (clean[gy * gw + gx]) {
        if (gx < minX) minX = gx;
        if (gx > maxX) maxX = gx;
        if (gy < minY) minY = gy;
        if (gy > maxY) maxY = gy;
      }
    }
  }

  if (maxX <= minX || maxY <= minY) return null;

  const marginX = 0.035;
  const marginY = 0.035;
  const x1 = Math.max(0.01, (minX * cell) / w - marginX);
  const x2 = Math.min(0.99, ((maxX + 1) * cell) / w + marginX);
  const y1 = Math.max(0.01, (minY * cell) / h - marginY);
  const y2 = Math.min(0.99, ((maxY + 1) * cell) / h + marginY);

  if (x2 - x1 < 0.14 || y2 - y1 < 0.14) return null;

  return {
    tl: { x: x1, y: y1 },
    tr: { x: x2, y: y1 },
    br: { x: x2, y: y2 },
    bl: { x: x1, y: y2 },
  };
}

/**
 * Perspective-warps the selected 4 corners into a flat, straightened canvas.
 */
export function warpDocument(
  sourceCanvas: HTMLCanvasElement,
  quad: Quad
): HTMLCanvasElement {
  const sw = sourceCanvas.width;
  const sh = sourceCanvas.height;

  const x0 = quad.tl.x * sw;
  const y0 = quad.tl.y * sh;
  const x1 = quad.tr.x * sw;
  const y1 = quad.tr.y * sh;
  const x2 = quad.br.x * sw;
  const y2 = quad.br.y * sh;
  const x3 = quad.bl.x * sw;
  const y3 = quad.bl.y * sh;

  const topW = Math.hypot(x1 - x0, y1 - y0);
  const botW = Math.hypot(x2 - x3, y2 - y3);
  const leftH = Math.hypot(x3 - x0, y3 - y0);
  const rightH = Math.hypot(x2 - x1, y2 - y1);

  let outW = Math.max(120, Math.round(Math.max(topW, botW)));
  let outH = Math.max(120, Math.round(Math.max(leftH, rightH)));

  const maxSide = 1600;
  if (Math.max(outW, outH) > maxSide) {
    const ratio = maxSide / Math.max(outW, outH);
    outW = Math.round(outW * ratio);
    outH = Math.round(outH * ratio);
  }

  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const dy3 = y0 - y1 + y2 - y3;

  const det = dx1 * dy2 - dx2 * dy1;
  let a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number;

  if (Math.abs(det) < 1e-6 || (Math.abs(dx3) < 1e-4 && Math.abs(dy3) < 1e-4)) {
    a = x1 - x0;
    b = x3 - x0;
    c = x0;
    d = y1 - y0;
    e = y3 - y0;
    f = y0;
    g = 0;
    h = 0;
  } else {
    g = (dx3 * dy2 - dx2 * dy3) / det;
    h = (dx1 * dy3 - dx3 * dy1) / det;
    a = x1 - x0 + g * x1;
    b = x3 - x0 + h * x3;
    c = x0;
    d = y1 - y0 + g * y1;
    e = y3 - y0 + h * y3;
    f = y0;
  }

  const srcCtx = sourceCanvas.getContext('2d')!;
  const srcData = srcCtx.getImageData(0, 0, sw, sh).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d')!;
  const outImg = outCtx.createImageData(outW, outH);
  const dst = outImg.data;

  const invW = 1 / Math.max(1, outW - 1);
  const invH = 1 / Math.max(1, outH - 1);

  for (let y = 0; y < outH; y++) {
    const t = y * invH;
    for (let x = 0; x < outW; x++) {
      const s = x * invW;
      const denom = g * s + h * t + 1;
      const u = (a * s + b * t + c) / denom;
      const v = (d * s + e * t + f) / denom;

      const ix = Math.floor(u);
      const iy = Math.floor(v);
      const outIdx = (y * outW + x) * 4;

      if (ix < 0 || iy < 0 || ix >= sw - 1 || iy >= sh - 1) {
        dst[outIdx] = 255;
        dst[outIdx + 1] = 255;
        dst[outIdx + 2] = 255;
        dst[outIdx + 3] = 255;
        continue;
      }

      const fx = u - ix;
      const fy = v - iy;
      const i00 = (iy * sw + ix) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + sw * 4;
      const i11 = i01 + 4;

      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      dst[outIdx] =
        srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11;
      dst[outIdx + 1] =
        srcData[i00 + 1] * w00 +
        srcData[i10 + 1] * w10 +
        srcData[i01 + 1] * w01 +
        srcData[i11 + 1] * w11;
      dst[outIdx + 2] =
        srcData[i00 + 2] * w00 +
        srcData[i10 + 2] * w10 +
        srcData[i01 + 2] * w01 +
        srcData[i11 + 2] * w11;
      dst[outIdx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

/**
 * Studio-grade document enhancement pipeline:
 * 1) Illumination & white-balance flattening (removes phone shadows & yellow cast)
 * 2) Chroma-protected ink darkening (pure white paper + crisp, rich ink)
 * 3) Noise-gated 3x3 unsharp mask (restores razor-sharp text edges)
 *
 * `darkness` ranges from -2 (lighter) to +2 (darker ink), default 0.
 */
export function applyScanFilter(
  warpedCanvas: HTMLCanvasElement,
  filter: ScanFilter,
  darkness = 0
): HTMLCanvasElement {
  const w = warpedCanvas.width;
  const h = warpedCanvas.height;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d')!;

  if (filter === 'original') {
    outCtx.drawImage(warpedCanvas, 0, 0);
    return outCanvas;
  }

  const srcCtx = warpedCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, w, h).data;
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;
  const total = w * h;

  // 1. AUTO COLOR: Safe white-balance + gentle levels + mild sharpening (great for IDs/photos)
  if (filter === 'enhance') {
    const rHist = new Int32Array(256);
    const gHist = new Int32Array(256);
    const bHist = new Int32Array(256);
    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      rHist[src[idx]]++;
      gHist[src[idx + 1]]++;
      bHist[src[idx + 2]]++;
    }

    const rLow = Math.max(0, findPercentile(rHist, total, 0.015) + Math.round(darkness * 5));
    const gLow = Math.max(0, findPercentile(gHist, total, 0.015) + Math.round(darkness * 5));
    const bLow = Math.max(0, findPercentile(bHist, total, 0.015) + Math.round(darkness * 5));

    const rHigh = Math.min(255, Math.max(rLow + 45, findPercentile(rHist, total, 0.985)));
    const gHigh = Math.min(255, Math.max(gLow + 45, findPercentile(gHist, total, 0.985)));
    const bHigh = Math.min(255, Math.max(bLow + 45, findPercentile(bHist, total, 0.985)));

    const gamma = Math.max(0.85, 1.15 + darkness * 0.14);
    const rLut = buildLevelsLUT(rLow, rHigh, gamma);
    const gLut = buildLevelsLUT(gLow, gHigh, gamma);
    const bLut = buildLevelsLUT(bLow, bHigh, gamma);

    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      dst[idx] = rLut[src[idx]];
      dst[idx + 1] = gLut[src[idx + 1]];
      dst[idx + 2] = bLut[src[idx + 2]];
      dst[idx + 3] = 255;
    }

    applyUnsharpMaskRGB(dst, w, h, 0.55, 5);
    outCtx.putImageData(outImg, 0, 0);
    return outCanvas;
  }

  // Illumination-normalized filters (Magic Doc, Dark Notes, Clean Gray, Crisp B&W)
  const { data: bg, paperFloor } = buildIlluminationMap(warpedCanvas);

  // 2. CRISP B&W: Normalize -> Sharpen thin strokes FIRST -> Smooth anti-aliased B&W curve
  if (filter === 'bw') {
    const inkBuf = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      const bgR = Math.max(bg[idx], paperFloor[0]);
      const bgG = Math.max(bg[idx + 1], paperFloor[1]);
      const bgB = Math.max(bg[idx + 2], paperFloor[2]);

      const nr = Math.min(255, (src[idx] * 255) / bgR);
      const ng = Math.min(255, (src[idx + 1] * 255) / bgG);
      const nb = Math.min(255, (src[idx + 2] * 255) / bgB);

      // Weight darkest channel so blue/red pens turn crisp black instead of fading
      const luma = 0.299 * nr + 0.587 * ng + 0.114 * nb;
      const minCh = nr < ng ? (nr < nb ? nr : nb) : ng < nb ? ng : nb;
      inkBuf[i] = Math.round(luma * 0.62 + minCh * 0.38);
    }

    // Sharpen before thresholding so thin pen strokes never break apart
    const sharpInk = unsharpMaskGray(inkBuf, w, h, 0.95, 4);

    const whiteCut = Math.min(242, Math.max(198, Math.round(224 + darkness * 7)));
    const blackCut = Math.max(110, whiteCut - 64);
    const bwLut = buildLevelsLUT(blackCut, whiteCut, 1.35);

    for (let i = 0; i < total; i++) {
      const v = bwLut[sharpInk[i]];
      const idx = i * 4;
      dst[idx] = v;
      dst[idx + 1] = v;
      dst[idx + 2] = v;
      dst[idx + 3] = 255;
    }

    outCtx.putImageData(outImg, 0, 0);
    return outCanvas;
  }

  // 3. CLEAN GRAY: Shadow-free smooth monochrome + crisp text sharpening
  if (filter === 'grayscale') {
    const whiteCut = Math.min(246, Math.max(216, Math.round(234 - darkness * 4)));
    const blackCut = Math.max(15, Math.round(36 + darkness * 10));
    const grayLut = buildLevelsLUT(blackCut, whiteCut, Math.max(1.15, 1.85 + darkness * 0.25));

    const grayBuf = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      const bgR = Math.max(bg[idx], paperFloor[0]);
      const bgG = Math.max(bg[idx + 1], paperFloor[1]);
      const bgB = Math.max(bg[idx + 2], paperFloor[2]);

      const nr = Math.min(255, (src[idx] * 255) / bgR);
      const ng = Math.min(255, (src[idx + 1] * 255) / bgG);
      const nb = Math.min(255, (src[idx + 2] * 255) / bgB);

      const luma = 0.299 * nr + 0.587 * ng + 0.114 * nb;
      const minCh = nr < ng ? (nr < nb ? nr : nb) : ng < nb ? ng : nb;
      grayBuf[i] = grayLut[Math.round(luma * 0.78 + minCh * 0.22)];
    }

    const sharpGray = unsharpMaskGray(grayBuf, w, h, 0.75, 4);
    for (let i = 0; i < total; i++) {
      const v = sharpGray[i];
      const idx = i * 4;
      dst[idx] = v;
      dst[idx + 1] = v;
      dst[idx + 2] = v;
      dst[idx + 3] = 255;
    }

    outCtx.putImageData(outImg, 0, 0);
    return outCanvas;
  }

  // 4. MAGIC DOC & 5. DARK NOTES: Chroma-preserving shadow removal + pure white paper + unsharp mask
  const isNotes = filter === 'notes';
  const blackPoint = Math.max(16, Math.round((isNotes ? 48 : 34) + darkness * 10));
  const whitePoint = Math.min(244, Math.max(210, Math.round((isNotes ? 225 : 231) - darkness * 4)));
  const gamma = Math.max(1.2, (isNotes ? 2.5 : 2.0) + darkness * 0.3);
  const satBoost = isNotes ? 1.15 : 1.24;
  const sharpenAmt = isNotes ? 1.05 : 0.8;

  const lumaLut = buildLevelsLUT(blackPoint, whitePoint, gamma);

  for (let i = 0; i < total; i++) {
    const idx = i * 4;
    const bgR = Math.max(bg[idx], paperFloor[0]);
    const bgG = Math.max(bg[idx + 1], paperFloor[1]);
    const bgB = Math.max(bg[idx + 2], paperFloor[2]);

    const nr = Math.min(255, (src[idx] * 255) / bgR);
    const ng = Math.min(255, (src[idx + 1] * 255) / bgG);
    const nb = Math.min(255, (src[idx + 2] * 255) / bgB);

    const maxCh = nr > ng ? (nr > nb ? nr : nb) : ng > nb ? ng : nb;
    const minCh = nr < ng ? (nr < nb ? nr : nb) : ng < nb ? ng : nb;
    const chroma = maxCh - minCh;
    const yOrig = 0.299 * nr + 0.587 * ng + 0.114 * nb;

    // Protect colored stamps, blue pen, and highlighters while cleaning neutral paper to #FFFFFF
    const chromaProtect = chroma <= 14 ? 0 : chroma >= 38 ? 1 : (chroma - 14) / 24;

    if (yOrig >= whitePoint && chromaProtect === 0) {
      dst[idx] = 255;
      dst[idx + 1] = 255;
      dst[idx + 2] = 255;
      dst[idx + 3] = 255;
      continue;
    }

    // Weight darkest channel slightly so blue/red pen ink gets crisp, deep contrast
    const inkIdx = Math.min(255, Math.max(0, Math.round(yOrig * 0.72 + minCh * 0.28)));
    const yNew = lumaLut[inkIdx];

    // Fade residual paper tint out smoothly as brightness approaches whitePoint
    const paperProximity = yOrig <= whitePoint - 20 ? 1 : Math.max(0, (whitePoint - yOrig) / 20);
    const colorKeep = Math.max(chromaProtect, paperProximity);
    const ratio = (yNew / Math.max(20, yOrig)) * satBoost * colorKeep;

    let outR = yNew + (nr - yOrig) * ratio;
    let outG = yNew + (ng - yOrig) * ratio;
    let outB = yNew + (nb - yOrig) * ratio;

    // Smooth blend to pure white for near-white low-chroma pixels (prevents blocky edges)
    if (yOrig >= whitePoint && chromaProtect > 0) {
      outR = 255 * (1 - chromaProtect) + outR * chromaProtect;
      outG = 255 * (1 - chromaProtect) + outG * chromaProtect;
      outB = 255 * (1 - chromaProtect) + outB * chromaProtect;
    }

    dst[idx] = clampByte(outR);
    dst[idx + 1] = clampByte(outG);
    dst[idx + 2] = clampByte(outB);
    dst[idx + 3] = 255;
  }

  applyUnsharpMaskRGB(dst, w, h, sharpenAmt, 4);
  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

/* --------------------- Sharpening & Illumination Helpers --------------------- */

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Fast, noise-gated 3x3 Gaussian unsharp mask on RGBA buffer (in-place).
 * Sharpens letter strokes while keeping flat paper 100% noise-free.
 */
function applyUnsharpMaskRGB(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  amount: number,
  threshold: number
): void {
  const src = new Uint8ClampedArray(data);
  const rowBytes = w * 4;

  for (let y = 1; y < h - 1; y++) {
    const row = y * rowBytes;
    const prev = row - rowBytes;
    const next = row + rowBytes;

    for (let x = 1; x < w - 1; x++) {
      const c = row + x * 4;
      const l = c - 4;
      const r = c + 4;
      const tl = prev + (x - 1) * 4;
      const tc = prev + x * 4;
      const tr = prev + (x + 1) * 4;
      const bl = next + (x - 1) * 4;
      const bc = next + x * 4;
      const br = next + (x + 1) * 4;

      for (let ch = 0; ch < 3; ch++) {
        const orig = src[c + ch];
        const blur =
          (src[tl + ch] +
            (src[tc + ch] << 1) +
            src[tr + ch] +
            (src[l + ch] << 1) +
            (orig << 2) +
            (src[r + ch] << 1) +
            src[bl + ch] +
            (src[bc + ch] << 1) +
            src[br + ch]) >>
          4;

        const diff = orig - blur;
        if (diff > threshold || diff < -threshold) {
          const val = orig + diff * amount;
          data[c + ch] = val < 0 ? 0 : val > 255 ? 255 : Math.round(val);
        }
      }
    }
  }
}

/**
 * Fast, noise-gated 3x3 Gaussian unsharp mask on a single-channel grayscale buffer.
 */
function unsharpMaskGray(
  src: Uint8Array,
  w: number,
  h: number,
  amount: number,
  threshold: number
): Uint8Array {
  const out = new Uint8Array(src);

  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    const prev = row - w;
    const next = row + w;

    for (let x = 1; x < w - 1; x++) {
      const c = row + x;
      const orig = src[c];
      const blur =
        (src[prev + x - 1] +
          (src[prev + x] << 1) +
          src[prev + x + 1] +
          (src[c - 1] << 1) +
          (orig << 2) +
          (src[c + 1] << 1) +
          src[next + x - 1] +
          (src[next + x] << 1) +
          src[next + x + 1]) >>
        4;

      const diff = orig - blur;
      if (diff > threshold || diff < -threshold) {
        const val = orig + diff * amount;
        out[c] = val < 0 ? 0 : val > 255 ? 255 : Math.round(val);
      }
    }
  }

  return out;
}

/**
 * Estimates smooth blank-paper lighting across the page (ignoring all ink/text)
 * using morphological dilation + 3-pass box blur (Gaussian approximation).
 */
function buildIlluminationMap(canvas: HTMLCanvasElement): {
  data: Uint8ClampedArray;
  paperFloor: [number, number, number];
} {
  const w = canvas.width;
  const h = canvas.height;

  const smallMax = 128;
  const scale = Math.min(1, smallMax / Math.max(w, h));
  const sw = Math.max(28, Math.round(w * scale));
  const sh = Math.max(28, Math.round(h * scale));

  const small = document.createElement('canvas');
  small.width = sw;
  small.height = sh;
  const sCtx = small.getContext('2d')!;
  sCtx.drawImage(canvas, 0, 0, sw, sh);

  const sImg = sCtx.getImageData(0, 0, sw, sh);
  const d = sImg.data;
  const n = sw * sh;

  const rCh = new Uint8Array(n);
  const gCh = new Uint8Array(n);
  const bCh = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const idx = i * 4;
    rCh[i] = d[idx];
    gCh[i] = d[idx + 1];
    bCh[i] = d[idx + 2];
  }

  // Dilate removes dark ink strokes; 3 box-blur passes yield a smooth shadow gradient
  const dilateR = Math.max(4, Math.round(Math.min(sw, sh) * 0.055));
  const blurR = 3;
  const rSmooth = boxBlurGray(
    boxBlurGray(boxBlurGray(dilateGray(rCh, sw, sh, dilateR), sw, sh, blurR), sw, sh, blurR),
    sw,
    sh,
    blurR
  );
  const gSmooth = boxBlurGray(
    boxBlurGray(boxBlurGray(dilateGray(gCh, sw, sh, dilateR), sw, sh, blurR), sw, sh, blurR),
    sw,
    sh,
    blurR
  );
  const bSmooth = boxBlurGray(
    boxBlurGray(boxBlurGray(dilateGray(bCh, sw, sh, dilateR), sw, sh, blurR), sw, sh, blurR),
    sw,
    sh,
    blurR
  );

  const rHist = new Int32Array(256);
  const gHist = new Int32Array(256);
  const bHist = new Int32Array(256);
  for (let i = 0; i < n; i++) {
    const idx = i * 4;
    d[idx] = rSmooth[i];
    d[idx + 1] = gSmooth[i];
    d[idx + 2] = bSmooth[i];
    d[idx + 3] = 255;
    rHist[rSmooth[i]]++;
    gHist[gSmooth[i]]++;
    bHist[bSmooth[i]]++;
  }
  sCtx.putImageData(sImg, 0, 0);

  // Floor prevents large dark graphics/photos from being over-brightened
  const paperFloor: [number, number, number] = [
    Math.max(45, Math.round(findPercentile(rHist, n, 0.88) * 0.52)),
    Math.max(45, Math.round(findPercentile(gHist, n, 0.88) * 0.52)),
    Math.max(45, Math.round(findPercentile(bHist, n, 0.88) * 0.52)),
  ];

  const full = document.createElement('canvas');
  full.width = w;
  full.height = h;
  const fCtx = full.getContext('2d')!;
  fCtx.imageSmoothingEnabled = true;
  fCtx.imageSmoothingQuality = 'high';
  fCtx.drawImage(small, 0, 0, w, h);

  return {
    data: fCtx.getImageData(0, 0, w, h).data,
    paperFloor,
  };
}

function buildLevelsLUT(blackPoint: number, whitePoint: number, gamma: number): Uint8Array {
  const lut = new Uint8Array(256);
  const span = Math.max(1, whitePoint - blackPoint);
  for (let i = 0; i < 256; i++) {
    if (i <= blackPoint) {
      lut[i] = 0;
    } else if (i >= whitePoint) {
      lut[i] = 255;
    } else {
      const t = (i - blackPoint) / span;
      lut[i] = Math.min(255, Math.max(0, Math.round(Math.pow(t, gamma) * 255)));
    }
  }
  return lut;
}

function findPercentile(hist: Int32Array, total: number, p: number): number {
  const target = Math.floor(total * p);
  let sum = 0;
  for (let i = 0; i < 256; i++) {
    sum += hist[i];
    if (sum >= target) return i;
  }
  return 255;
}

function boxBlurGray(src: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let cnt = 0;
      const x1 = Math.max(0, x - r);
      const x2 = Math.min(w - 1, x + r);
      for (let k = x1; k <= x2; k++) {
        sum += src[row + k];
        cnt++;
      }
      tmp[row + x] = Math.round(sum / cnt);
    }
  }

  for (let y = 0; y < h; y++) {
    const y1 = Math.max(0, y - r);
    const y2 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let cnt = 0;
      for (let k = y1; k <= y2; k++) {
        sum += tmp[k * w + x];
        cnt++;
      }
      out[y * w + x] = Math.round(sum / cnt);
    }
  }

  return out;
}

function dilateGray(src: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let maxV = 0;
      const x1 = Math.max(0, x - r);
      const x2 = Math.min(w - 1, x + r);
      for (let k = x1; k <= x2; k++) {
        if (src[row + k] > maxV) maxV = src[row + k];
      }
      tmp[row + x] = maxV;
    }
  }

  for (let y = 0; y < h; y++) {
    const y1 = Math.max(0, y - r);
    const y2 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      let maxV = 0;
      for (let k = y1; k <= y2; k++) {
        if (tmp[k * w + x] > maxV) maxV = tmp[k * w + x];
      }
      out[y * w + x] = maxV;
    }
  }
  return out;
}

function erodeGray(src: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let minV = 255;
      const x1 = Math.max(0, x - r);
      const x2 = Math.min(w - 1, x + r);
      for (let k = x1; k <= x2; k++) {
        if (src[row + k] < minV) minV = src[row + k];
      }
      tmp[row + x] = minV;
    }
  }

  for (let y = 0; y < h; y++) {
    const y1 = Math.max(0, y - r);
    const y2 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      let minV = 255;
      for (let k = y1; k <= y2; k++) {
        if (tmp[k * w + x] < minV) minV = tmp[k * w + x];
      }
      out[y * w + x] = minV;
    }
  }
  return out;
}

/* --------------------- Geometry Helpers --------------------- */

function extractBestQuadFromMask(
  mask: Uint8Array,
  w: number,
  h: number
): { quad: Quad; score: number } | null {
  const visited = new Uint8Array(w * h);
  const totalPixels = w * h;
  const cxTarget = w / 2;
  const cyTarget = h / 2;
  const queue = new Int32Array(w * h);

  let best: { quad: Quad; score: number } | null = null;

  for (let start = 0; start < totalPixels; start++) {
    if (mask[start] === 0 || visited[start]) continue;

    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    visited[start] = 1;

    let count = 0;
    let sumX = 0;
    let sumY = 0;
    let touchesCenter = false;
    let borderTouches = 0;
    const boundary: Point[] = [];

    while (head < tail) {
      const idx = queue[head++];
      const x = idx % w;
      const y = (idx - x) / w;
      count++;
      sumX += x;
      sumY += y;

      if (Math.abs(x - cxTarget) <= 4 && Math.abs(y - cyTarget) <= 4) {
        touchesCenter = true;
      }
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        borderTouches++;
      }

      let isEdge = false;
      const neighbors = [
        x > 0 ? idx - 1 : -1,
        x < w - 1 ? idx + 1 : -1,
        y > 0 ? idx - w : -1,
        y < h - 1 ? idx + w : -1,
      ];

      for (const n of neighbors) {
        if (n === -1 || mask[n] === 0) {
          isEdge = true;
        } else if (!visited[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }

      if (isEdge) boundary.push({ x, y });
    }

    const areaRatio = count / totalPixels;
    if (areaRatio < 0.16 || areaRatio > 0.94) continue;

    if (borderTouches / (2 * (w + h)) > 0.45) continue;

    const hull = convexHull(boundary);
    if (hull.length < 4) continue;

    const hullArea = polygonArea(hull);
    if (hullArea <= 0) continue;

    const solidity = count / hullArea;
    if (solidity < 0.78) continue;

    const quadPts = reduceHullToQuad(hull);
    const quadArea = polygonArea(quadPts);
    if (quadArea / totalPixels < 0.16) continue;

    const ordered = orderQuadCorners(
      quadPts.map((p) => ({
        x: Math.min(0.99, Math.max(0.01, p.x / w)),
        y: Math.min(0.99, Math.max(0.01, p.y / h)),
      }))
    );

    if (!isSaneDocumentQuad(ordered)) continue;

    const distFromCenter =
      Math.hypot(sumX / count - cxTarget, sumY / count - cyTarget) /
      Math.hypot(cxTarget, cyTarget);

    const score =
      solidity * 2.5 +
      (touchesCenter ? 1.4 : 0) +
      (1 - distFromCenter) * 1.0 +
      Math.min(0.9, areaRatio);

    if (!best || score > best.score) {
      best = { quad: ordered, score };
    }
  }

  return best;
}

function isSaneDocumentQuad(q: Quad): boolean {
  const pts = [q.tl, q.tr, q.br, q.bl];
  for (let i = 0; i < 4; i++) {
    const prev = pts[(i + 3) % 4];
    const curr = pts[i];
    const next = pts[(i + 1) % 4];

    const v1x = prev.x - curr.x;
    const v1y = prev.y - curr.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);

    if (len1 < 0.18 || len2 < 0.18) return false;

    const cos = (v1x * v2x + v1y * v2y) / (len1 * len2);
    if (Math.abs(cos) > 0.72) return false;
  }
  return true;
}

function isPointInQuad(px: number, py: number, q: Quad): boolean {
  const pts = [q.tl, q.tr, q.br, q.bl];
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    const cross = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x);
    if (cross < 0) return false;
  }
  return true;
}

function computeOtsuThreshold(values: Uint8Array): number {
  const hist = new Int32Array(256);
  for (let i = 0; i < values.length; i++) hist[values[i]]++;

  const total = values.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];

  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let threshold = 128;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;

    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const betweenVar = wB * wF * (mB - mF) * (mB - mF);
    if (betweenVar > maxVar) {
      maxVar = betweenVar;
      threshold = t;
    }
  }
  return threshold;
}

function estimateBorderMedianRGB(
  rgba: Uint8ClampedArray,
  w: number,
  h: number
): [number, number, number] {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const margin = 4;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < margin || x >= w - margin || y < margin || y >= h - margin) {
        const idx = (y * w + x) * 4;
        rs.push(rgba[idx]);
        gs.push(rgba[idx + 1]);
        bs.push(rgba[idx + 2]);
      }
    }
  }

  rs.sort((a, b) => a - b);
  gs.sort((a, b) => a - b);
  bs.sort((a, b) => a - b);
  const mid = Math.floor(rs.length / 2);
  return [rs[mid] ?? 0, gs[mid] ?? 0, bs[mid] ?? 0];
}

function convexHull(points: Point[]): Point[] {
  if (points.length <= 3) return points;
  const sorted = [...points].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const cross = (o: Point, a: Point, b: Point) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: Point[] = [];
  for (const p of sorted) {
    while (
      lower.length >= 2 &&
      cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0
    ) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: Point[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (
      upper.length >= 2 &&
      cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0
    ) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function polygonArea(pts: Point[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    area += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
  }
  return Math.abs(area) / 2;
}

function reduceHullToQuad(hull: Point[]): Point[] {
  const pts = [...hull];
  while (pts.length > 4) {
    let minIdx = 0;
    let minArea = Infinity;
    const n = pts.length;

    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n];
      const curr = pts[i];
      const next = pts[(i + 1) % n];
      const triArea =
        Math.abs(
          prev.x * (curr.y - next.y) +
            curr.x * (next.y - prev.y) +
            next.x * (prev.y - curr.y)
        ) / 2;
      if (triArea < minArea) {
        minArea = triArea;
        minIdx = i;
      }
    }
    pts.splice(minIdx, 1);
  }
  return pts;
}

function orderQuadCorners(pts: Point[]): Quad {
  const cx = (pts[0].x + pts[1].x + pts[2].x + pts[3].x) / 4;
  const cy = (pts[0].y + pts[1].y + pts[2].y + pts[3].y) / 4;

  const ordered = [...pts].sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx)
  );

  let tlIdx = 0;
  let minSum = Infinity;
  for (let i = 0; i < 4; i++) {
    const s = ordered[i].x + ordered[i].y;
    if (s < minSum) {
      minSum = s;
      tlIdx = i;
    }
  }

  return {
    tl: ordered[tlIdx],
    tr: ordered[(tlIdx + 1) % 4],
    br: ordered[(tlIdx + 2) % 4],
    bl: ordered[(tlIdx + 3) % 4],
  };
}