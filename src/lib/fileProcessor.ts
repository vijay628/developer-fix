import { PDFDocument } from 'pdf-lib';

export type SizeUnit = 'KB' | 'MB';

export function toBytes(value: number, unit: SizeUnit): number {
  return unit === 'MB' ? value * 1024 * 1024 : value * 1024;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Compresses a canvas to a JPEG Blob under targetBytes using binary search.
 */
async function compressCanvasToTarget(
  sourceCanvas: HTMLCanvasElement,
  targetBytes: number
): Promise<Blob> {
  let scale = 1.0;
  let bestBlob: Blob | null = null;

  // Outer loop: downscale dimensions if quality alone cannot hit targetBytes
  for (let attempt = 0; attempt < 5; attempt++) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(100, Math.floor(sourceCanvas.width * scale));
    canvas.height = Math.max(100, Math.floor(sourceCanvas.height * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(sourceCanvas, 0, 0, canvas.width, canvas.height);

    let minQ = 0.05;
    let maxQ = 0.95;

    // Inner loop: binary search on JPEG quality (7 iterations = ~1% precision)
    for (let i = 0; i < 7; i++) {
      const midQ = (minQ + maxQ) / 2;
      const blob = await new Promise<Blob>((resolve) =>
        canvas.toBlob((b) => resolve(b!), 'image/jpeg', midQ)
      );

      if (blob.size <= targetBytes) {
        bestBlob = blob;
        minQ = midQ; // Try higher quality while staying under target
      } else {
        maxQ = midQ; // Reduce quality
      }
    }

    if (bestBlob && bestBlob.size <= targetBytes) {
      return bestBlob;
    }

    // Even at minimum quality it's too large -> shrink resolution by 25%
    scale *= 0.75;
  }

  // Fallback: return smallest achievable JPEG
  return new Promise<Blob>((resolve) =>
    sourceCanvas.toBlob((b) => resolve(b!), 'image/jpeg', 0.05)
  );
}

/**
 * Compress an Image file to an exact KB/MB target.
 */
export async function compressImageToTarget(
  file: File,
  targetValue: number,
  unit: SizeUnit
): Promise<Blob> {
  const targetBytes = toBytes(targetValue, unit);
  const img = await createImageBitmap(file);

  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0);

  return compressCanvasToTarget(canvas, targetBytes);
}

/**
 * Compress a PDF to an exact KB/MB target by rasterizing pages and
 * budgeting bytes per page.
 */
export async function compressPdfToTarget(
  file: File,
  targetValue: number,
  unit: SizeUnit,
  onProgress?: (percent: number) => void
): Promise<Blob> {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const numPages = pdf.numPages;

  // Reserve ~12% for PDF structural overhead
  const totalBudget = toBytes(targetValue, unit) * 0.88;
  const perPageBudget = Math.max(8 * 1024, Math.floor(totalBudget / numPages));

  const newPdf = await PDFDocument.create();

  for (let i = 1; i <= numPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 1.5 });

    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d')!;

    await page.render({ canvasContext: ctx, viewport, canvas }).promise;

    const jpgBlob = await compressCanvasToTarget(canvas, perPageBudget);
    const jpgBytes = await jpgBlob.arrayBuffer();
    const jpgImage = await newPdf.embedJpg(jpgBytes);

    const newPage = newPdf.addPage([viewport.width, viewport.height]);
    newPage.drawImage(jpgImage, {
      x: 0,
      y: 0,
      width: viewport.width,
      height: viewport.height,
    });

    onProgress?.(Math.round((i / numPages) * 100));
  }

  const pdfBytes = await newPdf.save();
  return new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
}

export type PageSizeKey = 'a4' | 'letter' | 'legal';

const PAGE_DIMENSIONS: Record<PageSizeKey, [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
  legal: [612, 1008],
};

/**
 * Resize an image by pixel dimensions and optionally compress to an exact KB/MB target.
 */
export async function resizeAndCompressImage(
  file: File,
  options: {
    width?: number;
    height?: number;
    targetValue?: number;
    unit?: SizeUnit;
  }
): Promise<Blob> {
  const img = await createImageBitmap(file);
  const targetW = options.width && options.width > 0 ? options.width : img.width;
  const targetH = options.height && options.height > 0 ? options.height : img.height;

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  if (options.targetValue && options.unit) {
    return compressCanvasToTarget(canvas, toBytes(options.targetValue, options.unit));
  }

  return new Promise<Blob>((resolve) =>
    canvas.toBlob((b) => resolve(b!), 'image/jpeg', 0.92)
  );
}

/**
 * Convert all PDF pages to JPG. Returns a single .jpg for 1-page PDFs or a .zip for multi-page PDFs.
 */
export async function convertPdfToJpgs(
  file: File,
  scale = 2.0,
  onProgress?: (percent: number) => void
): Promise<{ blob: Blob; filename: string; pageCount: number }> {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const numPages = pdf.numPages;
  const baseName = file.name.replace(/\.pdf$/i, '');

  const renderPageToBlob = async (pageNum: number): Promise<Blob> => {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d')!;
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;

    return new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b!), 'image/jpeg', 0.92)
    );
  };

  if (numPages === 1) {
    const blob = await renderPageToBlob(1);
    onProgress?.(100);
    return { blob, filename: `${baseName}-page-1.jpg`, pageCount: 1 };
  }

  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();

  for (let i = 1; i <= numPages; i++) {
    const blob = await renderPageToBlob(i);
    zip.file(`${baseName}-page-${i}.jpg`, blob);
    onProgress?.(Math.round((i / numPages) * 100));
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  return { blob: zipBlob, filename: `${baseName}-images.zip`, pageCount: numPages };
}

/**
 * Merge multiple images into a single PDF, optionally hitting a target KB/MB limit.
 */
export async function convertJpgsToPdf(
  files: File[],
  options: {
    pageMode: 'a4' | 'fit';
    targetValue?: number;
    unit?: SizeUnit;
  },
  onProgress?: (percent: number) => void
): Promise<Blob> {
  const newPdf = await PDFDocument.create();
  const perImageBudget =
    options.targetValue && options.unit
      ? Math.max(8 * 1024, Math.floor((toBytes(options.targetValue, options.unit) * 0.9) / files.length))
      : null;

  for (let i = 0; i < files.length; i++) {
    const img = await createImageBitmap(files[i]);
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, img.width, img.height);
    ctx.drawImage(img, 0, 0);

    const jpgBlob = perImageBudget
      ? await compressCanvasToTarget(canvas, perImageBudget)
      : await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/jpeg', 0.92));

    const jpgBytes = await jpgBlob.arrayBuffer();
    const embedded = await newPdf.embedJpg(jpgBytes);

    if (options.pageMode === 'fit') {
      const page = newPdf.addPage([embedded.width, embedded.height]);
      page.drawImage(embedded, { x: 0, y: 0, width: embedded.width, height: embedded.height });
    } else {
      const [a4W, a4H] = PAGE_DIMENSIONS.a4;
      const page = newPdf.addPage([a4W, a4H]);
      const margin = 24;
      const scale = Math.min((a4W - margin * 2) / embedded.width, (a4H - margin * 2) / embedded.height);
      const drawW = embedded.width * scale;
      const drawH = embedded.height * scale;

      page.drawImage(embedded, {
        x: (a4W - drawW) / 2,
        y: (a4H - drawH) / 2,
        width: drawW,
        height: drawH,
      });
    }

    onProgress?.(Math.round(((i + 1) / files.length) * 100));
  }

  const pdfBytes = await newPdf.save();
  return new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
}

/**
 * Resize PDF pages to A4, Letter, or Legal.
 * Preserves vector text unless an exact KB/MB target is enabled.
 */
export async function resizePdfPages(
  file: File,
  pageSize: PageSizeKey,
  options?: { targetValue?: number; unit?: SizeUnit },
  onProgress?: (percent: number) => void
): Promise<Blob> {
  const [targetW, targetH] = PAGE_DIMENSIONS[pageSize];
  const arrayBuffer = await file.arrayBuffer();

  // Lossless vector resize when no target file size is requested
  if (!options?.targetValue || !options?.unit) {
    const srcPdf = await PDFDocument.load(arrayBuffer);
    const outPdf = await PDFDocument.create();
    const pages = srcPdf.getPages();

    for (let i = 0; i < pages.length; i++) {
      const [embedded] = await outPdf.embedPages([pages[i]]);
      const scale = Math.min(targetW / embedded.width, targetH / embedded.height);
      const drawW = embedded.width * scale;
      const drawH = embedded.height * scale;

      const newPage = outPdf.addPage([targetW, targetH]);
      newPage.drawPage(embedded, {
        x: (targetW - drawW) / 2,
        y: (targetH - drawH) / 2,
        xScale: scale,
        yScale: scale,
      });

      onProgress?.(Math.round(((i + 1) / pages.length) * 100));
    }

    const pdfBytes = await outPdf.save();
    return new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
  }

  // Rasterized resize + exact KB/MB compression
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const numPages = pdf.numPages;
  const perPageBudget = Math.max(
    8 * 1024,
    Math.floor((toBytes(options.targetValue, options.unit) * 0.88) / numPages)
  );

  const outPdf = await PDFDocument.create();

  for (let i = 1; i <= numPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 1.5 });

    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d')!;
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;

    const jpgBlob = await compressCanvasToTarget(canvas, perPageBudget);
    const jpgImage = await outPdf.embedJpg(await jpgBlob.arrayBuffer());

    const scale = Math.min(targetW / jpgImage.width, targetH / jpgImage.height);
    const drawW = jpgImage.width * scale;
    const drawH = jpgImage.height * scale;

    const newPage = outPdf.addPage([targetW, targetH]);
    newPage.drawImage(jpgImage, {
      x: (targetW - drawW) / 2,
      y: (targetH - drawH) / 2,
      width: drawW,
      height: drawH,
    });

    onProgress?.(Math.round((i / numPages) * 100));
  }

  const pdfBytes = await outPdf.save();
  return new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
}