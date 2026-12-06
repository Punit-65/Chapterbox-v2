"""Links, chapter lists and adding lectures (YouTube itself is faked, so this runs offline)."""
import json

import pytest

from chapterbox import model as M
from chapterbox import youtube as Y


@pytest.mark.parametrize('link', ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s', 'youtu.be/dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ?si=abc',
                                  'https://www.youtube.com/embed/dQw4w9WgXcQ', 'https://youtube.com/shorts/dQw4w9WgXcQ', 'm.youtube.com/watch?v=dQw4w9WgXcQ',
                                  'dQw4w9WgXcQ'])
def test_video_links(link):
    assert Y.yt_id(link) == 'dQw4w9WgXcQ'


def test_not_a_video_link():
    assert Y.yt_id('hello there') is None and Y.yt_id('') is None


def test_playlist_links():
    assert Y.playlist_id('https://www.youtube.com/playlist?list=PL8dPuuaLjXtNlUrzyH5r6jN9ulIgZBpdo') == 'PL8dPuuaLjXtNlUrzyH5r6jN9ulIgZBpdo'
    assert Y.playlist_id('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLhQjrBD2T381WAHyx1pq-sBfykqMBI7V4') == 'PLhQjrBD2T381WAHyx1pq-sBfykqMBI7V4'
    assert Y.playlist_id('PLhQjrBD2T381WAHyx1pq-sBfykqMBI7V4') == 'PLhQjrBD2T381WAHyx1pq-sBfykqMBI7V4'
    assert Y.playlist_id('https://www.youtube.com/watch?v=dQw4w9WgXcQ') is None


@pytest.mark.parametrize('text,sec', [('1:05:00', 3900), ('12:30', 750), ('0:45', 45), ('90', 5400), ('2.5', 150), ('', None), ('abc', None), (None, None)])
def test_lengths(text, sec):
    assert Y.to_sec(text) == sec


def test_chapters_from_a_description():
    chs = Y.parse_chapters('Course notes: https://example.com\n0:00 Intro\n12:30 - Pointers\nArrays – 1:02:03\n1:02:03 duplicate time\n')
    assert [(c['start'], c['title']) for c in chs] == [(0, 'Intro'), (750, 'Pointers'), (3723, 'Arrays')]


def test_chapters_from_youtubes_chapter_panel():
    chs = Y.parse_chapters('Welcome\n0:00\nVariables\n5:10\nLoops\n12:00')
    assert [(c['start'], c['title']) for c in chs] == [(0, 'Welcome'), (310, 'Variables'), (720, 'Loops')]


def test_a_list_that_starts_late_gets_an_intro():
    chs = Y.parse_chapters('2:00 Part A\n10:00 Part B')
    assert chs[0] == {'start': 0, 'title': 'Intro'} and len(chs) == 3


def test_chapter_text_round_trip():
    chs = [{'start': 0, 'title': 'Intro'}, {'start': 750, 'title': 'Pointers'}, {'start': 3723, 'title': 'Arrays'}]
    assert Y.parse_chapters(Y.chapters_to_text(chs)) == chs


def test_auto_split():
    assert [c['start'] for c in Y.auto_split(3600, 15)] == [0, 900, 1800, 2700]
    assert [c['start'] for c in Y.auto_split(3620, 15)] == [0, 900, 1800, 2700]          # no 20-second scrap at the end


def test_adding_a_playlist_then_updating_it():
    s = M.ensure(M.empty_store())
    data = {'p': {'id': 'PLcs50', 't': 'CS50x'}, 'v': [{'y': 'aaaaaaaaaaa', 't': 'Lecture 0', 'd': 3600, 'c': [[0, 'Intro'], [600, 'Scratch']]},
                                                       {'y': 'bbbbbbbbbbb', 't': 'Lecture 1', 'd': 5400, 'c': []}, {'y': 'bad', 't': 'x'}]}
    r = Y.import_lectures(s, data, auto_split_min=30)
    assert r['course']['title'] == 'CS50x' and r['course']['order'] == ['aaaaaaaaaaa', 'bbbbbbbbbbb']
    assert len(s['videos']) == 2 and all(v['course'] == 'PLcs50' for v in s['videos'])
    assert [c['title'] for c in M.chapters(s, s['videos'][0])] == ['Intro', 'Scratch']
    assert len(M.chapters(s, s['videos'][1])) == 3                                    # no chapters: split every 30 minutes
    s['videos'][0]['done']['0'] = True
    Y.import_lectures(s, {'p': {'id': 'PLcs50', 't': 'CS50x 2026'}, 'v': [{'y': 'aaaaaaaaaaa', 't': 'Lecture 0', 'd': 3600, 'c': [[0, 'Intro'], [600, 'Scratch'], [1800, 'Next']]}]})
    assert len(s['videos']) == 2 and s['courses'][0]['title'] == 'CS50x 2026'
    assert len(s['videos'][0]['chapters']) == 3 and s['videos'][0]['done'] == {'0': True}   # progress is kept


class FakeYDL:
    calls = []

    def __init__(self, flat):
        self.flat = flat

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def extract_info(self, url, download=False):
        FakeYDL.calls.append((self.flat, url))
        if 'playlist?list=' in url:
            return {'title': 'CS50x', 'entries': [{'id': 'aaaaaaaaaaa', 'title': 'Lecture 0', 'duration': 3600},
                                                  {'id': 'bbbbbbbbbbb', 'title': 'Lecture 1', 'duration': None}, None, {'id': 'bad'}]}
        vid = url.split('v=')[1]
        return {'title': f'Video {vid}', 'duration': 4000, 'chapters': [{'start_time': 0, 'title': 'Intro'}, {'start_time': 600.4, 'title': ' Scratch '}]}


def test_getting_a_playlist_with_every_lectures_chapters(monkeypatch):
    monkeypatch.setattr(Y, '_ydl', lambda flat: FakeYDL(flat))
    seen = []
    d = Y.fetch('https://www.youtube.com/playlist?list=PLhQjrBD2T381WAHyx1pq-sBfykqMBI7V4', progress=lambda i, n: seen.append((i, n)), workers=2)
    assert d['p'] == {'id': 'PLhQjrBD2T381WAHyx1pq-sBfykqMBI7V4', 't': 'CS50x'}
    assert [v['y'] for v in d['v']] == ['aaaaaaaaaaa', 'bbbbbbbbbbb']
    assert d['v'][0]['t'] == 'Lecture 0' and d['v'][1]['d'] == 4000                   # length filled in from the video itself
    assert d['v'][0]['c'] == [[0, 'Intro'], [600, 'Scratch']]
    assert sorted(seen) == [(1, 2), (2, 2)]


def test_getting_one_video(monkeypatch):
    monkeypatch.setattr(Y, '_ydl', lambda flat: FakeYDL(flat))
    d = Y.fetch('https://youtu.be/ccccccccccc')
    assert d['p'] is None and d['v'][0]['y'] == 'ccccccccccc' and d['v'][0]['d'] == 4000


def test_a_bad_link_says_so():
    with pytest.raises(ValueError):
        Y.fetch('not a link')


def test_player_links():
    u = Y.embed_url('dQw4w9WgXcQ', 750, 1800)
    assert u.startswith('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?') and 'start=750' in u and 'end=1800' in u
    assert 'end=' not in Y.embed_url('dQw4w9WgXcQ', 0)
    assert Y.watch_url('dQw4w9WgXcQ', 75) == 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=75s'


# ---------------- reading chapters from the lecture's own page ----------------
from tests import fake_youtube as FY


def test_chapters_from_a_youtube_page():
    info = Y.parse_watch_page(FY.watch_page('calcLect001'))
    assert info == {'t': 'Calculus 1 Lecture 1: Limits', 'd': 5400, 'c': [[0, 'Intro'], [420, 'What is a limit'], [1800, 'Limit laws'], [3600, 'Examples']]}


def test_a_lecture_without_chapters_is_known_to_have_none():
    assert Y.parse_watch_page(FY.watch_page('calcLect002')) == {'t': 'Calculus 1 Lecture 2: Continuity', 'd': 4800, 'c': []}


def test_chapters_written_in_the_description_count_like_on_youtube():
    info = Y.parse_watch_page(FY.watch_page('calcLect003', chapters_in_description=True))
    assert info['c'] == [[0, 'Welcome'], [900, 'Slopes'], [2700, 'Power rule']]
    assert Y.official_chapters('Watch from 5:30 for the trick') == []                 # a random timestamp isn't a chapter list


def test_a_blocked_page_is_reported_not_taken_as_no_chapters():
    assert Y.parse_watch_page(FY.watch_page('calcLect001', blocked=True)) is None


class FakeResponse:
    def __init__(self, text, status=200):
        self.text, self.status_code = text, status


def test_adding_a_playlist_reads_each_lectures_page(monkeypatch):
    def get(url, **kw):
        if 'playlist?list=' in url:
            return FakeResponse(FY.playlist_page())
        return FakeResponse(FY.watch_page(url.split('v=')[1][:11]))
    monkeypatch.setattr(Y, '_http_get', get)
    monkeypatch.setattr(Y, '_ydl', lambda flat: (_ for _ in ()).throw(RuntimeError('yt-dlp is blocked')))
    d = Y.fetch(f'https://www.youtube.com/playlist?list={FY.PLAYLIST}')
    assert d['p'] == {'id': FY.PLAYLIST, 't': 'Calculus 1 (Fake Prof)'}
    assert [(v['y'], len(v['c']), v['d'], v['ok']) for v in d['v']] == [('calcLect001', 4, 5400, True), ('calcLect002', 0, 4800, True), ('calcLect003', 3, 6000, True)]
    s = M.ensure(M.empty_store())
    r = Y.import_lectures(s, d, auto_split_min=20)
    assert (r['real'], r['split'], r['blocked'], r['whole']) == (2, 1, 0, 0)
    assert [c['title'] for c in s['videos'][1]['chapters']] == ['Part 1', 'Part 2', 'Part 3', 'Part 4']     # 80 min → 4 × 20 min


def test_when_youtube_blocks_the_server_it_says_so(monkeypatch):
    monkeypatch.setattr(Y, '_http_get', lambda url, **kw: FakeResponse(FY.playlist_page() if 'playlist' in url else FY.watch_page('calcLect001', blocked=True)))
    monkeypatch.setattr(Y, '_ydl', lambda flat: (_ for _ in ()).throw(RuntimeError('Sign in to confirm you’re not a bot')))
    monkeypatch.setattr(Y.time, 'sleep', lambda s: None)
    d = Y.fetch(f'https://www.youtube.com/playlist?list={FY.PLAYLIST}')
    assert [v['ok'] for v in d['v']] == [False, False, False]
    s = M.ensure(M.empty_store())
    r = Y.import_lectures(s, d, auto_split_min=20)
    assert r['blocked'] == 3 and r['whole'] == 3                              # no length known, so nothing to split by yet
    with pytest.raises(Y.Blocked):
        Y.fetch('https://youtu.be/calcLect001')


# ---------------- the 📥 bookmark's message ----------------
def test_what_the_bookmark_sends_decodes_in_every_form():
    import base64, json, zlib
    data = {'p': {'id': FY.PLAYLIST, 't': 'Calc'}, 'v': [{'y': 'calcLect001', 't': 'L1', 'd': 5400, 'c': [[0, 'Intro'], [420, 'Limits']]}], 'bv': 2}
    co = zlib.compressobj(9, zlib.DEFLATED, -15)
    code = base64.urlsafe_b64encode(co.compress(json.dumps(data).encode()) + co.flush()).decode().rstrip('=')
    for form in (f'https://chapterbox.streamlit.app/courses?addz={code}', f'chapterbox:{code}', code, json.dumps(data)):
        got = Y.decode_grab(form)
        assert got['v'][0]['c'] == [[0, 'Intro'], [420, 'Limits']] and got['v'][0]['ok'] is True
    with pytest.raises(ValueError):
        Y.decode_grab('hello')


def _code(data) -> str:
    import base64, json, zlib
    co = zlib.compressobj(9, zlib.DEFLATED, -15)
    return base64.urlsafe_b64encode(co.compress(json.dumps(data).encode()) + co.flush()).decode().rstrip('=')


def test_a_lecture_with_chapters_only_in_its_description_gets_them():
    desc = '0:00 Welcome\n15:00 Slopes\n45:00 Power rule'                 # the bookmark sends these lines when the page had no chapter list
    got = Y.decode_grab(_code({'v': [{'y': 'calcLect003', 't': 'L3', 'd': 6000, 'c': [], 'dl': desc}]}))['v'][0]
    assert got['c'] == [[0, 'Welcome'], [900, 'Slopes'], [2700, 'Power rule']] and 'dl' not in got
    loose = Y.decode_grab(_code({'v': [{'y': 'calcLect003', 't': 'L3', 'd': 6000, 'c': [], 'dl': 'see 12:30 for the trick'}]}))['v'][0]
    assert loose['c'] == []                                                  # one stray time isn't a chapter list (YouTube's rule too)


def test_a_huge_bookmark_message_is_refused_without_unpacking_it():
    import time
    bomb = _code({'v': [], 'pad': 'x' * 30_000_000})                         # 30 MB of the same letter packs into a few KB
    t0 = time.time()
    with pytest.raises(ValueError, match='too big'):
        Y.decode_grab(bomb)
    assert time.time() - t0 < 2


def test_reading_a_playlist_reuses_one_connection_per_worker(monkeypatch):
    made = []

    class Session:
        def __init__(self):
            made.append(self)

        def get(self, url, **kw):
            body = FY.playlist_page() if 'playlist' in url else FY.watch_page(url.split('v=')[1][:11])
            return FakeResponse(body)
    monkeypatch.setattr(Y.requests, 'Session', Session)
    monkeypatch.setattr(Y, '_local', __import__('threading').local())
    monkeypatch.setattr(Y, '_ydl', lambda flat: (_ for _ in ()).throw(RuntimeError('yt-dlp is blocked')))
    d = Y.fetch(f'https://www.youtube.com/playlist?list={FY.PLAYLIST}', workers=2)
    assert [v['ok'] for v in d['v']] == [True, True, True]
    assert 1 <= len(made) <= 3                                               # the app's thread and the 2 workers, not one per page


def test_the_bookmark_is_a_javascript_link_to_this_app():
    b = Y.bookmarklet('https://chapterbox.streamlit.app/courses')
    assert b.startswith('javascript:') and 'chapterbox.streamlit.app%2Fcourses' in b and len(b) < 16000   # far under the 65,536 characters Firefox allows in a bookmark


# ---------------- splitting, and keeping progress when chapters change ----------------
def test_splitting_lectures_without_chapters():
    vids = [{'chapters': [], 'duration': 3600, 'done': {}, 'notes': {}}, {'chapters': [], 'duration': None, 'done': {}, 'notes': {}},
            {'chapters': [{'start': 0, 'title': 'A'}], 'duration': 900, 'done': {}, 'notes': {}}]
    assert Y.split_lectures(vids, 15) == (1, 1)
    assert [c['start'] for c in vids[0]['chapters']] == [0, 900, 1800, 2700] and vids[2]['chapters'] == [{'start': 0, 'title': 'A'}]


def test_real_chapters_replacing_parts_keep_your_progress_and_notes():
    v = {'duration': 3600, 'chapters': Y.auto_split(3600, 20), 'done': {'0': True, '1200': True}, 'notes': {'1200': 'limit laws!'}}
    Y.set_chapters(v, [{'start': 0, 'title': 'Intro'}, {'start': 600, 'title': 'Limits'}, {'start': 2000, 'title': 'Laws'}, {'start': 3000, 'title': 'Examples'}])
    assert v['done'] == {'0': True, '600': True}             # covered by parts you finished
    assert v['notes'] == {'600': 'limit laws!'}               # the note moves to the chapter where it was
    w = {'duration': 3600, 'chapters': [], 'done': {'0': True}, 'notes': {}}
    Y.set_chapters(w, Y.auto_split(3600, 30))
    assert w['done'] == {'0': True, '1800': True}            # a finished whole lecture stays finished


# ---------------- the official API (a key in the secrets) ----------------
class FakeJSON(FakeResponse):
    def __init__(self, obj, status=200):
        super().__init__(json.dumps(obj), status)
        self._obj = obj

    def json(self):
        return self._obj


def _fake_api(url, params=None, **kw):
    if 'googleapis.com' not in url:                             # the lecture pages: blocked, like on a cloud server
        return FakeResponse(FY.watch_page('calcLect001', blocked=True))
    name = url.rsplit('/', 1)[1]
    if name == 'playlists':
        return FakeJSON({'items': [{'snippet': {'title': 'Calculus 1 (Fake Prof)'}}]})
    if name == 'playlistItems':
        return FakeJSON({'items': [{'snippet': {'title': t, 'resourceId': {'videoId': v}}} for v, (t, _, _) in FY.LECTURES.items()]})
    ids = params['id'].split(',')
    return FakeJSON({'items': [{'id': v, 'snippet': {'title': FY.LECTURES[v][0], 'description': '\n'.join(f'{s // 60}:{s % 60:02d} {t}' for s, t in FY.LECTURES[v][2])},
                                'contentDetails': {'duration': f'PT{FY.LECTURES[v][1] // 3600}H{FY.LECTURES[v][1] % 3600 // 60}M'}} for v in ids]})


def test_with_an_api_key_a_blocked_server_still_gets_chapters_and_lengths(monkeypatch):
    monkeypatch.setattr(Y, '_http_get', _fake_api)
    monkeypatch.setattr(Y, '_ydl', lambda flat: (_ for _ in ()).throw(RuntimeError('Sign in to confirm you’re not a bot')))
    monkeypatch.setattr(Y.time, 'sleep', lambda s: None)
    d = Y.fetch(f'https://www.youtube.com/playlist?list={FY.PLAYLIST}', api_key='k')
    assert d['p'] == {'id': FY.PLAYLIST, 't': 'Calculus 1 (Fake Prof)'}
    assert [(v['y'], len(v['c']), v['d'], v['ok']) for v in d['v']] == [('calcLect001', 4, 5400, True), ('calcLect002', 0, 4800, False), ('calcLect003', 3, 6000, True)]
    s = M.ensure(M.empty_store())
    r = Y.import_lectures(s, d, auto_split_min=20)
    assert (r['real'], r['split'], r['blocked']) == (2, 1, 1)                 # the one without chapters is split, since its length is known
    one = Y.fetch('https://youtu.be/calcLect003', api_key='k')
    assert one['p'] is None and one['v'][0]['c'][1] == [900, 'Slopes']


def test_api_errors_are_reported(monkeypatch):
    monkeypatch.setattr(Y, '_http_get', lambda url, **kw: FakeJSON({'error': {'errors': [{'reason': 'quotaExceeded'}]}}, 403))
    with pytest.raises(Y.Blocked, match='quotaExceeded'):
        Y.fetch(f'https://www.youtube.com/playlist?list={FY.PLAYLIST}', api_key='k')


def test_api_lengths():
    assert Y.iso_seconds('PT1H2M3S') == 3723 and Y.iso_seconds('PT45M') == 2700 and Y.iso_seconds('P1DT1S') == 86401 and Y.iso_seconds('') == 0
