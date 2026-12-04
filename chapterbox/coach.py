"""🧭 The study coach: one planner for every course, built around your real day.

How it plans:
* a day never gets more than the free time between your commitments and meals, so missed work can't pile up
* deadlines first: each deadline subject gets what it MUST do today, then (earliest deadline first) its steady share;
  a deadline that can't be met any more gets at most 60% of a day, so it doesn't make the others late too
* the rest is shared by priority, and no subject goes past its own daily limit (which includes its practice)
* long videos are cut into equal parts (no scraps), real chapters stay whole, short videos share a session
* free stretches are filled in time order; each goes to the subject owed the biggest part of its share whose next part
  fits; subjects take turns (at most 2 in a row, 4 if a deadline is in danger); the hardest goes first while you're fresh

The ML "brain" (see ml.py) can feed it: your learned pace per subject, predicted chapter difficulty and the time of day
you really study. Without a brain it uses your settings and the title rules.
"""
from __future__ import annotations

import copy
import hashlib
import json
import math

from . import model as M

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
            'ml': c.get('ml') if isinstance(c.get('ml'), dict) else {}}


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
    for b in ov.get('busy') or []:
        out.append({'a': b['a'], 'b': b['b'], 't': b.get('t') or 'Busy', 'mine': True})
    for b in ov.get('activities') or []:
        out.append({'a': b['a'], 'b': b['b'], 't': b.get('t') or b.get('name') or b.get('type') or 'Activity', 'mine': True})
    return sorted(out, key=lambda e: e['a'])


def free_slots(store: dict, k: str, from_min: int = 0) -> list[list[int]]:
    c = cal(store)
    frm, to = day_hours(store, k)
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
    """With the ML 'best times' model: start where the next `need_min` free minutes are most likely to really happen."""
    if not weights or not slots:
        return pref
    best, best_score = pref, -1.0
    cands = sorted({a for a, _ in slots} | {t for a, b in slots for t in range(a - a % 15 + 15, b, 15)})
    for s in cands:
        tot, got = 0.0, 0
        for a, b in slots:
            if b <= s:
                continue
            for t in range(max(a, s), b):
                tot += weights[(t // 60) % 24]
                got += 1
                if got >= need_min:
                    break
            if got >= need_min:
                break
        if got < min(need_min, 30):
            continue
        sc = tot / got - (0.0005 * abs(s - pref) / 60)   # ties go to your own start time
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


# ---------------- the work left in a subject, as parts the timetable can place ----------------
def make_diff(store: dict, brain=None):
    cache: dict[str, dict] = {}

    def diff(v, c):
        if brain is not None:
            return brain.difficulty(store, v, c)
        o = M.owner_of(store, v)
        k = M.owner_key(o)
        if k not in cache:
            cache[k] = M.rule_difficulty(store, o)
        return cache[k].get(v['id'] + ':' + c['key'], 2.5)
    return diff


def split_unit(u: dict, parts: int) -> list[dict]:
    out = []
    for i in range(parts):
        a = u['from'] + round(u['vlen'] * i / parts)
        b = u['from'] + u['vlen'] if i == parts - 1 else u['from'] + round(u['vlen'] * (i + 1) / parts)
        out.append(dict(u, **{'from': a, 'vlen': b - a, 'len': max(60, round((b - a) * u['pace'])), 'atomic': False, 'cut': True, 'fail': 0}))
    return out


def units_for(store, o, sub, cfg, reserved=None, brain=None, diff=None) -> list[dict]:
    diff = diff or make_diff(store, brain)
    block_s = cfg['block'] * 60
    whole_s = max(cfg['whole'], cfg['block']) * 60
    cap_v = max(600, sub['cap'] * 60 - sub['prac'] * 60) if sub['cap'] else 0
    part_s = cap_v / math.ceil(cap_v / block_s) if cap_v else block_s   # parts that divide a daily limit evenly
    key, out = M.owner_key(o), []
    items = M.order_items(store, o, M.remaining_items(store, o), sub['order'], diff)
    for x in items:
        frm, length = x['from'], x['len']
        r = reserved.get(x['v']['id'] + ':' + x['c']['key']) if reserved else None
        if r is not None:
            end = frm + length
            if r >= end - 20:
                continue
            if r > frm:
                length, frm = end - r, r
        full = M.chapter_len(x['v'], x['c']) or 0
        d = diff(x['v'], x['c'])
        pace = brain.pace(key, sub['pace'], d) if brain is not None and brain.use_pace(cfg) else sub['pace']
        u = {'key': key, 'v': x['v'], 'c': x['c'], 'li': x['li'], 'from': frm, 'vlen': length, 'len': max(60, round(length * pace)),
             'pace': pace, 'atomic': x['atomic'], 'est': x['est'], 'cut': frm > 0.5 or (bool(full) and frm + length < full - 5), 'd': d, 'fail': 0}
        split = not u['est'] and (u['len'] > whole_s if u['atomic'] else u['len'] > part_s * 1.25)
        out += split_unit(u, math.ceil(u['len'] / part_s)) if split else [u]
    return out


def rev_map(store: dict, cfg: dict, today: str) -> dict:
    """Spaced reviews and flashcards due on each date (what is known today), capped by your review time."""
    m: dict[str, float] = {}
    if not cfg['review']:
        return m
    if store['settings'].get('revise') is not False:
        for v in store['videos']:
            for key, r in (v.get('rev') or {}).items():
                if not r or not r.get('due') or not (v.get('done') or {}).get(key):
                    continue
                c = M.find_chapter(store, v, key)
                k = today if r['due'] < today else r['due']
                m[k] = m.get(k, 0) + max(120, ((c or {}).get('len') or 600) / 2)
    ids = {v['id'] for v in store['videos']}
    for x in store.get('cards') or []:
        if isinstance(x, dict) and x.get('due') and x.get('v') in ids:
            k = today if x['due'] < today else x['due']
            m[k] = m.get(k, 0) + 12
    return {k: min(cfg['review'] * 60, max(300, round(s / 300) * 300)) for k, s in m.items()}


# ---------------- one day on the clock ----------------
def fill_day(di, el, cfg, start, room, opt) -> dict:
    block_s, brk, lb, every = cfg['block'] * 60, cfg['brk'], max(cfg['brk'], cfg['longBrk']), cfg['longEvery']
    up5 = lambda m: int(math.ceil(m / 5) * 5)
    st = {s['key']: {'i': 0, 'credit': s['credit'], 'used': 0, 'prac': False, 'must': s.get('must', 0), 'share': max(900, s.get('share', 0))} for s in el}
    lim = lambda s: s['sub']['cap'] * 66 if s['sub']['cap'] else math.inf
    prac_of = lambda s: s['sub']['prac'] * 60 if s['sub']['prac'] and not (opt.get('pracDone') and s['key'] in opt['pracDone']) else 0
    lim_v = lambda s: lim(s) - (0 if st[s['key']]['prac'] else prac_of(s))
    direction = -1 if opt.get('lv') == 'low' else 1 if (opt.get('lv') == 'high' or cfg['hardFirst']) else 0
    slots = [[max(a, start), b] for a, b in di['slots'] if b - max(a, start) >= 10]
    out = []
    state = {'budget': room + 300, 'last': None, 'run': 0, 'end': None, 'streak': 0, 'need': 0, 'rev': opt.get('rev') or 0, 'pend': None}

    def put(t, length, x):
        m = math.ceil(length / 60)
        out.append(dict(x, a=t, b=t + m, len=length))
        state['end'] = t + m
        state['streak'] += 1
        state['need'] = lb if every > 0 and state['streak'] % every == 0 else brk
        state['budget'] -= length
        return up5(state['end'] + state['need'])

    for a, b in slots:
        t = a
        if state['end'] is not None:
            if a - state['end'] >= lb:
                state['streak'] = 0
            t = max(a, state['end'] + state['need'])
        t = up5(t)
        for _ in range(80):
            gap = (b - t) * 60
            if gap < 600 or state['budget'] < 600:
                break
            if state['rev'] and state['rev'] <= gap:
                t = put(t, state['rev'], {'rev': True, 's': None, 'units': []})
                state['rev'] = 0
                continue
            p = state['pend']
            if p is not None:
                plen = min(p['sub']['prac'] * 60, state['budget'], lim(p) - st[p['key']]['used'])
                if plen < 600:
                    state['pend'] = None
                elif plen <= gap:
                    x = st[p['key']]
                    t = put(t, plen, {'prac': True, 's': p, 'units': []})
                    x['prac'] = True
                    x['used'] += plen
                    state['last'] = p
                    state['pend'] = None
                    continue
            cands = []
            for s in el:
                x = st[s['key']]
                u = s['q'][x['i']] if x['i'] < len(s['q']) else None
                if not u or u['len'] > gap or u['len'] > state['budget'] or (x['used'] and x['used'] + u['len'] > lim_v(s)):
                    continue
                cands.append(s)
            if not cands:
                break
            pool = [s for s in cands if st[s['key']]['credit'] >= s['q'][st[s['key']]['i']]['len'] * 0.5] or cands
            last = state['last']
            if last is not None and state['run'] >= (4 if last.get('crit') else 2) and any(s is not last for s in cands):
                pool = [s for s in pool if s is not last] or [s for s in cands if s is not last]
            early = len([x for x in out if not x.get('rev')]) < 2

            def score(s):
                x = st[s['key']]
                return ((1000 if x['must'] > 60 else 0) + (150 if s.get('crit') else 0) + 100 * max(-1, min(3, x['credit'] / x['share']))
                        + PRIO[s['sub']['prio']] * 5 + ((direction * (s['q'][x['i']]['d'] - 2.5) * 25) if (early and direction) else 0)
                        - ((10 if s.get('crit') else 40) if s is last else 0))
            s = max(pool, key=score)
            x = st[s['key']]
            units = [s['q'][x['i']]]
            length = units[0]['len']
            x['i'] += 1
            while x['i'] < len(s['q']):
                n = s['q'][x['i']]
                if n['len'] < block_s * 0.8 and length + n['len'] <= min(gap, block_s * 1.15, state['budget']) and x['used'] + length + n['len'] <= lim_v(s):
                    units.append(n); length += n['len']; x['i'] += 1
                else:
                    break
            t = put(t, length, {'s': s, 'units': units})
            x['credit'] -= length
            x['used'] += length
            x['must'] -= length
            state['run'] = state['run'] + 1 if s is state['last'] else 1
            state['last'] = s
            if prac_of(s) and not x['prac']:
                state['pend'] = s
    return {'sessions': out, 'st': st, 'placed': sum(x['len'] for x in out)}


def plan_day(di, el, cfg, room, opt) -> dict:
    """Start at your start time; only when the day's work doesn't fit after it, start a little earlier (never more than needed)."""
    best = fill_day(di, el, cfg, di['pref'], room, opt)
    first = di['slots'][0][0] if di['slots'] else di['pref']
    extra = opt.get('rev') or 0
    if room + extra - best['placed'] >= 900 and first < di['pref']:
        s = di['pref'] - 15
        while s > first - 15:
            r = fill_day(di, el, cfg, max(s, first), room, opt)
            if r['placed'] >= best['placed'] + 600:
                best = r
            if room + extra - best['placed'] < 900:
                break
            s -= 15
    return best


# ---------------- the planner: day by day, from what is really left ----------------
def simulate(store: dict, cfg: dict, start: str, days: int = 366, now_min: int | None = None, energy: float = 1.0, lv: str | None = None,
             review: float | None = None, prac_done: set | None = None, reserved: dict | None = None, brain=None) -> dict:
    diff = make_diff(store, brain)
    block_s = cfg['block'] * 60
    subs = []
    for o in M.owners(store):
        sub = sub_of(store, cfg, o)
        if not sub['on']:
            continue
        q = units_for(store, o, sub, cfg, reserved, brain, diff)
        lens = sorted(u['len'] / 60 for u in q[:15])
        tot = sum(u['len'] for u in q)
        subs.append({'o': o, 'key': M.owner_key(o), 'sub': sub, 'q': q, 'rem': tot, 'total': tot, 'vtotal': sum(u['vlen'] for u in q),
                     'L': max(5, lens[len(lens) // 2] if lens else cfg['block']), 'credit': 0, 'finish': None, 'studyDays': 0})
    live = [s for s in subs if s['q']]
    rv = rev_map(store, cfg, start)
    infos: dict[int, dict] = {}

    def info(i):
        if i not in infos:
            infos[i] = day_info(store, cfg, M.add_days(start, i), now_min if i == 0 else None, energy if i == 0 else 1.0, brain)
        return infos[i]
    lim = lambda s: s['sub']['cap'] * 60 if s['sub']['cap'] else math.inf
    lim_vid = lambda s: max(600, s['sub']['cap'] * 60 - s['sub']['prac'] * 60) if s['sub']['cap'] else math.inf
    day_cap = lambda d: 0 if d['off'] else max(0, min(d['target'], d['usable']) - rv.get(d['k'], 0))
    sub_cap = lambda s, d: min(lim_vid(s), day_cap(d), fit_cap(d, s['L'], cfg)) if d['dow'] in s['sub']['days'] else 0
    for s in live:   # study time each deadline subject can still get before its deadline (looking ahead even when planning one day)
        if not s['sub']['due'] or s['sub']['due'] < start:
            continue
        n = min(400, M.day_diff(start, s['sub']['due']) + 1)
        a = [sub_cap(s, info(i)) for i in range(n)]
        for i in range(len(a) - 2, -1, -1):
            a[i] += a[i + 1]
        s['ahead'] = a

    def roomy(s, i):
        m = 0
        for j in range(i, i + 14):
            d = info(j)
            if d['dow'] in s['sub']['days'] and day_cap(d) >= 600:
                m = max(m, min(d['maxSlot'] * 60, day_cap(d), s['sub']['cap'] * 66 if s['sub']['cap'] else math.inf))
        return m
    out = []
    i = 0
    while i < days and any(s['q'] for s in live):
        di = info(i)
        day = {'k': di['k'], 'off': di['off'], 'target': di['target'], 'free': di['usable'], 'sessions': [], 'room': 0, 'alloc': {}}
        out.append(day)
        i0, i = i, i + 1
        if di['off'] or not di['slots']:
            continue
        rev_len = review if (i0 == 0 and review is not None) else rv.get(di['k'], 0)
        room0 = min(di['target'], di['usable'])
        rev_s = rev_len if (rev_len and room0 >= rev_len + 900) else 0
        room0 -= rev_s
        if room0 < 600 and not rev_s:
            continue
        el = [s for s in live if s['q'] and di['dow'] in s['sub']['days']] if room0 >= 600 else []
        for s in el:   # a part too long for every free stretch of the next two weeks is cut into parts that fit
            u, fit = s['q'][0], roomy(s, i0)
            if u and fit >= 600 and u['len'] > fit + 120:
                s['q'][0:1] = split_unit(u, math.ceil(u['len'] / max(600, min(block_s, fit))))
        # 1. deadlines: what must happen today, then earliest deadline first at its steady pace
        alloc = {s['key']: 0.0 for s in el}
        free = room0
        for s in el:
            s['crit'] = s['lost'] = False
            s['must'] = 0
        dues = sorted([s for s in el if s['sub']['due']], key=lambda s: s['sub']['due'])
        top_of, rho_of = {}, {}
        for s in dues:
            mine = min(sub_cap(s, di), room0, s['rem'])
            past = s['sub']['due'] < di['k']
            ahead = 0 if past else (s['ahead'][i0] if s.get('ahead') and i0 < len(s['ahead']) else 0)
            rho = s['rem'] / (ahead * 0.9) if ahead > 0 else 2
            s['crit'], s['lost'] = rho >= 0.85, rho >= 1
            top_of[s['key']] = min(mine, room0 * 0.6) if s['lost'] else mine
            rho_of[s['key']] = rho
            later = 0 if (past or not s.get('ahead')) else (s['ahead'][i0 + 1] if i0 + 1 < len(s['ahead']) else 0) * 0.85
            must = max(0, min(top_of[s['key']], s['rem'] - later))
            q = min(must, free)
            alloc[s['key']] = q
            free -= q
            s['must'] = q
        for s in dues:
            want = top_of[s['key']] if s['lost'] else min(top_of[s['key']], math.ceil(rho_of[s['key']] * min(sub_cap(s, di), room0) * 1.1))
            x = max(0, min(want - alloc[s['key']], free))
            alloc[s['key']] += x
            free -= x
        for s in dues:
            if s['crit'] and free > 0:
                x = max(0, min(top_of[s['key']] - alloc[s['key']], free))
                alloc[s['key']] += x
                free -= x
        # 2. what is left is shared by priority, never past a daily limit
        pool = [s for s in el if lim(s) - alloc[s['key']] > 30 and s['rem'] - alloc[s['key']] > 30]
        for _ in range(8):
            if free <= 60 or not pool:
                break
            W = sum(PRIO[s['sub']['prio']] for s in pool)
            used = 0
            for s in pool:
                give = min(free * PRIO[s['sub']['prio']] / W, lim(s) - alloc[s['key']], s['rem'] - alloc[s['key']])
                alloc[s['key']] += give
                used += give
            free -= used
            if used < 1:
                break
            pool = [s for s in pool if lim(s) - alloc[s['key']] > 30 and s['rem'] - alloc[s['key']] > 30]
        # 3. shares become owed time (saved up, so small subjects still come up every few days)
        for s in el:
            a = alloc[s['key']]
            s['share'] = a
            s['credit'] = max(-2 * block_s, min(s['credit'] + a, max(1.5 * a, (s['q'][0]['len'] if s['q'] else 0) + a, 1800)))
        # 4. on the clock
        r = plan_day(di, el, cfg, room0, {'rev': rev_s, 'lv': lv if i0 == 0 else None, 'pracDone': prac_done if i0 == 0 else None})
        day['sessions'], day['room'], day['alloc'] = r['sessions'], room0, {k: round(v) for k, v in alloc.items()}
        for s in el:
            x = r['st'][s['key']]
            if x['i']:
                took = s['q'][:x['i']]
                del s['q'][:x['i']]
                s['rem'] -= sum(u['len'] for u in took)
            s['credit'] = x['credit']
            if x['used']:
                s['studyDays'] += 1
            if not s['q'] and not s['finish']:
                s['finish'] = di['k']
    return {'start': start, 'days': out, 'subs': subs}


# ---------------- today (kept steady) and the days after it ----------------
def pack(s: dict, sid: str) -> dict:
    return {'id': sid, 'a': s['a'], 'b': s['b'], 's': s['s']['key'] if s.get('s') else None, 'prac': bool(s.get('prac')), 'rev': bool(s.get('rev')),
            'len': s['len'], 'units': [{'vid': u['v']['id'], 'key': u['c']['key'], 'from': round(u['from']), 'to': round(u['from'] + u['vlen']),
                                        'vlen': round(u['vlen']), 'len': u['len'], 'cut': bool(u['cut']), 'est': bool(u['est'])} for u in s.get('units') or []]}


def unit_done(store: dict, u: dict) -> bool:
    v = M.find_video(store, u['vid'])
    if not v:
        return True
    if (v.get('done') or {}).get(u['key']):
        return True
    c = M.find_chapter(store, v, u['key'])
    if not c:
        return True
    return bool(u.get('cut')) and M.reach_of(v, c) >= u['to'] - 5


def session_done(store: dict, s: dict, today: dict | None) -> bool:
    if s.get('prac') or s.get('rev'):
        return bool(((today or {}).get('marks') or {}).get(s['id']))
    return bool(s['units']) and all(unit_done(store, u) for u in s['units'])


def energy_today(store: dict, k: str) -> str:
    e = (store.get('py') or {}).get('energy') or {}
    return e.get('l') if e.get('d') == k and e.get('l') in ENERGY else 'med'


def day_sig(store: dict, k: str) -> str:
    c = cal(store)
    raw = json.dumps([store['settings'].get('coach'), energy_today(store, k), bool((store['settings'].get('offDays') or {}).get(k)),
                      (store['settings'].get('dayEdit') or {}).get(k), c.get('from'), c.get('to'), c.get('rules'), c.get('meals'), c.get('buf'),
                      store['settings'].get('sleep')],
                     sort_keys=True, default=str)
    return hashlib.sha1(raw.encode()).hexdigest()[:12]


def today_plan(store: dict, clock=None, brain=None, force: bool = False) -> dict:
    """Today's plan, made once and then kept steady; it changes only when your settings or the day change (or you re-plan)."""
    k, now = M.study_clock(store, clock)
    py = store.setdefault('py', {})
    t = py.get('today')
    sig = day_sig(store, k)
    if force or not t or t.get('date') != k or t.get('sig') != sig:
        prev = t if t and t.get('date') == k else None
        keep = [s for s in (prev or {}).get('sessions', []) if session_done(store, s, prev)]
        past = [s for s in keep if s['b'] <= now + 1]
        early = list((prev or {}).get('early') or []) + [s for s in keep if s['b'] > now + 1]   # done ahead of time: that time is free again
        cfg = cfg_of(store)
        lv = energy_today(store, k)
        r = simulate(store, cfg, k, days=1, now_min=now, energy=ENERGY[lv]['f'], lv=lv,
                     review=0 if any(s.get('rev') for s in keep + early) else rev_map(store, cfg, k).get(k, 0),
                     prac_done={s['s'] for s in keep + early if s.get('prac')}, brain=brain)
        tag = hashlib.sha1(f'{k}{now}{len(keep)}{force}'.encode()).hexdigest()[:6]
        fresh = [pack(s, f'{tag}-{i}') for i, s in enumerate(r['days'][0]['sessions'] if r['days'] else [])]
        t = {'date': k, 'sig': sig, 'made': now, 'lv': lv, 'sessions': sorted(past + fresh, key=lambda s: s['a']), 'early': early,
             'marks': (prev or {}).get('marks') or {}}
        py['today'] = t
        plans = py.setdefault('plans', {})
        plan_secs = sum(s['len'] for s in t['sessions'] + early)
        old = plans.get(k) or {}
        plans[k] = {'plan': max(plan_secs, old.get('plan', 0)) if force else plan_secs, 'target': target_min(store, cfg, k) * 60,
                    'sessions': [{'id': s['id'], 'a': s['a'], 'b': s['b'], 's': s['s'], 'len': s['len'], 'rev': s['rev'], 'prac': s['prac']} for s in t['sessions']]}
        for d in list(plans):
            if d < M.add_days(k, -120):
                del plans[d]
    return t


def future(store: dict, clock=None, brain=None, today: dict | None = None) -> dict:
    """The days after today, planned from everything today's plan doesn't already hold."""
    t = today or today_plan(store, clock, brain)
    reserved = {}
    for s in t['sessions']:
        if not session_done(store, s, t):
            for u in s['units']:
                key = u['vid'] + ':' + str(u['key'])
                reserved[key] = max(reserved.get(key, 0), u['to'])
    return simulate(store, cfg_of(store), M.add_days(t['date'], 1), reserved=reserved, brain=brain)


def plan_days(store: dict, n: int, clock=None, brain=None) -> list[dict]:
    """Today plus the next days, every session packed and with its clock times."""
    t = today_plan(store, clock, brain)
    return days_from(store, t, future(store, clock, brain, t), n)


def days_from(store: dict, t: dict, f: dict, n: int) -> list[dict]:
    """The same, from today's plan and the future you already have."""
    cfg = cfg_of(store)
    by = {d['k']: d for d in f['days']}
    out = []
    for i in range(n):
        k = M.add_days(t['date'], i)
        d = by.get(k)
        tg = target_min(store, cfg, k) * 60
        off = 'off' if (store['settings'].get('offDays') or {}).get(k) else ('rest' if not tg else None)
        out.append({'k': k, 'today': i == 0, 'off': off, 'target': tg, 'free': d['free'] if d else None,
                    'sessions': t['sessions'] if i == 0 else [pack(s, f'{k}-{j}') for j, s in enumerate(d['sessions'])] if d else []})
    return out


def status(store: dict, t: dict, f: dict) -> list[dict]:
    """Each subject: what's left, when it finishes and whether its deadline holds."""
    k = t['date']
    tl, tv = {}, {}
    for s in t['sessions']:
        if s['s'] and not s.get('prac') and not session_done(store, s, t):     # lecture study left (practice isn't progress)
            tl[s['s']] = tl.get(s['s'], 0) + s['len']
            tv[s['s']] = tv.get(s['s'], 0) + sum(u['vlen'] for u in s['units'] if not unit_done(store, u))
    out = []
    for s in f['subs']:
        left, vleft = s['total'] + tl.get(s['key'], 0), s['vtotal'] + tv.get(s['key'], 0)
        done = left <= 0
        finish = s['finish'] if s['total'] > 0 else (k if tl.get(s['key']) else None)
        due = s['sub']['due']
        late = bool(due) and not done and (due < k or not finish or finish > due)
        tight = bool(due) and not late and not done and bool(finish) and M.day_diff(finish, due) <= 1
        out.append({'o': s['o'], 'key': s['key'], 'title': s['o']['title'], 'sub': s['sub'], 'left': left, 'vleft': vleft,
                    'finish': finish, 'done': done, 'due': due, 'late': late, 'tight': tight})
    return out


# ---------------- words for a session ----------------
def unit_label(store: dict, u: dict) -> str:
    v = M.find_video(store, u['vid'])
    if not v:
        return 'A removed video'
    c = M.find_chapter(store, v, u['key'])
    if not c:
        return v['title']
    o = M.owner_of(store, v)
    return (f'L{M.lecture_num(store, v)} · ' if M.is_course(o) else '') + M.part_title(store, o, v, c) + \
        (f' ({M.fmt(u["from"])}–{M.fmt(u["to"])})' if u.get('cut') else '') + (' · length not known yet' if u.get('est') else '')


def subject_title(store: dict, key: str | None) -> str:
    o = M.find_owner(store, key) if key else None
    return o['title'] if o else 'A removed course'


def session_name(store: dict, s: dict) -> str:
    return '🔁 Review & flashcards' if s.get('rev') else ('✍️ Practice · ' + subject_title(store, s['s'])) if s.get('prac') else subject_title(store, s['s'])


def session_what(store: dict, s: dict) -> str:
    if s.get('rev'):
        return 'Spaced reviews and flashcards that are due'
    if s.get('prac'):
        return "Solve problems from today's lectures, redo examples without looking, or revise your notes"
    return ' + '.join(unit_label(store, u) for u in s['units'])


def session_state(store: dict, s: dict, t: dict, now: int) -> str:
    if session_done(store, s, t):
        return 'done'
    return 'missed' if s['b'] <= now else 'now' if s['a'] <= now else 'next'


# ---------------- what the coach tells you ----------------
def messages(store: dict, t: dict, f: dict, now: int, forecast: dict | None = None) -> list[dict]:
    """Short, useful things to know today, most important first. Each: icon, text (markdown), actions [(label, action)]."""
    cfg, k, out = cfg_of(store), t['date'], []
    py = store.get('py') or {}
    plans = py.get('plans') or {}
    add = lambda icon, text, acts=None, w=0: out.append({'icon': icon, 'text': text, 'acts': acts or [], 'w': w})
    ss = t['sessions']
    pend = [s for s in ss if not session_done(store, s, t)]
    missed = [s for s in pend if s['b'] <= now]
    nxt = next((s for s in pend if s['b'] > now), None)
    st = status(store, t, f)

    def next_line():
        for d in f['days']:
            if d['sessions']:
                s = d['sessions'][0]
                return f" Next: **{M.DAYS[M.dow(d['k'])]} {M.fmt_clock(s['a'])}** · {'Review' if s.get('rev') else subject_title(store, s['s']['key'])}."
        return ''
    sl, win = M.sleep_of(store), M.awake_window(store, M.dow(k))
    if sl and now < win[0] and now < sl['wake'][M.dow(k)]:
        add('😴', f"It's {M.fmt_clock(now)}, way past bedtime. Sleep now: your day starts at **{M.fmt_clock(win[0])}**, and you remember what you study much better after a good night's sleep.", w=101)
    elif sl and now >= win[1] and not (store['settings'].get('offDays') or {}).get(k):
        add('🌙', f"Wind-down time: no more study today. Lights out at **{M.fmt_clock(sl['bed'][M.dow(k)])}**." + next_line(), w=101)
    if (store['settings'].get('offDays') or {}).get(k):
        add('🏖', 'Day off today. Your plan already moved ahead and your streak is safe.' + next_line(), w=100)
    elif not target_min(store, cfg, k):
        add('😌', 'Rest day today.' + next_line(), w=100)
    elif not ss and f['subs'] and all(not s['total'] for s in f['subs']):
        add('🏆', 'Every course in your plan is finished. Amazing work! Add a new course and I will plan it in.', w=100)
    elif not ss:
        met = M.studied(store['stats'].get(k)) >= target_min(store, cfg, k) * 60
        if met or not (sl and now >= win[1]):
            add('🎉' if met else '🌙', ("You already reached today's target. Anything more is a bonus." if met else "Nothing more fits into today's free time.") + next_line(), w=100)
    else:
        if missed:
            add('⚠️', f"You missed **{len(missed)} session{'s' if len(missed) > 1 else ''}** ({M.fmt_dur(sum(s['len'] for s in missed))}). I can fit what still makes sense into the rest of today.", [('↻ Re-plan the rest of today', 'replan')], 95)
        if nxt:
            add('▶' if nxt['a'] <= now else '⏭', f"{'Now' if nxt['a'] <= now else 'Next'}: **{M.fmt_clock(nxt['a'])} – {M.fmt_clock(nxt['b'])}** · {session_name(store, nxt)} · {session_what(store, nxt)[:90]}",
                [('▶ Start', 'go:' + nxt['id'])], 90)
        elif not pend:
            add('🎉', f"Today's plan is done ({M.fmt_dur(sum(s['len'] for s in ss))}). Anything more is a bonus.", w=90)
    fresh = [s for s in f['subs'] if s['total'] and s['key'] not in cfg['subjects']]
    if fresh:
        add('🆕', f"**{fresh[0]['o']['title']}**{' and ' + str(len(fresh) - 1) + ' more' if len(fresh) > 1 else ''} joined your plan with Normal priority and no deadline.", [('⚙ Set it up', 'setup')], 60)
    y = M.add_days(k, -1)
    hy = plans.get(y)
    if hy and hy.get('plan', 0) >= 600:
        did = M.studied(store['stats'].get(y))
        pct = round(did / hy['plan'] * 100)
        if pct >= 100:
            add('💪', f'Yesterday you did your whole plan ({M.fmt_dur(did)}).', w=40)
        elif pct >= 60:
            add('👍', f"Yesterday: {M.fmt_dur(did)} of {M.fmt_dur(hy['plan'])} ({pct}%). The rest is already in the next days.", w=35)
        else:
            add('📉', f"Yesterday: {M.fmt_dur(did)} of {M.fmt_dur(hy['plan'])} ({pct}%). No stress: what you missed moved to the next days, and no day got longer than its target.", w=55)
    fc = (forecast or {}).get('subjects') or {}
    for s in [x for x in st if x['late']][:3]:
        p = fc.get(s['key'], {}).get('p_on_time')
        chance = f" Your real habits give it a **{round(p * 100)}%** chance." if p is not None else ''
        add('⚠️', f"**{s['title']}** won't make its deadline ({M.fmt_day(s['due'])}). " +
            ('The date has passed.' if s['due'] < k else f"At this pace it finishes {M.fmt_day(s['finish'])}." if s['finish'] else "It doesn't finish within a year at this pace.") + chance,
            [('🛠 Fix it', 'fix:' + s['key'])], 80)
    for s in [x for x in st if not x['late'] and x['due'] and not x['done']][:4]:
        p = fc.get(s['key'], {}).get('p_on_time')
        if p is not None and p < 0.6:
            add('🎲', f"**{s['title']}** is on time if you follow the plan, but at your real pace it has only a **{round(p * 100)}%** chance to finish by {M.fmt_day(s['due'])}.", [('🛠 Make it safer', 'fix:' + s['key'])], 70)
        elif s['tight']:
            add('⏳', f"**{s['title']}** finishes {M.fmt_day(s['finish'])}, right before its deadline ({M.fmt_day(s['due'])}). Try not to skip it this week.", w=45)
    P = D = n = 0
    for i in range(1, 8):
        d = M.add_days(k, -i)
        h = plans.get(d)
        if not h or not h.get('plan') or (store['settings'].get('offDays') or {}).get(d):
            continue
        n += 1
        P += h['plan']
        D += min(M.studied(store['stats'].get(d)), h['plan'] * 1.5)
    if n >= 3 and P >= 3 * 3600:
        r = D / P
        if r < 0.6:
            f2 = max(0.4, min(0.9, round(r * 1.25 * 20) / 20))
            add('🎯', f"Reality check: in the last {n} days you did **{round(r * 100)}%** of the plan (about {M.fmt_dur(D / n)} a day, {M.fmt_dur(P / n)} planned). A plan you can follow beats a perfect one.",
                [(f'Set my targets to {round(f2 * 100)}%', f'scale:{f2}')], 70)
        elif r >= 0.95 and n >= 5:
            add('🚀', f'You did {round(r * 100)}% of your plan in the last {n} days. Ready for a little more?', [('+15 min a day', 'more:15')], 30)
    if len(plans) >= 5:
        for s in [x for x in st if not x['done']]:
            gap = 0
            for i in range(1, 15):
                sd = store['stats'].get(M.add_days(k, -i)) or {}
                if (sd.get('o') or {}).get(s['key'], 0) + (sd.get('p') or {}).get(s['key'], 0) >= 120:
                    break
                gap = i
            if gap >= 5:
                inside = next((x for x in pend if x['s'] == s['key']), None)
                add('💤', f"You haven't studied **{s['title']}** for {'two weeks' if gap >= 14 else str(gap) + ' days'}." + (f" It's in today's plan at {M.fmt_clock(inside['a'])}." if inside else ''),
                    [('▶ Start it', 'go:' + inside['id'])] if inside else [], 50)
                break
    short = [d for d in f['days'][:7] if not d['off'] and d['target'] and d['target'] > d['free'] + 600]
    if short:
        add('🗓', 'On ' + ', '.join(f"**{M.DAYS[M.dow(d['k'])]}** ({M.fmt_dur(d['free'])} free)" for d in short[:3]) + ', your target is more than your free time, so I planned only what fits.', [('⚙ Change targets', 'setup')], 20)
    big = [(d, sum(s['len'] for s in d['sessions'])) for d in f['days'][:7]]
    big = [x for x in big if x[1] >= 7 * 3600]
    if big:
        add('🔥', f"{M.DAYS[M.dow(big[0][0]['k'])]} has **{M.fmt_dur(big[0][1])}** of study. Very long days are hard to keep up.", [('⚙ Change targets', 'setup')], 25)
    if all(x > 0 for x in cfg['days']):
        add('🌿', 'No rest day in your week. One lighter day a week helps you keep going for longer.', [('⚙ Change targets', 'setup')], 8)
    rv = len(M.due_reviews(store, k))
    if rv:
        rs = next((s for s in ss if s.get('rev') and not session_done(store, s, t)), None)
        add('🔁', f"{rv} review{'s' if rv > 1 else ''} due today." + (f" They're your warm-up at {M.fmt_clock(rs['a'])}." if rs else ''), [('Open reviews', 'reviews')], 32)
    sk = M.streak(store, k)
    if sk >= 3:
        add('🔥', f'{sk}-day streak. Even one session today keeps it alive.', w=15)
    if st and not any(s['due'] for s in st):
        add('💡', 'Tip: give your subjects deadlines. Then I can warn you early when one falls behind, and give it more time by myself.', [('⚙ Add deadlines', 'setup')], 6)
    return sorted(out, key=lambda m: -m['w'])


# ---------------- 🛠 a subject that is behind: real options, each worked out ----------------
def fix_options(store: dict, key: str, clock=None, brain=None) -> dict:
    base = copy.deepcopy(store['settings'].get('coach') or {})
    o = M.find_owner(store, key)
    if not o:
        return {'finish': None, 'due': None, 'options': []}
    sub0 = sub_of(store, cfg_of(store, base), o)
    k, now = M.study_clock(store, clock)

    def finish_with(co):
        r = simulate(store, cfg_of(store, co), k, now_min=now, brain=brain)
        s = next((x for x in r['subs'] if x['key'] == key), None)
        late = [x['key'] for x in r['subs'] if x['sub']['due'] and x['total'] and (not x['finish'] or x['finish'] > x['sub']['due'])]
        return (s['finish'] if s else None), late

    def with_sub(patch):
        co = copy.deepcopy(base)
        co.setdefault('subjects', {})
        co['subjects'][key] = {**sub0, **(co['subjects'].get(key) or {}), **patch}
        return co
    fin0, late0 = finish_with(base)
    ok = lambda f: bool(f) and f <= sub0['due']
    opts = []
    if sub0['prio'] < 3:
        co = with_sub({'prio': 3})
        f, late = finish_with(co)
        opts.append({'label': 'Make it High priority', 'finish': f, 'ok': ok(f), 'others': [x for x in late if x != key and x not in late0], 'coach': co})
    if len(sub0['days']) < 7:
        co = with_sub({'days': [0, 1, 2, 3, 4, 5, 6]})
        f, late = finish_with(co)
        opts.append({'label': 'Study it every day', 'finish': f, 'ok': ok(f), 'others': [x for x in late if x != key and x not in late0], 'coach': co})
    if sub0['cap']:
        for c in [sub0['cap'] + x for x in (30, 60, 90, 120, 180, 240) if sub0['cap'] + x <= 600]:
            co = with_sub({'cap': c})
            f, late = finish_with(co)
            if ok(f):
                opts.append({'label': f'Raise its daily limit to {M.fmt_min(c)}', 'finish': f, 'ok': True, 'others': [x for x in late if x != key and x not in late0], 'coach': co})
                break
    for add in (15, 30, 45, 60, 90, 120):
        co = copy.deepcopy(base)
        co['days'] = [min(960, x + add) if x else 0 for x in cfg_of(store, base)['days']]
        f, late = finish_with(co)
        if ok(f):
            opts.append({'label': f'Study {M.fmt_min(add)} more on every study day', 'finish': f, 'ok': True, 'others': [x for x in late if x != key and x not in late0], 'coach': co})
            break
    if fin0:
        opts.append({'label': f'Move the deadline to {M.fmt_day(fin0)}', 'finish': fin0, 'ok': True, 'others': [], 'coach': with_sub({'due': fin0})})
    return {'finish': fin0, 'due': sub0['due'], 'options': opts}


# ---------------- the week as a table, and calendar files ----------------
def week_rows(store: dict, days: list[dict]) -> list[dict]:
    rows = []
    for d in days:
        for s in d['sessions']:
            vid = sum(u['vlen'] for u in s['units'])
            rows.append({'Date': d['k'], 'Day': M.DAYS[M.dow(d['k'])], 'Start': M.fmt_clock(s['a']), 'End': M.fmt_clock(s['b']),
                         'Subject': ('Practice · ' if s.get('prac') else '') + ('Review' if s.get('rev') else subject_title(store, s['s'])),
                         'What to study': session_what(store, s), 'Video': M.fmt(vid) if vid else '–', 'Study time': M.fmt(s['len']),
                         '_video_s': vid, '_study_s': s['len'], '_key': 'rev' if s.get('rev') else s['s']})
    return rows


def ics(store: dict, days: list[dict], now: int, app_url: str = '', alarm: bool = True) -> tuple[str, int]:
    """The coming sessions as a calendar file, with a reminder 10 minutes before each one."""
    import datetime as dt
    esc = lambda x: str(x).replace('\\', '\\\\').replace(';', '\\;').replace(',', '\\,').replace('\n', '\\n')
    when = lambda base, m: (base + dt.timedelta(minutes=m)).strftime('%Y%m%dT%H%M00')
    L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ChapterBox//Study coach (Python)//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:ChapterBox study']
    n = 0
    utc = dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    today = (store.get('py') or {}).get('today')
    for day in days:
        base = dt.datetime.combine(M.parse_day(day['k']), dt.time())
        for i, s in enumerate(day['sessions']):
            if day.get('today') and (s['b'] <= now or session_done(store, s, today)):
                continue
            title = '🔁 Review & flashcards' if s.get('rev') else (('✍️ Practice: ' if s.get('prac') else '📚 ') + subject_title(store, s['s']))
            desc = session_what(store, s) + (f'\n\nOpen ChapterBox: {app_url}' if app_url else '')
            L += ['BEGIN:VEVENT', f'UID:chapterbox-py-{day["k"]}-{i + 1}@chapterbox', f'DTSTAMP:{utc}', f'DTSTART:{when(base, s["a"])}',
                  f'DTEND:{when(base, s["b"])}', f'SUMMARY:{esc(title)}', f'DESCRIPTION:{esc(desc)}']
            if alarm:
                L += ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Study time', 'TRIGGER:-PT10M', 'END:VALARM']
            L.append('END:VEVENT')
            n += 1
    L.append('END:VCALENDAR')
    return '\r\n'.join(L) + '\r\n', n
