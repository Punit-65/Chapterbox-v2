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
    """Every subject: each playlist with lectures, each single video, and your own material (📖 self study)."""
    return [c for c in store['courses'] if course_videos(store, c)] + [v for v in store['videos'] if not course_of(store, v)]


def is_self(o: dict | None) -> bool:
    """Your own material (a book, notes, a question bank, a topic list) or one of its topics, not YouTube."""
    return bool(o) and o.get('kind') == 'self'


def yt_owners(store: dict) -> list[dict]:
    """The YouTube subjects only (what the Watch and Courses pages show)."""
    return [o for o in owners(store) if not is_self(o)]


def materials(store: dict) -> list[dict]:
    return [c for c in store['courses'] if is_self(c)]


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


# How far past what you have watched (seconds) the player may start playing and still count as watching on: a short skip
# is fine (the → key jumps 5 seconds), a jump further ahead is not watching what it skipped.
SKIP = 30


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


# ---------------- 📖 self study: your own material, and time studied without a video ----------------
MATERIAL_TYPES = {'book': '📘 Book', 'notes': '📝 Notes or PDF', 'questions': '🧩 Question bank', 'topics': '📋 Topic list'}
KINDS = {'read': '📖 Reading', 'questions': '✏️ Solving questions', 'notes': '📝 Making notes', 'revise': '🔁 Revising',
         'cards': '🃏 Flashcards', 'other': '💡 Something else'}
_UNITS_H = r'(?:h|hr|hrs|hour|hours)'
_UNITS_M = r'(?:m|min|mins|minute|minutes)'
_TIME_RES = [
    re.compile(r'(\d+)\s*h(\d{2})\b', re.I),                                                           # 1h30
    re.compile(rf'(\d+(?:\.\d+)?)\s*{_UNITS_H}\b\.?(?:\s*(\d+)\s*{_UNITS_M}\b\.?)?', re.I),     # 1h 30m · 1.5 h · 2 hours
    re.compile(rf'(\d+)\s*{_UNITS_M}\b\.?', re.I),                                                    # 45m · 45 min
    re.compile(r'(?<![\d:])(\d{1,2}):([0-5]\d)(?![\d:])'),                                               # 1:30
    re.compile(r'(?:\s[-–—|]|[:,;|])\s*(\d{1,3})\s*$'),                                                  # "Vectors - 90" (minutes)
]
_PAGES_RE = re.compile(r'\b(?:pp?|pages?|pg)\.?\s*(\d+)\s*(?:-|–|—|to)\s*(\d+)', re.I)


def new_id(prefix: str, now_ms: int) -> str:
    """An id like the website makes them: a letter, the time in base 36, a few random characters."""
    return prefix + _b36(int(now_ms)) + ''.join(random.choice('0123456789abcdefghijklmnopqrstuvwxyz') for _ in range(5))


def parse_topics(text: str, default_min: int = 45, per_page: float | None = None) -> list[dict]:
    """One topic per line, with its time and pages if you wrote them: "Ch 1 · Units — 45m", "Vectors (1h 30m)",
    "Kinematics, 1:30", "Laws of motion - 90", "Work and energy p. 120-150". A line with pages but no time takes
    pages × per_page minutes; otherwise default_min. "Chapter 3" stays a title (a bare number needs a - or :, before it)."""
    out = []
    for raw in str(text or '').splitlines():
        line = re.sub(r'^\s*[-*•–·]\s+', '', raw).strip()
        if not re.search(r'\w', line):
            continue
        pages = ''
        m = _PAGES_RE.search(line)
        if m:
            pages = f'p. {m.group(1)}–{m.group(2)}'
            n_pages = abs(int(m.group(2)) - int(m.group(1))) + 1
            line = (line[:m.start()] + line[m.end():]).strip()
        minutes = None
        for i, rx in enumerate(_TIME_RES):
            m = None
            for m in rx.finditer(line):
                pass                      # the last one on the line (a time is usually written at the end)
            if not m:
                continue
            if i in (0, 3):
                minutes = int(m.group(1)) * 60 + int(m.group(2))
            elif i == 1:
                minutes = float(m.group(1)) * 60 + (int(m.group(2)) if m.group(2) else 0)
            else:
                minutes = int(m.group(1))
            line = (line[:m.start()] + line[m.end():]).strip()
            break
        title = re.sub(r'\(\s*\)|\[\s*\]', '', line)
        title = re.sub(r'[\s\-–—:|,;(\[]+$', '', title).strip() or 'Topic'
        if minutes is None:
            minutes = n_pages * per_page if (pages and per_page) else default_min
        out.append({'title': title[:200], 'min': int(max(5, min(600, round(minutes)))), 'pages': pages})
    return out


def _topic(cid: str, t: dict, now_ms: int) -> dict:
    vid = new_id('st', now_ms)
    v = {'id': vid, 'ytId': 'self-' + vid, 'kind': 'self', 'course': cid, 'title': str(t.get('title') or 'Topic')[:200],
         'duration': int(max(5, min(600, int(t.get('min') or 45)))) * 60, 'done': {}, 'notes': {}, 'chapters': [], 'added': int(now_ms)}
    if t.get('pages'):
        v['pages'] = str(t['pages'])[:40]
    return v


def new_material(store: dict, title: str, mtype: str, topics: list[dict], now_ms: int) -> dict:
    """Your own material as a subject the coach can plan: each topic is a part with your time estimate as its length."""
    cid = new_id('sm', now_ms)
    vids = [_topic(cid, t, now_ms) for t in topics]
    c = {'id': cid, 'kind': 'self', 'type': mtype if mtype in MATERIAL_TYPES else 'topics', 'title': str(title or 'My material')[:120],
         'order': [v['ytId'] for v in vids], 'added': int(now_ms)}
    store['courses'].append(c)
    store['videos'].extend(vids)
    return c


def update_material(store: dict, c: dict, rows: list[dict], now_ms: int) -> dict:
    """Topics as edited in a table (in order; 'id' for the ones that were there). Returns what changed."""
    have = {v['id']: v for v in course_videos(store, c)}
    keep, order, added = set(), [], 0
    for r in rows:
        title = str(r.get('title') or '').strip()
        if not title:
            continue
        v = have.get(r.get('id'))
        if v is None:
            v = _topic(c['id'], {'title': title, 'min': r.get('min'), 'pages': r.get('pages')}, now_ms)
            store['videos'].append(v)
            added += 1
        v['title'] = title[:200]
        v['duration'] = int(max(5, min(600, int(r.get('min') or 45)))) * 60
        if r.get('pages'):
            v['pages'] = str(r['pages'])[:40]
        else:
            v.pop('pages', None)
        if r.get('done'):
            v['done']['0'] = True
        else:
            v['done'].pop('0', None)
        keep.add(v['id'])
        order.append(v['ytId'])
    gone = [i for i in have if i not in keep]
    store['videos'] = [v for v in store['videos'] if v['id'] not in gone]
    c['order'] = order
    return {'added': added, 'removed': len(gone)}


def part_of_topic(v: dict, frm: float, to: float) -> str:
    """Which part of a long topic a planned part covers: its pages if you wrote them, else its minutes."""
    dur = v.get('duration') or 0
    m = re.match(r'p\. (\d+)–(\d+)$', v.get('pages') or '')
    if m and dur:
        a, b = int(m.group(1)), int(m.group(2))
        n = b - a + 1
        pa, pb = a + int(n * frm / dur), a + math.ceil(n * to / dur) - 1
        return f'p. {pa}–{max(pa, pb)}'
    return f'min {round(frm / 60)}–{round(to / 60)} of {round(dur / 60)}'


def credit_self(store: dict, k: str, secs: float, key: str | None = None, kind: str = 'other'):
    """Self-study time on day k. It counts as study like everything else (x, which the website counts too), is kept
    apart as self study (ss, by kind in sk), and per subject as practice (p), so the coach sees you worked on it.
    A negative amount takes it back (never below zero)."""
    sd = stat_day(store, k)
    add = lambda d, f: d.__setitem__(f, max(0, (d.get(f) or 0) + secs))
    add(sd, 'x')
    add(sd, 'ss')
    add(sd.setdefault('sk', {}), kind if kind in KINDS else 'other')
    if key:
        add(sd.setdefault('p', {}), key)


# ---------------- 🃏 flashcards (the website's format and its spaced repetition, so cards move both ways) ----------------
def cards_for(store: dict, v: dict, key: str) -> list[dict]:
    return [x for x in store.get('cards') or [] if isinstance(x, dict) and x.get('v') == v['id'] and str(x.get('k')) == str(key)]


def add_cards(store: dict, v: dict, key: str, items: list[dict], src: str, today: str, now_ms: int) -> int:
    have = {str(x.get('q', '')).strip().lower() for x in cards_for(store, v, key)}
    n = 0
    for it in items:
        q, a = str(it.get('q') or '').strip(), str(it.get('a') or '').strip()
        if not q or not a or q.lower() in have:
            continue
        store.setdefault('cards', []).append({'id': 'k' + _b36(int(now_ms)) + ''.join(random.choice('0123456789abcdefghijklmnopqrstuvwxyz') for _ in range(5)),
                                              'v': v['id'], 'k': key, 'q': q[:500], 'a': a[:1500], 'due': today, 'iv': 0, 'ef': 2.5, 'n': 0, 'src': src})
        have.add(q.lower())
        n += 1
    return n


def due_cards(store: dict, today: str) -> list[dict]:
    ids = {v['id'] for v in store['videos']}
    return [x for x in store.get('cards') or [] if isinstance(x, dict) and (x.get('due') or '') <= today and x.get('v') in ids]


def _jround(x: float) -> int:
    return int(math.floor(x + 0.5))       # JavaScript's Math.round (Python's round() rounds 2.5 down to 2)


def grade_card(x: dict, gr: int, today: str):
    """The website's spaced repetition (a simple SM-2): 1 again (tomorrow), 2 hard, 3 good, 4 easy."""
    n, iv, ef = int(x.get('n') or 0), x.get('iv') or 0, float(x.get('ef') or 2.5)
    if gr == 1:
        n, iv, ef = 0, 1, max(1.3, ef - 0.2)
    elif gr == 2:
        iv, ef, n = max(1, _jround((iv or 1) * 1.2)), max(1.3, ef - 0.15), n + 1
    elif gr == 3:
        iv = 1 if n == 0 else 3 if n == 1 else _jround(iv * ef)
        n += 1
    else:
        iv = 3 if n == 0 else _jround(max(1, iv) * ef * 1.3)
        ef, n = ef + 0.15, n + 1
    x.update({'n': n, 'iv': iv, 'ef': ef, 'due': add_days(today, iv), 'last': today})


def next_iv(x: dict, gr: int) -> int:
    y = dict(x)
    grade_card(y, gr, '2000-01-01')
    return y['iv']


def cards_from_notes(text: str) -> list[dict]:
    """Cards written in notes: a line "Q: …" and the next "A: …", or "word :: meaning"."""
    out, q = [], None
    for raw in str(text or '').split('\n'):
        line = raw.strip()
        m = re.match(r'^Q\s*[:.)-]\s*(.+)$', line, re.I)
        if m:
            q = m.group(1)
            continue
        if q:
            m = re.match(r'^A\s*[:.)-]\s*(.+)$', line, re.I)
            if m:
                out.append({'q': q, 'a': m.group(1)})
                q = None
                continue
        m = re.match(r'^(.{2,160}?)\s*::\s*(.+)$', line)
        if m:
            out.append({'q': m.group(1), 'a': m.group(2)})
    return out


def cards_csv(store: dict) -> str:
    """Every card for Anki (File → Import), tagged with its course, like the website's export."""
    q = lambda x: '"' + str(x).replace('"', '""') + '"'
    rows = ['#separator:Comma', '#html:false', '#tags column:3']
    for x in store.get('cards') or []:
        if not isinstance(x, dict):
            continue
        v = find_video(store, x.get('v'))
        tag = 'ChapterBox::' + re.sub(r'\s+', '_', owner_of(store, v)['title'])[:40] if v else 'ChapterBox'
        rows.append(','.join([q(x.get('q', '')), q(x.get('a', '')), q(tag)]))
    return '\n'.join(rows) + '\n'


# ---------------- stats ----------------
def studied(sd: dict | None) -> float:
    """Watched time plus the credit for pausing, notes and practice."""
    return (sd.get('s', 0) + sd.get('x', 0)) if sd else 0


def stat_day(store: dict, k: str) -> dict:
    return store['stats'].setdefault(k, {'s': 0, 'c': 0})


def streak(store: dict, today: str) -> int:
    """Days in a row with at least a minute of study (watching, practice, self study: all of it counts). Days off don't break it."""
    off = (store['settings'].get('offDays') or {})
    ok = lambda k: studied(store['stats'].get(k)) >= 60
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


# ---------------- 🏠 Home (YPT style): time per subject today, what's next, your own to-dos and D-days ----------------
def subject_secs(store: dict, k: str) -> dict[str, float]:
    """How long you studied each subject on day k: the video watched in it, practice and self study on it, and the extra
    time of timed lecture sessions (pausing, notes). Time with no subject isn't in here (Home shows it as "Other")."""
    sd = (store.get('stats') or {}).get(k) or {}
    out: dict[str, float] = {}
    for part in ('o', 'p'):
        for key, secs in (sd.get(part) or {}).items():
            if isinstance(secs, (int, float)) and secs > 0:
                out[key] = out.get(key, 0) + secs
    for r in (store.get('py') or {}).get('sessions') or []:
        if r.get('day') == k and r.get('s') and r.get('status') == 'done' and not (r.get('self') or r.get('prac') or r.get('rev')):
            out[r['s']] = out.get(r['s'], 0) + max(0, (r.get('elapsed') or 0) - (r.get('video') or 0))
    return out


def next_up(store: dict, o: dict) -> tuple[dict, dict] | None:
    """The next chapter (or topic) to study in a subject: in the lecture you were last on if it's from here and not
    finished, else the first one not done. None when everything is done."""
    vids = owner_videos(store, o)
    cur = store.get('currentId')
    for v in sorted(vids, key=lambda v: v['id'] != cur):
        c = next((c for c in chapters(store, v) if not v['done'].get(c['key'])), None)
        if c:
            return v, c
    return None


def todos_for(store: dict, k: str) -> list[dict]:
    """Your own tasks for day k: the ones you added that day, and older ones you haven't done yet (they carry over;
    one you tick today stays in today's list, ticked)."""
    out = []
    for x in (store.get('py') or {}).get('todos') or []:
        if not isinstance(x, dict) or not x.get('id'):
            continue
        day = x.get('day') or k
        if day == k or (day < k and (not x.get('done') or x.get('doneOn') == k)):
            out.append(x)
    return sorted(out, key=lambda x: (bool(x.get('done')), x.get('day') or '', x['id']))


def add_todo(store: dict, text: str, key: str | None, k: str, now_ms: int) -> dict | None:
    text = ' '.join(str(text or '').split())[:140]
    if not text:
        return None
    xs = store.setdefault('py', {}).setdefault('todos', [])
    x = {'id': new_id('td', now_ms), 'text': text, 'day': k, 'done': False}
    if key and find_owner(store, key):
        x['s'] = key
    xs.append(x)
    cut = add_days(k, -60)                         # finished ones are forgotten after two months
    xs[:] = [y for y in xs if not (isinstance(y, dict) and y.get('done') and (y.get('doneOn') or y.get('day') or k) < cut)]
    return x


def tick_todo(store: dict, tid: str, k: str) -> dict | None:
    x = next((y for y in (store.get('py') or {}).get('todos') or [] if isinstance(y, dict) and y.get('id') == tid), None)
    if x:
        x['done'] = not x.get('done')
        if x['done']:
            x['doneOn'] = k
        else:
            x.pop('doneOn', None)
    return x


def del_todo(store: dict, tid: str) -> bool:
    xs = (store.get('py') or {}).get('todos') or []
    n = len(xs)
    xs[:] = [y for y in xs if not (isinstance(y, dict) and y.get('id') == tid)]
    return len(xs) < n


def add_dday(store: dict, title: str, day: str, now_ms: int) -> dict | None:
    """🎯 A D-day: an exam or a goal date you count down to on Home."""
    try:
        parse_day(str(day))
    except (ValueError, AttributeError):
        return None
    xs = store.setdefault('py', {}).setdefault('ddays', [])
    x = {'id': new_id('dd', now_ms), 't': ' '.join(str(title or '').split())[:40] or 'D-day', 'd': str(day)}
    xs.append(x)
    xs.sort(key=lambda y: str(y.get('d') or ''))
    return x


def del_dday(store: dict, did: str) -> bool:
    xs = (store.get('py') or {}).get('ddays') or []
    n = len(xs)
    xs[:] = [y for y in xs if not (isinstance(y, dict) and y.get('id') == did)]
    return len(xs) < n
