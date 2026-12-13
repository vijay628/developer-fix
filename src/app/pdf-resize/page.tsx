'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Upload, Download, ArrowLeft, Loader2 } from 'lucide-react';
import TargetSizeInput from '@/components/TargetSizeInput';
import { resizePdfPages, formatBytes, PageSizeKey, SizeUnit } from '@/lib/fileProcessor';
import FileDropzone from '@/components/FileDropzone';

export default function PdfResizePage() {
    const [file, setFile] = useState<File | null>(null);
    const [pageSize, setPageSize] = useState<PageSizeKey>('a4');
    const [useTargetSize, setUseTargetSize] = useState(false);
    const [targetValue, setTargetValue] = useState<number>(200);
    const [unit, setUnit] = useState<SizeUnit>('KB');

    const [progress, setProgress] = useState<number>(0);
    const [isProcessing, setIsProcessing] = useState(false);
    const [resultUrl, setResultUrl] = useState<string | null>(null);
    const [resultSize, setResultSize] = useState<number | null>(null);

    async function handleResize() {
        if (!file) return;
        setIsProcessing(true);
        setProgress(0);
        setResultUrl(null);

        try {
            const resizedBlob = await resizePdfPages(
                file,
                pageSize,
                useTargetSize ? { targetValue, unit } : undefined,
                setProgress
            );
            setResultSize(resizedBlob.size);
            setResultUrl(URL.createObjectURL(resizedBlob));
        } catch (err) {
            console.error(err);
            alert('Failed to resize PDF. Make sure it is not password-protected.');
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
                    <h1 className="text-2xl font-bold text-slate-900">PDF Page Resize</h1>
                    <p className="mt-1 text-sm text-slate-600">
                        Scale every page of your PDF to A4, Letter, or Legal paper dimensions.
                    </p>

                    <FileDropzone
                        accept="application/pdf" // or "image/*" on image-resize
                        title={file ? file.name : 'Drag & drop a PDF here, or click to browse'}
                        subtitle={file ? `Original size: ${formatBytes(file.size)}` : 'PDF files only'}
                        onFilesSelected={(selected) => {
                            setFile(selected[0]); // or handleFileSelect(selected[0]) on image-resize
                            setResultUrl(null);
                        }}
                    />
                    {/* Paper Size Selector */}
                    <div className="mt-6">
                        <label className="block text-sm font-medium text-slate-700">Target Page Size</label>
                        <div className="mt-2 grid grid-cols-3 gap-2">
                            {[
                                { id: 'a4' as const, label: 'A4 (210×297mm)' },
                                { id: 'letter' as const, label: 'US Letter' },
                                { id: 'legal' as const, label: 'Legal' },
                            ].map((opt) => (
                                <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => setPageSize(opt.id)}
                                    className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${pageSize === opt.id
                                            ? 'border-blue-600 bg-blue-600 text-white'
                                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                                        }`}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Optional Target File Size */}
                    <div className="mt-6 border-t border-slate-200 pt-5">
                        <label className="mb-1 flex items-center gap-2 text-sm font-medium text-slate-800">
                            <input
                                type="checkbox"
                                checked={useTargetSize}
                                onChange={(e) => setUseTargetSize(e.target.checked)}
                                className="h-4 w-4 rounded border-slate-300 text-blue-600"
                            />
                            Also compress to exact target KB / MB
                        </label>
                        <p className="mb-4 text-xs text-slate-500">
                            Leave unchecked to preserve selectable vector text.
                        </p>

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
                        disabled={!file || isProcessing}
                        onClick={handleResize}
                        className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                    >
                        {isProcessing ? (
                            <>
                                <Loader2 className="h-5 w-5 animate-spin" /> Resizing... {progress}%
                            </>
                        ) : (
                            'Resize PDF'
                        )}
                    </button>

                    {resultUrl && resultSize !== null && file && (
                        <div className="mt-6 flex flex-col items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 p-5 sm:flex-row">
                            <div>
                                <p className="text-sm font-semibold text-emerald-900">PDF Resized to {pageSize.toUpperCase()}</p>
                                <p className="text-xs text-emerald-700">
                                    {formatBytes(file.size)} → <strong>{formatBytes(resultSize)}</strong>
                                </p>
                            </div>
                            <a
                                href={resultUrl}
                                download={`resized-${pageSize}-${file.name}`}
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