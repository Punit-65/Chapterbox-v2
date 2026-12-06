'use client';
// 🧭 Coach: today on the clock, the next days, deadlines and fixes, and the week in review. When the coach is off (or
// you open ⚙ Settings) the setup steps show instead. Ported from chapterbox/ui/coach_page.py.
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState, type FormEvent } from 'react';
import { Chance, CoachMessages, DayTimeline, Dot, useBrain, useForecast, useFuture, useTodayPlan } from '@/components/Coach';
import CoachSetup from '@/components/CoachSetup';
import Page from '@/components/Page';
import { useStore } from '@/components/StoreProvider';
import { useWeekReview, WeekReview } from '@/components/WeekReview';
import { fixOptions, messages, sessionName, subjectTitle } from '@/lib/coach/advice';
import { ics, weekCsv, weekRows } from '@/lib/coach/export';
import { daysFrom, energyToday, sessionDone, status, todayPlan, type PlanDay, type Sim, type Today } from '@/lib/coach/planner';
import { cfgOf, coachOn, ENERGY, PNAME, targetMin, type Level } from '@/lib/coach/schedule';
import { addBusy, busyToday, colorOf, delBusy, setEnergy, toggleDayOff } from '@/lib/coach/session';
import { brainOf, type FResult } from '@/lib/ml';
import { DAYS, dayDiff, dow, findOwner, fmt, fmtClock, fmtDay, fmtDur, fmtMin } from '@/lib/model';
import { pySum, roundHalfEven } from '@/lib/py';

type Tab = 'today' | 'days' | 'dead' | 'week';
const TABS: [Tab, string][] = [['today', '📍 Today'], ['days', '📆 Next days'], ['dead', '🎯 Deadlines'], ['week', '🗓 Week review']];

function download(name: string, text: string, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export default function CoachPage() {
  return (
    <Page>
      <Suspense>
        <Coach />
      </Suspense>
    </Page>
  );
}

function Coach() {
  const { store } = useStore();
  const q = useSearchParams();
  const router = useRouter();
  const [settings, setSettings] = useState(false);
  const fix = q.get('fix');
  const setup = settings || q.get('setup') === '1';
  const close = () => {
    setSettings(false);
    if (q.get('setup') || fix) router.replace('/coach');
  };
  const on = coachOn(store);
  return (
    <>
      <div className="row spread">
        <h1>🧭 Coach</h1>
        {on && !setup && store.videos.length > 0 && (
          <button onClick={() => setSettings(true)} title="Sleep, your week, study time, subjects">⚙ Settings</button>
        )}
      </div>
      {!store.videos.length ? (
        <p className="card">Add a course in 📚 Courses first. Then the coach can plan it.</p>
      ) : !on || setup ? (
        <CoachSetup onDone={close} />
      ) : (
        <Planned fix={fix} onFix={(key) => router.replace(key ? `/coach?fix=${encodeURIComponent(key)}` : '/coach')} />
      )}
    </>
  );
}

function Planned({ fix, onFix }: { fix: string | null; onFix: (key: string | null) => void }) {
  const { store } = useStore();
  const { t, k, now } = useTodayPlan();
  const f = useFuture(t);
  const fc = useForecast(t, f);
  const [tab, setTab] = useState<Tab>('today');
  if (!t || !f) return <p className="muted">Planning your day…</p>;
  return (
    <>
      {fix && <FixPanel key={fix} subject={fix} onClose={() => onFix(null)} />}
      <CoachMessages msgs={messages(store, t, f, now, fc)} n={4} />
      <div className="tabs big" role="tablist">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === 'today' && <TodayTab t={t} k={k} now={now} />}
      {tab === 'days' && <DaysTab t={t} f={f} now={now} k={k} />}
      {tab === 'dead' && <Deadlines t={t} f={f} fc={fc} onFix={onFix} />}
      {tab === 'week' && <WeekTab t={t} f={f} k={k} />}
    </>
  );
}

// ---------------- 📍 Today ----------------
function TodayTab({ t, k, now }: { t: Today; k: string; now: number }) {
  const { store, update } = useStore();
  const cfg = cfgOf(store);
  const target = targetMin(store, cfg, k);
  const off = !!store.settings?.offDays?.[k];
  const lv = energyToday(store, k);
  const ss = t.sessions, early = t.early || [];
  const dn = [...ss.filter((x) => sessionDone(store, x, t)), ...early];
  const tot = pySum([...ss, ...early].map((x) => x.len));
  const did = pySum(dn.map((x) => x.len));
  const energy = (e: Level) => {
    if (e === lv) return;
    update((s) => {
      setEnergy(s, k, e);
      todayPlan(s, new Date(), brainOf(s));
    }, { toast: `${ENERGY[e].i} Today is planned as ${ENERGY[e].t}` });
  };
  return (
    <>
      {target > 0 && !off && (
        <div className="energy">
          <span className="muted small">How is your energy today?</span>
          <div className="seg" role="radiogroup" aria-label="How is your energy today?">
            {(Object.keys(ENERGY) as Level[]).map((e) => (
              <button key={e} type="button" role="radio" aria-checked={e === lv} className={e === lv ? 'on' : ''} onClick={() => energy(e)}>
                {ENERGY[e].i} {ENERGY[e].n}
              </button>
            ))}
          </div>
        </div>
      )}
      <h2>Today · {DAYS[dow(k)]} {fmtDay(k)}</h2>
      <p className="muted small">
        {dn.length} of {ss.length + early.length} sessions · {fmtDur(did)} of {fmtDur(tot)} · target {fmtMin(target)}
      </p>
      {tot > 0 && <div className="bar"><i style={{ width: `${Math.min(1, did / tot) * 100}%` }} /></div>}
      {early.map((x) => (
        <p key={x.id}>✅ <s>{sessionName(store, x)}</s> · done early</p>
      ))}
      {ss.length ? (
        <DayTimeline day={{ k, sessions: ss }} t={t} now={now} />
      ) : (
        <p className="muted">{off ? '🏖 Day off.' : !target ? '😌 Rest day.' : 'No sessions left for today.'}</p>
      )}
      <Tools k={k} />
    </>
  );
}

function Tools({ k }: { k: string }) {
  const { store, update, toast } = useStore();
  const off = !!store.settings?.offDays?.[k];
  const busy = busyToday(store, k);
  const [what, setWhat] = useState('');
  const [from, setFrom] = useState('16:00');
  const [to, setTo] = useState('17:00');
  const mins = (x: string) => {
    const [h, m] = x.split(':').map(Number);
    return h * 60 + m;
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!from || !to) return;
    let err: string | null = null;
    update((s) => {
      err = addBusy(s, k, what, mins(from), mins(to));
      if (!err) todayPlan(s, new Date(), brainOf(s));
    });
    if (err) toast(err);
    else {
      toast('📅 Added. Today is planned around it');
      setWhat('');
    }
  };
  return (
    <div className="card tools">
      <b>Change today</b>
      <div className="row" style={{ marginTop: '.5rem' }}>
        <button title="The plan moves ahead and your streak stays safe"
          onClick={() => update((s) => { toggleDayOff(s, k); todayPlan(s, new Date(), brainOf(s)); }, { toast: off ? '↩ Today is planned again' : '🏖 Day off! Your plan moved ahead' })}>
          {off ? '↩ Undo day off' : '🏖 Take today off'}
        </button>
        <button title="Plan from now again, e.g. after missing a session"
          onClick={() => update((s) => void todayPlan(s, new Date(), brainOf(s), true), { toast: '↻ Re-planned from now' })}>
          ↻ Re-plan the rest of today
        </button>
      </div>
      <details className="more">
        <summary>📅 Something else happening today?{busy.length ? ` (${busy.length})` : ''}</summary>
        <p className="muted small">A class, an errand, going out… I plan today around it (today only).</p>
        {busy.map((b, i) => (
          <div className="row" key={`${i}-${b.a}`}>
            <span className="grow">📌 <b>{b.t || 'Busy'}</b> · {fmtClock(b.a)} – {fmtClock(b.b)}{b.b <= b.a ? ' (past midnight)' : ''}</span>
            <button title="Remove" aria-label={`Remove ${b.t || 'Busy'}`}
              onClick={() => update((s) => { delBusy(s, k, i); todayPlan(s, new Date(), brainOf(s)); }, { toast: '📅 Removed. Today is planned again' })}>🗑</button>
          </div>
        ))}
        <form onSubmit={add} className="busyform">
          <label>What<input type="text" value={what} maxLength={40} placeholder="e.g. Doctor, cricket, family function" onChange={(e) => setWhat(e.target.value)} /></label>
          <div className="row">
            <label>From <input type="time" step={900} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label>To <input type="time" step={900} value={to} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
          <button className="primary" type="submit">➕ Add to today</button>
        </form>
      </details>
    </div>
  );
}

// ---------------- 📆 Next days ----------------
function DaysTab({ t, f, now, k }: { t: Today; f: Sim; now: number; k: string }) {
  const { store, rev } = useStore();
  const days28 = useMemo(() => daysFrom(store, t, f, 28), [t, f, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <Next7 days={days28.slice(0, 7)} />
      <WeekTable days28={days28} now={now} k={k} />
    </>
  );
}

function Next7({ days }: { days: PlanDay[] }) {
  const { store } = useStore();
  const subj = new Map<string, number[]>();
  days.forEach((d, i) => {
    for (const x of d.sessions) {
      const name = x.rev ? '🔁 Review & flashcards' : x.self ? '📖 Self study' : subjectTitle(store, x.s);
      if (!subj.has(name)) subj.set(name, Array(days.length).fill(0));
      subj.get(name)![i] += x.len;
    }
  });
  const cols = days.map((d, i) => [(i === 0 ? 'Today' : DAYS[dow(d.k)]), fmtDay(d.k) + (d.off === 'off' ? ' (off)' : d.off === 'rest' ? ' (rest)' : '')]);
  const tot = days.map((d) => pySum(d.sessions.map((x) => x.len)));
  const cell = (v: number) => (v ? fmtMin(v / 60) : '–');
  return (
    <>
      <h2>📆 Next 7 days</h2>
      <div className="scroll">
        <table className="grid">
          <thead>
            <tr><th>Subject</th>{cols.map(([a, b], i) => <th key={i}>{a}<br /><span className="muted small">{b}</span></th>)}<th>Total</th></tr>
          </thead>
          <tbody>
            {[...subj].map(([n, v]) => (
              <tr key={n}><td>{n}</td>{v.map((x, i) => <td key={i}>{cell(x)}</td>)}<td>{fmtMin(pySum(v) / 60)}</td></tr>
            ))}
            <tr className="total"><td>Total study</td>{tot.map((x, i) => <td key={i}>{cell(x)}</td>)}<td>{fmtMin(pySum(tot) / 60)}</td></tr>
          </tbody>
        </table>
      </div>
    </>
  );
}

const WEEKS = ['This week', 'Next week', 'In 2 weeks', 'In 3 weeks'];
function WeekTable({ days28, now, k }: { days28: PlanDay[]; now: number; k: string }) {
  const { store } = useStore();
  const [w, setW] = useState(0);
  const days = days28.slice(7 * w, 7 * (w + 1));
  const rows = weekRows(store, days, k);
  const calendar = () => {
    const [text] = ics(store, days28, now, { appUrl: location.origin, k });
    download('chapterbox-coach.ics', text, 'text/calendar');
  };
  const n = useMemo(() => ics(store, days28, now, { k })[1], [days28, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const perDay = new Map<string, [number, number]>();
  const perSub = new Map<string, [number, number]>();
  for (const r of rows) {
    const d = perDay.get(r.Date) ?? [0, 0], s = perSub.get(r.Subject) ?? [0, 0];
    perDay.set(r.Date, [d[0] + r._video_s, d[1] + r._study_s]);
    perSub.set(r.Subject, [s[0] + r._video_s, s[1] + r._study_s]);
  }
  const subs = [...perSub].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)); // by name, like the Streamlit app
  const total = pySum(subs.map(([, x]) => x[1]));
  return (
    <>
      <h2>📋 Week timetable</h2>
      <button onClick={calendar} disabled={!n}>📲 Add the next 4 weeks to my phone calendar (.ics)</button>
      <div className="seg" role="radiogroup" aria-label="Week" style={{ margin: '.8rem 0' }}>
        {WEEKS.map((x, i) => <button key={x} type="button" role="radio" aria-checked={i === w} className={i === w ? 'on' : ''} onClick={() => setW(i)}>{x}</button>)}
      </div>
      {!rows.length ? (
        <p className="muted small">Nothing planned in this week.</p>
      ) : (
        <>
          <div className="scroll">
            <table className="grid">
              <thead><tr><th>Date</th><th>Day</th><th>Start</th><th>End</th><th>Subject</th><th>What to study</th><th>Video</th><th>Study time</th></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    <td>{fmtDay(r.Date)}</td><td>{r.Day}</td><td>{r.Start}</td><td>{r.End}</td>
                    <td><Dot color={colorOf(store, r._key && r._key !== 'rev' && r._key !== 'self' ? r._key : null)} />{r.Subject}</td>
                    <td className="what">{r['What to study']}</td><td>{r.Video}</td><td>{r['Study time']}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="two" style={{ marginTop: '.8rem' }}>
            <table className="grid">
              <thead><tr><th>Day</th><th>Video</th><th>Study time</th></tr></thead>
              <tbody>{[...perDay].map(([d, [v, s]]) => <tr key={d}><td>{DAYS[dow(d)]} {fmtDay(d)}</td><td>{fmt(v)}</td><td>{fmt(s)}</td></tr>)}</tbody>
            </table>
            <table className="grid">
              <thead><tr><th>Subject</th><th>Video</th><th>Study time</th><th>Share</th></tr></thead>
              <tbody>
                {subs.map(([n, [v, s]]) => (
                  <tr key={n}><td>{n}</td><td>{v ? fmt(v) : '–'}</td><td>{fmt(s)}</td><td>{total ? `${roundHalfEven((s / total) * 100)}%` : '–'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            Week total: <b>{fmt(pySum(rows.map((r) => r._video_s)))}</b> of video · <b>{fmt(pySum(rows.map((r) => r._study_s)))}</b> of study.
            Study time = video × your pace (pausing, notes), plus practice.
          </p>
          <button onClick={() => download('chapterbox-week.csv', weekCsv(rows), 'text/csv')}>⬇️ CSV (opens in Excel and Google Sheets)</button>
        </>
      )}
    </>
  );
}

// ---------------- 🎯 Deadlines ----------------
function Deadlines({ t, f, fc, onFix }: { t: Today; f: Sim; fc: FResult | null; onFix: (key: string) => void }) {
  const { store } = useStore();
  const rows = status(store, t, f);
  if (!rows.length) return <p className="muted">No subjects to plan yet.</p>;
  const chance = (key: string) => fc?.subjects?.[key]?.p_on_time ?? null;
  const late = rows.filter((x) => x.late || (!x.done && x.due && (chance(x.key) ?? 1) < 0.6));
  return (
    <>
      <h2>🎯 Subjects & deadlines</h2>
      <div className="scroll">
        <table className="grid">
          <thead>
            <tr>
              <th>Subject</th><th>Video left</th><th>Study left</th><th>Priority</th><th>Deadline</th><th>Plan finishes</th><th>Status</th>
              <th title="From your real day-to-day habits: how often you do what is planned">🤖 Chance on time</th><th>🤖 Likely finish</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => {
              const state = x.done ? '✅ done'
                : x.late ? '⚠️ ' + (x.due < t.date ? 'deadline passed' : x.finish ? `${dayDiff(x.due, x.finish)} days late` : 'too late')
                : x.tight ? '⏳ just in time' : x.due ? '✅ on time' : '';
              return (
                <tr key={x.key} className={x.late ? 'late' : ''}>
                  <td><Dot color={colorOf(store, x.key)} />{x.title}</td>
                  <td>{x.done ? '–' : fmtDur(x.vleft)}</td>
                  <td>{x.done ? '–' : fmtDur(x.left)}</td>
                  <td>{PNAME[x.sub.prio]}</td>
                  <td>{x.due ? fmtDay(x.due) : '–'}</td>
                  <td>{x.done ? '–' : x.finish ? fmtDay(x.finish) : 'over a year'}</td>
                  <td>{state}</td>
                  <td>{!x.done && chance(x.key) !== null ? <Chance p={chance(x.key)!} /> : ''}</td>
                  <td>{!x.done && fc?.subjects?.[x.key]?.p50 ? fmtDay(fc.subjects[x.key].p50!) : '–'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {fc && (
        <p className="muted small">
          🤖 Chances come from {fc.n} days of your history ({fc.source === 'plans' ? 'your plans' : fc.source === 'targets' ? 'your daily targets' : 'a starting guess until there is history'}):
          you usually do about <b>{roundHalfEven(fc.adherence * 100)}%</b> of a day&apos;s plan.
        </p>
      )}
      {late.length > 0 && (
        <div className="row" style={{ marginTop: '.6rem' }}>
          {late.map((x) => <button key={x.key} onClick={() => onFix(x.key)}>🛠 Fix {Array.from(x.title).slice(0, 28).join('')}</button>)}
        </div>
      )}
    </>
  );
}

/** 🛠 A subject that is behind: real options, each worked out, and what each does to your other subjects. */
function FixPanel({ subject, onClose }: { subject: string; onClose: () => void }) {
  const { store, rev, update } = useStore();
  const o = findOwner(store, subject);
  const brain = useBrain();
  const res = useMemo(() => (o ? fixOptions(store, subject, new Date(), brain) : null), [subject, rev, brain]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!o || !res) return null;
  const apply = (coach: Record<string, unknown>) => {
    update((s) => {
      s.settings.coach = structuredClone(coach);
      todayPlan(s, new Date(), brainOf(s), true);
    }, { toast: '🛠 Done. Your plan is updated' });
    onClose();
  };
  return (
    <div className="card fix">
      <p>
        <b>🛠 {o.title}</b> · deadline <b>{res.due ? fmtDay(res.due) : '–'}</b> · at this pace it finishes{' '}
        <b>{res.finish ? fmtDay(res.finish) : 'more than a year from now'}</b>
      </p>
      {res.options.map((op, i) => {
        const others = op.others.map((x) => subjectTitle(store, x)).join(', ');
        return (
          <div className="row fixop" key={i}>
            <span className="grow">
              <b>{op.label}</b> ·{' '}
              {op.ok ? `✅ finishes ${fmtDay(op.finish!)}, on time` : op.finish ? `⚠️ finishes ${fmtDay(op.finish)}: better, still late` : '⚠️ still late'}
              {others && ` · makes ${others} late`}
            </span>
            <button className={op.ok && !others ? 'primary' : ''} onClick={() => apply(op.coach)}>Apply</button>
          </div>
        );
      })}
      {!res.options.length && <p className="muted">Nothing simple fixes it. Try a later deadline or more study time in ⚙ Coach settings.</p>}
      <button onClick={onClose}>Close</button>
    </div>
  );
}

// ---------------- 🗓 Week review ----------------
function WeekTab({ t, f, k }: { t: Today; f: Sim; k: string }) {
  const r = useWeekReview(t, f, k);
  return <WeekReview r={r} />;
}
