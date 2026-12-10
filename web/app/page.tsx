'use client';
// 🏠 Home, in the style of YPT (the study-timer app) like the Streamlit app's: today's study time ticking (a running timer
// included) against your daily goal, 🎯 D-days, today's tasks (the 🧭 coach's sessions and your own to-dos), your subjects
// with a ▶ each, the 📆 study calendar, this week, the week in review on Sundays and what the coach has to say.
// Someone new (came in through the first-day page, has lectures, under 5 minutes of study in all) gets a short Home
// instead: the chapter to go on with and their first 5 minutes filling up (components/FirstDay.tsx), the reminder offer,
// their subjects and friends. "Show everything" opens the whole Home; after 5 minutes it's the whole Home by itself.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { CoachBox, Subjects, Tasks } from '@/components/Board';
import { FirstSteps } from '@/components/FirstDay';
import FriendsFeed from '@/components/FriendsFeed';
import { InstallOffer } from '@/components/Install';
import Page from '@/components/Page';
import { ReminderOffer } from '@/components/Reminder';
import { useStore } from '@/components/StoreProvider';
import { WeekReviewSunday } from '@/components/WeekReview';
import { isNewcomer } from '@/lib/firstday';
import { addDday, bestStreak, calendarData, dayDiff, ddayRows, delDday, dLabel, fmtDay, hms, LEVEL_NAMES, monthView, myDdays, short, type Dday, type Month } from '@/lib/home';
import { addDays, fmtDur, localNow, owners, progress, streak, studied, today, tzOf } from '@/lib/model';
import { atText, remindOf } from '@/lib/remind';
import { running } from '@/lib/selfstudy';
import { dailyGoal } from '@/lib/social';
import { EXAMS } from '@/lib/starters';
import { cloudOn } from '@/lib/supabase';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** Brand new (signed in, nothing added, never seen the first-day steps or the tour): the first-day page instead. */
const isNew = (s: ReturnType<typeof useStore>['store']) =>
  cloudOn() && !s.settings?.start && !s.settings?.tour && !s.courses.length && !s.videos.length && !Object.keys(s.stats || {}).length;

export default function Home() {
  const { store } = useStore();
  const router = useRouter();
  const fresh = isNew(store);
  const [all, setAll] = useState(false);
  useEffect(() => {
    if (fresh) router.replace('/start');
  }, [fresh, router]);
  if (fresh) return null; // (not even the tour: the first-day page shows instead)
  const k = today(store);
  const subjects = owners(store).filter((o) => progress(store, o).total > 0);
  if (cloudOn() && !all && subjects.length && isNewcomer(store))
    return (
      <Page>
        <Top />
        <FirstSteps />
        <ReminderOffer where="home" />
        <InstallOffer />
        <Subjects />
        <FriendsFeed />
        <p className="homeall"><button className="link small" onClick={() => setAll(true)}>Show everything: tasks, calendar, coach</button></p>
      </Page>
    );
  const days = Array.from({ length: 7 }, (_, i) => addDays(k, i - 6));
  const most = Math.max(3600, ...days.map((d) => studied(store.stats[d])));

  return (
    <Page>
      <Top />
      <TodayClock />
      <ReminderOffer where="home" />
      <InstallOffer />

      <Tasks />

      {subjects.length === 0 ? (
        <div className="card">
          <div className="bh">Subjects</div>
          <p style={{ marginTop: 0 }}>No courses yet.</p>
          {cloudOn() && (
            <>
              <p className="muted">Preparing for JEE or NEET, learning to code, or studying ECE? Add free full courses in one tap, already split into chapters.</p>
              <div className="row" style={{ marginBottom: '.7rem' }}>
                {EXAMS.map((e) => <Link key={e.id} className="btn primary" href={`/start?exam=${e.id}`}>{e.cta}</Link>)}
              </div>
            </>
          )}
          <p className="muted">Or add any YouTube playlist or lecture, your own book or topic list, or bring your data from the ChapterBox app with a backup file.</p>
          <div className="row">
            <Link className={cloudOn() ? 'btn' : 'btn primary'} href="/courses" data-tour="add-course">Add a course</Link>
            <Link className="btn" href="/study?tab=material">Add your own material</Link>
          </div>
        </div>
      ) : (
        <Subjects />
      )}

      <FriendsFeed />

      <Calendar />

      <div className="card">
        <div className="bh">This week</div>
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
      <WeekReviewSunday />
      <CoachBox />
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
  const counted = total >= 60; // (a running timer counts once it's past a minute; it's saved when you stop it)
  const now = counted && !(studied(store.stats[k]) >= 60) ? st + 1 : st;
  const rem = remindOf(store);
  const best = bestStreak(store);
  return (
    <div className="card todaybox">
      <div className="streakrow">
        <span className={`streak${counted ? ' on' : now ? ' due' : ''}`} title="Days in a row with at least a minute of study (days off don’t break it)">
          <span aria-hidden="true">🔥</span> <b>{now}</b> {now === 1 ? 'day' : 'days'}
        </span>
        <span className="small grow">
          {counted
            ? `Today counts ✓ Come back tomorrow for ${now + 1}.`
            : now
              ? `Study a minute today to make it ${now + 1}.`
              : 'Study a minute today to start a streak.'}
        </span>
        {rem?.on && <Link className="small muted" href="/settings#reminder" title="Daily reminder">🔔 {atText(rem.at)}</Link>}
      </div>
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
        <div><div className="n">{Math.max(best, now)}</div><div className="muted small">best streak (days)</div></div>
        <div><div className="n">{store.stats[k]?.c || 0}</div><div className="muted small">chapters done today</div></div>
      </div>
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
        <div className="bh grow" style={{ margin: 0 }}>Study calendar</div>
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
        <button className="link" onClick={() => update((s) => void (s.settings.hmOpen = !c.open))}>{c.open ? 'Hide' : 'Show'}</button>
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
