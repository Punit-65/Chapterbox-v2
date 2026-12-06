"""Makes search.json: what the Streamlit app's 🔎 Search (chapterbox/search.py) finds for some queries, so
tests/search.test.ts can check the website finds the same. Run from the repository's top folder:
    python web/tests/fixtures/search_fixture.py
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from chapterbox import model as M  # noqa: E402
from chapterbox import search as Q  # noqa: E402

HERE = Path(__file__).parent
store = M.ensure(json.loads((HERE / '../../../tests/data/website_backup.json').read_text()))

# what we add to the test backup (the TypeScript test adds the same)
cs = next(v for v in store['videos'] if v.get('chapters'))
chs = M.chapters(store, cs)
notes = [
    [cs['id'], chs[1]['key'], 'Arrays are stored next to each other in memory. Binary search needs a sorted array.'],
    [cs['id'], chs[2]['key'], 'x ' * 300 + 'the important bit about entropy and memory ' + 'y ' * 300],
    [store['videos'][0]['id'], '0', 'Limits: the value a function gets close to. 🧪 Lab notes with an emoji'],
]
for vid, key, text in notes:
    M.find_video(store, vid)['notes'][key] = text
material = M.new_material(store, 'HC Verma', 'book', M.parse_topics('Kinematics 60\nNewton laws of motion 90'), 1765180000000)
mv = M.course_videos(store, material)
mv[1]['notes']['0'] = 'Second law: F = ma'
cards = [
    {'id': 'k1', 'v': cs['id'], 'k': chs[2]['key'], 'q': 'What does malloc return?', 'a': 'A pointer to the new memory', 'due': '2026-12-08', 'iv': 0, 'ef': 2.5, 'n': 0},
    {'id': 'k2', 'v': mv[0]['id'], 'k': '0', 'q': 'Speed vs velocity', 'a': 'Velocity has a direction', 'due': '2026-12-08', 'iv': 0, 'ef': 2.5, 'n': 0},
    {'id': 'k3', 'v': 'vgone', 'k': '0', 'q': 'memory of a deleted lecture', 'a': 'skipped', 'due': '2026-12-08', 'iv': 0, 'ef': 2.5, 'n': 0},
    {'id': 'k4', 'v': store['videos'][0]['id'], 'k': '0', 'q': 'Memory MEMORY', 'a': 'case', 'due': '2026-12-08', 'iv': 0, 'ef': 2.5, 'n': 0},
]
store['cards'] = cards

queries = [['SORTED binary', None], ['malloc', None], ['memory', None], ['memory', ['card']], ['memory', ['note', 'chapter']],
           ['week 2 part 3', None], ['calculus lecture 12', None], ['   ', None], ['zzqx', None], ['newton', None], ['f = ma', None],
           ['lecture', None], ['entropy', None], ['intro', ['chapter']], ['🧪', None], ['speed', None], ['part', ['chapter']]]
out = {
    'notes': notes,
    'material': {'course': material, 'videos': mv},
    'cards': cards,
    'results': [{'q': q, 'kinds': k, 'found': Q.search(store, q, set(k) if k else None)} for q, k in queries],
    'snippet': Q.snippet('x ' * 300 + 'the important bit about entropy ' + 'y ' * 300, ['entropy']),
}
(HERE / 'search.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n')
print('wrote', HERE / 'search.json', (HERE / 'search.json').stat().st_size, 'bytes', [len(r['found']) for r in out['results']])
