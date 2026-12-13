import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Camera Document Scanner to PDF or JPG',
  description:
    'Scan multi-page documents using your phone or laptop camera with automatic text cropping, perspective correction, and exact KB/MB PDF export.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}