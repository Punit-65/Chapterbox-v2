'use client';
// 🏠 Home, in the style of YPT (the study-timer app) like the Streamlit app's: today's study time ticking (a running timer
// included) against your daily goal, 🎯 D-days, today's tasks (your own to-dos), your subjects, the 📆 study calendar and
// this week.
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import Page from '@/components/Page';
import { useStore } from '@/components/StoreProvider';
import { dueCards } from '@/lib/cards';
import {
  addDday, addTodo, calendarData, dayDiff, ddayRows, delDday, delTodo, dLabel, fmtDay, hms, LEVEL_NAMES, monthView, myDdays, short, tickTodo,
  todosFor, type Dday, type Month,
} from '@/lib/home';
import {
  addDays, dueReviews, findOwner, fmtDur, isSelf, localNow, ownerKey, owners, partName, progress, resume, streak, studied, today, tzOf,
  type Course, type Owner, type Store,
} from '@/lib/model';
import { nextTopic, running, startSelf } from '@/lib/selfstudy';
import { dailyGoal } from '@/lib/social';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const finished = (s: Store, o: Owner) => {
  const p = progress(s, o);
  return !!p.total && p.done >= p.total;
};

export default function Home() {
  const { store, update } = useStore();
  const k = today(store);
  const subjects = owners(store).filter((o) => progress(store, o).total > 0);
  const busy = !!running(store);
  const days = Array.from({ length: 7 }, (_, i) => addDays(k, i - 6));
  const most = Math.max(3600, ...days.map((d) => studied(store.stats[d])));
  const dr = dueReviews(store, k).length, dc = dueCards(store, k).length;
  const sd = store.stats[k];

  return (
    <Page>
      <Top />
      <TodayClock />

      {(dr > 0 || dc > 0) && (
        <Link className="card due-link" href="/study">
          <b>🔁 Reviews & flashcards</b>
          <span className="muted">
            {[dr ? `${dr} review${dr !== 1 ? 's' : ''} due` : '', dc ? `${dc} card${dc !== 1 ? 's' : ''} due` : ''].filter(Boolean).join(' · ')}
          </span>
          <span className="go">Start →</span>
        </Link>
      )}

      <Tasks />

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

      <Calendar />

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

/** Hello, the date, and 🎯 what you count down to (with the editor for your own D-days). */
function Top() {
  const { store, update, toast } = useStore();
  const [open, setOpen] = useState(false);
  const [t, setT] = useState('');
  const [d, setD] = useState('');
  const k = today(store);
  const hour = Math.floor(localNow(tzOf(store)).min / 60);
  const rows = ddayRows(store, k).slice(0, 3);
  const mine = myDdays(store, k);
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!d) return;
    const got: { x: Dday | null } = { x: null };
    update((s) => void (got.x = addDday(s, t, d, Date.now())));
    if (!got.x) return toast('That date doesn’t look right');
    const n = dayDiff(k, got.x.d);
    toast(n > 0 ? `🎯 D-${n} · ${got.x.t}` : `🎯 ${got.x.t}`);
    setT('');
    setD('');
  };
  return (
    <>
      <div className="hello">
        <div>
          <b>{['Good morning', 'Good afternoon', 'Good evening'][hour < 12 ? 0 : hour < 17 ? 1 : 2]} 👋</b>
          <span className="muted"> {WEEKDAYS[new Date(k + 'T12:00:00Z').getUTCDay()]}, {fmtDay(k)}</span>
        </div>
        <div className="ddays">
          {rows.map((x, i) => (
            <span key={i} className={`dd${x.mine ? ' mine' : ''}`} title={`${x.t} · ${x.date}`}><b>{x.n ? `D-${x.n}` : 'D-day'}</b> {x.t}</span>
          ))}
          <button className="icon" onClick={() => setOpen(!open)} title="Add a D-day: an exam or a goal date to count down to" aria-expanded={open}>
            🎯{rows.length ? '' : ' Add a D-day'}
          </button>
        </div>
      </div>
      {open && (
        <div className="card ddf">
          {mine.map((x) => (
            <div className="ddrow" key={x.id}>
              <b>{dLabel(x.n)}</b>
              <span className="grow">{x.t} · {x.date}</span>
              <button className="x" title="Remove" aria-label={`Remove ${x.t}`} onClick={() => update((s) => void delDday(s, x.id), { toast: 'Removed' })}>✕</button>
            </div>
          ))}
          <form className="row" onSubmit={add}>
            <input type="text" value={t} maxLength={40} placeholder="What is it? (e.g. Finals)" aria-label="D-day name" onChange={(e) => setT(e.target.value)} />
            <input type="date" value={d} required aria-label="D-day date" onChange={(e) => setD(e.target.value)} />
            <button className="primary">Add D-day</button>
          </form>
          <p className="muted small">Deadlines you gave subjects in the 🧭 coach show up here by themselves.</p>
        </div>
      )}
    </>
  );
}

/** Today's study time, ticking while a timer runs, against today's goal. */
function TodayClock() {
  const { store } = useStore();
  const run = running(store);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!run) return;
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [run]);
  const k = today(store);
  const total = studied(store.stats[k]) + (run?.start ? Math.max(0, Date.now() / 1000 - run.start) : 0);
  const goal = dailyGoal(store, k);
  const p = goal ? Math.min(1, total / goal) : 0;
  const st = streak(store, k);
  return (
    <div className="card todaybox">
      <div className="muted small">{run ? 'Studied today, this session included' : 'Studied today'}</div>
      <div className="clock">{hms(total)}</div>
      {goal ? (
        <>
          <div className={`bar${p >= 1 ? ' ok' : ''}`}><i style={{ width: `${(p * 100).toFixed(1)}%` }} /></div>
          <div className="muted small">{p >= 1 ? `Goal reached ✓ (${short(goal)})` : `${Math.floor(p * 100)}% of today's ${short(goal)}`}</div>
        </>
      ) : (
        <div className="muted small">Rest day 🌿</div>
      )}
      <div className="stats" style={{ marginTop: '.6rem' }}>
        <div><div className="n">🔥 {st}</div><div className="muted small">{st ? `day${st === 1 ? '' : 's'} in a row` : 'study today to start a streak'}</div></div>
        <div><div className="n">{store.stats[k]?.c || 0}</div><div className="muted small">chapters done today</div></div>
      </div>
    </div>
  );
}

/** Today's tasks: your own to-dos (older ones not done yet carry over). */
function Tasks() {
  const { store, update, toast } = useStore();
  const [text, setText] = useState('');
  const [key, setKey] = useState('');
  const k = today(store);
  const xs = todosFor(store, k);
  const done = xs.filter((x) => x.done).length;
  const pick = owners(store).filter((o) => !finished(store, o));
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    update((s) => void addTodo(s, text, key || null, today(s), Date.now()), { toast: '✏️ Added to today' });
    setText('');
  };
  return (
    <div className="card tasks">
      <div className="row">
        <h3 className="grow" style={{ margin: 0 }}>Today&apos;s tasks</h3>
        {xs.length > 0 && <span className="muted small">{done}/{xs.length} done</span>}
      </div>
      {!xs.length && <p className="muted small">No tasks yet. Add one below: they carry over to the next day until you tick them.</p>}
      {xs.map((x) => {
        const o = x.s ? findOwner(store, x.s) : null;
        const sub = [o ? o.title : '', x.day && x.day !== k ? 'from ' + fmtDay(x.day) : ''].filter(Boolean).join(' · ');
        return (
          <div className={`task${x.done ? ' done' : ''}`} key={x.id}>
            <button className={`tick${x.done ? ' on' : ''}`} aria-label={(x.done ? 'Not done: ' : 'Done: ') + x.text}
              title={x.done ? 'Not done after all' : 'Done'}
              onClick={() => {
                const got = { on: false };
                update((s) => void (got.on = !!tickTodo(s, x.id, today(s))?.done));
                toast(got.on ? '✅ Done!' : '↩ Not done');
              }}>
              {x.done ? '✓' : ''}
            </button>
            <div className="grow">
              <div className="t">{x.text}</div>
              {sub && <div className="muted small">{sub}</div>}
            </div>
            <button className="x" title="Remove" aria-label={`Remove ${x.text}`} onClick={() => update((s) => void delTodo(s, x.id), { toast: 'Removed' })}>✕</button>
          </div>
        );
      })}
      <form className="row add" onSubmit={add}>
        <input type="text" value={text} maxLength={140} placeholder="＋ Add a task" aria-label="New task" enterKeyHint="done" onChange={(e) => setText(e.target.value)} />
        <select value={key} aria-label="Subject" onChange={(e) => setKey(e.target.value)}>
          <option value="">No subject</option>
          {pick.map((o) => <option key={ownerKey(o)} value={ownerKey(o)}>{Array.from(o.title).slice(0, 40).join('')}</option>)}
        </select>
        <button>Add</button>
      </form>
    </div>
  );
}

/** 📆 Every day you studied, a month at a time (like YPT's), with ✓ on days you reached your goal. */
function Calendar() {
  const { store, update } = useStore();
  const c = calendarData(store, today(store));
  const now: Month = { y: +c.today.slice(0, 4), m: +c.today.slice(5, 7) - 1 };
  const [at, setAt] = useState<Month | null>(null);
  const cur = at ?? now;
  const m = monthView(c, cur);
  const first = new Date(Date.UTC(cur.y, cur.m, 1));
  const name = first.toLocaleDateString('en-IN', { month: 'long', timeZone: 'UTC' });
  const nameShort = first.toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' });
  const move = (n: number) => {
    const t = cur.y * 12 + cur.m + n, y = Math.floor(t / 12), mm = t - y * 12;
    setAt(y === now.y && mm === now.m ? null : { y, m: mm });
  };
  if (!Object.keys(c.days).length) return null; // from your first minute of study on
  return (
    <div className="card cal">
      <div className="row">
        <h3 className="grow" style={{ margin: 0 }}>📆 Study calendar</h3>
        {c.open ? (
          <span className="row calnav">
            <button onClick={() => move(-1)} disabled={!m.canBack} title="Month before" aria-label="Month before">◀</button>
            <b>{name} {cur.y}</b>
            <button onClick={() => move(1)} disabled={m.isNow} title="Month after" aria-label="Month after">▶</button>
            {!m.isNow && <button onClick={() => setAt(null)}>This month</button>}
          </span>
        ) : (
          <span className="muted small">{name}: {short(m.total)}</span>
        )}
        <button onClick={() => update((s) => void (s.settings.hmOpen = !c.open))}>{c.open ? '▾ Hide' : '▸ Show'}</button>
      </div>
      {c.open && (
        <>
          <div className="chips">
            <div><b>{short(m.total)}</b><span>studied in {name}</span></div>
            <div><b>{short(m.average)}</b><span>average a day</span></div>
            <div><b>{m.studied}<small> of {m.past}</small></b><span>days you studied</span></div>
            <div><b>{m.best ? short(m.best.secs) : '–'}</b><span>{m.best ? `best day, ${m.best.d} ${nameShort}` : 'best day'}</span></div>
          </div>
          <div className="wk">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((x) => <span key={x}>{x}</span>)}</div>
          <div className="grid">
            {Array.from({ length: m.blank }, (_, i) => <i key={`b${i}`} />)}
            {m.days.map((x) => {
              const tip = new Date(x.k + 'T12:00:00Z').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) +
                (x.future ? '' : ': ' + (x.level ? `${short(x.secs)} studied` : x.off ? 'day off' : 'nothing studied') + (x.hit ? ', goal reached' : ''));
              return (
                <div key={x.k} className={`day lv${x.level}${x.k === c.today ? ' today' : ''}${x.future ? ' fut' : ''}`} title={tip} aria-label={tip}>
                  <span className="dn">{x.d}</span>
                  <span className="dh">{x.level ? short(x.secs) : x.off && !x.future ? '🏖' : ''}</span>
                  {x.hit && <span className="dk">✓</span>}
                </div>
              );
            })}
          </div>
          <div className="leg">
            <span><i className="lv0" />none</span>
            {LEVEL_NAMES.map((t, i) => <span key={t}><i className={`lv${i + 1}`} />{t}</span>)}
            <span>✓ goal reached</span>
          </div>
        </>
      )}
    </div>
  );
}
