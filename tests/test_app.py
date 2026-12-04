"""The app itself, run by Streamlit's test runner: every page opens, setting up the coach works, and a study session is saved."""
import copy
import datetime as dt
import json
import os

import pytest
from streamlit.testing.v1 import AppTest

from chapterbox import model as M
from chapterbox import storage as ST
from tests.fixtures import at, build
from tests.test_storage import website_backup

HARNESS = os.path.join(os.path.dirname(__file__), 'app_harness.py')
PAGES = ['home', 'watch', 'coach', 'insights', 'courses', 'settings']
THURSDAY_4PM = at(2026, 12, 3, 16, 0)


@pytest.fixture
def data_file(tmp_path, monkeypatch):
    path = tmp_path / 'chapterbox_data.json'
    monkeypatch.setenv('CHAPTERBOX_DATA', str(path))
    return path


def write(path, store):
    path.write_text(json.dumps(store), encoding='utf-8')


def open_page(page, clock=THURSDAY_4PM, **state):
    a = AppTest.from_file(HARNESS, default_timeout=90)
    a.session_state['_page'] = page
    a.session_state['_clock'] = clock
    for k, v in state.items():
        a.session_state[k] = v
    a.run()
    return a


def text_of(a) -> str:
    parts = []
    for kind in ('title', 'header', 'subheader', 'markdown', 'caption', 'info', 'success', 'warning', 'error'):
        parts += [str(x.value) for x in getattr(a, kind)]
    parts += [b.label for b in a.button]
    return '\n'.join(parts)


def website_store():
    s = M.ensure(M.empty_store())
    ST.merge_backup(s, website_backup())
    return M.ensure(s)


@pytest.mark.parametrize('page', PAGES)
def test_every_page_opens_with_no_data(data_file, page):
    a = open_page(page)
    assert not a.exception, a.exception
    assert not data_file.exists() or json.loads(data_file.read_text())['videos'] == []


@pytest.mark.parametrize('page', PAGES)
def test_every_page_opens_with_the_website_data(data_file, page):
    write(data_file, website_store())
    a = open_page(page)
    assert not a.exception, a.exception
    assert not a.error, [e.value for e in a.error]


def test_the_coach_page_shows_today_the_week_and_deadline_chances(data_file):
    write(data_file, website_store())
    a = open_page('coach')
    t = text_of(a)
    assert 'Today · Thu 3 Dec' in t
    assert '▶ Start' in t                                                    # today's sessions can be started
    assert '🎯 Subjects & deadlines' in t and '📆 Next 7 days' in t and '📋 Week timetable' in t
    assert '🤖 Chances come from' in t
    saved = json.loads(data_file.read_text())
    assert saved['py']['today']['date'] == '2026-12-03'                      # today's plan is saved, so it stays the same after a reload
    first = [x['id'] for x in saved['py']['today']['sessions']]
    b = open_page('coach')
    assert not b.exception
    assert [x['id'] for x in json.loads(data_file.read_text())['py']['today']['sessions']] == first


def click(a, label):
    next(b for b in a.button if b.label == label).click().run()
    assert not a.exception, a.exception


def test_setting_up_the_coach_from_scratch_in_five_steps(data_file):
    s, _ = build('college_morning')
    s['settings'].pop('coach')
    write(data_file, M.ensure(s))
    a = open_page('coach')
    assert not a.exception, a.exception
    assert 'When do you sleep?' in text_of(a)
    a.time_input(key='cz_sl_wake_all').set_value(dt.time(8, 0)).run()            # a late riser
    a.time_input(key='cz_sl_bed_all').set_value(dt.time(0, 30)).run()            # who sleeps at 12:30 AM
    assert 'Study can happen **8:30 AM – 12:00 AM**' in text_of(a)
    click(a, 'Next →')
    assert "What's fixed in your week?" in text_of(a)
    assert [x.value for x in a.text_input] == ['College', 'IIT Madras classes']          # commitments you already had
    click(a, '🏋️ Gym')
    assert len(a.text_input) == 3
    click(a, 'Next →')
    assert 'How much do you want to study?' in text_of(a) and 'Free time' in str(a.dataframe[0].value.columns.tolist())
    click(a, 'Next →')
    assert 'What are you studying?' in text_of(a) and len(a.toggle) == 5
    click(a, '← Back')
    assert 'How much do you want to study?' in text_of(a)
    click(a, 'Next →')
    click(a, 'Next →')
    assert 'Here is your plan' in text_of(a)
    click(a, '✅ Make my plan')
    saved = json.loads(data_file.read_text())
    assert saved['settings']['coach']['on'] is True and len(saved['settings']['coach']['subjects']) == 5
    assert saved['settings']['sleep'] == {'on': True, 'wake': [480] * 7, 'bed': [1470] * 7, 'ready': 30, 'wind': 30}
    assert [r['t'] for r in saved['settings']['cal']['rules']] == ['College', 'IIT Madras classes', 'Gym']
    first = saved['py']['today']['sessions'][0]
    assert first['a'] >= 510                                                       # nothing before 8:30 AM
    assert 'Today · ' in text_of(a)


def test_changing_settings_later_uses_tabs_and_keeps_everything(data_file):
    write(data_file, website_store())
    a = open_page('coach')
    click(a, '⚙ Settings')
    t = text_of(a)
    assert 'When do you sleep?' in t and "What's fixed in your week?" in t and 'What are you studying?' in t   # every tab is there
    before = json.loads(data_file.read_text())['settings']['coach']
    click(a, '💾 Save')
    saved = json.loads(data_file.read_text())['settings']
    assert saved['sleep']['on'] is True
    assert saved['coach']['days'] == before['days'] and saved['coach']['subjects'] == {**before['subjects'], **{k: v for k, v in saved['coach']['subjects'].items() if k not in before['subjects']}}
    assert 'Today · ' in text_of(a)


def test_adding_something_to_today(data_file):
    write(data_file, website_store())
    a = open_page('coach')
    a.text_input[0].input('Cricket')
    a.time_input[0].set_value(dt.time(18, 0))
    a.time_input[1].set_value(dt.time(19, 30))
    click(a, '➕ Add to today')
    saved = json.loads(data_file.read_text())
    assert saved['settings']['dayEdit']['2026-12-03']['busy'] == [{'t': 'Cricket', 'a': 1080, 'b': 1170}]
    assert all(x['b'] <= 1080 - 10 or x['a'] >= 1170 + 10 for x in saved['py']['today']['sessions'])


def test_a_study_session_is_timed_saved_and_learned_from(data_file):
    write(data_file, website_store())
    a = open_page('coach')
    a.button(key=next(b.key for b in a.button if b.label == '▶ Start')).click().run()     # → opens the Watch page
    assert not a.exception, a.exception
    saved = json.loads(data_file.read_text())
    run = saved['py']['run']
    assert run and run['units']
    a2 = open_page('watch', watch={'vid': run['units'][0]['vid'], 'key': run['units'][0]['key'], 'from': run['units'][0]['from'], 'to': None})
    assert not a2.exception, a2.exception
    assert 'Studying for' in text_of(a2)
    a2.button(key=f"run_done_{run['id']}").click().run()
    assert 'How was it?' in text_of(a2)
    a2.button(key=f"rate_{run['id']}_2").click().run()                          # 😵 Hard
    assert not a2.exception, a2.exception
    saved = json.loads(data_file.read_text())
    assert saved['py']['run'] is None
    log = saved['py']['sessions'][-1]
    assert log['status'] == 'done' and log['rating'] == 3 and log['s'] == run['s']
    v = next(x for x in saved['videos'] if x['id'] == run['units'][0]['vid'])
    assert v['done'].get(str(run['units'][0]['key'])) and v['rate'][str(run['units'][0]['key'])] == 3
    assert (v.get('rev') or {}).get(str(run['units'][0]['key'])), 'a hard chapter comes back for review'
    assert saved['blk'][-1][2] >= 0                                            # the website learns from this sitting too


def test_insights_explains_what_was_learned(data_file):
    write(data_file, website_store())
    a = open_page('insights')
    assert not a.exception
    t = text_of(a)
    assert 'Your best 2-hour windows' in t                                    # 18 days of history: best times are learned
    assert 'Hundreds of possible futures' in t
    assert 'Coming up in the next 2 weeks' in t


def test_a_broken_data_file_is_never_overwritten(data_file):
    data_file.write_text('{"videos": [', encoding='utf-8')
    a = open_page('settings')
    assert not a.exception
    assert any("couldn't be loaded" in e.value for e in a.error)
    open_page('coach')
    assert data_file.read_text(encoding='utf-8') == '{"videos": ['


def test_going_online_makes_the_private_gist_for_you(data_file, monkeypatch):
    made = {}
    monkeypatch.setattr(ST.GistStorage, 'create', classmethod(lambda cls, token, session=None: 'gist123'))
    monkeypatch.setattr(ST.GistStorage, 'save', lambda self, store: made.update(id=self.gist_id, token=self.token, videos=len(store['videos'])))
    write(data_file, website_store())
    a = AppTest.from_file(HARNESS, default_timeout=90)
    a.secrets['storage'] = {'github_token': 'tok'}
    a.session_state['_page'] = 'settings'
    a.session_state['_clock'] = THURSDAY_4PM
    a.run()
    next(b for b in a.button if b.label == 'Create my private gist').click().run()
    assert not a.exception, a.exception
    assert made == {'id': 'gist123', 'token': 'tok', 'videos': 76}            # your data is copied into it
    assert any('gist_id = "gist123"' in c.value for c in a.code)


# ---------------- chapters: the 📥 bookmark, adding playlists, splitting ----------------
from chapterbox import youtube as Y
from tests import fake_youtube as FY


def grab_code(data: dict) -> str:
    import base64, zlib
    co = zlib.compressobj(9, zlib.DEFLATED, -15)
    return base64.urlsafe_b64encode(co.compress(json.dumps(data).encode()) + co.flush()).decode().rstrip('=')


def test_the_bookmark_link_adds_lectures_with_their_chapters(data_file):
    write(data_file, M.ensure(M.empty_store()))
    data = {'p': {'id': FY.PLAYLIST, 't': 'Calculus 1 (Fake Prof)'}, 'bv': 2,
            'v': [{'y': vid, 't': t, 'd': d, 'c': [[s, n] for s, n in chs]} for vid, (t, d, chs) in FY.LECTURES.items()]}
    a = AppTest.from_file(HARNESS, default_timeout=90)
    a.session_state['_page'] = 'courses'
    a.session_state['_clock'] = THURSDAY_4PM
    a.query_params['addz'] = grab_code(data)
    a.run()
    assert not a.exception, a.exception
    assert any('Added **Calculus 1 (Fake Prof)**: 3 lectures · 2 with YouTube\'s chapters, 1 had none, so I split it into parts' in x.value for x in a.success)
    saved = json.loads(data_file.read_text())
    assert [len(v['chapters']) for v in saved['videos']] == [4, 4, 3]           # lecture 2: 80 min → 4 parts of 20 min
    a.run()                                                                   # the link is used once, never imported twice
    assert len(json.loads(data_file.read_text())['videos']) == 3


def test_adding_a_playlist_reads_chapters_or_says_youtube_blocked_it(data_file, monkeypatch):
    class R:
        def __init__(self, text):
            self.text, self.status_code = text, 200
    blocked = {'on': False}
    monkeypatch.setattr(Y.requests, 'get', lambda url, **kw: R(FY.playlist_page() if 'playlist' in url else FY.watch_page(url.split('v=')[1][:11], blocked=blocked['on'])))
    monkeypatch.setattr(Y, '_ydl', lambda flat: (_ for _ in ()).throw(RuntimeError('Sign in to confirm you’re not a bot')))
    monkeypatch.setattr(Y.time, 'sleep', lambda s: None)
    write(data_file, M.ensure(M.empty_store()))
    a = open_page('courses')
    a.text_input(key='add_url').input(f'https://www.youtube.com/playlist?list={FY.PLAYLIST}').run()
    click(a, '➕ Add')
    assert any("2 with YouTube's chapters, 1 had none, so I split it into parts" in x.value for x in a.success)
    blocked['on'] = True
    write(data_file, M.ensure(M.empty_store()))
    b = open_page('courses')
    b.text_input(key='add_url').input(f'https://www.youtube.com/playlist?list={FY.PLAYLIST}').run()
    click(b, '➕ Add')
    t = '\n'.join(x.value for x in b.success)
    assert "3 I couldn't check (YouTube blocked the server)" in t and 'Use the 📥 Grab chapters bookmark below' in t
    b.text_input(key='add_url').input('https://youtu.be/calcLect001').run()
    click(b, '➕ Add')
    assert any("didn't let this online app read that video" in x.value for x in b.error)


def test_splitting_lectures_that_have_no_chapters(data_file):
    s = M.ensure(M.empty_store())
    Y.import_lectures(s, {'p': {'id': 'PLx', 't': 'Calc'}, 'v': [{'y': 'calcLect002', 't': 'L2', 'd': 4800, 'c': []}, {'y': 'calcLect001', 't': 'L1', 'd': 600, 'c': []}]})
    s['videos'][0]['done'] = {'0': True}
    write(data_file, s)
    a = open_page('courses')
    assert any('2 lectures have no chapters' in x.value for x in a.caption)
    click(a, '✂️ Split into 20-min parts')
    saved = json.loads(data_file.read_text())
    assert [len(v['chapters']) for v in saved['videos']] == [4, 1]
    assert saved['videos'][0]['done'] == {'0': True, '1200': True, '2400': True, '3600': True}   # a finished lecture stays finished


def test_splitting_from_the_watch_page(data_file):
    s = M.ensure(M.empty_store())
    Y.import_lectures(s, {'p': None, 'v': [{'y': 'calcLect003', 't': 'L3', 'd': 6000, 'c': []}]})
    write(data_file, s)
    a = open_page('watch', watch={'vid': s['videos'][0]['id'], 'key': '0', 'from': 0, 'to': None})
    assert any('This lecture has no chapters' in x.value for x in a.caption)
    click(a, '✂️ Split into 20-min parts')
    assert len(json.loads(data_file.read_text())['videos'][0]['chapters']) == 5


# ---------------- ▶ Watch, like the website ----------------
def test_the_watch_page_plays_one_chapter_at_a_time(data_file):
    write(data_file, website_store())
    a = open_page('watch')
    assert not a.exception, a.exception
    labels = [b.label for b in a.button]
    assert all(x in labels for x in ('⏮ Prev', '↺ Restart', '☆ Revise', 'Mark done', 'Next ⏭'))
    title = next(m.value for m in a.markdown if m.value.startswith('#### '))
    click(a, 'Mark done')                                                     # ticks it and moves on (auto-play next is on)
    saved = json.loads(data_file.read_text())
    v = next(x for x in saved['videos'] if x['id'] == saved['currentId'])
    assert v['done'], 'the chapter is done'
    assert next(m.value for m in a.markdown if m.value.startswith('#### ')) != title
    click(a, '☆ Revise')
    assert '★ Revise' in [b.label for b in a.button]
    a.toggle(key='w_auto').set_value(False).run()
    assert json.loads(data_file.read_text())['py']['autonext'] is False
