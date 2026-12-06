'use client';
import type { ReactNode } from 'react';
import Nav from './Nav';
import RunningBar from './RunningBar';

export default function Page({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <>
      <Nav />
      <main className={wide ? 'page wide' : 'page'}>
        <RunningBar />
        {children}
      </main>
    </>
  );
}
