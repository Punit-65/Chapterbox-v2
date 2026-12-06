'use client';
import Link from 'next/link';
import Page from '@/components/Page';
import { useStore } from '@/components/StoreProvider';
import { dueCards } from '@/lib/cards';
import { addDays, dueReviews, fmt, fmtDur, isSelf, ownerKey, owners, partName, progress, resume, streak, studied, today, type Course } from '@/lib/model';
import { nextTopic, running, startSelf } from '@/lib/selfstudy';

export default function Home() {
  const { store, update } = useStore();
  const k = today(store);
  const sd = store.stats[k];
  const subjects = owners(store).filter((o) => progress(store, o).total > 0);
  const busy = !!running(store);
  const days = Array.from({ length: 7 }, (_, i) => addDays(k, i - 6));
  const most = Math.max(3600, ...days.map((d) => studied(store.stats[d])));
  const dr = dueReviews(store, k).length, dc = dueCards(store, k).length;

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

      {(dr > 0 || dc > 0) && (
        <Link className="card due-link" href="/study">
          <b>🔁 Reviews & flashcards</b>
          <span className="muted">
            {[dr ? `${dr} review${dr !== 1 ? 's' : ''} due` : '', dc ? `${dc} card${dc !== 1 ? 's' : ''} due` : ''].filter(Boolean).join(' · ')}
          </span>
          <span className="go">Start →</span>
        </Link>
      )}

      <h2>Your subjects</h2>
      {subjects.length === 0 && (
        <div className="card">
          <p>No courses yet.</p>
          <p className="muted">Add a YouTube playlist or lecture, your own book or topic list, or bring your data from the ChapterBox app with a backup file.</p>
          <div className="row">
            <Link className="btn primary" href="/courses">📚 Add a course</Link>
            <Link className="btn" href="/study?tab=material">📖 Add your own material</Link>
          </div>
        </div>
      )}
      <div className="cards">
        {subjects.map((o) => {
          const pr = progress(store, o);
          const own = isSelf(o);
          const r = own ? null : resume(store, o);
          const nxt = own ? nextTopic(store, o as Course) : null;
          const secsToday = (sd?.o?.[ownerKey(o)] || 0) + (sd?.p?.[ownerKey(o)] || 0);
          return (
            <div className="card" key={ownerKey(o)}>
              <div style={{ fontWeight: 600 }}>{own ? '📖 ' : ''}{o.title}</div>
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
              {nxt && !busy && (
                <button className="primary" onClick={() => update((s) => void startSelf(s, ownerKey(o), 'read', today(s), { vid: nxt.id }), { toast: '⏱ Timer on. Good luck!' })}>
                  ⏱ Study next
                </button>
              )}
              {nxt && <div className="muted small" style={{ marginTop: '.4rem' }}>Next: {nxt.title}</div>}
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
