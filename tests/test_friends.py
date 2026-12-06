"""👥 Study with friends: your card, friend codes, reading friends' cards, and the Friends page."""
import json

import pytest

from chapterbox import friends as FR
from chapterbox import model as M
from chapterbox import storage as ST
from tests.fixtures import at
from tests.test_app import THURSDAY_4PM, open_page, text_of, write

DAY = '2026-12-03'
TS = THURSDAY_4PM.timestamp()


class FakeGists:
    """api.github.com's gists, enough for friend cards: each gist has an owner, and anyone can read any gist by id."""
    def __init__(self, me='punit'):
        self.me, self.gists, self.calls, self.n = me, {}, [], 0

    class R:
        def __init__(self, status, body=None):
            self.status_code, self._body, self.text = status, body, json.dumps(body)

        def json(self):
            return self._body

    def put(self, owner, content, gid=None):
        self.n += 1
        gid = gid or f'{self.n:032x}'
        self.gists[gid] = {'owner': owner, 'files': {FR.CARD_FILE: json.dumps(content)}}
        return gid

    def card(self, gid):
        return json.loads(self.gists[gid]['files'][FR.CARD_FILE])

    def post(self, url, headers=None, json=None, timeout=None):
        self.calls.append(('POST', url))
        return self.R(201, {'id': self.put(self.me, __import__('json').loads(json['files'][FR.CARD_FILE]['content']))})

    def patch(self, url, headers=None, json=None, timeout=None):
        self.calls.append(('PATCH', url))
        gid = url.rsplit('/', 1)[1]
        if gid not in self.gists or self.gists[gid]['owner'] != self.me:
            return self.R(404, {'message': 'Not Found'})
        self.gists[gid]['files'].update({n: f['content'] for n, f in json['files'].items()})
        return self.R(200, {'id': gid})

    def get(self, url, headers=None, timeout=None):
        self.calls.append(('GET', url))
        g = self.gists.get(url.rsplit('/', 1)[1])
        if not g:
            return self.R(404, {'message': 'Not Found'})
        return self.R(200, {'owner': {'login': g['owner']}, 'files': {n: {'content': c} for n, c in g['files'].items()}})


def studied_store(today_secs=3600, run_start=None):
    s = M.ensure(M.empty_store())
    s['stats'] = {DAY: {'s': today_secs - 600, 'x': 600, 'c': 2}, M.add_days(DAY, -1): {'s': 1800, 'c': 1}, M.add_days(DAY, -9): {'s': 999, 'c': 0}}
    s['settings']['goal'] = 120
    if run_start:
        s['py']['run'] = {'id': 'self-x', 'start': run_start}
    return s


# ---------------- your card ----------------
def test_the_card_holds_only_todays_numbers():
    c = FR.card(studied_store(), '  Punit  ', DAY, 7200, TS)
    assert c == {'v': 1, 'name': 'Punit', 'day': DAY, 'tz': 'Asia/Kolkata', 'today': 3600, 'week': 5400, 'goal': 7200, 'streak': 2, 'since': None, 'at': round(TS)}
    assert FR.card(studied_store(run_start=TS - 300), 'P', DAY, 0, TS)['since'] == round(TS - 300)


def test_same_card_ignores_only_the_time_it_was_made():
    a = FR.card(studied_store(), 'P', DAY, 60, TS)
    assert FR.same_card(a, dict(a, at=a['at'] + 99))
    assert not FR.same_card(a, dict(a, today=a['today'] + 60))
    assert not FR.same_card(None, a)


def test_friend_codes_come_from_a_code_or_a_gist_link():
    code = 'aa' * 16
    assert FR.parse_code(code) == code
    assert FR.parse_code(f'  https://gist.github.com/someone/{code.upper()}  ') == code
    assert FR.parse_code('b' * 20) == 'b' * 20
    assert FR.parse_code('hello') is None and FR.parse_code('a' * 40) is None


# ---------------- a friend's card, right now ----------------
def friend(**kw):
    return FR.clean({'v': 1, 'name': 'Asha', 'day': DAY, 'tz': 'Asia/Kolkata', 'today': 1800, 'week': 9000, 'goal': 3600, 'streak': 4, 'since': None, 'at': TS, **kw})


def test_a_card_from_today_counts_and_a_running_timer_keeps_ticking():
    assert FR.live(friend(), THURSDAY_4PM) == {'today': 1800, 'week': 9000, 'goal': 3600, 'streak': 4, 'studying': False}
    r = FR.live(friend(since=TS - 600), THURSDAY_4PM)
    assert r['studying'] and r['today'] == 2400


def test_yesterdays_card_means_nothing_studied_yet_today():
    r = FR.live(friend(day='2026-12-02'), THURSDAY_4PM)
    assert r['today'] == 0 and r['streak'] == 4                        # the streak holds until a whole day is missed
    assert FR.live(friend(day='2026-11-30'), THURSDAY_4PM)['streak'] == 0


def test_the_day_is_the_friends_own_day():
    # 4 PM in India is 10:30 AM in London: still the same Thursday there. 2 AM Friday in India is still Thursday in London.
    assert FR.live(friend(tz='Europe/London'), THURSDAY_4PM)['today'] == 1800
    assert FR.live(friend(tz='Europe/London'), at(2026, 12, 4, 2, 0))['today'] == 1800
    assert FR.live(friend(), at(2026, 12, 4, 2, 0))['today'] == 0


def test_a_timer_left_running_overnight_counts_only_from_midnight_and_a_forgotten_one_not_at_all():
    late = at(2026, 12, 3, 23, 30).timestamp()
    r = FR.live(friend(since=late), at(2026, 12, 4, 0, 30))
    assert r['studying'] and r['today'] == 1800                       # yesterday's 1800 don't count; 30 min since midnight do
    assert not FR.live(friend(since=TS - 9 * 3600), THURSDAY_4PM)['studying']


def test_a_strange_card_is_made_safe():
    c = FR.clean({'name': 'x' * 99, 'day': 'tomorrow', 'tz': 'Mars/Base', 'today': 'lots', 'week': -5, 'goal': True, 'streak': 1e12, 'since': 'now'})
    assert c['name'] == 'x' * 30 and c['day'] is None and c['tz'] == 'UTC' and c['today'] == 0 and c['week'] == 0 and c['goal'] == 0
    assert c['streak'] == 100000
    assert FR.live(c, THURSDAY_4PM)['today'] == 0
    assert FR.clean({'off': True, 'name': 'Asha'}) == {'off': True, 'name': 'Asha'}


def test_reading_a_card_from_github_brings_the_owners_login():
    gh = FakeGists()
    gid = gh.put('asha-gh', {'v': 1, 'name': 'Asha', 'day': DAY, 'tz': 'Asia/Kolkata', 'today': 60})
    c = FR.Hub('t', gh).fetch(gid)
    assert c['login'] == 'asha-gh' and c['name'] == 'Asha' and c['today'] == 60
    for bad in ('f' * 32, gh.put('x', {'v': 1}, gid='e' * 32)):
        if bad == 'e' * 32:
            gh.gists[bad]['files'] = {'other.txt': 'hi'}
        try:
            FR.Hub('t', gh).fetch(bad)
            raise AssertionError('should have failed')
        except FR.FriendError:
            pass


def test_two_devices_adding_friends_keep_both():
    base = M.ensure(M.empty_store())
    base['py']['friends'] = {'on': True, 'name': 'P', 'code': 'c' * 32, 'list': [{'id': 'a' * 32, 'name': ''}]}
    phone, laptop = json.loads(json.dumps(base)), json.loads(json.dumps(base))
    phone['py']['friends']['list'].append({'id': 'b' * 32, 'name': 'Bo'})
    laptop['py']['friends']['list'].append({'id': 'd' * 32, 'name': 'Di'})
    ST.merge_into(laptop, base, phone)
    assert [x['id'] for x in laptop['py']['friends']['list']] == ['a' * 32, 'd' * 32, 'b' * 32]


# ---------------- the 👥 Friends page ----------------
@pytest.fixture
def data_file(tmp_path, monkeypatch):
    path = tmp_path / 'chapterbox_data.json'
    monkeypatch.setenv('CHAPTERBOX_DATA', str(path))
    return path


def click(a, label):
    next(b for b in a.button if b.label == label).click().run()
    assert not a.exception, a.exception


def test_without_a_github_token_the_page_says_what_is_needed(data_file):
    a = open_page('friends')
    assert not a.exception and 'github_token' in text_of(a)


def test_turning_it_on_adding_a_friend_and_stopping(data_file):
    gh = FakeGists()
    asha = gh.put('asha-gh', {'v': 1, 'name': 'Asha', 'day': DAY, 'tz': 'Asia/Kolkata', 'today': 5400, 'week': 9000, 'goal': 3600, 'streak': 3,
                              'since': TS - 600, 'at': TS})
    write(data_file, studied_store())
    a = open_page('friends', _friends_http=gh)
    assert 'Turn on study with friends' in text_of(a) and not gh.calls          # off until you turn it on: nothing is sent
    a.text_input[0].set_value('Punit')
    click(a, '👥 Turn on study with friends')
    saved = json.loads(data_file.read_text())['py']['friends']
    assert saved['on'] and saved['name'] == 'Punit' and saved['code'] in gh.gists
    mine = gh.card(saved['code'])
    assert mine['name'] == 'Punit' and mine['today'] == 3600 and mine['goal'] == 7200
    assert set(mine) == {'v', 'name', 'day', 'tz', 'today', 'week', 'goal', 'streak', 'since', 'at'}      # nothing else leaves the app
    assert saved['code'] in text_of(a) or any(saved['code'] in str(c.value) for c in a.code)

    code_box = next(t for t in a.text_input if t.label == 'Their friend code')
    code_box.set_value(f'https://gist.github.com/asha-gh/{asha}')
    click(a, '➕ Add friend')
    saved = json.loads(data_file.read_text())['py']['friends']
    assert saved['list'] == [{'id': asha, 'name': ''}]
    t = text_of(a)
    assert '🥇 **Asha** · @asha-gh · 🟢 studying now' in t                     # 1h 30m + 10 min running beats your 1h
    assert '🥈 **Punit** (you)' in t
    assert any('1h 40m of 1h 0m' in p.proto.text for p in a.get('progress'))

    click(a, '⏸ Stop sharing')
    assert gh.card(saved['code']) == {'v': 1, 'off': True, 'name': 'Punit'}
    assert json.loads(data_file.read_text())['py']['friends']['on'] is False


def test_opening_the_page_shares_your_card_once(data_file):
    gh = FakeGists()
    code = gh.put('punit', {'v': 1})
    s = studied_store()
    s['py']['friends'] = {'on': True, 'name': 'Punit', 'code': code, 'list': []}
    write(data_file, s)
    a = open_page('friends', _friends_http=gh)
    assert not a.exception, a.exception
    assert gh.card(code)['today'] == 3600                                       # opening the page shares your card
    n = sum(1 for m, _ in gh.calls if m == 'PATCH')
    a.run()
    assert sum(1 for m, _ in gh.calls if m == 'PATCH') == n                     # nothing changed: nothing sent again


def test_a_token_without_gist_rights_gets_a_plain_fix():
    class NoGists(FakeGists):
        def post(self, url, headers=None, json=None, timeout=None):
            return self.R(403, {'message': 'Resource not accessible by personal access token', 'status': '403'})
    with pytest.raises(FR.FriendError) as e:
        FR.Hub('t', NoGists()).create({})
    assert 'Gists' in str(e.value) and 'Read and write' in str(e.value) and '403' not in str(e.value)


def test_other_github_errors_still_say_what_github_said():
    class Down(FakeGists):
        def post(self, url, headers=None, json=None, timeout=None):
            return self.R(502, {'message': 'Bad gateway'})
    with pytest.raises(FR.FriendError, match='502'):
        FR.Hub('t', Down()).create({})
