import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Compress PDF to Exact KB or MB',
  description:
    'Shrink any PDF to an exact KB or MB target (50KB, 100KB, 200KB, 1MB) directly in your browser with zero server uploads.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}