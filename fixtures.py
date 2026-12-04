"""Realistic test data: the kinds of courses a ChapterBox user really has."""
import copy
import datetime as dt
import random

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))


def seed_store() -> dict:
    n = [0]

    def yid():
        n[0] += 1
        return ('v' + str(n[0]).zfill(10))[:11]

    def vid(title, duration, chs=None):
        y = yid()
        return {'id': 'id' + y, 'ytId': y, 'title': title, 'titleSet': True, 'duration': duration, 'chapters': chs or [], 'done': {}, 'notes': {},
                'lastChapter': 0, 'lastTime': 0, 'added': 1764000000000}
    videos, courses = [], []

    def course(cid, title, lst):
        c = {'id': cid, 'title': title, 'order': []}
        for v in lst:
            v['course'] = cid
            videos.append(v)
            c['order'].append(v['ytId'])
        courses.append(c)
    # Prof. Leonard Calculus 1: long whole lectures without chapter markers (2-3.5 h)
    course('PLcalc1', 'Calculus 1 (Prof. Leonard)', [vid(f'Calculus 1 Lecture {i + 1}', d) for i, d in enumerate(
        [9480, 10320, 8700, 11400, 9900, 12000, 8400, 10800, 9600, 11100, 7800, 10200, 9300, 12600, 8100, 9900])])
    # Neso Academy C: many short videos
    course('PLnesoC', 'C Programming (Neso Academy)', [vid(f'C Programming {i + 1}: Topic {i + 1}', d) for i, d in enumerate(
        [612, 840, 1020, 690, 900, 1140, 780, 960, 600, 1200, 870, 720, 1080, 930, 660, 1010, 750, 980, 840, 700, 1150, 620, 890, 1040, 760, 930, 680, 1110, 820, 990])])
    # CS50x: 2 h lectures with chapters
    cs = []
    for w in range(6):
        t, chs = 0, []
        for i, l in enumerate([300, 1500, 1200, 2100, 900, 1800, 1320]):
            chs.append({'start': t, 'title': 'Introduction' if i == 0 else f'Week {w} part {i}'})
            t += l
        cs.append(vid(f'CS50x 2026 - Lecture {w}', t, chs))
    course('PLcs50', 'CS50x 2026', cs)
    course('PLbee', 'Basic Electrical Engineering', [vid(f'BEE Lecture {i + 1}', d) for i, d in enumerate([1500, 2100, 1800, 2400, 1320, 1980, 2280, 1620, 1740, 2040, 1560, 2160])])
    course('PLstats', 'Statistics', [vid(f'Statistics {i + 1}', d) for i, d in enumerate([720, 840, 660, 900, 780, 870, 690, 810, 750, 930, 720, 800])])
    return {'videos': videos, 'courses': courses, 'stats': {}, 'settings': {'autoNext': True}, 'currentId': None, 'py': {'tz': 'Asia/Kolkata'}}


MEALS = [{'t': 'Breakfast', 'a': 480, 'b': 510, 'on': True}, {'t': 'Lunch', 'a': 780, 'b': 840, 'on': True}, {'t': 'Dinner', 'a': 1230, 'b': 1290, 'on': True}]
COLLEGE = {'t': 'College', 'a': 540, 'b': 1020, 'd': [1, 3, 5]}
IITM = {'t': 'IIT Madras classes', 'a': 1080, 'b': 1200, 'd': [1, 2, 3, 4, 5]}
SUBJ = {
    'c:PLcalc1': {'prio': 3, 'due': '2027-01-31', 'cap': 120, 'pace': 1.5},
    'c:PLnesoC': {'prio': 2, 'due': '2026-12-31', 'cap': 60, 'pace': 1.75, 'prac': 15},
    'c:PLcs50': {'prio': 2, 'due': '2026-12-15', 'pace': 1.5},
    'c:PLbee': {'prio': 1, 'pace': 1.5},
    'c:PLstats': {'prio': 1, 'cap': 30, 'pace': 1.5},
}


def coach(**kw):
    c = {'on': True, 'days': [120, 240, 180, 240, 180, 240, 300], 'pref': 420, 'block': 50, 'brk': 10, 'longBrk': 30, 'longEvery': 3,
         'hardFirst': True, 'review': 15, 'whole': 90, 'subjects': copy.deepcopy(SUBJ)}
    c.update(kw)
    return c


def at(y, m, d, h, mi):
    return dt.datetime(y, m, d, h, mi, tzinfo=IST)


SCENARIOS = {
    'college_morning': dict(when=at(2026, 12, 7, 6, 30), cal={'from': 360, 'to': 1320, 'rules': [COLLEGE, IITM], 'meals': MEALS}, coach=coach()),
    'college_afternoon': dict(when=at(2026, 12, 7, 15, 30), cal={'from': 360, 'to': 1320, 'rules': [COLLEGE, IITM], 'meals': MEALS}, coach=coach()),
    'evening_learner': dict(when=at(2026, 12, 8, 9, 0), cal={'from': 540, 'to': 1410, 'rules': [], 'meals': MEALS},
                            coach=coach(pref=1020, days=[90, 150, 150, 150, 150, 150, 180], hardFirst=False)),
    'rest_sunday_dayoff': dict(when=at(2026, 12, 9, 7, 0), offDays=['2026-12-11'], cal={'from': 360, 'to': 1320, 'rules': [IITM], 'meals': MEALS},
                               coach=coach(days=[0, 180, 180, 180, 180, 180, 240], subjects=dict(copy.deepcopy(SUBJ), **{'c:PLstats': {'prio': 1, 'cap': 30, 'pace': 1.5, 'days': [1, 3, 5]}}))),
    'impossible_deadline': dict(when=at(2026, 12, 7, 6, 30), cal={'from': 360, 'to': 1320, 'rules': [COLLEGE], 'meals': MEALS},
                                coach=coach(subjects=dict(copy.deepcopy(SUBJ), **{'c:PLcs50': {'prio': 2, 'due': '2026-12-08', 'pace': 1.5}, 'c:PLcalc1': {'prio': 3, 'cap': 30, 'pace': 1.5}}))),
    'short_chapters': dict(when=at(2026, 12, 7, 6, 30), cal={'from': 360, 'to': 1320, 'rules': [IITM], 'meals': MEALS}, coach=coach(whole=45, block=25, brk=5, longBrk=20, longEvery=4)),
    'progress_reviews': dict(when=at(2026, 12, 14, 6, 30), progress=True, cal={'from': 360, 'to': 1320, 'rules': [COLLEGE, IITM], 'meals': MEALS}, coach=coach()),
    'late_night': dict(when=at(2026, 12, 8, 10, 0), cal={'from': 600, 'to': 60, 'rules': [], 'meals': MEALS}, coach=coach(pref=1080, days=[120, 180, 180, 180, 180, 180, 180])),
}


def build(name: str) -> tuple[dict, dt.datetime]:
    sc = SCENARIOS[name]
    s = seed_store()
    s['settings']['coach'] = copy.deepcopy(sc['coach'])
    s['settings']['cal'] = copy.deepcopy(sc['cal'])
    s['settings']['offDays'] = {k: True for k in sc.get('offDays', [])}
    if sc.get('progress'):
        add_progress(s)
    return s, sc['when']


def add_progress(s: dict, today: str = '2026-12-14'):
    """Half of C done, CS50 lecture 1 watched and rated hard (reviews due), two Calc lectures done, 33 min into lecture 3."""
    from chapterbox import model as M
    by = {c['id']: M.course_videos(s, c) for c in s['courses']}
    for v in by['PLnesoC'][:15]:
        for c in M.chapters(s, v):
            v['done'][c['key']] = True
    v1 = by['PLcs50'][0]
    for c in M.chapters(s, v1):
        v1['done'][c['key']] = True
        v1.setdefault('rate', {})[c['key']] = 3
        v1.setdefault('rev', {})[c['key']] = {'k': 'h', 's': 0, 'due': M.add_days(today, -1)}
    for v in by['PLcalc1'][:2]:
        for c in M.chapters(s, v):
            v['done'][c['key']] = True
    v3 = by['PLcalc1'][2]
    v3['reach'] = {M.chapters(s, v3)[0]['key']: 2000}


def history(s: dict, days: int = 42, end: str = '2026-12-06', habits=None, seed: int = 7):
    """A believable study history (as the website records it): evening sittings, more on weekends, some skipped days,
    ratings where titles say 'advanced', rewatching on hard chapters."""
    from chapterbox import model as M
    rng = random.Random(seed)
    habits = habits or {'hours': [18, 19, 20, 21], 'skip': 0.25, 'pause': 1.6}
    blk = []
    for i in range(days, 0, -1):
        k = M.add_days(end, -i + 1)
        d = M.parse_day(k)
        if rng.random() < habits['skip']:
            continue
        sit = rng.choice([1, 2, 2, 3])
        total = 0
        for j in range(sit):
            h = rng.choice(habits['hours'])
            start = dt.datetime(d.year, d.month, d.day, h, rng.choice([0, 10, 20, 30]), tzinfo=IST)
            played = rng.randint(25, 55) * 60
            elapsed = int(played * habits['pause'] * rng.uniform(0.85, 1.15))
            blk.append([int(start.timestamp() * 1000), int((start.timestamp() + elapsed) * 1000), played])
            total += played
        s['stats'][k] = {'s': total, 'c': rng.randint(1, 4), 'x': int(total * (habits['pause'] - 1))}
    s['blk'] = sorted(blk)
    return s
