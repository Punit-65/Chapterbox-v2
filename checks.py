"""The rules every plan must follow (used by the tests)."""
import math
from collections import defaultdict

from chapterbox import coach as C
from chapterbox import model as M


def check_days(store, cfg, days, now=None, first_is_today=False):
    """Returns a list of problems (empty = all good)."""
    bad = []
    off = store['settings'].get('offDays') or {}
    for i, d in enumerate(days):
        tag = d['k']
        is_today = first_is_today and i == 0
        info = C.day_info(store, cfg, d['k'], now if is_today else None)
        ss = d['sessions']
        if off.get(d['k']) or info['off']:
            if ss:
                bad.append(f'{tag}: sessions on a day off / rest day')
            continue
        for j, s in enumerate(ss):
            if s['b'] - s['a'] != math.ceil(s['len'] / 60):
                bad.append(f'{tag}: session {M.fmt_clock(s["a"])} lasts {s["b"] - s["a"]} min but holds {s["len"] / 60:.1f}')
            if not any(x <= s['a'] and s['b'] <= y for x, y in info['slots']):
                bad.append(f'{tag}: {M.fmt_clock(s["a"])}-{M.fmt_clock(s["b"])} is outside free time')
            if is_today and now is not None and s['a'] <= now:
                bad.append(f'{tag}: session at {M.fmt_clock(s["a"])} starts before now')
            if j:
                p = ss[j - 1]
                if p['b'] > s['a']:
                    bad.append(f'{tag}: sessions overlap at {M.fmt_clock(s["a"])}')
                elif any(x <= p['a'] and s['b'] <= y for x, y in info['slots']) and s['a'] - p['b'] < cfg['brk']:
                    bad.append(f'{tag}: only {s["a"] - p["b"]} min break before {M.fmt_clock(s["a"])}')
            if s.get('s') and not s.get('rev'):
                o = M.find_owner(store, s['s'])
                if info['dow'] not in C.sub_of(store, cfg, o)['days']:
                    bad.append(f'{tag}: {s["s"]} on a day it is not studied')
        total = sum(s['len'] for s in ss)
        room = min(info['target'], info['usable'])
        if total > room + 300:
            bad.append(f'{tag}: {total / 60:.0f} min planned, more than target/free time {room / 60:.0f}')
        per = defaultdict(list)
        for s in ss:
            if s.get('s') and not s.get('rev'):
                per[s['s']].append(s)
        for key, lst in per.items():
            sub = C.sub_of(store, cfg, M.find_owner(store, key))
            used = sum(s['len'] for s in lst)
            if sub['cap']:
                first = lst[0]['units'][0]['len'] if lst[0]['units'] else lst[0]['len']
                if not (used <= sub['cap'] * 66 or used <= first + 60):
                    bad.append(f'{tag}: {key} gets {used / 60:.0f} min, limit {sub["cap"]}')
            for j, s in enumerate(lst):
                if s.get('prac') and not any(not x.get('prac') for x in lst[:j]):
                    bad.append(f'{tag}: practice for {key} before its lectures')
        revs = [j for j, s in enumerate(ss) if s.get('rev')]
        if revs and revs != [0]:
            bad.append(f'{tag}: review is not the first session')
    return bad


def check_coverage(store, cfg, days, subjects_finish):
    """Every remaining minute is planned exactly once, in course order, with no scraps."""
    bad = []
    for o in M.owners(store):
        sub = C.sub_of(store, cfg, o)
        if not sub['on']:
            continue
        key = M.owner_key(o)
        got, order = defaultdict(list), []
        for d in days:
            for s in d['sessions']:
                if s.get('s') != key:
                    continue
                for u in s['units']:
                    kk = u['vid'] + ':' + str(u['key'])
                    got[kk].append((u['from'], u['to'], u, d['k'], s['a']))
                    if not order or order[-1] != kk:
                        order.append(kk)
        items = M.order_items(store, o, M.remaining_items(store, o), sub['order'], C.make_diff(store))
        cut_short = subjects_finish.get(key) is None
        for it in items:
            kk = it['v']['id'] + ':' + it['c']['key']
            parts = sorted(got.get(kk, []), key=lambda p: (p[3], p[4], p[0]))
            if not parts:
                if not cut_short:
                    bad.append(f'{o["title"]}: {kk} never planned')
                continue
            pos = it['from']
            for a, b, u, dk, t in parts:
                if abs(a - pos) > 1:
                    bad.append(f'{o["title"]}: {kk} jumps from {pos:.0f}s to {a:.0f}s on {dk}')
                pos = b
            if not cut_short and abs(pos - (it['from'] + it['len'])) > 1:
                bad.append(f'{o["title"]}: {kk} planned up to {pos:.0f}s of {it["from"] + it["len"]:.0f}s')
            if len(parts) > 1 and min(p[2]['vlen'] for p in parts) < 300 and it['len'] >= 600:
                bad.append(f'{o["title"]}: {kk} has a scrap')
        pos_of = {it['v']['id'] + ':' + it['c']['key']: i for i, it in enumerate(items)}
        seq = [pos_of[kk] for kk in order if kk in pos_of]
        if seq != sorted(seq):
            bad.append(f'{o["title"]}: lectures planned out of order')
    return bad
