"""👥 Friends, like YPT's groups: log in, make a group or join one with its code, and see everyone's study time today
(this week, this month), who is studying right now, goals and streaks. How it works: chapterbox/social.py."""
from __future__ import annotations

import time

import streamlit as st

from .. import model as M
from .. import social as SO
from . import state as S

FRESH = 60               # seconds a group's board is kept before it is read again
COLS = 3                 # tiles in a row (a phone stacks them)
FORGET = ('social_error', 'social_profile', 'social_groups', 'social_board', 'social_card', 'social_backfilled')


def page():
    st.title('👥 Friends')
    cl = S.social()
    if cl is None:
        setup_note()
        return
    if not cl.session and google_return(cl):
        return
    if st.session_state.get('social_error'):
        st.warning(st.session_state.social_error)
    if not cl.session:
        login(cl)
        return
    me = my_profile(cl)
    if me is None:
        return
    S.share_card()                   # keep your numbers current while the page is open
    groups = my_groups(cl)
    top(me)
    if not groups:
        st.info('You aren’t in a group yet. Make one and send its code to your friends, or join theirs with the code they sent you.')
        new_or_join(cl, open_=True)
    else:
        names = {g['id']: g['name'] for g in groups}
        if st.session_state.get('so_next_pick') in names:        # a group you just made or joined
            st.session_state.group_pick = st.session_state.pop('so_next_pick')
        pick = st.session_state.get('group_pick')
        if pick not in names:
            pick = groups[0]['id']
        if len(groups) > 1:
            pick = st.segmented_control('Group', list(names), format_func=names.get, default=pick, key='group_pick',
                                        label_visibility='collapsed') or pick
        g = next(x for x in groups if x['id'] == pick)
        board(g['id'])
        group_box(cl, g)
        new_or_join(cl)
    account(cl, me)


def setup_note():
    st.info('**Study with friends, like YPT:** an account for each of you, groups you join with a code, and a board of '
            'everyone’s study time.\n\nIt needs a free Supabase project that you and your friends share. One person makes it '
            '(about 5 minutes, see `supabase/README.md`), then everyone adds the same two lines to their app’s secrets:\n\n'
            '```toml\n[social]\nurl = "https://xxxx.supabase.co"\nkey = "sb_publishable_..."\n```')


# ---------------- logging in ----------------
def login(cl: SO.Client):
    st.markdown('Log in to study with your friends: groups, a live board of everyone’s study time, streaks.')
    st.caption('Shared with people in your groups: your name, a status line, your study time per day, your daily goal, your streak and '
               'whether a timer is running. Never your courses or notes.')
    google(cl)
    with st.expander('Or use an email and password'):
        a, b = st.tabs(['Log in', 'Create account'])
        acc = S.store()['py'].get('account') or {}
        with a:
            with st.form('so_login'):
                email = st.text_input('Email', value=acc.get('email') or '', key='so_email')
                pw = st.text_input('Password', type='password', key='so_pw')
                if st.form_submit_button('Log in', type='primary'):
                    try:
                        sess = cl.sign_in(email, pw)
                    except Exception as e:
                        st.error(str(e))
                    else:
                        logged_in(sess)
            st.caption('Forgot your password? Ask the person who set up your group’s Supabase project: they can help '
                       'from Supabase → Authentication → Users.')
        with b:
            with st.form('so_signup'):
                name = st.text_input('Your name (what friends see)', max_chars=30, key='so_new_name')
                email = st.text_input('Email', key='so_new_email')
                pw = st.text_input('Password (at least 6 characters)', type='password', key='so_new_pw')
                if st.form_submit_button('Create account', type='primary'):
                    if not name.strip():
                        st.error('Pick a name your friends will recognise')
                    elif len(pw) < 6:
                        st.error('The password needs at least 6 characters')
                    else:
                        try:
                            sess = cl.sign_up(email, pw, name)
                        except Exception as e:
                            st.error(str(e))
                        else:
                            st.session_state.so_pending_name = name.strip()[:30]
                            if sess:
                                logged_in(sess)
                            else:
                                st.success('Account made. Open the link in the email you just got, then log in here.')


def google(cl: SO.Client, note: bool = True) -> bool:
    """'Continue with Google': Google checks who you are, Supabase sends you back to 👥 Friends with a one-time code.
    False (and nothing shown, unless note) when the project hasn't turned Google on."""
    if 'social_providers' not in st.session_state:
        st.session_state.social_providers = cl.providers()
    on = st.session_state.social_providers
    if on and not on.get('google'):
        if note:
            st.info('**Continue with Google** isn’t turned on in your Supabase project yet: see “Google sign-in” in `supabase/README.md`. '
                    'You can use an email and password below meanwhile.')
        return False
    s = S.store()
    acc = s['py'].setdefault('account', {})
    if not acc.get('pkce'):                  # kept with your data: Google sends you back to a new page of the app
        acc['pkce'] = SO.new_verifier()
        S._save_quietly()
    here = S.social_cfg().get('app_url') or getattr(st.context, 'url', '') or ''
    st.link_button('Continue with Google', cl.google_url(SO.back_address(here), acc['pkce']), type='primary', icon=':material/login:', width='stretch')
    st.caption('Opens Google in a new tab, then brings you back to 👥 Friends (log in to the app there if it asks).')
    return True


def home_card():
    """🏠 The first time the app opens: sign in with Google to study with friends. It stays until you sign in (on any
    of your devices) or press Not now."""
    s = S.store()
    acc = s['py'].get('account') or {}
    if acc.get('rt') or acc.get('skip'):
        return
    cl = S.social()
    if cl is not None and cl.session:
        return
    with st.container(border=True, key='signin_card'):
        st.markdown('#### 👋 Sign in to study with friends')
        st.caption('Groups with your friends and a live board of everyone’s study time and streaks, like YPT. '
                   'Only your study time is shared, never your courses or notes.')
        shown = google(cl, note=False) if cl is not None else False
        if not shown:
            st.caption('Google sign-in needs a one-time setup first: 👥 Friends shows how.' if cl is None else
                       'Sign in on 👥 Friends.')
        a, b = st.columns(2)
        if not shown and a.button('👥 Open Friends', key='signin_open', width='stretch'):
            st.switch_page(st.session_state.pages['friends'])
        if b.button('Not now', key='signin_skip', width='stretch'):
            s['py'].setdefault('account', {})['skip'] = True
            S.save()
            st.rerun()


def google_return(cl: SO.Client) -> bool:
    """Back from Google: ?code=... (or ?error=...) on this page's address."""
    qp = st.query_params
    if qp.get('error_description') or qp.get('error'):
        st.error(f"Google sign-in didn't work: {qp.get('error_description') or qp.get('error')}")
        for k in ('error', 'error_code', 'error_description'):
            qp.pop(k, None)
        return False
    code = qp.get('code')
    if not code:
        return False
    qp.pop('code', None)
    verifier = (S.store()['py'].get('account') or {}).get('pkce')
    if not verifier:
        st.error('That Google sign-in started somewhere else. Press Continue with Google again.')
        return False
    try:
        sess = cl.google_done(code, verifier)
    except Exception as e:
        st.error(f"Google sign-in didn't work: {e}. Press Continue with Google again.")
        return False
    logged_in(sess)
    return True


def logged_in(sess: dict):
    S._keep_login(sess)
    for k in FORGET:
        st.session_state.pop(k, None)
    st.rerun()


def my_profile(cl: SO.Client) -> dict | None:
    """Your row; made the first time you come here (the name you signed up with, or the start of your email)."""
    p = st.session_state.get('social_profile')
    if p:
        return p
    try:
        p = cl.profile()
        if p is None:
            name = st.session_state.pop('so_pending_name', None) or (cl.session.get('email') or 'me').split('@')[0][:30]
            s = S.store()
            k, _ = S.today_now()
            cl.save_profile({'name': name, **SO.my_card(s, k, S.daily_goal(s, k))})
            p = cl.profile() or {'id': cl.uid, 'name': name}
    except Exception as e:
        st.error(f'Couldn’t reach your study groups: {e}')
        if st.button('Try again'):
            st.rerun()
        return None
    st.session_state.social_profile = p
    return p


def my_groups(cl: SO.Client, refresh: bool = False) -> list[dict]:
    hit = st.session_state.get('social_groups')
    if hit and not refresh and time.time() - hit[0] < FRESH:
        return hit[1]
    try:
        gs = cl.groups()
    except Exception as e:
        st.error(str(e))
        return hit[1] if hit else []
    st.session_state.social_groups = (time.time(), gs)
    return gs


def forget_groups():
    st.session_state.pop('social_groups', None)
    st.session_state.pop('social_board', None)


# ---------------- the top: you, today ----------------
def top(me: dict):
    s = S.store()
    k, _ = S.today_now()
    run = S.running()
    today = M.studied(s['stats'].get(k)) + (max(0.0, S.now_ts() - run['start']) if run and run.get('start') else 0)
    with st.container(border=True):
        a, b = st.columns([3, 2])
        a.markdown(f"### {'🟢' if run else '⚪'} {me.get('name') or 'You'}")
        if me.get('status'):
            a.caption(me['status'])
        b.metric('You today', clock(today), help='Counts the timer that is running now too')


def clock(sec: float) -> str:
    """Study time like YPT shows it: 0:00:00."""
    sec = max(0, int(sec or 0))
    return f'{sec // 3600}:{sec % 3600 // 60:02d}:{sec % 60:02d}'


# ---------------- a group's board ----------------
def read_board(gid: str, period: str, refresh: bool = False):
    cl = S.social()
    k, _ = S.today_now()
    since = M.add_days(SO.period_start(k, period), -1)       # a day early: friends in other time zones
    key = (gid, since)
    hit = st.session_state.get('social_board')
    if hit and hit[0] == key and not refresh and time.time() - hit[1] < FRESH:
        return hit[2]
    data = cl.board(gid, since)
    st.session_state.social_board = (key, time.time(), data)
    return data


@st.fragment(run_every=FRESH)
def board(gid: str):
    a, b = st.columns([4, 1])
    period = a.segmented_control('Period', list(SO.PERIODS), format_func=SO.PERIODS.get, default='today', key='so_period',
                                 label_visibility='collapsed') or 'today'
    refresh = b.button('🔄', help='Refresh now', width='stretch')
    try:
        people, days = read_board(gid, period, refresh)
    except Exception as e:
        st.error(f'Couldn’t read the group: {e}')
        return
    cl = S.social()
    now = S.clock()
    rows = SO.ranking(people, days, period, now, cl.uid if cl else None)
    on = sum(r['studying'] for r in rows)
    st.caption(f"{len(rows)} member{'s' if len(rows) != 1 else ''} · 🟢 {on} studying now")
    for i in range(0, len(rows), COLS):
        cols = st.columns(COLS)
        for c, (n, r) in zip(cols, enumerate(rows[i:i + COLS], start=i + 1)):
            with c.container(border=True):
                tile(n, r, period, now.timestamp())


def tile(n: int, r: dict, period: str, now: float):
    medal = {1: '🥇', 2: '🥈', 3: '🥉'}.get(n, f'{n}.')
    you = ' (you)' if r['me'] else ''
    st.markdown(f"{medal} {'🟢' if r['studying'] else '⚪'} **{r['name']}**{you}")
    st.markdown(f"## {clock(r['total'])}")
    if period == 'today' and r['goal']:
        st.progress(min(1.0, r['today'] / r['goal']), text=f"{int(100 * r['today'] / r['goal'])}% of {M.fmt_dur(r['goal'])}")
    bits = [f"🔥 {r['streak']}"] + (['studying now'] if r['studying'] else [SO.ago(r['seen'], now)])
    st.caption(' · '.join(bits) + (f"  \n{r['status']}" if r['status'] else ''))


# ---------------- groups: make, join, invite, leave ----------------
def group_box(cl: SO.Client, g: dict):
    mine = g.get('owner') == cl.uid
    with st.expander(f"ℹ️ {g['name']}: invite code, {'settings' if mine else 'leave'}"):
        if g.get('about'):
            st.markdown(g['about'])
        st.markdown('**Invite code** · friends join with it (👥 Friends → Make a group or join one)')
        st.code(g['code'], language=None)
        if mine:
            with st.form(f"so_edit_{g['id']}"):
                name = st.text_input('Name', value=g['name'], max_chars=40)
                about = st.text_area('About', value=g.get('about') or '', max_chars=200)
                if st.form_submit_button('Save'):
                    act(lambda: cl.edit_group(g['id'], {'name': name.strip()[:40] or g['name'], 'about': about.strip()[:200]}), 'Saved')
            hit = st.session_state.get('social_board')
            people = hit[2][0] if hit and hit[0][0] == g['id'] else []
            others = {p['id']: p.get('name') or 'Someone' for p in people if p['id'] != cl.uid}
            if others:
                who = st.selectbox('Take someone out of the group', [''] + list(others), format_func=lambda i: others.get(i, '…'))
                if who and st.button('Take out'):
                    act(lambda: cl.leave_group(g['id'], who), 'Taken out of the group')
            if st.button('🗑 Delete this group', help='For everyone in it. Their own study time stays.'):
                st.session_state.so_confirm_delete = g['id']
            if st.session_state.get('so_confirm_delete') == g['id']:
                st.warning(f"Delete **{g['name']}** for everyone?")
                if st.button('Yes, delete it', type='primary'):
                    st.session_state.pop('so_confirm_delete', None)
                    act(lambda: cl.delete_group(g['id']), 'Group deleted')
        elif st.button('🚪 Leave this group'):
            act(lambda: cl.leave_group(g['id']), 'You left the group')


def new_or_join(cl: SO.Client, open_: bool = False):
    with st.expander('➕ Make a group or join one', expanded=open_):
        a, b = st.columns(2)
        with a.form('so_new_group', clear_on_submit=True):
            st.markdown('**Make a group**')
            name = st.text_input('Group name', max_chars=40, placeholder='e.g. JEE 2027 night owls')
            about = st.text_input('About (optional)', max_chars=200)
            if st.form_submit_button('Make it', type='primary'):
                if not name.strip():
                    st.error('Give it a name')
                else:
                    def mk():
                        g = cl.create_group(name.strip()[:40], about.strip()[:200])
                        st.session_state.so_next_pick = (g or {}).get('id')
                    act(mk, '👥 Group made. Send its invite code to your friends')
        with b.form('so_join', clear_on_submit=True):
            st.markdown('**Join a group**')
            code = st.text_input('Invite code', max_chars=20, placeholder='8 letters and numbers')
            if st.form_submit_button('Join'):
                if not code.strip():
                    st.error('Paste the code your friend sent you')
                else:
                    def jn():
                        g = cl.join_group(code)
                        st.session_state.so_next_pick = (g or {}).get('id')
                    act(jn, '👥 You joined')


def act(fn, msg: str):
    try:
        fn()
    except Exception as e:
        st.error(str(e))
        return
    forget_groups()
    st.toast(msg)
    st.rerun()


# ---------------- you ----------------
def account(cl: SO.Client, me: dict):
    with st.expander('🙂 Your profile'):
        with st.form('so_me'):
            name = st.text_input('Name', value=me.get('name') or '', max_chars=30)
            status = st.text_input('Status (a short line friends see)', value=me.get('status') or '', max_chars=80, placeholder='e.g. Boards in 40 days 💪')
            if st.form_submit_button('Save'):
                try:
                    cl.save_profile({'name': name.strip()[:30] or me.get('name') or 'me', 'status': status.strip()[:80]})
                except Exception as e:
                    st.error(str(e))
                else:
                    st.session_state.pop('social_profile', None)
                    forget_groups()
                    st.toast('Saved')
                    st.rerun()
        st.caption(f"Logged in as {cl.session.get('email') or 'you'}")
        if st.button('Log out'):
            cl.sign_out()
            s = S.store()
            s['py']['account'] = {'email': (s['py'].get('account') or {}).get('email')}
            for k in FORGET:
                st.session_state.pop(k, None)
            S.save('Logged out')
            st.rerun()
