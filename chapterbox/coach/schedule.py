"""Your week as the planner sees it: the coach settings (the website's keys), your study hours, sleep, commitments
and meals, the free stretches between them, and where in a day to start."""
from __future__ import annotations

import bisect
import copy
import math

from .. import model as M


PRIO = {1: 1.0, 2: 2.0, 3: 3.5}
PNAME = {1: 'Low', 2: 'Normal', 3: 'High'}
PACES = [1.0, 1.25, 1.5, 1.75, 2.0, 2.5]
ENERGY = {'low': {'i': '🪫', 'n': 'Low', 'f': 0.7, 't': 'a lighter day: about 70% of the plan, easier subjects first'},
          'med': {'i': '🔋', 'n': 'Normal', 'f': 1.0, 't': 'your normal plan'},
          'high': {'i': '⚡', 'n': 'High', 'f': 1.2, 't': 'a bigger day: about 120% of the plan, hardest subjects first'}}
MEALS = [{'t': 'Breakfast', 'a': 480, 'b': 510, 'on': False}, {'t': 'Lunch', 'a': 780, 'b': 840, 'on': True}, {'t': 'Dinner', 'a': 1230, 'b': 1290, 'on': True}]


def num(v, lo, hi, d):
    try:
        if v is None or v == '':
            return d
        return max(lo, min(hi, int(round(float(v)))))
    except (TypeError, ValueError):
        return d


# ---------------- settings (the same keys the website uses, so a backup carries them both ways) ----------------
def cfg_of(store: dict, c: dict | None = None) -> dict:
    c = c if c is not None else (store['settings'].get('coach') or {})
    days = c.get('days')
    days = [num(x, 0, 960, 0) for x in days] if isinstance(days, list) and len(days) == 7 else [120, 180, 180, 180, 180, 180, 240]
    return {'on': bool(c.get('on')), 'days': days, 'pref': None if c.get('pref') in (None, '') else num(c.get('pref'), 0, 1439, None),
            'block': num(c.get('block'), 15, 120, 50), 'brk': num(c.get('brk'), 0, 30, 10), 'longBrk': num(c.get('longBrk'), 0, 90, 30),
            'longEvery': num(c.get('longEvery'), 0, 8, 3), 'hardFirst': c.get('hardFirst') is not False, 'review': num(c.get('review'), 0, 60, 15),
            'whole': num(c.get('whole'), 30, 240, 90), 'subjects': c.get('subjects') if isinstance(c.get('subjects'), dict) else {},
            'ml': c.get('ml') if isinstance(c.get('ml'), dict) else {},
            # 📖 daily self-study time: minutes, on which days, and first thing or after your lectures
            'self': num(c.get('selfMin'), 0, 240, 0),
            'selfDays': sorted({int(d) for d in c['selfDays'] if str(d).isdigit() and 0 <= int(d) <= 6}) if isinstance(c.get('selfDays'), list) and c['selfDays'] else [0, 1, 2, 3, 4, 5, 6],
            'selfWhen': 'first' if c.get('selfWhen') == 'first' else 'last'}


def coach_on(store: dict) -> bool:
    return bool((store['settings'].get('coach') or {}).get('on'))


def _pace(x):
    try:
        x = float(x)
    except (TypeError, ValueError):
        return None
    return x if x in PACES else None


def sub_of(store: dict, cfg: dict, o: dict) -> dict:
    s = cfg['subjects'].get(M.owner_key(o)) or {}
    old = _pace((o.get('plan') or {}).get('pace'))   # a course plan made on the website
    site = _pace(store['settings'].get('pace'))
    if M.is_self(o):     # your own material: the time you wrote for each topic already is study time
        pace = _pace(s.get('pace')) or 1.0
    else:
        pace = _pace(s.get('pace')) or (old if old and old > 1 else None) or (site if site and site > 1 else 1.5)
    days = s.get('days')
    return {'on': s.get('on') is not False, 'prio': int(s['prio']) if str(s.get('prio')) in ('1', '2', '3') else 2,
            'due': s['due'] if isinstance(s.get('due'), str) and len(s['due']) == 10 else '',
            'cap': num(s.get('cap'), 0, 600, 0), 'pace': pace, 'prac': num(s.get('prac'), 0, 240, 0),
            'days': [int(d) for d in days if 0 <= int(d) <= 6] if isinstance(days, list) and days else [0, 1, 2, 3, 4, 5, 6],
            'order': s.get('order') if s.get('order') in ('course', 'smart', 'easy') else 'course'}


def cal(store: dict) -> dict:
    c = {'from': 360, 'to': 1320, 'buf': 10, 'rules': [], 'meals': copy.deepcopy(MEALS)}
    c.update(store['settings'].get('cal') or {})
    return c


def target_min(store: dict, cfg: dict, k: str) -> int:
    if (store['settings'].get('offDays') or {}).get(k):
        return 0
    ov = (store['settings'].get('dayEdit') or {}).get(k) or {}
    return int(ov['max']) if ov.get('max') else cfg['days'][M.dow(k)]


# ---------------- free time ----------------
def day_hours(store: dict, k: str) -> tuple[int, int]:
    """When study can happen on a date: from your sleep schedule if you set one (else your study hours), unless you changed that day.
    An end earlier than the start means past midnight."""
    c, ov = cal(store), (store['settings'].get('dayEdit') or {}).get(k) or {}
    w = M.awake_window(store, M.dow(k))
    frm, to = (w[0], w[1] - 1440 if w[1] >= 1440 else w[1]) if w else (c['from'], c['to'])
    return (ov['from'] if ov.get('from') is not None else frm, ov['to'] if ov.get('to') is not None else to)


def busy_on(store: dict, k: str) -> list[dict]:
    """Everything that blocks study on a date: weekly commitments, meals, and what you added for that day."""
    c, d, out = cal(store), M.dow(k), []
    frm, to = day_hours(store, k)
    for r in c.get('rules') or []:
        if d in (r.get('d') or []):
            out.append({'a': r['a'], 'b': r['b'], 't': r.get('t') or 'Busy'})
    for m in c.get('meals') or []:
        if m.get('on') and m['b'] > m['a']:
            out.append({'a': m['a'], 'b': m['b'], 't': m['t'], 'meal': True})
    if to < frm:   # study hours past midnight: the next morning's commitments count too, 1440 minutes later
        d2 = M.dow(M.add_days(k, 1))
        for r in c.get('rules') or []:
            if d2 in (r.get('d') or []) and r['a'] < to:
                out.append({'a': r['a'] + 1440, 'b': r['b'] + 1440, 't': r.get('t') or 'Busy'})
    ov = (store['settings'].get('dayEdit') or {}).get(k) or {}

    def tonight(a, b):
        """Something you added for this date, on the day's own clock: an end before the start runs past midnight, and when
        study runs past midnight, something in the small hours (before the day's end) is that night, 1440 minutes later."""
        if b <= a:
            b += 1440
        if to < frm and a < to:
            a, b = a + 1440, b + 1440
        return a, b
    for b in ov.get('busy') or []:
        a, z = tonight(b['a'], b['b'])
        out.append({'a': a, 'b': z, 't': b.get('t') or 'Busy', 'mine': True})
    for b in ov.get('activities') or []:
        a, z = tonight(b['a'], b['b'])
        out.append({'a': a, 'b': z, 't': b.get('t') or b.get('name') or b.get('type') or 'Activity', 'mine': True})
    return sorted(out, key=lambda e: e['a'])


def free_slots(store: dict, k: str, from_min: int = 0) -> list[list[int]]:
    c = cal(store)
    frm, to = day_hours(store, k)
    if to == frm:                       # no study hours that day (not 24 of them)
        return []
    end = to if to > frm else to + 1440
    busy = sorted(([e['a'], e['b']] if e.get('meal') else [e['a'] - c.get('buf', 10), e['b'] + c.get('buf', 10)]) for e in busy_on(store, k))
    t, out = max(frm, from_min or 0), []
    for a, b in busy:
        if a >= end:
            break
        if a > t:
            out.append([t, a])
        t = max(t, b)
    if t < end:
        out.append([t, end])
    return [[math.ceil(a), math.floor(b)] for a, b in out if b - a >= 1]


def usable(slots, cfg) -> float:
    """Free seconds once the breaks between sessions are taken out."""
    u = 0
    for a, b in slots:
        n = b - a
        if n >= 10:
            u += max(0, n - cfg['brk'] * (n // (cfg['block'] + cfg['brk'])))
    return u * 60


def fit_cap(day: dict, L: float, cfg: dict) -> float:
    """How much of a day a subject can really use when its parts are about L minutes (short gaps don't fit long parts)."""
    if day['off'] or not day['slots']:
        return 0
    m = sum(math.floor((b - a + cfg['brk']) / (L + cfg['brk'])) * L for a, b in day['slots'])
    return min(day['target'], day['usable'], m * 60)


def best_start(slots: list, pref: int, need_min: float, weights: list | None) -> int:
    """With the ML 'best times' model: start where the next `need_min` free minutes are most likely to really happen.
    Each candidate start (every slot's start and every quarter hour) is scored by the average chance over the free minutes
    from there on, added up from running totals (the same result as counting minute by minute, much faster)."""
    if not weights or not slots:
        return pref
    mins = [t for a, b in sorted(slots) for t in range(a, b)]             # every free minute, in order
    if not mins:
        return pref
    run = [0.0]
    for t in mins:
        run.append(run[-1] + weights[(t // 60) % 24])
    need = max(1, math.ceil(need_min))
    best, best_score = pref, -1.0
    cands = sorted({a for a, _ in slots} | {t for a, b in slots for t in range(a - a % 15 + 15, b, 15)})
    for s in cands:
        i = bisect.bisect_left(mins, s)                                     # the first free minute from s on
        got = min(need, len(mins) - i)
        if got <= 0 or got < min(need_min, 30):
            continue
        sc = (run[i + got] - run[i]) / got - (0.0005 * abs(s - pref) / 60)   # ties go to your own start time
        if sc > best_score + 1e-9:
            best, best_score = s, sc
    return best


def day_info(store: dict, cfg: dict, k: str, now_min: int | None = None, energy: float = 1.0, brain=None) -> dict:
    d = M.dow(k)
    if (store['settings'].get('offDays') or {}).get(k):
        return {'k': k, 'dow': d, 'off': 'off', 'target': 0, 'slots': [], 'usable': 0, 'maxSlot': 0, 'pref': 0}
    target = target_min(store, cfg, k) * 60
    if not target:
        return {'k': k, 'dow': d, 'off': 'rest', 'target': 0, 'slots': [], 'usable': 0, 'maxSlot': 0, 'pref': 0}
    if now_min is not None:
        target = max(0, target * energy - M.studied(store['stats'].get(k)))
    slots = free_slots(store, k, (now_min + 1) if now_min is not None else 0)
    ov = (store['settings'].get('dayEdit') or {}).get(k) or {}
    frm, _ = day_hours(store, k)
    pref = ov['pref'] if ov.get('pref') is not None else cfg['pref'] if cfg['pref'] is not None else frm
    if ov.get('pref') is None and brain is not None and brain.use_times(cfg):
        pref = best_start(slots, pref, min(target, usable(slots, cfg)) / 60, brain.time_weights(d))
    pref = max(pref, (now_min + 1) if now_min is not None else 0)
    return {'k': k, 'dow': d, 'off': None, 'target': target, 'slots': slots, 'usable': usable(slots, cfg),
            'maxSlot': max([b - a for a, b in slots] or [0]), 'pref': pref}
