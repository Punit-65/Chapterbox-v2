'use client';
// ⚙ Setting up the coach: five easy steps the first time, the same steps as tabs when you change something later.
// Ported from chapterbox/ui/coach_setup.py; the logic (the draft, what it adds up to, the preview) is lib/coach/setup.ts.
// Nothing is saved until 💾 Save (or ✅ Make my plan).
import { Fragment, useMemo, useState } from 'react';
import { MEALS } from '@/lib/coach/schedule';
import { coachOff } from '@/lib/coach/session';
import { brainOf } from '@/lib/ml';
import { useBrain } from './Coach';
import {
  addRule, begin, BLOCKS, BREAKS, collect, dayTargets, freeByDay, GAP_MIN, hm, LONG_BREAKS, LONG_EVERY, ORDER_LABEL, PACE_LABEL, preview,
  PRESETS, PRIO_LABEL, problems, REVIEWS, saveSetup, SELF_MIN, SLEEP_MODES, sleepLists, STEPS, viewOf, WHEN, WHOLE, type Draft, type SetupSettings,
  type SubDraft,
} from '@/lib/coach/setup';
import { DAYS, dow, findOwner, fmtClock, fmtDay, fmtDur, fmtMin, isSelf, leftOf, sleepHours, studyClock, WEEK, type Store } from '@/lib/model';
import { useStore } from './StoreProvider';

type Patch = Partial<Draft> | ((d: Draft) => Draft);
type StepProps = { d: Draft; set: (p: Patch) => void; s: Store; k: string };

const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
function t2m(t: string): number | null {
  const [h, m] = t.split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
}

// ---------------- small form pieces ----------------
function Time({ label, value, onChange, hide }: { label: string; value: number; onChange: (m: number) => void; hide?: boolean }) {
  return (
    <label className="field">
      <span className={hide ? 'sr' : ''}>{label}</span>
      <input type="time" step={900} value={hhmm(value)} aria-label={label}
        onChange={(e) => { const m = t2m(e.target.value); if (m !== null) onChange(m); }} />
    </label>
  );
}

function Seg<T extends string | number>({ options, value, onChange, label }: { options: [T, string][]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={String(v)} type="button" role="radio" aria-checked={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

/** Days of the week to pick (Monday first). */
function DayPills({ value, onChange, label }: { value: number[]; onChange: (d: number[]) => void; label: string }) {
  return (
    <div className="pills" role="group" aria-label={label}>
      {WEEK.map((d) => {
        const on = value.includes(d);
        return (
          <button key={d} type="button" aria-pressed={on} className={on ? 'on' : ''}
            onClick={() => onChange(on ? value.filter((x) => x !== d) : WEEK.filter((x) => x === d || value.includes(x)))}>
            {DAYS[d]}
          </button>
        );
      })}
    </div>
  );
}

function Choose<T extends number | string>({ label, options, value, onChange, fmt }: {
  label: string; options: readonly T[]; value: T; onChange: (v: T) => void; fmt?: (v: T) => string;
}) {
  // a value you set some other way (not one of the choices) stays a choice
  const opts = options.includes(value) ? options : typeof value === 'number' ? [...options, value].sort((a, b) => +a - +b) : [...options, value];
  return (
    <label className="field">
      <span>{label}</span>
      <select value={String(value)} onChange={(e) => { const o = opts.find((x) => String(x) === e.target.value); if (o !== undefined) onChange(o); }}>
        {opts.map((o) => <option key={String(o)} value={String(o)}>{fmt ? fmt(o) : String(o)}</option>)}
      </select>
    </label>
  );
}

function Num({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input type="number" min={min} max={max} step={step} value={value}
        onChange={(e) => { const n = e.target.valueAsNumber; onChange(Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : 0); }} />
    </label>
  );
}

function Hours({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="field">
      <span>{label}: <b>{value.toFixed(1)} h</b></span>
      <input type="range" min={0} max={12} step={0.5} value={value} onChange={(e) => onChange(e.target.valueAsNumber)} />
    </label>
  );
}

// ---------------- the steps ----------------
function StepSleep({ d, set }: StepProps) {
  const [wake, bed] = sleepLists(d);
  const sl = { wake, bed, ready: d.ready, wind: d.wind };
  const hrs = [0, 1, 2, 3, 4, 5, 6].map((x) => sleepHours(sl, x));
  const short = WEEK.filter((x) => hrs[x] < 6).map((x) => DAYS[x]);
  const lo = Math.min(...hrs), hi = Math.max(...hrs);
  return (
    <>
      <h3>😴 When do you sleep?</h3>
      <p className="muted small">I never plan study while you sleep, and I keep some time free after you wake up and before bed.</p>
      <Seg label="Sleep times" options={Object.entries(SLEEP_MODES) as [Draft['slMode'], string][]} value={d.slMode} onChange={(v) => set({ slMode: v })} />
      {d.slMode === 'same' && (
        <div className="two">
          <Time label="☀️ I wake up at" value={d.wakeAll} onChange={(m) => set({ wakeAll: m })} />
          <Time label="🌙 I go to sleep at" value={d.bedAll} onChange={(m) => set({ bedAll: m })} />
        </div>
      )}
      {d.slMode === 'weekend' && (
        <div className="two">
          <Time label="☀️ Mon–Fri: I wake up at" value={d.wakeWd} onChange={(m) => set({ wakeWd: m })} />
          <Time label="🌙 Sun–Thu nights: I sleep at" value={d.bedWd} onChange={(m) => set({ bedWd: m })} />
          <Time label="☀️ Sat & Sun: I wake up at" value={d.wakeWe} onChange={(m) => set({ wakeWe: m })} />
          <Time label="🌙 Fri & Sat nights: I sleep at" value={d.bedWe} onChange={(m) => set({ bedWe: m })} />
        </div>
      )}
      {d.slMode === 'each' && (
        <div className="eachday">
          <span /><b className="small">☀️ Wake up</b><b className="small">🌙 Sleep that night</b>
          {WEEK.map((x) => (
            <Fragment key={x}>
              <b>{DAYS[x]}</b>
              <Time hide label={`${DAYS[x]}: wake up`} value={d.wake[x]} onChange={(m) => set((o) => ({ ...o, wake: o.wake.map((y, i) => (i === x ? m : y)) }))} />
              <Time hide label={`${DAYS[x]} night: sleep`} value={d.bed[x]} onChange={(m) => set((o) => ({ ...o, bed: o.bed.map((y, i) => (i === x ? m : y)) }))} />
            </Fragment>
          ))}
        </div>
      )}
      <div className="two">
        <Choose label="Free time after waking up" options={GAP_MIN} value={d.ready} fmt={(x) => (!x ? 'none' : `${x} min`)} onChange={(v) => set({ ready: v })} />
        <Choose label="Stop studying before bed" options={GAP_MIN} value={d.wind} fmt={(x) => (!x ? 'no' : `${x} min before`)} onChange={(v) => set({ wind: v })} />
      </div>
      <p className="muted small">
        Study can happen <b>{fmtClock(wake[1] + d.ready)} – {fmtClock(bed[1] - d.wind)}</b> on weekdays. Sleep: <b>{hm(lo * 60)}</b>
        {hi - lo > 0.2 && <> to <b>{hm(hi * 60)}</b></>} a night.
      </p>
      {short.length > 0 && (
        <p className="warn">
          Less than 6 hours of sleep on {short.join(', ')} night{short.length > 1 ? 's' : ''}. Your brain saves what you studied while you sleep, so
          short nights make study time count for less.
        </p>
      )}
      {hrs.some((h) => h > 14 || h < 2) && <p className="error">Some nights look wrong (under 2 or over 14 hours). Check AM / PM.</p>}
    </>
  );
}

const MEAL_NAME: Record<string, string> = { Breakfast: '🥣 Breakfast', Lunch: '🍛 Lunch', Dinner: '🍽 Dinner' };

function StepWeek({ d, set }: StepProps) {
  const setRule = (id: number, p: Partial<Draft['rules'][number]>) => set((o) => ({ ...o, rules: o.rules.map((r) => (r.id === id ? { ...r, ...p } : r)) }));
  const setMeal = (t: string, p: Partial<Draft['meals'][number]>) => set((o) => ({ ...o, meals: o.meals.map((m) => (m.t === t ? { ...m, ...p } : m)) }));
  return (
    <>
      <h3>📅 What&apos;s fixed in your week?</h3>
      <p className="muted small">College, classes, coaching, work, gym… I plan around these, with 10 minutes to get there and back. Nothing fixed? Skip this.</p>
      {d.rules.map((r) => (
        <div className="card inner" key={r.id}>
          <div className="row">
            <input type="text" className="grow" aria-label="What" placeholder="e.g. College" value={r.t} onChange={(e) => setRule(r.id, { t: e.target.value })} />
            <button type="button" className="x" title="Remove" aria-label="Remove" onClick={() => set((o) => ({ ...o, rules: o.rules.filter((x) => x.id !== r.id) }))}>🗑</button>
          </div>
          <DayPills label="Days" value={r.d} onChange={(v) => setRule(r.id, { d: v })} />
          <div className="two">
            <Time label="From" value={r.a} onChange={(m) => setRule(r.id, { a: m })} />
            <Time label="To" value={r.b} onChange={(m) => setRule(r.id, { b: m })} />
          </div>
          {!r.d.length ? <p className="muted small">⚠️ Pick the days it happens</p> : r.b <= r.a ? <p className="muted small">⚠️ The end should be after the start</p> : null}
        </div>
      ))}
      <p className="muted small">Add:</p>
      <div className="row wrap">
        {PRESETS.map(([label, name, days, a, b]) => (
          <button type="button" key={label} onClick={() => set((o) => { const n = { ...o }; addRule(n, name, days, a, b); return n; })}>{label}</button>
        ))}
      </div>
      <details className="more">
        <summary>🍽 Meal times (no study during meals)</summary>
        {MEALS.map((m) => {
          const x = d.meals.find((y) => y.t === m.t) ?? m;
          return (
            <div className="row" key={m.t}>
              <label className="row" style={{ minWidth: '9rem' }}>
                <input type="checkbox" checked={x.on} onChange={(e) => setMeal(m.t, { on: e.target.checked })} /> {MEAL_NAME[m.t] ?? m.t}
              </label>
              <Time hide label={`${m.t} from`} value={x.a} onChange={(v) => setMeal(m.t, { a: v })} />
              <Time hide label={`${m.t} to`} value={x.b} onChange={(v) => setMeal(m.t, { b: v })} />
            </div>
          );
        })}
      </details>
    </>
  );
}

function SelfTime({ d, set }: Pick<StepProps, 'd' | 'set'>) {
  return (
    <div className="field-block">
      <b>📖 Self study</b>
      <p className="muted small">
        Time of your own each day for revising, solving questions, flashcards or your books. It comes out of the hours above, and the 📖 Self
        study page suggests what to do with it.
      </p>
      <div className="two">
        <Choose label="Self study a day" options={SELF_MIN} value={d.self} fmt={(x) => (!x ? 'none' : fmtMin(x))} onChange={(v) => set({ self: v })} />
        {d.self > 0 && (
          <div className="field">
            <span>When</span>
            <Seg label="When" options={[['last', 'After my lectures'], ['first', 'First thing']]} value={d.selfWhen} onChange={(v) => set({ selfWhen: v })} />
          </div>
        )}
      </div>
      {d.self > 0 && <DayPills label="Self study on" value={d.selfDays} onChange={(v) => set({ selfDays: v })} />}
    </div>
  );
}

function StepHours({ d, set, s, k }: StepProps) {
  const { rev } = useStore();
  const free = useMemo(() => freeByDay(viewOf(s, collect(s, d)), k), [d, k, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const want = dayTargets(d);
  return (
    <>
      <h3>⏱ How much do you want to study?</h3>
      <p className="muted small">Hours a day, including pausing and taking notes. 0 = rest day.</p>
      <Seg label="Study hours" options={[['weekend', 'Weekdays + weekend'], ['each', 'Each day different']]} value={d.hrMode} onChange={(v) => set({ hrMode: v })} />
      {d.hrMode === 'weekend' ? (
        <div className="two">
          <Hours label="Mon–Fri" value={d.hrWd} onChange={(v) => set({ hrWd: v })} />
          <Hours label="Sat & Sun" value={d.hrWe} onChange={(v) => set({ hrWe: v })} />
        </div>
      ) : (
        <div className="days7">
          {WEEK.map((x) => (
            <Num key={x} label={DAYS[x]} min={0} max={12} step={0.5} value={d.hr[x]} onChange={(v) => set((o) => ({ ...o, hr: o.hr.map((y, i) => (i === x ? v : y)) }))} />
          ))}
        </div>
      )}
      <p className="muted small">Your free time (awake, minus commitments, meals and breaks):</p>
      <table className="grid">
        <thead><tr><th>Day</th><th>You want</th><th>Free time</th><th /></tr></thead>
        <tbody>
          {WEEK.map((x) => (
            <tr key={x}>
              <td>{DAYS[x]}</td><td>{want[x] ? hm(want[x]) : 'rest'}</td><td>{hm(free[x] ?? 0)}</td>
              <td>{want[x] > (free[x] ?? 0) + 10 ? '⚠️ only what fits' : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <SelfTime d={d} set={set} />
      <b>When do you like to study?</b>
      <Seg label="When" options={Object.entries(WHEN) as [Draft['when'], string][]} value={d.when} onChange={(v) => set({ when: v })} />
      <p className="muted small">
        If that part of the day is too short, I start earlier. 🤖 Once I&apos;ve seen when you really study, I start your day at your best hours
        (switch that off under ⚙️ Session style).
      </p>
    </>
  );
}

function StepSubjects({ d, set, s }: StepProps) {
  const setSub = (i: number, p: Partial<SubDraft>) => set((o) => ({ ...o, subs: o.subs.map((x, j) => (j === i ? { ...x, ...p } : x)) }));
  return (
    <>
      <h3>📚 What are you studying?</h3>
      {!d.subs.length ? (
        <p className="info">All your courses are finished. Add a new one in 📚 Courses.</p>
      ) : (
        <p className="muted small">Give a subject a deadline and I make sure it gets enough time every day to finish by then.</p>
      )}
      {d.subs.map((x, i) => {
        const o = findOwner(s, x.key);
        if (!o) return null;
        const own = isSelf(o);
        return (
          <div className="card inner" key={x.key}>
            <label className="row">
              <input type="checkbox" checked={x.on} onChange={(e) => setSub(i, { on: e.target.checked })} />
              <span><b>{own ? '📖 ' : ''}{o.title}</b> · {fmtDur(leftOf(s, o))} of {own ? 'study' : 'video'} left</span>
            </label>
            {!x.on ? (
              <p className="muted small">Not planned for now.</p>
            ) : (
              <>
                <div className="two">
                  <label className="field">
                    <span>Deadline (optional)</span>
                    <input type="date" value={x.due} onChange={(e) => setSub(i, { due: e.target.value })} />
                  </label>
                  <div className="field">
                    <span>Priority</span>
                    <Seg label="Priority" options={[1, 2, 3].map((p) => [p, PRIO_LABEL[p]] as [number, string])} value={x.prio} onChange={(v) => setSub(i, { prio: v })} />
                  </div>
                </div>
                <details className="more">
                  <summary>More options</summary>
                  <div className="two">
                    <Num label="Max minutes a day (0 = no limit)" min={0} max={600} step={15} value={x.cap} onChange={(v) => setSub(i, { cap: Math.trunc(v) })} />
                    {!own && (
                      <Choose label="An hour of video takes me" options={PACE_LABEL.map((p) => p[0])} value={x.pace}
                        fmt={(p) => PACE_LABEL.find((y) => y[0] === p)?.[1] ?? `${p}×`} onChange={(v) => setSub(i, { pace: v })} />
                    )}
                    <Num label="Practice minutes a day" min={0} max={240} step={5} value={x.prac} onChange={(v) => setSub(i, { prac: Math.trunc(v) })} />
                    <Choose label="Order" options={Object.keys(ORDER_LABEL)} value={x.order} fmt={(v) => ORDER_LABEL[v]} onChange={(v) => setSub(i, { order: v })} />
                  </div>
                  <DayPills label="Study it on" value={x.days} onChange={(v) => setSub(i, { days: v })} />
                </details>
              </>
            )}
          </div>
        );
      })}
    </>
  );
}

function StepStyle({ d, set }: StepProps) {
  return (
    <>
      <h3>⚙️ Session style</h3>
      <div className="four">
        <Choose label="Focus block" options={BLOCKS} value={d.block} fmt={(x) => `${x} min`} onChange={(v) => set({ block: v })} />
        <Choose label="Short break" options={BREAKS} value={d.brk} fmt={(x) => `${x} min`} onChange={(v) => set({ brk: v })} />
        <Choose label="Long break" options={LONG_BREAKS} value={d.long} fmt={(x) => `${x} min`} onChange={(v) => set({ long: v })} />
        <Choose label="Long break after" options={LONG_EVERY} value={d.every} fmt={(x) => (!x ? 'never' : `${x} blocks`)} onChange={(v) => set({ every: v })} />
      </div>
      <div className="two">
        <Choose label="Reviews & flashcards a day" options={REVIEWS} value={d.review} fmt={(x) => (!x ? 'none' : `${x} min`)} onChange={(v) => set({ review: v })} />
        <Choose label="Keep chapters whole up to" options={WHOLE} value={d.whole} fmt={(x) => `${x} min`} onChange={(v) => set({ whole: v })} />
      </div>
      <label className="row"><input type="checkbox" checked={d.hard} onChange={(e) => set({ hard: e.target.checked })} /> Hardest subject first, while I’m fresh</label>
      <label className="row" title="Your timed sessions teach the coach how long an hour of video really takes you">
        <input type="checkbox" checked={d.mlPace} onChange={(e) => set({ mlPace: e.target.checked })} /> 🤖 Use my learned pace
      </label>
      <label className="row" title="The coach starts your day when you usually really study">
        <input type="checkbox" checked={d.mlTimes} onChange={(e) => set({ mlTimes: e.target.checked })} /> 🤖 Plan at my best times
      </label>
    </>
  );
}

/** What the plan would look like with these settings (nothing is saved yet). */
function PlanPreview({ x }: { x: SetupSettings }) {
  const { store, rev } = useStore();
  const key = JSON.stringify(x);
  const brain = useBrain();
  const p = useMemo(() => preview(store, x, new Date(), brain), [key, rev, brain]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      {p.first ? (
        <p>
          First study: <b>{p.first.k === p.today ? 'today' : `${DAYS[dow(p.first.k)]} ${fmtDay(p.first.k)}`}</b>, {p.first.n} session{p.first.n !== 1 ? 's' : ''} from{' '}
          <b>{fmtClock(p.first.a)}</b> to <b>{fmtClock(p.first.b)}</b>. Next 7 days: <b>{fmtDur(p.week)}</b> of study.
        </p>
      ) : (
        <p className="warn">Nothing fits yet: check your study hours and subjects.</p>
      )}
      {p.rows.length > 0 && (
        <table className="grid">
          <thead><tr><th>Subject</th><th>Finishes</th><th>Deadline</th><th /></tr></thead>
          <tbody>{p.rows.map((r, i) => <tr key={i}><td>{r.title}</td><td>{r.finishes}</td><td>{r.deadline}</td><td>{r.state}</td></tr>)}</tbody>
        </table>
      )}
      {p.rows.some((r) => r.state === '⚠️ late') && (
        <p className="muted small">⚠️ late: more study time, a higher priority or a later deadline fixes it. You can also save now and use 🛠 Fix on the Coach page.</p>
      )}
    </>
  );
}

const STEP_VIEWS = [StepSleep, StepWeek, StepHours, StepSubjects];
const TABS = [...STEPS.slice(0, 4), '⚙️ Sessions'];

/** The coach's setup: the wizard when it is off, the settings (as tabs) when it is on. onDone: closed (saved or not). */
export default function CoachSetup({ onDone }: { onDone: () => void }) {
  const { store, update, toast } = useStore();
  const [k] = studyClock(store);
  const [d, setD] = useState<Draft>(() => begin(store, k));
  const [step, setStep] = useState(0);
  const [showPreview, setShowPreview] = useState(false);
  const set = (p: Patch) => setD((o) => (typeof p === 'function' ? p(o) : { ...o, ...p }));
  const on = !!store.settings?.coach?.on;
  const x = collect(store, d);
  const bad = problems(d, x);
  const props: StepProps = { d, set, s: store, k };

  const save = () => {
    let msg = '';
    update((s) => void (msg = saveSetup(s, collect(s, d), new Date(), brainOf(s))));
    toast(msg);
    onDone();
  };
  const off = () => {
    update((s) => coachOff(s), { toast: '🧭 The coach is off. Your settings are kept' });
    onDone();
  };

  if (on) {
    const View = step < 4 ? STEP_VIEWS[step] : StepStyle;
    return (
      <div className="setup">
        <h2>⚙ Coach settings</h2>
        <div className="tabs">
          {TABS.map((t, i) => <button key={t} className={i === step ? 'on' : ''} onClick={() => setStep(i)}>{t}</button>)}
        </div>
        <div className="card"><View {...props} /></div>
        <details className="card" open={showPreview} onToggle={(e) => setShowPreview((e.target as HTMLDetailsElement).open)}>
          <summary>👀 Preview with these settings</summary>
          {showPreview && <PlanPreview x={x} />}
        </details>
        {bad.map((b) => <p key={b} className="error">{b}</p>)}
        <div className="row">
          <button className="primary" onClick={save} disabled={bad.length > 0}>💾 Save</button>
          <button onClick={onDone}>Cancel</button>
          <button onClick={off}>⏸ Turn the coach off</button>
        </div>
      </div>
    );
  }

  const last = step === STEPS.length - 1;
  const View = STEP_VIEWS[step];
  return (
    <div className="setup">
      <p>
        <b>Let&apos;s make your study plan.</b> Five quick steps: when you sleep, what&apos;s fixed in your week, how much you want to study, and
        your subjects. Change anything later.
      </p>
      <p className="small muted">Step {step + 1} of {STEPS.length} · {STEPS[step]}</p>
      <div className="bar"><i style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} /></div>
      <div className="card">
        {last ? (
          <>
            <h3>✅ Here is your plan</h3>
            <PlanPreview x={x} />
            <details className="more">
              <summary>⚙️ Fine-tune sessions (optional)</summary>
              <StepStyle {...props} />
            </details>
          </>
        ) : (
          <View {...props} />
        )}
      </div>
      {last && bad.map((b) => <p key={b} className="error">{b}</p>)}
      <div className="row spread">
        {step > 0 ? <button onClick={() => setStep(step - 1)}>← Back</button> : <span />}
        {!last ? (
          <button className="primary" onClick={() => setStep(step + 1)}>Next →</button>
        ) : (
          <button className="primary" onClick={save} disabled={bad.length > 0}>✅ Make my plan</button>
        )}
      </div>
    </div>
  );
}
