'use client';
// The pages: plain words along the top on a computer; on a phone, a tab bar at the bottom like YPT's (Home, Watch, Study,
// Friends, and More for the rest).
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { useStore } from './StoreProvider';

const icon = (d: ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);
const ICONS: Record<string, ReactNode> = {
  '/': icon(<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />),
  '/watch': icon(<><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m10 9 5 3-5 3z" /></>),
  '/study': icon(<><path d="M2 5h6a4 4 0 0 1 4 4v11a3 3 0 0 0-3-3H2z" /><path d="M22 5h-6a4 4 0 0 0-4 4v11a3 3 0 0 1 3-3h7z" /></>),
  '/coach': icon(<><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5z" /></>),
  '/insights': icon(<path d="M18 20V10M12 20V4M6 20v-6" />),
  '/search': icon(<><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>),
  '/courses': icon(<><path d="m12 3 9 4.5-9 4.5-9-4.5z" /><path d="m3 12 9 4.5 9-4.5" /><path d="m3 16.5 9 4.5 9-4.5" /></>),
  '/friends': icon(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8" /><path d="M18.5 14.3A6.5 6.5 0 0 1 21.5 20" /></>),
  '/settings': icon(<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />),
  more: icon(<><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>),
};

const PAGES = [
  ['/', 'Home'],
  ['/watch', 'Watch'],
  ['/study', 'Study'],
  ['/coach', 'Coach'],
  ['/insights', 'Insights'],
  ['/search', 'Search'],
  ['/courses', 'Courses'],
  ['/friends', 'Friends'],
  ['/settings', 'Settings'],
] as const;
const TABS = ['/', '/watch', '/study', '/friends'];

export default function Nav() {
  const path = usePathname() || '/';
  const { saveState, saveError, user } = useStore();
  const lock = (href: string) => (href === '/friends' && user?.guest ? <span className="tablock" aria-label="(needs Google sign-in)">🔒</span> : null);
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [path]);
  useEffect(() => {
    if (!more) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMore(false);
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [more]);
  const label = { saved: 'Saved', waiting: '…', saving: 'Saving…', error: '⚠ Not saved' }[saveState];
  const on = (href: string) => (href === '/' ? path === '/' : path.startsWith(href));
  const rest = PAGES.filter(([href]) => !TABS.includes(href));
  return (
    <>
      <nav className="nav">
        <Link href="/" className="brand"><i className="mark" aria-hidden="true" />ChapterBox</Link>
        <div className="links">
          {PAGES.map(([href, name]) => (
            <Link key={href} href={href} className={on(href) ? 'on' : ''}>{name}{lock(href)}</Link>
          ))}
        </div>
        <span className={`save ${saveState}`} title={saveError || undefined}>{label}</span>
      </nav>
      <nav className="tabbar" aria-label="Pages">
        {TABS.map((href) => (
          <Link key={href} href={href} className={on(href) ? 'on' : ''}>{ICONS[href]}<span>{PAGES.find((x) => x[0] === href)![1]}{lock(href)}</span></Link>
        ))}
        <button className={more || rest.some(([href]) => on(href)) ? 'on' : ''} aria-expanded={more} onClick={() => setMore(!more)}>
          {ICONS.more}<span>More</span>
        </button>
        {more && <div className="moreshade" onClick={() => setMore(false)} />}
        {more && (
          <div className="moresheet">
            {rest.map(([href, name]) => (
              <Link key={href} href={href} className={on(href) ? 'on' : ''}>{ICONS[href]}{name}</Link>
            ))}
          </div>
        )}
      </nav>
    </>
  );
}
