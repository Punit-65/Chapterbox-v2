"""Makes watch.json: what the Streamlit app's ▶ Watch page works out (chapterbox/ui/watch.py): the chapter to open in a
lecture, the chapters before and after one (across lectures), the chapter list beside the player and the playlists with
their lectures, so tests/watch.test.ts can check the website does the same. Run from the repository's top folder:
    python web/tests/fixtures/watch_fixture.py
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from chapterbox import model as M  # noqa: E402
from chapterbox.ui import watch as W  # noqa: E402

HERE = Path(__file__).parent
s = M.ensure(json.loads((HERE / '../../../tests/data/website_backup.json').read_text()))


class Rules:
    """The website has no 🤖 Insights yet, so a chapter's difficulty comes from the title rules (model.rule_difficulty)."""

    @staticmethod
    def difficulty(store, v, c):
        return M.rule_difficulty(store, M.owner_of(store, v)).get(f"{v['id']}:{c['key']}", 2.5)


def vid(id_, yt, title, duration, chapters=None, **more):
    v = {'id': id_, 'ytId': yt, 'title': title, 'duration': duration, 'chapters': chapters, 'done': {}, 'notes': {},
         'lastChapter': 0, 'lastTime': 0, 'added': 1793728915771}
    v.update(more)
    return v


# What the backup lacks: a single video with chapters (some done, ⭐, 📝 and ❓ marks, one ❓ already cleared), one that
# plays whole although it has chapters, one with chapters but no length, and your own 📖 material (never on Watch).
s['videos'] += [
    vid('idsingle', 'ysingle', 'Linear algebra in one go', 300, [{'start': 60, 'title': 'Vectors'}, {'start': 0, 'title': 'Intro'},
        {'start': 200, 'title': 'Practice problem 12'}], done={'60': True}, stars={'200': True}, notes={'0': 'hi'},
        doubts=[{'t': 70, 'q': 'why?'}, {'t': 210, 'q': 'ok now', 'ok': True}, 'junk'], reach={'0': 30, '200': 98}),
    vid('idwhole', 'ywhole', 'Physics revision', 4000, [{'start': 0, 'title': 'A'}, {'start': 900, 'title': 'B'}], whole=True,
        reach={'w': 3990}),
    vid('idnolen', 'ynolen', 'Mystery lecture', 0, [{'start': 0, 'title': 'Start'}, {'start': 500, 'title': ''}]),
    vid('idself', '', 'My notes', 0, None, kind='self'),
]
cs50 = next(v for v in s['videos'] if v['id'] == 'idv0000000097')        # CS50 lecture 2: nothing done yet
cs50['stars'] = {'1800': True}
cs50['notes'] = {'300': 'pointers!', '3000': ''}
cs50['reach'] = {'0': 120}
cs50['doubts'] = [{'t': 3000, 'q': 'at the very start'}, {'t': 9200, 'q': 'past the end'}]
lec3 = next(v for v in s['videos'] if v['id'] == 'idv0000000099')
lec3['done'] = {'0': True, '300': True}
lec3['reach'] = {'1800': 7}

yt = [v for v in s['videos'] if not M.is_self(v)]
out = {'store_videos': s['videos'][-4:], 'store_patch': {
    'idv0000000097': {k: cs50[k] for k in ('stars', 'notes', 'reach', 'doubts')}, 'idv0000000099': {k: lec3[k] for k in ('done', 'reach')}}}

out['first_open'] = [{'vid': v['id'], 'key': W.first_open(s, v)[0]['key'], 'from': W.first_open(s, v)[1]} for v in yt]


def spot(x):
    return x and {'vid': x[0]['id'], 'key': x[1]['key']}


out['neighbours'] = [{'vid': v['id'], 'key': c['key'], 'prev': spot(W.neighbours(s, v, c)[0]), 'next': spot(W.neighbours(s, v, c)[1])}
                     for v in yt for c in M.chapters(s, v)]
out['chapters'] = [{'vid': v['id'], **W.chapter_data(s, v, M.chapters(s, v)[0], Rules)} for v in yt
                   if v['id'] in ('idv0000000095', 'idv0000000097', 'idv0000000099', 'idv0000000002', 'idsingle', 'idwhole', 'idnolen')
                   or v['id'] == 'idv0000000001']
out['lectures'] = W.lecture_data(s, cs50)

(HERE / 'watch.json').write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n')
print('wrote', HERE / 'watch.json')
