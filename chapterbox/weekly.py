"""🗓 The weekly review (shown on Sundays): what you studied this week, what slipped, and what's coming next week.

The week runs Monday to Sunday, like the timetable. Everything here is read from your data; nothing is changed.
"""
from __future__ import annotations

from . import coach as C
from . import model as M

SLIP_MIN = 15 * 60          # a subject 15 minutes or more behind its plan for the week has slipped


def week_of(k: str) -> list[str]:
    """The 7 days (Monday first) of the week that holds day k."""
    start = M.add_days(k, -((M.dow(k) + 6) % 7))
    return [M.add_days(start, i) for i in range(7)]


def studied(store: dict, days: list[str]) -> float:
    return sum(M.studied((store.get('stats') or {}).get(d)) for d in days)


def review(store: dict, today: str, upcoming: list[dict] | None = None, status: list[dict] | None = None) -> dict:
    """The review of the week holding 'today' (days after today aren't counted yet).
    upcoming: the coach's planned days (C.days_from), today first, for "coming next week".
    status: the coach's subject status (C.status), for deadlines that are in danger."""
    days = [d for d in week_of(today) if d <= today]
    last = [M.add_days(d, -7) for d in week_of(today)][:len(days)]       # the same days of last week, to compare
    stats = store.get('stats') or {}
    off = store['settings'].get('offDays') or {}
    on = C.coach_on(store)
    cfg = C.cfg_of(store) if on else None
    per_day = [{'k': d, 'secs': M.studied(stats.get(d)), 'chapters': int((stats.get(d) or {}).get('c') or 0), 'off': bool(off.get(d)),
                'target': (C.target_min(store, cfg, d) * 60) if on else int(store['settings'].get('goal') or 60) * 60} for d in days]
    total = sum(x['secs'] for x in per_day)
    subj: dict[str, float] = {}
    for d in days:
        for key, secs in M.subject_secs(store, d).items():
            subj[key] = subj.get(key, 0) + secs
    subjects = sorted(({'key': key, 'title': C.subject_title(store, key), 'secs': secs} for key, secs in subj.items()), key=lambda x: -x['secs'])
    # what slipped: subjects that got less than the coach planned for them, days with a target and no study
    plans = (store.get('py') or {}).get('plans') or {}
    planned: dict[str, float] = {}
    for d in days:
        if d == today:                         # today isn't over yet
            continue
        for sess in (plans.get(d) or {}).get('sessions') or []:
            if sess.get('s') and not sess.get('rev'):
                planned[sess['s']] = planned.get(sess['s'], 0) + (sess.get('len') or 0)
    behind = []
    for key, want in planned.items():
        got = sum(M.subject_secs(store, d).get(key, 0) for d in days if d != today)
        if want - got >= SLIP_MIN and M.find_owner(store, key):
            behind.append({'key': key, 'title': C.subject_title(store, key), 'planned': want, 'done': got, 'short': want - got})
    behind.sort(key=lambda x: -x['short'])
    missed = [x['k'] for x in per_day if x['k'] != today and not x['off'] and x['target'] and x['secs'] < 60]
    late = [{'key': x['key'], 'title': x['title'], 'due': x['due'], 'finish': x['finish'], 'tight': x['tight']}
            for x in status or [] if x.get('late') or x.get('tight')]
    reviews_due = len(M.due_reviews(store, today))
    cards_due = len(M.due_cards(store, today))
    # coming next week
    nxt = week_of(M.add_days(week_of(today)[0], 7))
    plan_next: dict[str, float] = {}
    sessions_next = 0
    for d in upcoming or []:
        if d['k'] in nxt:
            for sess in d['sessions']:
                name = '🔁 Review & flashcards' if sess.get('rev') else C.subject_title(store, sess['s']) if sess.get('s') else '📖 Self study'
                plan_next[name] = plan_next.get(name, 0) + sess['len']
                sessions_next += 1
    dates = []
    for x in (store.get('py') or {}).get('ddays') or []:
        if isinstance(x, dict) and x.get('d') in nxt:
            dates.append({'k': x['d'], 'title': x.get('t') or 'D-day'})
    if on:
        for o in M.owners(store):
            due = C.sub_of(store, cfg, o).get('due')
            if due in nxt:
                dates.append({'k': due, 'title': f"Deadline: {o['title']}"})
    rev_next = sum(1 for v in store['videos'] for key, r in (v.get('rev') or {}).items()
                   if r and (v.get('done') or {}).get(key) and today < (r.get('due') or '') <= nxt[-1])
    cards_next = sum(1 for x in store.get('cards') or [] if isinstance(x, dict) and today < (x.get('due') or '') <= nxt[-1])
    best = max(per_day, key=lambda x: x['secs']) if per_day else None
    return {
        'from': days[0], 'to': week_of(today)[-1], 'days': per_day, 'total': total, 'last_total': studied(store, last),
        'chapters': sum(x['chapters'] for x in per_day), 'days_studied': sum(1 for x in per_day if x['secs'] >= 60),
        'best': best if best and best['secs'] >= 60 else None, 'streak': M.streak(store, today), 'subjects': subjects,
        'behind': behind, 'missed': missed, 'late': late, 'reviews_due': reviews_due, 'cards_due': cards_due,
        'next': {'from': nxt[0], 'to': nxt[-1], 'subjects': sorted(({'title': n, 'secs': s} for n, s in plan_next.items()), key=lambda x: -x['secs']),
                 'total': sum(plan_next.values()), 'sessions': sessions_next, 'dates': sorted(dates, key=lambda x: x['k']),
                 'reviews': rev_next, 'cards': cards_next},
    }
