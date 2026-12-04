"""The ChapterBox data model, in Python.

The data is the same JSON as a ChapterBox backup (videos, courses, stats, settings, ...), so a backup from the
website imports here, and a backup from here imports into the website. Everything this app adds lives under
store["py"]; fields it doesn't know are kept untouched.
"""
from __future__ import annotations

import datetime as dt
import math
import random
import re
from zoneinfo import ZoneInfo

DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']     # JavaScript's getDay(): Sunday is 0
WEEK = [1, 2, 3, 4, 5, 6, 0]                                   # Monday first on screen


# ---------------- an empty store ----------------
def empty_store() -> dict:
    return {'videos': [], 'courses': [], 'stats': {}, 'settings': {'autoNext': True}, 'currentId': None}


def ensure(store: dict) -> dict:
    """Fill in what a store needs, without touching anything else."""
    store.setdefault('videos', [])
    store.setdefault('courses', [])
    store.setdefault('stats', {})
    store.setdefault('settings', {})
    store['settings'].setdefault('autoNext', True)
    for v in store['videos']:
        v.setdefault('done', {})
        v.setdefault('notes', {})
        v.setdefault('chapters', [])
        v.setdefault('id', 'v' + v.get('ytId', 'x'))
    py = store.setdefault('py', {})
    py.setdefault('sessions', [])     # every study session you started: when, what, how long, finished or not
    py.setdefault('plans', {})        # each day's plan as the coach made it (to learn which sessions really happen)
    py.setdefault('tz', 'Asia/Kolkata')
    return store


def auto_next(store: dict) -> bool:
    """Play the next chapter by itself? The website keeps this in settings.autoNext; older versions of this app in py.autonext."""
    py = store.get('py') or {}
    return bool(py['autonext']) if 'autonext' in py else (store.get('settings') or {}).get('autoNext', True) is not False


def set_auto_next(store: dict, on: bool):
    store.setdefault('settings', {})['autoNext'] = bool(on)
    store.setdefault('py', {})['autonext'] = bool(on)


# ---------------- time ----------------
def tz(store: dict) -> ZoneInfo:
    try:
        return ZoneInfo((store.get('py') or {}).get('tz') or 'Asia/Kolkata')
    except Exception:
        return ZoneInfo('Asia/Kolkata')


def now_local(store: dict, clock: dt.datetime | None = None) -> dt.datetime:
    """The current time where you are (the server may run in another time zone)."""
    if clock is not None:
        return clock.astimezone(tz(store)) if clock.tzinfo else clock.replace(tzinfo=tz(store))
    return dt.datetime.now(tz(store))


def day_key(d: dt.date) -> str:
    return f'{d.year:04d}-{d.month:02d}-{d.day:02d}'


def parse_day(k: str) -> dt.date:
    y, m, d = (int(x) for x in k.split('-'))
    return dt.date(y, m, d)


def add_days(k: str, n: int) -> str:
    return day_key(parse_day(k) + dt.timedelta(days=n))


def day_diff(a: str, b: str) -> int:
    return (parse_day(b) - parse_day(a)).days


def dow(k: str) -> int:
    """Day of the week like JavaScript: Sunday 0 … Saturday 6."""
    return (parse_day(k).weekday() + 1) % 7


# ---------------- sleep ----------------
def bed_min(x) -> int:
    """A bedtime in minutes from that evening's midnight: times before noon mean after midnight (1:00 AM → 1500)."""
    x = int(x) % 1440
    return x + 1440 if x < 720 else x


def sleep_of(store: dict) -> dict | None:
    """Your sleep schedule: for each weekday (Sun 0 … Sat 6) when you wake up that morning and go to bed that night,
    plus time kept free after waking ('ready') and before bed ('wind'). None when it isn't set."""
    s = (store.get('settings') or {}).get('sleep') or {}
    if not s.get('on'):
        return None

    def seven(v, dflt):
        v = [v] * 7 if isinstance(v, (int, float)) else v if isinstance(v, list) else []
        v = [int(x) for x in v[:7] if isinstance(x, (int, float))]
        return v + [dflt] * (7 - len(v))
    clamp = lambda x, lo, hi: max(lo, min(hi, int(x)))
    return {'wake': [x % 1440 for x in seven(s.get('wake'), 390)], 'bed': [bed_min(x) for x in seven(s.get('bed'), 1380)],
            'ready': clamp(s.get('ready', 30), 0, 180), 'wind': clamp(s.get('wind', 30), 0, 180)}


def awake_window(store: dict, d: int) -> tuple[int, int] | None:
    """The hours study can happen on weekday d: from waking up (plus getting ready) to bedtime (minus winding down).
    The end can be past midnight (more than 1440)."""
    sl = sleep_of(store)
    if not sl:
        return None
    a = sl['wake'][d] + sl['ready']
    return a, max(a + 30, sl['bed'][d] - sl['wind'])


def sleep_hours(store_or_sleep: dict, d: int) -> float:
    """Hours of sleep in the night after weekday d."""
    sl = store_or_sleep if 'wake' in store_or_sleep else sleep_of(store_or_sleep)
    return (sl['wake'][(d + 1) % 7] + 1440 - sl['bed'][d]) / 60


def study_clock(store: dict, clock: dt.datetime | None = None) -> tuple[str, int]:
    """(today's study date, minutes since that date's midnight). If your study hours run past midnight,
    the small hours still belong to the day before, like on the website. With a sleep schedule, a new day starts
    when last night's bedtime has passed."""
    n = now_local(store, clock)
    sl = sleep_of(store)
    if sl:
        m, d = n.hour * 60 + n.minute, n.date()
        yb = sl['bed'][dow(day_key(d - dt.timedelta(days=1)))]
        if yb > 1440 and m < yb - 1440:          # still up, before last night's bedtime
            d -= dt.timedelta(days=1)
            m += 1440
        return day_key(d), m
    cal = (store.get('settings') or {}).get('cal') or {}
    frm, to = cal.get('from', 360), cal.get('to', 1320)
    shift = min(to, 480) if (to and to < frm) else 0
    m = n.hour * 60 + n.minute
    d = n.date()
    if shift and m < shift:
        d -= dt.timedelta(days=1)
        m += 1440
    return day_key(d), m


# ---------------- formatting ----------------
def fmt(sec: float) -> str:
    sec = max(0, int(sec or 0))
    h, m, s = sec // 3600, sec % 3600 // 60, sec % 60
    return f'{h}:{m:02d}:{s:02d}' if h else f'{m}:{s:02d}'


def fmt_dur(sec: float) -> str:
    sec = int(round(sec or 0))
    h, m = sec // 3600, sec % 3600 // 60
    return f'{h}h {m}m' if h else f'{m}m'


def fmt_min(m: float) -> str:
    m = int(round(m or 0))
    return fmt_dur(m * 60) if m >= 60 else f'{m} min'


def fmt_clock(m: int) -> str:
    h = (m // 60) % 24
    return f'{(h + 11) % 12 + 1}:{m % 60:02d} {"AM" if h < 12 else "PM"}'


def fmt_day(k: str) -> str:
    d = parse_day(k)
    return f'{d.day} {d.strftime("%b")}'


def clock_out(m: int) -> str:
    return f'{(m // 60) % 24:02d}:{m % 60:02d}'


def ckey(start) -> str:
    """A chapter's key as JavaScript writes it (754 → "754", 754.0 → "754")."""
    if isinstance(start, float) and start.is_integer():
        start = int(start)
    return str(start)


# ---------------- courses, videos and chapters ----------------
def is_course(o: dict) -> bool:
    return 'order' in o


def owner_key(o: dict) -> str:
    return ('c:' if is_course(o) else 'v:') + str(o['id'])


def course_videos(store: dict, c: dict) -> list[dict]:
    by = {}
    for v in store['videos']:
        if v.get('course') == c['id']:
            by.setdefault(v['ytId'], v)
    out, seen = [], set()
    for y in c.get('order', []):
        if y in by and y not in seen:
            out.append(by[y]); seen.add(y)
    return out


def course_of(store: dict, v: dict) -> dict | None:
    cid = v.get('course')
    if not cid:
        return None
    return next((c for c in store['courses'] if c['id'] == cid), None)


def owner_of(store: dict, v: dict) -> dict:
    return course_of(store, v) or v


def owner_videos(store: dict, o: dict) -> list[dict]:
    return course_videos(store, o) if is_course(o) else [o]


def owners(store: dict) -> list[dict]:
    """Every subject: each playlist with lectures, and each single video."""
    return [c for c in store['courses'] if course_videos(store, c)] + [v for v in store['videos'] if not course_of(store, v)]


def find_owner(store: dict, key: str) -> dict | None:
    if not key:
        return None
    if key.startswith('c:'):
        return next((c for c in store['courses'] if str(c['id']) == key[2:]), None)
    return next((v for v in store['videos'] if str(v['id']) == key[2:]), None)


def is_whole(store: dict, v: dict) -> bool:
    c = course_of(store, v)
    return bool(c.get('whole')) if c else bool(v.get('whole'))


def chapters(store: dict, v: dict) -> list[dict]:
    """The parts a video plays in: its chapters, or the whole video."""
    has = bool(v.get('chapters'))
    whole = (not has) or is_whole(store, v)
    lst = [{'start': 0, 'title': 'Whole video' if has else 'Full video'}] if whole else sorted(v['chapters'], key=lambda c: c['start'])
    out = []
    for i, c in enumerate(lst):
        end = lst[i + 1]['start'] if i < len(lst) - 1 else (v.get('duration') or None)
        key = ('w' if has else '0') if whole else ckey(c['start'])
        out.append({'start': c['start'], 'title': c.get('title') or f'Part {i + 1}', 'idx': i, 'key': key, 'end': end,
                    'len': (end - c['start']) if end is not None else None})
    return out


def chapter_len(v: dict, c: dict) -> float:
    return c['len'] if c.get('len') is not None else max(0, (v.get('duration') or 0) - c['start'])


def reach_of(v: dict, c: dict) -> float:
    length = chapter_len(v, c) or math.inf
    return min(length, max(0, float((v.get('reach') or {}).get(c['key'], 0) or 0)))


def is_marked(store: dict, v: dict) -> bool:
    """Real chapter markers (they stay whole in plans)."""
    return bool(v.get('chapters')) and not is_whole(store, v)


def remaining_items(store: dict, o: dict) -> list[dict]:
    out = []
    for li, v in enumerate(owner_videos(store, o)):
        atomic = is_marked(store, v)
        for c in chapters(store, v):
            if (v.get('done') or {}).get(c['key']):
                continue
            length = chapter_len(v, c)
            if not length:
                out.append({'v': v, 'c': c, 'li': li, 'from': 0, 'len': 1800, 'est': True, 'atomic': atomic})
                continue
            frm = math.floor(reach_of(v, c))
            if length - frm < 20:
                continue
            out.append({'v': v, 'c': c, 'li': li, 'from': frm, 'len': length - frm, 'est': False, 'atomic': atomic})
    return out


def owner_progress(store: dict, o: dict) -> dict:
    d = t = 0
    left = 0.0
    for v in owner_videos(store, o):
        for c in chapters(store, v):
            t += 1
            if (v.get('done') or {}).get(c['key']):
                d += 1
            else:
                left += max(0, chapter_len(v, c) - reach_of(v, c))
    return {'done': d, 'total': t, 'left': left}


def part_title(store: dict, o: dict, v: dict, c: dict) -> str:
    return f'{c["idx"] + 1}. {c["title"]}' if len(chapters(store, v)) > 1 else (v['title'] if is_course(o) else c['title'])


def lecture_num(store: dict, v: dict) -> int:
    c = course_of(store, v)
    if not c:
        return 0
    vids = course_videos(store, c)
    return vids.index(v) + 1 if v in vids else 0


def find_video(store: dict, vid: str) -> dict | None:
    return next((v for v in store['videos'] if v['id'] == vid), None)


def find_chapter(store: dict, v: dict, key: str) -> dict | None:
    return next((c for c in chapters(store, v) if str(c['key']) == str(key)), None)


# ---------------- difficulty from the title (the rules the website uses) ----------------
EASY_RE = re.compile(r'\b(intro(duction)?|basics?|overview|what is|getting started|set ?up|install(ation|ing)?|history|syllabus|welcome|recap|summary|revision|conclusion|outro|fundamentals?|definitions?|terminology|orientation)\b', re.I)
HARD_RE = re.compile(r'\b(advanced?|pointers?|recursion|recursive|dynamic|dp|graphs?|trees?|proofs?|prove|derivations?|derive|theorems?|optimi[sz]\w*|complex(ity)?|tricky|hard|difficult|challenge|memory|bit ?manipulation|series|epsilon|matri(x|ces)|eigen\w*|differential|integration by parts|transforms?|laplace|fourier|algorithms?|linked lists?|stacks?|queues?|heaps?|hashing|backtracking|thevenin|norton|superposition|three[- ]phase|transients?|vectors? calculus|multivariable)\b', re.I)
PRACTICE_RE = re.compile(r'\b(problems?|questions?|q\s?\d+|exercises?|practice|homework|hw|assignments?|examples?|numericals?|mcqs?|quiz|solve|solving|solutions?|pyqs?|tests?|worksheet)\b', re.I)
PLAIN_PART = re.compile(r'^(Whole video|Full video|Part \d+( of \d+)?)$')


def rule_difficulty(store: dict, o: dict, use_ratings: bool = True) -> dict[str, float]:
    """1 = very easy … 5 = very hard, from your ratings first, then title words, length and place in the course.
    use_ratings=False: the title rules alone (what the hard-chapter model learns your corrections to)."""
    items = []
    for li, v in enumerate(owner_videos(store, o)):
        for c in chapters(store, v):
            items.append((v, c, chapter_len(v, c) or 0))
    lens = sorted(x[2] for x in items if x[2])
    med = lens[len(lens) // 2] if lens else 0
    out = {}
    n = len(items)
    for i, (v, c, length) in enumerate(items):
        key = c['key']
        s_set, r = ((v.get('diffSet') or {}).get(key), (v.get('rate') or {}).get(key)) if use_ratings else (None, None)
        if s_set:
            s = float(s_set)
        elif r:
            s = [0, 1.5, 3, 4.5][int(r)]
        else:
            t = v['title'] if PLAIN_PART.match(c['title']) else c['title']
            s = 2.4
            if EASY_RE.search(t):
                s -= 1.1
            if HARD_RE.search(t):
                s += 1.2
            if PRACTICE_RE.search(t):
                s += 0.3
            m = re.search(r'\b(?:problem|question|q|exercise|homework|hw|example)\s*#?\s*(\d+)', t, re.I)
            if m:
                s += min(0.6, int(m.group(1)) * 0.03)
            if med and length:
                s += max(-0.6, min(0.8, 0.5 * math.log2(length / med)))
            s += (0.5 * i / (n - 1) - 0.25) if n > 1 else 0
        out[v['id'] + ':' + key] = max(1.0, min(5.0, s))
    return out


def sequential(store: dict, o: dict) -> bool:
    vids = owner_videos(store, o)
    if len(vids) < 3:
        return True
    pat = re.compile(r'\b(lecture|lec|part|chapter|ch|day|class|session|module|unit|episode|ep|video|lesson|week|l)\s*[-#.:]?\s*\d+|\b\d+\.\d+\b|^\s*\d+\s*[.:)\-]', re.I)
    return sum(1 for v in vids if pat.search(v['title'])) / len(vids) >= 0.5


def order_items(store: dict, o: dict, items: list[dict], mode: str, diff) -> list[dict]:
    """Course order, easiest first, or smart (ideas first, then practice from easy to hard)."""
    if mode == 'course' or len(items) < 2:
        return items
    pos = {id(x): i for i, x in enumerate(items)}
    sc = lambda x: diff(x['v'], x['c'])
    if mode == 'easy':
        return sorted(items, key=lambda x: (sc(x), pos[id(x)]))
    groups = []
    for x in items:
        if groups and groups[-1]['li'] == x['li']:
            groups[-1]['items'].append(x)
        else:
            groups.append({'li': x['li'], 'items': [x]})
    if not sequential(store, o):
        groups.sort(key=lambda g: (sum(sc(x) for x in g['items']) / len(g['items']), g['li']))
    prac = lambda x: not PLAIN_PART.match(x['c']['title']) and PRACTICE_RE.search(x['c']['title'])
    out = []
    for g in groups:
        out += [x for x in g['items'] if not prac(x)] + sorted([x for x in g['items'] if prac(x)], key=lambda x: (sc(x), pos[id(x)]))
    return out


# ---------------- ❓ confusing moments (the website's format: {'id', 't' seconds into the video, 'at', 'note', 'ok'}) ----------------
def _b36(n: int) -> str:
    out = ''
    while True:
        n, r = divmod(n, 36)
        out = '0123456789abcdefghijklmnopqrstuvwxyz'[r] + out
        if not n:
            return out


def doubts_in(v: dict, c: dict) -> list[dict]:
    end = c['end'] if c.get('end') is not None else math.inf
    return sorted((d for d in v.get('doubts') or [] if isinstance(d, dict) and c['start'] <= (d.get('t') or 0) < end), key=lambda d: d.get('t') or 0)


def doubt_note(d: dict) -> str:
    return d.get('note') or d.get('q') or ''          # 'q': what this app wrote before


def add_doubt(v: dict, t: float, now_ms: int) -> dict | None:
    """Mark t seconds into the video as confusing. None when an open mark is already within 4 seconds of it."""
    ds = v.setdefault('doubts', [])
    if any(isinstance(d, dict) and not d.get('ok') and abs((d.get('t') or 0) - t) < 4 for d in ds):
        return None
    d = {'id': 'q' + _b36(int(now_ms)) + ''.join(random.choice('0123456789abcdefghijklmnopqrstuvwxyz') for _ in range(3)), 't': round(t), 'at': int(now_ms)}
    ds.append(d)
    return d


# ---------------- stats ----------------
def studied(sd: dict | None) -> float:
    """Watched time plus the credit for pausing, notes and practice."""
    return (sd.get('s', 0) + sd.get('x', 0)) if sd else 0


def stat_day(store: dict, k: str) -> dict:
    return store['stats'].setdefault(k, {'s': 0, 'c': 0})


def streak(store: dict, today: str) -> int:
    off = (store['settings'].get('offDays') or {})
    ok = lambda k: (store['stats'].get(k) or {}).get('s', 0) >= 60
    k = today if ok(today) else add_days(today, -1)
    n = 0
    for _ in range(4000):
        if ok(k):
            n += 1
        elif not off.get(k):
            break
        k = add_days(k, -1)
    return n


# ---------------- spaced review (same intervals as the website) ----------------
REV = {'h': [1, 3, 7, 16, 35], 'm': [2, 7, 21]}


def review_kind(v: dict, key: str, diff_score: float) -> str | None:
    r, star = (v.get('rate') or {}).get(key), bool((v.get('stars') or {}).get(key))
    if r == 3:
        return 'h'
    if r == 2:
        return 'm'
    if r == 1:
        return 'm' if star else None
    return 'h' if (star or diff_score >= 3.5) else None


def schedule_review(store: dict, v: dict, key: str, kind: str | None, today: str):
    v.setdefault('rev', {})
    if not kind or store['settings'].get('revise') is False:
        v['rev'].pop(key, None)
        return
    v['rev'][key] = {'k': kind, 's': 0, 'due': add_days(today, REV[kind][0])}


def due_reviews(store: dict, today: str) -> list[tuple[dict, dict, dict]]:
    out = []
    for v in store['videos']:
        for key, r in (v.get('rev') or {}).items():
            if not r or r.get('due', '9') > today or not (v.get('done') or {}).get(key):
                continue
            c = find_chapter(store, v, key)
            if c:
                out.append((v, c, r))
    return sorted(out, key=lambda x: x[2]['due'])


def reviewed(v: dict, key: str, ok: bool, today: str) -> str:
    r = v['rev'][key]
    iv = REV.get(r.get('k'), REV['h'])
    r['last'] = today
    if not ok:
        r['s'] = 0
        r['due'] = add_days(today, 1)
        return 'again'
    r['s'] = r.get('s', 0) + 1
    if r['s'] >= len(iv):
        del v['rev'][key]
        return 'done'
    r['due'] = add_days(today, iv[r['s']])
    return str(iv[r['s']])
