"""🧠 Quizzes and 🏷 topic names from Claude (Claude itself is faked, so this runs offline and costs nothing)."""
import json
import os

import pytest
from streamlit.testing.v1 import AppTest

from chapterbox import ai as AI
from chapterbox import model as M
from chapterbox import youtube as Y
from tests import fake_youtube as FY
from tests.test_app import HARNESS, THURSDAY_4PM, click, grab_code, open_page, website_store, write

TX = [[s, f'words about topic {s // 1200} at {s}'] for s in range(0, 4800, 30)]      # lecture 2 (80 min): a new topic every 20 min


def fake_claude(monkeypatch, calls=None):
    """Answers like Claude would: part names from the topic words, or 5 questions."""
    def ask(key, system, prompt, schema, max_tokens=4000):
        if calls is not None:
            calls.append({'key': key, 'system': system, 'prompt': prompt})
        if 'names' in schema['properties']:
            n = prompt.count('<part ')
            return {'names': [f'Topic {i}' for i in range(n)]}
        return {'questions': [{'q': f'Question {i}?', 'choices': ['A', 'B', 'C', 'D'], 'answer': i % 4, 'why': f'Because {i}.'} for i in range(5)]
                + [{'q': 'Broken', 'choices': ['only one'], 'answer': 3, 'why': ''}]}
    monkeypatch.setattr(AI, '_ask', ask)


@pytest.fixture
def data_file(tmp_path, monkeypatch):
    path = tmp_path / 'chapterbox_data.json'
    monkeypatch.setenv('CHAPTERBOX_DATA', str(path))
    return path


def test_the_key_comes_from_the_secrets_or_there_is_none():
    assert AI.api_key({'ai': {'anthropic_api_key': ' sk-ant-x '}}) == 'sk-ant-x'
    assert AI.api_key({}) is None and AI.api_key(None) is None and AI.api_key({'ai': {'anthropic_api_key': ''}}) is None


def test_the_bookmark_brings_subtitles_only_for_lectures_without_chapters():
    data = {'v': [{'y': 'calcLect001', 't': 'L1', 'd': 5400, 'c': [[0, 'Intro']], 'tx': [[0, 'x']]},
                  {'y': 'calcLect002', 't': 'L2', 'd': 4800, 'c': [], 'tx': TX},
                  {'y': 'calcLect003', 't': 'L3', 'd': 6000, 'c': [], 'dl': '0:00 Welcome\n15:00 Slopes\n45:00 Power rule', 'tx': TX}]}
    got = Y.decode_grab(grab_code(data))
    assert list(got['tx']) == ['calcLect002']                 # lecture 3's description had chapters, so its subtitles aren't needed
    assert all('tx' not in v for v in got['v'])


def test_split_parts_get_topic_names_from_what_is_said_in_them(monkeypatch):
    calls = []
    fake_claude(monkeypatch, calls)
    v = {'ytId': 'calcLect002', 'title': 'Continuity', 'duration': 4800, 'chapters': Y.auto_split(4800, 20), 'done': {'1200': True}, 'notes': {}}
    other = {'ytId': 'calcLect001', 'title': 'Limits', 'duration': 5400, 'chapters': [{'start': 0, 'title': 'Intro'}, {'start': 60, 'title': 'Part 2'}]}
    n, problems = AI.name_split_lectures('k', [v, other], {'calcLect002': AI.clean_transcript(TX), 'calcLect001': AI.clean_transcript(TX)})
    assert (n, problems) == (1, [])
    assert [c['title'] for c in v['chapters']] == ['Topic 0', 'Topic 1', 'Topic 2', 'Topic 3']
    assert [c['start'] for c in v['chapters']] == [0, 1200, 2400, 3600] and v['done'] == {'1200': True}   # only names change
    assert other['chapters'][0]['title'] == 'Intro'                                                      # real chapters are never renamed
    assert len(calls) == 1 and 'topic 1 at 1200' in calls[0]['prompt'] and 'topic 0 at 0' in calls[0]['prompt']


def test_parts_with_nothing_said_in_them_keep_their_names(monkeypatch):
    fake_claude(monkeypatch)
    v = {'ytId': 'y', 'title': 'L', 'duration': 4800, 'chapters': Y.auto_split(4800, 20)}
    assert AI.name_split_lectures('k', [v], {'y': [(0, 'hi')]}) == (0, [])
    assert v['chapters'][1]['title'] == 'Part 2'


def test_a_quiz_has_usable_questions_and_makes_flashcards(monkeypatch):
    calls = []
    fake_claude(monkeypatch, calls)
    qs = AI.quiz('k', 'Calculus', 'Lecture 1', 'Limit laws', ['Intro', 'Examples'], notes='sum rule!', transcript='the sum rule says')
    assert len(qs) == 5 and qs[1] == {'q': 'Question 1?', 'choices': ['A', 'B', 'C', 'D'], 'answer': 1, 'why': 'Because 1.'}
    assert 'sum rule!' in calls[0]['prompt'] and '<transcript>' in calls[0]['prompt']
    assert AI.as_card(qs[2]) == {'q': 'Question 2?', 'a': 'C\n\nBecause 2.'}


# ---------------- in the app ----------------
def test_without_a_key_nothing_changes(data_file):
    write(data_file, website_store())
    a = open_page('watch')
    assert not a.exception, a.exception
    assert not any('Quiz me' in e.label for e in a.expander)


def open_with_key(page, **state):
    a = AppTest.from_file(HARNESS, default_timeout=90)
    a.secrets['ai'] = {'anthropic_api_key': 'sk-ant-test'}
    a.session_state['_page'] = page
    a.session_state['_clock'] = THURSDAY_4PM
    for k, v in state.items():
        a.session_state[k] = v
    return a


def test_quiz_me_on_a_chapter_and_keep_the_missed_ones_as_flashcards(data_file, monkeypatch):
    fake_claude(monkeypatch)
    write(data_file, website_store())
    a = open_with_key('watch')
    a.run()
    assert any('Quiz me on this chapter' in e.label for e in a.expander)
    click(a, '🧠 Make 5 questions')
    radios = [r for r in a.radio if r.key and r.key.startswith('quiz_')]
    assert len(radios) == 5
    radios[0].set_value(0).run()                                  # right (answer 0)
    radios = [r for r in a.radio if r.key and r.key.startswith('quiz_')]
    radios[1].set_value(0).run()                                  # wrong (answer 1)
    assert any('Right' in x.value for x in a.success) and any("It's **B**" in x.value for x in a.error)
    assert any('1 of 2 right' in x.value for x in a.caption)
    click(a, '🃏 Keep the ones I missed as flashcards')
    cards = json.loads(data_file.read_text())['cards']
    assert [(x['q'], x['a'], x['src']) for x in cards] == [('Question 1?', 'B\n\nBecause 1.', 'ai')]


def test_the_bookmark_names_split_parts_by_topic(data_file, monkeypatch):
    fake_claude(monkeypatch)
    write(data_file, M.ensure(M.empty_store()))
    data = {'p': {'id': FY.PLAYLIST, 't': 'Calculus 1 (Fake Prof)'}, 'bv': 2,
            'v': [{'y': vid, 't': t, 'd': d, 'c': [[s, n] for s, n in chs], **({} if chs else {'tx': TX})} for vid, (t, d, chs) in FY.LECTURES.items()]}
    a = open_with_key('courses')
    a.query_params['addz'] = grab_code(data)
    a.run()
    assert not a.exception, a.exception
    assert any('Named the parts of 1 lecture by topic' in x.value for x in a.success)
    saved = json.loads(data_file.read_text())
    assert [c['title'] for c in saved['videos'][1]['chapters']] == ['Topic 0', 'Topic 1', 'Topic 2', 'Topic 3']
    assert 'tx' not in json.dumps(saved['videos'])                 # subtitles are never saved with your data


def test_a_lecture_kept_whole_is_named_when_split_later(data_file, monkeypatch):
    fake_claude(monkeypatch)
    s = M.ensure(M.empty_store())
    s['py']['split'] = 0
    write(data_file, s)
    data = {'p': None, 'v': [{'y': 'calcLect002', 't': 'L2', 'd': 4800, 'c': [], 'tx': TX}]}
    a = open_with_key('watch')                      # 'keep them whole': the lecture opens on ▶ Watch with no chapters
    a.query_params['addz'] = grab_code(data)
    a.run()
    assert json.loads(data_file.read_text())['videos'][0]['chapters'] == []
    click(a, '✂️ Split into 20-min parts')
    assert [c['title'] for c in json.loads(data_file.read_text())['videos'][0]['chapters']] == ['Topic 0', 'Topic 1', 'Topic 2', 'Topic 3']


def test_a_claude_problem_is_shown_not_crashed_on(data_file, monkeypatch):
    def broken(*a, **k):
        raise AI.AIError('The Anthropic API key in the secrets was refused')
    monkeypatch.setattr(AI, '_ask', broken)
    write(data_file, website_store())
    a = open_with_key('watch')
    a.run()
    click(a, '🧠 Make 5 questions')
    assert any('key in the secrets was refused' in x.value for x in a.error)


# ---------------- the 📥 bookmark reading subtitles in a real browser (YouTube faked) ----------------
def _watch_page_with_subtitles(vid: str, panel: bool) -> str:
    title, length, chs = FY.LECTURES[vid]
    player = {'videoDetails': {'videoId': vid, 'title': title, 'lengthSeconds': str(length), 'shortDescription': 'Notes'},
              'captions': {'playerCaptionsTracklistRenderer': {'captionTracks': [
                  {'baseUrl': f'https://www.youtube.com/api/timedtext?v={vid}&lang=hi', 'languageCode': 'hi', 'kind': 'asr'},
                  {'baseUrl': f'https://www.youtube.com/api/timedtext?v={vid}&lang=en', 'languageCode': 'en', 'kind': 'asr'}]}}}
    data = {'engagementPanels': [{'engagementPanelSectionListRenderer': {'content': {'continuationItemRenderer': {
        'continuationEndpoint': {'getTranscriptEndpoint': {'params': 'PARAMS_' + vid}}}}}}] if panel else []}
    return ('<html><head><script>window.ytcfg = {d: {INNERTUBE_API_KEY: "KEY", INNERTUBE_CONTEXT: {client: {clientName: "WEB"}}}, '
            'get(k) { return this.d[k]; }};</script></head><body>' + FY._script('ytInitialPlayerResponse', player) + FY._script('ytInitialData', data) +
            f'<div>"lengthSeconds":"{length}"</div></body></html>')


@pytest.mark.parametrize('panel', [True, False])
def test_the_bookmark_reads_subtitles_from_the_transcript_panel_or_the_caption_track(panel):
    pw = pytest.importorskip('playwright.sync_api')
    seen = []

    def serve(route):
        url = route.request.url
        seen.append(url.split('?')[0])
        if '/youtubei/v1/get_transcript' in url:
            body = json.loads(route.request.post_data)
            assert body['params'] == 'PARAMS_calcLect002' and body['context']['client']['clientName'] == 'WEB'
            segs = [{'transcriptSegmentRenderer': {'startMs': str(s * 1000), 'snippet': {'runs': [{'text': f'panel words at {s}'}]}}} for s in range(0, 4800, 10)]
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'actions': [{'x': {'initialSegments': segs}}]}))
        if '/api/timedtext' in url:
            assert 'lang=en' in url and 'fmt=json3' in url                       # English first, as JSON
            ev = [{'tStartMs': s * 1000, 'segs': [{'utf8': f'caption words at {s}'}]} for s in range(0, 4800, 10)] + [{'tStartMs': 5}]
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'events': ev}))
        vid = url.split('v=')[1][:11] if 'v=' in url else 'calcLect002'
        return route.fulfill(status=200, content_type='text/html', body=_watch_page_with_subtitles(vid, panel))

    try:
        with pw.sync_playwright() as p:
            exe = os.environ.get('CHAPTERBOX_CHROMIUM')                      # a Chromium of your own, if Playwright has none
            b = p.chromium.launch(**({'executable_path': exe} if exe else {}))
            page = b.new_page()
            page.route('https://www.youtube.com/**', serve)
            page.goto('https://www.youtube.com/watch?v=calcLect002')
            page.evaluate('window.__chapterboxTest = true')
            out = page.evaluate('(' + Y.GRABBER + ')("https://app.example/courses")')
            b.close()
    except Exception as e:                                                       # noqa: BLE001
        if 'Executable doesn' in str(e) or 'executable' in str(e).lower():
            pytest.skip('no browser here')
        raise
    data = Y.decode_grab(out['code'])
    tx = AI.clean_transcript(data['tx']['calcLect002'])
    word = 'panel' if panel else 'caption'
    assert tx[0] == (0, f'{word} words at 0 {word} words at 10 {word} words at 20')        # 30-second pieces
    assert tx[1][0] == 30 and tx[-1][0] >= 4700
    assert ('https://www.youtube.com/api/timedtext' in seen) != panel
