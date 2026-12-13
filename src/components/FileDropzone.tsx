'use client';

import { useState, DragEvent, ChangeEvent } from 'react';
import { Upload } from 'lucide-react';

interface FileDropzoneProps {
  accept: 'application/pdf' | 'image/*';
  multiple?: boolean;
  title: string;
  subtitle: string;
  onFilesSelected: (files: File[]) => void;
}

export default function FileDropzone({
  accept,
  multiple = false,
  title,
  subtitle,
  onFilesSelected,
}: FileDropzoneProps) {
  const [isDragging, setIsDragging] = useState(false);

  function filterValidFiles(fileList: FileList | null): File[] {
    if (!fileList) return [];
    const arr = Array.from(fileList).filter((file) => {
      if (accept === 'application/pdf') return file.type === 'application/pdf';
      if (accept === 'image/*') return file.type.startsWith('image/');
      return true;
    });
    return multiple ? arr : arr.slice(0, 1);
  }

  function handleDragOver(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }

  function handleDragLeave(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }

  function handleDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    const validFiles = filterValidFiles(e.dataTransfer.files);
    if (validFiles.length > 0) {
      onFilesSelected(validFiles);
    } else {
      alert(
        accept === 'application/pdf'
          ? 'Please drop a valid PDF file.'
          : 'Please drop valid image files (JPG, PNG, WebP).'
      );
    }
  }

  function handleInputChange(e: ChangeEvent<HTMLInputElement>) {
    const validFiles = filterValidFiles(e.target.files);
    if (validFiles.length > 0) {
      onFilesSelected(validFiles);
    }
    e.target.value = '';
  }

  return (
    <label
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`mt-6 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition ${
        isDragging
          ? 'border-blue-600 bg-blue-50'
          : 'border-slate-300 bg-slate-50 hover:border-blue-500'
      }`}
    >
      <Upload
        className={`h-8 w-8 transition ${
          isDragging ? 'scale-110 text-blue-700' : 'text-blue-600'
        }`}
      />
      <span className="mt-2 text-sm font-semibold text-slate-800">
        {isDragging ? 'Drop your file here' : title}
      </span>
      <span className="mt-1 text-xs text-slate-500">{subtitle}</span>
      <input
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        onChange={handleInputChange}
      />
    </label>
  );
}