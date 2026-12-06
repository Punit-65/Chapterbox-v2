"""👥 Study with friends: today's study time for you and your friends, side by side (off until you turn it on).

How it works is in chapterbox/friends.py: each of you shares a small card through a secret GitHub gist, and its id is
your friend code."""
from __future__ import annotations

import time

import streamlit as st

from .. import friends as FR
from .. import model as M
from . import state as S

FRESH = 60               # seconds a friend's card is kept before it is read again


def page():
    s = S.store()
    st.title('👥 Study with friends')
    hub = S.friends_hub()
    if hub is None:
        st.info('Study with friends shares your study time through GitHub, with the same token the online app uses for your data. '
                'Add `github_token` under `[storage]` in the app’s secrets (see README → *Put it online*), then come back here.')
        return
    f = S.friends_cfg()
    if not f.get('on'):
        turn_on(s, f, hub)
        return
    if st.session_state.get('friend_error'):
        st.warning(f"Your card couldn't be updated just now: {st.session_state.friend_error}")
    S.share_card()               # keep your card current while the page is open
    board()
    add_friend(s, hub)
    with st.expander('⚙️ Sharing settings'):
        settings(s, f, hub)


# ---------------- turning it on ----------------
def turn_on(s: dict, f: dict, hub: FR.Hub):
    st.markdown('See how long your friends studied today, and let them see yours. It’s off until you turn it on.')
    st.markdown('- Only your **name, today’s study time, your daily goal, your streak and whether a timer is running** are shared. '
                'Never your courses, notes or anything else.\n'
                '- You get a **friend code**. Anyone you give it to can see your card, so give it only to friends.\n'
                '- Your friends give you their codes, and they show up on your board.')
    with st.form('friends_on'):
        name = st.text_input('Your name on the board', value=f.get('name') or '', max_chars=30, placeholder='e.g. Punit')
        if st.form_submit_button('👥 Turn on study with friends', type='primary'):
            if not name.strip():
                st.error('Pick a name your friends will recognise')
                return
            k, _ = S.today_now()
            c = FR.card(s, name, k, S.daily_goal(s, k), S.now_ts())
            try:
                if f.get('code'):                 # turned on again: the same code, so friends don't need a new one
                    hub.publish(f['code'], c)
                    code = f['code']
                else:
                    code = hub.create(c)
            except FR.FriendError as e:
                st.error(str(e))
                return
            except Exception as e:
                st.error(f'Couldn’t reach GitHub: {e}')
                return
            s['py']['friends'] = {**f, 'on': True, 'name': name.strip()[:30], 'code': code, 'list': f.get('list') or []}
            st.session_state.friend_card, st.session_state.friend_card_t = c, time.time()
            S.save('👥 Sharing is on. Send your friend code to your friends')
            st.rerun()


# ---------------- the board ----------------
def read_friend(hub: FR.Hub, code: str, refresh: bool = False) -> dict:
    cache = st.session_state.setdefault('friend_cache', {})
    hit = cache.get(code)
    if hit and not refresh and time.time() - hit[0] < FRESH:
        return hit[1]
    try:
        c = hub.fetch(code)
    except Exception as e:
        c = {'error': str(e)}
    cache[code] = (time.time(), c)
    return c


def rows(s: dict, refresh: bool = False) -> list[dict]:
    """You and each friend as they stand right now, most studied today first."""
    f = S.friends_cfg()
    hub = S.friends_hub()
    k, _ = S.today_now()
    now = S.clock()
    run = S.running()
    me_today = M.studied(s['stats'].get(k)) + (max(0.0, S.now_ts() - run['start']) if run and run.get('start') else 0)
    out = [{'me': True, 'name': f.get('name') or 'You', 'today': me_today, 'goal': S.daily_goal(s, k), 'streak': M.streak(s, k),
            'studying': bool(run), 'week': sum(M.studied(s['stats'].get(M.add_days(k, -i))) for i in range(7))}]
    for x in f.get('list') or []:
        c = read_friend(hub, x['id'], refresh)
        row = {'id': x['id'], 'name': x.get('name') or c.get('name') or 'A friend', 'login': c.get('login', '')}
        if c.get('error'):
            row['error'] = c['error']
        elif c.get('off'):
            row['off'] = True
        else:
            row.update(FR.live(c, now))
        out.append(row)
    return sorted(out, key=lambda r: (r.get('error') is not None or r.get('off', False), -r.get('today', 0)))


@st.fragment(run_every=FRESH)
def board():
    s = S.store()
    head, btn = st.columns([4, 1])
    head.markdown('**🏆 Today**')
    refresh = btn.button('🔄 Refresh', width='stretch')
    rs = rows(s, refresh)
    rank = 0
    for r in rs:
        with st.container(border=True):
            who = f"**{r['name']}**" + (' (you)' if r.get('me') else f" · @{r['login']}" if r.get('login') else '')
            if r.get('error'):
                st.markdown(f'{who}  \n⚠️ {r["error"]}')
                continue
            if r.get('off'):
                st.markdown(f'{who}  \n⏸ Stopped sharing')
                continue
            rank += 1
            medal = {1: '🥇', 2: '🥈', 3: '🥉'}.get(rank, f'{rank}.')
            live = ' · 🟢 studying now' if r['studying'] else ''
            st.markdown(f'{medal} {who}{live}')
            goal = r.get('goal') or 0
            bits = [f"{M.fmt_dur(r['today'])}" + (f" of {M.fmt_dur(goal)}" if goal else ''), f"🔥 {r['streak']} day{'s' if r['streak'] != 1 else ''}",
                    f"{M.fmt_dur(r['week'])} this week"]
            st.progress(min(1.0, r['today'] / goal) if goal else 0.0, text=' · '.join(bits))
    if len(rs) == 1:
        st.caption('Nobody here yet. Send your friend code (below) to a friend, and add theirs.')


# ---------------- adding and removing friends ----------------
def add_friend(s: dict, hub: FR.Hub):
    f = S.friends_cfg()
    with st.container(border=True):
        st.markdown('**Your friend code** · send it to friends so they can add you')
        st.code(f['code'], language=None)
        with st.form('friend_add', clear_on_submit=True):
            a, b = st.columns([3, 2])
            text = a.text_input('Their friend code', placeholder='Paste the code your friend sent you')
            nick = b.text_input('Name (optional)', max_chars=30, placeholder='Shown instead of theirs')
            if st.form_submit_button('➕ Add friend'):
                code = FR.parse_code(text)
                if not code:
                    st.error("That doesn't look like a friend code")
                elif code == f['code']:
                    st.error("That's your own code")
                elif any(x['id'] == code for x in f.get('list') or []):
                    st.info('They’re already on your board')
                else:
                    c = read_friend(hub, code, refresh=True)
                    if c.get('error'):
                        st.error(c['error'])
                    else:
                        f.setdefault('list', []).append({'id': code, 'name': nick.strip()[:30]})
                        S.save(f"👥 Added {nick.strip() or c.get('name') or 'your friend'}")
                        st.rerun()


def settings(s: dict, f: dict, hub: FR.Hub):
    name = st.text_input('Your name on the board', value=f.get('name') or '', max_chars=30, key='friends_name')
    if name.strip() and name.strip() != f.get('name'):
        f['name'] = name.strip()[:30]
        S.save('Name saved')
        S.share_card(force=True)
    for x in list(f.get('list') or []):
        a, b = st.columns([4, 1])
        c = (st.session_state.get('friend_cache') or {}).get(x['id'], (0, {}))[1]
        a.markdown(f"{x.get('name') or c.get('name') or 'A friend'} · `{x['id'][:8]}…`")
        if b.button('Remove', key=f"fr_rm_{x['id']}"):
            f['list'] = [y for y in f['list'] if y['id'] != x['id']]
            S.save('Removed from your board')
            st.rerun()
    st.divider()
    st.caption('Stopping sharing replaces your card with a “stopped sharing” note. Your friend code stays the same if you turn it on again.')
    if st.button('⏸ Stop sharing'):
        try:
            hub.publish(f['code'], {'v': 1, 'off': True, 'name': f.get('name') or ''})
        except Exception as e:
            st.error(f"Couldn't reach GitHub, so your card is still up: {e}")
            return
        f['on'] = False
        st.session_state.pop('friend_card', None)
        S.save('⏸ Sharing stopped')
        st.rerun()
