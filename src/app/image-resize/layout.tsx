import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Image Resize & Compress to Exact KB',
  description:
    'Resize image pixel dimensions and compress JPG, PNG, or WebP photos to an exact KB or MB file size online for free.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}