import Link from 'next/link';

export default async function Footer() {
    'use cache';
  const year = new Date().getFullYear();
  return (
    <footer className="border-t border-slate-200 bg-white">
      <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-4 px-6 py-8 text-sm text-slate-600 sm:flex-row">
        <div>
          <p className="font-bold text-slate-900">Developer Fix</p>
          <p className="mt-0.5 text-xs text-slate-500">
            100% client-side PDF &amp; image tools. Your files never leave your device.
          </p>
        </div>

        <div className="flex flex-wrap justify-center gap-4 text-xs font-medium">
          <Link href="/pdf-compress" className="hover:text-blue-600">PDF Compress</Link>
          <Link href="/image-resize" className="hover:text-blue-600">Image Resize</Link>
          <Link href="/pdf-to-jpg" className="hover:text-blue-600">PDF to JPG</Link>
          <Link href="/jpg-to-pdf" className="hover:text-blue-600">JPG to PDF</Link>
          <Link href="/pdf-resize" className="hover:text-blue-600">PDF Resize</Link>
        </div>
      </div>

     <div className="border-t border-slate-100 py-4 text-center text-xs text-slate-400">
        © {year} Developer Fix. All rights reserved.
      </div>
    </footer>
  );
}