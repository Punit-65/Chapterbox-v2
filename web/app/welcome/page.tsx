// The page marketing links point to (with ?ref= tags). StoreProvider lets it through without a sign-in check, so it's
// full static HTML that link previews and search engines can read.
import type { Metadata } from 'next';
import Landing from '@/components/Landing';

export const metadata: Metadata = { alternates: { canonical: '/welcome' } };

export default function Welcome() {
  return <Landing />;
}
