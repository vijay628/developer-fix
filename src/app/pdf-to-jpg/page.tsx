'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Upload, Download, ArrowLeft, Loader2 } from 'lucide-react';
import { convertPdfToJpgs, formatBytes } from '@/lib/fileProcessor';
import FileDropzone from '@/components/FileDropzone';

export default function PdfToJpgPage() {
  const [file, setFile] = useState<File | null>(null);
  const [scale, setScale] = useState<number>(2.0);
  const [progress, setProgress] = useState<number>(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [result, setResult] = useState<{
    url: string;
    filename: string;
    size: number;
    pageCount: number;
  } | null>(null);

  async function handleConvert() {
    if (!file) return;
    setIsProcessing(true);
    setProgress(0);
    setResult(null);

    try {
      const output = await convertPdfToJpgs(file, scale, setProgress);
      setResult({
        url: URL.createObjectURL(output.blob),
        filename: output.filename,
        size: output.blob.size,
        pageCount: output.pageCount,
      });
    } catch (err) {
      console.error(err);
      alert('Failed to convert PDF. Make sure it is not password-protected.');
    } finally {
      setIsProcessing(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-12">
      <div className="mx-auto max-w-2xl">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-blue-600"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Developer Fix
        </Link>

        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <h1 className="text-2xl font-bold text-slate-900">PDF to JPG Converter</h1>
          <p className="mt-1 text-sm text-slate-600">
            Extract every page of your PDF as a high-resolution JPG image. Multi-page PDFs download as a ZIP.
          </p>

   <FileDropzone
  accept="application/pdf" // or "image/*" on image-resize
  title={file ? file.name : 'Drag & drop a PDF here, or click to browse'}
  subtitle={file ? `Original size: ${formatBytes(file.size)}` : 'PDF files only'}
  onFilesSelected={(selected) => {
    setFile(selected[0]); // or handleFileSelect(selected[0]) on image-resize
    setResult(null);
  }}
/>
          {/* Quality Selection */}
          <div className="mt-6">
            <label className="block text-sm font-medium text-slate-700">Output Resolution</label>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {[
                { label: 'Standard (108 DPI)', val: 1.5 },
                { label: 'High (144 DPI)', val: 2.0 },
                { label: 'Ultra (216 DPI)', val: 3.0 },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => setScale(opt.val)}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                    scale === opt.val
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={!file || isProcessing}
            onClick={handleConvert}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {isProcessing ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" /> Converting... {progress}%
              </>
            ) : (
              'Convert to JPG'
            )}
          </button>

          {result && (
            <div className="mt-6 flex flex-col items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 p-5 sm:flex-row">
              <div>
                <p className="text-sm font-semibold text-emerald-900">
                  Converted {result.pageCount} {result.pageCount === 1 ? 'Page' : 'Pages'}
                </p>
                <p className="text-xs text-emerald-700">
                  Output size: <strong>{formatBytes(result.size)}</strong>
                </p>
              </div>
              <a
                href={result.url}
                download={result.filename}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition"
              >
                <Download className="h-4 w-4" />
                {result.pageCount === 1 ? 'Download JPG' : 'Download ZIP'}
              </a>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}