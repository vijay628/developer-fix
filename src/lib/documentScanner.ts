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

export type ScanFilter = 'magic' | 'bw' | 'original';

/**
 * Automatically detects the document sheet or text-dense area
 * and returns 4 normalized corner coordinates (0..1).
 */
export function detectDocumentCorners(sourceCanvas: HTMLCanvasElement): Quad {
  const maxDim = 300;
  const scale = Math.min(1, maxDim / Math.max(sourceCanvas.width, sourceCanvas.height));
  const w = Math.max(40, Math.round(sourceCanvas.width * scale));
  const h = Math.max(40, Math.round(sourceCanvas.height * scale));

  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  const ctx = small.getContext('2d')!;
  ctx.drawImage(sourceCanvas, 0, 0, w, h);

  const { data } = ctx.getImageData(0, 0, w, h);
  const lum = new Float32Array(w * h);

  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    lum[i] = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
  }

  // Strategy 1: Bright document sheet resting on a darker surface (desk/table)
  let borderSum = 0;
  let borderCount = 0;
  let centerSum = 0;
  let centerCount = 0;

  const bx = Math.max(2, Math.floor(w * 0.06));
  const by = Math.max(2, Math.floor(h * 0.06));

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const val = lum[y * w + x];
      if (x < bx || x >= w - bx || y < by || y >= h - by) {
        borderSum += val;
        borderCount++;
      } else if (x > w * 0.25 && x < w * 0.75 && y > h * 0.25 && y < h * 0.75) {
        centerSum += val;
        centerCount++;
      }
    }
  }

  const borderMean = borderSum / Math.max(1, borderCount);
  const centerMean = centerSum / Math.max(1, centerCount);

  if (centerMean - borderMean > 22) {
    const thresh = borderMean + (centerMean - borderMean) * 0.48;
    const rowCounts = new Int32Array(h);
    const colCounts = new Int32Array(w);

    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        if (lum[y * w + x] >= thresh) {
          rowCounts[y]++;
          colCounts[x]++;
        }
      }
    }

    const box = boundsFromProjections(rowCounts, colCounts, w, h, 0.18, 0.01);
    if (box) return box;
  }

  // Strategy 2: Text / content block detection via edge gradients
  const grad = new Float32Array(w * h);
  let gSum = 0;
  let gSqSum = 0;
  let gCount = 0;

  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const gx = Math.abs(lum[y * w + (x + 1)] - lum[y * w + (x - 1)]);
      const gy = Math.abs(lum[(y + 1) * w + x] - lum[(y - 1) * w + x]);
      const mag = gx + gy;
      grad[y * w + x] = mag;
      gSum += mag;
      gSqSum += mag * mag;
      gCount++;
    }
  }

  const gMean = gSum / Math.max(1, gCount);
  const gStd = Math.sqrt(Math.max(0, gSqSum / Math.max(1, gCount) - gMean * gMean));
  const edgeThresh = Math.max(24, gMean + 1.25 * gStd);

  const rowEdges = new Int32Array(h);
  const colEdges = new Int32Array(w);

  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      if (grad[y * w + x] >= edgeThresh) {
        rowEdges[y]++;
        colEdges[x]++;
      }
    }
  }

  const textBox = boundsFromProjections(rowEdges, colEdges, w, h, 0.12, 0.035);
  if (textBox) return textBox;

  // Fallback: slight inset frame
  return {
    tl: { x: 0.06, y: 0.06 },
    tr: { x: 0.94, y: 0.06 },
    br: { x: 0.94, y: 0.94 },
    bl: { x: 0.06, y: 0.94 },
  };
}

function boundsFromProjections(
  rowCounts: Int32Array,
  colCounts: Int32Array,
  w: number,
  h: number,
  peakRatio: number,
  padding: number
): Quad | null {
  let maxRow = 0;
  let maxCol = 0;
  for (let y = 0; y < h; y++) if (rowCounts[y] > maxRow) maxRow = rowCounts[y];
  for (let x = 0; x < w; x++) if (colCounts[x] > maxCol) maxCol = colCounts[x];

  if (maxRow < 4 || maxCol < 4) return null;

  const rowCut = maxRow * peakRatio;
  const colCut = maxCol * peakRatio;

  let top = 0;
  while (top < h && rowCounts[top] < rowCut) top++;
  let bottom = h - 1;
  while (bottom > top && rowCounts[bottom] < rowCut) bottom--;

  let left = 0;
  while (left < w && colCounts[left] < colCut) left++;
  let right = w - 1;
  while (right > left && colCounts[right] < colCut) right--;

  const minX = Math.max(0.01, left / w - padding);
  const maxX = Math.min(0.99, right / w + padding);
  const minY = Math.max(0.01, top / h - padding);
  const maxY = Math.min(0.99, bottom / h + padding);

  // Reject degenerate tiny crops
  if (maxX - minX < 0.2 || maxY - minY < 0.2) return null;

  return {
    tl: { x: minX, y: minY },
    tr: { x: maxX, y: minY },
    br: { x: maxX, y: maxY },
    bl: { x: minX, y: maxY },
  };
}

/**
 * Perspective-warps the selected 4 corners into a flat, straightened document
 * and applies the chosen scan filter.
 */
export function warpAndFilterDocument(
  sourceCanvas: HTMLCanvasElement,
  quad: Quad,
  filter: ScanFilter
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

  let outW = Math.max(100, Math.round(Math.max(topW, botW)));
  let outH = Math.max(100, Math.round(Math.max(leftH, rightH)));

  // Cap output resolution to keep mobile RAM & speed snappy
  const maxSide = 1800;
  if (Math.max(outW, outH) > maxSide) {
    const ratio = maxSide / Math.max(outW, outH);
    outW = Math.round(outW * ratio);
    outH = Math.round(outH * ratio);
  }

  // Exact unit-square-to-quad homography coefficients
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

      // Bilinear interpolation for sharp text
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

      let r = srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11;
      let gr =
        srcData[i00 + 1] * w00 +
        srcData[i10 + 1] * w10 +
        srcData[i01 + 1] * w01 +
        srcData[i11 + 1] * w11;
      let bl =
        srcData[i00 + 2] * w00 +
        srcData[i10 + 2] * w10 +
        srcData[i01 + 2] * w01 +
        srcData[i11 + 2] * w11;

      if (filter === 'magic') {
        // Whiten paper background while keeping ink & stamps vivid
        r = Math.min(255, Math.max(0, (r - 18) * 1.28));
        gr = Math.min(255, Math.max(0, (gr - 18) * 1.28));
        bl = Math.min(255, Math.max(0, (bl - 18) * 1.28));
      } else if (filter === 'bw') {
        // Crisp high-contrast black & white document look
        const gray = 0.299 * r + 0.587 * gr + 0.114 * bl;
        const crisp = Math.min(255, Math.max(0, (gray - 128) * 2.4 + 148));
        r = crisp;
        gr = crisp;
        bl = crisp;
      }

      dst[outIdx] = r;
      dst[outIdx + 1] = gr;
      dst[outIdx + 2] = bl;
      dst[outIdx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}