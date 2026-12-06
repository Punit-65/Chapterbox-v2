'use client';
import Link from 'next/link';
import Page from '@/components/Page';
import { useStore } from '@/components/StoreProvider';
import { addDays, fmt, fmtDur, ownerKey, partName, progress, resume, streak, studied, today, ytOwners } from '@/lib/model';

export default function Home() {
  const { store } = useStore();
  const k = today(store);
  const sd = store.stats[k];
  const subjects = ytOwners(store);
  const days = Array.from({ length: 7 }, (_, i) => addDays(k, i - 6));
  const most = Math.max(3600, ...days.map((d) => studied(store.stats[d])));

  return (
    <Page>
      <div className="card">
        <div className="muted small">Studied today</div>
        <div className="clock">{fmt(studied(sd))}</div>
        <div className="stats">
          <div><div className="n">🔥 {streak(store, k)}</div><div className="muted small">day streak</div></div>
          <div><div className="n">{sd?.c || 0}</div><div className="muted small">chapters done today</div></div>
        </div>
      </div>

      <h2>Your subjects</h2>
      {subjects.length === 0 && (
        <div className="card">
          <p>No courses yet.</p>
          <p className="muted">Add a YouTube playlist or lecture, or bring your data from the ChapterBox app with a backup file.</p>
          <Link className="btn primary" href="/courses">📚 Add a course</Link>
        </div>
      )}
      <div className="cards">
        {subjects.map((o) => {
          const pr = progress(store, o);
          const r = resume(store, o);
          const secsToday = sd?.o?.[ownerKey(o)] || 0;
          return (
            <div className="card" key={ownerKey(o)}>
              <div style={{ fontWeight: 600 }}>{o.title}</div>
              <div className="muted small">
                {pr.done}/{pr.total} done{secsToday > 0 && ` · ${fmtDur(secsToday)} today`}
              </div>
              <div className="bar" style={{ margin: '.5rem 0' }}>
                <i style={{ width: `${pr.total ? (pr.done / pr.total) * 100 : 0}%` }} />
              </div>
              {r && (
                <Link className="btn primary" href={`/watch?v=${encodeURIComponent(r.v.id)}&p=${r.p.idx}`}>
                  ▶ {pr.done === pr.total && pr.total ? 'Watch again' : 'Continue'}
                </Link>
              )}
              {r && <div className="muted small" style={{ marginTop: '.4rem' }}>Next: {partName(r.v, r.p)}</div>}
            </div>
          );
        })}
      </div>

      <h2>This week</h2>
      <div className="card">
        <div className="week">
          {days.map((d) => (
            <div className="d" key={d} title={`${d}: ${fmtDur(studied(store.stats[d]))}`}>
              <i style={{ height: `${(studied(store.stats[d]) / most) * 60}px` }} />
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(d + 'T12:00:00Z').getUTCDay()]}
            </div>
          ))}
        </div>
        <p className="muted small">Total: {fmtDur(days.reduce((a, d) => a + studied(store.stats[d]), 0))}</p>
      </div>
    </Page>
  );
}
