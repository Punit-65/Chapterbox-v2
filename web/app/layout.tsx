import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import StoreProvider from '@/components/StoreProvider';
import './globals.css';

export const metadata: Metadata = {
  title: 'ChapterBox',
  description: 'Long YouTube lectures, split into chapters you can tick off.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0f1115' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <StoreProvider>{children}</StoreProvider>
      </body>
    </html>
  );
}
