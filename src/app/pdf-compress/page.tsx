'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Upload, Download, ArrowLeft, Loader2 } from 'lucide-react';
import TargetSizeInput from '@/components/TargetSizeInput';
import { compressPdfToTarget, formatBytes, SizeUnit } from '@/lib/fileProcessor';
import FileDropzone from '@/components/FileDropzone';

export default function PdfCompressPage() {
  const [file, setFile] = useState<File | null>(null);
  const [targetValue, setTargetValue] = useState<number>(200);
  const [unit, setUnit] = useState<SizeUnit>('KB');
  const [progress, setProgress] = useState<number>(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [resultSize, setResultSize] = useState<number | null>(null);

  async function handleCompress() {
    if (!file) return;
    setIsProcessing(true);
    setProgress(0);
    setResultUrl(null);

    try {
      const compressedBlob = await compressPdfToTarget(
        file,
        targetValue,
        unit,
        setProgress
      );
      setResultSize(compressedBlob.size);
      setResultUrl(URL.createObjectURL(compressedBlob));
    } catch (err) {
      console.error(err);
      alert('Failed to compress PDF. Make sure the file is not password-protected.');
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
          <h1 className="text-2xl font-bold text-slate-900">
            Compress PDF to Exact KB / MB
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Files are processed locally on your device and never uploaded to any server.
          </p>

          {/* File Input */}
          <FileDropzone
            accept="application/pdf" // or "image/*" on image-resize
            title={file ? file.name : 'Drag & drop a PDF here, or click to browse'}
            subtitle={file ? `Original size: ${formatBytes(file.size)}` : 'PDF files only'}
            onFilesSelected={(selected) => {
              setFile(selected[0]); // or handleFileSelect(selected[0]) on image-resize
              setResultUrl(null);
            }}
          />
          {/* Target Size Input */}
          <div className="mt-6">
            <TargetSizeInput
              value={targetValue}
              unit={unit}
              onChangeValue={setTargetValue}
              onChangeUnit={setUnit}
            />
          </div>

          {/* Action Button */}
          <button
            type="button"
            disabled={!file || isProcessing}
            onClick={handleCompress}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {isProcessing ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                Compressing... {progress}%
              </>
            ) : (
              'Compress PDF'
            )}
          </button>

          {/* Result Box */}
          {resultUrl && resultSize !== null && file && (
            <div className="mt-6 flex flex-col items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 p-5 sm:flex-row">
              <div>
                <p className="text-sm font-semibold text-emerald-900">
                  Compression Complete
                </p>
                <p className="text-xs text-emerald-700">
                  {formatBytes(file.size)} → <strong>{formatBytes(resultSize)}</strong>
                </p>
              </div>
              <a
                href={resultUrl}
                download={`compressed-${file.name}`}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition"
              >
                <Download className="h-4 w-4" /> Download PDF
              </a>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}