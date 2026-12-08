'use client';
// 🧭 Pieces of the coach that several pages share: today's plan (made when it isn't up to date), the days after it, the
// coach's messages with their buttons, starting a planned session, and a day on the clock. Ported from
// chapterbox/ui/widgets.py (messages, day_timeline) and chapterbox/ui/state.py (plan_today, plan_future, go_session,
// coach_action).
import { useRouter } from 'next/navigation';
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { sessionName, sessionState, sessionWhat, type Msg } from '@/lib/coach/advice';
import { future, todayPlan, type Session, type Sim, type Today } from '@/lib/coach/planner';
import { busyOn, cfgOf, coachOn, dayHours, type Busy } from '@/lib/coach/schedule';
import { colorOf, moreTargets, pageFor, planIsCurrent, runHref, scaleTargets, startSession } from '@/lib/coach/session';
import { brainFor, brainOf, forecastCached, lastBrain, mlSignature, type Brain, type FResult } from '@/lib/ml';
import { dow, fmt, fmtClock, fmtDur, fmtMin, sleepOf, studyClock } from '@/lib/model';
import { running, type Run } from '@/lib/selfstudy';
import { roundHalfEven } from '@/lib/py';
import { chanceColor, Meter } from './Charts';
import { useStore } from './StoreProvider';

/** The clock, moving on by itself every 30 seconds (so "now", "next" and "missed" stay right). */
export function useNow(every = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const i = setInterval(() => setNow(new Date()), every);
    return () => clearInterval(i);
  }, [every]);
  return now;
}

/** Today's plan. It is made (or made again, after a setting changed or a new day began) when it isn't up to date:
 *  that changes your data, so it happens just after the page shows. t is null until then, and when the coach is off. */
export function useTodayPlan(): { t: Today | null; k: string; now: number; clock: Date } {
  const { store, update } = useStore();
  const clock = useNow();
  const [k, now] = studyClock(store, clock);
  const on = coachOn(store);
  const current = on && planIsCurrent(store, clock);
  // made for the same clock it is checked against: right after a new study day began, new Date() can already be in the
  // next day while clock isn't yet, and a plan made for that day would never count as current (made again and again)
  useEffect(() => {
    if (on && !current) update((s) => void todayPlan(s, clock, brainOf(s)));
  }, [on, current, clock]); // eslint-disable-line react-hooks/exhaustive-deps
  return { t: current ? (store.py!.today as Today) : null, k, now, clock };
}

/** What the 🤖 models learned from your data. The first time they learn at once; after your data changes they learn
 *  again a moment later (until then the page uses what they knew before). */
export function useBrain(): Brain {
  const { store } = useStore();
  const k = studyClock(store)[0];
  const sig = mlSignature(store) + k;
  const [, bump] = useState(0);
  const last = lastBrain();
  const fresh = !!last && last.sig === sig;
  useEffect(() => {
    if (fresh) return;
    const id = setTimeout(() => {
      brainFor(store, studyClock(store)[0]);
      bump((x) => x + 1);
    }, 300);
    return () => clearTimeout(id);
  }, [sig, fresh]); // eslint-disable-line react-hooks/exhaustive-deps
  return last ? last.brain : brainFor(store, k);
}

/** The days after today (planning a year ahead takes a moment, so it is kept until your data changes). */
export function useFuture(t: Today | null): Sim | null {
  const { store, rev } = useStore();
  const brain = useBrain();
  return useMemo(() => (t ? future(store, t, brain) : null), [t, rev, brain]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** 🤖 The chances to finish each subject on time, from your real habits (kept until your data or today's plan changes). */
export function useForecast(t: Today | null, f: Sim | null): FResult | null {
  const { store } = useStore();
  return t && f ? forecastCached(store, t, f) : null;
}

/** Text with **bold** and _italic_ parts (the coach writes its messages that way, as Markdown). */
export function Md({ text }: { text: string }) {
  const bits = text.split(/(\*\*[^*]+\*\*|(?<![\p{L}\p{N}_])_[^_\n]+_(?![\p{L}\p{N}_]))/gu);
  return (
    <>
      {bits.map((b, i) =>
        b.length > 4 && b.startsWith('**') && b.endsWith('**') ? <b key={i}>{b.slice(2, -2)}</b>
          : b.length > 2 && b.startsWith('_') && b.endsWith('_') ? <i key={i}>{b.slice(1, -1)}</i>
          : <Fragment key={i}>{b}</Fragment>,
      )}
    </>
  );
}

export const Dot = ({ color }: { color: string }) => <span className="dot" style={{ background: color }} aria-hidden="true" />;

/** 🤖 A chance as a short bar and a percentage (blue when it's likely, amber for a toss-up, red when it's unlikely). */
export function Chance({ p }: { p: number }) {
  const pc = roundHalfEven(p * 100);
  return <Meter value={p} text={`${pc}%`} color={chanceColor(p)} title={`${pc}% chance to finish on time`} />;
}

/** ▶ Start a planned session. Lectures open in the player, the rest on 📖 Self study ('stay': on the page you're on;
 *  'home': practice, self study and your own material are just the timer on Home, reviews open on 📖 Self study). */
export function useStartSession() {
  const { store, update, toast } = useStore();
  const router = useRouter();
  return (sid: string, where: 'go' | 'home' | 'stay' = 'go') => {
    if (running(store)) return toast('A timer is already running: press ✓ Done or ✕ Cancel on it first');
    const got: { run: Run | null } = { run: null };
    update((s) => void (got.run = startSession(s, sid, new Date(), brainOf(s))));
    const run = got.run;
    if (!run) return toast('That session changed. Here is the new plan');
    toast('⏱ Session started. Good luck!');
    if (where === 'stay') return;
    const lecture = pageFor(store, run) === 'watch' && run.units.length > 0;
    if (where === 'home' && !lecture && !run.rev) return;
    router.push(runHref(store, run));
  };
}

/** What a button in a coach message does. */
export function useCoachAction() {
  const { update } = useStore();
  const router = useRouter();
  const start = useStartSession();
  return (a: string) => {
    const i = a.indexOf(':');
    const cmd = i < 0 ? a : a.slice(0, i), arg = i < 0 ? '' : a.slice(i + 1);
    if (cmd === 'go') start(arg);
    else if (cmd === 'replan') update((s) => void todayPlan(s, new Date(), brainOf(s), true), { toast: '↻ The rest of today is planned again from now' });
    else if (cmd === 'setup') router.push('/coach?setup=1');
    else if (cmd === 'fix') router.push('/coach?fix=' + encodeURIComponent(arg));
    else if (cmd === 'scale') {
      const f = parseFloat(arg);
      if (Number.isFinite(f)) update((s) => scaleTargets(s, f), { toast: '🎯 Targets updated. Small wins first, then we build up' });
    } else if (cmd === 'more') {
      const m = parseInt(arg, 10);
      if (Number.isFinite(m)) update((s) => moreTargets(s, m), { toast: `🚀 +${m} min on every study day` });
    } else if (cmd === 'reviews') router.push('/study');
  };
}

/** 🧭 Coach says: short, useful things to know today, with their buttons. */
export function CoachMessages({ msgs, n = 6 }: { msgs: Msg[]; n?: number }) {
  const act = useCoachAction();
  if (!msgs.length) return null;
  return (
    <div className="card says">
      <div className="bh">Coach says</div>
      {msgs.slice(0, n).map((m, i) => (
        <div className="msg" key={i}>
          <span className="mi" aria-hidden="true">{m.icon}</span>
          <div className="grow"><Md text={m.text} /></div>
          {m.acts.length > 0 && (
            <div className="acts">
              {m.acts.map(([label, a]) => (
                <button key={a} className={a.startsWith('go:') ? 'primary' : ''} onClick={() => act(a)}>{label}</button>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** A day's sessions on the clock, with your commitments and meals in between. t and now: today (sessions get their
 *  state and a ▶ Start); without them a planned day. */
export function DayTimeline({ day, t, now }: { day: { k: string; sessions: Session[] }; t: Today | null; now: number | null }) {
  const { store } = useStore();
  const start = useStartSession();
  const run = running(store);
  const cfg = cfgOf(store);
  const [frm, to] = dayHours(store, day.k);
  const end = to > frm ? to : to + 1440;
  let evs = busyOn(store, day.k).filter((e) => e.b > frm && e.a < end);
  evs = evs.filter((e) => !evs.some((f) => f !== e && !f.meal && f.a <= e.a && f.b >= e.b && f.b - f.a > e.b - e.a));
  const floor = now ?? -1440;
  evs = evs.filter((e) => e.b > floor);
  type Item = { kind: 'e'; at: number; e: Busy } | { kind: 's'; at: number; x: Session };
  const items: Item[] = [...day.sessions.map((x): Item => ({ kind: 's', at: x.a, x })), ...evs.map((e): Item => ({ kind: 'e', at: e.a, e }))];
  items.sort((p, q) => p.at - q.at || Number(p.kind === 's') - Number(q.kind === 's'));
  let firstNext = true, prevEnd: number | null = now, prevBusy = false;
  const sl = sleepOf(store), dw = dow(day.k);
  const out: ReactNode[] = [];
  if (sl && (now === null || now < sl.wake[dw] + sl.ready))
    out.push(<div key="wake" className="tl-note">☀️ Wake up · {fmtClock(sl.wake[dw])}{sl.ready ? ` · first study from ${fmtClock(sl.wake[dw] + sl.ready)}` : ''}</div>);
  items.forEach((it, i) => {
    if (it.kind === 'e') {
      const e = it.e;
      out.push(<div key={`e${i}`} className="tl-note">{e.meal ? '🍽' : e.mine ? '📌' : '🗓'} {e.t} · {fmtClock(e.a)} – {fmtClock(e.b)}</div>);
      prevEnd = Math.max(prevEnd ?? 0, e.b, floor);
      prevBusy = true;
      return;
    }
    const x = it.x;
    if (prevEnd !== null && x.a - prevEnd >= 5 && (!prevBusy || x.a - prevEnd > cfg.longBrk + 5)) {
      const g = x.a - prevEnd;
      out.push(<div key={`g${i}`} className="tl-note">{g <= cfg.brk + 3 ? '☕ Break' : g <= cfg.longBrk + 5 ? '🚶 Long break' : '🕊 Free time'} · {fmtMin(g)}</div>);
    }
    prevEnd = Math.max(x.b, floor);
    prevBusy = false;
    const state = t && now !== null ? sessionState(store, x, t, now) : 'plan';
    const isNext = state === 'next' && firstNext;
    if (state === 'next' || state === 'now') firstNext = false;
    const vid = x.units.reduce((a, u) => a + u.vlen, 0);
    const tag = { done: '✅', missed: '⚠️ missed', now: '▶ now' }[state as string] || '';
    out.push(
      <div key={x.id} className={`tl-s${state === 'now' || isNext ? ' hot' : ''}${state === 'done' ? ' done' : ''}`}>
        <div className="tl-time"><b>{fmtClock(x.a)}</b> – {fmtClock(x.b)}{tag && <div className="small muted">{tag}</div>}</div>
        <div className="grow">
          <div className="tl-name"><Dot color={colorOf(store, x.s)} />{sessionName(store, x)}</div>
          <div className="small">{sessionWhat(store, x)}</div>
          <div className="small muted">{x.rev || x.prac ? fmtDur(x.len) : `${fmt(vid)} of video · ${fmtDur(x.len)} of study`}</div>
        </div>
        {(state === 'next' || state === 'now' || state === 'missed') &&
          (run?.id === x.id ? (
            <b className="small">⏱ studying</b>
          ) : (
            <button className={state === 'now' || isNext ? 'primary' : ''} onClick={() => start(x.id)} disabled={!!run}>▶ Start</button>
          ))}
      </div>,
    );
  });
  if (sl) {
    const bed = sl.bed[dw];
    out.push(<div key="bed" className="tl-note">{sl.wind ? `🌙 Wind down from ${fmtClock(bed - sl.wind)} · ` : ''}😴 Sleep · {fmtClock(bed)}</div>);
  }
  return <div className="timeline">{out}</div>;
}
