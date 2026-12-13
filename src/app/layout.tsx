import type { Metadata } from 'next';
import './globals.css';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';

export const metadata: Metadata = {
  title: {
    default: 'Developer Fix — Compress & Resize PDFs and Images to Exact KB/MB',
    template: '%s | Developer Fix',
  },
  description:
    'Free browser-based tools to compress PDFs, resize images, and convert PDF to JPG or JPG to PDF to an exact KB or MB file size. Fast, private, and 100% client-side.',
  keywords: [
    'compress pdf to kb',
    'image resize kb',
    'pdf to jpg',
    'jpg to pdf',
    'pdf resize a4',
    'developer fix',
  ],
  openGraph: {
    type: 'website',
    siteName: 'Developer Fix',
    title: 'Developer Fix — Exact KB/MB PDF & Image Tools',
    description:
      'Compress, resize, and convert PDFs and images directly in your browser with zero uploads.',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col bg-slate-50 text-slate-900 antialiased">
        <Navbar />
        <div className="flex-1">{children}</div>
        <Footer />
      </body>
    </html>
  );
}