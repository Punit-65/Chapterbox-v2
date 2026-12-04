"""The data model's small rules: auto-play next, title-only difficulty, ❓ marks in the website's format."""
import json

from chapterbox import model as M
from tests.fixtures import build


def test_auto_play_next_follows_the_websites_setting_until_you_change_it_here():
    s = M.ensure(M.empty_store())
    assert M.auto_next(s) is True
    s['settings']['autoNext'] = False                 # switched off on the website, then imported
    assert M.auto_next(s) is False
    M.set_auto_next(s, True)                          # switched here: both places agree, so a backup carries it back
    assert M.auto_next(s) is True and s['settings']['autoNext'] is True and s['py']['autonext'] is True
    s['py']['autonext'] = False                       # what older versions of this app saved
    assert M.auto_next(s) is False


def test_title_rules_alone_ignore_your_ratings_and_change_nothing():
    s, _ = build('college_morning')
    M.ensure(s)
    o = next(c for c in s['courses'] if c['id'] == 'PLcs50')
    v = M.course_videos(s, o)[0]
    keys = [c['key'] for c in M.chapters(s, v)]
    v['rate'] = {keys[0]: 3, keys[1]: 1}
    v['diffSet'] = {keys[2]: 5}
    before = json.dumps(s, sort_keys=True)
    with_r, bare = M.rule_difficulty(s, o), M.rule_difficulty(s, o, use_ratings=False)
    assert json.dumps(s, sort_keys=True) == before
    assert with_r[f"{v['id']}:{keys[0]}"] == 4.5 and with_r[f"{v['id']}:{keys[2]}"] == 5
    v.pop('rate'), v.pop('diffSet')
    assert bare == M.rule_difficulty(s, o)            # exactly what the rules say with no ratings at all


def test_confusing_moments_are_saved_like_the_website_saves_them():
    v = {'id': 'v1', 'duration': 900}
    d = M.add_doubt(v, 125.4, 1764850000000)
    assert set(d) == {'id', 't', 'at'} and d['t'] == 125 and d['id'].startswith('q') and d['at'] == 1764850000000
    assert M.add_doubt(v, 127, 1764850001000) is None            # already marked a moment ago
    v['doubts'][0]['ok'] = 1764850002000                         # cleared: the same moment can be marked again
    assert M.add_doubt(v, 126, 1764850003000) is not None
    c = {'start': 120, 'end': 300}
    assert [x['t'] for x in M.doubts_in(v, c)] == [125, 126]
    assert M.doubts_in(v, {'start': 300, 'end': None}) == []
    assert M.doubt_note({'q': 'old app text'}) == 'old app text' and M.doubt_note({'note': 'website', 'q': 'x'}) == 'website'
