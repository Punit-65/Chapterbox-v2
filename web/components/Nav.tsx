'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useStore } from './StoreProvider';

const PAGES = [
  ['/', '🏠', 'Home'],
  ['/watch', '▶️', 'Watch'],
  ['/study', '📖', 'Self study'],
  ['/coach', '🧭', 'Coach'],
  ['/insights', '🤖', 'Insights'],
  ['/search', '🔎', 'Search'],
  ['/courses', '📚', 'Courses'],
  ['/friends', '👥', 'Friends'],
  ['/settings', '⚙️', 'Settings'],
] as const;

export default function Nav() {
  const path = usePathname();
  const { saveState, saveError } = useStore();
  const label = { saved: '✓ Saved', waiting: '…', saving: 'Saving…', error: '⚠ Not saved' }[saveState];
  return (
    <nav className="nav">
      <Link href="/" className="brand">🎬 ChapterBox</Link>
      <div className="links">
        {PAGES.map(([href, icon, name]) => (
          <Link key={href} href={href} className={(href === '/' ? path === '/' : path?.startsWith(href)) ? 'on' : ''}>
            <span aria-hidden="true">{icon}</span> <span className="name">{name}</span>
          </Link>
        ))}
      </div>
      <span className={`save ${saveState}`} title={saveError || undefined}>{label}</span>
    </nav>
  );
}
