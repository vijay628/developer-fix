import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Resize PDF Pages to A4, Letter, or Legal',
  description:
    'Change PDF page dimensions to A4, US Letter, or Legal while preserving sharp vector text or compressing to a target KB/MB size.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}