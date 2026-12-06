"""Makes home.json: what the Streamlit app works out for Home's to-dos, 🎯 D-days and 📆 study calendar, and for ❓ confusing
moments (chapterbox/model.py, chapterbox/ui/home.py), so tests/home.test.ts can check the website does the same. Run from
the repository's top folder:
    python web/tests/fixtures/home_fixture.py
"""
import copy
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from chapterbox import model as M  # noqa: E402
from chapterbox.coach import schedule as C  # noqa: E402

HERE = Path(__file__).parent
NOW_MS = 1_796_544_000_000
backup = M.ensure(json.loads((HERE / '../../../tests/data/website_backup.json').read_text()))


def home_rows(s, k):
    # what ui/home.py shows, without Streamlit (board_data's 'ddays', 'mine' and 'cal')
    from chapterbox.ui import home as H
    on, cfg = C.coach_on(s), C.cfg_of(s)
    mine = [{'id': x['id'], 't': x.get('t') or 'D-day', 'date': M.fmt_day(x['d']), 'n': M.day_diff(k, x['d'])}
            for x in s['py'].get('ddays') or [] if isinstance(x, dict) and x.get('id') and H._is_day(x.get('d'))]
    return {'ddays': H.dday_rows(s, k, cfg, on), 'mine': mine, 'cal': H.calendar_data(s, k, cfg, on)}


out = {}

# ---- your own to-dos: today's, older ones not done yet, and ones you ticked today ----
todos = [
    {'id': 'td1', 'text': 'Old, not done', 'day': '2026-12-01', 'done': False},
    {'id': 'td2', 'text': 'Old, done long ago', 'day': '2026-11-01', 'done': True, 'doneOn': '2026-11-02'},
    {'id': 'td3', 'text': 'Old, done today', 'day': '2026-12-02', 'done': True, 'doneOn': '2026-12-06'},
    {'id': 'td0', 'text': 'Today, done', 'day': '2026-12-06', 'done': True, 'doneOn': '2026-12-06'},
    {'id': 'td9', 'text': 'Today', 'day': '2026-12-06', 'done': False, 's': 'c:PLcs50'},
    {'id': 'td5', 'text': 'Tomorrow', 'day': '2026-12-07', 'done': False},
    {'id': 'td4', 'text': 'No day', 'done': False},
    {'text': 'No id', 'day': '2026-12-06'},
    'not a to-do',
]
out['todos_for'] = [{'todos': todos, 'k': k, 'ids': [x['id'] for x in M.todos_for({'py': {'todos': copy.deepcopy(todos)}}, k)]}
                    for k in ('2026-12-06', '2026-12-07', '2026-12-01', '2026-11-30')]

adds = []
for text, key in [('  Revise   pointers\tand arrays  ', 'c:PLcs50'), ('x' * 150, None), ('   ', None), ('Gone subject', 'c:nope'),
                  ('emoji 🎯' * 30, 'v:nope')]:
    s = {'videos': backup['videos'], 'courses': backup['courses'], 'py': {'todos': [
        {'id': 'old1', 'text': 'done 61 days ago', 'day': '2026-10-01', 'done': True, 'doneOn': '2026-10-05'},
        {'id': 'old2', 'text': 'done 60 days ago', 'day': '2026-10-01', 'done': True, 'doneOn': '2026-10-07'},
        {'id': 'old3', 'text': 'not done, old', 'day': '2026-09-01', 'done': False},
        {'id': 'old4', 'text': 'done, no doneOn', 'day': '2026-09-01', 'done': True}]}}
    x = M.add_todo(s, text, key, '2026-12-06', NOW_MS)
    adds.append({'text': text, 'key': key, 'got': x and {k: v for k, v in x.items() if k != 'id'},
                 'left': [y['id'] for y in s['py']['todos'] if y is not x]})
out['add_todo'] = adds

s = {'py': {'todos': [{'id': 'a', 'text': 'A', 'day': '2026-12-05', 'done': False}]}}
ticks = []
for k in ('2026-12-06', '2026-12-06', '2026-12-07'):
    M.tick_todo(s, 'a', k)
    ticks.append(copy.deepcopy(s['py']['todos'][0]))
out['tick_todo'] = ticks

# ---- 🎯 D-days (yours, and the coach's subject deadlines) and the 📆 calendar ----
SETUP = {
    'ddays': [{'id': 'dd2', 't': 'Finals', 'd': '2027-03-15'}, {'id': 'dd1', 't': '', 'd': '2026-12-06'},
              {'id': 'dd0', 't': 'Past', 'd': '2026-11-20'}, {'id': 'dd3', 't': 'Bad', 'd': '15-03-2027'}, {'t': 'No id', 'd': '2027-01-01'}],
    'subjects': {'c:PLcs50': {'due': '2027-02-01'}, 'c:PLcalc1': {'due': '2026-12-20'}, 'c:PLstats': {'due': '2026-12-01'},
                 'c:PLbee': {'due': 'soon'}, 'c:PLnesoC': {}},
    'offDays': {'2026-12-01': True, '2026-11-30': False, 'junk': True},
    'dayEdit': {'2026-12-02': {'max': 30}},
    'goal': 45,
    'stats': {'2026-12-04': {'s': 59.4, 'x': 0.5}, '2026-12-05': {'s': 60.5}, '2026-12-06': {'s': 1000.5, 'x': 1}, '2027-12-01': {'s': 5000}},
}


def prepare(coach_on, hm_open):
    """The test backup with SETUP put in (tests/home.test.ts does the same)."""
    s = copy.deepcopy(backup)
    s['py']['ddays'] = copy.deepcopy(SETUP['ddays'])
    s['settings']['coach']['on'] = coach_on
    s['settings']['coach']['subjects'] = copy.deepcopy(SETUP['subjects'])
    for k in ('offDays', 'dayEdit', 'goal'):
        s['settings'][k] = copy.deepcopy(SETUP[k])
    s['settings']['hmOpen'] = hm_open
    s['stats'].update(copy.deepcopy(SETUP['stats']))
    return s


out['home_setup'] = SETUP
out['home'] = []
for coach_on, hm_open, k in [(True, None, '2026-12-06'), (False, False, '2026-12-06'), (True, True, '2027-03-16')]:
    out['home'].append({'coach': coach_on, 'hmOpen': hm_open, 'k': k, **home_rows(prepare(coach_on, hm_open), k)})
out['fmt_day'] = {k: M.fmt_day(k) for k in ('2026-12-06', '2027-01-01', '2026-02-28', '2028-02-29')}
out['day_diff'] = [[a, b, M.day_diff(a, b)] for a, b in [('2026-12-06', '2027-03-15'), ('2026-12-06', '2026-11-20'),
                                                          ('2026-03-28', '2026-03-30'), ('2026-10-24', '2026-10-26')]]
added = []
for title, day in [('  Board   exams ', '2027-02-10'), ('', '2026-12-31'), ('x' * 50, '2027-01-01'), ('Bad', '2026-02-30'), ('Bad', 'soon')]:
    s = {'py': {'ddays': [{'id': 'z', 't': 'Z', 'd': '2027-01-15'}, {'id': 'a', 't': 'A', 'd': '2026-12-10'}]}}
    x = M.add_dday(s, title, day, NOW_MS)
    added.append({'title': title, 'day': day, 'got': x and {k: v for k, v in x.items() if k != 'id'},
                  'order': [y.get('t') for y in s['py']['ddays']]})
out['add_dday'] = added

# ---- ❓ confusing moments ----
v = copy.deepcopy(next(v for v in backup['videos'] if v['id'] == 'idv0000000093'))
v['doubts'] = [{'id': 'q1', 't': 310, 'at': 1}, {'id': 'q2', 't': 299.6, 'at': 2, 'q': 'old app text'}, {'id': 'q3', 't': 7000, 'ok': 5},
               {'id': 'q4', 't': 0}, {'id': 'q5', 'note': 'no time'}, {'id': 'q6', 't': 9999}, 'junk', {'id': 'q7', 't': 1800, 'note': 'n', 'q': 'q'}]
out['doubt_video'] = v
out['doubts_in'] = [{'key': c['key'], 'ids': [d['id'] for d in M.doubts_in(v, c)], 'notes': [M.doubt_note(d) for d in M.doubts_in(v, c)]}
                    for c in M.chapters(backup, v)]
marks = []
w = {'doubts': [{'id': 'q1', 't': 100}, {'id': 'q2', 't': 200, 'ok': 1}]}
for t in (103.9, 104, 96.1, 200.4, 300.5, 301.5, 302.5):
    d = M.add_doubt(w, t, NOW_MS)
    marks.append({'t': t, 'got': d and {'t': d['t'], 'at': d['at'], 'id': d['id'][:-3]}})
out['add_doubt'] = marks

(HERE / 'home.json').write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n')
print('wrote', HERE / 'home.json')
