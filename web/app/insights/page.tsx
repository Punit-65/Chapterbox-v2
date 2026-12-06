'use client';
// 🤖 Insights: what the four small models learned from your own history (how long an hour of video really takes you,
// when you really study, your chances to finish on time, which chapters will be hard), and switches for what the plan
// uses. Ported from chapterbox/ui/insights.py; the charts are components/Charts.tsx.
import Link from 'next/link';
import { useState } from 'react';
import { COLORS, Columns, Figure, HBars, Heatmap, Meter, niceTicks, Tiles, type Col } from '@/components/Charts';
import { Chance, Md, useBrain, useForecast, useFuture, useTodayPlan } from '@/components/Coach';
import Page from '@/components/Page';
import { useStore } from '@/components/StoreProvider';
import { subjectTitle, unitLabel } from '@/lib/coach/advice';
import { daysFrom, status, todayPlan, type Sim, type Today } from '@/lib/coach/planner';
import { cfgOf, coachOn } from '@/lib/coach/schedule';
import { brainOf, pyRound, type Brain } from '@/lib/ml';
import {
  addDays, DAYS, dayDiff, dow, findOwner, findPart, findVideo, fmtClock, fmtDay, fmtDur, ownerKey, ownerOf, ruleDifficulty, studyClock, WEEK,
} from '@/lib/model';
import { roundHalfEven } from '@/lib/py';
import { KINDS } from '@/lib/selfstudy';

type Tab = 'pace' | 'times' | 'forecast' | 'hard' | 'self';
const TABS: [Tab, string][] = [['pace', 'Real pace'], ['times', 'Best times'], ['forecast', 'Finish forecast'], ['hard', 'Hard chapters'], ['self', 'Self study']];
const LEVEL = (sc: number) => (sc < 2.3 ? '🟢 Easy' : sc < 3.5 ? '🟡 Medium' : '🔴 Hard');
const hourName = (h: number) => `${((h + 11) % 12) + 1} ${h % 24 < 12 ? 'AM' : 'PM'}`;

export default function InsightsPage() {
  return (
    <Page>
      <Insights />
    </Page>
  );
}

function Insights() {
  const { store } = useStore();
  const [tab, setTab] = useState<Tab>('pace');
  const b = useBrain();
  const { t } = useTodayPlan(); // today's plan (null while the coach is off), made once for the two tabs that use it
  const f = useFuture(tab === 'forecast' || tab === 'hard' ? t : null);
  return (
    <>
      <h1>Insights</h1>
      <p className="lead">
        Four small models trained on your own study history. The more you use ChapterBox (start ▶ and finish ✓ sessions, rate chapters), the better they get.
      </p>
      {!store.videos.length ? (
        <p className="card">Add a course in <Link href="/courses">Courses</Link> first.</p>
      ) : (
        <>
          <div className="tabs" role="tablist">
            {TABS.map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>
            ))}
          </div>
          {tab === 'pace' && <PaceTab b={b} />}
          {tab === 'times' && <TimesTab b={b} />}
          {tab === 'forecast' && <ForecastTab t={t} f={f} />}
          {tab === 'hard' && <HardTab b={b} t={t} f={f} />}
          {tab === 'self' && <SelfTab />}
        </>
      )}
    </>
  );
}

/** A switch for what the plan uses (on unless you switched it off); today's plan is made again at once to follow it. */
function MlSwitch({ name, label, help }: { name: 'pace' | 'times'; label: string; help: string }) {
  const { store, update } = useStore();
  const on = store.settings?.coach?.ml?.[name] !== false;
  return (
    <div className="card">
      <label className="li" style={{ borderTop: 0, padding: 0 }}>
        <span className="grow">
          <span className="t">{label}</span><br />
          <span className="s">{help}.</span>
        </span>
        <input type="checkbox" className="switch" aria-label={label} checked={on} onChange={(e) => {
          const v = e.target.checked;
          update((s) => {
            ((s.settings.coach ??= {}).ml ??= {})[name] = v;
            if (coachOn(s)) todayPlan(s, new Date(), brainOf(s));
          }, { toast: '🤖 Saved. Your plan follows it now' });
        }} />
      </label>
    </div>
  );
}

// ---------------- ⏱ Real pace ----------------
function PaceTab({ b }: { b: Brain }) {
  const { store } = useStore();
  const pm = b.paceModel;
  const rep = pm.report(store, cfgOf(store));
  const x2 = (v: number) => `${v.toFixed(2)}×`;
  const name = (r: (typeof rep)[number]) => (r.self ? '📖 ' : '') + r.title;
  const series = [{ name: 'Your setting', color: COLORS.gray }, { name: 'Learned', color: COLORS.blue }];
  return (
    <>
      <p><Md text="**How long an hour of video really takes you** (pausing, rewinding, notes), per subject." /></p>
      {!pm.ready && (
        <p className="info">
          <Md text="Not enough history yet. Use **▶ Start** and **✓ Done** on a few sessions (or import a backup from the website): after about 3 sessions I start learning, and with more I follow you closely. Until then, your own setting is used." />
        </p>
      )}
      {pm.sitePause ? <p className="small muted"><Md text={`From the website’s history: a study sitting takes **${pm.sitePause.toFixed(2)}×** the video time it plays (pauses and notes).`} /></p> : null}
      {pm.beta > 0.02 && (
        <p className="small muted"><Md text={`Harder chapters take you longer: about **${roundHalfEven((Math.exp(pm.beta) - 1) * 100)}%** more time per difficulty step.`} /></p>
      )}
      {rep.some((r) => r.self) && (
        <p className="small muted">📖 For your own material the question is how good your time estimates are: below 1× means you are faster than you thought.</p>
      )}
      <div className="scroll">
        <table className="grid nums">
          <thead><tr><th>Subject</th><th>Your setting</th><th>Learned</th><th>80% range</th><th>Evidence (sessions)</th></tr></thead>
          <tbody>
            {rep.map((r) => (
              <tr key={r.key}><td>{name(r)}</td><td>{x2(r.setting)}</td><td>{x2(r.learned)}</td><td className="nw">{x2(r.low)} – {x2(r.high)}</td><td>{r.evidence}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {rep.length > 0 && (
        <Figure title="Study time per hour of video" keys={series}>
          <HBars name="Study time per hour of video, your setting and what was learned, per subject" rows={rep.map((r) => ({ label: name(r), values: [r.setting, r.learned] }))}
            series={series} max={3.5} ticks={[0, 1, 2, 3]} fmt={x2} tickFmt={(v) => `${v}×`} label={1} />
        </Figure>
      )}
      <MlSwitch name="pace" label="Use my learned pace in the plan" help="Session lengths and finish dates use what was learned instead of your setting" />
    </>
  );
}

// ---------------- 🕐 Best times ----------------
function TimesTab({ b }: { b: Brain }) {
  const tm = b.timeModel;
  const lead = <p><Md text="**When you really study**: the chance that study happens at each hour, from your sittings and from which planned sessions you actually did." /></p>;
  const toggle = <MlSwitch name="times" label="Plan at my best times" help="The coach starts your day when you usually really study" />;
  if (!tm.ready || !tm.grid) {
    return (
      <>
        {lead}
        <p className="info">
          Not enough history yet ({tm.daysSeen} study days, {tm.plannedSeen} planned sessions). After about 5 days with study I can see your pattern.
          Until then, the coach starts at your own start time.
        </p>
        {toggle}
      </>
    );
  }
  const grid = tm.grid;
  const lines = Object.entries(tm.bestWindows()).map(([n, [h, p]]) =>
    `**${n[0].toUpperCase() + n.slice(1)}:** ${fmtClock(h * 60)} – ${fmtClock((h + 2) * 60)} (${roundHalfEven(p * 100)}%)`);
  const hours = Array.from({ length: 24 }, (_, h) => h);
  const pc = (v: number) => `${roundHalfEven(v * 100)}%`;
  const top = Math.min(1, Math.max(0.1, Math.ceil(Math.max(...grid.flat()) * 10 - 1e-9) / 10)); // the scale ends at the next 10% above the highest
  return (
    <>
      {lead}
      <p><Md text={'Your best 2-hour windows → ' + lines.join(' · ')} /></p>
      <Figure title="The chance you study, by day and hour"
        table={{ cols: ['Day', ...hours.map(hourName)], rows: WEEK.map((d) => [DAYS[d], ...hours.map((h) => pc(grid[d][h]))]) }}>
        <Heatmap name="The chance you study, by day and hour" rows={WEEK.map((d) => DAYS[d])} cols={hours.map(hourName)} values={WEEK.map((d) => grid[d])} max={top}
          long={(r, c) => `${DAYS[WEEK[r]]} · ${fmtClock(c * 60)} – ${fmtClock((c + 1) * 60)}`} fmt={pc} every={3} scale="the chance you study in that hour" />
      </Figure>
      <p className="small muted">Learned from {tm.daysSeen} study days and {tm.plannedSeen} planned sessions (recent weeks count more).</p>
      {toggle}
    </>
  );
}

// ---------------- 📈 Finish forecast ----------------
function ForecastTab({ t, f }: { t: Today | null; f: Sim | null }) {
  const { store } = useStore();
  const fc = useForecast(t, f);
  const [pick, setPick] = useState<string | null>(null);
  if (!coachOn(store)) return <p className="info">Turn on the <Link href="/coach">🧭 Coach</Link> first: the forecast runs on its plan.</p>;
  if (!t || !f || !fc) return <p className="muted">Planning your day…</p>;
  const src = fc.source === 'plans' ? 'your plans' : fc.source === 'targets' ? 'your daily targets' : 'a starting guess: no history yet';
  const left = status(store, t, f).filter((x) => !x.done);
  if (!left.length) return <p className="info">Everything is done 🎉</p>;
  const x = left.find((y) => y.key === pick) ?? left[0];
  return (
    <>
      <p>
        <Md text={`**Hundreds of possible futures**, each built from your real day-to-day habits: you usually do about **${roundHalfEven(fc.adherence * 100)}%** of a day's plan (${fc.n} days of ${src}).`} />
      </p>
      <div className="scroll">
        <table className="grid nums">
          <thead><tr><th>Subject</th><th>Deadline</th><th>If you follow the plan</th><th>Likely (50%)</th><th>Safe (80%)</th><th>Chance on time</th></tr></thead>
          <tbody>
            {left.map((y) => {
              const p = fc.subjects[y.key];
              return (
                <tr key={y.key}>
                  <td>{y.title}</td>
                  <td className="nw">{y.due ? fmtDay(y.due) : '–'}</td>
                  <td className="nw">{y.finish ? fmtDay(y.finish) : 'over a year'}</td>
                  <td className="nw">{p?.p50 ? fmtDay(p.p50) : '–'}</td>
                  <td className="nw">{p?.p80 ? fmtDay(p.p80) : 'later'}</td>
                  <td>{p && p.p_on_time !== null ? <Chance p={p.p_on_time} /> : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <label htmlFor="fc-pick">See the spread for</label>
      <select id="fc-pick" value={x.key} onChange={(e) => setPick(e.target.value)}>
        {left.map((y) => <option key={y.key} value={y.key}>{y.title}</option>)}
      </select>
      <Spread start={t.date} due={x.due || null} days={fc.subjects[x.key]?.days || []} />
    </>
  );
}

/** When one subject finishes, in each of the simulated futures: a column per day (or week, or four weeks when they spread
 *  far), blue up to the deadline and grey after it. */
function Spread({ start, due, days: all }: { start: string; due: string | null; days: (number | null)[] }) {
  const days = all.filter((d): d is number => d !== null);
  const never = all.length - days.length;
  const note = never ? <p className="small muted">In {never} of {all.length} futures it is not finished within two years.</p> : null;
  if (!days.length) return note;
  const lim = due ? dayDiff(start, due) : null; // the deadline, as a day from today (0)
  const shown = lim !== null && lim >= 0;
  let lo = Math.min(...days), hi = Math.max(...days);
  if (shown) {
    lo = Math.min(lo, lim);
    hi = Math.max(hi, lim);
  }
  const span = hi - lo + 1;
  const bin = span <= 45 ? 1 : span <= 315 ? 7 : 28;
  const anchor = shown ? lim + 1 : lo; // a column starts the day after the deadline, so none holds days on both sides of it
  const first = anchor - Math.ceil((anchor - lo) / bin) * bin;
  const n = Math.ceil((hi + 1 - first) / bin);
  const count = new Array<number>(n).fill(0);
  for (const d of days) count[Math.floor((d - first) / bin)] += 1;
  const dayOf = (i: number) => addDays(start, first + i * bin);
  const lastOf = (i: number) => addDays(start, first + (i + 1) * bin - 1);
  const late = (i: number) => lim !== null && first + (i + 1) * bin - 1 > lim;
  const series = lim === null ? [{ name: 'Futures', color: COLORS.blue }] : [{ name: 'By the deadline', color: COLORS.blue }, { name: 'After it', color: COLORS.gray }];
  const cols: Col[] = count.map((c, i) => ({
    label: fmtDay(dayOf(i)),
    title: bin === 1 ? `${DAYS[dow(dayOf(i))]} ${fmtDay(dayOf(i))}` : `${fmtDay(dayOf(i))} – ${fmtDay(lastOf(i))}`,
    parts: lim === null ? [c] : late(i) ? [0, c] : [c, 0],
  }));
  const every = Math.max(1, Math.ceil(n / 6));
  const futures = (v: number) => `${v} ${v === 1 ? 'future' : 'futures'}`;
  return (
    <>
      <Figure title={`How many of the ${all.length} futures finish on each ${bin === 1 ? 'day' : bin === 7 ? 'week' : 'four weeks'}`}
        keys={[...(lim === null ? [] : series), ...(shown ? [{ name: `Deadline ${fmtDay(due!)}`, color: 'var(--text)', kind: 'dash' as const }] : [])]}
        table={{ cols: [bin === 1 ? 'Finish date' : 'Finish dates', 'Futures', ...(lim === null ? [] : ['By the deadline'])], rows: cols.map((c, i) => [c.title, count[i], ...(lim === null ? [] : [late(i) ? 'no' : 'yes'])]) }}>
        <Columns name="How many futures finish on each date" cols={cols} series={series} ticks={niceTicks(Math.max(...count))} tickFmt={String} fmt={futures}
          labels={cols.map((_, i) => i).filter((i) => i % every === 0)} marker={shown ? { at: (lim + 1 - first) / bin - 1, label: `Deadline ${fmtDay(due!)}` } : null} />
      </Figure>
      {note}
      {shown && <p className="small muted">The dashed line is the deadline. Columns to its left are futures where you make it.</p>}
      {due && !shown && <p className="small muted">The deadline ({fmtDay(due)}) has passed.</p>}
    </>
  );
}

// ---------------- 🔴 Hard chapters ----------------
function HardTab({ b, t, f }: { b: Brain; t: Today | null; f: Sim | null }) {
  const { store } = useStore();
  const dm = b.diffModel;
  let head;
  if (!dm.ready) {
    head = (
      <p className="info">
        <Md text={`Rate at least 4 chapters (you have ${dm.nLabels}) and I start learning what is hard _for you_. Until then I use the title rules (words like "advanced", "recursion", "proof").`} />
      </p>
    );
  } else if (dm.cv) {
    const better = dm.cv.rule_mae ? (1 - dm.cv.model_mae / dm.cv.rule_mae) * 100 : 0;
    head = (
      <p className="info ok">
        <Md text={`Tested on ${dm.cv.n} of your ratings it never saw: off by **${dm.cv.model_mae.toFixed(2)}** levels on average, the title rules alone by **${dm.cv.rule_mae.toFixed(2)}**` +
          (better > 0 ? ` (**${better.toFixed(0)}% better**).` : '.')} />
      </p>
    );
  } else head = <p className="small muted">Learning from {dm.nLabels} ratings. With 12+ I can also test it on chapters it never saw.</p>;
  const rows: { kk: string; when: string; chapter: string; subject: string; predicted: string; score: number; rule: string }[] = [];
  if (t && f) {
    const seen = new Set<string>(), rules: Record<string, Record<string, number>> = {};
    for (const d of daysFrom(store, t, f, 14)) {
      for (const x of d.sessions) {
        for (const u of x.units) {
          const kk = `${u.vid}:${u.key}`;
          if (seen.has(kk)) continue;
          seen.add(kk);
          const v = findVideo(store, u.vid);
          const c = v ? findPart(store, v, u.key) : null;
          if (!v || !c) continue;
          const sc = b.difficulty(store, v, c);
          const ok = ownerKey(ownerOf(store, v));
          rules[ok] ??= ruleDifficulty(store, ownerOf(store, v), false);
          rows.push({
            kk, when: `${DAYS[dow(d.k)]} ${fmtDay(d.k)} ${fmtClock(x.a)}`, chapter: unitLabel(store, u), subject: subjectTitle(store, x.s),
            predicted: LEVEL(sc), score: pyRound(sc, 1), rule: LEVEL(rules[ok][kk] ?? 2.5),
          });
        }
      }
    }
    rows.sort((p, q) => q.score - p.score);
  }
  return (
    <>
      <p><Md text="**Which chapters will be hard for you**, learned from your 😀😐😵 ratings (plus ❓ marks and rewatching as weaker hints), on top of the title rules." /></p>
      {head}
      {!coachOn(store) ? (
        <p className="small muted">Turn on the <Link href="/coach">🧭 Coach</Link> to see the hard chapters coming up in your plan.</p>
      ) : !t || !f ? (
        <p className="muted">Planning your day…</p>
      ) : (
        <>
          <p><Md text="**Coming up in the next 2 weeks, hardest first** (the coach puts hard ones early in the day while you are fresh):" /></p>
          {rows.length ? (
            <div className="scroll">
              <table className="grid nums">
                <thead><tr><th>When</th><th>Chapter</th><th>Subject</th><th>Predicted</th><th>Difficulty</th><th>Title rules alone</th></tr></thead>
                <tbody>
                  {rows.slice(0, 25).map((r) => (
                    <tr key={r.kk}>
                      <td className="nw">{r.when}</td><td>{r.chapter}</td><td>{r.subject}</td><td className="nw">{r.predicted}</td>
                      <td><Meter value={r.score} min={1} max={5} text={r.score.toFixed(1)} title="Difficulty from 1 (easy) to 5 (hard)" /></td>
                      <td className="nw">{r.rule}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted small">No chapters planned in the next 2 weeks.</p>
          )}
        </>
      )}
    </>
  );
}

// ---------------- 📖 Self study ----------------
/** Ticks for minutes: steps of 5, 10, 15, 30 minutes or whole hours, about four of them. */
function minuteTicks(max: number): number[] {
  const step = [5, 10, 15, 20, 30, 60, 120, 180, 240, 360, 480, 720].find((x) => x * 4 >= max) ?? 720;
  return Array.from({ length: Math.max(1, Math.ceil(max / step - 1e-9)) + 1 }, (_, i) => i * step);
}
const minLabel = (m: number) => (!m ? '0' : m < 60 ? `${m}m` : m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60}h`);

function SelfTab() {
  const { store } = useStore();
  const k = studyClock(store)[0];
  const days = Array.from({ length: 30 }, (_, i) => addDays(k, i - 29));
  const kinds: Record<string, number> = {}, subs: Record<string, number> = {};
  const cols: Col[] = days.map((d) => {
    const st = store.stats?.[d] || {};
    const own = st.ss || 0;
    for (const [kk, secs] of Object.entries((st.sk || {}) as Record<string, number>)) kinds[kk] = (kinds[kk] ?? 0) + secs;
    for (const [kk, secs] of Object.entries((st.p || {}) as Record<string, number>)) subs[kk] = (subs[kk] ?? 0) + secs;
    return {
      label: fmtDay(d), title: `${DAYS[dow(d)]} ${fmtDay(d)}`,
      parts: [own / 60, (st.s || 0) / 60, Math.max(0, (st.x || 0) - own) / 60], // minutes: self study, watching, notes & pauses
    };
  });
  const total = Object.values(kinds).reduce((a, x) => a + x, 0);
  const watch = days.reduce((a, d) => a + (store.stats?.[d]?.s || 0), 0);
  const lead = <p><Md text="**Watching vs studying on your own**, last 30 days." /></p>;
  if (!total && !watch) {
    return (
      <>
        {lead}
        <p className="info">Nothing in the last 30 days yet. Time you study without a video (📖 Self study page, practice and reviews) shows up here.</p>
      </>
    );
  }
  const series = [{ name: 'Self study', color: COLORS.blue }, { name: 'Watching', color: COLORS.orange }, { name: 'Notes & pauses', color: COLORS.aqua }];
  const most = Math.max(...cols.map((c) => c.parts.reduce((a, x) => a + x, 0)));
  const kd = Object.entries(kinds).filter(([, secs]) => secs >= 60).map(([kk, secs]) => ({ label: KINDS[kk] ?? kk, values: [secs] }))
    .sort((p, q) => q.values[0] - p.values[0]);
  const sd = Object.entries(subs).sort((p, q) => q[1] - p[1]).slice(0, 8).filter(([, secs]) => secs >= 60)
    .map(([kk, secs]) => ({ label: findOwner(store, kk)?.title ?? 'A removed course', values: [secs] }));
  const bars = (name: string, rows: { label: string; values: number[] }[]) => (
    <HBars name={name} rows={rows} series={[{ name: 'Time', color: COLORS.blue }]} max={Math.max(...rows.map((r) => r.values[0]))} ticks={[0]} fmt={fmtDur} label={0} />
  );
  return (
    <>
      {lead}
      <Tiles items={[
        { label: 'Self study', value: fmtDur(total) },
        { label: 'Watching', value: fmtDur(watch) },
        {
          label: 'Self study share', value: `${total + watch ? roundHalfEven((100 * total) / (total + watch)) : 0}%`,
          help: 'Research on learning: what you do on your own (recalling, solving, explaining) is what makes it stick. Watching alone feels like learning more than it is.',
        },
      ]} />
      <Figure title="Each day" keys={series}
        table={{ cols: ['Day', ...series.map((s) => s.name)], rows: cols.map((c) => [c.title, ...c.parts.map((m) => fmtDur(m * 60))]) }}>
        <Columns name="Study time each day of the last 30, split into self study, watching, and notes and pauses" cols={cols} series={series}
          ticks={minuteTicks(most)} tickFmt={minLabel} fmt={(m) => fmtDur(m * 60)} total="in all" labels={[1, 8, 15, 22, 29]} />
      </Figure>
      {kd.length > 0 && (
        <div className="pair">
          <Figure title="What you did">{bars('Self study time by what you did', kd)}</Figure>
          {sd.length > 0 && <Figure title="On which subject (practice and self study)">{bars('Practice and self study time by subject', sd)}</Figure>}
        </div>
      )}
    </>
  );
}
