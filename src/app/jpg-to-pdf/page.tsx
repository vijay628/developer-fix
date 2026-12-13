'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Upload, Download, ArrowLeft, Loader2, X } from 'lucide-react';
import TargetSizeInput from '@/components/TargetSizeInput';
import { convertJpgsToPdf, formatBytes, SizeUnit } from '@/lib/fileProcessor';
import FileDropzone from '@/components/FileDropzone';

export default function JpgToPdfPage() {
    const [files, setFiles] = useState<File[]>([]);
    const [pageMode, setPageMode] = useState<'a4' | 'fit'>('a4');
    const [useTargetSize, setUseTargetSize] = useState(false);
    const [targetValue, setTargetValue] = useState<number>(300);
    const [unit, setUnit] = useState<SizeUnit>('KB');

    const [progress, setProgress] = useState<number>(0);
    const [isProcessing, setIsProcessing] = useState(false);
    const [resultUrl, setResultUrl] = useState<string | null>(null);
    const [resultSize, setResultSize] = useState<number | null>(null);

    function handleAddFiles(newFiles: FileList | null) {
        if (!newFiles) return;
        setFiles((prev) => [...prev, ...Array.from(newFiles)]);
        setResultUrl(null);
    }

    function removeFile(index: number) {
        setFiles((prev) => prev.filter((_, i) => i !== index));
        setResultUrl(null);
    }

    async function handleBuildPdf() {
        if (files.length === 0) return;
        setIsProcessing(true);
        setProgress(0);
        setResultUrl(null);

        try {
            const pdfBlob = await convertJpgsToPdf(
                files,
                {
                    pageMode,
                    targetValue: useTargetSize ? targetValue : undefined,
                    unit: useTargetSize ? unit : undefined,
                },
                setProgress
            );
            setResultSize(pdfBlob.size);
            setResultUrl(URL.createObjectURL(pdfBlob));
        } catch (err) {
            console.error(err);
            alert('Failed to create PDF from images.');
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
                    <h1 className="text-2xl font-bold text-slate-900">JPG to PDF Converter</h1>
                    <p className="mt-1 text-sm text-slate-600">
                        Combine one or more images into a single PDF and optionally cap the final file size.
                    </p>

                    <FileDropzone
                        accept="image/*"
                        multiple
                        title={`Drag & drop images here, or click to browse (${files.length} selected)`}
                        subtitle="Supports multiple JPG, PNG, or WebP files"
                        onFilesSelected={(selected) => {
                            setFiles((prev) => [...prev, ...selected]);
                            setResultUrl(null);
                        }}
                    />

                    {/* Selected Files List */}
                    {files.length > 0 && (
                        <ul className="mt-4 max-h-44 space-y-2 overflow-y-auto rounded-lg border border-slate-200 p-3">
                            {files.map((f, idx) => (
                                <li
                                    key={`${f.name}-${idx}`}
                                    className="flex items-center justify-between rounded-md bg-slate-50 px-3 py-1.5 text-xs text-slate-700"
                                >
                                    <span className="truncate pr-2">
                                        {idx + 1}. {f.name} ({formatBytes(f.size)})
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => removeFile(idx)}
                                        className="text-slate-400 hover:text-red-600"
                                    >
                                        <X className="h-4 w-4" />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}

                    {/* Page Layout */}
                    <div className="mt-6">
                        <label className="block text-sm font-medium text-slate-700">Page Layout</label>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                            {[
                                { id: 'a4' as const, label: 'Standard A4 (Centered)' },
                                { id: 'fit' as const, label: 'Fit to Image Size' },
                            ].map((opt) => (
                                <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => setPageMode(opt.id)}
                                    className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${pageMode === opt.id
                                            ? 'border-blue-600 bg-blue-600 text-white'
                                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                                        }`}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Optional Target Size */}
                    <div className="mt-6 border-t border-slate-200 pt-5">
                        <label className="mb-4 flex items-center gap-2 text-sm font-medium text-slate-800">
                            <input
                                type="checkbox"
                                checked={useTargetSize}
                                onChange={(e) => setUseTargetSize(e.target.checked)}
                                className="h-4 w-4 rounded border-slate-300 text-blue-600"
                            />
                            Set exact target PDF size (KB / MB)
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
                        disabled={files.length === 0 || isProcessing}
                        onClick={handleBuildPdf}
                        className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                    >
                        {isProcessing ? (
                            <>
                                <Loader2 className="h-5 w-5 animate-spin" /> Building PDF... {progress}%
                            </>
                        ) : (
                            'Create PDF'
                        )}
                    </button>

                    {resultUrl && resultSize !== null && (
                        <div className="mt-6 flex flex-col items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 p-5 sm:flex-row">
                            <div>
                                <p className="text-sm font-semibold text-emerald-900">PDF Created</p>
                                <p className="text-xs text-emerald-700">
                                    {files.length} {files.length === 1 ? 'image' : 'images'} •{' '}
                                    <strong>{formatBytes(resultSize)}</strong>
                                </p>
                            </div>
                            <a
                                href={resultUrl}
                                download="developer-fix-images.pdf"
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