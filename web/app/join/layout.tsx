// What a link preview (WhatsApp, Telegram…) shows for an invite link.
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

const TITLE = 'Study with me on ChapterBox';
const ABOUT = 'Join my study group: we see each other’s study time live and keep our streaks going. Free, no ads.';
export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: ABOUT,
  robots: { index: false },
  openGraph: { title: TITLE, description: ABOUT, images: [{ url: '/og.png', width: 1200, height: 630, alt: 'ChapterBox' }] },
  twitter: { card: 'summary_large_image', title: TITLE, description: ABOUT, images: ['/og.png'] },
};

export default function JoinLayout({ children }: { children: ReactNode }) {
  return children;
}
