"""🏠 Home in the style of YPT (the study-timer app): today's study time big and ticking, your subjects with a ▶ and
their time today, today's tasks (the coach's plan and your own to-dos), D-days and the study calendar.

The board itself is a small JavaScript component (assets/today.js); what you tap there comes back here as an action."""
from __future__ import annotations

import re

import streamlit as st

from .. import coach as C
from .. import model as M
from . import friends_page as FP
from . import player as P
from . import state as S
from . import week_review as WR
from . import widgets as W

OTHER = '__other'        # time with no subject ("Other" on the board)
SHOWN = 7                # subjects listed before "Show all"


def page():
    s = S.store()
    k, now = S.today_now()
    FP.home_card()                      # 👋 the first time: sign in with Google to study with friends
    if not s['videos']:
        hour = S.clock().hour
        st.title(['Good morning', 'Good afternoon', 'Good evening'][0 if hour < 12 else 1 if hour < 17 else 2] + '! 👋')
        st.info('Add your first YouTube lecture or playlist in **📚 Courses** (or import your ChapterBox backup there), '
                'or your own book, notes or topic list in **📖 Self study**.')
        a, b = st.columns(2)
        if a.button('📚 Go to Courses', type='primary', width='stretch'):
            st.switch_page(st.session_state.pages['courses'])
        if b.button('📖 Go to Self study', width='stretch'):
            st.switch_page(st.session_state.pages['self'])
        return
    W.rating_box()                      # after ■ Stop: how it went (it shows above the clock)
    ev = P.today_board(board_data(s, k, now), key='home_board')
    if ev.act:
        dest = act(ev.act)
        if dest in st.session_state.pages:
            st.switch_page(st.session_state.pages[dest])
        st.rerun()
    WR.home_box(s)                      # 🗓 Sundays: the week in review
    coach_box(s, now)


# ---------------- what the board shows ----------------
def board_data(s: dict, k: str, now: int) -> dict:
    on = C.coach_on(s)
    cfg = C.cfg_of(s)
    t = S.plan_today() if on else None
    run = S.running()
    hour = S.clock().hour
    goal = (C.target_min(s, cfg, k) if on else int(s['settings'].get('goal') or 60)) * 60
    return {
        'hello': ['Good morning', 'Good afternoon', 'Good evening'][0 if hour < 12 else 1 if hour < 17 else 2] + ' 👋',
        'date': f"{M.parse_day(k).strftime('%A')}, {M.fmt_day(k)}",
        'total': round(M.studied(s['stats'].get(k)), 1),
        'goal': goal,
        'streak': M.streak(s, k),
        'run': run_data(s, run),
        'subjects': subject_rows(s, k, t, now, run),
        'shown': SHOWN,
        'tasks': task_rows(s, k, t, now, run),
        'coach': on,
        'pick': [{'key': M.owner_key(o), 'title': o['title'][:40]} for o in M.owners(s) if not finished(s, o)],
        'ddays': dday_rows(s, k, cfg, on),
        'mine': [{'id': x['id'], 't': x.get('t') or 'D-day', 'date': M.fmt_day(x['d']), 'n': M.day_diff(k, x['d'])}
                 for x in s['py'].get('ddays') or [] if isinstance(x, dict) and x.get('id') and _is_day(x.get('d'))],
        'cal': calendar_data(s, k, cfg, on),
    }


def _is_day(x) -> bool:
    return isinstance(x, str) and bool(re.fullmatch(r'\d{4}-\d{2}-\d{2}', x))


def finished(s: dict, o: dict) -> bool:
    p = M.owner_progress(s, o)
    return bool(p['total']) and p['done'] >= p['total']


def run_data(s: dict, run: dict | None) -> dict | None:
    if not run:
        return None
    key = run.get('s')
    page = S.page_for(run)
    return {'id': run['id'], 'elapsed': round(max(0.0, S.now_ts() - run['start']), 1), 's': key or OTHER,
            'title': C.subject_title(s, key) if key else '🔁 Reviews' if run.get('rev') else '✏️ Other study',
            'what': W.run_what(s, run)[:160], 'color': W.color_of(key), 'goal': int(run.get('goal') or 0),
            # where it happens: lectures in the player, reviews on 📖 Self study; anything else is just this timer
            'page': 'watch' if page == 'watch' and run.get('units') else 'self' if run.get('rev') else 'home'}


def subject_rows(s: dict, k: str, t: dict | None, now: int, run: dict | None) -> list[dict]:
    """Your subjects like YPT's list: the ones in today's plan first (in the order you'll do them), then the rest; each
    with its time today and what ▶ would start. Finished ones only show if you studied them today."""
    per = M.subject_secs(s, k)
    plan = t['sessions'] if t else []
    first = {}
    for x in plan:
        if x.get('s') and x['s'] not in first:
            first[x['s']] = x['a']
    rows = []
    for i, o in enumerate(M.owners(s)):
        key = M.owner_key(o)
        on = bool(run and run.get('s') == key)
        if finished(s, o) and per.get(key, 0) < 1 and not on:
            continue
        rows.append(((0, first[key]) if key in first else (1, i), {
            'key': key, 'title': ('📖 ' if M.is_self(o) else '') + o['title'], 'color': W.color_of(key),
            'secs': round(per.get(key, 0), 1), 'sub': subject_sub(s, o, key, plan, t, now)}))
    rows.sort(key=lambda r: r[0])
    out = [r[1] for r in rows]
    other = max(0.0, M.studied(s['stats'].get(k)) - sum(per.values()))
    out.append({'key': OTHER, 'title': '✏️ Other study', 'color': '#8a8a8a', 'secs': round(other, 1),
                'sub': 'Anything without a subject: just time it'})
    return out


def subject_sub(s: dict, o: dict, key: str, plan: list[dict], t: dict | None, now: int) -> str:
    mine = [x for x in plan if x.get('s') == key]
    left = [x for x in mine if not C.session_done(s, x, t)]
    if left:
        x = left[0]
        when = 'Now' if x['a'] <= now < x['b'] else f"Missed {M.fmt_clock(x['a'])}" if x['b'] <= now else M.fmt_clock(x['a'])
        return f"{when} · {C.session_what(s, x)}"
    if mine:
        return "✓ Today's part done"
    nxt = M.next_up(s, o)
    if not nxt:
        return '✓ All done'
    v, c = nxt
    u = {'vid': v['id'], 'key': c['key'], 'from': int(M.reach_of(v, c)), 'to': int(M.chapter_len(v, c)), 'cut': False}
    return 'Up next · ' + C.unit_label(s, u)


def task_rows(s: dict, k: str, t: dict | None, now: int, run: dict | None) -> list[dict]:
    """Today's tasks: the coach's sessions on the clock, then your own to-dos (older undone ones carry over), and
    reviews or flashcards that are due if the plan has no time for them."""
    rows = []
    if t:
        hl = False
        for x in t['sessions']:
            done = C.session_done(s, x, t)
            state = 'done' if done else C.session_state(s, x, t, now)
            this = not hl and state in ('now', 'next')
            hl = hl or this
            rows.append({'id': x['id'], 'kind': 'plan', 'state': state, 'hl': this, 'on': bool(run and run['id'] == x['id']),
                         'title': C.session_name(s, x), 'color': W.color_of(x.get('s')),
                         'sub': f"{M.fmt_clock(x['a'])} – {M.fmt_clock(x['b'])} · {C.session_what(s, x)}"})
        for x in t.get('early') or []:
            rows.append({'id': x['id'], 'kind': 'plan', 'state': 'done', 'title': C.session_name(s, x), 'color': W.color_of(x.get('s')),
                         'sub': 'Done ahead of plan · ' + C.session_what(s, x)})
    for x in M.todos_for(s, k):
        bits = [C.subject_title(s, x['s']) if x.get('s') and M.find_owner(s, x['s']) else '',
                '' if x.get('day') == k else 'from ' + M.fmt_day(x['day'])]
        rows.append({'id': x['id'], 'kind': 'todo', 'state': 'done' if x.get('done') else 'todo', 'title': x['text'],
                     'color': W.color_of(x.get('s')) if x.get('s') else '', 'sub': ' · '.join(b for b in bits if b)})
    dr, dc = len(M.due_reviews(s, k)), len(M.due_cards(s, k))
    planned = bool(t) and any(x.get('rev') and not C.session_done(s, x, t) for x in t['sessions'])
    if (dr or dc) and not planned:
        rows.append({'id': 'due', 'kind': 'link', 'page': 'self', 'state': 'todo', 'title': '🔁 Reviews & flashcards',
                     'color': '', 'sub': ' · '.join(b for b in [f"{dr} review{'s' if dr != 1 else ''} due" if dr else '',
                                                                f"{dc} card{'s' if dc != 1 else ''} due" if dc else ''] if b)})
    return rows


def dday_rows(s: dict, k: str, cfg: dict, on: bool) -> list[dict]:
    """🎯 What you count down to: your own D-days first, then the coach's subject deadlines, nearest first."""
    out = [{'t': x.get('t') or 'D-day', 'n': M.day_diff(k, x['d']), 'date': M.fmt_day(x['d']), 'mine': True}
           for x in s['py'].get('ddays') or [] if isinstance(x, dict) and _is_day(x.get('d')) and x['d'] >= k]
    if on:
        for o in M.owners(s):
            due = C.sub_of(s, cfg, o).get('due')
            if _is_day(due) and due >= k and not finished(s, o):
                out.append({'t': o['title'], 'n': M.day_diff(k, due), 'date': M.fmt_day(due), 'mine': False})
    out.sort(key=lambda x: (not x['mine'], x['n']))
    return out


def calendar_data(s: dict, k: str, cfg: dict, on: bool) -> dict:
    """📆 Every day you studied (for the month calendar) and that day's goal (✓ when reached)."""
    days, goals = {}, {}
    for d, sd in (s.get('stats') or {}).items():
        secs = M.studied(sd)
        if _is_day(d) and d <= k and secs >= 60:
            days[d] = round(secs)
            g = (C.target_min(s, cfg, d) if on else int(s['settings'].get('goal') or 60)) * 60
            if g:
                goals[d] = g
    off = sorted(d for d, v in (s['settings'].get('offDays') or {}).items() if v and _is_day(d))
    return {'days': days, 'goals': goals, 'off': off, 'today': k, 'open': s['settings'].get('hmOpen') is not False}


# ---------------- what a tap does ----------------
def act(a: dict) -> str | None:
    """Do what was tapped on the board. Returns the page to open, or None to stay on Home."""
    s = S.store()
    k, _ = S.today_now()
    t = a.get('t')
    now_ms = int(S.now_ts() * 1000)
    if t == 'start':
        return start_subject(a.get('key'))
    if t == 'task':
        return start_task(a.get('id'))
    if t == 'stop':
        if S.running():
            st.session_state.ask_rating = True
    elif t == 'cancel':
        if S.running():
            S.cancel_session()
    elif t == 'open':
        run = S.running()
        return ('watch' if S.page_for(run) == 'watch' else 'self') if run else None
    elif t == 'todo_add':
        if M.add_todo(s, a.get('text'), a.get('key'), k, now_ms):
            S.save('✏️ Added to today')
    elif t == 'todo_tick':
        x = M.tick_todo(s, a.get('id'), k)
        if x:
            S.save('✅ Done!' if x.get('done') else '↩ Not done')
    elif t == 'todo_del':
        if M.del_todo(s, a.get('id')):
            S.save('Removed')
    elif t == 'dday_add':
        x = M.add_dday(s, a.get('text'), a.get('date'), now_ms)
        if x:
            S.save(f"🎯 D-{M.day_diff(k, x['d'])} · {x['t']}" if x['d'] > k else f"🎯 {x['t']}")
    elif t == 'dday_del':
        if M.del_dday(s, a.get('id')):
            S.save('Removed')
    elif t == 'hm':
        s['settings']['hmOpen'] = bool(a.get('open'))
        S.save()
    elif t == 'setup':
        st.session_state.show_setup = True
        return 'coach'
    elif t == 'page':
        return a.get('p') if a.get('p') in ('self', 'coach', 'courses', 'watch', 'insights') else None
    return None


def start_subject(key: str | None) -> str | None:
    """▶ on a subject: today's next planned session for it if there is one, else the next chapter (in the player) or the
    next topic of your own material (a timer right here). ▶ on "Other" is a plain timer."""
    s = S.store()
    if S.running() or not key:
        return None
    if key == OTHER:
        S.start_self(None, 'other')
        return None
    o = M.find_owner(s, key)
    if not o:
        return None
    if C.coach_on(s):
        t = S.plan_today()
        x = next((x for x in t['sessions'] if x.get('s') == key and not C.session_done(s, x, t)), None)
        if x:
            return start_task(x['id'])
    nxt = M.next_up(s, o)
    if not nxt:
        st.toast('✓ Everything in it is done')
        return None
    v, c = nxt
    if M.is_self(o):
        S.start_self(key, 'read', vid=v['id'])
        return None
    S.start_free(v['id'], c['key'])
    return 'watch'


def start_task(sid: str | None) -> str | None:
    """▶ Start on a planned session: lectures open in the player, reviews on 📖 Self study; practice, self study and
    your own material are just the timer on Home."""
    if S.running() or not sid:
        return None
    t = S.plan_today()
    x = next((x for x in t['sessions'] if x['id'] == sid), None)
    if not x:
        st.toast('That session changed. Here is the new plan')
        return None
    S.start_session(sid)
    run = S.running()
    if not run or run['id'] != sid:
        return None
    if x.get('rev'):
        return 'self'
    return 'watch' if S.page_for(run) == 'watch' else None


# ---------------- below the board ----------------
def coach_box(s: dict, now: int):
    if not C.coach_on(s):
        with st.container(border=True):
            a, b = st.columns([7, 3], vertical_alignment='center')
            a.markdown('🧭 **Let the coach plan your days.** It fits all your subjects into your real free time, learns your pace '
                       'and best hours, and fills **Today\'s tasks** for you.')
            if b.button('Set up my coach', type='primary', width='stretch', key='home_setup'):
                st.session_state.show_setup = True
                st.switch_page(st.session_state.pages['coach'])
        return
    t = S.plan_today()
    f = S.plan_future(t)
    msgs = [m for m in C.messages(s, t, f, now, S.forecast(t, f)) if not any(a.startswith('go:') for _, a in m['acts'])]
    W.messages(msgs, 3, key='home')
