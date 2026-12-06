"""Saving and loading (a file or a private gist) and backups that move between the website and this app."""
import copy
import json
import os
import threading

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
    """Answers like api.github.com, without the network. Every save is a new revision of the gist; 'stale' makes reads
    answer with an older revision for a moment, like GitHub sometimes does right after a save."""
    def __init__(self, content=None, truncated=False, status=200):
        self.files, self.calls, self.truncated, self.status, self.stale = {}, [], truncated, status, 0
        self.revs, self.old = [], []                             # (version, time) and the files, for each revision (newest last)
        if content is not None:
            self.files[ST.GIST_FILE] = content
            self._rev()

    class R:
        def __init__(self, status, body=None, text=''):
            self.status_code, self._body, self.text = status, body, text or json.dumps(body)

        def json(self):
            return self._body

    def _rev(self):
        n = len(self.revs) + 1
        self.revs.append((f'v{n:03d}', f'2026-12-04T10:{n // 60:02d}:{n % 60:02d}Z'))
        self.old.append(dict(self.files))

    def _gist(self, i):
        files = self.old[i] if self.revs else self.files
        hist = [{'version': v, 'committed_at': t} for v, t in reversed(self.revs[:i + 1])]
        return {'id': 'g1', 'files': {n: ({'content': c[:50], 'truncated': True, 'raw_url': 'https://gist.githubusercontent.com/x/raw'} if self.truncated else {'content': c})
                                      for n, c in files.items()}, 'history': hist, 'updated_at': hist[0]['committed_at'] if hist else None}

    def get(self, url, headers=None, timeout=None):
        self.calls.append(('GET', url, headers))
        if self.status >= 300:
            return self.R(self.status, {'message': 'Bad credentials'})
        if url.endswith('/raw'):
            return self.R(200, None, self.files[ST.GIST_FILE])
        i = max(0, len(self.revs) - 1 - self.stale)
        if '/commits' in url:
            return self.R(200, [{'version': self.revs[i][0], 'committed_at': self.revs[i][1]}] if self.revs else [])
        return self.R(200, self._gist(i))

    def patch(self, url, headers=None, json=None, timeout=None):
        self.calls.append(('PATCH', url, headers))
        if self.status >= 300:
            return self.R(self.status, {'message': 'nope'})
        for n, f in json['files'].items():
            self.files[n] = f['content']
        self._rev()
        return self.R(200, self._gist(len(self.revs) - 1))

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


def test_the_app_open_on_two_devices_keeps_what_both_did():
    store, _ = build('college_morning')
    M.ensure(store)
    gh = FakeGitHub(json.dumps(store))
    phone, laptop = ST.GistStorage('t', 'g1', session=gh), ST.GistStorage('t', 'g1', session=gh)
    p, l = phone.load(), laptop.load()
    day = '2026-12-07'
    l['videos'][0]['done']['0'] = True                                       # laptop: a chapter done, 5 min studied
    l['stats'][day] = {'s': 300, 'c': 1}
    laptop.save(l)
    vp = p['videos'][1]
    p['videos'][1]['done']['0'] = True                                       # phone (never reloaded): another one, 10 min
    p['stats'][day] = {'s': 600, 'c': 1}
    phone.save(p)
    assert phone.merged == 1 and p['videos'][1] is vp                       # it brought the laptop's work in, in place
    l['videos'][2]['done']['0'] = True
    laptop.save(l)
    final = json.loads(gh.files[ST.GIST_FILE])
    assert [bool(v['done']) for v in final['videos'][:3]] == [True, True, True]
    assert final['stats'][day] == {'s': 900, 'c': 2}                         # both devices' study adds up
    assert p['videos'][0]['done'] == {'0': True}                            # and the phone sees the laptop's work too


def test_an_older_copy_from_github_is_never_merged():
    store, _ = build('college_morning')
    M.ensure(store)
    store['stats']['2026-12-07'] = {'s': 1000, 'c': 2}
    gh = FakeGitHub(json.dumps(store))
    g = ST.GistStorage('t', 'g1', session=gh)
    s = g.load()
    s['stats']['2026-12-07']['s'] = 1600
    g.save(s)
    gh.stale = 1                                                             # GitHub answers with the copy from before that save
    s['stats']['2026-12-07']['s'] = 1700
    g.save(s)
    assert json.loads(gh.files[ST.GIST_FILE])['stats']['2026-12-07']['s'] == 1700 and g.merged == 0


def test_when_nothing_changed_elsewhere_a_save_is_one_small_check_and_the_save():
    gh = FakeGitHub(json.dumps(M.empty_store()))
    g = ST.GistStorage('t', 'g1', session=gh)
    s = g.load()
    gh.calls.clear()
    s['settings']['goal'] = 90
    g.save(s)
    s['settings']['goal'] = 100
    g.save(s)
    assert [(m, u.split('/gists/g1')[1]) for m, u, _ in gh.calls] == [('GET', '/commits?per_page=1'), ('PATCH', ''), ('GET', '/commits?per_page=1'), ('PATCH', '')]


# ---------------- online saves in the background (a click never waits for GitHub) ----------------
class SlowGitHub(FakeGitHub):
    """GitHub that holds every request until the test lets it through ('go'), to see what happens while a save is on its way."""
    def __init__(self, *a, **kw):
        super().__init__(*a, **kw)
        self.go, self.waiting = threading.Event(), threading.Event()

    def get(self, *a, **kw):
        self.waiting.set()
        assert self.go.wait(10)
        return super().get(*a, **kw)


def test_an_online_save_returns_at_once_and_only_the_newest_copy_is_sent_next():
    gh = SlowGitHub(json.dumps(M.empty_store()))
    gh.go.set()
    g = ST.GistStorage('t', 'g1', session=gh)
    s = g.load()
    gh.go.clear(); gh.waiting.clear()
    sv = ST.BackgroundSaver(g)
    s['settings']['goal'] = 90
    sv.save(s)                                                              # returns while GitHub is still holding it
    assert gh.waiting.wait(5) and sv.busy
    for goal in (100, 110, 120):                                            # three more clicks while it's on its way
        s['settings']['goal'] = goal
        sv.save(s)
    gh.go.set()
    assert sv.flush(10)
    assert json.loads(gh.files[ST.GIST_FILE])['settings']['goal'] == 120 and sv.error is None
    assert [m for m, _, _ in gh.calls].count('PATCH') == 2                  # 90, then straight to 120


def test_background_saves_keep_what_another_device_did():
    store, _ = build('college_morning')
    M.ensure(store)
    gh = SlowGitHub(json.dumps(store))
    gh.go.set()
    phone, laptop = ST.GistStorage('t', 'g1', session=gh), ST.GistStorage('t', 'g1', session=gh)
    p, l = phone.load(), laptop.load()
    day = '2026-12-07'
    l['videos'][0]['done']['0'] = True                                       # laptop: a chapter done, 5 min
    l['stats'][day] = {'s': 300, 'c': 1}
    laptop.save(l)
    gh.go.clear(); gh.waiting.clear()
    sv = ST.BackgroundSaver(phone)
    p['videos'][1]['done']['0'] = True                                       # phone: another chapter, 10 min
    p['stats'][day] = {'s': 600, 'c': 1}
    sv.save(p)
    assert gh.waiting.wait(5)
    p['videos'][2]['done']['0'] = True                                       # …and one more before that save got through
    sv.save(p)
    gh.go.set()
    assert sv.flush(10) and sv.merges == 1
    final = json.loads(gh.files[ST.GIST_FILE])
    assert [bool(v['done']) for v in final['videos'][:3]] == [True, True, True]
    assert final['stats'][day] == {'s': 900, 'c': 2}
    assert sv.adopt(p) == 1                                                  # the phone's own copy gets the laptop's work too
    assert p['videos'][0]['done'] == {'0': True} and p['stats'][day] == {'s': 900, 'c': 2}
    p['videos'][3]['done']['0'] = True
    sv.save(p)
    assert sv.flush(10)
    final = json.loads(gh.files[ST.GIST_FILE])
    assert [bool(v['done']) for v in final['videos'][:4]] == [True] * 4 and final['stats'][day] == {'s': 900, 'c': 2}


def test_a_failed_background_save_is_reported_and_the_next_one_makes_up_for_it():
    gh = FakeGitHub(json.dumps(M.empty_store()))
    g = ST.GistStorage('t', 'g1', session=gh)
    s = g.load()
    sv = ST.BackgroundSaver(g)
    gh.status = 502
    s['settings']['goal'] = 90
    sv.save(s)
    assert sv.flush(10) and '502' in sv.error
    gh.status = 200
    s['settings']['goal'] = 95
    sv.save(s)
    assert sv.flush(10) and sv.error is None
    assert json.loads(gh.files[ST.GIST_FILE])['settings']['goal'] == 95


def test_two_tabs_on_your_laptop_keep_what_both_did(tmp_path):
    path = str(tmp_path / 'data.json')
    store, _ = build('college_morning')
    M.ensure(store)
    ST.LocalStorage(path).save(store)
    a, b = ST.LocalStorage(path), ST.LocalStorage(path)
    sa, sb = a.load(), b.load()
    sa['videos'][0]['done']['0'] = True
    a.save(sa)
    sb['videos'][1]['done']['0'] = True
    b.save(sb)
    final = json.loads(open(path, encoding='utf-8').read())
    assert final['videos'][0]['done'] == {'0': True} and final['videos'][1]['done'] == {'0': True} and b.merged == 1


def test_saving_makes_the_folder_and_never_leaves_half_files(tmp_path):
    disk = ST.LocalStorage(str(tmp_path / 'new' / 'folder' / 'data.json'))
    disk.save(M.ensure(M.empty_store()))
    assert disk.load()['videos'] == []
    bad = M.ensure(M.empty_store())
    bad['settings']['oops'] = object()                                       # can't be written as JSON
    with pytest.raises(TypeError):
        disk.save(bad)
    assert sorted(p.name for p in (tmp_path / 'new' / 'folder').iterdir()) == ['data.json']
    assert disk.load()['videos'] == []                                       # the last good save is still there


def test_merging_rules():
    base = {'videos': [{'id': 'v1', 'done': {'0': True}, 'reach': {'300': 100}}, {'id': 'v2', 'done': {}}], 'stats': {'d1': {'s': 100, 'c': 1}},
            'blk': [[1, 2, 3]], 'hours': [0, 10], 'py': {'sessions': [{'id': 'a'}], 'today': {'x': 1}}, 'settings': {'goal': 60}}
    mine, theirs = copy.deepcopy(base), copy.deepcopy(base)
    mine['videos'][0]['done']['300'] = True
    mine['videos'][0]['reach']['300'] = 250
    mine['stats']['d1']['s'] += 300
    mine['blk'].append([5, 6, 7])
    mine['hours'][1] += 5
    mine['py']['sessions'].append({'id': 'b'})
    mine['py']['today'] = {'x': 'mine'}
    theirs['videos'][0]['done'].pop('0')                                    # they unticked one
    theirs['videos'][0]['reach']['300'] = 400
    theirs['videos'][1]['done']['0'] = True
    theirs['videos'].append({'id': 'v3', 'done': {}})
    theirs['stats']['d1']['s'] += 600
    theirs['stats']['d2'] = {'s': 70, 'c': 1}
    theirs['blk'].append([8, 9, 1])
    theirs['hours'][0] += 7
    theirs['py']['sessions'].append({'id': 'c'})
    theirs['py']['today'] = {'x': 'theirs'}
    theirs['settings']['goal'] = 90
    ST.merge_into(mine, base, theirs)
    assert mine == {'videos': [{'id': 'v1', 'done': {'300': True}, 'reach': {'300': 400}}, {'id': 'v2', 'done': {'0': True}}, {'id': 'v3', 'done': {}}],
                    'stats': {'d1': {'s': 1000, 'c': 1}, 'd2': {'s': 70, 'c': 1}}, 'blk': [[1, 2, 3], [5, 6, 7], [8, 9, 1]], 'hours': [7, 15],
                    'py': {'sessions': [{'id': 'a'}, {'id': 'b'}, {'id': 'c'}], 'today': {'x': 'mine'}}, 'settings': {'goal': 90}}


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
