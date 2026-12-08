"""The app itself, run by Streamlit's test runner: every page opens, setting up the coach works, and a study session is saved."""
import datetime as dt
import json
import os

import pytest
from streamlit.testing.v1 import AppTest

from chapterbox import coach as C
from chapterbox import model as M
from chapterbox import storage as ST
from tests.fixtures import at, build
from tests.test_storage import website_backup

HARNESS = os.path.join(os.path.dirname(__file__), 'app_harness.py')
PAGES = ['home', 'watch', 'self', 'coach', 'insights', 'courses', 'search', 'friends', 'settings']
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


def board_of(a) -> dict:
    """What 🏠 Home's board (a JavaScript component) was given to show."""
    return json.loads(a.get('bidi_component')[0].proto.json)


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
    u0 = run['units'][0]
    v0 = next(x for x in saved['videos'] if x['id'] == u0['vid'])
    v0.setdefault('reach', {})[str(u0['key'])] = u0['to']                     # the player saw its first part watched to the end
    write(data_file, saved)
    a2 = open_page('watch', watch={'vid': u0['vid'], 'key': u0['key'], 'from': u0['from'], 'to': None})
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
    for u in run['units'][1:]:                                                 # the parts it didn't get to stay to do
        assert not next(x for x in saved['videos'] if x['id'] == u['vid'])['done'].get(str(u['key']))
    assert saved['blk'][-1][2] >= 0                                            # the website learns from this sitting too


def test_a_timer_left_running_while_you_were_away_counts_what_really_played(data_file):
    write(data_file, website_store())
    a = open_page('coach')
    a.button(key=next(b.key for b in a.button if b.label == '▶ Start')).click().run()
    saved = json.loads(data_file.read_text())
    run = saved['py']['run']
    u0 = run['units'][0]
    v0 = next(x for x in saved['videos'] if x['id'] == u0['vid'])
    v0.setdefault('reach', {})[str(u0['key'])] = u0['from'] + 600              # 10 minutes of it watched…
    run['start'] -= 3 * 3600                                                   # …in a timer left running for 3 hours
    run['played'] = 600
    write(data_file, saved)
    a2 = open_page('watch', watch={'vid': u0['vid'], 'key': u0['key'], 'from': u0['from'], 'to': None})
    a2.button(key=f"run_done_{run['id']}").click().run()
    t = text_of(a2)
    assert 'You watched 10:00 of its' in t and 'Only that counts: the rest stays to do' in t
    assert 'The timer ran 3h 0m but the video played only 10m, so this counts 20 min' in t
    assert a2.number_input(key=f"rate_min_{run['id']}").value == 20
    a2.button(key=f"rate_{run['id']}_1").click().run()                          # 😐 OK
    assert not a2.exception, a2.exception
    saved = json.loads(data_file.read_text())
    log = saved['py']['sessions'][-1]
    assert log['elapsed'] == 1200 and log['video'] == 600 and not next(x for x in saved['videos'] if x['id'] == u0['vid'])['done'].get(str(u0['key']))
    sd = saved['stats'][log['day']]
    assert sd['s'] == 600 and sd['x'] == 600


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
    monkeypatch.setattr(Y, '_http_get', lambda url, **kw: R(FY.playlist_page() if 'playlist' in url else FY.watch_page(url.split('v=')[1][:11], blocked=blocked['on'])))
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
    s = website_store()
    write(data_file, s)
    done_before = sum(len(v['done']) for v in s['videos'])
    a = open_page('watch')
    assert not a.exception, a.exception
    labels = [b.label for b in a.button]
    assert all(x in labels for x in ('⏮ Prev', '↺ Restart', '☆ Revise', 'Mark done', 'Next ⏭'))
    title = next(m.value for m in a.markdown if m.value.startswith('#### '))
    click(a, 'Mark done')                                                     # ticks it and moves on (auto-play next is on)
    saved = json.loads(data_file.read_text())
    assert sum(len(v['done']) for v in saved['videos']) == done_before + 1, 'the chapter is done'
    assert next(m.value for m in a.markdown if m.value.startswith('#### ')) != title
    click(a, '☆ Revise')
    assert '★ Revise' in [b.label for b in a.button]
    a.toggle(key='w_auto').set_value(False).run()
    saved = json.loads(data_file.read_text())
    assert saved['py']['autonext'] is False and saved['settings']['autoNext'] is False     # the website's setting too


# ---------------- fixes: ❓ marks, deleting, late events, titles, the password ----------------
def _watching(s):
    """The lecture and chapter the Watch page opens (where you were)."""
    v = M.find_video(s, s.get('currentId')) or s['videos'][0]
    c = next((x for x in M.chapters(s, v) if not v['done'].get(x['key'])), M.chapters(s, v)[0])
    return v, c


def test_confusing_moments_can_be_revisited_explained_cleared_and_deleted(data_file):
    s = website_store()
    v, c = _watching(s)
    v['doubts'] = [{'t': c['start'] + 95, 'q': ''}, {'id': 'qold', 't': c['start'] + 20, 'at': 1, 'ok': 2, 'note': 'got it'}]
    write(data_file, s)
    a = open_page('watch')
    assert not a.exception, a.exception
    assert any(e.label == '❓ Confusing moments in this chapter (1)' for e in a.expander)
    assert [b.label for b in a.button if b.key and b.key.startswith('dq_go_')] == ['⏱ 1:35', '⏱ 0:20']     # open ones first, chapter time
    box = next(t for t in a.text_input if t.key and t.key.startswith('dq_note_') and not t.disabled)
    box.input('Why does the limit exist here?').run()
    saved = json.loads(data_file.read_text())
    d = next(x for x in M.find_video(saved, v['id'])['doubts'] if x['t'] == c['start'] + 95)
    assert d['note'] == 'Why does the limit exist here?' and 'q' not in d                      # the website's field
    a.button(key=next(b.key for b in a.button if b.key and b.key.startswith('dq_ok_') and b.label == '✓')).click().run()
    assert all(x.get('ok') for x in M.find_video(json.loads(data_file.read_text()), v['id'])['doubts'])
    assert any(e.label == '❓ Confusing moments in this chapter' for e in a.expander)
    a.button(key=next(b.key for b in a.button if b.key and b.key.startswith('dq_del_'))).click().run()
    assert len(M.find_video(json.loads(data_file.read_text()), v['id'])['doubts']) == 1
    a.button(key=next(b.key for b in a.button if b.key and b.key.startswith('dq_go_'))).click().run()
    assert not a.exception, a.exception


def test_long_lectures_with_no_chapters_get_an_offer_to_split_them(data_file):
    s = website_store()
    whole = [v for v in s['videos'] if not v.get('chapters') and (v.get('duration') or 0) > 1800]
    assert whole                                                            # the website's backup has some
    s['videos'][s['videos'].index(whole[0])]['done'] = {'0': True}          # one you already finished
    write(data_file, s)
    a = open_page('courses')
    assert not a.exception, a.exception
    assert any(f'{len(whole)} long lectures have no chapters' in m.value for m in a.markdown)
    a.button(key='split_all').click().run()
    assert not a.exception, a.exception
    saved = json.loads(data_file.read_text(encoding='utf-8'))
    got = {v['id']: v for v in saved['videos']}
    assert all(len(got[v['id']]['chapters']) > 1 for v in whole)
    first = got[whole[0]['id']]
    assert all(first['done'].get(str(c['start'])) for c in first['chapters'])  # the one you finished stays finished
    assert not any('long lecture' in m.value for m in a.markdown)            # and the offer is gone


def test_keeping_long_lectures_whole_stops_the_offer(data_file):
    write(data_file, website_store())
    a = open_page('courses')
    a.button(key='split_keep').click().run()
    assert not a.exception, a.exception
    assert not any('long lecture' in m.value for m in a.markdown)
    saved = json.loads(data_file.read_text(encoding='utf-8'))
    assert saved['py']['keep_whole'] and not any(v['chapters'] for v in saved['videos'] if v['id'] in saved['py']['keep_whole'])


def test_deleting_a_course_on_the_courses_page_cleans_up_after_it(data_file):
    s = website_store()
    key = next(k for k, x in s['settings']['coach']['subjects'].items() if k.startswith('c:'))
    write(data_file, s)
    a = open_page('courses')
    a.button(key=f'ed_x_{key}').click().run()
    a.button(key=f'ed_y_{key}').click().run()
    assert not a.exception, a.exception
    saved = json.loads(data_file.read_text())
    assert key not in saved['settings']['coach']['subjects'] and not M.find_owner(saved, key)
    assert not any(x['s'] == key for x in saved['py']['today']['sessions'])


def test_adding_something_that_runs_past_midnight(data_file):
    write(data_file, website_store())
    a = open_page('coach')
    a.text_input[0].input('Late show')
    a.time_input[0].set_value(dt.time(23, 0))
    a.time_input[1].set_value(dt.time(1, 0))
    click(a, '➕ Add to today')
    saved = json.loads(data_file.read_text())
    assert saved['settings']['dayEdit']['2026-12-03']['busy'] == [{'t': 'Late show', 'a': 1380, 'b': 60}]
    assert any('(past midnight)' in m.value for m in a.markdown)
    a.text_input[0].input('Oops')
    a.time_input[0].set_value(dt.time(17, 0))
    a.time_input[1].set_value(dt.time(16, 0))                                   # 23 hours "past midnight": surely a typo
    click(a, '➕ Add to today')
    assert any('The end should be after the start' in e.value for e in a.error)


def test_titles_with_html_or_markdown_characters_show_as_written(data_file):
    s = website_store()
    for c in s['courses']:
        c['title'] += ' #include <stdio.h> & *ptr* $5'
    write(data_file, s)
    a = open_page('home')
    assert not a.exception, a.exception
    subjects = board_of(a)['subjects']                     # the board gets them as they are and escapes them itself (checked in Chrome)
    assert any(x['title'].endswith(' #include <stdio.h> & *ptr* $5') for x in subjects)
    a = open_page('coach')
    assert any('&lt;stdio.h&gt;' in m.value for m in a.markdown if m.allow_html)


def test_the_password_works_with_any_characters_and_a_wrong_one_is_refused(data_file):
    write(data_file, website_store())
    a = AppTest.from_file(os.path.join(os.path.dirname(HARNESS), '..', 'app.py'), default_timeout=90)
    a.secrets['auth'] = {'password': 'पासवर्ड-🔑'}
    a.session_state['_clock'] = THURSDAY_4PM
    a.run()
    a.text_input[0].input('guess')
    a.button[0].click().run()
    assert not a.exception, a.exception
    assert any(e.value == 'Wrong password' for e in a.error)
    a.text_input[0].input('पासवर्ड-🔑')
    a.button[0].click().run()
    assert not a.exception, a.exception
    assert not a.error and a.session_state['authed']


def test_an_online_app_without_a_password_is_warned_about(data_file):
    from tests.test_storage import FakeGitHub
    gh = FakeGitHub(json.dumps(website_store()))
    a = open_page('settings', storage=ST.GistStorage('tok', 'g1', session=gh))
    assert not a.exception, a.exception
    assert any('This app has no password' in w.value for w in a.warning)


def test_online_saves_happen_in_the_background_and_a_failed_one_is_shown_and_tried_again(data_file):
    from tests.test_storage import FakeGitHub
    gh = FakeGitHub(json.dumps(website_store()))
    a = open_page('home', storage=ST.GistStorage('tok', 'g1', session=gh))
    assert not a.exception, a.exception
    sv = a.session_state['saver']
    assert sv.flush(10)
    assert json.loads(gh.files[ST.GIST_FILE])['py'].get('today')               # today's plan reached the gist
    sv.error = 'GitHub said 502'                                              # as if the last one failed
    a.run()
    assert any('Could not save your last change: GitHub said 502' in e.value for e in a.error)
    assert sv.flush(10) and sv.error is None


# ---------------- 📖 self study ----------------
def test_adding_your_own_material_and_studying_it(data_file):
    write(data_file, website_store())
    a = open_page('self')
    assert not a.exception, a.exception
    a.text_input(key='ss_m_title').input('NCERT Physics')
    a.text_area(key='ss_m_topics').input('Units — 45m\nMotion (1h 30m)\nVectors p. 52-80').run()
    assert '3 topics · about 4h 11m in all' in text_of(a)                    # 45 + 90 + 29 pages × 4 min
    a.button(key='ss_m_add').click().run()
    assert not a.exception, a.exception
    saved = json.loads(data_file.read_text())
    o = M.materials(saved)[0]
    assert o['title'] == 'NCERT Physics' and [v['title'] for v in M.course_videos(saved, o)] == ['Units', 'Motion', 'Vectors']
    assert any(x['s'] == M.owner_key(o) for x in saved['py']['today']['sessions'] + saved['py']['today']['early']) or \
        M.owner_key(o) in {s['key'] for s in C.future(saved, THURSDAY_4PM, None, saved['py']['today'])['subs']}   # the coach plans it
    a.button(key=f"ss_next_{M.owner_key(o)}").click().run()                  # ⏱ Study next
    run = json.loads(data_file.read_text())['py']['run']
    assert run['self'] and run['units'][0]['vid'] == M.course_videos(saved, o)[0]['id']
    a.button(key=f"run_done_{run['id']}").click().run()
    assert a.segmented_control(key=f"fin_p_{run['id']}").value == 'part'    # a minute of a 45-minute topic: not finished yet…
    a.number_input(key=f"fin_m_{run['id']}").set_value(40).run()
    assert a.segmented_control(key=f"fin_p_{run['id']}").value == 'done'    # …but 40 minutes of it most likely is
    a.button(key=f"fin_save_{run['id']}").click().run()
    assert not a.exception, a.exception
    saved = json.loads(data_file.read_text())
    v = M.course_videos(saved, M.materials(saved)[0])[0]
    assert v['done'] == {'0': True} and saved['stats']['2026-12-03']['ss'] == 2400 and saved['py']['run'] is None
    a = open_page('courses')
    assert 'NCERT Physics' not in text_of(a) and 'is on the **Self study** page' in text_of(a)


def test_the_self_study_timer_with_a_gentle_start(data_file):
    write(data_file, website_store())
    a = open_page('self')
    a.button(key='ss_start5').click().run()
    run = json.loads(data_file.read_text())['py']['run']
    assert run['goal'] == 300 and run['self']
    assert '🌱 5 min:' in text_of(a)
    a.button(key=f"run_done_{run['id']}").click().run()
    a.selectbox(key=f"fin_k_{run['id']}").set_value('questions')
    a.text_input(key=f"fin_n_{run['id']}").input('Ex 4.2 done')
    a.button(key=f"fin_save_{run['id']}").click().run()
    saved = json.loads(data_file.read_text())
    rec = saved['py']['sessions'][-1]
    assert rec['self'] and rec['kind'] == 'questions' and rec['note'] == 'Ex 4.2 done' and rec['elapsed'] == 60   # (the clock is pinned: a minute at least)
    assert saved['stats']['2026-12-03']['sk'] == {'questions': 60}


def test_adding_time_you_already_studied_and_removing_it(data_file):
    write(data_file, website_store())
    a = open_page('self')
    a.number_input[next(i for i, x in enumerate(a.number_input) if x.label == 'Minutes')].set_value(35)
    next(b for b in a.button if b.label == '➕ Add it' and b.key != 'ss_m_add').click().run()
    assert not a.exception, a.exception
    saved = json.loads(data_file.read_text())
    assert saved['stats']['2026-12-03']['ss'] == 2100
    rec = saved['py']['sessions'][-1]
    a.button(key=f"ss_log_del_{rec['id']}").click().run()
    assert json.loads(data_file.read_text())['stats']['2026-12-03']['ss'] == 0


def test_flashcards_due_are_reviewed_like_on_the_website(data_file):
    s = website_store()
    v = next(x for x in s['videos'] if M.chapters(s, x))
    c = M.chapters(s, v)[0]
    M.add_cards(s, v, c['key'], [{'q': 'What is 2 + 2?', 'a': '4'}, {'q': 'Capital of France?', 'a': 'Paris'}], 'you', '2026-12-03', 1764700000000)
    write(data_file, s)
    a = open_page('self')
    a.button(key='ss_fc_due').click().run()
    assert '### What is 2 \\+ 2?' in text_of(a) or '### What is 2 + 2?' in text_of(a)
    a.button(key='fc_flip').click().run()
    assert any(b.label.startswith('🙂 Good · 1 day') for b in a.button)
    a.button(key='fc_g3').click().run()                                       # good: tomorrow
    a.button(key='fc_flip').click().run()
    a.button(key='fc_g1').click().run()                                       # missed: once more at the end
    a.button(key='fc_flip').click().run()
    a.button(key='fc_g4').click().run()
    assert not a.exception, a.exception
    cards = {x['q']: x for x in json.loads(data_file.read_text())['cards']}
    assert cards['What is 2 + 2?']['due'] == '2026-12-04' and cards['What is 2 + 2?']['n'] == 1
    assert cards['Capital of France?']['iv'] == 3 and cards['Capital of France?']['ef'] == pytest.approx(2.45)    # again, then easy
    assert 'Flashcards (0 due)' in text_of(a) or not a.session_state['fc']


def test_making_flashcards_under_a_chapter_on_the_watch_page(data_file):
    write(data_file, website_store())
    a = open_page('watch')
    form = next(f for f in a.get('form') if f.proto.form.form_id.startswith('wcards_'))
    form.text_input[0].input('What does malloc return?')
    form.text_area[0].input('A pointer to the new memory (or NULL)')
    form.button[0].click().run()
    assert not a.exception, a.exception
    cards = json.loads(data_file.read_text())['cards']
    assert any(x['q'] == 'What does malloc return?' and x['src'] == 'you' for x in cards)
    assert any('🃏 Flashcards for this chapter (1)' in e.label for e in a.expander)


def test_daily_self_study_time_from_the_self_study_page_and_the_coach_settings(data_file):
    write(data_file, website_store())
    a = open_page('self')
    form = next(f for f in a.get('form') if f.proto.form.form_id == 'ss_daily')
    form.selectbox[0].set_value(45)
    form.button[0].click().run()
    assert not a.exception, a.exception
    saved = json.loads(data_file.read_text())
    assert saved['settings']['coach']['selfMin'] == 45 and saved['settings']['coach']['selfWhen'] == 'last'
    assert any(x.get('self') for x in saved['py']['today']['sessions'])
    a = open_page('coach')
    click(a, '⚙ Settings')
    assert a.selectbox(key='cz_self').value == 45                           # the coach's settings show it too
    a.selectbox(key='cz_self').set_value(60).run()
    click(a, '💾 Save')
    assert json.loads(data_file.read_text())['settings']['coach']['selfMin'] == 60


def test_insights_show_self_study_next_to_watching(data_file):
    s = website_store()
    M.credit_self(s, '2026-12-02', 3600, None, 'questions')
    write(data_file, s)
    a = open_page('insights')
    assert not a.exception, a.exception
    assert any(m.label == 'Self study' and m.value == '1h 0m' for m in a.metric)


# ---------------- 🏠 Home, YPT style ----------------
def test_home_is_a_board_with_the_clock_subjects_tasks_and_calendar(data_file):
    s = website_store()
    M.add_todo(s, 'Lab record', None, '2026-12-03', 1764700000000)
    write(data_file, s)
    a = open_page('home')
    assert not a.exception, a.exception
    b = board_of(a)
    assert b['date'] == 'Thursday, 3 Dec' and b['hello'] == 'Good afternoon 👋' and b['run'] is None
    assert b['subjects'][-1]['key'] == '__other' and len(b['subjects']) >= 3
    assert [x['kind'] for x in b['tasks']].count('plan') >= 3 and any(x['title'] == 'Lab record' for x in b['tasks'])
    assert b['cal']['today'] == '2026-12-03' and len(b['cal']['days']) >= 5
    assert '🧭 Coach says' in text_of(a)


def test_home_after_stop_asks_how_it_went_above_the_board(data_file):
    s = website_store()
    s['py']['run'] = {'id': 'self-test', 'start': THURSDAY_4PM.timestamp() - 1500, 's': 'c:PLcs50', 'units': [], 'prac': False, 'rev': False,
                      'self': True, 'kind': 'questions', 'goal': 0, 'day': '2026-12-03', 'free': True, 'start_reach': {}, 'already_done': []}
    write(data_file, s)
    a = open_page('home', ask_rating=True)
    assert not a.exception, a.exception
    assert 'Nice work! What did you do?' in text_of(a)
    r = board_of(a)['run']
    assert r['elapsed'] == 1500 and r['s'] == 'c:PLcs50' and r['page'] == 'home'
    a.button(key='fin_save_self-test').click().run()
    saved = json.loads(data_file.read_text())
    assert saved['py']['run'] is None and saved['stats']['2026-12-03']['p']['c:PLcs50'] == 1500
    assert board_of(a)['run'] is None
