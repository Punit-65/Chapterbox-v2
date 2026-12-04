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
    assert '📚 Subjects & deadlines' in t and '📆 Next 7 days' in t
    assert '🤖 Chances come from' in t
    saved = json.loads(data_file.read_text())
    assert saved['py']['today']['date'] == '2026-12-03'                      # today's plan is saved, so it stays the same after a reload
    first = [x['id'] for x in saved['py']['today']['sessions']]
    b = open_page('coach')
    assert not b.exception
    assert [x['id'] for x in json.loads(data_file.read_text())['py']['today']['sessions']] == first


def test_setting_up_the_coach_from_scratch(data_file):
    s, _ = build('college_morning')
    s['settings'].pop('coach')
    write(data_file, M.ensure(s))
    a = open_page('coach')
    assert not a.exception
    assert 'Set up your coach' in text_of(a) and 'Preview' in text_of(a)
    next(b for b in a.button if b.label.startswith('💾')).click().run()
    assert not a.exception, a.exception
    saved = json.loads(data_file.read_text())
    assert saved['settings']['coach']['on'] is True
    assert len(saved['settings']['coach']['subjects']) == 5
    assert saved['py']['today']['sessions']
    assert 'Today · ' in text_of(a)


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
