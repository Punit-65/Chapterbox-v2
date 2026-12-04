"""Links, chapter lists and adding lectures (YouTube itself is faked, so this runs offline)."""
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
