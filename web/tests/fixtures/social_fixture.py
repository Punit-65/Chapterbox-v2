"""Makes social.json: what the Streamlit app's 👥 Friends code (chapterbox/social.py) works out for some profiles,
groups and days, so tests/social.test.ts can check the website shows the same board. Run from the repository's top folder:
    python web/tests/fixtures/social_fixture.py
"""
import datetime as dt
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from chapterbox import model as M  # noqa: E402
from chapterbox import social as SO  # noqa: E402
from chapterbox.coach import schedule as C  # noqa: E402

HERE = Path(__file__).parent
UTC = dt.timezone.utc
NOWS = [dt.datetime(2026, 12, 6, 8, 30, 15, tzinfo=UTC), dt.datetime(2026, 12, 6, 19, 5, 0, tzinfo=UTC),
        dt.datetime(2026, 12, 31, 23, 59, 30, tzinfo=UTC), dt.datetime(2027, 1, 1, 0, 0, 5, tzinfo=UTC)]


def iso(d):
    return d.isoformat()


people = [
    {'id': 'u1', 'name': 'Punit', 'tz': 'Asia/Kolkata', 'day': '2026-12-06', 'today': 3600, 'streak': 4, 'goal': 7200,
     'since': None, 'updated_at': '2026-12-06T08:00:00.123456+00:00', 'status': 'Boards in 40 days'},
    {'id': 'u2', 'name': 'asha', 'tz': 'Asia/Kolkata', 'day': '2026-12-05', 'today': 5000, 'streak': 9, 'goal': 0,
     'since': '2026-12-06T07:45:00+00:00', 'updated_at': '2026-12-06T07:45:00+00:00'},
    {'id': 'u3', 'name': 'Bo', 'tz': 'America/New_York', 'day': '2026-12-05', 'today': 1200, 'streak': 2, 'goal': 3600,
     'since': '2026-12-05T20:00:00+00:00', 'updated_at': '2026-12-05T20:00:00+00:00'},
    {'id': 'u4', 'name': 'Asha', 'tz': 'Not/AZone', 'day': '2026-12-01', 'today': 900, 'streak': 30, 'goal': 1800,
     'since': '2026-12-06T08:30:00Z', 'updated_at': None},
    {'id': 'u5', 'name': '', 'tz': 'Europe/London', 'day': None, 'today': 0, 'streak': 0, 'goal': 0, 'since': None},
    {'id': 'u6', 'name': 'Late night', 'tz': 'Asia/Tokyo', 'day': '2026-12-31', 'today': 4000, 'streak': 3, 'goal': 3600,
     'since': '2026-12-31T14:30:00+00:00', 'updated_at': '2026-12-31T14:30:00+00:00'},
]
days = [{'user_id': u, 'day': d, 'secs': s} for u, d, s in [
    ('u1', '2026-11-30', 1000), ('u1', '2026-12-01', 2000), ('u1', '2026-12-05', 4000), ('u1', '2026-12-06', 3600), ('u1', '2026-11-29', 999),
    ('u2', '2026-12-04', 3000), ('u2', '2026-12-05', 5000), ('u3', '2026-12-03', 600), ('u3', '2026-12-05', 1200),
    ('u6', '2026-12-30', 2500), ('u6', '2026-12-31', 4000), ('u6', '2026-12-01', 100)]]

out = {'people': people, 'days': days, 'live': [], 'ranking': []}
for now in NOWS:
    for p in people:
        out['live'].append({'now': iso(now), 'id': p['id'], 'got': SO.live(p, now)})
    for period in ('today', 'week', 'month'):
        out['ranking'].append({'now': iso(now), 'period': period, 'rows': SO.ranking(people, days, period, now, 'u1')})
out['period_start'] = [{'day': d, 'period': p, 'start': SO.period_start(d, p)}
                       for d in ('2026-12-06', '2026-12-07', '2026-12-13', '2027-01-01', '2026-02-28')
                       for p in ('today', 'week', 'month')]
out['ago'] = [{'ts': ts, 'now': 1_796_544_000, 'said': SO.ago(ts, 1_796_544_000)}
              for ts in (None, 0, 1_796_544_000, 1_796_543_900, 1_796_543_880, 1_796_540_400, 1_796_540_401, 1_796_457_601, 1_796_457_600, 1_796_000_000)]

# your own numbers, from the test backup
store = M.ensure(json.loads((HERE / '../../../tests/data/website_backup.json').read_text()))
store['py'] = {'tz': 'Asia/Kolkata', 'run': {'start': 1_796_543_000.5, 'units': []}}
store['stats']['2026-12-03']['x'] = 123.5
cards = []
for day in ('2026-12-03', '2026-12-04', '2026-12-06'):
    for goal in (0, 3600, 4500.5, 90000):
        cards.append({'day': day, 'goal': goal, 'card': SO.my_card(store, day, goal)})
out['cards'] = cards
out['my_days'] = [{'day': d, 'n': n, 'days': SO.my_days(store, d, n)} for d, n in (('2026-12-06', 2), ('2026-12-06', 35), ('2026-12-03', 5))]
goals = []
for coach in (None, {'on': False}, {'on': True}, {'on': True, 'days': [60, 90, 120, 150, 180, 210, 240.5]}, {'on': True, 'days': [1, 2]}):
    for goal in (None, 45, '90'):
        for extra in ({}, {'offDays': {'2026-12-06': True}}, {'dayEdit': {'2026-12-06': {'max': 75}}}):
            s = {'settings': {**({'coach': coach} if coach is not None else {}), **({'goal': goal} if goal is not None else {}), **extra}}
            on = C.coach_on(s)
            want = (C.target_min(s, C.cfg_of(s), '2026-12-06') if on else int(s['settings'].get('goal') or 60)) * 60
            goals.append({'settings': s['settings'], 'goal': want})
out['goals'] = goals
out['store_extra'] = {'py': store['py'], 'x': 123.5}

(HERE / 'social.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n')
print('wrote', HERE / 'social.json', (HERE / 'social.json').stat().st_size, 'bytes')
