// 🧭 Words for a session, what the coach tells you today, and the worked-out options for a subject that is behind.
// Ported from chapterbox/coach/advice.py (texts are markdown: **bold** and _italic_).
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  addDays, awakeWindow, courseVideos, DAYS, dow, dueReviews, findOwner, findPart, findVideo, fmt, fmtClock, fmtDay, fmtDur, fmtMin, isCourse,
  isSelf, lectureNum, ownerOf, parts, partTitle, sleepOf, streak, studied, studyClock, type Store, type Video,
} from '../model';
import { dueCards } from '../cards';
import { doubtNote } from '../home';
import { pySum, roundHalfEven } from '../py';
import { materials } from '../selfstudy';
import { sessionDone, simulate, status, type PUnit, type Session, type Sim, type Today } from './planner';
import { cfgOf, subOf, targetMin, type Brain } from './schedule';

const cut = (x: string, n: number) => Array.from(x).slice(0, n).join('');

// ---------------- words for a session ----------------
/** Which part of a long topic a planned part covers: its pages if you wrote them, else its minutes. */
export function partOfTopic(v: Video, frm: number, to: number): string {
  const dur = v.duration || 0;
  const m = /^p\. (\d+)–(\d+)\n?$/.exec(v.pages || '');
  if (m && dur) {
    const a = parseInt(m[1], 10), b = parseInt(m[2], 10), n = b - a + 1;
    const pa = a + Math.trunc((n * frm) / dur), pb = a + Math.ceil((n * to) / dur) - 1;
    return `p. ${pa}–${Math.max(pa, pb)}`;
  }
  return `min ${roundHalfEven(frm / 60)}–${roundHalfEven(to / 60)} of ${roundHalfEven(dur / 60)}`;
}

export function unitLabel(s: Store, u: PUnit): string {
  const v = findVideo(s, u.vid);
  if (!v) return 'A removed video';
  const c = findPart(s, v, u.key);
  if (!c) return v.title;
  if (isSelf(v)) return v.title + (u.cut ? ` (${partOfTopic(v, u.from, u.to)})` : v.pages ? ` (${v.pages})` : ''); // a topic of your own material
  const o = ownerOf(s, v);
  return (
    (isCourse(o) ? `L${lectureNum(s, v)} · ` : '') + partTitle(s, o, v, c) + (u.cut ? ` (${fmt(u.from)}–${fmt(u.to)})` : '') +
    (u.est ? ' · length not known yet' : '')
  );
}

export function subjectTitle(s: Store, key: string | null | undefined): string {
  const o = key ? findOwner(s, key) : null;
  return o ? o.title : 'A removed course';
}

export function sessionName(s: Store, x: Session): string {
  if (x.rev) return '🔁 Review & flashcards';
  if (x.self) return '📖 Self study';
  if (x.prac) return '✍️ Practice · ' + subjectTitle(s, x.s);
  return (isSelf(x.s ? findOwner(s, x.s) : null) ? '📖 ' : '') + subjectTitle(s, x.s);
}

/** What a session is about, in a line. k: today's study date (for self-study ideas). */
export function sessionWhat(s: Store, x: Session, k: string = studyClock(s)[0]): string {
  if (x.rev) return 'Spaced reviews and flashcards that are due';
  if (x.self) {
    const ideas = selfIdeas(s, k, 3);
    return ideas.length ? ideas.map((i) => i.short).join(' · ') : 'Your own study: revise your notes, solve questions, make flashcards';
  }
  if (x.prac) return "Solve problems from today's lectures, redo examples without looking, or revise your notes";
  return x.units.map((u) => unitLabel(s, u)).join(' + ');
}

/** Something to do with self-study time: what = what to open for it (['doubt', vid, key, secs], ['reviews'], ['cards'],
 *  ['practice', key], ['chapter', vid, key] or ['topic', vid]). */
export type Idea = { icon: string; text: string; short: string; what: (string | number)[] };

/** What to do with self-study time, most useful first: confusing moments to clear up, reviews and flashcards that are
 *  due, practice for what you watched today, hard chapters to redo, your ⭐ revise list, the next topic of your own
 *  material. */
export function selfIdeas(s: Store, k: string, limit = 8): Idea[] {
  const out: Idea[] = [];
  const owner = (v: Video) => ownerOf(s, v).title;
  const name = (v: Video, c: { title: string }) => (parts(s, v).length > 1 ? c.title : v.title);
  const doubts: [Video, any][] = [];
  for (const v of s.videos) for (const d of v.doubts || []) if (d && typeof d === 'object' && !Array.isArray(d) && !d.ok) doubts.push([v, d]);
  doubts.sort((a, b) => -(a[1].at || 0) - -(b[1].at || 0));
  for (const [v, d] of doubts.slice(0, 2)) {
    const t = d.t || 0;
    const c = parts(s, v).find((p) => p.start <= t && t < (p.end !== null ? p.end : 1e9));
    if (c) {
      const note = doubtNote(d);
      out.push({
        icon: '❓', text: `Clear up the confusing moment in **${name(v, c)}** (${owner(v)}) at ${fmt(t - c.start)}` + (note ? `: _${cut(note, 80)}_` : ''),
        short: `❓ ${doubts.length} to clear up`, what: ['doubt', v.id, c.key, t - c.start],
      });
    }
  }
  const rv = dueReviews(s, k);
  if (rv.length) {
    const many = rv.length > 1;
    out.push({
      icon: '🔁', text: `**${rv.length} review${many ? 's' : ''}** due: read your notes on ${many ? 'them' : 'it'} (or skim at 2×)`,
      short: `🔁 ${rv.length} review${many ? 's' : ''}`, what: ['reviews'],
    });
  }
  const dc = dueCards(s, k);
  if (dc.length) {
    const many = dc.length > 1;
    out.push({ icon: '🃏', text: `**${dc.length} flashcard${many ? 's' : ''}** due`, short: `🃏 ${dc.length} card${many ? 's' : ''}`, what: ['cards'] });
  }
  const sd = s.stats?.[k] || {};
  const per = Object.entries<number>(sd.o || {}).sort((a, b) => -a[1] - -b[1]).slice(0, 2);
  for (const [key, secs] of per) {
    const o = findOwner(s, key);
    if (o && secs >= 600)
      out.push({
        icon: '✍️', text: `Practice what you watched today in **${o.title}**: redo an example without looking, then check`,
        short: `✍️ practice ${cut(o.title, 24)}`, what: ['practice', key],
      });
  }
  const hard: [Video, { title: string; key: string }][] = [];
  for (const v of s.videos) if (!isSelf(v)) for (const c of parts(s, v)) if (v.rate?.[c.key] === 3 && v.done?.[c.key]) hard.push([v, c]);
  for (const [v, c] of hard.slice(-2))
    out.push({
      icon: '😵', text: `You found **${name(v, c)}** hard: solve two questions on it from memory`, short: '😵 a hard chapter', what: ['chapter', v.id, c.key],
    });
  const stars: [Video, { title: string; key: string }][] = [];
  for (const v of s.videos) for (const c of parts(s, v)) if (v.stars?.[c.key]) stars.push([v, c]);
  for (const [v, c] of stars.slice(0, 2))
    out.push({
      icon: '⭐', text: `Revise **${name(v, c)}** (${owner(v)}), it's on your revise list`, short: '⭐ revise list', what: ['chapter', v.id, c.key],
    });
  for (const o of materials(s)) {
    const nxt = courseVideos(s, o).find((v) => !v.done?.['0']);
    if (nxt)
      out.push({
        icon: '📖', text: `Next in **${o.title}**: ${nxt.title}` + (nxt.pages ? ` (${nxt.pages})` : '') + ` · about ${fmtDur(nxt.duration || 0)}`,
        short: `📖 ${cut(nxt.title, 28)}`, what: ['topic', nxt.id],
      });
  }
  const seen = new Set<string>(), uniq: Idea[] = [];
  for (const i of out) {
    // one summary per kind (two ❓ lines share "❓ 2 to clear up")
    uniq.push({ ...i, short: seen.has(i.short) ? '' : i.short });
    seen.add(i.short);
  }
  return uniq.slice(0, limit);
}

export function sessionState(s: Store, x: Session, t: Today, now: number): 'done' | 'missed' | 'now' | 'next' {
  if (sessionDone(s, x, t)) return 'done';
  return x.b <= now ? 'missed' : x.a <= now ? 'now' : 'next';
}

// ---------------- what the coach tells you ----------------
/** A message: icon, text (markdown), buttons [label, action]. Actions: replan, go:<session id>, setup, fix:<subject>,
 *  scale:<fraction>, more:<minutes>, reviews. */
export type Msg = { icon: string; text: string; acts: [string, string][]; w: number };
export type Forecast = { subjects?: Record<string, { p_on_time?: number | null }> } | null;

/** Short, useful things to know today, most important first. */
export function messages(s: Store, t: Today, f: Sim, now: number, forecast: Forecast = null): Msg[] {
  const cfg = cfgOf(s), k = t.date, out: Msg[] = [];
  const plans = s.py?.plans || {};
  const offDays = s.settings?.offDays || {};
  const add = (icon: string, text: string, acts: [string, string][] = [], w = 0) => out.push({ icon, text, acts, w });
  const ss = t.sessions;
  const pend = ss.filter((x) => !sessionDone(s, x, t));
  const missed = pend.filter((x) => x.b <= now);
  const nxt = pend.find((x) => x.b > now) ?? null;
  const st = status(s, t, f);
  const plural = (n: number, w: string) => `${w}${n > 1 ? 's' : ''}`;

  const nextLine = () => {
    for (const d of f.days)
      if (d.sessions.length) {
        const x = d.sessions[0];
        return ` Next: **${DAYS[dow(d.k)]} ${fmtClock(x.a)}** · ${x.rev ? 'Review' : x.self ? '📖 Self study' : subjectTitle(s, x.s?.key)}.`;
      }
    return '';
  };
  const sl = sleepOf(s), win = awakeWindow(s, dow(k));
  if (sl && win && now < win[0] && now < sl.wake[dow(k)])
    add('😴', `It's ${fmtClock(now)}, way past bedtime. Sleep now: your day starts at **${fmtClock(win[0])}**, and you remember what you study much better after a good night's sleep.`, [], 101);
  else if (sl && win && now >= win[1] && !offDays[k])
    add('🌙', `Wind-down time: no more study today. Lights out at **${fmtClock(sl.bed[dow(k)])}**.` + nextLine(), [], 101);
  if (offDays[k]) add('🏖', 'Day off today. Your plan already moved ahead and your streak is safe.' + nextLine(), [], 100);
  else if (!targetMin(s, cfg, k)) add('😌', 'Rest day today.' + nextLine(), [], 100);
  else if (!ss.length && f.subs.length && f.subs.every((x) => !x.total))
    add('🏆', 'Every course in your plan is finished. Amazing work! Add a new course and I will plan it in.', [], 100);
  else if (!ss.length) {
    const met = studied(s.stats?.[k]) >= targetMin(s, cfg, k) * 60;
    if (met || !(sl && win && now >= win[1]))
      add(met ? '🎉' : '🌙', (met ? "You already reached today's target. Anything more is a bonus." : "Nothing more fits into today's free time.") + nextLine(), [], 100);
  } else {
    if (missed.length)
      add('⚠️', `You missed **${missed.length} ${plural(missed.length, 'session')}** (${fmtDur(pySum(missed.map((x) => x.len)))}). I can fit what still makes sense into the rest of today.`,
        [['↻ Re-plan the rest of today', 'replan']], 95);
    if (nxt)
      add(nxt.a <= now ? '▶' : '⏭', `${nxt.a <= now ? 'Now' : 'Next'}: **${fmtClock(nxt.a)} – ${fmtClock(nxt.b)}** · ${sessionName(s, nxt)} · ${cut(sessionWhat(s, nxt, k), 90)}`,
        [['▶ Start', 'go:' + nxt.id]], 90);
    else if (!pend.length) add('🎉', `Today's plan is done (${fmtDur(pySum(ss.map((x) => x.len)))}). Anything more is a bonus.`, [], 90);
  }
  const fresh = f.subs.filter((x) => x.total && !Object.hasOwn(cfg.subjects, x.key));
  if (fresh.length)
    add('🆕', `**${fresh[0].o.title}**${fresh.length > 1 ? ' and ' + (fresh.length - 1) + ' more' : ''} joined your plan with Normal priority and no deadline.`, [['⚙ Set it up', 'setup']], 60);
  const y = addDays(k, -1);
  const hy = plans[y];
  if (hy && (hy.plan ?? 0) >= 600) {
    const did = studied(s.stats?.[y]);
    const pct = roundHalfEven((did / hy.plan) * 100);
    if (pct >= 100) add('💪', `Yesterday you did your whole plan (${fmtDur(did)}).`, [], 40);
    else if (pct >= 60) add('👍', `Yesterday: ${fmtDur(did)} of ${fmtDur(hy.plan)} (${pct}%). The rest is already in the next days.`, [], 35);
    else add('📉', `Yesterday: ${fmtDur(did)} of ${fmtDur(hy.plan)} (${pct}%). No stress: what you missed moved to the next days, and no day got longer than its target.`, [], 55);
  }
  const fc = forecast?.subjects || {};
  for (const x of st.filter((z) => z.late).slice(0, 3)) {
    const p = fc[x.key]?.p_on_time;
    const chance = p !== undefined && p !== null ? ` Your real habits give it a **${roundHalfEven(p * 100)}%** chance.` : '';
    add('⚠️', `**${x.title}** won't make its deadline (${fmtDay(x.due)}). ` +
      (x.due < k ? 'The date has passed.' : x.finish ? `At this pace it finishes ${fmtDay(x.finish)}.` : "It doesn't finish within a year at this pace.") + chance,
      [['🛠 Fix it', 'fix:' + x.key]], 80);
  }
  for (const x of st.filter((z) => !z.late && z.due && !z.done).slice(0, 4)) {
    const p = fc[x.key]?.p_on_time;
    if (p !== undefined && p !== null && p < 0.6)
      add('🎲', `**${x.title}** is on time if you follow the plan, but at your real pace it has only a **${roundHalfEven(p * 100)}%** chance to finish by ${fmtDay(x.due)}.`,
        [['🛠 Make it safer', 'fix:' + x.key]], 70);
    else if (x.tight)
      add('⏳', `**${x.title}** finishes ${fmtDay(x.finish!)}, right before its deadline (${fmtDay(x.due)}). Try not to skip it this week.`, [], 45);
  }
  let P = 0, D = 0, n = 0;
  for (let i = 1; i < 8; i++) {
    const d = addDays(k, -i);
    const h = plans[d];
    if (!h || !h.plan || offDays[d]) continue;
    n += 1;
    P += h.plan;
    D += Math.min(studied(s.stats?.[d]), h.plan * 1.5);
  }
  if (n >= 3 && P >= 3 * 3600) {
    const r = D / P;
    if (r < 0.6) {
      const f2 = Math.max(0.4, Math.min(0.9, roundHalfEven(r * 1.25 * 20) / 20));
      add('🎯', `Reality check: in the last ${n} days you did **${roundHalfEven(r * 100)}%** of the plan (about ${fmtDur(D / n)} a day, ${fmtDur(P / n)} planned). A plan you can follow beats a perfect one.`,
        [[`Set my targets to ${roundHalfEven(f2 * 100)}%`, `scale:${f2}`]], 70);
    } else if (r >= 0.95 && n >= 5) add('🚀', `You did ${roundHalfEven(r * 100)}% of your plan in the last ${n} days. Ready for a little more?`, [['+15 min a day', 'more:15']], 30);
  }
  if (Object.keys(plans).length >= 5)
    for (const x of st.filter((z) => !z.done)) {
      let gap = 0;
      for (let i = 1; i < 15; i++) {
        const sd = s.stats?.[addDays(k, -i)] || {};
        if ((sd.o?.[x.key] ?? 0) + (sd.p?.[x.key] ?? 0) >= 120) break;
        gap = i;
      }
      if (gap >= 5) {
        const inside = pend.find((z) => z.s === x.key);
        add('💤', `You haven't studied **${x.title}** for ${gap >= 14 ? 'two weeks' : gap + ' days'}.` + (inside ? ` It's in today's plan at ${fmtClock(inside.a)}.` : ''),
          inside ? [['▶ Start it', 'go:' + inside.id]] : [], 50);
        break;
      }
    }
  const short = f.days.slice(0, 7).filter((d) => !d.off && d.target && d.target > d.free + 600);
  if (short.length)
    add('🗓', 'On ' + short.slice(0, 3).map((d) => `**${DAYS[dow(d.k)]}** (${fmtDur(d.free)} free)`).join(', ') + ', your target is more than your free time, so I planned only what fits.',
      [['⚙ Change targets', 'setup']], 20);
  const big = f.days.slice(0, 7).map((d) => [d, pySum(d.sessions.map((x) => x.len))] as const).filter((x) => x[1] >= 7 * 3600);
  if (big.length) add('🔥', `${DAYS[dow(big[0][0].k)]} has **${fmtDur(big[0][1])}** of study. Very long days are hard to keep up.`, [['⚙ Change targets', 'setup']], 25);
  if (cfg.days.every((x) => x > 0)) add('🌿', 'No rest day in your week. One lighter day a week helps you keep going for longer.', [['⚙ Change targets', 'setup']], 8);
  const rv = dueReviews(s, k).length;
  if (rv) {
    const rs = ss.find((x) => x.rev && !sessionDone(s, x, t));
    add('🔁', `${rv} ${plural(rv, 'review')} due today.` + (rs ? ` They're your warm-up at ${fmtClock(rs.a)}.` : ''), [['Open reviews', 'reviews']], 32);
  }
  const sk = streak(s, k);
  if (sk >= 3) add('🔥', `${sk}-day streak. Even one session today keeps it alive.`, [], 15);
  if (st.length && !st.some((x) => x.due))
    add('💡', 'Tip: give your subjects deadlines. Then I can warn you early when one falls behind, and give it more time by myself.', [['⚙ Add deadlines', 'setup']], 6);
  return out.map((m, i) => [m, i] as const).sort((a, b) => b[0].w - a[0].w || a[1] - b[1]).map((x) => x[0]);
}

// ---------------- 🛠 a subject that is behind: real options, each worked out ----------------
export type FixOption = { label: string; finish: string | null; ok: boolean; others: string[]; coach: Record<string, any> };
export type Fix = { finish: string | null; due: string | null; options: FixOption[] };

export function fixOptions(s: Store, key: string, clock: Date = new Date(), brain: Brain | null = null): Fix {
  const base = structuredClone(s.settings?.coach || {});
  const o = findOwner(s, key);
  if (!o) return { finish: null, due: null, options: [] };
  const sub0 = subOf(s, cfgOf(s, base), o);
  const [k, now] = studyClock(s, clock);
  const finishWith = (co: any): [string | null, string[]] => {
    const r = simulate(s, cfgOf(s, co), k, { nowMin: now, brain });
    const x = r.subs.find((z) => z.key === key);
    const late = r.subs.filter((z) => z.sub.due && z.total && (!z.finish || z.finish > z.sub.due)).map((z) => z.key);
    return [x ? x.finish : null, late];
  };
  const withSub = (patch: Record<string, any>) => {
    const co = structuredClone(base);
    co.subjects ??= {};
    co.subjects[key] = { ...sub0, ...(co.subjects[key] || {}), ...patch };
    return co;
  };
  const [fin0, late0] = finishWith(base);
  const ok = (f: string | null) => !!f && f <= sub0.due;
  const others = (late: string[]) => late.filter((x) => x !== key && !late0.includes(x));
  const opts: FixOption[] = [];
  if (sub0.prio < 3) {
    const co = withSub({ prio: 3 });
    const [f, late] = finishWith(co);
    opts.push({ label: 'Make it High priority', finish: f, ok: ok(f), others: others(late), coach: co });
  }
  if (sub0.days.length < 7) {
    const co = withSub({ days: [0, 1, 2, 3, 4, 5, 6] });
    const [f, late] = finishWith(co);
    opts.push({ label: 'Study it every day', finish: f, ok: ok(f), others: others(late), coach: co });
  }
  if (sub0.cap)
    for (const c of [30, 60, 90, 120, 180, 240].map((x) => sub0.cap + x).filter((c) => c <= 600)) {
      const co = withSub({ cap: c });
      const [f, late] = finishWith(co);
      if (ok(f)) {
        opts.push({ label: `Raise its daily limit to ${fmtMin(c)}`, finish: f, ok: true, others: others(late), coach: co });
        break;
      }
    }
  for (const more of [15, 30, 45, 60, 90, 120]) {
    const co = structuredClone(base);
    co.days = cfgOf(s, base).days.map((x) => (x ? Math.min(960, x + more) : 0));
    const [f, late] = finishWith(co);
    if (ok(f)) {
      opts.push({ label: `Study ${fmtMin(more)} more on every study day`, finish: f, ok: true, others: others(late), coach: co });
      break;
    }
  }
  if (fin0) opts.push({ label: `Move the deadline to ${fmtDay(fin0)}`, finish: fin0, ok: true, others: [], coach: withSub({ due: fin0 }) });
  return { finish: fin0, due: sub0.due, options: opts };
}
