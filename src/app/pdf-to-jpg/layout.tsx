import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'PDF to JPG Converter',
  description:
    'Convert PDF pages to high-resolution JPG images instantly in your browser. Download single pages or a ZIP archive.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}