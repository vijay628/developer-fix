import Link from 'next/link';
import { FileDown, Image as ImageIcon, FileImage, Maximize2, FileCode2, Camera } from 'lucide-react';

const TOOLS = [
  {
    name: 'PDF Compress',
    desc: 'Shrink any PDF to an exact KB or MB size right in your browser.',
    href: '/pdf-compress',
    icon: FileDown,
  },
  {
    name: 'Image Resize & Compress',
    desc: 'Resize dimensions and hit exact KB/MB limits for uploads.',
    href: '/image-resize',
    icon: Maximize2,
  },
  {
    name: 'PDF to JPG',
    desc: 'Convert every PDF page into high-quality JPG images.',
    href: '/pdf-to-jpg',
    icon: FileImage,
  },
  {
    name: 'JPG to PDF',
    desc: 'Merge images into a single PDF with custom target file size.',
    href: '/jpg-to-pdf',
    icon: ImageIcon,
  },
  {
    name: 'PDF Resize',
    desc: 'Adjust PDF page size (A4, Letter) and optimize total file weight.',
    href: '/pdf-resize',
    icon: FileCode2,
  },
  {
  name: 'Scan to PDF / JPG',
  desc: 'Capture multiple pages with your camera, auto-crop text, and save as PDF or JPG.',
  href: '/scan-document',
  icon: Camera,
},
];

export default function HomePage() {
  return (
    <main className="min-h-screen bg-slate-50 px-6 py-16">
      <div className="mx-auto max-w-5xl">
        <header className="mb-14 text-center">
          <span className="inline-block rounded-full bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-700">
            100% Client-Side • Private • Instant
          </span>
          <h1 className="mt-4 text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
            Developer Fix
          </h1>
          <p className="mt-3 text-lg text-slate-600">
            Compress, convert, and resize PDFs and images to the exact KB or MB you need.
          </p>
        </header>

        <section className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {TOOLS.map((tool) => {
            const Icon = tool.icon;
            return (
              <Link
                key={tool.href}
                href={tool.href}
                className="group rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:border-blue-500 hover:shadow-md"
              >
                <div className="mb-4 inline-flex rounded-xl bg-blue-50 p-3 text-blue-600 group-hover:bg-blue-600 group-hover:text-white transition">
                  <Icon className="h-6 w-6" />
                </div>
                <h2 className="text-lg font-bold text-slate-900">{tool.name}</h2>
                <p className="mt-1.5 text-sm text-slate-600">{tool.desc}</p>
              </Link>
            );
          })}
        </section>
      </div>
    </main>
  );
}