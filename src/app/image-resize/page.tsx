'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Upload, Download, ArrowLeft, Loader2 } from 'lucide-react';
import TargetSizeInput from '@/components/TargetSizeInput';
import { resizeAndCompressImage, formatBytes, SizeUnit } from '@/lib/fileProcessor';
import FileDropzone from '@/components/FileDropzone';

export default function ImageResizePage() {
    const [file, setFile] = useState<File | null>(null);
    const [origDims, setOrigDims] = useState<{ w: number; h: number } | null>(null);
    const [width, setWidth] = useState<number>(0);
    const [height, setHeight] = useState<number>(0);
    const [lockRatio, setLockRatio] = useState(true);

    const [useTargetSize, setUseTargetSize] = useState(true);
    const [targetValue, setTargetValue] = useState<number>(50);
    const [unit, setUnit] = useState<SizeUnit>('KB');

    const [isProcessing, setIsProcessing] = useState(false);
    const [resultUrl, setResultUrl] = useState<string | null>(null);
    const [resultSize, setResultSize] = useState<number | null>(null);

    async function handleFileSelect(selected: File | null) {
        setFile(selected);
        setResultUrl(null);
        if (!selected) return;

        const bmp = await createImageBitmap(selected);
        setOrigDims({ w: bmp.width, h: bmp.height });
        setWidth(bmp.width);
        setHeight(bmp.height);
    }

    function handleWidthChange(newW: number) {
        setWidth(newW);
        if (lockRatio && origDims && origDims.w > 0) {
            setHeight(Math.round((newW / origDims.w) * origDims.h));
        }
    }

    function handleHeightChange(newH: number) {
        setHeight(newH);
        if (lockRatio && origDims && origDims.h > 0) {
            setWidth(Math.round((newH / origDims.h) * origDims.w));
        }
    }

    async function handleProcess() {
        if (!file) return;
        setIsProcessing(true);
        setResultUrl(null);

        try {
            const blob = await resizeAndCompressImage(file, {
                width,
                height,
                targetValue: useTargetSize ? targetValue : undefined,
                unit: useTargetSize ? unit : undefined,
            });
            setResultSize(blob.size);
            setResultUrl(URL.createObjectURL(blob));
        } catch (err) {
            console.error(err);
            alert('Could not process this image.');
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
                    <h1 className="text-2xl font-bold text-slate-900">Image Resize & Compress</h1>
                    <p className="mt-1 text-sm text-slate-600">
                        Change pixel dimensions and compress JPG, PNG, or WebP images to an exact KB/MB size.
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

                    {/* Dimensions */}
                    <div className="mt-6 grid grid-cols-2 gap-4">
                        <div>
                            <label className="block text-sm font-medium text-slate-700">Width (px)</label>
                            <input
                                type="number"
                                min={1}
                                value={width || ''}
                                onChange={(e) => handleWidthChange(Number(e.target.value))}
                                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                            />
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-slate-700">Height (px)</label>
                            <input
                                type="number"
                                min={1}
                                value={height || ''}
                                onChange={(e) => handleHeightChange(Number(e.target.value))}
                                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                            />
                        </div>
                    </div>

                    <label className="mt-3 flex items-center gap-2 text-sm text-slate-700">
                        <input
                            type="checkbox"
                            checked={lockRatio}
                            onChange={(e) => setLockRatio(e.target.checked)}
                            className="h-4 w-4 rounded border-slate-300 text-blue-600"
                        />
                        Lock aspect ratio
                    </label>

                    {/* Optional Target Size */}
                    <div className="mt-6 border-t border-slate-200 pt-5">
                        <label className="mb-4 flex items-center gap-2 text-sm font-medium text-slate-800">
                            <input
                                type="checkbox"
                                checked={useTargetSize}
                                onChange={(e) => setUseTargetSize(e.target.checked)}
                                className="h-4 w-4 rounded border-slate-300 text-blue-600"
                            />
                            Compress to exact target file size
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
                        disabled={!file || isProcessing}
                        onClick={handleProcess}
                        className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                    >
                        {isProcessing ? (
                            <>
                                <Loader2 className="h-5 w-5 animate-spin" /> Processing...
                            </>
                        ) : (
                            'Resize & Compress Image'
                        )}
                    </button>

                    {resultUrl && resultSize !== null && file && (
                        <div className="mt-6 flex flex-col items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 p-5 sm:flex-row">
                            <div className="flex items-center gap-3">
                                <img
                                    src={resultUrl}
                                    alt="Preview"
                                    className="h-12 w-12 rounded-lg border border-emerald-200 object-cover"
                                />
                                <div>
                                    <p className="text-sm font-semibold text-emerald-900">Ready to Download</p>
                                    <p className="text-xs text-emerald-700">
                                        {formatBytes(file.size)} → <strong>{formatBytes(resultSize)}</strong> ({width}×{height})
                                    </p>
                                </div>
                            </div>
                            <a
                                href={resultUrl}
                                download={`resized-${file.name.replace(/\.[^.]+$/, '')}.jpg`}
                                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition"
                            >
                                <Download className="h-4 w-4" /> Download JPG
                            </a>
                        </div>
                    )}
                </div>
            </div>
        </main>
    );
}