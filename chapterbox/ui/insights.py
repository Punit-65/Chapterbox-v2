"""🤖 Insights: what ChapterBox learned from your own history, and how it uses it."""
from __future__ import annotations

import altair as alt
import numpy as np
import pandas as pd
import streamlit as st

from .. import coach as C
from .. import model as M
from . import state as S

LEVEL = lambda sc: ('🟢 Easy', '🟡 Medium', '🔴 Hard')[0 if sc < 2.3 else 1 if sc < 3.5 else 2]


def _toggle(s, name, label, help_text):
    cur = ((s['settings'].get('coach') or {}).get('ml') or {}).get(name, True) is not False
    new = st.toggle(label, value=cur, help=help_text, key=f'ml_{name}')
    if new != cur:
        s['settings'].setdefault('coach', {}).setdefault('ml', {})[name] = new
        S.save('🤖 Saved. Your plan follows it now')
        st.rerun()


def page():
    s = S.store()
    st.title('🤖 Insights')
    st.caption('Four small models trained on **your** study history only. The more you use ChapterBox (start ▶ and finish ✓ sessions, rate chapters), the better they get.')
    if not s['videos']:
        st.info('Add a course first.')
        return
    b = S.brain()
    t = f = None
    if C.coach_on(s):                    # today's plan and the days after it, made once for both tabs that use them
        t = S.plan_today()
        f = S.plan_future(t)
    t1, t2, t3, t4, t5 = st.tabs(['⏱ Real pace', '🕐 Best times', '📈 Finish forecast', '🔴 Hard chapters', '📖 Self study'])
    with t5:
        self_tab(s)
    with t1:
        pace_tab(s, b)
    with t2:
        times_tab(s, b)
    with t3:
        forecast_tab(s, t, f)
    with t4:
        hard_tab(s, b, t, f)


def pace_tab(s, b):
    pm = b.pace_model
    st.markdown('**How long an hour of video really takes you** (pausing, rewinding, notes), per subject.')
    if not pm.ready:
        st.info("Not enough history yet. Use **▶ Start** and **✓ Done** on a few sessions (or import a backup from the website): after about 3 sessions I start learning, and with more I follow you closely. Until then, your own setting is used.")
    rep = pm.report(s, C.cfg_of(s), C.sub_of)
    if pm.site_pause:
        st.caption(f'From the website’s history: a study sitting takes **{pm.site_pause:.2f}×** the video time it plays (pauses and notes).')
    if pm.beta > 0.02:
        st.caption(f'Harder chapters take you longer: about **{round((np.exp(pm.beta) - 1) * 100)}%** more time per difficulty step.')
    if any(r.get('self') for r in rep):
        st.caption('📖 For your own material the question is how good your time estimates are: below 1× means you are faster than you thought.')
    df = pd.DataFrame([{'Subject': ('📖 ' if r.get('self') else '') + r['title'], 'Your setting': r['setting'], 'Learned': r['learned'], '80% range': f"{r['low']}× – {r['high']}×", 'Evidence (sessions)': r['evidence']} for r in rep])
    st.dataframe(df, hide_index=True, width='stretch', column_config={'Your setting': st.column_config.NumberColumn(format='%.2f×'), 'Learned': st.column_config.NumberColumn(format='%.2f×')})
    long = pd.DataFrame([{'Subject': r['title'][:30], 'Kind': k, 'Pace': r[c]} for r in rep for k, c in (('Your setting', 'setting'), ('Learned', 'learned'))])
    if len(long):
        st.altair_chart(alt.Chart(long).mark_bar().encode(x=alt.X('Pace:Q', title='Study time per hour of video (×)', scale=alt.Scale(domain=[0, 3.5])),
                                                          y=alt.Y('Subject:N', title=None), color=alt.Color('Kind:N', scale=alt.Scale(domain=['Your setting', 'Learned'], range=['#8a8a8a', '#ff4e45']), title=None),
                                                          yOffset=alt.YOffset('Kind:N', sort=['Your setting', 'Learned']), tooltip=['Subject', 'Kind', alt.Tooltip('Pace:Q', format='.2f')]).properties(height=60 + 40 * len(rep)),
                        width='stretch')
    _toggle(s, 'pace', 'Use my learned pace in the plan', 'Session lengths and finish dates use what was learned instead of your setting')


def times_tab(s, b):
    tm = b.time_model
    st.markdown('**When you really study**: the chance that study happens at each hour, from your sittings and from which planned sessions you actually did.')
    if not tm.ready:
        st.info(f'Not enough history yet ({tm.days_seen} study days, {tm.planned_seen} planned sessions). After about 5 days with study I can see your pattern. Until then, the coach starts at your own start time.')
        _toggle(s, 'times', 'Plan at my best times', 'The coach starts your day when you usually really study')
        return
    bw = tm.best_windows()
    lines = [f"**{name.title()}:** {M.fmt_clock(h * 60)} – {M.fmt_clock((h + 2) * 60)} ({round(p * 100)}%)" for name, (h, p) in bw.items()]
    st.markdown('Your best 2-hour windows → ' + ' · '.join(lines))
    rows = [{'Day': M.DAYS[d], 'Hour': h, 'Chance': float(tm.grid[d][h])} for d in M.WEEK for h in range(24)]
    df = pd.DataFrame(rows)
    st.altair_chart(alt.Chart(df).mark_rect().encode(x=alt.X('Hour:O', title='Hour of the day'), y=alt.Y('Day:N', sort=[M.DAYS[d] for d in M.WEEK], title=None),
                                                     color=alt.Color('Chance:Q', scale=alt.Scale(scheme='reds', domain=[0, 1]), legend=alt.Legend(format='%')),
                                                     tooltip=['Day', 'Hour', alt.Tooltip('Chance:Q', format='.0%')]).properties(height=260), width='stretch')
    st.caption(f'Learned from {tm.days_seen} study days and {tm.planned_seen} planned sessions (recent weeks count more).')
    _toggle(s, 'times', 'Plan at my best times', 'The coach starts your day when you usually really study')


def forecast_tab(s, t, f):
    if t is None:
        st.info('Turn on the 🧭 Coach first: the forecast runs on its plan.')
        return
    fc = S.forecast(t, f)
    st.markdown(f"**Hundreds of possible futures**, each built from your real day-to-day habits: you usually do about **{round(fc['adherence'] * 100)}%** of a day's plan "
                f"({fc['n']} days of {'your plans' if fc['source'] == 'plans' else 'your daily targets' if fc['source'] == 'targets' else 'a starting guess: no history yet'}).")
    st_ = [x for x in C.status(s, t, f) if not x['done']]
    rows = []
    for x in st_:
        p = fc['subjects'].get(x['key'], {})
        rows.append({'Subject': x['title'], 'Deadline': M.fmt_day(x['due']) if x['due'] else '–', 'If you follow the plan': M.fmt_day(x['finish']) if x['finish'] else 'over a year',
                     'Likely (50%)': M.fmt_day(p['p50']) if p.get('p50') else '–', 'Safe (80%)': M.fmt_day(p['p80']) if p.get('p80') else 'later',
                     'Chance on time': p.get('p_on_time')})
    if not rows:
        st.success('Everything is done 🎉')
        return
    st.dataframe(pd.DataFrame(rows), hide_index=True, width='stretch',
                 column_config={'Chance on time': st.column_config.ProgressColumn('Chance on time', min_value=0, max_value=1, format='percent')})
    pick = st.selectbox('See the spread for', [x['title'] for x in st_], key='fc_pick')
    x = next(y for y in st_ if y['title'] == pick)
    alld = fc['subjects'].get(x['key'], {}).get('days') or []
    days = [d for d in alld if d is not None]
    if len(days) < len(alld):
        st.caption(f'In {len(alld) - len(days)} of {len(alld)} futures it is not finished within two years.')
    if days:
        start = t['date']
        dates = [M.add_days(start, int(d)) for d in days]
        df = pd.Series(dates).value_counts().sort_index().reset_index()
        df.columns = ['Finish date', 'Futures']
        df['Finish date'] = pd.to_datetime(df['Finish date'])
        ch = alt.Chart(df).mark_bar(color='#ff4e45', size=9).encode(
            x=alt.X('Finish date:T', title='Finish date', axis=alt.Axis(format='%-d %b', tickMinStep=86400000, labelAngle=0)),
            y=alt.Y('Futures:Q', title='How many futures'), tooltip=[alt.Tooltip('Finish date:T', format='%a %-d %b'), 'Futures:Q'])
        if x['due']:
            rule = alt.Chart(pd.DataFrame({'d': [pd.to_datetime(x['due'])]})).mark_rule(color='#ffb74d', strokeDash=[4, 4], size=2).encode(x='d:T')
            ch = ch + rule
        st.altair_chart(ch.properties(height=240), width='stretch')
        if x['due']:
            st.caption('The dashed line is the deadline. Bars to its left are futures where you make it.')


def hard_tab(s, b, t, f):
    dm = b.diff_model
    st.markdown("**Which chapters will be hard for you**, learned from your 😀😐😵 ratings (plus ❓ marks and rewatching as weaker hints), on top of the title rules.")
    if not dm.ready:
        st.info(f'Rate at least 4 chapters (you have {dm.n_labels}) and I start learning what is hard *for you*. Until then I use the title rules (words like "advanced", "recursion", "proof").')
    elif dm.cv:
        better = (1 - dm.cv['model_mae'] / dm.cv['rule_mae']) * 100 if dm.cv['rule_mae'] else 0
        st.success(f"Tested on {dm.cv['n']} of your ratings it never saw: off by **{dm.cv['model_mae']:.2f}** levels on average, the title rules alone by **{dm.cv['rule_mae']:.2f}**"
                   + (f" (**{better:.0f}% better**)." if better > 0 else '.'))
    else:
        st.caption(f'Learning from {dm.n_labels} ratings. With 12+ I can also test it on chapters it never saw.')
    if t is None:
        return
    days = C.days_from(s, t, f, 14)
    seen, rows, rules = set(), [], {}
    for d in days:
        for x in d['sessions']:
            for u in x['units']:
                kk = u['vid'] + ':' + str(u['key'])
                if kk in seen:
                    continue
                seen.add(kk)
                v = M.find_video(s, u['vid'])
                c = M.find_chapter(s, v, u['key']) if v else None
                if not c:
                    continue
                sc = b.difficulty(s, v, c)
                ok = M.owner_key(M.owner_of(s, v))
                if ok not in rules:
                    rules[ok] = M.rule_difficulty(s, M.owner_of(s, v), use_ratings=False)
                rule = rules[ok].get(kk, 2.5)
                rows.append({'When': M.DAYS[M.dow(d['k'])] + ' ' + M.fmt_day(d['k']) + ' ' + M.fmt_clock(x['a']), 'Chapter': C.unit_label(s, u), 'Subject': C.subject_title(s, x['s']),
                             'Predicted': LEVEL(sc), 'Score': round(sc, 1), 'Title rules alone': LEVEL(rule)})
    rows.sort(key=lambda r: -r['Score'])
    st.markdown('**Coming up in the next 2 weeks, hardest first** (the coach puts hard ones early in the day while you are fresh):')
    if rows:
        st.dataframe(pd.DataFrame(rows[:25]), hide_index=True, width='stretch',
                     column_config={'Score': st.column_config.ProgressColumn('Difficulty', min_value=1, max_value=5, format='%.1f')})


def self_tab(s):
    """📖 How your study splits between watching and studying on your own, over the last 30 days."""
    k = S.today_now()[0]
    days = [M.add_days(k, -i) for i in range(29, -1, -1)]
    rows, kinds, subs = [], {}, {}
    for d in days:
        sd = s['stats'].get(d) or {}
        own = sd.get('ss', 0)
        rows += [{'Day': d, 'What': 'Watching', 'Hours': sd.get('s', 0) / 3600},
                 {'Day': d, 'What': 'Self study', 'Hours': own / 3600},
                 {'Day': d, 'What': 'Notes & pauses', 'Hours': max(0, sd.get('x', 0) - own) / 3600}]
        for kk, secs in (sd.get('sk') or {}).items():
            kinds[kk] = kinds.get(kk, 0) + secs
        for kk, secs in (sd.get('p') or {}).items():
            subs[kk] = subs.get(kk, 0) + secs
    total = sum(kinds.values())
    watch = sum((s['stats'].get(d) or {}).get('s', 0) for d in days)
    st.markdown('**Watching vs studying on your own**, last 30 days.')
    if not total and not watch:
        st.info('Nothing in the last 30 days yet. Time you study without a video (📖 Self study page, practice and reviews) shows up here.')
        return
    a, b, c = st.columns(3)
    a.metric('Self study', M.fmt_dur(total))
    b.metric('Watching', M.fmt_dur(watch))
    c.metric('Self study share', f"{round(100 * total / (total + watch)) if total + watch else 0}%",
             help='Research on learning: what you do on your own (recalling, solving, explaining) is what makes it stick. Watching alone feels like learning more than it is.')
    df = pd.DataFrame(rows)
    st.altair_chart(alt.Chart(df).mark_bar().encode(
        x=alt.X('Day:T', title=None, axis=alt.Axis(format='%d %b', tickMinStep=86400000 * 3, labelBound=True)), y=alt.Y('sum(Hours):Q', title='Hours'),
        color=alt.Color('What:N', scale=alt.Scale(domain=['Watching', 'Notes & pauses', 'Self study'], range=['#3987e5', '#9bb9e8', '#199e70']), title=None, legend=alt.Legend(orient='bottom', labelLimit=160)),
        tooltip=['Day:T', 'What:N', alt.Tooltip('Hours:Q', format='.2f')]).properties(height=240), width='stretch')
    if kinds:
        x, y = st.columns(2)
        kd = pd.DataFrame([{'What': M.KINDS.get(kk, kk), 'Hours': secs / 3600} for kk, secs in kinds.items() if secs >= 60])
        x.markdown('**What you did**')
        x.altair_chart(alt.Chart(kd).mark_bar(color='#199e70').encode(x=alt.X('Hours:Q'), y=alt.Y('What:N', sort='-x', title=None, axis=alt.Axis(labelLimit=220)),
                                                                      tooltip=['What', alt.Tooltip('Hours:Q', format='.2f')]).properties(height=bars_height(len(kd))), width='stretch')
        sd = pd.DataFrame([{'Subject': (M.find_owner(s, kk) or {}).get('title', 'A removed course')[:30], 'Hours': secs / 3600}
                           for kk, secs in sorted(subs.items(), key=lambda z: -z[1])[:8] if secs >= 60])
        if len(sd):
            y.markdown('**On which subject** (practice and self study)')
            y.altair_chart(alt.Chart(sd).mark_bar(color='#c98500').encode(x=alt.X('Hours:Q'), y=alt.Y('Subject:N', sort='-x', title=None, axis=alt.Axis(labelLimit=220)),
                                                                           tooltip=['Subject', alt.Tooltip('Hours:Q', format='.2f')]).properties(height=bars_height(len(sd))), width='stretch')


def bars_height(n: int) -> int:
    """The chart's whole height (Streamlit fits axes inside it): room for the axis, then a readable bar per row."""
    return 70 + 30 * max(1, n)
