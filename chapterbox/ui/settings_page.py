"""⚙️ Settings: where your data lives, your time zone, and the learning switches."""
from __future__ import annotations

import re

import streamlit as st

from .. import model as M
from .. import storage as ST
from . import state as S

ZONES = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Asia/Tokyo', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Los_Angeles',
         'Pacific/Auckland', 'Australia/Sydney', 'UTC']


def page():
    s = S.store()
    st.title('⚙️ Settings')
    with st.container(border=True):
        st.markdown('**💾 Your data**')
        if st.session_state.get('load_error'):
            st.error(f"Your data couldn't be loaded: {st.session_state.load_error}. Nothing will be saved until this is fixed (so nothing gets overwritten).")
        st.markdown(f'Saved in {S.storage().describe()}. Every change is saved right away.')
        if isinstance(S.storage(), ST.GistStorage) and not (S.secrets().get('auth') or {}).get('password'):
            st.warning('⚠️ This app has no password, so anyone who finds its address can see and change your data. '
                       'Add one to the app’s secrets:\n\n```toml\n[auth]\npassword = "something only you know"\n```')
        sec = S.secrets().get('storage') or {}
        if isinstance(S.storage(), ST.LocalStorage) and sec.get('github_token') and not sec.get('gist_id'):
            st.info('You added a GitHub token. Last step: make the private gist your data will live in (your data from here is copied into it).')
            if st.button('Create my private gist', type='primary'):
                try:
                    gid = ST.GistStorage.create(sec['github_token'])
                    ST.GistStorage(sec['github_token'], gid).save(s)
                    st.success('Done! Add this line under [storage] in your app’s secrets, then reboot the app:')
                    st.code(f'gist_id = "{gid}"', language='toml')
                except Exception as e:
                    st.error(f'GitHub said no: {e}')
        elif isinstance(S.storage(), ST.LocalStorage):
            st.caption('Running online on Streamlit Cloud? Files there are wiped when the app restarts, so add a GitHub token to the app’s secrets (see README) and your data goes to a private gist instead.')
        if st.button('🔄 Reload from storage'):
            S.flush()                    # let a save that is still on its way finish first
            for k in ('store', 'brain', 'brain_sig', 'fc_cache', 'future_cache'):
                st.session_state.pop(k, None)
            st.rerun()
    restore_box(s)
    with st.container(border=True):
        st.markdown('**🧠 Help from Claude** (optional): quiz questions under each chapter on ▶ Watch, and topic names for lectures split into equal parts.')
        if S.ai_key():
            st.caption('✅ On. Topic names need the lecture\'s subtitles, which come with the 📥 Grab chapters bookmark.')
        else:
            st.caption('Off. To turn it on, make an API key at console.anthropic.com and add it to the app’s secrets, then reboot the app:')
            st.code('[ai]\nanthropic_api_key = "sk-ant-..."', language='toml')
    with st.container(border=True):
        st.markdown('**🕐 Time zone** (the app may run on a server in another country)')
        cur = (s.get('py') or {}).get('tz') or 'Asia/Kolkata'
        z = st.selectbox('Time zone', ZONES if cur in ZONES else [cur] + ZONES, index=(ZONES if cur in ZONES else [cur] + ZONES).index(cur), label_visibility='collapsed')
        if z != cur:
            s['py']['tz'] = z
            S.save('Time zone saved')
            st.rerun()
    with st.container(border=True):
        on = bool(((s.get('py') or {}).get('account') or {}).get('rt'))
        st.markdown('**👥 Friends** · ' + ('logged in: people in your groups see your study time' if on else 'not logged in') +
                    '. Log in, make or join groups and log out on the 👥 Friends page.')
        if st.button('Open 👥 Friends') and 'friends' in (st.session_state.get('pages') or {}):
            st.switch_page(st.session_state.pages['friends'])
    with st.container(border=True):
        st.markdown('**🔁 Spaced review**: chapters you rate 😵 Hard come back after 1, 3, 7, 16 and 35 days.')
        on = s['settings'].get('revise') is not False
        if st.toggle('Spaced review', value=on) != on:
            s['settings']['revise'] = not on
            S.save()
            st.rerun()
    with st.container(border=True):
        st.markdown('**🤖 Learning** · the four models retrain by themselves whenever your data changes. Switch what the plan uses on the 🤖 Insights page.')
        if st.button('Retrain now'):
            for k in ('brain_sig', 'fc_cache', 'future_cache'):
                st.session_state.pop(k, None)
            S.brain()
            st.toast('🤖 Retrained')


# ---------------- ⏪ restore an earlier copy ----------------
SUMMARY = [('lectures', '🎬 Lectures'), ('topics', '📖 Topics of your own material'), ('done', '✅ Chapters done'), ('notes', '📝 Notes'),
           ('cards', '🃏 Flashcards'), ('days', '📅 Days studied'), ('last', '🕐 Last day studied')]


def copy_label(x: dict, today: str) -> str:
    """'Yesterday (5 Dec), end of the day', 'Today at 14:32', 'Thu 3 Dec, end of the day'."""
    day = x['day']
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', day or ''):
        return x['ref']
    when = f"{M.DAYS[M.dow(day)]} {M.fmt_day(day)}"
    if day >= today:
        return f"Today at {x['time']}" if x.get('time') else 'Today'
    if x.get('time') and not x['time'][:1].isdigit():                    # kept by hand ("before restore")
        return f"{'Yesterday' if day == M.add_days(today, -1) else when}, {x['time']}"
    return f"{'Yesterday (' + M.fmt_day(day) + ')' if day == M.add_days(today, -1) else when}, end of the day"


def copies(s: dict) -> list[dict]:
    """The earlier copies worth offering (kept for this visit: on GitHub listing them takes a few requests)."""
    if 'restore_list' not in st.session_state:
        store = S.storage()
        today = S.clock().date().isoformat()
        items = store.history()
        st.session_state.restore_list = items if isinstance(store, ST.LocalStorage) else ST.day_copies(items, M.tz(s), today)
    return st.session_state.restore_list


def restore_box(s: dict):
    store = S.storage()
    if not hasattr(store, 'history'):
        return
    with st.container(border=True):
        st.markdown('**⏪ Restore an earlier copy**')
        st.caption('Deleted something by mistake? Put your data back as it was at the end of an earlier day '
                   + ('(GitHub keeps every version of your gist).' if isinstance(store, ST.GistStorage) else '(one copy a day is kept for 30 days, next to your data file).'))
        if 'restore_list' not in st.session_state:
            if st.button('⏪ Show earlier copies'):
                try:
                    copies(s)
                except Exception as e:
                    st.error(f'Could not list earlier copies: {e}')
                    return
                st.rerun()
            return
        lst = copies(s)
        if not lst:
            st.info('No earlier copies yet. One is kept each day you use the app, starting tomorrow.')
            return
        today = S.clock().date().isoformat()
        i = st.selectbox('Which copy?', range(len(lst)), format_func=lambda n: copy_label(lst[n], today), key='restore_pick')
        x = lst[i]
        cache = st.session_state.setdefault('restore_cache', {})
        if x['ref'] not in cache:
            try:
                cache[x['ref']] = store.load_version(x['ref'])
            except Exception as e:
                st.error(f'Could not read that copy: {e}')
                return
        old, now = ST.summary(cache[x['ref']]), ST.summary(s)
        fmt = lambda k, v: (M.fmt_day(v) if v else '–') if k == 'last' else str(v)
        rows = [f'| {name} | {fmt(k, now[k])} | {fmt(k, old[k])} |' for k, name in SUMMARY]
        st.markdown('| | Now | That copy |\n|---|---|---|\n' + '\n'.join(rows))
        ok = st.checkbox('Replace what I have now with this copy. (What I have now stays in this list, so I can come back to it.)', key='restore_ok')
        if st.button('⏪ Restore this copy', type='primary', disabled=not ok):
            if S.restore(cache[x['ref']], f'⏪ Restored: {copy_label(x, today)}'):
                for k in ('restore_list', 'restore_cache', 'restore_ok', 'restore_pick'):
                    st.session_state.pop(k, None)
                st.rerun()
