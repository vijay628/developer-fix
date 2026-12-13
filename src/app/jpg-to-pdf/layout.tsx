import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'JPG to PDF Converter with Target Size',
  description:
    'Combine multiple JPG or PNG images into a single A4 or fit-to-image PDF and cap the output to an exact KB or MB limit.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}