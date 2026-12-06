"""Makes cards.json: what the Streamlit app (chapterbox/model.py) does with flashcards, spaced reviews and the
difficulty rules, so tests/cards.test.ts can check the website does the same. Run from the repository's top folder:
    python web/tests/fixtures/cards_fixture.py
"""
import copy
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from chapterbox import model as M  # noqa: E402

HERE = Path(__file__).parent
out = {}

# ---- flashcard schedule: random grades from varied starting points ----
rnd = random.Random(7)
grading = []
for start in [{'iv': 0, 'ef': 2.5, 'n': 0}, {'iv': 5, 'ef': 2.5, 'n': 3}, {'iv': 2.5, 'ef': 1.3, 'n': 2}, {'iv': 40, 'ef': 3.1, 'n': 9},
              {}, {'iv': 1, 'ef': 1.35, 'n': 1}]:
    for _ in range(4):
        x = dict(start)
        grades = [rnd.choice([1, 2, 3, 4]) for _ in range(12)]
        steps = []
        day = '2026-12-05'
        for g in grades:
            M.grade_card(x, g, day)
            steps.append({'n': x['n'], 'iv': x['iv'], 'ef': x['ef'], 'due': x['due']})
            day = x['due']
        grading.append({'start': start, 'grades': grades, 'steps': steps})
out['grading'] = grading
out['next_iv'] = [{'card': c, 'gr': g, 'iv': M.next_iv(c, g)} for c in [{'iv': 0, 'ef': 2.5, 'n': 0}, {'iv': 6, 'ef': 2.2, 'n': 4}] for g in (1, 2, 3, 4)]

# ---- cards written in notes ----
notes = [
    'Key points\nQ: What is a vector?\nA: A quantity with size and direction\nspeed :: how fast, without direction\nQ: unanswered',
    'q. lower case question\na) its answer\nQ- dash\nA- dash answer\n  Q:   spaced   \n   A:  spaced answer  ',
    'Q: first\nQ: second replaces it\nA: answer to second\nA: stray answer',
    'x :: too short\nab :: two letters ok\nterm::no spaces\na :: b :: c\n:: nothing before',
    'Q: वेग क्या है?\nA: दिशा के साथ चाल\n电流 :: 电荷的流动\n🧪 emoji :: works',
    'Q: carriage\r\nA: returns\r\nword :: ' + 'x' * 20,
    'long ' + 'y' * 170 + ' :: too long a term\n' + 'z' * 160 + ' :: exactly 160',
    '',
]
out['notes'] = [{'text': t, 'cards': M.cards_from_notes(t)} for t in notes]

# ---- difficulty rules: the test backup, and a course of tricky titles ----
store = M.ensure(json.loads((HERE / '../../../tests/data/website_backup.json').read_text()))
diff = {}
for o in M.owners(store):
    diff[M.owner_key(o)] = {'with': M.rule_difficulty(store, o), 'bare': M.rule_difficulty(store, o, use_ratings=False)}
titles = ['Introduction to Graphs', 'Recap: trees and heaps', 'Problem 12 — DP', 'Question #7 practice', 'Optimizé structures',
          'intró', 'Graphé theory', '数学 intro', 'Hard-core', 'PYQs 2023', 'q5', 'Q 12 numericals', 'matrices', 'eigenvalues',
          'set up', 'setup', 'Three-phase circuits', 'Part 3', 'Whole video', 'what is a stack', 'basicsx', 'Example 40',
          'hw#3', 'bit manipulation', 'getting started', 'L2 - Linked lists', 'Fourier transforms', 'summary', 'Overview', 'Practice test']
syn = {'videos': [], 'courses': [{'id': 'PLsyn', 'title': 'Tricky titles', 'order': []}], 'stats': {}, 'settings': {}, 'currentId': None}
rnd = random.Random(3)
for i in range(0, len(titles), 3):
    y = f'syn{i:08d}'
    chs, t = [], 0
    for title in titles[i:i + 3]:
        chs.append({'start': t, 'title': title})
        t += rnd.choice([60, 300, 600, 1200, 2400, 5400])
    syn['videos'].append({'id': 'v' + y, 'ytId': y, 'title': f'Lecture {i // 3 + 1}: ' + titles[i], 'duration': t, 'chapters': chs,
                          'done': {}, 'notes': {}, 'course': 'PLsyn'})
    syn['courses'][0]['order'].append(y)
syn['videos'].append({'id': 'vsolo0000001', 'ytId': 'solo0000001', 'title': 'Recursion and backtracking', 'duration': 3000,
                      'chapters': [], 'done': {}, 'notes': {}})
syn['videos'][1]['rate'] = {'0': 3}
syn['videos'][2]['diffSet'] = {str(syn['videos'][2]['chapters'][1]['start']): 4.2}
M.ensure(syn)
for o in M.owners(syn):
    diff[M.owner_key(o)] = {'with': M.rule_difficulty(syn, o), 'bare': M.rule_difficulty(syn, o, use_ratings=False)}
out['difficulty'] = diff
out['synthetic'] = syn

# ---- spaced reviews ----
kinds = []
for rate in (None, 1, 2, 3):
    for star in (False, True):
        for d in (2.5, 3.49, 3.5, 4.8):
            v = {'rate': {'k': rate} if rate else {}, 'stars': {'k': True} if star else {}}
            kinds.append({'rate': rate, 'star': star, 'd': d, 'kind': M.review_kind(v, 'k', d)})
out['review_kind'] = kinds
flows = []
for kind in ('h', 'm'):
    for answers in ([True] * 6, [True, False, True, True, True, True, True], [False, False, True]):
        s = {'settings': {}}
        v = {'id': 'v1', 'done': {'k': True}}
        M.schedule_review(s, v, 'k', kind, '2026-12-05')
        steps = [copy.deepcopy(v['rev'])]
        day = v['rev']['k']['due']
        for ok in answers:
            if 'k' not in v['rev']:
                break
            res = M.reviewed(v, 'k', ok, day)
            steps.append({'res': res, 'rev': copy.deepcopy(v['rev'])})
            day = v['rev']['k']['due'] if 'k' in v['rev'] else day
        flows.append({'kind': kind, 'answers': answers, 'steps': steps})
out['review_flows'] = flows

# ---- Anki export ----
s = M.ensure(M.empty_store())
s['courses'].append({'id': 'PLx', 'title': 'Signals  and\tSystems: a very long course title that goes on', 'order': ['yyyyyyyyyy1']})
s['videos'].append({'id': 'vyyyyyyyyyy1', 'ytId': 'yyyyyyyyyy1', 'title': 'L1', 'duration': 600, 'chapters': [], 'done': {}, 'notes': {}, 'course': 'PLx'})
s['videos'].append({'id': 'vsolo', 'ytId': 'solo', 'title': 'Solo "quoted" video', 'duration': 600, 'chapters': [], 'done': {}, 'notes': {}})
s['cards'] = [{'id': 'k1', 'v': 'vyyyyyyyyyy1', 'k': '0', 'q': 'What is "x"?', 'a': 'line one\nline two, with comma'},
              {'id': 'k2', 'v': 'vsolo', 'k': '0', 'q': 'Q2', 'a': 'A2'},
              {'id': 'k3', 'v': 'vgone', 'k': '0', 'q': 'orphan', 'a': 'card'}]
out['csv'] = {'store': s, 'csv': M.cards_csv(s)}

(HERE / 'cards.json').write_text(json.dumps(out, ensure_ascii=False, indent=None, separators=(',', ':')) + '\n')
print('wrote', HERE / 'cards.json', (HERE / 'cards.json').stat().st_size, 'bytes')
