"""⏪ Restoring an earlier copy, 🔎 one search over chapters, notes and flashcards, and 🗓 the Sunday weekly review."""
import datetime as dt
import json
import os

import pytest
from streamlit.testing.v1 import AppTest

from chapterbox import coach as C
from chapterbox import model as M
from chapterbox import search as Q
from chapterbox import storage as ST
from chapterbox import weekly as WK
from tests.fixtures import at, build, history
from tests.test_storage import FakeGitHub

HARNESS = os.path.join(os.path.dirname(__file__), 'app_harness.py')
SUNDAY_6PM = at(2026, 12, 13, 18, 0)


def seeded():
    s, _ = build('evening_learner')
    return M.ensure(s)


# ---------------- ⏪ earlier copies ----------------
def test_the_laptop_file_keeps_one_copy_a_day_and_brings_it_back(tmp_path):
    path = tmp_path / 'data.json'
    ls = ST.LocalStorage(str(path))
    s = seeded()
    ls.load()
    ls.save(s)
    assert ls.history() == []                                   # first day: nothing earlier yet
    yesterday = (dt.datetime.now() - dt.timedelta(days=1)).timestamp()
    os.utime(path, (yesterday, yesterday))                      # the file was last written yesterday
    s['videos'].pop(0)                                          # …and today a lecture is deleted by mistake
    ls.save(s)
    ls.save(s)                                                  # later saves today don't make more copies
    h = ls.history()
    assert len(h) == 1 and h[0]['day'] == dt.date.fromtimestamp(yesterday).isoformat()
    old = ls.load_version(h[0]['ref'])
    assert len(old['videos']) == len(s['videos']) + 1
    with pytest.raises(ST.StorageError):
        ls.load_version('../../etc/passwd')


def test_only_the_newest_30_copies_are_kept(tmp_path):
    ls = ST.LocalStorage(str(tmp_path / 'data.json'))
    ls.save(seeded())
    for i in range(35):
        ls.snapshot(f'2026-10-{i + 1:02d}')
        f = os.path.join(ls.folder, f'2026-10-{i + 1:02d}.json')
        os.utime(f, (1_700_000_000 + i, 1_700_000_000 + i))
    assert len(ls.history()) == 30


class Revisions(FakeGitHub):
    """The gist's history as GitHub lists it, and any revision by its id."""
    def get(self, url, headers=None, timeout=None):
        if '/commits?per_page=100' in url:
            self.calls.append(('GET', url, headers))
            page = int(url.split('page=')[-1])
            revs = [{'version': v, 'committed_at': t} for v, t in reversed(self.revs)]
            return self.R(200, revs[(page - 1) * 100: page * 100])
        tail = url.rsplit('/', 1)[-1]
        if tail.startswith('v') and len(tail) == 4:
            self.calls.append(('GET', url, headers))
            i = [v for v, _ in self.revs].index(tail)
            return self.R(200, {'files': {n: {'content': c} for n, c in self.old[i].items()}})
        return super().get(url, headers, timeout)


def test_the_gist_lists_its_revisions_and_reads_any_of_them():
    gh = Revisions()
    g = ST.GistStorage('t', 'g1', session=gh)
    g.load()
    s = seeded()
    g.save(s)
    first = len(s['videos'])
    for _ in range(3):
        s['videos'].pop()
        g.save(s)
    h = g.history()
    assert [x['ref'] for x in h] == ['v004', 'v003', 'v002', 'v001']
    assert len(g.load_version('v001')['videos']) == first


def test_one_copy_per_earlier_day_and_the_last_few_of_today():
    tz = dt.timezone(dt.timedelta(hours=5, minutes=30))
    items = [{'ref': r, 'when': w} for r, w in [
        ('a', '2026-12-13T12:00:00Z'), ('b', '2026-12-13T10:00:00Z'), ('c', '2026-12-13T01:00:00Z'),   # today in India
        ('d', '2026-12-12T17:00:00Z'),                                                                  # 12 Dec, 22:30 IST: still the 12th
        ('e', '2026-12-12T09:00:00Z'), ('f', '2026-12-10T09:00:00Z')]]
    got = ST.day_copies(items, tz, '2026-12-13')
    assert [(x['ref'], x['day']) for x in got] == [('b', '2026-12-13'), ('c', '2026-12-13'), ('d', '2026-12-12'), ('f', '2026-12-10')]
    assert got[2]['time'] == '22:30'


def test_summary_counts_what_a_copy_holds():
    s = seeded()
    v = s['videos'][0]
    c = M.chapters(s, v)[0]
    v['done'][c['key']] = True
    v['notes'][c['key']] = 'limits'
    s['stats']['2026-12-01'] = {'s': 600, 'c': 1}
    x = ST.summary(s)
    assert (x['done'], x['notes'], x['days'], x['last']) == (1, 1, 1, '2026-12-01')


def test_restore_in_the_app_puts_the_copy_back_and_keeps_todays(tmp_path, monkeypatch):
    path = tmp_path / 'chapterbox_data.json'
    monkeypatch.setenv('CHAPTERBOX_DATA', str(path))
    s = seeded()
    path.write_text(json.dumps(s))
    ls = ST.LocalStorage(str(path))
    ls.snapshot('2026-12-12')                                   # how it was at the end of Saturday
    small = dict(s, videos=s['videos'][:3])
    path.write_text(json.dumps(small))                          # then most lectures were lost
    a = AppTest.from_file(HARNESS, default_timeout=90)
    a.session_state['_page'] = 'settings'
    a.session_state['_clock'] = SUNDAY_6PM
    a.run()
    next(b for b in a.button if 'Show earlier copies' in b.label).click().run()
    assert not a.exception, a.exception
    assert 'Yesterday (12 Dec), end of the day' in a.selectbox(key='restore_pick').options
    btn = next(b for b in a.button if 'Restore this copy' in b.label)
    assert btn.disabled
    a.checkbox(key='restore_ok').check().run()
    next(b for b in a.button if 'Restore this copy' in b.label).click().run()
    assert not a.exception, a.exception
    assert len(json.loads(path.read_text())['videos']) == len(s['videos'])
    kept = {x['ref'] for x in ls.history()}
    assert '2026-12-13 before restore' in kept                  # what was there before can be brought back too
    assert len(ls.load_version('2026-12-13 before restore')['videos']) == 3


# ---------------- 🔎 search ----------------
def test_search_finds_chapters_notes_and_cards_with_all_words():
    s = seeded()
    cs = next(v for v in s['videos'] if v.get('chapters'))
    chs = M.chapters(s, cs)
    cs['notes'][chs[1]['key']] = 'Arrays are stored next to each other in memory. Binary search needs a sorted array.'
    M.add_cards(s, cs, chs[2]['key'], [{'q': 'What does malloc return?', 'a': 'A pointer to the new memory'}], 'notes', '2026-12-08', 1765180000000)
    got = Q.search(s, 'SORTED binary')
    assert [r['kind'] for r in got] == ['note'] and 'sorted array' in got[0]['text']
    got = Q.search(s, 'malloc')
    assert got[0]['kind'] == 'card' and got[0]['a'] == 'A pointer to the new memory' and got[0]['key'] == chs[2]['key']
    got = Q.search(s, 'memory')
    assert {r['kind'] for r in got} == {'note', 'card'}
    got = Q.search(s, 'week 2 part 3')                          # a chapter name
    assert got and got[0]['kind'] == 'chapter' and got[0]['title'] == '4. Week 2 part 3'
    assert Q.search(s, 'calculus lecture 12')[0]['title'] == 'Calculus 1 Lecture 12'
    assert Q.search(s, 'memory', {'card'}) and all(r['kind'] == 'card' for r in Q.search(s, 'memory', {'card'}))
    assert Q.search(s, '   ') == [] and Q.search(s, 'zzqx') == []


def test_search_covers_your_own_material():
    s = seeded()
    c = M.new_material(s, 'HC Verma', 'book', M.parse_topics('Kinematics 60\nNewton laws of motion 90'), 1765180000000)
    v = M.course_videos(s, c)[1]
    v['notes']['0'] = 'Second law: F = ma'
    got = Q.search(s, 'newton')
    assert got[0]['title'].startswith('Newton laws of motion') and got[0]['self'] and got[0]['where'] == 'HC Verma'
    assert Q.search(s, 'f = ma')[0]['kind'] == 'note'


def test_long_notes_show_the_part_that_matched():
    text = 'x ' * 300 + 'the important bit about entropy ' + 'y ' * 300
    sn = Q.snippet(text, ['entropy'])
    assert 'entropy' in sn and sn.startswith('…') and sn.endswith('…') and len(sn) <= 162


def test_the_search_page_finds_and_opens_a_chapter(tmp_path, monkeypatch):
    path = tmp_path / 'chapterbox_data.json'
    monkeypatch.setenv('CHAPTERBOX_DATA', str(path))
    s = seeded()
    v = next(x for x in s['videos'] if x.get('chapters'))
    v['notes'][M.chapters(s, v)[1]['key']] = 'pointers and arrays'
    path.write_text(json.dumps(s))
    a = AppTest.from_file(HARNESS, default_timeout=90)
    a.session_state['_page'] = 'search'
    a.session_state['_clock'] = SUNDAY_6PM
    a.run()
    a.text_input(key='search_q').input('pointers arrays').run()
    assert not a.exception, a.exception
    assert any('pointers and arrays' in m.value for m in a.markdown)
    next(b for b in a.button if 'Open' in b.label).click().run()
    assert not a.exception, a.exception
    assert a.session_state['watch']['vid'] == v['id'] and a.session_state['watch']['key'] == M.chapters(s, v)[1]['key']


# ---------------- 🗓 the weekly review ----------------
def test_the_week_runs_monday_to_sunday():
    assert WK.week_of('2026-12-13') == [f'2026-12-{d:02d}' for d in range(7, 14)]
    assert WK.week_of('2026-12-07')[0] == '2026-12-07' and WK.week_of('2026-12-10')[-1] == '2026-12-13'


def test_weekly_review_counts_the_week_finds_what_slipped_and_whats_next():
    s = seeded()
    history(s, days=21, end='2026-12-13')
    key = 'c:PLcalc1'
    s['stats']['2026-12-09'] = {'s': 0, 'c': 0}                 # a lost Wednesday
    s['stats']['2026-12-10'] = {'s': 1800, 'c': 1, 'o': {key: 1800}}
    s['py']['plans'] = {'2026-12-10': {'sessions': [{'id': 'x', 's': key, 'len': 7200, 'rev': False}]}}
    s['py']['ddays'] = [{'id': 'd1', 't': 'Midterm', 'd': '2026-12-16'}]
    t = C.today_plan(s, SUNDAY_6PM)
    f = C.future(s, SUNDAY_6PM, None, t)
    r = WK.review(s, '2026-12-13', C.days_from(s, t, f, 14), C.status(s, t, f))
    week = [f'2026-12-{d:02d}' for d in range(7, 14)]
    assert r['total'] == sum(M.studied(s['stats'].get(d)) for d in week)
    assert r['last_total'] == sum(M.studied(s['stats'].get(M.add_days(d, -7))) for d in week)
    calc = next(x for x in r['behind'] if x['key'] == key)
    assert calc['planned'] == 7200 and calc['short'] >= 5400 - 1
    assert '2026-12-09' in r['missed']
    n = r['next']
    assert (n['from'], n['to']) == ('2026-12-14', '2026-12-20')
    assert n['total'] > 0 and n['sessions'] > 0
    assert {'k': '2026-12-16', 'title': 'Midterm'} in n['dates']
    assert any(x['title'] == 'Deadline: CS50x 2026' for x in n['dates'])     # CS50's deadline is 15 Dec


def test_mid_week_the_review_counts_only_the_days_so_far():
    s = seeded()
    s['stats']['2026-12-14'] = {'s': 3600, 'c': 2}
    s['stats']['2026-12-15'] = {'s': 1200, 'c': 0}
    r = WK.review(s, '2026-12-15')
    assert [d['k'] for d in r['days']] == ['2026-12-14', '2026-12-15'] and r['total'] == 4800 and r['chapters'] == 2


@pytest.mark.parametrize('clock,shown', [(SUNDAY_6PM, True), (at(2026, 12, 10, 18, 0), False)])
def test_home_shows_the_review_on_sundays(tmp_path, monkeypatch, clock, shown):
    path = tmp_path / 'chapterbox_data.json'
    monkeypatch.setenv('CHAPTERBOX_DATA', str(path))
    s = seeded()
    history(s, days=14, end='2026-12-13')
    path.write_text(json.dumps(s))
    a = AppTest.from_file(HARNESS, default_timeout=90)
    a.session_state['_page'] = 'home'
    a.session_state['_clock'] = clock
    a.run()
    assert not a.exception, a.exception
    assert any('Your week in review' in e.label for e in a.expander) == shown
    if shown:
        assert any('Coming next week' in m.value for m in a.markdown)


def test_the_coach_page_has_the_review_any_day(tmp_path, monkeypatch):
    path = tmp_path / 'chapterbox_data.json'
    monkeypatch.setenv('CHAPTERBOX_DATA', str(path))
    path.write_text(json.dumps(seeded()))
    a = AppTest.from_file(HARNESS, default_timeout=90)
    a.session_state['_page'] = 'coach'
    a.session_state['_clock'] = at(2026, 12, 10, 18, 0)
    a.run()
    assert not a.exception, a.exception
    assert any('Coming next week' in m.value for m in a.markdown)
