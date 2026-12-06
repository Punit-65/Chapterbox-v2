'use client';
import type { ReactNode } from 'react';
import Nav from './Nav';

export default function Page({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <>
      <Nav />
      <main className={wide ? 'page wide' : 'page'}>{children}</main>
    </>
  );
}
