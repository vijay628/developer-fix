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
  | 'magic'
  | 'bw'
  | 'grayscale'
  | 'lighten'
  | 'ink'
  | 'original';

export const SCAN_FILTERS: { id: ScanFilter; label: string; hint: string }[] = [
  { id: 'magic', label: 'Magic Color', hint: 'White paper, vivid ink' },
  { id: 'bw', label: 'Crisp B&W', hint: 'Shadow-free laser look' },
  { id: 'grayscale', label: 'Clean Gray', hint: 'Smooth monochrome' },
  { id: 'lighten', label: 'Lighten', hint: 'Brightens dim photos' },
  { id: 'ink', label: 'Ink Boost', hint: 'Deepens faint text' },
  { id: 'original', label: 'Original', hint: 'No filter' },
];

/**
 * Rotates a canvas 90 degrees clockwise.
 */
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
 * Detects either the full tilted document sheet ('page') or tight text block ('text').
 * 'auto' tries sheet detection first and falls back to text-area detection.
 */
export function detectDocumentCorners(
  sourceCanvas: HTMLCanvasElement,
  mode: CropMode = 'auto'
): Quad {
  const maxDim = 240;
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

  if (mode === 'auto' || mode === 'page') {
    const pageQuad = detectPaperSheetQuad(rgba, lum, w, h);
    if (pageQuad) return pageQuad;
    if (mode === 'page') return defaultInsetQuad();
  }

  const textQuad = detectTextRegionQuad(lum, w, h);
  if (textQuad) return textQuad;

  return defaultInsetQuad();
}

function defaultInsetQuad(): Quad {
  return {
    tl: { x: 0.06, y: 0.06 },
    tr: { x: 0.94, y: 0.06 },
    br: { x: 0.94, y: 0.94 },
    bl: { x: 0.06, y: 0.94 },
  };
}

/**
 * Finds the tilted 4-corner quadrilateral of a paper sheet using morphological closing
 * (erases text inside the paper) + Otsu & border-color masks + convex hull reduction.
 */
function detectPaperSheetQuad(
  rgba: Uint8ClampedArray,
  lum: Uint8Array,
  w: number,
  h: number
): Quad | null {
  // Morphological close (dilate then erode x2) wipes dark text on light paper
  let closed = dilate(lum, w, h, 2);
  closed = dilate(closed, w, h, 2);
  closed = erode(closed, w, h, 2);
  closed = erode(closed, w, h, 2);

  // Candidate Mask 1: Otsu threshold on bright paper vs darker background
  const otsuT = computeOtsuThreshold(closed);
  const brightMask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    brightMask[i] = closed[i] >= otsuT ? 1 : 0;
  }

  // Candidate Mask 2: Color distance from the outer border median (works on colored desks)
  const bgColor = estimateBorderMedianRGB(rgba, w, h);
  const distMap = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    const dr = rgba[idx] - bgColor[0];
    const dg = rgba[idx + 1] - bgColor[1];
    const db = rgba[idx + 2] - bgColor[2];
    const dist = Math.sqrt(dr * dr + dg * dg + db * db);
    distMap[i] = Math.min(255, Math.round(dist * 0.7));
  }
  const closedDist = erode(dilate(distMap, w, h, 2), w, h, 2);
  const distT = Math.max(20, computeOtsuThreshold(closedDist));
  const colorMask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    colorMask[i] = closedDist[i] >= distT ? 1 : 0;
  }

  const cand1 = extractBestQuadFromMask(brightMask, w, h);
  const cand2 = extractBestQuadFromMask(colorMask, w, h);

  if (cand1 && cand2) {
    return cand1.score >= cand2.score ? cand1.quad : cand2.quad;
  }
  return cand1?.quad ?? cand2?.quad ?? null;
}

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
    let borderTouchCount = 0;
    const boundary: Point[] = [];

    while (head < tail) {
      const idx = queue[head++];
      const x = idx % w;
      const y = (idx - x) / w;
      count++;
      sumX += x;
      sumY += y;

      if (Math.abs(x - cxTarget) <= 3 && Math.abs(y - cyTarget) <= 3) {
        touchesCenter = true;
      }
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        borderTouchCount++;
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

      if (isEdge) {
        boundary.push({ x, y });
      }
    }

    const areaRatio = count / totalPixels;
    if (areaRatio < 0.12 || areaRatio > 0.93) continue;

    // Skip background-hugging blobs that cover most of the image perimeter
    const perimeterRatio = borderTouchCount / (2 * (w + h));
    if (perimeterRatio > 0.55) continue;

    const hull = convexHull(boundary);
    if (hull.length < 4) continue;

    const hullArea = polygonArea(hull);
    if (hullArea <= 0) continue;

    const solidity = count / hullArea;
    if (solidity < 0.72) continue;

    const quadPts = reduceHullToQuad(hull);
    const quadAreaRatio = polygonArea(quadPts) / totalPixels;
    if (quadAreaRatio < 0.12) continue;

    const meanX = sumX / count;
    const meanY = sumY / count;
    const distFromCenter =
      Math.hypot(meanX - cxTarget, meanY - cyTarget) / Math.hypot(cxTarget, cyTarget);

    const score =
      solidity * 2.2 +
      (touchesCenter ? 1.2 : 0) +
      (1 - distFromCenter) * 1.0 +
      Math.min(0.8, areaRatio);

    if (!best || score > best.score) {
      const normalized = quadPts.map((p) => ({
        x: Math.min(0.99, Math.max(0.01, p.x / w)),
        y: Math.min(0.99, Math.max(0.01, p.y / h)),
      }));
      best = { quad: orderQuadCorners(normalized), score };
    }
  }

  return best;
}

/**
 * Grid-based text-density detector for zoomed-in pages or "Text Area" mode.
 * Ignores isolated background noise by requiring clustered high-contrast strokes.
 */
function detectTextRegionQuad(lum: Uint8Array, w: number, h: number): Quad | null {
  const grad = new Float32Array(w * h);
  let sum = 0;
  let sqSum = 0;
  let cnt = 0;

  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const gx =
        -lum[row - w + x - 1] +
        lum[row - w + x + 1] -
        2 * lum[row + x - 1] +
        2 * lum[row + x + 1] -
        lum[row + w + x - 1] +
        lum[row + w + x + 1];
      const gy =
        -lum[row - w + x - 1] -
        2 * lum[row - w + x] -
        lum[row - w + x + 1] +
        lum[row + w + x - 1] +
        2 * lum[row + w + x] +
        lum[row + w + x + 1];
      const mag = Math.abs(gx) + Math.abs(gy);
      grad[row + x] = mag;
      sum += mag;
      sqSum += mag * mag;
      cnt++;
    }
  }

  const mean = sum / Math.max(1, cnt);
  const std = Math.sqrt(Math.max(0, sqSum / Math.max(1, cnt) - mean * mean));
  const edgeThresh = Math.max(75, mean + 1.15 * std);

  const cellSize = 6;
  const gw = Math.ceil(w / cellSize);
  const gh = Math.ceil(h / cellSize);
  const grid = new Uint8Array(gw * gh);

  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      let strong = 0;
      const yEnd = Math.min(h - 1, (gy + 1) * cellSize);
      const xEnd = Math.min(w - 1, (gx + 1) * cellSize);
      for (let y = Math.max(1, gy * cellSize); y < yEnd; y++) {
        for (let x = Math.max(1, gx * cellSize); x < xEnd; x++) {
          if (grad[y * w + x] >= edgeThresh) strong++;
        }
      }
      if (strong >= 4) {
        grid[gy * gw + gx] = 1;
      }
    }
  }

  // Remove isolated single-cell noise specks
  const clean = new Uint8Array(gw * gh);
  for (let gy = 1; gy < gh - 1; gy++) {
    for (let gx = 1; gx < gw - 1; gx++) {
      if (!grid[gy * gw + gx]) continue;
      let neighbors = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (grid[(gy + dy) * gw + (gx + dx)]) neighbors++;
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

  const pad = 0.03;
  const x1 = Math.max(0.01, (minX * cellSize) / w - pad);
  const x2 = Math.min(0.99, ((maxX + 1) * cellSize) / w + pad);
  const y1 = Math.max(0.01, (minY * cellSize) / h - pad);
  const y2 = Math.min(0.99, ((maxY + 1) * cellSize) / h + pad);

  if (x2 - x1 < 0.15 || y2 - y1 < 0.15) return null;

  return {
    tl: { x: x1, y: y1 },
    tr: { x: x2, y: y1 },
    br: { x: x2, y: y2 },
    bl: { x: x1, y: y2 },
  };
}

/**
 * Step 1 of export: Perspective-warps the selected 4 corners into a flat, straightened canvas.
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
 * Step 2 of export: Applies shadow-removing document filters using a fast
 * 2D Integral Image so uneven lighting across a page is flattened evenly.
 */
export function applyScanFilter(
  warpedCanvas: HTMLCanvasElement,
  filter: ScanFilter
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
  const srcImg = srcCtx.getImageData(0, 0, w, h);
  const src = srcImg.data;
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  // Build luminance array + 2D integral image for O(1) local background lookup
  const gray = new Float32Array(w * h);
  const iw = w + 1;
  const integral = new Float64Array(iw * (h + 1));

  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    const rowOff = y * w;
    const intRow = (y + 1) * iw;
    const prevRow = y * iw;

    for (let x = 0; x < w; x++) {
      const idx = (rowOff + x) * 4;
      const g = 0.299 * src[idx] + 0.587 * src[idx + 1] + 0.114 * src[idx + 2];
      gray[rowOff + x] = g;
      rowSum += g;
      integral[intRow + x + 1] = integral[prevRow + x + 1] + rowSum;
    }
  }

  const radius = Math.max(14, Math.min(42, Math.round(Math.min(w, h) / 28)));

  for (let y = 0; y < h; y++) {
    const y1 = Math.max(0, y - radius);
    const y2 = Math.min(h - 1, y + radius);
    const y1Off = y1 * iw;
    const y2Off = (y2 + 1) * iw;

    for (let x = 0; x < w; x++) {
      const x1 = Math.max(0, x - radius);
      const x2 = Math.min(w - 1, x + radius);
      const area = (x2 - x1 + 1) * (y2 - y1 + 1);
      const sum =
        integral[y2Off + (x2 + 1)] -
        integral[y1Off + (x2 + 1)] -
        integral[y2Off + x1] +
        integral[y1Off + x1];
      const localMean = sum / area;

      const pIdx = y * w + x;
      const idx = pIdx * 4;
      const r = src[idx];
      const g = src[idx + 1];
      const b = src[idx + 2];
      const lumVal = gray[pIdx];

      let or = r;
      let og = g;
      let ob = b;

      if (filter === 'magic') {
        // Normalize uneven shadows to crisp white while preserving color ink & stamps
        const bg = Math.max(localMean, 75);
        const gain = Math.min(2.3, 248 / bg);
        or = clampByte((r * gain - 135) * 1.32 + 150);
        og = clampByte((g * gain - 135) * 1.32 + 150);
        ob = clampByte((b * gain - 135) * 1.32 + 150);
      } else if (filter === 'bw') {
        // Adaptive anti-aliased B&W: wipes shadows completely, keeps crisp text
        const diff = localMean - lumVal;
        const thresh = localMean * 0.08 + 7;
        const v = diff <= thresh ? 255 : clampByte(255 - (diff - thresh) * 11);
        or = v;
        og = v;
        ob = v;
      } else if (filter === 'grayscale') {
        // Shadow-flattened smooth grayscale
        const bg = Math.max(localMean, 65);
        const norm = (lumVal / bg) * 240;
        const v = clampByte((norm - 128) * 1.28 + 138);
        or = v;
        og = v;
        ob = v;
      } else if (filter === 'lighten') {
        // Soft natural brightening for dim photos, certificates, and IDs
        const bg = Math.max(localMean, 85);
        const softGain = 1 + (Math.min(1.8, 235 / bg) - 1) * 0.55;
        or = clampByte(Math.pow(Math.min(1, (r * softGain) / 255), 0.86) * 255);
        og = clampByte(Math.pow(Math.min(1, (g * softGain) / 255), 0.86) * 255);
        ob = clampByte(Math.pow(Math.min(1, (b * softGain) / 255), 0.86) * 255);
      } else if (filter === 'ink') {
        // Aggressive boost for faint pencil, faded receipts, and old notes
        const diff = localMean - lumVal;
        const thresh = localMean * 0.045 + 4;
        const v = diff <= thresh ? 255 : clampByte(255 - (diff - thresh) * 16);
        or = v;
        og = v;
        ob = v;
      }

      dst[idx] = or;
      dst[idx + 1] = og;
      dst[idx + 2] = ob;
      dst[idx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

export function warpAndFilterDocument(
  sourceCanvas: HTMLCanvasElement,
  quad: Quad,
  filter: ScanFilter
): HTMLCanvasElement {
  return applyScanFilter(warpDocument(sourceCanvas, quad), filter);
}

/* --------------------- Geometry & Image Helpers --------------------- */

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function dilate(src: Uint8Array, w: number, h: number, r: number): Uint8Array {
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

function erode(src: Uint8Array, w: number, h: number, r: number): Uint8Array {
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