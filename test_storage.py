"""Saving and loading (a file or a private gist) and backups that move between the website and this app."""
import copy
import json
import os

import pytest

from chapterbox import coach as C
from chapterbox import ml
from chapterbox import model as M
from chapterbox import storage as ST
from tests.checks import check_days
from tests.fixtures import at, build

HERE = os.path.dirname(__file__)


def website_backup() -> dict:
    """A real backup made by the website (tools/py_compat.py made it in Chrome): courses, coach settings, ratings, history."""
    with open(os.path.join(HERE, 'data', 'website_backup.json'), encoding='utf-8') as f:
        return json.load(f)


# ---------------- a file on your laptop ----------------
def test_file_round_trip_keeps_everything(tmp_path):
    store, _ = build('progress_reviews')
    M.ensure(store)
    disk = ST.LocalStorage(str(tmp_path / 'data.json'))
    disk.save(store)
    assert disk.load() == json.loads(json.dumps(store))
    assert [p.name for p in tmp_path.iterdir()] == ['data.json']          # no half-written temp files left behind


def test_no_file_yet_means_an_empty_start(tmp_path):
    s = ST.LocalStorage(str(tmp_path / 'nothing.json')).load()
    assert s['videos'] == [] and s['courses'] == [] and 'py' in s


def test_secrets_choose_where_data_lives(tmp_path, monkeypatch):
    monkeypatch.setenv('CHAPTERBOX_DATA', str(tmp_path / 'mine.json'))
    assert isinstance(ST.from_settings({}), ST.LocalStorage)
    assert ST.from_settings({}).path == str(tmp_path / 'mine.json')
    assert isinstance(ST.from_settings({'storage': {'github_token': 't'}}), ST.LocalStorage)      # a token without a gist isn't enough
    g = ST.from_settings({'storage': {'github_token': 'tok', 'gist_id': 'abc123'}})
    assert isinstance(g, ST.GistStorage) and g.gist_id == 'abc123'


# ---------------- a private gist (online) ----------------
class FakeGitHub:
    """Answers like api.github.com, without the network."""
    def __init__(self, content=None, truncated=False, status=200):
        self.files, self.calls, self.truncated, self.status = {}, [], truncated, status
        if content is not None:
            self.files[ST.GIST_FILE] = content

    class R:
        def __init__(self, status, body=None, text=''):
            self.status_code, self._body, self.text = status, body, text or json.dumps(body)

        def json(self):
            return self._body

    def get(self, url, headers=None, timeout=None):
        self.calls.append(('GET', url, headers))
        if self.status >= 300:
            return self.R(self.status, {'message': 'Bad credentials'})
        if url.endswith('/raw'):
            return self.R(200, None, self.files[ST.GIST_FILE])
        files = {n: ({'content': c[:50], 'truncated': True, 'raw_url': 'https://gist.githubusercontent.com/x/raw'} if self.truncated else {'content': c})
                 for n, c in self.files.items()}
        return self.R(200, {'id': 'g1', 'files': files})

    def patch(self, url, headers=None, json=None, timeout=None):
        self.calls.append(('PATCH', url, headers))
        if self.status >= 300:
            return self.R(self.status, {'message': 'nope'})
        for n, f in json['files'].items():
            self.files[n] = f['content']
        return self.R(200, {'id': 'g1'})

    def post(self, url, headers=None, json=None, timeout=None):
        self.calls.append(('POST', url, headers))
        self.files.update({n: f['content'] for n, f in json['files'].items()})
        return self.R(201, {'id': 'newgist'})


def test_gist_round_trip_and_auth_header():
    gh = FakeGitHub()
    g = ST.GistStorage('secret-token', 'g1', session=gh)
    assert g.load()['videos'] == []                                         # an empty gist starts you fresh
    store, _ = build('college_morning')
    M.ensure(store)
    g.save(store)
    assert g.load() == json.loads(json.dumps(store))
    assert all(h['Authorization'] == 'Bearer secret-token' for _, _, h in gh.calls)
    assert all('/gists/g1' in u for _, u, _ in gh.calls)


def test_big_gist_files_are_read_from_the_raw_link():
    store, _ = build('short_chapters')
    M.ensure(store)
    gh = FakeGitHub(json.dumps(store), truncated=True)
    assert ST.GistStorage('t', 'g1', session=gh).load()['videos'] == json.loads(json.dumps(store))['videos']
    assert any(u.endswith('/raw') for _, u, _ in gh.calls)


def test_gist_errors_are_reported_not_swallowed():
    with pytest.raises(ST.StorageError):
        ST.GistStorage('bad', 'g1', session=FakeGitHub(status=401)).load()
    with pytest.raises(ST.StorageError):
        ST.GistStorage('bad', 'g1', session=FakeGitHub(status=403)).save(M.empty_store())


def test_creating_a_gist():
    gh = FakeGitHub()
    assert ST.GistStorage.create('tok', session=gh) == 'newgist'
    assert json.loads(gh.files[ST.GIST_FILE])['videos'] == []


# ---------------- backups: website ⇄ Python ----------------
def test_a_website_backup_works_here():
    web = website_backup()
    s = M.ensure(M.empty_store())
    added, updated = ST.merge_backup(s, copy.deepcopy(web))
    M.ensure(s)
    assert (added, updated) == (len(web['videos']), 0)
    assert C.coach_on(s)                                                     # the coach settings came along
    cfg = C.cfg_of(s)
    due = [x for x in cfg['subjects'].values() if x['due']]
    assert len(due) == 1 and due[0]['prio'] == 3 and due[0]['cap'] == 90 and due[0]['prac'] == 20
    when = at(2026, 12, 3, 16, 0)
    b = ml.Brain(s, M.study_clock(s, when)[0])
    assert b.time_model.ready and b.diff_model.n_labels == 7                # the website's history and ratings teach the models
    t = C.today_plan(s, when, b)
    days = C.plan_days(s, 28, when, b)
    k, now = M.study_clock(s, when)
    assert check_days(s, cfg, days[:1], now, first_is_today=True) == []
    assert check_days(s, cfg, days[1:]) == []
    assert sum(len(d['sessions']) for d in days) > 60
    st_ = {x['key']: x for x in C.status(s, t, C.future(s, when, b, t))}
    deadline = next(x for x in st_.values() if x['due'])
    assert not deadline['late']                                              # the deadline subject is planned to make it


def test_a_backup_made_here_works_on_the_website_shape():
    s = M.ensure(M.empty_store())
    ST.merge_backup(s, website_backup())
    M.ensure(s)
    out = json.loads(ST.export_backup(s))
    # what the website's own loader and importer need
    assert isinstance(out['videos'], list) and isinstance(out['courses'], list) and isinstance(out['stats'], dict) and isinstance(out['settings'], dict)
    assert all(v['ytId'] and v['id'] and isinstance(v['done'], dict) and isinstance(v['chapters'], list) for v in out['videos'])
    assert all(isinstance(c['order'], list) for c in out['courses'])
    assert out['settings']['coach']['on'] is True


def test_importing_the_same_backup_twice_changes_nothing():
    s = M.ensure(M.empty_store())
    ST.merge_backup(s, website_backup())
    first = json.loads(json.dumps(s))
    added, updated = ST.merge_backup(s, website_backup())
    assert added == 0 and updated == len(first['videos'])
    assert s['videos'] == first['videos'] and s['stats'] == first['stats'] and s['blk'] == first['blk']


def test_merging_keeps_the_best_of_both_histories():
    s = M.ensure(M.empty_store())
    s['stats'] = {'2026-12-01': {'s': 3000, 'c': 2, 'o': {'c:A': 3000}}}
    s['py']['sessions'] = [{'id': 'a', 'status': 'done'}]
    ST.merge_backup(s, {'videos': [], 'stats': {'2026-12-01': {'s': 1200, 'c': 5, 'o': {'c:A': 1000, 'c:B': 200}}, '2026-12-02': {'s': 600, 'c': 1}},
                        'py': {'sessions': [{'id': 'a', 'status': 'done'}, {'id': 'b', 'status': 'done'}]}})
    assert s['stats']['2026-12-01'] == {'s': 3000, 'c': 5, 'o': {'c:A': 3000, 'c:B': 200}}
    assert s['stats']['2026-12-02']['s'] == 600
    assert [x['id'] for x in s['py']['sessions']] == ['a', 'b']


def test_a_file_that_is_not_a_backup_is_refused():
    s = M.ensure(M.empty_store())
    for bad in ({}, {'videos': 'x'}, [], 'hello'):
        with pytest.raises(ValueError):
            ST.merge_backup(s, bad)
    assert s['videos'] == []
