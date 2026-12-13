'use client';

import { useState, useRef, useEffect, PointerEvent } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ImagePlus,
  Loader2,
  RotateCcw,
  RotateCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import TargetSizeInput from '@/components/TargetSizeInput';
import {
  convertJpgsToPdf,
  formatBytes,
  resizeAndCompressImage,
  SizeUnit,
} from '@/lib/fileProcessor';
import {
  applyScanFilter,
  CropMode,
  detectDocumentCorners,
  Quad,
  rotateCanvas90,
  SCAN_FILTERS,
  ScanFilter,
  warpDocument,
} from '@/lib/documentScanner';

type CornerKey = keyof Quad;
type EditorStep = 'idle' | 'crop' | 'filter';

interface ScannedPage {
  id: string;
  file: File;
  previewUrl: string;
}

export default function ScanDocumentPage() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const warpedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const filteredCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cropBoxRef = useRef<HTMLDivElement | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Editor state: idle -> crop -> filter
  const [step, setStep] = useState<EditorStep>('idle');
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [quad, setQuad] = useState<Quad | null>(null);
  const [activeCropMode, setActiveCropMode] = useState<CropMode | 'full'>('auto');
  const [draggingCorner, setDraggingCorner] = useState<CornerKey | null>(null);

  // Live filter preview state
  const [filter, setFilter] = useState<ScanFilter>('magic');
  const [darkness, setDarkness] = useState<number>(0);
  const [filteredPreviewUrl, setFilteredPreviewUrl] = useState<string | null>(null);
  const [isFiltering, setIsFiltering] = useState(false);

  // Saved multi-page scans
  const [pages, setPages] = useState<ScannedPage[]>([]);

  // Export settings
  const [exportFormat, setExportFormat] = useState<'pdf' | 'jpg'>('pdf');
  const [useTargetSize, setUseTargetSize] = useState(false);
  const [targetValue, setTargetValue] = useState<number>(300);
  const [unit, setUnit] = useState<SizeUnit>('KB');

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<{
    url: string;
    filename: string;
    size: number;
  } | null>(null);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  async function startCamera() {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });
    } catch {
      setCameraError(
        'Could not open live camera. Allow camera permission (requires HTTPS on mobile) or use "Native Camera / Gallery" below.'
      );
    }
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraActive(false);
  }

  function loadCanvasForCropping(canvas: HTMLCanvasElement) {
    rawCanvasRef.current = canvas;
    warpedCanvasRef.current = null;
    filteredCanvasRef.current = null;
    setActiveCropMode('auto');
    setQuad(detectDocumentCorners(canvas, 'auto'));
    setCapturedUrl(canvas.toDataURL('image/jpeg', 0.88));
    setStep('crop');
    setResult(null);
  }

  function captureFromVideo() {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(video, 0, 0);

    stopCamera();
    loadCanvasForCropping(canvas);
  }

  async function handleFileCapture(file: File | undefined) {
    if (!file) return;
    stopCamera();
    const bmp = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(bmp, 0, 0);
    loadCanvasForCropping(canvas);
  }

  function applyDetectionMode(mode: CropMode | 'full') {
    if (!rawCanvasRef.current) return;
    setActiveCropMode(mode);
    if (mode === 'full') {
      setQuad({
        tl: { x: 0.01, y: 0.01 },
        tr: { x: 0.99, y: 0.01 },
        br: { x: 0.99, y: 0.99 },
        bl: { x: 0.01, y: 0.99 },
      });
    } else {
      setQuad(detectDocumentCorners(rawCanvasRef.current, mode));
    }
  }

  function handleRotateRaw() {
    if (!rawCanvasRef.current) return;
    loadCanvasForCropping(rotateCanvas90(rawCanvasRef.current));
  }

  function handlePointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!draggingCorner || !quad || !cropBoxRef.current) return;
    const rect = cropBoxRef.current.getBoundingClientRect();
    const nx = Math.min(0.99, Math.max(0.01, (e.clientX - rect.left) / rect.width));
    const ny = Math.min(0.99, Math.max(0.01, (e.clientY - rect.top) / rect.height));
    setQuad((prev) => (prev ? { ...prev, [draggingCorner]: { x: nx, y: ny } } : prev));
  }

  function proceedToFilterStep() {
    if (!rawCanvasRef.current || !quad) return;
    setIsFiltering(true);

    requestAnimationFrame(() => {
      const warped = warpDocument(rawCanvasRef.current!, quad);
      warpedCanvasRef.current = warped;
      setDarkness(0);
      renderFilteredPreview(warped, filter, 0);
      setStep('filter');
    });
  }

  function renderFilteredPreview(
    warped: HTMLCanvasElement,
    chosenFilter: ScanFilter,
    chosenDarkness: number
  ) {
    setIsFiltering(true);
    requestAnimationFrame(() => {
      const filtered = applyScanFilter(warped, chosenFilter, chosenDarkness);
      filteredCanvasRef.current = filtered;
      filtered.toBlob(
        (blob) => {
          if (blob) {
            setFilteredPreviewUrl((prev) => {
              if (prev) URL.revokeObjectURL(prev);
              return URL.createObjectURL(blob);
            });
          }
          setIsFiltering(false);
        },
        'image/jpeg',
        0.9
      );
    });
  }

  function handleSelectFilter(nextFilter: ScanFilter) {
    setFilter(nextFilter);
    if (warpedCanvasRef.current) {
      renderFilteredPreview(warpedCanvasRef.current, nextFilter, darkness);
    }
  }

  function handleDarknessChange(nextDarkness: number) {
    setDarkness(nextDarkness);
    if (warpedCanvasRef.current && filter !== 'original') {
      renderFilteredPreview(warpedCanvasRef.current, filter, nextDarkness);
    }
  }

  function handleRotateWarped() {
    if (!warpedCanvasRef.current) return;
    const rotated = rotateCanvas90(warpedCanvasRef.current);
    warpedCanvasRef.current = rotated;
    renderFilteredPreview(rotated, filter, darkness);
  }

  async function confirmAndKeepPage() {
    if (!filteredCanvasRef.current) return;
    setIsProcessing(true);

    try {
      const blob = await new Promise<Blob>((resolve) =>
        filteredCanvasRef.current!.toBlob((b) => resolve(b!), 'image/jpeg', 0.92)
      );

      const pageNumber = pages.length + 1;
      const scannedFile = new File([blob], `scan-page-${pageNumber}.jpg`, {
        type: 'image/jpeg',
      });

      setPages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random()}`,
          file: scannedFile,
          previewUrl: URL.createObjectURL(blob),
        },
      ]);

      resetEditor();
    } finally {
      setIsProcessing(false);
    }
  }

  function resetEditor() {
    setStep('idle');
    setCapturedUrl(null);
    setQuad(null);
    setFilteredPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    rawCanvasRef.current = null;
    warpedCanvasRef.current = null;
    filteredCanvasRef.current = null;
  }

  function removePage(id: string) {
    setPages((prev) => prev.filter((p) => p.id !== id));
    setResult(null);
  }

  function movePage(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= pages.length) return;
    setPages((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
    setResult(null);
  }

  async function handleExport() {
    if (pages.length === 0) return;
    setIsProcessing(true);
    setProgress(0);
    setResult(null);

    try {
      if (exportFormat === 'pdf') {
        const pdfBlob = await convertJpgsToPdf(
          pages.map((p) => p.file),
          {
            pageMode: 'a4',
            targetValue: useTargetSize ? targetValue : undefined,
            unit: useTargetSize ? unit : undefined,
          },
          setProgress
        );

        setResult({
          url: URL.createObjectURL(pdfBlob),
          filename: 'developer-fix-scan.pdf',
          size: pdfBlob.size,
        });
      } else {
        const perImageTarget =
          useTargetSize && pages.length > 0
            ? Math.max(
                10,
                Math.floor((unit === 'MB' ? targetValue * 1024 : targetValue) / pages.length)
              )
            : undefined;

        const processPage = async (file: File): Promise<Blob> => {
          if (!perImageTarget) return file;
          return resizeAndCompressImage(file, {
            targetValue: perImageTarget,
            unit: 'KB',
          });
        };

        if (pages.length === 1) {
          const jpgBlob = await processPage(pages[0].file);
          setProgress(100);
          setResult({
            url: URL.createObjectURL(jpgBlob),
            filename: 'developer-fix-scan.jpg',
            size: jpgBlob.size,
          });
        } else {
          const JSZip = (await import('jszip')).default;
          const zip = new JSZip();

          for (let i = 0; i < pages.length; i++) {
            const jpgBlob = await processPage(pages[i].file);
            zip.file(`scan-page-${i + 1}.jpg`, jpgBlob);
            setProgress(Math.round(((i + 1) / pages.length) * 100));
          }

          const zipBlob = await zip.generateAsync({ type: 'blob' });
          setResult({
            url: URL.createObjectURL(zipBlob),
            filename: 'developer-fix-scans.zip',
            size: zipBlob.size,
          });
        }
      }
    } catch (err) {
      console.error(err);
      alert('Failed to export scanned document.');
    } finally {
      setIsProcessing(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 sm:px-6">
      <div className="mx-auto max-w-2xl">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-blue-600"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Developer Fix
        </Link>

        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-bold text-slate-900">Camera Document Scanner</h1>
          <p className="mt-1 text-sm text-slate-600">
            Scan multi-page notes or A4 papers with auto text/page crop, ink-preserving filters, and PDF or JPG export.
          </p>

          {/* STEP 1: CAPTURE CONTROLS */}
          {step === 'idle' && (
            <div className="mt-6 space-y-4">
              {cameraActive ? (
                <div className="overflow-hidden rounded-xl border border-slate-300 bg-black">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="max-h-[420px] w-full object-cover"
                  />
                  <div className="flex items-center justify-center gap-3 bg-slate-900 p-4">
                    <button
                      type="button"
                      onClick={captureFromVideo}
                      className="inline-flex items-center gap-2 rounded-full bg-blue-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
                    >
                      <Camera className="h-4 w-4" /> Capture Page
                    </button>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="rounded-full bg-slate-700 px-4 py-2.5 text-xs font-medium text-white hover:bg-slate-600"
                    >
                      Close
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={startCamera}
                    className="flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3.5 text-sm font-semibold text-white transition hover:bg-blue-700"
                  >
                    <Camera className="h-5 w-5" />
                    {pages.length > 0 ? 'Scan Another Page' : 'Open Live Camera'}
                  </button>

                  <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-4 py-3.5 text-sm font-semibold text-slate-800 transition hover:border-blue-500 hover:bg-blue-50">
                    <ImagePlus className="h-5 w-5 text-blue-600" />
                    Native Camera / Gallery
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) => {
                        handleFileCapture(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              )}

              {cameraError && (
                <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
                  {cameraError}
                </p>
              )}
            </div>
          )}

          {/* STEP 2: 4-CORNER AUTO-CROP */}
          {step === 'crop' && capturedUrl && quad && (
            <div className="mt-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-slate-800">
                  1. Adjust Crop Corners
                </p>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'page', label: 'A4 Page' },
                      { id: 'text', label: 'Text Area' },
                      { id: 'full', label: 'Full' },
                    ] as const
                  ).map((btn) => (
                    <button
                      key={btn.id}
                      type="button"
                      onClick={() => applyDetectionMode(btn.id)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                        activeCropMode === btn.id
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-blue-100 hover:text-blue-700'
                      }`}
                    >
                      {btn.label}
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={handleRotateRaw}
                    title="Rotate 90°"
                    className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-blue-100 hover:text-blue-700"
                  >
                    <RotateCw className="h-3.5 w-3.5" /> Rotate
                  </button>
                </div>
              </div>

              <div
                ref={cropBoxRef}
                onPointerMove={handlePointerMove}
                onPointerUp={() => setDraggingCorner(null)}
                onPointerCancel={() => setDraggingCorner(null)}
                className="relative overflow-hidden rounded-xl border border-slate-300 bg-slate-900 select-none touch-none"
              >
                <img
                  src={capturedUrl}
                  alt="Captured document"
                  draggable={false}
                  className="block h-auto w-full"
                />

                {/* Dimmed overlay outside the crop quad + crisp blue border */}
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-0 h-full w-full"
                >
                  <path
                    fillRule="evenodd"
                    fill="rgba(15, 23, 42, 0.48)"
                    d={`M0 0 H100 V100 H0 Z M${quad.tl.x * 100} ${quad.tl.y * 100} L${quad.tr.x * 100} ${quad.tr.y * 100} L${quad.br.x * 100} ${quad.br.y * 100} L${quad.bl.x * 100} ${quad.bl.y * 100} Z`}
                  />
                  <polygon
                    points={`${quad.tl.x * 100},${quad.tl.y * 100} ${quad.tr.x * 100},${quad.tr.y * 100} ${quad.br.x * 100},${quad.br.y * 100} ${quad.bl.x * 100},${quad.bl.y * 100}`}
                    fill="none"
                    stroke="#3b82f6"
                    strokeWidth="0.9"
                  />
                </svg>

                {/* Open-ring corner handles so you can see the exact corner underneath */}
                {(['tl', 'tr', 'br', 'bl'] as CornerKey[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    aria-label={`Move ${key} corner`}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setDraggingCorner(key);
                    }}
                    style={{
                      left: `${quad[key].x * 100}%`,
                      top: `${quad[key].y * 100}%`,
                    }}
                    className="absolute flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 cursor-grab items-center justify-center rounded-full border-2 border-blue-500 bg-white/30 shadow-md backdrop-blur-[1px] active:scale-125 active:cursor-grabbing"
                  >
                    <span className="h-2 w-2 rounded-full bg-blue-600 ring-1 ring-white" />
                  </button>
                ))}
              </div>

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={resetEditor}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <RotateCcw className="h-4 w-4" /> Retake
                </button>
                <button
                  type="button"
                  disabled={isFiltering}
                  onClick={proceedToFilterStep}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:bg-slate-300"
                >
                  {isFiltering ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      Next: Filters <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: LIVE FILTER PREVIEW + INK DARKNESS SLIDER */}
          {step === 'filter' && (
            <div className="mt-6 space-y-4">
              <div className="flex items-center justify-between">
                <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                  <Sparkles className="h-4 w-4 text-blue-600" /> 2. Choose Filter &amp; Ink Darkness
                </p>
                <button
                  type="button"
                  onClick={handleRotateWarped}
                  className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-blue-100 hover:text-blue-700"
                >
                  <RotateCw className="h-3.5 w-3.5" /> Rotate
                </button>
              </div>

              <div className="relative flex min-h-[240px] items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-100 p-2">
                {filteredPreviewUrl && (
                  <img
                    src={filteredPreviewUrl}
                    alt="Filtered scan preview"
                    className={`max-h-[420px] w-auto rounded shadow-sm transition ${
                      isFiltering ? 'opacity-50' : 'opacity-100'
                    }`}
                  />
                )}
                {isFiltering && (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
                  </div>
                )}
              </div>

              {/* 6 Filter Options */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {SCAN_FILTERS.map((f) => {
                  const active = filter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      disabled={isFiltering}
                      onClick={() => handleSelectFilter(f.id)}
                      className={`rounded-xl border px-3 py-2 text-left transition ${
                        active
                          ? 'border-blue-600 bg-blue-600 text-white shadow-sm'
                          : 'border-slate-200 bg-white text-slate-800 hover:border-blue-400 hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-xs font-bold">{f.label}</div>
                      <div
                        className={`text-[11px] ${
                          active ? 'text-blue-100' : 'text-slate-500'
                        }`}
                      >
                        {f.hint}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Ink Darkness Slider (shown for all filters except Original) */}
              {filter !== 'original' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-700">
                    <span>Ink Darkness</span>
                    <span className="font-semibold text-blue-600">
                      {darkness === 0
                        ? 'Balanced'
                        : darkness > 0
                          ? `Darker (+${darkness})`
                          : `Lighter (${darkness})`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-2}
                    max={2}
                    step={0.5}
                    value={darkness}
                    onChange={(e) => handleDarknessChange(Number(e.target.value))}
                    className="mt-2 w-full accent-blue-600"
                  />
                  <div className="mt-0.5 flex justify-between text-[10px] text-slate-400">
                    <span>Lighter</span>
                    <span>Balanced</span>
                    <span>Darker Ink</span>
                  </div>
                </div>
              )}

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setStep('crop')}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <ArrowLeft className="h-4 w-4" /> Edit Crop
                </button>
                <button
                  type="button"
                  disabled={isFiltering || isProcessing}
                  onClick={confirmAndKeepPage}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:bg-slate-300"
                >
                  {isProcessing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="h-4 w-4" />
                  )}
                  Keep Page
                </button>
              </div>
            </div>
          )}

          {/* STEP 4: SCANNED PAGES TRAY & EXPORT */}
          {pages.length > 0 && step === 'idle' && (
            <div className="mt-8 border-t border-slate-200 pt-6">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">
                  Scanned Pages ({pages.length})
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setPages([]);
                    setResult(null);
                  }}
                  className="text-xs font-medium text-red-600 hover:underline"
                >
                  Clear All
                </button>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-4">
                {pages.map((page, index) => (
                  <div
                    key={page.id}
                    className="relative overflow-hidden rounded-lg border border-slate-200 bg-slate-100"
                  >
                    <img
                      src={page.previewUrl}
                      alt={`Scanned page ${index + 1}`}
                      className="h-28 w-full object-cover"
                    />
                    <span className="absolute top-1 left-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      {index + 1}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove page ${index + 1}`}
                      onClick={() => removePage(page.id)}
                      className="absolute top-1 right-1 rounded-full bg-red-600 p-1 text-white shadow hover:bg-red-700"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>

                    {pages.length > 1 && (
                      <div className="flex items-center justify-between bg-white/95 px-1 py-0.5">
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => movePage(index, -1)}
                          aria-label="Move page left"
                          className="rounded p-0.5 text-slate-600 hover:bg-slate-200 disabled:opacity-30"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                        <span className="text-[10px] font-medium text-slate-500">Order</span>
                        <button
                          type="button"
                          disabled={index === pages.length - 1}
                          onClick={() => movePage(index, 1)}
                          aria-label="Move page right"
                          className="rounded p-0.5 text-slate-600 hover:bg-slate-200 disabled:opacity-30"
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Export Format */}
              <div className="mt-6">
                <label className="block text-sm font-medium text-slate-700">Export As</label>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {[
                    { id: 'pdf' as const, label: 'Multi-Page PDF (A4)' },
                    {
                      id: 'jpg' as const,
                      label: pages.length > 1 ? 'JPG Images (ZIP)' : 'Single JPG Image',
                    },
                  ].map((fmt) => (
                    <button
                      key={fmt.id}
                      type="button"
                      onClick={() => {
                        setExportFormat(fmt.id);
                        setResult(null);
                      }}
                      className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                        exportFormat === fmt.id
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {fmt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Optional Exact KB/MB Limit */}
              <div className="mt-5 border-t border-slate-200 pt-5">
                <label className="mb-4 flex items-center gap-2 text-sm font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={useTargetSize}
                    onChange={(e) => setUseTargetSize(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  Compress output to exact target KB / MB
                </label>

                {useTargetSize && (
                  <TargetSizeInput
                    value={targetValue}
                    unit={unit}
                    onChangeValue={setTargetValue}
                    onChangeUnit={setUnit}
                  />
                )}
              </div>

              <button
                type="button"
                disabled={isProcessing}
                onClick={handleExport}
                className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 font-semibold text-white transition hover:bg-blue-700 disabled:bg-slate-300"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    Generating... {progress}%
                  </>
                ) : (
                  `Save as ${exportFormat.toUpperCase()}`
                )}
              </button>

              {result && (
                <div className="mt-6 flex flex-col items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 p-5 sm:flex-row">
                  <div>
                    <p className="text-sm font-semibold text-emerald-900">
                      Scan Ready ({pages.length} {pages.length === 1 ? 'page' : 'pages'})
                    </p>
                    <p className="text-xs text-emerald-700">
                      File size: <strong>{formatBytes(result.size)}</strong>
                    </p>
                  </div>
                  <a
                    href={result.url}
                    download={result.filename}
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition"
                  >
                    <Download className="h-4 w-4" /> Download
                  </a>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}