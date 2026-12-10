import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import StoreProvider from '@/components/StoreProvider';
import './globals.css';

const SITE = 'https://chapterbox-v2.pages.dev';
const TITLE = 'ChapterBox: YouTube lectures split into chapters, study timer and study groups';
const DESCRIPTION =
  'Free study site for JEE, NEET, programming, ECE and every student who learns from YouTube. Split long lectures and playlists into chapters you can tick off, track study time like YPT, plan your week, flashcards and live study groups. No ads, open source.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: TITLE, template: '%s · ChapterBox' },
  description: DESCRIPTION,
  applicationName: 'ChapterBox',
  keywords: ['YouTube lecture chapters', 'study planner', 'study timer', 'YPT alternative', 'JEE study planner', 'NEET study planner', 'learn programming free', 'ECE lectures', 'GATE ECE preparation', 'study with friends', 'flashcards', 'focus timer', 'free study app'],
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    url: SITE,
    siteName: 'ChapterBox',
    title: 'ChapterBox: finish your YouTube lectures, chapter by chapter',
    description: 'Split long lectures into chapters you can tick off, track study time like YPT and study with friends. Free, no ads.',
    images: [{ url: '/og.png', width: 1200, height: 630, alt: 'ChapterBox: a YouTube lecture split into chapters' }],
    locale: 'en_IN',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'ChapterBox: finish your YouTube lectures, chapter by chapter',
    description: 'Split long lectures into chapters, track study time like YPT, study with friends. Free, no ads.',
    images: ['/og.png'],
  },
  manifest: '/manifest.webmanifest',
  // 📲 added to an iPhone's Home Screen: opens full screen, under its own name (and can get 🔔 reminders)
  appleWebApp: { capable: true, title: 'ChapterBox', statusBarStyle: 'black' },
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
