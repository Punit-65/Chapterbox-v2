"""👥 Friends, like YPT: accounts, groups with invite codes, the live board (today, this week, this month)."""
import json

import pytest

from chapterbox import model as M
from chapterbox import social as SO
from chapterbox import storage as ST
from tests.fake_supabase import FakeSupabase
from tests.fixtures import at
from tests.test_app import THURSDAY_4PM, open_page, text_of, write

DAY = '2026-12-03'                    # a Thursday
TS = THURSDAY_4PM.timestamp()


def studied_store(today_secs=3600, run_start=None):
    s = M.ensure(M.empty_store())
    s['stats'] = {DAY: {'s': today_secs - 600, 'x': 600, 'c': 2}, M.add_days(DAY, -1): {'s': 1800, 'c': 1}, M.add_days(DAY, -9): {'s': 999, 'c': 0}}
    s['settings']['goal'] = 120
    if run_start:
        s['py']['run'] = {'id': 'self-x', 'start': run_start}
    return s


def person(uid='u1', **kw):
    return {'id': uid, 'name': 'Asha', 'status': '', 'tz': 'Asia/Kolkata', 'day': DAY, 'today': 1800, 'goal': 3600, 'streak': 4, 'since': None,
            'updated_at': '2026-12-03T10:00:00+00:00', **kw}


def iso(ts):
    return SO._iso(ts)


# ---------------- your numbers ----------------
def test_your_numbers_are_only_study_time_goal_and_streak():
    c = SO.my_card(studied_store(), DAY, 7200)
    assert c == {'tz': 'Asia/Kolkata', 'day': DAY, 'today': 3600, 'goal': 7200, 'streak': 2, 'since': None}
    assert SO.my_card(studied_store(run_start=TS - 300), DAY, 0)['since'] == iso(TS - 300)
    assert SO.my_days(studied_store(), DAY, 35) == {DAY: 3600, M.add_days(DAY, -1): 1800, M.add_days(DAY, -9): 999}
    assert SO.my_days(studied_store(), DAY, 2) == {DAY: 3600, M.add_days(DAY, -1): 1800}


# ---------------- someone, right now ----------------
def test_today_counts_and_a_running_timer_keeps_ticking():
    assert SO.live(person(), THURSDAY_4PM) == {'today': 1800, 'studying': False, 'streak': 4, 'day': DAY}
    r = SO.live(person(since=iso(TS - 600)), THURSDAY_4PM)
    assert r['studying'] and r['today'] == 2400


def test_yesterdays_row_means_nothing_studied_yet_today():
    assert SO.live(person(day='2026-12-02'), THURSDAY_4PM)['today'] == 0
    assert SO.live(person(day='2026-12-02'), THURSDAY_4PM)['streak'] == 4         # the streak holds until a whole day is missed
    assert SO.live(person(day='2026-11-30'), THURSDAY_4PM)['streak'] == 0
    assert SO.live(person(day=None), THURSDAY_4PM)['today'] == 0


def test_each_person_has_their_own_day():
    # 2 AM Friday in India is still Thursday evening in London
    assert SO.live(person(tz='Europe/London'), at(2026, 12, 4, 2, 0))['today'] == 1800
    assert SO.live(person(), at(2026, 12, 4, 2, 0))['today'] == 0
    assert SO.live(person(tz='Not/AZone'), THURSDAY_4PM)['day'] == DAY                 # a strange time zone: UTC


def test_a_timer_running_past_midnight_counts_from_midnight_and_a_forgotten_one_not_at_all():
    r = SO.live(person(since=iso(at(2026, 12, 3, 23, 30).timestamp())), at(2026, 12, 4, 0, 30))
    assert r['studying'] and r['today'] == 1800
    assert not SO.live(person(since=iso(TS - 9 * 3600)), THURSDAY_4PM)['studying']


def test_weeks_start_on_monday_and_months_on_the_first():
    assert SO.period_start(DAY, 'today') == DAY
    assert SO.period_start(DAY, 'week') == '2026-11-30'
    assert SO.period_start('2026-11-30', 'week') == '2026-11-30'
    assert SO.period_start(DAY, 'month') == '2026-12-01'


def test_the_ranking_for_today_this_week_and_this_month():
    people = [person('a', name='Asha', today=1800), person('b', name='Bo', today=600, since=iso(TS - 3000)), person('c', name='Cy', day='2026-11-29', today=9000)]
    days = [{'user_id': 'a', 'day': '2026-12-01', 'secs': 3600}, {'user_id': 'a', 'day': DAY, 'secs': 1800},
            {'user_id': 'c', 'day': '2026-11-29', 'secs': 9000}, {'user_id': 'b', 'day': '2026-11-30', 'secs': 7200}]
    today = SO.ranking(people, days, 'today', THURSDAY_4PM, me='a')
    assert [(r['name'], r['total'], r['studying']) for r in today] == [('Bo', 3600, True), ('Asha', 1800, False), ('Cy', 0, False)]
    assert today[1]['me'] and not today[0]['me']
    week = SO.ranking(people, days, 'week', THURSDAY_4PM)
    assert [(r['name'], r['total']) for r in week] == [('Bo', 10800), ('Asha', 5400), ('Cy', 0)]       # Cy's Sunday was last week
    month = SO.ranking(people, days, 'month', THURSDAY_4PM)
    assert [(r['name'], r['total']) for r in month] == [('Asha', 5400), ('Bo', 3600), ('Cy', 0)]       # Bo's Monday was in November


def test_last_seen():
    assert SO.ago(None, TS) == 'not seen yet'
    assert SO.ago(TS - 30, TS) == 'just now'
    assert SO.ago(TS - 600, TS) == '10 min ago'
    assert SO.ago(TS - 3 * 3600, TS) == '3 h ago'
    assert SO.ago(TS - 3 * 86400, TS) == '3 d ago'


# ---------------- the client ----------------
def client(fake):
    return SO.Client('https://x.supabase.co', 'sb_publishable_x', http=fake)


def test_login_mistakes_are_said_plainly():
    fake = FakeSupabase()
    fake.add_user('a@x.in', 'secret1', 'Asha')
    with pytest.raises(SO.SocialError, match='Wrong email or password'):
        client(fake).sign_in('a@x.in', 'nope')
    with pytest.raises(SO.SocialError, match='log in instead'):
        client(fake).sign_up('a@x.in', 'secret1', 'Asha')
    with pytest.raises(SO.SocialError, match='Log in first'):
        client(fake).groups()


def test_email_confirmation_first_means_no_session_yet():
    fake = FakeSupabase(confirm_email=True)
    cl = client(fake)
    assert cl.sign_up('a@x.in', 'secret1', 'Asha') is None and cl.session is None
    with pytest.raises(SO.SocialError, match='Open the link'):
        cl.sign_in('a@x.in', 'secret1')


def test_staying_logged_in_uses_each_refresh_token_once_and_keeps_the_newest():
    fake = FakeSupabase()
    fake.add_user('a@x.in', 'secret1', 'Asha')
    first = client(fake).sign_in('a@x.in', 'secret1')
    kept = []
    cl = client(fake)
    cl.on_refresh = kept.append
    cl.resume(first['refresh'])
    assert kept and kept[-1]['refresh'] != first['refresh'] and cl.uid == first['uid']
    with pytest.raises(SO.SocialError):
        client(fake).resume(first['refresh'])                                   # used already
    fake.access.clear()                                                         # the access token ran out early
    assert cl.groups() == [] and len(kept) == 2                                  # refreshed by itself, and kept
    cl.session['expires'] = fake.now + 10                                       # about to run out: refreshed first
    cl.groups()
    assert len(kept) == 3


def test_your_login_never_goes_into_a_backup_and_yours_wins_between_devices():
    s = studied_store()
    s['py']['account'] = {'rt': 'rt-secret', 'uid': 'u', 'email': 'a@x.in'}
    out = json.loads(ST.export_backup(s))
    assert 'account' not in out['py'] and s['py']['account']['rt'] == 'rt-secret'
    base = json.loads(json.dumps(s))
    phone, laptop = json.loads(json.dumps(s)), json.loads(json.dumps(s))
    phone['py']['account'] = {'rt': 'rt-phone', 'uid': 'u'}
    laptop['py']['account'] = {'rt': 'rt-laptop', 'uid': 'u'}
    assert ST.merge_into(laptop, base, phone)['py']['account']['rt'] == 'rt-laptop'


# ---------------- the 👥 Friends page ----------------
@pytest.fixture
def data_file(tmp_path, monkeypatch):
    path = tmp_path / 'chapterbox_data.json'
    monkeypatch.setenv('CHAPTERBOX_DATA', str(path))
    return path


def click(a, label):
    next(b for b in a.button if b.label == label).click().run()
    assert not a.exception, a.exception


def submit(a, form_label):
    """Press a form's button (AppTest lists them with the buttons)."""
    click(a, form_label)


def box(a, label):
    return next(t for t in a.text_input if t.label == label)


def test_without_a_project_the_page_says_how_to_set_one_up(data_file):
    a = open_page('friends')
    assert not a.exception and '[social]' in text_of(a)


def test_sign_up_make_a_group_a_friend_joins_and_the_board_ranks_you(data_file):
    fake = FakeSupabase()
    write(data_file, studied_store())
    a = open_page('friends', _social_http=fake)
    assert 'Create account' in text_of(a) and not [c for c in fake.calls if c[1].split('?')[0] in ('profiles', 'daily', 'groups', 'members')]
    box(a, 'Your name (what friends see)').set_value('Punit')
    next(t for t in a.text_input if t.key == 'so_new_email').set_value('p@x.in')
    next(t for t in a.text_input if t.key == 'so_new_pw').set_value('secret1')
    submit(a, 'Create account')
    me = fake.users['p@x.in']['id']
    assert fake.profiles[me]['name'] == 'Punit' and fake.profiles[me]['today'] == 3600 and fake.profiles[me]['goal'] == 7200
    assert fake.daily[(me, DAY)] == 3600 and fake.daily[(me, M.add_days(DAY, -9))] == 999        # your last weeks go up once
    saved = json.loads(data_file.read_text())['py']['account']
    assert saved['rt'] in fake.refresh and saved['email'] == 'p@x.in'                             # you stay logged in
    assert "You aren’t in a group yet" in text_of(a)

    box(a, 'Group name').set_value('Night owls')
    submit(a, 'Make it')
    g = next(iter(fake.groups.values()))
    assert g['owner'] == me and any(g['code'] in str(c.value) for c in a.code)

    asha = fake.add_user('asha@x.in', name='Asha', profile={'day': DAY, 'today': 5400, 'goal': 3600, 'streak': 3, 'since': iso(TS - 600),
                                                               'status': 'Boards in 40 days'})
    fake.members[(g['id'], asha)] = 'x'
    fake.daily[(asha, '2026-12-01')] = 7200
    click(a, '🔄')
    t = text_of(a)
    assert '🥇 🟢 **Asha**' in t and '🥈 ⚪ **Punit** (you)' in t                              # 1h 30m + 10 min running beats your 1h
    assert '## 1:40:00' in t and '## 1:00:00' in t and '🟢 1 studying now' in t
    assert 'Boards in 40 days' in t

    a.segmented_control(key='so_period').set_value('week').run()
    assert not a.exception, a.exception
    assert '## 3:40:00' in text_of(a)                                                          # Asha's Tuesday counts this week


def test_a_new_session_stays_logged_in_and_you_can_log_out(data_file):
    fake = FakeSupabase()
    uid = fake.add_user('p@x.in', name='Punit', profile={})
    rt = client(fake).sign_in('p@x.in', 'secret1')['refresh']
    s = studied_store()
    s['py']['account'] = {'rt': rt, 'uid': uid, 'email': 'p@x.in'}
    write(data_file, s)
    a = open_page('friends', _social_http=fake)
    assert not a.exception, a.exception
    assert 'Punit' in text_of(a) and 'Log out' in text_of(a)
    new_rt = json.loads(data_file.read_text())['py']['account']['rt']
    assert new_rt != rt and new_rt in fake.refresh                                              # the new token is kept
    assert fake.profiles[uid]['today'] == 3600                                                  # your numbers went up
    click(a, 'Log out')
    assert 'rt' not in json.loads(data_file.read_text())['py']['account']
    assert 'Create account' in text_of(a)


def test_an_old_login_that_stopped_working_asks_you_to_log_in_again(data_file):
    fake = FakeSupabase()
    fake.add_user('p@x.in', name='Punit', profile={})
    s = studied_store()
    s['py']['account'] = {'rt': 'rt-gone', 'uid': 'x', 'email': 'p@x.in'}
    write(data_file, s)
    a = open_page('friends', _social_http=fake)
    assert not a.exception, a.exception
    assert 'Please log in again' in text_of(a)
    assert next(t for t in a.text_input if t.key == 'so_email').value == 'p@x.in'
    acc = json.loads(data_file.read_text())['py']['account']
    assert acc['email'] == 'p@x.in' and 'rt' not in acc


def test_starting_a_timer_anywhere_shows_you_studying_at_once(data_file):
    fake = FakeSupabase()
    uid = fake.add_user('p@x.in', name='Punit', profile={})
    s = studied_store()
    s['py']['account'] = {'rt': client(fake).sign_in('p@x.in', 'secret1')['refresh'], 'uid': uid, 'email': 'p@x.in'}
    write(data_file, s)
    a = open_page('self', _social_http=fake)                                                   # 📖 Self study, not the Friends page
    assert not a.exception, a.exception
    assert fake.profiles[uid]['since'] is None
    a.button(key='ss_start').click().run()
    assert not a.exception, a.exception
    assert fake.profiles[uid]['since'] is not None


# ---------------- Continue with Google ----------------
def test_back_to_the_friends_page_from_any_page():
    assert SO.back_address('https://cb.streamlit.app/') == 'https://cb.streamlit.app/friends'
    assert SO.back_address('https://cb.streamlit.app/watch?x=1') == 'https://cb.streamlit.app/friends'
    assert SO.back_address('https://cb.streamlit.app/friends?code=abc') == 'https://cb.streamlit.app/friends'
    assert SO.back_address('http://localhost:8501') == 'http://localhost:8501/friends'


def test_google_sign_in_round_trip_with_the_client():
    fake = FakeSupabase()
    cl = client(fake)
    v = SO.new_verifier()
    back, code = fake.google_says_yes(cl.google_url('https://cb.streamlit.app/friends', v), 'g@gmail.com')
    assert back == 'https://cb.streamlit.app/friends'
    with pytest.raises(SO.SocialError):
        client(fake).google_done(code, SO.new_verifier())                   # someone without the secret half: no
    back, code = fake.google_says_yes(cl.google_url('https://cb.streamlit.app/friends', v), 'g@gmail.com')
    s = cl.google_done(code, v)
    assert s['email'] == 'g@gmail.com' and cl.uid == fake.users['g@gmail.com']['id']
    with pytest.raises(SO.SocialError):
        cl.google_done(code, v)                                              # a code works once


def test_continue_with_google_on_the_page(data_file):
    fake = FakeSupabase()
    write(data_file, studied_store())
    a = open_page('friends', _social_http=fake)
    assert not a.exception, a.exception
    btn = a.get('link_button')[0].proto
    assert btn.label == 'Continue with Google'
    verifier = json.loads(data_file.read_text())['py']['account']['pkce']                 # kept: Google comes back to a new page
    _, code = fake.google_says_yes(btn.url, 'punit@gmail.com', 'Punit J')
    b = open_page('friends', _social_http=fake)                                          # the new tab Google opens
    b.query_params['code'] = code
    b.run()
    assert not b.exception, b.exception
    uid = fake.users['punit@gmail.com']['id']
    assert fake.profiles[uid]['name'] == 'punit' and fake.profiles[uid]['today'] == 3600
    acc = json.loads(data_file.read_text())['py']['account']
    assert acc['rt'] in fake.refresh and 'pkce' not in acc and acc['email'] == 'punit@gmail.com'
    assert "You aren’t in a group yet" in text_of(b) and 'code' not in b.query_params
    assert verifier


def test_google_not_turned_on_yet_says_so(data_file):
    a = open_page('friends', _social_http=FakeSupabase(google=False))
    assert not a.exception and 'isn’t turned on in your Supabase project' in text_of(a)
    assert not a.get('link_button')


# ---------------- 🏠 the first time the app opens ----------------
def test_home_offers_google_sign_in_the_first_time(data_file):
    fake = FakeSupabase()
    write(data_file, studied_store())
    a = open_page('home', _social_http=fake)
    assert not a.exception, a.exception
    assert 'Sign in to study with friends' in text_of(a)
    btn = a.get('link_button')[0].proto
    assert btn.label == 'Continue with Google'
    _, code = fake.google_says_yes(btn.url, 'punit@gmail.com', 'Punit J')
    b = open_page('friends', _social_http=fake)
    b.query_params['code'] = code
    b.run()
    assert not b.exception, b.exception
    c = open_page('home', _social_http=fake)                                             # signed in: the card is gone
    assert not c.exception, c.exception
    assert 'Sign in to study with friends' not in text_of(c)


def test_not_now_hides_the_sign_in_card_for_good(data_file):
    write(data_file, studied_store())
    a = open_page('home', _social_http=FakeSupabase())
    click(a, 'Not now')
    assert 'Sign in to study with friends' not in text_of(a)
    assert json.loads(data_file.read_text())['py']['account']['skip'] is True
    assert 'Sign in to study with friends' not in text_of(open_page('home', _social_http=FakeSupabase()))


def test_without_the_setup_home_points_to_friends(data_file):
    write(data_file, studied_store())
    a = open_page('home')
    assert not a.exception, a.exception
    assert 'one-time setup first' in text_of(a) and not a.get('link_button')
    click(a, '👥 Open Friends')
    assert '[social]' in text_of(a)


def test_back_address_inside_streamlit_cloud():
    assert SO.back_address('https://cb.streamlit.app/~/+/') == 'https://cb.streamlit.app/friends'
    assert SO.back_address('https://cb.streamlit.app/~/+/coach') == 'https://cb.streamlit.app/friends'
